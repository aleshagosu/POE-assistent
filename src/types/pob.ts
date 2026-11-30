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
  socketNodeId?: string;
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

export interface DecodedPassiveNode {
  id: string;
  name: string;
  kind: 'keystone' | 'notable' | 'ascendancy' | 'jewel' | 'small';
  ascendancyName?: string;
  stats: string[];
}

export interface DecodedMasteryEffect {
  nodeId: string;
  effectId: string;
  masteryName: string;
  stats: string[];
}

export interface DecodedTreeSummary {
  treeVersionUsed: string;
  totalMatchedNodes: number;
  keystones: DecodedPassiveNode[];
  ascendancyNodes: DecodedPassiveNode[];
  notables: DecodedPassiveNode[];
  masteries: DecodedMasteryEffect[];
  specialSmallNodes?: DecodedPassiveNode[];
  jewelSocketsCount: number;
}

export interface PassiveTreeLayoutNode {
  id: string;
  x: number;
  y: number;
  name: string;
  kind: 'keystone' | 'notable' | 'ascendancy' | 'mastery' | 'jewel' | 'small';
  ascendancyName?: string;
  stats: string[];
}

export interface PassiveTreeLayout {
  version: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  nodes: PassiveTreeLayoutNode[];
  edges: Array<[string, string]>;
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
  allocatedNodeIds?: string[];
  masteryPairs?: { nodeId: string; effectId: string }[];
  decodedTree?: DecodedTreeSummary;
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
  /** Compact zlib+base64 Path of Building share code for exact headless PoB simulations */
  pobCode?: string;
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

export interface DetailedCraftStep {
  stepNumber: number;
  title: string;
  instruction: string;
  currencyNeeded: string;
  estimatedOdds: string;
  warningOrTip?: string;
}

export interface CraftCurrencyItem {
  currency: string;
  quantity: string;
  estimatedCost: string;
  purpose: string;
}

export interface CraftItemResult {
  itemTitle: string;
  slot: string;
  estimatedCost: string;
  baseRecommendation?: string;
  overallSuccessOdds?: string;
  pobCustomItem: string;
  whyUpgrade: string;
  currencyShoppingList?: CraftCurrencyItem[];
  detailedSteps?: DetailedCraftStep[];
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
  geminiModel: string;
  ollamaUrl: string;
  ollamaModel: string;
  pobBuildsDir: string;
  pobEngineDir?: string;
  autoWatchBuilds: boolean;
  isElectron: boolean;
  hasServerGeminiKey: boolean;
  hasDesktopGeminiKey: boolean;
  hasPoeSessId?: boolean;
}

export interface GeminiTestResult {
  ok: boolean;
  latencyMs: number;
  workingModel?: string;
  availableModels?: { id: string; displayName: string }[];
  message: string;
  rawDetail?: string;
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

export type GameDataSyncState = 'up_to_date' | 'updated' | 'cached_offline' | 'error';

export interface GameDataSourceStatus {
  ok: boolean;
  status: GameDataSyncState;
  version: string;
  checkedAt: string;
  syncedAt?: string;
  itemCountLabel: string;
  detail: string;
}

export interface GameDataSyncStatus {
  overallStatus: GameDataSyncState;
  checkedAt: string;
  latencyMs: number;
  summaryMessage: string;
  pob: GameDataSourceStatus & {
    cachedTreeVersions: string[];
    latestCommitDate?: string;
  };
  repoe: GameDataSourceStatus & {
    gemsCount: number;
    modsCount: number;
    baseItemsCount: number;
    benchOptionsCount: number;
    essencesCount: number;
    fossilsCount: number;
    clusterJewelsCount: number;
    clusterNotablesCount: number;
  };
}

export type EconomyCategory =
  | 'Currency'
  | 'Thread'
  | 'Essence'
  | 'Fossil'
  | 'Fragment'
  | 'Astrolabe'
  | 'Omen'
  | 'Runegraft'
  | 'Tattoo'
  | 'Oil'
  | 'DeliriumOrb'
  | 'DivinationCard';

export interface EconomyLeagueInfo {
  name: string;
  displayName: string;
  url: string;
}

export interface CurrencyPriceEntry {
  id: string;
  name: string;
  category: string;
  image: string;
  chaosValue: number;
  divineValue: number;
  volumeChaos: number;
  change7d: number;
  sparkline: number[];
}

export interface EconomySnapshot {
  league: string;
  category: EconomyCategory;
  divineChaosRate: number;
  updatedAt: string;
  fromCache: boolean;
  items: CurrencyPriceEntry[];
}

export interface EconomyStatus {
  ok: boolean;
  league: string;
  leagues: EconomyLeagueInfo[];
  divineChaosRate: number;
  currencyCount: number;
  updatedAt: string;
  latencyMs: number;
  fromCache: boolean;
  summaryMessage: string;
  error?: string;
}

export interface StatImpactEstimate {
  dpsDelta: number;
  dpsPercent: number;
  ehpDelta: number;
  ehpPercent: number;
  lifeDelta: number;
  esDelta: number;
  physMaxHitDelta?: number;
  hasImpact: boolean;
  notes: string[];
  /** True when calculated by the real Path of Building LuaJIT engine instead of heuristic approximation */
  isExactPoB?: boolean;
  constraintWarnings?: string[];
}

export interface PoBConstraintViolation {
  severity: 'critical' | 'warning';
  code: string;
  message: string;
}

export interface PoBEngineStatus {
  available: boolean;
  running: boolean;
  syncing: boolean;
  luajitPath: string | null;
  luajitVersion?: string;
  pobSrcDir: string | null;
  pobSource: 'github_cache' | 'local_install' | 'custom' | 'missing';
  pobVersion?: string;
  treeVersion?: string;
  repoCommit?: string;
  bootMs?: number;
  lastError?: string;
  summaryMessage: string;
}

export interface PoBStatsDelta {
  dpsDelta: number;
  dpsPercent: number;
  ehpDelta: number;
  ehpPercent: number;
  lifeDelta: number;
  esDelta: number;
  physMaxHitDelta: number;
  fireResDelta: number;
  coldResDelta: number;
  lightningResDelta: number;
  chaosResDelta: number;
  strDelta: number;
  dexDelta: number;
  intDelta: number;
  manaUnreservedDelta: number;
  suppressionDelta: number;
  blockDelta: number;
}

export interface PoBItemSimulationResult {
  ok: boolean;
  pobVersion?: string;
  slotUsed: string;
  itemName?: string;
  itemBase?: string;
  elapsedMs: number;
  before: BuildStats;
  after: BuildStats;
  delta: PoBStatsDelta;
  violations: PoBConstraintViolation[];
  exportedPoBCode?: string;
  error?: string;
}

export interface PoBNodeSimulationResult {
  ok: boolean;
  pobVersion?: string;
  nodeId: string;
  nodeName: string;
  wasAllocated: boolean;
  pathLength: number;
  elapsedMs: number;
  before: BuildStats;
  after: BuildStats;
  delta: PoBStatsDelta;
  pathDelta?: PoBStatsDelta;
  violations: PoBConstraintViolation[];
  error?: string;
}

export type TradeStatusOption = 'securable' | 'available' | 'online' | 'any';

export interface TradeWeightFilter {
  id: string;
  label: string;
  weight: number;
  enabled: boolean;
  min?: number;
}

export interface TradeStatCatalogEntry {
  id: string;
  label: string;
  group: 'Защита' | 'Урон' | 'Миньоны' | 'Атрибуты и утилити';
}

export interface MarketUpgradeListing {
  id: string;
  name: string;
  baseType: string;
  rarity: ItemRarity;
  icon: string;
  itemLevel?: number;
  corrupted: boolean;
  priceAmount: number;
  priceCurrency: string;
  priceLabel: string;
  sellerAccount: string;
  indexedAt?: string;
  whisper?: string;
  implicits: string[];
  explicits: string[];
  craftedMods: string[];
  fracturedMods: string[];
  enchantMods: string[];
  weightedScore: number;
  impactDelta: StatImpactEstimate;
  pobCopyText: string;
}

export interface MarketSearchResponse {
  ok: boolean;
  liveMode: boolean;
  league: string;
  slot: string;
  tradeUrl: string;
  totalMatches?: number;
  listings: MarketUpgradeListing[];
  infoMessage?: string;
  error?: string;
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

