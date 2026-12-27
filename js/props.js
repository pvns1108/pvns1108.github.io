// Street furniture, trees, overhead cables. Everything is instanced; lamps and signals carry a live state.
import * as THREE from 'three';
import { CITY, lamps, patchMaterial, U } from './light.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MAIN_ONLY, MIRROR_ONLY } from './ground.js';

const PROP_GLSL = `
  uniform sampler2D tNoise; varying vec3 vWorld; varying vec3 vWN; varying float vAO; flat varying float vMat; flat varying float vState;
  vec3 pGlow; float pRough, pMetal;
  vec3 propSkin() {
    int id = int( vMat * 255.0 + 0.5 ); vec3 n = abs( normalize( vWN ) ); vec2 w = n.y > 0.7 ? vWorld.xz : n.x > n.z ? vWorld.zy : vWorld.xy; vec4 a = texture2D( tNoise, w / 1.7 ), b = texture2D( tNoise, w / 0.35 );
    pGlow = vec3( 0.0 ); pMetal = 0.0; pRough = 0.6; vec3 c;
    if ( id == 0 ) { c = vec3( 0.03, 0.032, 0.036 ); pRough = 0.42; pMetal = 0.55; }
    else if ( id == 1 ) { c = vec3( 0.33, 0.34, 0.35 ) * mix( 0.6, 1.05, b.r ); pRough = mix( 0.34, 0.58, b.g ); pMetal = 0.9; }
    else if ( id == 2 ) { float g = texture2D( tNoise, vec2( w.x / 1.4, w.y / 0.06 ) ).b; c = mix( vec3( 0.11, 0.055, 0.025 ), vec3( 0.23, 0.125, 0.06 ), g ); pRough = 0.5; }
    else if ( id == 3 ) { c = vec3( 0.5 ); pGlow = vec3( 1.0, 0.7, 0.42 ) * 62.0 * vState; }
    else if ( id == 4 ) { c = vec3( 0.34, 0.36, 0.34 ) * mix( 0.6, 1.0, a.r ); pRough = 0.46; }
    else if ( id == 5 ) { float on = step( 1.5, vState ); c = vec3( 0.01, 0.05, 0.03 ); pGlow = vec3( 0.03, 1.0, 0.42 ) * 13.0 * on; pRough = 0.2; }
    else if ( id == 6 ) { float on = step( abs( vState ), 0.25 ); c = vec3( 0.42, 0.022, 0.012 ); pGlow = vec3( 1.0, 0.03, 0.015 ) * 13.0 * on * step( vState, 0.2 ) * step( -0.1, vState ); pRough = 0.35; }
    else if ( id == 7 ) { float on = step( abs( vState - 1.0 ), 0.25 ); c = vec3( 0.12, 0.05, 0.005 ); pGlow = vec3( 1.0, 0.45, 0.03 ) * 12.0 * on; pRough = 0.2; }
    else if ( id == 8 ) { c = vec3( 0.27, 0.262, 0.245 ) * mix( 0.6, 1.08, a.r * 0.6 + b.b * 0.4 ); pRough = 0.86; }
    else if ( id == 9 ) { c = vec3( 0.012 ); pRough = 0.8; }
    else if ( id == 10 ) { c = vec3( 0.62, 0.36, 0.02 ) * mix( 0.6, 1.0, b.r ); pRough = 0.5; }
    else if ( id == 11 ) { c = vec3( 0.66 ) * mix( 0.7, 1.0, b.r ); pRough = 0.4; }
    else if ( id == 12 ) { c = vec3( 0.045, 0.032, 0.02 ) * mix( 0.5, 1.5, b.b ); pRough = 0.95; }
    else { c = vec3( 0.03, 0.12, 0.26 ) * mix( 0.6, 1.1, a.g ); pRough = 0.5; }
    // rust and grime gather low down and in corners
    c *= mix( vec3( 0.5, 0.45, 0.4 ), vec3( 1.0 ), smoothstep( 0.0, 0.5, vWorld.y - 0.16 + a.b * 0.3 ) ); return c * mix( 0.55, 1.0, vAO );
  }`;

