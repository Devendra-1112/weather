import { AxiosError, AxiosHeaders } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../utils/appError.js';
import { AxiosHttpTransport } from '../utils/httpClient.js';

describe('AxiosHttpTransport resilience & error mapping', () => {
  it('retries transient 503 responses with bounded backoff and succeeds', async () => {
    const transport = new AxiosHttpTransport(2000);
    const requestSpy = vi.spyOn((transport as unknown as { client: { request: () => Promise<unknown> } }).client, 'request');

    const err503 = new AxiosError(
      'Service Unavailable',
      'ERR_BAD_RESPONSE',
      undefined,
      {},
      {
        status: 503,
        statusText: 'Service Unavailable',
        headers: {},
        config: { headers: new AxiosHeaders() },
        data: {},
      }
    );

    requestSpy.mockRejectedValueOnce(err503).mockResolvedValueOnce({
      data: { ok: true },
      headers: {},
    });

    const result = await transport.getJson<{ ok: boolean }>('https://example.com/weather', {
      maxRetries: 2,
    });
    expect(result.ok).toBe(true);
    expect(requestSpy).toHaveBeenCalledTimes(2);
  });

  it('maps timeout errors to 504 UPSTREAM_TIMEOUT and redacts query keys', async () => {
    const transport = new AxiosHttpTransport(500);
    const requestSpy = vi.spyOn((transport as unknown as { client: { request: () => Promise<unknown> } }).client, 'request');

    const timeoutErr = new AxiosError('timeout of 500ms exceeded', 'ECONNABORTED');
    requestSpy.mockRejectedValue(timeoutErr);

    await expect(
      transport.getJson('https://example.com/search?key=SECRET123&q=test', { maxRetries: 0 })
    ).rejects.toMatchObject({
      statusCode: 504,
      code: 'UPSTREAM_TIMEOUT',
      details: {
        upstreamUrl: 'https://example.com/search?key=%5BREDACTED%5D&q=test',
      },
    } satisfies Partial<AppError>);
  });

  it('maps 429 rate-limit exhaustion to 429 UPSTREAM_RATE_LIMITED', async () => {
    const transport = new AxiosHttpTransport(1000);
    const requestSpy = vi.spyOn((transport as unknown as { client: { request: () => Promise<unknown> } }).client, 'request');

    const rateErr = new AxiosError(
      'Too Many Requests',
      'ERR_BAD_RESPONSE',
      undefined,
      {},
      {
        status: 429,
        statusText: 'Too Many Requests',
        headers: { 'retry-after': '0' },
        config: { headers: new AxiosHeaders() },
        data: {},
      }
    );
    requestSpy.mockRejectedValue(rateErr);

    await expect(
      transport.getJson('https://example.com/v1/forecast', { maxRetries: 1 })
    ).rejects.toMatchObject({
      statusCode: 429,
      code: 'UPSTREAM_RATE_LIMITED',
    });
    expect(requestSpy).toHaveBeenCalledTimes(2);
  });
});
