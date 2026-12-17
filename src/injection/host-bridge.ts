import {
  extractDirBasename,
  formatDisplayPath,
  parseWorkspaceUris,
  uriToLocalPath
} from '../shared/project';
import { agGlobal } from './types';

export interface HostReduxStore {
  getState: () => Record<string, any>;
  dispatch: (action: { type: string; payload?: unknown }) => unknown;
  subscribe?: (listener: () => void) => () => void;
}

export interface HostRouter {
  navigate?: (opts: Record<string, unknown>) => unknown;
  buildLocation?: (opts: Record<string, unknown>) => unknown;
}

export interface HostExtensibilityFeature {
  provider?: { getState?: () => any };
  getSidecarsProvider?: (cascadeId?: string) => { getState?: () => any } | null | undefined;
  resolveSidecarUrl?: (baseUrl: string, viewPath: string) => string;
  ensureSidecarStarted?: (sidecarId: string, cascadeId?: string) => Promise<unknown> | void;
  connectionStatusProvider?: { getState?: () => boolean };
}

export interface HostFeatureManager {
  get?: (name: string) => any;
}

export interface HostInstalledPlugin {
  name?: string;
  path?: string;
  logo?: string;
}

export interface HostPluginsContext {
  provider?: { getState?: () => { installedPlugins?: HostInstalledPlugin[] } | undefined };
}

export interface HostRuntime {
  store: HostReduxStore | null;
  featureManager: HostFeatureManager | null;
  router: HostRouter | null;
  pluginsContext: HostPluginsContext | null;
}

export type HostPanelScope =
  | { kind: 'cascadeId'; cascadeId: string }
  | { kind: 'draft'; cascadeId: string; projectId?: string };

export interface InstalledSidecarView {
  sidecarId: string;
  title: string;
  path: string;
  url: string;
  status: number;
  lazy: boolean;
  running: boolean;
  pluginName?: string;
  pluginPath?: string;
  logoUrl?: string;
}

export interface WorkspaceDisplayItem {
  uri: string;
  localPath: string;
  name: string;
  parentDisplayPath: string;
  displayPath: string;
  branch: string;
  isWorktree?: boolean;
  worktreeName?: string;
  githubRepo?: string;
  branches?: string[];
  headCommit?: string;
  commitsAhead?: number;
  commitsBehind?: number;
}

const UUID_RE = /^[0-9a-f-]{36}$/i;
const PATH_CASCADE_RE = /\/c\/([0-9a-f-]{36})/i;
const AUX_PANE_ENTRYPOINT_NUMERIC = 1;
const RUNTIME_CACHE_TTL_MS = 2000;

export function isInLeftSidebar(el: Element | null | undefined): boolean {
  if (!el) return false;
  return (el.tagName || '').toUpperCase() === 'ASIDE' || Boolean(el.closest?.('aside'));
}

export function findReactFiber(el: Element | null): any {
  if (!el) return null;
  const record = el as unknown as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key.startsWith('__reactFiber')) {
      return record[key];
    }
  }
  return null;
}

let cachedRuntime: HostRuntime | null = null;
let cachedAnchor: Element | null = null;
let cachedDoc: Document | null = null;
let cachedRuntimeAt = 0;

export function invalidateHostRuntimeCache(): void {
  cachedRuntime = null;
  cachedAnchor = null;
  cachedDoc = null;
  cachedRuntimeAt = 0;
}

