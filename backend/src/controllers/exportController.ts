import type { Request, Response } from 'express';
import { exportService, type ExportService } from '../services/exportService.js';
import { exportWeatherQuerySchema } from '../validators/crudValidators.js';

export function createExportController(deps?: { exports?: ExportService }) {
  const service = deps?.exports ?? exportService;

  return {
    async exportWeather(req: Request, res: Response): Promise<void> {
      const parsed = exportWeatherQuerySchema.parse(req.query);
      const file = await service.generateWeatherExport(parsed);

      res.setHeader('Content-Type', file.contentType);
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
      res.setHeader('X-Export-Record-Count', String(file.recordCount));
      res.status(200).send(file.buffer);
    },
  };
}
