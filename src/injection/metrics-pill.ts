import { resolveWidgetLocale } from '../shared/config-schema';
import type { AuraConfig, LiveMetricsPayload, SelectorsConfig, WidgetLocale } from '../types';
import {
  createRafScheduler,
  positionAnchoredSurface,
  registerCleanup,
  subscribeBodyMutations,
  unregisterCleanup,
  type RafScheduler
} from './dom-hub';
import {
  closeSidePanel,
  extractActiveCascadeId,
  findHostRuntime,
  getInstalledSidecarViews,
  getSidePanelConversationPane,
  isInLeftSidebar,
  launchSidecarView,
  openSidePanelTab,
  readElementText,
  resolveActivePanelScope
} from './host-bridge';
import { renderOverviewContextSection } from './overview-context';
import { agGlobal } from './types';

const METRICS_PILL_ARIA_LABELS: Partial<Record<WidgetLocale, string>> = {
  'zh-CN': '左键打开实时遥测卡片，右键打开 Aura 偏好设置',
  'ja-JP': 'クリックでテレメトリカードを開く（右クリックで環境設定）',
  'ko-KR': '클릭하여 실시간 텔레메트리 카드 열기 (우클릭으로 환경설정)'
};

function extractCascadeId(): string {
  return extractActiveCascadeId({ fallbackWatched: false });
}

function extractActiveModelLabel(): string {
  try {
    const btn = document.querySelector('[data-testid="model-selector-trigger"]');
    return btn ? readElementText(btn) : '';
  } catch {
    return '';
  }
}

const METRICS_PILL_ID = 'ag-live-metrics-pill';
const LEGACY_CONTEXT_PILL_ID = 'ag-live-context-pill';
const NATIVE_CONTEXT_BTN_SELECTOR = 'button[data-testid="context-usage-indicator"]';
const NATIVE_CONTEXT_PANEL_SELECTOR = '[data-testid="context-usage-panel"]';
const NATIVE_CONTEXT_PCT_ID = 'ag-native-context-pct';
const NATIVE_CONTEXT_PANEL_ID = 'ag-native-context-panel';
const CONTEXT_PENDING_PILL_ID = 'ag-context-pending-pill';
const TOOLTIP_ID = 'ag-live-metrics-tooltip';
const MAX_SESSION_CACHE_SIZE = 20;

const PENDING_ACTIVITY_SVG =
  '<svg class="ag-pill-ico ag-pill-ico-main" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/></svg>';
const PENDING_METRICS_HTML = `${PENDING_ACTIVITY_SVG}<span class="ag-pill-seg ag-pill-seg-speed"><span class="ag-pill-val">--</span><span class="ag-pill-unit">t/s</span></span>`;

function buildPendingContextHtml(pct = 0): string {
  const clamped = Math.min(100, Math.max(0, Math.round(pct)));
  const tone = clamped >= 90 ? 'ag-ctx-crit' : clamped >= 75 ? 'ag-ctx-warn' : 'ag-ctx-ok';
  const radius = 5.5;
  const circ = 2 * Math.PI * radius;
  const filled = ((clamped / 100) * circ).toFixed(2);
  return `<span class="ag-ctx-pill-inner ${tone}"><svg class="ag-pill-ring ${tone}" width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><circle class="ag-ring-track" cx="8" cy="8" r="${radius}" fill="none" stroke-width="2.2"/><circle class="ag-ring-fill" cx="8" cy="8" r="${radius}" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="${filled} ${circ.toFixed(2)}" transform="rotate(-90 8 8)"/></svg><span class="ag-pill-val">${clamped}%</span></span>`;
}

let cachedTooltipHtml = '';
const sessionMetricsCache = new Map<string, LiveMetricsPayload>();

function cacheSessionMetrics(payload: LiveMetricsPayload): void {
  if (!payload.hasData || !payload.cascadeId) return;
  if (sessionMetricsCache.has(payload.cascadeId)) {
    sessionMetricsCache.delete(payload.cascadeId);
  }
  sessionMetricsCache.set(payload.cascadeId, payload);
  if (sessionMetricsCache.size > MAX_SESSION_CACHE_SIZE) {
    const oldest = sessionMetricsCache.keys().next().value;
    if (oldest) sessionMetricsCache.delete(oldest);
  }
}

export function openWebSessionFromCapsule(explicitCid?: string): void {
  const conversationId =
    (explicitCid && /^[0-9a-f-]{36}$/i.test(explicitCid) ? explicitCid : '') ||
    extractCascadeId() ||
    agGlobal.__ag_watched_cascade_id ||
    agGlobal.__ag_last_metrics?.cascadeId ||
    '';

  if (typeof agGlobal.__agOpenWebConsole === 'function') {
    try {
      agGlobal.__agOpenWebConsole(
        JSON.stringify(
          conversationId
            ? {
                tab: 'sessions',
                conversationId
              }
            : {}
        )
      );
      return;
    } catch {
      // Fall back to direct browser open when CDP binding is unavailable
    }
  }

  const query = conversationId ? `?conversationId=${encodeURIComponent(conversationId)}#sessions` : '';
  try {
    window.open?.(`http://127.0.0.1:51980/web/${query}`, '_blank', 'noopener');
  } catch {}
}

function syncOpenTriggerState(isOpen: boolean): void {
  const el = document.getElementById(METRICS_PILL_ID);
  if (!el) return;
  el.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  if (isOpen) {
    el.setAttribute('data-ag-open', 'true');
  } else {
    el.removeAttribute('data-ag-open');
  }
}

function resolveCardHtml(): string {
  if (cachedTooltipHtml) return cachedTooltipHtml;
  const last = agGlobal.__ag_last_metrics;
  if (!last || !last.hasData) return '';
  return last.tooltipHtml || '';
}

