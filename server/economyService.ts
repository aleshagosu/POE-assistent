import fs from 'node:fs';
import path from 'node:path';
import type {
  CurrencyPriceEntry,
  EconomyCategory,
  EconomyLeagueInfo,
  EconomySnapshot,
  EconomyStatus,
} from '../src/types/pob.ts';

const POE_NINJA_BASE = 'https://poe.ninja/poe1/api';
const POE_CDN_BASE = 'https://web.poecdn.com';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes live freshness
const FETCH_TIMEOUT_MS = 14000;
const MAX_ECONOMY_BYTES = 5 * 1024 * 1024;

const ALLOWED_CATEGORIES: readonly EconomyCategory[] = [
  'Currency',
  'Thread',
  'Essence',
  'Fossil',
  'Fragment',
  'Astrolabe',
  'Omen',
  'Runegraft',
  'Tattoo',
  'Oil',
  'DeliriumOrb',
  'DivinationCard',
];

const DEFAULT_LEAGUES: EconomyLeagueInfo[] = [
  { name: 'Covens', displayName: 'Covens', url: 'covens' },
  { name: 'Hardcore Covens', displayName: 'Hardcore Covens', url: 'covenshc' },
  { name: 'Standard', displayName: 'Standard', url: 'standard' },
  { name: 'Hardcore', displayName: 'Hardcore', url: 'hardcore' },
];

interface RawPoeNinjaOverview {
  core?: {
    items?: Array<{ id?: string; name?: string; image?: string; category?: string }>;
    rates?: { divine?: number; chaos?: number };
  };
  items?: Array<{ id?: string; name?: string; image?: string; category?: string }>;
  lines?: Array<{
    id?: string;
    primaryValue?: number;
    volumePrimaryValue?: number;
    sparkline?: { totalChange?: number; data?: Array<number | null> };
  }>;
}

let cachedLeagues: EconomyLeagueInfo[] = [...DEFAULT_LEAGUES];
let activeLeague = 'Covens';
let lastEconomyStatus: EconomyStatus | null = null;
let inFlightStartupSync: Promise<EconomyStatus> | null = null;
const snapshotCache = new Map<string, { snapshot: EconomySnapshot; fetchedAtMs: number }>();

function getEconomyCacheDir(): string {
  const electronUserData = process.env.EXILEFORGE_USER_DATA?.trim();
  if (electronUserData) {
    return path.join(path.resolve(electronUserData), 'cache', 'poe-economy');
  }
  return path.join(process.cwd(), '.exileforge-cache', 'poe-economy');
}

function safeCacheFileName(league: string, category: EconomyCategory): string {
  const slug = league.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `${slug || 'league'}-${category.toLowerCase()}.json`;
}

function readDiskCache<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function writeDiskCache(filePath: string, data: unknown): void {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(data), 'utf8');
  } catch {
    // Non-fatal in read-only environments
  }
}

export function isValidEconomyCategory(val: string): val is EconomyCategory {
  return (ALLOWED_CATEGORIES as readonly string[]).includes(val);
}

export function sanitizeLeagueName(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return activeLeague;
  const known = cachedLeagues.find(
    (l) => l.name.toLowerCase() === trimmed.toLowerCase() || l.url.toLowerCase() === trimmed.toLowerCase()
  );
  if (known) return known.name;
  if (/^[A-Za-z0-9 _-]{2,48}$/.test(trimmed)) return trimmed;
  return activeLeague;
}

async function fetchPoeNinjaJson<T>(relativePath: string): Promise<T> {
  const url = `${POE_NINJA_BASE}${relativePath}`;
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'poe.ninja') {
    throw new Error('Only https://poe.ninja/poe1/api endpoints are allowed.');
  }

  const response = await fetch(url, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: {
      'User-Agent': 'ExileForge-PoB-Companion/1.0',
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`poe.ninja вернул HTTP ${response.status}`);
  }

  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_ECONOMY_BYTES) {
    throw new Error('Ответ poe.ninja превышает лимит размера.');
  }
  return JSON.parse(text) as T;
}

