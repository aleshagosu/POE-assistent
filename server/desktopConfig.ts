import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AiProvider, AppSettingsPublic } from '../src/types/pob.ts';

interface PersistedSettings {
  provider: AiProvider;
  geminiModel: string;
  ollamaUrl: string;
  ollamaModel: string;
  pobBuildsDir: string;
  pobEngineDir: string;
  autoWatchBuilds: boolean;
}

const ALLOWED_OLLAMA_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function isElectronRuntime(): boolean {
  return process.env.EXILEFORGE_ELECTRON === '1';
}

function getUserDataDir(): string | null {
  const dir = process.env.EXILEFORGE_USER_DATA;
  return dir && dir.trim() ? path.resolve(dir.trim()) : null;
}

export function detectDefaultPoBBuildsDir(): string {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'Documents', 'Path of Building', 'Builds'),
    path.join(home, 'OneDrive', 'Documents', 'Path of Building', 'Builds'),
    path.join(home, 'Documents', 'Path of Building (Community)', 'Builds'),
  ];

  for (const dir of candidates) {
    try {
      if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
        return dir;
      }
    } catch {
      // Ignore inaccessible candidate
    }
  }

  return candidates[0];
}

export function validateOllamaUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Некорректный адрес Ollama. Пример: http://localhost:11434');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Адрес Ollama должен начинаться с http:// или https://');
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_OLLAMA_HOSTS.has(host)) {
    throw new Error(
      'Из соображений безопасности разрешён только локальный адрес Ollama (localhost или 127.0.0.1).'
    );
  }

  return parsed.origin;
}

let currentSettings: PersistedSettings = {
  provider: 'gemini',
  geminiModel: 'gemini-4-hydrogen',
  ollamaUrl: 'http://localhost:11434',
  ollamaModel: 'qwen2.5:14b',
  pobBuildsDir: detectDefaultPoBBuildsDir(),
  pobEngineDir: '',
  autoWatchBuilds: true,
};

let desktopGeminiKeyMemory: string | null = null;
let poeSessIdMemory: string | null = null;

function getSettingsFilePath(): string | null {
  const dataDir = getUserDataDir();
  if (!dataDir) return null;
  return path.join(dataDir, 'settings.json');
}

function getDesktopSecretPath(): string | null {
  if (!isElectronRuntime()) return null;
  const dataDir = getUserDataDir();
  if (!dataDir) return null;
  return path.join(dataDir, 'gemini-key.dat');
}

function getPoeSessIdPath(): string | null {
  const dataDir = getUserDataDir();
  if (!dataDir) return null;
  return path.join(dataDir, 'poe-sessid.dat');
}

export function loadDesktopSettingsFromDisk(): void {
  const settingsPath = getSettingsFilePath();
  if (settingsPath && fs.existsSync(settingsPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as Partial<PersistedSettings>;
      if (raw.provider === 'gemini' || raw.provider === 'ollama') {
        currentSettings.provider = raw.provider;
      }
      if (typeof raw.geminiModel === 'string' && raw.geminiModel.trim()) {
        currentSettings.geminiModel = raw.geminiModel.trim().slice(0, 100);
      }
      if (typeof raw.ollamaUrl === 'string' && raw.ollamaUrl.trim()) {
        try {
          currentSettings.ollamaUrl = validateOllamaUrl(raw.ollamaUrl);
        } catch {
          // Keep default if invalid
        }
      }
      if (typeof raw.ollamaModel === 'string' && raw.ollamaModel.trim()) {
        currentSettings.ollamaModel = raw.ollamaModel.trim().slice(0, 120);
      }
      if (typeof raw.pobBuildsDir === 'string' && raw.pobBuildsDir.trim()) {
        currentSettings.pobBuildsDir = path.resolve(raw.pobBuildsDir.trim());
      }
      if (typeof raw.pobEngineDir === 'string') {
        currentSettings.pobEngineDir = raw.pobEngineDir.trim()
          ? path.resolve(raw.pobEngineDir.trim())
          : '';
      }
      if (typeof raw.autoWatchBuilds === 'boolean') {
        currentSettings.autoWatchBuilds = raw.autoWatchBuilds;
      }
    } catch {
      // Ignore corrupt user config and keep defaults
    }
  }

  const secretPath = getDesktopSecretPath();
  if (secretPath && fs.existsSync(secretPath)) {
    try {
      const val = fs.readFileSync(secretPath, 'utf8').trim();
      desktopGeminiKeyMemory = val || null;
    } catch {
      desktopGeminiKeyMemory = null;
    }
  }

  const poeSessPath = getPoeSessIdPath();
  if (poeSessPath && fs.existsSync(poeSessPath)) {
    try {
      const val = fs.readFileSync(poeSessPath, 'utf8').trim();
      poeSessIdMemory = val || null;
    } catch {
      poeSessIdMemory = null;
    }
  }
}

