import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { truckBodyTexture, rng, makeCanvas, canvasTexture, BN_FONT } from './textures.js';

const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0e161c, roughness: 0.05, metalness: 0.3, clearcoat: 1 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.8 });
const tireMat = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.95 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0xaaaaaa, roughness: 0.3, metalness: 0.8 });
const woodMat = new THREE.MeshStandardMaterial({ color: 0x6d4c2f, roughness: 0.9 });

const paintCache = new Map();
function paint(hex) {
  if (!paintCache.has(hex)) paintCache.set(hex, new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.42, metalness: 0.15, clearcoat: 0.4, clearcoatRoughness: 0.2, envMapIntensity: 0.5 }));
  return paintCache.get(hex);
}
const truckTex = [];
function truckSideMat(i) {
  if (!truckTex[i]) truckTex[i] = new THREE.MeshStandardMaterial({ map: truckBodyTexture(i), roughness: 0.75 });
  return truckTex[i];
}

const geoCache = new Map();
function rbox(w, h, d, rad = 0.08) {
  const k = `${w}|${h}|${d}|${rad}`;
  if (!geoCache.has(k)) geoCache.set(k, new RoundedBoxGeometry(w, h, d, 2, rad));
  return geoCache.get(k);
}
function wheelGeo(R, w) {
  const k = `wheel${R}|${w}`;
  if (!geoCache.has(k)) {
    const t = new THREE.CylinderGeometry(R, R, w, 16);
    t.rotateZ(Math.PI / 2);
    const r = new THREE.CylinderGeometry(R * 0.55, R * 0.55, w + 0.02, 10);
    r.rotateZ(Math.PI / 2);
    geoCache.set(k, [t, r]);
  }
  return geoCache.get(k);
}

function lights() {
  return {
    head: new THREE.MeshStandardMaterial({ color: 0xeeeeee, emissive: 0xfff2d0, emissiveIntensity: 0 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x700000, emissive: 0xff1a0a, emissiveIntensity: 0 }),
    indL: new THREE.MeshStandardMaterial({ color: 0x8a5200, emissive: 0xffa000, emissiveIntensity: 0 }),
    indR: new THREE.MeshStandardMaterial({ color: 0x8a5200, emissive: 0xffa000, emissiveIntensity: 0 }),
  };
}

function add(root, geo, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (shadow) m.castShadow = true;
  root.add(m);
  return m;
}

function addWheels(root, R, w, xs, zs) {
  const [tg, rg] = wheelGeo(R, w);
  const list = [];
  for (const z of zs) for (const x of xs) {
    const g = new THREE.Group();
    g.position.set(x, R, z);
    g.add(new THREE.Mesh(tg, tireMat), new THREE.Mesh(rg, rimMat));
    root.add(g);
    list.push(g);
  }
  return list;
}

function addLamps(root, L, W, y, mats, headW = 0.22) {
  for (const sx of [-1, 1]) {
    add(root, rbox(headW, 0.12, 0.05, 0.03), mats.head, sx * (W / 2 - 0.25), y, L / 2 + 0.01, false);
    add(root, rbox(0.18, 0.14, 0.05, 0.03), mats.tail, sx * (W / 2 - 0.2), y + 0.05, -L / 2 - 0.01, false);
    // amber indicators at each corner (+x is the vehicle's left when it faces +z)
    const ind = sx > 0 ? mats.indL : mats.indR;
    add(root, rbox(0.1, 0.08, 0.05, 0.02), ind, sx * (W / 2 - 0.07), y, L / 2 + 0.01, false);
    add(root, rbox(0.12, 0.08, 0.05, 0.02), ind, sx * (W / 2 - 0.2), y - 0.08, -L / 2 - 0.01, false);
  }
}

