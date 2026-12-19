import { Router } from 'express';
import { createPreferenceController } from '../controllers/crudController.js';
import type { PreferenceService } from '../services/preferenceService.js';

export function createPreferencesRouter(deps?: { preferences?: PreferenceService }): Router {
  const router = Router();
  const controller = createPreferenceController(deps);

  router.get('/', (req, res) => controller.get(req, res));
  router.put('/', (req, res) => controller.update(req, res));

  return router;
}
