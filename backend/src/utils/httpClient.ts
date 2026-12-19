import axios, { AxiosError, type AxiosInstance, type AxiosRequestConfig } from 'axios';
import { env } from '../config/env.js';
import { AppError } from './appError.js';

export interface HttpRequestOptions {
  params?: Record<string, string | number | boolean | undefined>;
  headers?: Record<string, string>;
  timeoutMs?: number;
  maxRetries?: number;
}

export interface HttpTransport {
  getJson<T>(url: string, options?: HttpRequestOptions): Promise<T>;
  postJson<T>(url: string, body: unknown, options?: HttpRequestOptions): Promise<T>;
  getBuffer(url: string, options?: HttpRequestOptions): Promise<{ data: Buffer; contentType: string }>;
}

const RETRYABLE_HTTP_STATUS = new Set([429, 502, 503, 504]);

function redactUrlSecrets(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    for (const key of ['key', 'api_key', 'apiKey', 'token']) {
      if (parsed.searchParams.has(key)) {
        parsed.searchParams.set(key, '[REDACTED]');
      }
    }
    return parsed.toString();
  } catch {
    return rawUrl.replace(/(key|api_key|token)=([^&]+)/gi, '$1=[REDACTED]');
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function computeBackoffMs(attempt: number, retryAfterHeader?: string): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 3000);
    }
  }
  const base = 250 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 100);
  return Math.min(base + jitter, 2500);
}

export class AxiosHttpTransport implements HttpTransport {
  private readonly client: AxiosInstance;
  private readonly defaultTimeoutMs: number;

  constructor(timeoutMs = env.REQUEST_TIMEOUT_MS) {
    this.defaultTimeoutMs = timeoutMs;
    this.client = axios.create({
      timeout: timeoutMs,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'ClimateCast-AI/0.1',
      },
    });
  }

  async getJson<T>(url: string, options: HttpRequestOptions = {}): Promise<T> {
    return this.executeWithRetry<T>(
      {
        method: 'GET',
        url,
        params: options.params,
        headers: options.headers,
        timeout: options.timeoutMs ?? this.defaultTimeoutMs,
      },
      options.maxRetries ?? 2
    );
  }

  async postJson<T>(url: string, body: unknown, options: HttpRequestOptions = {}): Promise<T> {
    return this.executeWithRetry<T>(
      {
        method: 'POST',
        url,
        data: body,
        params: options.params,
        headers: {
          'Content-Type': 'application/json',
          ...options.headers,
        },
        timeout: options.timeoutMs ?? this.defaultTimeoutMs,
      },
      options.maxRetries ?? 2
    );
  }

  async getBuffer(
    url: string,
    options: HttpRequestOptions = {}
  ): Promise<{ data: Buffer; contentType: string }> {
    const config: AxiosRequestConfig = {
      method: 'GET',
      url,
      params: options.params,
      headers: options.headers,
      timeout: options.timeoutMs ?? this.defaultTimeoutMs,
      responseType: 'arraybuffer',
    };
    const response = await this.executeRaw<ArrayBuffer>(config, options.maxRetries ?? 1);
    const contentType = String(response.headers['content-type'] ?? 'image/png');
    return {
      data: Buffer.from(response.data),
      contentType,
    };
  }

  private async executeWithRetry<T>(config: AxiosRequestConfig, maxRetries: number): Promise<T> {
    const response = await this.executeRaw<T>(config, maxRetries);
    return response.data;
  }

  private async executeRaw<T>(config: AxiosRequestConfig, maxRetries: number) {
    let lastError: unknown;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        return await this.client.request<T>(config);
      } catch (err) {
        lastError = err;
        const axiosErr = err as AxiosError;
        const status = axiosErr.response?.status;
        const isTimeout =
          axiosErr.code === 'ECONNABORTED' ||
          axiosErr.code === 'ETIMEDOUT' ||
          axiosErr.message.toLowerCase().includes('timeout');
        const isNetwork = !axiosErr.response && Boolean(axiosErr.request);
        const retryable = isTimeout || isNetwork || (status !== undefined && RETRYABLE_HTTP_STATUS.has(status));

        if (!retryable || attempt >= maxRetries) {
          throw this.mapError(axiosErr, config.url ?? '');
        }

        const retryAfter = axiosErr.response?.headers?.['retry-after'];
        await sleep(computeBackoffMs(attempt, typeof retryAfter === 'string' ? retryAfter : undefined));
      }
    }

    throw this.mapError(lastError as AxiosError, config.url ?? '');
  }

  private mapError(err: AxiosError, url: string): AppError {
    const safeUrl = redactUrlSecrets(url);
    const status = err.response?.status;
    const isTimeout =
      err.code === 'ECONNABORTED' ||
      err.code === 'ETIMEDOUT' ||
      err.message.toLowerCase().includes('timeout');

    if (isTimeout) {
      return new AppError(
        `Upstream weather/API request timed out (${safeUrl})`,
        504,
        'UPSTREAM_TIMEOUT',
        { upstreamUrl: safeUrl }
      );
    }

    if (status === 429) {
      return new AppError(
        'Upstream API rate limit exceeded. Please retry shortly.',
        429,
        'UPSTREAM_RATE_LIMITED',
        { upstreamStatus: status, upstreamUrl: safeUrl }
      );
    }

    if (status !== undefined) {
      const responseData = err.response?.data as
        | { detail?: { error?: { code?: string; message?: string; details?: unknown } } }
        | undefined;
      const upstreamErr = responseData?.detail?.error;
      const mappedStatus =
        status >= 500 ? 502 : status === 422 || status === 404 || status === 503 ? status : 400;

      return new AppError(
        upstreamErr?.message ?? `Upstream API returned HTTP ${status}`,
        mappedStatus,
        upstreamErr?.code ?? 'UPSTREAM_HTTP_ERROR',
        {
          upstreamStatus: status,
          upstreamUrl: safeUrl,
          ...(upstreamErr?.details !== undefined ? { upstreamDetails: upstreamErr.details } : {}),
        }
      );
    }

    return new AppError(
      `Upstream API request failed: ${err.message}`,
      502,
      'UPSTREAM_UNAVAILABLE',
      { upstreamUrl: safeUrl }
    );
  }
}

export const defaultHttpTransport = new AxiosHttpTransport();
