// Runaway – the reward screen after a free walk or run.
// New badges fly in one by one, spinning, with a burst; then they take turns. With no new badge the day still gets a medal,
// made from what this training was good at. That medal is not collected, it is only for today.
import { NEON, BLUE, PURPLE, ORANGE } from './badges.js?v=my31srz3';

// ---------- today's medal ----------
const text = (t, unit, size) => c => `<text x="34" y="${unit ? 37 : 41}" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="800" font-style="italic" font-size="${size}" fill="${c}">${t}</text>`
  + (unit ? `<text x="34" y="46" text-anchor="middle" font-family="Barlow Condensed, sans-serif" font-weight="700" font-size="8.5" letter-spacing=".8" fill="${c}">${unit}</text>` : '');
const mountain = c => `<path d="M18 45 L30 25 L36.5 34.5 L41 28 L51 45 Z" fill="${c}"/>`;
const weekStart = at => { const d = new Date(at); return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getDay() + 6) % 7).getTime(); };

export function medalOfTheDay(rec, runs, zoneName, zoneColour) {
  const upTo = runs.filter(r => r.at <= rec.at), n = upTo.length, week = upTo.filter(r => r.at >= weekStart(rec.at)).length;
  const good = [];
  if (rec.zh && rec.zt) {
    const tot = rec.zt.reduce((a, b) => a + b, 0), pct = tot ? Math.round((rec.zt[rec.zh.z - 1] || 0) / tot * 100) : 0;
    if (tot >= 600 && pct >= 60) good.push({ title: 'Zónamester', sub: pct + ' %-ban a ' + zoneName(rec.zh.z).toLowerCase() + ' zónában', colour: zoneColour(rec.zh.z), mk: text(pct + '%', 'ZÓNA', 19) });
  }
  if (rec.climb >= 100) good.push({ title: 'Hegymenet', sub: '+' + rec.climb + ' m szint egy edzésen', colour: BLUE, mk: mountain });
  if (rec.time >= 2700) good.push({ title: 'Kitartó', sub: Math.round(rec.time / 60) + ' perc mozgásban', colour: PURPLE, mk: text(Math.round(rec.time / 60), 'PERC', 23) });
  if (week >= 3) good.push({ title: 'Jó hét', sub: 'Ez már a ' + week + '. edzésed a héten', colour: ORANGE, mk: text(week + '.', 'E HÉTEN', 23) });
  const m = good.length ? good[n % good.length] : { title: 'Megcsináltad', sub: n + '. edzésed a gépen', colour: NEON, mk: text(n + '.', 'EDZÉS', n > 99 ? 18 : 23) };
  return { ...m, kicker: 'Mai érem', round: true };
}

// ---------- the big medal ----------
const pts = (n, r1, r2, turn = -90) => Array.from({ length: n * (r2 ? 2 : 1) }, (_, i) => {
  const a = (360 / (n * (r2 ? 2 : 1)) * i + turn) * Math.PI / 180, r = r2 && i % 2 ? r2 : r1;
  return (34 + r * Math.cos(a)).toFixed(2) + ',' + (34 + r * Math.sin(a)).toFixed(2);
}).join(' ');
let uid = 0;
export function bigMedal({ colour, mk, round }) {
  const id = 'rm' + ++uid;
  const shape = round ? `<polygon points="${pts(16, 31, 28.4)}" stroke-width="3" stroke-linejoin="round"` : `<polygon points="${pts(6, 29)}" stroke-width="5" stroke-linejoin="round"`;
  const inner = round ? '<circle cx="34" cy="34" r="24"' : `<polygon points="${pts(6, 24)}" stroke-linejoin="round"`;
  return `<svg viewBox="0 0 68 68" width="100%" height="100%" style="display:block;overflow:visible" aria-hidden="true"><defs>
    <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".42" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient>
    <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
    <radialGradient id="${id}d"><stop offset=".72" stop-color="#000" stop-opacity=".6"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
    <clipPath id="${id}c">${shape}/></clipPath></defs><circle cx="34" cy="38" r="39" fill="url(#${id}d)"/>
    ${shape} fill="${colour}" stroke="${colour}"/>${shape} fill="url(#${id}g)" stroke="url(#${id}g)"/>
    ${inner} fill="none" stroke="#0B0B0B" stroke-opacity=".32" stroke-width="1.4"/>${mk('#0B0B0B')}
    <g clip-path="url(#${id}c)"><rect class="rw-shine" x="-34" y="-6" width="20" height="80" fill="url(#${id}s)"/></g></svg>`;
}

