import { resolveWidgetLocale } from '../shared/config-schema';
import { escapeHtml } from '../shared/format';
import type { AuraConfig, WidgetLocale } from '../types';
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
  buildWorkspaceDisplayItems,
  extractActiveCascadeId,
  extractActiveProjectId,
  extractUrlCascadeId,
  findHostRuntime,
  openExternalUrl,
  openFilesInSidePanel,
  openOverviewPanelForCascade,
  postAuraBridgeAction,
  revealPathInFileManager,
  type WorkspaceDisplayItem
} from './host-bridge';
import { findOverviewScrollContainer } from './overview-context';
import { agGlobal } from './types';

export const OVERVIEW_WORKSPACE_SECTION_ID = 'ag-overview-workspace-section';
export const OVERVIEW_WS_MENU_ID = 'ag-overview-ws-menu';

interface OverviewWorkspaceLocale {
  sectionAria: string;
  folderMenuAria: string;
  branchMenuAria: string;
  copiedBadge: string;
  showInFinder: string;
  revealInFileManager: string;
  openOnGitHub: string;
  openBranchOnGitHub: string;
  copyPath: string;
  openInFiles: string;
  addWorkspace: string;
  openInTerminal: string;
  copyBranchName: string;
  copyCommitHash: string;
  viewChanges: string;
  switchBranchHeading: string;
}

const OVERVIEW_WS_I18N: Record<WidgetLocale, OverviewWorkspaceLocale> = {
  default: {
    sectionAria: 'Current workspace and branch',
    folderMenuAria: 'Workspace folder actions',
    branchMenuAria: 'Git branch actions',
    copiedBadge: 'Copied',
    showInFinder: 'Show in Finder',
    revealInFileManager: 'Reveal in File Manager',
    openOnGitHub: 'Open repository on GitHub',
    openBranchOnGitHub: 'Open branch on GitHub',
    copyPath: 'Copy path',
    openInFiles: 'Open in Files',
    addWorkspace: 'Add workspace...',
    openInTerminal: 'Open in terminal',
    copyBranchName: 'Copy branch name',
    copyCommitHash: 'Copy commit hash',
    viewChanges: 'View changes',
    switchBranchHeading: 'Switch branch'
  },
  'zh-CN': {
    sectionAria: '当前工作区目录与分支',
    folderMenuAria: '工作区目录操作',
    branchMenuAria: 'Git 分支操作',
    copiedBadge: '已复制',
    showInFinder: '在访达中显示',
    revealInFileManager: '在文件管理器中显示',
    openOnGitHub: '在 GitHub 中打开仓库',
    openBranchOnGitHub: '在 GitHub 中打开分支',
    copyPath: '复制路径',
    openInFiles: '在 Files 面板中打开',
    addWorkspace: '添加工作区...',
    openInTerminal: '在终端中打开',
    copyBranchName: '复制分支名',
    copyCommitHash: '复制 Commit Hash',
    viewChanges: '查看变更 (Review)',
    switchBranchHeading: '切换分支'
  },
  'ja-JP': {
    sectionAria: '現在のワークスペースとブランチ',
    folderMenuAria: 'ワークスペース操作',
    branchMenuAria: 'Git ブランチ操作',
    copiedBadge: 'コピー済み',
    showInFinder: 'Finder で表示',
    revealInFileManager: 'ファイルマネージャーで表示',
    openOnGitHub: 'GitHub でリポジトリを開く',
    openBranchOnGitHub: 'GitHub でブランチを開く',
    copyPath: 'パスをコピー',
    openInFiles: 'Files パネルで開く',
    addWorkspace: 'ワークスペースを追加...',
    openInTerminal: 'ターミナルで開く',
    copyBranchName: 'ブランチ名をコピー',
    copyCommitHash: 'コミットハッシュをコピー',
    viewChanges: '変更を確認 (Review)',
    switchBranchHeading: 'ブランチを切り替え'
  },
  'ko-KR': {
    sectionAria: '현재 워크스페이스 및 브랜치',
    folderMenuAria: '워크스페이스 작업',
    branchMenuAria: 'Git 브랜치 작업',
    copiedBadge: '복사됨',
    showInFinder: 'Finder에서 보기',
    revealInFileManager: '파일 관리자에서 보기',
    openOnGitHub: 'GitHub에서 저장소 열기',
    openBranchOnGitHub: 'GitHub에서 브랜치 열기',
    copyPath: '경로 복사',
    openInFiles: 'Files 패널에서 열기',
    addWorkspace: '워크스페이스 추가...',
    openInTerminal: '터미널에서 열기',
    copyBranchName: '브랜치 이름 복사',
    copyCommitHash: '커밋 해시 복사',
    viewChanges: '변경 사항 보기 (Review)',
    switchBranchHeading: '브랜치 전환'
  }
};

