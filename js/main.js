// PK City: a drivable city at dusk that works as Prakash Kumar's portfolio.
// Story route (all along one main road, driving toward -Z):
//   City Gate → Education → Technology → Projects → Certificates → Experience → Contact Garage
import * as THREE from 'three';
import { portfolio as P, districts as D } from './data.js';
import { sectionContent, sectionMeta, projectContent, certificateContent, copyText, districtById } from './content.js';
import { installLighting, setLampWake, CITY, U } from './light.js';
import { onProgress } from './assets.js';
import { loadWorldAssets, createWorld } from './world.js';
import { buildDistricts } from './districts.js';
import { loadSignFont } from './signs.js';
import { createPipeline } from './post.js';
import { createParticles } from './effects.js';
import { LEVELS, LOW, guessLevel, createGovernor } from './quality.js';
import { MAIN_ONLY } from './ground.js';
import { createSpeedo, createMinimap, createBanner } from './hud.js';

const $ = (s) => document.querySelector(s);
const gsap = window.gsap;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const isNarrow = () => innerWidth < 720;
const { LANE, ROAD_Z0, ROAD_Z1, CROSS: CROSS_STREETS } = CITY; // India drives on the left: heading -Z, the left lane is x = -LANE

/* ------------------------------------------------------------------ */
/* Boot checks                                                         */
/* ------------------------------------------------------------------ */
function webglAvailable() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

const progressBar = $('.progress-bar');
const progressLabel = $('.progress-label');
const progressEl = $('.progress');
function setProgress(p, label) {
  progressBar.style.width = `${Math.round(p * 100)}%`;
  progressEl.setAttribute('aria-valuenow', String(Math.round(p * 100)));
  if (label) progressLabel.textContent = label;
}
const tick = () => new Promise((r) => requestAnimationFrame(() => r()));

if (!webglAvailable() || !gsap) {
  window.PKFallback?.('This device cannot show the 3D city, so here is the classic portfolio.');
  throw new Error('PK City: WebGL 2 or GSAP unavailable');
}

/* ------------------------------------------------------------------ */
/* Renderer, scene, camera                                             */
/* ------------------------------------------------------------------ */
const canvas = $('#world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.AgXToneMapping; // only used if the camera pipeline has to be bypassed
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();
const EXPOSURE = 1.38;

const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const guess = guessLevel(renderer, { coarse });
const forced = Number(new URLSearchParams(location.search).get('level') ?? NaN); // ?level=0..8 pins the graphics level
const saved = store.get('pk-gfx');
let startLevel = guess.level;
if (saved === 'low' && startLevel < LOW) startLevel = LOW;
if (saved === 'high' && startLevel >= LOW) startLevel = LOW - 1;
if (Number.isInteger(forced)) startLevel = THREE.MathUtils.clamp(forced, 0, LEVELS.length - 1);
// Phones and software renderers load half-size textures and build no shadow maps at all.
const LITE = startLevel >= LOW && (coarse || startLevel === LEVELS.length - 1 || saved === 'low');
renderer.shadowMap.enabled = !LITE;
installLighting({ shadowTaps: LITE ? 4 : 10, shadows: !LITE });

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2('#000000', 0.001); // switches fog on; its colour and density come from light.js
const camera = new THREE.PerspectiveCamera(54, innerWidth / innerHeight, 0.1, 1400);
camera.layers.enable(MAIN_ONLY);
camera.position.set(40, 190, 170);

/* ------------------------------------------------------------------ */
/* Graphics level                                                      */
/* ------------------------------------------------------------------ */
let world = null;
let districts = null;
let post = null;
let postKey = '';
let level = LEVELS[startLevel];
let governor = null;
// Safety net. 0: normal. 1: no depth-based effects (some drivers reject them). 2: draw straight to the screen.
// The page steps down by itself if a frame arrives black or the driver reports an error.
let safeMode = 0;
const health = { frames: 0, bad: 0, passed: 0, done: false };
const probe = new Uint8Array(4);
const isHigh = () => LEVELS.indexOf(level) < LOW;

function applyLevel(i) {
  level = LEVELS[i];
  const ratio = Math.min(devicePixelRatio || 1, Math.max(1, level.cap));
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight);
  const w = innerWidth * ratio * level.scale;
  const h = innerHeight * ratio * level.scale;
  const depth = safeMode === 0;
  const f = { taa: !!level.taa && depth, ao: !!level.ao && depth, scatter: !!level.scatter && depth, motion: !!level.motion && depth && !reducedMotion, dof: !!level.dof && depth, bloom: !!level.bloom, msaa: level.taa ? 4 : level.msaa ?? 0 };
  const key = JSON.stringify(f);
  if (safeMode < 2) {
    if (key !== postKey || !post) {
      post?.dispose();
      post = createPipeline(renderer, scene, camera, f);
      postKey = key;
    }
    post.setSize(w, h);
  } else {
    post?.dispose();
    post = null;
    postKey = '';
  }
  if (world) {
    world.mirror.set(level.mirror > 0 && safeMode < 2);
    if (level.mirror > 0) world.mirror.setSize(w * level.mirror, h * level.mirror);
    world.people?.setCrowd(!!level.crowd);
    const shadows = !!level.shadows && !LITE;
    world.hero.headSpot.shadow.bias = shadows ? -0.002 : -1; // -1 lets all light through without rebuilding shaders
    if (!level.cube) world.carReflections(false);
    lodZ = Infinity;
  }
  cut = true;
  showQuality();
}
function showQuality() {
  const hi = isHigh();
  const b = document.querySelector('#btn-fx');
  if (b) {
    b.setAttribute('aria-pressed', String(hi));
    b.setAttribute('aria-label', hi ? 'High graphics' : 'Low graphics');
  }
  const cb = document.querySelector('#gfx-high');
  if (cb) cb.checked = hi;
}
function setQuality(q) {
  store.set('pk-gfx', q);
  Object.assign(health, { frames: 0, bad: 0, passed: 0, done: false });
  if (q === 'high') {
    governor.range(0, LOW - 1);
    if (!isHigh()) governor.set(Math.min(guess.level, LOW - 1), 'user');
  } else {
    governor.range(LOW, LEVELS.length - 1);
    if (isHigh()) governor.set(LOW, 'user');
  }
}
function checkFrameHealth() {
  if (safeMode >= 2) return;
  health.frames++;
  if (health.frames % (health.done ? 150 : 6)) return;
  const gl = renderer.getContext();
  const err = gl.getError();
  renderer.setRenderTarget(null);
  const w = gl.drawingBufferWidth;
  const h = gl.drawingBufferHeight;
  let lit = 0;
  for (let i = 1; i <= 4; i++) {
    for (let j = 1; j <= 3; j++) {
      gl.readPixels(Math.floor((w * i) / 5), Math.floor((h * j) / 4), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe);
      if (probe[0] + probe[1] + probe[2] > 9) lit++;
    }
  }
  if (err !== gl.NO_ERROR || lit === 0) health.bad++;
  else {
    health.passed++;
    health.bad = 0;
  }
  if (health.bad >= 2) {
    console.warn(`PK City: graphics mode ${safeMode} failed (${err !== gl.NO_ERROR ? 'GL error ' + err : 'black frame'}); stepping down`);
    safeMode++;
    postKey = '';
    Object.assign(health, { frames: 0, bad: 0, passed: 0, done: false });
    applyLevel(LEVELS.indexOf(level));
  } else if (health.passed >= 3) health.done = true;
}
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  // the graphics driver gave up: come back once in low graphics, then fall back to the classic view
  if (store.get('pk-lost') !== '1') {
    store.set('pk-lost', '1');
    store.set('pk-gfx', 'low');
    location.reload();
  } else window.PKFallback?.('The 3D city stopped working on this device, so here is the classic portfolio.');
});

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(1108);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (k, dt) => 1 - Math.exp(-k * dt);

