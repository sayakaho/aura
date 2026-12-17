/**
 * Aura Dashboard · Multi-Target Distribution Build System (Bun)
 *
 * Produces decoupled build artifacts under `dist/`:
 *  1. `dist/server/`             - Self-contained fixed-port Aura Server, multi-harness backend & `web/` UI
 *  2. `dist/plugins/<harness>/`  - Harness-specific plugin bundles & generated configs
 *                                  (antigravity, claude-code, codex, opencode, ...)
 */

import { build } from 'bun';
import fs from 'node:fs';
import path from 'node:path';
import {
  getHarnessPluginTarget,
  HARNESS_PLUGIN_TARGETS,
  listHarnessPluginTargetIds,
  writeGeneratedConfigFiles
} from '../src/harness-targets/targets';
import type { HarnessPluginTarget, PluginBuildMetadata } from '../src/harness-targets/types';
import type { EmbeddedAssets } from '../src/types';

const ROOT_DIR = path.resolve(import.meta.dir, '..');
const SRC_DIR = path.join(ROOT_DIR, 'src');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const SERVER_DIST_DIR = path.join(DIST_DIR, 'server');
const AGENT_DIST_DIR = path.join(DIST_DIR, 'agent');
const CLI_DIST_DIR = path.join(DIST_DIR, 'cli');
const WEB_DIST_DIR = path.join(SERVER_DIST_DIR, 'web');

