// Signs you could build: extruded channel letters with lit faces, steel trusses, LED walls, back-lit boards.
import * as THREE from 'three';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { patchMaterial, U } from './light.js';
import { assetUrl } from './assets.js';

export const DISPLAY = '"Big Shoulders Display", "Arial Narrow", Impact, sans-serif';
export const MONO = '"Saira Condensed", "Arial Narrow", monospace';
export const SANS = '"IBM Plex Sans", system-ui, sans-serif';

let font = null;
export async function loadSignFont() {
  const json = await (await fetch(assetUrl('font.json'))).json();
  font = new FontLoader().parse(json);
}

export function canvasTexture(w, h, draw, { aniso = 8 } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
export function fitFont(g, text, weight, family, maxSize, maxWidth) {
  let size = maxSize;
  g.font = `${weight} ${size}px ${family}`;
  while (g.measureText(text).width > maxWidth && size > 8) {
    size -= 2;
    g.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

/* ---------------- shared materials ---------------- */
const glowCache = new Map();
/** Self-lit colour, in the same units as the rest of the scene (1 = about as bright as lit paper). */
export function glow(color, k = 1) {
  const key = `${color}|${k}`;
  if (!glowCache.has(key)) glowCache.set(key, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) }));
  return glowCache.get(key);
}
const returns = new THREE.MeshStandardMaterial({ color: '#16181c', roughness: 0.45, metalness: 0.7 });
export const steel = new THREE.MeshStandardMaterial({ color: '#33373d', roughness: 0.42, metalness: 0.85 });
export const darkPanel = new THREE.MeshStandardMaterial({ color: '#0f1114', roughness: 0.38, metalness: 0.45 });

const faceCache = new Map();
/** Letter face: acrylic over LEDs, brighter in the middle of each stroke, dimmed until the city wakes. */
function faceMaterial(color, k) {
  const key = `${color}|${k}`;
  if (faceCache.has(key)) return faceCache.get(key);
  const m = patchMaterial(new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) }), 'letter', (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWake;').replace('#include <opaque_fragment>', 'outgoingLight *= mix( 0.12, 1.0, uWake );\n#include <opaque_fragment>');
  });
  faceCache.set(key, m);
  return m;
}

/** Extruded letters, centred, facing +Z. h is the cap height in metres. */
export function letters(text, { h = 1, maxWidth = 20, color = '#ffffff', power = 2.6, depth = 0.14, tracking = 0.02 } = {}) {
  const clean = [...text.replace(/’/g, "'").toUpperCase()].filter((c) => font.data.glyphs[c]).join('') || '-';
  const g = new TextGeometry(clean, { font, size: 1, height: depth, curveSegments: 4, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 1 });
  g.computeBoundingBox();
  const b = g.boundingBox;
  const cap = 0.72; // cap height of the face at size 1
  let s = h / cap;
  const w = (b.max.x - b.min.x) * s;
  const squeeze = Math.min(1, maxWidth / w);
  s *= squeeze;
  g.translate(-(b.max.x + b.min.x) / 2, -cap / 2, 0);
  g.scale(s, s, 1);
  void tracking;
  const m = new THREE.Group();
  // faces and returns as separate meshes with one material each, so static signs can be merged later
  g.groups.forEach((gr) => {
    const part = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) { const at = g.attributes[k]; part.setAttribute(k, new THREE.BufferAttribute(at.array.slice(gr.start * at.itemSize, (gr.start + gr.count) * at.itemSize), at.itemSize)); }
    m.add(new THREE.Mesh(part, gr.materialIndex === 0 ? faceMaterial(color, power) : returns));
  });
  g.dispose();
  m.userData.width = w * squeeze;
  m.userData.height = h * squeeze;
  return m;
}

/** Steel framework from a list of [from, to, radius]. */
export function framework(bars, seg = 6) {
  const up = new THREE.Vector3(0, 1, 0);
  const parts = bars.map(([a, b, r]) => {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const d = new THREE.Vector3().subVectors(B, A);
    const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.clone().normalize()));
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return g;
  });
  return mergeGeometries(parts);
}
/** A four-chord lattice truss between two points along x or y. */
export function truss(from, to, w, d, r = 0.05, bay = 1.1) {
  const A = new THREE.Vector3(...from);
  const B = new THREE.Vector3(...to);
  const dir = new THREE.Vector3().subVectors(B, A);
  const L = dir.length();
  dir.normalize();
  const vertical = Math.abs(dir.y) > 0.5;
  const u = vertical ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3(0, 0, 1);
  const at = (t, i) => {
    const su = i === 0 || i === 3 ? -1 : 1;
    const sv = i < 2 ? -1 : 1;
    return A.clone().addScaledVector(dir, t).addScaledVector(u, (su * w) / 2).addScaledVector(v, (sv * d) / 2).toArray();
  };
  const bars = [];
  for (let i = 0; i < 4; i++) bars.push([at(0, i), at(L, i), r]);
  const n = Math.max(1, Math.round(L / bay));
  for (let k = 0; k < n; k++) {
    const t0 = (L * k) / n;
    const t1 = (L * (k + 1)) / n;
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      bars.push([at(t0, (k + i) % 2 ? i : j), at(t1, (k + i) % 2 ? j : i), r * 0.55]);
      bars.push([at(t1, i), at(t1, j), r * 0.55]);
    }
  }
  return framework(bars, 5);
}

