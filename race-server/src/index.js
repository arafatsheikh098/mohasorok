// Mohasorok race server (Cloudflare Worker + one Durable Object per room).
//
// A browser opens  wss://<worker>/room/<CODE>?id=<player id>[&create=1]  and talks JSON:
//   client → server  hello {name, op, type} · trip {trip} (host) · mode {mode} (host) · ready {v} · start (host) · lobby (host)
//                    p {…position…} · finish {time, fines, crashes, rating} · ping {c}
//   server → client  welcome {you, room, players} · players {players, host} · room {room}
//                    start {room} · p {id, …} · results {results} · pong {c, s} · error {msg}
// The room keeps only the lobby state (host, trip, mode, phase, start time, results); positions are relayed, not stored.
// A room's mode: 'normal' / 'unlimited' (a race) or 'convoy' (drive the route together, passengers on, no winner).
//
// The leaderboard (one Durable Object for everyone): the best score of each player on each route, per vehicle class.
// The score is the time plus a penalty for crash damage (DMG_SEC seconds per ৳1,000), so a clean drive can beat a faster
// one that smashed through the traffic. Lower is better.
//   GET  /board?route=From>To&cls=bus&pid=<player id>   → { route, cls, count, top: [{ name, time, dmg, score, veh, at, me }], you }
//   POST /board  { route, cls, pid, name, time, dmg, km, veh } → the same, with `improved` (a new personal best score)
import { DurableObject } from 'cloudflare:workers';

const MAX_PLAYERS = 8;
const COUNTDOWN_MS = 10000;   // long enough for a slow phone to build the start terminal
const CODE = /^[A-Z0-9]{4,8}$/;
const MODES = ['normal', 'unlimited', 'convoy'];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/' || url.pathname === '/health') return new Response('Mohasorok race server is running');
    if (url.pathname === '/board') return board(req, env, url);
    const m = url.pathname.match(/^\/room\/([A-Za-z0-9]+)$/);
    if (!m || !CODE.test(m[1].toUpperCase())) return new Response('not found', { status: 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('expected a WebSocket', { status: 426 });
    if (!originAllowed(req.headers.get('Origin'), env.ALLOWED_HOSTS)) return new Response('origin not allowed', { status: 403 });
    const room = env.ROOMS.get(env.ROOMS.idFromName(m[1].toUpperCase()));
    return room.fetch(req);
  },
};

function originAllowed(origin, list = '*') {
  if (list.trim() === '*') return true;
  if (!origin) return false;
  let host;
  try { host = new URL(origin).hostname; } catch { return false; }
  // phones and laptops on the same Wi-Fi testing the dev server
  if (/^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host)) return true;
  return list.split(',').map((s) => s.trim()).includes(host);
}