function hideMetricsTooltipNow(restoreFocus = false): void {
  const tt = document.getElementById(TOOLTIP_ID);
  const wasVisible = tt?.getAttribute('data-visible') === '1';
  tt?.removeAttribute('data-visible');
  syncOpenTriggerState(false);
  if (restoreFocus && wasVisible) {
    document.getElementById(METRICS_PILL_ID)?.focus?.();
  }
}

function positionTriggerTooltip(trigger: HTMLElement, tt: HTMLElement): void {
  const pos = positionAnchoredSurface(tt, trigger, {
    preferredPlacement: 'top',
    align: 'start',
    gap: 10,
    margin: 10,
    minWidth: 268,
    maxWidth: 304,
    fallbackWidth: 284,
    fallbackHeight: 190
  });
  if (!pos) return;
  tt.setAttribute('data-placement', pos.placement);
  tt.setAttribute('data-align', 'left');
  tt.setAttribute('data-ag-card', 'metrics');
}

function showTriggerTooltipNow(trigger: HTMLElement): void {
  const tt = ensureMetricsTooltip();
  const html = resolveCardHtml();
  if (!tt || !html) return;
  if (tt.innerHTML !== html) {
    tt.innerHTML = html;
  }
  positionTriggerTooltip(trigger, tt);
  tt.setAttribute('data-visible', '1');
  syncOpenTriggerState(true);
}

function toggleTriggerTooltip(trigger: HTMLElement): void {
  const tt = ensureMetricsTooltip();
  if (tt?.getAttribute('data-visible') === '1') {
    hideMetricsTooltipNow();
    return;
  }
  showTriggerTooltipNow(trigger);
}

function bindTooltipInteractions(tt: HTMLElement): void {
  tt.setAttribute('role', 'dialog');
  tt.setAttribute('aria-modal', 'false');
  tt.setAttribute('data-ag-bound', '1');

  tt.onmouseover = (e: MouseEvent) => {
    const bar = (e?.target as Element | null)?.closest?.('[data-ag-bar-readout]') as Element | null;
    const readout = tt.querySelector?.('.ag-pop-chart-readout') as HTMLElement | null;
    if (!bar || !readout) return;
    const nextHtml = bar.getAttribute?.('data-ag-bar-readout');
    if (nextHtml) {
      readout.innerHTML = nextHtml;
    }
  };

  tt.onmouseout = (e: MouseEvent) => {
    const bar = (e?.target as Element | null)?.closest?.('[data-ag-bar-readout]') as Element | null;
    if (!bar) return;
    const related = (e?.relatedTarget as Element | null)?.closest?.('[data-ag-bar-readout]') as Element | null;
    if (related) return;
    const readout = tt.querySelector?.('.ag-pop-chart-readout') as HTMLElement | null;
    const fallback = readout?.getAttribute?.('data-ag-default');
    if (readout && typeof fallback === 'string') {
      readout.innerHTML = fallback;
    }
  };

  tt.onclick = (e: MouseEvent) => {
    const rawTarget = e?.target as Element | null;
    e?.stopPropagation?.();
    const target = rawTarget?.closest?.('[data-ag-tt-action]') as HTMLElement | null;
    if (!target) return;
    const action = target.getAttribute('data-ag-tt-action');
    if (action === 'close') {
      hideMetricsTooltipNow(true);
      return;
    }
    hideMetricsTooltipNow();
    if (action === 'open-web') {
      openWebSessionFromCapsule();
    } else if (action === 'open-settings') {
      toggleAuraSidecar();
    } else if (action === 'toggle-overview') {
      toggleOverviewPanel();
    }
  };
}

function ensureMetricsTooltip(): HTMLElement | null {
  let tt = document.getElementById(TOOLTIP_ID);
  if (!tt && document.body) {
    tt = document.createElement('div');
    tt.id = TOOLTIP_ID;
    tt.setAttribute('role', 'dialog');
    tt.setAttribute('aria-modal', 'false');
    document.body.appendChild(tt);
  } else if (tt && tt.parentElement !== document.body && document.body) {
    document.body.appendChild(tt);
  }
  if (tt) {
    bindTooltipInteractions(tt);
  }
  return tt;
}

function findFooterRow(box: HTMLElement | null): Element | null {
  if (!box) return null;
  const rows = box.querySelectorAll('div.flex.w-full.items-center.justify-between');
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    if (r.querySelector('[data-testid="model-selector-trigger"], [data-testid="send-button"]')) {
      return r;
    }
  }
  return rows[rows.length - 1] || null;
}

const AURA_SIDECAR_ID = 'aura-dashboard/dashboard';
const AURA_TAB_ID = `sidecar__${AURA_SIDECAR_ID}__/`;

const TOGGLE_PANEL_BUTTON_SELECTOR = [
  'button[data-testid="toggle-aux-sidebar"]',
  'button[aria-label="Toggle Side Panel"]',
  'button[aria-label="显示/隐藏侧边栏"]',
  'button[aria-label="切换侧边面板"]',
  'button[aria-label="サイドパネルを切り替え"]',
  'button[aria-label="サイド パネルの切り替え"]',
  'button[aria-label="측면 패널 표시/숨기기"]',
  'button[aria-label="측면 패널 전환"]'
].join(', ');

const TOGGLE_OVERVIEW_BUTTON_SELECTOR = [
  'button[data-testid="toggle-overview-panel"]',
  'button[aria-label="Toggle Overview Panel"]',
  'button[aria-label="显示/隐藏概览面板"]',
  'button[aria-label="切换概览面板"]',
  'button[aria-label="概要パネルを切り替え"]',
  'button[aria-label="概要パネルの切り替え"]',
  'button[aria-label="개요 패널 전환"]'
].join(', ');

