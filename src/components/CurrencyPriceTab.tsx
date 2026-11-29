import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Coins,
  Loader2,
  RefreshCw,
  Search,
  TrendingUp,
} from 'lucide-react';
import type {
  CurrencyPriceEntry,
  EconomyCategory,
  EconomyLeagueInfo,
  EconomySnapshot,
} from '../types/pob';

interface CurrencyPriceTabProps {
  initialLeagues: EconomyLeagueInfo[];
  initialLeague: string;
  onLeagueUpdated?: (league: string, divineRate: number) => void;
}

const CATEGORIES: { id: EconomyCategory; label: string }[] = [
  { id: 'Currency', label: 'Валюта' },
  { id: 'Thread', label: 'Нити (Threads)' },
  { id: 'Essence', label: 'Эссенции' },
  { id: 'Fossil', label: 'Фоссилы' },
  { id: 'Fragment', label: 'Фрагменты' },
  { id: 'Astrolabe', label: 'Астролябии' },
  { id: 'Omen', label: 'Омены' },
  { id: 'Runegraft', label: 'Рунографты' },
  { id: 'Tattoo', label: 'Татуировки' },
  { id: 'Oil', label: 'Масла' },
  { id: 'DeliriumOrb', label: 'Делириум' },
  { id: 'DivinationCard', label: 'Карты' },
];

type SortKey = 'price_desc' | 'price_asc' | 'volume_desc' | 'change_desc' | 'change_asc';

function formatChaos(value: number): string {
  if (value >= 1000) return `${Math.round(value).toLocaleString('ru-RU')} c`;
  if (value >= 10) return `${value.toFixed(1)} c`;
  return `${value.toFixed(2)} c`;
}

function formatDivine(value: number): string {
  if (!value || value <= 0) return '—';
  if (value >= 10) return `${value.toFixed(1)} div`;
  if (value >= 0.1) return `${value.toFixed(2)} div`;
  return `${value.toFixed(3)} div`;
}

function formatVolume(value: number): string {
  if (!value || value <= 0) return '—';
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M c`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K c`;
  return `${Math.round(value)} c`;
}

