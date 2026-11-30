// Your own vehicle instead of the bus: a sedan, an SUV or a sport motorbike (the menu's Vehicle choice).
// Each one is built to look like the bus to the rest of the game: { root, pivot, body, exterior, wheels, mats, spec,
// driver, mirrorGlass, … } with the rear axle on the ground at the origin and +z forward (+x = the vehicle's left).
// The numbers in PERSONAL are from the real vehicles they stand for (mass, torque curve, gear ratios, drag, tank,
// fuel use); src/physics.js drives them with spec.drive.
import * as THREE from 'three';
import { buildCarModel, setVehicleLights } from './trafficModels.js';
import { makeCanvas, canvasTexture, EN_FONT } from './textures.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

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
// Shaped after the Yamaha R15 V3/V4 (Yamaha's spec sheet): 1990 mm long, 725 mm wide, 1135 mm tall, 815 mm seat,
// 1325 mm wheelbase, 25° rake, 100/80-17 front and 140/70-17 rear tyres, 282 / 220 mm discs. Side view in (z, y)
// with the rear axle at z = 0: a sharp nose with twin LED eyes and a centre air intake, a short screen, a tall tank
// with knee cut-outs, a split seat and an upswept tail, the Deltabox frame and an aluminium swingarm, the exhaust
// on the right (−x) and the chain on the left (+x).
const BIKE_M = {
  disc: Object.assign(std(0xc9ccd0, 0.25, 0.9), { side: THREE.DoubleSide }),
  engine: std(0x2c2e31, 0.6, 0.4), alloy: std(0xb4b8bc, 0.32, 0.85), rim: std(0x1d1e20, 0.4, 0.5), gold: std(0xc8a040, 0.3, 0.8),
  black: std(0x141516, 0.55, 0.1), matte: std(0x202224, 0.85), tyre: std(0x161616, 0.92),
  muffler: std(0x2a2b2d, 0.45, 0.6), intake: std(0x050505, 0.6), lens: new THREE.MeshPhysicalMaterial({ color: 0x9aa4ad, roughness: 0.05, metalness: 0.6, clearcoat: 1 }),
};

// A body panel from its side profile: `pts` [z, y] (a closed outline; a point with a third value `true` starts a
// smooth run through the following points), extruded across x and shaped by width(z, y) (the full width there).
// The edges are rounded over the outer third of each side, so a panel reads as moulded plastic, not a slab.
function sidePanel(pts, width, round = 0.25) {
  const sh = new THREE.Shape();
  sh.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    if (pts[i][2] === true) {                // a smooth run: this point and the 'c' points after it
      const run = [new THREE.Vector2(pts[i][0], pts[i][1])];
      while (pts[i + 1]?.[2] === 'c') { i++; run.push(new THREE.Vector2(pts[i][0], pts[i][1])); }
      sh.splineThru(run);
    } else sh.lineTo(pts[i][0], pts[i][1]);
  }
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 1, bevelEnabled: true, bevelThickness: round, bevelSize: 0.018, bevelOffset: -0.018, bevelSegments: 4, curveSegments: 6 });
  g.translate(0, 0, -0.5);
  g.rotateY(-Math.PI / 2);                   // shape x -> world z, extrusion -> world x
  const p = g.attributes.position, half = 0.5 + round;
  for (let i = 0; i < p.count; i++) p.setX(i, (p.getX(i) / half) * width(p.getZ(i), p.getY(i)) / 2);
  g.deleteAttribute('normal');
  return toCreasedNormals(g, 0.7);
}
const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));
// a ring sector in the (z, y) plane about (0, 0): a mudguard or a hugger over a wheel
function arcPanel(r0, r1, a0, a1, width) {
  const pts = [];
  for (let k = 0; k <= 12; k++) { const a = a0 + (a1 - a0) * k / 12; pts.push([Math.cos(a) * r1, Math.sin(a) * r1]); }
  for (let k = 12; k >= 0; k--) { const a = a0 + (a1 - a0) * k / 12; pts.push([Math.cos(a) * r0, Math.sin(a) * r0]); }
  return sidePanel(pts, () => width, 0.15);
}

