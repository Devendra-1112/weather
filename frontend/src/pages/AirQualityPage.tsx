import { useMemo } from 'react';
import { Gauge, ShieldAlert, Wind } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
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
import { useAirQualityQuery } from '../hooks/useWeatherQueries';
import { extractApiError } from '../utils/errors';
import { aqiSeverityColor, formatClockTime, formatNumber } from '../utils/formatters';

function healthContextForUsAqi(usAqi: number | null): string | null {
  if (usAqi === null || !Number.isFinite(usAqi)) return null;
  if (usAqi <= 50) {
    return 'EPA US AQI 0–50 (Good): Air quality poses little or no risk for general outdoor activity.';
  }
  if (usAqi <= 100) {
    return 'EPA US AQI 51–100 (Moderate): Air quality is acceptable; unusually sensitive individuals may experience mild respiratory irritation.';
  }
  if (usAqi <= 150) {
    return 'EPA US AQI 101–150 (Unhealthy for Sensitive Groups): People with asthma, lung disease, or children should limit prolonged strenuous outdoor exertion.';
  }
  if (usAqi <= 200) {
    return 'EPA US AQI 151–200 (Unhealthy): Everyone may begin experiencing health effects; reduce prolonged heavy outdoor exertion.';
  }
  return 'EPA US AQI >200 (Very Unhealthy / Hazardous): Elevated health risk for all groups; minimize outdoor physical exertion.';
}