/* ------------------------------------------------------------------ */
/* Hero car                                                            */
/* ------------------------------------------------------------------ */
const car = {
  x: -LANE, z: 0, yaw: 0, speed: 0, steer: 0, vx: 0, vz: 0, slip: 0,
  boost: 1, boosting: false, accel: 0, braking: 0, gear: 'N', rpm: 0.1, pop: 0,
};
let hero;
let headlights = 0;
function setHeadlights(on, flicker = false) {
  const apply = (v) => {
    hero.setLights(v);
    headlights = v ? 1 : 0;
  };
  if (on && flicker && !reducedMotion) [1, 0, 1, 0, 1].forEach((v, i) => setTimeout(() => apply(!!v), i * 90));
  else apply(on);
}

// Gearbox model for the HUD and engine note.
const GEARS = [0, 12, 22, 32, 43, 55, 80];
function updateGearbox(speed, throttle) {
  const v = Math.abs(speed);
  let gear;
  if (speed < -0.5) gear = 'R';
  else if (v < 0.6 && throttle < 0.1) gear = 'N';
  else {
    let g = 1;
    while (g < GEARS.length - 1 && v >= GEARS[g]) g++;
    gear = String(g);
  }
  const g = Number(gear) || 1;
  const lo = GEARS[g - 1];
  const hi = GEARS[g];
  const target = gear === 'N' ? 0.1 + throttle * 0.5 : 0.18 + 0.78 * Math.min(1, (v - lo) / (hi - lo));
  if (gear !== car.gear && Number(gear) > Number(car.gear)) audio.shift();
  car.gear = gear;
  car.rpm += (target - car.rpm) * 0.25;
}

/* ------------------------------------------------------------------ */
/* Audio (synthesised, no files)                                       */
/* ------------------------------------------------------------------ */
const audio = {
  ctx: null, master: null, engineGain: null, osc: [], filter: null, boostGain: null,
  muted: false, volume: 0.6, started: false, engineOn: false,
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    // engine: three oscillators through a soft clipper and a throttle-driven low-pass
    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = Math.tanh(x * 2.4);
    }
    shaper.curve = curve;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 600;
    this.filter.Q.value = 2.5;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    shaper.connect(this.filter).connect(this.engineGain).connect(this.master);
    [['sawtooth', 1, 0.45], ['square', 2, 0.18], ['sawtooth', 0.5, 0.4]].forEach(([type, mul, gain]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = 40 * mul;
      o.mul = mul;
      const gg = ctx.createGain();
      gg.gain.value = gain;
      o.connect(gg).connect(shaper);
      o.start();
      this.osc.push(o);
    });
    // noise source shared by city ambience and the boost whoosh
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 420;
    bp.Q.value = 0.6;
    const ng = ctx.createGain();
    ng.gain.value = 0.03;
    noise.connect(bp).connect(ng).connect(this.master);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    this.boostGain = ctx.createGain();
    this.boostGain.gain.value = 0;
    noise.connect(hp).connect(this.boostGain).connect(this.master);
    noise.start();
    [110, 164.8, 220.4].forEach((f) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const gg = ctx.createGain();
      gg.gain.value = 0.01;
      o.connect(gg).connect(this.master);
      o.start();
    });
  },
  start(enabled) {
    this.muted = !enabled;
    this.init();
    if (!this.ctx) return;
    this.ctx.resume?.();
    this.started = true;
    this.apply();
  },
  apply() {
    if (!this.ctx) return;
    const v = this.muted ? 0 : this.volume * 0.9;
    this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.4);
  },
  engine(on) {
    this.engineOn = on;
    if (!this.ctx) return;
    this.engineGain.gain.setTargetAtTime(on ? 0.12 : 0, this.ctx.currentTime, 0.4);
  },
  update(rpm, throttle, boost = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 34 + rpm * 150;
    this.osc.forEach((o) => o.frequency.setTargetAtTime(f * o.mul, t, 0.06));
    this.filter.frequency.setTargetAtTime(Math.min(380 + rpm * 2400 * (0.45 + 0.55 * throttle), 5000), t, 0.08);
    if (this.engineOn) this.engineGain.gain.setTargetAtTime(0.09 + throttle * 0.07 + rpm * 0.04, t, 0.12);
    this.boostGain.gain.setTargetAtTime(boost * 0.07, t, 0.15);
  },
  shift() {
    if (!this.ctx || !this.engineOn) return;
    const t = this.ctx.currentTime;
    this.engineGain.gain.cancelScheduledValues(t);
    this.engineGain.gain.setValueAtTime(0.04, t);
    this.engineGain.gain.linearRampToValueAtTime(0.16, t + 0.12);
  },
  chime(freq = 660) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    [freq, freq * 1.5].forEach((f, i) => {
      const o = this.ctx.createOscillator();
      const gg = this.ctx.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      gg.gain.setValueAtTime(0, t + i * 0.09);
      gg.gain.linearRampToValueAtTime(0.1, t + i * 0.09 + 0.02);
      gg.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 1.2);
      o.connect(gg).connect(this.master);
      o.start(t + i * 0.09);
      o.stop(t + i * 0.09 + 1.3);
    });
  },
};

/* ------------------------------------------------------------------ */
/* Camera                                                              */
/* ------------------------------------------------------------------ */
const cam = {
  pos: new THREE.Vector3(40, 190, 170),
  look: new THREE.Vector3(0, 0, -260),
  curPos: new THREE.Vector3(40, 190, 170),
  curLook: new THREE.Vector3(0, 0, -260),
  stiffness: Infinity,
  shot: null,
};
// Depth of field for staged shots: aperture 0 is fully sharp.
const lens = { aperture: 0, focus: 8, exposure: EXPOSURE };

const shots = {
  start: (z) => ({ pos: [-11.4, 2.5, z + 8.6], look: [-3.2, 1.7, z - 4] }),
  education: (z) => ({ pos: [4.6, 5.2, z + 21], look: [-20, 7.4, z - 2] }),
  skills: (z) => ({ pos: [6.4, 4.4, z + 25], look: [-14, 11, z + 12] }),
  projects: (z) => ({ pos: [4.6, 5.4, z + 45], look: [-8.5, 8, z + 20] }),
  certificates: (z) => ({ pos: [5.4, 4.2, z + 29], look: [-14, 4.6, z + 6] }),
  experience: (z) => ({ pos: [4.4, 4.4, z + 28], look: [-13, 11.5, z + 6] }),
  contact: (z) => ({ pos: [-4.6, 2.7, z + 12], look: [0, 6.4, z - 12] }),
};

