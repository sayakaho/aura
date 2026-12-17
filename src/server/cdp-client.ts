import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ModelPricingRegistry } from '../shared/pricing';
import type {
  AccountSwitchTarget,
  AuraConfig,
  LiveMetricsPayload,
  TitlebarQuickActionsConfig
} from '../types';
import { syncAccountsWithFreshQuota } from './account-quota';
import type { AccountVault } from './account-vault';
import type { GlobalAnalyticsEngine } from './analytics-engine';
import {
  getBundleSnapshot,
  rebuildBundleIfNeeded,
  resolveThemeAttrs,
  resolveTypographyVars
} from './config-bundle';
import { parseConversationMetrics as staticParseConversationMetrics } from './metrics-capsule';
import {
  CONVERSATIONS_DIR,
  getFileMtimeSig,
  HERE,
  resolveAntigravityAppSupportDir,
  UUID_RE
} from './paths';
import { getDbSignature, hasSqlite } from './sqlite-proto';

let loadedMetricsModSig = '';
let loadedMetricsParserRevision = 0;
let activeParseConversationMetrics = staticParseConversationMetrics;

export async function ensureLatestMetricsParser(
  modPath = path.join(HERE, 'metrics-capsule.mjs')
): Promise<boolean> {
  const sig = getFileMtimeSig(modPath);
  if (sig === '0:0' || sig === loadedMetricsModSig) {
    return false;
  }
  try {
    const mod = (await import(
      `${pathToFileURL(modPath).href}?v=${encodeURIComponent(sig)}`
    )) as { parseConversationMetrics?: typeof staticParseConversationMetrics };
    if (typeof mod?.parseConversationMetrics === 'function') {
      activeParseConversationMetrics = mod.parseConversationMetrics;
      loadedMetricsModSig = sig;
      loadedMetricsParserRevision += 1;
      return true;
    }
  } catch (err) {
    console.warn('[Sidecar Engine] Failed to hot-load metrics-capsule.mjs:', err);
  }
  return false;
}

interface CdpTargetDescriptor {
  id: string;
  type?: string;
  title?: string;
  url?: string;
  webSocketDebuggerUrl?: string;
}

interface AttachedTargetEntry {
  id: string;
  title: string;
  url: string;
  ws: WebSocket;
  lastInjectCheckMs: number;
  getActiveCascadeId: () => string;
  send: (method: string, params?: Record<string, unknown>) => Promise<any>;
  registerNewDocScript: (source: string) => Promise<void>;
  inject: () => Promise<boolean>;
  checkAndInject: () => Promise<void>;
  syncMetricsForSession: (force?: boolean) => Promise<void>;
}

export function resolvePortFilePath(): string {
  if (
    process.env.AGY_BROWSER_ACTIVE_PORT_FILE &&
    fs.existsSync(process.env.AGY_BROWSER_ACTIVE_PORT_FILE)
  ) {
    return process.env.AGY_BROWSER_ACTIVE_PORT_FILE;
  }
  return path.join(resolveAntigravityAppSupportDir(), 'DevToolsActivePort');
}

function readPort(): number {
  if (process.env.AGY_BROWSER_WS_URL) {
    try {
      const u = new URL(process.env.AGY_BROWSER_WS_URL);
      const port = parseInt(u.port, 10);
      if (Number.isFinite(port) && port > 0) return port;
    } catch {}
  }
  try {
    const portFile = resolvePortFilePath();
    if (fs.existsSync(portFile)) {
      const raw = fs.readFileSync(portFile, 'utf8').trim();
      const lines = raw.split(/\r?\n/);
      const port = parseInt(lines[0], 10);
      if (Number.isFinite(port) && port > 0) return port;
    }
  } catch {}
  return 9222;
}

function fetchTargets(port: number): Promise<CdpTargetDescriptor[]> {
  return new Promise((resolve) => {
    const req = http.get(
      { host: '127.0.0.1', port, path: '/json/list', timeout: 1500 },
      (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            resolve(Array.isArray(parsed) ? (parsed as CdpTargetDescriptor[]) : []);
          } catch {
            resolve([]);
          }
        });
      }
    );
    req.on('error', () => resolve([]));
    req.on('timeout', () => {
      req.destroy();
      resolve([]);
    });
  });
}

