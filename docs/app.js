// Widescreen Time Code: the timer, the digital half, the marks and the keys.
// The time is never counted up tick by tick: it is worked out from the computer's clock
// (when START was pressed + what was counted before). So it never drifts, the output window
// always agrees, and if the app is closed or crashes in the middle of a show it opens again
// with the clock still running at the right time.
import { Dial, COLORS } from './dial.js';

const $ = (id) => document.getElementById(id);
const OUTPUT = new URLSearchParams(location.search).get('view') === 'output';
const API = window.wsTC || null; // Electron bridge (preload.js); null in a plain browser
const KEY = 'widescreen-timecode-state';
const DEFAULT = { mode: 'up', running: false, startedAt: 0, acc: 0, target: 30 * 60000, fps: 25, eventName: '', marks: [], firstStart: 0 };
const MARK_COLORS = [COLORS.red, COLORS.lime, COLORS.blue];

let S = load();

function load() {
  // the app keeps the state in a file (main.js, written at once on every change); the browser
  // preview, and copies that were last closed by version 1.1.0, have it in localStorage
  let saved = null;
  try { saved = API && API.loadState ? API.loadState() : null; } catch { saved = null; }
  if (!saved || typeof saved !== 'object') {
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { saved = null; }
  }
  const s = { ...DEFAULT, ...(saved && typeof saved === 'object' ? saved : {}) };
  // never trust a damaged file: anything odd falls back to a clean, stopped clock
  const num = (v) => Number.isFinite(v) && v >= 0;
  if (!['up', 'down'].includes(s.mode) || !num(s.acc) || !num(s.startedAt) || !num(s.target) || ![24, 25, 30].includes(s.fps)
    || !Array.isArray(s.marks) || (s.running && !s.startedAt)) return { ...DEFAULT };
  if (typeof s.eventName !== 'string') s.eventName = '';
  return s;
}

// ------------------------------------------------------------------------------- sync
const bc = API ? null : new BroadcastChannel('widescreen-timecode');
function publish() {
  if (OUTPUT) return;
  localStorage.setItem(KEY, JSON.stringify(S));
  const copy = JSON.parse(JSON.stringify(S));
  if (API) API.sendState(copy); else bc.postMessage(copy);
}
if (OUTPUT) {
  const take = (s) => { S = { ...DEFAULT, ...s }; refresh(); };
  if (API) API.onState(take); else bc.onmessage = (e) => take(e.data);
} else if (bc) {
  bc.onmessage = () => {};
}

// ------------------------------------------------------------------------------- time
const elapsed = () => S.acc + (S.running ? Date.now() - S.startedAt : 0);

function shown() {
  const e = elapsed();
  if (S.mode === 'up') return { ms: e, alert: '', progress: null };
  const rem = S.target - e;
  const warnAt = Math.min(5 * 60000, S.target * 0.2);
  return {
    ms: Math.abs(rem),
    over: rem < 0,
    rem,
    alert: rem < 0 ? 'over' : rem <= warnAt ? 'warn' : '',
    progress: S.target > 0 ? Math.max(0, rem) / S.target : 0,
  };
}

const pad = (n) => String(n).padStart(2, '0');
const clock = (epoch) => { const d = new Date(epoch); return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
const hms = (ms) => {
  const s = Math.floor(ms / 1000);
  return `${pad(Math.floor(s / 3600) % 100)}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`;
};

// ------------------------------------------------------------------------------- rolling digits
class Roller {
  constructor(el, anim) {
    this.anim = anim;
    el.classList.toggle('anim', anim);
    this.strip = document.createElement('div');
    this.strip.className = 'strip';
    this.a = document.createElement('span');
    this.b = document.createElement('span');
    this.a.textContent = '0';
    this.strip.append(this.a, this.b);
    el.append(this.strip);
    this.v = 0;
    this.timer = null;
  }
  set(v, instant = false) {
    if (v === this.v) return false;
    this.v = v;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; this.a.textContent = this.b.textContent; this.snap(); }
    if (!this.anim || instant) { this.a.textContent = v; this.snap(); return true; }
    this.b.textContent = v;
    this.strip.style.transform = 'translateY(-1.08em)';
    this.timer = setTimeout(() => { this.a.textContent = v; this.snap(); this.timer = null; }, 450);
    return true;
  }
  snap() {
    const s = this.strip.style;
    s.transition = 'none';
    s.transform = 'translateY(0)';
    void this.strip.offsetHeight;
    s.transition = '';
  }
}

