// Your own vehicle instead of the bus: a sedan, an SUV or a sport motorbike (the menu's Vehicle choice).
// Each one is built to look like the bus to the rest of the game: { root, pivot, body, exterior, wheels, mats, spec,
// driver, mirrorGlass, … } with the rear axle on the ground at the origin and +z forward (+x = the vehicle's left).
// The numbers in PERSONAL are from the real vehicles they stand for (mass, torque curve, gear ratios, drag, tank,
// fuel use); src/physics.js drives them with spec.drive.
import * as THREE from 'three';
import { buildCarModel, setVehicleLights } from './trafficModels.js';
import { makeCanvas, canvasTexture, EN_FONT } from './textures.js';

// gear ratios × final drive (bike: × primary drive too)
const SEDAN_GEARS = [3.3, 2.0, 1.4, 1.0, 0.8, 0.65].map((g) => g * 4.1);       // (a 6-step CVT feel)
const SUV_GEARS = [3.52, 2.04, 1.4, 1.0, 0.72].map((g) => g * 4.1);            // 5-speed automatic
const BIKE_GEARS = [2.833, 1.875, 1.364, 1.143, 0.957, 0.84].map((g) => g * 3.042 * 3.357);   // R15: primary 3.042, 47/14

export const PERSONAL = {
  car: {
    kind: 'car', model: 'sedan', name: 'Sedan', desc: 'Toyota Premio-style · 1.8 L petrol · 103 kW',
    H: 1.47, floor: 0.3, mass: 1330, power: 103, ac: true, seatRows: 0,
    tank: 60, kmpl: 13, fuelName: 'octane', tollK: 0.25, sound: 'car', maxKmh: 220, rpmMax: 8000, redline: 6600,
    cam: { dist: 8.5, h: 1.25, up: 1.5, min: 4.5 },
    cabin: {
      ws: [[0.98, 0.86], [0.3, 1.38]], roofY: 1.41, roofZ: [0.3, -0.95], rear: [[-1.0, 1.38], [-1.64, 0.93]], belt: 0.96, half: 0.72,
      bZ: -0.35, floorY: 0.34, dash: { z0: 0.5, z1: 0.94, top: 0.9 }, eye: [-0.38, 1.15, -0.02], wheel: [-0.38, 0.84, 0.44], seatZ: -0.2, seatY: 0.46, rearZ: -1.05,
    },
    drive: {
      curve: [[800, 118], [2000, 150], [4000, 173], [5200, 170], [6000, 160], [6600, 140], [6900, 0]], idle: 750, redline: 6600,
      gears: SEDAN_GEARS, rev: 12, revMax: 6, eta: 0.86, acc0: 7.5, shiftT: 0.22, upLo: 2300, upHi: 6100, dnK: 0.42,
      CdA: 0.64, crr: 0.011, brake: 9.5, grip: 8.5, lock: 0.53, steerV: 26, under: 0.25, steerK: 1.6, engBrake: 0.35,
      roll: 0.006, rollMax: 0.05, pitch: 0.005, pitchMax: 0.035, top: 180,
    },
  },
  suv: {
    kind: 'car', model: 'suv', name: 'SUV', desc: 'Land Cruiser Prado-style · 2.7 L petrol · 120 kW',
    H: 1.88, floor: 0.5, mass: 2180, power: 120, ac: true, seatRows: 0,
    tank: 87, kmpl: 8, fuelName: 'octane', tollK: 0.4, sound: 'car', maxKmh: 200, rpmMax: 7000, redline: 5600,
    cam: { dist: 10, h: 1.6, up: 1.8, min: 5 },
    cabin: {
      ws: [[1.26, 1.1], [0.62, 1.78]], roofY: 1.81, roofZ: [0.62, -2.25], rear: null, belt: 1.18, half: 0.8,
      bZ: -0.25, cZ: -1.25, floorY: 0.58, dash: { z0: 0.74, z1: 1.2, top: 1.14 }, eye: [-0.42, 1.53, 0.18], wheel: [-0.42, 1.16, 0.66], seatZ: 0.0, seatY: 0.8, rearZ: -0.95,
    },
    drive: {
      curve: [[800, 170], [2000, 215], [3900, 246], [5200, 220], [5600, 190], [5800, 0]], idle: 700, redline: 5600,
      gears: SUV_GEARS, rev: 13, revMax: 5, eta: 0.84, acc0: 6.5, shiftT: 0.28, upLo: 2100, upHi: 5300, dnK: 0.42,
      CdA: 1.05, crr: 0.013, brake: 8.5, grip: 7.2, lock: 0.55, steerV: 24, under: 0.35, steerK: 1.5, engBrake: 0.4,
      roll: 0.011, rollMax: 0.08, pitch: 0.007, pitchMax: 0.045, top: 170,
    },
  },
  bike: {
    kind: 'bike', name: 'Motorbike', desc: 'Yamaha R15-style · 155 cc sport bike · 13.5 kW',
    L: 1.99, W: 0.74, H: 1.1, floor: 0.3, wheelbase: 1.325, wheelR: 0.3, mass: 212, power: 13.5, ac: false, seatRows: 0,
    tank: 11, kmpl: 40, fuelName: 'octane', tollK: 0.06, sound: 'bike', maxKmh: 180, rpmMax: 14000, redline: 11000,
    cam: { dist: 5.5, h: 1.15, up: 1.2, min: 3 }, headPitch: -0.34, leanCam: 0.55,
    drive: {
      curve: [[1400, 7], [3000, 10.5], [5000, 12.5], [7500, 14.2], [10000, 12.9], [11000, 11.5], [11600, 0]], idle: 1400, redline: 11200,
      gears: BIKE_GEARS, rev: 0, revMax: 1.2, eta: 0.88, acc0: 6.3, shiftT: 0.12, upLo: 4200, upHi: 10800, dnK: 0.45,
      CdA: 0.36, crr: 0.016, brake: 8.0, grip: 8.5, lock: 0.5, steerV: 18, under: 0.1, steerK: 2.0, engBrake: 0.5,
      lean: true, pitch: 0.006, pitchMax: 0.06, top: 0,
    },
  },
};
export const isPersonal = (k) => !!PERSONAL[k];

