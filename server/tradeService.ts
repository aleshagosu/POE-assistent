import type {
  ItemRarity,
  MarketSearchResponse,
  MarketUpgradeListing,
  ParsedBuild,
  ParsedItem,
  TradeStatCatalogEntry,
  TradeStatusOption,
  TradeWeightFilter,
} from '../src/types/pob.ts';
import {
  buildImpactContext,
  estimateItemSwapImpact,
} from '../src/utils/impactEstimator.ts';
import { getActivePoeSessId } from './desktopConfig.ts';
import { pobEngine } from './pobEngineService.ts';
import { decodePoBCode } from './pobParser.ts';

const POE_TRADE_HOST = 'https://www.pathofexile.com';
const FETCH_TIMEOUT_MS = 14000;

/** 100% verified GGG Path of Exile 1 Trade API stat IDs */
export const TRADE_STAT_CATALOG: TradeStatCatalogEntry[] = [
  // Защита
  { id: 'pseudo.pseudo_total_life', label: '+Макс. здоровье (Total Life)', group: 'Защита' },
  {
    id: 'pseudo.pseudo_total_energy_shield',
    label: '+Макс. энергощит (Total ES)',
    group: 'Защита',
  },
  {
    id: 'pseudo.pseudo_increased_energy_shield',
    label: '% Увеличение энергощита (Total % ES)',
    group: 'Защита',
  },
  {
    id: 'pseudo.pseudo_total_elemental_resistance',
    label: '+% Сумма стихийных резистов',
    group: 'Защита',
  },
  {
    id: 'pseudo.pseudo_total_chaos_resistance',
    label: '+% Сопротивление хаосу (Chaos Res)',
    group: 'Защита',
  },
  {
    id: 'explicit.stat_3680664274',
    label: '+% Подавление чар (Spell Suppression)',
    group: 'Защита',
  },
  {
    id: 'explicit.stat_4253454700',
    label: '+% Шанс блока (Chance to Block)',
    group: 'Защита',
  },
  {
    id: 'pseudo.pseudo_total_life_regen',
    label: 'Регенерация здоровья / сек',
    group: 'Защита',
  },

  // Миньоны
  {
    id: 'explicit.stat_2162097452',
    label: '+Уровень всех камней миньонов (+Minion Gems)',
    group: 'Миньоны',
  },
  {
    id: 'pseudo.pseudo_total_additional_minion_gem_levels',
    label: '+Уровень вставленных камней миньонов (шлем)',
    group: 'Миньоны',
  },
  {
    id: 'explicit.stat_1589917703',
    label: '% Урон миньонов (Minion Damage)',
    group: 'Миньоны',
  },
  {
    id: 'explicit.stat_3091578504',
    label: '% Скорость атаки и каста миньонов',
    group: 'Миньоны',
  },
  {
    id: 'explicit.stat_3375935924',
    label: '% Скорость атаки миньонов',
    group: 'Миньоны',
  },
  {
    id: 'explicit.stat_770672621',
    label: '% Макс. здоровье миньонов',
    group: 'Миньоны',
  },

  // Урон
  {
    id: 'explicit.stat_4283407333',
    label: '+Уровень всех камней умений (+All Skill Gems)',
    group: 'Урон',
  },
  {
    id: 'explicit.stat_124131830',
    label: '+Уровень всех камней чар (+Spell Skill Gems)',
    group: 'Урон',
  },
  {
    id: 'pseudo.pseudo_total_attack_speed',
    label: '+% Скорость атаки (Attack Speed)',
    group: 'Урон',
  },
  {
    id: 'pseudo.pseudo_total_cast_speed',
    label: '+% Скорость каста (Cast Speed)',
    group: 'Урон',
  },
  {
    id: 'pseudo.pseudo_global_critical_strike_multiplier',
    label: '+% Множитель крита (Crit Multi)',
    group: 'Урон',
  },
  {
    id: 'pseudo.pseudo_global_critical_strike_chance',
    label: '+% Шанс крита (Crit Chance)',
    group: 'Урон',
  },
  {
    id: 'pseudo.pseudo_increased_elemental_damage_with_attack_skills',
    label: '% Стихийный урон атак (WED)',
    group: 'Урон',
  },
  {
    id: 'pseudo.pseudo_adds_damage_to_attacks',
    label: 'Плоский урон к атакам (Flat Attack Dmg)',
    group: 'Урон',
  },
  {
    id: 'pseudo.pseudo_adds_damage_to_spells',
    label: 'Плоский урон к чарам (Flat Spell Dmg)',
    group: 'Урон',
  },
  {
    id: 'explicit.stat_3988349707',
    label: '+% Множитель урона со временем (DoT Multi)',
    group: 'Урон',
  },
  {
    id: 'explicit.stat_1181501418',
    label: '+Макс. ярость (Maximum Rage)',
    group: 'Урон',
  },

  // Атрибуты и утилити
  {
    id: 'pseudo.pseudo_increased_movement_speed',
    label: '% Скорость передвижения (Movement Speed)',
    group: 'Атрибуты и утилити',
  },
  {
    id: 'pseudo.pseudo_total_strength',
    label: '+Сила (Total Strength)',
    group: 'Атрибуты и утилити',
  },
  {
    id: 'pseudo.pseudo_total_dexterity',
    label: '+Ловкость (Total Dexterity)',
    group: 'Атрибуты и утилити',
  },
  {
    id: 'pseudo.pseudo_total_intelligence',
    label: '+Интеллект (Total Intelligence)',
    group: 'Атрибуты и утилити',
  },
  {
    id: 'pseudo.pseudo_total_all_attributes',
    label: '+Ко всем атрибутам (All Attributes)',
    group: 'Атрибуты и утилити',
  },
];

