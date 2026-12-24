// Runaway – badges, personal records and route records, all worked out from the run history.
// A run: { id, at, routeId, routeName, mode, dist (m), time (s), climb (m), completed, total (m), splits: [s per km] }
export const NEON = '#E5252E', BLUE = '#5BB8FF', PURPLE = '#B892FF', ORANGE = '#FF8A3D';
const DAY = 86400000;
const MIN_RUN = 1000; // a "run" for streaks and monthly counts: at least 1 km

// ---------- formatting ----------
export const clock = s => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
export const pace = spk => { if (!isFinite(spk) || spk <= 0) return '–'; const s = Math.round(spk); return Math.floor(s / 60) + "'" + String(s % 60).padStart(2, '0') + '"'; };
export const thousands = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
const kmTxt = m => m >= 100000 ? thousands(m / 1000) : (m / 1000).toFixed(1).replace('.', ',');
export function dateTxt(at, now = Date.now()) {
  const d = new Date(at), today = new Date(now); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / DAY);
  if (diff === 0) return 'ma';
  if (diff === 1) return 'tegnap';
  const months = ['jan.', 'febr.', 'márc.', 'ápr.', 'máj.', 'jún.', 'júl.', 'aug.', 'szept.', 'okt.', 'nov.', 'dec.'];
  return (d.getFullYear() !== today.getFullYear() ? d.getFullYear() + '. ' : '') + months[d.getMonth()] + ' ' + d.getDate() + '.';
}
const weekKey = at => { const d = new Date(at), day = (d.getDay() + 6) % 7; return new Date(d.getFullYear(), d.getMonth(), d.getDate() - day).getTime(); };
const monthKey = at => { const d = new Date(at); return d.getFullYear() * 12 + d.getMonth(); };
const weeksApart = (a, b) => Math.round((b - a) / (7 * DAY));
function streakEndingAt(weeks, wk) { let n = 0; while (weeks.has(wk)) { n++; wk = new Date(new Date(wk).setDate(new Date(wk).getDate() - 7)).getTime(); } return n; }
function bestWindow(splits, n) { if (!splits || splits.length < n) return null; let best = Infinity; for (let i = 0; i + n <= splits.length; i++) { let s = 0; for (let k = 0; k < n; k++) s += splits[i + k]; best = Math.min(best, s); } return best; }

// ---------- medal drawing (same shapes as the design) ----------
const hexpts = (r, c = 34) => [0, 1, 2, 3, 4, 5].map(i => { const a = (60 * i - 90) * Math.PI / 180; return (c + r * Math.cos(a)).toFixed(1) + ',' + (c + r * Math.sin(a)).toFixed(1); }).join(' ');
const N = (t, unit, size = 22) => col => {
  const u = unit ? `<text x="34" y="45" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="10" letter-spacing="1" fill="${col}">${unit}</text>` : '';
  return `<text x="34" y="${unit ? 37 : 41}" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="800" font-style="italic" font-size="${size}" fill="${col}">${t}</text>${u}`;
};
const ICONS = {
  trophy: c => `<path d="M25 22 h18 v6 a9 9 0 0 1 -18 0 Z M25 24 h-4 a4 4 0 0 0 5 6 M43 24 h4 a4 4 0 0 1 -5 6 M34 37 v6 M28 46 h12" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  flag: c => `<path d="M27 46 V21 M27 22 h15 l-3 5 l3 5 h-15" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  loop: c => `<path d="M24 40 C20 30 28 22 34 28 C40 34 48 26 44 20 M24 40 c4 6 14 6 20 -2" fill="none" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><circle cx="24" cy="40" r="2.6" fill="${c}"/>`,
  mount: c => `<path d="M20 45 L31 26 L37 35 L41 29 L50 45 Z" fill="${c}"/>`,
  flame: c => `<path d="M34 20 C38 28 44 30 42 39 C41 45 37 47 34 47 C29 47 25 43 26 37 C27 32 31 31 31 26 C33 28 34 30 34 20 Z" fill="${c}"/>`,
  bolt: c => `<path d="M37 19 L26 36 h8 l-3 13 l11 -17 h-8 Z" fill="${c}"/>`,
};
const I = k => ICONS[k];
export function medalSvg(colour, mk, state = 'done', progress = 0, size = 64) {
  let body;
  if (state === 'done') {
    body = `<polygon points="${hexpts(29)}" fill="${colour}" stroke="${colour}" stroke-width="5" stroke-linejoin="round"/><polygon points="${hexpts(24)}" fill="none" stroke="#0B0B0B" stroke-opacity="0.3" stroke-width="1.6" stroke-linejoin="round"/>`;
  } else {
    body = `<polygon points="${hexpts(29)}" fill="#151515" stroke="#2A2A2A" stroke-width="5" stroke-linejoin="round"/>`;
    if (state === 'progress') { const per = 6 * 29; body += `<polygon points="${hexpts(29)}" fill="none" stroke="${colour}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round" stroke-dasharray="${(per * Math.max(0.02, progress)).toFixed(1)} ${per}"/>`; }
  }
  const lock = state === 'locked' ? '<g transform="translate(51,52)"><circle r="9" fill="#0B0B0B" stroke="#2A2A2A" stroke-width="1.5"/><rect x="-4" y="-1" width="8" height="6" rx="1.2" fill="#8A8A8A"/><path d="M-2.5 -1 v-2 a2.5 2.5 0 0 1 5 0 v2" fill="none" stroke="#8A8A8A" stroke-width="1.5"/></g>' : '';
  const ink = state === 'done' ? '#0B0B0B' : state === 'progress' ? '#9A9A9A' : '#7A7A7A';
  return `<svg width="${size}" height="${size}" viewBox="0 0 68 68" aria-hidden="true" style="display:block;overflow:visible">${body}${mk(ink)}${lock}</svg>`;
}

