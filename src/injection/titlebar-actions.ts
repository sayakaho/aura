import {
  createDefaultTitlebarConfig,
  normalizeTitlebarConfig,
  resolveWidgetLocale,
  TITLEBAR_ACTION_IDS
} from '../shared/config-schema';
import { escapeHtml } from '../shared/format';
import type { AuraConfig, TitlebarActionId, TitlebarQuickActionsConfig, WidgetLocale } from '../types';
import {
  createRafScheduler,
  registerCleanup,
  subscribeBodyMutations,
  unregisterCleanup,
  type Disconnectable
} from './dom-hub';
import {
  closeFloatingMenu,
  isFloatingMenuOpen,
  openFloatingMenu
} from './floating-menu';
import {
  closeSidePanel,
  extractActiveCascadeId,
  findHostRuntime,
  getInstalledSidecarViews,
  getSidePanelConversationPane,
  launchSidecarView,
  openSidePanelTab,
  postAuraBridgeAction,
  resolveActivePanelScope,
  type InstalledSidecarView
} from './host-bridge';
import { agGlobal } from './types';

export const TITLEBAR_ACTIONS_CONTAINER_ID = 'ag-titlebar-quick-actions';
export const TITLEBAR_MORE_SECTION_ID = 'ag-titlebar-more-toolbar-section';
export const TITLEBAR_PLUGINS_POPOVER_ID = 'ag-titlebar-plugins-popover';
export const TITLEBAR_LIVE_REGION_ID = 'ag-titlebar-live-region';

const NATIVE_STORAGE_KEY = 'aura.titlebarQuickActions.v1';
const DRAG_THRESHOLD_PX = 5;

interface TitlebarLocaleStrings {
  toolbarAria: string;
  moreSectionTitle: string;
  managePlugins: string;
  noPlugins: string;
  sideQuestionDisabledHint: string;
  dragHint: string;
  movedAnnouncement: (label: string, pos: number, total: number) => string;
  cancelledAnnouncement: (label: string) => string;
  toggledAnnouncement: (label: string, visible: boolean) => string;
  labels: Record<TitlebarActionId, string>;
}

const TITLEBAR_I18N: Record<WidgetLocale, TitlebarLocaleStrings> = {
  default: {
    toolbarAria: 'Quick sidebar tools',
    moreSectionTitle: 'Quick Toolbar',
    managePlugins: 'Manage Plugins',
    noPlugins: 'No plugin panels available',
    sideQuestionDisabledHint: 'Open a conversation to start a Side Question',
    dragHint: 'Drag to reorder · Alt+Arrows',
    movedAnnouncement: (label, pos, total) => `${label} moved to position ${pos} of ${total}`,
    cancelledAnnouncement: (label) => `Cancelled reordering ${label}`,
    toggledAnnouncement: (label, visible) => `${label} shortcut ${visible ? 'shown' : 'hidden'}`,
    labels: {
      browser: 'Browser',
      sideQuestion: 'Side Question',
      plugins: 'Plugins',
      files: 'Files'
    }
  },
  'zh-CN': {
    toolbarAria: '侧边栏快捷工具',
    moreSectionTitle: '快捷图标',
    managePlugins: '管理插件',
    noPlugins: '暂无可用插件面板',
    sideQuestionDisabledHint: '进入会话后即可发起 Side Question',
    dragHint: '拖动排序 · Alt+方向键',
    movedAnnouncement: (label, pos, total) => `已将「${label}」移至第 ${pos}/${total} 位`,
    cancelledAnnouncement: (label) => `已取消调整「${label}」顺序`,
    toggledAnnouncement: (label, visible) => `已${visible ? '显示' : '隐藏'}「${label}」快捷图标`,
    labels: {
      browser: '浏览器',
      sideQuestion: 'Side Question',
      plugins: 'Plugins',
      files: 'Files'
    }
  },
  'ja-JP': {
    toolbarAria: 'サイドバークイックツール',
    moreSectionTitle: 'クイックアイコン',
    managePlugins: 'プラグインを管理',
    noPlugins: '利用可能なプラグインがありません',
    sideQuestionDisabledHint: '会話を開くと Side Question を開始できます',
    dragHint: 'ドラッグで並び替え · Alt+矢印キー',
    movedAnnouncement: (label, pos, total) => `${label} を ${pos}/${total} 番目に移動しました`,
    cancelledAnnouncement: (label) => `${label} の並び替えをキャンセルしました`,
    toggledAnnouncement: (label, visible) => `${label} アイコンを${visible ? '表示' : '非表示'}にしました`,
    labels: {
      browser: 'ブラウザ',
      sideQuestion: 'Side Question',
      plugins: 'Plugins',
      files: 'Files'
    }
  },
  'ko-KR': {
    toolbarAria: '사이드바 빠른 도구',
    moreSectionTitle: '빠른 아이콘',
    managePlugins: '플러그인 관리',
    noPlugins: '사용 가능한 플러그인 패널이 없습니다',
    sideQuestionDisabledHint: '대화에서 Side Question을 시작할 수 있습니다',
    dragHint: '드래그하여 순서 변경 · Alt+화살표',
    movedAnnouncement: (label, pos, total) => `${label}을(를) ${pos}/${total} 위치로 이동했습니다`,
    cancelledAnnouncement: (label) => `${label} 순서 변경을 취소했습니다`,
    toggledAnnouncement: (label, visible) => `${label} 아이콘을 ${visible ? '표시' : '숨김'} 처리했습니다`,
    labels: {
      browser: '브라우저',
      sideQuestion: 'Side Question',
      plugins: 'Plugins',
      files: 'Files'
    }
  }
};

function getLocale(language: AuraConfig['language'] | WidgetLocale): TitlebarLocaleStrings {
  return TITLEBAR_I18N[resolveWidgetLocale(language)];
}

