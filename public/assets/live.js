'use strict';

// Player flow: start (LOS) -> running stopwatch with hints -> STOPP -> feedback -> done.
// The in-progress run is kept in localStorage so a refresh or accidental lock doesn't lose the timer.

const $ = (id) => document.getElementById(id);
const RUN_KEY = 'escapeai-run';
const SECTIONS = ['pick', 'intro', 'running', 'rate', 'done'];
const RATING_FIELDS = ['enjoyment', 'clarity', 'difficulty', 'keep'];

let challenges = [];
let challenge = null;
let run = null; // { id, challengeId, clientStart, stage: 'running' | 'rate', elapsedMs, hints: [{ level, text }] }
let answers = {}; // feedback answers so far, keyed by RATING_FIELDS
let tick = null;

function show(name) {
  for (const s of SECTIONS) $(s).classList.toggle('hidden', s !== name);
  window.scrollTo(0, 0);
}

function fmt(ms) {
  const totalTenths = Math.floor(ms / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${tenths}`;
}

function saveRun() {
  if (run) localStorage.setItem(RUN_KEY, JSON.stringify(run));
  else localStorage.removeItem(RUN_KEY);
}

function loadRun() {
  try {
    return JSON.parse(localStorage.getItem(RUN_KEY));
  } catch {
    return null;
  }
}

// ----- views -----

function showPick() {
  const box = $('pickList');
  box.replaceChildren();
  for (const c of challenges) {
    const a = document.createElement('a');
    a.className = 'btn';
    a.style.cssText = 'display:block;margin-bottom:0.6rem;text-align:left;';
    a.href = `?c=${encodeURIComponent(c.id)}`;
    a.textContent = c.title;
    box.append(a);
  }
  if (!challenges.length) box.textContent = 'Noch keine Aufgaben verfügbar.';
  show('pick');
}

function showIntro() {
  $('introTitle').textContent = challenge.title;
  $('introError').textContent = '';
  $('goBtn').disabled = false;
  show('intro');
}

function showRunning() {
  $('runTitle').textContent = challenge.title;
  renderHints();
  $('stopBtn').disabled = false;
  show('running');
  startClock();
}

function startClock() {
  stopClock();
  const update = () => { $('clock').textContent = fmt(Date.now() - run.clientStart); };
  update();
  tick = setInterval(update, 100);
}

function stopClock() {
  clearInterval(tick);
  tick = null;
}

function renderHints() {
  const total = challenge.hintCount;
  const used = run.hints;
  $('runHints').replaceChildren(...used.map((h) => {
    const li = document.createElement('li');
    li.textContent = h.text;
    return li;
  }));
  const allUsed = used.length >= total;
  $('hintBtn').classList.toggle('hidden', total === 0);
  $('hintBtn').disabled = allUsed;
  $('hintBtn').textContent = allUsed ? 'Keine Hinweise mehr' : 'Hinweis anfordern';
  $('hintInfo').textContent = `${used.length} von ${total} Hinweisen verwendet`;
}

// Hints unlock one at a time, in order. The server records each reveal on the run.
async function takeHint() {
  $('hintBtn').disabled = true;
  try {
    const hint = await post(`/api/attempts/${run.id}/hints`, { level: run.hints.length + 1 });
    run.hints.push({ level: hint.level, text: hint.text });
    saveRun();
  } catch (err) {
    alert(`Hinweis konnte nicht geladen werden: ${err.message}`);
  }
  renderHints();
}

function showRate() {
  stopClock();
  answers = {};
  document.querySelectorAll('#rateForm .rate-grid button').forEach((b) => b.classList.remove('selected'));
  $('comment').value = '';
  $('rateError').textContent = '';
  $('rateTime').textContent = fmt(run.elapsedMs);
  updateSubmit();
  show('rate');
}

function updateSubmit() {
  $('submitRating').disabled = !RATING_FIELDS.every((f) => answers[f] !== undefined);
}

// ----- actions -----

async function post(path, body) {
  const res = await fetch(path, {
    method: 'POST',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Anfrage fehlgeschlagen (${res.status})`);
  return data;
}

