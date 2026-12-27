// Other cars: detailed bodies drawn with instancing. The same shell stands in for the hero car in the road's reflection.
import * as THREE from 'three';
import { CITY, patchMaterial, U } from './light.js';
import { MAIN_ONLY, MIRROR_ONLY } from './ground.js';

const PAINTS = ['#0d0f12', '#c9ccd0', '#8c9096', '#3a0a0c', '#0f2240', '#e6e4de', '#1c2b24', '#5a5e63', '#7a1212', '#b8a88a', '#20242a', '#16375e'];

/** Vertex colours carry a code: paint mask, roughness, metalness, light id. */
export function vehicleMaterial({ marker = false } = {}) {
  const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.05 });
  const lights = { uLights: { value: new THREE.Vector3(1, 1, 1) } };
  mat.userData.lights = lights.uLights;
  return patchMaterial(mat, `vehicle-${marker}`, (sh) => {
    Object.assign(sh.uniforms, lights);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aCode; flat varying vec4 vCode; flat varying vec3 vPaint; flat varying float vBrake;\n#ifdef USE_INSTANCING\n attribute vec4 aCar;\n#else\n uniform vec3 uPaint;\n#endif')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCode = aCode;\n#ifdef USE_INSTANCING\n vPaint = aCar.rgb; vBrake = aCar.a;\n#else\n vPaint = uPaint; vBrake = 0.0;\n#endif');
    sh.uniforms.uPaint = { value: mat.userData.paint || new THREE.Color('#a3060f') };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying vec4 vCode; flat varying vec3 vPaint; flat varying float vBrake; uniform vec3 uLights;')
      .replace('#include <map_fragment>', 'float pm = step( 0.5, vCode.r ); float lid = vCode.a; diffuseColor.rgb = mix( vCode.b > 0.85 && vCode.g > 0.1 ? vec3( 0.5 ) : vec3( 0.016 ), vPaint, pm ); if ( lid > 0.1 && lid < 0.3 ) diffuseColor.rgb = vec3( 0.7 );')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vCode.g;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vCode.b * ( 1.0 - pm * 0.35 );')
      .replace('#include <emissivemap_fragment>', `
        if ( lid > 0.3 && lid < 0.5 ) totalEmissiveRadiance = vec3( 0.8, 0.9, 1.0 ) * 22.0 * uLights.x * step( 0.0, vBrake + 0.5 );
        else if ( lid > 0.5 && lid < 0.7 ) totalEmissiveRadiance = vec3( 1.0, 0.018, 0.012 ) * ( 2.6 * uLights.y + 9.0 * max( vBrake, 0.0 ) ) * step( 0.0, vBrake + 0.5 );
        else if ( lid > 0.7 ) totalEmissiveRadiance = vec3( 1.0, 0.32, 0.02 ) * 0.5 * uLights.z * step( 0.0, vBrake + 0.5 );`)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.clearcoat *= max( pm, step( vCode.g, 0.09 ) );');
    if (marker) sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 0.25;');
  });
}

export function codeGeometry(geo) {
  if (!geo.getAttribute('aCode')) {
    geo.setAttribute('aCode', geo.getAttribute('color'));
    geo.deleteAttribute('color');
  }
  return geo;
}

/** Stand-in for the hero car, seen only by the mirror camera. */
export function mirrorCar(geo, paint) {
  const mat = vehicleMaterial();
  mat.userData.paint = new THREE.Color(paint);
  const m = new THREE.Mesh(codeGeometry(geo), mat);
  m.layers.set(MIRROR_ONLY);
  return m;
}

/** Moving cars on the cross streets plus parked cars: a good body up close, a light one further off. */
export function createTraffic(scene, geoNear, geoFar, rnd) {
  const parked = [];
  for (const cz of CITY.CROSS) {
    for (const dir of [-1, 1]) {
      for (let x = 17; x < 130; x += 5.4 + rnd() * 7) {
        if (rnd() < 0.3) continue;
        const s = rnd() < 0.5 ? -1 : 1;
        parked.push({ x: dir * x, z: cz + s * 4.85, yaw: ((s * dir > 0 ? 1 : -1) * Math.PI) / 2 + (rnd() - 0.5) * 0.04, brake: -1 });
      }
    }
  }
  const moving = [];
  CITY.CROSS.forEach((cz) => {
    for (const dir of [1, -1]) for (let k = 0; k < 2; k++) moving.push({ x: (rnd() - 0.5) * 380, z: cz - dir * 1.9, dir, cz, v: 0, brake: 0, speed: 9 + rnd() * 6, yaw: (-dir * Math.PI) / 2 });
  });
  const cars = [...parked, ...moving];
  for (const c of cars) {
    c.paint = new THREE.Color(PAINTS[Math.floor(rnd() * PAINTS.length)]);
    c.size = new THREE.Vector3(0.92 + rnd() * 0.08, 0.98 + rnd() * 0.3, 0.9 + rnd() * 0.12); // proportions vary, so the street does not repeat one car
  }
  const mat = vehicleMaterial();
  const make = (geo, shadow) => {
    codeGeometry(geo);
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.attributes[k]);
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cars.length * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aCar', a);
    const m = new THREE.InstancedMesh(g, mat, cars.length);
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.castShadow = shadow;
    m.receiveShadow = true;
    m.frustumCulled = false;
    m.count = 0;
    scene.add(m);
    return { m, a, n: 0 };
  };
  const near = make(geoNear, true);
  const far = make(geoFar, false);
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const P = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0);
  const add = (set, c) => {
    set.m.setMatrixAt(set.n, M.compose(P.set(c.x, 0, c.z), Q.setFromAxisAngle(UP, c.yaw), c.size));
    set.a.setXYZW(set.n, c.paint.r, c.paint.g, c.paint.b, c.brake);
    set.n++;
  };
  return {
    material: mat,
    update(dt, player, camZ = player.z, dir = -1) {
      for (const c of moving) {
        const close = Math.abs(player.z - c.cz) < 17;
        const before = c.dir > 0 ? c.x < -9.5 && c.x > -24 : c.x > 9.5 && c.x < 24;
        let target = close && before ? 0 : c.speed;
        for (const o of moving) if (o !== c && o.cz === c.cz && o.dir === c.dir && (o.x - c.x) * c.dir > 0 && (o.x - c.x) * c.dir < 8 + c.v) target = Math.min(target, o.v * 0.8);
        c.v += (target - c.v) * Math.min(1, dt * (target < c.v ? 3.2 : 0.9));
        c.brake += ((target < c.v - 0.3 || (target === 0 && c.v < 0.5) ? 1 : 0) - c.brake) * Math.min(1, dt * 10);
        c.x += c.dir * c.v * dt;
        if (c.x > 205) c.x = -205;
        if (c.x < -205) c.x = 205;
      }
      near.n = far.n = 0;
      for (const c of cars) {
        const ahead = (c.z - camZ) * dir;
        if (ahead < -14 || ahead > 300) continue;
        const d = Math.hypot(ahead, c.x);
        // buildings hide the depths of a side street until you are nearly level with it
        if (Math.abs(c.x) > 24 + 900 / Math.max(6, ahead)) continue;
        add(d < 46 ? near : far, c);
      }
      for (const s of [near, far]) {
        s.m.count = s.n;
        s.m.visible = s.n > 0;
        s.a.needsUpdate = true;
        s.m.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
void U;
