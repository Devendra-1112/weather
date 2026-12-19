import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { ExportService } from '../services/exportService.js';
import { createIsolatedTestDb, type TestDbHandle } from './testHelpers.js';

describe('Phase 4 Weather Export System (JSON, CSV, PDF)', () => {
  let dbHandle: TestDbHandle;
  let locationId: string;

  beforeAll(async () => {
    dbHandle = createIsolatedTestDb('phase4-exports');

    const loc = await dbHandle.prisma.location.create({
      data: {
        name: 'Hyderabad',
        normalizedKey: 'coord:17.3850,78.4867',
        country: 'India',
        countryCode: 'IN',
        admin1: 'Telangana',
        latitude: 17.385,
        longitude: 78.4867,
        timezone: 'Asia/Kolkata',
        elevation: 505,
        isSaved: true,
        isFavorite: true,
      },
    });
    locationId = loc.id;

    await dbHandle.prisma.weatherRecord.create({
      data: {
        locationId,
        recordType: 'LIVE_SNAPSHOT',
        observedAt: new Date('2026-12-06T12:00:00Z'),
        temperatureC: 27.5,
        feelsLikeC: 28.4,
        humidityPct: 58,
        windSpeedKph: 11.2,
        precipitationMm: 0.0,
        uvIndex: 5.5,
        conditionText: 'Clear sky',
        aqiUs: 84,
        aqiEu: 35,
        pm25: 27.8,
        pm10: 42.0,
        dataSource: 'open-meteo-forecast',
      },
    });

    await dbHandle.prisma.forecastSnapshot.create({
      data: {
        locationId,
        forecastDate: '2026-12-07',
        tempMinC: 19.0,
        tempMaxC: 30.2,
        precipitationSumMm: 0.0,
        precipitationProbMax: 10,
        windSpeedMaxKph: 13.0,
        uvIndexMax: 7.0,
        conditionSummary: 'Mainly clear',
        source: 'open-meteo-forecast',
        expiresAt: new Date('2026-12-07T00:00:00Z'),
      },
    });
  });

  afterAll(async () => {
    await dbHandle.cleanup();
  });

  it('exports valid JSON, CSV, and PDF payloads with units, sources, and analytics', async () => {
    const app = createApp({
      exports: new ExportService(dbHandle.prisma),
    });

    // JSON export
    const jsonRes = await request(app).get(
      `/api/v1/exports/weather?format=json&scope=all&locationId=${locationId}`
    );
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');
    expect(jsonRes.headers['content-disposition']).toContain('.json');
    const jsonBody = JSON.parse(jsonRes.text) as {
      metadata: { recordCount: number; units: { temperature: string } };
      analyticsSummary: { temperatureC: { mean: number } };
      weatherRecords: Array<{ temperatureC: number }>;
      forecasts: Array<{ forecastDate: string }>;
    };
    expect(jsonBody.metadata.recordCount).toBe(2);
    expect(jsonBody.metadata.units.temperature).toBe('°C');
    expect(jsonBody.analyticsSummary.temperatureC.mean).toBe(27.5);
    expect(jsonBody.weatherRecords[0]?.temperatureC).toBe(27.5);
    expect(jsonBody.forecasts[0]?.forecastDate).toBe('2026-12-07');
    expect(jsonRes.text).not.toContain('GEMINI_API_KEY');
    expect(jsonRes.text).not.toContain('dev.db');

    // CSV export
    const csvRes = await request(app).get(
      `/api/v1/exports/weather?format=csv&scope=all&locationId=${locationId}`
    );
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('temperature_c');
    expect(csvRes.text).toContain('Hyderabad');
    expect(csvRes.text).toContain('open-meteo-forecast');

    // PDF export (check binary magic bytes %PDF-)
    const pdfRes = await request(app)
      .get(`/api/v1/exports/weather?format=pdf&scope=all&locationId=${locationId}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect((pdfRes.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('handles empty datasets, invalid date ranges, and unknown locations gracefully', async () => {
    const app = createApp({
      exports: new ExportService(dbHandle.prisma),
    });

    // Empty date window returns valid empty JSON/CSV/PDF without crashing
    const emptyJson = await request(app).get(
      '/api/v1/exports/weather?format=json&scope=historical&start_date=2020-01-01&end_date=2020-01-05'
    );
    expect(emptyJson.status).toBe(200);
    const parsed = JSON.parse(emptyJson.text) as { metadata: { isEmpty: boolean; recordCount: number } };
    expect(parsed.metadata.isEmpty).toBe(true);
    expect(parsed.metadata.recordCount).toBe(0);

    const emptyPdf = await request(app)
      .get('/api/v1/exports/weather?format=pdf&scope=historical&start_date=2020-01-01&end_date=2020-01-05')
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(emptyPdf.status).toBe(200);
    expect((emptyPdf.body as Buffer).subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Invalid inverted date range -> 400
    const badRange = await request(app).get(
      '/api/v1/exports/weather?format=csv&start_date=2026-12-10&end_date=2026-12-01'
    );
    expect(badRange.status).toBe(400);

    // Unknown locationId -> 404
    const badLoc = await request(app).get(
      '/api/v1/exports/weather?format=json&locationId=00000000-0000-4000-8000-000000000000'
    );
    expect(badLoc.status).toBe(404);
  });
});
