import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

class MockClassList {
  private readonly items: Set<string>;
  constructor(initial: string[] = []) {
    this.items = new Set(initial.filter(Boolean));
  }
  add(...tokens: string[]): void {
    for (const t of tokens) this.items.add(t);
  }
  remove(...tokens: string[]): void {
    for (const t of tokens) this.items.delete(t);
  }
  contains(token: string): boolean {
    return this.items.has(token);
  }
}

interface MockElementInit {
  id?: string;
  tagName?: string;
  classes?: string[];
  attrs?: Record<string, string>;
  textContent?: string;
  offsetWidth?: number;
  offsetHeight?: number;
  offsetParent?: unknown;
  closestAside?: boolean;
  onClick?: () => void;
}

class MockElement {
  public id: string;
  public readonly tagName: string;
  public readonly classList: MockClassList;
  public readonly style: Record<string, string> = {};
  public textContent: string;
  public innerText: string;
  public offsetWidth: number;
  public offsetHeight: number;
  public offsetParent: unknown;
  public innerHTML = '';
  public dataset: Record<string, string> = {};
  public parentElement: MockElement | null = null;
  public readonly children: MockElement[] = [];
  public clicks = 0;
  public onclick: ((e: { stopPropagation: () => void }) => void) | null = null;
  public oncontextmenu: ((e: { preventDefault: () => void; stopPropagation: () => void }) => void) | null = null;
  public onkeydown: ((e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => void) | null = null;
  public onmouseenter: (() => void) | null = null;
  public onmouseleave: (() => void) | null = null;
  public onfocus: (() => void) | null = null;
  public onblur: (() => void) | null = null;
  private readonly attrs: Map<string, string>;
  private readonly closestAside: boolean;
  private readonly onClickHandler?: () => void;
  private readonly rect?: { left: number; right: number; top: number; bottom: number; width: number; height: number };

  constructor(init: MockElementInit & { rect?: { left: number; right: number; top: number; bottom: number; width: number; height: number } } = {}) {
    this.id = init.id ?? '';
    this.tagName = (init.tagName ?? 'DIV').toUpperCase();
    this.classList = new MockClassList(init.classes);
    this.attrs = new Map(Object.entries(init.attrs ?? {}));
    this.textContent = init.textContent ?? '';
    this.innerText = this.textContent;
    this.offsetWidth = init.offsetWidth ?? 0;
    this.offsetHeight = init.offsetHeight ?? 0;
    this.offsetParent = init.offsetParent !== undefined ? init.offsetParent : {};
    this.closestAside = init.closestAside ?? false;
    this.onClickHandler = init.onClick;
    this.rect = init.rect;
  }

  appendChild(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  insertBefore(newNode: MockElement, refNode: MockElement | null): MockElement {
    if (newNode.parentElement) {
      const prevIdx = newNode.parentElement.children.indexOf(newNode);
      if (prevIdx >= 0) newNode.parentElement.children.splice(prevIdx, 1);
    }
    newNode.parentElement = this;
    if (!refNode) {
      this.children.push(newNode);
      return newNode;
    }
    const idx = this.children.indexOf(refNode);
    if (idx >= 0) {
      this.children.splice(idx, 0, newNode);
    } else {
      this.children.push(newNode);
    }
    return newNode;
  }

  before(node: MockElement): void {
    this.parentElement?.insertBefore(node, this);
  }

  after(node: MockElement): void {
    this.parentElement?.insertBefore(node, this.nextElementSibling);
  }

  remove(): void {
    if (!this.parentElement) return;
    const idx = this.parentElement.children.indexOf(this);
    if (idx >= 0) this.parentElement.children.splice(idx, 1);
    this.parentElement = null;
  }

  get nextElementSibling(): MockElement | null {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx >= 0 ? (this.parentElement.children[idx + 1] ?? null) : null;
  }

  getBoundingClientRect() {
    return (
      this.rect ?? {
        left: 16,
        right: 16 + this.offsetWidth,
        top: 520,
        bottom: 520 + this.offsetHeight,
        width: this.offsetWidth,
        height: this.offsetHeight
      }
    );
  }

  querySelector(selector: string): MockElement | null {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const search = (nodes: MockElement[]): MockElement | null => {
      for (const node of nodes) {
        if (parts.some((p) => node.matchesSingle(p))) return node;
        const found = search(node.children);
        if (found) return found;
      }
      return null;
    };
    return search(this.children);
  }

  querySelectorAll(selector: string): MockElement[] {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const out: MockElement[] = [];
    const walk = (nodes: MockElement[]) => {
      for (const node of nodes) {
        if (parts.some((p) => node.matchesSingle(p))) out.push(node);
        walk(node.children);
      }
    };
    walk(this.children);
    return out;
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, String(value));
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  closest(selector: string): MockElement | null {
    if (selector === 'aside' && this.closestAside) {
      return this;
    }
    return null;
  }

  click(): void {
    this.clicks += 1;
    this.onClickHandler?.();
    this.onclick?.({ stopPropagation: () => {} });
  }

  matchesSingle(singleSelector: string): boolean {
    let rest = singleSelector.trim();
    if (!rest) return false;

    const idMatch = rest.match(/#([a-zA-Z0-9_-]+)/);
    if (idMatch) {
      rest = rest.replace(/#([a-zA-Z0-9_-]+)/g, '');
      if (this.id !== idMatch[1]) return false;
    }

    const attrMatches: Array<{ name: string; op?: string; val?: string }> = [];
    rest = rest.replace(/\[([^\]=]+)(?:([*]?=)"([^"]*)")?\]/g, (_m, name: string, op?: string, val?: string) => {
      attrMatches.push({ name: name.trim(), op, val });
      return '';
    });

    const classMatches: string[] = [];
    rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_m, cls: string) => {
      classMatches.push(cls);
      return '';
    });

    const tagMatch = rest.trim().toUpperCase();
    if (tagMatch && this.tagName !== tagMatch) {
      return false;
    }
    for (const cls of classMatches) {
      if (!this.classList.contains(cls)) return false;
    }
    for (const attr of attrMatches) {
      const actual = this.attrs.get(attr.name);
      if (actual === undefined) return false;
      if (attr.op === '=' && actual !== attr.val) return false;
      if (attr.op === '*=' && !actual.includes(attr.val ?? '')) return false;
    }
    return true;
  }
}

class MockDocument {
  public readonly elements: MockElement[];
  public readonly documentElement = new MockElement({ tagName: 'HTML' });
  public readonly body: MockElement;
  public hidden = false;
  private readonly listeners = new Map<string, Array<(evt: unknown) => void>>();

  constructor(elements: MockElement[] = []) {
    this.elements = elements;
    this.body = new MockElement({ tagName: 'BODY' });
    this.body.appendChild = (child: MockElement) => {
      child.parentElement = this.body;
      this.body.children.push(child);
      return child;
    };
  }

  createElement(tagName: string): MockElement {
    return new MockElement({ tagName });
  }

  getElementById(id: string): MockElement | null {
    const findInTree = (nodes: MockElement[]): MockElement | null => {
      for (const node of nodes) {
        if (node.id === id) return node;
        const found = findInTree(node.children);
        if (found) return found;
      }
      return null;
    };
    return findInTree(this.elements) ?? findInTree(this.body.children);
  }

