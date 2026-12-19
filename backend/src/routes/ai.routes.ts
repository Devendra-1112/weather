import { Router } from 'express';
import { createAiController } from '../controllers/aiController.js';
import type { AiService } from '../services/aiService.js';

export function createAiRouter(deps?: { ai?: AiService }): Router {
  const router = Router();
  const controller = createAiController(deps);

  router.post('/chat', (req, res) => controller.chat(req, res));
  router.get('/conversations', (req, res) => controller.listConversations(req, res));
  router.get('/conversations/:id', (req, res) => controller.getConversation(req, res));
  router.patch('/conversations/:id', (req, res) => controller.updateConversation(req, res));
  router.put('/conversations/:id', (req, res) => controller.updateConversation(req, res));
  router.delete('/conversations/:id', (req, res) => controller.deleteConversation(req, res));

  return router;
}
