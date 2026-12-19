import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma as defaultPrisma } from '../config/prisma.js';
import {
  type FreshnessMetadata,
  getCachedOrFetch,
  upsertCanonicalLocation,
} from '../utils/cacheManager.js';
import { defaultHttpTransport, type HttpTransport } from '../utils/httpClient.js';
import { describeWmoCode } from '../utils/wmoCodes.js';

interface OpenMeteoForecastPayload {
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone: string;
  timezone_abbreviation?: string;
  utc_offset_seconds?: number;
  current?: {
    time: string;
    temperature_2m?: number | null;
    apparent_temperature?: number | null;
    relative_humidity_2m?: number | null;
    precipitation?: number | null;
    wind_speed_10m?: number | null;
    wind_direction_10m?: number | null;
    weather_code?: number | null;
  };
  hourly?: {
    time: string[];
    temperature_2m?: Array<number | null>;
    apparent_temperature?: Array<number | null>;
    relative_humidity_2m?: Array<number | null>;
    precipitation?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
    wind_direction_10m?: Array<number | null>;
    weather_code?: Array<number | null>;
    uv_index?: Array<number | null>;
  };
  daily?: {
    time: string[];
    weather_code?: Array<number | null>;
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
    precipitation_probability_max?: Array<number | null>;
    wind_speed_10m_max?: Array<number | null>;
    uv_index_max?: Array<number | null>;
    sunrise?: Array<string | null>;
    sunset?: Array<string | null>;
  };
}

interface OpenMeteoArchivePayload {
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone: string;
  daily?: {
    time: string[];
    weather_code?: Array<number | null>;
    temperature_2m_max?: Array<number | null>;
    temperature_2m_min?: Array<number | null>;
    temperature_2m_mean?: Array<number | null>;
    precipitation_sum?: Array<number | null>;
    wind_speed_10m_max?: Array<number | null>;
  };
  hourly?: {
    time: string[];
    temperature_2m?: Array<number | null>;
    relative_humidity_2m?: Array<number | null>;
    precipitation?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
    weather_code?: Array<number | null>;
  };
}

export interface WeatherCoordinateInput {
  latitude: number;
  longitude: number;
  timezone?: string;
  locationName?: string;
  refresh?: boolean;
}

export interface HistoricalWeatherInput extends WeatherCoordinateInput {
  start_date: string;
  end_date: string;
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

function findMatchingHourIndex(times: string[], targetTime: string | undefined): number {
  if (!times.length || !targetTime) return -1;
  const exactIdx = times.indexOf(targetTime);
  if (exactIdx !== -1) return exactIdx;
  const hourPrefix = targetTime.slice(0, 13);
  return times.findIndex((t) => t.startsWith(hourPrefix));
}

export class OpenMeteoService {
  constructor(
    private readonly transport: HttpTransport = defaultHttpTransport,
    private readonly db: PrismaClient = defaultPrisma,
    private readonly cacheTtlSeconds: number = env.WEATHER_CACHE_TTL_SECONDS,
    private readonly historicalCacheTtlSeconds: number = env.HISTORICAL_CACHE_TTL_SECONDS
  ) {}