let cancelPendingSidecarActivation: (() => void) | null = null;

function isElementVisible(el: HTMLElement | null | undefined): boolean {
  if (!el || el.hasAttribute?.('hidden') || el.getAttribute?.('aria-hidden') === 'true') {
    return false;
  }
  let isFixed = false;
  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    try {
      const style = window.getComputedStyle(el);
      if (style?.display === 'none' || style?.visibility === 'hidden') return false;
      isFixed = style?.position === 'fixed';
    } catch {}
  }
  if ((el.offsetWidth ?? 0) <= 0 || (el.offsetHeight ?? 0) <= 0) return false;
  return isFixed || !('offsetParent' in el) || el.offsetParent !== null;
}

function findHeaderToggleButton(selector: string): HTMLButtonElement | null {
  const candidates = Array.from(document.querySelectorAll<HTMLButtonElement>(selector)).filter(
    (btn) => !isInLeftSidebar(btn)
  );
  return candidates.find(isElementVisible) ?? candidates[0] ?? null;
}

function findAuraAuxTab(): HTMLElement | null {
  const exact = document.querySelector<HTMLElement>(`.agy-aux-tab[data-tab-id="${AURA_TAB_ID}"]`);
  if (exact && !isInLeftSidebar(exact)) return exact;
  const tabs = Array.from(document.querySelectorAll<HTMLElement>('.agy-aux-tab, button.agy-aux-tab')).filter(
    (tab) => {
      if (isInLeftSidebar(tab)) return false;
      const tabId = tab.getAttribute?.('data-tab-id') ?? '';
      return (
        tabId === AURA_TAB_ID ||
        tabId.includes('aura-dashboard') ||
        (tab.innerText || tab.textContent || tab.getAttribute?.('title') || tab.getAttribute?.('aria-label') || '').includes('Aura Dashboard')
      );
    }
  );
  return tabs.find(isElementVisible) ?? tabs[0] ?? null;
}

function getSidecarUiState() {
  const toggleBtn = findHeaderToggleButton(TOGGLE_PANEL_BUTTON_SELECTOR);
  const auraTab = findAuraAuxTab();
  const auraIframeVisible = Array.from(
    document.querySelectorAll<HTMLIFrameElement>('iframe[src*="aura-dashboard"]')
  ).some(isElementVisible);
  const explicitOpen = Array.from(
    document.querySelectorAll<HTMLElement>('[data-aux-pane-open="true"], [data-side-panel-open="true"]')
  ).some((el) => !isInLeftSidebar(el));
  const visibleSlots = Array.from(
    document.querySelectorAll<HTMLElement>('[data-testid="sidecar-iframe-slot"][data-visible="true"]')
  ).filter((el) => !isInLeftSidebar(el) && isElementVisible(el));
  const isPanelOpen =
    explicitOpen || toggleBtn?.getAttribute?.('aria-expanded') === 'true' || visibleSlots.length > 0 || auraIframeVisible;

  const auraSlotActive = visibleSlots.some((el) =>
    (el.getAttribute?.('data-sidecar-id') ?? '').includes('aura-dashboard')
  );
  const auraHeaderActive = Array.from(document.querySelectorAll<HTMLElement>('[data-active-tab-id]')).some((el) => {
    const id = el.getAttribute?.('data-active-tab-id') ?? '';
    return id === AURA_TAB_ID || id.includes('aura-dashboard');
  });
  const auraTabSelected = Boolean(
    auraTab && (auraTab.classList?.contains('bg-secondary') || auraTab.getAttribute?.('aria-selected') === 'true')
  );

  return {
    toggleBtn,
    auraTab,
    isPanelOpen,
    isAuraActive: isPanelOpen && (auraIframeVisible || auraSlotActive || auraHeaderActive || auraTabSelected)
  };
}

function navigateToAuraTabRoute(): void {
  if (typeof window === 'undefined' || !window.location?.href || typeof window.history?.replaceState !== 'function') {
    return;
  }
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('tab') !== AURA_TAB_ID) {
      url.searchParams.set('tab', AURA_TAB_ID);
      window.history.replaceState(window.history.state ?? null, '', `${url.pathname}${url.search}${url.hash}`);
    }
    const popEvent =
      typeof PopStateEvent === 'function'
        ? new PopStateEvent('popstate', { state: window.history.state ?? null })
        : typeof Event === 'function'
          ? new Event('popstate')
          : ({ type: 'popstate' } as Event);
    window.dispatchEvent?.(popEvent);
  } catch {}
}

function tryToggleAuraViaRedux(): boolean {
  const runtime = findHostRuntime();
  if (!runtime.store) return false;
  const scope = resolveActivePanelScope(runtime.store);
  if (!scope) return false;

  const pane = getSidePanelConversationPane(runtime.store, scope);
  const isAuraActive =
    pane.isOpen && (pane.activeTabId === AURA_TAB_ID || pane.activeTabId.includes('aura-dashboard'));
  if (isAuraActive) {
    return closeSidePanel(runtime, scope);
  }

  const existingTab = pane.tabs.find((t) => t.id === AURA_TAB_ID || t.id.includes('aura-dashboard'));
  if (existingTab) {
    return openSidePanelTab(runtime, scope, existingTab.content, { tabId: existingTab.id });
  }

  const views = getInstalledSidecarViews(runtime.featureManager, scope.cascadeId);
  const auraView = views.find((v) => v.sidecarId === AURA_SIDECAR_ID || v.sidecarId.includes('aura-dashboard'));
  return auraView ? launchSidecarView(runtime, scope, scope.cascadeId, auraView) : false;
}

