import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma as defaultPrisma } from '../config/prisma.js';
import {
  type FreshnessMetadata,
  getCachedOrFetch,
  upsertCanonicalLocation,
} from '../utils/cacheManager.js';
import { defaultHttpTransport, type HttpTransport } from '../utils/httpClient.js';
import { classifyEuropeanAqi, classifyUsAqi } from '../utils/wmoCodes.js';

interface OpenMeteoAirQualityRaw {
  latitude: number;
  longitude: number;
  timezone: string;
  current?: {
    time: string;
    us_aqi?: number | null;
    european_aqi?: number | null;
    pm2_5?: number | null;
    pm10?: number | null;
    carbon_monoxide?: number | null;
    nitrogen_dioxide?: number | null;
    sulphur_dioxide?: number | null;
    ozone?: number | null;
  };
  hourly?: {
    time: string[];
    us_aqi?: Array<number | null>;
    european_aqi?: Array<number | null>;
    pm2_5?: Array<number | null>;
    pm10?: Array<number | null>;
    carbon_monoxide?: Array<number | null>;
    nitrogen_dioxide?: Array<number | null>;
    sulphur_dioxide?: Array<number | null>;
    ozone?: Array<number | null>;
  };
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

const POLLUTANT_KEYS = [
  'pm2_5',
  'pm10',
  'carbon_monoxide',
  'nitrogen_dioxide',
  'sulphur_dioxide',
  'ozone',
] as const;

export class AirQualityService {
  constructor(
    private readonly transport: HttpTransport = defaultHttpTransport,
    private readonly db: PrismaClient = defaultPrisma,
    private readonly cacheTtlSeconds: number = env.WEATHER_CACHE_TTL_SECONDS
  ) {}

  async getAirQuality(input: {
    latitude: number;
    longitude: number;
    timezone?: string;
    locationName?: string;
    refresh?: boolean;
  }): Promise<AirQualityResponse> {
    const timezone = input.timezone ?? 'auto';
    const canonical = await upsertCanonicalLocation(
      {
        name: input.locationName ?? 'Coordinates Lookup',
        latitude: input.latitude,
        longitude: input.longitude,
        timezone: timezone === 'auto' ? 'UTC' : timezone,
        source: 'OPEN_METEO',
      },
      this.db
    );

    const cacheKey = `open-meteo:aqi:${input.latitude.toFixed(4)},${input.longitude.toFixed(4)}:${timezone}`;

    const cached = await getCachedOrFetch<Omit<AirQualityResponse, 'freshness'>>({
      cacheKey,
      endpointType: 'AIR_QUALITY',
      source: 'open-meteo-air-quality',
      ttlSeconds: this.cacheTtlSeconds,
      forceRefresh: input.refresh,
      locationId: canonical.id,
      db: this.db,
      extractObservationTime: (d) => d.current.observedAt,
      fetcher: async () => {
        const raw = await this.transport.getJson<OpenMeteoAirQualityRaw>(
          env.OPEN_METEO_AIR_QUALITY_URL,
          {
            params: {
              latitude: input.latitude,
              longitude: input.longitude,
              timezone,
              forecast_days: 1,
              current:
                'us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone',
              hourly:
                'us_aqi,european_aqi,pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone',
            },
          }
        );

        const cur = raw.current;
        const pollutants = {
          pm2_5: cur?.pm2_5 ?? null,
          pm10: cur?.pm10 ?? null,
          carbon_monoxide: cur?.carbon_monoxide ?? null,
          nitrogen_dioxide: cur?.nitrogen_dioxide ?? null,
          sulphur_dioxide: cur?.sulphur_dioxide ?? null,
          ozone: cur?.ozone ?? null,
        };

        const availablePollutants = POLLUTANT_KEYS.filter((k) => pollutants[k] !== null);
        const missingPollutants = POLLUTANT_KEYS.filter((k) => pollutants[k] === null);

        const usAqi = cur?.us_aqi ?? null;
        const europeanAqi = cur?.european_aqi ?? null;

        const hourlyTimes = raw.hourly?.time ?? [];
        const hourlyNext24h = hourlyTimes.slice(0, 24).map((t, idx) => ({
          time: t,
          usAqi: raw.hourly?.us_aqi?.[idx] ?? null,
          europeanAqi: raw.hourly?.european_aqi?.[idx] ?? null,
          pm2_5: raw.hourly?.pm2_5?.[idx] ?? null,
          pm10: raw.hourly?.pm10?.[idx] ?? null,
          carbon_monoxide: raw.hourly?.carbon_monoxide?.[idx] ?? null,
          nitrogen_dioxide: raw.hourly?.nitrogen_dioxide?.[idx] ?? null,
          sulphur_dioxide: raw.hourly?.sulphur_dioxide?.[idx] ?? null,
          ozone: raw.hourly?.ozone?.[idx] ?? null,
        }));

        return {
          available: usAqi !== null || europeanAqi !== null || availablePollutants.length > 0,
          location: {
            id: canonical.id,
            name: canonical.name,
            latitude: raw.latitude ?? canonical.latitude,
            longitude: raw.longitude ?? canonical.longitude,
            timezone: raw.timezone || canonical.timezone,
          },
          current: {
            observedAt: cur?.time ?? null,
            usAqi,
            usAqiCategory: classifyUsAqi(usAqi),
            europeanAqi,
            europeanAqiCategory: classifyEuropeanAqi(europeanAqi),
            pollutants,
            availablePollutants: [...availablePollutants],
            missingPollutants: [...missingPollutants],
          },
          hourlyNext24h,
          units: {
            pm2_5: 'µg/m³',
            pm10: 'µg/m³',
            carbon_monoxide: 'µg/m³',
            nitrogen_dioxide: 'µg/m³',
            sulphur_dioxide: 'µg/m³',
            ozone: 'µg/m³',
          },
        };
      },
    });

    return {
      ...cached.data,
      freshness: cached.freshness,
    };
  }

  /**
   * Non-throwing wrapper so weather dashboard routes remain operational
   * even if Copernicus/Open-Meteo Air Quality is temporarily unavailable.
   */
  async getAirQualitySafe(input: {
    latitude: number;
    longitude: number;
    timezone?: string;
    locationName?: string;
    refresh?: boolean;
  }): Promise<AirQualityResponse | { available: false; reason: string }> {
    try {
      return await this.getAirQuality(input);
    } catch (err) {
      return {
        available: false,
        reason: err instanceof Error ? err.message : 'Air quality service temporarily unavailable',
      };
    }
  }
}

export const airQualityService = new AirQualityService();
