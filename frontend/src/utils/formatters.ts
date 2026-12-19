import type { MlTargetVariable } from '../types/ml';
import type {
  AirQualityResponse,
  CurrentWeatherResponse,
  SecondaryWeatherResponse,
} from '../types/weather';

export type TemperatureUnit = 'celsius' | 'fahrenheit';
export type WindSpeedUnit = 'kmh' | 'mph' | 'ms';
export type PrecipitationUnit = 'mm' | 'inch';

export function convertTemperature(c: number | null | undefined, unit: TemperatureUnit): number | null {
  if (c === null || c === undefined || !Number.isFinite(c)) return null;
  return unit === 'fahrenheit' ? Number(((c * 9) / 5 + 32).toFixed(1)) : Number(c.toFixed(1));
}

export function tempUnitSymbol(unit: TemperatureUnit): string {
  return unit === 'fahrenheit' ? '°F' : '°C';
}

export function formatTemperature(c: number | null | undefined, unit: TemperatureUnit): string {
  const val = convertTemperature(c, unit);
  return val === null ? 'Unavailable' : `${val.toFixed(1)}${tempUnitSymbol(unit)}`;
}

export function convertWindSpeed(kmh: number | null | undefined, unit: WindSpeedUnit): number | null {
  if (kmh === null || kmh === undefined || !Number.isFinite(kmh)) return null;
  if (unit === 'mph') return Number((kmh * 0.621371).toFixed(1));
  if (unit === 'ms') return Number((kmh / 3.6).toFixed(1));
  return Number(kmh.toFixed(1));
}

export function windUnitSymbol(unit: WindSpeedUnit): string {
  if (unit === 'mph') return 'mph';
  if (unit === 'ms') return 'm/s';
  return 'km/h';
}

export function formatWindSpeed(kmh: number | null | undefined, unit: WindSpeedUnit): string {
  const val = convertWindSpeed(kmh, unit);
  return val === null ? 'Unavailable' : `${val.toFixed(1)} ${windUnitSymbol(unit)}`;
}

export function convertPrecipitation(mm: number | null | undefined, unit: PrecipitationUnit): number | null {
  if (mm === null || mm === undefined || !Number.isFinite(mm)) return null;
  if (unit === 'inch') return Number((mm / 25.4).toFixed(2));
  return Number(mm.toFixed(2));
}

export function precipUnitSymbol(unit: PrecipitationUnit): string {
  return unit === 'inch' ? 'in' : 'mm';
}

export function formatPrecipitation(mm: number | null | undefined, unit: PrecipitationUnit): string {
  const val = convertPrecipitation(mm, unit);
  return val === null ? 'Unavailable' : `${val} ${precipUnitSymbol(unit)}`;
}

export function compassDirection(deg: number | null | undefined): string {
  if (deg === null || deg === undefined || !Number.isFinite(deg)) return 'N/A';
  const dirs = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 22.5) % 16;
  return `${dirs[idx]} (${Math.round(deg)}°)`;
}

export function formatNumber(val: number | null | undefined, decimals = 1, suffix = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'Unavailable';
  return `${val.toFixed(decimals)}${suffix}`;
}

