/**
 * Aura · Antigravity Composer Native `@cc` Claude Code Session Mention Integration
 * 1) Injects a native-styled "Claude Code" option into Antigravity's `@` Browse menu.
 * 2) When `@cc` or `@cc:` is active, embeds Claude Code sessions directly inside Antigravity's
 *    open mention popup container (suppressing colliding native file results without mutating React nodes),
 *    or falls back to an identically styled top-layer popover when the host closes its menu.
 */

import { resolveWidgetLocale } from '../shared/config-schema';
import { escapeHtml } from '../shared/format';
import type { AuraConfig, WidgetLocale } from '../types';
import {
  createRafScheduler,
  positionAnchoredSurface,
  registerCleanup,
  subscribeBodyMutations,
  unregisterCleanup,
  type Disconnectable
} from './dom-hub';
import { agGlobal } from './types';

interface SessionMentionMessages {
  headerTitle: string;
  headerHint: string;
  emptyText: string;
  loadingText: string;
  currentWorkspaceBadge: string;
  turnsLabel: (count: number) => string;
  insertAction: string;
  sendAction: string;
  sendPlaceholder: (title: string) => string;
  sendSubmit: string;
  sendBack: string;
  sendingText: string;
  sentOk: string;
  sendFailed: string;
}

const SESSION_MENTION_I18N: Partial<Record<WidgetLocale, SessionMentionMessages>> = {
  'zh-CN': {
    headerTitle: 'Claude Code 对话',
    headerHint: 'Enter 引用 · Tab 发送 · Esc 关闭',
    emptyText: '未找到匹配的 Claude Code 对话',
    loadingText: '正在读取 Claude Code 会话...',
    currentWorkspaceBadge: '当前工作区',
    turnsLabel: (n) => `${n} 轮`,
    insertAction: '引用',
    sendAction: '直接发送',
    sendPlaceholder: (title) => `发送消息到「${title}」...`,
    sendSubmit: '发送',
    sendBack: '返回列表',
    sendingText: '正在派发给 Claude Code...',
    sentOk: '已收到回复',
    sendFailed: '派发失败'
  },
  'ja-JP': {
    headerTitle: 'Claude Code 会話',
    headerHint: 'Enter で参照 · Tab で送信 · Esc で閉じる',
    emptyText: '一致する Claude Code 会話が見つかりません',
    loadingText: 'Claude Code セッションを読み込み中...',
    currentWorkspaceBadge: '現在のワークスペース',
    turnsLabel: (c) => `${c} ターン`,
    insertAction: '参照',
    sendAction: '直接送信',
    sendPlaceholder: (title) => `「${title}」に送信...`,
    sendSubmit: '送信',
    sendBack: '一覧に戻る',
    sendingText: 'Claude Code に送信中...',
    sentOk: '返信を受信しました',
    sendFailed: '送信に失敗しました'
  },
  'ko-KR': {
    headerTitle: 'Claude Code 대화',
    headerHint: 'Enter 참조 · Tab 전송 · Esc 닫기',
    emptyText: '일치하는 Claude Code 대화가 없습니다',
    loadingText: 'Claude Code 세션 불러오는 중...',
    currentWorkspaceBadge: '현재 워크스페이스',
    turnsLabel: (c) => `${c}턴`,
    insertAction: '참조',
    sendAction: '직접 전송',
    sendPlaceholder: (title) => `'${title}'에 메시지 보내기...`,
    sendSubmit: '전송',
    sendBack: '목록으로',
    sendingText: 'Claude Code로 전송 중...',
    sentOk: '응답 수신됨',
    sendFailed: '전송 실패'
  }
};

export interface BridgeMentionItem {
  sessionId: string;
  title: string;
  projectName: string;
  projectPath: string;
  updatedAt: string;
  updatedTs: number;
  turns: number;
  snippet?: string;
}

export interface MentionTriggerMatch {
  triggerText: string;
  query: string;
  startOffset: number;
  endOffset: number;
}

export const DEFAULT_SESSION_MENTION_MESSAGES: SessionMentionMessages = {
  headerTitle: 'Claude Code Sessions',
  headerHint: 'Enter attach · Tab send · Esc close',
  emptyText: 'No matching Claude Code conversations',
  loadingText: 'Loading Claude Code sessions...',
  currentWorkspaceBadge: 'Workspace',
  turnsLabel: (n) => (n === 1 ? '1 turn' : `${n} turns`),
  insertAction: 'Attach',
  sendAction: 'Send',
  sendPlaceholder: (title) => `Message "${title}"...`,
  sendSubmit: 'Send',
  sendBack: 'Back',
  sendingText: 'Dispatching to Claude Code...',
  sentOk: 'Reply received',
  sendFailed: 'Dispatch failed'
};

const POPOVER_ID = 'ag-cc-mention-popover';
const EMBEDDED_CLASS = 'ag-cc-embedded-panel';
const HOST_HIDDEN_CLASS = 'ag-cc-host-hidden';
const HOST_ACTIVE_SCROLL_ATTR = 'data-ag-cc-active-scroll';
const BROWSE_ITEM_ATTR = 'data-ag-cc-browse';
const BROWSE_MENU_ACTIVE_ATTR = 'data-ag-cc-browse-active';
const FOOTER_HINT_ATTR = 'data-ag-cc-footer-hint';
const MSG_PILL_ATTR = 'data-ag-cc-msg-pill';
const COMPOSER_BOX_SELECTOR = '#antigravity\\.agentSidePanelInputBox';
const COMPOSER_EDITOR_SELECTOR = `${COMPOSER_BOX_SELECTOR} [contenteditable="true"]`;
const TRIGGER_RE = /(?:^|[\s\u00A0])(@cc)(?:[:\s\u00A0]([^\n]*))?$/i;
const AT_ONLY_RE = /(?:^|[\s\u00A0])(@[^\s\n]*)$/i;

const CHAT_ICON_SVG =
  '<svg class="ag-cc-item-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 3.5A1.5 1.5 0 0 1 4.5 2h7A1.5 1.5 0 0 1 13 3.5v6A1.5 1.5 0 0 1 11.5 11H6.6L3.5 13.7V11A1.5 1.5 0 0 1 3 9.5v-6Z" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/></svg>';

function sanitizeMentionLabel(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'session';
  return cleaned.length > 48 ? `${cleaned.slice(0, 45).trimEnd()}...` : cleaned;
}

/**
 * Matches `@cc` (and optional trailing search keywords on the same line) ending at the caret.
 */
export function extractMentionTrigger(textBeforeCaret: string): MentionTriggerMatch | null {
  if (!textBeforeCaret) return null;
  const lineStart = textBeforeCaret.lastIndexOf('\n') + 1;
  const currentLine = textBeforeCaret.slice(lineStart);
  const match = TRIGGER_RE.exec(currentLine);
  if (!match) return null;

  const fullMatch = match[0];
  const atIndexInMatch = fullMatch.toLowerCase().indexOf('@cc');
  if (atIndexInMatch < 0) return null;

  const startOffset = lineStart + match.index + atIndexInMatch;
  return {
    triggerText: textBeforeCaret.slice(startOffset),
    query: (match[2] ?? '').trim(),
    startOffset,
    endOffset: textBeforeCaret.length
  };
}

/**
 * Builds a compact, readable composer mention token consumed by `skills/cc/SKILL.md`.
 */
export function buildMentionReferenceTag(item: BridgeMentionItem): string {
  const label = sanitizeMentionLabel(item.title || item.sessionId.slice(0, 8));
  const shortId = item.sessionId.slice(0, 8);
  return `@cc[${label}](${shortId}) `;
}

const CC_PILL_RE = /^@cc\[([^\]]+)\]\(([^)]+)\)$/;
const CC_PILL_INLINE_RE = /@cc\[([^\]]+)\]\(([^)]+)\)/g;

export type MentionTextSegment =
  | { type: 'text'; text: string }
  | { type: 'mention'; label: string; shortId: string; raw: string };

/**
 * Extracts display label and short ID from a rendered `@cc[Title](id)` mention token.
 */
export function parseMentionReferenceLabel(rawText: string): { label: string; shortId: string } | null {
  const match = CC_PILL_RE.exec(rawText.trim());
  if (!match) return null;
  const label = match[1]?.trim() || match[2]?.trim() || 'Claude Code';
  const shortId = match[2]?.trim() || '';
  return { label, shortId };
}

/**
 * Splits a message text string into plain text runs and `@cc[Title](id)` pill segments.
 */
export function splitMentionTextSegments(rawText: string): MentionTextSegment[] {
  if (!rawText || !rawText.includes('@cc[')) {
    return rawText ? [{ type: 'text', text: rawText }] : [];
  }
  const segments: MentionTextSegment[] = [];
  CC_PILL_INLINE_RE.lastIndex = 0;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CC_PILL_INLINE_RE.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ type: 'text', text: rawText.slice(lastIndex, match.index) });
    }
    const label = match[1]?.trim() || match[2]?.trim() || 'Claude Code';
    const shortId = match[2]?.trim() || '';
    segments.push({ type: 'mention', label, shortId, raw: match[0] });
    lastIndex = match.index + match[0].length;
  }
  if (segments.length === 0) {
    return [{ type: 'text', text: rawText }];
  }
  if (lastIndex < rawText.length) {
    segments.push({ type: 'text', text: rawText.slice(lastIndex) });
  }
  return segments;
}

