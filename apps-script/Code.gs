/**
 * Runaway – útvonalak a Google Drive-ról, futásnapló a táblázatba.
 *
 * Telepítés: a táblázatból Bővítmények › Apps Script, ide bemásolva, majd setup.
 * A részletes lépések az app tárolójának README-jében vannak.
 */
const VERZIO = 2;
const MAPPA_NEV = 'Runaway útvonalak';
const ALAP_APP_CIM = 'https://peterbrek.github.io/runaway/';

const LAP_FUTASOK = 'Futások';
const LAP_UTVONALAK = 'Útvonalak';
const FUTAS_OSZLOPOK = ['ID', 'Dátum', 'Útvonal', 'Emelkedő', 'Táv (km)', 'Idő', 'Tempó (/km)', 'Szint (m)', 'Célba ért',
  'Útvonal hossza (km)', 'Részidők (mp/km)', 'Átlagpulzus', 'Max pulzus', 'Pulzuszónák (mp)', 'Zónatartás', 'Idő (mp)', 'Útvonal ID', 'Tempócsíkok'];
const FUTAS_REJTETT = ['ID', 'Idő (mp)', 'Útvonal ID', 'Tempócsíkok'];
const UTVONAL_OSZLOPOK = ['ID', 'Név', 'Fájl', 'Táv (km)', 'Szint (m)', 'Magasság', 'Forrás', 'Módosítva', 'Feltöltve', 'Alakzat', 'Profil'];
const UTVONAL_REJTETT = ['ID', 'Alakzat', 'Profil'];
const FORMATUMOK = { 'Dátum': 'yyyy.mm.dd hh:mm', 'Idő': '[h]:mm:ss', 'Táv (km)': '0.00', 'Útvonal hossza (km)': '0.00',
  'Módosítva': 'yyyy.mm.dd hh:mm', 'Feltöltve': 'yyyy.mm.dd hh:mm' };
const FELDOLGOZASI_IDO_MS = 240000; // egy hívásban legfeljebb ennyi ideig olvas GPX-et

// ================= MENÜ =================
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Runaway')
    .addItem('Lapok és mappa előkészítése (setup)', 'setup')
    .addItem('Címek beállítása', 'cimekBeallitasa')
    .addItem('Hozzáférési link', 'linkMutatasa')
    .addSeparator()
    .addItem('Útvonalmappa megnyitása', 'mappaMutatasa')
    .addItem('Másik útvonalmappa választása', 'mappaValasztasa')
    .addItem('Útvonalak újraolvasása', 'utvonalakUjraolvasasa')
    .addSeparator()
    .addItem('Új hozzáférési kulcs', 'ujKulcs')
    .addToUi();
}

function setup() {
  const mappa = elokeszites_();
  uzenet_('Runaway', 'Kész: a Futások és az Útvonalak lap, a hozzáférési kulcs és a „' + mappa.getName() + '” mappa a Drive-odon.\n\n' +
    'Következő lépés: Telepítés › Új telepítés (webalkalmazás), aztán a Runaway › Címek beállítása menü.');
}

function elokeszites_() {
  const ss = tabla_();
  lap_(ss, LAP_FUTASOK, FUTAS_OSZLOPOK, FUTAS_REJTETT);
  lap_(ss, LAP_UTVONALAK, UTVONAL_OSZLOPOK, UTVONAL_REJTETT);
  // az üres alapértelmezett lap ne zavarjon
  ss.getSheets().forEach(function (l) {
    const nev = l.getName();
    if (nev !== LAP_FUTASOK && nev !== LAP_UTVONALAK && /^(Munkalap|Sheet)\s?1$/.test(nev) && l.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(l);
  });
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('KULCS')) props.setProperty('KULCS', ujKulcsErtek_());
  return mappa_();
}

