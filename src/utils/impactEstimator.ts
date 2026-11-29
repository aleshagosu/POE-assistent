import type { ParsedBuild, ParsedItem, StatImpactEstimate } from '../types/pob';

export interface BuildImpactContext {
  combinedDps: number;
  totalEhp: number;
  life: number;
  energyShield: number;
  isCI: boolean;
  isMinion: boolean;
  isAttack: boolean;
  isSpell: boolean;
  isDoT: boolean;
  isCrit: boolean;
  critChance: number;
  critMultiplier: number;
  blockChance: number;
  spellBlockChance: number;
  spellSuppression: number;
  armour: number;
  evasion: number;
  fireRes: number;
  coldRes: number;
  lightningRes: number;
  chaosRes: number;
  hitChance: number;
  hasSpiritualAid: boolean;
  // Estimated baseline additive scaling pools (for realistic diminishing returns)
  baseIncDamage: number;
  baseIncSpeed: number;
  baseIncLife: number;
  baseIncEs: number;
  baseIncArmour: number;
  baseIncEvasion: number;
}

/** Well-known Cluster Jewel notable stat approximations (when PoB XML only lists notable name) */
const CLUSTER_NOTABLE_STATS: Record<string, string[]> = {
  'call to the slaughter': [
    'Minions deal 15% increased Damage',
    'Minions created Recently have 10% increased Attack and Cast Speed',
  ],
  'feasting fiends': ['Minions have 10% increased maximum Life', 'Minions deal 10% increased Damage'],
  renewal: ['Minions have 5% chance to deal Double Damage while they are on Full Life'],
  'vicious bite': [
    'Minions have 30% increased Critical Strike Chance',
    'Minions have +15% to Critical Strike Multiplier',
  ],
  'rotten claws': ['Minions have a 12% chance to Impale on Hit with Attacks'],
  'raze and pillage': [
    'Minions deal 20% increased Damage',
    'Minions have 6% chance to Ignite',
  ],
  'primordial bond': ['10% increased Damage per Summoned Golem', 'Minions deal 30% increased Damage'],
  'blessed rebirth': ['Minions have 20% increased maximum Life'],
  'life from death': ['Minions have 15% increased maximum Life'],
  'dread march': ['Minions have 10% increased maximum Life', 'Minions have +10% to all Elemental Resistances'],
  'hulking corpses': ['Minions have 25% increased maximum Life'],
  'feed the fury': ['15% increased Attack Speed while Leeching', '30% increased Damage while Leeching'],
  'fuel the fight': ['8% increased Attack Speed'],
  'martial prowess': ['20% increased Attack Damage', '6% increased Attack Speed', '20% increased Accuracy Rating'],
  'smite the weak': ['40% increased Attack Damage against Maimed Enemies'],
  'heavy hitter': ['30% increased Attack Damage', '10% chance to deal Double Damage'],
  'sadist': ['45% increased Elemental Damage'],
  'prismatic heart': ['30% increased Elemental Damage', '+10% to all Elemental Resistances'],
  'disorienting display': ['25% increased Elemental Damage'],
  'doryani\'s lesson': ['25% increased Elemental Damage'],
  'blanketed snow': ['Damage Penetrates 10% Cold Resistance against Chilled Enemies'],
  'widespread destruction': ['20% increased Elemental Damage'],
  'snowstorm': ['Gain 8% of Lightning Damage as Extra Cold Damage'],
  'stormrider': ['25% increased Cold Damage', '25% increased Lightning Damage'],
  'unholy grace': ['30% increased Chaos Damage', '10% increased Attack and Cast Speed'],
  'wicked pall': ['35% increased Chaos Damage'],
  'unwaveringly evil': ['30% increased Chaos Damage'],
  'touch of cruelty': ['Chaos Spells have 10% chance to Hinder Enemies on Hit'],
  'unspeakable gifts': ['25% increased Chaos Damage'],
  'fettle': ['+20 to maximum Life', '10% increased maximum Life'],
  'surging vitality': ['8% increased maximum Life'],
  'energy from naught': ['+70 to maximum Energy Shield'],
  'will shaper': ['Gain 5% of Maximum Mana as Extra Maximum Energy Shield'],
  'student of decay': ['25% increased Damage over Time', '+13% to Chaos Resistance'],
  'enduring composure': ['30% increased Armour'],
  'spiteful presence': ['15% increased Mana Reservation Efficiency'],
  'introspection': ['10% increased effect of Non-Curse Auras from your Skills on you'],
  'sublime form': ['10% increased Mana Reservation Efficiency'],
  'uncompromising': ['20% increased Armour'],
  'self-control': ['15% increased Mana Reservation Efficiency'],
  'flow of life': ['24% increased Damage over Time', '4% increased maximum Life'],
  'brush with death': ['+10% to Damage over Time Multiplier'],
  'circling oblivion': ['25% increased Damage over Time'],
  'vile reinvigoration': ['24% increased Damage over Time', '6% increased maximum Energy Shield'],
  'eye to eye': ['25% increased Projectile Damage'],
  'repeater': ['30% increased Projectile Damage', '8% increased Attack and Cast Speed'],
  'streamlined': ['20% increased Projectile Damage'],
  'pressure points': ['30% increased Critical Strike Chance', '5% chance to deal Double Damage'],
  'basics of pain': ['20% increased Damage', '30% increased Critical Strike Chance'],
  'quick getaway': ['5% increased Attack and Cast Speed', '25% increased Critical Strike Chance'],
};