function scheduleAuraTabActivation(): void {
  let cancelled = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  const stepScheduler = createRafScheduler(() => attempt(3));

  const cancel = () => {
    cancelled = true;
    stepScheduler.cancel();
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };
  cancelPendingSidecarActivation = cancel;

  const finish = () => {
    if (cancelPendingSidecarActivation === cancel) cancelPendingSidecarActivation = null;
  };

  const attempt = (left: number) => {
    if (cancelled) return;
    const state = getSidecarUiState();
    if (state.isAuraActive) {
      finish();
      return;
    }
    if (state.isPanelOpen && state.auraTab) {
      state.auraTab.click();
      finish();
      return;
    }
    if (left <= 1) {
      finish();
      return;
    }
    retryTimer = setTimeout(() => {
      retryTimer = null;
      attempt(left - 1);
    }, 35);
  };

  stepScheduler.schedule();
}

export function toggleAuraSidecar(): void {
  try {
    if (cancelPendingSidecarActivation) {
      cancelPendingSidecarActivation();
      cancelPendingSidecarActivation = null;
    }
    if (tryToggleAuraViaRedux()) return;

    const { toggleBtn, auraTab, isPanelOpen, isAuraActive } = getSidecarUiState();
    if (isPanelOpen) {
      if (isAuraActive) toggleBtn?.click();
      else if (auraTab) auraTab.click();
      else navigateToAuraTabRoute();
      return;
    }

    navigateToAuraTabRoute();
    if (!toggleBtn) return;
    toggleBtn.click();
    scheduleAuraTabActivation();
  } catch {}
}

export function toggleOverviewPanel(): void {
  try {
    findHeaderToggleButton(TOGGLE_OVERVIEW_BUTTON_SELECTOR)?.click();
  } catch {}
}

function getTriggerAriaLabel(language?: AuraConfig['language'] | null): string {
  const widgetLang = resolveWidgetLocale(language);
  return (
    METRICS_PILL_ARIA_LABELS[widgetLang] ??
    'Click to inspect live telemetry card; right-click for Aura Preferences'
  );
}

function syncTriggerAccessibility(
  trigger: HTMLElement,
  language?: AuraConfig['language'] | null
): void {
  trigger.removeAttribute('title');
  trigger.setAttribute('role', 'button');
  trigger.setAttribute('tabindex', '0');
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', TOOLTIP_ID);
  if (!trigger.hasAttribute('aria-expanded')) {
    trigger.setAttribute('aria-expanded', 'false');
  }
  trigger.setAttribute('aria-label', getTriggerAriaLabel(language));
}

function bindTriggerHandlers(trigger: HTMLElement): void {
  trigger.onmouseenter = null;
  trigger.onmouseleave = null;
  trigger.onfocus = null;
  trigger.onblur = null;

  trigger.onclick = (e: MouseEvent) => {
    e?.stopPropagation?.();
    toggleTriggerTooltip(trigger);
  };

  trigger.oncontextmenu = (e: MouseEvent) => {
    e?.preventDefault?.();
    e?.stopPropagation?.();
    hideMetricsTooltipNow();
    toggleAuraSidecar();
  };

  trigger.onkeydown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      toggleTriggerTooltip(trigger);
    } else if (e.key === 'Escape') {
      hideMetricsTooltipNow(true);
    }
  };
}

function createTriggerElement(
  id: string,
  textId: string,
  language?: AuraConfig['language'] | null
): HTMLElement {
  const el = document.createElement('div');
  el.id = id;
  el.setAttribute('data-v', '6');
  el.setAttribute('data-ag-row-mode', 'middle');
  syncTriggerAccessibility(el, language);
  el.innerHTML = `<span id="${textId}"></span>`;
  bindTriggerHandlers(el);
  return el;
}

function setPillsDisplay(display: 'none' | 'inline-flex'): void {
  const el = document.getElementById(METRICS_PILL_ID);
  if (el && el.style.display !== display) {
    el.style.display = display;
  }
}

function findNativeContextButton(): HTMLElement | null {
  const inputBoxId = agGlobal.__ag_metrics_config?.selectors?.inputBoxId;
  const box = inputBoxId ? document.getElementById(inputBoxId) : null;
  const scoped = box?.querySelector?.(NATIVE_CONTEXT_BTN_SELECTOR) as HTMLElement | null;
  if (scoped) return scoped;
  const candidates = document.querySelectorAll<HTMLElement>(NATIVE_CONTEXT_BTN_SELECTOR);
  for (let i = 0; i < candidates.length; i++) {
    if (!isInLeftSidebar(candidates[i])) return candidates[i];
  }
  return null;
}

function findNativeContextPanel(): HTMLElement | null {
  const panels = document.querySelectorAll<HTMLElement>(NATIVE_CONTEXT_PANEL_SELECTOR);
  for (let i = 0; i < panels.length; i++) {
    if (!isInLeftSidebar(panels[i])) return panels[i];
  }
  return null;
}

function parseNativeContextPct(btn: Element): number | null {
  const aria = btn.getAttribute?.('aria-label') || '';
  const m = aria.match(/(\d+(?:\.\d+)?)\s*%/);
  if (m) {
    const val = Number(m[1]);
    if (Number.isFinite(val)) {
      return Math.max(0, Math.min(100, Math.round(val)));
    }
  }
  const circles = btn.querySelectorAll?.('circle');
  if (circles) {
    for (let i = circles.length - 1; i >= 0; i--) {
      const c = circles[i];
      const dashArray = Number.parseFloat(c.getAttribute?.('stroke-dasharray') || '');
      const dashOffset = Number.parseFloat(c.getAttribute?.('stroke-dashoffset') || '');
      if (Number.isFinite(dashArray) && dashArray > 0 && Number.isFinite(dashOffset)) {
        const ratio = (dashArray - dashOffset) / dashArray;
        return Math.max(0, Math.min(100, Math.round(ratio * 100)));
      }
    }
  }
  return null;
}

