import { DEFAULT_EXPERIMENTAL_FLAGS } from '../shared/config-schema';
import type { AdvancedConfig, AuraConfig } from '../types';
import type { AuraGlobals } from './types';

const FLAG_OVERRIDES_KEY = 'jetski.developer.customFlagOverrides';
const BLOCKED_EXPERIMENTAL_FLAGS = ['labs-concierge-agent', 'context-window-selector'] as const;
const APP_CONFIG_HOOK_TOKEN = {};

function parsePlainObject(raw: string | null): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {}
  return {};
}

function enforceManagedStorageValue(
  key: string,
  rawVal: string | null,
  win: AuraGlobals
): { handled: boolean; value: string | null } {
  if (key === FLAG_OVERRIDES_KEY && win.__ag_active_advanced_flags) {
    const parsed = parsePlainObject(rawVal);
    const merged = { ...parsed, ...win.__ag_active_advanced_flags };
    for (const blocked of BLOCKED_EXPERIMENTAL_FLAGS) {
      delete merged[blocked];
    }
    return { handled: true, value: JSON.stringify(merged) };
  }
  return { handled: false, value: rawVal };
}

function needsEarlyBootInterception(advanced: Partial<AdvancedConfig>): boolean {
  if (advanced.labsDeveloperMode !== false) return true;
  if (advanced.releaseChannel && advanced.releaseChannel !== 'stable') return true;
  if (advanced.isByoa === true) return true;
  if (advanced.cde === true) return true;
  if (advanced.isEnterpriseDisabled === true) return true;
  if (advanced.hostVariant && advanced.hostVariant !== 'default') return true;
  if (advanced.enableMicrophone === true) return true;
  return false;
}

function recordBootTiming(advanced: Partial<AdvancedConfig>, winGlobals: AuraGlobals): void {
  if (winGlobals.__ag_app_config_hooked) {
    return;
  }
  const isEarlyWindow =
    typeof document === 'undefined' ||
    (document.readyState === 'loading' && (!document.body || document.body.children.length === 0));
  winGlobals.__ag_early_boot_intercepted = isEarlyWindow;
  winGlobals.__ag_early_boot_missed = !isEarlyWindow && needsEarlyBootInterception(advanced);
}

function dispatchLocalStorageEvent(
  key: string,
  oldValue: string | null,
  newValue: string | null
): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    if (typeof StorageEvent === 'function') {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key,
          oldValue,
          newValue,
          url: window.location?.href,
          storageArea: window.localStorage
        })
      );
      return;
    }
  } catch {
    // 非浏览器单测环境中若 mock localStorage 无法通过 WebIDL Storage 校验，降级构造携带 storage 元信息的事件
  }
  try {
    const evt = new Event('storage');
    Object.defineProperties(evt, {
      key: { value: key },
      oldValue: { value: oldValue },
      newValue: { value: newValue },
      storageArea: { value: window.localStorage }
    });
    window.dispatchEvent(evt);
  } catch {}
}

function wrapNativeStorageBridge(nativeBridge: unknown, win: AuraGlobals): void {
  if (!nativeBridge || typeof nativeBridge !== 'object') return;
  if (!win.__ag_native_storage_wrapped) {
    win.__ag_native_storage_wrapped = new WeakSet<object>();
  }
  if (win.__ag_native_storage_wrapped.has(nativeBridge)) return;
  win.__ag_native_storage_wrapped.add(nativeBridge);

  const bridge = nativeBridge as NonNullable<AuraGlobals['nativeStorage']>;

  if (typeof bridge.getItems === 'function') {
    const origGetItems = bridge.getItems.bind(bridge);
    const applyReadOverrides = (res: unknown): Record<string, string> => {
      const copy: Record<string, string> =
        res && typeof res === 'object' && !Array.isArray(res)
          ? { ...(res as Record<string, string>) }
          : {};
      const currentRaw = typeof copy[FLAG_OVERRIDES_KEY] === 'string' ? copy[FLAG_OVERRIDES_KEY] : null;
      const enforced = enforceManagedStorageValue(FLAG_OVERRIDES_KEY, currentRaw, win);
      if (enforced.handled && enforced.value !== null) {
        copy[FLAG_OVERRIDES_KEY] = enforced.value;
      }
      return copy;
    };
    bridge.getItems = function (): Promise<Record<string, string>> | Record<string, string> {
      const out = origGetItems();
      if (out && typeof (out as Promise<Record<string, string>>).then === 'function') {
        return (out as Promise<Record<string, string>>).then(applyReadOverrides);
      }
      return applyReadOverrides(out);
    };
  }

  if (typeof bridge.updateItems === 'function') {
    const origUpdateItems = bridge.updateItems.bind(bridge);
    bridge.updateItems = function (items: Record<string, string | null>): Promise<void> | void {
      if (!items || typeof items !== 'object') {
        return origUpdateItems(items);
      }
      const nextItems: Record<string, string | null> = { ...items };
      if (Object.prototype.hasOwnProperty.call(nextItems, FLAG_OVERRIDES_KEY)) {
        const enforced = enforceManagedStorageValue(
          FLAG_OVERRIDES_KEY,
          nextItems[FLAG_OVERRIDES_KEY] ?? null,
          win
        );
        if (enforced.handled) {
          nextItems[FLAG_OVERRIDES_KEY] = enforced.value;
        }
      }
      return origUpdateItems(nextItems);
    };
  }
}

