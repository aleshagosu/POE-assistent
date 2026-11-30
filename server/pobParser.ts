import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { XMLParser } from 'fast-xml-parser';
import type {
  BuildDiagnostic,
  BuildStats,
  ConfigInput,
  GemInfo,
  ItemRarity,
  ParsedBuild,
  ParsedItem,
  SkillGroup,
} from '../src/types/pob.ts';
import { getRePoEContextForBuild } from './gameDataService.ts';

const MAX_DECOMPRESSED_BYTES = 5 * 1024 * 1024; // 5 MB safety limit against zip bombs

const EQUIPMENT_SLOTS = [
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
];

const FLASK_SLOTS = ['Flask 1', 'Flask 2', 'Flask 3', 'Flask 4', 'Flask 5'];

const CONFIG_LABELS: Record<string, string> = {
  enemyIsBoss: 'Тип босса',
  usePowerCharges: 'Заряды энергии (Power Charges)',
  useFrenzyCharges: 'Заряды ярости (Frenzy Charges)',
  useEnduranceCharges: 'Заряды выносливости (Endurance Charges)',
  conditionOnslaught: 'Боевой раж (Onslaught)',
  conditionEnemyShocked: 'Враг в шоке (Shock)',
  conditionEnemyChilled: 'Враг охлаждён (Chill)',
  conditionEnemyIgnited: 'Враг подожжён (Ignite)',
  conditionEnemyIntimidated: 'Враг запуган (Intimidate)',
  conditionEnemyCoveredInAsh: 'Враг покрыт пеплом (Covered in Ash)',
  conditionEnemyMaimed: 'Враг искалечен (Maim)',
  conditionLeeching: 'Похищение активно (Leeching)',
  conditionOnFullLife: 'На полном здоровье',
  conditionOnConsecratedGround: 'На освящённой земле',
  conditionUsingFlask: 'Фласки активны',
  enemyShockEffect: 'Эффект шока (%)',
  multiplierWitheredStackCount: 'Стаки Увядания (Wither)',
  enemyFireResist: 'Сопротивление огню врага',
  enemyColdResist: 'Сопротивление холоду врага',
  enemyLightningResist: 'Сопротивление молнии врага',
  enemyChaosResist: 'Сопротивление хаосу врага',
  projectileDistance: 'Дистанция снаряда',
  buffElusive: 'Неуловимость (Elusive)',
  buffTailwind: 'Попутный ветер (Tailwind)',
  buffPhasing: 'Призрачная форма (Phasing)',
  buffUnholyMight: 'Нечестивая мощь (Unholy Might)',
  conditionStationary: 'Персонаж стоит на месте',
  conditionMoving: 'Персонаж в движении',
};

function ensureArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function toNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function decodePoBCode(rawCode: string): string {
  const cleaned = rawCode.trim().replace(/\s+/g, '');
  if (!cleaned) {
    throw new Error('Код Path of Building пуст.');
  }

  // If the user pasted raw XML directly into the code field, accept it.
  if (cleaned.startsWith('<?xml') || cleaned.startsWith('<PathOfBuilding')) {
    return rawCode.trim();
  }

  let base64 = cleaned.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) {
    base64 += '=';
  }

  const compressed = Buffer.from(base64, 'base64');
  if (compressed.length < 8) {
    throw new Error('Некорректный код Path of Building: слишком короткая строка.');
  }

  let xmlBuffer: Buffer;
  try {
    xmlBuffer = zlib.inflateSync(compressed, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
  } catch {
    try {
      xmlBuffer = zlib.inflateRawSync(compressed, { maxOutputLength: MAX_DECOMPRESSED_BYTES });
    } catch {
      throw new Error(
        'Не удалось распаковать код Path of Building. Убедитесь, что скопировали полную строку из Import/Export Build → Generate → Copy.'
      );
    }
  }

  const xml = xmlBuffer.toString('utf8').trim();
  if (!xml.includes('<PathOfBuilding')) {
    throw new Error('Распакованные данные не содержат структуру Path of Building (<PathOfBuilding>).');
  }

  return xml;
}

export function encodePoBCode(xmlString: string): string {
  const deflated = zlib.deflateSync(Buffer.from(xmlString, 'utf8'), { level: 9 });
  return deflated.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}

function cleanModAnnotations(line: string): {
  text: string;
  isCrafted: boolean;
  isFractured: boolean;
  isEnchant: boolean;
} {
  const isCrafted = line.includes('{crafted}');
  const isFractured = line.includes('{fractured}');
  const isEnchant = line.includes('{enchant}') || line.includes('Allocates ');

  const cleaned = line
    .replace(/\{[^}]*\}/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { text: cleaned, isCrafted, isFractured, isEnchant };
}

