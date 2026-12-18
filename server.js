#!/usr/bin/env node
'use strict';

// EscapeAI prototype server. Storage: MySQL via DATABASE_URL. Only dependency: mysql2.
// Host routing:  live.<domain> (or /live) -> phone player, everything else -> app (login first).
// Local testing: http://localhost:3000/ (app), /live?c=<id> (player)

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');

const PORT = Number(process.env.PORT) || 3000;
const DATABASE_URL = process.env.DATABASE_URL;
const LIVE_URL = process.env.LIVE_URL || `http://localhost:${PORT}/live`;
const PUBLIC_DIR = path.join(__dirname, 'public');
const COOKIE_NAME = 'ea_admin';
const ROLES = ['admin', 'user', 'responsible'];
const STATUSES = ['idea', 'in_progress', 'ready_for_testing', 'official'];
const FELT_DIFFICULTIES = ['too_easy', 'just_right', 'too_hard'];
// admin: edits everything directly, accepts or rejects versions, manages users, authors and responsible people.
// user: creates and edits challenges they author. Their edits become pending versions until an admin accepts them.
// responsible: named accountable person on challenges. Sees the challenges they are responsible for, read-only.

if (!DATABASE_URL) {
  console.error('DATABASE_URL is not set, e.g. mysql://user:pass@127.0.0.1:3306/EscapeAI');
  process.exit(1);
}

const pool = mysql.createPool(DATABASE_URL, { charset: 'utf8mb4' });

const PAGES = { app: 'index.html', live: 'live.html' };
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- database check ----------

// The schema and the accounts come from escapeai-seed.sql. The server never creates tables or accounts.
const REQUIRED_TABLES = ['users', 'challenges', 'challenge_versions', 'attempts'];

async function checkDb() {
  const [rows] = await pool.query('SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
  const present = new Set(rows.map((r) => r.name));
  const missing = REQUIRED_TABLES.filter((t) => !present.has(t));
  if (missing.length) {
    throw new Error(`missing tables: ${missing.join(', ')}. Load the schema with: mysql -h <host> -u <user> -p < escapeai-seed.sql`);
  }
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM users');
  if (n === 0) {
    console.warn('WARNING: the users table is empty, so nobody can log in. Load escapeai-seed.sql to add the admin accounts.');
  }
}

// ---------- passwords ----------

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// ---------- validation ----------

const clampInt = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const cleanStr = (v, max) => String(v ?? '').trim().slice(0, max);
const cleanList = (v) => {
  const items = Array.isArray(v) ? v : String(v ?? '').split('\n');
  return items.map((s) => cleanStr(s, 300)).filter(Boolean).slice(0, 50);
};
const cleanEmail = (v) => {
  const email = cleanStr(v, 190).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address');
  return email;
};
const cleanRole = (v) => {
  if (!ROLES.includes(v)) throw new HttpError(400, `Role must be one of: ${ROLES.join(', ')}`);
  return v;
};
const cleanPassword = (v) => {
  const s = String(v ?? '');
  if (s.length < 4) throw new HttpError(400, 'Password must be at least 4 characters');
  return s;
};
const cleanStatus = (v) => {
  const status = v ?? 'idea';
  if (!STATUSES.includes(status)) throw new HttpError(400, `Status must be one of: ${STATUSES.join(', ')}`);
  return status;
};

// The content of one challenge version, as typed in the editor.
function cleanVersion(input) {
  const title = cleanStr(input.title, 120);
  if (!title) throw new HttpError(400, 'Title is required');
  return {
    title,
    location: cleanStr(input.location, 120),
    category: cleanStr(input.category, 60),
    difficulty: clampInt(input.difficulty, 1, 3, 2),
    hints: cleanList(input.hints),
    status: cleanStatus(input.status),
    note: cleanStr(input.note, 2000),
  };
}

// ---------- row mapping ----------

const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

const VERSION_FIELDS = ['title', 'location', 'category', 'difficulty', 'hints', 'status', 'note'];

const VERSION_SELECT = `SELECT v.*, cb.email AS created_by_email, dd.email AS decided_by_email
  FROM challenge_versions v
  LEFT JOIN users cb ON cb.id = v.created_by
  LEFT JOIN users dd ON dd.id = v.decided_by`;

const CHALLENGE_SELECT = `SELECT c.id, c.author_id, c.responsible_id, c.current_version_id, c.created_at,
    ua.email AS author_email, ur.email AS responsible_email
  FROM challenges c
  LEFT JOIN users ua ON ua.id = c.author_id
  LEFT JOIN users ur ON ur.id = c.responsible_id`;

function toVersion(r) {
  return {
    versionId: r.id,
    challengeId: r.challenge_id,
    version: r.version,
    state: r.state,
    title: r.title,
    location: r.location,
    category: r.category,
    difficulty: r.difficulty,
    hints: parseJson(r.hints),
    status: r.status,
    note: r.note,
    createdByEmail: r.created_by_email ?? null,
    createdAt: Number(r.created_at),
    decidedByEmail: r.decided_by_email ?? null,
    decidedAt: r.decided_at == null ? null : Number(r.decided_at),
  };
}

// Players only get the title and the number of hints. Hint texts come one at a time through the
// hints endpoint. Notes and author emails never leave the admin side.
function publicChallenge(v) {
  return {
    id: v.challengeId,
    title: v.title,
    hintCount: v.hints.length,
  };
}

function toAttempt(r) {
  return {
    id: r.id,
    challengeId: r.challenge_id,
    versionId: r.version_id,
    startedAt: Number(r.started_at),
    stoppedAt: r.stopped_at == null ? null : Number(r.stopped_at),
    durationMs: r.duration_ms == null ? null : Number(r.duration_ms),
    rating: r.rating_enjoyment == null ? null : {
      enjoyment: r.rating_enjoyment,
      clarity: r.rating_clarity,
      difficulty: r.rating_difficulty,
      keep: r.rating_keep == null ? null : Boolean(r.rating_keep),
      comment: r.rating_comment ?? '',
    },
    hintsUsed: parseJson(r.hints_used),
  };
}

const toUser = (r) => ({ id: r.id, email: r.email, role: r.role });

// ---------- stats ----------

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10);
const answered = (xs) => xs.filter((x) => x != null);

