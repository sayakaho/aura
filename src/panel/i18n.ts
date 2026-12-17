/**
 * Aura Dashboard · Panel Localization Engine & Dictionaries
 *
 * All dictionaries (ZH, JA, KO) strictly implement the PanelTranslations contract
 * based on the single source of truth in PANEL_BASE_KEYS (i18n-base.ts).
 */

import { normalizeLanguage, resolveWidgetLocale } from '../shared/config-schema';
import type { AuraConfig, WidgetLocale } from '../types';
import {
  PANEL_BASE_KEYS,
  type PanelTranslationKey,
  type PanelTranslations
} from './i18n-base';

export { PANEL_BASE_KEYS, type PanelTranslationKey, type PanelTranslations };

let currentLang: AuraConfig['language'] = 'default';
if (typeof window !== 'undefined') {
  const cached = window.localStorage?.getItem('aura.panel.language');
  if (cached) {
    currentLang = normalizeLanguage(cached, 'default');
  }
}

const origTextMap = new WeakMap<Node, string>();
const origAttrMap = new WeakMap<Element, Record<string, string>>();
let hasAppliedNonDefaultLang = currentLang !== 'default';

export const PANEL_TRANSLATIONS_ZH: PanelTranslations = {
  "* Client-side toggle only. Backend routing & independent API key rely on server-side entitlements and may not be functional.": "* 仅为客户端功能开关，后端路由与独立 API Key 取决于服务端权限，未必可用。",
  "* Client-side toggles only. Feature availability depends on Google server-side support.": "* 仅为客户端功能开关，具体特性是否可用取决于 Google 服务端支持。",
  "Absolute Collinear": "绝对同行紧凑",
  "Activate Cloud Development Environment container and terminal integration.": "激活云端工作站容器化开发环境与终端集成。",
  "Active color scheme when the system is in dark appearance.": "系统处于深色外观时生效的色彩方案。",
  "Active color scheme when the system is in light appearance.": "系统处于浅色外观时生效的色彩方案。",
  "Advanced Settings": "高级实验性设置",
  "Antigravity IDE (Embedded)": "Antigravity IDE 内嵌框架",
  "Appearance & Themes": "外观与主题",
  "Architecture changes require a host window reload to take full effect.": "架构级改动需要重载宿主窗口方可完全生效。",
  "Aura Dashboard": "Aura 控制台",
  "Auto-open Overview Panel": "新对话自动展开 Overview 面板",
  "Automatically expand the Overview panel when a conversation starts.": "每次开始或进入未折叠的对话时自动激活右侧 Overview 面板。",
  "Base reading font size for conversational text and Markdown.": "对话文本与 Markdown 的基础阅读字号。",
  "Bottom Toolbar Layout": "底部工具栏布局",
  "Bring Your Own Account (BYOA)": "自带外部账号模式 (BYOA)",
  "Bypass Enterprise Restrictions": "绕过企业策略限制",
  "Canary": "金丝雀渠道 (Canary)",
  "CDP Engine Status": "CDP 引擎状态",
  "Chat Message Font Size": "聊天消息字号",
  "Chinese (Simplified)": "简体中文",
  "Choose official English or community Chinese localization.": "选择官方英文原版、社区中文汉化或日语界面。",
  "Claude Dark": "Claude 深色",
  "Claude Light": "Claude 浅色",
  "Cloud Workstation (CDE) Mode": "云开发环境 (CDE) 模式",
  "Code & Monospace Font (Mono)": "代码与等宽字体 (Mono)",
  "Component Layout & Alignment": "组件布局与对齐",
  "Configuration applied in real-time": "配置已实时生效",
  "Connected": "已连接",
  "Connected to Antigravity host": "已连接至 Antigravity 宿主",
  "Connected to host": "已连接至宿主",
  "Custom Fallback Font Family": "自定义回退中日韩字体",
  "Custom font name...": "自定义字体名称...",
  "Custom Monospace Font Family": "自定义等宽字体",
  "Custom Primary Font Family": "自定义主要西文字体",
  "Customize color presets and composer micro-relief borders for Light and Dark modes.": "为浅色与深色模式自定义色彩预设及输入框微浮雕边框。",
  "Dark Mode Preset": "深色模式预设",
  "Default": "系统默认",
  "Detecting Antigravity CDP port...": "正在检测 Antigravity CDP 调试端口...",
  "Dev": "开发版 (Dev)",
  "Direct Microphone Access": "直连麦克风访问权限",
  "Directly grant audio input and voice pipeline streaming privileges.": "直接授予本地音频输入与语音管道流式传输原生权限。",
  "Disable enterprise policy blocks on custom plugins, MCP tools, and external models.": "禁用企业组织针对第三方插件、MCP 工具及外部模型的策略拦截。",
  "Displays token rate pill on composer with hover detailed popup.": "在输入框显示速度指标胶囊，悬浮可查看完整详细弹窗。",
  "Dogfood": "内测版 (Dogfood)",
  "e.g. Inter, Helvetica": "例：Inter, Helvetica",
  "e.g. LXGW WenKai, PingFang SC": "例：霞鹜文楷, 苹方-简",
  "e.g. Menlo, JetBrains Mono": "例：Menlo, JetBrains Mono",
  "Enable independent API key and custom account routing mode.": "启用独立 API 密钥与第三方自定义账号路由模式。",
  "Enable Labs & Developer Mode": "启用 Labs 实验室与开发者模式",
  "English (Default)": "English (原生英文)",
  "Enter an installed CJK sans-serif font family.": "输入本机已安装的中日韩无衬线字体名称。",
  "Enter an installed Latin sans-serif font family.": "输入本机已安装的西文无衬线字体名称。",
  "Enter an installed monospace font family.": "输入本机已安装的等宽字体名称。",
  "Enumerate system fonts directly with primary Latin font and CJK fallback separation.": "原生枚举本地系统字体，支持西文主字体与中日韩 (CJK) 回退字体独立链式配置。",
  "Failed to open browser": "打开浏览器失败",
  "Fallback for CJK characters (PingFang SC, Sarasa UI SC, LXGW WenKai).": "中日韩字符回退字体 (苹方、更纱黑体、霞鹜文楷等)。",
  "Fallback Sans Font (Chinese / CJK)": "回退无衬线字体 (中日韩 CJK)",
  "Hard-reload active Antigravity window to refresh frozen architecture singletons.": "硬重载当前 Antigravity 窗口以刷新冻结的底层架构单例状态。",
  "Hide Dropdown Arrows": "隐藏下拉三角箭头",
  "Host Connection Status": "宿主连接状态",
  "Host interface customization, live telemetry capsule settings, and Web Console shortcut.": "Antigravity 宿主界面个性化定制、实时遥测胶囊设置与 Web 控制台快捷入口。",
  "Host Presentation Variant": "宿主呈现形态变体",
  "Host Window Reload": "宿主窗口重载",
  "Host window reloaded": "宿主窗口已重载",
  "Internal": "内部版 (Internal)",
  "Japanese (日本語)": "日本語 (Japanese)",
  "Korean (한국어)": "한국어 (Korean)",
  "Language & Localization": "语言与本地化",
  "Light Mode Preset": "浅色模式预设",
  "Monitor model speed (tok/s), TTFT, and context usage directly on composer.": "在输入栏下方直观监控模型生成速率 (tok/s)、TTFT 延迟与上下文占用。",
  "Move project bar left, align telemetry/model/mode horizontally.": "项目标签靠左，性能遥测、模型与模式在右侧水平对齐。",
  "Native Default": "官方默认",
  "Network error": "网络请求异常",
  "Official Native": "官方原生布局",
  "Open Full Web Console & Request Inspector": "打开完整 Web 控制台与请求详情检视器",
  "Opened Web Console in browser": "已在浏览器中打开 Web 控制台",
  "port": "端口",
  "Primary Sans Font (Latin / Western)": "主要西文无衬线字体 (拉丁字母/英文)",
  "Pure Light": "纯白极简",
  "Real-time Telemetry Capsule": "实时性能遥测胶囊",
  "Reapply Now": "立即重新应用",
  "Rearrange composer outer metadata and new session toolbars.": "重排输入框外围元数据及新会话工具栏的元素分布。",
  "Recompile active configuration and push latest styles to all windows.": "重新编译当前配置并向所有已连接窗口热推送最新样式。",
  "Release Channel Track": "版本发布更新通道 (Track)",
  "Reload failed": "重载失败",
  "Reload Window": "重载窗口",
  "Reload Window Now": "立即重载窗口",
  "Remove small arrows from toolbar buttons for a cleaner aesthetic.": "移除工具栏按钮中的下拉小箭头，保持视觉清爽。",
  "Request error": "请求发生错误",
  "Save failed": "保存配置失败",
  "Searching window...": "正在寻找宿主窗口...",
  "Select native application update track & internal API capabilities.": "选择客户端原生更新轨道与内部 API 功能特性等级。",
  "Session Live Metrics Capsule": "会话实时指标胶囊",
  "SQLite conversation database polling interval.": "底层 SQLite 会话数据库的轮询采样间隔。",
  "Stable (Default)": "稳定版 (默认)",
  "Standalone Desktop (Default)": "独立桌面客户端 (Default)",
  "Style Hot Reload": "样式热重载",
  "Styles recompiled and re-applied": "样式已重新编译并生效",
  "Subtle outer glow border on home, glowing vintage dark red on focus.": "首页呈现柔和的外发光边框，聚焦时呈现典雅深红微光。",
  "Switch display language for Antigravity host interface.": "切换 Antigravity 宿主界面与控制台的显示语言。",
  "Switch presentation architecture between standalone app and IDE-embedded frame.": "在独立桌面客户端与 IDE 内嵌窗口呈现架构之间切换。",
  "Telemetry Sampling Rate": "遥测采样频率",
  "Typography System": "字体排印系统",
  "UI Language": "界面语言",
  "Unlock native Labs experimental features panel and internal developer settings.": "解锁官方原生 Labs 实验特性面板与内部开发者调试开关。",
  "Used for codeblocks, terminal output, and monospace alignment.": "用于代码块、终端输出与等宽文本对齐。",
  "Used for Latin characters, numbers, and primary UI elements.": "用于英文字母、数字和主要界面文字元素。",
  "Vintage Deep": "复古深邃 (Vintage Deep)",
  "Vintage Wax Seal Composer": "复古火漆微浮雕输入框",
  "Web Console ↗": "Web 控制台 ↗",
  "Window reload failed": "窗口重载失败",
  "window(s)": "个窗口",
};

