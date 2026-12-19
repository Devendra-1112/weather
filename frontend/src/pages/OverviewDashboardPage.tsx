import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarDays,
  CloudRain,
  Cpu,
  Droplets,
  Gauge,
  RefreshCw,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  TrendingUp,
  Wind,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { BriefingAudioPlayer } from '../components/BriefingAudioPlayer';
import { LocationMapCard } from '../components/LocationMapCard';
import {
  EmptyStateCard,
  ErrorStateCard,
  FreshnessBar,
  SectionHeader,
  SkeletonBlock,
  StatusBadge,
  SurfaceCard,
  WeatherConditionIcon,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import {
  useAirQualityQuery,
  useAnalyticsTrendsQuery,
  useAnomalySummaryQuery,
  useCurrentWeatherQuery,
  useFiveDayForecastQuery,
  useMlForecastQuery,
  useRecentWeatherRecordsQuery,
  useSecondaryWeatherQuery,
} from '../hooks/useWeatherQueries';
import { sendAiChat } from '../services/aiApi';
import { detectAnomalies } from '../services/mlApi';
import { extractApiError } from '../utils/errors';
import {
  aqiSeverityColor,
  buildLiveAnomalyObservation,
  compassDirection,
  convertTemperature,
  formatClockTime,
  formatDateTime,
  formatNumber,
  formatPrecipitation,
  formatShortDate,
  formatTemperature,
  formatWindSpeed,
  tempUnitSymbol,
  weatherHeroGradient,
} from '../utils/formatters';

export function OverviewDashboardPage() {
  const {
    selectedLocation,
    temperatureUnit,
    windSpeedUnit,
    precipitationUnit,
    uiPreferences,
  } = useAppContext();

  const currentQuery = useCurrentWeatherQuery(selectedLocation);
  const forecastQuery = useFiveDayForecastQuery(selectedLocation);
  const aqiQuery = useAirQualityQuery(selectedLocation);
  const mlQuery = useMlForecastQuery({
    location: selectedLocation,
    target: 'temperature_celsius',
  });
  const anomalyQuery = useAnomalySummaryQuery();
  const trendsQuery = useAnalyticsTrendsQuery({
    variable: 'temperature_celsius',
    city: selectedLocation.name,
  });
  const recordsQuery = useRecentWeatherRecordsQuery(selectedLocation.id);

  const aiInsightQuery = useQuery({
    queryKey: [
      'ai',
      'overviewInsight',
      selectedLocation.name,
      selectedLocation.latitude.toFixed(3),
      selectedLocation.longitude.toFixed(3),
    ],
    queryFn: () =>
      sendAiChat({
        message: `Provide a concise weather, air quality, and outlook briefing for ${selectedLocation.name} based on live weather and verified data.`,
        selectedLocation,
      }),
    staleTime: 600_000,
    retry: false,
  });

  const hourlyChartData = useMemo(() => {
    const raw = currentQuery.data?.hourlyNext24h ?? [];
    return raw.map((item) => ({
      time: formatClockTime(item.time),
      temp: convertTemperature(item.temperatureC, temperatureUnit),
      feelsLike: convertTemperature(item.apparentTemperatureC, temperatureUnit),
      humidity: item.relativeHumidityPct,
    }));
  }, [currentQuery.data?.hourlyNext24h, temperatureUnit]);

  const cur = currentQuery.data?.current;
  const aqiCur = aqiQuery.data?.current;
  const aqiMeta = aqiSeverityColor(aqiCur?.usAqi);
  const tUnit = tempUnitSymbol(temperatureUnit);
  const secondaryQuery = useSecondaryWeatherQuery(selectedLocation);
  const secObs = secondaryQuery.data?.available ? secondaryQuery.data.observation : null;

  const liveAnomalyQuery = useQuery({
    queryKey: [
      'ml',
      'anomalies',
      'liveCity',
      selectedLocation.name,
      currentQuery.data?.freshness.retrievedAt ?? 'pending',
    ],
    queryFn: () =>
      detectAnomalies([
        buildLiveAnomalyObservation({
          locationName: selectedLocation.name,
          current: cur!,
          secondary: secObs,
          airQuality: aqiCur,
        }),
      ]),
    enabled: Boolean(cur) && !secondaryQuery.isLoading && !aqiQuery.isLoading,
    retry: false,
    staleTime: 120_000,
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
            Weather Intelligence Overview
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-[var(--cc-text-primary)] sm:text-3xl">
            {selectedLocation.name}
            {selectedLocation.admin1 ? `, ${selectedLocation.admin1}` : ''}
            {selectedLocation.country ? `, ${selectedLocation.country}` : ''}
          </h1>
          <p className="font-mono-num mt-1 text-xs text-[var(--cc-text-muted)]">
            Lat {selectedLocation.latitude.toFixed(4)} • Lon {selectedLocation.longitude.toFixed(4)} • TZ{' '}
            {currentQuery.data?.location.timezone ?? selectedLocation.timezone}
            {currentQuery.data?.location.elevation !== null &&
            currentQuery.data?.location.elevation !== undefined
              ? ` • Elevation ${Math.round(currentQuery.data.location.elevation)}m`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            to="/live-weather"
            className="cc-focus-ring inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--cc-text-secondary)] hover:border-sky-400 hover:text-[var(--cc-text-primary)]"
          >
            Full Live View <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            to="/assistant"
            className="cc-focus-ring inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-500 px-3.5 py-2 text-xs font-semibold text-slate-950 shadow-sm hover:opacity-95"
          >
            <Bot className="h-3.5 w-3.5" /> Ask Gemini AI
          </Link>
        </div>
      </div>

      {/* Freshness & Provenance Strip */}
      <FreshnessBar
        label="Live Weather"
        freshness={currentQuery.data?.freshness}
        onRefresh={() => void currentQuery.refetch()}
        refreshing={currentQuery.isFetching}
      />

      {/* Primary Hero + KPI Grid */}
      {currentQuery.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <SkeletonBlock className="h-52 lg:col-span-2" />
          <SkeletonBlock className="h-52" />
        </div>
      ) : currentQuery.error ? (
        <ErrorStateCard
          title="Current weather unavailable"
          message={extractApiError(currentQuery.error).message}
          code={extractApiError(currentQuery.error).code}
          onRetry={() => void currentQuery.refetch()}
        />
      ) : (
        cur && (
          <div className="grid gap-4 xl:grid-cols-12">
            {/* Hero Current Conditions Card */}
            <SurfaceCard
              className={`relative overflow-hidden bg-gradient-to-br ${weatherHeroGradient(
                cur.weatherCategory,
                cur.weatherDescription
              )} xl:col-span-7`}
            >
              <div className="flex flex-wrap items-start justify-between gap-6">
                <div>
                  <div className="flex items-center gap-2">
                    <StatusBadge tone="sky">External Live Observation (Open-Meteo)</StatusBadge>
                    <StatusBadge tone="neutral">{cur.weatherCategory}</StatusBadge>
                  </div>
                  <div className="mt-4 flex items-center gap-4">
                    <WeatherConditionIcon
                      category={cur.weatherCategory}
                      description={cur.weatherDescription}
                      className="h-14 w-14 shrink-0"
                    />
                    <div>
                      <p className="font-mono-num text-5xl font-bold tracking-tight text-[var(--cc-text-primary)]">
                        {formatTemperature(cur.temperatureC, temperatureUnit)}
                      </p>
                      <p className="mt-1 text-sm font-medium text-[var(--cc-text-secondary)]">
                        {cur.weatherDescription} • Feels like{' '}
                        <span className="font-mono-num font-semibold">
                          {formatTemperature(cur.apparentTemperatureC, temperatureUnit)}
                        </span>
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs sm:min-w-[230px]">
                  <div className="cc-muted-surface rounded-xl p-3">
                    <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                      <Sunrise className="h-3.5 w-3.5 text-amber-400" /> Sunrise
                    </span>
                    <p className="font-mono-num mt-1 text-sm font-semibold">
                      {formatClockTime(cur.sunrise)}
                    </p>
                  </div>
                  <div className="cc-muted-surface rounded-xl p-3">
                    <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                      <Sunset className="h-3.5 w-3.5 text-orange-400" /> Sunset
                    </span>
                    <p className="font-mono-num mt-1 text-sm font-semibold">
                      {formatClockTime(cur.sunset)}
                    </p>
                  </div>
                  <div className="cc-muted-surface rounded-xl p-3">
                    <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                      <Sun className="h-3.5 w-3.5 text-amber-300" /> UV Now / Max
                    </span>
                    <p className="font-mono-num mt-1 text-sm font-semibold">
                      {formatNumber(cur.uvIndex, 1)} / {formatNumber(cur.uvIndexMaxToday, 1)}
                    </p>
                  </div>
                  <div className="cc-muted-surface rounded-xl p-3">
                    <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                      <CloudRain className="h-3.5 w-3.5 text-sky-400" /> Precip
                    </span>
                    <p className="font-mono-num mt-1 text-sm font-semibold">
                      {formatPrecipitation(cur.precipitationMm, precipitationUnit)}
                    </p>
                  </div>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-3 border-t border-[var(--cc-border)] pt-4 sm:grid-cols-3">
                <div className="flex items-center gap-2.5">
                  <Droplets className="h-4 w-4 text-sky-400" />
                  <div>
                    <p className="text-[11px] text-[var(--cc-text-muted)]">Humidity</p>
                    <p className="font-mono-num text-sm font-semibold">
                      {formatNumber(cur.relativeHumidityPct, 0, '%')}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Wind className="h-4 w-4 text-emerald-400" />
                  <div>
                    <p className="text-[11px] text-[var(--cc-text-muted)]">Wind</p>
                    <p className="font-mono-num text-sm font-semibold">
                      {formatWindSpeed(cur.windSpeedKph, windSpeedUnit)}{' '}
                      <span className="text-xs font-normal text-[var(--cc-text-muted)]">
                        {compassDirection(cur.windDirectionDeg)}
                      </span>
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5">
                  <Gauge className="h-4 w-4 text-indigo-400" />
                  <div>
                    <p className="text-[11px] text-[var(--cc-text-muted)]">Air Quality (US AQI)</p>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <span className="font-mono-num text-sm font-semibold">
                        {aqiQuery.isLoading
                          ? '...'
                          : aqiCur?.usAqi !== null && aqiCur?.usAqi !== undefined
                            ? aqiCur.usAqi
                            : 'Unavailable'}
                      </span>
                      {aqiCur && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${aqiMeta.badgeClass}`}
                        >
                          {aqiCur.usAqiCategory}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {secObs && (
                <div
                  data-testid="overview-weatherapi-telemetry"
                  className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-3 py-2 text-[11px]"
                >
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-500">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" aria-hidden="true" />
                    WeatherAPI Station ({secObs.providerLocationName})
                  </span>
                  <div className="font-mono-num flex flex-wrap gap-3 text-[var(--cc-text-secondary)]">
                    <span>Pressure: <strong>{formatNumber(secObs.pressureMb, 0, ' mb')}</strong></span>
                    <span>Gusts: <strong>{formatWindSpeed(secObs.windGustKph, windSpeedUnit)}</strong></span>
                    <span>Cloud: <strong>{formatNumber(secObs.cloudCoverPct, 0, '%')}</strong></span>
                    <span>Visibility: <strong>{formatNumber(secObs.visibilityKm, 1, ' km')}</strong></span>
                  </div>
                </div>
              )}
            </SurfaceCard>

            {/* Right Column: ML 24h Statistical Prediction + AI Insight */}
            <div className="grid gap-4 xl:col-span-5">
              {/* ML Forecast Summary Card */}
              <SurfaceCard>
                <SectionHeader
                  title="ClimateCast ML 24h Forecast"
                  subtitle="Statistical prediction trained on cleaned Kaggle snapshots (distinct from Open-Meteo NWP)"
                  icon={<Cpu className="h-4 w-4 text-indigo-400" />}
                  action={
                    <Link to="/ml-forecast" className="text-xs font-medium text-sky-400 hover:underline">
                      Open ML Lab
                    </Link>
                  }
                />

                {mlQuery.isLoading ? (
                  <SkeletonBlock className="h-24" />
                ) : mlQuery.error ? (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
                    <p className="font-semibold text-amber-900 dark:text-amber-300">
                      ML City Eligibility / Scope Notice
                    </p>
                    <p className="mt-1">{extractApiError(mlQuery.error).message}</p>
                    <p className="mt-1.5 text-[11px] opacity-85">
                      Open{' '}
                      <Link to="/ml-forecast" className="font-medium underline">
                        ML Lab
                      </Link>{' '}
                      to switch to a supported 198-city training location (for example New Delhi or Colombo).
                    </p>
                  </div>
                ) : (
                  mlQuery.data && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <span className="font-mono-num text-3xl font-bold text-indigo-700 dark:text-indigo-300">
                            {formatTemperature(mlQuery.data.data.prediction.value, temperatureUnit)}
                          </span>
                          <span className="ml-2 text-xs text-[var(--cc-text-muted)]">
                            24h ahead ({mlQuery.data.data.location.city_id})
                          </span>
                        </div>
                        <StatusBadge tone="indigo">
                          {mlQuery.data.data.model_name} {mlQuery.data.data.model_version}
                        </StatusBadge>
                      </div>
                      {uiPreferences.showConfidenceIntervals && (
                        <p className="font-mono-num text-xs text-[var(--cc-text-muted)]">
                          90% Empirical Residual Interval:{' '}
                          {formatTemperature(
                            mlQuery.data.data.confidence_interval_90pct.lower,
                            temperatureUnit
                          )}{' '}
                          to{' '}
                          {formatTemperature(
                            mlQuery.data.data.confidence_interval_90pct.upper,
                            temperatureUnit
                          )}
                        </p>
                      )}
                      <p className="text-[11px] text-[var(--cc-text-muted)]">
                        Test RMSE: <strong className="font-mono-num">{mlQuery.data.data.evaluation_metrics.selected_model_test.rmse} °C</strong> vs Persistence{' '}
                        <strong className="font-mono-num">{mlQuery.data.data.evaluation_metrics.persistence_baseline_test.rmse} °C</strong> • Origin:{' '}
                        {formatDateTime(mlQuery.data.data.prediction_timestamp.origin_timestamp_utc)}
                      </p>
                    </div>
                  )
                )}
              </SurfaceCard>

              {/* AI-Generated Weather Insight */}
              <SurfaceCard>
                <SectionHeader
                  title="AI Weather Insight"
                  subtitle={
                    aiInsightQuery.data
                      ? `Mode: ${aiInsightQuery.data.provider.configured_provider} (${aiInsightQuery.data.provider.active_mode})`
                      : 'Grounded Gemini & deterministic tool analysis'
                  }
                  icon={<Sparkles className="h-4 w-4 text-sky-400" />}
                  action={
                    <button
                      type="button"
                      onClick={() => void aiInsightQuery.refetch()}
                      disabled={aiInsightQuery.isFetching}
                      className="cc-focus-ring inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border)] px-2.5 py-1 text-[11px] font-medium text-[var(--cc-text-secondary)] hover:border-sky-400"
                    >
                      <RefreshCw className={`h-3 w-3 ${aiInsightQuery.isFetching ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  }
                />

                {aiInsightQuery.isLoading ? (
                  <SkeletonBlock className="h-24" />
                ) : aiInsightQuery.error ? (
                  <ErrorStateCard
                    title="AI insight unavailable"
                    message={extractApiError(aiInsightQuery.error).message}
                    code={extractApiError(aiInsightQuery.error).code}
                    onRetry={() => void aiInsightQuery.refetch()}
                  />
                ) : (
                  aiInsightQuery.data && (
                    <div className="space-y-2.5">
                      <p className="line-clamp-5 whitespace-pre-line text-xs leading-relaxed text-[var(--cc-text-secondary)]">
                        {aiInsightQuery.data.answer}
                      </p>
                      <BriefingAudioPlayer
                        title={`weather_podcast_${selectedLocation.name}`}
                        text={aiInsightQuery.data.answer}
                        compact
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[var(--cc-text-muted)]">
                        <span>{aiInsightQuery.data.freshnessSummary}</span>
                        <Link to="/assistant" className="font-medium text-sky-400 hover:underline">
                          Continue in Assistant →
                        </Link>
                      </div>
                    </div>
                  )
                )}
              </SurfaceCard>
            </div>
          </div>
        )
      )}

      {/* Hourly Temperature Chart + 5-Day Forecast Strip */}
      <div className="grid gap-4 lg:grid-cols-12">
        <SurfaceCard className="lg:col-span-7">
          <SectionHeader
            title="Next 24h Temperature Trajectory"
            subtitle="Open-Meteo hourly NWP forecast timeline"
            icon={<TrendingUp className="h-4 w-4 text-sky-400" />}
            action={
              <Link to="/live-weather" className="text-xs font-medium text-sky-400 hover:underline">
                Hourly Details
              </Link>
            }
          />
          {currentQuery.isLoading ? (
            <SkeletonBlock className="h-64" />
          ) : hourlyChartData.length === 0 ? (
            <EmptyStateCard
              title="No hourly points available"
              description="Current weather endpoint returned zero hourly temperature intervals."
            />
          ) : (
            <div className={uiPreferences.compactCharts ? 'h-48 w-full' : 'h-64 w-full'}>
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={hourlyChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="overviewTempGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                  <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#94a3b8' }} interval="preserveStartEnd" />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#94a3b8' }}
                    tickFormatter={(v) => `${v}${tUnit}`}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--cc-bg-surface)',
                      borderColor: 'var(--cc-border-strong)',
                      borderRadius: '0.75rem',
                      color: 'var(--cc-text-primary)',
                      fontSize: '12px',
                    }}
                    formatter={(val, name) => [
                      `${val ?? 'Unavailable'} ${tUnit}`,
                      name === 'temp' ? 'Temperature' : 'Feels Like',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="temp"
                    stroke="#38bdf8"
                    strokeWidth={2}
                    fill="url(#overviewTempGrad)"
                    name="temp"
                  />
                  <Area
                    type="monotone"
                    dataKey="feelsLike"
                    stroke="#818cf8"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                    fill="transparent"
                    name="feelsLike"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </SurfaceCard>

        {/* 5-Day Forecast Compact Card */}
        <SurfaceCard className="lg:col-span-5">
          <SectionHeader
            title="Five-Day Forecast"
            subtitle="Open-Meteo external multi-day outlook"
            icon={<CalendarDays className="h-4 w-4 text-sky-400" />}
            action={
              <Link to="/forecast" className="text-xs font-medium text-sky-400 hover:underline">
                Expand 5-Day
              </Link>
            }
          />
          {forecastQuery.isLoading ? (
            <SkeletonBlock className="h-64" />
          ) : forecastQuery.error ? (
            <ErrorStateCard
              title="5-Day forecast unavailable"
              message={extractApiError(forecastQuery.error).message}
              onRetry={() => void forecastQuery.refetch()}
            />
          ) : (
            <ul className="space-y-2">
              {forecastQuery.data?.daily.map((day) => (
                <li
                  key={day.date}
                  className="cc-muted-surface flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <WeatherConditionIcon
                      category={day.weatherCategory}
                      description={day.weatherDescription}
                      className="h-5 w-5 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--cc-text-primary)]">
                        {formatShortDate(day.date)}
                      </p>
                      <p className="truncate text-[11px] text-[var(--cc-text-muted)]">
                        {day.weatherDescription}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono-num font-semibold text-[var(--cc-text-primary)]">
                      {formatTemperature(day.temperatureMaxC, temperatureUnit)} /{' '}
                      <span className="text-[var(--cc-text-muted)]">
                        {formatTemperature(day.temperatureMinC, temperatureUnit)}
                      </span>
                    </p>
                    <p className="font-mono-num text-[11px] text-sky-400">
                      Rain prob: {formatNumber(day.precipitationProbabilityMaxPct, 0, '%')}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SurfaceCard>
      </div>

      {/* Bottom Grid: Trends + Anomaly Alerts + Map */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Recent Weather Trends & Stored Snapshots */}
        <SurfaceCard className="lg:col-span-4">
          <SectionHeader
            title="Recent Weather Trends"
            subtitle="Verified historical dataset stats & stored DB snapshots"
            icon={<TrendingUp className="h-4 w-4 text-emerald-400" />}
            action={
              <Link to="/analytics" className="text-xs font-medium text-sky-400 hover:underline">
                Analytics
              </Link>
            }
          />
          {trendsQuery.isLoading ? (
            <SkeletonBlock className="h-40" />
          ) : trendsQuery.data ? (
            <div className="space-y-3 text-xs">
              <div className="cc-muted-surface rounded-xl p-3">
                <p className="text-[11px] text-[var(--cc-text-muted)]">
                  Dataset Span ({trendsQuery.data.data.date_range[0]} → {trendsQuery.data.data.date_range[1]})
                </p>
                <p className="font-mono-num mt-1 text-base font-bold">
                  Mean {formatTemperature(trendsQuery.data.data.summary_stats.mean, temperatureUnit)}
                </p>
                <p className="font-mono-num mt-0.5 text-[11px] text-[var(--cc-text-muted)]">
                  Min {formatTemperature(trendsQuery.data.data.summary_stats.min, temperatureUnit)} • Max{' '}
                  {formatTemperature(trendsQuery.data.data.summary_stats.max, temperatureUnit)} • n=
                  {trendsQuery.data.data.sample_size}
                </p>
              </div>
              <p className="text-[11px] leading-relaxed text-[var(--cc-text-muted)]">
                {trendsQuery.data.data.caveat}
              </p>
            </div>
          ) : (
            <p className="text-xs text-[var(--cc-text-muted)]">
              {selectedLocation.name} is outside the 198 historical repository cities; stored snapshots count:{' '}
              <strong>{recordsQuery.data?.pagination.total ?? 0}</strong>.
            </p>
          )}
        </SurfaceCard>

        {/* Latest Anomaly Alerts */}
        <SurfaceCard className="lg:col-span-4">
          <SectionHeader
            title="Latest Anomaly Alerts"
            subtitle="Separated by data-quality errors, statistical outliers & events"
            icon={<AlertTriangle className="h-4 w-4 text-amber-400" />}
            action={
              <Link to="/anomalies" className="text-xs font-medium text-sky-400 hover:underline">
                Inspect All
              </Link>
            }
          />
          {liveAnomalyQuery.data && (
            <div
              data-testid="overview-live-anomaly-scan"
              className={`mb-3 rounded-xl border p-2.5 text-xs ${
                liveAnomalyQuery.data.data.total_anomalies_detected > 0
                  ? 'border-amber-500/35 bg-amber-500/10'
                  : 'border-emerald-500/30 bg-emerald-500/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--cc-text-primary)]">
                  Live Scan: {selectedLocation.name}
                </span>
                <StatusBadge
                  tone={liveAnomalyQuery.data.data.total_anomalies_detected > 0 ? 'amber' : 'emerald'}
                >
                  {liveAnomalyQuery.data.data.total_anomalies_detected > 0
                    ? `${liveAnomalyQuery.data.data.total_anomalies_detected} live flag`
                    : 'Normal Range (0 flags)'}
                </StatusBadge>
              </div>
              {liveAnomalyQuery.data.data.anomalies[0] && (
                <p className="mt-1 text-[11px] text-[var(--cc-text-secondary)]">
                  {liveAnomalyQuery.data.data.anomalies[0].explanation}
                </p>
              )}
            </div>
          )}
          {anomalyQuery.isLoading ? (
            <SkeletonBlock className="h-40" />
          ) : anomalyQuery.error ? (
            <ErrorStateCard
              title="Anomaly summary unavailable"
              message={extractApiError(anomalyQuery.error).message}
            />
          ) : (
            anomalyQuery.data && (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2">
                    <p className="font-mono-num text-lg font-bold text-rose-700 dark:text-rose-300">
                      {anomalyQuery.data.data.counts_by_category.data_quality_error}
                    </p>
                    <p className="text-[10px] text-rose-800 dark:text-rose-200/80">Data Errors</p>
                  </div>
                  <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-2">
                    <p className="font-mono-num text-lg font-bold text-indigo-700 dark:text-indigo-300">
                      {anomalyQuery.data.data.counts_by_category.isolation_forest_multivariate_anomalies}
                    </p>
                    <p className="text-[10px] text-indigo-800 dark:text-indigo-200/80">IForest</p>
                  </div>
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2">
                    <p className="font-mono-num text-lg font-bold text-amber-800 dark:text-amber-300">
                      {anomalyQuery.data.data.counts_by_category.potentially_unusual_meteorological_event}
                    </p>
                    <p className="text-[10px] text-amber-900 dark:text-amber-200/80">Events</p>
                  </div>
                </div>
                {anomalyQuery.data.data.top_isolation_forest_anomalies.slice(0, 2).map((item, i) => (
                  <div key={`${item.location}-${i}`} className="cc-muted-surface rounded-xl p-2.5">
                    <p className="font-semibold text-[var(--cc-text-primary)]">{item.location}</p>
                    <p className="mt-0.5 text-[11px] text-[var(--cc-text-muted)]">{item.explanation}</p>
                  </div>
                ))}
              </div>
            )
          )}
        </SurfaceCard>

        {/* Map Preview */}
        <div className="lg:col-span-4">
          {uiPreferences.showOverviewMap ? (
            <LocationMapCard location={selectedLocation} heightClass="h-44" title="Location Map Preview" />
          ) : (
            <SurfaceCard>
              <SectionHeader title="Map Preview Hidden" subtitle="Re-enable in Settings → Display Preferences" />
              <Link to="/settings" className="text-xs font-medium text-sky-400 hover:underline">
                Open Settings
              </Link>
            </SurfaceCard>
          )}
        </div>
      </div>
    </div>
  );
}