// ---------- the stage ----------
// Everything that moves only changes transform and opacity, on layers drawn beforehand, so the phone does not redraw while it moves:
// .rw-pop grows and fades, .rw-medal inside it only turns (its perspective is on .rw-pop), the rays are a picture drawn once per colour.
// The medal turns at most ~18 degrees between two frames; much more than that looks jerky however fast the phone is.
const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const HIT = 1250, SPIN = -720;
export class Reward {
  // els: { stage, pop, medal, rays, ring, bits, kicker, title, sub, dots }
  constructor(els) { this.e = els; this.run = 0; this.items = []; }
  stop() {
    const e = this.e; this.run++; clearTimeout(this.clean);
    [e.pop, e.medal].forEach(el => el.getAnimations().forEach(a => a.cancel()));
    e.stage.classList.remove('lit', 'rest'); e.pop.style.opacity = .01; e.bits.innerHTML = '';
  }
  async play(items) {
    this.stop(); const me = this.run; this.items = items;
    this.e.dots.innerHTML = items.length > 1 ? items.map(() => '<i></i>').join('') : '';
    for (let i = 0; i < items.length; i++) {
      await this.intro(i, me); if (me !== this.run) return;
      if (i < items.length - 1) { await this.wait(1500); if (me !== this.run) return; await this.leave(); if (me !== this.run) return; }
    }
    // then the badges take turns
    for (let i = 0; items.length > 1; i = (i + 1) % items.length) {
      await this.wait(3000); if (me !== this.run) return;
      await this.flip(i, me); if (me !== this.run) return;
    }
  }
  wait(ms) { return new Promise(r => setTimeout(r, ms)); }
  // waits until the new screen is drawn and three frames in a row came on time (half a second at most)
  steady() {
    return new Promise(done => {
      const t0 = performance.now(), end = () => { clearTimeout(limit); done(); }, limit = setTimeout(done, 700);
      let last = 0, good = 0;
      const frame = t => { good = last && t - last < 25 ? good + 1 : 0; last = t; if (good >= 3 || performance.now() - t0 > 500) end(); else requestAnimationFrame(frame); };
      requestAnimationFrame(frame);
    });
  }
  put(i) {
    const it = this.items[i], e = this.e;
    e.medal.innerHTML = bigMedal(it); e.stage.style.setProperty('--rc', it.colour); this.drawRays(it.colour);
    [...e.dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
  }
  drawRays(colour) {
    if (this.raysIn === colour) return; this.raysIn = colour;
    const c = this.e.rays, S = 748, R = S / 2, x = c.getContext('2d'); c.width = c.height = S;
    const g = x.createRadialGradient(R, R, 0, R, R, R); g.addColorStop(0, colour); g.addColorStop(.4, colour); g.addColorStop(.96, colour + '00');
    x.globalAlpha = .34; x.fillStyle = g; x.beginPath();
    for (let a = 0; a < 360; a += 20) { x.moveTo(R, R); x.arc(R, R, R, a * Math.PI / 180, (a + 7) * Math.PI / 180); }
    x.fill();
  }
  words(i, show) {
    const it = this.items[i], e = this.e;
    if (show) { e.kicker.textContent = it.kicker; e.title.textContent = it.title; e.sub.textContent = it.sub; }
    [e.kicker, e.title, e.sub].forEach((el, k) => {
      el.style.opacity = show ? 1 : 0;
      if (show && !calm()) el.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { duration: 380, delay: k * 90, easing: 'cubic-bezier(.2,.8,.3,1)', fill: 'backwards' });
    });
  }
  async intro(i, me) {
    const e = this.e; this.words(i, false); e.stage.classList.remove('lit', 'rest');
    e.pop.style.opacity = .01;   // as good as invisible, but the phone already draws it
    this.put(i); this.makeBits(this.items[i].colour);
    if (calm()) { e.pop.style.opacity = 1; e.stage.classList.add('lit', 'rest'); this.words(i, true); await this.wait(400); return; }
    await this.steady(); if (me !== this.run) return;
    const turn = e.medal.animate([{ transform: `rotateY(${SPIN}deg)` }, { transform: 'rotateY(0deg)' }], { duration: HIT, easing: 'cubic-bezier(.3,.55,.5,1)' });
    const fade = e.pop.animate([{ opacity: .01 }, { opacity: 1 }], { duration: 220, easing: 'linear', fill: 'forwards' });
    const grow = e.pop.animate([{ transform: 'translateY(50px) scale(.12)' }, { transform: 'translateY(0px) scale(1.22)' }], { duration: HIT, easing: 'cubic-bezier(.4,.3,.45,1)', fill: 'forwards' });
    await grow.finished.catch(() => {}); if (me !== this.run) return;
    e.pop.style.opacity = 1; fade.cancel(); turn.cancel();
    const settle = e.pop.animate([{ transform: 'translateY(0px) scale(1.22)', easing: 'ease-in-out' }, { transform: 'translateY(0px) scale(.94)', offset: .5, easing: 'ease-in-out' }, { transform: 'translateY(0px) scale(1)' }], { duration: 520 });
    grow.cancel(); e.stage.classList.add('lit'); this.burst(); this.words(i, true);
    await settle.finished.catch(() => {}); if (me !== this.run) return;
    e.stage.classList.add('rest');
  }
  async leave() {
    const e = this.e; e.stage.classList.remove('lit');
    if (calm()) return;
    const o = { duration: 380, easing: 'ease-in', fill: 'forwards' };
    const turn = e.medal.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(300deg)' }], o);
    const go = e.pop.animate([{ transform: 'translateY(0px) scale(1)', opacity: 1 }, { transform: 'translateY(-50px) scale(.2)', opacity: 0 }], o);
    await go.finished.catch(() => {}); e.pop.style.opacity = .01; go.cancel(); turn.cancel();
  }
  async flip(i, me) {
    const e = this.e, turn = (a, b, easing) => e.medal.animate([{ transform: `rotateY(${a}deg)` }, { transform: `rotateY(${b}deg)` }], { duration: 260, easing, fill: 'forwards' });
    if (calm()) { this.put(i); this.words(i, true); return; }
    e.stage.classList.remove('rest');
    const out = turn(0, 90, 'ease-in'); await out.finished.catch(() => {}); if (me !== this.run) return;
    this.put(i); this.words(i, true);
    const back = turn(-90, 0, 'cubic-bezier(.2,.8,.3,1.2)'); await back.finished.catch(() => {}); out.cancel(); back.cancel();
    if (me === this.run) e.stage.classList.add('rest');
  }
  makeBits(colour) {
    const cols = [colour, colour, '#fff', NEON, ORANGE, BLUE]; clearTimeout(this.clean);
    this.e.bits.innerHTML = Array.from({ length: 46 }, (_, k) => { const w = (5 + Math.random() * 7).toFixed(1); return `<i style="opacity:0;width:${w}px;height:${k % 3 ? w : (w * 2.1).toFixed(1)}px;background:${cols[k % cols.length]};border-radius:${k % 3 ? '50%' : '2px'}"></i>`; }).join('');
  }
  burst() {
    const e = this.e;
    e.ring.animate([{ transform: 'scale(.4)', opacity: .95 }, { transform: 'scale(2.1)', opacity: 0 }], { duration: 720, easing: 'cubic-bezier(.1,.7,.3,1)' });
    e.stage.animate([{ transform: 'translate(0px,0px)' }, { transform: 'translate(-5px,3px)' }, { transform: 'translate(5px,-3px)' }, { transform: 'translate(-2px,1px)' }, { transform: 'translate(0px,0px)' }], { duration: 260 });
    [...e.bits.children].forEach(b => {
      const a = Math.random() * Math.PI * 2, d = 110 + Math.random() * 130, x = Math.cos(a) * d, y = Math.sin(a) * d;
      b.animate([
        { transform: 'translate(0px,0px) scale(1) rotate(0deg)', opacity: 1, easing: 'cubic-bezier(.1,.8,.4,1)' },
        { transform: `translate(${x}px,${y}px) scale(1) rotate(${200 + Math.random() * 400}deg)`, opacity: 1, offset: .5, easing: 'ease-in' },
        { transform: `translate(${x * 1.1}px,${y + 120}px) scale(.3) rotate(${600 + Math.random() * 400}deg)`, opacity: 0 },
      ], { duration: 1100 + Math.random() * 700, fill: 'forwards' });
    });
    clearTimeout(this.clean); this.clean = setTimeout(() => { e.bits.innerHTML = ''; }, 1900);
  }
}