// paint choices (the menu's colour swatches)
export const PAINTS = {
  car: [['Pearl white', 0xf2f2f2], ['Silver', 0xb9bec4], ['Gunmetal', 0x55595e], ['Black', 0x202224], ['Wine red', 0x8a1c1c], ['Dark blue', 0x2f4f7f]],
  bike: [['Racing blue', 0x1f45b5], ['Red', 0xc62828], ['Matte black', 0x1b1c1e], ['White', 0xeeeeee], ['Green', 0x2e7d32], ['Yellow', 0xf9a825]],
};
export const paintsFor = (k) => PAINTS[PERSONAL[k]?.kind === 'bike' ? 'bike' : 'car'];

const std = (color, roughness = 0.7, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const M = {
  dash: std(0x1c1d20, 0.75), trim: std(0x2a2b2e, 0.8), liner: std(0x8d8a84, 0.95), seat: std(0x2b2724, 0.9), door: std(0x3a3835, 0.85),
  metal: std(0x9ea3a8, 0.35, 0.8), chrome: std(0xd6d6d6, 0.2, 0.9), rubber: std(0x111111, 0.95), skin: std(0xa8775a, 0.8),
  shirt: std(0x3b4a5c, 0.9), jacket: std(0x1d1f24, 0.8), jeans: std(0x27354d, 0.9), visor: new THREE.MeshPhysicalMaterial({ color: 0x0b0e12, roughness: 0.05, metalness: 0.4, clearcoat: 1 }),
  screen: new THREE.MeshPhysicalMaterial({ color: 0x223038, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.45 }),
};
const mesh = (geo, mat, x = 0, y = 0, z = 0, shadow = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = shadow; return m; };
const box = (w, h, d, mat, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z);
// a box or a capsule from a to b
function beam(a, b, w, h, mat, round = false) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
  const g = round ? new THREE.CapsuleGeometry(w, Math.max(0.001, L - 2 * w), 4, 8).rotateX(Math.PI / 2) : new THREE.BoxGeometry(w, h, L);
  const m = mesh(g, mat);
  m.position.copy(A).add(B).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), B.clone().sub(A).normalize());
  return m;
}
function emissive(color, glow) { return new THREE.MeshStandardMaterial({ color, emissive: glow, emissiveIntensity: 0 }); }

