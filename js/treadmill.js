// Runaway – Bluetooth link to the PAFERS treadmill (BH i.F2W), proven in the /teszt page.
// Protocol notes: claude/runaway/README.md in the Project, and teszt/index.html.
const PAF_SVC = '72d70001-501f-46f7-95f9-23846ee1aba3';
const PAF_W = '72d70002-501f-46f7-95f9-23846ee1aba3';
const PAF_N = '72d70003-501f-46f7-95f9-23846ee1aba3';
const INFO = '0000180a-0000-1000-8000-00805f9b34fb';
const POLL = [0x55, 0x0d, 0x0a, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
export const MAX_SPEED = 16, MAX_INCLINE = 12;

// Bluefy reports UUIDs in capitals and standard ones in short form
const normU = u => { u = String(u).toLowerCase(); if (/^[0-9a-f]{4}$/.test(u)) return '0000' + u + '-0000-1000-8000-00805f9b34fb'; return u; };
const hex = b => Array.from(b).map(x => x.toString(16).padStart(2, '0')).join(' ');
export function errText(e) {
  if (e && e.message) return e.message;
  try { return String(e); } catch (x) { return 'ismeretlen hiba'; }
}

export class Treadmill extends EventTarget {
  constructor(log) {
    super();
    this.log = log || (() => {});
    this.device = null; this.w = null; this.n = null;
    this.state = 'idle'; // idle | connecting | connected | lost
    this.manual = false; this.pending = 0; this.queue = Promise.resolve();
    this.pollTimer = null; this.retryTimer = null;
    this.forwardButtons = true;
    this.last = { speed: 0, incline: 0, at: 0 };
  }
  get available() { return !!navigator.bluetooth; }
  get connected() { return this.state === 'connected'; }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  setState(s) { this.state = s; this.emit('state', s); }

  async knownDevice() {
    if (!navigator.bluetooth || typeof navigator.bluetooth.getDevices !== 'function') return null;
    try { const d = await navigator.bluetooth.getDevices(); return d.find(x => (x.name || '').toUpperCase().startsWith('PAFERS')) || null; }
    catch (e) { return null; }
  }
  // must be called straight from a tap
  pick() {
    this.log('Eszközválasztó');
    return navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'PAFERS' }], optionalServices: [PAF_SVC, INFO] })
      .then(d => this.use(d, false));
  }
  async use(device, quick) {
    this.device = device; this.manual = false;
    device.removeEventListener('gattserverdisconnected', this._onDisc || (() => {}));
    this._onDisc = () => this.onDisconnected();
    device.addEventListener('gattserverdisconnected', this._onDisc);
    this.log('Gép: ' + (device.name || '?') + (quick ? ' (gyors)' : ''));
    if (quick && typeof device.watchAdvertisements === 'function') { try { await device.watchAdvertisements(); } catch (e) {} }
    return this.connect();
  }
  async connect() {
    this.setState('connecting');
    try {
      const server = await this.device.gatt.connect();
      const services = await server.getPrimaryServices();
      const svc = services.find(s => normU(s.uuid) === PAF_SVC);
      if (!svc) throw new Error('Ez nem a futópad Pafers-szolgáltatása.');
      const chars = await svc.getCharacteristics();
      this.w = chars.find(c => normU(c.uuid) === PAF_W);
      this.n = chars.find(c => normU(c.uuid) === PAF_N);
      if (!this.w || !this.n) throw new Error('Hiányzik a futópad írási vagy adatcsatornája.');
      this.n.removeEventListener('characteristicvaluechanged', this._onData || (() => {}));
      this._onData = ev => this.onData(ev.target.value);
      this.n.addEventListener('characteristicvaluechanged', this._onData);
      await this.n.startNotifications();
      this.startPolling();
      this.setState('connected');
      this.log('Kapcsolódva');
      return true;
    } catch (e) {
      this.log('Csatlakozási hiba: ' + errText(e));
      if (!this.manual && this.device) { this.setState('lost'); this.scheduleRetry(); }
      else this.setState('idle');
      return false;
    }
  }
  disconnect() {
    this.manual = true; clearTimeout(this.retryTimer); clearInterval(this.pollTimer);
    try { if (this.device && this.device.gatt.connected) this.device.gatt.disconnect(); } catch (e) {}
    this.setState('idle');
  }
  onDisconnected() {
    clearInterval(this.pollTimer);
    if (this.manual) { this.setState('idle'); return; }
    this.log('Kapcsolat megszakadt');
    this.setState('lost');
    this.scheduleRetry();
  }
  scheduleRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (this.manual || !this.device || this.state === 'connected') return;
      this.log('Újracsatlakozás…');
      this.connect();
    }, 2000);
  }
  startPolling() {
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => { if (this.state === 'connected' && this.pending < 2) this.write(POLL, null); }, 500);
  }
  write(bytes, label) {
    const data = new Uint8Array(bytes), ch = this.w;
    if (!ch) return Promise.resolve();
    this.pending++;
    this.queue = this.queue.then(async () => {
      try {
        if (ch.properties.write && typeof ch.writeValueWithResponse === 'function') await ch.writeValueWithResponse(data);
        else await ch.writeValue(data);
        if (label) this.log('>> ' + hex(data) + '  ' + label);
      } catch (e) { if (label) this.log('Írási hiba (' + label + '): ' + errText(e)); }
      finally { this.pending--; }
    });
    return this.queue;
  }
  onData(dv) {
    const b = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
    if (b.length === 13 && b[0] === 0x55) {
      const speed = b[9] + b[10] / 100, incline = b[11];
      this.last = { speed, incline, at: Date.now() };
      this.emit('data', this.last);
    } else if (b.length === 4 && b[0] === 0x55 && b[1] === 0x09 && b[2] === 0x01) {
      const start = b[3] === 0x01;
      this.log('A gép ' + (start ? 'START' : 'STOP') + ' gombja');
      if (this.forwardButtons) { if (start) this.start(); else this.stop(); }
      this.emit('button', { start });
    } else if (!(b.length === 5 && b[1] === 0xc0)) {
      this.log('<< ' + hex(b));
    }
  }
  start() { return this.write([0x55, 0x0a, 0x01, 0x01], 'start'); }
  stop() { return this.write([0x55, 0x0a, 0x01, 0x02], 'stop'); }
  setSpeed(kmh) {
    kmh = Math.max(1, Math.min(MAX_SPEED, Math.round(kmh * 10) / 10));
    const whole = Math.floor(kmh + 1e-6), hundredths = Math.round((kmh - whole) * 100);
    return this.write([0x55, 0x0f, 0x02, whole, hundredths], 'sebesség ' + kmh + ' km/h');
  }
  setIncline(pct) {
    pct = Math.max(0, Math.min(MAX_INCLINE, Math.round(pct)));
    return this.write([0x55, 0x11, 0x01, pct], 'emelkedő ' + pct + ' %');
  }
}

