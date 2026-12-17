# Changelog

All notable changes to **Aura** will be documented in this file.

## [0.6.1] - 2026-12-17

### Added
- **Full Antigravity Native Language Support**: Expanded `AuraConfig.language` and the Sidecar UI Language selector to cover all 16 built-in Antigravity locales (`en`, `zh-CN`, `zh-TW`, `ja`, `ko`, `fr`, `de`, `it`, `es`, `pt-BR`, `ru`, `vi`, `id`, `th`, `tr`, `en-XA`) alongside `default`, with automatic normalization from legacy `'ja-JP'` / `'ko-KR'` values.

### Changed
- **Native Host i18n Delegation & Built-in DOM Dictionary Removal**: Removed Aura's host DOM translation engine (`src/injection/i18n.ts`, `src/injection/locales/*`, `i18n.override.json`) in favor of Antigravity's native `enable-i18n` flag and `window.__APP_CONFIG__.locale` injection in `setupExperiments()`, while keeping Sidecar panel and Aura-injected widget localizations synchronized via `resolveWidgetLocale()`.
- **CDP New-Document Script Lifecycle**: Replaced accumulated `Page.addScriptToEvaluateOnNewDocument` registrations with prior-script removal in `CdpManager` and instance-scoped `__APP_CONFIG__` proxy re-hooking.

### Fixed
- **Account Vault Keychain Slot & Session Flag**: Added support for the `antigravity-unified` keychain slot and Language Server session flag.

## [0.6.0] - 2026-12-11

### Added
- **Unified `aura` CLI & One-Line Installer (`install.sh`)**: Introduced a single cross-platform `aura` CLI (`src/cli/`) unifying local Web Console management (`aura`, `start`, `stop`, `restart`, `open`, `status`, `logs`), self-hosted Hub (`aura hub init|start|stop|status`), sync Agent (`aura agent init|sync|start|stop|daemon|status`), OS service management (`aura service install|uninstall|restart|status` for macOS `launchd` and Linux `systemd`), Harness plugin management (`aura plugin install|uninstall|status` for Antigravity and Claude Code), diagnostics (`aura doctor`), and SHA256-verified self-upgrades (`aura upgrade`).
- **Self-Hosted Multi-Device Hub & Standalone Sync Agent**: Added self-hosted Hub mode (`src/cloud/node-server.ts` + SQLite/FS adapters, zero Cloudflare dependency) alongside optional Cloudflare Pages + D1 + R2 + Access serverless backend (`src/cloud/pages-worker.ts`) and incremental gzip sync agent (`src/agent/`) with `standard`/`strict`/`none` privacy policies and hot/cold archival.
- **Decoupled Release Artifacts**: Release CI now publishes three independent archives with `.sha256` checksums — `aura-v*.tar.gz` (full CLI + Web UI + Hub + Agent + plugins), `aura-plugin-antigravity-v*.zip` (headless Antigravity plugin without Web UI), and `aura-plugin-claude-code-v*.zip` (headless Claude Code MCP bridge plugin).

### Changed
- **Repository Rebrand to `sayakaho/aura`**: Unified repository name, URLs, installer endpoints, and documentation under `Aura` (`https://github.com/sayakaho/aura`).
- **Core Analytics & UI Performance**: Materialized the `sessions` table in `RequestIndexStore`, split query caches, collapsed `QuotaTracker` rolling windows, eliminated synchronous I/O stalls on startup/bridge paths, unified `MutationObserver` orchestration in `src/injection/dom-hub.ts`, unified Web Console donut cards & popovers with cloud-mode support, and refined the Requests table model/TTFT column layout.
- **Hardened Release Pipeline**: Pinned all third-party GitHub Actions to full 40-char commit SHAs, enforced least-privilege permissions, disabled toolchain caches on release builds (`zizmor` zero findings), and added automated `install.sh` end-to-end smoke testing.

### Fixed
- **Shared Request Query & WASM SQLite / Protobuf Hot Paths**: Unified request query parameter parsing and atomic file helpers (`writeFileAtomicSync`), and resolved edge cases in WASM SQLite and protobuf decoding hot paths.

## [0.5.4] - 2026-12-08

