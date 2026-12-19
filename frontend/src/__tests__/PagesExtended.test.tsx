import { QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  compassDirection,
  convertPrecipitation,
  convertTemperature,
  convertWindSpeed,
  formatTemperature,
} from '../utils/formatters';

vi.mock('../services/apiClient', () => ({
  apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() },
  fetchSystemHealth: vi.fn().mockResolvedValue({
    success: true,
    services: {
      backend: {
        status: 'healthy',
        database: 'connected',
        integrations: { openMeteo: 'ready', weatherApiConfigured: true },
      },
      mlService: { status: 'ready', ai: { active_mode: 'gemini_api' }, ml: { models_loaded: [] } },
    },
    timestamp: '2026-12-07T06:00:00Z',
  }),
}));

vi.mock('../services/weatherApi', () => ({
  searchLocations: vi.fn(),
  getMapPreview: vi.fn().mockResolvedValue({
    provider: 'openstreetmap-fallback',
    googleMapsConfigured: false,
    fallbackReason: 'OSM fallback',
    location: { label: 'New Delhi', formattedAddress: null, placeId: null, latitude: 28.6, longitude: 77.2, zoom: 11 },
    staticMapProxyPath: null,
    leaflet: { tileUrlTemplate: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OSM', center: { latitude: 28.6, longitude: 77.2 }, zoom: 11 },
    externalLinks: { openStreetMapUrl: 'https://osm.org', googleMapsWebUrl: 'https://maps.google.com' },
    retrievedAt: '2026-12-07T06:00:00Z',
    isCached: false,
  }),
  getCurrentWeather: vi.fn().mockResolvedValue({
    location: { id: '1', name: 'New Delhi', latitude: 28.6, longitude: 77.2, timezone: 'Asia/Kolkata', elevation: 216 },
    current: {
      observedAt: '2026-12-07T06:00:00Z',
      temperatureC: 22.0,
      apparentTemperatureC: 21.0,
      relativeHumidityPct: 50,
      precipitationMm: 1.2,
      windSpeedKph: 10.0,
      windDirectionDeg: 180,
      uvIndex: 3.0,
      uvIndexMaxToday: 5.0,
      sunrise: '2026-12-07T01:30:00Z',
      sunset: '2026-12-07T12:00:00Z',
      weatherCode: 0,
      weatherDescription: 'Clear sky',
      weatherCategory: 'Clear',
    },
    hourlyNext24h: [],
    units: {},
    freshness: { cacheStatus: 'MISS', isCached: false, isStale: false, retrievedAt: '2026-12-07T06:00:00Z', servedAt: '2026-12-07T06:00:00Z', cacheExpiresAt: '2026-12-07T06:15:00Z', observationTime: null, source: 'open-meteo' },
  }),
  getFiveDayForecast: vi.fn().mockResolvedValue({
    location: { id: '1', name: 'New Delhi', latitude: 28.6, longitude: 77.2, timezone: 'Asia/Kolkata', elevation: 216 },
    daily: [
      { date: '2026-12-08', temperatureMaxC: 26.0, temperatureMinC: 12.0, precipitationSumMm: 0.4, precipitationProbabilityMaxPct: 20, windSpeedMaxKph: 14, uvIndexMax: 6.0, sunrise: '06:59', sunset: '17:25', weatherCode: 2, weatherDescription: 'Partly cloudy', weatherCategory: 'Cloudy' },
    ],
    hourly: [],
    units: {},
    freshness: { cacheStatus: 'HIT', isCached: true, isStale: false, retrievedAt: '2026-12-07T06:00:00Z', servedAt: '2026-12-07T06:00:00Z', cacheExpiresAt: '2026-12-07T06:15:00Z', observationTime: null, source: 'open-meteo' },
  }),
  getHistoricalWeather: vi.fn().mockResolvedValue({
    location: { id: '1', name: 'New Delhi', latitude: 28.6, longitude: 77.2, timezone: 'Asia/Kolkata', elevation: 216 },
    dateRange: { startDate: '2026-11-01', endDate: '2026-11-10' },
    daily: [
      { date: '2026-11-01', temperatureMaxC: 29, temperatureMinC: 15, temperatureMeanC: 22, precipitationSumMm: 0, windSpeedMaxKph: 8, relativeHumidityMeanPct: 48, weatherCode: 0, weatherDescription: 'Clear sky' },
    ],
    hourlyCount: 24,
    dataQuality: { dataType: 'historical_reanalysis', isLiveObservation: false, availableDaysCount: 1, missingDaysCount: 0, partialCoverage: false, reanalysisLagNote: '2-day lag' },
    units: {},
    freshness: { cacheStatus: 'MISS', isCached: false, isStale: false, retrievedAt: '2026-12-07T06:00:00Z', servedAt: '2026-12-07T06:00:00Z', cacheExpiresAt: '2026-12-07T06:15:00Z', observationTime: null, source: 'open-meteo-archive' },
  }),
  getAirQuality: vi.fn().mockResolvedValue({ available: false, location: { id: '1', name: 'New Delhi', latitude: 28.6, longitude: 77.2, timezone: 'Asia/Kolkata' }, current: { observedAt: null, usAqi: null, usAqiCategory: 'Unknown', europeanAqi: null, europeanAqiCategory: 'Unknown', pollutants: { pm2_5: null, pm10: null, carbon_monoxide: null, nitrogen_dioxide: null, sulphur_dioxide: null, ozone: null }, availablePollutants: [], missingPollutants: [] }, hourlyNext24h: [], units: {}, freshness: { cacheStatus: 'MISS', isCached: false, isStale: false, retrievedAt: '2026-12-07T06:00:00Z', servedAt: '2026-12-07T06:00:00Z', cacheExpiresAt: '2026-12-07T06:15:00Z', observationTime: null, source: 'open-meteo-air-quality' } }),
  getLocationVideos: vi.fn().mockResolvedValue({ available: false, status: 'unavailable_missing_key', location: 'New Delhi', videos: [] }),
  getSecondaryWeather: vi.fn().mockResolvedValue({
    available: true,
    status: 'ok',
    message: null,
    provider: 'weatherapi.com',
    location: { id: '1', name: 'New Delhi', latitude: 28.6, longitude: 77.2, timezone: 'Asia/Kolkata' },
    observation: {
      providerLocationName: 'New Delhi',
      region: 'Delhi',
      country: 'India',
      lastUpdated: '2026-12-10 17:30',
      temperatureC: 19.0,
      feelsLikeC: 19.0,
      humidityPct: 55,
      windSpeedKph: 8.0,
      windGustKph: 14.4,
      windDirectionDeg: 280,
      windDirCompass: 'W',
      pressureMb: 1015,
      precipitationMm: 0,
      cloudCoverPct: 20,
      visibilityKm: 9.0,
      uvIndex: 3.0,
      conditionText: 'Sunny',
      usEpaIndex: 2,
      gbDefraIndex: 4,
      pm25: 40.0,
      pm10: 65.0,
    },
    units: { temperature: '°C', windSpeed: 'km/h', pressure: 'mb', visibility: 'km' },
    freshness: { cacheStatus: 'MISS', isCached: false, isStale: false, retrievedAt: '2026-12-10T12:00:00Z', servedAt: '2026-12-10T12:00:00Z', cacheExpiresAt: '2026-12-10T12:15:00Z', observationTime: '2026-12-10 17:30', source: 'weatherapi-com' },
  }),
}));

const updatePreferencesMock = vi.fn().mockResolvedValue({
  id: 'default',
  temperatureUnit: 'fahrenheit',
  windSpeedUnit: 'mph',
  precipitationUnit: 'inch',
  autoRefreshIntervalMs: 300_000,
  defaultLocationId: null,
  updatedAt: '2026-12-07T06:05:00Z',
});

vi.mock('../services/crudApi', () => ({
  getPreferences: vi.fn().mockResolvedValue({
    id: 'default',
    temperatureUnit: 'celsius',
    windSpeedUnit: 'kmh',
    precipitationUnit: 'mm',
    autoRefreshIntervalMs: 900_000,
    defaultLocationId: null,
    updatedAt: '2026-12-07T06:00:00Z',
  }),
  updatePreferences: (...args: unknown[]) => updatePreferencesMock(...args),
  listSavedLocations: vi.fn().mockResolvedValue({
    items: [
      {
        id: 'loc-saved-1',
        name: 'Tokyo',
        normalizedKey: 'coord:35.6895,139.6917',
        country: 'Japan',
        countryCode: 'JP',
        admin1: 'Tokyo',
        postalCode: null,
        latitude: 35.6895,
        longitude: 139.6917,
        timezone: 'Asia/Tokyo',
        elevation: 40,
        source: 'USER_SAVED',
        isFavorite: true,
        isSaved: true,
        customLabel: 'Tokyo HQ',
        preferredUnits: 'metric',
        notes: 'Cherry blossom season station',
        createdAt: '2026-12-07T06:00:00Z',
        updatedAt: '2026-12-07T06:00:00Z',
      },
    ],
    pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
  }),
  createSavedLocation: vi.fn(),
  updateSavedLocation: vi.fn(),
  deleteSavedLocation: vi.fn(),
  listWeatherRecords: vi.fn().mockResolvedValue({ items: [], pagination: { page: 1, limit: 15, total: 0, totalPages: 1 } }),
  downloadWeatherExport: vi.fn(),
}));

vi.mock('../services/mlApi', () => ({
  getMlStatus: vi.fn().mockResolvedValue({ success: true, status: 'ready', eligible_cities_count: 198, supported_targets: ['temperature_celsius'], horizon_feasibility: { '24h': { supported: true } }, isolation_forest_ready: true }),
  predictMl24h: vi.fn().mockRejectedValue(new Error('Skipped in this test')),
  getMlModels: vi.fn(),
  getMlMetrics: vi.fn(),
  getAnomalySummary: vi.fn().mockRejectedValue(new Error('Skipped')),
  detectAnomalies: vi.fn().mockResolvedValue({
    success: true,
    data: {
      observations_evaluated: 1,
      isolation_forest_applied: true,
      total_anomalies_detected: 0,
      counts_by_category: {
        data_quality_error: 0,
        statistical_anomaly: 0,
        potentially_unusual_meteorological_event: 0,
      },
      anomalies: [],
    },
  }),
  getAnalyticsTrends: vi.fn().mockResolvedValue({
    success: true,
    data: {
      observation_kind: 'historical_observed_dataset',
      scope: 'Global Eligible Cities',
      matched_city: null,
      variable: 'temperature_celsius',
      sample_size: 166995,
      unique_dates_covered: 880,
      date_range: ['2024-05-16', '2026-10-13'],
      calendar_span_days: 881,
      summary_stats: { mean: 21.464, median: 23.5, std: 9.241, min: -29.8, max: 49.2, linear_slope_per_year: -1.6765 },
      monthly_trends: [],
      seasonal_patterns: [],
      spearman_corr_with_pm2_5: { humidity: -0.2605 },
      anomaly_summary_counts: null,
      caveat: 'Observed trends cover ~2.4 years and do NOT establish long-term climate change.',
    },
  }),
  compareAnalyticsCities: vi.fn().mockResolvedValue({
    success: true,
    data: {
      observation_kind: 'historical_observed_dataset',
      cities: [
        {
          city: { city_id: 'India / New Delhi', country: 'India', location_name: 'New Delhi', latitude: 28.6, longitude: 77.2 },
          sample_size: 876,
          date_range: ['2024-05-16', '2026-10-13'],
          temperature_c: { mean: 30.68, median: 32.2, std: 6.65, min: 10.1, max: 44.8, linear_slope_per_year: -0.695 },
          precip_mm: { mean: 1.9, median: 0, std: 5.1, min: 0, max: 52.0, linear_slope_per_year: 0 },
          pm2_5: { mean: 88.2, median: 72.1, std: 54.0, min: 10.0, max: 312.0, linear_slope_per_year: -2.1 },
        },
        {
          city: { city_id: 'Iceland / Vestmannaeyjar', country: 'Iceland', location_name: 'Vestmannaeyjar', latitude: 63.44, longitude: -20.27 },
          sample_size: 880,
          date_range: ['2024-05-16', '2026-10-13'],
          temperature_c: { mean: 6.1, median: 6.0, std: 4.1, min: -6.5, max: 16.0, linear_slope_per_year: 0.1 },
          precip_mm: { mean: 4.2, median: 1.5, std: 6.0, min: 0, max: 41.0, linear_slope_per_year: 0.2 },
          pm2_5: { mean: 4.1, median: 3.4, std: 2.3, min: 0.5, max: 18.0, linear_slope_per_year: 0 },
        },
      ],
      caveat: 'Short term',
    },
  }),
}));

vi.mock('../services/aiApi', () => ({
  sendAiChat: vi.fn().mockResolvedValue({ conversationId: 'c1', messageId: 'm1', latencyMs: 10, answer: 'Mocked insight', intent: 'INFO', provider: { configured_provider: 'gemini', configured_model: 'gemini-2.5-flash', active_mode: 'deterministic_fallback', fallback_triggered: true }, classifications: { contains_external_weather_forecast: false, contains_external_live_observation: false, contains_historical_reanalysis: false, contains_ml_statistical_prediction: false, contains_ai_explanation: true }, toolsCalled: [], sources: [], freshnessSummary: 'ok', resolvedLocation: null }),
  listAiConversations: vi.fn().mockResolvedValue({ items: [], pagination: { page: 1, limit: 30, total: 0, totalPages: 1 } }),
}));

function makeTestClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe('Extended Unit & Page Coverage', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('converts units accurately and preserves Unavailable for null inputs', () => {
    expect(convertTemperature(0, 'fahrenheit')).toBe(32);
    expect(formatTemperature(null, 'celsius')).toBe('Unavailable');
    expect(convertWindSpeed(36, 'ms')).toBe(10);
    expect(convertPrecipitation(25.4, 'inch')).toBe(1);
    expect(compassDirection(180)).toBe('S (180°)');
  });

  it('renders Live Weather, 5-Day Forecast, Historical, Analytics, Saved Locations, Settings, and mobile drawer', async () => {
    render(<App queryClient={makeTestClient()} />);

    // Open mobile drawer and verify navigation dialog renders
    const openMenuBtn = screen.getByRole('button', { name: /Open navigation menu/i });
    fireEvent.click(openMenuBtn);
    expect(screen.getByRole('dialog', { name: /Navigation menu/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Close navigation menu/i }));

    // Live Weather (including Secondary WeatherAPI cross-check card)
    fireEvent.click(screen.getByRole('link', { name: 'Live Weather' }));
    expect(await screen.findByText(/Live Weather —/i)).toBeInTheDocument();
    expect(await screen.findByText(/22\.0°C/i)).toBeInTheDocument();
    expect(await screen.findByText(/Secondary Observation Cross-Check \(WeatherAPI\.com\)/i)).toBeInTheDocument();
    expect(screen.getByText(/1015 mb/i)).toBeInTheDocument();

    // 5-Day Forecast
    fireEvent.click(screen.getByRole('link', { name: '5-Day Forecast' }));
    expect(await screen.findByText(/Five-Day Forecast —/i)).toBeInTheDocument();
    expect(await screen.findByText(/Partly cloudy/i)).toBeInTheDocument();

    // Historical Weather (verify caveat + dataType)
    fireEvent.click(screen.getByRole('link', { name: 'Historical Weather' }));
    expect(await screen.findByText(/Historical ERA5 Reanalysis/i)).toBeInTheDocument();
    expect(await screen.findByText(/historical_reanalysis/i)).toBeInTheDocument();

    // Climate Analytics
    fireEvent.click(screen.getByRole('link', { name: 'Climate Analytics' }));
    expect(await screen.findByText(/Climate & Historical Weather Analytics/i)).toBeInTheDocument();
    expect(await screen.findByText(/do NOT establish long-term climate change/i)).toBeInTheDocument();
    expect(await screen.findByText(/Iceland \/ Vestmannaeyjar/i)).toBeInTheDocument();

    // Saved Locations
    fireEvent.click(screen.getByRole('link', { name: 'Saved Locations' }));
    expect((await screen.findAllByText(/Tokyo HQ/i)).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Cherry blossom season station/i)).toBeInTheDocument();

    // Settings persistence
    fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
    const tempSelect = await screen.findByLabelText(/Temperature Unit/i);
    fireEvent.change(tempSelect, { target: { value: 'fahrenheit' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Preferences to Backend/i }));
    await waitFor(() => {
      expect(updatePreferencesMock).toHaveBeenCalled();
    });
  });
});
