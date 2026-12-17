import { normalizeLanguage } from '../shared/config-schema';
import type { AuraConfig, DeepPartial, PanelConfigDTO } from '../types';
import { applyPanelTranslations, t } from './i18n';
import { detectEffectiveTheme, syncPreset } from './theme-sync';

let currentConfig: PanelConfigDTO | null = null;
let systemFontsList: string[] = [];
let toastTimer: ReturnType<typeof setTimeout> | null = null;

type PatchableSection = 'presets' | 'composer' | 'typography' | 'telemetry' | 'modules' | 'advanced';

interface ToggleBinding {
  id: string;
  section: PatchableSection;
  field: string;
  defaultTrue?: boolean;
  requiresReload?: boolean;
}

interface SelectBinding {
  id: string;
  section: PatchableSection;
  field: string;
  fallback: string;
  requiresReload?: boolean;
}

interface SegmentedBinding {
  id: string;
  read: (cfg: PanelConfigDTO) => string | number;
  apply: (rawVal: string) => DeepPartial<AuraConfig> | null;
}

interface FontFieldBinding {
  selectId: string;
  rowId: string;
  inputId: string;
  selectField: 'primarySans' | 'fallbackSans' | 'mono';
  customField: 'customPrimarySans' | 'customFallbackSans' | 'customMono';
}

const TOGGLE_BINDINGS: readonly ToggleBinding[] = [
  { id: 'toggle-wax-seal', section: 'composer', field: 'waxSeal', defaultTrue: true },
  { id: 'toggle-hide-arrows', section: 'composer', field: 'hideArrows', defaultTrue: true },
  { id: 'toggle-auto-open-overview', section: 'modules', field: 'autoOpenOverview', defaultTrue: true },
  { id: 'toggle-metrics', section: 'telemetry', field: 'enabled', defaultTrue: true },
  { id: 'toggle-labs-dev-mode', section: 'advanced', field: 'labsDeveloperMode', defaultTrue: true, requiresReload: true },
  { id: 'toggle-byoa', section: 'advanced', field: 'isByoa', requiresReload: true },
  { id: 'toggle-enterprise-disabled', section: 'advanced', field: 'isEnterpriseDisabled', requiresReload: true },
  { id: 'toggle-cde', section: 'advanced', field: 'cde', requiresReload: true },
  { id: 'toggle-enable-microphone', section: 'advanced', field: 'enableMicrophone', requiresReload: true }
];

const SELECT_BINDINGS: readonly SelectBinding[] = [
  { id: 'select-release-channel', section: 'advanced', field: 'releaseChannel', fallback: 'stable', requiresReload: true },
  { id: 'select-host-variant', section: 'advanced', field: 'hostVariant', fallback: 'default', requiresReload: true }
];

const FONT_BINDINGS: readonly FontFieldBinding[] = [
  {
    selectId: 'select-font-sans-primary',
    rowId: 'row-custom-sans-primary',
    inputId: 'input-custom-sans-primary',
    selectField: 'primarySans',
    customField: 'customPrimarySans'
  },
  {
    selectId: 'select-font-sans-fallback',
    rowId: 'row-custom-sans-fallback',
    inputId: 'input-custom-sans-fallback',
    selectField: 'fallbackSans',
    customField: 'customFallbackSans'
  },
  {
    selectId: 'select-font-mono',
    rowId: 'row-custom-mono',
    inputId: 'input-custom-mono',
    selectField: 'mono',
    customField: 'customMono'
  }
];

const SEGMENTED_BINDINGS: readonly SegmentedBinding[] = [
  {
    id: 'preset-light-segmented',
    read: (cfg) => cfg.presets?.light || 'high-contrast',
    apply: (raw) => {
      const val = raw || 'high-contrast';
      if (detectEffectiveTheme() === 'light') syncPreset(val);
      return patchSection('presets', { light: val });
    }
  },
  {
    id: 'preset-dark-segmented',
    read: (cfg) => cfg.presets?.dark || 'claude-dark',
    apply: (raw) => {
      const val = raw || 'claude-dark';
      if (detectEffectiveTheme() === 'dark') syncPreset(val);
      return patchSection('presets', { dark: val });
    }
  },
  {
    id: 'font-size-segmented',
    read: (cfg) => cfg.typography?.fontSize || 15,
    apply: (raw) => {
      const val = Number(raw);
      return Number.isFinite(val) ? patchSection('typography', { fontSize: val }) : null;
    }
  },
  {
    id: 'composer-align-segmented',
    read: (cfg) => (cfg.composer?.collinear !== false ? 'collinear' : 'native'),
    apply: (raw) => patchSection('composer', { collinear: (raw || 'collinear') === 'collinear' })
  },
  {
    id: 'metrics-interval-segmented',
    read: (cfg) => cfg.telemetry?.interval || 2000,
    apply: (raw) => {
      const val = Number(raw);
      return Number.isFinite(val) ? patchSection('telemetry', { interval: val }) : null;
    }
  }
];