const groups = {};
for (const name of ['hh', 'mm', 'ss', 'ff']) {
  const el = document.querySelector(`.grp.${name}`);
  const ds = el.querySelectorAll('.d');
  groups[name] = { el, d: [...ds].map((d) => new Roller(d, name !== 'ff')) };
}
let lastShown = { hh: -1, mm: -1, ss: -1 };
let instantNext = true;

function setGroup(name, value) {
  const g = groups[name];
  const tens = Math.floor(value / 10) % 10;
  const ones = value % 10;
  const changed = g.d[0].set(tens, instantNext) | g.d[1].set(ones, instantNext);
  if (changed && name !== 'ff' && !instantNext && lastShown[name] !== value) {
    g.el.classList.remove('pop'); void g.el.offsetWidth; g.el.classList.add('pop');
  }
  lastShown[name] = value;
}

// ------------------------------------------------------------------------------- actions
const dial = new Dial($('dial'));

function start() {
  if (S.running) return;
  if (S.mode === 'down' && S.target <= 0) { toast('Set the countdown time first'); return; }
  S.running = true;
  S.startedAt = Date.now();
  if (!S.firstStart) S.firstStart = S.startedAt;
  dial.pulse('#ffffff', 1.4);
  publish(); refresh();
}
function pause() {
  if (!S.running) return;
  S.acc = elapsed();
  S.running = false;
  publish(); refresh();
}
const toggle = () => (S.running ? pause() : start());
function reset() {
  S.running = false; S.acc = 0; S.startedAt = 0; S.firstStart = 0; S.marks = [];
  instantNext = true;
  dial.pulse(COLORS.red, 1.2);
  publish(); refresh(); renderMarks();
  toast('Reset to zero');
}
function mark() {
  const t = elapsed();
  if (!S.running && t === 0) { toast('Start the clock first'); return; }
  const n = S.marks.length;
  S.marks.push({ t, at: Date.now(), name: `Mark ${n + 1}` });
  dial.pulse(MARK_COLORS[n % 3], 1.2);
  publish(); renderMarks(true); refresh();
}

// hold to reset (button or R key), so a show is never reset by one stray press
let holdTimer = null;
function holdStart() {
  if (holdTimer) return;
  $('btn-reset').classList.add('holding');
  holdTimer = setTimeout(() => { holdTimer = null; $('btn-reset').classList.remove('holding'); reset(); }, 1000);
}
function holdCancel() {
  if (!holdTimer) return;
  clearTimeout(holdTimer); holdTimer = null;
  $('btn-reset').classList.remove('holding');
  toast('Hold RESET for one second');
}

function fullscreen() {
  if (API) API.fullscreen();
  else if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
}
function output() {
  if (API) API.toggleOutput();
  else window.open('index.html?view=output', 'widescreen-tc-output', 'width=1100,height=620');
}

// ------------------------------------------------------------------------------- marks
function renderMarks(scroll) {
  const list = $('marks-list');
  list.textContent = '';
  S.marks.forEach((m, i) => {
    const prev = i ? S.marks[i - 1].t : 0;
    const el = document.createElement('div');
    el.className = 'mk';
    el.style.setProperty('--c', MARK_COLORS[i % 3]);
    if (!scroll || i !== S.marks.length - 1) el.style.animation = 'none';
    const name = document.createElement('input');
    name.value = m.name;
    name.spellcheck = false;
    name.maxLength = 40;
    name.addEventListener('input', () => { m.name = name.value; publish(); });
    const t = document.createElement('div');
    t.className = 't';
    t.innerHTML = `<b>${hms(m.t)}</b><span>+${hms(m.t - prev)}</span>`;
    const x = document.createElement('button');
    x.className = 'x'; x.textContent = '×'; x.title = 'Remove this mark';
    x.addEventListener('click', () => { S.marks.splice(i, 1); publish(); renderMarks(); refresh(); });
    el.append(name, t, x);
    list.append(el);
  });
  if (scroll) list.scrollLeft = list.scrollWidth;
}

