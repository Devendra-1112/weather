import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, GitCompare, Info } from 'lucide-react';
import {
  Area,
  AreaChart,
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
import { useAnalyticsTrendsQuery } from '../hooks/useWeatherQueries';
import { compareAnalyticsCities } from '../services/mlApi';
import type { AnalyticsVariable } from '../types/ml';
import { extractApiError } from '../utils/errors';

const ANALYTICS_VARIABLES: Array<{ value: AnalyticsVariable; label: string }> = [
  { value: 'temperature_celsius', label: 'Temperature (°C)' },
  { value: 'feels_like_celsius', label: 'Feels-Like Temperature (°C)' },
  { value: 'humidity', label: 'Humidity (%)' },
  { value: 'wind_kph', label: 'Wind Speed (km/h)' },
  { value: 'precip_mm', label: 'Precipitation (mm)' },
  { value: 'pressure_mb', label: 'Pressure (mb)' },
  { value: 'air_quality_PM2.5', label: 'PM2.5 (µg/m³)' },
  { value: 'air_quality_Ozone', label: 'Ozone O3 (µg/m³)' },
];

export function AnalyticsPage() {
  const [variable, setVariable] = useState<AnalyticsVariable>('temperature_celsius');
  const [cityFilter, setCityFilter] = useState('');
  const [appliedCity, setAppliedCity] = useState<string | undefined>(undefined);

  const [cityA, setCityA] = useState('New Delhi');
  const [cityB, setCityB] = useState('Vestmannaeyjar');
  const [appliedPair, setAppliedPair] = useState({ cityA: 'New Delhi', cityB: 'Vestmannaeyjar' });

  const trendsQuery = useAnalyticsTrendsQuery({ variable, city: appliedCity });
  const compareQuery = useQuery({
    queryKey: ['ml', 'analytics', 'compare', appliedPair.cityA, appliedPair.cityB],
    queryFn: () =>
      compareAnalyticsCities({ city: appliedPair.cityA, compare_with: appliedPair.cityB }),
    retry: false,
    staleTime: 300_000,
  });

  const handleApplyFilter = (e: FormEvent) => {
    e.preventDefault();
    setAppliedCity(cityFilter.trim() || undefined);
  };

  const handleCompareCities = (e: FormEvent) => {
    e.preventDefault();
    const nextA = cityA.trim();
    const nextB = cityB.trim();
    if (!nextA || !nextB) return;
    if (nextA === appliedPair.cityA && nextB === appliedPair.cityB) {
      void compareQuery.refetch();
    } else {
      setAppliedPair({ cityA: nextA, cityB: nextB });
    }
  };

  const trend = trendsQuery.data?.data;
  const cmpData = compareQuery.data?.data;

  return (
    <div className="space-y-6">
      <div>
        <StatusBadge tone="indigo">Observed Historical Repository Analytics (2024-05 to 2026-10)</StatusBadge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Climate & Historical Weather Analytics
        </h1>
        <p className="mt-1 flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300">
          <Info className="h-3.5 w-3.5 shrink-0" />
          Observed trends cover ~2.4 years (seasonal & inter-annual variability only) and do NOT establish long-term climate change.
        </p>
      </div>

      {/* Controls */}
      <SurfaceCard>
        <form onSubmit={handleApplyFilter} className="flex flex-wrap items-end gap-4">
          <div className="min-w-[200px] flex-1">
            <label htmlFor="ana-var" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
              Analytics Variable
            </label>
            <select
              id="ana-var"
              value={variable}
              onChange={(e) => setVariable(e.target.value as AnalyticsVariable)}
              className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs"
            >
              {ANALYTICS_VARIABLES.map((v) => (
                <option key={v.value} value={v.value}>
                  {v.label}
                </option>
              ))}
            </select>
          </div>
          <div className="min-w-[200px] flex-1">
            <label htmlFor="ana-city" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
              City Scope (blank = All 198 Eligible Cities)
            </label>
            <input
              id="ana-city"
              type="text"
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
              placeholder="e.g. New Delhi, London, Tokyo..."
              className="cc-focus-ring mt-1 w-full rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              className="cc-focus-ring rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
            >
              Apply Scope
            </button>
            {appliedCity && (
              <button
                type="button"
                onClick={() => {
                  setCityFilter('');
                  setAppliedCity(undefined);
                }}
                className="rounded-xl border border-[var(--cc-border)] px-3 py-2 text-xs"
              >
                Global
              </button>
            )}
          </div>
        </form>
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--cc-text-muted)]">
          <span>Quick scope:</span>
          {[
            { label: 'Global (All 198 Cities)', value: '' },
            { label: 'New Delhi', value: 'New Delhi' },
            { label: 'London', value: 'London' },
            { label: 'Tokyo', value: 'Tokyo' },
            { label: 'Colombo', value: 'Colombo' },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setCityFilter(preset.value);
                setAppliedCity(preset.value || undefined);
              }}
              className="cc-focus-ring rounded-lg border border-[var(--cc-border)] px-2 py-0.5 text-[11px] text-[var(--cc-text-secondary)] hover:border-sky-400 hover:text-[var(--cc-text-primary)]"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </SurfaceCard>

      {trendsQuery.isLoading ? (
        <SkeletonBlock className="h-72" />
      ) : trendsQuery.error ? (
        <ErrorStateCard
          title="Analytics query error"
          message={extractApiError(trendsQuery.error).message}
          code={extractApiError(trendsQuery.error).code}
          onRetry={() => void trendsQuery.refetch()}
        />
      ) : (
        trend && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <SurfaceCard>
                <p className="text-xs text-[var(--cc-text-muted)]">Scope & Sample Size</p>
                <p className="mt-1 text-base font-bold">{trend.scope}</p>
                <p className="font-mono-num mt-1 text-xs text-[var(--cc-text-secondary)]">
                  n={trend.sample_size.toLocaleString()} ({trend.unique_dates_covered} unique days)
                </p>
              </SurfaceCard>
              <SurfaceCard>
                <p className="text-xs text-[var(--cc-text-muted)]">Dataset Mean / Median</p>
                <p className="font-mono-num mt-1 text-2xl font-bold">
                  {trend.summary_stats.mean} / {trend.summary_stats.median}
                </p>
                <p className="font-mono-num mt-1 text-[11px] text-[var(--cc-text-muted)]">Std: {trend.summary_stats.std}</p>
              </SurfaceCard>
              <SurfaceCard>
                <p className="text-xs text-[var(--cc-text-muted)]">Observed Range</p>
                <p className="font-mono-num mt-1 text-2xl font-bold">
                  {trend.summary_stats.min} → {trend.summary_stats.max}
                </p>
                <p className="font-mono-num mt-1 text-[11px] text-[var(--cc-text-muted)]">
                  {trend.date_range[0]} to {trend.date_range[1]}
                </p>
              </SurfaceCard>
              <SurfaceCard>
                <p className="text-xs text-[var(--cc-text-muted)]">Short-Term OLS Slope / Year</p>
                <p className="font-mono-num mt-1 text-2xl font-bold">
                  {trend.summary_stats.linear_slope_per_year ?? 'N/A'}
                </p>
                <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">~2.4y window only</p>
              </SurfaceCard>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <SurfaceCard>
                <SectionHeader
                  title="Monthly Observed Mean & Envelope"
                  subtitle={trend.caveat}
                  icon={<BarChart3 className="h-4 w-4 text-sky-400" />}
                />
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trend.monthly_trends} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                      <XAxis dataKey="year_month" tick={{ fontSize: 10, fill: '#94a3b8' }} interval="preserveStartEnd" />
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
                      <Area type="monotone" dataKey="max" stroke="#f97316" fill="transparent" name="Monthly Max" />
                      <Area type="monotone" dataKey="mean" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.2} name="Monthly Mean" />
                      <Area type="monotone" dataKey="min" stroke="#818cf8" fill="transparent" name="Monthly Min" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </SurfaceCard>

              <SurfaceCard>
                <SectionHeader title="Seasonal Breakdown & PM2.5 Spearman Correlations" />
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trend.seasonal_patterns} margin={{ top: 5, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                      <XAxis dataKey="season" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--cc-bg-surface)',
                          borderColor: 'var(--cc-border-strong)',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="mean" fill="#10b981" radius={[4, 4, 0, 0]} name="Seasonal Mean" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--cc-border)] pt-3">
                  <span className="text-[11px] font-semibold text-[var(--cc-text-muted)]">PM2.5 Spearman ρ:</span>
                  {Object.entries(trend.spearman_corr_with_pm2_5).map(([k, v]) => (
                    <StatusBadge key={k} tone="neutral">
                      {k}: {v}
                    </StatusBadge>
                  ))}
                </div>
              </SurfaceCard>
            </div>
          </>
        )
      )}

      {/* Historical Two-City Comparison */}
      <SurfaceCard>
        <SectionHeader
          title="Compare Two Eligible Cities (Historical Repository)"
          subtitle="Side-by-side verified averages for temperature, precipitation, and PM2.5"
          icon={<GitCompare className="h-4 w-4 text-indigo-400" />}
        />
        <form onSubmit={handleCompareCities} className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="cmp-a" className="block text-[11px] text-[var(--cc-text-muted)]">City A</label>
            <input
              id="cmp-a"
              type="text"
              value={cityA}
              onChange={(e) => setCityA(e.target.value)}
              className="mt-1 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs"
            />
          </div>
          <div>
            <label htmlFor="cmp-b" className="block text-[11px] text-[var(--cc-text-muted)]">City B</label>
            <input
              id="cmp-b"
              type="text"
              value={cityB}
              onChange={(e) => setCityB(e.target.value)}
              className="mt-1 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-1.5 text-xs"
            />
          </div>
          <button
            type="submit"
            disabled={compareQuery.isFetching}
            className="cc-focus-ring rounded-xl bg-indigo-500 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
          >
            {compareQuery.isFetching ? 'Comparing...' : 'Compare History'}
          </button>
        </form>

        {compareQuery.isLoading ? (
          <SkeletonBlock className="mt-4 h-28" />
        ) : compareQuery.error ? (
          <div className="mt-4">
            <ErrorStateCard
              title="City comparison unavailable"
              message={extractApiError(compareQuery.error, 'City comparison failed').message}
              onRetry={() => void compareQuery.refetch()}
            />
          </div>
        ) : (
          cmpData &&
          cmpData.cities.length > 0 && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {cmpData.cities.map((c) => (
                <div key={c.city.city_id} className="cc-muted-surface rounded-xl p-4 text-xs">
                  <p className="text-sm font-bold">{c.city.city_id}</p>
                  <p className="font-mono-num text-[11px] text-[var(--cc-text-muted)]">
                    n={c.sample_size} • {c.date_range[0]} → {c.date_range[1]}
                  </p>
                  <div className="mt-2 space-y-1 font-mono-num">
                    <p>Temperature Mean: <strong>{c.temperature_c.mean} °C</strong> (Min {c.temperature_c.min}, Max {c.temperature_c.max})</p>
                    <p>Precipitation Mean: <strong>{c.precip_mm.mean} mm</strong> (Max {c.precip_mm.max} mm)</p>
                    <p>PM2.5 Mean: <strong>{c.pm2_5.mean} µg/m³</strong> (Max {c.pm2_5.max} µg/m³)</p>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </SurfaceCard>
    </div>
  );
}
