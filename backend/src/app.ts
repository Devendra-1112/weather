import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createAiRouter } from './routes/ai.routes.js';
import { createExportsRouter } from './routes/exports.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { createLocationsRouter } from './routes/locations.routes.js';
import { createMediaRouter } from './routes/media.routes.js';
import { createMlRouter } from './routes/ml.routes.js';
import { createPreferencesRouter } from './routes/preferences.routes.js';
import { createWeatherRouter } from './routes/weather.routes.js';
import type { AiService } from './services/aiService.js';
import type { AirQualityService } from './services/airQualityService.js';
import type { ExportService } from './services/exportService.js';
import type { GeocodingService } from './services/geocodingService.js';
import type { GoogleMapsService } from './services/googleMapsService.js';
import type { LocationCrudService } from './services/locationCrudService.js';
import type { MlBridgeService } from './services/mlBridgeService.js';
import type { OpenMeteoService } from './services/openMeteoService.js';
import type { PreferenceService } from './services/preferenceService.js';
import type { WeatherApiService } from './services/weatherApiService.js';
import type { WeatherRecordService } from './services/weatherRecordService.js';
import type { YouTubeService } from './services/youtubeService.js';

export interface AppDependencies {
  openMeteo?: OpenMeteoService;
  geocoding?: GeocodingService;
  airQuality?: AirQualityService;
  googleMaps?: GoogleMapsService;
  youtube?: YouTubeService;
  locationCrud?: LocationCrudService;
  weatherRecords?: WeatherRecordService;
  preferences?: PreferenceService;
  exports?: ExportService;
  ai?: AiService;
  mlBridge?: MlBridgeService;
  weatherApi?: WeatherApiService;
}

function scrubQuerySecrets(url: string | undefined): string | undefined {
  if (!url) return url;
  return url.replace(/(key|api_key|apiKey|token)=([^&\s]+)/gi, '$1=[REDACTED]');
}

export function parseAllowedOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function createApp(deps?: AppDependencies) {
  const app = express();
  const allowedOrigins = parseAllowedOrigins(env.CORS_ORIGIN);

  if (env.TRUST_PROXY_HOPS > 0) {
    app.set('trust proxy', env.TRUST_PROXY_HOPS);
  }

  app.disable('x-powered-by');
  app.use(
    helmet({
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin(requestOrigin, callback) {
        if (!requestOrigin) {
          callback(null, true);
          return;
        }
        const normalized = requestOrigin.trim().replace(/\/+$/, '');
        if (allowedOrigins.includes('*') || allowedOrigins.includes(normalized)) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: false,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );
  app.use(express.json({ limit: '100kb' }));

  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        redact: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-internal-token"]',
          'req.headers["x-goog-api-key"]',
        ],
        serializers: {
          req(req: { method?: string; url?: string; id?: string | number }) {
            return {
              id: req.id,
              method: req.method,
              url: scrubQuerySecrets(req.url),
            };
          },
        },
      })
    );
  }

  app.use(
    rateLimit({
      windowMs: env.RATE_LIMIT_WINDOW_MS,
      max: env.RATE_LIMIT_MAX_REQUESTS,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => req.path.startsWith('/api/v1/health'),
    })
  );

  app.use('/api/v1/health', healthRouter);
  app.use(
    '/api/v1/locations',
    createLocationsRouter({
      geocoding: deps?.geocoding,
      googleMaps: deps?.googleMaps,
      locationCrud: deps?.locationCrud,
      weatherRecords: deps?.weatherRecords,
    })
  );
  app.use(
    '/api/v1/weather',
    createWeatherRouter({
      openMeteo: deps?.openMeteo,
      airQuality: deps?.airQuality,
      weatherRecords: deps?.weatherRecords,
      weatherApi: deps?.weatherApi,
    })
  );
  app.use(
    '/api/v1/preferences',
    createPreferencesRouter({
      preferences: deps?.preferences,
    })
  );
  app.use(
    '/api/v1/exports',
    createExportsRouter({
      exports: deps?.exports,
    })
  );
  app.use(
    '/api/v1/media',
    createMediaRouter({
      youtube: deps?.youtube,
    })
  );
  app.use(
    '/api/v1/ai',
    createAiRouter({
      ai: deps?.ai,
    })
  );
  app.use(
    '/api/v1/ml',
    createMlRouter({
      mlBridge: deps?.mlBridge,
    })
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