function cimekBeallitasa() {
  const ui = ui_(); if (!ui) return;
  elokeszites_();
  const r1 = ui.prompt('Runaway – címek (1/2)', 'A webalkalmazás címe (…/exec a vége). Telepítés › Telepítések kezelése alatt találod.', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return;
  const api = r1.getResponseText().trim();
  if (!/^https:\/\/script\.google\.com\/\S+\/exec$/.test(api)) { ui.alert('Ez nem webalkalmazás-cím. A …/exec végű címet másold be.'); return; }
  const r2 = ui.prompt('Runaway – címek (2/2)', 'Az app címe. Ha üresen hagyod, ez lesz: ' + ALAP_APP_CIM, ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK) return;
  let app = r2.getResponseText().trim() || ALAP_APP_CIM;
  if (!/^https:\/\//.test(app)) { ui.alert('Az app címe https://-sel kezdődjön.'); return; }
  if (!/\/$/.test(app) && !/\.html$/.test(app)) app += '/';
  const props = PropertiesService.getScriptProperties();
  props.setProperty('API_CIM', api);
  props.setProperty('APP_CIM', app);
  linkMutatasa();
}

function linkMutatasa() {
  const props = PropertiesService.getScriptProperties();
  const api = props.getProperty('API_CIM'), app = props.getProperty('APP_CIM') || ALAP_APP_CIM, kulcs = props.getProperty('KULCS');
  if (!api || !kulcs) { uzenet_('Runaway', 'Előbb: Runaway › Címek beállítása.'); return; }
  const link = app + '?api=' + encodeURIComponent(api) + '&kulcs=' + encodeURIComponent(kulcs);
  const html = '<div style="font:14px/1.45 Arial,sans-serif">' +
    '<p>Nyisd meg ezt a linket a telefonon a <b>Bluefy</b> böngészőben: másold át (pl. Jegyzetekbe), onnan a Bluefy címsorába. ' +
    'Az app megjegyzi, utána a sima címen is a táblázatodat használja.</p>' +
    '<textarea id="l" readonly style="width:100%;height:96px;font:12px monospace" onclick="this.select()">' + esc_(link) + '</textarea>' +
    '<p><button onclick="var t=document.getElementById(\'l\');t.select();document.execCommand(\'copy\');this.textContent=\'Kimásolva\'">Másolás</button></p>' +
    '<p style="color:#666">Aki ismeri a linket, látja az útvonalaidat és futást írhat a naplóba. Ha rossz kezekbe kerül: Runaway › Új hozzáférési kulcs.</p></div>';
  const ui = ui_();
  if (ui) ui.showModalDialog(HtmlService.createHtmlOutput(html).setWidth(520).setHeight(330), 'Runaway – hozzáférési link');
  else Logger.log(link);
}

function ujKulcs() {
  const ui = ui_(); if (!ui) return;
  if (ui.alert('Új hozzáférési kulcs', 'A régi link azonnal megszűnik, az újat kell megnyitni a telefonon. Mehet?', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  PropertiesService.getScriptProperties().setProperty('KULCS', ujKulcsErtek_());
  linkMutatasa();
}

function mappaMutatasa() {
  const m = mappa_();
  const html = '<div style="font:14px/1.45 Arial,sans-serif"><p>Ebbe a mappába tedd a GPX-fájlokat. Az app innen listázza őket.</p>' +
    '<p><a href="' + esc_(m.getUrl()) + '" target="_blank">' + esc_(m.getName()) + ' megnyitása</a></p>' +
    '<p style="color:#666">A telefonon a Google Drive appban: a mappa megnyitása, aztán + › Feltöltés.</p></div>';
  const ui = ui_();
  if (ui) ui.showModalDialog(HtmlService.createHtmlOutput(html).setWidth(420).setHeight(190), 'Runaway – útvonalmappa');
}

function mappaValasztasa() {
  const ui = ui_(); if (!ui) return;
  const r = ui.prompt('Másik útvonalmappa', 'A Drive-mappa linkje vagy azonosítója:', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK) return;
  const t = r.getResponseText().trim(), m = /folders\/([\w-]{10,})/.exec(t) || /^([\w-]{10,})$/.exec(t);
  if (!m) { ui.alert('Nem találok mappa-azonosítót ebben a szövegben.'); return; }
  let f;
  try { f = DriveApp.getFolderById(m[1]); f.getName(); } catch (e) { ui.alert('Ez a mappa nem nyitható meg ezzel a fiókkal.'); return; }
  PropertiesService.getScriptProperties().setProperty('MAPPA_ID', f.getId());
  const n = utvonalak_(f, true).utvonalak.length;
  ui.alert('Kész: az app mostantól a „' + f.getName() + '” mappát nézi (' + n + ' GPX).');
}

function utvonalakUjraolvasasa() {
  const r = utvonalak_(mappa_(), true);
  uzenet_('Runaway', r.utvonalak.length + ' útvonal beolvasva' + (r.hatra ? ', ' + r.hatra + ' még hátra van (futtasd újra)' : '') + '.');
}

// ================= WEBALKALMAZÁS =================
function doGet(e) { return json_(kezel_((e && e.parameter) || {})); }

function doPost(e) {
  let p;
  try { p = JSON.parse(e.postData.contents); } catch (x) { return json_({ ok: false, hiba: 'rossz_keres', verzio: VERZIO }); }
  return json_(kezel_(p || {}));
}

function kezel_(p) {
  try {
    const kulcs = PropertiesService.getScriptProperties().getProperty('KULCS');
    if (!kulcs) return { ok: false, hiba: 'nincs_setup', verzio: VERZIO };
    if (String(p.kulcs || '') !== kulcs) return { ok: false, hiba: 'nincs_hozzaferes', verzio: VERZIO };
    if (!tabla_()) return { ok: false, hiba: 'nem_tablazat', verzio: VERZIO };
    let r;
    if (p.m === 'adatok') r = adatok_();
    else if (p.m === 'gpx') r = gpx_(String(p.id || ''));
    else if (p.m === 'futas') r = futasMentes_(p.futas);
    else return { ok: false, hiba: 'ismeretlen_muvelet', verzio: VERZIO };
    r.ok = true; r.verzio = VERZIO;
    return r;
  } catch (err) {
    return { ok: false, hiba: 'szkript', uzenet: String((err && err.message) || err), verzio: VERZIO };
  }
}

function adatok_() {
  const mappa = mappa_();
  const u = utvonalak_(mappa, false);
  return { mappa: { nev: mappa.getName(), url: mappa.getUrl() }, utvonalak: u.utvonalak, hatra: u.hatra, futasok: futasok_() };
}

// ----- útvonalak: a GPX-ek összegzése az Útvonalak lapon tárolva, csak új vagy módosult fájlt olvas újra -----
function utvonalak_(mappa, mindet) {
  const start = Date.now();
  const lap = lap_(tabla_(), LAP_UTVONALAK, UTVONAL_OSZLOPOK, UTVONAL_REJTETT);
  const t = olvas_(lap), F = t.fej;
  const regi = {};
  t.sorok.forEach(function (s) { if (s[F['ID']]) regi[String(s[F['ID']])] = s; });

  const fajlok = [];
  const it = mappa.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed()) continue;
    if (/\.gpx$/i.test(f.getName()) || f.getMimeType() === 'application/gpx+xml') fajlok.push(f);
  }
  fajlok.sort(function (a, b) { return b.getDateCreated().getTime() - a.getDateCreated().getTime(); });

  const ujSorok = [], lista = [];
  let hatra = 0, valtozott = false;
  fajlok.forEach(function (f) {
    const id = f.getId(), mod = f.getLastUpdated();
    let s = regi[id];
    const friss = s && !mindet && s[F['Módosítva']] instanceof Date && Math.abs(s[F['Módosítva']].getTime() - mod.getTime()) < 1000 &&
      (s[F['Alakzat']] || /^Hiba:/.test(String(s[F['Forrás']])));
    if (!friss) {
      if (Date.now() - start > FELDOLGOZASI_IDO_MS) { hatra++; if (s) ujSorok.push(s); return; }
      const uj = s ? s.slice() : t.ures();
      uj[F['ID']] = id;
      uj[F['Fájl']] = f.getName();
      uj[F['Módosítva']] = mod;
      uj[F['Feltöltve']] = f.getDateCreated();
      try {
        if (f.getSize() > 8 * 1024 * 1024) throw new Error('túl nagy fájl');
        const o = osszegzes_(parseGpx_(f.getBlob().getDataAsString('UTF-8')));
        if (!uj[F['Név']]) uj[F['Név']] = szoveg_(o.nev || f.getName().replace(/\.gpx$/i, '').replace(/_/g, ' '));
        uj[F['Táv (km)']] = o.km;
        uj[F['Szint (m)']] = o.szint === null ? '' : o.szint;
        uj[F['Magasság']] = o.magassag ? 'igen' : 'nem';
        uj[F['Forrás']] = szoveg_(o.forras);
        uj[F['Alakzat']] = JSON.stringify(o.alakzat);
        uj[F['Profil']] = JSON.stringify(o.profil);
      } catch (e) {
        if (!uj[F['Név']]) uj[F['Név']] = szoveg_(f.getName().replace(/\.gpx$/i, ''));
        uj[F['Forrás']] = 'Hiba: ' + String((e && e.message) || e).slice(0, 120);
        uj[F['Alakzat']] = ''; uj[F['Profil']] = '';
      }
      s = uj; valtozott = true;
    }
    ujSorok.push(s);
    lista.push(utvonalObj_(s, F));
  });
  if (valtozott || ujSorok.length !== t.sorok.filter(function (s) { return s[F['ID']]; }).length) {
    const n = Math.max(t.sorok.length, 1);
    if (t.sorok.length) lap.getRange(2, 1, n, t.oszlopok).clearContent();
    if (ujSorok.length) {
      lap.getRange(2, 1, ujSorok.length, t.oszlopok).setValues(ujSorok);
      formazas_(lap, F, 2, ujSorok.length);
    }
  }
  return { utvonalak: lista, hatra: hatra };
}

function utvonalObj_(s, F) {
  const jsonOlvas = function (v) { try { return v ? JSON.parse(v) : null; } catch (e) { return null; } };
  const ido = function (v) { return v instanceof Date ? v.getTime() : 0; };
  const forras = String(s[F['Forrás']] || '');
  return {
    id: String(s[F['ID']]), nev: String(s[F['Név']] || s[F['Fájl']] || ''), fajl: String(s[F['Fájl']] || ''),
    km: Number(s[F['Táv (km)']]) || 0, szint: s[F['Szint (m)']] === '' ? null : Number(s[F['Szint (m)']]),
    magassag: s[F['Magasság']] === 'igen', forras: /^Hiba:/.test(forras) ? '' : forras, hiba: /^Hiba:/.test(forras) ? forras : '',
    modositva: ido(s[F['Módosítva']]), feltoltve: ido(s[F['Feltöltve']]),
    alakzat: jsonOlvas(s[F['Alakzat']]), profil: jsonOlvas(s[F['Profil']])
  };
}

function gpx_(id) {
  if (!/^[\w-]{10,}$/.test(id)) throw new Error('Hibás fájlazonosító.');
  const mappa = mappa_();
  let f;
  try { f = DriveApp.getFileById(id); } catch (e) { throw new Error('A fájl már nincs meg a Drive-on.'); }
  let benne = false;
  const it = f.getParents();
  while (it.hasNext()) if (it.next().getId() === mappa.getId()) { benne = true; break; }
  if (!benne || f.isTrashed()) throw new Error('Ez a fájl már nincs az útvonalmappában.');
  if (f.getSize() > 8 * 1024 * 1024) throw new Error('A GPX túl nagy (8 MB fölött).');
  const t = olvas_(lap_(tabla_(), LAP_UTVONALAK, UTVONAL_OSZLOPOK, UTVONAL_REJTETT)), F = t.fej;
  const sor = t.sorok.filter(function (s) { return String(s[F['ID']]) === id; })[0];
  return { id: id, nev: sor ? String(sor[F['Név']] || '') : '', modositva: f.getLastUpdated().getTime(), gpx: f.getBlob().getDataAsString('UTF-8') };
}

// ----- futások -----
function futasMentes_(f) {
  if (!f || typeof f !== 'object') throw new Error('Hiányzik a futás.');
  const id = String(f.id || '').slice(0, 64);
  if (!id) throw new Error('A futásnak nincs azonosítója.');
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const lap = lap_(tabla_(), LAP_FUTASOK, FUTAS_OSZLOPOK, FUTAS_REJTETT);
    const t = olvas_(lap), F = t.fej;
    if (t.sorok.some(function (s) { return String(s[F['ID']]) === id; })) return { mentve: false, mar: true };
    const ido = Math.max(0, Math.round(Number(f.time) || 0)), tav = Math.max(0, Number(f.dist) || 0);
    const s = t.ures();
    s[F['ID']] = id;
    s[F['Dátum']] = new Date(Number(f.at) || Date.now());
    s[F['Útvonal']] = szoveg_(String(f.routeName || '').slice(0, 200));
    s[F['Útvonal ID']] = szoveg_(String(f.routeId || '').slice(0, 120));
    s[F['Emelkedő']] = Number(f.mode) > 0 ? Number(f.mode) + ' %' : 'Ki';
    s[F['Táv (km)']] = Math.round(tav / 10) / 100;
    s[F['Idő']] = ido / 86400;
    s[F['Idő (mp)']] = ido;
    s[F['Tempó (/km)']] = tav > 10 ? tempo_(ido / (tav / 1000)) : '';
    s[F['Szint (m)']] = Math.round(Number(f.climb) || 0);
    s[F['Célba ért']] = f.free ? (f.kind === 'walk' ? 'szabad séta' : 'szabad futás') : f.completed ? 'igen' : 'nem';
    if (Number(f.hrAvg) > 0) { s[F['Átlagpulzus']] = Math.round(Number(f.hrAvg)); s[F['Max pulzus']] = Math.round(Number(f.hrMax) || 0); }
    if (Array.isArray(f.zt)) s[F['Pulzuszónák (mp)']] = f.zt.slice(0, 5).map(function (x) { return Math.round(Number(x) || 0); }).join(', ');
    if (f.zh && typeof f.zh === 'object') s[F['Zónatartás']] = ([, 'nagyon könnyű', 'könnyű', 'közepes', 'erős', 'maximális'][Number(f.zh.z)] || '?') + ' zóna · ' + ({ speed: 'sebességgel', incline: 'emelkedővel', both: 'sebességgel és emelkedővel' }[f.zh.by] || 'sebességgel') + ' · ' + (Number(f.zh.dn) || 0) + '× könnyített, ' + (Number(f.zh.up) || 0) + '× nehezített';
    s[F['Útvonal hossza (km)']] = Math.round((Number(f.total) || 0) / 10) / 100;
    s[F['Részidők (mp/km)']] = Array.isArray(f.splits) ? f.splits.map(function (x) { return Math.round(Number(x) || 0); }).join(', ') : '';
    s[F['Tempócsíkok']] = Array.isArray(f.chunks) ? JSON.stringify(f.chunks).slice(0, 45000) : '';
    lap.appendRow(s);
    formazas_(lap, F, lap.getLastRow(), 1);
    return { mentve: true };
  } finally {
    lock.releaseLock();
  }
}

function futasok_() {
  const lap = lap_(tabla_(), LAP_FUTASOK, FUTAS_OSZLOPOK, FUTAS_REJTETT);
  const t = olvas_(lap), F = t.fej;
  const lista = [];
  t.sorok.forEach(function (s, i) {
    const datum = s[F['Dátum']];
    if (!(datum instanceof Date)) return;
    const em = String(s[F['Emelkedő']] || '');
    let ido = Number(s[F['Idő (mp)']]);
    if (!ido && typeof s[F['Idő']] === 'number') ido = Math.round(s[F['Idő']] * 86400);
    if (!ido && s[F['Idő']] instanceof Date) { const d = s[F['Idő']]; ido = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); }
    lista.push({
      id: String(s[F['ID']] || ('sor' + (i + 2))), at: datum.getTime(),
      routeId: String(s[F['Útvonal ID']] || ''), routeName: String(s[F['Útvonal']] || ''),
      mode: /100/.test(em) ? 100 : /50/.test(em) ? 50 : 0,
      dist: Math.round((Number(s[F['Táv (km)']]) || 0) * 1000), time: ido || 0, climb: Number(s[F['Szint (m)']]) || 0,
      completed: String(s[F['Célba ért']]).toLowerCase() === 'igen', total: Math.round((Number(s[F['Útvonal hossza (km)']]) || 0) * 1000),
      splits: String(s[F['Részidők (mp/km)']] || '').split(/[,;\s]+/).map(Number).filter(function (x) { return x > 0; }),
      free: /^szabad /.test(String(s[F['Célba ért']])) || undefined, kind: String(s[F['Célba ért']]) === 'szabad séta' ? 'walk' : undefined,
      hrAvg: Number(s[F['Átlagpulzus']]) || undefined, hrMax: Number(s[F['Max pulzus']]) || undefined,
      zt: s[F['Pulzuszónák (mp)']] ? String(s[F['Pulzuszónák (mp)']]).split(/[,;\s]+/).map(Number) : undefined,
      _csikok: s[F['Tempócsíkok']]
    });
  });
  lista.sort(function (a, b) { return b.at - a.at; });
  // tempócsíkok csak útvonalanként a legutóbbi futáshoz (a kártyák színezéséhez), hogy a válasz kicsi maradjon
  const volt = {};
  lista.forEach(function (r) {
    if (r._csikok && !volt[r.routeId]) { try { r.chunks = JSON.parse(r._csikok); } catch (e) {} volt[r.routeId] = true; }
    delete r._csikok;
  });
  return lista.slice(0, 1000);
}

