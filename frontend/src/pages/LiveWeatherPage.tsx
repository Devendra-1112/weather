import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  CloudRain,
  Compass,
  Droplets,
  Sun,
  Sunrise,
  Sunset,
  Video,
  Wind,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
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
import {
  useCurrentWeatherQuery,
  useFiveDayForecastQuery,
  useSecondaryWeatherQuery,
} from '../hooks/useWeatherQueries';
import { getLocationVideos } from '../services/weatherApi';
import { extractApiError } from '../utils/errors';
import {
  compassDirection,
  convertPrecipitation,
  convertTemperature,
  convertWindSpeed,
  formatClockTime,
  formatNumber,
  formatPrecipitation,
  formatTemperature,
  formatWindSpeed,
  precipUnitSymbol,
  tempUnitSymbol,
  windUnitSymbol,
} from '../utils/formatters';

export function LiveWeatherPage() {
  const { selectedLocation, temperatureUnit, windSpeedUnit, precipitationUnit } = useAppContext();
  const currentQuery = useCurrentWeatherQuery(selectedLocation);
  const forecastQuery = useFiveDayForecastQuery(selectedLocation);
  const secondaryQuery = useSecondaryWeatherQuery(selectedLocation);

  const videosQuery = useQuery({
    queryKey: ['media', 'youtube', selectedLocation.name],
    queryFn: () => getLocationVideos({ location: selectedLocation.name, maxResults: 3 }),
    staleTime: 600_000,
    retry: false,
  });

  const hourlyMerged = useMemo(() => {
    const curHours = currentQuery.data?.hourlyNext24h ?? [];
    const fcHourlyMap = new Map(
      (forecastQuery.data?.hourly ?? []).map((h) => [h.time, h])
    );

    return curHours.map((h) => {
      const fcMatch = fcHourlyMap.get(h.time);
      return {
        time: formatClockTime(h.time),
        temp: convertTemperature(h.temperatureC, temperatureUnit),
        feelsLike: convertTemperature(h.apparentTemperatureC, temperatureUnit),
        humidity: h.relativeHumidityPct,
        precip: convertPrecipitation(h.precipitationMm, precipitationUnit),
        precipProb: fcMatch?.precipitationProbabilityPct ?? null,
        wind: convertWindSpeed(h.windSpeedKph, windSpeedUnit),
        uv: h.uvIndex,
      };
    });
  }, [
    currentQuery.data?.hourlyNext24h,
    forecastQuery.data?.hourly,
    precipitationUnit,
    temperatureUnit,
    windSpeedUnit,
  ]);

  const cur = currentQuery.data?.current;
  const tUnit = tempUnitSymbol(temperatureUnit);
  const wUnit = windUnitSymbol(windSpeedUnit);
  const pUnit = precipUnitSymbol(precipitationUnit);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <StatusBadge tone="sky">External Live Observation & Hourly Timeline (Open-Meteo)</StatusBadge>
          <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
            Live Weather — {selectedLocation.name}
          </h1>
          <p className="font-mono-num mt-1 text-xs text-[var(--cc-text-muted)]">
            {selectedLocation.latitude.toFixed(4)}, {selectedLocation.longitude.toFixed(4)} •{' '}
            {currentQuery.data?.location.timezone ?? selectedLocation.timezone}
          </p>
        </div>
      </div>

      <FreshnessBar
        label="Open-Meteo Live Feed"
        freshness={currentQuery.data?.freshness}
        onRefresh={() => {
          void currentQuery.refetch();
          void forecastQuery.refetch();
          void secondaryQuery.refetch();
        }}
        refreshing={currentQuery.isFetching}
      />

      {currentQuery.isLoading ? (
        <SkeletonBlock className="h-56" />
      ) : currentQuery.error ? (
        <ErrorStateCard
          title="Live weather request failed"
          message={extractApiError(currentQuery.error).message}
          code={extractApiError(currentQuery.error).code}
          onRetry={() => void currentQuery.refetch()}
        />
      ) : (
        cur && (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <SurfaceCard className="bg-gradient-to-br from-sky-500/12 to-transparent md:col-span-2">
              <div className="flex items-center gap-4">
                <WeatherConditionIcon
                  category={cur.weatherCategory}
                  description={cur.weatherDescription}
                  className="h-14 w-14 shrink-0"
                />
                <div>
                  <p className="text-xs text-[var(--cc-text-muted)]">Current Condition (WMO {cur.weatherCode ?? 'N/A'})</p>
                  <p className="font-mono-num text-4xl font-bold">
                    {formatTemperature(cur.temperatureC, temperatureUnit)}
                  </p>
                  <p className="mt-1 text-sm text-[var(--cc-text-secondary)]">
                    {cur.weatherDescription} • Feels like{' '}
                    <strong className="font-mono-num">
                      {formatTemperature(cur.apparentTemperatureC, temperatureUnit)}
                    </strong>
                  </p>
                </div>
              </div>
            </SurfaceCard>

            <SurfaceCard>
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                    <Droplets className="h-4 w-4 text-sky-400" /> Relative Humidity
                  </span>
                  <span className="font-mono-num text-base font-semibold">
                    {formatNumber(cur.relativeHumidityPct, 0, '%')}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                    <CloudRain className="h-4 w-4 text-sky-400" /> Precipitation
                  </span>
                  <span className="font-mono-num text-base font-semibold">
                    {formatPrecipitation(cur.precipitationMm, precipitationUnit)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                    <Sun className="h-4 w-4 text-amber-400" /> UV Now / Max
                  </span>
                  <span className="font-mono-num text-base font-semibold">
                    {formatNumber(cur.uvIndex, 1)} / {formatNumber(cur.uvIndexMaxToday, 1)}
                  </span>
                </div>
              </div>
            </SurfaceCard>

            <SurfaceCard>
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                    <Wind className="h-4 w-4 text-emerald-400" /> Wind Speed
                  </span>
                  <span className="font-mono-num text-base font-semibold">
                    {formatWindSpeed(cur.windSpeedKph, windSpeedUnit)}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                    <Compass className="h-4 w-4 text-indigo-400" /> Wind Direction
                  </span>
                  <span className="font-mono-num font-semibold">{compassDirection(cur.windDirectionDeg)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--cc-text-muted)]">
                    <Sunrise className="h-4 w-4 text-amber-400" />
                    <Sunset className="h-4 w-4 text-orange-400" /> Sun Window
                  </span>
                  <span className="font-mono-num font-semibold">
                    {formatClockTime(cur.sunrise)} – {formatClockTime(cur.sunset)}
                  </span>
                </div>
              </div>
            </SurfaceCard>
          </div>
        )
      )}

      {/* Hourly Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <SurfaceCard>
          <SectionHeader
            title={`Hourly Temperature & Apparent Temperature (${tUnit})`}
            subtitle="Next 24 hours from Open-Meteo hourly timeline"
          />
          {currentQuery.isLoading ? (
            <SkeletonBlock className="h-72" />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={hourlyMerged} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                  <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#94a3b8' }} interval="preserveStartEnd" />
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
                      name === 'temp' ? 'Temperature' : 'Feels Like',
                    ]}
                  />
                  <Area type="monotone" dataKey="temp" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.18} name="temp" />
                  <Area type="monotone" dataKey="feelsLike" stroke="#a78bfa" fill="transparent" strokeDasharray="4 4" name="feelsLike" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard>
          <SectionHeader
            title={`Hourly Precipitation Probability (%) & Wind (${wUnit})`}
            subtitle={`Includes precipitation amount (${pUnit}) in tooltip`}
          />
          {currentQuery.isLoading || forecastQuery.isLoading ? (
            <SkeletonBlock className="h-72" />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hourlyMerged} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                  <XAxis dataKey="time" tick={{ fontSize: 11, fill: '#94a3b8' }} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--cc-bg-surface)',
                      borderColor: 'var(--cc-border-strong)',
                      borderRadius: '0.75rem',
                      fontSize: '12px',
                    }}
                    formatter={(val, name) => {
                      if (name === 'precipProb') return [`${val ?? 'Unavailable'} %`, 'Precip Probability'];
                      if (name === 'wind') return [`${val ?? 'Unavailable'} ${wUnit}`, 'Wind Speed'];
                      return [`${val ?? 'Unavailable'} ${pUnit}`, 'Precipitation'];
                    }}
                  />
                  <Bar dataKey="precipProb" fill="#38bdf8" radius={[4, 4, 0, 0]} name="precipProb" />
                  <Bar dataKey="wind" fill="#10b981" radius={[4, 4, 0, 0]} name="wind" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </SurfaceCard>
      </div>

      {/* Secondary Station Cross-Check (WeatherAPI.com) */}
      <SurfaceCard>
        <SectionHeader
          title="Secondary Observation Cross-Check (WeatherAPI.com)"
          subtitle="Independent live reading providing surface pressure, gusts, cloud cover & visibility (matches Phase 5 dataset schema)"
          icon={<Compass className="h-4 w-4 text-indigo-400" />}
        />
        {secondaryQuery.isLoading ? (
          <SkeletonBlock className="h-24" />
        ) : secondaryQuery.data && secondaryQuery.data.available && secondaryQuery.data.observation ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="cc-muted-surface rounded-xl p-3">
                <p className="text-[11px] text-[var(--cc-text-muted)]">Station Temp / Condition</p>
                <p className="font-mono-num mt-1 text-base font-bold text-indigo-700 dark:text-indigo-300">
                  {formatTemperature(secondaryQuery.data.observation.temperatureC, temperatureUnit)}
                </p>
                <p className="truncate text-[11px] text-[var(--cc-text-secondary)]">
                  {secondaryQuery.data.observation.conditionText ?? 'Unknown'}
                </p>
              </div>
              <div className="cc-muted-surface rounded-xl p-3">
                <p className="text-[11px] text-[var(--cc-text-muted)]">Barometric Pressure</p>
                <p className="font-mono-num mt-1 text-base font-bold">
                  {formatNumber(secondaryQuery.data.observation.pressureMb, 0, ' mb')}
                </p>
                <p className="text-[11px] text-[var(--cc-text-muted)]">Sea-level / surface</p>
              </div>
              <div className="cc-muted-surface rounded-xl p-3">
                <p className="text-[11px] text-[var(--cc-text-muted)]">Wind Gusts</p>
                <p className="font-mono-num mt-1 text-base font-bold">
                  {formatWindSpeed(secondaryQuery.data.observation.windGustKph, windSpeedUnit)}
                </p>
                <p className="text-[11px] text-[var(--cc-text-muted)]">
                  Sustained {formatWindSpeed(secondaryQuery.data.observation.windSpeedKph, windSpeedUnit)}{' '}
                  {secondaryQuery.data.observation.windDirCompass ?? ''}
                </p>
              </div>
              <div className="cc-muted-surface rounded-xl p-3">
                <p className="text-[11px] text-[var(--cc-text-muted)]">Cloud Cover</p>
                <p className="font-mono-num mt-1 text-base font-bold">
                  {formatNumber(secondaryQuery.data.observation.cloudCoverPct, 0, '%')}
                </p>
                <p className="text-[11px] text-[var(--cc-text-muted)]">Sky coverage</p>
              </div>
              <div className="cc-muted-surface rounded-xl p-3">
                <p className="text-[11px] text-[var(--cc-text-muted)]">Visibility</p>
                <p className="font-mono-num mt-1 text-base font-bold">
                  {formatNumber(secondaryQuery.data.observation.visibilityKm, 1, ' km')}
                </p>
                <p className="text-[11px] text-[var(--cc-text-muted)]">Surface horizontal</p>
              </div>
              <div className="cc-muted-surface rounded-xl p-3">
                <p className="text-[11px] text-[var(--cc-text-muted)]">Station Time & Cache</p>
                <p className="font-mono-num mt-1 text-xs font-semibold">
                  {secondaryQuery.data.observation.lastUpdated ?? 'N/A'}
                </p>
                <p className="text-[11px] text-[var(--cc-text-muted)]">
                  Cache: {secondaryQuery.data.freshness.cacheStatus}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--cc-text-muted)]">
            {secondaryQuery.data?.message || 'Secondary WeatherAPI observation unavailable.'}
          </p>
        )}
      </SurfaceCard>

      {/* Location Media (YouTube API v3 optional integration) */}
      <SurfaceCard>
        <SectionHeader
          title="Location Weather Media"
          subtitle="Backend YouTube Data API v3 integration (returns unavailable notice when API key is unset)"
          icon={<Video className="h-4 w-4 text-sky-400" />}
        />
        {videosQuery.isLoading ? (
          <SkeletonBlock className="h-24" />
        ) : videosQuery.data && videosQuery.data.available && videosQuery.data.videos.length > 0 ? (
          <div className="grid gap-4 sm:grid-cols-3">
            {videosQuery.data.videos.map((v) => (
              <a
                key={v.videoId}
                href={v.watchUrl}
                target="_blank"
                rel="noreferrer"
                className="cc-muted-surface overflow-hidden rounded-xl transition hover:border-sky-400"
              >
                <img src={v.thumbnailUrl} alt={v.title} className="h-36 w-full object-cover" />
                <div className="p-3">
                  <p className="line-clamp-2 text-xs font-semibold">{v.title}</p>
                  <p className="mt-1 text-[11px] text-[var(--cc-text-muted)]">{v.channelTitle}</p>
                </div>
              </a>
            ))}
          </div>
        ) : (
          <div className="space-y-2 text-xs text-[var(--cc-text-muted)]">
            <p>
              {videosQuery.data?.message ||
                `Status: ${videosQuery.data?.status ?? 'unavailable_missing_key'} — no external videos returned.`}
            </p>
            <p>
              Want an audio briefing instead?{' '}
              <Link to="/assistant" className="font-medium text-sky-400 hover:underline">
                Generate &amp; listen to a grounded Weather Podcast Briefing in AI Assistant →
              </Link>
            </p>
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
