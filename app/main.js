// Peter&Arni TV. On the PC: arrows, Enter and Escape stand in for the remote; F or click = fullscreen; ?debug = frame rate.
import * as THREE from './lib/three.module.js';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { Crawler } from './crawler.js';
import { Butterfly } from './butterfly.js';
import { Menu, TYPES, SPEEDS, settings, wanted } from './menu.js';
import { Sounds } from './sounds.js';

const SPAWN_GAP = [.6, 3.5];                    // seconds between arrivals
const HANDS_OFF = 20;                           // seconds without steering until the critter acts by itself again
const WALL = { w: 11.5, h: 11.5 * 9 / 16 };     // same size as in blender/build_wall.py
// Steps down if the TV can't keep up: first coarser shadows, then fewer pixels
const QUALITY = [
  { pixels: 1, shadow: 2048 }, { pixels: 1, shadow: 1024 }, { pixels: .8, shadow: 1024 },
  { pixels: .65, shadow: 1024 }, { pixels: .5, shadow: 1024 },
];
const view = { ...WALL };
const options = new URLSearchParams(location.search);
let quality = 0;

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 20);
camera.position.set(0, 10, 0);
camera.up.set(0, 0, -1);
camera.lookAt(0, 0, 0);

// Same sun direction as the wall render, so shadows agree with the plaster
const sun = new THREE.DirectionalLight(0xfff0d6, 3.5);
sun.position.set(-.55, .62, -.62).multiplyScalar(8);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 5, bottom: -5, near: 1, far: 16 });
sun.shadow.normalBias = .008;
sun.shadow.radius = 2;
scene.add(sun, new THREE.HemisphereLight(0xcfe2ff, 0xe8e0d0, 1.3));

const flat = new THREE.PlaneGeometry(WALL.w, WALL.h).rotateX(-Math.PI / 2);
const texture = await new THREE.TextureLoader().loadAsync('./assets/wall.jpg');
texture.colorSpace = THREE.SRGBColorSpace;
const wall = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ map: texture }));
wall.position.y = -.01;
const shadows = new THREE.Mesh(flat, new THREE.ShadowMaterial({ color: 0x1c2536, opacity: .55 }));
shadows.receiveShadow = true;
scene.add(wall, shadows);

const loader = new GLTFLoader();
const models = Object.fromEntries(await Promise.all(TYPES.map(async t => [t, (await loader.loadAsync(`./assets/${t}.glb`)).scene])));

function resize() {
  const aspect = innerWidth / innerHeight;
  // Fill the screen, cropping the wall if the window isn't 16:9
  view.w = Math.min(WALL.w, WALL.h * aspect);
  view.h = view.w / aspect;
  Object.assign(camera, { left: -view.w / 2, right: view.w / 2, top: view.h / 2, bottom: -view.h / 2 });
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * QUALITY[quality].pixels);
  renderer.setSize(innerWidth, innerHeight);
}
function setQuality(level) {
  quality = level;
  sun.shadow.mapSize.setScalar(QUALITY[level].shadow);
  sun.shadow.map?.dispose();
  sun.shadow.map = null;         // three.js makes a new one at the new size
  resize();
}
addEventListener('resize', resize);
resize();

let info = null;
window.toggleInfo = () => {
  if (info) { info.remove(); info = null; return; }
  info = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'info', textContent: '...' }));
};
const menu = new Menu({ showsInfo: () => Boolean(info), toggleInfo: window.toggleInfo });

const sounds = new Sounds(view);
sounds.wake();
for (const type of ['click', 'keydown']) addEventListener(type, () => sounds.wake());
document.addEventListener('visibilitychange', () => document.hidden ? sounds.sleep() : sounds.wake());

// ---- Who is on the wall ----
const critters = [];
let nextSpawn = 0;

function add(type) {
  const c = new (type === 'butterfly' ? Butterfly : Crawler)(type, models[type], view, critters);
  c.sound = (kind, strength) => sounds.play(type + kind, c.x, strength);
  critters.push(c);
  scene.add(c.object);
}

let lastAmounts = '';

