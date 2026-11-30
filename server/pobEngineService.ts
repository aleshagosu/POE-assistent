import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import type {
  BuildStats,
  PoBConstraintViolation,
  PoBEngineStatus,
  PoBItemSimulationResult,
  PoBNodeSimulationResult,
  PoBStatsDelta,
} from '../src/types/pob.ts';
import { getRuntimeSettings } from './desktopConfig.ts';
import { decodePoBCode, encodePoBCode } from './pobParser.ts';
import { POB_WORKER_LUA_SCRIPT } from './pobWorkerScript.ts';

const POB_GITHUB_REPO_URL = 'https://github.com/PathOfBuildingCommunity/PathOfBuilding.git';
const POB_GITHUB_ZIP_URL =
  'https://github.com/PathOfBuildingCommunity/PathOfBuilding/archive/refs/heads/master.zip';

const WORKER_BOOT_TIMEOUT_MS = 25000;
const WORKER_RPC_TIMEOUT_MS = 18000;
const MAX_ITEM_TEXT_BYTES = 16 * 1024;
const MAX_XML_BYTES = 5 * 1024 * 1024;

const ALLOWED_FIXED_SLOTS = new Set([
  'Weapon 1',
  'Weapon 2',
  'Weapon 1 Swap',
  'Weapon 2 Swap',
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Belt',
  'Flask 1',
  'Flask 2',
  'Flask 3',
  'Flask 4',
  'Flask 5',
  'Jewel',
]);

interface WorkerRawStats extends BuildStats {
  isChaosInoculation?: boolean;
  reqStr?: number;
  reqDex?: number;
  reqInt?: number;
}

interface PendingRpc {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

function getEngineCacheRoot(): string {
  const userData = process.env.EXILEFORGE_USER_DATA?.trim();
  const base = userData
    ? path.join(path.resolve(userData), 'pob-engine')
    : path.join(process.cwd(), '.exileforge-cache', 'pob-engine');
  return base;
}

function getGithubRepoDir(): string {
  return path.join(getEngineCacheRoot(), 'repo');
}

function getWorkerScriptPath(): string {
  return path.join(getEngineCacheRoot(), 'exileforge-pob-worker.lua');
}

function resolvePoBSrcFromCandidate(candidateDir: string): string | null {
  if (!candidateDir || !candidateDir.trim()) return null;
  const resolved = path.resolve(candidateDir.trim());
  const direct = path.join(resolved, 'HeadlessWrapper.lua');
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
    return resolved;
  }
  const nestedSrc = path.join(resolved, 'src', 'HeadlessWrapper.lua');
  if (fs.existsSync(nestedSrc) && fs.statSync(nestedSrc).isFile()) {
    return path.join(resolved, 'src');
  }
  return null;
}

function detectWindowsInstalledPoBDirs(): string[] {
  if (process.platform !== 'win32') return [];
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const programData = process.env.PROGRAMDATA || 'C:\\ProgramData';
  return [
    path.join(appData, 'Path of Building Community'),
    path.join(localAppData, 'Programs', 'Path of Building Community'),
    path.join(programData, 'Path of Building'),
    'C:\\Program Files\\Path of Building Community',
    'C:\\Program Files (x86)\\Path of Building Community',
  ];
}

function detectPoBSource(): {
  pobSrcDir: string | null;
  source: PoBEngineStatus['pobSource'];
} {
  const settings = getRuntimeSettings();

  if (settings.pobEngineDir) {
    const customSrc = resolvePoBSrcFromCandidate(settings.pobEngineDir);
    if (customSrc) {
      return { pobSrcDir: customSrc, source: 'custom' };
    }
  }

  const githubSrc = resolvePoBSrcFromCandidate(getGithubRepoDir());
  if (githubSrc) {
    return { pobSrcDir: githubSrc, source: 'github_cache' };
  }

  for (const dir of detectWindowsInstalledPoBDirs()) {
    const found = resolvePoBSrcFromCandidate(dir);
    if (found) {
      return { pobSrcDir: found, source: 'local_install' };
    }
  }

  return { pobSrcDir: null, source: 'missing' };
}

function probeLuaBinary(binPath: string): string | null {
  try {
    const res = spawnSync(binPath, ['-v'], {
      shell: false,
      encoding: 'utf8',
      timeout: 3000,
    });
    if (res.error || res.status !== 0) return null;
    const combined = `${res.stdout || ''} ${res.stderr || ''}`.trim();
    return combined.split(/\r?\n/)[0] || 'LuaJIT';
  } catch {
    return null;
  }
}

