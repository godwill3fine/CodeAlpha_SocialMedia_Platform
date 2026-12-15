import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { conversations, messages } from '../db/schema.js';
import { type PageCursor, encodeCursor } from '../http/pagination.js';

export interface MessageJson {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  createdAt: string;
}

export interface ConversationJson {
  id: string;
  /** The other person in the chat. */
  other: { id: string; username: string; displayName: string; photoUrl: string | null };
  /** The newest message, or null for a chat nobody has written in yet. */
  lastMessage: MessageJson | null;
  /** Messages from the other person that you have not read yet. */
  unreadCount: number;
}

export interface ConversationPage {
  items: ConversationJson[];
  nextCursor: string | null;
}

export interface MessagePage {
  items: MessageJson[];
  nextCursor: string | null;
}

const photoPath = (key: string | null) => (key ? `/api/photos/${key}` : null);

// ---------------------------------------------------------------------------
// Conversations
// ---------------------------------------------------------------------------

interface ConversationRow extends Record<string, unknown> {
  id: string;
  other_id: string;
  other_username: string;
  other_display_name: string;
  other_photo_url: string | null;
  last_message_at_exact: string | null;
  unread_count: number;
  message_id: string | null;
  sender_id: string | null;
  body: string | null;
  /** Already an ISO-8601 UTC string: the driver returns raw SQL timestamps as text, not Dates. */
  message_created_at: string | null;
}

/**
 * One query that gives the inbox and a single chat the same shape: the chat, the
 * other person, the newest message and how many messages you have not read.
 * `me` is your user id; `where` narrows the rows; the inbox adds ordering and paging.
 */
function selectConversations(me: number, where: ReturnType<typeof sql>, tail: ReturnType<typeof sql>) {
  return db.execute<ConversationRow>(sql`
    select
      c.conversation_id::text as id,
      o.user_id::text as other_id,
      o.username as other_username,
      p.display_name as other_display_name,
      p.photo_url as other_photo_url,
      c.last_message_at::text as last_message_at_exact,
      (
        select count(*)::int
        from messages m
        where m.conversation_id = c.conversation_id
          and m.sender_id <> ${me}::bigint
          and m.message_id > coalesce(
            case when c.user_low_id = ${me}::bigint
                 then c.low_last_read_message_id
                 else c.high_last_read_message_id end,
            0)
      ) as unread_count,
      lm.message_id::text as message_id,
      lm.sender_id::text as sender_id,
      lm.body as body,
      to_char(lm.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as message_created_at
    from conversations c
    join users o on o.user_id = case when c.user_low_id = ${me}::bigint
                                     then c.user_high_id else c.user_low_id end
    join profiles p on p.user_id = o.user_id
    left join lateral (
      select message_id, sender_id, body, created_at
      from messages
      where conversation_id = c.conversation_id
      order by created_at desc, message_id desc
      limit 1
    ) lm on true
    where (c.user_low_id = ${me}::bigint or c.user_high_id = ${me}::bigint)
      and ${where}
    ${tail}
  `);
}

function toConversationJson(row: ConversationRow): ConversationJson {
  return {
    id: row.id,
    other: {
      id: row.other_id,
      username: row.other_username,
      displayName: row.other_display_name,
      photoUrl: photoPath(row.other_photo_url),
    },
    lastMessage:
      row.message_id && row.sender_id && row.body !== null && row.message_created_at
        ? {
            id: row.message_id,
            conversationId: row.id,
            senderId: row.sender_id,
            text: row.body,
            createdAt: row.message_created_at,
          }
        : null,
    unreadCount: row.unread_count,
  };
}

/** One of your chats, or null when it does not exist or you are not in it. */
export async function getConversation(me: number, conversationId: number) {
  const result = await selectConversations(
    me,
    sql`c.conversation_id = ${conversationId}::bigint`,
    sql`limit 1`,
  );
  const row = result.rows[0];
  return row ? toConversationJson(row) : null;
}

/**
 * Your inbox: chats with at least one message, most recent activity first.
 * Paged like the feed, with the last-activity time and chat id as the cursor.
 */
export async function listConversations(
  me: number,
  limit: number,
  cursor?: PageCursor,
): Promise<ConversationPage> {
  const where = cursor
    ? sql`c.last_message_at is not null
        and (c.last_message_at, c.conversation_id) < (${cursor.createdAt}::timestamptz, ${cursor.id}::bigint)`
    : sql`c.last_message_at is not null`;

  const result = await selectConversations(
    me,
    where,
    sql`order by c.last_message_at desc, c.conversation_id desc limit ${limit + 1}`,
  );
  const page = result.rows.slice(0, limit);
  const last = page[page.length - 1];

  return {
    items: page.map(toConversationJson),
    nextCursor:
      result.rows.length > limit && last?.last_message_at_exact
        ? encodeCursor({ createdAt: last.last_message_at_exact, id: Number(last.id) })
        : null,
  };
}

