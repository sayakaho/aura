import path from 'node:path';
import {
  buildSessionOverviewSeries,
  CACHE_HEALTH_MAX_POINTS,
  classifyCacheHealthTiers,
  type CacheHealthTier
} from '../shared/cache-health';
import { resolveWidgetLocale } from '../shared/config-schema';
import {
  applyLiveContextTotals,
  CONTEXT_CATEGORY_COLORS
} from '../shared/context-meta';
import { escapeHtml, formatCompactNumber } from '../shared/format';
import { computeStepCostUsd, ModelPricingRegistry } from '../shared/pricing';
import { computeStepTps } from '../shared/tps';
import type {
  AuraConfig,
  CacheHealthSummary,
  ContextBreakdownData,
  ContextCategoryKey,
  LiveMetricsPayload,
  WidgetLocale
} from '../types';
import { UUID_RE } from './paths';
import {
  extractCompactionStepTokens,
  extractContextBreakdown,
  extractGenMetadataStep,
  getDbSignature,
  hasSqlite,
  openDb
} from './sqlite-proto';

const FALLBACK_CONTEXT_LIMIT_TOKENS = 256000;

export interface ParseConversationMetricsOptions {
  activeModel?: string;
  registry?: ModelPricingRegistry;
}

type ParsedMetricRow = ReturnType<typeof extractGenMetadataStep> & { idx: number };

interface MetricsCacheEntry {
  sig: string;
  language: WidgetLocale;
  activeModel: string;
  modelName: string;
  modelEnum: string;
  rawModelId: string;
  dbCtxLimit: number;
  contextLimitTokens: number;
  parsedRows?: ParsedMetricRow[];
  lastRowIdx?: number;
  payload: LiveMetricsPayload;
}

interface MetricsTooltipLocale {
  contextWindow: string;
  ttftLabel: string;
  totalDurShort: string;
  coarseInstructions: string;
  coarseTools: string;
  coarseConversation: string;
  coarseUsed: string;
  freeShort: string;
  sessionMeta: (turns: number, calls: number) => string;
  cacheLabel: string;
  cachePill: (rate: string) => string;
  cacheBreakPill: (rate: string) => string;
  chartTitle: (count: number) => string;
  streamHint: (streamTps: string, streamSec: string) => string;
  totalOutputShort: string;
  openSessionWeb: string;
  toggleOverviewHint: string;
  cacheBreakTag: string;
}

const MICRO_ICON_PATHS = {
  activity: '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
  arrowUpRight: '<path d="M7 17 17 7"/><path d="M7 7h10v10"/>',
  chevronRight: '<path d="m9 18 6-6-6-6"/>'
} as const;

function renderMicroIcon(
  kind: keyof typeof MICRO_ICON_PATHS,
  opts?: { className?: string; size?: number; label?: string }
): string {
  const cls = opts?.className ?? 'ag-tt-ico';
  const size = opts?.size ?? 11;
  const a11y = opts?.label
    ? `role="img" aria-label="${opts.label}"`
    : 'aria-hidden="true"';
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${MICRO_ICON_PATHS[kind]}</svg>`;
}

function renderContextRingSvg(pct: number, ctxClass: string, size = 12, strokeWidth = 2.2): string {
  const radius = 5.5;
  const circ = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, pct));
  const filled = ((clamped / 100) * circ).toFixed(2);
  return [
    `<svg class="ag-pill-ring ${ctxClass}" width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true">`,
    `<circle class="ag-ring-track" cx="8" cy="8" r="${radius}" fill="none" stroke-width="${strokeWidth}"/>`,
    `<circle class="ag-ring-fill" cx="8" cy="8" r="${radius}" fill="none" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-dasharray="${filled} ${circ.toFixed(2)}" transform="rotate(-90 8 8)"/>`,
    `</svg>`
  ].join('');
}

function formatUsdCompact(costUsd: number): string {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return '$0.00';
  if (costUsd < 0.01) return '<$0.01';
  if (costUsd >= 10) return `$${costUsd.toFixed(1)}`;
  return `$${costUsd.toFixed(2)}`;
}

