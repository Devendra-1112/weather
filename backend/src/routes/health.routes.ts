import { Router, type Request, type Response } from 'express';
import { env } from '../config/env.js';
import { verifyDatabaseConnection } from '../config/prisma.js';

export const healthRouter = Router();

function getIntegrationFlags() {
  return {
    openMeteo: 'ready' as const,
    weatherApiConfigured: Boolean(env.WEATHERAPI_KEY),
    googleMapsConfigured: Boolean(env.GOOGLE_MAPS_API_KEY),
    youtubeConfigured: Boolean(env.YOUTUBE_API_KEY),
  };
}

healthRouter.get('/', async (_req: Request, res: Response) => {
  try {
    await verifyDatabaseConnection();
    res.status(200).json({
      success: true,
      service: 'climatecast-backend',
      status: 'healthy',
      database: 'connected',
      environment: env.NODE_ENV,
      weatherCacheTtlSeconds: env.WEATHER_CACHE_TTL_SECONDS,
      integrations: getIntegrationFlags(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(503).json({
      success: false,
      service: 'climatecast-backend',
      status: 'unhealthy',
      database: 'disconnected',
      message: err instanceof Error ? err.message : 'Database health check failed',
      timestamp: new Date().toISOString(),
    });
  }
});

healthRouter.get('/system', async (_req: Request, res: Response) => {
  let databaseStatus: 'connected' | 'disconnected' = 'disconnected';
  try {
    await verifyDatabaseConnection();
    databaseStatus = 'connected';
  } catch {
    databaseStatus = 'disconnected';
  }

  let mlStatus: Record<string, unknown> = { status: 'unreachable' };
  try {
    const response = await fetch(`${env.ML_SERVICE_URL.replace(/\/+$/, '')}/health`, {
      headers: env.INTERNAL_SERVICE_TOKEN
        ? { 'X-Internal-Token': env.INTERNAL_SERVICE_TOKEN }
        : undefined,
      signal: AbortSignal.timeout(3000),
    });
    if (response.ok) {
      mlStatus = (await response.json()) as Record<string, unknown>;
    } else {
      mlStatus = { status: 'unhealthy', httpStatus: response.status };
    }
  } catch (err) {
    mlStatus = {
      status: 'unreachable',
      detail: err instanceof Error ? err.message : 'Connection failed',
    };
  }

  const overallHealthy = databaseStatus === 'connected';
  res.status(overallHealthy ? 200 : 503).json({
    success: overallHealthy,
    services: {
      backend: {
        status: overallHealthy ? 'healthy' : 'unhealthy',
        database: databaseStatus,
        integrations: getIntegrationFlags(),
      },
      mlService: mlStatus,
    },
    timestamp: new Date().toISOString(),
  });
});