const TRUCK_CABS = [0xf9a825, 0xe53935, 0xfb8c00, 0x1e88e5, 0x43a047, 0xfdd835];
export function buildTruck(seed) {
  const r = rng(seed);
  const root = new THREE.Group();
  const L = 8.6, W = 2.4;
  const mats = lights();
  const cab = paint(TRUCK_CABS[(r() * TRUCK_CABS.length) | 0]);
  // chassis
  add(root, rbox(W - 0.6, 0.3, L - 0.6, 0.04), darkMat, 0, 0.75, 0);
  // cab (short nose)
  add(root, rbox(W, 1.55, 1.9, 0.12), cab, 0, 1.75, L / 2 - 1.05);
  add(root, rbox(W - 0.1, 0.7, 0.6, 0.12), cab, 0, 1.05, L / 2 - 0.25);
  add(root, rbox(W - 0.25, 0.75, 0.05, 0.04), glassMat, 0, 2.05, L / 2 - 0.08, false);
  for (const sx of [-1, 1]) add(root, rbox(0.04, 0.6, 0.9, 0.02), glassMat, sx * (W / 2 + 0.005), 2.05, L / 2 - 0.85, false);
  add(root, rbox(W + 0.05, 0.25, 0.15, 0.04), darkMat, 0, 0.75, L / 2 + 0.02);
  // cargo body
  const bodyL = L - 2.3, bz = -L / 2 + bodyL / 2 + 0.05;
  const kind = r();
  const side = truckSideMat(seed % 7);
  add(root, rbox(W, 0.12, bodyL, 0.02), woodMat, 0, 1.0, bz);
  const sideGeo = new THREE.BoxGeometry(0.08, 1.35, bodyL);
  for (const sx of [-1, 1]) {
    const m = add(root, sideGeo, side, sx * (W / 2 - 0.04), 1.75, bz);
    m.rotation.y = 0;
  }
  add(root, new THREE.BoxGeometry(W, 1.35, 0.08), side, 0, 1.75, -L / 2 + 0.09);
  add(root, new THREE.BoxGeometry(W, 1.6, 0.08), side, 0, 1.85, bz + bodyL / 2 - 0.04);
  if (kind < 0.45) {
    // tarpaulin hump
    const tg = new THREE.CylinderGeometry(W / 2, W / 2, bodyL - 0.1, 14, 1, false, 0, Math.PI);
    tg.rotateX(Math.PI / 2);
    tg.rotateZ(Math.PI / 2);
    const tarp = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ color: r() < 0.5 ? 0x1565c0 : 0xf9a825, roughness: 0.85, side: THREE.DoubleSide }));
    tarp.position.set(0, 2.42, bz);
    tarp.scale.set(1, 0.55, 1);
    tarp.castShadow = true;
    root.add(tarp);
  } else if (kind < 0.8) {
    // load of sacks
    const sack = new THREE.MeshStandardMaterial({ color: r() < 0.5 ? 0xd7ccc8 : 0x8d6e63, roughness: 1 });
    add(root, rbox(W - 0.2, 0.9, bodyL - 0.3, 0.35), sack, 0, 2.55, bz);
  }
  addLamps(root, L, W, 0.95, mats, 0.25);
  const wheels = addWheels(root, 0.5, 0.32, [-(W / 2 - 0.2), W / 2 - 0.2], [L / 2 - 1.5, -L / 2 + 1.9, -L / 2 + 2.95]);
  return { root, mats, len: L, wid: W, wheels, wheelR: 0.5, kind: 'truck', lampY: 0.95 };
}

// ------------------------------------------------------------------ shaped light vehicles
// Cars, microbuses and CNGs are built from side profiles (a body outline in the z–y plane extruded across the
// width, with rounded edges), so they read as real shapes: bonnet, windscreen, roof, boot, wheel arches.
// Each model's parts are merged into one geometry per material and cached, so a vehicle is ~12 meshes.

// a side profile -> extruded body. draw(shape) traces the outline in (z, y); the result spans x in ±width/2 and
// stays inside the outline (the rounded edges are cut into it, not added outside).
function sideBody(draw, width, bevel = 0.05) {
  const sh = new THREE.Shape();
  draw(sh);
  const depth = Math.max(0.01, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(sh, {
    depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * 0.7, bevelOffset: -bevel * 0.7, bevelSegments: 3, curveSegments: 10,
  });
  g.rotateY(-Math.PI / 2);          // shape x -> world z, extrusion -> world -x
  g.translate(depth / 2, 0, 0);
  return g;
}
const poly = (pts) => (sh) => { sh.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) sh.lineTo(pts[i][0], pts[i][1]); };
// narrow a body towards the front (top view): x *= 1 - k·t, t = 0 at z0 … 1 at z1
function taperX(g, z0, z1, k) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, (p.getZ(i) - z0) / (z1 - z0)));
    p.setX(i, p.getX(i) * (1 - k * t * t));
  }
  p.needsUpdate = true;
  return g;
}
// a pane of glass laid along the segment A -> B of a profile (z, y), standing slightly proud of the body
function paneAlong(A, B, width, inset = 0.05, proud = 0.012) {
  const dz = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dz, dy);
  const tz = dz / L, ty = dy / L;
  let nz = ty, ny = -tz;                       // the normal pointing out of the body (up / outwards)
  if (ny < 0) { nz = -nz; ny = -ny; }
  const a = [A[0] + tz * inset, A[1] + ty * inset], b = [B[0] - tz * inset, B[1] - ty * inset];
  return sideBody(poly([
    [a[0] + nz * proud, a[1] + ny * proud], [b[0] + nz * proud, b[1] + ny * proud],
    [b[0] - nz * 0.02, b[1] - ny * 0.02], [a[0] - nz * 0.02, a[1] - ny * 0.02],
  ]), width, 0);
}

class Kit {
  constructor() { this.parts = {}; this._m = new THREE.Matrix4(); this._e = new THREE.Euler(); }
  put(key, geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(n)) g.deleteAttribute(n);
    g.clearGroups();
    if (rx || ry || rz) g.applyMatrix4(this._m.makeRotationFromEuler(this._e.set(rx, ry, rz)));
    g.translate(x, y, z);
    (this.parts[key] ||= []).push(g);
    return this;
  }
  box(key, w, h, d, x, y, z, rad = 0.03, rx = 0, ry = 0, rz = 0) { return this.put(key, rbox(w, h, d, Math.min(rad, w / 2.01, h / 2.01, d / 2.01)), x, y, z, rx, ry, rz); }
  done() {
    const out = {};
    for (const [k, list] of Object.entries(this.parts)) { out[k] = mergeGeometries(list); out[k].computeBoundingSphere(); }
    return out;
  }
}

