import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Compass, Cpu, Database, Lock, RefreshCw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ErrorStateCard,
  SectionHeader,
  SkeletonBlock,
  StatusBadge,
  SurfaceCard,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import {
  useMlForecastQuery,
  useMlMetricsQuery,
  useMlModelsQuery,
  useMlStatusQuery,
} from '../hooks/useWeatherQueries';
import type { MlTargetVariable } from '../types/ml';
import type { SelectedLocation } from '../types/weather';
import { extractApiError } from '../utils/errors';
import { formatDateTime, mlTargetMeta } from '../utils/formatters';

const TARGET_OPTIONS: MlTargetVariable[] = [
  'temperature_celsius',
  'feels_like_celsius',
  'humidity',
  'wind_kph',
  'precip_mm',
];

const SAMPLE_ELIGIBLE_CITIES: SelectedLocation[] = [
  {
    name: 'New Delhi',
    country: 'India',
    countryCode: 'IN',
    latitude: 28.6,
    longitude: 77.2,
    timezone: 'Asia/Kolkata',
  },
  {
    name: 'Colombo',
    country: 'Sri Lanka',
    countryCode: 'LK',
    latitude: 6.9319,
    longitude: 79.8478,
    timezone: 'Asia/Colombo',
  },
  {
    name: 'London',
    country: 'United Kingdom',
    countryCode: 'GB',
    latitude: 51.5171,
    longitude: -0.1062,
    timezone: 'Europe/London',
  },
  {
    name: 'Tokyo',
    country: 'Japan',
    countryCode: 'JP',
    latitude: 35.6895,
    longitude: 139.6917,
    timezone: 'Asia/Tokyo',
  },
];

