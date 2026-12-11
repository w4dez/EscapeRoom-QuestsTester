'use strict';

const $ = (id) => document.getElementById(id);
let challenges = [];          // what the user may see: { id, authorId, authorEmail, current, latest, pendingCount }
let selectedId = null;        // null = creating a new challenge
let liveUrl = '';
let me = null;                // logged-in user: { id, email, role }
let users = [];               // admins: every account (author picker, user list); others: only themselves
let responsibleUsers = [];    // accounts with the responsible role (challenge assignment)

const ROLE_LABELS = { admin: 'Admin', user: 'Regular user', responsible: 'Responsible person' };
const STATUS_LABELS = {
  idea: 'Idea',
  in_progress: 'In progress',
  ready_for_testing: 'Ready for testing',
  official: 'Official',
};
const STATE_LABELS = { pending: 'Pending review', accepted: 'Accepted', rejected: 'Rejected' };
const isAdmin = () => me?.role === 'admin';
const isResponsible = () => me?.role === 'responsible';

async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) showLogin();
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function showLogin() {
  me = null;
  $('who').textContent = '';
  $('editor').classList.add('hidden');
  $('waiting').classList.add('hidden');
  $('logout').classList.add('hidden');
  $('usersCard').classList.add('hidden');
  $('login').classList.remove('hidden');
  $('email').focus();
}

function showWaiting() {
  $('login').classList.add('hidden');
  $('editor').classList.add('hidden');
  $('logout').classList.remove('hidden');
  $('waiting').classList.remove('hidden');
  $('who').textContent = me.email;
}

function showEditor() {
  $('login').classList.add('hidden');
  $('waiting').classList.add('hidden');
  $('logout').classList.remove('hidden');
  $('editor').classList.remove('hidden');
  $('newBtn').classList.toggle('hidden', isResponsible());
  $('who').textContent = `${me.email} · ${ROLE_LABELS[me.role]}`;
}

// ----- list -----

function renderList() {
  const list = $('list');
  list.replaceChildren();
  for (const c of challenges) {
    const v = c.current ?? c.latest;
    const btn = document.createElement('button');
    btn.className = 'item' + (c.id === selectedId ? ' active' : '');
    btn.textContent = v?.title ?? '(untitled)';
    const small = document.createElement('small');
    const parts = [
      c.current ? STATUS_LABELS[c.current.status] : 'Not published',
      c.pendingCount ? `${c.pendingCount} pending` : null,
      isAdmin() ? c.authorEmail : null,
      isAdmin() && c.responsibleEmail ? `resp. ${c.responsibleEmail}` : null,
    ];
    small.textContent = parts.filter(Boolean).join(' · ');
    btn.appendChild(small);
    btn.addEventListener('click', () => select(c.id));
    list.appendChild(btn);
  }
  if (!challenges.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'No challenges yet.';
    list.appendChild(p);
  }
}

async function loadChallenges() {
  challenges = await api('GET', '/api/admin/challenges');
  renderList();
}

// ----- form -----

const lines = (text) => text.split('\n').map((s) => s.trim()).filter(Boolean);

function fillAuthorPicker(selectedAuthorId, selectedAuthorEmail) {
  const select = $('author');
  select.replaceChildren();
  if (isAdmin()) select.add(new Option('No author', ''));
  let known = false;
  for (const u of users) {
    select.add(new Option(u.email, String(u.id)));
    if (selectedAuthorId != null && u.id === selectedAuthorId) known = true;
  }
  // Non-admins only get their own account in the list, so keep the real author visible.
  if (selectedAuthorId != null && !known) select.add(new Option(selectedAuthorEmail ?? 'Unknown author', String(selectedAuthorId)));
  select.value = selectedAuthorId == null ? '' : String(selectedAuthorId);
}

function fillResponsiblePicker(selectedResponsibleId) {
  const select = $('responsible');
  select.replaceChildren();
  select.add(new Option('Choose…', ''));
  for (const u of responsibleUsers) select.add(new Option(u.email, String(u.id)));
  select.value = selectedResponsibleId == null ? '' : String(selectedResponsibleId);
}

// Responsible people see their challenges read-only. Only admins may reassign author or responsible.
function setFormReadOnly(readonly) {
  for (const el of $('form').querySelectorAll('input, textarea')) el.disabled = readonly;
  $('status').disabled = readonly;
  $('difficulty').disabled = readonly;
  $('author').disabled = readonly || !isAdmin();
  $('responsible').disabled = readonly || (!isAdmin() && selectedId != null);
  $('saveBtn').disabled = readonly;
  $('deleteBtn').disabled = readonly;
}

