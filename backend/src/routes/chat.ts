import { Router } from 'express';
import { env } from '../config/env';
import * as chatbotController from '../controllers/chatbotController';
import { requireAuth } from '../middleware/auth';
import { createSlidingWindowRateLimiter } from '../middleware/rateLimit';
import { validate, validateBody, validateParams } from '../middleware/validate';
import {
  createChatSessionSchema,
  sendChatMessageSchema,
  sessionIdParamSchema,
  updateChatSessionSchema,
} from '../validators/chatbot';

const router = Router();

export const chatMessageRateLimiter = createSlidingWindowRateLimiter({
  windowMs: env.CHAT_RATE_LIMIT_WINDOW_MS,
  max: env.CHAT_RATE_LIMIT_MAX,
  keyPrefix: 'chat-msg',
  message: 'Too many chat messages sent. Please wait a moment before trying again.',
});

router.use(requireAuth);

router.get('/sessions', chatbotController.getChatSessions);
router.post(
  '/sessions',
  validateBody(createChatSessionSchema),
  chatbotController.postChatSession
);
router.patch(
  '/sessions/:sessionId',
  validate({
    params: sessionIdParamSchema,
    body: updateChatSessionSchema,
  }),
  chatbotController.patchChatSession
);
router.delete(
  '/sessions/:sessionId',
  validateParams(sessionIdParamSchema),
  chatbotController.deleteChatSession
);
router.get(
  '/sessions/:sessionId/messages',
  validateParams(sessionIdParamSchema),
  chatbotController.getChatMessages
);
router.post(
  '/sessions/:sessionId/messages',
  chatMessageRateLimiter,
  validate({
    params: sessionIdParamSchema,
    body: sendChatMessageSchema,
  }),
  chatbotController.postChatMessage
);

export default router;
