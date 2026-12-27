// PK City: an interactive night city that works as Prakash Kumar's portfolio.
// Story route (all along one main road, driving toward -Z):
//   City Gate → Education → Technology → Projects → Certificates → Experience → Contact Garage
import * as THREE from 'three';
import { portfolio as P, districts as D, stats } from './data.js';
import { sectionContent, sectionMeta, projectContent, certificateContent, copyText, districtById } from './content.js';
import { buildSportsCar } from './car.js';
import { createPost, createSmoke, createTraffic } from './fx.js';
import { createSpeedo, createMinimap, createBanner } from './hud.js';
import {
  GFX, facadeMaterial as pbrFacade, concreteMaterial, createInstancer, proceduralBuilding, streetFurniture,
  createPlanarReflection, addPlanarReflection, REFLECTION_LAYER_HIDE, volumetricMaterial, createMist, filmLUT,
} from './gfx.js';

const $ = (s) => document.querySelector(s);
const gsap = window.gsap;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const isNarrow = () => innerWidth < 720;

const DISPLAY = '"Big Shoulders Display", "Arial Narrow", Impact, sans-serif';
const MONO = '"Saira Condensed", "Arial Narrow", monospace';
const SANS = '"IBM Plex Sans", system-ui, sans-serif';
const COLORS = { sodium: '#ffb347', signal: '#53d6ff', white: '#eef3ff', night: '#070b14' };
const LANE = 3.5; // India drives on the left: heading -Z, the left lane is x = -3.5

/* ------------------------------------------------------------------ */
/* Boot checks                                                         */
/* ------------------------------------------------------------------ */
function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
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
  throw new Error('PK City: WebGL or GSAP unavailable');
}

/* ------------------------------------------------------------------ */
/* Renderer, scene, camera                                             */
/* ------------------------------------------------------------------ */
const canvas = $('#world');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
let quality = coarse ? 'low' : 'high';
try {
  const saved = localStorage.getItem('pk-gfx');
  if (saved === 'high' || saved === 'low') quality = saved;
} catch {}
const pixelRatioFor = (q) => Math.min(devicePixelRatio, q === 'high' ? 2 : 1.25);
renderer.setPixelRatio(pixelRatioFor(quality));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
const STREET_EXPOSURE = 1.15;
renderer.toneMappingExposure = STREET_EXPOSURE;
// 3. Shadow mapping: soft PCF shadows from the moon (and the start-plaza key light),
// updated once per frame and reused by the reflection pass.
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
const FOG_COLOR = new THREE.Color('#121a2d');
scene.background = FOG_COLOR.clone();
const STREET_FOG = 0.0066;
scene.fog = new THREE.FogExp2(FOG_COLOR, STREET_FOG);

const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.1, 1400);
camera.layers.enable(REFLECTION_LAYER_HIDE); // the main camera sees decals the mirror camera skips

// 6. Planar reflection for the wet road (high graphics only).
const reflection = createPlanarReflection(renderer, { scale: 0.5 });
const LUT = filmLUT(32);
let mist = null;
camera.position.set(40, 190, 170);

const MAX_ANISO = renderer.capabilities.getMaxAnisotropy();

// Post-processing (bloom, grade, speed blur). "High" graphics uses it; "low" renders directly.
let post = null;
// Graphics safety net. Stage 0: everything. 1: no motion blur (no depth texture).
// 2: no post-processing. 3: low graphics. The page steps down if a frame reaches the screen black
// or the GPU driver reports an error, so an incompatible effect can never blank the city.
let gfxStage = 0;
const health = { frames: 0, bad: 0, passed: 0, done: false };
const probe = new Uint8Array(4);
function checkFrameHealth() {
  if (quality !== 'high') return;
  health.frames++;
  // frequent checks at the start and after each change, then an occasional one while driving
  if (health.frames % (health.done ? 90 : 6)) return;
  const gl = renderer.getContext();
  const err = gl.getError();
  renderer.setRenderTarget(null);
  const w = gl.drawingBufferWidth;
  const h = gl.drawingBufferHeight;
  let lit = 0;
  for (let i = 1; i <= 4; i++) {
    for (let j = 1; j <= 3; j++) {
      gl.readPixels(Math.floor((w * i) / 5), Math.floor((h * j) / 4), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probe);
      if (probe[0] + probe[1] + probe[2] > 6) lit++;
    }
  }
  if (err !== gl.NO_ERROR || lit === 0) health.bad++;
  else {
    health.passed++;
    health.bad = 0;
  }
  if (health.bad >= 2) {
    console.warn(`PK City: graphics stage ${gfxStage} failed (${err !== gl.NO_ERROR ? 'GL error ' + err : 'black frame'}); stepping down`);
    gfxStage++;
    Object.assign(health, { frames: 0, bad: 0, passed: 0, done: false });
    if (gfxStage >= 3) {
      setQuality('low');
      toast('Switched to low graphics for this device', 3000);
    } else setQuality('high');
  } else if (health.passed >= 3) health.done = true;
}
function setQuality(q) {
  quality = q;
  try {
    localStorage.setItem('pk-gfx', q);
  } catch {}
  renderer.setPixelRatio(pixelRatioFor(q));
  renderer.setSize(innerWidth, innerHeight);
  const usePost = q === 'high' && gfxStage < 2;
  post?.dispose();
  post = usePost ? createPost(renderer, scene, camera, { quality: q, lut: LUT, motionBlur: gfxStage === 0 }) : null;
  post?.setSize(innerWidth, innerHeight);
  const hi = q === 'high';
  renderer.shadowMap.enabled = hi;
  reflection.enabled = hi;
  reflection.uniforms.uReflStrength.value = hi ? 1 : 0;
  reflection.setSize(innerWidth, innerHeight);
  if (mist) mist.meshes.forEach((m) => (m.visible = hi));
  if (lampFx) lampFx.shafts.material.uniforms.uDust.value = hi ? 1 : 0;
  scene.traverse((o) => {
    if (o.material && !Array.isArray(o.material) && o.material.isMeshStandardMaterial) o.material.needsUpdate = true;
  });
  const b = document.querySelector('#btn-fx');
  if (b) {
    b.setAttribute('aria-pressed', String(q === 'high'));
    b.setAttribute('aria-label', q === 'high' ? 'High graphics' : 'Low graphics');
  }
  const cb = document.querySelector('#gfx-high');
  if (cb) cb.checked = q === 'high';
}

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
const rr = (a, b) => a + rand() * (b - a);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (k, dt) => 1 - Math.exp(-k * dt);

function canvasTexture(w, h, draw, { repeat = false } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = MAX_ANISO;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function fitFont(g, text, weight, family, maxSize, maxWidth) {
  let size = maxSize;
  g.font = `${weight} ${size}px ${family}`;
  while (g.measureText(text).width > maxWidth && size > 8) {
    size -= 2;
    g.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

// Glowing sign text. Returns a texture with a transparent background unless `bg` is set.
function signTexture(text, opts = {}) {
  const {
    w = 1024, h = 256, color = COLORS.white, glow = color, bg = null, border = null,
    sub = null, subColor = COLORS.white, weight = 900, family = DISPLAY, blur = 22, spacing = 0.04,
  } = opts;
  return canvasTexture(w, h, (g) => {
    if (bg) {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
    }
    if (border) {
      g.strokeStyle = border;
      g.lineWidth = Math.max(4, h * 0.03);
      g.shadowColor = border;
      g.shadowBlur = 12;
      g.strokeRect(g.lineWidth, g.lineWidth, w - g.lineWidth * 2, h - g.lineWidth * 2);
    }
    if ('letterSpacing' in g) g.letterSpacing = `${Math.round(h * spacing)}px`;
    const size = fitFont(g, text, weight, family, h * (sub ? 0.52 : 0.7), w * 0.88);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.shadowColor = glow;
    g.shadowBlur = blur;
    const y = sub ? h * 0.4 : h * 0.53;
    g.fillText(text, w / 2, y);
    g.shadowBlur = blur * 0.3;
    g.fillText(text, w / 2, y);
    if (sub) {
      if ('letterSpacing' in g) g.letterSpacing = `${Math.round(h * 0.012)}px`;
      g.shadowBlur = 6;
      g.shadowColor = subColor;
      g.fillStyle = subColor;
      fitFont(g, sub, 600, MONO, h * 0.13, w * 0.86);
      g.fillText(sub, w / 2, h * 0.79);
    }
  });
}

function signMesh(tex, width, height, { opacity = 1, additive = false, double = false } = {}) {
  const mat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity, toneMapped: false, depthWrite: false,
    side: double ? THREE.DoubleSide : THREE.FrontSide,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
}

// Rotate a plane so it faces the road from side -1 (left, x<0) or +1 (right), tilted toward approaching traffic.
function faceRoad(obj, side, tilt = 0) {
  obj.rotation.y = side < 0 ? Math.PI / 2 - tilt : -Math.PI / 2 + tilt;
  return obj;
}

const pickables = [];
function makePickable(obj, data) {
  obj.userData.pick = data;
  pickables.push(obj);
  return obj;
}

const animated = []; // functions (t, dt) => void
const imageJobs = []; // [url, material] pairs swapped in after the city is built

// A screen that shows a text placeholder until its image arrives.
function imageScreen(url, placeholder, width, height) {
  const m = signMesh(placeholder, width, height);
  m.material.depthWrite = true;
  if (url) imageJobs.push([url, m.material]);
  return m;
}
function loadImageScreens() {
  const loader = new THREE.TextureLoader();
  for (const [url, mat] of imageJobs) {
    loader.load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = MAX_ANISO;
      mat.map = tex;
      mat.color.setScalar(0.6); // keep white paper below the glow threshold
      mat.transparent = false;
      mat.needsUpdate = true;
    });
  }
}
const reserved = []; // {side, z0, z1} ranges where filler buildings are skipped
const reserve = (side, zA, zB) => reserved.push({ side, z0: Math.min(zA, zB), z1: Math.max(zA, zB) });

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */
// 1 + 2. Procedural facades with full PBR texture sets (albedo, emissive windows,
// roughness/metalness and normal maps), mapped in world space so any box gets a real face.
const MAT = {
  warm: pbrFacade('office', { tint: '#e8d9c8', density: 0.5 }),
  cool: pbrFacade('glass', { tint: '#c9d6ea', density: 0.55 }),
  mixed: pbrFacade('concrete', { tint: '#d6d2cc', density: 0.48 }),
  glass: pbrFacade('glass', { tint: '#dbe6ff', density: 0.62, emissive: 1.25 }),
  brick: pbrFacade('brick', { tint: '#ffffff', density: 0.6 }),
  green: pbrFacade('office', { tint: '#9fc8a8', density: 0.55 }),
  shop: pbrFacade('shop', { tint: '#ffffff', density: 0.85, emissive: 1.4 }),
  ledge: concreteMaterial({ color: '#59606e', repeat: [2, 2] }),
  dark: new THREE.MeshStandardMaterial({ color: '#1b2130', roughness: 0.55, metalness: 0.5 }),
  metal: new THREE.MeshStandardMaterial({ color: '#3a4256', roughness: 0.32, metalness: 0.85 }),
  stone: concreteMaterial({ color: '#b3a68f', repeat: [3, 3], roughness: 0.8 }),
  asphalt: new THREE.MeshStandardMaterial({ color: '#1c2232', roughness: 0.95 }),
  sidewalk: concreteMaterial({ color: '#4b5263', repeat: [1, 40], tiles: true, roughness: 0.85 }),
  ground: new THREE.MeshStandardMaterial({ color: '#0d121e', roughness: 1 }),
  lawn: new THREE.MeshStandardMaterial({ color: '#10261b', roughness: 1 }),
  paint: new THREE.MeshBasicMaterial({ color: '#c9d2e6', transparent: true, opacity: 0.55, depthWrite: false }),
};
// Wet asphalt: low roughness puddles in a rougher road, reflecting the captured city environment.
const puddleTex = (() => {
  const r = mulberry32(77);
  const t = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = 'rgb(190,190,190)';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      const v = 150 + r() * 90;
      g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(r() * w, r() * h, 2 + r() * 3, 2 + r() * 3);
    }
    for (let i = 0; i < 22; i++) {
      const x = r() * w;
      const y = r() * h;
      const rad = 20 + r() * 70;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      grd.addColorStop(0, 'rgba(30,30,30,0.95)');
      grd.addColorStop(1, 'rgba(30,30,30,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.ellipse(x, y, rad, rad * (0.4 + r() * 0.5), r() * 3, 0, Math.PI * 2);
      g.fill();
    }
  }, { repeat: true });
  t.colorSpace = THREE.NoColorSpace;
  return t;
})();
MAT.wetRoad = new THREE.MeshStandardMaterial({ color: '#141927', roughness: 0.62, roughnessMap: puddleTex, metalness: 0.2, envMapIntensity: 1.1 });
MAT.wetRoadCross = MAT.wetRoad.clone();
MAT.wetRoad.roughnessMap = puddleTex.clone();
MAT.wetRoad.roughnessMap.repeat.set(1.5, 70);
MAT.wetRoad.roughnessMap.needsUpdate = true;
MAT.wetRoadCross.roughnessMap = puddleTex.clone();
MAT.wetRoadCross.roughnessMap.repeat.set(40, 1.2);
MAT.wetRoadCross.roughnessMap.needsUpdate = true;

