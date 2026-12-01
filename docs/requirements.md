# Social Media Platform MVP Requirements

## Purpose

Define the first small, usable version of a social website where people can create a profile, share text posts with an optional photo, and interact with other users. These requirements set the behavior to implement and test before coding begins.

## MVP boundaries

The MVP is a simple website for signed-in users. It uses PostgreSQL for persistent application data. It supports text posts with an optional single photo and a single newest-first feed. Short videos are deferred.

### Required functionality

#### R1. Registration and login

- A visitor can create an account using a username, email address, and password.
- Username and email address must each be unique, ignoring letter case. The website explains which field needs attention if either is already in use.
- Required fields cannot be blank. Invalid email addresses and passwords shorter than 8 characters are rejected with a clear field-level message.
- Passwords are stored as secure password hashes; the original password is never stored.
- A registered user can log in with their email address and password. Incorrect credentials show a general error and do not reveal whether the email address is registered.
- A successful login opens the main feed and keeps the user signed in across page navigation.
- A user can log out. After logout, signed-in pages require login again.

#### R2. Profiles

- Each account has exactly one profile.
- A user can add or change their display name and a short bio. Display name is required to finish the profile; bio is optional and limited to 300 characters.
- A user can optionally upload or change a profile photo. Profile setup recommends adding a photo but allows the user to skip it.
- A user can view their own profile and another user's profile. Profiles show the username, display name, bio, optional profile photo, and that user's posts, newest first.
- Profile details and posts are visible to signed-in users. Image uploads accept JPEG, PNG, or WebP files up to 5 MB each.

#### R3. Posts

- A signed-in user can create a post with 1–2,000 non-whitespace characters and may attach one photo.
- A new post and its optional photo reference are saved and appear at the top of the feed and on its author's profile.
- A signed-in user can open and read any post shown in the website.
- Only the post's author can edit or delete it. Other users do not see the edit or delete controls, and any request to edit or delete another user's post is rejected.
- Editing a post applies the same text and photo limits as creating one. A successful edit updates the displayed content. A deleted post is removed from the feed and profile.
- A post can have no more than one photo. Uploads accept JPEG, PNG, or WebP files up to 5 MB. Unsupported or oversized files are rejected with a clear message.

#### R4. Feed

- The main feed shows posts from all users, including the signed-in user's own posts, in reverse creation-time order (newest first).
- Each feed item shows the author's username or display name, optional profile photo, post text, optional post photo, creation time, comment count, and like count.
- Selecting the author opens that user's profile. Selecting the post opens its detail view.
- If there are no posts, the feed shows a simple empty message and a link or button to create a post.
- The feed does not personalize or rank posts based on follows in the MVP.

#### R5. Comments

- A signed-in user can add a comment to a post using 1–1,000 non-whitespace characters.
- A comment is stored with links to both its author and its post, and appears in the post detail view with its author and creation time.
- A user can delete their own comment. Other users cannot delete a comment.
- Deleting a post removes its comments and likes. Deleting a user account is outside this MVP.
- Blank or over-limit comments are rejected with a clear message and are not saved.

#### R6. Likes

- A signed-in user can like a post and then unlike it.
- The interface shows whether the current user has liked each post and the current like count.
- A user can have at most one like on a given post. Repeating the like action does not create a duplicate or increase the count twice.
- Removing a like decreases the count once.

#### R7. Follows

- A signed-in user can follow or unfollow another user from that user's profile.
- The interface shows whether the current user is following the profile and the profile's follower and following counts.
- A user cannot follow themselves. Repeating a follow action does not create a duplicate relationship.
- Following affects the relationship counts and profile button state only; it does not change the MVP's global feed.

#### R8. Persistence and access

- Accounts, profiles, posts, comments, likes, and follows are stored in PostgreSQL and remain available after the user signs out or the application restarts.
- Each created post, comment, like, and follow is associated with the correct user; comments are also associated with the correct post.
- All social actions require a signed-in user. Unauthenticated requests to create, edit, delete, comment, like, or follow are rejected and direct the visitor to log in.
- Ownership and relationship checks are enforced by the application, not only by hiding interface controls.

## Required data concepts

The MVP data model consists of six core tables: `users`, `profiles`, `posts`, `comments`, `likes`, and `follows`. Uploaded profile and post photos are stored outside PostgreSQL; the `profiles` and `posts` rows store a reference to each photo and its content type. The ERD must show primary and foreign keys, one-to-one profile ownership, post/comment ownership, and unique user/post and follower/followed pairs. A follow from a user to themselves must be disallowed.

## Optional enhancements (deferred)

These are not part of the MVP and must not block its delivery:

- Notifications or real-time updates.
- Direct messages or group chats.
- Short video or other media uploads beyond one photo per post and an optional profile photo.
- Hashtags, mentions, search, or trending topics.
- A personalized, ranked, or infinite-scroll feed.
- Private accounts, blocks, advanced reporting, or moderation dashboards.
- Password reset, email verification, and social sign-in.
- Post or comment editing beyond the post-edit behavior explicitly required above.
