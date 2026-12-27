// The seven districts. Every word and link comes from data.js; this file only decides how it is built.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { portfolio as P, stats } from './data.js';
import { districtById } from './content.js';
import { CITY, addSpill, patchMaterial, U } from './light.js';
import { ROOMS } from './city.js';
import { MAIN_ONLY } from './ground.js';
import {
  letters, truss, framework, ledPanel, ledMaterial, textTexture, listTexture, posterTexture, canvasTexture, fitFont, glow, steel, darkPanel, DISPLAY, MONO, SANS,
} from './signs.js';

const K = CITY.KERB_H;
const SODIUM = '#ffae42';

export function buildDistricts({ scene, city, props, reserve, makeCar, assets, rnd, aniso = 8, open }) {
  const pickables = [];
  const animated = [];
  const anchors = [];
  const imageJobs = [];
  const features = []; // { pos, color, intensity, z }: lit by one roaming lamp near the player

  /* ---------------- helpers ---------------- */
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  function hit(x, y, z, w, h, d, data, ry = 0) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), proxyMat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.visible = false;
    m.updateMatrixWorld();
    m.userData.pick = data;
    m.userData.live = true;
    pickables.push(m);
    scene.add(m);
    return m;
  }
  const facing = (side, tilt = 0) => (side < 0 ? Math.PI / 2 - tilt : -Math.PI / 2 + tilt);
  function mount(obj, x, y, z, ry = 0) {
    obj.position.set(x, y, z);
    obj.rotation.y = ry;
    scene.add(obj);
    return obj;
  }
  const colorOf = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

  /** A board with raised letters, fixed to a facade on stand-off brackets. */
  function sign(text, { x, y, z, side, w, h, color = '#ffffff', sub = null, off = 0.35, power = 2.4, board = true, ry = null }) {
    const g = new THREE.Group();
    if (board) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.12), darkPanel);
      b.castShadow = true;
      const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.05, 0.18), glow(color, 1.6));
      trim.position.set(0, -h / 2 - 0.02, 0.02);
      g.add(b, trim);
    }
    const t = letters(text, { h: h * (sub ? 0.46 : 0.6), maxWidth: w * 0.92, color, power });
    t.position.set(0, sub ? h * 0.15 : 0, 0.07);
    g.add(t);
    if (sub) {
      const sw = Math.min(w * 0.94, h * 0.2 * Math.max(9, sub.length * 0.62));
      const s = new THREE.Mesh(new THREE.PlaneGeometry(sw, h * 0.22), ledMaterial(textTexture(sub, { w: 1024, h: Math.max(48, Math.round((1024 * h * 0.22) / sw)), bg: '#0d0f12', color: '#f2f5fb', family: MONO, weight: 700, scale: 0.74 }), { power: 1.5, pitch: 160 }));
      s.position.set(0, -h * 0.29, 0.065);
      g.add(s);
    }
    mount(g, side ? x - side * off : x, y, z, ry ?? facing(side));
    if (side) addSpill({ x: x - side * off, y, z, w: w * 0.8, h: h * 0.5, color: colorOf(color, 0.9), gain: 0.8 });
    return g;
  }

  /** Steel gantry over the road. */
  function gateway(z, label, color, sub) {
    const parts = [];
    for (const s of [-1, 1]) {
      const c = truss([s * 8.05, 0.3, 0], [s * 8.05, 9.5, 0], 0.55, 0.55, 0.055, 0.95);
      parts.push(c.index ? c.toNonIndexed() : c);
    }
    const beam = truss([-8.3, 8.55, 0], [8.3, 8.55, 0], 1.7, 0.7, 0.055, 1.2);
    parts.push(beam.index ? beam.toNonIndexed() : beam);
    const m = city.solid(mergeGeometries(parts), { part: 12 });
    m.position.z = z;
    m.updateMatrixWorld();
    scene.add(m);
    for (const s of [-1, 1]) {
      const base = city.solid(new THREE.BoxGeometry(1, 0.34, 1), { part: 1, trim: 2, tint: '#b9b5ab' });
      base.position.set(s * 8.05, K + 0.15, z);
      scene.add(base);
    }
    const board = new THREE.Mesh(new THREE.BoxGeometry(14.2, 2.2, 0.16), darkPanel);
    board.position.set(0, 8.6, z + 0.5);
    board.castShadow = true;
    scene.add(board);
    for (const [dy, k] of [[1.13, 2.2], [-1.13, 2.2]]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(14.2, 0.05, 0.2), glow(color, k));
      l.position.set(0, 8.6 + dy, z + 0.5);
      scene.add(l);
    }
    const t = letters(label, { h: 1.08, maxWidth: 13, color, power: 2.6 });
    mount(t, 0, sub ? 8.92 : 8.6, z + 0.59);
    if (sub) {
      const s = new THREE.Mesh(new THREE.PlaneGeometry(13.2, 0.52), ledMaterial(textTexture(sub, { w: 2048, h: 80, bg: '#0c0e11', color: '#f4f6fb', family: MONO, weight: 700, scale: 0.78 }), { power: 1.7, pitch: 120 }));
      mount(s, 0, 7.87, z + 0.592);
    }
    const back = letters(label, { h: 1.08, maxWidth: 13, color, power: 2 });
    const bb = board.clone();
    bb.position.z = z - 0.5;
    scene.add(bb);
    mount(back, 0, 8.6, z - 0.59, Math.PI);
    return m;
  }

  /** Free-standing hoarding, back-lit, angled at oncoming drivers. */
  function billboard({ x, z, side, title, sub, tag, color, w = 7.6, h = 3.4, y = 3.4, tilt = 0.45, pick }) {
    const g = new THREE.Group();
    const bars = [];
    for (const s of [-1, 1]) {
      bars.push([[s * w * 0.32, 0, -0.32], [s * w * 0.32, y + h - 0.2, -0.32], 0.085]);
      bars.push([[s * w * 0.32, 0, -1.15], [s * w * 0.32, y + 0.6, -0.36], 0.05]);
    }
    bars.push([[-w * 0.5, y + 0.4, -0.25], [w * 0.5, y + 0.4, -0.25], 0.045], [[-w * 0.5, y + h - 0.4, -0.25], [w * 0.5, y + h - 0.4, -0.25], 0.045]);
    for (const s of [-0.34, 0, 0.34]) bars.push([[w * s, y + h, -0.1], [w * s, y + h + 0.34, 0.85], 0.022]);
    const f = new THREE.Mesh(framework(bars, 8), steel);
    f.castShadow = true;
    g.add(f);
    const map = posterTexture({ title, sub, color, tag, w: 1024, h: Math.round((1024 * h) / w) });
    map.anisotropy = aniso;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), patchMaterial(new THREE.MeshStandardMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.85, roughness: 0.42 }), 'poster', (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uWake;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= uWake;');
    }));
    face.position.set(0, y + h / 2, 0.01);
    face.receiveShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.16, h + 0.16, 0.18), darkPanel);
    back.position.set(0, y + h / 2, -0.1);
    back.castShadow = true;
    g.add(back, face);
    for (const s of [-0.34, 0, 0.34]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.14), glow('#ffe2b8', 9));
      l.position.set(w * s, y + h + 0.33, 0.86);
      g.add(l);
    }
    mount(g, x, K, z, facing(side, tilt));
    if (pick) hit(x, K + y + h / 2, z, w, h, 0.6, pick, facing(side, tilt));
    return g;
  }

  /* ---- paint on the road: worn by traffic, washed out under water ---- */
  const decalKey = 'road-paint';
  function paintMaterial(map, opacity) {
    const m = new THREE.MeshStandardMaterial({ map, transparent: true, opacity, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    return patchMaterial(m, decalKey, (sh) => {
      sh.uniforms.tNoise = { value: assets.tex.noise };
      sh.uniforms.tAsN = { value: assets.tex.asphaltN };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;').replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld; uniform sampler2D tNoise; uniform sampler2D tAsN;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          { vec2 q = vWorld.xz; vec4 n1 = texture2D( tNoise, q / 41.0 ), n2 = texture2D( tNoise, q / 13.7 + 0.31 ), n3 = texture2D( tNoise, q / 3.1 ); float hgt = texture2D( tAsN, q / 2.7 ).b;
            float wear = smoothstep( 0.02, 0.5, hgt * 0.75 + n3.r * 0.55 + n2.g * 0.35 - 0.38 ); float level = n1.r * 0.62 + n2.g * 0.3 + n3.r * 0.06 + abs( q.x ) * 0.008; float film = smoothstep( 0.56, 0.625, level - ( hgt - 0.5 ) * 0.07 );
            diffuseColor.a *= wear * ( 1.0 - 0.9 * film ); diffuseColor.rgb *= 0.55; }`);
    });
  }
  function roadText(text, z, { x = 0, width = 11, height = 3.2, color = '#f2f0e6', opacity = 0.92 } = {}) {
    const tex = canvasTexture(1024, Math.round((1024 * height) / width), (g, w, h) => {
      if ('letterSpacing' in g) g.letterSpacing = `${Math.round(h * 0.04)}px`;
      fitFont(g, text, 800, DISPLAY, h * 0.98, w * 0.94);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillStyle = color;
      g.fillText(text, w / 2, h * 0.54);
    }, { aniso });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(width, height), paintMaterial(tex, opacity));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.006, z);
    m.receiveShadow = true;
    m.layers.set(MAIN_ONLY);
    scene.add(m);
    return m;
  }
  function roadArrows(z) {
    const tex = canvasTexture(256, 768, (g, w, h) => {
      g.fillStyle = '#f2f0e6';
      g.beginPath();
      for (const [i, [a, b]] of [[0.5, 0], [0.86, 0.32], [0.6, 0.32], [0.6, 1], [0.4, 1], [0.4, 0.32], [0.14, 0.32]].entries()) i ? g.lineTo(a * w, b * h) : g.moveTo(a * w, b * h);
      g.fill();
    }, { aniso });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 4.6), paintMaterial(tex, 0.92));
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = s > 0 ? Math.PI : 0;
      m.position.set(s * CITY.LANE, 0.006, z);
      m.receiveShadow = true;
      m.layers.set(MAIN_ONLY);
      scene.add(m);
    }
  }

  function beacon(x, y, z, period = 1.7, offset = 0) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), new THREE.MeshBasicMaterial({ color: '#ff0000' }));
    m.position.set(x, y, z);
    m.userData.live = true;
    scene.add(m);
    animated.push((t) => m.material.color.setRGB(1, 0.05, 0.03).multiplyScalar((t + offset) % period < period * 0.35 ? 26 : 0.15));
  }
  /** Light line around a roof edge. */
  function crown(b, color, k = 2.6) {
    const { x, z, w, d, H } = b;
    const parts = [];
    for (const [sx, sz, px, pz] of [[w + 0.3, 0.07, 0, d / 2 + 0.12], [w + 0.3, 0.07, 0, -d / 2 - 0.12], [0.07, d + 0.3, w / 2 + 0.12, 0], [0.07, d + 0.3, -w / 2 - 0.12, 0]]) {
      const g = new THREE.BoxGeometry(sx, 0.1, sz);
      g.translate(px, 0, pz);
      parts.push(g);
    }
    mount(new THREE.Mesh(mergeGeometries(parts), glow(color, k)), x, H + 0.86, z);
  }
  const screenOn = (tex, w, h, x, y, z, side, o = {}) => {
    tex.anisotropy = aniso;
    const p = ledPanel(tex, w, h, o);
    mount(p.group, x - side * (o.off ?? 0.45), y, z, facing(side, o.tilt || 0));
    addSpill({ x: x - side * 0.5, y: Math.min(y, 6), z, w: w * 0.8, h: h * 0.4, color: colorOf(o.spill || '#9fc4ff', 0.55) });
    return p;
  };
  const fillSide = (side, from, to, styles, o = {}) => {
    // ordinary buildings to close a gap between landmarks
    let z = from;
    let i = 0;
    while (z - to > 7) {
      const bays = Math.min(5, Math.floor((z - to) / 3.6));
      const n = Math.max(2, Math.min(bays, 3 + (i % 2)));
      const d = n * 3.6;
      const w = 10.8;
      city.building({ x: side * ((o.face ?? city.FACE_X) + w / 2), z: z - d / 2, w, d: d - 0.12, h: (o.h ?? 14) + rnd() * (o.vary ?? 9), side, style: styles[i % styles.length] });
      z -= d;
      i++;
    }
  };

  /* ------------------------------------------------------------------ */
  function buildStart() {
    const d = districtById('start');
    reserve(-1, 14, -26);
    reserve(1, 4, -24);
    const F = city.FACE_X;
    const tower = city.building({ x: -(F + 7.2), z: -6, w: 14.4, d: 14.4, h: 56, side: -1, style: 'glass', ground: ['shop_a', 'lobby', 'lobby', 'shop_c'], shops: ['cafe', 'cafe', 'books', 'books'], look: { lit: 0.55 }, gear: false });
    fillSide(-1, 13.8, 1.3, ['stucco'], { h: 17 });
    fillSide(-1, -13.3, -26, ['brick'], { h: 15 });
    // rooftop sign on a steel frame, seen in the aerial opening
    const roof = letters(P.worldTitle, { h: 5.2, maxWidth: 22, color: SODIUM, power: 3.4, depth: 0.55 });
    const rg = new THREE.Group();
    rg.add(roof);
    const rw = roof.userData.width;
    const bars = [[[-rw / 2, -2.4, -0.25], [rw / 2, -2.4, -0.25], 0.09], [[-rw / 2, 1.6, -0.25], [rw / 2, 1.6, -0.25], 0.07]];
    for (let i = 0; i <= 6; i++) { const x = -rw / 2 + (rw * i) / 6; bars.push([[x, -4.4, -0.3], [x, 2.6, -0.3], 0.08], [[x, -4.4, -2.6], [x, 1.2, -0.35], 0.055]); }
    rg.add(new THREE.Mesh(framework(bars), steel));
    mount(rg, -18.4, tower.H + 4.4, -1.5, 0.42);
    beacon(-22, tower.H + 7.6, -10, 1.8);
    sign(`WELCOME TO ${P.worldTitle}`, { x: -F, y: 7.05, z: -6, side: -1, w: 13, h: 1.9, color: SODIUM, off: 0.4 });
    const line = stats.map((s) => `${String(s.value).padStart(2, '0')} ${s.label.split(' ')[0].toUpperCase()}`).join('  ·  ');
    screenOn(textTexture(line, { w: 2048, h: 150, bg: '#07090d', color: '#ffe9c4', family: MONO, weight: 700, scale: 0.7 }), 13, 0.95, -F, 5.35, -6, -1, { power: 2.0, off: 0.4, border: 0.06, depth: 0.16, pitch: 70, spill: SODIUM });
    hit(-F - 0.2, 7, -6, 0.6, 5, 14, { district: 'start' });

    const right = city.building({ x: F + 5.4, z: -14, w: 10.8, d: 18, h: 17.4, side: 1, style: 'ribbon', ground: ['shop_b', 'shop_a', 'lobby', 'shop_c', 'shop_b'], shops: ['cafe', 'books', 'cafe', 'electro', 'clothes'] });
    if (P.availability) {
      const [a1, a2] = P.availability.toUpperCase().split(' & ');
      sign(a1, { x: F, y: right.H - 5.1, z: -14, side: 1, w: 13.5, h: 2.5, color: '#6ee7c8', sub: a2 ? `& ${a2}` : null, off: 0.85 });
    }
    billboard({ x: 12.2, z: -4.4, side: 1, title: P.name.toUpperCase(), tag: 'PORTFOLIO', sub: 'DEVELOPER & AI BUILDER · PSIT KANPUR', color: d.color, pick: { district: 'start' } });
    props.put('stall', -12.3, K, 11.4, Math.PI / 2, 1, 1);
    addSpill({ x: -12.1, y: 1.9, z: 11.4, w: 1.6, h: 1, color: new THREE.Color(2.4, 1.6, 0.8) });
    roadText(P.worldTitle, -15, { width: 11.6, height: 4.6 });
    roadText('START', 9, { width: 5.4, height: 2.2, x: -CITY.LANE });
    roadArrows(-27);
    anchors.push({ z: d.z, label: 'Profile', open: () => open.section('start') });
  }

  function buildEducation() {
    const d = districtById('education');
    const z = d.z;
    gateway(z + 26, d.name.toUpperCase(), d.color, 'PSIT · C.H.S. BHU · SUNBEAM');
    reserve(-1, z + 30, z - 38);
    reserve(1, z + 26, z - 32);
    roadText('CAMPUS ZONE', z + 14, { width: 11, height: 3.2 });
    roadText('SLOW', z - 6, { width: 4.6, height: 2.8, x: -CITY.LANE });
    const edu = P.education[0];
    const stone = { part: 0, wall: 2, trim: 2, tint: '#fff3d8' };
    features.push({ z, pos: [-13.2, 3.4, z], color: '#ffd9a8', intensity: 150 });

    // PSIT: brick college block behind a stone portico
    const main = city.building({ x: -31.2, z, w: 14.4, d: 39.6, h: 14, side: -1, style: 'brick', plinth: 0.6, gear: false, look: { cols: ['brk_a'], lit: 0.82, rooms: 'office' } });
    const steps = [];
    for (let i = 0; i < 4; i++) { const g = new THREE.BoxGeometry(5.6 - i * 0.55, 0.15, 30 - i * 0.6); g.translate(-21.4 - i * 0.28, K + 0.075 + i * 0.15, z); steps.push(g); }
    const prof = [[0.62, 0], [0.62, 0.22], [0.52, 0.3], [0.5, 0.42], [0.46, 0.5], [0.43, 4.6], [0.385, 8.7], [0.42, 8.82], [0.5, 8.95], [0.62, 9.12], [0.62, 9.4]].map(([a, b]) => new THREE.Vector2(a, b));
    for (let i = 0; i < 8; i++) { const c = new THREE.LatheGeometry(prof, 22); c.translate(-20.6, K + 0.6, z - 13.3 + i * 3.8); steps.push(c); }
    const box = (sx, sy, sz, x, y, zz) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, zz); steps.push(g); };
    box(4.6, 0.5, 29.6, -22.0, K + 10.25, z);
    box(4.2, 1.35, 28.8, -21.9, K + 11.15, z);
    box(4.9, 0.3, 30.2, -22.1, K + 11.97, z);
    box(1.8, 0.35, 41, -24.6, 0.36, z);
    const tri = new THREE.Shape();
    tri.moveTo(-15, 0);
    tri.lineTo(15, 0);
    tri.lineTo(0, 4.1);
    tri.closePath();
    const ped = new THREE.ExtrudeGeometry(tri, { depth: 4.0, bevelEnabled: false });
    ped.rotateY(Math.PI / 2);
    ped.translate(-24.0, K + 12.1, z);
    steps.push(ped);
    const portico = city.solid(mergeGeometries(steps.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; })), stone);
    scene.add(portico);
    for (let i = 0; i < 7; i++) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.5), glow('#ffd9a0', 7)); mount(l, -22.4, K + 9.97, z - 11.4 + i * 3.8); addSpill({ x: -15.6, y: 2, z: z - 11.4 + i * 3.8, w: 2, h: 1, color: new THREE.Color(1.3, 0.95, 0.6), gain: 0.5 }); }
    sign(edu.sign, { x: -19.8, y: K + 11.12, z, side: -1, w: 22, h: 1.7, color: '#fff0cf', board: false, off: 0.05, power: 2.0 });
    sign('B.TECH · COMPUTER SCIENCE & ENGINEERING', { x: -19.95, y: K + 13.2, z, side: -1, w: 13, h: 0.9, color: d.color, board: false, off: 0.05, power: 2.2 });
    hit(-24, 7, z, 9, 14, 36, { district: 'education' });

    // clock tower rising out of the block
    const tw = city.building({ x: -31.2, z, w: 7.2, d: 7.2, h: 27.6, side: -1, style: 'brick', plinth: 0.6, gear: false, look: { cols: ['brk_a'], lit: 0.5 } });
    const clockTex = canvasTexture(512, 512, (g, w) => {
      const c = w / 2;
      const gr = g.createRadialGradient(c, c, 0, c, c, c);
      gr.addColorStop(0, '#fff6dc');
      gr.addColorStop(1, '#f1dcae');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(c, c, c * 0.98, 0, 7);
      g.fill();
      g.translate(c, c);
      g.fillStyle = '#20160c';
      for (let i = 0; i < 60; i++) { g.save(); g.rotate((i / 60) * Math.PI * 2); g.fillRect(-(i % 5 ? 2 : 6), -c * 0.93, i % 5 ? 4 : 12, i % 5 ? 14 : 44); g.restore(); }
      for (const [a, l, t] of [[0.52 * Math.PI * 2 + 0.62, 0.48, 22], [0.19 * Math.PI * 2, 0.74, 14]]) { g.save(); g.rotate(a); g.fillRect(-t / 2, -c * l, t, c * l + 30); g.restore(); }
      g.beginPath();
      g.arc(0, 0, 18, 0, 7);
      g.fill();
    });
    clockTex.anisotropy = aniso;
    for (const [px, pz, ry] of [[tw.fx + 0.16, z, Math.PI / 2], [-31.2, z + 3.6 + 0.16, 0], [-31.2, z - 3.6 - 0.16, Math.PI]]) {
      const f = new THREE.Mesh(new THREE.CircleGeometry(1.75, 48), new THREE.MeshBasicMaterial({ map: clockTex, color: new THREE.Color(1.5, 1.42, 1.25) }));
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.12, 10, 48), steel);
      f.add(rim);
      mount(f, px, tw.H - 2.9, pz, ry);
    }
    const cap = new THREE.ConeGeometry(5.0, 4.2, 4, 1);
    cap.rotateY(Math.PI / 4);
    const spire = city.solid(cap, { part: 2, frame: 0 });
    spire.position.set(-31.2, tw.H + 3.1, z);
    scene.add(spire);

    // lawns, path trees and planters in front of the college
    const lawnMat = new THREE.MeshStandardMaterial({ map: assets.tex.grass || null, color: assets.tex.grass ? '#8f9a80' : '#25351c', roughness: 0.95 });
    for (const s of [-1, 1]) {
      const l = new THREE.PlaneGeometry(5.6, 13.5, 1, 1);
      l.rotateX(-Math.PI / 2);
      const uv = l.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.6, uv.getY(i) * 6.2);
      const m = new THREE.Mesh(l, lawnMat);
      m.receiveShadow = true;
      mount(m, -15.9, K + 0.05, z + s * 11.2);
      const kerb = [];
      for (const [sx, sz, x, zz] of [[5.9, 0.14, 0, 6.8], [5.9, 0.14, 0, -6.8], [0.14, 13.7, 2.88, 0], [0.14, 13.7, -2.88, 0]]) { const g = new THREE.BoxGeometry(sx, 0.16, sz); g.translate(x, 0.04, zz); kerb.push(g); }
      const km = city.solid(mergeGeometries(kerb), stone);
      km.position.set(-15.9, K, z + s * 11.2);
      scene.add(km);
      props.tree('b', -16.2, K, z + s * 15.2, 0.95);
      props.tree('c', -16.0, K, z + s * 7.8, 0.82);
      props.put('planter', -13.4, K, z + s * 3.1, Math.PI / 2);
    }
    void main;
    fillSide(-1, z + 30, z + 20.4, ['stucco'], { h: 12, vary: 5 });
    fillSide(-1, z - 20.4, z - 38, ['plaster', 'stucco'], { h: 12, vary: 6 });

    const [chs, sun] = [P.education[1], P.education[2]];
    const F = city.FACE_X;
    fillSide(1, z + 26, z + 21.2, ['stucco'], { h: 12 });
    const s1 = city.building({ x: F + 5.4, z: z + 12, w: 10.8, d: 18, h: 14, side: 1, style: 'oldbrick', plinth: 0.6, look: { cols: ['brk_a'], lit: 0.75, rooms: 'office' } });
    sign(chs.sign, { x: F, y: s1.H - 1.75, z: z + 12, side: 1, w: 13, h: 2.3, color: d.color, sub: 'CLASS XI – XII · VARANASI', off: 0.4 });
    const s2 = city.building({ x: F + 5.4, z: z - 14, w: 10.8, d: 18, h: 10.6, side: 1, style: 'concrete', plinth: 0.6, look: { cols: ['off_a'], lit: 0.7, rooms: 'office' } });
    sign(sun.sign, { x: F, y: s2.H - 1.7, z: z - 14, side: 1, w: 12, h: 2.1, color: d.color, sub: 'TILL CLASS X · VARANASI', off: 0.4 });
    fillSide(1, z + 2.6, z - 4.9, ['stucco'], { h: 10 });
    fillSide(1, z - 23.2, z - 32, ['plaster'], { h: 12 });
    hit(F, 6, z + 12, 1.4, 12, 18, { district: 'education' });
    hit(F, 5, z - 14, 1.4, 10, 18, { district: 'education' });
    anchors.push({ z, label: d.name, open: () => open.section('education') });
  }

  function buildSkills() {
    const d = districtById('skills');
    const z = d.z;
    const F = city.FACE_X;
    gateway(z + 27, d.name.toUpperCase(), d.color, P.skills.map((g) => g.sign).join(' · '));
    reserve(-1, z + 32, z - 44);
    reserve(1, z + 32, z - 44);
    const spots = [
      { side: -1, dz: 16, h: 62, style: 'glass' }, { side: 1, dz: 8, h: 54, style: 'ribbon' }, { side: -1, dz: -8, h: 47, style: 'concrete' },
      { side: 1, dz: -14, h: 67, style: 'glass' }, { side: -1, dz: -32, h: 57, style: 'ribbon' }, { side: 1, dz: -34, h: 49, style: 'glass' },
    ];
    P.skills.slice(0, spots.length).forEach((grp, i) => {
      const s = spots[i];
      const tz = z + s.dz;
      const b = city.building({ x: s.side * (F + 7.2), z: tz, w: 14.4, d: 14.4, h: s.h, side: s.side, style: s.style, ground: ['shop_a', 'lobby', 'shop_c', 'shop_a'], shops: ['electro', 'electro', 'cafe', 'books'], look: { lit: 0.6 }, gear: false });
      crown(b, d.color);
      const mast = new THREE.Mesh(framework([[[0, 0, 0], [0, 7, 0], 0.07], [[-0.7, 0, 0], [0, 4, 0], 0.03], [[0.7, 0, 0], [0, 4, 0], 0.03]]), steel);
      mount(mast, b.x, b.H, tz);
      beacon(b.x, b.H + 7.1, tz, 1.6, i * 0.4);
      const off = s.style === 'ribbon' ? 0.8 : 0.45;
      screenOn(listTexture(grp.items, { color: d.color, title: grp.sign }), 10.6, 10.6, b.fx, 11.4, tz, s.side, { off, power: 1.5, pitch: 34, depth: 0.3, border: 0.16, spill: d.color });
      sign(grp.sign, { x: b.fx, y: b.H - 4.2, z: tz, side: s.side, w: 13, h: 2.9, color: d.color, off, power: 3 });
      hit(b.fx, 11, tz, 1.6, 14, 14, { district: 'skills' });
    });
    fillSide(-1, z + 32, z + 23.4, ['stucco'], { h: 15 });
    fillSide(-1, z + 8.7, z - 0.6, ['brick'], { h: 15 });
    fillSide(-1, z - 15.3, z - 24.7, ['stucco'], { h: 16 });
    fillSide(1, z + 32, z + 15.3, ['plaster', 'brick'], { h: 14 });
    fillSide(1, z + 0.7, z - 6.7, ['stucco'], { h: 15 });

    const langs = (P.skills.find((g) => g.sign === 'LANGUAGES') || P.skills[0]).items;
    langs.forEach((l, i) => roadText(l.toUpperCase(), z + 16 - i * 8, { x: i % 2 ? CITY.LANE : -CITY.LANE, width: 5.2, height: 2.3, color: '#e8f4f8' }));
    const ai = P.skills.find((g) => g.sign.startsWith('AI')) || P.skills[1];
    ai.items.slice(0, 4).forEach((item, i) => {
      const side = i % 2 ? 1 : -1;
      const text = item.replace('Prompt Engineering', 'Prompting').replace('Anthropic Tools', 'Anthropic').toUpperCase();
      const tex = canvasTexture(256, 1152, (g, w, h) => {
        g.fillStyle = '#070b12';
        g.fillRect(0, 0, w, h);
        g.fillStyle = d.color;
        g.fillRect(0, h * 0.965, w, h * 0.035);
        g.save();
        g.translate(w / 2, h * 0.49);
        g.rotate(-Math.PI / 2);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        fitFont(g, text, 800, DISPLAY, w * 0.86, h * 0.86);
        g.fillText(text, 0, w * 0.04);
        g.restore();
      });
      tex.anisotropy = aniso;
      const t = ledPanel(tex, 1.2, 5.4, { power: 1.8, depth: 0.26, border: 0.09, pitch: 60 });
      const back = new THREE.Mesh(t.screen.geometry, t.screen.material);
      back.rotation.y = Math.PI;
      back.position.z = -0.125;
      t.group.add(back);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.5, 0.5), darkPanel);
      foot.position.y = -2.95;
      t.group.add(foot);
      mount(t.group, side * 12.45, K + 3.2, z + 5.5 - i * 9, side < 0 ? 0.5 : -0.5);
    });
    anchors.push({ z, label: d.name, open: () => open.section('skills') });
  }

  /* ---- a rooftop emblem for each project ---- */
  const emblems = {
    jarvis(g, top) {
      const core = new THREE.Mesh(new THREE.SphereGeometry(1.7, 32, 20), glow('#6fdcff', 4));
      core.position.y = top + 5.2;
      g.add(core);
      const rings = [0, 1, 2].map((i) => {
        const r = new THREE.Mesh(new THREE.TorusGeometry(3.1 + i * 1.15, 0.07, 10, 90), glow('#3fc4ff', 3.6 - i * 0.6));
        r.position.y = top + 5.2;
        g.add(r);
        return r;
      });
      g.add(new THREE.Mesh(framework([0, 1, 2, 3].map((i) => { const a = (i / 4) * Math.PI * 2 + 0.4; return [[Math.cos(a) * 4, top, Math.sin(a) * 4], [Math.cos(a) * 1.2, top + 3.8, Math.sin(a) * 1.2], 0.07]; })), steel));
      animated.push((t) => {
        rings.forEach((r, i) => { r.rotation.x = t * (0.45 + i * 0.18) + i; r.rotation.y = t * (0.3 + i * 0.13); });
        core.scale.setScalar(1 + Math.sin(t * 2.6) * 0.05);
      });
    },
    freshlink(g, top) {
      const leaf = new THREE.Shape();
      leaf.moveTo(0, 0);
      leaf.bezierCurveTo(2.3, 1.2, 2.5, 3.9, 0, 6);
      leaf.bezierCurveTo(-2.5, 3.9, -2.3, 1.2, 0, 0);
      const geo = new THREE.ExtrudeGeometry(leaf, { depth: 0.35, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 3, curveSegments: 24 });
      const rim = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leaf.getPoints(40).map((p) => new THREE.Vector3(p.x, p.y, 0.46))), 120, 0.07, 8, true);
      const mat = new THREE.MeshStandardMaterial({ color: '#1d5a2c', roughness: 0.35, metalness: 0.2, emissive: '#1f8a3a', emissiveIntensity: 0.35 });
      for (const s of [-1, 1]) {
        const l = new THREE.Group();
        l.add(new THREE.Mesh(geo, mat), new THREE.Mesh(rim, glow('#7ef08e', 3.4)));
        const vein = new THREE.Mesh(new THREE.BoxGeometry(0.08, 4.9, 0.08), glow('#7ef08e', 2.4));
        vein.position.set(0, 2.7, 0.46);
        l.add(vein);
        l.position.set(0, top + 0.9, s * 0.4);
        l.rotation.set(0, Math.PI / 2, 0);
        l.rotateZ(s * 0.62);
        g.add(l);
      }
    },
    voiceshield(g, top, color, side) {
      const n = 19;
      const geo = new THREE.BoxGeometry(0.34, 1, 0.34);
      geo.translate(0, 0.5, 0);
      const bars = new THREE.InstancedMesh(geo, glow(color, 3), n);
      bars.frustumCulled = false;
      g.add(bars);
      const m = new THREE.Matrix4();
      animated.push((t) => {
        for (let i = 0; i < n; i++) {
          const s = 0.8 + Math.abs(Math.sin(t * 2.3 + i * 0.7) * Math.cos(t * 1.2 + i * 0.31)) * 5.6 * Math.sin(((i + 0.5) / n) * Math.PI);
          m.makeScale(1, s, 1).setPosition(-side * 3.6, top + 1, -6.3 + i * 0.7);
          bars.setMatrixAt(i, m);
        }
        bars.instanceMatrix.needsUpdate = true;
      });
    },
    caselink(g, top, color) {
      const hub = new THREE.Group();
      const pts = [];
      for (let i = 0; i < 7; i++) { const a = (i / 6) * Math.PI * 2; pts.push(i === 6 ? [0, 1.4, 0] : [Math.cos(a) * 3.8, Math.sin(a * 2) * 1.1, Math.sin(a) * 3.8]); }
      const links = [];
      for (let i = 0; i < 6; i++) links.push([pts[i], pts[(i + 1) % 6], 0.045], [pts[i], pts[6], 0.045]);
      hub.add(new THREE.Mesh(framework(links), glow(color, 1.5)));
      for (const p of pts) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 14), glow(color, 3.6)); s.position.set(...p); hub.add(s); }
      hub.position.y = top + 4.6;
      g.add(hub);
      animated.push((t) => (hub.rotation.y = t * 0.24));
    },
    portfolio(g, top, color) {
      const bracket = (s) => framework([[[s * 2.2, 3.2, 0], [s * 4.1, 1.7, 0], 0.14], [[s * 4.1, 1.7, 0], [s * 2.2, 0.2, 0], 0.14]], 10);
      const m = new THREE.Group();
      for (const s of [-1, 1]) m.add(new THREE.Mesh(bracket(s), glow(color, 3.2)));
      m.add(new THREE.Mesh(framework([[[0.9, 3.4, 0], [-0.9, 0, 0], 0.14]], 10), glow('#ffffff', 2.4)));
      m.position.set(0, top + 1.6, 0);
      m.rotation.y = Math.PI / 2;
      g.add(m, new THREE.Mesh(framework([[[0, top, -2.6], [0, top + 1.6, -2.6], 0.07], [[0, top, 2.6], [0, top + 1.6, 2.6], 0.07]]), steel));
    },
    'psit-erp'(g, top, color) {
      const cap = new THREE.Group();
      const board = new THREE.Mesh(new THREE.BoxGeometry(6, 0.22, 6), darkPanel);
      board.position.y = 2.1;
      const edge = new THREE.Mesh(mergeGeometries([[6.1, 0.08, 0.08, 0, 3.02], [6.1, 0.08, 0.08, 0, -3.02], [0.08, 0.08, 6.1, 3.02, 0], [0.08, 0.08, 6.1, -3.02, 0]].map(([a, b, c, x, z]) => { const q = new THREE.BoxGeometry(a, b, c); q.translate(x, 2.1, z); return q; })), glow(color, 3.2));
      const crownM = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2, 1.9, 28), darkPanel);
      crownM.position.y = 1;
      const tassel = new THREE.Mesh(framework([[[0, 2.25, 0], [2.7, 2.25, 2.7], 0.05], [[2.7, 2.25, 2.7], [2.75, 0.7, 2.75], 0.05]], 8), glow('#ffd166', 3));
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.24, 0.7, 12), glow('#ffd166', 2.4));
      knob.position.set(2.75, 0.45, 2.75);
      cap.add(board, edge, crownM, tassel, knob);
      cap.position.y = top + 0.9;
      g.add(cap);
      animated.push((t) => (cap.rotation.y = Math.PI / 4 + Math.sin(t * 0.5) * 0.18));
    },
  };

  function buildProjects() {
    const d = districtById('projects');
    const z = d.z;
    gateway(z + 50, d.name.toUpperCase(), d.color, `${P.projects.length} REAL PROJECTS · TAP A LANDMARK`);
    reserve(-1, z + 56, z - 56);
    reserve(1, z + 56, z - 56);
    roadText('PROJECTS', z + 40, { width: 10.4, height: 3.8 });
    const look = {
      jarvis: ['glass', 25], portfolio: ['glass', 24], freshlink: ['concrete', 17.5], voiceshield: ['ribbon', 20.7], caselink: ['concrete', 20.7], 'psit-erp': ['brick', 19],
    };
    const lzs = [z + 36, z + 20, z + 4, z - 12, z - 28, z - 44];
    const used = { '-1': [], 1: [] };
    P.projects.forEach((p, i) => {
      const side = i % 2 ? 1 : -1;
      const lz = lzs[i] ?? z - 44 - (i - 5) * 16;
      const [style, h] = look[p.id] || look.caselink;
      const face = 14.4;
      let top;
      let cx = side * (face + 5.4);
      if (p.id === 'jarvis') {
        // a twelve-sided glass tower
        const R = 6.72;
        cx = side * (face + R);
        const lk = city.lookOf('glass', { lit: 0.62 });
        const floors = 6;
        city.begin(lz, { x: cx, z: lz, w: 12.4, d: 12.4, h: 4.2 + floors * 3.3, bays: 3, floors, sx: 1.15, y0: 4.2, side, look: lk });
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          const px = cx + Math.sin(a) * R;
          const pz = lz + Math.cos(a) * R;
          city.put(k % 3 === 0 ? 'lobby' : 'shop_c', px, 0, pz, a, lk, { room: k % 3 === 0 ? ROOMS.stairs : ROOMS.electro, lit: 1, sign: 33, cell: k < 3 ? 240 + k : undefined });
          for (let f = 0; f < floors; f++) city.put('cw_a', px, 4.2 + f * 3.3, pz, a, lk, { cell: k < 3 ? k + f * 8 : undefined });
          city.put('parapet', px, 4.2 + floors * 3.3, pz, a, lk);
        }
        city.end();
        top = 4.2 + floors * 3.3;
        const core = city.solid(new THREE.CylinderGeometry(6.5, 6.5, top, 12), { part: 1, trim: 2, tint: '#8f9296' });
        core.position.set(cx, top / 2, lz);
        core.rotation.y = Math.PI / 12;
        scene.add(core);
        used[side].push([lz - 7.2, lz + 7.2]);
      } else {
        const b = city.building({ x: cx, z: lz, w: 10.8, d: 14.4, h, side, style, ground: ['shop_c', 'lobby', 'shop_a', 'shop_c'], shops: ['electro', 'electro', 'cafe', 'books'], look: { lit: 0.62 }, gear: false });
        top = b.H;
        crown(b, d.color, 1.8);
        used[side].push([lz - 7.2, lz + 7.2]);
      }
      const g = new THREE.Group();
      g.userData.live = true;
      (emblems[p.id] || emblems.caselink)(g, top, d.color, side);
      g.position.set(cx, 0, lz);
      scene.add(g);
      const fx = side * face;
      const off = style === 'ribbon' ? 0.85 : 0.5;
      sign(p.sign, { x: fx, y: 5.35, z: lz, side, w: 11, h: 1.5, color: d.color, off });
      const ph = listTexture([p.tagline], { color: d.color, w: 1024, h: 640, title: p.title.toUpperCase() });
      const scr = screenOn(ph, 10.4, 6.5, fx, 9.75, lz, side, { off, power: 1.35, pitch: 40, depth: 0.3, border: 0.14, spill: '#cfe0ff' });
      if (p.image) imageJobs.push([p.image, scr.screen.material, 1.05]);
      const pick = { district: 'projects', item: p.id };
      hit(cx, top / 2, lz, 12, top, 14, pick);
      billboard({ x: side * 12.0, z: lz + 8.6, side, title: p.title.toUpperCase(), sub: p.tagline.toUpperCase(), tag: `PROJECT ${String(i + 1).padStart(2, '0')}`, color: d.color, w: 6.6, h: 3.0, y: 3.2, pick });
      anchors.push({ z: lz + 4, label: p.title, open: () => open.project(p.id), item: true });
    });
    for (const side of [-1, 1]) {
      const u = used[side].sort((a, b) => b[1] - a[1]);
      let from = z + 56;
      for (const [lo, hi] of [...u, [z - 56, z - 56]]) {
        if (from - hi > 7.5) fillSide(side, from - 0.2, hi + 0.3, side < 0 ? ['stucco', 'brick', 'plaster'] : ['plaster', 'stucco', 'oldbrick'], { h: 11, vary: 5, face: 15.6 });
        from = lo;
      }
    }
    anchors.push({ z: z + 44, label: d.name, open: () => open.section('projects') });
  }

  function buildCertificates() {
    const d = districtById('certificates');
    const z = d.z;
    const counts = ['Course', 'Job Simulation', 'Hackathon']
      .map((t) => [P.certificates.filter((c) => c.type === t).length, t === 'Job Simulation' ? 'SIMULATIONS' : `${t.toUpperCase()}S`])
      .filter(([n]) => n)
      .map(([n, l]) => `${n} ${l}`)
      .join(' · ');
    gateway(z + 30, d.name.toUpperCase(), d.color, counts);
    reserve(-1, z + 36, z - 38);
    reserve(1, z + 36, z - 38);
    roadText('CERTIFIED', z + 18, { width: 10, height: 3.4, color: '#f0eaff' });
    // the plaza opens the street up; a wall of older buildings closes it at the back
    for (const side of [-1, 1]) {
      fillSide(side, z + 36, z - 38, side < 0 ? ['stucco', 'brick', 'plaster', 'stucco'] : ['plaster', 'stucco', 'oldbrick', 'brick'], { h: 13, vary: 9, face: 31 });
      const ring = new THREE.Mesh(new THREE.RingGeometry(7.5, 7.62, 96), glow(d.color, 3));
      ring.rotation.x = -Math.PI / 2;
      mount(ring, side * 23.5, K + 0.012, z - 1);
      ring.rotation.set(-Math.PI / 2, 0, 0);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.3; props.tree(i % 2 ? 'c' : 'a', side * 25.6 + Math.cos(a) * 4 * (side < 0 ? 1 : -1), K, z - 1 + Math.sin(a) * 25, 0.85); }
      for (const dz of [-14, 13]) props.put('bench', side * 20.5, K, z + dz, side < 0 ? Math.PI / 2 : -Math.PI / 2);
    }

    // trophy: turned bronze cup on a stone plinth
    const prof = [[0, 0], [1.55, 0], [1.6, 0.14], [1.5, 0.3], [0.95, 0.46], [0.5, 0.9], [0.34, 1.6], [0.3, 2.5], [0.42, 2.9], [0.3, 3.1], [0.52, 3.35], [1.25, 3.85], [1.85, 4.7], [2.16, 5.9], [2.24, 7.0], [2.34, 7.12], [2.3, 7.24], [2.16, 7.2], [2.06, 6.6], [1.74, 5.1], [1.1, 4.2], [0, 3.95]].map(([x, y]) => new THREE.Vector2(x, y));
    const gold = new THREE.MeshPhysicalMaterial({ color: '#c98a2b', metalness: 1, roughness: 0.2, clearcoat: 0.4, clearcoatRoughness: 0.1, envMapIntensity: 1.25 });
    const cup = new THREE.Group();
    cup.userData.live = true;
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof, 72), gold);
    bowl.castShadow = true;
    cup.add(bowl);
    for (const s of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3([[1.95, 6.5, 0], [2.9, 6.75, 0], [3.35, 5.9, 0], [2.95, 4.9, 0], [2.0, 4.55, 0], [1.45, 4.25, 0]].map(([x, y, q]) => new THREE.Vector3(x * s, y, q)));
      cup.add(new THREE.Mesh(new THREE.TubeGeometry(c, 40, 0.15, 12), gold));
    }
    const pl = [];
    for (const [r, h, y] of [[2.9, 0.3, 0.15], [2.5, 0.25, 0.42], [2.1, 1.7, 1.4], [2.35, 0.25, 2.37]]) { const g = new THREE.CylinderGeometry(r, r, h, 40); g.translate(0, y, 0); pl.push(g); }
    const plinth = city.solid(mergeGeometries(pl), { part: 1, trim: 2, tint: '#d8d2c6' });
    plinth.position.set(-23.5, K, z - 1);
    scene.add(plinth);
    cup.position.set(-23.5, K + 2.5, z - 1);
    cup.scale.setScalar(0.92);
    scene.add(cup);
    animated.push((t) => (cup.rotation.y = t * 0.3));
    hit(-23.5, 5, z - 1, 5, 10, 5, { district: 'certificates' });
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; const l = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 12), glow('#ffe0b0', 14)); mount(l, -23.5 + Math.cos(a) * 3.5, K + 0.03, z - 1 + Math.sin(a) * 3.5); }
    features.push({ z, pos: [-19.6, 3.2, z + 2.4], color: '#ffd9a6', intensity: 46 });
    // opposite: water-black reflecting disc with the count of certificates
    const count = letters(String(P.certificates.length), { h: 5, maxWidth: 9, color: d.color, power: 2.2, depth: 0.6 });
    mount(count, 23.5, K + 4.1, z - 1, facing(1, 0.5));
    const cl = letters('CERTIFICATES', { h: 0.8, maxWidth: 7.4, color: '#ffffff', power: 1.8, depth: 0.16 });
    mount(cl, 23.5, K + 0.85, z - 1, facing(1, 0.5));
    const disc = city.solid(new THREE.CylinderGeometry(4.4, 4.5, 0.4, 64), { part: 1, trim: 2, tint: '#a9a59c' });
    disc.position.set(23.5, K + 0.2, z - 1);
    scene.add(disc);

    // one lit frame per certificate, showing the real document
    const n = P.certificates.length;
    const step = Math.min(11, 60 / Math.ceil(n / 2));
    P.certificates.forEach((c, i) => {
      const side = i % 2 ? 1 : -1;
      const mz = z + 20 - Math.floor(i / 2) * step - (side > 0 ? step / 2 : 0);
      const x = side * 14.6;
      const g = new THREE.Group();
      const base = city.solid(new THREE.BoxGeometry(8.0, 0.42, 1.1), { part: 1, trim: 2, tint: '#a8a49a' });
      base.position.y = 0.21;
      const bars = [];
      for (const s of [-1, 1]) bars.push([[s * 3.86, 0.4, -0.16], [s * 3.86, 8.15, -0.16], 0.09], [[s * 3.86, 0.4, -0.9], [s * 3.86, 4.4, -0.2], 0.05]);
      bars.push([[-3.86, 8.1, -0.16], [3.86, 8.1, -0.16], 0.07]);
      const fr = new THREE.Mesh(framework(bars, 10), steel);
      fr.castShadow = true;
      const ph = listTexture([c.issuer.toUpperCase(), c.date ? `~${c.date}` : ''].filter(Boolean), { color: d.color, w: 1000, h: 707, title: c.title.toUpperCase() });
      ph.anisotropy = aniso;
      const p = ledPanel(ph, 7.2, 5.09, { power: 1.15, depth: 0.2, border: 0.1, pitch: 140 });
      p.group.position.set(0, 5.05, 0);
      const cap = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 0.86), ledMaterial(textTexture(c.title.toUpperCase(), { w: 1024, h: 122, color: '#ffffff', bg: '#120e1c', scale: 0.66 }), { power: 1.7, pitch: 140 }));
      cap.position.set(0, 1.62, 0.09);
      const capB = new THREE.Mesh(new THREE.BoxGeometry(7.4, 1.0, 0.16), darkPanel);
      capB.position.set(0, 1.62, 0);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(7.4, 0.045, 0.05), glow(d.color, 4.5));
      strip.position.set(0, 7.86, 0.13);
      g.add(base, fr, p.group, capB, cap, strip);
      g.position.set(x, K, mz);
      g.rotation.y = facing(side, 0.55);
      scene.add(g);
      addSpill({ x: side * 13.8, y: 3, z: mz + 1.5, w: 5, h: 2.4, color: new THREE.Color(0.9, 0.86, 1.0), gain: 0.7 });
      imageJobs.push([c.image, p.screen.material, 0.82]);
      hit(x, K + 4.4, mz, 7.6, 7.6, 0.6, { district: 'certificates', cert: i }, g.rotation.y);
      anchors.push({ z: mz, label: c.title, open: () => open.certificate(i), item: true });
    });
    anchors.push({ z: z + 26, label: d.name, open: () => open.section('certificates') });
  }

  function buildExperience() {
    const d = districtById('experience');
    const z = d.z;
    gateway(z + 30, d.name.toUpperCase(), d.color, 'HACKATHONS & COMPETITIONS');
    reserve(-1, z + 34, z - 34);
    reserve(1, z + 34, z - 34);
    roadText('HACKATHON ROW', z + 18, { width: 11, height: 3.0, color: '#e4fff6' });
    const spots = [{ side: -1, dz: 10, h: 27, style: 'ribbon' }, { side: 1, dz: 0, h: 24, style: 'glass' }, { side: -1, dz: -20, h: 21, style: 'concrete' }];
    const F = city.FACE_X;
    P.experience.forEach((x, i) => {
      const s = spots[i] || spots[spots.length - 1];
      const bz = z + s.dz;
      const b = city.building({ x: s.side * (F + 7.2), z: bz, w: 14.4, d: 18, h: s.h, side: s.side, style: s.style, ground: ['shop_a', 'shop_c', 'lobby', 'shop_a', 'shop_c'], shops: ['electro', 'electro', 'cafe', 'electro', 'books'], look: { lit: 0.86 }, gear: false });
      crown(b, d.color);
      const off = s.style === 'ribbon' ? 0.85 : 0.5;
      sign(x.sign, { x: b.fx, y: b.H - 2.6, z: bz, side: s.side, w: 15.4, h: 3.4, color: d.color, sub: x.host.toUpperCase(), off, power: 3 });
      sign(x.role.toUpperCase(), { x: b.fx, y: 5.0, z: bz, side: s.side, w: 12, h: 1.15, color: '#d2fff1', off, power: 2 });
      hit(b.fx, b.H / 2, bz, 1.6, b.H, 18, { district: 'experience' });
    });
    fillSide(-1, z + 34, z + 19.2, ['stucco', 'brick'], { h: 13 });
    fillSide(-1, z + 0.8, z - 10.8, ['plaster'], { h: 13 });
    fillSide(-1, z - 29.2, z - 34, ['stucco'], { h: 12 });
    fillSide(1, z + 34, z + 9.2, ['plaster', 'stucco'], { h: 12 });
    fillSide(1, z - 9.2, z - 34, ['brick', 'stucco'], { h: 12 });
    anchors.push({ z, label: d.name, open: () => open.section('experience') });
  }

  function buildContact() {
    const d = districtById('contact');
    const z = d.z;
    const gz = z - 19; // centre of the workshop
    reserve(-1, z + 30, z - 40);
    reserve(1, z + 30, z - 40);
    roadText('PARK HERE', z + 7.4, { width: 6.6, height: 2.8, x: 0, color: '#ffe2b4' });
    fillSide(-1, z + 30, z + 2, ['stucco', 'plaster', 'brick'], { h: 13 });
    fillSide(1, z + 30, z + 2, ['brick', 'stucco', 'plaster'], { h: 13 });

    // forecourt and workshop shell: 34 m wide, a 12.6 m door, 20 m deep
    const con = { part: 1, trim: 3, tint: '#c9c4b8' };
    const parts = [];
    const add = (sx, sy, sz, x, y, zz) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, zz); parts.push(g); };
    add(44, 0.3, 26, 0, -0.16, gz - 2);
    add(10.7, 11.4, 0.5, -11.65, 5.7, gz + 9.8);
    add(10.7, 11.4, 0.5, 11.65, 5.7, gz + 9.8);
    add(34, 3.6, 0.5, 0, 9.6, gz + 9.8);
    add(0.5, 11.4, 20, -16.75, 5.7, gz);
    add(0.5, 11.4, 20, 16.75, 5.7, gz);
    for (const x of [-16.6, -6.55, 6.55, 16.6]) add(0.9, 12.2, 0.9, x, 6.1, gz + 10.1);
    add(35, 0.5, 21.6, 0, 11.6, gz);
    add(35.4, 0.35, 0.7, 0, 12.1, gz + 10.3);
    const shell = city.solid(mergeGeometries(parts), con);
    scene.add(shell);
    // ribbed metal cladding either side of the door
    const ribs = [];
    for (const s of [-1, 1]) for (let i = 0; i < 38; i++) { const g = new THREE.BoxGeometry(0.12, 7.2, 0.08); g.translate(s * (7.25 + i * 0.24), 4.0, gz + 10.1); ribs.push(g); }
    const clad = city.solid(mergeGeometries(ribs), { part: 2, frame: 0 });
    scene.add(clad);

    // interior: bright, with a tidy tool wall, benches, tyres and a car under repair
    const wallMat = new THREE.MeshStandardMaterial({ color: '#8f8a80', roughness: 0.85, emissive: '#ffcf96', emissiveIntensity: 0.05 });
    const inside = [];
    const ib = (sx, sy, sz, x, y, zz) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, zz); inside.push(g); };
    ib(33, 11, 0.2, 0, 5.6, gz - 9.6);
    ib(0.2, 11, 19, -16.4, 5.6, gz);
    ib(0.2, 11, 19, 16.4, 5.6, gz);
    ib(33, 0.2, 19, 0, 11.2, gz);
    const inner = new THREE.Mesh(mergeGeometries(inside), wallMat);
    inner.receiveShadow = true;
    scene.add(inner);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(33, 20), new THREE.MeshStandardMaterial({ color: '#4d4b48', roughness: 0.22, metalness: 0.0, emissive: '#ffcf96', emissiveIntensity: 0.05 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    mount(floor, 0, 0.012, gz);
    floor.rotation.set(-Math.PI / 2, 0, 0);
    const kit = [];
    const kb = (sx, sy, sz, x, y, zz) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, zz); kit.push(g); };
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { kb(1.9, 0.95, 0.75, s * (3.2 + i * 2.1), 0.5, gz - 9.0); kb(1.95, 0.06, 0.82, s * (3.2 + i * 2.1), 1.0, gz - 9.0); for (let q = 0; q < 3; q++) kb(1.6, 0.03, 0.03, s * (3.2 + i * 2.1), 0.3 + q * 0.26, gz - 8.6); }
    scene.add(Object.assign(new THREE.Mesh(mergeGeometries(kit), new THREE.MeshStandardMaterial({ color: '#8c1a14', roughness: 0.32, metalness: 0.45, emissive: '#5a0f0a', emissiveIntensity: 0.25 })), { castShadow: true }));
    const tools = [];
    for (let i = 0; i < 46; i++) { const g = new THREE.BoxGeometry(0.05 + rnd() * 0.05, 0.35 + rnd() * 0.6, 0.05); g.translate(-9.8 + i * 0.43 + rnd() * 0.1, 2.5 + rnd() * 0.4, gz - 9.42); tools.push(g); }
    const tyre = (x, y, zz) => { const g = new THREE.TorusGeometry(0.3, 0.13, 12, 28); g.rotateX(Math.PI / 2); g.translate(x, y, zz); return g; };
    scene.add(new THREE.Mesh(mergeGeometries(tools), steel));
    const rubber = [];
    for (const [x, zz, n] of [[-14.6, gz - 7.4, 5], [-13.7, gz - 7.6, 4], [14.4, gz - 7.2, 5], [13.5, gz - 7.7, 3], [-14.9, gz + 6.6, 4]]) for (let i = 0; i < n; i++) rubber.push(tyre(x, 0.14 + i * 0.255, zz));
    scene.add(new THREE.Mesh(mergeGeometries(rubber), new THREE.MeshStandardMaterial({ color: '#0e0e0f', roughness: 0.8 })));
    const lift = framework([[[-13.2, 0, gz + 1], [-13.2, 3.6, gz + 1], 0.16], [[-9.4, 0, gz + 1], [-9.4, 3.6, gz + 1], 0.16], [[-13.2, 1.25, gz + 1], [-9.4, 1.25, gz + 1], 0.09], [[-13.2, 3.55, gz + 1], [-9.4, 3.55, gz + 1], 0.07]], 10);
    scene.add(new THREE.Mesh(lift, new THREE.MeshStandardMaterial({ color: '#c98a00', roughness: 0.4, metalness: 0.4, emissive: '#5a3c00', emissiveIntensity: 0.2 })));
    for (const zz of [-6, -1, 4]) for (const x of [-10.5, 0, 10.5]) { mount(new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.08, 0.22), glow('#fff0d6', 11)), x, 10.4, gz + zz); }
    // painted dado, shelving with parts boxes, a workshop sign and a car up on the lift
    const dado = [];
    for (const [sx, sz, x, zz] of [[33, 0.06, 0, gz - 9.47], [0.06, 19, -16.27, gz], [0.06, 19, 16.27, gz]]) { const g = new THREE.BoxGeometry(sx, 1.5, sz); g.translate(x, 0.75, zz); dado.push(g); }
    scene.add(new THREE.Mesh(mergeGeometries(dado), new THREE.MeshStandardMaterial({ color: '#2a2f38', roughness: 0.4 })));
    const racks = [];
    for (const s of [-1, 1]) for (let r = 0; r < 4; r++) for (let q = 0; q < 2; q++) racks.push([[s * 15.9, 1.9 + r * 0.95, gz - 7.5 + q * 7.4], [s * 15.9, 1.9 + r * 0.95, gz - 1.2 + q * 7.4], 0.05]);
    scene.add(new THREE.Mesh(framework(racks), steel));
    const crates = [];
    const tones = [];
    for (const s of [-1, 1]) for (let r = 0; r < 4; r++) for (let k = 0; k < 17; k++) { if (rnd() < 0.2) continue; const h = 0.3 + rnd() * 0.42; const g = new THREE.BoxGeometry(0.5, h, 0.4 + rnd() * 0.3); g.translate(s * 15.85, 1.95 + r * 0.95 + h / 2, gz - 7.4 + k * 0.82); crates.push(g); const c = new THREE.Color().setHSL([0.02, 0.08, 0.58, 0.33, 0.11][Math.floor(rnd() * 5)], 0.35 + rnd() * 0.3, 0.16 + rnd() * 0.2); tones.push([c, g.attributes.position.count]); }
    const cr = mergeGeometries(crates);
    cr.setAttribute('color', new THREE.Float32BufferAttribute(tones.flatMap(([c, n]) => Array.from({ length: n }, () => [c.r, c.g, c.b]).flat()), 3));
    scene.add(new THREE.Mesh(cr, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 })));
    mount(letters('PK WORKSHOP', { h: 1.0, maxWidth: 12, color: '#ff5a3c', power: 2.4, depth: 0.1 }), 0, 6.3, gz - 9.4);
    const project = makeCar('#1c4d8f');
    project.position.set(-11.3, 1.34, gz + 1);
    project.rotation.y = Math.PI;
    scene.add(project);
    const second = makeCar('#c9ccd0');
    second.position.set(10.6, 0.01, gz - 0.6);
    second.rotation.y = 2.75;
    scene.add(second);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(12.4, 0.1, 0.12), glow(d.color, 5));
    mount(strip, 0, 7.72, gz + 10.3);
    features.push({ z, pos: [0, 8.2, gz + 1], color: '#ffd7a0', intensity: 170 });
    for (const x of [-4, 0, 4]) addSpill({ x, y: 3, z: gz + 9.4, w: 5, h: 5, color: new THREE.Color(1.7, 1.25, 0.8), gain: 1 });

    const zf = gz + 10.12;
    const neon = letters('CONTACT GARAGE', { h: 1.9, maxWidth: 24, color: d.color, power: 3.2, depth: 0.3 });
    mount(neon, 0, 10.1, zf + 0.35);
    screenOnFlat(textTexture(P.contact.email.toUpperCase(), { w: 2048, h: 120, bg: '#0d0a06', color: '#ffe7c4', family: MONO, weight: 700, scale: 0.74 }), 13, 0.76, 0, 8.3, zf + 0.42);
    hit(0, 9.6, zf + 0.2, 34, 3.6, 0.8, { district: 'contact' });
    const roofT = letters(P.contact.heading.replace(/[.]/g, '').toUpperCase(), { h: 1.7, maxWidth: 30, color: '#53d6ff', power: 3, depth: 0.25 });
    mount(roofT, 0, 14.4, gz + 8.6);
    const rb = [];
    const rw = roofT.userData.width;
    for (let i = 0; i <= 8; i++) { const x = -rw / 2 + (rw * i) / 8; rb.push([[x, 11.8, gz + 8.5], [x, 15, gz + 8.5], 0.06], [[x, 11.8, gz + 7.2], [x, 14.2, gz + 8.45], 0.04]); }
    scene.add(new THREE.Mesh(framework(rb), steel));
    for (const [t, sub, x] of [P.contact.github && ['GITHUB', P.contact.github.replace('https://', '').toUpperCase(), -11.7], P.contact.linkedin && ['LINKEDIN', 'CONNECT WITH ME', 11.7]].filter(Boolean)) {
      const s = sign(t, { x, y: 5.2, z: zf + 0.3, side: 0, w: 7.4, h: 2.6, color: d.color, sub, ry: 0 });
      void s;
      hit(x, 5.2, zf + 0.3, 7.4, 2.6, 0.6, { district: 'contact' });
    }
    for (const x of [-7.6, 7.6]) props.put('bollard', x, 0, gz + 12.2);
    for (const [x, zz] of [[-6.8, 13.4], [6.9, 13.1], [-7.4, 14.4]]) props.put('cone', x, 0, gz + zz);
    anchors.push({ z, label: d.name, open: () => open.section('contact') });
  }
  function screenOnFlat(tex, w, h, x, y, z) {
    tex.anisotropy = aniso;
    const p = ledPanel(tex, w, h, { power: 1.9, depth: 0.16, border: 0.06, pitch: 80 });
    return mount(p.group, x, y, z);
  }

  buildStart();
  buildEducation();
  buildSkills();
  buildProjects();
  buildCertificates();
  buildExperience();
  buildContact();

  function loadImages(loader = new THREE.TextureLoader()) {
    return Promise.all(imageJobs.map(([url, mat, power]) => loader.loadAsync(url).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = aniso;
      mat.map?.dispose();
      mat.map = t;
      mat.userData.power.value = power;
      mat.needsUpdate = true;
    }).catch(() => null)));
  }
  void SANS;
  void U;
  return { pickables, animated, anchors, features, loadImages };
}