function resolveActivePayload(
  explicitPayload?: LiveMetricsPayload | null,
  currentId?: string
): LiveMetricsPayload | null {
  const cid = currentId ?? extractCascadeId();
  if (explicitPayload && explicitPayload.hasData && (!cid || explicitPayload.cascadeId === cid)) {
    return explicitPayload;
  }
  if (cid) {
    const cached = sessionMetricsCache.get(cid);
    if (cached?.hasData) return cached;
  }
  const last = agGlobal.__ag_last_metrics;
  if (last && last.hasData && (!cid || last.cascadeId === cid)) {
    return last;
  }
  return null;
}

function clearNativeContextEnhancements(): void {
  document.getElementById(CONTEXT_PENDING_PILL_ID)?.remove();
  document.getElementById(NATIVE_CONTEXT_PCT_ID)?.remove();
  document.getElementById(NATIVE_CONTEXT_PANEL_ID)?.remove();
  const btn = findNativeContextButton();
  btn?.querySelector?.(`#${NATIVE_CONTEXT_PCT_ID}`)?.remove?.();
  btn?.removeAttribute?.('data-ag-ctx-tone');
}

function mountContextPendingPill(
  activePayload: LiveMetricsPayload | null,
  currentId: string
): void {
  if (!currentId) {
    document.getElementById(CONTEXT_PENDING_PILL_ID)?.remove();
    return;
  }

  const inputBoxId = agGlobal.__ag_metrics_config?.selectors?.inputBoxId;
  const box = inputBoxId ? document.getElementById(inputBoxId) : null;
  if (!box) return;

  const permBtn = box.querySelector?.('button[data-testid="permissions-selector-trigger"]') as HTMLElement | null;
  const fallbackLeft = findFooterRow(box)?.children[0] as HTMLElement | undefined;
  const hostParent = permBtn?.parentElement ?? fallbackLeft ?? null;
  if (!hostParent) return;

  let pendingEl = document.getElementById(CONTEXT_PENDING_PILL_ID) as HTMLElement | null;
  if (!pendingEl) {
    pendingEl = document.createElement('div');
    pendingEl.id = CONTEXT_PENDING_PILL_ID;
    pendingEl.setAttribute('aria-hidden', 'true');
  }

  const hasReadyPct = Boolean(activePayload && typeof activePayload.ctxPct === 'number');
  const targetState = hasReadyPct ? 'ready' : 'pending';
  if (pendingEl.getAttribute('data-ag-state') !== targetState) {
    pendingEl.setAttribute('data-ag-state', targetState);
  }

  const pct = hasReadyPct ? Math.max(0, Math.round(activePayload!.ctxPct!)) : 0;
  const html = buildPendingContextHtml(pct);
  if (pendingEl.innerHTML !== html) {
    pendingEl.innerHTML = html;
  }

  if (permBtn && permBtn.parentElement === hostParent) {
    if (pendingEl.parentElement !== hostParent || permBtn.nextElementSibling !== pendingEl) {
      if (typeof permBtn.after === 'function') {
        permBtn.after(pendingEl);
      } else if (typeof hostParent.insertBefore === 'function') {
        hostParent.insertBefore(pendingEl, permBtn.nextElementSibling);
      } else {
        hostParent.appendChild(pendingEl);
      }
    }
  } else if (pendingEl.parentElement !== hostParent) {
    hostParent.appendChild(pendingEl);
  }
}

function syncNativeContextButton(
  activePayload: LiveMetricsPayload | null,
  enabled: boolean,
  currentId: string
): void {
  const btn = findNativeContextButton();
  if (!enabled) {
    document.getElementById(CONTEXT_PENDING_PILL_ID)?.remove();
    btn?.querySelector?.(`#${NATIVE_CONTEXT_PCT_ID}`)?.remove?.();
    btn?.removeAttribute?.('data-ag-ctx-tone');
    return;
  }

  if (!btn) {
    mountContextPendingPill(activePayload, currentId);
    return;
  }

  document.getElementById(CONTEXT_PENDING_PILL_ID)?.remove();

  const resolvedPct =
    activePayload && typeof activePayload.ctxPct === 'number'
      ? Math.max(0, Math.round(activePayload.ctxPct))
      : parseNativeContextPct(btn);

  if (resolvedPct === null && !currentId) {
    btn.querySelector?.(`#${NATIVE_CONTEXT_PCT_ID}`)?.remove?.();
    btn.removeAttribute?.('data-ag-ctx-tone');
    return;
  }

  const pct = resolvedPct ?? 0;
  const tone = pct >= 90 ? 'crit' : pct >= 75 ? 'warn' : 'ok';
  if (btn.getAttribute('data-ag-ctx-tone') !== tone) {
    btn.setAttribute('data-ag-ctx-tone', tone);
  }

  let pctEl = btn.querySelector?.(`#${NATIVE_CONTEXT_PCT_ID}`) as HTMLElement | null;
  if (!pctEl) {
    pctEl = document.createElement('span');
    pctEl.id = NATIVE_CONTEXT_PCT_ID;
    pctEl.className = 'ag-native-ctx-pct ag-pill-val';
    pctEl.setAttribute('aria-hidden', 'true');
    btn.appendChild(pctEl);
  }
  const nextText = `${pct}%`;
  if (pctEl.textContent !== nextText) {
    pctEl.textContent = nextText;
  }
}