export function buildImpactContext(build: ParsedBuild): BuildImpactContext {
  const s = build.stats;
  const isCI = Boolean(build.isChaosInoculation || Math.round(s.life) === 1);

  const skillText = [
    build.mainSkillName,
    ...(build.skills.find((g) => g.isMain)?.gems.map((g) => g.name) || []),
    ...(build.decodedTree?.notables.map((n) => `${n.name} ${n.stats.join(' ')}`) || []),
  ]
    .join(' ')
    .toLowerCase();

  const isMinion =
    /\b(minion|dominating blow|absolution|summon|raise zombie|raise spectre|skeleton|golem|raging spirit|animate weapon|holy relic|herald of purity|herald of agony|reaper|phantasm|carrion|maw of mischief)\b/i.test(
      skillText
    );
  const isDoT = s.dotDps > Math.max(s.totalDps, 1) * 0.45;
  const isCrit = !isDoT && s.critChance >= 18;
  const isAttack =
    !isMinion &&
    (s.hitChance > 0 ||
      /\b(strike|slam|cleave|cyclone|arrow|shot|barrage|helix|flicker|smite|blade flurry|reave|lacerate|sunder|boneshatter|splitting steel|kinetic|wander|bow|melee)\b/i.test(
        build.mainSkillName
      ));
  const isSpell = !isMinion && !isAttack;

  // Estimate realistic baseline scaling pools from build level / stats so diminishing returns are grounded
  const baseIncDamage = isMinion ? 4.5 : 5.2; // ~350–420% increased damage already in build
  const baseIncSpeed = 2.0; // ~100% increased attack/cast speed already in build
  const baseIncLife = 2.4; // ~140% increased max life
  const baseIncEs = isCI ? 3.4 : 2.2; // ~240% increased ES for CI
  const baseIncArmour = 2.5;
  const baseIncEvasion = 2.5;

  const hasSpiritualAid = (build.decodedTree?.notables || []).some((n) =>
    n.name.toLowerCase().includes('spiritual aid')
  );

  return {
    combinedDps: Math.max(0, s.combinedDps || s.totalDps || s.dotDps || 0),
    totalEhp: Math.max(0, s.totalEhp || 0),
    life: Math.max(0, s.life || 0),
    energyShield: Math.max(0, s.energyShield || 0),
    isCI,
    isMinion,
    isAttack,
    isSpell,
    isDoT,
    isCrit,
    critChance: Math.min(100, Math.max(0, s.critChance || 0)),
    critMultiplier: Math.max(150, s.critMultiplier || 150),
    blockChance: Math.min(90, Math.max(0, s.blockChance || 0)),
    spellBlockChance: Math.min(90, Math.max(0, s.spellBlockChance || 0)),
    spellSuppression: Math.min(100, Math.max(0, s.spellSuppression || 0)),
    armour: Math.max(0, s.armour || 0),
    evasion: Math.max(0, s.evasion || 0),
    fireRes: Number.isFinite(s.fireRes) ? s.fireRes : 75,
    coldRes: Number.isFinite(s.coldRes) ? s.coldRes : 75,
    lightningRes: Number.isFinite(s.lightningRes) ? s.lightningRes : 75,
    chaosRes: Number.isFinite(s.chaosRes) ? s.chaosRes : 0,
    hitChance: Number.isFinite(s.hitChance) ? s.hitChance : 100,
    hasSpiritualAid,
    baseIncDamage,
    baseIncSpeed,
    baseIncLife,
    baseIncEs,
    baseIncArmour,
    baseIncEvasion,
  };
}

function isDamageLineRelevant(lower: string, ctx: BuildImpactContext): boolean {
  if (lower.includes('minion')) return ctx.isMinion || ctx.hasSpiritualAid;
  if (ctx.isMinion && !ctx.hasSpiritualAid) {
    // Minion builds generally don't scale off player weapon/spell damage unless Spiritual Aid
    return lower.includes('allies') || lower.includes('aura');
  }
  if (lower.includes('damage over time') || lower.includes('burning') || lower.includes('poison') || lower.includes('bleed')) {
    return ctx.isDoT;
  }
  if (lower.includes('spell damage') || lower.includes('cast speed')) {
    return ctx.isSpell;
  }
  if (
    lower.includes('attack') ||
    lower.includes('melee') ||
    lower.includes('weapon') ||
    lower.includes('sword') ||
    lower.includes('axe') ||
    lower.includes('mace') ||
    lower.includes('claw') ||
    lower.includes('dagger') ||
    lower.includes('bow') ||
    lower.includes('wand')
  ) {
    return ctx.isAttack;
  }
  // Generic damage (Physical, Elemental, Chaos, Fire, Cold, Lightning, Area, Projectile, Global Damage)
  return true;
}

