import { resolveWidgetLocale } from '../shared/config-schema';
import {
  applyLiveContextTotals,
  CONTEXT_CATEGORY_COLORS,
  CONTEXT_CATEGORY_ORDER,
  getContextCategoryLabels
} from '../shared/context-meta';
import { escapeHtml, formatFullNumber } from '../shared/format';
import type {
  AuraConfig,
  CacheHealthSummary,
  ContextBreakdownCategory,
  ContextBreakdownData,
  ContextCategoryKey,
  LiveMetricsPayload,
  WidgetLocale
} from '../types';
import {
  createRafScheduler,
  registerCleanup,
  subscribeBodyMutations,
  unregisterCleanup,
  type RafScheduler
} from './dom-hub';
import { extractActiveCascadeId, isInLeftSidebar, readElementText } from './host-bridge';
import { agGlobal } from './types';

interface OverviewContextLocale {
  title: string;
  usedLabel: (pct: string) => string;
  freeSpace: string;
  noData: string;
  drawerTools: string;
  drawerPrompt: string;
  drawerMcp: string;
  drawerSkills: string;
  drawerAgents: string;
  cacheInline: (nowPct: string, avgPct: string) => string;
  cacheBreaks: (n: number) => string;
  cacheTurn: (n: number) => string;
  categories: Record<ContextCategoryKey, string>;
}

const OVERVIEW_CTX_I18N: Record<WidgetLocale, OverviewContextLocale> = {
  default: {
    title: 'Context',
    usedLabel: (pct) => `${pct}% used`,
    freeSpace: 'Free space',
    noData: 'Send a message to inspect context usage.',
    drawerTools: 'System tools',
    drawerPrompt: 'System prompt',
    drawerMcp: 'MCP servers',
    drawerSkills: 'Skills',
    drawerAgents: 'Custom agents',
    cacheInline: (nowPct, avgPct) => `Cache ${nowPct}% · Avg ${avgPct}%`,
    cacheBreaks: (n) => `${n} ${n === 1 ? 'break' : 'breaks'}`,
    cacheTurn: (n) => `Turn ${n}`,
    categories: getContextCategoryLabels('default')
  },
  'zh-CN': {
    title: '上下文',
    usedLabel: (pct) => `已用 ${pct}%`,
    freeSpace: '剩余可用',
    noData: '发送消息后将展示当前上下文构成明细。',
    drawerTools: '系统工具',
    drawerPrompt: '系统提示词',
    drawerMcp: 'MCP 服务',
    drawerSkills: '已装载技能',
    drawerAgents: '子代理',
    cacheInline: (nowPct, avgPct) => `缓存 ${nowPct}% · 均 ${avgPct}%`,
    cacheBreaks: (n) => `${n} 次失效`,
    cacheTurn: (n) => `第 ${n} 步`,
    categories: getContextCategoryLabels('zh-CN')
  },
  'ja-JP': {
    title: 'コンテキスト',
    usedLabel: (pct) => `${pct}% 使用中`,
    freeSpace: '空き容量',
    noData: 'メッセージを送信すると内訳が表示されます。',
    drawerTools: 'システムツール',
    drawerPrompt: 'システムプロンプト',
    drawerMcp: 'MCP サーバー',
    drawerSkills: 'スキル',
    drawerAgents: 'カスタムエージェント',
    cacheInline: (nowPct, avgPct) => `キャッシュ ${nowPct}% · 平均 ${avgPct}%`,
    cacheBreaks: (n) => `${n} 回破棄`,
    cacheTurn: (n) => `ステップ ${n}`,
    categories: getContextCategoryLabels('ja-JP')
  },
  'ko-KR': {
    title: '컨텍스트',
    usedLabel: (pct) => `${pct}% 사용됨`,
    freeSpace: '여유 공간',
    noData: '메시지를 보내면 컨텍스트 세부 내역이 표시됩니다.',
    drawerTools: '시스템 도구',
    drawerPrompt: '시스템 프롬프트',
    drawerMcp: 'MCP 서버',
    drawerSkills: '스킬',
    drawerAgents: '커스텀 에이전트',
    cacheInline: (nowPct, avgPct) => `캐시 ${nowPct}% · 평균 ${avgPct}%`,
    cacheBreaks: (n) => `무효화 ${n}회`,
    cacheTurn: (n) => `${n}단계`,
    categories: getContextCategoryLabels('ko-KR')
  }
};

export const OVERVIEW_CONTEXT_SECTION_ID = 'ag-overview-context-section';

function getLocaleStrings(language: AuraConfig['language'] | WidgetLocale): OverviewContextLocale {
  return OVERVIEW_CTX_I18N[resolveWidgetLocale(language)];
}

