import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load root .env first (if present), then service-local backend/.env overrides
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  DATABASE_URL: z.string().min(1).default('file:./dev.db'),
  ML_SERVICE_URL: z.string().url().default('http://localhost:8000'),
  INTERNAL_SERVICE_TOKEN: z.string().optional().default(''),
  WEATHER_CACHE_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
  MEDIA_CACHE_TTL_SECONDS: z.coerce.number().int().min(60).max(604800).default(86400),
  HISTORICAL_CACHE_TTL_SECONDS: z.coerce.number().int().min(60).max(604800).default(86400),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(10).default(120),
  OPEN_METEO_FORECAST_URL: z.string().url().default('https://api.open-meteo.com/v1/forecast'),
  OPEN_METEO_GEOCODING_URL: z.string().url().default('https://geocoding-api.open-meteo.com/v1/search'),
  OPEN_METEO_ARCHIVE_URL: z.string().url().default('https://archive-api.open-meteo.com/v1/archive'),
  OPEN_METEO_AIR_QUALITY_URL: z.string().url().default('https://air-quality-api.open-meteo.com/v1/air-quality'),
  GOOGLE_MAPS_API_KEY: z.string().optional().default(''),
  GOOGLE_MAPS_GEOCODING_URL: z.string().url().default('https://maps.googleapis.com/maps/api/geocode/json'),
  GOOGLE_MAPS_PLACES_URL: z.string().url().default('https://places.googleapis.com/v1/places:searchText'),
  GOOGLE_MAPS_STATIC_URL: z.string().url().default('https://maps.googleapis.com/maps/api/staticmap'),
  YOUTUBE_API_KEY: z.string().optional().default(''),
  YOUTUBE_SEARCH_URL: z.string().url().default('https://www.googleapis.com/youtube/v3/search'),
  WEATHERAPI_KEY: z.string().optional().default(''),
  WEATHERAPI_CURRENT_URL: z.string().url().default('https://api.weatherapi.com/v1/current.json'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid backend environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
