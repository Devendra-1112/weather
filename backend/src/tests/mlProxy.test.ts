import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { MlBridgeService } from '../services/mlBridgeService.js';
import { AppError } from '../utils/appError.js';
import { createIsolatedTestDb, MockHttpTransport, type TestDbHandle } from './testHelpers.js';

describe('Phase 5 Backend ML Proxy Integration', () => {
  let dbHandle: TestDbHandle;

  beforeAll(() => {
    dbHandle = createIsolatedTestDb('phase5-ml-proxy');
  });

  afterAll(async () => {
    await dbHandle.cleanup();
  });

  it('proxies ML forecasts, logs predictions to SQLite, and forwards unsupported errors cleanly', async () => {
    const loc = await dbHandle.prisma.location.create({
      data: {
        name: 'New Delhi',
        normalizedKey: 'coord:28.6000,77.2000',
        latitude: 28.6,
        longitude: 77.2,
        timezone: 'Asia/Kolkata',
      },
    });

    const mockTransport = new MockHttpTransport().onRequest((method, url) => {
      if (method === 'GET' && url.endsWith('/api/v1/ml/status')) {
        return { success: true, status: 'ready', eligible_cities_count: 198 };
      }
      if (method === 'GET' && url.endsWith('/api/v1/ml/models')) {
        return { success: true, data: { model_version: 'v1.0.0' } };
      }
      if (method === 'GET' && url.includes('/api/v1/ml/metrics')) {
        return { success: true, data: { supported_targets: ['temperature_celsius'] } };
      }
      if (method === 'GET' && url.includes('/api/v1/ml/analytics/trends')) {
        return { success: true, data: { variable: 'temperature_celsius', sample_size: 870 } };
      }
      if (method === 'POST' && url.endsWith('/api/v1/ml/anomalies/detect')) {
        return { success: true, data: { total_anomalies_detected: 1 } };
      }
      return undefined;
    });

    const bridgeTransport = {
      getJson: mockTransport.getJson.bind(mockTransport),
      getBuffer: mockTransport.getBuffer.bind(mockTransport),
      async postJson<T>(url: string, body: unknown): Promise<T> {
        const reqBody = body as { horizon?: string; location?: string };
        if (url.endsWith('/api/v1/ml/forecast')) {
          if (reqBody.horizon === '1h') {
            throw new AppError('1h horizon unsupported', 422, 'UNSUPPORTED_HORIZON');
          }
          return {
            success: true,
            data: {
              location: { city_id: 'India / New Delhi', latitude: 28.6, longitude: 77.2 },
              target_variable: 'temperature_celsius',
              forecast_horizon: '24h',
              prediction: { value: 24.5, unit: '°C' },
              confidence_interval_90pct: { validation_residual_std: 1.8 },
              model_name: 'xgboost',
              model_version: 'v1.0.0',
              data_provenance: { raw_dataset_sha256: 'abc123' },
            },
          } as T;
        }
        return mockTransport.postJson<T>(url, body);
      },
    };

    const app = createApp({
      mlBridge: new MlBridgeService(bridgeTransport, dbHandle.prisma, 'http://127.0.0.1:8000'),
    });

    // Validation check: missing location & coordinates
    const badReq = await request(app).post('/api/v1/ml/forecast').send({ horizon: '24h' });
    expect(badReq.status).toBe(400);

    // Valid forecast request persists MlPredictionLog
    const fcOk = await request(app).post('/api/v1/ml/forecast').send({
      location: 'New Delhi',
      target_variable: 'temperature_celsius',
      horizon: '24h',
    });
    expect(fcOk.status).toBe(200);
    expect(fcOk.body.data.prediction.value).toBe(24.5);

    const logs = await dbHandle.prisma.mlPredictionLog.findMany({ where: { locationId: loc.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]?.modelName).toBe('xgboost');

    // Unsupported horizon propagates 422
    const fcUnsupported = await request(app).post('/api/v1/ml/forecast').send({
      location: 'New Delhi',
      horizon: '1h',
    });
    expect(fcUnsupported.status).toBe(422);
    expect(fcUnsupported.body.error.code).toBe('UNSUPPORTED_HORIZON');

    // Models, metrics, trends, status, anomalies proxy routes
    expect((await request(app).get('/api/v1/ml/status')).status).toBe(200);
    expect((await request(app).get('/api/v1/ml/models')).status).toBe(200);
    expect((await request(app).get('/api/v1/ml/metrics?target=temperature_celsius')).status).toBe(200);
    expect((await request(app).get('/api/v1/ml/analytics/trends?city=Delhi')).status).toBe(200);
    expect(
      (
        await request(app)
          .post('/api/v1/ml/anomalies/detect')
          .send({ observations: [{ location_name: 'Delhi', wind_kph: 2963.2 }] })
      ).status
    ).toBe(200);
  });
});
