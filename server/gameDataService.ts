import fs from 'node:fs';
import path from 'node:path';
import type {
  DecodedMasteryEffect,
  DecodedPassiveNode,
  DecodedTreeSummary,
  GameDataSyncStatus,
  ParsedBuild,
  PassiveTreeLayout,
  PassiveTreeLayoutNode,
} from '../src/types/pob.ts';

const POB_RAW_BASE =
  'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding/master';
const REPOE_BASE = 'https://repoe-fork.github.io';

const TREE_CACHE_SCHEMA_VERSION = 3;
const REPOE_CACHE_SCHEMA_VERSION = 3;
const SYNC_FRESHNESS_TTL_MS = 20 * 60 * 1000;
const MAX_LUA_BYTES = 12 * 1024 * 1024;
const MAX_JSON_BYTES = 35 * 1024 * 1024; // mods.min.json uncompressed is ~22.3 MB
const FETCH_TIMEOUT_MS = 28000;

interface CompactTreeNode {
  name: string;
  kind: 'keystone' | 'notable' | 'ascendancy' | 'mastery' | 'jewel' | 'small';
  ascendancyName?: string;
  stats: string[];
  x?: number;
  y?: number;
  isProxy?: boolean;
  isClassStart?: boolean;
}

interface CompactTreeData {
  schemaVersion?: number;
  version: string;
  parsedAt: string;
  nodesCount: number;
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  nodes: Record<string, CompactTreeNode>;
  edges?: Array<[string, string]>;
  masteryEffects: Record<string, { masteryName: string; stats: string[] }>;
}

interface CompactGemEntry {
  displayName: string;
  isSupport: boolean;
  tags: string[];
  lvl20ManaCost?: number;
  lvl20DamageEff?: number;
  lvl20ReqLevel?: number;
}

interface CompactModEntry {
  id: string;
  domain: string;
  gen: 'prefix' | 'suffix';
  ilvl: number;
  group: string;
  text: string;
  tags: string[];
  /** Ordered spawn_weights from RePoE: first matching tag wins */
  sw: Array<[string, number]>;
}

interface CompactBaseItem {
  name: string;
  itemClass: string;
  dropLevel: number;
  tags: string[];
  implicits: string[];
  esMax?: number;
  armourMax?: number;
  evasionMax?: number;
}

interface CompactBenchOption {
  itemClasses: string[];
  modText: string;
  costSummary: string;
}

interface CompactEssenceEntry {
  name: string;
  modsByClass: Record<string, string>;
}

interface CompactFossilEntry {
  name: string;
  moreTags: string[];
  noTags: string[];
  summary: string;
}

interface CompactRePoEData {
  schemaVersion: number;
  exportedVersion: string;
  syncedAt: string;
  gemsByLowerName: Record<string, CompactGemEntry>;
  gemsCount: number;
  itemMods: CompactModEntry[];
  modsCount: number;
  baseItemsByClass: Record<string, CompactBaseItem[]>;
  baseItemsCount: number;
  benchOptions: CompactBenchOption[];
  benchOptionsCount: number;
  deafeningEssences: CompactEssenceEntry[];
  essencesCount: number;
  fossils: CompactFossilEntry[];
  fossilsCount: number;
  clusterJewelsCount: number;
  clusterNotablesCount: number;
}

interface CacheMetaFile {
  pob: {
    latestTreeVersion: string;
    latestCommitSha?: string;
    latestCommitDate?: string;
    cachedTreeVersions: string[];
    syncedAt?: string;
  };
  repoe: {
    schemaVersion?: number;
    exportedVersion: string;
    gemsCount: number;
    modsCount: number;
    baseItemsCount: number;
    benchOptionsCount: number;
    essencesCount: number;
    fossilsCount: number;
    clusterJewelsCount: number;
    clusterNotablesCount: number;
    syncedAt?: string;
  };
}

const treeMemoryCache = new Map<string, CompactTreeData>();
let repoeMemoryCache: CompactRePoEData | null = null;
let lastSyncStatus: GameDataSyncStatus | null = null;
let lastSyncAtMs = 0;
let inFlightSync: Promise<GameDataSyncStatus> | null = null;

function getCacheDir(): string {
  const electronUserData = process.env.EXILEFORGE_USER_DATA?.trim();
  if (electronUserData) {
    return path.join(path.resolve(electronUserData), 'cache', 'poe-data');
  }
  return path.join(process.cwd(), '.exileforge-cache', 'poe-data');
}

function ensureCacheDir(): string {
  const dir = getCacheDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readJsonFileSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJsonFileSafe(filePath: string, data: unknown): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data), 'utf8');
  } catch {
    // Non-fatal in read-only environments
  }
}

function loadMetaFromDisk(): CacheMetaFile {
  const metaPath = path.join(getCacheDir(), 'meta.json');
  const existing = readJsonFileSafe<CacheMetaFile>(metaPath);
  if (existing && existing.pob && existing.repoe) {
    return {
      pob: existing.pob,
      repoe: {
        schemaVersion: existing.repoe.schemaVersion ?? 1,
        exportedVersion: existing.repoe.exportedVersion || '',
        gemsCount: existing.repoe.gemsCount || 0,
        modsCount: existing.repoe.modsCount || 0,
        baseItemsCount: existing.repoe.baseItemsCount || 0,
        benchOptionsCount: existing.repoe.benchOptionsCount || 0,
        essencesCount: existing.repoe.essencesCount || 0,
        fossilsCount: existing.repoe.fossilsCount || 0,
        clusterJewelsCount: existing.repoe.clusterJewelsCount || 0,
        clusterNotablesCount: existing.repoe.clusterNotablesCount || 0,
        syncedAt: existing.repoe.syncedAt,
      },
    };
  }
  return {
    pob: {
      latestTreeVersion: '',
      cachedTreeVersions: [],
    },
    repoe: {
      schemaVersion: 0,
      exportedVersion: '',
      gemsCount: 0,
      modsCount: 0,
      baseItemsCount: 0,
      benchOptionsCount: 0,
      essencesCount: 0,
      fossilsCount: 0,
      clusterJewelsCount: 0,
      clusterNotablesCount: 0,
    },
  };
}

function saveMetaToDisk(meta: CacheMetaFile): void {
  const metaPath = path.join(getCacheDir(), 'meta.json');
  writeJsonFileSafe(metaPath, meta);
}

export function normalizeTreeVersionToUnderscore(version: string): string {
  const cleaned = version.trim().replace(/\./g, '_');
  const match = cleaned.match(/^(\d+_\d+)/);
  return match ? match[1] : '';
}

export function formatTreeVersionDotted(underscoreVersion: string): string {
  return underscoreVersion.replace(/_/g, '.');
}

function compareTreeVersions(a: string, b: string): number {
  const [aMaj, aMin] = a.split('_').map((n) => Number(n) || 0);
  const [bMaj, bMin] = b.split('_').map((n) => Number(n) || 0);
  return aMaj - bMaj || aMin - bMin;
}

