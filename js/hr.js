// Runaway – Bluetooth heart-rate strap (standard Heart Rate service, e.g. Polar H7), plus a pretend strap for ?demo.
const HR_SVC = '0000180d-0000-1000-8000-00805f9b34fb';
const HR_MEAS = '00002a37-0000-1000-8000-00805f9b34fb';
const BAT_SVC = '0000180f-0000-1000-8000-00805f9b34fb';
const BAT_LVL = '00002a19-0000-1000-8000-00805f9b34fb';
const normU = u => { u = String(u).toLowerCase(); if (/^[0-9a-f]{4}$/.test(u)) return '0000' + u + '-0000-1000-8000-00805f9b34fb'; return u; };
const errText = e => (e && e.message) || String(e);

// Heart-rate zones as % of max heart rate: Z1 50–60, Z2 60–70, Z3 70–80, Z4 80–90, Z5 90–100.
export const ZONE_COLOURS = [null, '#8A8A8A', '#4DA3FF', '#3DDC84', '#FF9F43', '#FF5A4E'];
export const ZONE_NAMES = [null, 'Bemelegítés', 'Könnyű, alap', 'Közepes', 'Erős', 'Maximális'];
export function zoneBounds(max) { return [0.5, 0.6, 0.7, 0.8, 0.9, 1].map(f => Math.round(f * max)); }   // b[z-1]..b[z] is zone z
export function zoneOf(bpm, max) {
  const b = zoneBounds(max);
  if (!bpm || bpm < b[0]) return 0;
  for (let z = 1; z <= 5; z++) if (bpm < b[z]) return z;
  return 5;
}

export class HeartRate extends EventTarget {
  constructor(log, store) {
    super();
    this.log = log || (() => {}); this.store = store;
    this.device = null; this.state = 'idle'; this.manual = false; this.retryTimer = null;
    this.bpm = 0; this.at = 0; this.contact = true; this.battery = null;
  }
  get available() { return !!navigator.bluetooth; }
  get connected() { return this.state === 'connected'; }
  // a reading younger than 5 s, from a strap that touches the skin
  get fresh() { return this.connected && this.contact && this.bpm > 0 && Date.now() - this.at < 5000; }
  get name() { return (this.device && this.device.name) || 'Pulzusmérő'; }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  setState(s) { this.state = s; this.emit('state', s); }