function bindNativeContextPanelInteractions(panel: HTMLElement): void {
  panel.onclick = (e: MouseEvent) => {
    const rawTarget = e?.target as Element | null;
    const target = rawTarget?.closest?.('[data-ag-tt-action]') as HTMLElement | null;
    if (!target) return;
    e?.stopPropagation?.();
    const action = target.getAttribute('data-ag-tt-action');
    if (action === 'toggle-overview') {
      const triggerBtn = findNativeContextButton();
      if (triggerBtn?.getAttribute?.('aria-expanded') === 'true') {
        triggerBtn.click();
      }
      toggleOverviewPanel();
    }
  };
}

function syncNativeContextPopover(
  activePayload: LiveMetricsPayload | null,
  enabled: boolean
): void {
  const nativePanel = findNativeContextPanel();
  const html = activePayload?.contextTooltipHtml || '';

  if (!enabled || !nativePanel || !html) {
    document.getElementById(NATIVE_CONTEXT_PANEL_ID)?.remove();
    return;
  }

  const parent = nativePanel.parentElement;
  if (!parent) return;

  let customPanel = document.getElementById(NATIVE_CONTEXT_PANEL_ID) as HTMLElement | null;
  if (!customPanel) {
    customPanel = document.createElement('div');
    customPanel.id = NATIVE_CONTEXT_PANEL_ID;
    customPanel.className = 'ag-native-ctx-panel';
  }

  bindNativeContextPanelInteractions(customPanel);

  if (customPanel.parentElement !== parent || customPanel.nextElementSibling !== nativePanel) {
    if (typeof nativePanel.before === 'function') {
      nativePanel.before(customPanel);
    } else if (typeof parent.insertBefore === 'function') {
      parent.insertBefore(customPanel, nativePanel);
    } else {
      parent.appendChild(customPanel);
    }
  }

  if (customPanel.innerHTML !== html) {
    customPanel.innerHTML = html;
  }
}

function syncNativeContextUi(
  explicitPayload?: LiveMetricsPayload | null,
  currentId?: string
): void {
  const cfg = agGlobal.__ag_metrics_config;
  const enabled = Boolean(cfg?.enabled);
  const resolvedId = currentId ?? extractCascadeId();
  const activePayload = enabled ? resolveActivePayload(explicitPayload, resolvedId) : null;
  syncNativeContextButton(activePayload, enabled, resolvedId);
  syncNativeContextPopover(activePayload, enabled);
}

let metricsMountScheduler: RafScheduler | null = null;

export function uninstallMetricsCapsule(): void {
  unregisterCleanup('metrics-pill');
  metricsMountScheduler?.cancel();
  metricsMountScheduler = null;
  if (cancelPendingSidecarActivation) {
    cancelPendingSidecarActivation();
    cancelPendingSidecarActivation = null;
  }
  if (agGlobal.__ag_metrics_dom_observer) {
    try {
      agGlobal.__ag_metrics_dom_observer.disconnect();
    } catch {}
    agGlobal.__ag_metrics_dom_observer = null;
  }
  if (agGlobal.__ag_sidebar_selection_observer) {
    try {
      agGlobal.__ag_sidebar_selection_observer.disconnect();
    } catch {}
    agGlobal.__ag_sidebar_selection_observer = null;
  }
  if (agGlobal.__ag_metrics_route_watcher) {
    clearInterval(agGlobal.__ag_metrics_route_watcher);
    agGlobal.__ag_metrics_route_watcher = null;
  }
  if (typeof document !== 'undefined') {
    document.getElementById(METRICS_PILL_ID)?.remove();
    document.getElementById(LEGACY_CONTEXT_PILL_ID)?.remove();
    document.getElementById(TOOLTIP_ID)?.remove();
    clearNativeContextEnhancements();
  }
}

