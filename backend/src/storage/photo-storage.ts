import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { config } from '../config.js';

/**
 * A stored photo's name is a random UUID plus an extension chosen by the server
 * from the checked file contents, never from what the client called the file.
 * Every storage method refuses anything else, so a crafted key such as
 * "../../etc/passwd" can never reach the disk.
 */
export const PHOTO_KEY_PATTERN =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$/;

/**
 * Where photos live. Today that is a folder on disk; moving to an S3-compatible
 * bucket later means writing another class with these three methods.
 */
export interface PhotoStorage {
    save(key: string, data: Buffer): Promise<void>;
  /** Null when there is no such photo. */
    open(key: string): Promise<{ stream: Readable; size: number } | null>;
  /** Deleting a photo that is already gone is not an error. */
    delete(key: string): Promise<void>;
}

export class LocalPhotoStorage implements PhotoStorage {
    constructor(private readonly directory: string) {}

    private pathFor(key: string): string {
    if (!PHOTO_KEY_PATTERN.test(key)) throw new Error('Invalid photo key');
    return path.join(this.directory, key);
    }

    async save(key: string, data: Buffer): Promise<void> {
    const filePath = this.pathFor(key);
    await mkdir(this.directory, { recursive: true });
    // "wx": fail instead of overwriting, so one photo can never replace another.
    await writeFile(filePath, data, { flag: 'wx' });
    }

async open(key: string): Promise<{ stream: Readable; size: number } | null> {
    if (!PHOTO_KEY_PATTERN.test(key)) return null;
    const filePath = this.pathFor(key);
    try {
        const info = await stat(filePath);
        if (!info.isFile()) return null;
        return { stream: createReadStream(filePath), size: info.size };
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw error;
    }
    }
async delete(key: string): Promise<void> {
    await rm(this.pathFor(key), { force: true });
    }
}

export const photoStorage: PhotoStorage = new LocalPhotoStorage(path.resolve(config.UPLOAD_DIR));