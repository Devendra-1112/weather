import { apiClient } from './apiClient';
import type {
  AiChatResponse,
  AiConversationDetail,
  AiConversationSummary,
} from '../types/ai';
import type { PaginatedResponse, SelectedLocation } from '../types/weather';

interface Envelope<T> {
  success: boolean;
  data: T;
}

export async function sendAiChat(payload: {
  message: string;
  conversationId?: string;
  locationId?: string;
  selectedLocation?: SelectedLocation;
}): Promise<AiChatResponse> {
  const response = await apiClient.post<Envelope<AiChatResponse>>(
    '/ai/chat',
    {
      message: payload.message,
      conversationId: payload.conversationId,
      locationId: payload.locationId,
      selectedLocation: payload.selectedLocation
        ? {
            id: payload.selectedLocation.id,
            name: payload.selectedLocation.name,
            latitude: payload.selectedLocation.latitude,
            longitude: payload.selectedLocation.longitude,
            timezone: payload.selectedLocation.timezone,
          }
        : undefined,
    },
    { timeout: 75_000 }
  );
  return response.data.data;
}

export async function listAiConversations(params?: {
  page?: number;
  limit?: number;
}): Promise<PaginatedResponse<AiConversationSummary>> {
  const response = await apiClient.get<Envelope<PaginatedResponse<AiConversationSummary>>>(
    '/ai/conversations',
    { params }
  );
  return response.data.data;
}

export async function getAiConversation(id: string): Promise<AiConversationDetail> {
  const response = await apiClient.get<Envelope<AiConversationDetail>>(`/ai/conversations/${id}`);
  return response.data.data;
}

export async function renameAiConversation(id: string, title: string): Promise<AiConversationSummary> {
  const response = await apiClient.patch<Envelope<AiConversationSummary>>(`/ai/conversations/${id}`, {
    title,
  });
  return response.data.data;
}

export async function deleteAiConversation(id: string): Promise<{ deletedId: string }> {
  const response = await apiClient.delete<Envelope<{ deletedId: string }>>(`/ai/conversations/${id}`);
  return response.data.data;
}