async function fetchAllowlistedText(url: string, maxBytes: number): Promise<string> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS is allowed for PoE knowledge base requests.');
  }
  const host = parsed.hostname.toLowerCase();
  const allowed =
    (host === 'api.github.com' &&
      parsed.pathname.startsWith('/repos/PathOfBuildingCommunity/PathOfBuilding/')) ||
    (host === 'raw.githubusercontent.com' &&
      parsed.pathname.startsWith('/PathOfBuildingCommunity/PathOfBuilding/')) ||
    host === 'repoe-fork.github.io';

  if (!allowed) {
    throw new Error(`Host/path not allowlisted: ${parsed.origin}${parsed.pathname}`);
  }

  const response = await fetch(url, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'User-Agent': 'ExileForge-PoB-Companion/1.0',
      Accept: 'application/json, text/plain, */*;q=0.5',
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} от ${host}`);
  }

  const contentLen = Number(response.headers.get('content-length') || '0');
  if (contentLen > maxBytes) {
    throw new Error(`Ответ ${host} превышает лимит размера.`);
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Error(`Тело ответа ${host} превышает лимит размера.`);
  }
  return text;
}

function unescapeLuaString(raw: string): string {
  return raw
    .replace(/\\n/g, ' ')
    .replace(/\\t/g, ' ')
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitLuaStatLines(raw: string): string[] {
  return raw
    .split(/\\n/)
    .map((part) => unescapeLuaString(part))
    .filter(Boolean);
}

function calcOrbitAnglesRad(nodesInOrbit: number): number[] {
  let degrees: number[];
  if (nodesInOrbit === 16) {
    degrees = [0, 30, 45, 60, 90, 120, 135, 150, 180, 210, 225, 240, 270, 300, 315, 330];
  } else if (nodesInOrbit === 40) {
    degrees = [
      0, 10, 20, 30, 40, 45, 50, 60, 70, 80, 90, 100, 110, 120, 130, 135, 140, 150, 160, 170, 180,
      190, 200, 210, 220, 225, 230, 240, 250, 260, 270, 280, 290, 300, 310, 315, 320, 330, 340, 350,
    ];
  } else {
    const count = Math.max(1, nodesInOrbit);
    degrees = [];
    for (let i = 0; i < count; i++) {
      degrees.push((360 * i) / count);
    }
  }
  return degrees.map((d) => (d * Math.PI) / 180);
}

function parseLuaNumericArray(block: string, keyName: string, fallback: number[]): number[] {
  const re = new RegExp(`\\["${keyName}"\\]\\s*=\\s*\\{([\\s\\S]*?)\\}`);
  const m = block.match(re);
  if (!m) return fallback;
  const nums = m[1]
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n));
  return nums.length > 0 ? nums : fallback;
}

function parsePoBTreeGroups(luaText: string): Map<number, { x: number; y: number }> {
  const groups = new Map<number, { x: number; y: number }>();
  const marker = '\n\t["groups"] = {';
  const startIdx = luaText.indexOf(marker);
  if (startIdx === -1) return groups;

  const lines = luaText.slice(startIdx + 1).split('\n');
  let seqIndex = 0;
  let currentGroupId: number | null = null;
  let gx: number | null = null;
  let gy: number | null = null;

  const flushGroup = () => {
    if (currentGroupId !== null && gx !== null && gy !== null) {
      groups.set(currentGroupId, { x: gx, y: gy });
    }
    currentGroupId = null;
    gx = null;
    gy = null;
  };

  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i].replace(/\r$/, '');
    if (rawLine === '\t},') {
      flushGroup();
      break;
    }
    if (rawLine === '\t\t{') {
      flushGroup();
      seqIndex++;
      currentGroupId = seqIndex;
      continue;
    }
    if (rawLine.startsWith('\t\t[') && rawLine.endsWith('= {')) {
      flushGroup();
      const idMatch = rawLine.match(/^\t\t\[(?:"(\d+)"|(\d+))\] = \{$/);
      if (idMatch) {
        currentGroupId = Number(idMatch[1] || idMatch[2]);
        seqIndex = Math.max(seqIndex, currentGroupId);
      }
      continue;
    }
    if (rawLine === '\t\t},') {
      flushGroup();
      continue;
    }
    if (currentGroupId === null) continue;

    if (rawLine.startsWith('\t\t\t["x"] = ')) {
      const val = Number(rawLine.slice('\t\t\t["x"] = '.length).replace(/,$/, '').trim());
      if (Number.isFinite(val)) gx = val;
    } else if (rawLine.startsWith('\t\t\t["y"] = ')) {
      const val = Number(rawLine.slice('\t\t\t["y"] = '.length).replace(/,$/, '').trim());
      if (Number.isFinite(val)) gy = val;
    }
  }

  return groups;
}

/**
 * Zero-eval line-based parser for Path of Building's generated tree.lua.
 * Extracts node metadata, mastery effects, exact PoB (x, y) coordinates, and graph edges.
 */
export function parsePoBTreeLua(luaText: string, version: string): CompactTreeData {
  // 1. Parse constants (orbitRadii & skillsPerOrbit)
  const constIdx = luaText.indexOf('\n\t["constants"] = {');
  const constSlice = constIdx !== -1 ? luaText.slice(constIdx, constIdx + 2500) : '';
  const orbitRadii = parseLuaNumericArray(constSlice, 'orbitRadii', [0, 82, 162, 335, 493, 662, 846]);
  const skillsPerOrbit = parseLuaNumericArray(constSlice, 'skillsPerOrbit', [1, 6, 16, 16, 40, 72, 72]);
  const orbitAnglesByOrbit = skillsPerOrbit.map((cnt) => calcOrbitAnglesRad(cnt));

  // 2. Parse groups (x, y centers)
  const groups = parsePoBTreeGroups(luaText);

  // 3. Parse ONLY top-level 1-tab indented ["nodes"] = { table
  const nodesMarker = '\n\t["nodes"] = {';
  const startIdx = luaText.indexOf(nodesMarker);
  if (startIdx === -1) {
    throw new Error(`В tree.lua (${version}) не найдена корневая таблица nodes.`);
  }

  // Join Lua escaped-newline string continuations (e.g. Keystones & Notables with `\` at EOL)
  const lines = luaText
    .slice(startIdx + 1)
    .replace(/\\\r?\n/g, '\\n')
    .split('\n');

  const nodes: Record<string, CompactTreeNode> = {};
  const rawOutByNode = new Map<string, string[]>();
  const masteryEffects: Record<string, { masteryName: string; stats: string[] }> = {};

  let currentNodeId: string | null = null;
  let currentName = '';
  let isKeystone = false;
  let isNotable = false;
  let isMastery = false;
  let isJewelSocket = false;
  let isProxy = false;
  let isClassStart = false;
  let ascendancyName: string | undefined;
  let groupId: number | null = null;
  let orbit: number | null = null;
  let orbitIndex: number | null = null;
  let currentStats: string[] = [];
  let currentOut: string[] = [];

  let inNodeStats = false;
  let inNodeOut = false;
  let inMasteryEffects = false;
  let inMasteryEntryStats = false;
  let currentMasteryEffectId: string | null = null;
  let currentMasteryEffectStats: string[] = [];

  const flushMasteryEffect = () => {
    if (currentMasteryEffectId && currentMasteryEffectStats.length > 0) {
      masteryEffects[currentMasteryEffectId] = {
        masteryName: currentName || 'Mastery',
        stats: currentMasteryEffectStats,
      };
    }
    currentMasteryEffectId = null;
    currentMasteryEffectStats = [];
    inMasteryEntryStats = false;
  };

  const flushNode = () => {
    if (!currentNodeId) return;
    let kind: CompactTreeNode['kind'] = 'small';
    if (isKeystone) kind = 'keystone';
    else if (ascendancyName) kind = 'ascendancy';
    else if (isMastery) kind = 'mastery';
    else if (isJewelSocket) kind = 'jewel';
    else if (isNotable) kind = 'notable';

    let x: number | undefined;
    let y: number | undefined;
    if (groupId !== null) {
      const grp = groups.get(groupId);
      if (grp) {
        const orb = orbit ?? 0;
        const radius = orbitRadii[orb] ?? 0;
        const angles = orbitAnglesByOrbit[orb] || [0];
        const angle = angles[(orbitIndex ?? 0) % angles.length] ?? 0;
        x = Math.round(grp.x + Math.sin(angle) * radius);
        y = Math.round(grp.y - Math.cos(angle) * radius);
      }
    }

    if (kind !== 'small' || currentName || x !== undefined) {
      nodes[currentNodeId] = {
        name: currentName || `Node #${currentNodeId}`,
        kind,
        ...(ascendancyName ? { ascendancyName } : {}),
        stats: currentStats,
        ...(x !== undefined && y !== undefined ? { x, y } : {}),
        ...(isProxy ? { isProxy: true } : {}),
        ...(isClassStart ? { isClassStart: true } : {}),
      };
    }

    if (currentOut.length > 0) {
      rawOutByNode.set(currentNodeId, currentOut);
    }

    currentNodeId = null;
    currentName = '';
    isKeystone = false;
    isNotable = false;
    isMastery = false;
    isJewelSocket = false;
    isProxy = false;
    isClassStart = false;
    ascendancyName = undefined;
    groupId = null;
    orbit = null;
    orbitIndex = null;
    currentStats = [];
    currentOut = [];
    inNodeStats = false;
    inNodeOut = false;
    inMasteryEffects = false;
    inMasteryEntryStats = false;
    currentMasteryEffectId = null;
    currentMasteryEffectStats = [];
  };

  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i].replace(/\r$/, '');

    if (rawLine === '\t},') {
      flushMasteryEffect();
      flushNode();
      break;
    }

    if (rawLine.startsWith('\t\t[') && rawLine.endsWith('= {')) {
      flushMasteryEffect();
      flushNode();
      const idMatch = rawLine.match(/^\t\t\[(?:"([^"]+)"|(\d+))\] = \{$/);
      if (idMatch) {
        currentNodeId = idMatch[1] || idMatch[2];
      }
      continue;
    }

    if (!currentNodeId) continue;

    if (rawLine === '\t\t},') {
      flushMasteryEffect();
      flushNode();
      continue;
    }

    if (inMasteryEffects) {
      if (rawLine === '\t\t\t},') {
        flushMasteryEffect();
        inMasteryEffects = false;
        continue;
      }
      if (rawLine === '\t\t\t\t},') {
        flushMasteryEffect();
        continue;
      }
      if (inMasteryEntryStats) {
        if (rawLine === '\t\t\t\t\t},') {
          inMasteryEntryStats = false;
          continue;
        }
        const strMatch = rawLine.match(/^\t\t\t\t\t\t"((?:\\.|[^"\\])*)",?$/);
        if (strMatch) {
          currentMasteryEffectStats.push(...splitLuaStatLines(strMatch[1]));
        }
        continue;
      }
      if (rawLine.startsWith('\t\t\t\t\t["effect"] = ')) {
        const effMatch = rawLine.match(/\["effect"\] = (\d+)/);
        if (effMatch) currentMasteryEffectId = effMatch[1];
        continue;
      }
      if (rawLine === '\t\t\t\t\t["stats"] = {') {
        inMasteryEntryStats = true;
        continue;
      }
      continue;
    }

    if (inNodeStats) {
      if (rawLine === '\t\t\t},') {
        inNodeStats = false;
        continue;
      }
      const statMatch = rawLine.match(/^\t\t\t\t"((?:\\.|[^"\\])*)",?$/);
      if (statMatch) {
        currentStats.push(...splitLuaStatLines(statMatch[1]));
      }
      continue;
    }

    if (inNodeOut) {
      if (rawLine === '\t\t\t},') {
        inNodeOut = false;
        continue;
      }
      const outMatch = rawLine.match(/^\t\t\t\t"?(\d+)"?,?$/);
      if (outMatch) {
        currentOut.push(outMatch[1]);
      }
      continue;
    }

    if (rawLine.startsWith('\t\t\t["name"] = "')) {
      const m = rawLine.match(/^\t\t\t\["name"\] = "((?:\\.|[^"\\])*)",?$/);
      if (m) currentName = unescapeLuaString(m[1]);
    } else if (rawLine.startsWith('\t\t\t["ascendancyName"] = "')) {
      const m = rawLine.match(/^\t\t\t\["ascendancyName"\] = "((?:\\.|[^"\\])*)",?$/);
      if (m) ascendancyName = unescapeLuaString(m[1]);
    } else if (rawLine === '\t\t\t["isKeystone"] = true,') {
      isKeystone = true;
    } else if (rawLine === '\t\t\t["isNotable"] = true,') {
      isNotable = true;
    } else if (rawLine === '\t\t\t["isMastery"] = true,') {
      isMastery = true;
    } else if (rawLine === '\t\t\t["isJewelSocket"] = true,') {
      isJewelSocket = true;
    } else if (rawLine === '\t\t\t["isProxy"] = true,') {
      isProxy = true;
    } else if (rawLine.startsWith('\t\t\t["classStartIndex"] = ')) {
      isClassStart = true;
    } else if (rawLine.startsWith('\t\t\t["group"] = ')) {
      const v = Number(rawLine.slice('\t\t\t["group"] = '.length).replace(/,$/, '').trim());
      if (Number.isFinite(v)) groupId = v;
    } else if (rawLine.startsWith('\t\t\t["orbit"] = ')) {
      const v = Number(rawLine.slice('\t\t\t["orbit"] = '.length).replace(/,$/, '').trim());
      if (Number.isFinite(v)) orbit = v;
    } else if (rawLine.startsWith('\t\t\t["orbitIndex"] = ')) {
      const v = Number(rawLine.slice('\t\t\t["orbitIndex"] = '.length).replace(/,$/, '').trim());
      if (Number.isFinite(v)) orbitIndex = v;
    } else if (rawLine === '\t\t\t["stats"] = {') {
      inNodeStats = true;
    } else if (rawLine === '\t\t\t["out"] = {') {
      inNodeOut = true;
    } else if (rawLine === '\t\t\t["masteryEffects"] = {') {
      inMasteryEffects = true;
    }
  }

  // Deduplicate visual edges between real positioned nodes
  const edges: Array<[string, string]> = [];
  const seenEdges = new Set<string>();
  for (const [fromId, targets] of rawOutByNode.entries()) {
    const a = nodes[fromId];
    if (!a || a.isProxy || a.isClassStart || a.kind === 'mastery' || a.x === undefined) continue;
    for (const toId of targets) {
      const b = nodes[toId];
      if (!b || b.isProxy || b.isClassStart || b.kind === 'mastery' || b.x === undefined) continue;
      if ((a.ascendancyName || '') !== (b.ascendancyName || '')) continue;
      const key = fromId < toId ? `${fromId}:${toId}` : `${toId}:${fromId}`;
      if (seenEdges.has(key)) continue;
      seenEdges.add(key);
      edges.push([fromId, toId]);
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const node of Object.values(nodes)) {
    if (node.isProxy || node.ascendancyName || node.x === undefined || node.y === undefined) continue;
    if (node.x < minX) minX = node.x;
    if (node.x > maxX) maxX = node.x;
    if (node.y < minY) minY = node.y;
    if (node.y > maxY) maxY = node.y;
  }
  if (!Number.isFinite(minX)) {
    minX = -10000;
    maxX = 10000;
    minY = -10000;
    maxY = 10000;
  }

  return {
    schemaVersion: TREE_CACHE_SCHEMA_VERSION,
    version,
    parsedAt: new Date().toISOString(),
    nodesCount: Object.keys(nodes).length,
    minX,
    maxX,
    minY,
    maxY,
    nodes,
    edges,
    masteryEffects,
  };
}