// a Bangladeshi number plate (white, black Bangla text), shared by every car
let plateMat_ = null;
function plateMat() {
  if (plateMat_) return plateMat_;
  const [c, ctx] = makeCanvas(256, 64);
  ctx.fillStyle = '#f4f4ef'; ctx.fillRect(0, 0, 256, 64);
  ctx.strokeStyle = '#222'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 252, 60);
  ctx.fillStyle = '#111'; ctx.textAlign = 'center';
  ctx.font = `bold 22px ${BN_FONT}`; ctx.fillText('ঢাকা মেট্রো-গ', 128, 26);
  ctx.font = `bold 26px ${BN_FONT}`; ctx.fillText('১১-২৩৪৫', 128, 56);
  plateMat_ = new THREE.MeshStandardMaterial({ map: canvasTexture(c, { repeat: false }), roughness: 0.5 });
  return plateMat_;
}
const plateGeo = new THREE.PlaneGeometry(0.52, 0.13);
const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, roughness: 0.2, metalness: 0.9 });
const trimMat = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.55 });
const seatMat = new THREE.MeshStandardMaterial({ color: 0x2a2320, roughness: 0.9 });

// wheels: tyre with a rounded shoulder, alloy rim with spokes, dark hub
const wheelKits = new Map();
function wheelKit(R, w, style = 'alloy') {
  const k = `${R}|${w}|${style}`;
  if (wheelKits.has(k)) return wheelKits.get(k);
  const kit = new Kit();
  const tyre = new THREE.CylinderGeometry(R, R, w * 0.86, 22, 1);
  kit.put('tire', tyre, 0, 0, 0, 0, 0, Math.PI / 2);
  for (const sx of [-1, 1]) kit.put('tire', new THREE.TorusGeometry(R - w * 0.12, w * 0.12, 6, 22), sx * w * 0.42, 0, 0, 0, Math.PI / 2, 0);
  const rimR = R * (style === 'steel' ? 0.55 : 0.66);
  for (const sx of [-1, 1]) {
    kit.put('rim', new THREE.CylinderGeometry(rimR, rimR, 0.02, 18), sx * (w / 2 - 0.005), 0, 0, 0, 0, Math.PI / 2);
    kit.put('hub', new THREE.CylinderGeometry(rimR * 0.28, rimR * 0.28, 0.03, 10), sx * (w / 2 + 0.005), 0, 0, 0, 0, Math.PI / 2);
    if (style === 'alloy') for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      kit.box('hub', 0.012, rimR * 0.8, rimR * 0.16, sx * (w / 2 + 0.006), Math.cos(a) * rimR * 0.48, Math.sin(a) * rimR * 0.48, 0.004, a, 0, 0);
    }
  }
  const geos = kit.done();
  wheelKits.set(k, geos);
  return geos;
}
const hubMat = new THREE.MeshStandardMaterial({ color: 0x3a3c40, roughness: 0.5, metalness: 0.6 });
function shapedWheels(root, R, w, spots, style) {
  const g = wheelKit(R, w, style), list = [];
  for (const [x, z] of spots) {
    const grp = new THREE.Group();
    grp.position.set(x, R, z);
    const t = new THREE.Mesh(g.tire, tireMat); t.castShadow = true;
    grp.add(t, new THREE.Mesh(g.rim, rimMat), new THREE.Mesh(g.hub, hubMat));
    root.add(grp);
    list.push(grp);
  }
  return list;
}

const modelCache = new Map();
function assemble(name, make, mats) {
  if (!modelCache.has(name)) modelCache.set(name, make());
  const geos = modelCache.get(name);
  const root = new THREE.Group();
  for (const [k, g] of Object.entries(geos)) {
    if (!g?.isBufferGeometry) continue;            // (_L, _W, … : the model's measurements)
    const m = new THREE.Mesh(g, mats[k] || darkMat);
    m.castShadow = !['glass', 'plate', 'head', 'tail', 'indL', 'indR', 'grill'].includes(k);
    m.receiveShadow = k === 'paint' || k === 'canopy';
    root.add(m);
  }
  return root;
}
const partMats = (paintMat, lm) => ({
  paint: paintMat, glass: glassMat, dark: darkMat, trim: trimMat, chrome: chromeMat, plate: plateMat(),
  head: lm.head, tail: lm.tail, indL: lm.indL, indR: lm.indR, seat: seatMat, tire: tireMat, rim: rimMat,
});

// lamps shared by the shaped models: headlamps (+ chrome bezel), tail lamps, four indicators
function lampSet(kit, { hx, hy, hz, hw = 0.4, hh = 0.13, tx, ty, tz, tw = 0.42, th = 0.15, ix, iy, rix, riy, slope = 0 }) {
  for (const sx of [-1, 1]) {
    kit.box('head', hw, hh, 0.08, sx * hx, hy, hz, 0.04, slope, sx * -0.08, 0);
    kit.box('tail', tw, th, 0.06, sx * tx, ty, tz, 0.03);
    kit.box(sx > 0 ? 'indL' : 'indR', 0.14, 0.06, 0.06, sx * ix, iy, hz - 0.01, 0.02);
    kit.box(sx > 0 ? 'indL' : 'indR', 0.12, 0.07, 0.05, sx * rix, riy, tz, 0.02);
  }
}