/** 从宿主 React Fiber 树中只读定位 Redux store、FeatureManager、Router 与 Plugins 上下文。 */
export function findHostRuntime(): HostRuntime {
  if (typeof document === 'undefined') {
    return { store: null, featureManager: null, router: null, pluginsContext: null };
  }

  const now = Date.now();
  if (
    cachedRuntime &&
    cachedDoc === document &&
    cachedRuntime.store &&
    cachedAnchor?.isConnected &&
    now - cachedRuntimeAt < RUNTIME_CACHE_TTL_MS
  ) {
    return cachedRuntime;
  }

  const anchors = [
    document.querySelector('[data-testid="pane-titlebar-toolbar"]'),
    document.querySelector('[data-testid="overview-panel"]'),
    document.querySelector('[data-testid="toggle-aux-sidebar"]'),
    document.getElementById('root')?.firstElementChild ?? null
  ];

  let store: HostReduxStore | null = null;
  let featureManager: HostFeatureManager | null = null;
  let router: HostRouter | null = null;
  let pluginsContext: HostPluginsContext | null = null;
  let matchedAnchor: Element | null = null;

  for (const anchor of anchors) {
    let fiber = findReactFiber(anchor);
    let steps = 0;
    while (fiber && steps < 220) {
      steps++;
      const val = fiber.memoizedProps?.value;
      if (val && typeof val === 'object') {
        if (!store && val.store && typeof val.store.getState === 'function' && typeof val.store.dispatch === 'function') {
          store = val.store as HostReduxStore;
          if (!matchedAnchor) matchedAnchor = anchor;
        }
        if (!featureManager && typeof val.get === 'function' && val.getCache && val.runtimeEnvironment) {
          featureManager = val as HostFeatureManager;
        }
        if (!router && typeof val.navigate === 'function' && typeof val.buildLocation === 'function') {
          router = val as HostRouter;
        }
        if (!pluginsContext && val.provider && typeof val.provider.getState === 'function') {
          try {
            const pState = val.provider.getState();
            if (pState && typeof pState === 'object' && Array.isArray(pState.installedPlugins)) {
              pluginsContext = val as HostPluginsContext;
            }
          } catch {}
        }
      }
      if (store && featureManager && router && pluginsContext) break;
      fiber = fiber.return;
    }
    if (store && featureManager && router && pluginsContext) break;
  }

  const runtime: HostRuntime = { store, featureManager, router, pluginsContext };
  if (store && matchedAnchor) {
    cachedRuntime = runtime;
    cachedAnchor = matchedAnchor;
    cachedDoc = document;
    cachedRuntimeAt = now;
  }
  return runtime;
}

export function extractUrlCascadeId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const pathMatch = window.location.pathname.match(PATH_CASCADE_RE);
    if (pathMatch && UUID_RE.test(pathMatch[1])) return pathMatch[1];

    const queryCid = new URLSearchParams(window.location.search).get('cascadeId');
    if (queryCid && UUID_RE.test(queryCid)) return queryCid;
  } catch {}
  return '';
}

export function extractActiveCascadeId(opts?: { fallbackWatched?: boolean }): string {
  const fromUrl = extractUrlCascadeId();
  if (fromUrl) return fromUrl;
  const fallbackWatched = opts?.fallbackWatched !== false;
  if (typeof document === 'undefined') {
    return fallbackWatched ? agGlobal.__ag_watched_cascade_id || '' : '';
  }
  try {
    const selected = document.querySelector('[data-testid="conversation-row-sidebar"][data-selected="true"]');
    const rowCid = selected?.getAttribute('data-cascade-id') || '';
    if (UUID_RE.test(rowCid)) return rowCid;
  } catch {}
  return fallbackWatched ? agGlobal.__ag_watched_cascade_id || '' : '';
}

export function extractActiveProjectId(store?: HostReduxStore | null): string {
  if (typeof window !== 'undefined') {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get('project');
      if (fromUrl && fromUrl.trim()) return fromUrl.trim();
    } catch {}
  }

  const cid = extractActiveCascadeId();
  if (cid && store) {
    try {
      const st = store.getState();
      const summary = st?.trajectorySummaries?.summaries?.[cid];
      const pid = summary?.trajectoryMetadata?.projectId;
      if (typeof pid === 'string' && pid.trim() && pid !== 'outside-of-project') {
        return pid.trim();
      }
      const mappedPid = st?.newConvoWorkspace?.projectIdsByCascadeId?.[cid];
      if (typeof mappedPid === 'string' && mappedPid.trim()) return mappedPid.trim();
    } catch {}
  }

  return '';
}