// ================= GPX =================
function parseGpx_(text) {
  const pts = [], tags = ['trkpt', 'rtept', 'wpt'];
  for (let k = 0; k < tags.length && !pts.length; k++) {
    const re = new RegExp('<' + tags[k] + '\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/' + tags[k] + '>)', 'g');
    let m;
    while ((m = re.exec(text))) {
      const lat = parseFloat(attr_(m[1], 'lat')), lon = parseFloat(attr_(m[1], 'lon'));
      if (!isFinite(lat) || !isFinite(lon)) continue;
      const em = m[2] ? /<ele>\s*([^<]+?)\s*<\/ele>/.exec(m[2]) : null;
      const ele = em ? parseFloat(em[1]) : NaN;
      pts.push({ lat: lat, lon: lon, ele: isFinite(ele) ? ele : null });
    }
  }
  if (pts.length < 2) throw new Error('nincs elég pont a GPX-ben');
  let nev = '';
  const trk = /<trk\b[^>]*>([\s\S]*?)(?:<trkseg|<\/trk>)/.exec(text);
  if (trk) nev = elsoNev_(trk[1]);
  if (!nev) { const md = /<metadata\b[^>]*>([\s\S]*?)<\/metadata>/.exec(text); if (md) nev = elsoNev_(md[1].replace(/<author\b[\s\S]*?<\/author>/g, '')); }
  if (!nev) { const rte = /<rte\b[^>]*>([\s\S]*?)(?:<rtept|<\/rte>)/.exec(text); if (rte) nev = elsoNev_(rte[1]); }
  const gpxTag = /<gpx\b([^>]*)>/.exec(text), creator = gpxTag ? attr_(gpxTag[1], 'creator') : '';
  const szerzo = /<author\b[^>]*>[\s\S]*?<name>([\s\S]*?)<\/name>/.exec(text);
  return { name: nev, creator: dekod_(creator || ''), author: szerzo ? dekod_(szerzo[1]).trim() : '', pts: pts };
}