export const PANEL_TRANSLATIONS_JA: PanelTranslations = {
  "* Client-side toggle only. Backend routing & independent API key rely on server-side entitlements and may not be functional.": "* クライアント側のスイッチのみです。バックエンドのルーティングや独自 API キーはサーバー側の権限に依存し、利用できない場合があります。",
  "* Client-side toggles only. Feature availability depends on Google server-side support.": "* クライアント側のスイッチのみです。実際の機能の可否は Google サーバー側のサポートに依存します。",
  "Absolute Collinear": "完全一行インライン",
  "Activate Cloud Development Environment container and terminal integration.": "クラウド開発環境のコンテナおよびターミナル統合を有効化します。",
  "Active color scheme when the system is in dark appearance.": "システムがダーク外観のときに適用されるカラースキーム。",
  "Active color scheme when the system is in light appearance.": "システムがライト外観のときに適用されるカラースキーム。",
  "Advanced Settings": "高度な実験的設定",
  "Antigravity IDE (Embedded)": "Antigravity IDE (組み込み)",
  "Appearance & Themes": "外観とテーマ",
  "Architecture changes require a host window reload to take full effect.": "アーキテクチャの変更を完全に反映するにはホストウィンドウの再読み込みが必要です。",
  "Aura Dashboard": "Aura ダッシュボード",
  "Auto-open Overview Panel": "会話開始時に Overview パネルを自動で開く",
  "Automatically expand the Overview panel when a conversation starts.": "新しい会話を開始した際に Overview パネルを自動的に展開します。",
  "Base reading font size for conversational text and Markdown.": "会話テキストと Markdown の基本読み取りフォントサイズ。",
  "Bottom Toolbar Layout": "下部ツールバーの配置",
  "Bring Your Own Account (BYOA)": "BYOA モード (自前アカウント)",
  "Bypass Enterprise Restrictions": "企業ポリシー制限をバイパス",
  "Canary": "Canary (カナリア版)",
  "CDP Engine Status": "CDP エンジンステータス",
  "Chat Message Font Size": "チャットメッセージのフォントサイズ",
  "Chinese (Simplified)": "中国語 (簡体字)",
  "Choose official English or community Chinese localization.": "公式英語または多言語ローカライズを選択します。",
  "Claude Dark": "Claude ダーク",
  "Claude Light": "Claude ライト",
  "Cloud Workstation (CDE) Mode": "クラウドワークステーション (CDE) モード",
  "Code & Monospace Font (Mono)": "コード＆等幅フォント (Mono)",
  "Component Layout & Alignment": "コンポーネント配置＆アライメント",
  "Configuration applied in real-time": "設定がリアルタイムに適用されました",
  "Connected": "接続済み",
  "Connected to Antigravity host": "Antigravity ホストに接続済み",
  "Connected to host": "ホストに接続済み",
  "Custom Fallback Font Family": "カスタム CJK フォールバックフォント",
  "Custom font name...": "カスタムフォント名...",
  "Custom Monospace Font Family": "カスタム等幅フォント",
  "Custom Primary Font Family": "カスタムメイン英数字フォント",
  "Customize color presets and composer micro-relief borders for Light and Dark modes.": "ライトモードとダークモードのカラープリセットおよびコンポーザーの境界線をカスタマイズします。",
  "Dark Mode Preset": "ダークモードプリセット",
  "Default": "システム既定",
  "Detecting Antigravity CDP port...": "Antigravity CDP デバッグポートを検出中...",
  "Dev": "Dev (開発版)",
  "Direct Microphone Access": "マイク直接アクセス権限",
  "Directly grant audio input and voice pipeline streaming privileges.": "ローカル音声入力とストリーミングパイプラインの権限を直接付与します。",
  "Disable enterprise policy blocks on custom plugins, MCP tools, and external models.": "カスタムプラグイン、MCP ツール、外部モデルに対する企業ポリシーのブロックを無効化します。",
  "Displays token rate pill on composer with hover detailed popup.": "入力ボックスに速度メトリクスバッジを表示し、ホバーで詳細ポップアップを確認できます。",
  "Dogfood": "Dogfood (内部テスト版)",
  "e.g. Inter, Helvetica": "例: Inter, Helvetica",
  "e.g. LXGW WenKai, PingFang SC": "例: 霞鹜文楷, PingFang SC",
  "e.g. Menlo, JetBrains Mono": "例: Menlo, JetBrains Mono",
  "Enable independent API key and custom account routing mode.": "独立した API キーとカスタムアカウントルーティングモードを有効にします。",
  "Enable Labs & Developer Mode": "Labs および開発者モードを有効化",
  "English (Default)": "English (公式英語)",
  "Enter an installed CJK sans-serif font family.": "インストール済みの CJK サンセリフフォント名を入力してください。",
  "Enter an installed Latin sans-serif font family.": "インストール済みの欧文サンセリフフォント名を入力してください。",
  "Enter an installed monospace font family.": "インストール済みの等幅フォント名を入力してください。",
  "Enumerate system fonts directly with primary Latin font and CJK fallback separation.": "欧文プライマリフォントと CJK フォールバックを個別に指定してシステムフォントを設定します。",
  "Failed to open browser": "ブラウザを開けませんでした",
  "Fallback for CJK characters (PingFang SC, Sarasa UI SC, LXGW WenKai).": "CJK 文字用フォールバック (PingFang SC、更紗ゴシック、霞鹜文楷など)。",
  "Fallback Sans Font (Chinese / CJK)": "フォールバックサンセリフフォント (CJK / 日本語)",
  "Hard-reload active Antigravity window to refresh frozen architecture singletons.": "現在の Antigravity ウィンドウを強制リロードし、停止した内部シングルトンを再初期化します。",
  "Hide Dropdown Arrows": "ドロップダウン矢印を非表示",
  "Host Connection Status": "ホスト接続ステータス",
  "Host interface customization, live telemetry capsule settings, and Web Console shortcut.": "Antigravity ホスト画面のカスタマイズ、リアルタイムテレメトリカプセル設定、Web コンソール起動。",
  "Host Presentation Variant": "ホスト表示バリアント",
  "Host Window Reload": "ホストウィンドウの再読み込み",
  "Host window reloaded": "ホストウィンドウが再読み込みされました",
  "Internal": "Internal (社内限定)",
  "Japanese (日本語)": "日本語 (Japanese)",
  "Korean (한국어)": "한국어 (Korean)",
  "Language & Localization": "言語とローカライズ",
  "Light Mode Preset": "ライトモードプリセット",
  "Monitor model speed (tok/s), TTFT, and context usage directly on composer.": "入力欄の下でモデル生成速度 (tok/s)、TTFT、コンテキスト使用量を直感的に監視します。",
  "Move project bar left, align telemetry/model/mode horizontally.": "プロジェクトバーを左に配置し、テレメトリ/モデル/モードを水平に整列します。",
  "Native Default": "公式デフォルト",
  "Network error": "ネットワークリクエストエラー",
  "Official Native": "公式ネイティブ",
  "Open Full Web Console & Request Inspector": "完全版 Web コンソール＆リクエストインスペクタを開く",
  "Opened Web Console in browser": "ブラウザで Web コンソールを開きました",
  "port": "ポート",
  "Primary Sans Font (Latin / Western)": "メイン欧文サンセリフフォント (英数字)",
  "Pure Light": "ピュアライト",
  "Real-time Telemetry Capsule": "リアルタイム性能テレメトリカプセル",
  "Reapply Now": "今すぐ再適用",
  "Rearrange composer outer metadata and new session toolbars.": "プロンプト入力欄の外周メタデータと新規セッションツールバーの配置を再編成します。",
  "Recompile active configuration and push latest styles to all windows.": "現在の設定を再コンパイルし、接続中の全ウィンドウに最新スタイルをホット反映します。",
  "Release Channel Track": "リリース更新トラック (Track)",
  "Reload failed": "再読み込みに失敗しました",
  "Reload Window": "ウィンドウを再読み込み",
  "Reload Window Now": "今すぐウィンドウを再読み込み",
  "Remove small arrows from toolbar buttons for a cleaner aesthetic.": "ツールバーボタンから小さな矢印を取り除き、より洗練された美しさを実現します。",
  "Request error": "リクエストエラーが発生しました",
  "Save failed": "設定の保存に失敗しました",
  "Searching window...": "ホストウィンドウを検索中...",
  "Select native application update track & internal API capabilities.": "クライアントの更新トラックと内部 API 機能のレベルを選択します。",
  "Session Live Metrics Capsule": "セッションリアルタイムメトリクスカプセル",
  "SQLite conversation database polling interval.": "基底の SQLite 会話データベースのポーリング間隔。",
  "Stable (Default)": "Stable (既定)",
  "Standalone Desktop (Default)": "スタンドアロンデスクトップ (デフォルト)",
  "Style Hot Reload": "スタイルホットリロード",
  "Styles recompiled and re-applied": "スタイルが再コンパイルされ再適用されました",
  "Subtle outer glow border on home, glowing vintage dark red on focus.": "ホーム画面では繊細な外光ボーダー、フォーカス時には優雅な深紅の光を放ちます。",
  "Switch display language for Antigravity host interface.": "Antigravity ホストインターフェースおよびダッシュボードの表示言語を切り替えます。",
  "Switch presentation architecture between standalone app and IDE-embedded frame.": "スタンドアロンデスクトップアプリと IDE 組み込みフレームの間で表示アーキテクチャを切り替えます。",
  "Telemetry Sampling Rate": "テレメトリサンプリング間隔",
  "Typography System": "タイポグラフィ",
  "UI Language": "UI 言語",
  "Unlock native Labs experimental features panel and internal developer settings.": "公式の Labs 実験的機能パネルと内部開発者向け設定のロックを解除します。",
  "Used for codeblocks, terminal output, and monospace alignment.": "コードブロック、ターミナル出力、等幅テキストの配置に使用されます。",
  "Used for Latin characters, numbers, and primary UI elements.": "英数字や主要な UI 要素に使用されます。",
  "Vintage Deep": "ヴィンテージディープ (Vintage Deep)",
  "Vintage Wax Seal Composer": "ヴィンテージシーリングスタンプ入力欄",
  "Web Console ↗": "Web コンソール ↗",
  "Window reload failed": "ウィンドウの再読み込みに失敗しました",
  "window(s)": "個のウィンドウ",
};