// Low chase camera that pulls back with speed and boost.
function followTarget() {
  const fx = -Math.sin(car.yaw);
  const fz = -Math.cos(car.yaw);
  const sp = Math.abs(car.speed);
  const back = 6.6 + sp * 0.045 + (car.boosting ? 1.3 : 0);
  cam.pos.set(car.x - fx * back, 2.05 + sp * 0.01, car.z - fz * back);
  cam.look.set(car.x + fx * 7, 1.02, car.z + fz * 7);
}
let shake = 0;

/* ------------------------------------------------------------------ */
/* UI state                                                            */
/* ------------------------------------------------------------------ */
const pickables = [];
const anchors = []; // things you can open by driving up to them in free mode
let mode = 'loading'; // loading | intro | chooser | tour | free
let stopIndex = 0;
let tourTween = null;
let introTl = null;
let paused = false;
let currentDistrict = null;
const keys = { up: false, down: false, left: false, right: false, brake: false, boost: false };

const ui = {
  loader: $('#loader'),
  loaderActions: $('.loader-actions'),
  soundCheck: $('.sound-check'),
  soundOn: $('#sound-on'),
  cineTitle: $('#cine-title'),
  lowerThird: $('#lower-third'),
  cue: $('#cue'),
  skip: $('#skip-btn'),
  chooser: $('#chooser'),
  hudTop: $('#hud-top'),
  district: $('#hud-district'),
  route: $('#route'),
  routeList: $('#route-list'),
  tour: $('#tour-controls'),
  drive: $('#drive-hud'),
  speed: $('#speed'),
  touch: $('#touch-pad'),
  prompt: $('#prompt'),
  panel: $('#panel'),
  panelTitle: $('#panel-title'),
  panelEyebrow: $('#panel-eyebrow'),
  panelBody: $('#panel-body'),
  panelFoot: $('#panel-foot'),
  panelStep: $('#panel-step'),
  panelNext: $('#panel-next'),
  help: $('#help'),
  toast: $('#toast'),
  btnMode: $('#btn-mode'),
  btnModeLabel: $('#btn-mode .tool-label'),
  minimap: $('#minimap-wrap'),
  speedlines: $('.speedlines'),
  tip: $('#loader-tip'),
  gfx: $('#gfx-high'),
  btnSound: $('#btn-sound'),
  btnFx: $('#btn-fx'),
  volume: $('#volume'),
};

function toast(msg, ms = 2600) {
  ui.toast.textContent = msg;
  ui.toast.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => ui.toast.classList.remove('show'), ms);
}

function setAccent(color) {
  document.documentElement.style.setProperty('--accent', color);
}

if (coarse) {
  const k = document.querySelectorAll('.choice-keys');
  if (k[0]) k[0].textContent = 'Next / Prev buttons';
  if (k[1]) k[1].textContent = 'On-screen pedals and steering';
}

function buildRoute() {
  ui.routeList.innerHTML = D.map(
    (d, i) => `<li><button type="button" class="route-stop" data-stop="${i}" style="--stop-color:${d.color}" aria-label="${d.name} (${i + 1})"><b>${String(i + 1).padStart(2, '0')}</b>${d.short}</button></li>`,
  ).join('');
}

