// Critter sounds. They are calculated once at start-up instead of loaded from files,
// so there is nothing to download or license, and every sound can be tuned here.

const VOLUME = { off: 0, quiet: .3, normal: .8, loud: 1.8 };
const MAX_VOICES = 24;        // sounds at the same time, to spare the TV's chip
const VARIANTS = 5;           // versions of each sound, so repeated steps don't sound mechanical

const { sin, exp, PI, random, floor } = Math;

// Noise limited to a band around one pitch: low "width" rings, high "width" hisses
function band(freq, width) {
  let low = 0, mid = 0;
  return rate => {
    const f = 2 * sin(PI * Math.min(freq, rate / 6.5) / rate);
    low += f * mid;
    mid += f * ((random() * 2 - 1) - low - width * mid);
    return mid;
  };
}

// Each recipe returns [length in seconds, function(time, sampleRate) -> sample]
const RECIPES = {
  // Small claws on plaster
  lizardStep() {
    const n = band(3200 + random() * 1400, .5), scrape = band(6000, 1.2);
    return [.045, (t, r) => n(r) * exp(-t * 150) + scrape(r) * .35 * exp(-t * 70)];
  },
  // Soft, sticky toe pads
  geckoStep() {
    const n = band(950 + random() * 350, .9), peel = band(3800, 1.1);
    return [.07, (t, r) => n(r) * exp(-t * 75) + peel(r) * .25 * exp(-(((t - .035) / .008) ** 2))];
  },
  // Dry, tiny ticks
  cockroachStep() {
    const n = band(5200 + random() * 1800, .35);
    return [.025, (t, r) => n(r) * exp(-t * 260)];
  },
  // One wing beat: a soft puff of air
  butterflyStep() {
    const n = band(480 + random() * 160, 1), paper = band(2600, 1.3);
    return [.085, (t, r) => (n(r) + paper(r) * .22) * sin(PI * t / .085) ** 2];
  },
  // Scratching at the wall
  lizardCall() {
    const n = band(4200, .7), speed = 15 + random() * 5, length = .38 + random() * .2;
    return [length, (t, r) => n(r) * Math.max(0, sin(2 * PI * speed * t)) ** 3 * sin(PI * t / length)];
  },
  // The "tchak-tchak-tchak" of a Mediterranean gecko
  geckoCall() {
    const count = 4 + floor(random() * 3), gap = .125, pitch = 1900 + random() * 300, n = band(2400, .6);
    let phase = 0;
    return [count * gap + .05, (t, r) => {
      const i = Math.min(count - 1, floor(t / gap)), u = t - i * gap;
      phase += 2 * PI * (pitch * (.62 + .38 * exp(-u * 45))) / r;
      const attack = Math.min(1, u / .002);
      return (sin(phase) * .6 + sin(phase * 2) * .22 + n(r) * .5) * attack * exp(-u * 48) * (.7 + .3 * sin(PI * (i + 1) / (count + 1)));
    }];
  },
  // A quick, rustling chitter
  cockroachCall() {
    const n = band(6200, .5), length = .45 + random() * .25, speed = 34 + random() * 8;
    return [length, (t, r) => n(r) * exp(-((t * speed) % 1) * 5) * sin(PI * t / length)];
  },
};

// Loudness of each sound compared with the others
const LEVEL = {
  lizardStep: .30, geckoStep: .30, cockroachStep: .24, butterflyStep: .26,
  lizardCall: .30, geckoCall: .42, cockroachCall: .26,
};

function build(ctx, recipe) {
  const [length, sample] = recipe(), rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(length * rate), rate), data = buffer.getChannelData(0);
  let peak = 1e-6;
  for (let i = 0; i < data.length; i++) {
    const t = i / rate;
    data[i] = sample(t, rate) * Math.min(1, t / .0008, (length - t) / .004);    // no clicks at the ends
    peak = Math.max(peak, Math.abs(data[i]));
  }
  for (let i = 0; i < data.length; i++) data[i] /= peak;
  return buffer;
}

export class Sounds {
  // context can be replaced for testing
  constructor(view, context = new AudioContext({ latencyHint: 'interactive' })) {
    this.view = view;
    this.ctx = context;
    this.voices = 0;
    this.output = context.createGain();
    const limiter = context.createDynamicsCompressor();     // keeps a crowded wall from getting loud
    limiter.threshold.value = -14;
    limiter.ratio.value = 8;
    limiter.attack.value = .002;
    limiter.release.value = .12;
    this.output.connect(limiter).connect(context.destination);
    this.buffers = Object.fromEntries(Object.entries(RECIPES).map(([name, recipe]) =>
      [name, Array.from({ length: VARIANTS }, () => build(context, recipe))]));
  }

  setVolume(name) {
    this.silent = name === 'off';
    this.output.gain.value = VOLUME[name];
  }

  // Browsers only allow sound after a click or key press; the TV app allows it straight away
  wake() {
    if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume().catch(() => {});
  }

  sleep() { this.ctx.suspend().catch(() => {}); }

  // x = position on the wall, so sounds come from where the critter is
  play(name, x, strength = 1) {
    const edge = this.view.w / 2;
    if (this.silent || this.ctx.state === 'suspended' || this.voices >= MAX_VOICES || Math.abs(x) > edge + .4) return;
    const { ctx } = this, source = ctx.createBufferSource(), gain = ctx.createGain(), pan = ctx.createStereoPanner();
    source.buffer = this.buffers[name][floor(random() * VARIANTS)];
    source.playbackRate.value = .9 + random() * .22;
    gain.gain.value = LEVEL[name] * strength * (.75 + random() * .35);
    pan.pan.value = Math.max(-.85, Math.min(.85, x / edge * .85));
    source.connect(gain).connect(pan).connect(this.output);
    this.voices++;
    source.onended = () => { this.voices--; pan.disconnect(); };
    source.start();
  }
}
