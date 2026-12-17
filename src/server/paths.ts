import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveAuraStorageDirs } from '../shared/storage-paths';
import type { EmbeddedAssets } from '../types';

declare const __AURA_VERSION__: string | undefined;
declare const __AURA_EMBEDDED_ASSETS__: EmbeddedAssets | undefined;

export const EMBEDDED_ASSETS: EmbeddedAssets | null = (() => {
  try {
    // Reference the compile-time define exactly once so Bun never duplicates the embedded JSON literal.
    return __AURA_EMBEDDED_ASSETS__ ?? null;
  } catch {
    return null;
  }
})();

export const HERE = path.dirname(fileURLToPath(import.meta.url));

function resolveDir(prodSub: string, devSub: string): string {
  const prodPath = path.join(HERE, prodSub);
  if (fs.existsSync(prodPath)) return prodPath;
  const devPath = path.resolve(HERE, devSub);
  if (fs.existsSync(devPath)) return devPath;
  return prodPath;
}

export const CORE_DIR = resolveDir('core', '../injection');
export const TEMPLATE_USER_DIR = resolveDir('user', '../presets');
const RESOLVED_AURA_DIRS = resolveAuraStorageDirs(process.platform, process.env, os.homedir(), path);
export const AURA_CONFIG_DIR = RESOLVED_AURA_DIRS.configDir;
export const AURA_CACHE_DIR = RESOLVED_AURA_DIRS.cacheDir;
export const ASSETS_DIR = resolveDir('assets', '../../assets');
export const ANTIGRAVITY_DATA_DIR = path.join(os.homedir(), '.gemini', 'antigravity');
export const ANTIGRAVITY_CLI_DATA_DIR =
  process.env.ANTIGRAVITY_CLI_DATA_DIR || path.join(os.homedir(), '.gemini', 'antigravity-cli');
export const CLAUDE_CODE_DATA_DIR =
  process.env.CLAUDE_CONFIG_DIR?.trim() || path.join(os.homedir(), '.claude');
export const CONVERSATIONS_DIR = path.join(ANTIGRAVITY_DATA_DIR, 'conversations');
export const UUID_RE = /^[0-9a-f-]{36}$/i;
export const DEFAULT_CORE_WEB_PORT = 51980;

export function resolveAntigravityAppSupportDir(
  platform: NodeJS.Platform = process.platform,
  env: Record<string, string | undefined> = process.env,
  homeDir: string = os.homedir()
): string {
  if (platform === 'darwin') {
    return path.join(homeDir, 'Library', 'Application Support', 'Antigravity');
  }
  if (platform === 'win32') {
    const appData = env.APPDATA || path.join(homeDir, 'AppData', 'Roaming');
    return path.join(appData, 'Antigravity');
  }
  const configHome = env.XDG_CONFIG_HOME || path.join(homeDir, '.config');
  return path.join(configHome, 'Antigravity');
}

export function resolveCoreWebPort(env: Record<string, string | undefined> = process.env): number {
  const raw = Number(env.AURA_WEB_PORT || DEFAULT_CORE_WEB_PORT);
  return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_CORE_WEB_PORT;
}

