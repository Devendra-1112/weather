import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma as defaultPrisma } from '../config/prisma.js';
import {
  type FreshnessMetadata,
  getCachedOrFetch,
  upsertCanonicalLocation,
} from '../utils/cacheManager.js';
import { defaultHttpTransport, type HttpTransport } from '../utils/httpClient.js';

interface WeatherApiRawPayload {
  location?: {
    name?: string;
    region?: string;
    country?: string;
    lat?: number;
    lon?: number;
    tz_id?: string;
    localtime?: string;
  };
  current?: {
    last_updated?: string;
    temp_c?: number;
    feelslike_c?: number;
    humidity?: number;
    precip_mm?: number;
    wind_kph?: number;
    gust_kph?: number;
    wind_degree?: number;
    wind_dir?: string;
    pressure_mb?: number;
    cloud?: number;
    vis_km?: number;
    uv?: number;
    is_day?: number;
    condition?: {
      text?: string;
      icon?: string;
      code?: number;
    };
    air_quality?: {
      co?: number;
      no2?: number;
      o3?: number;
      so2?: number;
      pm2_5?: number;
      pm10?: number;
      'us-epa-index'?: number;
      'gb-defra-index'?: number;
    };
  };
}

export interface SecondaryWeatherObservation {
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
  observation: SecondaryWeatherObservation | null;
  units: Record<string, string>;
  freshness: FreshnessMetadata | {
    cacheStatus: 'NOT_APPLICABLE';
    isCached: false;
    isStale: false;
    retrievedAt: string;
    servedAt: string;
    cacheExpiresAt: null;
    observationTime: null;
    source: string;
  };
}

export class WeatherApiService {
  constructor(
    private readonly transport: HttpTransport = defaultHttpTransport,
    private readonly db: PrismaClient = defaultPrisma,
    private readonly apiKey: string = env.WEATHERAPI_KEY,
    private readonly apiUrl: string = env.WEATHERAPI_CURRENT_URL,
    private readonly cacheTtlSeconds: number = env.WEATHER_CACHE_TTL_SECONDS
  ) {}

  isConfigured(): boolean {
    const trimmed = this.apiKey.trim();
    return Boolean(trimmed) && !trimmed.toUpperCase().startsWith('YOUR_');
  }

  async getCurrentObservation(input: {
    latitude: number;
    longitude: number;
    timezone?: string;
    locationName?: string;
    refresh?: boolean;
  }): Promise<SecondaryWeatherResponse> {
    if (!this.isConfigured()) {
      const nowIso = new Date().toISOString();
      return {
        available: false,
        status: 'unavailable_missing_key',
        message: 'WEATHERAPI_KEY is not configured on the backend; secondary WeatherAPI observation is disabled.',
        provider: 'weatherapi.com',
        location: null,
        observation: null,
        units: { temperature: '°C', windSpeed: 'km/h', pressure: 'mb', visibility: 'km' },
        freshness: {
          cacheStatus: 'NOT_APPLICABLE',
          isCached: false,
          isStale: false,
          retrievedAt: nowIso,
          servedAt: nowIso,
          cacheExpiresAt: null,
          observationTime: null,
          source: 'weatherapi-com',
        },
      };
    }

    const canonical = await upsertCanonicalLocation(
      {
        name: input.locationName ?? 'Coordinates Lookup',
        latitude: input.latitude,
        longitude: input.longitude,
        timezone: input.timezone && input.timezone !== 'auto' ? input.timezone : 'UTC',
        source: 'OPEN_METEO',
      },
      this.db
    );

    const cacheKey = `weatherapi:current:${input.latitude.toFixed(4)},${input.longitude.toFixed(4)}`;

    try {
      const cached = await getCachedOrFetch<{
        location: SecondaryWeatherResponse['location'];
        observation: SecondaryWeatherObservation;
      }>({
        cacheKey,
        endpointType: 'WEATHERAPI_CURRENT',
        source: 'weatherapi-com',
        ttlSeconds: this.cacheTtlSeconds,
        forceRefresh: input.refresh,
        locationId: canonical.id,
        db: this.db,
        extractObservationTime: (d) => d.observation.lastUpdated,
        fetcher: async () => {
          const raw = await this.transport.getJson<WeatherApiRawPayload>(this.apiUrl, {
            params: {
              key: this.apiKey.trim(),
              q: `${input.latitude},${input.longitude}`,
              aqi: 'yes',
            },
          });

          const cur = raw.current ?? {};
          const loc = raw.location ?? {};
          const aqi = cur.air_quality ?? {};

          return {
            location: {
              id: canonical.id,
              name: input.locationName ?? loc.name ?? canonical.name,
              latitude: input.latitude,
              longitude: input.longitude,
              timezone: loc.tz_id ?? canonical.timezone,
            },
            observation: {
              providerLocationName: loc.name ?? canonical.name,
              region: loc.region ?? null,
              country: loc.country ?? null,
              lastUpdated: cur.last_updated ?? null,
              temperatureC: cur.temp_c ?? null,
              feelsLikeC: cur.feelslike_c ?? null,
              humidityPct: cur.humidity ?? null,
              windSpeedKph: cur.wind_kph ?? null,
              windGustKph: cur.gust_kph ?? null,
              windDirectionDeg: cur.wind_degree ?? null,
              windDirCompass: cur.wind_dir ?? null,
              pressureMb: cur.pressure_mb ?? null,
              precipitationMm: cur.precip_mm ?? null,
              cloudCoverPct: cur.cloud ?? null,
              visibilityKm: cur.vis_km ?? null,
              uvIndex: cur.uv ?? null,
              conditionText: cur.condition?.text ?? null,
              usEpaIndex: aqi['us-epa-index'] ?? null,
              gbDefraIndex: aqi['gb-defra-index'] ?? null,
              pm25: aqi.pm2_5 ?? null,
              pm10: aqi.pm10 ?? null,
            },
          };
        },
      });

      return {
        available: true,
        status: 'ok',
        message: null,
        provider: 'weatherapi.com',
        location: cached.data.location,
        observation: cached.data.observation,
        units: {
          temperature: '°C',
          windSpeed: 'km/h',
          pressure: 'mb',
          visibility: 'km',
          precipitation: 'mm',
          pollutants: 'µg/m³',
        },
        freshness: cached.freshness,
      };
    } catch (err) {
      const nowIso = new Date().toISOString();
      const rawMsg = err instanceof Error ? err.message : 'WeatherAPI lookup failed';
      const safeMsg = this.apiKey.trim()
        ? rawMsg.split(this.apiKey.trim()).join('[REDACTED]')
        : rawMsg;

      return {
        available: false,
        status: 'upstream_error',
        message: safeMsg,
        provider: 'weatherapi.com',
        location: {
          id: canonical.id,
          name: canonical.name,
          latitude: canonical.latitude,
          longitude: canonical.longitude,
          timezone: canonical.timezone,
        },
        observation: null,
        units: { temperature: '°C', windSpeed: 'km/h', pressure: 'mb', visibility: 'km' },
        freshness: {
          cacheStatus: 'NOT_APPLICABLE',
          isCached: false,
          isStale: false,
          retrievedAt: nowIso,
          servedAt: nowIso,
          cacheExpiresAt: null,
          observationTime: null,
          source: 'weatherapi-com',
        },
      };
    }
  }
}

export const weatherApiService = new WeatherApiService();
