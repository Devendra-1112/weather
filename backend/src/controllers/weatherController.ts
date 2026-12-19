import type { Request, Response } from 'express';
import { airQualityService, type AirQualityService } from '../services/airQualityService.js';
import { openMeteoService, type OpenMeteoService } from '../services/openMeteoService.js';
import { weatherApiService, type WeatherApiService } from '../services/weatherApiService.js';
import {
  weatherRecordService,
  type WeatherRecordService,
} from '../services/weatherRecordService.js';
import { coordinatesQuerySchema, historicalQuerySchema } from '../validators/weatherValidators.js';

export function createWeatherController(deps?: {
  openMeteo?: OpenMeteoService;
  airQuality?: AirQualityService;
  weatherRecords?: WeatherRecordService;
  weatherApi?: WeatherApiService;
}) {
  const weather = deps?.openMeteo ?? openMeteoService;
  const aqi = deps?.airQuality ?? airQualityService;
  const historyLogger = deps?.weatherRecords ?? weatherRecordService;
  const secondaryWeather = deps?.weatherApi ?? weatherApiService;

  return {
    async current(req: Request, res: Response): Promise<void> {
      const parsed = coordinatesQuerySchema.parse(req.query);
      const data = await weather.getCurrentWeather(parsed);
      void historyLogger
        .logQueryHistory({
          locationId: data.location.id,
          queryType: 'CURRENT',
          queryLabel: data.location.name,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          cacheStatus: data.freshness.cacheStatus,
        })
        .catch(() => undefined);
      res.status(200).json({
        success: true,
        data,
      });
    },

    async forecast(req: Request, res: Response): Promise<void> {
      const parsed = coordinatesQuerySchema.parse(req.query);
      const data = await weather.getFiveDayForecast(parsed);
      void historyLogger
        .logQueryHistory({
          locationId: data.location.id,
          queryType: 'FORECAST',
          queryLabel: data.location.name,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          cacheStatus: data.freshness.cacheStatus,
        })
        .catch(() => undefined);
      res.status(200).json({
        success: true,
        data,
      });
    },

    async historical(req: Request, res: Response): Promise<void> {
      const parsed = historicalQuerySchema.parse(req.query);
      const data = await weather.getHistoricalWeather(parsed);
      void historyLogger
        .logQueryHistory({
          locationId: data.location.id,
          queryType: 'HISTORICAL',
          queryLabel: data.location.name,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          startDate: parsed.start_date,
          endDate: parsed.end_date,
          cacheStatus: data.freshness.cacheStatus,
        })
        .catch(() => undefined);
      res.status(200).json({
        success: true,
        data,
      });
    },

    async airQuality(req: Request, res: Response): Promise<void> {
      const parsed = coordinatesQuerySchema.parse(req.query);
      const data = await aqi.getAirQuality(parsed);
      void historyLogger
        .logQueryHistory({
          locationId: data.location.id,
          queryType: 'AIR_QUALITY',
          queryLabel: data.location.name,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          cacheStatus: data.freshness.cacheStatus,
        })
        .catch(() => undefined);
      res.status(200).json({
        success: true,
        data,
      });
    },

    async secondary(req: Request, res: Response): Promise<void> {
      const parsed = coordinatesQuerySchema.parse(req.query);
      const data = await secondaryWeather.getCurrentObservation(parsed);
      res.status(200).json({
        success: true,
        data,
      });
    },
  };
}
