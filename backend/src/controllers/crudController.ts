import type { Request, Response } from 'express';
import {
  locationCrudService,
  type LocationCrudService,
} from '../services/locationCrudService.js';
import {
  preferenceService,
  type PreferenceService,
} from '../services/preferenceService.js';
import {
  weatherRecordService,
  type WeatherRecordService,
} from '../services/weatherRecordService.js';
import {
  createLocationSchema,
  createWeatherRecordSchema,
  listForecastRecordsQuerySchema,
  listLocationsQuerySchema,
  listQueryHistorySchema,
  listWeatherRecordsQuerySchema,
  syncForecastRecordSchema,
  updateForecastRecordSchema,
  updateLocationSchema,
  updatePreferencesSchema,
  updateWeatherRecordSchema,
  uuidParamSchema,
} from '../validators/crudValidators.js';

export function createLocationCrudController(deps?: { locationCrud?: LocationCrudService }) {
  const service = deps?.locationCrud ?? locationCrudService;

  return {
    async list(req: Request, res: Response): Promise<void> {
      const query = listLocationsQuerySchema.parse(req.query);
      const data = await service.list(query);
      res.status(200).json({ success: true, data });
    },

    async create(req: Request, res: Response): Promise<void> {
      const payload = createLocationSchema.parse(req.body);
      const created = await service.create(payload);
      res.status(201).json({ success: true, data: created });
    },

    async getById(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const location = await service.getById(id);
      res.status(200).json({ success: true, data: location });
    },

    async update(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const payload = updateLocationSchema.parse(req.body);
      const updated = await service.update(id, payload);
      res.status(200).json({ success: true, data: updated });
    },

    async remove(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const result = await service.remove(id);
      res.status(200).json({ success: true, data: result });
    },
  };
}

export function createPreferenceController(deps?: { preferences?: PreferenceService }) {
  const service = deps?.preferences ?? preferenceService;

  return {
    async get(_req: Request, res: Response): Promise<void> {
      const prefs = await service.getPreferences();
      res.status(200).json({ success: true, data: prefs });
    },

    async update(req: Request, res: Response): Promise<void> {
      const payload = updatePreferencesSchema.parse(req.body);
      const prefs = await service.updatePreferences(payload);
      res.status(200).json({ success: true, data: prefs });
    },
  };
}

export function createWeatherCrudController(deps?: { weatherRecords?: WeatherRecordService }) {
  const service = deps?.weatherRecords ?? weatherRecordService;

  return {
    async listRecords(req: Request, res: Response): Promise<void> {
      const query = listWeatherRecordsQuerySchema.parse(req.query);
      const data = await service.listRecords(query);
      res.status(200).json({ success: true, data });
    },

    async createRecord(req: Request, res: Response): Promise<void> {
      const payload = createWeatherRecordSchema.parse(req.body);
      const created = await service.createFromVerifiedSource(payload);
      res.status(201).json({ success: true, data: created });
    },

    async getRecord(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const record = await service.getRecordById(id);
      res.status(200).json({ success: true, data: record });
    },

    async updateRecord(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const payload = updateWeatherRecordSchema.parse(req.body);
      const updated = await service.updateRecord(id, payload);
      res.status(200).json({ success: true, data: updated });
    },

    async deleteRecord(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const result = await service.deleteRecord(id);
      res.status(200).json({ success: true, data: result });
    },

    async listForecasts(req: Request, res: Response): Promise<void> {
      const query = listForecastRecordsQuerySchema.parse(req.query);
      const data = await service.listForecastRecords(query);
      res.status(200).json({ success: true, data });
    },

    async syncForecasts(req: Request, res: Response): Promise<void> {
      const payload = syncForecastRecordSchema.parse(req.body);
      const data = await service.syncForecastRecords(payload);
      res.status(201).json({ success: true, data });
    },

    async getForecast(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const row = await service.getForecastById(id);
      res.status(200).json({ success: true, data: row });
    },

    async updateForecast(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const payload = updateForecastRecordSchema.parse(req.body);
      const updated = await service.updateForecast(id, payload);
      res.status(200).json({ success: true, data: updated });
    },

    async deleteForecast(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const result = await service.deleteForecast(id);
      res.status(200).json({ success: true, data: result });
    },

    async listQueryHistory(req: Request, res: Response): Promise<void> {
      const query = listQueryHistorySchema.parse(req.query);
      const data = await service.listQueryHistory(query);
      res.status(200).json({ success: true, data });
    },

    async deleteQueryHistory(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const result = await service.deleteQueryHistoryItem(id);
      res.status(200).json({ success: true, data: result });
    },
  };
}