function getLocale(language: AuraConfig['language'] | WidgetLocale): OverviewWorkspaceLocale {
  return OVERVIEW_WS_I18N[resolveWidgetLocale(language)];
}

function isMacPlatform(): boolean {
  if (typeof document !== 'undefined') {
    const osAttr = document.documentElement.getAttribute('data-ag-os');
    if (osAttr) return osAttr === 'darwin';
  }
  if (typeof navigator !== 'undefined') {
    return /Mac/i.test(navigator.platform || '');
  }
  return true;
}

const FOLDER_ICON_SVG =
  '<svg class="ag-ov-ws-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.2A2.2 2.2 0 0 1 5.2 5h4.1a2 2 0 0 1 1.45.62l1.1 1.16A2 2 0 0 0 13.3 7.4h5.5A2.2 2.2 0 0 1 21 9.6v7.2a2.2 2.2 0 0 1-2.2 2.2H5.2A2.2 2.2 0 0 1 3 16.8V7.2Z"/></svg>';

const GIT_BRANCH_ICON_SVG =
  '<svg class="ag-ov-ws-ico" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.5" cy="6" r="2.3"/><circle cx="6.5" cy="18" r="2.3"/><circle cx="17.5" cy="6" r="2.3"/><path d="M6.5 8.3v7.4"/><path d="M17.5 8.3c0 3.7-2.6 5.2-11 5.2"/></svg>';

const GIT_BRANCH_ICON_SM_SVG =
  '<svg class="ag-ov-ws-branch-ico" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6.5" cy="6" r="2.3"/><circle cx="6.5" cy="18" r="2.3"/><circle cx="17.5" cy="6" r="2.3"/><path d="M6.5 8.3v7.4"/><path d="M17.5 8.3c0 3.7-2.6 5.2-11 5.2"/></svg>';

const CHECK_ICON_SVG =
  '<svg class="ag-fm-check" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

export function filterDisplayBranches(branches: string[] | undefined, activeBranch: string): string[] {
  if (!Array.isArray(branches) || branches.length === 0) return [];
  const filtered = branches.filter(
    (b) => b === activeBranch || !b.startsWith('worktree-agent-')
  );
  const unique = Array.from(new Set(filtered));
  unique.sort((a, b) => {
    if (a === activeBranch) return -1;
    if (b === activeBranch) return 1;
    return a.localeCompare(b);
  });
  return unique;
}

function formatMenuContextHeading(item: WorkspaceDisplayItem): string {
  return item.isWorktree ? `${item.name} · worktree` : item.name;
}

