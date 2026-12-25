// Runaway – the reward screen after a free walk or run.
// New badges fly in one by one, spinning, with a burst; then they take turns. With no new badge the day still gets a medal,
// made from what this training was good at. That medal is not collected, it is only for today.
import { NEON, BLUE, PURPLE, ORANGE } from './badges.js?v=my2xk1eo';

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
    <clipPath id="${id}c">${shape}/></clipPath></defs>
    ${shape} fill="${colour}" stroke="${colour}"/>${shape} fill="url(#${id}g)" stroke="url(#${id}g)"/>
    ${inner} fill="none" stroke="#0B0B0B" stroke-opacity=".32" stroke-width="1.4"/>${mk('#0B0B0B')}
    <g clip-path="url(#${id}c)"><rect class="rw-shine" x="-34" y="-6" width="20" height="80" fill="url(#${id}s)"/></g></svg>`;
}

// ---------- the stage ----------
const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
const P = 'perspective(760px) ';
export class Reward {
  // els: { stage, medal, rays, ring, bits, kicker, title, sub, dots }
  constructor(els) { this.e = els; this.run = 0; this.items = []; }
  stop() { this.run++; this.e.medal.getAnimations().forEach(a => a.cancel()); this.e.bits.innerHTML = ''; }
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
  put(i) {
    const it = this.items[i], e = this.e;
    e.medal.innerHTML = bigMedal(it); e.stage.style.setProperty('--rc', it.colour);
    [...e.dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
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
    const e = this.e; this.words(i, false); this.put(i); e.stage.classList.remove('lit');
    if (calm()) { e.stage.classList.add('lit'); this.words(i, true); await this.wait(400); return; }
    const spin = e.medal.animate([
      { transform: P + 'translateY(60px) scale(0) rotateY(-1620deg)', opacity: 0, offset: 0, easing: 'cubic-bezier(.2,.6,.35,1)' },
      { opacity: 1, offset: .12 },
      { transform: P + 'translateY(0px) scale(1.3) rotateY(0deg)', offset: .66, easing: 'ease-in-out' },
      { transform: P + 'translateY(0px) scale(.92) rotateY(0deg)', offset: .82, easing: 'ease-in-out' },
      { transform: P + 'translateY(0px) scale(1) rotateY(0deg)', opacity: 1, offset: 1 },
    ], { duration: 1700 });
    await this.wait(1080); if (me !== this.run) return;
    e.stage.classList.add('lit'); this.burst(this.items[i].colour); this.words(i, true);
    await spin.finished.catch(() => {});
  }
  leave() {
    this.e.stage.classList.remove('lit');
    if (calm()) return Promise.resolve();
    return this.e.medal.animate([{ transform: P + 'translateY(0px) scale(1) rotateY(0deg)', opacity: 1 }, { transform: P + 'translateY(-50px) scale(.2) rotateY(540deg)', opacity: 0 }], { duration: 380, easing: 'ease-in', fill: 'forwards' }).finished.then(a => a.cancel()).catch(() => {});
  }
  async flip(i, me) {
    const turn = (a, b, easing) => this.e.medal.animate([{ transform: P + `rotateY(${a}deg)` }, { transform: P + `rotateY(${b}deg)` }], { duration: 260, easing, fill: 'forwards' });
    if (calm()) { this.put(i); this.words(i, true); return; }
    const out = turn(0, 90, 'ease-in'); await out.finished.catch(() => {}); if (me !== this.run) return;
    this.put(i); this.words(i, true);
    const back = turn(-90, 0, 'cubic-bezier(.2,.8,.3,1.2)'); await back.finished.catch(() => {}); out.cancel(); back.cancel();
  }
  burst(colour) {
    const e = this.e, cols = [colour, colour, '#fff', NEON, ORANGE, BLUE];
    e.ring.animate([{ transform: 'scale(.4)', opacity: .95, borderWidth: '10px' }, { transform: 'scale(2.1)', opacity: 0, borderWidth: '1px' }], { duration: 720, easing: 'cubic-bezier(.1,.7,.3,1)' });
    e.stage.animate([{ transform: 'none' }, { transform: 'translate(-5px,3px)' }, { transform: 'translate(5px,-3px)' }, { transform: 'translate(-2px,1px)' }, { transform: 'none' }], { duration: 260 });
    e.bits.innerHTML = '';
    for (let k = 0; k < 46; k++) {
      const b = document.createElement('i'), a = Math.random() * Math.PI * 2, d = 110 + Math.random() * 130, w = 5 + Math.random() * 7, x = Math.cos(a) * d, y = Math.sin(a) * d;
      b.style.cssText = `width:${w}px;height:${k % 3 ? w : w * 2.1}px;background:${cols[k % cols.length]};border-radius:${k % 3 ? '50%' : '2px'}`;
      e.bits.appendChild(b);
      b.animate([
        { transform: 'translate(0,0) scale(1) rotate(0deg)', opacity: 1, easing: 'cubic-bezier(.1,.8,.4,1)' },
        { transform: `translate(${x}px,${y}px) scale(1) rotate(${200 + Math.random() * 400}deg)`, opacity: 1, offset: .5, easing: 'ease-in' },
        { transform: `translate(${x * 1.1}px,${y + 120}px) scale(.3) rotate(${600 + Math.random() * 400}deg)`, opacity: 0 },
      ], { duration: 1100 + Math.random() * 700, fill: 'forwards' });
    }
    clearTimeout(this.clean); this.clean = setTimeout(() => { e.bits.innerHTML = ''; }, 1900);
  }
}