function osszegzes_(meta) {
  const r = buildRoute_(meta.pts);
  const s = r.samples, n = s.length;
  const N = Math.min(80, n - 1), alakzat = [], profil = [];
  let elozo = -1;
  for (let k = 0; k <= N; k++) {
    const i = Math.round(k * (n - 1) / N);
    if (i === elozo) continue;
    elozo = i;
    alakzat.push([kerek_(s[i].lat, 5), kerek_(s[i].lon, 5), Math.round(s[i].d)]);
  }
  if (r.hasEle) for (let k = 0; k < 48; k++) profil.push(kerek_(s[Math.round(k * (n - 1) / 47)].es, 1));
  const c = meta.creator.toLowerCase();
  const app = /strava/.test(c) ? 'Strava' : /nike/.test(c) ? 'Nike' : /garmin/.test(c) ? 'Garmin' : /komoot/.test(c) ? 'Komoot'
    : /suunto/.test(c) ? 'Suunto' : /polar/.test(c) ? 'Polar' : /coros/.test(c) ? 'Coros' : /runkeeper/.test(c) ? 'Runkeeper' : meta.creator.slice(0, 24);
  const forras = [meta.author.slice(0, 40), app].filter(function (x) { return x; }).join(' · ');
  return { nev: meta.name, km: Math.round(r.total / 10) / 100, szint: r.hasEle ? Math.round(r.gain) : null, magassag: r.hasEle, alakzat: alakzat, profil: profil, forras: forras };
}