const METRICS_I18N: Record<WidgetLocale, MetricsTooltipLocale> = {
  default: {
    contextWindow: 'Context window',
    ttftLabel: 'TTFT',
    totalDurShort: 'Total',
    coarseInstructions: 'Instructions & rules',
    coarseTools: 'Tools & extensions',
    coarseConversation: 'Conversation',
    coarseUsed: 'Used',
    freeShort: 'Free',
    sessionMeta: (turns, calls) =>
      `${turns} ${turns === 1 ? 'turn' : 'turns'} · ${calls} ${calls === 1 ? 'call' : 'calls'}`,
    cacheLabel: 'Cache',
    cachePill: (rate) => `Cache ${rate}%`,
    cacheBreakPill: (rate) => `Break · ${rate}%`,
    chartTitle: (count) => `Last ${count} · Out`,
    streamHint: (streamTps, streamSec) => `Stream ${streamTps} t/s · Gen ${streamSec}s`,
    totalOutputShort: 'Out',
    openSessionWeb: 'Open Session in Web',
    toggleOverviewHint: 'Toggle Overview context breakdown',
    cacheBreakTag: 'Break'
  },
  'zh-CN': {
    contextWindow: '上下文窗口',
    ttftLabel: '首字',
    totalDurShort: '总计',
    coarseInstructions: '指令与规则',
    coarseTools: '工具与扩展',
    coarseConversation: '对话消息',
    coarseUsed: '已使用',
    freeShort: '剩余',
    sessionMeta: (turns, calls) => `${turns} 轮 · ${calls} 调用`,
    cacheLabel: '缓存',
    cachePill: (rate) => `Cache ${rate}%`,
    cacheBreakPill: (rate) => `缓存失效 · ${rate}%`,
    chartTitle: (count) => `近 ${count} 步 · 输出`,
    streamHint: (streamTps, streamSec) => `流式 ${streamTps} t/s · 生成 ${streamSec}s`,
    totalOutputShort: '总出',
    openSessionWeb: '前往 Web 端查看会话',
    toggleOverviewHint: '展开或收起 Overview 面板',
    cacheBreakTag: '缓存失效'
  },
  'ja-JP': {
    contextWindow: 'コンテキストウィンドウ',
    ttftLabel: 'TTFT',
    totalDurShort: '合計',
    coarseInstructions: '指示・ルール',
    coarseTools: 'ツール・拡張',
    coarseConversation: '会話',
    coarseUsed: '使用済み',
    freeShort: '空き',
    sessionMeta: (turns, calls) => `${turns} ターン · ${calls} 回`,
    cacheLabel: 'キャッシュ',
    cachePill: (rate) => `Cache ${rate}%`,
    cacheBreakPill: (rate) => `破棄 · ${rate}%`,
    chartTitle: (count) => `直近 ${count} 歩 · 出力`,
    streamHint: (streamTps, streamSec) => `生成 ${streamTps} t/s · ${streamSec}s`,
    totalOutputShort: '総出力',
    openSessionWeb: 'Web でセッションを開く',
    toggleOverviewHint: 'Overview パネルを開閉',
    cacheBreakTag: '破損'
  },
  'ko-KR': {
    contextWindow: '컨텍스트 창',
    ttftLabel: 'TTFT',
    totalDurShort: '총',
    coarseInstructions: '지침 및 규칙',
    coarseTools: '도구 및 확장',
    coarseConversation: '대화',
    coarseUsed: '사용됨',
    freeShort: '여유',
    sessionMeta: (turns, calls) => `${turns}턴 · ${calls}회`,
    cacheLabel: '캐시',
    cachePill: (rate) => `Cache ${rate}%`,
    cacheBreakPill: (rate) => `무효화 · ${rate}%`,
    chartTitle: (count) => `최근 ${count}단계 · 출력`,
    streamHint: (streamTps, streamSec) => `스트림 ${streamTps} t/s · ${streamSec}s`,
    totalOutputShort: '총출력',
    openSessionWeb: 'Web에서 세션 열기',
    toggleOverviewHint: 'Overview 패널 열기/닫기',
    cacheBreakTag: '무효화'
  }
};

function formatRatioPct(part: number, total: number): string {
  if (!total || total <= 0 || !Number.isFinite(part) || part <= 0) return '0%';
  const pct = (part / total) * 100;
  if (pct < 0.1) return '<0.1%';
  const fixed = pct.toFixed(1);
  return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`;
}

const MAX_TOOLTIP_BAR_SLOTS = 16;

interface TelemetryBarSample {
  stepNumber: number;
  outTok: number;
  e2eTps: number;
  cacheHitPct: number | null;
  tier: CacheHealthTier;
  isLatest: boolean;
}

function buildTimelineSegmentWidths(ttftSec: number, streamSec: number, totDur: number): [string, string] {
  const wait = Math.max(0, ttftSec);
  const gen = Math.max(0, streamSec);
  const total = totDur > 0 ? totDur : wait + gen;
  if (total <= 0) return ['0', '0'];
  const waitPct = Math.min(100, Math.max(0, (wait / total) * 100));
  const genPct = Math.min(100, Math.max(0, 100 - waitPct));
  return [waitPct.toFixed(1), genPct.toFixed(1)];
}

function formatBarReadout(sample: TelemetryBarSample): string {
  const hitPart = sample.cacheHitPct !== null ? ` · ${Math.round(sample.cacheHitPct)}%` : '';
  return `#${sample.stepNumber} <b>${formatCompactNumber(sample.outTok, 1)}</b>${hitPart}`;
}

