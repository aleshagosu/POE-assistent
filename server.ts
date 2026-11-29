import 'dotenv/config';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  getPublicSettings,
  getRuntimeSettings,
  loadDesktopSettingsFromDisk,
  updateRuntimeSettings,
} from './server/desktopConfig.ts';
import {
  analyzeBuildWithAI,
  craftPoBItemWithAI,
  formatFriendlyGeminiError,
  streamBuildChat,
} from './server/geminiService.ts';
import {
  listLocalPoBBuilds,
  loadLocalPoBBuild,
  localBuildsWatcher,
} from './server/localBuildsWatcher.ts';
import {
  analyzeBuildWithOllama,
  craftPoBItemWithOllama,
  listOllamaModels,
  streamBuildChatWithOllama,
} from './server/ollamaService.ts';
import { decodePoBCode, parsePoBXml } from './server/pobParser.ts';
import { SAMPLE_BUILDS_META, SAMPLE_BUILDS_XML } from './server/sampleBuilds.ts';
import type { ChatMessage, ParsedBuild } from './src/types/pob.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MAX_REMOTE_BYTES = 2 * 1024 * 1024; // 2 MB cap for fetched paste payloads

const ALLOWED_PASTE_HOSTS = new Set([
  'pobb.in',
  'www.pobb.in',
  'pastebin.com',
  'www.pastebin.com',
  'raw.githubusercontent.com',
  'gist.githubusercontent.com',
]);

function resolveSafePoBUrl(rawUrl: string): { fetchUrl: string; label: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Некорректный формат URL. Используйте ссылку вида https://pobb.in/...');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Поддерживаются только защищённые HTTPS-ссылки (pobb.in или pastebin.com).');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_PASTE_HOSTS.has(host)) {
    throw new Error(
      'Разрешены только проверенные источники билдов: pobb.in, pastebin.com, raw.githubusercontent.com и gist.githubusercontent.com.'
    );
  }

  if (host === 'pobb.in' || host === 'www.pobb.in') {
    const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
    const id = cleanPath.replace(/\/raw$/i, '');
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(id)) {
      throw new Error('Некорректный идентификатор ссылки pobb.in.');
    }
    return {
      fetchUrl: `https://pobb.in/${id}/raw`,
      label: `pobb.in/${id}`,
    };
  }

  if (host === 'pastebin.com' || host === 'www.pastebin.com') {
    const cleanPath = parsed.pathname.replace(/^\/+|\/+$/g, '');
    const id = cleanPath.replace(/^raw\//i, '');
    if (!/^[A-Za-z0-9]{4,32}$/.test(id)) {
      throw new Error('Некорректный идентификатор ссылки pastebin.com.');
    }
    return {
      fetchUrl: `https://pastebin.com/raw/${id}`,
      label: `pastebin.com/${id}`,
    };
  }

  return {
    fetchUrl: parsed.toString(),
    label: host,
  };
}

async function fetchPoBFromSafeUrl(rawUrl: string): Promise<{ code: string; label: string }> {
  const { fetchUrl, label } = resolveSafePoBUrl(rawUrl);

  const response = await fetch(fetchUrl, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(9000),
    headers: {
      'User-Agent': 'ExileForge-PoB-Companion/1.0',
      Accept: 'text/plain, */*;q=0.5',
    },
  });

  if (!response.ok) {
    throw new Error(
      `Не удалось загрузить билд по ссылке (HTTP ${response.status}). Проверьте, что ссылка публичная.`
    );
  }

  const contentLength = Number(response.headers.get('content-length') || '0');
  if (contentLength > MAX_REMOTE_BYTES) {
    throw new Error('Файл по ссылке слишком большой (максимум 2 МБ).');
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_REMOTE_BYTES) {
    throw new Error('Размер ответа превышает 2 МБ.');
  }

  return { code: text.trim(), label };
}

function mapAiError(err: unknown): { status: number; error: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const settings = getRuntimeSettings();
  if (settings.provider === 'ollama') {
    return { status: 502, error: raw || 'Ошибка локальной модели Ollama.' };
  }
  const error = formatFriendlyGeminiError(err);
  if (raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID') || raw.includes('403')) {
    return { status: 403, error };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return { status: 429, error };
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
    return { status: 503, error };
  }
  return { status: 500, error };
}

