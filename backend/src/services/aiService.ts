import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import { defaultHttpTransport, type HttpTransport } from '../utils/httpClient.js';

interface MlAiChatResponse {
  answer: string;
  intent: string;
  provider: {
    configured_provider: string;
    configured_model: string;
    active_mode: string;
    fallback_triggered: boolean;
    fallback_reason?: string | null;
  };
  classifications: {
    contains_external_weather_forecast: boolean;
    contains_external_live_observation: boolean;
    contains_historical_reanalysis: boolean;
    contains_ml_statistical_prediction: boolean;
    contains_ai_explanation: boolean;
  };
  tools_called: Array<Record<string, unknown>>;
  sources: Array<Record<string, unknown>>;
  freshness_summary: string;
  resolved_location?: Record<string, unknown> | null;
}

export class AiService {
  constructor(
    private readonly db: PrismaClient = defaultPrisma,
    private readonly transport: HttpTransport = defaultHttpTransport,
    private readonly mlServiceUrl: string = env.ML_SERVICE_URL,
    private readonly internalToken: string = env.INTERNAL_SERVICE_TOKEN
  ) {}

  async chat(input: {
    message: string;
    conversationId?: string;
    locationId?: string;
    selectedLocation?: {
      id?: string;
      name?: string;
      latitude?: number;
      longitude?: number;
      timezone?: string;
    };
  }) {
    let selectedLocation = input.selectedLocation ?? null;
    let resolvedLocationId: string | null = input.locationId ?? null;

    if (input.locationId) {
      const loc = await this.db.location.findUnique({ where: { id: input.locationId } });
      if (!loc) {
        throw new AppError(`Location ${input.locationId} not found`, 404, 'LOCATION_NOT_FOUND');
      }
      selectedLocation = {
        id: loc.id,
        name: loc.name,
        latitude: loc.latitude,
        longitude: loc.longitude,
        timezone: loc.timezone,
      };
    }

    let conversationId = input.conversationId;
    let priorHistory: Array<{ role: 'user' | 'assistant'; content: string }> = [];

    if (conversationId) {
      const existingConv = await this.db.aiConversation.findUnique({
        where: { id: conversationId },
        include: {
          messages: {
            orderBy: { createdAt: 'asc' },
            take: 10,
            select: { role: true, content: true },
          },
        },
      });
      if (!existingConv) {
        throw new AppError(
          `AI conversation ${conversationId} not found`,
          404,
          'AI_CONVERSATION_NOT_FOUND'
        );
      }
      priorHistory = existingConv.messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          role: m.role as 'user' | 'assistant',
          content: m.content,
        }));
    } else {
      const title =
        input.message.length > 60 ? `${input.message.slice(0, 57)}...` : input.message;
      const createdConv = await this.db.aiConversation.create({
        data: { title },
      });
      conversationId = createdConv.id;
    }

    await this.db.aiMessage.create({
      data: {
        conversationId,
        locationId: resolvedLocationId,
        role: 'user',
        content: input.message,
      },
    });

    const startMs = Date.now();
    const mlResponse = await this.transport.postJson<MlAiChatResponse>(
      `${this.mlServiceUrl.replace(/\/$/, '')}/internal/ai/chat`,
      {
        message: input.message,
        conversation_history: priorHistory,
        ...(selectedLocation ? { selected_location: selectedLocation } : {}),
      },
      {
        timeoutMs: 65_000,
        maxRetries: 0,
        headers: this.internalToken ? { 'X-Internal-Token': this.internalToken } : undefined,
      }
    );
    const latencyMs = Date.now() - startMs;

    const assistantMsg = await this.db.aiMessage.create({
      data: {
        conversationId,
        locationId: resolvedLocationId,
        role: 'assistant',
        content: mlResponse.answer,
        intent: mlResponse.intent,
        toolsCalledJson: JSON.stringify(mlResponse.tools_called ?? []),
        sourcesJson: JSON.stringify(mlResponse.sources ?? []),
        freshnessSummary: mlResponse.freshness_summary,
        providerUsed: `${mlResponse.provider.configured_provider}:${mlResponse.provider.active_mode}`,
        latencyMs,
      },
    });

    await this.db.aiConversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    return {
      conversationId,
      messageId: assistantMsg.id,
      latencyMs,
      answer: mlResponse.answer,
      intent: mlResponse.intent,
      provider: mlResponse.provider,
      classifications: mlResponse.classifications,
      toolsCalled: mlResponse.tools_called,
      sources: mlResponse.sources,
      freshnessSummary: mlResponse.freshness_summary,
      resolvedLocation: mlResponse.resolved_location ?? null,
    };
  }

  async listConversations(params: { page: number; limit: number }) {
    const [total, items] = await Promise.all([
      this.db.aiConversation.count(),
      this.db.aiConversation.findMany({
        orderBy: { updatedAt: 'desc' },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: {
          _count: { select: { messages: true } },
          messages: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { role: true, content: true, intent: true, createdAt: true },
          },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  }

  async getConversationById(id: string) {
    const conv = await this.db.aiConversation.findUnique({
      where: { id },
      include: {
        messages: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });
    if (!conv) {
      throw new AppError(`AI conversation ${id} not found`, 404, 'AI_CONVERSATION_NOT_FOUND');
    }

    return {
      ...conv,
      messages: conv.messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        intent: m.intent,
        toolsCalled: m.toolsCalledJson ? (JSON.parse(m.toolsCalledJson) as unknown[]) : [],
        sources: m.sourcesJson ? (JSON.parse(m.sourcesJson) as unknown[]) : [],
        freshnessSummary: m.freshnessSummary,
        providerUsed: m.providerUsed,
        latencyMs: m.latencyMs,
        createdAt: m.createdAt,
      })),
    };
  }

  async updateConversationTitle(id: string, title: string) {
    const existing = await this.db.aiConversation.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new AppError(`AI conversation ${id} not found`, 404, 'AI_CONVERSATION_NOT_FOUND');
    }
    return this.db.aiConversation.update({
      where: { id },
      data: { title },
    });
  }

  async deleteConversation(id: string) {
    const existing = await this.db.aiConversation.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new AppError(`AI conversation ${id} not found`, 404, 'AI_CONVERSATION_NOT_FOUND');
    }
    await this.db.aiConversation.delete({ where: { id } });
    return { deletedId: id };
  }
}

export const aiService = new AiService();
