import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { DEFAULT_EXPERIMENTAL_FLAGS } from '../src/shared/config-schema';

interface RecordedStorageEvent {
  key: string | null;
  oldValue: string | null;
  newValue: string | null;
  storageArea: unknown;
}

class MemoryStorage {
  private readonly store = new Map<string, string>();
  public get length(): number {
    return this.store.size;
  }
  public clear(): void {
    this.store.clear();
  }
  public key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  public getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  public setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
  public removeItem(key: string): void {
    this.store.delete(key);
  }
}

describe('setupExperiments & StorageEvent synchronization', () => {
  const originalWindow = (globalThis as Record<string, unknown>).window;
  let mockStorage: MemoryStorage;
  let dispatchedEvents: RecordedStorageEvent[];

  beforeEach(() => {
    mockStorage = new MemoryStorage();
    dispatchedEvents = [];
    const mockWindow = {
      localStorage: mockStorage,
      location: { href: 'https://127.0.0.1:50373/' },
      dispatchEvent(evt: RecordedStorageEvent): boolean {
        dispatchedEvents.push({
          key: evt.key,
          oldValue: evt.oldValue,
          newValue: evt.newValue,
          storageArea: evt.storageArea
        });
        return true;
      }
    };
    (globalThis as Record<string, unknown>).window = mockWindow;
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = originalWindow;
    }
  });

  test('writes overrides and dispatches StorageEvent on cold start, then suppresses duplicate dispatches', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');

    setupExperiments({
      labsDeveloperMode: true,
      experimentalFlags: {
        ...DEFAULT_EXPERIMENTAL_FLAGS,
        'labs-concierge-agent': true,
        'context-window-selector': true
      }
    });

    const envRaw = mockStorage.getItem('jetski.developer.featureEnvironmentOverride');
    const flagsRaw = mockStorage.getItem('jetski.developer.customFlagOverrides');
    expect(envRaw).toBeNull();
    expect(flagsRaw).not.toBeNull();

    const flagsObj = JSON.parse(flagsRaw!);
    expect(flagsObj['enable-developer-mode']).toBe(true);
    expect(flagsObj['enable-sidebar-inbox-mode']).toBe(true);
    expect(flagsObj['enable-plugin-themes']).toBe(true);
    expect(flagsObj['enable-per-conversation-telemetry-toggle']).toBe(true);
    expect(flagsObj['configure-artifact-width']).toBe(true);
    expect(flagsObj['enable-bottom-terminal-panel']).toBe(true);
    expect(flagsObj['enable-file-explorer-tab']).toBe(true);
    expect(flagsObj['enable-browser-site-data-controls']).toBe(true);
    expect(flagsObj['enable-conversation-groups']).toBe(true);
    expect(flagsObj['enable-browser-subagent-webmcp']).toBe(true);
    expect(flagsObj['enable-enhanced-file-viewer']).toBe(true);
    expect(flagsObj['labs-concierge-agent']).toBeUndefined();
    expect(flagsObj['context-window-selector']).toBeUndefined();

    expect(dispatchedEvents.length).toBe(1);
    expect(dispatchedEvents[0]?.key).toBe('jetski.developer.customFlagOverrides');
    expect(dispatchedEvents[0]?.storageArea).toBe(mockStorage);
    expect(dispatchedEvents[0]?.newValue).toBe(flagsRaw);

    // Repeating the same config in the same window must not emit redundant StorageEvents
    dispatchedEvents = [];
    setupExperiments({
      labsDeveloperMode: true,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });
    expect(dispatchedEvents.length).toBe(0);
  });

  test('dispatches initial StorageEvent even when localStorage already holds matching overrides', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');

    const preFlags = JSON.stringify({ ...DEFAULT_EXPERIMENTAL_FLAGS });
    mockStorage.setItem('jetski.developer.customFlagOverrides', preFlags);

    setupExperiments({
      labsDeveloperMode: true,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });

    expect(dispatchedEvents.length).toBe(1);
    expect(dispatchedEvents.map((e) => e.key)).toEqual(['jetski.developer.customFlagOverrides']);
  });

  test('cleans managed overrides while preserving manual overrides and notifies React when turned off', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');

    mockStorage.setItem(
      'jetski.developer.featureEnvironmentOverride',
      JSON.stringify({ enabled: true, os: 'linux' })
    );
    mockStorage.setItem(
      'jetski.developer.customFlagOverrides',
      JSON.stringify({ ...DEFAULT_EXPERIMENTAL_FLAGS, 'custom-user-flag': true })
    );

    setupExperiments({
      labsDeveloperMode: false,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });

    expect(JSON.parse(mockStorage.getItem('jetski.developer.featureEnvironmentOverride')!)).toEqual({
      enabled: true,
      os: 'linux'
    });
    expect(JSON.parse(mockStorage.getItem('jetski.developer.customFlagOverrides')!)).toEqual({
      'custom-user-flag': true
    });
    expect(dispatchedEvents.length).toBe(1);

    // Turning off without manual flag overrides cleans storage cleanly with newValue: null
    dispatchedEvents = [];
    mockStorage.removeItem('jetski.developer.featureEnvironmentOverride');
    mockStorage.setItem(
      'jetski.developer.customFlagOverrides',
      JSON.stringify({ ...DEFAULT_EXPERIMENTAL_FLAGS })
    );

    setupExperiments({
      labsDeveloperMode: false,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });

    expect(mockStorage.getItem('jetski.developer.featureEnvironmentOverride')).toBeNull();
    expect(mockStorage.getItem('jetski.developer.customFlagOverrides')).toBeNull();
    expect(dispatchedEvents.length).toBe(1);
    expect(dispatchedEvents.every((e) => e.newValue === null && e.storageArea === mockStorage)).toBe(true);
  });

  test('patches and hooks window.__APP_CONFIG__.devMode when labsDeveloperMode is true and restores on false', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const win = (globalThis as Record<string, unknown>).window as Record<string, unknown>;
    win.__APP_CONFIG__ = { productName: 'antigravity', devMode: false };

    setupExperiments({
      labsDeveloperMode: true,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });

    expect((win.__APP_CONFIG__ as { devMode: boolean }).devMode).toBe(true);

    // Later host re-assignment must also have devMode enforced to true
    win.__APP_CONFIG__ = { productName: 'antigravity', devMode: false, appVersion: '2.32.1' };
    expect((win.__APP_CONFIG__ as { devMode: boolean }).devMode).toBe(true);

    // Turning off disables devMode
    setupExperiments({
      labsDeveloperMode: false,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });
    expect((win.__APP_CONFIG__ as { devMode: boolean }).devMode).toBe(false);
  });

  test('patches releaseChannel, isByoa, and URLSearchParams architecture switches', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const win = (globalThis as Record<string, unknown>).window as Record<string, unknown>;
    win.__APP_CONFIG__ = { productName: 'antigravity', releaseChannel: 'stable', isByoa: false };

    setupExperiments({
      labsDeveloperMode: true,
      releaseChannel: 'internal',
      isByoa: true,
      cde: true,
      isEnterpriseDisabled: true,
      hostVariant: 'antigravity-ide',
      enableMicrophone: true,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });

    const cfg = win.__APP_CONFIG__ as { releaseChannel: string; isByoa: boolean };
    expect(cfg.releaseChannel).toBe('internal');
    expect(cfg.isByoa).toBe(true);

    const sp = new URLSearchParams('project=123');
    expect(sp.get('project')).toBe('123');
    expect(sp.get('cde')).toBe('true');
    expect(sp.has('cde')).toBe(true);
    expect(sp.get('isEnterpriseDisabled')).toBe('true');
    expect(sp.has('isEnterpriseDisabled')).toBe(true);
    expect(sp.get('hostVariant')).toBe('antigravity-ide');
    expect(sp.has('hostVariant')).toBe(true);
    expect(sp.get('enableMicrophone')).toBe('true');
    expect(sp.has('enableMicrophone')).toBe(true);
    expect(sp.get('nonexistent')).toBeNull();
    expect(sp.has('nonexistent')).toBe(false);
  });

  test('synchronizes overrides to window.nativeStorage when present', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const win = (globalThis as Record<string, unknown>).window as Record<string, unknown>;
    const nativeStorageUpdates: Array<Record<string, string | null>> = [];
    win.nativeStorage = {
      updateItems: (items: Record<string, string | null>) => {
        nativeStorageUpdates.push(items);
      }
    };

    setupExperiments({
      labsDeveloperMode: true,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });

    expect(nativeStorageUpdates.length).toBe(1);
    expect(nativeStorageUpdates[0]?.['jetski.developer.customFlagOverrides']).toContain(
      '"enable-developer-mode":true'
    );

    // Disable passes null to clean up nativeStorage
    nativeStorageUpdates.length = 0;
    setupExperiments({
      labsDeveloperMode: false,
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });

    expect(nativeStorageUpdates.length).toBe(1);
    expect(nativeStorageUpdates[0]?.['jetski.developer.customFlagOverrides']).toBeNull();
  });

  test('prevents host code from tampering __APP_CONFIG__ properties via direct assignment or Object.assign', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const win = (globalThis as Record<string, unknown>).window as Record<string, unknown>;
    win.__APP_CONFIG__ = { productName: 'antigravity', devMode: false, isByoa: false };

    setupExperiments({
      labsDeveloperMode: true,
      isByoa: true,
      releaseChannel: 'canary',
      experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
    });

    const cfg = win.__APP_CONFIG__ as Record<string, unknown>;
    expect(cfg.devMode).toBe(true);
    expect(cfg.isByoa).toBe(true);
    expect(cfg.releaseChannel).toBe('canary');

    // Host attempts direct property overwrite
    cfg.devMode = false;
    cfg.isByoa = false;
    expect(cfg.devMode).toBe(true);
    expect(cfg.isByoa).toBe(true);

    // Host attempts Object.assign overwrite
    Object.assign(cfg, { devMode: false, isByoa: false, releaseChannel: 'stable' });
    expect(cfg.devMode).toBe(true);
    expect(cfg.isByoa).toBe(true);
    expect(cfg.releaseChannel).toBe('canary');
  });

  test('storage tamper guard locks and merges active flags when host tries to overwrite customFlagOverrides', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const win = (globalThis as Record<string, unknown>).window as Record<string, unknown>;

    setupExperiments({
      labsDeveloperMode: true,
      experimentalFlags: {
        ...DEFAULT_EXPERIMENTAL_FLAGS,
        'enable-developer-mode': true
      }
    });

    const storage = win.localStorage as { setItem: (k: string, v: string) => void; getItem: (k: string) => string | null };
    // Simulate host remote sync attempting to wipe custom flags
    storage.setItem('jetski.developer.customFlagOverrides', JSON.stringify({ 'unrelated-flag': true }));

    const activeRaw = storage.getItem('jetski.developer.customFlagOverrides');
    expect(activeRaw).not.toBeNull();
    const activeObj = JSON.parse(activeRaw!);
    expect(activeObj['enable-developer-mode']).toBe(true);
    expect(activeObj['unrelated-flag']).toBe(true);
  });

  test('localStorage.clear preserves managed overrides while labsDeveloperMode is enabled', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const win = (globalThis as Record<string, unknown>).window as Record<string, unknown>;

    setupExperiments({
      labsDeveloperMode: true,
      experimentalFlags: {
        ...DEFAULT_EXPERIMENTAL_FLAGS,
        'enable-developer-mode': true
      }
    });

    const storage = win.localStorage as {
      clear: () => void;
      setItem: (k: string, v: string) => void;
      getItem: (k: string) => string | null;
    };
    storage.setItem('ephemeral-key', '123');
    storage.clear();

    expect(storage.getItem('ephemeral-key')).toBeNull();
    expect(storage.getItem('jetski.developer.featureEnvironmentOverride')).toBeNull();
    expect(
      JSON.parse(storage.getItem('jetski.developer.customFlagOverrides')!)['enable-developer-mode']
    ).toBe(true);
  });

  test('wraps nativeStorage.getItems and updateItems to defend against host/Mendel overwrites', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const win = (globalThis as Record<string, unknown>).window as Record<string, unknown>;
    const backing: Record<string, string | null> = {
      'unrelated-key': 'keep',
      'jetski.developer.customFlagOverrides': JSON.stringify({ 'host-flag': true })
    };
    win.nativeStorage = {
      getItems: async () => ({ ...backing } as Record<string, string>),
      updateItems: (items: Record<string, string | null>) => {
        for (const [k, v] of Object.entries(items)) {
          if (v === null) delete backing[k];
          else backing[k] = v;
        }
      }
    };

    setupExperiments({
      labsDeveloperMode: true,
      experimentalFlags: {
        ...DEFAULT_EXPERIMENTAL_FLAGS,
        'enable-developer-mode': true,
        'labs-concierge-agent': true
      }
    });

    const native = win.nativeStorage as {
      getItems: () => Promise<Record<string, string>>;
      updateItems: (items: Record<string, string | null>) => void;
    };

    // Host attempts to wipe flags via nativeStorage.updateItems; host env override stays untouched
    native.updateItems({
      'jetski.developer.customFlagOverrides': null,
      'jetski.developer.featureEnvironmentOverride': JSON.stringify({ enabled: false })
    });

    const mergedFlags = JSON.parse(String(backing['jetski.developer.customFlagOverrides']));
    expect(mergedFlags['enable-developer-mode']).toBe(true);
    expect(mergedFlags['labs-concierge-agent']).toBeUndefined();

    const hostEnv = JSON.parse(String(backing['jetski.developer.featureEnvironmentOverride']));
    expect(hostEnv).toEqual({ enabled: false });

    // getItems also merges active overrides dynamically
    backing['jetski.developer.customFlagOverrides'] = JSON.stringify({ 'host-flag': true });
    const readItems = await native.getItems();
    const readFlags = JSON.parse(readItems['jetski.developer.customFlagOverrides']!);
    expect(readFlags['host-flag']).toBe(true);
    expect(readFlags['enable-developer-mode']).toBe(true);
    expect(readItems['unrelated-key']).toBe('keep');
  });

  test('detects missed early boot window when document is already mounted and clears flag on early load', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const origDoc = (globalThis as Record<string, unknown>).document;
    try {
      // Case 1: Late Runtime.evaluate after host DOM has already mounted
      (globalThis as Record<string, unknown>).document = {
        readyState: 'complete',
        body: { children: [{}] }
      };
      setupExperiments({
        labsDeveloperMode: true,
        experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
      });
      const lateWin = (globalThis as Record<string, unknown>).window as Record<string, unknown>;
      expect(lateWin.__ag_early_boot_intercepted).toBe(false);
      expect(lateWin.__ag_early_boot_missed).toBe(true);

      // Case 2: Fresh window where addScriptToEvaluateOnNewDocument runs during loading
      const freshStorage = new MemoryStorage();
      const freshWin: Record<string, unknown> = {
        localStorage: freshStorage,
        location: { href: 'https://127.0.0.1:50373/' },
        dispatchEvent: () => true
      };
      (globalThis as Record<string, unknown>).window = freshWin;
      (globalThis as Record<string, unknown>).document = {
        readyState: 'loading',
        body: null
      };
      setupExperiments({
        labsDeveloperMode: true,
        experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
      });
      expect(freshWin.__ag_early_boot_intercepted).toBe(true);
      expect(freshWin.__ag_early_boot_missed).toBe(false);

      // Subsequent hot re-run after mount must not mark early boot as missed
      (globalThis as Record<string, unknown>).document = {
        readyState: 'complete',
        body: { children: [{}] }
      };
      setupExperiments({
        labsDeveloperMode: true,
        experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
      });
      expect(freshWin.__ag_early_boot_missed).toBe(false);
    } finally {
      if (origDoc === undefined) {
        delete (globalThis as Record<string, unknown>).document;
      } else {
        (globalThis as Record<string, unknown>).document = origDoc;
      }
    }
  });

  test('injects __APP_CONFIG__.locale and enable-i18n flag for non-default languages and cleans up on default', async () => {
    const { setupExperiments } = await import('../src/injection/experiments');
    const win = (globalThis as Record<string, unknown>).window as Record<string, unknown>;
    win.__APP_CONFIG__ = { productName: 'antigravity', devMode: false };

    setupExperiments(
      {
        labsDeveloperMode: true,
        experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
      },
      'zh-CN'
    );

    expect((win.__APP_CONFIG__ as { locale?: string }).locale).toBe('zh-CN');
    expect(Object.keys(win.__APP_CONFIG__ as object)).toContain('locale');
    const flagsZh = JSON.parse(mockStorage.getItem('jetski.developer.customFlagOverrides')!);
    expect(flagsZh['enable-i18n']).toBe(true);

    // Host re-assignment preserves locale
    win.__APP_CONFIG__ = { productName: 'antigravity', devMode: false };
    expect((win.__APP_CONFIG__ as { locale?: string }).locale).toBe('zh-CN');

    // Host locales such as fr / zh-TW / pt-BR / en are forwarded directly
    setupExperiments(
      {
        labsDeveloperMode: true,
        experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
      },
      'zh-TW'
    );
    expect((win.__APP_CONFIG__ as { locale?: string }).locale).toBe('zh-TW');

    // Reverting to default removes locale and enable-i18n override
    setupExperiments(
      {
        labsDeveloperMode: true,
        experimentalFlags: { ...DEFAULT_EXPERIMENTAL_FLAGS }
      },
      'default'
    );
    expect((win.__APP_CONFIG__ as { locale?: string }).locale).toBeUndefined();
    expect(Object.keys(win.__APP_CONFIG__ as object)).not.toContain('locale');
    const flagsDef = JSON.parse(mockStorage.getItem('jetski.developer.customFlagOverrides')!);
    expect(flagsDef['enable-i18n']).toBeUndefined();
  });
});