// ---------- the badges ----------
// ladder: within a ladder only the next badge shows progress, the later ones are locked
const dist = km => ({ id: 'tav-' + km, sec: 'tav', ladder: 'tav', title: thousands(km) + ' km', mk: N(thousands(km).replace('\u00a0', ''), 'KM', km >= 1000 ? 19 : 22),
  test: S => S.dist >= km * 1000, prog: S => [S.dist / 1000, km], left: S => 'még ' + kmTxt(km * 1000 - S.dist) + ' km', cur: S => kmTxt(S.dist) + ' / ' + thousands(km) });
const climb = (m, title, mk, sub) => ({ id: 'szint-' + m, sec: 'szint', ladder: 'szint', title: title || thousands(m) + ' m', mk: mk || N(String(m), 'M', m >= 1000 ? 19 : 22), lockedSub: sub,
  test: S => S.climb >= m, prog: S => [S.climb, m], left: S => 'még ' + thousands(m - S.climb) + ' m', cur: S => thousands(S.climb) + ' / ' + thousands(m) });
export const BADGES = [
  ...[10, 50, 100, 250, 500, 1000, 2500].map(dist),
  ...[250, 500, 1000, 2500, 5000].map(m => climb(m)),
  climb(8849, 'Everest', I('mount'), '8\u00a0849 m'),
  { id: 'elso-ut', sec: 'ut', title: 'Első útvonal', mk: I('flag'), test: S => S.routesDone.size >= 1, left: () => 'fuss végig egyet' },
  { id: 'palyacsucs', sec: 'ut', ladder: 'csucs', title: 'Pályacsúcs', mk: I('trophy'), test: S => S.records >= 1, prog: S => [S.records, 1], left: () => 'javíts egy idődön', doneSub: (S, run) => short(run.routeName) },
  { id: 'palyacsucs-5', sec: 'ut', ladder: 'csucs', title: '5 pályacsúcs', mk: N('5', 'CSÚCS', 24), test: S => S.records >= 5, prog: S => [S.records, 5], left: S => 'még ' + (5 - S.records), cur: S => S.records + ' / 5' },
  { id: 'hosszu-kor', sec: 'ut', title: 'Hosszú kör', mk: I('loop'), test: S => S.longestRoute >= 10000, left: () => '10 km-es útvonal végig' },
  { id: 'ut-5', sec: 'ut', ladder: 'utak', title: '5 útvonal', mk: N('5', 'ÚT', 24), test: S => S.routesDone.size >= 5, prog: S => [S.routesDone.size, 5], left: S => 'még ' + (5 - S.routesDone.size) + ' út', cur: S => S.routesDone.size + ' / 5' },
  { id: 'ut-10', sec: 'ut', ladder: 'utak', title: '10 útvonal', mk: N('10', 'ÚT', 24), test: S => S.routesDone.size >= 10, prog: S => [S.routesDone.size, 10], left: S => 'még ' + (10 - S.routesDone.size) + ' út', cur: S => S.routesDone.size + ' / 10' },
  { id: '5k', sec: 'sor', ladder: 'egyben', title: '5 km egyben', mk: N('5K', ''), test: S => S.longest >= 5000, prog: S => [S.longest / 1000, 5], left: () => 'egy futásban 5 km', cur: S => kmTxt(S.longest) + ' / 5', doneSub: S => S.pr.k5 ? clock(S.pr.k5.v) : null },
  { id: '10k', sec: 'sor', ladder: 'egyben', title: '10 km egyben', mk: N('10K', '', 20), test: S => S.longest >= 10000, prog: S => [S.longest / 1000, 10], left: () => 'egy futásban 10 km', cur: S => kmTxt(S.longest) + ' / 10', doneSub: S => S.pr.k10 ? clock(S.pr.k10.v) : null },
  { id: 'felmaraton', sec: 'sor', ladder: 'egyben', title: 'Félmaraton', mk: N('21,1', 'KM', 19), test: S => S.longest >= 21097, prog: S => [S.longest / 1000, 21.1], left: () => 'egyben 21,1 km', cur: S => kmTxt(S.longest) + ' / 21,1' },
  { id: 'het-3', sec: 'sor', ladder: 'het', title: '3 hét sorozat', mk: I('flame'), test: S => S.maxStreak >= 3, prog: S => [S.streakNow, 3], left: () => '3 hét egymás után', cur: S => S.streakNow + ' / 3 hét' },
  { id: 'het-8', sec: 'sor', ladder: 'het', title: '8 hét sorozat', mk: N('8', 'HÉT', 24), test: S => S.maxStreak >= 8, prog: S => [S.streakNow, 8], left: () => '8 hét egymás után', cur: S => S.streakNow + ' / 8 hét' },
  { id: 'havi-12', sec: 'sor', title: 'Havi 12 futás', mk: N('12', 'FUTÁS', 22), test: S => S.maxMonth >= 12, prog: S => [S.monthNow, 12], left: () => '12 futás egy hónapban', cur: S => S.monthNow + ' / 12' },
];
export const SECTIONS = [
  { id: 'tav', name: 'Táv', sub: 'összesen a gépen', colour: NEON },
  { id: 'szint', name: 'Szint', sub: 'megmászott méter', colour: BLUE },
  { id: 'ut', name: 'Útvonalak', sub: 'felfedezés és pályacsúcsok', colour: PURPLE },
  { id: 'sor', name: 'Csúcsok és sorozatok', sub: 'egyben futott táv, rendszeresség', colour: ORANGE },
];
const short = t => { t = String(t || ''); const a = t.split(/\s[–-]\s/)[0]; return a.length > 16 ? a.slice(0, 15) + '…' : a; };
export const PR_LABELS = { km1: 'Leggyorsabb 1 km', k5: 'Leggyorsabb 5 km', k10: 'Leggyorsabb 10 km', longest: 'Leghosszabb futás', climb: 'Legtöbb szint egy futáson' };
export const prValue = (k, v) => k === 'km1' ? pace(v) : k === 'longest' ? kmTxt(v).replace(/,0$/, '') + ' km' : k === 'climb' ? '+' + Math.round(v) + ' m' : clock(v);