// ------------------------------------------------------------------------------- static parts
function refresh() {
  const state = S.running ? 'running' : elapsed() > 0 ? 'paused' : 'ready';
  document.body.dataset.state = state;
  document.body.dataset.mode = S.mode;
  $('go-label').textContent = S.running ? 'PAUSE' : state === 'paused' ? 'CONTINUE' : 'START';
  document.querySelectorAll('#mode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === S.mode));
  $('fps').value = String(S.fps);
  if (document.activeElement !== $('event-name')) $('event-name').value = S.eventName;
  if (!['t-h', 't-m', 't-s'].includes(document.activeElement?.id)) {
    const s = Math.round(S.target / 1000);
    $('t-h').value = Math.floor(s / 3600); $('t-m').value = Math.floor(s / 60) % 60; $('t-s').value = s % 60;
  }
  $('i-start').textContent = S.firstStart ? clock(S.firstStart) : '--:--:--';
  webWakeLock(S.running && !OUTPUT);
}

// web version: ask the browser to keep the screen on while the clock runs
// (the desktop app does this itself, in main.js)
let wake = null;
function webWakeLock(on) {
  if (API || !('wakeLock' in navigator)) return;
  if (on && !wake) {
    wake = 'asking';
    navigator.wakeLock.request('screen').then((w) => {
      wake = w;
      w.addEventListener('release', () => { if (wake === w) wake = null; });
      if (!S.running) { w.release(); wake = null; }
    }).catch(() => { wake = null; });
  } else if (!on && wake && wake !== 'asking') { wake.release().catch(() => {}); wake = null; }
}
// the browser drops the lock when the tab is hidden: take it again when it comes back
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') webWakeLock(S.running && !OUTPUT); });

// ------------------------------------------------------------------------------- frame loop
let lastInfo = 0;
let lastMinute = null;
function frame() {
  const v = shown();
  const ms = v.ms;
  const totalS = Math.floor(ms / 1000);
  setGroup('hh', Math.floor(totalS / 3600) % 100);
  setGroup('mm', Math.floor(totalS / 60) % 60);
  setGroup('ss', totalS % 60);
  setGroup('ff', Math.floor(((ms % 1000) * S.fps) / 1000));
  instantNext = false;

  document.body.dataset.alert = v.alert;
  $('tc').classList.toggle('blink', S.running && ms % 1000 >= 500);
  $('sign').textContent = v.over ? '+' : '';

  const minute = Math.floor(elapsed() / 60000);
  if (lastMinute !== null && minute > lastMinute && S.running) dial.pulse(COLORS.lime, 1);
  lastMinute = minute;

  if (S.mode === 'down') $('bar-fill').style.width = `${(1 - v.progress) * 100}%`;

  const now = Date.now();
  if (now - lastInfo > 200) {
    lastInfo = now;
    $('i-now').textContent = clock(now);
    if (S.mode === 'down') {
      $('i-third-l').textContent = v.over ? 'OVERTIME' : 'ENDS AT';
      $('i-third-v').textContent = v.over ? `+${hms(ms)}` : S.running ? clock(now + v.rem) : '--:--:--';
    } else {
      $('i-third-l').textContent = 'MARKS';
      $('i-third-v').textContent = String(S.marks.length);
    }
  }

  dial.draw({ ms, running: S.running, fps: S.fps, alert: v.alert, progress: v.progress });
  window.__ws.frames++;
  requestAnimationFrame(frame);
}

// ------------------------------------------------------------------------------- toast
let toastTimer = null;
function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1600);
}