export function resolveCoreServerEntryPath(baseDir: string = HERE): string | null {
  const auraHome =
    process.env.AURA_HOME?.trim() || path.join(os.homedir(), '.local', 'share', 'aura');
  const candidates = [
    path.join(baseDir, 'web-server', 'cli.mjs'),
    path.resolve(baseDir, '../../../../aura.mjs'),
    path.resolve(baseDir, '../../../aura.mjs'),
    path.resolve(baseDir, '../../../server/cli.mjs'),
    path.resolve(baseDir, '../../../../server/cli.mjs'),
    path.resolve(baseDir, '../../dist/server/cli.mjs'),
    path.join(auraHome, 'aura.mjs')
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

export async function isCoreWebServerAlive(port: number, timeoutMs = 500): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/status`, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function writeFileAtomicSync(
  filePath: string,
  content: string | Uint8Array,
  mode?: number
): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    const opts: fs.WriteFileOptions =
      typeof content === 'string'
        ? mode !== undefined
          ? { encoding: 'utf8', mode }
          : 'utf8'
        : mode !== undefined
          ? { mode }
          : {};
    fs.writeFileSync(tmpPath, content, opts);
    fs.renameSync(tmpPath, filePath);
  } finally {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
  }
}

export function detectRuntimeClientSource(
  env: Record<string, string | undefined> = process.env
): 'app' | 'cli' {
  const explicit = env.AURA_CLIENT_SOURCE?.trim().toLowerCase();
  if (explicit === 'cli' || explicit === 'app') return explicit;
  const pluginData = env.PLUGIN_DATA || env.ANTIGRAVITY_EXECUTABLE_DATA_DIR || '';
  if (pluginData.includes('antigravity-cli')) return 'cli';
  return 'app';
}

export const RUNTIME_CLIENT_SOURCE = detectRuntimeClientSource();

export function readJsonSafe<T>(filePath: string, fallback: T): T {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export function readTextSafe(filePath: string, fallback = ''): string {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return fallback;
  }
}

export function readCssWithImportsSafe(filePath: string, fallback = ''): string {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const content = fs.readFileSync(filePath, 'utf8');
    const baseDir = path.dirname(filePath);
    return content.replace(/@import\s+['"]([^'"]+)['"];?/g, (match, relPath) => {
      const fullPath = path.resolve(baseDir, relPath);
      if (fs.existsSync(fullPath)) {
        return readCssWithImportsSafe(fullPath, '');
      }
      return match;
    });
  } catch {
    return fallback;
  }
}

const cssImportPathCache = new Map<string, { sig: string; imports: string[] }>();

export function getFileMtimeSig(filePath: string): string {
  try {
    const st = fs.statSync(filePath);
    const rootSig = `${st.mtimeMs}:${st.size}`;
    if (!filePath.endsWith('.css')) return rootSig;

    let cached = cssImportPathCache.get(filePath);
    if (!cached || cached.sig !== rootSig) {
      const content = fs.readFileSync(filePath, 'utf8');
      const baseDir = path.dirname(filePath);
      const imports: string[] = [];
      for (const m of content.matchAll(/@import\s+['"]([^'"]+)['"];?/g)) {
        imports.push(path.resolve(baseDir, m[1]));
      }
      cached = { sig: rootSig, imports };
      cssImportPathCache.set(filePath, cached);
    }

    let sig = rootSig;
    for (const subPath of cached.imports) {
      try {
        const subSt = fs.statSync(subPath);
        sig += `;${subSt.mtimeMs}:${subSt.size}`;
      } catch {}
    }
    return sig;
  } catch {
    return '0:0';
  }
}

export function getAppVersion(): string {
  if (typeof __AURA_VERSION__ === 'string' && __AURA_VERSION__) {
    return __AURA_VERSION__;
  }
  const pkg = readJsonSafe<{ version?: string }>(path.resolve(HERE, '../../package.json'), {});
  return pkg.version || '0.1.0';
}

export function initDataDirectory(): void {
  try {
    if (!fs.existsSync(AURA_CONFIG_DIR)) {
      fs.mkdirSync(AURA_CONFIG_DIR, { recursive: true });
    }
    if (!fs.existsSync(AURA_CACHE_DIR)) {
      fs.mkdirSync(AURA_CACHE_DIR, { recursive: true });
    }
    const seedFiles = ['config.json', 'custom.css', 'custom.js'];
    for (const file of seedFiles) {
      const dest = path.join(AURA_CONFIG_DIR, file);
      const src = path.join(TEMPLATE_USER_DIR, file);
      if (!fs.existsSync(dest) && fs.existsSync(src)) {
        fs.copyFileSync(src, dest);
      }
    }
  } catch (err) {
    console.error('[Sidecar Engine] Failed to initialize data directory:', err);
  }
}
