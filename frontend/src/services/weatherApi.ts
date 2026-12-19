import { apiClient } from './apiClient';
import type {
  AirQualityResponse,
  CurrentWeatherResponse,
  FiveDayForecastResponse,
  HistoricalWeatherResponse,
  LocationSearchResponse,
  MapPreviewResponse,
  SecondaryWeatherResponse,
  YouTubeMediaResponse,
} from '../types/weather';

interface Envelope<T> {
  success: boolean;
  data: T;
}

export async function searchLocations(
  q: string,
  options?: { count?: number; includeLandmarks?: boolean }
): Promise<LocationSearchResponse> {
  const response = await apiClient.get<Envelope<LocationSearchResponse>>('/locations/search', {
    params: {
      q,
      count: options?.count ?? 10,
      includeLandmarks: options?.includeLandmarks ?? true,
    },
  });
  return response.data.data;
}

export async function getMapPreview(params: {
  latitude: number;
  longitude: number;
  location?: string;
  zoom?: number;
}): Promise<MapPreviewResponse> {
  const response = await apiClient.get<Envelope<MapPreviewResponse>>('/locations/map-preview', {
    params,
  });
  return response.data.data;
}

export async function getCurrentWeather(params: {
  latitude: number;
  longitude: number;
  timezone?: string;
  locationName?: string;
  refresh?: boolean;
}): Promise<CurrentWeatherResponse> {
  const response = await apiClient.get<Envelope<CurrentWeatherResponse>>('/weather/current', {
    params,
  });
  return response.data.data;
}

export async function getFiveDayForecast(params: {
  latitude: number;
  longitude: number;
  timezone?: string;
  locationName?: string;
  refresh?: boolean;
}): Promise<FiveDayForecastResponse> {
  const response = await apiClient.get<Envelope<FiveDayForecastResponse>>('/weather/forecast', {
    params,
  });
  return response.data.data;
}

export async function getHistoricalWeather(params: {
  latitude: number;
  longitude: number;
  start_date: string;
  end_date: string;
  timezone?: string;
  locationName?: string;
  refresh?: boolean;
}): Promise<HistoricalWeatherResponse> {
  const response = await apiClient.get<Envelope<HistoricalWeatherResponse>>('/weather/historical', {
    params,
  });
  return response.data.data;
}

export async function getAirQuality(params: {
  latitude: number;
  longitude: number;
  timezone?: string;
  locationName?: string;
  refresh?: boolean;
}): Promise<AirQualityResponse> {
  const response = await apiClient.get<Envelope<AirQualityResponse>>('/weather/air-quality', {
    params,
  });
  return response.data.data;
}

export async function getLocationVideos(params: {
  location: string;
  maxResults?: number;
  refresh?: boolean;
}): Promise<YouTubeMediaResponse> {
  const response = await apiClient.get<Envelope<YouTubeMediaResponse>>('/media/youtube', {
    params,
  });
  return response.data.data;
}

export async function getSecondaryWeather(params: {
  latitude: number;
  longitude: number;
  timezone?: string;
  locationName?: string;
  refresh?: boolean;
}): Promise<SecondaryWeatherResponse> {
  const response = await apiClient.get<Envelope<SecondaryWeatherResponse>>('/weather/secondary', {
    params,
  });
  return response.data.data;
}
