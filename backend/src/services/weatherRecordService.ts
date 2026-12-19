import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';
import { airQualityService, type AirQualityService } from './airQualityService.js';
import { openMeteoService, type OpenMeteoService } from './openMeteoService.js';

export class WeatherRecordService {
  constructor(
    private readonly db: PrismaClient = defaultPrisma,
    private readonly openMeteo: OpenMeteoService = openMeteoService,
    private readonly airQuality: AirQualityService = airQualityService
  ) {}

  async listRecords(params: {
    page: number;
    limit: number;
    locationId?: string;
    recordType?: string;
    dataSource?: string;
    startDate?: string;
    endDate?: string;
    sortBy: 'observedAt' | 'temperatureC' | 'createdAt';
    sortOrder: 'asc' | 'desc';
  }) {
    const where: Prisma.WeatherRecordWhereInput = {
      ...(params.locationId ? { locationId: params.locationId } : {}),
      ...(params.recordType ? { recordType: params.recordType } : {}),
      ...(params.dataSource ? { dataSource: { contains: params.dataSource } } : {}),
      ...(params.startDate || params.endDate
        ? {
            observedAt: {
              ...(params.startDate ? { gte: new Date(`${params.startDate}T00:00:00Z`) } : {}),
              ...(params.endDate ? { lte: new Date(`${params.endDate}T23:59:59Z`) } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.db.weatherRecord.count({ where }),
      this.db.weatherRecord.findMany({
        where,
        orderBy: { [params.sortBy]: params.sortOrder },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: {
          location: {
            select: {
              id: true,
              name: true,
              country: true,
              latitude: true,
              longitude: true,
              timezone: true,
            },
          },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  }

  async createFromVerifiedSource(input: {
    locationId?: string;
    latitude?: number;
    longitude?: number;
    locationName?: string;
    recordType: 'LIVE_SNAPSHOT' | 'HISTORICAL_QUERY';
    start_date?: string;
    end_date?: string;
    includeAirQuality: boolean;
    notes?: string | null;
    observedAt?: string;
    temperatureC?: number;
    feelsLikeC?: number | null;
    humidityPct?: number | null;
    windSpeedKph?: number | null;
    precipitationMm?: number | null;
    uvIndex?: number | null;
    conditionText?: string | null;
    dataSource?: string;
  }) {
    let lat = input.latitude;
    let lon = input.longitude;
    let locName = input.locationName;
    let resolvedLocationId = input.locationId;

    if (resolvedLocationId) {
      const loc = await this.db.location.findUnique({ where: { id: resolvedLocationId } });
      if (!loc) {
        throw new AppError(`Location ${resolvedLocationId} not found`, 404, 'LOCATION_NOT_FOUND');
      }
      lat = loc.latitude;
      lon = loc.longitude;
      locName = locName ?? loc.name;
    }

    if (lat === undefined || lon === undefined) {
      throw new AppError('Valid location coordinates are required', 400, 'VALIDATION_ERROR');
    }

    // If explicit verified telemetry was provided along with dataSource & observedAt
    if (input.temperatureC !== undefined && input.observedAt && input.dataSource && resolvedLocationId) {
      return this.db.weatherRecord.create({
        data: {
          locationId: resolvedLocationId,
          recordType: input.recordType,
          queryStartDate: input.start_date ?? null,
          queryEndDate: input.end_date ?? null,
          observedAt: new Date(input.observedAt),
          temperatureC: input.temperatureC,
          feelsLikeC: input.feelsLikeC ?? null,
          humidityPct: input.humidityPct ?? null,
          windSpeedKph: input.windSpeedKph ?? null,
          precipitationMm: input.precipitationMm ?? null,
          uvIndex: input.uvIndex ?? null,
          conditionText: input.conditionText ?? null,
          dataSource: input.dataSource,
          notes: input.notes ?? null,
        },
        include: { location: true },
      });
    }

    if (input.recordType === 'HISTORICAL_QUERY') {
      if (!input.start_date || !input.end_date) {
        throw new AppError('start_date and end_date are required', 400, 'VALIDATION_ERROR');
      }
      const hist = await this.openMeteo.getHistoricalWeather({
        latitude: lat,
        longitude: lon,
        start_date: input.start_date,
        end_date: input.end_date,
        locationName: locName,
      });

      const createdRecords = [];
      for (const day of hist.daily) {
        const temp = day.temperatureMeanC ?? day.temperatureMaxC ?? day.temperatureMinC;
        if (temp === null) continue;
        const rec = await this.db.weatherRecord.create({
          data: {
            locationId: hist.location.id,
            recordType: 'HISTORICAL_QUERY',
            queryStartDate: input.start_date,
            queryEndDate: input.end_date,
            observedAt: new Date(`${day.date}T12:00:00Z`),
            temperatureC: temp,
            humidityPct: day.relativeHumidityMeanPct,
            windSpeedKph: day.windSpeedMaxKph,
            precipitationMm: day.precipitationSumMm,
            weatherCode: day.weatherCode,
            conditionText: day.weatherDescription,
            dataSource: 'open-meteo-archive-reanalysis',
            notes: input.notes ?? null,
          },
          include: { location: true },
        });
        createdRecords.push(rec);
      }

      if (createdRecords.length === 0) {
        throw new AppError(
          'Open-Meteo archive returned no available daily temperature observations for the requested range.',
          404,
          'NO_HISTORICAL_DATA_AVAILABLE'
        );
      }

      return createdRecords.length === 1 ? createdRecords[0]! : createdRecords;
    }

    // LIVE_SNAPSHOT from real Open-Meteo Forecast + optional Air Quality
    const current = await this.openMeteo.getCurrentWeather({
      latitude: lat,
      longitude: lon,
      locationName: locName,
      refresh: true,
    });

    if (current.current.temperatureC === null) {
      throw new AppError('Open-Meteo returned no current temperature', 502, 'UPSTREAM_EMPTY_DATA');
    }

    let aqiData: Awaited<ReturnType<AirQualityService['getAirQualitySafe']>> | null = null;
    if (input.includeAirQuality) {
      aqiData = await this.airQuality.getAirQualitySafe({
        latitude: lat,
        longitude: lon,
        locationName: current.location.name,
      });
    }

    const aqiValid = aqiData && aqiData.available ? aqiData.current : null;
    const obsDate = current.current.observedAt ? new Date(current.current.observedAt) : new Date();

    return this.db.weatherRecord.create({
      data: {
        locationId: current.location.id,
        recordType: 'LIVE_SNAPSHOT',
        observedAt: Number.isNaN(obsDate.getTime()) ? new Date() : obsDate,
        temperatureC: current.current.temperatureC,
        feelsLikeC: current.current.apparentTemperatureC,
        humidityPct: current.current.relativeHumidityPct,
        windSpeedKph: current.current.windSpeedKph,
        precipitationMm: current.current.precipitationMm,
        uvIndex: current.current.uvIndex ?? current.current.uvIndexMaxToday,
        weatherCode: current.current.weatherCode,
        conditionText: current.current.weatherDescription,
        aqiUs: aqiValid?.usAqi ?? null,
        aqiEu: aqiValid?.europeanAqi ?? null,
        pm25: aqiValid?.pollutants.pm2_5 ?? null,
        pm10: aqiValid?.pollutants.pm10 ?? null,
        co: aqiValid?.pollutants.carbon_monoxide ?? null,
        no2: aqiValid?.pollutants.nitrogen_dioxide ?? null,
        so2: aqiValid?.pollutants.sulphur_dioxide ?? null,
        o3: aqiValid?.pollutants.ozone ?? null,
        dataSource: 'open-meteo-forecast',
        notes: input.notes ?? null,
      },
      include: { location: true },
    });
  }

  async getRecordById(id: string) {
    const record = await this.db.weatherRecord.findUnique({
      where: { id },
      include: { location: true },
    });
    if (!record) {
      throw new AppError(`Weather record ${id} not found`, 404, 'RECORD_NOT_FOUND');
    }
    return record;
  }

  async updateRecord(
    id: string,
    input: {
      notes?: string | null;
      conditionText?: string | null;
      temperatureC?: number;
      feelsLikeC?: number | null;
      humidityPct?: number | null;
      windSpeedKph?: number | null;
      precipitationMm?: number | null;
      uvIndex?: number | null;
    }
  ) {
    const existing = await this.db.weatherRecord.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new AppError(`Weather record ${id} not found`, 404, 'RECORD_NOT_FOUND');
    }

    return this.db.weatherRecord.update({
      where: { id },
      data: input,
      include: { location: true },
    });
  }

  async deleteRecord(id: string) {
    const existing = await this.db.weatherRecord.findUnique({ where: { id }, select: { id: true } });
    if (!existing) {
      throw new AppError(`Weather record ${id} not found`, 404, 'RECORD_NOT_FOUND');
    }
    await this.db.weatherRecord.delete({ where: { id } });
    return { deletedId: id };
  }

  // Forecast records CRUD
  async listForecastRecords(params: {
    page: number;
    limit: number;
    locationId?: string;
    fromDate?: string;
    toDate?: string;
    sortBy: 'forecastDate' | 'fetchedAt' | 'tempMaxC';
    sortOrder: 'asc' | 'desc';
  }) {
    const where: Prisma.ForecastSnapshotWhereInput = {
      ...(params.locationId ? { locationId: params.locationId } : {}),
      ...(params.fromDate || params.toDate
        ? {
            forecastDate: {
              ...(params.fromDate ? { gte: params.fromDate } : {}),
              ...(params.toDate ? { lte: params.toDate } : {}),
            },
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      this.db.forecastSnapshot.count({ where }),
      this.db.forecastSnapshot.findMany({
        where,
        orderBy: { [params.sortBy]: params.sortOrder },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: {
          location: {
            select: { id: true, name: true, country: true, latitude: true, longitude: true },
          },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  }

  async syncForecastRecords(input: {
    locationId?: string;
    latitude?: number;
    longitude?: number;
    locationName?: string;
    refresh: boolean;
  }) {
    let lat = input.latitude;
    let lon = input.longitude;
    let locName = input.locationName;

    if (input.locationId) {
      const loc = await this.db.location.findUnique({ where: { id: input.locationId } });
      if (!loc) {
        throw new AppError(`Location ${input.locationId} not found`, 404, 'LOCATION_NOT_FOUND');
      }
      lat = loc.latitude;
      lon = loc.longitude;
      locName = locName ?? loc.name;
    }
    if (lat === undefined || lon === undefined) {
      throw new AppError('Valid coordinates are required', 400, 'VALIDATION_ERROR');
    }

    const forecast = await this.openMeteo.getFiveDayForecast({
      latitude: lat,
      longitude: lon,
      locationName: locName,
      refresh: input.refresh,
    });

    const snapshots = await this.db.forecastSnapshot.findMany({
      where: { locationId: forecast.location.id },
      orderBy: { forecastDate: 'asc' },
      include: { location: true },
    });

    return {
      location: forecast.location,
      freshness: forecast.freshness,
      snapshots,
    };
  }

  async getForecastById(id: string) {
    const row = await this.db.forecastSnapshot.findUnique({
      where: { id },
      include: { location: true },
    });
    if (!row) {
      throw new AppError(`Forecast record ${id} not found`, 404, 'FORECAST_RECORD_NOT_FOUND');
    }
    return row;
  }

  async updateForecast(
    id: string,
    input: {
      conditionSummary?: string | null;
      tempMaxC?: number;
      tempMinC?: number;
      precipitationSumMm?: number | null;
      precipitationProbMax?: number | null;
    }
  ) {
    const existing = await this.db.forecastSnapshot.findUnique({ where: { id } });
    if (!existing) {
      throw new AppError(`Forecast record ${id} not found`, 404, 'FORECAST_RECORD_NOT_FOUND');
    }

    const nextMin = input.tempMinC ?? existing.tempMinC;
    const nextMax = input.tempMaxC ?? existing.tempMaxC;
    if (nextMin > nextMax) {
      throw new AppError('tempMinC cannot exceed tempMaxC', 400, 'VALIDATION_ERROR');
    }

    return this.db.forecastSnapshot.update({
      where: { id },
      data: input,
      include: { location: true },
    });
  }

  async deleteForecast(id: string) {
    const existing = await this.db.forecastSnapshot.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(`Forecast record ${id} not found`, 404, 'FORECAST_RECORD_NOT_FOUND');
    }
    await this.db.forecastSnapshot.delete({ where: { id } });
    return { deletedId: id };
  }

  // Weather query history CRUD
  async logQueryHistory(entry: {
    locationId?: string | null;
    queryType: 'CURRENT' | 'FORECAST' | 'HISTORICAL' | 'AIR_QUALITY' | 'SEARCH';
    queryLabel: string;
    latitude?: number | null;
    longitude?: number | null;
    startDate?: string | null;
    endDate?: string | null;
    cacheStatus?: string | null;
  }) {
    return this.db.weatherQueryHistory.create({
      data: {
        locationId: entry.locationId ?? null,
        queryType: entry.queryType,
        queryLabel: entry.queryLabel,
        latitude: entry.latitude ?? null,
        longitude: entry.longitude ?? null,
        startDate: entry.startDate ?? null,
        endDate: entry.endDate ?? null,
        cacheStatus: entry.cacheStatus ?? null,
      },
    });
  }

  async listQueryHistory(params: {
    page: number;
    limit: number;
    locationId?: string;
    queryType?: string;
    sortOrder: 'asc' | 'desc';
  }) {
    const where: Prisma.WeatherQueryHistoryWhereInput = {
      ...(params.locationId ? { locationId: params.locationId } : {}),
      ...(params.queryType ? { queryType: params.queryType } : {}),
    };

    const [total, items] = await Promise.all([
      this.db.weatherQueryHistory.count({ where }),
      this.db.weatherQueryHistory.findMany({
        where,
        orderBy: { createdAt: params.sortOrder },
        skip: (params.page - 1) * params.limit,
        take: params.limit,
        include: {
          location: { select: { id: true, name: true, country: true } },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        page: params.page,
        limit: params.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / params.limit)),
      },
    };
  }

  async deleteQueryHistoryItem(id: string) {
    const existing = await this.db.weatherQueryHistory.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!existing) {
      throw new AppError(`Query history entry ${id} not found`, 404, 'QUERY_HISTORY_NOT_FOUND');
    }
    await this.db.weatherQueryHistory.delete({ where: { id } });
    return { deletedId: id };
  }
}

export const weatherRecordService = new WeatherRecordService();
