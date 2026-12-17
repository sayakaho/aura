<div align="center">

<img src="assets/logo.webp" alt="Aura" width="88" height="88" />

# Aura

**Multi-harness AI telemetry platform, cross-harness session bridge (MCP), and optional host interface enhancement suite for Antigravity IDE / CLI, Claude Code, and beyond.**

[![Version](https://img.shields.io/github/v/release/sayakaho/aura?color=7A1F1A)](https://github.com/sayakaho/aura/releases)
[![Release CI](https://github.com/sayakaho/aura/actions/workflows/release.yml/badge.svg)](https://github.com/sayakaho/aura/actions/workflows/release.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-339933.svg)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-lightgrey.svg)](https://github.com/sayakaho/aura)
[![LINUX DO](https://img.shields.io/badge/community-LINUX_DO-1890ff.svg)](https://linux.do)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

English | [简体中文](README.zh-CN.md)

[Overview](#overview) · [Screenshots](#screenshots) · [Features](#features) · [Quick Start](#quick-start) · [Configuration](#configuration) · [Architecture](#architecture) · [Credits](#credits)

</div>

## Overview

**Aura** is a modular telemetry, analytics, and cross-harness workflow suite for AI coding tools. It is no longer limited to a single IDE plugin—you can run the **Web Console purely locally**, deploy a **self-hosted multi-device Hub on any standard server** (or Cloudflare), and optionally install **Antigravity / Claude Code plugins** for cross-harness MCP bridging and host UI polish.

| Component | Artifact | Role & Use Case | Runtime |
| :--- | :--- | :--- | :--- |
| **Aura Server & Web Console** | `dist/server/` | Default **Pure Local Mode** (reads local SQLite/JSONL/Protobuf with zero cloud dependencies), or **Self-Hosted Hub Mode** on any standard server to aggregate multi-device syncs | macOS / Linux / Windows (Node 18+ or Bun) |
| **Aura Agent** | `dist/agent/` | Standalone telemetry collector & incremental sync daemon (independent of IDE plugins) with privacy controls, pushing to a self-hosted Hub or Cloudflare | macOS / Linux / Windows (Node 18+ or Bun) |
| **Cloudflare Backend (Optional)** | `dist/cloud/` | Serverless deployment on Cloudflare Pages + D1 + R2 + Access | Cloudflare |
| **Harness Plugins (Optional)** | `dist/plugins/*` | **Antigravity plugin** (Sidecar + CDP themes/fonts/capsules/account switcher + `/cc` bridge) and **Claude Code plugin** (`aura-bridge` MCP + `/agy`) | Cross-harness MCP everywhere; Antigravity Keychain account switcher on macOS |

## Screenshots

### Aura Web Console — Global Telemetry Overview

![Aura Web Console Overview](assets/screenshot-analytics.png)

### Aura Web Console — Requests & Sessions

<table>
  <tr>
    <th width="50%">Request Inspector & Stream</th>
    <th width="50%">Sessions & Request Waterfall</th>
  </tr>
  <tr>
    <td valign="top" align="center">
      <img src="assets/screenshot-web-requests.png" alt="Request Inspector & Stream" width="100%" />
    </td>
    <td valign="top" align="center">
      <img src="assets/screenshot-web-sessions.png" alt="Sessions & Request Waterfall" width="100%" />
    </td>
  </tr>
</table>

### Optional Antigravity Host Plugin — Themes, Telemetry Capsules & Preferences

![Aura Workspace Light and Dark Presets](assets/screenshot-workspace.png)

![Aura Host Account Switcher, Telemetry Capsules & Overview Card](assets/screenshot-host.png)

<div align="center">
  <img src="assets/screenshot-preferences.png" alt="Auxiliary Pane Preferences" width="460" />
</div>

## Features

### 1. Multi-Harness Telemetry Web Console
Built with Lit and Material 3 Expressive (`@m3e/web`), unifying analytics across **Antigravity IDE (App)**, **Antigravity CLI**, and **Claude Code** (`~/.claude/projects/*.jsonl`):
- **Global Telemetry Overview**: Filter by `Session` (including pinned sessions), `Today`, `Yesterday`, `This Week`, `This Month`, `7 Days`, `30 Days`, `All Time`, or `Custom` dates with period-over-period KPI deltas, harness & device selectors, Activity Timeline (`Tokens` / `Cost` / `Requests` / `By Model` / `By Account`), Model Speed Trends (`tok/s`), Turn Latency vs. TTFT scatter, Model & Token/Tool Ecosystem donut cards, Subagent Execution split, and Project/Workspace distribution.
- **Request Inspector & Stream**: SQLite-backed request index (`RequestIndexStore`) with preset windows (`1h`–`All`), full-text search, multi-facet filtering (model, account, project, source, cache tier, TTFT/duration thresholds), customizable sortable columns, throughput & break chart, CSV/JSON export, and split-pane **Request Inspector** (timing breakdown, context deltas, loaded MCP/Skill/Agent inventory, and cache break diagnosis).
- **Sessions & Request Waterfall**: Searchable cross-harness session directory with subagent toggle, Context & Cache Hit progression chart, per-step TTFT/Stream waterfall, and direct jump into Request Inspector.
- **Account Quota & 364-Day Capacity Heatmap**: Tracks App and CLI accounts separately alongside commercial API cost equivalents, rolling 5h / 7d quota calibration, subscription plan badges, and a 364-day activity heatmap.
- **Appearance & Offline Snapshots**: Dynamic Material 3 Expressive color seeds, light/dark/auto scheme, default tab & auto-refresh settings, and static **Offline Snapshot** export (`2.5K`–`50K` requests) for direct `file://` browsing.

### 2. Flexible Deployment & Multi-Device Sync (Zero Vendor Lock-In)
- **Pure Local Mode (Default)**: `aura-server` listens on `127.0.0.1:51980` and reads local harness data directly—**no cloud, no agent, and no tokens required**.
- **Self-Hosted Hub Mode (Standard Servers)**: Run `aura-server hub` on any Linux, macOS, or Windows server (VPS / LAN host / NAS) backed by **SQLite + local filesystem object storage** with **zero Cloudflare dependency**, protected by `INGEST_TOKEN` and optional `VIEW_TOKEN`.
- **Cloudflare Serverless Mode (Optional)**: Deploy the exact same backend API to Cloudflare Pages + D1 + R2 with optional Cloudflare Access RS256 JWT verification.
- **Standalone `aura-agent`**: Watches local harness files and pushes gzip-compressed deltas with three privacy levels (`standard` strips absolute paths, `strict` also masks emails, `none` raw), hot/cold monthly archiving, and zero remote requests when idle.

### 3. Cross-Harness Session Bridge (`aura-bridge` MCP)
- **Antigravity ↔ Claude Code Interoperability**: Ships a standard stdio MCP server (`mcp/server.mjs`) and HTTP `/mcp` endpoint for listing, searching, and progressively reading conversations (`compact` → `turns` → `full_turn`) across harnesses.
- **From Antigravity to Claude Code**: Use `/cc` or `@cc[...](session_id)` to inspect Claude Code sessions or invoke `send_to_harness` / `get_harness_task` to continue or start tasks directly in Claude Code.
- **From Claude Code to Antigravity**: Load `dist/plugins/claude-code` to browse and read Antigravity IDE / CLI conversations via `/agy` and the `antigravity-bridge` skill.

### 4. Antigravity Host Enhancement Plugin (Optional)
- **Dual Composer Capsules & Overview Context Card**: Live generation speed (`tok/s`) + TTFT and dynamic context usage (`ctx%`) capsules with detail popovers, plus an embedded Overview context breakdown card and collapsed activity summaries.
- **Quick Google Account Switcher & Credential Vault**: Sidebar switcher showing real avatars, emails, and subscription plan badges, synchronizing macOS Keychain and `app_storage.json` with smooth Language Server restarts.
- **Claude-Inspired Themes, 3-Track Typography & Localization**: Independent light/dark presets, Latin/CJK/monospace font stacks, `zh-CN` / `ja-JP` / `ko-KR` WeakMap localization, hot reload, `custom.css` / `custom.js` hooks, zero-config CDP auto-healing, and tamper guards.

## Requirements

| Dependency | Requirement | Scope |
| :--- | :--- | :--- |
| **Node.js** or **Bun** | Node.js `>= 18.0.0` (native `node:sqlite` on Node 22+, automatic WASM fallback on older versions) or Bun `>= 1.2` | `aura-server` (Local / Hub), `aura-agent`, MCP Bridge |
| **Bun** | `>= 1.2` | Source builds and test suite |
| **Google Antigravity** | Native Plugin + Sidecar support (CDP auto-healed on first launch) | Required only for the optional Antigravity host plugin |
| **OS** | macOS / Linux / Windows | Server & Agent are cross-platform; the Antigravity host plugin is verified on **macOS** (Google Account switching uses macOS Keychain) |

## Quick Start

### One-Line `aura` CLI Install (Recommended, macOS / Linux)

With **Node.js >= 18** or **Bun >= 1.2** available, install the unified `aura` CLI (bundling the local console, self-hosted Hub, sync Agent, and Antigravity / Claude Code plugins) in one command:

```bash
curl -fsSL https://raw.githubusercontent.com/sayakaho/aura/main/install.sh | sh
```

No git clone or manual build required:

#### Option 1: Pure Local Mode (No Cloud, No Agent, No Plugin Required)

```bash
aura                        # Start local Web Console in background (http://127.0.0.1:51980/web/)
aura open                   # Start (if needed) and open in browser
aura service install local  # Optional: register launchd / systemd auto-start service
aura status                 # Show running roles, OS services, and plugins
aura logs local -f          # Stream live logs
```

#### Option 2: Self-Hosted Hub + Agent on a Standard Server (No Cloudflare Required)

1. **Initialize and run the Hub on your VPS / LAN server / NAS**:

   ```bash
   # Install Aura CLI with the curl command above, then initialize (auto-generates INGEST_TOKEN into ~/.config/aura/hub.json)
   aura hub init --host 0.0.0.0 --port 51980 --data-dir /var/lib/aura-hub

   # Start in background or register as a system service
   aura hub start
   # or: aura service install hub --system
   ```

   Place Nginx or Caddy in front for HTTPS. Environment overrides are also supported: `AURA_HOST`, `AURA_PORT`, `AURA_DATA_DIR`, `AURA_INGEST_TOKEN`, `AURA_VIEW_TOKEN`.

2. **Configure and run the sync Agent on each workstation**:

   ```bash
   # Initialize config (--privacy standard|strict|none, default: standard)
   aura agent init --url https://aura.example.com --token "<your-ingest-token>" --name "MacBook-Pro"

   # Run a one-shot sync (or preview with --dry-run)
   aura agent sync

   # Start background daemon or install OS auto-start service
   aura agent start
   # or: aura service install agent
   ```

#### Option 3: Install IDE / CLI Plugins (Optional)

```bash
aura plugin install all          # Install Antigravity & Claude Code plugins (registers Claude Code MCP & /agy)
aura plugin install antigravity  # Antigravity host plugin only
aura plugin install claude-code  # Claude Code bridge plugin only
aura plugin status               # Inspect installation & health
```

- **CLI Quota Bridge**: On first Antigravity Sidecar launch, Aura installs a statusLine wrapper chaining `~/.gemini/antigravity-cli/settings.json` (`statusLine.command`) while preserving custom commands. Disable with `"cliQuotaBridge": false` in `config.json` or `AURA_CLI_QUOTA_BRIDGE=0`, then restart Antigravity.
- **Plugins Only (No Web UI / CLI Required)**: Download standalone headless plugin archives directly from [GitHub Releases](https://github.com/sayakaho/aura/releases):
  - Antigravity: `aura-plugin-antigravity-v*.zip` (extract to `~/.gemini/config/plugins/aura-dashboard`)
  - Claude Code: `aura-plugin-claude-code-v*.zip` (extract and load in Claude Code)

#### Everyday Maintenance

```bash
aura doctor                 # Verify runtime, local data sources, services, and plugins
aura upgrade                # Download latest GitHub Release, verify SHA256, and update in place
aura upgrade --check        # Check for available updates
aura service status         # Inspect launchd / systemd services
aura stop                   # Stop local console (or aura hub stop / aura agent stop)
```

### Option 4: Cloudflare Serverless & Building from Source (Optional)

If you prefer Cloudflare Pages + D1 + R2 hosting or source development:

```bash
git clone https://github.com/sayakaho/aura.git
cd aura
bun install
bun run build

# Optional: deploy Cloudflare serverless backend
bun run db:migrate:remote
bun run deploy:cloud
```

Then point `aura agent init --url https://<your-pages-domain> --token <INGEST_TOKEN>` at your deployment (add `--cf-access-id` and `--cf-access-secret` when protected by Cloudflare Access).

## Configuration

On first launch, Aura initializes persistent config and cache directories (overridable via `AURA_CONFIG_DIR` / `AURA_CACHE_DIR`) preserved across updates:
- **Config & State**: `~/.config/aura/` on macOS/Linux (`%APPDATA%\aura\` on Windows)
- **Cache, Indexes & Offline Bundle**: `~/.cache/aura/` on macOS/Linux (`%LOCALAPPDATA%\aura\Cache\` on Windows)

| File / Directory | Location | Description |
| :--- | :--- | :--- |
| `config.json` | Config | Schema-validated host plugin configuration (`AuraConfig`) |
| `hub.json` | Config | Self-hosted Hub bind address, data directory, and auth tokens (`aura hub init`) |
| `agent.json` | Config | `aura agent` remote server URL, token, device ID, and privacy settings |
| `hub/` (or `--data-dir`) | Config / Custom | Self-hosted Hub persistent store (`aura_hub.db` + `objects/` compressed archives) |
| `custom.css` / `custom.js` | Config | Host plugin custom stylesheet and top-level extension script |
| `accounts_vault.json` | Config | Credential vault metadata for Google multi-account switching |
| `account_timeline*.json` / `quota_*.json` | Config | IDE/CLI account timelines and 5h / 7d quota capacity calibration state |
| `aura_requests_index.db` / `aura_analytics_cache_v20.json` | Cache | Rebuildable local SQLite request index and analytics aggregation cache |
| `agent_sync_state.json` | Cache | `aura-agent` incremental sync cursors and dirty-check signatures |
| `web/` | Cache | Exported static offline snapshot bundle (`index.html` + chunked JSONP data) |

## Architecture

```text
Multi-Harness Local Data Sources
  ├── Antigravity IDE (SQLite / Protobuf + Language Server)
  ├── Antigravity CLI (cli.log / antigravity-acp)
  └── Claude Code (~/.claude/projects/*.jsonl)
        │
        ├──► 1. Pure Local Mode: aura-server (dist/server/cli.mjs, default 127.0.0.1:51980)
        │         ├── HarnessAdapterRegistry + GlobalAnalyticsEngine + SQLite RequestIndexStore
        │         ├── MD3 Expressive Web Console (dist/server/web/) & Offline Snapshot Export
        │         └── HTTP /mcp & Session Bridge APIs (/api/bridge/*)
        │
        ├──► 2. Remote Multi-Device Mode: aura-agent (dist/agent/cli.mjs) incremental gzip sync
        │         ├──► Self-Hosted Hub: aura-server hub (SQLite + local filesystem, zero Cloudflare)
        │         └──► Cloudflare Serverless (Optional): dist/cloud/_worker.js (Pages + D1 + R2 + Access)
        │
        └──► 3. Optional Harness Plugins
                  ├── Antigravity Plugin (dist/plugins/antigravity/)
                  │     ├── Sidecar: CDP auto-healer, themes/fonts/i18n injection, account vault, panel
                  │     └── aura-bridge MCP (/cc & @cc) + SessionStart Hook
                  └── Claude Code Plugin (dist/plugins/claude-code/)
                        └── aura-bridge MCP, /agy command & antigravity-bridge skill
```

<details>
<summary>Repository Structure</summary>

```text
aura/
├── .github/workflows/release.yml   # CI verification & release packaging (CLI + plugin archives)
├── install.sh                      # POSIX one-line installer (`curl | sh`)
├── assets/                         # Logo and UI screenshots
├── migrations/                     # Remote/Hub aggregation database schema (0001_init.sql)
├── scripts/                        # Multi-target build, Cloudflare deploy, symlink & reload scripts
├── skills/aura-theme/SKILL.md      # Host skill manifest, config schema & HTTP API reference
├── src/
│   ├── agent/                      # Standalone telemetry collector & sync engine
│   ├── cli/                        # Unified `aura` CLI (process, launchd/systemd, plugins, doctor, upgrade)
│   ├── cloud/                      # Remote backend (shared handler, SQLite/FS Hub server, CF Worker/Access)
│   ├── harness/                    # Multi-harness adapter registry (Antigravity, Claude Code)
│   ├── harness-targets/            # Harness plugin manifest generators (antigravity, claude-code)
│   ├── injection/                  # Antigravity host runtime, styles/, capsules & context card
│   ├── panel/                      # Antigravity Auxiliary Pane Preferences frontend
│   ├── presets/                    # Default templates for persistent user config
│   ├── server/                     # Local Web server, Sidecar, analytics/ engine, MCP Bridge, healer & CDP
│   ├── shared/                     # Shared analytics ViewModels, sync protocol, pricing, TPS & config schema
│   ├── types/                      # TypeScript contracts and Sidecar SDK declarations
│   └── web/                        # Standalone MD3 Expressive Web Console (Lit + @m3e/web)
├── tests/                          # Unit & end-to-end regression tests
├── LICENSE
├── package.json
├── plugin.json                     # Plugin metadata manifest
└── tsconfig.json
```

</details>

Common dev commands: `bun run typecheck`, `bun test`, and `bun run reload` (rebuild & fast-reload both `:51980` server and Antigravity client). See [`skills/aura-theme/SKILL.md`](skills/aura-theme/SKILL.md) for host config schemas and HTTP API details.

## Credits

Host themes and composer UI design draw inspiration from [**Anarcadia/chuanban-antigravity-theme-patch**](https://github.com/Anarcadia/chuanban-antigravity-theme-patch) by **船板 ([@Anarcadia](https://github.com/Anarcadia))**, specifically referencing:

- Warm-paper light color palette and font stack pairing
- Initial Simplified Chinese UI localization dictionary
- Inline composer metrics capsule concept

Community discussion and feedback on [**LINUX DO**](https://linux.do).

Released under the [MIT](LICENSE) license.
