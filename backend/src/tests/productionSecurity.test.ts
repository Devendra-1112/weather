import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp, parseAllowedOrigins } from '../app.js';
import { AiService } from '../services/aiService.js';
import { MlBridgeService } from '../services/mlBridgeService.js';
import { MockHttpTransport } from './testHelpers.js';

describe('Phase 7 Production Security & Header Checks', () => {
  it('parses CORS origins cleanly and strips trailing slashes', () => {
    expect(parseAllowedOrigins('https://app.vercel.app/, http://localhost:5173/ ')).toEqual([
      'https://app.vercel.app',
      'http://localhost:5173',
    ]);
  });

  it('enforces Helmet security headers and strict CORS origin allowlist', async () => {
    const app = createApp();

    const allowedRes = await request(app)
      .get('/api/v1/ml/status')
      .set('Origin', 'http://localhost:5173');
    expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowedRes.headers['x-content-type-options']).toBe('nosniff');
    expect(allowedRes.headers['x-powered-by']).toBeUndefined();

    const blockedRes = await request(app)
      .get('/api/v1/ml/status')
      .set('Origin', 'https://untrusted.example.com');
    expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('forwards X-Internal-Token cleanly when calling ML & AI services', async () => {
    const seenHeaders: Array<Record<string, string> | undefined> = [];
    const mockTransport = new MockHttpTransport().onRequest((_method, _url) => ({
      success: true,
      status: 'ready',
    }));

    const capturingTransport = {
      getJson: async <T>(url: string, opts?: { headers?: Record<string, string> }) => {
        seenHeaders.push(opts?.headers);
        return mockTransport.getJson<T>(url, opts);
      },
      postJson: async <T>(
        url: string,
        body: unknown,
        opts?: { headers?: Record<string, string> }
      ) => {
        seenHeaders.push(opts?.headers);
        return mockTransport.postJson<T>(url, body, opts);
      },
      getBuffer: mockTransport.getBuffer.bind(mockTransport),
    };

    const bridge = new MlBridgeService(
      capturingTransport,
      undefined,
      'http://127.0.0.1:8000',
      'super-secret-internal-token'
    );
    await bridge.getStatus();
    expect(seenHeaders[0]).toEqual({ 'X-Internal-Token': 'super-secret-internal-token' });

    const fakeDb = {
      aiConversation: {
        create: vi.fn().mockResolvedValue({ id: 'conv-1' }),
        update: vi.fn().mockResolvedValue({}),
      },
      aiMessage: {
        create: vi.fn().mockResolvedValue({ id: 'msg-1' }),
      },
    } as unknown as ConstructorParameters<typeof AiService>[0];

    const aiTransport = {
      getJson: capturingTransport.getJson,
      getBuffer: capturingTransport.getBuffer,
      postJson: async <T>(
        _url: string,
        _body: unknown,
        opts?: { headers?: Record<string, string> }
      ) => {
        seenHeaders.push(opts?.headers);
        return {
          answer: 'Ok',
          intent: 'INFO',
          provider: {
            configured_provider: 'gemini',
            configured_model: 'gemini-2.5-flash',
            active_mode: 'deterministic_fallback',
            fallback_triggered: true,
          },
          classifications: {
            contains_external_weather_forecast: false,
            contains_external_live_observation: false,
            contains_historical_reanalysis: false,
            contains_ml_statistical_prediction: false,
            contains_ai_explanation: true,
          },
          tools_called: [],
          sources: [],
          freshness_summary: 'ok',
        } as T;
      },
    };

    const aiSvc = new AiService(
      fakeDb,
      aiTransport,
      'http://127.0.0.1:8000',
      'super-secret-internal-token'
    );
    await aiSvc.chat({ message: 'Hello' });
    expect(seenHeaders[1]).toEqual({ 'X-Internal-Token': 'super-secret-internal-token' });
  });
});