// ---------- the whole history in one pass ----------
export function evaluate(runs, now = Date.now()) {
  const list = runs.filter(r => r && r.at).slice().sort((a, b) => a.at - b.at || String(a.id).localeCompare(String(b.id)));
  const S = { dist: 0, climb: 0, count: 0, routesDone: new Set(), records: 0, longest: 0, longestRoute: 0, weeks: new Set(), months: new Map(),
    maxStreak: 0, maxMonth: 0, streakNow: 0, monthNow: 0, best: new Map(), pr: {} };
  const earned = new Map(), prEvents = [], recordRuns = new Map();
  for (const r of list) {
    const d = Math.max(0, Number(r.dist) || 0), t = Math.max(0, Number(r.time) || 0);
    S.dist += d; S.climb += Math.max(0, Number(r.climb) || 0); S.count++;
    S.longest = Math.max(S.longest, d);
    if (r.completed && r.routeId) {
      S.routesDone.add(r.routeId);
      S.longestRoute = Math.max(S.longestRoute, Number(r.total) || d);
      const key = r.routeId + '|' + (r.mode || 0), prev = S.best.get(key);
      if (prev !== undefined && t < prev) { S.records++; recordRuns.set(r.id, prev); }
      if (prev === undefined || t < prev) S.best.set(key, t);
    }
    if (d >= MIN_RUN) {
      const wk = weekKey(r.at); S.weeks.add(wk); S.maxStreak = Math.max(S.maxStreak, streakEndingAt(S.weeks, wk));
      const mk = monthKey(r.at); S.months.set(mk, (S.months.get(mk) || 0) + 1); S.maxMonth = Math.max(S.maxMonth, S.months.get(mk));
    }
    // personal records
    const cand = { km1: bestWindow(r.splits, 1), k5: bestWindow(r.splits, 5), k10: bestWindow(r.splits, 10), longest: d >= MIN_RUN ? d : null, climb: r.climb > 0 ? r.climb : null };
    for (const [k, v] of Object.entries(cand)) {
      if (v == null) continue;
      const better = k === 'longest' || k === 'climb' ? v > (S.pr[k] ? S.pr[k].v : 0) : !S.pr[k] || v < S.pr[k].v;
      if (better) { prEvents.push({ k, v, run: r.id, prev: S.pr[k] ? S.pr[k].v : null }); S.pr[k] = { v, run: r.id, at: r.at }; }
    }
    for (const b of BADGES) if (!earned.has(b.id) && b.test(S)) earned.set(b.id, { run: r });
  }
  // "now" values for progress
  const thisWeek = weekKey(now), lastWeek = new Date(new Date(thisWeek).setDate(new Date(thisWeek).getDate() - 7)).getTime();
  S.streakNow = S.weeks.has(thisWeek) ? streakEndingAt(S.weeks, thisWeek) : streakEndingAt(S.weeks, lastWeek);
  S.monthNow = S.months.get(monthKey(now)) || 0;

  const ladderOpen = new Set(), badges = [];
  for (const b of BADGES) {
    const e = earned.get(b.id);
    let state = 'locked', progress = 0, sub;
    if (e) { state = 'done'; const extra = b.doneSub ? b.doneSub(S, e.run) : null; sub = (extra ? extra + ' · ' : '') + dateTxt(e.run.at, now); }
    else {
      const first = !b.ladder || !ladderOpen.has(b.ladder);
      if (b.ladder) ladderOpen.add(b.ladder);
      const p = b.prog ? b.prog(S) : null;
      if (first && p && p[0] > 0) { state = 'progress'; progress = Math.min(1, p[0] / p[1]); sub = b.cur ? b.cur(S) : b.left(S); }
      else sub = b.lockedSub || b.left(S);
    }
    badges.push({ ...b, state, progress, sub, earnedRun: e ? e.run.id : null, earnedAt: e ? e.run.at : null });
  }
  const routeBests = [];
  for (const [key, t] of S.best) {
    const [routeId, m] = key.split('|');
    const rs = list.filter(r => r.routeId === routeId);
    const runsAtMode = rs.filter(r => r.completed && String(r.mode || 0) === m);
    routeBests.push({ routeId, mode: Number(m), time: t, name: (rs[rs.length - 1] || {}).routeName || '', count: rs.length, completedCount: runsAtMode.length, last: rs[rs.length - 1].at });
  }
  routeBests.sort((a, b) => b.last - a.last);
  const nextDist = BADGES.filter(b => b.sec === 'tav').find(b => !earned.has(b.id));
  return { badges, S, prs: S.pr, prEvents, recordRuns, routeBests, nextDist: nextDist ? { badge: nextDist, left: nextDist.left(S), progress: Math.min(1, S.dist / (nextDist.prog(S)[1] * 1000)) } : null };
}

// How a run compares with the earlier runs on the same route at the same incline setting.
export function routeResult(runs, rec) {
  const earlier = runs.filter(r => r.id !== rec.id && r.routeId === rec.routeId && (r.mode || 0) === (rec.mode || 0) && r.completed && r.at < rec.at);
  const prevBest = earlier.length ? Math.min(...earlier.map(r => r.time)) : null;
  if (!rec.completed) return { kind: 'partial', prevBest };
  if (prevBest === null) return { kind: 'first', prevBest };
  if (rec.time < prevBest) return { kind: 'record', prevBest, delta: rec.time - prevBest };
  return { kind: 'slower', prevBest, delta: rec.time - prevBest, rank: 1 + earlier.filter(r => r.time < rec.time).length };
}