// a wheel (spins about x): tyre with a real cross-section, a black alloy rim with 5 split spokes, a disc on one side
function bikeWheel(R, w, rimR, disc, discSide) {
  const g = new THREE.Group();
  const prof = [];                            // tyre section (radius, x): round crown, straight walls down to the bead
  const cw = w / 2;
  prof.push(new THREE.Vector2(rimR - 0.005, -cw * 0.82));
  for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (k / 10) * Math.PI; prof.push(new THREE.Vector2(R - cw * 0.55 + Math.cos(a) * cw * 0.55, Math.sin(a) * cw)); }
  prof.push(new THREE.Vector2(rimR - 0.005, cw * 0.82));
  const tyre = new THREE.LatheGeometry(prof, 32).rotateZ(Math.PI / 2);
  g.add(mesh(tyre, BIKE_M.tyre));
  const rim = new THREE.CylinderGeometry(rimR, rimR, w * 0.78, 32, 1, true).rotateZ(Math.PI / 2);
  g.add(mesh(rim, BIKE_M.rim, 0, 0, 0, false));
  for (const sx of [-1, 1]) g.add(mesh(new THREE.TorusGeometry(rimR, 0.009, 6, 32).rotateY(Math.PI / 2), BIKE_M.rim, sx * w * 0.39, 0, 0, false));
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    for (const da of [-0.13, 0.13]) {         // a split spoke: two arms from the hub that meet the rim apart
      const sp = beam([0, Math.cos(a) * 0.05, Math.sin(a) * 0.05], [0, Math.cos(a + da) * (rimR - 0.01), Math.sin(a + da) * (rimR - 0.01)], 0.022, 0.016, BIKE_M.rim);
      g.add(sp);
    }
  }
  g.add(mesh(new THREE.CylinderGeometry(0.055, 0.055, w * 0.7, 16).rotateZ(Math.PI / 2), BIKE_M.rim, 0, 0, 0, false));
  g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, w * 0.9, 10).rotateZ(Math.PI / 2), BIKE_M.alloy, 0, 0, 0, false));
  if (disc) {
    const ring = new THREE.RingGeometry(disc * 0.62, disc, 32).rotateY(Math.PI / 2);
    g.add(mesh(ring, BIKE_M.disc, discSide * (w * 0.39 + 0.012), 0, 0, false));
    for (let i = 0; i < 5; i++) {             // the carrier from the hub to the disc
      const a = (i / 5) * Math.PI * 2 + 0.3;
      g.add(beam([discSide * (w * 0.39 + 0.01), Math.cos(a) * 0.05, Math.sin(a) * 0.05], [discSide * (w * 0.39 + 0.01), Math.cos(a) * disc * 0.66, Math.sin(a) * disc * 0.66], 0.008, 0.02, BIKE_M.alloy));
    }
  }
  return g;
}