### Added
- **Overview Workspace & Git Branch Controls**: Added a workspace directory and git branch section at the top of the Overview panel (`src/injection/overview-workspace.ts`) with floating folder/branch menus (reveal in file manager, open in terminal, switch git branch, open on GitHub) and an `Auto-open Overview Panel` setting (`modules.autoOpenOverview`).
- **Titlebar Quick Actions & Plugins Popover**: Added customizable titlebar quick-action buttons (`Browser`, `Side Question`, `Plugins`, `Files`) with drag-to-reorder, More-menu visibility toggles, native plugin logo discovery, and CDP preference persistence (`titlebar` config schema & bridge actions).
- **Unified Theme Token Mapping & Automated Audit**: Unified `--ag-*` surface token mapping (`src/injection/styles/token-mapping.css`) with subframe synchronization and automated DOM/token auditing (`bun run audit:theme`), keeping native host accent colors intact.
- **Pricing Registry Versioning & Historical Repricing**: Refined model pricing normalization and registry versioning (`src/shared/pricing.ts`), automatically repricing historical zero-cost requests when pricing metadata updates.

### Changed
- **Native Context Indicator & Redesigned Telemetry Capsule**: Merged the context indicator and breakdown popover directly into Antigravity's native UI, redesigned the telemetry capsule popover with end-to-end TPS metrics, and streamlined the Overview cache-hit curve.
- **Web Console Performance & Filter Ergonomics**: Accelerated refresh latency via incremental request sync, pricing caches, ETag/gzip responses, and lazy tab refreshes; reorganized the Requests filter card into a responsive 4-column facets grid with separate single-select cache/source and multi-select latency chip groups plus `m3e-filter-chip-set[multi]` chart overlay toggles.
- **Minimal Desktop Experimental Flags Preset**: Trimmed Mendel-baseline and inactive flags while retaining active desktop experimental flags in a streamlined 33-flag preset.

### Fixed
- **Account Tier Display & Sidebar Popover Reliability**: Propagated `userTierName` across `QuotaTracker`, `AccountVault`, and UI badges (e.g., `Pro · Trial` / `Ultra`) with protective `planDetails` merging, fixed outside-click/blur dismissal across hot re-injections via `AbortController`, replaced CSP-blocked inline avatar `onerror` handlers with layered fallbacks, and eliminated synchronous quota RPC lag on popover open.
- **Web Console Navigation State & Accessibility**: Preserved the active tab and overview date range across page refreshes, honored default landing tabs while clearing one-time session deep links, preserved known request sources across narrowed filter slices, and replaced the native `title` attribute on account plan pills with `aria-label`.

## [0.5.3] - 2026-12-03

### Added
- **Cross-Harness Session Bridge (`SessionBridgeService` & `AuraMcpServer`)**: Added on-the-fly Compact JSONL projection (zero markdown disk copies) across Antigravity (App & CLI) and Claude Code (CLI & Desktop), progressive drill-down (`compact` / `turns` / `full_turn`), `aura://session/...` MCP resources, and HTTP routes (`/api/bridge/sessions`, `/api/bridge/search`, `/api/bridge/session`, `/mcp`).
- **Claude Code Prompt Dispatch (`SessionMessengerService`)**: Added `send_to_harness` and `get_harness_task` MCP tools (plus `POST /api/bridge/send` and `GET /api/bridge/task`) supporting both new sessions and resuming existing Claude Code sessions via `claude -p --output-format stream-json`, with automatic inheritance of target session `permissionMode` and model (falling back to user settings), per-session serialization, active-file `mtime` collision protection, `AURA_BRIDGE_DEPTH` recursion guard, and background task continuation.
- **Per-Harness Plugin Distributions**: Added native `claude-code` build target alongside `antigravity` in `scripts/build.ts`, delivering `/cc` (`skills/cc/SKILL.md`) for Antigravity and `/agy` (`commands/agy.md` + `skills/antigravity-bridge/SKILL.md`) for Claude Code with bundled `mcp/server.mjs`.
- **Native `@cc` Composer Mention Picker**: Added a `Claude Code` entry at the bottom of Antigravity's native `@` menu (with wrap-around keyboard navigation and filter cleanup), embedded `@cc` / `@cc:` session search inside `[data-mention-menu]` (plus top-layer popover fallback, inline `Tab` direct dispatch, CDP `__ag_bridge_action` binding, and `:51980` HTTP CORS fallback), and atomic card pill rendering across both the composer (`mode: 'token'` `TextNode`) and sent conversation bubbles while preserving verbatim `@cc[Title](shortId)` text for `/cc`.