function matchesWorkspaceHint(
  item: { projectPath: string; projectName: string },
  cleanHint: string
): boolean {
  if (!cleanHint) return false;
  const pName = item.projectName.toLowerCase();
  const pPath = item.projectPath.toLowerCase();
  return Boolean(
    (pName && (pName === cleanHint || pName.includes(cleanHint) || cleanHint.includes(pName))) ||
      (pPath && (pPath.endsWith(`/${cleanHint}`) || pPath.includes(`/${cleanHint}/`) || pPath.includes(cleanHint)))
  );
}

export function sortSessionsByWorkspace<
  T extends { projectPath: string; projectName: string; updatedTs: number }
>(items: T[], activeWorkspaceHint: string): T[] {
  const hint = activeWorkspaceHint.trim().toLowerCase();
  if (!hint) return [...items].sort((a, b) => b.updatedTs - a.updatedTs);

  return [...items].sort((a, b) => {
    const aMatch = matchesWorkspaceHint(a, hint) ? 1 : 0;
    const bMatch = matchesWorkspaceHint(b, hint) ? 1 : 0;
    if (aMatch !== bMatch) return bMatch - aMatch;
    return b.updatedTs - a.updatedTs;
  });
}

export function formatMentionRelativeTime(updatedTs: number, updatedAt: string): string {
  if (!updatedTs && !updatedAt) return '';
  const ts = updatedTs || Date.parse(updatedAt);
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

interface PendingBridgeRequest {
  resolve: (data: any) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const pendingBridgeRequests = new Map<string, PendingBridgeRequest>();
let bridgeReqCounter = 0;

function installBridgeResponseDispatcher(): void {
  agGlobal.__ag_bridge_response = (payload) => {
    const reqId = typeof payload?.reqId === 'string' ? payload.reqId : '';
    const entry = reqId ? pendingBridgeRequests.get(reqId) : undefined;
    if (!entry) return;
    pendingBridgeRequests.delete(reqId);
    clearTimeout(entry.timer);
    if (payload?.ok) {
      entry.resolve(payload.data);
    } else {
      entry.reject(new Error(payload?.error || 'Bridge request failed'));
    }
  };
}

async function callBridgeViaHttp<T = any>(payload: Record<string, unknown>): Promise<T> {
  const action = String(payload.action || '');
  if (action === 'sessions') {
    const q = typeof payload.query === 'string' && payload.query.trim() ? payload.query.trim() : '';
    const url = q
      ? `http://127.0.0.1:51980/api/bridge/search?harness=claude-code&query=${encodeURIComponent(q)}&limit=${encodeURIComponent(String(payload.limit ?? 20))}`
      : `http://127.0.0.1:51980/api/bridge/sessions?harness=claude-code&limit=${encodeURIComponent(String(payload.limit ?? 20))}`;
    const res = await fetch(url);
    const json = (await res.json()) as { ok?: boolean; data?: any; error?: string };
    if (!res.ok || !json.ok) {
      throw new Error(json.error || `HTTP ${res.status}`);
    }
    if (q && Array.isArray(json.data?.matches)) {
      return {
        sessions: json.data.matches.map((m: any) => ({
          ...m.session,
          snippet: m.hitTurns?.[0]?.snippet || ''
        }))
      } as T;
    }
    return { sessions: json.data?.sessions ?? [] } as T;
  }

  if (action === 'send') {
    const res = await fetch('http://127.0.0.1:51980/api/bridge/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = (await res.json()) as { ok?: boolean; data?: any; error?: string };
    if (!json.ok && !json.data) throw new Error(json.error || `HTTP ${res.status}`);
    return json.data as T;
  }

  throw new Error(`Unsupported bridge action: ${action}`);
}

async function callBridge<T = any>(
  payload: Record<string, unknown>,
  cdpTimeoutMs = 2000
): Promise<T> {
  installBridgeResponseDispatcher();
  if (typeof agGlobal.__ag_bridge_action === 'function') {
    const reqId = `cc_${Date.now()}_${++bridgeReqCounter}`;
    try {
      return await new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingBridgeRequests.delete(reqId);
          reject(new Error('CDP bridge timeout'));
        }, cdpTimeoutMs);
        pendingBridgeRequests.set(reqId, { resolve, reject, timer });
        try {
          agGlobal.__ag_bridge_action!(JSON.stringify({ reqId, ...payload }));
        } catch (err) {
          clearTimeout(timer);
          pendingBridgeRequests.delete(reqId);
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    } catch {
      // Fall back cleanly to :51980 web server when running IDE main.mjs predates __ag_bridge_action
    }
  }

  return await callBridgeViaHttp<T>(payload);
}

interface ActiveCaretTarget {
  editor: HTMLElement;
  textNode: Text;
  startOffset: number;
  endOffset: number;
  query: string;
}

function resolveTextBeforeCaret(): {
  editor: HTMLElement;
  textNode: Text;
  textBefore: string;
  caretOffset: number;
} | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return null;

  const range = sel.getRangeAt(0);
  const startNode = range.startContainer;
  const editor = (
    startNode.nodeType === Node.ELEMENT_NODE
      ? (startNode as Element)
      : startNode.parentElement
  )?.closest?.(COMPOSER_EDITOR_SELECTOR) as HTMLElement | null;
  if (!editor) return null;

  if (startNode.nodeType === Node.TEXT_NODE) {
    const textNode = startNode as Text;
    return {
      editor,
      textNode,
      textBefore: (textNode.textContent || '').slice(0, range.startOffset),
      caretOffset: range.startOffset
    };
  }

  if (startNode.nodeType === Node.ELEMENT_NODE && range.startOffset > 0) {
    const prevChild = startNode.childNodes[range.startOffset - 1];
    if (prevChild && prevChild.nodeType === Node.TEXT_NODE) {
      const textNode = prevChild as Text;
      const textBefore = textNode.textContent || '';
      return {
        editor,
        textNode,
        textBefore,
        caretOffset: textBefore.length
      };
    }
  }

  return null;
}

function getCaretMentionTarget(): ActiveCaretTarget | null {
  const info = resolveTextBeforeCaret();
  if (!info) return null;
  const match = extractMentionTrigger(info.textBefore);
  if (!match) return null;
  return {
    editor: info.editor,
    textNode: info.textNode,
    startOffset: match.startOffset,
    endOffset: match.endOffset,
    query: match.query
  };
}

function getAtPrefixTarget(): ActiveCaretTarget | null {
  const info = resolveTextBeforeCaret();
  if (!info) return null;
  const lineStart = info.textBefore.lastIndexOf('\n') + 1;
  const currentLine = info.textBefore.slice(lineStart);
  const match = AT_ONLY_RE.exec(currentLine);
  if (!match) return null;
  const atIdx = match[0].indexOf('@');
  if (atIdx < 0) return null;
  return {
    editor: info.editor,
    textNode: info.textNode,
    startOffset: lineStart + match.index + atIdx,
    endOffset: info.textBefore.length,
    query: match[1]
  };
}

function detectWorkspaceHint(): string {
  const box = document.querySelector(COMPOSER_BOX_SELECTOR);
  if (!box) return '';
  const trigger = box.querySelector(
    '[data-testid="project-selector-trigger"], [aria-label*="Select project" i]'
  ) as HTMLElement | null;
  const text = trigger?.innerText?.trim() || trigger?.textContent?.trim() || '';
  if (!text || /^select project$/i.test(text) || /^选择项目$/i.test(text)) return '';
  return text;
}

function findTriggerTargetInEditor(editor: HTMLElement, re: RegExp): ActiveCaretTarget | null {
  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    const text = textNode.textContent || '';
    const lineStart = text.lastIndexOf('\n') + 1;
    const line = text.slice(lineStart);
    const match = re.exec(line);
    if (match) {
      const atIdx = match[0].indexOf('@');
      if (atIdx >= 0) {
        return {
          editor,
          textNode,
          startOffset: lineStart + match.index + atIdx,
          endOffset: text.length,
          query: (match[2] ?? match[1] ?? '').trim()
        };
      }
    }
    node = walker.nextNode();
  }
  return null;
}

