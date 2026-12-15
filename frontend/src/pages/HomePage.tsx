import { useMemo, useRef } from 'react';
import { useFeed } from '../api/posts';
import { Composer } from '../components/Composer';
import { Loader } from '../components/Loader';
import { PostCard } from '../components/PostCard';
import { useInfiniteScroll } from '../hooks/useInfiniteScroll';
import { uniqueById } from '../lib/list';

/** R4: the global feed, newest first. More posts load by themselves as you scroll. */
export function HomePage() {
  const feed = useFeed();
  const sentinel = useRef<HTMLDivElement>(null);

  const posts = useMemo(
    () => uniqueById(feed.data?.pages.flatMap((page) => page.items) ?? []),
    [feed.data],
  );

  // Stop asking while a page is loading or after one failed; the retry button takes over.
  const canLoadMore = feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError;
  useInfiniteScroll(sentinel, canLoadMore, () => void feed.fetchNextPage());

  function focusComposer() {
    document.getElementById('composer-text')?.focus();
  }

  return (
    <div className="stack">
      <Composer />

      {feed.isPending && <Loader label="Loading posts" />}

      {feed.isError && !feed.data && (
        <section className="card card--peach" role="alert">
          <h2>Couldn&apos;t load the feed</h2>
          <p>Check your connection and try again.</p>
          <button type="button" className="btn" onClick={() => void feed.refetch()}>
            Try again
          </button>
        </section>
      )}

      {feed.isSuccess && posts.length === 0 && (
        <section className="card card--blue">
          <h2>It&apos;s quiet in here</h2>
          <p>No posts yet. Be the first to say something!</p>
          <button type="button" className="btn btn--primary" onClick={focusComposer}>
            Write a post
          </button>
        </section>
      )}

      {posts.length > 0 && (
        <ol className="feed" aria-label="Posts" aria-busy={feed.isFetchingNextPage}>
          {posts.map((post) => (
            <li key={post.id}>
              <PostCard post={post} />
            </li>
          ))}
        </ol>
      )}

      {/* The next page loads when this marker comes near the screen. */}
      <div ref={sentinel} aria-hidden="true" />

      {feed.isFetchingNextPage && <Loader label="Loading more posts" inline />}

      {feed.isFetchNextPageError && (
        <section className="card card--peach" role="alert">
          <p>We couldn&apos;t load more posts. The ones above are still here.</p>
          <button type="button" className="btn" onClick={() => void feed.fetchNextPage()}>
            Try again
          </button>
        </section>
      )}

      {feed.isSuccess && !feed.hasNextPage && posts.length > 0 && (
        <p className="feed__end">You&apos;re all caught up. That&apos;s every post!</p>
      )}
    </div>
  );
}