function writeNativeStorage(key: string, value: string | null): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as AuraGlobals;

  if (!win.__ag_native_storage_hooked) {
    win.__ag_native_storage_hooked = true;
    let currentNative = win.nativeStorage;
    if (currentNative) {
      wrapNativeStorageBridge(currentNative, win);
    }
    try {
      Object.defineProperty(window, 'nativeStorage', {
        configurable: true,
        enumerable: true,
        get() {
          return currentNative;
        },
        set(val: unknown) {
          currentNative = val as typeof win.nativeStorage;
          if (currentNative) {
            wrapNativeStorageBridge(currentNative, win);
          }
          if (currentNative && typeof currentNative.updateItems === 'function') {
            try {
              const flags = win.__ag_active_advanced_flags
                ? JSON.stringify(win.__ag_active_advanced_flags)
                : window.localStorage?.getItem(FLAG_OVERRIDES_KEY);
              if (flags) {
                void currentNative.updateItems({ [FLAG_OVERRIDES_KEY]: flags });
              }
            } catch {}
          }
        }
      });
    } catch {}
  }

  if (win.nativeStorage && typeof win.nativeStorage.updateItems === 'function') {
    wrapNativeStorageBridge(win.nativeStorage, win);
    try {
      void win.nativeStorage.updateItems({ [key]: value });
    } catch (err) {
      console.warn('[Aura] Failed to update nativeStorage:', err);
    }
  }
}

function installStorageTamperGuard(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const win = window as unknown as AuraGlobals;

  const storageProto = (typeof Storage !== 'undefined' && Storage.prototype) || null;
  const usesProto =
    Boolean(storageProto) &&
    typeof storageProto!.setItem === 'function' &&
    window.localStorage instanceof Storage &&
    !Object.prototype.hasOwnProperty.call(window.localStorage, 'setItem');

  if (usesProto) {
    if (win.__ag_storage_proto_guard_installed) return;
    win.__ag_storage_proto_guard_installed = true;

    const rawSet = storageProto!.setItem;
    const rawRemove = storageProto!.removeItem;
    const rawClear = storageProto!.clear;

    storageProto!.setItem = function (this: Storage, key: string, value: string): void {
      if (this === window.localStorage) {
        const enforced = enforceManagedStorageValue(key, String(value), win);
        if (enforced.handled && enforced.value !== null) {
          rawSet.call(this, key, enforced.value);
          return;
        }
      }
      rawSet.call(this, key, String(value));
    };

    if (typeof rawRemove === 'function') {
      storageProto!.removeItem = function (this: Storage, key: string): void {
        if (this === window.localStorage) {
          const enforced = enforceManagedStorageValue(key, null, win);
          if (enforced.handled && enforced.value !== null) {
            rawSet.call(this, key, enforced.value);
            return;
          }
        }
        rawRemove.call(this, key);
      };
    }

    if (typeof rawClear === 'function') {
      storageProto!.clear = function (this: Storage): void {
        rawClear.call(this);
        if (this === window.localStorage && win.__ag_active_advanced_flags) {
          rawSet.call(this, FLAG_OVERRIDES_KEY, JSON.stringify(win.__ag_active_advanced_flags));
        }
      };
    }
    return;
  }

  if (win.__ag_storage_tamper_guard_installed) return;
  win.__ag_storage_tamper_guard_installed = true;

  const originalSetItem = window.localStorage.setItem.bind(window.localStorage);
  const originalRemoveItem = window.localStorage.removeItem.bind(window.localStorage);
  const originalClear =
    typeof window.localStorage.clear === 'function'
      ? window.localStorage.clear.bind(window.localStorage)
      : null;

  window.localStorage.setItem = function (key: string, value: string): void {
    const enforced = enforceManagedStorageValue(key, String(value), win);
    if (enforced.handled && enforced.value !== null) {
      originalSetItem(key, enforced.value);
      return;
    }
    originalSetItem(key, String(value));
  };

  window.localStorage.removeItem = function (key: string): void {
    const enforced = enforceManagedStorageValue(key, null, win);
    if (enforced.handled && enforced.value !== null) {
      originalSetItem(key, enforced.value);
      return;
    }
    originalRemoveItem(key);
  };

  if (originalClear) {
    window.localStorage.clear = function (): void {
      originalClear();
      if (win.__ag_active_advanced_flags) {
        originalSetItem(FLAG_OVERRIDES_KEY, JSON.stringify(win.__ag_active_advanced_flags));
      }
    };
  }
}

