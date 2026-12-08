import { Router, type Request } from 'express';
import { forbidden, notFound } from '../errors.js';
import { parseCursor, parseLimit } from '../http/pagination.js';
import { currentUserId, requireAuth } from '../http/require-auth.js';
import { commentInputSchema } from '../schemas/comments.js';
import { parseInput } from '../schemas/common.js';
import { postInputSchema } from '../schemas/posts.js';
import { createComment, listComments } from '../services/comments.js';
import { likePost, unlikePost } from '../services/likes.js';
import {
  createPost,
  deletePost,
  findPostOwner,
  getPost,
  listFeed,
  updatePostText,
} from '../services/posts.js';

export const postsRouter = Router();

// Every post endpoint needs a signed-in user (R8).
postsRouter.use(requireAuth);

/** A malformed id can never match a post, so it is a plain "not found". */
function parsePostId(raw: string): number {
  if (!/^\d{1,15}$/.test(raw)) throw notFound('Post');
  return Number(raw);
}

/**
 * Only the author may change a post (R3). This runs on the server for every
 * request, whatever the front end shows or hides.
 */
async function assertAuthor(req: Request, postId: number): Promise<void> {
  const ownerId = await findPostOwner(postId);
  if (ownerId === null) throw notFound('Post');
  if (ownerId !== currentUserId(req)) throw forbidden('Only the author can change this post');
}

/** Comments and likes hang off a post, so a missing post is a 404 before anything else. */
async function assertPostExists(postId: number): Promise<void> {
  if ((await findPostOwner(postId)) === null) throw notFound('Post');
}

/** R4: the global feed, newest first, one page per request (infinite scroll). */
postsRouter.get('/', async (req, res) => {
  const limit = parseLimit(req.query.limit);
  const cursor = parseCursor(req.query.cursor);
  res.json(await listFeed(currentUserId(req), limit, cursor));
});

/** R3: create a post. */
postsRouter.post('/', async (req, res) => {
  const { text } = parseInput(postInputSchema, req.body);
  const post = await createPost(currentUserId(req), text);
  res.status(201).json({ post });
});

/** R3: open one post. */
postsRouter.get('/:id', async (req, res) => {
  const post = await getPost(currentUserId(req), parsePostId(req.params.id));
  if (!post) throw notFound('Post');
  res.json({ post });
});

/** R3: edit a post (author only). */
postsRouter.patch('/:id', async (req, res) => {
  const postId = parsePostId(req.params.id);
  await assertAuthor(req, postId);

  const { text } = parseInput(postInputSchema, req.body);
  if (!(await updatePostText(postId, text))) throw notFound('Post');

  const post = await getPost(currentUserId(req), postId);
  if (!post) throw notFound('Post');
  res.json({ post });
});

/** R3: delete a post with its comments and likes (author only). */
postsRouter.delete('/:id', async (req, res) => {
  const postId = parsePostId(req.params.id);
  await assertAuthor(req, postId);
  await deletePost(postId);
  res.status(204).end();
});

/** R5: the comments on a post, oldest first, one page per request. */
postsRouter.get('/:id/comments', async (req, res) => {
  const postId = parsePostId(req.params.id);
  const limit = parseLimit(req.query.limit);
  const cursor = parseCursor(req.query.cursor);
  await assertPostExists(postId);
  res.json(await listComments(postId, limit, cursor));
});

/** R5: add a comment to a post. */
postsRouter.post('/:id/comments', async (req, res) => {
  const postId = parsePostId(req.params.id);
  await assertPostExists(postId);

  const { text } = parseInput(commentInputSchema, req.body);
  const comment = await createComment(postId, currentUserId(req), text);
  res.status(201).json({ comment });
});

/** R6: like a post. Repeating it changes nothing. */
postsRouter.put('/:id/like', async (req, res) => {
  const postId = parsePostId(req.params.id);
  await assertPostExists(postId);
  res.json(await likePost(postId, currentUserId(req)));
});

/** R6: remove your like. Repeating it changes nothing. */
postsRouter.delete('/:id/like', async (req, res) => {
  const postId = parsePostId(req.params.id);
  await assertPostExists(postId);
  res.json(await unlikePost(postId, currentUserId(req)));
});