export function resolveActivePanelScope(store?: HostReduxStore | null): HostPanelScope | null {
  const cascadeId = extractActiveCascadeId();
  if (cascadeId) {
    return { kind: 'cascadeId', cascadeId };
  }
  if (!store) return null;
  try {
    const st = store.getState();
    const projectId = extractActiveProjectId(store);
    const draftKey = projectId || '__home__';
    const draftId = st?.sidePanelV2?.draftCascadeIds?.[draftKey] ?? st?.sidePanel?.draftCascadeIds?.[draftKey];
    if (typeof draftId === 'string' && draftId.trim()) {
      return projectId
        ? { kind: 'draft', cascadeId: draftId.trim(), projectId }
        : { kind: 'draft', cascadeId: draftId.trim() };
    }
  } catch {}
  return null;
}

export function getSidePanelConversationPane(
  store: HostReduxStore | null,
  scope: HostPanelScope | null
): { isOpen: boolean; activeTabId: string; tabs: Array<{ id: string; content: Record<string, any> }> } {
  if (!store || !scope) {
    return { isOpen: false, activeTabId: '', tabs: [] };
  }
  try {
    const st = store.getState();
    const paneV2 = st?.sidePanelV2?.conversationPanes?.[scope.cascadeId];
    const paneV1 = st?.sidePanel?.conversationPanes?.[scope.cascadeId];
    const isOpen =
      typeof paneV1?.isPaneOpen === 'boolean'
        ? paneV1.isPaneOpen
        : document.querySelector('[data-testid="toggle-aux-sidebar"]')?.getAttribute('aria-expanded') === 'true';

    const tabs = Array.isArray(paneV2?.tabs) ? paneV2.tabs : [];
    let urlTab = '';
    try {
      urlTab = new URLSearchParams(window.location.search).get('tab') || '';
    } catch {}
    const hasUrlTab = urlTab && tabs.some((t: any) => t?.id === urlTab);
    const activeTabId = hasUrlTab
      ? urlTab
      : typeof paneV2?.activeTabId === 'string'
        ? paneV2.activeTabId
        : '';

    return { isOpen, activeTabId, tabs };
  } catch {
    return { isOpen: false, activeTabId: '', tabs: [] };
  }
}

export function syncRouterTabParam(router: HostRouter | null, tabId: string | undefined): void {
  if (!router?.navigate) return;
  try {
    router.navigate({
      search: (prev: Record<string, unknown> = {}) => {
        const next = { ...prev };
        if (tabId) {
          next.tab = tabId;
        } else {
          delete next.tab;
        }
        return next;
      },
      replace: true
    });
  } catch {}
}

export function openSidePanelTab(
  runtime: HostRuntime,
  scope: HostPanelScope,
  content: Record<string, unknown>,
  opts?: {
    tabId?: string;
    keepOpen?: boolean;
    focusPolicy?: string;
  }
): boolean {
  if (!runtime.store) return false;
  const payload: Record<string, unknown> = {
    panelScope: scope,
    content
  };
  if (opts?.tabId) payload.tabId = opts.tabId;
  if (opts?.keepOpen !== undefined) payload.keepOpen = opts.keepOpen;
  if (opts?.focusPolicy) payload.focusPolicy = opts.focusPolicy;

  runtime.store.dispatch({ type: 'sidePanelV2/setContent', payload });
  runtime.store.dispatch({
    type: 'sidePanel/setSidePanelOpen',
    payload: { panelScope: scope, isOpen: true }
  });

  const resolvedTabId =
    opts?.tabId ||
    getSidePanelConversationPane(runtime.store, scope).activeTabId ||
    undefined;
  syncRouterTabParam(runtime.router, resolvedTabId);
  return true;
}

export function closeSidePanel(runtime: HostRuntime, scope: HostPanelScope): boolean {
  if (!runtime.store) return false;
  runtime.store.dispatch({
    type: 'sidePanel/setSidePanelOpen',
    payload: { panelScope: scope, isOpen: false }
  });
  return true;
}