// the frame every vehicle hangs in: root (rear axle, on the ground) → pivot (body roll / pitch) → body
function frame(spec, pivotY) {
  const root = new THREE.Group(), pivot = new THREE.Group(), body = new THREE.Group(), exterior = new THREE.Group();
  pivot.position.set(0, pivotY, spec.center);
  body.position.set(0, -pivotY, -spec.center);
  pivot.add(body); root.add(pivot); body.add(exterior);
  return { root, pivot, body, exterior };
}
function finishSpec(s) {
  s.front = s.L - s.rearOH; s.rear = -s.rearOH; s.center = (s.front + s.rear) / 2; s.wheelZ = [s.wheelbase, 0];
  s.personal = true;
  return s;
}

// a live mirror glass (src/mirrors.js renders into it): facing back, side -1 = the driver's (right) side
function mirrorGlass(w, h, x, y, z, yaw = 0) {
  const g = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: 0x223 }));
  g.position.set(x, y, z);
  g.rotation.y = Math.PI + yaw;
  g.userData = { w, h, side: x < 0 ? -1 : 1 };
  return g;
}

// ------------------------------------------------------------------ car / SUV
function buildCar(key, hex, own) {
  const base = PERSONAL[key];
  const m = buildCarModel(base.model, hex, own);
  const zs = m.g._wheels.map((w) => w[1]), rA = Math.min(...zs), fA = Math.max(...zs);
  const spec = finishSpec({ ...base, drive: base.drive, L: m.g._L, W: m.g._W, wheelR: m.g._R, wheelbase: fA - rA, rearOH: m.g._L / 2 + rA, lampY: m.g._lampY });
  const { root, pivot, body, exterior } = frame(spec, 0.55);
  exterior.add(m.root);
  m.root.position.z = -rA;
  // wheels on the root (they do not roll with the body); the front ones steer
  const wheels = { front: [], all: [] };
  for (const w of m.wheels) {
    m.root.remove(w);
    w.position.z -= rA;
    if (w.position.z > spec.wheelbase / 2) {
      const steer = new THREE.Group();
      steer.position.copy(w.position); w.position.set(0, 0, 0);
      steer.add(w); root.add(steer);
      wheels.front.push(steer);
    } else root.add(w);
    wheels.all.push(w);
  }
  const c = base.cabin;
  const interior = new THREE.Group();
  interior.position.z = -rA;
  body.add(interior);
  const v = { root, pivot, body, exterior, interior, wheels, mats: m.mats, spec, type: key, personal: true, mirrorGlass: [], doorLeaves: null };
  carInterior(v, c, spec);
  // side mirrors on the door housings
  const mz = key === 'suv' ? 1.0 : 0.72, my = key === 'suv' ? 1.28 : 1.0;
  for (const sx of [-1, 1]) {
    const g = mirrorGlass(0.15, 0.1, sx * (spec.W / 2 + 0.07), my, mz - 0.111, sx * 0.12);
    m.root.add(g);
    v.mirrorGlass.push(g);
  }
  v.driver = new THREE.Vector3(c.eye[0], c.eye[1], c.eye[2] - rA);
  v.drawGauges = drawCarGauges;
  if (own) cabinClip(v, m.paintMat, c, -rA);
  return v;
}

// The body is one solid shape: its top at the window line would lie across the cabin like a lid over the dashboard
// and seats. For your own car the cabin's box is cut out of the paint (world-space clipping planes, moved with the
// car every frame by clipUpdate); the box stays inside the body, so from outside nothing changes.
function cabinClip(v, mat, c, dz) {
  const x = c.half + 0.03, y0 = c.floorY + 0.02, y1 = c.roofY - 0.02, z0 = c.roofZ[1] + 0.12 + dz, z1 = c.dash.z1 - 0.02 + dz;
  const local = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -x), new THREE.Plane(new THREE.Vector3(-1, 0, 0), -x),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -y1), new THREE.Plane(new THREE.Vector3(0, -1, 0), y0),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -z1), new THREE.Plane(new THREE.Vector3(0, 0, -1), z0),
  ];
  const world = local.map((p) => p.clone());
  mat.clippingPlanes = world;
  mat.clipIntersection = true;          // clipped only inside all six: the box
  v.clipUpdate = () => {
    v.body.updateWorldMatrix(true, false);
    for (let i = 0; i < 6; i++) world[i].copy(local[i]).applyMatrix4(v.body.matrixWorld);
  };
}