function summarize(attempts) {
  const done = attempts.filter((a) => a.durationMs != null);
  const rated = done.filter((a) => a.rating != null);
  const keepAnswers = rated.filter((a) => a.rating.keep != null);
  const seconds = done.map((a) => a.durationMs / 1000);
  return {
    attempts: attempts.length,
    completed: done.length,
    avgSeconds: round1(avg(seconds)),
    bestSeconds: seconds.length ? round1(Math.min(...seconds)) : null,
    avgHints: round1(avg(done.map((a) => (a.hintsUsed ?? []).length))),
    avgEnjoyment: round1(avg(rated.map((a) => a.rating.enjoyment))),
    avgClarity: round1(avg(answered(rated.map((a) => a.rating.clarity)))),
    keepPercent: keepAnswers.length ? Math.round((100 * keepAnswers.filter((a) => a.rating.keep).length) / keepAnswers.length) : null,
    feltDifficulty: {
      tooEasy: rated.filter((a) => a.rating.difficulty === 'too_easy').length,
      justRight: rated.filter((a) => a.rating.difficulty === 'just_right').length,
      tooHard: rated.filter((a) => a.rating.difficulty === 'too_hard').length,
    },
    ratings: rated.length,
  };
}

async function loadAttempts(where = '', params = []) {
  const [rows] = await pool.query(`SELECT * FROM attempts ${where}`, params);
  return rows.map(toAttempt);
}

// ---------- auth ----------

// Sessions are in memory: a restart logs everyone out. The user row is re-read on every request,
// so role changes and deleted accounts take effect immediately.
const sessions = new Map(); // token -> user id

function tokenFromCookie(req) {
  const match = (req.headers.cookie || '').match(new RegExp(`(?:^|; )${COOKIE_NAME}=([0-9a-f]+)`));
  return match ? match[1] : null;
}

async function currentUser(req) {
  const token = tokenFromCookie(req);
  const userId = token && sessions.get(token);
  if (!userId) return null;
  const [rows] = await pool.query('SELECT id, email, role FROM users WHERE id = ?', [userId]);
  if (!rows.length) {
    sessions.delete(token);
    return null;
  }
  return toUser(rows[0]);
}

