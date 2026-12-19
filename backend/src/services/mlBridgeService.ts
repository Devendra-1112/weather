import type { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma as defaultPrisma } from '../config/prisma.js';
import { defaultHttpTransport, type HttpTransport } from '../utils/httpClient.js';

interface MlSinglePredictionPayload {
  location: {
    city_id: string;
    latitude: number;
    longitude: number;
  };
  target_variable: string;
  forecast_horizon: string;
  prediction: {
    value: number;
    unit: string;
  };
  confidence_interval_90pct?: {
    validation_residual_std?: number;
  };
  model_name: string;
  model_version: string;
  data_provenance?: {
    raw_dataset_sha256?: string;
  };
}

export class MlBridgeService {
  constructor(
    private readonly transport: HttpTransport = defaultHttpTransport,
    private readonly db: PrismaClient = defaultPrisma,
    private readonly mlServiceUrl: string = env.ML_SERVICE_URL,
    private readonly internalToken: string = env.INTERNAL_SERVICE_TOKEN
  ) {}

  private internalHeaders(): Record<string, string> | undefined {
    return this.internalToken ? { 'X-Internal-Token': this.internalToken } : undefined;
  }

  private endpoint(path: string): string {
    return `${this.mlServiceUrl.replace(/\/$/, '')}${path}`;
  }

  async getStatus() {
    return this.transport.getJson<Record<string, unknown>>(this.endpoint('/api/v1/ml/status'), {
      headers: this.internalHeaders(),
    });
  }

  async forecast(payload: Record<string, unknown>) {
    const response = await this.transport.postJson<{ success: boolean; data: MlSinglePredictionPayload }>(
      this.endpoint('/api/v1/ml/forecast'),
      payload,
      { timeoutMs: 25_000, maxRetries: 1, headers: this.internalHeaders() }
    );

    if (response.success && response.data) {
      await this.persistPredictionLog(response.data, payload).catch(() => undefined);
    }
    return response;
  }

  async forecastBatch(payload: Record<string, unknown>) {
    return this.transport.postJson<Record<string, unknown>>(
      this.endpoint('/api/v1/ml/forecast/batch'),
      payload,
      { timeoutMs: 30_000, maxRetries: 1, headers: this.internalHeaders() }
    );
  }

  async detectAnomalies(payload: Record<string, unknown>) {
    return this.transport.postJson<Record<string, unknown>>(
      this.endpoint('/api/v1/ml/anomalies/detect'),
      payload,
      { timeoutMs: 20_000, maxRetries: 1, headers: this.internalHeaders() }
    );
  }

  async getAnomalySummary() {
    return this.transport.getJson<Record<string, unknown>>(
      this.endpoint('/api/v1/ml/anomalies/summary'),
      { headers: this.internalHeaders() }
    );
  }

  async getModels() {
    return this.transport.getJson<Record<string, unknown>>(this.endpoint('/api/v1/ml/models'), {
      headers: this.internalHeaders(),
    });
  }

  async getMetrics(target?: string) {
    return this.transport.getJson<Record<string, unknown>>(this.endpoint('/api/v1/ml/metrics'), {
      params: target ? { target } : undefined,
      headers: this.internalHeaders(),
    });
  }

  async getTrends(params: { variable?: string; city?: string; compare_with?: string }) {
    return this.transport.getJson<Record<string, unknown>>(
      this.endpoint('/api/v1/ml/analytics/trends'),
      { params, headers: this.internalHeaders() }
    );
  }

  private async persistPredictionLog(
    pred: MlSinglePredictionPayload,
    inputPayload: Record<string, unknown>
  ): Promise<void> {
    const cityName = pred.location.city_id.split('/').pop()?.trim();
    const matchedLocation = cityName
      ? await this.db.location.findFirst({
          where: { name: cityName },
          select: { id: true },
        })
      : null;

    await this.db.mlPredictionLog.create({
      data: {
        locationId: matchedLocation?.id ?? null,
        modelName: pred.model_name,
        modelVersion: pred.model_version,
        targetMetric: pred.target_variable,
        horizonLabel: pred.forecast_horizon,
        inputFeaturesJson: JSON.stringify(inputPayload),
        predictedValue: pred.prediction.value,
        errorMarginRmse: pred.confidence_interval_90pct?.validation_residual_std ?? null,
        datasetVersion: pred.data_provenance?.raw_dataset_sha256 ?? null,
      },
    });
  }
}

export const mlBridgeService = new MlBridgeService();
