# Social Media Platform User Journeys

These journeys describe the expected user experience for the MVP.

## 1. Register and complete a profile

![registration](/docs/figures/user-journeys/Register%20and%20complete%20a%20profile.svg)

### Failure cases

- Missing or invalid required details.
- A duplicate username or email address.
- An unsupported or oversized photo.

## 2. Login and view feed

![login and feed](/docs/figures/user-journeys/Login%20and%20view%20the%20feed.svg)

### Failure cases

- Incorrect credentials show a general error and doesn't reveal whether the email address is registered.
- A signed out user who opens the feed is sent to login.
- If there are no posts, the feed shows an empty message and option to create post.

## 3. Create a post

![create post](/docs/figures/user-journeys/Create%20a%20post.svg)

### Failure cases

- Blank or an overlong text, or an unsupported or oversized photo is rejected with a clear error.
- The post is not saved until the content is valid.

## 4. Open a post and add a comment

![comment](/docs/figures/user-journeys/Open%20post%20and%20add%20a%20comment.svg)

### Failure cases

- Blank or overlong comments are rejected with a clear error.
- If the post no longer exists, the user sees a clear message instead of a comment form.

## 5. Like or Unlike a post

![like/unlike](/docs/figures/user-journeys/Like%20or%20Unlike%20a%20post.svg)

### Failure cases

- Signed out user is asked to log in.
- Repeating an already-completed like or unlike action does not create duplicates or miscount likes.

## 6. Follow or Unfollow a user

![follow/unfollow](/docs/figures/user-journeys/Follow%20or%20unfollow%20a%20user.svg)

### Failure cases

- User cannot follow themselves.
- Repeating a follow or an unfollow action doesn't create duplicate relationships or change the count more than once.

## 7. Edit Profile or Post

![edit](/docs/figures/user-journeys/Edit%20profile%20or%20post.svg)

### Failure cases

- Invalid text or an unsupported or oversized photo is rejected with a clear error.
- Attempts to edit another user's post is rejected. Only the author can edit or delete a post.

## 8. Logout

![logout](/docs/figures/user-journeys/Logout.svg)

### Failure cases

- If the session has already expired, the user is sent to log in again before continuing.