async function requireUser(req, roles = ROLES) {
  const user = await currentUser(req);
  if (!user) throw new HttpError(401, 'Log in first');
  if (!roles.includes(user.role)) throw new HttpError(403, 'Your account does not have this permission');
  return user;
}

const isAdmin = (user) => user.role === 'admin';

async function getChallengeMeta(id) {
  const [rows] = await pool.query('SELECT id, author_id, responsible_id, current_version_id FROM challenges WHERE id = ?', [id]);
  if (!rows.length) throw new HttpError(404, 'Challenge not found');
  return {
    id: rows[0].id,
    authorId: rows[0].author_id,
    responsibleId: rows[0].responsible_id,
    currentVersionId: rows[0].current_version_id,
  };
}

const canEdit = (user, meta) => isAdmin(user) || meta.authorId === user.id;
const canView = (user, meta) => canEdit(user, meta)
  || (user.role === 'responsible' && meta.responsibleId === user.id);

function startSession(res, status, userId, body) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, userId);
  return sendJson(res, status, body, {
    'Set-Cookie': `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`,
  });
}

async function existingUserId(value) {
  const [rows] = await pool.query('SELECT id FROM users WHERE id = ?', [Number(value)]);
  if (!rows.length) throw new HttpError(400, 'Author not found');
  return rows[0].id;
}

// Every challenge must name a responsible person. Only accounts with the responsible role qualify.
async function existingResponsibleId(value) {
  if (value == null || value === '') throw new HttpError(400, 'Choose a responsible person for the challenge');
  const [rows] = await pool.query("SELECT id FROM users WHERE id = ? AND role = 'responsible'", [Number(value)]);
  if (!rows.length) throw new HttpError(400, 'Responsible person not found (the account must have the responsible role)');
  return rows[0].id;
}

// ---------- versions ----------