/** 仅在该对话从未显式设置过开关状态（undefined）时自动展开 Overview，尊重用户手动关闭（false）。 */
export function openOverviewPanelForCascade(
  store: HostReduxStore | null,
  cascadeId: string
): boolean {
  if (!store || !cascadeId) return false;
  try {
    const st = store.getState();
    const existing = st?.sidePanelV2?.overviewPanelOpen?.[cascadeId];
    if (typeof existing === 'boolean') {
      return false;
    }
    store.dispatch({
      type: 'sidePanelV2/setOverviewPanelOpen',
      payload: { cascadeId, open: true }
    });
    return true;
  } catch {
    return false;
  }
}

function isAuxPaneEntrypoint(entrypoint: unknown): boolean {
  if (entrypoint === undefined || entrypoint === null || entrypoint === 0) return true;
  if (entrypoint === AUX_PANE_ENTRYPOINT_NUMERIC) return true;
  if (typeof entrypoint === 'string') {
    const upper = entrypoint.toUpperCase();
    return upper.includes('AUX_PANE') || upper === 'UNSPECIFIED';
  }
  return false;
}

function isSafeDisplayLogoUrl(url: string): boolean {
  return (
    url.startsWith('data:image/') ||
    url.startsWith('blob:') ||
    url.startsWith('https://')
  );
}

const BUILTIN_SWARM_LOGO_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="7" y="9" width="10" height="8" rx="4" fill="#f8e081"/><rect x="10" y="9" width="2" height="8" fill="#5c4a3d"/><rect x="14" y="9" width="2" height="8" fill="#5c4a3d"/><ellipse cx="10" cy="7.5" rx="3" ry="2" fill="#9eb4d6" opacity="0.9"/><ellipse cx="14.5" cy="7.5" rx="3" ry="2" fill="#9eb4d6" opacity="0.9"/><circle cx="8.5" cy="12" r="0.9" fill="#3a2e25"/></svg>'
  );

function resolvePluginLogoUrl(
  sidecarId: string,
  pluginPath: string,
  installedPlugins: HostInstalledPlugin[],
  pluginLogos?: Record<string, string>
): string {
  const pluginName = sidecarId.includes('/') ? sidecarId.split('/')[0] : sidecarId;

  const matchedPlugin =
    (pluginPath ? installedPlugins.find((p) => p?.path === pluginPath) : undefined) ??
    installedPlugins.find((p) => p?.name === pluginName);
  const rawLogo = typeof matchedPlugin?.logo === 'string' ? matchedPlugin.logo.trim() : '';

  if (rawLogo && isSafeDisplayLogoUrl(rawLogo)) {
    return rawLogo;
  }

  if (pluginLogos) {
    const candidates = [
      sidecarId,
      pluginPath,
      pluginPath ? uriToLocalPath(pluginPath) : '',
      rawLogo,
      rawLogo ? uriToLocalPath(rawLogo) : '',
      matchedPlugin?.name || '',
      pluginName
    ];
    for (const key of candidates) {
      if (!key) continue;
      const hit = pluginLogos[key];
      if (hit && isSafeDisplayLogoUrl(hit)) {
        return hit;
      }
    }
  }

  if (sidecarId === 'swarm/swarm_board') {
    return BUILTIN_SWARM_LOGO_DATA_URI;
  }

  return '';
}