/* ---------------- LED walls and light boxes ---------------- */
/** Emissive screen. Close up you see the LED pixels; from afar, the picture. */
export function ledMaterial(map, { power = 1.5, pitch = 90, base = 0.004 } = {}) {
  const m = new THREE.MeshBasicMaterial({ map });
  m.userData.power = { value: power };
  return patchMaterial(m, 'led', (sh) => {
    sh.uniforms.uPower = m.userData.power;
    sh.uniforms.uPitch = { value: pitch };
    sh.uniforms.uBase = { value: base };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLed;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLed = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLed; uniform float uPower; uniform float uPitch; uniform float uBase; uniform float uWake;')
      .replace('#include <opaque_fragment>', `
        { vec2 g = vLed.xy * uPitch; vec2 fw = fwidth( g ); float vis = 1.0 - smoothstep( 0.18, 0.5, max( fw.x, fw.y ) ); vec2 c = fract( g ) - 0.5; float dotm = smoothstep( 0.46, 0.22, length( c ) ) * 1.9;
          outgoingLight = outgoingLight * uPower * mix( 1.0, dotm, vis ) * mix( 0.1, 1.0, uWake ) + uBase; }
        #include <opaque_fragment>`);
  });
}
/** A screen in a slim dark frame, facing +Z, centred. Returns { group, screen }. */
export function ledPanel(map, w, h, { power = 1.5, depth = 0.22, border = 0.12, pitch = 90 } = {}) {
  const group = new THREE.Group();
  const frame = new THREE.Mesh(frameGeometry(w, h, depth, border), darkPanel);
  frame.castShadow = true;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(w, h), ledMaterial(map, { power, pitch }));
  screen.position.z = depth * 0.5 - 0.015;
  group.add(frame, screen);
  return { group, screen, frame };
}
function frameGeometry(w, h, d, b) {
  const parts = [];
  const box = (sx, sy, sz, x, y, z) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, z); parts.push(g); };
  box(w + b * 2, b, d, 0, h / 2 + b / 2, 0);
  box(w + b * 2, b, d, 0, -h / 2 - b / 2, 0);
  box(b, h, d, -w / 2 - b / 2, 0, 0);
  box(b, h, d, w / 2 + b / 2, 0, 0);
  box(w, h, d * 0.6, 0, 0, -d * 0.18);
  return mergeGeometries(parts);
}

/** Text for LED tickers and small light boxes. */
export function textTexture(text, { w = 1024, h = 160, color = '#ffffff', bg = '#050608', weight = 800, family = DISPLAY, scale = 0.72, sub = null, subColor = '#cfd6e4' } = {}) {
  return canvasTexture(w, h, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    if ('letterSpacing' in g) g.letterSpacing = `${Math.round(h * 0.03)}px`;
    fitFont(g, text, weight, family, h * (sub ? 0.5 : scale), w * 0.93);
    g.fillText(text, w / 2, sub ? h * 0.4 : h * 0.54);
    if (sub) {
      if ('letterSpacing' in g) g.letterSpacing = `${Math.round(h * 0.012)}px`;
      g.fillStyle = subColor;
      fitFont(g, sub, 600, MONO, h * 0.2, w * 0.92);
      g.fillText(sub, w / 2, h * 0.8);
    }
  });
}

/** An LED wall listing several lines under a title. */
export function listTexture(lines, { color, w = 1024, h = 1024, title = null }) {
  return canvasTexture(w, h, (g) => {
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#060a13');
    bg.addColorStop(1, '#020306');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.fillStyle = color;
    g.fillRect(0, 0, w * 0.018, h);
    let y = h * 0.075;
    g.textAlign = 'left';
    g.textBaseline = 'top';
    if (title) {
      if ('letterSpacing' in g) g.letterSpacing = '4px';
      const s = fitFont(g, title, 800, DISPLAY, h * 0.14, w * 0.84);
      g.fillStyle = color;
      g.fillText(title, w * 0.075, y);
      y += s * 1.18;
      g.globalAlpha = 0.55;
      g.fillRect(w * 0.075, y, w * 0.2, Math.max(3, h * 0.006));
      g.globalAlpha = 1;
      y += h * 0.045;
      if ('letterSpacing' in g) g.letterSpacing = '0px';
    }
    const lh = Math.min((h * 0.94 - y) / Math.max(lines.length, 1), h * 0.115);
    lines.forEach((ln) => {
      const isSub = ln.startsWith('~');
      const text = isSub ? ln.slice(1) : ln;
      fitFont(g, text, isSub ? 500 : 600, SANS, lh * (isSub ? 0.5 : 0.66), w * 0.84);
      g.fillStyle = isSub ? '#9fb0cf' : '#eef3ff';
      g.fillText(text, w * 0.075, y);
      y += isSub ? lh * 0.75 : lh;
    });
  });
}

