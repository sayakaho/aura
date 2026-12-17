import { resolveWidgetLocale } from '../shared/config-schema';
import type { AuraConfig, WidgetLocale } from '../types';
import {
  createRafScheduler,
  registerCleanup,
  subscribeBodyMutations,
  unregisterCleanup,
  type RafScheduler
} from './dom-hub';
import { findReactFiber } from './host-bridge';
import { agGlobal } from './types';

interface ActivitySummaryMessages {
  commands: (count: number) => string;
  searches: (count: number) => string;
  pages: (count: number) => string;
  filesRead: (count: number) => string;
  filesEdited: (count: number) => string;
  subagents: (count: number) => string;
  otherTools: (count: number) => string;
  failed: (count: number) => string;
  separator: string;
}

const ACTIVITY_SUMMARY_I18N: Partial<Record<WidgetLocale, ActivitySummaryMessages>> = {
  'zh-CN': {
    commands: (n) => `${n} 个命令`,
    searches: (n) => `${n} 次搜索`,
    pages: (n) => `${n} 个网页`,
    filesRead: (n) => `读 ${n} 个文件`,
    filesEdited: (n) => `改 ${n} 个文件`,
    subagents: (n) => `${n} 个 Subagents`,
    otherTools: (n) => `${n} 个操作`,
    failed: (n) => `${n} 次失败`,
    separator: '，'
  },
  'ja-JP': {
    commands: (c) => `${c} 件のコマンド`,
    searches: (c) => `${c} 回の検索`,
    pages: (c) => `${c} ページ閲覧`,
    filesRead: (c) => `${c} 件のファイルを閲覧`,
    filesEdited: (c) => `${c} 件のファイルを編集`,
    subagents: (c) => `${c} 件の Subagent`,
    otherTools: (c) => `${c} 個のツール`,
    failed: (c) => `${c} 件失敗`,
    separator: ' · '
  },
  'ko-KR': {
    commands: (c) => `${c}개 명령`,
    searches: (c) => `${c}회 검색`,
    pages: (c) => `${c}개 페이지`,
    filesRead: (c) => `${c}개 파일 읽음`,
    filesEdited: (c) => `${c}개 파일 수정`,
    subagents: (c) => `${c}개 Subagent`,
    otherTools: (c) => `${c}개 도구`,
    failed: (c) => `${c}개 실패`,
    separator: ' · '
  }
};

function resolveActivityLanguage(language?: AuraConfig['language'] | string | null): WidgetLocale {
  return resolveWidgetLocale(language);
}

export interface ActivityCounts {
  commands: number;
  searches: number;
  pages: number;
  filesRead: number;
  filesEdited: number;
  subagents: number;
  otherTools: number;
  failed: number;
}

export function formatActivitySummary(counts: ActivityCounts, language?: AuraConfig['language'] | string | null): string {
  const lang = resolveActivityLanguage(language);
  const msg = ACTIVITY_SUMMARY_I18N[lang];
  const parts: string[] = [];

  if (counts.commands > 0) {
    parts.push(msg ? msg.commands(counts.commands) : `${counts.commands} command${counts.commands > 1 ? 's' : ''}`);
  }
  if (counts.searches > 0) {
    parts.push(msg ? msg.searches(counts.searches) : `${counts.searches} search${counts.searches > 1 ? 'es' : ''}`);
  }
  if (counts.pages > 0) {
    parts.push(msg ? msg.pages(counts.pages) : `${counts.pages} page${counts.pages > 1 ? 's' : ''}`);
  }
  if (counts.filesRead > 0) {
    parts.push(msg ? msg.filesRead(counts.filesRead) : `read ${counts.filesRead} file${counts.filesRead > 1 ? 's' : ''}`);
  }
  if (counts.filesEdited > 0) {
    parts.push(msg ? msg.filesEdited(counts.filesEdited) : `edited ${counts.filesEdited} file${counts.filesEdited > 1 ? 's' : ''}`);
  }
  if (counts.subagents > 0) {
    parts.push(msg ? msg.subagents(counts.subagents) : `${counts.subagents} subagent${counts.subagents > 1 ? 's' : ''}`);
  }
  if (counts.otherTools > 0) {
    parts.push(msg ? msg.otherTools(counts.otherTools) : `${counts.otherTools} tool${counts.otherTools > 1 ? 's' : ''}`);
  }
  if (counts.failed > 0) {
    parts.push(msg ? msg.failed(counts.failed) : `${counts.failed} failed`);
  }

  const separator = msg?.separator ?? ', ';
  return parts.join(separator);
}