function markRoute(i) {
  ui.routeList.querySelectorAll('.route-stop').forEach((b, j) => {
    if (j === i) b.setAttribute('aria-current', 'step');
    else b.removeAttribute('aria-current');
  });
  const btn = ui.routeList.querySelector(`[data-stop="${i}"]`);
  btn?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function nearestDistrictIndex(z) {
  let best = 0;
  let bd = Infinity;
  D.forEach((d, i) => {
    const dd = Math.abs(d.z - z);
    if (dd < bd) {
      bd = dd;
      best = i;
    }
  });
  return best;
}

/* ---------- Panel ---------- */
let panelReturnFocus = null;
function showPanel({ eyebrow, title, html, color, focus = true }) {
  setAccent(color);
  ui.panelEyebrow.textContent = eyebrow;
  ui.panelTitle.textContent = title;
  ui.panelBody.innerHTML = html;
  ui.panelBody.scrollTop = 0;
  ui.panelFoot.hidden = mode !== 'tour';
  if (mode === 'tour') {
    const nxt = D[stopIndex + 1];
    ui.panelStep.textContent = `${stopIndex + 1} / ${D.length}`;
    ui.panelNext.textContent = nxt ? `Next: ${nxt.short}` : 'Back to start';
    ui.panelFoot.querySelector('[data-action="prev"]').disabled = stopIndex === 0;
  }
  const wasHidden = ui.panel.hidden;
  ui.panel.hidden = false;
  document.body.classList.add('panel-open');
  if (wasHidden) {
    panelReturnFocus = document.activeElement;
    if (!reducedMotion) gsap.fromTo(ui.panel, { x: isNarrow() ? 0 : 24, y: isNarrow() ? 24 : 0, opacity: 0 }, { x: 0, y: 0, opacity: 1, duration: 0.45, ease: 'power2.out' });
  }
  if (focus) ui.panelTitle.focus({ preventScroll: true });
}
function openSection(id) {
  const d = districtById(id);
  const meta = sectionMeta[id];
  showPanel({ eyebrow: meta.eyebrow, title: meta.title, html: sectionContent(id, 'panel'), color: d.color });
}
function openProject(pid) {
  const p = P.projects.find((x) => x.id === pid);
  if (!p) return;
  showPanel({ eyebrow: 'Projects Boulevard', title: p.title, html: projectContent(p), color: districtById('projects').color });
}
function openCertificate(i) {
  const c = P.certificates[i];
  if (!c) return;
  showPanel({ eyebrow: `Certificates Plaza · ${c.type}`, title: c.title, html: certificateContent(c), color: districtById('certificates').color });
}
function closePanel() {
  if (ui.panel.hidden) return;
  ui.panel.hidden = true;
  document.body.classList.remove('panel-open');
  if (panelReturnFocus && document.contains(panelReturnFocus) && panelReturnFocus !== document.body) panelReturnFocus.focus({ preventScroll: true });
  panelReturnFocus = null;
}

/* ---------- Modes ---------- */
function showHud() {
  ui.hudTop.hidden = false;
  ui.route.hidden = false;
}

function enterTour(startAt = nearestDistrictIndex(car.z)) {
  mode = 'tour';
  ui.chooser.hidden = true;
  showHud();
  ui.tour.hidden = false;
  ui.drive.hidden = false;
  ui.minimap.hidden = false;
  ui.touch.hidden = true;
  ui.prompt.hidden = true;
  document.body.classList.add('tour-mode');
  ui.btnModeLabel.textContent = 'Drive';
  ui.btnMode.setAttribute('aria-label', 'Switch to free roam');
  keys.up = keys.down = keys.left = keys.right = keys.brake = false;
  goTo(startAt, { force: true });
}

function enterFree() {
  mode = 'free';
  tourTween?.kill();
  tourTween = null;
  cam.shot = null;
  cam.stiffness = 6;
  ui.chooser.hidden = true;
  showHud();
  ui.tour.hidden = true;
  ui.drive.hidden = false;
  ui.minimap.hidden = false;
  ui.touch.hidden = !coarse;
  document.body.classList.remove('tour-mode');
  ui.btnModeLabel.textContent = 'Tour';
  ui.btnMode.setAttribute('aria-label', 'Switch to guided tour');
  // carry the current heading into the physics model
  car.vx = -Math.sin(car.yaw) * car.speed;
  car.vz = -Math.cos(car.yaw) * car.speed;
  closePanel();
  toast(coarse ? 'Use the pads to drive. Tap N₂O to boost.' : 'W A S D to drive · Shift boost · Space drift · E open');
}

function goTo(i, { force = false } = {}) {
  i = clamp(i, 0, D.length - 1);
  if (i === stopIndex && !force && !tourTween) {
    openSection(D[i].id);
    return;
  }
  stopIndex = i;
  markRoute(i);
  closePanel();
  tourTween?.kill();
  const d = D[i];
  const targetZ = d.z;
  const forward = targetZ <= car.z;
  const targetYaw = forward ? 0 : Math.PI;
  const lane = forward ? -LANE : LANE;
  const dist = Math.abs(targetZ - car.z);
  cam.shot = null;
  cam.stiffness = reducedMotion ? Infinity : 4;
  audio.engine(true);

  const arrive = () => {
    tourTween = null;
    const s = shots[d.id](d.z);
    cam.shot = { pos: new THREE.Vector3(...s.pos), look: new THREE.Vector3(...s.look) };
    cam.stiffness = reducedMotion ? Infinity : 1.8;
    setDistrict(i);
    setTimeout(() => {
      if (mode === 'tour' && stopIndex === i && !tourTween) openSection(d.id);
    }, reducedMotion ? 0 : 900);
  };

  if (reducedMotion || dist < 0.5) {
    Object.assign(car, { z: targetZ, x: lane, yaw: targetYaw, speed: 0 });
    prevPos.set(car.x, car.z);
    arrive();
    return;
  }
  const tl = gsap.timeline({ onComplete: arrive });
  const yawDiff = Math.abs(((car.yaw - targetYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
  if (yawDiff > 0.3) {
    // three-point turn feel: swing across while turning
    tl.to(car, { yaw: targetYaw, x: lane, duration: 1.3, ease: 'sine.inOut' });
    tl.to(car, { z: car.z + (forward ? -4 : 4), duration: 1.3, ease: 'sine.inOut' }, 0);
  } else {
    tl.to(car, { x: lane, yaw: targetYaw, duration: 0.6, ease: 'sine.inOut' });
  }
  tl.to(car, { z: targetZ, duration: clamp(dist / 34, 1.6, 5.5), ease: 'power3.inOut' }, '>-0.3');
  tourTween = tl;
}

const bannerSub = {
  start: 'Profile · ' + P.role.split(' · ')[0],
  education: P.education.map((e) => e.sign).join(' · '),
  skills: `${P.skills.length} skill towers`,
  projects: `${P.projects.length} projects`,
  certificates: `${P.certificates.length} certificates`,
  experience: `${P.experience.length} hackathons`,
  contact: ['Email', P.contact.phone && 'Phone', P.contact.linkedin && 'LinkedIn', 'Resume'].filter(Boolean).join(' · '),
};
function setDistrict(i) {
  if (currentDistrict === i) return;
  currentDistrict = i;
  const d = D[i];
  ui.district.textContent = d.name;
  setAccent(d.color);
  markRoute(i);
  if (mode === 'free' || mode === 'tour') {
    audio.chime(520 + i * 40);
    banner?.show({ name: d.name, sub: bannerSub[d.id] || '', color: d.color, index: i, total: D.length });
  }
}

function jumpTo(i) {
  if (mode === 'tour') goTo(i, { force: i !== stopIndex });
  else if (mode === 'free') {
    const d = D[i];
    Object.assign(car, { z: d.z + 6, x: -LANE, yaw: 0, speed: 0, vx: 0, vz: 0 });
    prevPos.set(car.x, car.z);
    cam.stiffness = Infinity;
    followTarget();
    setTimeout(() => (cam.stiffness = 6), 50);
    setDistrict(i);
    openSection(d.id);
  }
}

/* ---------- Intro ---------- */
let entering = false;
function startExperience({ skip = false } = {}) {
  if (entering) return;
  entering = true;
  audio.start(ui.soundOn.checked);
  ui.btnSound.setAttribute('aria-pressed', String(!audio.muted));
  ui.btnSound.setAttribute('aria-label', audio.muted ? 'Sound off' : 'Sound on');
  ui.loader.classList.add('dip'); // cut through black, like a film
  setTimeout(() => {
    ui.loader.classList.add('fade');
    setTimeout(() => (ui.loader.hidden = true), 720);
    Object.assign(lens, { aperture: 0, focus: 8 });
    if (skip || reducedMotion) endIntro();
    else {
      setHeadlights(false);
      playIntro();
    }
  }, 380);
}

function playIntro() {
  mode = 'intro';
  document.body.classList.add('cinematic');
  ui.skip.hidden = false;
  cam.stiffness = Infinity;
  const driver = world.people.driver;
  const tl = gsap.timeline({ onComplete: endIntro });
  introTl = tl;
  // the city wakes: windows, signs, then the street lamps one after another
  const wake = { w: 0.42, lamps: 0.2 };
  const mood = { k: 1 };
  const applyAerial = (k) => {
    U.uFog.value.x = HAZE * (1 - 0.35 * k);
    lens.exposure = EXPOSURE * (1 + 0.2 * k);
  };
  U.uWake.value = wake.w;
  setLampWake(wake.lamps);
  applyAerial(1);
  tl.to(wake, { w: 1, duration: 2.8, ease: 'power1.inOut', onUpdate: () => (U.uWake.value = wake.w) }, 0.3)
    .to(wake, { lamps: 1, duration: 3.6, ease: 'none', onUpdate: () => setLampWake(wake.lamps) }, 0.4)
    .to(mood, { k: 0, duration: 3.0, ease: 'sine.inOut', onUpdate: () => applyAerial(mood.k) }, 4.8);
  const titleMain = ui.cineTitle.querySelector('.cine-title-main');
  const rules = ui.cineTitle.querySelectorAll('.ct-rule');
  const eyebrow = ui.cineTitle.querySelector('.ct-eyebrow');
  const sub = ui.cineTitle.querySelector('.ct-sub');
  // every move states where it starts, so a dropped frame can never leave the camera behind
  const move = (at, duration, ease, a, b, c, d) => {
    const v = ([x, y, z]) => ({ x, y, z });
    tl.fromTo(cam.pos, v(a), { ...v(b), duration, ease, immediateRender: false }, at).fromTo(cam.look, v(c), { ...v(d), duration, ease, immediateRender: false }, at);
  };
  cam.pos.set(34, 118, 150);
  cam.look.set(-4, 0, -170);
  // 01 the city, with the title card
  move(0, 6.6, 'power2.inOut', [34, 118, 150], [2.5, 27, 58], [-4, 0, -170], [-4, 6, -40]);
  tl
    .set(ui.cineTitle, { opacity: 1 }, 0.8)
    .fromTo(rules, { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: 'power3.out', stagger: 0.1 }, 0.8)
    .fromTo(eyebrow, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.6, ease: 'power2.out' }, 1.0)
    .fromTo(titleMain, { clipPath: 'inset(0% 100% 0% 0%)', x: -40 }, { clipPath: 'inset(0% 0% 0% 0%)', x: 0, duration: 1.1, ease: 'power4.out' }, 1.15)
    .fromTo(sub, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.6 }, 1.7)
    .to(ui.cineTitle, { opacity: 0, duration: 0.7, ease: 'power2.in' }, 4.9)
    // 02 the driver beside the car, shallow focus
    .add(() => {
      cut = true;
      Object.assign(lens, { aperture: 0.5, focus: 7.6 });
    }, 6.61)
    .to(lens, { focus: 5.2, duration: 5.2, ease: 'sine.inOut' }, 6.7)
    .fromTo(ui.lowerThird, { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: 0.8, ease: 'power2.out' }, 7.4)
    .to(ui.lowerThird, { opacity: 0, x: -20, duration: 0.5 }, 11.2)
    // a turn, and a few steps to the car
    .to(driver.group.rotation, { y: 1.9, duration: 0.7, ease: 'sine.inOut' }, 11.1)
    .to(driver, { walk: 1, duration: 0.4 }, 11.2)
    .to(driver.group.position, { x: -4.95, z: 0.05, duration: 1.0, ease: 'sine.inOut' }, 11.4)
    // 03 headlights, ignition
    .add(() => {
      driver.visible = false;
      cut = true;
      Object.assign(lens, { aperture: 0.42, focus: 5.4 });
      setHeadlights(true, true);
      audio.engine(true);
      car.pop = 0.6;
      shake = 0.35;
    }, 12.35)
    .add(() => {
      cut = true;
      Object.assign(lens, { aperture: 0.3, focus: 4.6 });
      car.pop = 1;
      shake = 0.7;
    }, 14.2)
    .to(lens, { aperture: 0, focus: 7, duration: 1.4 }, 14.9)
    .fromTo(ui.cue, { opacity: 0 }, { opacity: 1, duration: 0.5 }, 15.2)
    .to(ui.cue, { opacity: 0, duration: 0.5 }, 17.0);
  // 02 beside the driver  03 the lights strike  04 round to the chase camera
  move(6.6, 5.74, 'sine.inOut', [-10.9, 1.5, 6.6], [-9.4, 1.55, 4.9], [-5.2, 1.2, 0.2], [-5.0, 1.22, 0.1]);
  move(12.35, 1.84, 'sine.out', [-7.3, 0.62, -6.4], [-6.3, 0.7, -5.9], [-3.4, 0.62, -1.1], [-3.4, 0.64, -1.0]);
  move(14.2, 2.4, 'power2.inOut', [-5.9, 0.85, 5.2], [-LANE, 2.05, 6.6], [-3.5, 0.72, 0], [-LANE, 1.02, -7]);
}

function endIntro() {
  introTl?.kill();
  introTl = null;
  U.uWake.value = 1;
  setLampWake(1);
  U.uFog.value.x = HAZE;
  Object.assign(lens, { aperture: 0, focus: 8, exposure: EXPOSURE });
  cut = true;
  gsap.set([ui.cineTitle, ui.lowerThird, ui.cue], { opacity: 0 });
  ui.loader.hidden = true;
  document.body.classList.remove('cinematic');
  ui.skip.hidden = true;
  world.people.driver.visible = false;
  setHeadlights(true);
  audio.engine(true);
  Object.assign(car, { x: -LANE, z: 0, yaw: 0, speed: 0, vx: 0, vz: 0 });
  followTarget();
  cam.stiffness = 3;
  mode = 'chooser';
  ui.chooser.hidden = false;
  ui.chooser.querySelector('.choice')?.focus();
}

/* ------------------------------------------------------------------ */
/* Input                                                               */
/* ------------------------------------------------------------------ */
const keyMap = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'brake',
  ShiftLeft: 'boost', ShiftRight: 'boost',
};

function overlayOpen() {
  return !ui.help.hidden || window.PKClassic?.isOpen();
}

addEventListener('keydown', (e) => {
  const tag = e.target.tagName;
  if (tag === 'TEXTAREA' || (tag === 'INPUT' && e.target.type !== 'checkbox') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') {
    if (!ui.help.hidden) closeHelp();
    else if (!ui.panel.hidden) closePanel();
    else if (mode === 'intro') endIntro();
    return;
  }
  if (overlayOpen() || mode === 'loading' || mode === 'chooser') return;
  if (mode === 'intro') {
    if (e.key === 'Enter' || e.code === 'Space') {
      e.preventDefault();
      endIntro();
    }
    return;
  }
  const k = keyMap[e.code];
  const inPanel = e.target instanceof Node && ui.panel.contains(e.target);
  if (mode === 'free' && k) {
    if (inPanel && (e.code.startsWith('Arrow') || e.code === 'Space')) return; // let the panel scroll
    keys[k] = true;
    e.preventDefault();
    return;
  }
  if (mode === 'tour' && !inPanel) {
    if (e.code === 'ArrowRight' || e.code === 'KeyD' || e.code === 'KeyN') {
      e.preventDefault();
      goTo(stopIndex + 1);
      return;
    }
    if (e.code === 'ArrowLeft' || e.code === 'KeyA' || e.code === 'KeyP') {
      e.preventDefault();
      goTo(stopIndex - 1);
      return;
    }
  }
  if (/^Digit[1-7]$/.test(e.code)) jumpTo(Number(e.code.slice(5)) - 1);
  else if (e.code === 'KeyT') mode === 'tour' ? enterFree() : enterTour();
  else if (e.code === 'KeyM') toggleSound();
  else if ((e.code === 'KeyE' || (e.code === 'Enter' && e.target === document.body)) && mode === 'free') openNear();
});
addEventListener('keyup', (e) => {
  const k = keyMap[e.code];
  if (k) keys[k] = false;
});
addEventListener('blur', () => Object.keys(keys).forEach((k) => (keys[k] = false)));

// touch pads
ui.touch.querySelectorAll('.pad').forEach((pad) => {
  const k = pad.dataset.key;
  const on = (e) => {
    e.preventDefault();
    keys[k] = true;
    pad.classList.add('active');
  };
  const off = () => {
    keys[k] = false;
    pad.classList.remove('active');
  };
  pad.addEventListener('pointerdown', on);
  pad.addEventListener('pointerup', off);
  pad.addEventListener('pointercancel', off);
  pad.addEventListener('pointerleave', off);
});

// picking landmarks
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
let downAt = null;
function pickAt(cx, cy) {
  ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const hit = raycaster.intersectObjects(pickables, false)[0];
  return hit && hit.distance < 160 ? hit.object.userData.pick : null;
}
canvas.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
canvas.addEventListener('pointerup', (e) => {
  if (!downAt || mode === 'intro' || mode === 'loading' || mode === 'chooser') return;
  const moved = Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]);
  downAt = null;
  if (moved > 8) return;
  const p = pickAt(e.clientX, e.clientY);
  if (!p) return;
  if (p.item) openProject(p.item);
  else if (p.cert != null) openCertificate(p.cert);
  else openSection(p.district);
});
let hoverRaf = 0;
canvas.addEventListener('pointermove', (e) => {
  if (coarse || hoverRaf) return;
  hoverRaf = requestAnimationFrame(() => {
    hoverRaf = 0;
    const ok = mode === 'tour' || mode === 'free';
    canvas.style.cursor = ok && pickAt(e.clientX, e.clientY) ? 'pointer' : 'default';
  });
});