// ---------- the leaderboard (plain HTTP; a text/plain POST needs no CORS preflight) ----------
const ZILLA = "[A-Za-z][A-Za-z .'()-]{1,40}";
const ROUTE = new RegExp(`^${ZILLA}>${ZILLA}$`);
const CLASSES = ['bus', 'bus-np', 'own'];        // a bus with passengers · a bus without (a race) · your own car or bike
const DMG_SEC = 1;                               // seconds added per ৳1,000 of crash damage (a hard crash, ৳25,000, costs 25 s)
const scoreOf = (time, dmg) => Math.round((time + (dmg / 1000) * DMG_SEC) * 10) / 10;
async function board(req, env, url) {
  const origin = req.headers.get('Origin');
  if (!originAllowed(origin, env.ALLOWED_HOSTS)) return new Response('origin not allowed', { status: 403 });
  const headers = { 'Access-Control-Allow-Origin': origin || '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', Vary: 'Origin', 'Content-Type': 'application/json' };
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers });
  const lb = env.BOARD.get(env.BOARD.idFromName('global'));
  if (req.method === 'GET') {
    const route = url.searchParams.get('route') || '', cls = url.searchParams.get('cls') || '';
    if (!ROUTE.test(route) || !CLASSES.includes(cls)) return reply({ error: 'bad route' }, 400);
    return reply(await lb.top(route, cls, short(url.searchParams.get('pid'), 24)));
  }
  if (req.method !== 'POST') return reply({ error: 'method' }, 405);
  const raw = await req.text();
  if (raw.length > 1000) return reply({ error: 'too long' }, 413);
  let m;
  try { m = JSON.parse(raw); } catch { return reply({ error: 'bad json' }, 400); }
  const route = String(m.route || ''), cls = String(m.cls || ''), pid = short(m.pid, 24).replace(/[^A-Za-z0-9]/g, '');
  const time = Number(m.time), km = Number(m.km), dmg = m.dmg == null ? 0 : Number(m.dmg);
  if (!ROUTE.test(route) || !CLASSES.includes(cls) || pid.length < 6) return reply({ error: 'bad entry' }, 400);
  if (!(km >= 1 && km <= 3000)) return reply({ error: 'bad distance' }, 400);
  if (!(dmg >= 0 && dmg <= 1e8)) return reply({ error: 'bad damage' }, 400);
  // the map is 1:12, and nothing on the road goes faster than 300 km/h: a time below that is not a real drive
  if (!(time >= Math.max(20, (km / 12 / 300) * 3600) && time <= 2 * 86400)) return reply({ error: 'bad time' }, 400);
  return reply(await lb.submit({ route, cls, pid, name: cleanName(m.name), time: Math.round(time * 10) / 10, dmg: Math.round(dmg / 100) * 100, veh: short(m.veh, 40).replace(/[<>&"]/g, '') }));
}

const cleanName = (s) => String(s || '').replace(/[<>&"]/g, '').trim().slice(0, 18) || 'Driver';
const short = (s, n = 24) => String(s || '').slice(0, n);

export class RaceRoom extends DurableObject {
  async load() {
    this.room ??= (await this.ctx.storage.get('room')) || { host: null, trip: null, phase: 'lobby', startAt: 0, grid: [], results: {}, made: 0 };
    return this.room;
  }
  async save() { await this.ctx.storage.put('room', this.room); }

  // the connected players (one socket each; a reconnect replaces the old one)
  sockets() { return this.ctx.getWebSockets().filter((ws) => ws.readyState === 1 && ws.deserializeAttachment()?.hello); }
  players() { return this.sockets().map((ws) => ws.deserializeAttachment()).sort((a, b) => a.joined - b.joined); }
  send(ws, msg) { try { ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); } catch { /* gone */ } }
  broadcast(msg, except) {
    const s = typeof msg === 'string' ? msg : JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) if (ws !== except && ws.readyState === 1) this.send(ws, s);
  }
  // the host left: the player who joined first takes over
  fixHost() {
    const ps = this.players();
    if (!ps.some((p) => p.id === this.room.host)) this.room.host = ps[0]?.id || null;
  }
  roster() { return { t: 'players', host: this.room.host, players: this.players() }; }

  async fetch(req) {
    await this.load();
    const url = new URL(req.url);
    const id = short(url.searchParams.get('id'), 16).replace(/[^A-Za-z0-9]/g, '') || crypto.randomUUID().slice(0, 8);
    const create = url.searchParams.get('create') === '1';
    const others = this.sockets().filter((ws) => ws.deserializeAttachment().id !== id);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [id]);
    // a new room code that someone is already using: tell the creator to pick another one
    if (create && others.length) { this.send(server, { t: 'error', code: 'taken', msg: 'That race code is in use' }); server.close(4001, 'taken'); return new Response(null, { status: 101, webSocket: client }); }
    if (!create && !others.length && !this.room.made) { this.send(server, { t: 'error', code: 'nosuch', msg: 'No race with that code. Check the code, or create a new race.' }); server.close(4002, 'nosuch'); return new Response(null, { status: 101, webSocket: client }); }
    if (others.length >= MAX_PLAYERS) { this.send(server, { t: 'error', code: 'full', msg: `This race is full (${MAX_PLAYERS} players)` }); server.close(4003, 'full'); return new Response(null, { status: 101, webSocket: client }); }
    // the same player again (a dropped connection): the old socket goes
    for (const ws of this.ctx.getWebSockets(id)) if (ws !== server) { try { ws.serializeAttachment({ ...ws.deserializeAttachment(), hello: false }); ws.close(4000, 'replaced'); } catch { /* closed */ } }
    if (create && !others.length) this.room = { host: id, trip: null, mode: 'normal', phase: 'lobby', startAt: 0, grid: [], results: {}, made: Date.now() };
    server.serializeAttachment({ id, hello: false, joined: Date.now() });
    await this.save();
    await this.ctx.storage.deleteAlarm();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string' || raw.length > 8000) return;      // (a position carries the shared traffic too: ~2 KB)
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    const me = ws.deserializeAttachment();
    if (!me) return;
    // positions: relayed straight on (the hot path, no storage)
    if (m.t === 'p') {
      if (!me.hello) return;
      m.id = me.id;
      this.broadcast(m, ws);
      return;
    }
    if (m.t === 'ping') { this.send(ws, { t: 'pong', c: m.c, s: Date.now() }); return; }
    const room = await this.load();
    const host = room.host === me.id;
    switch (m.t) {
      case 'hello': {
        const prev = me.joined;
        Object.assign(me, { hello: true, name: cleanName(m.name), op: short(m.op), opName: short(m.opName, 32), type: short(m.type), ready: !!me.ready, joined: prev });
        ws.serializeAttachment(me);
        this.fixHost();
        if (!room.host) room.host = me.id;
        await this.save();
        this.send(ws, { t: 'welcome', you: me.id, room, now: Date.now() });
        this.broadcast(this.roster());
        break;
      }
      case 'trip':
        if (!host || room.phase === 'race' || !m.trip?.from || !m.trip?.to) return;
        room.trip = { from: short(m.trip.from, 40), to: short(m.trip.to, 40) };
        await this.save();
        this.broadcast({ t: 'room', room });
        break;
      case 'mode':      // 'normal', 'unlimited' (no limiter, no speed limits, light traffic) or 'convoy'
        if (!host || room.phase === 'race') return;
        room.mode = MODES.includes(m.mode) ? m.mode : 'normal';
        await this.save();
        this.broadcast({ t: 'room', room });
        break;
      case 'ready':
        me.ready = !!m.v; ws.serializeAttachment(me);
        this.broadcast(this.roster());
        break;
      case 'start':
        if (!host || !room.trip) return;
        room.phase = 'race';
        room.startAt = Date.now() + COUNTDOWN_MS;
        room.grid = this.players().map((p) => p.id);
        room.results = {};
        await this.save();
        for (const s of this.sockets()) { const a = s.deserializeAttachment(); a.ready = false; s.serializeAttachment(a); }
        this.broadcast({ t: 'start', room, now: Date.now() });
        this.broadcast(this.roster());
        break;
      case 'lobby':
        if (!host) return;
        room.phase = 'lobby';
        await this.save();
        this.broadcast({ t: 'room', room });
        break;
      case 'finish': {
        if (room.phase !== 'race' || room.results[me.id]) return;
        const num = (x, max) => Math.max(0, Math.min(max, Number(x) || 0));
        room.results[me.id] = { name: me.name, op: me.op, time: num(m.time, 1e8), fines: num(m.fines, 1e9), crashes: num(m.crashes, 1e5), rating: num(m.rating, 5), at: Date.now() };
        // everyone still connected has finished: the race is over
        if (this.players().every((p) => room.results[p.id] || !room.grid.includes(p.id))) room.phase = 'done';
        await this.save();
        this.broadcast({ t: 'results', results: room.results, phase: room.phase });
        break;
      }
      default:
    }
  }

  async webSocketClose(ws) { await this.left(ws); }
  async webSocketError(ws) { await this.left(ws); }
  async left(ws) {
    const me = ws.deserializeAttachment();
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
    if (!me?.hello) return;
    await this.load();
    this.fixHost();
    await this.save();
    this.broadcast({ t: 'left', id: me.id });
    this.broadcast(this.roster());
    // an empty room is forgotten after 15 minutes
    if (!this.sockets().length) await this.ctx.storage.setAlarm(Date.now() + 15 * 60 * 1000);
  }
  async alarm() {
    if (this.sockets().length) return;
    await this.ctx.storage.deleteAll();
    this.room = null;
  }
}

// Everyone's best scores (SQLite in the Durable Object): one row per player, route and vehicle class.
export class Leaderboard extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS best (route TEXT NOT NULL, cls TEXT NOT NULL, pid TEXT NOT NULL, name TEXT, time REAL NOT NULL, veh TEXT, at INTEGER, PRIMARY KEY (route, cls, pid))');
    this.sql.exec('CREATE INDEX IF NOT EXISTS best_rank ON best (route, cls, time)');
    // The times posted before damage counted can't be scored (their damage was never kept): the board starts again.
    const cols = this.sql.exec('PRAGMA table_info(best)').toArray().map((c) => c.name);
    if (!cols.includes('dmg') || !cols.includes('score')) {
      this.sql.exec('DELETE FROM best');
      if (!cols.includes('dmg')) this.sql.exec('ALTER TABLE best ADD COLUMN dmg REAL NOT NULL DEFAULT 0');
      if (!cols.includes('score')) this.sql.exec('ALTER TABLE best ADD COLUMN score REAL NOT NULL DEFAULT 0');
    }
    this.sql.exec('CREATE INDEX IF NOT EXISTS best_score ON best (route, cls, score)');
    this.lastPost = new Map();       // pid -> ms (one time a player every few seconds is plenty)
  }
  top(route, cls, pid = '') {
    const rows = this.sql.exec('SELECT pid, name, time, dmg, score, veh, at FROM best WHERE route = ? AND cls = ? ORDER BY score, at LIMIT 10', route, cls).toArray();
    const count = this.sql.exec('SELECT COUNT(*) AS n FROM best WHERE route = ? AND cls = ?', route, cls).one().n;
    let you = null;
    const mine = pid ? this.sql.exec('SELECT name, time, dmg, score, veh, at FROM best WHERE route = ? AND cls = ? AND pid = ?', route, cls, pid).toArray()[0] : null;
    if (mine) you = { ...mine, rank: this.sql.exec('SELECT COUNT(*) AS n FROM best WHERE route = ? AND cls = ? AND (score < ? OR (score = ? AND at < ?))', route, cls, mine.score, mine.score, mine.at).one().n + 1 };
    // (the player ids stay on the server: they are what lets a player improve their own row)
    return { route, cls, count, top: rows.map((r) => ({ name: r.name, time: r.time, dmg: r.dmg, score: r.score, veh: r.veh, at: r.at, me: !!pid && r.pid === pid })), you, dmgSec: DMG_SEC };
  }
  submit({ route, cls, pid, name, time, dmg, veh }) {
    const now = Date.now();
    if (now - (this.lastPost.get(pid) || 0) < 5000) return { ...this.top(route, cls, pid), error: 'slow down' };
    this.lastPost.set(pid, now);
    if (this.lastPost.size > 5000) this.lastPost.clear();
    const score = scoreOf(time, dmg);
    const prev = this.sql.exec('SELECT time, dmg, score FROM best WHERE route = ? AND cls = ? AND pid = ?', route, cls, pid).toArray()[0];
    const improved = !prev || score < prev.score;
    if (improved) this.sql.exec('INSERT OR REPLACE INTO best (route, cls, pid, name, time, dmg, score, veh, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', route, cls, pid, name, time, dmg, score, veh, now);
    else this.sql.exec('UPDATE best SET name = ? WHERE route = ? AND cls = ? AND pid = ?', name, route, cls, pid);    // (a new name shows anyway)
    return { ...this.top(route, cls, pid), improved, prev: prev?.score ?? null, score };
  }
}
