/**
 * Aura Dashboard · Core Contract Types
 */

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends Record<string, any>
      ? DeepPartial<T[K]>
      : T[K];
};

export type LightPreset = 'high-contrast' | 'claude-desktop-purewhite' | 'default' | string;
export type DarkPreset = 'claude-dark' | 'vintage-dark' | 'default' | string;

export interface PresetConfig {
  light: LightPreset;
  dark: DarkPreset;
}

export interface ComposerConfig {
  waxSeal: boolean;
  collinear: boolean;
  hideArrows: boolean;
}

export interface TypographyConfig {
  primarySans: string;
  customPrimarySans: string;
  fallbackSans: string;
  customFallbackSans: string;
  mono: string;
  customMono: string;
  fontSize: number;
}

export interface TelemetryConfig {
  enabled: boolean;
  interval: number;
}

export interface ModulesConfig {
  deadlockHealer: boolean;
  customCss: boolean;
  customJs: boolean;
  activitySummary: boolean;
  autoOpenOverview: boolean;
}

export interface ResolvedRuntimeModules extends ModulesConfig {
  metrics: boolean;
  composerWaxSeal: boolean;
  composerCollinear: boolean;
  composerHideArrows: boolean;
}

export type ReleaseChannelOption = 'stable' | 'dev' | 'dogfood' | 'internal' | 'canary';
export type HostVariantOption = 'default' | 'antigravity-ide';

export interface AdvancedConfig {
  labsDeveloperMode: boolean;
  releaseChannel: ReleaseChannelOption;
  isByoa: boolean;
  cde: boolean;
  isEnterpriseDisabled: boolean;
  hostVariant: HostVariantOption;
  enableMicrophone: boolean;
  experimentalFlags: Record<string, boolean>;
}

export type TitlebarActionId = 'browser' | 'sideQuestion' | 'plugins' | 'files';

export interface TitlebarQuickActionsConfig {
  enabled: Record<TitlebarActionId, boolean>;
  order: TitlebarActionId[];
}

export interface SelectorsConfig {
  inputBoxId: string;
  branchPillInBox: string;
  homeGreeting: string;
}

export type HostLocale =
  | 'en'
  | 'zh-CN'
  | 'zh-TW'
  | 'ja'
  | 'ko'
  | 'fr'
  | 'de'
  | 'it'
  | 'es'
  | 'pt-BR'
  | 'ru'
  | 'vi'
  | 'id'
  | 'th'
  | 'tr'
  | 'en-XA';

export type AuraLanguage = 'default' | HostLocale;
export type WidgetLocale = 'default' | 'zh-CN' | 'ja-JP' | 'ko-KR';

export interface AuraConfig {
  enabled: boolean;
  channel: 'auto' | 'light' | 'dark';
  language: AuraLanguage;
  presets: PresetConfig;
  composer: ComposerConfig;
  typography: TypographyConfig;
  telemetry: TelemetryConfig;
  modules: ModulesConfig;
  titlebar: TitlebarQuickActionsConfig;
  advanced: AdvancedConfig;
  themeVars: Record<string, string>;
  selectors: SelectorsConfig;
  allowedOrigins: string[];
}

export interface PanelConfigDTO {
  language: AuraConfig['language'];
  presets: PresetConfig;
  typography: TypographyConfig;
  composer: ComposerConfig;
  telemetry: TelemetryConfig;
  modules: ModulesConfig;
  titlebar: TitlebarQuickActionsConfig;
  advanced: AdvancedConfig;
}

export interface ConversationStepMetric {
  idx: number;
  inTok: number;
  outTok: number;
  cacheRead: number;
  ctx: number;
  thinkTok: number;
  respTok: number;
  ttft: number;
  stream: number;
  totDur: number;
}

export interface ConversationSummary {
  conversationId: string;
  title: string;
  stepCount: number;
  lastModifiedTime: string;
  projectId: string;
  agentName: string;
  workspaceUris: string;
  status: string;
  parentConversationId?: string;
  nestingDepth?: number;
}

export interface SubagentStatItem {
  agentName: string;
  runs: number;
  totalTokens: number;
  inputTok: number;
  outTok: number;
  cacheRead: number;
  thinkTok: number;
  requests: number;
}

export interface SubagentDailyStat {
  agentName: string;
  runs: number;
  inTok: number;
  outTok: number;
  cacheRead: number;
  cacheWrite?: number;
  thinkTok: number;
  requests: number;
  conversationIds: string[];
}

