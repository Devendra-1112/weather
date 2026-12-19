import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { AirQualityService } from '../services/airQualityService.js';
import { GeocodingService } from '../services/geocodingService.js';
import { GoogleMapsService } from '../services/googleMapsService.js';
import { LocationCrudService } from '../services/locationCrudService.js';
import { OpenMeteoService } from '../services/openMeteoService.js';
import { PreferenceService } from '../services/preferenceService.js';
import { WeatherRecordService } from '../services/weatherRecordService.js';
import { YouTubeService } from '../services/youtubeService.js';
import { createIsolatedTestDb, MockHttpTransport, type TestDbHandle } from './testHelpers.js';

describe('Phase 4 Backend CRUD operations', () => {
  let dbHandle: TestDbHandle;

  beforeAll(() => {
    dbHandle = createIsolatedTestDb('phase4-crud');
  });

  afterAll(async () => {
    await dbHandle.cleanup();
  });

  function createCrudTestApp() {
    const transport = new MockHttpTransport()
      .onRequest((_m, url) => {
        if (url.includes('air-quality')) {
          return {
            latitude: 16.5062,
            longitude: 80.648,
            timezone: 'Asia/Kolkata',
            current: {
              time: '2026-12-06T19:00',
              us_aqi: 92,
              european_aqi: 38,
              pm2_5: 31.2,
              pm10: 44.8,
              carbon_monoxide: 260,
              nitrogen_dioxide: 14.0,
              sulphur_dioxide: 5.1,
              ozone: 48.0,
            },
            hourly: { time: ['2026-12-06T19:00'], us_aqi: [92] },
          };
        }
        if (url.includes('archive')) {
          return {
            latitude: 12.9716,
            longitude: 77.5946,
            timezone: 'Asia/Kolkata',
            daily: {
              time: ['2025-11-10', '2025-11-11'],
              weather_code: [0, 2],
              temperature_2m_max: [28.4, 27.9],
              temperature_2m_min: [17.1, 16.8],
              temperature_2m_mean: [22.3, 22.0],
              precipitation_sum: [0.0, 1.2],
              wind_speed_10m_max: [12.5, 14.2],
            },
            hourly: {
              time: ['2025-11-10T12:00', '2025-11-11T12:00'],
              relative_humidity_2m: [58, 66],
            },
          };
        }
        if (url.includes('forecast')) {
          return {
            latitude: 16.5062,
            longitude: 80.648,
            timezone: 'Asia/Kolkata',
            current: {
              time: '2026-12-06T19:00',
              temperature_2m: 26.8,
              apparent_temperature: 28.1,
              relative_humidity_2m: 68,
              precipitation: 0,
              wind_speed_10m: 8.5,
              wind_direction_10m: 110,
              weather_code: 1,
            },
            hourly: {
              time: ['2026-12-06T19:00'],
              temperature_2m: [26.8],
              uv_index: [0],
            },
            daily: {
              time: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'],
              weather_code: [1, 0, 2, 61, 1],
              temperature_2m_max: [31, 32, 30, 28, 31],
              temperature_2m_min: [21, 21, 20, 20, 21],
              precipitation_sum: [0, 0, 0.4, 5.2, 0],
              precipitation_probability_max: [10, 5, 25, 70, 10],
              wind_speed_10m_max: [12, 11, 13, 18, 12],
              uv_index_max: [7, 7, 6, 5, 7],
              sunrise: ['06:20', '06:21', '06:21', '06:22', '06:22'],
              sunset: ['17:38', '17:38', '17:39', '17:39', '17:40'],
            },
          };
        }
        return undefined;
      });

    const openMeteo = new OpenMeteoService(transport, dbHandle.prisma, 900, 86400);
    const aqi = new AirQualityService(transport, dbHandle.prisma, 900);
    const maps = new GoogleMapsService(transport, dbHandle.prisma, '');
    const weatherRecords = new WeatherRecordService(dbHandle.prisma, openMeteo, aqi);

    return createApp({
      openMeteo,
      geocoding: new GeocodingService(transport, dbHandle.prisma, maps, 900),
      airQuality: aqi,
      googleMaps: maps,
      youtube: new YouTubeService(transport, dbHandle.prisma, ''),
      locationCrud: new LocationCrudService(dbHandle.prisma),
      weatherRecords,
      preferences: new PreferenceService(dbHandle.prisma),
    });
  }

  it('performs full CRUD for saved locations with duplicate prevention, filtering, and preferences', async () => {
    const app = createCrudTestApp();

    // Create location
    const createRes = await request(app).post('/api/v1/locations').send({
      name: 'Vijayawada',
      latitude: 16.5062,
      longitude: 80.648,
      country: 'India',
      countryCode: 'in',
      admin1: 'Andhra Pradesh',
      timezone: 'Asia/Kolkata',
      isFavorite: true,
      customLabel: 'Home City',
      notes: 'Primary assessment city',
    });
    expect(createRes.status).toBe(201);
    const locationId = createRes.body.data.id as string;
    expect(createRes.body.data.countryCode).toBe('IN');
    expect(createRes.body.data.isFavorite).toBe(true);

    // Prevent accidental duplicate at same coordinates
    const dupRes = await request(app).post('/api/v1/locations').send({
      name: 'Vijayawada Duplicate',
      latitude: 16.5062,
      longitude: 80.648,
      timezone: 'Asia/Kolkata',
    });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_LOCATION');

    // List with filtering & pagination
    const listRes = await request(app).get(
      '/api/v1/locations?isFavorite=true&search=Vijay&page=1&limit=10&sortBy=name&sortOrder=asc'
    );
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.pagination.total).toBe(1);

    // Get by ID
    const getRes = await request(app).get(`/api/v1/locations/${locationId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.customLabel).toBe('Home City');

    // Update preferences on location
    const updateRes = await request(app).put(`/api/v1/locations/${locationId}`).send({
      preferredUnits: 'imperial',
      notes: 'Updated notes',
    });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.preferredUnits).toBe('imperial');

    // Global preferences CRUD
    const prefUpdate = await request(app).put('/api/v1/preferences').send({
      temperatureUnit: 'celsius',
      autoRefreshIntervalMs: 900000,
      defaultLocationId: locationId,
    });
    expect(prefUpdate.status).toBe(200);
    expect(prefUpdate.body.data.defaultLocationId).toBe(locationId);

    const prefGet = await request(app).get('/api/v1/preferences');
    expect(prefGet.status).toBe(200);
    expect(prefGet.body.data.autoRefreshIntervalMs).toBe(900000);

    // Delete location
    const delRes = await request(app).delete(`/api/v1/locations/${locationId}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deletedId).toBe(locationId);

    const afterDel = await request(app).get(`/api/v1/locations/${locationId}`);
    expect(afterDel.status).toBe(404);
  });

  it('performs full CRUD for live/historical weather records, forecast records, and query history', async () => {
    const app = createCrudTestApp();

    // 1. Capture LIVE_SNAPSHOT weather record (fetches real Open-Meteo + AQI via mocked transport)
    const liveCreate = await request(app).post('/api/v1/weather/records').send({
      latitude: 16.5062,
      longitude: 80.648,
      locationName: 'Vijayawada',
      recordType: 'LIVE_SNAPSHOT',
      includeAirQuality: true,
      notes: 'Evening snapshot',
    });
    expect(liveCreate.status).toBe(201);
    const liveId = liveCreate.body.data.id as string;
    const locationId = liveCreate.body.data.locationId as string;
    expect(liveCreate.body.data.temperatureC).toBe(26.8);
    expect(liveCreate.body.data.aqiUs).toBe(92);

    // 2. Capture HISTORICAL_QUERY weather records
    const histCreate = await request(app).post('/api/v1/weather/records').send({
      latitude: 12.9716,
      longitude: 77.5946,
      locationName: 'Bengaluru',
      recordType: 'HISTORICAL_QUERY',
      start_date: '2025-11-10',
      end_date: '2025-11-11',
      notes: 'Historical study',
    });
    expect(histCreate.status).toBe(201);
    expect(Array.isArray(histCreate.body.data)).toBe(true);
    expect(histCreate.body.data).toHaveLength(2);

    // 3. Filter & sort weather records
    const listRecords = await request(app).get(
      `/api/v1/weather/records?locationId=${locationId}&recordType=LIVE_SNAPSHOT&sortBy=temperatureC&sortOrder=desc`
    );
    expect(listRecords.status).toBe(200);
    expect(listRecords.body.data.items.length).toBeGreaterThanOrEqual(1);

    // 4. Read, Update, Delete single weather record
    const getOne = await request(app).get(`/api/v1/weather/records/${liveId}`);
    expect(getOne.status).toBe(200);
    expect(getOne.body.data.notes).toBe('Evening snapshot');

    const updOne = await request(app).patch(`/api/v1/weather/records/${liveId}`).send({
      notes: 'Verified evening reading',
    });
    expect(updOne.status).toBe(200);
    expect(updOne.body.data.notes).toBe('Verified evening reading');

    const delOne = await request(app).delete(`/api/v1/weather/records/${liveId}`);
    expect(delOne.status).toBe(200);
    expect((await request(app).get(`/api/v1/weather/records/${liveId}`)).status).toBe(404);

    // 5. Forecast snapshot records CRUD
    const syncFc = await request(app).post('/api/v1/weather/forecasts/records').send({
      locationId,
      refresh: true,
    });
    expect(syncFc.status).toBe(201);
    expect(syncFc.body.data.snapshots).toHaveLength(5);
    const fcId = syncFc.body.data.snapshots[0].id as string;

    const listFc = await request(app).get(
      `/api/v1/weather/forecasts/records?locationId=${locationId}&page=1&limit=5`
    );
    expect(listFc.status).toBe(200);
    expect(listFc.body.data.items).toHaveLength(5);

    const updFc = await request(app).put(`/api/v1/weather/forecasts/records/${fcId}`).send({
      conditionSummary: 'Verified clear morning',
    });
    expect(updFc.status).toBe(200);
    expect(updFc.body.data.conditionSummary).toBe('Verified clear morning');

    const delFc = await request(app).delete(`/api/v1/weather/forecasts/records/${fcId}`);
    expect(delFc.status).toBe(200);

    // 6. Query history automatic logging & deletion
    await request(app).get('/api/v1/weather/current?latitude=16.5062&longitude=80.648');
    await new Promise((r) => setTimeout(r, 50));
    const qHist = await request(app).get('/api/v1/weather/history-queries?queryType=CURRENT');
    expect(qHist.status).toBe(200);
    expect(qHist.body.data.items.length).toBeGreaterThanOrEqual(1);
    const qId = qHist.body.data.items[0].id as string;
    const delQ = await request(app).delete(`/api/v1/weather/history-queries/${qId}`);
    expect(delQ.status).toBe(200);
  });
});