let nearAnchor = null;
function openNear() {
  if (nearAnchor) nearAnchor.open();
}

function toggleSound() {
  if (!audio.started) audio.start(true);
  else {
    audio.muted = !audio.muted;
    audio.apply();
  }
  ui.btnSound.setAttribute('aria-pressed', String(!audio.muted));
  ui.btnSound.setAttribute('aria-label', audio.muted ? 'Sound off' : 'Sound on');
  toast(audio.muted ? 'Sound off' : 'Sound on', 1200);
}

function openHelp() {
  ui.help.hidden = false;
  ui.help.querySelector('button').focus();
}
function closeHelp() {
  ui.help.hidden = true;
}

document.addEventListener('click', (e) => {
  const stop = e.target.closest('[data-stop]');
  if (stop) {
    jumpTo(Number(stop.dataset.stop));
    return;
  }
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  switch (btn.dataset.action) {
    case 'enter':
      startExperience();
      break;
    case 'skip-intro':
      if (mode === 'loading') startExperience({ skip: true });
      else endIntro();
      break;
    case 'tour':
      enterTour(0);
      break;
    case 'free':
      enterFree();
      break;
    case 'toggle-mode':
      mode === 'tour' ? enterFree() : enterTour();
      break;
    case 'toggle-sound':
      toggleSound();
      break;
    case 'toggle-fx':
      setQuality(isHigh() ? 'low' : 'high');
      toast(isHigh() ? 'High graphics' : 'Low graphics (faster)', 1400);
      break;
    case 'help':
      openHelp();
      break;
    case 'close-help':
      closeHelp();
      break;
    case 'next':
      goTo(stopIndex + 1 >= D.length ? 0 : stopIndex + 1);
      break;
    case 'prev':
      goTo(stopIndex - 1);
      break;
    case 'close-panel':
      closePanel();
      break;
    case 'project':
      openProject(btn.dataset.id);
      break;
    case 'back-projects':
      openSection('projects');
      break;
    case 'certificate':
      openCertificate(Number(btn.dataset.id));
      break;
    case 'back-certificates':
      openSection('certificates');
      break;
    case 'open-near':
      openNear();
      break;
    case 'copy':
      if (ui.panel.contains(btn)) copyText(btn);
      break;
    default:
  }
});
ui.help.addEventListener('click', (e) => {
  if (e.target === ui.help) closeHelp();
});
ui.volume.addEventListener('input', () => {
  audio.volume = Number(ui.volume.value) / 100;
  if (audio.muted && audio.volume > 0) {
    audio.muted = false;
    ui.btnSound.setAttribute('aria-pressed', 'true');
  }
  audio.apply();
});