let cachedLuaProbe: { path: string | null; version?: string; checkedAt: number } | null = null;

function detectLuaJitBinary(forceRefresh = false): { path: string | null; version?: string } {
  if (!forceRefresh && cachedLuaProbe && Date.now() - cachedLuaProbe.checkedAt < 60_000) {
    return { path: cachedLuaProbe.path, version: cachedLuaProbe.version };
  }

  const isWin = process.platform === 'win32';
  const ext = isWin ? '.exe' : '';
  const candidates: string[] = [];

  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    candidates.push(path.join(resourcesPath, 'luajit', `luajit${ext}`));
  }

  candidates.push(path.join(getEngineCacheRoot(), 'bin', `luajit${ext}`));
  candidates.push(path.join(process.cwd(), 'pob-runtime', `luajit${ext}`));

  if (isWin) {
    candidates.push('luajit.exe', 'luajit', 'lua51.exe');
  } else {
    candidates.push('/usr/bin/luajit', '/usr/local/bin/luajit', 'luajit', 'lua5.1');
  }

  for (const candidate of candidates) {
    if (candidate.includes(path.sep) && !fs.existsSync(candidate)) {
      continue;
    }
    const version = probeLuaBinary(candidate);
    if (version) {
      cachedLuaProbe = { path: candidate, version, checkedAt: Date.now() };
      return { path: candidate, version };
    }
  }

  cachedLuaProbe = { path: null, checkedAt: Date.now() };
  return { path: null };
}

function readGitCommitShort(repoDir: string): string | undefined {
  try {
    const headPath = path.join(repoDir, '.git', 'HEAD');
    if (!fs.existsSync(headPath)) return undefined;
    const head = fs.readFileSync(headPath, 'utf8').trim();
    if (head.startsWith('ref: ')) {
      const refFile = path.join(repoDir, '.git', head.slice(5).trim());
      if (fs.existsSync(refFile)) {
        return fs.readFileSync(refFile, 'utf8').trim().slice(0, 7);
      }
    }
    return head.slice(0, 7) || undefined;
  } catch {
    return undefined;
  }
}

function normalizeSlotInput(rawSlot: string, socketNodeId?: string): string {
  const trimmed = rawSlot.trim();
  if (ALLOWED_FIXED_SLOTS.has(trimmed)) return trimmed;
  if (/^Jewel \d{1,6}$/.test(trimmed)) return trimmed;
  if (/^Abyssal Socket \d{1,2}$/.test(trimmed)) return trimmed;
  if (socketNodeId && /^\d{1,6}$/.test(socketNodeId.trim())) {
    return `Jewel ${socketNodeId.trim()}`;
  }
  const low = trimmed.toLowerCase();
  if (low.includes('jewel') || low.includes('джевел') || low.includes('кластер')) {
    return 'Jewel';
  }
  throw new Error(`Неподдерживаемый слот экипировки для симуляции PoB: ${trimmed}`);
}

function toBuildStats(raw: WorkerRawStats): BuildStats {
  return {
    combinedDps: Number(raw.combinedDps) || 0,
    totalDps: Number(raw.totalDps) || 0,
    fullDps: Number(raw.fullDps) || 0,
    dotDps: Number(raw.dotDps) || 0,
    igniteDps: Number(raw.igniteDps) || 0,
    poisonDps: Number(raw.poisonDps) || 0,
    bleedDps: Number(raw.bleedDps) || 0,
    averageDamage: Number(raw.averageDamage) || 0,
    attackCastRate: Number(raw.attackCastRate) || 0,
    critChance: Number(raw.critChance) || 0,
    critMultiplier: Number(raw.critMultiplier) || 0,
    hitChance: Number(raw.hitChance) || 0,
    life: Number(raw.life) || 0,
    lifeUnreserved: Number(raw.lifeUnreserved) || 0,
    lifeRegen: Number(raw.lifeRegen) || 0,
    energyShield: Number(raw.energyShield) || 0,
    mana: Number(raw.mana) || 0,
    manaUnreserved: Number(raw.manaUnreserved) || 0,
    manaRegen: Number(raw.manaRegen) || 0,
    ward: Number(raw.ward) || 0,
    totalEhp: Number(raw.totalEhp) || 0,
    physMaxHit: Number(raw.physMaxHit) || 0,
    fireMaxHit: Number(raw.fireMaxHit) || 0,
    coldMaxHit: Number(raw.coldMaxHit) || 0,
    lightningMaxHit: Number(raw.lightningMaxHit) || 0,
    chaosMaxHit: Number(raw.chaosMaxHit) || 0,
    armour: Number(raw.armour) || 0,
    evasion: Number(raw.evasion) || 0,
    physDamageReduction: Number(raw.physDamageReduction) || 0,
    evadeChance: Number(raw.evadeChance) || 0,
    blockChance: Number(raw.blockChance) || 0,
    spellBlockChance: Number(raw.spellBlockChance) || 0,
    spellSuppression: Number(raw.spellSuppression) || 0,
    fireRes: Number(raw.fireRes) || 0,
    fireResOvercap: Number(raw.fireResOvercap) || 0,
    coldRes: Number(raw.coldRes) || 0,
    coldResOvercap: Number(raw.coldResOvercap) || 0,
    lightningRes: Number(raw.lightningRes) || 0,
    lightningResOvercap: Number(raw.lightningResOvercap) || 0,
    chaosRes: Number(raw.chaosRes) || 0,
    str: Number(raw.str) || 0,
    dex: Number(raw.dex) || 0,
    int: Number(raw.int) || 0,
    movementSpeedMod: Number(raw.movementSpeedMod) || 1,
  };
}