function propMaterial(noise) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 });
  const own = { tNoise: { value: noise } };
  return patchMaterial(mat, 'props', (sh) => {
    Object.assign(sh.uniforms, own);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aPart; attribute float aState; varying vec3 vWorld; varying vec3 vWN; varying float vAO; flat varying float vMat; flat varying float vState;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          #ifdef USE_INSTANCING
            mat4 im = modelMatrix * instanceMatrix;
          #else
            mat4 im = modelMatrix;
          #endif
          vWorld = ( im * vec4( transformed, 1.0 ) ).xyz; vWN = mat3( im ) * objectNormal; vAO = aPart.r; vMat = aPart.g; vState = aState;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PROP_GLSL}`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb = propSkin();')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = pMetal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = pGlow;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n iblIrradiance *= vAO; radiance *= mix( 0.3, 1.0, vAO );');
  });
}

/* ---------------- trees ---------------- */
const WIND = `
  vec3 treeWind( vec3 p, float phase, vec3 origin ) { float h = max( p.y - 1.5, 0.0 ) * 0.14; float t = uTime * 0.9 + origin.x * 0.7 + origin.z * 0.31;
    p.x += ( sin( t ) + 0.4 * sin( t * 2.7 + 1.0 ) ) * 0.05 * h * h; p.z += cos( t * 0.8 + 0.7 ) * 0.035 * h * h; p += vec3( sin( uTime * 3.1 + phase * 40.0 ), sin( uTime * 2.6 + phase * 71.0 ), cos( uTime * 3.4 + phase * 53.0 ) ) * 0.018 * step( 0.0001, phase ); return p; }`;
function treeMaterials(tex) {
  const leafMap = tex.leaves;
  const leaf = new THREE.MeshStandardMaterial({ map: leafMap, roughness: 0.6, metalness: 0, alphaTest: 0.4, side: THREE.DoubleSide });
  const bark = new THREE.MeshStandardMaterial({ map: tex.bark, normalMap: tex.barkN, roughness: 0.92, metalness: 0, color: '#b3a596' });
  const vs = (sh, leafy) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aPart; varying vec3 vTree; uniform float uTime; ${WIND}`)
      .replace('#include <begin_vertex>', `vec3 transformed = treeWind( position, ${leafy ? 'aPart.g + 0.001' : '0.0'}, vec3( instanceMatrix[ 3 ][ 0 ], 0.0, instanceMatrix[ 3 ][ 2 ] ) ); vTree = aPart.rgb;`);
  };
  patchMaterial(leaf, 'leaf', (sh) => {
    vs(sh, true);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTree;')
      .replace('#include <map_fragment>', `
        vec4 lt = texture2D( map, vMapUv ); vec2 lx = fwidth( vMapUv ) * 512.0; float lod = max( 0.0, log2( max( lx.x, lx.y ) ) ); lt.a *= 1.0 + lod * 0.28;
        diffuseColor.a = lt.a; diffuseColor.rgb = mix( vec3( dot( lt.rgb, vec3( 0.3, 0.6, 0.1 ) ) ), lt.rgb, 0.72 ) * mix( vec3( 0.52, 0.62, 0.42 ), vec3( 0.78, 0.74, 0.44 ), fract( vTree.g * 7.3 ) ) * mix( 0.5, 0.95, vTree.g );`)
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize( vNormal ); vec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_maps>', `
        #define CITY_LAMP_EXTRA { float back = clamp( - dot( geometryNormal, directLight.direction ) * 0.75 + 0.35, 0.0, 1.0 ); reflectedLight.directDiffuse += directLight.color * vTree.r * back * diffuseColor.rgb * vec3( 1.2, 1.25, 0.55 ) * 0.3183 * 0.55; }
        #include <lights_fragment_maps>
        iblIrradiance *= vTree.r; radiance *= vTree.r * 0.5; reflectedLight.directDiffuse *= mix( 0.35, 1.0, vTree.r ); reflectedLight.directSpecular *= vTree.r * 0.6;`);
  });
  patchMaterial(bark, 'bark', (sh) => {
    vs(sh, false);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTree;').replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n iblIrradiance *= vTree.r; radiance *= vTree.r;');
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: leafMap, alphaTest: 0.35 });
  depth.onBeforeCompile = (sh) => { vs(sh, true); };
  return { leaf, bark, depth };
}

export function createProps(scene, packs, tex, rnd) {
  const mat = propMaterial(tex.noise);
  const buckets = new Map();
  const CH = 60;
  const chunk = (z) => Math.floor((CITY.ROAD_Z0 + 44 - z) / CH);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const geos = new Map();
  const prep = (g) => {
    if (!g.getAttribute('aPart')) {
      g.setAttribute('aPart', g.getAttribute('color'));
      g.deleteAttribute('color');
    }
    return g;
  };
  for (const [n, m] of packs.props.meshes) geos.set(n, prep(m.geometry));
  // mirrored signal, so the arm always reaches over the road
  {
    const g = geos.get('signal').clone();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
    const src = geos.get('signal').attributes.normal;
    const nn = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) nn.set([-src.getX(i), src.getY(i), src.getZ(i)], i * 3);
    g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
    const ix = g.index.array;
    for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 2]; ix[i + 2] = t; }
    geos.set('signal_m', g);
  }

  function put(name, x, y, z, ry = 0, s = 1, state = -1, ref = null) {
    const key = name === 'lamp' || name.startsWith('signal') ? name : `~${chunk(z)}`; // everything else is merged per stretch
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { name, merged: key[0] === '~', items: [] }));
    b.items.push({ name, m: m4.compose(p3.set(x, y, z), q.setFromEuler(e.set(0, ry, 0)), s3.setScalar(s)).clone(), state, ref });
  }

  const T = treeMaterials(tex);
  for (const k of ['a', 'b', 'c']) {
    for (const part of ['bark', 'leaf', 'bark_l', 'leaf_l']) {
      const g = prep(packs.trees.meshes.get(`${k}_${part}`).geometry);
      if (part.startsWith('leaf')) { const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setX(i, Math.min(0.998, Math.max(0.002, u.getX(i))) * 0.5 + (k === 'b' ? 0.5 : 0)); }
      geos.set(`tree_${k}_${part}`, g);
    }
  }
  const forest = { a: [], b: [], c: [] };
  function tree(kind, x, y, z, s = 1) {
    forest[kind].push({ z, m: m4.compose(p3.set(x, y, z), q.setFromEuler(e.set(0, rnd() * 6.28, 0)), s3.set(s * (0.94 + rnd() * 0.12), s, s * (0.94 + rnd() * 0.12))).clone() });
  }

  const lampMesh = { mesh: null, attr: null, order: [] };
  const signals = [];
  const treeSets = [];
  function build() {
    for (const b of buckets.values()) {
      if (!b.merged) continue;
      const parts = b.items.map((it) => {
        const src = geos.get(it.name);
        const g = new THREE.BufferGeometry();
        g.setIndex(src.index);
        for (const k of ['position', 'normal', 'aPart']) g.setAttribute(k, src.attributes[k]);
        const f = g.toNonIndexed();
        const plain = new THREE.BufferGeometry(); // plain float copies: quantised normals cannot be merged after a transform
        for (const k of ['position', 'normal', 'aPart']) { const at = f.attributes[k]; const arr = new Float32Array(at.count * at.itemSize); for (let i = 0; i < at.count; i++) for (let c = 0; c < at.itemSize; c++) arr[i * at.itemSize + c] = at.getComponent(i, c); plain.setAttribute(k, new THREE.BufferAttribute(arr, at.itemSize)); }
        plain.applyMatrix4(it.m);
        plain.setAttribute('aState', new THREE.BufferAttribute(new Float32Array(plain.attributes.position.count).fill(it.state), 1));
        return plain;
      });
      const mesh = new THREE.Mesh(mergeGeometries(parts), mat);
      mesh.geometry.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.layers.set(MAIN_ONLY);
      scene.add(mesh);
    }
    for (const b of buckets.values()) {
      if (b.merged) continue;
      const src = geos.get(b.name);
      const g = new THREE.InstancedBufferGeometry();
      g.index = src.index;
      for (const k of ['position', 'normal', 'aPart']) g.setAttribute(k, src.attributes[k]);
      const st = new THREE.InstancedBufferAttribute(Float32Array.from(b.items, (i) => i.state), 1);
      g.setAttribute('aState', st);
      g.boundingSphere = src.boundingSphere;
      const mesh = new THREE.InstancedMesh(g, mat, b.items.length);
      b.items.forEach((it, i) => mesh.setMatrixAt(i, it.m));
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      if (b.name === 'lamp') Object.assign(lampMesh, { mesh, attr: st, order: b.items.map((i) => i.ref) });
      if (b.name.startsWith('signal')) signals.push({ attr: st, items: b.items });
    }
    for (const [kind, items] of Object.entries(forest)) {
      if (!items.length) continue;
      items.sort((a, b) => b.z - a.z);
      const make = (part, material, layer, shadow) => {
        const im = new THREE.InstancedMesh(geos.get(`tree_${kind}_${part}`), material, items.length);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.frustumCulled = false;
        im.castShadow = shadow;
        im.receiveShadow = true;
        im.count = 0;
        if (part.startsWith('leaf')) im.customDepthMaterial = T.depth;
        if (layer !== undefined) im.layers.set(layer);
        scene.add(im);
        return im;
      };
      treeSets.push({
        items,
        hi: [make('bark', T.bark, MAIN_ONLY, true), make('leaf', T.leaf, MAIN_ONLY, true)],
        lo: [make('bark_l', T.bark, MAIN_ONLY, false), make('leaf_l', T.leaf, MAIN_ONLY, false)],
        mirror: [make('bark_l', T.bark, MIRROR_ONLY, false), make('leaf_l', T.leaf, MIRROR_ONLY, false)],
      });
    }
    buckets.clear();
  }

  /* overhead service cables, sagging from pole to pole */
  function cables(spans) {
    const pos = [];
    const nor = [];
    const idx = [];
    const seg = 10;
    for (const [a, b, sag, r] of spans) {
      const base = pos.length / 3;
      const dir = new THREE.Vector3().subVectors(b, a).normalize();
      const sideV = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
      const upV = new THREE.Vector3().crossVectors(sideV, dir);
      for (let i = 0; i <= seg; i++) {
        const t = i / seg;
        const c = new THREE.Vector3().lerpVectors(a, b, t);
        c.y -= sag * 4 * t * (1 - t);
        for (let k = 0; k < 3; k++) {
          const an = (k / 3) * Math.PI * 2;
          const n = new THREE.Vector3().addScaledVector(sideV, Math.cos(an)).addScaledVector(upV, Math.sin(an));
          pos.push(c.x + n.x * r, c.y + n.y * r, c.z + n.z * r);
          nor.push(n.x, n.y, n.z);
        }
      }
      for (let i = 0; i < seg; i++) for (let k = 0; k < 3; k++) { const k2 = (k + 1) % 3; const p = base + i * 3; idx.push(p + k, p + k2, p + 3 + k, p + k2, p + 3 + k2, p + 3 + k); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    const m = patchMaterial(new THREE.MeshStandardMaterial({ color: '#0a0a0b', roughness: 0.7 }), 'cable', (sh) => {
      // never thinner than a pixel, so distant wires do not shimmer
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed = position + normal * max( 0.0, length( ( modelMatrix * vec4( position, 1.0 ) ).xyz - cameraPosition ) * 0.00042 - 0.008 );');
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.layers.set(MAIN_ONLY);
    scene.add(mesh);
    return mesh;
  }

  /** Furnish both pavements. skip(side, z) keeps landmarks clear. */
  function furnish(skip) {
    const K = CITY.KERB_H;
    for (const l of lamps) put('lamp', l.side * CITY.POLE_X, K, l.z, l.side < 0 ? Math.PI : 0, 1, l.on, l);
    const nearCross = (z, d) => CITY.CROSS.some((c) => Math.abs(z - c) < d);
    for (const l of lamps) {
      const z = l.z - CITY.LAMP_DZ / 2;
      if (nearCross(z, 13) || z < CITY.ROAD_Z1 + 40) continue;
      if (!skip(l.side, z, 'tree')) {
        const k = 'abc'[Math.floor(rnd() * 3)];
        const x = l.side * 8.62;
        put('grate', x, K, z, 0);
        tree(k, x, K, z, 0.86 + rnd() * 0.24);
      }
      if (rnd() < 0.55) put('bin', l.side * 8.3, K, l.z + 1.1, rnd() * 6);
      if (!skip(l.side, z + 4, 'bench') && rnd() < 0.5) put('bench', l.side * 12.55, K, z + 4, l.side < 0 ? Math.PI / 2 : -Math.PI / 2);
      if (!skip(l.side, z - 4, 'bench') && rnd() < 0.24) put('cabinet', l.side * 12.9, K, z - 4, l.side < 0 ? Math.PI / 2 : -Math.PI / 2);
      if (rnd() < 0.16) put('rack', l.side * 8.7, K, z + 4.4, Math.PI / 2);
    }
    for (const cz of CITY.CROSS) {
      put('signal_m', -7.75, K, cz + 7.3, 0, 1, 2, cz);
      put('signal_m', 7.75, K, cz - 7.3, Math.PI, 1, 2, cz);
      for (const s of [-1, 1]) for (const d of [-1, 1]) for (let i = 0; i < 4; i++) put('bollard', s * 7.45, K, cz + d * (7.6 + i * 1.25));
    }
    const spans = [];
    for (const side of [-1, 1]) {
      const L = lamps.filter((l) => l.side === side).sort((a, b) => b.z - a.z);
      for (let i = 1; i < L.length; i++) {
        const a = L[i - 1];
        const b = L[i];
        for (const [dx, y, sag] of [[0.05, 6.35, 0.5], [0.0, 6.2, 0.62], [-0.06, 6.28, 0.42]]) spans.push([new THREE.Vector3(side * (CITY.POLE_X + dx), y + K, a.z), new THREE.Vector3(side * (CITY.POLE_X + dx), y + K, b.z), sag * ((a.z - b.z) / 22), 0.011]);
        if (rnd() < 0.7) spans.push([new THREE.Vector3(side * CITY.POLE_X, 6.3 + K, a.z), new THREE.Vector3(side * 13.5, 5.2 + rnd() * 2.4, a.z - 3 - rnd() * 7), 0.35, 0.009]);
        if (i % 4 === 0 && side < 0) spans.push([new THREE.Vector3(-CITY.POLE_X, 6.5 + K, a.z), new THREE.Vector3(CITY.POLE_X, 6.5 + K, a.z - 11), 0.7, 0.012]);
      }
    }
    return spans;
  }

  let last = -1;
  function update(playerZ) {
    // lamp lanterns follow the shared lamp states
    if (lampMesh.attr) {
      let sum = 0;
      for (const l of lampMesh.order) sum += l.on;
      if (sum !== last) {
        lampMesh.order.forEach((l, i) => lampMesh.attr.setX(i, l.on * l.gain));
        lampMesh.attr.needsUpdate = true;
        last = sum;
      }
    }
    for (const s of signals) {
      let ch = false;
      s.items.forEach((it, i) => {
        const v = Math.abs(playerZ - it.ref) < 80 ? 2 : (Math.floor(U.uTime.value / 9 + it.ref) & 1) ? 0 : 2;
        if (s.attr.getX(i) !== v) { s.attr.setX(i, v); ch = true; }
      });
      if (ch) s.attr.needsUpdate = true;
    }
  }
  /** Full trees near the camera, light ones to 260 m. */
  function updateLOD(z, range = 62, dir = -1) {
    const fill = (meshes, list) => {
      for (const m of meshes) {
        m.count = list.length;
        m.visible = list.length > 0;
        list.forEach((t, i) => m.setMatrixAt(i, t.m));
        m.instanceMatrix.needsUpdate = true;
      }
    };
    for (const s of treeSets) {
      const near = [];
      const mid = [];
      const mir = [];
      for (const t of s.items) {
        const ahead = (t.z - z) * dir;
        if (ahead < -34 || ahead > 270) continue;
        (ahead < range ? near : mid).push(t);
        if (ahead < 130) mir.push(t);
      }
      fill(s.hi, near);
      fill(s.lo, mid);
      fill(s.mirror, mir);
    }
  }
  return { put, tree, build, cables, furnish, update, updateLOD, material: mat, treeMaterials: T };
}