async function go() {
  $('goBtn').disabled = true;
  try {
    const started = await post('/api/attempts', { challengeId: challenge.id });
    run = { id: started.id, challengeId: challenge.id, clientStart: Date.now(), stage: 'running', elapsedMs: null, hints: [] };
    saveRun();
    showRunning();
  } catch (err) {
    $('introError').textContent = `Start fehlgeschlagen: ${err.message}`;
    $('goBtn').disabled = false;
  }
}

async function stop() {
  $('stopBtn').disabled = true;
  const elapsedMs = Date.now() - run.clientStart;
  try {
    await post(`/api/attempts/${run.id}/stop`);
    run.stage = 'rate';
    run.elapsedMs = elapsedMs;
    saveRun();
    showRate();
  } catch (err) {
    // Timer keeps running; pressing STOPP again retries.
    $('stopBtn').disabled = false;
    alert(`Die Zeit konnte nicht gestoppt werden (${err.message}). Bitte nochmals auf STOPP drücken.`);
  }
}

async function submitRating(e) {
  e.preventDefault();
  if (!RATING_FIELDS.every((f) => answers[f] !== undefined)) return;
  $('submitRating').disabled = true;
  try {
    await post(`/api/attempts/${run.id}/rating`, { ...answers, comment: $('comment').value });
  } catch (err) {
    // 409 "Already rated" means an earlier submit went through; treat as success.
    if (!/Already rated|Bereits bewertet/.test(err.message)) {
      $('rateError').textContent = `Speichern fehlgeschlagen: ${err.message}`;
      updateSubmit();
      return;
    }
  }
  run = null;
  saveRun();
  show('done');
}

// ----- events -----

$('goBtn').addEventListener('click', go);
$('stopBtn').addEventListener('click', stop);
$('hintBtn').addEventListener('click', takeHint);
$('rateForm').addEventListener('submit', submitRating);

// Each question is a group of buttons; a click stores its answer. Values come from data-value:
// numbers for the scales, text for the choices, and "true" / "false" for the keep question.
document.querySelectorAll('#rateForm .rate-grid').forEach((group) => {
  group.querySelectorAll('button').forEach((btn) => {
    btn.addEventListener('click', () => {
      const field = group.dataset.field;
      const raw = btn.dataset.value;
      if (field === 'keep') answers[field] = raw === 'true';
      else if (field === 'difficulty') answers[field] = raw;
      else answers[field] = Number(raw);
      group.querySelectorAll('button').forEach((b) => b.classList.toggle('selected', b === btn));
      updateSubmit();
    });
  });
});

$('againBtn').addEventListener('click', () => {
  if (challenges.length && challenge) showIntro();
  else showPick();
});

// ----- boot -----

async function boot() {
  const res = await fetch('/api/challenges');
  if (!res.ok) throw new Error(`Server antwortet ${res.status} für /api/challenges`);
  challenges = await res.json();
  const requestedId = new URLSearchParams(location.search).get('c');

  // A run in progress takes priority so a refresh resumes the timer.
  const saved = loadRun();
  if (saved) {
    const savedChallenge = challenges.find((c) => c.id === saved.challengeId);
    if (savedChallenge) {
      challenge = savedChallenge;
      run = saved;
      return saved.stage === 'rate' ? showRate() : showRunning();
    }
    run = null;
    saveRun();
  }

  challenge = challenges.find((c) => c.id === requestedId) ?? null;
  if (challenge) showIntro();
  else showPick();
}

boot().catch((err) => {
  $('pickList').textContent = `Aufgaben konnten nicht geladen werden: ${err.message}. Bitte diese Seite über den EscapeAI-Server öffnen, nicht über eine statische Datei.`;
  show('pick');
});
