import { useMemo } from 'react';
import { CalendarDays, Droplets, Sun, Sunrise, Sunset, Wind } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ErrorStateCard,
  FreshnessBar,
  SectionHeader,
  SkeletonBlock,
  StatusBadge,
  SurfaceCard,
  WeatherConditionIcon,
} from '../components/ui/Primitives';
import { useAppContext } from '../context/AppContext';
import { useFiveDayForecastQuery } from '../hooks/useWeatherQueries';
import { extractApiError } from '../utils/errors';
import {
  convertPrecipitation,
  convertTemperature,
  convertWindSpeed,
  formatClockTime,
  formatNumber,
  formatPrecipitation,
  formatShortDate,
  formatTemperature,
  formatWindSpeed,
  precipUnitSymbol,
  tempUnitSymbol,
  windUnitSymbol,
} from '../utils/formatters';

export function ForecastPage() {
  const { selectedLocation, temperatureUnit, windSpeedUnit, precipitationUnit } = useAppContext();
  const forecastQuery = useFiveDayForecastQuery(selectedLocation);

  const dailyChartData = useMemo(() => {
    return (forecastQuery.data?.daily ?? []).map((d) => ({
      date: formatShortDate(d.date),
      maxTemp: convertTemperature(d.temperatureMaxC, temperatureUnit),
      minTemp: convertTemperature(d.temperatureMinC, temperatureUnit),
      precipSum: convertPrecipitation(d.precipitationSumMm, precipitationUnit),
      precipProb: d.precipitationProbabilityMaxPct,
      windMax: convertWindSpeed(d.windSpeedMaxKph, windSpeedUnit),
    }));
  }, [forecastQuery.data?.daily, precipitationUnit, temperatureUnit, windSpeedUnit]);

  const tUnit = tempUnitSymbol(temperatureUnit);
  const pUnit = precipUnitSymbol(precipitationUnit);
  const wUnit = windUnitSymbol(windSpeedUnit);

  return (
    <div className="space-y-6">
      <div>
        <StatusBadge tone="sky">External Numerical Weather Prediction (Open-Meteo Forecast API)</StatusBadge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Five-Day Forecast — {selectedLocation.name}
        </h1>
        <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
          Multi-day numerical forecast supplied by Open-Meteo (separate from ClimateCast 24h statistical ML models).
        </p>
      </div>

      <FreshnessBar
        label="5-Day Forecast Feed"
        freshness={forecastQuery.data?.freshness}
        onRefresh={() => void forecastQuery.refetch()}
        refreshing={forecastQuery.isFetching}
      />

      {forecastQuery.isLoading ? (
        <SkeletonBlock className="h-64" />
      ) : forecastQuery.error ? (
        <ErrorStateCard
          title="Unable to fetch 5-day forecast"
          message={extractApiError(forecastQuery.error).message}
          code={extractApiError(forecastQuery.error).code}
          onRetry={() => void forecastQuery.refetch()}
        />
      ) : (
        forecastQuery.data && (
          <>
            {/* 5-Day Cards Grid */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {forecastQuery.data.daily.map((day) => (
                <SurfaceCard key={day.date} className="flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--cc-text-primary)]">
                        {formatShortDate(day.date)}
                      </p>
                      <p className="text-[11px] text-[var(--cc-text-muted)]">{day.weatherDescription}</p>
                    </div>
                    <WeatherConditionIcon
                      category={day.weatherCategory}
                      description={day.weatherDescription}
                      className="h-7 w-7 shrink-0"
                    />
                  </div>

                  <div>
                    <p className="font-mono-num text-xl font-bold">
                      {formatTemperature(day.temperatureMaxC, temperatureUnit)}
                    </p>
                    <p className="font-mono-num text-xs text-[var(--cc-text-muted)]">
                      Low: {formatTemperature(day.temperatureMinC, temperatureUnit)}
                    </p>
                  </div>

                  <div className="space-y-1.5 border-t border-[var(--cc-border)] pt-2.5 text-[11px] text-[var(--cc-text-secondary)]">
                    <p className="flex items-center justify-between">
                      <span className="flex items-center gap-1 text-[var(--cc-text-muted)]">
                        <Droplets className="h-3 w-3 text-sky-400" /> Rain Prob / Sum
                      </span>
                      <span className="font-mono-num font-medium">
                        {formatNumber(day.precipitationProbabilityMaxPct, 0, '%')} •{' '}
                        {formatPrecipitation(day.precipitationSumMm, precipitationUnit)}
                      </span>
                    </p>
                    <p className="flex items-center justify-between">
                      <span className="flex items-center gap-1 text-[var(--cc-text-muted)]">
                        <Wind className="h-3 w-3 text-emerald-400" /> Wind Max
                      </span>
                      <span className="font-mono-num font-medium">
                        {formatWindSpeed(day.windSpeedMaxKph, windSpeedUnit)}
                      </span>
                    </p>
                    <p className="flex items-center justify-between">
                      <span className="flex items-center gap-1 text-[var(--cc-text-muted)]">
                        <Sun className="h-3 w-3 text-amber-400" /> UV Max
                      </span>
                      <span className="font-mono-num font-medium">{formatNumber(day.uvIndexMax, 1)}</span>
                    </p>
                    <p className="flex items-center justify-between">
                      <span className="flex items-center gap-1 text-[var(--cc-text-muted)]">
                        <Sunrise className="h-3 w-3 text-amber-300" />
                        <Sunset className="h-3 w-3 text-orange-400" /> Daylight
                      </span>
                      <span className="font-mono-num font-medium">
                        {formatClockTime(day.sunrise)} – {formatClockTime(day.sunset)}
                      </span>
                    </p>
                  </div>
                </SurfaceCard>
              ))}
            </div>

            {/* Min/Max Temperature Range & Precipitation Charts */}
            <div className="grid gap-4 lg:grid-cols-2">
              <SurfaceCard>
                <SectionHeader
                  title={`5-Day High & Low Temperature (${tUnit})`}
                  subtitle="Daily minimum and maximum temperature envelope"
                  icon={<CalendarDays className="h-4 w-4 text-sky-400" />}
                />
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={dailyChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} tickFormatter={(v) => `${v}${tUnit}`} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--cc-bg-surface)',
                          borderColor: 'var(--cc-border-strong)',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                        }}
                        formatter={(val, name) => [
                          `${val ?? 'Unavailable'} ${tUnit}`,
                          name === 'maxTemp' ? 'Daily High' : 'Daily Low',
                        ]}
                      />
                      <Legend />
                      <Line type="monotone" dataKey="maxTemp" stroke="#f97316" strokeWidth={2.5} name="Daily High" />
                      <Line type="monotone" dataKey="minTemp" stroke="#38bdf8" strokeWidth={2.5} name="Daily Low" />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </SurfaceCard>

              <SurfaceCard>
                <SectionHeader
                  title={`5-Day Precipitation Probability (%) & Total (${pUnit})`}
                  subtitle={`Tooltips display exact units (${pUnit}, %, ${wUnit})`}
                />
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dailyChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--cc-bg-surface)',
                          borderColor: 'var(--cc-border-strong)',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                        }}
                        formatter={(val, name) => {
                          if (name === 'precipProb') return [`${val ?? 'Unavailable'} %`, 'Max Precip Probability'];
                          return [`${val ?? 'Unavailable'} ${pUnit}`, 'Total Precip'];
                        }}
                      />
                      <Legend />
                      <Bar dataKey="precipProb" fill="#38bdf8" radius={[4, 4, 0, 0]} name="Precip Probability (%)" />
                      <Bar dataKey="precipSum" fill="#818cf8" radius={[4, 4, 0, 0]} name={`Total (${pUnit})`} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </SurfaceCard>
            </div>
          </>
        )
      )}
    </div>
  );
}
