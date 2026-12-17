import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import {
  applyConfigPatch,
  createDefaultConfig,
  normalizeAuraConfig,
  resolveRuntimeModules
} from '../shared/config-schema';
import type {
  AuraConfig,
  BootPayload,
  ResolvedRuntimeModules,
  TypographyConfig
} from '../types';
import {
  AURA_CONFIG_DIR,
  CORE_DIR,
  EMBEDDED_ASSETS,
  getAppVersion,
  getFileMtimeSig,
  readCssWithImportsSafe,
  readJsonSafe,
  readTextSafe,
  writeFileAtomicSync
} from './paths';
import { hasSqlite } from './sqlite-proto';

const execFileAsync = promisify(execFile);

const CURATED_FALLBACK_FONTS = [
  'Anthropic Serif',
  'Anthropic Serif Web',
  'Anthropic Sans',
  'Anthropic Sans Web',
  'Anthropic Mono',
  'Anthropic Mono Web',
  'Georgia',
  'Sarasa UI SC',
  '更纱黑体 UI SC',
  'Sarasa Mono Slab SC',
  '等距更纱黑体 Slab SC',
  'PingFang SC',
  'LXGW WenKai',
  'JetBrains Mono',
  'Fira Code'
];

let cachedSystemFonts: string[] | null = null;
let cachedBundleSig = '';
let cachedInjectScript = '';
let cachedPatchVersion = '';
let currentCssBytes = 0;
let activeConfig: AuraConfig = createDefaultConfig();

export interface BundleStateSnapshot {
  injectScript: string;
  patchVersion: string;
  cssBytes: number;
  config: AuraConfig;
  modules: ResolvedRuntimeModules;
}

export function getActiveConfig(): AuraConfig {
  return activeConfig;
}

export function getBundleSnapshot(): BundleStateSnapshot {
  return {
    injectScript: cachedInjectScript,
    patchVersion: cachedPatchVersion,
    cssBytes: currentCssBytes,
    config: activeConfig,
    modules: resolveRuntimeModules(activeConfig, hasSqlite())
  };
}