const ACTION_ICON_PATHS: Record<TitlebarActionId, { viewBox: string; path: string; fill?: boolean }> = {
  browser: {
    viewBox: '0 -960 960 960',
    fill: true,
    path: 'M480-100q-78.84,0-148.2-29.92T211.18-211.13T129.93-331.76T100-479.93t29.92-148.2t81.21-120.68t120.63-81.25T479.93-860t148.2,29.92t120.68,81.21t81.25,120.63T860-480.07t-29.92,148.2T748.87-211.18T628.24-129.93T480.07-100ZM480-162q33-41 53.5-82.5T566-340H394q13,53 33.5,95.5T480-162Zm-86-18q-23-41-37-77t-22-83H196q27,62 77,105.5T394-180Zm172,0q71-22 121-65.5T764-340H625q-8,47-22,83t-37,77ZM174-400H325q-3-21-4-40.5t-1-39.5t1-39.5t4-40.5H174q-7,20-10.5,39.5T160-480t3.5,40.5T174-400Zm212,0H574q4-24 5-42t1-38t-1-38t-5-42H386q-4,24-5,42t-1,38t1,38t5,42Zm249,0H786q7-20 10.5-39.5T800-480t-3.5-40.5T786-560H635q3,21 4,40.5t1,39.5t-1,39.5t-4,40.5Zm-10-220H764q-27-62-77-105.5T566-780q23,41 37,77t22,83ZM394-620H566q-13-53-33.5-95.5T480-798q-33,41-53.5,82.5T394-620ZM196-620H335q8-47 22-83t37-77q-71,22-121,65.5T196-620Z'
  },
  sideQuestion: {
    viewBox: '0 -960 960 960',
    fill: true,
    path: 'M250-410H570v-60H250v60Zm0-120H690v-60H250v60Zm0-120H690v-60H250v60ZM100-130V-787.69Q100-818 121-839t51.31-21H787.69Q818-860 839-839t21,51.31V-520H800V-787.69q0-4.62-3.85-8.46T787.69-800H172.31q-4.62,0-8.46,3.85T160-787.69v512.31L245.38-360H540v60H270L100-130Zm620,30v-120H600v-60H720v-120h60v120H900v60H780v120H720Z'
  },
  plugins: {
    viewBox: '0 -960 960 960',
    fill: true,
    path: 'M208.85-197.69H713.46q3.85,0 6.35-2.69t2.5-6.54V-359q0-11 5.88-20.23t16.5-13.08l14.54-6.77q18.31-6.85 29.54-23.54T800-461.15q0-21.62-11.23-38.42t-29.54-24.04l-13.92-6.15q-10.62-3.85-16.81-12.77t-6.19-20.54V-715.38q0-4.23-2.5-6.73t-6.35-2.5H565.69q-13.46,0-23.23-8.35t-11.77-21.81l-3.08-20.92q-3.77-25.85-22.38-43.92t-44.08-18.08q-26.08,0-44.69,18.08t-22.38,43.92L391-754.77q-2,13.46-11.77,21.81T356-724.62H208.46q-3.46,0-5.96,2.5t-2.5,6.73V-624q51.77,17.15 84.15,62.04t32.38,100.81q0,57.31-32.19,102.19T200-297.69v90.77q0,3.85 2.5,6.54t6.35,2.69Zm0,60q-29,0-48.92-20.12T140-206.92V-323.85q0-9.85 6.65-17t16.5-9.15q39.77-8.38 66.58-38.62t26.81-72.54q0-39.77-26.81-70.08t-66.58-40.46q-9.85-2.62-16.5-9.96T140-598.85V-715.38q0-28.77 20.04-49t48.42-20.23H334.69q6.62-47.92 42.15-80.5t84.31-32.58q48.15,0 83.69,32.58t42.77,80.5H713.46q28.38,0 48.61,20.23t20.23,49v136.69q34.85,14.15 56.27,46.23T860-461.15q0,39.08-21.42,70.96t-56.27,46.58v136.69q0,29-20.23,49.11t-48.61,20.12H208.85Z'
  },
  files: {
    viewBox: '0 -960 960 960',
    fill: true,
    path: 'M252.31-100Q222-100 201-121t-21-51.31V-787.69Q180-818 201-839t51.31-21H570L780-650v477.69Q780-142 759-121t-51.31,21H252.31ZM540-620V-800H252.31q-4.62,0-8.46,3.85T240-787.69v615.38q0,4.62 3.85,8.46t8.46,3.85H707.69q4.62,0 8.46-3.85t3.85-8.46V-620H540Z'
  }
};

export function renderActionIconSvg(id: TitlebarActionId, size = 18): string {
  const spec = ACTION_ICON_PATHS[id];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${spec.viewBox}" fill="currentColor" aria-hidden="true" class="pointer-events-none outline-none shrink-0"><path d="${spec.path}"></path></svg>`;
}

export function reorderActionIds(
  order: readonly TitlebarActionId[],
  draggedId: TitlebarActionId,
  beforeVisibleId: TitlebarActionId | null
): TitlebarActionId[] {
  const normalized = normalizeTitlebarConfig({ order }).order;
  const filtered = normalized.filter((id) => id !== draggedId);
  if (beforeVisibleId === null) {
    filtered.push(draggedId);
    return filtered;
  }
  const idx = filtered.indexOf(beforeVisibleId);
  if (idx < 0) {
    filtered.push(draggedId);
    return filtered;
  }
  filtered.splice(idx, 0, draggedId);
  return filtered;
}

export function getVisibleOrderedActions(prefs: TitlebarQuickActionsConfig): TitlebarActionId[] {
  return prefs.order.filter((id) => prefs.enabled[id] === true);
}

export function buildMoreMenuSwitchesHtml(
  prefs: TitlebarQuickActionsConfig,
  language: AuraConfig['language']
): string {
  const t = getLocale(language);
  const rows = prefs.order
    .map((id) => {
      const checked = prefs.enabled[id] === true;
      const label = t.labels[id];
      const inputId = `ag-tb-switch-${id}`;
      return [
        `<label class="ag-tb-more-row" for="${inputId}" data-ag-tb-switch-row="${id}">`,
        `<span class="ag-tb-more-label">${renderActionIconSvg(id, 16)}<span class="truncate">${escapeHtml(label)}</span></span>`,
        `<input id="${inputId}" type="checkbox" switch class="ag-tb-switch" data-ag-tb-switch="${id}" aria-label="${escapeHtml(label)}"${checked ? ' checked' : ''}>`,
        `</label>`
      ].join('');
    })
    .join('');

  return [
    `<div class="ag-tb-more-divider" role="separator"></div>`,
    `<div class="ag-tb-more-heading">${escapeHtml(t.moreSectionTitle)}</div>`,
    `<div class="ag-tb-more-list">${rows}</div>`
  ].join('');
}