export interface SubagentBreakdownSummary {
  mainTokens: number;
  subagentTokens: number;
  mainRequests: number;
  subagentRequests: number;
  totalRuns: number;
  items: SubagentStatItem[];
}

export interface ToolStatItem {
  rawName: string;
  name: string;
  category: string;
  color: string;
  count: number;
  percentage: number;
}

export type AccountClientSource = 'app' | 'cli';
export type AccountSwitchTarget = AccountClientSource | 'both';

export interface AccountQuotaDTO {
  fiveHourTokens?: number;
  sevenDayTokens?: number;
  fiveHourCost?: number;
  sevenDayCost?: number;
  fiveHourUsed?: number;
  sevenDayUsed?: number;
  fiveHourUsedCost?: number;
  sevenDayUsedCost?: number;
  fiveHourFraction?: number;
  weeklyFraction?: number;
  activeGroupId?: string;
  status: 'calibrated' | 'calibrating';
  planName?: string;
  userTierName?: string;
}

export interface CliStatusLineQuotaEntry {
  remaining_fraction?: number;
  remaining_amount?: number;
  reset_time?: string;
  reset_in_seconds?: number;
  disabled?: boolean;
}

export interface QuotaIngestBucket {
  bucketId?: string;
  displayName?: string;
  window: '5h' | 'weekly' | string;
  remainingFraction: number;
  resetTime?: string;
}

export interface QuotaIngestGroup {
  displayName: string;
  description?: string;
  buckets: QuotaIngestBucket[];
}

export interface QuotaIngestPayload {
  source: AccountClientSource;
  email: string;
  planTier?: string;
  planDetails?: AccountPlanDetails;
  modelId?: string;
  activeGroupId?: string;
  groups?: QuotaIngestGroup[];
  quota?: Record<string, CliStatusLineQuotaEntry>;
  quotaSummary?: {
    response?: {
      groups?: Array<{
        displayName: string;
        description?: string;
        buckets?: Array<{
          bucketId: string;
          displayName: string;
          description?: string;
          window: '5h' | 'weekly' | string;
          remainingFraction: number;
          resetTime: string;
        }>;
      }>;
      description?: string;
    };
  };
  userStatus?: {
    userStatus?: {
      name?: string;
      email?: string;
      planStatus?: {
        planInfo?: {
          teamsTier?: string;
          planName?: string;
          monthlyPromptCredits?: number;
          monthlyFlowCredits?: number;
        };
      };
      userTier?: {
        id?: string;
        name?: string;
        description?: string;
      };
    };
  };
  timestamp?: number;
}

export interface LiveQuotaSourceSnapshot {
  source: AccountClientSource;
  email: string;
  planTier?: string;
  modelId?: string;
  updatedAt: number;
  summaryVersion: number;
  quotaSummary: QuotaIngestPayload['quotaSummary'];
  userStatus?: QuotaIngestPayload['userStatus'];
}

export interface QuotaIngestResult {
  accepted: boolean;
  changed: boolean;
  email: string | null;
  source: AccountClientSource;
}

export interface AccountItemDTO {
  email: string;
  displayName?: string;
  avatarUrl?: string;
  isPro?: boolean;
  planName?: string;
  userTierName?: string;
  savedAt: number;
  lastUsedAt: number;
  isCurrent: boolean;
  activeClients?: AccountClientSource[];
  hasCredential?: boolean;
  quota?: AccountQuotaDTO;
}

export interface AccountsVaultPayload {
  currentEmail: string | null;
  appCurrentEmail?: string | null;
  cliCurrentEmail?: string | null;
  runtimeSource?: AccountClientSource;
  switchingSupported?: boolean;
  accounts: AccountItemDTO[];
}
export type HarnessId = string;

export interface HarnessDescriptor {
  id: HarnessId;
  displayName: string;
  shortLabel?: string;
  kind: 'ide' | 'cli' | 'agent' | 'other';
  available: boolean;
  dataDir?: string;
  supportsAccountTracking?: boolean;
  supportsSubagents?: boolean;
  supportsContextBreakdown?: boolean;
}

export interface AccountTimelineEntry {
  account: string;
  start: number; // Unix timestamp in seconds
  end: number | null; // null if currently active
  source?: AccountClientSource;
}