  addEventListener(type: string, listener: (evt: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  dispatchEvent(type: string, evt: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(evt);
    }
  }

  querySelectorAll<T = MockElement>(selector: string): T[] {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    const seen = new Set<MockElement>();
    const out: MockElement[] = [];
    const walk = (nodes: MockElement[]) => {
      for (const el of nodes) {
        if (!seen.has(el) && parts.some((part) => el.matchesSingle(part))) {
          seen.add(el);
          out.push(el);
        }
        walk(el.children);
      }
    };
    walk(this.elements);
    walk(this.body.children);
    return out as unknown as T[];
  }

  querySelector<T = MockElement>(selector: string): T | null {
    return this.querySelectorAll<T>(selector)[0] ?? null;
  }
}

describe('toggleAuraSidecar', () => {
  const globals = globalThis as Record<string, unknown>;
  const origWindow = globals.window;
  const origDocument = globals.document;
  const origHistory = globals.history;
  const origRaf = globals.requestAnimationFrame;
  const origCancelRaf = globals.cancelAnimationFrame;

  let mockDoc: MockDocument;
  let replaceStateCalls: string[];
  let popStateEvents: number;
  let rafQueue: Array<{ id: number; cb: () => void; cancelled: boolean }>;
  let nextRafId: number;

  function setupMockEnv(initialUrl = 'https://127.0.0.1:54417/c/11111111-1111-1111-1111-111111111111'): void {
    replaceStateCalls = [];
    popStateEvents = 0;
    rafQueue = [];
    nextRafId = 1;
    mockDoc = new MockDocument();

    const mockLocation = { href: initialUrl, pathname: new URL(initialUrl).pathname, search: new URL(initialUrl).search, hash: '' };
    const mockHistory = {
      state: null as unknown,
      replaceState(state: unknown, _title: string, url: string) {
        mockHistory.state = state;
        const resolved = new URL(url, mockLocation.href);
        mockLocation.href = resolved.href;
        mockLocation.pathname = resolved.pathname;
        mockLocation.search = resolved.search;
        mockLocation.hash = resolved.hash;
        replaceStateCalls.push(url);
      }
    };

    const mockWindow = {
      location: mockLocation,
      history: mockHistory,
      addEventListener: () => {},
      getComputedStyle: () => ({ display: 'flex', visibility: 'visible', position: 'relative' }),
      dispatchEvent(evt: { type?: string }) {
        if (evt?.type === 'popstate') popStateEvents += 1;
        return true;
      }
    };

    globals.window = mockWindow;
    globals.document = mockDoc;
    globals.history = mockHistory;
    globals.requestAnimationFrame = (cb: () => void) => {
      const entry = { id: nextRafId++, cb, cancelled: false };
      rafQueue.push(entry);
      return entry.id;
    };
    globals.cancelAnimationFrame = (id: number) => {
      const entry = rafQueue.find((r) => r.id === id);
      if (entry) entry.cancelled = true;
    };
  }

  function flushRaf(): void {
    const batch = rafQueue.splice(0);
    for (const item of batch) {
      if (!item.cancelled) item.cb();
    }
  }

  beforeEach(() => {
    setupMockEnv();
  });

  afterEach(() => {
    if (origWindow === undefined) delete globals.window;
    else globals.window = origWindow;
    if (origDocument === undefined) delete globals.document;
    else globals.document = origDocument;
    if (origHistory === undefined) delete globals.history;
    else globals.history = origHistory;
    if (origRaf === undefined) delete globals.requestAnimationFrame;
    else globals.requestAnimationFrame = origRaf;
    if (origCancelRaf === undefined) delete globals.cancelAnimationFrame;
    else globals.cancelAnimationFrame = origCancelRaf;
  });

  test('ignores open left <aside> and expands collapsed right pane onto Aura route', async () => {
    const { toggleAuraSidecar } = await import('../src/injection/metrics-pill');

    const leftAside = new MockElement({ tagName: 'aside', offsetWidth: 260, offsetHeight: 900 });
    const collapsedPane = new MockElement({
      attrs: { 'data-aux-pane-open': 'false', 'data-side-panel-open': 'false' }
    });
    const toggleBtn = new MockElement({
      tagName: 'button',
      attrs: { 'data-testid': 'toggle-aux-sidebar', 'aria-expanded': 'false', 'aria-label': 'Toggle Side Panel' },
      offsetWidth: 28,
      offsetHeight: 28,
      onClick: () => {
        collapsedPane.setAttribute('data-aux-pane-open', 'true');
        toggleBtn.setAttribute('aria-expanded', 'true');
      }
    });
    mockDoc.elements.push(leftAside, collapsedPane, toggleBtn);

    toggleAuraSidecar();

    expect(toggleBtn.clicks).toBe(1);
    expect(replaceStateCalls.length).toBe(1);
    expect(replaceStateCalls[0]).toContain('tab=sidecar__aura-dashboard%2Fdashboard__%2F');
    expect(popStateEvents).toBe(1);
  });

  test('finds toggle button via native localized aria-label when host i18n is active', async () => {
    const { toggleAuraSidecar } = await import('../src/injection/metrics-pill');

    const openContainer = new MockElement({
      attrs: {
        'data-aux-pane-open': 'true',
        'data-active-tab-id': 'sidecar__aura-dashboard/dashboard__/'
      },
      offsetWidth: 680,
      offsetHeight: 900
    });
    const translatedToggleBtn = new MockElement({
      tagName: 'button',
      attrs: {
        'aria-label': '显示/隐藏侧边栏'
      },
      offsetWidth: 28,
      offsetHeight: 28
    });
    mockDoc.elements.push(openContainer, translatedToggleBtn);

    toggleAuraSidecar();

    expect(translatedToggleBtn.clicks).toBe(1);
  });

  test('switches to mounted Aura tab instead of collapsing when another sidecar is active', async () => {
    const { toggleAuraSidecar } = await import('../src/injection/metrics-pill');

    const openContainer = new MockElement({
      attrs: {
        'data-aux-pane-open': 'true',
        'data-active-tab-id': 'sidecar__android-cli-plugin/device-hub__/'
      },
      offsetWidth: 680,
      offsetHeight: 900
    });
    const toggleBtn = new MockElement({
      tagName: 'button',
      attrs: { 'data-testid': 'toggle-aux-sidebar', 'aria-expanded': 'true' },
      offsetWidth: 28,
      offsetHeight: 28
    });
    const auraTab = new MockElement({
      tagName: 'button',
      classes: ['agy-aux-tab'],
      attrs: { 'data-tab-id': 'sidecar__aura-dashboard/dashboard__/', title: 'Aura Dashboard' },
      textContent: 'Aura Dashboard',
      offsetWidth: 140,
      offsetHeight: 28
    });
    mockDoc.elements.push(openContainer, toggleBtn, auraTab);

    toggleAuraSidecar();

    expect(auraTab.clicks).toBe(1);
    expect(toggleBtn.clicks).toBe(0);
  });

  test('routes to Aura via Option A without collapsing panel when another sidecar is active and Aura tab is unmounted', async () => {
    const { toggleAuraSidecar } = await import('../src/injection/metrics-pill');

    const openContainer = new MockElement({
      attrs: {
        'data-aux-pane-open': 'true',
        'data-active-tab-id': 'sidecar__android-cli-plugin/device-hub__/'
      },
      offsetWidth: 680,
      offsetHeight: 900
    });
    const toggleBtn = new MockElement({
      tagName: 'button',
      attrs: { 'data-testid': 'toggle-aux-sidebar', 'aria-expanded': 'true' },
      offsetWidth: 28,
      offsetHeight: 28
    });
    mockDoc.elements.push(openContainer, toggleBtn);

    toggleAuraSidecar();

    expect(toggleBtn.clicks).toBe(0);
    expect(replaceStateCalls.length).toBe(1);
    expect(replaceStateCalls[0]).toContain('tab=sidecar__aura-dashboard%2Fdashboard__%2F');
    expect(popStateEvents).toBe(1);
  });

  test('selects Aura tab asynchronously after panel expands when tab mounts lazily on next frame', async () => {
    const { toggleAuraSidecar } = await import('../src/injection/metrics-pill');

    const paneContainer = new MockElement({
      attrs: { 'data-aux-pane-open': 'false' }
    });
    const auraTab = new MockElement({
      tagName: 'button',
      classes: ['agy-aux-tab'],
      attrs: { 'data-tab-id': 'sidecar__aura-dashboard/dashboard__/' },
      textContent: 'Aura Dashboard',
      offsetWidth: 140,
      offsetHeight: 28
    });
    const toggleBtn = new MockElement({
      tagName: 'button',
      attrs: { 'data-testid': 'toggle-aux-sidebar', 'aria-expanded': 'false' },
      offsetWidth: 28,
      offsetHeight: 28,
      onClick: () => {
        paneContainer.setAttribute('data-aux-pane-open', 'true');
        toggleBtn.setAttribute('aria-expanded', 'true');
        mockDoc.elements.push(auraTab);
      }
    });
    mockDoc.elements.push(paneContainer, toggleBtn);

    toggleAuraSidecar();
    expect(toggleBtn.clicks).toBe(1);
    expect(auraTab.clicks).toBe(0);

    flushRaf();
    expect(auraTab.clicks).toBe(1);
  });

  test('cancels pending tab activation if user toggles closed immediately before next frame', async () => {
    const { toggleAuraSidecar } = await import('../src/injection/metrics-pill');

    const paneContainer = new MockElement({
      attrs: { 'data-aux-pane-open': 'false' }
    });
    const auraTab = new MockElement({
      tagName: 'button',
      classes: ['agy-aux-tab'],
      attrs: { 'data-tab-id': 'sidecar__aura-dashboard/dashboard__/' },
      textContent: 'Aura Dashboard',
      offsetWidth: 140,
      offsetHeight: 28
    });
    const toggleBtn = new MockElement({
      tagName: 'button',
      attrs: { 'data-testid': 'toggle-aux-sidebar', 'aria-expanded': 'false' },
      offsetWidth: 28,
      offsetHeight: 28,
      onClick: () => {
        const nextOpen = paneContainer.getAttribute('data-aux-pane-open') !== 'true';
        paneContainer.setAttribute('data-aux-pane-open', nextOpen ? 'true' : 'false');
        toggleBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        if (nextOpen && !mockDoc.elements.includes(auraTab)) {
          mockDoc.elements.push(auraTab);
        }
      }
    });
    mockDoc.elements.push(paneContainer, toggleBtn);

    // 1st click expands
    toggleAuraSidecar();
    expect(toggleBtn.clicks).toBe(1);
    expect(paneContainer.getAttribute('data-aux-pane-open')).toBe('true');

    // Simulate Aura mounted & active before 2nd rapid click collapses panel
    paneContainer.setAttribute('data-active-tab-id', 'sidecar__aura-dashboard/dashboard__/');
    toggleAuraSidecar();
    expect(toggleBtn.clicks).toBe(2);
    expect(paneContainer.getAttribute('data-aux-pane-open')).toBe('false');

    // Flushing cancelled rAF must not trigger stale auraTab.click()
    flushRaf();
    expect(auraTab.clicks).toBe(0);
  });

  test('rebinds stale onclick closure on existing #ag-live-metrics-pill during hot re-injection and opens popover before jumping to Web', async () => {
    const { normalizeAuraConfig } = await import('../src/shared/config-schema');
    const { initMetricsCapsule } = await import('../src/injection/metrics-pill');
    const { agGlobal } = await import('../src/injection/types');

    let staleCalls = 0;
    let staleTooltipCalls = 0;
    const openedPayloads: string[] = [];
    const origOpenFn = agGlobal.__agOpenWebConsole;
    const origLastMetrics = agGlobal.__ag_last_metrics;
    agGlobal.__agOpenWebConsole = (payload?: string) => {
      if (payload) openedPayloads.push(payload);
    };
    agGlobal.__ag_last_metrics = {
      cascadeId: '11111111-1111-1111-1111-111111111111',
      hasData: true,
      tooltipHtml: '<button data-ag-tt-action="open-web">Open Web</button>',
      contextTooltipHtml: '<button data-ag-tt-action="open-web">Context Web</button>'
    };

    const existingTooltip = new MockElement({
      id: 'ag-live-metrics-tooltip',
      attrs: { role: 'tooltip', 'data-ag-bound': '1', 'data-visible': '1' }
    });
    existingTooltip.onclick = () => {
      staleTooltipCalls += 1;
    };

    const existingPill = new MockElement({
      id: 'ag-live-metrics-pill',
      offsetWidth: 120,
      offsetHeight: 24
    });
    existingPill.onclick = () => {
      staleCalls += 1;
    };

    const openContainer = new MockElement({
      attrs: {
        'data-aux-pane-open': 'true',
        'data-active-tab-id': 'sidecar__android-cli-plugin/device-hub__/'
      },
      offsetWidth: 680,
      offsetHeight: 900
    });
    const auraTab = new MockElement({
      tagName: 'button',
      classes: ['agy-aux-tab'],
      attrs: { 'data-tab-id': 'sidecar__aura-dashboard/dashboard__/' },
      textContent: 'Aura Dashboard',
      offsetWidth: 140,
      offsetHeight: 28
    });
    const existingCtxPill = new MockElement({
      id: 'ag-live-context-pill',
      offsetWidth: 48,
      offsetHeight: 24
    });
    mockDoc.body.appendChild(existingCtxPill);
    mockDoc.elements.push(existingTooltip, existingPill, openContainer, auraTab);

    try {
      initMetricsCapsule(true, normalizeAuraConfig({}).selectors);
      expect(mockDoc.getElementById('ag-live-context-pill')).toBeNull();
      // Stale open popover must be dismissed and rebound to role="dialog" on hot re-injection
      expect(existingTooltip.hasAttribute('data-visible')).toBe(false);
      expect(existingTooltip.getAttribute('role')).toBe('dialog');
      existingPill.click();

      // Left-click opens the floating card rather than jumping directly
      expect(staleCalls).toBe(0);
      expect(openedPayloads.length).toBe(0);
      const tt = mockDoc.getElementById('ag-live-metrics-tooltip');
      expect(tt?.getAttribute('data-visible')).toBe('1');
      expect(tt?.getAttribute('data-ag-card')).toBe('metrics');
      expect(existingPill.getAttribute('aria-expanded')).toBe('true');

      // Clicking the button inside the open card navigates to Web Console and closes card
      const webActionBtn = new MockElement({
        tagName: 'BUTTON',
        attrs: { 'data-ag-tt-action': 'open-web' }
      });
      (webActionBtn as unknown as { closest: (s: string) => MockElement | null }).closest = (s: string) =>
        s === '[data-ag-tt-action]' ? webActionBtn : null;
      tt?.onclick?.({
        target: webActionBtn as unknown as EventTarget,
        stopPropagation: () => {}
      } as unknown as MouseEvent);

      expect(staleTooltipCalls).toBe(0);
      expect(openedPayloads.length).toBe(1);
      expect(JSON.parse(openedPayloads[0])).toEqual({
        tab: 'sessions',
        conversationId: '11111111-1111-1111-1111-111111111111'
      });
      expect(tt?.hasAttribute('data-visible')).toBe(false);

      // Right-click triggers Aura Preferences sidebar
      let contextMenuPrevented = false;
      existingPill.oncontextmenu?.({
        preventDefault: () => {
          contextMenuPrevented = true;
        },
        stopPropagation: () => {}
      });
      expect(contextMenuPrevented).toBe(true);
      expect(auraTab.clicks).toBe(1);
    } finally {
      agGlobal.__agOpenWebConsole = origOpenFn;
      agGlobal.__ag_last_metrics = origLastMetrics;
      if (agGlobal.__ag_metrics_route_watcher) {
        clearInterval(agGlobal.__ag_metrics_route_watcher);
        agGlobal.__ag_metrics_route_watcher = null;
      }
    }
  });

  test('localizes #ag-live-metrics-pill aria-label and removes conflicting native title on re-injection', async () => {
    const { normalizeAuraConfig } = await import('../src/shared/config-schema');
    const { initMetricsCapsule } = await import('../src/injection/metrics-pill');
    const { agGlobal } = await import('../src/injection/types');

    const pill = new MockElement({
      id: 'ag-live-metrics-pill',
      attrs: { title: '点击展开 / 折叠 Aura Dashboard 侧边栏' },
      offsetWidth: 120,
      offsetHeight: 24
    });
    mockDoc.elements.push(pill);

    try {
      const selectors = normalizeAuraConfig({}).selectors;
      initMetricsCapsule(true, selectors, 'default');
      expect(pill.hasAttribute('title')).toBe(false);
      expect(pill.getAttribute('role')).toBe('button');
      expect(pill.getAttribute('aria-haspopup')).toBe('dialog');
      expect(pill.getAttribute('aria-label')).toBe(
        'Click to inspect live telemetry card; right-click for Aura Preferences'
      );

      initMetricsCapsule(true, selectors, 'zh-CN');
      expect(pill.hasAttribute('title')).toBe(false);
      expect(pill.getAttribute('aria-label')).toBe(
        '左键打开实时遥测卡片，右键打开 Aura 偏好设置'
      );
    } finally {
      if (agGlobal.__ag_metrics_route_watcher) {
        clearInterval(agGlobal.__ag_metrics_route_watcher);
        agGlobal.__ag_metrics_route_watcher = null;
      }
    }
  });
});

function encodeVarint(val: number | bigint): Buffer {
  let n = BigInt(val);
  const bytes: number[] = [];
  while (n >= 0x80n) {
    bytes.push(Number((n & 0x7fn) | 0x80n));
    n >>= 7n;
  }
  bytes.push(Number(n));
  return Buffer.from(bytes);
}

function encodeFieldVarint(fieldNum: number, val: number | bigint): Buffer {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 0), encodeVarint(val)]);
}