function Sparkline({ data, change }: { data: number[]; change: number }) {
  if (!data || data.length < 2) {
    return <span className="text-[11px] text-[#5B6375] font-mono">—</span>;
  }

  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const w = 72;
  const h = 22;

  const points = data
    .map((val, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = h - 2 - ((val - min) / span) * (h - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const stroke = change > 0.5 ? '#52D69A' : change < -0.5 ? '#E56B6B' : '#8D95A6';

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible shrink-0">
      <polyline
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function CurrencyIcon({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div className="w-7 h-7 rounded-md border border-[#283040] bg-[#161B25] flex items-center justify-center text-[11px] font-mono text-[#D9AD66] shrink-0">
        {name.slice(0, 2).toUpperCase()}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      width={28}
      height={28}
      loading="lazy"
      onError={() => setFailed(true)}
      className="w-7 h-7 object-contain shrink-0"
    />
  );
}

export function CurrencyPriceTab({
  initialLeagues,
  initialLeague,
  onLeagueUpdated,
}: CurrencyPriceTabProps) {
  const [leagues, setLeagues] = useState<EconomyLeagueInfo[]>(
    initialLeagues.length > 0
      ? initialLeagues
      : [
          { name: 'Covens', displayName: 'Covens', url: 'covens' },
          { name: 'Hardcore Covens', displayName: 'Hardcore Covens', url: 'covenshc' },
          { name: 'Standard', displayName: 'Standard', url: 'standard' },
          { name: 'Hardcore', displayName: 'Hardcore', url: 'hardcore' },
        ]
  );
  const [league, setLeague] = useState(initialLeague || 'Covens');
  const [category, setCategory] = useState<EconomyCategory>('Currency');
  const [snapshot, setSnapshot] = useState<EconomySnapshot | null>(null);
  const [currencyHeadline, setCurrencyHeadline] = useState<CurrencyPriceEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('price_desc');

  useEffect(() => {
    if (initialLeagues.length > 0) {
      setLeagues(initialLeagues);
    }
  }, [initialLeagues]);

  const onLeagueUpdatedRef = useRef(onLeagueUpdated);
  onLeagueUpdatedRef.current = onLeagueUpdated;
  const requestIdRef = useRef(0);

  const loadPrices = useCallback(
    async (targetLeague: string, targetCategory: EconomyCategory, force = false) => {
      const reqId = ++requestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const url = `/api/economy/prices?league=${encodeURIComponent(targetLeague)}&category=${encodeURIComponent(targetCategory)}${force ? '&force=1' : ''}`;
        const res = await fetch(url);
        const data = await res.json();
        if (reqId !== requestIdRef.current) return;
        if (!res.ok) {
          throw new Error(data.error || 'Не удалось загрузить курсы валюты.');
        }
        const snap = data.snapshot as EconomySnapshot;
        setSnapshot(snap);
        if (targetCategory === 'Currency') {
          setCurrencyHeadline(snap.items);
          onLeagueUpdatedRef.current?.(snap.league, snap.divineChaosRate);
        }
      } catch (err) {
        if (reqId !== requestIdRef.current) return;
        setError(err instanceof Error ? err.message : 'Ошибка загрузки цен валюты.');
      } finally {
        if (reqId === requestIdRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    void loadPrices(league, category, false);
  }, [league, category, loadPrices]);

  const filteredItems = useMemo(() => {
    const items = snapshot?.items || [];
    const q = search.trim().toLowerCase();
    const matched = q ? items.filter((item) => item.name.toLowerCase().includes(q)) : items;

    const sorted = [...matched];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'price_asc':
          return a.chaosValue - b.chaosValue;
        case 'volume_desc':
          return b.volumeChaos - a.volumeChaos;
        case 'change_desc':
          return b.change7d - a.change7d;
        case 'change_asc':
          return a.change7d - b.change7d;
        case 'price_desc':
        default:
          return b.chaosValue - a.chaosValue;
      }
    });
    return sorted;
  }, [snapshot, search, sortBy]);

  const findHeadline = (name: string) =>
    (category === 'Currency' ? snapshot?.items : currencyHeadline)?.find(
      (i) => i.name.toLowerCase() === name.toLowerCase()
    );

  const mirror = findHeadline('Mirror of Kalandra');
  const veiled = findHeadline('Veiled Orb');
  const exalt = findHeadline('Exalted Orb');

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#F5EFE2] flex items-center gap-2.5">
              <Coins className="w-5 h-5 text-[#C89B54]" />
              <span>Currency Price · Курс валюты PoE 1</span>
            </h1>
            <p className="text-xs text-[#9198A8] mt-1">
              Живые цены лиги с <span className="text-[#D9AD66]">poe.ninja</span>. Эти курсы
              автоматически используются в разделе «Крафт под PoB» для расчёта стоимости шагов.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Выбор лиги PoE 1"
              value={league}
              onChange={(e) => setLeague(e.target.value)}
              className="rounded-lg border border-[#2A3242] bg-[#0B0D11] px-3 py-2 text-xs font-medium text-[#EFE9DC] focus:outline-none focus:border-[#C89B54]"
            >
              {leagues.map((l) => (
                <option key={l.name} value={l.name}>
                  Лига: {l.displayName}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadPrices(league, category, true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#2F3748] bg-[#161B25] hover:border-[#C89B54] disabled:opacity-50 text-xs font-medium text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C89B54]" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-[#C89B54]" />
              )}
              <span>Обновить цены</span>
            </button>
          </div>
        </div>

        {/* Category Tabs + Search + Sort */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E2430]">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#0B0D11] border border-[#202634] rounded-lg">
            {CATEGORIES.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#202736] text-[#F2D399]'
                      : 'text-[#8F96A6] hover:text-[#E6E2D8]'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 flex-1 sm:flex-initial justify-end">
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-[#6D7586] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск валюты, эссенции..."
                className="w-full rounded-lg border border-[#262D3C] bg-[#0B0D11] pl-8 pr-3 py-1.5 text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54]"
              />
            </div>

            <select
              aria-label="Сортировка"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              className="rounded-lg border border-[#262D3C] bg-[#0B0D11] px-2.5 py-1.5 text-xs text-[#D5CFC2] focus:outline-none focus:border-[#C89B54]"
            >
              <option value="price_desc">Сначала дорогие</option>
              <option value="price_asc">Сначала дешёвые</option>
              <option value="volume_desc">По объёму торгов</option>
              <option value="change_desc">Макс. рост (7д)</option>
              <option value="change_asc">Макс. падение (7д)</option>
            </select>
          </div>
        </div>
      </section>

      {/* Benchmark KPI Strip */}
      {snapshot && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border border-[#262D3C] bg-[#12161E] rounded-xl p-4">
            <div className="text-[11px] text-[#848B9B]">Divine Orb ({snapshot.league})</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-[#F0D39A]">
              {snapshot.divineChaosRate} c
            </div>
            <div className="mt-0.5 text-[11px] text-[#7D8596]">Базовый курс лиги</div>
          </div>

          <div className="border border-[#262D3C] bg-[#12161E] rounded-xl p-4">
            <div className="text-[11px] text-[#848B9B]">Mirror of Kalandra</div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-[#EFE9DC]">
              {mirror ? `${Math.round(mirror.divineValue).toLocaleString('ru-RU')} div` : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-[#7D8596]">
              {mirror ? formatChaos(mirror.chaosValue) : 'Ожидание курса'}
            </div>
          </div>

          <div className="border border-[#262D3C] bg-[#12161E] rounded-xl p-4">
            <div className="text-[11px] text-[#848B9B]">
              {veiled ? 'Veiled Orb' : 'Exalted Orb'}
            </div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-[#EFE9DC]">
              {veiled
                ? formatDivine(veiled.divineValue)
                : exalt
                  ? formatChaos(exalt.chaosValue)
                  : '—'}
            </div>
            <div className="mt-0.5 text-[11px] text-[#7D8596]">
              {veiled
                ? formatChaos(veiled.chaosValue)
                : exalt
                  ? formatDivine(exalt.divineValue)
                  : 'Мета-валюта крафта'}
            </div>
          </div>

          <div className="border border-[#262D3C] bg-[#12161E] rounded-xl p-4">
            <div className="text-[11px] text-[#848B9B] flex items-center gap-1">
              <TrendingUp className="w-3 h-3 text-[#C89B54]" />
              <span>Позиций в разделе</span>
            </div>
            <div className="mt-1 font-mono tabular-nums text-xl font-bold text-[#EFE9DC]">
              {filteredItems.length}
            </div>
            <div className="mt-0.5 text-[11px] text-[#7D8596] font-mono tabular-nums">
              Обновлено{' '}
              {new Date(snapshot.updatedAt).toLocaleTimeString('ru-RU', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </div>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-4 rounded-xl border border-[#7F2D2D] bg-[#241214] text-xs text-[#F3B1B1]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E56B6B]" />
          <span>{error}</span>
        </div>
      )}

      {/* Market Table */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
        {loading && !snapshot ? (
          <div className="p-10 flex items-center justify-center gap-2.5 text-xs text-[#949BAA]">
            <Loader2 className="w-4 h-4 animate-spin text-[#C89B54]" />
            <span>Загрузка актуальных цен с poe.ninja...</span>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#8E95A5]">
            {search.trim()
              ? `Ничего не найдено по запросу «${search}».`
              : 'В этой категории пока нет торгуемых позиций в выбранной лиге.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#1E2430] text-[#7D8596] bg-[#0F131B]">
                  <th className="py-3 px-5 font-medium">Название</th>
                  <th className="py-3 px-4 font-medium text-right">Цена (Chaos)</th>
                  <th className="py-3 px-4 font-medium text-right">Цена (Divine)</th>
                  <th className="py-3 px-4 font-medium text-right">Тренд 7д</th>
                  <th className="py-3 px-4 font-medium text-center hidden sm:table-cell">График</th>
                  <th className="py-3 px-5 font-medium text-right hidden md:table-cell">Объём (24ч)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A202B]">
                {filteredItems.map((item) => {
                  const isUp = item.change7d > 0.5;
                  const isDown = item.change7d < -0.5;
                  return (
                    <tr key={item.id} className="hover:bg-[#171C26] transition-colors">
                      <td className="py-2.5 px-5">
                        <div className="flex items-center gap-3 min-w-0">
                          <CurrencyIcon src={item.image} name={item.name} />
                          <span className="font-medium text-[#EFE9DC] truncate">{item.name}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#F0D39A] whitespace-nowrap">
                        {formatChaos(item.chaosValue)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#C4BFB2] whitespace-nowrap">
                        {formatDivine(item.divineValue)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        <span
                          className={`inline-flex items-center justify-end gap-0.5 ${
                            isUp
                              ? 'text-[#52D69A]'
                              : isDown
                                ? 'text-[#E56B6B]'
                                : 'text-[#848B9B]'
                          }`}
                        >
                          {isUp && <ArrowUpRight className="w-3.5 h-3.5" />}
                          {isDown && <ArrowDownRight className="w-3.5 h-3.5" />}
                          <span>
                            {item.change7d > 0 ? `+${item.change7d}%` : `${item.change7d}%`}
                          </span>
                        </span>
                      </td>
                      <td className="py-2.5 px-4 hidden sm:table-cell">
                        <div className="flex justify-center">
                          <Sparkline data={item.sparkline} change={item.change7d} />
                        </div>
                      </td>
                      <td className="py-2.5 px-5 text-right font-mono tabular-nums text-[#8E96A6] hidden md:table-cell whitespace-nowrap">
                        {formatVolume(item.volumeChaos)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