export function extractActivityCountsFromSegment(segment: unknown): ActivityCounts {
  const counts: ActivityCounts = {
    commands: 0,
    searches: 0,
    pages: 0,
    filesRead: 0,
    filesEdited: 0,
    subagents: 0,
    otherTools: 0,
    failed: 0
  };

  if (!segment || typeof segment !== 'object') return counts;
  const seg = segment as { steps?: Array<Record<string, unknown>> };
  if (!Array.isArray(seg.steps)) return counts;

  for (const s of seg.steps) {
    const isFailed = s.status === 4 || s.status === 'FAILED' || !!s.error || s.isError === true;
    if (isFailed) counts.failed++;

    const metadata = s.metadata as Record<string, unknown> | undefined;
    const metaToolCall = metadata?.toolCall as { name?: string } | undefined;
    const clientTool = s.clientSideToolCall as { name?: string } | undefined;
    const stepObj = s.step as { value?: Record<string, unknown> } | undefined;
    const valObj = stepObj?.value;

    const toolName =
      metaToolCall?.name ||
      clientTool?.name ||
      (typeof valObj?.toolName === 'string' ? valObj.toolName : undefined) ||
      (typeof valObj?.name === 'string' ? valObj.name : undefined) ||
      ((valObj?.toolCall as { name?: string } | undefined)?.name);

    if (!toolName) continue;
    const name = String(toolName).toLowerCase();

    if (name === 'run_command' || name.includes('bash') || name.includes('terminal') || name.includes('command')) {
      counts.commands++;
    } else if (name === 'search_web' || name.includes('search') || name.includes('google_search')) {
      counts.searches++;
    } else if (name === 'fetch_web_page' || name.includes('browse') || name.includes('fetch_url') || name.includes('view_page')) {
      counts.pages++;
    } else if (name === 'read_file' || name.includes('read_resource') || name.includes('cat_file')) {
      counts.filesRead++;
    } else if (name === 'edit_file' || name === 'write_file' || name.includes('edit') || name.includes('write')) {
      counts.filesEdited++;
    } else if (name === 'invoke_subagent' || name.includes('subagent') || name.includes('delegate')) {
      counts.subagents++;
    } else {
      counts.otherTools++;
    }
  }

  return counts;
}

export function findSegmentFromButton(btn: HTMLElement): unknown | null {
  try {
    let curr: Record<string, unknown> | undefined = findReactFiber(btn);
    for (let i = 0; i < 20 && curr; i++) {
      const p = curr.memoizedProps as { segment?: unknown } | undefined;
      if (p?.segment) {
        return p.segment;
      }
      curr = curr.return as Record<string, unknown> | undefined;
    }
  } catch {}
  return null;
}

export function updateButtonSummary(btn: HTMLElement, language?: AuraConfig['language'] | string | null): void {
  const segment = findSegmentFromButton(btn);
  if (!segment) return;

  const langKey = resolveActivityLanguage(language);
  const counts = extractActivityCountsFromSegment(segment);
  const text = formatActivitySummary(counts, langKey);
  if (!text) {
    btn.querySelector('.ag-activity-summary-badge')?.remove();
    return;
  }

  const sig = `${counts.commands}-${counts.searches}-${counts.pages}-${counts.filesRead}-${counts.filesEdited}-${counts.subagents}-${counts.failed}-${langKey}`;
  let badge = btn.querySelector('.ag-activity-summary-badge') as HTMLElement | null;

  if (badge && badge.dataset.agSig === sig) return;

  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'ag-activity-summary-badge text-muted-foreground';
    const textSpan = btn.querySelector('span');
    if (textSpan) {
      textSpan.after(badge);
    } else {
      btn.appendChild(badge);
    }
  }

  badge.dataset.agSig = sig;
  badge.textContent = ` · ${text}`;
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let summaryScheduler: RafScheduler | null = null;

function cancelScheduledUpdate(): void {
  if (debounceTimer !== null) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  summaryScheduler?.cancel();
  summaryScheduler = null;
}

export function initActivitySummary(enabled: boolean, language?: AuraConfig['language'] | string | null): void {
  uninstallActivitySummary();
  if (!enabled || typeof document === 'undefined') return;

  const lang = resolveActivityLanguage(language);
  const updateAll = () => {
    const btns = document.querySelectorAll('[data-testid="worked-for-collapsible"]');
    btns.forEach((b) => updateButtonSummary(b as HTMLElement, lang));
  };

  summaryScheduler = createRafScheduler(updateAll);
  updateAll();

  const scheduleUpdate = () => {
    if (debounceTimer !== null) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      summaryScheduler?.schedule();
    }, 120);
  };

  if (typeof MutationObserver !== 'undefined' && document.body) {
    agGlobal.__ag_activity_summary_observer = subscribeBodyMutations((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.addedNodes.length === 0) continue;
        for (let j = 0; j < m.addedNodes.length; j++) {
          const n = m.addedNodes[j];
          if (n.nodeType !== 1) continue;
          const el = n as Element;
          if (
            el.getAttribute?.('data-testid') === 'worked-for-collapsible' ||
            el.querySelector?.('[data-testid="worked-for-collapsible"]')
          ) {
            scheduleUpdate();
            return;
          }
        }
      }
    });
  }

  registerCleanup('activity-summary', uninstallActivitySummary);
}

export function uninstallActivitySummary(): void {
  unregisterCleanup('activity-summary');
  cancelScheduledUpdate();
  if (agGlobal.__ag_activity_summary_observer) {
    try {
      agGlobal.__ag_activity_summary_observer.disconnect();
    } catch {}
    agGlobal.__ag_activity_summary_observer = null;
  }
  if (typeof document !== 'undefined') {
    document.querySelectorAll('.ag-activity-summary-badge').forEach((el) => el.remove());
  }
}
