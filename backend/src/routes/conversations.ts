import { Router } from 'express';
import { notFound } from '../errors.js';
import { parseCursor, parseLimit } from '../http/pagination.js';
import { messageRateLimiter } from '../http/rate-limit.js';
import { currentUserId, requireAuth } from '../http/require-auth.js';
import { parseInput } from '../schemas/common.js';
import { messageInputSchema } from '../schemas/messages.js';
import {
  countUnread,
  getConversation,
  listConversations,
  listMessages,
  markRead,
  sendMessage,
} from '../services/messages.js';

export const conversationsRouter = Router();

// Messages are private: every endpoint needs a signed-in user (R8).
conversationsRouter.use(requireAuth);

/** A malformed id can never match a chat, so it is a plain "not found". */
function parseConversationId(raw: string): number {
  if (!/^\d{1,15}$/.test(raw)) throw notFound('Conversation');
  return Number(raw);
}

/**
 * Someone else's chat is reported as "not found", not "forbidden", so the API
 * does not reveal which chats exist.
 */
async function requireMyConversation(me: number, raw: string) {
  const conversation = await getConversation(me, parseConversationId(raw));
  if (!conversation) throw notFound('Conversation');
  return conversation;
}

/** Your inbox: chats with messages, most recent activity first. */
conversationsRouter.get('/', async (req, res) => {
  const limit = parseLimit(req.query.limit);
  const cursor = parseCursor(req.query.cursor);
  res.json(await listConversations(currentUserId(req), limit, cursor));
});

/** The number behind the unread badge. Declared before /:id so "unread-count" is not read as an id. */
conversationsRouter.get('/unread-count', async (req, res) => {
  res.json({ unreadCount: await countUnread(currentUserId(req)) });
});

/** One chat, with the other person and your unread count. */
conversationsRouter.get('/:id', async (req, res) => {
  const conversation = await requireMyConversation(currentUserId(req), req.params.id);
  res.json({ conversation });
});

/** The messages in a chat, newest first, one page per request. */
conversationsRouter.get('/:id/messages', async (req, res) => {
  const limit = parseLimit(req.query.limit);
  const cursor = parseCursor(req.query.cursor);
  const conversation = await requireMyConversation(currentUserId(req), req.params.id);
  res.json(await listMessages(Number(conversation.id), limit, cursor));
});

/** Send a message. */
conversationsRouter.post('/:id/messages', messageRateLimiter, async (req, res) => {
  const me = currentUserId(req);
  const conversation = await requireMyConversation(me, String(req.params.id));
  const { text } = parseInput(messageInputSchema, req.body);
  const message = await sendMessage(me, Number(conversation.id), text);
  res.status(201).json({ message });
});

/** Mark the chat as read for you. Repeating it changes nothing. */
conversationsRouter.post('/:id/read', async (req, res) => {
  const me = currentUserId(req);
  const conversation = await requireMyConversation(me, req.params.id);
  await markRead(me, Number(conversation.id));
  res.status(204).end();
});