## [0.5.2] - 2026-12-02

### Fixed
- **Live Telemetry Capsule Push & Post-Compaction Refresh**: Parse post-compaction checkpoint steps (`step_type = 23`) to refresh context window usage and breakdown immediately before the next `gen_metadata` row arrives, watch active conversation SQLite/WAL files in `CdpManager` with short debouncing for real-time telemetry pushes, fix session-switch `cascadeId` synchronization, and add a DOM mount observer, per-session cache, and pending placeholder state to eliminate startup flash and delayed mounting.
- **Overview Cache Hit Card Layout**: Lock the Cache Hit header to two fixed rows to prevent hover layout bounce.
- **Reset-Bucket Scoped Quota Calibration & Stability Gates**: Tag quota transitions with `resetTime` and scope aggregation strictly to the active reset bucket, require `deltaQ > 0` before updating cycle observations while clearing stale window estimates on rollover, enforce bucket coverage (`>= 2%`), retained weight (`>= 60%`), and spread (`<= 1.8x`) gates (remaining calibrating when insufficient), guard against single small model-tag hijacks, preserve per-group baselines across account switches, and reclean calibration records on startup.
- **Typography Local `@font-face` Matching & Serif Discovery**: Match macOS/Chromium Full and PostScript font names (covering `Anthropic Serif`, `Anthropic Sans`, `Anthropic Mono` Web/Variable faces, `100–599` / `600–900` weights, and italics) so broken `local()` lookups no longer fall through `primary` to `fallbackSans`; add `Anthropic Serif` / `Anthropic Serif Web` to curated fallbacks, probe Homebrew `fc-list` paths in GUI launches without poisoning early font caches, unify weight-suffix fallback on `primarySans`, and send partial section patches in the settings panel to prevent stale-snapshot overwrites.

## [0.5.1] - 2026-12-01

### Added
- **Multi-Source Live Quota Ingest**: `QuotaTracker` now accepts App and CLI snapshots through `POST /api/quota/ingest` and exposes fresh read views over `GET /api/quota/live`, with mirror-only isolation so ingested CLI data never overwrites IDE-owned calibration. The App Sidecar and the `:51980` core server sync bidirectionally.
- **Native CLI Quota Bridge**: Bundled a `SessionStart` keepalive hook and an idempotent statusLine wrapper (`bin/cli-statusline-bridge.mjs`) that reports Antigravity CLI quota without altering existing user status line commands. CLI-active accounts now show live quota chips in the account bar and standalone vault views. Opt out with `"cliQuotaBridge": false` or `AURA_CLI_QUOTA_BRIDGE=0`.
- **`bun run bump` Release Script**: `scripts/version.ts` updates `package.json`, `plugin.json`, and prepends a dated `CHANGELOG.md` section from a single command (`bump 0.5.1`, `bump patch`, `--dry-run`).

### Changed
- **Cycle-Integral Calibration**: 5h / weekly capacity is now anchored on resetTime-keyed cycle integrals (`recentCycles`) with weighted-median outlier filtering, replacing artificial token/cost upper bounds with per-model-family cost convergence.
- **Single-Writer Persistence**: The `:51980` core server is the only writer; the Sidecar consumes a read-only store and re-evaluates calibration on pending drain. A 60s async DB flush grace period prevents false baseline resets on delayed local commits.
- **Release Pipeline as a Gate, Not an Editor**: CI no longer rewrites manifests at build time — it fails when the tag disagrees with `package.json` / `plugin.json`. README version badges now resolve from the latest GitHub Release, so they no longer need hand editing. `package.json` remains the single version source and CI asserts the generated `plugin.json` matches the tag.

### Fixed
- **Cross-Source Freshness**: CLI snapshots win when App readings are more than 60s stale, calibration and baseline records resolve case-insensitively, and the overview cache is invalidated after an account switch.
- **Baseline Drift Guards**: Small quota recoveries (≥0.05%) now reset the baseline even without `resetTime`, and external/cross-device drains are held as pending instead of being attributed as local usage.
- **Physical Lower Bound Persistence**: Extrapolated capacity is written back into `recentCycles` so later aggregation cannot revert a raised lower bound.
- **Quota Heatmap Accuracy**: 5h / 7d windows that reset without `resetTime` start at `now`, aggregation tolerates +5s step skew, daily cells fall back to the owning account's calibration snapshots, and uncalibrated buckets render as `Calibrating` instead of a fabricated cost.
- **Robust Ingest Signatures**: Quota signatures bucket `resetTime` to 5-minute intervals and drop sub-second `reset_in_seconds` jitter, so unchanged fractions no longer churn `summaryVersion`.