  async getCurrentWeather(input: WeatherCoordinateInput): Promise<CurrentWeatherResponse> {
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

    const cacheKey = `open-meteo:current:${input.latitude.toFixed(4)},${input.longitude.toFixed(4)}:${timezone}`;

    const cached = await getCachedOrFetch<Omit<CurrentWeatherResponse, 'freshness'>>({
      cacheKey,
      endpointType: 'CURRENT_WEATHER',
      source: 'open-meteo-forecast',
      ttlSeconds: this.cacheTtlSeconds,
      forceRefresh: input.refresh,
      locationId: canonical.id,
      db: this.db,
      extractObservationTime: (d) => d.current.observedAt,
      fetcher: async () => {
        const raw = await this.transport.getJson<OpenMeteoForecastPayload>(
          env.OPEN_METEO_FORECAST_URL,
          {
            params: {
              latitude: input.latitude,
              longitude: input.longitude,
              timezone,
              forecast_days: 2,
              current:
                'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,weather_code',
              hourly:
                'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,weather_code,uv_index',
              daily: 'uv_index_max,sunrise,sunset',
            },
          }
        );

        const updatedLoc = await upsertCanonicalLocation(
          {
            name: input.locationName ?? canonical.name,
            latitude: input.latitude,
            longitude: input.longitude,
            timezone: raw.timezone || canonical.timezone,
            elevation: raw.elevation ?? null,
            source: 'OPEN_METEO',
          },
          this.db
        );

        const currentBlock = raw.current;
        const hourlyTimes = raw.hourly?.time ?? [];
        const currentHourIdx = findMatchingHourIndex(hourlyTimes, currentBlock?.time);
        const startIdx = currentHourIdx >= 0 ? currentHourIdx : 0;

        const currentUv =
          currentHourIdx >= 0 ? (raw.hourly?.uv_index?.[currentHourIdx] ?? null) : null;
        const wmo = describeWmoCode(currentBlock?.weather_code);

        const hourlyNext24h = hourlyTimes.slice(startIdx, startIdx + 24).map((t, offset) => {
          const idx = startIdx + offset;
          const hWmo = describeWmoCode(raw.hourly?.weather_code?.[idx]);
          return {
            time: t,
            temperatureC: raw.hourly?.temperature_2m?.[idx] ?? null,
            apparentTemperatureC: raw.hourly?.apparent_temperature?.[idx] ?? null,
            relativeHumidityPct: raw.hourly?.relative_humidity_2m?.[idx] ?? null,
            precipitationMm: raw.hourly?.precipitation?.[idx] ?? null,
            windSpeedKph: raw.hourly?.wind_speed_10m?.[idx] ?? null,
            windDirectionDeg: raw.hourly?.wind_direction_10m?.[idx] ?? null,
            uvIndex: raw.hourly?.uv_index?.[idx] ?? null,
            weatherCode: hWmo.code,
            weatherDescription: hWmo.description,
          };
        });

        const payload: Omit<CurrentWeatherResponse, 'freshness'> = {
          location: {
            id: updatedLoc.id,
            name: updatedLoc.name,
            latitude: updatedLoc.latitude,
            longitude: updatedLoc.longitude,
            timezone: raw.timezone || updatedLoc.timezone,
            elevation: raw.elevation ?? updatedLoc.elevation ?? null,
          },
          current: {
            observedAt: currentBlock?.time ?? null,
            temperatureC: currentBlock?.temperature_2m ?? null,
            apparentTemperatureC: currentBlock?.apparent_temperature ?? null,
            relativeHumidityPct: currentBlock?.relative_humidity_2m ?? null,
            precipitationMm: currentBlock?.precipitation ?? null,
            windSpeedKph: currentBlock?.wind_speed_10m ?? null,
            windDirectionDeg: currentBlock?.wind_direction_10m ?? null,
            uvIndex: currentUv,
            uvIndexMaxToday: raw.daily?.uv_index_max?.[0] ?? null,
            sunrise: raw.daily?.sunrise?.[0] ?? null,
            sunset: raw.daily?.sunset?.[0] ?? null,
            weatherCode: wmo.code,
            weatherDescription: wmo.description,
            weatherCategory: wmo.category,
          },
          hourlyNext24h,
          units: {
            temperature: '°C',
            windSpeed: 'km/h',
            precipitation: 'mm',
            humidity: '%',
          },
        };

        if (payload.current.temperatureC !== null) {
          const observedDate = payload.current.observedAt
            ? new Date(payload.current.observedAt)
            : new Date();
          await this.db.weatherRecord.create({
            data: {
              locationId: updatedLoc.id,
              recordType: 'LIVE_SNAPSHOT',
              observedAt: Number.isNaN(observedDate.getTime()) ? new Date() : observedDate,
              temperatureC: payload.current.temperatureC,
              feelsLikeC: payload.current.apparentTemperatureC,
              humidityPct: payload.current.relativeHumidityPct,
              windSpeedKph: payload.current.windSpeedKph,
              precipitationMm: payload.current.precipitationMm,
              uvIndex: payload.current.uvIndex ?? payload.current.uvIndexMaxToday,
              weatherCode: payload.current.weatherCode,
              conditionText: payload.current.weatherDescription,
              dataSource: 'open-meteo-forecast',
            },
          });
        }

        return payload;
      },
    });

    return {
      ...cached.data,
      freshness: cached.freshness,
    };
  }

