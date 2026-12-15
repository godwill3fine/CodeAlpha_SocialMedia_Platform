import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useToggleLike } from '../api/posts';
import type { Post } from '../api/types';
import { fullDate, timeAgo } from '../lib/time';
import { Avatar } from './Avatar';
import { CommentIcon, HeartIcon } from './icons';

/** The card colour is picked from the post id, so a post keeps its colour wherever it appears. */
function tone(postId: string): number {
  return (Number.parseInt(postId, 10) || 0) % 4;
}

interface PostCardProps {
  post: Post;
  /** On the post's own page: show the whole photo and link the comment button to the comments below. */
  detail?: boolean;
  /** Extra buttons after like and comments, such as Edit and Delete for the author. */
  extraActions?: ReactNode;
}

export function PostCard({ post, detail = false, extraActions }: PostCardProps) {
  const like = useToggleLike();
  const { author } = post;
  const likeLabel = post.likedByMe ? 'Liked' : 'Like';
  const noun = post.commentCount === 1 ? 'comment' : 'comments';
  const commentText = `${post.commentCount} ${post.commentCount === 1 ? 'Comment' : 'Comments'}`;
  const commentLabel = detail
    ? `${post.commentCount} ${noun}, jump to comments`
    : `${post.commentCount} ${noun}, open post`;

  return (
    <article className={`card post post--c${tone(post.id)}`} data-post-id={post.id}>
      <header className="post__head">
        <Link to={`/u/${author.username}`} className="post__who" aria-label={`${author.displayName}'s profile`}>
          <Avatar user={author} />
          <span className="post__names">
            <span className="post__name">{author.displayName}</span>
            <span className="post__handle">@{author.username}</span>
          </span>
        </Link>
        <span className="post__when">
          {post.edited && <span className="pill">edited</span>}
          <Link to={`/posts/${post.id}`} className="post__time">
            <time dateTime={post.createdAt} title={fullDate(post.createdAt)}>
              {timeAgo(post.createdAt)}
            </time>
          </Link>
        </span>
      </header>

      <p className="post__text">{post.text}</p>

      {post.photoUrl && (
        <img
          className={detail ? 'post__photo post__photo--full' : 'post__photo'}
          src={post.photoUrl}
          alt={`Photo posted by ${author.displayName}`}
          loading="lazy"
          decoding="async"
        />
      )}

      <footer className="post__actions">
        <button
          type="button"
          className="chip"
          aria-pressed={post.likedByMe}
          aria-label={`${likeLabel}, ${post.likeCount} ${post.likeCount === 1 ? 'like' : 'likes'}`}
          onClick={() => like.mutate({ post })}
          disabled={like.isPending}
        >
          <HeartIcon filled={post.likedByMe} />
          <span aria-hidden="true">
            {post.likeCount} {likeLabel}
          </span>
        </button>
        {detail ? (
          <a href="#comments" className="chip" aria-label={commentLabel}>
            <CommentIcon />
            <span aria-hidden="true">{commentText}</span>
          </a>
        ) : (
          <Link to={`/posts/${post.id}`} className="chip" aria-label={commentLabel}>
            <CommentIcon />
            <span aria-hidden="true">{commentText}</span>
          </Link>
        )}
        {extraActions}
      </footer>
    </article>
  );
}