export function buildPluginsPopoverHtml(
  views: InstalledSidecarView[],
  language: AuraConfig['language']
): string {
  const t = getLocale(language);
  if (views.length === 0) {
    return `<div class="ag-fm-empty" data-testid="plugins-submenu-empty">${escapeHtml(t.noPlugins)}</div>`;
  }

  const listHtml = views
    .map((view, idx) => {
      const fallbackSvg = renderActionIconSvg('plugins', 16);
      const iconHtml = view.logoUrl
        ? `<span class="ag-fm-icon" aria-hidden="true"><img src="${escapeHtml(view.logoUrl)}" alt="" referrerpolicy="no-referrer"><span class="ag-fm-icon-fallback" style="display:none">${fallbackSvg}</span></span>`
        : `<span class="ag-fm-icon" aria-hidden="true">${fallbackSvg}</span>`;
      return [
        `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-testid="ag-plugins-menu-item" data-ag-plugin-idx="${idx}" data-sidecar-id="${escapeHtml(view.sidecarId)}">`,
        iconHtml,
        `<span class="ag-fm-item-label">${escapeHtml(view.title)}</span>`,
        `</button>`
      ].join('');
    })
    .join('');

  return `<div class="ag-fm-list" role="none">${listHtml}</div>`;
}

interface TitlebarModuleState {
  prefs: TitlebarQuickActionsConfig;
  language: AuraConfig['language'];
  pluginLogos: Record<string, string>;
  pluginsViews: InstalledSidecarView[];
  suppressClickUntil: number;
  liveRegionTimer: ReturnType<typeof setTimeout> | null;
  storeUnsubscribe: (() => void) | null;
}

const moduleState: TitlebarModuleState = {
  prefs: createDefaultTitlebarConfig(),
  language: 'default',
  pluginLogos: {},
  pluginsViews: [],
  suppressClickUntil: 0,
  liveRegionTimer: null,
  storeUnsubscribe: null
};

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function announceLive(text: string, delayMs = 0): void {
  if (typeof document === 'undefined' || !text) return;
  let region = document.getElementById(TITLEBAR_LIVE_REGION_ID);
  if (!region && document.body) {
    region = document.createElement('span');
    region.id = TITLEBAR_LIVE_REGION_ID;
    region.className = 'ag-sr-only';
    region.setAttribute('role', 'status');
    region.setAttribute('aria-live', 'polite');
    document.body.appendChild(region);
  }
  if (!region) return;
  if (moduleState.liveRegionTimer) {
    clearTimeout(moduleState.liveRegionTimer);
    moduleState.liveRegionTimer = null;
  }
  region.textContent = '';
  const write = () => {
    if (region) region.textContent = text;
  };
  if (delayMs > 0) {
    moduleState.liveRegionTimer = setTimeout(write, delayMs);
  } else {
    queueMicrotask(write);
  }
}

function persistPrefs(next: TitlebarQuickActionsConfig): void {
  moduleState.prefs = normalizeTitlebarConfig(next);
  try {
    if (typeof agGlobal.nativeStorage?.updateItems === 'function') {
      void agGlobal.nativeStorage.updateItems({
        [NATIVE_STORAGE_KEY]: JSON.stringify(moduleState.prefs)
      });
    }
  } catch {}
  postAuraBridgeAction('save-titlebar-prefs', { titlebar: moduleState.prefs });
}

function moveElementBefore(container: HTMLElement, item: HTMLElement, referenceNode: Element | null): boolean {
  const proto = typeof Element !== 'undefined' ? (Element.prototype as any) : null;
  if (proto && typeof proto.moveBefore === 'function') {
    try {
      (container as any).moveBefore(item, referenceNode);
      return true;
    } catch {}
  }
  if (referenceNode) {
    referenceNode.before(item);
  } else {
    container.append(item);
  }
  return false;
}

function animateFlipReorder(
  container: HTMLElement,
  beforeRects: Map<HTMLElement, DOMRect>,
  draggedItem?: HTMLElement | null,
  releasedRect?: DOMRect | null,
  onDone?: () => void
): void {
  if (prefersReducedMotion()) {
    onDone?.();
    return;
  }
  const items = Array.from(container.querySelectorAll<HTMLElement>('button[data-ag-toolbar-action]'));
  for (const el of items) {
    if (typeof el.getAnimations === 'function') {
      el.getAnimations().forEach((a) => a.finish());
    }
  }

  const deltas: Array<{ el: HTMLElement; dx: number; dy: number }> = [];
  for (const el of items) {
    const oldRect = el === draggedItem && releasedRect ? releasedRect : beforeRects.get(el);
    if (!oldRect) continue;
    const newRect = el.getBoundingClientRect();
    const dx = oldRect.left - newRect.left;
    const dy = oldRect.top - newRect.top;
    if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) {
      deltas.push({ el, dx, dy });
    }
  }

  const pendingAnims: Animation[] = [];
  for (const { el, dx, dy } of deltas) {
    if (typeof el.animate === 'function') {
      pendingAnims.push(
        el.animate(
          [{ translate: `${dx}px ${dy}px` }, { translate: '0px 0px' }],
          { duration: 180, easing: 'cubic-bezier(0.2, 0, 0, 1)' }
        )
      );
    }
  }

  if (pendingAnims.length === 0) {
    onDone?.();
    return;
  }
  void Promise.allSettled(pendingAnims.map((a) => a.finished)).then(() => onDone?.());
}

function findMoreActionsButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="titlebar-more-actions"]');
}

function findToolbarButtonRow(): HTMLElement | null {
  const moreBtn = findMoreActionsButton();
  const row = moreBtn?.parentElement;
  if (row && row.closest('[data-testid="pane-titlebar-toolbar"]')) {
    return row;
  }
  return document.querySelector<HTMLElement>('[data-testid="pane-titlebar-toolbar"] > div');
}

function isActionActiveInSidePanel(id: TitlebarActionId): { active: boolean; disabled: boolean } {
  const runtime = findHostRuntime();
  const scope = resolveActivePanelScope(runtime.store);
  if (id === 'sideQuestion') {
    const canSideQuestion = scope?.kind === 'cascadeId';
    if (!canSideQuestion) return { active: false, disabled: true };
  }

  const pane = getSidePanelConversationPane(runtime.store, scope);
  if (!pane.isOpen || !pane.activeTabId) {
    return { active: false, disabled: false };
  }
  const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId);
  const contentType = activeTab?.content?.type;

  if (id === 'browser') {
    const isBrowser =
      contentType === 'customView' && activeTab?.content?.customView?.customPaneKey === 'browser';
    return { active: isBrowser, disabled: false };
  }
  if (id === 'sideQuestion') {
    return { active: contentType === 'sideQuestionView', disabled: false };
  }
  if (id === 'files') {
    return { active: contentType === 'fileView' || contentType === 'fileExplorer', disabled: false };
  }
  return { active: false, disabled: false };
}