addEventListener('pk:classic', (e) => {
  paused = e.detail.open;
  if (!paused) lastT = performance.now();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) lastT = performance.now();
});

function onResize() {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  applyLevel(LEVELS.indexOf(level));
  document.body.classList.toggle('narrow', isNarrow());
}
let resizeTimer = 0;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(onResize, 120);
});

/* ------------------------------------------------------------------ */
/* Loop                                                                */
/* ------------------------------------------------------------------ */
let lastT = performance.now();
let viewShift = 0;
let elapsed = 0;
let lodZ = Infinity;
let lodDir = -1;
const viewDir = new THREE.Vector3();
let frameNo = 0;
let cut = false;
let lastLines = 0;
const prevPos = new THREE.Vector2();
const lastCamPos = new THREE.Vector3();
const drift = new THREE.Vector3();
const headInfo = { pos: new THREE.Vector3(), dir: new THREE.Vector3(), on: 0 };
const hold = { left: 0, done: null }; // test hook: draw a set number of frames, then freeze
let feature = null; // one warm lamp that serves whichever landmark is close

function updateFree(dt) {
  const fx = -Math.sin(car.yaw);
  const fz = -Math.cos(car.yaw);
  const rx = Math.cos(car.yaw);
  const rz = -Math.sin(car.yaw);
  let vF = car.vx * fx + car.vz * fz;
  let vS = car.vx * rx + car.vz * rz;
  const boosting = keys.boost && car.boost > 0.03 && vF > -1;
  const throttle = keys.up || boosting ? 1 : 0;
  const top = boosting ? 74 : 58;
  let a = 0;
  if (throttle) a += (boosting ? 36 : 25) * Math.max(0.12, 1 - Math.max(vF, 0) / top);
  if (keys.down) a -= vF > 0.5 ? 44 : 14;
  if (!throttle && !keys.down) a -= Math.sign(vF) * Math.min(Math.abs(vF) / Math.max(dt, 1e-3), 2.6 + Math.abs(vF) * 0.03);
  if (vF > top) a -= (vF - top) * 1.5;
  vF += a * dt;
  if (keys.brake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 8 * dt);
  vF = clamp(vF, -12, 80);
  // tyres pull the car back into line; the handbrake lets the rear step out
  const grip = keys.brake && Math.abs(vF) > 8 ? 1.4 : 8.5;
  vS += (0 - vS) * (1 - Math.exp(-grip * dt));

  const steerIn = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
  car.steer += (steerIn - car.steer) * damp(9, dt);
  const yawRate = car.steer * 2.0 * clamp(vF / 7, -1, 1) * (1 - 0.42 * Math.min(Math.abs(vF) / 58, 1)) * (keys.brake ? 1.6 : 1);
  car.yaw += yawRate * dt;

  car.vx = fx * vF + rx * vS;
  car.vz = fz * vF + rz * vS;
  car.x += car.vx * dt;
  car.z += car.vz * dt;
  car.accel = a;
  car.braking = keys.down && vF > 0.5 ? 1 : 0;
  car.boosting = boosting;
  car.boost = clamp(car.boost + (boosting ? -0.3 : 0.1) * dt, 0, 1);
  car.slip = vS;
  car.speed = vF;

  const xLim = 5.9;
  if (Math.abs(car.x) > xLim) {
    car.x = Math.sign(car.x) * xLim;
    if (Math.sign(car.vx) === Math.sign(car.x)) car.vx *= -0.25;
    car.vz *= 0.985;
    shake = Math.max(shake, Math.min(Math.abs(vF) / 60, 0.5));
  }
  if (car.z > 48 || car.z < -601) {
    car.z = clamp(car.z, -601, 48);
    car.vx = car.vz = 0;
    shake = Math.max(shake, 0.5);
  }
  updateGearbox(vF, throttle);
  audio.update(car.rpm, throttle, boosting ? 1 : 0);
  ui.speed.textContent = String(Math.round(Math.abs(vF) * 3.6));

  // tyre smoke while drifting or braking hard, and spray from the wet road at speed
  const sliding = Math.abs(vS) > 2.6 && Math.abs(vF) > 6;
  const hardBrake = car.braking && vF > 18;
  if (sliding || hardBrake) {
    const amt = Math.min(1.3, (Math.abs(vS) + (hardBrake ? 4 : 0)) / 6);
    for (const s of [-1, 1]) particles.smoke(car.x + rx * s * 0.95 - fx * 1.4, 0.2, car.z + rz * s * 0.95 - fz * 1.4, car.vx * 0.2, car.vz * 0.2, amt);
  }
  const wet = clamp((Math.abs(vF) - 11) / 40, 0, 1);
  if (wet > 0 && Math.random() < 0.35 + wet) for (const s of [-1, 1]) particles.spray(car.x + rx * s * 0.95 - fx * 1.75, car.z + rz * s * 0.95 - fz * 1.75, car.vx * 0.42, car.vz * 0.42, 0.3 + wet * 0.7);

  // proximity to landmarks
  let best = null;
  let bd = Infinity;
  for (const a of anchors) {
    const dz = Math.abs(a.z - car.z);
    const lim = a.item ? 9 : 24;
    if (dz < lim && dz < bd) {
      bd = dz;
      best = a;
    }
  }
  if (best !== nearAnchor) {
    nearAnchor = best;
    if (best) {
      ui.prompt.innerHTML = `<kbd>${coarse ? 'Tap' : 'E'}</kbd>Open ${best.label}`;
      ui.prompt.hidden = false;
    } else ui.prompt.hidden = true;
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  if (paused || document.hidden) return;
  const real = now - lastT;
  governor?.sample(real);
  const dt = Math.min(real / 1000, 0.05);
  lastT = now;
  elapsed += dt;

  if (mode === 'free') updateFree(dt);
  else if (mode === 'tour' || mode === 'intro' || mode === 'chooser') {
    // derive speed from tweened motion for wheels and engine pitch
    const v = Math.min(Math.hypot(car.z - prevPos.y, car.x - prevPos.x) / Math.max(dt, 1e-4), 70);
    const prev = car.speed;
    car.speed += (v - car.speed) * damp(6, dt);
    car.accel = (car.speed - prev) / Math.max(dt, 1e-3);
    car.braking = car.accel < -6 ? 1 : 0;
    car.boosting = !!tourTween && car.speed > 42;
    updateGearbox(car.speed, tourTween ? 0.7 : 0);
    audio.update(car.rpm, tourTween ? 0.7 : 0, car.boosting ? 0.6 : 0);
  }
  prevPos.set(car.x, car.z);

  hero.group.position.set(car.x, 0, car.z);
  hero.group.rotation.y = car.yaw;
  car.pop = Math.max(0, car.pop - dt * 1.8);
  hero.update(dt, {
    speed: car.speed, steer: car.steer, accel: car.accel, braking: car.braking, slip: mode === 'free' ? car.slip : 0,
    boost: Math.max(car.boosting ? 1 : 0, car.pop),
  });
  hero.group.updateMatrixWorld();

  if (mode !== 'loading' && mode !== 'intro') {
    if (cam.shot && mode === 'tour') {
      cam.pos.copy(cam.shot.pos);
      cam.look.copy(cam.shot.look);
    } else followTarget();
    if (mode === 'free' || (mode === 'tour' && tourTween)) {
      const i = nearestDistrictIndex(car.z);
      if (Math.abs(D[i].z - car.z) < 40) setDistrict(i);
    }
  }
  if (cam.stiffness === Infinity) {
    cam.curPos.copy(cam.pos);
    cam.curLook.copy(cam.look);
  } else {
    const k = damp(cam.stiffness, dt);
    cam.curPos.lerp(cam.pos, k);
    cam.curLook.lerp(cam.look, k);
  }
  camera.position.copy(cam.curPos);
  if (mode === 'loading' && !reducedMotion) camera.position.add(drift.set(Math.sin(elapsed * 0.23) * 0.22, Math.sin(elapsed * 0.31) * 0.05, Math.cos(elapsed * 0.19) * 0.2));
  // camera shake: impacts, ignition, boost rumble and high speed
  const sp = Math.abs(car.speed);
  shake = Math.max(0, shake - dt * 1.6);
  const amp = reducedMotion ? 0 : shake * 0.09 + (car.boosting ? 0.028 : 0) + Math.min(sp / 74, 1) * 0.012;
  if (amp > 0.001) {
    camera.position.x += Math.sin(elapsed * 47) * amp;
    camera.position.y += Math.sin(elapsed * 61 + 1.3) * amp * 0.7;
  }
  camera.lookAt(cam.curLook);
  // When the detail panel covers the right side, shift the view so the subject stays in the open area.
  const wantShift = !ui.panel.hidden && !isNarrow() ? (ui.panel.offsetWidth + 16) / 2 : 0;
  viewShift += (wantShift - viewShift) * (reducedMotion ? 1 : damp(4, dt));
  if (Math.abs(viewShift) > 0.5) camera.setViewOffset(innerWidth, innerHeight, viewShift, 0, innerWidth, innerHeight);
  else if (camera.view?.enabled) camera.clearViewOffset();
  const driving = mode === 'free' || mode === 'tour';
  const targetFov = (mode === 'intro' ? 46 : mode === 'loading' ? 42 : 54) + (driving && !cam.shot ? Math.min(sp * 0.22, 14) + (car.boosting ? 7 : 0) : 0);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * (cut ? 1 : damp(3, dt));
    camera.updateProjectionMatrix();
  }

  for (const fn of districts.animated) fn(elapsed, dt);
  U.uTime.value = elapsed % 3600;
  camera.getWorldDirection(viewDir);
  const dir = viewDir.z > 0.2 ? 1 : -1;
  world.traffic.update(dt, car, camera.position.z, dir);
  world.people.update(dt, camera.position.z, dir);
  world.props.update(car.z);
  particles.update(dt);

  // HUD
  if (driving) {
    const accent = D[currentDistrict ?? 0]?.color || '#ffb020';
    speedo?.draw({ kmh: sp * 3.6, rpm: car.rpm, gear: car.gear, boost: car.boost, accent, boosting: car.boosting });
    if ((frameNo & 1) === 0) minimap?.draw({ x: car.x, z: car.z, yaw: car.yaw, current: currentDistrict ?? -1, accent });
    const lines = reducedMotion || level.motion ? 0 : car.boosting ? 0.4 : 0; // real motion blur replaces the overlay
    if (lines !== lastLines) {
      ui.speedlines.style.opacity = String(lines);
      lastLines = lines;
    }
  }
  frameNo++;

  // detail follows the camera
  const viewZ = camera.position.z;
  if (Math.abs(viewZ - lodZ) > 6 || dir !== lodDir) {
    lodZ = viewZ;
    lodDir = dir;
    world.updateLOD(viewZ, camera.position.y > 40 ? Math.max(level.lod, 60) * 1.4 : level.lod, dir);
  }
  // light that follows the player: nearest lamps' shadows, landmark lamp, moving reflections
  const staged = mode === 'intro' || mode === 'loading';
  world.lampShadows(car.x, staged && camera.position.y > 20 ? car.z : car.z, dt, !!level.shadows && !LITE);
  if (feature) {
    let f = null;
    for (const q of districts.features) if (Math.abs(q.z - car.z) < 75 && (!f || Math.abs(q.z - car.z) < Math.abs(f.z - car.z))) f = q;
    if (f && feature.userData.f !== f) {
      feature.userData.f = f;
      feature.position.set(...f.pos);
      feature.color.set(f.color);
    }
    feature.intensity = f ? f.intensity * clamp((75 - Math.abs(f.z - car.z)) / 25, 0, 1) : 0;
  }
  camera.updateMatrixWorld();
  if (level.cube && camera.position.y < 30) world.carReflections(true, 1);
  world.mirror.set(level.mirror > 0 && safeMode < 2 && camera.position.y < 60); // from high up the sky reflection is enough
  if (world.mirror.enabled) world.mirror.update(scene, camera);
  renderer.shadowMap.needsUpdate = !!level.shadows && !LITE;

  // Skip motion blur while the panel slides the view, and on camera cuts.
  const jumped = camera.position.distanceToSquared(lastCamPos) > 64;
  lastCamPos.copy(camera.position);
  const sliding = Math.abs(wantShift - viewShift) > 1;
  hero.headSpot.getWorldPosition(headInfo.pos);
  headInfo.dir.set(-Math.sin(car.yaw), -0.06, -Math.cos(car.yaw)).normalize();
  headInfo.on = headlights;
  if (post) {
    post.render(dt, {
      blur: reducedMotion || sliding ? 0 : 0.8, boost: car.boosting && !reducedMotion ? 1 : 0, cut: cut || jumped, exposure: lens.exposure,
      car: hero.group.matrixWorld, head: headInfo, focus: lens.focus, aperture: lens.aperture,
    });
  } else {
    renderer.toneMappingExposure = lens.exposure;
    renderer.setRenderTarget(null);
    renderer.render(scene, camera);
  }
  cut = false;
  checkFrameHealth();
  if (hold.left > 0 && --hold.left === 0) {
    paused = true;
    hold.done?.();
  }
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
async function loadFonts() {
  if (!document.fonts?.load) return;
  const faces = [`900 64px "Big Shoulders Display"`, `800 64px "Big Shoulders Display"`, `600 32px "Saira Condensed"`, `800 32px "Saira Condensed"`, `italic 800 32px "Saira"`, `600 32px "IBM Plex Sans"`];
  await Promise.race([Promise.all(faces.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 3000))]);
}

