import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useCurrentUser } from '../api/auth';
import { ApiError } from '../api/client';
import { useDeletePost, usePost } from '../api/posts';
import { CommentSection } from '../components/CommentSection';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { Loader } from '../components/Loader';
import { PostCard } from '../components/PostCard';
import { PostEditor } from '../components/PostEditor';

/** R3 and R5: one post in full, with its comments. The author can edit or delete it. */
export function PostPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: me } = useCurrentUser();
  const post = usePost(id);
  const remove = useDeletePost(id);
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const back = (
    <Link to="/" className="chip page__back">
      ← Back to the feed
    </Link>
  );

  if (post.isPending) return <Loader label="Loading post" />;

  if (post.isError) {
    const gone = post.error instanceof ApiError && post.error.status === 404;
    return (
      <div className="stack">
        {back}
        <section className="card card--peach" role="alert">
          <h1>{gone ? 'This post is gone' : "Couldn't load the post"}</h1>
          <p>
            {gone
              ? 'It may have been deleted, or the link is wrong.'
              : 'Check your connection and try again.'}
          </p>
          {!gone && (
            <button type="button" className="btn" onClick={() => void post.refetch()}>
              Try again
            </button>
          )}
        </section>
      </div>
    );
  }

  const isAuthor = me?.id === post.data.author.id;

  return (
    <div className="stack">
      {back}

      {editing ? (
        <PostEditor post={post.data} onDone={() => setEditing(false)} />
      ) : (
        <PostCard
          post={post.data}
          detail
          extraActions={
            isAuthor && (
              <>
                <button type="button" className="chip" onClick={() => setEditing(true)}>
                  Edit
                </button>
                <button
                  type="button"
                  className="chip chip--danger"
                  onClick={() => setConfirmingDelete(true)}
                >
                  Delete
                </button>
              </>
            )
          }
        />
      )}

      <CommentSection postId={post.data.id} />

      <ConfirmDialog
        open={confirmingDelete}
        title="Delete this post?"
        message="Its photo, comments and likes will be deleted too. This can't be undone."
        confirmLabel="Delete post"
        pending={remove.isPending}
        error={remove.error instanceof ApiError ? remove.error.message : undefined}
        onConfirm={() => remove.mutate(undefined, { onSuccess: () => navigate('/', { replace: true }) })}
        onCancel={() => {
          setConfirmingDelete(false);
          remove.reset();
        }}
      />
    </div>
  );
}
