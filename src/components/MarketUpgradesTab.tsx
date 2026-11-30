import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ExternalLink,
  Info,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
  Store,
  Trash2,
} from 'lucide-react';
import type {
  EconomyLeagueInfo,
  MarketSearchResponse,
  ParsedBuild,
  ParsedItem,
  TradeStatCatalogEntry,
  TradeStatusOption,
  TradeWeightFilter,
} from '../types/pob';
import { translateSlot } from '../utils/formatters';
import {
  buildImpactContext,
  estimateItemImpact,
  formatSignedCompact,
  formatSignedPct,
} from '../utils/impactEstimator';

interface MarketUpgradesTabProps {
  build: ParsedBuild;
  initialSlot?: string;
  leagues: EconomyLeagueInfo[];
  defaultLeague: string;
  hasPoeSessId: boolean;
  onOpenSettings: () => void;
}

const DEFAULT_SLOTS = [
  'Weapon 1',
  'Weapon 2',
  'Helmet',
  'Body Armour',
  'Gloves',
  'Boots',
  'Amulet',
  'Ring 1',
  'Ring 2',
  'Belt',
];

function rarityTextClass(rarity: ParsedItem['rarity']): string {
  switch (rarity) {
    case 'UNIQUE':
      return 'text-[#D68B4C]';
    case 'RARE':
      return 'text-[#F0D37A]';
    case 'MAGIC':
      return 'text-[#7FA8F8]';
    default:
      return 'text-[#E6E2D8]';
  }
}

