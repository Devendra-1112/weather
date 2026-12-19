const WMO_WEATHER_DESCRIPTIONS: Record<number, { label: string; category: string }> = {
  0: { label: 'Clear sky', category: 'clear' },
  1: { label: 'Mainly clear', category: 'partly_cloudy' },
  2: { label: 'Partly cloudy', category: 'partly_cloudy' },
  3: { label: 'Overcast', category: 'cloudy' },
  45: { label: 'Fog', category: 'fog' },
  48: { label: 'Depositing rime fog', category: 'fog' },
  51: { label: 'Light drizzle', category: 'drizzle' },
  53: { label: 'Moderate drizzle', category: 'drizzle' },
  55: { label: 'Dense drizzle', category: 'drizzle' },
  56: { label: 'Light freezing drizzle', category: 'freezing_rain' },
  57: { label: 'Dense freezing drizzle', category: 'freezing_rain' },
  61: { label: 'Slight rain', category: 'rain' },
  63: { label: 'Moderate rain', category: 'rain' },
  65: { label: 'Heavy rain', category: 'rain' },
  66: { label: 'Light freezing rain', category: 'freezing_rain' },
  67: { label: 'Heavy freezing rain', category: 'freezing_rain' },
  71: { label: 'Slight snow fall', category: 'snow' },
  73: { label: 'Moderate snow fall', category: 'snow' },
  75: { label: 'Heavy snow fall', category: 'snow' },
  77: { label: 'Snow grains', category: 'snow' },
  80: { label: 'Slight rain showers', category: 'rain' },
  81: { label: 'Moderate rain showers', category: 'rain' },
  82: { label: 'Violent rain showers', category: 'rain' },
  85: { label: 'Slight snow showers', category: 'snow' },
  86: { label: 'Heavy snow showers', category: 'snow' },
  95: { label: 'Thunderstorm', category: 'thunderstorm' },
  96: { label: 'Thunderstorm with slight hail', category: 'thunderstorm' },
  99: { label: 'Thunderstorm with heavy hail', category: 'thunderstorm' },
};

export function describeWmoCode(code: number | null | undefined): {
  code: number | null;
  description: string;
  category: string;
} {
  if (code === null || code === undefined || !Number.isFinite(code)) {
    return { code: null, description: 'Unknown', category: 'unknown' };
  }
  const rounded = Math.round(code);
  const found = WMO_WEATHER_DESCRIPTIONS[rounded];
  return found
    ? { code: rounded, description: found.label, category: found.category }
    : { code: rounded, description: `WMO code ${rounded}`, category: 'unknown' };
}

export function classifyUsAqi(aqi: number | null | undefined): string {
  if (aqi === null || aqi === undefined || !Number.isFinite(aqi)) return 'Unavailable';
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for Sensitive Groups';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very Unhealthy';
  return 'Hazardous';
}

export function classifyEuropeanAqi(aqi: number | null | undefined): string {
  if (aqi === null || aqi === undefined || !Number.isFinite(aqi)) return 'Unavailable';
  if (aqi <= 20) return 'Good';
  if (aqi <= 40) return 'Fair';
  if (aqi <= 60) return 'Moderate';
  if (aqi <= 80) return 'Poor';
  if (aqi <= 100) return 'Very Poor';
  return 'Extremely Poor';
}
