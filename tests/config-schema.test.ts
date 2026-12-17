import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyConfigPatch,
  createDefaultConfig,
  DEFAULT_EXPERIMENTAL_FLAGS,
  normalizeAuraConfig,
  resolveRuntimeModules,
  SUPPORTED_HOST_LANGUAGES
} from '../src/shared/config-schema';
import { resolveAuraStorageDirs } from '../src/shared/storage-paths';

describe('AuraConfig schema normalization & patch validation', () => {
  test('normalizeAuraConfig cleanly migrates legacy config keys and strips deprecated flags', () => {
    const migrated = normalizeAuraConfig({
      enabled: true,
      language: undefined,
      preset: 'vintage-deep',
      contextLimit: 512000,
      typography: { fontSize: 16 },
      modules: {
        i18n: true,
        metrics: false,
        composerWaxSeal: false,
        composerCollinear: false,
        composerHideArrows: false,
        deadlockHealer: false
      },
      advanced: {
        contextWindowSelector: true,
        defaultContextWindow: '512k',
        experimentalFlags: {
          'labs-concierge-agent': true,
          'context-window-selector': true,
          'enable-split-view': false
        }
      }
    });

    expect(migrated.language).toBe('zh-CN');
    expect(migrated.presets.dark).toBe('vintage-dark');
    expect(migrated.telemetry.enabled).toBe(false);
    expect(migrated.composer).toEqual({
      waxSeal: false,
      collinear: false,
      hideArrows: false
    });
    expect(migrated.modules.deadlockHealer).toBe(false);
    expect(migrated.advanced.experimentalFlags['labs-concierge-agent']).toBeUndefined();
    expect(migrated.advanced.experimentalFlags['context-window-selector']).toBeUndefined();
    expect(migrated.advanced.experimentalFlags['enable-split-view']).toBe(false);
    expect('contextWindowSelector' in (migrated.advanced as unknown as Record<string, unknown>)).toBe(false);
    expect('defaultContextWindow' in (migrated.advanced as unknown as Record<string, unknown>)).toBe(false);
    expect('contextLimit' in (migrated as unknown as Record<string, unknown>)).toBe(false);
    expect('preset' in (migrated as unknown as Record<string, unknown>)).toBe(false);
  });

  test('normalizeAuraConfig safely ingests live user config.json when present (read-only)', () => {
    const { configDir } = resolveAuraStorageDirs(
      process.platform,
      process.env,
      os.homedir(),
      path
    );
    const livePath = path.join(configDir, 'config.json');
    if (!fs.existsSync(livePath)) return;

    const raw = JSON.parse(fs.readFileSync(livePath, 'utf8'));
    const normalized = normalizeAuraConfig(raw);
    expect(['auto', 'light', 'dark']).toContain(normalized.channel);
    expect(['default', ...SUPPORTED_HOST_LANGUAGES]).toContain(normalized.language);
    expect(normalized.typography.fontSize).toBeGreaterThanOrEqual(10);
    expect(normalized.typography.fontSize).toBeLessThanOrEqual(28);
    expect(normalized.telemetry.interval).toBeGreaterThanOrEqual(500);
  });

  test('applyConfigPatch merges valid partial updates and rejects malformed input strictly', () => {
    const base = createDefaultConfig();
    const updated = applyConfigPatch(base, {
      language: 'zh-CN',
      presets: { dark: 'vintage-deep' },
      composer: { waxSeal: false },
      typography: { fontSize: 17 }
    });

    expect(updated.language).toBe('zh-CN');
    expect(updated.presets.dark).toBe('vintage-dark');
    expect(updated.presets.light).toBe('high-contrast');
    expect(updated.composer.waxSeal).toBe(false);
    expect(updated.composer.collinear).toBe(true);
    expect(updated.typography.fontSize).toBe(17);

    // 验证完整 Antigravity 内置语言及 ja-JP/ko-KR 兼容迁移
    const jaPatched = applyConfigPatch(base, { language: 'ja-JP' });
    expect(jaPatched.language).toBe('ja');

    const koPatched = applyConfigPatch(base, { language: 'ko-KR' });
    expect(koPatched.language).toBe('ko');

    for (const hostLang of SUPPORTED_HOST_LANGUAGES) {
      const patched = applyConfigPatch(base, { language: hostLang });
      expect(patched.language).toBe(hostLang);
    }

    const defPatched = applyConfigPatch(base, { language: 'default' });
    expect(defPatched.language).toBe('default');

    expect(base.modules.autoOpenOverview).toBe(true);
    const overviewDisabled = applyConfigPatch(base, { modules: { autoOpenOverview: false } });
    expect(overviewDisabled.modules.autoOpenOverview).toBe(false);
    expect(resolveRuntimeModules(overviewDisabled).autoOpenOverview).toBe(false);

    expect(() => applyConfigPatch(base, null)).toThrow();
    expect(() => applyConfigPatch(base, { channel: 'invalid' })).toThrow();
    expect(() => applyConfigPatch(base, { language: 'xx-INVALID' })).toThrow();
    expect(() => applyConfigPatch(base, { typography: { fontSize: 99 } })).toThrow();
    expect(() => applyConfigPatch(base, { telemetry: { interval: 100 } })).toThrow();
    expect(() => applyConfigPatch(base, { composer: { waxSeal: 'yes' } })).toThrow();
    expect(() => applyConfigPatch(base, { modules: { autoOpenOverview: 'true' } })).toThrow();
  });

  test('DEFAULT_EXPERIMENTAL_FLAGS matches preset config.json and preserves default desktop feature flags', () => {
    const presetPath = path.resolve(import.meta.dir, '../src/presets/config.json');
    const presetRaw = JSON.parse(fs.readFileSync(presetPath, 'utf8'));
    expect(presetRaw.advanced.experimentalFlags).toEqual(DEFAULT_EXPERIMENTAL_FLAGS);

    const merged = normalizeAuraConfig({
      advanced: {
        labsDeveloperMode: true,
        experimentalFlags: {
          'enable-split-view': false
        }
      }
    });
    expect(merged.advanced.experimentalFlags['enable-split-view']).toBe(false);
    expect(merged.advanced.experimentalFlags['enable-bottom-terminal-panel']).toBe(true);
    expect(merged.advanced.experimentalFlags['enable-conversation-groups']).toBe(true);
    expect(merged.advanced.experimentalFlags['enable-browser-subagent-webmcp']).toBe(true);
    expect(merged.advanced.releaseChannel).toBe('stable');
    expect(merged.advanced.isByoa).toBe(false);
    expect(merged.advanced.cde).toBe(false);
    expect(merged.advanced.isEnterpriseDisabled).toBe(false);
    expect(merged.advanced.hostVariant).toBe('default');
    expect(merged.advanced.enableMicrophone).toBe(false);

    const patched = applyConfigPatch(createDefaultConfig(), {
      advanced: {
        releaseChannel: 'internal',
        isByoa: true,
        cde: true,
        isEnterpriseDisabled: true,
        hostVariant: 'antigravity-ide',
        enableMicrophone: true
      }
    });
    expect(patched.advanced.releaseChannel).toBe('internal');
    expect(patched.advanced.isByoa).toBe(true);
    expect(patched.advanced.cde).toBe(true);
    expect(patched.advanced.isEnterpriseDisabled).toBe(true);
    expect(patched.advanced.hostVariant).toBe('antigravity-ide');
    expect(patched.advanced.enableMicrophone).toBe(true);
  });
});