function writeStorageAndNotify(
  key: string,
  prevValue: string | null,
  nextValue: string | null,
  forceNotify: boolean
): void {
  const valueChanged = nextValue !== prevValue;
  if (valueChanged) {
    if (nextValue === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, nextValue);
    dispatchLocalStorageEvent(key, prevValue, nextValue);
  } else if (forceNotify) {
    dispatchLocalStorageEvent(key, prevValue, nextValue);
  }

  if (valueChanged || forceNotify) {
    writeNativeStorage(key, nextValue);
  }
}

function wrapConfigProxy(target: Record<string, unknown>, winGlobals: AuraGlobals): Record<string, unknown> {
  if (typeof Proxy === 'undefined') return target;
  if ((target as Record<string, unknown>).__is_ag_proxy) return target;

  if (winGlobals.__ag_labs_dev_mode !== undefined) {
    target.devMode = winGlobals.__ag_labs_dev_mode === true;
  }
  if (winGlobals.__ag_release_channel) {
    target.releaseChannel = winGlobals.__ag_release_channel;
  }
  if (typeof winGlobals.__ag_is_byoa === 'boolean') {
    target.isByoa = winGlobals.__ag_is_byoa;
  }
  if (winGlobals.__ag_app_locale) {
    target.locale = winGlobals.__ag_app_locale;
  }

  return new Proxy(target, {
    get(obj, prop, receiver) {
      if (prop === '__is_ag_proxy') return true;
      if (prop === 'devMode' && winGlobals.__ag_labs_dev_mode !== undefined) {
        return winGlobals.__ag_labs_dev_mode === true;
      }
      if (prop === 'releaseChannel' && winGlobals.__ag_release_channel) {
        return winGlobals.__ag_release_channel;
      }
      if (prop === 'isByoa' && typeof winGlobals.__ag_is_byoa === 'boolean') {
        return winGlobals.__ag_is_byoa;
      }
      if (prop === 'locale' && winGlobals.__ag_app_locale) {
        return winGlobals.__ag_app_locale;
      }
      return Reflect.get(obj, prop, receiver);
    },
    set(obj, prop, val) {
      if (prop === 'devMode' && winGlobals.__ag_labs_dev_mode !== undefined) {
        obj.devMode = winGlobals.__ag_labs_dev_mode === true;
        return true;
      }
      if (prop === 'releaseChannel' && winGlobals.__ag_release_channel) {
        obj.releaseChannel = winGlobals.__ag_release_channel;
        return true;
      }
      if (prop === 'isByoa' && typeof winGlobals.__ag_is_byoa === 'boolean') {
        obj.isByoa = winGlobals.__ag_is_byoa;
        return true;
      }
      if (prop === 'locale' && winGlobals.__ag_app_locale) {
        obj.locale = winGlobals.__ag_app_locale;
        return true;
      }
      obj[prop as string] = val;
      return true;
    },
    has(obj, prop) {
      if (
        prop === 'devMode' ||
        prop === 'releaseChannel' ||
        prop === 'isByoa' ||
        (prop === 'locale' && Boolean(winGlobals.__ag_app_locale))
      ) {
        return true;
      }
      return Reflect.has(obj, prop);
    },
    ownKeys(obj) {
      const keys = new Set(Reflect.ownKeys(obj));
      keys.add('devMode');
      keys.add('releaseChannel');
      keys.add('isByoa');
      if (winGlobals.__ag_app_locale) {
        keys.add('locale');
      }
      return Array.from(keys);
    },
    getOwnPropertyDescriptor(obj, prop) {
      const desc = Reflect.getOwnPropertyDescriptor(obj, prop);
      if (
        prop === 'devMode' ||
        prop === 'releaseChannel' ||
        prop === 'isByoa' ||
        (prop === 'locale' && Boolean(winGlobals.__ag_app_locale))
      ) {
        return {
          configurable: true,
          enumerable: true,
          writable: true,
          value:
            prop === 'devMode'
              ? winGlobals.__ag_labs_dev_mode === true
              : prop === 'releaseChannel'
                ? winGlobals.__ag_release_channel
                : prop === 'isByoa'
                  ? winGlobals.__ag_is_byoa
                  : winGlobals.__ag_app_locale
        };
      }
      return desc;
    }
  });
}