// --- sedan (Toyota Premio/Allion/Axio, the everyday car on Bangladeshi highways)
function makeSedan() {
  const kit = new Kit();
  const L = 4.5, W = 1.76, R = 0.31, fA = 1.33, rA = -1.37, arch = 0.38, sill = 0.3;
  kit.put('paint', sideBody((sh) => {
    sh.moveTo(-2.18, sill + 0.02);
    sh.lineTo(rA - arch, sill); sh.absarc(rA, sill, arch, Math.PI, 0, true);
    sh.lineTo(fA - arch, sill); sh.absarc(fA, sill, arch, Math.PI, 0, true);
    sh.lineTo(2.14, sill + 0.02);
    sh.quadraticCurveTo(2.27, 0.36, 2.27, 0.52);
    sh.quadraticCurveTo(2.27, 0.7, 2.16, 0.77);
    sh.quadraticCurveTo(1.6, 0.86, 0.92, 0.9);     // bonnet
    sh.lineTo(-1.58, 0.96);                         // belt line under the glass
    sh.quadraticCurveTo(-2.0, 0.98, -2.2, 0.94);    // boot lid
    sh.quadraticCurveTo(-2.28, 0.86, -2.28, 0.6);
    sh.quadraticCurveTo(-2.28, 0.36, -2.18, sill + 0.02);
  }, W, 0.08));
  // the cabin (greenhouse), narrower than the body
  const Wc = W - 0.2;
  kit.put('paint', sideBody((sh) => {
    sh.moveTo(0.98, 0.86); sh.lineTo(0.3, 1.38); sh.quadraticCurveTo(0.2, 1.44, 0.05, 1.45);
    sh.lineTo(-0.75, 1.46); sh.quadraticCurveTo(-0.92, 1.45, -1.0, 1.38); sh.lineTo(-1.64, 0.93); sh.lineTo(-1.5, 0.86);
  }, Wc, 0.07));
  kit.put('glass', paneAlong([0.98, 0.86], [0.3, 1.38], Wc - 0.12, 0.06));       // windscreen
  kit.put('glass', paneAlong([-1.0, 1.38], [-1.64, 0.93], Wc - 0.14, 0.06));     // rear screen
  // side windows (front + rear, split by the B pillar), proud of the cabin sides
  kit.put('glass', sideBody(poly([[0.8, 0.97], [0.22, 1.36], [-0.3, 1.37], [-0.3, 0.97]]), Wc + 0.03, 0));
  kit.put('glass', sideBody(poly([[-0.4, 0.97], [-0.4, 1.37], [-0.8, 1.37], [-1.38, 0.98]]), Wc + 0.03, 0));
  // black window trim along the belt
  for (const sx of [-1, 1]) kit.box('trim', 0.02, 0.035, 2.25, sx * (Wc / 2 + 0.02), 0.955, -0.29, 0.01);
  // front: grille, lower intake, bumper lip, plate
  kit.box('trim', 0.86, 0.15, 0.06, 0, 0.64, 2.25, 0.04);
  kit.box('chrome', 0.86, 0.025, 0.07, 0, 0.71, 2.25, 0.01);
  kit.box('trim', 1.2, 0.11, 0.06, 0, 0.42, 2.26, 0.04);
  kit.put('plate', plateGeo, 0, 0.52, 2.3);
  kit.put('plate', plateGeo, 0, 0.66, -2.3, 0, Math.PI, 0);
  kit.box('trim', 1.5, 0.12, 0.05, 0, 0.42, -2.27, 0.04);
  lampSet(kit, { hx: 0.6, hy: 0.71, hz: 2.2, hw: 0.42, hh: 0.12, tx: 0.6, ty: 0.86, tz: -2.26, tw: 0.46, th: 0.14, ix: 0.8, iy: 0.62, rix: 0.4, riy: 0.86 });
  // mirrors, door handles, door gaps
  for (const sx of [-1, 1]) {
    kit.box('paint', 0.16, 0.11, 0.2, sx * (W / 2 + 0.05), 1.0, 0.72, 0.04);
    kit.box('trim', 0.12, 0.03, 0.05, sx * (W / 2 - 0.04), 1.0, 0.8, 0.01);
    for (const z of [0.15, -0.95]) kit.box('chrome', 0.02, 0.03, 0.14, sx * (W / 2 + 0.005), 0.86, z, 0.01);
    for (const z of [0.9, -0.33, -1.48]) kit.box('trim', 0.01, 0.5, 0.012, sx * (W / 2 + 0.003), 0.62, z, 0.004);
    kit.box('trim', 0.02, 0.07, 2.5, sx * (W / 2 - 0.01), 0.36, -0.02, 0.02);     // sill
  }
  // wheel wells: dark inside the arches
  for (const z of [fA, rA]) kit.box('dark', W - 0.4, 0.5, 0.8, 0, 0.45, z, 0.05);
  const g = kit.done();
  Object.assign(g, { _L: L, _W: W, _R: R, _wheels: [[-(W / 2 - 0.17), fA], [W / 2 - 0.17, fA], [-(W / 2 - 0.17), rA], [W / 2 - 0.17, rA]], _lampY: 0.71 });
  return g;
}

