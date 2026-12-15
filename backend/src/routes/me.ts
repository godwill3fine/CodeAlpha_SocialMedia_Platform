import { Router } from 'express';
import { notFound, unauthorized, validationFailed } from '../errors.js';
import { checkTogether } from '../http/form.js';
import { currentUserId, requireAuth } from '../http/require-auth.js';
import { signOut } from '../http/sign-in.js';
import { acceptPhoto } from '../http/upload.js';
import { parseInput } from '../schemas/common.js';
import { profileUpdateSchema } from '../schemas/profiles.js';
import { getAccount } from '../services/accounts.js';
import {
  assertNotBoth,
  discardPhoto,
  inspectUpload,
  photoChange,
  withStoredPhoto,
} from '../services/photos.js';
import { getProfile, updateProfile } from '../services/users.js';

export const meRouter = Router();

// Everything under /me needs a signed-in user.
meRouter.use(requireAuth);

/** The signed-in user's account and profile. The front end calls this on page load. */
meRouter.get('/', async (req, res) => {
  const account = await getAccount(currentUserId(req));
  if (!account) {
    // The session points at a user that no longer exists: end it.
    await signOut(req, res);
    throw unauthorized();
  }
  res.json({ user: account });
});

/**
 * R2: change your own display name, bio and/or photo. Send JSON, or
 * multipart/form-data when uploading a `photo` file. Send only what changes; an
 * empty bio clears it and `removePhoto` drops the photo. There is no user id in
 * the path, so there is no way to edit someone else's profile.
 */
meRouter.patch('/profile', acceptPhoto, async (req, res) => {
  const me = currentUserId(req);
  const [input, upload] = await checkTogether(
    () => parseInput(profileUpdateSchema, req.body),
    () => inspectUpload(req.file),
  );
  assertNotBoth(upload, input.removePhoto);

  if (
    input.displayName === undefined &&
    input.bio === undefined &&
    !input.removePhoto &&
    !upload
  ) {
    throw validationFailed({ displayName: 'Provide a display name, bio or photo to update' });
  }

  const { replacedPhotoKey } = await withStoredPhoto(upload, async (photo) => {
    const result = await updateProfile(me, {
      displayName: input.displayName,
      bio: input.bio,
      photo: photoChange(photo, input.removePhoto),
    });
    if (!result) throw notFound('Profile');
    return result;
  });
  await discardPhoto(replacedPhotoKey);

  const profile = await getProfile(me, me);
  if (!profile) throw notFound('Profile');
  res.json({ profile });
});