import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/pg-core';

// Property names are camelCase for TypeScript; the string passed to each column
// helper is the real snake_case column name in PostgreSQL.
//
// In an `sql` template, a regex backslash is doubled: '\\S' becomes '\S' in the SQL.

const IMAGE_TYPES = sql`('image/jpeg', 'image/png', 'image/webp')`;

export const users = pgTable(
  'users',
  {
    userId: bigint('user_id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    username: varchar('username', { length: 30 }).notNull(),
    email: varchar('email', { length: 254 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('users_username_lower_uq').on(sql`lower(${t.username})`),
    uniqueIndex('users_email_lower_uq').on(sql`lower(${t.email})`),
    check('users_username_format', sql`${t.username} ~ '^[A-Za-z0-9_]{3,30}$'`),
  ],
);

export const profiles = pgTable(
  'profiles',
  {
    userId: bigint('user_id', { mode: 'number' })
      .primaryKey()
      .references(() => users.userId, { onDelete: 'cascade' }),
    displayName: varchar('display_name', { length: 50 }).notNull(),
    bio: varchar('bio', { length: 300 }),
    photoUrl: text('photo_url'),
    photoContentType: varchar('photo_content_type', { length: 50 }),
  },
  (t) => [
    check('profiles_display_name_not_blank', sql`${t.displayName} ~ '\\S'`),
    check(
      'profiles_photo_fields_match',
      sql`(${t.photoUrl} is null and ${t.photoContentType} is null)
        or (${t.photoUrl} is not null
            and ${t.photoContentType} is not null
            and ${t.photoContentType} in ${IMAGE_TYPES})`,
    ),
  ],
);

export const posts = pgTable(
  'posts',
  {
    postId: bigint('post_id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    body: varchar('body', { length: 2000 }).notNull(),
    photoUrl: text('photo_url'),
    photoContentType: varchar('photo_content_type', { length: 50 }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('posts_body_not_blank', sql`${t.body} ~ '\\S'`),
    check(
      'posts_photo_fields_match',
      sql`(${t.photoUrl} is null and ${t.photoContentType} is null)
        or (${t.photoUrl} is not null
            and ${t.photoContentType} is not null
            and ${t.photoContentType} in ${IMAGE_TYPES})`,
    ),
    // Global feed, newest first (cursor: created_at + post_id).
    // .nullsFirst() matters: it is what "ORDER BY ... DESC" means in Postgres. Drizzle's
    // default for .desc() is NULLS LAST, which makes Postgres ignore the index for the feed query.
    index('posts_feed_idx').on(t.createdAt.desc().nullsFirst(), t.postId.desc().nullsFirst()),
    // A user's profile page: their posts, newest first.
    index('posts_user_created_idx').on(
      t.userId,
      t.createdAt.desc().nullsFirst(),
      t.postId.desc().nullsFirst(),
    ),
  ],
);

export const comments = pgTable(
  'comments',
  {
    commentId: bigint('comment_id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    postId: bigint('post_id', { mode: 'number' })
      .notNull()
      .references(() => posts.postId, { onDelete: 'cascade' }),
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    body: varchar('body', { length: 1000 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('comments_body_not_blank', sql`${t.body} ~ '\\S'`),
    // Post detail: comments oldest first, comment_id as tie-breaker.
    index('comments_post_idx').on(t.postId, t.createdAt, t.commentId),
  ],
);

export const likes = pgTable(
  'likes',
  {
    userId: bigint('user_id', { mode: 'number' })
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    postId: bigint('post_id', { mode: 'number' })
      .notNull()
      .references(() => posts.postId, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'likes_pk', columns: [t.userId, t.postId] }),
    // The primary key starts with user_id, so counting likes per post needs its own index.
    index('likes_post_idx').on(t.postId),
  ],
);

export const follows = pgTable(
  'follows',
  {
    followerId: bigint('follower_id', { mode: 'number' })
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    followedId: bigint('followed_id', { mode: 'number' })
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: 'follows_pk', columns: [t.followerId, t.followedId] }),
    check('follows_no_self', sql`${t.followerId} <> ${t.followedId}`),
    // The primary key starts with follower_id; "who follows X" needs this one.
    index('follows_followed_idx').on(t.followedId),
  ],
);

/**
 * A private chat between exactly two people. The pair is stored as (user_low_id,
 * user_high_id) with low < high, so a pair has one conversation however it is
 * looked up, and the unique index makes "start a chat" safe to repeat.
 * A conversation is empty until the first message; `last_message_at` stays null
 * until then, which keeps empty chats out of the inbox.
 */
export const conversations = pgTable(
  'conversations',
  {
    conversationId: bigint('conversation_id', { mode: 'number' })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    userLowId: bigint('user_low_id', { mode: 'number' })
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    userHighId: bigint('user_high_id', { mode: 'number' })
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    // The newest message each person has seen. Unread = messages from the other person after it.
    lowLastReadMessageId: bigint('low_last_read_message_id', { mode: 'number' }),
    highLastReadMessageId: bigint('high_last_read_message_id', { mode: 'number' }),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('conversations_ordered_pair', sql`${t.userLowId} < ${t.userHighId}`),
    uniqueIndex('conversations_pair_uq').on(t.userLowId, t.userHighId),
    // The unique index covers "chats of user_low"; this one covers "chats of user_high".
    index('conversations_high_idx').on(t.userHighId),
    // Inbox: newest activity first.
    index('conversations_inbox_idx').on(
      t.lastMessageAt.desc().nullsFirst(),
      t.conversationId.desc().nullsFirst(),
    ),
  ],
);

export const messages = pgTable(
  'messages',
  {
    messageId: bigint('message_id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    conversationId: bigint('conversation_id', { mode: 'number' })
      .notNull()
      .references(() => conversations.conversationId, { onDelete: 'cascade' }),
    senderId: bigint('sender_id', { mode: 'number' })
      .notNull()
      .references(() => users.userId, { onDelete: 'cascade' }),
    body: varchar('body', { length: 2000 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('messages_body_not_blank', sql`${t.body} ~ '\\S'`),
    // A chat, newest first, message_id as tie-breaker.
    index('messages_conversation_idx').on(
      t.conversationId,
      t.createdAt.desc().nullsFirst(),
      t.messageId.desc().nullsFirst(),
    ),
  ],
);

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Profile = typeof profiles.$inferSelect;
export type Post = typeof posts.$inferSelect;
export type Comment = typeof comments.$inferSelect;