  async knownDevice() {
    if (!navigator.bluetooth || typeof navigator.bluetooth.getDevices !== 'function') return null;
    const saved = this.store.get('hrName', '');
    try {
      const list = await navigator.bluetooth.getDevices();
      return list.find(d => saved && d.name === saved) || list.find(d => /^polar|heart|hrm|h7|h10/i.test(d.name || '') && !/^pafers/i.test(d.name || '')) || null;
    } catch (e) { return null; }
  }
  // must be called straight from a tap
  pick() {
    this.log('Pulzusmérő választó');
    return navigator.bluetooth.requestDevice({ filters: [{ services: [HR_SVC] }], optionalServices: [BAT_SVC] })
      .then(d => this.use(d, false));
  }
  async use(device, quick) {
    this.device = device; this.manual = false;
    device.removeEventListener('gattserverdisconnected', this._onDisc || (() => {}));
    this._onDisc = () => this.onDisconnected();
    device.addEventListener('gattserverdisconnected', this._onDisc);
    this.store.set('hrName', device.name || '');
    this.log('Pulzusmérő: ' + (device.name || '?') + (quick ? ' (gyors)' : ''));
    if (quick && typeof device.watchAdvertisements === 'function') { try { await device.watchAdvertisements(); } catch (e) {} }
    return this.connect();
  }
  async connect() {
    this.setState('connecting');
    try {
      const server = await this.device.gatt.connect();
      const services = await server.getPrimaryServices();
      const svc = services.find(s => normU(s.uuid) === HR_SVC);
      if (!svc) throw new Error('Ezen az eszközön nincs pulzus-szolgáltatás.');
      const ch = (await svc.getCharacteristics()).find(c => normU(c.uuid) === HR_MEAS);
      if (!ch) throw new Error('Hiányzik a pulzusadat-csatorna.');
      ch.removeEventListener('characteristicvaluechanged', this._onData || (() => {}));
      this._onData = ev => this.onData(ev.target.value);
      ch.addEventListener('characteristicvaluechanged', this._onData);
      await ch.startNotifications();
      this.setState('connected');
      this.log('Pulzusmérő kapcsolódva');
      const bat = services.find(s => normU(s.uuid) === BAT_SVC);
      if (bat) {
        try { const c = (await bat.getCharacteristics()).find(x => normU(x.uuid) === BAT_LVL); if (c) { this.battery = (await c.readValue()).getUint8(0); this.log('Pulzusmérő elem: ' + this.battery + ' %'); this.emit('state', this.state); } } catch (e) {}
      }
      return true;
    } catch (e) {
      this.log('Pulzusmérő hiba: ' + errText(e));
      if (!this.manual && this.device) { this.setState('lost'); this.scheduleRetry(); } else this.setState('idle');
      return false;
    }
  }
  // Heart Rate Measurement: flags byte, then the rate as uint8 or uint16 (flag bit 0); bits 1–2 tell skin contact
  onData(dv) {
    const flags = dv.getUint8(0);
    const bpm = flags & 1 ? dv.getUint16(1, true) : dv.getUint8(1);
    const contactSupported = !!(flags & 4), contact = contactSupported ? !!(flags & 2) : true;
    if (contact !== this.contact) this.log(contact ? 'Pulzusmérő: érintkezik' : 'Pulzusmérő: nincs bőrkontaktus');
    this.contact = contact;
    if (bpm > 25 && bpm < 240) { this.bpm = bpm; this.at = Date.now(); }
    this.emit('hr', { bpm: this.bpm, contact });
  }
  disconnect() {
    this.manual = true; clearTimeout(this.retryTimer);
    try { if (this.device && this.device.gatt.connected) this.device.gatt.disconnect(); } catch (e) {}
    this.bpm = 0; this.setState('idle');
  }
  onDisconnected() {
    if (this.manual) { this.setState('idle'); return; }
    this.log('Pulzusmérő kapcsolata megszakadt');
    this.setState('lost');
    this.scheduleRetry();
  }
  scheduleRetry() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      if (this.manual || !this.device || this.state === 'connected') return;
      this.log('Pulzusmérő újracsatlakozás…');
      this.connect();
    }, 3000);
  }
}

// A pretend strap: the pulse follows the treadmill's speed and incline with a lag (?demo; ?hr=+10 shifts it).
export class DemoHeartRate extends HeartRate {
  constructor(log, store, getMachine, timeScale, offset) {
    super(log, store);
    this.getMachine = getMachine; this.timeScale = timeScale || 1; this.offset = offset || 0; this.timer = null; this.sim = 70;
  }
  get available() { return true; }
  // known once it has been connected here, like a real strap in Bluefy
  async knownDevice() { const n = this.store.get('hrName', ''); return n ? { name: n } : null; }
  pick() { return this.use({ name: 'Polar H7 DEMO' }); }
  async use(device) { this.device = device; this.manual = false; this.store.set('hrName', device.name || ''); return this.connect(); }
  async connect() {
    this.setState('connecting');
    await new Promise(r => setTimeout(r, 300));
    clearInterval(this.timer);
    this.timer = setInterval(() => this.tick(), 1000);
    this.battery = 80;
    this.setState('connected');
    this.log('Demó pulzusmérő kapcsolódva');
    return true;
  }
  disconnect() { this.manual = true; clearInterval(this.timer); this.bpm = 0; this.setState('idle'); }
  tick() {
    const m = this.getMachine() || { speed: 0, incline: 0 };
    const target = m.speed > 0.05 ? 58 + 6.4 * m.speed + 2.2 * m.incline + this.offset : 68 + this.offset;
    const k = 1 - Math.exp(-this.timeScale / 35);   // about a 35 s lag, sped up with the demo clock
    this.sim += (target - this.sim) * k;
    this.bpm = Math.round(this.sim + (Math.random() - 0.5) * 2); this.at = Date.now(); this.contact = true;
    this.emit('hr', { bpm: this.bpm, contact: true });
  }
}