export async function fetchEconomyLeagues(force = false): Promise<EconomyLeagueInfo[]> {
  const leaguesCachePath = path.join(getEconomyCacheDir(), 'leagues.json');
  if (!force && cachedLeagues.length > 0 && lastEconomyStatus) {
    return cachedLeagues;
  }

  try {
    const data = await fetchPoeNinjaJson<{
      economyLeagues?: Array<{
        name?: string;
        displayName?: string;
        url?: string;
        isPrivate?: boolean;
      }>;
    }>('/data/index-state');

    const leagues = (Array.isArray(data.economyLeagues) ? data.economyLeagues : [])
      .filter((l) => l?.name && !l.isPrivate)
      .map((l) => ({
        name: String(l.name),
        displayName: String(l.displayName || l.name),
        url: String(l.url || l.name).toLowerCase(),
      }));

    if (leagues.length > 0) {
      cachedLeagues = leagues;
      if (!leagues.some((l) => l.name === activeLeague)) {
        activeLeague = leagues[0].name;
      }
      writeDiskCache(leaguesCachePath, leagues);
    }
    return cachedLeagues;
  } catch {
    const disk = readDiskCache<EconomyLeagueInfo[]>(leaguesCachePath);
    if (Array.isArray(disk) && disk.length > 0) {
      cachedLeagues = disk;
      if (!disk.some((l) => l.name === activeLeague)) {
        activeLeague = disk[0].name;
      }
    }
    return cachedLeagues;
  }
}

function normalizeImageUrl(rawImage: string | undefined): string {
  if (!rawImage) return '';
  if (rawImage.startsWith('https://')) return rawImage;
  if (rawImage.startsWith('/')) return `${POE_CDN_BASE}${rawImage}`;
  return '';
}

function parsePoeNinjaOverview(
  raw: RawPoeNinjaOverview,
  league: string,
  category: EconomyCategory
): EconomySnapshot {
  const metaById = new Map<string, { name: string; image: string; category: string }>();
  for (const item of [...(raw.core?.items || []), ...(raw.items || [])]) {
    if (!item?.id || !item?.name) continue;
    metaById.set(item.id, {
      name: String(item.name),
      image: normalizeImageUrl(item.image),
      category: String(item.category || category),
    });
  }

  const lines = Array.isArray(raw.lines) ? raw.lines : [];

  // Determine accurate Divine -> Chaos rate
  const divineLine = lines.find((l) => l.id === 'divine');
  let divineChaosRate = Number(divineLine?.primaryValue || 0);
  if (!divineChaosRate || !Number.isFinite(divineChaosRate)) {
    const invRate = Number(raw.core?.rates?.divine || 0);
    divineChaosRate = invRate > 0 ? Math.round((1 / invRate) * 10) / 10 : 0;
  }
  if (!divineChaosRate) {
    // Fallback to cached Currency snapshot for this league if we're parsing Essence/Fossil/etc.
    const curCached = snapshotCache.get(`${league}::Currency`);
    if (curCached?.snapshot.divineChaosRate) {
      divineChaosRate = curCached.snapshot.divineChaosRate;
    } else {
      divineChaosRate = 130;
    }
  }

  const items: CurrencyPriceEntry[] = [];
  const seenIds = new Set<string>();

  for (const line of lines) {
    const id = String(line?.id || '');
    if (!id || seenIds.has(id)) continue;
    const chaosValue = Number(line.primaryValue || 0);
    if (!Number.isFinite(chaosValue) || chaosValue <= 0) continue;

    seenIds.add(id);
    const meta = metaById.get(id);
    const name = meta?.name || id.replace(/-/g, ' ');
    const sparkRaw = Array.isArray(line.sparkline?.data) ? line.sparkline!.data : [];
    const sparkline = sparkRaw
      .map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0))
      .slice(-7);

    items.push({
      id,
      name,
      category: meta?.category || category,
      image: meta?.image || '',
      chaosValue: Math.round(chaosValue * 100) / 100,
      divineValue:
        divineChaosRate > 0 ? Math.round((chaosValue / divineChaosRate) * 1000) / 1000 : 0,
      volumeChaos: Math.round(Number(line.volumePrimaryValue || 0)),
      change7d: Math.round(Number(line.sparkline?.totalChange || 0) * 10) / 10,
      sparkline,
    });
  }

  // Ensure Chaos Orb itself appears on Currency view as reference (1c) if omitted by lines
  if (category === 'Currency' && !seenIds.has('chaos')) {
    const chaosMeta = metaById.get('chaos');
    items.push({
      id: 'chaos',
      name: chaosMeta?.name || 'Chaos Orb',
      category: 'Currency',
      image: chaosMeta?.image || '',
      chaosValue: 1,
      divineValue: divineChaosRate > 0 ? Math.round((1 / divineChaosRate) * 10000) / 10000 : 0,
      volumeChaos: 0,
      change7d: 0,
      sparkline: [0, 0, 0, 0, 0, 0, 0],
    });
  }

  items.sort((a, b) => b.chaosValue - a.chaosValue);

  return {
    league,
    category,
    divineChaosRate: Math.round(divineChaosRate * 10) / 10,
    updatedAt: new Date().toISOString(),
    fromCache: false,
    items,
  };
}

