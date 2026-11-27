# EscapeAI prototype

Node.js with MySQL storage. The only dependency is `mysql2` (`npm install`).

## Run

```bash
npm install
DATABASE_URL='mysql://user:password@127.0.0.1:3306/EscapeAI' PORT=3000 node server.js
```

Create the database with the seed script `escapeai-seed.sql`: it creates `EscapeAI` with the schema, the three admin accounts (password `admin`) and the two sample challenges. At startup the server checks that the tables exist, and warns if there are no accounts.

Local testing:

- App (login first): http://localhost:3000/
- Challenges will live at: http://l calhost:3000/live?c=<challenge name>

## Accounts and roles

- The homepage asks for email and password. Anyone can register there, which creates a regular user.
- `admin`: sees every challenge, publishes changes directly, accepts or rejects pending versions, reassigns authors, and manages users and roles.
- `user`: sees only the challenges they author. Their edits are saved as pending versions until an admin accepts them. A user with no authored challenges sees an "in progress" notice instead of the editor.
- An admin cannot change or delete their own account from the Users panel.
- Sessions are in memory, so a restart logs everyone out.
- Change the seeded `admin` passwords before anything real uses this.

## Challenges and versions

- Every challenge has an author and an ordered list of versions. Each version stores the full content, a status (`idea`, `in_progress`, `ready_for_testing`, `official`), and a note.
- The note says what changed and how the author expects the metrics to change. Authors must write one. Admins may leave it empty.
- Only the current accepted version is published to players. A run keeps the version it started with.
- Attempts record the version they used, so the version table shows per-version stats (attempts, time, hints, enjoyment). That is how you check whether a change had the effect you expected.
- Rejected and pending versions are never shown to players.

## API

| Method     | Path                                     | Notes                                                                             |
| ---------- | ---------------------------------------- | --------------------------------------------------------------------------------- |
| GET        | `/api/config`                            | public                                                                            |
| GET        | `/api/challenges`                        | public, published content only, no hints                                          |
| GET        | `/api/challenges/:id`                    | public, published content only, no hints                                          |
| POST       | `/api/login`                             | `{email, password}`, sets an HttpOnly cookie                                      |
| POST       | `/api/register`                          | `{email, password}`, creates a regular user and logs in                           |
| POST       | `/api/logout`                            |                                                                                   |
| GET        | `/api/admin/session`                     | current user or `null`                                                            |
| GET        | `/api/admin/challenges`                  | logged in: admin sees all, user sees authored                                     |
| GET        | `/api/stats`                             | logged in, same visibility as above                                               |
| POST       | `/api/challenges`                        | logged in: creates a challenge and version 1 (pending unless admin)               |
| DELETE     | `/api/challenges/:id`                    | author or admin                                                                   |
| GET        | `/api/challenges/:id/versions`           | author or admin, includes per-version stats                                       |
| POST       | `/api/challenges/:id/versions`           | author or admin: new version (pending unless admin). Note required for non-admins |
| POST       | `/api/challenges/:id/versions/:n/accept` | admin, pending versions only                                                      |
| POST       | `/api/challenges/:id/versions/:n/reject` | admin, pending versions only                                                      |
| PUT        | `/api/challenges/:id/author`             | admin, `{authorId}` or `null`                                                     |
| GET/POST   | `/api/admin/users`                       | admin only; POST `{email, password, role}`                                        |
| PUT/DELETE | `/api/admin/users/:id`                   | admin only; PUT `{role?, password?}`                                              |
| POST       | `/api/attempts`                          | `{challengeId}`, starts the timer on the published version                        |
| POST       | `/api/attempts/:id/stop`                 | server computes duration                                                          |
| POST       | `/api/attempts/:id/hints`                | `{level}`, hints in order                                                         |
| POST       | `/api/attempts/:id/rating`               | `{enjoyment: 1-5, comment}` after stop, once only                                 |

## Prototype limits

- Passwords are scrypt-hashed, but the seeded ones are `admin`.
- Open registration: anyone who can reach the app can create an account. Regular users can only edit their own challenges, but you may want to restrict registration to school addresses.
- Admin sessions are in memory, so a restart logs everyone out.
- No email verification or Microsoft login yet (see the Entra ID plan).
- Served over plain HTTP here; put it behind TLS in production.
- The QR library loads from jsdelivr, so the app page needs internet access.

## TODO

no login -> see challenges that are on official ? -> jus login button top right ?
