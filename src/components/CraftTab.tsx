import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Coins,
  Dice5,
  Hammer,
  Layers,
  Loader2,
  ShoppingBag,
} from 'lucide-react';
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
            Подбор и подробный крафт предмета для Path of Building
          </h2>
          <p className="text-xs text-[#949BAA] mt-1 leading-relaxed">
            Расчёт опирается на актуальную базу весов модов, баз, эссенций, фоссилов и станка из{' '}
            <span className="text-[#D9AD66]">RePoE</span>. Нажмите «В PoB» на готовой карточке, затем
            в Path of Building:{' '}
            <span className="text-[#DFD9CC] font-medium">Items → Create Custom → Ctrl+V</span>.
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
            placeholder="Например: максимум Energy Shield, +2 к камням миньонов, Spell Suppression или -mana cost..."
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
                <span>Расчёт крафта по RePoE...</span>
              </>
            ) : (
              <>
                <Hammer className="w-4 h-4" />
                <span>Сгенерировать предмет и план крафта</span>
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
            <PoBItemCard
              rawPoBText={result.pobCustomItem}
              slotOverride={translateSlot(result.slot)}
            />
          ) : (
            <div className="border border-dashed border-[#2A3140] bg-[#12161E] rounded-lg p-6 text-xs text-[#848B9B] leading-relaxed">
              Нажмите «Сгенерировать предмет и план крафта», чтобы получить готовую вещь в формате
              Create Custom, список нужной валюты, шансы по весам RePoE и подробную пошаговую
              инструкцию.
            </div>
          )}
        </div>
      </div>

      {/* Detailed Crafting Plan */}
      {result && (
        <div className="space-y-5">
          {/* Base & Overall Odds Summary */}
          {(result.baseRecommendation || result.overallSuccessOdds) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {result.baseRecommendation && (
                <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-2">
                  <h3 className="text-xs font-semibold text-[#D9AD66] flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5" />
                    <span>Рекомендуемая база и Item Level</span>
                  </h3>
                  <p className="text-xs text-[#D5CFC2] leading-relaxed">
                    {result.baseRecommendation}
                  </p>
                </section>
              )}

              {result.overallSuccessOdds && (
                <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-2">
                  <h3 className="text-xs font-semibold text-[#D9AD66] flex items-center gap-2">
                    <Dice5 className="w-3.5 h-3.5" />
                    <span>Шансы, попытки и оценка стоимости</span>
                  </h3>
                  <p className="text-xs text-[#D5CFC2] leading-relaxed">
                    {result.overallSuccessOdds}
                  </p>
                </section>
              )}
            </div>
          )}

          {/* Currency Shopping List */}
          {Array.isArray(result.currencyShoppingList) && result.currencyShoppingList.length > 0 && (
            <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#1E2430] flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-[#EFE9DC] flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-[#C89B54]" />
                  <span>Что подготовить до начала крафта (валюта и материалы)</span>
                </h3>
                <span className="text-xs font-mono text-[#D9AD66]">{result.estimatedCost}</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#1E2430] text-[#7D8596]">
                      <th className="py-2.5 px-5 font-medium">Валюта / материал</th>
                      <th className="py-2.5 px-4 font-medium">Количество</th>
                      <th className="py-2.5 px-4 font-medium">Ориентир цены</th>
                      <th className="py-2.5 px-5 font-medium">Зачем нужна</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1A202B]">
                    {result.currencyShoppingList.map((item, idx) => (
                      <tr key={idx} className="hover:bg-[#161B24]">
                        <td className="py-2.5 px-5 font-medium text-[#EFE9DC] whitespace-nowrap">
                          {item.currency}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[#D9AD66] whitespace-nowrap">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-[#A8AFBF] whitespace-nowrap">
                          {item.estimatedCost}
                        </td>
                        <td className="py-2.5 px-5 text-[#B5BCCB]">{item.purpose}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Detailed Step-by-Step Guide */}
          <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E2430] flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[#EFE9DC] flex items-center gap-2">
                <Hammer className="w-4 h-4 text-[#C89B54]" />
                <span>Подробная пошаговая инструкция крафта</span>
              </h3>
              <span className="text-xs font-mono tabular-nums text-[#848B9B]">
                {result.detailedSteps?.length || result.craftingSteps.length} шагов
              </span>
            </div>

            {Array.isArray(result.detailedSteps) && result.detailedSteps.length > 0 ? (
              <div className="divide-y divide-[#1C222E]">
                {result.detailedSteps.map((step, idx) => (
                  <div key={idx} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-mono text-sm font-semibold text-[#C89B54] tabular-nums">
                          {String(step.stepNumber || idx + 1).padStart(2, '0')}.
                        </span>
                        <h4 className="text-sm font-semibold text-[#F2ECE0]">{step.title}</h4>
                      </div>
                    </div>

                    {/* Currency + Odds strip */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div className="border border-[#202634] bg-[#0D1017] rounded-lg px-3.5 py-2 flex items-start gap-2">
                        <Coins className="w-3.5 h-3.5 text-[#D9AD66] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <span className="text-[#7D8596]">Валюта: </span>
                          <span className="text-[#E6E2D8] font-medium">{step.currencyNeeded}</span>
                        </div>
                      </div>
                      <div className="border border-[#202634] bg-[#0D1017] rounded-lg px-3.5 py-2 flex items-start gap-2">
                        <Dice5 className="w-3.5 h-3.5 text-[#6EE7B7] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <span className="text-[#7D8596]">Шанс / попытки: </span>
                          <span className="text-[#B6F0D1] font-medium">{step.estimatedOdds}</span>
                        </div>
                      </div>
                    </div>

                    <p className="text-xs text-[#C7CDD9] leading-relaxed whitespace-pre-line">
                      {step.instruction}
                    </p>

                    {step.warningOrTip && (
                      <div className="border border-[#4D3B1A] bg-[#1C160B] rounded-lg px-3.5 py-2.5 text-xs text-[#ECCF96] flex items-start gap-2 leading-relaxed">
                        <AlertTriangle className="w-3.5 h-3.5 text-[#E5B054] shrink-0 mt-0.5" />
                        <span>
                          <strong className="font-semibold text-[#F4D89D]">
                            Если не повезло / совет:{' '}
                          </strong>
                          {step.warningOrTip}
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-5">
                <ol className="space-y-2.5 text-xs text-[#B5BCCB]">
                  {result.craftingSteps.map((step, i) => (
                    <li key={i} className="flex gap-2.5 leading-relaxed">
                      <span className="font-mono text-[#C89B54] shrink-0">
                        {String(i + 1).padStart(2, '0')}.
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </section>

          {/* Why Upgrade + Trade Filters */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-2.5">
              <h3 className="text-sm font-semibold text-[#EFE9DC]">Почему это апгрейд</h3>
              <p className="text-xs text-[#A8AFBF] leading-relaxed">{result.whyUpgrade}</p>
            </div>

            {result.tradeSearchFilters.length > 0 && (
              <div className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-2.5">
                <h3 className="text-sm font-semibold text-[#D9AD66]">
                  Фильтры для pathofexile.com/trade (покупка базы или готовой вещи)
                </h3>
                <ul className="space-y-1.5 text-xs text-[#B5BCCB] list-disc pl-4 leading-relaxed">
                  {result.tradeSearchFilters.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