const glowMat = (color, intensity = 1) =>
  new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), toneMapped: false });

// Scale a box's UVs so the window texture tiles at real-world size; roofs map to a dark texel.
function boxGeometry(w, h, d, tileW = 16, tileH = 26) {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.attributes.uv;
  const dims = [[d, h], [d, h], null, null, [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const idx = f * 4 + i;
      if (!dims[f]) uv.setXY(idx, 0.01, 0.01);
      else uv.setXY(idx, (uv.getX(idx) * dims[f][0]) / tileW, (uv.getY(idx) * dims[f][1]) / tileH);
    }
  }
  return geo;
}

function building({ x, z, w, d, h, mat = MAT.mixed }) {
  const m = new THREE.Mesh(boxGeometry(w, h, d), mat);
  m.position.set(x, h / 2, z);
  scene.add(m);
  return m;
}

/* ------------------------------------------------------------------ */
/* Sky, ground, road                                                   */
/* ------------------------------------------------------------------ */
function buildSky() {
  const geo = new THREE.SphereGeometry(1000, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color('#03050c') },
      mid: { value: new THREE.Color('#1b1a36') },
      glow: { value: new THREE.Color('#5a3a3e') },
      horizon: { value: FOG_COLOR.clone() },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 glow; uniform vec3 horizon; varying vec3 vP;
      void main(){ float h = vP.y;
        vec3 c = mix(horizon, glow, smoothstep(-0.02, 0.06, h));
        c = mix(c, mid, smoothstep(0.06, 0.25, h));
        c = mix(c, top, smoothstep(0.25, 0.8, h));
        gl_FragColor = vec4(c, 1.0); }`,
  });
  scene.add(new THREE.Mesh(geo, mat));

  // stars
  const n = 700;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = rand() * Math.PI * 2;
    const ph = Math.acos(rr(0.15, 1));
    pos.set([Math.sin(ph) * Math.cos(th) * 900, Math.cos(ph) * 900, Math.sin(ph) * Math.sin(th) * 900], i * 3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#cfd8ff', size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 }));
  scene.add(stars);

  // moon
  const moonTex = canvasTexture(256, 256, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,248,230,1)');
    grd.addColorStop(0.22, 'rgba(255,240,215,1)');
    grd.addColorStop(0.26, 'rgba(255,220,180,0.35)');
    grd.addColorStop(1, 'rgba(255,200,160,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  });
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, fog: false, depthWrite: false, toneMapped: false }));
  moon.position.set(-260, 330, -760);
  moon.scale.set(150, 150, 1);
  scene.add(moon);
}

let moon;
const MOON_DIR = new THREE.Vector3(-70, 150, -55).normalize();
function buildLights() {
  scene.add(new THREE.HemisphereLight('#8ea2d8', '#121722', 0.7));
  moon = new THREE.DirectionalLight('#b4c4ff', 2.4);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const sc = moon.shadow.camera;
  sc.left = -70;
  sc.right = 70;
  sc.top = 70;
  sc.bottom = -70;
  sc.near = 1;
  sc.far = 420;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.05;
  scene.add(moon, moon.target);
  // key light over the start plaza so the hero car and the character read in the reveal
  const key = new THREE.SpotLight('#ffd8a8', 520, 45, 0.55, 0.7, 2);
  key.position.set(-8, 15, 6);
  key.target.position.set(-5, 0, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0008;
  scene.add(key, key.target);
}
// Keep the moon's shadow frustum centred on the action, snapped to texels to stop shimmering.
const shadowFocus = new THREE.Vector3();
function updateShadowFocus(x, z) {
  const texel = 140 / 2048;
  shadowFocus.set(Math.round(x / texel) * texel, 0, Math.round(z / texel) * texel);
  moon.target.position.copy(shadowFocus);
  moon.position.copy(shadowFocus).addScaledVector(MOON_DIR, 220);
  moon.target.updateMatrixWorld();
}

const ROAD_Z0 = 60;
const ROAD_Z1 = -608;
const CROSS_STREETS = [-48, -142, -238, -365, -466, -556];

function buildGround() {
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), MAT.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(0, -0.02, -300);
  scene.add(ground);

  const len = ROAD_Z0 - ROAD_Z1;
  const road = new THREE.Mesh(new THREE.PlaneGeometry(14, len), MAT.wetRoad);
  road.rotation.x = -Math.PI / 2;
  road.position.set(0, 0, (ROAD_Z0 + ROAD_Z1) / 2);
  road.receiveShadow = true;
  road.layers.set(REFLECTION_LAYER_HIDE);
  scene.add(road);
  ground.receiveShadow = true;

  for (const cz of CROSS_STREETS) {
    const cross = new THREE.Mesh(new THREE.PlaneGeometry(420, 12), MAT.wetRoadCross);
    cross.rotation.x = -Math.PI / 2;
    cross.position.set(0, -0.005, cz);
    cross.receiveShadow = true;
    cross.layers.set(REFLECTION_LAYER_HIDE);
    scene.add(cross);
    // zebra crossing on the main road
    for (let i = -5; i <= 5; i++) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 3), MAT.paint);
      s.rotation.x = -Math.PI / 2;
      s.position.set(i * 1.2, 0.012, cz + 7.5);
      s.layers.set(REFLECTION_LAYER_HIDE);
      scene.add(s);
    }
  }

  // sidewalks (split around cross streets)
  const edges = [ROAD_Z0, ...CROSS_STREETS.flatMap((c) => [c + 6, c - 6]), ROAD_Z1];
  for (let i = 0; i < edges.length; i += 2) {
    const zA = edges[i];
    const zB = edges[i + 1];
    const l = zA - zB;
    for (const side of [-1, 1]) {
      const sw = new THREE.Mesh(new THREE.BoxGeometry(5, 0.25, l), MAT.sidewalk);
      sw.position.set(side * 9.5, 0.125, (zA + zB) / 2);
      sw.receiveShadow = true;
      scene.add(sw);
    }
  }

  // lane markings: dashed centre line + solid edge lines (instanced)
  const dashGeo = new THREE.PlaneGeometry(0.22, 3);
  dashGeo.rotateX(-Math.PI / 2);
  const dashes = [];
  for (let z = ROAD_Z0 - 2; z > ROAD_Z1 + 4; z -= 7) {
    if (CROSS_STREETS.some((c) => Math.abs(z - c) < 8)) continue;
    dashes.push(z);
  }
  const dashMesh = new THREE.InstancedMesh(dashGeo, MAT.paint, dashes.length);
  const m4 = new THREE.Matrix4();
  dashes.forEach((z, i) => dashMesh.setMatrixAt(i, m4.makeTranslation(0, 0.011, z)));
  dashMesh.layers.set(REFLECTION_LAYER_HIDE);
  scene.add(dashMesh);
  for (const side of [-1, 1]) {
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(0.16, len), MAT.paint);
    edge.rotation.x = -Math.PI / 2;
    edge.position.set(side * 6.6, 0.011, (ROAD_Z0 + ROAD_Z1) / 2);
    edge.layers.set(REFLECTION_LAYER_HIDE);
    scene.add(edge);
  }
}

// Painted text on the road surface, readable when driving toward -Z.
function roadText(text, z, { x = 0, width = 11, height = 3.2, color = '#dfe6f5', opacity = 0.75 } = {}) {
  const tex = canvasTexture(1024, Math.round((1024 * height) / width), (g, w, h) => {
    if ('letterSpacing' in g) g.letterSpacing = `${Math.round(h * 0.05)}px`;
    fitFont(g, text, 800, DISPLAY, h * 0.86, w * 0.94);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(text, w / 2, h * 0.54);
  });
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, 0.02, z);
  m.layers.set(REFLECTION_LAYER_HIDE);
  scene.add(m);
  return m;
}

function roadArrows(z, count = 2) {
  const tex = canvasTexture(256, 512, (g, w, h) => {
    g.fillStyle = '#dfe6f5';
    g.beginPath();
    g.moveTo(w / 2, 0);
    g.lineTo(w, h * 0.38);
    g.lineTo(w * 0.66, h * 0.38);
    g.lineTo(w * 0.66, h);
    g.lineTo(w * 0.34, h);
    g.lineTo(w * 0.34, h * 0.38);
    g.lineTo(0, h * 0.38);
    g.closePath();
    g.fill();
  });
  for (let i = 0; i < count; i++) {
    const m = signMesh(tex, 1.2, 2.6, { opacity: 0.5 });
    m.material.toneMapped = true;
    m.rotation.x = -Math.PI / 2;
    m.position.set(i % 2 ? LANE : -LANE, 0.02, z);
    m.layers.set(REFLECTION_LAYER_HIDE);
    scene.add(m);
  }
}

/* ------------------------------------------------------------------ */
/* Streetlights                                                        */
/* ------------------------------------------------------------------ */
function buildStreetlights() {
  const spots = [];
  for (let z = ROAD_Z0 - 6; z > ROAD_Z1 + 6; z -= 22) {
    if (CROSS_STREETS.some((c) => Math.abs(z - c) < 8)) continue;
    spots.push([-7.6, z, -1], [7.6, z - 11, 1]);
  }
  const n = spots.length;
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.14, 7.5, 8), MAT.metal, n);
  const arm = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.12, 0.12), MAT.metal, n);
  const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.16, 0.4), glowMat('#ffd59a', 1), n);
  const poolTex = canvasTexture(256, 256, (g, w) => {
    const grd = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,190,110,0.85)');
    grd.addColorStop(0.45, 'rgba(255,170,80,0.3)');
    grd.addColorStop(1, 'rgba(255,160,70,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, w);
  });
  const poolGeo = new THREE.PlaneGeometry(11, 11);
  poolGeo.rotateX(-Math.PI / 2);
  const pool = new THREE.InstancedMesh(
    poolGeo,
    new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55 }),
    n,
  );
  const m = new THREE.Matrix4();
  spots.forEach(([x, z, side], i) => {
    pole.setMatrixAt(i, m.makeTranslation(x, 3.75, z));
    arm.setMatrixAt(i, m.makeTranslation(x - side * 1.05, 7.4, z));
    head.setMatrixAt(i, m.makeTranslation(x - side * 1.9, 7.28, z));
    pool.setMatrixAt(i, m.makeTranslation(x - side * 3.4, 0.03, z));
  });
  pole.castShadow = arm.castShadow = true;
  pool.layers.set(REFLECTION_LAYER_HIDE);
  scene.add(pole, arm, head, pool);

  // 7. Volumetric light shafts under each lamp (view-dependent density + drifting dust)
  const coneGeo = new THREE.ConeGeometry(2.8, 7.1, 28, 1, true);
  const shafts = new THREE.InstancedMesh(coneGeo, volumetricMaterial({ color: '#ffc480', intensity: 0.42 }), n);
  // stretched highlights on the wet road
  const streakTex = canvasTexture(64, 512, (g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, h / 2);
    grd.addColorStop(0, 'rgba(255,205,140,1)');
    grd.addColorStop(0.3, 'rgba(255,180,100,0.4)');
    grd.addColorStop(1, 'rgba(255,170,90,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  });
  const streakGeo = new THREE.PlaneGeometry(1.6, 15);
  streakGeo.rotateX(-Math.PI / 2);
  const streaks = new THREE.InstancedMesh(
    streakGeo,
    new THREE.MeshBasicMaterial({ map: streakTex, transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false }),
    n,
  );
  spots.forEach(([x, z, side], i) => {
    shafts.setMatrixAt(i, m.makeTranslation(x - side * 1.9, 3.65, z));
    streaks.setMatrixAt(i, m.makeTranslation(x - side * 2.6, 0.035, z + 6));
  });
  streaks.layers.set(REFLECTION_LAYER_HIDE);
  scene.add(shafts, streaks);
  // order lamps along the road so they can switch on in sequence
  const order = spots.map((s, i) => [i, s[1]]).sort((a, b) => b[1] - a[1]).map(([i]) => i);
  lampFx = { head, shafts, pool, streaks, order, n };
  setLampWake(1);
}

// 5. Emissive "wake": lamps (and windows, via GFX.uWake) switch on progressively.
let lampFx = null;
const lampColor = new THREE.Color();
function setLampWake(w) {
  if (!lampFx) return;
  const { head, shafts, pool, streaks, order, n } = lampFx;
  order.forEach((idx, k) => {
    const on = k / n < w ? 1 : 0;
    lampColor.setRGB(1, 0.84, 0.6).multiplyScalar(on ? 2.4 : 0.08);
    head.setColorAt(idx, lampColor);
    lampColor.setScalar(on);
    shafts.setColorAt(idx, lampColor);
    pool.setColorAt(idx, lampColor);
    streaks.setColorAt(idx, lampColor);
  });
  for (const mesh of [head, shafts, pool, streaks]) mesh.instanceColor.needsUpdate = true;
}

/* ------------------------------------------------------------------ */
/* Filler city and skyline                                             */
/* ------------------------------------------------------------------ */
function isReserved(side, z0, z1) {
  return reserved.some((r) => r.side === side && z1 > r.z0 && z0 < r.z1);
}

// Neon edge trims and rooftop clutter for a modern night skyline.
// 4. GPU instancing builds the whole street: every procedural building part, prop,
// tree, bench and parked car below is an instance, drawn in one call per type.
function buildFiller() {
  const I = createInstancer();
  const M = {
    shop: MAT.shop, ledge: MAT.ledge, metal: MAT.metal, dark: MAT.dark, glass: MAT.glass,
    neon: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    neonColors: ['#4fd8ff', '#ff3d7f', '#ffb020', '#8a7bff', '#5ef0c0'],
    tankGeo: new THREE.CylinderGeometry(1, 1, 2.4, 14),
    mastGeo: new THREE.CylinderGeometry(0.08, 0.14, 8, 6),
  };
  const styles = [MAT.warm, MAT.cool, MAT.mixed, MAT.glass, MAT.brick, MAT.mixed];
  for (const side of [-1, 1]) {
    // front row: procedural buildings with podiums, setbacks and rooftop gear
    let z = ROAD_Z0 + 20;
    while (z > ROAD_Z1 - 30) {
      const d = rr(10, 18);
      const zc = z - d / 2;
      const nearCross = CROSS_STREETS.some((c) => Math.abs(zc - c) < d / 2 + 7);
      if (!nearCross && !isReserved(side, z - d, z)) {
        const w = rr(10, 16);
        const h = rr(10, 38);
        const bx = side * (13.5 + w / 2 + rr(0, 2));
        proceduralBuilding(I, M, rand, { x: bx, z: zc, w, d: d - 1.2, h, side, style: pick(styles), front: true });
      }
      z -= d;
    }
    // back row, taller towers
    z = ROAD_Z0 + 30;
    while (z > ROAD_Z1 - 60) {
      const d = rr(14, 24);
      const zc = z - d / 2;
      const nearCross = CROSS_STREETS.some((c) => Math.abs(zc - c) < d / 2 + 7);
      if (!nearCross) {
        const w = rr(12, 20);
        const h = rr(24, 78);
        const bx = side * (42 + w / 2 + rr(0, 6));
        proceduralBuilding(I, M, rand, { x: bx, z: zc, w, d: d - 2, h, side, style: pick(styles), front: false });
      }
      z -= d;
    }
  }
  // a far wall of towers at the end of the road
  for (let i = 0; i < 26; i++) {
    const w = rr(14, 30);
    const h = rr(40, 160);
    proceduralBuilding(I, M, rand, { x: rr(-180, 180), z: rr(-700, -820), w, d: rr(14, 28), h, side: 1, style: pick(styles), front: false });
  }
  // street furniture and parked cars
  streetFurniture(I, rand, {
    z0: ROAD_Z0, z1: ROAD_Z1, crossStreets: CROSS_STREETS,
    skip: (side, zz) => isReserved(side, zz - 3, zz + 3),
  });
  I.build(scene);

  // distant skyline: instanced boxes with the same procedural facades
  const n = 320;
  const skyMat = pbrFacade('office', { tint: '#9aa6bd', density: 0.4, emissive: 0.9 });
  const sky = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), skyMat, n);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1;
    const w = rr(12, 28);
    const h = rr(30, 130);
    const x = side * rr(80, 280);
    const z = rr(160, -900);
    m.compose(new THREE.Vector3(x, h / 2, z), q, new THREE.Vector3(w, h, rr(12, 28)));
    sky.setMatrixAt(i, m);
  }
  sky.computeBoundingSphere();
  scene.add(sky);
}

/* ------------------------------------------------------------------ */
/* District building blocks                                            */
/* ------------------------------------------------------------------ */
function gateway(z, label, color, sub) {
  const g = new THREE.Group();
  const pillarGeo = new THREE.BoxGeometry(0.9, 9.5, 0.9);
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(pillarGeo, MAT.dark);
    p.position.set(s * 8.4, 4.75, 0);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 8.6, 0.12), glowMat(color, 1.6));
    strip.position.set(s * 8.4 - s * 0.47, 4.6, 0.47);
    g.add(p, strip);
  }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(17.8, 2.2, 0.8), MAT.dark);
  beam.position.set(0, 9.6, 0);
  g.add(beam);
  const sign = signMesh(signTexture(label, { color, w: 1536, h: 192, sub, subColor: COLORS.white, blur: 18 }), 16.6, 2.08);
  sign.position.set(0, 9.6, 0.42);
  g.add(sign);
  g.position.z = z;
  scene.add(g);
  return g;
}

function billboard({ x, z, side, title, sub, color, width = 8, height = 3.6, y = 6.2, tilt = 0.45, pickData }) {
  const g = new THREE.Group();
  for (const s of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, y, 8), MAT.metal);
    post.position.set(s * width * 0.32, y / 2, -0.15);
    g.add(post);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(width + 0.4, height + 0.4, 0.25), MAT.dark);
  frame.position.set(0, y + height / 2 - 0.4, -0.15);
  g.add(frame);
  const face = signMesh(
    signTexture(title, { w: 1024, h: 460, color, sub, bg: '#0a0f1c', border: color, blur: 26, subColor: '#dfe6f5' }),
    width, height,
  );
  face.material.depthWrite = true;
  face.position.set(0, y + height / 2 - 0.4, 0.01);
  g.add(face);
  g.position.set(x, 0, z);
  faceRoad(g, side, tilt);
  scene.add(g);
  if (pickData) makePickable(face, pickData);
  return g;
}

function facadeSign(text, { x, y, z, side, width, height, color, sub, bg = null }) {
  const m = signMesh(signTexture(text, { color, sub, w: 1024, h: Math.round((1024 * height) / width), bg, blur: 20 }), width, height);
  m.position.set(x, y, z);
  faceRoad(m, side, 0);
  scene.add(m);
  return m;
}

// Vertical "blade" sign mounted on a pole at the kerb.
function bladeSign(text, { x, z, side, color, height = 6.5 }) {
  const letters = text.toUpperCase().split('');
  const tex = canvasTexture(192, 192 * Math.max(5, letters.length) * 0.62, (g, w, h) => {
    g.fillStyle = '#0a0f1c';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = color;
    g.lineWidth = 6;
    g.strokeRect(6, 6, w - 12, h - 12);
    const step = (h - 40) / letters.length;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 ${Math.min(step * 0.92, w * 0.7)}px ${DISPLAY}`;
    g.fillStyle = color;
    g.shadowColor = color;
    g.shadowBlur = 16;
    letters.forEach((l, i) => g.fillText(l, w / 2, 20 + step * (i + 0.5)));
  });
  const width = 1.1;
  const h = height;
  const g = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, h + 2.5, 8), MAT.metal);
  pole.position.y = (h + 2.5) / 2;
  const panel = signMesh(tex, width, h, { double: true });
  panel.position.set(0, 2.5 + h / 2, 0);
  g.add(pole, panel);
  g.position.set(x, 0, z);
  faceRoad(g, side, 0.9);
  scene.add(g);
  return g;
}

