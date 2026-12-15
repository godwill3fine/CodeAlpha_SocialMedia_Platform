import { Router } from 'express';
import { pipeline } from 'node:stream/promises';
import { notFound } from '../errors.js';
import { requireAuth } from '../http/require-auth.js';
import { CONTENT_TYPE_BY_EXTENSION, type PhotoExtension } from '../services/photos.js';
import { PHOTO_KEY_PATTERN, photoStorage } from '../storage/photo-storage.js';

export const photosRouter = Router();

// Photos are never public: only signed-in users can fetch them (R2, R3, R8).
photosRouter.use(requireAuth);

/** Serve a stored photo. */
photosRouter.get('/:key', async (req, res) => {
  const { key } = req.params;
  const file = PHOTO_KEY_PATTERN.test(key) ? await photoStorage.open(key) : null;
  if (!file) throw notFound('Photo');

  // The type comes from our own file name, which was set from the checked contents.
  const extension = key.slice(key.lastIndexOf('.') + 1) as PhotoExtension;
  res.setHeader('Content-Type', CONTENT_TYPE_BY_EXTENSION[extension]);
  res.setHeader('Content-Length', file.size);
  // A key never changes its contents, so the browser may keep the file for a day.
  // "private" stops shared caches from storing it.
  res.setHeader('Cache-Control', 'private, max-age=86400');

  try {
    await pipeline(file.stream, res);
  } catch {
    // The client went away or the file vanished mid-read; nothing useful to send.
    res.destroy();
  }
});