export function buildFolderMenuHtml(
  item: WorkspaceDisplayItem,
  language: AuraConfig['language'] = 'default',
  macOs = isMacPlatform(),
  showHeader = Boolean(item.isWorktree)
): string {
  const t = getLocale(language);
  const revealLabel = macOs ? t.showInFinder : t.revealInFileManager;

  const group1: string[] = [
    `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="reveal"><span class="ag-fm-item-label">${escapeHtml(revealLabel)}</span></button>`
  ];
  if (item.githubRepo) {
    group1.push(
      `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="open-github"><span class="ag-fm-item-label">${escapeHtml(t.openOnGitHub)}</span></button>`
    );
  }

  const group2: string[] = [
    `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="copy-path"><span class="ag-fm-item-label">${escapeHtml(t.copyPath)}</span></button>`,
    `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="open-files"><span class="ag-fm-item-label">${escapeHtml(t.openInFiles)}</span></button>`,
    `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="add-workspace"><span class="ag-fm-item-label">${escapeHtml(t.addWorkspace)}</span></button>`
  ];

  const group3: string[] = [
    `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="open-terminal"><span class="ag-fm-item-label">${escapeHtml(t.openInTerminal)}</span></button>`
  ];

  const parts: string[] = [];
  if (showHeader) {
    parts.push(`<div class="ag-fm-section-label">${escapeHtml(formatMenuContextHeading(item))}</div>`);
  }
  parts.push(
    group1.join(''),
    `<div class="ag-fm-divider" role="separator"></div>`,
    group2.join(''),
    `<div class="ag-fm-divider" role="separator"></div>`,
    group3.join('')
  );
  return parts.join('');
}

export function buildBranchMenuHtml(
  item: WorkspaceDisplayItem,
  language: AuraConfig['language'] = 'default',
  showHeader = Boolean(item.isWorktree)
): string {
  const t = getLocale(language);
  const group1: string[] = [
    `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="copy-branch"><span class="ag-fm-item-label">${escapeHtml(t.copyBranchName)}</span></button>`
  ];
  if (item.githubRepo && item.branch) {
    group1.push(
      `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="open-branch-github"><span class="ag-fm-item-label">${escapeHtml(t.openBranchOnGitHub)}</span></button>`
    );
  }
  if (item.headCommit) {
    const shortSha = item.headCommit.slice(0, 7);
    group1.push(
      `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="copy-commit"><span class="ag-fm-item-label">${escapeHtml(t.copyCommitHash)}</span><span class="ag-fm-item-meta">${escapeHtml(shortSha)}</span></button>`
    );
  }

  const group2: string[] = [
    `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item" data-ag-ws-cmd="view-changes"><span class="ag-fm-item-label">${escapeHtml(t.viewChanges)}</span></button>`
  ];

  const sections: string[] = [];
  if (showHeader) {
    sections.push(`<div class="ag-fm-section-label">${escapeHtml(formatMenuContextHeading(item))}</div>`);
  }
  sections.push(
    group1.join(''),
    `<div class="ag-fm-divider" role="separator"></div>`,
    group2.join('')
  );

  const branches = filterDisplayBranches(item.branches, item.branch);
  if (branches.length > 1) {
    const branchRows = branches
      .map((br) => {
        const isCurrent = br === item.branch;
        return [
          `<button type="button" role="menuitem" tabindex="-1" class="ag-fm-item${isCurrent ? ' is-active-branch' : ''}" data-ag-ws-cmd="switch-branch" data-ag-ws-target-branch="${escapeHtml(br)}"${isCurrent ? ' aria-disabled="true"' : ''}>`,
          `<span class="ag-fm-item-label">${escapeHtml(br)}</span>`,
          isCurrent ? CHECK_ICON_SVG : '',
          `</button>`
        ].join('');
      })
      .join('');
    sections.push(
      `<div class="ag-fm-divider" role="separator"></div>`,
      `<div class="ag-fm-section-label">${escapeHtml(t.switchBranchHeading)}</div>`,
      `<div class="ag-fm-list ag-ov-ws-branch-list" role="none">${branchRows}</div>`
    );
  }

  return sections.join('');
}