## [0.5.0] - 2026-12-01

### Added
- **Standalone Aura Web Console (`http://127.0.0.1:51980/web/`)**: Decoupled standalone web server (`dist/server/cli.mjs`) with Lit + Material 3 Expressive (`@m3e/web`) UI, SQLite-backed `RequestIndexStore`, Overview / Requests / Sessions / Settings tabs, 364-day quota capacity heatmap, model/token/ecosystem/account/project donut cards, pinned session overview, and chunked offline snapshot export.
- **Multi-Harness Telemetry Registry**: Abstracted `HarnessAdapter` & `HarnessAdapterRegistry` across **Antigravity IDE (App)**, **Antigravity CLI**, and **Claude Code** (`~/.claude/projects/*.jsonl`), plus extensible `HarnessPluginTarget` build targets (`dist/server/` & `dist/plugins/<harness>/`).
- **Cross-Platform CDP Auto-Healing & Storage Paths**: Added Windows and Linux host inspection and relaunch support in `src/server/host-healer.ts`, Windows junction fallback in `scripts/link.ts`, and unified cross-platform config/cache directories (`~/.config/aura` / `~/.cache/aura` and `%APPDATA%\aura` / `%LOCALAPPDATA%\aura\Cache`).

### Changed
- **Slim Sidecar & Dual Composer Capsules**: Focused the Auxiliary Pane on Preferences & Quick Controls (`Web Console ↗`), split composer telemetry into dual speed/TTFT and context capsules with dedicated popovers, aligned Overview context totals with live API metrics, and added `bun run reload` fast client reload.
- **Account Vault & Non-macOS Read-Only Fallback**: Switched CLI keychain reads to `antigrav_cli` with `cli.log` fallback, serialized `executeAccountSwitch` with atomic vault/storage writes and `QuotaTracker` cache epochs, and surfaced read-only account state (`switchingSupported`) outside macOS.
- **Documentation & Release CI**: Updated `README.md` and `README.zh-CN.md` with Web Console guides, screenshots, and macOS verification notices; updated `.github/workflows/release.yml` for `dist/plugins/antigravity/` packaging with embedded Web Console assets.

### Fixed
- **Quota & Analytics Consistency**: Preserved CLI sessions alongside App summaries, stabilized 5h/7d quota calibration and group isolation, fixed 1-year capacity heatmap alignment, and optimized analytics caching and live auto-refresh.

## [0.4.0] - 2026-11-28

### Added
- **Overview Context Breakdown & Cache Hit Card**: Embedded a collapsible Context card in the Overview panel (`src/injection/overview-context.ts`) parsing `gen_metadata` context budgets (`chat.f9.f10.f3`) and prompt inventory (`chat.f1`) in `src/server/sqlite-proto.ts`, with shared cache-health series (`src/shared/cache-health.ts`), segmented category drawer, and cache hit sparkline.
- **Isolated App & CLI Accounts with Dual-Track Attribution**: Separated App (`Keychain antigravity` + `app_storage.json`) and CLI (`cli.log` + `antigravity-acp`) account tracking in `AccountTracker` and `GlobalAnalyticsEngine`, scoped `QuotaTracker` calibration to the active Language Server account, and surfaced App/CLI badges and CLI-to-App sync in the UI.

### Changed
- **OAuth Credential Boundary Refactor**: Removed embedded OAuth client credentials and direct `oauth2.googleapis.com` / `userinfo` calls from `AccountVault`, relying on host React Fiber `syncProfile()` for display name and avatar updates.

### Fixed
- **Quota Budget Attribution & History Persistence**: Removed EMA smoothing and static overview-refresh overrides in `QuotaTracker`, unified token/cost sanity bounds with atomic read-merge-write persistence (365-day daily history), added step-level account/model samples in the `v19` analytics cache for exact 5h/7d window filtering, and preserved per-account historical heatmap snapshots across switches.
- **Cold-Start Lab Flag Persistence**: Resolved cold-start lab flag loss in `src/injection/experiments.ts` via controlled reload and storage guards.

## [0.3.5] - 2026-11-21