export function getInstalledSidecarViews(
  featureManager: HostFeatureManager | null,
  cascadeId: string,
  pluginsContext?: HostPluginsContext | null,
  pluginLogos?: Record<string, string>
): InstalledSidecarView[] {
  const ext = featureManager?.get?.('extensibility') as HostExtensibilityFeature | undefined;
  if (!ext) return [];
  const provider = (cascadeId ? ext.getSidecarsProvider?.(cascadeId) : null) ?? ext.provider;
  const rawList = provider?.getState?.();
  if (!Array.isArray(rawList)) return [];

  const installedPlugins = pluginsContext?.provider?.getState?.()?.installedPlugins ?? [];
  const views: InstalledSidecarView[] = [];
  for (const item of rawList) {
    const uiConfig = item?.config?.uiConfig;
    if (!uiConfig || !Array.isArray(uiConfig.views)) continue;
    const baseUrl = typeof item.baseUrl === 'string' ? item.baseUrl : '';
    const hasUrl = baseUrl.length > 0;
    const enabled = item?.userConfig?.enabled !== false;
    if (!hasUrl && !enabled) continue;

    const sidecarId = String(item.sidecarId || '');
    if (!sidecarId) continue;
    const pluginPath = typeof item.pluginPath === 'string' ? item.pluginPath : '';
    const pluginName = sidecarId.includes('/') ? sidecarId.split('/')[0] : sidecarId;
    const logoUrl = resolvePluginLogoUrl(
      sidecarId,
      pluginPath,
      installedPlugins,
      pluginLogos
    );

    for (const view of uiConfig.views) {
      if (!view || typeof view.path !== 'string') continue;
      if (!isAuxPaneEntrypoint(view.entrypoint)) continue;
      const resolvedUrl =
        hasUrl && typeof ext.resolveSidecarUrl === 'function'
          ? ext.resolveSidecarUrl(baseUrl, view.path)
          : '';
      views.push({
        sidecarId,
        title: String(view.title || uiConfig.displayName || sidecarId),
        path: view.path,
        url: resolvedUrl,
        status: typeof item.status === 'number' ? item.status : 0,
        lazy: !hasUrl,
        running: item.status === 1,
        pluginName,
        pluginPath,
        logoUrl
      });
    }
  }
  return views;
}

export function launchSidecarView(
  runtime: HostRuntime,
  scope: HostPanelScope,
  cascadeId: string,
  view: InstalledSidecarView
): boolean {
  if (!runtime.store) return false;
  const tabId = `sidecar__${view.sidecarId}__${view.path}`;
  const sidecarView: Record<string, unknown> = {
    sidecarId: view.sidecarId,
    path: view.path,
    url: view.url,
    title: view.title
  };

  openSidePanelTab(runtime, scope, { type: 'sidecarView', sidecarView }, { tabId });

  const ext = runtime.featureManager?.get?.('extensibility') as HostExtensibilityFeature | undefined;
  if (ext?.ensureSidecarStarted && (view.lazy || !view.running)) {
    try {
      void Promise.resolve(ext.ensureSidecarStarted(view.sidecarId, cascadeId || undefined)).catch(() => {});
    } catch {}
  }
  return true;
}

export function extractParentDirectory(fsPath: string): string {
  const cleaned = fsPath.replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  if (idx < 0) return '';
  if (idx === 0) return '/';
  if (idx === 2 && /^[A-Za-z]:/.test(cleaned)) return cleaned.slice(0, 3);
  return cleaned.slice(0, idx);
}

export function inferHomeDirFromPaths(paths: string[], explicitHomeDir = ''): string {
  if (explicitHomeDir && explicitHomeDir.trim()) return explicitHomeDir.trim();
  for (const p of paths) {
    const macMatch = p.match(/^(\/Users\/[^/]+)(?:\/|$)/);
    if (macMatch) return macMatch[1];
    const linuxMatch = p.match(/^(\/home\/[^/]+)(?:\/|$)/);
    if (linuxMatch) return linuxMatch[1];
    const winMatch = p.match(/^([A-Za-z]:\\Users\\[^\\]+)(?:\\|$)/i);
    if (winMatch) return winMatch[1];
  }
  return '';
}

interface LiveRepoMetadata {
  branch: string;
  githubRepo: string;
  branches: string[];
  headCommit: string;
  commitsAhead: number;
  commitsBehind: number;
  isWorktree: boolean;
}

export interface DetectedWorktreeInfo {
  isWorktree: boolean;
  repoName: string;
  worktreeName: string;
}

const ANTIGRAVITY_WORKTREE_RE =
  /(?:^|[\\/])\.gemini[\\/]antigravity(?:-cli)?[\\/]worktrees[\\/]([^\\/]+)[\\/]([^\\/]+)$/;
const REPO_NESTED_WORKTREE_RE =
  /(?:^|[\\/])([^\\/]+)[\\/]\.(?:claude[\\/])?worktrees[\\/]([^\\/]+)$/;
const GENERIC_WORKTREE_RE = /(?:^|[\\/])worktrees[\\/]([^\\/]+)[\\/]([^\\/]+)$/;