function replaceTextInComposer(target: ActiveCaretTarget, replacement: string): boolean {
  let { editor, textNode, startOffset, endOffset } = target;
  if (!editor.isConnected) {
    const liveEditor = document.querySelector(COMPOSER_EDITOR_SELECTOR) as HTMLElement | null;
    if (!liveEditor) return false;
    editor = liveEditor;
  }

  if (!textNode.isConnected) {
    const reScan =
      findTriggerTargetInEditor(editor, TRIGGER_RE) ||
      findTriggerTargetInEditor(editor, AT_ONLY_RE);
    if (!reScan) return false;
    textNode = reScan.textNode;
    startOffset = reScan.startOffset;
    endOffset = reScan.endOffset;
  }

  const sel = window.getSelection();
  if (!sel) return false;

  const beforeText = textNode.textContent || '';
  editor.focus();
  const range = document.createRange();
  const maxLen = textNode.length;
  range.setStart(textNode, Math.min(startOffset, maxLen));
  range.setEnd(textNode, Math.min(endOffset, maxLen));
  sel.removeAllRanges();
  sel.addRange(range);

  let applied = false;
  try {
    applied = document.execCommand('insertText', false, replacement);
  } catch {
    applied = false;
  }

  // Verify editor actually applied the replacement (some editors ignore execCommand on stale selection)
  const changed = !textNode.isConnected || textNode.textContent !== beforeText;
  if (!applied || !changed) {
    const freshRange = document.createRange();
    if (textNode.isConnected) {
      const curLen = textNode.length;
      freshRange.setStart(textNode, Math.min(startOffset, curLen));
      freshRange.setEnd(textNode, Math.min(endOffset, curLen));
    } else {
      freshRange.selectNodeContents(editor);
      freshRange.collapse(false);
    }
    sel.removeAllRanges();
    sel.addRange(freshRange);
    editor.dispatchEvent(
      new InputEvent('beforeinput', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: replacement
      })
    );
    freshRange.deleteContents();
    const inserted = document.createTextNode(replacement);
    freshRange.insertNode(inserted);
    const caretAfter = document.createRange();
    caretAfter.setStart(inserted, inserted.length);
    caretAfter.collapse(true);
    sel.removeAllRanges();
    sel.addRange(caretAfter);
    editor.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        cancelable: false,
        inputType: 'insertText',
        data: replacement
      })
    );
  }
  return true;
}

const PILL_HOST_ATTR = 'data-ag-cc-pill';
const PILL_LABEL_ATTR = 'data-ag-cc-label';
const PILL_ID_ATTR = 'data-ag-cc-id';

function stampDecoratedMentionPills(): void {
  const editors = document.querySelectorAll<HTMLElement>(COMPOSER_EDITOR_SELECTOR);
  editors.forEach((editor) => {
    editor.querySelectorAll<HTMLElement>('[data-lexical-text="true"], [data-lexical-decorator="true"]').forEach((nodeEl) => {
      const parsed = parseMentionReferenceLabel(nodeEl.textContent || '');
      if (!parsed) {
        if (nodeEl.hasAttribute(PILL_HOST_ATTR)) {
          nodeEl.removeAttribute(PILL_HOST_ATTR);
          nodeEl.removeAttribute(PILL_LABEL_ATTR);
          nodeEl.removeAttribute(PILL_ID_ATTR);
          nodeEl.removeAttribute('title');
        }
        return;
      }
      if (
        nodeEl.getAttribute(PILL_HOST_ATTR) !== '1' ||
        nodeEl.getAttribute(PILL_LABEL_ATTR) !== parsed.label ||
        nodeEl.getAttribute(PILL_ID_ATTR) !== parsed.shortId
      ) {
        nodeEl.setAttribute(PILL_HOST_ATTR, '1');
        nodeEl.setAttribute(PILL_LABEL_ATTR, parsed.label);
        nodeEl.setAttribute(PILL_ID_ATTR, parsed.shortId);
        nodeEl.setAttribute('title', `Claude Code · ${parsed.shortId}`);
      }
    });
  });
}

function resolveLexicalNodeKey(domNode: Node | null, editorKey: string | undefined): string | null {
  if (!editorKey) return null;
  const propName = `__lexicalKey_${editorKey}`;
  let cur: any = domNode;
  for (let i = 0; cur && i < 4; i++) {
    const val = cur[propName];
    if (typeof val === 'string' && val.length > 0) return val;
    cur = cur.parentNode;
  }
  return null;
}

/**
 * Inserts an atomic Lexical `TextNode` (`mode: 'token'`) replacing `@cc...`
 * so submit sends `@cc[Title](shortId)` verbatim (never rewritten to `@[scope-item]`)
 * while CSS renders it visually as an inline pill card.
 */
function insertLexicalMentionPill(target: ActiveCaretTarget, item: BridgeMentionItem): boolean {
  let editor = target.editor;
  if (!editor.isConnected) {
    const liveEditor = document.querySelector(COMPOSER_EDITOR_SELECTOR) as HTMLElement | null;
    if (!liveEditor) return false;
    editor = liveEditor;
  }

  const lex = (editor as unknown as { __lexicalEditor?: any }).__lexicalEditor;
  if (!lex || typeof lex.update !== 'function') return false;

  const TextCtor = lex._nodes?.get?.('text')?.klass;
  if (!TextCtor?.importJSON) return false;

  let { textNode, startOffset, endOffset } = target;
  if (!textNode.isConnected) {
    const reScan = findTriggerTargetInEditor(editor, TRIGGER_RE);
    if (!reScan) return false;
    textNode = reScan.textNode;
    startOffset = reScan.startOffset;
    endOffset = reScan.endOffset;
  }

  const fullText = textNode.textContent || '';
  const domKey = resolveLexicalNodeKey(textNode, lex._key);
  const label = sanitizeMentionLabel(item.title || item.sessionId.slice(0, 8));
  const shortId = item.sessionId.slice(0, 8);
  const mentionText = `@cc[${label}](${shortId})`;
  const before = fullText.slice(0, Math.min(startOffset, fullText.length));
  const after = fullText.slice(Math.min(endOffset, fullText.length));
  const expectedSlice = fullText.slice(startOffset, endOffset);

  let inserted = false;
  try {
    editor.focus();
    lex.update(() => {
      const pending = lex._pendingEditorState || lex.getEditorState();
      const nodeMap: Map<string, any> | undefined = pending?._nodeMap;
      if (!nodeMap) return;

      let lexTextNode: any = domKey ? nodeMap.get(domKey) : null;
      if (!lexTextNode || typeof lexTextNode.getType !== 'function' || lexTextNode.getType() !== 'text') {
        lexTextNode = null;
        for (const [, candidate] of nodeMap) {
          if (
            typeof candidate?.getType === 'function' &&
            candidate.getType() === 'text' &&
            typeof candidate.getTextContent === 'function'
          ) {
            const cText: string = candidate.getTextContent();
            if (cText === fullText || (expectedSlice && cText.includes(expectedSlice))) {
              lexTextNode = candidate;
              break;
            }
          }
        }
      }
      if (!lexTextNode) return;

      const writable = typeof lexTextNode.getWritable === 'function' ? lexTextNode.getWritable() : lexTextNode;
      const mentionNode = TextCtor.importJSON({
        detail: 0,
        format: 0,
        mode: 'token',
        style: '',
        text: mentionText,
        type: 'text',
        version: 1
      });
      if (typeof mentionNode.setMode === 'function') {
        mentionNode.setMode('token');
      }
      const spaceNode = TextCtor.importJSON({
        detail: 0,
        format: 0,
        mode: 'normal',
        style: '',
        text: ' ',
        type: 'text',
        version: 1
      });

      if (before.length > 0) {
        writable.setTextContent(before);
        writable.insertAfter(mentionNode);
        mentionNode.insertAfter(spaceNode);
        if (after.length > 0) {
          const afterNode = TextCtor.importJSON({
            detail: 0,
            format: 0,
            mode: 'normal',
            style: '',
            text: after,
            type: 'text',
            version: 1
          });
          spaceNode.insertAfter(afterNode);
        }
      } else {
        writable.insertBefore(mentionNode);
        mentionNode.insertAfter(spaceNode);
        if (after.length > 0) {
          writable.setTextContent(after);
        } else {
          writable.remove();
        }
      }

      if (typeof spaceNode.select === 'function') {
        spaceNode.select(1, 1);
      }
      inserted = true;
    });
  } catch {
    inserted = false;
  }

  if (inserted) {
    requestAnimationFrame(() => stampDecoratedMentionPills());
    setTimeout(() => stampDecoratedMentionPills(), 40);
  }
  return inserted;
}

interface NativeMentionHost {
  popupRoot: HTMLElement;
  scrollHost: HTMLElement;
  footerEl: HTMLElement | null;
}