const HAZE = U.uFog.value.x;
let particles = null;
let speedo = null;
let minimap = null;
let banner = null;

const TIPS = [
  'Tip: hold Shift for boost, Space to drift.',
  'Tip: press 1 – 7 to jump straight to a district.',
  'Tip: click any glowing landmark to open it.',
  'Tip: every certificate in the plaza is the real document.',
  'Tip: press T to switch between tour and free roam.',
];
function startTips() {
  let i = 0;
  const id = setInterval(() => {
    if (ui.loader.hidden) return clearInterval(id);
    i = (i + 1) % TIPS.length;
    ui.tip.textContent = coarse ? TIPS[i].replace('hold Shift for boost, Space to drift', 'tap N₂O to boost') : TIPS[i];
  }, 3200);
}
ui.gfx?.addEventListener('change', () => setQuality(ui.gfx.checked ? 'high' : 'low'));

async function boot() {
  setProgress(0.04, 'Loading the city…');
  const labels = ['Paving the roads…', 'Raising the buildings…', 'Planting the trees…', 'Lighting the shopfronts…', 'Fuelling the car…'];
  onProgress((k) => setProgress(0.04 + k * 0.62, labels[Math.min(labels.length - 1, Math.floor(k * labels.length))]));
  const [assets] = await Promise.all([loadWorldAssets(renderer, { lite: LITE }), loadSignFont(), loadFonts()]);
  setProgress(0.68, 'Building the districts…');
  await tick();
  world = createWorld({ renderer, scene, assets, rnd: rand, aniso: Math.min(8, MAX_ANISO) });
  hero = world.hero;
  districts = buildDistricts({
    scene, city: world.city, props: world.props, reserve: world.reserve, makeCar: world.makeCar, assets, rnd: rand, aniso: Math.min(8, MAX_ANISO),
    open: { section: openSection, project: openProject, certificate: openCertificate },
  });
  pickables.push(...districts.pickables);
  anchors.push(...districts.anchors);
  await tick();
  world.finish({ crowd: LITE ? 12 : 30 });
  particles = createParticles(scene, LITE ? 80 : 260);
  feature = new THREE.PointLight('#ffd9a6', 0, 60, 1.7);
  scene.add(feature);
  world.people.driver.group.position.set(-5.75, 0, 0.75);
  world.people.driver.group.rotation.y = -0.72;
  world.people.update(0);

  setProgress(0.78, 'Tuning the engine…');
  await tick();
  governor = createGovernor({ start: startLevel, apply: applyLevel });
  if (Number.isInteger(forced)) governor.freeze(true);
  else if (saved === 'high') governor.range(0, LOW - 1);
  else if (saved === 'low') governor.range(LOW, LEVELS.length - 1);
  applyLevel(startLevel);
  world.skyEnvironment();
  world.updateLOD(0, Math.max(level.lod, 30));
  world.traffic.update(0.016, car);
  // compile shaders for the real render target, in parallel where the browser allows it
  renderer.setRenderTarget(post ? post.targets.scene : null);
  try {
    await Promise.race([renderer.compileAsync(scene, camera), new Promise((r) => setTimeout(r, 20000))]);
  } catch (err) {
    console.warn('PK City: shader warm-up skipped', err);
  }
  renderer.setRenderTarget(null);
  setProgress(0.92, 'Capturing reflections…');
  await tick();
  world.captureEnvironment(-20, { size: 256 });
  while (renderer.getContext().getError() !== 0); // start the health check with a clean slate

  speedo = createSpeedo($('#speedo'), 210);
  minimap = createMinimap($('#minimap'), { districts: D, crossStreets: CROSS_STREETS, roadZ0: ROAD_Z0, roadZ1: ROAD_Z1 }, 170);
  banner = createBanner($('#banner'));
  buildRoute();
  document.body.classList.toggle('narrow', isNarrow());
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  // behind the start screen: a slow look at the car in the street
  setHeadlights(true);
  if (isNarrow()) {
    cam.pos.set(-6.4, 1.5, 9.2);
    cam.look.set(-3.9, -1.5, -1);
  } else {
    cam.pos.set(-6.9, 1.05, 7.3);
    cam.look.set(-6.5, 1.34, -4);
  }
  Object.assign(lens, { aperture: 0.24, focus: 7.4 });
  prevPos.set(car.x, car.z);
  requestAnimationFrame((t) => {
    lastT = t;
    frame(t);
  });
  setProgress(1, 'The city is ready.');
  ui.loader.classList.add('ready');
  ui.loaderActions.hidden = false;
  ui.soundCheck.hidden = false;
  ui.loader.querySelector('[data-action="enter"]').focus();
  startTips();
  districts.loadImages(); // certificates and screenshots stream in after the city is up
  setTimeout(() => store.set('pk-lost', '0'), 20000);

  window.__pkReady = true;
  if (window.__pkNo3D) {
    // The classic fallback opened while we were still loading; let people come back.
    window.__pkNo3D = false;
    document.querySelectorAll('[data-action="close-classic"], .loader-actions [data-action]').forEach((b) => (b.hidden = false));
    progressLabel.textContent = 'The city is ready.';
  }
  window.PK = {
    car, cam, renderer, scene, camera, U, world, districts, health, lens, guess, THREE,
    get level() { return LEVELS.indexOf(level); },
    get safeMode() { return safeMode; },
    get post() { return post; },
    get governor() { return governor; },
    goTo, enterFree, enterTour, endIntro, setQuality,
    settle: (n) => new Promise((done) => {
      Object.assign(hold, { left: n, done });
      paused = false;
      lastT = performance.now();
    }),
    get mode() { return mode; },
    get intro() { return introTl; },
  };
}

boot().catch((err) => {
  console.error(err);
  window.PKFallback?.('Something went wrong while building the city, so here is the classic portfolio.');
});
