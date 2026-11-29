import type { SampleBuildMeta } from '../src/types/pob.ts';

export const SAMPLE_BUILDS_META: SampleBuildMeta[] = [
  {
    id: 'la-deadeye',
    title: 'Lightning Arrow Deadeye',
    ascendancy: 'Deadeye',
    level: 93,
    archetype: 'Лук / Стихийный крит / T16 Маппер',
    summary:
      'Типичный мидгейм-старт на красных картах: хороший клир, но не добран Spell Suppression (86%), отрицательный Chaos Res (-28%) и слабое второе кольцо.',
  },
  {
    id: 'rf-chieftain',
    title: 'Righteous Fire Chieftain',
    ascendancy: 'Chieftain',
    level: 96,
    archetype: 'DoT / Огонь / Танк-маппер',
    summary:
      'Живучий вождь с Cloak of Flame и 88% Fire Res: комфортно чистит T16, но не хватает урона по боссам (Fire Trap) и стоит улучшить скипетр и амулет.',
  },
];

export const SAMPLE_BUILDS_XML: Record<string, string> = {
  'la-deadeye': `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding>
  <Build level="93" className="Ranger" ascendClassName="Deadeye" mainSocketGroup="1" bandit="Alira" pantheonMajorGod="TheBrineKing" pantheonMinorGod="Garukhan">
    <PlayerStat stat="CombinedDPS" value="2845200"/>
    <PlayerStat stat="TotalDPS" value="2845200"/>
    <PlayerStat stat="FullDPS" value="3120400"/>
    <PlayerStat stat="TotalDotDPS" value="48200"/>
    <PlayerStat stat="AverageDamage" value="598989"/>
    <PlayerStat stat="Speed" value="4.75"/>
    <PlayerStat stat="CritChance" value="68.4"/>
    <PlayerStat stat="CritMultiplier" value="4.12"/>
    <PlayerStat stat="HitChance" value="96.5"/>
    <PlayerStat stat="Life" value="3540"/>
    <PlayerStat stat="LifeUnreserved" value="3540"/>
    <PlayerStat stat="LifeRegenRecovery" value="185"/>
    <PlayerStat stat="EnergyShield" value="142"/>
    <PlayerStat stat="Mana" value="720"/>
    <PlayerStat stat="ManaUnreserved" value="94"/>
    <PlayerStat stat="ManaRegenRecovery" value="42"/>
    <PlayerStat stat="TotalEHP" value="29450"/>
    <PlayerStat stat="PhysicalMaximumHitTaken" value="7850"/>
    <PlayerStat stat="FireMaximumHitTaken" value="24600"/>
    <PlayerStat stat="ColdMaximumHitTaken" value="24600"/>
    <PlayerStat stat="LightningMaximumHitTaken" value="23100"/>
    <PlayerStat stat="ChaosMaximumHitTaken" value="4220"/>
    <PlayerStat stat="Armour" value="2140"/>
    <PlayerStat stat="Evasion" value="34800"/>
    <PlayerStat stat="PhysicalDamageReduction" value="14"/>
    <PlayerStat stat="MeleeEvadeChance" value="78"/>
    <PlayerStat stat="BlockChance" value="0"/>
    <PlayerStat stat="SpellBlockChance" value="0"/>
    <PlayerStat stat="SpellSuppressionChance" value="86"/>
    <PlayerStat stat="FireResist" value="75"/>
    <PlayerStat stat="FireResistOverCap" value="18"/>
    <PlayerStat stat="ColdResist" value="75"/>
    <PlayerStat stat="ColdResistOverCap" value="24"/>
    <PlayerStat stat="LightningResist" value="73"/>
    <PlayerStat stat="LightningResistOverCap" value="0"/>
    <PlayerStat stat="ChaosResist" value="-28"/>
    <PlayerStat stat="Str" value="116"/>
    <PlayerStat stat="Dex" value="342"/>
    <PlayerStat stat="Int" value="124"/>
    <PlayerStat stat="EffectiveMovementSpeedMod" value="1.64"/>
  </Build>
  <Tree activeSpec="1">
    <Spec title="T16 Midgame" treeVersion="3_25" nodes="1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115" masteryEffects="{1001,2001},{1002,2002},{1003,2003},{1004,2004},{1005,2005}">
      <Sockets>
        <Socket nodeId="26725" itemId="16"/>
        <Socket nodeId="36634" itemId="17"/>
      </Sockets>
    </Spec>
  </Tree>
  <Skills activeSkillSet="1">
    <SkillSet id="1">
      <Skill slot="Body Armour" enabled="true" includeInFullDPS="true" label="Main Clear">
        <Gem nameSpec="Lightning Arrow" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Trinity" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Elemental Damage with Attacks" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Inspiration" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Mirage Archer" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Returning Projectiles" level="20" quality="0" enabled="true"/>
      </Skill>
      <Skill slot="Weapon 1" enabled="true" includeInFullDPS="true" label="Single Target Ballista">
        <Gem nameSpec="Artillery Ballista" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Focused Ballista" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Elemental Damage with Attacks" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Elemental Focus" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Increased Critical Damage" level="20" quality="0" enabled="true"/>
      </Skill>
      <Skill slot="Helmet" enabled="true" label="Auras">
        <Gem nameSpec="Grace" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Anger" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Precision" level="8" quality="0" enabled="true"/>
        <Gem nameSpec="Enlighten" level="3" quality="0" enabled="true"/>
      </Skill>
      <Skill slot="Gloves" enabled="true" label="Mark &amp; Buff">
        <Gem nameSpec="Sniper's Mark" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Mark On Hit" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Flame Dash" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Lifetap" level="1" quality="0" enabled="true"/>
      </Skill>
      <Skill slot="Boots" enabled="true" label="Utility">
        <Gem nameSpec="Manaforged Arrows" level="1" quality="0" enabled="true"/>
        <Gem nameSpec="Frenzy" level="1" quality="0" enabled="true"/>
        <Gem nameSpec="Power Charge On Critical" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Steelskin" level="20" quality="0" enabled="true"/>
      </Skill>
    </SkillSet>
  </Skills>
  <Items activeItemSet="1">
    <Item id="1">
Rarity: RARE
Storm Song
Spine Bow
Quality: 20
Sockets: G-G-R-B-G
Item Level: 83
Implicits: 0
{fractured}Adds 172 to 348 Fire Damage
Adds 138 to 264 Cold Damage
Adds 24 to 412 Lightning Damage
14% increased Attack Speed
+21% to Global Critical Strike Multiplier
{crafted}27% increased Critical Strike Chance
    </Item>
    <Item id="2">
Rarity: RARE
Viper Quill
Feathered Arrow Quiver
Item Level: 84
Implicits: 1
28% increased Projectile Speed
Adds 19 to 36 Fire Damage to Attacks
+84 to maximum Life
11% increased Attack Speed
+29% to Global Critical Strike Multiplier
{crafted}+14% to Cold and Lightning Resistances
    </Item>
    <Item id="3">
Rarity: UNIQUE
Voll's Vision
Praetor Crown
Quality: 20
Sockets: G-R-G-B
Item Level: 79
Implicits: 0
+330 to Armour
+98 to maximum Life
+14% to Fire Resistance
+11% to Chaos Resistance
20% increased Light Radius
Regenerate 400 Life per second if no Equipped Items are Corrupted
    </Item>
    <Item id="4">
Rarity: UNIQUE
Hyrri's Ire
Zodiac Leather
Quality: 20
Sockets: G-G-G-R-B-G
Item Level: 82
Implicits: 0
+30% chance to Suppress Spell Damage
Adds 118 to 196 Cold Damage with Bow Attacks
185% increased Evasion Rating
25% increased Chill Duration on Enemies
    </Item>
    <Item id="5">
Rarity: RARE
Dread Grip
Slink Gloves
Searing Exarch Item
Eater of Worlds Item
Quality: 20
Sockets: G-G-R-B
Item Level: 84
Implicits: 2
Inflict Cold Exposure on Hit, applying -11% to Cold Resistance
9% increased Attack Speed
+74 to maximum Life
+38% to Fire Resistance
+280 to Accuracy Rating
{crafted}24% increased Damage while Leeching
    </Item>
    <Item id="6">
Rarity: RARE
Gale Stride
Slink Boots
Searing Exarch Item
Eater of Worlds Item
Quality: 20
Sockets: G-G-B-R
Item Level: 84
Implicits: 2
4% increased Action Speed
Drops Brittle Ground while moving, lasting 3 seconds
+82 to maximum Life
+11% chance to Suppress Spell Damage
+36% to Cold Resistance
+31% to Lightning Resistance
30% increased Movement Speed
    </Item>
    <Item id="7">
Rarity: UNIQUE
Yoke of Suffering
Onyx Amulet
Item Level: 84
Implicits: 1
+15 to all Attributes
+18% to Fire Resistance
+19% to Cold Resistance
+14% to Lightning Resistance
30% reduced Duration of Ailments on Enemies
15% chance to Shock
Enemies take 8% increased Damage for each type of Ailment you have inflicted on them
Your Elemental Damage can Shock
    </Item>
    <Item id="8">
Rarity: UNIQUE
The Taming
Prismatic Ring
Item Level: 81
Implicits: 1
+10% to all Elemental Resistances
+26% to all Elemental Resistances
36% increased Elemental Damage with Attack Skills
10% chance to Freeze, Shock and Ignite
20% increased Damage with Hits and Ailments per Freeze, Shock or Ignite on Enemy
    </Item>
    <Item id="9">
Rarity: RARE
Sol Band
Amethyst Ring
Item Level: 75
Implicits: 1
+19% to Chaos Resistance
+42 to maximum Life
+26 to Strength
+28% to Cold Resistance
+19% to Fire Resistance
{crafted}Non-Channelling Skills have -6 to Total Mana Cost
    </Item>
    <Item id="10">
Rarity: RARE
Bramble Clasp
Stygian Vise
Item Level: 84
Implicits: 1
Has 1 Abyssal Socket
+88 to maximum Life
34% increased Elemental Damage with Attack Skills
+37% to Fire Resistance
+32% to Cold Resistance
{crafted}+14% to Chaos Resistance
    </Item>
    <Item id="11">
Rarity: MAGIC
Seething Divine Life Flask of Staunching
Quality: 20
Implicits: 0
66% reduced Amount Recovered
Instant Recovery
Grants Immunity to Bleeding for 8 seconds if used while Bleeding
    </Item>
    <Item id="12">
Rarity: MAGIC
Experimenter's Quicksilver Flask of the Cheetah
Quality: 20
Implicits: 0
36% increased Duration
14% increased Movement Speed during Effect
    </Item>
    <Item id="13">
Rarity: MAGIC
Dabbler's Jade Flask of the Impala
Quality: 20
Implicits: 0
24% increased Duration
56% increased Evasion Rating during Effect
    </Item>
    <Item id="14">
Rarity: MAGIC
Chemist's Diamond Flask of the Owl
Quality: 20
Implicits: 0
22% reduced Charges per use
54% increased Critical Strike Chance during Effect
    </Item>
    <Item id="15">
Rarity: UNIQUE
Dying Sun
Ruby Flask
Quality: 20
Implicits: 0
20% increased Area of Effect during Effect
Skills fire 2 additional Projectiles during Effect
    </Item>
    <Item id="16">
Rarity: UNIQUE
Lethal Pride
Timeless Jewel
Item Level: 83
Implicits: 0
Commanded leadership over 14284 warriors under Akoya
Passives in radius are Conquered by the Karui
    </Item>
    <Item id="17">
Rarity: RARE
Hypnotic Eye
Searching Eye Jewel
Item Level: 83
Implicits: 0
+34 to maximum Life
Adds 12 to 24 Cold Damage to Bow Attacks
Adds 8 to 38 Lightning Damage to Bow Attacks
    </Item>
    <ItemSet id="1">
      <Slot name="Weapon 1" itemId="1"/>
      <Slot name="Weapon 2" itemId="2"/>
      <Slot name="Helmet" itemId="3"/>
      <Slot name="Body Armour" itemId="4"/>
      <Slot name="Gloves" itemId="5"/>
      <Slot name="Boots" itemId="6"/>
      <Slot name="Amulet" itemId="7"/>
      <Slot name="Ring 1" itemId="8"/>
      <Slot name="Ring 2" itemId="9"/>
      <Slot name="Belt" itemId="10"/>
      <Slot name="Flask 1" itemId="11"/>
      <Slot name="Flask 2" itemId="12"/>
      <Slot name="Flask 3" itemId="13"/>
      <Slot name="Flask 4" itemId="14"/>
      <Slot name="Flask 5" itemId="15"/>
    </ItemSet>
  </Items>
  <Config activeConfigSet="1">
    <ConfigSet id="1">
      <Input name="enemyIsBoss" string="Pinnacle"/>
      <Input name="useFrenzyCharges" boolean="true"/>
      <Input name="usePowerCharges" boolean="true"/>
      <Input name="conditionEnemyShocked" boolean="true"/>
      <Input name="enemyShockEffect" number="25"/>
      <Input name="conditionEnemyChilled" boolean="true"/>
      <Input name="buffTailwind" boolean="true"/>
      <Input name="conditionUsingFlask" boolean="true"/>
    </ConfigSet>
  </Config>
  <Notes>Лиг-старт Deadeye на Lightning Arrow. Хочу комфортно фармить T16 Legion/Breach и выйти на T17 без частых смертей.</Notes>
</PathOfBuilding>`,

  'rf-chieftain': `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding>
  <Build level="96" className="Marauder" ascendClassName="Chieftain" mainSocketGroup="1" bandit="None" pantheonMajorGod="TheBrineKing" pantheonMinorGod="Abberath">
    <PlayerStat stat="CombinedDPS" value="1640800"/>
    <PlayerStat stat="TotalDPS" value="482000"/>
    <PlayerStat stat="FullDPS" value="2385000"/>
    <PlayerStat stat="TotalDotDPS" value="1640800"/>
    <PlayerStat stat="IgniteDPS" value="410000"/>
    <PlayerStat stat="AverageDamage" value="124000"/>
    <PlayerStat stat="Speed" value="1.85"/>
    <PlayerStat stat="CritChance" value="6.0"/>
    <PlayerStat stat="CritMultiplier" value="1.5"/>
    <PlayerStat stat="HitChance" value="100"/>
    <PlayerStat stat="Life" value="5680"/>
    <PlayerStat stat="LifeUnreserved" value="5680"/>
    <PlayerStat stat="LifeRegenRecovery" value="1680"/>
    <PlayerStat stat="EnergyShield" value="210"/>
    <PlayerStat stat="Mana" value="640"/>
    <PlayerStat stat="ManaUnreserved" value="88"/>
    <PlayerStat stat="ManaRegenRecovery" value="38"/>
    <PlayerStat stat="TotalEHP" value="148200"/>
    <PlayerStat stat="PhysicalMaximumHitTaken" value="22400"/>
    <PlayerStat stat="FireMaximumHitTaken" value="68400"/>
    <PlayerStat stat="ColdMaximumHitTaken" value="68400"/>
    <PlayerStat stat="LightningMaximumHitTaken" value="68400"/>
    <PlayerStat stat="ChaosMaximumHitTaken" value="19800"/>
    <PlayerStat stat="Armour" value="38400"/>
    <PlayerStat stat="Evasion" value="840"/>
    <PlayerStat stat="PhysicalDamageReduction" value="68"/>
    <PlayerStat stat="MeleeEvadeChance" value="5"/>
    <PlayerStat stat="BlockChance" value="44"/>
    <PlayerStat stat="SpellBlockChance" value="28"/>
    <PlayerStat stat="SpellSuppressionChance" value="0"/>
    <PlayerStat stat="FireResist" value="88"/>
    <PlayerStat stat="FireResistOverCap" value="142"/>
    <PlayerStat stat="ColdResist" value="88"/>
    <PlayerStat stat="ColdResistOverCap" value="142"/>
    <PlayerStat stat="LightningResist" value="88"/>
    <PlayerStat stat="LightningResistOverCap" value="142"/>
    <PlayerStat stat="ChaosResist" value="54"/>
    <PlayerStat stat="Str" value="318"/>
    <PlayerStat stat="Dex" value="112"/>
    <PlayerStat stat="Int" value="146"/>
    <PlayerStat stat="EffectiveMovementSpeedMod" value="1.48"/>
  </Build>
  <Tree activeSpec="1">
    <Spec title="Atlas Tank RF" treeVersion="3_25" nodes="1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119" masteryEffects="{1001,2001},{1002,2002},{1003,2003},{1004,2004},{1005,2005},{1006,2006}">
      <Sockets>
        <Socket nodeId="26725" itemId="16"/>
      </Sockets>
    </Spec>
  </Tree>
  <Skills activeSkillSet="1">
    <SkillSet id="1">
      <Skill slot="Body Armour" enabled="true" includeInFullDPS="true" label="Righteous Fire">
        <Gem nameSpec="Righteous Fire" level="21" quality="20" enabled="true"/>
        <Gem nameSpec="Elemental Focus" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Burning Damage" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Efficacy" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Lifetap" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Swift Affliction" level="20" quality="20" enabled="true"/>
      </Skill>
      <Skill slot="Helmet" enabled="true" includeInFullDPS="true" label="Boss Fire Trap">
        <Gem nameSpec="Fire Trap" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Trap and Mine Damage" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Lifetap" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Swift Affliction" level="20" quality="20" enabled="true"/>
      </Skill>
      <Skill slot="Weapon 1" enabled="true" label="Auras">
        <Gem nameSpec="Purity of Fire" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Determination" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Malevolence" level="20" quality="0" enabled="true"/>
      </Skill>
      <Skill slot="Gloves" enabled="true" label="Movement &amp; Curse">
        <Gem nameSpec="Shield Charge" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Faster Attacks" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Lifetap" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Flammability" level="20" quality="20" enabled="true"/>
      </Skill>
      <Skill slot="Boots" enabled="true" label="Guard &amp; Utility">
        <Gem nameSpec="Frostblink" level="20" quality="0" enabled="true"/>
        <Gem nameSpec="Enduring Cry" level="20" quality="20" enabled="true"/>
        <Gem nameSpec="Molten Shell" level="10" quality="0" enabled="true"/>
        <Gem nameSpec="Cast when Damage Taken" level="1" quality="0" enabled="true"/>
      </Skill>
    </SkillSet>
  </Skills>
  <Items activeItemSet="1">
    <Item id="1">
Rarity: RARE
Ember Sceptre
Opal Sceptre
Quality: 20
Sockets: R-R-B
Item Level: 82
Implicits: 1
40% increased Elemental Damage
+1 to Level of all Fire Spell Skill Gems
+18% to Fire Damage over Time Multiplier
44% increased Fire Damage
{crafted}19% increased Fire Damage over Time Multiplier
    </Item>
    <Item id="2">
Rarity: RARE
Bastion Wall
Pinnacle Tower Shield
Quality: 20
Sockets: R-R-R
Item Level: 84
Implicits: 1
+28 to maximum Life
+112 to maximum Life
+3% to maximum Fire Resistance
+44% to Fire Resistance
Recover 4% of Life when you Block
{crafted}18% increased Armour
    </Item>
    <Item id="3">
Rarity: RARE
Crown of Cinders
Royal Burgonet
Elder Item
Quality: 20
Sockets: R-R-G-B
Item Level: 85
Implicits: 0
Socketed Gems are Supported by Level 18 Burning Damage
Socketed Gems are Supported by Level 18 Concentrated Effect
+84 to maximum Life
+38% to Fire Resistance
{crafted}+1 to Level of Socketed AoE Gems
    </Item>
    <Item id="4">
Rarity: UNIQUE
Cloak of Flame
Scholar's Robe
Quality: 20
Sockets: R-R-B-B-G-R
Item Level: 82
Implicits: 0
+48% to Fire Resistance
40% of Physical Damage from Hits taken as Fire Damage
60% increased Ignite Duration on Enemies
    </Item>
    <Item id="5">
Rarity: RARE
Forge Mitts
Titan Gauntlets
Searing Exarch Item
Eater of Worlds Item
Quality: 20
Sockets: R-R-G-B
Item Level: 84
Implicits: 2
Inflict Fire Exposure on Hit, applying -12% to Fire Resistance
+5% to Fire Damage over Time Multiplier
+92 to maximum Life
+42% to Fire Resistance
+28% to Chaos Resistance
{crafted}24% increased Damage during any Flask Effect
    </Item>
    <Item id="6">
Rarity: UNIQUE
Legacy of Fury
Wyrmscale Boots
Quality: 20
Sockets: R-R-B-R
Item Level: 84
Implicits: 0
260% increased Armour and Evasion
30% increased Movement Speed
Nearby Enemies are Scorched
35% increased Effect of Scorch
    </Item>
    <Item id="7">
Rarity: RARE
Ash Pendant
Marble Amulet
Item Level: 82
Implicits: 2
{crafted}Allocates Ash, Frost and Storm
Regenerate 1.4% of Life per second
+1 to Level of all Fire Skill Gems
+76 to maximum Life
+32 to Dexterity
+39% to Fire Resistance
    </Item>
    <Item id="8">
Rarity: UNIQUE
Pyre
Sapphire Ring
Item Level: 80
Implicits: 1
+26% to Cold Resistance
+32% to Fire Resistance
74% increased Burning Damage
10% increased Light Radius
Ignited Enemies you hit are destroyed on Kill
    </Item>
    <Item id="9">
Rarity: RARE
Grim Loop
Amethyst Ring
Item Level: 84
Implicits: 1
+22% to Chaos Resistance
+68 to maximum Life
+44% to Fire Resistance
+24% to Chaos Resistance
Regenerate 42 Life per second
{crafted}-7 to Total Mana Cost of Non-Channelling Skills
    </Item>
    <Item id="10">
Rarity: UNIQUE
Immortal Flesh
Leather Belt
Item Level: 81
Implicits: 1
+38 to maximum Life
+118 to maximum Life
Regenerate 312 Life per second
-18% to all Elemental Resistances
+550 to Armour
    </Item>
    <Item id="11">
Rarity: MAGIC
Catalysed Divine Life Flask of Sealing
Quality: 20
Implicits: 0
Grants Immunity to Bleeding for 8 seconds if used while Bleeding
    </Item>
    <Item id="12">
Rarity: MAGIC
Flagellant's Ruby Flask of the Armadillo
Quality: 20
Implicits: 0
Gain 3 Charges when you are Hit by an Enemy
55% increased Armour during Effect
    </Item>
    <Item id="13">
Rarity: MAGIC
Flagellant's Granite Flask of the Lynx
Quality: 20
Implicits: 0
Gain 3 Charges when you are Hit by an Enemy
14% increased Movement Speed during Effect
    </Item>
    <Item id="14">
Rarity: MAGIC
Flagellant's Quicksilver Flask of Regeneration
Quality: 20
Implicits: 0
Gain 3 Charges when you are Hit by an Enemy
Regenerate 3% of Life per second during Effect
    </Item>
    <Item id="15">
Rarity: MAGIC
Flagellant's Amethyst Flask of the Dove
Quality: 20
Implicits: 0
Gain 3 Charges when you are Hit by an Enemy
52% reduced Effect of Curses on you during Effect
    </Item>
    <Item id="16">
Rarity: RARE
Bramble Heart
Crimson Jewel
Item Level: 83
Implicits: 0
7% increased maximum Life
+8% to Fire Damage over Time Multiplier
+12% to Fire Resistance
    </Item>
    <ItemSet id="1">
      <Slot name="Weapon 1" itemId="1"/>
      <Slot name="Weapon 2" itemId="2"/>
      <Slot name="Helmet" itemId="3"/>
      <Slot name="Body Armour" itemId="4"/>
      <Slot name="Gloves" itemId="5"/>
      <Slot name="Boots" itemId="6"/>
      <Slot name="Amulet" itemId="7"/>
      <Slot name="Ring 1" itemId="8"/>
      <Slot name="Ring 2" itemId="9"/>
      <Slot name="Belt" itemId="10"/>
      <Slot name="Flask 1" itemId="11"/>
      <Slot name="Flask 2" itemId="12"/>
      <Slot name="Flask 3" itemId="13"/>
      <Slot name="Flask 4" itemId="14"/>
      <Slot name="Flask 5" itemId="15"/>
    </ItemSet>
  </Items>
  <Config activeConfigSet="1">
    <ConfigSet id="1">
      <Input name="enemyIsBoss" string="Pinnacle"/>
      <Input name="useEnduranceCharges" boolean="true"/>
      <Input name="conditionStationary" boolean="true"/>
      <Input name="conditionEnemyCoveredInAsh" boolean="true"/>
      <Input name="conditionUsingFlask" boolean="true"/>
    </ConfigSet>
  </Config>
  <Notes>RF Chieftain для спокойного фарма карт и Harbinger/Expedition. Нужна помощь с разгоном урона по боссам (Fire Trap) без потери танковости.</Notes>
</PathOfBuilding>`,
};
