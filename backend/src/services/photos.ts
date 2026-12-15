import { randomUUID } from 'node:crypto';
import { fileTypeFromBuffer } from 'file-type';
import { validationFailed } from '../errors.js';
import { photoStorage } from '../storage/photo-storage.js';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export const PHOTO_TYPE_MESSAGE = 'Photo must be a JPEG, PNG or WebP image';
export const PHOTO_SIZE_MESSAGE = 'Photo must be 5 MB or smaller';
export const PHOTO_BOTH_MESSAGE = 'Choose a new photo or remove the current one, not both';

/** The only image types we accept, and the file extension we store each under. */
const EXTENSION_BY_TYPE = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
} as const;

export type PhotoContentType = keyof typeof EXTENSION_BY_TYPE;
export type PhotoExtension = (typeof EXTENSION_BY_TYPE)[PhotoContentType];

export const CONTENT_TYPE_BY_EXTENSION: Record<PhotoExtension, PhotoContentType> = {
    jpg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
};

const isPhotoType = (mime: string): mime is PhotoContentType => mime in EXTENSION_BY_TYPE;

/** A file that passed the checks but is not stored yet. */
export interface PhotoUpload {
    buffer: Buffer;
    contentType: PhotoContentType;
}

/** A file on disk, as the database records it. */
export interface StoredPhoto {
    key: string;
    contentType: PhotoContentType;
}

/**
 * Decide what an uploaded file really is by reading its first bytes. The file
 * name and the type the browser claims are ignored because either can be faked,
 * so an SVG or a script renamed to .jpg is rejected here. No file means no photo.
 */
export async function inspectUpload(
    file: { buffer: Buffer } | undefined,
): Promise<PhotoUpload | undefined> {
    if (!file) return undefined;
    if (file.buffer.length > MAX_PHOTO_BYTES) throw validationFailed({ photo: PHOTO_SIZE_MESSAGE });

    const detected = await fileTypeFromBuffer(file.buffer);
    if (!detected || !isPhotoType(detected.mime)) {
    throw validationFailed({ photo: PHOTO_TYPE_MESSAGE });
    }
    return { buffer: file.buffer, contentType: detected.mime };
}

/** Choosing a new photo and removing the current one in the same request makes no sense. */
export function assertNotBoth(upload: PhotoUpload | undefined, remove: boolean | undefined): void {
    if (upload && remove) throw validationFailed({ photo: PHOTO_BOTH_MESSAGE });
}

export async function storePhoto(upload: PhotoUpload): Promise<StoredPhoto> {
    const key = `${randomUUID()}.${EXTENSION_BY_TYPE[upload.contentType]}`;
    await photoStorage.save(key, upload.buffer);
    return { key, contentType: upload.contentType };
}

/**
 * Delete a photo file. Used after the database no longer points at it, so a
 * failure here only leaves an unused file behind. It is logged, never shown to
 * the user, and must not turn a successful request into an error.
 */
export async function discardPhoto(key: string | null | undefined): Promise<void> {
    if (!key) return;
    try {
    await photoStorage.delete(key);
    } catch (error) {
    console.error(`Could not delete photo ${key}`, error);
    }
}

/**
 * Save the new photo (if any), run the database work that records it, and if
 * that work fails delete the file again, so a failed request leaves no orphan.
 */
export async function withStoredPhoto<T>(
    upload: PhotoUpload | undefined,
    work: (photo: StoredPhoto | undefined) => Promise<T>,
): Promise<T> {
    const photo = upload ? await storePhoto(upload) : undefined;
    try {
    return await work(photo);
    } catch (error) {
    await discardPhoto(photo?.key);
    throw error;
    }
}

/**
 * What an edit does to the photo column: a new photo replaces it, "remove"
 * clears it, and sending neither keeps it as it is (undefined).
 */
export function photoChange(
    photo: StoredPhoto | undefined,
    remove: boolean | undefined,
): StoredPhoto | null | undefined {
    return photo ?? (remove ? null : undefined);
}