function pctDelta(before: number, after: number): number {
  if (before > 0.0001) {
    return Number((((after - before) / before) * 100).toFixed(2));
  }
  return after > 0 ? 100 : 0;
}

export function computeStatsDelta(before: BuildStats, after: BuildStats): PoBStatsDelta {
  return {
    dpsDelta: Math.round(after.combinedDps - before.combinedDps),
    dpsPercent: pctDelta(before.combinedDps, after.combinedDps),
    ehpDelta: Math.round(after.totalEhp - before.totalEhp),
    ehpPercent: pctDelta(before.totalEhp, after.totalEhp),
    lifeDelta: Math.round(after.life - before.life),
    esDelta: Math.round(after.energyShield - before.energyShield),
    physMaxHitDelta: Math.round(after.physMaxHit - before.physMaxHit),
    fireResDelta: Math.round(after.fireRes - before.fireRes),
    coldResDelta: Math.round(after.coldRes - before.coldRes),
    lightningResDelta: Math.round(after.lightningRes - before.lightningRes),
    chaosResDelta: Math.round(after.chaosRes - before.chaosRes),
    strDelta: Math.round(after.str - before.str),
    dexDelta: Math.round(after.dex - before.dex),
    intDelta: Math.round(after.int - before.int),
    manaUnreservedDelta: Math.round(after.manaUnreserved - before.manaUnreserved),
    suppressionDelta: Math.round(after.spellSuppression - before.spellSuppression),
    blockDelta: Math.round(after.blockChance - before.blockChance),
  };
}

export function computeHardConstraints(
  before: WorkerRawStats,
  after: WorkerRawStats
): PoBConstraintViolation[] {
  const violations: PoBConstraintViolation[] = [];
  const isCI = Boolean(after.isChaosInoculation || Math.round(after.life) === 1);

  if (before.fireRes >= 75 && after.fireRes < 75) {
    violations.push({
      severity: 'critical',
      code: 'fire_res_broken',
      message: `Сломан кап Fire Res: ${Math.round(before.fireRes)}% → ${Math.round(after.fireRes)}%`,
    });
  }
  if (before.coldRes >= 75 && after.coldRes < 75) {
    violations.push({
      severity: 'critical',
      code: 'cold_res_broken',
      message: `Сломан кап Cold Res: ${Math.round(before.coldRes)}% → ${Math.round(after.coldRes)}%`,
    });
  }
  if (before.lightningRes >= 75 && after.lightningRes < 75) {
    violations.push({
      severity: 'critical',
      code: 'lightning_res_broken',
      message: `Сломан кап Lightning Res: ${Math.round(before.lightningRes)}% → ${Math.round(after.lightningRes)}%`,
    });
  }

  if (after.manaUnreserved < 0 && before.manaUnreserved >= 0) {
    violations.push({
      severity: 'critical',
      code: 'mana_reservation_overflow',
      message: `Не хватает свободной маны под ауры: ${Math.round(after.manaUnreserved)}`,
    });
  }

  if (after.reqStr && after.str < after.reqStr && before.str >= (before.reqStr || 0)) {
    violations.push({
      severity: 'critical',
      code: 'req_str_missing',
      message: `Не хватает Силы (Str): ${Math.round(after.str)} / ${Math.round(after.reqStr)}`,
    });
  }
  if (after.reqDex && after.dex < after.reqDex && before.dex >= (before.reqDex || 0)) {
    violations.push({
      severity: 'critical',
      code: 'req_dex_missing',
      message: `Не хватает Ловкости (Dex): ${Math.round(after.dex)} / ${Math.round(after.reqDex)}`,
    });
  }
  if (after.reqInt && after.int < after.reqInt && before.int >= (before.reqInt || 0)) {
    violations.push({
      severity: 'critical',
      code: 'req_int_missing',
      message: `Не хватает Интеллекта (Int): ${Math.round(after.int)} / ${Math.round(after.reqInt)}`,
    });
  }

  if (before.spellSuppression >= 100 && after.spellSuppression < 100) {
    violations.push({
      severity: 'warning',
      code: 'suppression_dropped',
      message: `Упадёт кап Spell Suppression: ${Math.round(before.spellSuppression)}% → ${Math.round(after.spellSuppression)}%`,
    });
  }

  if (!isCI && after.chaosRes - before.chaosRes <= -15) {
    violations.push({
      severity: 'warning',
      code: 'chaos_res_drop',
      message: `Просядет Chaos Res: ${Math.round(before.chaosRes)}% → ${Math.round(after.chaosRes)}%`,
    });
  }

  return violations;
}

