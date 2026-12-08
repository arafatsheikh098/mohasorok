import { SAVE } from './saves.js';
import * as THREE from 'three';
import '@fontsource/noto-sans-bengali/400.css';
import '@fontsource/noto-sans-bengali/700.css';
import { TouchControls, IS_TOUCH, IS_PHONE } from './touch.js';
import { Route } from './route.js';
import { ROAD, CHUNK, VIEW_CHUNKS, QUALITY, SPEED_LIMIT, PAX_OVERSPEED, TOLL_FEE, DIESEL_PRICE, TANK_LITRES, START_FUEL, BUS_KM_PER_LITRE, REAL_ROUTE_KM } from './config.js';
import { initFacilities } from './world/facilities.js';
import { Network } from './net.js';
import { Stream, disposeTree } from './world/stream.js';
import { NetRoads } from './world/netroads.js';
import { icMovePath } from './world/interchange.js';
import { initJunctions, junctionChunk } from './world/junction.js';
import { ferryChunk } from './world/ferry.js';
import { buildAICams } from './world/aicams.js';
import { Mirrors } from './mirrors.js';
import { resolveImpulse, obbOverlap } from './collide.js';
import { loadCustomSkins, openSkinEditor, deleteSkin } from './skins.js';
import { setMaxAnisotropy, makeCanvas, toBn } from './textures.js';
import { SkySystem, TIMES, TIME_ORDER } from './world/sky.js';
import { REST_MINUTES, LOW_MEM } from './config.js';
const presetMinutes = (k) => { const [h, m] = TIMES[k].clock.split(':').map(Number); return h * 60 + m; };
import { initRoad, roadChunk, streetGlowMat } from './world/road.js';
import { initScenery } from './world/scenery.js';
import { OPERATORS, paintSide } from './operators.js';
import { BUS_TYPES, buildBus, setBusLights, drawGauges } from './busModel.js';
import { PERSONAL, isPersonal, buildPersonal, paintsFor } from './personal.js';
import { BusPhysics } from './physics.js';
import { Traffic } from './traffic.js';
import { CameraRig, CAM_MODES } from './camera.js';
import { HUD } from './hud.js';
import { GameAudio } from './audio.js';
import { voice } from './voice.js';
import { MusicPlayer, fmtSize, parseYouTube } from './music.js';
import { Input } from './input.js';
import { Passengers } from './passengers.js';
import { Weather } from './world/weather.js';
import { Police } from './world/police.js';
import { career, BUS_PRICES, REAL_PRICE, taka, fmtDuration, feedbackURL } from './career.js';
import { initTripMenu } from './tripmenu.js';
import { BigMap } from './bigmap.js';
import { SERVICES } from './data/services.js';
import { setBusRouteBoard } from './busModel.js';
import { Race } from './race.js';
import { initRaceUI, fmtRace } from './raceui.js';
import { GhostCar, ghostKey } from './ghostcar.js';
import { BOARD_URL, CLASSES, getBoard, postTime, boardRows, playerName, dmgPenalty, scoreLine } from './leaderboard.js';

const $ = (id) => document.getElementById(id);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

class Chunks {
  constructor() { this.list = []; }
  // tag: the stream block the object belongs to (dropped with it), or undefined for the whole trip
  register(obj, s, r, tag) { this.list.push({ obj, s, r, tag }); }
  drop(tag) { this.list = this.list.filter((c) => c.tag !== tag); }
  retag(from, to) { for (const c of this.list) if (c.tag === from) c.tag = to; }
  clear() { this.list = []; }
  update(s) {
    const R = VIEW_CHUNKS * CHUNK;
    for (const c of this.list) c.obj.visible = Math.abs(c.s - s) < R + c.r;
  }
}

// ---------- renderer ----------
const canvas = $('view');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
} catch (e) {
  document.getElementById('nogl').style.display = 'flex';
  document.getElementById('loading').style.display = 'none';
  throw e;
}
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;   // keeps liveries bright and saturated (ACES greyed them)
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
setMaxAnisotropy(Math.min(16, renderer.capabilities.getMaxAnisotropy()));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.15, 9000);

// settings persist between visits; phones start lighter
const SAVED = (() => { try { return JSON.parse(localStorage.getItem(SAVE('settings')) || '{}'); } catch { return {}; } })();
// v2: phones used to be saved as 'low' automatically; forget that unless the player picked it
if (SAVED.v !== 2 && !SAVED.qualityManual) delete SAVED.quality;
// a computer with little memory starts on Low (smaller shadow map, fewer trees) unless the player picked a level
if (LOW_MEM && !SAVED.qualityManual) delete SAVED.quality;
const settings = {
  op: OPERATORS[0], type: 'ak1j', time: 'morning', dir: 'ctg',
  traffic: IS_PHONE ? 26 : 38, quality: LOW_MEM ? 'low' : IS_TOUCH ? 'medium' : 'high', qualityManual: false,
  ...SAVED, opId: SAVED.opId,
};
settings.op = OPERATORS.find((o) => o.id === settings.opId) || OPERATORS[0];
// the trip: any zilla to any zilla (older saves only knew Dhaka ⇄ Chattogram)
if (!settings.trip?.from || !settings.trip?.to) settings.trip = settings.dir === 'dhk' ? { from: 'Chattogram', to: 'Dhaka' } : { from: 'Dhaka', to: 'Chattogram' };
if (settings.trip.from === '@here' && !settings.at?.road) settings.trip.from = settings.at?.zilla || 'Dhaka';
settings.seats = settings.seats || {};
settings.type = career.ownedType(settings.type);     // career: only buses the company owns can be driven
// the vehicle: 'bus' (passengers, fares, the company), or your own 'car', 'suv' or 'bike' (src/personal.js)
if (!isPersonal(settings.vehicle)) settings.vehicle = 'bus';
settings.paints = settings.paints || {};
const onBus = () => settings.vehicle === 'bus';
const vspec = () => player.bus?.spec || {};
const paintOf = (k = settings.vehicle) => { const p = paintsFor(k); return p[Math.min(p.length - 1, settings.paints[k] || 0)][1]; };
// fuel, tank and tolls follow the vehicle (a car: octane at ৳135, a bike's 11 L tank, a car's toll a quarter of a bus's)
const OCTANE_PRICE = 135;
const tankL = () => vspec().tank || TANK_LITRES;
const kmPerL = () => vspec().kmpl || BUS_KM_PER_LITRE;
const fuelPrice = () => (vspec().fuelName === 'octane' ? OCTANE_PRICE : DIESEL_PRICE);
const fuelName = () => vspec().fuelName || 'diesel';
const tollOf = (g) => { const f = g.fee || TOLL_FEE, k = vspec().tollK; return k ? Math.max(20, Math.round((f * k) / 10) * 10) : f; };
function saveSettings() {
  const { type, time, traffic, quality, qualityManual, trip, mode, seats, at, speedCode, vehicle, paints, ghost } = settings;
  try { localStorage.setItem(SAVE('settings'), JSON.stringify({ v: 2, type, time, traffic, quality, qualityManual, trip, mode, seats, at, speedCode, vehicle, paints, ghost, opId: settings.op.id })); } catch { /* private mode */ }
}
let route, chunks, sky, road, scenery, hud, traffic, rig, facilities, mirrors, aicams;   // eslint-disable-line prefer-const
let net, stream, corridorRoot, tripMenu, netRoads;   // the road network, the world streamer, and the per-trip objects (src/world/stream.js)
let passengers;   // bus counters, boarding / alighting (src/passengers.js)
let weather;      // rain, fog, wet road, wipers (src/world/weather.js)
let police;       // highway police checkpoints + jam warnings (src/world/police.js)
const audio = new GameAudio();
const music = new MusicPlayer();
const input = new Input();
const touch = new TouchControls(input);
let state = 'loading';

// racing with friends (src/race.js): the room, and whether this drive is the race (not a solo practice trip)
const race = new Race(scene);
let raceUI = null, raceRun = false;
// ⚡ an Unlimited race (the host's room mode): no limiter, no speed limits or fines, light traffic
let unlimitedRun = false;
// 🚌🚌 a convoy (the room's mode): the race machinery (same start, shared traffic, friends on the map), but a normal
// trip with passengers and fares, and nobody wins
let convoyRun = false;
// 👻 your best solo run on this route, driving it again (src/ghostcar.js)
const ghostCar = new GhostCar(scene);
const raceMe = () => onBus()
  ? { name: localStorage.getItem(SAVE('name')) || 'Driver', op: settings.op.id, opName: settings.op.en, type: settings.type }
  // a car or a bike: its paint goes in `op` (friends see your colour)
  : { name: localStorage.getItem(SAVE('name')) || 'Driver', op: `#${paintOf().toString(16).padStart(6, '0')}`, opName: PERSONAL[settings.vehicle].name, type: settings.vehicle };
const player = {
  bus: null, phys: null, s: 0, d: 0, hint: -1, len: 12, wid: 2.5, v: 0,
  lights: false, indL: false, indR: false, hazard: false, blinkT: 0, blink: false,
  elapsed: 0, fines: 0, damage: 0, crashes: 0, rating: 5, crashCool: 0, complainCool: 0,
  lastPlace: null, lastBridge: null, lastS: 0, spot: null, fogSpot: null, high: false, fog: false,
  side: -1, vs: 0, heading: 1, fuel: TANK_LITRES * START_FUEL, fuelCost: 0, tollCost: 0, tollWait: 0, refuelling: false,
  indArmed: false, indCancelT: 0, promptCool: 0, fuelWarn: 0,
};

// graphics level while driving (I key, the 🖥 button, the GFX button on phones): High → Medium → Low → High.
// Picking one is the player's choice: the game stops lowering it on its own.
const GFX_NAME = { high: 'High', medium: 'Medium', low: 'Low' };
function cycleGraphics() {
  const order = ['high', 'medium', 'low'];
  settings.quality = order[(order.indexOf(settings.quality) + 1) % order.length];
  settings.qualityManual = true;
  // (the player's own choice: whatever the automatic easing had taken away comes back first)
  undoPerfSteps();
  applyQuality();
  saveSettings();
  gfxLabel();
  // (the menu's Graphics buttons show the same choice)
  document.querySelectorAll('#quality button').forEach((b) => b.classList.toggle('sel', b.dataset.v === settings.quality));
  hud?.toast(`🖥 Graphics: <b>${GFX_NAME[settings.quality]}</b> (I) — kept as you set it`, '', 2200);
}
function gfxLabel() { const b = document.getElementById('gfx-btn'); if (b) b.textContent = `🖥 ${GFX_NAME[settings.quality] || 'High'}`; }

function applyQuality() {
  const q = QUALITY[settings.quality];
  renderer.setPixelRatio(Math.min(devicePixelRatio, IS_TOUCH ? q.touchPR : q.pixelRatio));
  renderer.setSize(innerWidth, innerHeight);
  if (sky.sun.shadow.mapSize.x !== q.shadow) {
    sky.sun.shadow.mapSize.set(q.shadow, q.shadow);
    sky.sun.shadow.map?.dispose();
    sky.sun.shadow.map = null;
  }
}

// starting time (menu, T key); after that the clock runs while you drive and the sky follows it
function setTime(key) {
  settings.time = key;
  player.clockMin = presetMinutes(key);
  sky.set(key);
  applyNight(true);
}
// street lights and headlights follow dusk and dawn
function applyNight(force = false) {
  const night = sky.night, dim = sky.hour > 17.4 || sky.hour < 6.4;
  if (!force && night === player.wasNight && dim === player.wasDim) return;
  streetGlowMat.emissiveIntensity = night ? 4 : 0;
  if (force || dim !== player.wasDim) {
    player.lights = dim;
    if (!force && state === 'drive') hud.toast(dim ? (sky.hour > 12 ? '🌇 Getting dark — headlights on' : '🌌 Before sunrise — headlights on') : '🌅 Morning — headlights off', '', 2500);
  }
  player.wasNight = night; player.wasDim = dim;
}
// headlight beams: dipped, or the upper dipper (brighter, longer, aimed further up the road); fog lamps low and wide
function beams() {
  const { spot, fogSpot } = player, hi = player.lights && player.high;
  spot.intensity = player.lights ? (hi ? 520 : 260) : 0;
  spot.distance = hi ? 320 : 160;
  spot.angle = hi ? 0.42 : 0.5;
  spot.target.position.z = player.bus.spec.front + (hi ? 90 : 35);
  spot.target.position.y = hi ? 1.2 : 0;
  if (fogSpot) fogSpot.intensity = player.fog ? 140 : 0;
}
const clockText = (mins) => `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(Math.floor(mins % 60)).padStart(2, '0')}`;

function createPlayerBus() {
  if (player.bus) scene.remove(player.bus.root);
  const bus = onBus() ? buildBus(settings.type, settings.op, { interior: true, texScale: 1, seed: 7 }) : buildPersonal(settings.vehicle, paintOf(), { own: true });
  scene.add(bus.root);
  renderer.localClippingEnabled = !!bus.clipUpdate;
  // headlight beam
  const spot = new THREE.SpotLight(0xfff1d6, 0, 160, 0.5, 0.55, 1.25);
  spot.position.set(0, bus.personal ? bus.spec.lampY : bus.spec.floor + 0.9, bus.spec.front + 0.2);
  spot.target.position.set(0, 0, bus.spec.front + 35);
  bus.body.add(spot, spot.target);
  player.spot = spot;
  // fog lamps: a low, wide, warm beam that lights the road just ahead and the verges (cuts under fog)
  const fogSpot = new THREE.SpotLight(0xffd27a, 0, 45, 1.0, 0.7, 1.4);
  fogSpot.position.set(0, bus.spec.floor + 0.2, bus.spec.front + 0.2);
  fogSpot.target.position.set(0, 0, bus.spec.front + 14);
  bus.body.add(fogSpot, fogSpot.target);
  player.fogSpot = fogSpot;
  player.bus = bus;
  player.phys = new BusPhysics(bus.spec);
  // the Sakura Non-AC with the speed code: a tuned engine and the limiter at 160 km/h (the normal limit is 140)
  if (speedUnlocked()) { player.phys.governor = 160 / 3.6; player.phys.torqueScale *= 1.5; }
  player.len = bus.spec.L;
  // the camera, the engine sound and the dials follow the vehicle
  if (rig) { rig.dist = bus.spec.cam?.dist ?? 19; rig.headPitch = bus.spec.headPitch ?? -0.04; }
  audio.setEngine(bus.spec.sound || 'bus');
  player.wid = bus.spec.W;
  if (mirrors) mirrors.attach(bus);
  playerBoard();
  resetPlayer(...startPoint());
  if (race.inRoom) race.hello(raceMe());       // friends see the new bus / livery
}

// ---------- speed code: only for the Sakura AK1J Non-AC. Any code can be typed; only the right one works ----------
const SPEED_CODE = '0987';
function speedCodeApplies() { return onBus() && settings.op?.id === 'sakura' && settings.type === 'local'; }
function speedUnlocked() { return speedCodeApplies() && settings.speedCode === SPEED_CODE; }
function renderSpeedCode() {
  const row = $('speed-code'), inp = $('speed-code-in'), msg = $('speed-code-msg');
  if (!row) return;
  row.style.display = speedCodeApplies() ? '' : 'none';
  if (document.activeElement !== inp) inp.value = settings.speedCode || '';
  const code = (settings.speedCode || '').trim();
  msg.className = speedUnlocked() ? 'ok' : '';
  msg.textContent = speedUnlocked() ? '✓ unlocked — top speed 160 km/h' : code ? 'no effect — top speed stays normal' : 'normal top speed';
}
function initSpeedCode() {
  const inp = $('speed-code-in');
  if (!inp) return;
  // typing a code must not drive the game (M, Z, … are game keys)
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') inp.blur(); });
  inp.addEventListener('keyup', (e) => e.stopPropagation());
  inp.addEventListener('input', () => {
    const was = speedUnlocked();
    settings.speedCode = inp.value.trim();
    saveSettings();
    if (speedUnlocked() !== was) createPlayerBus();
    renderSpeedCode();
  });
  renderSpeedCode();
}

function resetPlayer(s, d) {
  const { phys, bus } = player;
  const yaw = route.yawAt(s) + (d > 0 ? Math.PI : 0);
  const c = route.pointAt(s, d);
  phys.place(new THREE.Vector3(c.x - Math.sin(yaw) * bus.spec.center, 0, c.z - Math.cos(yaw) * bus.spec.center), yaw);
  player.s = s; player.d = d; player.hint = -1; player.lastS = s;
  player.side = d > 0 ? 1 : -1; player.heading = d > 0 ? -1 : 1;
  placeBusModel(0);
}

