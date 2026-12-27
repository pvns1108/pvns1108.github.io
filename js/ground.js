// Streets: scanned asphalt with cracks, patches, polished wheel tracks, worn paint, manholes and rain water;
// a mirror pass gives puddles and wet asphalt real reflections of the city.
import * as THREE from 'three';
import { CITY, patchMaterial } from './light.js';

export const MAIN_ONLY = 1; // layer: skipped by the mirror camera
export const MIRROR_ONLY = 2; // layer: light stand-ins that only the mirror camera sees

/* ---------------- tileable noise, four independent channels ---------------- */
export function noiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) & 0xffff) / 0xffff;
  for (let c = 0; c < 4; c++) {
    const out = new Float32Array(size * size);
    let amp = 1;
    let sum = 0;
    for (const n of c === 2 ? [32, 64, 128] : c === 3 ? [size] : [4, 8, 16, 32, 64]) {
      const g = Float32Array.from({ length: n * n }, rnd);
      const s = size / n;
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const fx = x / s;
          const fy = y / s;
          const x0 = Math.floor(fx);
          const y0 = Math.floor(fy);
          let tx = fx - x0;
          let ty = fy - y0;
          tx = tx * tx * (3 - 2 * tx);
          ty = ty * ty * (3 - 2 * ty);
          const a = g[y0 * n + x0];
          const b = g[y0 * n + ((x0 + 1) % n)];
          const d = g[((y0 + 1) % n) * n + x0];
          const e = g[((y0 + 1) % n) * n + ((x0 + 1) % n)];
          out[y * size + x] += amp * (a + (b - a) * tx + (d - a) * ty + (a - b - d + e) * tx * ty);
        }
      }
      sum += amp;
      amp *= 0.55;
    }
    let mn = 1e9;
    let mx = -1e9;
    for (const v of out) {
      mn = Math.min(mn, v);
      mx = Math.max(mx, v);
    }
    for (let i = 0; i < out.length; i++) data[i * 4 + c] = ((out[i] - mn) / (mx - mn)) * 255;
    void sum;
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/* ---------------- mirror pass ---------------- */
export function createMirror(renderer) {
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  const cam = new THREE.PerspectiveCamera();
  cam.layers.set(0);
  cam.layers.enable(MIRROR_ONLY);
  const uniforms = { tMirror: { value: target.texture }, uMirrorM: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } };
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const flip = new THREE.Matrix4().makeScale(1, -1, 1);
  const plane = new THREE.Plane();
  const up = new THREE.Vector3(0, 1, 0);
  const pt = new THREE.Vector3(0, 0, 0);
  const clip = new THREE.Vector4();
  const q = new THREE.Vector4();
  return {
    target, uniforms, camera: cam, enabled: false,
    setSize(w, h) {
      target.setSize(Math.max(2, Math.floor(w)), Math.max(2, Math.floor(h)));
    },
    set(on) {
      this.enabled = on;
      uniforms.uMirrorOn.value = on ? 1 : 0;
    },
    update(scene, camera) {
      // Reflect the camera through y = 0. The view matrix keeps its handedness by flipping the image instead,
      // which avoids inverting triangle winding: view' = flip * view * reflect.
      cam.matrixAutoUpdate = false;
      cam.matrixWorldAutoUpdate = false;
      const V = cam.matrixWorldInverse.multiplyMatrices(flip, camera.matrixWorldInverse).multiply(flip);
      cam.matrixWorld.copy(V).invert();
      cam.near = camera.near;
      cam.far = camera.far;
      cam.projectionMatrix.copy(camera.projectionMatrix);
      // the image is flipped vertically: mirror the vertical frustum offset too
      cam.projectionMatrix.elements[9] *= -1;
      uniforms.uMirrorM.value.copy(bias).multiply(cam.projectionMatrix).multiply(V);
      // oblique near plane: nothing below the road enters the reflection
      plane.setFromNormalAndCoplanarPoint(up, pt).applyMatrix4(V);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant + 0.02);
      const p = cam.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      p[2] = clip.x;
      p[6] = clip.y;
      p[10] = clip.z + 1 - 0.003;
      p[14] = clip.w;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      const prev = renderer.getRenderTarget();
      const need = renderer.shadowMap.needsUpdate;
      renderer.shadowMap.needsUpdate = false; // reuse last frame's shadow maps
      renderer.setRenderTarget(target);
      renderer.render(scene, cam);
      renderer.setRenderTarget(prev);
      renderer.shadowMap.needsUpdate = need;
    },
  };
}