function getTreeCacheFilePath(underscoreVersion: string): string {
  return path.join(ensureCacheDir(), `tree-${underscoreVersion}.json`);
}

function loadTreeFromDisk(underscoreVersion: string): CompactTreeData | null {
  if (treeMemoryCache.has(underscoreVersion)) {
    const mem = treeMemoryCache.get(underscoreVersion)!;
    if (mem.schemaVersion === TREE_CACHE_SCHEMA_VERSION) return mem;
  }
  const filePath = path.join(getCacheDir(), `tree-${underscoreVersion}.json`);
  const parsed = readJsonFileSafe<CompactTreeData>(filePath);
  if (
    parsed &&
    parsed.schemaVersion === TREE_CACHE_SCHEMA_VERSION &&
    parsed.nodes &&
    parsed.nodesCount > 0
  ) {
    treeMemoryCache.set(underscoreVersion, parsed);
    return parsed;
  }
  return null;
}

async function downloadAndCacheTreeVersion(underscoreVersion: string): Promise<CompactTreeData> {
  if (!/^\d+_\d+$/.test(underscoreVersion)) {
    throw new Error(`Некорректная версия дерева PoB: ${underscoreVersion}`);
  }
  const url = `${POB_RAW_BASE}/src/TreeData/${underscoreVersion}/tree.lua`;
  const luaText = await fetchAllowlistedText(url, MAX_LUA_BYTES);
  const parsed = parsePoBTreeLua(luaText, underscoreVersion);
  treeMemoryCache.set(underscoreVersion, parsed);
  writeJsonFileSafe(getTreeCacheFilePath(underscoreVersion), parsed);
  return parsed;
}

export async function ensureTreeData(requestedVersion?: string): Promise<CompactTreeData | null> {
  const meta = loadMetaFromDisk();
  const normalized = requestedVersion ? normalizeTreeVersionToUnderscore(requestedVersion) : '';
  const targetVersion = normalized || meta.pob.latestTreeVersion || '3_30';

  const cached = loadTreeFromDisk(targetVersion);
  if (cached) return cached;

  try {
    const downloaded = await downloadAndCacheTreeVersion(targetVersion);
    if (!meta.pob.cachedTreeVersions.includes(targetVersion)) {
      meta.pob.cachedTreeVersions.push(targetVersion);
      meta.pob.cachedTreeVersions.sort(compareTreeVersions);
      saveMetaToDisk(meta);
    }
    return downloaded;
  } catch {
    if (meta.pob.latestTreeVersion && meta.pob.latestTreeVersion !== targetVersion) {
      const latestCached = loadTreeFromDisk(meta.pob.latestTreeVersion);
      if (latestCached) return latestCached;
    }
    const fallbackVer = meta.pob.cachedTreeVersions[meta.pob.cachedTreeVersions.length - 1];
    return fallbackVer ? loadTreeFromDisk(fallbackVer) : null;
  }
}

function loadRePoEFromDisk(): CompactRePoEData | null {
  if (repoeMemoryCache && repoeMemoryCache.schemaVersion === REPOE_CACHE_SCHEMA_VERSION) {
    return repoeMemoryCache;
  }
  const filePath = path.join(getCacheDir(), 'repoe-compact-v2.json');
  const parsed = readJsonFileSafe<CompactRePoEData>(filePath);
  if (
    parsed &&
    parsed.schemaVersion === REPOE_CACHE_SCHEMA_VERSION &&
    parsed.exportedVersion &&
    parsed.gemsByLowerName &&
    Array.isArray(parsed.itemMods)
  ) {
    repoeMemoryCache = parsed;
    return parsed;
  }
  return null;
}