class PoBEngineManager {
  private child: ChildProcessWithoutNullStreams | null = null;
  private bootPromise: Promise<void> | null = null;
  private syncing = false;
  private nextReqId = 1;
  private pending = new Map<number, PendingRpc>();
  private queue: Promise<unknown> = Promise.resolve();

  private activeSrcDir: string | null = null;
  private pobVersion: string | undefined;
  private treeVersion: string | undefined;
  private bootMs: number | undefined;
  private lastError: string | undefined;

  public getStatus(): PoBEngineStatus {
    const lua = detectLuaJitBinary(false);
    const { pobSrcDir, source } = detectPoBSource();
    const available = Boolean(lua.path && pobSrcDir);
    const running = Boolean(this.child && !this.child.killed && this.child.exitCode === null);
    const repoCommit =
      source === 'github_cache' ? readGitCommitShort(getGithubRepoDir()) : undefined;

    let summaryMessage: string;
    if (this.syncing) {
      summaryMessage = 'Идёт загрузка движка Path of Building с GitHub...';
    } else if (running) {
      summaryMessage = `Движок PoB ${this.pobVersion || ''} (дерево ${this.treeVersion || '3.30'}) активен · LuaJIT`;
    } else if (available) {
      summaryMessage = `Движок PoB готов к запуску (${source === 'github_cache' ? 'GitHub' : source === 'local_install' ? 'Локальный PoB' : 'Пользовательский путь'})`;
    } else if (!lua.path && !pobSrcDir) {
      summaryMessage = 'Требуется LuaJIT и исходники Path of Building (можно скачать с GitHub в Настройках)';
    } else if (!lua.path) {
      summaryMessage = 'Исходники PoB найдены, но не найден LuaJIT (используется быстрый оценщик)';
    } else {
      summaryMessage = 'LuaJIT найден — нажмите «Скачать PoB с GitHub» для точных расчётов';
    }

    return {
      available,
      running,
      syncing: this.syncing,
      luajitPath: lua.path,
      luajitVersion: lua.version,
      pobSrcDir,
      pobSource: source,
      pobVersion: this.pobVersion,
      treeVersion: this.treeVersion,
      repoCommit,
      bootMs: this.bootMs,
      lastError: this.lastError,
      summaryMessage,
    };
  }

  public isAvailable(): boolean {
    const lua = detectLuaJitBinary(false);
    const { pobSrcDir } = detectPoBSource();
    return Boolean(lua.path && pobSrcDir);
  }

  public shutdown(): void {
    if (this.child) {
      try {
        this.child.kill('SIGTERM');
      } catch {
        // Ignore kill error
      }
      this.child = null;
    }
    this.bootPromise = null;
    this.activeSrcDir = null;
    for (const [, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error('Движок Path of Building остановлен.'));
    }
    this.pending.clear();
  }

