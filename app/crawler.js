// Lizard, gecko and cockroach: anything that runs on legs.
// Each one decides where to go (or obeys the remote), then poses its skeleton to match.
// Positions are 2D wall coordinates: x right, y up. Angles are counter-clockwise.
import * as THREE from './lib/three.module.js';
import { clone } from './lib/SkeletonUtils.js';

const reptileLegs = [['frontL', 2, 0], ['hindR', 6, 0], ['frontR', 2, .5], ['hindL', 6, .5]];   // name, spine bone, step timing

// ---- Tuning: change these while watching the cats ----
// Speeds are in world units per second (the screen is 11.5 wide), pauses in seconds.
export const SPECIES = {
  lizard: {
    dashSpeed: [3.5, 8], creepSpeed: [0.5, 1.2], creepChance: 0.25,   // creepChance: how often it sneaks instead of dashing
    dashLength: [1.2, 5], creepLength: [0.3, 0.9],
    pause: [0.25, 2.2], longPauseChance: 0.15, longPause: [2.5, 5],
    runsBeforeLeaving: [5, 11], wobble: [.2, .9],
    steerSpeed: 5,                                                    // top speed when driven by the remote
    callChance: .2,                                                   // how often it makes a noise when it stops
    nose: 1, length: 2.6, turnRadius: .3, turnRate: 12, yawSpan: .07, wave: [.012, .085, 2.1],
    stride: [.38, .05, .4, .75], legs: reptileLegs,
  },
  gecko: {                                                            // slower and stealthier, with long waits
    dashSpeed: [2.5, 6], creepSpeed: [0.5, 1.3], creepChance: 0.5,
    dashLength: [0.8, 3], creepLength: [0.4, 1.6],
    pause: [0.5, 3], longPauseChance: 0.2, longPause: [3, 6],
    runsBeforeLeaving: [5, 10], wobble: [.1, .6],
    steerSpeed: 4, callChance: .3,
    nose: 1, length: 2, turnRadius: .32, turnRate: 10, yawSpan: .08, wave: [.02, .075, 1.5],
    stride: [.38, .05, .4, .7], legs: reptileLegs,
  },
  cockroach: {                                                        // short, very fast, jerky sprints
    dashSpeed: [4, 9], creepSpeed: [0.8, 1.8], creepChance: 0.3,
    dashLength: [0.6, 4], creepLength: [0.2, 0.8],
    pause: [0.1, 1.3], longPauseChance: 0.12, longPause: [1.5, 4],
    runsBeforeLeaving: [7, 15], wobble: [.2, 1.1],
    steerSpeed: 5.5, callChance: .25,
    nose: .43, length: .95, turnRadius: .14, turnRate: 20, yawSpan: .16, wave: [0, 0, 1],
    stride: [.24, .025, .25, .42],
    legs: [['frontL', 0, 0], ['midR', 0, 0], ['hindL', 0, 0], ['frontR', 0, .5], ['midL', 0, .5], ['hindR', 0, .5]],
  },
};

