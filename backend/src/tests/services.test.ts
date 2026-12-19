import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AirQualityService } from '../services/airQualityService.js';
import { GeocodingService } from '../services/geocodingService.js';
import { GoogleMapsService } from '../services/googleMapsService.js';
import { OpenMeteoService } from '../services/openMeteoService.js';
import { YouTubeService } from '../services/youtubeService.js';
import { AppError } from '../utils/appError.js';
import { createIsolatedTestDb, MockHttpTransport, type TestDbHandle } from './testHelpers.js';

describe('Phase 3 API services (mocked transport + isolated SQLite)', () => {
  let dbHandle: TestDbHandle;

  beforeAll(() => {
    dbHandle = createIsolatedTestDb('phase3-services');
  });

  afterAll(async () => {
    await dbHandle.cleanup();
  });

  it('retrieves current weather, persists SQLite Location & WeatherRecord, serves cache HIT, and supports stale fallback', async () => {
    const transport = new MockHttpTransport();
    let shouldFail = false;

    transport.onRequest((_m, url) => {
      if (!url.includes('forecast')) return undefined;
      if (shouldFail) {
        throw new AppError('Upstream down', 502, 'UPSTREAM_UNAVAILABLE');
      }
      return {
        latitude: 16.5,
        longitude: 80.625,
        elevation: 21,
        timezone: 'Asia/Kolkata',
        current: {
          time: '2026-12-06T12:00',
          temperature_2m: 29.4,
          apparent_temperature: 31.2,
          relative_humidity_2m: 62,
          precipitation: 0,
          wind_speed_10m: 11.5,
          wind_direction_10m: 140,
          weather_code: 1,
        },
        hourly: {
          time: ['2026-12-06T12:00', '2026-12-06T13:00'],
          temperature_2m: [29.4, 30.1],
          apparent_temperature: [31.2, 31.8],
          relative_humidity_2m: [62, 58],
          precipitation: [0, 0],
          wind_speed_10m: [11.5, 12.0],
          wind_direction_10m: [140, 145],
          weather_code: [1, 2],
          uv_index: [6.5, 7.1],
        },
        daily: {
          time: ['2026-12-06'],
          uv_index_max: [7.5],
          sunrise: ['2026-12-06T06:22'],
          sunset: ['2026-12-06T17:38'],
        },
      };
    });

    const service = new OpenMeteoService(transport, dbHandle.prisma, 900, 86400);

    // 1. Fresh cache MISS
    const first = await service.getCurrentWeather({
      latitude: 16.5062,
      longitude: 80.648,
      locationName: 'Vijayawada',
    });
    expect(first.current.temperatureC).toBe(29.4);
    expect(first.current.weatherDescription).toBe('Mainly clear');
    expect(first.current.uvIndex).toBe(6.5);
    expect(first.freshness.cacheStatus).toBe('MISS');
    expect(first.freshness.isCached).toBe(false);

    // Verify Location + WeatherRecord persisted in SQLite
    const records = await dbHandle.prisma.weatherRecord.findMany();
    expect(records.length).toBeGreaterThanOrEqual(1);

    // 2. Cache HIT without hitting upstream transport again
    const second = await service.getCurrentWeather({
      latitude: 16.5062,
      longitude: 80.648,
    });
    expect(second.freshness.cacheStatus).toBe('HIT');
    expect(second.freshness.isCached).toBe(true);
    expect(second.freshness.isStale).toBe(false);
    expect(second.freshness.retrievedAt).toBe(first.freshness.retrievedAt);
    expect(transport.calls.length).toBe(1);

    // 3. Force expiry in DB and trigger upstream failure -> STALE_FALLBACK
    await dbHandle.prisma.apiCacheEntry.updateMany({
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    shouldFail = true;

    const stale = await service.getCurrentWeather({
      latitude: 16.5062,
      longitude: 80.648,
    });
    expect(stale.freshness.cacheStatus).toBe('STALE_FALLBACK');
    expect(stale.freshness.isCached).toBe(true);
    expect(stale.freshness.isStale).toBe(true);
    expect(stale.freshness.staleReason).toContain('Upstream down');
    expect(stale.current.temperatureC).toBe(29.4);
  });

  it('retrieves 5-day forecast and historical reanalysis with humidity aggregation and lag disclosure', async () => {
    const transport = new MockHttpTransport();
    transport
      .onRequest((_m, url) => {
        if (!url.includes('forecast')) return undefined;
        return {
          latitude: 17.38,
          longitude: 78.48,
          timezone: 'Asia/Kolkata',
          daily: {
            time: ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'],
            weather_code: [0, 1, 2, 61, 3],
            temperature_2m_max: [30, 31, 29, 27, 28],
            temperature_2m_min: [18, 19, 18, 17, 17],
            precipitation_sum: [0, 0, 0.2, 6.4, 0],
            precipitation_probability_max: [5, 10, 25, 80, 15],
            wind_speed_10m_max: [12, 14, 15, 20, 11],
            uv_index_max: [7, 7, 6, 4, 6],
            sunrise: ['06:30', '06:31', '06:31', '06:32', '06:32'],
            sunset: ['17:42', '17:42', '17:43', '17:43', '17:44'],
          },
          hourly: {
            time: ['2026-12-06T00:00'],
            temperature_2m: [20],
          },
        };
      })
      .onRequest((_m, url) => {
        if (!url.includes('archive')) return undefined;
        return {
          latitude: 12.97,
          longitude: 77.59,
          timezone: 'Asia/Kolkata',
          daily: {
            time: ['2025-01-01', '2025-01-02'],
            weather_code: [1, null],
            temperature_2m_max: [27.5, null],
            temperature_2m_min: [16.2, null],
            temperature_2m_mean: [21.8, null],
            precipitation_sum: [0, null],
            wind_speed_10m_max: [14.0, null],
          },
          hourly: {
            time: ['2025-01-01T00:00', '2025-01-01T12:00', '2025-01-02T00:00'],
            relative_humidity_2m: [80, 50, null],
          },
        };
      });

    const service = new OpenMeteoService(transport, dbHandle.prisma, 900, 86400);

    const forecast = await service.getFiveDayForecast({
      latitude: 17.385,
      longitude: 78.4867,
      locationName: 'Hyderabad',
    });
    expect(forecast.daily).toHaveLength(5);
    expect(forecast.daily[3]?.weatherDescription).toBe('Slight rain');

    const snapshotCount = await dbHandle.prisma.forecastSnapshot.count();
    expect(snapshotCount).toBe(5);

    const historical = await service.getHistoricalWeather({
      latitude: 12.9716,
      longitude: 77.5946,
      start_date: '2025-01-01',
      end_date: '2025-01-02',
      locationName: 'Bengaluru',
    });
    expect(historical.daily[0]?.relativeHumidityMeanPct).toBe(65);
    expect(historical.daily[1]?.relativeHumidityMeanPct).toBeNull();
    expect(historical.dataQuality.dataType).toBe('historical_reanalysis');
    expect(historical.dataQuality.isLiveObservation).toBe(false);
    expect(historical.dataQuality.partialCoverage).toBe(true);
    expect(historical.dataQuality.missingDaysCount).toBe(1);
  });

  it('flags ambiguous geocoding matches and handles missing pollutant values in AirQualityService', async () => {
    const transport = new MockHttpTransport();
    transport
      .onRequest((_m, url) => {
        if (!url.includes('geocoding')) return undefined;
        return {
          results: [
            {
              id: 1,
              name: 'Hyderabad',
              latitude: 17.384,
              longitude: 78.4564,
              country: 'India',
              country_code: 'IN',
              admin1: 'Telangana',
              timezone: 'Asia/Kolkata',
            },
            {
              id: 2,
              name: 'Hyderabad',
              latitude: 25.3969,
              longitude: 68.3772,
              country: 'Pakistan',
              country_code: 'PK',
              admin1: 'Sindh',
              timezone: 'Asia/Karachi',
            },
          ],
        };
      })
      .onRequest((_m, url) => {
        if (!url.includes('air-quality')) return undefined;
        return {
          latitude: 16.5,
          longitude: 80.6,
          timezone: 'Asia/Kolkata',
          current: {
            time: '2026-12-06T18:00',
            us_aqi: 82,
            european_aqi: 34,
            pm2_5: 26.4,
            pm10: 45.1,
            carbon_monoxide: null,
            nitrogen_dioxide: 12.2,
            sulphur_dioxide: null,
            ozone: 58.0,
          },
          hourly: {
            time: ['2026-12-06T18:00'],
            us_aqi: [82],
          },
        };
      });

    const maps = new GoogleMapsService(transport, dbHandle.prisma, '');
    const geo = new GeocodingService(transport, dbHandle.prisma, maps, 900);

    const searchRes = await geo.searchLocations({ q: 'Hyderabad' });
    expect(searchRes.ambiguous).toBe(true);
    expect(searchRes.requiresDisambiguation).toBe(true);
    expect(searchRes.results).toHaveLength(2);

    const coordRes = await geo.searchLocations({ q: '16.5062, 80.6480' });
    expect(coordRes.ambiguous).toBe(false);
    expect(coordRes.results[0]?.source).toBe('coordinates-input');

    const aqiService = new AirQualityService(transport, dbHandle.prisma, 900);
    const aqi = await aqiService.getAirQuality({ latitude: 16.5062, longitude: 80.648 });
    expect(aqi.current.usAqiCategory).toBe('Moderate');
    expect(aqi.current.europeanAqiCategory).toBe('Fair');
    expect(aqi.current.missingPollutants).toEqual(['carbon_monoxide', 'sulphur_dioxide']);

    // Failure resilience check
    const failingAqi = new AirQualityService(new MockHttpTransport(), dbHandle.prisma, 900);
    const safeRes = await failingAqi.getAirQualitySafe({ latitude: 10, longitude: 10 });
    expect(safeRes.available).toBe(false);
  });

  it('handles missing keys and caching cleanly for Google Maps and YouTube services', async () => {
    const emptyTransport = new MockHttpTransport();
    const mapsNoKey = new GoogleMapsService(emptyTransport, dbHandle.prisma, '');
    const previewNoKey = await mapsNoKey.getMapPreview({
      latitude: 16.5062,
      longitude: 80.648,
      location: 'Vijayawada',
    });
    expect(previewNoKey.googleMapsConfigured).toBe(false);
    expect(previewNoKey.provider).toBe('openstreetmap-fallback');
    expect(previewNoKey.staticMapProxyPath).toBeNull();
    await expect(
      mapsNoKey.getStaticMapImage({ latitude: 16.5062, longitude: 80.648, zoom: 12 })
    ).rejects.toMatchObject({ statusCode: 503, code: 'GOOGLE_MAPS_NOT_CONFIGURED' });

    const ytNoKey = new YouTubeService(emptyTransport, dbHandle.prisma, '');
    const ytMissingRes = await ytNoKey.searchLocationVideos({ location: 'Vijayawada' });
    expect(ytMissingRes.available).toBe(false);
    expect(ytMissingRes.status).toBe('unavailable_missing_key');
    expect(ytMissingRes.videos).toEqual([]);

    // Configured YouTube with mock API + SQLite caching
    const ytTransport = new MockHttpTransport().onRequest((_m, url) => {
      if (!url.includes('youtube')) return undefined;
      return {
        items: [
          {
            id: { videoId: 'abc123xyz' },
            snippet: {
              title: 'Vijayawada Travel Guide',
              channelTitle: 'Travel Explorer',
              description: 'City overview',
              publishedAt: '2025-05-01T00:00:00Z',
              thumbnails: { high: { url: 'https://i.ytimg.com/vi/abc123xyz/hqdefault.jpg' } },
            },
          },
        ],
      };
    });

    const ytWithKey = new YouTubeService(ytTransport, dbHandle.prisma, 'FAKE_TEST_KEY_NOT_REAL', 86400);
    const firstYt = await ytWithKey.searchLocationVideos({ location: 'Vijayawada', maxResults: 3 });
    expect(firstYt.available).toBe(true);
    expect(firstYt.videos).toHaveLength(1);
    expect(firstYt.videos[0]?.videoId).toBe('abc123xyz');
    expect(firstYt.freshness.cacheStatus).toBe('MISS');

    const cachedYt = await ytWithKey.searchLocationVideos({ location: 'Vijayawada', maxResults: 3 });
    expect(cachedYt.freshness.cacheStatus).toBe('HIT');
    expect(ytTransport.calls.length).toBe(1);

    // Quota exceeded when uncached returns structured status without throwing
    const quotaTransport = new MockHttpTransport().onRequest(() => {
      throw new AppError('Quota exceeded', 400, 'UPSTREAM_HTTP_ERROR', { upstreamStatus: 403 });
    });
    const ytQuota = new YouTubeService(quotaTransport, dbHandle.prisma, 'FAKE_TEST_KEY_NOT_REAL', 86400);
    const quotaRes = await ytQuota.searchLocationVideos({ location: 'UncachedCity', maxResults: 2 });
    expect(quotaRes.available).toBe(false);
    expect(quotaRes.status).toBe('quota_exceeded');
    expect(quotaRes.videos).toEqual([]);
  });
});