function triggerToolbarAction(id: TitlebarActionId, buttonEl: HTMLElement, shiftKey = false): void {
  if (id === 'plugins') {
    togglePluginsPopover(buttonEl);
    return;
  }

  closePluginsPopover(false);
  const runtime = findHostRuntime();
  const scope = resolveActivePanelScope(runtime.store);

  if (id === 'sideQuestion') {
    if (!scope || scope.kind !== 'cascadeId') return;
    const pane = getSidePanelConversationPane(runtime.store, scope);
    const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId);
    if (pane.isOpen && activeTab?.content?.type === 'sideQuestionView' && !shiftKey) {
      closeSidePanel(runtime, scope);
      return;
    }
    const existing = !shiftKey
      ? pane.tabs.find((t) => t.content?.type === 'sideQuestionView')
      : undefined;
    if (existing) {
      openSidePanelTab(runtime, scope, existing.content, { tabId: existing.id, focusPolicy: 'composer' });
    } else {
      openSidePanelTab(
        runtime,
        scope,
        { type: 'sideQuestionView', sideQuestionView: {} },
        { tabId: 'side_question__draft', focusPolicy: 'composer' }
      );
    }
    return;
  }

  if (id === 'browser') {
    if (!scope) return;
    const pane = getSidePanelConversationPane(runtime.store, scope);
    const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId);
    const activeIsBrowser =
      activeTab?.content?.type === 'customView' &&
      activeTab?.content?.customView?.customPaneKey === 'browser';
    if (pane.isOpen && activeIsBrowser && !shiftKey) {
      closeSidePanel(runtime, scope);
      return;
    }
    const existing = !shiftKey
      ? pane.tabs.find(
          (t) =>
            t.content?.type === 'customView' &&
            t.content?.customView?.customPaneKey === 'browser'
        )
      : undefined;
    if (existing) {
      openSidePanelTab(runtime, scope, existing.content, { tabId: existing.id });
    } else {
      const tabId = `browser__${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      openSidePanelTab(
        runtime,
        scope,
        {
          type: 'customView',
          customView: {
            customPaneKey: 'browser',
            serializedInputs: JSON.stringify({ tabId, initialUrl: '' })
          }
        },
        { tabId }
      );
    }
    return;
  }

  if (id === 'files') {
    if (!scope) {
      document.querySelector<HTMLElement>('[data-testid="overview-panel-row-files"]')?.click();
      return;
    }
    const pane = getSidePanelConversationPane(runtime.store, scope);
    const activeTab = pane.tabs.find((t) => t.id === pane.activeTabId);
    if (pane.isOpen && (activeTab?.content?.type === 'fileView' || activeTab?.content?.type === 'fileExplorer')) {
      closeSidePanel(runtime, scope);
      return;
    }
    const existing = pane.tabs.find((t) => t.content?.type === 'fileView');
    if (existing) {
      openSidePanelTab(runtime, scope, existing.content, { tabId: existing.id, keepOpen: true });
    } else {
      openSidePanelTab(
        runtime,
        scope,
        { type: 'fileView', fileView: {} },
        { tabId: 'file__empty', keepOpen: true }
      );
    }
  }
}

function closePluginsPopover(restoreFocus: boolean): void {
  if (isFloatingMenuOpen(TITLEBAR_PLUGINS_POPOVER_ID)) {
    closeFloatingMenu(restoreFocus);
  }
}

function togglePluginsPopover(trigger: HTMLElement): void {
  if (isFloatingMenuOpen(TITLEBAR_PLUGINS_POPOVER_ID)) {
    closeFloatingMenu(false);
    return;
  }

  const runtime = findHostRuntime();
  const cascadeId = extractActiveCascadeId();
  moduleState.pluginsViews = getInstalledSidecarViews(
    runtime.featureManager,
    cascadeId,
    runtime.pluginsContext,
    moduleState.pluginLogos
  );

  openFloatingMenu({
    id: TITLEBAR_PLUGINS_POPOVER_ID,
    trigger,
    ariaLabel: getLocale(moduleState.language).labels.plugins,
    html: buildPluginsPopoverHtml(moduleState.pluginsViews, moduleState.language),
    align: 'end',
    minWidth: 184,
    maxWidth: 260,
    className: 'ag-tb-plugins-menu',
    onSelect: (itemEl) => {
      const idx = Number(itemEl.getAttribute('data-ag-plugin-idx'));
      const view = Number.isInteger(idx) ? moduleState.pluginsViews[idx] : undefined;
      if (!view) return;
      const liveRuntime = findHostRuntime();
      const scope = resolveActivePanelScope(liveRuntime.store);
      const cid = extractActiveCascadeId();
      if (scope) {
        launchSidecarView(liveRuntime, scope, cid, view);
      }
    }
  });
}

function syncRovingTabindex(container: HTMLElement): void {
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('button[data-ag-toolbar-action]'));
  if (buttons.length === 0) return;
  const hasNativeFocusGroup =
    typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
  if (hasNativeFocusGroup) return;

  const currentZero = buttons.find((b) => b.tabIndex === 0);
  if (!currentZero) {
    buttons.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });
  }
}

function buildToolbarButton(id: TitlebarActionId): HTMLButtonElement {
  const t = getLocale(moduleState.language);
  const label = t.labels[id];
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ag-tb-action-btn';
  btn.setAttribute('data-ag-toolbar-action', id);
  btn.setAttribute('data-testid', `ag-toolbar-action-${id}`);
  btn.setAttribute('aria-label', label);
  btn.title = `${label} (${t.dragHint})`;
  btn.style.setProperty('app-region', 'no-drag');
  if (id === 'plugins') {
    btn.setAttribute('aria-haspopup', 'menu');
    btn.setAttribute('aria-expanded', String(isFloatingMenuOpen(TITLEBAR_PLUGINS_POPOVER_ID)));
  } else {
    btn.setAttribute('aria-pressed', 'false');
  }
  btn.innerHTML = `<span class="ag-tb-btn-inner">${renderActionIconSvg(id, 18)}</span>`;
  return btn;
}

function setAttrIfChanged(el: Element, attr: string, value: string): void {
  if (el.getAttribute(attr) !== value) {
    el.setAttribute(attr, value);
  }
}

function removeAttrIfPresent(el: Element, attr: string): void {
  if (el.hasAttribute(attr)) {
    el.removeAttribute(attr);
  }
}

function syncToolbarButtonStates(container: HTMLElement): void {
  const t = getLocale(moduleState.language);
  const buttons = container.querySelectorAll<HTMLButtonElement>('button[data-ag-toolbar-action]');
  for (let i = 0; i < buttons.length; i++) {
    const btn = buttons[i];
    const id = btn.getAttribute('data-ag-toolbar-action') as TitlebarActionId | null;
    if (!id) continue;
    const label = t.labels[id];
    setAttrIfChanged(btn, 'aria-label', label);

    if (id === 'plugins') {
      const pluginsOpen = isFloatingMenuOpen(TITLEBAR_PLUGINS_POPOVER_ID);
      setAttrIfChanged(btn, 'aria-expanded', String(pluginsOpen));
      btn.classList.toggle('is-open', pluginsOpen);
      removeAttrIfPresent(btn, 'aria-disabled');
      const nextTitle = `${label} (${t.dragHint})`;
      if (btn.title !== nextTitle) btn.title = nextTitle;
      continue;
    }

    const { active, disabled } = isActionActiveInSidePanel(id);
    setAttrIfChanged(btn, 'aria-pressed', String(active));
    if (disabled) {
      setAttrIfChanged(btn, 'aria-disabled', 'true');
      if (btn.title !== t.sideQuestionDisabledHint) btn.title = t.sideQuestionDisabledHint;
    } else {
      removeAttrIfPresent(btn, 'aria-disabled');
      const nextTitle = `${label} (${t.dragHint})`;
      if (btn.title !== nextTitle) btn.title = nextTitle;
    }
  }
}

interface DragGeometrySnapshot {
  rtl: boolean;
  containerLeft: number;
  containerRight: number;
  containerClientLeft: number;
  containerScrollLeft: number;
  draggedNext: HTMLButtonElement | null;
  slots: Array<{ el: HTMLButtonElement; midpoint: number; rect: DOMRect }>;
}

let activeDrag: {
  container: HTMLElement;
  item: HTMLButtonElement;
  id: TitlebarActionId;
  pointerId: number;
  startX: number;
  started: boolean;
  dropBeforeEl: HTMLButtonElement | null;
  isNoOp: boolean;
  snapshot: DragGeometrySnapshot | null;
} | null = null;

function captureDragGeometrySnapshot(
  container: HTMLElement,
  draggedItem: HTMLButtonElement
): DragGeometrySnapshot {
  const rtl = getComputedStyle(container).direction === 'rtl';
  const containerRect = container.getBoundingClientRect();
  const siblings = Array.from(
    container.querySelectorAll<HTMLButtonElement>('button[data-ag-toolbar-action]')
  );
  const slots: DragGeometrySnapshot['slots'] = [];
  for (const sib of siblings) {
    if (sib === draggedItem) continue;
    slots.push({
      el: sib,
      midpoint: sib.offsetLeft + sib.offsetWidth / 2,
      rect: sib.getBoundingClientRect()
    });
  }
  return {
    rtl,
    containerLeft: containerRect.left,
    containerRight: containerRect.right,
    containerClientLeft: container.clientLeft,
    containerScrollLeft: container.scrollLeft,
    draggedNext: draggedItem.nextElementSibling as HTMLButtonElement | null,
    slots
  };
}

function clearDropMarker(container: HTMLElement): void {
  removeAttrIfPresent(container, 'data-drop');
  container.style.removeProperty('--drop-x');
  container.style.removeProperty('--drop-y');
  container.style.removeProperty('--drop-h');
}

function computeDropTargetFromSnapshot(
  snap: DragGeometrySnapshot,
  clientX: number
): { beforeEl: HTMLButtonElement | null; beforeIdx: number; isNoOp: boolean } {
  const clampedX = Math.max(snap.containerLeft, Math.min(snap.containerRight, clientX));
  const pointerLocalX = clampedX - snap.containerLeft - snap.containerClientLeft + snap.containerScrollLeft;

  let beforeEl: HTMLButtonElement | null = null;
  let beforeIdx = -1;
  for (let i = 0; i < snap.slots.length; i++) {
    const slot = snap.slots[i];
    const matches = snap.rtl ? pointerLocalX > slot.midpoint : pointerLocalX < slot.midpoint;
    if (matches) {
      beforeEl = slot.el;
      beforeIdx = i;
      break;
    }
  }

  return { beforeEl, beforeIdx, isNoOp: beforeEl === snap.draggedNext };
}

function updateDropMarkerFromSnapshot(
  container: HTMLElement,
  snap: DragGeometrySnapshot,
  beforeIdx: number,
  isNoOp: boolean
): void {
  if (isNoOp || snap.slots.length === 0) {
    clearDropMarker(container);
    return;
  }

  let x = 0;
  let refRect: DOMRect;

  if (beforeIdx >= 0) {
    const nextRect = snap.slots[beforeIdx].rect;
    refRect = nextRect;
    if (beforeIdx > 0) {
      const prevRect = snap.slots[beforeIdx - 1].rect;
      x = snap.rtl ? (nextRect.right + prevRect.left) / 2 : (prevRect.right + nextRect.left) / 2;
    } else {
      x = snap.rtl ? nextRect.right + 2 : nextRect.left - 2;
    }
  } else {
    const lastRect = snap.slots[snap.slots.length - 1].rect;
    refRect = lastRect;
    x = snap.rtl ? lastRect.left - 2 : lastRect.right + 2;
  }

  setAttrIfChanged(container, 'data-drop', 'true');
  container.style.setProperty('--drop-x', `${Math.round(x)}px`);
  container.style.setProperty('--drop-y', `${Math.round(refRect.top + 3)}px`);
  container.style.setProperty('--drop-h', `${Math.round(Math.max(18, refRect.height - 6))}px`);
}

function finishPointerDrag(commit: boolean, cancelledByEsc = false): void {
  const drag = activeDrag;
  if (!drag) return;
  activeDrag = null;

  const { container, item, id, pointerId, started, dropBeforeEl, isNoOp } = drag;
  try {
    if (item.hasPointerCapture?.(pointerId)) {
      item.releasePointerCapture(pointerId);
    }
  } catch {}

  clearDropMarker(container);
  document.documentElement.classList.remove('ag-tb-dragging');

  if (!started) {
    return;
  }

  moduleState.suppressClickUntil = Date.now() + 260;

  const releasedRect = item.getBoundingClientRect();
  const beforeRects = new Map<HTMLElement, DOMRect>();
  for (const el of Array.from(container.querySelectorAll<HTMLElement>('button[data-ag-toolbar-action]'))) {
    beforeRects.set(el, el.getBoundingClientRect());
  }

  item.style.removeProperty('translate');

  const cleanupRaised = () => {
    if (activeDrag?.item === item) return;
    item.classList.remove('is-dragging');
  };

  if (!commit || isNoOp) {
    animateFlipReorder(container, beforeRects, item, releasedRect, cleanupRaised);
    if (cancelledByEsc) {
      const t = getLocale(moduleState.language);
      announceLive(t.cancelledAnnouncement(t.labels[id]));
    }
    return;
  }

  const beforeId = (dropBeforeEl?.getAttribute('data-ag-toolbar-action') as TitlebarActionId | null) ?? null;
  const usedMoveBefore = moveElementBefore(container, item, dropBeforeEl);
  const nextOrder = reorderActionIds(moduleState.prefs.order, id, beforeId);
  persistPrefs({
    enabled: { ...moduleState.prefs.enabled },
    order: nextOrder
  });
  syncRovingTabindex(container);
  animateFlipReorder(container, beforeRects, item, releasedRect, cleanupRaised);

  const visible = getVisibleOrderedActions(moduleState.prefs);
  const newPos = visible.indexOf(id) + 1;
  const t = getLocale(moduleState.language);
  announceLive(t.movedAnnouncement(t.labels[id], newPos, visible.length), usedMoveBefore ? 0 : 120);
  syncMoreMenuSwitches();
}

function handleKeyboardReorder(container: HTMLElement, item: HTMLButtonElement, delta: -1 | 1): void {
  const buttons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('button[data-ag-toolbar-action]')
  );
  const idx = buttons.indexOf(item);
  const targetIdx = idx + delta;
  if (idx < 0 || targetIdx < 0 || targetIdx >= buttons.length) return;

  const beforeRects = new Map<HTMLElement, DOMRect>();
  for (const el of buttons) {
    beforeRects.set(el, el.getBoundingClientRect());
  }

  const refNode = delta < 0 ? buttons[targetIdx] : buttons[targetIdx].nextElementSibling;
  const id = item.getAttribute('data-ag-toolbar-action') as TitlebarActionId;
  const beforeId = (refNode?.getAttribute('data-ag-toolbar-action') as TitlebarActionId | null) ?? null;

  const usedMoveBefore = moveElementBefore(container, item, refNode);
  const nextOrder = reorderActionIds(moduleState.prefs.order, id, beforeId);
  persistPrefs({
    enabled: { ...moduleState.prefs.enabled },
    order: nextOrder
  });

  item.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  item.focus({ preventScroll: true });
  syncRovingTabindex(container);
  animateFlipReorder(container, beforeRects);

  const visible = getVisibleOrderedActions(moduleState.prefs);
  const t = getLocale(moduleState.language);
  announceLive(
    t.movedAnnouncement(t.labels[id], visible.indexOf(id) + 1, visible.length),
    usedMoveBefore ? 0 : 450
  );
  syncMoreMenuSwitches();
}

function attachToolbarContainerListeners(container: HTMLElement): void {
  if (container.dataset.agBound === 'true') return;
  container.dataset.agBound = 'true';

  container.addEventListener('pointerdown', (e: PointerEvent) => {
    if (e.button !== 0 || activeDrag) return;
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-ag-toolbar-action]');
    if (!btn || !container.contains(btn)) return;
    const id = btn.getAttribute('data-ag-toolbar-action') as TitlebarActionId | null;
    if (!id) return;

    activeDrag = {
      container,
      item: btn,
      id,
      pointerId: e.pointerId,
      startX: e.clientX,
      started: false,
      dropBeforeEl: btn.nextElementSibling as HTMLButtonElement | null,
      isNoOp: true,
      snapshot: null
    };
  });

  container.addEventListener('click', (e: MouseEvent) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-ag-toolbar-action]');
    if (!btn || !container.contains(btn)) return;
    if (Date.now() < moduleState.suppressClickUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (btn.getAttribute('aria-disabled') === 'true') {
      e.preventDefault();
      return;
    }
    const id = btn.getAttribute('data-ag-toolbar-action') as TitlebarActionId | null;
    if (!id) return;
    e.stopPropagation();
    triggerToolbarAction(id, btn, e.shiftKey);
  });

  container.addEventListener('focusin', (e) => {
    const hasNativeFocusGroup =
      typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
    if (hasNativeFocusGroup) return;
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-ag-toolbar-action]');
    if (!btn || !container.contains(btn)) return;
    const buttons = container.querySelectorAll<HTMLButtonElement>('button[data-ag-toolbar-action]');
    for (let i = 0; i < buttons.length; i++) {
      buttons[i].tabIndex = buttons[i] === btn ? 0 : -1;
    }
  });

  container.addEventListener('keydown', (e: KeyboardEvent) => {
    const btn = (e.target as Element | null)?.closest?.<HTMLButtonElement>('button[data-ag-toolbar-action]');
    if (!btn || !container.contains(btn)) return;

    const rtl = getComputedStyle(container).direction === 'rtl';
    if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const delta: -1 | 1 =
        e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : (rtl ? -1 : 1);
      handleKeyboardReorder(container, btn, delta);
      return;
    }

    const hasNativeFocusGroup =
      typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
    if (hasNativeFocusGroup) return;

    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>('button[data-ag-toolbar-action]')
    );
    const idx = buttons.indexOf(btn);
    if (idx < 0) return;

    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + (rtl ? -1 : 1) + buttons.length) % buttons.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx + (rtl ? 1 : -1) + buttons.length) % buttons.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = buttons.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      buttons[nextIdx]?.focus();
    }
  });
}

export function renderTitlebarQuickActions(): void {
  if (typeof document === 'undefined') return;
  if (activeDrag?.started) return;

  const row = findToolbarButtonRow();
  if (!row) return;

  const visibleIds = getVisibleOrderedActions(moduleState.prefs);
  let container = document.getElementById(TITLEBAR_ACTIONS_CONTAINER_ID);

  if (visibleIds.length === 0) {
    container?.remove();
    closePluginsPopover(false);
    return;
  }

  if (!container) {
    container = document.createElement('div');
    container.id = TITLEBAR_ACTIONS_CONTAINER_ID;
    container.className = 'ag-tb-quick-actions';
    container.setAttribute('role', 'toolbar');
    container.setAttribute('focusgroup', 'toolbar wrap');
    container.style.setProperty('app-region', 'no-drag');
    attachToolbarContainerListeners(container);
  }
  container.setAttribute('aria-label', getLocale(moduleState.language).toolbarAria);

  // 紧跟在「更多（⋮）」按钮之后挂载，原生按钮位置与 React 节点保持完整不变
  const moreBtn = findMoreActionsButton();
  if (moreBtn && moreBtn.parentElement === row) {
    if (container.previousElementSibling !== moreBtn || container.parentElement !== row) {
      moreBtn.after(container);
    }
  } else if (container.parentElement !== row) {
    row.prepend(container);
  }

  const sig = `${visibleIds.join(',')}|${moduleState.language}`;
  if (container.dataset.agSig !== sig) {
    container.dataset.agSig = sig;
    const existingById = new Map<TitlebarActionId, HTMLButtonElement>();
    for (const el of Array.from(container.querySelectorAll<HTMLButtonElement>('button[data-ag-toolbar-action]'))) {
      const id = el.getAttribute('data-ag-toolbar-action') as TitlebarActionId | null;
      if (id) existingById.set(id, el);
    }

    for (const [id, el] of existingById.entries()) {
      if (!visibleIds.includes(id)) {
        el.remove();
        if (id === 'plugins') closePluginsPopover(false);
      }
    }

    visibleIds.forEach((id, index) => {
      const btn = existingById.get(id) ?? buildToolbarButton(id);
      const currentAtIndex = container!.children[index] ?? null;
      if (currentAtIndex !== btn) {
        moveElementBefore(container!, btn, currentAtIndex);
      }
    });
    syncRovingTabindex(container);
  }

  syncToolbarButtonStates(container);
}

function findOpenMoreActionsMenu(): HTMLElement | null {
  const moreBtn = findMoreActionsButton();
  if (!moreBtn || moreBtn.getAttribute('aria-expanded') !== 'true') {
    return null;
  }

  const menus = Array.from(document.querySelectorAll<HTMLElement>('[role="menu"]')).filter(
    (el) => el.id !== TITLEBAR_PLUGINS_POPOVER_ID && el.getBoundingClientRect().height > 0
  );
  if (menus.length === 0) return null;

  const byTelemetry = menus.find((m) =>
    Boolean(m.querySelector('[data-testid="conversation-telemetry-toggle-row"]'))
  );
  if (byTelemetry) return byTelemetry;

  // 兜底匹配：按与 `titlebar-more-actions` 锚点距离最近的可见菜单
  const btnRect = moreBtn.getBoundingClientRect();
  let best: HTMLElement | null = null;
  let bestDist = Infinity;
  for (const menu of menus) {
    const r = menu.getBoundingClientRect();
    const dist = Math.hypot(r.right - btnRect.right, r.top - btnRect.bottom);
    if (dist < bestDist) {
      bestDist = dist;
      best = menu;
    }
  }
  return best;
}

export function syncMoreMenuSwitches(): void {
  if (typeof document === 'undefined') return;
  const menu = findOpenMoreActionsMenu();
  if (!menu) return;

  let section = menu.querySelector<HTMLElement>(`#${TITLEBAR_MORE_SECTION_ID}`);
  if (!section) {
    section = document.createElement('div');
    section.id = TITLEBAR_MORE_SECTION_ID;
    section.className = 'ag-tb-more-section';

    const stopBubble = (e: Event) => {
      e.stopPropagation();
    };
    section.addEventListener('pointerdown', stopBubble);
    section.addEventListener('pointerup', stopBubble);
    section.addEventListener('mousedown', stopBubble);
    section.addEventListener('click', stopBubble);
    section.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.stopPropagation();
      }
    });
    section.addEventListener('change', (e: Event) => {
      const input = (e.target as Element | null)?.closest?.<HTMLInputElement>('input[data-ag-tb-switch]');
      if (!input) return;
      e.stopPropagation();
      const id = input.getAttribute('data-ag-tb-switch') as TitlebarActionId | null;
      if (!id || !TITLEBAR_ACTION_IDS.includes(id)) return;
      const checked = Boolean(input.checked);
      persistPrefs({
        enabled: {
          ...moduleState.prefs.enabled,
          [id]: checked
        },
        order: [...moduleState.prefs.order]
      });
      renderTitlebarQuickActions();
      const t = getLocale(moduleState.language);
      announceLive(t.toggledAnnouncement(t.labels[id], checked));
    });

    menu.appendChild(section);
  }

  const sig = `${moduleState.prefs.order.join(',')}|${TITLEBAR_ACTION_IDS.map((k) => (moduleState.prefs.enabled[k] ? '1' : '0')).join('')}|${moduleState.language}`;
  if (section.dataset.agSig !== sig) {
    section.dataset.agSig = sig;
    section.innerHTML = buildMoreMenuSwitchesHtml(moduleState.prefs, moduleState.language);
  }
}