export function formatClockTime(iso: string | null | undefined): string {
  if (!iso) return 'Unavailable';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    const hmMatch = /T(\d{2}:\d{2})/.exec(iso);
    return hmMatch?.[1] ?? iso;
  }
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Unavailable';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(dateStr: string): string {
  const parsed = new Date(`${dateStr}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function aqiSeverityColor(usAqi: number | null | undefined): {
  label: string;
  badgeClass: string;
  barColor: string;
} {
  if (usAqi === null || usAqi === undefined || !Number.isFinite(usAqi)) {
    return {
      label: 'Unavailable',
      badgeClass: 'bg-slate-500/15 text-slate-400 border-slate-500/30',
      barColor: '#64748b',
    };
  }
  if (usAqi <= 50) {
    return {
      label: 'Good',
      badgeClass: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
      barColor: '#10b981',
    };
  }
  if (usAqi <= 100) {
    return {
      label: 'Moderate',
      badgeClass: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
      barColor: '#f59e0b',
    };
  }
  if (usAqi <= 150) {
    return {
      label: 'Sensitive Groups',
      badgeClass: 'bg-orange-500/15 text-orange-400 border-orange-500/30',
      barColor: '#f97316',
    };
  }
  if (usAqi <= 200) {
    return {
      label: 'Unhealthy',
      badgeClass: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
      barColor: '#f43f5e',
    };
  }
  return {
    label: usAqi <= 300 ? 'Very Unhealthy' : 'Hazardous',
    badgeClass: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    barColor: '#a855f7',
  };
}

export function mlTargetMeta(target: MlTargetVariable): {
  label: string;
  unit: string;
  limitationNote?: string;
} {
  switch (target) {
    case 'temperature_celsius':
      return { label: 'Surface Temperature (24h)', unit: '°C' };
    case 'feels_like_celsius':
      return {
        label: 'Feels-Like Temperature (24h)',
        unit: '°C',
        limitationNote:
          'Honest Baseline Fallback: Tree/gradient models did not beat persistence MAE on chronological test (2.1730 vs 2.1388 °C), so persistence_baseline is transparently selected.',
      };
    case 'humidity':
      return { label: 'Relative Humidity (24h)', unit: '%' };
    case 'wind_kph':
      return { label: 'Wind Speed (24h)', unit: 'km/h' };
    case 'precip_mm':
      return {
        label: 'Precipitation (24h)',
        unit: 'mm',
        limitationNote:
          'High zero-inflation limits variance explained (test R²=0.0345, MedAE=0.0624 mm); hist_gradient_boosting improves RMSE vs persistence (0.8379 vs 1.1382 mm) but under-predicts rare convective storms.',
      };
  }
}

/** Choose a weather-adaptive gradient class pair for overview hero cards. */
export function weatherHeroGradient(category?: string, description = ''): string {
  const text = `${category ?? ''} ${description}`.toLowerCase();
  if (text.includes('thunder') || text.includes('storm')) {
    return 'from-amber-500/15 via-[var(--cc-bg-surface)] to-violet-600/15';
  }
  if (text.includes('snow') || text.includes('ice') || text.includes('hail')) {
    return 'from-cyan-400/15 via-[var(--cc-bg-surface)] to-blue-500/10';
  }
  if (text.includes('rain') || text.includes('drizzle') || text.includes('shower')) {
    return 'from-sky-500/15 via-[var(--cc-bg-surface)] to-cyan-600/15';
  }
  if (text.includes('fog') || text.includes('mist') || text.includes('haze')) {
    return 'from-slate-500/15 via-[var(--cc-bg-surface)] to-zinc-500/10';
  }
  if (text.includes('overcast') || text.includes('cloudy')) {
    return 'from-slate-400/12 via-[var(--cc-bg-surface)] to-indigo-500/12';
  }
  if (text.includes('partly') || text.includes('mainly')) {
    return 'from-amber-400/12 via-[var(--cc-bg-surface)] to-sky-500/12';
  }
  return 'from-amber-400/15 via-[var(--cc-bg-surface)] to-sky-500/12';
}

/** Build a normalized observation record for anomaly detection from live station responses. */
export function buildLiveAnomalyObservation(params: {
  locationName: string;
  current: CurrentWeatherResponse['current'];
  secondary?: SecondaryWeatherResponse['observation'] | null;
  airQuality?: AirQualityResponse['current'] | null;
}): Record<string, unknown> {
  const { locationName, current, secondary, airQuality } = params;
  const obs: Record<string, unknown> = {
    city_id: locationName,
    timestamp_utc: current.observedAt ?? new Date().toISOString(),
  };
  if (current.temperatureC != null) obs.temperature_celsius = current.temperatureC;
  if (current.apparentTemperatureC != null) obs.feels_like_celsius = current.apparentTemperatureC;
  if (current.relativeHumidityPct != null) obs.humidity = current.relativeHumidityPct;
  if (current.windSpeedKph != null) obs.wind_kph = current.windSpeedKph;
  if (current.precipitationMm != null) obs.precip_mm = current.precipitationMm;
  if (secondary?.pressureMb != null) obs.pressure_mb = secondary.pressureMb;
  if (airQuality?.pollutants.pm2_5 != null) obs['air_quality_PM2.5'] = airQuality.pollutants.pm2_5;
  if (airQuality?.pollutants.pm10 != null) obs.air_quality_PM10 = airQuality.pollutants.pm10;
  if (airQuality?.pollutants.carbon_monoxide != null) {
    obs.air_quality_Carbon_Monoxide = airQuality.pollutants.carbon_monoxide;
  }
  return obs;
}
