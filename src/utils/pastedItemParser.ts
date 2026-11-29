/**
 * Parses a Path of Exile 1 (in-game Ctrl+C / Ctrl+Alt+C, EN or RU) or Path of Building
 * copied item snippet pasted into the Craft tab's requirements box.
 * Pure TypeScript so it runs identically on both frontend and server.
 */

export interface PastedReferenceItem {
  sourceFormat: 'ingame' | 'pob';
  itemClass?: string;
  rarity: string;
  name: string;
  baseType: string;
  itemLevel?: number;
  quality?: number;
  influences: string[];
  implicits: string[];
  enchants: string[];
  fracturedMods: string[];
  explicits: string[];
  craftedMods: string[];
  synthesised: boolean;
  corrupted: boolean;
  detectedSlot?: string;
  extraNotes: string;
}

const INFLUENCE_MARKERS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /^shaper item$/i, label: 'Shaper' },
  { pattern: /^elder item$/i, label: 'Elder' },
  { pattern: /^crusader item$/i, label: 'Crusader' },
  { pattern: /^redeemer item$/i, label: 'Redeemer' },
  { pattern: /^hunter item$/i, label: 'Hunter' },
  { pattern: /^warlord item$/i, label: 'Warlord' },
  { pattern: /^searing exarch item$/i, label: 'Searing Exarch' },
  { pattern: /^eater of worlds item$/i, label: 'Eater of Worlds' },
  { pattern: /^предмет создателя$/i, label: 'Shaper' },
  { pattern: /^предмет древнего$/i, label: 'Elder' },
  { pattern: /^предмет крестоносца$/i, label: 'Crusader' },
  { pattern: /^предмет избавительницы$/i, label: 'Redeemer' },
  { pattern: /^предмет охотника$/i, label: 'Hunter' },
  { pattern: /^предмет вождя$/i, label: 'Warlord' },
];

const NON_MOD_METADATA_RE =
  /^(item class|класс предмета|rarity|редкость|quality|качество|armour|броня|evasion rating|уклонение|energy shield|энергетический щит|ward|оберег|chance to block|шанс блока|physical damage|физический урон|elemental damage|урон от стихий|chaos damage|урон хаосом|critical strike chance|шанс крит|attacks per second|атак в секунду|weapon range|дальность оружия|requirements|требования|level|уровень|str|сила|dex|ловк|int|инт|sockets|гнезда|гнёзда|item level|уровень предмета|levelreq|unique id|variant|selected variant|has alt variant|radius|limited to|craft|catalyst|note|price|stack size|lasts|consumes|currently has|charges|unidentified|неопознан|mirrored|отражено|split|разделено|duplicated|fractured item|расколотый предмет|synthesised item|синтезированный предмет|corrupted|осквернено|place into an allocated|right click to drink|поместите в|нажмите правой кнопкой)/i;

const SLOT_BY_ITEM_CLASS: Array<{ pattern: RegExp; slot: string }> = [
  { pattern: /\brings?\b|кольц/i, slot: 'Ring 1' },
  { pattern: /\bamulets?\b|амулет/i, slot: 'Amulet' },
  { pattern: /\bbelts?\b|пояс/i, slot: 'Belt' },
  { pattern: /\bhelmets?\b|шлем/i, slot: 'Helmet' },
  { pattern: /\bbody armours?\b|нательн|доспех/i, slot: 'Body Armour' },
  { pattern: /\bgloves?\b|перчат/i, slot: 'Gloves' },
  { pattern: /\bboots?\b|обув|сапог|ботин/i, slot: 'Boots' },
  { pattern: /\bshields?\b|\bquivers?\b|щит|колчан/i, slot: 'Weapon 2' },
  { pattern: /\bflasks?\b|флакон/i, slot: 'Flask 1' },
  { pattern: /\bjewels?\b|самоцвет/i, slot: 'Jewel' },
  {
    pattern:
      /\b(wands?|bows?|claws?|daggers?|rune daggers?|sceptres?|staves?|warstaves?|swords?|axes?|maces?|thrusting)\b|жезл|лук|когт|кинжал|скипетр|посох|меч|топор|булав/i,
    slot: 'Weapon 1',
  },
];

