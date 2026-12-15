import { useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { useCurrentUser } from '../api/auth';
import { useInbox } from '../api/messages';
import { Avatar } from '../components/Avatar';
import { Loader } from '../components/Loader';
import { useInfiniteScroll } from '../hooks/useInfiniteScroll';
import { uniqueById } from '../lib/list';
import { timeAgo } from '../lib/time';

/** Your private chats, most recent first. */
export function InboxPage() {
  const { data: me } = useCurrentUser();
  const inbox = useInbox();
  const sentinel = useRef<HTMLDivElement>(null);

  const chats = useMemo(
    () => uniqueById(inbox.data?.pages.flatMap((page) => page.items) ?? []),
    [inbox.data],
  );

  const canLoadMore = inbox.hasNextPage && !inbox.isFetchingNextPage && !inbox.isFetchNextPageError;
  useInfiniteScroll(sentinel, canLoadMore, () => void inbox.fetchNextPage());

  return (
    <div className="stack">
      <h1>Messages</h1>

      {inbox.isPending && <Loader label="Loading messages" />}

      {inbox.isError && !inbox.data && (
        <section className="card card--peach" role="alert">
          <h2>Couldn&apos;t load your messages</h2>
          <p>Check your connection and try again.</p>
          <button type="button" className="btn" onClick={() => void inbox.refetch()}>
            Try again
          </button>
        </section>
      )}

      {inbox.isSuccess && chats.length === 0 && (
        <section className="card card--blue">
          <h2>No messages yet</h2>
          <p>Open someone&apos;s profile and press Message to say hello.</p>
          <Link to="/" className="btn btn--primary">
            Back to the feed
          </Link>
        </section>
      )}

      {chats.length > 0 && (
        <ul className="inbox" aria-label="Conversations">
          {chats.map((chat) => {
            const last = chat.lastMessage;
            const preview = last ? `${last.senderId === me?.id ? 'You: ' : ''}${last.text}` : '';
            return (
              <li key={chat.id}>
                <Link
                  to={`/messages/${chat.id}`}
                  className={`card inbox__item${chat.unreadCount > 0 ? ' inbox__item--unread' : ''}`}
                >
                  <Avatar user={chat.other} size="md" />
                  <span className="inbox__main">
                    <span className="inbox__top">
                      <span className="inbox__name">{chat.other.displayName}</span>
                      {last && (
                        <time className="inbox__time" dateTime={last.createdAt}>
                          {timeAgo(last.createdAt)}
                        </time>
                      )}
                    </span>
                    <span className="inbox__preview">{preview}</span>
                  </span>
                  {chat.unreadCount > 0 && (
                    <span className="badge">
                      {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                      <span className="visually-hidden"> unread</span>
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <div ref={sentinel} aria-hidden="true" />
      {inbox.isFetchingNextPage && <Loader label="Loading more chats" inline />}
      {inbox.isFetchNextPageError && (
        <section className="card card--peach" role="alert">
          <p>We couldn&apos;t load more chats. The ones above are still here.</p>
          <button type="button" className="btn" onClick={() => void inbox.fetchNextPage()}>
            Try again
          </button>
        </section>
      )}
    </div>
  );
}
