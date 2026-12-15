import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { useUpdateProfile } from '../api/profiles';
import type { Profile } from '../api/types';
import { PHOTO_TYPES, photoProblem as checkPhotoFile } from '../lib/photo';
import { Avatar } from './Avatar';
import { Field } from './Field';

const MAX_NAME = 50;
const MAX_BIO = 300;

/** R2: edit your own profile: display name, bio and photo. */
export function ProfileEditor({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const update = useUpdateProfile(profile.username);
  const fileInput = useRef<HTMLInputElement>(null);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio ?? '');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [photoProblem, setPhotoProblem] = useState<string | undefined>();

  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const bioLength = Array.from(bio).length;
  const nameLength = Array.from(displayName).length;
  const bioTooLong = bioLength > MAX_BIO;
  const nameTooLong = nameLength > MAX_NAME;
  const nameEmpty = displayName.trim().length === 0;

  const nameChanged = displayName.trim() !== profile.displayName;
  const bioChanged = bio.trim() !== (profile.bio ?? '');
  const photoChanged = photo !== null || removePhoto;
  const canSave =
    (nameChanged || bioChanged || photoChanged) && !nameEmpty && !nameTooLong && !bioTooLong;

  const apiError = update.error instanceof ApiError ? update.error : null;
  const nameError = nameTooLong
    ? `Display name must be ${MAX_NAME} characters or fewer`
    : apiError?.fields.displayName;
  const bioError = bioTooLong
    ? `Bio must be ${MAX_BIO} characters or fewer`
    : apiError?.fields.bio;
  const photoError = photoProblem ?? apiError?.fields.photo;
  const generalError =
    apiError &&
    !apiError.fields.displayName &&
    !apiError.fields.bio &&
    !apiError.fields.photo
      ? apiError.message
      : undefined;

  // What the avatar will look like once saved.
  const shownPhoto = preview ?? (removePhoto ? null : profile.photoUrl);

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const problem = checkPhotoFile(file);
    setPhoto(problem ? null : file);
    setPhotoProblem(problem);
    if (!problem) setRemovePhoto(false);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSave) return;
    update.mutate(
      {
        ...(nameChanged && { displayName }),
        ...(bioChanged && { bio }),
        ...(photo && { photo }),
        ...(removePhoto && !photo && { removePhoto: true }),
      },
      { onSuccess: onDone },
    );
  }

  return (
    <form className="profile-editor" onSubmit={handleSubmit} noValidate>
      <h1 className="profile-editor__title">Edit your profile</h1>
      {generalError && (
        <p className="alert" role="alert">
          {generalError}
        </p>
      )}

      <div className="profile-editor__photo">
        <Avatar user={{ ...profile, photoUrl: shownPhoto }} size="lg" />
        <div className="profile-editor__photo-actions">
          <input
            ref={fileInput}
            type="file"
            accept={PHOTO_TYPES.join(',')}
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={handleFile}
          />
          <button type="button" className="chip" onClick={() => fileInput.current?.click()}>
            {shownPhoto ? 'Change photo' : 'Add photo'}
          </button>
          {shownPhoto && (
            <button
              type="button"
              className="chip chip--danger"
              onClick={() => {
                setPhoto(null);
                setRemovePhoto(true);
                setPhotoProblem(undefined);
              }}
            >
              Remove photo
            </button>
          )}
        </div>
      </div>
      {photoError && (
        <p className="field__error" role="alert">
          {photoError}
        </p>
      )}

      <Field
        label="Display name"
        value={displayName}
        onChange={(event) => setDisplayName(event.target.value)}
        error={nameError}
        autoComplete="off"
      />

      <div className="field">
        <label className="field__label" htmlFor="profile-bio">
          Bio
        </label>
        <textarea
          id="profile-bio"
          className="input"
          rows={3}
          value={bio}
          onChange={(event) => setBio(event.target.value)}
          aria-invalid={bioError ? true : undefined}
          aria-describedby={bioError ? 'profile-bio-error' : undefined}
        />
        {bioError && (
          <p className="field__error" id="profile-bio-error">
            {bioError}
          </p>
        )}
        <span className={`composer__count${bioTooLong ? ' composer__count--over' : ''}`}>
          {bioLength} / {MAX_BIO}
        </span>
      </div>

      <div className="post-editor__actions">
        <button type="button" className="btn" onClick={onDone} disabled={update.isPending}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn--primary"
          disabled={update.isPending || !canSave}
        >
          {update.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