// An LED screen with several lines of text (used on towers and monoliths).
function screenTexture(lines, { color, w = 1024, h = 1024, title = null, titleColor = color }) {
  return canvasTexture(w, h, (g) => {
    g.fillStyle = '#060a14';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = color;
    g.globalAlpha = 0.25;
    for (let y = 0; y < h; y += 6) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.lineWidth = 8;
    g.strokeRect(4, 4, w - 8, h - 8);
    let y = h * 0.08;
    g.textAlign = 'left';
    g.textBaseline = 'top';
    if (title) {
      if ('letterSpacing' in g) g.letterSpacing = '6px';
      const s = fitFont(g, title, 900, DISPLAY, h * 0.13, w * 0.86);
      g.fillStyle = titleColor;
      g.shadowColor = titleColor;
      g.shadowBlur = 18;
      g.fillText(title, w * 0.07, y);
      y += s * 1.25;
      if ('letterSpacing' in g) g.letterSpacing = '0px';
    }
    const lineH = Math.min((h * 0.86 - y) / Math.max(lines.length, 1), h * 0.11);
    lines.forEach((ln) => {
      const isSub = ln.startsWith('~');
      const text = isSub ? ln.slice(1) : ln;
      const s = fitFont(g, text, isSub ? 400 : 600, isSub ? MONO : SANS, lineH * (isSub ? 0.5 : 0.7), w * 0.86);
      g.fillStyle = isSub ? '#a9b6d3' : '#eef3ff';
      g.shadowColor = color;
      g.shadowBlur = isSub ? 0 : 8;
      g.fillText(text, w * 0.07, y);
      y += isSub ? s * 1.5 : lineH;
    });
  });
}