  async getFiveDayForecast(input: WeatherCoordinateInput): Promise<FiveDayForecastResponse> {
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

    const cacheKey = `open-meteo:forecast5d:${input.latitude.toFixed(4)},${input.longitude.toFixed(4)}:${timezone}`;

    const cached = await getCachedOrFetch<Omit<FiveDayForecastResponse, 'freshness'>>({
      cacheKey,
      endpointType: 'FORECAST',
      source: 'open-meteo-forecast',
      ttlSeconds: this.cacheTtlSeconds,
      forceRefresh: input.refresh,
      locationId: canonical.id,
      db: this.db,
      extractObservationTime: (d) => d.daily[0]?.date ?? null,
      fetcher: async () => {
        const raw = await this.transport.getJson<OpenMeteoForecastPayload>(
          env.OPEN_METEO_FORECAST_URL,
          {
            params: {
              latitude: input.latitude,
              longitude: input.longitude,
              timezone,
              forecast_days: 5,
              daily:
                'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,uv_index_max,sunrise,sunset',
              hourly:
                'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,precipitation_probability,wind_speed_10m,wind_direction_10m,weather_code,uv_index',
            },
          }
        );

        const updatedLoc = await upsertCanonicalLocation(
          {
            name: input.locationName ?? canonical.name,
            latitude: input.latitude,
            longitude: input.longitude,
            timezone: raw.timezone || canonical.timezone,
            elevation: raw.elevation ?? null,
            source: 'OPEN_METEO',
          },
          this.db
        );

        const dailyDates = raw.daily?.time ?? [];
        const daily = dailyDates.slice(0, 5).map((dateStr, idx) => {
          const wmo = describeWmoCode(raw.daily?.weather_code?.[idx]);
          return {
            date: dateStr,
            temperatureMaxC: raw.daily?.temperature_2m_max?.[idx] ?? null,
            temperatureMinC: raw.daily?.temperature_2m_min?.[idx] ?? null,
            precipitationSumMm: raw.daily?.precipitation_sum?.[idx] ?? null,
            precipitationProbabilityMaxPct: raw.daily?.precipitation_probability_max?.[idx] ?? null,
            windSpeedMaxKph: raw.daily?.wind_speed_10m_max?.[idx] ?? null,
            uvIndexMax: raw.daily?.uv_index_max?.[idx] ?? null,
            sunrise: raw.daily?.sunrise?.[idx] ?? null,
            sunset: raw.daily?.sunset?.[idx] ?? null,
            weatherCode: wmo.code,
            weatherDescription: wmo.description,
            weatherCategory: wmo.category,
          };
        });

        const now = new Date();
        const expiresAt = new Date(now.getTime() + this.cacheTtlSeconds * 1000);
        for (const day of daily) {
          if (day.temperatureMaxC !== null && day.temperatureMinC !== null) {
            await this.db.forecastSnapshot.upsert({
              where: {
                locationId_forecastDate: {
                  locationId: updatedLoc.id,
                  forecastDate: day.date,
                },
              },
              create: {
                locationId: updatedLoc.id,
                forecastDate: day.date,
                tempMaxC: day.temperatureMaxC,
                tempMinC: day.temperatureMinC,
                precipitationSumMm: day.precipitationSumMm,
                precipitationProbMax: day.precipitationProbabilityMaxPct,
                windSpeedMaxKph: day.windSpeedMaxKph,
                uvIndexMax: day.uvIndexMax,
                weatherCode: day.weatherCode,
                conditionSummary: day.weatherDescription,
                source: 'open-meteo-forecast',
                fetchedAt: now,
                expiresAt,
              },
              update: {
                tempMaxC: day.temperatureMaxC,
                tempMinC: day.temperatureMinC,
                precipitationSumMm: day.precipitationSumMm,
                precipitationProbMax: day.precipitationProbabilityMaxPct,
                windSpeedMaxKph: day.windSpeedMaxKph,
                uvIndexMax: day.uvIndexMax,
                weatherCode: day.weatherCode,
                conditionSummary: day.weatherDescription,
                fetchedAt: now,
                expiresAt,
              },
            });
          }
        }

        const hourlyTimes = raw.hourly?.time ?? [];
        const hourly = hourlyTimes.map((t, idx) => ({
          time: t,
          temperatureC: raw.hourly?.temperature_2m?.[idx] ?? null,
          apparentTemperatureC: raw.hourly?.apparent_temperature?.[idx] ?? null,
          relativeHumidityPct: raw.hourly?.relative_humidity_2m?.[idx] ?? null,
          precipitationMm: raw.hourly?.precipitation?.[idx] ?? null,
          precipitationProbabilityPct: raw.hourly?.precipitation_probability?.[idx] ?? null,
          windSpeedKph: raw.hourly?.wind_speed_10m?.[idx] ?? null,
          windDirectionDeg: raw.hourly?.wind_direction_10m?.[idx] ?? null,
          uvIndex: raw.hourly?.uv_index?.[idx] ?? null,
          weatherCode: raw.hourly?.weather_code?.[idx] ?? null,
        }));

        return {
          location: {
            id: updatedLoc.id,
            name: updatedLoc.name,
            latitude: updatedLoc.latitude,
            longitude: updatedLoc.longitude,
            timezone: raw.timezone || updatedLoc.timezone,
            elevation: raw.elevation ?? updatedLoc.elevation ?? null,
          },
          daily,
          hourly,
          units: {
            temperature: '°C',
            windSpeed: 'km/h',
            precipitation: 'mm',
            humidity: '%',
          },
        };
      },
    });

    return {
      ...cached.data,
      freshness: cached.freshness,
    };
  }

