import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Coins,
  Cpu,
  Dice5,
  Download,
  Hammer,
  Layers,
  Loader2,
  ShoppingBag,
  X,
} from 'lucide-react';
import type { CraftItemResult, ParsedBuild, PoBItemSimulationResult } from '../types/pob';
import { parseJsonSafely, postAiWithKeepalive } from '../utils/api';
import { translateSlot } from '../utils/formatters';
import { formatSignedCompact, formatSignedPct } from '../utils/impactEstimator';
import { parsePastedReferenceItem } from '../utils/pastedItemParser';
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
  'Jewel',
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
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CraftItemResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<PoBItemSimulationResult | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [exportingCode, setExportingCode] = useState(false);
  const [exportedCopied, setExportedCopied] = useState(false);

  useEffect(() => {
    if (initialSlot) {
      setSlot(initialSlot);
    }
  }, [initialSlot]);

  useEffect(() => {
    setResult(null);
    setSimResult(null);
    setSimError(null);
    setExportedCopied(false);
  }, [build.id]);

  useEffect(() => {
    setSimResult(null);
    setSimError(null);
    setExportedCopied(false);
  }, [build.pobCode]);

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - started) / 1000));
    }, 500);
    return () => window.clearInterval(timer);
  }, [loading]);

  const parsedPastedItem = useMemo(
    () => parsePastedReferenceItem(requirements),
    [requirements]
  );

  // When a PoE / PoB item is pasted, automatically select its matching equipment slot
  // (keeping Ring 2 or Flask 2-5 if user already chose that specific sub-slot).
  useEffect(() => {
    const detected = parsedPastedItem?.detectedSlot;
    if (!detected) return;
    setSlot((prev) => {
      if (detected === 'Ring 1' && (prev === 'Ring 1' || prev === 'Ring 2')) return prev;
      if (detected === 'Flask 1' && prev.startsWith('Flask ')) return prev;
      if (SLOTS.includes(detected)) return detected;
      return prev;
    });
  }, [parsedPastedItem?.detectedSlot]);

  const handlePasteFromClipboard = async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText && clipText.trim()) {
        setRequirements(clipText.trim());
      }
    } catch {
      // Clipboard API may require manual Ctrl+V in some browsers
    }
  };

  const currentItem =
    build.equipment.find((i) => i.slot === slot) ||
    build.flasks.find((i) => i.slot === slot) ||
    build.jewels.find((i) => i.slot === slot);

  const runPoBSimulation = async (
    targetSlot: string,
    itemText: string,
    includeExportCode = false
  ): Promise<PoBItemSimulationResult | null> => {
    if (!build.pobCode || !itemText.trim()) return null;
    if (includeExportCode) {
      setExportingCode(true);
    } else {
      setSimLoading(true);
      setSimError(null);
    }
    try {
      const res = await fetch('/api/pob-engine/simulate-item', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pobCode: build.pobCode,
          slot: targetSlot,
          socketNodeId: currentItem?.socketNodeId,
          itemText,
          includeExportCode,
        }),
      });
      const data = await parseJsonSafely<{ simulation?: PoBItemSimulationResult; error?: string }>(
        res,
        'Ошибка симуляции в движке PoB'
      );
      if (data.simulation?.ok) {
        setSimResult(data.simulation);
        setSimError(null);
        return data.simulation;
      }
      throw new Error(data.error || 'PoB не вернул результат расчёта.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Симуляция в PoB недоступна.';
      setSimError(msg);
      return null;
    } finally {
      if (includeExportCode) setExportingCode(false);
      else setSimLoading(false);
    }
  };

  const handleExportBuildWithItem = async () => {
    if (!result?.pobCustomItem) return;
    let code = simResult?.exportedPoBCode;
    if (!code) {
      const fresh = await runPoBSimulation(result.slot || slot, result.pobCustomItem, true);
      code = fresh?.exportedPoBCode;
    }
    if (code) {
      try {
        await navigator.clipboard.writeText(code);
        setExportedCopied(true);
        setTimeout(() => setExportedCopied(false), 2500);
      } catch {
        // Ignore clipboard denial
      }
    }
  };

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    setSimResult(null);
    setSimError(null);
    setExportedCopied(false);
    try {
      const data = await postAiWithKeepalive<{ result?: CraftItemResult }>(
        '/api/ai/craft-item',
        { build, slot, budget, requirements },
        'Не удалось подобрать предмет и план крафта'
      );
      if (!data.result) {
        throw new Error('Сервер вернул пустой результат крафта.');
      }
      setResult(data.result);
      if (build.pobCode && data.result.pobCustomItem) {
        void runPoBSimulation(data.result.slot || slot, data.result.pobCustomItem, false);
      }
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

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="craft-req" className="block text-xs text-[#949BAA]">
              Пожелания к модам или предмет-образец из PoE / PoB (необязательно)
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePasteFromClipboard}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#283040] bg-[#0B0D11] hover:border-[#C89B54]/70 text-[11px] text-[#C8C2B5] hover:text-[#F0D39A] transition-colors cursor-pointer"
                title="Вставить скопированный предмет (Ctrl+C из игры или PoB)"
              >
                <ClipboardPaste className="w-3 h-3" />
                <span>Вставить из буфера</span>
              </button>
              {requirements.trim() && (
                <button
                  type="button"
                  onClick={() => setRequirements('')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-[#283040] bg-[#0B0D11] hover:border-[#7F2D2D] text-[11px] text-[#8F96A6] hover:text-[#F3B1B1] transition-colors cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Очистить</span>
                </button>
              )}
            </div>
          </div>

          <textarea
            id="craft-req"
            rows={parsedPastedItem ? 5 : 3}
            value={requirements}
            onChange={(e) => setRequirements(e.target.value)}
            placeholder="Напишите нужные моды текстом ИЛИ вставьте через Ctrl+V готовый предмет из Path of Exile (Ctrl+C в игре) или Path of Building — мы автоматически распознаем базу, слот и все нужные статы для крафта."
            className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3.5 py-2.5 text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54] font-mono leading-relaxed resize-y"
          />

          {parsedPastedItem && (
            <div className="rounded-lg border border-[#3B4B3A] bg-[#0E1612] px-3.5 py-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[#8CE0B0] font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Распознан предмет-образец ({parsedPastedItem.sourceFormat === 'ingame' ? 'из игры PoE' : 'из PoB'}):{' '}
                    <span className="text-[#F2ECE0]">{parsedPastedItem.baseType}</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-[#94A39B]">
                  {parsedPastedItem.detectedSlot && (
                    <span>Слот: {translateSlot(parsedPastedItem.detectedSlot)}</span>
                  )}
                  {parsedPastedItem.itemLevel ? <span>· ilvl {parsedPastedItem.itemLevel}</span> : null}
                  {parsedPastedItem.influences.length > 0 && (
                    <span>· {parsedPastedItem.influences.join(' / ')}</span>
                  )}
                  {parsedPastedItem.synthesised && <span>· Synthesised</span>}
                </div>
              </div>

              {(parsedPastedItem.implicits.length > 0 ||
                parsedPastedItem.fracturedMods.length > 0 ||
                parsedPastedItem.explicits.length > 0 ||
                parsedPastedItem.craftedMods.length > 0) && (
                <div className="border-t border-[#1F3124] pt-2 space-y-1 text-[11px]">
                  <div className="text-[#7E9689] mb-1">
                    Целевые статы, под которые будет рассчитан план крафта:
                  </div>
                  {parsedPastedItem.implicits.map((m, i) => (
                    <div key={`p-imp-${i}`} className="text-[#9BB4E8]">
                      • {m} <span className="text-[#657599]">(implicit)</span>
                    </div>
                  ))}
                  {parsedPastedItem.fracturedMods.map((m, i) => (
                    <div key={`p-fr-${i}`} className="text-[#E3C578]">
                      • {m} <span className="text-[#9E884E]">(fractured)</span>
                    </div>
                  ))}
                  {parsedPastedItem.explicits.map((m, i) => (
                    <div key={`p-ex-${i}`} className="text-[#CBD7F2]">
                      • {m}
                    </div>
                  ))}
                  {parsedPastedItem.craftedMods.map((m, i) => (
                    <div key={`p-cr-${i}`} className="text-[#9ED0FF]">
                      • {m} <span className="text-[#648BB3]">(crafted)</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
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
                <span>
                  Расчёт крафта по RePoE...{elapsedSec > 0 ? ` (${elapsedSec}с)` : ''}
                </span>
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

      {/* Exact Path of Building Engine Simulation (Before -> After) */}
      {result && build.pobCode && (
        <section className="border border-[#283546] bg-[#101620] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#6EE7B7]" />
              <span className="text-xs font-semibold text-[#EFE9DC]">
                Точный расчёт движка Path of Building
                {simResult?.pobVersion ? ` v${simResult.pobVersion}` : ''}
              </span>
              {simResult && (
                <span className="text-[10px] font-mono text-[#7D8596] tabular-nums">
                  ({simResult.elapsedMs} мс · слот {simResult.slotUsed})
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {simResult && (
                <button
                  type="button"
                  disabled={exportingCode}
                  onClick={() => void handleExportBuildWithItem()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#3B4B3A] bg-[#122019] hover:border-[#52D69A] text-[11px] font-medium text-[#9CE3BE] transition-colors cursor-pointer"
                >
                  {exportingCode ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : exportedCopied ? (
                    <Check className="w-3.5 h-3.5 text-[#52D69A]" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {exportedCopied
                      ? 'Код обновлённого билда скопирован!'
                      : 'Скопировать билд с этой вещью (PoB-код)'}
                  </span>
                </button>
              )}
              {!simLoading && (
                <button
                  type="button"
                  onClick={() =>
                    void runPoBSimulation(result.slot || slot, result.pobCustomItem, false)
                  }
                  className="px-2.5 py-1.5 rounded-lg border border-[#283040] bg-[#0B0D11] hover:border-[#C89B54] text-[11px] text-[#C8C2B5] cursor-pointer"
                >
                  Пересчитать
                </button>
              )}
            </div>
          </div>

          {simLoading ? (
            <div className="flex items-center gap-2 text-xs text-[#9AA3B5] py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#6EE7B7]" />
              <span>Примеряем сгенерированный предмет в реальном движке PoB...</span>
            </div>
          ) : simResult ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 font-mono text-xs tabular-nums">
                <div className="rounded-lg border border-[#1E2736] bg-[#0B0F17] px-3 py-2">
                  <div className="text-[10px] font-sans text-[#7D8596]">Изменение DPS</div>
                  <div
                    className={`text-sm font-semibold mt-0.5 ${
                      simResult.delta.dpsDelta > 0
                        ? 'text-[#6EE7B7]'
                        : simResult.delta.dpsDelta < 0
                          ? 'text-[#F87171]'
                          : 'text-[#A0A8B8]'
                    }`}
                  >
                    {formatSignedCompact(simResult.delta.dpsDelta)} (
                    {formatSignedPct(simResult.delta.dpsPercent)})
                  </div>
                </div>

                <div className="rounded-lg border border-[#1E2736] bg-[#0B0F17] px-3 py-2">
                  <div className="text-[10px] font-sans text-[#7D8596]">Effective Hit Pool</div>
                  <div
                    className={`text-sm font-semibold mt-0.5 ${
                      simResult.delta.ehpDelta > 0
                        ? 'text-[#7DD3FC]'
                        : simResult.delta.ehpDelta < 0
                          ? 'text-[#F87171]'
                          : 'text-[#A0A8B8]'
                    }`}
                  >
                    {formatSignedCompact(simResult.delta.ehpDelta)} (
                    {formatSignedPct(simResult.delta.ehpPercent)})
                  </div>
                </div>

                <div className="rounded-lg border border-[#1E2736] bg-[#0B0F17] px-3 py-2">
                  <div className="text-[10px] font-sans text-[#7D8596]">Phys Max Hit</div>
                  <div
                    className={`text-sm font-semibold mt-0.5 ${
                      simResult.delta.physMaxHitDelta > 0
                        ? 'text-[#A7F3D0]'
                        : simResult.delta.physMaxHitDelta < 0
                          ? 'text-[#F87171]'
                          : 'text-[#A0A8B8]'
                    }`}
                  >
                    {formatSignedCompact(simResult.delta.physMaxHitDelta)}
                  </div>
                </div>

                <div className="rounded-lg border border-[#1E2736] bg-[#0B0F17] px-3 py-2">
                  <div className="text-[10px] font-sans text-[#7D8596]">Life / ES</div>
                  <div className="text-sm font-semibold mt-0.5 text-[#E6E2D8]">
                    {!build.isChaosInoculation && simResult.delta.lifeDelta !== 0
                      ? `${formatSignedCompact(simResult.delta.lifeDelta)} HP`
                      : ''}
                    {!build.isChaosInoculation &&
                    simResult.delta.lifeDelta !== 0 &&
                    simResult.delta.esDelta !== 0
                      ? ' · '
                      : ''}
                    {simResult.delta.esDelta !== 0
                      ? `${formatSignedCompact(simResult.delta.esDelta)} ES`
                      : build.isChaosInoculation || simResult.delta.lifeDelta === 0
                        ? '0'
                        : ''}
                  </div>
                </div>
              </div>

              {/* Resistances & Attributes summary strip */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-[#9EA6B6]">
                <span>
                  Res (F/C/L/Ch):{' '}
                  <span className="text-[#E6E2D8]">
                    {Math.round(simResult.after.fireRes)}% / {Math.round(simResult.after.coldRes)}%
                    / {Math.round(simResult.after.lightningRes)}% /{' '}
                    {Math.round(simResult.after.chaosRes)}%
                  </span>
                </span>
                <span>
                  Мана своб.:{' '}
                  <span
                    className={
                      simResult.after.manaUnreserved < 0 ? 'text-[#F87171]' : 'text-[#E6E2D8]'
                    }
                  >
                    {Math.round(simResult.after.manaUnreserved)}
                  </span>
                </span>
              </div>

              {simResult.violations.length > 0 && (
                <div className="rounded-lg border border-[#7F2D2D] bg-[#241214] px-3.5 py-2.5 space-y-1 text-xs text-[#F3B1B1]">
                  <div className="font-semibold flex items-center gap-1.5 text-[#FCA5A5]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Внимание: замена нарушит ограничения билда</span>
                  </div>
                  {simResult.violations.map((v, idx) => (
                    <div key={idx} className="text-[11px]">
                      • {v.message}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : simError ? (
            <div className="text-[11px] text-[#949BAA]">
              Точный расчёт PoB не выполнен: {simError}
            </div>
          ) : null}
        </section>
      )}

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