export const PANEL_TRANSLATIONS_KO: PanelTranslations = {
  "* Client-side toggle only. Backend routing & independent API key rely on server-side entitlements and may not be functional.": "* 클라이언트 전용 스위치입니다. 백엔드 라우팅 및 독립 API 키는 서버 측 권한에 따라 달라지며 작동하지 않을 수 있습니다.",
  "* Client-side toggles only. Feature availability depends on Google server-side support.": "* 클라이언트 전용 스위치입니다. 실제 기능 사용 가능 여부는 Google 서버 측 지원에 따라 결정됩니다.",
  "Absolute Collinear": "절대적 한 줄 정렬",
  "Activate Cloud Development Environment container and terminal integration.": "클라우드 개발 환경 컨테이너 및 터미널 통합을 활성화합니다.",
  "Active color scheme when the system is in dark appearance.": "시스템이 다크 모드일 때 적용되는 색상 구성표.",
  "Active color scheme when the system is in light appearance.": "시스템이 라이트 모드일 때 적용되는 색상 구성표.",
  "Advanced Settings": "고급 실험 설정",
  "Antigravity IDE (Embedded)": "Antigravity IDE (임베디드)",
  "Appearance & Themes": "모양 및 테마",
  "Architecture changes require a host window reload to take full effect.": "아키텍처 변경 사항을 완전히 적용하려면 호스트 창을 새로고침해야 합니다.",
  "Aura Dashboard": "Aura 대시보드",
  "Auto-open Overview Panel": "대화 시작 시 Overview 패널 자동 열기",
  "Automatically expand the Overview panel when a conversation starts.": "새 대화를 시작할 때 Overview 패널을 자동으로 펼칩니다.",
  "Base reading font size for conversational text and Markdown.": "대화 텍스트 및 Markdown의 기본 읽기 글꼴 크기입니다.",
  "Bottom Toolbar Layout": "하단 도구 모음 레이아웃",
  "Bring Your Own Account (BYOA)": "BYOA 모드 (자체 계정 사용)",
  "Bypass Enterprise Restrictions": "엔터프라이즈 정책 제한 우회",
  "Canary": "Canary (카나리아)",
  "CDP Engine Status": "CDP 엔진 상태",
  "Chat Message Font Size": "채팅 메시지 글꼴 크기",
  "Chinese (Simplified)": "중국어 (간체)",
  "Choose official English or community Chinese localization.": "공식 영어 또는 다국어 로컬라이제이션을 선택합니다.",
  "Claude Dark": "Claude 다크",
  "Claude Light": "Claude 라이트",
  "Cloud Workstation (CDE) Mode": "클라우드 워크스테이션 (CDE) 모드",
  "Code & Monospace Font (Mono)": "코드 및 고정폭 글꼴 (Mono)",
  "Component Layout & Alignment": "컴포넌트 레이아웃 및 정렬",
  "Configuration applied in real-time": "설정이 실시간으로 적용되었습니다",
  "Connected": "연결됨",
  "Connected to Antigravity host": "Antigravity 호스트에 연결됨",
  "Connected to host": "호스트에 연결됨",
  "Custom Fallback Font Family": "사용자 지정 CJK 대체 글꼴",
  "Custom font name...": "사용자 지정 글꼴 이름...",
  "Custom Monospace Font Family": "사용자 지정 고정폭 글꼴",
  "Custom Primary Font Family": "사용자 지정 기본 글꼴",
  "Customize color presets and composer micro-relief borders for Light and Dark modes.": "라이트 및 다크 모드의 색상 프리셋과 입력창 마이크로 릴리프 테두리를 맞춤 설정합니다.",
  "Dark Mode Preset": "다크 모드 프리셋",
  "Default": "시스템 기본값",
  "Detecting Antigravity CDP port...": "Antigravity CDP 디버깅 포트 감지 중...",
  "Dev": "Dev (개발자용)",
  "Direct Microphone Access": "마이크 직접 접근 권한",
  "Directly grant audio input and voice pipeline streaming privileges.": "로컬 오디오 입력 및 음성 스트리밍 파이프라인 권한을 직접 부여합니다.",
  "Disable enterprise policy blocks on custom plugins, MCP tools, and external models.": "사용자 지정 플러그인, MCP 도구 및 외부 모델에 대한 기업 정책 차단을 비활성화합니다.",
  "Displays token rate pill on composer with hover detailed popup.": "입력창에 속도 지표 캡슐을 표시하고 호버 시 세부 팝업을 확인할 수 있습니다.",
  "Dogfood": "Dogfood (내부 테스트용)",
  "e.g. Inter, Helvetica": "예: Inter, Helvetica",
  "e.g. LXGW WenKai, PingFang SC": "예: LXGW WenKai, PingFang SC",
  "e.g. Menlo, JetBrains Mono": "예: Menlo, JetBrains Mono",
  "Enable independent API key and custom account routing mode.": "독립 API 키 및 사용자 지정 계정 라우팅 모드를 활성화합니다.",
  "Enable Labs & Developer Mode": "Labs 및 개발자 모드 활성화",
  "English (Default)": "English (기본값)",
  "Enter an installed CJK sans-serif font family.": "설치된 CJK 산세리프 글꼴 이름을 입력하세요.",
  "Enter an installed Latin sans-serif font family.": "설치된 라틴 산세리프 글꼴 이름을 입력하세요.",
  "Enter an installed monospace font family.": "설치된 고정폭 글꼴 이름을 입력하세요.",
  "Enumerate system fonts directly with primary Latin font and CJK fallback separation.": "영문 기본 폰트와 CJK 대체 폰트를 개별 지정하여 시스템 폰트를 설정합니다.",
  "Failed to open browser": "브라우저를 열지 못했습니다",
  "Fallback for CJK characters (PingFang SC, Sarasa UI SC, LXGW WenKai).": "CJK 문자를 위한 대체 글꼴 (PingFang SC, Sarasa UI SC, LXGW WenKai 등).",
  "Fallback Sans Font (Chinese / CJK)": "대체 산세리프 글꼴 (한국어 / CJK)",
  "Hard-reload active Antigravity window to refresh frozen architecture singletons.": "현재 Antigravity 창을 강제 새로고침하여 정지된 내부 싱글톤을 초기화합니다.",
  "Hide Dropdown Arrows": "드롭다운 화살표 숨기기",
  "Host Connection Status": "호스트 연결 상태",
  "Host interface customization, live telemetry capsule settings, and Web Console shortcut.": "Antigravity 호스트 인터페이스 맞춤 설정, 실시간 텔레메트리 캡슐 설정 및 Web 콘솔 바로가기.",
  "Host Presentation Variant": "호스트 표시 형태",
  "Host Window Reload": "호스트 창 새로고침",
  "Host window reloaded": "호스트 창이 새로고침되었습니다",
  "Internal": "Internal (사내 전용)",
  "Japanese (日本語)": "일본어 (Japanese)",
  "Korean (한국어)": "한국어 (Korean)",
  "Language & Localization": "언어 및 로컬라이제이션",
  "Light Mode Preset": "라이트 모드 프리셋",
  "Monitor model speed (tok/s), TTFT, and context usage directly on composer.": "입력창 아래에서 모델 생성 속도(tok/s), TTFT 및 컨텍스트 사용량을 직관적으로 모니터링합니다.",
  "Move project bar left, align telemetry/model/mode horizontally.": "프로젝트 표시줄을 왼쪽으로 이동하고 텔레메트리/모델/모드를 가로로 정렬합니다.",
  "Native Default": "공식 기본값",
  "Network error": "네트워크 오류",
  "Official Native": "공식 기본 레이아웃",
  "Open Full Web Console & Request Inspector": "전체 Web 콘솔 및 요청 인스펙터 열기",
  "Opened Web Console in browser": "브라우저에서 Web 콘솔을 열었습니다",
  "port": "포트",
  "Primary Sans Font (Latin / Western)": "기본 라틴 산세리프 글꼴 (영문/숫자)",
  "Pure Light": "퓨어 라이트",
  "Real-time Telemetry Capsule": "실시간 성능 텔레메트리 캡슐",
  "Reapply Now": "지금 다시 적용",
  "Rearrange composer outer metadata and new session toolbars.": "입력창 외부 메타데이터 및 새 세션 도구 모음의 배치를 재구성합니다.",
  "Recompile active configuration and push latest styles to all windows.": "현재 설정을 다시 컴파일하고 연결된 모든 창에 최신 스타일을 즉시 반영합니다.",
  "Release Channel Track": "릴리스 업데이트 트랙 (Track)",
  "Reload failed": "새로고침 실패",
  "Reload Window": "창 새로고침",
  "Reload Window Now": "지금 창 새로고침",
  "Remove small arrows from toolbar buttons for a cleaner aesthetic.": "도구 모음 버튼에서 작은 화살표를 제거하여 더 깔끔한 시각적 효과를 제공합니다.",
  "Request error": "요청 오류가 발생했습니다",
  "Save failed": "저장 실패",
  "Searching window...": "호스트 창 검색 중...",
  "Select native application update track & internal API capabilities.": "클라이언트 업데이트 트랙 및 내부 API 기능 수준을 선택합니다.",
  "Session Live Metrics Capsule": "세션 실시간 지표 캡슐",
  "SQLite conversation database polling interval.": "기저 SQLite 대화 데이터베이스의 폴링 간격.",
  "Stable (Default)": "Stable (기본값)",
  "Standalone Desktop (Default)": "독립 데스크톱 (기본값)",
  "Style Hot Reload": "스타일 핫 리로드",
  "Styles recompiled and re-applied": "스타일이 다시 컴파일되고 적용되었습니다",
  "Subtle outer glow border on home, glowing vintage dark red on focus.": "홈 화면에서는 은은한 외부 발광 테두리, 포커스 시 우아한 딥레드 발광을 표시합니다.",
  "Switch display language for Antigravity host interface.": "Antigravity 호스트 인터페이스 및 대시보드의 표시 언어를 전환합니다.",
  "Switch presentation architecture between standalone app and IDE-embedded frame.": "독립 데스크톱 앱과 IDE 임베디드 프레임 간의 표시 아키텍처를 전환합니다.",
  "Telemetry Sampling Rate": "텔레메트리 샘플링 간격",
  "Typography System": "타이포그래피 시스템",
  "UI Language": "UI 언어",
  "Unlock native Labs experimental features panel and internal developer settings.": "공식 Labs 실험 기능 패널 및 내부 개발자 디버깅 설정을 잠금 해제합니다.",
  "Used for codeblocks, terminal output, and monospace alignment.": "코드 블록, 터미널 출력 및 고정폭 정렬에 사용됩니다.",
  "Used for Latin characters, numbers, and primary UI elements.": "라틴 문자, 숫자 및 기본 UI 요소에 사용됩니다.",
  "Vintage Deep": "빈티지 딥 (Vintage Deep)",
  "Vintage Wax Seal Composer": "빈티지 왁스 씰 입력창",
  "Web Console ↗": "Web 콘솔 ↗",
  "Window reload failed": "창 새로고침 실패",
  "window(s)": "개 창",
};