const MIRROR_GLSL = `
  uniform sampler2D tMirror; uniform mat4 uMirrorM; uniform float uMirrorOn; varying vec4 vMirror;
  float mirrorIGN( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
  // Wet asphalt smears reflections along the line of sight; a puddle keeps them sharp.
  vec3 cityMirror( const in vec3 wn, const in float rough, const in float film ) {
    vec2 uv = vMirror.xy / max( vMirror.w, 1e-4 ) + wn.xz * vec2( 0.05, 0.11 );
    float s = mix( rough * 0.42, 0.004, film ); float lod = mix( 1.0 + rough * 5.5, 0.35, film );
    float j = mirrorIGN( gl_FragCoord.xy + uTime * 60.0 ); vec3 a = vec3( 0.0 ); float n = 0.0;
    for ( int i = 0; i < CITY_MIRROR_TAPS; i ++ ) {
      float t = ( float( i ) + j ) / float( CITY_MIRROR_TAPS ) * 2.0 - 1.0; float k = 1.0 - 0.75 * t * t;
      vec2 o = vec2( t * fract( float( i ) * 0.618 + j ) * 0.12, t * abs( t ) * ( t < 0.0 ? 1.0 : 0.7 ) ) * s;
      a += min( textureLod( tMirror, clamp( uv + o, 0.002, 0.998 ), lod ).rgb, 24.0 ) * k; n += k;
    }
    return a / n;
  }`;

