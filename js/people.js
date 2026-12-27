// People: scanned-style characters (Microsoft Rocketbox, MIT) walking with motion-captured clips.
// Each clip is baked to bone matrices in a texture and played back in the vertex shader, so a whole crowd
// costs one draw call per outfit and no work on the CPU.
import * as THREE from 'three';
import { CITY, patchMaterial, U } from './light.js';

function boneTexture(blob, bones) {
  const w = bones * 3;
  const h = blob.frames;
  const data = new Uint16Array(w * h * 4);
  for (let i = 0; i < blob.data.length; i++) data[i] = THREE.DataUtils.toHalfFloat(blob.data[i]);
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

const SKIN = `
  attribute vec4 aSkinI; attribute vec4 aSkinW; attribute vec4 aAnim; uniform sampler2D tBones; uniform vec2 uClips; uniform float uTime; varying float vKind;
  mat4 boneAt( float b, float f ) { int x = int( b + 0.5 ) * 3; int y = int( f ); vec4 r0 = texelFetch( tBones, ivec2( x, y ), 0 ), r1 = texelFetch( tBones, ivec2( x + 1, y ), 0 ), r2 = texelFetch( tBones, ivec2( x + 2, y ), 0 );
    return mat4( r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0 ); }
  mat4 pose( float f ) { return boneAt( aSkinI.x, f ) * aSkinW.x + boneAt( aSkinI.y, f ) * aSkinW.y + boneAt( aSkinI.z, f ) * aSkinW.z + boneAt( aSkinI.w, f ) * aSkinW.w; }
  // aAnim: phase, cycles per second, walk (1) or idle (0)
  mat4 skinned() {
    float w = aAnim.z; float n0 = uClips.x, n1 = uClips.y; mat4 m = mat4( 0.0 );
    if ( w > 0.001 ) { float f = fract( aAnim.x + aAnim.w ) * n0; float a = floor( f ); m += ( pose( a ) * ( 1.0 - fract( f ) ) + pose( mod( a + 1.0, n0 ) ) * fract( f ) ) * w; }
    if ( w < 0.999 ) { float f = fract( aAnim.x + uTime * aAnim.y ) * n1; float a = floor( f ); m += ( pose( n0 + a ) * ( 1.0 - fract( f ) ) + pose( n0 + mod( a + 1.0, n1 ) ) * fract( f ) ) * ( 1.0 - w ); }
    return m;
  }`;

function personMaterial(map, bones, clips) {
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.82, metalness: 0, alphaTest: 0.42, side: THREE.DoubleSide });
  const own = { tBones: { value: bones }, uClips: { value: clips } };
  const vertex = (sh, first = '') => {
    Object.assign(sh.uniforms, own);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${SKIN}`).replace('#include <begin_vertex>', `${first} vec3 transformed = ( sk * vec4( position, 1.0 ) ).xyz; vKind = aKind;`).replace('attribute vec4 aSkinI;', 'attribute float aKind; attribute vec4 aSkinI;');
  };
  patchMaterial(mat, 'person', (sh) => {
    vertex(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', 'mat4 sk = skinned(); vec3 objectNormal = normalize( mat3( sk ) * normal );');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vKind;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vKind > 0.25 && vKind < 0.75 ? 0.52 : 0.84;');
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: 0.42 });
  depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U); vertex(sh, 'mat4 sk = skinned();'); };
  return { mat, depth };
}

/**
 * assets: { pack, textures: { name: Texture } }
 * Returns the hero character plus a strolling crowd on both pavements.
 */
export function createPeople(scene, assets, rnd, { crowd = 30, avoid = () => false } = {}) {
  const { pack, textures } = assets;
  const meta = pack.meta;
  const clips = new THREE.Vector2(meta.walk, meta.idle);
  const groups = [];
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const S = new THREE.Vector3(1, 1, 1);
  const P = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);

  function make(name, count) {
    const src = pack.meshes.get(name).geometry;
    const g = new THREE.InstancedBufferGeometry();
    g.index = src.index;
    g.setAttribute('position', src.attributes.position);
    g.setAttribute('normal', src.attributes.normal);
    g.setAttribute('uv', src.attributes.uv);
    g.setAttribute('aSkinI', src.attributes.skinIndex);
    g.setAttribute('aSkinW', src.attributes.skinWeight);
    const col = src.attributes.color;
    const kind = new Float32Array(col.count);
    for (let i = 0; i < col.count; i++) kind[i] = col.getY(i);
    g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    const anim = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    anim.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAnim', anim);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.4);
    const { mat, depth } = personMaterial(textures[name], boneTexture(pack.blobs[name], meta.bones), clips);
    const mesh = new THREE.InstancedMesh(g, mat, count);
    mesh.customDepthMaterial = depth;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { mesh, anim, info: meta.people.find((p) => p.name === name) };
  }

  // the driver: one instance steered by the intro
  const d = make('driver', 1);
  const driver = { group: new THREE.Group(), walk: 0, phase: 0, visible: true };
  scene.add(driver.group);

  // pedestrians
  const names = meta.people.map((p) => p.name).filter((n) => n !== 'driver' && textures[n]);
  const per = Math.max(1, Math.ceil(crowd / names.length));
  const walkers = [];
  names.forEach((n) => {
    const g = make(n, per);
    groups.push(g);
    for (let i = 0; i < per; i++) {
      const side = rnd() < 0.5 ? -1 : 1;
      let z = 0;
      for (let t = 0; t < 12; t++) {
        z = CITY.ROAD_Z0 - 4 - rnd() * (CITY.ROAD_Z0 - CITY.ROAD_Z1 - 20);
        if (!avoid(side, z) && !CITY.CROSS.some((c) => Math.abs(c - z) < 9)) break;
      }
      const idle = rnd() < 0.24;
      walkers.push({ g, i, side, x: side * (idle ? 10.6 + rnd() * 1.9 : 9.7 + rnd() * 2.1), z, dir: rnd() < 0.5 ? -1 : 1, v: idle ? 0 : g.info.speed * (0.86 + rnd() * 0.2), phase: rnd(), idle, yaw: rnd() * 6.28, s: 0.96 + rnd() * 0.07 });
    }
  });

  function place(g, i, x, y, z, yaw, s, phase, rate, walk, cyc) {
    g.mesh.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromAxisAngle(UP, yaw), S.setScalar(s)));
    g.anim.setXYZW(i, phase, rate, walk, cyc);
  }
  for (const w of walkers) if (w.idle) w.yaw = w.side < 0 ? Math.PI / 2 + (rnd() - 0.5) * 1.6 : -Math.PI / 2 + (rnd() - 0.5) * 1.6;

  let crowdOn = true;
  /** camZ and dir limit the drawn crowd to the people the camera can see. */
  function update(dt, camZ = 0, dir = -1) {
    for (const g of groups) g.n = 0;
    for (const w of walkers) {
      if (!w.idle) {
        w.z += w.dir * w.v * dt;
        if (w.z > CITY.ROAD_Z0 - 2) w.dir = -1;
        if (w.z < CITY.ROAD_Z1 + 10) w.dir = 1;
        w.phase = (w.phase + (w.v / w.g.info.speed) * dt * 0.93) % 1;
      }
      const ahead = (w.z - camZ) * dir;
      if (!crowdOn || ahead < -9 || ahead > 110) continue;
      let y = CITY.KERB_H;
      const c = CITY.CROSS.find((cz) => Math.abs(cz - w.z) < CITY.CROSS_HALF);
      if (c !== undefined) y = Math.min(CITY.KERB_H, Math.max(0, (Math.abs(c - w.z) - CITY.CROSS_HALF + 0.35) * 0.45));
      place(w.g, w.g.n++, w.x, y, w.z, w.idle ? w.yaw : w.dir > 0 ? 0 : Math.PI, w.s, w.phase, 0.147, w.idle ? 0 : 1, 0);
    }
    for (const g of groups) {
      g.mesh.count = g.n;
      g.mesh.visible = g.n > 0;
      g.mesh.instanceMatrix.needsUpdate = true;
      g.anim.needsUpdate = true;
    }
    d.mesh.visible = driver.visible;
    if (driver.visible) {
      const p = driver.group.position;
      driver.phase = (driver.phase + dt * 0.93 * driver.walk) % 1;
      place(d, 0, p.x, p.y, p.z, driver.group.rotation.y, 1, driver.phase, 0.147, driver.walk, 0);
      d.mesh.instanceMatrix.needsUpdate = true;
      d.anim.needsUpdate = true;
    }
  }
  update(0);
  return { driver, update, walkers, setCrowd(on) { crowdOn = on; } };
}
