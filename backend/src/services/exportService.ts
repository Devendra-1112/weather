import type { Prisma, PrismaClient } from '@prisma/client';
import { stringify } from 'csv-stringify/sync';
import PDFDocument from 'pdfkit';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { AppError } from '../utils/appError.js';

export type ExportFormat = 'json' | 'csv' | 'pdf';
export type ExportScope =
  | 'all'
  | 'current'
  | 'forecast'
  | 'historical'
  | 'air_quality'
  | 'locations'
  | 'analytics';

export interface ExportRequestParams {
  format: ExportFormat;
  scope: ExportScope;
  locationId?: string;
  start_date?: string;
  end_date?: string;
}

export interface ExportedFileResult {
  buffer: Buffer;
  contentType: string;
  filename: string;
  recordCount: number;
}

function summarizeNumbers(values: Array<number | null | undefined>): {
  min: number | null;
  max: number | null;
  mean: number | null;
} {
  const clean = values.filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));
  if (clean.length === 0) {
    return { min: null, max: null, mean: null };
  }
  const sum = clean.reduce((acc, n) => acc + n, 0);
  return {
    min: Number(Math.min(...clean).toFixed(2)),
    max: Number(Math.max(...clean).toFixed(2)),
    mean: Number((sum / clean.length).toFixed(2)),
  };
}

export class ExportService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async generateWeatherExport(params: ExportRequestParams): Promise<ExportedFileResult> {
    if (params.locationId) {
      const exists = await this.db.location.findUnique({
        where: { id: params.locationId },
        select: { id: true },
      });
      if (!exists) {
        throw new AppError(`Location ${params.locationId} not found`, 404, 'LOCATION_NOT_FOUND');
      }
    }

    const includeLocations =
      params.scope === 'all' || params.scope === 'locations' || params.scope === 'analytics';
    const includeWeatherRecords =
      params.scope === 'all' ||
      params.scope === 'current' ||
      params.scope === 'historical' ||
      params.scope === 'air_quality' ||
      params.scope === 'analytics';
    const includeForecasts =
      params.scope === 'all' || params.scope === 'forecast' || params.scope === 'analytics';