function formatFontStackWithWeightFallback(rawName: string): string {
  const cleanKey = rawName.replace(/'/g, '');
  const baseKey = cleanKey
    .replace(/\s+(Regular|Medium|Bold|Light|Thin|SemiBold|Heavy|Black|W[0-9]+)$/i, '')
    .trim();
  return baseKey && baseKey !== cleanKey ? `'${cleanKey}', '${baseKey}'` : `'${cleanKey}'`;
}

export function resolveTypographyVars(typography: Partial<TypographyConfig> = {}): Record<string, string> {
  const primaryKey = (typography.primarySans || 'default').trim();
  const fallbackKey = (typography.fallbackSans || 'default').trim();
  const isCustomSans = primaryKey !== 'default' || fallbackKey !== 'default';

  let fullSans = '';
  if (isCustomSans) {
    let primarySans = '';
    if (primaryKey === 'default') {
      primarySans = 'system-ui, -apple-system, BlinkMacSystemFont';
    } else if (primaryKey === 'custom') {
      primarySans = (typography.customPrimarySans || '').trim() || 'system-ui';
    } else {
      primarySans = formatFontStackWithWeightFallback(primaryKey);
    }

    let fallbackSans = '';
    if (fallbackKey === 'default') {
      fallbackSans = "'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei'";
    } else if (fallbackKey === 'custom') {
      fallbackSans = (typography.customFallbackSans || '').trim() || "'PingFang SC'";
    } else {
      fallbackSans = formatFontStackWithWeightFallback(fallbackKey);
    }

    fullSans = `${primarySans}, ${fallbackSans}, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', system-ui, -apple-system, BlinkMacSystemFont, sans-serif`;
  }

  const monoKey = (typography.mono || 'default').trim();
  const isCustomMono = monoKey !== 'default';
  let mono = '';
  if (isCustomMono) {
    if (monoKey === 'custom') {
      mono = `${(typography.customMono || '').trim() || 'ui-monospace'}, ui-monospace, monospace`;
    } else {
      mono = `'${monoKey.replace(/'/g, '')}', ui-monospace, SFMono-Regular, Menlo, Monaco, monospace`;
    }
  }

  const fontSize = Number(typography.fontSize) || 15;
  const fontSizePx = `${fontSize}px`;

  return {
    '--ag-cfg-chat-font-size': fontSizePx,
    '--ag-chat-font-size': fontSizePx,
    '--ag-cfg-font-sans': isCustomSans ? fullSans : '',
    '--font-sans': isCustomSans ? fullSans : '',
    '--ag-cfg-font-mono': isCustomMono ? mono : ''
  };
}

export function resolveThemeAttrs(cfg: AuraConfig): Record<string, string | null> {
  const isCustomSans =
    cfg.typography.primarySans.trim() !== 'default' ||
    cfg.typography.fallbackSans.trim() !== 'default';
  const isCustomMono = cfg.typography.mono.trim() !== 'default';

  return {
    'data-ag-wax-seal': cfg.composer.waxSeal ? 'on' : 'off',
    'data-ag-collinear': cfg.composer.collinear ? 'on' : 'off',
    'data-ag-hide-arrows': cfg.composer.hideArrows ? 'on' : 'off',
    'data-ag-light-preset': cfg.presets.light,
    'data-ag-dark-preset': cfg.presets.dark,
    'data-ag-custom-font': isCustomSans ? 'true' : null,
    'data-ag-custom-mono': isCustomMono ? 'true' : null,
    'data-ag-custom-font-size': 'true'
  };
}

const MAX_PLUGIN_LOGO_BYTES = 64 * 1024;
const LOGO_MIME_BY_EXT: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function readLogoAsDataUri(filePath: string): string {
  try {
    const ext = path.extname(filePath).toLowerCase();
    const mime = LOGO_MIME_BY_EXT[ext];
    if (!mime) return '';
    const st = fs.statSync(filePath);
    if (!st.isFile() || st.size === 0 || st.size > MAX_PLUGIN_LOGO_BYTES) return '';
    const buf = fs.readFileSync(filePath);
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return '';
  }
}

const pluginLogoCache = new Map<
  string,
  { sig: string; watchedPaths: string[]; logos: Record<string, string> }
>();

export function collectInstalledPluginLogos(homeDir = os.homedir()): Record<string, string> {
  const cached = pluginLogoCache.get(homeDir);
  if (cached) {
    const nextSig = cached.watchedPaths.map(getFileMtimeSig).join('|');
    if (nextSig === cached.sig) {
      return { ...cached.logos };
    }
  }

  const logos: Record<string, string> = {};
  const roots = [
    path.join(homeDir, '.gemini', 'config', 'plugins'),
    path.join(homeDir, '.gemini', 'antigravity', 'builtin', 'plugins')
  ];
  const watchedPaths: string[] = [...roots];

  const fallbackRelPaths = [
    'assets/logo.svg',
    'assets/logo.webp',
    'assets/logo.png',
    'icon.svg',
    'icon.png',
    'icon.webp'
  ];

  for (const root of roots) {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
      const pluginDir = path.join(root, entry.name);
      watchedPaths.push(pluginDir);
      const manifestCandidates = [
        path.join(pluginDir, 'plugin.json'),
        path.join(pluginDir, '.claude-plugin', 'plugin.json')
      ];
      let declaredName = '';
      let declaredLogo = '';
      for (const mPath of manifestCandidates) {
        if (!fs.existsSync(mPath)) continue;
        watchedPaths.push(mPath);
        const manifest = readJsonSafe<Record<string, unknown>>(mPath, {});
        if (typeof manifest.name === 'string' && manifest.name.trim()) {
          declaredName = manifest.name.trim();
        }
        if (typeof manifest.logo === 'string' && manifest.logo.trim()) {
          declaredLogo = manifest.logo.trim();
          break;
        }
      }

      const candidateFiles: string[] = [];
      if (declaredLogo && !/^https?:\/\//i.test(declaredLogo) && !declaredLogo.startsWith('data:')) {
        const resolved = path.resolve(pluginDir, declaredLogo);
        if (resolved.startsWith(path.resolve(pluginDir) + path.sep)) {
          candidateFiles.push(resolved);
        }
      }
      for (const rel of fallbackRelPaths) {
        candidateFiles.push(path.join(pluginDir, rel));
      }

      let dataUri = '';
      let matchedFile = '';
      for (const candidate of candidateFiles) {
        dataUri = readLogoAsDataUri(candidate);
        if (dataUri) {
          matchedFile = candidate;
          watchedPaths.push(candidate);
          break;
        }
      }
      if (!dataUri) continue;

      const fileUri = pathToFileURL(pluginDir).href;
      logos[entry.name] = dataUri;
      logos[pluginDir] = dataUri;
      logos[fileUri] = dataUri;
      if (declaredName) logos[declaredName] = dataUri;
      if (matchedFile) {
        logos[matchedFile] = dataUri;
        logos[pathToFileURL(matchedFile).href] = dataUri;
      }
    }
  }

  pluginLogoCache.set(homeDir, {
    sig: watchedPaths.map(getFileMtimeSig).join('|'),
    watchedPaths,
    logos
  });
  return { ...logos };
}

