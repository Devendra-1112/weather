import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';

describe('Backend health endpoint', () => {
  it('GET /api/v1/health returns healthy status and SQLite connection', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.service).toBe('climatecast-backend');
    expect(res.body.database).toBe('connected');
    expect(res.body.weatherCacheTtlSeconds).toBe(900);
  });

  it('returns structured 404 for unknown endpoints', async () => {
    const app = createApp();
    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