export function MlForecastPage() {
  const { selectedLocation, selectLocation, uiPreferences } = useAppContext();
  const [target, setTarget] = useState<MlTargetVariable>('temperature_celsius');
  const [useLiveSdkOrigin, setUseLiveSdkOrigin] = useState(false);

  const statusQuery = useMlStatusQuery();
  const modelsQuery = useMlModelsQuery();
  const metricsQuery = useMlMetricsQuery(target);
  const forecastQuery = useMlForecastQuery({
    location: selectedLocation,
    target,
    useLiveSdkOrigin,
  });

  const forecastError = forecastQuery.error ? extractApiError(forecastQuery.error) : null;
  const eligibleCount = modelsQuery.data?.data?.eligible_cities_count ?? 198;

  const targetBenchmark = metricsQuery.data?.data?.[target];
  const meta = mlTargetMeta(target);

  const benchmarkChartData = useMemo(() => {
    if (!targetBenchmark) return [];
    return Object.entries(targetBenchmark.benchmarks).map(([modelName, b]) => ({
      model: modelName.replace(/_baseline|_regression/g, '').replace('hist_gradient_boosting', 'HistGB'),
      valRmse: b.val.rmse,
      testRmse: b.test.rmse,
      testMae: b.test.mae,
    }));
  }, [targetBenchmark]);

  const featureImportanceData = useMemo(() => {
    if (!targetBenchmark) return [];
    const candidate =
      targetBenchmark.benchmarks[targetBenchmark.best_ml_candidate] ??
      targetBenchmark.benchmarks.xgboost ??
      targetBenchmark.benchmarks.random_forest;
    return (candidate?.feature_importance_top15 ?? []).slice(0, 10);
  }, [targetBenchmark]);

  const fcData = forecastQuery.data?.data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <StatusBadge tone="indigo">CLIMATECAST ML STATISTICAL MODEL (Distinct from Open-Meteo NWP)</StatusBadge>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            ML Forecasting & Evaluation — {selectedLocation.name}
          </h1>
          <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
            Chronologically evaluated models fit on cleaned Kaggle GlobalWeatherRepository snapshots with strict 48h purge gaps.
          </p>
        </div>
      </div>

      {/* Supported & Unsupported Horizon Disclosure + Controls */}
      <SurfaceCard>
        <SectionHeader
          title="Forecast Configuration & Horizon Feasibility"
          subtitle="Only empirically verified 24h daily snapshot horizons are enabled; 1h and 6h are intentionally blocked."
          icon={<Cpu className="h-4 w-4 text-indigo-400" />}
        />

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-6">
            <div>
              <label htmlFor="ml-target-select" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
                Target Weather Variable
              </label>
              <select
                id="ml-target-select"
                value={target}
                onChange={(e) => setTarget(e.target.value as MlTargetVariable)}
                className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs text-[var(--cc-text-primary)]"
              >
                {TARGET_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {mlTargetMeta(opt).label} ({mlTargetMeta(opt).unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--cc-text-secondary)]">
                <input
                  type="checkbox"
                  checked={useLiveSdkOrigin}
                  onChange={(e) => setUseLiveSdkOrigin(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-500 accent-sky-500"
                />
                Use Live Open-Meteo Python SDK Origin Conditions (<code>use_live_sdk_origin</code>)
              </label>
              <button
                type="button"
                onClick={() => void forecastQuery.refetch()}
                disabled={forecastQuery.isFetching}
                className="cc-focus-ring inline-flex items-center gap-1 rounded-xl border border-[var(--cc-border-strong)] px-3 py-1.5 text-xs font-medium hover:border-sky-400"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${forecastQuery.isFetching ? 'animate-spin' : ''}`} />
                Re-run Inference
              </button>
            </div>
          </div>

          <div className="space-y-2 lg:col-span-6">
            <p className="text-xs font-medium text-[var(--cc-text-secondary)]">Horizon Support Matrix</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/12 p-2.5 text-xs">
                <p className="flex items-center gap-1 font-semibold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> 24h Horizon
                </p>
                <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-200/80">
                  Supported (98.91% daily pairs)
                </p>
              </div>
              <div
                aria-disabled="true"
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)]/60 p-2.5 text-xs opacity-75"
              >
                <p className="flex items-center gap-1 font-semibold text-[var(--cc-text-muted)]">
                  <Lock className="h-3.5 w-3.5" /> 6h (Unsupported)
                </p>
                <p className="mt-1 text-[10px] text-[var(--cc-text-muted)]">
                  ~0.11% 5–7h pairs; rejected (422)
                </p>
              </div>
              <div
                aria-disabled="true"
                className="rounded-xl border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)]/60 p-2.5 text-xs opacity-75"
              >
                <p className="flex items-center gap-1 font-semibold text-[var(--cc-text-muted)]">
                  <Lock className="h-3.5 w-3.5" /> 1h (Unsupported)
                </p>
                <p className="mt-1 text-[10px] text-[var(--cc-text-muted)]">
                  &lt;0.01% hourly pairs; rejected (422)
                </p>
              </div>
            </div>
          </div>
        </div>

        {meta.limitationNote && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>{meta.limitationNote}</span>
          </div>
        )}
      </SurfaceCard>

      {/* Inference Result Card */}
      {forecastQuery.isLoading ? (
        <SkeletonBlock className="h-44" />
      ) : forecastError?.code === 'UNSUPPORTED_LOCATION' ? (
        <SurfaceCard className="border-amber-500/35 bg-amber-500/10">
          <div className="flex items-start gap-3">
            <Compass className="mt-0.5 h-5 w-5 shrink-0 text-amber-500 dark:text-amber-300" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                  Location outside the {eligibleCount}-city ML training scope
                </h2>
                <code className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[11px] text-amber-900 dark:text-amber-200">
                  UNSUPPORTED_LOCATION
                </code>
              </div>
              <p className="text-xs text-amber-900/90 dark:text-amber-100/90">{forecastError.message}</p>
              <p className="text-xs text-[var(--cc-text-secondary)]">
                ClimateCast ML models enforce a 100 km proximity limit around the {eligibleCount} cities meeting
                historical quality criteria rather than guessing predictions for unseen cities. Open-Meteo Live Weather
                and 5-Day NWP Forecasts still work globally for <strong>{selectedLocation.name}</strong>.
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-medium text-[var(--cc-text-muted)]">
                  Switch to a supported ML city:
                </span>
                {SAMPLE_ELIGIBLE_CITIES.map((city) => (
                  <button
                    key={city.name}
                    type="button"
                    onClick={() => selectLocation(city)}
                    className="cc-focus-ring rounded-lg border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-xs font-medium text-amber-900 transition hover:bg-amber-500/25 dark:text-amber-100"
                  >
                    {city.name}, {city.country}
                  </button>
                ))}
                <Link
                  to="/forecast"
                  className="cc-focus-ring rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1 text-xs font-medium text-sky-700 transition hover:bg-sky-500/25 dark:text-sky-200"
                >
                  Open 5-Day Open-Meteo Forecast
                </Link>
              </div>
            </div>
          </div>
        </SurfaceCard>
      ) : forecastError ? (
        <ErrorStateCard
          title="ML forecast cannot be generated for this selection"
          message={forecastError.message}
          code={forecastError.code}
          onRetry={() => void forecastQuery.refetch()}
        />
      ) : (
        fcData && (
          <div className="grid gap-4 lg:grid-cols-12">
            <SurfaceCard className="bg-gradient-to-br from-indigo-500/12 to-transparent lg:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-[var(--cc-text-muted)]">
                    Predicted 24h {meta.label} for <strong>{fcData.location.city_id}</strong>
                  </p>
                  <p className="font-mono-num mt-2 text-4xl font-bold text-indigo-700 dark:text-indigo-300">
                    {fcData.prediction.value} {fcData.prediction.unit}
                  </p>
                  {fcData.prediction.origin_observed_value !== null && (
                    <p className="font-mono-num mt-1 text-xs text-[var(--cc-text-secondary)]">
                      Origin Observed Value: {fcData.prediction.origin_observed_value} {fcData.prediction.unit}
                    </p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <StatusBadge tone="indigo">
                    {fcData.model_name} ({fcData.model_version})
                  </StatusBadge>
                  <StatusBadge tone={fcData.beats_baselines_on_test ? 'emerald' : 'amber'}>
                    {fcData.beats_baselines_on_test ? 'Beats Baselines on Test' : 'Baseline Selected Honestly'}
                  </StatusBadge>
                </div>
              </div>

              {uiPreferences.showConfidenceIntervals && (
                <div className="cc-muted-surface mt-4 rounded-xl p-3 text-xs">
                  <p className="font-semibold text-[var(--cc-text-primary)]">
                    90% Empirical Residual Interval:{' '}
                    <span className="font-mono-num">
                      [{fcData.confidence_interval_90pct.lower}, {fcData.confidence_interval_90pct.upper}] {fcData.prediction.unit}
                    </span>
                  </p>
                  <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">
                    {fcData.confidence_interval_90pct.basis} (Val Residual Std:{' '}
                    {fcData.confidence_interval_90pct.validation_residual_std})
                  </p>
                </div>
              )}

              <div className="mt-4 grid gap-2 text-[11px] text-[var(--cc-text-muted)] sm:grid-cols-2">
                <p>
                  Origin Input Source: <strong className="text-[var(--cc-text-secondary)]">{fcData.data_provenance.origin_features_source}</strong>
                </p>
                <p>
                  Origin Timestamp: <strong className="font-mono-num">{formatDateTime(fcData.prediction_timestamp.origin_timestamp_utc)}</strong>
                </p>
                <p>
                  Target Timestamp: <strong className="font-mono-num">{formatDateTime(fcData.prediction_timestamp.target_timestamp_utc)}</strong>
                </p>
                <p>
                  Matched Distance: <strong className="font-mono-num">{fcData.location.distance_km} km</strong> ({fcData.location.observation_count} historical rows)
                </p>
              </div>
            </SurfaceCard>

            <SurfaceCard className="lg:col-span-5">
              <SectionHeader
                title="Training Provenance & Coverage"
                icon={<Database className="h-4 w-4 text-sky-400" />}
              />
              <div className="space-y-2 text-xs text-[var(--cc-text-secondary)]">
                <p>
                  <strong>Eligible Cities:</strong> {statusQuery.data?.eligible_cities_count ?? 198} cities (&ge;180 unique days, &ge;75% coverage)
                </p>
                <p>
                  <strong>Training Span:</strong>{' '}
                  <span className="font-mono-num">
                    {fcData.training_data_range[0].slice(0, 10)} → {fcData.training_data_range[1].slice(0, 10)}
                  </span>
                </p>
                {targetBenchmark && (
                  <p>
                    <strong>Split Sizes:</strong>{' '}
                    <span className="font-mono-num">
                      Train {targetBenchmark.splits.train_rows.toLocaleString()} / Val{' '}
                      {targetBenchmark.splits.val_rows.toLocaleString()} / Test{' '}
                      {targetBenchmark.splits.test_rows.toLocaleString()}
                    </span>{' '}
                    ({targetBenchmark.splits.gap_hours_train_val}h purge gaps)
                  </p>
                )}
                <p className="text-[11px] text-[var(--cc-text-muted)]">{fcData.data_provenance.note}</p>
                {modelsQuery.data && (
                  <p className="font-mono-num truncate text-[10px] text-[var(--cc-text-muted)]">
                    Raw Dataset SHA-256: {modelsQuery.data.data.raw_dataset_sha256}
                  </p>
                )}
              </div>
            </SurfaceCard>
          </div>
        )
      )}

      {/* Benchmarks Table & Charts */}
      {metricsQuery.isLoading ? (
        <SkeletonBlock className="h-72" />
      ) : (
        targetBenchmark && (
          <>
            <div className="grid gap-4 lg:grid-cols-2">
              <SurfaceCard>
                <SectionHeader
                  title="Validation vs Test RMSE by Candidate Model"
                  subtitle={`Chronological benchmark comparison for ${target}`}
                />
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={benchmarkChartData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                      <XAxis dataKey="model" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--cc-bg-surface)',
                          borderColor: 'var(--cc-border-strong)',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                        }}
                      />
                      <Legend />
                      <Bar dataKey="valRmse" fill="#38bdf8" name={`Val RMSE (${meta.unit})`} radius={[4, 4, 0, 0]} />
                      <Bar dataKey="testRmse" fill="#818cf8" name={`Test RMSE (${meta.unit})`} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </SurfaceCard>

              <SurfaceCard>
                <SectionHeader
                  title="Top Predictive Features"
                  subtitle={`Relative importances from ${targetBenchmark.best_ml_candidate}`}
                />
                {featureImportanceData.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--cc-text-muted)]">
                    Native impurity/coefficient importance unavailable for {targetBenchmark.best_ml_candidate}.
                  </p>
                ) : (
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={featureImportanceData}
                        layout="vertical"
                        margin={{ top: 5, right: 16, left: 32, bottom: 5 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                        <XAxis type="number" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <YAxis dataKey="feature" type="category" width={120} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: 'var(--cc-bg-surface)',
                            borderColor: 'var(--cc-border-strong)',
                            borderRadius: '0.75rem',
                            fontSize: '12px',
                          }}
                        />
                        <Bar dataKey="importance" fill="#10b981" radius={[0, 4, 4, 0]} name="Relative Importance" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </SurfaceCard>
            </div>

            <SurfaceCard>
              <SectionHeader title={`Complete Benchmark Matrix — ${target} (24h)`} />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="border-b border-[var(--cc-border)] text-[var(--cc-text-muted)]">
                    <tr>
                      <th className="py-2 pr-4">Model</th>
                      <th className="py-2 pr-4">Val MAE</th>
                      <th className="py-2 pr-4">Val RMSE</th>
                      <th className="py-2 pr-4">Test MAE</th>
                      <th className="py-2 pr-4">Test RMSE</th>
                      <th className="py-2 pr-4">Test MedAE</th>
                      <th className="py-2 pr-4">Test R²</th>
                      {target === 'humidity' && <th className="py-2">Test MAPE %</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cc-border)] font-mono-num">
                    {Object.entries(targetBenchmark.benchmarks).map(([name, bm]) => {
                      const isWinner = name === targetBenchmark.selected_model;
                      return (
                        <tr key={name} className={isWinner ? 'bg-indigo-500/10 font-semibold' : ''}>
                          <td className="font-sans py-2 pr-4">
                            {name} {isWinner && <StatusBadge tone="indigo">Selected</StatusBadge>}
                          </td>
                          <td className="py-2 pr-4">{bm.val.mae}</td>
                          <td className="py-2 pr-4">{bm.val.rmse}</td>
                          <td className="py-2 pr-4">{bm.test.mae}</td>
                          <td className="py-2 pr-4">{bm.test.rmse}</td>
                          <td className="py-2 pr-4">{bm.test.medae}</td>
                          <td className="py-2 pr-4">{bm.test.r2 ?? 'N/A'}</td>
                          {target === 'humidity' && <td className="py-2">{bm.test.mape_pct ?? 'N/A'}%</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {targetBenchmark.arima_benchmark_sample.length > 0 && (
                <div className="mt-5 border-t border-[var(--cc-border)] pt-4">
                  <p className="mb-2 text-xs font-semibold text-[var(--cc-text-secondary)]">
                    Univariate ARIMA(1,1,1) vs Persistence Sample (130 held-out test steps per city)
                  </p>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {targetBenchmark.arima_benchmark_sample.map((row) => (
                      <div key={row.city_id} className="cc-muted-surface rounded-xl p-3 text-xs">
                        <p className="font-semibold">{row.city_id}</p>
                        <p className="font-mono-num mt-1 text-[11px] text-[var(--cc-text-muted)]">
                          ARIMA RMSE: {row.arima_1_1_1?.rmse ?? 'Error'} • Persistence RMSE:{' '}
                          {row.persistence_same_window?.rmse ?? 'N/A'}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </SurfaceCard>
          </>
        )
      )}
    </div>
  );
}