function buildRecentStepBarsSvg(samples: TelemetryBarSample[]): string {
  const width = 252;
  const height = 24;
  const baselineY = 24;
  const maxBarH = 22;
  const gap = 3;
  const barW = (width - gap * (MAX_TOOLTIP_BAR_SLOTS - 1)) / MAX_TOOLTIP_BAR_SLOTS;
  const maxOut = Math.max(...samples.map((s) => s.outTok), 1);

  const barsHtml = samples
    .map((sample, idx) => {
      const h = sample.outTok > 0 ? Math.max(3, Math.round((sample.outTok / maxOut) * maxBarH)) : 2;
      const x = idx * (barW + gap);
      const y = baselineY - h;
      const hitLeft = idx === 0 ? 0 : x - gap / 2;
      const hitRight = Math.min(width, x + barW + gap / 2);
      const hitW = Math.max(barW, hitRight - hitLeft);
      const hitTitle = sample.cacheHitPct !== null ? ` · Cache ${sample.cacheHitPct.toFixed(1)}%` : '';
      const titleText = `#${sample.stepNumber} · Out ${formatCompactNumber(sample.outTok, 1)} · E2E ${sample.e2eTps.toFixed(1)} t/s${hitTitle}`;
      const cls = `ag-pop-svg-bar is-${sample.tier}${sample.isLatest ? ' is-latest' : ''}`;
      return [
        `<g class="ag-pop-svg-col" data-ag-bar-readout="${escapeHtml(formatBarReadout(sample))}">`,
        `<title>${escapeHtml(titleText)}</title>`,
        `<rect class="ag-pop-svg-hit" x="${hitLeft.toFixed(2)}" y="0" width="${hitW.toFixed(2)}" height="${height}" rx="2"/>`,
        `<rect class="${cls}" x="${x.toFixed(2)}" y="${y}" width="${barW.toFixed(2)}" height="${h}" rx="1.75"/>`,
        `</g>`
      ].join('');
    })
    .join('');

  return [
    `<svg class="ag-pop-svg-chart" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Output tokens &amp; Cache">`,
    barsHtml,
    `</svg>`
  ].join('');
}

function buildTelemetryCardHtml(opts: {
  t: MetricsTooltipLocale;
  e2eTps: number;
  streamTps: number;
  totDur: number;
  ttftSec: number;
  streamSec: number;
  userStepsCount: number;
  totalCalls: number;
  totalOut: number;
  totalCostUsd: number;
  lastCacheRate: string;
  latestIsBreak: boolean;
  barSamples: TelemetryBarSample[];
  icoArrow: string;
}): string {
  const {
    t,
    e2eTps,
    streamTps,
    totDur,
    ttftSec,
    streamSec,
    userStepsCount,
    totalCalls,
    totalOut,
    totalCostUsd,
    lastCacheRate,
    latestIsBreak,
    barSamples,
    icoArrow
  } = opts;

  const cachePillHtml = latestIsBreak
    ? `<span class="ag-pop-status is-crit"><i class="ag-pop-dot"></i><span>${t.cacheBreakPill(lastCacheRate)}</span></span>`
    : `<span class="ag-pop-status is-ok"><i class="ag-pop-dot"></i><span>${t.cachePill(lastCacheRate)}</span></span>`;

  const speedHint =
    streamTps > 0 ? t.streamHint(streamTps.toFixed(1), streamSec.toFixed(2)) : '';
  const speedTitleAttr = speedHint ? ` title="${escapeHtml(speedHint)}"` : '';
  const [waitPctW, genPctW] = buildTimelineSegmentWidths(ttftSec, streamSec, totDur);

  const latestSample = barSamples[barSamples.length - 1];
  const defaultReadout = latestSample ? formatBarReadout(latestSample) : '';
  const chartSvgHtml = barSamples.length > 0 ? buildRecentStepBarsSvg(barSamples) : '';

  return [
    `<div class="ag-pop-hdr">`,
    `<span class="ag-pop-speed"${speedTitleAttr}><span class="ag-pop-stat-val">${e2eTps.toFixed(1)}</span><span class="ag-pop-stat-unit">E2E t/s</span></span>`,
    `<span class="ag-pop-hdr-right">${cachePillHtml}<button type="button" class="ag-pop-web-btn" data-ag-tt-action="open-web" title="${escapeHtml(t.openSessionWeb)}" aria-label="${escapeHtml(t.openSessionWeb)}">${icoArrow}</button></span>`,
    `</div>`,
    `<div class="ag-pop-timeline">`,
    `<div class="ag-pop-timebar"><span class="ag-pop-wait" style="width:${waitPctW}%"></span><span class="ag-pop-genbar" style="width:${genPctW}%"></span></div>`,
    `<div class="ag-pop-times"><span>${t.ttftLabel} <b>${ttftSec.toFixed(2)}s</b></span><span>${t.totalDurShort} <b>${totDur.toFixed(2)}s</b></span></div>`,
    `</div>`,
    `<div class="ag-pop-foot">`,
    `<div class="ag-pop-chart-head"><span class="ag-pop-chart-title">${t.chartTitle(barSamples.length)}</span><span class="ag-pop-chart-readout" data-ag-default="${escapeHtml(defaultReadout)}">${defaultReadout}</span></div>`,
    chartSvgHtml,
    `<div class="ag-pop-session">`,
    `<span class="ag-pop-session-meta">${t.sessionMeta(userStepsCount, totalCalls)} · ${t.totalOutputShort} ${formatCompactNumber(totalOut, 2)}</span>`,
    `<span class="ag-pop-cost">${formatUsdCompact(totalCostUsd)}</span>`,
    `</div>`,
    `</div>`
  ].join('');
}