function blinkLight(x, y, z, color = '#ff3344', period = 1.6, offset = 0) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), glowMat(color, 3));
  m.position.set(x, y, z);
  scene.add(m);
  animated.push((t) => {
    m.visible = (t + offset) % period < period * 0.35;
  });
}

/* ------------------------------------------------------------------ */
/* Districts                                                           */
/* ------------------------------------------------------------------ */
const anchors = []; // things you can open by driving up to them in free mode

function buildStart() {
  const d = districtById('start');
  reserve(-1, 14, -26);
  reserve(1, 4, -24);
  // Welcome tower with the city name on the roof (seen in the aerial reveal)
  building({ x: -24, z: -6, w: 14, d: 14, h: 58, mat: MAT.glass });
  const roof = signMesh(signTexture(P.worldTitle, { color: COLORS.sodium, w: 1024, h: 300, blur: 34 }), 22, 6.4);
  roof.position.set(-22, 62.5, 1.5);
  roof.rotation.y = 0.5;
  scene.add(roof);
  blinkLight(-24, 58.6, -6, '#ff3344', 1.8);
  facadeSign('WELCOME', { x: -16.9, y: 7, z: -6, side: -1, width: 12, height: 2.6, color: COLORS.sodium, sub: 'TO ' + P.worldTitle });
  const statLine = stats.map((st) => `${String(st.value).padStart(2, '0')} ${st.label.split(' ')[0].toUpperCase()}`).join(' · ');
  facadeSign(statLine, { x: -16.9, y: 12.5, z: -6, side: -1, width: 12, height: 1.4, color: COLORS.white });
  if (P.availability) {
    const [a1, a2] = P.availability.toUpperCase().split(' & ');
    facadeSign(a1, { x: 15.9, y: 12.4, z: -16, side: 1, width: 11, height: 2.2, color: '#6ee7c8', sub: a2 ? '& ' + a2 : null });
  }

  building({ x: 22, z: -14, w: 12, d: 18, h: 16, mat: MAT.warm });
  billboard({
    x: 12.6, z: -6, side: 1, title: P.name.toUpperCase(), sub: 'DEVELOPER & AI BUILDER · PSIT KANPUR', color: d.color,
    pickData: { district: 'start' },
  });
  roadText(P.worldTitle, -16, { width: 12, height: 4 });
  roadText('START', 9, { width: 6, height: 1.8, opacity: 0.5 });
  roadArrows(-26);
  anchors.push({ z: d.z, label: 'Profile', open: () => openSection('start') });
}

function buildEducation() {
  const d = districtById('education');
  const z = d.z;
  gateway(z + 26, d.name.toUpperCase(), d.color, 'PSIT · C.H.S. BHU · SUNBEAM');
  reserve(-1, z + 30, z - 38);
  reserve(1, z + 26, z - 32);
  roadText('CAMPUS ZONE', z + 14, { width: 11, height: 2.6 });
  roadText('SLOW', z - 6, { width: 5, height: 2, x: -LANE, opacity: 0.6 });

  // campus lawn
  const lawn = new THREE.Mesh(new THREE.PlaneGeometry(26, 56), MAT.lawn);
  lawn.rotation.x = -Math.PI / 2;
  lawn.position.set(-26, 0.01, z);
  scene.add(lawn);

  // PSIT main block: red brick, colonnade facing the road
  const edu = P.education[0];
  const main = new THREE.Group();
  const block = new THREE.Mesh(boxGeometry(12, 13, 34), MAT.brick);
  block.position.set(-30, 6.5, z);
  main.add(block);
  const colGeo = new THREE.CylinderGeometry(0.45, 0.5, 10, 14);
  for (let i = 0; i < 7; i++) {
    const c = new THREE.Mesh(colGeo, MAT.stone);
    c.position.set(-22.5, 5, z - 12 + i * 4);
    main.add(c);
  }
  const ent = new THREE.Mesh(new THREE.BoxGeometry(3, 1.2, 28), MAT.stone);
  ent.position.set(-22.8, 10.6, z);
  main.add(ent);
  const tri = new THREE.Shape();
  tri.moveTo(-14, 0);
  tri.lineTo(14, 0);
  tri.lineTo(0, 4.2);
  tri.closePath();
  const ped = new THREE.Mesh(new THREE.ExtrudeGeometry(tri, { depth: 2.6, bevelEnabled: false }), MAT.stone);
  ped.rotation.y = Math.PI / 2;
  ped.position.set(-24.1, 11.2, z);
  main.add(ped);
  const step = new THREE.Mesh(new THREE.BoxGeometry(4, 0.5, 30), MAT.stone);
  step.position.set(-22.5, 0.25, z);
  main.add(step);
  scene.add(main);
  const psitSign = facadeSign(edu.sign, { x: -21.2, y: 10.6, z, side: -1, width: 12, height: 1.6, color: d.color });
  const psitSub = facadeSign('B.TECH · COMPUTER SCIENCE & ENGINEERING', { x: -21.25, y: 13, z, side: -1, width: 9, height: 0.9, color: '#ffe8bd' });
  makePickable(block, { district: 'education' });
  makePickable(psitSign, { district: 'education' });
  void psitSub;

  // clock tower
  building({ x: -36, z: z - 2, w: 5, d: 5, h: 26, mat: MAT.brick });
  const clockTex = canvasTexture(256, 256, (g, w) => {
    g.fillStyle = '#fff3d6';
    g.beginPath();
    g.arc(w / 2, w / 2, w * 0.46, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#3a2a18';
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(w / 2, w / 2);
    g.lineTo(w / 2, w * 0.16);
    g.moveTo(w / 2, w / 2);
    g.lineTo(w * 0.72, w * 0.6);
    g.stroke();
  });
  const clock = signMesh(clockTex, 3.6, 3.6);
  clock.position.set(-33.45, 22, z - 2);
  clock.rotation.y = Math.PI / 2;
  scene.add(clock);

  // schools on the right
  const [chs, sun] = [P.education[1], P.education[2]];
  building({ x: 22, z: z + 12, w: 12, d: 18, h: 14, mat: MAT.brick });
  facadeSign(chs.sign, { x: 15.9, y: 11.6, z: z + 12, side: 1, width: 11, height: 2.2, color: d.color, sub: 'CLASS XI – XII · VARANASI' });
  building({ x: 22, z: z - 14, w: 12, d: 16, h: 10, mat: MAT.warm });
  facadeSign(sun.sign, { x: 15.9, y: 8, z: z - 14, side: 1, width: 10, height: 2, color: d.color, sub: 'TILL CLASS X · VARANASI' });
  anchors.push({ z, label: d.name, open: () => openSection('education') });
}

function buildSkills() {
  const d = districtById('skills');
  const z = d.z;
  gateway(z + 26, d.name.toUpperCase(), d.color, P.skills.map((g) => g.sign).join(' · '));
  reserve(-1, z + 32, z - 44);
  reserve(1, z + 32, z - 44);

  // Category towers with LED screens listing every skill
  const spots = [
    { side: -1, dz: 16, h: 64 },
    { side: 1, dz: 8, h: 56 },
    { side: -1, dz: -8, h: 48 },
    { side: 1, dz: -14, h: 70 },
    { side: -1, dz: -32, h: 58 },
    { side: 1, dz: -34, h: 50 },
  ];
  P.skills.slice(0, spots.length).forEach((grp, i) => {
    const s = spots[i];
    const tz = z + s.dz;
    const x = s.side * 22;
    const tower = building({ x, z: tz, w: 14, d: 14, h: s.h, mat: i % 2 ? MAT.glass : MAT.cool });
    const crown = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.5, 14.4), glowMat(d.color, 1.4));
    crown.position.set(x, s.h + 0.25, tz);
    scene.add(crown);
    blinkLight(x, s.h + 4, tz, '#ff3344', 1.6, i * 0.4);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 4, 6), MAT.metal);
    mast.position.set(x, s.h + 2, tz);
    scene.add(mast);
    const screen = signMesh(screenTexture(grp.items, { color: d.color, title: grp.sign }), 11, 11);
    screen.material.depthWrite = true;
    screen.position.set(x - s.side * 7.06, 13, tz);
    faceRoad(screen, s.side, 0);
    scene.add(screen);
    facadeSign(grp.sign, { x: x - s.side * 7.07, y: s.h - 6, z: tz, side: s.side, width: 12, height: 3, color: d.color });
    makePickable(tower, { district: 'skills' });
    makePickable(screen, { district: 'skills' });
  });

  // Languages painted as lane labels; AI tools on kerbside blade signs
  const langs = (P.skills.find((g) => g.sign === 'LANGUAGES') || P.skills[0]).items;
  langs.forEach((l, i) => roadText(l.toUpperCase(), z + 16 - i * 8, { x: i % 2 ? LANE : -LANE, width: 5.6, height: 1.8, color: '#bfefff', opacity: 0.7 }));
  const ai = P.skills.find((g) => g.sign.startsWith('AI')) || P.skills[1];
  ai.items.slice(0, 4).forEach((item, i) => {
    const side = i % 2 ? 1 : -1;
    bladeSign(item.replace('Prompt Engineering', 'Prompting').replace('Anthropic Tools', 'Anthropic'), {
      x: side * 10.8, z: z + 6 - i * 9, side, color: d.color, height: 7,
    });
  });
  anchors.push({ z, label: d.name, open: () => openSection('skills') });
}