### Fixed
- **Multi-Account Drift & Keychain SSOT Protection**: Enforced `AccountVault` as the single source of truth (SSOT) in `src/injection/account-bar.ts`, evicting mismatched live React Fiber user profiles and locking visual badges to active vault accounts.
- **Storage Tamper & Drift Arbitration**: Updated `src/server/account-tracker.ts` with authoritative Keychain verification to reject stale `app_storage.json` overrides caused by external processes.
- **CLI Credential Isolation**: Documented and hardened credential isolation proxy mechanisms (`antigrav_cli`) to prevent background CLI daemon token refresh from leaking into Antigravity IDE sessions.

### Changed
- **Host Healer & CDP Diagnostics**: Enhanced `src/server/host-healer.ts` diagnostic robustness with structured lifecycle handling and resilient reconnection fallback.
- **Model Pricing Cache**: Optimized pricing registry and token analytics aggregation in `src/shared/pricing.ts`.

## [0.3.4] - 2026-11-20

### Added
- **Language Server Restart on Account Switch**: Implemented `restartLanguageServer` (`src/server/language-server.ts`) triggering a graceful `LanguageServerService/Exit` RPC with PID `SIGTERM` fallback. Electron's `monitorLsCrashInternal` supervisor automatically re-spawns a fresh Language Server process after a 2-second cooldown, forcing it to reload newly switched Keychain credentials.

### Fixed
- **Host Sidebar Account Consistency & Stale Cache Elimination**: Resolved cross-account field stitching and stale cache bugs in `src/injection/account-bar.ts`, guaranteeing that avatar, display name, email, and subscription plan badge strictly derive from a single coherent account profile.
- **Synchronized Skill Documentation**: Fully aligned `skills/aura-theme/SKILL.md` with multi-account vault, Language Server restart lifecycle, multilingual localization contracts, and the complete Sidecar HTTP API table.

## [0.3.3] - 2026-11-19

### Changed
- **Dynamic Context Waterline via Host Checkpointer**: Deprecated redundant `contextLimit` user configuration. The telemetry capsule now dynamically reads the exact context compression watermark from the Language Server's `GetAvailableModels` (`CASCADE_USE_EXPERIMENT_CHECKPOINTER.max_token_limit`, falling back to `maxTokens`), with offline recovery from SQLite `gen_metadata` (`ctxLimit`).
- **Active Model Switching Tracking**: Monitored the host's `[data-testid="model-selector-trigger"]` via CDP and injection observers to immediately refresh context limits and telemetry metrics upon switching models.

## [0.3.2] - 2026-11-19

### Added
- **Authentic Google Account Switcher & Vault Sync**: Integrated in-panel Google account switcher bar featuring authentic user avatar, real name, email, subscription plan badge, and automatic Keychain/storage credential vault synchronization.
- **Client Toggle & Server Entitlement Guidance**: Added clear, multilingual warning notices (`* Client-side toggles only`) at the top of the Advanced Settings panel and under BYOA to clarify that client toggles depend on Google server-side service entitlements.
- **Strict Base Key Contracts for Multilingual Engine**: Introduced `PANEL_BASE_KEYS` and `HOST_BASE_KEYS` contracts as single sources of truth, enforcing 1:1 parity and zero missing translations across English, `zh-CN`, `ja-JP`, and `ko-KR`.

### Changed
- **Hardened `__APP_CONFIG__` & Storage Architecture**: Implemented full Proxy traps (`get`, `set`, `has`, `ownKeys`, `getOwnPropertyDescriptor`) and pre-initialization on `window.__APP_CONFIG__` to prevent React component trees from permanently caching `isDevMode: false`.
- **Async `nativeStorage` Bridge Hooks**: Added lifecycle hooks on `window.nativeStorage` to ensure experimental flag overrides synchronize immediately upon Electron storage readiness.

### Fixed
- **Settings Developer Mode Disappearance**: Resolved the root cause behind Antigravity settings hiding the `Developer` screen by ensuring `canApplyDeveloperOverrides` evaluates to `true` on initial React tree mount, preventing user flag overrides from being discarded.
- **Remote Mendel Override Tamper Prevention**: Added a prototype-level Storage Tamper Guard to protect user-configured `customFlagOverrides` and environment overrides from being wiped by background Mendel remote experiments.

## [0.3.1] - 2026-11-18