// --- SUV (Toyota Prado / Land Cruiser: tall, boxy, spare wheel on the tailgate)
function makeSUV() {
  const kit = new Kit();
  const L = 4.8, W = 1.88, R = 0.38, fA = 1.45, rA = -1.35, arch = 0.46, sill = 0.42;
  kit.put('paint', sideBody((sh) => {
    sh.moveTo(-2.3, sill + 0.04);
    sh.lineTo(rA - arch, sill); sh.absarc(rA, sill, arch, Math.PI, 0, true);
    sh.lineTo(fA - arch, sill); sh.absarc(fA, sill, arch, Math.PI, 0, true);
    sh.lineTo(2.3, sill + 0.04);
    sh.quadraticCurveTo(2.42, 0.5, 2.42, 0.75);
    sh.quadraticCurveTo(2.42, 0.98, 2.3, 1.04);
    sh.quadraticCurveTo(1.8, 1.1, 1.2, 1.14);
    sh.lineTo(-2.3, 1.16);
    sh.quadraticCurveTo(-2.42, 1.12, -2.42, 0.9);
    sh.quadraticCurveTo(-2.42, 0.5, -2.3, sill + 0.04);
  }, W, 0.09));
  const Wc = W - 0.16;
  kit.put('paint', sideBody((sh) => {
    sh.moveTo(1.26, 1.1); sh.lineTo(0.62, 1.78); sh.quadraticCurveTo(0.55, 1.84, 0.4, 1.85);
    sh.lineTo(-2.12, 1.86); sh.quadraticCurveTo(-2.32, 1.84, -2.35, 1.7); sh.lineTo(-2.38, 1.12); sh.lineTo(-2.2, 1.08);
  }, Wc, 0.07));
  kit.put('glass', paneAlong([1.26, 1.1], [0.62, 1.78], Wc - 0.12, 0.06));
  kit.put('glass', sideBody(poly([[-2.35, 1.25], [-2.35, 1.66], [-2.41, 1.66], [-2.41, 1.25]]), Wc - 0.2, 0));
  kit.put('glass', sideBody(poly([[1.08, 1.2], [0.58, 1.74], [-0.2, 1.75], [-0.2, 1.2]]), Wc + 0.03, 0));
  kit.put('glass', sideBody(poly([[-0.3, 1.2], [-0.3, 1.75], [-1.2, 1.76], [-1.2, 1.2]]), Wc + 0.03, 0));
  kit.put('glass', sideBody(poly([[-1.3, 1.2], [-1.3, 1.76], [-2.05, 1.76], [-2.2, 1.6], [-2.2, 1.2]]), Wc + 0.03, 0));
  for (const sx of [-1, 1]) {
    kit.box('trim', 0.02, 0.04, 3.4, sx * (Wc / 2 + 0.02), 1.17, -0.55, 0.01);
    kit.box('chrome', 0.04, 0.04, 2.6, sx * (Wc / 2 - 0.1), 1.9, -0.9, 0.02);          // roof rails
    kit.box('paint', 0.18, 0.13, 0.22, sx * (W / 2 + 0.06), 1.28, 1.0, 0.04);
    for (const z of [1.0, -0.25, -1.27]) kit.box('trim', 0.01, 0.6, 0.012, sx * (W / 2 + 0.003), 0.82, z, 0.004);
    for (const z of [0.5, -0.75]) kit.box('chrome', 0.02, 0.035, 0.15, sx * (W / 2 + 0.005), 1.04, z, 0.01);
    kit.box('trim', 0.12, 0.09, 1.4, sx * (W / 2 - 0.02), 0.44, 0.05, 0.03);            // side step
    for (const z of [fA, rA]) kit.put('trim', new THREE.TorusGeometry(arch + 0.02, 0.05, 4, 16, Math.PI), sx * (W / 2 - 0.02), sill, z, 0, Math.PI / 2, 0);
  }
  kit.box('chrome', 1.1, 0.3, 0.06, 0, 0.88, 2.4, 0.05);              // grille
  for (let i = 0; i < 4; i++) kit.box('trim', 1.0, 0.03, 0.07, 0, 0.78 + i * 0.065, 2.41, 0.01);
  kit.box('trim', 1.7, 0.16, 0.08, 0, 0.5, 2.4, 0.05);
  kit.box('trim', 1.7, 0.16, 0.08, 0, 0.5, -2.4, 0.05);
  kit.put('plate', plateGeo, 0, 0.52, 2.45);
  kit.put('plate', plateGeo, 0, 0.72, -2.44, 0, Math.PI, 0);
  // spare wheel on the tailgate, in a cover
  kit.put('trim', new THREE.CylinderGeometry(0.36, 0.36, 0.24, 20), 0, 0.98, -2.56, Math.PI / 2, 0, 0);
  kit.put('paint', new THREE.CylinderGeometry(0.3, 0.3, 0.02, 20), 0, 0.98, -2.69, Math.PI / 2, 0, 0);
  lampSet(kit, { hx: 0.68, hy: 0.9, hz: 2.36, hw: 0.38, hh: 0.18, tx: 0.82, ty: 1.3, tz: -2.38, tw: 0.16, th: 0.36, ix: 0.86, iy: 0.62, rix: 0.82, riy: 1.05 });
  for (const z of [fA, rA]) kit.box('dark', W - 0.42, 0.6, 0.95, 0, 0.6, z, 0.05);
  const g = kit.done();
  Object.assign(g, { _L: L + 0.15, _W: W, _R: R, _wheels: [[-(W / 2 - 0.19), fA], [W / 2 - 0.19, fA], [-(W / 2 - 0.19), rA], [W / 2 - 0.19, rA]], _lampY: 0.9 });
  return g;
}

