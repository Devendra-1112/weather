import { QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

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
      mlService: {
        status: 'ready',
        ai: { configured_provider: 'gemini', active_mode: 'gemini_api' },
        ml: { models_loaded: ['temperature_celsius:xgboost'], dataset_ready: true },
      },
    },
    timestamp: '2026-12-07T06:00:00Z',
  }),
}));

vi.mock('../services/weatherApi', () => ({
  searchLocations: vi.fn().mockResolvedValue({
    query: 'Hyderabad',
    count: 2,
    ambiguous: true,
    requiresDisambiguation: true,
    disambiguationMessage: '2 cities named Hyderabad matched.',
    results: [
      {
        externalId: '1',
        name: 'Hyderabad',
        displayName: 'Hyderabad, Telangana, India',
        country: 'India',
        countryCode: 'IN',
        admin1: 'Telangana',
        admin2: null,
        latitude: 17.385,
        longitude: 78.4867,
        timezone: 'Asia/Kolkata',
        elevation: 505,
        population: 6800000,
        postcodes: [],
        source: 'open-meteo-geocoding',
      },
      {
        externalId: '2',
        name: 'Hyderabad',
        displayName: 'Hyderabad, Sindh, Pakistan',
        country: 'Pakistan',
        countryCode: 'PK',
        admin1: 'Sindh',
        admin2: null,
        latitude: 25.396,
        longitude: 68.3578,
        timezone: 'Asia/Karachi',
        elevation: 13,
        population: 1700000,
        postcodes: [],
        source: 'open-meteo-geocoding',
      },
    ],
    landmarkFallback: { attempted: true, googleMapsConfigured: false, note: null },
    freshness: {
      cacheStatus: 'MISS',
      isCached: false,
      isStale: false,
      retrievedAt: '2026-12-07T06:00:00Z',
      servedAt: '2026-12-07T06:00:00Z',
      cacheExpiresAt: '2026-12-07T06:15:00Z',
      observationTime: null,
      source: 'open-meteo-geocoding',
    },
  }),
  getMapPreview: vi.fn().mockResolvedValue({
    provider: 'openstreetmap-fallback',
    googleMapsConfigured: false,
    fallbackReason: 'Using Leaflet OpenStreetMap fallback',
    location: { label: 'New Delhi', formattedAddress: 'New Delhi, India', placeId: null, latitude: 28.6, longitude: 77.2, zoom: 11 },
    staticMapProxyPath: null,
    leaflet: { tileUrlTemplate: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', attribution: '© OpenStreetMap', center: { latitude: 28.6, longitude: 77.2 }, zoom: 11 },
    externalLinks: { openStreetMapUrl: 'https://openstreetmap.org', googleMapsWebUrl: 'https://maps.google.com' },
    retrievedAt: '2026-12-07T06:00:00Z',
    isCached: false,
  }),
  getCurrentWeather: vi.fn().mockResolvedValue({
    location: { id: 'loc-1', name: 'New Delhi', latitude: 28.6139, longitude: 77.209, timezone: 'Asia/Kolkata', elevation: 216 },
    current: {
      observedAt: '2026-12-07T06:00:00Z',
      temperatureC: 21.4,
      apparentTemperatureC: 20.1,
      relativeHumidityPct: 58,
      precipitationMm: 0.0,
      windSpeedKph: 9.2,
      windDirectionDeg: 290,
      uvIndex: 4.2,
      uvIndexMaxToday: 5.5,
      sunrise: '2026-12-07T01:30:00Z',
      sunset: '2026-12-07T12:00:00Z',
      weatherCode: 1,
      weatherDescription: 'Mainly clear',
      weatherCategory: 'Clear',
    },
    hourlyNext24h: [
      { time: '2026-12-07T06:00:00Z', temperatureC: 21.4, apparentTemperatureC: 20.1, relativeHumidityPct: 58, precipitationMm: 0, windSpeedKph: 9.2, windDirectionDeg: 290, uvIndex: 4, weatherCode: 1, weatherDescription: 'Clear' },
    ],
    units: { temperature: '°C' },
    freshness: {
      cacheStatus: 'STALE_FALLBACK',
      isCached: true,
      isStale: true,
      retrievedAt: '2026-12-07T05:30:00Z',
      servedAt: '2026-12-07T06:00:00Z',
      cacheExpiresAt: '2026-12-07T05:45:00Z',
      observationTime: '2026-12-07T05:30:00Z',
      source: 'open-meteo',
      staleReason: 'Upstream rate limited; serving stale cache',
    },
  }),
  getFiveDayForecast: vi.fn().mockResolvedValue({
    location: { id: 'loc-1', name: 'New Delhi', latitude: 28.6139, longitude: 77.209, timezone: 'Asia/Kolkata', elevation: 216 },
    daily: [
      { date: '2026-12-07', temperatureMaxC: 25.0, temperatureMinC: 11.2, precipitationSumMm: 0, precipitationProbabilityMaxPct: 5, windSpeedMaxKph: 12, uvIndexMax: 5.5, sunrise: '06:58', sunset: '17:25', weatherCode: 0, weatherDescription: 'Clear sky', weatherCategory: 'Clear' },
    ],
    hourly: [],
    units: {},
    freshness: { cacheStatus: 'HIT', isCached: true, isStale: false, retrievedAt: '2026-12-07T06:00:00Z', servedAt: '2026-12-07T06:00:00Z', cacheExpiresAt: '2026-12-07T06:15:00Z', observationTime: null, source: 'open-meteo' },
  }),
  getHistoricalWeather: vi.fn().mockResolvedValue({
    location: { id: 'loc-1', name: 'New Delhi', latitude: 28.6, longitude: 77.2, timezone: 'Asia/Kolkata', elevation: 216 },
    dateRange: { startDate: '2026-11-01', endDate: '2026-11-05' },
    daily: [{ date: '2026-11-01', temperatureMaxC: 29, temperatureMinC: 16, temperatureMeanC: 22.5, precipitationSumMm: 0, windSpeedMaxKph: 10, relativeHumidityMeanPct: 55, weatherCode: 0, weatherDescription: 'Clear' }],
    hourlyCount: 24,
    dataQuality: { dataType: 'historical_reanalysis', isLiveObservation: false, availableDaysCount: 1, missingDaysCount: 0, partialCoverage: false, reanalysisLagNote: null },
    units: {},
    freshness: { cacheStatus: 'MISS', isCached: false, isStale: false, retrievedAt: '2026-12-07T06:00:00Z', servedAt: '2026-12-07T06:00:00Z', cacheExpiresAt: '2026-12-07T06:15:00Z', observationTime: null, source: 'open-meteo-archive' },
  }),
  getAirQuality: vi.fn().mockResolvedValue({
    available: true,
    location: { id: 'loc-1', name: 'New Delhi', latitude: 28.6, longitude: 77.2, timezone: 'Asia/Kolkata' },
    current: {
      observedAt: '2026-12-07T06:00:00Z',
      usAqi: 158,
      usAqiCategory: 'Unhealthy',
      europeanAqi: 64,
      europeanAqiCategory: 'Moderate',
      pollutants: { pm2_5: 57.4, pm10: 82.0, carbon_monoxide: null, nitrogen_dioxide: 21.0, sulphur_dioxide: null, ozone: 45.0 },
      availablePollutants: ['pm2_5', 'pm10', 'nitrogen_dioxide', 'ozone'],
      missingPollutants: ['carbon_monoxide', 'sulphur_dioxide'],
    },
    hourlyNext24h: [],
    units: { pm2_5: 'µg/m³', pm10: 'µg/m³' },
    freshness: { cacheStatus: 'MISS', isCached: false, isStale: false, retrievedAt: '2026-12-07T06:00:00Z', servedAt: '2026-12-07T06:00:00Z', cacheExpiresAt: '2026-12-07T06:15:00Z', observationTime: null, source: 'open-meteo-air-quality' },
  }),
  getLocationVideos: vi.fn().mockResolvedValue({ available: false, status: 'unavailable_missing_key', location: 'New Delhi', videos: [] }),
  getSecondaryWeather: vi.fn().mockResolvedValue({
    available: true,
    status: 'ok',
    message: null,
    provider: 'weatherapi.com',
    location: { id: 'loc-1', name: 'New Delhi', latitude: 28.6139, longitude: 77.209, timezone: 'Asia/Kolkata' },
    observation: {
      providerLocationName: 'New Delhi',
      region: 'Delhi',
      country: 'India',
      lastUpdated: '2026-12-10 17:30',
      temperatureC: 18.2,
      feelsLikeC: 18.2,
      humidityPct: 60,
      windSpeedKph: 6.5,
      windGustKph: 11.2,
      windDirectionDeg: 310,
      windDirCompass: 'NW',
      pressureMb: 1016,
      precipitationMm: 0,
      cloudCoverPct: 10,
      visibilityKm: 8.0,
      uvIndex: 2.0,
      conditionText: 'Clear',
      usEpaIndex: 3,
      gbDefraIndex: 6,
      pm25: 72.5,
      pm10: 95.0,
    },
    units: { temperature: '°C', windSpeed: 'km/h', pressure: 'mb', visibility: 'km' },
    freshness: { cacheStatus: 'MISS', isCached: false, isStale: false, retrievedAt: '2026-12-10T12:00:00Z', servedAt: '2026-12-10T12:00:00Z', cacheExpiresAt: '2026-12-10T12:15:00Z', observationTime: '2026-12-10 17:30', source: 'weatherapi-com' },
  }),
}));

vi.mock('../services/crudApi', () => ({
  getPreferences: vi.fn().mockResolvedValue({
    id: 'default',
    temperatureUnit: 'celsius',
    windSpeedUnit: 'kmh',
    precipitationUnit: 'mm',
    autoRefreshIntervalMs: 900000,
    defaultLocationId: null,
    updatedAt: '2026-12-07T06:00:00Z',
  }),
  updatePreferences: vi.fn().mockResolvedValue({
    id: 'default',
    temperatureUnit: 'fahrenheit',
    windSpeedUnit: 'mph',
    precipitationUnit: 'mm',
    autoRefreshIntervalMs: 900000,
    defaultLocationId: null,
    updatedAt: '2026-12-07T06:01:00Z',
  }),
  listSavedLocations: vi.fn().mockResolvedValue({
    items: [],
    pagination: { page: 1, limit: 50, total: 0, totalPages: 1 },
  }),
  createSavedLocation: vi.fn(),
  updateSavedLocation: vi.fn(),
  deleteSavedLocation: vi.fn(),
  listWeatherRecords: vi.fn().mockResolvedValue({ items: [], pagination: { page: 1, limit: 15, total: 0, totalPages: 1 } }),
  downloadWeatherExport: vi.fn().mockResolvedValue({
    blob: new Blob([JSON.stringify({ ok: true })], { type: 'application/json' }),
    filename: 'climatecast_all.json',
    recordCount: 12,
  }),
}));

vi.mock('../services/mlApi', () => ({
  getMlStatus: vi.fn().mockResolvedValue({
    success: true,
    status: 'ready',
    model_version: 'v1.0.0',
    eligible_cities_count: 198,
    supported_targets: ['temperature_celsius', 'feels_like_celsius', 'humidity', 'wind_kph', 'precip_mm'],
    horizon_feasibility: { '24h': { supported: true }, '1h': { supported: false }, '6h': { supported: false } },
    isolation_forest_ready: true,
  }),
  predictMl24h: vi.fn().mockImplementation(async (req: { target_variable: string }) => ({
    success: true,
    data: {
      location: { city_id: 'India / New Delhi', country: 'India', location_name: 'New Delhi', latitude: 28.6, longitude: 77.2, timezone: 'Asia/Kolkata', observation_count: 876, last_observed_utc: '2026-10-13T05:30:00Z', distance_km: 0 },
      target_variable: req.target_variable,
      forecast_horizon: '24h',
      prediction: { value: 31.855, unit: req.target_variable === 'precip_mm' ? 'mm' : '°C', origin_observed_value: 31.7 },
      confidence_interval_90pct: { lower: 28.05, upper: 35.218, validation_residual_std: 2.2432, basis: 'Empirical validation quantiles' },
      model_name: req.target_variable === 'feels_like_celsius' ? 'persistence_baseline' : 'xgboost',
      model_version: 'v1.0.0',
      beats_baselines_on_test: req.target_variable !== 'feels_like_celsius',
      training_data_range: ['2024-05-16T14:00:00+00:00', '2026-01-15T07:15:00+00:00'],
      evaluation_metrics: {
        selected_model_test: { n_samples: 24087, mae: 1.4776, rmse: 2.2991, medae: 0.9991, r2: 0.8935, mape_pct: null },
        persistence_baseline_test: { n_samples: 24087, mae: 1.5097, rmse: 2.4867, medae: 0.9, r2: 0.8754, mape_pct: null },
      },
      prediction_timestamp: { generated_at_utc: '2026-12-07T06:00:00Z', origin_timestamp_utc: '2026-10-13T05:30:00Z', target_timestamp_utc: '2026-10-14T05:30:00Z' },
      data_provenance: { prediction_kind: 'CLIMATECAST_ML_STATISTICAL_MODEL', origin_features_source: 'cleaned_dataset_latest_observation', training_dataset: 'Kaggle', raw_dataset_sha256: 'abc', note: 'Statistical ML prediction' },
    },
  })),
  getMlModels: vi.fn().mockResolvedValue({ success: true, data: { model_version: 'v1.0.0', trained_at_utc: '2026-12-07', random_seed: 42, raw_dataset_sha256: 'abc123', cleaned_dataset_sha256: 'def456', eligible_cities_count: 198, feature_columns: [], horizon_feasibility: {}, models: {} } }),
  getMlMetrics: vi.fn().mockResolvedValue({
    success: true,
    data: {
      temperature_celsius: {
        target_variable: 'temperature_celsius',
        horizon: '24h',
        selected_model: 'xgboost',
        best_ml_candidate: 'xgboost',
        beats_all_baselines_on_test: true,
        artifact_file: 'forecaster_temperature_celsius_24h.joblib',
        artifact_sha256: 'sha',
        uncertainty: { val_residual_std: 2.24, empirical_90pct_interval_offsets: [-3.8, 3.36] },
        splits: { train_rows: 116022, val_rows: 24656, test_rows: 24087, train_range_utc: ['2024-05-16', '2026-01-15'], val_range_utc: ['2026-01-17', '2026-06-03'], test_range_utc: ['2026-06-05', '2026-10-13'], gap_hours_train_val: 48, gap_hours_val_test: 48 },
        benchmarks: {
          persistence_baseline: { val: { n_samples: 24656, mae: 1.7, rmse: 2.5, medae: 1.1, r2: 0.93, mape_pct: null }, test: { n_samples: 24087, mae: 1.5, rmse: 2.48, medae: 0.9, r2: 0.87, mape_pct: null } },
          xgboost: { val: { n_samples: 24656, mae: 1.56, rmse: 2.24, medae: 1.06, r2: 0.94, mape_pct: null }, test: { n_samples: 24087, mae: 1.47, rmse: 2.29, medae: 0.99, r2: 0.89, mape_pct: null }, feature_importance_top15: [{ feature: 'feels_like_celsius', importance: 0.51 }] },
        },
        per_city_evaluation: { evaluated_cities_count: 186, best_5_cities_by_rmse: [], challenging_5_cities_by_rmse: [] },
        arima_benchmark_sample: [],
      },
    },
  }),
  getAnomalySummary: vi.fn().mockResolvedValue({
    success: true,
    data: {
      generated_at_utc: '2026-12-07T05:54:12Z',
      raw_rows_audited: 170928,
      cleaned_eligible_rows_audited: 166996,
      isolation_forest_model: { artifact_file: 'anomaly_isolation_forest.joblib', train_rows: 116928, features: [], contamination: 0.01, flagged_eligible_observations_count: 1333, flagged_pct: 0.798 },
      counts_by_category: { data_quality_error: 9, potentially_unusual_meteorological_event: 1991, rolling_14d_temperature_statistical_anomalies: 2931, isolation_forest_multivariate_anomalies: 1333 },
      data_quality_errors_all: [{ location: 'Kiribati / Tarawa', timestamp: '2024-07-17 00:45', variable: 'air_quality_Sulphur_dioxide', observed_value: -9999.0, category: 'data_quality_error', detection_method: 'physical_range_rule', severity: 'high', anomaly_score: 1.0, explanation: 'Negative SO2 sentinel.', data_source: 'GlobalWeatherRepository.csv' }],
      top_meteorological_events_sample: [{ location: 'Ethiopia / Addis Ababa', timestamp: '2026-07-26T08:30:00Z', variable: 'pressure_mb', observed_value: 771.0, category: 'potentially_unusual_meteorological_event', detection_method: 'high_altitude_station_pressure_check', severity: 'low', anomaly_score: 0.5, explanation: 'High altitude unreduced pressure.', data_source: 'GlobalWeatherRepository.csv' }],
      top_rolling_statistical_anomalies: [{ location: 'Venezuela / Caracas', timestamp: '2025-08-14T08:15:00Z', variable: 'temperature_celsius', observed_value: 16.2, category: 'statistical_anomaly', detection_method: 'rolling_14d_mad_zscore', severity: 'high', anomaly_score: 42.6, explanation: 'Modified Z=-42.6', data_source: 'cleaned' }],
      top_isolation_forest_anomalies: [{ location: 'Kuwait / Kuwait City', timestamp: '2025-07-01T09:00:00Z', variable: 'multivariate_profile', observed_value: 43.7, category: 'statistical_anomaly', detection_method: 'isolation_forest', severity: 'high', anomaly_score: 0.1247, explanation: 'Extreme multivariate outlier', data_source: 'cleaned' }],
    },
  }),
  detectAnomalies: vi.fn().mockResolvedValue({
    success: true,
    data: {
      observations_evaluated: 1,
      isolation_forest_applied: true,
      total_anomalies_detected: 1,
      counts_by_category: { data_quality_error: 0, statistical_anomaly: 0, potentially_unusual_meteorological_event: 1 },
      anomalies: [{ location: 'New Delhi', timestamp: '2026-12-07', variable: 'air_quality_PM2.5', observed_value: 210, category: 'potentially_unusual_meteorological_event', detection_method: 'air_quality_hazardous_threshold', severity: 'medium', anomaly_score: 0.42, explanation: 'Severe PM2.5.', data_source: 'api_input' }],
    },
  }),
  getAnalyticsTrends: vi.fn().mockResolvedValue({
    success: true,
    data: {
      observation_kind: 'historical_observed_dataset',
      scope: 'India / New Delhi',
      matched_city: { city_id: 'India / New Delhi', country: 'India', location_name: 'New Delhi', latitude: 28.6, longitude: 77.2 },
      variable: 'temperature_celsius',
      sample_size: 876,
      unique_dates_covered: 876,
      date_range: ['2024-05-16', '2026-10-13'],
      calendar_span_days: 881,
      summary_stats: { mean: 30.68, median: 32.2, std: 6.65, min: 10.1, max: 44.8, linear_slope_per_year: -0.695 },
      monthly_trends: [{ year_month: '2026-10', sample_count: 13, mean: 31.2, min: 27.0, max: 35.0 }],
      seasonal_patterns: [{ season: 'Summer (JJA)', sample_count: 272, mean: 34.44, std: 3.72, min: 15.9, max: 44.8 }],
      spearman_corr_with_pm2_5: { pressure_mb: 0.4572 },
      anomaly_summary_counts: null,
      caveat: 'Observed trends reflect ~2.4 years and do NOT establish long-term climate change.',
    },
  }),
  compareAnalyticsCities: vi.fn().mockResolvedValue({ success: true, data: { observation_kind: 'historical_observed_dataset', cities: [], caveat: 'Short term' } }),
}));

vi.mock('../services/aiApi', () => ({
  sendAiChat: vi.fn().mockResolvedValue({
    conversationId: 'conv-uuid-1',
    messageId: 'msg-1',
    latencyMs: 120,
    answer: 'Live Open-Meteo conditions for New Delhi show 21.4°C with US AQI 158 (Unhealthy).',
    intent: 'CURRENT_WEATHER',
    provider: { configured_provider: 'gemini', configured_model: 'gemini-2.5-flash', active_mode: 'gemini_api', fallback_triggered: false },
    classifications: { contains_external_weather_forecast: false, contains_external_live_observation: true, contains_historical_reanalysis: false, contains_ml_statistical_prediction: false, contains_ai_explanation: true },
    toolsCalled: [{ tool_name: 'get_current_weather', arguments: { latitude: 28.6, longitude: 77.2 }, success: true, source: 'open-meteo' }],
    sources: [{ source: 'open-meteo', category: 'live_weather', retrieved_at: '2026-12-07T06:00:00Z' }],
    freshnessSummary: 'Live weather retrieved 2026-12-07T06:00:00Z',
    resolvedLocation: null,
  }),
  listAiConversations: vi.fn().mockResolvedValue({
    items: [{ id: 'conv-uuid-1', title: 'Delhi briefing', createdAt: '2026-12-07T06:00:00Z', updatedAt: '2026-12-07T06:00:00Z', _count: { messages: 2 } }],
    pagination: { page: 1, limit: 30, total: 1, totalPages: 1 },
  }),
  getAiConversation: vi.fn(),
  deleteAiConversation: vi.fn(),
  renameAiConversation: vi.fn(),
}));

function makeTestClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

describe('ClimateCast AI Complete Frontend Dashboard', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('renders Overview Dashboard with live weather, stale warning, ML summary, and theme toggle', async () => {
    render(<App queryClient={makeTestClient()} />);

    const tempMatches = await screen.findAllByText(/21\.4°C/i);
    expect(tempMatches.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Stale cache warning/i)).toBeInTheDocument();
    expect(screen.getByText(/31\.9°C/i)).toBeInTheDocument();
    expect(screen.getByText(/Mainly clear/i)).toBeInTheDocument();

    // Theme toggle flips html.dark -> html.light
    const themeBtn = screen.getByRole('button', { name: /Switch to light mode/i });
    fireEvent.click(themeBtn);
    expect(document.documentElement.classList.contains('light')).toBe(true);
  });

  it('handles ambiguous location search explicitly and navigates across routes', async () => {
    render(<App queryClient={makeTestClient()} />);

    const searchInput = await screen.findByRole('searchbox', { name: /Search locations/i });
    fireEvent.change(searchInput, { target: { value: 'Hyderabad' } });
    fireEvent.submit(searchInput.closest('form')!);

    expect(await screen.findByText(/Multiple matching locations found/i)).toBeInTheDocument();
    expect(screen.getByText(/Hyderabad, Telangana, India/i)).toBeInTheDocument();
    expect(screen.getByText(/Hyderabad, Sindh, Pakistan/i)).toBeInTheDocument();

    // Navigate to Air Quality and verify missing pollutants display Unavailable (never 0)
    fireEvent.click(screen.getByRole('link', { name: 'Air Quality' }));
    expect(await screen.findByText(/Air Quality —/i)).toBeInTheDocument();
    const unavailElements = await screen.findAllByText('Unavailable');
    expect(unavailElements.length).toBeGreaterThanOrEqual(2);

    // Navigate to ML Forecasting and verify 1h/6h unsupported + feels_like fallback
    fireEvent.click(screen.getByRole('link', { name: 'ML Forecasting' }));
    expect(await screen.findByText(/24h Horizon/i)).toBeInTheDocument();
    expect(screen.getByText(/6h \(Unsupported\)/i)).toBeInTheDocument();
    expect(screen.getByText(/1h \(Unsupported\)/i)).toBeInTheDocument();

    const targetSelect = screen.getByLabelText(/Target Weather Variable/i);
    fireEvent.change(targetSelect, { target: { value: 'feels_like_celsius' } });
    expect(await screen.findByText(/Honest Baseline Fallback/i)).toBeInTheDocument();

    // Navigate to Anomaly Detection and verify separated categories
    fireEvent.click(screen.getByRole('link', { name: 'Anomaly Detection' }));
    expect(await screen.findByRole('button', { name: 'Data-Quality Errors' })).toBeInTheDocument();
    expect(screen.getByText(/Kiribati \/ Tarawa/i)).toBeInTheDocument();

    // Navigate to AI Assistant and submit a message
    fireEvent.click(screen.getByRole('link', { name: 'AI Assistant' }));
    const aiInput = await screen.findByLabelText(/Ask AI Weather Assistant/i);
    fireEvent.change(aiInput, { target: { value: 'How is Delhi air quality?' } });
    fireEvent.submit(aiInput.closest('form')!);
    expect(await screen.findByText(/Tools invoked \(1\)/i)).toBeInTheDocument();

    // Navigate to Export Center and trigger download
    fireEvent.click(screen.getByRole('link', { name: 'Export Center' }));
    fireEvent.click(await screen.findByRole('button', { name: /Download CSV Export/i }));
    await waitFor(() => {
      expect(screen.getByText(/Export Ready: climatecast_all\.json/i)).toBeInTheDocument();
    });
  });

  it('displays API error state gracefully when weather endpoint fails', async () => {
    const weatherApi = await import('../services/weatherApi');
    vi.mocked(weatherApi.getCurrentWeather).mockRejectedValueOnce(new Error('Upstream timeout'));

    render(<App queryClient={makeTestClient()} />);
    expect(await screen.findByText(/Current weather unavailable/i)).toBeInTheDocument();
    expect(screen.getByText(/Upstream timeout/i)).toBeInTheDocument();
  });

  it('shows actionable permission-denied guidance when browser geolocation fails', async () => {
    const originalGeo = navigator.geolocation;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok: PositionCallback, err: PositionErrorCallback) =>
          err({ code: 1, message: 'User denied Geolocation', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 } as GeolocationPositionError),
      },
    });

    try {
      render(<App queryClient={makeTestClient()} />);
      const geoButton = await screen.findByRole('button', { name: /Use current browser geolocation/i });
      fireEvent.click(geoButton);

      expect(await screen.findByText(/Location permission denied \(User denied Geolocation\)/i)).toBeInTheDocument();
      expect(screen.getByText(/Windows Settings -> Privacy & security -> Location/i)).toBeInTheDocument();

      const fallbackBtn = screen.getByRole('button', { name: /Search a city instead/i });
      fireEvent.click(fallbackBtn);
      expect(screen.queryByText(/Location permission denied/i)).not.toBeInTheDocument();
      expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: /Search locations/i }));
    } finally {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: originalGeo,
      });
    }
  });

  it('explains UNSUPPORTED_LOCATION scope clearly and offers supported ML city quick-switch', async () => {
    const mlApi = await import('../services/mlApi');
    const axios = (await import('axios')).default;
    const unsupportedErr = new axios.AxiosError('Unsupported location', '422', undefined, undefined, {
      status: 422,
      statusText: 'Unprocessable Entity',
      headers: {},
      config: {} as never,
      data: {
        error: {
          code: 'UNSUPPORTED_LOCATION',
          message:
            'Coordinates (16.50745, 80.6466) are 1068.3 km from the nearest eligible city (Sri Lanka / Colombo).',
        },
      },
    });
    vi.mocked(mlApi.predictMl24h).mockRejectedValueOnce(unsupportedErr);
    window.history.pushState({}, '', '/ml-forecast');

    render(<App queryClient={makeTestClient()} />);

    expect(await screen.findByText(/Location outside the 198-city ML training scope/i)).toBeInTheDocument();
    expect(screen.getByText(/UNSUPPORTED_LOCATION/i)).toBeInTheDocument();

    const colomboBtn = screen.getByRole('button', { name: /Colombo, Sri Lanka/i });
    fireEvent.click(colomboBtn);
    await waitFor(() => {
      expect(screen.getByText(/ML Forecasting & Evaluation — Colombo/i)).toBeInTheDocument();
    });
  });

  it('plays audio weather podcast briefings cleanly and exports script transcripts', async () => {
    const speakMock = vi.fn();
    const cancelMock = vi.fn();
    const origSynth = window.speechSynthesis;
    const origUtterance = window.SpeechSynthesisUtterance;

    class MockUtterance {
      text: string;
      rate = 1;
      constructor(t: string) {
        this.text = t;
      }
    }

    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: { speak: speakMock, cancel: cancelMock, pause: vi.fn(), resume: vi.fn() },
    });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', {
      configurable: true,
      value: MockUtterance,
    });

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock-script');
    URL.revokeObjectURL = vi.fn();

    try {
      render(<App queryClient={makeTestClient()} />);
      const playBtn = await screen.findByRole('button', { name: /Play Briefing/i });
      fireEvent.click(playBtn);
      expect(speakMock).toHaveBeenCalledTimes(1);

      const scriptBtn = screen.getByRole('button', { name: /Script \(\.txt\)/i });
      fireEvent.click(scriptBtn);
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: origSynth });
      Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: origUtterance });
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });

  it('renders live station clock, WeatherAPI telemetry, and auto-runs anomaly scan on Overview & Anomaly pages', async () => {
    render(<App queryClient={makeTestClient()} />);

    expect(await screen.findByText(/WeatherAPI Live/i)).toBeInTheDocument();
    expect(screen.getByTestId('shell-live-clock')).toBeInTheDocument();
    expect(await screen.findByTestId('overview-weatherapi-telemetry')).toBeInTheDocument();
    expect(screen.getByText(/1016 mb/i)).toBeInTheDocument();
    expect(await screen.findByTestId('overview-live-anomaly-scan')).toBeInTheDocument();
    expect(screen.getByText(/Live Scan: New Delhi/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Anomaly Detection' }));
    expect(await screen.findByTestId('live-station-anomaly-card')).toBeInTheDocument();
    expect(screen.getByText(/Live Station Telemetry Scan — New Delhi/i)).toBeInTheDocument();

    const syncBtn = screen.getByRole('button', { name: /Load Live Reading/i });
    fireEvent.click(syncBtn);
    await waitFor(() => {
      expect((screen.getByLabelText(/Temp \(°C\)/i) as HTMLInputElement).value).toBe('21.4');
      expect((screen.getByLabelText(/Pressure \(mb\)/i) as HTMLInputElement).value).toBe('1016');
    });
  });
});