export function initMetricsCapsule(
  enabled: boolean,
  selectors: SelectorsConfig,
  language: AuraConfig['language'] = 'default'
): (forceLayout?: boolean) => HTMLElement | null {
  sessionMetricsCache.clear();
  agGlobal.__ag_metrics_config = { enabled, selectors, language };
  agGlobal.__ag_hide_metrics_tooltip_fn = hideMetricsTooltipNow;

  document.getElementById(LEGACY_CONTEXT_PILL_ID)?.remove();

  const existingTooltip = document.getElementById(TOOLTIP_ID);
  if (existingTooltip) {
    bindTooltipInteractions(existingTooltip);
    hideMetricsTooltipNow();
  }

  const existingPill = document.getElementById(METRICS_PILL_ID);
  if (existingPill) {
    syncTriggerAccessibility(existingPill, language);
    bindTriggerHandlers(existingPill);
  }

  metricsMountScheduler?.cancel();
  metricsMountScheduler = null;
  if (agGlobal.__ag_metrics_dom_observer) {
    try {
      agGlobal.__ag_metrics_dom_observer.disconnect();
    } catch {}
    agGlobal.__ag_metrics_dom_observer = null;
  }
  if (agGlobal.__ag_sidebar_selection_observer) {
    try {
      agGlobal.__ag_sidebar_selection_observer.disconnect();
    } catch {}
    agGlobal.__ag_sidebar_selection_observer = null;
  }

  const ensureFooterTrigger = (
    leftGroup: HTMLElement,
    id: string,
    textId: string,
    lang: AuraConfig['language']
  ): HTMLElement => {
    let el = document.getElementById(id);
    if (!el) {
      el = createTriggerElement(id, textId, lang);
      leftGroup.appendChild(el);
      return el;
    }
    if (el.dataset?.agBoundLang !== lang) {
      syncTriggerAccessibility(el, lang);
      bindTriggerHandlers(el);
      if (el.dataset) el.dataset.agBoundLang = lang;
    }
    if (el.getAttribute('data-ag-row-mode') !== 'middle') {
      el.setAttribute('data-ag-row-mode', 'middle');
    }
    if (el.parentElement !== leftGroup) {
      leftGroup.appendChild(el);
    }
    return el;
  };

  const ensureMetricsPill = (_forceLayout = false): HTMLElement | null => {
    const cfg = agGlobal.__ag_metrics_config;
    if (!cfg || !cfg.enabled) {
      setPillsDisplay('none');
      clearNativeContextEnhancements();
      hideMetricsTooltipNow();
      return null;
    }

    const box = document.getElementById(cfg.selectors.inputBoxId);
    if (!box) return null;
    const bottomRow = findFooterRow(box);
    const leftGroup = bottomRow?.children[0];
    if (!bottomRow || !(leftGroup instanceof HTMLElement)) return null;

    if (bottomRow.getAttribute('data-ag-row-mode') !== 'middle') {
      bottomRow.setAttribute('data-ag-row-mode', 'middle');
    }

    return ensureFooterTrigger(
      leftGroup,
      METRICS_PILL_ID,
      'ag-live-metrics-text',
      cfg.language ?? 'default'
    );
  };

  agGlobal.__ag_ensure_metrics_pill_fn = ensureMetricsPill;

  agGlobal.__ag_render_metrics = (payload: LiveMetricsPayload | null) => {
    try {
      const cfg = agGlobal.__ag_metrics_config;
      if (!cfg?.enabled) {
        clearNativeContextEnhancements();
        return;
      }
      agGlobal.__ag_last_metrics = payload;
      if (payload?.hasData) {
        cacheSessionMetrics(payload);
      }
      renderOverviewContextSection(payload);
      const currentId = extractCascadeId();
      syncNativeContextUi(payload, currentId);

      const pill = ensureMetricsPill();
      const ttEl = ensureMetricsTooltip();
      if (!pill) return;

      if (!currentId) {
        setPillsDisplay('none');
        pill.removeAttribute('data-ag-state');
        cachedTooltipHtml = '';
        hideMetricsTooltipNow();
        return;
      }

      if (!payload || !payload.hasData || payload.cascadeId !== currentId) {
        const textEl = pill.querySelector('#ag-live-metrics-text');
        if (textEl && textEl.innerHTML !== PENDING_METRICS_HTML) {
          textEl.innerHTML = PENDING_METRICS_HTML;
        }
        pill.setAttribute('data-ag-state', 'pending');
        if (pill.style.display !== 'inline-flex') {
          pill.style.display = 'inline-flex';
        }
        cachedTooltipHtml = '';
        hideMetricsTooltipNow();
        return;
      }

      pill.setAttribute('data-ag-state', 'ready');

      const textEl = pill.querySelector('#ag-live-metrics-text');
      if (textEl && typeof payload.inlineHtml === 'string' && textEl.innerHTML !== payload.inlineHtml) {
        textEl.innerHTML = payload.inlineHtml;
      }

      cachedTooltipHtml = typeof payload.tooltipHtml === 'string' ? payload.tooltipHtml : '';

      if (ttEl && ttEl.getAttribute('data-visible') === '1') {
        if (!cachedTooltipHtml) {
          hideMetricsTooltipNow();
        } else {
          if (ttEl.innerHTML !== cachedTooltipHtml) {
            ttEl.innerHTML = cachedTooltipHtml;
          }
          positionTriggerTooltip(pill, ttEl);
        }
      }

      if (pill.style.display !== 'inline-flex') {
        pill.style.display = 'inline-flex';
      }
    } catch {}
  };

  const checkRouteAndMountMetrics = (explicitCid?: string) => {
    try {
      if (document.hidden) return;
      const cfg = agGlobal.__ag_metrics_config;
      if (!cfg) return;

      const box = document.getElementById(cfg.selectors.inputBoxId);
      const hasBranchPillInBox = Boolean(box?.querySelector(cfg.selectors.branchPillInBox));
      const isHome =
        !explicitCid &&
        (hasBranchPillInBox ||
          Boolean(document.querySelector(cfg.selectors.homeGreeting)) ||
          window.location.pathname === '/' ||
          !window.location.pathname.startsWith('/c/'));
      const pageType = isHome ? 'home' : 'chat';
      if (document.documentElement.getAttribute('data-ag-page-type') !== pageType) {
        document.documentElement.setAttribute('data-ag-page-type', pageType);
      }

      if (!cfg.enabled) {
        setPillsDisplay('none');
        clearNativeContextEnhancements();
        return;
      }

      const cid = explicitCid || extractCascadeId();
      const modelLabel = extractActiveModelLabel();
      if (!cid) {
        agGlobal.__ag_watched_cascade_id = '';
        agGlobal.__ag_watched_model_label = '';
        setPillsDisplay('none');
        cachedTooltipHtml = '';
        hideMetricsTooltipNow();
        syncNativeContextUi(null, '');
        return;
      }

      const cachedForCid =
        sessionMetricsCache.get(cid) ??
        (agGlobal.__ag_last_metrics &&
        agGlobal.__ag_last_metrics.cascadeId === cid &&
        agGlobal.__ag_last_metrics.hasData
          ? agGlobal.__ag_last_metrics
          : null);

      if (cid !== agGlobal.__ag_watched_cascade_id) {
        agGlobal.__ag_watched_cascade_id = cid;
        agGlobal.__ag_watched_model_label = modelLabel;
        agGlobal.__ag_render_metrics?.(cachedForCid ?? { cascadeId: cid, hasData: false });
        try {
          agGlobal.__agRequestMetrics?.(cid);
        } catch {}
        try {
          agGlobal.__ag_on_session_change?.(cid);
        } catch {}
      } else {
        if (modelLabel && modelLabel !== agGlobal.__ag_watched_model_label) {
          agGlobal.__ag_watched_model_label = modelLabel;
          try {
            agGlobal.__agRequestMetrics?.(cid);
          } catch {}
        }
        const pill = ensureMetricsPill();
        if (pill && pill.style.display !== 'inline-flex') {
          agGlobal.__ag_render_metrics?.(cachedForCid ?? { cascadeId: cid, hasData: false });
        } else {
          syncNativeContextUi(cachedForCid ?? agGlobal.__ag_last_metrics ?? null, cid);
        }
      }
    } catch {}
  };

  agGlobal.__ag_check_route_fn = checkRouteAndMountMetrics;

  if (!agGlobal.__ag_history_hook_installed) {
    agGlobal.__ag_history_hook_installed = true;
    const triggerRouteCheck = () => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          setTimeout(() => {
            agGlobal.__ag_check_route_fn?.();
          }, 0);
        });
      }
      setTimeout(() => {
        agGlobal.__ag_check_route_fn?.();
      }, 120);
    };

    const wrapHistory = (method: 'pushState' | 'replaceState') => {
      const orig = history[method];
      if (typeof orig !== 'function') return;
      history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
        const ret = orig.apply(this, args);
        triggerRouteCheck();
        return ret;
      };
    };

    wrapHistory('pushState');
    wrapHistory('replaceState');
    window.addEventListener('popstate', triggerRouteCheck);

    const onPotentialNavigation = (e: Event) => {
      const target = e.target as Element | null;
      if (!target) return;

      const targetRow = target.closest?.('[data-testid="conversation-row-sidebar"]') as HTMLElement | null;
      const targetCid = targetRow?.getAttribute?.('data-cascade-id');
      if (targetCid && /^[0-9a-f-]{36}$/i.test(targetCid)) {
        if (targetCid !== agGlobal.__ag_watched_cascade_id) {
          agGlobal.__ag_check_route_fn?.(targetCid);
        }
        triggerRouteCheck();
        return;
      }

      if (
        target.closest?.(
          '[data-testid="conversation-row-sidebar"], aside, nav, [class*="sidebar"], [class*="conversation"]'
        )
      ) {
        triggerRouteCheck();
      }
    };
    document.addEventListener('pointerdown', (e: Event) => {
      const tt = document.getElementById(TOOLTIP_ID);
      if (!tt || tt.getAttribute('data-visible') !== '1') return;
      const target = e.target as Element | null;
      if (target?.closest?.(`#${TOOLTIP_ID}, #${METRICS_PILL_ID}`)) {
        return;
      }
      agGlobal.__ag_hide_metrics_tooltip_fn?.();
    }, true);
    document.addEventListener('click', onPotentialNavigation, { capture: true, passive: true });
    document.addEventListener('keydown', onPotentialNavigation, { capture: true, passive: true });
    document.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        agGlobal.__ag_hide_metrics_tooltip_fn?.(true);
      }
    });
    window.addEventListener('resize', () => agGlobal.__ag_hide_metrics_tooltip_fn?.());
    window.addEventListener('blur', () => agGlobal.__ag_hide_metrics_tooltip_fn?.());

    window.addEventListener('focus', () => {
      if (document.hidden) return;
      const cid = extractCascadeId();
      if (cid) {
        try {
          agGlobal.__ag_on_session_change?.(cid);
        } catch {}
      }
      agGlobal.__ag_check_route_fn?.();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        const cid = extractCascadeId();
        if (cid) {
          try {
            agGlobal.__ag_on_session_change?.(cid);
          } catch {}
        }
        agGlobal.__ag_check_route_fn?.();
      } else {
        agGlobal.__ag_hide_metrics_tooltip_fn?.();
      }
    });
  }

  if (typeof MutationObserver !== 'undefined' && document.body) {
    agGlobal.__ag_sidebar_selection_observer = subscribeBodyMutations(
      (mutations) => {
        for (const m of mutations) {
          const el = m.target as HTMLElement;
          if (el?.getAttribute?.('data-selected') === 'true') {
            const newCid = el.getAttribute?.('data-cascade-id');
            if (newCid && /^[0-9a-f-]{36}$/i.test(newCid) && newCid !== agGlobal.__ag_watched_cascade_id) {
              agGlobal.__ag_check_route_fn?.(newCid);
              break;
            }
          }
        }
      },
      { childList: false, attributes: true, attributeFilter: ['data-selected'], filterOwn: true }
    );

    metricsMountScheduler = createRafScheduler(() => {
      agGlobal.__ag_check_route_fn?.();
    });

    agGlobal.__ag_metrics_dom_observer = subscribeBodyMutations(
      () => {
        syncNativeContextUi();
        metricsMountScheduler?.schedule();
      },
      { childList: true, filterOwn: true, ignoreProse: true }
    );
  }

  if (agGlobal.__ag_metrics_route_watcher) {
    clearInterval(agGlobal.__ag_metrics_route_watcher);
    agGlobal.__ag_metrics_route_watcher = null;
  }
  agGlobal.__ag_metrics_route_watcher = setInterval(() => {
    agGlobal.__ag_check_route_fn?.();
  }, 3000);
  checkRouteAndMountMetrics();

  registerCleanup('metrics-pill', uninstallMetricsCapsule);
  return ensureMetricsPill;
}