function parseRawItem(id: string, slot: string, rawTextInput: string): ParsedItem {
  const rawLines = rawTextInput
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let rarity: ItemRarity = 'RARE';
  const headerLines: string[] = [];
  const meta: Record<string, string> = {};
  const influences: string[] = [];
  let implicitsCount = 0;
  let corrupted = false;
  let synthesised = false;
  let modStartIndex = 0;

  const knownMetaPrefixes = [
    'Unique ID:',
    'Item Level:',
    'Quality:',
    'Sockets:',
    'LevelReq:',
    'Implicits:',
    'Radius:',
    'Limited to:',
    'Crafted:',
    'Prefix:',
    'Suffix:',
    'Variant:',
    'Selected Variant:',
    'Has Alt Variant:',
    'Selected Alt Variant:',
    'Catalyst:',
    'CatalystQuality:',
    'Armour:',
    'ArmourBasePercentile:',
    'Evasion:',
    'EvasionBasePercentile:',
    'Energy Shield:',
    'EnergyShieldBasePercentile:',
    'Ward:',
    'WardBasePercentile:',
    'Physical Damage:',
    'Elemental Damage:',
    'Critical Strike Chance:',
    'Attacks per Second:',
    'Weapon Range:',
    'Chance to Block:',
    'League:',
    'Source:',
    'Cluster Jewel',
  ];

  const influenceNames = [
    'Shaper Item',
    'Elder Item',
    'Crusader Item',
    'Redeemer Item',
    'Hunter Item',
    'Warlord Item',
    'Searing Exarch Item',
    'Eater of Worlds Item',
  ];

  let foundImplicitsLine = false;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];

    if (line.startsWith('Rarity:')) {
      const r = line.replace('Rarity:', '').trim().toUpperCase();
      if (r === 'UNIQUE' || r === 'RARE' || r === 'MAGIC' || r === 'NORMAL' || r === 'RELIC') {
        rarity = r;
      }
      continue;
    }

    if (influenceNames.includes(line)) {
      influences.push(line.replace(' Item', ''));
      continue;
    }

    if (line === 'Corrupted') {
      corrupted = true;
      continue;
    }

    if (line === 'Synthesised Item') {
      synthesised = true;
      continue;
    }

    const matchedPrefix = knownMetaPrefixes.find((p) => line.startsWith(p));
    if (matchedPrefix) {
      const colonIdx = line.indexOf(':');
      if (colonIdx !== -1) {
        const key = line.slice(0, colonIdx).trim();
        const val = line.slice(colonIdx + 1).trim();
        meta[key] = val;
        if (key === 'Implicits') {
          implicitsCount = Math.max(0, parseInt(val, 10) || 0);
          foundImplicitsLine = true;
          modStartIndex = i + 1;
          break;
        }
      }
      continue;
    }

    if (!foundImplicitsLine && headerLines.length < 2) {
      headerLines.push(line);
    } else if (!foundImplicitsLine) {
      modStartIndex = i;
      break;
    }
  }

  const name = headerLines[0] || 'Неизвестный предмет';
  const baseType =
    rarity === 'MAGIC' || rarity === 'NORMAL'
      ? headerLines[0] || ''
      : headerLines[1] || headerLines[0] || '';

  const implicits: string[] = [];
  const explicits: string[] = [];
  const craftedMods: string[] = [];
  const fracturedMods: string[] = [];
  const enchantMods: string[] = [];

  if (modStartIndex > 0 || foundImplicitsLine) {
    let implicitRemaining = implicitsCount;
    for (let i = modStartIndex; i < rawLines.length; i++) {
      const line = rawLines[i];
      if (line === 'Corrupted') {
        corrupted = true;
        continue;
      }
      if (line === 'Synthesised Item') {
        synthesised = true;
        continue;
      }
      if (line === 'Mirrored' || line.startsWith('Note:') || line.startsWith('{variant:')) {
        if (line.startsWith('{variant:')) {
          const parsed = cleanModAnnotations(line);
          if (parsed.text) {
            if (implicitRemaining > 0) {
              implicits.push(parsed.text);
              implicitRemaining--;
            } else {
              explicits.push(parsed.text);
            }
          }
        }
        continue;
      }

      const { text, isCrafted, isFractured, isEnchant } = cleanModAnnotations(line);
      if (!text) continue;

      if (implicitRemaining > 0) {
        if (isEnchant) {
          enchantMods.push(text);
        } else {
          implicits.push(text);
        }
        implicitRemaining--;
      } else if (isEnchant) {
        enchantMods.push(text);
      } else if (isCrafted) {
        craftedMods.push(text);
      } else if (isFractured) {
        fracturedMods.push(text);
      } else {
        explicits.push(text);
      }
    }
  }

  // Construct clean PoB-compatible clipboard text for Create Custom
  const copyLines: string[] = [`Rarity: ${rarity}`, name];
  if (baseType && baseType !== name) {
    copyLines.push(baseType);
  }
  if (meta['Quality']) copyLines.push(`Quality: ${meta['Quality']}`);
  if (meta['Sockets']) copyLines.push(`Sockets: ${meta['Sockets']}`);
  if (meta['Item Level']) copyLines.push(`Item Level: ${meta['Item Level']}`);
  if (implicits.length + enchantMods.length > 0) {
    copyLines.push(`Implicits: ${implicits.length + enchantMods.length}`);
    for (const enc of enchantMods) copyLines.push(`{crafted}${enc}`);
    for (const imp of implicits) copyLines.push(imp);
  } else {
    copyLines.push('Implicits: 0');
  }
  for (const frac of fracturedMods) copyLines.push(`{fractured}${frac}`);
  for (const exp of explicits) copyLines.push(exp);
  for (const cr of craftedMods) copyLines.push(`{crafted}${cr}`);
  if (corrupted) copyLines.push('Corrupted');

  return {
    id,
    slot,
    rarity,
    name,
    baseType,
    itemLevel: meta['Item Level'] ? parseInt(meta['Item Level'], 10) : undefined,
    quality: meta['Quality'] ? parseInt(meta['Quality'], 10) : undefined,
    sockets: meta['Sockets'],
    implicits,
    explicits,
    craftedMods,
    fracturedMods,
    enchantMods,
    corrupted,
    synthesised,
    influences,
    rawText: rawTextInput.trim(),
    pobCopyText: copyLines.join('\n'),
  };
}