function parseSingleStatLine(
  rawLine: string,
  ctx: BuildImpactContext,
  acc: {
    dpsMult: number;
    incDmgPct: number;
    incSpeedPct: number;
    flatLife: number;
    incLifePct: number;
    flatEs: number;
    incEsPct: number;
    addBlock: number;
    addSpellBlock: number;
    addSuppress: number;
    addMaxRes: number;
    incArmourPct: number;
    flatArmour: number;
    incEvasionPct: number;
    flatEvasion: number;
    addCritMulti: number;
    incCritChance: number;
    addFireRes: number;
    addColdRes: number;
    addLightningRes: number;
    addChaosRes: number;
    addPhysDr: number;
    notes: string[];
  }
): void {
  const line = rawLine.trim();
  if (!line) return;
  const lower = line.toLowerCase();

  // Skip negative / condition-only fluff lines like "Cannot ..." unless keystone
  if (lower.startsWith('adds ') && lower.includes('passive skills')) return;
  if (lower.includes('added passive skills are jewel sockets')) return;

  // 1. +Level of Skill Gems (massive DPS scaler in PoE 1!)
  const gemLvlMatch = line.match(/\+(\d+)\s+to Level of (?:all|Socketed)\s+([A-Za-z\s]*?)?(?:Skill\s+)?Gems/i);
  if (gemLvlMatch) {
    const lvls = Number(gemLvlMatch[1]) || 0;
    const tag = (gemLvlMatch[2] || '').toLowerCase();
    const relevant =
      !tag.trim() ||
      (tag.includes('minion') && ctx.isMinion) ||
      (tag.includes('spell') && ctx.isSpell) ||
      (tag.includes('melee') && ctx.isAttack) ||
      (!tag.includes('minion') && !ctx.isMinion);
    if (relevant && lvls > 0) {
      acc.dpsMult *= Math.pow(1.105, lvls);
    }
    return;
  }

  // 2. "% more ... Damage"
  const moreDmgMatch = line.match(/(\d+(?:\.\d+)?)%\s+more\s+[^.]*damage/i);
  if (moreDmgMatch && isDamageLineRelevant(lower, ctx)) {
    const val = Number(moreDmgMatch[1]) || 0;
    acc.dpsMult *= 1 + val / 100;
    return;
  }

  // 3. Double Damage chance
  const ddMatch = line.match(/(\d+(?:\.\d+)?)%\s+chance to deal Double Damage/i);
  if (ddMatch) {
    const val = Number(ddMatch[1]) || 0;
    if (!lower.includes('minion') || ctx.isMinion) {
      acc.dpsMult *= 1 + val / 100;
    }
    return;
  }

  // 4. Penetration / Reduced enemy res
  const penMatch = line.match(/penetrates?\s+(\d+(?:\.\d+)?)%/i);
  if (penMatch) {
    const val = Number(penMatch[1]) || 0;
    if (!lower.includes('minion') || ctx.isMinion) {
      acc.dpsMult *= 1 + (val * 1.25) / 100;
    }
    return;
  }

  // 5. Maximum Rage (+X to Maximum Rage)
  const maxRageMatch = line.match(/\+(\d+)\s+to Maximum Rage/i);
  if (maxRageMatch) {
    const val = Number(maxRageMatch[1]) || 0;
    if (ctx.isAttack || ctx.isMinion) {
      // Each max rage = +1% more attack damage (or minion attack damage if shared)
      acc.dpsMult *= 1 + (val * (ctx.isAttack ? 0.01 : 0.005));
    }
    return;
  }

  // 6. Minion Attack/Cast Speed
  const minionSpeedMatch = line.match(/minions have (\d+(?:\.\d+)?)%\s+increased\s+(?:attack and cast|attack|cast)\s+speed/i);
  if (minionSpeedMatch) {
    if (ctx.isMinion) {
      acc.incSpeedPct += Number(minionSpeedMatch[1]) || 0;
    }
    return;
  }

  // 7. Player Attack / Cast Speed
  const speedMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased\s+(?:attack and cast|attack|cast)\s+speed/i);
  if (speedMatch) {
    const val = Number(speedMatch[1]) || 0;
    if ((lower.includes('attack') && ctx.isAttack) || (lower.includes('cast') && ctx.isSpell)) {
      acc.incSpeedPct += val;
    }
    return;
  }

  // 8. Damage over Time Multiplier
  const dotMultiMatch = line.match(/\+(\d+(?:\.\d+)?)%\s+to\s+[^.]*Damage over Time Multiplier/i);
  if (dotMultiMatch) {
    if (ctx.isDoT) {
      acc.dpsMult *= 1 + (Number(dotMultiMatch[1]) || 0) / 170;
    }
    return;
  }

  // 9. Critical Strike Multiplier
  const critMultiMatch = line.match(/\+(\d+(?:\.\d+)?)%\s+to\s+[^.]*Critical Strike Multiplier/i);
  if (critMultiMatch) {
    const val = Number(critMultiMatch[1]) || 0;
    const isMinionCrit = lower.includes('minion');
    if ((isMinionCrit && ctx.isMinion) || (!isMinionCrit && ctx.isCrit)) {
      acc.addCritMulti += val;
    }
    return;
  }

  // 10. Increased Critical Strike Chance
  const critChanceMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased\s+[^.]*Critical Strike Chance/i);
  if (critChanceMatch) {
    const val = Number(critChanceMatch[1]) || 0;
    const isMinionCrit = lower.includes('minion');
    if ((isMinionCrit && ctx.isMinion) || (!isMinionCrit && ctx.isCrit)) {
      acc.incCritChance += val;
    }
    return;
  }

  // 11. "% increased ... Damage" (including "Minions deal X% increased Damage")
  const incDmgMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased\s+[^.]*damage/i);
  if (incDmgMatch && !lower.includes('damage taken') && !lower.includes('damage you take')) {
    if (isDamageLineRelevant(lower, ctx)) {
      acc.incDmgPct += Number(incDmgMatch[1]) || 0;
    }
    return;
  }

  // 12. Maximum Life (flat & %)
  const flatLifeMatch = line.match(/\+(\d+)\s+to maximum Life/i);
  if (flatLifeMatch && !lower.includes('minion')) {
    acc.flatLife += Number(flatLifeMatch[1]) || 0;
    return;
  }
  const incLifeMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased maximum Life/i);
  if (incLifeMatch && !lower.includes('minion')) {
    acc.incLifePct += Number(incLifeMatch[1]) || 0;
    return;
  }

  // 13. Maximum Energy Shield (flat & %)
  const flatEsMatch = line.match(/\+(\d+)\s+to maximum Energy Shield/i);
  if (flatEsMatch && !lower.includes('minion')) {
    acc.flatEs += Number(flatEsMatch[1]) || 0;
    return;
  }
  const incEsMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased maximum Energy Shield/i);
  if (incEsMatch && !lower.includes('minion')) {
    acc.incEsPct += Number(incEsMatch[1]) || 0;
    return;
  }
  const incLocalEsMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased Energy Shield\b/i);
  if (incLocalEsMatch && !lower.includes('recharge') && !lower.includes('recovery')) {
    acc.incEsPct += (Number(incLocalEsMatch[1]) || 0) * 0.7;
    return;
  }

  // 14. Block Attack / Spell Damage
  const spellBlockMatch = line.match(/\+(\d+(?:\.\d+)?)%\s+Chance to Block Spell Damage/i);
  if (spellBlockMatch) {
    acc.addSpellBlock += Number(spellBlockMatch[1]) || 0;
    return;
  }
  const atkBlockMatch = line.match(/\+(\d+(?:\.\d+)?)%\s+Chance to Block(?: Attack Damage)?/i);
  if (atkBlockMatch) {
    acc.addBlock += Number(atkBlockMatch[1]) || 0;
    return;
  }

  // 15. Spell Suppression
  const suppressMatch = line.match(/\+(\d+(?:\.\d+)?)%\s+chance to Suppress Spell Damage/i);
  if (suppressMatch) {
    acc.addSuppress += Number(suppressMatch[1]) || 0;
    return;
  }

  // 16. Maximum Elemental Resistances
  const maxAllResMatch = line.match(/\+(\d+)%\s+to all maximum Elemental Resistances/i);
  if (maxAllResMatch) {
    acc.addMaxRes += (Number(maxAllResMatch[1]) || 0) * 3;
    return;
  }
  const maxSingleResMatch = line.match(/\+(\d+)%\s+to maximum (?:Fire|Cold|Lightning) Resistance/i);
  if (maxSingleResMatch) {
    acc.addMaxRes += Number(maxSingleResMatch[1]) || 0;
    return;
  }

  // 17. Armour & Evasion
  const incArmourMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased Armour/i);
  if (incArmourMatch) {
    acc.incArmourPct += Number(incArmourMatch[1]) || 0;
  }
  const flatArmourMatch = line.match(/\+(\d+)\s+to Armour/i);
  if (flatArmourMatch) {
    acc.flatArmour += Number(flatArmourMatch[1]) || 0;
  }
  const incEvMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased Evasion/i);
  if (incEvMatch) {
    acc.incEvasionPct += Number(incEvMatch[1]) || 0;
  }
  const flatEvMatch = line.match(/\+(\d+)\s+to Evasion/i);
  if (flatEvMatch) {
    acc.flatEvasion += Number(flatEvMatch[1]) || 0;
  }

  // 18. Attributes (Str -> +0.5 Life, Int -> +0.2% ES, Dex -> Evasion)
  const allAttrMatch = line.match(/\+(\d+)\s+to all Attributes/i);
  if (allAttrMatch) {
    const val = Number(allAttrMatch[1]) || 0;
    acc.flatLife += val * 0.5;
    acc.incEsPct += val * 0.2;
    acc.incEvasionPct += val * 0.2;
    return;
  }
  const strMatch = line.match(/\+(\d+)\s+to Strength/i);
  if (strMatch) {
    const val = Number(strMatch[1]) || 0;
    acc.flatLife += val * 0.5;
    if (ctx.isAttack) acc.incDmgPct += val * 0.2;
  }
  const intMatch = line.match(/\+(\d+)\s+to Intelligence/i);
  if (intMatch) {
    const val = Number(intMatch[1]) || 0;
    acc.incEsPct += val * 0.2;
  }
  const dexMatch = line.match(/\+(\d+)\s+to Dexterity/i);
  if (dexMatch) {
    const val = Number(dexMatch[1]) || 0;
    acc.incEvasionPct += val * 0.2;
  }

  // 19. Aura effect / Reservation efficiency
  const auraEffMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased effect of Non-Curse Auras/i);
  if (auraEffMatch) {
    const val = Number(auraEffMatch[1]) || 0;
    acc.dpsMult *= 1 + (val * 0.0025);
    acc.incArmourPct += val * 0.35;
    acc.incEsPct += val * 0.15;
  }

  // 20. Physical damage taken as Elemental (huge EHP boost)
  const physTakenMatch = line.match(/(\d+(?:\.\d+)?)%\s+of Physical Damage from Hits taken as/i);
  if (physTakenMatch) {
    const val = Number(physTakenMatch[1]) || 0;
    acc.incArmourPct += val * 2.2;
  }

  // 21. Additional Physical Damage Reduction
  const physDrMatch = line.match(/(\d+(?:\.\d+)?)%\s+additional Physical Damage Reduction/i);
  if (physDrMatch && !lower.includes('minion')) {
    acc.addPhysDr += Number(physDrMatch[1]) || 0;
  }

  // 22. Elemental & Chaos Resistances (impactful for EHP when build is under-capped!)
  const allEleResMatch = line.match(/\+(\d+)%\s+to all Elemental Resistances/i);
  if (allEleResMatch && !lower.includes('minion')) {
    const val = Number(allEleResMatch[1]) || 0;
    acc.addFireRes += val;
    acc.addColdRes += val;
    acc.addLightningRes += val;
  } else if (!lower.includes('minion') && !lower.includes('maximum')) {
    const fireColdMatch = line.match(/\+(\d+)%\s+to Fire and Cold Resistances/i);
    const fireLightMatch = line.match(/\+(\d+)%\s+to Fire and Lightning Resistances/i);
    const coldLightMatch = line.match(/\+(\d+)%\s+to Cold and Lightning Resistances/i);
    if (fireColdMatch) {
      const v = Number(fireColdMatch[1]) || 0;
      acc.addFireRes += v;
      acc.addColdRes += v;
    } else if (fireLightMatch) {
      const v = Number(fireLightMatch[1]) || 0;
      acc.addFireRes += v;
      acc.addLightningRes += v;
    } else if (coldLightMatch) {
      const v = Number(coldLightMatch[1]) || 0;
      acc.addColdRes += v;
      acc.addLightningRes += v;
    } else {
      const fM = line.match(/\+(\d+)%\s+to Fire Resistance/i);
      if (fM) acc.addFireRes += Number(fM[1]) || 0;
      const cM = line.match(/\+(\d+)%\s+to Cold Resistance/i);
      if (cM) acc.addColdRes += Number(cM[1]) || 0;
      const lM = line.match(/\+(\d+)%\s+to Lightning Resistance/i);
      if (lM) acc.addLightningRes += Number(lM[1]) || 0;
    }
    const chM = line.match(/\+(\d+)%\s+to Chaos Resistance/i);
    if (chM) acc.addChaosRes += Number(chM[1]) || 0;
  }

  // 23. Accuracy Rating (if attack build has hitChance < 99.5%)
  const accMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased Accuracy Rating/i);
  if (accMatch && ctx.isAttack && ctx.hitChance > 0 && ctx.hitChance < 99.5) {
    const val = Number(accMatch[1]) || 0;
    const missingHit = Math.max(0, 100 - ctx.hitChance);
    const gainPct = Math.min(missingHit, (val / 100) * missingHit * 0.45);
    if (gainPct > 0.05) {
      acc.dpsMult *= 1 + gainPct / 100;
    }
  }

  // 24. Impale chance / Impale effect
  const impaleEffMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased Impale Effect/i);
  if (impaleEffMatch && (ctx.isAttack || ctx.isMinion)) {
    acc.dpsMult *= 1 + ((Number(impaleEffMatch[1]) || 0) * 0.0022);
  }
  const impaleChanceMatch = line.match(/(\d+(?:\.\d+)?)%\s+chance to Impale/i);
  if (impaleChanceMatch && (ctx.isAttack || (ctx.isMinion && lower.includes('minion')))) {
    acc.dpsMult *= 1 + ((Number(impaleChanceMatch[1]) || 0) * 0.003);
  }

  // 25. Curse effect & Non-Damaging Ailment / Shock effect
  const curseEffMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased Effect of your Curses/i);
  if (curseEffMatch) {
    acc.dpsMult *= 1 + ((Number(curseEffMatch[1]) || 0) * 0.0018);
  }
  const ailmentEffMatch = line.match(/(\d+(?:\.\d+)?)%\s+increased Effect of (?:Non-Damaging Ailments|Shock)/i);
  if (ailmentEffMatch && !ctx.isDoT) {
    acc.dpsMult *= 1 + ((Number(ailmentEffMatch[1]) || 0) * 0.0012);
  }

  // 26. Helpful Russian utility/survivability notes for non-DPS/EHP passives
  const pushNote = (note: string) => {
    if (!acc.notes.includes(note)) acc.notes.push(note);
  };
  if (lower.includes('minions have') && (lower.includes('maximum life') || lower.includes('resistance') || lower.includes('regenerate'))) {
    pushNote('Выживаемость миньонов');
  }
  if (lower.includes('mana reservation efficiency')) {
    pushNote('Резервация маны / ауры');
  }
  if (lower.includes('movement speed')) {
    pushNote('Скорость передвижения');
  }
  if (lower.includes('regenerate') && (lower.includes('life') || lower.includes('energy shield'))) {
    pushNote('Регенерация / сустейн');
  }
  if (lower.includes('leech') || lower.includes('recouped')) {
    pushNote('Лич / рекуп (сустейн)');
  }
  if (lower.includes('flask')) {
    pushNote('Усиление / заряды фласок');
  }
  if (lower.includes('gain') && lower.includes('rage')) {
    pushNote('Генерация Rage');
  }
}