export function formatContextTokens(tokens: number): string {
  if (!tokens || tokens <= 0) return '0';
  if (tokens >= 1_000_000) {
    const m = tokens / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M`;
  }
  if (tokens >= 1_000) {
    const k = tokens / 1_000;
    if (k >= 100 && Math.abs(k - Math.round(k)) < 0.05) {
      return `${Math.round(k)}K`;
    }
    const fixed = k.toFixed(1);
    return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}K`;
  }
  return String(Math.round(tokens));
}

function formatPctLabel(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return '0%';
  if (pct < 0.1) return '<0.1%';
  const fixed = pct.toFixed(1);
  return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`;
}

function getOrCreateState() {
  if (!agGlobal.__ag_overview_ctx_state) {
    agGlobal.__ag_overview_ctx_state = {
      enabled: true,
      language: 'default',
      collapsed: false,
      expandedKeys: new Set<string>()
    };
  }
  return agGlobal.__ag_overview_ctx_state;
}

export function findOverviewScrollContainer(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const panels = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="overview-panel"]'));
  const panel = panels.find((el) => !isInLeftSidebar(el));
  if (!panel) return null;

  const scrollBody = panel.querySelector<HTMLElement>('div.overflow-y-auto');
  if (scrollBody) return scrollBody;

  const secondChild = panel.children?.[1];
  if (secondChild && secondChild instanceof HTMLElement) return secondChild;
  return panel;
}

/** 卡片紧随 Overview 顶部原生分组及工作区/分支区块之后。 */
function mountBelowOverviewRows(container: HTMLElement, section: HTMLElement): void {
  const wsSection = Array.from(container.children).find(
    (c) => c.id === 'ag-overview-workspace-section'
  ) as HTMLElement | undefined;
  const anchor =
    wsSection ??
    (Array.from(container.children).find(
      (c) => c !== section && c.id !== 'ag-overview-workspace-section'
    ) as HTMLElement | undefined);
  if (!anchor) {
    if (section.parentElement !== container) container.appendChild(section);
    return;
  }
  if (section.previousElementSibling !== anchor || section.parentElement !== container) {
    anchor.after(section);
  }
}

interface DrawerDescriptor {
  key: string;
  label: string;
  count: number;
  items: Array<{ name: string; tokens?: number }>;
}

function buildDrawers(
  data: ContextBreakdownData,
  t: OverviewContextLocale
): DrawerDescriptor[] {
  const byKey = new Map<ContextCategoryKey, ContextBreakdownCategory>();
  for (const cat of data.categories) {
    byKey.set(cat.key, cat);
  }

  const drawers: DrawerDescriptor[] = [];

  if (data.loadedMcpServers.length > 0) {
    drawers.push({
      key: 'drawer:mcp',
      label: t.drawerMcp,
      count: data.loadedMcpServers.length,
      items: data.loadedMcpServers.map((name) => ({ name }))
    });
  }

  const sysTools = byKey.get('system_tools');
  if (sysTools && sysTools.items.length > 0) {
    drawers.push({
      key: 'drawer:tools',
      label: t.drawerTools,
      count: sysTools.items.length,
      items: sysTools.items.slice(0, 15).map((item) => ({ name: item.name, tokens: item.tokens }))
    });
  }

  const sysPrompt = byKey.get('system_prompt');
  if (sysPrompt && sysPrompt.items.length > 0) {
    drawers.push({
      key: 'drawer:prompt',
      label: t.drawerPrompt,
      count: sysPrompt.items.length,
      items: sysPrompt.items.slice(0, 15).map((item) => ({ name: item.name, tokens: item.tokens }))
    });
  }

  if (data.loadedSkills.length > 0) {
    drawers.push({
      key: 'drawer:skills',
      label: t.drawerSkills,
      count: data.loadedSkills.length,
      items: data.loadedSkills.map((name) => ({ name }))
    });
  }

  if (data.loadedAgents.length > 0) {
    drawers.push({
      key: 'drawer:agents',
      label: t.drawerAgents,
      count: data.loadedAgents.length,
      items: data.loadedAgents.map((name) => ({ name }))
    });
  }

  return drawers;
}

type HostSettingsSection = 'Skills' | 'Rules' | 'Plugins';

type CategoryRowAction =
  | { kind: 'settings'; section: HostSettingsSection }
  | { kind: 'drawer'; drawerKey: string }
  | { kind: 'none' };

const CATEGORY_SETTINGS_SECTION: Partial<Record<ContextCategoryKey, HostSettingsSection>> = {
  skills: 'Skills',
  memory_files: 'Rules',
  plugins: 'Plugins'
};

const CATEGORY_DRAWER_KEY: Partial<Record<ContextCategoryKey, string>> = {
  mcp_tools: 'drawer:mcp',
  system_tools: 'drawer:tools',
  system_prompt: 'drawer:prompt',
  custom_agents: 'drawer:agents'
};

function resolveCategoryAction(
  key: ContextCategoryKey,
  availableDrawerKeys: Set<string>
): CategoryRowAction {
  const section = CATEGORY_SETTINGS_SECTION[key];
  if (section) {
    return { kind: 'settings', section };
  }
  const drawerKey = CATEGORY_DRAWER_KEY[key];
  if (drawerKey && availableDrawerKeys.has(drawerKey)) {
    return { kind: 'drawer', drawerKey };
  }
  return { kind: 'none' };
}

export interface CacheCardInput {
  health: CacheHealthSummary;
  lastHitPct: number;
  sessionHitPct: number;
}

const SPARK_H = 32;
const SPARK_PAD_Y = 4;

function hitToneClass(pct: number): string {
  if (pct >= 75) return 'is-good';
  if (pct >= 35) return 'is-warn';
  return 'is-bad';
}

function sparkXAt(i: number, n: number): number {
  return n === 1 ? 50 : (i / (n - 1)) * 100;
}

function sparkYAt(v: number): number {
  const clamped = Math.max(0, Math.min(100, v));
  return SPARK_PAD_Y + ((100 - clamped) / 100) * (SPARK_H - SPARK_PAD_Y * 2);
}

function buildSmoothCurvePaths(hits: number[]): { linePath: string; areaPath: string } {
  const n = hits.length;
  const pts = hits.map((v, i) => ({ x: sparkXAt(i, n), y: sparkYAt(v) }));
  if (pts.length === 1) {
    const y = pts[0].y.toFixed(2);
    return {
      linePath: `M0,${y} L100,${y}`,
      areaPath: `M0,${SPARK_H} L0,${y} L100,${y} L100,${SPARK_H} Z`
    };
  }

  const lineParts = [`M${pts[0].x.toFixed(2)},${pts[0].y.toFixed(2)}`];
  for (let i = 1; i < pts.length; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const mx = ((prev.x + curr.x) / 2).toFixed(2);
    lineParts.push(
      `C${mx},${prev.y.toFixed(2)} ${mx},${curr.y.toFixed(2)} ${curr.x.toFixed(2)},${curr.y.toFixed(2)}`
    );
  }

  const linePath = lineParts.join(' ');
  const firstX = pts[0].x.toFixed(2);
  const lastX = pts[pts.length - 1].x.toFixed(2);
  const areaPath = `${linePath} L${lastX},${SPARK_H} L${firstX},${SPARK_H} Z`;
  return { linePath, areaPath };
}

function buildSparklineSvg(hits: number[]): string {
  const { linePath, areaPath } = buildSmoothCurvePaths(hits);
  return [
    `<svg class="ag-ov-ctx-spark" viewBox="0 0 100 ${SPARK_H}" preserveAspectRatio="none" aria-hidden="true">`,
    `<defs><linearGradient id="ag-ov-cache-grad" x1="0" y1="0" x2="0" y2="1">`,
    `<stop offset="0%" stop-color="currentColor" stop-opacity="0.22"/>`,
    `<stop offset="100%" stop-color="currentColor" stop-opacity="0"/>`,
    `</linearGradient></defs>`,
    `<path d="${areaPath}" fill="url(#ag-ov-cache-grad)"/>`,
    `<path d="${linePath}" class="ag-ov-ctx-spark-line" vector-effect="non-scaling-stroke"/>`,
    `</svg>`
  ].join('');
}

function buildCurveDotsHtml(hits: number[], tiers: CacheHealthSummary['tiers']): string {
  const n = hits.length;
  const dots: string[] = [];
  for (let i = 0; i < n; i++) {
    const tier = tiers[i];
    const isLast = i === n - 1;
    if (tier !== 'break' && tier !== 'degraded' && !isLast) continue;
    const xPct = sparkXAt(i, n).toFixed(2);
    const yPct = ((sparkYAt(hits[i]) / SPARK_H) * 100).toFixed(2);
    const cls =
      tier === 'break'
        ? 'is-break'
        : tier === 'degraded'
          ? 'is-degraded'
          : 'is-latest';
    dots.push(`<span class="ag-ov-ctx-cache-dot ${cls}" style="left:${xPct}%;top:${yPct}%"></span>`);
  }
  return dots.join('');
}

function formatCompactCachePct(pct: number): string {
  const rounded = Math.round(pct);
  return String(Math.max(0, Math.min(100, rounded)));
}

export function buildCacheHtml(cache: CacheCardInput, t: OverviewContextLocale): string {
  const { health } = cache;
  if (health.hits.length === 0) return '';
  const sessionTone = hitToneClass(cache.sessionHitPct);
  const defaultReadout = t.cacheInline(
    formatCompactCachePct(cache.lastHitPct),
    formatCompactCachePct(cache.sessionHitPct)
  );
  const breaksBadge =
    health.breakCount > 0
      ? `<span class="ag-ov-ctx-cache-break">${escapeHtml(t.cacheBreaks(health.breakCount))}</span>`
      : '';

  return [
    `<div class="ag-ov-ctx-cache">`,
    `<div class="ag-ov-ctx-cache-head">`,
    `<span class="ag-ov-ctx-cache-readout" data-ag-default="${escapeHtml(defaultReadout)}" data-ag-default-tone="${sessionTone}"><span class="${sessionTone}">${escapeHtml(defaultReadout)}</span></span>`,
    breaksBadge,
    `</div>`,
    `<div class="ag-ov-ctx-cache-chart" data-ag-cache-hits="${health.hits.join(',')}" data-ag-cache-tiers="${health.tiers.join(',')}" data-ag-cache-turns="${health.turnCount}">`,
    buildSparklineSvg(health.hits),
    buildCurveDotsHtml(health.hits, health.tiers),
    `<span class="ag-ov-ctx-cache-cursor"></span>`,
    `<span class="ag-ov-ctx-cache-dot is-active"></span>`,
    `</div>`,
    `</div>`
  ].join('');
}

function renderSubItemsHtml(items: Array<{ name: string; tokens?: number }>): string {
  if (items.length === 0) return '';
  return `<div class="ag-ov-ctx-sublist">${items
    .map(
      (item) =>
        `<div class="ag-ov-ctx-subrow"><span class="ag-ov-ctx-subname" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>${
          typeof item.tokens === 'number'
            ? `<span class="ag-ov-ctx-subtok">${formatContextTokens(item.tokens)}</span>`
            : ''
        }</div>`
    )
    .join('')}</div>`;
}

export function buildOverviewContextHtml(
  data: ContextBreakdownData | null,
  language: AuraConfig['language'],
  collapsed: boolean,
  expandedKeys: Set<string>,
  cache?: CacheCardInput | null
): string {
  const t = getLocaleStrings(language);

  const headerHtml = [
    `<button type="button" class="ag-ov-ctx-header flex w-full items-center gap-1.5 rounded-lg border-none text-left outline-none focus-visible:ring-1 focus-visible:ring-ring bg-transparent py-1 pl-2 pr-1.5 group cursor-pointer" data-ag-ctx-action="toggle-collapse" aria-expanded="${!collapsed}">`,
    `<span class="agy-hover-label text-sm opacity-50 font-medium select-none group-hover:opacity-100 transition-opacity">${escapeHtml(t.title)}</span>`,
    `<svg class="ag-ov-ctx-chevron${collapsed ? ' is-collapsed' : ''}" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>`,
    `</button>`
  ].join('');

  if (collapsed) {
    return headerHtml;
  }

  if (!data) {
    return `${headerHtml}<div class="ag-ov-ctx-body"><div class="ag-ov-ctx-empty">${escapeHtml(t.noData)}</div></div>`;
  }

  const orderedCats = [...data.categories]
    .filter((c) => c.tokens > 0)
    .sort((a, b) => CONTEXT_CATEGORY_ORDER.indexOf(a.key) - CONTEXT_CATEGORY_ORDER.indexOf(b.key));

  const usedPctNum = data.usedPct >= 10 || data.usedPct === 0 ? String(Math.round(data.usedPct)) : data.usedPct.toFixed(1);
  const summaryLeft = t.usedLabel(usedPctNum);
  const summaryRight = `${formatContextTokens(data.usedTokens)} / ${formatContextTokens(data.limitTokens)}`;

  const barSegmentsHtml = orderedCats
    .map((cat) => {
      const widthPct = Math.max(0.6, Math.min(100, cat.pct));
      const color = CONTEXT_CATEGORY_COLORS[cat.key];
      const label = t.categories[cat.key] || cat.label;
      return `<span class="ag-ov-ctx-seg" style="width:${widthPct}%;background-color:${color}" title="${escapeHtml(label)}: ${formatFullNumber(cat.tokens)} (${formatPctLabel(cat.pct)})"></span>`;
    })
    .join('');

  const drawers = buildDrawers(data, t);
  const availableDrawerKeys = new Set(drawers.map((d) => d.key));

  const catRowsHtml = orderedCats
    .map((cat) => {
      const color = CONTEXT_CATEGORY_COLORS[cat.key];
      const label = t.categories[cat.key] || cat.label;
      const action = resolveCategoryAction(cat.key, availableDrawerKeys);
      const inner = [
        `<span class="ag-ov-ctx-dot" style="background-color:${color}"></span>`,
        `<span class="ag-ov-ctx-lbl">${escapeHtml(label)}</span>`,
        `<span class="ag-ov-ctx-tok">${formatContextTokens(cat.tokens)}</span>`,
        `<span class="ag-ov-ctx-pct">${formatPctLabel(cat.pct)}</span>`
      ].join('');

      if (action.kind === 'settings') {
        return `<button type="button" class="ag-ov-ctx-row is-clickable" data-ag-ctx-action="open-settings" data-ag-ctx-section="${action.section}">${inner}</button>`;
      }
      if (action.kind === 'drawer') {
        const isExpanded = expandedKeys.has(action.drawerKey);
        return `<button type="button" class="ag-ov-ctx-row is-clickable" data-ag-ctx-action="toggle-key" data-ag-ctx-key="${escapeHtml(action.drawerKey)}" aria-expanded="${isExpanded}">${inner}</button>`;
      }
      return `<div class="ag-ov-ctx-row">${inner}</div>`;
    })
    .join('');

  const freePct =
    data.limitTokens > 0 ? Math.round((data.freeTokens / data.limitTokens) * 1000) / 10 : 0;
  const freeRowHtml = [
    `<div class="ag-ov-ctx-row ag-ov-ctx-free">`,
    `<span class="ag-ov-ctx-dot ag-ov-ctx-dot-free"></span>`,
    `<span class="ag-ov-ctx-lbl">${escapeHtml(t.freeSpace)}</span>`,
    `<span class="ag-ov-ctx-tok">${formatContextTokens(data.freeTokens)}</span>`,
    `<span class="ag-ov-ctx-pct">${formatPctLabel(freePct)}</span>`,
    `</div>`
  ].join('');

  const cacheHtml = cache ? buildCacheHtml(cache, t) : '';

  const drawersHtml =
    drawers.length > 0
      ? `<div class="ag-ov-ctx-drawers">${drawers
          .map((d) => {
            const isOpen = expandedKeys.has(d.key);
            return [
              `<div class="ag-ov-ctx-drawer">`,
              `<button type="button" class="ag-ov-ctx-drawer-btn" data-ag-ctx-action="toggle-key" data-ag-ctx-key="${escapeHtml(d.key)}" aria-expanded="${isOpen}">`,
              `<svg class="ag-ov-ctx-drawer-arrow${isOpen ? ' is-open' : ''}" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>`,
              `<span class="ag-ov-ctx-drawer-lbl">${escapeHtml(d.label)}</span>`,
              `<span class="ag-ov-ctx-drawer-cnt">${d.count}</span>`,
              `</button>`,
              isOpen ? renderSubItemsHtml(d.items) : '',
              `</div>`
            ].join('');
          })
          .join('')}</div>`
      : '';

  return [
    headerHtml,
    `<div class="ag-ov-ctx-body">`,
    `<div class="ag-ov-ctx-summary"><span class="ag-ov-ctx-used">${escapeHtml(summaryLeft)}</span><span class="ag-ov-ctx-ratio">${escapeHtml(summaryRight)}</span></div>`,
    `<div class="ag-ov-ctx-bar" role="img" aria-label="${escapeHtml(summaryLeft)}">${barSegmentsHtml}</div>`,
    `<div class="ag-ov-ctx-rows">${catRowsHtml}</div>`,
    freeRowHtml,
    cacheHtml,
    drawersHtml,
    `</div>`
  ].join('');
}

export function renderOverviewContextSection(payload?: LiveMetricsPayload | null): void {
  if (typeof document === 'undefined') return;
  const state = getOrCreateState();
  if (!state.enabled) {
    document.getElementById(OVERVIEW_CONTEXT_SECTION_ID)?.remove();
    return;
  }

  const container = findOverviewScrollContainer();
  if (!container) return;

  const activeMetrics = payload !== undefined ? payload : (agGlobal.__ag_last_metrics ?? null);
  const currentCid = extractActiveCascadeId();
  const validMetrics =
    activeMetrics &&
    activeMetrics.hasData &&
    (!currentCid || activeMetrics.cascadeId === currentCid)
      ? activeMetrics
      : null;

  const breakdown = validMetrics?.contextBreakdown
    ? applyLiveContextTotals(validMetrics.contextBreakdown, validMetrics.ctxTok, validMetrics.ctxPct)
    : null;
  const cacheInput: CacheCardInput | null =
    validMetrics?.cacheHealth &&
    typeof validMetrics.lastCacheHitPct === 'number' &&
    typeof validMetrics.sessionCacheHitPct === 'number'
      ? {
          health: validMetrics.cacheHealth,
          lastHitPct: validMetrics.lastCacheHitPct,
          sessionHitPct: validMetrics.sessionCacheHitPct
        }
      : null;
  const expandedSig = Array.from(state.expandedKeys).sort().join(',');
  const sig = `${validMetrics?.cascadeId ?? ''}|${validMetrics?.sig ?? ''}|${validMetrics?.ctxTok ?? ''}|${validMetrics?.ctxPct ?? ''}|${breakdown?.limitTokens ?? ''}|${state.language}|${state.collapsed ? '1' : '0'}|${expandedSig}`;

  let section = document.getElementById(OVERVIEW_CONTEXT_SECTION_ID);
  if (!section) {
    section = document.createElement('div');
    section.id = OVERVIEW_CONTEXT_SECTION_ID;
    section.className = 'p-1';
  }
  mountBelowOverviewRows(container, section);

  if (section.dataset.agSig === sig) return;

  section.dataset.agSig = sig;
  section.innerHTML = buildOverviewContextHtml(
    breakdown,
    state.language,
    state.collapsed,
    state.expandedKeys,
    cacheInput
  );
}

const SYSTEM_SETTINGS_NAV_IDS = new Set([
  'General',
  'App',
  'Appearance',
  'Shortcuts',
  'Notifications',
  'Models',
  'Browser',
  'Developer',
  'Running',
  'Conversations',
  'Provide Feedback',
  'Account'
]);

let settingsNavSeq = 0;

function waitForElement<T>(probe: () => T | null, timeoutMs = 1500): Promise<T | null> {
  const immediate = probe();
  if (immediate) return Promise.resolve(immediate);
  return new Promise((resolve) => {
    const deadline = Date.now() + timeoutMs;
    const tick = () => {
      const hit = probe();
      if (hit || Date.now() >= deadline) {
        resolve(hit);
        return;
      }
      setTimeout(tick, 25);
    };
    setTimeout(tick, 25);
  });
}

function findHostSettingsDialog(): HTMLElement | null {
  const dialogs = document.querySelectorAll<HTMLElement>('[role="dialog"]:not(#ag-live-metrics-tooltip)');
  for (let i = 0; i < dialogs.length; i++) {
    if (dialogs[i].querySelector('[data-testid^="settings-nav-item-"]')) {
      return dialogs[i];
    }
  }
  return null;
}

function extractSidebarActiveProjectName(): string {
  const selected = document.querySelector('[data-testid="conversation-row-sidebar"][data-selected="true"]');
  if (!selected) return '';
  let cur: Element | null = selected;
  while (cur && cur.getAttribute('data-testid') !== 'conversation-list-sidebar') {
    const prev = cur.previousElementSibling;
    if (prev) {
      const header = prev.matches('[data-testid="project-header"]')
        ? prev
        : prev.querySelector('[data-testid="project-header"]');
      if (header) {
        return readElementText(header);
      }
    }
    cur = cur.parentElement;
  }
  return '';
}

function resolveTargetSettingsNavItem(dialog: HTMLElement): HTMLElement | null {
  const navItems = Array.from(dialog.querySelectorAll<HTMLElement>('[data-testid^="settings-nav-item-"]'));
  const hasProjectParam = Boolean(new URLSearchParams(window.location.search).get('project'));

  if (hasProjectParam) {
    const sidebarProject = extractSidebarActiveProjectName();
    if (sidebarProject) {
      const targetId = `settings-nav-item-${sidebarProject}`;
      const match = navItems.find((el) => el.getAttribute('data-testid') === targetId);
      if (match) return match;
    }
    const title = document.title || '';
    const byTitle = navItems.find((el) => {
      const id = (el.getAttribute('data-testid') || '').slice('settings-nav-item-'.length);
      return id && !SYSTEM_SETTINGS_NAV_IDS.has(id) && title.includes(` - ${id} - `);
    });
    if (byTitle) return byTitle;
  }

  return navItems.find((el) => el.getAttribute('data-testid') === 'settings-nav-item-Conversations') || null;
}

const SETTINGS_SECTION_ALIASES: Record<HostSettingsSection, ReadonlySet<string>> = {
  Skills: new Set(['skills', 'skill', 'スキル', '스킬']),
  Rules: new Set(['rules', '规则', 'ルール', '규칙']),
  Plugins: new Set(['plugins', '插件', 'プラグイン', '플러그인'])
};

function findVisibleSettingsSectionButton(
  dialog: HTMLElement,
  sectionName: HostSettingsSection
): HTMLButtonElement | null {
  const aliases = SETTINGS_SECTION_ALIASES[sectionName];
  const buttons = dialog.querySelectorAll<HTMLButtonElement>('button[aria-expanded]');
  for (let i = 0; i < buttons.length; i++) {
    const btn = buttons[i];
    if (btn.getBoundingClientRect().height <= 0) continue;
    const h3 = btn.querySelector('h3');
    if (!h3) continue;
    if (aliases.has(readElementText(h3).toLowerCase())) {
      return btn;
    }
  }
  return null;
}

/** 打开宿主 Settings 弹窗并跳转展开当前项目（或 Conversations）的对应章节。 */
async function openHostSettingsSection(sectionName: HostSettingsSection): Promise<void> {
  const seq = ++settingsNavSeq;
  let dialog = findHostSettingsDialog();
  if (!dialog) {
    const settingsBtn = document.querySelector<HTMLElement>('[data-testid="settings-button"]');
    if (!settingsBtn) return;
    settingsBtn.click();
    dialog = await waitForElement(findHostSettingsDialog, 1500);
    if (!dialog || seq !== settingsNavSeq) return;
  }

  const navItem = resolveTargetSettingsNavItem(dialog);
  if (navItem && !navItem.classList.contains('bg-sidebar-secondary')) {
    navItem.click();
  }

  const sectionBtn = await waitForElement(
    () => (dialog ? findVisibleSettingsSectionButton(dialog, sectionName) : null),
    1000
  );
  if (!sectionBtn || seq !== settingsNavSeq) return;

  if (sectionBtn.getAttribute('aria-expanded') === 'false') {
    sectionBtn.click();
  }

  const alignToSection = (behavior: ScrollBehavior) => {
    if (seq !== settingsNavSeq || !sectionBtn.isConnected) return;
    sectionBtn.style.scrollMarginTop = '28px';
    sectionBtn.scrollIntoView({ behavior, block: 'start' });
  };

  const scrollerTop = () => dialog?.getBoundingClientRect().top ?? 0;
  const runAlignedScroll = () => {
    alignToSection('auto');
    // 宿主项目页会在切页后异步展开 breakdown/Skills 列表，延时二次校准一次落点
    setTimeout(() => {
      if (seq !== settingsNavSeq || !sectionBtn.isConnected) return;
      const offset = sectionBtn.getBoundingClientRect().top - scrollerTop();
      if (Math.abs(offset - 28) > 12) {
        alignToSection('smooth');
      }
    }, 200);
  };

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(runAlignedScroll);
  } else {
    setTimeout(runAlignedScroll, 16);
  }
}

function bindSectionInteractions(): void {
  if (typeof document === 'undefined') return;
  if (agGlobal.__ag_overview_context_cleanup) return;

  const onClick = (e: Event) => {
    const target = e.target as Element | null;
    const btn = target?.closest?.(`#${OVERVIEW_CONTEXT_SECTION_ID} [data-ag-ctx-action]`) as HTMLElement | null;
    if (!btn) return;
    e.stopPropagation();

    const state = getOrCreateState();
    const action = btn.getAttribute('data-ag-ctx-action');
    if (action === 'toggle-collapse') {
      state.collapsed = !state.collapsed;
      renderOverviewContextSection();
    } else if (action === 'toggle-key') {
      const key = btn.getAttribute('data-ag-ctx-key');
      if (!key) return;
      const wasOpen = state.expandedKeys.has(key);
      if (wasOpen) {
        state.expandedKeys.delete(key);
      } else {
        state.expandedKeys.add(key);
      }
      renderOverviewContextSection();
      if (!wasOpen && !btn.classList.contains('ag-ov-ctx-drawer-btn')) {
        const drawers = document.querySelectorAll<HTMLElement>(
          `#${OVERVIEW_CONTEXT_SECTION_ID} .ag-ov-ctx-drawer-btn`
        );
        for (let i = 0; i < drawers.length; i++) {
          if (drawers[i].getAttribute('data-ag-ctx-key') === key) {
            drawers[i].scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
            break;
          }
        }
      }
    } else if (action === 'open-settings') {
      const section = btn.getAttribute('data-ag-ctx-section') as HostSettingsSection | null;
      if (section === 'Skills' || section === 'Rules' || section === 'Plugins') {
        void openHostSettingsSection(section);
      }
    }
  };

  const onMove = (e: Event) => {
    const chart = (e.target as Element | null)?.closest?.(
      `#${OVERVIEW_CONTEXT_SECTION_ID} .ag-ov-ctx-cache-chart`
    ) as HTMLElement | null;
    if (!chart) return;
    const readout = chart.parentElement?.querySelector<HTMLElement>('.ag-ov-ctx-cache-readout');
    const cursor = chart.querySelector<HTMLElement>('.ag-ov-ctx-cache-cursor');
    const activeDot = chart.querySelector<HTMLElement>('.ag-ov-ctx-cache-dot.is-active');
    const hits = (chart.getAttribute('data-ag-cache-hits') || '').split(',').map(Number);
    const tiers = (chart.getAttribute('data-ag-cache-tiers') || '').split(',');
    if (!readout || hits.length === 0) return;
    const rect = chart.getBoundingClientRect();
    const ratio = rect.width > 0 ? Math.min(1, Math.max(0, ((e as MouseEvent).clientX - rect.left) / rect.width)) : 0;
    const idx = Math.min(hits.length - 1, Math.floor(ratio * hits.length));
    const turns = Number(chart.getAttribute('data-ag-cache-turns')) || hits.length;
    const turnNo = Math.min(turns, Math.round(((idx + 0.5) / hits.length) * turns));
    const t = getLocaleStrings(getOrCreateState().language);
    const tone = hitToneClass(hits[idx]);
    readout.innerHTML = `<span class="${tone}">${escapeHtml(t.cacheTurn(Math.max(1, turnNo)))} · ${hits[idx].toFixed(1)}%${tiers[idx] === 'break' ? ' ⚠' : ''}</span>`;
    const xPct = sparkXAt(idx, hits.length);
    const yPct = (sparkYAt(hits[idx]) / SPARK_H) * 100;
    if (cursor) {
      cursor.style.left = `${xPct.toFixed(2)}%`;
      cursor.style.opacity = '1';
    }
    if (activeDot) {
      activeDot.style.left = `${xPct.toFixed(2)}%`;
      activeDot.style.top = `${yPct.toFixed(2)}%`;
      activeDot.className = `ag-ov-ctx-cache-dot is-active ${tone}`;
      activeDot.style.opacity = '1';
    }
  };

  const onLeave = (e: Event) => {
    const chart = (e.target as Element | null)?.closest?.(
      `#${OVERVIEW_CONTEXT_SECTION_ID} .ag-ov-ctx-cache-chart`
    ) as HTMLElement | null;
    if (!chart) return;
    const related = (e as MouseEvent).relatedTarget as Node | null;
    if (related && chart.contains(related)) return;
    const readout = chart.parentElement?.querySelector<HTMLElement>('.ag-ov-ctx-cache-readout');
    const cursor = chart.querySelector<HTMLElement>('.ag-ov-ctx-cache-cursor');
    const activeDot = chart.querySelector<HTMLElement>('.ag-ov-ctx-cache-dot.is-active');
    if (readout) {
      const defaultText = readout.getAttribute('data-ag-default') || '';
      const defaultTone = readout.getAttribute('data-ag-default-tone') || '';
      readout.innerHTML = defaultTone
        ? `<span class="${escapeHtml(defaultTone)}">${escapeHtml(defaultText)}</span>`
        : escapeHtml(defaultText);
    }
    if (cursor) cursor.style.opacity = '0';
    if (activeDot) activeDot.style.opacity = '0';
  };

  document.addEventListener('click', onClick, true);
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('mouseout', onLeave, true);
  agGlobal.__ag_overview_context_cleanup = () => {
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('mouseout', onLeave, true);
  };
}

