import { resolveWidgetLocale } from '../shared/config-schema';
import type { AuraConfig, ContextBreakdownData, ContextCategoryKey, WidgetLocale } from '../types';

export const CONTEXT_CATEGORY_COLORS: Record<ContextCategoryKey, string> = {
  mcp_tools: '#3B82F6',
  system_tools: '#E06C3A',
  system_prompt: '#10B981',
  memory_files: '#EAB308',
  skills: '#8B5CF6',
  custom_agents: '#EC4899',
  plugins: '#06B6D4',
  chat_messages: '#D97757',
  other: '#78716C'
};

export const CONTEXT_CATEGORY_ORDER: ContextCategoryKey[] = [
  'mcp_tools',
  'system_tools',
  'system_prompt',
  'memory_files',
  'skills',
  'custom_agents',
  'plugins',
  'chat_messages',
  'other'
];

const CONTEXT_CATEGORY_LABELS: Record<WidgetLocale, Record<ContextCategoryKey, string>> = {
  default: {
    mcp_tools: 'MCP tools',
    system_tools: 'System tools',
    system_prompt: 'System prompt',
    memory_files: 'Memory & rules',
    skills: 'Skills',
    custom_agents: 'Custom agents',
    plugins: 'Plugins',
    chat_messages: 'Chat messages',
    other: 'Other'
  },
  'zh-CN': {
    mcp_tools: 'MCP 工具',
    system_tools: '系统工具',
    system_prompt: '系统提示词',
    memory_files: '规则与记忆',
    skills: '技能列表',
    custom_agents: '子代理定义',
    plugins: '插件目录',
    chat_messages: '对话消息',
    other: '其他'
  },
  'ja-JP': {
    mcp_tools: 'MCP ツール',
    system_tools: 'システムツール',
    system_prompt: 'システムプロンプト',
    memory_files: 'ルール・メモリ',
    skills: 'スキル',
    custom_agents: 'サブエージェント',
    plugins: 'プラグイン',
    chat_messages: '会話メッセージ',
    other: 'その他'
  },
  'ko-KR': {
    mcp_tools: 'MCP 도구',
    system_tools: '시스템 도구',
    system_prompt: '시스템 프롬프트',
    memory_files: '규칙 및 메모리',
    skills: '스킬',
    custom_agents: '서브에이전트',
    plugins: '플러그인',
    chat_messages: '대화 메시지',
    other: '기타'
  }
};

export function getContextCategoryLabels(
  language: AuraConfig['language'] | WidgetLocale
): Record<ContextCategoryKey, string> {
  return CONTEXT_CATEGORY_LABELS[resolveWidgetLocale(language)];
}

/** 将本地估算明细的占用与余量对齐到 API 实测总上下文（`ctxTok`） */
export function applyLiveContextTotals(
  breakdown: ContextBreakdownData,
  ctxTok?: number,
  ctxPct?: number
): ContextBreakdownData {
  if (typeof ctxTok !== 'number' || !Number.isFinite(ctxTok) || ctxTok <= 0) {
    return breakdown;
  }
  const limitTokens = breakdown.limitTokens;
  const freeTokens = Math.max(0, limitTokens - ctxTok);
  const usedPct =
    typeof ctxPct === 'number' && Number.isFinite(ctxPct)
      ? Math.max(0, Math.round(ctxPct))
      : limitTokens > 0
        ? Math.round((ctxTok / limitTokens) * 100)
        : 0;
  return {
    ...breakdown,
    usedTokens: ctxTok,
    freeTokens,
    usedPct
  };
}
