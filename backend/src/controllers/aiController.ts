import type { Request, Response } from 'express';
import { aiService, type AiService } from '../services/aiService.js';
import {
  aiChatBodySchema,
  listConversationsQuerySchema,
  updateConversationSchema,
} from '../validators/aiValidators.js';
import { uuidParamSchema } from '../validators/crudValidators.js';

export function createAiController(deps?: { ai?: AiService }) {
  const service = deps?.ai ?? aiService;

  return {
    async chat(req: Request, res: Response): Promise<void> {
      const payload = aiChatBodySchema.parse(req.body);
      const result = await service.chat(payload);
      res.status(200).json({ success: true, data: result });
    },

    async listConversations(req: Request, res: Response): Promise<void> {
      const query = listConversationsQuerySchema.parse(req.query);
      const result = await service.listConversations(query);
      res.status(200).json({ success: true, data: result });
    },

    async getConversation(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const result = await service.getConversationById(id);
      res.status(200).json({ success: true, data: result });
    },

    async updateConversation(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const { title } = updateConversationSchema.parse(req.body);
      const result = await service.updateConversationTitle(id, title);
      res.status(200).json({ success: true, data: result });
    },

    async deleteConversation(req: Request, res: Response): Promise<void> {
      const { id } = uuidParamSchema.parse(req.params);
      const result = await service.deleteConversation(id);
      res.status(200).json({ success: true, data: result });
    },
  };
}