export interface CdpManagerOptions {
  accountVault?: AccountVault;
  analyticsEngine?: GlobalAnalyticsEngine;
  onAccountSwitchRequest?: (
    email: string,
    target?: AccountSwitchTarget
  ) => Promise<{ reloaded?: boolean } | void> | { reloaded?: boolean } | void;
  onSessionDbChange?: (cascadeId: string, sig: string) => void;
  onOpenWebConsole?: (opts?: { tab?: string; conversationId?: string }) => Promise<void> | void;
  onBridgeAction?: (payload: Record<string, unknown>) => Promise<unknown> | unknown;
}

export async function checkAndTriggerEarlyBootReload(
  targetId: string,
  enabled: boolean,
  autoReloadedTargets: Set<string>,
  send: (method: string, params?: Record<string, unknown>) => Promise<any>
): Promise<boolean> {
  if (!enabled || autoReloadedTargets.has(targetId)) {
    return false;
  }
  try {
    const reloadCheck = await send('Runtime.evaluate', {
      expression: `(function(){
        if (!window.__ag_early_boot_missed) return false;
        try {
          var k = '__ag_early_reload_ts';
          var prev = Number(window.sessionStorage && window.sessionStorage.getItem(k) || '0');
          var now = Date.now();
          if (prev && now - prev < 15000) return false;
          if (window.sessionStorage) window.sessionStorage.setItem(k, String(now));
        } catch {}
        return true;
      })()`,
      returnByValue: true
    });
    const shouldAutoReload =
      reloadCheck?.result?.result?.value === true || reloadCheck?.result?.value === true;
    if (!shouldAutoReload) {
      return false;
    }
    autoReloadedTargets.add(targetId);
    console.log(
      `[Sidecar Engine] Early boot window missed on target ${targetId}; reloading once to activate Lab overrides.`
    );
    await send('Page.reload', { ignoreCache: false });
    return true;
  } catch {
    return false;
  }
}

export class CdpManager {
  private readonly attachedTargets = new Map<string, AttachedTargetEntry>();
  private readonly autoReloadedTargets = new Set<string>();
  private readonly accountVault?: AccountVault;
  private readonly analyticsEngine?: GlobalAnalyticsEngine;
  private readonly onAccountSwitchRequest?: (
    email: string,
    target?: AccountSwitchTarget
  ) => Promise<{ reloaded?: boolean } | void> | { reloaded?: boolean } | void;
  private readonly onSessionDbChange?: (cascadeId: string, sig: string) => void;
  private readonly onOpenWebConsole?: (opts?: {
    tab?: string;
    conversationId?: string;
  }) => Promise<void> | void;
  private readonly onBridgeAction?: (
    payload: Record<string, unknown>
  ) => Promise<unknown> | unknown;
  private lastDetectedPort: number | null = null;
  private lastGlobalActiveCascadeId = '';
  private latestMetrics: LiveMetricsPayload | null = null;
  private isSyncing = false;
  private conversationsWatcher: fs.FSWatcher | null = null;
  private readonly realtimeSyncTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(options?: CdpManagerOptions) {
    this.accountVault = options?.accountVault;
    this.analyticsEngine = options?.analyticsEngine;
    this.onAccountSwitchRequest = options?.onAccountSwitchRequest;
    this.onSessionDbChange = options?.onSessionDbChange;
    this.onOpenWebConsole = options?.onOpenWebConsole;
    this.onBridgeAction = options?.onBridgeAction;
  }

  public getTargetCount(): number {
    return this.attachedTargets.size;
  }

  public getLastDetectedPort(): number | null {
    return this.lastDetectedPort;
  }

  public getLastActiveCascadeId(): string {
    return this.lastGlobalActiveCascadeId;
  }

  public getLatestMetrics(): LiveMetricsPayload | null {
    return this.latestMetrics;
  }

  private broadcastTargets(
    fn: (entry: AttachedTargetEntry, id: string) => Promise<void>,
    targetId?: string
  ): Promise<PromiseSettledResult<void>[]> {
    const tasks: Array<Promise<void>> = [];
    for (const [id, entry] of this.attachedTargets.entries()) {
      if (targetId && id !== targetId) continue;
      tasks.push(fn(entry, id));
    }
    return Promise.allSettled(tasks);
  }

