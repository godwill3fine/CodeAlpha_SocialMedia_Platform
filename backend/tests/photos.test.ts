import { readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { pool } from '../src/db/index.js';
import { withStoredPhoto } from '../src/services/photos.js';
import { createPost } from '../src/services/posts.js';

const app = createApp();
const ORIGIN = 'http://localhost:5173';
const MB = 1024 * 1024;

// Tiny real images (2x2 pixels), made with an image library.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4XmM8ISfHwMDAxAAGAA0EAQiQ5XCBAAAAAElFTkSuQmCC',
  'base64',
);
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDkKKKK8U/TD//Z',
  'base64',
);
const WEBP = Buffer.from(
  'UklGRjoAAABXRUJQVlA4IC4AAACwAQCdASoCAAIAAUAmJaACdLoABDAAAP7x3I/4DdfFtMv/vYL/3YL/3YL/WwAA',
  'base64',
);

// Files that must be refused, whatever their name or claimed type says.
const GIF = Buffer.from('474946383961010001000000003b', 'hex');
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
const FAKE = Buffer.from('this is plain text pretending to be an image');

const TYPE_MESSAGE = 'Photo must be a JPEG, PNG or WebP image';
const SIZE_MESSAGE = 'Photo must be 5 MB or smaller';
const BOTH_MESSAGE = 'Choose a new photo or remove the current one, not both';

type Client = ReturnType<typeof request.agent>;

const uploadDir = path.resolve(config.UPLOAD_DIR);

/** Names of the files currently in the upload folder. */
async function storedFiles(): Promise<string[]> {
  try {
    return (await readdir(uploadDir)).sort();
  } catch {
    return [];
  }
}

async function wipeUploads(): Promise<void> {
  // Never delete anything but the folder meant for tests.
  if (path.basename(uploadDir) !== 'uploads-test') {
    throw new Error(`Refusing to clear ${uploadDir}: it is not the test upload folder`);
  }
  await rm(uploadDir, { recursive: true, force: true });
}

beforeEach(async () => {
  await pool.query('truncate users restart identity cascade');
  await wipeUploads();
});

afterAll(async () => {
  await wipeUploads();
  await pool.end();
});

async function signUp(username: string): Promise<{ agent: Client; id: number }> {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/auth/register')
    .set('Origin', ORIGIN)
    .send({ username, email: `${username}@example.com`, password: 'a long password' });
  expect(res.status).toBe(201);
  return { agent, id: Number(res.body.user.id) };
}

interface FileOptions {
  filename?: string;
  contentType?: string;
}

/** POST /api/posts as a multipart form, with or without a photo. */
function publish(agent: Client, text: string, file?: Buffer, options: FileOptions = {}) {
  const req = agent.post('/api/posts').set('Origin', ORIGIN).field('text', text);
  return file
    ? req.attach('photo', file, {
        filename: options.filename ?? 'photo.png',
        contentType: options.contentType ?? 'image/png',
      })
    : req;
}

/** PATCH /api/posts/:id as a multipart form. `fields` are extra text fields. */
function editPost(
  agent: Client,
  postId: string,
  text: string,
  file?: Buffer,
  fields: Record<string, string> = {},
) {
  let req = agent.patch(`/api/posts/${postId}`).set('Origin', ORIGIN).field('text', text);
  for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
  return file ? req.attach('photo', file, { filename: 'new.jpg', contentType: 'image/jpeg' }) : req;
}

/** PATCH /api/me/profile as a multipart form. */
function editProfile(
  agent: Client,
  fields: Record<string, string>,
  file?: Buffer,
  options: FileOptions = {},
) {
  let req = agent.patch('/api/me/profile').set('Origin', ORIGIN);
  for (const [name, value] of Object.entries(fields)) req = req.field(name, value);
  return file
    ? req.attach('photo', file, {
        filename: options.filename ?? 'me.png',
        contentType: options.contentType ?? 'image/png',
      })
    : req;
}

const keyOf = (photoUrl: string) => photoUrl.replace('/api/photos/', '');

