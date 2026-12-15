import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Link, useParams } from 'react-router';
import { useCurrentUser } from '../api/auth';
import { ApiError } from '../api/client';
import { useConversation, useMarkRead, useMessages } from '../api/messages';
import { Avatar } from '../components/Avatar';
import { Loader } from '../components/Loader';
import { MessageComposer } from '../components/MessageComposer';
import { usePageVisible } from '../hooks/usePageVisible';
import { uniqueById } from '../lib/list';
import { fullDate, messageTime } from '../lib/time';

/** One private chat. Keyed by id so it resets cleanly when you open another. */
export function ConversationPage() {
  const { id = '' } = useParams();
  return <Chat key={id} conversationId={id} />;
}

function Chat({ conversationId }: { conversationId: string }) {
  const { data: me } = useCurrentUser();
  const conversation = useConversation(conversationId);
  const messages = useMessages(conversationId);
  const markRead = useMarkRead(conversationId);
  const visible = usePageVisible();

  // The API sends newest first; a chat reads oldest first, newest at the bottom.
  const items = useMemo(
    () => uniqueById(messages.data?.pages.flatMap((page) => page.items) ?? []).reverse(),
    [messages.data],
  );

  const newest = items[items.length - 1];
  const newestId = newest?.id;
  const newestIsMine = newest?.senderId === me?.id;
  let newestIncomingId: string | undefined;
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (items[i]?.senderId !== me?.id) {
      newestIncomingId = items[i]?.id;
      break;
    }
  }

  // Scroll to the newest message when the chat opens, when you send, and when a new one
  // arrives while you are already near the bottom. If you scrolled up to read, stay put.
  const nearBottom = useRef(true);
  const opened = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => {
      nearBottom.current =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => window.removeEventListener('scroll', update);
  }, []);

  useLayoutEffect(() => {
    if (!newestId) return;
    if (!opened.current || newestIsMine || nearBottom.current) {
      end.current?.scrollIntoView({ block: 'end' });
    }
    opened.current = true;
  }, [newestId, newestIsMine]);

  // Mark the chat read once there is something from them on screen and the tab is in view.
  const lastMarked = useRef<string | null>(null);
  const { mutate: sendRead } = markRead;
  useEffect(() => {
    if (!visible || !newestIncomingId || lastMarked.current === newestIncomingId) return;
    lastMarked.current = newestIncomingId;
    sendRead(undefined, {
      onError: () => {
        lastMarked.current = null;
      },
    });
  }, [visible, newestIncomingId, sendRead]);

  if (conversation.isPending) return <Loader label="Loading chat" />;

  if (conversation.isError) {
    const gone = conversation.error instanceof ApiError && conversation.error.status === 404;
    return (
      <div className="stack">
        <Link to="/messages" className="chip page__back">
          ← All messages
        </Link>
        <section className="card card--peach" role="alert">
          <h1>{gone ? "This conversation doesn't exist" : "Couldn't load the chat"}</h1>
          <p>
            {gone
              ? 'The link may be wrong, or the chat belongs to someone else.'
              : 'Check your connection and try again.'}
          </p>
          {!gone && (
            <button type="button" className="btn" onClick={() => void conversation.refetch()}>
              Try again
            </button>
          )}
        </section>
      </div>
    );
  }

  const other = conversation.data.other;

  return (
    <div className="chat">
      <header className="card chat__head">
        <Link to="/messages" className="chip">
          ← All messages
        </Link>
        <Link to={`/u/${other.username}`} className="chat__who">
          <Avatar user={other} size="md" />
          <span>
            <strong className="chat__name">{other.displayName}</strong>
            <span className="chat__handle">@{other.username}</span>
          </span>
        </Link>
      </header>

      {messages.isPending && <Loader label="Loading messages" />}

      {messages.isError && !messages.data && (
        <section className="card card--peach" role="alert">
          <p>Couldn&apos;t load the messages.</p>
          <button type="button" className="btn" onClick={() => void messages.refetch()}>
            Try again
          </button>
        </section>
      )}

      {messages.hasNextPage && (
        <button
          type="button"
          className="btn btn--small chat__older"
          onClick={() => void messages.fetchNextPage()}
          disabled={messages.isFetchingNextPage}
        >
          {messages.isFetchingNextPage ? 'Loading…' : 'Load older messages'}
        </button>
      )}
      {messages.isFetchNextPageError && (
        <p className="alert" role="alert">
          Couldn&apos;t load older messages. The ones below are still here.
        </p>
      )}

      {messages.isSuccess && items.length === 0 && (
        <p className="comments__empty">
          No messages yet. Say hello to {other.displayName}!
        </p>
      )}

      <div role="log" aria-label={`Messages with ${other.displayName}`}>
        <ol className="chat__messages">
          {items.map((message) => {
            const mine = message.senderId === me?.id;
            return (
              <li key={message.id} className={`msg ${mine ? 'msg--mine' : 'msg--theirs'}`}>
                <p className="msg__text">{message.text}</p>
                <time
                  className="msg__time"
                  dateTime={message.createdAt}
                  title={fullDate(message.createdAt)}
                >
                  {messageTime(message.createdAt)}
                </time>
              </li>
            );
          })}
        </ol>
      </div>

      <MessageComposer conversationId={conversationId} />
      <div ref={end} aria-hidden="true" />
    </div>
  );
}
