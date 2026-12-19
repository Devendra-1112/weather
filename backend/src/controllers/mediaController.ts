import type { Request, Response } from 'express';
import { youtubeService, type YouTubeService } from '../services/youtubeService.js';
import { youtubeQuerySchema } from '../validators/weatherValidators.js';

export function createMediaController(deps?: { youtube?: YouTubeService }) {
  const yt = deps?.youtube ?? youtubeService;

  return {
    async youtube(req: Request, res: Response): Promise<void> {
      const parsed = youtubeQuerySchema.parse(req.query);
      const result = await yt.searchLocationVideos(parsed);
      res.status(200).json({
        success: true,
        data: result,
      });
    },
  };
}
