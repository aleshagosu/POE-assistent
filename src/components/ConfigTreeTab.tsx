import { useMemo, useState } from 'react';
import { Compass, Gem, MessageSquare, Search, Sparkles } from 'lucide-react';
import type { ParsedBuild, StatImpactEstimate } from '../types/pob';
import {
  buildImpactContext,
  estimateItemImpact,
  estimateStatLinesImpact,
  formatSignedCompact,
  formatSignedPct,
} from '../utils/impactEstimator';
import { PassiveTreeCanvas } from './PassiveTreeCanvas';

interface ConfigTreeTabProps {
  build: ParsedBuild;
  onAskConfigAdvice: (prompt: string) => void;
}

type NotableSortMode = 'default' | 'dps' | 'ehp';

function ImpactReadout({
  impact,
  compact = false,
}: {
  impact: StatImpactEstimate;
  compact?: boolean;
}) {
  if (!impact.hasImpact) return null;
  const showDps = Math.abs(impact.dpsPercent) >= 0.05;
  const showEhp = Math.abs(impact.ehpPercent) >= 0.05;
  if (!showDps && !showEhp) return null;

  return (
    <div
      className={`flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono tabular-nums ${
        compact ? 'text-[10px]' : 'text-[11px]'
      }`}
      title="Ориентировочный вклад в билд по формулам масштабирования PoE 1"
    >
      {showDps && (
        <span className={impact.dpsDelta >= 0 ? 'text-[#6EE7B7]' : 'text-[#F87171]'}>
          ≈ {formatSignedCompact(impact.dpsDelta)} DPS ({formatSignedPct(impact.dpsPercent)})
        </span>
      )}
      {showEhp && (
        <span className={impact.ehpDelta >= 0 ? 'text-[#7DD3FC]' : 'text-[#F87171]'}>
          ≈ {formatSignedCompact(impact.ehpDelta)} EHP ({formatSignedPct(impact.ehpPercent)})
        </span>
      )}
    </div>
  );
}