function carInterior(v, c, spec) {
  const g = v.interior, h = c.half;
  // dashboard, under the windscreen; instrument hood in front of the driver
  const dz = (c.dash.z0 + c.dash.z1) / 2, dd = c.dash.z1 - c.dash.z0;
  g.add(box(h * 2, 0.24, dd, M.dash, 0, c.dash.top - 0.12, dz));
  g.add(box(0.42, 0.06, 0.14, M.dash, c.eye[0], c.dash.top + 0.01, c.dash.z0 - 0.04));          // hood over the dials
  // the cluster (a canvas, redrawn by drawGauges)
  const [gc, gx] = makeCanvas(512, 200);
  const gt = canvasTexture(gc, { repeat: false });
  const glow = new THREE.MeshStandardMaterial({ map: gt, emissive: 0xffffff, emissiveMap: gt, emissiveIntensity: 0.3, roughness: 0.6 });
  const panel = mesh(new THREE.PlaneGeometry(0.34, 0.133), glow, c.eye[0], c.dash.top - 0.075, c.dash.z0 - 0.013, false);
  panel.rotation.set(-0.1, Math.PI, 0, 'YXZ');
  g.add(panel);
  v.gauge = { canvas: gc, ctx: gx, tex: gt };
  v.cabinLed = glow;
  // centre console and the screen on the dash
  g.add(box(0.22, 0.3, 0.55, M.dash, 0, c.floorY + 0.15, c.dash.z0 - 0.2));
  g.add(box(0.22, 0.13, 0.015, M.visor, 0.05, c.dash.top - 0.09, c.dash.z0 - 0.012));          // the screen
  // steering wheel: mount (faces the driver) → tilt → wheel (turns about its own axis)
  const mount = new THREE.Group();
  mount.position.set(...c.wheel); mount.rotation.y = Math.PI;
  const tilt = new THREE.Group(); tilt.rotation.x = -0.42; mount.add(tilt);
  const wheel = new THREE.Group(); tilt.add(wheel);
  wheel.add(mesh(new THREE.TorusGeometry(0.185, 0.017, 8, 32), M.rubber, 0, 0, 0, false));
  wheel.add(mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.05, 16).rotateX(Math.PI / 2), M.dash, 0, 0, 0, false));
  for (const a of [Math.PI / 2 + 0.2, Math.PI / 2 - 0.2 + Math.PI, -Math.PI / 2]) {
    const sp = box(0.17, 0.03, 0.02, M.dash, Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0); sp.rotation.z = a; wheel.add(sp);
  }
  const col = mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.35, 10).rotateX(Math.PI / 2), M.dash, 0, 0, -0.18, false);
  tilt.add(col);
  g.add(mount);
  v.steeringWheel = wheel;
  // pillars, roof lining, door cards (the body's own panels are not seen from inside)
  const [A, B] = c.ws;
  for (const sx of [-1, 1]) {
    g.add(beam([sx * (h - 0.02), A[1], A[0]], [sx * (h - 0.06), B[1], B[0]], 0.07, 0.06, M.trim));
    g.add(beam([sx * h, c.belt, c.bZ], [sx * h, c.roofY, c.bZ], 0.05, 0.12, M.trim));
    if (c.cZ != null) g.add(beam([sx * h, c.belt, c.cZ], [sx * h, c.roofY, c.cZ], 0.05, 0.12, M.trim));
    if (c.rear) g.add(beam([sx * (h - 0.04), c.rear[0][1], c.rear[0][0]], [sx * (h - 0.04), c.rear[1][1], c.rear[1][0]], 0.12, 0.05, M.trim));
    const z0 = c.dash.z1 - 0.05, z1 = c.roofZ[1] + 0.1, dh = c.belt - c.floorY;
    g.add(box(0.05, dh, z0 - z1, M.door, sx * (h + 0.01), c.floorY + dh / 2, (z0 + z1) / 2));
    g.add(box(0.1, 0.04, 0.7, M.trim, sx * (h - 0.03), c.belt - 0.2, c.seatZ + 0.15));   // armrest
  }
  const rl = c.roofZ[0] - c.roofZ[1];
  g.add(box(h * 2 - 0.04, 0.03, rl, M.liner, 0, c.roofY, (c.roofZ[0] + c.roofZ[1]) / 2));
  g.add(box(h * 2 - 0.1, 0.06, 0.12, M.trim, 0, c.roofY - 0.02, c.roofZ[0] - 0.04));
  g.add(box(0.22, 0.065, 0.025, M.visor, 0, c.roofY - 0.1, c.roofZ[0] - 0.08));        // inside mirror
  g.add(box(h * 2, 0.04, c.dash.z0 - c.rearZ + 0.4, M.trim, 0, c.floorY, (c.dash.z0 + c.rearZ - 0.4) / 2));   // floor
  // seats
  for (const sx of [-1, 1]) {
    const x = sx * Math.abs(c.eye[0]);
    g.add(box(0.5, 0.12, 0.5, M.seat, x, c.seatY, c.seatZ));
    const back = box(0.5, 0.62, 0.11, M.seat, x, c.seatY + 0.36, c.seatZ - 0.3); back.rotation.x = -0.18; g.add(back);
    g.add(box(0.26, 0.18, 0.09, M.seat, x, c.seatY + 0.78, c.seatZ - 0.37));
  }
  g.add(box(h * 2 - 0.1, 0.13, 0.5, M.seat, 0, c.seatY, c.rearZ));
  const rb = box(h * 2 - 0.1, 0.6, 0.11, M.seat, 0, c.seatY + 0.35, c.rearZ - 0.3); rb.rotation.x = -0.2; g.add(rb);
  // the driver (seen from outside; from the seat only the arms and the chest)
  const [ex, ey, ez] = c.eye;
  g.add(beam([ex, c.seatY + 0.12, c.seatZ - 0.1], [ex, ey - 0.28, ez - 0.1], 0.16, 0, M.shirt, true));
  g.add(mesh(new THREE.SphereGeometry(0.105, 16, 12), M.skin, ex, ey + 0.02, ez - 0.07));
  const [wx, wy, wz] = c.wheel;
  for (const sx of [-1, 1]) {
    g.add(beam([ex + sx * 0.19, ey - 0.3, ez - 0.08], [wx + sx * 0.17, wy + 0.04, wz - 0.06], 0.045, 0, M.shirt, true));
    g.add(beam([ex + sx * 0.1, c.seatY + 0.1, c.seatZ + 0.15], [ex + sx * 0.1, c.floorY + 0.12, c.dash.z0 + 0.05], 0.06, 0, M.jeans, true));
  }
  const dl = new THREE.PointLight(0x9fb6ff, 0, 1.6, 1.5);
  dl.position.set(ex + 0.1, c.dash.top + 0.2, c.dash.z0 - 0.1);
  g.add(dl);
  v.dashLight = dl;
}