const UP = new THREE.Vector3(0, 1, 0);
const rand = ([a, b]) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = t => t * t * (3 - 2 * t);
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Crawler {
  constructor(type, template, view, critters) {
    this.type = type;
    this.cfg = SPECIES[type];
    this.view = view;
    this.critters = critters;      // everyone on the wall, to avoid running over each other
    this.object = clone(template);
    this.bones = {};
    this.object.traverse(o => {
      if (o.isBone) {
        // Bones sit flat next to each other, so each can be placed on its own
        o.userData = { q0: o.quaternion.clone(), x: o.position.x, y: -o.position.z, h: o.position.y };
        this.bones[o.name] = o;
      }
      if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; }
    });
    const named = prefix => Object.keys(this.bones).filter(n => n.startsWith(prefix)).sort().map(n => this.bones[n]);
    this.spine = named('spine');
    this.legs = this.cfg.legs.map(([name, at, offset]) => this.makeLeg(name, at, offset));
    this.feelers = [[named('antL'), 1], [named('antR'), -1]].filter(([b]) => b.length).map(([bones, side]) => ({
      bones, side, seed: Math.random() * 9,
      links: bones.slice(1).map((b, i) => {
        const p = bones[i].userData, dx = b.userData.x - p.x, dy = b.userData.y - p.y;
        return { length: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) };
      }),
    }));
    this.pace = 1;                 // from the Speed setting: changes running, not the pauses
    this.sound = null;             // set by main.js: (name, strength) => plays it
    this.lastStep = 0;
    this.input = null;             // set by main.js while the remote controls this one: { x, y }
    this.spawn();
  }

  makeLeg(name, spineIndex, offset) {
    const [upper, lower, foot] = ['upper', 'lower', 'foot'].map(p => this.bones[`${name}_${p}`]);
    const a = upper.userData, b = lower.userData, c = foot.userData, s = this.spine[spineIndex].userData;
    const ux = b.x - a.x, uy = b.y - a.y, lx = c.x - b.x, ly = c.y - b.y;
    return {
      upper, lower, foot, offset, spineIndex,
      hip: [a.x - s.x, a.y], rest: [c.x - s.x, c.y],
      l1: Math.hypot(ux, uy), l2: Math.hypot(lx, ly),
      a1: Math.atan2(uy, ux), a2: Math.atan2(ly, lx),
      bend: Math.sign(ux * ly - uy * lx),
      planted: false, x: 0, y: 0, yaw: 0, from: null,
    };
  }

  // ---- Behaviour ----
  spawn() {
    const { w, h } = this.view;
    const out = .25;
    const start = this.clearest(() => {
      const side = Math.floor(Math.random() * 4), t = (Math.random() - .5) * .7;
      const [x, y] = [[-w / 2 - out, t * h], [w / 2 + out, t * h], [t * w, -h / 2 - out], [t * w, h / 2 + out]][side];
      return { from: { x, y }, x: (Math.random() - .5) * w * .6, y: (Math.random() - .5) * h * .6 };
    });
    this.x = start.from.x; this.y = start.from.y;
    this.goal = { x: start.x, y: start.y };
    this.heading = Math.atan2(this.goal.y - this.y, this.goal.x - this.x);
    // The body follows the trail the nose has left, like a train on its track
    const c = Math.cos(this.heading), s = Math.sin(this.heading);
    this.trail = [];
    for (let d = 4; d >= 0; d -= .05) this.trail.push({ x: this.x - c * d, y: this.y - s * d, s: 4 - d });
    this.dist = 4;
    this.phase = Math.random();
    this.speed = 0;
    this.stride = .5;
    this.runs = Math.round(rand(this.cfg.runsBeforeLeaving));
    this.look = this.lookGoal = 0;
    this.nextLook = .5;
    this.time = this.wobble = this.held = 0;
    this.seen = this.done = this.leaving = this.entered = false;
    this.startRun(false);
    this.pose();
  }

  isInside(x, y, margin = 0) {
    return Math.abs(x) < this.view.w / 2 - margin && Math.abs(y) < this.view.h / 2 - margin;
  }

  // Distance from a point to the nearest part of any other critter on the wall
  gap(x, y) {
    let min = Infinity;
    for (const c of this.critters) {
      if (c !== this) for (const f of c.frames) min = Math.min(min, Math.hypot(f.x - x, f.y - y));
    }
    return min;
  }

  // Tries a few random routes and keeps the first with enough space, or else the roomiest
  clearest(makeRoute) {
    let best = null, bestGap = -1;
    for (let i = 0; i < 10 && bestGap < .9; i++) {
      const r = makeRoute(), from = r.from ?? this;
      const len = Math.hypot(r.x - from.x, r.y - from.y) || 1, reach = Math.min(1, 5 / len);
      let gap = Infinity;
      for (let k = 1; k <= 8; k++) {
        const t = k / 8 * reach;
        gap = Math.min(gap, this.gap(from.x + (r.x - from.x) * t, from.y + (r.y - from.y) * t));
      }
      if (gap > bestGap) { best = r; bestGap = gap; }
    }
    return best;
  }

  // Turns away when another critter is right ahead
  avoid() {
    const look = a => this.gap(this.x + Math.cos(this.heading + a) * .7, this.y + Math.sin(this.heading + a) * .7);
    if (Math.min(look(0), this.gap(this.x, this.y)) > .65) return null;
    return this.heading + (look(.8) > look(-.8) ? 1.4 : -1.4);
  }

  startRun(pickGoal = true) {
    const c = this.cfg, creep = this.seen && Math.random() < c.creepChance;
    this.state = 'run';
    this.topSpeed = rand(creep ? c.creepSpeed : c.dashSpeed);
    this.left = rand(creep ? c.creepLength : c.dashLength);
    this.wobbleSize = creep ? .2 : rand(c.wobble);
    this.wobbleRate = rand([2, 5]);
    if (!pickGoal) return;
    const { w, h } = this.view;
    if (this.runs-- <= 0) {
      // Time to go: head for a point well beyond an edge
      this.leaving = true;
      this.goal = this.clearest(() => {
        const a = this.heading + (Math.random() - .5) * 3;
        return { x: this.x + Math.cos(a) * w * 2, y: this.y + Math.sin(a) * w * 2 };
      });
      this.left = Infinity;
      this.topSpeed = rand(c.dashSpeed);
    } else {
      this.goal = this.clearest(() => ({ x: (Math.random() - .5) * w * .85, y: (Math.random() - .5) * h * .8 }));
    }
  }

  startPause() {
    const c = this.cfg;
    this.state = 'pause';
    this.wait = Math.random() < c.longPauseChance ? rand(c.longPause) : rand(c.pause);
    this.nextLook = rand([.15, .8]);
    this.callIn = Math.random() < c.callChance ? Math.min(this.wait * .5, rand([.2, 1.2])) : Infinity;
  }

  // Used when it gets switched off in the menu
  leave() {
    this.runs = 0;
    this.startRun();
  }

  lookAround(dt) {
    this.nextLook -= dt;
    if (this.nextLook < 0) { this.lookGoal = (Math.random() - .5) * 1.1; this.nextLook = rand([.3, 1.4]); }
  }

  turnTo(angle, dt) {
    const most = Math.min(this.speed / this.cfg.turnRadius, this.cfg.turnRate * Math.max(1, this.pace)) * dt;
    this.heading = wrap(this.heading + clamp(wrap(angle - this.heading), -most, most));
  }

  update(dt) {
    this.time += dt;
    if (!this.entered && this.isInside(this.x, this.y, .5)) this.entered = true;
    if (this.input && this.entered) this.steer(dt);
    else {
      if (this.steering) { this.steering = false; if (!this.leaving) this.startPause(); }
      if (this.state === 'pause') this.rest(dt); else this.run(dt);
    }
    this.look += (this.lookGoal - this.look) * Math.min(1, dt * 22);   // quick, twitchy head

    const step = this.speed * dt;
    if (step > 0) {
      this.x += Math.cos(this.heading) * step;
      this.y += Math.sin(this.heading) * step;
      this.dist += step;
      this.trail.push({ x: this.x, y: this.y, s: this.dist });
      while (this.trail.length > 2 && this.trail[1].s < this.dist - 3.5) this.trail.shift();
      const [base, perSpeed, min, max] = this.cfg.stride;
      this.stride += (clamp(base + this.speed * perSpeed, min, max) - this.stride) * Math.min(1, dt * 8);
      this.phase += step / this.stride;
    }
    this.pose();

    const visible = this.frames.some(f => this.isInside(f.x, f.y, -.45));
    if (visible) this.seen = true;
    else if (this.seen) this.done = true;
  }

  get braking() { return 60 * Math.max(1, this.pace ** 2); }

  rest(dt) {
    this.speed = Math.max(0, this.speed - this.braking * dt);
    this.wait -= dt;
    this.callIn -= dt;
    if (this.callIn <= 0) { this.callIn = Infinity; this.sound?.('Call', 1); }
    this.lookAround(dt);
    const chaser = this.critters.find(c => c !== this && c.input && c.speed > .3 && this.frames.some(f => Math.hypot(f.x - c.x, f.y - c.y) < 1.1));
    if (chaser) this.flee(chaser);
    else if (this.wait <= 0) this.startRun();
  }

  // Bolts away from the critter you are steering
  flee(from) {
    const { w, h } = this.view, a = Math.atan2(this.y - from.y, this.x - from.x) + (Math.random() - .5);
    this.startRun(false);
    this.topSpeed = this.cfg.dashSpeed[1];
    this.left = 3;
    this.goal = { x: clamp(this.x + Math.cos(a) * 3.5, -w * .44, w * .44), y: clamp(this.y + Math.sin(a) * 3.5, -h * .42, h * .42) };
  }

  run(dt) {
    this.lookGoal = 0;
    const top = this.topSpeed * this.pace, target = this.left < .25 ? Math.min(top, 1.5) : top;
    this.speed += clamp(target - this.speed, -50 * dt, 35 * dt);
    this.left -= this.speed * dt;
    const dx = this.goal.x - this.x, dy = this.goal.y - this.y;
    const arrived = Math.hypot(dx, dy) < .35;
    if (arrived) this.left = 0;
    // Never stop off-screen, where the cat would just see an empty wall: leave room to brake
    const room = Math.max(.3, this.speed ** 2 / (2 * this.braking) + .1);
    if (this.left <= 0 && this.isInside(this.x, this.y, room)) this.startPause();
    this.wobble += dt * this.wobbleRate;
    this.turnTo(this.avoid() ?? Math.atan2(dy, dx) + Math.sin(this.wobble * 2.3) * this.wobbleSize, dt);
  }

  // Remote control: a tap is a small step, holding builds up to a sprint
  steer(dt) {
    this.steering = true;
    if (!this.isInside(this.x, this.y, -.25)) {      // steered off the edge: it's gone, a new one will come
      this.leave();
      this.goal = { x: this.x + Math.cos(this.heading) * 40, y: this.y + Math.sin(this.heading) * 40 };
      return;
    }
    const { x, y } = this.input;
    if (x || y) {
      this.held += dt;
      this.lookGoal = 0;
      const target = this.cfg.steerSpeed * this.pace * (.35 + .65 * clamp(this.held / .5, 0, 1));
      this.speed += clamp(target - this.speed, -50 * dt, 35 * dt);
      this.turnTo(Math.atan2(y, x), dt);
    } else {
      this.held = 0;
      this.speed = Math.max(0, this.speed - 45 * dt);
      this.lookAround(dt);
    }
  }

  // ---- Pose ----
  trailAt(behind) {
    const s = this.dist - behind, t = this.trail;
    let lo = 0, hi = t.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m].s <= s) lo = m; else hi = m; }
    const a = t[lo], b = t[hi], f = (s - a.s) / (b.s - a.s || 1);
    return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f];
  }

  place(bone, x, y, yaw, lift = 0) {
    bone.position.set(x, bone.userData.h + lift, -y);
    bone.quaternion.setFromAxisAngle(UP, yaw).multiply(bone.userData.q0);
  }

  pose() {
    const [small, big, over] = this.cfg.wave, span = this.cfg.yawSpan;
    // Side-to-side wave: small at the head, wide at the tail. Driven by distance, so it freezes with the animal.
    const at = behind => {
      const [x, y] = this.trailAt(behind);
      if (!big) return [x, y];
      const [fx, fy] = this.trailAt(Math.max(0, behind - .06)), [bx, by] = this.trailAt(behind + .06);
      const l = Math.hypot(fx - bx, fy - by) || 1;
      const o = Math.sin(this.phase * Math.PI * 2 - behind * 4.2) * (small + big * clamp((behind - .5) / over, 0, 1));
      return [x - (fy - by) / l * o, y + (fx - bx) / l * o];
    };
    this.frames = this.spine.map((bone, i) => {
      const behind = this.cfg.nose - bone.userData.x;
      const [x, y] = at(behind), [fx, fy] = at(Math.max(0, behind - span)), [bx, by] = at(behind + span);
      let yaw = Math.atan2(fy - by, fx - bx);
      if (this.spine.length > 1) yaw += this.look * [.65, .25][i] || 0;
      this.place(bone, x, y, yaw);
      return { x, y, yaw };
    });
    // Breathing, visible when it holds still
    if (this.spine.length > 6) for (const i of [3, 4, 5]) this.spine[i].scale.setScalar(1 + .018 * Math.sin(this.time * 7));
    for (const leg of this.legs) this.poseLeg(leg);
    for (const f of this.feelers) this.poseFeeler(f);
  }

  // Feelers search around when it stops and fold back a little when it runs
  poseFeeler({ bones, side, seed, links }) {
    const f = this.frames[0], c = Math.cos(f.yaw), s = Math.sin(f.yaw), t = this.time, base = bones[0].userData;
    const ox = base.x - this.spine[0].userData.x, oy = base.y;
    let x = f.x + ox * c - oy * s, y = f.y + ox * s + oy * c;
    const fast = clamp(this.speed / 5, 0, 1), amount = 1 - .6 * fast;
    bones.forEach((bone, i) => {
      const sway = (Math.sin(t * 3.1 + seed - i * .5) * .30 + Math.sin(t * 7.3 + seed * 2 - i * .8) * .14) * amount + side * fast * .12 * i;
      this.place(bone, x, y, f.yaw + sway);
      if (links[i]) {
        const a = f.yaw + links[i].angle + sway;
        x += Math.cos(a) * links[i].length; y += Math.sin(a) * links[i].length;
      }
    });
  }

  // Several feet can land together and sprints are very quick, so not every one is heard
  footfall() {
    if (this.time - this.lastStep < .045) return;
    this.lastStep = this.time;
    this.sound?.('Step', clamp(.3 + this.speed / 7, .3, 1));
  }

  poseLeg(leg) {
    const f = this.frames[leg.spineIndex], c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    const world = (x, y) => [f.x + x * c - y * s, f.y + x * s + y * c];
    const [hx, hy] = world(...leg.hip);
    const duty = clamp(.62 - this.speed * .025, .42, .6);     // share of the stride with the foot down
    const reach = this.stride * duty / 2;
    const [tx, ty] = world(leg.rest[0] + reach, leg.rest[1]);

    const p = (((this.phase + leg.offset) % 1) + 1) % 1;
    let lift = 0;
    if (leg.from === null) {
      [leg.x, leg.y] = world(...leg.rest); leg.yaw = f.yaw; leg.from = { x: leg.x, y: leg.y, yaw: leg.yaw };
    } else if (p < duty) {
      if (!leg.planted) { leg.planted = true; leg.x = tx; leg.y = ty; leg.yaw = f.yaw; this.footfall(); }   // foot sticks to the wall
    } else {
      if (leg.planted) { leg.planted = false; leg.from = { x: leg.x, y: leg.y, yaw: leg.yaw }; }
      const t = ease((p - duty) / (1 - duty));
      leg.x = leg.from.x + (tx - leg.from.x) * t;
      leg.y = leg.from.y + (ty - leg.from.y) * t;
      leg.yaw = leg.from.yaw + wrap(f.yaw - leg.from.yaw) * t;
      lift = Math.sin(t * Math.PI) * .035;
    }

    // Two-bone IK. If the body has moved too far, the foot gets dragged along.
    let dx = leg.x - hx, dy = leg.y - hy, d = Math.hypot(dx, dy) || 1e-6;
    const fit = clamp(d, Math.abs(leg.l1 - leg.l2) + .06, (leg.l1 + leg.l2) * .98);
    if (fit !== d) { dx *= fit / d; dy *= fit / d; d = fit; leg.x = hx + dx; leg.y = hy + dy; }
    const inner = Math.acos(clamp((leg.l1 ** 2 + d * d - leg.l2 ** 2) / (2 * leg.l1 * d), -1, 1));
    const a1 = Math.atan2(dy, dx) - leg.bend * inner;
    const kx = hx + Math.cos(a1) * leg.l1, ky = hy + Math.sin(a1) * leg.l1;
    const a2 = Math.atan2(leg.y - ky, leg.x - kx);
    this.place(leg.upper, hx, hy, a1 - leg.a1);
    this.place(leg.lower, kx, ky, a2 - leg.a2, lift * .5);
    this.place(leg.foot, leg.x, leg.y, leg.yaw, lift);
  }

  get centre() { return this.frames[Math.min(4, this.frames.length - 1)]; }

  dispose() {
    this.object.removeFromParent();
    this.object.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
  }
}