function step(dt) {
  menu.tick(dt);
  const amounts = TYPES.map(wanted).join();
  if (amounts !== lastAmounts) {          // a different load: try full quality again
    lastAmounts = amounts;
    slow = 0;
    if (quality > 0) setQuality(0);
  }
  for (const type of TYPES) {
    const extra = critters.filter(c => c.type === type && !c.leaving);
    while (extra.length > wanted(type)) {
      const c = extra.pop();
      c.input = null;
      c.leave();
    }
  }
  nextSpawn -= dt;
  if (nextSpawn <= 0) {
    // One entry per missing critter, so bigger shortages are filled faster
    const missing = TYPES.flatMap(type => Array(Math.max(0, wanted(type) - critters.filter(c => c.type === type).length)).fill(type));
    if (missing.length) {
      // The one you steer comes back first
      add(missing.includes(settings.steer) && !driven ? settings.steer : missing[Math.floor(Math.random() * missing.length)]);
      nextSpawn = (SPAWN_GAP[0] + Math.random() * (SPAWN_GAP[1] - SPAWN_GAP[0])) / missing.length;
    }
  }
  drive(dt);
  sounds.setVolume(settings.sound);
  for (let i = critters.length - 1; i >= 0; i--) {
    critters[i].pace = SPEEDS[settings.speed];
    critters[i].update(dt);
    if (critters[i].done) {
      critters[i].dispose();
      critters.splice(i, 1);
      nextSpawn = Math.max(nextSpawn, .3);
    }
  }
}

// ---- Remote control ----
const held = new Set();
let driven = null, handsOff = 0, ringTime = 0;

// A ring under the critter shows which one you have just taken over
const ring = new THREE.Mesh(new THREE.RingGeometry(.86, .94, 64).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xf7b526, transparent: true, depthWrite: false }));
ring.position.y = .002;
scene.add(ring);

function drive(dt) {
  if (driven && (driven.type !== settings.steer || !critters.includes(driven) || driven.leaving)) {
    driven.input = null;
    driven = null;
  }
  if (settings.steer && !driven) {
    const options = critters.filter(c => c.type === settings.steer && !c.leaving);
    driven = options.find(c => c.entered) ?? options[0] ?? null;
    if (driven) { ringTime = 3; handsOff = 0; }
  }
  handsOff += dt;
  if (held.size && !menu.isOpen) {
    if (handsOff > HANDS_OFF) ringTime = 2;
    handsOff = 0;
  }
  if (driven) {
    driven.input = handsOff > HANDS_OFF ? null : {
      x: held.has('right') - held.has('left'),
      y: held.has('up') - held.has('down'),
    };
  }
  // The ring waits until the critter has walked onto the screen
  if (driven?.entered) ringTime -= dt;
  ring.visible = Boolean(driven?.entered) && ringTime > 0;
  if (ring.visible) {
    ring.position.x = driven.centre.x;
    ring.position.z = -driven.centre.y;
    ring.scale.setScalar(1 + .06 * Math.sin(ringTime * 8));
    ring.material.opacity = Math.min(1, ringTime);
  }
}

// Called by the TV app (MainActivity.java) for every button. Returns true if the button was used.
window.remote = (key, down) => {
  if (!down) { held.delete(key); return true; }
  hint.classList.remove('show');
  if (menu.isOpen) menu.press(key);
  else if (key === 'ok') { held.clear(); menu.open(); }
  else if (key === 'back') return false;
  else held.add(key);
  return true;
};
window.releaseKeys = () => held.clear();

const hint = document.getElementById('hint');
hint.classList.add('show');
setTimeout(() => hint.classList.remove('show'), 7000);

const fullscreen = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
if (!options.has('tv')) {
  addEventListener('click', fullscreen);
  addEventListener('keydown', e => { if (e.key === 'f' || e.key === 'F') fullscreen(); });
  const keys = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', Enter: 'ok', Escape: 'back' };
  for (const type of ['keydown', 'keyup']) {
    addEventListener(type, e => { if (keys[e.key] && !e.repeat) window.remote(keys[e.key], type === 'keydown'); });
  }
  addEventListener('blur', () => window.releaseKeys());
}

if (options.has('debug')) {
  window.toggleInfo();
  window.catTV = { step, critters, view, renderer, scene, camera, settings, menu, held, sounds, get driven() { return driven; } };
}

let last = performance.now(), frames = 0, since = last, slow = 0;

// Called about once a second. Three slow seconds in a row = draw fewer pixels.
function checkSpeed(fps) {
  slow = fps < (quality === 0 ? 58 : 52) ? slow + 1 : 0;
  if (slow >= 3 && quality < QUALITY.length - 1) { slow = 0; setQuality(quality + 1); }
  if (info) info.textContent = `${Math.round(fps)} fps  ${critters.length} critters  ${renderer.domElement.width}x${renderer.domElement.height}`;
}

renderer.setAnimationLoop(now => {
  if (!window.catTV?.paused) step(Math.min(.05, Math.max(0, (now - last) / 1000)));
  if (now - last > 1000) { since = now; frames = 0; slow = 0; }   // was in the background
  last = now;
  renderer.render(scene, camera);
  renderer.domElement.classList.add('running');
  frames++;
  if (now - since > 1000) {
    checkSpeed(frames * 1000 / (now - since));
    frames = 0; since = now;
  }
});