export function buildOverviewWorkspaceHtml(
  items: WorkspaceDisplayItem[],
  language: AuraConfig['language'] = 'default'
): string {
  if (items.length === 0) return '';
  const t = getLocale(language);

  if (items.length === 1) {
    const [primary] = items;
    const rows: string[] = [];
    const baseTitle = primary.displayPath || primary.localPath;
    const primaryTitle = primary.isWorktree ? `${baseTitle} (worktree)` : baseTitle;
    const secondaryPart = primary.isWorktree
      ? `<span class="ag-ov-ws-wt-badge">worktree</span>`
      : primary.parentDisplayPath
        ? `<span class="ag-ov-ws-sep" aria-hidden="true">·</span><span class="ag-ov-ws-parent">${escapeHtml(primary.parentDisplayPath)}</span>`
        : '';

    rows.push(
      [
        `<button type="button" class="ag-ov-ws-row ag-ov-ws-primary${primary.isWorktree ? ' is-worktree' : ''}" aria-haspopup="menu" aria-expanded="false" data-ag-ws-menu="folder" data-ag-ws-idx="0" data-ag-ws-path="${escapeHtml(primary.localPath)}" title="${escapeHtml(primaryTitle)}">`,
        FOLDER_ICON_SVG,
        `<span class="ag-ov-ws-label"><span class="ag-ov-ws-name">${escapeHtml(primary.name)}</span>${secondaryPart}</span>`,
        `<span class="ag-ov-ws-copied" aria-hidden="true">${escapeHtml(t.copiedBadge)}</span>`,
        `</button>`
      ].join('')
    );

    if (primary.branch) {
      rows.push(
        [
          `<button type="button" class="ag-ov-ws-row ag-ov-ws-branch-row" aria-haspopup="menu" aria-expanded="false" data-ag-ws-menu="branch" data-ag-ws-idx="0" data-ag-ws-branch="${escapeHtml(primary.branch)}" title="${escapeHtml(primary.branch)}">`,
          GIT_BRANCH_ICON_SVG,
          `<span class="ag-ov-ws-branch">${escapeHtml(primary.branch)}</span>`,
          `<span class="ag-ov-ws-copied" aria-hidden="true">${escapeHtml(t.copiedBadge)}</span>`,
          `</button>`
        ].join('')
      );
    }

    return `<div class="ag-ov-ws-list" role="region" aria-label="${escapeHtml(t.sectionAria)}">${rows.join('')}</div>`;
  }

  const rows = items.map((item, idx) => {
    const basePath = item.displayPath || item.localPath;
    const folderTitle = item.isWorktree ? `${basePath} (worktree)` : basePath;
    const wtBadge = item.isWorktree
      ? `<span class="ag-ov-ws-wt-badge is-compact" title="worktree">WT</span>`
      : '';
    const folderBtn = [
      `<button type="button" class="ag-ov-ws-row ag-ov-ws-folder-trigger${item.isWorktree ? ' is-worktree' : ''}" aria-haspopup="menu" aria-expanded="false" data-ag-ws-menu="folder" data-ag-ws-idx="${idx}" data-ag-ws-path="${escapeHtml(item.localPath)}" title="${escapeHtml(folderTitle)}">`,
      FOLDER_ICON_SVG,
      `<span class="ag-ov-ws-label"><span class="ag-ov-ws-name">${escapeHtml(item.name)}</span>${wtBadge}</span>`,
      `<span class="ag-ov-ws-copied" aria-hidden="true">${escapeHtml(t.copiedBadge)}</span>`,
      `</button>`
    ].join('');

    const branchTitle = item.isWorktree
      ? `${item.name} (worktree): ${item.branch}`
      : `${item.name}: ${item.branch}`;
    const branchBtn = item.branch
      ? [
          `<button type="button" class="ag-ov-ws-branch-trigger" aria-haspopup="menu" aria-expanded="false" data-ag-ws-menu="branch" data-ag-ws-idx="${idx}" data-ag-ws-branch="${escapeHtml(item.branch)}" title="${escapeHtml(branchTitle)}" aria-label="${escapeHtml(branchTitle)}">`,
          GIT_BRANCH_ICON_SM_SVG,
          `<span class="ag-ov-ws-branch-text">${escapeHtml(item.branch)}</span>`,
          `</button>`
        ].join('')
      : '';

    return `<div class="ag-ov-ws-multi-row" data-ag-ws-idx="${idx}">${folderBtn}${branchBtn}</div>`;
  });

  return `<div class="ag-ov-ws-list is-multi" role="region" aria-label="${escapeHtml(t.sectionAria)}">${rows.join('')}</div>`;
}