### Added
- **Multilingual Localization Engine**: Migrated monolithic `i18n.json` into a typed locales registry supporting `zh-CN`, `ja-JP`, and `ko-KR` across both host UI injection and the Aura Dashboard control panel.
- **Zero-Config Host Auto-Healing**: Added `host-healer` support to automatically prepare host CDP injection readiness.

### Changed
- **Modular Injection Stylesheet Architecture**: Split monolithic `theme.css` into focused modules under `src/injection/styles/` (`base`, `typography`, `presets-light`, `presets-dark`, `composer`, `metrics-capsule`) with symmetric theme preset synchronization and refined panel contrast.

### Fixed
- **Dark Mode Sidebar Hover Mask Collapse**: Defined `--ag-theme-sidebar` in dark presets to eliminate the cyclic `--sidebar` variable reference that collapsed `.agy-row-actions::before` fade masks into full transparency, synced hover `--row-bg` blending, aligned dark/light sidebar typography, project headers, and menu/dialog hierarchy, and scoped light-only inset shell rules.

## [0.3.0] - 2026-11-16

### Added
- **Commercial API Cost Equivalent Pricing**: Switched account ranking and consumption telemetry from raw token volume to true commercial API value ($), ranking accounts by actual billing value.
- **GitHub Contribution-Style 30-Day Quota Heatmap**: Rendered a 30-day temporal grid heatmap below each account card with 5-tier dynamic color scaling, tracking rolling 5h and weekly quota capacity evolution.
- **Account Plan Pill & Subscription Details**: Integrated with Language Server `GetUserStatus` to display official subscription tiers (`planName`) as pills next to account names, with full plan credits in hover tooltips.
- **Quota Window Transitions Middleware Buffer**: Added a compact, bounded intermediate audit buffer for window transitions to accurately measure marginal token and cost drops.

### Fixed
- **Quota Calibration Deadlock & Cold-Start Self-Healing**: Resolved the permanent `Calibrating Quota Capacity...` freeze by decoupling 5h and weekly baselines, adding self-healing uninitialized baseline fraction and cost repairs.
- **Session View "No Account Activity" Scope Bug**: Prioritized `all-time` scope over `session` range in account distribution, allowing historical accounts to remain visible and fully populated with quota capacities.
- **Clarified Account Spent vs Quota Upper Bound**: Explicitly labeled consumed API cost as `Spent: $XX.XX` and eliminated raw token outputs from quota window pills to prevent conceptual confusion.

## [0.2.4] - 2026-11-15

### Added
- **Account Token Tracking & Temporal Distribution**: Track token consumption, session volume, and timeline distribution across logged-in accounts using `account_timeline.json` and active onboarding credentials.
- **Data-Driven 5h & Weekly Quota Capacity**: Real-time extraction of 5-hour and weekly quota remaining fractions via Language Server `RetrieveUserQuotaSummary` RPC, dynamically computing true token capacity using incremental differential calibration ($\Delta \text{Tokens} / \Delta Q$).
- **Persistent Quota Calibration**: Auto-persists calibrated capacities to `plugin_data/aura-dashboard/quota_calibration.json` with weighted EMA smoothing, ensuring immediate availability across reloads and cold starts.

### Fixed
- **Quota Cold-Start & Scale Invariance**: Completely eliminated hardcoded 500k/3.5M defaults and artificial 10M clamps, preventing skewed estimations when installing mid-cycle or after untracked historical usage.

## [0.2.3] - 2026-11-13

### Added
- **Token Analytics Hero Card Redesign**: Restructured the hero card into a three-row layout with top header, dual-column metrics with inline share percentages (e.g. `(55.7%)`), full-width micro-ratio bar, and dedicated `Thinking` token tracking.
- **Cache Health Strip & Hit-Rate Overlay**: Added a multi-tier cache health strip (`healthy`, `degraded`, `break`) to session overview, hover cache hit % trajectory curve, cache break guide lines, and one-click jump to Timeline.
- **Telemetry Capsule Layout & Micro-Icons**: Refreshed metrics capsule tooltip with dedicated SVG micro-icons (`new`, `cached`, `think`, `resp`), full i18n support, and breakdown chips.
- **Event-Driven Auto-Refresh**: Added server-side revision caching with file watching and auto-refresh for live sessions without full-page reloads.

