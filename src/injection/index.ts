import { initHostAccountBridge } from './account-bar';
import { initActivitySummary } from './activity-summary';
import { runAllCleanups } from './dom-hub';
import { setupExperiments } from './experiments';
import { installHealers } from './healer';
import { invalidateHostRuntimeCache } from './host-bridge';
import { initMetricsCapsule } from './metrics-pill';
import { initOverviewContext } from './overview-context';
import { initOverviewWorkspace } from './overview-workspace';
import { initSessionMention } from './session-mention';
import { initThemePresetSync } from './theme-preset';
import { initTitlebarQuickActions } from './titlebar-actions';
import { agGlobal } from './types';

function injectStyleTag(id: string, cssText: string): void {
  const headTarget = document.head || document.getElementsByTagName('head')[0] || document.documentElement;
  let style = document.getElementById(id) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    headTarget?.appendChild(style);
  }
  if (style.textContent !== cssText) {
    style.textContent = cssText;
  }
}

function applyThemeVars(varsObj: Record<string, string>): void {
  const prevKeys = Array.isArray(agGlobal.__ag_applied_theme_vars) ? agGlobal.__ag_applied_theme_vars : [];
  const nextKeys = Object.keys(varsObj || {});
  const rootStyle = document.documentElement.style;

  for (const k of prevKeys) {
    if (!(k in varsObj)) {
      rootStyle.removeProperty(k);
    }
  }
  for (const k of nextKeys) {
    const v = varsObj[k];
    if (v !== null && v !== undefined && String(v).trim() !== '') {
      rootStyle.setProperty(k, String(v).trim(), 'important');
    } else {
      rootStyle.removeProperty(k);
    }
  }

  const root = document.documentElement;
  if (varsObj['--ag-chat-font-size']) root.setAttribute('data-ag-custom-font-size', 'true');
  else root.removeAttribute('data-ag-custom-font-size');

  if (varsObj['--ag-cfg-font-sans']) root.setAttribute('data-ag-custom-font', 'true');
  else root.removeAttribute('data-ag-custom-font');

  if (varsObj['--ag-cfg-font-mono']) root.setAttribute('data-ag-custom-mono', 'true');
  else root.removeAttribute('data-ag-custom-mono');

  agGlobal.__ag_applied_theme_vars = nextKeys;
}

function applyBaseTheme(
  boot: NonNullable<typeof agGlobal.__AG_BOOT_PAYLOAD__>
): { themeVars: Record<string, string>; syncPreset: () => void } {
  injectStyleTag('ag-custom-fonts', boot.cssText || '');
  const themeVars = boot.themeVars && typeof boot.themeVars === 'object' ? boot.themeVars : {};
  applyThemeVars(themeVars);
  const syncPreset = initThemePresetSync(boot.presets, boot.themeMode);
  return { themeVars, syncPreset };
}

function uninstallRuntime(patchVersion: string): void {
  runAllCleanups();
  invalidateHostRuntimeCache();

  document.getElementById('ag-custom-fonts')?.remove();
  document.getElementById('antigravity-user-custom-style')?.remove();
  document.getElementById('ag-live-metrics-pill')?.remove();
  document.getElementById('ag-live-context-pill')?.remove();
  document.getElementById('ag-context-pending-pill')?.remove();
  document.getElementById('ag-native-context-pct')?.remove();
  document.getElementById('ag-native-context-panel')?.remove();
  document.querySelector('button[data-testid="context-usage-indicator"]')?.removeAttribute('data-ag-ctx-tone');
  document.getElementById('ag-live-metrics-tooltip')?.remove();

  applyThemeVars({});
  const root = document.documentElement;
  for (const attr of [
    'data-ag-preset',
    'data-ag-light-preset',
    'data-ag-dark-preset',
    'data-ag-color-scheme',
    'data-ag-page-type',
    'data-ag-wax-seal',
    'data-ag-collinear',
    'data-ag-hide-arrows',
    'data-ag-os'
  ]) {
    root.removeAttribute(attr);
  }

  agGlobal.__ag_patch_version = `${patchVersion}-disabled`;
}

function isSameOriginHostSubframe(): boolean {
  try {
    if (window.top === window) return false;
    const href = window.location.href || '';
    if (!href || href === 'about:srcdoc' || href.startsWith('data:') || href.startsWith('blob:')) {
      return false;
    }
    return window.location.origin === window.top?.location?.origin;
  } catch {
    return false;
  }
}