function buildProjects() {
  const d = districtById('projects');
  const z = d.z;
  gateway(z + 50, d.name.toUpperCase(), d.color, `${P.projects.length} REAL PROJECTS · TAP A LANDMARK`);
  reserve(-1, z + 56, z - 56);
  reserve(1, z + 56, z - 56);
  roadText('PROJECTS', z + 40, { width: 10, height: 2.8 });

  const landmarks = {
    jarvis(x, lz, side, color) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(5, 6, 24, 24), MAT.glass);
      body.position.y = 12;
      g.add(body);
      const core = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), glowMat('#7fe4ff', 1.8));
      core.position.y = 30;
      g.add(core);
      const rings = [0, 1, 2].map((i) => {
        const r = new THREE.Mesh(new THREE.TorusGeometry(4 + i * 1.4, 0.12, 8, 64), glowMat('#53d6ff', 2));
        r.position.y = 30;
        g.add(r);
        return r;
      });
      animated.push((t) => {
        rings.forEach((r, i) => {
          r.rotation.x = t * (0.5 + i * 0.2) + i;
          r.rotation.y = t * (0.3 + i * 0.15);
        });
        core.scale.setScalar(1 + Math.sin(t * 3) * 0.06);
      });
      g.position.set(x, 0, lz);
      return g;
    },
    portfolio(x, lz, side, color) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(boxGeometry(12, 22, 16), MAT.glass);
      b.position.y = 11;
      g.add(b);
      const tex = canvasTexture(1024, 768, (c, w, h) => {
        c.fillStyle = '#0d1424';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#1f2a40';
        c.fillRect(0, 0, w, 70);
        ['#ff5f57', '#febc2e', '#28c840'].forEach((col, i) => {
          c.fillStyle = col;
          c.beginPath();
          c.arc(40 + i * 36, 35, 11, 0, Math.PI * 2);
          c.fill();
        });
        c.fillStyle = '#0d1424';
        c.fillRect(160, 16, 640, 38);
        c.fillStyle = '#a9b6d3';
        c.textBaseline = 'middle';
        const url = P.contact.portfolio.replace('https://', '');
        fitFont(c, url, 500, MONO, 26, 600);
        c.fillText(url, 180, 36);
        c.fillStyle = color;
        c.font = `900 120px ${DISPLAY}`;
        c.textBaseline = 'alphabetic';
        c.shadowColor = color;
        c.shadowBlur = 20;
        c.fillText(P.name.split(' ')[0].toUpperCase(), 70, 260);
        c.shadowBlur = 0;
        c.fillStyle = '#2a3654';
        for (let i = 0; i < 3; i++) c.fillRect(70 + i * 300, 330, 270, 300);
        c.fillStyle = '#eef3ff';
        c.font = `600 34px ${SANS}`;
        ['Projects', 'Hackathons', 'Contact'].forEach((s, i) => c.fillText(s, 95 + i * 300, 690));
      });
      const scr = signMesh(tex, 13, 9.75);
      scr.material.depthWrite = true;
      scr.position.set(-side * 6.05, 12, 0);
      faceRoad(scr, side, 0);
      g.add(scr);
      g.position.set(x, 0, lz);
      return g;
    },
    freshlink(x, lz, side) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(boxGeometry(12, 16, 16), MAT.green);
      b.position.y = 8;
      g.add(b);
      const leafMat = glowMat('#7ee08a', 1.4);
      for (const s of [-1, 1]) {
        const leaf = new THREE.Mesh(new THREE.SphereGeometry(3, 20, 12), leafMat);
        leaf.scale.set(0.45, 1, 1.6);
        leaf.position.set(0, 20, s * 2.2);
        leaf.rotation.x = s * 0.7;
        g.add(leaf);
      }
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 4, 8), leafMat);
      stem.position.y = 17;
      g.add(stem);
      const leafGroup = g.children.slice(1);
      animated.push((t) => leafGroup.forEach((m) => (m.position.y += Math.sin(t * 1.5) * 0.004)));
      g.position.set(x, 0, lz);
      return g;
    },
    voiceshield(x, lz, side, color) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(boxGeometry(12, 18, 16), MAT.cool);
      b.position.y = 9;
      g.add(b);
      const bars = [];
      const barGeo = new THREE.BoxGeometry(0.5, 1, 0.5);
      const barMat = glowMat(color, 1.6);
      for (let i = 0; i < 15; i++) {
        const bar = new THREE.Mesh(barGeo, barMat);
        bar.position.set(-side * 6.4, 10, -7 + i);
        g.add(bar);
        bars.push(bar);
      }
      animated.push((t) => {
        bars.forEach((bar, i) => {
          const s = 1.5 + Math.abs(Math.sin(t * 2.4 + i * 0.7) * Math.cos(t * 1.3 + i * 0.3)) * 9;
          bar.scale.y = s;
        });
      });
      g.position.set(x, 0, lz);
      return g;
    },
    caselink(x, lz, side, color) {
      const g = new THREE.Group();
      const b = new THREE.Mesh(boxGeometry(12, 20, 16), MAT.mixed);
      b.position.y = 10;
      g.add(b);
      const nodes = [];
      const nodeMat = glowMat(color, 1.6);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const n = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 8), nodeMat);
        n.position.set(Math.cos(a) * 4, 24 + Math.sin(a * 2) * 1.2, Math.sin(a) * 4);
        nodes.push(n.position.clone());
        g.add(n);
      }
      const pts = [];
      nodes.forEach((p, i) => {
        pts.push(p, nodes[(i + 1) % nodes.length], p, nodes[(i + 3) % nodes.length]);
      });
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, toneMapped: false }));
      g.add(lines);
      const hub = new THREE.Group();
      hub.add(...g.children.slice(1));
      g.add(hub);
      hub.position.y = 0;
      animated.push((t) => (hub.rotation.y = t * 0.25));
      g.position.set(x, 0, lz);
      return g;
    },
  };

  landmarks['psit-erp'] = (x, lz, side, color) => {
    const g = new THREE.Group();
    const b = new THREE.Mesh(boxGeometry(12, 18, 16), MAT.brick);
    b.position.y = 9;
    g.add(b);
    // graduation cap on the roof
    const board = new THREE.Mesh(new THREE.BoxGeometry(7, 0.35, 7), glowMat(color, 1.3));
    board.position.y = 21.5;
    board.rotation.y = Math.PI / 4;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(2, 2.4, 2, 16), MAT.dark);
    crown.position.y = 20.3;
    const tassel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.4, 6), glowMat('#ffd166', 1.6));
    tassel.position.set(3.2, 20.5, 0);
    g.add(crown, board, tassel);
    animated.push((t) => (board.rotation.y = Math.PI / 4 + Math.sin(t * 0.6) * 0.15));
    g.position.set(x, 0, lz);
    return g;
  };

  const lzs = [z + 36, z + 20, z + 4, z - 12, z - 28, z - 44];
  P.projects.forEach((p, i) => {
    const side = i % 2 ? 1 : -1;
    const lz = lzs[i] ?? z - 44 - (i - 5) * 16;
    const x = side * 23;
    const make = landmarks[p.id] || landmarks.caselink;
    const lm = make(x, lz, side, d.color);
    scene.add(lm);
    lm.traverse((o) => {
      if (o.isMesh) makePickable(o, { district: 'projects', item: p.id });
    });
    facadeSign(p.sign, { x: x - side * 6.1, y: 4.2, z: lz, side, width: 9, height: 1.8, color: d.color });
    if (p.image) {
      const ph = screenTexture([p.tagline], { color: d.color, w: 1024, h: 640, title: p.title.toUpperCase() });
      const scr = imageScreen(p.image, ph, 11, 6.9);
      scr.position.set(x - side * 6.06, 10.2, lz);
      faceRoad(scr, side, 0);
      scene.add(scr);
      makePickable(scr, { district: 'projects', item: p.id });
    }
    billboard({
      x: side * 12.4, z: lz + 7, side, title: p.title.toUpperCase(), sub: p.tagline.toUpperCase(), color: d.color,
      pickData: { district: 'projects', item: p.id },
    });
    anchors.push({ z: lz + 4, label: p.title, open: () => openProject(p.id), item: true });
  });
  anchors.push({ z: z + 44, label: d.name, open: () => openSection('projects') });
}