/** Create a post with a PNG and return what later checks need. */
async function postWithPhoto(agent: Client, text = 'with photo') {
  const res = await publish(agent, text, PNG);
  expect(res.status).toBe(201);
  const photoUrl = res.body.post.photoUrl as string;
  return { id: res.body.post.id as string, photoUrl, key: keyOf(photoUrl) };
}

describe('signed-out requests', () => {
  it('cannot fetch a photo or upload one', async () => {
    const photo = await request(app).get('/api/photos/00000000-0000-4000-8000-000000000000.png');
    expect(photo.status).toBe(401);

    const upload = await request(app)
      .post('/api/posts')
      .set('Origin', ORIGIN)
      .field('text', 'hi')
      .attach('photo', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(upload.status).toBe(401);
    expect(await storedFiles()).toEqual([]);
  });
});

describe('creating a post with a photo', () => {
  it.each([
    ['png', PNG, 'image/png'],
    ['jpg', JPEG, 'image/jpeg'],
    ['webp', WEBP, 'image/webp'],
  ] as const)('stores a %s file and records its key and type', async (extension, file, mime) => {
    const { agent } = await signUp('alice_1');
    const res = await publish(agent, 'hello', file, {
      filename: `pic.${extension}`,
      contentType: mime,
    });

    expect(res.status).toBe(201);
    const photoUrl: string = res.body.post.photoUrl;
    expect(photoUrl).toMatch(
      new RegExp(`^/api/photos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.${extension}$`),
    );

    const key = keyOf(photoUrl);
    expect(await storedFiles()).toEqual([key]);
    expect(Buffer.compare(await readFile(path.join(uploadDir, key)), file)).toBe(0);

    const { rows } = await pool.query('select photo_url, photo_content_type from posts');
    expect(rows).toEqual([{ photo_url: key, photo_content_type: mime }]);
  });

  it('decides the type from the contents, not the file name or the claimed type', async () => {
    const { agent } = await signUp('alice_1');
    const res = await publish(agent, 'sneaky', PNG, {
      filename: 'document.exe',
      contentType: 'text/plain',
    });
    expect(res.status).toBe(201);
    expect(res.body.post.photoUrl).toMatch(/\.png$/);
    const { rows } = await pool.query('select photo_content_type from posts');
    expect(rows[0].photo_content_type).toBe('image/png');
  });

  it('still works with text only, and stores no file', async () => {
    const { agent } = await signUp('alice_1');
    const res = await publish(agent, 'just words');
    expect(res.status).toBe(201);
    expect(res.body.post.photoUrl).toBeNull();
    expect(await storedFiles()).toEqual([]);
  });

  it('shows the photo on the post, in the feed and on the author\'s profile', async () => {
    const { agent } = await signUp('alice_1');
    const { id, photoUrl } = await postWithPhoto(agent);

    expect((await agent.get(`/api/posts/${id}`)).body.post.photoUrl).toBe(photoUrl);
    expect((await agent.get('/api/posts')).body.items[0].photoUrl).toBe(photoUrl);
    expect((await agent.get('/api/users/alice_1/posts')).body.items[0].photoUrl).toBe(photoUrl);
  });

  it.each([
    ['a GIF', GIF, 'image/gif'],
    ['an SVG', SVG, 'image/svg+xml'],
    ['a PDF', PDF, 'application/pdf'],
    ['text claiming to be a PNG', FAKE, 'image/png'],
    ['an empty file', Buffer.alloc(0), 'image/png'],
  ] as const)('rejects %s and saves nothing', async (_name, file, claimed) => {
    const { agent } = await signUp('alice_1');
    const res = await publish(agent, 'hello', file, { filename: 'photo.png', contentType: claimed });

    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ photo: TYPE_MESSAGE });
    expect((await pool.query('select count(*)::int as n from posts')).rows[0].n).toBe(0);
    expect(await storedFiles()).toEqual([]);
  });

  it('rejects a file over 5 MB and saves nothing', async () => {
    const { agent } = await signUp('alice_1');
    const tooBig = Buffer.alloc(5 * MB + 1);
    JPEG.copy(tooBig);

    const res = await publish(agent, 'big', tooBig, { filename: 'big.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ photo: SIZE_MESSAGE });
    expect(await storedFiles()).toEqual([]);
  });

  it('accepts a file of exactly 5 MB', async () => {
    const { agent } = await signUp('alice_1');
    const exact = Buffer.alloc(5 * MB);
    JPEG.copy(exact);

    const res = await publish(agent, 'exactly', exact, { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(201);
    expect(await storedFiles()).toHaveLength(1);
  });

  it('reports a bad text and a bad photo together, and stores nothing', async () => {
    const { agent } = await signUp('alice_1');
    const res = await publish(agent, '   ', GIF, { filename: 'a.gif', contentType: 'image/gif' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({
      text: 'Post cannot be blank',
      photo: TYPE_MESSAGE,
    });
    expect(await storedFiles()).toEqual([]);
  });

  it('does not store a valid photo when the text is invalid', async () => {
    const { agent } = await signUp('alice_1');
    const res = await publish(agent, '', PNG);
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ text: 'Post cannot be blank' });
    expect(await storedFiles()).toEqual([]);
  });

  it('rejects a file sent under the wrong field name', async () => {
    const { agent } = await signUp('alice_1');
    const res = await agent
      .post('/api/posts')
      .set('Origin', ORIGIN)
      .field('text', 'hello')
      .attach('image', PNG, { filename: 'a.png', contentType: 'image/png' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ photo: 'Send one image, in the "photo" field' });
    expect(await storedFiles()).toEqual([]);
  });

  it('rejects more than one photo', async () => {
    const { agent } = await signUp('alice_1');
    const res = await agent
      .post('/api/posts')
      .set('Origin', ORIGIN)
      .field('text', 'hello')
      .attach('photo', PNG, { filename: 'a.png', contentType: 'image/png' })
      .attach('photo', PNG, { filename: 'b.png', contentType: 'image/png' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields.photo).toBeDefined();
    expect(await storedFiles()).toEqual([]);
  });

  it('removes the stored file again when the database refuses the post', async () => {
    const { id } = await signUp('alice_1');
    // A user id that does not exist makes the insert fail after the file was written.
    await expect(
      withStoredPhoto({ buffer: PNG, contentType: 'image/png' }, (photo) =>
        createPost(id + 1000, 'orphan?', photo),
      ),
    ).rejects.toThrow();
    expect(await storedFiles()).toEqual([]);
  });
});

describe('GET /api/photos/:key', () => {
  it('serves the stored bytes to any signed-in user', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const { photoUrl } = await postWithPhoto(alice.agent);

    const res = await bob.agent.get(photoUrl);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('private, max-age=86400');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.isBuffer(res.body)).toBe(true);
    expect(Buffer.compare(res.body, PNG)).toBe(0);
  });

  it('serves a JPEG and a WebP with their own content types', async () => {
    const { agent } = await signUp('alice_1');
    const jpeg = await publish(agent, 'j', JPEG, { filename: 'a.jpg', contentType: 'image/jpeg' });
    const webp = await publish(agent, 'w', WEBP, { filename: 'a.webp', contentType: 'image/webp' });

    expect((await agent.get(jpeg.body.post.photoUrl)).headers['content-type']).toBe('image/jpeg');
    expect((await agent.get(webp.body.post.photoUrl)).headers['content-type']).toBe('image/webp');
  });

  it('answers 404 for anything that is not one of our keys', async () => {
    const { agent } = await signUp('alice_1');
    const missing = '00000000-0000-4000-8000-000000000000';
    for (const key of [
      'nothing',
      '..%2F..%2Fetc%2Fpasswd',
      `${missing}.gif`,
      `${missing}.PNG`,
      `${missing.toUpperCase()}.png`,
      `${missing}.png`, // well-formed, but no such file
    ]) {
      const res = await agent.get(`/api/photos/${key}`);
      expect(res.status, key).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
  });
});

describe('editing a post\'s photo', () => {
  it('replaces the photo and deletes the old file', async () => {
    const { agent } = await signUp('alice_1');
    const original = await postWithPhoto(agent);

    const res = await editPost(agent, original.id, 'new text', JPEG);
    expect(res.status).toBe(200);
    expect(res.body.post.text).toBe('new text');
    expect(res.body.post.edited).toBe(true);
    expect(res.body.post.photoUrl).toMatch(/\.jpg$/);
    expect(res.body.post.photoUrl).not.toBe(original.photoUrl);

    expect(await storedFiles()).toEqual([keyOf(res.body.post.photoUrl)]);
    const { rows } = await pool.query('select photo_content_type from posts');
    expect(rows[0].photo_content_type).toBe('image/jpeg');
    expect((await agent.get(original.photoUrl)).status).toBe(404);
  });

  it('keeps the photo when none is sent', async () => {
    const { agent } = await signUp('alice_1');
    const original = await postWithPhoto(agent);

    const json = await agent
      .patch(`/api/posts/${original.id}`)
      .set('Origin', ORIGIN)
      .send({ text: 'only the text changed' });
    expect(json.status).toBe(200);
    expect(json.body.post.photoUrl).toBe(original.photoUrl);

    const form = await editPost(agent, original.id, 'again, as a form');
    expect(form.body.post.photoUrl).toBe(original.photoUrl);
    expect(await storedFiles()).toEqual([original.key]);
  });

  it('adds a photo to a post that had none', async () => {
    const { agent } = await signUp('alice_1');
    const created = await publish(agent, 'plain');
    const res = await editPost(agent, created.body.post.id, 'plain', WEBP);
    expect(res.status).toBe(200);
    expect(res.body.post.photoUrl).toMatch(/\.webp$/);
    expect(await storedFiles()).toHaveLength(1);
  });

  it('removes the photo with removePhoto in a JSON body', async () => {
    const { agent } = await signUp('alice_1');
    const original = await postWithPhoto(agent);

    const res = await agent
      .patch(`/api/posts/${original.id}`)
      .set('Origin', ORIGIN)
      .send({ text: 'no photo now', removePhoto: true });
    expect(res.status).toBe(200);
    expect(res.body.post.photoUrl).toBeNull();

    const { rows } = await pool.query('select photo_url, photo_content_type from posts');
    expect(rows).toEqual([{ photo_url: null, photo_content_type: null }]);
    expect(await storedFiles()).toEqual([]);
  });

  it('removes the photo with removePhoto in a form', async () => {
    const { agent } = await signUp('alice_1');
    const original = await postWithPhoto(agent);

    const res = await editPost(agent, original.id, 'no photo now', undefined, { removePhoto: 'true' });
    expect(res.status).toBe(200);
    expect(res.body.post.photoUrl).toBeNull();
    expect(await storedFiles()).toEqual([]);
  });

  it('treats removePhoto "false" as keep', async () => {
    const { agent } = await signUp('alice_1');
    const original = await postWithPhoto(agent);
    const res = await editPost(agent, original.id, 'same photo', undefined, { removePhoto: 'false' });
    expect(res.status).toBe(200);
    expect(res.body.post.photoUrl).toBe(original.photoUrl);
  });

  it('rejects a new photo together with removePhoto, and changes nothing', async () => {
    const { agent } = await signUp('alice_1');
    const original = await postWithPhoto(agent, 'before');

    const res = await editPost(agent, original.id, 'after', JPEG, { removePhoto: 'true' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ photo: BOTH_MESSAGE });

    const post = await agent.get(`/api/posts/${original.id}`);
    expect(post.body.post).toMatchObject({ text: 'before', photoUrl: original.photoUrl });
    expect(await storedFiles()).toEqual([original.key]);
  });

  it('rejects a removePhoto value that is not true or false', async () => {
    const { agent } = await signUp('alice_1');
    const original = await postWithPhoto(agent);
    const res = await editPost(agent, original.id, 'x', undefined, { removePhoto: 'maybe' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields.removePhoto).toBe('removePhoto must be true or false');
  });

  it('rejects an invalid new photo and keeps the old photo and text', async () => {
    const { agent } = await signUp('alice_1');
    const original = await postWithPhoto(agent, 'before');

    const res = await agent
      .patch(`/api/posts/${original.id}`)
      .set('Origin', ORIGIN)
      .field('text', 'after')
      .attach('photo', SVG, { filename: 'x.svg', contentType: 'image/svg+xml' });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ photo: TYPE_MESSAGE });

    const post = await agent.get(`/api/posts/${original.id}`);
    expect(post.body.post).toMatchObject({ text: 'before', photoUrl: original.photoUrl });
    expect(await storedFiles()).toEqual([original.key]);
  });

  it('refuses anyone but the author, and stores nothing', async () => {
    const alice = await signUp('alice_1');
    const bob = await signUp('bob_2');
    const original = await postWithPhoto(alice.agent, 'mine');

    const res = await editPost(bob.agent, original.id, 'hijacked', JPEG);
    expect(res.status).toBe(403);

    const post = await alice.agent.get(`/api/posts/${original.id}`);
    expect(post.body.post).toMatchObject({ text: 'mine', photoUrl: original.photoUrl });
    expect(await storedFiles()).toEqual([original.key]);
  });

  it('answers 404 for a post that does not exist, and stores nothing', async () => {
    const { agent } = await signUp('alice_1');
    const res = await editPost(agent, '999', 'x', PNG);
    expect(res.status).toBe(404);
    expect(await storedFiles()).toEqual([]);
  });
});

describe('deleting a post', () => {
  it('removes its photo file', async () => {
    const { agent } = await signUp('alice_1');
    const created = await postWithPhoto(agent);

    const res = await agent.delete(`/api/posts/${created.id}`).set('Origin', ORIGIN);
    expect(res.status).toBe(204);
    expect(await storedFiles()).toEqual([]);
    expect((await agent.get(created.photoUrl)).status).toBe(404);
  });

  it('leaves other posts\' photos alone', async () => {
    const { agent } = await signUp('alice_1');
    const first = await postWithPhoto(agent, 'first');
    const second = await postWithPhoto(agent, 'second');

    await agent.delete(`/api/posts/${first.id}`).set('Origin', ORIGIN);
    expect(await storedFiles()).toEqual([second.key]);
  });
});

describe('profile photo', () => {
  it('uploads a photo and shows it everywhere the profile appears', async () => {
    const { agent } = await signUp('alice_1');
    const res = await editProfile(agent, {}, PNG);

    expect(res.status).toBe(200);
    const photoUrl: string = res.body.profile.photoUrl;
    expect(photoUrl).toMatch(/^\/api\/photos\/[0-9a-f-]{36}\.png$/);

    expect((await agent.get('/api/me')).body.user.photoUrl).toBe(photoUrl);
    expect((await agent.get('/api/users/alice_1')).body.profile.photoUrl).toBe(photoUrl);

    const post = await agent.post('/api/posts').set('Origin', ORIGIN).send({ text: 'hi' });
    expect(post.body.post.author.photoUrl).toBe(photoUrl);

    const { rows } = await pool.query('select photo_url, photo_content_type from profiles');
    expect(rows).toEqual([{ photo_url: keyOf(photoUrl), photo_content_type: 'image/png' }]);
    expect((await agent.get(photoUrl)).status).toBe(200);
  });

  it('changes the name, bio and photo in one request', async () => {
    const { agent } = await signUp('alice_1');
    const res = await editProfile(agent, { displayName: 'Alice W', bio: 'Hello' }, JPEG, {
      filename: 'me.jpg',
      contentType: 'image/jpeg',
    });
    expect(res.status).toBe(200);
    expect(res.body.profile).toMatchObject({ displayName: 'Alice W', bio: 'Hello' });
    expect(res.body.profile.photoUrl).toMatch(/\.jpg$/);
  });

  it('replaces the photo and deletes the old file', async () => {
    const { agent } = await signUp('alice_1');
    const first = await editProfile(agent, {}, PNG);
    const second = await editProfile(agent, {}, WEBP, { filename: 'me.webp', contentType: 'image/webp' });

    expect(second.body.profile.photoUrl).toMatch(/\.webp$/);
    expect(await storedFiles()).toEqual([keyOf(second.body.profile.photoUrl)]);
    expect((await agent.get(first.body.profile.photoUrl)).status).toBe(404);
  });

  it('keeps the photo when only the text changes', async () => {
    const { agent } = await signUp('alice_1');
    const first = await editProfile(agent, {}, PNG);
    const second = await agent
      .patch('/api/me/profile')
      .set('Origin', ORIGIN)
      .send({ bio: 'new bio' });
    expect(second.body.profile.photoUrl).toBe(first.body.profile.photoUrl);
    expect(await storedFiles()).toHaveLength(1);
  });

  it('removes the photo with removePhoto, in JSON or in a form', async () => {
    const { agent } = await signUp('alice_1');
    await editProfile(agent, {}, PNG);
    const viaJson = await agent
      .patch('/api/me/profile')
      .set('Origin', ORIGIN)
      .send({ removePhoto: true });
    expect(viaJson.status).toBe(200);
    expect(viaJson.body.profile.photoUrl).toBeNull();
    expect(await storedFiles()).toEqual([]);

    await editProfile(agent, {}, PNG);
    const viaForm = await editProfile(agent, { removePhoto: 'true' });
    expect(viaForm.body.profile.photoUrl).toBeNull();
    expect(await storedFiles()).toEqual([]);

    const { rows } = await pool.query('select photo_url, photo_content_type from profiles');
    expect(rows).toEqual([{ photo_url: null, photo_content_type: null }]);
  });

  it('rejects an invalid photo and applies none of the other changes', async () => {
    const { agent } = await signUp('alice_1');
    const res = await editProfile(agent, { displayName: 'New Name' }, GIF, {
      filename: 'a.gif',
      contentType: 'image/gif',
    });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ photo: TYPE_MESSAGE });

    expect((await agent.get('/api/users/alice_1')).body.profile.displayName).toBe('alice_1');
    expect(await storedFiles()).toEqual([]);
  });

  it('reports a bad display name and a bad photo together', async () => {
    const { agent } = await signUp('alice_1');
    const res = await editProfile(agent, { displayName: '   ' }, SVG, {
      filename: 'a.svg',
      contentType: 'image/svg+xml',
    });
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({
      displayName: 'Display name cannot be blank',
      photo: TYPE_MESSAGE,
    });
  });

  it('rejects a file over 5 MB', async () => {
    const { agent } = await signUp('alice_1');
    const tooBig = Buffer.alloc(5 * MB + 1);
    PNG.copy(tooBig);
    const res = await editProfile(agent, {}, tooBig);
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ photo: SIZE_MESSAGE });
    expect(await storedFiles()).toEqual([]);
  });

  it('rejects a new photo together with removePhoto', async () => {
    const { agent } = await signUp('alice_1');
    const res = await editProfile(agent, { removePhoto: 'true' }, PNG);
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({ photo: BOTH_MESSAGE });
    expect(await storedFiles()).toEqual([]);
  });

  it('rejects a request that changes nothing', async () => {
    const { agent } = await signUp('alice_1');
    const res = await agent.patch('/api/me/profile').set('Origin', ORIGIN).send({});
    expect(res.status).toBe(422);
    expect(res.body.error.fields).toEqual({
      displayName: 'Provide a display name, bio or photo to update',
    });
  });

  it('only ever changes the signed-in user\'s own photo', async () => {
    const alice = await signUp('alice_1');
    await signUp('bob_2');
    await editProfile(alice.agent, {}, PNG);

    const { rows } = await pool.query(
      'select u.username, p.photo_url from users u join profiles p using (user_id) order by u.user_id',
    );
    expect(rows[0].photo_url).not.toBeNull();
    expect(rows[1].photo_url).toBeNull();
  });
});