const ROAD_GLSL = `
  uniform sampler2D tAsA; uniform sampler2D tAsN; uniform sampler2D tCrN; uniform sampler2D tNoise; uniform float uTime; uniform float uWet;
  varying vec3 vWorld; varying vec2 vLane; varying float vIsCross;
  float rh( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ); }
  float line( float d, float w ) { float a = fwidth( d ) * 0.75 + 0.004; return 1.0 - smoothstep( w - a, w + a, abs( d ) ); }
  struct Road { vec3 albedo; vec3 normal; float rough; float metal; float film; };
  Road roadSurface() {
    Road R; vec2 q = vWorld.xz; vec4 n1 = texture2D( tNoise, q / 41.0 ), n2 = texture2D( tNoise, q / 13.7 + 0.31 ), n3 = texture2D( tNoise, q / 3.1 );
    vec2 u1 = q / 2.7, u2 = mat2( 0.7986, 0.6018, -0.6018, 0.7986 ) * q / 3.6 + 0.37; float m = smoothstep( 0.4, 0.62, n2.r );
    vec3 A = mix( texture2D( tAsA, u1 ).rgb, texture2D( tAsA, u2 ).rgb, m ); vec3 N = mix( texture2D( tAsN, u1 ).rgb, texture2D( tAsN, u2 ).rgb, m );
    float hgt = N.z; vec2 nxy = ( N.xy * 2.0 - 1.0 ) * 0.85;
    // age: broad tonal drift
    A *= mix( 0.74, 1.3, n1.g ) * mix( 0.86, 1.12, n2.b );
    float across = vLane.x, along = vLane.y, ax = abs( across );
    // utility patches: rectangles of newer, darker asphalt with a tar seam
    float cell = floor( along / 19.0 ); float hs = rh( cell + 3.0 ); float side = hs > 0.5 ? 1.0 : -1.0;
    if ( rh( cell * 1.7 + 9.0 ) > 0.52 ) {
      vec2 pc = vec2( side * ( 1.6 + rh( cell + 5.0 ) * 3.0 ), ( cell + 0.3 + 0.4 * rh( cell + 7.0 ) ) * 19.0 ); vec2 ps = vec2( 0.7 + rh( cell + 11.0 ) * 0.9, 1.1 + rh( cell + 13.0 ) * 3.6 );
      vec2 pd = abs( vec2( across, along ) - pc ) - ps + ( n3.xy - 0.5 ) * 0.09; float sd = max( pd.x, pd.y ); float inside = 1.0 - smoothstep( -0.02, 0.02, sd );
      A = mix( A, vec3( 0.045, 0.045, 0.049 ) * ( 0.75 + 0.6 * hgt ), inside * 0.8 ); A *= 1.0 - 0.7 * line( sd, 0.035 );
    }
    // fatigue cracks, only where the surface has aged
    vec3 C = texture2D( tCrN, q / 5.3 + 0.12 ).rgb; float ck = smoothstep( 0.36, 0.1, C.z ) * smoothstep( 0.5, 0.72, n1.b + n1.r * 0.25 );
    A *= 1.0 - 0.72 * ck; nxy += ( C.xy * 2.0 - 1.0 ) * ck * 0.9;
    // polished wheel tracks and an oil line between them
    float tr = exp( - pow( ( ax - 2.55 ) / 0.36, 2.0 ) ) + exp( - pow( ( ax - 4.45 ) / 0.36, 2.0 ) ); float oil = exp( - pow( ( ax - 3.5 ) / 0.3, 2.0 ) ) * smoothstep( 0.35, 0.8, n2.g );
    A *= 1.0 - 0.13 * tr - 0.3 * oil; float rough = mix( 0.8, 0.64, tr );
    // ---- paint ----
    float junction = 0.0, zebra = 0.0, stopLine = 0.0;
    if ( vIsCross < 0.5 ) {
      for ( int i = 0; i < 6; i ++ ) { float cz = i == 0 ? -48.0 : i == 1 ? -142.0 : i == 2 ? -238.0 : i == 3 ? -365.0 : i == 4 ? -466.0 : -556.0; float d = along - cz;
        junction = max( junction, step( abs( d ), 6.4 ) );
        float zb = step( abs( abs( d ) - 8.6 ), 1.5 ); zebra = max( zebra, zb ); junction = max( junction, step( abs( d ), 11.6 ) );
        stopLine = max( stopLine, line( d - ( across < 0.0 ? 11.1 : -11.1 ), 0.17 ) * step( ax, 6.4 ) * step( 0.25, ax ) ); }
    } else junction = step( abs( along ), 13.0 );
    float edge = vIsCross > 0.5 ? 5.5 : 6.5; float dash = step( fract( along / 9.0 ), 0.34 );
    float pt = max( line( across, 0.075 ) * dash, line( ax - edge, 0.06 ) ) * ( 1.0 - junction );
    pt = max( pt, zebra * ( 1.0 - vIsCross ) * step( ax, 6.3 ) * smoothstep( 0.27, 0.25, abs( fract( across / 1.0 + 0.5 ) - 0.5 ) ) ); pt = max( pt, stopLine );
    float wear = smoothstep( 0.02, 0.5, hgt * 0.75 + n3.r * 0.55 + n2.g * 0.35 - 0.36 - 0.22 * tr ) * ( 1.0 - ck );
    pt *= wear * 0.93; A = mix( A, vec3( 0.5, 0.5, 0.475 ) * mix( 0.7, 1.0, n3.g ), pt ); nxy *= 1.0 - pt * 0.55; rough = mix( rough, 0.55, pt );
    // ---- ironwork ----
    R.metal = 0.0; float mc = floor( along / 47.0 ); vec2 mp = vec2( ( rh( mc + 21.0 ) > 0.5 ? 1.0 : -1.0 ) * 3.5 + ( rh( mc + 23.0 ) - 0.5 ) * 0.8, ( mc + 0.25 + 0.5 * rh( mc + 25.0 ) ) * 47.0 );
    vec2 md = vec2( across, along ) - mp; float mr = length( md );
    if ( mr < 0.55 && vIsCross < 0.5 ) {
      float lid = 1.0 - smoothstep( 0.325, 0.33, mr ), ring = ( 1.0 - smoothstep( 0.385, 0.39, mr ) ) * ( 1.0 - lid ); vec2 g = abs( fract( md * 15.0 ) - 0.5 ); float st = smoothstep( 0.18, 0.24, abs( g.x - g.y ) );
      A = mix( A, vec3( 0.16, 0.13, 0.11 ) * mix( 0.45, 1.0, st ), max( lid, ring ) ); A *= 1.0 - 0.75 * ( smoothstep( 0.012, 0.0, abs( mr - 0.33 ) ) + smoothstep( 0.02, 0.0, abs( mr - 0.4 ) ) );
      R.metal = max( lid, ring ) * 0.85; rough = mix( rough, 0.42, max( lid, ring ) ); nxy = mix( nxy, vec2( st - 0.5 ) * 0.25 * sign( fract( md * 15.0 ) - 0.5 ), lid );
    }
    if ( vIsCross < 0.5 && ax > 6.42 && ax < 6.86 ) { // drain grates in the gutter
      float gc = fract( along / 16.0 ) * 16.0 - 8.0; if ( abs( gc ) < 0.34 ) { float sl = step( 0.45, fract( gc * 11.0 ) ); A = mix( vec3( 0.004 ), vec3( 0.12, 0.115, 0.11 ), sl ); R.metal = 0.8 * sl; rough = 0.45; nxy = vec2( 0.0 ); }
    }
    // ---- water: fills the low ground, the gutters and the hollows between stones ----
    float level = n1.r * 0.62 + n2.g * 0.3 + n3.r * 0.06 + smoothstep( vIsCross > 0.5 ? 4.6 : 5.7, vIsCross > 0.5 ? 5.9 : 6.95, ax ) * 0.3 + ax * 0.008 - tr * 0.035;
    float film = smoothstep( 0.56, 0.625, level - ( hgt - 0.5 ) * 0.07 ) * uWet; float damp = clamp( 0.72 + 0.4 * ( level - 0.45 ) * 2.0, 0.0, 1.0 ) * uWet;
    A *= mix( 1.0, 0.46, damp ); A *= mix( 1.0, 0.5, film ); rough = mix( rough, 0.24 + 0.1 * ( n3.b - 0.5 ) + 0.12 * hgt, damp * ( 1.0 - 0.45 * pt ) ); rough = mix( rough, 0.035, film );
    vec2 rp = ( texture2D( tNoise, q / 1.9 + vec2( uTime * 0.021, uTime * 0.013 ) ).ba - 0.5 ) * 0.012 + ( texture2D( tNoise, q / 0.7 - vec2( uTime * 0.03, 0.0 ) ).bg - 0.5 ) * 0.006;
    nxy = mix( nxy, rp, film );
    R.albedo = A; R.normal = normalize( vec3( nxy.x, sqrt( max( 1.0 - dot( nxy, nxy ), 0.05 ) ), - nxy.y ) ); R.rough = clamp( rough, 0.03, 1.0 ); R.film = film; R.metal *= 1.0 - film; return R;
  }`;