  private async ensureStarted(): Promise<void> {
    const lua = detectLuaJitBinary(false);
    const { pobSrcDir } = detectPoBSource();

    if (!lua.path) {
      throw new Error(
        'LuaJIT не найден в системе. Установите LuaJIT или используйте быстрый встроенный расчёт.'
      );
    }
    if (!pobSrcDir) {
      throw new Error(
        'Исходники Path of Building не найдены. Нажмите «Скачать / Обновить PoB с GitHub» в Настройках.'
      );
    }

    if (
      this.child &&
      !this.child.killed &&
      this.child.exitCode === null &&
      this.activeSrcDir === pobSrcDir
    ) {
      return;
    }

    if (this.bootPromise && this.activeSrcDir === pobSrcDir) {
      return this.bootPromise;
    }

    this.shutdown();
    this.activeSrcDir = pobSrcDir;
    this.lastError = undefined;

    this.bootPromise = new Promise<void>((resolve, reject) => {
      try {
        fs.mkdirSync(getEngineCacheRoot(), { recursive: true });
        const workerPath = getWorkerScriptPath();
        fs.writeFileSync(workerPath, POB_WORKER_LUA_SCRIPT, 'utf8');

        const parentDir = path.dirname(pobSrcDir);
        const runtimeLuaPaths = [
          path.join(parentDir, 'runtime', 'lua', '?.lua'),
          path.join(parentDir, 'runtime', 'lua', '?', 'init.lua'),
          path.join(pobSrcDir, 'lua', '?.lua'),
          path.join(pobSrcDir, 'lua', '?', 'init.lua'),
          path.join(pobSrcDir, '?.lua'),
          path.join(pobSrcDir, '?', 'init.lua'),
          '',
        ].join(';');

        const cExt = process.platform === 'win32' ? 'dll' : 'so';
        const runtimeCPaths = [
          path.join(parentDir, 'runtime', `?.${cExt}`),
          path.join(pobSrcDir, `?.${cExt}`),
          '',
        ].join(';');

        const proc = spawn(lua.path!, [workerPath], {
          cwd: pobSrcDir,
          shell: false,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            ...process.env,
            LUA_PATH: runtimeLuaPaths,
            LUA_CPATH: runtimeCPaths,
          },
        });

        this.child = proc;

        let settled = false;
        const stderrTail: string[] = [];

        const bootTimer = setTimeout(() => {
          if (!settled) {
            settled = true;
            this.lastError = 'Таймаут запуска движка Path of Building (25с).';
            this.shutdown();
            reject(new Error(this.lastError));
          }
        }, WORKER_BOOT_TIMEOUT_MS);

        proc.stderr.on('data', (chunk: Buffer) => {
          const text = chunk.toString('utf8').trim();
          if (text) {
            stderrTail.push(text.slice(0, 300));
            if (stderrTail.length > 15) stderrTail.shift();
          }
        });

        const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Infinity });
        rl.on('line', (line) => {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('{')) return;

          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(trimmed) as Record<string, unknown>;
          } catch {
            return;
          }

          if (msg.event === 'ready') {
            this.pobVersion = typeof msg.pobVersion === 'string' ? msg.pobVersion : undefined;
            this.treeVersion = typeof msg.treeVersion === 'string' ? msg.treeVersion : undefined;
            this.bootMs = typeof msg.bootMs === 'number' ? msg.bootMs : undefined;
            this.lastError = undefined;
            if (!settled) {
              settled = true;
              clearTimeout(bootTimer);
              resolve();
            }
            return;
          }

          if (msg.event === 'boot_error') {
            const errMsg =
              typeof msg.error === 'string'
                ? msg.error
                : 'Ошибка инициализации HeadlessWrapper.lua';
            this.lastError = errMsg;
            if (!settled) {
              settled = true;
              clearTimeout(bootTimer);
              this.shutdown();
              reject(new Error(errMsg));
            }
            return;
          }

          const id = typeof msg.id === 'number' ? msg.id : -1;
          const pendingReq = this.pending.get(id);
          if (pendingReq) {
            this.pending.delete(id);
            clearTimeout(pendingReq.timer);
            pendingReq.resolve(msg);
          }
        });

        proc.on('error', (err) => {
          this.lastError = `Не удалось запустить LuaJIT: ${err.message}`;
          if (!settled) {
            settled = true;
            clearTimeout(bootTimer);
            this.shutdown();
            reject(new Error(this.lastError));
          }
        });

        proc.on('exit', (code, signal) => {
          const detail = stderrTail.slice(-3).join(' | ');
          const reason = `Процесс PoB LuaJIT завершился (code=${code}, signal=${signal})${detail ? `: ${detail}` : ''}`;
          if (this.child === proc) {
            this.child = null;
            this.bootPromise = null;
          }
          if (!settled) {
            settled = true;
            clearTimeout(bootTimer);
            this.lastError = reason;
            reject(new Error(reason));
          }
          for (const [, p] of this.pending) {
            clearTimeout(p.timer);
            p.reject(new Error(reason));
          }
          this.pending.clear();
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.lastError = msg;
        reject(new Error(msg));
      }
    });

    return this.bootPromise;
  }

  public async warmUp(): Promise<void> {
    if (!this.isAvailable()) return;
    try {
      await this.ensureStarted();
    } catch {
      // Non-fatal during background warm-up; status captures lastError
    }
  }

  private sendRpc(
    method: string,
    params: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const task = this.queue.then(async () => {
      await this.ensureStarted();
      const proc = this.child;
      if (!proc || proc.killed || proc.exitCode !== null) {
        throw new Error('Движок PoB не запущен.');
      }

      const id = this.nextReqId++;
      const payload = JSON.stringify({ id, method, params }) + '\n';

      return new Promise<Record<string, unknown>>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(id);
          reject(new Error(`Таймаут расчёта Path of Building (${method}, >18с).`));
        }, WORKER_RPC_TIMEOUT_MS);

        this.pending.set(id, { resolve, reject, timer });
        proc.stdin.write(payload, 'utf8', (err) => {
          if (err) {
            clearTimeout(timer);
            this.pending.delete(id);
            reject(new Error(`Ошибка отправки команды в движок PoB: ${err.message}`));
          }
        });
      });
    });

    // Keep queue moving even if a single request rejects
    this.queue = task.catch(() => {});
    return task;
  }

  public async syncFromGitHub(): Promise<PoBEngineStatus> {
    if (this.syncing) {
      return this.getStatus();
    }

    this.syncing = true;
    this.lastError = undefined;
    const repoDir = getGithubRepoDir();

    try {
      fs.mkdirSync(getEngineCacheRoot(), { recursive: true });
      this.shutdown();

      const gitCheck = spawnSync('git', ['--version'], {
        shell: false,
        encoding: 'utf8',
        timeout: 4000,
      });
      const hasGit = !gitCheck.error && gitCheck.status === 0;

      if (hasGit) {
        if (fs.existsSync(path.join(repoDir, '.git'))) {
          await runProcessAsync('git', ['-C', repoDir, 'pull', '--ff-only', '--depth', '1'], 180_000);
        } else {
          if (fs.existsSync(repoDir)) {
            fs.rmSync(repoDir, { recursive: true, force: true });
          }
          await runProcessAsync(
            'git',
            ['clone', '--depth', '1', '--single-branch', POB_GITHUB_REPO_URL, repoDir],
            180_000
          );
        }
      } else {
        // Fallback without git: download official GitHub master zipball and extract via built-in OS tools
        const zipPath = path.join(getEngineCacheRoot(), 'pob-master.zip');
        const extractTmp = path.join(getEngineCacheRoot(), 'extract-tmp');

        const res = await fetch(POB_GITHUB_ZIP_URL, {
          method: 'GET',
          signal: AbortSignal.timeout(120_000),
          headers: { 'User-Agent': 'ExileForge-PoB-Companion/1.0' },
        });
        if (!res.ok) {
          throw new Error(`GitHub вернул HTTP ${res.status} при скачивании Path of Building.`);
        }
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(zipPath, buf);

        if (fs.existsSync(extractTmp)) {
          fs.rmSync(extractTmp, { recursive: true, force: true });
        }
        fs.mkdirSync(extractTmp, { recursive: true });

        if (process.platform === 'win32') {
          await runProcessAsync(
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractTmp.replace(/'/g, "''")}' -Force`,
            ],
            120_000
          );
        } else {
          await runProcessAsync('unzip', ['-qo', zipPath, '-d', extractTmp], 120_000);
        }

        const extractedRoot = path.join(extractTmp, 'PathOfBuilding-master');
        if (!fs.existsSync(path.join(extractedRoot, 'src', 'HeadlessWrapper.lua'))) {
          throw new Error('В скачанном архиве GitHub не найден src/HeadlessWrapper.lua.');
        }

        if (fs.existsSync(repoDir)) {
          fs.rmSync(repoDir, { recursive: true, force: true });
        }
        fs.renameSync(extractedRoot, repoDir);
        try {
          fs.unlinkSync(zipPath);
          fs.rmSync(extractTmp, { recursive: true, force: true });
        } catch {
          // Ignore temp cleanup errors
        }
      }

      detectLuaJitBinary(true);
      if (this.isAvailable()) {
        await this.ensureStarted();
      }
      return this.getStatus();
    } catch (err) {
      this.lastError =
        err instanceof Error ? err.message : 'Ошибка загрузки Path of Building с GitHub.';
      throw new Error(this.lastError);
    } finally {
      this.syncing = false;
    }
  }

  public async recalculateBuild(
    xml: string,
    name?: string
  ): Promise<{
    ok: boolean;
    pobVersion?: string;
    elapsedMs: number;
    stats: BuildStats;
    isChaosInoculation: boolean;
    mainSkillName?: string;
  }> {
    const buildHash = hashXml(xml);
    const res = await this.sendRpc('load_build', {
      xml,
      buildHash,
      name: name || 'ExileForge',
    });

    if (!res.ok || !res.stats) {
      throw new Error(String(res.error || 'Не удалось пересчитать билд в движке PoB.'));
    }

    const rawStats = res.stats as WorkerRawStats;
    return {
      ok: true,
      pobVersion: typeof res.pobVersion === 'string' ? res.pobVersion : this.pobVersion,
      elapsedMs: typeof res.elapsedMs === 'number' ? res.elapsedMs : 0,
      stats: toBuildStats(rawStats),
      isChaosInoculation: Boolean(rawStats.isChaosInoculation),
      mainSkillName: typeof res.mainSkillName === 'string' ? res.mainSkillName : undefined,
    };
  }

  public async simulateItemSwap(params: {
    xml: string;
    slot: string;
    itemText: string;
    socketNodeId?: string;
    includeExportCode?: boolean;
  }): Promise<PoBItemSimulationResult> {
    const itemText = params.itemText.trim();
    if (!itemText || Buffer.byteLength(itemText, 'utf8') > MAX_ITEM_TEXT_BYTES) {
      throw new Error('Некорректный текст предмета для симуляции (пустой или превышает 16 КБ).');
    }

    const slot = normalizeSlotInput(params.slot, params.socketNodeId);
    const buildHash = hashXml(params.xml);

    const res = await this.sendRpc('simulate_item', {
      xml: params.xml,
      buildHash,
      slot,
      itemText,
      includeExportXml: Boolean(params.includeExportCode),
    });

    if (!res.ok || !res.before || !res.after) {
      throw new Error(String(res.error || 'PoB не смог рассчитать замену этого предмета.'));
    }

    const rawBefore = res.before as WorkerRawStats;
    const rawAfter = res.after as WorkerRawStats;
    const before = toBuildStats(rawBefore);
    const after = toBuildStats(rawAfter);
    const delta = computeStatsDelta(before, after);
    const violations = computeHardConstraints(rawBefore, rawAfter);

    let exportedPoBCode: string | undefined;
    if (typeof res.exportedXml === 'string' && res.exportedXml.includes('<PathOfBuilding')) {
      exportedPoBCode = encodePoBCode(res.exportedXml);
    }

    return {
      ok: true,
      pobVersion: typeof res.pobVersion === 'string' ? res.pobVersion : this.pobVersion,
      slotUsed: typeof res.slotUsed === 'string' ? res.slotUsed : slot,
      itemName: typeof res.itemName === 'string' ? res.itemName : undefined,
      itemBase: typeof res.itemBase === 'string' ? res.itemBase : undefined,
      elapsedMs: typeof res.elapsedMs === 'number' ? res.elapsedMs : 0,
      before,
      after,
      delta,
      violations,
      exportedPoBCode,
    };
  }

  public async simulateItemsBatch(params: {
    xml: string;
    slot: string;
    socketNodeId?: string;
    items: Array<{ id: string; itemText: string }>;
  }): Promise<Record<string, PoBItemSimulationResult>> {
    const slot = normalizeSlotInput(params.slot, params.socketNodeId);
    const buildHash = hashXml(params.xml);

    const safeItems = params.items
      .slice(0, 15)
      .filter((it) => it.itemText && Buffer.byteLength(it.itemText, 'utf8') <= MAX_ITEM_TEXT_BYTES)
      .map((it) => ({ id: String(it.id), itemText: it.itemText.trim() }));

    if (safeItems.length === 0) return {};

    const res = await this.sendRpc('simulate_items_batch', {
      xml: params.xml,
      buildHash,
      slot,
      items: safeItems,
    });

    if (!res.ok || !res.results || typeof res.results !== 'object') {
      throw new Error(String(res.error || 'Не удалось выполнить пакетную симуляцию предметов в PoB.'));
    }

    const mapped: Record<string, PoBItemSimulationResult> = {};
    const rawMap = res.results as Record<string, Record<string, unknown>>;
    const elapsedMs = typeof res.elapsedMs === 'number' ? res.elapsedMs : 0;

    for (const [id, entry] of Object.entries(rawMap)) {
      if (!entry?.ok || !entry.before || !entry.after) continue;
      const rawBefore = entry.before as WorkerRawStats;
      const rawAfter = entry.after as WorkerRawStats;
      const before = toBuildStats(rawBefore);
      const after = toBuildStats(rawAfter);
      mapped[id] = {
        ok: true,
        pobVersion: typeof res.pobVersion === 'string' ? res.pobVersion : this.pobVersion,
        slotUsed: typeof entry.slotUsed === 'string' ? entry.slotUsed : slot,
        elapsedMs,
        before,
        after,
        delta: computeStatsDelta(before, after),
        violations: computeHardConstraints(rawBefore, rawAfter),
      };
    }

    return mapped;
  }

  public async simulateNodeToggle(params: {
    xml: string;
    nodeId: string;
  }): Promise<PoBNodeSimulationResult> {
    const nodeId = String(params.nodeId || '').trim();
    if (!/^\d{1,7}$/.test(nodeId)) {
      throw new Error('Некорректный ID нода пассивного дерева.');
    }

    const buildHash = hashXml(params.xml);
    const res = await this.sendRpc('simulate_node', {
      xml: params.xml,
      buildHash,
      nodeId,
    });

    if (!res.ok || !res.before || !res.after) {
      throw new Error(String(res.error || 'PoB не смог рассчитать влияние этого нода.'));
    }

    const rawBefore = res.before as WorkerRawStats;
    const rawAfter = res.after as WorkerRawStats;
    const before = toBuildStats(rawBefore);
    const after = toBuildStats(rawAfter);
    const delta = computeStatsDelta(before, after);
    const violations = computeHardConstraints(rawBefore, rawAfter);

    let pathDelta: PoBStatsDelta | undefined;
    if (res.pathAfter && typeof res.pathAfter === 'object') {
      const pathAfterStats = toBuildStats(res.pathAfter as WorkerRawStats);
      pathDelta = computeStatsDelta(before, pathAfterStats);
    }

    return {
      ok: true,
      pobVersion: typeof res.pobVersion === 'string' ? res.pobVersion : this.pobVersion,
      nodeId: String(res.nodeId || nodeId),
      nodeName: String(res.nodeName || ''),
      wasAllocated: Boolean(res.wasAllocated),
      pathLength: typeof res.pathLength === 'number' ? res.pathLength : 1,
      elapsedMs: typeof res.elapsedMs === 'number' ? res.elapsedMs : 0,
      before,
      after,
      delta,
      pathDelta,
      violations,
    };
  }
}

function hashXml(xml: string): string {
  return crypto.createHash('sha1').update(xml).digest('hex');
}

function runProcessAsync(cmd: string, args: string[], timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args, { shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGTERM');
      } catch {
        // Ignore
      }
      reject(new Error(`Команда ${cmd} превысила лимит времени.`));
    }, timeoutMs);

    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 2000) stderr = stderr.slice(-2000);
    });

    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    proc.on('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${cmd} завершился с кодом ${code}: ${stderr.trim() || 'неизвестная ошибка'}`));
      }
    });
  });
}

export function resolveXmlFromRequest(body: { pobCode?: unknown; xml?: unknown }): string {
  const xmlInput = typeof body.xml === 'string' ? body.xml.trim() : '';
  const codeInput = typeof body.pobCode === 'string' ? body.pobCode.trim() : '';

  if (xmlInput) {
    if (Buffer.byteLength(xmlInput, 'utf8') > MAX_XML_BYTES) {
      throw new Error('XML-файл билда превышает 5 МБ.');
    }
    if (!xmlInput.includes('<PathOfBuilding')) {
      throw new Error('Некорректный XML Path of Building.');
    }
    return xmlInput;
  }

  if (codeInput) {
    return decodePoBCode(codeInput);
  }

  throw new Error(
    'Для точного расчёта в движке PoB требуется исходный код билда (переимпортируйте билд или загрузите его из папки PoB).'
  );
}

export const pobEngine = new PoBEngineManager();
