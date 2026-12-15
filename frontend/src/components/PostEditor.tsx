import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';
import { useUpdatePost } from '../api/posts';
import type { Post } from '../api/types';
import { PHOTO_TYPES, photoProblem as checkPhotoFile } from '../lib/photo';
import { PhotoIcon } from './icons';

const MAX_TEXT = 2000;

/** R3: edit your own post. Change the text, and keep, replace or remove the photo. */
export function PostEditor({ post, onDone }: { post: Post; onDone: () => void }) {
  const update = useUpdatePost(post.id);
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(post.text);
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

  const characters = Array.from(text).length;
  const tooLong = characters > MAX_TEXT;
  const apiError = update.error instanceof ApiError ? update.error : null;
  const textError = tooLong
    ? `Post must be ${MAX_TEXT} characters or fewer`
    : apiError?.fields.text;
  const photoError = photoProblem ?? apiError?.fields.photo;
  const generalError =
    apiError && !apiError.fields.text && !apiError.fields.photo ? apiError.message : undefined;

  // What the post will show once saved: a new photo, the current one, or none.
  const shownPhoto = preview ?? (removePhoto ? null : post.photoUrl);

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
    if (text.trim().length === 0 || tooLong) return;
    update.mutate({ text, photo, removePhoto }, { onSuccess: onDone });
  }

  return (
    <form className="card post-editor" onSubmit={handleSubmit} noValidate>
      <label className="field__label" htmlFor="edit-text">
        Edit your post
      </label>
      {generalError && (
        <p className="alert" role="alert">
          {generalError}
        </p>
      )}
      <textarea
        id="edit-text"
        className="input composer__text"
        rows={4}
        value={text}
        onChange={(event) => setText(event.target.value)}
        aria-invalid={textError ? true : undefined}
        aria-describedby={textError ? 'edit-text-error' : undefined}
      />
      {textError && (
        <p className="field__error" id="edit-text-error">
          {textError}
        </p>
      )}

      {shownPhoto && <img className="post-editor__photo" src={shownPhoto} alt="Photo on this post" />}
      {photoError && (
        <p className="field__error" role="alert">
          {photoError}
        </p>
      )}

      <div className="composer__bar">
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
          <PhotoIcon />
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
        <span className={`composer__count${tooLong ? ' composer__count--over' : ''}`}>
          {characters} / {MAX_TEXT}
        </span>
      </div>

      <div className="post-editor__actions">
        <button type="button" className="btn" onClick={onDone} disabled={update.isPending}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn--primary"
          disabled={update.isPending || text.trim().length === 0 || tooLong}
        >
          {update.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