export function detectWorktreeInfo(
  localPath: string,
  githubRepo = '',
  hostIsWorktree = false
): DetectedWorktreeInfo {
  const cleaned = localPath.replace(/[\\/]+$/, '');
  const agMatch = cleaned.match(ANTIGRAVITY_WORKTREE_RE);
  if (agMatch) {
    return { isWorktree: true, repoName: agMatch[1], worktreeName: agMatch[2] };
  }
  const nestedMatch = cleaned.match(REPO_NESTED_WORKTREE_RE);
  if (nestedMatch) {
    return { isWorktree: true, repoName: nestedMatch[1], worktreeName: nestedMatch[2] };
  }
  const genericMatch = cleaned.match(GENERIC_WORKTREE_RE);
  if (genericMatch) {
    return { isWorktree: true, repoName: genericMatch[1], worktreeName: genericMatch[2] };
  }
  if (hostIsWorktree) {
    const slug = extractDirBasename(cleaned);
    const repoFromGithub = githubRepo.includes('/') ? githubRepo.split('/').pop() || '' : '';
    return {
      isWorktree: true,
      repoName: repoFromGithub || slug,
      worktreeName: slug
    };
  }
  return { isWorktree: false, repoName: '', worktreeName: '' };
}

function normalizeComparablePath(uriOrPath: string): string {
  const local = uriToLocalPath(uriOrPath);
  return local.replace(/\\/g, '/').replace(/\/+$/, '');
}

function lookupLiveRepoMetaForUri(
  state: Record<string, any>,
  cascadeId: string,
  uri: string,
  localPath: string,
  fallbackBranch: string,
  fallbackGithubRepo: string
): LiveRepoMetadata {
  let branch = '';
  let headCommit = '';
  let commitsAhead = 0;
  let commitsBehind = 0;
  let isWorktree = false;
  const normalizedTarget = normalizeComparablePath(localPath || uri);

  const vcsMap = state?.vcsWorkspaceState?.byWorkspaceUri;
  if (vcsMap && typeof vcsMap === 'object') {
    const scopedKey = cascadeId ? `${cascadeId}\u0000${uri}` : uri;
    let vcsEntry = vcsMap[scopedKey] ?? vcsMap[uri];
    if (!vcsEntry) {
      const suffix = `\u0000${uri}`;
      let fallbackEntry: any = null;
      for (const [k, v] of Object.entries(vcsMap)) {
        if (k === uri || k.endsWith(suffix)) {
          vcsEntry = v;
          break;
        }
        const sepIdx = k.indexOf('\u0000');
        const keyCascade = sepIdx >= 0 ? k.slice(0, sepIdx) : '';
        const keyUri = sepIdx >= 0 ? k.slice(sepIdx + 1) : k;
        if (normalizeComparablePath(keyUri) === normalizedTarget) {
          if (cascadeId && keyCascade === cascadeId) {
            vcsEntry = v;
            break;
          }
          if (!fallbackEntry) fallbackEntry = v;
        }
      }
      if (!vcsEntry && fallbackEntry) vcsEntry = fallbackEntry;
    }
    if (vcsEntry && typeof vcsEntry === 'object') {
      if (typeof vcsEntry.currentRef === 'string' && vcsEntry.currentRef.trim()) {
        branch = vcsEntry.currentRef.trim();
      }
      if (typeof vcsEntry.activeCommitId === 'string' && vcsEntry.activeCommitId.trim()) {
        headCommit = vcsEntry.activeCommitId.trim();
      }
      if (typeof vcsEntry.commitsAhead === 'number') commitsAhead = vcsEntry.commitsAhead;
      if (typeof vcsEntry.commitsBehind === 'number') commitsBehind = vcsEntry.commitsBehind;
      if (vcsEntry.isWorktree === true) isWorktree = true;
    }
  }

  let githubRepo = '';
  let branches: string[] = [];

  const repoQueries = state?.repoInfoApi?.queries;
  if (repoQueries && typeof repoQueries === 'object') {
    const entries = Object.values(repoQueries) as Array<{ data?: Record<string, any>; fulfilledTimeStamp?: number }>;
    entries.sort((a, b) => (b?.fulfilledTimeStamp ?? 0) - (a?.fulfilledTimeStamp ?? 0));
    for (const entry of entries) {
      const data = entry?.data;
      if (!data || typeof data !== 'object') continue;
      let repo = data[uri];
      if (!repo) {
        for (const [k, v] of Object.entries(data)) {
          if (normalizeComparablePath(k) === normalizedTarget) {
            repo = v;
            break;
          }
        }
      }
      if (!repo || typeof repo !== 'object') continue;
      if (!branch && typeof repo.currentBranch === 'string' && repo.currentBranch.trim()) {
        branch = repo.currentBranch.trim();
      }
      if (!githubRepo && typeof repo.githubRepo === 'string' && repo.githubRepo.trim()) {
        githubRepo = repo.githubRepo.trim();
      }
      if (branches.length === 0 && Array.isArray(repo.branches)) {
        branches = repo.branches.filter((b: unknown): b is string => typeof b === 'string' && b.trim().length > 0);
      }
      if (!headCommit && typeof repo.headCommit === 'string' && repo.headCommit.trim()) {
        headCommit = repo.headCommit.trim();
      }
      if (repo.isWorktree === true) isWorktree = true;
      if (githubRepo && branches.length > 0) break;
    }
  }

  if (!branch) {
    branch = fallbackBranch.trim();
  }
  if (!githubRepo) {
    githubRepo = fallbackGithubRepo.trim();
  }
  if (branch && branches.length > 0 && !branches.includes(branch)) {
    branches = [branch, ...branches];
  }

  return { branch, githubRepo, branches, headCommit, commitsAhead, commitsBehind, isWorktree };
}