export function rebuildBundleIfNeeded(force = false): boolean {
  const diskThemePath = path.join(CORE_DIR, 'theme.css');
  const diskRuntimePath = path.join(CORE_DIR, 'runtime.js');
  const hasDiskCore = fs.existsSync(diskThemePath) && fs.existsSync(diskRuntimePath);
  const coreSig =
    hasDiskCore || !EMBEDDED_ASSETS
      ? [diskThemePath, diskRuntimePath].map(getFileMtimeSig).join('|')
      : `embedded:${getAppVersion()}`;
  const userFiles = [
    path.join(AURA_CONFIG_DIR, 'config.json'),
    path.join(AURA_CONFIG_DIR, 'custom.css'),
    path.join(AURA_CONFIG_DIR, 'custom.js')
  ];

  const sig = `${coreSig}|${userFiles.map(getFileMtimeSig).join('|')}`;
  if (!force && sig === cachedBundleSig && cachedInjectScript) {
    return false;
  }

  const rawUserCfg = readJsonSafe<unknown>(path.join(AURA_CONFIG_DIR, 'config.json'), {});
  const normalizedCfg = normalizeAuraConfig(rawUserCfg);
  const modules = resolveRuntimeModules(normalizedCfg, hasSqlite());

  const typoVars = resolveTypographyVars(normalizedCfg.typography);
  const mergedThemeVars: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...typoVars, ...normalizedCfg.themeVars })) {
    if (v) mergedThemeVars[k] = v;
  }
  activeConfig = { ...normalizedCfg, themeVars: mergedThemeVars };

  const baseCss = hasDiskCore
    ? readCssWithImportsSafe(diskThemePath, EMBEDDED_ASSETS?.coreThemeCss ?? '')
    : EMBEDDED_ASSETS
      ? EMBEDDED_ASSETS.coreThemeCss
      : readCssWithImportsSafe(diskThemePath, '');
  const customCss = modules.customCss ? readTextSafe(path.join(AURA_CONFIG_DIR, 'custom.css'), '') : '';
  currentCssBytes = Buffer.byteLength(baseCss, 'utf8') + Buffer.byteLength(customCss, 'utf8');

  const customJs = modules.customJs ? readTextSafe(path.join(AURA_CONFIG_DIR, 'custom.js'), '') : '';
  const runtimeTemplate = hasDiskCore
    ? readTextSafe(diskRuntimePath, EMBEDDED_ASSETS?.coreRuntimeJs ?? '')
    : EMBEDDED_ASSETS
      ? EMBEDDED_ASSETS.coreRuntimeJs
      : readTextSafe(diskRuntimePath, '');

  const hash = crypto
    .createHash('sha256')
    .update(String(normalizedCfg.enabled))
    .update(normalizedCfg.language)
    .update(runtimeTemplate)
    .update(baseCss)
    .update(customCss)
    .update(customJs)
    .update(
      JSON.stringify({
        presets: normalizedCfg.presets,
        modules,
        titlebar: normalizedCfg.titlebar,
        themeVars: mergedThemeVars,
        selectors: normalizedCfg.selectors,
        advanced: normalizedCfg.advanced
      })
    )
    .digest('hex')
    .slice(0, 8);

  cachedPatchVersion = `v${getAppVersion()}-${hash}`;

  const homeDir = os.homedir();
  const pluginLogos = collectInstalledPluginLogos(homeDir);

  const bootPayload: BootPayload = {
    version: cachedPatchVersion,
    platform: process.platform,
    homeDir,
    pluginLogos,
    enabled: normalizedCfg.enabled,
    language: normalizedCfg.language,
    themeMode: normalizedCfg.channel,
    preset: normalizedCfg.presets.light,
    presets: normalizedCfg.presets,
    cssText: baseCss,
    customCss,
    themeVars: mergedThemeVars,
    advanced: normalizedCfg.advanced,
    modules,
    selectors: normalizedCfg.selectors,
    config: activeConfig,
    customJs
  };

  const payloadJson = JSON.stringify(bootPayload);
  cachedInjectScript = runtimeTemplate.includes('})(__AG_BOOT_PAYLOAD__);')
    ? runtimeTemplate.replace('})(__AG_BOOT_PAYLOAD__);', () => `})(${payloadJson});`)
    : `(function(){globalThis.__AG_BOOT_PAYLOAD__=${payloadJson};try{\n${runtimeTemplate}\n}finally{try{delete globalThis.__AG_BOOT_PAYLOAD__;}catch{}}})();`;

  cachedBundleSig = sig;
  return true;
}