// Ugyanaz, mint az app route.js buildRoute-ja: 10 m-enkénti pontok, ±30 m-es simított magasság.
function buildRoute_(pts) {
  const raw = [];
  pts.forEach(function (p, i) { if (i === 0 || hav_(raw[raw.length - 1], p) > 0.5) raw.push({ lat: p.lat, lon: p.lon, ele: p.ele }); });
  if (raw.length < 2) throw new Error('nincs elég pont a GPX-ben');
  const cum = [0];
  for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + hav_(raw[i - 1], raw[i]));
  const total = cum[cum.length - 1];
  const hasEle = raw.filter(function (p) { return p.ele !== null; }).length >= raw.length * 0.8;
  if (hasEle) {
    for (let i = 0; i < raw.length; i++) if (raw[i].ele === null) {
      let j = i - 1; while (j >= 0 && raw[j].ele === null) j--;
      let k = i + 1; while (k < raw.length && raw[k].ele === null) k++;
      raw[i].ele = j >= 0 && k < raw.length ? raw[j].ele + (raw[k].ele - raw[j].ele) * (cum[i] - cum[j]) / (cum[k] - cum[j] || 1) : (j >= 0 ? raw[j].ele : raw[k].ele);
    }
  }
  const STEP = 10, samples = [];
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
  let gain = 0;
  if (hasEle) {
    const R = 3;
    for (let i = 0; i < samples.length; i++) {
      let sum = 0, n = 0;
      for (let k = Math.max(0, i - R); k <= Math.min(samples.length - 1, i + R); k++) { sum += samples[k].ele; n++; }
      samples[i].es = sum / n;
      if (i && samples[i].es > samples[i - 1].es) gain += samples[i].es - samples[i - 1].es;
    }
  }
  return { total: total, samples: samples, hasEle: hasEle, gain: gain };
}

