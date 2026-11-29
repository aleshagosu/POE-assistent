import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AiProvider, AppSettingsPublic } from '../src/types/pob.ts';

interface PersistedSettings {
  provider: AiProvider;
  ollamaUrl: string;
  ollamaModel: string;
  pobBuildsDir: string;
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
  ollamaUrl: 'http://localhost:11434',
  ollamaModel: 'qwen2.5:14b',
  pobBuildsDir: detectDefaultPoBBuildsDir(),
  autoWatchBuilds: true,
};

let desktopGeminiKeyMemory: string | null = null;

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

export function loadDesktopSettingsFromDisk(): void {
  const settingsPath = getSettingsFilePath();
  if (settingsPath && fs.existsSync(settingsPath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as Partial<PersistedSettings>;
      if (raw.provider === 'gemini' || raw.provider === 'ollama') {
        currentSettings.provider = raw.provider;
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

export function getPublicSettings(): AppSettingsPublic {
  return {
    provider: currentSettings.provider,
    ollamaUrl: currentSettings.ollamaUrl,
    ollamaModel: currentSettings.ollamaModel,
    pobBuildsDir: currentSettings.pobBuildsDir,
    autoWatchBuilds: currentSettings.autoWatchBuilds,
    isElectron: isElectronRuntime(),
    hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    hasDesktopGeminiKey: Boolean(desktopGeminiKeyMemory),
  };
}

export function getRuntimeSettings(): PersistedSettings {
  return { ...currentSettings };
}

export interface UpdateSettingsInput {
  provider?: AiProvider;
  ollamaUrl?: string;
  ollamaModel?: string;
  pobBuildsDir?: string;
  autoWatchBuilds?: boolean;
  desktopGeminiApiKey?: string;
  clearDesktopGeminiKey?: boolean;
}

export function updateRuntimeSettings(input: UpdateSettingsInput): AppSettingsPublic {
  if (input.provider === 'gemini' || input.provider === 'ollama') {
    currentSettings.provider = input.provider;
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
      const cleanedKey = input.desktopGeminiApiKey.trim();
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

  saveDesktopSettingsToDisk();
  return getPublicSettings();
}