// trip start: parked in a bay of the origin terminal, nose towards the exit gate
// (the trip corridor always runs from the origin at s = 0 to the destination)
function startPoint() {
  const t = route.terminals.find((x) => x.end === 0);
  if (!t) return [20, ROAD.laneCenters[0]];
  // a race: the starting grid, two buses side by side in the first row of the yard, one row behind another
  if (raceRun) {
    const k = race.slot(), Ly = Math.abs(t.s1 - t.s0);
    return [t.closed + t.dir * Math.min(22 + Math.floor(k / 2) * 15, Ly - 30), t.side * (ROAD.half + (k % 2 ? 14.5 : 8.5))];
  }
  return [t.bay.s, t.bay.d];
}
// the terminal the trip ends at
function destTerminal() {
  if (settings.mode === 'free') return null;
  const goals = net.zillas.get(settings.trip.to)?.terminals || [];
  return route.terminals.find((x) => x.end === 1 && goals.includes(x.node));
}
// real km still to drive to the trip's destination. After a wrong turn the road you are on does not lead there:
// then it is the way back to the best junction on this road, plus the way on from that junction.
// (route._back: every node of the corridor with its km along it and the km from there to the destination)
function tripLeft() {
  if (!route) return 0;
  if (settings.mode === 'free' || destTerminal()) return Math.max(0, route.totalKm - route.realKm(player.s));
  const goals = net.zillas.get(settings.trip.to)?.terminals || [];
  if (!route._back) {
    route._back = [];
    // (k: the corridor's segment that starts at the node, i.e. route.path.slice(0, k) are the roads up to it)
    const pts = route.segs.map((g, k) => [g.from, g.km0, k]);
    pts.push([route.segs[route.segs.length - 1].to, route.totalKm, route.segs.length]);
    for (const [node, km, k] of pts) { const p = net.path(node, goals); if (p) route._back.push({ node, km, k, rest: net.pathKm(p) }); }
  }
  const here = route.realKm(player.s);
  let best = Infinity;
  route._via = null;
  for (const b of route._back) { const v = Math.abs(here - b.km) + b.rest; if (v < best) { best = v; route._via = b; } }
  return Number.isFinite(best) ? best : 0;
}
// a trip on a road that does not go to the destination: say so now and then, and plainly where the road ends
function wrongRoadHint(dt) {
  if (settings.mode === 'free' || destTerminal() || !route._back) { player.wrongT = 0; return; }
  const left = tripLeft(), via = route._via && net.nodes[route._via.node];
  const atEnd = player.side < 0 && player.s > route.length - 300;
  player.wrongT = (player.wrongT || 0) - dt;
  if (player.wrongT > 0 && !(atEnd && !player.wrongEnd)) return;
  player.wrongT = 25;
  if (atEnd) player.wrongEnd = true;
  const to = net.zillas.get(settings.trip.to), where = via ? ` via <b>${via.en.split(' (')[0]}</b>` : '';
  hud.toast(atEnd
    ? `🚧 <span class="bn">রাস্তা শেষ</span> — this road does not go to <b>${to?.en}</b>. Turn around: <b>${left.toFixed(0)} km</b> to go${where}`
    : `⚠️ <span class="bn">ভুল রাস্তা</span> — this road does not go to <b>${to?.en}</b>. Turn around: <b>${left.toFixed(0)} km</b> to go${where}`, 'bad', 6000);
}

// the roads of the chosen trip
function tripPath() {
  // the bus was left out on the road: the trip starts right there
  if (settings.trip.from === '@here') {
    const p = settings.at?.road && net.pathFromRoad(settings.at, settings.mode === 'free' ? null : settings.trip.to);
    if (p) return p;
    settings.trip.from = settings.at?.near || 'Dhaka';
  }
  if (settings.mode === 'free') {
    // free drive: out of the start zilla's terminal, then straight on
    const z = net.zillas.get(settings.trip.from) || net.zillas.get('Dhaka');
    const t = z.terminals[0], link = net.adj.get(t)[0];
    const first = { road: link.road, rev: link.rev };
    return [first, ...net.straightOn(link.to, first, 160)];
  }
  return net.trip(settings.trip.from, settings.trip.to) || net.trip('Dhaka', 'Chattogram');
}
// the key the career keeps the fastest time under ('ctg' / 'dhk' for the original N1 trips)
function tripKey() {
  const { to } = settings.trip, from = settings.trip.from === '@here' ? settings.at?.near || 'road' : settings.trip.from;
  return from === 'Dhaka' && to === 'Chattogram' ? 'ctg' : from === 'Chattogram' && to === 'Dhaka' ? 'dhk' : `${from}>${to}`;
}

// (Re)build everything that belongs to one trip corridor: the route itself, the world streamer, and the
// trip's eager objects (cameras, police, counters, HUD). Shared materials survive; trip objects are disposed.
function buildWorld(path) {
  stream?.disposeAll();
  if (corridorRoot) { scene.remove(corridorRoot); disposeTree(corridorRoot); }
  corridorRoot = new THREE.Group();
  corridorRoot.name = 'corridor';
  scene.add(corridorRoot);
  tripRoot = null;
  chunks.clear();
  route = new Route(net, path);
  initJunctions(route, net);
  // every other road near the bus, whether the trip uses it or not
  netRoads ||= new NetRoads(net, scene);
  netRoads.setRoute(route);
  road = initRoad(route);
  scenery = initScenery(route, scene, { treeDensity: (QUALITY[settings.quality] || QUALITY.high).treeDensity }, road.water);
  facilities = initFacilities(route);
  hud = new HUD(route, road.water);
  hud.free = settings.mode === 'free';
  hud.dest = settings.mode === 'free' ? null : net.zillas.get(settings.trip.to)?.bn;     // (even after a wrong turn)
  passengers = new Passengers({ route, scene: corridorRoot, chunks, hud, player, free: settings.mode === 'free' });
  passengers.onBreak = onRestBreak;
  $('restfast').style.display = 'none';
  $('restfast').onclick = (e) => { e.stopPropagation(); passengers?.fastBreak(); $('restfast').style.display = 'none'; };
  buildTripObjects();
  stream = new Stream({ route, scene, chunks, obstacles: facilities.obstacles, gates: facilities.gates,
    jobs: [roadChunk, junctionChunk, ferryChunk, scenery.chunk, facilities.chunk, (r, ctx) => passengers.chunk(r, ctx)] });
  if (weather) { weather.setRoute(route); weather.hud = hud; }
  if (rig) rig.route = route;
  if (traffic) { traffic.setRoute(route, facilities.gates); linkTraffic(); }
}
// what the AI traffic needs to know about the trip: the bus services and the counters they stop at
function linkTraffic() {
  traffic.svc = net.services(SERVICES);
  traffic.counters = passengers.counters;
  traffic.places = null;
}
// the player's own route placard
function playerBoard() {
  if (!player.bus) return;
  const A = net.zillas.get(settings.trip.from), B = net.zillas.get(settings.trip.to);
  setBusRouteBoard(player.bus, settings.mode === 'free' || !A || !B ? null : { bn: `${A.bn} ⇄ ${B.bn}`, en: `${A.en} – ${B.en}` });
}
// the trip's AI cameras and police checkpoints (made again whenever the corridor changes)
let tripRoot = null;
function buildTripObjects() {
  if (tripRoot) { corridorRoot.remove(tripRoot); disposeTree(tripRoot); }
  chunks.drop(undefined);
  // police obstacles: drop the old ones (they are tagged), the new checkpoints add theirs
  for (let i = facilities.obstacles.length - 1; i >= 0; i--) if (facilities.obstacles[i].police) facilities.obstacles.splice(i, 1);
  tripRoot = new THREE.Group();
  corridorRoot.add(tripRoot);
  aicams = buildAICams(route, tripRoot, chunks);
  const obs = { push: (...o) => { for (const x of o) x.police = true; facilities.obstacles.push(...o); } };
  police = new Police({ route, scene: tripRoot, chunks, obstacles: obs, counters: passengers.counters, hud, player });
}
// ---------- where the bus is (the next trip starts there) ----------
// at = { zilla } in a terminal yard, or { road, s, dir, near } out on the road (s: m from the road's `from` node,
// dir: +1 facing its `to` node, near: the nearest zilla, for names and stats)
function busPosition() {
  if (!route || !player.bus) return null;
  const t = player.inTerminal || route.terminalAt(player.s, player.d);
  if (t) return { zilla: net.nodes[t.node]?.zilla };
  const g = route.segAt(player.s), c = g.chain;
  if (c.def.link) return { zilla: net.nodes[c.def.from]?.zilla };              // on a terminal's own road
  if (c.def.ferry) return null;
  const u = THREE.MathUtils.clamp(g.u0 + (player.s - g.o), 0, c.length);
  const s = g.rev ? c.length - u : u;
  const ahead = player.side < 0;                                                // driving towards larger corridor s
  const dir = (ahead ? 1 : -1) * (g.rev ? -1 : 1);
  const place = [...route.places].filter((p) => p.zilla && p.kind !== 'roadside').sort((a, b) => Math.abs(a.s - player.s) - Math.abs(b.s - player.s))[0];
  return { road: c.id, s: Math.round(s), dir, near: place?.zilla || settings.trip.to };
}
function saveBusPosition() {
  const at = busPosition();
  if (!at) return;
  settings.at = at;
  settings.trip.from = at.zilla || '@here';
  if (settings.trip.from === settings.trip.to) settings.trip.to = at.zilla === 'Dhaka' ? 'Chattogram' : 'Dhaka';
  saveSettings();
}
addEventListener('beforeunload', () => { if (state === 'drive' || state === 'paused') saveBusPosition(); });
addEventListener('visibilitychange', () => { if (document.hidden && (state === 'drive' || state === 'paused')) saveBusPosition(); });

// a different trip chosen in the menu
function changeTrip() {
  buildWorld(tripPath());
  restartTrip();
  stream.buildNow(player.s, 1); netRoads.buildNow(player.phys.pos.x, player.phys.pos.z);
  renderRouteBoard();
}

// ---------- turning at junctions (open map) ----------
// The trip corridor is one road (src/route.js); the other roads at a junction are built for ~900 m
// (world/junction.js). Drive onto one of them and the corridor is rebuilt: the same road up to the junction,
// then the road you took, then on to the destination (trip) or straight on (free drive).
function reroute(path, fromS, msg) {
  const keepS = player.s;
  route = new Route(net, path);
  route.rerouted = true;
  ghostCar.rerouted();
  initJunctions(route, net);
  netRoads.setRoute(route);
  road = initRoad(route);
  scenery.setRoute(route);
  facilities.setRoute(route);
  stream.setRoute(route, fromS);
  hud.setRoute(route, road.water);
  passengers.setRoute(route);
  buildTripObjects();
  weather.setRoute(route); rig.route = route;
  traffic.setRoute(route, facilities.gates);
  linkTraffic();
  traffic.rebase(fromS, keepS);
  player.hint = -1;
  player.termHint = false;
  player.wrongT = 4; player.wrongEnd = false;
  if (settings.mode !== 'free' && !destTerminal()) tripLeft();      // a wrong road: work out the way back now
  // which carriageway the bus is on, on the new road: after driving back the way it came and turning off, it is
  // on the new road's own left carriageway (the side only changes in median openings otherwise, so the median
  // wall would push it across to the other one)
  {
    const ph = player.phys, sp = player.bus.spec;
    const pr = route.project(ph.pos.x + Math.sin(ph.yaw) * sp.center, ph.pos.z + Math.cos(ph.yaw) * sp.center);
    player.s = pr.s; player.d = pr.d; player.hint = pr.index;
    player.side = pr.d > 0 ? 1 : -1;
  }
  if (msg) hud.toast(msg, 'good', 3500);
}
// the onward roads after a turn onto `step` at `node`
function onward(step, prefix = []) {
  const far = step.rev ? net.roads.get(step.road).from : net.roads.get(step.road).to;
  const avoid = pathNodes(prefix);
  // the road never just stops: where it leads nowhere useful it goes straight on (or into the town's terminal)
  const straight = () => {
    const s = net.straightOn(far, step, 160, avoid);
    if (s.length) return s;
    const link = (net.adj.get(far) || []).find((e) => net.roads.get(e.road).def.link);
    return link ? [{ road: link.road, rev: link.rev }] : [];
  };
  if (settings.mode === 'free') return straight();
  const goals = net.zillas.get(settings.trip.to)?.terminals || [];
  if (goals.includes(far)) return [];
  // carry on that way only if it is not much longer than turning round right here, at the junction the bus
  // turned in at; otherwise it is the wrong road (the road goes on straight ahead, and the driver is told to turn
  // round). (Both without this road: the way on from its far end, the way from the junction without it.)
  const near = step.rev ? net.roads.get(step.road).to : net.roads.get(step.road).from;
  const Lr = net.roads.get(step.road).km, skip = { avoid: new Set([step.road]) };
  const on = net.path(far, goals, skip), turn = goals.includes(near) ? [] : net.path(near, goals, skip);
  // (and always the right road when the best way from that junction is this road itself)
  const best = goals.includes(near) ? null : net.path(near, goals);
  if (on && (best?.[0]?.road === step.road || !turn || Lr + net.pathKm(on) <= net.pathKm(turn) + 30)) return on;
  const s = straight();
  s.wrong = true;
  return s;
}
// the nodes a path passes through (both ends of every road)
function pathNodes(path) {
  const out = new Set();
  for (const p of path) { const c = net.roads.get(p.road); out.add(c.from); out.add(c.to); }
  return out;
}
// is the bus on one of the side roads of a junction it is passing? then switch the trip onto it
function junctionLogic() {
  const ph = player.phys, sp = player.bus.spec;
  const cx = ph.pos.x + Math.sin(ph.yaw) * sp.center, cz = ph.pos.z + Math.cos(ph.yaw) * sp.center;
  const take = (j, b, fromS) => {
    const prefix = route.path.slice(0, j.k);        // the roads up to this junction stay as they are
    const step = { road: b.road, rev: b.rev };
    const rest = onward(step, prefix);
    const far = net.nodes[b.to];
    const nm = (x) => x.bn.split(' (')[0];
    const msg = settings.mode === 'free'
      ? `🧭 <span class="bn">${nm(far)}</span> — ${b.stub.segs[0].chain.ref || ''} ${far.en.split(' (')[0]}`
      : !rest.wrong && (rest.length || net.zillas.get(settings.trip.to)?.terminals.includes(b.to))
        ? `🔄 <span class="bn">রুট বদল</span> — new route to ${settings.trip.to} via ${far.en.split(' (')[0]}`
        : `⚠️ <span class="bn">ভুল রাস্তা</span> — this road does not go to ${settings.trip.to}. Turn around`;
    reroute([...prefix, step, ...rest], fromS, msg);
  };
  for (const j of route.junctions) {
    // an interchange: did the bus take another ramp than the trip's? (only while driving through it, forwards)
    if (j.ic) {
      if (player.side > 0 || player.s < j.ic.s0 - 5 || player.s > j.ic.s1) continue;
      const inRoad = route.path[j.k - 1]?.road, own = icMovePath(net, j.node, inRoad, route.path[j.k].road);
      if (!own || pathDist(own, cx, cz) < 4.5) continue;
      for (const b of j.branches) {
        const alt = icMovePath(net, j.node, inRoad, b.road);
        if (alt && pathDist(alt, cx, cz) < 3.2) { take(j, b, j.ic.s0); return; }
      }
      continue;
    }
    if (Math.abs(player.s - j.s) > j.R + 120) continue;
    for (const b of j.branches) {
      const pr = b.stub.project(cx, cz, b.hint ?? -1);
      b.hint = pr.index;
      if (pr.s < j.R + 10 || pr.s > b.len - 30 || Math.abs(pr.d) > b.stub.prof(pr.s).half + 1.5) continue;
      if (Math.abs(pr.d) > Math.abs(player.d)) continue;           // still nearer the trip's own road
      take(j, b, j.s);
      return;
    }
  }
}
// distance from (x, z) to a path (world/interchange.js PathRoad)
function pathDist(p, x, z) {
  let best = Infinity;
  for (let i = 0; i < p.N - 1; i += 2) {
    const j = Math.min(p.N - 1, i + 2), ax = p.px[i], az = p.pz[i], bx = p.px[j] - ax, bz = p.pz[j] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / (bx * bx + bz * bz || 1)));
    best = Math.min(best, Math.hypot(ax + bx * t - x, az + bz * t - z));
  }
  return best;
}
// a trip on a wrong road, and the driver has turned round: the trip is rebuilt from here, back along this road
// and on to the destination (so the way back works through interchanges too, and the HUD counts down again)
function turnBack(dt) {
  const ph = player.phys;
  // (really driving back: on the return carriageway AND facing back along the road. On a 2-lane road the side
  // follows the bus across the centre line, so an overtake on the right half is not a turn round: rebuilding the
  // trip then would put the new road's start wall right in front of the bus)
  if (settings.mode === 'free' || destTerminal() || player.side < 0 || player.heading > 0 || ph.v < 3 || player.inTerminal
    || route.junctions.some((j) => Math.abs(player.s - j.s) < (j.ic ? j.R : j.R + 60) + 60)) { player.backT = 0; return; }
  player.backT = (player.backT || 0) + dt;
  if (player.backT < 1.5) return;
  player.backT = -30;                              // (once; again only after half a minute if it found no way)
  const at = busPosition();
  if (!at?.road) return;
  const c = net.road(at.road), rev = at.dir < 0;
  const cut = THREE.MathUtils.clamp(rev ? c.length - at.s : at.s, 0, c.length - 90);
  const node = rev ? c.from : c.to, goals = net.zillas.get(settings.trip.to)?.terminals || [];
  const rest = goals.includes(node) ? [] : net.path(node, goals, { avoid: new Set([c.id]) });
  if (!rest) return;
  reroute([{ road: c.id, rev, cut }, ...rest], 0, `🔄 <span class="bn">রুট বদল</span> — back to ${settings.trip.to} via ${net.nodes[node].en.split(' (')[0]}`);
}
// R on a wrong road: back to the junction where the trip went off it, on the road that leads to the destination,
// facing that way. Only ever a junction behind the bus (never a jump ahead along the wrong road).
function resetToRightRoad() {
  if (settings.mode === 'free' || destTerminal() || !route._back) return false;
  const goals = net.zillas.get(settings.trip.to)?.terminals || [], here = route.realKm(player.s);
  let best = null, bv = Infinity;
  for (const b of route._back) {
    if (b.k < 1 || b.km > here + 0.05 || goals.includes(b.node)) continue;
    const v = here - b.km + b.rest;
    if (v < bv) { bv = v; best = b; }
  }
  if (!best) return false;
  const prefix = route.path.slice(0, best.k);
  // on from the junction, not back down the road the trip came in on (unless that is the only way)
  let rest = net.path(best.node, goals, { avoid: new Set([prefix[prefix.length - 1].road]) }) || net.path(best.node, goals);
  if (!rest?.length) return false;
  const oj = route.junctions.find((j) => j.k === best.k);
  const fromS = oj ? (oj.ic ? oj.ic.s0 : oj.s) : route.segs[best.k].o;
  const name = net.nodes[best.node].en.split(' (')[0];
  reroute([...prefix, ...rest], fromS, `🔄 <span class="bn">সঠিক রাস্তা</span> — back at ${name}, on the road to ${settings.trip.to}`);
  // just past the junction pad (or interchange), left lane, nose towards the destination
  const nj = route.junctions.find((j) => j.k === best.k);
  const s = Math.min(route.length - 60, nj ? (nj.ic ? nj.ic.s1 + 30 : nj.s + nj.R + 30) : route.segs[best.k].o + 30);
  stream.buildNow(s, 1);
  resetPlayer(s, route.prof(s).laneCenters[0]);
  netRoads.buildNow(player.phys.pos.x, player.phys.pos.z);
  traffic.rebase(0, s);                            // the traffic round the bus's new place
  player.backT = 0;
  return true;
}
// ---------- race checkpoints ----------
// In a race (not a convoy) every zilla town on the way is a checkpoint, and the start terminal is the first one.
// Damage from crashes (traffic, racers, walls) adds up: at ৳60,000 the bus is towed back to the last checkpoint
// passed and repaired. Driving off the road (the fields) for 15 s in a row does the same; a countdown shows.
const CP_DAMAGE = 60000, CP_OFFROAD = 15;
const cp = { at: null, dmg: 0, off: 0, prevS: 0, shown: -1 };
const cpOn = () => raceRun && !convoyRun && race.racing && race.countdown() <= 0;
function cpReset() { Object.assign(cp, { at: null, dmg: 0, off: 0, prevS: player.s, shown: -1 }); cpWarn(0); }
function addDamage(dmg) {
  player.fines += dmg;
  player.damage += dmg;              // (the crash damage alone, without traffic fines: it counts on the leaderboard)
  if (cpOn()) cp.dmg += dmg;
}
// the zilla towns on this trip (their own place, not the terminal), once each
const cpPlace = (p) => p.zilla && p.node && p.kind !== 'terminal' && p.kind !== 'roadside';
const cpName = () => cp.at ? cp.at.bn : (net.zillas.get(settings.trip.from)?.bn || 'Start');
function cpFrame(dt) {
  if (!cpOn()) { if (cp.off) { cp.off = 0; cpWarn(0); } cp.prevS = player.s; return; }
  // a zilla passed (going towards the destination, not jumped to by a reset)
  if (player.side < 0 && player.s > cp.prevS && player.s - cp.prevS < 200) {
    for (const p of route.places) {
      if (!cpPlace(p) || p.s <= cp.prevS || p.s > player.s || p.node === cp.at?.node) continue;
      cp.at = { node: p.node, zilla: p.zilla, en: p.en.split(' (')[0], bn: p.bn.split(' (')[0], path: route.path.map((x) => ({ ...x })), rerouted: !!route.rerouted };
      hud.toast(`🚩 Checkpoint <b class="bn">${cp.at.bn}</b><br><small>A bad crash or 15 s off the road brings you back here</small>`, 'good', 3200);
    }
  }
  cp.prevS = player.s;
  // off the road: 15 s to get back on (the count starts again once all four wheels are on the road)
  cp.off = player.offRoad ? cp.off + dt : 0;
  cpWarn(cp.off > 0.4 ? CP_OFFROAD - cp.off : 0);
  if (cp.off >= CP_OFFROAD) return cpBack(`🌾 15 s off the road`);
  if (cp.dmg >= CP_DAMAGE) return cpBack(`💥 Damage ৳${cp.dmg.toLocaleString('en-IN')}`);
}
function cpWarn(left) {
  const el = $('cp-warn'), n = left > 0 ? Math.ceil(left) : 0;
  if (n === cp.shown) return;
  cp.shown = n;
  el.style.display = n ? 'block' : 'none';
  if (n) el.innerHTML = `<small>🌾 Off the road — get back on!</small><b>${n}</b><small class="sub">or back to the <span class="bn">${cpName()}</span> checkpoint</small>`;
}
// towed back to the last checkpoint: just past its junction, left lane, facing the destination, stopped
function cpBack(why) {
  const at = cp.at;
  let s = null, d;
  if (at) {
    let p = route.places.find((x) => x.node === at.node && cpPlace(x));
    // (the trip has been rebuilt since, on a wrong road: back onto the roads it was passed on)
    if (!p && at.path) { reroute(at.path, 0, null); p = route.places.find((x) => x.node === at.node && cpPlace(x)); }
    if (p) {
      const j = route.junctions.find((x) => x.node === at.node);
      s = Math.min(route.length - 60, j ? (j.ic ? j.ic.s1 + 30 : j.s + j.R + 30) : p.s + 40);
      d = route.prof(s).laneCenters[0];
    }
  }
  if (s == null) {                                  // no zilla passed yet: back to your place on the starting grid
    if (route.rerouted) reroute(tripPath(), 0, null);
    [s, d] = startPoint();
  }
  stream.buildNow(s, 1);
  resetPlayer(s, d);
  netRoads.buildNow(player.phys.pos.x, player.phys.pos.z);
  traffic.rebase(0, s);
  Object.assign(player, { backT: 0, crashCool: 2, inTerminal: route.terminalAt(player.s, player.d) });
  cp.dmg = 0; cp.off = 0; cp.prevS = player.s;
  cpWarn(0);
  rig.shake = 0;
  hud.toast(`${why} — towed back to the <b class="bn">${cpName()}</b> checkpoint<br><small>The bus is repaired. Go!</small>`, 'bad', 4500);
}
const cpInfo = () => (raceRun && !convoyRun && race.racing ? { name: cpName(), dmg: cp.dmg, limit: CP_DAMAGE } : null);