function findNativeMentionHost(): NativeMentionHost | null {
  let popupRoot: HTMLElement | null = null;

  const explicitMenus = document.querySelectorAll<HTMLElement>('[data-mention-menu]');
  for (const el of explicitMenus) {
    if (el.id === POPOVER_ID || el.closest?.(`#${POPOVER_ID}`)) continue;
    if (el.offsetWidth >= 150 && el.offsetHeight >= 20) {
      popupRoot = el;
      break;
    }
  }

  if (!popupRoot) {
    const box = document.querySelector(COMPOSER_BOX_SELECTOR) as HTMLElement | null;
    const scopeRoot = box?.parentElement ?? box;
    if (scopeRoot) {
      const semanticHost = scopeRoot.querySelector<HTMLElement>(
        `[role="listbox"]:not(#${POPOVER_ID} *), [data-testid="menu-category-row"]`
      );
      const container = semanticHost?.closest<HTMLElement>('[role="dialog"], [role="listbox"], [data-radix-popper-content-wrapper]') ?? semanticHost?.parentElement ?? null;
      if (container && container.id !== POPOVER_ID && !container.closest?.(`#${POPOVER_ID}`) && !container.querySelector('[contenteditable="true"]')) {
        popupRoot = container;
      }
    }
  }

  if (!popupRoot) return null;

  let layoutRoot: HTMLElement = popupRoot;
  for (let depth = 0; depth < 2; depth++) {
    const style = window.getComputedStyle(layoutRoot);
    if (style.overflowY === 'auto' || style.overflowY === 'scroll') break;
    if (layoutRoot.children.length !== 1 || !(layoutRoot.firstElementChild instanceof HTMLElement)) {
      break;
    }
    const onlyChild = layoutRoot.firstElementChild;
    if (onlyChild.matches('[role="option"], [data-testid="menu-category-row"]')) break;
    if (onlyChild.offsetHeight < popupRoot.offsetHeight - 20) {
      break;
    }
    layoutRoot = onlyChild;
  }

  let footerEl: HTMLElement | null = null;
  for (const child of Array.from(layoutRoot.children) as HTMLElement[]) {
    if (child.getAttribute('role') === 'option') continue;
    const t = (child.textContent || '').trim();
    if (t.length > 0 && t.length <= 64 && /\besc\b/i.test(t) && !child.querySelector('[role="option"]')) {
      footerEl = child;
      break;
    }
  }
  if (!footerEl) {
    for (const el of popupRoot.querySelectorAll<HTMLElement>('div')) {
      if (el === popupRoot || el === layoutRoot) continue;
      if (el.getAttribute('role') === 'option' || el.closest('[role="option"]')) continue;
      const t = (el.textContent || '').trim();
      if (t.length > 0 && t.length <= 64 && /\besc\b/i.test(t) && el.children.length >= 1) {
        footerEl = el;
      }
    }
  }

  let scrollHost: HTMLElement = layoutRoot;
  const layoutStyle = window.getComputedStyle(layoutRoot);
  if (layoutStyle.overflowY !== 'auto' && layoutStyle.overflowY !== 'scroll') {
    for (const child of Array.from(layoutRoot.children) as HTMLElement[]) {
      if (child === footerEl) continue;
      const style = window.getComputedStyle(child);
      if (
        style.overflowY === 'auto' ||
        style.overflowY === 'scroll' ||
        child.querySelector('[role="option"], [data-testid="menu-category-row"]')
      ) {
        scrollHost = child;
        break;
      }
    }
  }

  return { popupRoot, scrollHost, footerEl };
}

function findConversationBrowseRow(host: NativeMentionHost): HTMLElement | null {
  const rows = host.scrollHost.querySelectorAll<HTMLElement>(
    '[data-testid="menu-category-row"], [role="option"], button, [role="menuitem"], div'
  );
  let bestRow: HTMLElement | null = null;
  for (const row of rows) {
    if (row.hasAttribute(BROWSE_ITEM_ATTR) || row.closest?.(`[${BROWSE_ITEM_ATTR}]`)) continue;
    if (host.footerEl && host.footerEl.contains(row)) continue;
    const text = (row.textContent || '').trim();
    if (text.length > 90) continue;
    const labelText = row.querySelector('[data-testid="menu-option-label"]')?.textContent?.trim() || '';
    const descText =
      row.querySelector('[data-testid="menu-option-description"]')?.textContent?.trim() || '';
    const combined = `${labelText} ${descText} ${text}`;
    if (
      (/Conversation/i.test(labelText) ||
        /(?:^|\b)Conversation/i.test(combined) ||
        text.includes('对话') ||
        text.includes('会話') ||
        text.includes('대화')) &&
      (/Search conversations/i.test(combined) || /搜索对话|検索|검색/.test(combined) || Boolean(row.querySelector('svg')))
    ) {
      const rect = row.getBoundingClientRect();
      if (rect.height >= 20 && rect.height <= 56 && rect.width >= 160) {
        if (!bestRow || bestRow.contains(row)) {
          bestRow = row;
        }
      }
    }
  }
  return bestRow;
}

/**
 * Installs the native `@cc` composer picker once per document.
 */