  public async queryHostFonts(): Promise<string[]> {
    const collected: string[] = [];
    await this.broadcastTargets(async (entry) => {
      try {
        const res = await entry.send('Runtime.evaluate', {
          expression: `(async () => {
            if (typeof window.queryLocalFonts !== 'function') return [];
            const fonts = await window.queryLocalFonts();
            return Array.from(new Set(fonts.map(f => f.family))).filter(Boolean);
          })()`,
          awaitPromise: true,
          returnByValue: true
        });
        const cdpFonts = res?.result?.result?.value;
        if (Array.isArray(cdpFonts)) {
          for (const f of cdpFonts) {
            if (typeof f === 'string') collected.push(f);
          }
        }
      } catch {}
    });
    return collected;
  }

  public async applyHotConfig(nextConfig: AuraConfig, bundleChanged: boolean): Promise<void> {
    const snap = getBundleSnapshot();
    const vars = resolveTypographyVars(nextConfig.typography);
    const attrs = resolveThemeAttrs(nextConfig);
    const telemetryEnabled = nextConfig.telemetry.enabled;

    const hotCode = `(function() {
      const vars = ${JSON.stringify(vars)};
      for (const [k, v] of Object.entries(vars)) {
        if (v) document.documentElement.style.setProperty(k, v, 'important');
        else document.documentElement.style.removeProperty(k);
      }
      const attrs = ${JSON.stringify(attrs)};
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined) document.documentElement.removeAttribute(k);
        else document.documentElement.setAttribute(k, v);
      }
      if (typeof window.__ag_sync_color_scheme_fn === 'function') {
        window.__ag_sync_color_scheme_fn();
      }
      const pill = document.getElementById('ag-live-metrics-pill');
      if (pill && !${telemetryEnabled}) {
        pill.style.display = 'none';
      }
      document.getElementById('ag-live-context-pill')?.remove();
      if (!${telemetryEnabled}) {
        document.getElementById('ag-context-pending-pill')?.remove();
        document.getElementById('ag-native-context-pct')?.remove();
        document.getElementById('ag-native-context-panel')?.remove();
        document.querySelector('button[data-testid="context-usage-indicator"]')?.removeAttribute('data-ag-ctx-tone');
      }
      const ovCtx = document.getElementById('ag-overview-context-section');
      if (ovCtx && !${telemetryEnabled}) {
        ovCtx.remove();
      }
      if (typeof window.__ag_sync_titlebar_prefs === 'function') {
        window.__ag_sync_titlebar_prefs(${JSON.stringify(nextConfig.titlebar)});
      }
    })()`;

    await this.broadcastTargets(async (entry) => {
      try {
        await entry.send('Runtime.evaluate', { expression: hotCode, returnByValue: true });
        if (bundleChanged) {
          await entry.registerNewDocScript(snap.injectScript);
          await entry.inject();
        }
        if (telemetryEnabled) {
          await entry.syncMetricsForSession(true);
        }
      } catch {}
    });
  }

  public async sync(force = false): Promise<boolean> {
    if (this.isSyncing) return false;
    this.isSyncing = true;
    let bundleChanged = false;
    try {
      const metricsChanged = force ? await ensureLatestMetricsParser() : false;
      bundleChanged = rebuildBundleIfNeeded(force);
      const snap = getBundleSnapshot();
      const port = readPort();
      this.lastDetectedPort = port;
      if (!port) return bundleChanged;

      const targets = await fetchTargets(port);
      if (targets.length === 0) return bundleChanged;

      const pages = targets.filter(
        (t) =>
          (t.type === 'page' || t.type === 'webview') &&
          Boolean(t.webSocketDebuggerUrl) &&
          !String(t.url || '').startsWith('devtools://') &&
          snap.config.allowedOrigins.some((prefix) => String(t.url || '').startsWith(prefix)) &&
          !String(t.title || '').includes('Launchpad')
      );

      const activeTargetIds = new Set<string>();
      const syncTasks: Array<Promise<unknown>> = [];

      for (const page of pages) {
        activeTargetIds.add(page.id);
        const existing = this.attachedTargets.get(page.id);
        if (!existing) {
          syncTasks.push(this.attachTarget(page));
        } else {
          syncTasks.push(
            (async () => {
              if (bundleChanged) {
                await existing.registerNewDocScript(snap.injectScript);
                await existing.inject();
                existing.lastInjectCheckMs = Date.now();
                await existing.syncMetricsForSession(true);
              } else {
                const now = Date.now();
                if (now - existing.lastInjectCheckMs >= 10_000) {
                  existing.lastInjectCheckMs = now;
                  await existing.checkAndInject();
                }
              }
              await existing.syncMetricsForSession(metricsChanged);
            })()
          );
        }
      }

      if (syncTasks.length > 0) {
        await Promise.allSettled(syncTasks);
      }

      for (const [id, entry] of this.attachedTargets.entries()) {
        if (!activeTargetIds.has(id)) {
          try {
            entry.ws.close();
          } catch {}
          this.attachedTargets.delete(id);
          this.autoReloadedTargets.delete(id);
        }
      }
    } catch (err) {
      console.error('[Sidecar Engine] Sync error:', err);
    } finally {
      this.isSyncing = false;
    }
    return bundleChanged;
  }

