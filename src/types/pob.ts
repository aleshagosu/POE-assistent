export type ItemRarity = 'UNIQUE' | 'RARE' | 'MAGIC' | 'NORMAL' | 'RELIC';

export interface ParsedItem {
  id: string;
  slot: string;
  rarity: ItemRarity;
  name: string;
  baseType: string;
  itemLevel?: number;
  quality?: number;
  sockets?: string;
  implicits: string[];
  explicits: string[];
  craftedMods: string[];
  fracturedMods: string[];
  enchantMods: string[];
  corrupted: boolean;
  synthesised: boolean;
  influences: string[];
  rawText: string;
  pobCopyText: string;
}

export interface GemInfo {
  name: string;
  level: number;
  quality: number;
  enabled: boolean;
  isSupport: boolean;
  qualityId?: string;
}

export interface SkillGroup {
  id: number;
  slot: string;
  label: string;
  enabled: boolean;
  isMain: boolean;
  includeInFullDPS: boolean;
  gems: GemInfo[];
}

export interface ConfigInput {
  name: string;
  label: string;
  value: string | number | boolean;
}

export interface BuildStats {
  combinedDps: number;
  totalDps: number;
  fullDps: number;
  dotDps: number;
  igniteDps: number;
  poisonDps: number;
  bleedDps: number;
  averageDamage: number;
  attackCastRate: number;
  critChance: number;
  critMultiplier: number;
  hitChance: number;
  life: number;
  lifeUnreserved: number;
  lifeRegen: number;
  energyShield: number;
  mana: number;
  manaUnreserved: number;
  manaRegen: number;
  ward: number;
  totalEhp: number;
  physMaxHit: number;
  fireMaxHit: number;
  coldMaxHit: number;
  lightningMaxHit: number;
  chaosMaxHit: number;
  armour: number;
  evasion: number;
  physDamageReduction: number;
  evadeChance: number;
  blockChance: number;
  spellBlockChance: number;
  spellSuppression: number;
  fireRes: number;
  fireResOvercap: number;
  coldRes: number;
  coldResOvercap: number;
  lightningRes: number;
  lightningResOvercap: number;
  chaosRes: number;
  str: number;
  dex: number;
  int: number;
  movementSpeedMod: number;
}

export interface BuildDiagnostic {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: 'Защита' | 'Урон' | 'Экипировка' | 'Камни';
  title: string;
  detail: string;
  metric?: string;
}

export interface ParsedBuild {
  id: string;
  name: string;
  source: string;
  importedAt: string;
  level: number;
  className: string;
  ascendancy: string;
  mainSkillName: string;
  bandit: string;
  pantheonMajor: string;
  pantheonMinor: string;
  treeVersion: string;
  allocatedNodesCount: number;
  masteriesCount: number;
  isChaosInoculation?: boolean;
  keystones?: string[];
  stats: BuildStats;
  equipment: ParsedItem[];
  flasks: ParsedItem[];
  jewels: ParsedItem[];
  skills: SkillGroup[];
  config: ConfigInput[];
  notes: string;
  diagnostics: BuildDiagnostic[];
}

export interface UpgradeRecommendation {
  priority: number;
  slot: string;
  title: string;
  estimatedBudget: string;
  impactSummary: string;
  explanation: string;
  tradeSearchTips: string[];
  pobCustomItem?: string;
}

export interface AiAuditResult {
  summary: string;
  playstyleVerdict: string;
  offenseAnalysis: string;
  defenseAnalysis: string;
  upgrades: UpgradeRecommendation[];
  gemAndConfigTips: string[];
}

export interface CraftItemResult {
  itemTitle: string;
  slot: string;
  estimatedCost: string;
  pobCustomItem: string;
  whyUpgrade: string;
  craftingSteps: string[];
  tradeSearchFilters: string[];
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
}

export interface SampleBuildMeta {
  id: string;
  title: string;
  ascendancy: string;
  level: number;
  archetype: string;
  summary: string;
}

export type AiProvider = 'gemini' | 'ollama';

export interface AppSettingsPublic {
  provider: AiProvider;
  ollamaUrl: string;
  ollamaModel: string;
  pobBuildsDir: string;
  autoWatchBuilds: boolean;
  isElectron: boolean;
  hasServerGeminiKey: boolean;
  hasDesktopGeminiKey: boolean;
}

export interface LocalBuildFile {
  fileName: string;
  relativePath: string;
  displayName: string;
  modifiedAt: string;
  sizeBytes: number;
}

export interface OllamaModelInfo {
  name: string;
  sizeBytes: number;
  modifiedAt?: string;
  parameterSize?: string;
}

declare global {
  interface Window {
    exileForgeDesktop?: {
      isElectron: boolean;
      platform: string;
      selectBuildsFolder: () => Promise<string | null>;
    };
  }
}