interface OverviewWorkspaceState {
  enabled: boolean;
  autoOpenOverview: boolean;
  language: AuraConfig['language'];
  homeDir: string;
  latestItems: WorkspaceDisplayItem[];
  autoOpenHandledIds: Set<string>;
  storeUnsubscribe: (() => void) | null;
}

const wsState: OverviewWorkspaceState = {
  enabled: true,
  autoOpenOverview: true,
  language: 'default',
  homeDir: '',
  latestItems: [],
  autoOpenHandledIds: new Set<string>(),
  storeUnsubscribe: null
};

export function maybeAutoOpenOverviewPanel(): boolean {
  if (typeof document === 'undefined' || !wsState.enabled || !wsState.autoOpenOverview) {
    return false;
  }
  const cascadeId = extractUrlCascadeId();
  if (!cascadeId || wsState.autoOpenHandledIds.has(cascadeId)) {
    return false;
  }
  if (
    !document.querySelector('[data-testid="toggle-overview-panel"]') &&
    !document.querySelector('[data-testid="overview-panel"]')
  ) {
    return false;
  }
  const { store } = findHostRuntime();
  if (!store) return false;

  wsState.autoOpenHandledIds.add(cascadeId);
  return openOverviewPanelForCascade(store, cascadeId);
}

export function renderOverviewWorkspaceSection(): void {
  if (typeof document === 'undefined' || !wsState.enabled) return;

  const container = findOverviewScrollContainer();
  if (!container) return;

  const runtime = findHostRuntime();
  const state = runtime.store?.getState?.() ?? null;
  const cascadeId = extractActiveCascadeId();
  const projectId = extractActiveProjectId(runtime.store);
  const items = buildWorkspaceDisplayItems(state, cascadeId, projectId, wsState.homeDir);
  wsState.latestItems = items;

  if (items.length === 0) {
    document.getElementById(OVERVIEW_WORKSPACE_SECTION_ID)?.remove();
    return;
  }

  let section = document.getElementById(OVERVIEW_WORKSPACE_SECTION_ID);
  if (!section) {
    section = document.createElement('div');
    section.id = OVERVIEW_WORKSPACE_SECTION_ID;
    section.className = 'ag-ov-ws-section';
  }

  const nativeTopGroup = Array.from(container.children).find(
    (c) => c !== section && c.id !== 'ag-overview-context-section'
  ) as HTMLElement | undefined;

  if (nativeTopGroup) {
    nativeTopGroup.setAttribute('data-ag-overview-top-group', 'true');
    if (section.previousElementSibling !== nativeTopGroup || section.parentElement !== container) {
      nativeTopGroup.after(section);
    }
  } else if (section.parentElement !== container || container.firstElementChild !== section) {
    container.prepend(section);
  }

  const sig = `${wsState.language}|${items
    .map((it) => `${it.localPath}|${it.name}|${it.parentDisplayPath}|${it.branch}|${it.isWorktree ? '1' : '0'}`)
    .join('||')}`;
  if (section.dataset.agSig === sig) return;

  section.dataset.agSig = sig;
  section.innerHTML = buildOverviewWorkspaceHtml(items, wsState.language);
}

const wsScheduler = createRafScheduler(() => {
  maybeAutoOpenOverviewPanel();
  renderOverviewWorkspaceSection();
  ensureWorkspaceStoreSubscription();
}, 25);

