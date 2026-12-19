import { Router } from 'express';
import { createWeatherCrudController } from '../controllers/crudController.js';
import { createWeatherController } from '../controllers/weatherController.js';
import type { AirQualityService } from '../services/airQualityService.js';
import type { OpenMeteoService } from '../services/openMeteoService.js';
import type { WeatherApiService } from '../services/weatherApiService.js';
import type { WeatherRecordService } from '../services/weatherRecordService.js';

export function createWeatherRouter(deps?: {
  openMeteo?: OpenMeteoService;
  airQuality?: AirQualityService;
  weatherRecords?: WeatherRecordService;
  weatherApi?: WeatherApiService;
}): Router {
  const router = Router();
  const liveController = createWeatherController(deps);
  const crudController = createWeatherCrudController(deps);

  // Phase 3 live weather endpoints
  router.get('/current', (req, res) => liveController.current(req, res));
  router.get('/forecast', (req, res) => liveController.forecast(req, res));
  router.get('/historical', (req, res) => liveController.historical(req, res));
  router.get('/air-quality', (req, res) => liveController.airQuality(req, res));
  router.get('/secondary', (req, res) => liveController.secondary(req, res));

  // Phase 4 weather records CRUD
  router.get('/records', (req, res) => crudController.listRecords(req, res));
  router.post('/records', (req, res) => crudController.createRecord(req, res));
  router.get('/records/:id', (req, res) => crudController.getRecord(req, res));
  router.put('/records/:id', (req, res) => crudController.updateRecord(req, res));
  router.patch('/records/:id', (req, res) => crudController.updateRecord(req, res));
  router.delete('/records/:id', (req, res) => crudController.deleteRecord(req, res));

  // Phase 4 forecast snapshot records CRUD
  router.get('/forecasts/records', (req, res) => crudController.listForecasts(req, res));
  router.post('/forecasts/records', (req, res) => crudController.syncForecasts(req, res));
  router.get('/forecasts/records/:id', (req, res) => crudController.getForecast(req, res));
  router.put('/forecasts/records/:id', (req, res) => crudController.updateForecast(req, res));
  router.delete('/forecasts/records/:id', (req, res) => crudController.deleteForecast(req, res));

  // Phase 4 query history CRUD
  router.get('/history-queries', (req, res) => crudController.listQueryHistory(req, res));
  router.delete('/history-queries/:id', (req, res) => crudController.deleteQueryHistory(req, res));

  return router;
}