export function expandClusterJewelLines(item: ParsedItem): string[] {
  const rawMods = [
    ...item.enchantMods,
    ...item.implicits,
    ...item.fracturedMods,
    ...item.explicits,
    ...item.craftedMods,
  ];
  const expanded: string[] = [];

  let totalPassives = 0;
  let socketCount = 0;
  let notableCount = 0;
  let smallGrantLine = '';
  const extraSmallMods: string[] = [];

  for (const mod of rawMods) {
    const addPassives = mod.match(/Adds\s+(\d+)\s+Passive Skills/i);
    if (addPassives) {
      totalPassives = Number(addPassives[1]) || 0;
      continue;
    }
    const addSockets = mod.match(/(\d+)\s+Added Passive Skills? (?:are|is a) Jewel Socket/i);
    if (addSockets) {
      socketCount = Number(addSockets[1]) || 0;
      continue;
    }
    const grantMatch = mod.match(/Added Small Passive Skills grant:\s*(.+)/i);
    if (grantMatch) {
      smallGrantLine = grantMatch[1].trim();
      continue;
    }
    const alsoGrantMatch = mod.match(/Added Small Passive Skills also grant:\s*(.+)/i);
    if (alsoGrantMatch) {
      extraSmallMods.push(alsoGrantMatch[1].trim());
      continue;
    }
    const notableMatch = mod.match(/1 Added Passive Skill is\s+(.+)/i);
    if (notableMatch) {
      notableCount++;
      const nName = notableMatch[1].trim().toLowerCase();
      const known = CLUSTER_NOTABLE_STATS[nName];
      if (known) {
        expanded.push(...known);
      } else {
        // Generic notable fallback so unknown cluster notables still register realistic value
        expanded.push('20% increased Damage');
      }
      continue;
    }
    expanded.push(mod);
  }

  // Multiply small passive grants by approximate allocated small passives in the cluster
  const estSmallPassives = Math.max(
    1,
    totalPassives > 0 ? Math.max(1, totalPassives - socketCount - notableCount) : 3
  );
  if (smallGrantLine) {
    for (let i = 0; i < estSmallPassives; i++) {
      expanded.push(smallGrantLine);
    }
  }
  for (const extra of extraSmallMods) {
    for (let i = 0; i < estSmallPassives; i++) {
      expanded.push(extra);
    }
  }

  return expanded;
}