let ctxScheduler: RafScheduler | null = null;

export function initOverviewContext(
  enabled: boolean,
  language: AuraConfig['language'] = 'default'
): void {
  uninstallOverviewContext();
  const state = getOrCreateState();
  state.enabled = enabled;
  state.language = language;
  if (!enabled || typeof document === 'undefined') return;

  bindSectionInteractions();
  renderOverviewContextSection();

  ctxScheduler = createRafScheduler(() => renderOverviewContextSection(), 30);

  if (typeof MutationObserver !== 'undefined' && document.body) {
    agGlobal.__ag_overview_context_observer = subscribeBodyMutations(
      () => {
        if (
          document.getElementById(OVERVIEW_CONTEXT_SECTION_ID) ||
          document.querySelector('[data-testid="overview-panel"]')
        ) {
          ctxScheduler?.schedule();
        }
      },
      { childList: true, filterOwn: true, ignoreProse: true }
    );
  }

  registerCleanup('overview-context', uninstallOverviewContext);
}

export function uninstallOverviewContext(): void {
  unregisterCleanup('overview-context');
  ctxScheduler?.cancel();
  ctxScheduler = null;
  if (agGlobal.__ag_overview_context_observer) {
    try {
      agGlobal.__ag_overview_context_observer.disconnect();
    } catch {}
    agGlobal.__ag_overview_context_observer = null;
  }
  if (agGlobal.__ag_overview_context_cleanup) {
    try {
      agGlobal.__ag_overview_context_cleanup();
    } catch {}
    agGlobal.__ag_overview_context_cleanup = null;
  }
  if (agGlobal.__ag_overview_ctx_state) {
    agGlobal.__ag_overview_ctx_state.enabled = false;
  }
  if (typeof document !== 'undefined') {
    document.getElementById(OVERVIEW_CONTEXT_SECTION_ID)?.remove();
  }
}