function buildCertificates() {
  const d = districtById('certificates');
  const z = d.z;
  const counts = ['Course', 'Job Simulation', 'Hackathon']
    .map((t) => [P.certificates.filter((c) => c.type === t).length, t === 'Job Simulation' ? 'SIMULATIONS' : t.toUpperCase() + 'S'])
    .filter(([n]) => n)
    .map(([n, l]) => `${n} ${l}`)
    .join(' · ');
  gateway(z + 30, d.name.toUpperCase(), d.color, counts);
  reserve(-1, z + 36, z - 38);
  reserve(1, z + 36, z - 38);
  roadText('CERTIFIED', z + 18, { width: 10, height: 2.8, color: '#e3d8ff' });

  // plaza paving on both sides
  for (const side of [-1, 1]) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(14, 48), new THREE.MeshStandardMaterial({ color: '#232a3c', roughness: 0.6, metalness: 0.2 }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(side * 26, 0.02, z);
    scene.add(disc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(13.6, 14, 64), glowMat(d.color, 1.4));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(side * 26, 0.04, z);
    scene.add(ring);
  }

  // trophy sculpture (lathe profile)
  const prof = [
    [0, 0], [2.4, 0], [2.4, 0.6], [1.2, 0.9], [0.6, 2.6], [0.5, 4.2], [1.0, 4.6], [2.6, 5.4], [3.2, 7.6], [3.0, 9.6], [2.7, 9.8],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const cupMat = new THREE.MeshStandardMaterial({ color: '#ffcf6b', metalness: 0.9, roughness: 0.25, emissive: '#6b4a10', emissiveIntensity: 0.6 });
  const cup = new THREE.Mesh(new THREE.LatheGeometry(prof, 40), cupMat);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4, 3, 32), MAT.dark);
  plinth.position.y = 1.5;
  cup.position.y = 3;
  cup.scale.setScalar(1.15);
  const trophy = new THREE.Group();
  trophy.add(plinth, cup);
  trophy.position.set(-28, 0, z - 2);
  scene.add(trophy);
  const tl = new THREE.PointLight(d.color, 55, 30, 1.6);
  tl.position.set(-24, 6, z - 2);
  scene.add(tl);
  animated.push((t) => (cup.rotation.y = t * 0.4));
  makePickable(cup, { district: 'certificates' });

  // one framed display per certificate, showing the real certificate image
  const n = P.certificates.length;
  const perSide = Math.ceil(n / 2);
  const step = Math.min(11, 60 / perSide);
  P.certificates.forEach((c, i) => {
    const side = i % 2 ? 1 : -1;
    const mz = z + 20 - Math.floor(i / 2) * step - (side > 0 ? step / 2 : 0);
    const x = side * 15.5;
    const g = new THREE.Group();
    const slab = new THREE.Mesh(new THREE.BoxGeometry(7.8, 7, 0.6), MAT.dark);
    slab.position.y = 4.6;
    const base = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.4, 1.6), glowMat(d.color, 1.5));
    base.position.y = 0.2;
    const ph = screenTexture([c.issuer.toUpperCase(), c.date ? '~' + c.date : ''].filter(Boolean), { color: d.color, w: 1000, h: 707, title: c.title.toUpperCase() });
    const scr = imageScreen(c.image, ph, 7.2, 5.09);
    scr.position.set(0, 5.35, 0.32);
    const label = signMesh(signTexture(c.title.toUpperCase(), { color: d.color, w: 1024, h: 128, blur: 10, weight: 800 }), 7.2, 0.9);
    label.position.set(0, 1.95, 0.32);
    g.add(slab, base, scr, label);
    g.position.set(x, 0, mz);
    faceRoad(g, side, 0.55);
    scene.add(g);
    makePickable(scr, { district: 'certificates', cert: i });
    makePickable(label, { district: 'certificates', cert: i });
    anchors.push({ z: mz, label: c.title, open: () => openCertificate(i), item: true });
  });
  anchors.push({ z: z + 26, label: d.name, open: () => openSection('certificates') });
}

function buildExperience() {
  const d = districtById('experience');
  const z = d.z;
  gateway(z + 30, d.name.toUpperCase(), d.color, 'HACKATHONS & COMPETITIONS');
  reserve(-1, z + 34, z - 34);
  reserve(1, z + 34, z - 34);
  roadText('HACKATHON ROW', z + 18, { width: 11, height: 2.4, color: '#d2fff1' });

  const spots = [
    { side: -1, dz: 10, h: 26, mat: MAT.warm },
    { side: 1, dz: 0, h: 22, mat: MAT.cool },
    { side: -1, dz: -20, h: 18, mat: MAT.mixed },
  ];
  P.experience.forEach((x, i) => {
    const s = spots[i] || spots[spots.length - 1];
    const bx = s.side * 23;
    const bz = z + s.dz;
    const b = building({ x: bx, z: bz, w: 14, d: 18, h: s.h, mat: s.mat });
    const sign = facadeSign(x.sign, { x: bx - s.side * 7.06, y: s.h - 4, z: bz, side: s.side, width: 13, height: 3.2, color: d.color, sub: x.host.toUpperCase() });
    facadeSign(x.role.toUpperCase(), { x: bx - s.side * 7.07, y: 3.4, z: bz, side: s.side, width: 12, height: 1.2, color: '#d2fff1' });
    // studio awning
    const awn = new THREE.Mesh(new THREE.BoxGeometry(2, 0.25, 12), glowMat(d.color, 0.9));
    awn.position.set(bx - s.side * 8, 4.6, bz);
    scene.add(awn);
    makePickable(b, { district: 'experience' });
    makePickable(sign, { district: 'experience' });
  });
  anchors.push({ z, label: d.name, open: () => openSection('experience') });
}

function buildContact() {
  const d = districtById('contact');
  const z = d.z;
  reserve(-1, z + 30, z - 40);
  reserve(1, z + 30, z - 40);
  roadText('PARK HERE', z + 7, { width: 7, height: 2.2, color: '#ffd9a0', opacity: 0.8 });
  // parking bay
  for (const s of [-1, 1]) {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 8), MAT.paint);
    line.rotation.x = -Math.PI / 2;
    line.position.set(-LANE + s * 1.9, 0.015, z + 1);
    scene.add(line);
  }

  // garage shell with an open, lit door
  const gz = z - 18;
  const g = new THREE.Group();
  const wallMat = MAT.dark;
  const left = new THREE.Mesh(new THREE.BoxGeometry(12, 12, 24), wallMat);
  left.position.set(-12, 6, gz);
  const right = left.clone();
  right.position.x = 12;
  const top = new THREE.Mesh(new THREE.BoxGeometry(36, 4, 24), wallMat);
  top.position.set(0, 14, gz);
  const back = new THREE.Mesh(new THREE.BoxGeometry(12, 12, 1), wallMat);
  back.position.set(0, 6, gz - 11.5);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(12, 24), new THREE.MeshStandardMaterial({ color: '#3a3226', roughness: 0.6 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0.03, gz);
  g.add(left, right, top, back, floor);
  const inner = new THREE.PointLight('#ffcf8a', 260, 40, 1.4);
  inner.position.set(0, 9, gz - 2);
  g.add(inner);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(10, 0.15, 0.3), glowMat('#ffe3b0', 2.4));
  strip.position.set(0, 11.6, gz + 6);
  g.add(strip);
  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.4, 0.4), glowMat(d.color, 2));
  doorFrame.position.set(0, 12, gz + 12.2);
  g.add(doorFrame);
  scene.add(g);
  const neon = signMesh(signTexture('CONTACT GARAGE', { color: d.color, w: 1536, h: 300, sub: P.contact.email.toUpperCase(), subColor: '#ffe7c4', blur: 30 }), 26, 5.1);
  neon.position.set(0, 14, gz + 12.1);
  scene.add(neon);
  const rooftop = signMesh(signTexture(P.contact.heading.replace(/[.’]/g, (m) => (m === '’' ? "'" : '')).toUpperCase(), { color: COLORS.signal, w: 2048, h: 220, blur: 26 }), 32, 3.4);
  rooftop.position.set(0, 19.4, gz + 6);
  scene.add(rooftop);
  makePickable(neon, { district: 'contact' });
  makePickable(top, { district: 'contact' });
  const wallSigns = [
    P.contact.github && ['GITHUB', P.contact.github.replace('https://', '').toUpperCase(), -12],
    P.contact.linkedin && ['LINKEDIN', 'CONNECT WITH ME', 12],
  ].filter(Boolean);
  for (const [t, sub, x] of wallSigns) {
    const ws = signMesh(signTexture(t, { color: d.color, sub, subColor: '#ffe7c4', w: 1024, h: 340, blur: 20 }), 9, 3);
    ws.position.set(x, 6.5, gz + 12.05);
    scene.add(ws);
    makePickable(ws, { district: 'contact' });
  }
  anchors.push({ z, label: d.name, open: () => openSection('contact') });
}

/* ------------------------------------------------------------------ */
/* Hero car                                                            */
/* ------------------------------------------------------------------ */
const car = {
  x: -LANE, z: 0, yaw: 0, speed: 0, steer: 0, vx: 0, vz: 0, slip: 0,
  boost: 1, boosting: false, accel: 0, braking: 0, gear: 'N', rpm: 0.1, pop: 0,
};
let hero;
let carGroup;

