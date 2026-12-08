// The global leaderboard: everyone's best score on each route, kept on the race server (race-server/, /board).
// The score is the time plus a penalty for crash damage (1 s per ৳1,000, the server's DMG_SEC): fast and clean wins.
// One row per player, route and vehicle class: a bus with passengers, a bus without (a race), your own car or bike.
// A trip counts when it starts at the origin terminal (not out on the road) and is not an ⚡ Unlimited race.
import { RACE_SERVER } from './race.js';
import { SAVE } from './saves.js';
import { fmtRace } from './raceui.js';

export const BOARD_URL = RACE_SERVER ? `${RACE_SERVER.replace(/^ws/, 'http').replace(/\/$/, '')}/board` : '';
export const CLASSES = {
  bus: { icon: '🚌', en: 'Bus with passengers' },
  'bus-np': { icon: '🏁', en: 'Bus race (no passengers)' },
  own: { icon: '🚗', en: 'Own car, SUV or bike' },
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// this browser's player id (it is what lets you beat your own time; it never shows to other players)
export function playerId() {
  let id = localStorage.getItem(SAVE('pid'));
  if (!id || id.length < 6) {
    id = (globalThis.crypto?.randomUUID?.() || `${Math.random()}${Math.random()}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
    localStorage.setItem(SAVE('pid'), id);
  }
  return id;
}
export const playerName = () => (localStorage.getItem(SAVE('name')) || '').trim();

const cache = new Map();          // `${route}|${cls}` -> { at, data }
const key = (route, cls) => `${route}|${cls}`;

export async function getBoard(route, cls, { fresh = false } = {}) {
  if (!BOARD_URL) return null;
  const k = key(route, cls), c = cache.get(k);
  if (!fresh && c && Date.now() - c.at < 60000) return c.data;
  const r = await fetch(`${BOARD_URL}?route=${encodeURIComponent(route)}&cls=${cls}&pid=${playerId()}`);
  if (!r.ok) throw new Error(`leaderboard ${r.status}`);
  const data = await r.json();
  cache.set(k, { at: Date.now(), data });
  return data;
}

// post a finished drive (text/plain: no CORS preflight). Returns the board with `improved` and `prev`
export async function postTime({ route, cls, time, dmg = 0, km, veh }) {
  if (!BOARD_URL) return null;
  const r = await fetch(BOARD_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify({ route, cls, pid: playerId(), name: playerName() || 'Driver', time, dmg: Math.round(dmg), km, veh }) });
  const data = await r.json().catch(() => null);
  if (!r.ok || !data || data.error === 'bad time') throw new Error(data?.error || `leaderboard ${r.status}`);
  cache.set(key(route, cls), { at: Date.now(), data });
  return data;
}

// the damage penalty in seconds (the server works out the real score; this is only for showing it before posting)
export const DMG_SEC = 1;
export const dmgPenalty = (dmg, sec = DMG_SEC) => (dmg / 1000) * sec;
const tk = (n) => `৳${Math.round(n).toLocaleString('en-IN')}`;
// how a score is made: the drive's time + its crash damage
export function scoreLine(time, dmg, sec = DMG_SEC) {
  return `<div class="lb-msg">⏱ ${fmtRace(time)} ${dmg > 0 ? `+ 💥 ${tk(dmg)} damage (+${Math.round(dmgPenalty(dmg, sec))} s)` : '· 💥 no damage'} = <b>${fmtRace(time + dmgPenalty(dmg, sec))}</b></div>`;
}
// one row: the score, then the time and damage it is made of
const row = (r, rank, you = false) => `<div class="lb-r${r.me || you ? ' me' : ''}"><em>${rank}</em><span>${esc(r.name)}${you ? ' (you)' : ''}<small>${esc(r.veh)}</small></span>`
  + `<i>${fmtRace(r.time)}${r.dmg > 0 ? ` · 💥${tk(r.dmg)}` : ' · clean'}</i><b>${fmtRace(r.score ?? r.time)}</b></div>`;
// the table: top scores, your row marked, and your rank if you are further down
export function boardRows(b, { limit = 10 } = {}) {
  if (!b) return '';
  if (!b.top.length) return '<div class="lb-empty">No times yet — be the first on this route</div>';
  let html = b.top.slice(0, limit).map((r, k) => row(r, k < 3 ? ['🥇', '🥈', '🥉'][k] : k + 1)).join('');
  if (b.you && !b.top.slice(0, limit).some((r) => r.me)) html += row(b.you, b.you.rank, true);
  return html + `<div class="lb-foot">${b.count} driver${b.count === 1 ? '' : 's'} on this route</div>`;
}
