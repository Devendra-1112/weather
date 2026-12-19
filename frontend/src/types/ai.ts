export interface AiToolCallRecord {
  tool_name: string;
  arguments: Record<string, unknown>;
  success: boolean;
  source?: string | null;
  retrieved_at?: string | null;
  observation_time?: string | null;
  cache_status?: string | null;
  is_stale?: boolean;
  error?: string | null;
}

export interface AiSourceRecord {
  source: string;
  category: string;
  retrieved_at?: string | null;
  observation_time?: string | null;
  cache_status?: string | null;
  is_stale?: boolean;
}

export interface AiProviderMetadata {
  configured_provider: string;
  configured_model: string;
  active_mode: string;
  fallback_triggered: boolean;
  fallback_reason?: string | null;
}

export interface AiClassifications {
  contains_external_weather_forecast: boolean;
  contains_external_live_observation: boolean;
  contains_historical_reanalysis: boolean;
  contains_ml_statistical_prediction: boolean;
  contains_ai_explanation: boolean;
}

export interface AiChatResponse {
  conversationId: string;
  messageId: string;
  latencyMs: number;
  answer: string;
  intent: string;
  provider: AiProviderMetadata;
  classifications: AiClassifications;
  toolsCalled: AiToolCallRecord[];
  sources: AiSourceRecord[];
  freshnessSummary: string;
  resolvedLocation: Record<string, unknown> | null;
}

export interface AiConversationSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  _count?: { messages: number };
  messages?: Array<{
    role: string;
    content: string;
    intent: string | null;
    createdAt: string;
  }>;
}

export interface AiConversationDetail {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: Array<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    intent: string | null;
    toolsCalled: AiToolCallRecord[];
    sources: AiSourceRecord[];
    freshnessSummary: string | null;
    providerUsed: string | null;
    latencyMs: number | null;
    createdAt: string;
  }>;
}
