export type CacheStatus = 'MISS' | 'HIT' | 'REFRESHED' | 'STALE_FALLBACK';

export interface FreshnessMetadata {
  cacheStatus: CacheStatus;
  isCached: boolean;
  isStale: boolean;
  retrievedAt: string;
  servedAt: string;
  cacheExpiresAt: string;
  observationTime: string | null;
  source: string;
  staleReason?: string;
}

export interface SelectedLocation {
  id?: string;
  name: string;
  country?: string | null;
  countryCode?: string | null;
  admin1?: string | null;
  latitude: number;
  longitude: number;
  timezone: string;
  elevation?: number | null;
}

export interface GeocodedLocationCandidate {
  externalId: string;
  name: string;
  displayName: string;
  country: string | null;
  countryCode: string | null;
  admin1: string | null;
  admin2: string | null;
  latitude: number;
  longitude: number;
  timezone: string;
  elevation: number | null;
  population: number | null;
  postcodes: string[];
  source: 'open-meteo-geocoding' | 'coordinates-input' | 'google-maps-places';
}

export interface LocationSearchResponse {
  query: string;
  count: number;
  ambiguous: boolean;
  requiresDisambiguation: boolean;
  disambiguationMessage: string | null;
  results: GeocodedLocationCandidate[];
  landmarkFallback: {
    attempted: boolean;
    googleMapsConfigured: boolean;
    note: string | null;
  };
  freshness: FreshnessMetadata;
}

export interface MapPreviewResponse {
  provider: 'google-maps' | 'openstreetmap-fallback';
  googleMapsConfigured: boolean;
  fallbackReason: string | null;
  location: {
    label: string;
    formattedAddress: string | null;
    placeId: string | null;
    latitude: number;
    longitude: number;
    zoom: number;
  };
  staticMapProxyPath: string | null;
  leaflet: {
    tileUrlTemplate: string;
    attribution: string;
    center: { latitude: number; longitude: number };
    zoom: number;
  };
  externalLinks: {
    openStreetMapUrl: string;
    googleMapsWebUrl: string;
  };
  retrievedAt: string;
  isCached: boolean;
}

export interface CurrentWeatherResponse {
  location: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    timezone: string;
    elevation: number | null;
  };
  current: {
    observedAt: string | null;
    temperatureC: number | null;
    apparentTemperatureC: number | null;
    relativeHumidityPct: number | null;
    precipitationMm: number | null;
    windSpeedKph: number | null;
    windDirectionDeg: number | null;
    uvIndex: number | null;
    uvIndexMaxToday: number | null;
    sunrise: string | null;
    sunset: string | null;
    weatherCode: number | null;
    weatherDescription: string;
    weatherCategory: string;
  };
  hourlyNext24h: Array<{
    time: string;
    temperatureC: number | null;
    apparentTemperatureC: number | null;
    relativeHumidityPct: number | null;
    precipitationMm: number | null;
    windSpeedKph: number | null;
    windDirectionDeg: number | null;
    uvIndex: number | null;
    weatherCode: number | null;
    weatherDescription: string;
  }>;
  units: Record<string, string>;
  freshness: FreshnessMetadata;
}

export interface FiveDayForecastResponse {
  location: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    timezone: string;
    elevation: number | null;
  };
  daily: Array<{
    date: string;
    temperatureMaxC: number | null;
    temperatureMinC: number | null;
    precipitationSumMm: number | null;
    precipitationProbabilityMaxPct: number | null;
    windSpeedMaxKph: number | null;
    uvIndexMax: number | null;
    sunrise: string | null;
    sunset: string | null;
    weatherCode: number | null;
    weatherDescription: string;
    weatherCategory: string;
  }>;
  hourly: Array<{
    time: string;
    temperatureC: number | null;
    apparentTemperatureC: number | null;
    relativeHumidityPct: number | null;
    precipitationMm: number | null;
    precipitationProbabilityPct: number | null;
    windSpeedKph: number | null;
    windDirectionDeg: number | null;
    uvIndex: number | null;
    weatherCode: number | null;
  }>;
  units: Record<string, string>;
  freshness: FreshnessMetadata;
}