    const locations = includeLocations
      ? await this.db.location.findMany({
          where: params.locationId ? { id: params.locationId } : undefined,
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            customLabel: true,
            country: true,
            countryCode: true,
            admin1: true,
            postalCode: true,
            latitude: true,
            longitude: true,
            timezone: true,
            elevation: true,
            isFavorite: true,
            isSaved: true,
            preferredUnits: true,
            source: true,
            updatedAt: true,
          },
        })
      : [];

    const recordWhere: Prisma.WeatherRecordWhereInput = {
      ...(params.locationId ? { locationId: params.locationId } : {}),
      ...(params.scope === 'current' ? { recordType: 'LIVE_SNAPSHOT' } : {}),
      ...(params.scope === 'historical' ? { recordType: 'HISTORICAL_QUERY' } : {}),
      ...(params.scope === 'air_quality'
        ? { OR: [{ aqiUs: { not: null } }, { pm25: { not: null } }, { aqiEu: { not: null } }] }
        : {}),
      ...(params.start_date || params.end_date
        ? {
            observedAt: {
              ...(params.start_date ? { gte: new Date(`${params.start_date}T00:00:00Z`) } : {}),
              ...(params.end_date ? { lte: new Date(`${params.end_date}T23:59:59Z`) } : {}),
            },
          }
        : {}),
    };

    const weatherRecords = includeWeatherRecords
      ? await this.db.weatherRecord.findMany({
          where: recordWhere,
          orderBy: { observedAt: 'desc' },
          take: 2000,
          select: {
            id: true,
            recordType: true,
            queryStartDate: true,
            queryEndDate: true,
            observedAt: true,
            temperatureC: true,
            feelsLikeC: true,
            humidityPct: true,
            windSpeedKph: true,
            precipitationMm: true,
            uvIndex: true,
            weatherCode: true,
            conditionText: true,
            aqiUs: true,
            aqiEu: true,
            pm25: true,
            pm10: true,
            co: true,
            no2: true,
            so2: true,
            o3: true,
            dataSource: true,
            notes: true,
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
        })
      : [];

    const forecastWhere: Prisma.ForecastSnapshotWhereInput = {
      ...(params.locationId ? { locationId: params.locationId } : {}),
      ...(params.start_date || params.end_date
        ? {
            forecastDate: {
              ...(params.start_date ? { gte: params.start_date } : {}),
              ...(params.end_date ? { lte: params.end_date } : {}),
            },
          }
        : {}),
    };

    const forecasts = includeForecasts
      ? await this.db.forecastSnapshot.findMany({
          where: forecastWhere,
          orderBy: { forecastDate: 'asc' },
          take: 1000,
          select: {
            id: true,
            forecastDate: true,
            tempMinC: true,
            tempMaxC: true,
            precipitationSumMm: true,
            precipitationProbMax: true,
            windSpeedMaxKph: true,
            uvIndexMax: true,
            weatherCode: true,
            conditionSummary: true,
            source: true,
            fetchedAt: true,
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
        })
      : [];

    const recordCountsByType: Record<string, number> = {};
    for (const r of weatherRecords) {
      recordCountsByType[r.recordType] = (recordCountsByType[r.recordType] ?? 0) + 1;
    }

    const precipVals = weatherRecords
      .map((r) => r.precipitationMm)
      .filter((v): v is number => v !== null && v !== undefined && Number.isFinite(v));

    const analyticsSummary = {
      locationCount: locations.length,
      weatherRecordCount: weatherRecords.length,
      forecastCount: forecasts.length,
      temperatureC: summarizeNumbers(weatherRecords.map((r) => r.temperatureC)),
      humidityPct: summarizeNumbers(weatherRecords.map((r) => r.humidityPct)),
      windSpeedKph: summarizeNumbers(weatherRecords.map((r) => r.windSpeedKph)),
      totalPrecipitationMm:
        precipVals.length > 0
          ? Number(precipVals.reduce((a, b) => a + b, 0).toFixed(2))
          : null,
      aqiUs: summarizeNumbers(weatherRecords.map((r) => r.aqiUs)),
      recordCountsByType,
    };

    const dataSources = Array.from(
      new Set([
        ...weatherRecords.map((r) => r.dataSource),
        ...forecasts.map((f) => f.source),
        ...locations.map((l) => l.source),
      ])
    );

    const exportedAt = new Date().toISOString();
    const recordCount =
      params.scope === 'locations'
        ? locations.length
        : params.scope === 'forecast'
          ? forecasts.length
          : weatherRecords.length + forecasts.length;

    const payload = {
      metadata: {
        platform: 'ClimateCast AI',
        exportedAt,
        scope: params.scope,
        filters: {
          locationId: params.locationId ?? null,
          startDate: params.start_date ?? null,
          endDate: params.end_date ?? null,
        },
        recordCount,
        isEmpty: recordCount === 0 && locations.length === 0,
        units: {
          temperature: '°C',
          windSpeed: 'km/h',
          precipitation: 'mm',
          humidity: '%',
          pollutants: 'µg/m³',
        },
        dataSources,
        attribution: 'Open-Meteo Weather, Historical Reanalysis & Air Quality APIs',
      },
      analyticsSummary,
      locations,
      weatherRecords,
      forecasts,
    };

    const dateTag = exportedAt.slice(0, 10);
    const baseName = `climatecast-${params.scope}-${dateTag}`;

    if (params.format === 'json') {
      return {
        buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf-8'),
        contentType: 'application/json; charset=utf-8',
        filename: `${baseName}.json`,
        recordCount,
      };
    }

    if (params.format === 'csv') {
      const csvBuffer = this.buildCsv(payload);
      return {
        buffer: csvBuffer,
        contentType: 'text/csv; charset=utf-8',
        filename: `${baseName}.csv`,
        recordCount,
      };
    }

    const pdfBuffer = await this.buildPdf(payload);
    return {
      buffer: pdfBuffer,
      contentType: 'application/pdf',
      filename: `${baseName}.pdf`,
      recordCount,
    };
  }

  private buildCsv(payload: {
    metadata: Record<string, unknown>;
    locations: Array<{
      name: string;
      country: string | null;
      latitude: number;
      longitude: number;
      timezone: string;
      source: string;
      updatedAt: Date;
    }>;
    weatherRecords: Array<{
      recordType: string;
      observedAt: Date;
      temperatureC: number;
      feelsLikeC: number | null;
      humidityPct: number | null;
      windSpeedKph: number | null;
      precipitationMm: number | null;
      uvIndex: number | null;
      conditionText: string | null;
      aqiUs: number | null;
      aqiEu: number | null;
      pm25: number | null;
      pm10: number | null;
      co: number | null;
      no2: number | null;
      so2: number | null;
      o3: number | null;
      dataSource: string;
      location: {
        name: string;
        country: string | null;
        latitude: number;
        longitude: number;
        timezone: string;
      };
    }>;
    forecasts: Array<{
      forecastDate: string;
      tempMinC: number;
      tempMaxC: number;
      precipitationSumMm: number | null;
      precipitationProbMax: number | null;
      windSpeedMaxKph: number | null;
      uvIndexMax: number | null;
      conditionSummary: string | null;
      source: string;
      fetchedAt: Date;
      location: {
        name: string;
        country: string | null;
        latitude: number;
        longitude: number;
        timezone: string;
      };
    }>;
  }): Buffer {
    const columns = [
      'row_category',
      'location_name',
      'country',
      'latitude',
      'longitude',
      'timezone',
      'timestamp_or_date',
      'record_type',
      'temperature_c',
      'feels_like_c',
      'temp_min_c',
      'temp_max_c',
      'humidity_pct',
      'wind_speed_kph',
      'precipitation_mm',
      'precipitation_prob_pct',
      'uv_index',
      'condition',
      'us_aqi',
      'eu_aqi',
      'pm2_5_ug_m3',
      'pm10_ug_m3',
      'co_ug_m3',
      'no2_ug_m3',
      'so2_ug_m3',
      'o3_ug_m3',
      'data_source',
    ];

    const rows: Array<Record<string, unknown>> = [];

    for (const r of payload.weatherRecords) {
      rows.push({
        row_category: 'weather_record',
        location_name: r.location.name,
        country: r.location.country ?? '',
        latitude: r.location.latitude,
        longitude: r.location.longitude,
        timezone: r.location.timezone,
        timestamp_or_date: r.observedAt.toISOString(),
        record_type: r.recordType,
        temperature_c: r.temperatureC,
        feels_like_c: r.feelsLikeC ?? '',
        temp_min_c: '',
        temp_max_c: '',
        humidity_pct: r.humidityPct ?? '',
        wind_speed_kph: r.windSpeedKph ?? '',
        precipitation_mm: r.precipitationMm ?? '',
        precipitation_prob_pct: '',
        uv_index: r.uvIndex ?? '',
        condition: r.conditionText ?? '',
        us_aqi: r.aqiUs ?? '',
        eu_aqi: r.aqiEu ?? '',
        pm2_5_ug_m3: r.pm25 ?? '',
        pm10_ug_m3: r.pm10 ?? '',
        co_ug_m3: r.co ?? '',
        no2_ug_m3: r.no2 ?? '',
        so2_ug_m3: r.so2 ?? '',
        o3_ug_m3: r.o3 ?? '',
        data_source: r.dataSource,
      });
    }

    for (const f of payload.forecasts) {
      rows.push({
        row_category: 'forecast_snapshot',
        location_name: f.location.name,
        country: f.location.country ?? '',
        latitude: f.location.latitude,
        longitude: f.location.longitude,
        timezone: f.location.timezone,
        timestamp_or_date: f.forecastDate,
        record_type: 'FIVE_DAY_FORECAST',
        temperature_c: '',
        feels_like_c: '',
        temp_min_c: f.tempMinC,
        temp_max_c: f.tempMaxC,
        humidity_pct: '',
        wind_speed_kph: f.windSpeedMaxKph ?? '',
        precipitation_mm: f.precipitationSumMm ?? '',
        precipitation_prob_pct: f.precipitationProbMax ?? '',
        uv_index: f.uvIndexMax ?? '',
        condition: f.conditionSummary ?? '',
        us_aqi: '',
        eu_aqi: '',
        pm2_5_ug_m3: '',
        pm10_ug_m3: '',
        co_ug_m3: '',
        no2_ug_m3: '',
        so2_ug_m3: '',
        o3_ug_m3: '',
        data_source: f.source,
      });
    }

    if (rows.length === 0 && payload.locations.length > 0) {
      for (const l of payload.locations) {
        rows.push({
          row_category: 'location',
          location_name: l.name,
          country: l.country ?? '',
          latitude: l.latitude,
          longitude: l.longitude,
          timezone: l.timezone,
          timestamp_or_date: l.updatedAt.toISOString(),
          record_type: 'LOCATION_PROFILE',
          data_source: l.source,
        });
      }
    }

    const csvText = stringify(rows, {
      header: true,
      columns,
    });
    return Buffer.from(csvText, 'utf-8');
  }

  private async buildPdf(payload: {
    metadata: {
      exportedAt: string;
      scope: string;
      filters: { locationId: string | null; startDate: string | null; endDate: string | null };
      recordCount: number;
      attribution: string;
    };
    analyticsSummary: {
      locationCount: number;
      weatherRecordCount: number;
      forecastCount: number;
      temperatureC: { min: number | null; max: number | null; mean: number | null };
      humidityPct: { min: number | null; max: number | null; mean: number | null };
      totalPrecipitationMm: number | null;
      aqiUs: { min: number | null; max: number | null; mean: number | null };
    };
    locations: Array<{ name: string; country: string | null; latitude: number; longitude: number; timezone: string }>;
    weatherRecords: Array<{
      recordType: string;
      observedAt: Date;
      temperatureC: number;
      humidityPct: number | null;
      windSpeedKph: number | null;
      precipitationMm: number | null;
      aqiUs: number | null;
      conditionText: string | null;
      dataSource: string;
      location: { name: string };
    }>;
    forecasts: Array<{
      forecastDate: string;
      tempMinC: number;
      tempMaxC: number;
      precipitationProbMax: number | null;
      conditionSummary: string | null;
      location: { name: string };
    }>;
  }): Promise<Buffer> {
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40, size: 'A4' });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(18).text('ClimateCast AI — Weather Intelligence Export Report');
      doc.moveDown(0.4);
      doc
        .fontSize(10)
        .fillColor('#444444')
        .text(`Exported At (UTC): ${payload.metadata.exportedAt}`)
        .text(`Scope: ${payload.metadata.scope} | Total Matched Items: ${payload.metadata.recordCount}`)
        .text(
          `Filters: locationId=${payload.metadata.filters.locationId ?? 'all'}, ` +
            `start=${payload.metadata.filters.startDate ?? 'none'}, end=${payload.metadata.filters.endDate ?? 'none'}`
        )
        .text(`Units: Temperature (°C), Wind (km/h), Precipitation (mm), Humidity (%), Pollutants (µg/m³)`)
        .text(`Sources: ${payload.metadata.attribution}`);

      doc.moveDown(0.8);
      doc.fillColor('#000000').fontSize(13).text('Analytics Summary');
      doc.fontSize(10);
      const s = payload.analyticsSummary;
      doc
        .text(`Locations: ${s.locationCount} | Weather Records: ${s.weatherRecordCount} | Forecast Rows: ${s.forecastCount}`)
        .text(
          `Temperature (°C): min=${s.temperatureC.min ?? 'N/A'}, max=${s.temperatureC.max ?? 'N/A'}, mean=${s.temperatureC.mean ?? 'N/A'}`
        )
        .text(
          `Humidity (%): min=${s.humidityPct.min ?? 'N/A'}, max=${s.humidityPct.max ?? 'N/A'}, mean=${s.humidityPct.mean ?? 'N/A'} | Total Precip: ${s.totalPrecipitationMm ?? 'N/A'} mm`
        )
        .text(`US AQI: min=${s.aqiUs.min ?? 'N/A'}, max=${s.aqiUs.max ?? 'N/A'}, mean=${s.aqiUs.mean ?? 'N/A'}`);

      if (
        payload.locations.length === 0 &&
        payload.weatherRecords.length === 0 &&
        payload.forecasts.length === 0
      ) {
        doc.moveDown(1);
        doc.fontSize(11).text('No matching records found for the specified filters.');
        doc.end();
        return;
      }

      if (payload.locations.length > 0) {
        doc.moveDown(0.8);
        doc.fontSize(12).text('Locations');
        doc.fontSize(9);
        for (const loc of payload.locations.slice(0, 30)) {
          doc.text(
            `• ${loc.name}${loc.country ? `, ${loc.country}` : ''} (${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}) [${loc.timezone}]`
          );
        }
      }

      if (payload.weatherRecords.length > 0) {
        doc.moveDown(0.8);
        doc.fontSize(12).text('Weather & Air-Quality Records');
        doc.fontSize(9);
        for (const rec of payload.weatherRecords.slice(0, 50)) {
          doc.text(
            `• ${rec.observedAt.toISOString()} | ${rec.location.name} | ${rec.recordType} | ` +
              `${rec.temperatureC}°C | Hum: ${rec.humidityPct ?? 'N/A'}% | Wind: ${rec.windSpeedKph ?? 'N/A'} km/h | ` +
              `Precip: ${rec.precipitationMm ?? 'N/A'} mm | AQI: ${rec.aqiUs ?? 'N/A'} | ${rec.conditionText ?? ''} [${rec.dataSource}]`
          );
        }
      }

      if (payload.forecasts.length > 0) {
        doc.moveDown(0.8);
        doc.fontSize(12).text('Five-Day Forecast Snapshots');
        doc.fontSize(9);
        for (const f of payload.forecasts.slice(0, 50)) {
          doc.text(
            `• ${f.forecastDate} | ${f.location.name} | ${f.tempMinC}..${f.tempMaxC}°C | ` +
              `Precip Prob: ${f.precipitationProbMax ?? 'N/A'}% | ${f.conditionSummary ?? ''}`
          );
        }
      }

      doc.end();
    });
  }
}

export const exportService = new ExportService();