export interface StartServerOptions {
  port?: number;
  host?: string;
  distDir?: string;
  isProduction?: boolean;
}

export async function startExileForgeServer(
  options: StartServerOptions = {}
): Promise<{ server: Server; port: number }> {
  loadDesktopSettingsFromDisk();
  const initialSettings = getRuntimeSettings();
  localBuildsWatcher.configure(initialSettings.pobBuildsDir, initialSettings.autoWatchBuilds);

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, isElectron: process.env.EXILEFORGE_ELECTRON === '1' });
  });

  // Settings & AI provider routes
  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getPublicSettings() });
  });

  app.post('/api/settings', (req, res) => {
    try {
      const updated = updateRuntimeSettings({
        provider: req.body?.provider,
        ollamaUrl: req.body?.ollamaUrl,
        ollamaModel: req.body?.ollamaModel,
        pobBuildsDir: req.body?.pobBuildsDir,
        autoWatchBuilds: req.body?.autoWatchBuilds,
        desktopGeminiApiKey: req.body?.desktopGeminiApiKey,
        clearDesktopGeminiKey: Boolean(req.body?.clearDesktopGeminiKey),
      });
      localBuildsWatcher.configure(updated.pobBuildsDir, updated.autoWatchBuilds);
      res.json({ settings: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось сохранить настройки.',
      });
    }
  });

  app.post('/api/ollama/models', async (req, res) => {
    try {
      const requestedUrl =
        typeof req.body?.ollamaUrl === 'string' && req.body.ollamaUrl.trim()
          ? req.body.ollamaUrl.trim()
          : getRuntimeSettings().ollamaUrl;
      const models = await listOllamaModels(requestedUrl);
      res.json({ models });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось получить список моделей Ollama.',
      });
    }
  });

  // Local Path of Building Builds folder routes
  app.get('/api/local-builds', (_req, res) => {
    const { pobBuildsDir } = getRuntimeSettings();
    const listing = listLocalPoBBuilds(pobBuildsDir);
    res.json(listing);
  });

  app.post('/api/local-builds/load', (req, res) => {
    try {
      const relativePath = typeof req.body?.relativePath === 'string' ? req.body.relativePath : '';
      const { pobBuildsDir } = getRuntimeSettings();
      const build = loadLocalPoBBuild(pobBuildsDir, relativePath);
      res.json({ build });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось загрузить локальный билд PoB.',
      });
    }
  });

  app.get('/api/local-builds/events', (_req, res) => {
    localBuildsWatcher.addClient(res);
  });

  // Demo & manual import routes
  app.get('/api/samples', (_req, res) => {
    res.json({ samples: SAMPLE_BUILDS_META });
  });

  app.post('/api/pob/sample', (req, res) => {
    try {
      const sampleId = typeof req.body?.sampleId === 'string' ? req.body.sampleId : '';
      const xml = SAMPLE_BUILDS_XML[sampleId];
      const meta = SAMPLE_BUILDS_META.find((m) => m.id === sampleId);
      if (!xml || !meta) {
        res.status(404).json({ error: 'Демо-билд не найден.' });
        return;
      }
      const build = parsePoBXml(xml, `Демо · ${meta.title}`);
      res.json({ build });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Ошибка разбора демо-билда.' });
    }
  });

  app.post('/api/pob/parse', async (req, res) => {
    try {
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
      const xmlInput = typeof req.body?.xml === 'string' ? req.body.xml.trim() : '';
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';

      let xml = '';
      let source = 'Код PoB';

      if (xmlInput) {
        xml = xmlInput;
        source = fileName ? `XML · ${fileName}` : 'XML-файл PoB';
      } else if (url) {
        const fetched = await fetchPoBFromSafeUrl(url);
        xml = decodePoBCode(fetched.code);
        source = fetched.label;
      } else if (code) {
        if (/^https?:\/\//i.test(code)) {
          const fetched = await fetchPoBFromSafeUrl(code);
          xml = decodePoBCode(fetched.code);
          source = fetched.label;
        } else {
          xml = decodePoBCode(code);
          source = 'Код из PoB';
        }
      } else {
        res.status(400).json({ error: 'Вставьте код билда из PoB, ссылку pobb.in или загрузите .xml файл.' });
        return;
      }

      const build = parsePoBXml(xml, source);
      res.json({ build });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось разобрать билд Path of Building.',
      });
    }
  });

  // AI routes (dispatched dynamically to Gemini API or local Ollama)
  app.post('/api/ai/analyze', async (req, res) => {
    try {
      const build = req.body?.build as ParsedBuild | undefined;
      const budget = typeof req.body?.budget === 'string' ? req.body.budget.slice(0, 120) : '5–10 Divine Orbs';
      const goal = typeof req.body?.goal === 'string' ? req.body.goal.slice(0, 160) : 'Комфортные T16 карты и боссы';

      if (!build || typeof build !== 'object' || !build.stats) {
        res.status(400).json({ error: 'Не переданы данные билда для анализа.' });
        return;
      }

      const settings = getRuntimeSettings();
      const audit =
        settings.provider === 'ollama'
          ? await analyzeBuildWithOllama(build, budget, goal, settings.ollamaUrl, settings.ollamaModel)
          : await analyzeBuildWithAI(build, budget, goal);

      res.json({ audit });
    } catch (err) {
      const mapped = mapAiError(err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/ai/craft-item', async (req, res) => {
    try {
      const build = req.body?.build as ParsedBuild | undefined;
      const slot = typeof req.body?.slot === 'string' ? req.body.slot.slice(0, 64) : 'Ring 2';
      const budget = typeof req.body?.budget === 'string' ? req.body.budget.slice(0, 120) : '2–5 Divine Orbs';
      const requirements = typeof req.body?.requirements === 'string' ? req.body.requirements.slice(0, 500) : '';

      if (!build || typeof build !== 'object' || !build.stats) {
        res.status(400).json({ error: 'Сначала загрузите билд.' });
        return;
      }

      const settings = getRuntimeSettings();
      const result =
        settings.provider === 'ollama'
          ? await craftPoBItemWithOllama(
              build,
              slot,
              budget,
              requirements,
              settings.ollamaUrl,
              settings.ollamaModel
            )
          : await craftPoBItemWithAI(build, slot, budget, requirements);

      res.json({ result });
    } catch (err) {
      const mapped = mapAiError(err);
      res.status(mapped.status).json({ error: mapped.error });
    }
  });

  app.post('/api/ai/chat', async (req, res) => {
    const build = req.body?.build as ParsedBuild | undefined;
    const messages = Array.isArray(req.body?.messages) ? (req.body.messages as ChatMessage[]) : [];

    if (!build || typeof build !== 'object' || !build.stats) {
      res.status(400).json({ error: 'Сначала загрузите билд.' });
      return;
    }

    if (messages.length === 0) {
      res.status(400).json({ error: 'Пустой запрос.' });
      return;
    }

    const sanitizedMessages: ChatMessage[] = messages
      .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
      .map((m) => ({
        id: String(m.id || ''),
        role: m.role,
        content: m.content.slice(0, 6000),
        createdAt: String(m.createdAt || ''),
      }));

    if (sanitizedMessages.length === 0) {
      res.status(400).json({ error: 'Некорректная история сообщений.' });
      return;
    }

    const settings = getRuntimeSettings();
    if (settings.provider === 'ollama') {
      await streamBuildChatWithOllama(
        build,
        sanitizedMessages,
        settings.ollamaUrl,
        settings.ollamaModel,
        res
      );
    } else {
      await streamBuildChat(build, sanitizedMessages, res);
    }
  });

  const isProd = options.isProduction ?? process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = options.distDir || path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const listenPort = options.port ?? Number(process.env.PORT || 3000);
  const listenHost = options.host ?? process.env.HOST ?? '0.0.0.0';

  return new Promise((resolve, reject) => {
    const server = app.listen(listenPort, listenHost, () => {
      const addr = server.address() as AddressInfo | null;
      const boundPort = addr?.port ?? listenPort;
      console.log(`ExileForge server listening on http://${listenHost}:${boundPort}`);
      resolve({ server, port: boundPort });
    });
    server.on('error', reject);
  });
}

// Auto-start when invoked directly (tsx server.ts / node server.ts), not when imported by Electron
const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  startExileForgeServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