/**
 * 兼容旧版引用
 */
export const PANEL_TRANSLATIONS: PanelTranslations = PANEL_TRANSLATIONS_ZH;

/**
 * 根据语言代码获取对应的 Panel 字典
 */
export function getPanelDictionary(lang: AuraConfig['language'] | WidgetLocale): PanelTranslations | null {
  const widgetLang = resolveWidgetLocale(lang);
  if (widgetLang === 'zh-CN') return PANEL_TRANSLATIONS_ZH;
  if (widgetLang === 'ja-JP') return PANEL_TRANSLATIONS_JA;
  if (widgetLang === 'ko-KR') return PANEL_TRANSLATIONS_KO;
  return null;
}

/**
 * 翻译单个动态字符串
 */
export function t(key: string, lang?: AuraConfig['language'] | WidgetLocale): string {
  const targetLang = lang || currentLang;
  const dict = getPanelDictionary(targetLang);
  if (!dict) return key;

  const trimmed = key.trim();
  const found = (dict as Record<string, string>)[trimmed];
  if (!found) return key;
  return key.replace(trimmed, found);
}

/**
 * 获取当前 Panel 生效语言
 */
export function getPanelLanguage(): AuraConfig['language'] {
  return currentLang;
}

let reverseLookupMap: Map<string, string> | null = null;

