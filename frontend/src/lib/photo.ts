export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

// The same wording as the server, so a message reads the same wherever it comes from.
export const PHOTO_TYPE_MESSAGE = 'Photo must be a JPEG, PNG or WebP image';
export const PHOTO_SIZE_MESSAGE = 'Photo must be 5 MB or smaller';

/** A quick check before uploading. The server still checks the real file contents. */
export function photoProblem(file: File): string | undefined {
  if (!PHOTO_TYPES.includes(file.type)) return PHOTO_TYPE_MESSAGE;
  if (file.size > MAX_PHOTO_BYTES) return PHOTO_SIZE_MESSAGE;
  return undefined;
}