let headBeams = [];
function buildCar(envMap) {
  hero = buildSportsCar({ envMap, aniso: MAX_ANISO });
  carGroup = hero.group;
  // 7. volumetric headlight beams cutting through the night air
  const beamGeo = new THREE.ConeGeometry(2.4, 22, 24, 1, true);
  beamGeo.translate(0, -11, 0);
  beamGeo.rotateX(-Math.PI / 2); // apex at the lamp, opening forward (-Z)
  const beamMat = volumetricMaterial({ color: '#dceaff', intensity: 0.32, dust: 1 });
  headBeams = [-0.58, 0.58].map((x) => {
    const b = new THREE.Mesh(beamGeo, beamMat);
    b.position.set(x, 0.62, -2.25);
    b.rotation.x = 0.05;
    b.visible = false;
    carGroup.add(b);
    return b;
  });
  carGroup.traverse((o) => {
    if (!o.isMesh) return;
    const t = o.material?.transparent || o.material?.isShaderMaterial;
    o.castShadow = !t;
    o.receiveShadow = !t;
    if (t && Math.abs(o.rotation.x + Math.PI / 2) < 0.01) o.layers.set(REFLECTION_LAYER_HIDE); // ground decals
  });
  scene.add(carGroup);
}

function setHeadlights(on, flicker = false) {
  const apply = (v) => {
    hero.setLights(v);
    headBeams.forEach((b) => (b.visible = v));
  };
  if (on && flicker && !reducedMotion) [1, 0, 1, 0, 1].forEach((v, i) => setTimeout(() => apply(!!v), i * 90));
  else apply(on);
}

// After the world is built: shadows for every solid PBR object, reflections on the road.
function finishWorld() {
  scene.traverse((o) => {
    if (!(o.isMesh || o.isInstancedMesh) || o.layers.mask === 1 << REFLECTION_LAYER_HIDE) return;
    const mat = o.material;
    if (!mat || Array.isArray(mat) || !mat.isMeshStandardMaterial || mat.transparent) return;
    if (o.geometry?.type === 'PlaneGeometry' || o.geometry?.type === 'CircleGeometry') {
      o.receiveShadow = true;
      return;
    }
    o.castShadow = true;
    o.receiveShadow = true;
  });
  addPlanarReflection(MAT.wetRoad, reflection);
  addPlanarReflection(MAT.wetRoadCross, reflection);
  mist = createMist(scene, { z0: ROAD_Z0, z1: ROAD_Z1 - 40 });
}

// Capture the lit city around the start line into an environment map for reflections.
function buildEnvironment() {
  const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType });
  const cc = new THREE.CubeCamera(0.5, 700, rt);
  cc.position.set(-3.5, 2.2, -14);
  scene.add(cc);
  cc.update(renderer, scene);
  scene.remove(cc);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromCubemap(rt.texture).texture;
  pm.dispose();
  rt.dispose();
  for (const m of [MAT.wetRoad, MAT.wetRoadCross]) {
    m.envMap = env;
    m.needsUpdate = true;
  }
  scene.environment = env; // facades, metal and glass pick up the city's light
  return env;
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
/* Main character                                                      */
/* ------------------------------------------------------------------ */
let character;
let legs = [];
let walking = false;
function buildCharacter() {
  const g = new THREE.Group();
  const navy = new THREE.MeshStandardMaterial({ color: '#1e2a46', roughness: 0.7 });
  const trousers = new THREE.MeshStandardMaterial({ color: '#23262e', roughness: 0.8 });
  const shirt = new THREE.MeshStandardMaterial({ color: '#f1f3f8', roughness: 0.6 });
  const skin = new THREE.MeshStandardMaterial({ color: '#b97c55', roughness: 0.7 });
  const hair = new THREE.MeshStandardMaterial({ color: '#0e0e10', roughness: 0.9 });
  const shoes = new THREE.MeshStandardMaterial({ color: '#0b0b0d', roughness: 0.5 });
  const frames = new THREE.MeshStandardMaterial({ color: '#2a2a2a', metalness: 0.6, roughness: 0.3 });

  legs = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group();
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.86, 0.24), trousers);
    l.position.y = -0.43;
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.34), shoes);
    shoe.position.set(0, -0.86, 0.05);
    leg.add(l, shoe);
    leg.position.set(s * 0.13, 0.92, 0);
    g.add(leg);
    legs.push(leg);
  }
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.68, 0.3), navy);
  torso.position.y = 1.27;
  const shirtV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.02), shirt);
  shirtV.position.set(0, 1.36, 0.16);
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.2), shirt);
  collar.position.set(0, 1.62, 0.04);
  // crossed arms, like the portrait
  const upper = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.18), navy);
  const upperL = upper.clone();
  upper.position.set(-0.36, 1.38, 0.02);
  upperL.position.set(0.36, 1.38, 0.02);
  const fore = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.15, 0.16), navy);
  fore.position.set(0, 1.18, 0.2);
  const fore2 = fore.clone();
  fore2.position.set(0, 1.26, 0.24);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.1, 8), skin);
  neck.position.y = 1.66;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12), skin);
  head.scale.set(1, 1.18, 1.05);
  head.position.y = 1.85;
  const hairM = new THREE.Mesh(new THREE.SphereGeometry(0.162, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), hair);
  hairM.scale.set(1, 0.8, 1.08);
  hairM.position.set(0, 1.9, -0.01);
  const glasses = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.02), frames);
  glasses.position.set(0, 1.87, 0.15);
  g.add(torso, shirtV, collar, upper, upperL, fore, fore2, neck, head, hairM, glasses);
  g.traverse((o) => o.isMesh && (o.castShadow = true));
  g.position.set(-6.4, 0.25, 0.4);
  character = g;
  scene.add(g);
  animated.push((t) => {
    if (!character.visible) return;
    torso.scale.y = 1 + Math.sin(t * 2) * 0.008;
    if (walking) {
      legs[0].rotation.x = Math.sin(t * 9) * 0.45;
      legs[1].rotation.x = -Math.sin(t * 9) * 0.45;
    } else {
      legs.forEach((l) => (l.rotation.x *= 0.8));
    }
  });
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

const shots = {
  start: (z) => ({ pos: [-12.5, 3, z + 9], look: [-3.5, 1.8, z - 4] }),
  education: (z) => ({ pos: [4, 6, z + 22], look: [-20, 8, z - 2] }),
  skills: (z) => ({ pos: [8, 5, z + 24], look: [-15, 13, z + 12] }),
  projects: (z) => ({ pos: [5, 7, z + 42], look: [-8, 9, z + 12] }),
  certificates: (z) => ({ pos: [6, 5, z + 30], look: [-14, 5, z + 6] }),
  experience: (z) => ({ pos: [3, 5, z + 27], look: [-14, 13, z + 4] }),
  contact: (z) => ({ pos: [-4.5, 3.6, z + 13], look: [0, 8, z - 14] }),
};

// Low chase camera that pulls back with speed and boost.
function followTarget() {
  const fx = -Math.sin(car.yaw);
  const fz = -Math.cos(car.yaw);
  const sp = Math.abs(car.speed);
  const back = 7.4 + sp * 0.05 + (car.boosting ? 1.4 : 0);
  cam.pos.set(car.x - fx * back, 2.45 + sp * 0.012, car.z - fz * back);
  cam.look.set(car.x + fx * 6, 1.15, car.z + fz * 6);
}
let shake = 0;

/* ------------------------------------------------------------------ */
/* UI state                                                            */
/* ------------------------------------------------------------------ */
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
function startExperience({ skip = false } = {}) {
  audio.start(ui.soundOn.checked);
  ui.btnSound.setAttribute('aria-pressed', String(!audio.muted));
  ui.btnSound.setAttribute('aria-label', audio.muted ? 'Sound off' : 'Sound on');
  ui.loader.classList.add('fade');
  setTimeout(() => (ui.loader.hidden = true), 800);
  if (skip || reducedMotion) endIntro();
  else playIntro();
}