function encodeFieldBytes(fieldNum: number, payload: Buffer | string): Buffer {
  const buf = typeof payload === 'string' ? Buffer.from(payload, 'utf8') : payload;
  return Buffer.concat([encodeVarint((fieldNum << 3) | 2), encodeVarint(buf.length), buf]);
}

function buildGenMetadataBlob(opts: {
  inTok: number;
  outTok: number;
  cacheRead: number;
  thinkTok: number;
  respTok: number;
  ttftSec: number;
  streamSec: number;
  ctxLimit?: number;
  modelId?: string;
  modelName?: string;
  modelEnum?: string;
}): Buffer {
  const usage = Buffer.concat([
    encodeFieldVarint(2, opts.inTok),
    encodeFieldVarint(3, opts.outTok),
    encodeFieldVarint(5, opts.cacheRead),
    encodeFieldVarint(9, opts.thinkTok),
    encodeFieldVarint(10, opts.respTok)
  ]);
  const ttft = encodeFieldVarint(1, opts.ttftSec);
  const stream = encodeFieldVarint(1, opts.streamSec);
  const chatParts: Buffer[] = [
    encodeFieldBytes(4, usage),
    encodeFieldBytes(11, ttft),
    encodeFieldBytes(12, stream)
  ];
  if (opts.ctxLimit && opts.ctxLimit > 0) {
    const budget = encodeFieldVarint(4, opts.ctxLimit);
    const envelope = encodeFieldBytes(10, budget);
    chatParts.push(encodeFieldBytes(9, envelope));
  }
  if (opts.modelId) {
    chatParts.push(encodeFieldBytes(19, opts.modelId));
  }
  if (opts.modelEnum) {
    const tag = Buffer.concat([
      encodeFieldBytes(1, 'model_enum'),
      encodeFieldBytes(2, opts.modelEnum)
    ]);
    chatParts.push(encodeFieldBytes(20, tag));
  }
  if (opts.modelName) {
    chatParts.push(encodeFieldBytes(21, opts.modelName));
  }
  const chat = Buffer.concat(chatParts);
  return encodeFieldBytes(1, chat);
}