export function showToast(msg: string): void {
  const toastEl = document.getElementById('toast');
  if (!toastEl) return;
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  toastEl.textContent = t(msg);
  toastEl.classList.add('show');
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
    toastTimer = null;
  }, 2000);
}

let activeSaveSeq = 0;

export async function saveConfig(patch: DeepPartial<AuraConfig>): Promise<void> {
  const currentSeq = ++activeSaveSeq;
  try {
    const res = await window.sidecar.fetch('/api/config', {
      method: 'POST',
      body: JSON.stringify(patch)
    });
    if (currentSeq !== activeSaveSeq) return;
    if (res.ok) {
      const data = (await res.json()) as { config?: PanelConfigDTO };
      if (data.config) currentConfig = data.config;
      showToast('Configuration applied in real-time');
    } else {
      showToast('Save failed');
    }
  } catch (err) {
    if (currentSeq !== activeSaveSeq) return;
    console.error('saveConfig failed:', err);
    showToast('Network error');
  }
}

function patchSection<K extends PatchableSection>(
  section: K,
  partial: Partial<AuraConfig[K]>
): DeepPartial<AuraConfig> {
  if (currentConfig?.[section]) {
    currentConfig = {
      ...currentConfig,
      [section]: { ...currentConfig[section], ...partial }
    };
  }
  return { [section]: partial } as DeepPartial<AuraConfig>;
}

export function updateSegmentedUI(containerId: string, activeVal: string | number): void {
  const container = document.getElementById(containerId);
  if (!container) return;
  const target = String(activeVal);
  container.querySelectorAll('.segment-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-val') === target);
  });
}

function showReloadBanner(): void {
  const banner = document.getElementById('advanced-reload-banner');
  if (banner) banner.style.display = 'flex';
}

function populateFontSelect(
  selectId: string,
  defaultLabel: string,
  fonts: string[],
  selectedVal?: string
): void {
  const select = document.getElementById(selectId) as HTMLSelectElement | null;
  if (!select) return;

  select.innerHTML = '';

  const defOpt = document.createElement('option');
  defOpt.value = 'default';
  defOpt.textContent = defaultLabel;
  select.appendChild(defOpt);

  const optGroup = document.createElement('optgroup');
  optGroup.label = 'System Installed Fonts';
  if (
    selectedVal &&
    selectedVal !== 'default' &&
    selectedVal !== 'custom' &&
    !fonts.includes(selectedVal)
  ) {
    const configuredOpt = document.createElement('option');
    configuredOpt.value = selectedVal;
    configuredOpt.textContent = selectedVal;
    optGroup.appendChild(configuredOpt);
  }
  for (const font of fonts) {
    const opt = document.createElement('option');
    opt.value = font;
    opt.textContent = font;
    optGroup.appendChild(opt);
  }
  select.appendChild(optGroup);

  const customOpt = document.createElement('option');
  customOpt.value = 'custom';
  customOpt.textContent = 'Custom font name...';
  select.appendChild(customOpt);

  select.value = !selectedVal || selectedVal === 'default' ? 'default' : selectedVal;
}

function syncTypographyControls(config: PanelConfigDTO): void {
  const typo = config.typography;
  for (const spec of FONT_BINDINGS) {
    populateFontSelect(spec.selectId, 'Default', systemFontsList, typo?.[spec.selectField]);
    const select = document.getElementById(spec.selectId) as HTMLSelectElement | null;
    const row = document.getElementById(spec.rowId);
    const input = document.getElementById(spec.inputId) as HTMLInputElement | null;
    if (select && row) {
      row.style.display = select.value === 'custom' ? 'flex' : 'none';
      if (input) input.value = typo?.[spec.customField] || '';
    }
  }
  updateSegmentedUI('font-size-segmented', typo?.fontSize || 15);
}

export async function loadSystemFonts(): Promise<void> {
  try {
    const res = await window.sidecar.fetch('/api/system-fonts', { method: 'GET' });
    if (res.ok) {
      const data = (await res.json()) as { fonts?: unknown };
      if (Array.isArray(data.fonts)) {
        systemFontsList = data.fonts.filter((f): f is string => typeof f === 'string');
        if (currentConfig) {
          syncTypographyControls(currentConfig);
        }
      }
    }
  } catch (err) {
    console.error('loadSystemFonts failed:', err);
  }
}