function simplifyCurrencyCost(costObj: Record<string, number> | undefined): string {
  if (!costObj || typeof costObj !== 'object') return '';
  const currencyLabels: Record<string, string> = {
    CurrencyRerollRare: 'Chaos Orb',
    CurrencyUpgradeMagicToRare: 'Regal Orb',
    CurrencyAddModToRare: 'Exalted Orb',
    CurrencyModValues: 'Divine Orb',
    CurrencyUpgradeToRare: 'Orb of Alchemy',
    CurrencyRerollMagic: 'Orb of Alteration',
    CurrencyAugmentMagic: 'Orb of Augmentation',
    CurrencyConvertToNormal: 'Orb of Scouring',
    CurrencyUpgradeToMagic: 'Orb of Transmutation',
    CurrencyVaal: 'Vaal Orb',
    CurrencyArmourQuality: "Armourer's Scrap",
    CurrencyWeaponQuality: "Blacksmith's Whetstone",
    CurrencyRerollSocketNumbers: "Jeweller's Orb",
    CurrencyRerollSocketLinks: 'Orb of Fusing',
    CurrencyRerollSocketColours: 'Chromatic Orb',
  };
  return Object.entries(costObj)
    .map(([k, v]) => {
      const short = k.split('/').pop() || k;
      return `${v}x ${currencyLabels[short] || short.replace(/^Currency/, '')}`;
    })
    .join(', ');
}

const CRAFTABLE_ITEM_CLASSES = new Set([
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Shield',
  'Quiver',
  'Amulet',
  'Ring',
  'Belt',
  'Bow',
  'Wand',
  'Claw',
  'Dagger',
  'Rune Dagger',
  'Sceptre',
  'One Hand Sword',
  'Thrusting One Hand Sword',
  'One Hand Axe',
  'One Hand Mace',
  'Two Hand Sword',
  'Two Hand Axe',
  'Two Hand Mace',
  'Staff',
  'Warstaff',
  'UtilityFlask',
  'LifeFlask',
  'ManaFlask',
  'Jewel',
  'AbyssJewel',
]);

async function downloadAndCacheRePoE(remoteVersion: string): Promise<CompactRePoEData> {
  const [
    gemsRawText,
    modsRawText,
    baseItemsRawText,
    benchRawText,
    essencesRawText,
    fossilsRawText,
    clustersRawText,
    clusterNotablesRawText,
  ] = await Promise.all([
    fetchAllowlistedText(`${REPOE_BASE}/gems.min.json`, MAX_JSON_BYTES),
    fetchAllowlistedText(`${REPOE_BASE}/mods.min.json`, MAX_JSON_BYTES),
    fetchAllowlistedText(`${REPOE_BASE}/base_items.min.json`, MAX_JSON_BYTES),
    fetchAllowlistedText(`${REPOE_BASE}/crafting_bench_options.min.json`, MAX_JSON_BYTES),
    fetchAllowlistedText(`${REPOE_BASE}/essences.min.json`, MAX_JSON_BYTES),
    fetchAllowlistedText(`${REPOE_BASE}/fossils.min.json`, MAX_JSON_BYTES),
    fetchAllowlistedText(`${REPOE_BASE}/cluster_jewels.min.json`, MAX_JSON_BYTES),
    fetchAllowlistedText(`${REPOE_BASE}/cluster_jewel_notables.min.json`, MAX_JSON_BYTES),
  ]);

  // 1. Parse mods.min.json FIRST so we can resolve mod texts for essences, bench crafts, and base implicits!
  const modsRaw = JSON.parse(modsRawText) as Record<
    string,
    {
      domain?: string;
      generation_type?: string;
      required_level?: number;
      groups?: string[];
      implicit_tags?: string[];
      text?: string;
      is_essence_only?: boolean;
      spawn_weights?: Array<{ tag?: string; weight?: number }>;
    }
  >;

  const modTextById = new Map<string, string>();
  const itemMods: CompactModEntry[] = [];
  let modsCount = 0;

  for (const [modId, mod] of Object.entries(modsRaw || {})) {
    if (!mod) continue;
    modsCount++;
    const cleanText = typeof mod.text === 'string' ? mod.text.replace(/\s+/g, ' ').trim() : '';
    if (cleanText) {
      modTextById.set(modId, cleanText);
    }

    // Keep rollable item/flask/jewel prefixes & suffixes for real weight & odds calculations
    if (
      cleanText &&
      !mod.is_essence_only &&
      (mod.domain === 'item' || mod.domain === 'flask' || mod.domain === 'abyss_jewel' || mod.domain === 'jewel') &&
      (mod.generation_type === 'prefix' || mod.generation_type === 'suffix') &&
      Array.isArray(mod.spawn_weights) &&
      mod.spawn_weights.some((w) => (w?.weight || 0) > 0)
    ) {
      itemMods.push({
        id: modId,
        domain: String(mod.domain),
        gen: mod.generation_type,
        ilvl: Number(mod.required_level || 1),
        group: Array.isArray(mod.groups) && mod.groups[0] ? mod.groups[0] : modId,
        text: cleanText,
        tags: Array.isArray(mod.implicit_tags) ? mod.implicit_tags.slice(0, 6) : [],
        sw: mod.spawn_weights
          .filter((w) => typeof w?.tag === 'string')
          .map((w) => [String(w.tag), Number(w.weight || 0)] as [string, number]),
      });
    }
  }

  // 2. Parse gems.min.json
  const gemsRaw = JSON.parse(gemsRawText) as Record<
    string,
    {
      base_item?: { display_name?: string; release_state?: string };
      is_support?: boolean;
      tags?: string[];
      per_level?: Record<
        string,
        {
          costs?: { Mana?: number };
          damage_effectiveness?: number;
          required_level?: number;
        }
      >;
    }
  >;

  const gemsByLowerName: Record<string, CompactGemEntry> = {};
  let gemsCount = 0;
  for (const gem of Object.values(gemsRaw || {})) {
    const displayName = gem?.base_item?.display_name?.trim();
    if (!displayName || gem.base_item?.release_state === 'unreleased') continue;
    gemsCount++;
    const key = displayName.toLowerCase();
    if (!gemsByLowerName[key]) {
      const lvl20 = gem.per_level?.['20'];
      gemsByLowerName[key] = {
        displayName,
        isSupport: Boolean(gem.is_support),
        tags: Array.isArray(gem.tags) ? gem.tags.slice(0, 10) : [],
        lvl20ManaCost: lvl20?.costs?.Mana,
        lvl20DamageEff: lvl20?.damage_effectiveness,
        lvl20ReqLevel: lvl20?.required_level,
      };
    }
  }

  // 3. Parse base_items.min.json (keep all craftable released endgame bases per class)
  const baseItemsRaw = JSON.parse(baseItemsRawText) as Record<
    string,
    {
      name?: string;
      item_class?: string;
      drop_level?: number;
      release_state?: string;
      tags?: string[];
      implicits?: string[];
      properties?: {
        energy_shield?: { max?: number };
        armour?: { max?: number };
        evasion?: { max?: number };
      };
    }
  >;

  const baseItemsByClass: Record<string, CompactBaseItem[]> = {};
  let baseItemsCount = 0;

  for (const item of Object.values(baseItemsRaw || {})) {
    if (!item?.name || !item.item_class) continue;
    if (item.release_state !== 'released') continue;
    baseItemsCount++;
    if (!CRAFTABLE_ITEM_CLASSES.has(item.item_class)) continue;

    const resolvedImplicits = (Array.isArray(item.implicits) ? item.implicits : [])
      .map((id) => modTextById.get(id) || '')
      .filter(Boolean);

    const entry: CompactBaseItem = {
      name: item.name,
      itemClass: item.item_class,
      dropLevel: Number(item.drop_level || 1),
      tags: Array.isArray(item.tags) ? item.tags : [],
      implicits: resolvedImplicits,
      esMax: item.properties?.energy_shield?.max,
      armourMax: item.properties?.armour?.max,
      evasionMax: item.properties?.evasion?.max,
    };

    if (!baseItemsByClass[item.item_class]) {
      baseItemsByClass[item.item_class] = [];
    }
    baseItemsByClass[item.item_class].push(entry);
  }

  // Sort each class by dropLevel descending so top endgame bases are first
  for (const list of Object.values(baseItemsByClass)) {
    list.sort((a, b) => b.dropLevel - a.dropLevel);
  }

  // 4. Parse crafting_bench_options.min.json (with resolved human-readable mod text!)
  const benchRaw = JSON.parse(benchRawText) as Array<{
    item_classes?: string[];
    actions?: { add_explicit_mod?: string; add_enchant_mod?: string };
    cost?: Record<string, number>;
    bench_tier?: number;
  }>;

  const benchOptions: CompactBenchOption[] = [];
  for (const opt of Array.isArray(benchRaw) ? benchRaw : []) {
    const modId = opt?.actions?.add_explicit_mod || opt?.actions?.add_enchant_mod;
    if (!modId || !Array.isArray(opt.item_classes) || opt.item_classes.length === 0) continue;
    const modText = modTextById.get(modId) || modId;
    benchOptions.push({
      itemClasses: opt.item_classes,
      modText,
      costSummary: simplifyCurrencyCost(opt.cost),
    });
  }

  // 5. Parse essences.min.json (resolve actual mod text for Deafening / Corrupted Essences!)
  const essencesRaw = JSON.parse(essencesRawText) as Record<
    string,
    {
      name?: string;
      level?: number;
      mods?: Record<string, string>;
    }
  >;

  const deafeningEssences: CompactEssenceEntry[] = [];
  const essencesCount = Object.keys(essencesRaw || {}).length;
  for (const ess of Object.values(essencesRaw || {})) {
    if (!ess?.name) continue;
    if ((ess.level || 0) >= 7 && ess.mods) {
      const resolvedMods: Record<string, string> = {};
      for (const [cls, modId] of Object.entries(ess.mods)) {
        resolvedMods[cls] = modTextById.get(modId) || modId;
      }
      deafeningEssences.push({
        name: ess.name,
        modsByClass: resolvedMods,
      });
    }
  }

  // 6. Parse fossils.min.json (extract real Delve fossils + tag weight rules)
  const fossilsRaw = JSON.parse(fossilsRawText) as Record<
    string,
    {
      name?: string;
      positive_mod_weights?: Array<{ tag?: string; weight?: number }>;
      negative_mod_weights?: Array<{ tag?: string; weight?: number }>;
      descriptions?: Record<string, string>;
    }
  >;

  const fossils: CompactFossilEntry[] = [];
  const seenFossilNames = new Set<string>();
  for (const f of Object.values(fossilsRaw || {})) {
    const name = f?.name?.trim();
    if (!name || !name.includes('Fossil') || seenFossilNames.has(name)) continue;
    seenFossilNames.add(name);
    const moreTags = (f.positive_mod_weights || [])
      .filter((w) => typeof w?.tag === 'string' && (w.weight || 0) > 100)
      .map((w) => String(w.tag));
    const noTags = (f.negative_mod_weights || [])
      .filter((w) => typeof w?.tag === 'string' && (w.weight || 0) === 0)
      .map((w) => String(w.tag));
    const descParts = Object.values(f.descriptions || {}).filter(Boolean);
    fossils.push({
      name,
      moreTags,
      noTags,
      summary: descParts.join('; ') || name,
    });
  }

  // 7. Cluster jewels & notables
  const clustersRaw = JSON.parse(clustersRawText) as Record<string, unknown>;
  const clusterNotablesRaw = JSON.parse(clusterNotablesRawText) as unknown[];
  const clusterJewelsCount = Object.keys(clustersRaw || {}).length;
  const clusterNotablesCount = Array.isArray(clusterNotablesRaw) ? clusterNotablesRaw.length : 0;

  const compact: CompactRePoEData = {
    schemaVersion: REPOE_CACHE_SCHEMA_VERSION,
    exportedVersion: remoteVersion,
    syncedAt: new Date().toISOString(),
    gemsByLowerName,
    gemsCount,
    itemMods,
    modsCount,
    baseItemsByClass,
    baseItemsCount,
    benchOptions,
    benchOptionsCount: Array.isArray(benchRaw) ? benchRaw.length : benchOptions.length,
    deafeningEssences,
    essencesCount,
    fossils,
    fossilsCount: fossils.length,
    clusterJewelsCount,
    clusterNotablesCount,
  };

  repoeMemoryCache = compact;
  writeJsonFileSafe(path.join(ensureCacheDir(), 'repoe-compact-v2.json'), compact);
  return compact;
}