export function MarketUpgradesTab({
  build,
  initialSlot,
  leagues,
  defaultLeague,
  hasPoeSessId,
  onOpenSettings,
}: MarketUpgradesTabProps) {
  const allSlots = useMemo(() => {
    const slots = [...DEFAULT_SLOTS];
    for (const jw of build.jewels || []) {
      if (jw.slot && !slots.includes(jw.slot)) {
        slots.push(jw.slot);
      }
    }
    return slots;
  }, [build.jewels]);

  const [selectedSlot, setSelectedSlot] = useState<string>(
    initialSlot && allSlots.includes(initialSlot) ? initialSlot : 'Ring 1'
  );
  const [league, setLeague] = useState<string>(defaultLeague || 'Covens');
  const [status, setStatus] = useState<TradeStatusOption>('securable');
  const [maxPrice, setMaxPrice] = useState<string>('5');
  const [priceCurrency, setPriceCurrency] = useState<'divine' | 'chaos'>('divine');

  const [weights, setWeights] = useState<TradeWeightFilter[]>([]);
  const [catalog, setCatalog] = useState<TradeStatCatalogEntry[]>([]);
  const [weightsOpen, setWeightsOpen] = useState(true);
  const [addStatId, setAddStatId] = useState('');

  const [tradeUrl, setTradeUrl] = useState<string>('');
  const [loadingWeights, setLoadingWeights] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<MarketSearchResponse | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [exportingItemId, setExportingItemId] = useState<string | null>(null);
  const [exportErrorById, setExportErrorById] = useState<Record<string, string>>({});

  useEffect(() => {
    if (initialSlot && allSlots.includes(initialSlot)) {
      setSelectedSlot(initialSlot);
    }
  }, [initialSlot, allSlots]);

  const impactCtx = useMemo(() => buildImpactContext(build), [build]);

  const currentItem = useMemo(
    () =>
      build.equipment.find((i) => i.slot === selectedSlot) ||
      build.jewels.find((j) => j.slot === selectedSlot),
    [build.equipment, build.jewels, selectedSlot]
  );

  const currentItemImpact = useMemo(
    () => (currentItem ? estimateItemImpact(currentItem, impactCtx) : null),
    [currentItem, impactCtx]
  );

  const fetchSuggestedWeights = useCallback(
    async (slotToLoad: string) => {
      setLoadingWeights(true);
      try {
        const numericMax = Number(maxPrice);
        const res = await fetch('/api/market/suggest-weights', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            build,
            slot: slotToLoad,
            league,
            maxPrice: Number.isFinite(numericMax) && numericMax > 0 ? numericMax : undefined,
            priceCurrency,
            status,
          }),
        });
        const data = await res.json();
        if (res.ok) {
          setWeights(Array.isArray(data.weights) ? data.weights : []);
          if (Array.isArray(data.catalog)) setCatalog(data.catalog);
          if (typeof data.tradeUrl === 'string') setTradeUrl(data.tradeUrl);
        }
      } catch {
        // Non-blocking
      } finally {
        setLoadingWeights(false);
      }
    },
    [build, league, maxPrice, priceCurrency, status]
  );

  useEffect(() => {
    setSearchResult(null);
    void fetchSuggestedWeights(selectedSlot);
  }, [selectedSlot, build.id, fetchSuggestedWeights]);

  // Keep 1-click Trade URL synced immediately whenever weights/budget/league/status change
  const liveTradeUrl = useMemo(() => {
    if (!weights.length) return tradeUrl;
    const active = weights.filter((w) => w.enabled && w.weight !== 0);
    const slotLow = selectedSlot.toLowerCase();
    let category = 'armour';
    if (slotLow.includes('helmet')) category = 'armour.helmet';
    else if (slotLow.includes('body')) category = 'armour.chest';
    else if (slotLow.includes('gloves')) category = 'armour.gloves';
    else if (slotLow.includes('boots')) category = 'armour.boots';
    else if (slotLow.includes('amulet')) category = 'accessory.amulet';
    else if (slotLow.includes('ring')) category = 'accessory.ring';
    else if (slotLow.includes('belt')) category = 'accessory.belt';
    else if (slotLow.includes('кластер') || slotLow.includes('cluster')) category = 'jewel.cluster';
    else if (slotLow.includes('jewel') || slotLow.includes('джевел')) category = 'jewel';
    else if (slotLow.includes('weapon 2')) {
      const base = (currentItem?.baseType || '').toLowerCase();
      category = base.includes('quiver') ? 'armour.quiver' : 'armour.shield';
    } else if (slotLow.includes('weapon')) {
      const base = (currentItem?.baseType || '').toLowerCase();
      if (base.includes('wand')) category = 'weapon.wand';
      else if (base.includes('claw')) category = 'weapon.claw';
      else if (base.includes('bow')) category = 'weapon.bow';
      else if (base.includes('staff')) category = 'weapon.staff';
      else if (base.includes('sceptre')) category = 'weapon.sceptre';
      else if (base.includes('dagger')) category = 'weapon.dagger';
      else category = 'weapon';
    }

    const numericMax = Number(maxPrice);
    const query: Record<string, unknown> = {
      status: { option: status },
      stats:
        active.length > 0
          ? [
              {
                type: 'weight',
                value: { min: 1 },
                filters: active.map((w) => ({
                  id: w.id,
                  value: {
                    weight: Number(w.weight),
                    ...(w.min !== undefined && w.min > 0 ? { min: Number(w.min) } : {}),
                  },
                  disabled: false,
                })),
                disabled: false,
              },
            ]
          : [{ type: 'and', filters: [], disabled: false }],
      filters: {
        type_filters: { filters: { category: { option: category } } },
        ...(Number.isFinite(numericMax) && numericMax > 0
          ? {
              trade_filters: {
                filters: { price: { max: numericMax, option: priceCurrency } },
              },
            }
          : {}),
      },
    };
    const webState = { query };
    return `https://www.pathofexile.com/trade/search/${encodeURIComponent(league || 'Covens')}?q=${encodeURIComponent(JSON.stringify(webState))}`;
  }, [weights, selectedSlot, currentItem, maxPrice, priceCurrency, status, league, tradeUrl]);

  const handleRunLiveSearch = async () => {
    setSearching(true);
    try {
      const numericMax = Number(maxPrice);
      const res = await fetch('/api/market/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          build,
          league,
          slot: selectedSlot,
          weights,
          maxPrice: Number.isFinite(numericMax) && numericMax > 0 ? numericMax : undefined,
          priceCurrency,
          status,
        }),
      });
      const data = (await res.json()) as MarketSearchResponse;
      setSearchResult(data);
      if (data.tradeUrl) setTradeUrl(data.tradeUrl);
    } catch (err) {
      setSearchResult({
        ok: false,
        liveMode: false,
        league,
        slot: selectedSlot,
        tradeUrl: liveTradeUrl,
        listings: [],
        infoMessage:
          err instanceof Error ? err.message : 'Не удалось выполнить запрос к торговой площадке.',
      });
    } finally {
      setSearching(false);
    }
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  const handleExportBuildWithListing = async (itemId: string, pobCopyText: string) => {
    if (!build.pobCode) return;
    setExportingItemId(itemId);
    setExportErrorById((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
    try {
      const res = await fetch('/api/pob-engine/simulate-item', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pobCode: build.pobCode,
          slot: selectedSlot,
          itemText: pobCopyText,
          includeExportCode: true,
        }),
      });
      const data = await res.json();
      const exportedCode = data?.simulation?.exportedPoBCode;
      if (!res.ok || !exportedCode) {
        throw new Error(data?.error || data?.simulation?.error || 'Движок PoB не смог экспортировать обновлённый код билда.');
      }
      await handleCopy(exportedCode as string, `export-${itemId}`);
    } catch (err) {
      setExportErrorById((prev) => ({
        ...prev,
        [itemId]: err instanceof Error ? err.message : 'Ошибка экспорта билда.',
      }));
    } finally {
      setExportingItemId(null);
    }
  };

  const availableToAdd = useMemo(() => {
    const used = new Set(weights.map((w) => w.id));
    return catalog.filter((c) => !used.has(c.id));
  }, [catalog, weights]);

  const handleAddStat = () => {
    if (!addStatId) return;
    const found = catalog.find((c) => c.id === addStatId);
    if (!found) return;
    setWeights((prev) => [...prev, { id: found.id, label: found.label, weight: 2, enabled: true }]);
    setAddStatId('');
  };

  const leagueList =
    leagues.length > 0
      ? leagues
      : [
          { name: 'Covens', displayName: 'Covens', url: 'covens' },
          { name: 'Hardcore Covens', displayName: 'Hardcore Covens', url: 'covenshc' },
          { name: 'Standard', displayName: 'Standard', url: 'standard' },
          { name: 'Hardcore', displayName: 'Hardcore', url: 'hardcore' },
        ];

  return (
    <div className="space-y-5">
      {/* Top Bar: League, Buyout Mode, Budget, POESESSID status */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-[#F5EFE2] flex items-center gap-2">
              <Store className="w-5 h-5 text-[#C89B54]" />
              <span>Улучшения с рынка (PoE Trade · Weighted Sum)</span>
            </h2>
            <p className="text-xs text-[#9198A8] mt-1">
              Подбор лучших вещей в наличии по весам статов под твой билд ({build.ascendancy},{' '}
              {build.isChaosInoculation ? 'CI / ES' : 'Life'}) с мгновенным открытием на PoE Trade или
              прямой загрузкой лотов.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              hasPoeSessId
                ? 'border-[#264636] bg-[#112019] text-[#8CE0B0]'
                : 'border-[#2D3546] bg-[#161B25] text-[#C89B54] hover:border-[#C89B54]'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{hasPoeSessId ? 'POESESSID подключён' : 'Подключить POESESSID'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#1E2430]">
          <div className="space-y-1">
            <label className="text-[11px] text-[#848B9B]">Лига PoE 1</label>
            <select
              value={league}
              onChange={(e) => setLeague(e.target.value)}
              className="w-full rounded-lg border border-[#262D3C] bg-[#0B0D11] px-3 py-2 text-xs text-[#EFE9DC] focus:outline-none focus:border-[#C89B54]"
            >
              {leagueList.map((l) => (
                <option key={l.name} value={l.name}>
                  {l.displayName}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[#848B9B]">Режим торговли</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as TradeStatusOption)}
              className="w-full rounded-lg border border-[#262D3C] bg-[#0B0D11] px-3 py-2 text-xs text-[#EFE9DC] focus:outline-none focus:border-[#C89B54]"
            >
              <option value="securable">Instant buyout (мгновенный выкуп)</option>
              <option value="available">Instant buyout + Online (все доступные)</option>
              <option value="online">Online (игрок в сети)</option>
              <option value="any">Любой (включая оффлайн)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[#848B9B]">Максимальная цена</label>
            <div className="flex gap-1.5">
              <input
                type="number"
                min="0"
                step="0.5"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Напр. 5"
                className="w-full rounded-lg border border-[#262D3C] bg-[#0B0D11] px-3 py-2 text-xs font-mono text-[#EFE9DC] focus:outline-none focus:border-[#C89B54]"
              />
              <select
                value={priceCurrency}
                onChange={(e) => setPriceCurrency(e.target.value as 'divine' | 'chaos')}
                className="rounded-lg border border-[#262D3C] bg-[#0B0D11] px-2.5 py-2 text-xs text-[#F2D399] focus:outline-none focus:border-[#C89B54]"
              >
                <option value="divine">Divine</option>
                <option value="chaos">Chaos</option>
              </select>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-[#848B9B]">Сортировка PoE Trade</label>
            <div className="rounded-lg border border-[#202634] bg-[#0E1219] px-3 py-2 text-xs text-[#C4BFB2]">
              По сумме весов (лучшие сверху)
            </div>
          </div>
        </div>
      </section>

      {/* Main Split: Slot List (Left) + Weights & Listings (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: All Build Slots (like PoB Trader rows) */}
        <section className="lg:col-span-4 border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1E2430] text-xs font-semibold text-[#EFE9DC]">
            Слоты экипировки и самоцветов
          </div>
          <div className="divide-y divide-[#1A202B] max-h-[600px] overflow-y-auto">
            {allSlots.map((slot) => {
              const equipped =
                build.equipment.find((i) => i.slot === slot) ||
                build.jewels.find((j) => j.slot === slot);
              const isSelected = selectedSlot === slot;

              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setSelectedSlot(slot)}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#1B2230]' : 'hover:bg-[#161B25]'
                  }`}
                >
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-medium ${
                        isSelected ? 'text-[#F2D399]' : 'text-[#D8D3C7]'
                      }`}
                    >
                      {translateSlot(slot)}
                    </div>
                    <div
                      className={`text-[11px] truncate mt-0.5 ${
                        equipped ? rarityTextClass(equipped.rarity) : 'text-[#687082]'
                      }`}
                    >
                      {equipped ? equipped.name : 'Пустой слот'}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-1 rounded text-[10px] font-medium border ${
                      isSelected
                        ? 'border-[#C89B54] bg-[#241E14] text-[#F2D399]'
                        : 'border-[#262E3E] bg-[#0E1219] text-[#8F97A8]'
                    }`}
                  >
                    Подобрать
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Current Slot + Weights Editor + Search Actions + Results */}
        <div className="lg:col-span-8 space-y-4">
          {/* Current equipped item context */}
          <section className="border border-[#232936] bg-[#12161E] rounded-xl p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] text-[#848B9B]">
                  Текущий слот: <span className="text-[#D9AD66]">{translateSlot(selectedSlot)}</span>
                </div>
                <div
                  className={`text-sm font-semibold mt-0.5 ${
                    currentItem ? rarityTextClass(currentItem.rarity) : 'text-[#848B9B]'
                  }`}
                >
                  {currentItem
                    ? `${currentItem.name}${
                        currentItem.baseType && currentItem.baseType !== currentItem.name
                          ? ` — ${currentItem.baseType}`
                          : ''
                      }`
                    : 'Слот не заполнен'}
                </div>
              </div>

              {currentItemImpact?.hasImpact && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
                  {Math.abs(currentItemImpact.dpsPercent) >= 0.1 && (
                    <span className="px-2 py-0.5 rounded bg-[#1B1710] border border-[#3B2F1B] text-[#F2D399]">
                      ≈ {formatSignedCompact(currentItemImpact.dpsDelta)} DPS (
                      {formatSignedPct(currentItemImpact.dpsPercent)})
                    </span>
                  )}
                  {Math.abs(currentItemImpact.ehpPercent) >= 0.1 && (
                    <span className="px-2 py-0.5 rounded bg-[#111D1B] border border-[#213B34] text-[#7EE7B8]">
                      ≈ {formatSignedCompact(currentItemImpact.ehpDelta)} EHP (
                      {formatSignedPct(currentItemImpact.ehpPercent)})
                    </span>
                  )}
                </div>
              )}
            </div>

            {currentItem && (
              <div className="text-[11px] text-[#9EA6B6] leading-relaxed flex flex-wrap gap-x-3 gap-y-0.5">
                {[
                  ...currentItem.implicits,
                  ...currentItem.fracturedMods,
                  ...currentItem.explicits,
                  ...currentItem.craftedMods,
                ]
                  .slice(0, 6)
                  .map((m, idx) => (
                    <span key={idx}>• {m}</span>
                  ))}
              </div>
            )}
          </section>

          {/* Weights Editor (like PoB Adjust search weights) */}
          <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1E2430] flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setWeightsOpen((v) => !v)}
                className="inline-flex items-center gap-2 text-xs font-semibold text-[#EFE9DC] cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#C89B54]" />
                <span>Веса поиска для слота ({weights.filter((w) => w.enabled).length} активных)</span>
                {weightsOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#7D8596]" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#7D8596]" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void fetchSuggestedWeights(selectedSlot)}
                disabled={loadingWeights}
                className="inline-flex items-center gap-1 text-[11px] text-[#9AA2B2] hover:text-[#F2D399] cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Авто-веса под билд</span>
              </button>
            </div>

            {weightsOpen && (
              <div className="p-4 space-y-3">
                {loadingWeights ? (
                  <div className="py-4 flex items-center gap-2 text-xs text-[#9198A8]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54]" />
                    <span>Подбираем веса статов под билд...</span>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      {weights.map((w, idx) => (
                        <div
                          key={w.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#1E2430] bg-[#0E1219]"
                        >
                          <label className="inline-flex items-center gap-2 text-xs text-[#E6E2D8] cursor-pointer flex-1 min-w-[200px]">
                            <input
                              type="checkbox"
                              checked={w.enabled}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setWeights((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, enabled: checked } : item
                                  )
                                );
                              }}
                              className="accent-[#C89B54]"
                            />
                            <span className={w.enabled ? '' : 'line-through text-[#687082]'}>
                              {w.label}
                            </span>
                          </label>

                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-[#7D8596]">Вес:</span>
                            <input
                              type="number"
                              step="0.5"
                              value={w.weight}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setWeights((prev) =>
                                  prev.map((item, i) =>
                                    i === idx
                                      ? { ...item, weight: Number.isFinite(val) ? val : 0 }
                                      : item
                                  )
                                );
                              }}
                              className="w-20 rounded border border-[#283040] bg-[#0B0D11] px-2 py-1 text-xs font-mono text-right text-[#F2D399] focus:outline-none focus:border-[#C89B54]"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setWeights((prev) => prev.filter((_, i) => i !== idx))
                              }
                              title="Убрать стат"
                              className="p-1 text-[#6D7586] hover:text-[#E56B6B] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Add stat selector */}
                    {availableToAdd.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1E2430]">
                        <select
                          value={addStatId}
                          onChange={(e) => setAddStatId(e.target.value)}
                          className="flex-1 min-w-[220px] rounded-lg border border-[#262D3C] bg-[#0B0D11] px-3 py-1.5 text-xs text-[#D8D3C7] focus:outline-none focus:border-[#C89B54]"
                        >
                          <option value="">+ Добавить стат в Weighted Sum...</option>
                          {availableToAdd.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                              [{entry.group}] {entry.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handleAddStat}
                          disabled={!addStatId}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#2D3546] bg-[#161B25] hover:border-[#C89B54] disabled:opacity-40 text-xs text-[#E6E2D8] cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#C89B54]" />
                          <span>Добавить</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="px-4 py-3 border-t border-[#1E2430] bg-[#0F131B] flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={searching || weights.filter((w) => w.enabled).length === 0}
                onClick={() => void handleRunLiveSearch()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#C89B54] hover:bg-[#D9AC63] disabled:opacity-50 text-[#0B0D11] text-xs font-semibold transition-colors cursor-pointer"
              >
                {searching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Search className="w-3.5 h-3.5" />
                )}
                <span>Найти товары в наличии</span>
              </button>

              {liveTradeUrl && (
                <a
                  href={liveTradeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#3B3224] bg-[#191610] hover:border-[#C89B54] text-xs font-medium text-[#F2D399] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Открыть на PoE Trade (с весами)</span>
                </a>
              )}
            </div>
          </section>

          {/* Info banner when live API returned 403 / needs POESESSID / empty */}
          {searchResult?.infoMessage && (
            <div className="border border-[#2E384D] bg-[#111622] rounded-xl p-4 flex items-start gap-3 text-xs text-[#C6CEDD] leading-relaxed">
              <Info className="w-4 h-4 text-[#7FA8F8] shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p>{searchResult.infoMessage}</p>
                {searchResult.tradeUrl && (
                  <a
                    href={searchResult.tradeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[#F2D399] hover:underline font-medium"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Открыть этот готовый поиск на pathofexile.com/trade →</span>
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Live Listings Results */}
          {searchResult && searchResult.listings.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between text-xs text-[#9198A8]">
                <span>
                  Показаны лучшие {searchResult.listings.length} из{' '}
                  {searchResult.totalMatches?.toLocaleString('ru-RU') || searchResult.listings.length}{' '}
                  лотов ({searchResult.league})
                </span>
                <a
                  href={searchResult.tradeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#D9AD66] hover:underline"
                >
                  <span>Все лоты на PoE Trade</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="space-y-3">
                {searchResult.listings.map((item) => {
                  const imp = item.impactDelta;
                  return (
                    <div
                      key={item.id}
                      className="border border-[#232936] bg-[#12161E] rounded-xl p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {item.icon && (
                            <img
                              src={item.icon}
                              alt={item.name}
                              loading="lazy"
                              className="w-10 h-10 object-contain shrink-0 rounded bg-[#0B0D11] border border-[#202634] p-1"
                            />
                          )}
                          <div className="min-w-0">
                            <div className={`text-sm font-semibold ${rarityTextClass(item.rarity)}`}>
                              {item.name}
                            </div>
                            <div className="text-[11px] text-[#8E96A6]">
                              {item.baseType}
                              {item.itemLevel ? ` · iLvl ${item.itemLevel}` : ''}
                              {item.corrupted ? ' · Corrupted' : ''} · Продавец: {item.sellerAccount}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          <div className="flex items-center gap-1.5">
                            {imp.isExactPoB && (
                              <span
                                title="Точный расчёт через движок Path of Building (LuaJIT)"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#244736] bg-[#102018] text-[10px] font-medium text-[#7CE5B5]"
                              >
                                <Cpu className="w-3 h-3" />
                                <span>Точно PoB</span>
                              </span>
                            )}
                            <span className="px-2.5 py-1 rounded-md border border-[#3B3020] bg-[#1C1710] font-mono text-xs font-semibold text-[#F5DC9B]">
                              {item.priceLabel}
                            </span>
                          </div>
                          {imp.hasImpact && (
                            <div className="flex flex-wrap justify-end gap-2 text-[10px] font-mono tabular-nums">
                              {Math.abs(imp.dpsPercent) >= 0.05 && (
                                <span
                                  className={
                                    imp.dpsDelta >= 0 ? 'text-[#6EE7B7]' : 'text-[#F07171]'
                                  }
                                >
                                  {imp.isExactPoB ? '' : '≈ '}
                                  {formatSignedCompact(imp.dpsDelta)} DPS (
                                  {formatSignedPct(imp.dpsPercent)})
                                </span>
                              )}
                              {Math.abs(imp.ehpPercent) >= 0.05 && (
                                <span
                                  className={
                                    imp.ehpDelta >= 0 ? 'text-[#7DD3FC]' : 'text-[#F07171]'
                                  }
                                >
                                  {imp.isExactPoB ? '' : '≈ '}
                                  {formatSignedCompact(imp.ehpDelta)} EHP (
                                  {formatSignedPct(imp.ehpPercent)})
                                </span>
                              )}
                              {imp.isExactPoB &&
                                typeof imp.physMaxHitDelta === 'number' &&
                                Math.abs(imp.physMaxHitDelta) >= 100 && (
                                  <span
                                    className={
                                      imp.physMaxHitDelta >= 0 ? 'text-[#C4B5FD]' : 'text-[#F07171]'
                                    }
                                  >
                                    {formatSignedCompact(imp.physMaxHitDelta)} Phys Max
                                  </span>
                                )}
                            </div>
                          )}
                        </div>
                      </div>

                      {imp.constraintWarnings && imp.constraintWarnings.length > 0 && (
                        <div className="rounded-lg border border-[#5B2A2A] bg-[#211214] px-3 py-2 text-[11px] text-[#F5B5B5] flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#F07171] shrink-0 mt-0.5" />
                          <div className="space-y-0.5">
                            {imp.constraintWarnings.map((warn, wi) => (
                              <div key={wi}>{warn}</div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1 text-xs border-t border-[#1E2430] pt-2.5">
                        {item.enchantMods.map((m, i) => (
                          <div key={`e-${i}`} className="text-[#B5C6F5]">
                            {m}
                          </div>
                        ))}
                        {item.implicits.map((m, i) => (
                          <div key={`i-${i}`} className="text-[#A8B4CF]">
                            {m}
                          </div>
                        ))}
                        {item.fracturedMods.map((m, i) => (
                          <div key={`f-${i}`} className="text-[#E0B973]">
                            {m} (Fractured)
                          </div>
                        ))}
                        {item.explicits.map((m, i) => (
                          <div key={`x-${i}`} className="text-[#8DA8E8]">
                            {m}
                          </div>
                        ))}
                        {item.craftedMods.map((m, i) => (
                          <div key={`c-${i}`} className="text-[#C7DCF7]">
                            {m} (Crafted)
                          </div>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {item.whisper && (
                          <button
                            type="button"
                            onClick={() => void handleCopy(item.whisper!, `w-${item.id}`)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2C3648] bg-[#161C27] hover:border-[#C89B54] text-xs text-[#EFE9DC] cursor-pointer"
                          >
                            {copiedId === `w-${item.id}` ? (
                              <Check className="w-3.5 h-3.5 text-[#52D69A]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-[#C89B54]" />
                            )}
                            <span>
                              {copiedId === `w-${item.id}` ? 'Виспер скопирован' : 'Копировать виспер'}
                            </span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleCopy(item.pobCopyText, `pob-${item.id}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2C3648] bg-[#161C27] hover:border-[#C89B54] text-xs text-[#D8D3C7] cursor-pointer"
                        >
                          {copiedId === `pob-${item.id}` ? (
                            <Check className="w-3.5 h-3.5 text-[#52D69A]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-[#8F97A8]" />
                          )}
                          <span>
                            {copiedId === `pob-${item.id}`
                              ? 'Скопировано для PoB'
                              : 'Копировать в PoB (Create Custom)'}
                          </span>
                        </button>
                        {build.pobCode && (
                          <button
                            type="button"
                            disabled={exportingItemId === item.id}
                            onClick={() => void handleExportBuildWithListing(item.id, item.pobCopyText)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#274636] bg-[#112019] hover:border-[#52D69A] disabled:opacity-50 text-xs text-[#9CE3BE] cursor-pointer"
                          >
                            {exportingItemId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : copiedId === `export-${item.id}` ? (
                              <Check className="w-3.5 h-3.5 text-[#52D69A]" />
                            ) : (
                              <Share2 className="w-3.5 h-3.5 text-[#6EE7B7]" />
                            )}
                            <span>
                              {copiedId === `export-${item.id}`
                                ? 'Код билда скопирован!'
                                : 'В PoB с вещью (код билда)'}
                            </span>
                          </button>
                        )}
                      </div>
                      {exportErrorById[item.id] && (
                        <div className="text-[11px] text-[#F3B1B1]">{exportErrorById[item.id]}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
