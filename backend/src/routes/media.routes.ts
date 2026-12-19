import { Router } from 'express';
import { createMediaController } from '../controllers/mediaController.js';
import type { YouTubeService } from '../services/youtubeService.js';

export function createMediaRouter(deps?: { youtube?: YouTubeService }): Router {
  const router = Router();
  const controller = createMediaController(deps);

  router.get('/youtube', (req, res) => controller.youtube(req, res));

  return router;
}