function mountThemeOnlyForSubframe(boot: NonNullable<typeof agGlobal.__AG_BOOT_PAYLOAD__>): void {
  const apply = () => {
    const patchVersion = boot.version || '0.1.0';
    if (boot.enabled === false) {
      runAllCleanups();
      document.getElementById('ag-custom-fonts')?.remove();
      document.getElementById('antigravity-user-custom-style')?.remove();
      applyThemeVars({});
      agGlobal.__ag_patch_version = `${patchVersion}-disabled`;
      return;
    }
    applyBaseTheme(boot);
    agGlobal.__ag_patch_version = patchVersion;
  };

  if (typeof document !== 'undefined' && (!document.documentElement || (!document.head && !document.body))) {
    document.addEventListener('DOMContentLoaded', apply, { once: true });
  } else {
    apply();
  }
}

function bootstrap(): void {
  const isSubframe = window.top !== window;
  if (isSubframe && !isSameOriginHostSubframe()) return;

  const boot = agGlobal.__AG_BOOT_PAYLOAD__;
  try {
    delete agGlobal.__AG_BOOT_PAYLOAD__;
  } catch {}

  if (!boot || typeof boot !== 'object') return;

  // 同源宿主内部子 iframe 仅同步主题 CSS 与属性，跳过业务脚本以免重复挂载或干扰预览
  if (isSubframe) {
    mountThemeOnlyForSubframe(boot);
    return;
  }

  const patchVersion = boot.version || '0.1.0';
  if (boot.enabled !== false) {
    // 1. 原生实验特性与开发者模式前置同步（确保先于宿主内联脚本与 React 树挂载拦截 __APP_CONFIG__）
    setupExperiments(boot.advanced, boot.language);
  }

  const mountDomPhase = () => {
    if (boot.enabled === false) {
      uninstallRuntime(patchVersion);
      return;
    }

    const modules = boot.modules;
    const presetsCfg = boot.presets;
    const selectors = boot.selectors;

    const { themeVars, syncPreset } = applyBaseTheme(boot);

    const customCssText = boot.customCss || '';
    if (modules.customCss && customCssText.trim()) {
      injectStyleTag('antigravity-user-custom-style', customCssText);
    } else {
      document.getElementById('antigravity-user-custom-style')?.remove();
    }

    const root = document.documentElement;
    root.setAttribute('data-ag-wax-seal', modules.composerWaxSeal === false ? 'off' : 'on');
    root.setAttribute('data-ag-collinear', modules.composerCollinear === false ? 'off' : 'on');
    root.setAttribute('data-ag-hide-arrows', modules.composerHideArrows === false ? 'off' : 'on');

    const detectedOs =
      boot.platform ||
      (/Win/i.test(navigator.platform || '') ? 'win32' : /Mac/i.test(navigator.platform || '') ? 'darwin' : 'linux');
    root.setAttribute('data-ag-os', detectedOs);

    installHealers(modules.deadlockHealer !== false, detectedOs);
    agGlobal.__ag_patch_version = patchVersion;

    const activeLanguage = boot.language || 'default';

    // 5. 输入栏性能指标胶囊
    const ensureMetricsPill = initMetricsCapsule(modules.metrics !== false, selectors, activeLanguage);

    // 5b. Overview 面板顶部工作区目录/分支区块与上下文构成明细卡片
    initOverviewWorkspace(
      true,
      activeLanguage,
      boot.homeDir || '',
      modules.autoOpenOverview !== false
    );
    initOverviewContext(modules.metrics !== false, activeLanguage);

    // 5c. 标题栏右上角侧边栏快捷启动图标、更多菜单开关与拖拽排序
    initTitlebarQuickActions(true, boot.config?.titlebar, activeLanguage, boot.pluginLogos);

    // 6. 折叠操作卡片行为摘要
    initActivitySummary(modules.activitySummary !== false, activeLanguage);

    // 6b. 输入框 `@cc` 原生 Claude Code 会话选择器浮窗
    initSessionMention((modules as unknown as { sessionMention?: boolean }).sessionMention !== false, activeLanguage);

    // 7. 侧边栏 Google 账号展示与管理（非 macOS 自动降级为只读展示）
    initHostAccountBridge(detectedOs);

    // 8. 开放用户自定义前端脚本钩子 (user/custom.js)
    agGlobal.__AG_PATCH_CTX__ = {
      version: patchVersion,
      preset: presetsCfg.light,
      config: boot.config,
      modules,
      features: modules,
      themeVars,
      get metrics() {
        return agGlobal.__ag_last_metrics || null;
      },
      syncPreset,
      ensureMetricsPill
    };

    if (modules.customJs && typeof boot.customJs === 'string' && boot.customJs.trim()) {
      try {
        const fn = new Function('ctx', 'boot', boot.customJs);
        fn(agGlobal.__AG_PATCH_CTX__, agGlobal.__AG_PATCH_CTX__);
      } catch (err) {
        console.error('[Aura] Error in user/custom.js:', err);
      }
    }
  };

  if (typeof document !== 'undefined' && (!document.documentElement || (!document.head && !document.body))) {
    document.addEventListener('DOMContentLoaded', mountDomPhase, { once: true });
  } else {
    mountDomPhase();
  }
}

bootstrap();