/**
 * Find the chat between you and someone else, creating it if needed. Safe to
 * repeat, and safe when both people start it at the same moment: the unique
 * index on the pair leaves exactly one row.
 */
export async function openConversation(me: number, otherId: number): Promise<ConversationJson> {
  const low = Math.min(me, otherId);
  const high = Math.max(me, otherId);

  await db
    .insert(conversations)
    .values({ userLowId: low, userHighId: high })
    .onConflictDoNothing();

  const [row] = await db
    .select({ conversationId: conversations.conversationId })
    .from(conversations)
    .where(and(eq(conversations.userLowId, low), eq(conversations.userHighId, high)))
    .limit(1);
  if (!row) throw new Error('The conversation could not be read back');

  const conversation = await getConversation(me, row.conversationId);
  if (!conversation) throw new Error('The conversation could not be read back');
  return conversation;
}

/** How many unread messages you have across all chats, for the badge. */
export async function countUnread(me: number): Promise<number> {
  const result = await db.execute<{ unread: number } & Record<string, unknown>>(sql`
    select count(*)::int as unread
    from messages m
    join conversations c on c.conversation_id = m.conversation_id
    where m.sender_id <> ${me}::bigint
      and (c.user_low_id = ${me}::bigint or c.user_high_id = ${me}::bigint)
      and m.message_id > coalesce(
        case when c.user_low_id = ${me}::bigint
             then c.low_last_read_message_id
             else c.high_last_read_message_id end,
        0)
  `);
  return result.rows[0]?.unread ?? 0;
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

function toMessageJson(row: {
  messageId: number;
  conversationId: number;
  senderId: number;
  text: string;
  createdAt: Date;
}): MessageJson {
  return {
    id: String(row.messageId),
    conversationId: String(row.conversationId),
    senderId: String(row.senderId),
    text: row.text,
    createdAt: row.createdAt.toISOString(),
  };
}

const messageColumns = {
  messageId: messages.messageId,
  conversationId: messages.conversationId,
  senderId: messages.senderId,
  text: messages.body,
  createdAt: messages.createdAt,
  // Exact text of the timestamp, for the cursor (a Date would drop microseconds).
  createdAtExact: sql<string>`${messages.createdAt}::text`,
};

/**
 * One chat's messages, newest first, one page at a time. To show older messages,
 * pass the last cursor back. The caller has already checked you are in the chat.
 */
export async function listMessages(
  conversationId: number,
  limit: number,
  cursor?: PageCursor,
): Promise<MessagePage> {
  const inChat = eq(messages.conversationId, conversationId);
  const where = cursor
    ? sql`${inChat} and (${messages.createdAt}, ${messages.messageId}) < (${cursor.createdAt}::timestamptz, ${cursor.id})`
    : inChat;

  const rows = await db
    .select(messageColumns)
    .from(messages)
    .where(where)
    .orderBy(desc(messages.createdAt), desc(messages.messageId))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];

  return {
    items: page.map(toMessageJson),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ createdAt: last.createdAtExact, id: last.messageId })
        : null,
  };
}

/** Add a message to a chat you are in, and move the chat to the top of both inboxes. */
export async function sendMessage(
  senderId: number,
  conversationId: number,
  text: string,
): Promise<MessageJson> {
  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(messages)
      .values({ conversationId, senderId, body: text })
      .returning(messageColumns);
    if (!created) throw new Error('Inserting the message returned no row');

    await tx
      .update(conversations)
      .set({ lastMessageAt: created.createdAt })
      .where(eq(conversations.conversationId, conversationId));
    return toMessageJson(created);
  });
}

/** Mark everything in the chat as read for you. Never moves backwards. */
export async function markRead(me: number, conversationId: number): Promise<void> {
  await db.execute(sql`
    update conversations c
    set low_last_read_message_id = case when c.user_low_id = ${me}::bigint
          then greatest(c.low_last_read_message_id, latest.id) else c.low_last_read_message_id end,
        high_last_read_message_id = case when c.user_high_id = ${me}::bigint
          then greatest(c.high_last_read_message_id, latest.id) else c.high_last_read_message_id end
    from (
      select max(message_id) as id from messages where conversation_id = ${conversationId}::bigint
    ) latest
    where c.conversation_id = ${conversationId}::bigint
      and latest.id is not null
  `);
}