  public async reloadAll(opts?: { reloadSidecarFrames?: boolean }): Promise<void> {
    const bundleChangedInSync = await this.sync(true);
    await this.broadcastTargets(async (entry) => {
      if (!bundleChangedInSync) {
        await entry.inject();
        await entry.syncMetricsForSession(true);
      }
      if (opts?.reloadSidecarFrames) {
        try {
          await entry.send('Runtime.evaluate', {
            expression: `(function(){
              document.querySelectorAll('iframe[src*="aura-dashboard"]').forEach(function(f){
                try {
                  if (f.contentWindow && f.contentWindow.location) {
                    f.contentWindow.location.reload();
                    return;
                  }
                } catch (e) {}
                try { f.src = f.src; } catch (e) {}
              });
            })()`,
            returnByValue: true
          });
        } catch {}
      }
    });
  }

  public async reloadHostWindow(targetId?: string): Promise<boolean> {
    await this.sync(true);
    const snap = getBundleSnapshot();
    let reloadedAny = false;
    await this.broadcastTargets(async (entry, id) => {
      try {
        await entry.registerNewDocScript(snap.injectScript);
        await entry.send('Page.reload', { ignoreCache: false });
        reloadedAny = true;
      } catch (err) {
        console.warn(`[Sidecar Engine] Failed to reload window target ${id}:`, err);
      }
    }, targetId);
    return reloadedAny;
  }

  public async syncTitlebarPrefs(prefs: TitlebarQuickActionsConfig): Promise<void> {
    const snap = getBundleSnapshot();
    const code = `(function(){
      if (typeof window.__ag_sync_titlebar_prefs === 'function') {
        window.__ag_sync_titlebar_prefs(${JSON.stringify(prefs)});
      }
    })()`;
    await this.broadcastTargets(async (entry) => {
      try {
        await entry.registerNewDocScript(snap.injectScript);
        await entry.send('Runtime.evaluate', { expression: code, returnByValue: true });
      } catch {}
    });
  }

  public async syncAccounts(
    targetId?: string,
    opts?: { refreshQuota?: boolean }
  ): Promise<void> {
    if (!this.accountVault) return;
    try {
      const data = this.analyticsEngine
        ? await syncAccountsWithFreshQuota(this.accountVault, this.analyticsEngine, {
            refreshQuota: opts?.refreshQuota
          })
        : this.accountVault.listAccounts();
      const code = `(function(){
        if (typeof window.__ag_render_accounts === 'function') {
          window.__ag_render_accounts(${JSON.stringify(data)});
        }
      })()`;
      await this.broadcastTargets(async (entry) => {
        try {
          await entry.send('Runtime.evaluate', { expression: code, returnByValue: true });
        } catch {}
      }, targetId);
    } catch (err) {
      console.warn('[CdpManager] Failed to sync accounts:', err);
    }
  }

  public closeAll(): void {
    this.stopConversationWatcher();
    for (const [, entry] of this.attachedTargets.entries()) {
      try {
        entry.ws.close();
      } catch {}
    }
    this.attachedTargets.clear();
    this.autoReloadedTargets.clear();
  }