export async function loadConfig(): Promise<void> {
  try {
    const res = await window.sidecar.fetch('/api/config', { method: 'GET' });
    if (!res.ok) return;
    const body = (await res.json()) as { config?: PanelConfigDTO };
    if (!body.config) return;
    const config = body.config;
    currentConfig = config;
    applyPanelTranslations(config.language);

    const langSelect = document.getElementById('select-language') as HTMLSelectElement | null;
    if (langSelect) langSelect.value = config.language || 'default';

    for (const seg of SEGMENTED_BINDINGS) {
      updateSegmentedUI(seg.id, seg.read(config));
    }

    const initialPreset =
      detectEffectiveTheme() === 'dark'
        ? config.presets?.dark || 'claude-dark'
        : config.presets?.light || 'high-contrast';
    syncPreset(initialPreset);

    syncTypographyControls(config);

    for (const spec of TOGGLE_BINDINGS) {
      const el = document.getElementById(spec.id) as HTMLInputElement | null;
      if (!el) continue;
      const sectionObj = config[spec.section] as unknown as Record<string, unknown> | undefined;
      const raw = sectionObj?.[spec.field];
      el.checked = spec.defaultTrue ? raw !== false : raw === true;
    }

    for (const spec of SELECT_BINDINGS) {
      const el = document.getElementById(spec.id) as HTMLSelectElement | null;
      if (!el) continue;
      const sectionObj = config[spec.section] as unknown as Record<string, unknown> | undefined;
      const raw = sectionObj?.[spec.field];
      el.value = typeof raw === 'string' && raw ? raw : spec.fallback;
    }
  } catch (err) {
    console.error('loadConfig failed:', err);
  }
}

function bindFontSelectAndCustomInput(opts: FontFieldBinding): void {
  const select = document.getElementById(opts.selectId) as HTMLSelectElement | null;
  const row = document.getElementById(opts.rowId);
  const input = document.getElementById(opts.inputId) as HTMLInputElement | null;

  select?.addEventListener('change', () => {
    const isCustom = select.value === 'custom';
    if (row) row.style.display = isCustom ? 'flex' : 'none';
    if (!isCustom) {
      void saveConfig(patchSection('typography', { [opts.selectField]: select.value }));
    } else {
      input?.focus();
    }
  });

  if (input) {
    const commit = () => {
      if (select?.value === 'custom') {
        void saveConfig(
          patchSection('typography', {
            [opts.selectField]: 'custom',
            [opts.customField]: input.value.trim()
          })
        );
      }
    };
    input.addEventListener('change', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        commit();
        input.blur();
      }
    });
  }
}

export function bindSettingsControls(): void {
  const langSelect = document.getElementById('select-language') as HTMLSelectElement | null;
  let langDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  langSelect?.addEventListener('change', () => {
    const language = normalizeLanguage(langSelect.value, 'default');
    applyPanelTranslations(language);

    if (langDebounceTimer) clearTimeout(langDebounceTimer);
    langDebounceTimer = setTimeout(() => {
      langDebounceTimer = null;
      void saveConfig({ language });
    }, 150);
  });

  for (const seg of SEGMENTED_BINDINGS) {
    document
      .getElementById(seg.id)
      ?.querySelectorAll('.segment-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const raw = btn.getAttribute('data-val') ?? '';
          const patch = seg.apply(raw);
          if (!patch) return;
          updateSegmentedUI(seg.id, raw);
          void saveConfig(patch);
        });
      });
  }

  for (const fontSpec of FONT_BINDINGS) {
    bindFontSelectAndCustomInput(fontSpec);
  }

  for (const spec of TOGGLE_BINDINGS) {
    const el = document.getElementById(spec.id) as HTMLInputElement | null;
    el?.addEventListener('change', () => {
      if (spec.requiresReload) showReloadBanner();
      void saveConfig(patchSection(spec.section, { [spec.field]: el.checked } as Partial<AuraConfig[typeof spec.section]>));
    });
  }

  for (const spec of SELECT_BINDINGS) {
    const el = document.getElementById(spec.id) as HTMLSelectElement | null;
    el?.addEventListener('change', () => {
      if (spec.requiresReload) showReloadBanner();
      void saveConfig(patchSection(spec.section, { [spec.field]: el.value } as Partial<AuraConfig[typeof spec.section]>));
    });
  }

  const advBtn = document.getElementById('btn-toggle-advanced-settings');
  const advContent = document.getElementById('advanced-settings-content');
  if (advBtn && advContent) {
    advBtn.addEventListener('click', () => {
      const isExpanded = advBtn.classList.contains('expanded');
      advBtn.classList.toggle('expanded', !isExpanded);
      advBtn.setAttribute('aria-expanded', String(!isExpanded));
      advContent.style.display = isExpanded ? 'none' : 'block';
    });
  }
}