function scheduleWorkspaceRender(): void {
  wsScheduler.schedule();
}

function ensureWorkspaceStoreSubscription(): void {
  if (wsState.storeUnsubscribe) return;
  const { store } = findHostRuntime();
  if (!store?.subscribe) return;
  wsState.storeUnsubscribe = store.subscribe(() => {
    const urlCid = extractUrlCascadeId();
    if (
      document.querySelector('[data-testid="overview-panel"]') ||
      (wsState.autoOpenOverview && urlCid && !wsState.autoOpenHandledIds.has(urlCid))
    ) {
      scheduleWorkspaceRender();
    }
  });
}

export function initOverviewWorkspace(
  enabled: boolean,
  language: AuraConfig['language'] = 'default',
  homeDir = '',
  autoOpenOverview = true
): void {
  uninstallOverviewWorkspace();
  wsState.enabled = enabled;
  wsState.autoOpenOverview = autoOpenOverview;
  wsState.language = language;
  wsState.homeDir = homeDir;
  if (!enabled || typeof document === 'undefined') return;

  const copiedTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();

  const copyWithFeedback = (text: string, rowBtn: HTMLElement) => {
    if (!text) return;
    try {
      void navigator.clipboard
        ?.writeText?.(text)
        .then(() => {
          rowBtn.classList.add('is-copied');
          const prev = copiedTimers.get(rowBtn);
          if (prev) clearTimeout(prev);
          copiedTimers.set(
            rowBtn,
            setTimeout(() => {
              rowBtn.classList.remove('is-copied');
            }, 1200)
          );
        })
        .catch(() => {});
    } catch {}
  };

  const onClick = (e: Event) => {
    const target = e.target as Element | null;
    const btn = target?.closest?.<HTMLElement>(
      `#${OVERVIEW_WORKSPACE_SECTION_ID} [data-ag-ws-menu]`
    );
    if (!btn) return;
    e.stopPropagation();

    const menuKind = btn.getAttribute('data-ag-ws-menu');
    const idx = Number(btn.getAttribute('data-ag-ws-idx') ?? '0');
    const item = Number.isInteger(idx) ? wsState.latestItems[idx] : undefined;
    if (!item) return;

    if (isFloatingMenuOpen(OVERVIEW_WS_MENU_ID) && btn.classList.contains('is-menu-open')) {
      closeFloatingMenu(false);
      return;
    }

    const t = getLocale(wsState.language);
    const isMulti = wsState.latestItems.length > 1;
    const showHeader = isMulti || Boolean(item.isWorktree);
    if (menuKind === 'folder') {
      openFloatingMenu({
        id: OVERVIEW_WS_MENU_ID,
        trigger: btn,
        ariaLabel: t.folderMenuAria,
        html: buildFolderMenuHtml(item, wsState.language, isMacPlatform(), showHeader),
        align: isMulti ? 'start' : 'match-width',
        minWidth: 210,
        maxWidth: 360,
        className: 'ag-ov-ws-floating-menu',
        onSelect: (menuItem) => {
          const cmd = menuItem.getAttribute('data-ag-ws-cmd');
          if (cmd === 'reveal') {
            revealPathInFileManager(item.uri, item.localPath);
          } else if (cmd === 'open-github' && item.githubRepo) {
            openExternalUrl(`https://github.com/${item.githubRepo}`);
          } else if (cmd === 'copy-path') {
            copyWithFeedback(item.localPath, btn);
          } else if (cmd === 'open-files') {
            openFilesInSidePanel();
          } else if (cmd === 'add-workspace') {
            document.querySelector<HTMLElement>('[data-testid="sidebar-add-project-button"]')?.click();
          } else if (cmd === 'open-terminal') {
            const sent = postAuraBridgeAction('open-in-terminal', { path: item.localPath });
            if (!sent) {
              document.querySelector<HTMLElement>('[data-testid="toggle-bottom-terminal-panel"]')?.click();
            }
          }
        }
      });
      return;
    }

    if (menuKind === 'branch') {
      const isInlineBranch = btn.classList.contains('ag-ov-ws-branch-trigger');
      openFloatingMenu({
        id: OVERVIEW_WS_MENU_ID,
        trigger: btn,
        ariaLabel: t.branchMenuAria,
        html: buildBranchMenuHtml(item, wsState.language, showHeader),
        align: isInlineBranch ? 'end' : 'match-width',
        minWidth: 210,
        maxWidth: 360,
        className: 'ag-ov-ws-floating-menu',
        onSelect: (menuItem) => {
          const cmd = menuItem.getAttribute('data-ag-ws-cmd');
          if (cmd === 'copy-branch') {
            copyWithFeedback(item.branch, btn);
          } else if (cmd === 'open-branch-github' && item.githubRepo && item.branch) {
            openExternalUrl(
              `https://github.com/${item.githubRepo}/tree/${encodeURIComponent(item.branch)}`
            );
          } else if (cmd === 'copy-commit' && item.headCommit) {
            copyWithFeedback(item.headCommit, btn);
          } else if (cmd === 'view-changes') {
            document.querySelector<HTMLElement>('[data-testid="overview-panel-row-review"]')?.click();
          } else if (cmd === 'switch-branch') {
            const targetBranch = menuItem.getAttribute('data-ag-ws-target-branch') || '';
            if (targetBranch && targetBranch !== item.branch) {
              postAuraBridgeAction('switch-git-branch', {
                path: item.localPath,
                branch: targetBranch
              });
            }
          }
        }
      });
    }
  };

  document.addEventListener('click', onClick, true);

  let observer: Disconnectable | null = null;
  if (typeof MutationObserver !== 'undefined' && document.body) {
    observer = subscribeBodyMutations(
      () => {
        const urlCid = extractUrlCascadeId();
        if (
          document.getElementById(OVERVIEW_WORKSPACE_SECTION_ID) ||
          document.querySelector('[data-testid="overview-panel"]') ||
          (wsState.autoOpenOverview && urlCid && !wsState.autoOpenHandledIds.has(urlCid))
        ) {
          scheduleWorkspaceRender();
        }
      },
      { childList: true, filterOwn: true, ignoreProse: true }
    );
  }

  agGlobal.__ag_overview_workspace_cleanup = () => {
    wsScheduler.cancel();
    if (wsState.storeUnsubscribe) {
      try {
        wsState.storeUnsubscribe();
      } catch {}
      wsState.storeUnsubscribe = null;
    }
    if (isFloatingMenuOpen(OVERVIEW_WS_MENU_ID)) {
      closeFloatingMenu(false);
    }
    observer?.disconnect();
    document.removeEventListener('click', onClick, true);
  };

  registerCleanup('overview-workspace', uninstallOverviewWorkspace);
  maybeAutoOpenOverviewPanel();
  renderOverviewWorkspaceSection();
  ensureWorkspaceStoreSubscription();
}

export function uninstallOverviewWorkspace(): void {
  unregisterCleanup('overview-workspace');
  if (agGlobal.__ag_overview_workspace_cleanup) {
    try {
      agGlobal.__ag_overview_workspace_cleanup();
    } catch {}
    agGlobal.__ag_overview_workspace_cleanup = null;
  }
  wsState.enabled = false;
  wsState.autoOpenOverview = false;
  wsState.latestItems = [];
  if (typeof document !== 'undefined') {
    if (isFloatingMenuOpen(OVERVIEW_WS_MENU_ID)) {
      closeFloatingMenu(false);
    }
    document.querySelectorAll('[data-ag-overview-top-group="true"]').forEach((el) => {
      el.removeAttribute('data-ag-overview-top-group');
    });
    document.getElementById(OVERVIEW_WORKSPACE_SECTION_ID)?.remove();
  }
}
