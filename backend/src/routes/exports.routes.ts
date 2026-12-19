import { Router } from 'express';
import { createExportController } from '../controllers/exportController.js';
import type { ExportService } from '../services/exportService.js';

export function createExportsRouter(deps?: { exports?: ExportService }): Router {
  const router = Router();
  const controller = createExportController(deps);

  router.get('/weather', (req, res) => controller.exportWeather(req, res));

  return router;
}
