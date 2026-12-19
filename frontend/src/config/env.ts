const DEFAULT_REFRESH_INTERVAL_MS = 900_000; // 15 minutes

function parseRefreshInterval(raw: string | undefined): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 60_000) {
    return DEFAULT_REFRESH_INTERVAL_MS;
  }
  return Math.floor(parsed);
}

const rawApiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

if (import.meta.env.PROD && !rawApiBaseUrl && typeof console !== 'undefined') {
  console.error(
    '[ClimateCast] VITE_API_BASE_URL is unset in production build; set it in Vercel Environment Variables before deploying.'
  );
}

export const frontendEnv = {
  apiBaseUrl: rawApiBaseUrl || 'http://localhost:4000/api/v1',
  weatherRefreshIntervalMs: parseRefreshInterval(import.meta.env.VITE_WEATHER_REFRESH_INTERVAL_MS),
  isProductionBuild: import.meta.env.PROD,
};