const COARSE_CONTEXT_GROUPS: Array<{
  key: 'instructions' | 'tools' | 'conversation';
  color: string;
  members: Set<ContextCategoryKey>;
}> = [
  {
    key: 'instructions',
    color: CONTEXT_CATEGORY_COLORS.system_prompt,
    members: new Set<ContextCategoryKey>(['system_prompt', 'memory_files', 'other'])
  },
  {
    key: 'tools',
    color: CONTEXT_CATEGORY_COLORS.mcp_tools,
    members: new Set<ContextCategoryKey>(['system_tools', 'mcp_tools', 'skills', 'custom_agents', 'plugins'])
  },
  {
    key: 'conversation',
    color: CONTEXT_CATEGORY_COLORS.chat_messages,
    members: new Set<ContextCategoryKey>(['chat_messages'])
  }
];

function buildContextCardHtml(opts: {
  t: MetricsTooltipLocale;
  ctxTok: number;
  ctxDelta: number | null;
  contextLimitTokens: number;
  limitKStr: string;
  ctxPct: number;
  clampedCtxPct: number;
  ctxClass: string;
  lastCacheRate: string;
  latestIsBreak: boolean;
  contextBreakdown?: ContextBreakdownData;
  icoChevronRight: string;
}): string {
  const {
    t,
    ctxTok,
    ctxDelta,
    contextLimitTokens,
    limitKStr,
    ctxPct,
    clampedCtxPct,
    ctxClass,
    lastCacheRate,
    latestIsBreak,
    contextBreakdown,
    icoChevronRight
  } = opts;
  const cats = (contextBreakdown?.categories ?? []).filter((c) => c.tokens > 0);
  const limitForRatio = contextBreakdown?.limitTokens ?? contextLimitTokens;

  const coarseLabelByKey: Record<'instructions' | 'tools' | 'conversation', string> = {
    instructions: t.coarseInstructions,
    tools: t.coarseTools,
    conversation: t.coarseConversation
  };

  const rawCoarseItems = COARSE_CONTEXT_GROUPS.map((group) => {
    const tokens = cats
      .filter((c) => group.members.has(c.key))
      .reduce((sum, c) => sum + c.tokens, 0);
    return {
      key: group.key,
      label: coarseLabelByKey[group.key],
      color: group.color,
      tokens
    };
  }).filter((item) => item.tokens > 0);

  const rawCoarseSum = rawCoarseItems.reduce((sum, item) => sum + item.tokens, 0);
  const scale = ctxTok > 0 && rawCoarseSum > 0 ? ctxTok / rawCoarseSum : 1;
  const coarseItems = rawCoarseItems.map((item) => {
    const tokens = scale === 1 ? item.tokens : Math.max(1, Math.round(item.tokens * scale));
    const pct = limitForRatio > 0 ? (tokens / limitForRatio) * 100 : 0;
    return {
      ...item,
      tokens,
      pct
    };
  });

  const barHtml =
    coarseItems.length > 0
      ? `<div class="ag-ctx-bar" role="img" aria-label="${ctxPct}%">${coarseItems
          .map((item) => {
            const widthPct = Math.max(0.8, Math.min(100, item.pct));
            return `<span class="ag-ctx-seg" style="width:${widthPct}%;background-color:${item.color}" title="${escapeHtml(item.label)}: ${formatCompactNumber(item.tokens, 2)} (${formatRatioPct(item.tokens, limitForRatio)})"></span>`;
          })
          .join('')}</div>`
      : `<div class="ag-ctx-bar" role="img" aria-label="${ctxPct}%"><span class="ag-ctx-seg ag-ctx-seg-single ${ctxClass}" style="width:${clampedCtxPct}%"></span></div>`;

  const freeTok = Math.max(0, limitForRatio - ctxTok);
  const usedFallbackRow =
    coarseItems.length === 0 && ctxTok > 0
      ? `<div class="ag-ctx-row"><span class="ag-ctx-dot ag-ctx-dot-single ${ctxClass}"></span><span class="ag-ctx-lbl">${escapeHtml(t.coarseUsed)}</span><span class="ag-ctx-tok">${formatCompactNumber(ctxTok, 2)}</span></div>`
      : '';
  const coarseRowsHtml = coarseItems
    .map(
      (item) =>
        `<div class="ag-ctx-row"><span class="ag-ctx-dot" style="background-color:${item.color}"></span><span class="ag-ctx-lbl">${escapeHtml(item.label)}</span><span class="ag-ctx-tok">${formatCompactNumber(item.tokens, 2)}</span></div>`
    )
    .join('');
  const freeRowHtml = `<div class="ag-ctx-row ag-ctx-free"><span class="ag-ctx-dot ag-ctx-dot-free"></span><span class="ag-ctx-lbl">${escapeHtml(t.freeShort)}</span><span class="ag-ctx-tok">${formatCompactNumber(freeTok, 2)}</span></div>`;

  const deltaPart =
    ctxDelta !== null && ctxDelta !== 0
      ? `<span class="ag-ctx-delta ${ctxDelta > 0 ? 'is-up' : 'is-down'}">${ctxDelta > 0 ? '+' : '-'}${formatCompactNumber(Math.abs(ctxDelta), 1)}</span>`
      : '';
  const cachePart = latestIsBreak
    ? `<span class="ag-ctx-meta-break">${t.cacheBreakTag} ${lastCacheRate}%</span>`
    : `<span>${t.cacheLabel} ${lastCacheRate}%</span>`;

  return [
    `<div class="ag-ctx-head">`,
    `<span class="ag-ctx-head-title">${t.contextWindow}</span>`,
    `<span class="ag-ctx-head-right">`,
    `<span class="ag-ctx-head-ratio">${formatCompactNumber(ctxTok, 2)} / ${limitKStr} <span class="ag-ctx-head-pct ${ctxClass}">(${ctxPct}%)</span></span>`,
    `<button type="button" class="ag-ctx-expand-btn" data-ag-tt-action="toggle-overview" title="${t.toggleOverviewHint}" aria-label="${t.toggleOverviewHint}">${icoChevronRight}</button>`,
    `</span>`,
    `</div>`,
    barHtml,
    `<div class="ag-ctx-rows">${coarseRowsHtml || usedFallbackRow}${freeRowHtml}</div>`,
    `<div class="ag-ctx-meta">`,
    `<span class="ag-ctx-meta-left">${deltaPart}</span>`,
    cachePart,
    `</div>`
  ].join('');
}

