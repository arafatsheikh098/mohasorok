// Ghost car: your best run on a route comes back as a see-through bus that drives it again, second by second.
// Every solo trip that starts at the origin terminal is recorded (4 samples a second, by drive time, so pauses
// don't count); a run faster than the saved one replaces it. The runs stay in this browser (IndexedDB, a database of
// their own: the shared 'mohasorok' one is opened by version 1 of the game too, so it can't get a new store).
import * as THREE from 'three';
import { buildBus } from './busModel.js';
import { buildPersonal, isPersonal } from './personal.js';
import { OPERATORS } from './operators.js';
import { AI_TEX } from './config.js';
import { fmtRace } from './raceui.js';

const DB = 'mohasorok-ghosts', STORE = 'runs';
const HZ = 4;
const F = 10;                  // per sample: t, x, y, z, ry, rx, rz, steer, v, s (route position)
export const GHOST_COLOR = '#9fd8ff';

let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => { dbp = null; rej(r.error); };
  });
  return dbp;
}
async function req(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode), q = fn(t.objectStore(STORE));
    t.oncomplete = () => res(q.result);
    t.onerror = () => rej(t.error);
  });
}
export const getRun = (id) => req('readonly', (s) => s.get(id));
const putRun = (rec) => req('readwrite', (s) => s.put(rec));
export const ghostKey = (route, cls) => `${route}|${cls}`;

export class GhostCar {
  constructor(scene) {
    this.scene = scene;
    this.rec = null;            // the run being recorded
    this.play = null;           // the saved run being shown
    this.model = null; this.modelKey = '';
    this.mat = new THREE.MeshBasicMaterial({ color: GHOST_COLOR, transparent: true, opacity: 0.3, depthWrite: false });
    this.cur = null;
    this.bests = new Map();     // key -> best time (s), for the menu
  }

  // a new drive: record it (key = null: not a run that counts), and show the saved best if `play`
  async begin(key, { look, play }) {
    this.key = key;
    this.rec = key ? { buf: [], t: -1, rerouted: false, look } : null;
    this.stop();
    if (!key || !play) return null;
    const token = (this.token = {});
    const best = await getRun(key).catch(() => null);
    if (this.token !== token || !best?.data) return null;
    const d = new Float32Array(best.data), n = d.length / F;
    // the farthest along the route by each sample: for the gap (a bus that backed up a little doesn't confuse it)
    const smax = new Float32Array(n);
    for (let i = 0, m = -Infinity; i < n; i++) { m = Math.max(m, d[i * F + 9]); smax[i] = m; }
    this.play = { ...best, d, n, smax };
    this._model(best.look);
    return best;
  }
  // every frame while driving (t = drive time in s)
  record(t, bus, phys, s) {
    const r = this.rec;
    if (!r || t - r.t < 1 / HZ) return;
    if (t < r.t) { r.buf.length = 0; }         // (the clock went back to 0: a fresh start)
    r.t = t;
    const p = bus.root.position, o = bus.root.rotation;
    r.buf.push(t, p.x, p.y, p.z, o.y, o.x, o.z, phys.steer, phys.v, s);
  }
  // a wrong turn rebuilt the route: its positions along the route (s) no longer line up with the saved run
  rerouted() { if (this.rec) this.rec.rerouted = true; }
  cancel() { this.rec = null; }
  // the drive is over: keep it if it beat the saved run. → { saved, prev } or null
  async finish(time) {
    const r = this.rec, key = this.key;
    this.rec = null;
    if (!r || !key || r.buf.length < F * 8) return null;
    const prev = await getRun(key).catch(() => null);
    if (prev && prev.time <= time) return { saved: false, prev: prev.time };
    try {
      await putRun({ id: key, time, look: r.look, rerouted: r.rerouted, at: Date.now(), data: new Float32Array(r.buf).buffer });
    } catch { return null; }
    this.bests.set(key, time);
    return { saved: true, prev: prev?.time ?? null };
  }
  async best(key) {
    if (this.bests.has(key)) return this.bests.get(key);
    const r = await getRun(key).catch(() => null);
    this.bests.set(key, r?.time ?? null);
    return r?.time ?? null;
  }
  stop() {
    this.play = null; this.cur = null;
    if (this.model) { this.model.root.visible = false; this.tag.visible = false; }
  }

