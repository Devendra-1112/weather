import { apiClient } from './apiClient';
import type {
  AppPreference,
  PaginatedResponse,
  SavedLocation,
  WeatherRecord,
} from '../types/weather';

interface Envelope<T> {
  success: boolean;
  data: T;
}

export async function listSavedLocations(params?: {
  page?: number;
  limit?: number;
  search?: string;
  isFavorite?: boolean;
  isSaved?: boolean;
  sortBy?: 'name' | 'createdAt' | 'updatedAt';
  sortOrder?: 'asc' | 'desc';
}): Promise<PaginatedResponse<SavedLocation>> {
  const response = await apiClient.get<Envelope<PaginatedResponse<SavedLocation>>>('/locations', {
    params,
  });
  return response.data.data;
}

export async function createSavedLocation(payload: {
  name: string;
  latitude: number;
  longitude: number;
  country?: string | null;
  countryCode?: string | null;
  admin1?: string | null;
  timezone?: string;
  elevation?: number | null;
  isFavorite?: boolean;
  isSaved?: boolean;
  customLabel?: string | null;
  notes?: string | null;
  upsertIfExists?: boolean;
}): Promise<SavedLocation> {
  const response = await apiClient.post<Envelope<SavedLocation>>('/locations', payload);
  return response.data.data;
}

export async function updateSavedLocation(
  id: string,
  payload: {
    name?: string;
    isFavorite?: boolean;
    isSaved?: boolean;
    customLabel?: string | null;
    preferredUnits?: 'metric' | 'imperial';
    notes?: string | null;
  }
): Promise<SavedLocation> {
  const response = await apiClient.patch<Envelope<SavedLocation>>(`/locations/${id}`, payload);
  return response.data.data;
}

export async function deleteSavedLocation(id: string): Promise<{ deletedId: string }> {
  const response = await apiClient.delete<Envelope<{ deletedId: string }>>(`/locations/${id}`);
  return response.data.data;
}

export async function getPreferences(): Promise<AppPreference> {
  const response = await apiClient.get<Envelope<AppPreference>>('/preferences');
  return response.data.data;
}

export async function updatePreferences(payload: {
  temperatureUnit?: 'celsius' | 'fahrenheit';
  windSpeedUnit?: 'kmh' | 'mph' | 'ms';
  precipitationUnit?: 'mm' | 'inch';
  autoRefreshIntervalMs?: number;
  defaultLocationId?: string | null;
}): Promise<AppPreference> {
  const response = await apiClient.put<Envelope<AppPreference>>('/preferences', payload);
  return response.data.data;
}

export async function listWeatherRecords(params?: {
  page?: number;
  limit?: number;
  locationId?: string;
  recordType?: 'LIVE_SNAPSHOT' | 'HISTORICAL_QUERY' | 'MANUAL_LOG';
}): Promise<PaginatedResponse<WeatherRecord>> {
  const response = await apiClient.get<Envelope<PaginatedResponse<WeatherRecord>>>('/weather/records', {
    params,
  });
  return response.data.data;
}

export async function downloadWeatherExport(params: {
  format: 'json' | 'csv' | 'pdf';
  scope: 'all' | 'current' | 'forecast' | 'historical' | 'air_quality' | 'locations' | 'analytics';
  locationId?: string;
  start_date?: string;
  end_date?: string;
}): Promise<{ blob: Blob; filename: string; recordCount: number }> {
  const response = await apiClient.get<Blob>('/exports/weather', {
    params,
    responseType: 'blob',
  });

  const disposition = String(response.headers['content-disposition'] ?? '');
  const filenameMatch = /filename="?([^"]+)"?/i.exec(disposition);
  const filename = filenameMatch?.[1] ?? `climatecast_export.${params.format}`;
  const recordCount = Number(response.headers['x-export-record-count'] ?? 0);

  return {
    blob: response.data,
    filename,
    recordCount: Number.isFinite(recordCount) ? recordCount : 0,
  };
}