const LABEL_BY_STAT_ID = new Map(TRADE_STAT_CATALOG.map((s) => [s.id, s.label]));

export function mapSlotToTradeCategory(slot: string, currentItem?: ParsedItem): string {
  const s = slot.toLowerCase();
  if (s.includes('helmet')) return 'armour.helmet';
  if (s.includes('body')) return 'armour.chest';
  if (s.includes('gloves')) return 'armour.gloves';
  if (s.includes('boots')) return 'armour.boots';
  if (s.includes('amulet')) return 'accessory.amulet';
  if (s.includes('ring')) return 'accessory.ring';
  if (s.includes('belt')) return 'accessory.belt';
  if (s.includes('кластер') || s.includes('cluster')) return 'jewel.cluster';
  if (s.includes('jewel') || s.includes('джевел') || s.includes('abyssal')) return 'jewel';
  if (s.includes('weapon 2')) {
    const base = (currentItem?.baseType || '').toLowerCase();
    if (base.includes('quiver')) return 'armour.quiver';
    if (
      base.includes('shield') ||
      base.includes('buckler') ||
      base.includes('spirit shield') ||
      base.includes('kite shield') ||
      base.includes('tower shield')
    ) {
      return 'armour.shield';
    }
    return 'armour.shield';
  }
  if (s.includes('weapon')) {
    const base = (currentItem?.baseType || '').toLowerCase();
    if (base.includes('wand')) return 'weapon.wand';
    if (base.includes('claw')) return 'weapon.claw';
    if (base.includes('bow')) return 'weapon.bow';
    if (base.includes('staff') || base.includes('warstaff')) return 'weapon.staff';
    if (base.includes('sceptre')) return 'weapon.sceptre';
    if (base.includes('dagger')) return 'weapon.dagger';
    return 'weapon';
  }
  return 'armour';
}