function fillForm(v, authorId, responsibleId, authorEmail) {
  $('formTitle').textContent = v ? v.title || 'Untitled' : 'New challenge';
  $('title').value = v?.title ?? '';
  $('status').value = v?.status ?? 'idea';
  fillAuthorPicker(authorId === undefined ? me.id : authorId, authorEmail);
  fillResponsiblePicker(responsibleId ?? null);
  $('location').value = v?.location ?? '';
  $('category').value = v?.category ?? '';
  $('difficulty').value = String(v?.difficulty ?? 2);
  $('hints').value = (v?.hints ?? []).join('\n');
  $('note').value = '';
  $('saveBtn').textContent = isAdmin() ? 'Save and publish' : 'Submit for review';
  $('deleteBtn').classList.toggle('hidden', !selectedId);
  setFormReadOnly(isResponsible());
  $('formError').textContent = '';
  $('saveStatus').textContent = '';
}

function readForm() {
  return {
    title: $('title').value,
    status: $('status').value,
    location: $('location').value,
    category: $('category').value,
    difficulty: $('difficulty').value,
    hints: lines($('hints').value),
    note: $('note').value,
  };
}

function selectedChallenge() {
  return challenges.find((c) => c.id === selectedId) ?? null;
}

function select(id) {
  selectedId = id;
  const c = selectedChallenge();
  fillForm(c?.latest ?? null, c?.authorId, c?.responsibleId, c?.authorEmail);
  $('pendingNotice').classList.toggle('hidden', !(c && c.pendingCount));
  if (c && c.pendingCount) {
    $('pendingNotice').textContent = `${c.pendingCount} pending version(s) waiting for an admin.`;
  }
  renderList();
  showQr(c?.current ?? null);
  return c ? loadVersions(c.id) : hideVersions();
}

function hideVersions() {
  $('versionsCard').classList.add('hidden');
  $('versionRows').replaceChildren();
}

// ----- versions -----

const fmtDate = (ms) => (ms ? new Date(ms).toLocaleString() : '');
const fmtSeconds = (s) => (s == null ? '–' : `${s}s`);
const fmtStat = (n) => (n == null ? '–' : String(n));

async function loadVersions(challengeId) {
  $('versionError').textContent = '';
  const versions = await api('GET', `/api/challenges/${challengeId}/versions`);
  const rows = $('versionRows');
  rows.replaceChildren();
  for (const v of versions) {
    const tr = document.createElement('tr');
    const cells = [
      `v${v.version}`,
      STATE_LABELS[v.state],
      v.note || '–',
      v.createdByEmail ?? '–',
      String(v.stats.attempts),
      fmtSeconds(v.stats.avgSeconds),
      fmtStat(v.stats.avgHints),
      v.stats.avgEnjoyment == null ? '–' : `${v.stats.avgEnjoyment} (${v.stats.ratings})`,
      fmtStat(v.stats.avgClarity),
      v.stats.ratings ? `${v.stats.feltDifficulty.tooEasy} / ${v.stats.feltDifficulty.justRight} / ${v.stats.feltDifficulty.tooHard}` : '–',
      v.stats.keepPercent == null ? '–' : `${v.stats.keepPercent} %`,
    ];
    for (const text of cells) {
      const td = document.createElement('td');
      td.textContent = text;
      tr.appendChild(td);
    }

    const actions = document.createElement('td');
    actions.className = 'row';
    actions.append(actionButton('Load', () => {
      const c = selectedChallenge();
      fillForm(v, c?.authorId, c?.responsibleId, c?.authorEmail);
      $('note').value = '';
      $('formError').textContent = `Loaded v${v.version}. Edit it and save to make a new version.`;
    }));
    if (isAdmin() && v.state === 'pending') {
      actions.append(
        actionButton('Accept', () => decideVersion(challengeId, v.version, 'accept')),
        actionButton('Reject', () => decideVersion(challengeId, v.version, 'reject'), { danger: true }),
      );
    }
    tr.appendChild(actions);
    rows.appendChild(tr);
  }
  $('versionsCard').classList.remove('hidden');
}

async function decideVersion(challengeId, version, action) {
  $('versionError').textContent = '';
  try {
    await api('POST', `/api/challenges/${challengeId}/versions/${version}/${action}`);
    await loadChallenges();
    select(challengeId);
  } catch (err) {
    $('versionError').textContent = err.message;
  }
}

// ----- QR -----

function showQr(published) {
  if (!published) {
    $('qrCard').classList.add('hidden');
    return;
  }
  const url = `${liveUrl}?c=${encodeURIComponent(selectedId)}`;
  $('qrCard').classList.remove('hidden');
  $('liveLink').href = url;
  $('liveLink').textContent = url;
  if (window.QRCode) {
    QRCode.toCanvas($('qrCanvas'), url, { width: 220, margin: 1 }, (err) => {
      if (!err) $('qrDownload').href = $('qrCanvas').toDataURL('image/png');
    });
  } else {
    $('liveLink').insertAdjacentText('afterend', ' (QR library failed to load: check internet access)');
  }
}

// ----- users (admins only) -----

function userCell(content) {
  const td = document.createElement('td');
  td.append(content);
  return td;
}

function actionButton(label, onClick, { danger = false, disabled = false } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  if (danger) btn.className = 'danger';
  btn.disabled = disabled;
  btn.addEventListener('click', onClick);
  return btn;
}