const SLOT_BY_BASE_NAME: Array<{ pattern: RegExp; slot: string }> = [
  { pattern: /\b(ring|кольцо)\b/i, slot: 'Ring 1' },
  { pattern: /\b(amulet|talisman|амулет|талисман)\b/i, slot: 'Amulet' },
  { pattern: /\b(belt|sash|stygian vise|пояс|кушак|тиски)\b/i, slot: 'Belt' },
  {
    pattern:
      /\b(helmet|helm|crown|circlet|mask|burgonet|bascinet|cage|hood|pelt|tricorne|hat|sallet|coif|cap|шлем|корона|венец|маска|капюшон)\b/i,
    slot: 'Helmet',
  },
  {
    pattern:
      /\b(gloves|gauntlets|mitts|bracers|wraps|перчатки|рукавицы|наручи)\b/i,
    slot: 'Gloves',
  },
  {
    pattern: /\b(boots|greaves|slippers|shoes|sabaton|ботинки|сапоги|поножи)\b/i,
    slot: 'Boots',
  },
  {
    pattern: /\b(shield|buckler|aegis|kite|spiked bundle|quiver|щит|колчан)\b/i,
    slot: 'Weapon 2',
  },
  { pattern: /\b(flask|флакон)\b/i, slot: 'Flask 1' },
  { pattern: /\b(jewel|самоцвет)\b/i, slot: 'Jewel' },
  {
    pattern:
      /\b(regalia|armour|garb|robe|vestments?|plate|brigandine|doublet|jacket|coat|silks|raiment|vest|tunic|jerkin|lamellar|hauberk|chainmail|ringmail|wyrmscale|dragonscale|mantle|shroud|броня|доспех|одеяние|латы|кольчуга)\b/i,
    slot: 'Body Armour',
  },
  {
    pattern:
      /\b(wand|bow|claw|dagger|kris|skean|sceptre|staff|quarterstaff|sword|foil|rapier|axe|cleaver|mace|maul|hammer|жезл|лук|коготь|кинжал|скипетр|посох|меч|топор|булава|молот)\b/i,
    slot: 'Weapon 1',
  },
];

function detectSlotFromItem(itemClass?: string, baseType?: string, name?: string): string | undefined {
  if (itemClass) {
    for (const rule of SLOT_BY_ITEM_CLASS) {
      if (rule.pattern.test(itemClass)) return rule.slot;
    }
  }
  const combined = `${baseType || ''} ${name || ''}`.trim();
  if (combined) {
    for (const rule of SLOT_BY_BASE_NAME) {
      if (rule.pattern.test(combined)) return rule.slot;
    }
  }
  return undefined;
}

function cleanPoBTagPrefix(line: string): {
  text: string;
  isCrafted: boolean;
  isFractured: boolean;
  isEnchant: boolean;
  isImplicit: boolean;
} {
  let working = line.trim();
  let isCrafted = false;
  let isFractured = false;
  let isEnchant = false;
  let isImplicit = false;

  // Strip PoB tags like {crafted}, {fractured}, {tags:...}, {range:0.5}, {variant:1}
  while (working.startsWith('{')) {
    const closeIdx = working.indexOf('}');
    if (closeIdx === -1) break;
    const tag = working.slice(1, closeIdx).toLowerCase();
    if (tag === 'crafted') isCrafted = true;
    else if (tag === 'fractured') isFractured = true;
    else if (tag === 'enchant' || tag === 'scourge') isEnchant = true;
    else if (tag === 'implicit') isImplicit = true;
    working = working.slice(closeIdx + 1).trim();
  }

  // Strip in-game suffix tags (EN & RU)
  if (/\((crafted|ремесленный)\)$/i.test(working)) {
    isCrafted = true;
    working = working.replace(/\s*\((crafted|ремесленный)\)$/i, '').trim();
  }
  if (/\((fractured|расколотый)\)$/i.test(working)) {
    isFractured = true;
    working = working.replace(/\s*\((fractured|расколотый)\)$/i, '').trim();
  }
  if (/\((implicit|собственное)\)$/i.test(working)) {
    isImplicit = true;
    working = working.replace(/\s*\((implicit|собственное)\)$/i, '').trim();
  }
  if (/\((enchant|зачарование)\)$/i.test(working)) {
    isEnchant = true;
    working = working.replace(/\s*\((enchant|зачарование)\)$/i, '').trim();
  }
  if (/\(scourge\)$/i.test(working)) {
    isEnchant = true;
    working = working.replace(/\s*\(scourge\)$/i, '').trim();
  }

  // Clean Ctrl+Alt+C range annotations like "(31-35)" inside numbers if present: "+34(31-35)%" -> "+34%"
  working = working.replace(/(\d+(?:\.\d+)?)\(\d+(?:\.\d+)?-\d+(?:\.\d+)?\)/g, '$1');

  return { text: working, isCrafted, isFractured, isEnchant, isImplicit };
}