// free drive: keep the road going ahead of the bus
function extendFree() {
  if (player.s < route.length - 3500 || player.side > 0) return;
  if (settings.mode !== 'free' && destTerminal()) return;          // a trip that ends at its destination
  const last = route.path[route.path.length - 1];
  const end = last.rev ? net.roads.get(last.road).from : net.roads.get(last.road).to;
  // (in a trip after a wrong turn: back towards the destination if there is a way, else straight on)
  const goals = settings.mode === 'free' ? null : net.zillas.get(settings.trip.to)?.terminals;
  const more = (goals && net.path(end, goals, { avoid: new Set([last.road]) })) || net.straightOn(end, last, 120, pathNodes(route.path.slice(0, -1)));
  if (more.length) reroute([...route.path, ...more], route.length - 40, null);
}
const RACE_FUEL_L = 20;                          // a race: every racer starts with the same 20 L (a bike's 11 L tank is full)
function restartTrip() {
  if (route.rerouted) { buildWorld(tripPath()); stream.buildNow(startPoint()[0], 1); netRoads.buildNow(player.phys.pos.x, player.phys.pos.z); }
  resetPlayer(...startPoint());
  Object.assign(player, { elapsed: 0, odo: 0, driven: 0, fines: 0, damage: 0, crashes: 0, rating: 5, lastPlace: null, lastBridge: null, indL: false, indR: false, hazard: false, paidFlyovers: new Set(),
    fuel: raceRun && !convoyRun ? Math.min(RACE_FUEL_L, tankL()) : tankL() * (onBus() ? START_FUEL : 0.6), fuelCost: 0, tollCost: 0, refuelling: false, fuelWarn: 0 });
  for (const g of facilities.gates) { g.holdPlayer = false; g.openT = 0; }
  playerBoard();
  cpReset();
  traffic.init(player.s);
  setTime(settings.time);                       // clock back to the chosen start time
  Object.assign(player, { sinceBreak: 0, breaks: 0, breakWarned: false, resting: 0, restPrompt: false, termHint: false, arriveT: 0, inTerminal: route.terminalAt(player.s, player.d) });
  // a multiplayer race: no passengers, no passenger voices (a practice / solo trip has them)
  // (your own car or bike: no passengers, no bus helper calling out)
  const noPax = (raceRun && !convoyRun) || !onBus();
  if (passengers) passengers.race = noPax;
  hud.noPax = noPax;
  voice.noPax = noPax;
  voice.noHelper = !onBus();
  passengers?.reset();
  police?.reset();
  weather?.reset(sky.hour);
}

// rest stops: stop in the lot and press F for a 20-minute passenger break (clock moves on, passengers happier)
function restLogic(dt) {
  if ((raceRun && !convoyRun) || !onBus()) return;     // a race, or your own car / bike: no passengers asking for a break
  $('restfast').style.display = passengers?.brk && !passengers.brk.fast ? 'block' : 'none';
  player.sinceBreak += dt / 5;
  if (player.sinceBreak > 180 && !player.breakWarned) {
    player.breakWarned = true;
    hud.toast('😴 3 hours on the road — passengers want a break. Stop at the next 🍛 rest stop', 'bad', 5000);
  }
  if (player.resting > 0) {            // a break is running (src/passengers.js drives it, see onRestBreak)
    if (passengers.brk && input.hit('KeyF')) passengers.fastBreak();     // F again = speed the break up
    return;
  }
  const r = route.restAt(player.s, player.d);
  const stopped = r && Math.abs(player.phys.v) < 0.5;
  if (stopped) {
    player.restPrompt = true;
    $('prompt').style.display = 'block';
    $('prompt').innerHTML = `🍛 <b>${r.en}</b> — press <kbd>F</kbd> for a ${REST_MINUTES}-minute break`;
    if (input.hit('KeyF') && passengers.startBreak(r)) {
      player.resting = 1;                // holds the bus (handbrake, no throttle) until everyone is back
      player.restPrompt = false;
      $('prompt').style.display = 'none';
    }
  } else if (player.restPrompt) { player.restPrompt = false; $('prompt').style.display = 'none'; }
}

// rest-break steps from src/passengers.js: everyone gets down → screen fades for the 20 minutes → back on board
function onRestBreak(ev) {
  if (ev === 'fade') {
    $('restfade').classList.add('on');
    player.clockMin += REST_MINUTES;
    player.sinceBreak = 0; player.breakWarned = false; player.breaks++;
    player.rating = Math.min(5, player.rating + 0.5);
  } else if (ev === 'back') {
    $('restfade').classList.remove('on');
  } else if (ev === 'done') {
    player.resting = 0;
    $('restfast').style.display = 'none';
    hud.toast(`Break over (${REST_MINUTES} min) — everyone is back on board ★`, 'good', 3000);
  }
}

// ---------- road constraints / placement ----------
// impact = speed into the wall (m/s). Glancing touches are just scrapes; hard hits are crashes.
function wallHit(impact, msg) {
  if (impact <= 3 || player.crashCool > 0) return;
  audio.crash(impact);
  rig.shake = Math.min(1, impact / 10);
  player.crashCool = 1.5;
  player.rating = Math.max(1, player.rating - Math.min(1, impact / 12));
  if (impact > 5.5) {
    const dmg = Math.round(Math.min(30000, impact * 3.6 * 250) / 100) * 100;
    player.crashes++;
    addDamage(dmg);
    hud.toast(`${msg} Damage ৳ ${dmg.toLocaleString('en-IN')}`, 'bad');
    crashVoice();
  } else hud.toast(msg, 'bad');
}

// ---------- helper & passenger voices (src/voice.js) ----------
function crashVoice() { voice.say('pax.crash'); voice.say('helper.crash'); }
const vstate = { fast: 0, indL: false, indR: false };
function voiceLogic(dt) {
  const kmh = Math.abs(player.phys.v) * 3.6;
  // speeding for a few seconds: the helper or a passenger complains
  // (only real overspeed: 100 km/h or more, held for 3 s; the lines have their own long cooldowns)
  vstate.fast = kmh >= PAX_OVERSPEED && !unlimitedRun ? vstate.fast + dt : Math.max(0, vstate.fast - dt * 2);
  if (vstate.fast > 3) { vstate.fast = 0; voice.say(Math.random() < 0.5 ? 'helper.slow' : 'pax.slow'); }
  // the helper watches the sides when you signal: right = pulling out to overtake, left = moving back in
  const ad = Math.abs(player.d);
  const near = (inner, back, ahead) => traffic.list.some((v) => Math.sign(v.d) === player.side &&
    (inner ? Math.abs(v.d) < ad - 1.5 : Math.abs(v.d) > ad + 1.5) && (v.s - player.s) * player.heading > -back && (v.s - player.s) * player.heading < ahead);
  if (player.indR && !vstate.indR && kmh > 25 && near(true, 25, 8)) voice.say('helper.overtake_wait');
  if (player.indL && !vstate.indL && kmh > 25 && ad < route.prof(player.s).median + route.prof(player.s).lane && !near(false, 14, 14) && Math.random() < 0.5) voice.say('helper.left_clear');
  vstate.indL = player.indL; vstate.indR = player.indR;
}

function constrain(dt) {
  const { phys, bus } = player;
  const spec = bus.spec;
  const cx = phys.pos.x + Math.sin(phys.yaw) * spec.center, cz = phys.pos.z + Math.cos(phys.yaw) * spec.center;
  const pr = route.project(cx, cz, player.hint);
  player.hint = pr.index;
  let { s, d } = pr;
  const bridge = route.bridgeAt(s);
  const gap = route.uturnAt(s);
  const [tx, tz] = route.tangentAt(s);
  const rel = wrapAngle(phys.yaw - Math.atan2(tx, tz));
  // the bus is angled: its half-extent across / along the road
  const halfAcross = Math.abs(Math.sin(rel)) * spec.L / 2 + Math.abs(Math.cos(rel)) * spec.W / 2;
  const halfAlong = Math.abs(Math.cos(rel)) * spec.L / 2 + Math.abs(Math.sin(rel)) * spec.W / 2;
  // carriageway: free to cross only inside a U-turn opening (a 2-lane road has no median: cross anywhere)
  const P = route.prof(s);
  // (and the median is only on the road itself: off it — on a junction pad, a side road, the fields — there is
  // nothing to cross, e.g. after coming back the way you came and turning off to the far side at a junction)
  const offRoad = !bridge && Math.abs(d) > P.half + 2;
  const open = gap || P.two || offRoad;
  if (open) player.side = d > 0 ? 1 : -1;
  const sd = player.side;
  const inner = P.median + 0.1 + halfAcross;
  // (how far into the fields the bus may stray: near a junction, as far as its side roads go, which can leave at
  // a sharp angle and so lie far to the side of the trip's road before the trip switches over to them)
  const nearJ = !bridge && offRoad && route.junctions.some((j) => !j.ic && Math.hypot(cx - j.x, cz - j.z) < j.R + 260);
  const outer = bridge ? P.half - 0.1 - Math.min(halfAcross, 2) : nearJ ? 1e4 : P.toe + 45;
  let lo, hi;
  // inside an interchange the other ramps are on both sides of the trip's carriageway: no median wall (stay
  // within reach of them up high, where there is only air beyond)
  const inIC = route.icZones?.some((z) => s > z.s0 && s < z.s1);
  if (open) { lo = -outer; hi = outer; } else if (inIC) { const o = bridge ? P.half + 8 : P.toe + 45; lo = -o; hi = o; } else if (sd < 0) { lo = -outer; hi = -inner; } else { lo = inner; hi = outer; }
  let push = 0;
  if (d > hi) push = hi - d; else if (d < lo) push = lo - d;
  if (push !== 0) {
    phys.pos.x += -tz * push;
    phys.pos.z += tx * push;
    d += push;
    // velocity into the wall (along the road's right vector, sign of the push) is removed;
    // the part along the barrier stays, minus a little scrape friction
    const vInto = -phys.v * Math.sin(rel) * (push < 0 ? 1 : -1);  // +ve = moving into the wall (right = -v·sin(rel))
    if (vInto > 0) {
      const along = phys.v * Math.cos(rel);
      phys.v = Math.sign(phys.v || 1) * Math.hypot(Math.max(0, Math.abs(along) - 1.6 * dt), vInto * 0.1);
      // the wall turns the bus parallel to it, a bit at a time
      // the impact swings the bus (mostly) parallel to the barrier straight away
      const target = Math.cos(rel) >= 0 ? 0 : Math.PI;
      phys.yaw -= wrapAngle(rel - target) * 0.8;
      phys.steer *= 0.5;
      if (vInto > 1.5) audio.crash(vInto * 0.6);
      const towardMedian = Math.abs(d) < ROAD.median + 4;
      wallHit(vInto, bridge && !towardMedian ? 'Hit the bridge railing!' : 'Scraped the median divider!');
    } else {
      // rubbing along the barrier: gentle, steady scrape (~0.8 m/s²)
      phys.v = Math.sign(phys.v) * Math.max(0, Math.abs(phys.v) - 0.8 * dt);
    }
  }
  // off the road (verge, fields): the wheels sink into the soft ground and the bus slows down gently, more the
  // faster it goes (not on anything paved: junction pads and side roads, plazas, forecourts, yards, service roads)
  const ad = Math.abs(d);
  const soft = !bridge && !inIC && ad > (P.express ? P.toe - 2 : P.half + 1.2)
    && !route.paved(s, d)
    && !route.junctions.some((j) => Math.abs(s - j.s) < (j.ic ? j.R + 40 : j.R + 200))
    && !route.tolls.some((t) => Math.abs(s - t.s) < 500)
    && !route.ferries.some((f) => s > f.s0 - 300 && s < f.s1 + 300);
  player.offRoad = soft;
  if (soft && phys.v !== 0) {
    // m/s²: 0.5 at a crawl, ~2 at 80 km/h, at most 3 (full throttle holds about 50 km/h out there)
    const v = Math.abs(phys.v), slow = Math.min(3, 0.5 + 0.05 * Math.max(0, v - 8) ** 1.3);
    phys.v = Math.sign(phys.v) * Math.max(0, v - slow * dt);
    if (v > 12 && !(player.offRoadT > player.elapsed)) { player.offRoadT = player.elapsed + 30; hud.toast('🌾 Off the road — the bus slows down in the soft ground', '', 2500); }
  }
  // solid objects: toll islands & gates, fuel-station pillars, pumps and shop
  // The bus is tested as a rotated box in (d, s) space. (An axis-aligned box around an angled bus is far
  // wider than the bus, so turning into a fuel-station lane used to catch pillars and pumps it never touched,
  // and the nose-on stop left the bus jammed with no speed to steer away.)
  for (const o of facilities.obstacles) {
    if (o.w) { solidHit(o.w); continue; }
    if (o.gate && o.gate.open > 0.55) continue;
    if (s + halfAlong < o.s0 || s - halfAlong > o.s1 || d + halfAcross < o.d0 || d - halfAcross > o.d1) continue;
    const n = obbOverlap({ x: d, z: s, yaw: -rel, hw: spec.W / 2, hl: spec.L / 2 },
      { x: (o.d0 + o.d1) / 2, z: (o.s0 + o.s1) / 2, yaw: 0, hw: (o.d1 - o.d0) / 2, hl: (o.s1 - o.s0) / 2 });
    if (!n) continue;
    const ds = n.depth * n.nz, dd = n.depth * n.nx;          // push the bus out along the contact normal
    phys.pos.x += tx * ds - tz * dd; phys.pos.z += tz * ds + tx * dd;
    s += ds; d += dd;
    // how much of the bus's heading points into the obstacle: nose-on stops it, a glancing touch only scrapes
    const fn = Math.cos(rel) * n.nz - Math.sin(rel) * n.nx;
    let impact = 0;
    if (phys.v * fn < 0) {
      impact = Math.abs(phys.v * fn);
      phys.v = Math.abs(fn) > 0.8 ? 0 : phys.v * (1 - Math.abs(fn));
    }
    wallHit(impact, o.gate ? 'Hit the toll barrier! Stop before the gate and wait.' : o.fence ? 'Hit the toll plaza wall — use a booth lane and pay the toll' : 'Crashed into a concrete island!');
  }
  // buildings (town shops, village huts, mosques, kilns): world-space boxes, so they stay right after the trip
  // turns onto another road (their (s, d) on the new corridor would differ)
  function solidHit(w) {
    const bx = phys.pos.x + Math.sin(phys.yaw) * spec.center, bz = phys.pos.z + Math.cos(phys.yaw) * spec.center;
    const reach = w.r + spec.L / 2 + 1;
    if (Math.abs(bx - w.x) > reach || Math.abs(bz - w.z) > reach) return;
    const n = obbOverlap({ x: bx, z: bz, yaw: phys.yaw, hw: spec.W / 2, hl: spec.L / 2 }, w);
    if (!n) return;
    const dx = n.depth * n.nx, dz = n.depth * n.nz;
    phys.pos.x += dx; phys.pos.z += dz;
    s += dx * tx + dz * tz; d += -dx * tz + dz * tx;
    const fn = Math.sin(phys.yaw) * n.nx + Math.cos(phys.yaw) * n.nz;   // heading into the wall: nose-on stops
    let impact = 0;
    if (phys.v * fn < 0) {
      impact = Math.abs(phys.v * fn);
      phys.v = Math.abs(fn) > 0.8 ? 0 : phys.v * (1 - Math.abs(fn));
    }
    wallHit(impact, 'Crashed into a building!');
  }
  // a ferry crossing: the road stops at the end of the pontoon (cross with F, see ferryLogic)
  const fr = route.ferryAt(s);
  if (fr && s > fr.s0 + 36 && s < fr.s1 - 36) {
    const lim = s - fr.s0 < fr.s1 - s ? fr.s0 + 36 : fr.s1 - 36, m = lim - s;
    phys.pos.x += tx * m; phys.pos.z += tz * m; s = lim;
    if (Math.abs(phys.v) > 2) wallHit(Math.abs(phys.v) * 0.6, 'End of the pontoon! Stop on it and press F to board the ferry');
    phys.v = 0;
  }
  // ends of the route
  if (s < 3) { phys.pos.x += tx * (3 - s); phys.pos.z += tz * (3 - s); s = 3; }
  if (s > route.length - 3) { const m = s - (route.length - 3); phys.pos.x -= tx * m; phys.pos.z -= tz * m; s = route.length - 3; }
  phys.offroad = Math.abs(d) > route.halfAt(s) + 0.6 && !route.paved(s, d) ? 1 : 0;
  player.s = s; player.d = d; player.v = phys.v;
  player.inTerminal = route.terminalAt(s, d);
  player.vs = phys.v * Math.cos(rel);
  player.heading = Math.cos(rel) >= 0 ? 1 : -1;
}

