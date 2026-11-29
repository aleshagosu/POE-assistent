import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { ParsedBuild, ParsedItem } from '../types/pob';
import { buildImpactContext, estimateItemImpact } from '../utils/impactEstimator';
import { PoBItemCard } from './PoBItemCard';

interface EquipmentTabProps {
  build: ParsedBuild;
  onUpgradeItem: (slot: string, item?: ParsedItem) => void;
  onFindMarket: (slot: string, item?: ParsedItem) => void;
  onDiscussItem: (item: ParsedItem) => void;
}

type FilterCategory = 'all' | 'gear' | 'flasks' | 'jewels';

export function EquipmentTab({
  build,
  onUpgradeItem,
  onFindMarket,
  onDiscussItem,
}: EquipmentTabProps) {
  const [category, setCategory] = useState<FilterCategory>('all');
  const [query, setQuery] = useState('');

  const impactCtx = useMemo(() => buildImpactContext(build), [build]);

  const items = useMemo(() => {
    let pool: ParsedItem[] = [];
    if (category === 'all') {
      pool = [...build.equipment, ...build.flasks, ...build.jewels];
    } else if (category === 'gear') {
      pool = build.equipment;
    } else if (category === 'flasks') {
      pool = build.flasks;
    } else {
      pool = build.jewels;
    }

    const q = query.trim().toLowerCase();
    if (!q) return pool;

    return pool.filter((item) => {
      const haystack = [
        item.name,
        item.baseType,
        item.slot,
        ...item.implicits,
        ...item.explicits,
        ...item.craftedMods,
        ...item.fracturedMods,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [build.equipment, build.flasks, build.jewels, category, query]);

  const filterButtons: { id: FilterCategory; label: string; count: number }[] = [
    { id: 'all', label: 'Все', count: build.equipment.length + build.flasks.length + build.jewels.length },
    { id: 'gear', label: 'Экипировка', count: build.equipment.length },
    { id: 'flasks', label: 'Фласки', count: build.flasks.length },
    { id: 'jewels', label: 'Самоцветы', count: build.jewels.length },
  ];

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#12161E] border border-[#232936] rounded-lg overflow-x-auto">
          {filterButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setCategory(btn.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === btn.id
                  ? 'bg-[#202736] text-[#F2E9D8]'
                  : 'text-[#8F96A6] hover:text-[#DED8CA]'
              }`}
            >
              {btn.label}{' '}
              <span className="font-mono tabular-nums text-[#7C8496] ml-1">{btn.count}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[#6E7687] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Поиск по названию или моду..."
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#232936] bg-[#12161E] text-[#E6E2D8] placeholder:text-[#636B7C] focus:outline-none focus:border-[#C89B54]"
          />
        </div>
      </div>

      {/* Items Grid */}
      {items.length === 0 ? (
        <div className="border border-[#232936] bg-[#12161E] rounded-xl p-10 text-center space-y-2">
          <div className="text-sm font-medium text-[#DED8CA]">Предметы не найдены</div>
          <p className="text-xs text-[#848B9B]">
            Попробуйте сбросить поиск или переключить категорию экипировки.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => (
            <PoBItemCard
              key={`${item.slot}-${item.id}`}
              item={item}
              impact={estimateItemImpact(item, impactCtx)}
              onUpgradeClick={onUpgradeItem}
              onFindMarketClick={onFindMarket}
              onDiscussClick={onDiscussItem}
            />
          ))}
        </div>
      )}
    </div>
  );
}
