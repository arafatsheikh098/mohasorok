// Simple but weighty bus dynamics: kinematic bicycle model around the rear axle,
// torque curve + 6-speed automatic gearbox, air brakes, aero + rolling drag.
import * as THREE from 'three';

const GEARS = [5.0, 3.1, 2.05, 1.45, 1.05, 0.74];
const REV = 4.8;
const FINAL = 3.6;
const G = 9.81;
// ⚡ Unlimited race mode: no limiter and an engine far beyond any real bus. Traction-limited pull up to ~110 km/h
// (0 → 100 km/h in about 3.5 s), then constant power, so it keeps pulling as long as you hold the pedal; only the
// air drag sets the top speed (~360 km/h). Brakes and cornering grip are raised too, or no curve could be made.
export const UNLIMITED = { acc: 8.5, pw: 260, brake: 11, grip: 11, steerV: 20 };
// Space (handbrake) in m/s²: gentle when driving normally; in a race it is the hard stop, and harder still in Unlimited
// Trip-mode pickup: a city-bus launch, 0 → 50 km/h in about 3 s. Full PICKUP.acc up to PICKUP.full km/h, fading
// back to the plain engine by PICKUP.fade km/h, so cruising, top speed and the highway feel are unchanged.
const PICKUP = { acc: 5.0, full: 50, fade: 65 };
const HANDBRAKE = { normal: 4, race: 10, unlimited: 14 };
const TORQUE = [[500, 900], [800, 1500], [1100, 1950], [1500, 1950], [1900, 1750], [2300, 1450], [2600, 0]];

function curveAt(curve, rpm) {
  for (let i = 0; i < curve.length - 1; i++) {
    const [r0, t0] = curve[i], [r1, t1] = curve[i + 1];
    if (rpm <= r1) return t0 + ((t1 - t0) * (Math.max(rpm, r0) - r0)) / (r1 - r0);
  }
  return 0;
}
function torqueAt(rpm) {
  for (let i = 0; i < TORQUE.length - 1; i++) {
    const [r0, t0] = TORQUE[i], [r1, t1] = TORQUE[i + 1];
    if (rpm <= r1) return t0 + ((t1 - t0) * (Math.max(rpm, r0) - r0)) / (r1 - r0);
  }
  return 0;
}

export class BusPhysics {
  constructor(spec) {
    this.spec = spec;
    this.mass = spec.mass;
    this.torqueScale = spec.power / 300;
    this.wheelR = spec.wheelR;
    this.wheelbase = spec.wheelbase;
    this.pos = new THREE.Vector3();   // rear axle, ground
    this.yaw = 0;
    this.v = 0;                       // m/s along heading (negative = reversing)
    this.steer = 0;                   // front wheel angle (rad)
    this.gear = 1;                    // -1 = R
    this.rpm = 600;
    this.shiftTimer = 0;
    this.throttle = 0;
    this.brake = 0;
    this.roll = 0; this.pitch = 0;
    this.latAcc = 0; this.lonAcc = 0;
    this.wheelSpin = 0;
    this.reverseHold = 0;
    this.cruise = null;
    this.offroad = 0;
    this.grip = 1;                    // road grip: 1 dry, ~0.75 on a wet road (weather.js)
    this.governor = 140 / 3.6;      // top speed limiter
    this.unlimited = false;           // ⚡ Unlimited race mode (UNLIMITED above)
    this.pickup = false;              // trip mode (not a race): the quick launch (PICKUP above)
    this.race = false;                // in a race (not a convoy): Space brakes hard (HANDBRAKE)
    this.drive = spec.drive || null;  // a car or a motorbike (src/personal.js), else the bus's diesel
    if (this.drive?.top) this.governor = this.drive.top / 3.6;
    else if (this.drive) this.governor = Infinity;
  }

  place(pos, yaw) {
    this.pos.copy(pos);
    this.yaw = yaw;
    this.v = 0; this.steer = 0; this.gear = 1; this.rpm = 600;
    this.cruise = null;
  }