const MAX_METRICS_CACHE_SIZE = 30;
const metricsCache = new Map<string, MetricsCacheEntry>();

function setMetricsCache(dbPath: string, entry: MetricsCacheEntry): void {
  if (metricsCache.has(dbPath)) metricsCache.delete(dbPath);
  metricsCache.set(dbPath, entry);
  if (metricsCache.size > MAX_METRICS_CACHE_SIZE) {
    const oldestKey = metricsCache.keys().next().value;
    if (oldestKey) metricsCache.delete(oldestKey);
  }
}

function resolveDynamicContextLimit(
  registry: ModelPricingRegistry,
  activeModel: string,
  modelName: string,
  modelEnum: string,
  rawModelId: string,
  dbCtxLimit: number
): number {
  const fromRegistry = registry.getModelContextLimit([
    activeModel,
    modelName,
    modelEnum,
    rawModelId
  ]);
  if (fromRegistry !== null) return fromRegistry;
  if (dbCtxLimit > 0) return dbCtxLimit;
  return FALLBACK_CONTEXT_LIMIT_TOKENS;
}

function buildPostCompactionContext(opts: {
  lastCtx: number;
  contextLimitTokens: number;
  rawContextBreakdown?: ContextBreakdownData;
  compactionMetadata?: Buffer | Uint8Array;
  compactionPayload?: Buffer | Uint8Array;
}): {
  ctxTok: number;
  ctxPct: number;
  ctxDelta: number;
  contextBreakdown?: ContextBreakdownData;
} {
  const { lastCtx, contextLimitTokens, rawContextBreakdown, compactionMetadata, compactionPayload } = opts;
  const { compactedChatTokens } = extractCompactionStepTokens(compactionMetadata, compactionPayload);

  if (!rawContextBreakdown) {
    const ctxTok = compactedChatTokens > 0 ? Math.min(lastCtx, compactedChatTokens) : 0;
    const ctxPct = contextLimitTokens > 0 ? Math.round((ctxTok / contextLimitTokens) * 100) : 0;
    return {
      ctxTok,
      ctxPct,
      ctxDelta: ctxTok - lastCtx
    };
  }

  const fixedCats = rawContextBreakdown.categories.filter((c) => c.key !== 'chat_messages');
  const prevChatCat = rawContextBreakdown.categories.find((c) => c.key === 'chat_messages');
  const fixedSum = fixedCats.reduce((sum, c) => sum + c.tokens, 0);
  const scale =
    rawContextBreakdown.usedTokens > 0
      ? Math.min(1.05, Math.max(0.65, lastCtx / rawContextBreakdown.usedTokens))
      : 1;
  const ctxTok = Math.min(
    lastCtx,
    Math.max(compactedChatTokens, Math.round(fixedSum * scale + compactedChatTokens))
  );
  const ctxPct = contextLimitTokens > 0 ? Math.round((ctxTok / contextLimitTokens) * 100) : 0;

  const updatedCats = [...fixedCats];
  if (compactedChatTokens > 0) {
    updatedCats.push({
      id: prevChatCat?.id ?? 7,
      key: 'chat_messages',
      label: prevChatCat?.label || 'Chat Messages',
      tokens: compactedChatTokens,
      pct: 0,
      items: []
    });
  }
  for (const cat of updatedCats) {
    cat.pct = contextLimitTokens > 0 ? Math.round((cat.tokens / contextLimitTokens) * 1000) / 10 : 0;
  }

  const nextBreakdown = applyLiveContextTotals(
    {
      ...rawContextBreakdown,
      limitTokens: contextLimitTokens,
      categories: updatedCats
    },
    ctxTok,
    ctxPct
  );

  return {
    ctxTok,
    ctxPct,
    ctxDelta: ctxTok - lastCtx,
    contextBreakdown: nextBreakdown
  };
}

