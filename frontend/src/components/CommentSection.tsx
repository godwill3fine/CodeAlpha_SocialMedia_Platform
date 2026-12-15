import { type FormEvent, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useCurrentUser } from '../api/auth';
import { ApiError } from '../api/client';
import { useAddComment, useComments, useDeleteComment } from '../api/comments';
import type { Comment } from '../api/types';
import { uniqueById } from '../lib/list';
import { fullDate, timeAgo } from '../lib/time';
import { Avatar } from './Avatar';
import { ConfirmDialog } from './ConfirmDialog';
import { Loader } from './Loader';

const MAX_COMMENT = 1000;

/** R5: the comments under a post, and the box for adding one. */
export function CommentSection({ postId }: { postId: string }) {
  const { data: me } = useCurrentUser();
  const comments = useComments(postId);
  const add = useAddComment(postId);
  const remove = useDeleteComment(postId);

  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [toDelete, setToDelete] = useState<Comment | null>(null);

  const items = useMemo(
    () => uniqueById(comments.data?.pages.flatMap((page) => page.items) ?? []),
    [comments.data],
  );

  const characters = Array.from(text).length;
  const tooLong = characters > MAX_COMMENT;
  const addError = add.error instanceof ApiError ? add.error : null;
  const textError = tooLong
    ? `Comment must be ${MAX_COMMENT} characters or fewer`
    : addError?.fields.text;
  const generalError = addError && !addError.fields.text ? addError.message : undefined;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (text.trim().length === 0 || tooLong) return;
    add.mutate(text, {
      onSuccess: () => {
        setText('');
        setNote(
          comments.hasNextPage
            ? 'Comment added. It will appear at the end, after the older comments.'
            : 'Your comment was added.',
        );
      },
    });
  }

  function confirmDelete() {
    if (!toDelete) return;
    remove.mutate(toDelete.id, { onSuccess: () => setToDelete(null) });
  }

  return (
    <section className="comments" aria-labelledby="comments-title" id="comments">
      <h2 id="comments-title">Comments</h2>

      <form className="card comments__form" onSubmit={handleSubmit} noValidate>
        <label className="field__label" htmlFor="comment-text">
          Add a comment
        </label>
        {generalError && (
          <p className="alert" role="alert">
            {generalError}
          </p>
        )}
        <textarea
          id="comment-text"
          className="input"
          rows={2}
          placeholder="Say something nice…"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setNote('');
          }}
          aria-invalid={textError ? true : undefined}
          aria-describedby={textError ? 'comment-text-error' : undefined}
        />
        {textError && (
          <p className="field__error" id="comment-text-error">
            {textError}
          </p>
        )}
        <div className="composer__bar">
          <span className={`composer__count${tooLong ? ' composer__count--over' : ''}`}>
            {characters} / {MAX_COMMENT}
          </span>
          <button
            type="submit"
            className="btn btn--primary composer__post"
            disabled={add.isPending || text.trim().length === 0 || tooLong}
          >
            {add.isPending ? 'Sending…' : 'Comment'}
          </button>
        </div>
        <p className="comments__note" role="status">
          {note}
        </p>
      </form>

      {comments.isPending && <Loader label="Loading comments" inline />}

      {comments.isError && !comments.data && (
        <p className="alert" role="alert">
          Couldn&apos;t load the comments.{' '}
          <button type="button" className="chip" onClick={() => void comments.refetch()}>
            Try again
          </button>
        </p>
      )}

      {comments.isSuccess && items.length === 0 && (
        <p className="comments__empty">No comments yet. Start the conversation!</p>
      )}

      {items.length > 0 && (
        <ol className="comments__list" aria-label="Comments">
          {items.map((comment) => (
            <li key={comment.id} className="card comment">
              <Link to={`/u/${comment.author.username}`} className="comment__who">
                <Avatar user={comment.author} size="sm" />
              </Link>
              <div className="comment__body">
                <p className="comment__meta">
                  <Link to={`/u/${comment.author.username}`} className="comment__name">
                    {comment.author.displayName}
                  </Link>{' '}
                  <span className="comment__handle">@{comment.author.username}</span>
                  <time dateTime={comment.createdAt} title={fullDate(comment.createdAt)}>
                    {timeAgo(comment.createdAt)}
                  </time>
                </p>
                <p className="comment__text">{comment.text}</p>
                {me?.id === comment.author.id && (
                  <button
                    type="button"
                    className="chip chip--danger"
                    onClick={() => setToDelete(comment)}
                  >
                    Delete
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      {comments.isFetchNextPageError && (
        <p className="alert" role="alert">
          Couldn&apos;t load more comments. The ones above are still here.
        </p>
      )}
      {comments.hasNextPage && (
        <button
          type="button"
          className="btn btn--blue comments__more"
          onClick={() => void comments.fetchNextPage()}
          disabled={comments.isFetchingNextPage}
        >
          {comments.isFetchingNextPage ? 'Loading…' : 'Show more comments'}
        </button>
      )}

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete this comment?"
        message="This can't be undone."
        confirmLabel="Delete comment"
        pending={remove.isPending}
        error={remove.error instanceof ApiError ? remove.error.message : undefined}
        onConfirm={confirmDelete}
        onCancel={() => {
          setToDelete(null);
          remove.reset();
        }}
      />
    </section>
  );
}