// toll gates: stop at the barrier, wait, pay, gate opens
function tollLogic(dt) {
  const ph = player.phys;
  player.promptCool -= dt;
  for (const g of facilities.gates) {
    if (g.side !== player.side) continue;
    const ahead = (g.s - player.s) * g.dir;
    const inLane = player.d > g.d0 - 0.6 && player.d < g.d1 + 0.6;
    if (g.holdPlayer && (ahead < -(player.len / 2 + 6) || ahead > 60)) g.holdPlayer = false;
    if (!inLane || g.holdPlayer) continue;
    if (ahead > 0 && ahead < 70 && player.promptCool <= 0) {
      hud.toast(`<span class="bn">টোল প্লাজা</span> — stop at the barrier to pay ৳${tollOf(g)}`, '', 3000);
      voice.say('helper.toll');
      player.promptCool = 12;
    }
    if (ahead > 0 && ahead < player.len / 2 + 8 && Math.abs(ph.v) < 0.8) {
      player.tollWait += dt;
      if (player.tollWait > 1.2) {
        player.tollWait = 0;
        g.holdPlayer = true;
        player.tollCost += tollOf(g);
        audio.tick(true);
        hud.toast(`Toll paid ৳${tollOf(g)} — <span class="bn">ধন্যবাদ</span>, gate opening`, 'good', 3000);
      }
    } else if (Math.abs(ph.v) > 1) player.tollWait = 0;
  }
}

// ferry ghats: stop on the pontoon and press F; the screen fades while the ferry crosses (fare and the
// crossing time are paid), and the bus drives off on the other bank
function ferryLogic() {
  if (player.crossing) return;
  for (const f of route.ferries) {
    const fwd = player.side < 0, dir = fwd ? 1 : -1, gs = fwd ? f.s0 : f.s1;
    const u = (player.s - gs) * dir;
    if (u < -60 || u > 45) continue;
    if (Math.abs(player.phys.v) < 0.5 && u > -30) {
      $('prompt').style.display = 'block';
      $('prompt').innerHTML = `⛴️ <b class="bn">${f.bn}</b> — press <kbd>F</kbd> to drive onto the ferry (fare ৳${f.fare.toLocaleString('en-IN')}, about ${f.minutes} min)`;
      if (input.hit('KeyF')) startCrossing(f, dir);
    } else if (u > -60 && u < -30 && player.promptCool <= 0) {
      player.promptCool = 10;
      hud.toast(`⛴️ <span class="bn">ফেরি ঘাট</span> — drive onto the pontoon and stop to board the ferry`, '', 3000);
    }
    return;
  }
}
function startCrossing(f, dir) {
  player.crossing = { f, dir };
  player.resting = 1;                      // holds the bus while the ferry crosses
  $('prompt').style.display = 'none';
  $('restfade').classList.add('on');
  player.tollCost += f.fare;
  hud.toast(`⛴️ Ferry fare ৳${f.fare.toLocaleString('en-IN')} paid — crossing the river…`, 'good', 3000);
  setTimeout(() => {
    player.clockMin += f.minutes;
    const ts = dir > 0 ? f.s1 + 50 : f.s0 - 50;
    const lane = route.prof(ts).laneCenters[0] * (dir > 0 ? 1 : -1);
    resetPlayer(ts, lane);
    stream.buildNow(ts, dir); netRoads.buildNow(player.phys.pos.x, player.phys.pos.z);
    traffic.init(ts);
    setTimeout(() => {
      $('restfade').classList.remove('on');
      player.crossing = null; player.resting = 0;
      const far = dir > 0 ? f.to : f.from;
      hud.toast(`⛴️ <span class="bn">${far.bn}</span> — off the ferry after ${f.minutes} minutes on the river`, 'good', 3500);
    }, 700);
  }, 1400);
}

// fuel use and refuelling at filling stations
function fuelLogic(dt) {
  const ph = player.phys;
  const realKm = (Math.abs(ph.v) * dt) * (route.totalKm / route.length);
  if (!player.refuelling) {
    player.fuel = Math.max(0, player.fuel - (realKm / kmPerL()) * (0.45 + 0.9 * ph.throttle) - dt * 0.0012 * (onBus() ? 1 : 0.15));
  }
  const frac = player.fuel / tankL();
  if (frac < 0.15 && player.fuelWarn < 1) { player.fuelWarn = 1; hud.toast('⛽ Fuel low (15%) — refuel at the next filling station', 'bad', 4500); voice.say('helper.fuel'); }
  if (frac < 0.05 && player.fuelWarn < 2) { player.fuelWarn = 2; hud.toast('⛽ Fuel reserve! The engine will stop soon', 'bad', 4500); }
  if (player.fuel <= 0 && player.fuelWarn < 3) { player.fuelWarn = 3; hud.toast('Out of fuel! Press R and refuel… (call the supervisor)', 'bad', 5000); player.fuel = 0; }
  const st = route.stationAt(player.s, player.d);
  const atPump = st && Math.abs(player.s - st.sc) < 15 && Math.abs(ph.v) < 0.5;
  if (atPump && !player.refuelling && player.fuel < tankL() - 1) {
    $('prompt').style.display = 'block';
    $('prompt').innerHTML = `⛽ <b>${st.en}</b> — press <kbd>F</kbd> to refuel (${fuelName()} ৳${fuelPrice()}/L)`;
    if (input.hit('KeyF')) { player.refuelling = true; player.refuelStart = player.fuel; return; }
  } else if (!player.refuelling) $('prompt').style.display = 'none';
  if (player.refuelling) {
    $('prompt').style.display = 'block';
    const add = Math.min(tankL() - player.fuel, (onBus() ? 30 : 8) * dt);
    player.fuel += add;
    player.fuelCost += add * fuelPrice();
    $('prompt').innerHTML = `⛽ Refuelling… ${Math.round(player.fuel)} / ${tankL()} L &nbsp; <b>৳${Math.round((player.fuel - player.refuelStart) * fuelPrice()).toLocaleString('en-IN')}</b>`;
    if (player.fuel >= tankL() - 0.01 || !atPump || input.hit('KeyF')) {
      player.refuelling = false;
      const litres = player.fuel - player.refuelStart;
      if (litres > 1) hud.toast(`Refuelled ${Math.round(litres)} L — paid ৳${Math.round(litres * fuelPrice()).toLocaleString('en-IN')}`, 'good', 3500);
      player.fuelWarn = player.fuel / tankL() > 0.2 ? 0 : player.fuelWarn;
      $('prompt').style.display = 'none';
    }
  }
}

// what the lamps show: the indicator that is set, or both sides while the hazard lights are on
const lampL = () => player.indL || player.hazard, lampR = () => player.indR || player.hazard;

// indicators cancel themselves after the lane change, like a real stalk
function indicatorLogic(dt) {
  if (player.indL || player.indR) {
    const dir = player.indL ? 1 : -1;
    if (input.steer * dir > 0.2) player.indArmed = true;
    if (player.indArmed && Math.abs(input.steer) < 0.05) {
      player.indCancelT += dt;
      if (player.indCancelT > 0.8) { player.indL = player.indR = false; player.indArmed = false; player.indCancelT = 0; }
    } else player.indCancelT = 0;
  } else { player.indArmed = false; player.indCancelT = 0; }
  const st = player.bus.indicatorStalk;
  if (st) st.rotation.z += ((player.indL ? -0.35 : player.indR ? 0.35 : 0) - st.rotation.z) * Math.min(1, dt * 12);
}

function placeBusModel(dt) {
  const { phys, bus } = player;
  const spec = bus.spec;
  const sR = player.s - spec.center, sF = sR + spec.wheelbase;
  const hR = route.heightAt(sR, player.d), hF = route.heightAt(sF, player.d);
  const hL = route.heightAt(player.s, player.d - spec.W / 2), hRt = route.heightAt(player.s, player.d + spec.W / 2);
  const pitchT = -Math.atan2(hF - hR, spec.wheelbase);
  const rollT = Math.atan2(hL - hRt, spec.W);
  bus.root.position.set(phys.pos.x, hR, phys.pos.z);
  bus.root.rotation.set(pitchT, phys.yaw, rollT, 'YXZ');
  bus.pivot.rotation.set(phys.pitch, 0, phys.roll);
  for (const w of bus.wheels.front) w.rotation.y = phys.steer;
  for (const w of bus.wheels.all) w.rotation.x = phys.wheelSpin;
  bus.clipUpdate?.();                  // your own car: its cabin cut out of the body (src/personal.js)
  // the wheel turns with how hard you steer: a real coach has a slower ratio at speed, but a tiny
  // wheel movement looks unresponsive, so the visual ratio grows with speed
  if (bus.steeringWheel) bus.steeringWheel.rotation.z = THREE.MathUtils.clamp(phys.steer * 18 * (1 + Math.abs(phys.v) / 12), -2.7, 2.7);
  if (bus.fan) bus.fan.rotation.z += 0.9;
  if (bus.gearLever) {
    // H-pattern: 1/2 left, 3/4 middle, 5/6 right, R far left-forward
    const G = { '-1': [-0.3, 0.35], 0: [0, 0], 1: [-0.28, 0.2], 2: [0.28, 0.2], 3: [-0.28, 0], 4: [0.28, 0], 5: [-0.28, -0.2], 6: [0.28, -0.2] };
    const [gx, gz] = phys.shiftTimer > 0 ? [0, 0] : (G[phys.gear] || [0, 0]);
    const L = bus.gearLever.rotation;
    L.x += (gx - L.x) * Math.min(1, dt * 14);
    L.z += (gz - L.z) * Math.min(1, dt * 14);
  }
  void dt;
}

// ---------- AI cameras ----------
function aiCamVehicles(withPlayer) {
  const list = traffic.list.map((v) => ({ s: v.s, prevS: v.prevS ?? v.s, side: v.dir > 0 ? -1 : 1, kmh: v.v * 3.6, len: v.len }));
  if (withPlayer) list.push({ s: player.s, prevS: player.lastS, side: player.side, kmh: Math.abs(player.phys.v) * 3.6, len: player.len, isPlayer: true });
  return list;
}
function onAICam(cam, kmh) {
  audio.shutter?.();
  // the flash also catches your eye: a quick white double flash on screen
  const fl = $('camflash');
  fl.classList.remove('on'); void fl.offsetWidth; fl.classList.add('on');
  const place = route.placeAt(cam.s);
  const where = place ? place.en.split(' (')[0] : 'N1';
  if (kmh > SPEED_LIMIT + 5) {
    const fine = kmh > SPEED_LIMIT + 25 ? 2000 : 1000;
    player.fines += fine;
    player.rating = Math.max(1, player.rating - 0.3);
    hud.toast(`📸 AI camera (${where}): ${Math.round(kmh)} km/h in a ${SPEED_LIMIT} zone<br><b>Fine ৳ ${fine.toLocaleString('en-IN')}</b>`, 'bad', 4200);
  } else {
    // passing a camera under the limit: no message (keeps the screen clear)
  }
}

// ---------- events ----------
function events(dt) {
  const s = player.s;
  const kmh = Math.abs(player.phys.v) * 3.6;
  const place = route.placeAt(s);
  if (place && place !== player.lastPlace) {
    hud.toast(`<span class="bn">স্বাগতম — ${place.bn}</span><br><small>Welcome to ${place.en}</small>`, 'good', 3600);
    if (place.rest) setTimeout(() => hud.toast('Highway restaurants ahead — buses stop here for a 20 minute break 🍛', '', 4200), 1200);
  }
  player.lastPlace = place;
  const br = route.bridgeAt(s);
  // a toll taken at the deck (elevated expressway, or a bridge with no room for a plaza): once per trip
  const paid = (player.paidFlyovers ||= new Set());
  if (br && br.fee && !br.ferry && br !== player.lastBridge && !paid.has(br.en + br.sc)) {
    paid.add(br.en + br.sc);
    player.tollCost += br.fee;
    voice.say('helper.toll');
    hud.toast(`<span class="bn">${br.tollBn || br.bn}</span><br><small>${br.tollEn || br.en}: ৳${br.fee} paid electronically</small>`, 'good', 3500);
  } else if (br && br.elevated && br !== player.lastBridge) hud.toast(`<span class="bn">${br.bn}</span> · ${br.en}`, '', 3200);
  else if (br && !br.ferry && !br.elevated && br !== player.lastBridge) hud.toast(`<span class="bn">${br.bn} নদী</span> · ${br.en} River bridge`, '', 3200);
  player.lastBridge = br;
  // passenger comfort: handled by the mood in src/passengers.js (complaints, rating, tips)
  player.lastS = s;
  // arrival: stop inside the destination terminal (fallback: the very end of the road)
  const dest = destTerminal();
  const gate = dest ? (dest.exitS0 + dest.exitS1) / 2 : route.length;
  if (dest && !player.termHint && Math.abs(s - gate) < 450) {
    player.termHint = true;
    hud.toast(`🚌 <span class="bn">${dest.bn}</span><br><small>Cross at the median opening by the gate, drive into the yard, stop and press G to let the passengers off</small>`, 'good', 5500);
  }
  wrongRoadHint(dt);
  const atEnd = !!dest && s >= route.length - 4;
  // in the destination yard the trip ends once everyone has got down (G) and the door is shut
  const parked = !!dest && player.inTerminal === dest && Math.abs(player.phys.v) < 0.5;
  // (a race ends as soon as the bus stops in the yard: the passengers get down after the finish)
  // (a convoy is a normal trip: it ends once the passengers are off)
  const raceEnd = raceRun && race.racing && !convoyRun;
  player.arriveT = parked && (raceEnd || !passengers || passengers.allOff()) ? (player.arriveT || 0) + dt : 0;
  if (player.arriveT > 0.8 || atEnd) {
    state = 'arrived';
    if (raceRun && race.racing) {
      race.finish(player);
      hud.toast(convoyRun ? `🚌 Convoy: you are in, after ${fmtRace(race.raceTime())}` : `🏁 Finished in ${fmtRace(race.raceTime())}!`, 'good', 4000);
    }
    passengers?.finishTrip();          // everyone still aboard gets down at the terminal
    // (your own car or bike: no fares and no company money, just the drive)
    hud.arrival(player, onBus() ? settings.op.en : PERSONAL[settings.vehicle].name, route.endPlace, onBus() ? career.finishTrip(player, { dir: tripKey(), km: route.totalKm }) : null);
    finishRun();
    if (settings.mode !== 'free') {
      const back = settings.trip.from === '@here' ? (settings.at?.near || 'Dhaka') : settings.trip.from;
      settings.at = { zilla: settings.trip.to };
      settings.trip = { from: settings.trip.to, to: back === settings.trip.to ? 'Dhaka' : back };
      saveSettings();
      $('again').textContent = `Return trip ▸ ${net.zillas.get(settings.trip.to)?.en || ''}`;
    }
    renderCompany();
    audio.horn(false);
    $('prompt').style.display = 'none';
  }
}