  private ensureConversationWatcher(): void {
    if (this.conversationsWatcher || this.attachedTargets.size === 0) return;
    try {
      if (!fs.existsSync(CONVERSATIONS_DIR)) return;
      const SESSION_FILE_RE = /^([0-9a-f-]{36})\.db(?:-wal)?$/i;
      this.conversationsWatcher = fs.watch(CONVERSATIONS_DIR, (_eventType, filename) => {
        if (!filename || this.attachedTargets.size === 0) return;
        const m = SESSION_FILE_RE.exec(String(filename));
        if (!m) return;
        this.scheduleRealtimeMetricsSync(m[1]);
      });
      this.conversationsWatcher.on('error', () => {
        this.stopConversationWatcher();
      });
    } catch {
      this.conversationsWatcher = null;
    }
  }

  private stopConversationWatcher(): void {
    if (this.conversationsWatcher) {
      try {
        this.conversationsWatcher.close();
      } catch {}
      this.conversationsWatcher = null;
    }
    for (const timer of this.realtimeSyncTimers.values()) {
      clearTimeout(timer);
    }
    this.realtimeSyncTimers.clear();
  }

  private scheduleRealtimeMetricsSync(cascadeId: string): void {
    const matchingEntries = Array.from(this.attachedTargets.values()).filter((entry) => {
      const current = entry.getActiveCascadeId();
      return !current || current === cascadeId;
    });
    if (matchingEntries.length === 0) return;

    const existingTimer = this.realtimeSyncTimers.get(cascadeId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }
    const timer = setTimeout(() => {
      this.realtimeSyncTimers.delete(cascadeId);
      for (const entry of this.attachedTargets.values()) {
        const current = entry.getActiveCascadeId();
        if (!current || current === cascadeId) {
          void entry.syncMetricsForSession(false).catch(() => {});
        }
      }
    }, 80);
    this.realtimeSyncTimers.set(cascadeId, timer);
  }

