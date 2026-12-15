import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { AppError, validationFailed } from '../errors.js';
import { MAX_PHOTO_BYTES, PHOTO_SIZE_MESSAGE } from '../services/photos.js';

// Files are held in memory (at most 5 MB each) so their contents can be checked
// before anything is written to disk.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PHOTO_BYTES,
    files: 1,
    fields: 10,
    fieldSize: 16 * 1024, // plenty for 2,000 characters of any language
    parts: 12,
  },
});

function toApiError(error: unknown): unknown {
  if (error instanceof multer.MulterError) {
    switch (error.code) {
      case 'LIMIT_FILE_SIZE':
        return validationFailed({ photo: PHOTO_SIZE_MESSAGE });
      case 'LIMIT_UNEXPECTED_FILE':
      case 'LIMIT_FILE_COUNT':
        return validationFailed({ photo: 'Send one image, in the "photo" field' });
      default:
        return validationFailed({ _: 'The form has too many or too large fields' });
    }
  }
  // Anything else came from reading a malformed multipart body.
  return new AppError(400, 'invalid_upload', 'The upload could not be read');
}

/**
 * Reads an optional `photo` file from a multipart/form-data request. JSON
 * requests pass straight through untouched, so one route serves both.
 * (Generic in the route parameters so `req.params.id` keeps its type in the handler after it.)
 */
export function acceptPhoto<P>(req: Request<P>, res: Response, next: NextFunction): void {
  upload.single('photo')(req as unknown as Request, res, (error: unknown) => {
    if (error) next(toApiError(error));
    else next();
  });
}