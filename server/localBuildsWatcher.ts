import fs from 'node:fs';
import path from 'node:path';
import type { Response } from 'express';
import type { LocalBuildFile, ParsedBuild } from '../src/types/pob.ts';
import { parsePoBXml } from './pobParser.ts';

const MAX_XML_BYTES = 5 * 1024 * 1024;
const MAX_SCAN_DEPTH = 4;
const MAX_FILES = 400;

function scanXmlFiles(
  rootDir: string,
  currentDir: string,
  depth: number,
  results: LocalBuildFile[]
): void {
  if (depth > MAX_SCAN_DEPTH || results.length >= MAX_FILES) return;

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(currentDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (results.length >= MAX_FILES) break;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      scanXmlFiles(rootDir, fullPath, depth + 1, results);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.xml')) {
      try {
        const stat = fs.statSync(fullPath);
        if (stat.size > 0 && stat.size <= MAX_XML_BYTES) {
          const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
          results.push({
            fileName: entry.name,
            relativePath: rel,
            displayName: rel.replace(/\.xml$/i, ''),
            modifiedAt: stat.mtime.toISOString(),
            sizeBytes: stat.size,
          });
        }
      } catch {
        // Skip unreadable file
      }
    }
  }
}

export function listLocalPoBBuilds(buildsDir: string): {
  dirExists: boolean;
  buildsDir: string;
  files: LocalBuildFile[];
} {
  const resolved = path.resolve(buildsDir);
  let dirExists = false;
  try {
    dirExists = fs.existsSync(resolved) && fs.statSync(resolved).isDirectory();
  } catch {
    dirExists = false;
  }

  if (!dirExists) {
    return { dirExists: false, buildsDir: resolved, files: [] };
  }

  const files: LocalBuildFile[] = [];
  scanXmlFiles(resolved, resolved, 0, files);
  files.sort((a, b) => new Date(b.modifiedAt).getTime() - new Date(a.modifiedAt).getTime());

  return { dirExists: true, buildsDir: resolved, files };
}

export function loadLocalPoBBuild(buildsDir: string, relativePath: string): ParsedBuild {
  if (!relativePath || typeof relativePath !== 'string') {
    throw new Error('Не указан путь к файлу билда.');
  }

  const baseDir = path.resolve(buildsDir);
  const targetPath = path.resolve(baseDir, relativePath);

  // Strict path confinement check against path traversal
  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new Error('Доступ запрещён: файл находится за пределами папки билдов Path of Building.');
  }

  if (path.extname(targetPath).toLowerCase() !== '.xml') {
    throw new Error('Поддерживаются только .xml файлы билдов Path of Building.');
  }

  if (!fs.existsSync(targetPath)) {
    throw new Error('Файл билда не найден на диске.');
  }

  const stat = fs.statSync(targetPath);
  if (!stat.isFile()) {
    throw new Error('Указанный путь не является файлом.');
  }
  if (stat.size > MAX_XML_BYTES) {
    throw new Error('XML-файл превышает допустимый размер 5 МБ.');
  }

  const xml = fs.readFileSync(targetPath, 'utf8');
  const cleanRel = relativePath.replace(/\\/g, '/');
  return parsePoBXml(xml, `PoB · ${cleanRel}`);
}

class LocalBuildsWatchManager {
  private watcher: fs.FSWatcher | null = null;
  private watchedDir = '';
  private clients = new Set<Response>();
  private debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();

  public configure(buildsDir: string, enabled: boolean): void {
    const resolved = path.resolve(buildsDir);
    if (!enabled) {
      this.stopWatcher();
      return;
    }

    if (this.watcher && this.watchedDir === resolved) {
      return;
    }

    this.stopWatcher();

    try {
      if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
        return;
      }

      this.watchedDir = resolved;
      // recursive option is natively supported on Windows & macOS; fallback gracefully on Linux
      try {
        this.watcher = fs.watch(resolved, { recursive: true }, (_eventType, filename) => {
          this.handleFsEvent(filename);
        });
      } catch {
        this.watcher = fs.watch(resolved, (_eventType, filename) => {
          this.handleFsEvent(filename);
        });
      }

      this.watcher.on('error', () => {
        this.stopWatcher();
      });
    } catch {
      this.stopWatcher();
    }
  }

  private handleFsEvent(filename: string | Buffer | null): void {
    if (!filename) return;
    const rel = String(filename).replace(/\\/g, '/');
    if (!rel.toLowerCase().endsWith('.xml')) return;

    const existingTimer = this.debounceTimers.get(rel);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(() => {
      this.debounceTimers.delete(rel);
      this.broadcast({
        type: 'build-updated',
        relativePath: rel,
        fileName: path.basename(rel),
        updatedAt: new Date().toISOString(),
      });
    }, 350);

    this.debounceTimers.set(rel, timer);
  }

  public addClient(res: Response): void {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    this.clients.add(res);
    res.write(`data: ${JSON.stringify({ type: 'connected', watching: Boolean(this.watcher) })}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
        this.clients.delete(res);
      }
    }, 25000);

    res.on('close', () => {
      clearInterval(keepAlive);
      this.clients.delete(res);
    });
  }

  private broadcast(payload: Record<string, unknown>): void {
    const serialized = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of this.clients) {
      try {
        client.write(serialized);
      } catch {
        this.clients.delete(client);
      }
    }
  }

  public stopWatcher(): void {
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // Ignore close error
      }
      this.watcher = null;
      this.watchedDir = '';
    }
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();
  }
}

export const localBuildsWatcher = new LocalBuildsWatchManager();
