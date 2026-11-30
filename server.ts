import 'dotenv/config';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  getPublicSettings,
  getRuntimeSettings,
  isElectronRuntime,
  loadDesktopSettingsFromDisk,
  updateRuntimeSettings,
} from './server/desktopConfig.ts';
import {
  analyzeBuildWithAI,
  craftPoBItemWithAI,
  formatFriendlyGeminiError,
  streamBuildChat,
  testGeminiConnection,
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
import {
  fetchEconomyLeagues,
  getActiveEconomyLeague,
  getCachedEconomyStatus,
  getEconomyPrices,
  isValidEconomyCategory,
  syncEconomyOnStartup,
} from './server/economyService.ts';
import {
  checkAndSyncGameData,
  enrichBuildWithGameData,
  getCachedGameDataStatus,
  getPassiveTreeLayout,
} from './server/gameDataService.ts';
import {
  TRADE_STAT_CATALOG,
  buildTradeQueryPayload,
  buildTradeWebUrl,
  generateSmartWeightsForSlot,
  searchMarketUpgrades,
} from './server/tradeService.ts';
import { decodePoBCode, generateDiagnostics, parsePoBXml } from './server/pobParser.ts';
import { pobEngine, resolveXmlFromRequest } from './server/pobEngineService.ts';
import { SAMPLE_BUILDS_META, SAMPLE_BUILDS_XML } from './server/sampleBuilds.ts';
import type { ChatMessage, EconomyCategory, ParsedBuild } from './src/types/pob.ts';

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

  // Trigger non-blocking PoB GitHub + RePoE + poe.ninja freshness checks on server startup
  void checkAndSyncGameData(false)
    .then((status) => {
      console.log(`[ExileForge DB] ${status.summaryMessage} (${status.latencyMs}ms)`);
    })
    .catch((err) => {
      console.warn('[ExileForge DB] Startup sync check failed:', err);
    });

  void syncEconomyOnStartup(false)
    .then((status) => {
      console.log(`[ExileForge Economy] ${status.summaryMessage} (${status.latencyMs}ms)`);
    })
    .catch((err) => {
      console.warn('[ExileForge Economy] Startup economy sync failed:', err);
    });

  // Warm up headless Path of Building LuaJIT engine in the background if installed/cached
  void pobEngine
    .warmUp()
    .then(() => {
      const st = pobEngine.getStatus();
      console.log(`[ExileForge PoB Engine] ${st.summaryMessage}`);
    })
    .catch((err) => {
      console.warn('[ExileForge PoB Engine] Startup warm-up skipped:', err);
    });

  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, isElectron: process.env.EXILEFORGE_ELECTRON === '1' });
  });

  // Game data knowledge base routes (PoB GitHub TreeData + RePoE)
  app.get('/api/game-data/status', async (_req, res) => {
    try {
      const cached = getCachedGameDataStatus();
      const status = cached ?? (await checkAndSyncGameData(false));
      res.json({ status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка проверки баз данных PoE 1.',
      });
    }
  });

  app.post('/api/game-data/sync', async (req, res) => {
    try {
      const force = Boolean(req.body?.force);
      const status = await checkAndSyncGameData(force);
      res.json({ status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка синхронизации баз данных PoE 1.',
      });
    }
  });

  app.post('/api/pob/enrich', async (req, res) => {
    try {
      const build = req.body?.build as ParsedBuild | undefined;
      if (!build || typeof build !== 'object' || !build.stats) {
        res.status(400).json({ error: 'Не переданы данные билда для расшифровки дерева.' });
        return;
      }
      const enriched = await enrichBuildWithGameData(build);
      res.json({ build: enriched });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Не удалось расшифровать дерево талантов.',
      });
    }
  });

  app.get('/api/game-data/tree-layout', async (req, res) => {
    try {
      const version = typeof req.query.version === 'string' ? req.query.version : undefined;
      const layout = await getPassiveTreeLayout(version);
      if (!layout) {
        res.status(404).json({ error: 'Схема дерева талантов ещё не загружена.' });
        return;
      }
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.json({ layout });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Не удалось получить геометрию дерева PoB.',
      });
    }
  });

  // Headless Path of Building LuaJIT Calculation Engine routes
  app.get('/api/pob-engine/status', (_req, res) => {
    res.json({ status: pobEngine.getStatus() });
  });

  app.post('/api/pob-engine/sync', async (_req, res) => {
    try {
      const status = await pobEngine.syncFromGitHub();
      res.json({ status });
    } catch (err) {
      res.status(500).json({
        error:
          err instanceof Error
            ? err.message
            : 'Не удалось скачать или обновить движок Path of Building с GitHub.',
        status: pobEngine.getStatus(),
      });
    }
  });

  app.post('/api/pob-engine/recalculate', async (req, res) => {
    try {
      const xml = resolveXmlFromRequest({ pobCode: req.body?.pobCode, xml: req.body?.xml });
      const name = typeof req.body?.name === 'string' ? req.body.name.slice(0, 120) : undefined;
      const result = await pobEngine.recalculateBuild(xml, name);
      const parsedMeta = parsePoBXml(xml);
      const isCI = Boolean(
        parsedMeta.isChaosInoculation ||
          Math.round(result.stats.life) === 1 ||
          (result.stats.chaosRes ?? 0) >= 100
      );
      const diagnostics = generateDiagnostics(
        result.stats,
        parsedMeta.equipment,
        parsedMeta.flasks,
        parsedMeta.skills,
        parsedMeta.level,
        isCI
      );
      res.json({ result: { ...result, isChaosInoculation: isCI, diagnostics } });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Ошибка пересчёта билда в движке PoB.',
      });
    }
  });

  app.post('/api/pob-engine/simulate-item', async (req, res) => {
    try {
      const xml = resolveXmlFromRequest({ pobCode: req.body?.pobCode, xml: req.body?.xml });
      const slot = typeof req.body?.slot === 'string' ? req.body.slot : 'Ring 1';
      const itemText = typeof req.body?.itemText === 'string' ? req.body.itemText : '';
      const socketNodeId =
        typeof req.body?.socketNodeId === 'string' ? req.body.socketNodeId : undefined;
      const includeExportCode = Boolean(req.body?.includeExportCode);

      const simulation = await pobEngine.simulateItemSwap({
        xml,
        slot,
        itemText,
        socketNodeId,
        includeExportCode,
      });
      res.json({ simulation });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Ошибка симуляции предмета в движке PoB.',
      });
    }
  });

  app.post('/api/pob-engine/simulate-node', async (req, res) => {
    try {
      const xml = resolveXmlFromRequest({ pobCode: req.body?.pobCode, xml: req.body?.xml });
      const nodeId = String(req.body?.nodeId ?? '').trim();
      const simulation = await pobEngine.simulateNodeToggle({ xml, nodeId });
      res.json({ simulation });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Ошибка расчёта нода дерева в движке PoB.',
      });
    }
  });

  // Live Economy / Currency Price routes (poe.ninja)
  app.get('/api/economy/leagues', async (_req, res) => {
    try {
      const leagues = await fetchEconomyLeagues(false);
      res.json({
        leagues,
        activeLeague: getActiveEconomyLeague(),
        status: getCachedEconomyStatus(),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Не удалось получить список лиг PoE 1.',
      });
    }
  });

  app.get('/api/economy/prices', async (req, res) => {
    try {
      const league = typeof req.query.league === 'string' ? req.query.league : undefined;
      const rawCat = typeof req.query.category === 'string' ? req.query.category : 'Currency';
      const category: EconomyCategory = isValidEconomyCategory(rawCat) ? rawCat : 'Currency';
      const force = req.query.force === '1' || req.query.force === 'true';

      const snapshot = await getEconomyPrices(league, category, force);
      res.json({ snapshot });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Не удалось загрузить цены валюты с poe.ninja.',
      });
    }
  });

  app.post('/api/economy/sync', async (req, res) => {
    try {
      const force = Boolean(req.body?.force);
      const league = typeof req.body?.league === 'string' ? req.body.league : undefined;
      const status = await syncEconomyOnStartup(force, league);
      res.json({ status });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка синхронизации цен валюты.',
      });
    }
  });

  // Market Upgrades (PoE 1 Trade weighted search & live listings)
  app.post('/api/market/suggest-weights', (req, res) => {
    try {
      const build = req.body?.build as ParsedBuild | undefined;
      const slot = typeof req.body?.slot === 'string' ? req.body.slot : 'Ring 1';
      const league = typeof req.body?.league === 'string' ? req.body.league : getActiveEconomyLeague();
      const maxPrice = typeof req.body?.maxPrice === 'number' ? req.body.maxPrice : undefined;
      const priceCurrency = req.body?.priceCurrency === 'chaos' ? 'chaos' : 'divine';
      const status =
        req.body?.status === 'online' ||
        req.body?.status === 'any' ||
        req.body?.status === 'available'
          ? req.body.status
          : 'securable';

      if (!build || !build.stats) {
        res.status(400).json({ error: 'Не переданы данные билда для подбора весов.' });
        return;
      }

      const weights = generateSmartWeightsForSlot(build, slot);
      const currentItem =
        build.equipment.find((i) => i.slot === slot) || build.jewels.find((j) => j.slot === slot);
      const payload = buildTradeQueryPayload({
        slot,
        currentItem,
        weights,
        maxPrice,
        priceCurrency,
        status,
      });
      const tradeUrl = buildTradeWebUrl(league, payload);

      res.json({
        weights,
        catalog: TRADE_STAT_CATALOG,
        tradeUrl,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Не удалось рассчитать веса поиска.',
      });
    }
  });

  app.post('/api/market/search', async (req, res) => {
    try {
      const build = req.body?.build as ParsedBuild | undefined;
      const slot = typeof req.body?.slot === 'string' ? req.body.slot : 'Ring 1';
      const league = typeof req.body?.league === 'string' ? req.body.league : getActiveEconomyLeague();
      const weights = Array.isArray(req.body?.weights) ? req.body.weights : [];
      const maxPrice = typeof req.body?.maxPrice === 'number' ? req.body.maxPrice : undefined;
      const priceCurrency = req.body?.priceCurrency === 'chaos' ? 'chaos' : 'divine';
      const status =
        req.body?.status === 'online' ||
        req.body?.status === 'any' ||
        req.body?.status === 'available'
          ? req.body.status
          : 'securable';
      const minItemLevel =
        typeof req.body?.minItemLevel === 'number' ? req.body.minItemLevel : undefined;

      if (!build || !build.stats) {
        res.status(400).json({ error: 'Не переданы данные билда для поиска на рынке.' });
        return;
      }

      const result = await searchMarketUpgrades({
        build,
        league,
        slot,
        weights,
        maxPrice,
        priceCurrency,
        status,
        minItemLevel,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Ошибка при поиске улучшений на рынке.',
      });
    }
  });

  // Settings & AI provider routes
  app.get('/api/settings', (_req, res) => {
    res.json({ settings: getPublicSettings() });
  });

  app.post('/api/settings', (req, res) => {
    try {
      const updated = updateRuntimeSettings({
        provider: req.body?.provider,
        geminiModel: req.body?.geminiModel,
        ollamaUrl: req.body?.ollamaUrl,
        ollamaModel: req.body?.ollamaModel,
        pobBuildsDir: req.body?.pobBuildsDir,
        pobEngineDir: req.body?.pobEngineDir,
        autoWatchBuilds: req.body?.autoWatchBuilds,
        desktopGeminiApiKey: req.body?.desktopGeminiApiKey,
        clearDesktopGeminiKey: Boolean(req.body?.clearDesktopGeminiKey),
        poeSessId: req.body?.poeSessId,
        clearPoeSessId: Boolean(req.body?.clearPoeSessId),
      });
      if (typeof req.body?.pobEngineDir === 'string') {
        pobEngine.shutdown();
        void pobEngine.warmUp();
      }
      localBuildsWatcher.configure(updated.pobBuildsDir, updated.autoWatchBuilds);
      res.json({ settings: updated });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось сохранить настройки.',
      });
    }
  });

  app.post('/api/gemini/test', async (req, res) => {
    try {
      const overrideKey =
        isElectronRuntime() && typeof req.body?.desktopGeminiApiKey === 'string'
          ? req.body.desktopGeminiApiKey
          : undefined;
      const preferredModel =
        typeof req.body?.geminiModel === 'string' ? req.body.geminiModel : undefined;
      const result = await testGeminiConnection(overrideKey, preferredModel);
      res.json({ result });
    } catch (err) {
      res.status(500).json({
        result: {
          ok: false,
          latencyMs: 0,
          message: formatFriendlyGeminiError(err),
        },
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

  app.post('/api/local-builds/load', async (req, res) => {
    try {
      const relativePath = typeof req.body?.relativePath === 'string' ? req.body.relativePath : '';
      const { pobBuildsDir } = getRuntimeSettings();
      const parsed = loadLocalPoBBuild(pobBuildsDir, relativePath);
      const build = await enrichBuildWithGameData(parsed);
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

  app.post('/api/pob/sample', async (req, res) => {
    try {
      const sampleId = typeof req.body?.sampleId === 'string' ? req.body.sampleId : '';
      const xml = SAMPLE_BUILDS_XML[sampleId];
      const meta = SAMPLE_BUILDS_META.find((m) => m.id === sampleId);
      if (!xml || !meta) {
        res.status(404).json({ error: 'Демо-билд не найден.' });
        return;
      }
      const parsed = parsePoBXml(xml, `Демо · ${meta.title}`);
      const build = await enrichBuildWithGameData(parsed);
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

      const parsed = parsePoBXml(xml, source);
      const build = await enrichBuildWithGameData(parsed);
      res.json({ build });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Не удалось разобрать билд Path of Building.',
      });
    }
  });

  // Helper: supports both standard JSON responses and SSE keepalive streams
  // so reverse proxies / gateways never time out with HTML 504 pages on long AI runs.
  async function runWithOptionalSseKeepalive<T>(
    req: express.Request,
    res: express.Response,
    work: () => Promise<T>,
    wrapSuccess: (value: T) => Record<string, unknown>
  ): Promise<void> {
    const wantsSse =
      typeof req.headers.accept === 'string' &&
      req.headers.accept.toLowerCase().includes('text/event-stream');

    if (!wantsSse) {
      try {
        const value = await work();
        res.json(wrapSuccess(value));
      } catch (err) {
        const mapped = mapAiError(err);
        res.status(mapped.status).json({ error: mapped.error });
      }
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(': connected\n\n');

    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        closed = true;
      }
    });

    const heartbeat = setInterval(() => {
      if (!closed && !res.writableEnded) {
        res.write(': keepalive\n\n');
      }
    }, 3500);

    try {
      const value = await work();
      if (!closed && !res.writableEnded) {
        res.write(`data: ${JSON.stringify(wrapSuccess(value))}\n\n`);
        res.end();
      }
    } catch (err) {
      if (!closed && !res.writableEnded) {
        const mapped = mapAiError(err);
        res.write(`data: ${JSON.stringify({ error: mapped.error, status: mapped.status })}\n\n`);
        res.end();
      }
    } finally {
      clearInterval(heartbeat);
    }
  }

  // AI routes (dispatched dynamically to Gemini API or local Ollama)
  app.post('/api/ai/analyze', async (req, res) => {
    const build = req.body?.build as ParsedBuild | undefined;
    const budget = typeof req.body?.budget === 'string' ? req.body.budget.slice(0, 120) : '5–10 Divine Orbs';
    const goal = typeof req.body?.goal === 'string' ? req.body.goal.slice(0, 160) : 'Комфортные T16 карты и боссы';

    if (!build || typeof build !== 'object' || !build.stats) {
      res.status(400).json({ error: 'Не переданы данные билда для анализа.' });
      return;
    }

    const settings = getRuntimeSettings();
    await runWithOptionalSseKeepalive(
      req,
      res,
      () =>
        settings.provider === 'ollama'
          ? analyzeBuildWithOllama(build, budget, goal, settings.ollamaUrl, settings.ollamaModel)
          : analyzeBuildWithAI(build, budget, goal),
      (audit) => ({ audit })
    );
  });

  app.post('/api/ai/craft-item', async (req, res) => {
    const build = req.body?.build as ParsedBuild | undefined;
    const slot = typeof req.body?.slot === 'string' ? req.body.slot.slice(0, 64) : 'Ring 2';
    const budget = typeof req.body?.budget === 'string' ? req.body.budget.slice(0, 120) : '2–5 Divine Orbs';
    const requirements = typeof req.body?.requirements === 'string' ? req.body.requirements.slice(0, 4000) : '';

    if (!build || typeof build !== 'object' || !build.stats) {
      res.status(400).json({ error: 'Сначала загрузите билд.' });
      return;
    }

    const settings = getRuntimeSettings();
    await runWithOptionalSseKeepalive(
      req,
      res,
      () =>
        settings.provider === 'ollama'
          ? craftPoBItemWithOllama(
              build,
              slot,
              budget,
              requirements,
              settings.ollamaUrl,
              settings.ollamaModel
            )
          : craftPoBItemWithAI(build, slot, budget, requirements),
      (result) => ({ result })
    );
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
    try {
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
    } catch (err) {
      const mapped = mapAiError(err);
      if (!res.headersSent) {
        res.status(mapped.status).json({ error: mapped.error });
      } else if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: mapped.error })}\n\n`);
        res.end();
      }
    }
  });

  // Ensure unmatched /api/* endpoints and Express body-parser/runtime errors
  // always return JSON instead of HTML <!DOCTYPE html> pages.
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API-маршрут не найден.' });
  });

  app.use(
    '/api',
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (res.headersSent) {
        next(err);
        return;
      }
      const errObj = err as {
        status?: number;
        statusCode?: number;
        type?: string;
        message?: string;
      };
      if (errObj?.type === 'entity.too.large') {
        res.status(413).json({
          error: 'Данные билда превысили допустимый размер запроса (10 МБ).',
        });
        return;
      }
      if (errObj?.type === 'entity.parse.failed') {
        res.status(400).json({
          error: 'Некорректный JSON в теле запроса.',
        });
        return;
      }
      const status = errObj?.status || errObj?.statusCode || 500;
      res.status(status).json({
        error: errObj?.message || 'Внутренняя ошибка API-сервера.',
      });
    }
  );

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
    server.on('close', () => {
      pobEngine.shutdown();
    });
    server.on('error', reject);
  });
}

process.once('SIGTERM', () => pobEngine.shutdown());
process.once('SIGINT', () => pobEngine.shutdown());

// Auto-start when invoked directly (tsx server.ts / node server.ts), not when imported by Electron
const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  startExileForgeServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