const AI_MASS = { bus: 15000, truck: 14000, car: 1300, micro: 2000, cng: 450 };

// ---------- racing: one traffic for racers near each other, and solid buses ----------
// The racer first on the grid of those near each other runs the traffic (with the others' buses in it, so it
// brakes behind them and cannot drive through them) and sends it; the others drive in that same traffic.
// Every racer builds the same pool of vehicles (same operators, vehicle by vehicle), and a smaller pool is the start
// of a bigger one, so each device takes what it can carry: a racer with fewer vehicles shows the first ones of the
// shared traffic, and the vehicles a smaller pool lacks are just not on the road for the others.
const RACE_TRAFFIC = IS_PHONE || LOW_MEM ? 24 : IS_TOUCH ? 32 : 44;
const RACE_TRAFFIC_UNL = IS_PHONE || LOW_MEM ? 10 : 14;   // ⚡ Unlimited: light, simple traffic
const RACE_TRAFFIC_MIN = 14;      // the automatic easing (autoPerf) trims a slow race down to this
// drop the last vehicles of the pool (and free their meshes and textures)
function trimTraffic(n) {
  for (const v of traffic.list.splice(n)) { scene.remove(v.wrap); disposeTree(v.wrap); }
}
function raceTraffic(dt, night, dim) {
  const ph = player.phys;
  const master = raceRun && race.inRace ? race.trafficMaster(ph.pos.x, ph.pos.z) : null;
  // (linked as soon as that racer is near; its traffic is used once it arrives, the next update or so)
  const shared = master && race.hasTraffic(master) ? master : null;
  if (shared !== player.trafficMaster) {
    const p = race.players.find((x) => x.id === shared);
    if (shared && p) hud.toast(`🔗 Same traffic as <b>${p.name}</b> — you both see every vehicle in the same place`, 'good', 3000);
    player.trafficMaster = shared;
  }
  if (shared) {
    traffic.others = []; traffic.anchors = null;
    handleCrashes(traffic.updatePuppets(dt, player, night, dim, (i) => race.trafficState(shared, i)));
  } else {
    if (traffic.puppet) traffic.release(player.s);
    raceOthers();
    handleCrashes(traffic.update(dt, player, night, dim));
  }
  if (raceRun && race.inRace) racerCrashes();
}
// the other racers' buses on this road, for the traffic (and where the traffic has to be: around all of them)
function raceOthers() {
  traffic.others = []; traffic.anchors = null;
  if (!raceRun || !race.inRace) return;
  const ph = player.phys, fol = race.followers();
  let lo = player.s, hi = player.s;
  for (const o of race.near(ph.pos.x, ph.pos.z, 3700)) {          // (REACH + 200 in src/race.js: every follower)
    if (!fol.has(o.id) && Math.hypot(o.x - ph.pos.x, o.z - ph.pos.z) > 2200) continue;
    const pr = route.project(o.box.x, o.box.z);
    if (Math.abs(pr.d) > route.halfAt(pr.s) + 6) continue;          // not on this road (another road at a junction)
    const [tx, tz] = route.tangentAt(pr.s);
    traffic.others.push({ s: pr.s, d: pr.d, len: o.len, v: o.v * (Math.sin(o.yaw) * tx + Math.cos(o.yaw) * tz), box: o.box });
    lo = Math.min(lo, pr.s); hi = Math.max(hi, pr.s);
  }
  if (traffic.others.length) traffic.anchors = { lo, hi };
}
// bumping into another racer's bus: both buses are solid (each game moves its own bus out of the other)
function racerCrashes() {
  const ph = player.phys;
  for (const o of race.near(ph.pos.x, ph.pos.z, 40)) {
    const n = obbOverlap(player.box, o.box);
    if (!n) continue;
    const pr = route.project(o.box.x, o.box.z);
    const [tx, tz] = route.tangentAt(pr.s);
    const along = Math.sin(o.yaw) * tx + Math.cos(o.yaw) * tz;
    handleCrashes([{ v: { K: { kind: 'bus' }, label: `${o.name}'s bus`, s: pr.s, d: pr.d, targetD: pr.d, dir: along >= 0 ? 1 : -1, v: Math.abs(o.v * along), len: o.len }, n, box: o.box, racer: true }]);
  }
}
const KIND_NAME = { bus: 'bus', truck: 'truck', car: 'car', micro: 'microbus', cng: 'CNG auto-rickshaw' };

// player bounding box (world x/z) used by the traffic collision test
function updatePlayerBox() {
  const ph = player.phys, sp = player.bus.spec;
  player.box = {
    x: ph.pos.x + Math.sin(ph.yaw) * sp.center, z: ph.pos.z + Math.cos(ph.yaw) * sp.center,
    yaw: ph.yaw, hw: sp.W / 2 - 0.04, hl: sp.L / 2 - 0.05,
  };
}

// momentum-based response: heavy trucks barely move, a CNG gets shoved; sideswipes keep most speed
function handleCrashes(crashes) {
  const ph = player.phys, sp = player.bus.spec;
  for (const c of crashes) {
    const v = c.v, n = c.n;
    if (import.meta.env?.DEV) (window.__crashes ||= []).push({ kind: v.K.kind, dir: v.dir, s: Math.round(v.s), d: +v.d.toFixed(2), targetD: +v.targetD.toFixed(2), v: +v.v.toFixed(1), ps: Math.round(player.s), pd: +player.d.toFixed(2), pv: +player.phys.v.toFixed(1), side: !!c.side, turn: !!v.turn, merge: !!v.merge, rest: v.rest?.phase || null });
    if (c.side) {
      // a bus turning off / coming in at a junction (off the corridor): push apart, both stop
      ph.pos.x += n.nx * n.depth; ph.pos.z += n.nz * n.depth;
      const kmh = Math.abs(ph.v) * 3.6;
      ph.v *= 0.3; v.v = 0;
      if (player.crashCool <= 0 && kmh > 8) {
        const dmg = Math.round(Math.min(25000, 300 * kmh) / 100) * 100;
        player.crashes++; player.crashCool = 1.5; addDamage(dmg);
        player.rating = Math.max(1, player.rating - Math.min(1.2, kmh / 40));
        audio.crash(kmh / 3.6); rig.shake = Math.min(1, kmh / 30);
        hud.toast(`Collision with a ${KIND_NAME[v.K.kind]} at ${Math.round(kmh)} km/h! Damage ৳ ${dmg.toLocaleString('en-IN')}`, 'bad');
        crashVoice();
      }
      continue;
    }
    const mA = sp.mass, mB = AI_MASS[v.K.kind] || 2000;
    const wa = (1 / mA) / (1 / mA + 1 / mB), wb = 1 - wa;
    // separate the boxes
    ph.pos.x += n.nx * n.depth * wa; ph.pos.z += n.nz * n.depth * wa;
    const [tx, tz] = route.tangentAt(v.s);
    v.s -= (n.nx * tx + n.nz * tz) * n.depth * wb;
    v.d -= (n.nx * -tz + n.nz * tx) * n.depth * wb;
    // exchange momentum along the contact normal
    const fx = Math.sin(ph.yaw), fz = Math.cos(ph.yaw);
    const va = { x: fx * ph.v, z: fz * ph.v };
    const vb = { x: tx * v.v * v.dir, z: tz * v.v * v.dir };
    const closing = resolveImpulse(va, mA, vb, mB, n, 0.12);
    if (closing <= 0) continue;
    // tyres keep the bus pointing along its heading; the sideways part becomes a small yaw kick
    const newV = va.x * fx + va.z * fz;
    const lat = va.x * -fz + va.z * fx;                       // right-hand component
    const arm = THREE.MathUtils.clamp((c.box.x - player.box.x) * fx + (c.box.z - player.box.z) * fz, -sp.L / 2, sp.L / 2);
    ph.yaw += THREE.MathUtils.clamp(-(12 * arm * lat) / (sp.L * sp.L) * 0.35, -0.06, 0.06);
    ph.v = newV;
    v.v = Math.max(0, (vb.x * tx + vb.z * tz) * v.dir);
    // how bad was it?
    if (player.crashCool > 0) continue;
    const kmh = closing * 3.6;
    if (kmh < 8) {
      audio.crash(1);
      player.crashCool = 0.8;
      // light scrape: the sound is enough, no message
    } else {
      const dmg = Math.round(Math.min(25000, 300 * kmh) / 100) * 100;
      player.crashes++;
      player.crashCool = 1.5;
      player.rating = Math.max(1, player.rating - Math.min(1.2, kmh / 40));
      addDamage(dmg);
      audio.crash(closing);
      rig.shake = Math.min(1, closing / 8);
      hud.toast(`Collision with ${v.label || `a ${KIND_NAME[v.K.kind]}`} at ${Math.round(kmh)} km/h! Damage ৳ ${dmg.toLocaleString('en-IN')}`, 'bad');
      crashVoice();
    }
  }
}

// ---------- driver's seat adjustment (saved per bus type) ----------
const SEAT_LIM = { x: [-0.45, 0.45], y: [-0.3, 0.35], z: [-0.5, 0.45], fov: [50, 100] };
const seatKey = () => (onBus() ? settings.type : settings.vehicle);
function seatOf() { return settings.seats[seatKey()] || (settings.seats[seatKey()] = { x: 0, y: 0, z: 0, fov: 78 }); }
function applySeat() {
  const st = seatOf();
  rig.seat.set(st.x, st.y, st.z);
  rig.seatFov = st.fov;
  for (const k of ['x', 'y', 'z', 'fov']) { const el = $('seat-' + k); if (el && document.activeElement !== el) el.value = st[k]; }
}
function nudgeSeat(k, d) {
  const st = seatOf();
  st[k] = THREE.MathUtils.clamp(+(st[k] + d).toFixed(3), ...SEAT_LIM[k]);
  applySeat();
  seatSaveSoon();
}
let seatTimer = 0;
function seatSaveSoon() { clearTimeout(seatTimer); seatTimer = setTimeout(saveSettings, 400); }
function toggleSeatPanel(force) {
  const el = $('seat');
  const on = force ?? el.style.display !== 'block';
  el.style.display = on ? 'block' : 'none';
  if (on && rig.mode !== 'cabin') rig.setMode('cabin');
}
function initSeatPanel() {
  for (const k of ['x', 'y', 'z', 'fov']) {
    const el = $('seat-' + k);
    el.addEventListener('input', (e) => { seatOf()[k] = +e.target.value; applySeat(); seatSaveSoon(); });
    // give the keyboard back to driving as soon as the slider is released
    el.addEventListener('change', () => el.blur());
    el.addEventListener('pointerup', () => el.blur());
  }
  $('seat-btn').onclick = () => toggleSeatPanel();
  $('gfx-btn').onclick = (e) => { e.currentTarget.blur(); if (state === 'drive') cycleGraphics(); };
  gfxLabel();
  $('seat-close').onclick = () => toggleSeatPanel(false);
  $('seat-reset').onclick = () => { settings.seats[seatKey()] = { x: 0, y: 0, z: 0, fov: 78 }; applySeat(); saveSettings(); };
  document.getElementById('t-seat')?.addEventListener('pointerdown', (e) => { e.preventDefault(); toggleSeatPanel(); });
  // phones: the trip panel is hidden to keep the view clear; tap the place name to show or hide it
  if (IS_TOUCH) $('place')?.addEventListener('pointerdown', () => document.body.classList.toggle('show-trip'));
}

// ---------- the full map (M) ----------
const bigmap = new BigMap();
bigmap.onClose = () => closeMap();
// phones: tap the minimap for the full map
document.getElementById('gpsbox')?.addEventListener('pointerdown', (e) => { if (state === 'drive') { e.preventDefault(); openMap(); } });
// minimap zoom: the + / − buttons on it (and the + / − keys), kept between visits
const MAP_ZOOMS = [0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2, 2.8];
let mapZoomK = MAP_ZOOMS.indexOf(+localStorage.getItem(SAVE('mapZoom')));
if (mapZoomK < 0) mapZoomK = MAP_ZOOMS.indexOf(1);
HUD.zoom = MAP_ZOOMS[mapZoomK];
function zoomMap(dk) {
  mapZoomK = THREE.MathUtils.clamp(mapZoomK + dk, 0, MAP_ZOOMS.length - 1);
  HUD.zoom = MAP_ZOOMS[mapZoomK];
  try { localStorage.setItem(SAVE('mapZoom'), String(HUD.zoom)); } catch { /* private mode */ }
  $('gps-in').disabled = mapZoomK === MAP_ZOOMS.length - 1;
  $('gps-out').disabled = mapZoomK === 0;
}
for (const [id, dk] of [['gps-in', 1], ['gps-out', -1]]) {
  // (not the tap that opens the full map)
  $(id).addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); zoomMap(dk); });
  $(id).addEventListener('click', (e) => e.stopPropagation());
}
zoomMap(0);
let mapPaused = false;
function mapCtx() {
  const ph = player.phys, nm = (p, k) => p[k].split(' (')[0];
  const dir = player.side < 0 ? 1 : -1;
  const stops = settings.mode === 'free' ? [] : passengers?.counters.filter((c) => c.side === -1) || [];
  const next = stops.find((c) => (c.s - player.s) * dir > 20);
  const left = tripLeft();
  const refs = [...new Set(route.segs.map((g) => g.chain.ref).filter((r) => r && !['DHK', 'CTG'].includes(r)))].join(', ');
  const free = settings.mode === 'free';
  return {
    hud, route, stops, st: { x: ph.pos.x, z: ph.pos.z, yaw: ph.yaw, s: player.s, side: player.side }, friends: [...race.friends(), ...ghostCar.friends()],
    title: free ? `🧭 Explore from <span class="bn">${nm(route.startPlace, 'bn')}</span><small>Take any road at a junction — the map follows you</small>`
      : `<span class="bn">${nm(route.startPlace, 'bn')} → ${nm(route.endPlace, 'bn')}</span><small>${nm(route.startPlace, 'en')} → ${nm(route.endPlace, 'en')} · ${Math.round(route.totalKm)} km via ${refs}</small>`,
    // (Explore: how far you have driven; no passengers, so no stops and no destination)
    info: (free ? `Driven <b>${(player.odo || 0).toFixed(0)} km</b>`
      : `Remaining <b>${left.toFixed(0)} km</b>${next ? ` · next stop <b class="bn">${next.bn}</b> (${Math.abs(route.realKm(next.s) - route.realKm(player.s)).toFixed(0)} km)` : ''}`)
      + (free ? `<br><span style="color:#3ddc84">●</span> start · <span style="color:#ff8a1c">●</span> your road ahead · <span style="color:#7d8a96">━</span> driven`
        : `<br><span style="color:#3ddc84">●</span> start · <span style="color:#ff8a1c">●</span> destination / your road · <span style="color:#2ecc71">●</span> stops · <span style="color:#7d8a96">━</span> driven`)
      + `${route.ferries.length ? ' · <span style="color:#4fc3f7">┅</span> ferry' : ''}`
      + `<br><span style="color:#4fae5a">━</span> expressway · <span style="color:#b06ad0">━</span> elevated expressway · <span style="color:#5d6b78">━</span> 4-lane · <span style="color:#3d4954">━</span> 2-lane`,
  };
}
function openMap() {
  if (bigmap.isOpen || !(state === 'drive' || state === 'paused')) return;
  if (state === 'drive') { state = 'paused'; mapPaused = true; audio.horn(false); audio.ctx?.suspend(); }
  bigmap.open(mapCtx());
}
function closeMap() {
  if (!bigmap.isOpen) return;
  bigmap.close();
  if (mapPaused) { mapPaused = false; state = 'drive'; audio.ctx?.resume(); }
}

