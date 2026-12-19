import { Router } from 'express';
import { createLocationCrudController } from '../controllers/crudController.js';
import { createLocationsController } from '../controllers/locationsController.js';
import type { GeocodingService } from '../services/geocodingService.js';
import type { GoogleMapsService } from '../services/googleMapsService.js';
import type { LocationCrudService } from '../services/locationCrudService.js';

import type { WeatherRecordService } from '../services/weatherRecordService.js';

export function createLocationsRouter(deps?: {
  geocoding?: GeocodingService;
  googleMaps?: GoogleMapsService;
  locationCrud?: LocationCrudService;
  weatherRecords?: WeatherRecordService;
}): Router {
  const router = Router();
  const searchController = createLocationsController(deps);
  const crudController = createLocationCrudController(deps);

  // Static search & map endpoints MUST precede :id route
  router.get('/search', (req, res) => searchController.search(req, res));
  router.get('/map-preview', (req, res) => searchController.mapPreview(req, res));
  router.get('/map-image', (req, res) => searchController.mapImage(req, res));

  router.get('/', (req, res) => crudController.list(req, res));
  router.post('/', (req, res) => crudController.create(req, res));
  router.get('/:id', (req, res) => crudController.getById(req, res));
  router.put('/:id', (req, res) => crudController.update(req, res));
  router.patch('/:id', (req, res) => crudController.update(req, res));
  router.delete('/:id', (req, res) => crudController.remove(req, res));

  return router;
}