export function generateDiagnostics(
  stats: BuildStats,
  equipment: ParsedItem[],
  flasks: ParsedItem[],
  skills: SkillGroup[],
  level: number,
  isChaosInoculation: boolean
): BuildDiagnostic[] {
  const diagnostics: BuildDiagnostic[] = [];

  // 1. Elemental Resistances check (PoE 1 baseline 75%)
  const uncappedEle: string[] = [];
  if (stats.fireRes < 75) uncappedEle.push(`Огонь ${stats.fireRes}%`);
  if (stats.coldRes < 75) uncappedEle.push(`Холод ${stats.coldRes}%`);
  if (stats.lightningRes < 75) uncappedEle.push(`Молния ${stats.lightningRes}%`);

  if (uncappedEle.length > 0) {
    diagnostics.push({
      id: 'uncapped-ele-res',
      severity: 'critical',
      category: 'Защита',
      title: 'Недобраны стихийные сопротивления (кап 75%)',
      detail: `В PoE 1 эндгейм-урон рассчитывается от 75% сопротивления. Сейчас проседают: ${uncappedEle.join(', ')}.`,
      metric: `${stats.fireRes}% / ${stats.coldRes}% / ${stats.lightningRes}%`,
    });
  }

  // 2. Chaos Resistance check (skip completely for Chaos Inoculation builds!)
  if (!isChaosInoculation) {
    if (stats.chaosRes < 0) {
      diagnostics.push({
        id: 'negative-chaos-res',
        severity: level >= 85 ? 'critical' : 'warning',
        category: 'Защита',
        title: 'Отрицательное сопротивление хаосу',
        detail:
          'На красных картах (T14–T16) и в лиг-механиках урон хаосом быстро пробивает билд. Желательно вывести хотя бы в 0%+ (оптимально 40–75%).',
        metric: `${stats.chaosRes}%`,
      });
    } else if (stats.chaosRes < 35 && level >= 90) {
      diagnostics.push({
        id: 'low-chaos-res',
        severity: 'warning',
        category: 'Защита',
        title: 'Низкое сопротивление хаосу для T16/T17',
        detail: 'Рекомендуется добрать ещё 20–40% Chaos Resistance на кольцах, поясе, ботинках или фласке (Amethyst Flask).',
        metric: `${stats.chaosRes}%`,
      });
    }
  }

  // 3. Life + ES pool check (tailored for CI vs Life/Hybrid)
  if (isChaosInoculation) {
    if (level >= 85 && stats.energyShield > 0 && stats.energyShield < 5500) {
      diagnostics.push({
        id: 'low-ci-es-pool',
        severity: 'warning',
        category: 'Защита',
        title: 'Невысокий запас Энергощита для CI-билда',
        detail: `У билда с Chaos Inoculation сейчас ${Math.round(stats.energyShield).toLocaleString('ru-RU')} ES. Для уверенного эндгейма желательно иметь от 6 500–8 000+ Energy Shield.`,
        metric: `${Math.round(stats.energyShield)} ES`,
      });
    }
  } else {
    const totalPool = stats.life + stats.energyShield;
    if (level >= 85 && totalPool > 0 && totalPool < 3800) {
      diagnostics.push({
        id: 'low-hp-pool',
        severity: 'critical',
        category: 'Защита',
        title: 'Слишком маленький запас здоровья / энергощита',
        detail: `Сумма Life + ES составляет ${Math.round(totalPool).toLocaleString('ru-RU')}. Для комфортных T16 карт желательно иметь от 4 200+ Life (или 6 500+ для ES-билдов).`,
        metric: `${Math.round(stats.life)} HP / ${Math.round(stats.energyShield)} ES`,
      });
    } else if (level >= 90 && totalPool >= 3800 && totalPool < 4500 && stats.physMaxHit < 14000) {
      diagnostics.push({
        id: 'medium-hp-pool',
        severity: 'warning',
        category: 'Защита',
        title: 'Умеренный запас здоровья при невысоком Phys Max Hit',
        detail: 'Билд может получать ваншоты от редких мобов и боссов. Стоит добрать плоский +Life на вещах или % Phys Taken as Elemental.',
        metric: `${Math.round(totalPool)} пул`,
      });
    }
  }

  // 4. Spell Suppression partial cap
  if (stats.spellSuppression > 10 && stats.spellSuppression < 100) {
    diagnostics.push({
      id: 'uncapped-suppression',
      severity: 'warning',
      category: 'Защита',
      title: 'Spell Suppression не доведён до 100%',
      detail: `Сейчас ${Math.round(stats.spellSuppression)}%. Незакапанное подавление чар оставляет шанс пропустить полный урон заклинания. Лучше добрать оставшиеся ${Math.round(100 - stats.spellSuppression)}% (перчатки, шлем, ботинки, джевелы или мастери "Lucky").`,
      metric: `${Math.round(stats.spellSuppression)}% / 100%`,
    });
  }

  // 5. Phys Max Hit check
  if (level >= 88 && stats.physMaxHit > 0 && stats.physMaxHit < 10000) {
    diagnostics.push({
      id: 'low-phys-max-hit',
      severity: 'warning',
      category: 'Защита',
      title: 'Уязвимость к крупным физическим ударам',
      detail: `Physical Max Hit всего ${Math.round(stats.physMaxHit).toLocaleString('ru-RU')}. Помогут: Endurance Charges, перенос физ. урона в стихию (Phys taken as Fire/Lightning на шлеме/броне), Determination или Granite Flask.`,
      metric: `${Math.round(stats.physMaxHit).toLocaleString('ru-RU')} Phys Max`,
    });
  }

  // 6. Hit Chance check for Attack builds
  if (stats.hitChance > 0 && stats.hitChance < 99 && stats.combinedDps > 0) {
    diagnostics.push({
      id: 'low-accuracy',
      severity: 'warning',
      category: 'Урон',
      title: 'Шанс попадания (Accuracy) ниже 100%',
      detail: `Текущий Hit Chance — ${stats.hitChance.toFixed(1)}%. Каждый процент промаха напрямую режет урон и шанс крита. Добавьте Precision, мод Accuracy на перчатках/шлеме/кольце или нод на точность.`,
      metric: `${stats.hitChance.toFixed(1)}%`,
    });
  }

  // 7. Main skill 6-link check
  const mainGroup = skills.find((g) => g.isMain) || skills[0];
  if (mainGroup) {
    const enabledGems = mainGroup.gems.filter((g) => g.enabled);
    if (level >= 75 && enabledGems.length < 6) {
      diagnostics.push({
        id: 'missing-6link',
        severity: 'warning',
        category: 'Камни',
        title: `Основное умение в ${enabledGems.length}-линке вместо 6-линка`,
        detail: `Связка "${mainGroup.label || mainGroup.gems[0]?.name || 'Основная'}" использует ${enabledGems.length} активных камней. Переход на 6-линк обычно даёт +25–40% More урона.`,
        metric: `${enabledGems.length}L`,
      });
    }
  }

  // 8. Amulet Anoint check
  const amulet = equipment.find((item) => item.slot === 'Amulet');
  if (amulet && level >= 70) {
    const hasAnoint =
      amulet.enchantMods.some((m) => m.toLowerCase().includes('allocates')) ||
      amulet.implicits.some((m) => m.toLowerCase().includes('allocates')) ||
      amulet.rawText.toLowerCase().includes('allocates ');
    if (!hasAnoint) {
      diagnostics.push({
        id: 'missing-anoint',
        severity: 'info',
        category: 'Экипировка',
        title: 'На амулете не найдена намазка (Anoint)',
        detail: `На "${amulet.name}" отсутствует свойство "Allocates ...". Намазка маслами у Кассии даёт бесплатный значимый пассивный навык дерева.`,
        metric: 'Нет Anoint',
      });
    }
  }

  // 9. Flasks check
  if (flasks.length < 5) {
    diagnostics.push({
      id: 'missing-flasks',
      severity: 'info',
      category: 'Экипировка',
      title: `Заполнено только ${flasks.length} из 5 слотов фласок`,
      detail: 'Фласки в PoE 1 дают огромный прирост защиты и урона (Granite, Jade, Quicksilver, Diamond, Amethyst и др.).',
      metric: `${flasks.length} / 5`,
    });
  }

  return diagnostics;
}

