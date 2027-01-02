// The butterfly flies above the wall, flutters unpredictably and sometimes lands.
import * as THREE from './lib/three.module.js';
import { clone } from './lib/SkeletonUtils.js';

// ---- Tuning: change these while watching the cats ----
export const TUNING = {
  speed: [1.3, 3.4],          // world units per second (the screen is 11.5 wide)
  steerSpeed: 3,              // when driven by the remote
  changeMind: [.12, .5],      // seconds between random swerves
  swerve: 1.3,                // how wild the swerves are
  height: [.55, 1.1],         // distance from the wall: a higher flight moves the shadow further away
  flapsPerSecond: 8,
  landChance: .4,
  sit: [1.5, 5],              // seconds on the wall
  stopsBeforeLeaving: [5, 10],
};

const UP = new THREE.Vector3(0, 1, 0), FORWARD = new THREE.Vector3(1, 0, 0);
const turn = new THREE.Quaternion(), roll = new THREE.Quaternion();
const rand = ([a, b]) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Butterfly {
  constructor(type, template, view, critters) {
    this.type = type;
    this.view = view;
    this.critters = critters;
    this.object = clone(template);
    this.wings = [];
    this.object.traverse(o => {
      if (o.isBone && /^(fore|hind)[LR]$/.test(o.name)) {
        this.wings.push({ bone: o, q0: o.quaternion.clone(), side: o.name.endsWith('L') ? 1 : -1, hind: o.name.startsWith('hind') });
      }
      if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; }
    });
    this.pace = 1;                // from the Speed setting: changes flying, not wing beats or rests
    this.sound = null;            // set by main.js: (name, strength) => plays it
    this.input = null;            // set by main.js while the remote controls this one: { x, y }
    this.frames = [];             // where others must not run: only while it sits on the wall

    const { w, h } = view, side = Math.floor(Math.random() * 4), t = (Math.random() - .5) * .7, out = .8;
    [this.x, this.y] = [[-w / 2 - out, t * h], [w / 2 + out, t * h], [t * w, -h / 2 - out], [t * w, h / 2 + out]][side];
    this.goal = { x: (Math.random() - .5) * w * .6, y: (Math.random() - .5) * h * .6 };
    this.heading = Math.atan2(this.goal.y - this.y, this.goal.x - this.x);
    this.height = this.heightGoal = rand(TUNING.height);
    this.speed = this.speedGoal = rand(TUNING.speed);
    this.stops = Math.round(rand(TUNING.stopsBeforeLeaving));
    this.state = 'fly';
    this.swerve = this.swerveTimer = this.time = this.idle = this.bank = 0;
    this.flap = Math.random() * 6;
    this.wing = .3;
    this.glide = 0;
    this.willLand = this.seen = this.done = this.leaving = this.entered = false;
    this.pose(0);
  }

  get centre() { return { x: this.x, y: this.y }; }

  isInside(margin = 0) {
    return Math.abs(this.x) < this.view.w / 2 - margin && Math.abs(this.y) < this.view.h / 2 - margin;
  }

  // Distance to the nearest critter on the wall
  gap(x, y) {
    let min = Infinity;
    for (const c of this.critters) if (c !== this) for (const f of c.frames) min = Math.min(min, Math.hypot(f.x - x, f.y - y));
    return min;
  }

  nextGoal() {
    const { w, h } = this.view;
    if (this.stops-- <= 0) return this.leave();
    this.goal = { x: (Math.random() - .5) * w * .85, y: (Math.random() - .5) * h * .8 };
    this.willLand = Math.random() < TUNING.landChance;
  }

  leave() {
    const a = this.heading + (Math.random() - .5) * 2;
    this.goal = { x: this.x + Math.cos(a) * 40, y: this.y + Math.sin(a) * 40 };
    this.leaving = true;
    this.willLand = false;
    this.takeOff();
  }

  land() {
    this.state = 'sit';
    this.sitFor = rand(TUNING.sit);
    this.heightGoal = .02;
  }

  takeOff() {
    this.state = 'fly';
    this.heightGoal = rand(TUNING.height);
    this.frames = [];
  }

  update(dt) {
    this.time += dt;
    if (!this.entered && this.isInside(.4)) this.entered = true;
    if (this.input && this.entered && !this.leaving && !this.isInside(-.3)) {   // steered off the edge
      this.leave();
      this.goal = { x: this.x + Math.cos(this.heading) * 40, y: this.y + Math.sin(this.heading) * 40 };
    }
    const steered = this.input && this.entered && !this.leaving;
    let want = this.heading, rate = 6;

    if (steered) {
      const { x, y } = this.input;
      if (x || y) {
        this.idle = 0;
        if (this.state === 'sit') this.takeOff();
        want = Math.atan2(y, x) + Math.sin(this.time * 9) * .25;
        this.speedGoal = TUNING.steerSpeed;
        rate = 9;
      } else {                                     // no button held: hover briefly, then land
        this.idle += dt;
        this.speedGoal = .3;
        if (this.state === 'fly' && this.idle > .6 && this.isInside(.2)) this.land();
      }
    } else if (this.state === 'fly') {
      this.swerveTimer -= dt;
      if (this.swerveTimer <= 0) {
        this.swerveTimer = rand(TUNING.changeMind);
        this.swerve = (Math.random() - .5) * 2 * TUNING.swerve;
        this.speedGoal = rand(TUNING.speed);
        if (Math.random() < .25) this.heightGoal = rand(TUNING.height);
        if (Math.random() < .15) this.glide = rand([.15, .4]);
      }
      const dx = this.goal.x - this.x, dy = this.goal.y - this.y, far = Math.hypot(dx, dy);
      want = Math.atan2(dy, dx) + this.swerve * clamp(far / 1.5, .2, 1);
      if (far < .5) {
        if (this.willLand && this.gap(this.x, this.y) > 1.3) this.land();
        this.nextGoal();
      }
    } else {
      this.sitFor -= dt;
      if (this.sitFor <= 0 || this.gap(this.x, this.y) < 1) this.takeOff();   // startled when something runs close
    }

    if (this.state === 'sit') {
      this.speedGoal = 0;
      want = this.heading;
      if (this.height < .3) this.frames = [{ x: this.x, y: this.y }];
    }
    this.speed += (this.speedGoal * this.pace - this.speed) * Math.min(1, dt * 7);
    this.height += (this.heightGoal - this.height) * Math.min(1, dt * 5);
    rate *= Math.max(1, this.pace);
    const spin = clamp(wrap(want - this.heading) * 5, -rate, rate);
    this.heading = wrap(this.heading + spin * dt);
    this.bank += (clamp(spin * .07, -.4, .4) - this.bank) * Math.min(1, dt * 10);
    this.x += Math.cos(this.heading) * this.speed * dt;
    this.y += Math.sin(this.heading) * this.speed * dt;
    this.pose(dt);

    if (this.isInside(-.5)) this.seen = true;
    else if (this.seen && !this.isInside(-1.8)) this.done = true;   // its shadow reaches further than its wings
  }

  pose(dt) {
    const flying = this.height > .12 || this.state === 'fly';
    this.glide -= dt;
    const beat = Math.floor(this.flap / (Math.PI * 2));
    this.flap += dt * Math.PI * 2 * TUNING.flapsPerSecond;
    if (flying && this.glide <= 0 && Math.floor(this.flap / (Math.PI * 2)) > beat) this.sound?.('Step', 1);
    const angle = !flying ? .75 + .55 * Math.sin(this.time * 1.7)          // slowly opens and closes its wings
      : this.glide > 0 ? .2 : .32 + .78 * Math.sin(this.flap);
    this.wing += (angle - this.wing) * Math.min(1, dt * (flying ? 60 : 8));
    for (const w of this.wings) {
      const a = (this.wing * (w.hind ? .88 : 1)) * w.side;
      w.bone.quaternion.setFromAxisAngle(FORWARD, a).multiply(w.q0);
    }
    // Each downstroke pushes the body up a little
    const bob = flying ? Math.cos(this.flap) * .045 : 0;
    this.object.position.set(this.x, this.height + bob, -this.y - bob);
    turn.setFromAxisAngle(UP, this.heading);
    roll.setFromAxisAngle(FORWARD, flying ? -this.bank : 0);
    this.object.quaternion.copy(turn).multiply(roll);
  }

  dispose() {
    this.object.removeFromParent();
    this.object.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
  }
}