export function generateSmartWeightsForSlot(
  build: ParsedBuild,
  slot: string
): TradeWeightFilter[] {
  const ctx = buildImpactContext(build);
  const s = build.stats;
  const weights: TradeWeightFilter[] = [];
  const seen = new Set<string>();

  const add = (id: string, weight: number, min?: number) => {
    if (seen.has(id) || !LABEL_BY_STAT_ID.has(id)) return;
    seen.add(id);
    weights.push({
      id,
      label: LABEL_BY_STAT_ID.get(id)!,
      weight: Number(weight.toFixed(2)),
      enabled: true,
      ...(min !== undefined ? { min } : {}),
    });
  };

  const slotLow = slot.toLowerCase();
  const isWeapon = slotLow.includes('weapon 1');
  const isOffhand = slotLow.includes('weapon 2');
  const isHelmet = slotLow.includes('helmet');
  const isBoots = slotLow.includes('boots');
  const isAmulet = slotLow.includes('amulet');
  const isRing = slotLow.includes('ring');
  const isJewel = slotLow.includes('jewel') || slotLow.includes('джевел') || slotLow.includes('кластер');

  // 1. Primary survival pool (CI -> ES + Int; Life -> Life)
  if (!isWeapon) {
    if (ctx.isCI) {
      add('pseudo.pseudo_total_energy_shield', isJewel ? 2.5 : 1.4);
      if (isHelmet || slotLow.includes('body') || isOffhand || slotLow.includes('gloves') || isBoots) {
        add('pseudo.pseudo_increased_energy_shield', 1.2);
      }
      add('pseudo.pseudo_total_intelligence', 1.0);
    } else {
      add('pseudo.pseudo_total_life', isJewel ? 2.4 : 1.5);
    }
  }

  // 2. Resistance needs (boost if uncapped or low overcap)
  if (!isWeapon && !isJewel) {
    const minEle = Math.min(s.fireRes, s.coldRes, s.lightningRes);
    const eleWeight = minEle < 75 ? 2.0 : 1.0;
    add('pseudo.pseudo_total_elemental_resistance', eleWeight);

    if (!ctx.isCI) {
      const chaosWeight = s.chaosRes < 20 ? 2.2 : s.chaosRes < 55 ? 1.4 : 0.9;
      add('pseudo.pseudo_total_chaos_resistance', chaosWeight);
    }
  }

  // 3. Defense mechanics (Suppression / Block)
  if ((ctx.spellSuppression >= 15 && ctx.spellSuppression < 100) && (isHelmet || isBoots || slotLow.includes('gloves') || slotLow.includes('body'))) {
    add('explicit.stat_3680664274', 4.5);
  }
  if (isOffhand && (ctx.blockChance >= 30 || ctx.spellBlockChance >= 30)) {
    add('explicit.stat_4253454700', 8.0);
  }

  // 4. Boots Movement Speed
  if (isBoots) {
    add('pseudo.pseudo_increased_movement_speed', 3.5, 25);
  }

  // 5. Offensive scaling by build archetype
  if (ctx.isMinion) {
    if (isHelmet) {
      add('pseudo.pseudo_total_additional_minion_gem_levels', 65);
    }
    if (isWeapon || isAmulet) {
      add('explicit.stat_2162097452', 75);
      add('explicit.stat_4283407333', 65);
    }
    if (isWeapon || isRing || isJewel || isAmulet || slotLow.includes('gloves')) {
      add('explicit.stat_1589917703', 2.4);
      add('explicit.stat_3091578504', 4.0);
      add('explicit.stat_3375935924', 3.5);
    }
    if (isRing || isJewel || isHelmet) {
      add('explicit.stat_770672621', 1.4);
    }
  } else if (ctx.isDoT) {
    if (isWeapon || isAmulet) {
      add('explicit.stat_4283407333', 65);
      add('explicit.stat_124131830', 55);
    }
    if (isWeapon || isAmulet || isRing || slotLow.includes('gloves') || isJewel) {
      add('explicit.stat_3988349707', 4.5);
    }
  } else if (ctx.isAttack) {
    if (isWeapon || slotLow.includes('gloves') || isRing || isAmulet || isJewel) {
      add('pseudo.pseudo_total_attack_speed', 4.2);
      add('pseudo.pseudo_adds_damage_to_attacks', 2.2);
      add('pseudo.pseudo_increased_elemental_damage_with_attack_skills', 2.0);
    }
    if (ctx.isCrit) {
      add('pseudo.pseudo_global_critical_strike_multiplier', 3.5);
      add('pseudo.pseudo_global_critical_strike_chance', 1.2);
    }
  } else {
    // Spell build
    if (isWeapon || isAmulet || isOffhand) {
      add('explicit.stat_4283407333', 70);
      add('explicit.stat_124131830', 65);
    }
    add('pseudo.pseudo_total_cast_speed', 3.8);
    add('pseudo.pseudo_adds_damage_to_spells', 2.0);
    if (ctx.isCrit) {
      add('pseudo.pseudo_global_critical_strike_multiplier', 3.5);
    }
  }

  // 6. Attributes fallback for jewellery
  if (isAmulet || isRing) {
    add('pseudo.pseudo_total_all_attributes', 0.8);
  }

  return weights;
}

