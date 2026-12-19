import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { AirQualityService } from '../services/airQualityService.js';
import { GeocodingService } from '../services/geocodingService.js';
import { GoogleMapsService } from '../services/googleMapsService.js';
import { OpenMeteoService } from '../services/openMeteoService.js';
import { WeatherApiService } from '../services/weatherApiService.js';
import { WeatherRecordService } from '../services/weatherRecordService.js';
import { YouTubeService } from '../services/youtubeService.js';
import { createIsolatedTestDb, MockHttpTransport, type TestDbHandle } from './testHelpers.js';

describe('Phase 3 REST route integration tests', () => {
  let dbHandle: TestDbHandle;

  beforeAll(() => {
    dbHandle = createIsolatedTestDb('phase3-routes');
  });

  afterAll(async () => {
    await dbHandle.cleanup();
  });

  function buildTestApp() {
    const transport = new MockHttpTransport()
      .onRequest((_m, url) => {
        if (url.includes('geocoding')) {
          return {
            results: [
              {
                id: 1269843,
                name: 'Hyderabad',
                latitude: 17.38405,
                longitude: 78.45636,
                country: 'India',
                country_code: 'IN',
                admin1: 'Telangana',
                timezone: 'Asia/Kolkata',
                elevation: 536,
              },
            ],
          };
        }
        if (url.includes('air-quality')) {
          return {
            latitude: 16.5,
            longitude: 80.6,
            timezone: 'Asia/Kolkata',
            current: {
              time: '2026-12-06T18:00',
              us_aqi: 70,
              european_aqi: 28,
              pm2_5: 20.1,
              pm10: 33.4,
              carbon_monoxide: 240,
              nitrogen_dioxide: 10,
              sulphur_dioxide: 4,
              ozone: 55,
            },
            hourly: { time: ['2026-12-06T18:00'], us_aqi: [70] },
          };
        }
        if (url.includes('archive')) {
          return {
            latitude: 12.97,
            longitude: 77.59,
            timezone: 'Asia/Kolkata',
            daily: {
              time: ['2025-01-01'],
              weather_code: [0],
              temperature_2m_max: [28.0],
              temperature_2m_min: [15.5],
              temperature_2m_mean: [21.2],
              precipitation_sum: [0.0],
              wind_speed_10m_max: [11.0],
            },
            hourly: {
              time: ['2025-01-01T12:00'],
              relative_humidity_2m: [55],
            },
          };
        }
        if (url.includes('forecast')) {
          return {
            latitude: 16.5,
            longitude: 80.6,
            timezone: 'Asia/Kolkata',
            current: {
              time: '2026-12-06T12:00',
              temperature_2m: 30.2,
              apparent_temperature: 32.0,
              relative_humidity_2m: 60,
              precipitation: 0,
              wind_speed_10m: 9.0,
              wind_direction_10m: 120,
              weather_code: 0,
            },
            hourly: {
              time: ['2026-12-06T12:00'],
              temperature_2m: [30.2],
              uv_index: [6.0],
            },
            daily: {
              time: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'],
              weather_code: [0, 1, 2, 3, 0],
              temperature_2m_max: [31, 31, 30, 29, 30],
              temperature_2m_min: [20, 20, 19, 19, 19],
              precipitation_sum: [0, 0, 0, 1.2, 0],
              precipitation_probability_max: [0, 10, 15, 45, 5],
              wind_speed_10m_max: [10, 12, 11, 15, 10],
              uv_index_max: [7, 7, 6, 5, 7],
              sunrise: ['06:20', '06:21', '06:21', '06:22', '06:22'],
              sunset: ['17:38', '17:38', '17:39', '17:39', '17:40'],
            },
          };
        }
        if (url.includes('weatherapi.com')) {
          return {
            location: {
              name: 'Vijayawada',
              region: 'Andhra Pradesh',
              country: 'India',
              lat: 16.51,
              lon: 80.65,
              tz_id: 'Asia/Kolkata',
            },
            current: {
              last_updated: '2026-12-10 17:30',
              temp_c: 29.8,
              feelslike_c: 31.5,
              humidity: 62,
              precip_mm: 0.0,
              wind_kph: 10.4,
              gust_kph: 16.2,
              wind_degree: 125,
              wind_dir: 'SE',
              pressure_mb: 1013.0,
              cloud: 25,
              vis_km: 10.0,
              uv: 5.0,
              condition: { text: 'Partly cloudy' },
              air_quality: { pm2_5: 22.4, pm10: 38.0, 'us-epa-index': 2, 'gb-defra-index': 3 },
            },
          };
        }
        return undefined;
      });

    const maps = new GoogleMapsService(transport, dbHandle.prisma, '');
    const openMeteo = new OpenMeteoService(transport, dbHandle.prisma, 900, 86400);
    const aqi = new AirQualityService(transport, dbHandle.prisma, 900);
    return createApp({
      openMeteo,
      geocoding: new GeocodingService(transport, dbHandle.prisma, maps, 900),
      airQuality: aqi,
      googleMaps: maps,
      youtube: new YouTubeService(transport, dbHandle.prisma, ''),
      weatherApi: new WeatherApiService(
        transport,
        dbHandle.prisma,
        'mock-weatherapi-secret',
        'https://api.weatherapi.com/v1/current.json',
        900
      ),
      weatherRecords: new WeatherRecordService(dbHandle.prisma, openMeteo, aqi),
    });
  }

  it('serves all Phase 3 endpoints and enforces Zod validation errors cleanly', async () => {
    const app = buildTestApp();

    const badSearch = await request(app).get('/api/v1/locations/search?q=a');
    expect(badSearch.status).toBe(400);
    expect(badSearch.body.error.code).toBe('VALIDATION_ERROR');

    const okSearch = await request(app).get('/api/v1/locations/search?q=Hyderabad');
    expect(okSearch.status).toBe(200);
    expect(okSearch.body.data.results[0].country).toBe('India');

    const badCoords = await request(app).get('/api/v1/weather/current?latitude=120&longitude=80');
    expect(badCoords.status).toBe(400);

    const okCurrent = await request(app).get(
      '/api/v1/weather/current?latitude=16.5062&longitude=80.648'
    );
    expect(okCurrent.status).toBe(200);
    expect(okCurrent.body.data.current.temperatureC).toBe(30.2);

    const okForecast = await request(app).get(
      '/api/v1/weather/forecast?latitude=16.5062&longitude=80.648'
    );
    expect(okForecast.status).toBe(200);
    expect(okForecast.body.data.daily).toHaveLength(5);

    const badHist = await request(app).get(
      '/api/v1/weather/historical?latitude=12.97&longitude=77.59&start_date=2025-01-10&end_date=2025-01-01'
    );
    expect(badHist.status).toBe(400);

    const okHist = await request(app).get(
      '/api/v1/weather/historical?latitude=12.9716&longitude=77.5946&start_date=2025-01-01&end_date=2025-01-01'
    );
    expect(okHist.status).toBe(200);
    expect(okHist.body.data.dataQuality.isLiveObservation).toBe(false);

    const okAqi = await request(app).get(
      '/api/v1/weather/air-quality?latitude=16.5062&longitude=80.648'
    );
    expect(okAqi.status).toBe(200);
    expect(okAqi.body.data.current.usAqi).toBe(70);

    const mapPreview = await request(app).get(
      '/api/v1/locations/map-preview?latitude=16.5062&longitude=80.648'
    );
    expect(mapPreview.status).toBe(200);
    expect(mapPreview.body.data.provider).toBe('openstreetmap-fallback');

    const mapImg = await request(app).get(
      '/api/v1/locations/map-image?latitude=16.5062&longitude=80.648'
    );
    expect(mapImg.status).toBe(503);
    expect(mapImg.body.error.code).toBe('GOOGLE_MAPS_NOT_CONFIGURED');

    const ytRes = await request(app).get('/api/v1/media/youtube?location=Vijayawada');
    expect(ytRes.status).toBe(200);
    expect(ytRes.body.data.status).toBe('unavailable_missing_key');
    expect(ytRes.body.data.videos).toEqual([]);

    const secFirst = await request(app).get(
      '/api/v1/weather/secondary?latitude=16.5062&longitude=80.648&locationName=Vijayawada'
    );
    expect(secFirst.status).toBe(200);
    expect(secFirst.body.data.available).toBe(true);
    expect(secFirst.body.data.provider).toBe('weatherapi.com');
    expect(secFirst.body.data.observation.pressureMb).toBe(1013);
    expect(secFirst.body.data.observation.windGustKph).toBe(16.2);
    expect(secFirst.body.data.freshness.cacheStatus).toBe('MISS');

    const secCached = await request(app).get(
      '/api/v1/weather/secondary?latitude=16.5062&longitude=80.648&locationName=Vijayawada'
    );
    expect(secCached.status).toBe(200);
    expect(secCached.body.data.freshness.cacheStatus).toBe('HIT');

    const noKeySvc = new WeatherApiService(new MockHttpTransport(), dbHandle.prisma, '');
    const missingKeyRes = await noKeySvc.getCurrentObservation({ latitude: 16.5, longitude: 80.6 });
    expect(missingKeyRes.available).toBe(false);
    expect(missingKeyRes.status).toBe('unavailable_missing_key');
  });
});
