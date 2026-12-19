import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Info,
  Radio,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  ErrorStateCard,
  SectionHeader,
  SkeletonBlock,
  StatusBadge,
  SurfaceCard,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import {
  useAirQualityQuery,
  useAnomalySummaryQuery,
  useCurrentWeatherQuery,
  useSecondaryWeatherQuery,
} from '../hooks/useWeatherQueries';
import { detectAnomalies } from '../services/mlApi';
import type { AnomalyCategory, AnomalyDetectResponse, AnomalyFinding } from '../types/ml';
import { extractApiError } from '../utils/errors';
import { buildLiveAnomalyObservation } from '../utils/formatters';

type TabCategory = AnomalyCategory | 'all';

function categoryBadge(cat: AnomalyCategory) {
  if (cat === 'data_quality_error') {
    return <StatusBadge tone="rose">Data Quality Error</StatusBadge>;
  }
  if (cat === 'statistical_anomaly') {
    return <StatusBadge tone="indigo">Statistical Outlier</StatusBadge>;
  }
  return <StatusBadge tone="amber">Unusual Meteorological Event</StatusBadge>;
}

function AnomalyRowsTable({ rows }: { rows: AnomalyFinding[] }) {
  if (rows.length === 0) {
    return <p className="py-6 text-center text-xs text-[var(--cc-text-muted)]">No anomaly records in this category.</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[780px] text-left text-xs">
        <thead className="border-b border-[var(--cc-border)] text-[var(--cc-text-muted)]">
          <tr>
            <th className="py-2 pr-4">Category</th>
            <th className="py-2 pr-4">Location</th>
            <th className="py-2 pr-4">Timestamp</th>
            <th className="py-2 pr-4">Variable & Value</th>
            <th className="py-2 pr-4">Method & Severity</th>
            <th className="py-2">Explanation</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--cc-border)]">
          {rows.map((a, idx) => (
            <tr key={`${a.location}-${a.timestamp}-${a.variable}-${idx}`}>
              <td className="py-2.5 pr-4">{categoryBadge(a.category)}</td>
              <td className="py-2.5 pr-4 font-medium">{a.location}</td>
              <td className="font-mono-num py-2.5 pr-4 text-[11px] text-[var(--cc-text-muted)]">{a.timestamp}</td>
              <td className="font-mono-num py-2.5 pr-4">
                <span className="text-[var(--cc-text-secondary)]">{a.variable}:</span>{' '}
                <strong>{a.observed_value ?? 'Unavailable'}</strong>
              </td>
              <td className="py-2.5 pr-4 text-[11px]">
                <code>{a.detection_method}</code> ({a.severity}, score {a.anomaly_score})
              </td>
              <td className="max-w-sm py-2.5 text-[11px] text-[var(--cc-text-secondary)]">{a.explanation}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AnomalyDetectionPage() {
  const { selectedLocation } = useAppContext();
  const summaryQuery = useAnomalySummaryQuery();
  const currentQuery = useCurrentWeatherQuery(selectedLocation);
  const secondaryQuery = useSecondaryWeatherQuery(selectedLocation);
  const aqiQuery = useAirQualityQuery(selectedLocation);
  const [activeTab, setActiveTab] = useState<TabCategory>('all');
  const [statSource, setStatSource] = useState<'iforest' | 'rolling'>('iforest');

  const cur = currentQuery.data?.current;
  const secObs = secondaryQuery.data?.available ? secondaryQuery.data.observation : null;
  const aqiCur = aqiQuery.data?.current;

  const liveScanQuery = useQuery({
    queryKey: [
      'ml',
      'anomalies',
      'liveStation',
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

  // Interactive observation evaluator
  const [obsTemp, setObsTemp] = useState('46.5');
  const [obsWind, setObsWind] = useState('22');
  const [obsPressure, setObsPressure] = useState('1010');
  const [obsPm25, setObsPm25] = useState('210');
  const [obsCo, setObsCo] = useState('300');
  const [detecting, setDetecting] = useState(false);
  const [detectResult, setDetectResult] = useState<AnomalyDetectResponse['data'] | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);

  const syncScreenerFromLive = () => {
    if (cur?.temperatureC != null) setObsTemp(String(cur.temperatureC));
    if (cur?.windSpeedKph != null) setObsWind(String(cur.windSpeedKph));
    if (secObs?.pressureMb != null) setObsPressure(String(secObs.pressureMb));
    if (aqiCur?.pollutants.pm2_5 != null) setObsPm25(String(aqiCur.pollutants.pm2_5));
    if (aqiCur?.pollutants.carbon_monoxide != null) setObsCo(String(aqiCur.pollutants.carbon_monoxide));
  };

  const handleDetectCustom = async (e: FormEvent) => {
    e.preventDefault();
    setDetecting(true);
    setDetectError(null);
    try {
      const res = await detectAnomalies([
        {
          city_id: selectedLocation.name,
          timestamp_utc: new Date().toISOString(),
          temperature_celsius: Number(obsTemp),
          wind_kph: Number(obsWind),
          pressure_mb: Number(obsPressure),
          'air_quality_PM2.5': Number(obsPm25),
          air_quality_Carbon_Monoxide: Number(obsCo),
        },
      ]);
      setDetectResult(res.data);
    } catch (err) {
      setDetectError(extractApiError(err, 'Anomaly scan failed').message);
    } finally {
      setDetecting(false);
    }
  };

  const summary = summaryQuery.data?.data;

  const displayedRows: AnomalyFinding[] = (() => {
    if (!summary) return [];
    if (activeTab === 'data_quality_error') return summary.data_quality_errors_all;
    if (activeTab === 'potentially_unusual_meteorological_event') return summary.top_meteorological_events_sample;
    if (activeTab === 'statistical_anomaly') {
      return statSource === 'iforest'
        ? summary.top_isolation_forest_anomalies
        : summary.top_rolling_statistical_anomalies;
    }
    return [
      ...summary.data_quality_errors_all.slice(0, 5),
      ...summary.top_isolation_forest_anomalies.slice(0, 5),
      ...summary.top_meteorological_events_sample.slice(0, 5),
    ];
  })();

  return (
    <div className="space-y-6">
      <div>
        <StatusBadge tone="amber">Multi-Layer Anomaly Diagnostics (Data Errors vs Statistical Outliers vs Extremes)</StatusBadge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Anomaly Detection & Data-Quality Audit
        </h1>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--cc-text-muted)]">
          <Info className="h-3.5 w-3.5 text-sky-400" />
          Statistical outliers (rolling 14-day MAD Z-score and Isolation Forest) are separated explicitly from physical data-quality errors and hazardous weather events.
        </p>
      </div>

      {/* Real-Time Selected Location Telemetry Scan */}
      <SurfaceCard data-testid="live-station-anomaly-card">
        <SectionHeader
          title={`Live Station Telemetry Scan — ${selectedLocation.name}`}
          subtitle="Automatically evaluates live Open-Meteo, WeatherAPI pressure, and AQI pollutants against validation rules & Isolation Forest"
          icon={<Radio className="h-4 w-4 text-emerald-400" />}
          action={
            liveScanQuery.data && (
              <StatusBadge
                tone={liveScanQuery.data.data.total_anomalies_detected > 0 ? 'amber' : 'emerald'}
              >
                {liveScanQuery.data.data.total_anomalies_detected > 0
                  ? `${liveScanQuery.data.data.total_anomalies_detected} Flag(s) Detected`
                  : '0 Flags — Normal Telemetry Range'}
              </StatusBadge>
            )
          }
        />
        {currentQuery.isLoading || liveScanQuery.isLoading ? (
          <SkeletonBlock className="h-16" />
        ) : liveScanQuery.error ? (
          <ErrorStateCard
            title="Live station anomaly scan unavailable"
            message={extractApiError(liveScanQuery.error).message}
            onRetry={() => void liveScanQuery.refetch()}
          />
        ) : (
          liveScanQuery.data && (
            <div className="space-y-3">
              <div className="font-mono-num flex flex-wrap gap-2 text-[11px] text-[var(--cc-text-secondary)]">
                <span className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] px-2.5 py-1">
                  Temp: {cur?.temperatureC ?? 'N/A'} °C
                </span>
                <span className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] px-2.5 py-1">
                  Wind: {cur?.windSpeedKph ?? 'N/A'} km/h
                </span>
                <span className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] px-2.5 py-1">
                  Pressure: {secObs?.pressureMb ?? 'N/A'} mb
                </span>
                <span className="rounded-lg border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] px-2.5 py-1">
                  PM2.5: {aqiCur?.pollutants.pm2_5 ?? 'N/A'} µg/m³
                </span>
              </div>
              {liveScanQuery.data.data.anomalies.length > 0 && (
                <AnomalyRowsTable rows={liveScanQuery.data.data.anomalies} />
              )}
            </div>
          )
        )}
      </SurfaceCard>

      {summaryQuery.isLoading ? (
        <SkeletonBlock className="h-44" />
      ) : summaryQuery.error ? (
        <ErrorStateCard
          title="Anomaly summary unavailable"
          message={extractApiError(summaryQuery.error).message}
          onRetry={() => void summaryQuery.refetch()}
        />
      ) : (
        summary && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <SurfaceCard>
                <div className="flex items-center justify-between text-xs text-rose-400">
                  <span>Data-Quality Errors</span>
                  <AlertOctagon className="h-4 w-4" />
                </div>
                <p className="font-mono-num mt-2 text-3xl font-bold">
                  {summary.counts_by_category.data_quality_error}
                </p>
                <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">
                  Sentinels & physically impossible sensor faults
                </p>
              </SurfaceCard>

              <SurfaceCard>
                <div className="flex items-center justify-between text-xs text-amber-400">
                  <span>Unusual Meteo Events</span>
                  <ShieldAlert className="h-4 w-4" />
                </div>
                <p className="font-mono-num mt-2 text-3xl font-bold">
                  {summary.counts_by_category.potentially_unusual_meteorological_event.toLocaleString()}
                </p>
                <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">
                  Plausible extremes (PM2.5 haze, gales, heat, altitude low mb)
                </p>
              </SurfaceCard>

              <SurfaceCard>
                <div className="flex items-center justify-between text-xs text-indigo-400">
                  <span>Rolling 14d MAD Outliers</span>
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <p className="font-mono-num mt-2 text-3xl font-bold">
                  {summary.counts_by_category.rolling_14d_temperature_statistical_anomalies.toLocaleString()}
                </p>
                <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">
                  Causal temperature swings (|Z| &gt;= 4.0)
                </p>
              </SurfaceCard>

              <SurfaceCard>
                <div className="flex items-center justify-between text-xs text-sky-400">
                  <span>Isolation Forest Flags</span>
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <p className="font-mono-num mt-2 text-3xl font-bold">
                  {summary.counts_by_category.isolation_forest_multivariate_anomalies.toLocaleString()}
                </p>
                <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">
                  {summary.isolation_forest_model.flagged_pct}% of {summary.cleaned_eligible_rows_audited.toLocaleString()} cleaned rows
                </p>
              </SurfaceCard>
            </div>

            <SurfaceCard>
              <SectionHeader
                title="Audited Anomaly Records"
                subtitle={`Audited ${summary.raw_rows_audited.toLocaleString()} raw rows and ${summary.cleaned_eligible_rows_audited.toLocaleString()} cleaned rows`}
                action={
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['all', 'Sample Overview'],
                        ['data_quality_error', 'Data-Quality Errors'],
                        ['statistical_anomaly', 'Statistical Outliers'],
                        ['potentially_unusual_meteorological_event', 'Meteorological Events'],
                      ] as const
                    ).map(([id, lbl]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setActiveTab(id)}
                        className={`cc-focus-ring rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                          activeTab === id
                            ? 'bg-sky-500 text-slate-950'
                            : 'border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)] text-[var(--cc-text-secondary)]'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                }
              />

              {activeTab === 'statistical_anomaly' && (
                <div className="mb-3 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStatSource('iforest')}
                    className={`rounded-lg px-2.5 py-1 text-xs ${
                      statSource === 'iforest' ? 'bg-indigo-500 text-white' : 'cc-muted-surface'
                    }`}
                  >
                    Isolation Forest Top 15
                  </button>
                  <button
                    type="button"
                    onClick={() => setStatSource('rolling')}
                    className={`rounded-lg px-2.5 py-1 text-xs ${
                      statSource === 'rolling' ? 'bg-indigo-500 text-white' : 'cc-muted-surface'
                    }`}
                  >
                    Rolling 14d MAD Top 20
                  </button>
                </div>
              )}

              <AnomalyRowsTable rows={displayedRows} />
            </SurfaceCard>
          </>
        )
      )}

      {/* Interactive Live Anomaly Screener */}
      <SurfaceCard>
        <SectionHeader
          title="Live Observation Anomaly Screener"
          subtitle="Test arbitrary sensor readings against physical range validation rules & the trained Isolation Forest pipeline"
          action={
            <button
              type="button"
              onClick={syncScreenerFromLive}
              disabled={!cur}
              className="cc-focus-ring inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs font-medium text-[var(--cc-text-secondary)] transition hover:border-sky-400 hover:text-[var(--cc-text-primary)] disabled:opacity-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Load Live Reading
            </button>
          }
        />
        <form onSubmit={handleDetectCustom} className="grid gap-3 sm:grid-cols-6">
          <div>
            <label htmlFor="anom-temp" className="block text-[11px] text-[var(--cc-text-muted)]">Temp (°C)</label>
            <input
              id="anom-temp"
              type="number"
              step="0.1"
              value={obsTemp}
              onChange={(e) => setObsTemp(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="anom-wind" className="block text-[11px] text-[var(--cc-text-muted)]">Wind (km/h)</label>
            <input
              id="anom-wind"
              type="number"
              step="0.1"
              value={obsWind}
              onChange={(e) => setObsWind(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="anom-pres" className="block text-[11px] text-[var(--cc-text-muted)]">Pressure (mb)</label>
            <input
              id="anom-pres"
              type="number"
              step="0.1"
              value={obsPressure}
              onChange={(e) => setObsPressure(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="anom-pm25" className="block text-[11px] text-[var(--cc-text-muted)]">PM2.5 (µg/m³)</label>
            <input
              id="anom-pm25"
              type="number"
              step="0.1"
              value={obsPm25}
              onChange={(e) => setObsPm25(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="anom-co" className="block text-[11px] text-[var(--cc-text-muted)]">CO (µg/m³)</label>
            <input
              id="anom-co"
              type="number"
              step="0.1"
              value={obsCo}
              onChange={(e) => setObsCo(e.target.value)}
              className="mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={detecting}
              className="cc-focus-ring w-full rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
            >
              {detecting ? 'Scanning...' : 'Scan Observation'}
            </button>
          </div>
        </form>

        {detectError && <p className="mt-3 text-xs text-rose-400">{detectError}</p>}
        {detectResult && (
          <div className="mt-4 space-y-3">
            <p className="text-xs text-[var(--cc-text-secondary)]">
              Evaluated {detectResult.observations_evaluated} observation • Total flagged:{' '}
              <strong>{detectResult.total_anomalies_detected}</strong> (Isolation Forest applied:{' '}
              {String(detectResult.isolation_forest_applied)})
            </p>
            <AnomalyRowsTable rows={detectResult.anomalies} />
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