// ------------------------------------------------------------------------------- wiring
if (API) document.body.classList.add(API.platform === 'darwin' ? 'mac' : 'win');
if (OUTPUT) {
  document.body.classList.add('output');
  $('event-name').readOnly = true;
  addEventListener('keydown', (e) => {
    if (e.code === 'KeyF' || e.code === 'F11') { e.preventDefault(); fullscreen(); }
    if (e.code === 'Escape' && API) API.closeMe();
  });
} else {
  // buttons never keep the focus, so SPACE always means start / pause
  document.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });

  $('btn-go').addEventListener('click', toggle);
  $('btn-mark').addEventListener('click', mark);
  const rb = $('btn-reset');
  rb.addEventListener('pointerdown', holdStart);
  rb.addEventListener('pointerup', holdCancel);
  rb.addEventListener('pointerleave', holdCancel);
  $('btn-full').addEventListener('click', fullscreen);
  $('btn-output').addEventListener('click', output);
  if (API) API.onOutputOpen((open) => $('btn-output').classList.toggle('on', open));

  document.querySelectorAll('#mode button').forEach((b) => b.addEventListener('click', () => {
    if (S.mode === b.dataset.mode) return;
    // switching in the middle of a show would change what everybody sees: pause first
    if (S.running) { toast('Pause the clock first to switch between COUNT UP and COUNTDOWN'); return; }
    S.mode = b.dataset.mode;
    instantNext = true;
    publish(); refresh();
  }));
  $('fps').addEventListener('change', () => { S.fps = Number($('fps').value); $('fps').blur(); publish(); refresh(); });
  $('event-name').addEventListener('input', () => { S.eventName = $('event-name').value; publish(); });
  for (const id of ['t-h', 't-m', 't-s']) {
    $(id).addEventListener('input', () => {
      const h = clampInt($('t-h').value, 99); const m = clampInt($('t-m').value, 59); const s = clampInt($('t-s').value, 59);
      S.target = ((h * 60 + m) * 60 + s) * 1000;
      publish();
    });
    $(id).addEventListener('blur', refresh);
  }

  addEventListener('keydown', (e) => {
    if (e.target.matches('input, select')) {
      if (e.key === 'Enter' || e.key === 'Escape') { e.target.blur(); return; }
      // SPACE means nothing in a number box or the FPS list, so there it still starts / pauses.
      // Only the name boxes (event name, mark names) take a space as a letter.
      if (e.code === 'Space' && !e.target.matches('input[type=text], input:not([type])')) {
        e.preventDefault(); e.target.blur();
        if (!e.repeat) toggle();
      }
      return;
    }
    switch (e.code) {
      case 'Space': e.preventDefault(); if (!e.repeat) toggle(); break;
      case 'KeyM': case 'KeyL': if (!e.repeat) mark(); break;
      case 'KeyR': if (!e.repeat) holdStart(); break;
      case 'KeyF': case 'F11': e.preventDefault(); fullscreen(); break;
      case 'KeyO': output(); break;
      default:
    }
  });
  addEventListener('keyup', (e) => { if (e.code === 'KeyR') holdCancel(); });
  addEventListener('blur', () => { if (holdTimer) holdCancel(); });

  // the output window opened in a browser asks for the state once
  publish();
}

// ------------------------------------------------------------------------------- updates
// The green UPDATE button appears when a new version is downloaded and checked. Pressing it
// restarts the app; the clock keeps its time, because the state is saved and the time is worked
// out from the computer clock.
function setupUpdates() {
  const u = API && API.update;
  if (!u || OUTPUT) return;
  const btn = $('btn-update');
  const ver = $('ver');
  let info = null;
  const pct = (p) => `${Math.round((p || 0) * 100)}%`;
  function show(s) {
    if (!s) return;
    info = { ...info, ...s };
    ver.hidden = false;
    ver.textContent = info.status === 'downloading' ? `v${info.current} · downloading ${pct(info.progress)}` : `v${info.current}`;
    ver.title = info.status === 'off' ? 'Updates are off in this copy'
      : info.status === 'error' ? `Could not look for updates: ${info.error}. Click to try again.`
        : 'Click to look for a new version';
    if (info.ready) {
      btn.hidden = false; btn.textContent = 'UPDATE'; btn.classList.remove('manual');
      btn.title = `Version ${info.ready} is ready. Click to restart with it (the clock keeps its time).${info.readyNotes && info.readyNotes.length ? `\n\n${info.readyNotes.join('\n')}` : ''}`;
    } else if (info.status === 'manual') {
      btn.hidden = false; btn.textContent = 'NEW VERSION'; btn.classList.add('manual');
      btn.title = `Version ${info.latest} has to be installed once by hand. Click to open the download page.`;
    } else btn.hidden = true;
    if (info.updated) {
      toast(`Updated to version ${info.current}`);
      u.seen();
      info.updated = null;
    }
  }
  btn.addEventListener('click', () => {
    if (info && info.ready) {
      // never in the middle of a show: the screen would go blank for a few seconds
      if (S.running) { toast('The clock is running: update after the show (pause it first)'); return; }
      publish(); u.restart();
    } else u.page();
  });
  ver.addEventListener('click', async () => {
    if (info && info.status === 'off') { toast('Updates are off in this copy'); return; }
    ver.textContent = 'checking…';
    const s = await u.check();
    show(s);
    if (!s) return;
    toast(s.ready ? `Version ${s.ready} is ready: press UPDATE`
      : s.status === 'manual' ? `Version ${s.latest} is out: press NEW VERSION`
        : s.status === 'error' ? 'Could not reach the download page (no internet?)'
          : 'This is the newest version');
  });
  u.onState(show);
  u.get().then(show);
  API.ready();
}

function clampInt(v, max) { const n = Math.floor(Number(v) || 0); return Math.max(0, Math.min(max, n)); }

// web version: keep a copy for use without internet (not in the desktop app, which has its own files)
if (!API && /^https?:$/.test(location.protocol) && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

window.__ws = { ready: false, frames: 0 };
refresh();
renderMarks();
setupUpdates();
window.__ws.ready = true;
requestAnimationFrame(frame);