  private attachTarget(target: CdpTargetDescriptor): Promise<boolean> {
    const wsUrl = target.webSocketDebuggerUrl;
    if (!wsUrl) return Promise.resolve(false);

    return new Promise((resolveAttach) => {
      let settled = false;
      const finishAttach = (ok: boolean) => {
        if (!settled) {
          settled = true;
          resolveAttach(ok);
        }
      };
      const attachTimeout = setTimeout(() => finishAttach(false), 2500);

      try {
        const ws = new WebSocket(wsUrl);
        let msgId = 1;
        let activeCascadeId = '';
        let lastPushedHash = '';
        const pendingCallbacks = new Map<number, (msg: any) => void>();

        const send = (method: string, params: Record<string, unknown> = {}) =>
          new Promise<any>((resolve) => {
            if (ws.readyState !== WebSocket.OPEN) return resolve(null);
            const id = msgId++;
            const timer = setTimeout(() => {
              pendingCallbacks.delete(id);
              resolve(null);
            }, 2500);
            pendingCallbacks.set(id, (msg) => {
              clearTimeout(timer);
              resolve(msg);
            });
            ws.send(JSON.stringify({ id, method, params }));
          });

        const inject = async () => {
          const snap = getBundleSnapshot();
          const res = await send('Runtime.evaluate', {
            expression: snap.injectScript,
            returnByValue: true
          });
          if (res?.error || res?.result?.exceptionDetails) {
            console.error(`[Sidecar Engine] Injection failed on ${target.id}`);
            return false;
          }
          console.log(`[Sidecar Engine] Injected (${snap.patchVersion}) into target ${target.id}`);
          return true;
        };

        const syncMetricsForSession = async (force = false) => {
          const snap = getBundleSnapshot();
          if (!hasSqlite() || !snap.modules.metrics || !snap.config.enabled) return;

          let activeModelLabel = '';
          try {
            const evalRes = await send('Runtime.evaluate', {
              expression: `(function(){
                var cid = '';
                var el = document.querySelector('[data-testid=conversation-row-sidebar][data-selected=true]');
                var selectedCid = el ? (el.getAttribute('data-cascade-id') || '') : '';
                if (selectedCid && /^[0-9a-f-]{36}$/i.test(selectedCid)) cid = selectedCid;
                else if (window.__ag_watched_cascade_id) cid = window.__ag_watched_cascade_id;
                else {
                  var m = window.location.pathname.match(/\\/c\\/([0-9a-f-]{36})/i);
                  if (m) cid = m[1];
                }
                var btn = document.querySelector('[data-testid="model-selector-trigger"]');
                var modelLabel = '';
                if (btn) {
                  var map = window.__ag_orig_text_map;
                  if (map && typeof document.createTreeWalker === 'function') {
                    var walker = document.createTreeWalker(btn, NodeFilter.SHOW_TEXT);
                    var parts = [];
                    var n;
                    while ((n = walker.nextNode())) {
                      var rec = map.get(n);
                      parts.push(rec ? rec.origRaw : (n.nodeValue || ''));
                    }
                    modelLabel = parts.join(' ').replace(/\\s+/g, ' ').trim();
                  } else {
                    modelLabel = (btn.innerText || btn.textContent || '').replace(/\\s+/g, ' ').trim();
                  }
                }
                return { cid: cid, modelLabel: modelLabel };
              })()`,
              returnByValue: true
            });
            const val = evalRes?.result?.result?.value ?? evalRes?.result?.value;
            if (val && typeof val === 'object') {
              const cid = String((val as any).cid || '').trim();
              if (UUID_RE.test(cid)) {
                if (cid !== activeCascadeId) {
                  activeCascadeId = cid;
                  this.lastGlobalActiveCascadeId = cid;
                  lastPushedHash = '';
                }
              } else if (cid === '' && activeCascadeId) {
                activeCascadeId = '';
                lastPushedHash = '';
                this.latestMetrics = null;
                await send('Runtime.evaluate', {
                  expression: `(function(){
                    if (typeof window.__ag_render_metrics === 'function') {
                      window.__ag_render_metrics(null);
                    }
                  })()`,
                  returnByValue: true
                });
                return;
              }
              activeModelLabel = String((val as any).modelLabel || '').trim();
            }
          } catch {}

          if (!activeCascadeId) return;

          const registry = ModelPricingRegistry.getInstance();
          await registry.ensureAvailableModelsLoaded();

          const dbSig = getDbSignature(path.join(CONVERSATIONS_DIR, `${activeCascadeId}.db`));
          if (dbSig) {
            this.onSessionDbChange?.(activeCascadeId, dbSig);
          }
          const resolvedUiLimit = activeModelLabel
            ? (registry.getModelContextLimit([activeModelLabel]) ?? '')
            : '';
          const sessionKey = `${activeCascadeId}:${dbSig}:${activeModelLabel}:${resolvedUiLimit}:${loadedMetricsParserRevision}`;
          if (!force && sessionKey === lastPushedHash) return;

          const metrics = activeParseConversationMetrics(activeCascadeId, CONVERSATIONS_DIR, snap.config, {
            activeModel: activeModelLabel,
            registry
          });
          if (!metrics) return;

          this.latestMetrics = metrics;

          await send('Runtime.evaluate', {
            expression: `(function(){
              if (typeof window.__ag_render_metrics === 'function') {
                window.__ag_render_metrics(${JSON.stringify(metrics)});
              }
            })()`,
            returnByValue: true
          });
          lastPushedHash = sessionKey;
        };

        const checkAndInject = async () => {
          try {
            const snap = getBundleSnapshot();
            const checkRes = await send('Runtime.evaluate', {
              expression:
                `window.__ag_patch_version === ${JSON.stringify(snap.patchVersion)}` +
                ` && (${JSON.stringify(!snap.config.enabled)} || !!document.getElementById("ag-custom-fonts"))`,
              returnByValue: true
            });
            const isUpToDate =
              checkRes?.result?.result?.value === true || checkRes?.result?.value === true;
            if (!isUpToDate) {
              await inject();
              await syncMetricsForSession(true);
              await this.syncAccounts(target.id);
            }
          } catch {}
        };

        let newDocScriptId: string | null = null;
        const registerNewDocScript = async (source: string): Promise<void> => {
          if (newDocScriptId) {
            const prevId = newDocScriptId;
            newDocScriptId = null;
            try {
              await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: prevId });
            } catch {}
          }
          const res = await send('Page.addScriptToEvaluateOnNewDocument', { source });
          const nextId = res?.result?.identifier ?? res?.identifier;
          if (typeof nextId === 'string' && nextId) {
            newDocScriptId = nextId;
          }
        };

        ws.addEventListener('open', async () => {
          console.log(`[Sidecar Engine] Attached target: ${target.id} (${target.title || 'Untitled'})`);
          const snap = getBundleSnapshot();
          await send('Page.enable');
          await send('Runtime.enable');
          await send('Runtime.addBinding', { name: '__agRequestMetrics' });
          await send('Runtime.addBinding', { name: '__ag_on_session_change' });
          await send('Runtime.addBinding', { name: '__ag_account_action' });
          await send('Runtime.addBinding', { name: '__agOpenWebConsole' });
          await send('Runtime.addBinding', { name: '__ag_bridge_action' });
          await registerNewDocScript(snap.injectScript);
          const ok = await inject();
          const didAutoReload = ok
            ? await checkAndTriggerEarlyBootReload(
                target.id,
                snap.config.enabled,
                this.autoReloadedTargets,
                send
              )
            : false;
          if (!didAutoReload) {
            await syncMetricsForSession(true);
            await this.syncAccounts(target.id);
          }

          this.attachedTargets.set(target.id, {
            id: target.id,
            title: target.title || '',
            url: target.url || '',
            ws,
            lastInjectCheckMs: Date.now(),
            getActiveCascadeId: () => activeCascadeId,
            send,
            registerNewDocScript,
            inject,
            checkAndInject,
            syncMetricsForSession
          });
          this.ensureConversationWatcher();
          clearTimeout(attachTimeout);
          finishAttach(ok);
        });

        ws.addEventListener('message', async (event) => {
          try {
            const msg = JSON.parse(String(event.data));
            if (msg.id && pendingCallbacks.has(msg.id)) {
              const cb = pendingCallbacks.get(msg.id);
              pendingCallbacks.delete(msg.id);
              cb?.(msg);
              return;
            }
            if (msg.method === 'Page.loadEventFired') {
              void checkAndInject().then(async () => {
                await syncMetricsForSession(true);
                await this.syncAccounts(target.id);
              });
              return;
            }
            if (
              msg.method === 'Runtime.bindingCalled' &&
              (msg.params?.name === '__agRequestMetrics' ||
                msg.params?.name === '__ag_on_session_change')
            ) {
              const nextId = String(msg.params.payload || '').trim();
              if (UUID_RE.test(nextId)) {
                const changed = activeCascadeId !== nextId;
                activeCascadeId = nextId;
                this.lastGlobalActiveCascadeId = nextId;
                if (changed || msg.params?.name === '__agRequestMetrics') {
                  lastPushedHash = '';
                  void syncMetricsForSession(true);
                }
              }
            } else if (
              msg.method === 'Runtime.bindingCalled' &&
              msg.params?.name === '__ag_account_action'
            ) {
              try {
                const actionPayload = JSON.parse(String(msg.params.payload || '{}'));
                if (actionPayload.action === 'switch' && actionPayload.email) {
                  const targetScope: AccountSwitchTarget | undefined =
                    actionPayload.target === 'app' ||
                    actionPayload.target === 'cli' ||
                    actionPayload.target === 'both'
                      ? actionPayload.target
                      : undefined;
                  const notifySwitchResult = (res: { ok: boolean; error?: string; reloaded?: boolean }) =>
                    send('Runtime.evaluate', {
                      expression: `(function(){
                        if (typeof window.__ag_account_switch_result === 'function') {
                          window.__ag_account_switch_result(${JSON.stringify(res)});
                        }
                      })()`,
                      returnByValue: true
                    }).catch(() => {});

                  if (this.onAccountSwitchRequest) {
                    void Promise.resolve(
                      this.onAccountSwitchRequest(actionPayload.email, targetScope)
                    )
                      .then((res) => {
                        const reloaded = Boolean(res && typeof res === 'object' && res.reloaded);
                        if (!reloaded) {
                          void notifySwitchResult({ ok: true, reloaded: false });
                        }
                      })
                      .catch((switchErr) => {
                        const errMsg =
                          switchErr instanceof Error ? switchErr.message : String(switchErr);
                        console.warn('[CdpManager] Failed to handle account switch request:', switchErr);
                        void notifySwitchResult({ ok: false, error: errMsg, reloaded: false });
                      });
                  } else {
                    void notifySwitchResult({
                      ok: false,
                      error: 'Account switch handler not configured',
                      reloaded: false
                    });
                  }
                } else if (actionPayload.action === 'sync_profile' && actionPayload.profile) {
                  if (this.accountVault) {
                    const changed = this.accountVault.syncProfile(actionPayload.profile);
                    if (changed) {
                      await this.syncAccounts();
                    }
                  }
                } else if (actionPayload.action === 'delete' && actionPayload.email) {
                  if (this.accountVault && this.accountVault.isSwitchingSupported()) {
                    this.accountVault.deleteAccount(actionPayload.email);
                    await this.syncAccounts();
                  }
                } else if (actionPayload.action === 'list') {
                  await this.syncAccounts(target.id, { refreshQuota: false });
                  void this.syncAccounts(target.id, { refreshQuota: true });
                }
              } catch (actErr) {
                console.warn('[CdpManager] Failed to handle __ag_account_action:', actErr);
              }
            } else if (
              msg.method === 'Runtime.bindingCalled' &&
              msg.params?.name === '__agOpenWebConsole'
            ) {
              try {
                let parsed: { tab?: unknown; conversationId?: unknown } = {};
                const raw = String(msg.params.payload || '').trim();
                if (raw.startsWith('{')) {
                  parsed = JSON.parse(raw) as { tab?: unknown; conversationId?: unknown };
                } else if (raw) {
                  parsed = { conversationId: raw };
                }
                const tab = typeof parsed.tab === 'string' && parsed.tab ? parsed.tab : undefined;
                const rawCid = typeof parsed.conversationId === 'string' ? parsed.conversationId.trim() : '';
                const resolvedCid = UUID_RE.test(rawCid)
                  ? rawCid
                  : activeCascadeId || this.lastGlobalActiveCascadeId || undefined;
                if (this.onOpenWebConsole) {
                  void Promise.resolve(
                    this.onOpenWebConsole({ tab, conversationId: resolvedCid })
                  ).catch((openErr) => {
                    console.warn('[CdpManager] Failed to handle __agOpenWebConsole:', openErr);
                  });
                }
              } catch (openErr) {
                console.warn('[CdpManager] Failed to parse __agOpenWebConsole payload:', openErr);
              }
            } else if (
              msg.method === 'Runtime.bindingCalled' &&
              msg.params?.name === '__ag_bridge_action'
            ) {
              let reqId = '';
              try {
                const actionPayload = JSON.parse(String(msg.params.payload || '{}')) as Record<
                  string,
                  unknown
                >;
                reqId = typeof actionPayload.reqId === 'string' ? actionPayload.reqId : '';
                if (!this.onBridgeAction) {
                  throw new Error('Bridge action handler not configured');
                }
                const data = await this.onBridgeAction(actionPayload);
                await send('Runtime.evaluate', {
                  expression: `(function(){
                    if (typeof window.__ag_bridge_response === 'function') {
                      window.__ag_bridge_response(${JSON.stringify({ reqId, ok: true, data })});
                    }
                  })()`,
                  returnByValue: true
                }).catch(() => {});
              } catch (bridgeErr) {
                const errMsg =
                  bridgeErr instanceof Error ? bridgeErr.message : String(bridgeErr);
                await send('Runtime.evaluate', {
                  expression: `(function(){
                    if (typeof window.__ag_bridge_response === 'function') {
                      window.__ag_bridge_response(${JSON.stringify({ reqId, ok: false, error: errMsg })});
                    }
                  })()`,
                  returnByValue: true
                }).catch(() => {});
              }
            }
          } catch {}
        });

        const closeHandler = () => {
          clearTimeout(attachTimeout);
          for (const [, cb] of pendingCallbacks) cb(null);
          pendingCallbacks.clear();
          this.attachedTargets.delete(target.id);
          this.autoReloadedTargets.delete(target.id);
          if (this.attachedTargets.size === 0) {
            this.stopConversationWatcher();
          }
          finishAttach(false);
        };
        ws.addEventListener('close', closeHandler);
        ws.addEventListener('error', closeHandler);
      } catch {
        finishAttach(false);
      }
    });
  }
}