  // the see-through vehicle (built once per look, then reused)
  _model(look = {}) {
    const k = `${look.type}|${look.op}|${look.paint}`;
    if (this.model && this.modelKey === k) return;
    if (this.model) this.scene.remove(this.model.root);
    let m;
    try {
      if (isPersonal(look.type)) m = buildPersonal(look.type, look.paint);
      else m = buildBus(look.type || 'ak1j', OPERATORS.find((o) => o.id === look.op && !o.custom) || OPERATORS[0], { texScale: AI_TEX, seed: 77 });
    } catch { m = buildBus('ak1j', OPERATORS[0], { texScale: AI_TEX, seed: 77 }); }
    m.root.traverse((o) => {
      if (o.isMesh) { o.material = this.mat; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 5; }
      if (o.isLight || o.isSprite || o.isPoints) o.visible = false;
    });
    m.root.visible = false;
    this.scene.add(m.root);
    this.model = m; this.modelKey = k;
    if (!this.tag) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 112;
      this.tagTex = new THREE.CanvasTexture(c);
      this.tagTex.colorSpace = THREE.SRGBColorSpace;
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tagTex, depthTest: false, transparent: true, sizeAttenuation: false }));
      this.tag.scale.set(0.21, 0.046, 1);
      this.tag.renderOrder = 999;
      this.scene.add(this.tag);
      this.tagCanvas = c;
    }
    this.tag.visible = false;
  }
  _label(text) {
    if (this._text === text) return;
    this._text = text;
    const c = this.tagCanvas, g = c.getContext('2d');
    g.clearRect(0, 0, c.width, c.height);
    g.font = '800 50px "Helvetica Neue", Arial, sans-serif';
    const w = Math.min(c.width - 8, g.measureText(text).width + 50), x0 = (c.width - w) / 2;
    g.fillStyle = 'rgba(10,14,18,0.7)'; g.beginPath(); g.roundRect(x0, 14, w, 80, 40); g.fill();
    g.lineWidth = 5; g.strokeStyle = GHOST_COLOR; g.stroke();
    g.fillStyle = GHOST_COLOR; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, c.width / 2, 56, w - 30);
    this.tagTex.needsUpdate = true;
  }
  // the saved run at drive time t (between the two samples around it)
  _at(t) {
    const P = this.play, d = P.d;
    let lo = 0, hi = P.n - 1;
    if (t <= d[0]) hi = 0;
    else if (t >= d[hi * F]) lo = hi;
    else {
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (d[mid * F] <= t) lo = mid; else hi = mid; }
    }
    const a = lo * F, b = hi * F, span = d[b] - d[a], f = span > 0 ? THREE.MathUtils.clamp((t - d[a]) / span, 0, 1) : 0;
    const L = (k) => d[a + k] + (d[b + k] - d[a + k]) * f;
    const dy = Math.atan2(Math.sin(d[b + 4] - d[a + 4]), Math.cos(d[b + 4] - d[a + 4]));
    return { x: L(1), y: L(2), z: L(3), ry: d[a + 4] + dy * f, rx: L(5), rz: L(6), st: L(7), v: L(8), s: L(9) };
  }
  update(t, camera, me) {
    const P = this.play, m = this.model;
    if (!P || !m) return;
    const end = P.d[(P.n - 1) * F];
    // (a few seconds parked at the finish, then gone)
    if (t > end + 5) { m.root.visible = false; this.tag.visible = false; this.cur = null; return; }
    const s = this._at(t);
    this.cur = s;
    m.root.position.set(s.x, s.y, s.z);
    m.root.rotation.set(s.rx, s.ry, s.rz, 'YXZ');
    for (const w of m.wheels?.front || []) w.rotation.y = s.st;
    const dist = camera ? camera.position.distanceTo(m.root.position) : 0;
    m.root.visible = dist < 2500;
    this._label(`👻 Your best ${fmtRace(P.time)}`);
    const sp = m.spec || {};
    // (right on top of your own bus, at the start: no tag over your roof)
    const near = me ? Math.hypot(me.x - s.x, me.z - s.z) < 9 : false;
    this.tag.visible = dist < 1500 && dist > 6 && !near;
    this.tag.position.set(s.x + Math.sin(s.ry) * (sp.center || 0), s.y + (sp.H || 3.4) + 1.3, s.z + Math.cos(s.ry) * (sp.center || 0));
  }
  // seconds you are behind the ghost (negative: ahead), or null where it can't be told
  gap(t, s) {
    const P = this.play;
    if (!P || P.rerouted || s < 60) return null;
    const { smax, d, n } = P;
    if (s > smax[n - 1]) return null;
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (smax[mid] < s) lo = mid; else hi = mid; }
    const a = lo, b = hi, span = smax[b] - smax[a];
    const tg = span > 0 ? d[a * F] + (d[b * F] - d[a * F]) * THREE.MathUtils.clamp((s - smax[a]) / span, 0, 1) : d[b * F];
    return t - tg;
  }
  // for the minimap and the big map
  friends() {
    const s = this.cur;
    return s && this.model?.root.visible ? [{ id: 'ghost', x: s.x, z: s.z, yaw: s.ry, name: '👻 Best', color: GHOST_COLOR }] : [];
  }
}