// ------------------------------------------------------------------ motorbike
function wheelMesh(R, w, disc) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.TorusGeometry(R - w / 2, w / 2, 10, 28).rotateY(Math.PI / 2), M.rubber));
  g.add(mesh(new THREE.CylinderGeometry(R - w * 0.95, R - w * 0.95, 0.025, 24).rotateZ(Math.PI / 2), M.dash, 0, 0, 0, false));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const sp = box(0.03, R - w, 0.035, M.metal, 0, Math.cos(a) * (R - w) / 2, Math.sin(a) * (R - w) / 2); sp.rotation.x = a; g.add(sp);
  }
  g.add(mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 12).rotateZ(Math.PI / 2), M.metal, 0, 0, 0, false));
  if (disc) g.add(mesh(new THREE.CylinderGeometry(disc, disc, 0.006, 24).rotateZ(Math.PI / 2), M.chrome, 0.06, 0, 0, false));
  return g;
}

function buildBike(hex) {
  const spec = finishSpec({ ...PERSONAL.bike, rearOH: 0.42, lampY: 0.86 });
  const { root, pivot, body, exterior } = frame(spec, 0);     // leans about the tyre contact line
  const paint = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.35, metalness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.15 });
  const mats = { head: emissive(0xeeeeee, 0xfff2d0), tail: emissive(0x700000, 0xff1a0a), indL: emissive(0x8a5200, 0xffa000), indR: emissive(0x8a5200, 0xffa000) };
  const R = spec.wheelR, wb = spec.wheelbase, e = exterior;
  // wheels: rear on the swingarm, front in the fork (the fork, bars and front wheel steer together)
  const wheels = { front: [], all: [] };
  const rw = wheelMesh(R, 0.14, 0.11); rw.position.set(0, R, 0); e.add(rw); wheels.all.push(rw);
  const steer = new THREE.Group(); steer.position.set(0, R, wb); e.add(steer); wheels.front.push(steer);
  const fw = wheelMesh(R, 0.1, 0.15); steer.add(fw); wheels.all.push(fw);
  for (const sx of [-1, 1]) {
    steer.add(beam([sx * 0.085, 0, 0], [sx * 0.085, 0.62, -0.25], 0.024, 0, M.metal, true));           // fork legs
    steer.add(beam([sx * 0.08, 0.6, -0.22], [sx * 0.31, 0.6, -0.28], 0.016, 0, M.dash, true));         // clip-on bars
    steer.add(beam([sx * 0.27, 0.6, -0.27], [sx * 0.36, 0.6, -0.29], 0.019, 0, M.rubber, true));       // grips
  }
  steer.add(box(0.2, 0.03, 0.1, M.dash, 0, 0.6, -0.23));                                               // top yoke
  steer.add(beam([0, R + 0.05, 0.2], [0, R + 0.07, -0.16], 0.1, 0.02, paint));                       // front mudguard
  // frame, swingarm, engine, exhaust
  for (const sx of [-1, 1]) {
    e.add(beam([sx * 0.12, 0.92, 1.08], [sx * 0.15, 0.5, 0.55], 0.05, 0.08, M.metal));
    e.add(beam([sx * 0.15, 0.5, 0.55], [sx * 0.09, R, 0], 0.035, 0.07, M.dash));
    e.add(beam([sx * 0.15, 0.8, 0.5], [sx * 0.08, 0.88, -0.2], 0.03, 0.03, M.dash));                    // subframe
  }
  e.add(box(0.3, 0.32, 0.4, M.dash, 0, 0.42, 0.78));
  e.add(box(0.26, 0.18, 0.12, M.metal, 0, 0.5, 1.0));                                                  // radiator
  e.add(beam([0.08, 0.22, 0.92], [0.14, 0.26, 0.45], 0.03, 0, M.metal, true));
  e.add(beam([0.14, 0.26, 0.45], [0.17, 0.42, 0.05], 0.06, 0, M.dash, true));                          // muffler
  // bodywork: fairing, tank, seat, tail
  const fair = box(0.46, 0.36, 0.46, paint, 0, 0.8, 1.08); e.add(fair);
  const lower = box(0.44, 0.3, 0.62, paint, 0, 0.5, 0.82); e.add(lower);
  e.add(beam([0, 0.98, 1.31], [0, 1.13, 1.08], 0.3, 0.01, M.screen));                                // windscreen
  e.add(box(0.4, 0.24, 0.42, paint, 0, 0.93, 0.72));                                                   // tank
  e.add(box(0.27, 0.07, 0.42, M.seat, 0, 0.83, 0.35));
  e.add(box(0.2, 0.06, 0.25, M.seat, 0, 0.92, 0.05));
  e.add(beam([0, 0.86, 0.3], [0, 0.95, -0.3], 0.2, 0.13, paint));                                      // tail cowl
  for (const sx of [-1, 1]) e.add(box(0.11, 0.05, 0.05, mats.head, sx * 0.08, 0.86, 1.31));
  e.add(box(0.14, 0.05, 0.04, mats.tail, 0, 0.94, -0.31));
  e.add(beam([0, 0.75, -0.18], [0, 0.6, -0.38], 0.16, 0.02, M.dash));                                  // hugger + plate holder
  const plate = box(0.24, 0.12, 0.01, std(0xf4f4ef, 0.5), 0, 0.6, -0.4); e.add(plate);
  for (const sx of [-1, 1]) {
    const ind = sx > 0 ? mats.indL : mats.indR;
    e.add(box(0.05, 0.035, 0.07, ind, sx * 0.22, 0.8, 1.22));
    e.add(beam([sx * 0.04, 0.82, -0.25], [sx * 0.15, 0.82, -0.3], 0.012, 0, M.dash, true));
    e.add(box(0.05, 0.035, 0.06, ind, sx * 0.16, 0.82, -0.3));
  }
  // mirrors on the fairing
  const mirrorGlasses = [];
  for (const sx of [-1, 1]) {
    e.add(beam([sx * 0.18, 1.0, 1.08], [sx * 0.3, 1.06, 1.02], 0.01, 0, M.dash, true));
    e.add(box(0.13, 0.075, 0.04, M.dash, sx * 0.32, 1.07, 1.03));
    const gl = mirrorGlass(0.11, 0.06, sx * 0.32, 1.07, 1.007, sx * 0.1); e.add(gl); mirrorGlasses.push(gl);
  }
  // the cluster (an LCD above the top yoke)
  const [gc, gx] = makeCanvas(512, 256);
  const gt = canvasTexture(gc, { repeat: false });
  const glow = new THREE.MeshStandardMaterial({ map: gt, emissive: 0xffffff, emissiveMap: gt, emissiveIntensity: 0.3, roughness: 0.5 });
  e.add(box(0.2, 0.11, 0.05, M.dash, 0, 1.04, 1.01));
  const lcd = mesh(new THREE.PlaneGeometry(0.17, 0.085), glow, 0, 1.045, 0.955, false); lcd.rotation.set(-0.45, Math.PI, 0, 'YXZ'); e.add(lcd);
  // the rider, tucked in a little
  const hip = [0, 0.95, 0.28], sh = [0, 1.25, 0.53];
  e.add(beam(hip, sh, 0.17, 0, M.jacket, true));
  const helmet = mesh(new THREE.SphereGeometry(0.145, 20, 14), paint, 0, 1.42, 0.62); e.add(helmet);
  const visor = mesh(new THREE.SphereGeometry(0.147, 20, 10, Math.PI / 2 - 0.9, 1.8, 1.25, 0.6), M.visor, 0, 1.42, 0.62); e.add(visor);
  for (const sx of [-1, 1]) {
    const elbow = [sx * 0.25, 1.05, 0.8];
    e.add(beam([sx * 0.17, 1.23, 0.53], elbow, 0.05, 0, M.jacket, true));
    e.add(beam(elbow, [sx * 0.32, 0.91, 1.03], 0.042, 0, M.jacket, true));
    const knee = [sx * 0.2, 0.8, 0.72];
    e.add(beam([sx * 0.11, 0.93, 0.3], knee, 0.075, 0, M.jeans, true));
    e.add(beam(knee, [sx * 0.15, 0.42, 0.38], 0.06, 0, M.jeans, true));
    e.add(box(0.09, 0.08, 0.24, M.rubber, sx * 0.16, 0.37, 0.45));
  }
  const v = { root, pivot, body, exterior, wheels, mats, spec, type: 'bike', personal: true, mirrorGlass: mirrorGlasses, doorLeaves: null,
    cabinLed: glow, dashLight: { intensity: 0 }, gauge: { canvas: gc, ctx: gx, tex: gt }, drawGauges: drawBikeGauges };
  // the rider's eye, inside the helmet (its inside is not drawn)
  v.driver = new THREE.Vector3(0, 1.44, 0.66);
  v.helmet = [helmet, visor];
  return v;
}