function buildBike(hex) {
  const spec = finishSpec({ ...PERSONAL.bike, rearOH: 0.37, lampY: 0.8 });
  const { root, pivot, body, exterior } = frame(spec, 0);     // leans about the tyre contact line
  const paint = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.32, metalness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.12 });
  const mats = { head: emissive(0xdde4ea, 0xf4f8ff), tail: emissive(0x700000, 0xff1a0a), indL: emissive(0x8a5200, 0xffa000), indR: emissive(0x8a5200, 0xffa000) };
  const e = exterior, B = BIKE_M;
  const add = (geo, mat, x = 0, y = 0, z = 0) => { const m = mesh(geo, mat, x, y, z); e.add(m); return m; };
  const put = (m) => { e.add(m); return m; };
  const wb = spec.wheelbase;
  const RF = 0.296, RR = 0.314;               // 100/80-17 and 140/70-17
  const RAKE = 25 * Math.PI / 180;

  // ---- wheels: the rear on the swingarm; the front in the fork, which steers about the raked head (the steer
  // group is tilted by the rake, so turning it — rotation.y — swings the fork, bars and wheel about the real axis)
  const wheels = { front: [], all: [] };
  const rw = bikeWheel(RR, 0.14, 0.216, 0.11, -1); rw.position.set(0, RR, 0); e.add(rw); wheels.all.push(rw);
  const steer = new THREE.Group(); steer.position.set(0, RF, wb); steer.rotation.x = -RAKE; e.add(steer); wheels.front.push(steer);
  const fr = new THREE.Group(); fr.rotation.x = RAKE; steer.add(fr);     // (inside: plain side-view coordinates about the front axle)
  const fw = bikeWheel(RF, 0.1, 0.216, 0.141, 1); fr.add(fw); wheels.all.push(fw);
  const up = [0, Math.cos(RAKE), -Math.sin(RAKE)];                       // up the fork
  const along = (t, x = 0) => [x, up[1] * t, up[2] * t];
  for (const sx of [-1, 1]) {
    fr.add(beam(along(0.0, sx * 0.075), along(0.3, sx * 0.075), 0.019, 0, B.alloy, true));      // inner tubes (USD fork)
    fr.add(beam(along(0.28, sx * 0.075), along(0.66, sx * 0.075), 0.027, 0, B.gold, true));      // gold outer tubes
    fr.add(beam(along(0.04, sx * 0.075), along(-0.02, sx * 0.075).map((v, i) => i === 2 ? v + 0.05 : v), 0.02, 0.05, B.black)); // axle lugs
    // clip-ons under the top yoke, sweeping out, back and down; rubber grips
    const c0 = along(0.6, sx * 0.075), c1 = [sx * 0.24, c0[1] - 0.03, c0[2] - 0.07], c2 = [sx * 0.33, c0[1] - 0.045, c0[2] - 0.1];
    fr.add(beam(c0, c1, 0.016, 0, B.black, true));
    fr.add(beam(c1, c2, 0.02, 0, B.rubber, true));
    fr.add(box(0.03, 0.035, 0.05, B.black, sx * 0.19, c0[1] - 0.005, c0[2] - 0.04));            // switch gear
  }
  fr.add(box(0.2, 0.025, 0.1, B.alloy, 0, along(0.66)[1], along(0.66)[2] - 0.02));                 // top yoke
  fr.add(box(0.2, 0.03, 0.08, B.black, 0, along(0.45)[1], along(0.45)[2] - 0.02));               // bottom yoke
  const cal = box(0.04, 0.1, 0.05, B.gold, 0.11, 0.06, -0.12); cal.rotation.x = 0.6; fr.add(cal); // front caliper (left)
  const fender = mesh(arcPanel(RF + 0.022, RF + 0.058, Math.PI * 0.27, Math.PI * 0.76, 0.12), paint); fr.add(fender);

  // ---- frame, swingarm, chain, engine
  const pivotZ = 0.56, pivotY = 0.45;
  for (const sx of [-1, 1]) {
    e.add(beam([sx * 0.13, 0.86, 1.04], [sx * 0.155, pivotY + 0.08, pivotZ + 0.02], 0.04, 0.11, B.alloy));        // Deltabox spar
    e.add(beam([sx * 0.15, pivotY + 0.12, pivotZ + 0.04], [sx * 0.15, pivotY - 0.1, pivotZ - 0.02], 0.035, 0.1, B.alloy)); // pivot plate
    // swingarm: deep at the pivot, slim at the axle
    const arm = sidePanel([[pivotZ + 0.03, pivotY + 0.05], [0.04, RR + 0.04], [-0.04, RR + 0.03], [-0.04, RR - 0.03], [0.04, RR - 0.035], [pivotZ, pivotY - 0.07]], () => 0.035, 0.2);
    add(arm, B.alloy, sx * 0.105, 0, 0);
    e.add(beam([sx * 0.13, 0.62, 0.55], [sx * 0.08, 0.84, -0.12], 0.025, 0.025, B.black));                        // subframe
  }
  e.add(mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.008, 28).rotateZ(Math.PI / 2), B.engine, 0.125, RR, 0));      // rear sprocket
  e.add(beam([0.125, RR + 0.1, 0], [0.125, pivotY + 0.0, pivotZ + 0.06], 0.012, 0.012, B.engine));              // chain
  e.add(beam([0.125, RR - 0.1, 0], [0.125, pivotY - 0.08, pivotZ + 0.06], 0.012, 0.012, B.engine));
  e.add(beam([0.135, RR + 0.13, 0.05], [0.135, pivotY + 0.05, pivotZ - 0.06], 0.006, 0.04, B.black));          // chain guard
  const rcal = box(0.035, 0.07, 0.06, B.black, -0.095, RR - 0.06, -0.07); rcal.rotation.x = -0.5; e.add(rcal);    // rear caliper (right)
  // engine: crankcase, forward-leaning cylinder, clutch / generator covers
  add(sidePanel([[0.98, 0.5], [0.98, 0.32], [0.86, 0.24], [0.62, 0.25], [0.56, 0.34], [0.6, 0.52], [0.8, 0.58]], () => 0.28, 0.2), B.engine);
  add(sidePanel([[0.92, 0.5], [1.06, 0.72], [0.94, 0.78], [0.8, 0.56]], () => 0.22, 0.2), B.engine);
  add(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 20).rotateZ(Math.PI / 2), B.alloy, -0.15, 0.36, 0.72);      // clutch cover (right)
  add(new THREE.CylinderGeometry(0.075, 0.075, 0.03, 20).rotateZ(Math.PI / 2), B.engine, 0.15, 0.37, 0.76);      // generator cover (left)
  put(box(0.3, 0.2, 0.05, B.black, 0, 0.6, 1.1)).rotation.x = -0.35;                                               // radiator
  // exhaust: the header under the engine, a short upswept muffler on the right with a silver end cap
  e.add(beam([-0.04, 0.5, 1.02], [-0.06, 0.24, 0.95], 0.022, 0, B.muffler, true));
  e.add(beam([-0.06, 0.24, 0.95], [-0.1, 0.21, 0.6], 0.022, 0, B.muffler, true));
  e.add(beam([-0.1, 0.21, 0.6], [-0.15, 0.26, 0.5], 0.025, 0, B.muffler, true));
  const mA = [-0.17, 0.28, 0.5], mB = [-0.18, 0.43, 0.2];
  e.add(beam(mA, mB, 0.07, 0, B.muffler, true));
  e.add(beam([-0.235, 0.31, 0.45], [-0.235, 0.43, 0.24], 0.012, 0.1, B.alloy));                                   // heat shield
  e.add(beam([mB[0], mB[1] - 0.008, mB[2] + 0.025], [mB[0], mB[1] + 0.014, mB[2] - 0.035], 0.072, 0, B.disc, true)); // end cap
  // rear sets: rider and pillion pegs on alloy hangers
  for (const sx of [-1, 1]) {
    e.add(beam([sx * 0.16, 0.5, 0.5], [sx * 0.17, 0.36, 0.4], 0.025, 0.07, B.alloy));
    e.add(beam([sx * 0.16, 0.37, 0.4], [sx * 0.24, 0.37, 0.4], 0.013, 0, B.rubber, true));
    e.add(beam([sx * 0.12, 0.62, 0.3], [sx * 0.15, 0.48, 0.14], 0.02, 0.05, B.black));
    e.add(beam([sx * 0.15, 0.48, 0.14], [sx * 0.22, 0.48, 0.14], 0.011, 0, B.rubber, true));
  }

  // ---- bodywork
  // nose cowl: sharp beak, the headlights in its face, wide at the back where it meets the tank
  add(sidePanel([
    [1.56, 0.8], [1.47, 0.885, true], [1.34, 0.935, 'c'], [1.18, 0.965, 'c'], [1.07, 0.95], [1.04, 0.84], [1.12, 0.74],
    [1.3, 0.7], [1.46, 0.71, true], [1.54, 0.75, 'c'],
  ], (z, y) => lerp(0.44, 0.17, (z - 1.18) / 0.37) * (y > 0.9 ? 1 - (y - 0.9) * 3 : 1)), paint);
  // side fairings: from under the eyes back over the radiator and the front of the engine
  add(sidePanel([
    [1.46, 0.74], [1.06, 0.9], [0.95, 0.82], [0.88, 0.68], [0.86, 0.5], [0.9, 0.34], [0.96, 0.3],
    ...[170, 150, 125, 100, 78].map((a, k) => [wb + 0.37 * Math.cos(a * Math.PI / 180), RF + 0.37 * Math.sin(a * Math.PI / 180), k === 0 ? true : 'c']),
  ], (z, y) => lerp(0.3, 0.42, (y - 0.3) / 0.25) * lerp(1, 0.6, (z - 1.2) / 0.26)), paint);
  // a black lower cowl and belly pan under the engine
  add(sidePanel([[1.0, 0.32], [0.9, 0.38], [0.8, 0.33], [0.62, 0.22], [0.7, 0.2], [0.94, 0.22]], () => 0.3), B.matte);
  // the centre air intake and the two LED eyes either side of it (and the position-light strips over them)
  put(box(0.06, 0.05, 0.03, B.intake, 0, 0.765, 1.535));
  for (const sx of [-1, 1]) {
    const eye = box(0.085, 0.032, 0.02, mats.head, sx * 0.07, 0.8, 1.505); eye.rotation.set(-0.35, -sx * 0.62, sx * 0.18); e.add(eye);
    const drl = box(0.1, 0.01, 0.02, mats.head, sx * 0.085, 0.832, 1.475); drl.rotation.set(-0.5, -sx * 0.62, sx * 0.25); e.add(drl);
    const ind = box(0.05, 0.022, 0.03, sx > 0 ? mats.indL : mats.indR, sx * 0.205, 0.75, 1.33); ind.rotation.y = sx * 0.5; e.add(ind);
  }
  // screen
  add(sidePanel([[1.36, 0.93], [1.25, 1.06, true], [1.17, 1.12, 'c'], [1.15, 1.115], [1.32, 0.925]], (z, y) => lerp(0.3, 0.2, (y - 0.93) / 0.19), 0.15), M.screen);
  // tank: tall at the front, knee cut-outs where it narrows into the seat
  add(sidePanel([
    [1.03, 0.9], [1.0, 0.985, true], [0.9, 1.03, 'c'], [0.76, 1.01, 'c'], [0.62, 0.92, 'c'], [0.57, 0.86], [0.6, 0.78], [0.86, 0.76], [1.0, 0.83],
  ], (z, y) => lerp(0.31, 0.44, (z - 0.6) / 0.3) * (y > 0.97 ? 1 - (y - 0.97) * 4 : 1)), paint);
  put(box(0.09, 0.012, 0.11, B.alloy, 0, 1.03, 0.9)).rotation.x = 0.1;                                            // filler cap
  // split seat: the rider low, the pillion pad stepped up
  add(sidePanel([[0.62, 0.875], [0.5, 0.85, true], [0.32, 0.84, 'c'], [0.2, 0.855], [0.18, 0.8], [0.6, 0.79]], (z) => lerp(0.3, 0.22, (z - 0.4) / 0.22)), M.seat);
  add(sidePanel([[0.17, 0.895], [-0.08, 0.935], [-0.1, 0.9], [0.16, 0.86]], (z) => lerp(0.2, 0.15, -z / 0.1)), M.seat);
  // upswept tail with side panels down to the subframe, pointed at the back
  add(sidePanel([
    [0.62, 0.8], [0.2, 0.83], [0.17, 0.88], [-0.1, 0.915], [-0.3, 0.99], [-0.32, 0.965], [-0.18, 0.89, true], [0.08, 0.76, 'c'], [0.38, 0.7, 'c'], [0.56, 0.7],
  ], (z) => lerp(0.08, 0.32, (z + 0.32) / 0.7)), paint);
  add(sidePanel([[0.4, 0.71], [0.08, 0.765], [-0.18, 0.885], [-0.2, 0.87], [0.06, 0.74], [0.4, 0.68]], (z) => lerp(0.07, 0.3, (z + 0.2) / 0.6)), B.matte);  // black under-tail
  const tl = box(0.13, 0.03, 0.05, mats.tail, 0, 0.955, -0.29); tl.rotation.x = -0.4; e.add(tl);                 // LED tail light
  // hugger over the rear tyre and the licence-plate holder hanging from the tail
  const hug = mesh(arcPanel(RR + 0.02, RR + 0.04, Math.PI * 0.32, Math.PI * 0.62, 0.15), B.matte, 0, RR, 0); e.add(hug);
  e.add(beam([0, 0.82, -0.12], [0, 0.66, -0.33], 0.12, 0.012, B.matte));
  const plate = box(0.2, 0.12, 0.008, std(0xf4f4ef, 0.5), 0, 0.6, -0.355); plate.rotation.x = 0.25; e.add(plate);
  for (const sx of [-1, 1]) {
    e.add(beam([sx * 0.05, 0.72, -0.26], [sx * 0.13, 0.73, -0.28], 0.008, 0, B.black, true));
    e.add(box(0.045, 0.025, 0.05, sx > 0 ? mats.indL : mats.indR, sx * 0.145, 0.73, -0.285));
  }
  // mirrors on stalks from the fairing, beside the screen
  const mirrorGlasses = [];
  for (const sx of [-1, 1]) {
    e.add(beam([sx * 0.17, 0.95, 1.24], [sx * 0.29, 1.02, 1.2], 0.012, 0, B.black, true));
    e.add(mesh(new THREE.SphereGeometry(0.06, 14, 8).scale(1.15, 0.6, 0.45), B.black, sx * 0.315, 1.03, 1.2));
    const gl = mirrorGlass(0.11, 0.055, sx * 0.315, 1.03, 1.17, sx * 0.1); e.add(gl); mirrorGlasses.push(gl);
  }
  // the LCD cluster behind the screen
  const [gc, gx] = makeCanvas(512, 256);
  const gt = canvasTexture(gc, { repeat: false });
  const glow = new THREE.MeshStandardMaterial({ map: gt, emissive: 0xffffff, emissiveMap: gt, emissiveIntensity: 0.3, roughness: 0.5 });
  // (the housing leans forward at the top so its face, and the screen on it, look up and back at the rider)
  // (just under the screen, where the rider sees it below the road ahead)
  put(box(0.22, 0.12, 0.05, M.dash, 0, 1.025, 1.2)).rotation.x = 0.45;
  const lcd = mesh(new THREE.PlaneGeometry(0.19, 0.095), glow, 0, 1.0372, 1.1748, false); lcd.rotation.set(-0.45, Math.PI, 0, 'YXZ'); e.add(lcd);

  // ---- the rider, tucked in: hips on the seat, knees on the tank, feet on the pegs, hands on the clip-ons
  const grip = (sx) => [sx * 0.3, RF + along(0.6)[1] - 0.04, wb + along(0.6)[2] - 0.09];   // (the fork group is level when straight)
  const hip = [0, 0.93, 0.32], sh = [0, 1.24, 0.71];
  e.add(beam(hip, sh, 0.16, 0, M.jacket, true));                                                                 // torso
  e.add(mesh(new THREE.SphereGeometry(0.135, 14, 10).scale(1.05, 0.7, 1.1), M.jeans, 0, 0.92, 0.3));              // seat
  e.add(beam([0, 1.27, 0.74], [0, 1.33, 0.8], 0.05, 0, M.jacket, true));                                        // neck
  const helmet = mesh(new THREE.SphereGeometry(0.145, 22, 16).scale(1, 1, 1.12), paint, 0, 1.39, 0.83); e.add(helmet);
  const visor = mesh(new THREE.SphereGeometry(0.148, 22, 10, Math.PI / 2 - 0.9, 1.8, 1.25, 0.6).scale(1, 1, 1.12), M.visor, 0, 1.39, 0.83); e.add(visor);
  for (const sx of [-1, 1]) {
    const shoulder = [sx * 0.19, 1.22, 0.7], elbow = [sx * 0.27, 1.04, 0.86], hand = grip(sx);
    e.add(beam(shoulder, elbow, 0.055, 0, M.jacket, true));
    e.add(beam(elbow, hand, 0.045, 0, M.jacket, true));
    e.add(mesh(new THREE.SphereGeometry(0.04, 10, 8), B.black, ...hand));                                        // glove
    const knee = [sx * 0.2, 0.8, 0.72], ankle = [sx * 0.19, 0.42, 0.38];
    e.add(beam([sx * 0.11, 0.93, 0.32], knee, 0.068, 0, M.jeans, true));
    e.add(beam(knee, ankle, 0.058, 0, M.jeans, true));
    e.add(box(0.08, 0.1, 0.25, B.black, sx * 0.2, 0.39, 0.43));                                                  // boot on the peg
  }
  const v = { root, pivot, body, exterior, wheels, mats, spec, type: 'bike', personal: true, mirrorGlass: mirrorGlasses, doorLeaves: null,
    cabinLed: glow, dashLight: { intensity: 0 }, gauge: { canvas: gc, ctx: gx, tex: gt }, drawGauges: drawBikeGauges };
  // the rider's eye, inside the helmet (its inside is not drawn)
  v.driver = new THREE.Vector3(0, 1.4, 0.88);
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
