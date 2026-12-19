import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { AiService } from '../services/aiService.js';
import { createIsolatedTestDb, MockHttpTransport, type TestDbHandle } from './testHelpers.js';

describe('Phase 4 Backend AI Chat & Conversation CRUD', () => {
  let dbHandle: TestDbHandle;

  beforeAll(() => {
    dbHandle = createIsolatedTestDb('phase4-ai');
  });

  afterAll(async () => {
    await dbHandle.cleanup();
  });

  it('persists AI conversations, passes follow-up history, and supports full conversation CRUD', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];

    const mlTransport = new MockHttpTransport();
    // Override postJson via custom transport wrapper
    const customTransport = {
      getJson: mlTransport.getJson.bind(mlTransport),
      getBuffer: mlTransport.getBuffer.bind(mlTransport),
      async postJson<T>(_url: string, body: unknown): Promise<T> {
        capturedBodies.push(body as Record<string, unknown>);
        return {
          answer: 'External Open-Meteo Forecast for Vijayawada: 28°C, mainly clear.',
          intent: 'CURRENT_WEATHER_EXPLANATION',
          provider: {
            configured_provider: 'gemini',
            configured_model: 'gemini-2.5-flash',
            active_mode: 'gemini_api',
            fallback_triggered: false,
            fallback_reason: null,
          },
          classifications: {
            contains_external_weather_forecast: false,
            contains_external_live_observation: true,
            contains_historical_reanalysis: false,
            contains_ml_statistical_prediction: false,
            contains_ai_explanation: true,
          },
          tools_called: [
            {
              tool_name: 'get_current_weather',
              arguments: { latitude: 16.5062, longitude: 80.648 },
              success: true,
              source: 'open-meteo-forecast',
              retrieved_at: '2026-12-06T19:30:00Z',
              cache_status: 'HIT',
              is_stale: false,
            },
          ],
          sources: [
            {
              source: 'open-meteo-forecast',
              category: 'external_meteorological_observation',
              retrieved_at: '2026-12-06T19:30:00Z',
              cache_status: 'HIT',
              is_stale: false,
            },
          ],
          freshness_summary: 'Sources: open-meteo-forecast (HIT)',
          resolved_location: { name: 'Vijayawada', latitude: 16.5062, longitude: 80.648 },
        } as T;
      },
    };

    const loc = await dbHandle.prisma.location.create({
      data: {
        name: 'Vijayawada',
        normalizedKey: 'coord:16.5062,80.6480',
        latitude: 16.5062,
        longitude: 80.648,
        timezone: 'Asia/Kolkata',
      },
    });

    const app = createApp({
      ai: new AiService(dbHandle.prisma, customTransport, 'http://127.0.0.1:8000'),
    });

    // Reject blank message
    const badChat = await request(app).post('/api/v1/ai/chat').send({ message: '   ' });
    expect(badChat.status).toBe(400);

    // 1. Initial chat creates conversation and persists user + assistant messages
    const chat1 = await request(app).post('/api/v1/ai/chat').send({
      message: 'What is the current weather in Vijayawada?',
      locationId: loc.id,
    });
    expect(chat1.status).toBe(200);
    const convId = chat1.body.data.conversationId as string;
    expect(chat1.body.data.provider.active_mode).toBe('gemini_api');
    expect(chat1.body.data.toolsCalled).toHaveLength(1);
    expect(capturedBodies[0]?.selected_location).toMatchObject({ name: 'Vijayawada' });

    // 2. Follow-up turn sends prior conversation_history
    const chat2 = await request(app).post('/api/v1/ai/chat').send({
      message: 'What about air quality there?',
      conversationId: convId,
    });
    expect(chat2.status).toBe(200);
    expect(Array.isArray(capturedBodies[1]?.conversation_history)).toBe(true);
    expect((capturedBodies[1]?.conversation_history as unknown[]).length).toBe(2);

    // 3. List, Get, Update Title, Delete conversation
    const listRes = await request(app).get('/api/v1/ai/conversations?page=1&limit=10');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.items).toHaveLength(1);
    expect(listRes.body.data.items[0]._count.messages).toBe(4);

    const getRes = await request(app).get(`/api/v1/ai/conversations/${convId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.messages).toHaveLength(4);
    expect(getRes.body.data.messages[1].toolsCalled).toHaveLength(1);

    const renameRes = await request(app)
      .patch(`/api/v1/ai/conversations/${convId}`)
      .send({ title: 'Vijayawada Trip Briefing' });
    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.title).toBe('Vijayawada Trip Briefing');

    const delRes = await request(app).delete(`/api/v1/ai/conversations/${convId}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deletedId).toBe(convId);

    const afterDel = await request(app).get(`/api/v1/ai/conversations/${convId}`);
    expect(afterDel.status).toBe(404);
  });
});
