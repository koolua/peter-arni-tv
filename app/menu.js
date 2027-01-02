// The on-screen menu and the saved settings. Everything works with the remote's arrows, OK and Back.

export const TYPES = ['lizard', 'gecko', 'cockroach', 'butterfly'];
const LABELS = { lizard: 'Lizard', gecko: 'Gecko', cockroach: 'Cockroach', butterfly: 'Butterfly' };
const MAX_EACH = 5;
const CLOSE_AFTER = 30;       // seconds without a button press, in case a paw opened it
const STORE = 'peter-arni-tv';

const DEFAULTS = {
  critters: {
    lizard: { on: true, count: 1 },
    gecko: { on: true, count: 1 },
    cockroach: { on: false, count: 1 },
    butterfly: { on: true, count: 1 },
  },
  steer: null,                // which critter the remote controls, or null
  speed: 'normal',
  sound: 'normal',
};

export const SPEEDS = { slow: .6, normal: 1, fast: 1.4, 'super fast': 2 };
const SOUNDS = ['off', 'quiet', 'normal', 'loud'];

export const settings = load();

function load() {
  const s = structuredClone(DEFAULTS);
  try {
    const saved = JSON.parse(localStorage.getItem(STORE));
    for (const t of TYPES) {
      const c = saved?.critters?.[t];
      if (c) s.critters[t] = { on: c.on === true, count: Math.min(MAX_EACH, Math.max(1, Math.round(c.count) || 1)) };
    }
    if (Object.keys(SPEEDS).includes(saved?.speed)) s.speed = saved.speed;
    if (SOUNDS.includes(saved?.sound)) s.sound = saved.sound;
    if (TYPES.includes(saved?.steer) && s.critters[saved.steer].on) s.steer = saved.steer;
  } catch { /* nothing saved yet, or not readable: use the defaults */ }
  return s;
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* settings just won't be remembered */ }
}

export const wanted = type => settings.critters[type].on ? settings.critters[type].count : 0;

export class Menu {
  constructor({ showsInfo, toggleInfo }) {
    this.rows = [
      ...TYPES.map(type => ({
        label: LABELS[type],
        value: () => settings.critters[type].on ? String(settings.critters[type].count) : 'Off',
        off: () => !settings.critters[type].on,
        ok: () => this.setOn(type, !settings.critters[type].on),
        move: d => this.changeCount(type, d),
      })),
      {
        label: 'Steer with remote', gapBefore: true,
        value: () => settings.steer ? LABELS[settings.steer] : 'Nobody',
        off: () => !settings.steer,
        ok: () => this.changeSteer(1),
        move: d => this.changeSteer(d),
      },
      this.choice('Speed', 'speed', Object.keys(SPEEDS)),
      this.choice('Sound', 'sound', SOUNDS),
      { label: 'Frame rate', value: () => showsInfo() ? 'On' : 'Off', off: () => !showsInfo(), ok: toggleInfo, move: toggleInfo },
    ];
    this.selected = 0;
    this.element = document.getElementById('menu');
    this.list = this.element.querySelector('ul');
    for (const row of this.rows) {
      row.element = document.createElement('li');
      if (row.gapBefore) row.element.className = 'gap';
      row.element.innerHTML = '<span class="label"></span><span class="arrow">&#9666;</span><span class="value"></span><span class="arrow">&#9656;</span>';
      row.element.querySelector('.label').textContent = row.label;
      this.list.append(row.element);
    }
  }

  // A row with a few fixed options. The arrows stop at the ends; OK goes round.
  choice(label, key, options) {
    const at = () => options.indexOf(settings[key]);
    return {
      label,
      value: () => settings[key][0].toUpperCase() + settings[key].slice(1),
      off: () => settings[key] === 'off',
      ok: () => { settings[key] = options[(at() + 1) % options.length]; },
      move: d => { settings[key] = options[Math.min(options.length - 1, Math.max(0, at() + d))]; },
    };
  }

  get isOpen() { return this.element.classList.contains('open'); }

  open() { this.element.classList.add('open'); this.idle = 0; this.draw(); }
  close() { this.element.classList.remove('open'); }
  tick(dt) { if (this.isOpen && (this.idle += dt) > CLOSE_AFTER) this.close(); }

  setOn(type, on) {
    settings.critters[type].on = on;
    if (!on && settings.steer === type) settings.steer = null;
  }

  // Left of 1 is "Off", so the arrows alone are enough
  changeCount(type, d) {
    const c = settings.critters[type];
    if (!c.on) { if (d > 0) { c.count = 1; this.setOn(type, true); } return; }
    if (c.count + d < 1) return this.setOn(type, false);
    c.count = Math.min(MAX_EACH, c.count + d);
  }

  changeSteer(d) {
    const options = [null, ...TYPES];
    settings.steer = options[(options.indexOf(settings.steer) + d + options.length) % options.length];
    if (settings.steer) settings.critters[settings.steer].on = true;     // can't steer what isn't there
  }

  press(key) {
    this.idle = 0;
    const row = this.rows[this.selected], n = this.rows.length;
    if (key === 'up') this.selected = (this.selected + n - 1) % n;
    if (key === 'down') this.selected = (this.selected + 1) % n;
    if (key === 'left') row.move(-1);
    if (key === 'right') row.move(1);
    if (key === 'ok') row.ok();
    if (key === 'back') return this.close();
    save();
    this.draw();
  }

  draw() {
    this.rows.forEach((row, i) => {
      row.element.classList.toggle('selected', i === this.selected);
      row.element.classList.toggle('off', row.off());
      row.element.querySelector('.value').textContent = row.value();
    });
  }
}