### Changed
- **Model Speed Trends Axis & Font Alignment**: Aligned `Model Speed Trends` to use the unified 48px sticky Y-axis and matched viewport/font size with `Token Activity`.
- **Global Token Share Scaling**: Model token consumption progress bars now scale proportionally based on total consumed tokens across models rather than relative to the top model.
- **Subtle Chart Gridlines**: Enhanced horizontal reference gridlines across all charts with refined dash intervals (`3 4`) and balanced opacity (`0.55`) for clear legibility without overpowering foreground curves.

### Fixed
- **Analytics SVG Viewport Collapse**: Explicitly locked `.chart-stage .analytics-svg` and `#tps-svg-element` to 220px to eliminate aspect-ratio height collapse, vertical guide line offsets, and bottom dead space.
- **User Prompt Turn Count & Range Scoping**: Accurately counted user prompt turns for session turns, scoped thinking tokens and empty fallbacks strictly within selected time ranges, and normalized unit plurals.

## [0.2.2] - 2026-11-10

### Added
- **Subagent Execution Analytics**: Added a conditional **Subagent Execution** breakdown section below the performance charts showing main vs. subagent token/request split and deduplicated per-agent run counts across time ranges and `Session` view.
- **Session Speed Trends Time Buckets**: Switched `Session` mode **Model Speed Trends** to adaptive active time buckets (`30s`–`1d`, folding idle pauses with dashed gap dividers) and merged main plus descendant subagent requests into per-`modelId` throughput curves.
- **Model Speed Trends Legend Bar**: Added a wrapped model legend below the chart header with color parity synced to **Model Token Consumption**.

### Changed
- **Root-Session Deduplication**: Counted only root sessions for global and workspace session totals (excluding subagents and orphan subagent threads) while retaining full token, model, and tool consumption and default-merging descendant trees in `Session` mode.
- **Compact Speed Tooltips**: Displayed raw `modelId` labels in **Model Speed Trends** hover tooltips while keeping full disambiguated names in the legend bar.

## [0.2.1] - 2026-11-10

### Changed
- **Parallel Panel Startup & Theme Preload**: Parallelized initial config, telemetry, and analytics requests on panel boot, added an immediate loading skeleton before first paint, and cached panel theme variables in local storage to reduce startup flash.

### Fixed
- **Live Session Sync Across Switches**: Prioritized live CDP cascade IDs over stale iframe query fallbacks in `/api/analytics/session`, pushed session changes on `focus` and `visibilitychange`, and cleanly reset stale session context when switching conversations.
- **Telemetry Capsule Sidecar Toggle & Rebinding**: Prevented the left `<aside>` sidebar from being misdetected as an open Aux Pane, switched to explicit host selectors (`toggle-aux-sidebar`, `data-aux-pane-open`, `data-tab-id`), handled i18n-translated toggle buttons via `data-ag-orig-aria-label`, added SPA `popstate` route targeting and bounded async activation, and rebound `#ag-live-metrics-pill` handlers during hot re-injection.

## [0.2.0] - 2026-11-10

### Added
- **Panel State Persistence**: Remembers the active tab (`Analytics` / `Preferences`), selected analytics time range (including custom dates), and workspace scope toggle across reloads and windows.
- **Workspace Distribution Overhaul**: Added a `Follow Range` / `All Time` switch synced with the active filter and session, removed the 5-project cap, grouped standalone threads under `Conversations`, and added path tooltips plus click-to-open in the system file manager.

### Changed
- **Dynamic Model Aggregation**: Groups model usage and speed trends by canonical `modelId` with deterministic palette colors instead of static model lists, paired with refreshed model card badges and `tok/s` layout.
- **Token-Proportional Workspace Bars**: Scaled workspace distribution bars strictly by share of total tokens with a visible minimum marker.
- **Documentation**: Reorganized the feature overview in `README.md` and `README.zh-CN.md` around telemetry/analytics and theme/typography pillars.

### Fixed
- **Menu & Portal Font Inheritance**: Overrode `body[data-agy-font]` font variables so custom Latin, CJK, and monospace font stacks propagate reliably into floating menus and portals.

## [0.1.0] - 2026-11-09

### Added
- Initial standalone release built on Google Antigravity's native Plugin + Sidecar architecture with zero `.asar` patching.
- Real-time composer telemetry capsule (`tok/s`, TTFT, context headroom, output tokens) and multi-dimensional local SQLite analytics dashboard.
- Independent light/dark theme presets, separate Latin/CJK/monospace font stacks, lossless English / Simplified Chinese localization, live CDP hot reload, and host compatibility/Labs helpers.