const toolbarSyncScheduler = createRafScheduler(() => {
  renderTitlebarQuickActions();
  syncMoreMenuSwitches();
  ensureStoreSubscription();
}, 20);

const storeStateSyncScheduler = createRafScheduler(() => {
  const container = document.getElementById(TITLEBAR_ACTIONS_CONTAINER_ID);
  if (container && !activeDrag?.started) {
    syncToolbarButtonStates(container);
  }
}, 20);

function scheduleSync(): void {
  toolbarSyncScheduler.schedule();
}

function ensureStoreSubscription(): void {
  if (moduleState.storeUnsubscribe) return;
  const { store } = findHostRuntime();
  if (!store?.subscribe) return;
  moduleState.storeUnsubscribe = store.subscribe(() => {
    storeStateSyncScheduler.schedule();
  });
}

function hydrateFromNativeStorageIfAvailable(bootPrefs: TitlebarQuickActionsConfig): void {
  moduleState.prefs = normalizeTitlebarConfig(bootPrefs);
  // 若 config.json 已提供配置则以 BootPayload 为准；无 Sidecar 时再回退 nativeStorage
  if (typeof agGlobal.__ag_bridge_action === 'function') return;
  try {
    const res = agGlobal.nativeStorage?.getItems?.();
    const apply = (items: Record<string, string> | undefined) => {
      const raw = items?.[NATIVE_STORAGE_KEY];
      if (!raw) return;
      try {
        moduleState.prefs = normalizeTitlebarConfig(JSON.parse(raw));
        renderTitlebarQuickActions();
        syncMoreMenuSwitches();
      } catch {}
    };
    if (res && typeof (res as Promise<Record<string, string>>).then === 'function') {
      void (res as Promise<Record<string, string>>).then(apply).catch(() => {});
    } else if (res && typeof res === 'object') {
      apply(res as Record<string, string>);
    }
  } catch {}
}