function isAdvancedModHeader(line: string): boolean {
  // Ctrl+Alt+C advanced mod lines look like: { Prefix Modifier "Vigorous" (Tier: 1) — Life }
  return /^\{.*(modifier|implicit|crafted|fractured|enchant|master|веил|суффикс|префикс).*\}$/i.test(
    line.trim()
  );
}

function looksLikeModLine(line: string): boolean {
  if (!line || line.length < 4) return false;
  if (NON_MOD_METADATA_RE.test(line)) return false;
  if (line.startsWith('---') || line.startsWith('—')) return false;
  if (/^\(.*\)$/.test(line)) return false;
  if (isAdvancedModHeader(line)) return false;
  // Flavor text on uniques usually has no digits and looks like prose, but some mods like
  // "Cannot be Frozen" or "Trigger a Socketed Spell..." have no digits too.
  return true;
}

export function parsePastedReferenceItem(rawInput: string): PastedReferenceItem | null {
  const normalized = rawInput.replace(/\r\n/g, '\n').trim();
  if (!normalized) return null;

  const allLines = normalized.split('\n');
  const startIdx = allLines.findIndex((l) =>
    /^(item class:|класс предмета:|rarity:|редкость:)/i.test(l.trim())
  );
  if (startIdx === -1) return null;

  const preNotes = allLines
    .slice(0, startIdx)
    .map((l) => l.trim())
    .filter(Boolean);

  const itemLines = allLines.slice(startIdx);
  const hasDashes = itemLines.some((l) => /^-{4,}$/.test(l.trim()));
  const hasPoBImplicitsLine = itemLines.some((l) => /^implicits:\s*\d+/i.test(l.trim()));

  // Must look clearly like an actual copied item (either dashes or Rarity + >= 3 lines)
  if (!hasDashes && !hasPoBImplicitsLine && itemLines.filter((l) => l.trim()).length < 4) {
    return null;
  }

  const sourceFormat: 'ingame' | 'pob' = hasDashes && !hasPoBImplicitsLine ? 'ingame' : 'pob';

  let itemClass: string | undefined;
  let rarity = 'RARE';
  let name = '';
  let baseType = '';
  let itemLevel: number | undefined;
  let quality: number | undefined;
  const influences: string[] = [];
  const implicits: string[] = [];
  const enchants: string[] = [];
  const fracturedMods: string[] = [];
  const explicits: string[] = [];
  const craftedMods: string[] = [];
  let synthesised = false;
  let corrupted = false;
  const postNotes: string[] = [];

  if (sourceFormat === 'ingame') {
    // Split into blocks separated by `--------`
    const blocks: string[][] = [];
    let current: string[] = [];
    for (const rawLine of itemLines) {
      const trimmed = rawLine.trim();
      if (/^-{4,}$/.test(trimmed)) {
        if (current.length > 0) blocks.push(current);
        current = [];
      } else if (trimmed) {
        current.push(trimmed);
      }
    }
    if (current.length > 0) blocks.push(current);

    // Block 0: Item Class, Rarity, Name, BaseType
    const headerBlock = blocks[0] || [];
    const headerTitleLines: string[] = [];
    for (const line of headerBlock) {
      if (/^(item class|класс предмета):/i.test(line)) {
        itemClass = line.split(':').slice(1).join(':').trim();
      } else if (/^(rarity|редкость):/i.test(line)) {
        rarity = line.split(':').slice(1).join(':').trim().toUpperCase();
      } else {
        headerTitleLines.push(line);
      }
    }
    if (headerTitleLines.length >= 2) {
      name = headerTitleLines[0];
      baseType = headerTitleLines[1];
    } else if (headerTitleLines.length === 1) {
      name = headerTitleLines[0];
      baseType = headerTitleLines[0];
    }

    // Remaining blocks
    for (let bIdx = 1; bIdx < blocks.length; bIdx++) {
      const block = blocks[bIdx];
      let blockIsMetadata = false;

      for (const line of block) {
        const ilvlMatch = line.match(/^(?:item level|уровень предмета):\s*(\d+)/i);
        if (ilvlMatch) {
          itemLevel = Number(ilvlMatch[1]);
          blockIsMetadata = true;
          continue;
        }
        const qualMatch = line.match(/^(?:quality|качество):\s*\+?(\d+)%/i);
        if (qualMatch) {
          quality = Number(qualMatch[1]);
          blockIsMetadata = true;
          continue;
        }
        if (/^(corrupted|осквернено)$/i.test(line)) {
          corrupted = true;
          blockIsMetadata = true;
          continue;
        }
        if (/^(synthesised item|синтезированный предмет)$/i.test(line)) {
          synthesised = true;
          blockIsMetadata = true;
          continue;
        }
        const inf = INFLUENCE_MARKERS.find((m) => m.pattern.test(line));
        if (inf) {
          if (!influences.includes(inf.label)) influences.push(inf.label);
          blockIsMetadata = true;
          continue;
        }
      }

      if (blockIsMetadata) continue;

      // Check if whole block is stats header (Armour / Requirements / Sockets / Note)
      if (block.every((l) => NON_MOD_METADATA_RE.test(l) || /^(str|dex|int|level):/i.test(l))) {
        continue;
      }

      // Check if user appended personal Russian/freeform note after the last separator
      const isLastBlock = bIdx === blocks.length - 1;
      const hasAnyTagOrNumber = block.some(
        (l) => /\d|\((implicit|crafted|fractured|enchant|собственное|ремесленный|расколотый)\)/i.test(l)
      );
      if (isLastBlock && !hasAnyTagOrNumber && block.some((l) => /[а-яё]/i.test(l)) && !itemClass?.match(/[а-яё]/i)) {
        postNotes.push(...block);
        continue;
      }

      // Classify each mod line inside the block
      for (const rawLine of block) {
        if (isAdvancedModHeader(rawLine)) continue;
        if (NON_MOD_METADATA_RE.test(rawLine)) continue;
        const cleaned = cleanPoBTagPrefix(rawLine);
        if (!looksLikeModLine(cleaned.text)) continue;

        if (cleaned.isEnchant) {
          enchants.push(cleaned.text);
        } else if (cleaned.isImplicit) {
          implicits.push(cleaned.text);
        } else if (cleaned.isFractured) {
          fracturedMods.push(cleaned.text);
        } else if (cleaned.isCrafted) {
          craftedMods.push(cleaned.text);
        } else {
          explicits.push(cleaned.text);
        }
      }
    }
  } else {
    // Path of Building format
    const lines = itemLines.map((l) => l.trim()).filter(Boolean);
    const headerLines: string[] = [];
    let implicitsExpected = 0;
    let modStart = -1;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^item class:/i.test(line)) {
        itemClass = line.replace(/^item class:/i, '').trim();
        continue;
      }
      if (/^rarity:/i.test(line)) {
        rarity = line.replace(/^rarity:/i, '').trim().toUpperCase();
        continue;
      }
      const ilvlMatch = line.match(/^item level:\s*(\d+)/i);
      if (ilvlMatch) {
        itemLevel = Number(ilvlMatch[1]);
        continue;
      }
      const qualMatch = line.match(/^quality:\s*\+?(\d+)/i);
      if (qualMatch) {
        quality = Number(qualMatch[1]);
        continue;
      }
      const impMatch = line.match(/^implicits:\s*(\d+)/i);
      if (impMatch) {
        implicitsExpected = Number(impMatch[1]);
        modStart = i + 1;
        break;
      }
      const inf = INFLUENCE_MARKERS.find((m) => m.pattern.test(line));
      if (inf) {
        if (!influences.includes(inf.label)) influences.push(inf.label);
        continue;
      }
      if (/^synthesised item$/i.test(line)) {
        synthesised = true;
        continue;
      }
      if (/^corrupted$/i.test(line)) {
        corrupted = true;
        continue;
      }
      if (
        !NON_MOD_METADATA_RE.test(line) &&
        !line.includes(':') &&
        headerLines.length < 2
      ) {
        headerLines.push(line);
      }
    }

    if (headerLines.length >= 2) {
      name = headerLines[0];
      baseType = headerLines[1];
    } else if (headerLines.length === 1) {
      name = headerLines[0];
      baseType = headerLines[0];
    }

    if (modStart === -1) {
      // Fallback: find first line after header lines
      modStart = lines.findIndex((l) => l === (baseType || name)) + 1;
    }

    let implicitsRead = 0;
    for (let i = Math.max(0, modStart); i < lines.length; i++) {
      const line = lines[i];
      if (/^corrupted$/i.test(line)) {
        corrupted = true;
        continue;
      }
      if (/^synthesised item$/i.test(line)) {
        synthesised = true;
        continue;
      }
      const inf = INFLUENCE_MARKERS.find((m) => m.pattern.test(line));
      if (inf) {
        if (!influences.includes(inf.label)) influences.push(inf.label);
        continue;
      }
      if (NON_MOD_METADATA_RE.test(line) || isAdvancedModHeader(line)) continue;

      const cleaned = cleanPoBTagPrefix(line);
      if (!looksLikeModLine(cleaned.text)) continue;

      if (implicitsRead < implicitsExpected) {
        if (cleaned.isEnchant) enchants.push(cleaned.text);
        else implicits.push(cleaned.text);
        implicitsRead++;
        continue;
      }

      if (cleaned.isEnchant) enchants.push(cleaned.text);
      else if (cleaned.isImplicit) implicits.push(cleaned.text);
      else if (cleaned.isFractured) fracturedMods.push(cleaned.text);
      else if (cleaned.isCrafted) craftedMods.push(cleaned.text);
      else explicits.push(cleaned.text);
    }
  }

  const totalMods =
    implicits.length + enchants.length + fracturedMods.length + explicits.length + craftedMods.length;
  if (!baseType && totalMods === 0) return null;

  const detectedSlot = detectSlotFromItem(itemClass, baseType, name);

  return {
    sourceFormat,
    itemClass,
    rarity,
    name: name || baseType || 'Предмет-образец',
    baseType: baseType || name,
    itemLevel,
    quality,
    influences,
    implicits,
    enchants,
    fracturedMods,
    explicits,
    craftedMods,
    synthesised,
    corrupted,
    detectedSlot,
    extraNotes: [...preNotes, ...postNotes].join('\n').trim(),
  };
}