export interface AccountPlanDetails {
  planName?: string;
  teamsTier?: string;
  monthlyPromptCredits?: number;
  monthlyFlowCredits?: number;
  userTierId?: string;
  userTierName?: string;
}

export interface CalibrationSnapshot {
  timestamp: number;
  dateKey: string;
  fiveHourCost?: number;
  fiveHourTokens?: number;
  sevenDayCost?: number;
  sevenDayTokens?: number;
  userTier?: string;
  planName?: string;
  deltaCost: number;
  deltaTokens: number;
  deltaQ5h?: number;
  deltaQWeekly?: number;
  groupName?: string;
}

export interface QuotaWindowTransition {
  timestamp: number;
  account: string;
  windowType: '5h' | 'weekly';
  prevFraction: number;
  currFraction: number;
  deltaFraction: number;
  deltaTokens: number;
  deltaCost?: number;
  measuredCapacityTokens: number;
  measuredCapacityCost?: number;
  groupName?: string;
  modelFamily?: string;
  resetTime?: string;
}

export interface QuotaCycleObservation {
  cycleKey: string;
  windowType: '5h' | 'weekly';
  groupName?: string;
  resetTime: string;
  timestamp: number;
  anchorFraction: number;
  currFraction: number;
  usedFraction: number;
  usedTokens: number;
  usedCost?: number;
  measuredCapacityTokens: number;
  measuredCapacityCost?: number;
  modelFamily?: string;
}

export interface AccountQuotaCapacity {
  fiveHourTokens?: number;
  sevenDayTokens?: number;
  fiveHourCost?: number;
  sevenDayCost?: number;
  fiveHourUsed?: number;
  sevenDayUsed?: number;
  fiveHourUsedCost?: number;
  sevenDayUsedCost?: number;
  fiveHourFraction?: number;
  weeklyFraction?: number;
  activeGroupId?: string;
  status: 'calibrated' | 'calibrating';
  userTier?: string;
  planName?: string;
  planDetails?: AccountPlanDetails;
  history?: CalibrationSnapshot[];
  recentTransitions?: QuotaWindowTransition[];
  recentCycles?: QuotaCycleObservation[];
}

export interface AccountTokenStat {
  account: string;
  totalTokens: number;
  cost?: number;
  inputTok: number;
  outTok: number;
  cacheRead: number;
  thinkTok: number;
  requests: number;
  conversationCount: number;
  isCurrent?: boolean;
  activeClients?: AccountClientSource[];
  isUntracked?: boolean;
  userTier?: string;
  planName?: string;
  planDetails?: AccountPlanDetails;
  quotaCapacity?: AccountQuotaCapacity;
}

export interface AccountDailyStat {
  account: string;
  cost?: number;
  inTok: number;
  outTok: number;
  cacheRead: number;
  cacheWrite?: number;
  thinkTok: number;
  requests: number;
  conversationIds: string[];
}

export interface AccountHourlyStat {
  account: string;
  cost?: number;
  inTok: number;
  outTok: number;
  cacheRead: number;
  cacheWrite?: number;
  thinkTok: number;
  requests: number;
}

export interface ModelTokenStat {
  modelId: string;
  modelName: string;
  totalTokens: number;
  inputTok: number;
  outTok: number;
  cacheRead: number;
  thinkTok: number;
  requests: number;
  avgTps: number;
  avgTtft: number;
}

export interface ProjectStatItem {
  projectKey: string;
  name: string;
  fullPath: string;
  displayPath: string;
  badgeText?: string;
  isWorkspace: boolean;
  conversationCount: number;
  tokenCount: number;
  inputTok: number;
  outTok: number;
  cacheRead: number;
  requests: number;
}

export interface ProjectDailyStat {
  projectKey: string;
  name: string;
  fullPath: string;
  displayPath: string;
  badgeText?: string;
  isWorkspace: boolean;
  inTok: number;
  outTok: number;
  cacheRead: number;
  requests: number;
  conversationIds: string[];
}

export interface SessionProjectMeta {
  projectKey: string;
  name: string;
  fullPath: string;
  displayPath: string;
  badgeText?: string;
  isWorkspace: boolean;
}

export interface TimedSpeedSample {
  ts: number;
  modelId: string;
  modelName: string;
  effOutTok: number;
  effSec: number;
}

export interface SessionSpeedModelStat {
  modelId: string;
  modelName: string;
  effOutTok: number;
  effSec: number;
  requests: number;
}

