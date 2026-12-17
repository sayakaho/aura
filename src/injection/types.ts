import type {
  AuraConfig,
  BootPayload,
  LiveMetricsPayload,
  SelectorsConfig,
  TitlebarQuickActionsConfig
} from '../types';

export interface ElectronNativeBridge {
  zoomIn?: () => void;
  zoomOut?: () => void;
  zoomReset?: () => void;
}

export interface NativeStorageBridge {
  getItems?: () => Promise<Record<string, string>> | Record<string, string>;
  updateItems?: (items: Record<string, string | null>) => Promise<void> | void;
  onChanged?: (callback: (changes: Record<string, string | null>) => void) => void;
}

export interface AuraPatchContext {
  version: string;
  preset: string;
  config: BootPayload['config'];
  modules: BootPayload['modules'];
  features: BootPayload['modules'];
  themeVars: Record<string, string>;
  readonly metrics: LiveMetricsPayload | null;
  syncPreset: () => void;
  ensureMetricsPill: (forceLayout?: boolean) => HTMLElement | null;
}

export interface AuraGlobals {
  __AG_BOOT_PAYLOAD__?: BootPayload;
  __AG_PATCH_CTX__?: AuraPatchContext;
  __ag_patch_version?: string;
  __ag_experiments_sig?: string;
  __ag_applied_theme_vars?: string[];
  __ag_last_boot_preset?: string;
  __ag_cleanup_registry?: Map<string, () => void>;
  __ag_settings_click_fn?: ((e: Event) => void) | null;
  __ag_settings_guard_installed?: boolean;
  __ag_zoom_keydown_fn?: ((e: KeyboardEvent) => void) | null;
  __ag_zoom_guard_installed?: boolean;
  __ag_sync_preset_fn?: (() => void) | null;
  __ag_sync_color_scheme_fn?: (() => void) | null;
  __ag_theme_media_listener_installed?: boolean;
  __ag_theme_observer_installed?: boolean;
  __ag_sidecar_mount_observer_installed?: boolean;
  __ag_preset_hook_installed?: boolean;
  __ag_ensure_metrics_pill_fn?: ((forceLayout?: boolean) => HTMLElement | null) | null;
  __ag_check_route_fn?: ((explicitCid?: string) => void) | null;
  __ag_hide_metrics_tooltip_fn?: ((restoreFocus?: boolean) => void) | null;
  __ag_metrics_route_watcher?: ReturnType<typeof setInterval> | null;
  __ag_history_hook_installed?: boolean;
  __ag_watched_cascade_id?: string;
  __ag_watched_model_label?: string;
  __ag_last_metrics?: LiveMetricsPayload | null;
  __ag_render_metrics?: ((payload: LiveMetricsPayload | null) => void) | null;
  __ag_metrics_config?: {
    enabled: boolean;
    selectors: SelectorsConfig;
    language?: AuraConfig['language'];
  };
  __ag_sidebar_selection_observer?: { disconnect: () => void } | null;
  __ag_metrics_dom_observer?: { disconnect: () => void } | null;
  __ag_activity_summary_observer?: { disconnect: () => void } | null;
  __ag_overview_context_observer?: { disconnect: () => void } | null;
  __ag_overview_context_cleanup?: (() => void) | null;
  __ag_overview_ctx_state?: {
    enabled: boolean;
    language: AuraConfig['language'];
    collapsed: boolean;
    expandedKeys: Set<string>;
  };
  __ag_overview_workspace_cleanup?: (() => void) | null;
  __ag_titlebar_actions_cleanup?: (() => void) | null;
  __ag_sync_titlebar_prefs?: ((prefs: TitlebarQuickActionsConfig) => void) | null;
  __agRequestMetrics?: (cascadeId: string) => void;
  __ag_on_session_change?: (cascadeId: string) => void;
  __agOpenWebConsole?: (payload?: string) => void;
  __ag_bridge_action?: (payload: string) => void;
  __ag_bridge_response?: (payload: {
    reqId?: string;
    ok: boolean;
    data?: unknown;
    error?: string;
  }) => void;
  __ag_session_mention_cleanup?: (() => void) | null;
  __ag_labs_dev_mode?: boolean;
  __ag_release_channel?: string;
  __ag_is_byoa?: boolean;
  __ag_app_locale?: string;
  __ag_app_config_hooked?: boolean;
  __ag_app_config_hook_token?: object;
  __ag_early_boot_intercepted?: boolean;
  __ag_early_boot_missed?: boolean;
  __ag_adv_arch_params?: Record<string, string | null>;
  __ag_url_search_params_hooked?: boolean;
  __ag_storage_tamper_guard_installed?: boolean;
  __ag_storage_proto_guard_installed?: boolean;
  __ag_native_storage_hooked?: boolean;
  __ag_native_storage_wrapped?: WeakSet<object>;
  __ag_active_advanced_flags?: Record<string, boolean>;
  __APP_CONFIG__?: {
    productName?: string;
    csrfToken?: string;
    appVersion?: string;
    releaseChannel?: string;
    devMode?: boolean;
    locale?: string;
    [key: string]: unknown;
  };
  nativeStorage?: NativeStorageBridge;
  electronNative?: ElectronNativeBridge;
}

const globalScope = typeof window !== 'undefined' ? window : (globalThis as unknown as Window);
export const agGlobal = globalScope as unknown as Window & AuraGlobals;