export function parsePoBXml(xmlString: string, source = 'Импорт PoB'): ParsedBuild {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    textNodeName: '#text',
    processEntities: false,
    parseTagValue: false,
    trimValues: true,
  });

  const doc = parser.parse(xmlString);
  const pob = doc?.PathOfBuilding;
  if (!pob) {
    throw new Error('Не найден корневой элемент <PathOfBuilding> в XML-файле.');
  }

  const buildNode = pob.Build || {};
  const level = toNumber(buildNode['@_level'], 1);
  const className = String(buildNode['@_className'] || 'Unknown');
  const ascendancy = String(buildNode['@_ascendClassName'] || className);
  const mainSocketGroup = toNumber(buildNode['@_mainSocketGroup'], 1);
  const bandit = String(buildNode['@_bandit'] || 'None');
  const pantheonMajor = String(buildNode['@_pantheonMajorGod'] || 'Не выбран').replace(/^The/, 'The ');
  const pantheonMinor = String(buildNode['@_pantheonMinorGod'] || 'Не выбран');

  // Parse PlayerStat map (also capture raw strings for inf/Infinity detection)
  const statMap = new Map<string, number>();
  const rawStatMap = new Map<string, string>();
  for (const st of ensureArray(buildNode.PlayerStat)) {
    if (st && st['@_stat']) {
      const key = String(st['@_stat']);
      const rawVal = String(st['@_value'] ?? '');
      rawStatMap.set(key, rawVal);
      statMap.set(key, toNumber(rawVal, 0));
    }
  }
  // Also check MinionStat if minion build has zero player DPS
  const minionStatMap = new Map<string, number>();
  for (const st of ensureArray(buildNode.MinionStat)) {
    if (st && st['@_stat']) {
      minionStatMap.set(String(st['@_stat']), toNumber(st['@_value'], 0));
    }
  }

  const getStat = (key: string, fallback = 0): number => statMap.get(key) ?? fallback;
  const rawCombined =
    getStat('FullDPS') ||
    getStat('CombinedDPS') ||
    getStat('TotalDPS') ||
    getStat('TotalDotDPS') ||
    minionStatMap.get('CombinedDPS') ||
    minionStatMap.get('TotalDPS') ||
    0;

  // Parse Tree (active spec) BEFORE finalizing stats so we can detect keystones like Chaos Inoculation
  const treeNode = pob.Tree || {};
  const activeSpecIdx = Math.max(0, toNumber(treeNode['@_activeSpec'], 1) - 1);
  const specs = ensureArray(treeNode.Spec);
  const activeSpec = specs[activeSpecIdx] || specs[0] || {};
  const treeVersion = String(activeSpec['@_treeVersion'] || '3_25').replace(/_/g, '.');
  const nodesAttr = String(activeSpec['@_nodes'] || '').trim();
  const allocatedNodeList = nodesAttr ? nodesAttr.split(',').map((n) => n.trim()).filter(Boolean) : [];
  const allocatedNodeSet = new Set(allocatedNodeList);
  const allocatedNodesCount = allocatedNodeList.length;
  const masteryAttr = String(activeSpec['@_masteryEffects'] || '').trim();
  const masteryPairs: { nodeId: string; effectId: string }[] = [];
  if (masteryAttr) {
    const matches = masteryAttr.matchAll(/\{(\d+)\s*,\s*(\d+)\}/g);
    for (const m of matches) {
      masteryPairs.push({ nodeId: m[1], effectId: m[2] });
    }
  }
  const masteriesCount = masteryPairs.length;

  // Detect Chaos Inoculation (CI):
  // - Life === 1 in PoB PlayerStat (signature of CI in PoE 1)
  // - Passive tree node ID 11455 (Chaos Inoculation keystone in PoE 1 tree)
  // - ChaosResist >= 100
  // - ChaosMaximumHitTaken reported as inf / Infinity by PoB
  const rawChaosMaxHit = (rawStatMap.get('ChaosMaximumHitTaken') || '').toLowerCase();
  const rawLife = getStat('Life', 0);
  const rawChaosRes = getStat('ChaosResist', 0);
  const isChaosInoculation =
    Math.round(rawLife) === 1 ||
    allocatedNodeSet.has('11455') ||
    rawChaosRes >= 100 ||
    rawChaosMaxHit.includes('inf');

  const keystones: string[] = [];
  if (isChaosInoculation) keystones.push('Chaos Inoculation (Иммунитет к хаосу)');

  const stats: BuildStats = {
    combinedDps: rawCombined,
    totalDps: getStat('TotalDPS') || minionStatMap.get('TotalDPS') || 0,
    fullDps: getStat('FullDPS') || 0,
    dotDps: getStat('TotalDotDPS') || 0,
    igniteDps: getStat('IgniteDPS') || 0,
    poisonDps: getStat('PoisonDPS') || 0,
    bleedDps: getStat('BleedDPS') || 0,
    averageDamage: getStat('AverageDamage') || 0,
    attackCastRate: getStat('Speed') || 0,
    critChance: getStat('CritChance') || 0,
    critMultiplier: getStat('CritMultiplier') ? getStat('CritMultiplier') * 100 : 0,
    hitChance: getStat('HitChance') || 0,
    life: rawLife,
    lifeUnreserved: getStat('LifeUnreserved') || rawLife,
    lifeRegen: getStat('LifeRegenRecovery') || getStat('LifeRegen') || 0,
    energyShield: getStat('EnergyShield') || 0,
    mana: getStat('Mana') || 0,
    manaUnreserved: getStat('ManaUnreserved') || 0,
    manaRegen: getStat('ManaRegenRecovery') || getStat('ManaRegen') || 0,
    ward: getStat('Ward') || 0,
    totalEhp: getStat('TotalEHP') || 0,
    physMaxHit: getStat('PhysicalMaximumHitTaken') || 0,
    fireMaxHit: getStat('FireMaximumHitTaken') || 0,
    coldMaxHit: getStat('ColdMaximumHitTaken') || 0,
    lightningMaxHit: getStat('LightningMaximumHitTaken') || 0,
    chaosMaxHit: isChaosInoculation ? 0 : getStat('ChaosMaximumHitTaken') || 0,
    armour: getStat('Armour') || 0,
    evasion: getStat('Evasion') || 0,
    physDamageReduction: getStat('PhysicalDamageReduction') || 0,
    evadeChance: getStat('MeleeEvadeChance') || getStat('EvadeChance') || 0,
    blockChance: getStat('EffectiveBlockChance') || getStat('BlockChance') || 0,
    spellBlockChance: getStat('EffectiveSpellBlockChance') || getStat('SpellBlockChance') || 0,
    spellSuppression: getStat('EffectiveSpellSuppressionChance') || getStat('SpellSuppressionChance') || 0,
    fireRes: getStat('FireResist') || 0,
    fireResOvercap: getStat('FireResistOverCap') || 0,
    coldRes: getStat('ColdResist') || 0,
    coldResOvercap: getStat('ColdResistOverCap') || 0,
    lightningRes: getStat('LightningResist') || 0,
    lightningResOvercap: getStat('LightningResistOverCap') || 0,
    chaosRes: isChaosInoculation ? 100 : rawChaosRes,
    str: getStat('Str') || 0,
    dex: getStat('Dex') || 0,
    int: getStat('Int') || 0,
    movementSpeedMod: getStat('EffectiveMovementSpeedMod') || 1,
  };

  // Socketed tree jewels
  const treeJewelIds: { nodeId: string; itemId: string }[] = [];
  const socketsNode = activeSpec.Sockets;
  if (socketsNode) {
    for (const sock of ensureArray(socketsNode.Socket)) {
      if (sock && sock['@_itemId'] && String(sock['@_itemId']) !== '0') {
        treeJewelIds.push({
          nodeId: String(sock['@_nodeId'] || ''),
          itemId: String(sock['@_itemId']),
        });
      }
    }
  }

  // Parse Items
  const itemsNode = pob.Items || {};
  const itemTextById = new Map<string, string>();
  for (const itemEl of ensureArray(itemsNode.Item)) {
    if (!itemEl) continue;
    const itemId = String(itemEl['@_id'] || '');
    const rawText = typeof itemEl === 'string' ? itemEl : String(itemEl['#text'] || '');
    if (itemId && rawText.trim()) {
      itemTextById.set(itemId, rawText.trim());
    }
  }

  const activeItemSetId = String(itemsNode['@_activeItemSet'] || '1');
  const itemSets = ensureArray(itemsNode.ItemSet);
  const activeItemSet =
    itemSets.find((s) => String(s?.['@_id']) === activeItemSetId) || itemSets[0];

  const slotNodes = activeItemSet
    ? ensureArray(activeItemSet.Slot)
    : ensureArray(itemsNode.Slot);

  const equipment: ParsedItem[] = [];
  const flasks: ParsedItem[] = [];
  const jewels: ParsedItem[] = [];
  const seenJewelItemIds = new Set<string>();

  const slotItemMap = new Map<string, string>();
  for (const sl of slotNodes) {
    if (!sl) continue;
    const slotName = String(sl['@_name'] || '');
    const itemId = String(sl['@_itemId'] || '0');
    if (slotName && itemId !== '0') {
      slotItemMap.set(slotName, itemId);
    }
  }

  for (const slotName of EQUIPMENT_SLOTS) {
    const itemId = slotItemMap.get(slotName);
    if (itemId && itemTextById.has(itemId)) {
      equipment.push(parseRawItem(itemId, slotName, itemTextById.get(itemId)!));
    }
  }

  for (const flaskSlot of FLASK_SLOTS) {
    const itemId = slotItemMap.get(flaskSlot);
    if (itemId && itemTextById.has(itemId)) {
      flasks.push(parseRawItem(itemId, flaskSlot, itemTextById.get(itemId)!));
    }
  }

  // Jewels from Tree sockets (including Cluster Jewels in main & sub-cluster sockets!)
  treeJewelIds.forEach((entry, idx) => {
    const raw = itemTextById.get(entry.itemId);
    if (raw && !seenJewelItemIds.has(entry.itemId)) {
      seenJewelItemIds.add(entry.itemId);
      const parsedJewel = parseRawItem(entry.itemId, `Джевел дерева #${idx + 1}`, raw);
      const isCluster =
        parsedJewel.baseType.toLowerCase().includes('cluster jewel') ||
        parsedJewel.name.toLowerCase().includes('cluster jewel') ||
        raw.toLowerCase().includes('cluster jewel');
      parsedJewel.slot = isCluster
        ? `Кластер-джевел #${idx + 1}`
        : `Джевел дерева #${idx + 1}`;
      parsedJewel.socketNodeId = entry.nodeId;
      jewels.push(parsedJewel);
    }
  });

  // Also check Abyssal sockets or Jewel slots in ItemSet (e.g., Stygian Vise, Darkness Enthroned, ItemSet sockets)
  for (const [slotName, itemId] of slotItemMap.entries()) {
    if (
      (slotName.toLowerCase().includes('jewel') || slotName.toLowerCase().includes('abyssal')) &&
      itemTextById.has(itemId) &&
      !seenJewelItemIds.has(itemId)
    ) {
      seenJewelItemIds.add(itemId);
      const parsedJewel = parseRawItem(itemId, slotName, itemTextById.get(itemId)!);
      const sockMatch = slotName.match(/(\d{4,6})/);
      if (sockMatch) parsedJewel.socketNodeId = sockMatch[1];
      jewels.push(parsedJewel);
    }
  }

  // Parse Skills
  const skillsNode = pob.Skills || {};
  const activeSkillSetId = String(skillsNode['@_activeSkillSet'] || '1');
  const skillSets = ensureArray(skillsNode.SkillSet);
  const activeSkillSet =
    skillSets.find((s) => String(s?.['@_id']) === activeSkillSetId) || skillSets[0];

  const rawSkillGroups = activeSkillSet
    ? ensureArray(activeSkillSet.Skill)
    : ensureArray(skillsNode.Skill);

  const skills: SkillGroup[] = rawSkillGroups.map((sg, idx) => {
    const gems: GemInfo[] = ensureArray(sg?.Gem)
      .filter(Boolean)
      .map((g) => {
        const name = String(g['@_nameSpec'] || g['@_skillId'] || 'Unknown Gem');
        const skillId = String(g['@_skillId'] || '');
        const isSupport =
          name.toLowerCase().includes('support') ||
          skillId.toLowerCase().includes('support') ||
          name.startsWith('Greater ') ||
          name.startsWith('Awakened ') ||
          [
            'Empower',
            'Enlighten',
            'Enhance',
            'Inspiration',
            'Trinity',
            'Lifetap',
            'Returning Projectiles',
            'Mirage Archer',
            'Elemental Damage with Attacks',
            'Increased Critical Damage',
            'Increased Critical Strikes',
            'Elemental Focus',
            'Burning Damage',
            'Swift Affliction',
            'Efficacy',
            'Concentrated Effect',
            'Increased Area of Effect',
            'Combustion',
            'Multistrike',
            'Brutality',
            'Melee Physical Damage',
            'Fortify',
            'Faster Attacks',
            'Faster Casting',
            'Spell Echo',
            'Unleash',
            'Arrogance',
            'Cast when Damage Taken',
            'Mark On Hit',
            'Hextouch',
            'Blasphemy',
            'Momentum',
            'Nightblade',
            'Volatility',
          ].some((sup) => name === sup);

        return {
          name,
          level: toNumber(g['@_level'], 20),
          quality: toNumber(g['@_quality'], 0),
          enabled: String(g['@_enabled'] ?? 'true') !== 'false',
          isSupport,
          qualityId: g['@_qualityId'] ? String(g['@_qualityId']) : undefined,
        };
      });

    const slot = String(sg?.['@_slot'] || 'Без слота');
    const label = String(sg?.['@_label'] || '');
    const enabled = String(sg?.['@_enabled'] ?? 'true') !== 'false';
    const includeInFullDPS = String(sg?.['@_includeInFullDPS'] ?? 'false') === 'true';

    return {
      id: idx + 1,
      slot,
      label,
      enabled,
      isMain: idx + 1 === mainSocketGroup,
      includeInFullDPS,
      gems,
    };
  });

  const mainGroup = skills.find((g) => g.isMain) || skills[0];
  const mainSkillGem = mainGroup?.gems.find((g) => !g.isSupport && g.enabled) || mainGroup?.gems[0];
  const mainSkillName = mainSkillGem?.name || mainGroup?.label || 'Основное умение';

  // Parse Config
  const configNode = pob.Config || {};
  const activeConfigSetId = String(configNode['@_activeConfigSet'] || '1');
  const configSets = ensureArray(configNode.ConfigSet);
  const activeConfigSet =
    configSets.find((c) => String(c?.['@_id']) === activeConfigSetId) || configSets[0];

  const rawInputs = activeConfigSet
    ? ensureArray(activeConfigSet.Input)
    : ensureArray(configNode.Input);

  const config: ConfigInput[] = rawInputs
    .filter((inp) => inp && inp['@_name'])
    .map((inp) => {
      const name = String(inp['@_name']);
      let value: string | number | boolean = true;
      if (inp['@_boolean'] !== undefined) {
        value = String(inp['@_boolean']) === 'true';
      } else if (inp['@_number'] !== undefined) {
        value = toNumber(inp['@_number'], 0);
      } else if (inp['@_string'] !== undefined) {
        value = String(inp['@_string']);
      }
      return {
        name,
        label: CONFIG_LABELS[name] || name,
        value,
      };
    });

  const notesRaw = pob.Notes;
  const notes =
    typeof notesRaw === 'string'
      ? notesRaw.trim()
      : typeof notesRaw?.['#text'] === 'string'
        ? notesRaw['#text'].trim()
        : '';

  const diagnostics = generateDiagnostics(
    stats,
    equipment,
    flasks,
    skills,
    level,
    isChaosInoculation
  );

  const specTitle = String(activeSpec['@_title'] || '').trim();
  const buildName =
    specTitle && specTitle.toLowerCase() !== 'default'
      ? `${mainSkillName} ${ascendancy} (${specTitle})`
      : `${mainSkillName} ${ascendancy}`;

  return {
    id: crypto.randomUUID(),
    name: buildName,
    source,
    importedAt: new Date().toISOString(),
    level,
    className,
    ascendancy,
    mainSkillName,
    bandit,
    pantheonMajor,
    pantheonMinor,
    treeVersion,
    allocatedNodesCount,
    masteriesCount,
    allocatedNodeIds: allocatedNodeList,
    masteryPairs,
    isChaosInoculation,
    keystones,
    stats,
    equipment,
    flasks,
    jewels,
    skills,
    config,
    notes,
    diagnostics,
    pobCode: encodePoBCode(xmlString),
  };
}