export function loadAndNormalizeDiskConfig(): AuraConfig {
  const raw = readJsonSafe<unknown>(path.join(AURA_CONFIG_DIR, 'config.json'), {});
  return normalizeAuraConfig(raw);
}

export function saveConfigPatch(rawPatch: unknown): {
  nextConfig: AuraConfig;
  bundleChanged: boolean;
  languageChanged: boolean;
} {
  const userCfgPath = path.join(AURA_CONFIG_DIR, 'config.json');
  const prevConfig = loadAndNormalizeDiskConfig();
  const nextConfig = applyConfigPatch(prevConfig, rawPatch);
  const languageChanged = prevConfig.language !== nextConfig.language;

  writeFileAtomicSync(userCfgPath, JSON.stringify(nextConfig, null, 2) + '\n');

  const bundleChanged = rebuildBundleIfNeeded(true);
  return { nextConfig: activeConfig, bundleChanged, languageChanged };
}

async function listFcFonts(): Promise<string[]> {
  const candidates = ['fc-list', '/opt/homebrew/bin/fc-list', '/usr/local/bin/fc-list'];
  for (const bin of candidates) {
    if (bin.startsWith('/') && !fs.existsSync(bin)) continue;
    try {
      const { stdout } = await execFileAsync(bin, [':', 'family'], {
        encoding: 'utf8',
        timeout: 1500
      });
      const parsed = stdout
        .split('\n')
        .flatMap((line) => line.split(','))
        .map((f) => f.trim())
        .filter((f) => f && !f.startsWith('.'));
      if (parsed.length > 0) return parsed;
    } catch {
      // Try next candidate
    }
  }
  return [];
}

export async function getSystemFonts(
  queryHostFonts: () => Promise<string[]>
): Promise<string[]> {
  if (cachedSystemFonts && cachedSystemFonts.length > 0) {
    return cachedSystemFonts;
  }

  const fontSet = new Set<string>(CURATED_FALLBACK_FONTS);
  let discoveredSystemFont = false;

  try {
    const hostFonts = await queryHostFonts();
    for (const f of hostFonts) {
      if (f) {
        fontSet.add(f);
        discoveredSystemFont = true;
      }
    }
  } catch {
    // Non-fatal: host window may not expose queryLocalFonts
  }

  const fcFonts = await listFcFonts();
  for (const f of fcFonts) {
    fontSet.add(f);
    discoveredSystemFont = true;
  }

  const sorted = Array.from(fontSet).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' })
  );
  // Only cache once real system enumeration succeeded; early calls before CDP target attach remain refreshable
  if (discoveredSystemFont) {
    cachedSystemFonts = sorted;
  }
  return sorted;
}