/** Material for the main road and the cross streets. Lane coordinates (across, along) come from the geometry's uv. */
export function roadMaterial(tex, mirror, { mirrorTaps = 9 } = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 });
  const extra = { tAsA: { value: tex.asphalt }, tAsN: { value: tex.asphaltN }, tCrN: { value: tex.crackN }, tNoise: { value: tex.noise }, uWet: { value: 1 } };
  mat.userData.uniforms = extra;
  return patchMaterial(mat, `road-${mirrorTaps}`, (sh) => {
    Object.assign(sh.uniforms, extra, mirror.uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uMirrorM; varying vec4 vMirror; varying vec3 vWorld; varying vec2 vLane; varying float vIsCross; attribute vec3 aLane;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 rw = modelMatrix * vec4( transformed, 1.0 ); vWorld = rw.xyz; vMirror = uMirrorM * rw; vLane = aLane.xy; vIsCross = aLane.z;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROAD_GLSL}\n${MIRROR_GLSL.replaceAll('CITY_MIRROR_TAPS', String(mirrorTaps))}`)
      .replace('#include <map_fragment>', 'Road road = roadSurface(); diffuseColor.rgb = road.albedo;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = road.rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = road.metal;')
      .replace('#include <normal_fragment_maps>', `
        float nd = 1.0 / ( 1.0 + length( vViewPosition ) * 0.03 );
        normal = normalize( mat3( viewMatrix ) * normalize( vec3( road.normal.x * nd, road.normal.y, road.normal.z * nd ) ) );`)
      .replace('#include <lights_fragment_maps>', `
        #define CITY_RADIANCE radiance += uMirrorOn > 0.5 ? cityMirror( road.normal, road.rough, road.film ) : getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
        #include <lights_fragment_maps>
        reflectedLight.directSpecular *= 1.0 - 0.85 * road.film * uMirrorOn;`);
  });
}

function strip(w, l, cross) {
  const g = new THREE.PlaneGeometry(w, l, 1, Math.max(1, Math.round(l / 40)));
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const a = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) a.set([p.getX(i), p.getZ(i), cross ? 1 : 0], i * 3);
  g.setAttribute('aLane', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Pavers, tactile strip and painted kerb stones, mapped in world space. */
export function paveMaterial(tex) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 });
  const extra = { tPvA: { value: tex.paver }, tPvN: { value: tex.paverN }, tNoise: { value: tex.noise }, tCoN: { value: tex.concreteN } };
  return patchMaterial(mat, 'pave', (sh) => {
    Object.assign(sh.uniforms, extra);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWorld; varying vec3 vWN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz; vWN = mat3( modelMatrix ) * objectNormal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tPvA; uniform sampler2D tPvN; uniform sampler2D tNoise; uniform sampler2D tCoN; varying vec3 vWorld; varying vec3 vWN;`)
      .replace('#include <map_fragment>', `
        vec2 q = vWorld.xz; vec4 n1 = texture2D( tNoise, q / 19.0 + 0.4 ), n2 = texture2D( tNoise, q / 4.3 ); float ax = abs( q.x ); bool main_ = ax < 13.6;
        vec3 pN; vec3 A; float pr = 0.72; float top = step( 0.7, normalize( vWN ).y ); float kerb = main_ && ax < 7.17 ? 1.0 : 0.0;
        if ( kerb > 0.5 || top < 0.5 ) { // kerb stones, one metre long, black and yellow
          vec3 c = texture2D( tCoN, vec2( vWorld.z + vWorld.x, vWorld.y * 1.0 + q.x ) / 1.3 ).rgb; pN = vec3( ( c.xy * 2.0 - 1.0 ) * 0.5, 1.0 ); float along = ax < 7.4 ? vWorld.z : vWorld.x; float k = fract( along * 0.5 ); float yellow = step( k, 0.5 );
          float chip = smoothstep( 0.42, 0.6, n2.b * 0.7 + c.z * 0.5 ); A = mix( vec3( 0.022 ), vec3( 0.62, 0.37, 0.025 ), yellow ); A = mix( vec3( 0.22, 0.21, 0.195 ), A, chip * 0.92 ); A *= mix( 0.55, 1.0, smoothstep( 0.0, 0.14, vWorld.y + n2.r * 0.05 ) );
          float jt = min( fract( along ), 1.0 - fract( along ) ); A *= mix( 0.35, 1.0, smoothstep( 0.0, 0.02, jt ) ); pr = 0.5;
        } else {
          vec2 u = q / 1.15; vec3 t = texture2D( tPvA, u ).rgb; vec3 c = texture2D( tPvN, u ).rgb; pN = vec3( ( c.xy * 2.0 - 1.0 ) * 0.9, 1.0 );
          A = t * mix( vec3( 0.86, 0.8, 0.76 ), vec3( 1.12, 1.05, 0.98 ), n1.r ) * mix( 0.72, 1.06, n2.g ); float d = abs( ax - 8.95 );
          if ( main_ && d < 0.2 ) { vec2 g = fract( vec2( q.x * 10.0, q.y * 10.0 ) ) - 0.5; float b = length( g ); float st = smoothstep( 0.34, 0.28, b ); A = mix( vec3( 0.42, 0.27, 0.03 ), vec3( 0.6, 0.4, 0.06 ), st ) * mix( 0.5, 1.0, n2.b ); pN = vec3( b > 0.2 && b < 0.36 ? g / b * 0.7 : vec2( 0.0 ), 1.0 ); float tj = min( fract( q.y * 3.3333 ), 1.0 - fract( q.y * 3.3333 ) ); A *= mix( 0.45, 1.0, smoothstep( 0.0, 0.03, tj ) ); }
          A *= mix( 0.6, 1.0, smoothstep( 0.0, 0.3, abs( ax - 13.2 ) + n2.r * 0.2 ) );
        }
        // rain: darker, glossy where it has not drained
        float wetp = smoothstep( 0.34, 0.72, n1.g * 0.7 + n2.r * 0.4 ); A *= mix( 0.82, 0.55, wetp ); pr = mix( pr * 0.86, 0.2, wetp * wetp * 0.85 ); pN.xy *= mix( 1.0, 0.45, wetp );
        diffuseColor.rgb = A;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = pr;')
      .replace('#include <normal_fragment_maps>', `
        { vec3 wn = normalize( vWN ); vec3 wt = abs( wn.y ) > 0.5 ? vec3( 1.0, 0.0, 0.0 ) : normalize( cross( vec3( 0.0, 1.0, 0.0 ), wn ) ); vec3 wb = abs( wn.y ) > 0.5 ? vec3( 0.0, 0.0, - 1.0 ) : vec3( 0.0, 1.0, 0.0 );
          normal = normalize( mat3( viewMatrix ) * normalize( wt * pN.x + wb * pN.y + wn * pN.z ) ); }`);
  });
}

/** Build road, cross streets, kerbs and pavements. */
export function buildStreets(scene, tex, mirror, opts) {
  const { ROAD_Z0, ROAD_Z1, CROSS, KERB_H, CROSS_HALF } = CITY;
  const road = roadMaterial(tex, mirror, opts);
  const pave = paveMaterial(tex);
  const add = (g, m, x, y, z) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.receiveShadow = true;
    scene.add(o);
    return o;
  };
  // geometry is authored in world coordinates so that lane coordinates equal metres
  const len = ROAD_Z0 + 30 - ROAD_Z1;
  const g = strip(14, len, false);
  const mid = (ROAD_Z0 + 30 + ROAD_Z1) / 2;
  const a = g.attributes.aLane;
  for (let i = 0; i < a.count; i++) a.setY(i, a.getY(i) + mid);
  add(g, road, 0, 0, mid).layers.set(MAIN_ONLY);
  for (const cz of CROSS) {
    for (const s of [-1, 1]) {
      const c = strip(12, 203, true);
      c.rotateY(Math.PI / 2);
      const la = c.attributes.aLane;
      const p = c.attributes.position;
      for (let i = 0; i < la.count; i++) la.setXY(i, p.getZ(i), p.getX(i) + s * 108.5);
      add(c, road, s * 108.5, 0, cz).layers.set(MAIN_ONLY);
    }
  }
  // pavement slabs with a rounded kerb profile, split at the junctions
  const edges = [ROAD_Z0 + 30, ...CROSS.flatMap((c) => [c + CROSS_HALF, c - CROSS_HALF]), ROAD_Z1];
  const slab = (w, l) => {
    const r = Math.min(1.6, w / 2);
    const sh = new THREE.Shape();
    sh.moveTo(0, r);
    sh.absarc(r, r, r, Math.PI, Math.PI * 1.5, false);
    sh.lineTo(w, 0);
    sh.lineTo(w, l);
    sh.lineTo(r, l);
    sh.absarc(r, l - r, r, Math.PI / 2, Math.PI, false);
    sh.closePath();
    const b = 0.018;
    const e = new THREE.ExtrudeGeometry(sh, { depth: KERB_H - b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 6 });
    e.rotateX(-Math.PI / 2); // shape y → -z
    return e;
  };
  for (let i = 0; i < edges.length; i += 2) {
    const zA = edges[i];
    const l = zA - edges[i + 1];
    const s = slab(60, l);
    add(s, pave, 7, 0, zA);
    const m = s.clone();
    m.scale(-1, 1, 1);
    const ix = m.index;
    if (ix) for (let k = 0; k < ix.count; k += 3) { const t = ix.getX(k); ix.setX(k, ix.getX(k + 2)); ix.setX(k + 2, t); }
    else {
      for (const at of Object.values(m.attributes)) {
        const n = at.itemSize;
        for (let k = 0; k < at.count; k += 3) for (let c = 0; c < n; c++) { const u = at.array[k * n + c]; at.array[k * n + c] = at.array[(k + 2) * n + c]; at.array[(k + 2) * n + c] = u; }
      }
    }
    add(m, pave, -7, 0, zA);
  }
  // dark ground far beyond the pavements
  const far = add(new THREE.PlaneGeometry(3000, 3000), new THREE.MeshStandardMaterial({ color: '#1b1b1c', roughness: 0.95 }), 0, -0.06, -300);
  far.rotation.x = -Math.PI / 2;
  far.layers.set(MAIN_ONLY);
  return { road, pave };
}
