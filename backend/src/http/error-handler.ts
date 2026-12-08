import type { ErrorRequestHandler, RequestHandler } from 'express';
import { AppError, mapDatabaseError, notFound } from '../errors.js';

/** Unknown /api routes get the standard JSON error instead of Express's HTML page. */
export const apiNotFound: RequestHandler = (_req, _res, next) => {
    next(notFound('Endpoint'));
};

function toAppError(error: unknown): AppError {
    if (error instanceof AppError) return error;

  // Duplicate username or email -> 409 with a field-level message.
    const dbError = mapDatabaseError(error);
    if (dbError) return dbError;

  // Errors raised by Express's body parser carry a `type`.
    if (typeof error === 'object' && error !== null && 'type' in error) {
    if (error.type === 'entity.parse.failed') {
        return new AppError(400, 'invalid_json', 'Request body is not valid JSON');
    }
    if (error.type === 'entity.too.large') {
        return new AppError(413, 'payload_too_large', 'Request body is too large');
    }
    }

    return new AppError(500, 'internal_error', 'Something went wrong');
}

export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) {
    next(error);
    return;
    }

    const appError = toAppError(error);

    if (appError.status >= 500) {
    // Never leak internals to the client; log them for the developer.
    console.error(error);
    }

    res.status(appError.status).json({
    error: {
        code: appError.code,
        message: appError.message,
        ...(appError.fields ? { fields: appError.fields } : {}),
    },
    });
};