export interface SessionSpeedSlot {
  bucketStartSec: number;
  models: Record<string, SessionSpeedModelStat>;
}

export interface SessionSpeedTimeline {
  bucketSizeSec: number;
  slots: SessionSpeedSlot[];
}

export interface SessionAnalyticsData {
  cascadeId: string;
  project?: SessionProjectMeta;
  totalTokens: {
    input: number;
    output: number;
    cacheRead: number;
    thinking: number;
    total: number;
  };
  totalRequests: number;
  sessionTurns?: number;
  cacheEfficiency: number;
  avgTtft: number;
  avgTokPerSec: number;
  p50TokPerSec?: number;
  e2eTokPerSec?: number;
  avgTurnLatency?: number;
  steps: ConversationStepMetric[];
  models?: ModelTokenStat[];
  accounts?: AccountTokenStat[];
  tools?: ToolStatItem[];
  subagents?: SubagentBreakdownSummary;
  speedTimeline?: SessionSpeedTimeline;
}

export interface ModelDailyStat {
  modelId?: string;
  modelName?: string;
  inTok: number;
  outTok: number;
  cacheRead: number;
  cacheWrite?: number;
  thinkTok: number;
  streamSec: number;
  ttftSec: number;
  effOutTok?: number;
  effSec?: number;
  requests: number;
}

export interface TurnLatencySample {
  ts: number;
  ttft: number;
  totDur: number;
  stream: number;
  outTok: number;
  speed: number;
}

export interface RangePerfFields {
  effOutTok?: number;
  effSec?: number;
  ttftSum?: number;
  ttftCount?: number;
  turnDurSum?: number;
  validTurnCount?: number;
  tpsHist?: Record<string, number>;
}

export interface DailySeriesPoint extends RangePerfFields {
  date: string;
  inputTok: number;
  outTok: number;
  cacheRead: number;
  thinkTok?: number;
  requests: number;
  userTurns?: number;
  latencySamples?: TurnLatencySample[];
}

export interface HourlySeriesPoint extends RangePerfFields {
  hourKey: string; // YYYY-MM-DD HH:00
  inputTok: number;
  outTok: number;
  cacheRead: number;
  thinkTok?: number;
  requests: number;
  userTurns?: number;
}

export interface GlobalAnalyticsOverview {
  totalConversations: number;
  totalRequests: number;
  totalTokens: {
    input: number;
    output: number;
    cacheRead: number;
    thinking: number;
    total: number;
  };
  cacheEfficiency: number; // 0 - 100 percentage
  avgTtft: number; // in seconds
  avgTokPerSec: number; // tokens/second (weighted unified capsule speed)
  p50TokPerSec?: number; // tokens/second (P50 median unified capsule speed)
  e2eTokPerSec?: number; // legacy alias mirroring p50TokPerSec
  avgTurnLatency?: number; // in seconds (average turn duration)
  topProjects: Array<{ projectId: string; conversationCount: number; tokenCount: number }>;
  projects?: ProjectStatItem[];
  dailyProjectStats?: Record<string, Record<string, ProjectDailyStat>>;
  timeRangeSeries: DailySeriesPoint[];
  hourlySeries?: HourlySeriesPoint[];
  modelDistribution: ModelTokenStat[];
  dailyModelStats: Record<string, Record<string, ModelDailyStat>>;
  hourlyModelStats?: Record<string, Record<string, ModelDailyStat>>;
  toolDistribution: ToolStatItem[];
  dailyToolStats: Record<string, Record<string, number>>;
  subagentDistribution?: SubagentStatItem[];
  dailySubagentStats?: Record<string, Record<string, SubagentDailyStat>>;
  accountDistribution?: AccountTokenStat[];
  dailyAccountStats?: Record<string, Record<string, AccountDailyStat>>;
  hourlyAccountStats?: Record<string, Record<string, AccountHourlyStat>>;
  sources?: Array<{
    source: HarnessId;
    label: string;
    requests: number;
    conversations: number;
    totalTokens: number;
  }>;
}

export interface ContextBreakdownSubItem {
  name: string;
  tokens: number;
  detail?: string;
}

export type ContextCategoryKey =
  | 'mcp_tools'
  | 'system_tools'
  | 'system_prompt'
  | 'memory_files'
  | 'skills'
  | 'custom_agents'
  | 'plugins'
  | 'chat_messages'
  | 'other';

