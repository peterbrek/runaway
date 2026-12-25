// Runaway – pick a route (Google Drive folder or a file), connect the treadmill, run it on the map with the
// incline following the route; runs go to the user's Google Sheet.
import { parseGpx, buildRoute, fillElevation, smoothElevation, posAt, gradeAt, nextClimb } from './route.js?v=my31srz3';
import { Treadmill, DemoTreadmill, MAX_INCLINE, MAX_SPEED, errText } from './treadmill.js?v=my31srz3';
import { Cloud } from './cloud.js?v=my31srz3';
import { evaluate, routeResult, medalSvg, SECTIONS, PR_LABELS, prValue, dateTxt, thousands } from './badges.js?v=my31srz3';
import { Reward, medalOfTheDay } from './reward.js?v=my31srz3';
import { HeartRate, DemoHeartRate, zoneBounds, zoneOf, ZONE_COLOURS, ZONE_NAMES } from './hr.js?v=my31srz3';

const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
// the demo's clock can run faster; it can be changed in the demo panel
let TIME_SCALE = DEMO ? Math.max(1, Number(params.get('x') || 1)) : 1;
const $ = id => document.getElementById(id);
// The demo keeps its own storage, so a simulated run never reaches the real run log.
const PREFIX = DEMO ? 'runaway.demo.' : 'runaway.';
const store = {
  get(k, d) { try { const v = localStorage.getItem(PREFIX + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(PREFIX + k); } catch (e) {} },
};
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- formatting ----------
const num = (v, d = 1) => v.toFixed(d).replace('.', ',');
const clock = s => { s = Math.max(0, Math.floor(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
const paceStr = secPerKm => { if (!isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '–'; const s = Math.round(secPerKm); return Math.floor(s / 60) + "'" + String(s % 60).padStart(2, '0') + '"'; };
const kmStr = m => num(m / 1000, 2);

// ---------- log ----------
const logLines = [];
const t0 = Date.now();
function log(msg) {
  const t = (Date.now() - t0) / 1000;
  logLines.push(clock(t) + '  ' + msg);
  if (logLines.length > 1200) logLines.splice(0, logLines.length - 1200);
  if (!$('logSheet').classList.contains('hidden')) $('logText').textContent = logLines.join('\n');
}

// ---------- state ----------
const tm = DEMO ? new DemoTreadmill(log, { speed: Number(params.get('speed') || 10.5), running: params.has('running') }) : new Treadmill(log);
let route = null, routeSrc = store.get('routeSrc', null);
let mode = store.get('mode', 100);
let machine = { speed: 0, incline: 0, at: 0 };
let run = null;          // the run in progress
let lastCmdAt = 0;       // when the app last sent a speed itself (a change after that is the runner's own)
let lastInclCmdAt = 0;   // the same for the incline
let ghost = null, ghostMarker = null, cool = null, banner = null;
let freeSaved;           // the chosen route, kept aside while a run without a route is on
// settings: zone hold, warm-up and cool-down
// kind: the last chosen program. walk = free walk (never faster than walkCap, the incline does the work), run = free run
const CFG_DEFAULT = { maxHr: 177, zone: 2, kind: 'run', runSpeed: 8.5, cap: MAX_SPEED, walkSpeed: 5, walkCap: 6.5,
  warm: 5, warmSpeed: 6, warmWalk: 4, cool: 3, coolSpeed: 5, coolWalk: 4 };
const cfgSaved = store.get('cfg', {});
let cfg = { ...CFG_DEFAULT, ...cfgSaved };
// settings from before the free walk: no old speed cap, and every program has a warm-up and a cool-down
if (cfgSaved.walkSpeed === undefined) cfg.cap = MAX_SPEED;
if (!cfg.warm) cfg.warm = 5;
if (!cfg.cool) cfg.cool = 3;
['zoneBy', 'inclCap', 'warmOn', 'coolOn', 'lastZone'].forEach(k => delete cfg[k]);
const zn = z => ZONE_NAMES[z] || '';
const MIN_ZONE_SPEED = 5, MIN_WALK_SPEED = 3.5;   // the zone hold never goes slower than this
const hr = DEMO ? new DemoHeartRate(log, store, () => machine, TIME_SCALE, Number(params.get('hr') || 0)) : new HeartRate(log, store);

function show(id) {
  ['home', 'routes', 'run', 'done', 'badges', 'settings'].forEach(s => $(s).classList.toggle('hidden', s !== id));
  document.body.classList.toggle('running', id === 'run');
  // a new screen starts at its top, but 1 px down if the page was scrolled, so a hidden browser bar stays hidden
  if (id !== 'run') { const y = window.scrollY > 0 ? 1 : 0; requestAnimationFrame(() => window.scrollTo(0, y)); }
  if (id === 'run' && map) setTimeout(() => map.invalidateSize(), 50);
  if ((id === 'home' || id === 'settings') && updatePending) setTimeout(() => checkUpdate('vissza a kezdőlapra'), 400);
}

// ================= ALWAYS THE NEWEST VERSION =================
// version.json holds the latest release (tools/kiadas.mjs writes it); the page knows its own from the meta tag.
// At start-up (before connecting) and after a minute in the background the app compares the two, and if a newer
// release is up it reloads with it. Never during a run, a cool-down or on the finish screen: then it waits for home.
const BUILD = (document.querySelector('meta[name="runaway-build"]') || {}).content || '';
let updatePending = null, hiddenAt = 0;
async function newestBuild() {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 3000);
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store', signal: ctl.signal });
    if (!r.ok) return null;
    const j = await r.json(); return j && j.v ? String(j.v) : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
const canReload = () => !run && !cool && ($('home').classList.contains('hidden') === false || $('settings').classList.contains('hidden') === false);
async function checkUpdate(why) {
  if (!BUILD || BUILD === 'dev') return false;
  const v = await newestBuild();
  if (!v || v === BUILD) { updatePending = null; return false; }
  let tried = null; try { tried = sessionStorage.getItem('rwUpdTo'); } catch (e) { }
  if (tried === v) return false; // already tried once: no reload loop if the server is still catching up
  if (!canReload()) { if (updatePending !== v) log('Új változat van fent (' + v + '), a futás után tölti be'); updatePending = v; return false; }
  log('Új változat (' + why + '): ' + BUILD + ' → ' + v + ', újratöltés');
  try { sessionStorage.setItem('rwUpdTo', v); } catch (e) { }
  const u = new URL(location.href); u.searchParams.set('u', v); // a new address, so no cache can serve the old page
  location.replace(u.toString());
  return true;
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (hiddenAt && Date.now() - hiddenAt > 60000) checkUpdate('visszatérés a háttérből');
});

// ================= HOME: a start wizard =================
// before the wizard (w1): the treadmill connects by itself; the home shows w1 whenever it is not connected.
// The wizard: w2 free walk, free run or route (route: later), w3 the strap connects by itself; tapping a level starts with
// zone hold, the other button starts without it.
let wstep = 2, shownStep = 0, autoTried = false, freshLink = false;
function goStep(n) { wstep = n; showHomeStep(); }
function showHomeStep() {
  const n = tm.connected ? wstep : 1;
  ['w1', 'w2', 'w3'].forEach((id, i) => $(id).classList.toggle('hidden', i + 1 !== n));
  $('wDots').classList.toggle('hidden', n === 1);
  [...$('wDots').children].forEach((d, i) => d.classList.toggle('on', i < n - 1));
  if (n !== shownStep) {
    shownStep = n; const y = window.scrollY > 0 ? 1 : 0; requestAnimationFrame(() => window.scrollTo(0, y));
    if (n === 3) stepConnectHr('zónatartás lépés');
  }
  wizardUI();
}
const hrUsable = () => hr.state === 'connected' || hr.state === 'lost';
function wizardUI() {
  const on = tm.state === 'connected';
  $('zoneCard').classList.toggle('hidden', hr.state !== 'connected');   // the levels only with a strap
  document.querySelectorAll('#zoneSeg button').forEach(b => { b.disabled = !on; });
  $('btnNoZone').disabled = !on;
  renderSaveLine();
}
const pickKind = k => { cfg.kind = k; saveCfg(); goStep(3); };
$('optFree').onclick = () => pickKind('run');
$('optWalk').onclick = () => pickKind('walk');
$('w3Back').onclick = () => goStep(2);
function setConnUI() {
  const st = tm.state;
  const txt = st === 'connected' ? 'Futópad' : st === 'connecting' ? 'Csatlakozás…' : st === 'lost' ? 'Újracsatlakozás…' : 'Nincs futópad';
  $('pDot').className = 'dot ' + (st === 'connected' ? 'on' : st === 'idle' ? '' : 'warn'); $('pConn').textContent = st === 'connected' ? 'BH i.F2W' : txt;
  const nm = tm.device && tm.device.name || 'futópad';
  $('tmText').innerHTML = !tm.available ? '<b>Nincs Bluetooth</b>Ezt az oldalt a Bluefy böngészőben nyisd meg, mert csak ott van Bluetooth.'
    : st === 'connected' ? '<b>Kapcsolódva</b>' + esc(nm)
    : st === 'connecting' ? '<b>Csatlakozás…</b>'
    : st === 'lost' ? '<b>Keresem a futópadot…</b>'
    : autoTried ? '' : '<b>Csatlakozás…</b>';   // the first time: only the connect button
  $('connRing').className = 'connring' + (st === 'connected' ? ' on' : st === 'connecting' || st === 'lost' || (tm.available && !autoTried) ? ' busy' : '');
  renderTmButtons();
  $('btnGo').disabled = !(route && !route.free && st === 'connected');
  showHomeStep();
  $('homeHint').textContent = !route ? 'Válassz útvonalat az Útvonalak gombbal.' : st !== 'connected' ? 'Indulás előtt csatlakozz a futópadhoz.' : '';
  $('lostBanner').classList.toggle('hidden', !(run && !run.finished && st === 'lost'));
  if (markerEl) markerEl.classList.toggle('lost', st === 'lost');
}
async function renderTmButtons() {
  const box = $('tmBtns');
  if (tm.state === 'connected' || !tm.available) { box.innerHTML = ''; return; }
  if (tm.state !== 'idle') { box.innerHTML = ''; return; }   // waiting for the machine: nothing to tap
  if (!autoTried) { box.innerHTML = ''; return; }
  const known = await tm.knownDevice();
  if (tm.state !== 'idle') return;
  box.innerHTML = '';
  if (known) {
    const q = document.createElement('button'); q.className = 'primary wide'; q.textContent = 'Csatlakozás: ' + (known.name || 'ismert gép');
    q.onclick = () => tm.use(known, true); box.appendChild(q);
  } else {
    const b = document.createElement('button'); b.className = 'primary wide'; b.textContent = 'Csatlakozás a futópadhoz'; b.disabled = !tm.available;
    b.onclick = () => pickDevice(); box.appendChild(b);
  }
}
function pickDevice() {
  try { tm.pick().catch(e => log('Választás: ' + errText(e))); } catch (e) { log('Választás: ' + errText(e)); }
}
tm.addEventListener('state', () => { if (tm.state === 'connected') freshLink = true; setConnUI(); });
// at start-up: connect to the treadmill straight away. A known machine needs no tap; the first time, the picker opens if the
// browser allows it without a tap, else the button does it.
async function autoConnect() {
  if (!tm.available) { autoTried = true; setConnUI(); return; }
  const known = await tm.knownDevice();
  if (known) { log('Automatikus csatlakozás: ' + (known.name || 'ismert gép')); autoTried = true; tm.use(known, true); return; }
  if (!DEMO) try { await tm.pick(); }   // the demo machine has no chooser: it waits for the tap
  catch (e) { log('Automatikus választó: ' + errText(e)); }
  autoTried = true; setConnUI();
}
// the belt already moves when the link comes up (the run started on the machine): straight to the run screen
function startMidRun() {
  log('A futópad már megy (' + num(machine.speed) + ' km/h): rögtön a futás képernyő, bemelegítés nélkül');
  const kind = machine.speed <= cfg.walkCap + 0.05 ? 'walk' : 'run';
  startFreeRun({ zoneWanted: cfg.zone > 0, kindAuto: kind === 'walk' }, kind);
  if (hrUsable()) zoneOnLateStrap(); else autoConnectHr('a futás már megy');
}

// ----- heart-rate strap -----
function setHrUI() {
  const st = hr.state, on = st === 'connected';
  $('hrText').innerHTML = !hr.available ? '<b>Nincs Bluetooth</b>'
    : on ? (hr.contact ? '' : '<b>Nincs bőrkontaktus</b>')
    : st === 'connecting' ? '<b>Csatlakozás…</b>'
    : st === 'lost' ? '<b>Keresem a pulzusmérőt…</b>'
    : hrTried ? '' : '<b>Csatlakozás…</b>';
  $('hrRing').className = 'connring' + (on ? ' on' : st === 'connecting' || st === 'lost' || (hr.available && !hrTried) ? ' busy' : '');
  renderHrButtons();
  setHrLive();
}
function setHrLive() {
  const st = hr.state;
  if (st === 'connected' && hr.contact) $('hrText').innerHTML = '<b class="bpmbig">' + (hr.fresh ? hr.bpm : '–') + '<small>bpm</small></b>';
}
async function renderHrButtons() {
  const box = $('hrBtns');
  if (hr.state !== 'idle' || !hr.available || !hrTried) { box.innerHTML = ''; return; }
  const known = await hr.knownDevice();
  if (hr.state !== 'idle') return;
  box.innerHTML = '<button class="primary wide" id="btnHrConn">Csatlakozás a pulzusmérőhöz</button>';
  $('btnHrConn').onclick = () => {
    if (known) { hr.use(known, true).catch(e => log('Pulzusmérő: ' + errText(e))); return; }
    try { hr.pick().catch(e => log('Pulzusmérő választás: ' + errText(e))); } catch (e) { log('Pulzusmérő választás: ' + errText(e)); }
  };
}
// on the zone-hold step the strap connects by itself, like the treadmill: a known strap without a tap,
// the first time the picker opens if the browser allows it without a tap, else the button does it
let hrTried = false;
async function stepConnectHr(why) {
  if (hr.state !== 'idle' || !hr.available) { hrTried = true; setHrUI(); return; }
  hrTried = false; setHrUI();
  const known = await hr.knownDevice();
  if (known && hr.state === 'idle') {
    log('Pulzusmérő automatikus csatlakozás (' + why + '): ' + (known.name || 'ismert pánt'));
    hrTried = true; hr.use(known, true).catch(e => log('Pulzusmérő: ' + errText(e))); return;
  }
  if (!DEMO && hr.state === 'idle') { try { await hr.pick(); } catch (e) { log('Pulzusmérő automatikus választó: ' + errText(e)); } }
  hrTried = true; setHrUI();
}
hr.addEventListener('state', () => { setHrUI(); renderSettings(); zoneOnLateStrap(); });
// the strap we know connects without a tap: when the run started on the machine, and on the zone-hold step
async function autoConnectHr(why) {
  if (hr.state !== 'idle' || hr.manual || !hr.available) return;
  const known = await hr.knownDevice();
  if (!known || hr.state !== 'idle') return;
  log('Pulzusmérő automatikus csatlakozás (' + why + '): ' + (known.name || 'ismert pánt'));
  hr.use(known, true).catch(e => log('Pulzusmérő: ' + errText(e)));
}
// a run that started without the strap (it was already going on the machine): zone hold comes on once the strap is in
function zoneOnLateStrap() {
  if (!run || run.finished || !run.zoneWanted || run.zone || !hrUsable()) return;
  run.zone = cfg.zone; run.zoneOn = true;
  run.zDir = 0; run.zSince = run.time; run.zAdjAt = run.time;
  $('rName').textContent = route.name + ' · ' + zn(run.zone);
  log('Pulzusmérő megvan: zónatartás (' + zn(run.zone) + ') bekapcsolva');
  render();
}
hr.addEventListener('hr', () => { setHrLive(); if (run && (!run.finished || run.free)) renderHr(); });

// ----- settings: zone hold, warm-up, cool-down -----
// the speed steppers: button id → setting, lowest, highest
const SPEEDS = {
  rs: ['runSpeed', () => 4, () => cfg.cap], cap: ['cap', () => Math.max(6, cfg.runSpeed), () => MAX_SPEED],
  wk: ['walkSpeed', () => MIN_WALK_SPEED, () => cfg.walkCap], wc: ['walkCap', () => cfg.walkSpeed, () => 7.5],
  ws: ['warmSpeed', () => 3, () => 10], ww: ['warmWalk', () => 2, () => 6], cs: ['coolSpeed', () => 3, () => 10], cw: ['coolWalk', () => 2, () => 6] };
function saveCfg() { store.set('cfg', cfg); renderSettings(); }
function renderSettings() {
  const b = zoneBounds(cfg.maxHr);
  // the zone-hold step: name, colour and bpm range
  document.querySelectorAll('#zoneSeg button').forEach(x => { const z = Number(x.dataset.z); x.style.setProperty('--zc', ZONE_COLOURS[z]); });
  [2, 3, 4].forEach(z => { $('zr' + z).textContent = b[z - 1] + '–' + b[z]; });
  // the settings screen
  $('zoneList').innerHTML = [1, 2, 3, 4, 5].map(z => `<div class="zrow"><i style="background:${ZONE_COLOURS[z]}"></i><span style="color:#fff">${zn(z)}</span><em>${b[z - 1]}–${b[z]}</em></div>`).join('');
  $('maxVal').textContent = cfg.maxHr;
  document.querySelectorAll('#warmSeg button').forEach(x => x.classList.toggle('on', Number(x.dataset.v) === cfg.warm));
  document.querySelectorAll('#coolSeg button').forEach(x => x.classList.toggle('on', Number(x.dataset.v) === cfg.cool));
  Object.entries(SPEEDS).forEach(([id, [key]]) => { $(id + 'Val').textContent = num(cfg[key]); });
  if (typeof wizardUI === 'function' && $('wDots')) wizardUI();
}
const clampStep = (v, d, lo, hi) => Math.round(Math.max(lo, Math.min(hi, v + d)) * 10) / 10;
// the settings screen: from the gear on the home screen and from the steps
function openSettings() { show('settings'); renderSettings(); }
$('btnSettings').onclick = openSettings;
$('btnSettingsBack').onclick = () => show('home');
document.querySelectorAll('#warmSeg button').forEach(b => b.onclick = () => { cfg.warm = Number(b.dataset.v); saveCfg(); });
document.querySelectorAll('#coolSeg button').forEach(b => b.onclick = () => { cfg.cool = Number(b.dataset.v); saveCfg(); });
$('maxDn').onclick = () => { cfg.maxHr = clampStep(cfg.maxHr, -1, 130, 220); saveCfg(); };
$('maxUp').onclick = () => { cfg.maxHr = clampStep(cfg.maxHr, 1, 130, 220); saveCfg(); };
Object.entries(SPEEDS).forEach(([id, [key, lo, hi]]) => {
  $(id + 'Dn').onclick = () => { cfg[key] = clampStep(cfg[key], -0.5, lo(), hi()); saveCfg(); };
  $(id + 'Up').onclick = () => { cfg[key] = clampStep(cfg[key], 0.5, lo(), hi()); saveCfg(); };
});

// ================= GOOGLE SHEET + DRIVE =================
const cloud = new Cloud(store, log, DEMO || location.hostname === 'localhost');
let lib = store.get('lib', null), libLoading = false, libError = null, libRetry = 0;
let filter = 'all', shownRun = null, syncing = false, syncError = null;

// The personal link from the Sheet (…?api=…&kulcs=…): remember it, then drop it from the address bar.
function takeLinkFromAddress() {
  if (!params.has('api') && !params.has('kulcs')) return;
  try { if (cloud.takeLink(location.href)) { log('Összekötve a táblázattal'); } }
  catch (e) { alert(e.message); }
  const u = new URL(location.href); u.searchParams.delete('api'); u.searchParams.delete('kulcs');
  history.replaceState(null, '', u.pathname + u.search + u.hash);
}

async function refreshLibrary() {
  if (!cloud.linked || libLoading) return;
  libLoading = true; libError = null; renderRoutes();
  try {
    const j = await cloud.library();
    lib = { at: Date.now(), mappa: j.mappa, utvonalak: j.utvonalak || [], futasok: j.futasok || [], hatra: j.hatra || 0 };
    if (store.get('seen', null) === null) store.set('seen', lib.utvonalak.map(r => r.id)); // the first list is not "new"
    { const ids = new Set(lib.futasok.map(r => r.id)), runs = store.get('runs', []), left = runs.filter(r => !(r.synced && ids.has(r.id))); if (left.length !== runs.length) store.set('runs', left); }
    if (!store.set('lib', lib)) store.set('lib', { ...lib, futasok: lib.futasok.slice(0, 200) });
    log('Útvonallista: ' + lib.utvonalak.length + ' GPX, ' + lib.futasok.length + ' futás a táblázatban' + (lib.hatra ? ', ' + lib.hatra + ' még feldolgozás alatt' : ''));
    if (lib.hatra && libRetry < 6) { libRetry++; setTimeout(refreshLibrary, 1500); } else libRetry = 0;
  } catch (e) { libError = e; log('Útvonallista: ' + e.message); }
  libLoading = false;
  renderRoutes();
  if (route) renderRouteCard();
  renderBadgeCard();
}

// ----- GPX texts of Drive routes, kept on the phone (the last five) -----
const gpxCache = {
  get(id) { return store.get('gpx.' + id, null); },
  put(id, entry) {
    const idx = store.get('gpxIdx', []).filter(x => x !== id); idx.unshift(id);
    while (idx.length > 5) store.del('gpx.' + idx.pop());
    let ok = store.set('gpx.' + id, entry);
    while (!ok && idx.length > 1) { store.del('gpx.' + idx.pop()); ok = store.set('gpx.' + id, entry); }
    store.set('gpxIdx', ok ? idx : idx.filter(x => x !== id));
  },
  patch(id, fields) { const e = this.get(id); if (e) this.put(id, Object.assign(e, fields)); },
};

async function routeText(src) {
  if (src.type === 'builtin') throw new Error('A beépített mintaútvonal megszűnt. Válassz útvonalat az Útvonalak oldalon.');
  if (src.type === 'file') return { text: src.text };
  const c = gpxCache.get(src.id);
  if (c && (!src.modositva || c.modositva === src.modositva)) return c;
  try {
    const j = await cloud.gpx(src.id);
    const e = { modositva: j.modositva, text: j.gpx, name: j.nev };
    if (j.gpx.length < 1500000) gpxCache.put(src.id, e);
    return e;
  } catch (err) {
    if (c) { log('GPX a telefonon tárolt példányból (' + err.message + ')'); return c; }
    throw err;
  }
}

// ----- route loading -----
async function loadRoute(src, silent) {
  try {
    const got = await routeText(src);
    const meta = parseGpx(got.text);
    if (src.type === 'drive' && (src.name || got.name)) meta.name = src.name || got.name;
    const id = src.type === 'drive' ? 'drive:' + src.id : 'file:' + (src.name || meta.name);
    const r = buildRoute(meta, id);
    if (!r.hasEle) {
      if (src.type === 'drive' && got.ele && got.ele.length === r.samples.length) {
        r.samples.forEach((p, i) => { p.ele = got.ele[i]; });
        r.hasEle = true; r.eleFilled = true; smoothElevation(r);
      } else {
        $('routeSub').textContent = 'Magasság pótlása…';
        try {
          await fillElevation(r);
          if (src.type === 'drive') gpxCache.patch(src.id, { ele: r.samples.map(p => Math.round(p.ele * 10) / 10) });
        } catch (e) { log('Magasság: ' + errText(e)); }
      }
    }
    route = r; routeSrc = src;
    if (src.type !== 'file' || src.text.length < 1500000) store.set('routeSrc', src);
    renderRouteCard();
    log('Útvonal: ' + route.name + ' · ' + kmStr(route.total) + ' km');
    setConnUI();
    return true;
  } catch (e) {
    if (!silent) alert(errText(e));
    log('Útvonal hiba: ' + errText(e));
    setConnUI();
    return false;
  }
}

// Route outline as SVG; colourAt(d) colours it by a run's pace, or it is drawn white.
function shapeSvg(pts, w, h, colourAt, pad = 14) {
  if (!pts || pts.length < 2) return '';
  const cosL = Math.cos(pts[0].lat * Math.PI / 180);
  const xs = pts.map(p => p.lon * cosL), ys = pts.map(p => -p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const k = Math.min((w - 2 * pad) / ((maxX - minX) || 1e-9), (h - 2 * pad) / ((maxY - minY) || 1e-9));
  const ox = (w - (maxX - minX) * k) / 2, oy = (h - (maxY - minY) * k) / 2;
  const P = pts.map((p, i) => ((xs[i] - minX) * k + ox).toFixed(1) + ',' + ((ys[i] - minY) * k + oy).toFixed(1));
  const line = (pp, col, wd) => `<polyline points="${pp.join(' ')}" fill="none" stroke="${col}" stroke-width="${wd}" stroke-linecap="round" stroke-linejoin="round"/>`;
  let o = line(P, 'rgba(0,0,0,.5)', 8);
  if (!colourAt) o += line(P, '#F2F2F2', 4);
  else {
    let cur = null, seg = [P[0]];
    for (let i = 1; i < P.length; i++) {
      const c = colourAt((pts[i - 1].d + pts[i].d) / 2);
      if (cur !== null && c !== cur) { o += line(seg, cur, 4.5); seg = [P[i - 1]]; }
      cur = c; seg.push(P[i]);
    }
    o += line(seg, cur, 4.5);
  }
  const f = P[0].split(',');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${o}<circle cx="${f[0]}" cy="${f[1]}" r="6" fill="#fff" stroke="#0b0b0b" stroke-width="2"/></svg>`;
}
// colours of a saved run (chunks: [from m, to m, pace s/km, filled])
function runColourFn(r) {
  if (!r || !Array.isArray(r.chunks) || !r.chunks.length || !r.dist) return null;
  const avg = r.time / (r.dist / 1000);
  return d => {
    if (d > r.dist) return '#5E5E5E';
    for (const c of r.chunks) if (d >= c[0] && d <= c[1]) return c[3] ? '#BDBDBD' : paceColour(c[2], avg);
    return '#5E5E5E';
  };
}

function renderRouteCard() {
  $('btnRoutes').classList.toggle('primary', !route);
  $('routeThumb').classList.toggle('hidden', !route);
  document.querySelector('#home .route-meta').classList.toggle('hidden', !route);
  if (!route) {   // nothing chosen yet
    $('routeThumb').innerHTML = '';
    $('routeName').textContent = 'Nincs kiválasztott útvonal';
    $('routeSub').textContent = 'Válassz a Drive-mappád útvonalai közül, vagy nyiss meg egy GPX-et a telefonról.';
    $('routeKm').textContent = '–'; $('routeGain').textContent = ''; $('routeBest').innerHTML = ''; $('routeSpark').innerHTML = '';
    return;
  }
  const pts = route.samples.filter((_, i) => i % 2 === 0 || i === route.samples.length - 1);
  $('routeThumb').innerHTML = shapeSvg(pts, 353, 120, runColourFn(runsFor(route.id)[0]));
  $('routeName').textContent = route.name;
  $('routeKm').textContent = kmStr(route.total);
  $('routeGain').textContent = route.hasEle ? '+' + Math.round(route.gain) + ' m' : '';
  const srcTxt = routeSrc.type === 'drive' ? 'Google Drive' : 'Fájl a telefonról';
  const eleTxt = route.eleFilled ? 'magasság pótolva' : route.hasEle ? 'magasság a fájlból' : 'nincs magasságadat, az emelkedő 0 % marad';
  $('routeSub').textContent = srcTxt + ' · ' + eleTxt;
  const best = bestFor(route.id, mode);
  $('routeBest').innerHTML = best ? `<span>Legjobb</span><b>${clock(best.time)}</b>` : '';
  if (route.hasEle) {
    const s = route.samples, W = 110, H = 30, lo = route.eleMin, hi = Math.max(route.eleMax, lo + 30);
    const p = s.filter((_, i) => i % 3 === 0).map(q => (q.d / route.total * W).toFixed(1) + ',' + (H - 3 - (q.es - lo) / (hi - lo) * (H - 6)).toFixed(1)).join(' ');
    $('routeSpark').innerHTML = `<polygon points="0,${H} ${p} ${W},${H}" fill="#1E1E1E"/><polyline points="${p}" fill="none" stroke="#8A8A8A" stroke-width="1.8"/>`;
  } else $('routeSpark').innerHTML = '';
}

// ----- runs: kept on the phone until the Sheet has them -----
function migrateRuns() {
  const runs = store.get('runs', []);
  let changed = false;
  runs.forEach(r => { if (!r.id) { r.id = 'r' + Number(r.at).toString(36); r.synced = false; changed = true; } });
  if (changed) store.set('runs', runs);
}
function prune(runs) {
  const synced = runs.filter(r => r.synced);
  const drop = new Set(synced.slice(0, Math.max(0, synced.length - 100)).map(r => r.id));
  return runs.filter(r => !drop.has(r.id));
}
function saveLocalRun(rec) { const runs = store.get('runs', []); runs.push(rec); store.set('runs', prune(runs)); }
function pendingRuns() { return store.get('runs', []).filter(r => !r.synced); }
function allRuns() {
  const server = (lib && lib.futasok) || [], ids = new Set(server.map(r => r.id));
  return server.concat(store.get('runs', []).filter(r => !ids.has(r.id)));
}
function runsFor(routeId) { return allRuns().filter(r => r.routeId === routeId).sort((a, b) => b.at - a.at); }
function bestFor(routeId, m) {
  let best = null;
  for (const r of runsFor(routeId)) if (r.completed && r.mode === m && (!best || r.time < best.time)) best = r;
  return best;
}

async function syncRuns() {
  if (DEMO || syncing || !cloud.linked) { updateSync(); return; }
  syncing = true; updateSync();
  try {
    for (;;) {
      const next = pendingRuns()[0];
      if (!next) break;
      const { synced, ...wire } = next;
      const res = await cloud.saveRun(wire);
      const runs = store.get('runs', []), x = runs.find(r => r.id === next.id);
      if (x) x.synced = true;
      if (x && lib) { // the Sheet has it: keep it only in the copy of the Sheet's data
        const { synced: _s, ...copy } = x;
        lib.futasok = [copy].concat(lib.futasok.filter(r => r.id !== x.id));
        if (!store.set('lib', lib)) store.set('lib', { ...lib, futasok: lib.futasok.slice(0, 200) });
        runs.splice(runs.indexOf(x), 1);
      }
      store.set('runs', prune(runs));
      log('Futás a táblázatban: ' + next.routeName + (res.mar ? ' (már bent volt)' : ''));
    }
    syncError = null;
  } catch (e) { syncError = e; log('Feltöltés: ' + e.message); }
  syncing = false;
  updateSync();
}
function updateSync() {
  const pend = pendingRuns().length;
  $('syncLine').textContent = syncing ? 'Feltöltés a táblázatba…'
    : pend ? pend + ' futás vár feltöltésre' + (syncError ? ': ' + syncError.message : '.')
    : 'Minden futásod a táblázatban van.';
  $('linkPend').textContent = pend ? pend + ' futás vár feltöltésre: összekötés után rögtön a táblázatba kerül.' : '';
  $('tblLinked').classList.toggle('hidden', DEMO || !cloud.linked);
  $('linkCard').classList.toggle('hidden', DEMO || cloud.linked);
  $('tblDemo').classList.toggle('hidden', !DEMO);
  $('routesLink').classList.toggle('hidden', cloud.linked);
  if (shownRun) {
    const ok = cloud.linked && !pendingRuns().some(r => r.id === shownRun.id);
    $('dSaved').innerHTML = DEMO ? ' · demó, nem kerül a táblázatba'
      : !cloud.linked ? ' · még nincs a táblázatban'
      : ok ? ' · mentve a táblázatba <span class="neon">✓</span>'
      : syncing ? ' · mentés a táblázatba…' : ' · feltöltésre vár';
    $('dSyncErr').textContent = DEMO ? ''
      : !cloud.linked ? 'Kösd össze az appot a Google-táblázattal, és feltölti ezt a futást is.'
      : !ok && !syncing ? 'Később újra megpróbálja' + (syncError ? ' (' + syncError.message + ').' : '.') : '';
    $('dLink').classList.toggle('hidden', DEMO || cloud.linked);
    if (run && run.phase === 'done') $('rHint').innerHTML = 'Edzés vége' + $('dSaved').innerHTML;
  }
  renderSaveLine();
}
// step 4: one line on where the run will be saved
function renderSaveLine() {
  const el = $('saveLine'); if (!el) return;
  if (DEMO) { el.innerHTML = '<span>Demó: a futás nem kerül a táblázatba.</span>'; return; }
  if (cloud.linked) { el.innerHTML = '<span>A futás a Google-táblázatba kerül <span class="neon">✓</span></span>'; return; }
  el.innerHTML = '<span>Még nincs összekötve a Google-táblázattal. A futás addig a telefonon vár.</span><button id="saveLink">Összekötés</button>';
  $('saveLink').onclick = openTable;
}
function openTable() { updateSync(); $('tableSheet').classList.remove('hidden'); }
$('btnCloseTable').onclick = () => $('tableSheet').classList.add('hidden');
$('routesLink').onclick = openTable;
$('dLink').onclick = openTable;
$('btnSyncNow').onclick = () => { syncError = null; syncRuns(); refreshLibrary(); };

// ================= ROUTE PICKER =================
function openRoutes() {
  show('routes');
  renderRoutes();
  if (cloud.linked && (!lib || Date.now() - lib.at > 60000 || libError)) refreshLibrary();
  syncRuns();
}
function closeRoutes() {
  if (lib) store.set('seen', lib.utvonalak.map(r => r.id));
  show('home'); setConnUI();
}
function routeKind(r) {
  if (r.szint == null || !r.km) return '';
  const k = r.szint / r.km;
  return k >= 12 ? 'hilly' : k < 5 ? 'flat' : '';
}
function renderRoutes() {
  const linked = cloud.linked, list = (lib && lib.utvonalak) || [];
  const seen = new Set(store.get('seen', []) || []), isNew = r => !seen.has(r.id);
  const ran = r => runsFor('drive:' + r.id).length > 0;
  $('btnDrive').classList.toggle('hidden', !(linked && lib && lib.mappa));
  $('btnRefresh').classList.toggle('hidden', !linked);
  $('btnRefresh').classList.toggle('spin', libLoading);
  const nNew = list.filter(isNew).length;
  $('driveNew').textContent = nNew + ' új'; $('driveNew').classList.toggle('hidden', !nNew);

  const counts = { all: list.length, hilly: list.filter(r => routeKind(r) === 'hilly').length, flat: list.filter(r => routeKind(r) === 'flat').length, fresh: list.filter(r => !ran(r)).length };
  const labels = { all: 'Összes · ' + counts.all, hilly: 'Dombos', flat: 'Sík', fresh: 'Még nem futottam' };
  if (filter !== 'all' && !counts[filter]) filter = 'all';
  $('chips').classList.toggle('hidden', list.length < 2);
  $('chips').innerHTML = Object.keys(labels).filter(k => k === 'all' || counts[k]).map(k => `<button data-f="${k}" class="${filter === k ? 'on' : ''}">${labels[k]}</button>`).join('');
  $('chips').querySelectorAll('button').forEach(b => { b.onclick = () => { filter = b.dataset.f; renderRoutes(); }; });

  let msg = '', warn = false;
  if (linked && libError) { msg = libError.message; warn = true; }
  else if (linked && libLoading && !lib) msg = 'Útvonalak beolvasása a Drive-ról… Először minden GPX-et átnéz, ez fél percig is eltarthat.';
  else if (linked && lib && !list.length) msg = 'A „' + (lib.mappa ? lib.mappa.nev : 'Runaway útvonalak') + '” mappa még üres. Tegyél bele GPX-fájlokat a Google Drive appból (a mappában + › Feltöltés), aztán frissíts.';
  else if (linked && lib && lib.hatra) msg = 'Még ' + lib.hatra + ' GPX feldolgozása folyik…';
  $('libMsg').textContent = msg; $('libMsg').classList.toggle('hidden', !msg); $('libMsg').classList.toggle('warn', warn);

  const box = $('routeList'); box.innerHTML = '';
  list.filter(r => filter === 'all' || (filter === 'fresh' ? !ran(r) : routeKind(r) === filter)).sort((a, b) => !!a.hiba - !!b.hiba).forEach(r => box.appendChild(routeCardEl({
    key: 'drive:' + r.id, name: r.nev, km: r.km, gain: r.szint, hasEle: r.magassag, source: r.forras || 'Google Drive', error: r.hiba, isNew: isNew(r),
    pts: r.alakzat && r.alakzat.map(a => ({ lat: a[0], lon: a[1], d: a[2] })),
  }, () => pickRoute({ type: 'drive', id: r.id, modositva: r.modositva, name: r.nev }, 'drive:' + r.id))));
  updateSync();
}
function routeCardEl(c, onPick) {
  const runs = runsFor(c.key), best = bestFor(c.key, mode);
  const el = document.createElement('div');
  el.className = 'rcard' + (c.error ? ' err' : '');
  el.dataset.key = c.key;
  const sub = c.error ? c.error : c.source + ' · ' + (runs.length ? runs.length + '× futottad' : 'még nem futottad');
  if (c.error) {   // a file the script could not read: no outline, just the reason
    el.innerHTML = `<div class="body"><div class="nm">${esc(c.name || 'Névtelen útvonal')}</div><div class="sub" style="white-space:normal">${esc(c.error)}. Javítsd vagy töröld a fájlt a Drive-mappában.</div></div>`;
    return el;
  }
  const right = best ? `<div class="best"><span>Legjobb</span><b>${clock(best.time)}</b></div>` : '';
  const tag = route && route.id === c.key ? '<span class="tagpill cur">KIVÁLASZTVA</span>' : c.isNew ? '<span class="tagpill">ÚJ</span>' : '';
  const gain = c.gain != null ? '+' + Math.round(c.gain) + ' m' : c.hasEle === false && !c.error ? 'magasság nélkül' : '';
  el.innerHTML = `<div class="th">${c.pts ? shapeSvg(c.pts, 353, 112, runColourFn(runs[0])) : ''}${tag}</div>
    <div class="body"><div class="nm">${esc(c.name || 'Névtelen útvonal')}</div><div class="sub">${esc(sub)}</div>
    <div class="meta"><div style="display:flex;align-items:baseline;gap:5px"><span class="km">${c.km ? num(c.km, 2) : '–'}</span><span class="muted small">km</span><span class="muted small" style="margin-left:6px">${gain}</span></div>${right}</div></div>`;
  if (!c.error) el.onclick = onPick;
  return el;
}
async function pickRoute(src, key) {
  const el = [...document.querySelectorAll('#routes .rcard')].find(x => x.dataset.key === key);
  if (el) el.classList.add('busy');
  const ok = await loadRoute(src);
  if (el) el.classList.remove('busy');
  if (ok) closeRoutes();
}

$('btnRoutes').onclick = openRoutes;
$('routeThumb').onclick = openRoutes;
$('btnRoutesBack').onclick = closeRoutes;
$('btnRefresh').onclick = () => { refreshLibrary(); syncRuns(); };
$('btnDrive').onclick = () => { if (lib && lib.mappa) window.open(lib.mappa.url, '_blank'); };
$('btnLinkSave').onclick = () => {
  try {
    if (!cloud.takeLink($('linkInput').value)) { alert('Ebben nincs benne az api= és a kulcs= rész. Másold ki újra a táblázatból (Runaway › Hozzáférési link).'); return; }
    $('linkInput').value = ''; updateSync();
    lib = null; store.del('lib'); refreshLibrary(); syncRuns();
  } catch (e) { alert(e.message); }
};
$('btnUnlink').onclick = () => {
  if (!confirm('Leválasztod az appot a táblázatról? A már feltöltött futások a táblázatban maradnak.')) return;
  cloud.unlink(); lib = null; store.del('lib'); renderRoutes(); updateSync();
};
$('gpxFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text();
  e.target.value = '';
  if (await loadRoute({ type: 'file', text, name: f.name })) closeRoutes();
};

// ----- incline mode -----
function setMode(m) {
  mode = m; store.set('mode', m);
  document.querySelectorAll('.modeSeg button').forEach(b => b.classList.toggle('on', Number(b.dataset.mode) === m));
  if (route) renderRouteCard();
  if (!$('routes').classList.contains('hidden')) renderRoutes();
  $('modeNote').textContent = m === 0 ? 'A gép emelkedőjét te állítod.' : m === 50 ? 'Az útvonal meredekségének a felét állítja be. Lejtőn 0 %.' : 'Az útvonal meredekségét állítja be, legfeljebb 12 %-ig. Lejtőn 0 %.';
}
document.querySelectorAll('.modeSeg button').forEach(b => b.onclick = () => setMode(Number(b.dataset.mode)));

// ================= MAP =================
let map = null, routeLine = null, doneLayer = null, kmLayer = null, meMarker = null, markerEl = null, followPausedUntil = 0;
// Base map: vector tiles from tiles.versatiles.org (OpenStreetMap data, no key), drawn by MapLibre, so
// they stay sharp on a retina screen. The style (terkep-stilus/) is dark grayscale with Hungarian names
// and carries only the OpenStreetMap attribution. Without WebGL, or if the style cannot load, the map
// falls back to OpenStreetMap's own raster tiles, darkened with a CSS filter (.dark-tiles).
const MAP_STYLE = 'terkep-stilus/sotet.json?v=2';
const TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
const TILE_OPTS = { attribution: ATTR, maxZoom: 19, className: 'dark-tiles' };
const hasWebGL = (() => { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } })();
function addBaseLayer(m) {
  m.attributionControl.setPrefix(false); // only "© OpenStreetMap" in the corner
  const raster = () => L.tileLayer(TILE, TILE_OPTS).addTo(m);
  if (!hasWebGL || !L.maplibreGL || params.has('raster')) return raster();
  let gl;
  try { gl = L.maplibreGL({ style: MAP_STYLE, interactive: false }).addTo(m); } catch (e) { return raster(); }
  m.whenReady(() => {
    const glMap = gl.getMaplibreMap && gl.getMaplibreMap();
    if (!glMap) { m.removeLayer(gl); raster(); return; }
    let loaded = false;
    glMap.once('load', () => { loaded = true; });
    // a style or WebGL failure before the first load swaps in the raster tiles; a single missing tile later does not
    glMap.on('error', () => { if (!loaded && m.hasLayer(gl)) { m.removeLayer(gl); raster(); } });
  });
}
function ensureMap() {
  if (map || !window.L) return;
  map = L.map('map', { zoomControl: false, attributionControl: true, inertia: true });
  addBaseLayer(map);
  // only the runner's own touch pauses following; the app's own zooming does not
  const pause = () => { followPausedUntil = Date.now() + 15000; };
  map.getContainer().addEventListener('touchstart', pause, { passive: true });
  map.getContainer().addEventListener('mousedown', pause);
}
function buildRunMap() {
  ensureMap(); if (!map || !route) return;
  if (routeLine) routeLine.remove(); if (doneLayer) doneLayer.remove(); if (kmLayer) kmLayer.remove(); if (meMarker) meMarker.remove();
  const ll = route.samples.map(p => [p.lat, p.lon]);
  routeLine = L.polyline(ll, { color: '#FFFFFF', opacity: .35, weight: 6, lineCap: 'round', lineJoin: 'round' }).addTo(map);
  doneLayer = L.layerGroup().addTo(map);
  kmLayer = L.layerGroup().addTo(map);
  L.marker(ll[0], { icon: L.divIcon({ className: '', html: '<div class="flag"></div>', iconSize: [18, 18] }), interactive: false }).addTo(kmLayer);
  for (let k = 1000; k < route.total - 150; k += 1000) {
    const p = posAt(route, k);
    L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: `<div class="km-marker" data-km="${k}">${k / 1000}</div>`, iconSize: [20, 20] }), interactive: false }).addTo(kmLayer);
  }
  if (ghostMarker) { ghostMarker.remove(); ghostMarker = null; }
  if (ghost) ghostMarker = L.marker(ll[0], { icon: L.divIcon({ className: '', html: '<div class="ghost"></div>', iconSize: [18, 18] }), interactive: false, zIndexOffset: 900 }).addTo(map);
  meMarker = L.marker(ll[0], { icon: L.divIcon({ className: '', html: '<div class="me" id="meDot"></div>', iconSize: [22, 22] }), interactive: false, zIndexOffset: 1000 }).addTo(map);
  markerEl = null;
  map.setView(ll[0], 16, { animate: false });
  followPausedUntil = 0;
  buildProfile();
}
// pace colours: green faster than this run's average, yellow around it, red slower
const GREEN = [61, 220, 132], YELLOW = [255, 210, 63], RED = [255, 90, 78];
function paceColour(pace, avg) {
  let t = ((pace - avg) / (avg * 0.08)) * 0.5 + 0.5; t = Math.max(0, Math.min(1, t));
  const [a, b, u] = t < .5 ? [GREEN, YELLOW, t * 2] : [YELLOW, RED, (t - .5) * 2];
  return 'rgb(' + a.map((v, i) => Math.round(v + (b[i] - v) * u)).join(',') + ')';
}
function segmentLatLngs(a, b) {
  const s = route.samples, out = [];
  const pa = posAt(route, a); out.push([pa.lat, pa.lon]);
  for (let i = Math.ceil(a / 10); i * 10 < b && i < s.length; i++) out.push([s[i].lat, s[i].lon]);
  const pb = posAt(route, b); out.push([pb.lat, pb.lon]);
  return out;
}
function drawDone() {
  if (!doneLayer || !run || route.free) return;
  doneLayer.clearLayers();
  const avg = run.dist > 0 ? run.time / (run.dist / 1000) : 0;
  const chunks = run.chunks;
  if (chunks.length) {
    L.polyline(segmentLatLngs(0, chunks[chunks.length - 1].b), { color: '#000', opacity: .55, weight: 11, lineCap: 'round', lineJoin: 'round' }).addTo(doneLayer);
    for (const c of chunks) L.polyline(segmentLatLngs(c.a, c.b), { color: c.filled ? '#BDBDBD' : paceColour(c.pace, avg), weight: 7, lineCap: 'round', lineJoin: 'round', dashArray: c.filled ? '2 8' : null }).addTo(doneLayer);
  }
  const lastB = chunks.length ? chunks[chunks.length - 1].b : 0;
  if (run.dist > lastB + 1) L.polyline(segmentLatLngs(lastB, Math.min(run.dist, route.total)), { color: '#FFD23F', weight: 7, lineCap: 'round' }).addTo(doneLayer);
  document.querySelectorAll('.km-marker').forEach(el => el.classList.toggle('passed', Number(el.dataset.km) <= run.dist));
}

// ----- elevation profile -----
function buildProfile() {
  const box = $('profile');
  if (!route.hasEle) { box.innerHTML = '<div class="hint" style="padding-top:12px">Ehhez az útvonalhoz nincs magasságadat.</div>'; return; }
  const W = 1000, H = 44, s = route.samples, lo = route.eleMin, hi = Math.max(route.eleMax, lo + 25);
  const pts = s.map(p => (p.d / route.total * W).toFixed(1) + ',' + (H - 2 - (p.es - lo) / (hi - lo) * (H - 6)).toFixed(1)).join(' ');
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <defs><clipPath id="doneClip"><rect id="doneRect" x="0" y="0" width="0" height="${H}"/></clipPath></defs>
    <polygon points="0,${H} ${pts} ${W},${H}" fill="#242424"/>
    <polygon points="0,${H} ${pts} ${W},${H}" fill="#D4FF3F" clip-path="url(#doneClip)"/>
    <line id="profLine" x1="0" y1="0" x2="0" y2="${H}" stroke="#fff" stroke-width="3" vector-effect="non-scaling-stroke"/>
  </svg>`;
}
function updateProfile() {
  const r = $('doneRect'), l = $('profLine'); if (!r || !run) return;
  const x = Math.min(1, run.dist / route.total) * 1000;
  r.setAttribute('width', x); l.setAttribute('x1', x); l.setAttribute('x2', x);
}

// ================= RUN =================
function newRun() {
  const kind = route.free ? route.kind : 'route', walk = kind === 'walk';
  const at = Date.now();
  return { id: 'r' + at.toString(36) + Math.random().toString(36).slice(2, 6), routeId: route.id, routeName: route.name, kind, mode, startedAt: at, dist: 0, time: 0, climb: 0,
    chunks: [], chunkStart: { d: 0, t: 0 }, kmTimes: [], lastTick: 0, finished: false, completed: false,
    autoIncline: mode > 0, lastInclineSent: null, lastInclineAt: 0, prevMachineIncline: null, lostAt: 0, lostSpeed: 0, everMoved: false,
    // warm-up before the route; the route's time and distance start after it
    phase: 'warm', warmLeft: cfg.warm * 60, warmSpeed: walk ? cfg.warmWalk : cfg.warmSpeed, runSpeed: walk ? cfg.walkSpeed : cfg.runSpeed, started: false,
    needRunSpeed: true,
    // pulse and zone hold
    hrSum: 0, hrTime: 0, hrMax: 0, zt: [0, 0, 0, 0, 0, 0], zone: hrUsable() ? cfg.zone : 0, zoneOn: cfg.zone > 0 && hrUsable(),
    zoneBy: route.free ? 'both' : 'speed', zTurn: 0, zUps: 0, zRef: null, zHold: false, zDir: 0, zSince: 0, zAdjAt: 0, zDown: 0, zUp: 0, zMin: null, zMax: null, zIMin: null, zIMax: null, inclineAdj: 0 };
}
function startRun(resumeData) {
  cool = null;
  run = resumeData ? { ...newRun(), phase: 'run', needRunSpeed: false, ...resumeData } : newRun();
  run.lastTick = 0;
  run.kmTimes = run.kmTimes || [];
  if (route.free) { run.free = true; run.mode = 0; run.autoIncline = false; }
  $('run').classList.toggle('free', !!route.free); $('run').classList.remove('ended');
  banner = null;
  ghost = buildGhost(bestFor(route.id, run.mode));
  $('rName').textContent = route.name + (route.free && run.zone ? ' · ' + zn(run.zone) : '');
  $('rTotal').textContent = route.free ? 'km' : '/ ' + kmStr(route.total);
  $('rMode').textContent = run.mode ? '· ' + run.mode + ' %' : '';
  show('run');
  if (!route.free) { buildRunMap(); drawDone(); }
  keepAwake(true);
  render();
  log('Futás indul: ' + route.name + ' · emelkedő ' + run.mode + ' %' + (run.phase === 'warm' ? ' · bemelegítés ' + cfg.warm + ' perc' : '')
    + (run.zoneOn ? ' · zónatartás Z' + run.zone : '') + (ghost ? ' · csúcs ' + clock(ghost.time) : ''));
}
// ----- a run without a route: warm-up, zone hold for as long as you like, then cool-down -----
const FREE_NAMES = { run: 'Szabad futás', walk: 'Szabad séta' };
const makeFreeRoute = kind => ({ id: 'free', kind, name: FREE_NAMES[kind], total: 500000, hasEle: false, samples: [{ lat: 0, lon: 0, d: 0, es: 0 }], eleMin: 0, eleMax: 0, free: true });
function startFreeRun(resumeData, kind = cfg.kind) {
  if (!tm.connected) return;
  if (freeSaved === undefined) freeSaved = route;
  route = makeFreeRoute(kind);
  startRun(resumeData);
}
function restoreRoute() { if (freeSaved !== undefined) { route = freeSaved; freeSaved = undefined; } }
// zone 0: without zone hold (the pulse still shows if the strap is on)
function startProgram(zone) {
  if (!tm.connected) return;
  cfg.zone = zone; saveCfg();
  startFreeRun();
  if (machine.speed <= 0.05) { tm.start(); log('Futópad indítása (' + route.name + ')'); }
}
document.querySelectorAll('#zoneSeg button').forEach(b => b.onclick = () => startProgram(Number(b.dataset.z)));
$('btnNoZone').onclick = () => startProgram(0);
$('btnEnd').onclick = () => {
  if (!run) return;
  if (run.finished) { if (run.free && shownRun) showDone(shownRun); return; }   // the end screen: on to the badges and splits
  if (performance.now() - (run.phaseAt || 0) < 1500) return;                    // a double tap must not end the cool-down it has just started
  if (!run.free) { if (run.everMoved) finishRun(false); else abandonRun(); return; }
  if (run.phase === 'run' && run.everMoved && tm.connected && machine.speed > 0.05) startCool();
  else if (run.everMoved || run.dist >= MIN_SAVE) { if (machine.speed > 0.05) tm.stop(); finishRun(false); }
  else abandonRun();   // hardly started: nothing to save
};
// started on the machine at walking speed, then it was turned up to a run: from here on it counts as a run
function walkBecameRun() {
  run.kindAuto = false; run.kind = 'run'; run.zTurn = 0;
  route = makeFreeRoute('run'); run.routeName = route.name;
  $('rName').textContent = route.name + (run.zone ? ' · ' + zn(run.zone) : '');
  log('A séta futásra váltott (' + num(machine.speed) + ' km/h)');
}
// ----- pause: the belt starts again at the machine's own start speed, the app takes it back to where it was -----
function hold(sp, inc) { run.held = { sp: sp ?? run.held?.sp ?? machine.speed, inc: inc ?? run.held?.inc ?? machine.incline }; }
const heldTxt = () => num(run.held.sp) + ' km/h' + (route.free && run.held.inc ? ' · ' + run.held.inc + ' %' : '');
function resumeAfterPause() {
  if (!run.held) return;
  const now = performance.now();
  tm.setSpeed(run.held.sp); lastCmdAt = now;
  if (route.free) { tm.setIncline(run.held.inc); lastInclCmdAt = now; run.zInclCmd = run.held.inc; }   // on a route the route sets it
  // the pulse has dropped during the pause: give it time to climb back before the zone hold adds anything
  run.zAdjAt = run.time; run.zSince = run.time; run.zUpFrom = run.time + 90; run.zUps = 0; run.zRef = null; run.zHold = false;
  log('Szünet vége, vissza: ' + heldTxt());
}
function endWarm() {
  if (!run || run.phase !== 'warm') return;
  run.phase = 'run'; run.warmLeft = 0; run.lastTick = 0; run.needRunSpeed = true;
  if (tm.connected && machine.speed > 0.05) { tm.setSpeed(run.runSpeed); lastCmdAt = performance.now(); run.needRunSpeed = false; hold(run.runSpeed); }
  run.zAdjAt = run.time; run.zSince = run.time;
  log('Bemelegítés vége');
  render();
}
function abandonRun() {
  if (tm.connected && machine.speed > 0.05) tm.stop();
  run = null; store.del('draft'); keepAwake(false);
  restoreRoute();
  show('home'); goStep(2); setConnUI(); renderRouteCard();
  log('Futás megszakítva a bemelegítés alatt');
}
// ----- record ghost: where your best run on this route was at the same time -----
function buildGhost(rec) {
  if (!rec || !(rec.time > 0) || !(rec.dist > 0)) return null;
  let pts = [[0, 0]], t = 0;
  if (Array.isArray(rec.chunks) && rec.chunks.length > 3) {
    for (const c of rec.chunks) { const [a, b, pace] = Array.isArray(c) ? c : [c.a, c.b, c.pace]; if (b > a && pace > 0) { t += (b - a) / 1000 * pace; pts.push([b, t]); } }
  } else if (Array.isArray(rec.splits) && rec.splits.length) {
    rec.splits.forEach((x, i) => { t += x; pts.push([(i + 1) * 1000, t]); });
  }
  if (pts[pts.length - 1][0] < rec.dist - 1) pts.push([rec.dist, rec.time]);
  const last = pts[pts.length - 1];
  if (last[1] > 0) { const k = rec.time / last[1]; pts = pts.map(([d, x]) => [d, x * k]); }
  pts = pts.filter((p, i) => i === 0 || p[0] > pts[i - 1][0]);
  return { time: rec.time, dist: rec.dist, pts };
}
function ghostTimeAt(d) {
  const p = ghost.pts;
  for (let i = 1; i < p.length; i++) if (d <= p[i][0]) return p[i - 1][1] + (p[i][1] - p[i - 1][1]) * (d - p[i - 1][0]) / (p[i][0] - p[i - 1][0]);
  return ghost.time * d / ghost.dist;
}
function ghostDistAt(t) {
  const p = ghost.pts;
  for (let i = 1; i < p.length; i++) if (t <= p[i][1]) return p[i - 1][0] + (p[i][0] - p[i - 1][0]) * (t - p[i - 1][1]) / ((p[i][1] - p[i - 1][1]) || 1);
  return ghost.dist;
}
function addDistance(speedKmh, dt, filled) {
  const r = run;
  if (!r || r.finished || dt <= 0) return;
  const before = r.dist, total = r.free ? Infinity : route.total;
  r.dist = Math.min(total, r.dist + speedKmh / 3.6 * dt);
  r.time += dt;
  while (r.dist >= (r.kmTimes.length + 1) * 1000) {   // time at each full km, for the splits
    const target = (r.kmTimes.length + 1) * 1000;
    r.kmTimes.push(r.time - dt + dt * (target - before) / ((r.dist - before) || 1));
  }
  if (r.free) r.climb += (r.dist - before) * machine.incline / 100;   // no route: the belt's own incline
  else if (route.hasEle && r.mode > 0) {
    const e0 = posAt(route, before).ele, e1 = posAt(route, r.dist).ele;
    if (e1 > e0) r.climb += (e1 - e0) * r.mode / 100;
  }
  // 50 m chunks for the pace colours
  const c = r.chunkStart;
  if (r.dist - c.d >= 50 || r.dist >= total) {
    const len = r.dist - c.d;
    if (len > 1) r.chunks.push({ a: c.d, b: r.dist, pace: (r.time - c.t) / (len / 1000), filled: !!filled });
    r.chunkStart = { d: r.dist, t: r.time };
    if (!r.free) drawDone();
  }
  if (r.dist >= total && !r.finished) finishRun(true);
}
tm.addEventListener('data', e => {
  const d = e.detail, now = performance.now(), prev = machine;
  machine = d;
  if (freshLink) { freshLink = false; if (d.speed > 0.05 && !run && !cool && !$('home').classList.contains('hidden')) { startMidRun(); return; } }
  $('rSpeed').textContent = num(d.speed);
  $('rIncl').textContent = d.incline;
  if (!(run && run.free)) coolTick(d, now);
  $('dRunning').classList.toggle('hidden', !(d.speed > 0.05 && !$('done').classList.contains('hidden')));
  if (!run || run.finished) return;
  const dt = run.lastTick ? Math.min((now - run.lastTick) / 1000, 3) * TIME_SCALE : 0;
  run.lastTick = now;
  const moving = d.speed > 0.05, wasMoving = prev.speed > 0.05;
  // a speed change the app did not ask for (the machine's buttons): the zone hold waits and goes on from there
  if (moving && wasMoving && Math.abs(d.speed - prev.speed) >= 0.3 && now - lastCmdAt > 12000) { run.zAdjAt = run.time; run.zSince = run.time; }
  if (moving && d.incline !== prev.incline && now - lastInclCmdAt > 20000) { run.zAdjAt = run.time; run.zSince = run.time; }
  // what a pause goes back to: the last speed and incline that stayed put for 5 s (not the belt slowing down to a stop)
  if (moving) {
    const key = d.speed + '|' + d.incline;
    if (key !== run.steadyKey) { run.steadyKey = key; run.steadyAt = now; }
    else if (now - run.steadyAt >= 5000 && now - lastCmdAt > 12000 && now - lastInclCmdAt > 12000) hold(d.speed, d.incline);
  }
  if (run.phase === 'warm') {
    if (moving) {
      if (!run.started) { run.started = true; tm.setSpeed(run.warmSpeed); lastCmdAt = now; hold(run.warmSpeed); log('Bemelegítés ' + num(run.warmSpeed) + ' km/h'); }
      else if (!wasMoving) resumeAfterPause();
      if (run.free) addDistance(d.speed, dt);   // on a route the distance starts after the warm-up
      run.warmLeft -= dt;
      if (run.warmLeft <= 0) endWarm();
    }
    draftTick(moving, wasMoving, now);
    return;
  }
  if (run.phase === 'cool') {   // free walk or run: the same screen as the warm-up, counting down to the stop
    if (moving) {
      if (cool.paused && !wasMoving) { cool.paused = false; tm.setIncline(0); tm.setSpeed(cool.speed); lastCmdAt = now; }
      addDistance(d.speed, dt);
      cool.left -= dt;
      if (cool.left <= 0) { log('Levezetés kész'); tm.stop(); finishRun(false); }
    } else if (wasMoving && !cool.paused) { log('A gépet a levezetés alatt kézzel állították le'); finishRun(false); }
    draftTick(moving, wasMoving, now);
    return;
  }
  if (moving) {
    if (run.needRunSpeed) { run.needRunSpeed = false; tm.setSpeed(run.runSpeed); lastCmdAt = now; hold(run.runSpeed); run.zAdjAt = run.time; }
    else if (!wasMoving && run.started) resumeAfterPause();
    run.started = true; run.everMoved = true;
    if (run.kindAuto && d.speed > cfg.walkCap + 0.3) walkBecameRun();
    addDistance(d.speed, dt);
    pulseTick(dt);
  }
  watchManualIncline(d.incline);
  draftTick(moving, wasMoving, now);
});
// pulse statistics, counted on the route only
function pulseTick(dt) {
  if (!hr.fresh || dt <= 0) return;
  run.hrSum += hr.bpm * dt; run.hrTime += dt; run.hrMax = Math.max(run.hrMax, hr.bpm);
  run.zt[zoneOf(hr.bpm, cfg.maxHr)] += dt;
  if (run.zoneOn && run.zone && performance.now() - lastCmdAt > 10000) {   // not while the belt is still getting to a new speed
    run.zMin = Math.min(run.zMin ?? machine.speed, machine.speed); run.zMax = Math.max(run.zMax ?? machine.speed, machine.speed);
    run.zIMin = Math.min(run.zIMin ?? machine.incline, machine.incline); run.zIMax = Math.max(run.zIMax ?? machine.incline, machine.incline);
  }
}
// ----- zone hold: above the zone it eases off, below it it adds, with time for the pulse to follow -----
// free run: four adjustments out of five are the speed, the fifth the incline (80 / 20 %).
// free walk: the other way round, and it never goes faster than the brisk walking speed.
// route run: only the speed, the incline belongs to the route. A control with no room left passes its turn to the other.
const routeIncline = () => run.mode > 0 && route.hasEle && run.autoIncline && !route.free;
// the incline the app last asked for while the machine is still getting there, else the machine's own
const curIncline = () => routeIncline() ? (run.inclineTarget ?? machine.incline)
  : run.zInclCmd != null && performance.now() - lastInclCmdAt < 15000 ? run.zInclCmd : machine.incline;
function zoneControl() {
  if (!run || run.finished || run.phase !== 'run' || !run.zoneOn || !run.zone || !tm.connected) return;
  if (machine.speed <= 0.05 || !hr.fresh || run.needRunSpeed) return;
  const b = zoneBounds(cfg.maxHr), lo = b[run.zone - 1], hi = b[run.zone], bpm = hr.bpm;
  const dir = bpm > hi ? -1 : bpm < lo ? 1 : 0;
  // a pulse that does not follow several increases is probably a bad reading (loose or dry strap): then no more increases
  if (run.zRef === null || bpm < run.zRef) run.zRef = bpm;
  if (bpm >= run.zRef + 3 || !dir) { run.zRef = bpm; run.zUps = 0; run.zHold = false; }
  if (dir !== run.zDir) { run.zDir = dir; run.zSince = run.time; }
  if (!dir || (dir > 0 && run.time < (run.zUpFrom || 0))) return;
  const danger = bpm >= b[4];   // in Z5: ease off sooner and more
  const outFor = run.time - run.zSince, since = run.time - run.zAdjAt;
  if (!(danger ? outFor >= 5 && since >= 10 : outFor >= 15 && since >= 30)) return;
  const inc = curIncline(), walk = run.kind === 'walk', cap = walk ? cfg.walkCap : cfg.cap, slowest = walk ? MIN_WALK_SPEED : MIN_ZONE_SPEED;
  const speedStep = () => {
    const from = machine.speed, to = dir < 0 ? Math.max(slowest, from - (danger ? 1 : 0.5)) : Math.min(cap, from + 0.5);
    if (dir < 0 ? to > from - 0.05 : to < from + 0.05) return false;
    setZoneSpeed(to, dir); return true;
  };
  const inclineStep = () => {
    if (dir < 0 ? inc <= 0 : inc >= MAX_INCLINE) return false;
    changeIncline(dir < 0 ? (danger ? -2 : -1) : bpm < lo - 10 ? 2 : 1); return true;
  };
  if (dir < 0) { run.zUps = 0; run.zRef = null; }
  else if (run.zUps >= 4) { if (!run.zHold) log('Zónatartás: négy nehezítés után sem emelkedett a pulzus (' + bpm + '), nem nehezít tovább'); run.zHold = true; return; }
  let done;
  if (run.kind === 'route') done = speedStep();
  else {
    const [main, side] = walk ? [inclineStep, speedStep] : [speedStep, inclineStep];
    const sideTurn = !danger && run.zTurn >= 4;
    done = sideTurn ? side() || main() : main() || side();
    if (done) run.zTurn = sideTurn ? 0 : run.zTurn + 1;
  }
  if (done && dir > 0) run.zUps++;
}
function setZoneSpeed(v, dir) {
  const from = machine.speed; v = Math.round(v * 10) / 10;
  tm.setSpeed(v); lastCmdAt = performance.now(); hold(v);
  run.zAdjAt = run.time; run.zSince = run.time;
  if (dir < 0) run.zDown++; else run.zUp++;
  run.zMin = Math.min(run.zMin ?? from, v); run.zMax = Math.max(run.zMax ?? from, v);
  showBanner(dir < 0 ? 'dn' : 'up', dir < 0 ? 'Magas pulzus · lassítás' : 'Alacsony pulzus · gyorsítás', num(from) + ' → ' + num(v) + ' km/h · fél perc múlva újra ránéz', 'sp');
  log('Zónatartás: ' + num(from) + ' → ' + num(v) + ' km/h (pulzus ' + hr.bpm + ')');
}
function changeIncline(delta) {
  const from = curIncline(), to = Math.max(0, Math.min(MAX_INCLINE, from + delta));
  if (to === from) return;
  if (routeIncline()) { run.inclineAdj += to - from; run.lastInclineSent = null; run.lastInclineAt = 0; inclineControl(); }   // shift the route's incline
  else { tm.setIncline(to); lastInclCmdAt = performance.now(); run.zInclCmd = to; hold(undefined, to); }
  run.zAdjAt = run.time; run.zSince = run.time;
  if (to < from) run.zDown++; else run.zUp++;
  run.zIMin = Math.min(run.zIMin ?? from, to); run.zIMax = Math.max(run.zIMax ?? from, to);
  showBanner(to < from ? 'dn' : 'up', to < from ? 'Magas pulzus · emelkedő le' : 'Alacsony pulzus · emelkedő fel', from + ' → ' + to + ' % · fél perc múlva újra ránéz', 'in');
  log('Zónatartás: emelkedő ' + from + ' → ' + to + ' % (pulzus ' + hr.bpm + ')');
}
function showBanner(kind, title, sub, box) { banner = { kind, title, sub, box: box || 'sp', until: performance.now() + 9000 }; renderHr(); }
$('zStrip').onclick = () => {
  if (!run || !run.zone) return;
  run.zoneOn = !run.zoneOn; run.zAdjAt = run.time; run.zSince = run.time; run.zDir = 0;
  if (!run.zoneOn) { run.inclineAdj = 0; run.lastInclineSent = null; }
  log('Zónatartás ' + (run.zoneOn ? 'be' : 'szünetel')); renderHr();
};
tm.addEventListener('state', e => {
  if (!run || run.finished) return;
  if (e.detail === 'lost' && !run.lostAt) { run.lostAt = performance.now(); run.lostSpeed = machine.speed; log('Kiesés kezdete, utolsó sebesség ' + num(machine.speed) + ' km/h'); }
  if (e.detail === 'connected' && run.lostAt) {
    const gap = (performance.now() - run.lostAt) / 1000;
    if (run.lostSpeed > 0.05 && (run.free || run.phase !== 'warm')) { if (cool) cool.left -= gap * TIME_SCALE; addDistance(run.lostSpeed, gap * TIME_SCALE, true); log('Pótolt táv ' + Math.round(run.lostSpeed / 3.6 * gap) + ' m (' + num(gap) + ' mp)'); }
    run.lostAt = 0; run.lastTick = 0; run.lastInclineSent = null;
  }
});

// ----- incline following -----
function inclineControl() {
  if (!run || run.finished || run.phase === 'warm' || run.mode === 0 || !run.autoIncline || !tm.connected || !route.hasEle) return;
  if (machine.speed <= 0.05) return;
  const now = performance.now();
  const g = gradeAt(route, run.dist + 25, 80);
  const target = Math.max(0, Math.min(MAX_INCLINE, Math.round(g * run.mode / 100) + (run.inclineAdj || 0)));
  run.inclineTarget = target;
  if (target !== run.lastInclineSent && now - run.lastInclineAt > 4000) {
    tm.setIncline(target); lastInclCmdAt = now;
    run.lastInclineSent = target; run.lastInclineAt = now;
  }
}
// A change on the treadmill's own buttons switches the app to manual incline until AUTO is tapped again.
function watchManualIncline(inc) {
  const prev = run.prevMachineIncline; run.prevMachineIncline = inc;
  if (!run.autoIncline || prev === null || inc === prev || run.lastInclineSent === null) return;
  const settling = performance.now() - run.lastInclineAt < 9000;
  const towardsTarget = Math.sign(run.lastInclineSent - prev) === Math.sign(inc - prev);
  if (settling && towardsTarget) return;
  if (inc !== run.lastInclineSent) { run.autoIncline = false; log('Kézi emelkedő a gépen: ' + inc + ' %, AUTO szünetel'); renderIncl(); }
}
function renderIncl() {
  const t = $('rAuto');
  if (!run || run.mode === 0) { t.className = 'tag off' + (run && run.zoneOn && run.zone && run.zoneBy !== 'speed' && hr.state !== 'idle' ? ' hidden' : ''); t.textContent = 'KI'; return; }
  t.className = 'tag ' + (run.autoIncline ? 'auto' : 'man'); t.textContent = run.autoIncline ? 'AUTO' : 'KÉZI';
}
$('inclBox').onclick = () => {
  if (!run || run.mode === 0) return;
  run.autoIncline = !run.autoIncline; run.lastInclineSent = null; run.lastInclineAt = 0;
  renderIncl(); log('Emelkedő-követés: ' + (run.autoIncline ? 'AUTO' : 'kézi'));
};

// ----- start / pause / finish -----
$('btnPlay').onclick = () => {
  if (!tm.connected) return;
  if (machine.speed > 0.05) { if (cool) cool.paused = true; tm.stop(); } else tm.start();
};
const MIN_SAVE = 100;   // metres: anything shorter is not worth a line in the Sheet unless it is finished on purpose
function runRecord(completed) {
  const r = run;
  const c = r.chunkStart, chunks = r.chunks.slice();
  if (r.dist - c.d > 1) chunks.push({ a: c.d, b: r.dist, pace: (r.time - c.t) / ((r.dist - c.d) / 1000) });
  const splits = r.kmTimes.map((t, i) => Math.round(t - (i ? r.kmTimes[i - 1] : 0)));
  const rec = { id: r.id, at: r.startedAt, routeId: r.routeId, routeName: r.routeName,
    dist: Math.round(r.dist), time: Math.round(r.time), climb: Math.round(r.climb), mode: r.mode, completed, total: Math.round(r.free ? r.dist : route.total), splits,
    chunks: chunks.map(c => [Math.round(c.a), Math.round(c.b), Math.round(c.pace), c.filled ? 1 : 0]), synced: false };
  if (r.free) { rec.free = true; rec.kind = r.kind; }
  if (r.hrTime >= 30) { rec.hrAvg = Math.round(r.hrSum / r.hrTime); rec.hrMax = r.hrMax; rec.zt = r.zt.slice(1).map(Math.round); }
  if (r.zone && (r.zDown || r.zUp || r.zMin !== null)) rec.zh = { z: r.zone, by: r.zoneBy || 'speed', dn: r.zDown, up: r.zUp, lo: r.zMin, hi: r.zMax, ilo: r.zIMin, ihi: r.zIMax };
  return rec;
}
// kept while the run is on (when the belt stops, and every half minute); the next start of the app saves it if it was never finished
function saveDraft() {
  if (!run || run.finished || run.dist < MIN_SAVE) return;
  run.draftAt = performance.now(); store.set('draft', runRecord(false));
}
function draftTick(moving, wasMoving, now) { if ((wasMoving && !moving) || now - (run.draftAt || 0) > 30000) saveDraft(); }
function adoptDraft() {
  const d = store.get('draft', null); if (!d) return;
  store.del('draft');
  if (allRuns().some(r => r.id === d.id)) return;
  saveLocalRun(d); log('A legutóbbi, le nem zárt futás elmentve: ' + kmStr(d.dist) + ' km, ' + clock(d.time));
}
window.addEventListener('pagehide', saveDraft);
function finishRun(completed) {
  if (!run || run.finished) return;
  run.finished = true; run.completed = completed;
  if (run.mode > 0 && tm.connected) tm.setIncline(0);
  const rec = shownRun = runRecord(completed);
  saveLocalRun(rec); store.del('draft');
  log('Futás vége: ' + kmStr(run.dist) + ' km, ' + clock(run.time) + (completed ? ' (célba ért)' : '') + (rec.hrAvg ? ' · pulzus átlag ' + rec.hrAvg + ', max ' + rec.hrMax : ''));
  banner = null;
  if (run.free) { cool = null; run.phase = 'done'; keepAwake(false); showEnd(rec); syncRuns(); }
  else { startCool(); syncRuns(); showDone(rec); }
}
// ----- cool-down: slow speed, flat, then the treadmill stops -----
// Free walk or run: part of the training, on the run screen. Route: after the finish, a line on the finish screen.
function startCool() {
  if (!tm.connected || machine.speed <= 0.05) return;
  cool = { left: cfg.cool * 60, last: 0, speed: run.kind === 'walk' ? cfg.coolWalk : cfg.coolSpeed, paused: false };
  if (run.free) { run.phase = 'cool'; run.phaseAt = performance.now(); banner = null; }
  tm.setIncline(0); tm.setSpeed(cool.speed); lastCmdAt = lastInclCmdAt = performance.now();
  log('Levezetés ' + cfg.cool + ' perc, ' + num(cool.speed) + ' km/h');
  if (run.free) render(); else $('dRunText').textContent = coolTxt();
}
const coolTxt = () => 'Levezetés · ' + clock(Math.max(0, cool.left)) + ' · ' + num(cool.speed) + ' km/h';
function coolTick(d, now) {   // route only
  if (!cool) { $('dRunText').textContent = 'A futópad még megy.'; return; }
  if (d.speed <= 0.05) { log('Levezetés vége: a gép megállt'); endCool(); return; }
  const dt = cool.last ? Math.min((now - cool.last) / 1000, 3) * TIME_SCALE : 0;
  cool.last = now; cool.left -= dt;
  $('dRunText').textContent = coolTxt();
  if (cool.left <= 0) { tm.stop(); log('Levezetés kész'); endCool(); }
}
function endCool() {
  cool = null; keepAwake(false);
  if (updatePending) setTimeout(() => checkUpdate('levezetés vége'), 400);
}
// ----- end of a free walk or run: the run screen stays, with the pulse statistics in place of the zone hold -----
function showEnd(rec) {
  $('run').classList.add('ended');
  $('endHr').classList.toggle('hidden', !rec.hrAvg);
  if (rec.hrAvg) renderPulse(rec, 'e');
  render(); updateSync();
}

// ================= DONE =================
let doneMap = null, doneLines = null;
const TROPHY = '<svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true"><path d="M4 2 h10 v3 a5 5 0 0 1 -10 0 Z M9 10 v4 M5.5 16 h7" fill="none" stroke="#0B0B0B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const FLAG = '<svg width="14" height="16" viewBox="0 0 16 18" aria-hidden="true"><path d="M3 17 V2 M3 2.5 h9 l-2 3 l2 3 h-9" fill="none" stroke="#0B0B0B" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const modeTxt = m => m ? m + ' %-os emelkedővel' : 'emelkedő nélkül';
const signedClock = d => (d < 0 ? '−' : '+') + clock(Math.abs(d));

function renderPulse(rec, p) {
  const zt = rec.zt || [], tot = zt.reduce((a, b) => a + b, 0) || 1, tz = rec.zh ? rec.zh.z : zt.indexOf(Math.max(...zt)) + 1;
  $(p + 'HrAvg').innerHTML = rec.hrAvg + '<small>bpm</small>';
  $(p + 'HrMax').innerHTML = rec.hrMax + '<small>bpm</small>';
  $(p + 'HrPct').textContent = Math.round((zt[tz - 1] || 0) / tot * 100) + ' %';
  $(p + 'HrPct').style.color = ZONE_COLOURS[tz];
  $(p + 'HrPctL').textContent = zn(tz) + ' zónában';
  $(p + 'ZTime').innerHTML = zt.map((x, i) => x > 0 ? `<i style="width:${(x / tot * 100).toFixed(1)}%;background:${ZONE_COLOURS[i + 1]}"></i>` : '').join('');
  $(p + 'ZLeg').innerHTML = zt.map((x, i) => x >= 1 ? `<span><i style="background:${ZONE_COLOURS[i + 1]}"></i>${zn(i + 1)} ${clock(x)}</span>` : '').join('');
}
const reward = new Reward({ stage: $('rwStage'), pop: $('rwPop'), medal: $('rwMedal'), rays: $('rwRays'), ring: $('rwRing'), bits: $('rwBits'), kicker: $('rwK'), title: $('rwT'), sub: $('rwS'), dots: $('rwDots') });
let rewardIsBadge = false;
// a route: the whole finish screen. A free walk or run: only the second screen, with the badges and splits.
function showDone(rec) {
  show('done'); $('done').classList.toggle('free', !!rec.free);
  const runs = allRuns(), res = routeResult(runs, rec), ev = evaluate(runs);
  const d = new Date(rec.at);
  $('dWhen').textContent = rec.free ? 'Edzés vége · ' + d.toTimeString().slice(0, 5) : (rec.completed ? 'Célba értél · ' : 'Futás vége · ') + d.toTimeString().slice(0, 5) + ' · ' + (rec.mode ? rec.mode + ' %' : 'emelkedő nélkül');
  $('dName').textContent = rec.routeName;
  const pill = $('dBadge');
  pill.className = 'badge' + (res.kind === 'partial' && !rec.free ? ' grey' : '');
  pill.innerHTML = rec.free ? 'EDZÉS VÉGE' : res.kind === 'record' ? TROPHY + 'ÚJ PÁLYACSÚCS' : res.kind === 'first' ? FLAG + 'ELSŐ TELJESÍTÉS' : res.kind === 'partial' ? 'FUTÁS VÉGE' : 'CÉLBA ÉRTÉL';
  $('dTime').textContent = clock(rec.time);
  $('dKm').innerHTML = kmStr(rec.dist) + '<span class="u">km</span>';
  $('dPace').textContent = paceStr(rec.time / (rec.dist / 1000));
  $('dClimb').innerHTML = '+' + rec.climb + '<span class="u">m</span>';
  $('doneMapWrap').classList.toggle('hidden', !!rec.free);
  if (!rec.free)
  $('dCompare').innerHTML =
    res.kind === 'record' ? `<b class="neon">${signedClock(res.delta)}</b>&nbsp; az eddigi legjobbadhoz (${clock(res.prevBest)})`
    : res.kind === 'slower' ? `<b>${signedClock(res.delta)}</b>&nbsp; a pályacsúcshoz képest (${clock(res.prevBest)}) · ${res.rank}. legjobb időd`
    : res.kind === 'first' ? `Első teljes futásod ezen az útvonalon ${modeTxt(rec.mode)}. Ez most a pályacsúcs, legközelebb ehhez méred magad.`
    : 'Nem értél célba: a pályacsúcs csak a teljes útvonallal számít.' + (res.prevBest ? ` Pályacsúcs: ${clock(res.prevBest)}.` : '');
  const fastest = rec.splits && rec.splits.length ? Math.min(...rec.splits) : null;
  $('dFast').textContent = fastest ? paceStr(fastest) : '–';

  // new badges and personal records from this run
  const fresh = ev.badges.filter(b => b.earnedRun === rec.id);
  const secColour = Object.fromEntries(SECTIONS.map(s => [s.id, s.colour]));
  $('dNewWrap').classList.toggle('hidden', !fresh.length || !!rec.free);
  if (rec.free) {
    rewardIsBadge = fresh.length > 0;
    reward.play(fresh.length ? fresh.map((b, i) => ({ title: b.title, sub: b.sec === 'tav' ? 'Összesen ennyit már megtettél a gépen' : b.sec === 'szint' ? 'Összesen ennyit már megmásztál' : b.sub === 'ma' ? 'Megszerezve ma' : b.sub, colour: secColour[b.sec], mk: b.mk, kicker: fresh.length > 1 ? 'Új jelvény · ' + (i + 1) + '/' + fresh.length : 'Új jelvény' }))
      : [medalOfTheDay(rec, runs, zn, z => ZONE_COLOURS[z])]);
  }
  $('dNewTitle').textContent = fresh.length === 1 ? '1 új jelvény' : fresh.length + ' új jelvény';
  $('dNew').innerHTML = fresh.map(b => `<div class="nb">${medalSvg(secColour[b.sec], b.mk, 'done', 0, 60)}<div class="t">${esc(b.title)}</div><div class="s">${esc(b.sub)}</div></div>`).join('');
  const prs = ev.prEvents.filter(p => p.run === rec.id && p.prev !== null);
  $('dPRs').innerHTML = prs.length ? '<div class="sec-title">Új egyéni csúcs</div><div class="prlist">' + prs.map(p => `<div class="pr"><span>${PR_LABELS[p.k]}</span><span class="newpill">ÚJ</span><b>${prValue(p.k, p.v)}</b></div>`).join('') + '</div>' : '';

  // km splits, coloured like the map
  const sp = (rec.splits || []).slice();
  const rest = rec.dist - sp.length * 1000, restTime = rec.time - sp.reduce((a, b) => a + b, 0);
  const rows = sp.map((t, i) => ({ label: (i + 1) + '. km', pace: t }));
  if (rest > 100 && restTime > 0) rows.push({ label: '+' + num(rest / 1000, 2) + ' km', pace: restTime / (rest / 1000) });
  $('dSplitsWrap').classList.toggle('hidden', rows.length < 2);
  if (rows.length >= 2) {
    const avg = rec.time / (rec.dist / 1000), lo = Math.min(...rows.map(r => r.pace)), hi = Math.max(...rows.map(r => r.pace));
    $('dSplits').innerHTML = rows.map(r => `<div class="split${r.pace === lo && sp.length > 1 ? ' fast' : ''}"><span class="l">${r.label}</span><span class="bar"><i style="width:${(45 + 55 * (hi > lo ? (hi - r.pace) / (hi - lo) : 1)).toFixed(0)}%;background:${paceColour(r.pace, avg)}"></i></span><b>${paceStr(r.pace)}</b></div>`).join('');
  }
  // pulse
  $('dHrWrap').classList.toggle('hidden', !rec.hrAvg);
  if (rec.hrAvg) {
    renderPulse(rec, 'd');
    $('dZHold').classList.toggle('hidden', !rec.zh);
    if (rec.zh) {
      $('dZHoldT').textContent = 'Zónatartás · ' + zn(rec.zh.z);
      const byIncl = rec.zh.by === 'incline';
      $('dZHoldS').textContent = rec.zh.dn || rec.zh.up ? rec.zh.dn + '× könnyített, ' + rec.zh.up + '× nehezített' : 'Nem kellett állítania';
      const rng = (a, c, f, u) => a == null ? '–' : (Math.abs(c - a) < 0.05 ? f(a) : f(a) + '–' + f(c)) + u;
      $('dZHoldR').textContent = byIncl ? rng(rec.zh.ilo, rec.zh.ihi, x => x, ' %') : rng(rec.zh.lo, rec.zh.hi, num, '');
      $('dZHoldU').textContent = byIncl ? 'emelkedő között' : rec.zh.by === 'both' && rec.zh.ilo != null ? 'km/h · ' + rng(rec.zh.ilo, rec.zh.ihi, x => x, ' %') + ' emelkedő' : 'km/h között';
    }
  }
  updateSync();
  // coloured route on a small map
  setTimeout(() => {
    if (!window.L || rec.free) return;
    if (!doneMap) { doneMap = L.map('doneMap', { zoomControl: false, zoomSnap: 0.1, attributionControl: true, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false }); addBaseLayer(doneMap); doneLines = L.layerGroup().addTo(doneMap); }
    doneLines.clearLayers(); // the route lines only; the base map stays
    doneMap.invalidateSize();
    const all = L.polyline(route.samples.map(p => [p.lat, p.lon]), { color: '#fff', opacity: .3, weight: 5 }).addTo(doneLines);
    const avg = rec.time / (rec.dist / 1000);
    for (const c of run.chunks) L.polyline(segmentLatLngs(c.a, c.b), { color: c.filled ? '#BDBDBD' : paceColour(c.pace, avg), weight: 6, lineCap: 'round' }).addTo(doneLines);
    doneMap.fitBounds(all.getBounds(), { padding: [20, 20] });
  }, 60);
  if (!cool) keepAwake(false);   // in the cool-down the screen stays on: a locked phone could not stop the belt at its end
}
$('btnDone').onclick = () => { reward.stop(); run = null; shownRun = null; restoreRoute(); show('home'); goStep(2); setConnUI(); renderRouteCard(); renderBadgeCard(); };
$('btnDoneStop').onclick = () => { tm.stop(); endCool(); };
$('dNewWrap').onclick = () => openBadges('done');
$('reward').onclick = () => { if (rewardIsBadge) openBadges('done'); };

// ================= BADGES =================
let badgesFrom = 'home', badgeFilter = 'all';
function seenBadges() { return new Set(store.get('badgesSeen', [])); }
function renderBadgeCard() {
  const ev = evaluate(allRuns()), seen = seenBadges();
  const got = ev.badges.filter(b => b.state === 'done'), nNew = got.filter(b => !seen.has(b.id)).length;
  $('hBadgeNew').innerHTML = nNew ? `<span class="newpill">${nNew} új</span>` : '';
  $('hKm').textContent = num(ev.S.dist / 1000, ev.S.dist >= 100000 ? 0 : 1);
  $('hRuns').textContent = ev.S.count;
  $('hClimb').textContent = thousands(ev.S.climb);
  $('hBar').style.width = ev.nextDist ? (ev.nextDist.progress * 100).toFixed(1) + '%' : '100%';
  $('hNext').textContent = !ev.S.count ? 'Még nincs futásod. Az első jelvény 10 km-nél jár.' : ev.nextDist ? 'Következő jelvény: ' + ev.nextDist.badge.title + ' · ' + ev.nextDist.left : 'Minden táv-jelvény megvan.';
}
function openBadges(from) {
  badgesFrom = from || 'home';
  show('badges');
  renderBadges();
}
function closeBadges() {
  const ev = evaluate(allRuns());
  store.set('badgesSeen', ev.badges.filter(b => b.state === 'done').map(b => b.id));
  show(badgesFrom === 'done' && shownRun ? 'done' : 'home');
  renderBadgeCard();
}
function renderBadges() {
  const ev = evaluate(allRuns()), seen = seenBadges();
  const got = ev.badges.filter(b => b.state === 'done'), going = ev.badges.filter(b => b.state === 'progress');
  const nNew = got.filter(b => !seen.has(b.id)).length;
  $('bSummary').innerHTML = got.length + ' / ' + ev.badges.length + ' megszerezve' + (nNew ? ` · <span class="neon">${nNew} új</span>` : '');
  $('bKm').textContent = num(ev.S.dist / 1000, ev.S.dist >= 100000 ? 0 : 1);
  $('bRuns').textContent = ev.S.count;
  $('bClimb').textContent = thousands(ev.S.climb);
  $('bBar').style.width = ev.nextDist ? (ev.nextDist.progress * 100).toFixed(1) + '%' : '100%';
  $('bNext').textContent = ev.nextDist ? 'Következő jelvény: ' + ev.nextDist.badge.title + ' · ' + ev.nextDist.left : 'Minden táv-jelvény megvan.';
  const chips = { all: 'Mind · ' + ev.badges.length, done: 'Megszerzett · ' + got.length, progress: 'Folyamatban · ' + going.length };
  $('bChips').innerHTML = Object.keys(chips).map(k => `<button data-f="${k}" class="${badgeFilter === k ? 'on' : ''}">${chips[k]}</button>`).join('');
  $('bChips').querySelectorAll('button').forEach(b => { b.onclick = () => { badgeFilter = b.dataset.f; renderBadges(); }; });
  $('bSections').innerHTML = SECTIONS.map(sec => {
    const all = ev.badges.filter(b => b.sec === sec.id), items = all.filter(b => badgeFilter === 'all' || b.state === badgeFilter);
    if (!items.length) return '';
    const n = all.filter(b => b.state === 'done').length;
    return `<div class="bsec"><div class="bhead"><span class="sq" style="background:${sec.colour}"></span><b>${sec.name}</b><span class="muted small">${sec.sub}</span><span class="cnt">${n} / ${all.length}</span></div>
      <div class="bgrid">${items.map(b => { const isNew = b.state === 'done' && !seen.has(b.id); return `<div class="bitem ${b.state}"><div class="m">${medalSvg(sec.colour, b.mk, b.state, b.progress, 60)}${isNew ? '<span class="nw">ÚJ</span>' : ''}</div><div class="t">${esc(b.title)}</div><div class="s${isNew ? ' neon' : ''}">${esc(b.sub)}</div></div>`; }).join('')}</div></div>`;
  }).join('');
  const prKeys = Object.keys(PR_LABELS).filter(k => ev.prs[k]);
  $('bPRs').innerHTML = prKeys.length ? prKeys.map(k => `<div class="pr"><span>${PR_LABELS[k]}</span><span class="muted small">${dateTxt(ev.prs[k].at)}</span><b>${prValue(k, ev.prs[k].v)}</b></div>`).join('')
    : '<div class="note">Az első futásod után itt látod a leggyorsabb kilométeredet, a leghosszabb futásodat és a többi csúcsot.</div>';
  $('bRoutes').innerHTML = ev.routeBests.length ? ev.routeBests.map(r => `<div class="pr"><span class="rn">${esc(r.name)}<small>${r.mode ? r.mode + ' %' : 'emelkedő nélkül'} · ${r.count} futás</small></span><b>${clock(r.time)}</b></div>`).join('')
    : '<div class="note">Ha végigfutsz egy útvonalat, itt látod a legjobb idődet rajta, emelkedő-beállításonként.</div>';
}
$('badgeCard').onclick = () => openBadges('home');
$('btnBadgesBack').onclick = closeBadges;


// ================= LOOP =================
const ICON_PAUSE = '<svg width="22" height="26" viewBox="0 0 30 34" aria-hidden="true"><rect x="2" y="1" width="9" height="32" rx="2" fill="#0B0B0B"/><rect x="19" y="1" width="9" height="32" rx="2" fill="#0B0B0B"/></svg>';
const ICON_PLAY = '<svg width="24" height="26" viewBox="0 0 30 34" style="margin-left:4px" aria-hidden="true"><path d="M5 2 L28 17 L5 32 Z" fill="#0B0B0B"/></svg>';
function render() {
  if (!run) return;
  const warm = run.phase === 'warm';
  // a run without a route shows the warm-up countdown in its own panel; the big number stays the distance
  $('rKm').textContent = warm && !route.free ? clock(Math.max(0, run.warmLeft)) : kmStr(Math.min(run.dist, route.total));
  $('rTotal').textContent = warm && !route.free ? 'bemelegítés' : route.free ? 'km' : '/ ' + kmStr(route.total);
  $('rTime').textContent = clock(run.time);
  $('rPace').textContent = run.dist > 30 ? paceStr(run.time / (run.dist / 1000)) : '–';
  $('rClimb').textContent = '+' + Math.round(run.climb);
  $('rLeft').textContent = kmStr(Math.max(0, route.total - run.dist)) + ' km';
  const moving = machine.speed > 0.05, play = $('btnPlay');
  if (play.dataset.on !== String(moving)) { play.dataset.on = moving; play.innerHTML = moving ? ICON_PAUSE : ICON_PLAY; play.setAttribute('aria-label', moving ? 'Szünet' : 'Indítás'); }
  const ended = run.phase === 'done', coolNow = run.phase === 'cool';
  $('btnEnd').textContent = ended ? 'Tovább' : !run.everMoved || (coolNow && moving) ? 'Leállítás' : moving ? 'Végeztem · levezetés' : 'Végeztem';
  $('btnEnd').classList.toggle('primary', ended);
  // only when there is something to know: what comes back after a pause, or a belt that did not start
  if (!ended) $('rHint').textContent = moving || coolNow ? '' : run.started ? (run.held ? 'Folytatáskor visszaáll: ' + heldTxt() : '')
    : Date.now() - run.startedAt > 8000 ? 'Nem indult el a gép? Nyomd meg a lejátszás gombot vagy a gép START gombját.' : '';
  renderIncl();
  // climb chip
  const nc = route.free ? null : nextClimb(route, run.dist);
  const chip = $('chipClimb');
  if (nc && nc.startIn < 1500) {
    chip.classList.remove('hidden');
    chip.innerHTML = nc.inside ? `Emelkedőn · még <b>+${Math.max(1, Math.round(nc.rise))} m</b>` : `Emelkedő <b>${Math.round(nc.startIn / 10) * 10} m</b> múlva · +${Math.round(nc.rise)} m`;
  } else chip.classList.add('hidden');
  renderHr();
  if (route.free) {
    const t = warm ? Math.max(0, run.warmLeft) : coolNow ? Math.max(0, cool.left) : run.time;
    $('rKmF').textContent = kmStr(run.dist);
    $('rPaceF').textContent = run.dist > 30 ? paceStr(run.time / (run.dist / 1000)) : '–';
    $('rClimbF').textContent = Math.round(run.climb);
    $('rTimeL').textContent = warm ? 'Bemelegítés' : coolNow ? 'Levezetés' : 'Idő';
    $('rTimeF').textContent = clock(t); $('rTimeF').classList.toggle('long', t >= 3600);
    $('rTimeU').textContent = warm ? 'utána ' + num(run.runSpeed) + ' km/h' : coolNow ? 'utána megáll a gép' : '';
    return;
  }
  // record ghost
  const showGhost = ghost && !warm && run.everMoved && run.dist > 30;
  $('chipGhost').classList.toggle('hidden', !showGhost);
  if (showGhost) {
    const delta = run.time - ghostTimeAt(run.dist), el = $('rGhost');
    el.textContent = signedClock(Math.round(delta)); el.className = delta <= 0 ? 'ahead' : 'behind';
  }
  if (ghostMarker) {
    ghostMarker.setOpacity(showGhost ? 1 : 0);
    if (showGhost) { const g = posAt(route, Math.min(route.total, ghostDistAt(run.time))); ghostMarker.setLatLng([g.lat, g.lon]); }
  }
  // map position
  if (meMarker) {
    const p = posAt(route, run.dist);
    meMarker.setLatLng([p.lat, p.lon]);
    if (!markerEl) markerEl = document.getElementById('meDot');
    if (Date.now() > followPausedUntil && map) {
      if (map.getZoom() < 15) map.setView([p.lat, p.lon], 16, { animate: false });
      else map.panTo([p.lat, p.lon], { animate: true, duration: .8 });
    }
  }
  updateProfile();
}
// pulse on the run screen: the stat, the zone strip, the speed tag and the banner over the map
function renderHr() {
  if (!run) return;
  const st = hr.state, fresh = hr.fresh, has = fresh || run.hrTime > 0 || (!!run.zone && st !== 'idle'), b = zoneBounds(cfg.maxHr);
  const z = fresh ? zoneOf(hr.bpm, cfg.maxHr) : 0;
  $('rHrStat').classList.toggle('hidden', !has);
  $('rStats').classList.toggle('hr', has);
  $('rHr').textContent = $('rHrF').textContent = fresh ? hr.bpm : '–';
  $('hrBox').classList.toggle('hidden', !has); $('ctlTop').classList.toggle('three', has); $('rHrF').style.color = z > 1 ? ZONE_COLOURS[z] : '';
  $('rHr').style.color = z ? ZONE_COLOURS[z] : '';
  $('rHrL').innerHTML = z ? 'Pulzus <i class="zdot" style="background:' + ZONE_COLOURS[z] + '"></i>' : 'Pulzus';
  const strip = !!run.zone && st !== 'idle';
  $('zStrip').classList.toggle('hidden', !strip);
  let tag = '', boxCls = '', itag = '', iboxCls = '';
  const now = performance.now();
  if (banner && now > banner.until) banner = null;
  if (strip) {
    const lo = b[run.zone - 1], hi = b[run.zone];
    $('zRange').textContent = zn(run.zone) + (route.free ? '' : ' · ' + lo + '–' + hi + ' bpm');
    [...$('zBar').querySelectorAll('i')].forEach((el, i) => { el.style.background = ZONE_COLOURS[i + 1]; el.classList.toggle('t', i + 1 === run.zone); });
    [...$('zLab').querySelectorAll('span')].forEach((el, i) => { el.classList.toggle('t', i + 1 === run.zone); el.style.color = i + 1 === run.zone ? ZONE_COLOURS[run.zone] : ''; el.textContent = i + 1 === run.zone ? zn(run.zone) : ''; });
    const mk = $('zMark');
    mk.classList.toggle('hidden', !fresh);
    if (fresh) {
      const zz = Math.max(1, z), f = hr.bpm < b[0] ? 0 : Math.min(1, (hr.bpm - b[zz - 1]) / (b[zz] - b[zz - 1]));
      mk.style.left = (((zz - 1) + f) / 5 * 100).toFixed(1) + '%';
    }
    const out = run.zDir && run.phase === 'run' && fresh ? Math.round(run.time - run.zSince) : 0;
    $('zState').innerHTML = !run.zoneOn ? '<span class="tag off">SZÜNETEL</span>'
      : !fresh ? '<span class="ztxt">nincs pulzusjel</span>'
      : run.phase === 'warm' ? '<span class="ztxt">bemelegítés után</span>'
      : run.phase !== 'run' ? '<span class="ztxt">levezetés</span>'
      : hr.bpm > hi ? `<span class="ztxt hi">${out} mp a zóna fölött</span>` : hr.bpm < lo ? `<span class="ztxt lo">${out} mp a zóna alatt</span>` : '<span class="tag auto">BE</span>';
    if (run.zoneOn && run.phase === 'run') {
      const by = run.zoneBy || 'speed', act = banner && banner.kind !== 'warn' ? banner : null;
      const spOn = by !== 'incline', inOn = by !== 'speed';
      if (act && act.box === 'sp') { tag = route.free ? (act.kind === 'dn' ? 'LE' : 'FEL') : act.kind === 'dn' ? 'LASSÍT' : 'GYORSÍT'; boxCls = act.kind; } else if (spOn && !route.free) tag = zn(run.zone).toUpperCase();
      if (act && act.box === 'in') { itag = act.kind === 'dn' ? 'LE' : 'FEL'; iboxCls = act.kind; } else if (inOn && !route.free) itag = zn(run.zone).toUpperCase();
    }
  }
  const t = $('rSpTag');
  t.textContent = tag; t.className = 'sptag ' + (boxCls || 'z') + (tag ? '' : ' hidden');
  $('spBox').classList.toggle('dn', boxCls === 'dn'); $('spBox').classList.toggle('up', boxCls === 'up');
  $('rMode').classList.toggle('hidden', !!itag);
  const it = $('rInTag');
  it.textContent = itag; it.className = 'sptag ' + (iboxCls || 'z') + (itag ? '' : ' hidden');
  $('inclBox').classList.toggle('dn', iboxCls === 'dn'); $('inclBox').classList.toggle('up', iboxCls === 'up');
  let ban = banner;
  if (!ban && strip && run.zoneOn && run.phase === 'run' && run.zHold && fresh) ban = { kind: 'warn', title: 'A pulzus nem emelkedik', sub: 'Nem nehezít tovább · nézd meg, jól áll-e a pánt' };
  if (!ban && strip && run.zoneOn && run.phase === 'run' && run.everMoved && !fresh) ban = { kind: 'warn', title: 'Nincs pulzusjel', sub: st === 'lost' ? 'A pánt kiesett · a sebesség marad, amíg vissza nem jön' : 'Nincs bőrkontaktus · nedvesítsd meg a pántot' };
  $('hrBan').classList.toggle('hidden', !ban);
  $('mapWrap').classList.toggle('ban', !!ban);
  if (route.free && strip) {   // no map to lay the banner over: it has its own line in the zone block
    const inZ = run.zt[run.zone], goal = 'Cél: ' + b[run.zone - 1] + '–' + b[run.zone] + ' bpm';
    $('zInfo').className = 'zinfo freeonly ' + (ban ? ban.kind : '');
    $('zInfoT').textContent = ban ? ban.title : run.hrTime > 0 ? 'Zónában ' + clock(inZ) + ' · ' + Math.round(inZ / run.hrTime * 100) + ' %' : goal;
    $('zInfoS').textContent = ban ? ban.sub : run.hrTime > 0 ? goal : '';
  }
  if (ban) { $('hrBan').className = 'hrban ' + ban.kind; $('hrBanT').textContent = ban.title; $('hrBanS').textContent = ban.sub; }
}
setInterval(() => {
  if (run && !run.finished) {
    inclineControl(); zoneControl(); render();
  }
}, 1000);

// ================= SCREEN AWAKE =================
let wakeLock = null;
async function keepAwake(on) {
  try { if (navigator.bluetooth && typeof navigator.bluetooth.setScreenDimEnabled === 'function') await navigator.bluetooth.setScreenDimEnabled(!on); } catch (e) { log('Bluefy ébrentartás: ' + errText(e)); }
  try {
    if ('wakeLock' in navigator) {
      if (on && !document.hidden) { wakeLock = await navigator.wakeLock.request('screen'); }
      if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
    }
  } catch (e) { log('Wake Lock: ' + errText(e)); }
}
// no pinch zoom: iOS ignores the viewport setting, so its own gesture events and two-finger moves are stopped too
['gesturestart', 'gesturechange'].forEach(t => document.addEventListener(t, e => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
document.addEventListener('visibilitychange', () => {
  log(document.hidden ? 'Az app háttérbe került' : 'Az app újra előtérben');
  if (!document.hidden && (cool || run && !run.finished)) keepAwake(true);
});

// ================= LOG SHEET =================
$('btnLog').onclick = () => { $('logText').textContent = logLines.join('\n'); $('logSheet').classList.remove('hidden'); };
$('btnCloseLog').onclick = () => $('logSheet').classList.add('hidden');
$('btnCopyLog').onclick = async () => {
  const txt = 'Runaway napló\n' + navigator.userAgent + '\n\n' + logLines.join('\n');
  try { await navigator.clipboard.writeText(txt); $('btnCopyLog').textContent = 'Kimásolva ✓'; }
  catch (e) { if (navigator.share) { try { await navigator.share({ text: txt }); } catch (x) {} } }
  setTimeout(() => $('btnCopyLog').textContent = 'Másolás', 2000);
};

// ================= START-UP =================
$('btnGo').onclick = () => { if (route && tm.connected) startRun(); };
log('Runaway indul · változat ' + BUILD + (DEMO ? ' (demó, ' + TIME_SCALE + '× idő)' : '') + ' · ' + navigator.userAgent);
takeLinkFromAddress();
migrateRuns();
setMode(mode);
// demo only: ?demo&gpx=teszt/margitsziget.gpx loads a GPX from this site
const DEMO_GPX = DEMO && /^[\w\-/]+\.gpx$/.test(params.get('gpx') || '') ? params.get('gpx') : null;
(DEMO_GPX ? fetch(DEMO_GPX).then(r => r.text()).then(text => loadRoute({ type: 'file', text, name: DEMO_GPX.split('/').pop() }, true)).catch(() => false)
  : routeSrc ? loadRoute(routeSrc, true) : Promise.resolve(false)).then(ok => {
  if (!ok) { route = null; routeSrc = null; store.del('routeSrc'); renderRouteCard(); setConnUI(); }
});
store.del('current'); // left by an older version
adoptDraft();
goStep(2);
setConnUI();
// the newest version first, then the treadmill (a reload would cut the link)
checkUpdate('indulás').then(reloading => { if (!reloading) autoConnect(); });
try { const t = sessionStorage.getItem('rwUpdTo'); if (t && t === BUILD) { sessionStorage.removeItem('rwUpdTo'); log('Frissítve erre a változatra'); } } catch (e) { }
renderSettings();
setHrUI();
renderBadgeCard();
if (cloud.linked) { refreshLibrary(); syncRuns(); }
window.addEventListener('online', () => syncRuns());
setInterval(() => { if (!syncing && pendingRuns().length && !run) syncRuns(); }, 120000);
// ----- demo panel: speed up the clock, nudge the pretend pulse -----
if (DEMO) {
  $('demoCard').classList.remove('hidden'); $('demoFab').classList.remove('hidden');
  let renderDemo = () => {
    document.querySelectorAll('#demoXSeg button').forEach(b => b.classList.toggle('on', Number(b.dataset.x) === TIME_SCALE));
    $('demoHrVal').textContent = (hr.offset > 0 ? '+' : '') + hr.offset;
    $('demoState').textContent = TIME_SCALE + '× idő · pulzus ' + (hr.offset > 0 ? '+' : '') + hr.offset;
  };
  const openDemo = () => { renderDemo(); $('demoSheet').classList.remove('hidden'); };
  $('btnDemo').onclick = openDemo; $('demoFab').onclick = openDemo;
  $('btnDemoClose').onclick = () => $('demoSheet').classList.add('hidden');
  document.querySelectorAll('#demoXSeg button').forEach(b => b.onclick = () => { TIME_SCALE = Number(b.dataset.x); hr.timeScale = TIME_SCALE; log('Demó: ' + TIME_SCALE + '× idő'); renderDemo(); });
  $('demoHrDn').onclick = () => { hr.offset -= 10; renderDemo(); };
  const renderMachine = () => { const s = tm.sim; $('demoSpVal').textContent = s.running ? num(s.target) : '–'; $('demoInVal').textContent = s.running ? s.inclineTarget : '–'; ['demoSpDn', 'demoSpUp', 'demoInDn', 'demoInUp'].forEach(id => { $(id).disabled = !s.running; }); };
  $('demoSpDn').onclick = () => { tm.press('speed', -0.5); renderMachine(); };
  $('demoSpUp').onclick = () => { tm.press('speed', 0.5); renderMachine(); };
  $('demoInDn').onclick = () => { tm.press('incline', -1); renderMachine(); };
  $('demoInUp').onclick = () => { tm.press('incline', 1); renderMachine(); };
  tm.addEventListener('data', () => { if (!$('demoSheet').classList.contains('hidden')) renderMachine(); });
  const renderDemo0 = renderDemo; renderDemo = () => { renderDemo0(); renderMachine(); };
  $('demoHrUp').onclick = () => { hr.offset += 10; renderDemo(); };
  renderDemo();
}
if (DEMO) window.__runaway = { tm, hr, cloud, get cfg() { return cfg; }, get run() { return run; }, get route() { return route; }, get lib() { return lib; }, store, checkUpdate, endWarm, get updatePending() { return updatePending; } };