export function buildWorkspaceDisplayItems(
  state: Record<string, any> | null,
  cascadeId: string,
  projectId: string,
  homeDir = ''
): WorkspaceDisplayItem[] {
  if (!state || typeof state !== 'object') return [];

  const uriOrder: string[] = [];
  const fallbackBranches = new Map<string, string>();
  const fallbackGithubRepos = new Map<string, string>();
  const addUri = (rawUri: unknown, branch?: unknown, githubRepo?: unknown) => {
    if (typeof rawUri !== 'string') return;
    const trimmed = rawUri.trim();
    if (!trimmed) return;
    if (!uriOrder.includes(trimmed)) {
      uriOrder.push(trimmed);
    }
    if (typeof branch === 'string' && branch.trim() && !fallbackBranches.has(trimmed)) {
      fallbackBranches.set(trimmed, branch.trim());
    }
    if (typeof githubRepo === 'string' && githubRepo.trim() && !fallbackGithubRepos.has(trimmed)) {
      fallbackGithubRepos.set(trimmed, githubRepo.trim());
    }
  };

  const summary = cascadeId ? state?.trajectorySummaries?.summaries?.[cascadeId] : null;
  if (Array.isArray(summary?.workspaces)) {
    for (const ws of summary.workspaces) {
      addUri(ws?.workspaceFolderAbsoluteUri, ws?.branchName, ws?.repository?.computedName);
    }
  }
  if (Array.isArray(summary?.trajectoryMetadata?.workspaces)) {
    for (const ws of summary.trajectoryMetadata.workspaces) {
      addUri(ws?.workspaceFolderAbsoluteUri, ws?.branchName, ws?.repository?.computedName);
    }
  }
  if (Array.isArray(summary?.trajectoryMetadata?.workspaceUris)) {
    for (const uri of summary.trajectoryMetadata.workspaceUris) {
      addUri(uri);
    }
  }

  const newConvoUris = cascadeId ? state?.newConvoWorkspace?.workspaceUrisByCascadeId?.[cascadeId] : null;
  if (Array.isArray(newConvoUris)) {
    for (const uri of newConvoUris) addUri(uri);
  } else if (typeof newConvoUris === 'string') {
    for (const uri of parseWorkspaceUris(newConvoUris)) addUri(uri);
  }

  const effectiveProjectId =
    projectId ||
    (typeof summary?.trajectoryMetadata?.projectId === 'string' ? summary.trajectoryMetadata.projectId : '');
  const project = effectiveProjectId ? state?.sidebarProjects?.projects?.[effectiveProjectId] : null;
  if (uriOrder.length === 0 && Array.isArray(project?.folderUris)) {
    for (const uri of project.folderUris) {
      addUri(uri);
    }
  }

  if (uriOrder.length === 0) return [];

  const resolvedPaths = uriOrder.map((u) => uriToLocalPath(u)).filter(Boolean);
  const resolvedHome = inferHomeDirFromPaths(resolvedPaths, homeDir);
  const seenLocal = new Set<string>();
  const items: WorkspaceDisplayItem[] = [];

  for (const uri of uriOrder) {
    const localPath = uriToLocalPath(uri);
    if (!localPath || seenLocal.has(localPath)) continue;
    seenLocal.add(localPath);

    const meta = lookupLiveRepoMetaForUri(
      state,
      cascadeId,
      uri,
      localPath,
      fallbackBranches.get(uri) || '',
      fallbackGithubRepos.get(uri) || ''
    );
    const wt = detectWorktreeInfo(localPath, meta.githubRepo, meta.isWorktree);
    const name = wt.isWorktree && wt.repoName ? wt.repoName : extractDirBasename(localPath);
    const parentRaw = extractParentDirectory(localPath);
    const parentDisplayPath = parentRaw ? formatDisplayPath(parentRaw, resolvedHome) : '';
    const displayPath = formatDisplayPath(localPath, resolvedHome);

    items.push({
      uri,
      localPath,
      name,
      parentDisplayPath,
      displayPath,
      branch: meta.branch,
      isWorktree: wt.isWorktree || undefined,
      worktreeName: wt.isWorktree ? wt.worktreeName || undefined : undefined,
      githubRepo: meta.githubRepo || undefined,
      branches: meta.branches.length > 0 ? meta.branches : undefined,
      headCommit: meta.headCommit || undefined,
      commitsAhead: meta.commitsAhead || undefined,
      commitsBehind: meta.commitsBehind || undefined
    });
  }

  return items;
}