export function buildContextForAI(build: ParsedBuild): string {
  const s = build.stats;
  const isCI = Boolean(build.isChaosInoculation || Math.round(s.life) === 1);
  const lines: string[] = [
    `=== БИЛД PATH OF EXILE 1 (PATH OF BUILDING) ===`,
    `Название: ${build.name}`,
    `Класс / Восхождение: ${build.className} / ${build.ascendancy} (Уровень ${build.level})`,
    `Основное умение: ${build.mainSkillName}`,
    `Дерево пассивок: версия ${build.treeVersion}, нодов: ${build.allocatedNodesCount}, мастери: ${build.masteriesCount}`,
    ...(isCI
      ? [
          `ВАЖНО — КЛЮЧЕВОЙ НАВЫК: Chaos Inoculation (CI) ВЫУЧЕН! Персонаж имеет ПОЛНЫЙ ИММУНИТЕТ к урону хаосом (Life = 1, основной пул защиты — Energy Shield). НЕ советуй собирать Chaos Resistance или +Life на вещах!`,
        ]
      : []),
    ...getRePoEContextForBuild(build),
    `Бандиты: ${build.bandit} | Пантеон: ${build.pantheonMajor} / ${build.pantheonMinor}`,
    ``,
    ...(build.decodedTree
      ? (() => {
          // Summarize special small passive stats with counts (e.g. "2x Gain 1 Rage on Melee Hit")
          const smallStatCounts = new Map<string, number>();
          for (const sn of build.decodedTree.specialSmallNodes || []) {
            for (const st of sn.stats) {
              smallStatCounts.set(st, (smallStatCounts.get(st) || 0) + 1);
            }
          }
          const smallSummary = [...smallStatCounts.entries()].map(([stat, count]) =>
            count > 1 ? `${count}x ${stat}` : stat
          );

          const clusterJewels = build.jewels.filter(
            (j) =>
              j.baseType.toLowerCase().includes('cluster jewel') ||
              j.name.toLowerCase().includes('cluster jewel') ||
              j.rawText.toLowerCase().includes('cluster jewel')
          );

          const amuletAnoint = build.equipment
            .find((i) => i.slot === 'Amulet')
            ?.enchantMods.concat(
              build.equipment.find((i) => i.slot === 'Amulet')?.implicits || []
            )
            .find((m) => m.toLowerCase().includes('allocates '));

          return [
            `--- РАСШИФРОВАННОЕ ДЕРЕВО ТАЛАНТОВ (ИЗ GITHUB POB ${build.decodedTree.treeVersionUsed}) ---`,
            ...(amuletAnoint ? [`Намазка на амулете (Anoint): ${amuletAnoint}`] : []),
            ...(build.decodedTree.keystones.length > 0
              ? [
                  `Ключевые умения (Keystones):`,
                  ...build.decodedTree.keystones.map(
                    (k) => `  • ${k.name}: ${k.stats.join('; ') || '—'}`
                  ),
                ]
              : []),
            ...(build.decodedTree.ascendancyNodes.length > 0
              ? [
                  `Ноды Восхождения (${build.ascendancy}):`,
                  ...build.decodedTree.ascendancyNodes
                    .filter((n) => n.stats.length > 0)
                    .map((n) => `  • ${n.name}: ${n.stats.join('; ')}`),
                ]
              : []),
            ...(build.decodedTree.masteries.length > 0
              ? [
                  `Выбранные Мастери (Masteries):`,
                  ...build.decodedTree.masteries.map(
                    (m) => `  • [${m.masteryName}] ${m.stats.join('; ')}`
                  ),
                ]
              : []),
            ...(build.decodedTree.notables.length > 0
              ? [
                  `ВСЕ взятые значимые пассивки (Notables, ${build.decodedTree.notables.length} шт.):`,
                  ...build.decodedTree.notables.map(
                    (n) => `  • ${n.name}: ${n.stats.join('; ')}`
                  ),
                ]
              : []),
            ...(smallSummary.length > 0
              ? [
                  `Важные механики с малых пассивок дерева (Rage, заряды, блок, миньоны и т.д.): ${smallSummary.join(' | ')}`,
                ]
              : []),
            ...(clusterJewels.length > 0
              ? [
                  `УСТАНОВЛЕННЫЕ КЛАСТЕР-САМОЦВЕТЫ В ДЕРЕВЕ (Cluster Jewels, ${clusterJewels.length} шт. — ОБЯЗАТЕЛЬНО УЧИТЫВАЙ ИХ!):`,
                  ...clusterJewels.map((cj) => {
                    const mods = [
                      ...cj.enchantMods,
                      ...cj.implicits,
                      ...cj.fracturedMods,
                      ...cj.explicits,
                      ...cj.craftedMods,
                    ];
                    return `  • ${cj.baseType || 'Cluster Jewel'} «${cj.name}»: ${mods.join('; ')}`;
                  }),
                ]
              : []),
            ``,
          ];
        })()
      : []),
    `--- РАСЧЁТНЫЕ СТАТЫ ИЗ POB ---`,
    `Combined/Full DPS: ${Math.round(s.combinedDps).toLocaleString('en-US')} (Total Hit DPS: ${Math.round(s.totalDps).toLocaleString('en-US')}, DoT DPS: ${Math.round(s.dotDps).toLocaleString('en-US')})`,
    `Attack/Cast Rate: ${s.attackCastRate.toFixed(2)}/s | Hit Chance: ${s.hitChance.toFixed(1)}% | Crit: ${s.critChance.toFixed(1)}% / ${Math.round(s.critMultiplier)}% multi`,
    `Life: ${Math.round(s.life)}${isCI ? ' (Chaos Inoculation)' : ` (Unreserved: ${Math.round(s.lifeUnreserved)}, Regen: ${Math.round(s.lifeRegen)}/s)`} | ES: ${Math.round(s.energyShield)} | Mana: ${Math.round(s.mana)} (Unreserved: ${Math.round(s.manaUnreserved)})`,
    `Total EHP: ${Math.round(s.totalEhp).toLocaleString('en-US')}`,
    `Max Hits Taken: Phys ${Math.round(s.physMaxHit)} | Fire ${Math.round(s.fireMaxHit)} | Cold ${Math.round(s.coldMaxHit)} | Light ${Math.round(s.lightningMaxHit)} | Chaos ${isCI ? 'IMMUNE (CI)' : Math.round(s.chaosMaxHit)}`,
    `Defenses: Armour ${Math.round(s.armour)} (PDR ${Math.round(s.physDamageReduction)}%) | Evasion ${Math.round(s.evasion)} (Evade ${Math.round(s.evadeChance)}%) | Block ${Math.round(s.blockChance)}% / Spell Block ${Math.round(s.spellBlockChance)}% | Spell Suppression ${Math.round(s.spellSuppression)}%`,
    `Resistances: Fire ${s.fireRes}% (+${s.fireResOvercap}) | Cold ${s.coldRes}% (+${s.coldResOvercap}) | Lightning ${s.lightningRes}% (+${s.lightningResOvercap}) | Chaos ${isCI ? 'IMMUNE (100% CI)' : `${s.chaosRes}%`}`,
    `Attributes: Str ${Math.round(s.str)} | Dex ${Math.round(s.dex)} | Int ${Math.round(s.int)} | Move Speed Mod: ${Math.round((s.movementSpeedMod - 1) * 100)}%`,
    ``,
    `--- ЭКИПИРОВКА ---`,
  ];

  for (const item of build.equipment) {
    const allMods = [
      ...item.enchantMods.map((m) => `[Enchant] ${m}`),
      ...item.implicits.map((m) => `[Imp] ${m}`),
      ...item.fracturedMods.map((m) => `[Frac] ${m}`),
      ...item.explicits,
      ...item.craftedMods.map((m) => `[Crafted] ${m}`),
    ];
    lines.push(
      `[${item.slot}] (${item.rarity}) ${item.name}${item.baseType && item.baseType !== item.name ? ` — ${item.baseType}` : ''}${item.corrupted ? ' [Corrupted]' : ''}: ${allMods.join('; ')}`
    );
  }

  if (build.flasks.length > 0) {
    lines.push('', '--- ФЛАСКИ ---');
    for (const fl of build.flasks) {
      const mods = [...fl.enchantMods, ...fl.implicits, ...fl.explicits, ...fl.craftedMods];
      lines.push(`[${fl.slot}] (${fl.rarity}) ${fl.name}${fl.baseType && fl.baseType !== fl.name ? ` — ${fl.baseType}` : ''}: ${mods.join('; ')}`);
    }
  }

  if (build.jewels.length > 0) {
    lines.push('', '--- САМОЦВЕТЫ И КЛАСТЕР-ДЖЕВЕЛЫ ---');
    for (const jw of build.jewels) {
      const mods = [
        ...jw.enchantMods.map((m) => `[Enchant] ${m}`),
        ...jw.implicits.map((m) => `[Imp] ${m}`),
        ...jw.fracturedMods.map((m) => `[Frac] ${m}`),
        ...jw.explicits,
        ...jw.craftedMods.map((m) => `[Crafted] ${m}`),
      ];
      lines.push(
        `[${jw.slot}] (${jw.rarity}) ${jw.name}${jw.baseType && jw.baseType !== jw.name ? ` — ${jw.baseType}` : ''}: ${mods.join('; ')}`
      );
    }
  }

  lines.push('', '--- СВЯЗКИ КАМНЕЙ ---');
  for (const grp of build.skills) {
    const gemList = grp.gems
      .filter((g) => g.enabled)
      .map((g) => `${g.name} (${g.level}/${g.quality})`)
      .join(' + ');
    lines.push(
      `${grp.isMain ? '[MAIN] ' : ''}[${grp.slot}]${grp.enabled ? '' : ' (OFF)'}: ${gemList || 'пусто'}`
    );
  }

  if (build.config.length > 0) {
    lines.push('', '--- КОНФИГУРАЦИЯ POB ---');
    lines.push(build.config.map((c) => `${c.name}=${String(c.value)}`).join(', '));
  }

  if (build.diagnostics.length > 0) {
    lines.push('', '--- АВТОМАТИЧЕСКИЕ ПРЕДУПРЕЖДЕНИЯ ---');
    for (const d of build.diagnostics) {
      lines.push(`- [${d.severity.toUpperCase()}] ${d.title} (${d.metric || ''})`);
    }
  }

  return lines.join('\n');
}