/** Printed hoarding artwork: name, line, accent band. */
export function posterTexture({ title, sub, color, tag = null, w = 1024, h = 460 }) {
  return canvasTexture(w, h, (g) => {
    const bg = g.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#10151f');
    bg.addColorStop(1, '#070a10');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.save();
    g.globalAlpha = 0.9;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(w * 0.86, 0);
    g.lineTo(w, 0);
    g.lineTo(w, h);
    g.lineTo(w * 0.74, h);
    g.closePath();
    g.fill();
    g.globalAlpha = 0.25;
    g.beginPath();
    g.moveTo(w * 0.8, 0);
    g.lineTo(w * 0.845, 0);
    g.lineTo(w * 0.725, h);
    g.lineTo(w * 0.68, h);
    g.closePath();
    g.fill();
    g.restore();
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    if (tag) {
      g.fillStyle = color;
      fitFont(g, tag, 700, MONO, h * 0.09, w * 0.6);
      g.fillText(tag, w * 0.055, h * 0.2);
    }
    g.fillStyle = '#ffffff';
    fitFont(g, title, 800, DISPLAY, h * 0.4, w * 0.66);
    g.fillText(title, w * 0.052, h * 0.6);
    if (sub) {
      g.fillStyle = '#c4cde0';
      const words = sub.split(' ');
      fitFont(g, sub, 600, MONO, h * 0.105, w * 1.1);
      const max = w * 0.63;
      let line = '';
      let y = h * 0.755;
      for (const word of words) {
        if (g.measureText(`${line}${word} `).width > max && line) {
          g.fillText(line.trim(), w * 0.055, y);
          line = '';
          y += h * 0.115;
          if (y > h * 0.92) break;
        }
        line += `${word} `;
      }
      if (y <= h * 0.92) g.fillText(line.trim(), w * 0.055, y);
    }
  });
}
void U;

/* ---------------- static batching ---------------- */
/**
 * Merge everything that never moves: same material, same layer, same stretch of road → one mesh.
 * Anything under an object marked userData.live is left alone.
 */
export function mergeStatic(scene, { stretch = 95 } = {}) {
  scene.updateMatrixWorld(true);
  const sets = new Map();
  const visit = (o, live) => {
    live = live || o.userData.live;
    if (!live && o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.visible && !Array.isArray(o.material) && !o.children.length && o.geometry.attributes.position) {
      const c = o.geometry.boundingSphere || (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere);
      const z = c.center.clone().applyMatrix4(o.matrixWorld).z;
      const sig = Object.keys(o.geometry.attributes).sort().join();
      const key = [o.material.uuid, o.layers.mask, o.castShadow, o.receiveShadow, o.renderOrder, sig, Math.floor(z / stretch)].join('|');
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(o);
    }
    for (const c of o.children) visit(c, live);
  };
  visit(scene, false);
  let before = 0;
  let after = 0;
  for (const list of sets.values()) {
    before += list.length;
    after++;
    if (list.length < 2) continue;
    const parts = list.map((o) => {
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      if (o.matrixWorld.determinant() < 0) {
        for (const a of Object.values(g.attributes)) for (let i = 0; i < a.count; i += 3) for (let k = 0; k < a.itemSize; k++) { const t = a.array[i * a.itemSize + k]; a.array[i * a.itemSize + k] = a.array[(i + 2) * a.itemSize + k]; a.array[(i + 2) * a.itemSize + k] = t; }
      }
      g.morphAttributes = {};
      return g;
    });
    const merged = mergeGeometries(parts);
    if (!merged) continue;
    const f = list[0];
    const m = new THREE.Mesh(merged, f.material);
    m.layers.mask = f.layers.mask;
    m.castShadow = f.castShadow;
    m.receiveShadow = f.receiveShadow;
    m.renderOrder = f.renderOrder;
    merged.computeBoundingSphere();
    scene.add(m);
    list.forEach((o) => { o.removeFromParent(); o.geometry.dispose(); });
    parts.forEach((g) => g.dispose());
  }
  return { before, after };
}