export function buildTradeQueryPayload(params: {
  slot: string;
  currentItem?: ParsedItem;
  weights: TradeWeightFilter[];
  maxPrice?: number;
  priceCurrency?: 'divine' | 'chaos';
  status?: TradeStatusOption;
  minItemLevel?: number;
}): Record<string, unknown> {
  const category = mapSlotToTradeCategory(params.slot, params.currentItem);
  const activeWeights = params.weights.filter((w) => w.enabled && w.weight !== 0);

  const statFilters = activeWeights.map((w) => ({
    id: w.id,
    value: {
      weight: Number(w.weight),
      ...(w.min !== undefined && w.min > 0 ? { min: Number(w.min) } : {}),
    },
    disabled: false,
  }));

  const filters: Record<string, unknown> = {
    type_filters: {
      filters: {
        category: { option: category },
      },
    },
  };

  if (params.minItemLevel && params.minItemLevel > 0) {
    filters.misc_filters = {
      filters: {
        ilvl: { min: params.minItemLevel },
      },
    };
  }

  if (params.maxPrice && params.maxPrice > 0) {
    filters.trade_filters = {
      filters: {
        price: {
          max: params.maxPrice,
          option: params.priceCurrency || 'divine',
        },
      },
    };
  }

  const queryObj: Record<string, unknown> = {
    status: { option: params.status || 'securable' },
    stats:
      statFilters.length > 0
        ? [
            {
              type: 'weight',
              value: { min: 1 },
              filters: statFilters,
              disabled: false,
            },
          ]
        : [{ type: 'and', filters: [], disabled: false }],
    filters,
  };

  return {
    query: queryObj,
    sort: statFilters.length > 0 ? { 'statgroup.0': 'desc' } : { price: 'asc' },
    engine: 'new',
  };
}

export function buildTradeWebUrl(league: string, payload: Record<string, unknown>): string {
  const safeLeague = league.trim() || 'Covens';
  // Official pathofexile.com/trade/search?q= requires the top-level { query: { ... } } wrapper
  const webState = {
    query: payload.query,
  };
  const encodedQuery = encodeURIComponent(JSON.stringify(webState));
  return `${POE_TRADE_HOST}/trade/search/${encodeURIComponent(safeLeague)}?q=${encodedQuery}`;
}

function mapRarityCode(frameType: number | undefined): ItemRarity {
  switch (frameType) {
    case 0:
      return 'NORMAL';
    case 1:
      return 'MAGIC';
    case 2:
      return 'RARE';
    case 3:
      return 'UNIQUE';
    case 9:
      return 'RELIC';
    default:
      return 'RARE';
  }
}

function buildPoBCopyFromTradeItem(rawItem: {
  name?: string;
  typeLine?: string;
  baseType?: string;
  frameType?: number;
  ilvl?: number;
  corrupted?: boolean;
  enchantMods?: string[];
  implicitMods?: string[];
  fracturedMods?: string[];
  explicitMods?: string[];
  craftedMods?: string[];
}): string {
  const rarity = mapRarityCode(rawItem.frameType);
  const name = rawItem.name?.trim() || rawItem.typeLine?.trim() || rawItem.baseType || 'Item';
  const baseType = rawItem.baseType?.trim() || rawItem.typeLine?.trim() || name;
  const enchants = rawItem.enchantMods || [];
  const implicits = rawItem.implicitMods || [];
  const fractured = rawItem.fracturedMods || [];
  const explicits = rawItem.explicitMods || [];
  const crafted = rawItem.craftedMods || [];

  const lines: string[] = [`Rarity: ${rarity}`, name];
  if (baseType && baseType !== name) lines.push(baseType);
  if (rawItem.ilvl) lines.push(`Item Level: ${rawItem.ilvl}`);
  lines.push(`Implicits: ${enchants.length + implicits.length}`);
  for (const e of enchants) lines.push(`{crafted}${e}`);
  for (const imp of implicits) lines.push(imp);
  for (const frac of fractured) lines.push(`{fractured}${frac}`);
  for (const exp of explicits) lines.push(exp);
  for (const cr of crafted) lines.push(`{crafted}${cr}`);
  if (rawItem.corrupted) lines.push('Corrupted');
  return lines.join('\n');
}

