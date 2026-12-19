import { useQuery } from '@tanstack/react-query';
import { useAppContext } from '../context/AppContext';
import { fetchSystemHealth } from '../services/apiClient';
import { listSavedLocations, listWeatherRecords } from '../services/crudApi';
import {
  getAnalyticsTrends,
  getAnomalySummary,
  getMlMetrics,
  getMlModels,
  getMlStatus,
  predictMl24h,
} from '../services/mlApi';
import {
  getAirQuality,
  getCurrentWeather,
  getFiveDayForecast,
  getHistoricalWeather,
  getMapPreview,
  getSecondaryWeather,
} from '../services/weatherApi';
import type { AnalyticsVariable, MlTargetVariable } from '../types/ml';
import type { SelectedLocation } from '../types/weather';

function coordKey(loc: SelectedLocation): string {
  return `${loc.latitude.toFixed(4)},${loc.longitude.toFixed(4)}`;
}

export function useSystemHealthQuery() {
  return useQuery({
    queryKey: ['systemHealth'],
    queryFn: fetchSystemHealth,
    refetchInterval: 60_000,
    retry: 1,
  });
}

export function useCurrentWeatherQuery(location: SelectedLocation, refresh = false) {
  const { autoRefreshIntervalMs } = useAppContext();
  return useQuery({
    queryKey: ['weather', 'current', coordKey(location), location.name, refresh],
    queryFn: () =>
      getCurrentWeather({
        latitude: location.latitude,
        longitude: location.longitude,
        timezone: location.timezone,
        locationName: location.name,
        refresh,
      }),
    refetchInterval: autoRefreshIntervalMs,
    staleTime: 60_000,
  });
}

export function useSecondaryWeatherQuery(location: SelectedLocation, refresh = false) {
  const { autoRefreshIntervalMs } = useAppContext();
  return useQuery({
    queryKey: ['weather', 'secondary', coordKey(location), location.name, refresh],
    queryFn: () =>
      getSecondaryWeather({
        latitude: location.latitude,
        longitude: location.longitude,
        timezone: location.timezone,
        locationName: location.name,
        refresh,
      }),
    refetchInterval: autoRefreshIntervalMs,
    staleTime: 60_000,
    retry: 1,
  });
}

export function useFiveDayForecastQuery(location: SelectedLocation, refresh = false) {
  const { autoRefreshIntervalMs } = useAppContext();
  return useQuery({
    queryKey: ['weather', 'forecast', coordKey(location), location.name, refresh],
    queryFn: () =>
      getFiveDayForecast({
        latitude: location.latitude,
        longitude: location.longitude,
        timezone: location.timezone,
        locationName: location.name,
        refresh,
      }),
    refetchInterval: autoRefreshIntervalMs,
    staleTime: 120_000,
  });
}

export function useAirQualityQuery(location: SelectedLocation, refresh = false) {
  const { autoRefreshIntervalMs } = useAppContext();
  return useQuery({
    queryKey: ['airQuality', coordKey(location), location.name, refresh],
    queryFn: () =>
      getAirQuality({
        latitude: location.latitude,
        longitude: location.longitude,
        timezone: location.timezone,
        locationName: location.name,
        refresh,
      }),
    refetchInterval: autoRefreshIntervalMs,
    staleTime: 120_000,
  });
}

export function useHistoricalWeatherQuery(
  location: SelectedLocation,
  startDate: string,
  endDate: string,
  enabled = true
) {
  return useQuery({
    queryKey: ['weather', 'historical', coordKey(location), startDate, endDate],
    queryFn: () =>
      getHistoricalWeather({
        latitude: location.latitude,
        longitude: location.longitude,
        timezone: location.timezone,
        locationName: location.name,
        start_date: startDate,
        end_date: endDate,
      }),
    enabled: Boolean(enabled && startDate && endDate),
    staleTime: 300_000,
  });
}

export function useMapPreviewQuery(location: SelectedLocation) {
  return useQuery({
    queryKey: ['mapPreview', coordKey(location), location.name],
    queryFn: () =>
      getMapPreview({
        latitude: location.latitude,
        longitude: location.longitude,
        location: location.name,
        zoom: 11,
      }),
    staleTime: 600_000,
  });
}

export function useMlStatusQuery() {
  return useQuery({
    queryKey: ['ml', 'status'],
    queryFn: getMlStatus,
    staleTime: 120_000,
  });
}

export function useMlModelsQuery() {
  return useQuery({
    queryKey: ['ml', 'models'],
    queryFn: getMlModels,
    staleTime: 300_000,
  });
}

export function useMlMetricsQuery(target?: MlTargetVariable) {
  return useQuery({
    queryKey: ['ml', 'metrics', target ?? 'all'],
    queryFn: () => getMlMetrics(target),
    staleTime: 300_000,
  });
}

export function useMlForecastQuery(params: {
  location: SelectedLocation;
  target: MlTargetVariable;
  useLiveSdkOrigin?: boolean;
  enabled?: boolean;
}) {
  const { location, target, useLiveSdkOrigin = false, enabled = true } = params;
  return useQuery({
    queryKey: ['ml', 'forecast', coordKey(location), location.name, target, useLiveSdkOrigin],
    queryFn: () =>
      predictMl24h({
        location: location.name,
        latitude: location.latitude,
        longitude: location.longitude,
        target_variable: target,
        horizon: '24h',
        use_live_sdk_origin: useLiveSdkOrigin,
      }),
    enabled,
    retry: false,
    staleTime: 120_000,
  });
}

export function useAnomalySummaryQuery() {
  return useQuery({
    queryKey: ['ml', 'anomalies', 'summary'],
    queryFn: getAnomalySummary,
    staleTime: 300_000,
  });
}

export function useAnalyticsTrendsQuery(params: {
  variable: AnalyticsVariable;
  city?: string;
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: ['ml', 'analytics', params.variable, params.city ?? 'global'],
    queryFn: () =>
      getAnalyticsTrends({
        variable: params.variable,
        city: params.city || undefined,
      }),
    enabled: params.enabled ?? true,
    retry: false,
    staleTime: 300_000,
  });
}

export function useSavedLocationsQuery(params?: {
  search?: string;
  isFavorite?: boolean;
  limit?: number;
}) {
  return useQuery({
    queryKey: ['savedLocations', params?.search ?? '', params?.isFavorite ?? 'all', params?.limit ?? 50],
    queryFn: () =>
      listSavedLocations({
        limit: params?.limit ?? 50,
        isSaved: true,
        search: params?.search || undefined,
        isFavorite: params?.isFavorite,
      }),
    staleTime: 30_000,
  });
}

export function useRecentWeatherRecordsQuery(locationId?: string) {
  return useQuery({
    queryKey: ['weatherRecords', locationId ?? 'all'],
    queryFn: () => listWeatherRecords({ locationId, limit: 15 }),
    staleTime: 60_000,
  });
}
