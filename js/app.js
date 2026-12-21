// Runaway – step 1: pick a route, connect the treadmill, run it on the map with the incline following the route.
import { parseGpx, buildRoute, fillElevation, posAt, gradeAt, nextClimb } from './route.js';
import { Treadmill, DemoTreadmill, MAX_INCLINE, MAX_SPEED, errText } from './treadmill.js';

const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
const TIME_SCALE = DEMO ? Math.max(1, Number(params.get('x') || 1)) : 1;
const $ = id => document.getElementById(id);
const store = {
  get(k, d) { try { const v = localStorage.getItem('runaway.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('runaway.' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('runaway.' + k); } catch (e) {} },
};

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
const tm = DEMO ? new DemoTreadmill(log, { speed: Number(params.get('speed') || 10.5) }) : new Treadmill(log);
let route = null, routeSrc = store.get('routeSrc', { type: 'builtin', file: 'normafa-kilato-minta.gpx' });
let mode = store.get('mode', 100);
let machine = { speed: 0, incline: 0, at: 0 };
let run = null;          // the run in progress
let lastSaved = 0;

function show(id) {
  ['home', 'run', 'done'].forEach(s => $(s).classList.toggle('hidden', s !== id));
  if (id === 'run' && map) setTimeout(() => map.invalidateSize(), 50);
}

// ================= HOME =================
function setConnUI() {
  const st = tm.state;
  const txt = st === 'connected' ? (tm.device && tm.device.name || 'Futópad') + ' · kapcsolódva' : st === 'connecting' ? 'Csatlakozás…' : st === 'lost' ? 'Újracsatlakozás…' : 'Nincs futópad';
  $('hDot').className = 'dot ' + (st === 'connected' ? 'on' : st === 'idle' ? '' : 'warn');
  $('hConn').textContent = txt;
  $('rDot').className = 'dot ' + (st === 'connected' ? 'on' : 'warn');
  $('rConn').textContent = st === 'connected' ? 'BH i.F2W' : st === 'lost' ? 'megszakadt' : 'csatlakozás…';
  $('tmText').textContent = st === 'connected' ? 'Kapcsolódva: ' + (tm.device && tm.device.name || 'futópad') + '. A gép gombjai is működnek.'
    : st === 'lost' ? 'A kapcsolat megszakadt, újracsatlakozás folyamatban…'
    : st === 'connecting' ? 'Csatlakozás…'
    : tm.available ? 'Kapcsold be a futópadot. Az nRF Connect és a gép saját appja legyen bezárva.' : 'Ezt az oldalt a Bluefy böngészőben nyisd meg, mert csak ott van Bluetooth.';
  renderTmButtons();
  $('btnGo').disabled = !(route && st === 'connected');
  $('homeHint').textContent = !route ? '' : st !== 'connected' ? 'Indulás előtt csatlakozz a futópadhoz.' : '';
  $('lostBanner').classList.toggle('hidden', !(run && st === 'lost'));
  if (markerEl) markerEl.classList.toggle('lost', st === 'lost');
}
async function renderTmButtons() {
  const box = $('tmBtns');
  if (tm.state === 'connected') { box.innerHTML = '<button id="btnDisc">Bontás</button>'; $('btnDisc').onclick = () => tm.disconnect(); return; }
  if (tm.state !== 'idle') { box.innerHTML = ''; return; }
  const known = tm.available ? await tm.knownDevice() : null;
  box.innerHTML = '';
  if (known) {
    const q = document.createElement('button'); q.className = 'primary wide'; q.textContent = 'Csatlakozás: ' + (known.name || 'ismert gép');
    q.onclick = () => tm.use(known, true); box.appendChild(q);
    const o = document.createElement('button'); o.textContent = 'Másik gép'; o.onclick = () => pickDevice(); box.appendChild(o);
  } else {
    const b = document.createElement('button'); b.className = 'primary wide'; b.textContent = 'Csatlakozás a futópadhoz'; b.disabled = !tm.available;
    b.onclick = () => pickDevice(); box.appendChild(b);
  }
}
function pickDevice() {
  try { tm.pick().catch(e => log('Választás: ' + errText(e))); } catch (e) { log('Választás: ' + errText(e)); }
}
tm.addEventListener('state', setConnUI);

// ----- route loading -----
async function loadRoute(src, silent) {
  try {
    let text;
    if (src.type === 'builtin') {
      const res = await fetch('routes/' + src.file, { cache: 'no-cache' });
      if (!res.ok) throw new Error('A mintaútvonal nem tölthető be.');
      text = await res.text();
    } else text = src.text;
    const meta = parseGpx(text);
    const r = buildRoute(meta, src.type === 'builtin' ? 'builtin:' + src.file : null);
    if (!r.hasEle) {
      $('routeSub').textContent = 'Magasság pótlása…';
      try { await fillElevation(r); } catch (e) { log('Magasság: ' + errText(e)); }
    }
    route = r; routeSrc = src;
    if (src.type === 'file' && src.text.length < 1500000) store.set('routeSrc', src); else if (src.type === 'builtin') store.set('routeSrc', src);
    renderRouteCard();
    log('Útvonal: ' + route.name + ' · ' + kmStr(route.total) + ' km');
  } catch (e) {
    if (!silent) alert(errText(e));
    log('Útvonal hiba: ' + errText(e));
    if (src.type !== 'builtin') loadRoute({ type: 'builtin', file: 'normafa-kilato-minta.gpx' }, true);
  }
  setConnUI();
}
function routeShapeSvg(r, w, h, pad = 14) {
  const s = r.samples, cosL = Math.cos(s[0].lat * Math.PI / 180);
  const xs = s.map(p => p.lon * cosL), ys = s.map(p => -p.lat);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const k = Math.min((w - 2 * pad) / ((maxX - minX) || 1e-9), (h - 2 * pad) / ((maxY - minY) || 1e-9));
  const ox = (w - (maxX - minX) * k) / 2, oy = (h - (maxY - minY) * k) / 2;
  const pts = s.filter((_, i) => i % 2 === 0 || i === s.length - 1).map((p, i) => ((p.lon * cosL - minX) * k + ox).toFixed(1) + ',' + ((-p.lat - minY) * k + oy).toFixed(1)).join(' ');
  const first = pts.split(' ')[0].split(',');
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="#000" stroke-opacity=".5" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><polyline points="${pts}" fill="none" stroke="#F2F2F2" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${first[0]}" cy="${first[1]}" r="6" fill="#fff" stroke="#0b0b0b" stroke-width="2"/></svg>`;
}
function renderRouteCard() {
  const w = Math.max(280, $('routeThumb').clientWidth || 340);
  $('routeThumb').innerHTML = routeShapeSvg(route, w, 120);
  $('routeName').textContent = route.name;
  $('routeKm').textContent = kmStr(route.total);
  $('routeGain').textContent = route.hasEle ? '+' + Math.round(route.gain) + ' m' : '';
  $('routeSub').textContent = route.eleFilled ? 'Magasság pótolva' : route.hasEle ? (routeSrc.type === 'builtin' ? 'Mintaútvonal · magasság a fájlból' : 'Magasság a fájlból') : 'Nincs magasságadat: az emelkedő 0 % marad';
  // sparkline
  if (route.hasEle) {
    const s = route.samples, W = 110, H = 30, lo = route.eleMin, hi = Math.max(route.eleMax, lo + 30);
    const pts = s.filter((_, i) => i % 3 === 0).map(p => (p.d / route.total * W).toFixed(1) + ',' + (H - 3 - (p.es - lo) / (hi - lo) * (H - 6)).toFixed(1)).join(' ');
    $('routeSpark').innerHTML = `<polygon points="0,${H} ${pts} ${W},${H}" fill="#1E1E1E"/><polyline points="${pts}" fill="none" stroke="#8A8A8A" stroke-width="1.8"/>`;
  } else $('routeSpark').innerHTML = '';
}
$('gpxFile').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  const text = await f.text();
  loadRoute({ type: 'file', text, name: f.name });
  e.target.value = '';
};
$('btnSample').onclick = () => loadRoute({ type: 'builtin', file: 'normafa-kilato-minta.gpx' });

// ----- incline mode -----
function setMode(m) {
  mode = m; store.set('mode', m);
  document.querySelectorAll('#modeSeg button').forEach(b => b.classList.toggle('on', Number(b.dataset.mode) === m));
  $('modeNote').textContent = m === 0 ? 'A gép emelkedőjét te állítod.' : m === 50 ? 'Az útvonal meredekségének a felét állítja be. Lejtőn 0 %.' : 'Az útvonal meredekségét állítja be, legfeljebb 12 %-ig. Lejtőn 0 %.';
}
document.querySelectorAll('#modeSeg button').forEach(b => b.onclick = () => setMode(Number(b.dataset.mode)));

// ================= MAP =================
let map = null, routeLine = null, doneLayer = null, kmLayer = null, meMarker = null, markerEl = null, followPausedUntil = 0;
const TILE = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
const ATTR = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · © <a href="https://carto.com/attributions">CARTO</a>';
function ensureMap() {
  if (map || !window.L) return;
  map = L.map('map', { zoomControl: false, attributionControl: true, inertia: true });
  L.tileLayer(TILE, { attribution: ATTR, subdomains: 'abcd', maxZoom: 19 }).addTo(map);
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
  if (!doneLayer || !run) return;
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
  return { routeId: route.id, routeName: route.name, mode, startedAt: Date.now(), dist: 0, time: 0, climb: 0,
    chunks: [], chunkStart: { d: 0, t: 0 }, lastTick: 0, finished: false, completed: false,
    autoIncline: mode > 0, lastInclineSent: null, lastInclineAt: 0, prevMachineIncline: null, lostAt: 0, lostSpeed: 0, everMoved: false };
}
function startRun(resumeData) {
  run = resumeData || newRun();
  run.lastTick = 0;
  $('rName').textContent = route.name;
  $('rTotal').textContent = '/ ' + kmStr(route.total);
  $('rMode').textContent = run.mode ? '· ' + run.mode + ' %' : '';
  show('run');
  buildRunMap();
  drawDone();
  keepAwake(true);
  render();
  log('Futás indul: ' + route.name + ' · emelkedő ' + run.mode + ' %');
}
function addDistance(speedKmh, dt, filled) {
  if (!run || run.finished || dt <= 0) return;
  const before = run.dist;
  run.dist = Math.min(route.total, run.dist + speedKmh / 3.6 * dt);
  run.time += dt;
  if (route.hasEle && run.mode > 0) {
    const e0 = posAt(route, before).ele, e1 = posAt(route, run.dist).ele;
    if (e1 > e0) run.climb += (e1 - e0) * run.mode / 100;
  }
  // 50 m chunks for the pace colours
  const c = run.chunkStart;
  if (run.dist - c.d >= 50 || run.dist >= route.total) {
    const len = run.dist - c.d;
    if (len > 1) run.chunks.push({ a: c.d, b: run.dist, pace: (run.time - c.t) / (len / 1000), filled: !!filled });
    run.chunkStart = { d: run.dist, t: run.time };
    drawDone();
  }
  if (run.dist >= route.total && !run.finished) finishRun(true);
}
tm.addEventListener('data', e => {
  const d = e.detail, now = performance.now();
  machine = d;
  $('rSpeed').textContent = num(d.speed);
  $('rIncl').textContent = d.incline;
  $('dRunning').classList.toggle('hidden', !(d.speed > 0.05 && !$('done').classList.contains('hidden')));
  if (!run || run.finished) return;
  const dt = run.lastTick ? Math.min((now - run.lastTick) / 1000, 3) * TIME_SCALE : 0;
  run.lastTick = now;
  if (d.speed > 0.05) { run.everMoved = true; addDistance(d.speed, dt); }
  watchManualIncline(d.incline);
});
tm.addEventListener('state', e => {
  if (!run || run.finished) return;
  if (e.detail === 'lost' && !run.lostAt) { run.lostAt = performance.now(); run.lostSpeed = machine.speed; log('Kiesés kezdete, utolsó sebesség ' + num(machine.speed) + ' km/h'); }
  if (e.detail === 'connected' && run.lostAt) {
    const gap = (performance.now() - run.lostAt) / 1000;
    if (run.lostSpeed > 0.05) { addDistance(run.lostSpeed, gap * TIME_SCALE, true); log('Pótolt táv ' + Math.round(run.lostSpeed / 3.6 * gap) + ' m (' + num(gap) + ' mp)'); }
    run.lostAt = 0; run.lastTick = 0; run.lastInclineSent = null;
  }
});

// ----- incline following -----
function inclineControl() {
  if (!run || run.finished || run.mode === 0 || !run.autoIncline || !tm.connected || !route.hasEle) return;
  if (machine.speed <= 0.05) return;
  const now = performance.now();
  const g = gradeAt(route, run.dist + 25, 80);
  const target = Math.max(0, Math.min(MAX_INCLINE, Math.round(g * run.mode / 100)));
  run.inclineTarget = target;
  if (target !== run.lastInclineSent && now - run.lastInclineAt > 4000) {
    tm.setIncline(target);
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
  if (!run || run.mode === 0) { t.className = 'tag off'; t.textContent = 'KI'; return; }
  t.className = 'tag ' + (run.autoIncline ? 'auto' : 'man'); t.textContent = run.autoIncline ? 'AUTO' : 'KÉZI';
}
$('inclBox').onclick = () => {
  if (!run || run.mode === 0) return;
  run.autoIncline = !run.autoIncline; run.lastInclineSent = null; run.lastInclineAt = 0;
  renderIncl(); log('Emelkedő-követés: ' + (run.autoIncline ? 'AUTO' : 'kézi'));
};
$('btnSpUp').onclick = e => { e.stopPropagation(); if (machine.speed > 0.05) tm.setSpeed(Math.min(MAX_SPEED, machine.speed + 0.5)); };
$('btnSpDn').onclick = e => { e.stopPropagation(); if (machine.speed > 1.4) tm.setSpeed(machine.speed - 0.5); };

// ----- start / pause / finish -----
$('btnPlay').onclick = () => {
  if (holdFired) { holdFired = false; return; }
  if (!tm.connected) return;
  if (machine.speed > 0.05) tm.stop(); else tm.start();
};
let holdTimer = null, holdFired = false;
function holdable(el, ms, fn) {
  const startHold = () => { holdFired = false; el.classList.add('holding'); holdTimer = setTimeout(() => { holdFired = true; el.classList.remove('holding'); fn(); }, ms); };
  const endHold = () => { clearTimeout(holdTimer); el.classList.remove('holding'); };
  el.addEventListener('touchstart', startHold, { passive: true }); el.addEventListener('mousedown', startHold);
  ['touchend', 'touchcancel', 'mouseup', 'mouseleave'].forEach(ev => el.addEventListener(ev, endHold));
}
holdable($('btnPlay'), 1500, () => { if (run && run.everMoved) finishRun(false); });
$('btnLock').onclick = () => $('lockOverlay').classList.remove('hidden');
holdable($('lockOverlay'), 1000, () => $('lockOverlay').classList.add('hidden'));

function finishRun(completed) {
  if (!run || run.finished) return;
  run.finished = true; run.completed = completed;
  const c = run.chunkStart; if (run.dist - c.d > 1) run.chunks.push({ a: c.d, b: run.dist, pace: (run.time - c.t) / ((run.dist - c.d) / 1000) });
  if (run.mode > 0 && tm.connected) tm.setIncline(0);
  const rec = { at: run.startedAt, routeId: run.routeId, routeName: run.routeName, dist: Math.round(run.dist), time: Math.round(run.time), climb: Math.round(run.climb), mode: run.mode, completed };
  const runs = store.get('runs', []); runs.push(rec); store.set('runs', runs);
  store.del('current');
  log('Futás vége: ' + kmStr(run.dist) + ' km, ' + clock(run.time) + (completed ? ' (célba ért)' : ''));
  showDone(rec);
}

// ================= DONE =================
let doneMap = null;
function showDone(rec) {
  show('done');
  const d = new Date(rec.at);
  $('dWhen').textContent = (rec.completed ? 'Célba értél · ' : 'Futás vége · ') + d.toLocaleDateString('hu-HU', { month: 'short', day: 'numeric' }) + ' ' + d.toTimeString().slice(0, 5) + (rec.mode ? ' · ' + rec.mode + ' %-os emelkedő-követés' : '');
  $('dName').textContent = rec.routeName;
  $('dBadge').textContent = rec.completed ? 'CÉLBA ÉRTÉL' : 'FUTÁS VÉGE';
  $('dTime').textContent = clock(rec.time);
  $('dKm').innerHTML = kmStr(rec.dist) + '<span class="muted small" style="font-style:normal;font-weight:500"> km</span>';
  $('dPace').textContent = paceStr(rec.time / (rec.dist / 1000));
  $('dClimb').textContent = '+' + rec.climb;
  // colored route on a small map
  setTimeout(() => {
    if (!window.L) return;
    if (!doneMap) { doneMap = L.map('doneMap', { zoomControl: false, attributionControl: true, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false }); L.tileLayer(TILE, { attribution: ATTR, subdomains: 'abcd', maxZoom: 19 }).addTo(doneMap); }
    doneMap.eachLayer(l => { if (!(l instanceof L.TileLayer)) l.remove(); });
    doneMap.invalidateSize();
    const all = L.polyline(route.samples.map(p => [p.lat, p.lon]), { color: '#fff', opacity: .3, weight: 5 }).addTo(doneMap);
    const avg = rec.time / (rec.dist / 1000);
    for (const c of run.chunks) L.polyline(segmentLatLngs(c.a, c.b), { color: c.filled ? '#BDBDBD' : paceColour(c.pace, avg), weight: 6, lineCap: 'round' }).addTo(doneMap);
    doneMap.fitBounds(all.getBounds(), { padding: [20, 20] });
  }, 60);
  keepAwake(false);
}
$('btnDone').onclick = () => { run = null; show('home'); setConnUI(); };
$('btnDoneStop').onclick = () => tm.stop();

// ================= LOOP =================
function render() {
  if (!run) return;
  $('rKm').textContent = kmStr(Math.min(run.dist, route.total));
  $('rTime').textContent = clock(run.time);
  $('rPace').textContent = run.dist > 30 ? paceStr(run.time / (run.dist / 1000)) : '–';
  $('rClimb').textContent = '+' + Math.round(run.climb);
  $('rLeft').textContent = kmStr(Math.max(0, route.total - run.dist)) + ' km';
  const moving = machine.speed > 0.05;
  const play = $('btnPlay');
  if (!run.everMoved) { play.className = 'round big'; play.textContent = 'Start'; $('rHint').textContent = 'Nyomd meg a Startot vagy a gép START gombját, aztán a gépen állítsd a sebességet.'; }
  else {
    play.className = 'round'; play.innerHTML = moving
      ? '<span class="holdring"></span><svg width="22" height="26" viewBox="0 0 30 34" aria-hidden="true"><rect x="2" y="1" width="9" height="32" rx="2" fill="#0B0B0B"/><rect x="19" y="1" width="9" height="32" rx="2" fill="#0B0B0B"/></svg>'
      : '<span class="holdring"></span><svg width="24" height="26" viewBox="0 0 30 34" aria-hidden="true"><path d="M5 2 L28 17 L5 32 Z" fill="#0B0B0B"/></svg>';
    $('rHint').textContent = moving ? 'A szünet a futópadot is megállítja. Befejezéshez tartsd lenyomva.' : 'Szünet. Folytatáshoz nyomd meg, befejezéshez tartsd lenyomva.';
  }
  renderIncl();
  // climb chip
  const nc = nextClimb(route, run.dist);
  const chip = $('chipClimb');
  if (nc && nc.startIn < 1500) {
    chip.classList.remove('hidden');
    chip.innerHTML = nc.inside ? `Emelkedőn · még <b>+${Math.max(1, Math.round(nc.rise))} m</b>` : `Emelkedő <b>${Math.round(nc.startIn / 10) * 10} m</b> múlva · +${Math.round(nc.rise)} m`;
  } else chip.classList.add('hidden');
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
setInterval(() => {
  if (run && !run.finished) {
    inclineControl(); render();
    if (Date.now() - lastSaved > 5000) { lastSaved = Date.now(); store.set('current', { run: { ...run, lastTick: 0 }, routeSrc, savedAt: Date.now() }); }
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
document.addEventListener('visibilitychange', () => {
  log(document.hidden ? 'Az app háttérbe került' : 'Az app újra előtérben');
  if (!document.hidden && run && !run.finished) keepAwake(true);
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
function checkResume() {
  const cur = store.get('current', null);
  if (!cur || !cur.run || Date.now() - cur.savedAt > 6 * 3600 * 1000) { store.del('current'); return; }
  $('resumeCard').classList.remove('hidden');
  $('resumeText').textContent = cur.run.routeName + ' · ' + kmStr(cur.run.dist) + ' km · ' + clock(cur.run.time);
  $('btnResume').onclick = async () => {
    if (JSON.stringify(cur.routeSrc) !== JSON.stringify(routeSrc)) await loadRoute(cur.routeSrc);
    $('resumeCard').classList.add('hidden');
    startRun(cur.run);
  };
  $('btnDiscard').onclick = () => { store.del('current'); $('resumeCard').classList.add('hidden'); };
}
setMode(mode);
log('Runaway indul' + (DEMO ? ' (demó, ' + TIME_SCALE + '× idő)' : '') + ' · ' + navigator.userAgent);
loadRoute(routeSrc, true).then(checkResume);
setConnUI();
if (DEMO) window.__runaway = { tm, get run() { return run; }, get route() { return route; } };
