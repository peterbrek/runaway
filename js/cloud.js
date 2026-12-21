// Runaway – connection to the user's Google Sheet web app (Apps Script): route list, GPX download, run log.
export const MIN_SCRIPT = 1;

export class CloudError extends Error {
  constructor(msg, kind) { super(msg); this.kind = kind; }
}

export class Cloud {
  constructor(store, log, allowLocal) {
    this.store = store; this.log = log; this.allowLocal = allowLocal;
    this.api = store.get('api', ''); this.kulcs = store.get('kulcs', '');
  }
  get linked() { return !!(this.api && this.kulcs); }

  // Reads ?api=…&kulcs=… from a link (pasted or the page's own address). Returns true if it held a valid pair.
  takeLink(text) {
    let u;
    try { u = new URL(String(text).trim(), location.href); } catch (e) { return false; }
    const api = u.searchParams.get('api'), kulcs = u.searchParams.get('kulcs');
    if (!api || !kulcs) return false;
    if (!this.validApi(api)) throw new CloudError('A linkben lévő cím nem Google-webalkalmazás. Másold ki újra a táblázatból (Runaway › Hozzáférési link).', 'link');
    this.api = api; this.kulcs = kulcs;
    this.store.set('api', api); this.store.set('kulcs', kulcs);
    return true;
  }
  validApi(api) {
    if (/^https:\/\/script\.google\.com\/\S+\/exec$/.test(api)) return true;
    return this.allowLocal && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(api);
  }
  unlink() { this.api = ''; this.kulcs = ''; this.store.del('api'); this.store.del('kulcs'); }

  async call(params, { post = false, timeout = 60000 } = {}) {
    if (!this.linked) throw new CloudError('Nincs összekötve a táblázattal.', 'link');
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeout) : 0;
    let res, text;
    try {
      if (post) {
        res = await fetch(this.api, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...params, kulcs: this.kulcs }), redirect: 'follow', signal: ctl && ctl.signal });
      } else {
        const q = new URLSearchParams({ ...params, kulcs: this.kulcs });
        res = await fetch(this.api + '?' + q.toString(), { redirect: 'follow', signal: ctl && ctl.signal, cache: 'no-store' });
      }
      text = await res.text();
    } catch (e) {
      throw new CloudError(e && e.name === 'AbortError' ? 'A táblázat nem válaszolt időben.' : 'Nincs kapcsolat a táblázattal.', 'net');
    } finally { if (timer) clearTimeout(timer); }
    let j;
    try { j = JSON.parse(text); } catch (e) {
      throw new CloudError('A webalkalmazás nem adatot küldött. A telepítésnél a Hozzáférés legyen „Bárki”, és csinálj új verziót.', 'deploy');
    }
    if (!j.ok) {
      if (j.hiba === 'nincs_hozzaferes') throw new CloudError('Nincs hozzáférés: a kulcs megváltozott. Nyisd meg az új linket (Runaway › Hozzáférési link).', 'key');
      if (j.hiba === 'nincs_setup') throw new CloudError('A táblázatban még nem futott a setup (Runaway › Lapok és mappa előkészítése).', 'setup');
      if (j.hiba === 'nem_tablazat') throw new CloudError('A szkript nem táblázathoz tartozik. A táblázatból, a Bővítmények › Apps Script menüvel hozd létre.', 'setup');
      if (j.hiba === 'ismeretlen_muvelet') throw new CloudError('Ehhez frissíteni kell a Code.gs-t.', 'version');
      throw new CloudError(j.uzenet || 'A táblázat hibát jelzett.', 'script');
    }
    if ((j.verzio || 0) < MIN_SCRIPT) throw new CloudError('Ehhez frissíteni kell a Code.gs-t.', 'version');
    return j;
  }

  library() { return this.call({ m: 'adatok' }, { timeout: 300000 }); }
  gpx(id) { return this.call({ m: 'gpx', id }, { timeout: 90000 }); }
  saveRun(futas) { return this.call({ m: 'futas', futas }, { post: true, timeout: 45000 }); }
}