// ---------- keys ----------
function handleKeys() {
  // M: the full map (the game waits while it is open); Z: sound on / off
  if (input.hit('KeyM') || input.hit('KeyO')) { if (bigmap.isOpen) closeMap(); else openMap(); return; }
  if (bigmap.isOpen) { if (input.hit('Escape')) closeMap(); return; }
  if (input.hit('KeyZ')) { audio.setMuted(!audio.muted); hud.toast(audio.muted ? '🔇 Sound off (Z)' : '🔊 Sound on (Z)', '', 1500); }
  if (input.hit('KeyK')) hud.toast(voice.toggle() ? '🗣️ Helper & passenger voices on (K)' : '🔇 Helper & passenger voices off (K)', '', 2000);
  if (input.hit('KeyB')) {
    if (!music.tracks.length) hud.toast('🎵 No songs yet: add your own in the menu → Music', '', 3000);
    else music.toggle();
  }
  if (input.hit('KeyN') && music.tracks.length) { if (input.has('ShiftLeft', 'ShiftRight')) music.prev(); else music.next(); }
  if (state === 'drive' || state === 'paused') {
    if (input.hit('KeyP') || input.hit('Escape')) togglePause();
  }
  if (state !== 'drive') return;
  if (input.hit('KeyC')) rig.next();
  // seat: Alt + arrows / PgUp / PgDn / [ ]
  if (input.alt && rig.mode === 'cabin') {
    const sp = 0.6 * (1 / 60);
    if (input.has('ArrowLeft')) nudgeSeat('x', -sp);
    if (input.has('ArrowRight')) nudgeSeat('x', sp);
    if (input.has('ArrowUp')) nudgeSeat('z', sp);
    if (input.has('ArrowDown')) nudgeSeat('z', -sp);
    if (input.has('PageUp')) nudgeSeat('y', sp);
    if (input.has('PageDown')) nudgeSeat('y', -sp);
    if (input.has('BracketLeft')) nudgeSeat('fov', -0.6);
    if (input.has('BracketRight')) nudgeSeat('fov', 0.6);
  }
  ['Digit1', 'Digit2', 'Digit3', 'Digit4'].forEach((k, i) => { if (input.hit(k)) rig.setMode(CAM_MODES[[1, 0, 2, 3][i]]); });
  if (input.hit('KeyL')) { player.lights = !player.lights; if (!player.lights) player.high = false; }
  // U: upper dipper (high beam); it needs the headlights, so it switches them on too
  if (input.hit('KeyU')) { player.high = !player.high; if (player.high) player.lights = true; }
  if (input.hit('KeyJ')) player.fog = !player.fog;     // J: fog lights
  if (input.hit('KeyI')) cycleGraphics();               // I: graphics High → Medium → Low
  if (input.hit('KeyV')) {
    const inCab = rig.mode === 'cabin';
    if (inCab) mirrors.hudCabin = !mirrors.hudCabin; else mirrors.hudOn = !mirrors.hudOn;
    hud.toast(`Screen mirrors ${(inCab ? mirrors.hudCabin : mirrors.hudOn) ? 'ON' : 'OFF'}${inCab ? ' in the cab' : ''}`);
  }
  if (input.hit('KeyQ')) { player.indL = !player.indL; player.indR = false; }
  if (input.hit('KeyE')) { player.indR = !player.indR; player.indL = false; }
  if (input.hit('Digit5')) { player.hazard = !player.hazard; hud.toast(player.hazard ? '⚠️ Hazard lights ON (5)' : 'Hazard lights off', '', 1500); }
  if (input.hit('KeyY')) weather?.cycle();
  if (input.hit('KeyT')) {
    const k = TIME_ORDER[(TIME_ORDER.indexOf(settings.time) + 1) % TIME_ORDER.length];
    setTime(k);
    hud.toast(`Time: ${TIMES[k].label} (${TIMES[k].clock}) — the clock keeps running as you drive`);
  }
  if (input.hit('KeyX')) {
    const ph = player.phys;
    if (ph.cruise == null && ph.v > 8) { ph.cruise = ph.v; hud.toast(`Cruise control ${Math.round(ph.v * 3.6)} km/h`); }
    else ph.cruise = null;
  }
  if (input.hit('KeyR')) {
    const lc = route.prof(player.s).laneCenters[0];
    const moved = resetToRightRoad();        // on a wrong road: back to where it went wrong, the right way round
    if (!moved) resetPlayer(player.s, player.side > 0 ? -lc : lc);
    if (player.fuel <= 0) {
      // emergency fuel: only enough to limp to the nearest filling station (ahead if there is one), not a full can
      const sts = route.stations || [];
      const ahead = sts.map((st) => (st.sc - player.s) * player.heading).filter((x) => x > -20);
      const behind = sts.map((st) => Math.abs(st.sc - player.s));
      const dist = ahead.length ? Math.max(0, Math.min(...ahead)) : behind.length ? Math.min(...behind) : 3000;
      const km = dist * (route.totalKm / route.length);
      const l = Math.max(+(tankL() * 0.01).toFixed(1), +((km / kmPerL()) * 1.5 + tankL() * 0.005).toFixed(1));
      player.fuel = l; player.fuelCost += l * fuelPrice() * 1.5; player.fuelWarn = 2;
      const where = `${km < 1 ? Math.round(km * 1000) + ' m' : km.toFixed(1) + ' km'} to the nearest ⛽`;
      hud.toast(onBus() ? `Supervisor brought ${l} L of diesel in a jerrycan — just enough for ${where} (৳ extra)` : `A roadside shop sold you ${l} L of ${fuelName()} in bottles — just enough for ${where} (৳ extra)`, 'bad', 5000);
    }
    if (!moved) hud.toast(onBus() ? 'Bus reset to the road' : 'Back on the road');
  }
  if (input.hit('Equal') || input.hit('NumpadAdd')) zoomMap(1);            // minimap zoom in / out
  if (input.hit('Minus') || input.hit('NumpadSubtract')) zoomMap(-1);
  if (input.hit('KeyH')) traffic.nudge(player);
  if (input.hit('F1')) { const h = $('help'); h.style.display = h.style.display === 'block' ? 'none' : 'block'; }
}

// ---------- music: menu list + in-game player ----------
let lastYTTitle = null;
function renderMusicList() {
  const el = $('music-list');
  el.innerHTML = music.tracks.length ? '' : '<div class="empty">No songs yet. Add MP3/M4A files from your phone or computer.</div>';
  music.tracks.forEach((t, k) => {
    const row = document.createElement('div');
    row.className = 'trk' + (k === music.i && music.playing ? ' on' : '');
    const size = t.kind === 'yt' ? (t.listId && !t.videoId ? 'YouTube playlist' : 'YouTube') : fmtSize(t.size);
    row.innerHTML = `<button title="Play">${k === music.i && music.playing ? '⏸' : '▶'}</button><span></span><small>${size}</small><button title="Remove">✕</button>`;
    row.querySelector('span').textContent = (t.kind === 'yt' ? '📺 ' : '') + t.name;
    const [pb, xb] = row.querySelectorAll('button');
    pb.onclick = () => { if (k === music.i) music.toggle(); else music.play(k); };
    xb.onclick = () => music.remove(t.id);
    el.appendChild(row);
  });
}
function updateMusicBox() {
  const has = music.tracks.length > 0;
  $('musicbox').style.display = has && state !== 'menu' ? 'block' : 'none';
  $('mus-title').textContent = music.current ? `${music.isYT ? '📺' : '🎵'} ${music.nowTitle || music.current.name}` : '🎵 Press ▶ to play your songs';
  $('mus-play').textContent = music.playing ? '⏸' : '▶';
}
function initMusicUI() {
  $('music-add').onclick = () => $('music-file').click();
  $('music-file').onchange = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    const n = await music.add(files);
    hud.toast(n ? `🎵 Added ${n} song${n > 1 ? 's' : ''}` : 'Those files are not audio files', n ? 'good' : 'bad', 2500);
  };
  const addYT = async () => {
    const v = $('yt-url').value;
    if (!parseYouTube(v)) { hud.toast('That is not a YouTube song or playlist link', 'bad', 2800); return; }
    const rec = await music.addYouTube(v);
    $('yt-url').value = '';
    $('yt-url').blur();
    hud.toast(rec.listId && !rec.videoId ? '📺 YouTube playlist added' : '📺 YouTube song added', 'good', 2500);
  };
  $('yt-add-btn').onclick = addYT;
  $('yt-url').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') addYT(); });
  $('yt-close').onclick = () => music.ytStop();
  $('music-auto').checked = music.auto;
  $('music-auto').onchange = (e) => { music.auto = e.target.checked; music.save(); };
  $('music-shuffle').checked = music.shuffle;
  $('music-shuffle').onchange = (e) => { music.shuffle = e.target.checked; music.save(); };
  $('mus-prev').onclick = () => music.prev();
  $('mus-next').onclick = () => music.next();
  $('mus-play').onclick = () => music.toggle();
  $('mus-vol').value = music.vol;
  $('mus-vol').oninput = (e) => music.setVolume(+e.target.value);
  for (const id of ['mus-prev', 'mus-next', 'mus-play', 'mus-vol']) $(id).addEventListener('pointerup', (e) => e.currentTarget.blur());
  music.onChange((kind, m, info) => {
    renderMusicList(); updateMusicBox();
    if (kind === 'track' && state === 'drive' && !music.isYT) hud.toast(`🎵 ${music.current.name}`, '', 2200);
    if (kind === 'ytplay' && music.nowTitle !== lastYTTitle) { lastYTTitle = music.nowTitle; if (state === 'drive') hud.toast(`📺 ${music.nowTitle}`, '', 2500); }
    if (kind === 'error') hud.toast(`📺 ${info}`, 'bad', 4000);
  });
  renderMusicList();
}

function togglePause() {
  if (state === 'drive') { state = 'paused'; $('pause').style.display = 'flex'; audio.horn(false); audio.ctx?.suspend(); music.hold(true); }
  else if (state === 'paused') { state = 'drive'; $('pause').style.display = 'none'; audio.ctx?.resume(); music.hold(false); }
}

// ---------- menu ----------
function buildMenu() {
  renderOps();
  renderGarage();
  renderVehicles();
  initSpeedCode();
  const times = $('times');
  TIME_ORDER.forEach((k, i) => {
    const b = document.createElement('button');
    b.className = k === settings.time ? 'sel' : '';
    b.innerHTML = `${TIMES[k].label}<small>${TIMES[k].clock}</small>`;
    b.onclick = () => { selectSeg(times, b); setTime(k); saveSettings(); };
    times.appendChild(b);
  });
  // the trip picker: map of Bangladesh + From / To (rebuilding the world takes a moment, so wait for the clicks to stop)
  let tripT = 0;
  tripMenu = initTripMenu({ net, settings, onChange: () => {
    // in a race room only the host picks the route
    if (race.inRoom && race.room?.trip && !race.isHost) {
      settings.trip = { ...race.room.trip }; settings.mode = 'trip'; tripMenu.render();
      hud.toast('🏁 The race host picks the route', '', 2500);
    }
    if (race.inRoom && race.isHost && settings.mode !== 'free') race.setTrip(settings.trip);
    saveSettings(); clearTimeout(tripT); tripT = setTimeout(changeTrip, 250);
  } });
  for (const id of ['traffic', 'quality']) {
    const el = $(id);
    el.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('sel', String(id === 'traffic' ? settings.traffic : settings.quality) === b.dataset.v);
      b.onclick = () => {
        selectSeg(el, b);
        if (id === 'traffic') settings.traffic = +b.dataset.v;
        else { settings.quality = b.dataset.v; settings.qualityManual = true; applyQuality(); gfxLabel(); }
        saveSettings();
      };
    });
  }
  $('start').onclick = startDrive;
  // career: company bank, stats and feedback
  renderCompany();
  $('stats-open').onclick = () => { renderStats(); $('stats').style.display = 'flex'; };
  $('stats-close').onclick = () => ($('stats').style.display = 'none');
  $('stats-reset').onclick = () => {
    if (!confirm('Reset your company? Your bank balance, bought buses and all stats go back to the start. This cannot be undone.')) return;
    career.resetAll();
    if (!career.owns(settings.type)) { settings.type = career.ownedType(settings.type); createPlayerBus(); applySeat(); saveSettings(); }
    renderGarage(); renderCompany(); renderStats();
  };
  const feedback = () => window.open(feedbackURL({ type: onBus() ? BUS_TYPES[settings.type]?.name : PERSONAL[settings.vehicle].name, route: `${settings.trip.from} → ${settings.trip.to}`, opName: settings.op.en,
    where: state === 'paused' ? `${route.realKm(player.s).toFixed(0)} km from ${settings.trip.from}` : '' }), '_blank', 'noopener');
  $('feedback-menu').onclick = feedback;
  $('feedback-pause').onclick = feedback;
  $('about-open').onclick = () => ($('about').style.display = 'flex');
  $('about-close').onclick = () => ($('about').style.display = 'none');
  $('resume').onclick = togglePause;
  $('to-menu').onclick = () => { togglePause(); toMenu(); };
  // after a trip the bus stays where it arrived: "Return trip" drives back from there
  $('again').onclick = () => { $('arrival').style.display = 'none'; changeTrip(); tripMenu?.render(); startDrive(); };
  $('arr-menu').onclick = () => { $('arrival').style.display = 'none'; toMenu(); };
}
// ---------- the vehicle: the bus, or your own car / SUV / motorbike ----------
const VEH_ICON = { bus: '🚌', car: '🚗', suv: '🚙', bike: '🏍️' };
function renderVehicles() {
  const el = $('vehicles');
  el.innerHTML = '';
  for (const k of ['bus', 'car', 'suv', 'bike']) {
    const b = document.createElement('button');
    b.className = k === settings.vehicle ? 'sel' : '';
    b.innerHTML = k === 'bus' ? `${VEH_ICON.bus} Bus<small>passengers, fares, your company</small>` : `${VEH_ICON[k]} ${PERSONAL[k].name}<small>${PERSONAL[k].desc}</small>`;
    b.onclick = () => {
      if (settings.vehicle === k) return;
      settings.vehicle = k; createPlayerBus(); applySeat(); saveSettings();
      renderVehicles(); renderSpeedCode(); lbTab = null; renderRouteBoard();
      if (race.inRoom) race.hello(raceMe());
    };
    el.appendChild(b);
  }
  $('bus-only').style.display = onBus() ? '' : 'none';
  const pe = $('paints');
  pe.style.display = onBus() ? 'none' : 'flex';
  if (onBus()) return;
  pe.innerHTML = '<span>Colour</span>';
  paintsFor(settings.vehicle).forEach(([name, hex], i) => {
    const b = document.createElement('button');
    b.title = name;
    b.style.background = `#${hex.toString(16).padStart(6, '0')}`;
    b.className = (settings.paints[settings.vehicle] || 0) === i ? 'sel' : '';
    b.onclick = () => { settings.paints[settings.vehicle] = i; createPlayerBus(); saveSettings(); renderVehicles(); if (race.inRoom) race.hello(raceMe()); };
    pe.appendChild(b);
  });
}

// ---------- career: garage, company card, stats ----------
function renderGarage() {
  const types = $('types');
  types.innerHTML = '';
  const order = Object.keys(BUS_TYPES).sort((a, b) => (BUS_PRICES[a] ?? 0) - (BUS_PRICES[b] ?? 0));
  for (const k of order) {
    const t = BUS_TYPES[k], own = career.owns(k), price = BUS_PRICES[k] ?? 0;
    const b = document.createElement('button');
    b.className = `${k === settings.type ? 'sel' : ''} ${own ? '' : 'locked'} ${!own && career.balance < price ? 'poor' : ''}`;
    b.innerHTML = `${t.name}<small>${t.desc}</small><span class="price ${own ? 'own' : ''}">${own ? '✓ Available' : `🔒 ${taka(price)}`}</span>`;
    b.title = own ? '' : `Game price ${taka(price)} (a real one costs about ${REAL_PRICE[k] || '—'})`;
    b.onclick = () => {
      if (!own) {
        if (career.balance < price) { hud.toast(`🔒 ${t.name} costs ${taka(price)} — your company has ${taka(career.balance)}. Finish trips to earn more.`, 'bad', 3800); return; }
        if (!confirm(`Buy the ${t.name} for ${taka(price)}?\nYour bank: ${taka(career.balance)} → ${taka(career.balance - price)}`)) return;
        career.buy(k);
        hud.toast(`🚌 New bus! The ${t.name} is in your garage.`, 'good', 3500);
        renderCompany();
      }
      settings.type = k; createPlayerBus(); applySeat(); saveSettings();
      renderGarage();
      renderSpeedCode();
    };
    types.appendChild(b);
  }
}
function renderCompany() {
  const el = $('co-balance');
  if (el) { el.textContent = taka(career.balance); el.style.color = career.balance < 0 ? '#ff8a80' : ''; }
  if ($('types')?.children.length) renderGarage();
}
function renderStats() {
  const s = career.stats, row = (k, v) => `<div class="row"><span>${k}</span><b>${v}</b></div>`;
  $('stats-body').innerHTML = [
    row('Company bank', taka(career.balance)),
    row('Buses available', Object.keys(BUS_TYPES).filter((k) => career.owns(k)).map((k) => BUS_TYPES[k].name).join(', ')),
    row('Trips completed', s.trips),
    row('Kilometres driven', `${Math.round(s.km).toLocaleString('en-IN')} km`),
    row('Passengers carried', s.passengers.toLocaleString('en-IN')),
    row('Money earned (fares + tips)', taka(s.income)),
    row('Total profit', taka(s.profit)),
    row('Best trip profit', s.bestProfit == null ? '—' : taka(s.bestProfit)),
    row('Best passenger rating', s.trips ? `${'★'.repeat(Math.round(s.bestRating))}${'☆'.repeat(5 - Math.round(s.bestRating))}` : '—'),
    ...Object.entries(s.fastest).filter(([, v]) => v != null).map(([k, v]) => {
      const [a, b] = k === 'ctg' ? ['Dhaka', 'Chattogram'] : k === 'dhk' ? ['Chattogram', 'Dhaka'] : k.split('>');
      return row(`Fastest ${a} → ${b}`, fmtDuration(v));
    }),
    row('Crashes', s.crashes),
    row('Fines & damage paid', taka(s.fines)),
  ].join('');
}
function renderOps() {
  const ops = $('ops');
  ops.innerHTML = '';
  for (const op of OPERATORS) {
    const el = document.createElement('div');
    el.className = 'op' + (op === settings.op ? ' sel' : '');
    const [c, ctx] = makeCanvas(480, 118);
    if (op.custom) {
      const r = op.custom.regions.left.on ? op.custom.regions.left : op.custom.regions.right;
      ctx.drawImage(op.custom.img, r.x, r.y, r.w, r.h, 0, 0, 480, 118);
    } else paintSide(ctx, 480, 118, BUS_TYPES.coach, op, false);
    el.appendChild(c);
    const nm = document.createElement('div');
    nm.className = 'nm';
    nm.innerHTML = op.custom
      ? `<span>${op.en}</span><span><span class="del" data-a="edit">edit</span><span class="del" data-a="del">delete</span></span>`
      : `<span>${op.en}</span><span class="bn">${op.bn}</span>`;
    el.appendChild(nm);
    el.onclick = async (e) => {
      const a = e.target.dataset?.a;
      if (a === 'del') {
        if (!confirm(`Delete skin "${op.bn}"?`)) return;
        await deleteSkin(op.custom.rec.id);
        OPERATORS.splice(OPERATORS.indexOf(op), 1);
        if (settings.op === op) { settings.op = OPERATORS[0]; createPlayerBus(); }
        renderOps();
        return;
      }
      if (a === 'edit') {
        openSkinEditor((nop) => { OPERATORS[OPERATORS.indexOf(op)] = nop; settings.op = nop; createPlayerBus(); renderOps(); }, op.custom.rec);
        return;
      }
      settings.op = op;
      createPlayerBus();
      renderOps();
      saveSettings();
      renderSpeedCode();
    };
    ops.appendChild(el);
  }
  const add = document.createElement('div');
  add.className = 'op add';
  add.innerHTML = '<b>＋</b>Import skin<br><small>your own image (BUSSID / ETS2 template or bus photo)</small>';
  add.onclick = () => openSkinEditor((nop) => { OPERATORS.push(nop); settings.op = nop; createPlayerBus(); renderOps(); });
  ops.appendChild(add);
}

