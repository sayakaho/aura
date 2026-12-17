<div align="center">

<img src="assets/logo.webp" alt="Aura" width="88" height="88" />

# Aura

**面向多端 AI 编程工具（Antigravity IDE / CLI、Claude Code 等）的遥测分析平台、跨端会话桥接（MCP Bridge）与可选的宿主界面增强套件。**

[![Version](https://img.shields.io/github/v/release/sayakaho/aura?color=7A1F1A)](https://github.com/sayakaho/aura/releases)
[![Release CI](https://github.com/sayakaho/aura/actions/workflows/release.yml/badge.svg)](https://github.com/sayakaho/aura/actions/workflows/release.yml)
[![Node](https://img.shields.io/badge/node-%3E%3D18.0.0-339933.svg)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-lightgrey.svg)](https://github.com/sayakaho/aura)
[![LINUX DO](https://img.shields.io/badge/community-LINUX_DO-1890ff.svg)](https://linux.do)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

[English](README.md) | 简体中文

[简介](#简介) · [界面预览](#界面预览) · [核心特性](#核心特性) · [快速开始](#快速开始) · [配置](#配置) · [架构](#架构) · [致谢](#致谢)

</div>

## 简介

**Aura** 是一套模块化、可按需组合的 AI 开发工具遥测与协作套件，不再局限于单一 IDE 插件——你可以**仅在本地独立运行 Web 控制台**，也可以**在普通服务器或 Cloudflare 上部署多设备聚合服务端**，还可以按需安装 **Antigravity / Claude Code 插件**获得跨端会话桥接与宿主界面增强。

| 模块 | 构建产物 | 核心能力与适用场景 | 运行环境 |
| :--- | :--- | :--- | :--- |
| **Aura Server & Web 控制台** | `dist/server/` | 默认 **纯本地单机模式**（直接解析本机 SQLite/JSONL/Protobuf，零云端依赖）；也可切换 **自托管 Hub 模式** 部署于普通服务器，聚合多设备上报 | macOS / Linux / Windows（Node 18+ 或 Bun） |
| **Aura Agent** | `dist/agent/` | 独立于 IDE 插件的轻量采集与增量同步守护进程，支持隐私脱敏与冷热分层上报至自托管 Hub 或 Cloudflare | macOS / Linux / Windows（Node 18+ 或 Bun） |
| **Cloudflare 无服务器后端（可选）** | `dist/cloud/` | 基于 Cloudflare Pages + D1 + R2 + Access 的无服务器云端部署方案 | Cloudflare |
| **Harness 插件（可选）** | `dist/plugins/*` | **Antigravity 插件**（Sidecar + CDP 主题/字体/胶囊/账号快切 + `/cc` 桥接）与 **Claude Code 插件**（`aura-bridge` MCP + `/agy`） | 跨端 MCP 全平台；Antigravity 宿主账号快切基于 macOS Keychain |

## 界面预览

### Aura Web 控制台 — 全局遥测总览（Overview）

![Aura Web 控制台全局概览](assets/screenshot-analytics.png)

### Aura Web 控制台 — 请求分析与会话瀑布流

<table>
  <tr>
    <th width="50%">Requests 请求流与检查器</th>
    <th width="50%">Sessions 会话列表与步进瀑布图</th>
  </tr>
  <tr>
    <td valign="top" align="center">
      <img src="assets/screenshot-web-requests.png" alt="Requests 请求流与检查器" width="100%" />
    </td>
    <td valign="top" align="center">
      <img src="assets/screenshot-web-sessions.png" alt="Sessions 会话列表与步进瀑布图" width="100%" />
    </td>
  </tr>
</table>

### 可选 Antigravity 宿主插件 — 界面主题、实时胶囊与偏好面板

![Aura 主工作台明暗主题对比](assets/screenshot-workspace.png)

![Aura 宿主账号切换、双遥测胶囊与 Overview 上下文面板](assets/screenshot-host.png)

<div align="center">
  <img src="assets/screenshot-preferences.png" alt="辅助面板偏好设置" width="460" />
</div>

## 核心特性

### 1. 多 Harness 遥测 Web 控制台
基于 Lit 与 Material 3 Expressive（`@m3e/web`）构建，统一聚合 **Antigravity IDE（App）**、**Antigravity CLI** 与 **Claude Code**（`~/.claude/projects/*.jsonl`）的遥测记录：
- **全局概览（Overview）**：支持按当前会话（含固定会话）、今日、昨日、本周、本月、近 7/30 天、全部时间与自定义日期聚合，提供环比 KPI 变化标签、多数据源/多设备筛选、活跃度时间轴（Tokens / 成本 / 请求数 / 按模型 / 按账号）、模型速率趋势（`tok/s`）、首字与总耗时散点图、模型消耗与 Token 构成/工具生态环形图、子代理执行拆分以及工作区分布。
- **请求流与深度检查器（Requests）**：基于 SQLite 请求索引（`RequestIndexStore`），提供时间窗口切换（`1h`–`All`）、全文检索、多维分面过滤（模型、账号、项目、数据源、缓存状态、TTFT/总耗时阈值）、可定制排序列、吞吐趋势图、CSV/JSON 导出，以及分屏 **Request Inspector**（耗时拆分、上下文增量对比、已加载 MCP / Skill / Agent 清单与缓存失效诊断）。
- **会话浏览与瀑布流（Sessions）**：支持跨 Harness 会话检索与子代理线程开关，提供会话上下文与缓存命中率演进图、逐请求 TTFT / Stream 瀑布条，并支持一键跳转单步请求检查器。
- **账号配额与一年期容量热力图**：独立追踪 App 与 CLI 账号消耗及商业 API 等价成本，展示订阅 Plan 标签、滚动 5h / 7d 配额校准容量与 364 天活跃度热力矩阵。
- **外观定制与离线快照（Settings）**：支持 Material 3 Expressive 动态主题种子色、明暗模式、默认落地页与轮询间隔配置，以及 `2.5K`–`50K` 规模的静态 **离线快照**（`file://` 直开）导出。

### 2. 三种灵活部署模式与多设备同步（无厂商锁定）
- **纯本地单机模式（默认）**：`aura-server` 默认监听 `127.0.0.1:51980`，直接读取本机数据，**无需云端、无需 Agent、无需 Token**。
- **普通服务器自托管 Hub 模式**：运行 `aura-server hub` 即可在任意 Linux / macOS / Windows 服务器（VPS / 内网服务器 / NAS）启动远端聚合服务，底层使用 **SQLite + 本地目录存储**，**完全不依赖 Cloudflare**，支持 `INGEST_TOKEN` 写入鉴权与可选 `VIEW_TOKEN` 访问密码。
- **Cloudflare 无服务器模式（可选）**：同一套后端接口可直接部署到 Cloudflare Pages + D1 + R2，并支持 Cloudflare Access RS256 JWT 零信任鉴权。
- **独立采集端 `aura-agent`**：监听本地数据源变化并按增量 gzip 压缩上报，内置三档隐私策略（`standard` 自动剥离绝对路径、`strict` 额外脱敏邮箱、`none` 原始上报）以及冷热分层归档，空闲轮询零远端请求。

### 3. 跨端会话桥接（`aura-bridge` MCP）
- **Antigravity ↔ Claude Code 双向互通**：内置标准 stdio MCP 服务端（`mcp/server.mjs`）与 HTTP `/mcp` 端点，支持跨工具列出、搜索与渐进式读取历史会话（`compact` → `turns` → `full_turn`）。
- **在 Antigravity 中操作 Claude Code**：通过 `/cc` 或 `@cc[...](session_id)` 引用并读取 Claude Code 会话上下文，或调用 `send_to_harness` / `get_harness_task` 直接在 Claude Code 中续跑或发起任务。
- **在 Claude Code 中回忆 Antigravity**：安装 `dist/plugins/claude-code` 后，可通过 `/agy` 命令或 `antigravity-bridge` 技能直接检索并阅读 Antigravity IDE / CLI 对话。

### 4. Antigravity 宿主增强插件（可选）
- **输入框双胶囊与 Overview 上下文卡**：底栏并行展示实时生成速率（`tok/s`）+ TTFT 胶囊与动态上下文水位胶囊（`ctx%`），Overview 面板内嵌上下文构成卡片与工具调用摘要徽章。
- **Google 账号快切与凭据保险库**：左侧栏展示真实头像、邮箱与订阅 Plan 标签，切换时同步系统 Keychain（macOS）与 `app_storage.json` 并平滑重启 Language Server。
- **Claude 风格主题、三轨字体与多语言**：支持亮/暗双模式独立预设、西文/CJK/等宽三轨字体、`zh-CN` / `ja-JP` / `ko-KR` 动态本地化、热重载、`custom.css` / `custom.js` 扩展以及零配置 CDP 自愈与防篡改守卫。

## 环境要求

| 依赖 | 要求 | 适用范围 |
| :--- | :--- | :--- |
| **Node.js** 或 **Bun** | Node.js `>= 18.0.0`（Node 22+ 原生 `node:sqlite` 加速，低版本自动 WASM 兜底）或 Bun `>= 1.2` | `aura-server`（本地 / 自托管 Hub）、`aura-agent`、MCP Bridge |
| **Bun** | `>= 1.2` | 源码构建与运行测试 |
| **Google Antigravity** | 支持 Plugin + Sidecar（首次启动自动安全自愈 CDP） | 仅使用 Antigravity 宿主插件时需要 |
| **系统** | macOS / Linux / Windows | 服务端与 Agent 全平台通用；Antigravity 宿主插件仅在 **macOS** 充分验证（账号快切依赖 macOS Keychain） |

## 快速开始

### 一键安装 `aura` CLI（推荐，macOS / Linux）

只要机器已有 **Node.js >= 18** 或 **Bun >= 1.2**，一行命令即可完成安装（内置本地控制台、自托管 Hub、同步 Agent 与 Antigravity / Claude Code 插件包）：

```bash
curl -fsSL https://raw.githubusercontent.com/sayakaho/aura/main/install.sh | sh
```

安装完成后可按需执行以下任一模式，无需 clone 源码或手动编译：

#### 方式一：纯本地单机使用（无需云端、无需 Agent、无需插件）

```bash
aura                        # 后台启动本地 Web 控制台（http://127.0.0.1:51980/web/）
aura open                   # 启动并在浏览器打开
aura service install local  # 可选：注册 launchd / systemd 开机自启
aura status                 # 查看运行状态与插件状态
aura logs local -f          # 实时查看日志
```

#### 方式二：普通服务器自托管 Hub + Agent（多设备聚合，无 Cloudflare 依赖）

1. **在服务器（VPS / 内网主机 / NAS）一键初始化并常驻运行 Hub**：

   ```bash
   # 先执行上述 curl 一键安装脚本，然后初始化（自动生成随机 INGEST_TOKEN 并保存至 ~/.config/aura/hub.json）
   aura hub init --host 0.0.0.0 --port 51980 --data-dir /var/lib/aura-hub

   # 后台启动或直接注册为系统服务（root / --system 安装至 /etc/systemd/system）
   aura hub start
   # 或：aura service install hub --system
   ```

   生产环境建议前置 Nginx / Caddy 反代提供 HTTPS；也可通过环境变量覆盖：`AURA_HOST`、`AURA_PORT`、`AURA_DATA_DIR`、`AURA_INGEST_TOKEN`、`AURA_VIEW_TOKEN`。

2. **在每台开发机配置并启动同步 Agent**：

   ```bash
   # 初始化配置（支持 --privacy standard|strict|none，默认 standard）
   aura agent init --url https://aura.example.com --token "<Hub 生成的 INGEST_TOKEN>" --name "MacBook-Pro"

   # 手动同步一次（或加 --dry-run 预览）
   aura agent sync

   # 后台启动守护进程，或注册为开机自启系统服务
   aura agent start
   # 或：aura service install agent
   ```

#### 方式三：安装 IDE / CLI 插件（可选）

```bash
aura plugin install all          # 同时安装 Antigravity 与 Claude Code 插件（并自动注册 Claude Code MCP / /agy）
aura plugin install antigravity  # 仅安装 Antigravity 宿主插件
aura plugin install claude-code  # 仅安装 Claude Code 跨端桥接插件
aura plugin status               # 查看插件安装与健康状态
```

- **CLI 配额桥接说明**：Antigravity Sidecar 首次启动时会自动安装 statusLine 包装脚本并串联 `~/.gemini/antigravity-cli/settings.json` 中的 `statusLine.command`（保留已有自定义命令）。在 `config.json` 中设置 `"cliQuotaBridge": false` 或设置 `AURA_CLI_QUOTA_BRIDGE=0` 后重启即可还原。
- **仅需插件（无需 Web UI / CLI）**：可直接从 [GitHub Releases](https://github.com/sayakaho/aura/releases) 下载独立无 WebUI 插件包：
  - Antigravity：`aura-plugin-antigravity-v*.zip`（解压至 `~/.gemini/config/plugins/aura-dashboard`）
  - Claude Code：`aura-plugin-claude-code-v*.zip`（解压并在 Claude Code 中加载）

#### 常用运维命令

```bash
aura doctor                 # 一键诊断运行环境、数据源、服务与插件状态
aura upgrade                # 拉取最新 GitHub Release 并校验 SHA256 自动升级（保留全部配置）
aura upgrade --check        # 仅检查新版本
aura service status         # 查看 launchd / systemd 托管服务状态
aura stop                   # 停止本地服务（或 aura hub stop / aura agent stop）
```

### 方式四：Cloudflare 无服务器云端与源码构建（可选）

若需要部署到 Cloudflare Pages + D1 + R2，或进行本地源码二次开发：

```bash
git clone https://github.com/sayakaho/aura.git
cd aura
bun install
bun run build

# 可选：部署 Cloudflare 无服务器版本
bun run db:migrate:remote
bun run deploy:cloud
```

随后在开发机通过 `aura agent init --url https://<your-pages-domain> --token <INGEST_TOKEN>` 同步即可（若启用了 Cloudflare Access，附加 `--cf-access-id` 与 `--cf-access-secret`）。

## 配置

首次运行时，Aura 会在持久化目录初始化配置与缓存（可通过 `AURA_CONFIG_DIR` / `AURA_CACHE_DIR` 覆盖），升级不会覆盖用户文件：
- **配置与状态目录**：macOS / Linux 为 `~/.config/aura/`（Windows 为 `%APPDATA%\aura\`）
- **缓存、索引与离线包目录**：macOS / Linux 为 `~/.cache/aura/`（Windows 为 `%LOCALAPPDATA%\aura\Cache\`）

| 文件 / 目录 | 所在位置 | 说明 |
| :--- | :--- | :--- |
| `config.json` | 配置目录 | 经 Schema 校验的宿主插件主配置（`AuraConfig`） |
| `hub.json` | 配置目录 | `aura hub init` 生成的自托管 Hub 监听地址、数据目录与鉴权密钥 |
| `agent.json` | 配置目录 | `aura agent` 远端服务端地址、Token、设备 ID 与隐私策略配置 |
| `hub/`（或 `--data-dir`） | 配置目录 / 自定义 | 自托管 Hub 模式的持久化数据目录（`aura_hub.db` 与 `objects/` 压缩归档） |
| `custom.css` / `custom.js` | 配置目录 | 宿主插件自定义样式表与顶层扩展脚本 |
| `accounts_vault.json` | 配置目录 | Google 多账号快切凭据保险库元数据 |
| `account_timeline*.json` / `quota_*.json` | 配置目录 | IDE 与 CLI 账号时间线及 5h / 7d 配额容量校准状态 |
| `aura_requests_index.db` / `aura_analytics_cache_v20.json` | 缓存目录 | 可重建的本地 SQLite 请求明细索引与聚合缓存 |
| `agent_sync_state.json` | 缓存目录 | `aura-agent` 增量同步游标与脏摘要状态 |
| `web/` | 缓存目录 | 导出的静态离线快照包（`index.html` 与分片 JSONP 数据） |

## 架构

```text
多端本地数据源
  ├── Antigravity IDE（SQLite / Protobuf & Language Server）
  ├── Antigravity CLI（cli.log / antigravity-acp）
  └── Claude Code（~/.claude/projects/*.jsonl）
        │
        ├──► 1. 纯本地一体模式：aura-server（dist/server/cli.mjs，默认 127.0.0.1:51980）
        │         ├── HarnessAdapterRegistry + GlobalAnalyticsEngine + SQLite RequestIndexStore
        │         ├── MD3 Expressive Web 控制台（dist/server/web/）与静态离线快照导出
        │         └── HTTP /mcp 与会话桥接 API（/api/bridge/*）
        │
        ├──► 2. 远端多设备模式：aura-agent（dist/agent/cli.mjs）增量压缩上报
        │         ├──► 自托管 Hub：aura-server hub（SQLite + 本地目录对象存储，零 Cloudflare 依赖）
        │         └──► Cloudflare 无服务器（可选）：dist/cloud/_worker.js（Pages + D1 + R2 + Access）
        │
        └──► 3. 可选 Harness 插件
                  ├── Antigravity 插件（dist/plugins/antigravity/）
                  │     ├── Sidecar：CDP 自愈、主题/字体/多语言热注入、账号快切、偏好面板
                  │     └── aura-bridge MCP（/cc & @cc）与 SessionStart Hook
                  └── Claude Code 插件（dist/plugins/claude-code/）
                        └── aura-bridge MCP、/agy 命令与 antigravity-bridge 技能
```

<details>
<summary>目录结构</summary>

```text
aura/
├── .github/workflows/release.yml   # CI 校验与构建发布流程（含 CLI 与插件双发布包）
├── install.sh                      # POSIX 一键安装脚本（curl | sh）
├── assets/                         # 图标与界面预览截图
├── migrations/                     # 远端/Hub 聚合数据库 Schema（0001_init.sql）
├── scripts/                        # 多目标构建、Cloudflare 部署、软链与热重载脚本
├── skills/aura-theme/SKILL.md      # 宿主技能声明、配置 Schema 与 HTTP API 规范
├── src/
│   ├── agent/                      # 独立遥测采集与增量同步引擎
│   ├── cli/                        # 统一 `aura` CLI（进程管理、launchd/systemd、插件、诊断、自更新）
│   ├── cloud/                      # 远端聚合服务端（通用 Handler、SQLite/FS Hub 适配器、CF Worker/Access）
│   ├── harness/                    # 多 Harness 适配器注册表（Antigravity、Claude Code）
│   ├── harness-targets/            # 多插件分发目标生成器（antigravity、claude-code）
│   ├── injection/                  # Antigravity 宿主注入运行时、主题样式、多语言、双胶囊与上下文卡片
│   ├── panel/                      # Antigravity 辅助面板 Preferences 前端
│   ├── presets/                    # 用户配置目录初始模板
│   ├── server/                     # 本地 Web Server、Sidecar、analytics/ 引擎、MCP Bridge、自愈与 CDP
│   ├── shared/                     # 共享分析 ViewModel、云同步协议、定价、TPS、项目解析与配置校验
│   ├── types/                      # TypeScript 契约与 Sidecar SDK 声明
│   └── web/                        # 独立 MD3 Expressive Web 控制台（Lit + @m3e/web）
├── tests/                          # 单元测试与端到端回归测试
├── LICENSE
├── package.json
├── plugin.json                     # 插件元数据清单
└── tsconfig.json
```

</details>

开发期常用命令：`bun run typecheck`、`bun test`、`bun run reload`（快速重编并热重启本地服务与 Antigravity 客户端）。更多配置结构与接口规范参见 [`skills/aura-theme/SKILL.md`](skills/aura-theme/SKILL.md)。

## 致谢

本项目宿主主题与界面交互设计参考了 **船板（[@Anarcadia](https://github.com/Anarcadia)）** 的 [**chuanban-antigravity-theme-patch**](https://github.com/Anarcadia/chuanban-antigravity-theme-patch)，主要借鉴了以下部分：

- 暖纸色亮色配色方案与字体混排思路
- 初版简体中文界面翻译词典
- 输入框实时指标胶囊构想

欢迎在 [**LINUX DO**](https://linux.do) 社区交流与反馈使用体验。

本项目遵循 [MIT](LICENSE) 协议开源。