export function initSessionMention(
  enabled: boolean,
  language: AuraConfig['language'] = 'default'
): () => void {
  if (typeof agGlobal.__ag_session_mention_cleanup === 'function') {
    agGlobal.__ag_session_mention_cleanup();
    agGlobal.__ag_session_mention_cleanup = null;
  }

  if (!enabled || typeof document === 'undefined') {
    return () => {};
  }

  const msgs: SessionMentionMessages =
    SESSION_MENTION_I18N[resolveWidgetLocale(language)] ?? DEFAULT_SESSION_MENTION_MESSAGES;

  let isOpen = false;
  let isLoading = false;
  let loadError = '';
  let activeIndex = 0;
  let items: BridgeMentionItem[] = [];
  let lastQuery = '__UNSET__';
  let activeCaret: ActiveCaretTarget | null = null;
  let workspaceHint = '';
  let fetchDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let fetchSeq = 0;
  let activeHost: NativeMentionHost | null = null;
  let lastRenderKey = '';
  let browseFocusOrigin: 'prev' | 'next' | null = null;

  let mode: 'list' | 'compose' = 'list';
  let composeItem: BridgeMentionItem | null = null;
  let composeStatus: 'idle' | 'sending' | 'done' | 'error' = 'idle';
  let composeReply = '';
  let composeError = '';
  let composeSessionId = '';

  const suppressNextWindowClick = (): void => {
    const swallow = (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      ev.stopImmediatePropagation();
      window.removeEventListener('click', swallow, true);
    };
    window.addEventListener('click', swallow, true);
    setTimeout(() => window.removeEventListener('click', swallow, true), 350);
  };

  const getFallbackPopover = (): HTMLElement | null => document.getElementById(POPOVER_ID);

  const ensureFallbackPopover = (): HTMLElement | null => {
    if (!document.body) return null;
    let el = getFallbackPopover();
    if (!el) {
      el = document.createElement('div');
      el.id = POPOVER_ID;
      el.className = 'ag-cc-popover';
      el.setAttribute('popover', 'manual');
      el.setAttribute('role', 'dialog');
      el.setAttribute('aria-label', msgs.headerTitle);
      document.body.appendChild(el);
    } else if (el.parentElement !== document.body) {
      document.body.appendChild(el);
    }
    return el;
  };

  const positionFallbackPopover = (pop: HTMLElement): void => {
    const card =
      (document.querySelector(`${COMPOSER_BOX_SELECTOR} .surface-composer-card`) as HTMLElement | null) ||
      (document.querySelector(COMPOSER_BOX_SELECTOR) as HTMLElement | null);
    if (!card) return;

    const pos = positionAnchoredSurface(pop, card, {
      align: 'match-width',
      preferredPlacement: 'top',
      gap: 8,
      margin: 8,
      minWidth: 320,
      useBottomAnchor: true,
      maxHeightBounds: { min: 180, max: 360 },
      flipThreshold: 200
    });
    if (pos) {
      pop.setAttribute('data-placement', pos.placement);
    }
  };

  const hideFallbackPopover = (): void => {
    const pop = getFallbackPopover();
    if (!pop) return;
    const anyPop = pop as HTMLElement & { hidePopover?: () => void };
    if (typeof anyPop.hidePopover === 'function') {
      try {
        if (pop.matches(':popover-open')) anyPop.hidePopover();
      } catch {}
    }
    pop.removeAttribute('data-visible');
  };

  const restoreNativeHost = (): void => {
    document.querySelectorAll<HTMLElement>(`[${HOST_ACTIVE_SCROLL_ATTR}]`).forEach((el) => {
      el.removeAttribute(HOST_ACTIVE_SCROLL_ATTR);
    });
    document.querySelectorAll<HTMLElement>(`.${HOST_HIDDEN_CLASS}`).forEach((el) => {
      el.classList.remove(HOST_HIDDEN_CLASS);
    });
    document.querySelectorAll<HTMLElement>(`.${EMBEDDED_CLASS}`).forEach((el) => {
      el.remove();
    });
    document.querySelectorAll<HTMLElement>(`[${FOOTER_HINT_ATTR}]`).forEach((el) => {
      el.remove();
    });
    activeHost = null;
  };

  const clearBrowseFocusVisuals = (): void => {
    browseFocusOrigin = null;
    document.querySelectorAll<HTMLElement>(`[${BROWSE_MENU_ACTIVE_ATTR}]`).forEach((el) => {
      el.removeAttribute(BROWSE_MENU_ACTIVE_ATTR);
    });
    document.querySelectorAll<HTMLElement>(`[${BROWSE_ITEM_ATTR}]`).forEach((el) => {
      el.setAttribute('aria-selected', 'false');
      const surface =
        (el.matches('[data-testid="menu-category-row"]')
          ? el
          : (el.querySelector('[data-testid="menu-category-row"]') as HTMLElement | null)) || el;
      surface.classList.remove('bg-secondary');
    });
  };

  const applyBrowseFocus = (browseEl: HTMLElement, origin: 'prev' | 'next'): void => {
    browseFocusOrigin = origin;
    browseEl.closest('[data-mention-menu]')?.setAttribute(BROWSE_MENU_ACTIVE_ATTR, '1');
    browseEl.setAttribute('aria-selected', 'true');
    const surface =
      (browseEl.matches('[data-testid="menu-category-row"]')
        ? browseEl
        : (browseEl.querySelector('[data-testid="menu-category-row"]') as HTMLElement | null)) ||
      browseEl;
    surface.classList.add('bg-secondary');
    browseEl.scrollIntoView?.({ block: 'nearest' });
  };

  const activateBrowseItem = (): void => {
    clearBrowseFocusVisuals();
    const target = getAtPrefixTarget();
    if (target) {
      replaceTextInComposer(target, '@cc:');
      setTimeout(() => syncFromCaret(), 0);
    }
  };

  const removeBrowseEntry = (): void => {
    clearBrowseFocusVisuals();
    document.querySelectorAll<HTMLElement>(`[${BROWSE_ITEM_ATTR}]`).forEach((el) => {
      el.remove();
    });
  };

  const ensureBrowseEntry = (): void => {
    if (isOpen) {
      removeBrowseEntry();
      return;
    }
    const atTarget = getAtPrefixTarget();
    if (!atTarget) {
      removeBrowseEntry();
      return;
    }
    const kw = atTarget.query.slice(1).trim().toLowerCase();
    if (kw.length > 0 && !'claude code'.includes(kw)) {
      removeBrowseEntry();
      return;
    }
    const host = findNativeMentionHost();
    if (!host) return;

    const convRow = findConversationBrowseRow(host);
    const convOption = (convRow?.closest?.('[role="option"]') as HTMLElement | null) || convRow;
    if (!convRow || !convOption || !convOption.parentElement) {
      removeBrowseEntry();
      return;
    }
    if (host.scrollHost.querySelector(`[${BROWSE_ITEM_ATTR}]`)) return;

    // Clone only the single category row (avoid duplicating a section header like `Browse`)
    const hasHeader = Boolean(convOption.querySelector('[data-testid="menu-section-header"]'));
    let clone: HTMLElement;
    if (hasHeader && convOption !== convRow) {
      const optWrapper = document.createElement('div');
      optWrapper.setAttribute('role', 'option');
      optWrapper.setAttribute('aria-selected', 'false');
      optWrapper.appendChild(convRow.cloneNode(true));
      clone = optWrapper;
    } else {
      clone = convOption.cloneNode(true) as HTMLElement;
      clone.removeAttribute('id');
      clone.setAttribute('aria-selected', 'false');
    }

    clone.setAttribute(BROWSE_ITEM_ATTR, '1');
    const rowSurface =
      (clone.matches('[data-testid="menu-category-row"]')
        ? clone
        : (clone.querySelector('[data-testid="menu-category-row"]') as HTMLElement | null)) || clone;
    rowSurface.style.background = '';
    rowSurface.classList.remove('bg-secondary', 'bg-accent', 'is-active');

    const labelNode = clone.querySelector<HTMLElement>('[data-testid="menu-option-label"]');
    const descNode = clone.querySelector<HTMLElement>('[data-testid="menu-option-description"]');
    if (labelNode) {
      const innerSpan = labelNode.querySelector('span');
      if (innerSpan) innerSpan.textContent = 'Claude Code';
      else labelNode.textContent = 'Claude Code';
    }
    if (descNode) {
      const innerSpan = descNode.querySelector('span');
      const descText = 'Search Claude Code conversations with @cc:';
      if (innerSpan) innerSpan.textContent = descText;
      else descNode.textContent = descText;
    }
    if (!labelNode || !descNode) {
      const walker = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
      const textNodes: Text[] = [];
      let current = walker.nextNode();
      while (current) {
        if ((current.textContent || '').trim()) {
          textNodes.push(current as Text);
        }
        current = walker.nextNode();
      }
      if (!labelNode && textNodes[0]) textNodes[0].textContent = 'Claude Code';
      if (!descNode && textNodes[1]) {
        textNodes[1].textContent = 'Search Claude Code conversations with @cc:';
      }
    }

    const firstSvg = clone.querySelector('svg');
    if (firstSvg) {
      const cls = firstSvg.getAttribute('class') || '';
      const wrapper = document.createElement('span');
      wrapper.innerHTML = CHAT_ICON_SVG;
      const newSvg = wrapper.firstElementChild as SVGElement | null;
      if (newSvg) {
        newSvg.setAttribute('width', '12');
        newSvg.setAttribute('height', '12');
        if (cls) newSvg.setAttribute('class', `${cls} ag-cc-browse-icon`);
        firstSvg.replaceWith(newSvg);
      }
    }

    clone.addEventListener('mouseenter', () => {
      rowSurface.classList.add('bg-secondary');
    });
    clone.addEventListener('mouseleave', () => {
      if (browseFocusOrigin === null) {
        rowSurface.classList.remove('bg-secondary');
      }
    });
    clone.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      suppressNextWindowClick();
      activateBrowseItem();
    });
    clone.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });

    // Append Claude Code at the very bottom after all native options so native indices stay untouched
    const nativeOptions = Array.from(
      host.scrollHost.querySelectorAll<HTMLElement>(`[role="option"]:not([${BROWSE_ITEM_ATTR}])`)
    );
    const lastNativeOpt = nativeOptions[nativeOptions.length - 1] || convOption;
    lastNativeOpt.after(clone);
  };

  const closePopover = (clearTrigger = false): void => {
    if (fetchDebounceTimer) {
      clearTimeout(fetchDebounceTimer);
      fetchDebounceTimer = null;
    }
    const targetToClear = clearTrigger ? activeCaret : null;
    isOpen = false;
    loadError = '';
    mode = 'list';
    composeItem = null;
    composeStatus = 'idle';
    composeReply = '';
    composeError = '';
    activeCaret = null;
    lastQuery = '__UNSET__';
    lastRenderKey = '';

    hideFallbackPopover();
    restoreNativeHost();

    if (targetToClear) {
      replaceTextInComposer(targetToClear, '');
    }
  };

  const renderComposeHtml = (): string => {
    if (!composeItem) return '';
    const title = escapeHtml(composeItem.title || composeItem.sessionId.slice(0, 8));
    const proj = escapeHtml(composeItem.projectName || composeItem.projectPath || '');
    const statusHtml =
      composeStatus === 'sending'
        ? `<div class="ag-cc-compose-status is-sending"><span class="ag-cc-spinner"></span><span>${escapeHtml(msgs.sendingText)}</span></div>`
        : composeStatus === 'done'
          ? `<div class="ag-cc-compose-result is-ok">
              <div class="ag-cc-compose-result-hd">
                <span>${escapeHtml(msgs.sentOk)}</span>
                <span class="ag-cc-mono">${escapeHtml((composeSessionId || composeItem.sessionId).slice(0, 8))}</span>
              </div>
              <div class="ag-cc-compose-reply">${escapeHtml(composeReply)}</div>
            </div>`
          : composeStatus === 'error'
            ? `<div class="ag-cc-compose-result is-err">
                <div class="ag-cc-compose-result-hd">${escapeHtml(msgs.sendFailed)}</div>
                <div class="ag-cc-compose-reply">${escapeHtml(composeError)}</div>
              </div>`
            : '';

    return `
      <div class="ag-cc-popover-header">
        <div class="ag-cc-header-left">
          ${CHAT_ICON_SVG}
          <span class="ag-cc-title">${title}</span>
          ${proj ? `<span class="ag-cc-badge">${proj}</span>` : ''}
        </div>
        <button type="button" class="ag-cc-text-btn" data-ag-cc-action="back">${escapeHtml(msgs.sendBack)}</button>
      </div>
      <form class="ag-cc-compose-form" id="ag-cc-compose-form">
        <input
          type="text"
          class="ag-cc-compose-input"
          id="ag-cc-compose-input"
          placeholder="${escapeHtml(msgs.sendPlaceholder(composeItem.title || composeItem.sessionId.slice(0, 8)))}"
          autocomplete="off"
          ${composeStatus === 'sending' ? 'disabled' : ''}
        />
        <button
          type="submit"
          class="ag-cc-primary-btn"
          ${composeStatus === 'sending' ? 'disabled' : ''}
        >${escapeHtml(msgs.sendSubmit)}</button>
      </form>
      ${statusHtml}
    `;
  };

  const renderListHtml = (): string => {
    if (isLoading && items.length === 0) {
      return `<div class="ag-cc-empty">${escapeHtml(msgs.loadingText)}</div>`;
    }
    if (loadError) {
      return `<div class="ag-cc-empty is-err">${escapeHtml(loadError)}</div>`;
    }
    if (items.length === 0) {
      return `<div class="ag-cc-empty">${escapeHtml(msgs.emptyText)}</div>`;
    }
    const cleanHint = workspaceHint.trim().toLowerCase();
    return `<ul class="ag-cc-list" role="listbox" aria-label="${escapeHtml(msgs.headerTitle)}">
      ${items
        .map((item, idx) => {
          const selected = idx === activeIndex;
          const matchedWs = matchesWorkspaceHint(item, cleanHint);
          const relTime = formatMentionRelativeTime(item.updatedTs, item.updatedAt);
          const previewText = item.snippet
            ? item.snippet
            : [item.projectName || '', msgs.turnsLabel(item.turns), relTime || '']
                .filter(Boolean)
                .join(' · ');

          return `<li
            class="ag-cc-item${selected ? ' is-active' : ''}"
            role="option"
            id="ag-cc-opt-${idx}"
            aria-selected="${selected ? 'true' : 'false'}"
            data-ag-cc-idx="${idx}"
          >
            ${CHAT_ICON_SVG}
            <div class="ag-cc-item-line">
              <span class="ag-cc-item-title">${escapeHtml(item.title || item.sessionId.slice(0, 8))}</span>
              <span class="ag-cc-item-preview">${escapeHtml(previewText)}</span>
            </div>
            ${matchedWs ? `<span class="ag-cc-ws-tag">${escapeHtml(msgs.currentWorkspaceBadge)}</span>` : ''}
            <div class="ag-cc-item-actions">
              <button
                type="button"
                class="ag-cc-row-btn"
                data-ag-cc-send="${idx}"
                title="${escapeHtml(msgs.sendAction)}"
              >${escapeHtml(msgs.sendAction)}</button>
            </div>
          </li>`;
        })
        .join('')}
    </ul>`;
  };

  const delegatedListContainers = new WeakSet<HTMLElement>();

  const ensureListDelegation = (rootEl: HTMLElement): void => {
    if (delegatedListContainers.has(rootEl)) return;
    delegatedListContainers.add(rootEl);

    rootEl.addEventListener('mousedown', (e) => {
      if (mode !== 'list' || e.button !== 0) return;
      const target = e.target as Element | null;
      const rowEl = target?.closest?.<HTMLElement>('[data-ag-cc-idx]');
      if (!rowEl || !rootEl.contains(rowEl)) return;
      e.preventDefault();
      e.stopPropagation();
      suppressNextWindowClick();
      const idx = Number(rowEl.getAttribute('data-ag-cc-idx'));
      if (!Number.isFinite(idx) || !items[idx]) return;
      if (target?.closest?.('[data-ag-cc-send]')) {
        openComposeFor(items[idx]);
        return;
      }
      selectAndInsert(items[idx]);
    });

    rootEl.addEventListener('click', (e) => {
      if (mode !== 'list') return;
      const rowEl = (e.target as Element | null)?.closest?.<HTMLElement>('[data-ag-cc-idx]');
      if (!rowEl || !rootEl.contains(rowEl)) return;
      e.preventDefault();
      e.stopPropagation();
    });

    rootEl.addEventListener('mouseover', (e) => {
      if (mode !== 'list') return;
      const rowEl = (e.target as Element | null)?.closest?.<HTMLElement>('[data-ag-cc-idx]');
      if (!rowEl || !rootEl.contains(rowEl)) return;
      const idx = Number(rowEl.getAttribute('data-ag-cc-idx'));
      if (Number.isFinite(idx) && idx !== activeIndex) {
        activeIndex = idx;
        syncActiveRowClass(rootEl);
      }
    });
  };

  const bindRenderedContainerEvents = (rootEl: HTMLElement): void => {
    ensureListDelegation(rootEl);

    if (mode === 'compose') {
      const backBtn = rootEl.querySelector('[data-ag-cc-action="back"]') as HTMLButtonElement | null;
      backBtn?.addEventListener('click', () => {
        mode = 'list';
        composeStatus = 'idle';
        renderActiveSurface();
        activeCaret?.editor?.focus();
      });

      const form = rootEl.querySelector('#ag-cc-compose-form') as HTMLFormElement | null;
      const input = rootEl.querySelector('#ag-cc-compose-input') as HTMLInputElement | null;
      if (input && composeStatus === 'idle') {
        requestAnimationFrame(() => input.focus());
      }
      input?.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          mode = 'list';
          composeStatus = 'idle';
          renderActiveSurface();
          activeCaret?.editor?.focus();
        }
      });

      form?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const promptText = input?.value?.trim() || '';
        if (!promptText || !composeItem || composeStatus === 'sending') return;
        composeStatus = 'sending';
        composeReply = '';
        composeError = '';
        renderActiveSurface();
        try {
          const snap = await callBridge<{
            status: string;
            sessionId?: string;
            replyText?: string;
            error?: string;
            taskId?: string;
          }>(
            {
              action: 'send',
              sessionId: composeItem.sessionId,
              prompt: promptText,
              waitSec: 35
            },
            42_000
          );
          composeSessionId = snap.sessionId || composeItem.sessionId;
          if (snap.status === 'error') {
            composeStatus = 'error';
            composeError = snap.error || 'Claude Code returned an error.';
          } else if (snap.status === 'running') {
            composeStatus = 'done';
            composeReply = `[${snap.taskId}] ${snap.replyText || 'Running in background...'}`;
          } else {
            composeStatus = 'done';
            composeReply = snap.replyText || '(empty reply)';
          }
        } catch (err) {
          composeStatus = 'error';
          composeError = err instanceof Error ? err.message : String(err);
        }
        renderActiveSurface();
      });
      return;
    }

    const activeRow = rootEl.querySelector('.ag-cc-item.is-active') as HTMLElement | null;
    activeRow?.scrollIntoView?.({ block: 'nearest' });
  };

  const syncActiveRowClass = (rootEl: HTMLElement): void => {
    rootEl.querySelectorAll<HTMLElement>('[data-ag-cc-idx]').forEach((rowEl) => {
      const idx = Number(rowEl.getAttribute('data-ag-cc-idx'));
      const active = idx === activeIndex;
      rowEl.classList.toggle('is-active', active);
      rowEl.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  };

  const getCurrentSurface = (): HTMLElement | null => {
    return (
      (activeHost?.scrollHost.querySelector(`.${EMBEDDED_CLASS}`) as HTMLElement | null) ||
      getFallbackPopover()
    );
  };

  const buildRenderKey = (surfaceKind: string): string => {
    return [
      surfaceKind,
      mode,
      composeStatus,
      isLoading ? '1' : '0',
      loadError,
      workspaceHint,
      composeItem?.sessionId || '',
      items.map((i) => `${i.sessionId}:${i.turns}`).join(',')
    ].join('|');
  };

  const renderActiveSurface = (): void => {
    if (!isOpen) return;
    removeBrowseEntry();

    const host = findNativeMentionHost();
    if (host) {
      // Embed directly inside Antigravity's open native `@` menu box (single unified surface!)
      hideFallbackPopover();
      if (activeHost && activeHost.popupRoot !== host.popupRoot) {
        restoreNativeHost();
        lastRenderKey = '';
      }
      activeHost = host;

      let panel = host.scrollHost.querySelector(`.${EMBEDDED_CLASS}`) as HTMLElement | null;
      host.scrollHost.setAttribute(HOST_ACTIVE_SCROLL_ATTR, '1');
      for (const child of Array.from(host.scrollHost.children) as HTMLElement[]) {
        if (child === panel || child === host.footerEl) continue;
        child.classList.add(HOST_HIDDEN_CLASS);
      }

      if (!panel) {
        panel = document.createElement('div');
        panel.className = EMBEDDED_CLASS;
        if (host.footerEl && host.footerEl.parentElement === host.scrollHost) {
          host.scrollHost.insertBefore(panel, host.footerEl);
        } else {
          host.scrollHost.appendChild(panel);
        }
        lastRenderKey = '';
      }

      const nextKey = buildRenderKey('host');
      if (nextKey !== lastRenderKey) {
        lastRenderKey = nextKey;
        panel.innerHTML = mode === 'compose' ? renderComposeHtml() : renderListHtml();
        bindRenderedContainerEvents(panel);
      } else {
        syncActiveRowClass(panel);
      }

      if (host.footerEl) {
        if (!host.footerEl.querySelector(`[${FOOTER_HINT_ATTR}]`)) {
          const hintSpan = document.createElement('span');
          hintSpan.className = 'ag-cc-footer-inline-hint';
          hintSpan.setAttribute(FOOTER_HINT_ATTR, '1');
          hintSpan.innerHTML = `<kbd class="ag-cc-kbd">↵</kbd> ${escapeHtml(msgs.insertAction)} <kbd class="ag-cc-kbd">tab</kbd> ${escapeHtml(msgs.sendAction)}`;
          host.footerEl.appendChild(hintSpan);
        }
      } else if (!host.popupRoot.querySelector(`[${FOOTER_HINT_ATTR}]`)) {
        const footerDiv = document.createElement('div');
        footerDiv.className = 'ag-cc-footer ag-cc-host-footer';
        footerDiv.setAttribute(FOOTER_HINT_ATTR, '1');
        footerDiv.innerHTML = `<span class="ag-cc-footer-group"><kbd class="ag-cc-kbd">esc</kbd><span>to exit</span></span><span class="ag-cc-footer-group"><kbd class="ag-cc-kbd">↵</kbd><span>${escapeHtml(msgs.insertAction)}</span><kbd class="ag-cc-kbd">tab</kbd><span>${escapeHtml(msgs.sendAction)}</span></span>`;
        host.popupRoot.appendChild(footerDiv);
      }
      return;
    }

    // Fallback: standalone top-layer native-styled popover when host `@` menu is closed (e.g. `@cc:`)
    if (activeHost) {
      restoreNativeHost();
      lastRenderKey = '';
    }
    const pop = ensureFallbackPopover();
    if (!pop) return;

    const nextKey = buildRenderKey('pop');
    if (nextKey !== lastRenderKey) {
      lastRenderKey = nextKey;
      const bodyHtml = mode === 'compose' ? renderComposeHtml() : renderListHtml();
      const footerHtml =
        mode === 'compose'
          ? ''
          : `<div class="ag-cc-footer">
              <span class="ag-cc-footer-group">
                <kbd class="ag-cc-kbd">esc</kbd>
                <span>to exit</span>
              </span>
              <span class="ag-cc-footer-group">
                <kbd class="ag-cc-kbd">↵</kbd>
                <span>${escapeHtml(msgs.insertAction)}</span>
                <kbd class="ag-cc-kbd">tab</kbd>
                <span>${escapeHtml(msgs.sendAction)}</span>
              </span>
            </div>`;

      pop.innerHTML = `${bodyHtml}${footerHtml}`;
      bindRenderedContainerEvents(pop);
    } else {
      syncActiveRowClass(pop);
    }

    positionFallbackPopover(pop);
    const anyPop = pop as HTMLElement & { showPopover?: () => void };
    if (typeof anyPop.showPopover === 'function') {
      try {
        if (!pop.matches(':popover-open')) anyPop.showPopover();
      } catch {
        pop.setAttribute('data-visible', '1');
      }
    } else {
      pop.setAttribute('data-visible', '1');
    }
  };

  const selectAndInsert = (item: BridgeMentionItem): void => {
    const target = activeCaret || getCaretMentionTarget();
    closePopover(false);
    if (target) {
      if (!insertLexicalMentionPill(target, item)) {
        replaceTextInComposer(target, buildMentionReferenceTag(item));
      }
    }
  };

  const openComposeFor = (item: BridgeMentionItem): void => {
    if (activeCaret) {
      replaceTextInComposer(activeCaret, '');
      activeCaret = null;
    }
    mode = 'compose';
    composeItem = item;
    composeStatus = 'idle';
    composeReply = '';
    composeError = '';
    renderActiveSurface();
  };

  const fetchSessions = async (query: string): Promise<void> => {
    const seq = ++fetchSeq;
    isLoading = true;
    loadError = '';
    renderActiveSurface();
    try {
      const res = await callBridge<{ sessions?: BridgeMentionItem[] }>({
        action: 'sessions',
        query,
        limit: 20
      });
      if (seq !== fetchSeq || !isOpen) return;
      workspaceHint = detectWorkspaceHint();
      items = sortSessionsByWorkspace(res?.sessions ?? [], workspaceHint);
      activeIndex = 0;
    } catch (err) {
      if (seq !== fetchSeq || !isOpen) return;
      items = [];
      loadError = `Aura Bridge: ${err instanceof Error ? err.message : String(err)}`;
    } finally {
      if (seq === fetchSeq && isOpen) {
        isLoading = false;
        renderActiveSurface();
      }
    }
  };

  const syncFromCaret = (): void => {
    if (mode === 'compose') return;
    const target = getCaretMentionTarget();
    if (!target) {
      if (isOpen) closePopover(false);
      ensureBrowseEntry();
      return;
    }

    activeCaret = target;
    workspaceHint = detectWorkspaceHint();
    const query = target.query;
    const wasOpen = isOpen;
    isOpen = true;

    if (!wasOpen || query !== lastQuery) {
      lastQuery = query;
      if (fetchDebounceTimer) clearTimeout(fetchDebounceTimer);
      const delay = wasOpen ? 100 : 0;
      fetchDebounceTimer = setTimeout(() => {
        void fetchSessions(query);
      }, delay);
      renderActiveSurface();
    } else {
      renderActiveSurface();
    }
  };

  const onInput = (e: Event): void => {
    const target = e.target as Element | null;
    if (!target?.closest?.(COMPOSER_EDITOR_SELECTOR)) return;
    clearBrowseFocusVisuals();
    syncFromCaret();
  };

  const handleBrowseKeyDown = (e: KeyboardEvent): boolean => {
    const browseEl = document.querySelector<HTMLElement>(`[data-mention-menu] [${BROWSE_ITEM_ATTR}]`);
    if (!browseEl) {
      if (browseFocusOrigin !== null) clearBrowseFocusVisuals();
      return false;
    }

    const menuEl = browseEl.closest('[data-mention-menu]') as HTMLElement | null;
    const nativeSelected =
      menuEl?.querySelector<HTMLElement>(
        `[role="option"][aria-selected="true"]:not([${BROWSE_ITEM_ATTR}])`
      ) || null;

    if (browseFocusOrigin !== null) {
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        activateBrowseItem();
        return true;
      }
      if (e.key === 'ArrowDown') {
        const origin = browseFocusOrigin;
        clearBrowseFocusVisuals();
        if (origin === 'next') {
          e.preventDefault();
          e.stopImmediatePropagation();
          nativeSelected?.scrollIntoView?.({ block: 'nearest' });
          return true;
        }
        // Let host step cleanly from `prev` (Conversation) down to `next` (Google Drive)
        return false;
      }
      if (e.key === 'ArrowUp') {
        const origin = browseFocusOrigin;
        clearBrowseFocusVisuals();
        if (origin === 'prev') {
          e.preventDefault();
          e.stopImmediatePropagation();
          nativeSelected?.scrollIntoView?.({ block: 'nearest' });
          return true;
        }
        // Let host step cleanly from `next` (Google Drive) up to `prev` (Conversation)
        return false;
      }
      if (e.key === 'Escape') {
        clearBrowseFocusVisuals();
        return false;
      }
      return false;
    }

    if (e.key === 'ArrowDown' && nativeSelected && nativeSelected.nextElementSibling === browseEl) {
      e.preventDefault();
      e.stopImmediatePropagation();
      applyBrowseFocus(browseEl, 'prev');
      return true;
    }

    const wrapUpAtBottom =
      !browseEl.nextElementSibling &&
      Boolean(nativeSelected && !nativeSelected.previousElementSibling);
    if (
      e.key === 'ArrowUp' &&
      nativeSelected &&
      (nativeSelected.previousElementSibling === browseEl || wrapUpAtBottom)
    ) {
      e.preventDefault();
      e.stopImmediatePropagation();
      applyBrowseFocus(browseEl, 'next');
      return true;
    }

    return false;
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as Element | null;
    if (!target?.closest?.(COMPOSER_EDITOR_SELECTOR)) return;

    if (!isOpen) {
      handleBrowseKeyDown(e);
      return;
    }
    if (mode !== 'list') return;

    if (e.key === 'ArrowDown') {
      if (items.length === 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      activeIndex = (activeIndex + 1) % items.length;
      const surface = getCurrentSurface();
      if (surface) {
        syncActiveRowClass(surface);
        (surface.querySelector('.ag-cc-item.is-active') as HTMLElement | null)?.scrollIntoView?.({
          block: 'nearest'
        });
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      if (items.length === 0) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      activeIndex = (activeIndex - 1 + items.length) % items.length;
      const surface = getCurrentSurface();
      if (surface) {
        syncActiveRowClass(surface);
        (surface.querySelector('.ag-cc-item.is-active') as HTMLElement | null)?.scrollIntoView?.({
          block: 'nearest'
        });
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const picked = items[activeIndex];
      if (!picked) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      selectAndInsert(picked);
      return;
    }

    if (e.key === 'Tab') {
      const picked = items[activeIndex];
      if (!picked) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      openComposeFor(picked);
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      closePopover(false);
    }
  };

  const onPointerDown = (e: PointerEvent): void => {
    const target = e.target as Element | null;
    if (
      browseFocusOrigin !== null &&
      target?.closest?.(`[data-mention-menu] [role="option"]:not([${BROWSE_ITEM_ATTR}])`)
    ) {
      clearBrowseFocusVisuals();
    }
    if (!isOpen) return;
    const pop = getFallbackPopover();
    if (pop && target && pop.contains(target)) return;
    if (activeHost && target && activeHost.popupRoot.contains(target)) return;
    if (target?.closest?.(COMPOSER_BOX_SELECTOR)) return;
    closePopover(false);
  };

  const onPointerMove = (e: PointerEvent): void => {
    if (browseFocusOrigin === null) return;
    const target = e.target as Element | null;
    if (target?.closest?.(`[data-mention-menu] [role="option"]:not([${BROWSE_ITEM_ATTR}])`)) {
      clearBrowseFocusVisuals();
    }
  };

  const onSelectionChange = (): void => {
    if (mode === 'compose') return;
    const activeEl = document.activeElement;
    if (!activeEl?.closest?.(COMPOSER_EDITOR_SELECTOR)) return;
    syncFromCaret();
  };

  const onResize = (): void => {
    if (!isOpen) return;
    const pop = getFallbackPopover();
    if (pop && !activeHost) positionFallbackPopover(pop);
  };

  const renderedMsgEntries = new Map<Text, { firstNodeValue: string; injected: ChildNode[] }>();

  const buildMessagePillElement = (label: string, shortId: string, raw: string): HTMLElement => {
    const bdi = document.createElement('bdi');
    bdi.className = 'context-scope-mention';
    bdi.setAttribute(MSG_PILL_ATTR, '1');
    bdi.setAttribute('data-ag-cc-raw', raw);

    const pill = document.createElement('span');
    pill.className =
      'inline box-decoration-clone align-baseline font-medium inline-pill inline-pill-wrap whitespace-nowrap gap-0.5 rounded-md p-0.5 text-link hover:bg-secondary transition-[background-color,opacity] ag-cc-msg-pill';
    pill.setAttribute('title', `Claude Code · ${shortId}`);

    const iconWrap = document.createElement('span');
    iconWrap.className = 'ag-cc-msg-pill-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.innerHTML = CHAT_ICON_SVG;
    const svg = iconWrap.firstElementChild;
    if (svg) {
      svg.setAttribute('width', '12');
      svg.setAttribute('height', '12');
    }

    const labelSpan = document.createElement('span');
    labelSpan.className = 'leading-tight select-text';
    labelSpan.textContent = label;

    pill.append(iconWrap, labelSpan);
    bdi.appendChild(pill);
    return bdi;
  };

  const restoreMessageMentionPills = (): void => {
    for (const [textNode, entry] of renderedMsgEntries) {
      const fullRaw =
        entry.firstNodeValue +
        entry.injected
          .map((n) =>
            n.nodeType === Node.ELEMENT_NODE
              ? (n as HTMLElement).getAttribute('data-ag-cc-raw') || ''
              : n.textContent || ''
          )
          .join('');
      for (const n of entry.injected) {
        if (n.parentNode) n.parentNode.removeChild(n);
      }
      if (textNode.isConnected && textNode.nodeValue === entry.firstNodeValue) {
        textNode.nodeValue = fullRaw;
      }
    }
    renderedMsgEntries.clear();
  };

  const MSG_EXCLUDE_SELECTOR =
    `code, pre, kbd, script, style, textarea, input, select, button, a, svg, ` +
    `[contenteditable="true"], [data-sidebar-row-id], [data-mention-menu], .agy-layout-vars, ` +
    `#antigravity\\.agentSidePanelInputBox, #${POPOVER_ID}, .${EMBEDDED_CLASS}, [${MSG_PILL_ATTR}]`;

  const renderMessageMentionPills = (dirtyNodes?: Iterable<Node>): void => {
    if (!document.body) return;

    for (const [textNode, entry] of Array.from(renderedMsgEntries.entries())) {
      if (!textNode.isConnected || textNode.nodeValue !== entry.firstNodeValue) {
        for (const n of entry.injected) {
          if (n.parentNode) n.parentNode.removeChild(n);
        }
        renderedMsgEntries.delete(textNode);
      }
    }

    const matches: Array<{ textNode: Text; segments: MentionTextSegment[] }> = [];
    const seenTexts = new Set<Text>();

    const inspectTextNode = (tn: Text): void => {
      if (!tn.isConnected || seenTexts.has(tn) || renderedMsgEntries.has(tn)) return;
      const val = tn.nodeValue;
      if (!val || !val.includes('@cc[')) return;
      if (tn.parentElement?.closest?.(MSG_EXCLUDE_SELECTOR)) return;
      const segments = splitMentionTextSegments(val);
      if (segments.some((s) => s.type === 'mention')) {
        seenTexts.add(tn);
        matches.push({ textNode: tn, segments });
      }
    };

    const roots = dirtyNodes ? Array.from(dirtyNodes) : [document.body];
    for (const root of roots) {
      if (!root || !root.isConnected) continue;
      if (root.nodeType === Node.TEXT_NODE) {
        inspectTextNode(root as Text);
        continue;
      }
      if (root.nodeType !== Node.ELEMENT_NODE) continue;
      const el = root as Element;
      if (el.closest?.(MSG_EXCLUDE_SELECTOR)) continue;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let current = walker.nextNode();
      while (current) {
        const tn = current as Text;
        current = walker.nextNode();
        inspectTextNode(tn);
      }
    }

    for (const { textNode, segments } of matches) {
      const firstSeg = segments[0];
      const firstValue = firstSeg?.type === 'text' ? firstSeg.text : '';
      const restSegments = firstSeg?.type === 'text' ? segments.slice(1) : segments;
      const injected: ChildNode[] = restSegments.map((seg) =>
        seg.type === 'mention'
          ? buildMessagePillElement(seg.label, seg.shortId, seg.raw)
          : document.createTextNode(seg.text)
      );
      textNode.nodeValue = firstValue;
      textNode.after(...injected);
      renderedMsgEntries.set(textNode, { firstNodeValue: firstValue, injected });
    }
  };

  const dirtyMessageNodes = new Set<Node>();
  let needsSurfaceSync = false;

  const mentionScheduler = createRafScheduler(() => {
    const batch = dirtyMessageNodes.size > 0 ? Array.from(dirtyMessageNodes) : null;
    dirtyMessageNodes.clear();
    const shouldSyncSurface = needsSurfaceSync;
    needsSurfaceSync = false;

    if (batch) {
      renderMessageMentionPills(batch);
    }
    if (shouldSyncSurface) {
      stampDecoratedMentionPills();
      if (isOpen && mode === 'list') {
        renderActiveSurface();
      } else if (!isOpen) {
        ensureBrowseEntry();
      }
    }
  });

  let domSubscription: Disconnectable | null = null;
  if (document.body) {
    domSubscription = subscribeBodyMutations(
      (mutations) => {
        let relevant = false;
        for (let i = 0; i < mutations.length; i++) {
          const m = mutations[i];
          if (m.type === 'characterData') {
            const tn = m.target as Text;
            if (renderedMsgEntries.has(tn)) continue;
            dirtyMessageNodes.add(tn);
            if (tn.parentElement?.closest?.(COMPOSER_EDITOR_SELECTOR)) {
              needsSurfaceSync = true;
            }
            relevant = true;
          } else if (m.type === 'childList') {
            needsSurfaceSync = true;
            for (let j = 0; j < m.addedNodes.length; j++) {
              dirtyMessageNodes.add(m.addedNodes[j]);
            }
            relevant = true;
          }
        }
        if (relevant) {
          mentionScheduler.schedule();
        }
      },
      { childList: true, characterData: true, filterOwn: true }
    );
    stampDecoratedMentionPills();
    renderMessageMentionPills();
  }

  document.addEventListener('input', onInput, true);
  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointermove', onPointerMove, true);
  document.addEventListener('selectionchange', onSelectionChange, true);
  window.addEventListener('resize', onResize);

  installBridgeResponseDispatcher();

  const cleanup = (): void => {
    unregisterCleanup('session-mention');
    mentionScheduler.cancel();
    dirtyMessageNodes.clear();
    for (const [, entry] of pendingBridgeRequests) {
      clearTimeout(entry.timer);
    }
    pendingBridgeRequests.clear();
    closePopover(false);
    removeBrowseEntry();
    restoreMessageMentionPills();
    domSubscription?.disconnect();
    domSubscription = null;
    document.removeEventListener('input', onInput, true);
    window.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('pointermove', onPointerMove, true);
    document.removeEventListener('selectionchange', onSelectionChange, true);
    window.removeEventListener('resize', onResize);
    getFallbackPopover()?.remove();
  };

  agGlobal.__ag_session_mention_cleanup = cleanup;
  registerCleanup('session-mention', uninstallSessionMention);
  return cleanup;
}

export function uninstallSessionMention(): void {
  if (typeof agGlobal.__ag_session_mention_cleanup === 'function') {
    agGlobal.__ag_session_mention_cleanup();
    agGlobal.__ag_session_mention_cleanup = null;
  }
}