function playIntro() {
  mode = 'intro';
  document.body.classList.add('cinematic');
  ui.skip.hidden = false;
  cam.stiffness = Infinity;
  cam.pos.set(40, 190, 170);
  cam.look.set(0, 0, -280);
  const tl = gsap.timeline({ onComplete: endIntro });
  // 5. the city wakes: windows then streetlights switch on during the aerial reveal
  // Start already readable (never a black screen): some windows lit, thin haze and extra exposure
  // for the high aerial view, easing back to street-level values on the way down.
  const wake = { w: 0.35, lamps: 0.25 };
  const applyAerial = (k) => {
    scene.fog.density = STREET_FOG * (1 - 0.62 * k);
    renderer.toneMappingExposure = STREET_EXPOSURE * (1 + 1.1 * k);
  };
  const mood = { k: 1 };
  GFX.uWake.value = wake.w;
  setLampWake(wake.lamps);
  applyAerial(1);
  tl.to(wake, { w: 1, duration: 3, ease: 'power1.inOut', onUpdate: () => (GFX.uWake.value = wake.w) }, 0.2)
    .to(wake, { lamps: 1, duration: 2.4, ease: 'none', onUpdate: () => setLampWake(wake.lamps) }, 0.3)
    .to(mood, { k: 0, duration: 3.4, ease: 'sine.inOut', onUpdate: () => applyAerial(mood.k) }, 5.2);
  const titleMain = ui.cineTitle.querySelector('.cine-title-main');
  const rules = ui.cineTitle.querySelectorAll('.ct-rule');
  const eyebrow = ui.cineTitle.querySelector('.ct-eyebrow');
  const sub = ui.cineTitle.querySelector('.ct-sub');
  // 01 City reveal with the title card
  tl.to(cam.pos, { x: 3, y: 46, z: 60, duration: 6.2, ease: 'power2.inOut' }, 0)
    .to(cam.look, { x: -6, y: 4, z: -40, duration: 6.2, ease: 'power2.inOut' }, 0)
    .set(ui.cineTitle, { opacity: 1 }, 0.8)
    .fromTo(rules, { scaleX: 0 }, { scaleX: 1, duration: 0.9, ease: 'power3.out', stagger: 0.1 }, 0.8)
    .fromTo(eyebrow, { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.6, ease: 'power2.out' }, 1.0)
    .fromTo(titleMain, { clipPath: 'inset(0% 100% 0% 0%)', x: -40 }, { clipPath: 'inset(0% 0% 0% 0%)', x: 0, duration: 1.1, ease: 'power4.out' }, 1.15)
    .fromTo(sub, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.6 }, 1.7)
    .to(ui.cineTitle, { opacity: 0, duration: 0.7, ease: 'power2.in' }, 4.9)
    // 02 Character reveal beside the hero car
    .to(cam.pos, { x: -12.8, y: 2.3, z: 7.6, duration: 3.2, ease: 'power2.inOut' }, 5.8)
    .to(cam.look, { x: -5.4, y: 1.45, z: 0, duration: 3.2, ease: 'power2.inOut' }, 5.8)
    .fromTo(ui.lowerThird, { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: 0.8, ease: 'power2.out' }, 8.2)
    .to(ui.lowerThird, { opacity: 0, x: -20, duration: 0.6 }, 11.6)
    // 03 Walk to the car, ignition
    .add(() => {
      walking = true;
      gsap.to(character.rotation, { y: Math.PI / 2, duration: 0.4 });
    }, 11.8)
    .to(character.position, { x: -4.7, z: 0.6, duration: 1.3, ease: 'sine.inOut' }, 12)
    .add(() => {
      walking = false;
      character.visible = false;
      setHeadlights(true, true);
      audio.engine(true);
      car.pop = 1;
      shake = 0.6;
    }, 13.4)
    .to(cam.pos, { x: -LANE - 2.2, y: 1.1, z: 6.2, duration: 1.6, ease: 'power2.inOut' }, 13.0)
    .to(cam.look, { x: -LANE, y: 0.7, z: 0, duration: 1.6, ease: 'power2.inOut' }, 13.0)
    .to(cam.pos, { x: -LANE, y: 2.5, z: 7.6, duration: 1.8, ease: 'power2.inOut' }, 14.8)
    .to(cam.look, { x: -LANE, y: 1.15, z: -6, duration: 1.8, ease: 'power2.inOut' }, 14.8)
    .fromTo(ui.cue, { opacity: 0 }, { opacity: 1, duration: 0.5 }, 15.2)
    .to(ui.cue, { opacity: 0, duration: 0.6 }, 17.0);
  introTl = tl;
}

function endIntro() {
  introTl?.kill();
  introTl = null;
  GFX.uWake.value = 1;
  setLampWake(1);
  scene.fog.density = STREET_FOG;
  renderer.toneMappingExposure = STREET_EXPOSURE;
  cut = true;
  gsap.set([ui.cineTitle, ui.lowerThird, ui.cue], { opacity: 0 });
  ui.loader.hidden = true;
  document.body.classList.remove('cinematic');
  ui.skip.hidden = true;
  walking = false;
  character.visible = false;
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
      setQuality(quality === 'high' ? 'low' : 'high');
      toast(quality === 'high' ? 'High graphics' : 'Low graphics (faster)', 1400);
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
  renderer.setSize(innerWidth, innerHeight);
  post?.setSize(innerWidth, innerHeight);
  reflection.setSize(innerWidth, innerHeight);
  document.body.classList.toggle('narrow', isNarrow());
}
addEventListener('resize', onResize);

/* ------------------------------------------------------------------ */
/* Loop                                                                */
/* ------------------------------------------------------------------ */
let lastT = performance.now();
let viewShift = 0;
let elapsed = 0;
const prevPos = new THREE.Vector2();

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

  // tyre smoke while drifting or braking hard
  if (smoke && quality === 'high') {
    const sliding = Math.abs(vS) > 2.6 && Math.abs(vF) > 6;
    const hardBrake = car.braking && vF > 18;
    if (sliding || hardBrake) {
      const amt = Math.min(1.4, (Math.abs(vS) + (hardBrake ? 4 : 0)) / 6);
      for (const s of [-1, 1]) {
        smoke.emit(car.x + rx * s * 0.9 - fx * 1.42, 0.25, car.z + rz * s * 0.9 - fz * 1.42, car.vx * 0.2, car.vz * 0.2, amt);
      }
    }
  }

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
  const dt = Math.min((now - lastT) / 1000, 0.05);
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

  carGroup.position.set(car.x, 0, car.z);
  carGroup.rotation.y = car.yaw;
  car.pop = Math.max(0, car.pop - dt * 1.8);
  hero.update(dt, {
    speed: car.speed, steer: car.steer, accel: car.accel, braking: car.braking,
    boost: Math.max(car.boosting ? 1 : 0, car.pop),
  });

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
  // camera shake: impacts, ignition, boost rumble and high speed
  const sp = Math.abs(car.speed);
  shake = Math.max(0, shake - dt * 1.6);
  const amp = reducedMotion ? 0 : shake * 0.12 + (car.boosting ? 0.035 : 0) + Math.min(sp / 74, 1) * 0.012;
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
  const targetFov = 58 + (driving && !cam.shot ? Math.min(sp * 0.2, 13) + (car.boosting ? 7 : 0) : 0);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov += (targetFov - camera.fov) * damp(3, dt);
    camera.updateProjectionMatrix();
  }

  for (const fn of animated) fn(elapsed, dt);
  GFX.uTime.value = elapsed;
  traffic?.update(dt, car);
  smoke?.update(dt);

  // HUD
  if (driving) {
    const accent = D[currentDistrict ?? 0]?.color || '#ffb020';
    speedo?.draw({ kmh: sp * 3.6, rpm: car.rpm, gear: car.gear, boost: car.boost, accent, boosting: car.boosting });
    if ((frameNo++ & 1) === 0) minimap?.draw({ x: car.x, z: car.z, yaw: car.yaw, current: currentDistrict ?? -1, accent });
    const lines = reducedMotion ? 0 : car.boosting ? 1 : sp > 45 && !cam.shot ? 0.45 : 0;
    if (lines !== lastLines) {
      ui.speedlines.style.opacity = String(lines);
      lastLines = lines;
    }
  }

  // shadows: centre the moon's frustum just ahead of the car (or the camera's focus in the intro)
  if (renderer.shadowMap.enabled) {
    if (mode === 'intro' || mode === 'loading') updateShadowFocus(cam.curLook.x, cam.curLook.z);
    else updateShadowFocus(car.x - Math.sin(car.yaw) * 18, car.z - Math.cos(car.yaw) * 18);
    renderer.shadowMap.needsUpdate = true;
  }
  camera.updateMatrixWorld();
  if (reflection.enabled) reflection.update(scene, camera);

  // 9. motion blur: a fixed shutter; reprojection makes it follow real camera motion.
  // Skip it while the panel slides the view, and on camera cuts.
  const jumped = camera.position.distanceToSquared(lastCamPos) > 64;
  lastCamPos.copy(camera.position);
  const sliding = Math.abs(wantShift - viewShift) > 1;
  const blurAmt = reducedMotion || sliding ? 0 : 0.85;
  if (post) post.render(dt, { blur: blurAmt, boost: car.boosting && !reducedMotion ? 1 : 0, cut: cut || jumped });
  else renderer.render(scene, camera);
  cut = false;
  checkFrameHealth();
}
let frameNo = 0;
let cut = false;
const lastCamPos = new THREE.Vector3();
let lastLines = 0;

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
async function loadFonts() {
  if (!document.fonts?.load) return;
  const faces = [`900 64px "Big Shoulders Display"`, `800 64px "Big Shoulders Display"`, `600 32px "Saira Condensed"`, `800 32px "Saira Condensed"`, `italic 800 32px "Saira"`, `600 32px "IBM Plex Sans"`];
  await Promise.race([Promise.all(faces.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 3000))]);
}

let traffic = null;
let smoke = null;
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
  setProgress(0.08, 'Loading signage fonts…');
  await loadFonts();
  setProgress(0.2, 'Paving the roads…');
  await tick();
  buildSky();
  buildLights();
  buildGround();
  buildStreetlights();
  setProgress(0.35, 'Raising the districts…');
  await tick();
  buildStart();
  buildEducation();
  buildSkills();
  setProgress(0.55, 'Lighting the boulevard…');
  await tick();
  buildProjects();
  buildCertificates();
  buildExperience();
  buildContact();
  setProgress(0.72, 'Filling in the skyline…');
  await tick();
  buildFiller();
  setProgress(0.8, 'Capturing reflections…');
  await tick();
  const env = buildEnvironment();
  buildCar(env);
  buildCharacter();
  finishWorld();
  traffic = createTraffic(scene, CROSS_STREETS);
  smoke = createSmoke(scene);
  character.rotation.y = -0.75;
  setProgress(0.86, 'Warming up the engine…');
  await tick();
  setQuality(quality);
  updateShadowFocus(0, -20);
  speedo = createSpeedo($('#speedo'), 210);
  minimap = createMinimap($('#minimap'), { districts: D, crossStreets: CROSS_STREETS, roadZ0: ROAD_Z0, roadZ1: ROAD_Z1 }, 170);
  banner = createBanner($('#banner'));
  renderer.compile(scene, camera);
  buildRoute();
  onResize();
  carGroup.position.set(car.x, 0, car.z);
  prevPos.set(car.x, car.z);
  requestAnimationFrame((t) => {
    lastT = t;
    frame(t);
  });
  setProgress(1, 'The city is ready.');
  ui.loaderActions.hidden = false;
  ui.soundCheck.hidden = false;
  ui.loader.querySelector('[data-action="enter"]').focus();
  startTips();
  loadImageScreens(); // certificates and screenshots stream in after the city is up

  window.__pkReady = true;
  if (window.__pkNo3D) {
    // The classic fallback opened while we were still loading; let people come back.
    window.__pkNo3D = false;
    document.querySelectorAll('[data-action="close-classic"], .loader-actions [data-action]').forEach((b) => (b.hidden = false));
    progressLabel.textContent = 'The city is ready.';
  }
  window.PK = { car, cam, renderer, scene, moon, GFX, reflection, setLampWake, health, get gfxStage() { return gfxStage; }, get post() { return post; }, goTo, enterFree, enterTour, endIntro, get mode() { return mode; }, get intro() { return introTl; } };
}

boot().catch((err) => {
  console.error(err);
  window.PKFallback?.('Something went wrong while building the city, so here is the classic portfolio.');
});