export function estimateStatLinesImpact(
  lines: string[],
  ctx: BuildImpactContext
): StatImpactEstimate {
  const acc = {
    dpsMult: 1,
    incDmgPct: 0,
    incSpeedPct: 0,
    flatLife: 0,
    incLifePct: 0,
    flatEs: 0,
    incEsPct: 0,
    addBlock: 0,
    addSpellBlock: 0,
    addSuppress: 0,
    addMaxRes: 0,
    incArmourPct: 0,
    flatArmour: 0,
    incEvasionPct: 0,
    flatEvasion: 0,
    addCritMulti: 0,
    incCritChance: 0,
    addFireRes: 0,
    addColdRes: 0,
    addLightningRes: 0,
    addChaosRes: 0,
    addPhysDr: 0,
    notes: [] as string[],
  };

  for (const line of lines) {
    parseSingleStatLine(line, ctx, acc);
  }

  // --- DPS Calculation ---
  let dpsFactor = acc.dpsMult;
  if (acc.incDmgPct !== 0) {
    dpsFactor *= 1 + (acc.incDmgPct / 100) / ctx.baseIncDamage;
  }
  if (acc.incSpeedPct !== 0) {
    dpsFactor *= 1 + (acc.incSpeedPct / 100) / ctx.baseIncSpeed;
  }
  if (acc.addCritMulti !== 0 && ctx.critChance > 0) {
    const pCrit = ctx.critChance / 100;
    const oldAvg = 1 + pCrit * (ctx.critMultiplier / 100 - 1);
    const newAvg = 1 + pCrit * ((ctx.critMultiplier + acc.addCritMulti) / 100 - 1);
    if (oldAvg > 0) dpsFactor *= newAvg / oldAvg;
  }
  if (acc.incCritChance !== 0 && ctx.critChance > 0 && ctx.critChance < 100) {
    const addedCrit = Math.min(100 - ctx.critChance, (acc.incCritChance / 100) * 6.5);
    const oldAvg = 1 + (ctx.critChance / 100) * (ctx.critMultiplier / 100 - 1);
    const newAvg = 1 + ((ctx.critChance + addedCrit) / 100) * (ctx.critMultiplier / 100 - 1);
    if (oldAvg > 0) dpsFactor *= newAvg / oldAvg;
  }

  const dpsPercent = (dpsFactor - 1) * 100;
  const dpsDelta = ctx.combinedDps * (dpsFactor - 1);

  // --- Life & Energy Shield Delta ---
  const baseLife = ctx.life > 1 ? ctx.life / ctx.baseIncLife : 0;
  const lifeDelta = ctx.isCI
    ? 0
    : Math.round(acc.flatLife * ctx.baseIncLife + baseLife * (acc.incLifePct / 100));

  const baseEs = ctx.energyShield > 0 ? ctx.energyShield / ctx.baseIncEs : 0;
  const esDelta = Math.round(acc.flatEs * ctx.baseIncEs + baseEs * (acc.incEsPct / 100));

  // --- EHP Calculation ---
  let ehpFactor = 1;
  const totalPool = ctx.isCI ? Math.max(1, ctx.energyShield) : Math.max(1, ctx.life + ctx.energyShield);
  const poolDelta = ctx.isCI ? esDelta : lifeDelta + esDelta;
  if (poolDelta !== 0) {
    ehpFactor *= 1 + poolDelta / totalPool;
  }

  // Block Attack & Block Spell EHP contribution (50/50 hit mix, realistic 75% cap headroom)
  if (acc.addBlock > 0 && ctx.blockChance < 78) {
    const oldB = Math.min(0.75, ctx.blockChance / 100);
    const newB = Math.min(0.78, (ctx.blockChance + acc.addBlock) / 100);
    if (newB > oldB) {
      const mult = (1 - oldB) / (1 - newB);
      ehpFactor *= 1 + (mult - 1) * 0.45;
    }
  }
  if (acc.addSpellBlock > 0 && ctx.spellBlockChance < 78) {
    const oldSB = Math.min(0.75, ctx.spellBlockChance / 100);
    const newSB = Math.min(0.78, (ctx.spellBlockChance + acc.addSpellBlock) / 100);
    if (newSB > oldSB) {
      const mult = (1 - oldSB) / (1 - newSB);
      ehpFactor *= 1 + (mult - 1) * 0.45;
    }
  }

  // Spell Suppression EHP contribution
  if (acc.addSuppress > 0 && ctx.spellSuppression < 100) {
    const effGain = Math.min(100 - ctx.spellSuppression, acc.addSuppress);
    ehpFactor *= 1 + (effGain / 100) * 0.22;
  }

  // Max Resistance EHP contribution (+1% max all res ≈ +4% ele survival)
  if (acc.addMaxRes > 0) {
    ehpFactor *= 1 + (acc.addMaxRes / 3) * 0.032;
  }

  // Additional Physical Damage Reduction
  if (acc.addPhysDr > 0) {
    ehpFactor *= 1 + Math.min(0.25, (acc.addPhysDr / 100) * 0.45);
  }

  // Elemental & Chaos Resistance gap EHP contribution (real impact when build is under-capped)
  const applyResGap = (currentRes: number, addedRes: number, damageShare: number) => {
    if (addedRes <= 0 || currentRes >= 75) return;
    const oldTaken = Math.max(0.25, 1 - Math.min(75, currentRes) / 100);
    const newTaken = Math.max(0.25, 1 - Math.min(75, currentRes + addedRes) / 100);
    if (newTaken < oldTaken) {
      const mult = oldTaken / newTaken;
      ehpFactor *= 1 + (mult - 1) * damageShare;
    }
  };
  applyResGap(ctx.fireRes, acc.addFireRes, 0.22);
  applyResGap(ctx.coldRes, acc.addColdRes, 0.22);
  applyResGap(ctx.lightningRes, acc.addLightningRes, 0.22);
  if (!ctx.isCI) {
    applyResGap(ctx.chaosRes, acc.addChaosRes, 0.14);
  } else if (acc.addChaosRes > 0 && !acc.notes.includes('Chaos Inoculation (иммунитет к хаосу)')) {
    acc.notes.push('Chaos Inoculation (иммунитет к хаосу)');
  }
  if (
    (acc.addFireRes > 0 || acc.addColdRes > 0 || acc.addLightningRes > 0) &&
    ctx.fireRes >= 75 &&
    ctx.coldRes >= 75 &&
    ctx.lightningRes >= 75 &&
    !acc.notes.includes('Стихийные резисты уже в капе')
  ) {
    acc.notes.push('Стихийные резисты уже в капе');
  }

  // Armour & Evasion EHP contribution
  if (acc.incArmourPct > 0 || acc.flatArmour > 0) {
    const armourGainRatio =
      (acc.incArmourPct / 100) / ctx.baseIncArmour +
      (ctx.armour > 500 ? acc.flatArmour / ctx.armour : acc.flatArmour / 8000);
    ehpFactor *= 1 + Math.min(0.18, armourGainRatio * 0.14);
  }
  if (acc.incEvasionPct > 0 || acc.flatEvasion > 0) {
    const evGainRatio =
      (acc.incEvasionPct / 100) / ctx.baseIncEvasion +
      (ctx.evasion > 500 ? acc.flatEvasion / ctx.evasion : acc.flatEvasion / 8000);
    ehpFactor *= 1 + Math.min(0.18, evGainRatio * 0.16);
  }

  const ehpPercent = (ehpFactor - 1) * 100;
  const ehpDelta = ctx.totalEhp * (ehpFactor - 1);

  const hasImpact =
    Math.abs(dpsPercent) >= 0.05 ||
    Math.abs(ehpPercent) >= 0.05 ||
    Math.abs(lifeDelta) >= 1 ||
    Math.abs(esDelta) >= 1;

  return {
    dpsDelta: Math.round(dpsDelta),
    dpsPercent: Number(dpsPercent.toFixed(2)),
    ehpDelta: Math.round(ehpDelta),
    ehpPercent: Number(ehpPercent.toFixed(2)),
    lifeDelta,
    esDelta,
    hasImpact,
    notes: acc.notes,
  };
}