// A pretend treadmill for trying the app without the machine (?demo in the address).
export class DemoTreadmill extends Treadmill {
  constructor(log, opts = {}) {
    super(log);
    this.targetRun = opts.speed || 10.5;
    // ?running: the belt already goes when the app connects (started on the machine)
    this.sim = opts.running ? { running: true, speed: this.targetRun, target: this.targetRun, incline: 0, inclineTarget: 0 } : { running: false, speed: 0, target: 0, incline: 0, inclineTarget: 0 };
    this.timer = null;
  }
  get available() { return true; }
  async knownDevice() { return null; }   // the demo starts like the very first time: the first page asks for a tap
  // the machine's own buttons (the demo panel stands in for them)
  press(what, d) {
    const s = this.sim; if (!s.running) return false;
    if (what === 'speed') { s.target = Math.round(Math.max(1, Math.min(MAX_SPEED, s.target + d)) * 10) / 10; this.targetRun = s.target; }
    else s.inclineTarget = Math.max(0, Math.min(MAX_INCLINE, s.inclineTarget + d));
    this.log('Demó: a gépen ' + (what === 'speed' ? 'sebesség ' + s.target.toFixed(1) + ' km/h' : 'emelkedő ' + s.inclineTarget + ' %'));
    return true;
  }
  pick() { return this.use({ name: 'PAFERS_DEMO' }, false); }
  async use(device) { this.device = device; this.manual = false; return this.connect(); }
  async connect() {
    this.setState('connecting');
    await new Promise(r => setTimeout(r, 1500));   // long enough to see the connecting screen
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 1000);
    this.setState('connected');
    this.log('Demó futópad kapcsolódva');
    return true;
  }
  disconnect() { this.manual = true; clearInterval(this.timer); this.setState('idle'); }
  // test helper: the link drops, the belt keeps going, the app reconnects after 2 s
  simulateDrop() { clearInterval(this.timer); this.runOn = setInterval(() => this.tickSilently(), 1000); this.onDisconnected(); }
  tickSilently() { const t = this.timer; this.timer = null; this.tick(true); this.timer = t; }
  scheduleRetry() { clearTimeout(this.retryTimer); this.retryTimer = setTimeout(() => { if (!this.manual) this.connect(); }, 2000); }
  tick(silent) {
    if (!silent && this.runOn) { clearInterval(this.runOn); this.runOn = null; }
    const s = this.sim;
    if (s.running) {
      // the runner speeds up on the console after Start
      if (s.target < this.targetRun && s.speed >= s.target) s.target = Math.min(this.targetRun, s.target + 1.5);
      s.speed += Math.sign(s.target - s.speed) * Math.min(Math.abs(s.target - s.speed), 1);
    } else s.speed = Math.max(0, s.speed - 3);
    if (s.incline !== s.inclineTarget) s.incline += Math.sign(s.inclineTarget - s.incline);
    if (silent) return;
    this.last = { speed: Math.round(s.speed * 10) / 10, incline: s.incline, at: Date.now() };
    this.emit('data', this.last);
  }
  write(bytes, label) {
    const s = this.sim;
    if (bytes[1] === 0x0a) { s.running = bytes[3] === 1; if (s.running) { s.speed = 1; s.target = 1; } }
    if (bytes[1] === 0x0f) { s.target = bytes[3] + bytes[4] / 100; this.targetRun = s.target; }
    if (bytes[1] === 0x11) s.inclineTarget = bytes[3];
    if (label) this.log('>> ' + hex(bytes) + '  ' + label);
    return Promise.resolve();
  }
}