const CAR_COLS = [0xf2f2f2, 0xf4f2ec, 0xe8e8e8, 0xb9bec4, 0x9aa0a6, 0x202224, 0x8a1c1c, 0x2f4f7f, 0xd9d9d9, 0x5b4636];
export function buildCar(seed) {
  const r = rng(seed);
  const suv = r() < 0.28;
  const mats = lights();
  const p = paint(CAR_COLS[(r() * CAR_COLS.length) | 0]);
  const name = suv ? 'suv' : 'sedan';
  const root = assemble(name, suv ? makeSUV : makeSedan, partMats(p, mats));
  const g = modelCache.get(name);
  const wheels = shapedWheels(root, g._R, suv ? 0.27 : 0.21, g._wheels, 'alloy');
  return { root, mats, len: g._L, wid: g._W, wheels, wheelR: g._R, kind: 'car', lampY: g._lampY };
}

// the player's own car (src/personal.js): the same shaped sedan / SUV in a chosen colour, with its own lamps
// (its glass is see-through: you look out of it from the driver's seat, and others see the driver)
const clearGlass = new THREE.MeshPhysicalMaterial({ color: 0x8fa4b0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false, clearcoat: 1 });
export function buildCarModel(model, hex, own = false) {
  const mats = lights();
  const name = model === 'suv' ? 'suv' : 'sedan';
  const paintMat = own ? paint(hex).clone() : paint(hex);     // (your own: its own paint, the cabin is cut out of it)
  const root = assemble(name, name === 'suv' ? makeSUV : makeSedan, { ...partMats(paintMat, mats), glass: clearGlass });
  const g = modelCache.get(name);
  const wheels = shapedWheels(root, g._R, name === 'suv' ? 0.27 : 0.21, g._wheels, 'alloy');
  return { root, mats, g, wheels, paintMat };
}

// --- microbus (Toyota Hiace / Noah: the white "micro" of every Bangladeshi highway)
function makeMicro() {
  const kit = new Kit();
  const L = 4.7, W = 1.72, R = 0.32, fA = 1.45, rA = -1.25, arch = 0.39, sill = 0.32;
  kit.put('paint', sideBody((sh) => {
    sh.moveTo(-2.25, sill + 0.03);
    sh.lineTo(rA - arch, sill); sh.absarc(rA, sill, arch, Math.PI, 0, true);
    sh.lineTo(fA - arch, sill); sh.absarc(fA, sill, arch, Math.PI, 0, true);
    sh.lineTo(2.25, sill + 0.03);
    sh.quadraticCurveTo(2.36, 0.4, 2.36, 0.62);
    sh.quadraticCurveTo(2.36, 0.88, 2.22, 0.98);       // short nose
    sh.lineTo(1.85, 1.06);
    sh.lineTo(1.2, 1.84);                               // raked windscreen
    sh.quadraticCurveTo(1.05, 1.95, 0.8, 1.96);
    sh.lineTo(-2.1, 1.97);
    sh.quadraticCurveTo(-2.33, 1.95, -2.35, 1.75);
    sh.lineTo(-2.36, 0.62);
    sh.quadraticCurveTo(-2.36, 0.4, -2.25, sill + 0.03);
  }, W, 0.1));
  kit.put('glass', paneAlong([1.85, 1.06], [1.2, 1.84], W - 0.22, 0.05, 0.014));
  // one band of side glass, cut into windows by the pillars over it
  kit.put('glass', sideBody(poly([[1.62, 1.18], [1.18, 1.78], [-2.12, 1.8], [-2.12, 1.18]]), W + 0.025, 0));
  for (const z of [1.15, 0.2, -0.8, -1.55]) for (const sx of [-1, 1]) kit.box('paint', 0.03, 0.64, 0.1, sx * (W / 2 + 0.006), 1.48, z, 0.01);
  for (const sx of [-1, 1]) {
    kit.box('trim', 0.02, 0.04, 3.9, sx * (W / 2 + 0.012), 1.16, -0.25, 0.01);
    kit.box('trim', 0.01, 0.66, 0.012, sx * (W / 2 + 0.004), 0.72, 0.95, 0.004);
    kit.box('trim', 0.015, 0.02, 1.0, sx * (W / 2 + 0.006), 1.0, -0.4, 0.005);        // sliding-door rail
    kit.box('trim', 0.01, 0.75, 0.012, sx * (W / 2 + 0.004), 0.78, 0.05, 0.004);
    kit.box('paint', 0.16, 0.12, 0.2, sx * (W / 2 + 0.06), 1.2, 1.7, 0.04);
    kit.box('trim', 0.02, 0.08, 3.2, sx * (W / 2 - 0.005), 0.42, 0.1, 0.02);
  }
  kit.put('glass', sideBody(poly([[-2.33, 1.2], [-2.33, 1.74], [-2.39, 1.74], [-2.39, 1.2]]), W - 0.3, 0));   // back window
  kit.box('trim', 0.7, 0.12, 0.05, 0, 0.72, 2.33, 0.04);
  kit.box('chrome', 0.7, 0.025, 0.06, 0, 0.8, 2.33, 0.01);
  kit.box('trim', 1.55, 0.13, 0.07, 0, 0.42, 2.34, 0.05);
  kit.box('trim', 1.55, 0.13, 0.07, 0, 0.42, -2.34, 0.05);
  kit.put('plate', plateGeo, 0, 0.55, 2.385);
  kit.put('plate', plateGeo, 0, 0.62, -2.385, 0, Math.PI, 0);
  lampSet(kit, { hx: 0.6, hy: 0.84, hz: 2.27, hw: 0.36, hh: 0.14, tx: 0.78, ty: 0.95, tz: -2.36, tw: 0.15, th: 0.42, ix: 0.8, iy: 0.66, rix: 0.78, riy: 0.68 });
  for (const z of [fA, rA]) kit.box('dark', W - 0.4, 0.55, 0.82, 0, 0.48, z, 0.05);
  const g = kit.done();
  Object.assign(g, { _L: L, _W: W, _R: R, _wheels: [[-(W / 2 - 0.17), fA], [W / 2 - 0.17, fA], [-(W / 2 - 0.17), rA], [W / 2 - 0.17, rA]], _lampY: 0.84 });
  return g;
}
export function buildMicrobus(seed) {
  const r = rng(seed);
  const mats = lights();
  const p = paint(r() < 0.75 ? 0xf4f4f4 : r() < 0.5 ? 0xb0b6bb : 0x23303c);
  const root = assemble('micro', makeMicro, partMats(p, mats));
  const g = modelCache.get('micro');
  const wheels = shapedWheels(root, g._R, 0.21, g._wheels, 'steel');
  return { root, mats, len: g._L, wid: g._W, wheels, wheelR: g._R, kind: 'micro', lampY: g._lampY };
}

