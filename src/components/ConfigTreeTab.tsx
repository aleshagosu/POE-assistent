import { MessageSquare } from 'lucide-react';
import type { ParsedBuild } from '../types/pob';

interface ConfigTreeTabProps {
  build: ParsedBuild;
  onAskConfigAdvice: (prompt: string) => void;
}

export function ConfigTreeTab({ build, onAskConfigAdvice }: ConfigTreeTabProps) {
  return (
    <div className="space-y-6">
      {/* Tree & Pantheon summary */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold text-[#EFE9DC]">Дерево пассивных умений и Пантеон</h2>
          <button
            type="button"
            onClick={() =>
              onAskConfigAdvice(
                'Проверь настройки моего Config в PoB, выбор Бандитов и Пантеона — нет ли завышенного DPS из-за нереалистичных галочек или упущенных защитных опций?'
              )
            }
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9AD66] hover:text-[#F2CE8E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Проверить честность Config с ИИ</span>
          </button>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-4 text-xs">
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Версия дерева PoE 1</dt>
            <dd className="mt-1 font-mono tabular-nums text-sm text-[#EFE9DC]">{build.treeVersion}</dd>
          </div>
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Вложено очков пассивок</dt>
            <dd className="mt-1 font-mono tabular-nums text-sm text-[#EFE9DC]">
              {build.allocatedNodesCount} нодов · {build.masteriesCount} мастери
            </dd>
          </div>
          <div className="border-t border-[#1E2430] pt-3">
            <dt className="text-[#8890A0]">Выбор бандитов (Акт 2)</dt>
            <dd className="mt-1 text-sm text-[#EFE9DC]">{build.bandit === 'None' ? 'Убить всех (+1 очко)' : build.bandit}</dd>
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

      {/* PoB Configuration Inputs */}
      <section className="border border-[#232936] bg-[#12161E] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E2430] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#EFE9DC]">Активные параметры Config в PoB</h2>
          <span className="text-xs font-mono tabular-nums text-[#848B9B]">{build.config.length} параметров</span>
        </div>

        {build.config.length === 0 ? (
          <div className="p-6 text-xs text-[#8E95A5]">
            Вкладку Configuration в этом билде не настраивали (используются стандартные настройки PoB).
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
                    {typeof cfg.value === 'boolean' ? (cfg.value ? 'Да' : 'Нет') : String(cfg.value)}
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