export function ConfigTreeTab({ build, onAskConfigAdvice }: ConfigTreeTabProps) {
  const [notableFilter, setNotableFilter] = useState('');
  const [notableSort, setNotableSort] = useState<NotableSortMode>('default');
  const decoded = build.decodedTree;

  const impactCtx = useMemo(() => buildImpactContext(build), [build]);

  const notablesWithImpact = useMemo(() => {
    if (!decoded) return [];
    const q = notableFilter.trim().toLowerCase();
    const list = decoded.notables
      .filter((n) => {
        if (!q) return true;
        return (
          n.name.toLowerCase().includes(q) ||
          n.stats.some((s) => s.toLowerCase().includes(q))
        );
      })
      .map((node) => ({
        node,
        impact: estimateStatLinesImpact(node.stats, impactCtx),
      }));

    if (notableSort === 'dps') {
      list.sort((a, b) => b.impact.dpsPercent - a.impact.dpsPercent);
    } else if (notableSort === 'ehp') {
      list.sort((a, b) => b.impact.ehpPercent - a.impact.ehpPercent);
    }
    return list;
  }, [decoded, notableFilter, notableSort, impactCtx]);

  const specialSmallSummary = useMemo(() => {
    const counts = new Map<string, number>();
    for (const sn of decoded?.specialSmallNodes || []) {
      for (const st of sn.stats) {
        counts.set(st, (counts.get(st) || 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [decoded?.specialSmallNodes]);

  const clusterJewels = useMemo(
    () =>
      (build.jewels || []).filter(
        (j) =>
          j.baseType.toLowerCase().includes('cluster jewel') ||
          j.name.toLowerCase().includes('cluster jewel') ||
          j.rawText.toLowerCase().includes('cluster jewel')
      ),
    [build.jewels]
  );

  return (
    <div className="space-y-6">
      {/* Tree & Pantheon summary */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-[#EFE9DC]">
              Дерево пассивных умений и Пантеон
            </h2>
            {decoded && (
              <p className="text-[11px] text-[#7D8596] mt-0.5">
                Расшифровано по базе GitHub PoB {decoded.treeVersionUsed} · совпадений:{' '}
                {decoded.totalMatchedNodes} из {build.allocatedNodesCount}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() =>
              onAskConfigAdvice(
                'Проверь моё расшифрованное дерево талантов (Keystones, Ascendancy, Masteries, Notables), настройки Config в PoB, выбор Бандитов и Пантеона — нет ли лишних трат очков, завышенного DPS или упущенных сильных мастери?'
              )
            }
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9AD66] hover:text-[#F2CE8E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Разобрать дерево и Config с ИИ</span>
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-xs">
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Версия дерева PoE 1</dt>
            <dd className="mt-1 font-mono tabular-nums text-sm text-[#EFE9DC]">
              {build.treeVersion}
            </dd>
          </div>
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Вложено очков пассивок</dt>
            <dd className="mt-1 font-mono tabular-nums text-sm text-[#EFE9DC]">
              {build.allocatedNodesCount} нодов · {build.masteriesCount} мастери
              {decoded && decoded.jewelSocketsCount > 0
                ? ` · ${decoded.jewelSocketsCount} джевелов`
                : ''}
            </dd>
          </div>
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Выбор бандитов (Акт 2)</dt>
            <dd className="mt-1 text-sm text-[#EFE9DC]">
              {build.bandit === 'None' ? 'Убить всех (+1 очко)' : build.bandit}
            </dd>
          </div>
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Старший бог Пантеона</dt>
            <dd className="mt-1 text-sm text-[#EFE9DC]">{build.pantheonMajor}</dd>
          </div>
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Младший бог Пантеона</dt>
            <dd className="mt-1 text-sm text-[#EFE9DC]">{build.pantheonMinor}</dd>
          </div>
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Источник импорта</dt>
            <dd className="mt-1 text-sm text-[#EFE9DC] truncate">{build.source}</dd>
          </div>
        </dl>
      </section>

      {/* Interactive PoB-style Visual Passive Tree */}
      <PassiveTreeCanvas build={build} />

      {/* Cluster Jewels in Tree */}
      {clusterJewels.length > 0 && (
        <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#EFE9DC] flex items-center gap-2">
              <Gem className="w-4 h-4 text-[#52D69A]" />
              <span>Кластер-самоцветы в дереве (Cluster Jewels)</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#848B9B]">
              {clusterJewels.length} шт.
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {clusterJewels.map((cj) => {
              const cjImpact = estimateItemImpact(cj, impactCtx);
              return (
                <div
                  key={cj.id}
                  className="border border-[#1E332B] bg-[#0E1614] rounded-lg p-3.5 space-y-2"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[#A7F3D0]">{cj.name}</span>
                    <span className="text-[11px] font-mono text-[#6FA58E]">{cj.baseType}</span>
                  </div>
                  <ImpactReadout impact={cjImpact} />
                  <ul className="space-y-0.5 text-[11px] text-[#C8D4CE] leading-relaxed">
                    {[...cj.enchantMods, ...cj.implicits, ...cj.explicits, ...cj.craftedMods].map(
                      (mod, idx) => (
                        <li key={idx}>{mod}</li>
                      )
                    )}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Special Small Passive Mechanics (Rage, Charges, Block, Minions, etc.) */}
      {specialSmallSummary.length > 0 && (
        <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#EFE9DC]">
              Механики с малых пассивок (Rage, заряды, блок, миньоны и др.)
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#848B9B]">
              {decoded?.specialSmallNodes?.length || 0} нодов
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            {specialSmallSummary.map(([stat, count]) => {
              const statImpact = estimateStatLinesImpact(Array(count).fill(stat), impactCtx);
              return (
                <div
                  key={stat}
                  className="flex flex-col gap-1 px-3 py-2 rounded-lg border border-[#1E2430] bg-[#0E1219]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#D5CFC2]">{stat}</span>
                    {count > 1 && (
                      <span className="font-mono text-[11px] text-[#D9AD66] shrink-0">×{count}</span>
                    )}
                  </div>
                  <ImpactReadout impact={statImpact} compact />
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Decoded Keystones & Ascendancy */}
      {decoded && (decoded.keystones.length > 0 || decoded.ascendancyNodes.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Keystones */}
          <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#EFE9DC] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#D9AD66]" />
                <span>Ключевые умения (Keystones)</span>
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#848B9B]">
                {decoded.keystones.length}
              </span>
            </div>

            {decoded.keystones.length === 0 ? (
              <p className="text-xs text-[#7D8596]">Ключевые умения в дереве не выбраны.</p>
            ) : (
              <div className="space-y-2.5">
                {decoded.keystones.map((ks) => {
                  const ksImpact = estimateStatLinesImpact(ks.stats, impactCtx);
                  return (
                    <div
                      key={ks.id}
                      className="border border-[#2C251A] bg-[#17140F] rounded-lg p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-xs font-semibold text-[#F0D39A]">{ks.name}</span>
                        <ImpactReadout impact={ksImpact} compact />
                      </div>
                      {ks.stats.length > 0 && (
                        <ul className="space-y-0.5 text-[11px] text-[#C4BFB2] leading-relaxed">
                          {ks.stats.map((st, idx) => (
                            <li key={idx}>{st}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Ascendancy Nodes */}
          <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#EFE9DC] flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#C89B54]" />
                <span>Восхождение · {build.ascendancy}</span>
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#848B9B]">
                {decoded.ascendancyNodes.length} нодов
              </span>
            </div>

            {decoded.ascendancyNodes.length === 0 ? (
              <p className="text-xs text-[#7D8596]">Ноды восхождения не найдены в активном дереве.</p>
            ) : (
              <div className="space-y-2">
                {decoded.ascendancyNodes
                  .filter((n) => n.stats.length > 0)
                  .map((node) => {
                    const ascImpact = estimateStatLinesImpact(node.stats, impactCtx);
                    return (
                      <div
                        key={node.id}
                        className="border border-[#202634] bg-[#0F131B] rounded-lg p-3 space-y-1.5"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="text-xs font-semibold text-[#E8DFCE]">{node.name}</span>
                          <ImpactReadout impact={ascImpact} compact />
                        </div>
                        <ul className="space-y-0.5 text-[11px] text-[#9EA6B6] leading-relaxed">
                          {node.stats.map((st, idx) => (
                            <li key={idx}>{st}</li>
                          ))}
                        </ul>
                      </div>
                    );
                  })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Decoded Masteries */}
      {decoded && decoded.masteries.length > 0 && (
        <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E2430] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#EFE9DC]">Выбранные мастери (Masteries)</h2>
            <span className="text-xs font-mono tabular-nums text-[#848B9B]">
              {decoded.masteries.length} шт.
            </span>
          </div>
          <div className="divide-y divide-[#1A202B]">
            {decoded.masteries.map((m) => {
              const mImpact = estimateStatLinesImpact(m.stats, impactCtx);
              return (
                <div
                  key={`${m.nodeId}-${m.effectId}`}
                  className="px-5 py-3 space-y-1"
                >
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1.5">
                    <span className="text-xs font-medium text-[#D9AD66] shrink-0">
                      {m.masteryName}
                    </span>
                    <span className="text-xs text-[#D5CFC2] sm:text-right leading-relaxed">
                      {m.stats.join(' · ')}
                    </span>
                  </div>
                  <div className="sm:flex sm:justify-end">
                    <ImpactReadout impact={mImpact} compact />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Decoded Notables */}
      {decoded && decoded.notables.length > 0 && (
        <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E2430] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-[#EFE9DC]">
                Значимые пассивные навыки (Notables)
              </h2>
              <span className="text-xs font-mono tabular-nums text-[#848B9B]">
                {notablesWithImpact.length} / {decoded.notables.length}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <select
                value={notableSort}
                onChange={(e) => setNotableSort(e.target.value as NotableSortMode)}
                aria-label="Сортировка значимых навыков"
                className="rounded-lg border border-[#262D3C] bg-[#0B0D11] px-2.5 py-1.5 text-xs text-[#E6E2D8] focus:outline-none focus:border-[#C89B54]"
              >
                <option value="default">По порядку</option>
                <option value="dps">По вкладу в DPS</option>
                <option value="ehp">По вкладу в EHP</option>
              </select>
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-[#6D7586] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={notableFilter}
                  onChange={(e) => setNotableFilter(e.target.value)}
                  placeholder="Поиск по названию или стату..."
                  className="w-full rounded-lg border border-[#262D3C] bg-[#0B0D11] pl-8 pr-3 py-1.5 text-xs text-[#E6E2D8] placeholder:text-[#5B6375] focus:outline-none focus:border-[#C89B54]"
                />
              </div>
            </div>
          </div>

          <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[420px] overflow-y-auto">
            {notablesWithImpact.map(({ node, impact }) => (
              <div
                key={node.id}
                className="border border-[#1E2430] bg-[#0E1219] rounded-lg p-3 space-y-1.5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-[#EFE9DC]">{node.name}</span>
                  <ImpactReadout impact={impact} compact />
                </div>
                <ul className="space-y-0.5 text-[11px] text-[#9EA6B6] leading-relaxed">
                  {node.stats.map((st, idx) => (
                    <li key={idx}>{st}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}

      {!decoded && (
        <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 text-xs text-[#949BAA] leading-relaxed">
          Для этого билда пока нет расшифрованных нодов дерева из GitHub PoB (например, если билд
          был сохранён до подключения базы знаний или использует тестовые ID). Перезагрузите файл
          билда из папки PoB или импортируйте свежий код — ExileForge автоматически расшифрует все
          Keystones, Ascendancy, Masteries и Notables.
        </section>
      )}

      {/* PoB Configuration Inputs */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E2430] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#EFE9DC]">Активные параметры Config в PoB</h2>
          <span className="text-xs font-mono tabular-nums text-[#848B9B]">
            {build.config.length} параметров
          </span>
        </div>

        {build.config.length === 0 ? (
          <div className="p-6 text-xs text-[#8E95A5]">
            Вкладку Configuration в этом билде не настраивали (используются стандартные настройки
            PoB).
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#1E2430] text-[#7D8596]">
                <th className="py-2.5 px-5 font-medium">Параметр</th>
                <th className="py-2.5 px-5 font-medium text-right">Значение</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A202B]">
              {build.config.map((cfg) => (
                <tr key={cfg.name} className="hover:bg-[#171C26]">
                  <td className="py-2.5 px-5 text-[#D8D3C7]">{cfg.label}</td>
                  <td className="py-2.5 px-5 text-right font-mono tabular-nums text-[#C89B54]">
                    {typeof cfg.value === 'boolean'
                      ? cfg.value
                        ? 'Да'
                        : 'Нет'
                      : String(cfg.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* Author Notes */}
      {build.notes && (
        <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-[#EFE9DC]">Заметки билда (вкладка Notes)</h2>
          <p className="text-xs text-[#B3B9C7] whitespace-pre-wrap leading-relaxed">{build.notes}</p>
        </section>
      )}
    </div>
  );
}
