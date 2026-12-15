import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { useOpenConversation } from '../api/messages';
import { useProfile, useToggleFollow, useUserPosts } from '../api/profiles';
import type { Profile } from '../api/types';
import { Avatar } from '../components/Avatar';
import { Loader } from '../components/Loader';
import { PostCard } from '../components/PostCard';
import { ProfileEditor } from '../components/ProfileEditor';
import { useInfiniteScroll } from '../hooks/useInfiniteScroll';
import { uniqueById } from '../lib/list';

/** R2 and R7: a person's profile and their posts. Keyed by username so it resets when you move between people. */
export function ProfilePage() {
  const { username = '' } = useParams();
  return <ProfileView key={username} username={username} />;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function ProfileView({ username }: { username: string }) {
  const profile = useProfile(username);
  const [editing, setEditing] = useState(false);

  if (profile.isPending) return <Loader label="Loading profile" />;

  if (profile.isError) {
    const gone = profile.error instanceof ApiError && profile.error.status === 404;
    return (
      <div className="stack">
        <Link to="/" className="chip page__back">
          ← Back to the feed
        </Link>
        <section className="card card--peach" role="alert">
          <h1>{gone ? 'No one here by that name' : "Couldn't load the profile"}</h1>
          <p>
            {gone
              ? `There is no user called @${username}.`
              : 'Check your connection and try again.'}
          </p>
          {!gone && (
            <button type="button" className="btn" onClick={() => void profile.refetch()}>
              Try again
            </button>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="stack">
      <section className="card card--blue profile">
        {editing ? (
          <ProfileEditor profile={profile.data} onDone={() => setEditing(false)} />
        ) : (
          <ProfileHeader profile={profile.data} onEdit={() => setEditing(true)} />
        )}
      </section>
      <UserPosts profile={profile.data} />
    </div>
  );
}

function ProfileHeader({ profile, onEdit }: { profile: Profile; onEdit: () => void }) {
  const follow = useToggleFollow(profile);
  const openChat = useOpenConversation();
  const navigate = useNavigate();
  const joined = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(
    new Date(profile.createdAt),
  );

  return (
    <>
      <div className="profile__top">
        <Avatar user={profile} size="lg" />
        <div className="profile__names">
          <h1 className="profile__name">{profile.displayName}</h1>
          <p className="profile__handle">@{profile.username}</p>
        </div>
        <div className="profile__action">
          {profile.isMe ? (
            <button type="button" className="btn" onClick={onEdit}>
              Edit profile
            </button>
          ) : (
            <>
            <button
              type="button"
              className="btn btn--blue"
              onClick={() =>
                openChat.mutate(profile.username, {
                  onSuccess: ({ conversation }) => navigate(`/messages/${conversation.id}`),
                })
              }
              disabled={openChat.isPending}
            >
              {openChat.isPending ? 'Opening…' : 'Message'}
            </button>
            <button
              type="button"
              className={profile.followedByMe ? 'btn' : 'btn btn--primary'}
              onClick={() => follow.mutate()}
              disabled={follow.isPending}
              aria-pressed={profile.followedByMe}
            >
              {follow.isPending ? 'Working…' : profile.followedByMe ? 'Following' : 'Follow'}
            </button>
            </>
          )}
        </div>
      </div>

      {(follow.isError || openChat.isError) && (
        <p className="alert" role="alert">
          {(follow.error ?? openChat.error) instanceof ApiError
            ? (follow.error ?? openChat.error)?.message
            : 'Something went wrong. Please try again.'}
        </p>
      )}

      {profile.bio && <p className="profile__bio">{profile.bio}</p>}

      <ul className="profile__stats" aria-label="Profile numbers">
        <li>
          <strong>{profile.postCount}</strong> {profile.postCount === 1 ? 'post' : 'posts'}
        </li>
        <li>
          <strong>{profile.followerCount}</strong>{' '}
          {profile.followerCount === 1 ? 'follower' : 'followers'}
        </li>
        <li>
          <strong>{profile.followingCount}</strong> following
        </li>
      </ul>
      <p className="profile__joined">Joined {joined}</p>
    </>
  );
}

function UserPosts({ profile }: { profile: Profile }) {
  const feed = useUserPosts(profile.username);
  const sentinel = useRef<HTMLDivElement>(null);

  const posts = useMemo(
    () => uniqueById(feed.data?.pages.flatMap((page) => page.items) ?? []),
    [feed.data],
  );

  const canLoadMore = feed.hasNextPage && !feed.isFetchingNextPage && !feed.isFetchNextPageError;
  useInfiniteScroll(sentinel, canLoadMore, () => void feed.fetchNextPage());

  return (
    <>
      <h2 className="profile__posts-title">
        {profile.isMe ? 'Your posts' : `Posts by ${profile.displayName}`}
      </h2>

      {feed.isPending && <Loader label="Loading posts" />}

      {feed.isError && !feed.data && (
        <section className="card card--peach" role="alert">
          <p>Couldn&apos;t load the posts.</p>
          <button type="button" className="btn" onClick={() => void feed.refetch()}>
            Try again
          </button>
        </section>
      )}

      {feed.isSuccess && posts.length === 0 && (
        <p className="comments__empty">
          {profile.isMe ? "You haven't posted anything yet." : 'No posts yet.'}
        </p>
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
        <p className="feed__end">That&apos;s everything {profile.isMe ? 'you have' : 'they have'} posted.</p>
      )}
    </>
  );
}