export interface ContextBreakdownCategory {
  id: number;
  key: ContextCategoryKey;
  label: string;
  tokens: number;
  pct: number;
  items: ContextBreakdownSubItem[];
}

export interface ContextBreakdownData {
  usedTokens: number;
  limitTokens: number;
  freeTokens: number;
  usedPct: number;
  categories: ContextBreakdownCategory[];
  loadedSkills: string[];
  loadedMcpServers: string[];
  loadedAgents: string[];
}

export interface CacheHealthSummary {
  hits: number[];
  tiers: Array<'neutral' | 'healthy' | 'degraded' | 'break'>;
  turnCount: number;
  breakCount: number;
}

export interface LiveMetricsPayload {
  cascadeId: string;
  hasData: boolean;
  sig?: string;
  displayTps?: number;
  ttft?: number;
  ctxTok?: number;
  ctxPct?: number;
  outTok?: number;
  inlineHtml?: string;
  tooltipHtml?: string;
  contextInlineHtml?: string;
  contextTooltipHtml?: string;
  contextBreakdown?: ContextBreakdownData;
  cacheHealth?: CacheHealthSummary;
  sessionCacheHitPct?: number;
  lastCacheHitPct?: number;
}

export interface BootPayload {
  version: string;
  platform: string;
  homeDir?: string;
  pluginLogos?: Record<string, string>;
  enabled: boolean;
  language: AuraConfig['language'];
  themeMode?: 'light' | 'dark' | 'auto';
  preset: string;
  presets: PresetConfig;
  cssText: string;
  customCss: string;
  themeVars: Record<string, string>;
  advanced: AdvancedConfig;
  modules: ResolvedRuntimeModules;
  selectors: SelectorsConfig;
  config: AuraConfig;
  customJs: string;
}

export interface EmbeddedAssets {
  panelHtml: string;
  panelCss: string;
  panelJs: string;
  coreThemeCss: string;
  coreRuntimeJs: string;
  webHtml?: string;
  webCss?: string;
  webJs?: string;
}

export interface SidecarStatusResponse {
  connected: boolean;
  standalone?: boolean;
  targetCount: number;
  cdpPort: number | null;
  patchVersion: string;
  cssLength: number;
  preset: string;
  modules: ResolvedRuntimeModules;
  metrics: LiveMetricsPayload | null;
  activeCascadeId?: string;
  analyticsRevision?: number;
  harnesses?: HarnessDescriptor[];
  hostHealState?: {
    mode?: 'relaunch';
    status?: 'ready' | 'relaunched' | 'cooldown' | 'skipped' | 'error';
    healed: boolean;
    alreadyPatched: boolean;
    needsRestart: boolean;
    reason?: string;
    error?: string;
  };
}

export interface SidecarBridge {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  conversationId?: string | null;
  getWorkspaceUris?: () => Promise<string[]>;
  onWorkspaceChange?: (listener: (uris: string[]) => void) => () => void;
  agent?: {
    sendMessage?: (message: string, conversationId?: string) => Promise<void>;
    startConversation?: (message: string) => Promise<string>;
    getConversationMetadata?: (conversationId: string) => Promise<unknown>;
  };
  ui?: {
    toggleAuxPane?: (options?: { open?: boolean }) => void;
    toggleConversation?: (conversationId: string) => void;
  };
}

export interface RequestToolBadge {
  rawName: string;
  name: string;
  category: string;
  color: string;
}

export interface RequestRecordItem {
  id: number;
  requestId: string;
  conversationId: string;
  conversationTitle: string;
  parentConversationId: string;
  isSubagent: boolean;
  agentName: string;
  source: HarnessId;
  projectKey: string;
  projectName: string;
  stepIdx: number;
  genSeq: number;
  userTurnIdx: number;
  ts: number;
  dateKey: string;
  hourKey: string;
  account: string;
  modelId: string;
  modelName: string;
  inTok: number;
  outTok: number;
  cacheRead: number;
  cacheWrite?: number;
  thinkTok: number;
  respTok: number;
  ctx: number;
  ctxLimit: number;
  ctxPct: number;
  ttftSec: number;
  streamSec: number;
  totDur: number;
  tps: number;
  effOutTok: number;
  effSec: number;
  costUsd: number;
  cacheHitPct: number | null;
  cacheTier: 'neutral' | 'healthy' | 'degraded' | 'break';
  isCacheBreak: boolean;
  toolCount: number;
  tools: RequestToolBadge[];
}

