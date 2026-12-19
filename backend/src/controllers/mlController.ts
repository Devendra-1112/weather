import type { Request, Response } from 'express';
import { mlBridgeService, type MlBridgeService } from '../services/mlBridgeService.js';
import {
  mlAnomalyDetectBodySchema,
  mlBatchForecastBodySchema,
  mlForecastBodySchema,
  mlMetricsQuerySchema,
  mlTrendsQuerySchema,
} from '../validators/mlValidators.js';

export function createMlController(deps?: { mlBridge?: MlBridgeService }) {
  const service = deps?.mlBridge ?? mlBridgeService;

  return {
    async status(_req: Request, res: Response): Promise<void> {
      const result = await service.getStatus();
      res.status(200).json(result);
    },

    async forecast(req: Request, res: Response): Promise<void> {
      const payload = mlForecastBodySchema.parse(req.body);
      const result = await service.forecast(payload);
      res.status(200).json(result);
    },

    async forecastBatch(req: Request, res: Response): Promise<void> {
      const payload = mlBatchForecastBodySchema.parse(req.body);
      const result = await service.forecastBatch(payload);
      res.status(200).json(result);
    },

    async detectAnomalies(req: Request, res: Response): Promise<void> {
      const payload = mlAnomalyDetectBodySchema.parse(req.body);
      const result = await service.detectAnomalies(payload);
      res.status(200).json(result);
    },

    async anomalySummary(_req: Request, res: Response): Promise<void> {
      const result = await service.getAnomalySummary();
      res.status(200).json(result);
    },

    async models(_req: Request, res: Response): Promise<void> {
      const result = await service.getModels();
      res.status(200).json(result);
    },

    async metrics(req: Request, res: Response): Promise<void> {
      const query = mlMetricsQuerySchema.parse(req.query);
      const result = await service.getMetrics(query.target);
      res.status(200).json(result);
    },

    async trends(req: Request, res: Response): Promise<void> {
      const query = mlTrendsQuerySchema.parse(req.query);
      const result = await service.getTrends(query);
      res.status(200).json(result);
    },
  };
}
