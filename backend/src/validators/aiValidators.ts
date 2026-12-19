import { z } from 'zod';

export const aiChatBodySchema = z.object({
  message: z
    .string({ message: 'message is required' })
    .trim()
    .min(1, 'message cannot be empty')
    .max(2000, 'message must not exceed 2000 characters'),
  conversationId: z.string().uuid('Invalid conversationId UUID').optional(),
  locationId: z.string().uuid('Invalid locationId UUID').optional(),
  selectedLocation: z
    .object({
      id: z.string().uuid().optional(),
      name: z.string().trim().min(1).max(120).optional(),
      latitude: z.number().finite().min(-90).max(90).optional(),
      longitude: z.number().finite().min(-180).max(180).optional(),
      timezone: z.string().trim().min(1).max(64).optional(),
    })
    .optional(),
});

export const listConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const updateConversationSchema = z.object({
  title: z.string().trim().min(1, 'title is required').max(120),
});