export function patchAppConfig(
  advanced: Partial<AdvancedConfig>,
  language?: AuraConfig['language']
): void {
  if (typeof window === 'undefined') return;
  try {
    const winGlobals = window as unknown as AuraGlobals;
    const nextLocale = language && language !== 'default' ? language : undefined;
    winGlobals.__ag_labs_dev_mode = advanced.labsDeveloperMode !== false;
    winGlobals.__ag_release_channel = advanced.releaseChannel;
    winGlobals.__ag_is_byoa = advanced.isByoa;
    winGlobals.__ag_app_locale = nextLocale;

    let rawConfig = (window as unknown as { __APP_CONFIG__?: Record<string, unknown> }).__APP_CONFIG__;
    if (!rawConfig || typeof rawConfig !== 'object') {
      rawConfig = {
        devMode: advanced.labsDeveloperMode !== false,
        releaseChannel: advanced.releaseChannel || 'stable',
        isByoa: advanced.isByoa ?? true,
        ...(nextLocale ? { locale: nextLocale } : {})
      };
    } else {
      rawConfig.devMode = advanced.labsDeveloperMode !== false;
      if (advanced.releaseChannel) {
        rawConfig.releaseChannel = advanced.releaseChannel;
      }
      if (typeof advanced.isByoa === 'boolean') {
        rawConfig.isByoa = advanced.isByoa;
      }
      if (nextLocale) {
        rawConfig.locale = nextLocale;
      } else {
        delete rawConfig.locale;
      }
    }
    let currentConfig: Record<string, unknown> | undefined = wrapConfigProxy(rawConfig, winGlobals);

    if (!winGlobals.__ag_app_config_hooked || winGlobals.__ag_app_config_hook_token !== APP_CONFIG_HOOK_TOKEN) {
      winGlobals.__ag_app_config_hooked = true;
      winGlobals.__ag_app_config_hook_token = APP_CONFIG_HOOK_TOKEN;
      Object.defineProperty(window, '__APP_CONFIG__', {
        configurable: true,
        enumerable: true,
        get() {
          return currentConfig;
        },
        set(val: unknown) {
          if (val && typeof val === 'object') {
            const cfg = val as Record<string, unknown>;
            cfg.devMode = winGlobals.__ag_labs_dev_mode === true;
            if (winGlobals.__ag_release_channel) {
              cfg.releaseChannel = winGlobals.__ag_release_channel;
            }
            if (typeof winGlobals.__ag_is_byoa === 'boolean') {
              cfg.isByoa = winGlobals.__ag_is_byoa;
            }
            if (winGlobals.__ag_app_locale) {
              cfg.locale = winGlobals.__ag_app_locale;
            }
            currentConfig = wrapConfigProxy(cfg, winGlobals);
          } else {
            currentConfig = val as Record<string, unknown> | undefined;
          }
        }
      });
    }
  } catch (err) {
    console.warn('[Aura] Failed to patch __APP_CONFIG__:', err);
  }
}