function ensureDir(dirPath: string): void {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

/**
 * Cleans directory contents while keeping the directory inode intact so plugin symlinks never break.
 */
function cleanDirContents(dirPath: string): void {
  ensureDir(dirPath);
  for (const entry of fs.readdirSync(dirPath)) {
    fs.rmSync(path.join(dirPath, entry), { recursive: true, force: true });
  }
}

function copyFileSafe(src: string, dest: string): void {
  if (!fs.existsSync(src)) return;
  ensureDir(path.dirname(dest));
  fs.copyFileSync(src, dest);
}

function copyDirRecursive(src: string, dest: string, excludeNames?: ReadonlySet<string>): void {
  if (!fs.existsSync(src)) return;
  ensureDir(dest);
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (excludeNames?.has(entry.name)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, destPath, excludeNames);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function readBuildMetadata(): PluginBuildMetadata {
  const pkgPath = path.join(ROOT_DIR, 'package.json');
  const pluginPath = path.join(ROOT_DIR, 'plugin.json');
  const pkg = fs.existsSync(pkgPath)
    ? (JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as Record<string, any>)
    : {};
  const plugin = fs.existsSync(pluginPath)
    ? (JSON.parse(fs.readFileSync(pluginPath, 'utf8')) as Record<string, any>)
    : {};

  return {
    name: String(plugin.name || pkg.name || 'aura-dashboard'),
    displayName: String(plugin.displayName || 'Aura Dashboard'),
    version: String(pkg.version || plugin.version || '0.1.0'),
    description: String(
      plugin.description ||
        pkg.description ||
        'AI harness performance analytics and interface suite'
    ),
    homepage: plugin.homepage || pkg.homepage,
    repository:
      typeof plugin.repository === 'string'
        ? plugin.repository
        : typeof pkg.repository?.url === 'string'
          ? pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, '')
          : undefined,
    author: plugin.author || pkg.author,
    keywords: Array.isArray(pkg.keywords) ? pkg.keywords : undefined,
    suggestedPrompts: Array.isArray(plugin.suggestedPrompts)
      ? plugin.suggestedPrompts
      : undefined
  };
}

export interface BuildTargetSelection {
  web: boolean;
  server: boolean;
  agent: boolean;
  cli: boolean;
  plugins: HarnessPluginTarget[];
  webPort: number;
  embedServer: boolean;
}

export function parseBuildArgs(argv: string[]): {
  watch: boolean;
  selection: BuildTargetSelection;
} {
  let watch = false;
  let webPort = 51980;
  let embedServer = false;
  const rawTargets: string[] = [];

  for (const arg of argv) {
    if (arg === '--watch') {
      watch = true;
    } else if (arg === '--embed-server') {
      embedServer = true;
    } else if (arg.startsWith('--target=')) {
      rawTargets.push(arg.slice('--target='.length).trim());
    } else if (arg.startsWith('--web-port=')) {
      const p = Number(arg.slice('--web-port='.length));
      if (Number.isInteger(p) && p > 0) webPort = p;
    }
  }

  if (rawTargets.length === 0 || rawTargets.includes('all')) {
    return {
      watch,
      selection: {
        web: true,
        server: true,
        agent: true,
        cli: true,
        plugins: [...HARNESS_PLUGIN_TARGETS],
        webPort,
        embedServer
      }
    };
  }

  let buildWeb = false;
  let buildServer = false;
  let buildAgent = false;
  let buildCli = false;
  const pluginMap = new Map<string, HarnessPluginTarget>();

  for (const token of rawTargets) {
    for (const part of token.split(',').map((s) => s.trim()).filter(Boolean)) {
      if (part === 'web') {
        buildWeb = true;
      } else if (part === 'server') {
        buildServer = true;
        buildWeb = true;
      } else if (part === 'agent') {
        buildAgent = true;
      } else if (part === 'cli') {
        buildCli = true;
        buildWeb = true;
        for (const t of HARNESS_PLUGIN_TARGETS) {
          pluginMap.set(t.id, t);
        }
      } else if (part === 'plugins') {
        buildWeb = true;
        buildServer = true;
        for (const t of HARNESS_PLUGIN_TARGETS) {
          pluginMap.set(t.id, t);
        }
      } else if (part.startsWith('plugin:')) {
        const id = part.slice('plugin:'.length);
        const found = getHarnessPluginTarget(id);
        if (!found) {
          throw new Error(
            `Unknown harness plugin target "${id}". Available: ${listHarnessPluginTargetIds().join(', ')}`
          );
        }
        if (found.includeSidecarRuntime) {
          buildWeb = true;
          buildServer = true;
        }
        pluginMap.set(found.id, found);
      } else {
        throw new Error(`Unknown build target "${part}".`);
      }
    }
  }

  return {
    watch,
    selection: {
      web: buildWeb,
      server: buildServer,
      agent: buildAgent,
      cli: buildCli,
      plugins: Array.from(pluginMap.values()),
      webPort,
      embedServer
    }
  };
}

async function buildWebTarget(shouldMinify: boolean): Promise<void> {
  cleanDirContents(WEB_DIST_DIR);

  const webHtml = fs.readFileSync(path.join(SRC_DIR, 'web', 'index.html'), 'utf8');
  const [webClientRes, webCssRes] = await Promise.all([
    build({
      entrypoints: [path.join(SRC_DIR, 'web', 'index.ts')],
      minify: shouldMinify,
      sourcemap: 'none',
      target: 'browser',
      format: 'iife',
      conditions: ['production', 'browser', 'module', 'import', 'default']
    }),
    build({
      entrypoints: [path.join(SRC_DIR, 'web', 'styles.css')],
      minify: shouldMinify
    })
  ]);

  if (!webClientRes.success || webClientRes.outputs.length === 0) {
    throw new Error(`Web console client build failed:\n${webClientRes.logs.map(String).join('\n')}`);
  }
  if (!webCssRes.success || webCssRes.outputs.length === 0) {
    throw new Error(`Web console CSS bundling failed:\n${webCssRes.logs.map(String).join('\n')}`);
  }

  const webJs = await webClientRes.outputs[0].text();
  const webCss = await webCssRes.outputs[0].text();

  fs.writeFileSync(path.join(WEB_DIST_DIR, 'index.html'), webHtml, 'utf8');
  fs.writeFileSync(path.join(WEB_DIST_DIR, 'web.js'), webJs, 'utf8');
  fs.writeFileSync(path.join(WEB_DIST_DIR, 'web.css'), webCss, 'utf8');
  copyFileSafe(path.join(ROOT_DIR, 'assets', 'logo.webp'), path.join(WEB_DIST_DIR, 'logo.webp'));
}

async function buildServerTarget(
  meta: PluginBuildMetadata,
  shouldMinify: boolean
): Promise<void> {
  cleanDirContents(SERVER_DIST_DIR);

  const serverRes = await build({
    entrypoints: [path.join(SRC_DIR, 'server', 'web-standalone.ts')],
    outdir: SERVER_DIST_DIR,
    naming: 'cli.mjs',
    minify: shouldMinify,
    sourcemap: 'none',
    target: 'node',
    format: 'esm',
    external: ['node:sqlite', 'bun:sqlite'],
    define: {
      __AURA_VERSION__: JSON.stringify(meta.version)
    }
  });
  if (!serverRes.success) {
    throw new Error(`Standalone server build failed:\n${serverRes.logs.map(String).join('\n')}`);
  }

  const serverPkg = {
    name: 'aura-server',
    version: meta.version,
    description: 'Standalone Aura Web Console server (local single-machine & self-hosted multi-device hub)',
    type: 'module',
    bin: {
      'aura-server': './cli.mjs'
    }
  };
  fs.writeFileSync(
    path.join(SERVER_DIST_DIR, 'package.json'),
    JSON.stringify(serverPkg, null, 2) + '\n',
    'utf8'
  );

  const wasmSrcPath = path.join(ROOT_DIR, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  copyFileSafe(wasmSrcPath, path.join(SERVER_DIST_DIR, 'sql-wasm.wasm'));
}

async function buildAgentTarget(
  meta: PluginBuildMetadata,
  shouldMinify: boolean
): Promise<void> {
  cleanDirContents(AGENT_DIST_DIR);

  const agentRes = await build({
    entrypoints: [path.join(SRC_DIR, 'agent', 'index.ts')],
    outdir: AGENT_DIST_DIR,
    naming: 'cli.mjs',
    minify: shouldMinify,
    sourcemap: 'none',
    target: 'node',
    format: 'esm',
    external: ['node:sqlite'],
    define: {
      __AURA_VERSION__: JSON.stringify(meta.version)
    }
  });
  if (!agentRes.success) {
    throw new Error(`Standalone agent build failed:\n${agentRes.logs.map(String).join('\n')}`);
  }

  const agentPkg = {
    name: 'aura-agent',
    version: meta.version,
    description: 'Standalone Aura telemetry collector & remote sync agent (self-hosted hub or Cloudflare)',
    type: 'module',
    bin: {
      'aura-agent': './cli.mjs'
    }
  };
  fs.writeFileSync(
    path.join(AGENT_DIST_DIR, 'package.json'),
    JSON.stringify(agentPkg, null, 2) + '\n',
    'utf8'
  );

  const wasmSrcPath = path.join(ROOT_DIR, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  copyFileSafe(wasmSrcPath, path.join(AGENT_DIST_DIR, 'sql-wasm.wasm'));
}

async function buildCliTarget(
  meta: PluginBuildMetadata,
  shouldMinify: boolean
): Promise<void> {
  cleanDirContents(CLI_DIST_DIR);

  const cliRes = await build({
    entrypoints: [path.join(SRC_DIR, 'cli', 'index.ts')],
    outdir: CLI_DIST_DIR,
    naming: 'aura.mjs',
    minify: shouldMinify,
    sourcemap: 'none',
    target: 'node',
    format: 'esm',
    external: ['node:sqlite', 'bun:sqlite'],
    define: {
      __AURA_VERSION__: JSON.stringify(meta.version)
    }
  });
  if (!cliRes.success) {
    throw new Error(`Unified Aura CLI build failed:\n${cliRes.logs.map(String).join('\n')}`);
  }

  const cliEntryPath = path.join(CLI_DIST_DIR, 'aura.mjs');
  const rawEntry = fs.readFileSync(cliEntryPath, 'utf8');
  if (!rawEntry.startsWith('#!/usr/bin/env node')) {
    fs.writeFileSync(cliEntryPath, `#!/usr/bin/env node\n${rawEntry}`, 'utf8');
  }
  fs.chmodSync(cliEntryPath, 0o755);

  const cliPkg = {
    name: meta.name,
    version: meta.version,
    description: meta.description,
    type: 'module',
    bin: {
      aura: './aura.mjs'
    }
  };
  fs.writeFileSync(
    path.join(CLI_DIST_DIR, 'package.json'),
    JSON.stringify(cliPkg, null, 2) + '\n',
    'utf8'
  );

  const wasmSrcPath = path.join(ROOT_DIR, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  copyFileSafe(wasmSrcPath, path.join(CLI_DIST_DIR, 'sql-wasm.wasm'));
  copyDirRecursive(WEB_DIST_DIR, path.join(CLI_DIST_DIR, 'web'));

  // Exclude embedded web-server duplicate from bundled plugins; sidecar resolves ../../../../aura.mjs directly.
  const excludeDuplicateServer = new Set(['web-server']);
  for (const target of HARNESS_PLUGIN_TARGETS) {
    const builtPluginDir = path.join(DIST_DIR, target.outputSubdir);
    if (fs.existsSync(builtPluginDir)) {
      copyDirRecursive(
        builtPluginDir,
        path.join(CLI_DIST_DIR, 'plugins', target.id),
        excludeDuplicateServer
      );
    }
  }
}

async function buildAntigravitySidecarRuntime(
  pluginDir: string,
  meta: PluginBuildMetadata,
  selection: BuildTargetSelection,
  isDev: boolean,
  shouldMinify: boolean
): Promise<void> {
  const sidecarDir = path.join(pluginDir, 'sidecars', 'dashboard');
  const userDir = path.join(sidecarDir, 'user');
  ensureDir(sidecarDir);
  ensureDir(userDir);

  const cacheBustToken = `${meta.version}-${Date.now()}`;
  const rawHtml = fs.readFileSync(path.join(SRC_DIR, 'panel', 'index.html'), 'utf8');
  const panelHtml = rawHtml.replace(/__AURA_VERSION__/g, cacheBustToken);

  const [clientRes, runtimeRes, panelCssRes, themeCssRes] = await Promise.all([
    build({
      entrypoints: [path.join(SRC_DIR, 'panel', 'index.ts')],
      minify: shouldMinify,
      sourcemap: 'none',
      target: 'browser',
      format: 'iife'
    }),
    build({
      entrypoints: [path.join(SRC_DIR, 'injection', 'index.ts')],
      minify: shouldMinify,
      sourcemap: 'none',
      target: 'browser',
      format: 'iife'
    }),
    build({
      entrypoints: [path.join(SRC_DIR, 'panel', 'styles.css')],
      minify: shouldMinify
    }),
    build({
      entrypoints: [path.join(SRC_DIR, 'injection', 'theme.css')],
      minify: shouldMinify
    })
  ]);

  if (!clientRes.success || clientRes.outputs.length === 0) {
    throw new Error(`Client build failed:\n${clientRes.logs.map(String).join('\n')}`);
  }
  if (!runtimeRes.success || runtimeRes.outputs.length === 0) {
    throw new Error(`Injection runtime build failed:\n${runtimeRes.logs.map(String).join('\n')}`);
  }
  if (!panelCssRes.success || panelCssRes.outputs.length === 0) {
    throw new Error(`Panel CSS bundling failed:\n${panelCssRes.logs.map(String).join('\n')}`);
  }
  if (!themeCssRes.success || themeCssRes.outputs.length === 0) {
    throw new Error(`Theme CSS bundling failed:\n${themeCssRes.logs.map(String).join('\n')}`);
  }

  const embeddedAssets: EmbeddedAssets = {
    panelHtml,
    panelCss: await panelCssRes.outputs[0].text(),
    panelJs: await clientRes.outputs[0].text(),
    coreThemeCss: await themeCssRes.outputs[0].text(),
    coreRuntimeJs: await runtimeRes.outputs[0].text()
  };

  const coreDir = path.join(sidecarDir, 'core');
  ensureDir(coreDir);
  fs.writeFileSync(path.join(sidecarDir, 'index.html'), embeddedAssets.panelHtml, 'utf8');
  fs.writeFileSync(path.join(sidecarDir, 'app.js'), embeddedAssets.panelJs, 'utf8');
  fs.writeFileSync(path.join(sidecarDir, 'styles.css'), embeddedAssets.panelCss, 'utf8');
  fs.writeFileSync(path.join(coreDir, 'theme.css'), embeddedAssets.coreThemeCss, 'utf8');
  fs.writeFileSync(path.join(coreDir, 'runtime.js'), embeddedAssets.coreRuntimeJs, 'utf8');

  const [serverRes, metricsRes] = await Promise.all([
    build({
      entrypoints: [path.join(SRC_DIR, 'server', 'index.ts')],
      outdir: sidecarDir,
      naming: 'main.mjs',
      minify: shouldMinify,
      sourcemap: 'none',
      target: 'node',
      format: 'esm',
      external: ['sidecar_sdk', 'node:sqlite'],
      define: {
        __AURA_VERSION__: JSON.stringify(meta.version),
        __AURA_EMBEDDED_ASSETS__: JSON.stringify(embeddedAssets)
      }
    }),
    build({
      entrypoints: [path.join(SRC_DIR, 'server', 'metrics-capsule.ts')],
      outdir: sidecarDir,
      naming: 'metrics-capsule.mjs',
      minify: shouldMinify,
      sourcemap: 'none',
      target: 'node',
      format: 'esm',
      external: ['node:sqlite']
    })
  ]);
  if (!serverRes.success) {
    throw new Error(`Sidecar server build failed:\n${serverRes.logs.map(String).join('\n')}`);
  }
  if (!metricsRes.success) {
    throw new Error(`Metrics capsule build failed:\n${metricsRes.logs.map(String).join('\n')}`);
  }

  const wasmSrcPath = path.join(ROOT_DIR, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  copyFileSafe(wasmSrcPath, path.join(sidecarDir, 'sql-wasm.wasm'));
  copyDirRecursive(path.join(SRC_DIR, 'presets'), userDir);

  if (selection.embedServer) {
    copyDirRecursive(SERVER_DIST_DIR, path.join(sidecarDir, 'web-server'));
  }

  if (isDev) {
    console.log(`[Aura Build] Antigravity sidecar runtime assembled (${sidecarDir})`);
  }
}

async function buildPluginTarget(
  target: HarnessPluginTarget,
  meta: PluginBuildMetadata,
  selection: BuildTargetSelection,
  isDev: boolean,
  shouldMinify: boolean
): Promise<void> {
  const pluginDir = path.join(DIST_DIR, target.outputSubdir);
  cleanDirContents(pluginDir);

  const generatedFiles = target.generateConfigs(meta, { webPort: selection.webPort });
  writeGeneratedConfigFiles(pluginDir, generatedFiles);

  if (target.includeSkills) {
    copyDirRecursive(path.join(ROOT_DIR, 'skills'), path.join(pluginDir, 'skills'));
  }

  copyFileSafe(path.join(ROOT_DIR, 'LICENSE'), path.join(pluginDir, 'LICENSE'));

  const mcpDir = path.join(pluginDir, 'mcp');
  ensureDir(mcpDir);
  const mcpRes = await build({
    entrypoints: [path.join(SRC_DIR, 'server', 'mcp-stdio.ts')],
    outdir: mcpDir,
    naming: 'server.mjs',
    minify: shouldMinify,
    sourcemap: 'none',
    target: 'node',
    format: 'esm',
    external: ['node:sqlite'],
    define: {
      __AURA_VERSION__: JSON.stringify(meta.version)
    }
  });
  if (!mcpRes.success) {
    throw new Error(`MCP server build failed (${target.id}):\n${mcpRes.logs.map(String).join('\n')}`);
  }
  const wasmSrcPath = path.join(ROOT_DIR, 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  copyFileSafe(wasmSrcPath, path.join(mcpDir, 'sql-wasm.wasm'));

  if (target.id === 'antigravity') {
    copyFileSafe(path.join(ROOT_DIR, 'README.md'), path.join(pluginDir, 'README.md'));
    copyFileSafe(path.join(ROOT_DIR, 'assets', 'logo.webp'), path.join(pluginDir, 'assets', 'logo.webp'));
    const hookRes = await build({
      entrypoints: [path.join(SRC_DIR, 'server', 'cli-session-hook.ts')],
      outdir: path.join(pluginDir, 'hooks'),
      naming: 'session-start.mjs',
      minify: shouldMinify,
      sourcemap: 'none',
      target: 'node',
      format: 'esm'
    });
    if (!hookRes.success) {
      throw new Error(`Antigravity hook build failed:\n${hookRes.logs.map(String).join('\n')}`);
    }
  }

  if (target.includeSidecarRuntime) {
    await buildAntigravitySidecarRuntime(pluginDir, meta, selection, isDev, shouldMinify);
  }
}

export async function runBuild(
  isDev = false,
  selection: BuildTargetSelection = {
    web: true,
    server: true,
    agent: true,
    cli: true,
    plugins: [...HARNESS_PLUGIN_TARGETS],
    webPort: 51980,
    embedServer: false
  }
): Promise<void> {
  const startTime = Date.now();
  const meta = readBuildMetadata();
  const shouldMinify = !isDev;
  ensureDir(DIST_DIR);

  const targetSummary = [
    selection.server ? 'server' : null,
    selection.agent ? 'agent' : null,
    selection.web ? 'web' : null,
    ...selection.plugins.map((p) => `plugin:${p.id}`),
    selection.cli ? 'cli' : null
  ]
    .filter(Boolean)
    .join(', ');

  console.log(
    `[Aura Build] Starting multi-target build (v${meta.version}, ${isDev ? 'dev' : 'prod'}) [${targetSummary}]...`
  );

  // Build server before web because buildServerTarget cleans dist/server/ while web outputs into dist/server/web/
  if (selection.server) {
    await buildServerTarget(meta, shouldMinify);
  }

  if (selection.agent) {
    await buildAgentTarget(meta, shouldMinify);
  }

  if (selection.web) {
    await buildWebTarget(shouldMinify);
  }

  for (const pluginTarget of selection.plugins) {
    await buildPluginTarget(pluginTarget, meta, selection, isDev, shouldMinify);
  }

  if (selection.cli) {
    await buildCliTarget(meta, shouldMinify);
  }

  const elapsed = Date.now() - startTime;
  console.log(`[Aura Build] Build completed into dist/ (${elapsed}ms)`);
}

function startWatchMode(selection: BuildTargetSelection): void {
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let building = false;
  let pendingRebuild = false;

  const triggerBuild = async () => {
    if (building) {
      pendingRebuild = true;
      return;
    }
    building = true;
    try {
      await runBuild(true, selection);
    } catch (err) {
      console.error('[Aura Build] Rebuild error:', err);
    } finally {
      building = false;
      if (pendingRebuild) {
        pendingRebuild = false;
        void triggerBuild();
      }
    }
  };

  console.log('[Aura Build] Watching src/ for incremental rebuilds...');
  fs.watch(SRC_DIR, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      console.log(`[Aura Build] Change detected (${filename}), rebuilding...`);
      void triggerBuild();
    }, 150);
  });
}

if (import.meta.main) {
  const { watch, selection } = parseBuildArgs(process.argv.slice(2));
  try {
    await runBuild(watch, selection);
  } catch (err) {
    console.error('[Aura Build] Fatal error:', err);
    if (!watch) process.exit(1);
  }
  if (watch) {
    startWatchMode(selection);
  }
}
