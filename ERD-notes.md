# Social Media Platform ERD Notes

This note explains the tables and relationships in [ERD.drawio](ERD.drawio). It is a companion to the diagram, not a database setup script.

## What each table stores

### `users`

Stores account and login information: a unique username, a unique email address, a password hash, and the account creation time. The password itself is never stored.

### `profiles`

Stores the information shown on a user's profile: display name, optional bio, and optional profile photo reference. Its `user_id` is both the primary key and a foreign key to `users`, so each user can have at most one profile and each profile belongs to one user.

### `posts`

Stores the text and creation or edit time for each post, plus the ID of its author. A post may also have one photo reference. Its author ID links the post to a row in `users`.

### `comments`

Stores the comment text and creation time. Each comment has two links: one to the user who wrote it and one to the post it belongs to.

### `likes`

Connects a user to a post they like. The user ID and post ID together form the primary key. This prevents the same user from liking the same post more than once. Unliking removes that relationship row.

### `follows`

Connects a follower to the user they follow. Both IDs refer to rows in `users`. Together they form the primary key, preventing duplicate follows. A check constraint prevents a user from following themselves.

## How the relationships fit together

- One user has one profile.
- One user can write many posts; each post has one author.
- One user can write many comments; each comment has one author and belongs to one post.
- Users and posts have a many-to-many relationship through `likes`: a user can like many posts, and a post can receive likes from many users.
- Users have a many-to-many relationship with other users through `follows`: one user can follow many users and have many followers. The `follower_id` and `followed_id` fields identify the two roles in that relationship.

## Photos, counts, and deleting posts

The user's uploaded photo is saved outside PostgreSQL. The optional `photo_url` fields in `profiles` and `posts` store references to those saved files, and `photo_content_type` records the image type. The application enforces the JPEG, PNG, or WebP formats and the 5 MB limit.

Like and follow counts can be calculated from the matching rows in `likes` and `follows`; the database does not need separate count fields. When a post is deleted, its comments and likes are deleted with it so they cannot refer to a missing post.

## Example: a post and its interactions

1. When a user registers, the account is represented in `users` and their profile in `profiles`.
2. When they publish a post, `posts` stores the author's user ID, text, and optional photo reference.
3. When someone comments, `comments` stores both the commenter's user ID and the post ID.
4. When someone likes the post, `likes` stores the pair of user and post IDs. A follow is stored similarly in `follows`, using separate IDs for the follower and followed user.

![erd](/docs/figures/database-figures/ERD.png)