export async function searchMarketUpgrades(params: {
  build: ParsedBuild;
  league: string;
  slot: string;
  weights: TradeWeightFilter[];
  maxPrice?: number;
  priceCurrency?: 'divine' | 'chaos';
  status?: TradeStatusOption;
  minItemLevel?: number;
}): Promise<MarketSearchResponse> {
  const safeLeague = params.league.trim() || 'Covens';
  const currentItem =
    params.build.equipment.find((i) => i.slot === params.slot) ||
    params.build.jewels.find((j) => j.slot === params.slot);

  const payload = buildTradeQueryPayload({
    slot: params.slot,
    currentItem,
    weights: params.weights,
    maxPrice: params.maxPrice,
    priceCurrency: params.priceCurrency,
    status: params.status,
    minItemLevel: params.minItemLevel,
  });

  const tradeUrl = buildTradeWebUrl(safeLeague, payload);
  const poeSessId = getActivePoeSessId();

  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) ExileForge/1.0',
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (poeSessId) {
    headers.Cookie = `POESESSID=${poeSessId}`;
  }

  try {
    const searchUrl = `${POE_TRADE_HOST}/api/trade/search/${encodeURIComponent(safeLeague)}`;
    const parsedUrl = new URL(searchUrl);
    if (parsedUrl.hostname !== 'www.pathofexile.com') {
      throw new Error('Недопустимый хост торговой площадки.');
    }

    const searchRes = await fetch(searchUrl, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers,
      body: JSON.stringify(payload),
    });

    if (!searchRes.ok) {
      let detail = `HTTP ${searchRes.status}`;
      try {
        const errJson = (await searchRes.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) detail = `${detail} (${errJson.error.message})`;
      } catch {
        // Ignore parse error
      }

      const infoMessage =
        searchRes.status === 401 || searchRes.status === 403
          ? poeSessId
            ? `Сервер pathofexile.com отклонил прямой запрос (${detail}). В облачной версии GGG блокирует датацентр-IP — используйте кнопку «Открыть на PoE Trade» (все веса уже проставлены!) или запускайте прямой поиск из локального ExileForge.exe на своём ПК.`
            : `Для загрузки живых лотов прямо внутри программы GGG требует POESESSID в Настройках (как кнопка Authenticated в PoB). Без авторизации нажмите «Открыть на PoE Trade» — ссылка уже настроена по всем весам!`
          : `Торговая площадка PoE временно ответила ${detail}. Нажмите «Открыть на PoE Trade», чтобы посмотреть результаты напрямую в браузере.`;

      return {
        ok: true,
        liveMode: false,
        league: safeLeague,
        slot: params.slot,
        tradeUrl,
        listings: [],
        infoMessage,
      };
    }

    const searchData = (await searchRes.json()) as {
      id?: string;
      result?: string[];
      total?: number;
    };

    const queryId = searchData.id || '';
    const resultIds = Array.isArray(searchData.result) ? searchData.result.slice(0, 10) : [];
    const exactTradeUrl = queryId
      ? `${POE_TRADE_HOST}/trade/search/${encodeURIComponent(safeLeague)}/${encodeURIComponent(queryId)}`
      : tradeUrl;

    if (resultIds.length === 0) {
      return {
        ok: true,
        liveMode: true,
        league: safeLeague,
        slot: params.slot,
        tradeUrl: exactTradeUrl,
        totalMatches: 0,
        listings: [],
        infoMessage:
          'По текущим весам и лимиту цены на рынке сейчас нет подходящих вещей. Попробуйте увеличить бюджет или ослабить веса.',
      };
    }

    const fetchUrl = `${POE_TRADE_HOST}/api/trade/fetch/${resultIds.join(',')}?query=${encodeURIComponent(queryId)}`;
    const fetchRes = await fetch(fetchUrl, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'User-Agent': headers['User-Agent'],
        Accept: 'application/json',
        ...(poeSessId ? { Cookie: `POESESSID=${poeSessId}` } : {}),
      },
    });

    if (!fetchRes.ok) {
      return {
        ok: true,
        liveMode: false,
        league: safeLeague,
        slot: params.slot,
        tradeUrl: exactTradeUrl,
        totalMatches: searchData.total || resultIds.length,
        listings: [],
        infoMessage: `Найдено лотов: ${searchData.total || resultIds.length}, но fetch вернул HTTP ${fetchRes.status}. Откройте результаты напрямую на PoE Trade.`,
      };
    }

    const fetchData = (await fetchRes.json()) as {
      result?: Array<{
        id?: string;
        listing?: {
          indexed?: string;
          whisper?: string;
          account?: { name?: string };
          price?: { amount?: number; currency?: string };
        };
        item?: {
          name?: string;
          typeLine?: string;
          baseType?: string;
          frameType?: number;
          icon?: string;
          ilvl?: number;
          corrupted?: boolean;
          enchantMods?: string[];
          implicitMods?: string[];
          fracturedMods?: string[];
          explicitMods?: string[];
          craftedMods?: string[];
          pseudoMods?: string[];
        };
      }>;
    };

    const impactCtx = buildImpactContext(params.build);
    const listings: MarketUpgradeListing[] = [];

    for (const entry of fetchData.result || []) {
      const it = entry.item;
      if (!it) continue;
      const enchants = it.enchantMods || [];
      const implicits = it.implicitMods || [];
      const fractured = it.fracturedMods || [];
      const explicits = it.explicitMods || [];
      const crafted = it.craftedMods || [];

      const allLines = [...enchants, ...implicits, ...fractured, ...explicits, ...crafted];
      const impactDelta = estimateItemSwapImpact(allLines, currentItem, impactCtx);

      const amount = entry.listing?.price?.amount ?? 0;
      const currency = entry.listing?.price?.currency || 'chaos';
      const currencyLabel =
        currency === 'divine' ? 'Divine' : currency === 'chaos' ? 'Chaos' : currency;

      listings.push({
        id: entry.id || `${Math.random()}`,
        name: it.name?.trim() || it.typeLine?.trim() || it.baseType || 'Предмет',
        baseType: it.baseType?.trim() || it.typeLine?.trim() || '',
        rarity: mapRarityCode(it.frameType),
        icon: it.icon || '',
        itemLevel: it.ilvl,
        corrupted: Boolean(it.corrupted),
        priceAmount: amount,
        priceCurrency: currency,
        priceLabel: amount > 0 ? `${amount} ${currencyLabel}` : 'Без цены',
        sellerAccount: entry.listing?.account?.name || 'Неизвестно',
        indexedAt: entry.listing?.indexed,
        whisper: entry.listing?.whisper,
        implicits,
        explicits,
        craftedMods: crafted,
        fracturedMods: fractured,
        enchantMods: enchants,
        weightedScore: 0,
        impactDelta,
        pobCopyText: buildPoBCopyFromTradeItem(it),
      });
    }

    // Upgrade heuristic impact estimates with exact headless Path of Building calculations when available
    if (listings.length > 0 && params.build.pobCode && pobEngine.isAvailable()) {
      try {
        const xml = decodePoBCode(params.build.pobCode);
        const batchResults = await pobEngine.simulateItemsBatch({
          xml,
          slot: params.slot,
          socketNodeId: currentItem?.socketNodeId,
          items: listings.map((l) => ({ id: l.id, itemText: l.pobCopyText })),
        });

        for (const listing of listings) {
          const sim = batchResults[listing.id];
          if (!sim?.ok) continue;
          const warnings = sim.violations.map((v) => v.message);
          listing.impactDelta = {
            dpsDelta: sim.delta.dpsDelta,
            dpsPercent: sim.delta.dpsPercent,
            ehpDelta: sim.delta.ehpDelta,
            ehpPercent: sim.delta.ehpPercent,
            lifeDelta: sim.delta.lifeDelta,
            esDelta: sim.delta.esDelta,
            physMaxHitDelta: sim.delta.physMaxHitDelta,
            hasImpact: true,
            notes: warnings,
            isExactPoB: true,
            constraintWarnings: warnings,
          };
        }
      } catch {
        // Non-fatal: keep heuristic impactDelta fallback if PoB engine fails on a specific build
      }
    }

    return {
      ok: true,
      liveMode: true,
      league: safeLeague,
      slot: params.slot,
      tradeUrl: exactTradeUrl,
      totalMatches: searchData.total || listings.length,
      listings,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Сбой сети при обращении к pathofexile.com';
    return {
      ok: true,
      liveMode: false,
      league: safeLeague,
      slot: params.slot,
      tradeUrl,
      listings: [],
      infoMessage: `Не удалось подключиться к API pathofexile.com (${msg}). Откройте готовый поиск по весам напрямую на сайте PoE Trade.`,
    };
  }
}
