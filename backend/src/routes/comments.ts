import { Router } from 'express';
import { forbidden, notFound } from '../errors.js';
import { currentUserId, requireAuth } from '../http/require-auth.js';
import { deleteComment, findCommentOwner } from '../services/comments.js';

export const commentsRouter = Router();

// Every comment endpoint needs a signed-in user (R8).
commentsRouter.use(requireAuth);

/** A malformed id can never match a comment, so it is a plain "not found". */
function parseCommentId(raw: string): number {
  if (!/^\d{1,15}$/.test(raw)) throw notFound('Comment');
  return Number(raw);
}

/**
 * R5: delete a comment. Only its own author may do it. The author of the post
 * cannot remove other people's comments in this version.
 */
commentsRouter.delete('/:id', async (req, res) => {
  const commentId = parseCommentId(req.params.id);

  const ownerId = await findCommentOwner(commentId);
  if (ownerId === null) throw notFound('Comment');
  if (ownerId !== currentUserId(req)) throw forbidden('Only the author can delete this comment');

  await deleteComment(commentId);
  res.status(204).end();
});