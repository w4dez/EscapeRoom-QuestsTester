# EscapeAI prototype

Node.js with MySQL storage. The only dependency is `mysql2` (`npm install`).

## Run

```bash
npm install
DATABASE_URL='mysql://user:password@127.0.0.1:3306/EscapeAI' PORT=3000 node server.js
```

Create the database with the seed script `escapeai-seed.sql`: it recreates `EscapeAI` with the schema, the three admin accounts (password `admin`), five responsible-person accounts (`responsible1` … `responsible5`, password = username) and the 14 test challenges from the Projektbeschreibungen Technik (`p02` … `p20`, one per selectable project; P04 is split into `p04a` and `p04b`). Each seeded challenge is assigned to a random responsible person. At startup the server checks that the tables exist, and warns if there are no accounts.

Local testing:

- App (login first): http://localhost:3000/
- Challenges live at: http://localhost:3000/live?c=<challenge id>, e.g. `?c=p09`

## Accounts and roles

- The homepage asks for email and password. Anyone can register there, which creates a regular user.
- `admin`: sees every challenge, publishes changes directly, accepts or rejects pending versions, reassigns authors and responsible people, and manages users and roles.
- `user`: sees only the challenges they author. Their edits are saved as pending versions until an admin accepts them. A user with no authored challenges sees an "in progress" notice instead of the editor.
- `responsible`: the accountable person named on a challenge. Sees the challenges they are responsible for, read-only. Only accounts with this role can be assigned, and every challenge must have one; an admin reassigns them. An account that is responsible for challenges cannot be deleted or have its role changed until those challenges are reassigned.
- An admin cannot change or delete their own account from the Users panel.
- Sessions are in memory, so a restart logs everyone out.
- Change the seeded `admin` and `responsible` passwords before anything real uses this.

## Challenges and versions

- Every challenge has an author, a responsible person and an ordered list of versions. The responsible person is mandatory and must be an account with the `responsible` role. Each version stores a title, location (Raum), Kennung (e.g. `M-02`), difficulty (1–3), hints in order, a status (`idea`, `in_progress`, `ready_for_testing`, `official`), and a note. Descriptions, steps and materials are not stored: the players only get the title, the stopwatch, the hints and the feedback questions.
- The note says what changed and how the author expects the metrics to change. Authors must write one. Admins may leave it empty.
- Only the current accepted version is published to players. A run keeps the version it started with.
- Attempts record the version they used, so the version table shows per-version stats (attempts, time, hints, enjoyment, clarity, felt difficulty, keep share). That is how you decide which challenges stay and what to change.
- Rejected and pending versions are never shown to players.

## Player feedback

After STOPP, players answer five questions (German, on the phone):

| Field        | Question                                    | Values                          |
| ------------ | ------------------------------------------- | ------------------------------- |
| `enjoyment`  | Wie viel Spass hat es gemacht?              | 1–5                             |
| `clarity`    | War klar, was zu tun ist?                   | 1–5                             |
| `difficulty` | Wie schwer war es?                          | `too_easy`, `just_right`, `too_hard` |
| `keep`       | Soll diese Aufgabe in die finale Version?   | `true`, `false`                 |
| `comment`    | Anmerkung (optional)                        | text, max. 500 characters       |

The version table shows the averages, the difficulty votes and the share of "keep" votes.

## API

| Method     | Path                                     | Notes                                                                             |
| ---------- | ---------------------------------------- | --------------------------------------------------------------------------------- |
| GET        | `/api/config`                            | public                                                                            |
| GET        | `/api/challenges`                        | public, title and hint count only                                                 |
| GET        | `/api/challenges/:id`                    | public, title and hint count only                                                 |
| POST       | `/api/login`                             | `{email, password}`, sets an HttpOnly cookie                                      |
| POST       | `/api/register`                          | `{email, password}`, creates a regular user and logs in                           |
| POST       | `/api/logout`                            |                                                                                   |
| GET        | `/api/admin/session`                     | current user or `null`                                                            |
| GET        | `/api/admin/challenges`                  | logged in: admin sees all, responsible sees assigned, user sees authored          |
| GET        | `/api/stats`                             | logged in, same visibility as above                                               |
| POST       | `/api/challenges`                        | admin or user: creates a challenge and version 1 (pending unless admin); `responsibleId` required |
| DELETE     | `/api/challenges/:id`                    | author or admin                                                                   |
| GET        | `/api/challenges/:id/versions`           | author, responsible person or admin, includes per-version stats                   |
| POST       | `/api/challenges/:id/versions`           | author or admin: new version (pending unless admin). Note required for non-admins |
| POST       | `/api/challenges/:id/versions/:n/accept` | admin, pending versions only                                                      |
| POST       | `/api/challenges/:id/versions/:n/reject` | admin, pending versions only                                                      |
| PUT        | `/api/challenges/:id/author`             | admin, `{authorId}` or `null`                                                     |
| PUT        | `/api/challenges/:id/responsible`        | admin, `{responsibleId}`, must be a `responsible` account                         |
| GET        | `/api/responsible`                       | logged in, list of responsible-person accounts                                    |
| GET/POST   | `/api/admin/users`                       | admin only; POST `{email, password, role}`                                        |
| PUT/DELETE | `/api/admin/users/:id`                   | admin only; PUT `{role?, password?}`                                              |
| POST       | `/api/attempts`                          | `{challengeId}`, starts the timer on the published version                        |
| POST       | `/api/attempts/:id/stop`                 | server computes duration                                                          |
| POST       | `/api/attempts/:id/hints`                | `{level}`, hints in order                                                         |
| POST       | `/api/attempts/:id/rating`               | `{enjoyment, clarity, difficulty, keep, comment?}` after stop, once only          |

## Upgrading an existing database

The schema changed for the test phase. On a database created from the earlier seed:

1. Back up the database.
2. Run `escapeai-migration-testphase.sql`. It drops `description`, `instructions`, `materials` and `estimated_minutes` from `challenge_versions`, so that text is gone from the database. It adds the new feedback columns to `attempts`. Earlier ratings keep their enjoyment and comment.
3. Run `escapeai-seed.sql` again to add the 14 test challenges (existing rows are left alone).
4. Delete the old sample challenges (`c-lab-drawer`, `c-caesar`) in the editor, if they are still there.

## Prototype limits

- Passwords are scrypt-hashed, but the seeded admin ones are `admin` and the seeded responsible ones are `responsibleN`.
- Open registration: anyone who can reach the app can create an account. Regular users can only edit their own challenges, but you may want to restrict registration to school addresses.
- Admin sessions are in memory, so a restart logs everyone out.
- No email verification or Microsoft login yet (see the Entra ID plan).
- Served over plain HTTP here; put it behind TLS in production.
- The QR library loads from jsdelivr, so the app page needs internet access.

## TODO

no login -> see challenges that are on official ? -> jus login button top right ?