function hav_(a, b) {
  const toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const s = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.pow(Math.sin(dLon / 2), 2);
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(s)));
}
function attr_(s, nev) { const m = new RegExp('\\b' + nev + '\\s*=\\s*["\']([^"\']*)["\']').exec(s); return m ? m[1] : ''; }
function elsoNev_(s) { const m = /<name>([\s\S]*?)<\/name>/.exec(s); return m ? dekod_(m[1]).trim() : ''; }
function dekod_(s) {
  return String(s).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#x([0-9a-f]+);/gi, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
    .replace(/&#(\d+);/g, function (_, d) { return String.fromCharCode(Number(d)); })
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

// ================= SEGÉDEK =================
function tabla_() { try { return SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { return null; } }
function ui_() { try { return SpreadsheetApp.getUi(); } catch (e) { return null; } }
function uzenet_(cim, szoveg) { const ui = ui_(); if (ui) ui.alert(cim, szoveg, ui.ButtonSet.OK); else Logger.log(cim + ': ' + szoveg); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ujKulcsErtek_() { return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40); }
function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function kerek_(x, d) { const k = Math.pow(10, d); return Math.round(x * k) / k; }
function tempo_(mpPerKm) { const s = Math.round(mpPerKm); return Math.floor(s / 60) + "'" + ('0' + (s % 60)).slice(-2) + '"'; }
// képletként ne értelmezze a táblázat (pl. „=…” kezdetű útvonalnév)
function szoveg_(s) { s = String(s == null ? '' : s); return /^[=+\-@]/.test(s) ? "'" + s : s; }

function mappa_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('MAPPA_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const gyoker = DriveApp.getRootFolder(), it = gyoker.getFoldersByName(MAPPA_NEV);
  const f = it.hasNext() ? it.next() : gyoker.createFolder(MAPPA_NEV);
  props.setProperty('MAPPA_ID', f.getId());
  return f;
}

// Lap létrehozása vagy kiegészítése a hiányzó fejlécekkel; meglévő adatot nem ír felül.
function lap_(ss, nev, fejlecek, rejtett) {
  let lap = ss.getSheetByName(nev);
  if (!lap) lap = ss.insertSheet(nev);
  const utolso = lap.getLastColumn();
  const meglevo = utolso ? lap.getRange(1, 1, 1, utolso).getValues()[0].map(String) : [];
  const hianyzo = fejlecek.filter(function (f) { return meglevo.indexOf(f) < 0; });
  if (hianyzo.length) {
    lap.getRange(1, meglevo.length + 1, 1, hianyzo.length).setValues([hianyzo]).setFontWeight('bold');
    lap.setFrozenRows(1);
    const minden = meglevo.concat(hianyzo);
    hianyzo.forEach(function (f) {
      const c = minden.indexOf(f) + 1;
      if (rejtett.indexOf(f) >= 0) lap.hideColumns(c);
    });
  }
  return lap;
}

function olvas_(lap) {
  const utolsoOszlop = Math.max(1, lap.getLastColumn()), utolsoSor = lap.getLastRow();
  const ertekek = utolsoSor ? lap.getRange(1, 1, utolsoSor, utolsoOszlop).getValues() : [[]];
  const fej = {};
  (ertekek[0] || []).forEach(function (h, i) { if (h !== '' && fej[String(h)] === undefined) fej[String(h)] = i; });
  return { fej: fej, sorok: ertekek.slice(1), oszlopok: utolsoOszlop, ures: function () { const a = []; for (let i = 0; i < utolsoOszlop; i++) a.push(''); return a; } };
}

function formazas_(lap, F, sor, db) {
  Object.keys(FORMATUMOK).forEach(function (nev) {
    if (F[nev] !== undefined) lap.getRange(sor, F[nev] + 1, db, 1).setNumberFormat(FORMATUMOK[nev]);
  });
}
