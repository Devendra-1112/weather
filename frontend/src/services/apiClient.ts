import axios from 'axios';
import { frontendEnv } from '../config/env';

export const apiClient = axios.create({
  baseURL: frontendEnv.apiBaseUrl,
  timeout: 30_000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export interface SystemHealthResponse {
  success: boolean;
  services: {
    backend: {
      status: string;
      database: string;
      integrations?: {
        openMeteo?: string;
        weatherApiConfigured?: boolean;
        googleMapsConfigured?: boolean;
        youtubeConfigured?: boolean;
      };
    };
    mlService: {
      status?: string;
      python?: {
        version?: string;
        architecture?: string;
      };
      ai?: {
        configured_provider?: string;
        configured_model?: string;
        api_key_configured?: boolean;
        active_mode?: string;
      };
      ml?: {
        models_loaded?: string[];
        dataset_ready?: boolean;
      };
    };
  };
  timestamp: string;
}

export async function fetchSystemHealth(): Promise<SystemHealthResponse> {
  const response = await apiClient.get<SystemHealthResponse>('/health/system');
  return response.data;
}