export async function getEconomyPrices(
  requestedLeague?: string,
  requestedCategory: EconomyCategory = 'Currency',
  force = false
): Promise<EconomySnapshot> {
  const league = sanitizeLeagueName(requestedLeague);
  const category = isValidEconomyCategory(requestedCategory) ? requestedCategory : 'Currency';
  const cacheKey = `${league}::${category}`;
  const diskPath = path.join(getEconomyCacheDir(), safeCacheFileName(league, category));

  // Return fresh in-memory cache if within TTL
  if (!force) {
    const mem = snapshotCache.get(cacheKey);
    if (mem && Date.now() - mem.fetchedAtMs < CACHE_TTL_MS) {
      return { ...mem.snapshot, fromCache: true };
    }
  }

  try {
    const query = `/economy/exchange/current/overview?league=${encodeURIComponent(league)}&type=${encodeURIComponent(category)}`;
    const raw = await fetchPoeNinjaJson<RawPoeNinjaOverview>(query);
    const snapshot = parsePoeNinjaOverview(raw, league, category);
    snapshotCache.set(cacheKey, { snapshot, fetchedAtMs: Date.now() });
    writeDiskCache(diskPath, snapshot);
    if (category === 'Currency') {
      activeLeague = league;
    }
    return snapshot;
  } catch (err) {
    // Graceful fallback to memory or disk cache
    const mem = snapshotCache.get(cacheKey);
    if (mem) {
      return { ...mem.snapshot, fromCache: true };
    }
    const disk = readDiskCache<EconomySnapshot>(diskPath);
    if (disk && Array.isArray(disk.items)) {
      snapshotCache.set(cacheKey, { snapshot: disk, fetchedAtMs: Date.now() - CACHE_TTL_MS / 2 });
      return { ...disk, fromCache: true };
    }
    throw new Error(
      `Не удалось загрузить цены ${category} для лиги ${league}: ${err instanceof Error ? err.message : 'ошибка сети'}`
    );
  }
}

export async function syncEconomyOnStartup(
  force = false,
  requestedLeague?: string
): Promise<EconomyStatus> {
  if (inFlightStartupSync && !force && !requestedLeague) {
    return inFlightStartupSync;
  }

  const run = async (): Promise<EconomyStatus> => {
    const startedAt = Date.now();
    try {
      const leagues = await fetchEconomyLeagues(force);
      const targetLeague = sanitizeLeagueName(requestedLeague || leagues[0]?.name || activeLeague);
      activeLeague = targetLeague;

      // Sync Currency, Essence, and Fossil in parallel so BOTH Currency Price tab and AI Crafter have live market rates!
      const [currencySnap] = await Promise.all([
        getEconomyPrices(targetLeague, 'Currency', force),
        getEconomyPrices(targetLeague, 'Essence', force).catch(() => null),
        getEconomyPrices(targetLeague, 'Fossil', force).catch(() => null),
      ]);

      const status: EconomyStatus = {
        ok: true,
        league: targetLeague,
        leagues,
        divineChaosRate: currencySnap.divineChaosRate,
        currencyCount: currencySnap.items.length,
        updatedAt: currencySnap.updatedAt,
        latencyMs: Date.now() - startedAt,
        fromCache: currencySnap.fromCache,
        summaryMessage: `Цены poe.ninja (${targetLeague}): 1 Divine = ${currencySnap.divineChaosRate} Chaos · ${currencySnap.items.length} валют.`,
      };
      lastEconomyStatus = status;
      return status;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Нет связи с poe.ninja';
      const status: EconomyStatus = {
        ok: false,
        league: activeLeague,
        leagues: cachedLeagues,
        divineChaosRate: 0,
        currencyCount: 0,
        updatedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        fromCache: false,
        summaryMessage: `Не удалось обновить цены валюты poe.ninja (${errMsg}).`,
        error: errMsg,
      };
      lastEconomyStatus = status;
      return status;
    }
  };

  inFlightStartupSync = run().finally(() => {
    inFlightStartupSync = null;
  });

  return inFlightStartupSync;
}