const TIER_SEVERITY: Record<CacheHealthTier, number> = {
  neutral: 0,
  healthy: 1,
  degraded: 2,
  break: 3
};

function buildCacheHealthSummary(
  series: ReturnType<typeof buildSessionOverviewSeries>,
  tiers: CacheHealthTier[]
): CacheHealthSummary | undefined {
  if (series.length === 0) return undefined;
  const breakCount = series.reduce((cnt, s) => cnt + (s.isCacheBreak ? 1 : 0), 0);
  const hits = series.map((s) => s.cacheHitRate ?? 0);

  let outHits = hits;
  let outTiers = tiers;
  if (series.length > CACHE_HEALTH_MAX_POINTS) {
    const bucketSize = series.length / CACHE_HEALTH_MAX_POINTS;
    outHits = [];
    outTiers = [];
    for (let b = 0; b < CACHE_HEALTH_MAX_POINTS; b++) {
      const from = Math.floor(b * bucketSize);
      const to = Math.max(from + 1, Math.floor((b + 1) * bucketSize));
      let sum = 0;
      let worst: CacheHealthTier = 'neutral';
      for (let i = from; i < to; i++) {
        sum += hits[i];
        if (TIER_SEVERITY[tiers[i]] > TIER_SEVERITY[worst]) worst = tiers[i];
      }
      outHits.push(sum / (to - from));
      outTiers.push(worst);
    }
  }

  return {
    hits: outHits.map((h) => Math.round(h * 10) / 10),
    tiers: outTiers,
    turnCount: series.length,
    breakCount
  };
}

function cacheEmptyMetricsPayload(
  dbPath: string,
  cascadeId: string,
  sig: string,
  language: WidgetLocale,
  activeModel: string,
  parsedRows: ParsedMetricRow[] = [],
  lastRowIdx = -1
): LiveMetricsPayload {
  const payload: LiveMetricsPayload = { cascadeId, hasData: false, sig };
  setMetricsCache(dbPath, {
    sig,
    language,
    activeModel,
    modelName: '',
    modelEnum: '',
    rawModelId: '',
    dbCtxLimit: 0,
    contextLimitTokens: FALLBACK_CONTEXT_LIMIT_TOKENS,
    parsedRows,
    lastRowIdx,
    payload
  });
  return payload;
}

