import { useMemo, useState, type FormEvent } from 'react';
import { Calendar, CloudRain, History, Wind } from 'lucide-react';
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
  EmptyStateCard,
  ErrorStateCard,
  FreshnessBar,
  SectionHeader,
  SkeletonBlock,
  StatusBadge,
  SurfaceCard,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import { useHistoricalWeatherQuery } from '../hooks/useWeatherQueries';
import { extractApiError } from '../utils/errors';
import {
  convertPrecipitation,
  convertTemperature,
  convertWindSpeed,
  formatNumber,
  formatPrecipitation,
  formatTemperature,
  formatWindSpeed,
  precipUnitSymbol,
  tempUnitSymbol,
  windUnitSymbol,
} from '../utils/formatters';

function defaultHistoricalDates(): { start: string; end: string } {
  const end = new Date(Date.now() - 2 * 86_400_000);
  const start = new Date(end.getTime() - 29 * 86_400_000);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

export function HistoricalWeatherPage() {
  const { selectedLocation, temperatureUnit, windSpeedUnit, precipitationUnit } = useAppContext();
  const initial = useMemo(() => defaultHistoricalDates(), []);
  const [draftStart, setDraftStart] = useState(initial.start);
  const [draftEnd, setDraftEnd] = useState(initial.end);
  const [activeRange, setActiveRange] = useState(initial);
  const [validationErr, setValidationErr] = useState<string | null>(null);

  const histQuery = useHistoricalWeatherQuery(
    selectedLocation,
    activeRange.start,
    activeRange.end,
    !validationErr
  );

  const handleApplyRange = (e: FormEvent) => {
    e.preventDefault();
    if (!draftStart || !draftEnd) {
      setValidationErr('Select both start_date and end_date.');
      return;
    }
    if (draftStart < '1940-01-01') {
      setValidationErr('Open-Meteo ERA5 archive begins at 1940-01-01.');
      return;
    }
    if (draftStart > draftEnd) {
      setValidationErr('Start date must be on or before end date.');
      return;
    }
    const diffDays = Math.floor((Date.parse(draftEnd) - Date.parse(draftStart)) / 86_400_000) + 1;
    if (diffDays > 366) {
      setValidationErr(`Date range (${diffDays} days) cannot exceed 366 days per query.`);
      return;
    }
    setValidationErr(null);
    setActiveRange({ start: draftStart, end: draftEnd });
  };

  const chartRows = useMemo(() => {
    return (histQuery.data?.daily ?? []).map((d) => ({
      date: d.date,
      tempMax: convertTemperature(d.temperatureMaxC, temperatureUnit),
      tempMean: convertTemperature(d.temperatureMeanC, temperatureUnit),
      tempMin: convertTemperature(d.temperatureMinC, temperatureUnit),
      precip: convertPrecipitation(d.precipitationSumMm, precipitationUnit),
      windMax: convertWindSpeed(d.windSpeedMaxKph, windSpeedUnit),
    }));
  }, [histQuery.data?.daily, precipitationUnit, temperatureUnit, windSpeedUnit]);

  const tUnit = tempUnitSymbol(temperatureUnit);
  const pUnit = precipUnitSymbol(precipitationUnit);
  const wUnit = windUnitSymbol(windSpeedUnit);

  return (
    <div className="space-y-6">
      <div>
        <StatusBadge tone="indigo">Historical ERA5 Reanalysis — Observed Past Data (Not a Forecast)</StatusBadge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Historical Weather — {selectedLocation.name}
        </h1>
        <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
          Backed by Open-Meteo Archive API (era5_reanalysis). Short multi-month ranges describe past weather variability and do not establish long-term climate change.
        </p>
      </div>

      {/* Date Range Filter */}
      <SurfaceCard>
        <form onSubmit={handleApplyRange} className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="hist-start" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
              Start Date
            </label>
            <input
              id="hist-start"
              type="date"
              value={draftStart}
              onChange={(e) => setDraftStart(e.target.value)}
              className="cc-focus-ring mt-1 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs text-[var(--cc-text-primary)]"
            />
          </div>
          <div>
            <label htmlFor="hist-end" className="block text-xs font-medium text-[var(--cc-text-secondary)]">
              End Date
            </label>
            <input
              id="hist-end"
              type="date"
              value={draftEnd}
              onChange={(e) => setDraftEnd(e.target.value)}
              className="cc-focus-ring mt-1 rounded-xl border border-[var(--cc-border-strong)] bg-[var(--cc-bg-surface-muted)] px-3 py-2 text-xs text-[var(--cc-text-primary)]"
            />
          </div>
          <button
            type="submit"
            className="cc-focus-ring inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400"
          >
            <Calendar className="h-3.5 w-3.5" /> Load Archive
          </button>
          {validationErr && <p className="text-xs text-rose-400">{validationErr}</p>}
        </form>
      </SurfaceCard>

      <FreshnessBar
        label="Open-Meteo ERA5 Archive"
        freshness={histQuery.data?.freshness}
        onRefresh={() => void histQuery.refetch()}
        refreshing={histQuery.isFetching}
      />

      {histQuery.isLoading ? (
        <SkeletonBlock className="h-72" />
      ) : histQuery.error ? (
        <ErrorStateCard
          title="Historical archive query failed"
          message={extractApiError(histQuery.error).message}
          code={extractApiError(histQuery.error).code}
          onRetry={() => void histQuery.refetch()}
        />
      ) : histQuery.data && histQuery.data.daily.length === 0 ? (
        <EmptyStateCard
          title="No historical rows for selected window"
          description="Try widening or moving the date window earlier by 2–5 days to account for ERA5 reanalysis lag."
          icon={<History className="h-8 w-8" />}
        />
      ) : (
        histQuery.data && (
          <>
            {/* Data Quality & Coverage Summary */}
            <div className="grid gap-4 sm:grid-cols-3">
              <SurfaceCard>
                <p className="text-xs text-[var(--cc-text-muted)]">Selected Date Window</p>
                <p className="font-mono-num mt-1 text-base font-bold">
                  {histQuery.data.dateRange.startDate} → {histQuery.data.dateRange.endDate}
                </p>
                <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">
                  Kind: {histQuery.data.dataQuality.dataType} (Live: {String(histQuery.data.dataQuality.isLiveObservation)})
                </p>
              </SurfaceCard>
              <SurfaceCard>
                <p className="text-xs text-[var(--cc-text-muted)]">Calendar Coverage</p>
                <p className="font-mono-num mt-1 text-base font-bold">
                  {histQuery.data.dataQuality.availableDaysCount} available days ({histQuery.data.dataQuality.missingDaysCount} missing)
                </p>
                <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">
                  Hourly points averaged: {histQuery.data.hourlyCount}
                </p>
              </SurfaceCard>
              <SurfaceCard>
                <p className="text-xs text-[var(--cc-text-muted)]">Reanalysis Notes</p>
                <p className="mt-1 text-xs text-[var(--cc-text-secondary)]">
                  {histQuery.data.dataQuality.reanalysisLagNote ||
                    'Full gridded reanalysis coverage returned for selected date window.'}
                </p>
              </SurfaceCard>
            </div>

            {/* Temperature Historical Trend */}
            <SurfaceCard>
              <SectionHeader
                title={`Historical Temperature Min / Mean / Max (${tUnit})`}
                subtitle="Observed ERA5 reanalysis daily profiles"
                icon={<History className="h-4 w-4 text-indigo-400" />}
              />
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartRows} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                    <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} interval="preserveStartEnd" />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={(v) => `${v}${tUnit}`} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'var(--cc-bg-surface)',
                        borderColor: 'var(--cc-border-strong)',
                        borderRadius: '0.75rem',
                        fontSize: '12px',
                      }}
                      formatter={(val, name) => [`${val ?? 'Unavailable'} ${tUnit}`, String(name)]}
                    />
                    <Legend />
                    <Area type="monotone" dataKey="tempMax" stroke="#f97316" fill="#f97316" fillOpacity={0.12} name={`Max (${tUnit})`} />
                    <Area type="monotone" dataKey="tempMean" stroke="#818cf8" fill="#818cf8" fillOpacity={0.14} name={`Mean (${tUnit})`} />
                    <Area type="monotone" dataKey="tempMin" stroke="#38bdf8" fill="transparent" name={`Min (${tUnit})`} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </SurfaceCard>

            {/* Precipitation & Wind Historical Trend */}
            <div className="grid gap-4 lg:grid-cols-2">
              <SurfaceCard>
                <SectionHeader
                  title={`Historical Precipitation (${pUnit})`}
                  icon={<CloudRain className="h-4 w-4 text-sky-400" />}
                />
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartRows} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--cc-bg-surface)',
                          borderColor: 'var(--cc-border-strong)',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                        }}
                        formatter={(val) => [`${val ?? 'Unavailable'} ${pUnit}`, 'Daily Precipitation']}
                      />
                      <Bar dataKey="precip" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </SurfaceCard>

              <SurfaceCard>
                <SectionHeader
                  title={`Historical Wind Speed Max (${wUnit})`}
                  icon={<Wind className="h-4 w-4 text-emerald-400" />}
                />
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartRows} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} interval="preserveStartEnd" />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--cc-bg-surface)',
                          borderColor: 'var(--cc-border-strong)',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                        }}
                        formatter={(val) => [`${val ?? 'Unavailable'} ${wUnit}`, 'Daily Max Wind']}
                      />
                      <Area type="monotone" dataKey="windMax" stroke="#10b981" fill="#10b981" fillOpacity={0.18} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </SurfaceCard>
            </div>

            {/* Tabular Daily Log */}
            <SurfaceCard>
              <SectionHeader title="Daily Reanalysis Records" />
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-[var(--cc-border)] text-[var(--cc-text-muted)]">
                    <tr>
                      <th className="py-2 pr-4">Date</th>
                      <th className="py-2 pr-4">Condition</th>
                      <th className="py-2 pr-4">Min / Mean / Max</th>
                      <th className="py-2 pr-4">Humidity</th>
                      <th className="py-2 pr-4">Wind Max</th>
                      <th className="py-2">Precipitation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cc-border)] font-mono-num">
                    {histQuery.data.daily.slice(0, 31).map((d) => (
                      <tr key={d.date}>
                        <td className="py-2 pr-4">{d.date}</td>
                        <td className="font-sans py-2 pr-4">{d.weatherDescription}</td>
                        <td className="py-2 pr-4">
                          {formatTemperature(d.temperatureMinC, temperatureUnit)} /{' '}
                          {formatTemperature(d.temperatureMeanC, temperatureUnit)} /{' '}
                          {formatTemperature(d.temperatureMaxC, temperatureUnit)}
                        </td>
                        <td className="py-2 pr-4">{formatNumber(d.relativeHumidityMeanPct, 0, '%')}</td>
                        <td className="py-2 pr-4">{formatWindSpeed(d.windSpeedMaxKph, windSpeedUnit)}</td>
                        <td className="py-2">{formatPrecipitation(d.precipitationSumMm, precipitationUnit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </SurfaceCard>
          </>
        )
      )}
    </div>
  );
}