export function initTitlebarQuickActions(
  enabled: boolean,
  prefs?: TitlebarQuickActionsConfig,
  language: AuraConfig['language'] = 'default',
  pluginLogos?: Record<string, string>
): void {
  uninstallTitlebarQuickActions();
  if (!enabled || typeof document === 'undefined') return;

  moduleState.language = language;
  moduleState.pluginLogos = pluginLogos && typeof pluginLogos === 'object' ? pluginLogos : {};
  document.documentElement.classList.add('ag-titlebar-actions-active');
  hydrateFromNativeStorageIfAvailable(prefs ?? createDefaultTitlebarConfig());

  agGlobal.__ag_sync_titlebar_prefs = (nextPrefs) => {
    moduleState.prefs = normalizeTitlebarConfig(nextPrefs);
    renderTitlebarQuickActions();
    syncMoreMenuSwitches();
  };

  const onPointerMove = (e: PointerEvent) => {
    const drag = activeDrag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    if (!drag.started) {
      if (Math.abs(dx) < DRAG_THRESHOLD_PX) return;
      drag.started = true;
      closePluginsPopover(false);
      drag.snapshot = captureDragGeometrySnapshot(drag.container, drag.item);
      drag.item.classList.add('is-dragging');
      document.documentElement.classList.add('ag-tb-dragging');
      try {
        drag.item.setPointerCapture(drag.pointerId);
      } catch {}
    }

    e.preventDefault();
    drag.item.style.translate = `${Math.round(dx)}px 0px`;
    const snap = drag.snapshot;
    if (!snap) return;
    const { beforeEl, beforeIdx, isNoOp } = computeDropTargetFromSnapshot(snap, e.clientX);
    drag.dropBeforeEl = beforeEl;
    drag.isNoOp = isNoOp;
    updateDropMarkerFromSnapshot(drag.container, snap, beforeIdx, isNoOp);
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
    finishPointerDrag(true);
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
    finishPointerDrag(false);
  };

  const onLostPointerCapture = (e: PointerEvent) => {
    if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
    if (activeDrag.started) {
      finishPointerDrag(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && activeDrag?.started) {
      e.preventDefault();
      e.stopPropagation();
      finishPointerDrag(false, true);
    }
  };

  const onWindowBlur = () => {
    const moreBtn = findMoreActionsButton();
    if (moreBtn?.getAttribute('aria-expanded') === 'true') {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }
  };

  document.addEventListener('pointermove', onPointerMove, true);
  document.addEventListener('pointerup', onPointerUp, true);
  document.addEventListener('pointercancel', onPointerCancel, true);
  document.addEventListener('lostpointercapture', onLostPointerCapture, true);
  document.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('blur', onWindowBlur);

  let observer: Disconnectable | null = null;
  if (typeof MutationObserver !== 'undefined' && document.body) {
    observer = subscribeBodyMutations(
      () => {
        scheduleSync();
      },
      {
        childList: true,
        attributes: true,
        attributeFilter: ['aria-expanded'],
        filterOwn: true,
        ignoreProse: true
      }
    );
  }

  agGlobal.__ag_titlebar_actions_cleanup = () => {
    toolbarSyncScheduler.cancel();
    storeStateSyncScheduler.cancel();
    if (moduleState.liveRegionTimer) {
      clearTimeout(moduleState.liveRegionTimer);
      moduleState.liveRegionTimer = null;
    }
    if (moduleState.storeUnsubscribe) {
      try {
        moduleState.storeUnsubscribe();
      } catch {}
      moduleState.storeUnsubscribe = null;
    }
    observer?.disconnect();
    document.removeEventListener('pointermove', onPointerMove, true);
    document.removeEventListener('pointerup', onPointerUp, true);
    document.removeEventListener('pointercancel', onPointerCancel, true);
    document.removeEventListener('lostpointercapture', onLostPointerCapture, true);
    document.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('blur', onWindowBlur);
    finishPointerDrag(false);
    closePluginsPopover(false);
    document.documentElement.classList.remove('ag-tb-dragging');
    document.documentElement.classList.remove('ag-titlebar-actions-active');
    agGlobal.__ag_sync_titlebar_prefs = null;
  };

  registerCleanup('titlebar-actions', uninstallTitlebarQuickActions);
  renderTitlebarQuickActions();
  syncMoreMenuSwitches();
  ensureStoreSubscription();
}

export function uninstallTitlebarQuickActions(): void {
  unregisterCleanup('titlebar-actions');
  if (agGlobal.__ag_titlebar_actions_cleanup) {
    try {
      agGlobal.__ag_titlebar_actions_cleanup();
    } catch {}
    agGlobal.__ag_titlebar_actions_cleanup = null;
  }
  if (typeof document !== 'undefined') {
    closePluginsPopover(false);
    document.documentElement.classList.remove('ag-titlebar-actions-active');
    document.getElementById(TITLEBAR_ACTIONS_CONTAINER_ID)?.remove();
    document.getElementById(TITLEBAR_MORE_SECTION_ID)?.remove();
    document.getElementById(TITLEBAR_PLUGINS_POPOVER_ID)?.remove();
    document.getElementById(TITLEBAR_LIVE_REGION_ID)?.remove();
  }
}