  async getHistoricalWeather(input: HistoricalWeatherInput): Promise<HistoricalWeatherResponse> {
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

    const cacheKey = `open-meteo:archive:${input.latitude.toFixed(4)},${input.longitude.toFixed(4)}:${input.start_date}:${input.end_date}:${timezone}`;

    const cached = await getCachedOrFetch<Omit<HistoricalWeatherResponse, 'freshness'>>({
      cacheKey,
      endpointType: 'HISTORICAL',
      source: 'open-meteo-archive-reanalysis',
      ttlSeconds: this.historicalCacheTtlSeconds,
      forceRefresh: input.refresh,
      locationId: canonical.id,
      db: this.db,
      extractObservationTime: () => `${input.start_date}..${input.end_date}`,
      fetcher: async () => {
        const raw = await this.transport.getJson<OpenMeteoArchivePayload>(
          env.OPEN_METEO_ARCHIVE_URL,
          {
            params: {
              latitude: input.latitude,
              longitude: input.longitude,
              start_date: input.start_date,
              end_date: input.end_date,
              timezone,
              daily:
                'weather_code,temperature_2m_max,temperature_2m_min,temperature_2m_mean,precipitation_sum,wind_speed_10m_max',
              hourly: 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code',
            },
          }
        );

        const updatedLoc = await upsertCanonicalLocation(
          {
            name: input.locationName ?? canonical.name,
            latitude: input.latitude,
            longitude: input.longitude,
            timezone: raw.timezone || canonical.timezone,
            elevation: raw.elevation ?? null,
            source: 'OPEN_METEO',
          },
          this.db
        );

        // Compute genuine daily mean humidity from hourly reanalysis observations
        const humidityByDate = new Map<string, number[]>();
        const hourlyTimes = raw.hourly?.time ?? [];
        const hourlyHumidity = raw.hourly?.relative_humidity_2m ?? [];
        for (let i = 0; i < hourlyTimes.length; i++) {
          const dayKey = hourlyTimes[i]?.slice(0, 10);
          const val = hourlyHumidity[i];
          if (dayKey && val !== null && val !== undefined && Number.isFinite(val)) {
            const list = humidityByDate.get(dayKey) ?? [];
            list.push(val);
            humidityByDate.set(dayKey, list);
          }
        }

        const dailyDates = raw.daily?.time ?? [];
        let missingDaysCount = 0;

        const daily = dailyDates.map((dateStr, idx) => {
          const tmax = raw.daily?.temperature_2m_max?.[idx] ?? null;
          const tmin = raw.daily?.temperature_2m_min?.[idx] ?? null;
          const tmean = raw.daily?.temperature_2m_mean?.[idx] ?? null;
          const psum = raw.daily?.precipitation_sum?.[idx] ?? null;
          const wmax = raw.daily?.wind_speed_10m_max?.[idx] ?? null;
          const humValues = humidityByDate.get(dateStr) ?? [];
          const humMean =
            humValues.length > 0
              ? Number((humValues.reduce((a, b) => a + b, 0) / humValues.length).toFixed(1))
              : null;

          if (tmax === null && tmin === null && tmean === null) {
            missingDaysCount++;
          }

          const wmo = describeWmoCode(raw.daily?.weather_code?.[idx]);
          return {
            date: dateStr,
            temperatureMaxC: tmax,
            temperatureMinC: tmin,
            temperatureMeanC: tmean,
            precipitationSumMm: psum,
            windSpeedMaxKph: wmax,
            relativeHumidityMeanPct: humMean,
            weatherCode: wmo.code,
            weatherDescription: wmo.description,
          };
        });

        const endMs = Date.parse(`${input.end_date}T00:00:00Z`);
        const lagThresholdMs = Date.now() - 5 * 86_400_000;
        const nearPresent = endMs >= lagThresholdMs;
        const availableDaysCount = daily.length - missingDaysCount;

        const reanalysisLagNote =
          missingDaysCount > 0 || nearPresent
            ? 'Historical values come from ERA5 meteorological reanalysis, which typically lags live station observations by 2–5 days; recent trailing days may be null until reanalysis completes.'
            : 'Historical values represent ERA5 meteorological reanalysis (gridded historical reconstruction), not live point-sensor observations.';

        return {
          location: {
            id: updatedLoc.id,
            name: updatedLoc.name,
            latitude: updatedLoc.latitude,
            longitude: updatedLoc.longitude,
            timezone: raw.timezone || updatedLoc.timezone,
            elevation: raw.elevation ?? updatedLoc.elevation ?? null,
          },
          dateRange: {
            startDate: input.start_date,
            endDate: input.end_date,
          },
          daily,
          hourlyCount: hourlyTimes.length,
          dataQuality: {
            dataType: 'historical_reanalysis',
            isLiveObservation: false,
            availableDaysCount,
            missingDaysCount,
            partialCoverage: missingDaysCount > 0,
            reanalysisLagNote,
          },
          units: {
            temperature: '°C',
            windSpeed: 'km/h',
            precipitation: 'mm',
            humidity: '%',
          },
        };
      },
    });

    return {
      ...cached.data,
      freshness: cached.freshness,
    };
  }
}

export const openMeteoService = new OpenMeteoService();