  forward(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  update(dt, input) {
    const spec = this.spec;
    let thr = input.throttle, brk = input.brake;
    const speed = Math.abs(this.v);

    // auto reverse: hold brake while stopped
    if (this.gear > 0) {
      if (speed < 0.3 && brk > 0.5 && thr < 0.05) {
        this.reverseHold += dt;
        if (this.reverseHold > 0.6) { this.gear = -1; this.reverseHold = 0; }
      } else this.reverseHold = 0;
    } else {
      if (speed < 0.3 && thr > 0.5 && brk < 0.05) {
        this.reverseHold += dt;
        if (this.reverseHold > 0.3) { this.gear = 1; this.reverseHold = 0; }
      } else this.reverseHold = 0;
      // in reverse: S drives backwards, W brakes
      [thr, brk] = [brk, thr];
    }

    // cruise control
    if (this.cruise != null) {
      if (brk > 0.1 || this.gear < 0) this.cruise = null;
      else if (thr < 0.05) thr = THREE.MathUtils.clamp((this.cruise - this.v) * 0.6, 0, 1);
    }
    this.throttle = thr;
    this.brake = brk;

    const D = this.drive, unl = this.unlimited;
    const hb = input.handbrake ? HANDBRAKE[unl ? 'unlimited' : this.race ? 'race' : 'normal'] * this.mass : 0;
    let drive = 0, aero, roll, brakeF, engBrake;
    if (D) {
      // ---- a car or a motorbike (src/personal.js): its own torque curve, gearbox, drag and brakes
      drive = this._personalDrive(dt, thr, speed, D, unl);
      aero = 0.5 * 1.2 * D.CdA * this.v * this.v;
      roll = (D.crr + this.offroad * 0.05) * this.mass * G;
      brakeF = (brk * (unl ? Math.max(D.brake, UNLIMITED.brake) : D.brake) * this.mass + hb) * (0.35 + 0.65 * this.grip);
      const top = D.gears[D.gears.length - 1], ratio = this.gear > 0 ? D.gears[this.gear - 1] : top;
      engBrake = thr < 0.05 && speed > 1 ? D.engBrake * this.mass * (ratio / top) ** 0.6 : 0;
    } else {
      // gearbox
      const wheelRpm = (speed / this.wheelR) * (60 / (2 * Math.PI));
      const ratio = this.gear < 0 ? REV : GEARS[this.gear - 1];
      const engineRpm = wheelRpm * ratio * FINAL;
      if (this.shiftTimer > 0) this.shiftTimer -= dt;
      if (this.gear > 0 && this.shiftTimer <= 0) {
        if (engineRpm > 1750 && this.gear < GEARS.length) { this.gear++; this.shiftTimer = 0.45; }
        else if (engineRpm < 950 && this.gear > 1) { this.gear--; this.shiftTimer = 0.35; }
      }
      const idle = 600;
      const clutchRpm = Math.max(engineRpm, idle + thr * 700);
      this.rpm += (clutchRpm - this.rpm) * Math.min(1, dt * 6);
      if (unl) this.rpm = Math.min(this.rpm, 2550);     // (the gauge and engine sound stay in range far past the real top gear)

      if (this.shiftTimer <= 0 && thr > 0) {
        const T = torqueAt(this.rpm) * this.torqueScale;
        drive = (thr * T * ratio * FINAL * 0.88) / this.wheelR;
        if (this.gear > 0 && this.v > this.governor) drive *= Math.max(0, 1 - (this.v - this.governor) * 2);
        if (this.gear < 0 && speed > 4) drive = 0;
      }
      aero = 0.5 * 1.2 * 0.6 * 8.2 * this.v * this.v;
      roll = (0.009 + this.offroad * 0.05) * this.mass * G;
      brakeF = (brk * (unl ? UNLIMITED.brake : 6.5) * this.mass + hb) * (0.35 + 0.65 * this.grip);   // wet road: longer stops
      // engine braking / retarder when off throttle
      engBrake = thr < 0.05 && speed > 1 ? 0.25 * this.mass * (this.gear > 0 ? 1 / this.gear + 0.15 : 0.2) : 0;
    }
    // ⚡ no gear changes eating the pull, no limiter: traction first, then constant power
    if (unl && this.gear > 0 && thr > 0) drive = thr * this.mass * Math.min(UNLIMITED.acc, UNLIMITED.pw / Math.max(1, speed));
    if (this.pickup && !unl && this.gear > 0 && thr > 0) {
      const kmh = speed * 3.6, k = kmh <= PICKUP.full ? 1 : Math.max(0, 1 - (kmh - PICKUP.full) / (PICKUP.fade - PICKUP.full));
      if (k > 0) drive = Math.max(drive, thr * this.mass * PICKUP.acc * k);
    }
    const dir = this.gear < 0 ? -1 : 1;
    const sgn = Math.sign(this.v) || dir;

    const push = (dir * drive) / this.mass;
    const resist = (aero + roll + brakeF + engBrake) / this.mass;
    const v0 = this.v;
    if (speed > 0.05) {
      // resistances oppose motion and can stop the bus, never push it backwards
      const nv = v0 + (push - sgn * resist) * dt;
      this.v = Math.sign(nv) !== Math.sign(v0) && Math.abs(push) < resist ? 0 : nv;
    } else if (Math.abs(push) > resist) {
      this.v = v0 + (push - Math.sign(push) * resist) * dt;
    } else this.v = 0;
    this.lonAcc = (this.v - v0) / Math.max(dt, 1e-4);

    // steering: speed-sensitive lock sized so full lock always gives ~6 m/s² of cornering
    // (about 0.6 g, what a coach on good tyres can hold). Before, a grip cap and an extra
    // understeer factor stacked up to only ~3 m/s² at 90 km/h, so curves and quick
    // overtakes could not be made.
    // (a car or a bike: its own lock, grip and understeer — a car holds ~0.85 g, a sport bike leans to ~40°)
    const under = 1 / (1 + (speed / 40) ** 2 * (D ? D.under : 0.5));
    const A_MAX = (unl ? Math.max(UNLIMITED.grip, D?.grip || 0) : D ? D.grip : 6.0) * this.grip;     // less cornering grip in the wet
    const lock = D ? D.lock : 0.62, steerV = unl ? Math.max(UNLIMITED.steerV, D?.steerV || 0) : D ? D.steerV : 14;
    const maxSteer = Math.min(lock / (1 + (speed / steerV) ** 2), Math.atan((A_MAX * this.wheelbase) / Math.max(1, speed * speed * under)));
    this.maxSteer = maxSteer;
    const target = input.steer * maxSteer;
    const rate = ((input.steer === 0 ? 2.4 : 1.8) * (1 / (1 + speed / 25)) + 0.5) * (D ? D.steerK : 1);
    this.steer += THREE.MathUtils.clamp(target - this.steer, -rate * dt, rate * dt);

    const yawRate = (this.v * Math.tan(this.steer) * under) / this.wheelbase;
    this.yaw += yawRate * dt;
    this.latAcc = this.v * yawRate;
    this.pos.x += Math.sin(this.yaw) * this.v * dt;
    this.pos.z += Math.cos(this.yaw) * this.v * dt;

    // body motion (springy)
    let rollT, pitchT;
    if (D?.lean) {
      // a motorbike leans INTO the turn, as far as the cornering needs (tan lean = a / g); stopped, it rests on the left foot
      const k = Math.min(1, speed / 3);
      rollT = -Math.atan2(this.latAcc, G) * k - 0.1 * (1 - k);
      pitchT = THREE.MathUtils.clamp(-this.lonAcc * D.pitch, -D.pitchMax, D.pitchMax);
      this.roll += (rollT - this.roll) * Math.min(1, dt * 6);
    } else {
      rollT = D ? THREE.MathUtils.clamp(this.latAcc * D.roll, -D.rollMax, D.rollMax) : THREE.MathUtils.clamp(this.latAcc * 0.014, -0.07, 0.07); // lean to the outside of the turn
      pitchT = D ? THREE.MathUtils.clamp(-this.lonAcc * D.pitch, -D.pitchMax, D.pitchMax) : THREE.MathUtils.clamp(-this.lonAcc * 0.006, -0.04, 0.04);
      this.roll += (rollT - this.roll) * Math.min(1, dt * (D ? 5 : 3.5));
    }
    this.pitch += (pitchT - this.pitch) * Math.min(1, dt * 4);
    this.wheelSpin += (this.v / this.wheelR) * dt;
    void spec;
  }

  // a car's or a bike's engine and gearbox: torque from its curve at the engine speed, through the gear and final
  // drive to the wheel; shifts up sooner on a light throttle, later when floored; a clutch that slips at take-off
  _personalDrive(dt, thr, speed, D, unl) {
    const n = D.gears.length;
    const perMs = 60 / (2 * Math.PI * this.wheelR);          // wheel rpm per m/s
    if (this.gear > n) this.gear = n;
    const ratio = this.gear < 0 ? (D.rev || D.gears[0]) : D.gears[this.gear - 1];
    const engineRpm = speed * perMs * ratio;
    if (this.shiftTimer > 0) this.shiftTimer -= dt;
    if (this.gear > 0 && this.shiftTimer <= 0) {
      const up = D.upLo + (D.upHi - D.upLo) * thr;
      const nextRpm = this.gear < n ? speed * perMs * D.gears[this.gear] : 0;
      if (engineRpm > up && this.gear < n && nextRpm > D.idle * 1.3) { this.gear++; this.shiftTimer = D.shiftT; }
      else if (this.gear > 1 && speed * perMs * D.gears[this.gear - 2] < up * D.dnK) { this.gear--; this.shiftTimer = D.shiftT * 0.8; }
    }
    const slip = D.idle + thr * (D.redline * 0.32);            // the clutch slips at take-off
    const target = Math.min(D.redline, Math.max(engineRpm, this.gear > 0 && thr > 0.05 ? slip : D.idle));
    this.rpm += (target - this.rpm) * Math.min(1, dt * 8);
    if (unl) this.rpm = Math.min(this.rpm, D.redline - 200);
    if (thr <= 0 || this.shiftTimer > 0 && this.gear > 0) return 0;
    if (this.gear < 0) return speed < D.revMax ? thr * this.mass * (D.rev ? 2.5 : 1.0) : 0;   // (a bike is pushed back with the feet)
    const T = curveAt(D.curve, Math.max(this.rpm, D.idle));
    let F = (thr * T * ratio * D.eta) / this.wheelR;
    F = Math.min(F, D.acc0 * this.mass);                        // traction (a bike: before the front lifts)
    if (engineRpm >= D.redline) F = 0;                          // rev limiter
    if (this.v > this.governor) F *= Math.max(0, 1 - (this.v - this.governor) * 2);
    return F;
  }

  gearLabel() {
    if (this.gear < 0) return 'R';
    if (Math.abs(this.v) < 0.2 && this.throttle < 0.05) return 'N';
    return (this.drive?.lean ? '' : 'D') + this.gear;      // (a bike: just the gear number)
  }
}
