// Rendering techniques for PK City:
//   procedural facades (PBR texture sets mapped in world space), GPU-instanced city building,
//   emissive window "wake", planar road reflections, volumetric light shaders, and a film LUT.
import * as THREE from 'three';

/** Uniforms shared by every patched material. */
export const GFX = { uWake: { value: 1 }, uTime: { value: 0 } };

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function tex(c, { srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

// Height field (0..1 per pixel) → tangent-space normal map.
function heightToNormal(height, w, h, strength = 2.5) {
  const [c, g] = canvas(w, h);
  const img = g.createImageData(w, h);
  const at = (x, y) => height[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * w + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = (1 / len) * 0.5 * 255 + 127;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/* ------------------------------------------------------------------ */
/* 1 + 2. Procedural facades with full PBR texture sets               */
/* ------------------------------------------------------------------ */
// Each atlas is one 16 m x 14 m tile: 4 bays x 4 floors.
const STYLES = {
  glass: { wall: [26, 34, 50], frame: [70, 80, 98], glass: [10, 18, 32], winW: 0.92, winH: 0.84, mullions: 2, lights: ['#bfe6ff', '#e6f4ff', '#9fd0ff', '#fff1cf', '#d9ecff'] },
  office: { wall: [44, 47, 56], frame: [92, 96, 106], glass: [14, 20, 32], winW: 0.8, winH: 0.52, mullions: 1, lights: ['#ffcf8a', '#fff1cf', '#bfe6ff', '#e6f4ff', '#ffd9a0'] },
  concrete: { wall: [64, 62, 60], frame: [98, 96, 92], glass: [16, 20, 28], winW: 0.44, winH: 0.5, mullions: 0, lights: ['#ffcf8a', '#ffd9a0', '#ffb860', '#fff1cf'] },
  brick: { wall: [104, 46, 34], frame: [168, 156, 140], glass: [18, 18, 24], winW: 0.42, winH: 0.56, mullions: 1, brick: true, lights: ['#ffcf8a', '#ffd9a0', '#ffb860', '#fff1cf'] },
  shop: { wall: [30, 30, 36], frame: [120, 124, 134], glass: [10, 14, 22], winW: 0.9, winH: 0.66, mullions: 1, shop: true, lights: ['#fff1cf', '#ffd9a0', '#bfe6ff', '#ff9ec7', '#9effd8'] },
};
const atlasCache = new Map();

function buildAtlas(name) {
  if (atlasCache.has(name)) return atlasCache.get(name);
  const s = STYLES[name];
  const r = mulberry32(name.length * 997 + name.charCodeAt(0));
  const N = 512;
  const floors = s.shop ? 1 : 4;
  const bays = 4;
  const bw = N / bays;
  const fh = N / floors;
  const [cA, A] = canvas(N, N); // albedo
  const [cE, E] = canvas(N, N); // emissive (every window lit; the shader decides which are on)
  const [cO, O] = canvas(N, N); // R unused, G roughness, B metalness
  const height = new Float32Array(N * N);
  const rgb = (c, k = 1) => `rgb(${c.map((v) => Math.min(255, v * k) | 0).join(',')})`;
  const fillH = (x0, y0, w, h, v) => {
    for (let y = Math.max(0, y0 | 0); y < Math.min(N, (y0 + h) | 0); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(N, (x0 + w) | 0); x++) height[y * N + x] = v;
  };

  // wall
  A.fillStyle = rgb(s.wall);
  A.fillRect(0, 0, N, N);
  O.fillStyle = 'rgb(255,220,0)';
  O.fillRect(0, 0, N, N);
  E.fillStyle = '#000';
  E.fillRect(0, 0, N, N);
  for (let i = 0; i < N * N; i++) height[i] = 0.5 + (r() - 0.5) * 0.04;
  for (let i = 0; i < 2600; i++) {
    const k = 0.85 + r() * 0.3;
    A.fillStyle = rgb(s.wall, k);
    A.fillRect(r() * N, r() * N, 1 + r() * 3, 1 + r() * 3);
  }
  if (s.brick) {
    const bh = 10;
    for (let y = 0; y < N; y += bh) {
      const off = (y / bh) % 2 ? 0 : 14;
      A.fillStyle = rgb(s.wall, 0.62);
      A.fillRect(0, y, N, 2);
      fillH(0, y, N, 2, 0.38);
      for (let x = -off; x < N; x += 28) {
        A.fillRect(x, y, 2, bh);
        fillH(x, y, 2, bh, 0.38);
        A.fillStyle = rgb(s.wall, 0.9 + r() * 0.2);
        A.fillRect(x + 2, y + 2, 26, bh - 2);
        A.fillStyle = rgb(s.wall, 0.62);
      }
    }
  }
  // floor slabs / spandrels
  for (let f = 0; f < floors; f++) {
    const y = f * fh;
    A.fillStyle = rgb(s.wall, 1.18);
    A.fillRect(0, y + fh - 8, N, 8);
    fillH(0, y + fh - 8, N, 8, 0.62);
  }
  if (s.shop) {
    // signage band above the shopfronts
    A.fillStyle = rgb(s.wall, 0.7);
    A.fillRect(0, 0, N, fh * 0.16);
    for (let b = 0; b < bays; b++) {
      E.fillStyle = s.lights[Math.floor(r() * s.lights.length)];
      E.globalAlpha = 0.9;
      E.fillRect(b * bw + bw * 0.14, fh * 0.04, bw * 0.72, fh * 0.07);
      E.globalAlpha = 1;
    }
  }
  // windows
  for (let f = 0; f < floors; f++) {
    for (let b = 0; b < bays; b++) {
      const ww = bw * s.winW;
      const wh = fh * s.winH;
      const x = b * bw + (bw - ww) / 2;
      const y = f * fh + (fh - wh) / 2 - (s.shop ? -fh * 0.08 : fh * 0.04);
      const fr = 5;
      // frame
      A.fillStyle = rgb(s.frame);
      A.fillRect(x - fr, y - fr, ww + fr * 2, wh + fr * 2);
      O.fillStyle = 'rgb(255,110,160)';
      O.fillRect(x - fr, y - fr, ww + fr * 2, wh + fr * 2);
      fillH(x - fr, y - fr, ww + fr * 2, wh + fr * 2, 0.72);
      // sill
      A.fillStyle = rgb(s.frame, 1.15);
      A.fillRect(x - fr - 3, y + wh + fr, ww + fr * 2 + 6, 4);
      fillH(x - fr - 3, y + wh + fr, ww + fr * 2 + 6, 4, 0.8);
      // glass with a sky reflection gradient
      const gg = A.createLinearGradient(0, y, 0, y + wh);
      gg.addColorStop(0, rgb(s.glass, 1.8));
      gg.addColorStop(1, rgb(s.glass, 0.8));
      A.fillStyle = gg;
      A.fillRect(x, y, ww, wh);
      O.fillStyle = 'rgb(255,18,40)';
      O.fillRect(x, y, ww, wh);
      fillH(x, y, ww, wh, 0.25);
      // mullions
      for (let m = 1; m <= s.mullions; m++) {
        const mx = x + (ww * m) / (s.mullions + 1);
        A.fillStyle = rgb(s.frame, 0.9);
        A.fillRect(mx - 2, y, 4, wh);
        O.fillStyle = 'rgb(255,110,160)';
        O.fillRect(mx - 2, y, 4, wh);
        fillH(mx - 2, y, 4, wh, 0.6);
      }
      // interior light: ceiling-bright gradient, blinds or furniture silhouettes
      const col = s.lights[Math.floor(r() * s.lights.length)];
      const k = 0.45 + r() * 0.55;
      const ig = E.createLinearGradient(0, y, 0, y + wh);
      ig.addColorStop(0, col);
      ig.addColorStop(1, 'rgba(0,0,0,0.85)');
      E.globalAlpha = k;
      E.fillStyle = ig;
      E.fillRect(x, y, ww, wh);
      E.globalAlpha = 1;
      E.fillStyle = 'rgba(0,0,0,0.55)';
      const kind = r();
      if (kind < 0.3) {
        for (let by = y + 3; by < y + wh * (0.3 + r() * 0.6); by += 5) E.fillRect(x, by, ww, 2);
      } else if (kind < 0.6) {
        E.fillRect(x + ww * r() * 0.6, y + wh * 0.55, ww * (0.15 + r() * 0.25), wh * 0.45);
      }
      for (let m = 1; m <= s.mullions; m++) E.fillRect(x + (ww * m) / (s.mullions + 1) - 2, y, 4, wh);
    }
  }
  // keep pixel (0,0) plain wall: roofs sample it
  A.fillStyle = rgb(s.wall, 0.8);
  A.fillRect(0, N - 6, 6, 6);
  E.fillStyle = '#000';
  E.fillRect(0, N - 6, 6, 6);
  const set = { map: tex(cA), emissiveMap: tex(cE), orm: tex(cO, { srgb: false }), normalMap: tex(heightToNormal(height, N, N, 3), { srgb: false }), cells: [bays, floors] };
  atlasCache.set(name, set);
  return set;
}

// Re-route a standard material's texture lookups to world-space facade coordinates,
// so every box (instanced, merged or single) gets correctly sized windows, and decide
// per window whether its light is on (density x wake).
function patchFacade(mat, { tile, cells, density }) {
  const swap = (chunk) => THREE.ShaderChunk[chunk].replace(/v(Map|EmissiveMap|RoughnessMap|MetalnessMap|NormalMap)Uv/g, 'vFacadeUv');
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWake = GFX.uWake;
    sh.uniforms.uTime = GFX.uTime;
    sh.uniforms.uDensity = { value: density };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFacadeUv;\nvarying float vRoof;\nvarying float vSeed;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        {
          mat4 fm = modelMatrix;
          #ifdef USE_INSTANCING
            fm = modelMatrix * instanceMatrix;
          #endif
          vec4 fw = fm * vec4(position, 1.0);
          vec3 fn = normalize(mat3(fm) * normal);
          vec3 fo = (fm * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vSeed = fract(sin(dot(floor(fo.xz), vec2(12.9898, 78.233))) * 43758.5453);
          vRoof = step(0.6, abs(fn.y));
          vec2 st = abs(fn.x) > 0.5 ? vec2(fw.z * sign(fn.x), fw.y) : vec2(-fw.x * sign(fn.z), fw.y);
          vFacadeUv = st / vec2(${tile[0].toFixed(2)}, ${tile[1].toFixed(2)});
          vFacadeUv.x += floor(vSeed * 4.0) * 0.25;
          if (vRoof > 0.5) vFacadeUv = vec2(0.004, 0.004);
        }`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFacadeUv;\nvarying float vRoof;\nvarying float vSeed;\nuniform float uWake;\nuniform float uTime;\nuniform float uDensity;')
      .replace('#include <map_fragment>', swap('map_fragment'))
      .replace('#include <roughnessmap_fragment>', swap('roughnessmap_fragment'))
      .replace('#include <metalnessmap_fragment>', swap('metalnessmap_fragment'))
      .replace('#include <normal_fragment_begin>', swap('normal_fragment_begin'))
      .replace('#include <normal_fragment_maps>', swap('normal_fragment_maps'))
      .replace(
        '#include <emissivemap_fragment>',
        `${swap('emissivemap_fragment')}
        {
          vec2 cell = floor(vFacadeUv * vec2(${cells[0].toFixed(1)}, ${cells[1].toFixed(1)}));
          float h = fract(sin(dot(cell + vSeed * 17.0, vec2(127.1, 311.7))) * 43758.5453);
          float on = step(h, uDensity * uWake);
          float tv = step(0.975, h) * step(h, uDensity * uWake + 0.03) * (0.55 + 0.45 * sin(uTime * 9.0 + h * 80.0));
          totalEmissiveRadiance *= max(on, tv) * (1.0 - vRoof);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `facade-${tile.join('x')}-${cells.join('x')}-${density}`;
  return mat;
}

/**
 * A physically based facade: albedo, emissive windows, roughness/metalness and normal maps,
 * all generated on canvas, mapped in world space.
 */
export function facadeMaterial(style, { tint = '#ffffff', density = 0.5, emissive = 1.15, envMapIntensity = 0.9 } = {}) {
  const a = buildAtlas(style);
  const mat = new THREE.MeshStandardMaterial({
    color: tint,
    map: a.map,
    emissive: '#ffffff',
    emissiveMap: a.emissiveMap,
    emissiveIntensity: emissive,
    roughness: 1,
    metalness: 1,
    roughnessMap: a.orm,
    metalnessMap: a.orm,
    normalMap: a.normalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    envMapIntensity,
  });
  const tile = style === 'shop' ? [16, 4.4] : [16, 14];
  return patchFacade(mat, { tile, cells: a.cells, density });
}

/** Concrete/stone PBR set for ledges, sidewalks and plinths (tiled in UV space). */
export function concreteMaterial({ color = '#4a4f5c', repeat = [1, 1], tiles = false, roughness = 0.9 } = {}) {
  const key = `concrete-${tiles}`;
  let set = atlasCache.get(key);
  if (!set) {
    const N = 256;
    const r = mulberry32(tiles ? 9 : 5);
    const [cA, A] = canvas(N, N);
    const height = new Float32Array(N * N);
    const img = A.createImageData(N, N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const n = (r() - 0.5) * 0.18;
        let hgt = 0.5 + n * 0.3;
        let v = 0.82 + n;
        if (tiles && (x % 64 < 2 || y % 64 < 2)) {
          v = 0.55;
          hgt = 0.3;
        }
        const i = (y * N + x) * 4;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v * 255;
        img.data[i + 3] = 255;
        height[y * N + x] = hgt;
      }
    }
    A.putImageData(img, 0, 0);
    set = { map: tex(cA), normalMap: tex(heightToNormal(height, N, N, 1.6), { srgb: false }) };
    atlasCache.set(key, set);
  }
  const map = set.map.clone();
  const nrm = set.normalMap.clone();
  for (const t of [map, nrm]) {
    t.repeat.set(...repeat);
    t.needsUpdate = true;
  }
  return new THREE.MeshStandardMaterial({ color, map, normalMap: nrm, roughness, metalness: 0.05, envMapIntensity: 0.4 });
}

/* ------------------------------------------------------------------ */
/* 4. GPU instancing: collect boxes and props, emit one draw per type   */
/* ------------------------------------------------------------------ */
export function createInstancer() {
  const buckets = new Map(); // key -> { geo, mat, items: [{m, c}] }
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const s = new THREE.Vector3();
  const api = {
    add(geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, { color = null, ry = 0, cast = true } = {}) {
      const key = `${geo.uuid}|${mat.uuid}`;
      if (!buckets.has(key)) buckets.set(key, { geo, mat, items: [], cast });
      q.setFromEuler(e.set(0, ry, 0));
      buckets.get(key).items.push({ m: m.compose(v.set(x, y, z), q, s.set(sx, sy, sz)).clone(), c: color });
    },
    box(mat, w, h, d, x, y, z, opts) {
      api.add(unitBox, mat, x, y, z, w, h, d, opts);
    },
    build(scene) {
      const meshes = [];
      for (const b of buckets.values()) {
        const im = new THREE.InstancedMesh(b.geo, b.mat, b.items.length);
        b.items.forEach((it, i) => {
          im.setMatrixAt(i, it.m);
          if (it.c) im.setColorAt(i, it.c);
        });
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
        im.castShadow = b.cast;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        scene.add(im);
        meshes.push(im);
      }
      buckets.clear();
      return meshes;
    },
  };
  return api;
}

/**
 * Procedural building: a lit shop podium, a shaft with setback tiers, ledges at each
 * step, vertical fins on the street face, and rooftop gear (tanks, AC units, masts).
 */
export function proceduralBuilding(I, M, rnd, { x, z, w, d, h, side, style, front }) {
  const face = x - (side * w) / 2; // the face that looks at the road
  let y0 = 0;
  if (front && h > 12 && rnd() < 0.75) {
    const ph = 4.4;
    I.box(M.shop, w + 0.4, ph, d + 0.4, x, ph / 2, z);
    I.box(M.ledge, w + 1.4, 0.3, d + 1.2, x, ph + 0.15, z); // canopy
    y0 = ph + 0.3;
  }
  const tiers = h > 32 && rnd() < 0.65 ? [[1, 0.62], [0.78, 0.84], [0.52, 1]] : h > 18 && rnd() < 0.5 ? [[1, 0.8], [0.8, 1]] : [[1, 1]];
  let base = y0;
  let tw = w;
  let td = d;
  tiers.forEach(([k, top], i) => {
    tw = w * k;
    td = d * k;
    const yTop = Math.max(base + 3, h * top);
    const tx = x + (side * (w - tw)) / 2; // set back away from the street
    I.box(style, tw, yTop - base, td, tx, (base + yTop) / 2, z);
    I.box(M.ledge, tw + 0.5, 0.35, td + 0.5, tx, yTop + 0.17, z);
    if (i === 0 && front && style === M.glass) {
      const fins = Math.floor(td / 4);
      for (let f = 0; f <= fins; f++) I.box(M.metal, 0.22, yTop - base, 0.5, face - side * 0.15, (base + yTop) / 2, z - td / 2 + (f * td) / fins);
    }
    base = yTop + 0.35;
  });
  const roofY = base;
  const rx = x + (side * (w - tw)) / 2;
  if (rnd() < 0.45) {
    const r = 1 + rnd() * 0.8;
    I.add(M.tankGeo, M.metal, rx + (rnd() - 0.5) * tw * 0.4, roofY + 1.4, z + (rnd() - 0.5) * td * 0.4, r, 1, r);
  }
  const units = Math.floor(rnd() * 4);
  for (let i = 0; i < units; i++) {
    const s = 1.2 + rnd() * 1.8;
    I.box(M.dark, s, 0.8 + rnd(), s * 1.3, rx + (rnd() - 0.5) * tw * 0.6, roofY + 0.5, z + (rnd() - 0.5) * td * 0.6);
  }
  if (h > 30 && rnd() < 0.35) I.add(M.mastGeo, M.metal, rx, roofY + 4, z, 1, 1, 1);
  // neon trims on the street face
  if (front && rnd() < 0.45) {
    const c = new THREE.Color(M.neonColors[Math.floor(rnd() * M.neonColors.length)]).multiplyScalar(2.2);
    const hh = tiers.length > 1 ? h * tiers[0][1] : h;
    for (const sgn of [-1, 1]) I.box(M.neon, 0.16, hh - y0, 0.16, face, (y0 + hh) / 2, z + (sgn * d) / 2, { color: c, cast: false });
    if (rnd() < 0.6) I.box(M.neon, 0.18, 0.2, d, face, hh - 0.25, z, { color: c, cast: false });
  }
}

/** Instanced trees, benches, bins, bollards along the sidewalks and parked cars on cross streets. */
export function streetFurniture(I, rnd, { z0, z1, crossStreets, skip }) {
  const trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 2.8, 7);
  trunkGeo.translate(0, 1.4, 0);
  const canopyGeo = new THREE.IcosahedronGeometry(1, 1);
  const benchGeo = new THREE.BoxGeometry(1.8, 0.12, 0.55);
  const binGeo = new THREE.CylinderGeometry(0.28, 0.24, 0.9, 10);
  const bollardGeo = new THREE.CylinderGeometry(0.11, 0.13, 0.9, 8);
  const bodyGeo = new THREE.BoxGeometry(4.2, 0.72, 1.82);
  const cabinGeo = new THREE.BoxGeometry(2.1, 0.55, 1.6);
  const bark = new THREE.MeshStandardMaterial({ color: '#3b2c22', roughness: 0.95 });
  const leaves = new THREE.MeshStandardMaterial({ color: '#1f3a28', roughness: 0.85, flatShading: true });
  const wood = new THREE.MeshStandardMaterial({ color: '#5a4030', roughness: 0.7 });
  const iron = new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.4, metalness: 0.8 });
  const paint = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.1 });
  const darkGlass = new THREE.MeshStandardMaterial({ color: '#07090e', roughness: 0.08, metalness: 0.8 });
  const near = (z) => crossStreets.some((c) => Math.abs(z - c) < 8);
  for (const side of [-1, 1]) {
    for (let z = z0 - 4; z > z1 + 4; z -= 9 + rnd() * 6) {
      if (near(z) || skip(side, z)) continue;
      const x = side * 11.3;
      const kind = rnd();
      if (kind < 0.55) {
        const s = 0.9 + rnd() * 0.4;
        I.add(trunkGeo, bark, x, 0.25, z, s, s, s);
        I.add(canopyGeo, leaves, x, 0.25 + 3.4 * s, z, 1.7 * s, 1.5 * s, 1.7 * s, { ry: rnd() * 6 });
      } else if (kind < 0.75) {
        I.add(benchGeo, wood, side * 10.9, 0.7, z, 1, 1, 1, { ry: Math.PI / 2 });
        I.add(benchGeo, iron, side * 10.9, 0.45, z, 1, 1.6, 0.25, { ry: Math.PI / 2 });
      } else {
        I.add(binGeo, iron, side * 11.2, 0.7, z, 1, 1, 1);
      }
    }
  }
  for (const cz of crossStreets) {
    for (const s of [-1, 1]) for (let i = -3; i <= 3; i++) I.add(bollardGeo, iron, s * 7.4, 0.45, cz + i * 1.6 + 0.5, 1, 1, 1);
    // parked cars along the kerbs of the cross street
    for (const dir of [-1, 1]) {
      for (let x = 16; x < 150; x += 6.5 + rnd() * 9) {
        if (rnd() < 0.35) continue;
        const px = dir * x;
        const pz = cz + (rnd() < 0.5 ? -4.6 : 4.6);
        const col = new THREE.Color().setHSL(rnd(), 0.35 + rnd() * 0.4, 0.15 + rnd() * 0.35);
        I.add(bodyGeo, paint, px, 0.62, pz, 1, 1, 1, { color: col });
        I.add(cabinGeo, darkGlass, px - 0.2, 1.24, pz, 1, 1, 1);
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* 6. Planar reflections: a mirrored camera renders the city into a   */
/*    target that the wet road samples, blurred by its roughness.     */
/* ------------------------------------------------------------------ */
export const REFLECTION_LAYER_HIDE = 1; // objects on this layer are skipped by the mirror camera

export function createPlanarReflection(renderer, { scale = 0.5 } = {}) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const target = new THREE.WebGLRenderTarget(Math.max(2, size.x * scale), Math.max(2, size.y * scale), { type: THREE.HalfFloatType });
  target.texture.generateMipmaps = false;
  const vcam = new THREE.PerspectiveCamera();
  vcam.layers.set(0);
  const textureMatrix = new THREE.Matrix4();
  const uniforms = { tReflection: { value: target.texture }, uReflMatrix: { value: textureMatrix }, uReflStrength: { value: 1 }, uReflTexel: { value: new THREE.Vector2(1 / target.width, 1 / target.height) } };
  const normal = new THREE.Vector3(0, 1, 0);
  const planePoint = new THREE.Vector3();
  const camPos = new THREE.Vector3();
  const rot = new THREE.Matrix4();
  const lookAt = new THREE.Vector3();
  const view = new THREE.Vector3();
  const tgt = new THREE.Vector3();
  const plane = new THREE.Plane();
  const clip = new THREE.Vector4();
  const qv = new THREE.Vector4();
  return {
    target,
    uniforms,
    enabled: true,
    setSize(w, h) {
      const pr = renderer.getPixelRatio();
      target.setSize(Math.max(2, w * pr * scale), Math.max(2, h * pr * scale));
      uniforms.uReflTexel.value.set(1 / target.width, 1 / target.height);
    },
    update(scene, camera) {
      camPos.setFromMatrixPosition(camera.matrixWorld);
      planePoint.set(camPos.x, 0, camPos.z);
      view.subVectors(planePoint, camPos);
      if (view.dot(normal) > 0) return;
      view.reflect(normal).negate().add(planePoint);
      rot.extractRotation(camera.matrixWorld);
      lookAt.set(0, 0, -1).applyMatrix4(rot).add(camPos);
      tgt.subVectors(planePoint, lookAt).reflect(normal).negate().add(planePoint);
      vcam.position.copy(view);
      vcam.up.set(0, 1, 0).applyMatrix4(rot).reflect(normal);
      vcam.lookAt(tgt);
      vcam.far = camera.far;
      vcam.updateMatrixWorld();
      vcam.projectionMatrix.copy(camera.projectionMatrix);
      textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
      textureMatrix.multiply(vcam.projectionMatrix).multiply(vcam.matrixWorldInverse);
      // oblique near plane so nothing under the road leaks into the reflection
      plane.setFromNormalAndCoplanarPoint(normal, planePoint).applyMatrix4(vcam.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = vcam.projectionMatrix.elements;
      qv.x = (Math.sign(clip.x) + p[8]) / p[0];
      qv.y = (Math.sign(clip.y) + p[9]) / p[5];
      qv.z = -1;
      qv.w = (1 + p[10]) / p[14];
      clip.multiplyScalar(2 / clip.dot(qv));
      p[2] = clip.x;
      p[6] = clip.y;
      p[10] = clip.z + 1 - 0.003;
      p[14] = clip.w;
      const prevTarget = renderer.getRenderTarget();
      const prevXr = renderer.xr.enabled;
      renderer.xr.enabled = false;
      renderer.setRenderTarget(target);
      renderer.state.buffers.depth.setMask(true);
      if (renderer.autoClear === false) renderer.clear();
      renderer.render(scene, vcam);
      renderer.xr.enabled = prevXr;
      renderer.setRenderTarget(prevTarget);
    },
  };
}

/** Teach a standard material to add the planar reflection, weighted by wetness and fresnel. */
export function addPlanarReflection(mat, refl) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.(sh, r);
    Object.assign(sh.uniforms, refl.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uReflMatrix;\nvarying vec4 vReflCoord;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvReflCoord = uReflMatrix * modelMatrix * vec4(transformed, 1.0);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tReflection;\nuniform float uReflStrength;\nuniform vec2 uReflTexel;\nvarying vec4 vReflCoord;')
      .replace(
        '#include <opaque_fragment>',
        `{
          vec2 ruv = vReflCoord.xy / max(vReflCoord.w, 0.0001);
          float wet = 1.0 - smoothstep(0.12, 0.62, roughnessFactor);
          ruv += (normal.xy) * 0.015;
          float spread = mix(1.5, 9.0, 1.0 - wet);
          vec3 refl = vec3(0.0);
          refl += texture2D(tReflection, ruv).rgb * 0.3;
          refl += texture2D(tReflection, ruv + vec2(spread, 0.0) * uReflTexel).rgb * 0.175;
          refl += texture2D(tReflection, ruv - vec2(spread, 0.0) * uReflTexel).rgb * 0.175;
          refl += texture2D(tReflection, ruv + vec2(0.0, spread * 2.5) * uReflTexel).rgb * 0.175;
          refl += texture2D(tReflection, ruv - vec2(0.0, spread * 2.5) * uReflTexel).rgb * 0.175;
          float fres = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
          outgoingLight += refl * uReflStrength * mix(0.18, 1.0, fres) * mix(0.25, 1.0, wet);
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'planar-reflection';
  mat.needsUpdate = true;
}

/* ------------------------------------------------------------------ */
/* 7. Volumetric light: soft light cones and drifting ground mist     */
/* ------------------------------------------------------------------ */
const NOISE = `
  float hash3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise3(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

/**
 * Additive light-cone material. Brightest where the cone faces the viewer and near its source;
 * animated dust noise breaks it up. Per-instance colour (instanceColor) scales each cone.
 */
export function volumetricMaterial({ color = '#ffc98a', intensity = 0.5, dust = 1 } = {}) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uIntensity: { value: intensity }, uTime: GFX.uTime, uDust: { value: dust } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vW; varying float vH; varying vec3 vTint;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vTint = vec3(1.0);
        #ifdef USE_INSTANCING_COLOR
          vTint = instanceColor;
        #endif
        vec4 wp = m * vec4(position, 1.0);
        vW = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vV = -mv.xyz;
        vN = normalize(mat3(viewMatrix) * mat3(m) * normal);
        vH = uv.y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uIntensity; uniform float uTime; uniform float uDust;
      varying vec3 vN; varying vec3 vV; varying vec3 vW; varying float vH; varying vec3 vTint;
      ${NOISE}
      void main() {
        float facing = abs(dot(normalize(vN), normalize(vV)));
        float body = pow(clamp(facing, 0.0001, 1.0), 1.8);
        float axial = mix(0.08, 1.0, pow(clamp(vH, 0.0001, 1.0), 1.4));
        float d = noise3(vW * 0.9 + vec3(0.0, -uTime * 0.35, uTime * 0.12));
        float d2 = noise3(vW * 2.7 + vec3(uTime * 0.2, 0.0, 0.0));
        float dust = mix(1.0, 0.55 + 0.6 * d + 0.25 * d2, uDust);
        float nearFade = smoothstep(0.5, 5.0, length(vV));
        float a = body * axial * dust * nearFade * uIntensity;
        gl_FragColor = vec4(uColor * vTint * a, 1.0);
      }`,
  });
}

/** Thin layers of drifting mist hugging the road, faded around the camera and into distance. */
export function createMist(scene, { z0, z1, color = '#7c93c8', opacity = 0.05 } = {}) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: GFX.uTime, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
    vertexShader: `varying vec3 vW; varying float vDist; void main(){ vec4 wp = modelMatrix * vec4(position,1.0); vW = wp.xyz; vec4 mv = viewMatrix * wp; vDist = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColor; uniform float uOpacity; varying vec3 vW; varying float vDist; ${NOISE}
      void main(){
        float n = noise3(vec3(vW.xz * 0.06, uTime * 0.05) + vec3(uTime * 0.03, 0.0, 0.0));
        n = n * 0.7 + noise3(vec3(vW.xz * 0.21, uTime * 0.09)) * 0.3;
        float a = smoothstep(0.35, 0.9, n) * smoothstep(2.0, 14.0, vDist) * (1.0 - smoothstep(120.0, 260.0, vDist));
        gl_FragColor = vec4(uColor * a * uOpacity, 1.0);
      }`,
  });
  const len = z0 - z1;
  const geo = new THREE.PlaneGeometry(90, len, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const meshes = [0.35, 1.1, 2.2].map((y, i) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(i * 3 - 3, y, (z0 + z1) / 2);
    m.layers.set(REFLECTION_LAYER_HIDE);
    m.renderOrder = 2;
    scene.add(m);
    return m;
  });
  return { meshes, material: mat };
}

/* ------------------------------------------------------------------ */
/* 10. Colour grading: a procedural film LUT (teal shadows, warm      */
/*     highlights, filmic contrast) baked into a 3D texture.          */
/* ------------------------------------------------------------------ */
export function filmLUT(size = 32) {
  const data = new Uint8Array(size * size * size * 4);
  const sm = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  let i = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        let c = [r / (size - 1), g / (size - 1), b / (size - 1)];
        // filmic S-curve with a soft shoulder and slightly lifted blacks
        c = c.map((x) => {
          const s = x * x * (3 - 2 * x);
          return 0.018 + (x * 0.45 + s * 0.55) * 0.965;
        });
        const l = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
        const sh = 1 - sm(0, 0.55, l);
        const hi = sm(0.45, 1, l);
        // split tone
        c[0] += -0.018 * sh + 0.045 * hi;
        c[1] += 0.012 * sh + 0.016 * hi;
        c[2] += 0.05 * sh - 0.035 * hi;
        // saturation lift in the mids, a touch less in deep shadow
        const sat = 1.14 - 0.12 * sh;
        c = c.map((x) => l + (x - l) * sat);
        data[i++] = Math.max(0, Math.min(255, c[0] * 255));
        data[i++] = Math.max(0, Math.min(255, c[1] * 255));
        data[i++] = Math.max(0, Math.min(255, c[2] * 255));
        data[i++] = 255;
      }
    }
  }
  const t = new THREE.Data3DTexture(data, size, size, size);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
