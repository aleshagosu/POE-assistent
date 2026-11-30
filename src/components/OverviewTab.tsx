import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Info,
  Loader2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { AiAuditResult, BuildDiagnostic, BuildStats, ParsedBuild } from '../types/pob';
import { postAiWithKeepalive } from '../utils/api';
import { formatDps, formatNumber } from '../utils/formatters';
import { PoBItemCard } from './PoBItemCard';

interface OverviewTabProps {
  build: ParsedBuild;
  audit: AiAuditResult | null;
  pobEngineAvailable?: boolean;
  onStatsRecalculated?: (
    stats: BuildStats,
    isCI: boolean,
    mainSkillName?: string,
    diagnostics?: BuildDiagnostic[]
  ) => void;
  onAuditUpdate: (audit: AiAuditResult) => void;
  onJumpToCraft: (slot: string) => void;
}

const BUDGET_PRESETS = ['До 2 Divine', '5–10 Divine', '20–50 Divine', '100+ Divine (Эндгейм)'];
const GOAL_PRESETS = [
  'Комфортные T16 карты',
  'Фарм T17 карт',
  'Пиннакл и Убер-боссы',
  'Максимальная выживаемость',
];

export function OverviewTab({
  build,
  audit,
  pobEngineAvailable,
  onStatsRecalculated,
  onAuditUpdate,
  onJumpToCraft,
}: OverviewTabProps) {
  const [budget, setBudget] = useState(BUDGET_PRESETS[1]);
  const [goal, setGoal] = useState(GOAL_PRESETS[0]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [recalculating, setRecalculating] = useState(false);
  const [recalcInfo, setRecalcInfo] = useState<string | null>(null);
  const [recalcError, setRecalcError] = useState<string | null>(null);

  useEffect(() => {
    setRecalcInfo(null);
    setRecalcError(null);
  }, [build.id, build.pobCode]);

  const s = build.stats;
  const isCI = Boolean(build.isChaosInoculation || Math.round(s.life) === 1);

  const handleRecalculatePoB = async () => {
    if (!build.pobCode) return;
    setRecalculating(true);
    setRecalcError(null);
    setRecalcInfo(null);
    try {
      const res = await fetch('/api/pob-engine/recalculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pobCode: build.pobCode }),
      });
      const data = await res.json();
      const result = data?.result;
      if (!res.ok || !result?.stats) {
        throw new Error(data?.error || 'Не удалось пересчитать билд в движке PoB.');
      }
      const isResultCI = Boolean(
        result.isChaosInoculation ||
          Math.round(result.stats.life) === 1 ||
          (result.stats.chaosRes ?? 0) >= 100
      );
      onStatsRecalculated?.(
        result.stats as BuildStats,
        isResultCI,
        typeof result.mainSkillName === 'string' ? result.mainSkillName : undefined,
        Array.isArray(result.diagnostics) ? (result.diagnostics as BuildDiagnostic[]) : undefined
      );
      setRecalcInfo(
        `Пересчитано движком Path of Building v${result.pobVersion || '2.69'} за ${result.elapsedMs ?? 0} мс`
      );
    } catch (err) {
      setRecalcError(err instanceof Error ? err.message : 'Ошибка пересчёта PoB.');
    } finally {
      setRecalculating(false);
    }
  };

  const handleRunAudit = async () => {
    setLoadingAudit(true);
    setAuditError(null);
    try {
      const data = await postAiWithKeepalive<{ audit?: AiAuditResult }>(
        '/api/ai/analyze',
        { build, budget, goal },
        'Не удалось провести ИИ-аудит билда'
      );
      if (!data.audit) {
        throw new Error('Сервер вернул пустой результат аудита.');
      }
      onAuditUpdate(data.audit);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Ошибка ИИ-аудита.');
    } finally {
      setLoadingAudit(false);
    }
  };

  const renderResValue = (val: number, cap = 75) => {
    const isCapped = val >= cap;
    return (
      <span className={`font-mono tabular-nums font-medium ${isCapped ? 'text-[#E6E2D8]' : 'text-[#F07171]'}`}>
        {val}%
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Live PoB Engine Recalc Action Strip */}
      {build.pobCode && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-xl border border-[#222938] bg-[#10141C]">
          <div className="flex items-center gap-2 text-xs min-w-0">
            <Cpu
              className={`w-4 h-4 shrink-0 ${
                pobEngineAvailable ? 'text-[#6EE7B7]' : 'text-[#848B9B]'
              }`}
            />
            {recalcError ? (
              <span className="text-[#F3B1B1] truncate">{recalcError}</span>
            ) : recalcInfo ? (
              <span className="text-[#8CE0B0] truncate">{recalcInfo}</span>
            ) : (
              <span className="text-[#9AA2B2] truncate">
                {pobEngineAvailable
                  ? 'Движок Path of Building активен — можно пересчитать все цифры билда напрямую в LuaJIT.'
                  : 'Для живого пересчёта статов подключите движок Path of Building в Настройках.'}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={recalculating || !pobEngineAvailable}
            onClick={() => void handleRecalculatePoB()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#2A3A33] bg-[#13201A] hover:border-[#52D69A] disabled:opacity-45 text-xs font-medium text-[#A2E8C4] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {recalculating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Cpu className="w-3.5 h-3.5" />
            )}
            <span>{recalculating ? 'Пересчёт PoB...' : 'Пересчитать в движке PoB'}</span>
          </button>
        </div>
      )}

      {/* Primary KPI Strip */}
      <section className="grid grid-cols-2 xl:grid-cols-4 border border-[#232936] bg-[#12161E] rounded-xl divide-y xl:divide-y-0 xl:divide-x divide-[#1E2430]">
        <div className="p-4">
          <div className="text-xs text-[#8F96A6]">Итоговый DPS (PoB)</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-[#F2D399]">
            {formatDps(s.combinedDps)}
          </div>
          <div className="mt-1 text-xs text-[#848B9B] font-mono tabular-nums">
            {s.dotDps > s.totalDps
              ? `DoT: ${formatDps(s.dotDps)}`
              : `Крит ${s.critChance.toFixed(1)}% · Hit ${s.hitChance > 0 ? `${s.hitChance.toFixed(1)}%` : '—'}`}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#8F96A6]">Effective Hit Pool</div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-[#E8E4DA]">
            {formatDps(s.totalEhp)}
          </div>
          <div className="mt-1 text-xs text-[#848B9B] font-mono tabular-nums">
            Phys Max: {formatDps(s.physMaxHit)}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#8F96A6]">
            {isCI ? 'Энергощит (Chaos Inoculation)' : 'Здоровье / Энергощит'}
          </div>
          <div className="mt-1.5 text-2xl font-mono tabular-nums font-semibold text-[#E8E4DA]">
            {isCI ? (
              <span className="text-[#8FA8E8]">{formatNumber(s.energyShield)} ES</span>
            ) : (
              <>
                {formatNumber(s.life)}
                {s.energyShield > 100 && (
                  <span className="text-base text-[#8FA8E8] ml-1.5">/ {formatNumber(s.energyShield)}</span>
                )}
              </>
            )}
          </div>
          <div className="mt-1 text-xs text-[#848B9B] font-mono tabular-nums">
            {isCI
              ? `1 HP (CI) · Мана: ${formatNumber(s.manaUnreserved)}`
              : `Реген: ${formatNumber(s.lifeRegen)}/с · Мана: ${formatNumber(s.manaUnreserved)}`}
          </div>
        </div>

        <div className="p-4">
          <div className="text-xs text-[#8F96A6]">Сопротивления (F / C / L / Ch)</div>
          <div className="mt-1.5 text-lg font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
            {renderResValue(s.fireRes)}
            <span className="text-[#4B5366]">/</span>
            {renderResValue(s.coldRes)}
            <span className="text-[#4B5366]">/</span>
            {renderResValue(s.lightningRes)}
            <span className="text-[#4B5366]">/</span>
            {isCI ? (
              <span className="font-mono text-sm font-medium text-[#6EE7B7]">CI (Иммунитет)</span>
            ) : (
              <span
                className={`font-mono tabular-nums font-medium ${
                  s.chaosRes >= 35
                    ? 'text-[#6EE7B7]'
                    : s.chaosRes >= 0
                      ? 'text-[#EAB308]'
                      : 'text-[#F07171]'
                }`}
              >
                {s.chaosRes}%
              </span>
            )}
          </div>
          <div
            className="mt-1 text-xs text-[#848B9B] font-mono tabular-nums"
            title="Подавление чар · Блок атак / Блок чар"
          >
            Suppress: {Math.round(s.spellSuppression)}% · Block: {Math.round(s.blockChance)}% /{' '}
            {Math.round(s.spellBlockChance)}%
          </div>
        </div>
      </section>

      {/* Detailed Stat Breakdown Table */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="border border-[#232936] bg-[#12161E] rounded-xl p-5">
          <h2 className="text-sm font-semibold text-[#EFE9DC] mb-3">Защитные показатели</h2>
          <dl className="divide-y divide-[#1D232F] text-xs">
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Броня (Armour / PDR)</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                {formatNumber(s.armour)} ({Math.round(s.physDamageReduction)}%)
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Уклонение (Evasion / Evade)</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                {formatNumber(s.evasion)} ({Math.round(s.evadeChance)}%)
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Подавление чар (Spell Suppression)</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">{Math.round(s.spellSuppression)}%</dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Блок атак / Блок чар</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                {Math.round(s.blockChance)}% / {Math.round(s.spellBlockChance)}%
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Max Hit (Phys / Ele / Chaos)</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                {formatDps(s.physMaxHit)} / {formatDps(Math.min(s.fireMaxHit, s.coldMaxHit, s.lightningMaxHit))} / {isCI ? 'Иммунитет (CI)' : formatDps(s.chaosMaxHit)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="border border-[#232936] bg-[#12161E] rounded-xl p-5">
          <h2 className="text-sm font-semibold text-[#EFE9DC] mb-3">Урон и атрибуты</h2>
          <dl className="divide-y divide-[#1D232F] text-xs">
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Скорость атаки / каста</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                {s.attackCastRate > 0 ? `${s.attackCastRate.toFixed(2)} / сек` : '—'}
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Шанс крита / Множитель</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                {s.critChance.toFixed(1)}% / {Math.round(s.critMultiplier)}%
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Шанс попадания (Accuracy)</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                {s.hitChance > 0 ? `${s.hitChance.toFixed(1)}%` : '100%'}
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Сила / Ловкость / Интеллект</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                {formatNumber(s.str)} / {formatNumber(s.dex)} / {formatNumber(s.int)}
              </dd>
            </div>
            <div className="py-2 flex justify-between gap-4">
              <dt className="text-[#949BAA]">Бонус скорости бега</dt>
              <dd className="font-mono tabular-nums text-[#E6E2D8]">
                +{Math.max(0, Math.round((s.movementSpeedMod - 1) * 100))}%
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Automated PoE 1 Build Diagnostics */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#EFE9DC]">Автоматическая диагностика по цифрам PoB</h2>
          <span className="text-xs text-[#848B9B] font-mono tabular-nums">
            {build.diagnostics.length > 0
              ? `Найдено пунктов: ${build.diagnostics.length}`
              : 'Критических проблем не выявлено'}
          </span>
        </div>

        {build.diagnostics.length === 0 ? (
          <div className="flex items-center gap-2.5 text-xs text-[#8CE0B0] py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Базовые капы PoE 1 (стихийные резисты, здоровье, фласки, 6-линк) в норме.</span>
          </div>
        ) : (
          <div className="divide-y divide-[#1E2430]">
            {build.diagnostics.map((diag) => {
              const Icon =
                diag.severity === 'critical'
                  ? ShieldAlert
                  : diag.severity === 'warning'
                    ? AlertTriangle
                    : Info;
              const sevColor =
                diag.severity === 'critical'
                  ? 'text-[#F07171]'
                  : diag.severity === 'warning'
                    ? 'text-[#EAB308]'
                    : 'text-[#89A8E8]';
              const sevLabel =
                diag.severity === 'critical'
                  ? 'Критично'
                  : diag.severity === 'warning'
                    ? 'Внимание'
                    : 'Рекомендация';

              return (
                <div key={diag.id} className="py-3 first:pt-1 last:pb-1 flex items-start gap-3">
                  <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${sevColor}`} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-medium text-[#EFE9DC]">
                        {diag.title}
                      </div>
                      <div className="text-xs flex items-center gap-2">
                        <span className={sevColor}>{sevLabel}</span>
                        {diag.metric && (
                          <>
                            <span className="text-[#4B5366]" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-[#C8C2B5]">{diag.metric}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <p className="text-xs text-[#9BA2B2] mt-1 leading-relaxed">{diag.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* AI Audit Section */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-[#1E2430]">
          <div>
            <h2 className="text-base font-semibold text-[#F2ECE0]">ИИ-Аудит и план апгрейдов</h2>
            <p className="text-xs text-[#949BAA] mt-1">
              Подберёт приоритетные улучшения под бюджет, подскажет фильтры на трейде и выдаст предметы для вставки в PoB.
            </p>
          </div>

          <button
            type="button"
            disabled={loadingAudit}
            onClick={handleRunAudit}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#C89B54] hover:bg-[#D8AD67] disabled:opacity-50 text-[#0E1014] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loadingAudit ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Анализ билда...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>{audit ? 'Обновить аудит' : 'Провести аудит билда'}</span>
              </>
            )}
          </button>
        </div>

        {/* Budget & Goal Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="audit-budget" className="block text-xs text-[#949BAA] mb-1.5">
              Бюджет на апгрейды
            </label>
            <select
              id="audit-budget"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
            >
              {BUDGET_PRESETS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="audit-goal" className="block text-xs text-[#949BAA] mb-1.5">
              Целевой контент
            </label>
            <select
              id="audit-goal"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="w-full rounded-lg border border-[#283040] bg-[#0B0D11] px-3 py-2 text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
            >
              {GOAL_PRESETS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </div>
        </div>

        {auditError && (
          <div
            role="alert"
            className="p-3.5 rounded-lg border border-[#7F2D2D] bg-[#241214] text-xs text-[#F3B1B1]"
          >
            {auditError}
          </div>
        )}

        {loadingAudit && !audit && (
          <div className="space-y-3 py-4">
            <div className="h-4 w-3/4 bg-[#1C222E] rounded animate-pulse" />
            <div className="h-4 w-full bg-[#1C222E] rounded animate-pulse" />
            <div className="h-24 w-full bg-[#1C222E] rounded animate-pulse" />
          </div>
        )}

        {audit && (
          <div className="space-y-6 pt-1">
            {/* Summary + Verdict */}
            <div className="space-y-3">
              <p className="text-sm text-[#EAE4D8] leading-relaxed">{audit.summary}</p>
              <p className="text-xs text-[#C89B54] leading-relaxed">{audit.playstyleVerdict}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#1E2430]">
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-[#EFE9DC]">Разбор урона</h3>
                <p className="text-xs text-[#A5ACBC] leading-relaxed">{audit.offenseAnalysis}</p>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xs font-semibold text-[#EFE9DC]">Разбор выживаемости</h3>
                <p className="text-xs text-[#A5ACBC] leading-relaxed">{audit.defenseAnalysis}</p>
              </div>
            </div>

            {/* Priority Upgrade Roadmap */}
            <div className="space-y-4 pt-2 border-t border-[#1E2430]">
              <h3 className="text-sm font-semibold text-[#EFE9DC]">Приоритетный план улучшений</h3>
              <div className="space-y-4">
                {audit.upgrades.map((up) => (
                  <div
                    key={`${up.priority}-${up.slot}`}
                    className="pb-4 border-b border-[#1E2430] last:border-b-0 last:pb-0 space-y-3"
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-sm font-semibold text-[#F2ECE0]">
                        <span className="font-mono text-[#C89B54] mr-2">0{up.priority}.</span>
                        {up.title}
                      </div>
                      <div className="text-xs text-[#9A9589] flex items-center gap-2">
                        <span>{up.slot}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[#D9AD66]">{up.estimatedBudget}</span>
                      </div>
                    </div>

                    <div className="text-xs text-[#7CE0AD]">{up.impactSummary}</div>
                    <p className="text-xs text-[#A8AFBF] leading-relaxed">{up.explanation}</p>

                    {up.tradeSearchTips.length > 0 && (
                      <div className="text-xs text-[#9198A8]">
                        <span className="text-[#D4CFC4] font-medium">Поиск на Trade: </span>
                        {up.tradeSearchTips.join(' · ')}
                      </div>
                    )}

                    {up.pobCustomItem && up.pobCustomItem.includes('Rarity:') && (
                      <div className="pt-1 max-w-xl">
                        <PoBItemCard rawPoBText={up.pobCustomItem} slotOverride={`Пример для PoB · ${up.slot}`} compact />
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={() => onJumpToCraft(up.slot)}
                        className="text-xs text-[#C89B54] hover:text-[#ECC27B] transition-colors cursor-pointer"
                      >
                        Сгенерировать детальный крафт для слота «{up.slot}» →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {audit.gemAndConfigTips.length > 0 && (
              <div className="pt-3 border-t border-[#1E2430] space-y-2">
                <h3 className="text-xs font-semibold text-[#EFE9DC]">Советы по камням и Config в PoB</h3>
                <ul className="space-y-1.5 text-xs text-[#A5ACBC] list-disc pl-4">
                  {audit.gemAndConfigTips.map((tip, i) => (
                    <li key={i} className="leading-relaxed">
                      {tip}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
