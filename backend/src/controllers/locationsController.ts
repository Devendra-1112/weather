import type { Request, Response } from 'express';
import { geocodingService, type GeocodingService } from '../services/geocodingService.js';
import { googleMapsService, type GoogleMapsService } from '../services/googleMapsService.js';
import {
  weatherRecordService,
  type WeatherRecordService,
} from '../services/weatherRecordService.js';
import {
  coordinatesQuerySchema,
  locationSearchQuerySchema,
  mapPreviewQuerySchema,
} from '../validators/weatherValidators.js';

export function createLocationsController(deps?: {
  geocoding?: GeocodingService;
  googleMaps?: GoogleMapsService;
  weatherRecords?: WeatherRecordService;
}) {
  const geo = deps?.geocoding ?? geocodingService;
  const maps = deps?.googleMaps ?? googleMapsService;
  const historyLogger = deps?.weatherRecords ?? weatherRecordService;

  return {
    async search(req: Request, res: Response): Promise<void> {
      const parsed = locationSearchQuerySchema.parse(req.query);
      const result = await geo.searchLocations(parsed);
      void historyLogger
        .logQueryHistory({
          queryType: 'SEARCH',
          queryLabel: parsed.q,
          cacheStatus: result.freshness.cacheStatus,
        })
        .catch(() => undefined);
      res.status(200).json({
        success: true,
        data: result,
      });
    },

    async mapPreview(req: Request, res: Response): Promise<void> {
      const parsed = mapPreviewQuerySchema.parse(req.query);
      const preview = await maps.getMapPreview({
        latitude: parsed.latitude,
        longitude: parsed.longitude,
        location: parsed.location ?? parsed.q,
        zoom: parsed.zoom,
      });
      res.status(200).json({
        success: true,
        data: preview,
      });
    },

    async mapImage(req: Request, res: Response): Promise<void> {
      const coords = coordinatesQuerySchema.parse(req.query);
      const zoomRaw = Number(req.query.zoom ?? 12);
      const zoom = Number.isInteger(zoomRaw) && zoomRaw >= 1 && zoomRaw <= 20 ? zoomRaw : 12;
      const image = await maps.getStaticMapImage({
        latitude: coords.latitude,
        longitude: coords.longitude,
        zoom,
      });
      res.setHeader('Content-Type', image.contentType);
      res.setHeader('Cache-Control', 'public, max-age=3600');
      res.status(200).send(image.data);
    },
  };
}