async function inTransaction(fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// Admin versions go live at once. Author versions wait as pending until an admin accepts them.
async function insertVersion(conn, challengeId, v, user) {
  const admin = isAdmin(user);
  const [[{ n }]] = await conn.query(
    'SELECT COALESCE(MAX(version), 0) + 1 AS n FROM challenge_versions WHERE challenge_id = ?', [challengeId]);
  const now = Date.now();
  const [result] = await conn.query(
    `INSERT INTO challenge_versions (challenge_id, version, state, ${VERSION_FIELDS.join(', ')}, created_by, created_at, decided_by, decided_at)
     VALUES (?, ?, ?, ${VERSION_FIELDS.map(() => '?').join(', ')}, ?, ?, ?, ?)`,
    [
      challengeId, n, admin ? 'accepted' : 'pending',
      v.title, v.location, v.category, v.difficulty, JSON.stringify(v.hints), v.status, v.note,
      user.id, now, admin ? user.id : null, admin ? now : null,
    ]);
  if (admin) await conn.query('UPDATE challenges SET current_version_id = ? WHERE id = ?', [result.insertId, challengeId]);
  return { versionId: result.insertId, version: n, state: admin ? 'accepted' : 'pending' };
}

// Published challenges: the current accepted version of each challenge, optionally filtered.
async function loadPublished(where = '', params = []) {
  const [rows] = await pool.query(`${VERSION_SELECT} JOIN challenges c ON c.current_version_id = v.id ${where} ORDER BY c.seq`, params);
  return rows.map(toVersion);
}

async function getVersionById(id) {
  const [rows] = await pool.query(`${VERSION_SELECT} WHERE v.id = ?`, [id]);
  if (!rows.length) throw new HttpError(404, 'Challenge not found');
  return toVersion(rows[0]);
}

// What the admin editor shows: every challenge the user may see, with its current and latest version.
// Admins see all, responsible people see the ones assigned to them, users see the ones they author.
async function loadManagedChallenges(user) {
  const [challengeRows] = isAdmin(user)
    ? await pool.query(`${CHALLENGE_SELECT} ORDER BY c.seq`)
    : user.role === 'responsible'
      ? await pool.query(`${CHALLENGE_SELECT} WHERE c.responsible_id = ? ORDER BY c.seq`, [user.id])
      : await pool.query(`${CHALLENGE_SELECT} WHERE c.author_id = ? ORDER BY c.seq`, [user.id]);
  const [versionRows] = await pool.query(VERSION_SELECT);
  const versions = versionRows.map(toVersion);
  return challengeRows.map((r) => {
    const mine = versions.filter((v) => v.challengeId === r.id);
    return {
      id: r.id,
      authorId: r.author_id,
      authorEmail: r.author_email,
      responsibleId: r.responsible_id,
      responsibleEmail: r.responsible_email,
      createdAt: Number(r.created_at),
      current: mine.find((v) => v.versionId === r.current_version_id) ?? null,
      latest: mine.reduce((a, b) => (!a || b.version > a.version ? b : a), null),
      pendingCount: mine.filter((v) => v.state === 'pending').length,
    };
  });
}

// ---------- http helpers ----------

function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new HttpError(413, 'Request too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function serveFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

function resolveApp(req, url) {
  const sub = (req.headers.host || '').split(':')[0].split('.')[0];
  if (sub === 'live') return 'live';
  if (url.pathname === '/live' || url.pathname.startsWith('/live/')) return 'live';
  return 'app';
}

async function getAttempt(id) {
  const [rows] = await pool.query('SELECT * FROM attempts WHERE id = ?', [id]);
  if (!rows.length) throw new HttpError(404, 'Attempt not found');
  return toAttempt(rows[0]);
}

// ---------- api ----------

async function handleApi(req, res, url) {
  const method = req.method;
  const p = url.pathname;

  if (method === 'GET' && p === '/api/config') {
    return sendJson(res, 200, { liveUrl: LIVE_URL });
  }

  // Player-facing: published content only
  if (method === 'GET' && p === '/api/challenges') {
    return sendJson(res, 200, (await loadPublished()).map(publicChallenge));
  }

  // ----- auth -----

  if (method === 'POST' && p === '/api/login') {
    const body = await readJson(req);
    const email = cleanStr(body.email, 190).toLowerCase();
    const [rows] = await pool.query('SELECT id, password_hash FROM users WHERE email = ?', [email]);
    if (!rows.length || !verifyPassword(String(body.password ?? ''), rows[0].password_hash)) {
      throw new HttpError(401, 'Wrong email or password');
    }
    return startSession(res, 200, rows[0].id, { ok: true });
  }

  // Open self-registration: creates a regular user and logs them in.
  if (method === 'POST' && p === '/api/register') {
    const body = await readJson(req);
    const email = cleanEmail(body.email);
    const password = cleanPassword(body.password);
    try {
      const [result] = await pool.query('INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)',
        [email, hashPassword(password), 'user', Date.now()]);
      return startSession(res, 201, result.insertId, { id: result.insertId, email, role: 'user' });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That email already has an account');
      throw err;
    }
  }

  if (method === 'POST' && p === '/api/logout') {
    const token = tokenFromCookie(req);
    if (token) sessions.delete(token);
    return sendJson(res, 200, { ok: true }, {
      'Set-Cookie': `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`,
    });
  }

  if (method === 'GET' && p === '/api/admin/session') {
    const user = await currentUser(req);
    return sendJson(res, 200, { authed: Boolean(user), user });
  }

  // ----- challenges the user can see (admin: all, responsible: assigned, user: authored) -----

  if (method === 'GET' && p === '/api/admin/challenges') {
    const user = await requireUser(req);
    return sendJson(res, 200, await loadManagedChallenges(user));
  }

  if (method === 'GET' && p === '/api/stats') {
    const user = await requireUser(req);
    const [challengeRows] = await pool.query('SELECT id, author_id, responsible_id FROM challenges');
    const visible = challengeRows.filter((c) => isAdmin(user)
      || c.author_id === user.id
      || (user.role === 'responsible' && c.responsible_id === user.id));
    const attempts = await loadAttempts();
    return sendJson(res, 200, Object.fromEntries(
      visible.map((c) => [c.id, summarize(attempts.filter((a) => a.challengeId === c.id))])));
  }

  // ----- users (admins only) -----

  // Anyone logged in needs the responsible-people list to create a challenge.
  if (method === 'GET' && p === '/api/responsible') {
    await requireUser(req);
    const [rows] = await pool.query("SELECT id, email FROM users WHERE role = 'responsible' ORDER BY email");
    return sendJson(res, 200, rows);
  }

  if (method === 'GET' && p === '/api/admin/users') {
    await requireUser(req, ['admin']);
    const [rows] = await pool.query('SELECT id, email, role FROM users ORDER BY email');
    return sendJson(res, 200, rows.map(toUser));
  }

  if (method === 'POST' && p === '/api/admin/users') {
    await requireUser(req, ['admin']);
    const body = await readJson(req);
    const email = cleanEmail(body.email);
    const role = cleanRole(body.role ?? 'user');
    const password = cleanPassword(body.password);
    try {
      const [result] = await pool.query('INSERT INTO users (email, password_hash, role, created_at) VALUES (?, ?, ?, ?)',
        [email, hashPassword(password), role, Date.now()]);
      return sendJson(res, 201, { id: result.insertId, email, role });
    } catch (err) {
      if (err.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'That email already has an account');
      throw err;
    }
  }

  const userMatch = p.match(/^\/api\/admin\/users\/(\d+)$/);
  if (userMatch && (method === 'PUT' || method === 'DELETE')) {
    const admin = await requireUser(req, ['admin']);
    const id = Number(userMatch[1]);
    // Admins manage other accounts here, so an admin cannot lock themselves out.
    if (id === admin.id) throw new HttpError(409, 'You cannot change or delete your own account here');

    if (method === 'DELETE') {
      let result;
      try {
        [result] = await pool.query('DELETE FROM users WHERE id = ?', [id]);
      } catch (err) {
        if (err.code === 'ER_ROW_IS_REFERENCED_2') {
          throw new HttpError(409, 'This user is responsible for challenges. Reassign those challenges first.');
        }
        throw err;
      }
      if (!result.affectedRows) throw new HttpError(404, 'User not found');
      return sendJson(res, 200, { ok: true });
    }

    const body = await readJson(req);
    if (body.role !== undefined) {
      const role = cleanRole(body.role);
      if (role !== 'responsible') {
        const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM challenges WHERE responsible_id = ?', [id]);
        if (n) throw new HttpError(409, 'This user is responsible for challenges. Reassign those challenges first.');
      }
      await pool.query('UPDATE users SET role = ? WHERE id = ?', [role, id]);
    }
    if (body.password !== undefined) {
      await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [hashPassword(cleanPassword(body.password)), id]);
    }
    const [rows] = await pool.query('SELECT id, email, role FROM users WHERE id = ?', [id]);
    if (!rows.length) throw new HttpError(404, 'User not found');
    return sendJson(res, 200, toUser(rows[0]));
  }

  // ----- challenges -----

  // Admin or user creates a challenge; a responsible person is mandatory.
  if (method === 'POST' && p === '/api/challenges') {
    const user = await requireUser(req, ['admin', 'user']);
    const body = await readJson(req);
    const v = cleanVersion(body);
    if (!isAdmin(user) && !v.note) throw new HttpError(400, 'Add a note describing the challenge and what you expect players to experience');
    const authorId = isAdmin(user) && body.authorId != null && body.authorId !== ''
      ? await existingUserId(body.authorId)
      : user.id;
    const responsibleId = await existingResponsibleId(body.responsibleId);
    const id = crypto.randomUUID().slice(0, 8);
    const result = await inTransaction(async (conn) => {
      await conn.query('INSERT INTO challenges (id, author_id, responsible_id, created_at) VALUES (?, ?, ?, ?)',
        [id, authorId, responsibleId, Date.now()]);
      return insertVersion(conn, id, v, user);
    });
    return sendJson(res, 201, { id, ...result });
  }

  const challengeMatch = p.match(/^\/api\/challenges\/([\w-]+)$/);
  if (challengeMatch) {
    const id = challengeMatch[1];

    if (method === 'GET') {
      const [published] = await loadPublished('WHERE c.id = ?', [id]);
      if (!published) throw new HttpError(404, 'Challenge not found');
      return sendJson(res, 200, publicChallenge(published));
    }

    const user = await requireUser(req);
    const meta = await getChallengeMeta(id);
    if (!canEdit(user, meta)) throw new HttpError(403, 'Only the author or an admin can change this challenge');

    if (method === 'DELETE') {
      await pool.query('DELETE FROM challenges WHERE id = ?', [id]);
      return sendJson(res, 200, { ok: true });
    }
  }

  // Admin only: who the author is. Authors can't hand their challenge to someone else.
  const authorMatch = p.match(/^\/api\/challenges\/([\w-]+)\/author$/);
  if (method === 'PUT' && authorMatch) {
    await requireUser(req, ['admin']);
    const id = authorMatch[1];
    const body = await readJson(req);
    const authorId = body.authorId == null || body.authorId === '' ? null : await existingUserId(body.authorId);
    await getChallengeMeta(id);
    await pool.query('UPDATE challenges SET author_id = ? WHERE id = ?', [authorId, id]);
    return sendJson(res, 200, { ok: true });
  }

  // Admin only: who is accountable for the challenge. Never empty.
  const responsibleMatch = p.match(/^\/api\/challenges\/([\w-]+)\/responsible$/);
  if (method === 'PUT' && responsibleMatch) {
    await requireUser(req, ['admin']);
    const id = responsibleMatch[1];
    const body = await readJson(req);
    const responsibleId = await existingResponsibleId(body.responsibleId);
    await getChallengeMeta(id);
    await pool.query('UPDATE challenges SET responsible_id = ? WHERE id = ?', [responsibleId, id]);
    return sendJson(res, 200, { ok: true });
  }

  // Version history with per-version metrics, newest first. Admin, author and responsible person.
  const versionsMatch = p.match(/^\/api\/challenges\/([\w-]+)\/versions$/);
  if (versionsMatch) {
    const id = versionsMatch[1];
    const user = await requireUser(req);
    const meta = await getChallengeMeta(id);
    if (!canView(user, meta)) throw new HttpError(403, 'Only the author, the responsible person or an admin can see this challenge');

    if (method === 'GET') {
      const [rows] = await pool.query(`${VERSION_SELECT} WHERE v.challenge_id = ? ORDER BY v.version DESC`, [id]);
      const attempts = await loadAttempts('WHERE challenge_id = ?', [id]);
      return sendJson(res, 200, rows.map((r) => ({
        ...toVersion(r),
        stats: summarize(attempts.filter((a) => a.versionId === r.id)),
      })));
    }

    if (method === 'POST') {
      if (!canEdit(user, meta)) throw new HttpError(403, 'Only the author or an admin can change this challenge');
      const body = await readJson(req);
      const v = cleanVersion(body);
      if (!isAdmin(user) && !v.note) throw new HttpError(400, 'Add a note describing what you changed and how you expect the metrics to change');
      const result = await inTransaction((conn) => insertVersion(conn, id, v, user));
      return sendJson(res, 201, result);
    }
  }

  // Admin decides a pending version.
  const decideMatch = p.match(/^\/api\/challenges\/([\w-]+)\/versions\/(\d+)\/(accept|reject)$/);
  if (method === 'POST' && decideMatch) {
    const admin = await requireUser(req, ['admin']);
    const [, id, n, action] = decideMatch;
    await getChallengeMeta(id);
    await inTransaction(async (conn) => {
      const [rows] = await conn.query('SELECT id, state FROM challenge_versions WHERE challenge_id = ? AND version = ? FOR UPDATE',
        [id, Number(n)]);
      if (!rows.length) throw new HttpError(404, 'Version not found');
      if (rows[0].state !== 'pending') throw new HttpError(409, 'Only pending versions can be accepted or rejected');
      const now = Date.now();
      if (action === 'accept') {
        await conn.query("UPDATE challenge_versions SET state = 'accepted', decided_by = ?, decided_at = ? WHERE id = ?",
          [admin.id, now, rows[0].id]);
        await conn.query('UPDATE challenges SET current_version_id = ? WHERE id = ?', [rows[0].id, id]);
      } else {
        await conn.query("UPDATE challenge_versions SET state = 'rejected', decided_by = ?, decided_at = ? WHERE id = ?",
          [admin.id, now, rows[0].id]);
      }
    });
    return sendJson(res, 200, { ok: true });
  }

  // ----- player flow: start -> hints -> stop -> rate -----

  if (method === 'POST' && p === '/api/attempts') {
    const body = await readJson(req);
    const [rows] = await pool.query('SELECT current_version_id FROM challenges WHERE id = ?', [String(body.challengeId ?? '')]);
    if (!rows.length || rows[0].current_version_id == null) throw new HttpError(404, 'Challenge not found');
    const attempt = {
      id: crypto.randomUUID(),
      challengeId: body.challengeId,
      versionId: rows[0].current_version_id,
      startedAt: Date.now(),
    };
    await pool.query('INSERT INTO attempts (id, challenge_id, version_id, started_at, hints_used) VALUES (?, ?, ?, ?, ?)',
      [attempt.id, attempt.challengeId, attempt.versionId, attempt.startedAt, '[]']);
    return sendJson(res, 201, { id: attempt.id, startedAt: attempt.startedAt });
  }

  const attemptMatch = p.match(/^\/api\/attempts\/([\w-]+)\/(stop|rating|hints)$/);
  if (method === 'POST' && attemptMatch) {
    const [, id, action] = attemptMatch;
    const attempt = await getAttempt(id);

    if (action === 'stop') {
      if (attempt.stoppedAt == null) {
        const now = Date.now();
        // Conditional update: a second stop request must not overwrite the first.
        await pool.query('UPDATE attempts SET stopped_at = ?, duration_ms = ? - started_at WHERE id = ? AND stopped_at IS NULL',
          [now, now, id]);
      }
      const stopped = await getAttempt(id);
      return sendJson(res, 200, { durationMs: stopped.durationMs });
    }

    if (action === 'hints') {
      if (attempt.stoppedAt != null) throw new HttpError(409, 'Run already stopped');
      // A run keeps the version it started with, even if an admin publishes a new one mid-run.
      const version = await getVersionById(attempt.versionId);
      const body = await readJson(req);
      const level = clampInt(body.level, 1, 99, NaN);
      if (!Number.isFinite(level)) throw new HttpError(400, 'Hint level required');
      const used = attempt.hintsUsed;
      // Hints are taken in order. Re-requesting an already revealed hint just returns it again.
      if (level > used.length + 1) throw new HttpError(409, 'Take earlier hints first');
      if (level > version.hints.length) throw new HttpError(404, 'No such hint');
      if (level === used.length + 1) {
        used.push({ level, atMs: Date.now() - attempt.startedAt });
        await pool.query('UPDATE attempts SET hints_used = ? WHERE id = ?', [JSON.stringify(used), id]);
      }
      return sendJson(res, 200, { level, text: version.hints[level - 1], hintsUsed: used.length });
    }

    // action === 'rating'
    if (attempt.stoppedAt == null) throw new HttpError(409, 'Stop the timer before rating');
    if (attempt.rating) throw new HttpError(409, 'Already rated');
    const body = await readJson(req);
    const enjoyment = clampInt(body.enjoyment, 1, 5, NaN);
    const clarity = clampInt(body.clarity, 1, 5, NaN);
    if (!Number.isFinite(enjoyment) || !Number.isFinite(clarity)) throw new HttpError(400, 'Enjoyment and clarity must be 1-5');
    if (!FELT_DIFFICULTIES.includes(body.difficulty)) throw new HttpError(400, `Difficulty must be one of: ${FELT_DIFFICULTIES.join(', ')}`);
    if (typeof body.keep !== 'boolean') throw new HttpError(400, 'Keep must be true or false');
    await pool.query(`UPDATE attempts SET rating_enjoyment = ?, rating_clarity = ?, rating_difficulty = ?, rating_keep = ?, rating_comment = ?
      WHERE id = ? AND rating_enjoyment IS NULL`,
      [enjoyment, clarity, body.difficulty, body.keep, cleanStr(body.comment, 500), id]);
    return sendJson(res, 200, { ok: true });
  }

  throw new HttpError(404, 'Unknown API route');
}

// ---------- server ----------

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');

    if (url.pathname.startsWith('/api/')) {
      return await handleApi(req, res, url);
    }

    if (url.pathname.startsWith('/assets/')) {
      const file = path.normalize(path.join(PUBLIC_DIR, url.pathname));
      if (!file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(403, 'Forbidden');
      return serveFile(res, file);
    }

    if (req.method !== 'GET') throw new HttpError(405, 'Method not allowed');
    return serveFile(res, path.join(PUBLIC_DIR, PAGES[resolveApp(req, url)]));
  } catch (err) {
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
    console.error(err);
    return sendJson(res, 500, { error: 'Server error' });
  }
});

checkDb()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`EscapeAI listening on http://localhost:${PORT}`);
      console.log(`  app: /      live: /live?c=<id> (or live.<domain>)`);
    });
  })
  .catch((err) => {
    console.error('Database setup failed:', err.message);
    process.exit(1);
  });