export interface HistoricalWeatherResponse {
  location: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    timezone: string;
    elevation: number | null;
  };
  dateRange: {
    startDate: string;
    endDate: string;
  };
  daily: Array<{
    date: string;
    temperatureMaxC: number | null;
    temperatureMinC: number | null;
    temperatureMeanC: number | null;
    precipitationSumMm: number | null;
    windSpeedMaxKph: number | null;
    relativeHumidityMeanPct: number | null;
    weatherCode: number | null;
    weatherDescription: string;
  }>;
  hourlyCount: number;
  dataQuality: {
    dataType: 'historical_reanalysis';
    isLiveObservation: false;
    availableDaysCount: number;
    missingDaysCount: number;
    partialCoverage: boolean;
    reanalysisLagNote: string | null;
  };
  units: Record<string, string>;
  freshness: FreshnessMetadata;
}

export interface AirQualityResponse {
  available: boolean;
  location: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    timezone: string;
  };
  current: {
    observedAt: string | null;
    usAqi: number | null;
    usAqiCategory: string;
    europeanAqi: number | null;
    europeanAqiCategory: string;
    pollutants: {
      pm2_5: number | null;
      pm10: number | null;
      carbon_monoxide: number | null;
      nitrogen_dioxide: number | null;
      sulphur_dioxide: number | null;
      ozone: number | null;
    };
    availablePollutants: string[];
    missingPollutants: string[];
  };
  hourlyNext24h: Array<{
    time: string;
    usAqi: number | null;
    europeanAqi: number | null;
    pm2_5: number | null;
    pm10: number | null;
    carbon_monoxide: number | null;
    nitrogen_dioxide: number | null;
    sulphur_dioxide: number | null;
    ozone: number | null;
  }>;
  units: Record<string, string>;
  freshness: FreshnessMetadata;
}

export interface SavedLocation {
  id: string;
  name: string;
  normalizedKey: string;
  country: string | null;
  countryCode: string | null;
  admin1: string | null;
  postalCode: string | null;
  latitude: number;
  longitude: number;
  timezone: string;
  elevation: number | null;
  source: string;
  isFavorite: boolean;
  isSaved: boolean;
  customLabel: string | null;
  preferredUnits: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: {
    weatherRecords: number;
    forecastSnapshots: number;
  };
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface AppPreference {
  id: string;
  temperatureUnit: 'celsius' | 'fahrenheit';
  windSpeedUnit: 'kmh' | 'mph' | 'ms';
  precipitationUnit: 'mm' | 'inch';
  autoRefreshIntervalMs: number;
  defaultLocationId: string | null;
  updatedAt: string;
}

export interface WeatherRecord {
  id: string;
  locationId: string;
  recordType: 'LIVE_SNAPSHOT' | 'HISTORICAL_QUERY' | 'MANUAL_LOG';
  observedAt: string;
  temperatureC: number;
  feelsLikeC: number | null;
  humidityPct: number | null;
  windSpeedKph: number | null;
  precipitationMm: number | null;
  uvIndex: number | null;
  conditionText: string | null;
  aqiUs: number | null;
  dataSource: string;
  notes: string | null;
  location?: { name: string; latitude: number; longitude: number; country?: string | null };
}

export interface YouTubeMediaResponse {
  available: boolean;
  status: string;
  location: string;
  message?: string;
  videos: Array<{
    videoId: string;
    title: string;
    channelTitle: string;
    publishedAt: string;
    thumbnailUrl: string;
    embedUrl: string;
    watchUrl: string;
  }>;
}

export interface SecondaryWeatherResponse {
  available: boolean;
  status: 'ok' | 'unavailable_missing_key' | 'upstream_error';
  message: string | null;
  provider: 'weatherapi.com';
  location: {
    id: string;
    name: string;
    latitude: number;
    longitude: number;
    timezone: string;
  } | null;
  observation: {
    providerLocationName: string;
    region: string | null;
    country: string | null;
    lastUpdated: string | null;
    temperatureC: number | null;
    feelsLikeC: number | null;
    humidityPct: number | null;
    windSpeedKph: number | null;
    windGustKph: number | null;
    windDirectionDeg: number | null;
    windDirCompass: string | null;
    pressureMb: number | null;
    precipitationMm: number | null;
    cloudCoverPct: number | null;
    visibilityKm: number | null;
    uvIndex: number | null;
    conditionText: string | null;
    usEpaIndex: number | null;
    gbDefraIndex: number | null;
    pm25: number | null;
    pm10: number | null;
  } | null;
  units: Record<string, string>;
  freshness: FreshnessMetadata;
}
