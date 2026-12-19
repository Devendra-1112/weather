import { Router } from 'express';
import { createMlController } from '../controllers/mlController.js';
import type { MlBridgeService } from '../services/mlBridgeService.js';

export function createMlRouter(deps?: { mlBridge?: MlBridgeService }): Router {
  const router = Router();
  const controller = createMlController(deps);

  router.get('/status', (req, res) => controller.status(req, res));
  router.post('/forecast', (req, res) => controller.forecast(req, res));
  router.post('/forecast/batch', (req, res) => controller.forecastBatch(req, res));
  router.post('/anomalies/detect', (req, res) => controller.detectAnomalies(req, res));
  router.get('/anomalies/summary', (req, res) => controller.anomalySummary(req, res));
  router.get('/models', (req, res) => controller.models(req, res));
  router.get('/metrics', (req, res) => controller.metrics(req, res));
  router.get('/analytics/trends', (req, res) => controller.trends(req, res));

  return router;
}
