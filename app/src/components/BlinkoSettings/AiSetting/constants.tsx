import { Icon } from '@/components/Common/Iconify/icons';
import { api } from '@/lib/trpc';
import { ModelCapabilities } from '@server/aiServer/types';
// Re-export from shared module for backward compatibility
export { DEFAULT_MODEL_TEMPLATES, inferModelCapabilities } from '@shared/lib/modelTemplates';

export function formatTestConnectErrorMessage(raw: string): string {
  const lower = String(raw || '').toLowerCase();
  if ((lower.includes('free_tier') || lower.includes('free tier')) && lower.includes('limit: 0')) {
    return '当前 Google API Key 为免费层，此模型（如 gemini-4-neon / gemini-4-carbon）仅限付费项目使用（配额上限为 0）。请在 Google AI Studio 绑定结算开通 Paid Tier，或先改用支持免费层的模型并确保代理网络地区可用。';
  }
  if (lower.includes('user location is not supported') || lower.includes('failed_precondition')) {
    return 'Google AI 拒绝当前网络地区直连，请先在「设置 → HTTP代理」开启代理。';
  }
  return raw || '连接测试失败，请检查模型 ID、API Key 或网络代理设置';
}

export async function runCheckedTestConnect(payload: {
  providerId: number;
  modelKey: string;
  capabilities: any;
}) {
  const res: any = await api.ai.testConnect.mutate(payload);
  if (!res?.success) {
    const rawErr =
      res?.capabilities?.inference?.error ||
      res?.capabilities?.embedding?.error ||
      '模型连接测试失败';
    throw new Error(formatTestConnectErrorMessage(rawErr));
  }
  return res;
}

export const CAPABILITY_ICONS = {
  inference: <Icon icon="hugeicons:chat" width="16" height="16" />,
  tools: <Icon icon="hugeicons:ai-beautify" width="16" height="16" />,
  image: <Icon icon="hugeicons:view" width="16" height="16" />,
  imageGeneration: <Icon icon="hugeicons:image-01" width="16" height="16" />,
  video: <Icon icon="hugeicons:video-01" width="16" height="16" />,
  audio: <Icon icon="mingcute:voice-line" width="16" height="16" />,
  embedding: <Icon icon="hugeicons:search-list-02" width="16" height="16" />,
  rerank: <Icon icon="hugeicons:arrow-up-down" width="16" height="16" />
};

export const CAPABILITY_LABELS = {
  inference: 'Chat',
  tools: 'Tools',
  image: 'Vision',
  imageGeneration: 'Image',
  video: 'Video',
  audio: 'Audio',
  embedding: 'Embedding',
  rerank: 'Rerank'
};

export const CAPABILITY_COLORS = {
  image: 'primary',
  tools: 'secondary',
  inference: 'success',
  imageGeneration: 'warning',
  video: 'danger',
  audio: 'success',
  embedding: 'warning',
  rerank: 'secondary'
} as const;

export const PROVIDER_TEMPLATES = [
  {
    value: 'openai',
    label: 'OpenAI',
    defaultName: 'OpenAI',
    defaultBaseURL: 'https://api.openai.com/v1',
    website: 'https://openai.com',
    docs: 'https://platform.openai.com/docs',
    icon: 'openai',
    description: 'GPT-4, GPT-3.5 and other OpenAI models'
  },
  {
    value: 'anthropic',
    label: 'Anthropic',
    defaultName: 'Anthropic',
    defaultBaseURL: 'https://api.anthropic.com',
    website: 'https://anthropic.com',
    docs: 'https://docs.anthropic.com',
    icon: 'anthropic',
    description: 'Claude 3.5 Sonnet, Claude 3 Opus and other Claude models'
  },
  {
    value: 'azure',
    label: 'Azure OpenAI',
    defaultName: 'Azure OpenAI',
    defaultBaseURL: 'https://your-resource-name.openai.azure.com',
    website: 'https://azure.microsoft.com/en-us/products/ai-services/openai-service',
    docs: 'https://docs.microsoft.com/en-us/azure/cognitive-services/openai/',
    icon: 'azure',
    description: 'OpenAI models hosted on Microsoft Azure'
  },
  {
    value: 'google',
    label: 'Google AI',
    defaultName: 'Google AI',
    defaultBaseURL: 'https://generativelanguage.googleapis.com/v1beta',
    website: 'https://ai.google.dev',
    docs: 'https://ai.google.dev/docs',
    icon: 'google',
    description: 'Gemini Pro, Gemini Flash and other Google models'
  },
  {
    value: 'ollama',
    label: 'Ollama',
    defaultName: 'Ollama',
    defaultBaseURL: 'http://localhost:11434',
    website: 'https://ollama.ai',
    docs: 'https://ollama.ai/docs',
    icon: 'ollama',
    description: 'Run large language models locally'
  },
  {
    value: 'openrouter',
    label: 'OpenRouter',
    defaultName: 'OpenRouter',
    defaultBaseURL: 'https://openrouter.ai/api/v1',
    website: 'https://openrouter.ai',
    docs: 'https://openrouter.ai/docs',
    icon: 'openrouter',
    description: 'Access to multiple AI models through one API'
  },
  {
    value: 'deepseek',
    label: 'DeepSeek',
    defaultName: 'DeepSeek',
    defaultBaseURL: 'https://api.deepseek.com',
    website: 'https://www.deepseek.com',
    docs: 'https://api-docs.deepseek.com',
    icon: 'deepseek',
    description: 'DeepSeek AI models'
  },
  {
    value: 'siliconflow',
    label: 'SiliconFlow',
    defaultName: 'SiliconFlow',
    defaultBaseURL: 'https://api.siliconflow.cn/v1',
    website: 'https://siliconflow.cn',
    docs: 'https://docs.siliconflow.cn',
    icon: 'siliconflow',
    description: 'High-performance AI inference platform'
  },
  {
    value: 'grok',
    label: 'Grok (X.AI)',
    defaultName: 'Grok',
    defaultBaseURL: 'https://api.x.ai',
    website: 'https://x.ai',
    docs: 'https://docs.x.ai',
    icon: 'grok',
    description: 'Grok AI by X.AI'
  },
  {
    value: 'voyageai',
    label: 'Voyage AI',
    defaultName: 'Voyage AI',
    defaultBaseURL: 'https://api.voyageai.com/v1',
    website: 'https://www.voyageai.com',
    docs: 'https://docs.voyageai.com',
    icon: 'voyageai',
    description: 'High-quality embedding models for retrieval and search'
  },
  {
    value: 'minimax',
    label: 'MiniMax',
    defaultName: 'MiniMax',
    defaultBaseURL: 'https://api.minimax.io/v1',
    website: 'https://www.minimaxi.com',
    docs: 'https://platform.minimaxi.com/document/introduction',
    icon: 'minimax',
    description: 'MiniMax M3, M2.7 and other MiniMax models'
  },
  {
    value: 'litellm',
    label: 'LiteLLM',
    defaultName: 'LiteLLM',
    defaultBaseURL: 'http://localhost:4000/v1',
    website: 'https://litellm.ai',
    docs: 'https://docs.litellm.ai/docs',
    icon: 'litellm',
    description: 'AI gateway proxy - access 100+ LLM providers through a single endpoint'
  }
];
