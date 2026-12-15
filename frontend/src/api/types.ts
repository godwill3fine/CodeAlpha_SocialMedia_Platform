/** The signed-in user, as returned by /api/me and the login and register endpoints. */
export interface User {
  id: string;
  username: string;
  email: string;
  displayName: string;
  bio: string | null;
  /** Path such as /api/photos/<key>, or null when there is no photo. */
  photoUrl: string | null;
  createdAt: string;
}

export interface PostAuthor {
  id: string;
  username: string;
  displayName: string;
  photoUrl: string | null;
}

/** A post as the feed, profile and post pages receive it. */
export interface Post {
  id: string;
  text: string;
  photoUrl: string | null;
  createdAt: string;
  updatedAt: string;
  /** True once the text or photo was changed after posting. */
  edited: boolean;
  author: PostAuthor;
  likeCount: number;
  commentCount: number;
  likedByMe: boolean;
}

/** One page of a list. Pass `nextCursor` back as ?cursor= to get the next page; null means the end. */
export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

export type PostPage = Page<Post>;

export interface LikeState {
  liked: boolean;
  likeCount: number;
}

export interface Comment {
  id: string;
  postId: string;
  text: string;
  createdAt: string;
  author: PostAuthor;
}

/** A user's public profile page: the person, their counts, and how you relate to them. */
export interface Profile {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  photoUrl: string | null;
  createdAt: string;
  postCount: number;
  followerCount: number;
  followingCount: number;
  /** True when this is the signed-in user's own profile. */
  isMe: boolean;
  followedByMe: boolean;
}

/** What follow and unfollow answer with: your new state and the other person's counts. */
export interface FollowState {
  following: boolean;
  followerCount: number;
  followingCount: number;
}

/** One message in a private chat. */
export interface Message {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  createdAt: string;
}

/** A private chat with one other person, as the inbox and the chat page receive it. */
export interface Conversation {
  id: string;
  other: PostAuthor;
  /** Null for a chat nobody has written in yet. */
  lastMessage: Message | null;
  /** Messages from the other person that you have not read. */
  unreadCount: number;
}
