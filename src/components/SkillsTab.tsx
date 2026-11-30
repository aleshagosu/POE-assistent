import { MessageSquare } from 'lucide-react';
import type { ParsedBuild } from '../types/pob';
import { translateSlot } from '../utils/formatters';

interface SkillsTabProps {
  build: ParsedBuild;
  onAskGemAdvice: (prompt: string) => void;
}

export function SkillsTab({ build, onAskGemAdvice }: SkillsTabProps) {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#F2ECE0]">Связки камней ({build.skills.length})</h2>
          <p className="text-xs text-[#8F96A6] mt-0.5">
            Основная связка в PoB: <span className="text-[#D9AD66] font-medium">{build.mainSkillName}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            onAskGemAdvice(
              'Проверь все мои связки камней из PoB под текущий патч 3.30: оптимальны ли саппорты в основном умении, какие камни стоит прокачать до 21/20 и какие актуальные Transfigured / Exceptional (Greater) саппорты или Empower/Enlighten дадут наибольший прирост?'
            )
          }
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#2C3444] bg-[#161B25] hover:border-[#C89B54] text-xs font-medium text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5 text-[#C89B54]" />
          <span>Разобрать связки с ИИ</span>
        </button>
      </div>

      {build.skills.length === 0 ? (
        <div className="border border-[#232936] bg-[#12161E] rounded-xl p-10 text-center text-xs text-[#8F96A6]">
          В этом экспорте PoB не найдено связок камней.
        </div>
      ) : (
        <div className="space-y-4">
          {build.skills.map((group) => {
            const activeGems = group.gems.filter((g) => g.enabled);
            return (
              <div
                key={group.id}
                className={`border rounded-xl bg-[#12161E] overflow-hidden ${
                  group.isMain ? 'border-[#C89B54]/60' : 'border-[#232936]'
                }`}
              >
                <div className="px-4 py-3 bg-[#151A24] border-b border-[#1E2430] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-[#EFE9DC]">
                      {group.label || group.gems[0]?.name || `Связка #${group.id}`}
                    </span>
                    <span className="text-[#565E70]" aria-hidden="true">·</span>
                    <span className="text-[#949BAA]">{translateSlot(group.slot)}</span>
                    {group.isMain && (
                      <>
                        <span className="text-[#565E70]" aria-hidden="true">·</span>
                        <span className="text-[#D9AD66] font-medium">Основное умение</span>
                      </>
                    )}
                    {!group.enabled && (
                      <>
                        <span className="text-[#565E70]" aria-hidden="true">·</span>
                        <span className="text-[#8E95A5]">Отключена в PoB</span>
                      </>
                    )}
                  </div>
                  <div className="font-mono tabular-nums text-xs text-[#9DA5B5]">
                    {activeGems.length}L
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[#1D232F] text-[#7D8596]">
                        <th className="py-2 px-4 font-medium">Камень</th>
                        <th className="py-2 px-4 font-medium">Тип</th>
                        <th className="py-2 px-4 font-medium text-right">Уровень / Качество</th>
                        <th className="py-2 px-4 font-medium text-right">Статус</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1A202B]">
                      {group.gems.map((gem, idx) => (
                        <tr
                          key={`${group.id}-${idx}-${gem.name}`}
                          className={`hover:bg-[#171C26] transition-colors ${
                            !gem.enabled ? 'opacity-50' : ''
                          }`}
                        >
                          <td className="py-2.5 px-4 font-medium text-[#E6E2D8]">
                            <span className={gem.isSupport ? 'text-[#9CB2DF]' : 'text-[#52C4B8]'}>
                              {gem.name}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-[#8E96A6]">
                            {gem.isSupport ? 'Поддержка' : 'Активный'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#D8D3C7]">
                            {gem.level} / {gem.quality}%
                          </td>
                          <td className="py-2.5 px-4 text-right text-[#8E96A6]">
                            {gem.enabled ? 'Вкл' : 'Выкл'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