export function formatPastedReferenceForPrompt(item: PastedReferenceItem): string {
  const lines: string[] = [
    '=== ЦЕЛЕВОЙ ПРЕДМЕТ-ОБРАЗЕЦ ОТ ИГРОКА (СКОПИРОВАН ИЗ ИГРЫ / POB) ===',
    `Название: ${item.name}`,
    `База: ${item.baseType}${item.itemClass ? ` (${item.itemClass})` : ''}`,
    `Редкость: ${item.rarity}${item.itemLevel ? ` | Item Level: ${item.itemLevel}` : ''}${item.quality ? ` | Quality: +${item.quality}%` : ''}`,
  ];
  if (item.influences.length > 0) {
    lines.push(`Influence: ${item.influences.join(', ')}`);
  }
  if (item.synthesised) {
    lines.push('Тип базы: Synthesised Item');
  }
  if (item.enchants.length > 0) {
    lines.push(`Enchants: ${item.enchants.join(' | ')}`);
  }
  if (item.implicits.length > 0) {
    lines.push('Implicits:');
    item.implicits.forEach((m) => lines.push(`  - ${m}`));
  }
  if (item.fracturedMods.length > 0) {
    lines.push('Fractured-моды (ключевая точка крафта):');
    item.fracturedMods.forEach((m) => lines.push(`  - [FRACTURED] ${m}`));
  }
  if (item.explicits.length > 0) {
    lines.push('Целевые Explicit-моды (НУЖНЫЕ ИГРОКУ СТАТЫ):');
    item.explicits.forEach((m) => lines.push(`  - ${m}`));
  }
  if (item.craftedMods.length > 0) {
    lines.push('Крафтовый мод со станка (Bench Craft):');
    item.craftedMods.forEach((m) => lines.push(`  - [CRAFTED] ${m}`));
  }
  if (item.extraNotes) {
    lines.push(`Дополнительный комментарий игрока: ${item.extraNotes}`);
  }
  return lines.join('\n');
}