// own: the vehicle you drive (a friend's in a race is seen only from outside)
export function buildPersonal(key, hex, { own = false } = {}) {
  const paints = paintsFor(key);
  const col = hex ?? paints[0][1];
  return PERSONAL[key].kind === 'bike' ? buildBike(col) : buildCar(key, col, own);
}

export function setPersonalLights(v, o) { setVehicleLights(v, o); }

// ------------------------------------------------------------------ instruments
function drawCarGauges(v, { kmh, rpm, gear, lights, high, indL, indR, maxKmh, fuel = 0.8 }) {
  const { ctx: c, tex, canvas } = v.gauge, W = canvas.width, H = canvas.height, s = v.spec;
  c.fillStyle = '#08090b'; c.fillRect(0, 0, W, H);
  const dial = (cx, cy, R, val, max, step, red, label, fmt = (x) => x) => {
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25, A = (x) => a0 + (Math.min(x, max * 1.02) / max) * (a1 - a0);
    c.strokeStyle = '#2c3036'; c.lineWidth = 3; c.beginPath(); c.arc(cx, cy, R, a0, a1); c.stroke();
    if (red) { c.strokeStyle = '#d32f2f'; c.lineWidth = 5; c.beginPath(); c.arc(cx, cy, R - 4, A(red), a1); c.stroke(); }
    c.fillStyle = '#e8ecef'; c.strokeStyle = '#e8ecef'; c.font = `600 15px ${EN_FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let k = 0; k <= max + 1e-6; k += step) {
      const a = A(k);
      c.lineWidth = 2; c.beginPath(); c.moveTo(cx + Math.cos(a) * (R - 9), cy + Math.sin(a) * (R - 9)); c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); c.stroke();
      c.fillText(String(fmt(k)), cx + Math.cos(a) * (R - 22), cy + Math.sin(a) * (R - 22));
    }
    c.fillStyle = '#8f99a3'; c.font = `600 12px ${EN_FONT}`; c.fillText(label, cx, cy + R * 0.55);
    const a = A(val);
    c.strokeStyle = '#ff4a1f'; c.lineWidth = 4; c.lineCap = 'round';
    c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8)); c.stroke();
    c.fillStyle = '#25282c'; c.beginPath(); c.arc(cx, cy, 8, 0, Math.PI * 2); c.fill();
  };
  const mk = maxKmh > s.maxKmh ? maxKmh : s.maxKmh;
  dial(140, 104, 88, kmh, mk, mk > 250 ? 50 : 20, null, 'km/h');
  dial(372, 104, 88, rpm / 1000, s.rpmMax / 1000, 1, s.redline / 1000, 'x1000 r/min');
  c.fillStyle = '#c9f5df'; c.font = `bold 30px ${EN_FONT}`; c.textAlign = 'center'; c.fillText(gear, 256, 60);
  c.font = `bold 22px ${EN_FONT}`; c.fillText(String(Math.round(kmh)), 256, 150);
  c.fillStyle = '#2c3036'; c.fillRect(226, 172, 60, 8);
  c.fillStyle = fuel < 0.15 ? '#ff5252' : '#c9f5df'; c.fillRect(226, 172, 60 * Math.max(0, Math.min(1, fuel)), 8);
  if (indL) { c.fillStyle = '#3ddc84'; c.beginPath(); c.moveTo(214, 30); c.lineTo(232, 18); c.lineTo(232, 42); c.fill(); }
  if (indR) { c.fillStyle = '#3ddc84'; c.beginPath(); c.moveTo(298, 30); c.lineTo(280, 18); c.lineTo(280, 42); c.fill(); }
  if (lights) { c.fillStyle = high ? '#4fc3f7' : '#3ddc84'; c.fillRect(244, 92, 24, 10); }
  tex.needsUpdate = true;
}

function drawBikeGauges(v, { kmh, rpm, gear, indL, indR, lights, high, fuel = 0.8, clock = '' }) {
  const { ctx: c, tex, canvas } = v.gauge, W = canvas.width, H = canvas.height, s = v.spec;
  c.fillStyle = '#0b1612'; c.fillRect(0, 0, W, H);
  // rpm bar along the top
  const n = 28, f = Math.min(1, rpm / s.rpmMax);
  for (let i = 0; i < n; i++) {
    const on = i / n < f, red = i / n >= s.redline / s.rpmMax;
    c.fillStyle = on ? (red ? '#ff5252' : '#9ff5c9') : '#18291f';
    c.fillRect(20 + i * 17, 20 + (n - i) * 0.6, 13, 34 - (n - i) * 0.6);
  }
  c.fillStyle = '#c9f5df'; c.textAlign = 'right'; c.textBaseline = 'middle';
  c.font = `bold 110px ${EN_FONT}`; c.fillText(String(Math.round(kmh)), 330, 140);
  c.font = `600 24px ${EN_FONT}`; c.fillText('km/h', 410, 175);
  c.textAlign = 'center'; c.font = `bold 72px ${EN_FONT}`; c.fillText(gear.replace('D', ''), 455, 120);
  c.font = `600 22px ${EN_FONT}`; c.fillText(clock, 455, 210);
  c.fillStyle = '#18291f'; c.fillRect(30, 210, 160, 14);
  c.fillStyle = fuel < 0.15 ? '#ff5252' : '#9ff5c9'; c.fillRect(30, 210, 160 * Math.max(0, Math.min(1, fuel)), 14);
  if (indL) { c.fillStyle = '#3ddc84'; c.beginPath(); c.moveTo(220, 225); c.lineTo(245, 208); c.lineTo(245, 242); c.fill(); }
  if (indR) { c.fillStyle = '#3ddc84'; c.beginPath(); c.moveTo(330, 225); c.lineTo(305, 208); c.lineTo(305, 242); c.fill(); }
  if (lights) { c.fillStyle = high ? '#4fc3f7' : '#3ddc84'; c.fillRect(262, 218, 26, 12); }
  tex.needsUpdate = true;
}
