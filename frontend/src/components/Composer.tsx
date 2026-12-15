import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { useCreatePost } from '../api/posts';
import { ApiError } from '../api/client';
import { PHOTO_TYPES, photoProblem as checkPhotoFile } from '../lib/photo';
import { CloseIcon, PhotoIcon } from './icons';

const MAX_TEXT = 2000;

/** The "write a post" box at the top of the feed (R3). */
export function Composer() {
  const createPost = useCreatePost();
  const fileInput = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [photoProblem, setPhotoProblem] = useState<string | undefined>();
  const [justPosted, setJustPosted] = useState(false);

  // A temporary address for showing the chosen file before it is uploaded.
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
  const isBlank = text.trim().length === 0;

  const apiError = createPost.error instanceof ApiError ? createPost.error : null;
  const textError = tooLong
    ? `Post must be ${MAX_TEXT} characters or fewer`
    : apiError?.fields.text;
  const photoError = photoProblem ?? apiError?.fields.photo;
  const generalError =
    apiError && !apiError.fields.text && !apiError.fields.photo ? apiError.message : undefined;

  function handleFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so choosing the same file again still counts as a change
    if (!file) return;

    setJustPosted(false);
    const problem = checkPhotoFile(file);
    setPhoto(problem ? null : file);
    setPhotoProblem(problem);
  }

  function removePhoto() {
    setPhoto(null);
    setPhotoProblem(undefined);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isBlank || tooLong) return;
    createPost.mutate(
      { text, photo },
      {
        onSuccess: () => {
          setText('');
          setPhoto(null);
          setPhotoProblem(undefined);
          setJustPosted(true);
        },
      },
    );
  }

  return (
    <form className="card composer" onSubmit={handleSubmit} noValidate>
      <label className="field__label" htmlFor="composer-text">
        What&apos;s on your mind?
      </label>

      {generalError && (
        <p className="alert" role="alert">
          {generalError}
        </p>
      )}

      <textarea
        id="composer-text"
        className="input composer__text"
        rows={3}
        placeholder="Share a thought…"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setJustPosted(false);
        }}
        aria-invalid={textError ? true : undefined}
        aria-describedby={textError ? 'composer-text-error' : undefined}
      />
      {textError && (
        <p className="field__error" id="composer-text-error">
          {textError}
        </p>
      )}

      {preview && (
        <div className="composer__preview">
          <img src={preview} alt="Preview of the photo you chose" />
          <button
            type="button"
            className="composer__remove"
            onClick={removePhoto}
            aria-label="Remove photo"
          >
            <CloseIcon />
          </button>
        </div>
      )}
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
          {photo ? 'Change photo' : 'Add photo'}
        </button>

        <span className={`composer__count${tooLong ? ' composer__count--over' : ''}`}>
          {characters} / {MAX_TEXT}
        </span>

        <button
          type="submit"
          className="btn btn--primary composer__post"
          disabled={createPost.isPending || isBlank || tooLong}
        >
          {createPost.isPending ? 'Posting…' : 'Post'}
        </button>
      </div>

      <p className="visually-hidden" role="status">
        {justPosted ? 'Your post was published.' : ''}
      </p>
    </form>
  );
}