/**
 * Compact, high-signal build context specifically tailored for crafting a single slot.
 * Preserves 100% of crafting-relevant build data (stats, resists, attributes, CI, keystones,
 * ascendancy, main skill, diagnostics, target slot details) while omitting dozens of passive
 * notables and utility skill groups that slow down LLM generation.
 */
export function buildCraftContextForAI(build: ParsedBuild, targetSlot: string): string {
  const s = build.stats;
  const isCI = Boolean(build.isChaosInoculation || Math.round(s.life) === 1);
  const lines: string[] = [
    `=== БИЛД POE 1 ДЛЯ КРАФТА (${build.name}) ===`,
    `Класс: ${build.className} / ${build.ascendancy} (Lv.${build.level}) | Основное умение: ${build.mainSkillName}`,
    ...(isCI
      ? [
          `ВАЖНО: Chaos Inoculation (CI) ВЫУЧЕН — полный иммунитет к хаосу, Life = 1, защита через Energy Shield. НЕ добавляй +Life или Chaos Resistance!`,
        ]
      : []),
    `DPS: ${Math.round(s.combinedDps).toLocaleString('en-US')} (Hit ${Math.round(s.totalDps).toLocaleString('en-US')}, DoT ${Math.round(s.dotDps).toLocaleString('en-US')}) | Crit ${s.critChance.toFixed(1)}%/${Math.round(s.critMultiplier)}% | Hit ${s.hitChance.toFixed(1)}%`,
    `Защита: Life ${Math.round(s.life)} | ES ${Math.round(s.energyShield)} | EHP ${Math.round(s.totalEhp).toLocaleString('en-US')} | PhysMax ${Math.round(s.physMaxHit)} | Armour ${Math.round(s.armour)} | Evasion ${Math.round(s.evasion)} | Block ${Math.round(s.blockChance)}%/${Math.round(s.spellBlockChance)}% | Suppress ${Math.round(s.spellSuppression)}%`,
    `Резисты: Fire ${s.fireRes}% (+${s.fireResOvercap}) | Cold ${s.coldRes}% (+${s.coldResOvercap}) | Light ${s.lightningRes}% (+${s.lightningResOvercap}) | Chaos ${isCI ? 'CI 100%' : `${s.chaosRes}%`}`,
    `Атрибуты: Str ${Math.round(s.str)} | Dex ${Math.round(s.dex)} | Int ${Math.round(s.int)} | Своб. мана: ${Math.round(s.manaUnreserved)}`,
  ];

  if (build.decodedTree) {
    if (build.decodedTree.keystones.length > 0) {
      lines.push(
        `Keystones: ${build.decodedTree.keystones.map((k) => k.name).join(', ')}`
      );
    }
    if (build.decodedTree.ascendancyNodes.length > 0) {
      lines.push(
        `Восхождение: ${build.decodedTree.ascendancyNodes
          .filter((n) => n.stats.length > 0)
          .map((n) => n.name)
          .join(', ')}`
      );
    }
  } else if (build.keystones && build.keystones.length > 0) {
    lines.push(`Keystones: ${build.keystones.join(', ')}`);
  }

  const mainGroup = build.skills.find((g) => g.isMain) || build.skills[0];
  if (mainGroup) {
    const gems = mainGroup.gems
      .filter((g) => g.enabled)
      .map((g) => `${g.name} (${g.level}/${g.quality})`)
      .join(' + ');
    lines.push(`Главная связка [${mainGroup.slot}]: ${gems}`);
  }

  const otherGear = build.equipment
    .filter((i) => i.slot !== targetSlot)
    .map((i) => `${i.slot}: ${i.name}${i.rarity === 'UNIQUE' ? ' (Unique)' : ` (${i.baseType})`}`);
  if (otherGear.length > 0) {
    lines.push(`Прочие слоты: ${otherGear.join(' | ')}`);
  }

  if (build.diagnostics.length > 0) {
    lines.push(
      `Проблемы билда: ${build.diagnostics.map((d) => `${d.title} (${d.metric || ''})`).join('; ')}`
    );
  }

  return lines.join('\n');
}
