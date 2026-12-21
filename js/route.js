// Runaway – GPX routes: parsing, resampling, elevation, grade along the route.
const R_EARTH = 6371000;
const STEP = 10; // metres between resampled points

export function haversine(a, b) {
  const toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('A fájl nem olvasható GPX-ként.');
  let nodes = [...doc.getElementsByTagName('trkpt')];
  if (!nodes.length) nodes = [...doc.getElementsByTagName('rtept')];
  if (!nodes.length) nodes = [...doc.getElementsByTagName('wpt')];
  const pts = [];
  for (const n of nodes) {
    const lat = parseFloat(n.getAttribute('lat')), lon = parseFloat(n.getAttribute('lon'));
    if (!isFinite(lat) || !isFinite(lon)) continue;
    const e = n.getElementsByTagName('ele')[0];
    const ele = e ? parseFloat(e.textContent) : NaN;
    pts.push({ lat, lon, ele: isFinite(ele) ? ele : null });
  }
  if (pts.length < 2) throw new Error('A GPX-ben nincs elég pont.');
  const nameEl = doc.querySelector('trk > name') || doc.querySelector('metadata > name') || doc.querySelector('rte > name') || doc.querySelector('name');
  const name = nameEl ? nameEl.textContent.trim() : '';
  const descEl = doc.querySelector('metadata > desc') || doc.querySelector('trk > desc');
  return { name, desc: descEl ? descEl.textContent.trim() : '', pts };
}

// Resample to a point every STEP metres; elevation is interpolated where present.
export function buildRoute(meta, id) {
  const raw = meta.pts.filter((p, i, a) => i === 0 || haversine(a[i - 1], p) > 0.5);
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + haversine(raw[i - 1], raw[i]));
  const total = cum[cum.length - 1];
  const hasEle = raw.filter(p => p.ele !== null).length >= raw.length * 0.8;
  // fill single missing elevations by neighbours
  if (hasEle) {
    for (let i = 0; i < raw.length; i++) if (raw[i].ele === null) {
      let j = i - 1; while (j >= 0 && raw[j].ele === null) j--;
      let k = i + 1; while (k < raw.length && raw[k].ele === null) k++;
      raw[i].ele = j >= 0 && k < raw.length ? raw[j].ele + (raw[k].ele - raw[j].ele) * (cum[i] - cum[j]) / (cum[k] - cum[j] || 1) : (j >= 0 ? raw[j].ele : raw[k].ele);
    }
  }
  const samples = [];
  let seg = 1;
  for (let d = 0; d <= total + 0.01; d += STEP) {
    const dd = Math.min(d, total);
    while (seg < raw.length - 1 && cum[seg] < dd) seg++;
    const a = raw[seg - 1], b = raw[seg];
    const t = (dd - cum[seg - 1]) / ((cum[seg] - cum[seg - 1]) || 1);
    samples.push({ d: dd, lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, ele: hasEle ? a.ele + (b.ele - a.ele) * t : null });
    if (dd === total) break;
  }
  if (samples[samples.length - 1].d < total) { const b = raw[raw.length - 1]; samples.push({ d: total, lat: b.lat, lon: b.lon, ele: hasEle ? b.ele : null }); }
  const route = { id: id || ('gpx-' + Math.round(total) + '-' + raw[0].lat.toFixed(4)), name: meta.name || 'Névtelen útvonal', desc: meta.desc || '', total, samples, hasEle, eleFilled: false };
  if (hasEle) smoothElevation(route);
  return route;
}

export function smoothElevation(route) {
  const s = route.samples, r = 3; // ±30 m moving average
  const raw = s.map(p => p.ele);
  for (let i = 0; i < s.length; i++) {
    let sum = 0, n = 0;
    for (let k = Math.max(0, i - r); k <= Math.min(s.length - 1, i + r); k++) { sum += raw[k]; n++; }
    s[i].es = sum / n;
  }
  let gain = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i < s.length; i++) {
    if (i && s[i].es > s[i - 1].es) gain += s[i].es - s[i - 1].es;
    lo = Math.min(lo, s[i].es); hi = Math.max(hi, s[i].es);
  }
  route.gain = gain; route.eleMin = lo; route.eleMax = hi;
}

// Elevation for GPX files without it: Open-Meteo, 100 points per request.
export async function fillElevation(route, onProgress) {
  const s = route.samples;
  const every = Math.max(1, Math.ceil(s.length / 400));
  const idx = [];
  for (let i = 0; i < s.length; i += every) idx.push(i);
  if (idx[idx.length - 1] !== s.length - 1) idx.push(s.length - 1);
  const ele = new Map();
  for (let b = 0; b < idx.length; b += 100) {
    const part = idx.slice(b, b + 100);
    const url = 'https://api.open-meteo.com/v1/elevation?latitude=' + part.map(i => s[i].lat.toFixed(5)).join(',') + '&longitude=' + part.map(i => s[i].lon.toFixed(5)).join(',');
    const res = await fetch(url);
    if (!res.ok) throw new Error('A magasságadat nem érhető el (' + res.status + ').');
    const j = await res.json();
    part.forEach((i, k) => ele.set(i, j.elevation[k]));
    if (onProgress) onProgress(Math.min(1, (b + 100) / idx.length));
  }
  // interpolate between fetched points
  let prev = idx[0];
  for (const i of idx.slice(1)) {
    for (let k = prev; k <= i; k++) s[k].ele = ele.get(prev) + (ele.get(i) - ele.get(prev)) * (k - prev) / ((i - prev) || 1);
    prev = i;
  }
  route.hasEle = true; route.eleFilled = true;
  smoothElevation(route);
}

export function indexAt(route, d) {
  const i = Math.floor(Math.max(0, Math.min(d, route.total)) / STEP);
  return Math.min(i, route.samples.length - 2);
}
export function posAt(route, d) {
  d = Math.max(0, Math.min(d, route.total));
  const s = route.samples, i = indexAt(route, d), a = s[i], b = s[i + 1] || a;
  const t = (d - a.d) / ((b.d - a.d) || 1);
  return { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t, ele: a.es !== undefined ? a.es + (b.es - a.es) * t : null, i };
}
// Grade in % over a window centred on distance d (metres).
export function gradeAt(route, d, win = 80) {
  if (!route.hasEle) return 0;
  const a = posAt(route, Math.max(0, d - win / 2)), b = posAt(route, Math.min(route.total, d + win / 2));
  const run = Math.min(route.total, d + win / 2) - Math.max(0, d - win / 2);
  return run > 1 ? (b.ele - a.ele) / run * 100 : 0;
}
// Next stretch that climbs at least 2,5 % for 100 m or more, within `range` metres.
export function nextClimb(route, d, range = 2000) {
  if (!route.hasEle) return null;
  const s = route.samples;
  let i = indexAt(route, d), end = Math.min(s.length - 1, i + range / STEP);
  for (; i < end; i++) {
    let j = i;
    while (j < s.length - 1 && (s[j + 1].es - s[j].es) / STEP * 100 >= 2.5) j++;
    if ((j - i) * STEP >= 100) {
      return { startIn: Math.max(0, s[i].d - d), length: (j - i) * STEP, rise: s[j].es - s[i].es, inside: s[i].d <= d };
    }
    if (j > i) i = j;
  }
  return null;
}
// Climb remaining from d to the top of the current climb (for "még +X m")
export function remainingGain(route, d) {
  if (!route.hasEle) return 0;
  const s = route.samples;
  let g = 0;
  for (let i = indexAt(route, d) + 1; i < s.length; i++) if (s[i].es > s[i - 1].es) g += s[i].es - s[i - 1].es;
  return g;
}
