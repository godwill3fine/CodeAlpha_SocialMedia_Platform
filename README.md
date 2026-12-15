# Linc

A small social media platform built for the CodeAlpha internship: create an account, share posts with an optional photo, comment, like, follow people, send private messages, and scroll a newest-first global feed.

- **Backend:** Express 5, TypeScript, PostgreSQL, Drizzle ORM (`backend/`)
- **Frontend:** React 19, Vite, TypeScript, TanStack Query (`frontend/`)

## Features

- Sign up, log in and log out (passwords hashed with argon2id, cookie sessions stored in Postgres)
- Profiles with display name, bio and photo; edit your own
- Posts with text and an optional photo (JPEG, PNG or WebP, up to 5 MB); edit and delete your own
- Comments and likes
- Follow and unfollow people
- A global feed and profile post lists that load more as you scroll (infinite scroll, cursor pagination)
- Private 1:1 messages: an inbox, a chat page, unread badges, and new messages that appear within a few seconds (polling, no refresh needed). Anyone can message anyone; text only
- Pages are for signed-in users only

## Requirements

- Node.js 22 or newer
- PostgreSQL 17 (installed locally, or run `docker compose up -d` in `backend/` to start one)

## Setup

### 1. Database

Create two databases: one for the app and one for tests (for example `social_dev` and `social_test`).
If you use Docker, `docker compose up -d` in `backend/` creates both.

### 2. Backend

```powershell
cd backend
npm install
copy .env.example .env      # then edit .env
npm run db:migrate
npm run db:seed             # optional: demo people and posts
npm run dev                 # http://localhost:3000
```

`backend/.env` settings:

| Variable | Meaning |
| --- | --- |
| `PORT` | API port (default 3000) |
| `DATABASE_URL` | Connection string for the app database |
| `TEST_DATABASE_URL` | Connection string for the test database |
| `SESSION_SECRET` | At least 32 characters. Generate with `openssl rand -hex 32` |
| `UPLOAD_DIR` | Where uploaded photos are stored (default `./uploads`) |
| `APP_ORIGIN` | The frontend's address (default `http://localhost:5173`). Requests that change data must come from here |

### 3. Frontend

```powershell
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

The dev server forwards `/api` to `http://localhost:3000`. Open <http://localhost:5173> and register.
If the proxy can't reach the API on Windows, change the target in `frontend/vite.config.ts` to `http://127.0.0.1:3000`.

### Demo accounts

After `npm run db:seed`, log in as any of `ada_codes`, `bongani`, `chidi_k`, `dina_draws`, `eli_runs` or `fatima_f` (email `<username>@example.com`) with the password `LincDemo123!`. The seed script refuses to run in production and does nothing if the demo people already exist.

## Scripts

| Where | Command | What it does |
| --- | --- | --- |
| `backend` | `npm run dev` | Start the API with auto-reload |
| `backend` | `npm test` | Run the test suite (uses the test database; applies pending migrations first) |
| `backend` | `npm run typecheck` | Type-check |
| `backend` | `npm run build` / `npm start` | Compile and run the compiled server |
| `backend` | `npm run db:generate` | Generate a migration after changing `src/db/schema.ts` |
| `backend` | `npm run db:migrate` | Apply migrations |
| `backend` | `npm run db:seed` | Add demo data |
| `frontend` | `npm run dev` | Start the dev server |
| `frontend` | `npm run build` | Type-check and build to `dist/` |

## API

All routes are under `/api`, send and receive JSON (photo uploads use `multipart/form-data`), and need a signed-in session except register and login.
Errors look like `{ "error": { "code": "...", "message": "...", "fields": { } } }`.
Lists return `{ "items": [], "nextCursor": "..." | null }`; pass `nextCursor` back as `?cursor=` (and `?limit=`, 1 to 50, default 20).

| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/register` | Create an account and sign in |
| POST | `/auth/login` | Sign in |
| POST | `/auth/logout` | Sign out |
| GET | `/me` | The signed-in user |
| PATCH | `/me/profile` | Change your display name, bio or photo |
| GET | `/users/:username` | A profile with counts |
| GET | `/users/:username/posts` | That user's posts, newest first |
| PUT | `/users/:username/follow` | Follow |
| DELETE | `/users/:username/follow` | Unfollow |
| GET | `/posts` | Global feed, newest first |
| POST | `/posts` | Create a post (optional `photo`) |
| GET | `/posts/:id` | One post |
| PATCH | `/posts/:id` | Edit your post |
| DELETE | `/posts/:id` | Delete your post |
| GET | `/posts/:id/comments` | Comments, oldest first |
| POST | `/posts/:id/comments` | Add a comment |
| DELETE | `/comments/:id` | Delete your comment |
| PUT | `/posts/:id/like` | Like |
| DELETE | `/posts/:id/like` | Unlike |
| PUT | `/users/:username/conversation` | Start or find your chat with someone |
| GET | `/conversations` | Your inbox: chats with messages, most recent first |
| GET | `/conversations/unread-count` | Number of unread messages (for the header badge) |
| GET | `/conversations/:id` | One chat, with the other person and your unread count |
| GET | `/conversations/:id/messages` | A chat's messages, newest first (paged) |
| POST | `/conversations/:id/messages` | Send a message (up to 2000 characters) |
| POST | `/conversations/:id/read` | Mark a chat as read |
| GET | `/photos/:key` | A stored photo (signed-in users only) |
| GET | `/health`, `/ready` | Liveness and readiness checks |

## Project layout

``` txt
backend/
  src/routes/      one file per resource (thin: parse, call a service, respond)
  src/services/    database logic
  src/schemas/     Zod input validation
  src/http/        sessions, CSRF origin check, rate limits, uploads, pagination
  src/db/          Drizzle schema, migrations runner, seed script
  tests/           Vitest + Supertest
frontend/
  src/api/         requests and TanStack Query hooks
  src/components/  shared UI (PostCard, Composer, CommentSection, MessageComposer, ...)
  src/pages/       Home, Post, Profile, Inbox, Conversation, Login, Register
  src/styles/      design tokens and plain CSS
```

## Messaging notes

- A chat is stored once per pair of users, so starting a chat is safe to repeat. A chat stays out of the inbox until its first message.
- Unread counts come from the newest message each person has seen, so your own messages never count as unread.
- There is no live connection. The open chat asks for new messages every 4 seconds, the inbox every 10 and the header badge every 15, and only while the browser tab is visible.
- Not included: group chats, photos in messages, deleting messages, and blocking or reporting. Any signed-in user can message any other.

## Security notes

- Passwords: argon2id. Sessions: HTTP-only cookies backed by Postgres.
- CSRF: requests that change data must carry an `Origin` header matching `APP_ORIGIN`.
- Uploads: the file type is checked from the file's contents, not its name; files get random names and are served only to signed-in users.
- Rate limits on login and registration (10 attempts per 15 minutes per IP) and on sending messages (30 per minute per user); `helmet` security headers.
- Messages are private: a chat that isn't yours answers 404, the same as one that doesn't exist, so the API never reveals which chats exist.

## Tests

`npm test` in `backend/` runs the API tests against `TEST_DATABASE_URL`. They cover sign-up and login, posts and the feed, comments and likes, profiles and follows, photos, messaging, and the shared plumbing (error format, origin check, rate limiting). That is 188 tests in 8 files. The frontend has no automated tests yet.