function getReverseLookupMap(): Map<string, string> {
  if (reverseLookupMap) return reverseLookupMap;
  reverseLookupMap = new Map();
  for (const dict of [PANEL_TRANSLATIONS_ZH, PANEL_TRANSLATIONS_JA, PANEL_TRANSLATIONS_KO]) {
    for (const [enKey, translation] of Object.entries(dict)) {
      if (translation && typeof translation === 'string') {
        const transTrim = translation.trim();
        if (transTrim && !reverseLookupMap.has(transTrim)) {
          reverseLookupMap.set(transTrim, enKey);
        }
      }
    }
  }
  return reverseLookupMap;
}

/**
 * 对 Panel DOM 节点树执行双向可逆翻译
 */
export function applyPanelTranslations(language?: AuraConfig['language'] | WidgetLocale): void {
  if (language) {
    currentLang = normalizeLanguage(language, 'default');
    if (currentLang !== 'default') {
      hasAppliedNonDefaultLang = true;
    }
    try {
      window.localStorage?.setItem('aura.panel.language', currentLang);
    } catch {}
  }

  if (currentLang === 'default' && !hasAppliedNonDefaultLang) {
    return;
  }

  if (
    typeof document === 'undefined' ||
    typeof document.querySelector !== 'function' ||
    typeof document.createTreeWalker !== 'function'
  ) {
    return;
  }

  const dict = getPanelDictionary(currentLang);
  if (dict) {
    hasAppliedNonDefaultLang = true;
  }
  const root = document.querySelector('.settings-container');
  if (!root) return;

  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as Element;
          const tag = el.tagName?.toUpperCase();
          if (
            tag === 'SCRIPT' ||
            tag === 'STYLE' ||
            tag === 'SVG' ||
            el.hasAttribute?.('data-ag-no-i18n') ||
            el.id === 'select-language' ||
            el.id === 'select-font-sans-primary' ||
            el.id === 'select-font-sans-fallback' ||
            el.id === 'select-font-mono' ||
            el.id === 'input-custom-sans-primary' ||
            el.id === 'input-custom-sans-fallback' ||
            el.id === 'input-custom-mono'
          ) {
            return NodeFilter.FILTER_REJECT;
          }
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    }
  );

  const reverseMap = getReverseLookupMap();

  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text;
      const curVal = textNode.nodeValue || '';
      const trimmed = curVal.trim();
      if (!trimmed) continue;

      let orig = origTextMap.get(textNode);
      if (orig === undefined) {
        const rev = reverseMap.get(trimmed);
        orig = rev ? curVal.replace(trimmed, rev) : curVal;
        origTextMap.set(textNode, orig);
      }

      if (dict) {
        const origTrimmed = orig.trim();
        const translation = (dict as Record<string, string>)[origTrimmed];
        if (translation) {
          const nextVal = orig.replace(origTrimmed, translation);
          if (textNode.nodeValue !== nextVal) {
            textNode.nodeValue = nextVal;
          }
        }
      } else {
        if (textNode.nodeValue !== orig) {
          textNode.nodeValue = orig;
        }
      }
    } else if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      for (const attr of ['title', 'placeholder']) {
        const val = el.getAttribute(attr);
        if (!val) continue;

        let origAttrs = origAttrMap.get(el);
        if (!origAttrs) {
          origAttrs = {};
          origAttrMap.set(el, origAttrs);
        }
        if (origAttrs[attr] === undefined) {
          const trimmedVal = val.trim();
          const rev = reverseMap.get(trimmedVal);
          origAttrs[attr] = rev ? val.replace(trimmedVal, rev) : val;
        }

        const origVal = origAttrs[attr];
        if (dict) {
          const translation = (dict as Record<string, string>)[origVal.trim()];
          if (translation) {
            el.setAttribute(attr, translation);
          }
        } else {
          el.setAttribute(attr, origVal);
        }
      }
    }
  }

  // 标题与语言下拉框自适应
  if (document.documentElement) {
    document.documentElement.lang = currentLang === 'default' ? 'en' : currentLang;
  }
}
