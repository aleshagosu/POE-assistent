import { useState } from 'react';
import { Check, Copy, Hammer, MessageSquare, Store } from 'lucide-react';
import type { ParsedItem, StatImpactEstimate } from '../types/pob';
import { getRarityColor, parsePoBSnippet, translateSlot } from '../utils/formatters';
import { formatSignedCompact, formatSignedPct } from '../utils/impactEstimator';

interface PoBItemCardProps {
  item?: ParsedItem;
  rawPoBText?: string;
  slotOverride?: string;
  compact?: boolean;
  impact?: StatImpactEstimate;
  onUpgradeClick?: (slot: string, item?: ParsedItem) => void;
  onFindMarketClick?: (slot: string, item?: ParsedItem) => void;
  onDiscussClick?: (item: ParsedItem) => void;
}

export function PoBItemCard({
  item,
  rawPoBText,
  slotOverride,
  compact = false,
  impact,
  onUpgradeClick,
  onFindMarketClick,
  onDiscussClick,
}: PoBItemCardProps) {
  const [copied, setCopied] = useState(false);

  const parsedFallback = !item && rawPoBText ? parsePoBSnippet(rawPoBText) : null;

  const rarity = item ? item.rarity : parsedFallback?.rarity || 'RARE';
  const name = item ? item.name : parsedFallback?.name || 'Предмет PoB';
  const baseType = item ? item.baseType : parsedFallback?.baseType || '';
  const slotLabel = slotOverride || (item ? translateSlot(item.slot) : '');
  const implicits = item ? [...item.enchantMods, ...item.implicits] : parsedFallback?.implicits || [];
  const fracturedMods = item ? item.fracturedMods : parsedFallback?.fracturedMods || [];
  const explicits = item ? item.explicits : parsedFallback?.explicits || [];
  const craftedMods = item ? item.craftedMods : parsedFallback?.craftedMods || [];
  const corrupted = item ? item.corrupted : parsedFallback?.corrupted || false;
  const copyPayload = item ? item.pobCopyText : rawPoBText?.trim() || '';

  const colors = getRarityColor(rarity);

  const handleCopy = async () => {
    if (!copyPayload) return;
    try {
      await navigator.clipboard.writeText(copyPayload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback textarea copy
      const el = document.createElement('textarea');
      el.value = copyPayload;
      document.body.appendChild(el);
      el.select();
      document.execCommand('copy');
      document.body.removeChild(el);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className={`border ${colors.accent} bg-[#11141B] rounded-lg overflow-hidden flex flex-col`}>
      {/* Header */}
      <div className={`px-4 py-3 ${colors.headerBg} border-b border-[#222834] flex items-start justify-between gap-3`}>
        <div className="min-w-0">
          {slotLabel && (
            <div className="text-[12px] text-[#9A9589] mb-0.5 flex items-center gap-2">
              <span>{slotLabel}</span>
              {item?.itemLevel ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">ilvl {item.itemLevel}</span>
                </>
              ) : null}
              {item?.sockets ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{item.sockets}</span>
                </>
              ) : null}
            </div>
          )}
          <div className={`font-semibold leading-snug truncate ${compact ? 'text-sm' : 'text-[15px]'} ${colors.title}`}>
            {name}
          </div>
          {baseType && baseType !== name && (
            <div className="text-xs text-[#B6B0A2] mt-0.5 truncate">{baseType}</div>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          title="Скопировать текст для Path of Building (Items -> Create Custom)"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#2C3444] bg-[#171C26] text-[#E6E2D8] hover:border-[#C89B54]/70 hover:text-[#F0D39A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Скопировано' : 'В PoB'}</span>
        </button>
      </div>

      {/* Estimated Build Impact Strip */}
      {impact &&
        impact.hasImpact &&
        (Math.abs(impact.dpsPercent) >= 0.05 || Math.abs(impact.ehpPercent) >= 0.05) && (
          <div
            className="px-4 py-1.5 bg-[#0D1017] border-b border-[#1E2430] flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] font-mono tabular-nums"
            title="Ориентировочный вклад предмета в DPS и EHP билда"
          >
            <span className="text-[#7D8596] font-sans text-[10px]">Вклад:</span>
            {Math.abs(impact.dpsPercent) >= 0.05 && (
              <span className={impact.dpsDelta >= 0 ? 'text-[#6EE7B7]' : 'text-[#F87171]'}>
                ≈ {formatSignedCompact(impact.dpsDelta)} DPS ({formatSignedPct(impact.dpsPercent)})
              </span>
            )}
            {Math.abs(impact.ehpPercent) >= 0.05 && (
              <span className={impact.ehpDelta >= 0 ? 'text-[#7DD3FC]' : 'text-[#F87171]'}>
                ≈ {formatSignedCompact(impact.ehpDelta)} EHP ({formatSignedPct(impact.ehpPercent)})
              </span>
            )}
          </div>
        )}

      {/* Modifiers body */}
      <div className={`px-4 ${compact ? 'py-2.5 text-xs' : 'py-3 text-[13px]'} space-y-2.5 flex-1`}>
        {implicits.length > 0 && (
          <div className="space-y-1 pb-2 border-b border-[#1E2430] text-[#9BB4E8]">
            {implicits.map((mod, idx) => (
              <div key={`imp-${idx}`} className="leading-snug">
                {mod}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-1">
          {fracturedMods.map((mod, idx) => (
            <div key={`frac-${idx}`} className="text-[#C8B273] leading-snug">
              {mod} <span className="text-[11px] text-[#8A7D56]">(fractured)</span>
            </div>
          ))}
          {explicits.map((mod, idx) => (
            <div key={`exp-${idx}`} className="text-[#A5B8E8] leading-snug">
              {mod}
            </div>
          ))}
          {craftedMods.map((mod, idx) => (
            <div key={`cr-${idx}`} className="text-[#B8D7FF] leading-snug">
              {mod} <span className="text-[11px] text-[#6D8CB3]">(crafted)</span>
            </div>
          ))}
          {fracturedMods.length === 0 && explicits.length === 0 && craftedMods.length === 0 && implicits.length === 0 && (
            <pre className="font-mono text-xs text-[#A3A9B6] whitespace-pre-wrap leading-relaxed">
              {copyPayload}
            </pre>
          )}
        </div>

        {(corrupted || (item && item.influences.length > 0)) && (
          <div className="pt-1.5 border-t border-[#1E2430] flex items-center gap-2 text-xs">
            {corrupted && <span className="text-[#E05252] font-medium">Corrupted</span>}
            {corrupted && item && item.influences.length > 0 && (
              <span className="text-[#565D6D]" aria-hidden="true">·</span>
            )}
            {item && item.influences.length > 0 && (
              <span className="text-[#9A9589]">{item.influences.join(' · ')}</span>
            )}
          </div>
        )}
      </div>

      {/* Action footer */}
      {(onUpgradeClick || onFindMarketClick || onDiscussClick) && item && (
        <div className="px-4 py-2.5 bg-[#0E1117] border-t border-[#1E2430] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            {onUpgradeClick && (
              <button
                type="button"
                onClick={() => onUpgradeClick(item.slot, item)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#D9AD66] hover:text-[#F2CE8E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Hammer className="w-3.5 h-3.5" />
                <span>Крафт</span>
              </button>
            )}
            {onFindMarketClick && (
              <button
                type="button"
                onClick={() => onFindMarketClick(item.slot, item)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7DD3FC] hover:text-[#BAE6FD] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Store className="w-3.5 h-3.5" />
                <span>На рынке</span>
              </button>
            )}
          </div>
          {onDiscussClick && (
            <button
              type="button"
              onClick={() => onDiscussClick(item)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9DA5B4] hover:text-[#E6E2D8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>В чат</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