// --- CNG auto-rickshaw (green, three wheels, a dark canopy, iron-mesh doors on both sides)
let grillMat_ = null;
function grillMat() {
  if (grillMat_) return grillMat_;
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  ctx.strokeStyle = '#1f6b34'; ctx.lineWidth = 3;
  // diamond mesh
  for (let i = -S; i < 2 * S; i += 16) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + S, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(i, S); ctx.lineTo(i + S, 0); ctx.stroke();
  }
  const t = canvasTexture(c);
  t.repeat.set(5, 5);
  grillMat_ = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4 });
  return grillMat_;
}
const cngCanopy = new THREE.MeshStandardMaterial({ color: 0x1d3322, roughness: 0.85 });
const cngFrame = new THREE.MeshStandardMaterial({ color: 0x17602c, roughness: 0.5, metalness: 0.5 });
function makeCNG() {
  const kit = new Kit();
  const L = 2.66, W = 1.3, R = 0.2, fZ = 1.0, rZ = -0.78, track = 0.55;
  // lower tub: side panels rising towards the back, arches over the rear wheels, narrowing at the front
  const tub = sideBody((sh) => {
    sh.moveTo(-1.24, 0.3);
    sh.lineTo(rZ - 0.26, 0.3); sh.absarc(rZ, 0.3, 0.26, Math.PI, 0, true);
    sh.lineTo(0.62, 0.3);
    sh.quadraticCurveTo(0.8, 0.32, 0.82, 0.5);
    sh.lineTo(0.8, 0.66);
    sh.quadraticCurveTo(0.4, 0.66, 0.15, 0.7);
    sh.lineTo(-0.55, 0.84);
    sh.lineTo(-1.12, 0.9);
    sh.quadraticCurveTo(-1.32, 0.9, -1.33, 0.7);
    sh.quadraticCurveTo(-1.33, 0.36, -1.24, 0.3);
  }, W, 0.06);
  kit.put('paint', taperX(tub, 0.55, 0.85, 0.2));
  // the nose over the front wheel: mudguard, headlamp housing, front panel up to the windscreen
  kit.put('paint', sideBody((sh) => {
    sh.moveTo(0.7, 0.32);
    sh.lineTo(0.76, 0.32); sh.absarc(fZ, 0.3, 0.24, Math.PI, 0, true);
    sh.lineTo(1.28, 0.33);
    sh.quadraticCurveTo(1.36, 0.42, 1.34, 0.6);
    sh.quadraticCurveTo(1.3, 0.86, 1.12, 0.98);
    sh.lineTo(0.86, 1.04);
    sh.lineTo(0.76, 1.0);
  }, 0.66, 0.08));
  // dashboard panel across the cabin front, under the windscreen
  kit.put('paint', sideBody(poly([[0.72, 0.62], [0.86, 0.62], [0.86, 1.06], [0.74, 1.06]]), 1.06, 0.04));
  // canopy: one bent sheet, roof and back
  const outer = [[0.86, 1.66], [0.8, 1.76], [0.55, 1.81], [-0.72, 1.81], [-1.04, 1.74], [-1.24, 1.52], [-1.33, 1.18], [-1.34, 0.86]];
  const inner = [[-1.29, 0.86], [-1.28, 1.17], [-1.2, 1.49], [-1.02, 1.69], [-0.72, 1.76], [0.55, 1.76], [0.76, 1.72], [0.8, 1.64]];
  kit.put('canopy', sideBody(poly([...outer, ...inner]), W + 0.03, 0.025));
  // canopy side quarters behind the doors (thin side panels where the roof curves down)
  const quarter = sideBody(poly([[-1.0, 0.86], [-1.0, 1.73], [-1.04, 1.72], [-1.22, 1.5], [-1.3, 1.17], [-1.3, 0.86]]), 0.03, 0);
  for (const sx of [-1, 1]) kit.put('canopy', quarter, sx * (W / 2 - 0.005), 0, 0);
  kit.put('glass', sideBody(poly([[-1.31, 1.2], [-1.31, 1.38], [-1.37, 1.38], [-1.37, 1.2]]), 0.8, 0));    // rear window
  // windscreen + frame pillars
  kit.put('glass', paneAlong([0.86, 1.04], [0.82, 1.66], W - 0.22, 0.02, 0.012));
  for (const sx of [-1, 1]) {
    kit.box('frame', 0.05, 0.66, 0.05, sx * (W / 2 - 0.07), 1.36, 0.84, 0.02, -0.06, 0, 0);
    kit.box('frame', 0.04, 0.04, 1.62, sx * (W / 2 + 0.005), 1.66, -0.2, 0.015);          // door top rail
    kit.box('frame', 0.04, 0.04, 1.62, sx * (W / 2 + 0.005), 0.82, -0.2, 0.015);          // door bottom rail
    for (const z of [-1.0, -0.2, 0.6]) kit.box('frame', 0.035, 0.84, 0.035, sx * (W / 2 + 0.005), 1.24, z, 0.015);
    // the mesh doors themselves (iron mesh, painted green)
    kit.put('grill', new THREE.PlaneGeometry(1.6, 0.84), sx * (W / 2 + 0.005), 1.24, -0.2, 0, Math.PI / 2, 0);
    // mirror on a stalk
    kit.box('trim', 0.02, 0.02, 0.22, sx * (W / 2 + 0.06), 1.5, 0.86, 0.008, 0, sx * 0.6, 0);
    kit.box('trim', 0.12, 0.09, 0.03, sx * (W / 2 + 0.14), 1.5, 0.94, 0.02);
  }
  kit.box('trim', 0.02, 0.02, 0.4, 0.25, 1.62, 0.86, 0.006, -1.2, 0, 0.2);          // wiper
  // inside: rear bench, back rest, driver's seat, handlebar
  kit.box('seat', 1.08, 0.16, 0.44, 0, 0.92, -0.86, 0.06);
  kit.box('seat', 1.08, 0.5, 0.12, 0, 1.2, -1.14, 0.05, -0.12, 0, 0);
  kit.box('seat', 0.42, 0.12, 0.36, 0, 0.82, 0.22, 0.05);
  kit.box('seat', 0.38, 0.32, 0.08, 0, 1.0, 0.04, 0.03);
  kit.put('trim', new THREE.CylinderGeometry(0.018, 0.018, 0.6, 6), 0, 1.06, 0.62, 0, 0, Math.PI / 2);
  kit.put('trim', new THREE.CylinderGeometry(0.03, 0.03, 0.4, 6), 0, 0.88, 0.7, -0.4, 0, 0);
  for (const sx of [-1, 1]) kit.put('trim', new THREE.CylinderGeometry(0.025, 0.025, 0.1, 6), sx * 0.3, 1.06, 0.62, 0, 0, Math.PI / 2);
  // headlamp in a chrome ring on the nose, indicators, tail lamps, plates, bumper bar
  kit.put('head', new THREE.CylinderGeometry(0.085, 0.085, 0.05, 14), 0, 0.86, 1.3, Math.PI / 2 - 0.25, 0, 0);
  kit.put('chrome', new THREE.TorusGeometry(0.09, 0.016, 6, 16), 0, 0.86, 1.31, -0.25, 0, 0);
  for (const sx of [-1, 1]) {
    kit.box(sx > 0 ? 'indL' : 'indR', 0.07, 0.06, 0.06, sx * 0.2, 0.96, 1.16, 0.02);
    kit.box('tail', 0.12, 0.16, 0.05, sx * 0.5, 0.68, -1.34, 0.03);
    kit.box(sx > 0 ? 'indL' : 'indR', 0.1, 0.06, 0.05, sx * 0.5, 0.52, -1.34, 0.02);
  }
  kit.box('chrome', 0.9, 0.04, 0.04, 0, 0.42, -1.37, 0.02);
  kit.put('plate', new THREE.PlaneGeometry(0.34, 0.12), 0, 0.62, -1.355, 0, Math.PI, 0);
  kit.box('dark', W - 0.3, 0.12, 2.1, 0, 0.3, -0.15, 0.04);
  const g = kit.done();
  Object.assign(g, { _L: L, _W: W, _R: R, _wheels: [[0, fZ], [-track, rZ], [track, rZ]], _lampY: 0.86 });
  return g;
}
const CNG_GREENS = [0x1b8f3a, 0x178035, 0x23964a, 0x1e7d3c];
export function buildCNG(seed = 1) {
  const r = rng(seed);
  const mats = lights();
  const m = partMats(paint(CNG_GREENS[(r() * CNG_GREENS.length) | 0]), mats);
  m.canopy = cngCanopy; m.frame = cngFrame; m.grill = grillMat();
  const root = assemble('cng', makeCNG, m);
  const g = modelCache.get('cng');
  const wheels = shapedWheels(root, g._R, 0.12, g._wheels, 'steel');
  return { root, mats, len: g._L, wid: g._W, wheels, wheelR: g._R, kind: 'cng', lampY: g._lampY };
}

export function setVehicleLights(v, { head = false, high = false, brake = false, indL = false, indR = false }) {
  v.mats.head.emissiveIntensity = high ? 10 : head ? 5 : 0;
  v.mats.tail.emissiveIntensity = brake ? 6 : head ? 2 : 0;
  v.mats.indL.emissiveIntensity = indL ? 7 : 0;
  v.mats.indR.emissiveIntensity = indR ? 7 : 0;
}
