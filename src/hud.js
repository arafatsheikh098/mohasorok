import { ROAD, SPEED_LIMIT } from './config.js';
import { BN_FONT, EN_FONT } from './textures.js';
import { project } from './net.js';
import { taka, fmtDuration } from './career.js';

const $ = (id) => document.getElementById(id);

export class HUD {
  static zoom = 1;      // the minimap's zoom (src/main.js: the + / − buttons)

  constructor(route, water) {
    this.gps = $('gps');
    this.gx = this.gps.getContext('2d');
    this.dash = $('dash');
    this.dx = this.dash.getContext('2d');
    this.toasts = $('toasts');
    // the other roads of the network (rough lines through their towns), for the minimap and the big map
    this.net = route.net;
    this.roads = [...route.net.roads.values()].filter((c) => !c.def.link).map((c) => {
      const pts = c._stops.map((p) => { const v = project(p.lat, p.lon); return [v.x, v.y]; });
      const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
      return { c, pts, box: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] };
    });
    this.setRoute(route, water);
  }

  // a new trip corridor (a new trip, or the bus turned onto another road)
  setRoute(route, water) {
    this.route = route;
    // GPS polyline every 10 m
    this.pts = [];
    for (let s = 0; s <= route.length; s += 10) {
      const p = route.pointAt(s, 0);
      this.pts.push([p.x, p.z]);
    }
    this.rivers = water.rivers.map((r) => ({ pts: r.pts.map((p) => [p.x, p.z]), w: r.width, cx: r.centre.x, cz: r.centre.z }));
    this.markers = [
      ...route.stations.map((st) => ({ p: route.pointAt(st.sc, st.side * 16), icon: '⛽', col: '#ffb300' })),
      ...route.rests.map((r) => ({ p: route.pointAt(r.sc, r.side * 20), icon: '🍛', col: '#ff7043' })),
      ...route.uturns.filter((u) => !u.junction).map((u) => ({ p: route.pointAt(u.s, 0), icon: 'U', col: '#4aa3ff' })),
      ...route.tolls.map((t) => ({ p: route.pointAt(t.s, 0), icon: '৳', col: '#ff5252' })),
      ...route.ferries.flatMap((f) => [f.s0, f.s1].map((s) => ({ p: route.pointAt(s, 0), icon: '⛴', col: '#4fc3f7' }))),
    ];
    this.onTrip = new Set(route.path.map((p) => p.road));
    this._label = null;
  }

  // extra minimap markers (bus counters etc.): [{ p: Vector3, icon, col }]
  addMarkers(list) { this.markers.push(...list); }

  // On-screen messages stay out of the driver's way: at most 2 at once (the oldest goes first),
  // the same message is never stacked twice, and none stays longer than 3 s.
  toast(html, cls = '', ms = 3200) {
    const live = [...this.toasts.children].filter((t) => !t.classList.contains('out'));
    if (live.some((t) => t.dataset.html === html)) return;
    while (live.length >= 2) { const old = live.shift(); old.classList.add('out'); setTimeout(() => old.remove(), 500); }
    const el = document.createElement('div');
    el.className = 'toast ' + cls;
    el.innerHTML = html;
    el.dataset.html = html;
    this.toasts.appendChild(el);
    ms = Math.min(ms, 3000);
    setTimeout(() => el.classList.add('out'), ms);
    setTimeout(() => el.remove(), ms + 600);
  }

  show(on) { $('hud').style.display = on ? 'block' : 'none'; }

  update(st) {
    const { route } = this;
    const back = st.side > 0;
    const km = st.left != null ? st.left : back ? route.realKm(st.s) : route.realKm(route.length) - route.realKm(st.s);
    const next = back ? ([...route.places].reverse().find((p) => p.s < st.s - 20) || route.places[0]) : route.nextPlace(st.s);
    const nextKm = Math.abs(route.realKm(next.s) - route.realKm(st.s));
    // (on a link road or a junction curve without a number of its own: still the highway you were on, so the card
    // does not jump about at every junction)
    const here = route.segAt(st.s).chain;
    if (here.ref && !here.def.link) this._road = here;
    const road = this._road || here, nm = (p) => p.bn.split(' (')[0];
    const [A, B] = back ? [route.endPlace, route.startPlace] : [route.startPlace, route.endPlace];
    const label = this.free ? `🧭 <span class="bn">Explore</span>${road.ref ? ` · ${road.ref}<small>${road.en || ''}</small>` : ''}`
      : `<span class="bn">${this.dest && !back ? `${nm(A)} → ${this.dest}` : `${nm(A)} → ${nm(B)}`}</span>${road.ref ? ` · ${road.ref}` : ''}`;
    if (label !== this._label) { this._label = label; document.querySelector('#trip .route').innerHTML = label; }
    const ff = st.fuel / st.tank;
    $('trip-fuel').textContent = `${Math.round(ff * 100)}% · ${Math.round(st.fuel)} L`;
    $('trip-fuel').style.color = ff < 0.15 ? '#ff5252' : '';
    $('trip-costs').textContent = `৳ ${Math.round(st.costs).toLocaleString('en-IN')}`;
    $('fuel-fill').style.width = `${ff * 100}%`;
    $('fuel-fill').style.background = ff < 0.15 ? '#ff5252' : '#ffb300';
    $('hud-il').classList.toggle('on', st.indL && st.blink);
    $('hud-ir').classList.toggle('on', st.indR && st.blink);
    const remL = this.free ? 'Driven' : 'Remaining'; if (this._remL !== remL) { this._remL = remL; $('trip-rem-l').textContent = remL; }
    // (Explore: how far you have driven, not where you are along the road ahead of you)
    $('trip-remaining').textContent = this.free ? `${st.odo.toFixed(1)} km` : `${km.toFixed(1)} km`;
    // (Explore: no passengers, no destination: no seats, fares, stops, ratings or ETA)
    // (a race: no passengers either, but the ETA stays)
    const rowsKey = `${!!this.free}${!!this.noPax}`;
    if (this._freeRows !== rowsKey) {
      this._freeRows = rowsKey;
      for (const id of ['trip-eta', 'trip-seats', 'trip-fares', 'trip-stop', 'trip-rating', 'trip-mood']) {
        const r = $(id)?.parentElement;
        if (r) r.style.display = this.free || (this.noPax && id !== 'trip-eta') ? 'none' : '';
      }
    }
    $('trip-next').innerHTML = `<span class="bn">${next.bn}</span> · ${nextKm.toFixed(0)} km`;
    $('trip-time').textContent = fmtTime(st.elapsed);
    const avg = st.elapsed > 1 ? route.realKm(st.s) / (st.elapsed / 3600) : 0;
    $('trip-eta').textContent = st.kmh > 5 ? fmtTime((st.left != null ? st.left / (st.kmPerM || 1) : back ? st.s : route.length - st.s) / Math.max(8, st.kmh / 3.6)) : '--:--';
    $('trip-fines').textContent = `৳ ${st.fines.toLocaleString('en-IN')}`;
    $('trip-crashes').textContent = String(st.crashes);
    $('trip-rating').textContent = '★'.repeat(Math.round(st.rating)) + '☆'.repeat(5 - Math.round(st.rating));
    $('place-now').innerHTML = st.place ? `<span class="bn">${st.place.bn}</span><small>${st.place.en}</small>` : `<small>${road.ref} ${road.en || ''}</small>`;
    $('clock').textContent = st.clock;
    $('cam-label').textContent = st.camLabel;
    $('speed-big').textContent = Math.round(st.kmh);
    $('speed-big').classList.toggle('over', !this.unlimited && st.kmh > SPEED_LIMIT + 3);
    $('gear').textContent = st.gear;
    $('ind-l').classList.toggle('on', st.indL && st.blink);
    $('ind-r').classList.toggle('on', st.indR && st.blink);
    $('ind-lights').classList.toggle('on', st.lights);
    $('ind-lights').classList.toggle('high', st.lights && st.high);
    $('ind-lights').textContent = st.lights && st.high ? 'HIGH' : 'LIGHTS';
    $('ind-fog').classList.toggle('on', st.fog);
    $('ind-cruise').classList.toggle('on', st.cruise);
    $('ind-cruise').textContent = st.cruise ? `CRUISE ${Math.round(st.cruiseKmh)}` : 'CRUISE';
    void avg;
    this.drawGPS(st);
    this.drawDash(st);
  }

  drawGPS(st) {
    const c = this.gps, g = this.gx;
    const W = c.width, H = c.height;
    // zoom out at speed, times the player's own zoom (the + / − buttons on the map)
    const scale = (0.32 + Math.min(0.3, 6 / Math.max(6, st.kmh)) * 0.6) * HUD.zoom;
    const cx = W / 2, cy = H * 0.68;
    const cos = Math.cos(st.yaw), sin = Math.sin(st.yaw);
    // world -> screen, heading up
    const T = (x, z) => {
      const dx = x - st.x, dz = z - st.z;
      // rotate so that forward (sin yaw, cos yaw) points up
      const rx = dx * cos - dz * sin;
      const rz = dx * sin + dz * cos;
      return [cx - rx * scale, cy - rz * scale];
    };
    g.fillStyle = '#121a22';
    g.fillRect(0, 0, W, H);
    // other roads nearby
    const reach = (W / scale) * 1.2;
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const r of this.roads) {
      if (this.onTrip.has(r.c.id)) continue;
      g.strokeStyle = r.c.def.expressway ? '#2f5a36' : r.c.def.elevated?.to === 1 ? '#56406a' : '#2c3640';
      g.lineWidth = r.c.def.expressway ? 8 : 6;
      const [x0, z0, x1, z1] = r.box;
      if (st.x < x0 - reach || st.x > x1 + reach || st.z < z0 - reach || st.z > z1 + reach) continue;
      g.beginPath();
      r.pts.forEach(([x, z], i) => { const [a, b] = T(x, z); i ? g.lineTo(a, b) : g.moveTo(a, b); });
      g.stroke();
    }
    // rivers
    g.strokeStyle = '#1f4a66';
    g.lineCap = 'round';
    for (const r of this.rivers) {
      if (Math.hypot(r.cx - st.x, r.cz - st.z) > reach + 3600) continue;
      g.lineWidth = Math.max(3, r.w * scale);
      g.beginPath();
      r.pts.forEach(([x, z], i) => { const [a, b] = T(x, z); i ? g.lineTo(a, b) : g.moveTo(a, b); });
      g.stroke();
    }
    // (the trip's line: as far as the map shows, which is farther when zoomed out)
    const fit = Math.ceil(Math.hypot(W / 2, cy) / scale / 10) + 10;
    const i0 = Math.max(0, Math.floor(st.s / 10) - Math.max(120, fit)), i1 = Math.min(this.pts.length, Math.floor(st.s / 10) + Math.max(260, fit));
    const pi = Math.floor(st.s / 10);
    g.lineJoin = 'round';
    // road base
    g.strokeStyle = '#3a4652';
    g.lineWidth = 9;
    g.beginPath();
    for (let i = i0; i < i1; i++) { const [a, b] = T(...this.pts[i]); i === i0 ? g.moveTo(a, b) : g.lineTo(a, b); }
    g.stroke();
    // planned route ahead
    g.strokeStyle = '#ff8a1c';
    g.lineWidth = 5;
    g.beginPath();
    if (st.side > 0) {
      for (let i = pi; i >= i0; i--) { const [a, b] = T(...this.pts[i]); i === pi ? g.moveTo(a, b) : g.lineTo(a, b); }
    } else {
      for (let i = Math.max(i0, pi); i < i1; i++) { const [a, b] = T(...this.pts[i]); i === Math.max(i0, pi) ? g.moveTo(a, b) : g.lineTo(a, b); }
    }
    g.stroke();
    g.font = `bold 12px ${EN_FONT}`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const m of this.markers) {
      const [a, b] = T(m.p.x, m.p.z);
      if (a < -10 || b < -10 || a > W + 10 || b > H + 10) continue;
      g.fillStyle = '#0b1117'; g.beginPath(); g.arc(a, b, 9, 0, Math.PI * 2); g.fill();
      g.strokeStyle = m.col; g.lineWidth = 2; g.stroke();
      g.fillStyle = m.col; g.fillText(m.icon, a, b + 1);
    }
    g.textBaseline = 'alphabetic';
    // traffic
    for (const v of st.traffic) {
      const [a, b] = T(v.wrap.position.x, v.wrap.position.z);
      if (a < 0 || b < 0 || a > W || b > H) continue;
      g.fillStyle = v.dir > 0 ? '#c9d3dc' : '#7c8a96';
      g.fillRect(a - 1.5, b - 1.5, 3, 3);
    }
    // friends in a race: a coloured arrow each
    for (const f of st.friends || []) {
      let [a, b] = T(f.x, f.z);
      const off = a < 8 || b < 8 || a > W - 8 || b > H - 8;
      a = Math.max(8, Math.min(W - 8, a)); b = Math.max(8, Math.min(H - 8, b));      // off the map: pinned to the edge
      g.save(); g.translate(a, b);
      if (!off) g.rotate(st.yaw - f.yaw);
      g.fillStyle = f.color; g.strokeStyle = '#0b1117'; g.lineWidth = 2;
      g.beginPath();
      if (off) g.arc(0, 0, 5, 0, Math.PI * 2); else { g.moveTo(0, -8); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); }
      g.fill(); g.stroke();
      g.restore();
    }
    // town labels
    g.font = `600 13px ${BN_FONT}`;
    g.textAlign = 'center';
    for (const p of this.route.places) {
      const pt = this.route.pointAt(p.s, 0);
      const [a, b] = T(pt.x, pt.z);
      if (a < -40 || b < -20 || a > W + 40 || b > H + 20) continue;
      g.fillStyle = '#ffd27a';
      g.beginPath(); g.arc(a, b, 3.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#e8eef3';
      g.fillText(p.bn.split(' (')[0], a, b - 8);
    }
    // player arrow
    g.save();
    g.translate(cx, cy);
    g.fillStyle = '#fff';
    g.strokeStyle = '#0b1117';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath();
    g.fill(); g.stroke();
    g.restore();
    // vignette frame
    const grd = g.createRadialGradient(cx, H / 2, H * 0.3, cx, H / 2, W * 0.75);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(1, 'rgba(0,0,0,0.55)');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);
  }

  drawDash(st) {
    const c = this.dash, g = this.dx;
    const W = c.width, H = c.height;
    g.clearRect(0, 0, W, H);
    const dial = (cx, cy, R, v, max, step, label, red) => {
      g.fillStyle = 'rgba(10,14,18,0.78)';
      g.beginPath(); g.arc(cx, cy, R + 8, 0, Math.PI * 2); g.fill();
      const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
      if (red) {
        g.strokeStyle = '#c0392b'; g.lineWidth = 5;
        g.beginPath(); g.arc(cx, cy, R - 3, a0 + (red / max) * (a1 - a0), a1); g.stroke();
      }
      g.strokeStyle = '#dfe6ec';
      g.fillStyle = '#dfe6ec';
      g.font = `600 11px ${EN_FONT}`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let k = 0; k <= max; k += step) {
        const a = a0 + (k / max) * (a1 - a0);
        g.lineWidth = 2;
        g.beginPath(); g.moveTo(cx + Math.cos(a) * (R - 10), cy + Math.sin(a) * (R - 10)); g.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); g.stroke();
        g.fillText(String(max > 500 ? k / 1000 : k), cx + Math.cos(a) * (R - 22), cy + Math.sin(a) * (R - 22));
      }
      const a = a0 + Math.min(1.02, v / max) * (a1 - a0);
      g.strokeStyle = '#ff6a00'; g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(cx - Math.cos(a) * 10, cy - Math.sin(a) * 10); g.lineTo(cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6)); g.stroke();
      g.fillStyle = '#222'; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#9aa6b0'; g.font = `600 10px ${EN_FONT}`;
      g.fillText(label, cx, cy + R * 0.5);
    };
    if (this.unlimited) dial(78, 80, 66, st.kmh, 400, 50, 'km/h', 0);      // ⚡ Unlimited race: no limit mark
    else dial(78, 80, 66, st.kmh, st.maxKmh || 160, (st.maxKmh || 160) > 160 ? 40 : 20, 'km/h', SPEED_LIMIT);
    // (a car or a bike revs far higher than the bus's diesel)
    const rmax = st.rpmMax || 3000;
    dial(222, 80, 66, st.rpm, rmax, rmax > 3000 ? (rmax > 9000 ? 2000 : 1000) : 500, 'x1000 rpm', st.redline || 2300);
  }

  // money = the career settlement for this trip (career.finishTrip), shown as a profit breakdown
  arrival(st, opName, dest = this.route.endPlace, money = null) {
    const el = $('arrival');
    el.style.display = 'flex';
    const nm = (p, k) => p[k].split(' (')[0];
    $('arr-title').textContent = `Arrived in ${nm(dest, 'en')}`;
    $('arr-bn').textContent = `${nm(dest, 'bn')} — স্বাগতম!`;
    // average of the speedometer over the drive: metres driven / seconds driving
    const avg = st.elapsed > 1 ? (st.driven || 0) / st.elapsed * 3.6 : 0;
    const row = (k, v, cls = '') => `<div class="row ${cls}"><span>${k}</span><b>${v}</b></div>`;
    const stars = `<b class="stars">${'★'.repeat(Math.round(st.rating))}${'☆'.repeat(5 - Math.round(st.rating))}</b>`;
    let html = `<div class="arr-cols"><div class="arr-col">
      <div class="arr-h">Trip</div>
      ${row('Operator', opName)}
      ${row('Route', `${nm(this.route.startPlace, 'en')} → ${nm(dest, 'en')}`)}
      ${row('Drive time', `${fmtTime(st.elapsed)}${money?.record && money.prevBest != null ? ' <span class="rec">★ new record</span>' : ''}`)}
      ${row('Average speed', `${avg.toFixed(0)} km/h`)}
      ${row('Collisions', st.crashes)}
      ${st.pax ? row('Passengers carried', `${st.pax.carried}${st.pax.missed ? ` · ${st.pax.missed} missed` : ''}`) : ''}
      ${st.pax ? `<div class="row"><span>Passenger rating</span>${stars}</div>` : ''}
    </div>`;
    if (money) {
      html += `<div class="arr-col">
      <div class="arr-h">Money</div>
      ${row('Fares', taka(money.fares), 'in')}
      ${money.tips ? row('Tips', taka(money.tips), 'in') : ''}
      ${row('Diesel', taka(-money.diesel), 'out')}
      ${row('Toll', taka(-money.tolls), 'out')}
      ${money.fines ? row('Fines & damage', taka(-money.fines), 'out') : ''}
      ${row('Driver + helper wages', taka(-money.wages), 'out')}
      ${row('Trip profit', taka(money.profit), `total ${money.profit >= 0 ? 'in' : 'out'}`)}
      ${row('Company bank', taka(money.balance), 'bank')}
    </div>`;
    } else {
      html += `<div class="arr-col"><div class="arr-h">Money</div>
      ${row('Toll + diesel', taka(st.fuelCost + st.tollCost))}${row('Fines', taka(st.fines))}
      ${st.pax ? row('Fares collected', taka(st.pax.fares)) : ''}</div>`;
    }
    $('arrival-body').innerHTML = html + '</div>';
    void fmtDuration;
  }
}

function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
void ROAD;