export function getCachedEconomyStatus(): EconomyStatus | null {
  return lastEconomyStatus;
}

export function getActiveEconomyLeague(): string {
  return activeLeague;
}

export function getCachedLeagues(): EconomyLeagueInfo[] {
  return cachedLeagues;
}

/**
 * Generates a compact, live-market pricing block from poe.ninja for the active league
 * so the AI Crafter and Chat calculate real Chaos/Divine costs instead of guessing.
 */
export function getLivePricesContextForCrafting(): string {
  const league = activeLeague;
  const curSnap =
    snapshotCache.get(`${league}::Currency`)?.snapshot ||
    readDiskCache<EconomySnapshot>(
      path.join(getEconomyCacheDir(), safeCacheFileName(league, 'Currency'))
    );
  const essSnap =
    snapshotCache.get(`${league}::Essence`)?.snapshot ||
    readDiskCache<EconomySnapshot>(
      path.join(getEconomyCacheDir(), safeCacheFileName(league, 'Essence'))
    );
  const fosSnap =
    snapshotCache.get(`${league}::Fossil`)?.snapshot ||
    readDiskCache<EconomySnapshot>(
      path.join(getEconomyCacheDir(), safeCacheFileName(league, 'Fossil'))
    );

  if (!curSnap) return '';

  const fmtPrice = (entry: CurrencyPriceEntry) =>
    entry.chaosValue >= curSnap.divineChaosRate * 0.8
      ? `${entry.name}: ${entry.chaosValue}c (${entry.divineValue.toFixed(2)} Div)`
      : `${entry.name}: ${entry.chaosValue}c`;

  const lines: string[] = [
    `=== ЖИВЫЕ РЫНОЧНЫЕ ЦЕНЫ ЛИГИ ${curSnap.league.toUpperCase()} (POE.NINJA) ===`,
    `Курс: 1 Divine Orb = ${curSnap.divineChaosRate} Chaos Orbs (обязательно используй этот точный курс при подсчёте бюджета и стоимости каждого шага крафта!).`,
  ];

  const keyCurrencyNames = [
    'Divine Orb',
    'Exalted Orb',
    'Veiled Orb',
    'Orb of Annulment',
    'Fracturing Orb',
    'Eldritch Chaos Orb',
    'Eldritch Orb of Annulment',
    'Eldritch Exalted Orb',
    'Orb of Conflict',
    'Greater Eldritch Ember',
    'Greater Eldritch Ichor',
    'Grand Eldritch Ember',
    'Grand Eldritch Ichor',
    'Wild Crystallised Lifeforce',
    'Vivid Crystallised Lifeforce',
    'Primal Crystallised Lifeforce',
    'Sacred Crystallised Lifeforce',
    'Mirror of Kalandra',
  ];

  const foundCurrencies = curSnap.items
    .filter((i) => keyCurrencyNames.some((n) => i.name.toLowerCase() === n.toLowerCase()))
    .map(fmtPrice);

  if (foundCurrencies.length > 0) {
    lines.push(`Ключевая валюта крафта: ${foundCurrencies.join(' | ')}`);
  }

  if (essSnap?.items?.length) {
    const topEssences = essSnap.items
      .filter((i) => i.name.startsWith('Deafening Essence of') || i.name.startsWith('Essence of '))
      .slice(0, 18)
      .map((i) => `${i.name}: ${i.chaosValue}c`);
    if (topEssences.length > 0) {
      lines.push(`Цены топ-эссенций (${curSnap.league}): ${topEssences.join(' | ')}`);
    }
  }

  if (fosSnap?.items?.length) {
    const topFossils = fosSnap.items
      .slice(0, 16)
      .map((i) => `${i.name}: ${i.chaosValue}c`);
    if (topFossils.length > 0) {
      lines.push(`Цены фоссилов (${curSnap.league}): ${topFossils.join(' | ')}`);
    }
  }

  return lines.join('\n');
}