function selectSeg(parent, btn) { parent.querySelectorAll('button').forEach((x) => x.classList.remove('sel')); btn.classList.add('sel'); }

function toMenu() {
  // left mid-trip: the bus stays where it stopped, and the next trip starts from there
  const wasDriving = state === 'drive' || state === 'paused';
  if (wasDriving && !(player.arriveT > 0.8)) saveBusPosition();
  state = 'menu';
  raceRun = false; unlimitedRun = false; convoyRun = false;
  ghostCar.cancel(); ghostCar.stop(); $('ghost-gap').style.display = 'none';
  raceUI?.board(false);
  $('menu').style.display = 'block';
  hud.show(false);
  // in a race room: back to the room's route (the host's next pick is the next race)
  if (race.inRoom && race.room?.trip && !race.isHost) { settings.trip = { ...race.room.trip }; settings.mode = 'trip'; }
  if (race.inRoom && race.isHost && settings.mode !== 'free') race.setTrip(settings.trip);
  raceUI?.render();
  audio.horn(false);
  updateMusicBox();
  tripMenu?.render();
  changeTrip();
  rig.setMode('chase');
}

function startDrive(isRace = false) {
  if (isRace !== true) raceRun = false;          // the START button: a practice / solo trip
  if (!raceRun) { unlimitedRun = false; convoyRun = false; }
  if (police) police.off = unlimitedRun;
  hud.unlimited = unlimitedRun;
  audio.init();
  music.attach(audio.ctx);
  voice.init(audio.ctx, audio.master, () => audio.muted);
  audio.resume();
  saveSettings();
  if (IS_TOUCH) {
    // full screen + landscape on phones (ignored where the browser doesn't allow it)
    document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  }
  undoPerfSteps(); gfxLabel();       // (a new drive starts at the full chosen level)
  applyQuality();
  // (a race: every racer the same pool, vehicle by vehicle, so they can share one traffic)
  const want = raceRun ? (unlimitedRun ? RACE_TRAFFIC_UNL : RACE_TRAFFIC) : settings.traffic, opKey = raceRun ? (unlimitedRun ? 'race-unl' : 'race') : OPERATORS.length;
  if (traffic.list.length !== want || traffic.opCount !== opKey) {
    trimTraffic(0);                 // (free the old vehicles: rebuilding without this filled up a phone's memory)
    traffic = new Traffic(route, scene, want, settings.op.id, audio, facilities.gates, { builtinOnly: raceRun }); traffic.camera = camera;
    traffic.opCount = opKey;
    linkTraffic();
  }
  restartTrip();
  beginRun();
  camera.clearViewOffset();
  rig.setMode('chase');
  $('menu').style.display = 'none';
  hud.show(true);
  state = 'drive';
  if (music.auto && music.tracks.length && !music.playing) music.play();
  updateMusicBox();
  perf.t = 0; perf.n = 0; perf.warm = 0; perf.slow = 0;
  const nm = (p, k) => p[k].split(' (')[0];
  const via = [...new Set(route.segs.map((g) => g.chain.ref))].join(', ');
  hud.toast(`${onBus() ? `<span class="bn">${settings.op.bn}</span> · ${BUS_TYPES[settings.type].name}${speedUnlocked() ? ' · ⚡ 160 km/h' : ''}` : `${settings.vehicle === 'bike' ? '🏍️' : '🚗'} ${PERSONAL[settings.vehicle].name} <small>${PERSONAL[settings.vehicle].desc}</small>`}<br><small>${nm(route.startPlace, 'en')} → ${nm(route.endPlace, 'en')} via ${via}. Drive on the LEFT.${IS_TOUCH ? ' Turn the wheel, hold GAS / BRAKE.' : ' Mirrors: V · Refuel: F'}</small>`, 'good', 5000);
  voice.say('helper.depart', { place: nm(route.endPlace, 'bn').split(' ')[0], placeEn: nm(route.endPlace, 'en') });
}

// ---------- automatic graphics reduction on slow devices ----------
const perf = { t: 0, n: 0, steps: 0, warm: 0, slow: 0 };
function autoPerf(dt) {
  // only when the player hasn't picked a Graphics level, and not in the first seconds (shader compiling and loading stutter)
  if (settings.qualityManual) return;
  perf.warm += dt;
  if (perf.warm < 10) return;
  // (a single long frame — a turn at a junction rebuilding the road, a block of town loading — is not a slow
  // device: it is left out, so only steady slowness counts)
  // (the frame's real length: the game's dt is capped at 50 ms)
  const now = performance.now(), raw = perf.last ? (now - perf.last) / 1000 : dt;
  perf.last = now;
  if (raw > 0.15) return;
  perf.t += raw; perf.n++;
  if (perf.t < 4) return;
  const fps = perf.n / perf.t;
  perf.t = 0; perf.n = 0;
  // A steady ~30 fps is the browser's own cap (iPhone Low Power Mode and the like); lower graphics wouldn't help.
  // Only a device that stays well below that for 12 s gets lighter settings.
  perf.slow = fps < 26 ? perf.slow + 1 : 0;
  // smooth again for 20 s (e.g. past a heavy town, out of the rain): give back the last thing taken away
  // (until it has to ease off again after giving something back: then the device is on the edge, and it stays
  // where it is rather than switching back and forth)
  perf.fast = fps >= 50 ? (perf.fast || 0) + 1 : 0;
  if (perf.fast >= 5 && perf.done?.length && !perf.settled) {
    perf.fast = 0; perf.restored = true;
    perf.done.pop().undo();
    gfxAuto(perf.done.length ? '🖥 Auto ↓' : `🖥 ${GFX_NAME[settings.quality]}`);
    if (!perf.done.length) hud.toast('🖥 Graphics back to full', '', 2000);
    return;
  }
  if (perf.slow < 3) return;
  perf.slow = 0;
  // the least visible first: mirror refresh, then shadow detail, then a little sharpness (never blurry: the
  // picture stays at least 1 pixel per screen pixel), and the screen mirrors only as the very last step
  perf.done ||= [];
  if (perf.restored) perf.settled = true;
  const step = PERF_STEPS.find((x) => !perf.done.includes(x) && x.applies());
  if (!step) return;
  step.do();
  perf.done.push(step);
  gfxAuto('🖥 Auto ↓');
  hud.toast(`Graphics eased a little for smoother driving (${Math.round(fps)} fps) · press <b>I</b> (or 🖥) to pick your own`, '', 4000);
}
// put back everything the automatic easing took away (a new trip, or the player picks a level)
function undoPerfSteps() { for (const st of (perf.done || []).reverse()) st.undo(); perf.done = []; perf.slow = 0; perf.fast = 0; perf.restored = perf.settled = false; }
function gfxAuto(text) { const gb = document.getElementById('gfx-btn'); if (gb) gb.textContent = text; }
const setShadow = (n) => { if (sky.sun.shadow.mapSize.x === n) return; sky.sun.shadow.mapSize.set(n, n); sky.sun.shadow.map?.dispose(); sky.sun.shadow.map = null; };
const setPR = (r) => { renderer.setPixelRatio(r); renderer.setSize(innerWidth, innerHeight); };
const PERF_STEPS = [
  // a race: fewer vehicles first (they cost the most), 8 at a time; the next race starts with the full pool again
  ...[0, 1, 2].map(() => ({ applies: () => raceRun && traffic.list.length > RACE_TRAFFIC_MIN, do() { trimTraffic(Math.max(RACE_TRAFFIC_MIN, traffic.list.length - 8)); }, undo() {} })),
  { applies: () => !mirrors.lowRes, do() { mirrors.lowRes = true; }, undo() { mirrors.lowRes = mirrors_defaultOff; } },
  { applies: () => sky.sun.shadow.mapSize.x > 2048, do() { this.was = sky.sun.shadow.mapSize.x; setShadow(2048); }, undo() { setShadow(this.was); } },
  { applies: () => sky.sun.shadow.mapSize.x > 1024, do() { this.was = sky.sun.shadow.mapSize.x; setShadow(1024); }, undo() { setShadow(this.was); } },
  { applies: () => renderer.getPixelRatio() > 1.0, do() { this.was = renderer.getPixelRatio(); setPR(Math.max(1.0, this.was - 0.25)); }, undo() { setPR(this.was); } },
  { applies: () => renderer.getPixelRatio() > 1.0, do() { this.was = renderer.getPixelRatio(); setPR(Math.max(1.0, this.was - 0.25)); }, undo() { setPR(this.was); } },
  { applies: () => mirrors.hudOn, do() { mirrors.hudOn = false; }, undo() { mirrors.hudOn = true; } },
];

// ---------- leaderboard and ghost: a drive that counts ----------
// It counts when it starts at the origin terminal of a trip (not out on the road) and isn't an ⚡ Unlimited race.
const vehLabel = () => (onBus() ? `${settings.op.en} · ${BUS_TYPES[settings.type]?.name || settings.type}${speedUnlocked() ? ' ⚡160' : ''}` : PERSONAL[settings.vehicle].name);
const ghostLook = () => (onBus() ? { type: settings.type, op: settings.op.id } : { type: settings.vehicle, paint: paintOf() });
const runClass = () => (!onBus() ? 'own' : raceRun && !convoyRun ? 'bus-np' : 'bus');
function beginRun() {
  const counts = settings.mode !== 'free' && settings.trip.from !== '@here' && !unlimitedRun && !!destTerminal();
  player.run = counts ? { route: `${settings.trip.from}>${settings.trip.to}`, cls: runClass(), km: Math.round(route.totalKm), veh: vehLabel() } : null;
  $('ghost-gap').style.display = 'none';
  // the ghost: solo drives only (in a race or convoy your friends are there)
  const key = counts && !raceRun ? ghostKey(player.run.route, player.run.cls) : null;
  ghostCar.begin(key, { look: ghostLook(), play: settings.ghost !== false }).then((best) => {
    if (best && state === 'drive' && player.run?.route === best.id.split('|')[0]) hud.toast(`👻 Your best run is on the road with you: <b>${fmtRace(best.time)}</b><br><small>Beat the ghost bus to the terminal</small>`, 'good', 4500);
  });
}
const fmtGap = (a) => (a < 60 ? `${a.toFixed(1)} s` : fmtRace(a));
function ghostHud() {
  const el = $('ghost-gap');
  if (!ghostCar.play || state !== 'drive') { el.style.display = 'none'; return; }
  const g = player.side < 0 && !route.rerouted ? ghostCar.gap(player.elapsed, player.s) : null;
  el.style.display = 'block';
  el.innerHTML = g == null ? `👻 <small>your best</small> <b>${fmtRace(ghostCar.play.time)}</b>`
    : `👻 <b class="${g > 0 ? 'behind' : 'ahead'}">${g > 0 ? '+' : '−'}${fmtGap(Math.abs(g))}</b> <small>${g > 0 ? 'behind' : 'ahead of'} your best</small>`;
}
function finishRun() {
  // (a race or convoy: the race clock, the same as the results — pausing doesn't stop your friends)
  const run = player.run, time = raceRun && race.inRace ? race.raceTime() : player.elapsed, dmg = player.damage || 0;
  player.run = null;
  ghostCar.stop();
  $('ghost-gap').style.display = 'none';
  $('arr-board').style.display = 'none';
  if (!run || time < 20) { ghostCar.cancel(); return; }
  ghostCar.finish(time).then((g) => {
    if (!g?.saved) return;
    hud.toast(g.prev == null ? `👻 Run saved — next time you race your own ghost (${fmtRace(time)})` : `👻 New best run! <b>${fmtRace(g.prev - time)}</b> faster than your ghost`, 'good', 4500);
    renderRouteBoard();
  });
  arrivalBoard(run, time, dmg);
}
const zEn = (k) => net.zillas.get(k)?.en || k;
const lbTitle = (route, cls) => { const [a, b] = route.split('>'); return `<div class="lb-h">🏆 Leaderboard <small>${CLASSES[cls].icon} ${CLASSES[cls].en} · ${zEn(a)} → ${zEn(b)}</small></div>`; };
function keepKeys(el) { el.addEventListener('keydown', (e) => e.stopPropagation()); el.addEventListener('keyup', (e) => e.stopPropagation()); }
// the arrival card: post the time (asks for a name the first time), then the table
async function arrivalBoard(run, time, dmg) {
  const el = $('arr-board');
  if (!BOARD_URL) return;
  el.style.display = 'block';
  const title = lbTitle(run.route, run.cls);
  const post = async () => {
    el.innerHTML = `${title}<div class="lb-msg">Posting your time…</div>`;
    try {
      const b = await postTime({ ...run, time, dmg });
      const score = b.score ?? time;
      const you = b.you ? ` — <b>#${b.you.rank}</b> of ${b.count}` : '';
      const msg = b.improved ? (b.prev == null ? `🏆 Your first score on this route${you}` : `🏆 New personal best, ${fmtRace(b.prev - score)} better${you}`)
        : `Your best stays ${fmtRace(b.you?.score ?? b.you?.time)}${you}`;
      el.innerHTML = `${title}<div class="lb-msg${b.improved ? ' good' : ''}">${msg}</div>${scoreLine(time, dmg, b.dmgSec)}${boardRows(b)}`;
    } catch (e) {
      el.innerHTML = `${title}<div class="lb-msg bad">Couldn't post the time (${e.message === 'slow down' ? 'too soon after the last one' : e.message === 'bad time' ? 'that is faster than any vehicle can drive this route' : 'the leaderboard server did not answer'})</div>`;
    }
  };
  if (playerName()) { post(); return; }
  let b = null;
  try { b = await getBoard(run.route, run.cls); } catch { /* offline: the name box still shows */ }
  el.innerHTML = `${title}${boardRows(b, { limit: 5 })}<div class="lb-post"><input id="lb-name" maxlength="18" placeholder="Your name for the leaderboard" autocomplete="off" spellcheck="false"><button class="btn" id="lb-send">🏆 Post ${fmtRace(time + dmgPenalty(dmg))}</button></div>${scoreLine(time, dmg)}`;
  const inp = $('lb-name');
  keepKeys(inp);
  const send = () => {
    const nm = inp.value.trim();
    if (!nm) { inp.focus(); return; }
    localStorage.setItem(SAVE('name'), nm);
    if ($('race-name')) $('race-name').value = nm;
    post();
  };
  $('lb-send').onclick = send;
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
}
// the menu: the top times on the chosen route, and your ghost
let lbTab = null;
async function renderRouteBoard() {
  const el = $('route-board');
  if (!el || state !== 'menu') return;
  const { from, to } = settings.trip;
  if (settings.mode === 'free' || from === '@here' || from === to || !net.zillas.has(from) || !net.zillas.has(to)) { el.style.display = 'none'; return; }
  const routeKey = `${from}>${to}`, own = onBus() ? 'bus' : 'own', cls = lbTab || own;
  const token = (renderRouteBoard.t = {});
  const ghostT = await ghostCar.best(ghostKey(routeKey, own));
  if (token !== renderRouteBoard.t) return;
  const ghostOn = settings.ghost !== false;
  const ghost = `<div class="lb-ghost"><span>👻 ${ghostT != null ? `Ghost of your best run <b>${fmtRace(ghostT)}</b> <small>drives with you</small>` : '<small>Finish this route from the terminal and your best run comes back as a ghost bus to race</small>'}</span>${ghostT != null ? `<button id="ghost-toggle" class="${ghostOn ? 'on' : ''}">${ghostOn ? 'On' : 'Off'}</button>` : ''}</div>`;
  const tabs = `<div class="lb-tabs">${Object.entries(CLASSES).map(([k, c]) => `<button data-c="${k}" class="${k === cls ? 'sel' : ''}" title="${c.en}">${c.icon}</button>`).join('')}</div>`;
  const head = `<div class="lb-h">🏆 Top scores <small>${CLASSES[cls].en} · time + crash damage</small>${tabs}</div>`;
  const draw = (body) => {
    el.style.display = 'block';
    el.innerHTML = (BOARD_URL ? head + body : '') + ghost;
    for (const b of el.querySelectorAll('.lb-tabs button')) b.onclick = () => { lbTab = b.dataset.c; renderRouteBoard(); };
    const g = $('ghost-toggle');
    if (g) g.onclick = () => { settings.ghost = settings.ghost === false; saveSettings(); renderRouteBoard(); };
  };
  if (!BOARD_URL) { draw(''); return; }
  draw('<div class="lb-msg">Loading…</div>');
  let b = null, err = false;
  try { b = await getBoard(routeKey, cls); } catch { err = true; }
  if (token !== renderRouteBoard.t) return;
  draw(err ? '<div class="lb-msg">The leaderboard is offline right now</div>' : boardRows(b, { limit: 5 }));
}