export type RequestSortBy =
  | 'ts'
  | 'tot_dur'
  | 'ttft_sec'
  | 'cost_usd'
  | 'ctx_pct'
  | 'tps'
  | 'in_tok'
  | 'out_tok';
export type RequestSortDir = 'asc' | 'desc';

export interface RequestsQueryParams {
  startTs?: number;
  endTs?: number;
  modelId?: string;
  account?: string;
  projectKey?: string;
  conversationId?: string;
  source?: HarnessId;
  cacheTier?: 'neutral' | 'healthy' | 'degraded' | 'break' | 'issues';
  minTtft?: number;
  minTotDur?: number;
  search?: string;
  sortBy?: RequestSortBy;
  sortDir?: RequestSortDir;
  cursor?: string;
  page?: number;
  pageSize?: number;
}

export interface RequestsQuerySummary {
  totalRequests: number;
  totalInputTok: number;
  totalOutputTok: number;
  totalCacheRead: number;
  totalThinkTok: number;
  totalTokens: number;
  totalCostUsd: number;
  avgTtftSec: number;
  avgTotDurSec: number;
  weightedTps: number;
  cacheEfficiency: number;
  breakCount: number;
  degradedCount: number;
}

export interface RequestsChartPoint {
  bucketStartTs: number;
  requests: number;
  tokens: number;
  costUsd: number;
  avgTtftSec: number;
  avgTotDurSec: number;
  weightedTps: number;
  cacheEfficiency: number;
  breakCount: number;
}

export interface RequestsFacetOptions {
  models: Array<{ modelId: string; modelName: string; count: number }>;
  accounts: Array<{ account: string; count: number }>;
  projects: Array<{ projectKey: string; projectName: string; count: number }>;
  sources?: Array<{ source: HarnessId; label?: string; count: number }>;
}

export interface RequestsQueryResponse {
  items: RequestRecordItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  nextCursor: string | null;
  hasMore: boolean;
  summary: RequestsQuerySummary;
  chartSeries: RequestsChartPoint[];
  facets: RequestsFacetOptions;
}

export interface ContextCategoryDelta {
  key: ContextCategoryKey;
  label: string;
  prevTokens: number;
  currTokens: number;
  deltaTokens: number;
}

export interface RequestNeighborStep {
  genSeq: number;
  stepIdx: number;
  ts: number;
  modelName: string;
  inTok: number;
  outTok: number;
  cacheRead: number;
  cacheHitPct: number | null;
  cacheTier: 'neutral' | 'healthy' | 'degraded' | 'break';
  ttftSec: number;
  totDur: number;
  tps: number;
}

export interface RequestDetailResponse {
  request: RequestRecordItem;
  contextBreakdown: ContextBreakdownData | null;
  prevContextBreakdown: ContextBreakdownData | null;
  contextDelta: ContextCategoryDelta[];
  cacheDiagnosis: {
    tier: 'neutral' | 'healthy' | 'degraded' | 'break';
    isCacheBreak: boolean;
    prevCacheHitPct: number | null;
    currCacheHitPct: number | null;
    prevCtx: number;
    currCtx: number;
    reasons: string[];
  };
  turnSteps: RequestNeighborStep[];
  sessionStats: {
    totalRequests: number;
    totalCostUsd: number;
    totalTokens: number;
  };
}

export interface SessionListItem {
  conversationId: string;
  title: string;
  parentConversationId: string;
  isSubagent: boolean;
  agentName: string;
  source: HarnessId;
  projectKey: string;
  projectName: string;
  lastModifiedTime: string;
  lastTs: number;
  requests: number;
  inTok: number;
  outTok: number;
  cacheRead: number;
  cacheWrite?: number;
  thinkTok: number;
  totalTokens: number;
  costUsd: number;
  avgTtftSec: number;
  weightedTps: number;
  cacheEfficiency: number;
  breakCount: number;
  subagentCount: number;
  models: string[];
}

export interface SessionsQueryResponse {
  items: SessionListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
  sources?: Array<{ source: HarnessId; label?: string; count: number }>;
}

export interface OfflineSnapshotManifest {
  generatedAt: number;
  totalRequestsIndexed: number;
  exportedRequests: number;
  chunkSize: number;
  chunks: Array<{
    file: string;
    index: number;
    count: number;
    minTs: number;
    maxTs: number;
  }>;
}

declare global {
  interface Window {
    sidecar: SidecarBridge;
  }
}