export function estimateItemImpact(item: ParsedItem, ctx: BuildImpactContext): StatImpactEstimate {
  const isCluster =
    item.baseType.toLowerCase().includes('cluster jewel') ||
    item.name.toLowerCase().includes('cluster jewel') ||
    item.rawText.toLowerCase().includes('cluster jewel');
  const lines = isCluster
    ? expandClusterJewelLines(item)
    : [
        ...item.enchantMods,
        ...item.implicits,
        ...item.fracturedMods,
        ...item.explicits,
        ...item.craftedMods,
      ];
  return estimateStatLinesImpact(lines, ctx);
}

export function estimateItemSwapImpact(
  candidateLines: string[],
  currentItem: ParsedItem | undefined,
  ctx: BuildImpactContext
): StatImpactEstimate {
  const cand = estimateStatLinesImpact(candidateLines, ctx);
  if (!currentItem) return cand;
  const curr = estimateItemImpact(currentItem, ctx);

  const dpsDelta = cand.dpsDelta - curr.dpsDelta;
  const dpsPercent = Number((cand.dpsPercent - curr.dpsPercent).toFixed(2));
  const ehpDelta = cand.ehpDelta - curr.ehpDelta;
  const ehpPercent = Number((cand.ehpPercent - curr.ehpPercent).toFixed(2));
  const lifeDelta = cand.lifeDelta - curr.lifeDelta;
  const esDelta = cand.esDelta - curr.esDelta;

  return {
    dpsDelta,
    dpsPercent,
    ehpDelta,
    ehpPercent,
    lifeDelta,
    esDelta,
    hasImpact:
      Math.abs(dpsPercent) >= 0.05 ||
      Math.abs(ehpPercent) >= 0.05 ||
      Math.abs(lifeDelta) >= 1 ||
      Math.abs(esDelta) >= 1,
    notes: [],
  };
}

export function formatSignedCompact(value: number): string {
  const sign = value > 0 ? '+' : value < 0 ? '-' : '';
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(1)}K`;
  return `${sign}${Math.round(abs)}`;
}

export function formatSignedPct(pct: number): string {
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}