// ---------- racing with friends ----------
let raceT = 0, raceMapT = 0;
function raceRemainKm() { return tripLeft(); }
function raceFrame(dt) {
  if (!race.code) { if (raceRun) { raceRun = false; unlimitedRun = false; convoyRun = false; } raceUI?.board(false); return; }
  const ph = player.phys, sending = raceRun && race.inRace && (state === 'drive' || state === 'paused' || state === 'arrived');
  race.update(dt, { bus: player.bus, phys: ph, remainKm: raceRemainKm(), night: sky.night, camera, send: sending, traffic: state === 'drive' ? traffic : null,
    flags: { head: player.lights, high: player.high, fog: player.fog, brake: ph.brake > 0.1 || input.handbrake, indL: lampL(), indR: lampR(), reverse: ph.gear < 0 } });
  if (raceRun) raceUI.countdown(race.countdown(), {
    onBeep: (go) => { audio.tick(true); if (go) setTimeout(() => audio.tick(false), 120); },
    onGo: () => { player.elapsed = 0; player.driven = 0; },
  });
  raceT -= dt;
  if (raceT <= 0) { raceT = 0.5; raceUI.board(raceRun && race.inRace && state !== 'menu', raceRemainKm(), cpInfo()); }
  // the big map pauses your bus, but your friends keep driving: keep their dots moving
  raceMapT -= dt;
  if (bigmap.isOpen && race.inRace && raceMapT <= 0) { raceMapT = 0.5; bigmap.update(mapCtx()); }
}
// the host started the race (or started it again): everyone in the room goes to the start terminal
function startRace(room) {
  if (!room?.trip || !room.grid?.includes(race.you)) return;
  for (const id of ['arrival', 'pause', 'stats', 'about']) $(id).style.display = 'none';
  if (bigmap.isOpen) closeMap();
  settings.trip = { from: room.trip.from, to: room.trip.to };
  settings.mode = 'trip';
  raceRun = true;
  unlimitedRun = room.mode === 'unlimited';
  convoyRun = room.mode === 'convoy';
  tripMenu?.render();
  changeTrip();
  startDrive(true);
  const s = Math.max(0, Math.round(race.countdown() / 1000));
  const where = `<span class="bn">${net.zillas.get(room.trip.from)?.bn} → ${net.zillas.get(room.trip.to)?.bn}</span>`;
  hud.toast(convoyRun
    ? `🚌🚌 Convoy ${race.code}: ${where}<br><small>Leaves in ${s} s — drive there together, pick up passengers on the way</small>`
    : `${unlimitedRun ? '⚡ <b>UNLIMITED</b> ' : '🏁 '}Race ${race.code}: ${where}<br><small>Starts in ${s} s — first bus to stop in the destination terminal wins</small>`, 'good', 5000);
}
// the room's route, for everyone but the host (the host's own menu choice is the room's route)
function applyRoomTrip() {
  const t = race.room?.trip;
  if (!t || race.isHost || state !== 'menu') return;
  if (settings.trip.from === t.from && settings.trip.to === t.to && settings.mode !== 'free') return;
  settings.trip = { from: t.from, to: t.to };
  settings.mode = 'trip';
  saveSettings();
  tripMenu?.render();
  clearTimeout(applyRoomTrip.t);
  applyRoomTrip.t = setTimeout(changeTrip, 250);
}
function initRace() {
  raceUI = initRaceUI({ race, net, me: raceMe, tripOf: (t) => { const p = net.trip(t.from, t.to); return p && { km: net.pathKm(p) }; } });
  race.on('room', applyRoomTrip);
  race.on('change', () => {
    // a fresh room (or a new host): the host's route becomes the race route
    if (race.isHost && race.connected && race.room?.phase !== 'race' && settings.mode !== 'free' && settings.trip.from !== '@here'
      && (race.room?.trip?.from !== settings.trip.from || race.room?.trip?.to !== settings.trip.to)) race.setTrip(settings.trip);
  });
  race.on('start', startRace);
  race.on('results', () => raceUI.renderResults());
  // an invite link (?race=CODE)
  const q = new URLSearchParams(location.search);
  if (q.get('race')) raceUI.invite(q.get('race'), q.get('by'));
}

// ---------- main loop ----------
let last = performance.now();
let hudT = 0, menuT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  input.update(dt);
  touch.update(dt);
  touch.show(state === 'drive');
  handleKeys();
  if (state === 'drive') autoPerf(dt);
  const night = sky.night;
  const ph = player.phys;

  if (state !== 'drive') cpWarn(0);             // (the off-road countdown only shows while driving)
  if (state === 'drive') {
    player.elapsed += dt;
    // odometer, in real km (each road counts its own real length, like the route's km)
    { const c = route.segAt(player.s).chain; player.odo = (player.odo || 0) + Math.abs(ph.v) * dt * (c.km / c.length); }
    // game metres actually driven (what the speedometer measures) -> the trip's average speed
    player.driven = (player.driven || 0) + Math.abs(ph.v) * dt;
    player.crashCool -= dt;
    // game clock: 12 minutes per real minute, so a full Dhaka–Chattogram run takes most of a day
    player.clockMin += dt / 5;
    const hr = player.clockMin / 60;
    if (Math.abs(((hr % 24) + 24) % 24 - sky.hour) > 0.02) { sky.setHour(hr); applyNight(); }
    // two physics substeps for stability
    const raceHold = raceRun && race.countdown() > 0;       // on the grid, waiting for the green light
    for (let k = 0; k < 2; k++) {
      ph.unlimited = unlimitedRun;
      ph.race = raceRun && !convoyRun;
      ph.pickup = settings.mode === 'trip' && !raceRun;
      ph.update(dt / 2, { throttle: player.fuel > 0 && !player.refuelling && !(player.resting > 0) && !raceHold ? input.throttle : 0, brake: input.brake, steer: input.steer, handbrake: input.handbrake || player.refuelling || player.resting > 0 || raceHold });
      constrain(dt / 2);
    }
    placeBusModel(dt);
    ghostCar.record(player.elapsed, player.bus, ph, player.s);
    ghostCar.update(player.elapsed, camera, ph.pos);
    junctionLogic();
    extendFree();
    turnBack(dt);
    tollLogic(dt);
    fuelLogic(dt);
    ferryLogic();
    voiceLogic(dt);
    passengers.update(dt, input);
    police?.update(dt, input, sky.hour);
    restLogic(dt);
    indicatorLogic(dt);
    facilities.update(dt);
    updatePlayerBox();
    const dimAI = sky.hour > 17.4 || sky.hour < 6.4 || (player.weather?.fog ?? 0) > 0.45 || (player.weather?.rain ?? 0) > 0.6;   // lights on in fog / heavy rain
    raceTraffic(dt, night, dimAI);
    audio.horn(input.horn);
    player.blinkT += dt;
    const blink = (player.blinkT % 0.8) < 0.4;
    if (blink !== player.blink && (lampL() || lampR())) audio.tick(blink);
    player.blink = blink;
    setBusLights(player.bus, { head: player.lights, high: player.high, fog: player.fog, brake: ph.brake > 0.1 || input.handbrake, indL: lampL() && blink, indR: lampR() && blink, reverse: ph.gear < 0, night });
    beams();
    audio.update({ rpm: ph.rpm, throttle: ph.throttle, speed: Math.abs(ph.v), cabin: rig.mode === 'cabin', braking: ph.brake > 0.1 });
    aicams.update(dt, aiCamVehicles(true), unlimitedRun ? undefined : onAICam);   // ⚡ Unlimited: no speed fines
    events(dt);
    if (state === 'drive') cpFrame(dt);
    rig.update(dt, player.bus, ph, input, player.s);
    player.bus.cabinLed.emissiveIntensity = night ? 1.2 : 0.3;
    player.bus.dashLight.intensity = night && rig.mode === 'cabin' ? 0.8 : 0;
    $('dashbox').style.display = rig.mode === 'cabin' ? 'none' : 'block';
    $('seat-btn').style.display = rig.mode === 'cabin' ? 'block' : 'none';
    if (rig.mode !== 'cabin' && $('seat').style.display === 'block') $('seat').style.display = 'none';
    hudT -= dt;
    if (hudT <= 0) {
      hudT = 1 / 15;
      const kmh = Math.abs(ph.v) * 3.6;
      const clock = clockText(player.clockMin);
      const st = {
        s: player.s, x: ph.pos.x, z: ph.pos.z, yaw: ph.yaw, kmh, rpm: ph.rpm, gear: ph.gearLabel(),
        elapsed: player.elapsed, odo: player.odo || 0, fines: player.fines, crashes: player.crashes, rating: player.rating,
        place: route.placeAt(player.s), clock, camLabel: rig.label(), indL: lampL(), indR: lampR(), blink,
        lights: player.lights, high: player.high, fog: player.fog, cruise: ph.cruise != null, cruiseKmh: (ph.cruise || 0) * 3.6, traffic: traffic.list,
        side: player.side, heading: player.heading, fuel: player.fuel, tank: tankL(), maxKmh: vspec().maxKmh || 160, rpmMax: vspec().rpmMax || 3000, redline: vspec().redline || 2300, costs: player.fuelCost + player.tollCost, mirrorsHud: mirrors.hudOn,
        friends: [...race.friends(), ...ghostCar.friends()],
        // a wrong road: the real way to the destination (back and on), not the end of this road
        left: settings.mode !== 'free' && !destTerminal() ? tripLeft() : null, kmPerM: route.totalKm / route.length,
      };
      hud.update(st);
      ghostHud();
      if (rig.mode === 'cabin') (player.bus.drawGauges || drawGauges)(player.bus, { kmh, rpm: ph.rpm, gear: st.gear, cruise: st.cruise, lights: player.lights, high: player.high, fog: player.fog, indL: lampL() && blink, indR: lampR() && blink, limit: unlimitedRun ? Infinity : SPEED_LIMIT, maxKmh: unlimitedRun ? 400 : vspec().maxKmh || 160, odo: route.realKm(player.s), fuel: player.fuel / tankL(), temp: 0.45 + ph.throttle * 0.1, clock });
    }
  } else if (state === 'menu') {
    // showroom orbit with the bus on the right half of the screen
    menuT += dt;
    if (traffic.puppet) { traffic.release(player.s); player.trafficMaster = null; }
    traffic.others = []; traffic.anchors = null;
    traffic.update(dt, player, night, sky.hour > 17.4 || sky.hour < 6.4);
    aicams.update(dt, aiCamVehicles(false));
    setBusLights(player.bus, { head: player.lights, high: player.high, fog: player.fog, night });
    beams();
    const c = player.bus.root.position.clone().add(new THREE.Vector3(Math.sin(ph.yaw) * player.bus.spec.center, 0, Math.cos(ph.yaw) * player.bus.spec.center));
    const a = ph.yaw - 2.4 - Math.sin(menuT * 0.12) * 0.9;     // from the road side of the bay, not through the terminal building
    camera.position.set(c.x + Math.sin(a) * 17, c.y + 3.2, c.z + Math.cos(a) * 17);
    camera.lookAt(c.x, c.y + 1.6, c.z);
    camera.setViewOffset(innerWidth, innerHeight, -innerWidth * 0.2, 0, innerWidth, innerHeight);
  } else if (state === 'arrived' || state === 'paused') {
    if (state === 'arrived') rig.update(dt, player.bus, ph, input, player.s);
  }

  raceFrame(dt);
  const focus = player.bus.root.position;
  stream.update(player.s, player.side < 0 ? 1 : -1);
  netRoads.update(player.phys.pos.x, player.phys.pos.z, dt);
  chunks.update(player.s);
  weather?.update(dt, { camera, player, cabin: rig.mode === 'cabin' && state !== 'menu', hour: sky.hour, speed: Math.abs(player.phys.v), running: state !== 'paused' });
  sky.update(dt, focus, camera);
  scenery.update(dt, focus);
  const driving = state === 'drive' || state === 'arrived';
  const cabin = rig.mode === 'cabin';
  if (driving) {
    player.bus.root.updateMatrixWorld(true);
    const eye = player.bus.driver.clone().add(rig.seatLocal()).applyMatrix4(player.bus.body.matrixWorld);
    const hudMir = cabin ? mirrors.hudCabin : mirrors.hudOn;
    mirrors.update(eye, cabin, hudMir);
  }
  renderer.render(scene, camera);
  if (driving && (cabin ? mirrors.hudCabin : mirrors.hudOn)) mirrors.renderHUD();
  input.endFrame();
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  mirrors?.layoutHUD(innerWidth, innerHeight);
});

async function boot() {
  const msg = (t) => { $('load-msg').textContent = t; return new Promise((r) => setTimeout(r, 30)); };
  await msg('Loading Bangla font…');
  try {
    await Promise.race([
      Promise.all([document.fonts.load('400 40px "Noto Sans Bengali"', 'বাংলা'), document.fonts.load('700 40px "Noto Sans Bengali"', 'বাংলা')]),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  } catch { /* fall back to system fonts */ }
  if (IS_PHONE) mirrors_defaultOff = true;
  await msg('Loading your skins…');
  OPERATORS.push(...(await loadCustomSkins()));
  await msg('Loading your music…');
  await music.load();
  await msg('Tracing the roads from real coordinates…');
  net = new Network();
  net.services(SERVICES);
  chunks = new Chunks();
  applyQualityBase();
  await msg('Lighting the sky…');
  sky = new SkySystem(renderer, scene, QUALITY[settings.quality] || QUALITY.high);
  mirrors = new Mirrors(renderer, scene);
  if (mirrors_defaultOff) { mirrors.hudOn = false; mirrors.lowRes = true; }
  await msg('Laying out the trip…');
  buildWorld(tripPath());
  weather = new Weather({ scene, sky, route, audio, hud, road, quality: settings.quality, isTouch: IS_TOUCH });
  rig = new CameraRig(camera, route);
  initSeatPanel();
  initMusicUI();
  applySeat();
  await msg('Painting the buses…');
  createPlayerBus();
  traffic = new Traffic(route, scene, settings.traffic, settings.op.id, audio, facilities.gates); traffic.camera = camera;
  traffic.opCount = OPERATORS.length;
  linkTraffic();
  traffic.init(player.s);
  await msg('Paving the road, planting paddy, palms and villages…');
  stream.buildNow(player.s, 1); netRoads.buildNow(player.phys.pos.x, player.phys.pos.z);
  mirrors.layoutHUD(innerWidth, innerHeight);
  setTime(settings.time);
  buildMenu();
  initRace();
  // warm up: compile shaders before showing the menu
  renderer.compile(scene, camera);
  $('loading').style.display = 'none';
  $('menu').style.display = 'block';
  state = 'menu';
  renderRouteBoard();
  requestAnimationFrame(frame);
  console.info(`[mohasorok] route ${(route.length / 1000).toFixed(1)} km game, ${route.places.length} places, ${route.bridges.length} bridges`);
  window.__game = { get route() { return route; }, player, cp, tripLeft, reroute, race, ghostCar, get state() { return state; }, get traffic() { return traffic; }, scene, renderer, settings, toBn, setTime,
    teleport(s, d = ROAD.laneCenters[0]) { resetPlayer(s, d); stream.buildNow(s, d < 0 ? 1 : -1); netRoads.buildNow(player.phys.pos.x, player.phys.pos.z); traffic.init(s); }, get stream() { return stream; }, get netRoads() { return netRoads; }, get net() { return net; }, get facilities() { return facilities; }, get mirrors() { return mirrors; }, get rig() { return rig; }, get aicams() { return aicams; }, get passengers() { return passengers; },
    // debug: which meshes are under screen pixel (px, py)
    pick(px, py) {
      const rc = new THREE.Raycaster(), cam = rig.camera;
      rc.setFromCamera(new THREE.Vector2(px / innerWidth * 2 - 1, -(py / innerHeight) * 2 + 1), cam);
      return rc.intersectObject(scene, true).filter((h) => h.object.isMesh || h.object.isLine).slice(0, 4).map((h) => {
        const o = h.object, gp = o.geometry.parameters || {};
        return `${h.distance.toFixed(2)} ${o.geometry.type}${JSON.stringify(gp).slice(0, 60)} col=${o.material.color?.getHexString()} side=${o.material.side} vis=${o.visible} parent=${o.parent === player.bus.interior ? 'interior' : o.parent?.type} type=${o.type} name=${o.name}`;
      });
    } };
}
let mirrors_defaultOff = false;
function applyQualityBase() {
  const q0 = QUALITY[settings.quality] || QUALITY.high;
  renderer.setPixelRatio(Math.min(devicePixelRatio, IS_TOUCH ? q0.touchPR : q0.pixelRatio));
  renderer.setSize(innerWidth, innerHeight);
}

boot().catch((e) => {
  console.error(e);
  $('load-msg').textContent = 'Error: ' + e.message;
});