describe('parseConversationMetrics localization & layout', () => {
  test('renders KPI grid + progress bar and resolves checkpointer context limits dynamically across model switches', async () => {
    const { normalizeAuraConfig } = await import('../src/shared/config-schema');
    const { ModelPricingRegistry, extractCheckpointerContextLimit } = await import('../src/shared/pricing');
    const { parseConversationMetrics } = await import('../src/server/metrics-capsule');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-capsule-test-'));
    const cascadeId = '22222222-2222-2222-2222-222222222222';
    const dbPath = path.join(tmpDir, `${cascadeId}.db`);

    try {
      const registry = new ModelPricingRegistry(tmpDir, { skipBackgroundFetch: true });
      registry.ingestAvailableModelsResponse({
        response: {
          models: {
            'gemini-4-hydrogen-high': {
              displayName: 'Gemini 4 Hydrogen (High)',
              model: 'MODEL_PLACEHOLDER_M525',
              maxTokens: 1048576,
              modelExperiments: {
                experiments: {
                  CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
                    stringValue: JSON.stringify({ max_token_limit: '512000' })
                  }
                }
              }
            },
            'gemini-3.8-flash-high': {
              displayName: 'Gemini 3.8 Flash (High)',
              model: 'MODEL_PLACEHOLDER_M318',
              maxTokens: 1048576,
              modelExperiments: {
                experiments: {
                  CASCADE_USE_EXPERIMENT_CHECKPOINTER: {
                    stringValue: JSON.stringify({ max_token_limit: '150000' })
                  }
                }
              }
            },
            'gemini-3.1-flash-image': {
              displayName: 'Gemini 3.1 Flash Image',
              model: 'MODEL_PLACEHOLDER_M21',
              maxTokens: 65536
            }
          }
        }
      });

      expect(
        extractCheckpointerContextLimit({
          maxTokens: 1048576,
          modelExperiments: {
            experiments: {
              CASCADE_USE_EXPERIMENT_CHECKPOINTER: { stringValue: '{"max_token_limit":"512000"}' }
            }
          }
        })
      ).toBe(512000);
      expect(extractCheckpointerContextLimit({ maxTokens: 65536 })).toBe(65536);

      const db = new DatabaseSync(dbPath);
      db.exec(`
        CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER);
        CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      `);
      db.prepare('INSERT INTO steps (idx, step_type) VALUES (?, ?)').run(0, 14);
      db.prepare('INSERT INTO steps (idx, step_type) VALUES (?, ?)').run(1, 15);
      db.prepare('INSERT INTO steps (idx, step_type) VALUES (?, ?)').run(2, 15);
      db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(
        0,
        buildGenMetadataBlob({
          inTok: 2000,
          outTok: 500,
          cacheRead: 18000,
          thinkTok: 200,
          respTok: 300,
          ttftSec: 1,
          streamSec: 2,
          ctxLimit: 512000,
          modelId: 'gemini-4-hydrogen',
          modelEnum: 'MODEL_PLACEHOLDER_M525',
          modelName: 'Gemini 4 Hydrogen (High)'
        })
      );
      db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(
        1,
        buildGenMetadataBlob({
          inTok: 6000,
          outTok: 1200,
          cacheRead: 122000,
          thinkTok: 700,
          respTok: 500,
          ttftSec: 2,
          streamSec: 4,
          ctxLimit: 512000,
          modelId: 'gemini-4-hydrogen',
          modelEnum: 'MODEL_PLACEHOLDER_M525',
          modelName: 'Gemini 4 Hydrogen (High)'
        })
      );
      db.close();

      const enCfg = normalizeAuraConfig({ language: 'default' });
      const enPayload = parseConversationMetrics(cascadeId, tmpDir, enCfg, { registry });
      expect(enPayload?.hasData).toBe(true);
      expect(enPayload?.displayTps).toBe(200);
      expect(enPayload?.ctxPct).toBe(25);
      // Left inline telemetry uses E2E TPS + single activity icon + compact English labels
      expect(enPayload?.inlineHtml).toContain('ag-pill-seg');
      expect(enPayload?.inlineHtml).toContain('ag-pill-ico-main');
      expect((enPayload?.inlineHtml?.match(/<svg /g) ?? []).length).toBe(1);
      expect(enPayload?.inlineHtml).toContain('>200<');
      expect(enPayload?.inlineHtml).toContain('TTFT');
      expect(enPayload?.inlineHtml).toContain('Out');
      expect(enPayload?.inlineHtml).not.toContain('·');
      expect(enPayload?.inlineHtml).not.toContain('ag-pill-dot');
      expect(enPayload?.inlineHtml).not.toContain('ag-pill-ring');
      // Right context trigger holds donut ring + %
      expect(enPayload?.contextInlineHtml).toContain('ag-pill-ring');
      expect(enPayload?.contextInlineHtml).toContain('25%');
      // Unified-background Swiss E2E Telemetry Popover Card with SVG bar chart
      expect(enPayload?.tooltipHtml).toContain('ag-pop-hdr');
      expect(enPayload?.tooltipHtml).toContain('ag-pop-speed');
      expect(enPayload?.tooltipHtml).toContain('200.0');
      expect(enPayload?.tooltipHtml).toContain('E2E t/s');
      expect(enPayload?.tooltipHtml).toContain('Cache 95.3%');
      expect(enPayload?.tooltipHtml).toContain('ag-pop-timeline');
      expect(enPayload?.tooltipHtml).toContain('ag-pop-timebar');
      expect(enPayload?.tooltipHtml).toContain('TTFT');
      expect(enPayload?.tooltipHtml).toContain('Total');
      expect(enPayload?.tooltipHtml).toContain('Last 2 · Out');
      expect(enPayload?.tooltipHtml).toContain('ag-pop-svg-chart');
      expect(enPayload?.tooltipHtml).toContain('ag-pop-svg-col');
      expect(enPayload?.tooltipHtml).toContain('ag-pop-svg-hit');
      expect(enPayload?.tooltipHtml).toContain('ag-pop-svg-bar');
      expect(enPayload?.tooltipHtml).toContain('#2 &lt;b&gt;1.2k&lt;/b&gt; · 95%');
      expect(enPayload?.tooltipHtml).toContain('1 turn · 2 calls');
      expect(enPayload?.tooltipHtml).toContain('ag-pop-cost');
      expect(enPayload?.tooltipHtml).toContain('$');
      expect(enPayload?.tooltipHtml).toContain('data-ag-tt-action="open-web"');
      expect(enPayload?.tooltipHtml).not.toContain('ag-pop-flows');
      expect(enPayload?.tooltipHtml).not.toContain('ag-flow-bar');
      expect(enPayload?.tooltipHtml).not.toContain('ag-pop-footer');
      expect(enPayload?.tooltipHtml).not.toContain('ag-pop-sep');
      expect(enPayload?.tooltipHtml).not.toContain('<line');
      expect(enPayload?.tooltipHtml).not.toContain('data-ag-tt-action="open-settings"');
      expect(enPayload?.tooltipHtml).not.toContain('ag-ctx-bar');
      expect(enPayload?.tooltipHtml).not.toMatch(/[\u4e00-\u9fa5]/);
      // Distinct Compact Context Popover Card (Claude Code Desktop style)
      expect(enPayload?.contextTooltipHtml).toContain('ag-ctx-head');
      expect(enPayload?.contextTooltipHtml).toContain('Context window');
      expect(enPayload?.contextTooltipHtml).toContain('data-ag-tt-action="toggle-overview"');
      expect(enPayload?.contextTooltipHtml).toMatch(
        /<button[^>]*data-ag-tt-action="toggle-overview"[^>]*><svg[^>]*class="ag-ctx-expand-ico"/
      );
      expect(enPayload?.contextTooltipHtml).toContain('128k / 512k');
      expect(enPayload?.contextTooltipHtml).toContain('(25%)');
      expect(enPayload?.contextTooltipHtml).toContain('ag-ctx-bar');
      expect(enPayload?.contextTooltipHtml).toContain('ag-ctx-rows');
      expect(enPayload?.contextTooltipHtml).toContain('ag-ctx-meta');
      expect(enPayload?.contextTooltipHtml).toContain('Used');
      expect(enPayload?.contextTooltipHtml).toContain('Free');
      expect(enPayload?.contextTooltipHtml).toContain('384k');
      expect(enPayload?.contextTooltipHtml).toContain('+108k');
      expect(enPayload?.contextTooltipHtml).toContain('Cache');
      expect(enPayload?.contextTooltipHtml).not.toContain('data-ag-tt-action="open-web"');
      expect(enPayload?.contextTooltipHtml).not.toContain('data-ag-tt-action="open-settings"');
      expect(enPayload?.contextTooltipHtml).not.toContain('ag-ctx-panel');
      expect(enPayload?.contextTooltipHtml).not.toMatch(/[\u4e00-\u9fa5]/);

      // Same DB signature, switched to zh-CN: inline capsule keeps compact English TTFT/Out while popovers localize
      const zhCfg = normalizeAuraConfig({ language: 'zh-CN' });
      const zhPayload = parseConversationMetrics(cascadeId, tmpDir, zhCfg, { registry });
      expect(zhPayload?.inlineHtml).toContain('TTFT');
      expect(zhPayload?.inlineHtml).toContain('Out');
      expect(zhPayload?.tooltipHtml).toContain('Cache 95.3%');
      expect(zhPayload?.tooltipHtml).toContain('首字');
      expect(zhPayload?.tooltipHtml).toContain('总计');
      expect(zhPayload?.tooltipHtml).toContain('近 2 步 · 输出');
      expect(zhPayload?.tooltipHtml).toContain('1 轮 · 2 调用');
      expect(zhPayload?.tooltipHtml).toContain('前往 Web 端查看会话');
      expect(zhPayload?.tooltipHtml).not.toContain('data-ag-tt-action="open-settings"');
      expect(zhPayload?.contextTooltipHtml).toContain('上下文窗口');
      expect(zhPayload?.contextTooltipHtml).toContain('剩余');
      expect(zhPayload?.contextTooltipHtml).toContain('384k');
      expect(zhPayload?.contextTooltipHtml).toContain('data-ag-tt-action="toggle-overview"');

      // Same DB signature, user switches active model in UI (even with trailing New badge): must recalculate percentage and ring class
      const switchedPayload = parseConversationMetrics(cascadeId, tmpDir, enCfg, {
        activeModel: 'Gemini 3.8 Flash (High) New',
        registry
      });
      expect(switchedPayload?.ctxPct).toBe(85);
      expect(switchedPayload?.contextInlineHtml).toContain('85%');
      expect(switchedPayload?.contextInlineHtml).toContain('ag-ctx-warn');
      expect(switchedPayload?.contextTooltipHtml).toContain('128k / 150k');
      expect(switchedPayload?.contextTooltipHtml).toContain('ag-ctx-warn');

      // Offline fallback: empty registry must still read f1.9.10.4 (512000) from gen_metadata
      const emptyRegistry = new ModelPricingRegistry(tmpDir, { skipBackgroundFetch: true });
      const offlinePayload = parseConversationMetrics(cascadeId, tmpDir, enCfg, {
        registry: emptyRegistry
      });
      expect(offlinePayload?.ctxPct).toBe(25);
      expect(offlinePayload?.contextInlineHtml).toContain('25%');
      expect(offlinePayload?.contextTooltipHtml).toContain('128k / 512k');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('renders left telemetry card and merges context pct + custom popover panel into native indicator', async () => {
    const { normalizeAuraConfig } = await import('../src/shared/config-schema');
    const { initMetricsCapsule } = await import('../src/injection/metrics-pill');
    const { agGlobal } = await import('../src/injection/types');

    const globals = globalThis as Record<string, unknown>;
    const origWindow = globals.window;
    const origDocument = globals.document;
    const origHistory = globals.history;
    const HTMLElementOrig = globals.HTMLElement;
    const origLastMetrics = agGlobal.__ag_last_metrics;
    const origHookInstalled = agGlobal.__ag_history_hook_installed;
    agGlobal.__ag_history_hook_installed = false;
    globals.history = { pushState: () => {}, replaceState: () => {} };

    const metricsTrigger = new MockElement({
      id: 'ag-live-metrics-pill',
      offsetWidth: 110,
      offsetHeight: 24,
      rect: { left: 16, right: 126, top: 520, bottom: 544, width: 110, height: 24 }
    });
    metricsTrigger.appendChild(new MockElement({ id: 'ag-live-metrics-text' }));

    let nativeBtnClicks = 0;
    const nativeContextBtn = new MockElement({
      tagName: 'BUTTON',
      attrs: {
        'data-testid': 'context-usage-indicator',
        'aria-label': 'Context window 5% full',
        'aria-expanded': 'true'
      },
      offsetWidth: 28,
      offsetHeight: 28,
      onClick: () => {
        nativeBtnClicks += 1;
        nativeContextBtn.setAttribute('aria-expanded', 'false');
      }
    });
    const nativeSvg = new MockElement({ tagName: 'SVG' });
    nativeContextBtn.appendChild(nativeSvg);

    let overviewClicks = 0;
    const overviewToggleBtn = new MockElement({
      tagName: 'BUTTON',
      offsetWidth: 28,
      offsetHeight: 28,
      attrs: { 'data-testid': 'toggle-overview-panel', 'aria-label': 'Toggle Overview Panel' },
      onClick: () => {
        overviewClicks += 1;
      }
    });

    const popoverScroll = new MockElement({ tagName: 'DIV' });
    const nativeContextPanel = new MockElement({
      tagName: 'DIV',
      attrs: { 'data-testid': 'context-usage-panel' }
    });
    const nativeQuotaSection = new MockElement({ tagName: 'DIV' });
    popoverScroll.appendChild(nativeContextPanel);
    popoverScroll.appendChild(nativeQuotaSection);

    const doc = new MockDocument([
      new MockElement({
        tagName: 'DIV',
        attrs: {
          'data-testid': 'conversation-row-sidebar',
          'data-selected': 'true',
          'data-cascade-id': '33333333-3333-3333-3333-333333333333'
        }
      }),
      metricsTrigger,
      overviewToggleBtn,
      popoverScroll
    ]);
    const inputBox = new MockElement({ id: 'antigravity.agentSidePanelInputBox' });
    const footerRow = new MockElement({
      tagName: 'DIV',
      classes: ['flex', 'w-full', 'items-center', 'justify-between']
    });
    const leftGroup = new MockElement({ tagName: 'DIV' });
    const rightGroup = new MockElement({ tagName: 'DIV' });
    const sendBtn = new MockElement({ attrs: { 'data-testid': 'send-button' } });
    rightGroup.appendChild(nativeContextBtn);
    rightGroup.appendChild(sendBtn);
    footerRow.appendChild(leftGroup);
    footerRow.appendChild(rightGroup);
    inputBox.appendChild(footerRow);
    (inputBox as unknown as { querySelectorAll: (s: string) => MockElement[] }).querySelectorAll = (sel: string) =>
      sel.includes('justify-between') ? [footerRow] : [];
    footerRow.querySelector = (sel: string) => (sel.includes('send-button') ? sendBtn : null);
    doc.elements.push(inputBox);

    globals.HTMLElement = MockElement;
    globals.document = doc;
    globals.window = {
      innerWidth: 600,
      innerHeight: 600,
      location: {
        href: 'https://127.0.0.1:54417/c/33333333-3333-3333-3333-333333333333',
        pathname: '/c/33333333-3333-3333-3333-333333333333',
        search: '',
        hash: ''
      },
      addEventListener: () => {},
      getComputedStyle: () => ({ display: 'inline-flex', visibility: 'visible', position: 'relative' })
    };

    try {
      initMetricsCapsule(true, normalizeAuraConfig({}).selectors, 'default');
      // Fallback reads percentage from native aria-label before telemetry payload arrives
      const fallbackPctEl = doc.getElementById('ag-native-context-pct');
      expect(fallbackPctEl?.textContent).toBe('5%');
      expect(nativeContextBtn.getAttribute('data-ag-ctx-tone')).toBe('ok');

      agGlobal.__ag_render_metrics?.({
        cascadeId: '33333333-3333-3333-3333-333333333333',
        hasData: true,
        ctxPct: 82,
        inlineHtml: '<span>METRICS</span>',
        tooltipHtml: '<div>TELEMETRY CARD</div>',
        contextTooltipHtml: '<div class="ag-ctx-head"><button data-ag-tt-action="toggle-overview">Overview</button></div>'
      });

      expect(metricsTrigger.parentElement).toBe(leftGroup);
      expect(metricsTrigger.style.display).toBe('inline-flex');
      expect(metricsTrigger.onmouseenter).toBeNull();
      expect(doc.getElementById('ag-live-context-pill')).toBeNull();

      // Native button updated with telemetry ctxPct & tone
      const pctEl = doc.getElementById('ag-native-context-pct');
      expect(pctEl?.parentElement).toBe(nativeContextBtn);
      expect(pctEl?.textContent).toBe('82%');
      expect(nativeContextBtn.getAttribute('data-ag-ctx-tone')).toBe('warn');

      // Native popover's Context Window section gets custom panel mounted right before [data-testid="context-usage-panel"]
      const customPanel = doc.getElementById('ag-native-context-panel');
      expect(customPanel).not.toBeNull();
      expect(customPanel?.parentElement).toBe(popoverScroll);
      expect(customPanel?.nextElementSibling).toBe(nativeContextPanel);
      expect(customPanel?.innerHTML).toContain('data-ag-tt-action="toggle-overview"');

      // Clicking toggle-overview inside custom panel closes native popover & toggles Overview panel
      const toggleBtnAction = new MockElement({
        tagName: 'BUTTON',
        attrs: { 'data-ag-tt-action': 'toggle-overview' }
      });
      (toggleBtnAction as unknown as { closest: (s: string) => MockElement | null }).closest = (s: string) =>
        s === '[data-ag-tt-action]' ? toggleBtnAction : null;
      customPanel?.onclick?.({
        target: toggleBtnAction as unknown as EventTarget,
        stopPropagation: () => {}
      } as unknown as MouseEvent);
      expect(nativeBtnClicks).toBe(1);
      expect(overviewClicks).toBe(1);

      // Click left trigger opens Telemetry card
      metricsTrigger.click();
      const tt = doc.getElementById('ag-live-metrics-tooltip');
      expect(tt?.getAttribute('data-visible')).toBe('1');
      expect(tt?.getAttribute('data-ag-card')).toBe('metrics');
      expect(tt?.getAttribute('data-align')).toBe('left');
      expect(tt?.innerHTML).toBe('<div>TELEMETRY CARD</div>');
      expect(tt?.style.left).toBe('16px');
      expect(metricsTrigger.getAttribute('data-ag-open')).toBe('true');

      // Pointerdown outside card & triggers dismisses open telemetry card
      const outsideTarget = new MockElement({ tagName: 'MAIN' });
      (outsideTarget as unknown as { closest: () => null }).closest = () => null;
      doc.dispatchEvent('pointerdown', { target: outsideTarget });
      expect(tt?.hasAttribute('data-visible')).toBe(false);
    } finally {
      agGlobal.__ag_last_metrics = origLastMetrics;
      agGlobal.__ag_history_hook_installed = origHookInstalled;
      if (HTMLElementOrig === undefined) delete globals.HTMLElement;
      else globals.HTMLElement = HTMLElementOrig;
      if (origHistory === undefined) delete globals.history;
      else globals.history = origHistory;
      if (origWindow === undefined) delete globals.window;
      else globals.window = origWindow;
      if (origDocument === undefined) delete globals.document;
      else globals.document = origDocument;
      if (agGlobal.__ag_metrics_route_watcher) {
        clearInterval(agGlobal.__ag_metrics_route_watcher);
        agGlobal.__ag_metrics_route_watcher = null;
      }
    }
  });

  test('toggleOverviewPanel clicks toggle-overview-panel without touching sidecar toggle-aux-sidebar', async () => {
    const { toggleOverviewPanel } = await import('../src/injection/metrics-pill');
    const globals = globalThis as Record<string, unknown>;
    const origWindow = globals.window;
    const origDocument = globals.document;
    let overviewClicks = 0;
    let auxClicks = 0;

    const overviewToggleBtn = new MockElement({
      tagName: 'BUTTON',
      offsetWidth: 28,
      offsetHeight: 28,
      attrs: { 'data-testid': 'toggle-overview-panel', 'aria-label': 'Toggle Overview Panel' }
    });
    overviewToggleBtn.onclick = () => {
      overviewClicks++;
    };
    const auxToggleBtn = new MockElement({
      tagName: 'BUTTON',
      offsetWidth: 28,
      offsetHeight: 28,
      attrs: { 'data-testid': 'toggle-aux-sidebar', 'aria-label': 'Toggle Side Panel' }
    });
    auxToggleBtn.onclick = () => {
      auxClicks++;
    };
    globals.window = {
      getComputedStyle: () => ({ display: 'inline-flex', visibility: 'visible', position: 'relative' })
    };
    globals.document = new MockDocument([auxToggleBtn, overviewToggleBtn]);

    try {
      toggleOverviewPanel();
      expect(overviewClicks).toBe(1);
      expect(auxClicks).toBe(0);
    } finally {
      if (origWindow === undefined) delete globals.window;
      else globals.window = origWindow;
      if (origDocument === undefined) delete globals.document;
      else globals.document = origDocument;
    }
  });

  test('ensureLatestMetricsParser dynamically reloads updated metrics-capsule module from disk', async () => {
    const { ensureLatestMetricsParser } = await import('../src/server/cdp-client');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-hotmod-test-'));
    const modPath = path.join(tmpDir, 'metrics-capsule.mjs');
    try {
      fs.writeFileSync(
        modPath,
        'export function parseConversationMetrics(id) { return { cascadeId: id, hasData: true, inlineHtml: "v1" }; }\n',
        'utf8'
      );
      expect(await ensureLatestMetricsParser(modPath)).toBe(true);
      expect(await ensureLatestMetricsParser(modPath)).toBe(false);

      // Bump mtime + content to verify cache-busted ESM re-import
      const nextTime = new Date(Date.now() + 2000);
      fs.writeFileSync(
        modPath,
        'export function parseConversationMetrics(id) { return { cascadeId: id, hasData: true, inlineHtml: "v2-updated" }; }\n',
        'utf8'
      );
      fs.utimesSync(modPath, nextTime, nextTime);
      expect(await ensureLatestMetricsParser(modPath)).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('refreshes context window immediately after /compact (step_type = 23) before next gen_metadata', async () => {
    const { normalizeAuraConfig } = await import('../src/shared/config-schema');
    const { ModelPricingRegistry } = await import('../src/shared/pricing');
    const { parseConversationMetrics } = await import('../src/server/metrics-capsule');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-compact-test-'));
    const cascadeId = '44444444-4444-4444-4444-444444444444';
    const dbPath = path.join(tmpDir, `${cascadeId}.db`);

    const buildGenWithBreakdown = (opts: {
      stepIdx: number;
      inTok: number;
      cacheRead: number;
      outTok: number;
      sysTok: number;
      chatTok: number;
      ctxLimit: number;
    }): Buffer => {
      const usage = Buffer.concat([
        encodeFieldVarint(2, opts.inTok),
        encodeFieldVarint(3, opts.outTok),
        encodeFieldVarint(5, opts.cacheRead)
      ]);
      const catSys = Buffer.concat([
        encodeFieldBytes(1, 'System Prompt'),
        encodeFieldVarint(2, 1),
        encodeFieldVarint(4, opts.sysTok)
      ]);
      const catChat = Buffer.concat([
        encodeFieldBytes(1, 'Chat Messages'),
        encodeFieldVarint(2, 7),
        encodeFieldVarint(4, opts.chatTok)
      ]);
      const breakdown = Buffer.concat([
        encodeFieldBytes(1, catSys),
        encodeFieldBytes(1, catChat)
      ]);
      const budget = Buffer.concat([
        encodeFieldVarint(1, opts.sysTok + opts.chatTok),
        encodeFieldBytes(3, breakdown),
        encodeFieldVarint(4, opts.ctxLimit)
      ]);
      const envelope = encodeFieldBytes(10, budget);
      const chat = Buffer.concat([
        encodeFieldBytes(4, usage),
        encodeFieldBytes(9, envelope),
        encodeFieldBytes(11, encodeFieldVarint(1, 1)),
        encodeFieldBytes(12, encodeFieldVarint(1, 2)),
        encodeFieldBytes(19, 'gemini-4-hydrogen'),
        encodeFieldBytes(21, 'Gemini 4 Hydrogen (High)')
      ]);
      return Buffer.concat([encodeFieldBytes(1, chat), encodeFieldBytes(2, encodeVarint(opts.stepIdx))]);
    };

    try {
      const registry = new ModelPricingRegistry(tmpDir, { skipBackgroundFetch: true });
      const cfg = normalizeAuraConfig({ language: 'default' });
      const db = new DatabaseSync(dbPath);
      db.exec(`
        CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, metadata BLOB, step_payload BLOB);
        CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      `);
      db.prepare('INSERT INTO steps (idx, step_type) VALUES (?, ?)').run(0, 14);
      db.prepare('INSERT INTO steps (idx, step_type) VALUES (?, ?)').run(1, 15);
      db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(
        0,
        buildGenWithBreakdown({
          stepIdx: 1,
          inTok: 4000,
          cacheRead: 496000,
          outTok: 1200,
          sysTok: 35000,
          chatTok: 465000,
          ctxLimit: 512000
        })
      );
      db.close();

      const beforeCompact = parseConversationMetrics(cascadeId, tmpDir, cfg, { registry });
      expect(beforeCompact?.hasData).toBe(true);
      expect(beforeCompact?.ctxTok).toBe(500000);
      expect(beforeCompact?.ctxPct).toBe(98);
      expect(beforeCompact?.contextInlineHtml).toContain('98%');
      expect(beforeCompact?.contextTooltipHtml).toContain('Instructions &amp; rules');
      expect(beforeCompact?.contextTooltipHtml).toContain('Conversation');
      expect(beforeCompact?.contextTooltipHtml).toContain('Free');
      expect(beforeCompact?.contextTooltipHtml).not.toContain('System prompt');

      // User runs /compact: step_type 14 (/compact) + step_type 23 (compaction checkpoint), no new gen_metadata yet
      const compactMeta = encodeFieldBytes(9, encodeFieldVarint(3, 4200));
      const compactF30 = Buffer.concat([
        encodeFieldBytes(5, '<summary>Compacted context</summary>'),
        encodeFieldBytes(30, 'Recent user message retained')
      ]);
      const compactPayload = Buffer.concat([
        encodeFieldVarint(1, 23),
        encodeFieldBytes(30, compactF30)
      ]);
      const db2 = new DatabaseSync(dbPath);
      db2.prepare('INSERT INTO steps (idx, step_type) VALUES (?, ?)').run(2, 14);
      db2.prepare('INSERT INTO steps (idx, step_type, metadata, step_payload) VALUES (?, ?, ?, ?)').run(
        3,
        23,
        compactMeta,
        compactPayload
      );
      db2.close();
      // Ensure mtime changes on fast filesystems
      const bump = new Date(Date.now() + 2000);
      fs.utimesSync(dbPath, bump, bump);

      const afterCompact = parseConversationMetrics(cascadeId, tmpDir, cfg, { registry });
      expect(afterCompact?.hasData).toBe(true);
      expect(afterCompact?.ctxTok).toBeLessThan(50000);
      expect(afterCompact?.ctxPct).toBeLessThan(15);
      expect(afterCompact?.contextInlineHtml).not.toContain('98%');
      expect(afterCompact?.contextTooltipHtml).toContain('is-down');
      expect(afterCompact?.contextBreakdown?.usedTokens).toBe(afterCompact?.ctxTok);

      // Subsequent turn arrives with real gen_metadata after compaction step (idx 4 > 3)
      const db3 = new DatabaseSync(dbPath);
      db3.prepare('INSERT INTO steps (idx, step_type) VALUES (?, ?)').run(4, 15);
      db3.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(
        1,
        buildGenWithBreakdown({
          stepIdx: 4,
          inTok: 31000,
          cacheRead: 0,
          outTok: 500,
          sysTok: 35000,
          chatTok: 5000,
          ctxLimit: 512000
        })
      );
      db3.close();
      const bump2 = new Date(Date.now() + 4000);
      fs.utimesSync(dbPath, bump2, bump2);

      const nextTurn = parseConversationMetrics(cascadeId, tmpDir, cfg, { registry });
      expect(nextTurn?.ctxTok).toBe(31000);
      expect(nextTurn?.ctxPct).toBe(6);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test('renders pending placeholder immediately for active conversation before first gen_metadata and transitions smoothly', async () => {
    const { normalizeAuraConfig } = await import('../src/shared/config-schema');
    const { initMetricsCapsule } = await import('../src/injection/metrics-pill');
    const { agGlobal } = await import('../src/injection/types');

    const globals = globalThis as Record<string, unknown>;
    const origWindow = globals.window;
    const origDocument = globals.document;
    const origHistory = globals.history;
    const HTMLElementOrig = globals.HTMLElement;
    const origLastMetrics = agGlobal.__ag_last_metrics;
    const origHookInstalled = agGlobal.__ag_history_hook_installed;
    agGlobal.__ag_history_hook_installed = false;
    globals.history = { pushState: () => {}, replaceState: () => {} };

    const metricsTrigger = new MockElement({
      id: 'ag-live-metrics-pill',
      offsetWidth: 84,
      offsetHeight: 24
    });
    metricsTrigger.appendChild(new MockElement({ id: 'ag-live-metrics-text' }));

    const permBtn = new MockElement({
      tagName: 'BUTTON',
      attrs: { 'data-testid': 'permissions-selector-trigger' }
    });
    const nativeContextBtn = new MockElement({
      tagName: 'BUTTON',
      attrs: { 'data-testid': 'context-usage-indicator', 'aria-label': 'Context window 4% full' },
      offsetWidth: 28,
      offsetHeight: 28
    });

    const row = new MockElement({
      tagName: 'DIV',
      attrs: {
        'data-testid': 'conversation-row-sidebar',
        'data-selected': 'true',
        'data-cascade-id': '55555555-5555-5555-5555-555555555555'
      }
    });
    const doc = new MockDocument([row, metricsTrigger]);
    const inputBox = new MockElement({ id: 'antigravity.agentSidePanelInputBox' });
    const footerRow = new MockElement({
      tagName: 'DIV',
      classes: ['flex', 'w-full', 'items-center', 'justify-between']
    });
    const leftGroup = new MockElement({ tagName: 'DIV' });
    const rightGroup = new MockElement({ tagName: 'DIV' });
    const sendBtn = new MockElement({ attrs: { 'data-testid': 'send-button' } });
    rightGroup.appendChild(permBtn);
    rightGroup.appendChild(sendBtn);
    footerRow.appendChild(leftGroup);
    footerRow.appendChild(rightGroup);
    inputBox.appendChild(footerRow);
    (inputBox as unknown as { querySelectorAll: (s: string) => MockElement[] }).querySelectorAll = (sel: string) =>
      sel.includes('justify-between') ? [footerRow] : [];
    footerRow.querySelector = (sel: string) => (sel.includes('send-button') ? sendBtn : null);
    doc.elements.push(inputBox);

    globals.HTMLElement = MockElement;
    globals.document = doc;
    globals.window = {
      innerWidth: 600,
      innerHeight: 600,
      location: {
        href: 'https://127.0.0.1:54417/c/55555555-5555-5555-5555-555555555555',
        pathname: '/c/55555555-5555-5555-5555-555555555555',
        search: '',
        hash: ''
      },
      addEventListener: () => {},
      getComputedStyle: () => ({ display: 'inline-flex', visibility: 'visible', position: 'relative' })
    };

    try {
      initMetricsCapsule(true, normalizeAuraConfig({}).selectors, 'default');
      // Immediately visible in pending state on both left telemetry and right context slot before native indicator mounts
      expect(metricsTrigger.style.display).toBe('inline-flex');
      expect(metricsTrigger.getAttribute('data-ag-state')).toBe('pending');
      const pendingCtxPill = doc.getElementById('ag-context-pending-pill');
      expect(pendingCtxPill).not.toBeNull();
      expect(pendingCtxPill?.parentElement).toBe(rightGroup);
      expect(pendingCtxPill?.getAttribute('data-ag-state')).toBe('pending');
      expect(pendingCtxPill?.innerHTML).toContain('0%');

      // Clicking pending trigger must not pop up an empty tooltip
      metricsTrigger.click();
      const tt = doc.getElementById('ag-live-metrics-tooltip');
      expect(tt?.hasAttribute('data-visible')).toBe(false);

      // Once native context indicator mounts, hand off seamlessly from pending placeholder to native button
      rightGroup.insertBefore(nativeContextBtn, sendBtn);
      agGlobal.__ag_check_route_fn?.();
      expect(doc.getElementById('ag-context-pending-pill')).toBeNull();
      expect(doc.getElementById('ag-native-context-pct')?.textContent).toBe('4%');

      // Once live data arrives, smoothly transitions to ready
      agGlobal.__ag_render_metrics?.({
        cascadeId: '55555555-5555-5555-5555-555555555555',
        hasData: true,
        ctxPct: 12,
        inlineHtml: '<span>95 t/s</span>',
        tooltipHtml: '<div>READY</div>',
        contextTooltipHtml: '<div>CTX</div>'
      });
      expect(metricsTrigger.getAttribute('data-ag-state')).toBe('ready');
      expect(doc.getElementById('ag-native-context-pct')?.textContent).toBe('12%');

      // Leaving conversation hides pills cleanly
      row.setAttribute('data-selected', 'false');
      (globals.window as { location: { pathname: string } }).location.pathname = '/';
      agGlobal.__ag_check_route_fn?.();
      expect(metricsTrigger.style.display).toBe('none');
      expect(doc.getElementById('ag-context-pending-pill')).toBeNull();
    } finally {
      agGlobal.__ag_last_metrics = origLastMetrics;
      agGlobal.__ag_history_hook_installed = origHookInstalled;
      if (HTMLElementOrig === undefined) delete globals.HTMLElement;
      else globals.HTMLElement = HTMLElementOrig;
      if (origHistory === undefined) delete globals.history;
      else globals.history = origHistory;
      if (origWindow === undefined) delete globals.window;
      else globals.window = origWindow;
      if (origDocument === undefined) delete globals.document;
      else globals.document = origDocument;
      if (agGlobal.__ag_metrics_route_watcher) {
        clearInterval(agGlobal.__ag_metrics_route_watcher);
        agGlobal.__ag_metrics_route_watcher = null;
      }
    }
  });
});