async function syncPoBSource(
  meta: CacheMetaFile,
  force: boolean
): Promise<GameDataSyncStatus['pob']> {
  const checkedAt = new Date().toISOString();
  try {
    // Use raw.githubusercontent.com GameVersions.lua instead of rate-limited api.github.com (60 req/hr limit!)
    const gameVersionsLua = await fetchAllowlistedText(
      `${POB_RAW_BASE}/src/GameVersions.lua`,
      256 * 1024
    );

    const listMatch = gameVersionsLua.match(/treeVersionList\s*=\s*\{([\s\S]*?)\}/);
    const listText = listMatch ? listMatch[1] : gameVersionsLua;
    const rawVersions = [...listText.matchAll(/"(\d+_\d+)"/g)].map((m) => m[1]);
    const uniqueVersions = [...new Set(rawVersions)].sort(compareTreeVersions);

    const latestVersion =
      uniqueVersions[uniqueVersions.length - 1] || meta.pob.latestTreeVersion || '3_30';

    const existingTree = loadTreeFromDisk(latestVersion);
    const needsDownload =
      force ||
      !existingTree ||
      existingTree.schemaVersion !== TREE_CACHE_SCHEMA_VERSION ||
      meta.pob.latestTreeVersion !== latestVersion;

    let treeData = existingTree;
    let status: 'up_to_date' | 'updated' = 'up_to_date';

    if (needsDownload) {
      treeData = await downloadAndCacheTreeVersion(latestVersion);
      status = 'updated';
    }

    meta.pob.latestTreeVersion = latestVersion;
    meta.pob.syncedAt = checkedAt;
    if (!meta.pob.cachedTreeVersions.includes(latestVersion)) {
      meta.pob.cachedTreeVersions.push(latestVersion);
      meta.pob.cachedTreeVersions.sort(compareTreeVersions);
    }

    const nodesCount = treeData?.nodesCount || 0;
    const dotted = formatTreeVersionDotted(latestVersion);

    return {
      ok: true,
      status,
      version: dotted,
      checkedAt,
      syncedAt: meta.pob.syncedAt,
      cachedTreeVersions: meta.pob.cachedTreeVersions.map(formatTreeVersionDotted),
      latestCommitDate: meta.pob.latestCommitDate,
      itemCountLabel: `${nodesCount.toLocaleString('ru-RU')} нодов`,
      detail:
        status === 'updated'
          ? `Дерево PoB ${dotted} загружено с GitHub (${nodesCount.toLocaleString('ru-RU')} нодов)`
          : `Дерево PoB ${dotted} актуально (${nodesCount.toLocaleString('ru-RU')} нодов)`,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Нет связи с GitHub';
    const fallbackVer =
      meta.pob.latestTreeVersion ||
      meta.pob.cachedTreeVersions[meta.pob.cachedTreeVersions.length - 1] ||
      '';
    const cachedTree = fallbackVer ? loadTreeFromDisk(fallbackVer) : null;

    if (cachedTree) {
      const dotted = formatTreeVersionDotted(fallbackVer);
      return {
        ok: true,
        status: 'cached_offline',
        version: dotted,
        checkedAt,
        syncedAt: meta.pob.syncedAt,
        cachedTreeVersions: meta.pob.cachedTreeVersions.map(formatTreeVersionDotted),
        latestCommitDate: meta.pob.latestCommitDate,
        itemCountLabel: `${cachedTree.nodesCount.toLocaleString('ru-RU')} нодов (кэш)`,
        detail: `Используется локальный кэш PoB ${dotted} (${errMsg})`,
      };
    }

    return {
      ok: false,
      status: 'error',
      version: '—',
      checkedAt,
      cachedTreeVersions: [],
      itemCountLabel: 'нет данных',
      detail: `Не удалось проверить GitHub PoB: ${errMsg}`,
    };
  }
}

async function syncRePoESource(
  meta: CacheMetaFile,
  force: boolean
): Promise<GameDataSyncStatus['repoe']> {
  const checkedAt = new Date().toISOString();
  try {
    const remoteVersion = (
      await fetchAllowlistedText(`${REPOE_BASE}/exported-version.txt`, 1024)
    ).trim();

    const existing = loadRePoEFromDisk();
    const needsDownload =
      force ||
      !existing ||
      existing.schemaVersion !== REPOE_CACHE_SCHEMA_VERSION ||
      existing.exportedVersion !== remoteVersion ||
      !meta.repoe.exportedVersion;

    let repoeData = existing;
    let status: 'up_to_date' | 'updated' = 'up_to_date';

    if (needsDownload) {
      repoeData = await downloadAndCacheRePoE(remoteVersion);
      status = 'updated';
    }

    meta.repoe = {
      schemaVersion: REPOE_CACHE_SCHEMA_VERSION,
      exportedVersion: remoteVersion,
      gemsCount: repoeData?.gemsCount || 0,
      modsCount: repoeData?.modsCount || 0,
      baseItemsCount: repoeData?.baseItemsCount || 0,
      benchOptionsCount: repoeData?.benchOptionsCount || 0,
      essencesCount: repoeData?.essencesCount || 0,
      fossilsCount: repoeData?.fossilsCount || 0,
      clusterJewelsCount: repoeData?.clusterJewelsCount || 0,
      clusterNotablesCount: repoeData?.clusterNotablesCount || 0,
      syncedAt: checkedAt,
    };

    const itemCountLabel = `${meta.repoe.modsCount.toLocaleString('ru-RU')} модов · ${meta.repoe.baseItemsCount.toLocaleString('ru-RU')} баз · ${meta.repoe.fossilsCount} фоссилов`;

    return {
      ok: true,
      status,
      version: remoteVersion,
      checkedAt,
      syncedAt: checkedAt,
      gemsCount: meta.repoe.gemsCount,
      modsCount: meta.repoe.modsCount,
      baseItemsCount: meta.repoe.baseItemsCount,
      benchOptionsCount: meta.repoe.benchOptionsCount,
      essencesCount: meta.repoe.essencesCount,
      fossilsCount: meta.repoe.fossilsCount,
      clusterJewelsCount: meta.repoe.clusterJewelsCount,
      clusterNotablesCount: meta.repoe.clusterNotablesCount,
      itemCountLabel,
      detail:
        status === 'updated'
          ? `Полная база крафта RePoE ${remoteVersion} обновлена (${itemCountLabel})`
          : `Полная база крафта RePoE ${remoteVersion} актуальна (${itemCountLabel})`,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Нет связи с RePoE';
    const cached = loadRePoEFromDisk();
    if (cached) {
      return {
        ok: true,
        status: 'cached_offline',
        version: cached.exportedVersion,
        checkedAt,
        syncedAt: cached.syncedAt,
        gemsCount: cached.gemsCount,
        modsCount: cached.modsCount,
        baseItemsCount: cached.baseItemsCount,
        benchOptionsCount: cached.benchOptionsCount,
        essencesCount: cached.essencesCount,
        fossilsCount: cached.fossilsCount,
        clusterJewelsCount: cached.clusterJewelsCount,
        clusterNotablesCount: cached.clusterNotablesCount,
        itemCountLabel: `${cached.modsCount.toLocaleString('ru-RU')} модов (кэш)`,
        detail: `Используется локальный кэш RePoE ${cached.exportedVersion} (${errMsg})`,
      };
    }

    return {
      ok: false,
      status: 'error',
      version: '—',
      checkedAt,
      gemsCount: 0,
      modsCount: 0,
      baseItemsCount: 0,
      benchOptionsCount: 0,
      essencesCount: 0,
      fossilsCount: 0,
      clusterJewelsCount: 0,
      clusterNotablesCount: 0,
      itemCountLabel: 'нет данных',
      detail: `Не удалось проверить RePoE: ${errMsg}`,
    };
  }
}

export async function checkAndSyncGameData(force = false): Promise<GameDataSyncStatus> {
  if (
    !force &&
    lastSyncStatus &&
    lastSyncStatus.overallStatus !== 'error' &&
    lastSyncStatus.overallStatus !== 'cached_offline' &&
    Date.now() - lastSyncAtMs < SYNC_FRESHNESS_TTL_MS
  ) {
    return lastSyncStatus;
  }

  if (inFlightSync && !force) {
    return inFlightSync;
  }

  const run = async (): Promise<GameDataSyncStatus> => {
    const startedAt = Date.now();
    const meta = loadMetaFromDisk();

    const [pob, repoe] = await Promise.all([
      syncPoBSource(meta, force),
      syncRePoESource(meta, force),
    ]);

    saveMetaToDisk(meta);

    let overallStatus: GameDataSyncStatus['overallStatus'] = 'up_to_date';
    if (!pob.ok || !repoe.ok) {
      overallStatus = 'error';
    } else if (pob.status === 'cached_offline' || repoe.status === 'cached_offline') {
      overallStatus = 'cached_offline';
    } else if (pob.status === 'updated' || repoe.status === 'updated') {
      overallStatus = 'updated';
    }

    let summaryMessage: string;
    if (overallStatus === 'up_to_date') {
      summaryMessage = `Базы PoE 1 актуальны: дерево PoB ${pob.version} (${pob.itemCountLabel}) и RePoE ${repoe.version} (${repoe.modsCount.toLocaleString('ru-RU')} модов, ${repoe.baseItemsCount.toLocaleString('ru-RU')} баз, ${repoe.fossilsCount} фоссилов).`;
    } else if (overallStatus === 'updated') {
      summaryMessage = `Базы PoE 1 обновлены: дерево PoB ${pob.version} и полная база крафта RePoE ${repoe.version} (${repoe.modsCount.toLocaleString('ru-RU')} модов).`;
    } else if (overallStatus === 'cached_offline') {
      const offlineParts: string[] = [];
      if (pob.status === 'cached_offline') offlineParts.push(pob.detail);
      if (repoe.status === 'cached_offline') offlineParts.push(repoe.detail);
      summaryMessage = `Часть проверок взята из кэша: ${offlineParts.join(' · ')}.`;
    } else {
      summaryMessage = `Часть баз PoE 1 недоступна: PoB (${pob.version}) · RePoE (${repoe.version}). Проверьте интернет или повторите проверку в Настройках.`;
    }

    const result: GameDataSyncStatus = {
      overallStatus,
      checkedAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
      summaryMessage,
      pob,
      repoe,
    };

    lastSyncStatus = result;
    lastSyncAtMs = Date.now();
    return result;
  };

  inFlightSync = run().finally(() => {
    inFlightSync = null;
  });

  return inFlightSync;
}

export function getCachedGameDataStatus(): GameDataSyncStatus | null {
  return lastSyncStatus;
}

export async function getPassiveTreeLayout(
  requestedVersion?: string
): Promise<PassiveTreeLayout | null> {
  const treeData = await ensureTreeData(requestedVersion);
  if (!treeData || !treeData.nodes) return null;

  const nodes: PassiveTreeLayoutNode[] = [];
  for (const [id, node] of Object.entries(treeData.nodes)) {
    if (node.isProxy || node.isClassStart || node.x === undefined || node.y === undefined) {
      continue;
    }
    nodes.push({
      id,
      x: node.x,
      y: node.y,
      name: node.name,
      kind: node.kind,
      ...(node.ascendancyName ? { ascendancyName: node.ascendancyName } : {}),
      stats: node.stats,
    });
  }

  return {
    version: formatTreeVersionDotted(treeData.version),
    minX: treeData.minX ?? -10000,
    maxX: treeData.maxX ?? 10000,
    minY: treeData.minY ?? -10000,
    maxY: treeData.maxY ?? 10000,
    nodes,
    edges: treeData.edges || [],
  };
}

const SPECIAL_SMALL_NODE_REGEX =
  /\b(rage|charge|fortif|impale|suppress|block|leech|minion|reserv|exposure|intimidate|onslaught|wither|blind|taunt|bleed|poison|ignite|curse|aura|banner|warcry|totem|brand|flask|convert|taken as|maximum|life on hit|es on hit|regenerate|recoup|elusive|phasing|unholy might|culling|onslaught|adrenaline)\b/i;

export async function decodeBuildTree(
  treeVersion: string,
  nodeIds: string[],
  masteryPairs: { nodeId: string; effectId: string }[]
): Promise<DecodedTreeSummary | undefined> {
  if (!nodeIds.length && !masteryPairs.length) return undefined;

  const treeData = await ensureTreeData(treeVersion);
  if (!treeData) return undefined;

  const keystones: DecodedPassiveNode[] = [];
  const ascendancyNodes: DecodedPassiveNode[] = [];
  const notables: DecodedPassiveNode[] = [];
  const specialSmallNodes: DecodedPassiveNode[] = [];
  let jewelSocketsCount = 0;
  let totalMatchedNodes = 0;

  const seenIds = new Set<string>();
  for (const rawId of nodeIds) {
    const id = String(rawId).trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);

    const node = treeData.nodes[id];
    if (!node) continue;
    totalMatchedNodes++;

    if (node.kind === 'keystone') {
      keystones.push({ id, name: node.name, kind: 'keystone', stats: node.stats });
    } else if (node.kind === 'ascendancy') {
      ascendancyNodes.push({
        id,
        name: node.name,
        kind: 'ascendancy',
        ascendancyName: node.ascendancyName,
        stats: node.stats,
      });
    } else if (node.kind === 'notable') {
      notables.push({ id, name: node.name, kind: 'notable', stats: node.stats });
    } else if (node.kind === 'jewel') {
      jewelSocketsCount++;
    } else if (
      node.kind === 'small' &&
      node.stats.length > 0 &&
      node.stats.some((st) => SPECIAL_SMALL_NODE_REGEX.test(st))
    ) {
      specialSmallNodes.push({ id, name: node.name, kind: 'small', stats: node.stats });
    }
  }

  const masteries: DecodedMasteryEffect[] = [];
  for (const pair of masteryPairs) {
    const eff = treeData.masteryEffects[String(pair.effectId)];
    const parentNode = treeData.nodes[String(pair.nodeId)];
    if (eff) {
      masteries.push({
        nodeId: String(pair.nodeId),
        effectId: String(pair.effectId),
        masteryName: parentNode?.name || eff.masteryName || 'Mastery',
        stats: eff.stats,
      });
    }
  }

  return {
    treeVersionUsed: formatTreeVersionDotted(treeData.version),
    totalMatchedNodes,
    keystones,
    ascendancyNodes,
    notables,
    masteries,
    specialSmallNodes,
    jewelSocketsCount,
  };
}

export async function enrichBuildWithGameData(build: ParsedBuild): Promise<ParsedBuild> {
  const nodeIds = Array.isArray(build.allocatedNodeIds) ? build.allocatedNodeIds : [];
  const masteryPairs = Array.isArray(build.masteryPairs) ? build.masteryPairs : [];

  if (nodeIds.length === 0 && masteryPairs.length === 0) {
    return build;
  }

  try {
    const decodedTree = await decodeBuildTree(build.treeVersion, nodeIds, masteryPairs);
    if (!decodedTree) return build;

    const hasDecodedCI = decodedTree.keystones.some(
      (k) => k.name.toLowerCase() === 'chaos inoculation'
    );
    const isCI = Boolean(build.isChaosInoculation || hasDecodedCI);
    const keystoneNames = decodedTree.keystones.map((k) => k.name);

    return {
      ...build,
      isChaosInoculation: isCI,
      keystones: keystoneNames.length > 0 ? keystoneNames : build.keystones,
      stats: isCI ? { ...build.stats, chaosRes: 100 } : build.stats,
      diagnostics: isCI
        ? build.diagnostics.filter(
            (d) =>
              d.id !== 'negative-chaos-res' &&
              d.id !== 'low-chaos-res' &&
              d.id !== 'low-hp-pool' &&
              d.id !== 'medium-hp-pool'
          )
        : build.diagnostics,
      decodedTree,
    };
  } catch {
    return build;
  }
}

export function getRePoEContextForBuild(build: ParsedBuild): string[] {
  const repoe = loadRePoEFromDisk();
  if (!repoe) return [];

  const lines: string[] = [
    `Актуальная база данных игры: RePoE ${repoe.exportedVersion} (${repoe.modsCount} модов с весами, ${repoe.baseItemsCount} баз, ${repoe.fossilsCount} фоссилов, ${repoe.essencesCount} эссенций, ${repoe.benchOptionsCount} рецептов станка)`,
  ];

  const mainGroup = build.skills.find((g) => g.isMain) || build.skills[0];
  if (mainGroup) {
    const gemNotes: string[] = [];
    for (const gem of mainGroup.gems.filter((g) => g.enabled).slice(0, 6)) {
      const lookup = repoe.gemsByLowerName[gem.name.toLowerCase()];
      if (lookup) {
        const metaParts = [
          lookup.tags.slice(0, 6).join(', '),
          lookup.lvl20ManaCost !== undefined ? `Mana(20): ${lookup.lvl20ManaCost}` : '',
          lookup.lvl20DamageEff !== undefined ? `DmgEff(20): ${lookup.lvl20DamageEff}%` : '',
        ].filter(Boolean);
        gemNotes.push(`${lookup.displayName} [${metaParts.join(' | ')}]`);
      }
    }
    if (gemNotes.length > 0) {
      lines.push(
        `Теги и параметры основной связки (RePoE ${repoe.exportedVersion}): ${gemNotes.join('; ')}`
      );
    }
  }

  return lines;
}

const SLOT_TO_REPOE_CLASSES: Record<string, string[]> = {
  Helmet: ['Helmet'],
  'Body Armour': ['Body Armour'],
  Gloves: ['Gloves'],
  Boots: ['Boots'],
  Amulet: ['Amulet'],
  'Ring 1': ['Ring'],
  'Ring 2': ['Ring'],
  Belt: ['Belt'],
  'Flask 1': ['UtilityFlask', 'LifeFlask'],
  'Flask 2': ['UtilityFlask', 'LifeFlask'],
  'Flask 3': ['UtilityFlask'],
  'Flask 4': ['UtilityFlask'],
  'Flask 5': ['UtilityFlask'],
  'Weapon 1': [
    'Bow',
    'Wand',
    'Claw',
    'Dagger',
    'Rune Dagger',
    'Sceptre',
    'One Hand Sword',
    'One Hand Axe',
    'One Hand Mace',
    'Two Hand Sword',
    'Two Hand Axe',
    'Two Hand Mace',
    'Staff',
    'Warstaff',
  ],
  'Weapon 2': ['Shield', 'Quiver', 'Wand', 'Claw', 'Dagger', 'Sceptre', 'One Hand Sword'],
};

function computeModWeightForBase(mod: CompactModEntry, baseTags: Set<string>): number {
  for (const [tag, weight] of mod.sw) {
    if (tag === 'default' || baseTags.has(tag)) {
      return weight;
    }
  }
  return 0;
}

function pickBestBaseForSlot(
  repoe: CompactRePoEData,
  slot: string,
  build?: ParsedBuild,
  currentBaseType?: string
): { selectedBase: CompactBaseItem | null; topBases: CompactBaseItem[]; targetClasses: string[] } {
  const targetClasses = SLOT_TO_REPOE_CLASSES[slot] || [slot];
  const allCandidates: CompactBaseItem[] = [];
  for (const cls of targetClasses) {
    const list = repoe.baseItemsByClass[cls];
    if (list) allCandidates.push(...list);
  }

  // 1. Exact match with user's current baseType if present
  if (currentBaseType) {
    const lowerCur = currentBaseType.toLowerCase();
    const matched = allCandidates.find((b) => b.name.toLowerCase() === lowerCur);
    if (matched) {
      const sameClass = (repoe.baseItemsByClass[matched.itemClass] || []).slice(0, 8);
      return { selectedBase: matched, topBases: sameClass, targetClasses: [matched.itemClass] };
    }
  }

  // 2. Otherwise pick top endgame base tailored to build defense profile (CI/ES vs Armour vs Evasion)
  const isCI = Boolean(build?.isChaosInoculation || (build && Math.round(build.stats.life) === 1));
  const prefersES = isCI || (build ? build.stats.energyShield > build.stats.life : false);
  const prefersArmour = build ? build.stats.armour > build.stats.evasion * 1.5 : false;
  const prefersEvasion = build ? build.stats.evasion > build.stats.armour * 1.5 : false;

  const sorted = [...allCandidates].sort((a, b) => {
    const score = (x: CompactBaseItem) => {
      let s = x.dropLevel;
      if (prefersES && x.esMax) s += 40 + x.esMax / 20;
      if (prefersArmour && x.armourMax && !prefersES) s += 30;
      if (prefersEvasion && x.evasionMax && !prefersES) s += 30;
      if (x.tags.includes('top_tier_base_item_type')) s += 15;
      return s;
    };
    return score(b) - score(a);
  });

  return {
    selectedBase: sorted[0] || null,
    topBases: sorted.slice(0, 8),
    targetClasses,
  };
}

/**
 * Generates a rich, mathematically grounded RePoE crafting sheet for a specific slot:
 * - Top endgame base items (with drop_level, implicits, defence values)
 * - Real RePoE prefix & suffix weight totals + exact T1/T2 single-roll probabilities (~1 in N) & ilvl requirements
 * - Relevant Deafening Essences (with resolved mod text)
 * - Relevant Delve Fossils (with exact tag multipliers)
 * - Real Crafting Bench options & exact currency costs
 */
export function getRePoECraftingContextForSlot(
  slot: string,
  build?: ParsedBuild,
  currentBaseType?: string
): string {
  const repoe = loadRePoEFromDisk();
  if (!repoe) return '';

  const { selectedBase, topBases, targetClasses } = pickBestBaseForSlot(
    repoe,
    slot,
    build,
    currentBaseType
  );

  const lines: string[] = [
    `=== РЕАЛЬНАЯ БАЗА КРАФТА REPOE (ПАТЧ ${repoe.exportedVersion}) ДЛЯ СЛОТА ${slot} ===`,
  ];

  // 1. Top bases
  if (topBases.length > 0) {
    const baseSummaries = topBases.slice(0, 6).map((b) => {
      const def = [
        b.esMax ? `ES до ${b.esMax}` : '',
        b.armourMax ? `Armour до ${b.armourMax}` : '',
        b.evasionMax ? `Evasion до ${b.evasionMax}` : '',
      ]
        .filter(Boolean)
        .join('/');
      const imp = b.implicits.length > 0 ? ` | Imp: ${b.implicits[0]}` : '';
      return `${b.name} (dropLvl ${b.dropLevel}${def ? `, ${def}` : ''}${imp})`;
    });
    lines.push(`Топовые базы в RePoE: ${baseSummaries.join(' ; ')}`);
  }

  // 2. Real RePoE Mod Pool Weight & Odds Calculator for selectedBase at ilvl 86
  if (selectedBase) {
    const expectedDomain = selectedBase.itemClass.includes('Flask')
      ? 'flask'
      : selectedBase.itemClass === 'AbyssJewel'
        ? 'abyss_jewel'
        : selectedBase.itemClass === 'Jewel'
          ? 'jewel'
          : 'item';
    const baseTags = new Set(selectedBase.tags);
    const prefixes: Array<{ mod: CompactModEntry; weight: number }> = [];
    const suffixes: Array<{ mod: CompactModEntry; weight: number }> = [];

    let totalPrefixWeight = 0;
    let totalSuffixWeight = 0;

    for (const mod of repoe.itemMods) {
      if (mod.domain !== expectedDomain) continue;
      if (mod.ilvl > 86) continue;
      const w = computeModWeightForBase(mod, baseTags);
      if (w <= 0) continue;
      if (mod.gen === 'prefix') {
        totalPrefixWeight += w;
        prefixes.push({ mod, weight: w });
      } else {
        totalSuffixWeight += w;
        suffixes.push({ mod, weight: w });
      }
    }

    // Group by mod.group and pick the highest-ilvl (T1) tier per group to give concise, high-value Craft-of-Exile-style odds
    const summarizeTopTiers = (
      pool: Array<{ mod: CompactModEntry; weight: number }>,
      totalWeight: number
    ) => {
      const bestByGroup = new Map<
        string,
        { mod: CompactModEntry; t1Weight: number; groupTotalWeight: number }
      >();

      for (const entry of pool) {
        const prev = bestByGroup.get(entry.mod.group);
        if (!prev) {
          bestByGroup.set(entry.mod.group, {
            mod: entry.mod,
            t1Weight: entry.weight,
            groupTotalWeight: entry.weight,
          });
        } else {
          prev.groupTotalWeight += entry.weight;
          if (entry.mod.ilvl > prev.mod.ilvl) {
            prev.mod = entry.mod;
            prev.t1Weight = entry.weight;
          }
        }
      }

      return Array.from(bestByGroup.values())
        .sort((a, b) => b.mod.ilvl - a.mod.ilvl || b.t1Weight - a.t1Weight)
        .slice(0, 14)
        .map((item) => {
          const pct = totalWeight > 0 ? (item.t1Weight / totalWeight) * 100 : 0;
          const oneIn = item.t1Weight > 0 ? Math.max(1, Math.round(totalWeight / item.t1Weight)) : 0;
          const tagsStr = item.mod.tags.length > 0 ? `[${item.mod.tags.join(',')}]` : '';
          return `  • ${item.mod.text} | T1 ilvl ${item.mod.ilvl} | вес ${item.t1Weight}/${totalWeight} (~${pct.toFixed(2)}%, ~1 из ${oneIn}) ${tagsStr}`;
        });
    };

    lines.push(
      `Расчёт весов RePoE для базы «${selectedBase.name}» (ilvl 86, теги: ${selectedBase.tags.slice(0, 6).join(', ')}):`,
      `Сумма весов префиксов: ${totalPrefixWeight} | Сумма весов суффиксов: ${totalSuffixWeight}`,
      `Ключевые T1 Префиксы (точный ilvl и шанс на 1 префикс-слот):`,
      ...summarizeTopTiers(prefixes, totalPrefixWeight),
      `Ключевые T1 Суффиксы (точный ilvl и шанс на 1 суффикс-слот):`,
      ...summarizeTopTiers(suffixes, totalSuffixWeight)
    );
  }

  // 3. Deafening Essences with resolved mod text for this slot
  const essenceHints: string[] = [];
  for (const ess of repoe.deafeningEssences) {
    for (const cls of targetClasses) {
      const modText = ess.modsByClass[cls];
      if (modText) {
        essenceHints.push(`${ess.name} -> ${modText}`);
        break;
      }
    }
    if (essenceHints.length >= 12) break;
  }
  if (essenceHints.length > 0) {
    lines.push(`Топ-эссенции (Deafening) для ${targetClasses[0]}: ${essenceHints.join(' ; ')}`);
  }

  // 4. Delve Fossils reference
  if (repoe.fossils.length > 0) {
    const keyFossils = repoe.fossils
      .filter((f) =>
        [
          'Dense Fossil',
          'Pristine Fossil',
          'Scorched Fossil',
          'Frigid Fossil',
          'Metallic Fossil',
          'Prismatic Fossil',
          'Aberrant Fossil',
          'Bound Fossil',
          'Jagged Fossil',
          'Shuddering Fossil',
          'Serrated Fossil',
          'Aetheric Fossil',
          'Lucent Fossil',
          'Fundamental Fossil',
          'Deft Fossil',
          'Corroded Fossil',
        ].includes(f.name)
      )
      .map((f) => `${f.name} (${f.summary})`);
    if (keyFossils.length > 0) {
      lines.push(`Фоссилы (Delve): ${keyFossils.join(' ; ')}`);
    }
  }

  // 5. Relevant Crafting Bench options with exact costs
  const benchMatches = repoe.benchOptions
    .filter((b) => b.itemClasses.some((c) => targetClasses.includes(c)))
    .filter(
      (b) =>
        b.modText.length > 4 &&
        !b.modText.includes('Socket') &&
        (b.costSummary.includes('Chaos') ||
          b.costSummary.includes('Divine') ||
          b.costSummary.includes('Exalted') ||
          b.costSummary.includes('Alchemy'))
    )
    .slice(0, 14)
    .map((b) => `${b.modText} (${b.costSummary})`);
  if (benchMatches.length > 0) {
    lines.push(`Примеры рецептов крафт-станка (с ценой): ${benchMatches.join(' ; ')}`);
  }

  return lines.join('\n');
}

/**
 * Builds a concise RePoE-grounded gem & patch context for the active build's main skill.
 * Helps AI audit & chat recommend ONLY real, currently obtainable PoE 1 (3.30+) gems
 * (Transfigured, Greater, Exceptional supports) and avoid removed legacy Awakened supports.
 */
export function getRePoEGemContextForBuild(build: ParsedBuild): string {
  const repoe = loadRePoEFromDisk();
  if (!repoe) return '';

  const allGems = Object.values(repoe.gemsByLowerName);
  if (allGems.length === 0) return '';

  const mainRaw = (build.mainSkillName || '').trim();
  const mainBase = mainRaw.replace(/\s+of\s+.*$/i, '').trim().toLowerCase();
  const mainEntry =
    repoe.gemsByLowerName[mainRaw.toLowerCase()] ||
    (mainBase ? repoe.gemsByLowerName[mainBase] : undefined);

  const mainTags = new Set<string>((mainEntry?.tags || []).map((t) => t.toLowerCase()));
  // Infer fallback tags from main skill name & existing linked gems if main skill wasn't found directly
  const mainGroup = build.skills.find((s) => s.isMain) || build.skills[0];
  if (mainGroup) {
    for (const gem of mainGroup.gems) {
      const entry = repoe.gemsByLowerName[gem.name.toLowerCase()];
      if (entry) {
        for (const t of entry.tags) mainTags.add(t.toLowerCase());
      }
    }
  }

  // Remove overly generic tags so matching stays relevant
  for (const generic of ['support', 'active_skill', 'strength', 'dexterity', 'intelligence', 'grants_active_skill']) {
    mainTags.delete(generic);
  }

  // 1. Transfigured variants of the main skill present in RePoE 3.30
  const transfiguredVariants = mainBase
    ? allGems
        .filter(
          (g) =>
            !g.isSupport &&
            g.displayName.toLowerCase().startsWith(`${mainBase} of `)
        )
        .map((g) => g.displayName)
        .slice(0, 6)
    : [];

  // 2. Current non-Awakened Greater supports in RePoE 3.30
  const greaterSupports = allGems
    .filter((g) => g.isSupport && /^Greater /i.test(g.displayName))
    .map((g) => g.displayName);

  // 3. Matching non-Awakened Exceptional / build-relevant supports from RePoE 3.30
  const matchingSupports = allGems
    .filter((g) => {
      if (!g.isSupport) return false;
      if (/^Awakened /i.test(g.displayName)) return false; // Removed from drop pool in 3.28+
      if (mainTags.size === 0) return false;
      return g.tags.some((t) => mainTags.has(t.toLowerCase()));
    })
    .map((g) => {
      const overlap = g.tags.filter((t) => mainTags.has(t.toLowerCase())).length;
      const isSpecial = /^Greater /i.test(g.displayName) || g.lvl20ReqLevel === undefined ? 1 : 0;
      return { name: g.displayName, score: overlap * 2 + isSpecial * 3 };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 24)
    .map((x) => x.name);

  const lines: string[] = [
    `=== АКТУАЛЬНАЯ БАЗА КАМНЕЙ RePoE ${repoe.exportedVersion} (ПРОВЕРЕНО ПОД ТЕКУЩИЙ ПАТЧ) ===`,
    `Текущая версия игры по RePoE: ${repoe.exportedVersion}. Обычные Awakened Support Gems удалены из дропа с 3.28 (legacy в Standard) — НЕ рекомендуй их!`,
  ];

  if (mainEntry) {
    lines.push(
      `Основное умение в RePoE: ${mainEntry.displayName} (теги: ${mainEntry.tags.slice(0, 10).join(', ')})`
    );
  }
  if (transfiguredVariants.length > 0) {
    lines.push(`Transfigured-варианты основного умения в ${repoe.exportedVersion}: ${transfiguredVariants.join(', ')}`);
  }
  if (greaterSupports.length > 0) {
    lines.push(`Доступные Greater-саппорты (3.28–3.30): ${greaterSupports.join(', ')}`);
  }
  if (matchingSupports.length > 0) {
    lines.push(`Релевантные актуальные саппорты из RePoE ${repoe.exportedVersion} под теги билда: ${matchingSupports.join(', ')}`);
  }

  return lines.join('\n');
}