export function parseConversationMetrics(
  cascadeId: string,
  conversationsDir: string,
  config: AuraConfig,
  options?: ParseConversationMetricsOptions
): LiveMetricsPayload | null {
  if (!hasSqlite()) return null;
  if (!cascadeId || !UUID_RE.test(cascadeId)) return null;

  const dbPath = path.join(conversationsDir, `${cascadeId}.db`);
  const sig = getDbSignature(dbPath);
  if (!sig) return { cascadeId, hasData: false };

  const language = resolveWidgetLocale(config.language);
  const activeModel = (options?.activeModel || '').trim();
  const registry = options?.registry ?? ModelPricingRegistry.getInstance();

  const cached = metricsCache.get(dbPath);
  if (cached && cached.sig === sig && cached.language === language) {
    if (!cached.payload.hasData) {
      return cached.payload;
    }
    const expectedLimit = resolveDynamicContextLimit(
      registry,
      activeModel,
      cached.modelName,
      cached.modelEnum,
      cached.rawModelId,
      cached.dbCtxLimit
    );
    if (cached.contextLimitTokens === expectedLimit) {
      return cached.payload;
    }
  }

  const db = openDb(dbPath);
  if (!db) {
    return cached?.payload ?? { cascadeId, hasData: false };
  }

  try {
    const metaRow = db
      .prepare('SELECT COUNT(*) AS cnt, COALESCE(MAX(idx), -1) AS maxIdx FROM gen_metadata')
      .get() as { cnt?: number; maxIdx?: number } | undefined;
    const totalGenCount = Number(metaRow?.cnt ?? 0);
    if (totalGenCount === 0) {
      return cacheEmptyMetricsPayload(dbPath, cascadeId, sig, language, activeModel);
    }

    let parsedRows: ParsedMetricRow[] | null = null;
    let latestRowData: Buffer | Uint8Array | undefined;

    if (
      cached?.parsedRows &&
      cached.parsedRows.length > 0 &&
      typeof cached.lastRowIdx === 'number' &&
      totalGenCount >= cached.parsedRows.length
    ) {
      const tailRows = db
        .prepare('SELECT idx, data FROM gen_metadata WHERE idx >= ? ORDER BY idx ASC')
        .all(cached.lastRowIdx);
      const prefixCount = cached.parsedRows.length - 1;
      if (tailRows && tailRows.length > 0 && prefixCount + tailRows.length === totalGenCount) {
        parsedRows = cached.parsedRows.slice(0, prefixCount);
        for (const r of tailRows) {
          parsedRows.push({ ...extractGenMetadataStep(r.data), idx: Number(r.idx) });
        }
        latestRowData = tailRows[tailRows.length - 1]?.data;
      }
    }

    if (!parsedRows) {
      const rows = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx ASC').all();
      if (!rows || rows.length === 0) {
        return cacheEmptyMetricsPayload(dbPath, cascadeId, sig, language, activeModel);
      }
      parsedRows = rows.map((r) => ({ ...extractGenMetadataStep(r.data), idx: Number(r.idx) }));
      latestRowData = rows[rows.length - 1]?.data;
    }

    const userStat = db
      .prepare('SELECT COUNT(*) AS cnt FROM steps WHERE step_type = 14')
      .get();
    const userStepsCount = Number(userStat?.cnt ?? 0);

    let latestCompaction: {
      idx: number;
      metadata?: Buffer | Uint8Array;
      step_payload?: Buffer | Uint8Array;
    } | null = null;
    try {
      const row = db
        .prepare(
          'SELECT idx, metadata, step_payload FROM steps WHERE step_type = 23 ORDER BY idx DESC LIMIT 1'
        )
        .get() as
        | { idx?: number; metadata?: Buffer | Uint8Array; step_payload?: Buffer | Uint8Array }
        | undefined;
      if (row && typeof row.idx === 'number') {
        latestCompaction = {
          idx: row.idx,
          metadata: row.metadata,
          step_payload: row.step_payload
        };
      }
    } catch {
      try {
        const row = db
          .prepare('SELECT idx FROM steps WHERE step_type = 23 ORDER BY idx DESC LIMIT 1')
          .get() as { idx?: number } | undefined;
        if (row && typeof row.idx === 'number') {
          latestCompaction = { idx: row.idx };
        }
      } catch {}
    }

    let totalIn = 0;
    let totalCache = 0;
    let totalOut = 0;
    let totalCostUsd = 0;

    const validSteps: ParsedMetricRow[] = [];
    for (const parsed of parsedRows) {
      totalIn += parsed.inTok;
      totalCache += parsed.cacheRead;
      totalOut += parsed.outTok;
      if (parsed.ctx > 0 || parsed.outTok > 0) {
        validSteps.push(parsed);
        const stepRates = registry.getModelPricingRates(
          parsed.rawModelId || parsed.modelName || activeModel,
          parsed.modelName || activeModel
        );
        totalCostUsd += computeStepCostUsd(
          stepRates,
          parsed.inTok,
          parsed.outTok,
          parsed.cacheRead
        );
      }
    }

    if (validSteps.length === 0) {
      return cacheEmptyMetricsPayload(
        dbPath,
        cascadeId,
        sig,
        language,
        activeModel,
        parsedRows,
        parsedRows[parsedRows.length - 1]?.idx ?? -1
      );
    }

    const last = validSteps[validSteps.length - 1];
    const contextLimitTokens = resolveDynamicContextLimit(
      registry,
      activeModel,
      last.modelName,
      last.modelEnum,
      last.rawModelId,
      last.ctxLimit
    );
    const ctxPctRaw = Math.round((last.ctx / contextLimitTokens) * 100);
    const rawContextBreakdown = latestRowData
      ? (extractContextBreakdown(latestRowData, contextLimitTokens) ?? undefined)
      : undefined;

    let isPostCompaction = false;
    if (latestCompaction) {
      if (last.stepIdx !== null) {
        isPostCompaction = latestCompaction.idx > last.stepIdx;
      } else {
        try {
          const maxStep15 = db
            .prepare('SELECT COALESCE(MAX(idx), -1) AS maxIdx FROM steps WHERE step_type = 15')
            .get() as { maxIdx?: number } | undefined;
          isPostCompaction = latestCompaction.idx > Number(maxStep15?.maxIdx ?? -1);
        } catch {
          isPostCompaction = true;
        }
      }
    }

    const postCompaction = isPostCompaction && latestCompaction
      ? buildPostCompactionContext({
          lastCtx: last.ctx,
          contextLimitTokens,
          rawContextBreakdown,
          compactionMetadata: latestCompaction.metadata,
          compactionPayload: latestCompaction.step_payload
        })
      : null;

    const effectiveCtxTok = postCompaction ? postCompaction.ctxTok : last.ctx;
    const ctxPct = postCompaction ? postCompaction.ctxPct : ctxPctRaw;
    const contextBreakdown = postCompaction
      ? postCompaction.contextBreakdown
      : rawContextBreakdown
        ? applyLiveContextTotals(rawContextBreakdown, last.ctx, ctxPctRaw)
        : undefined;
    const tps = computeStepTps(last.outTok, last.ttftSec, last.streamSec, last.totDur);
    const clampedCtxPct = Math.min(100, Math.max(0, ctxPct));
    const ctxClass = ctxPct >= 90 ? 'ag-ctx-crit' : ctxPct >= 75 ? 'ag-ctx-warn' : 'ag-ctx-ok';
    const lastCacheRate = last.ctx > 0 ? ((last.cacheRead / last.ctx) * 100).toFixed(1) : '0.0';
    const sessionCacheRate =
      totalIn + totalCache > 0 ? ((totalCache / (totalIn + totalCache)) * 100).toFixed(1) : '0.0';
    const limitKStr = `${Math.round(contextLimitTokens / 1000)}k`;
    const t = METRICS_I18N[language];

    const stepMetricSeries = validSteps.map((s) => ({
      idx: s.idx,
      inTok: s.inTok,
      outTok: s.outTok,
      cacheRead: s.cacheRead,
      ctx: s.ctx,
      thinkTok: s.thinkTok,
      respTok: s.respTok,
      ttft: s.ttftSec,
      stream: s.streamSec,
      totDur: s.totDur
    }));
    const overviewSeries = buildSessionOverviewSeries(stepMetricSeries).filter((s) => !s.isActionTurn);
    const overviewTiers = classifyCacheHealthTiers(overviewSeries);
    const cacheHealth = buildCacheHealthSummary(overviewSeries, overviewTiers);
    const latestIsBreak = cacheHealth?.tiers[cacheHealth.tiers.length - 1] === 'break';

    const barSliceStart = Math.max(0, overviewSeries.length - MAX_TOOLTIP_BAR_SLOTS);
    const barSamples: TelemetryBarSample[] = overviewSeries
      .slice(barSliceStart)
      .map((step, offset, arr) => {
        const globalIdx = barSliceStart + offset;
        const stepTps = computeStepTps(step.outTok, step.ttft, step.stream, step.totDur);
        return {
          stepNumber: step.idx + 1,
          outTok: step.outTok,
          e2eTps: stepTps.e2eTps,
          cacheHitPct: step.cacheHitRate,
          tier: overviewTiers[globalIdx] ?? 'neutral',
          isLatest: offset === arr.length - 1
        };
      });

    // Left inline telemetry segments (single activity icon + compact E2E TPS / TTFT / Out)
    const icoActivity = renderMicroIcon('activity', { className: 'ag-pill-ico ag-pill-ico-main', size: 12 });

    const inlineHtml = [
      icoActivity,
      `<span class="ag-pill-seg ag-pill-seg-speed">`,
      `<span class="ag-pill-val">${Math.round(tps.e2eTps)}</span>`,
      `<span class="ag-pill-unit">t/s</span>`,
      `</span>`,
      `<span class="ag-pill-seg ag-pill-seg-ttft">`,
      `<span class="ag-pill-lbl">TTFT</span>`,
      `<span class="ag-pill-val">${last.ttftSec.toFixed(1)}<span class="ag-pill-unit">s</span></span>`,
      `</span>`,
      `<span class="ag-pill-seg ag-pill-seg-out">`,
      `<span class="ag-pill-lbl">Out</span>`,
      `<span class="ag-pill-val">${formatCompactNumber(last.outTok, 2)}</span>`,
      `</span>`
    ].join('');

    // Inline context ring html kept for backwards-compatible payload consumers
    const contextInlineHtml = `<span class="ag-ctx-pill-inner ${ctxClass}">${renderContextRingSvg(clampedCtxPct, ctxClass, 13)}<span class="ag-pill-val">${ctxPct}%</span></span>`;

    const icoArrow = renderMicroIcon('arrowUpRight', { className: 'ag-pop-web-ico', size: 13 });
    const icoChevronRight = renderMicroIcon('chevronRight', { className: 'ag-ctx-expand-ico', size: 13 });
    const ctxDelta = postCompaction
      ? postCompaction.ctxDelta
      : validSteps.length >= 2
        ? last.ctx - validSteps[validSteps.length - 2].ctx
        : null;

    const tooltipHtml = buildTelemetryCardHtml({
      t,
      e2eTps: tps.e2eTps,
      streamTps: tps.streamTps,
      totDur: last.totDur,
      ttftSec: last.ttftSec,
      streamSec: last.streamSec,
      userStepsCount,
      totalCalls: validSteps.length,
      totalOut,
      totalCostUsd,
      lastCacheRate,
      latestIsBreak,
      barSamples,
      icoArrow
    });

    const contextTooltipHtml = buildContextCardHtml({
      t,
      ctxTok: effectiveCtxTok,
      ctxDelta,
      contextLimitTokens,
      limitKStr,
      ctxPct,
      clampedCtxPct,
      ctxClass,
      lastCacheRate,
      latestIsBreak,
      contextBreakdown,
      icoChevronRight
    });

    const payload: LiveMetricsPayload = {
      cascadeId,
      hasData: true,
      sig,
      displayTps: Math.round(tps.e2eTps),
      ttft: last.ttftSec,
      ctxTok: effectiveCtxTok,
      ctxPct,
      outTok: last.outTok,
      inlineHtml,
      tooltipHtml,
      contextInlineHtml,
      contextTooltipHtml,
      contextBreakdown,
      cacheHealth,
      sessionCacheHitPct: Number(sessionCacheRate),
      lastCacheHitPct: Number(lastCacheRate)
    };
    setMetricsCache(dbPath, {
      sig,
      language,
      activeModel,
      modelName: last.modelName,
      modelEnum: last.modelEnum,
      rawModelId: last.rawModelId,
      dbCtxLimit: last.ctxLimit,
      contextLimitTokens,
      parsedRows,
      lastRowIdx: parsedRows[parsedRows.length - 1]?.idx ?? -1,
      payload
    });
    return payload;
  } catch {
    return cached?.payload ?? { cascadeId, hasData: false };
  } finally {
    try {
      db.close();
    } catch {}
  }
}