export function patchUrlArchitectureParams(advanced: Partial<AdvancedConfig>): void {
  const TargetUrlSearchParams =
    (typeof window !== 'undefined' && window.URLSearchParams) ||
    (typeof URLSearchParams !== 'undefined' ? URLSearchParams : null);
  if (!TargetUrlSearchParams) return;
  try {
    const winGlobals = (typeof window !== 'undefined' ? window : globalThis) as unknown as AuraGlobals;
    winGlobals.__ag_adv_arch_params = {
      cde: advanced.cde ? 'true' : null,
      isEnterpriseDisabled: advanced.isEnterpriseDisabled ? 'true' : null,
      hostVariant:
        advanced.hostVariant && advanced.hostVariant !== 'default' ? advanced.hostVariant : null,
      enableMicrophone: advanced.enableMicrophone ? 'true' : null
    };

    if (!winGlobals.__ag_url_search_params_hooked) {
      winGlobals.__ag_url_search_params_hooked = true;
      const originalGet = TargetUrlSearchParams.prototype.get;
      TargetUrlSearchParams.prototype.get = function (name: string): string | null {
        const win = (typeof window !== 'undefined' ? window : globalThis) as unknown as AuraGlobals;
        const overrides = win.__ag_adv_arch_params;
        if (overrides && Object.prototype.hasOwnProperty.call(overrides, name)) {
          const val = overrides[name];
          if (val !== null && val !== undefined) return val;
        }
        return originalGet.call(this, name);
      };

      const originalHas = TargetUrlSearchParams.prototype.has;
      if (typeof originalHas === 'function') {
        TargetUrlSearchParams.prototype.has = function (name: string): boolean {
          const win = (typeof window !== 'undefined' ? window : globalThis) as unknown as AuraGlobals;
          const overrides = win.__ag_adv_arch_params;
          if (overrides && Object.prototype.hasOwnProperty.call(overrides, name)) {
            const val = overrides[name];
            if (val !== null && val !== undefined) return true;
          }
          return originalHas.call(this, name);
        };
      }

      const originalGetAll = TargetUrlSearchParams.prototype.getAll;
      if (typeof originalGetAll === 'function') {
        TargetUrlSearchParams.prototype.getAll = function (name: string): string[] {
          const win = (typeof window !== 'undefined' ? window : globalThis) as unknown as AuraGlobals;
          const overrides = win.__ag_adv_arch_params;
          if (overrides && Object.prototype.hasOwnProperty.call(overrides, name)) {
            const val = overrides[name];
            if (val !== null && val !== undefined) return [val];
          }
          return originalGetAll.call(this, name);
        };
      }
    }
  } catch (err) {
    console.warn('[Aura] Failed to patch URLSearchParams architecture params:', err);
  }
}

export function syncDeveloperSettings(
  advanced: Partial<AdvancedConfig>,
  language?: AuraConfig['language']
): void {
  try {
    const winGlobals = (typeof window !== 'undefined' ? window : globalThis) as unknown as AuraGlobals;
    recordBootTiming(advanced, winGlobals);

    const labsEnabled = advanced.labsDeveloperMode !== false;
    patchAppConfig(advanced, language);
    patchUrlArchitectureParams(advanced);

    if (typeof window === 'undefined' || !window.localStorage) return;

    const prevFlagsStr = window.localStorage.getItem(FLAG_OVERRIDES_KEY);
    const flags = parsePlainObject(prevFlagsStr);
    const configuredFlags = advanced.experimentalFlags || DEFAULT_EXPERIMENTAL_FLAGS;
    const blockedFlags = new Set<string>(BLOCKED_EXPERIMENTAL_FLAGS);
    const nativeI18nRequested = Boolean(language && language !== 'default');
    if (labsEnabled) {
      for (const [k, v] of Object.entries(configuredFlags)) {
        if (blockedFlags.has(k)) continue;
        if (v) flags[k] = true;
        else delete flags[k];
      }
      flags['enable-developer-mode'] = true;
      if (nativeI18nRequested && configuredFlags['enable-i18n'] !== false) {
        flags['enable-i18n'] = true;
      } else if (!Object.prototype.hasOwnProperty.call(configuredFlags, 'enable-i18n')) {
        delete flags['enable-i18n'];
      }
    } else {
      for (const k of Object.keys(DEFAULT_EXPERIMENTAL_FLAGS)) {
        delete flags[k];
      }
      for (const k of Object.keys(configuredFlags)) {
        delete flags[k];
      }
      delete flags['enable-i18n'];
    }

    // 该 Flag 在非内部网络下会导致宿主崩溃；context-window-selector 依赖服务端下发实验配置，不伪造本地覆写
    for (const blocked of BLOCKED_EXPERIMENTAL_FLAGS) {
      delete flags[blocked];
    }

    const nextFlagsStr = Object.keys(flags).length > 0 ? JSON.stringify(flags) : null;

    winGlobals.__ag_active_advanced_flags = labsEnabled ? (flags as Record<string, boolean>) : undefined;
    installStorageTamperGuard();

    const nextSig = `${labsEnabled ? '1' : '0'}|${nextFlagsStr ?? ''}`;
    const forceInitialSync = winGlobals.__ag_experiments_sig !== nextSig;

    writeStorageAndNotify(FLAG_OVERRIDES_KEY, prevFlagsStr, nextFlagsStr, forceInitialSync);

    winGlobals.__ag_experiments_sig = nextSig;
  } catch (err) {
    console.warn('[Aura] Failed to sync developer settings:', err);
  }
}

export function setupExperiments(
  advanced: Partial<AdvancedConfig>,
  language?: AuraConfig['language']
): void {
  syncDeveloperSettings(advanced, language);
}