export function AirQualityPage() {
  const { selectedLocation } = useAppContext();
  const aqiQuery = useAirQualityQuery(selectedLocation);

  const cur = aqiQuery.data?.current;
  const units = aqiQuery.data?.units ?? {};
  const aqiMeta = aqiSeverityColor(cur?.usAqi);

  const pollutantCards = useMemo(() => {
    if (!cur) return [];
    return [
      { key: 'PM2.5', rawKey: 'pm2_5', value: cur.pollutants.pm2_5, unit: units.pm2_5 ?? 'µg/m³' },
      { key: 'PM10', rawKey: 'pm10', value: cur.pollutants.pm10, unit: units.pm10 ?? 'µg/m³' },
      { key: 'Carbon Monoxide (CO)', rawKey: 'carbon_monoxide', value: cur.pollutants.carbon_monoxide, unit: units.carbon_monoxide ?? 'µg/m³' },
      { key: 'Nitrogen Dioxide (NO2)', rawKey: 'nitrogen_dioxide', value: cur.pollutants.nitrogen_dioxide, unit: units.nitrogen_dioxide ?? 'µg/m³' },
      { key: 'Sulphur Dioxide (SO2)', rawKey: 'sulphur_dioxide', value: cur.pollutants.sulphur_dioxide, unit: units.sulphur_dioxide ?? 'µg/m³' },
      { key: 'Ozone (O3)', rawKey: 'ozone', value: cur.pollutants.ozone, unit: units.ozone ?? 'µg/m³' },
    ];
  }, [cur, units]);

  const hourlyChart = useMemo(() => {
    return (aqiQuery.data?.hourlyNext24h ?? []).map((h) => ({
      time: formatClockTime(h.time),
      usAqi: h.usAqi,
      euAqi: h.europeanAqi,
      pm2_5: h.pm2_5,
    }));
  }, [aqiQuery.data?.hourlyNext24h]);

  const pollutantBarData = useMemo(() => {
    return pollutantCards
      .filter((p) => p.value !== null && Number.isFinite(p.value))
      .map((p) => ({
        name: p.key.split(' (')[0],
        value: p.value,
        unit: p.unit,
      }));
  }, [pollutantCards]);

  const healthContext = healthContextForUsAqi(cur?.usAqi ?? null);

  return (
    <div className="space-y-6">
      <div>
        <StatusBadge tone="sky">Open-Meteo Air Quality & Pollutant Telemetry</StatusBadge>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Air Quality — {selectedLocation.name}
        </h1>
        <p className="mt-1 text-xs text-[var(--cc-text-muted)]">
          Missing pollutant observations are explicitly labeled Unavailable and never substituted with 0.
        </p>
      </div>

      <FreshnessBar
        label="Open-Meteo Air Quality Feed"
        freshness={aqiQuery.data?.freshness}
        onRefresh={() => void aqiQuery.refetch()}
        refreshing={aqiQuery.isFetching}
      />

      {aqiQuery.isLoading ? (
        <SkeletonBlock className="h-60" />
      ) : aqiQuery.error ? (
        <ErrorStateCard
          title="Air quality service error"
          message={extractApiError(aqiQuery.error).message}
          code={extractApiError(aqiQuery.error).code}
          onRetry={() => void aqiQuery.refetch()}
        />
      ) : !aqiQuery.data?.available || !cur ? (
        <EmptyStateCard
          title="Air quality telemetry unavailable"
          description="Upstream Open-Meteo Air Quality endpoint returned no live measurements for these coordinates."
          icon={<Wind className="h-8 w-8" />}
        />
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            <SurfaceCard className="bg-gradient-to-br from-sky-500/10 to-transparent">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--cc-text-muted)]">US AQI</span>
                <Gauge className="h-4 w-4 text-sky-400" />
              </div>
              <p className="font-mono-num mt-2 text-4xl font-bold">
                {cur.usAqi !== null ? cur.usAqi : 'Unavailable'}
              </p>
              <span className={`mt-2 inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${aqiMeta.badgeClass}`}>
                {cur.usAqiCategory}
              </span>
            </SurfaceCard>

            <SurfaceCard>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--cc-text-muted)]">European AQI</span>
                <Wind className="h-4 w-4 text-indigo-400" />
              </div>
              <p className="font-mono-num mt-2 text-4xl font-bold">
                {cur.europeanAqi !== null ? cur.europeanAqi : 'Unavailable'}
              </p>
              <p className="mt-2 text-xs text-[var(--cc-text-secondary)]">{cur.europeanAqiCategory}</p>
            </SurfaceCard>

            <SurfaceCard>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--cc-text-muted)]">Health Context (EPA Scale)</span>
                <ShieldAlert className="h-4 w-4 text-amber-400" />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-[var(--cc-text-secondary)]">
                {healthContext ?? 'Health classification unavailable because US AQI reading is missing.'}
              </p>
              {cur.missingPollutants.length > 0 && (
                <p className="mt-2 text-[11px] text-amber-400">
                  Unavailable pollutants: {cur.missingPollutants.join(', ')}
                </p>
              )}
            </SurfaceCard>
          </div>

          {/* 6 Pollutants Grid */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {pollutantCards.map((p) => (
              <SurfaceCard key={p.rawKey}>
                <p className="text-xs font-medium text-[var(--cc-text-muted)]">{p.key}</p>
                <p className="font-mono-num mt-1 text-2xl font-bold">
                  {p.value === null ? (
                    <span className="text-base font-medium text-amber-400">Unavailable</span>
                  ) : (
                    `${formatNumber(p.value, 1)} ${p.unit}`
                  )}
                </p>
              </SurfaceCard>
            ))}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <SurfaceCard>
              <SectionHeader title="Current Pollutant Concentrations" subtitle="Excludes unavailable sensors" />
              {pollutantBarData.length === 0 ? (
                <EmptyStateCard title="No pollutant data" description="All pollutant sensors reported null/unavailable." />
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={pollutantBarData} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.16)" />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'var(--cc-bg-surface)',
                          borderColor: 'var(--cc-border-strong)',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                        }}
                        formatter={(val) => [`${val ?? 'Unavailable'} µg/m³`, 'Concentration']}
                      />
                      <Bar dataKey="value" fill="#818cf8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </SurfaceCard>

            <SurfaceCard>
              <SectionHeader title="24h AQI Forecast Trajectory" subtitle="Hourly US AQI vs European AQI" />
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={hourlyChart} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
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
                    />
                    <Line type="monotone" dataKey="usAqi" stroke="#38bdf8" strokeWidth={2} name="US AQI" dot={false} />
                    <Line type="monotone" dataKey="euAqi" stroke="#10b981" strokeWidth={2} name="European AQI" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SurfaceCard>
          </div>
        </>
      )}
    </div>
  );
}