function saveDesktopSettingsToDisk(): void {
  const settingsPath = getSettingsFilePath();
  if (!settingsPath) return;
  try {
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    fs.writeFileSync(settingsPath, JSON.stringify(currentSettings, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    // Non-fatal in read-only environments
  }
}

export function getActiveGeminiApiKey(): string | undefined {
  if (isElectronRuntime() && desktopGeminiKeyMemory) {
    return desktopGeminiKeyMemory;
  }
  const envKey = process.env.GEMINI_API_KEY?.trim();
  return envKey || undefined;
}

export function getActivePoeSessId(): string | undefined {
  if (poeSessIdMemory) return poeSessIdMemory;
  const envSess = process.env.POE_SESSID?.trim();
  return envSess || undefined;
}

export function getPublicSettings(): AppSettingsPublic {
  return {
    provider: currentSettings.provider,
    geminiModel: currentSettings.geminiModel,
    ollamaUrl: currentSettings.ollamaUrl,
    ollamaModel: currentSettings.ollamaModel,
    pobBuildsDir: currentSettings.pobBuildsDir,
    pobEngineDir: currentSettings.pobEngineDir || '',
    autoWatchBuilds: currentSettings.autoWatchBuilds,
    isElectron: isElectronRuntime(),
    hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    hasDesktopGeminiKey: Boolean(desktopGeminiKeyMemory),
    hasPoeSessId: Boolean(getActivePoeSessId()),
  };
}

export function getRuntimeSettings(): PersistedSettings {
  return { ...currentSettings };
}

export interface UpdateSettingsInput {
  provider?: AiProvider;
  geminiModel?: string;
  ollamaUrl?: string;
  ollamaModel?: string;
  pobBuildsDir?: string;
  pobEngineDir?: string;
  autoWatchBuilds?: boolean;
  desktopGeminiApiKey?: string;
  clearDesktopGeminiKey?: boolean;
  poeSessId?: string;
  clearPoeSessId?: boolean;
}

export function updateRuntimeSettings(input: UpdateSettingsInput): AppSettingsPublic {
  if (input.provider === 'gemini' || input.provider === 'ollama') {
    currentSettings.provider = input.provider;
  }

  if (typeof input.geminiModel === 'string' && input.geminiModel.trim()) {
    currentSettings.geminiModel = input.geminiModel.trim().slice(0, 100);
  }

  if (typeof input.ollamaUrl === 'string' && input.ollamaUrl.trim()) {
    currentSettings.ollamaUrl = validateOllamaUrl(input.ollamaUrl);
  }

  if (typeof input.ollamaModel === 'string' && input.ollamaModel.trim()) {
    currentSettings.ollamaModel = input.ollamaModel.trim().slice(0, 120);
  }

  if (typeof input.pobBuildsDir === 'string' && input.pobBuildsDir.trim()) {
    currentSettings.pobBuildsDir = path.resolve(input.pobBuildsDir.trim());
  }

  if (typeof input.pobEngineDir === 'string') {
    currentSettings.pobEngineDir = input.pobEngineDir.trim()
      ? path.resolve(input.pobEngineDir.trim())
      : '';
  }

  if (typeof input.autoWatchBuilds === 'boolean') {
    currentSettings.autoWatchBuilds = input.autoWatchBuilds;
  }

  // Only allow storing a desktop Gemini key in Electron userData (never in cloud web preview)
  if (isElectronRuntime()) {
    const secretPath = getDesktopSecretPath();
    if (input.clearDesktopGeminiKey) {
      desktopGeminiKeyMemory = null;
      if (secretPath && fs.existsSync(secretPath)) {
        try {
          fs.unlinkSync(secretPath);
        } catch {
          // Ignore unlink error
        }
      }
    } else if (typeof input.desktopGeminiApiKey === 'string' && input.desktopGeminiApiKey.trim()) {
      // Strip any accidental spaces, tabs, newlines, or BOM copied with the key
      const cleanedKey = input.desktopGeminiApiKey.replace(/[\uFEFF\s]+/g, '');
      if (cleanedKey) {
        desktopGeminiKeyMemory = cleanedKey;
        if (secretPath) {
          try {
            fs.mkdirSync(path.dirname(secretPath), { recursive: true });
            fs.writeFileSync(secretPath, cleanedKey, { encoding: 'utf8', mode: 0o600 });
          } catch {
            // Ignore write failure
          }
        }
      }
    }
  }

  // Optional local POESESSID for direct pathofexile.com/api/trade requests
  const poeSessPath = getPoeSessIdPath();
  if (input.clearPoeSessId) {
    poeSessIdMemory = null;
    if (poeSessPath && fs.existsSync(poeSessPath)) {
      try {
        fs.unlinkSync(poeSessPath);
      } catch {
        // Ignore unlink error
      }
    }
  } else if (typeof input.poeSessId === 'string' && input.poeSessId.trim()) {
    const cleaned = input.poeSessId.replace(/[\uFEFF\s;]+/g, '');
    if (!/^[A-Za-z0-9_-]{12,128}$/.test(cleaned)) {
      throw new Error('Некорректный формат POESESSID (ожидается строка из букв и цифр длиной 12–128 символов).');
    }
    poeSessIdMemory = cleaned;
    if (poeSessPath) {
      try {
        fs.mkdirSync(path.dirname(poeSessPath), { recursive: true });
        fs.writeFileSync(poeSessPath, cleaned, { encoding: 'utf8', mode: 0o600 });
      } catch {
        // Ignore write failure
      }
    }
  }

  saveDesktopSettingsToDisk();
  return getPublicSettings();
}