async function userAction(fn) {
  $('userError').textContent = '';
  try {
    await fn();
    await refreshUsers();
  } catch (err) {
    $('userError').textContent = err.message;
  }
}

async function refreshUsers() {
  users = await api('GET', '/api/admin/users');
  const rows = $('userRows');
  rows.replaceChildren();
  for (const u of users) {
    const self = u.id === me.id;

    const roleSelect = document.createElement('select');
    for (const role of Object.keys(ROLE_LABELS)) {
      const option = new Option(ROLE_LABELS[role], role);
      option.selected = role === u.role;
      roleSelect.add(option);
    }
    roleSelect.disabled = self;
    roleSelect.addEventListener('change', () => userAction(() =>
      api('PUT', `/api/admin/users/${u.id}`, { role: roleSelect.value })));

    const actions = document.createElement('td');
    actions.className = 'row';
    actions.append(
      actionButton('Set password', () => {
        const password = prompt(`New password for ${u.email} (at least 4 characters):`);
        if (password) userAction(() => api('PUT', `/api/admin/users/${u.id}`, { password }));
      }, { disabled: self }),
      actionButton('Delete', () => {
        if (confirm(`Delete ${u.email}? Challenges they authored stay, but without an author. A responsible person must be reassigned first.`)) {
          userAction(() => api('DELETE', `/api/admin/users/${u.id}`));
        }
      }, { danger: true, disabled: self }),
    );

    const tr = document.createElement('tr');
    tr.append(
      userCell(self ? `${u.email} (you)` : u.email),
      userCell(roleSelect),
      actions,
    );
    rows.appendChild(tr);
  }
}

// ----- events -----

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('loginError').textContent = '';
  try {
    await api('POST', '/api/login', { email: $('email').value, password: $('password').value });
    $('password').value = '';
    await start();
  } catch (err) {
    $('loginError').textContent = err.message;
  }
});

$('registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('registerError').textContent = '';
  try {
    await api('POST', '/api/register', { email: $('regEmail').value, password: $('regPassword').value });
    $('regPassword').value = '';
    await start();
  } catch (err) {
    $('registerError').textContent = err.message;
  }
});

$('logout').addEventListener('click', async () => {
  await api('POST', '/api/logout');
  showLogin();
});

$('newBtn').addEventListener('click', () => select(null));

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('formError').textContent = '';
  $('saveStatus').textContent = 'Saving…';
  try {
    const body = readForm();
    const author = $('author').value === '' ? null : Number($('author').value);
    const responsible = $('responsible').value === '' ? null : Number($('responsible').value);
    let result;
    if (selectedId) {
      result = await api('POST', `/api/challenges/${selectedId}/versions`, body);
      const c = selectedChallenge();
      if (isAdmin() && c && author !== c.authorId) {
        await api('PUT', `/api/challenges/${selectedId}/author`, { authorId: author });
      }
      if (isAdmin() && c && responsible !== c.responsibleId) {
        await api('PUT', `/api/challenges/${selectedId}/responsible`, { responsibleId: responsible });
      }
    } else {
      result = await api('POST', '/api/challenges', { ...body, authorId: isAdmin() ? author : undefined, responsibleId: responsible });
      selectedId = result.id;
    }
    const verb = result.state === 'accepted' ? `Published as v${result.version}` : `Submitted v${result.version} for review`;
    await loadChallenges();
    await select(selectedId);
    $('saveStatus').textContent = verb;
  } catch (err) {
    $('saveStatus').textContent = '';
    $('formError').textContent = err.message;
  }
});

$('deleteBtn').addEventListener('click', async () => {
  if (!selectedId || !confirm('Delete this challenge and all its versions? Attempt stats stay in the database.')) return;
  try {
    await api('DELETE', `/api/challenges/${selectedId}`);
    selectedId = null;
    await loadChallenges();
    await select(null);
  } catch (err) {
    $('formError').textContent = err.message;
  }
});

$('userForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('userError').textContent = '';
  try {
    await api('POST', '/api/admin/users', {
      email: $('newEmail').value,
      password: $('newPassword').value,
      role: $('newRole').value,
    });
    e.target.reset();
    await refreshUsers();
  } catch (err) {
    $('userError').textContent = err.message;
  }
});

// ----- boot -----

async function start() {
  const session = await api('GET', '/api/admin/session');
  if (!session.authed) return showLogin();
  me = session.user;
  liveUrl = (await api('GET', '/api/config')).liveUrl;
  await loadChallenges();

  // Regular users without any challenge see the in-progress notice instead of the editor.
  if (!isAdmin() && challenges.length === 0) return showWaiting();

  users = isAdmin() ? await api('GET', '/api/admin/users') : [me];
  responsibleUsers = await api('GET', '/api/responsible');
  showEditor();
  if (isAdmin()) {
    $('usersCard').classList.remove('hidden');
    await refreshUsers();
  }
  await select(null);
}

start();
