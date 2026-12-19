import { apiClient } from './apiClient';
import type {
  AnalyticsTrendsResponse,
  AnalyticsVariable,
  AnomalyDetectResponse,
  AnomalySummaryResponse,
  CityCompareAnalyticsResponse,
  MlForecastRequest,
  MlForecastResponse,
  MlMetricsResponse,
  MlModelsResponse,
  MlStatusResponse,
  MlTargetVariable,
} from '../types/ml';

export async function getMlStatus(): Promise<MlStatusResponse> {
  const response = await apiClient.get<MlStatusResponse>('/ml/status');
  return response.data;
}

export async function predictMl24h(payload: MlForecastRequest): Promise<MlForecastResponse> {
  const response = await apiClient.post<MlForecastResponse>('/ml/forecast', payload);
  return response.data;
}

export async function getMlModels(): Promise<MlModelsResponse> {
  const response = await apiClient.get<MlModelsResponse>('/ml/models');
  return response.data;
}

export async function getMlMetrics(target?: MlTargetVariable): Promise<MlMetricsResponse> {
  const response = await apiClient.get<MlMetricsResponse>('/ml/metrics', {
    params: target ? { target } : undefined,
  });
  return response.data;
}

export async function getAnomalySummary(): Promise<AnomalySummaryResponse> {
  const response = await apiClient.get<AnomalySummaryResponse>('/ml/anomalies/summary');
  return response.data;
}

export async function detectAnomalies(
  observations: Array<Record<string, unknown>>
): Promise<AnomalyDetectResponse> {
  const response = await apiClient.post<AnomalyDetectResponse>('/ml/anomalies/detect', {
    observations,
  });
  return response.data;
}

export async function getAnalyticsTrends(params: {
  variable: AnalyticsVariable;
  city?: string;
}): Promise<AnalyticsTrendsResponse> {
  const response = await apiClient.get<AnalyticsTrendsResponse>('/ml/analytics/trends', {
    params,
  });
  return response.data;
}

export async function compareAnalyticsCities(params: {
  city: string;
  compare_with: string;
}): Promise<CityCompareAnalyticsResponse> {
  const response = await apiClient.get<CityCompareAnalyticsResponse>('/ml/analytics/trends', {
    params: {
      variable: 'temperature_celsius',
      city: params.city,
      compare_with: params.compare_with,
    },
  });
  return response.data;
}