/** 轻量级单向触发 Sidecar 桥接动作，不占用 `__ag_bridge_response` 避免与 `@cc` 冲突。 */
export function postAuraBridgeAction(action: string, payload: Record<string, unknown>): boolean {
  if (typeof agGlobal.__ag_bridge_action !== 'function') return false;
  try {
    agGlobal.__ag_bridge_action(JSON.stringify({ action, ...payload }));
    return true;
  } catch {
    return false;
  }
}

export function openExternalUrl(url: string): boolean {
  if (!url) return false;
  const native = (globalThis as Record<string, any>).electronNative;
  if (typeof native?.openExternal === 'function') {
    try {
      void native.openExternal(url);
      return true;
    } catch {}
  }
  try {
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch {
    return false;
  }
}

export function revealPathInFileManager(uri: string, localPath: string): boolean {
  const native = (globalThis as Record<string, any>).electronNative;
  if (typeof native?.revealInFilePicker === 'function' && (uri || localPath)) {
    try {
      void native.revealInFilePicker(uri || `file://${localPath}`);
      return true;
    } catch {}
  }
  if (localPath) {
    return postAuraBridgeAction('open-directory', { path: localPath });
  }
  return false;
}

export function readElementText(el: Element): string {
  return ((el as HTMLElement).innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
}

export function openFilesInSidePanel(): boolean {
  const runtime = findHostRuntime();
  const scope = resolveActivePanelScope(runtime.store);
  if (!scope) {
    document.querySelector<HTMLElement>('[data-testid="overview-panel-row-files"]')?.click();
    return true;
  }
  const pane = getSidePanelConversationPane(runtime.store, scope);
  const existing = pane.tabs.find((t) => t.content?.type === 'fileView');
  if (existing) {
    return openSidePanelTab(runtime, scope, existing.content, { tabId: existing.id, keepOpen: true });
  }
  return openSidePanelTab(
    runtime,
    scope,
    { type: 'fileView', fileView: {} },
    { tabId: 'file__empty', keepOpen: true }
  );
}
