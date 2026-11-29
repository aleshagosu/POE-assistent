import { useEffect, useState } from 'react';
import { AlertCircle, Hammer, Loader2 } from 'lucide-react';
import type { CraftItemResult, ParsedBuild } from '../types/pob';
import { translateSlot } from '../utils/formatters';
import { PoBItemCard } from './PoBItemCard';

interface CraftTabProps {
  build: ParsedBuild;
  initialSlot?: string;
}

const SLOTS = [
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
  'Flask 1',
  'Flask 2',
  'Flask 3',
  'Flask 4',
  'Flask 5',
];

const CRAFT_BUDGETS = [
  '50–150 Chaos (Бюджет)',
  '1–3 Divine Orbs',
  '5–10 Divine Orbs',
  '15–30 Divine Orbs',
  '50+ Divine (Мид-эндгейм)',
];

export function CraftTab({ build, initialSlot }: CraftTabProps) {
  const [slot, setSlot] = useState(initialSlot || 'Ring 2');
  const [budget, setBudget] = useState(CRAFT_BUDGETS[1]);
  const [requirements, setRequirements] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CraftItemResult | null>(null);

  useEffect(() => {
    if (initialSlot) {
      setSlot(initialSlot);
    }
  }, [initialSlot]);

  const currentItem =
    build.equipment.find((i) => i.slot === slot) ||
    build.flasks.find((i) => i.slot === slot) ||
    build.jewels.find((i) => i.slot === slot);

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ai/craft-item', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ build, slot, budget, requirements }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Не удалось подобрать предмет.');
      }
      setResult(data.result as CraftItemResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка генерации предмета.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[#F2ECE0]">
            Подбор и крафт предмета для Path of Building
          </h2>
          <p className="text-xs text-[#949BAA] mt-1">
            Выберите слот и бюджет: ИИ создаст валидную вещь с учётом дыр вашего билда. Нажмите «В PoB»,
            затем в Path of Building: <span className="text-[#DFD9CC] font-medium">Items → Create Custom → Ctrl+V</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="craft-slot" className="block text-xs text-[#949BAA] mb-1.5">
              Слот экипировки
            </label>
            <select
              id="craft-slot"
              value={slot}
              onChange={(e) => setSlot(e.target.value)}
              className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
            >
              {SLOTS.map((s) => (
                <option key={s} value={s}>
                  {translateSlot(s)} ({s})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="craft-budget" className="block text-xs text-[#949BAA] mb-1.5">
              Бюджет на этот слот
            </label>
            <select
              id="craft-budget"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
            >
              {CRAFT_BUDGETS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="craft-req" className="block text-xs text-[#949BAA] mb-1.5">
            Пожелания к модам (необязательно)
          </label>
          <input
            id="craft-req"
            type="text"
            value={requirements}
            onChange={(e) => setRequirements(e.target.value)}
            placeholder="Например: добрать Chaos Res, +Life, Spell Suppression или -mana cost..."
            className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3.5 py-2.5 text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54]"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={loading}
            onClick={handleGenerate}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#C89B54] hover:bg-[#D8AD67] disabled:opacity-50 text-[#0E1014] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Подбор предмета...</span>
              </>
            ) : (
              <>
                <Hammer className="w-4 h-4" />
                <span>Сгенерировать предмет для PoB</span>
              </>
            )}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3.5 rounded-lg border border-[#7F2D2D] bg-[#241214] text-xs text-[#F3B1B1]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#E56B6B]" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Side-by-side comparison: Current Slot vs Generated Upgrade */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
        <div className="space-y-2">
          <div className="text-xs font-medium text-[#949BAA]">
            Текущий предмет · {translateSlot(slot)}
          </div>
          {currentItem ? (
            <PoBItemCard item={currentItem} />
          ) : (
            <div className="border border-dashed border-[#2A3140] bg-[#12161E] rounded-lg p-6 text-xs text-[#848B9B]">
              В загруженном билде слот «{translateSlot(slot)}» сейчас пуст.
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-[#D9AD66]">
            Рекомендуемый апгрейд {result ? `· ${result.estimatedCost}` : ''}
          </div>
          {loading ? (
            <div className="border border-[#232936] bg-[#12161E] rounded-lg p-6 space-y-3">
              <div className="h-4 w-1/2 bg-[#1D2432] rounded animate-pulse" />
              <div className="h-3 w-full bg-[#1D2432] rounded animate-pulse" />
              <div className="h-3 w-5/6 bg-[#1D2432] rounded animate-pulse" />
              <div className="h-3 w-4/6 bg-[#1D2432] rounded animate-pulse" />
            </div>
          ) : result ? (
            <PoBItemCard rawPoBText={result.pobCustomItem} slotOverride={translateSlot(result.slot)} />
          ) : (
            <div className="border border-dashed border-[#2A3140] bg-[#12161E] rounded-lg p-6 text-xs text-[#848B9B] leading-relaxed">
              Нажмите «Сгенерировать предмет для PoB», чтобы получить готовую вещь в формате Create Custom,
              рецепт крафта и фильтры для покупки на трейде.
            </div>
          )}
        </div>
      </div>

      {/* Crafting Steps & Trade Filters */}
      {result && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#EFE9DC]">Почему это апгрейд</h3>
            <p className="text-xs text-[#A8AFBF] leading-relaxed">{result.whyUpgrade}</p>

            {result.tradeSearchFilters.length > 0 && (
              <div className="pt-3 border-t border-[#1E2430] space-y-2">
                <h4 className="text-xs font-semibold text-[#D9AD66]">Фильтры для pathofexile.com/trade</h4>
                <ul className="space-y-1.5 text-xs text-[#B5BCCB] list-disc pl-4">
                  {result.tradeSearchFilters.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-[#EFE9DC]">Пошаговый крафт</h3>
            <ol className="space-y-2 text-xs text-[#B5BCCB]">
              {result.craftingSteps.map((step, i) => (
                <li key={i} className="flex gap-2.5 leading-relaxed">
                  <span className="font-mono text-[#C89B54] shrink-0">0{i + 1}.</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
