// One lighting model for the whole city. Every lit material (car, road, walls, people, trees) receives:
//   - the photographed dusk sky (spherical harmonics + reflections),
//   - every street lamp near it, evaluated analytically with a real luminaire distribution,
//   - light spilling from shopfronts and signs onto the pavement,
//   - soft shadows and aerial haze lit by the same sky.
// It is installed by extending three.js's own shader chunks, so all stock materials take part.
import * as THREE from 'three';

export const CITY = {
  LANE: 3.5, ROAD_Z0: 60, ROAD_Z1: -608, CROSS: [-48, -142, -238, -365, -466, -556],
  ROAD_HALF: 7, WALK_OUT: 12, KERB_H: 0.16, CROSS_HALF: 6,
  LAMP_DZ: 22, LAMP_X: 5.7, LAMP_Y: 7.2, POLE_X: 7.7, LAMP_Z: [54, 43], LAMP_N: 31,
};

// Irradiance coefficients of the sky photograph (assets/world/sky.webp), sunset turned to the end of the road.
const SKY_SH = [[2.3623, 1.691, 2.1642], [1.6425, 1.3522, 1.953], [-1.0076, -0.3829, -0.149], [-0.2492, -0.1352, -0.2006], [-0.287, -0.1706, -0.2128], [-0.397, -0.1683, -0.1328], [0.8021, 0.0793, -0.2747], [0.0775, 0.0357, 0.0784], [0.3331, 0.1425, -0.0376]];
export const SKY_GAIN = 0.3;
export const SUNSET_YAW = 0.1; // radians to the right of straight ahead

const sh = (scale, floor = 0) => SKY_SH.map((c, i) => new THREE.Vector3(...c).multiplyScalar(scale).addScalar(i === 0 ? floor : 0));

/** Uniforms shared, by reference, with every patched material. */
export const U = {
  uTime: { value: 0 },
  uWake: { value: 1 },
  uFrame: { value: 0 },
  uLampOn: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
  uLampCol: { value: new THREE.Color(1.0, 0.68, 0.4).multiplyScalar(135) },
  uLampShadow: { value: new THREE.Vector4(-1, -1, 0, 0) },
  uSkySH: { value: sh(SKY_GAIN) },
  uStreetSH: { value: sh(SKY_GAIN * 0.55, 0.05) },
  uSkyGain: { value: SKY_GAIN },
  uFog: { value: new THREE.Vector4(0.00165, 0.02, 0, 1) }, // density, height falloff, start, strength
  uFogLamp: { value: new THREE.Color(0.05, 0.03, 0.016) },
  tSpill: { value: null },
};

/* ---------------- lamps ---------------- */
export const lamps = [];
for (let s = 0; s < 2; s++) {
  for (let k = 0; k < CITY.LAMP_N; k++) {
    const z = CITY.LAMP_Z[s] - CITY.LAMP_DZ * k;
    if (z < CITY.ROAD_Z1 + 2 || CITY.CROSS.some((c) => Math.abs(z - c) < CITY.CROSS_HALF + 1.6)) continue;
    lamps.push({ s, k, side: s ? 1 : -1, x: (s ? 1 : -1) * CITY.LAMP_X, z, on: 1, gain: 0.94 + ((k * 37 + s * 11) % 13) / 100 });
  }
}
const lampOrder = [...lamps].sort((a, b) => b.z - a.z);
/** Switch lamps on from the start of the road: 0 = all off, 1 = all on. A lamp strikes with a short overshoot. */
export function setLampWake(w) {
  lampOrder.forEach((l, i) => {
    const t = (w * (lampOrder.length + 5) - i) / 5;
    l.on = t <= 0 ? 0 : t >= 1 ? 1 : t < 0.25 ? 0.9 : t < 0.45 ? 0.15 : 0.6 + 0.4 * t;
    const i4 = l.s * 32 + l.k;
    U.uLampOn.value[i4 >> 2].setComponent(i4 & 3, l.on * l.gain);
  });
}
setLampWake(1);

/* ---------------- shader chunks ---------------- */
const C = THREE.ShaderChunk;

const PARS = /* glsl */ `
#ifndef CITY_PARS
#define CITY_PARS
uniform vec4 uLampOn[ 16 ];
uniform vec3 uLampCol;
uniform vec4 uLampShadow;
uniform vec3 uSkySH[ 9 ];
uniform vec3 uStreetSH[ 9 ];
uniform sampler2D tSpill;
float cityLampOn( const in int s, const in int k ) {
  int i = s * 32 + k;
  return uLampOn[ i >> 2 ][ i & 3 ];
}
// luminaire distribution: wide "batwing" that throws light along the road, cut off near the horizon
float cityLampDist( const in float c ) {
  return smoothstep( 0.1, 0.36, c ) * mix( 1.9, 1.0, smoothstep( 0.4, 0.95, c ) );
}
vec3 citySpill( const in vec3 p, const in vec3 n ) {
  vec2 uv = vec2( ( p.x + 16.0 ) / 32.0, ( p.z + 648.0 ) / 728.0 );
  if ( uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 ) return vec3( 0.0 );
  float wrap = 0.42 + 0.58 * clamp( dot( n, normalize( vec3( sign( p.x ) * 0.85, 0.5, 0.0 ) ) ), 0.0, 1.0 );
  return texture2D( tSpill, uv ).rgb * wrap * exp( - max( p.y - 1.0, 0.0 ) * 0.28 );
}
#endif
`;

const LAMPS = /* glsl */ `
#if defined( RE_Direct ) && ! defined( CITY_NO_LAMPS )
  if ( abs( cityP.x ) < 60.0 ) {
  float cityBelow = step( cityP.y, 7.15 );
  vec2 lampSh = vec2( 1.0 );
  #if defined( USE_SHADOWMAP ) && NUM_SPOT_LIGHT_SHADOWS > 1
    if ( receiveShadow && uLampShadow.z + uLampShadow.w > 0.0 ) {
      lampSh.x = mix( 1.0, getShadow( spotShadowMap[ 0 ], spotLightShadows[ 0 ].shadowMapSize, spotLightShadows[ 0 ].shadowBias, spotLightShadows[ 0 ].shadowRadius, vSpotLightCoord[ 0 ] ), uLampShadow.z );
      lampSh.y = mix( 1.0, getShadow( spotShadowMap[ 1 ], spotLightShadows[ 1 ].shadowMapSize, spotLightShadows[ 1 ].shadowBias, spotLightShadows[ 1 ].shadowRadius, vSpotLightCoord[ 1 ] ), uLampShadow.w );
    }
  #endif
  for ( int s = 0; s < 2; s ++ ) {
    float lz0 = s == 0 ? 54.0 : 43.0;
    int k0 = int( floor( ( lz0 - cityP.z ) / 22.0 + 0.5 ) );
    for ( int j = - CITY_LAMP_REACH; j <= CITY_LAMP_REACH; j ++ ) {
      int k = k0 + j;
      if ( k < 0 || k > 30 ) continue;
      float on = cityLampOn( s, k ) * cityBelow;
      if ( on <= 0.0 ) continue;
      vec3 lv = vec3( s == 0 ? - 5.7 : 5.7, 7.2, lz0 - 22.0 * float( k ) ) - cityP;
      float d2 = max( dot( lv, lv ), 0.6 );
      vec3 ld = lv * inversesqrt( d2 );
      float e = on * cityLampDist( ld.y ) / d2;
      if ( e <= 0.0 ) continue;
      if ( s == 0 ? k == int( uLampShadow.x ) : k == int( uLampShadow.y ) ) e *= s == 0 ? lampSh.x : lampSh.y;
      directLight.direction = normalize( mat3( viewMatrix ) * ld );
      directLight.color = uLampCol * e;
      directLight.visible = true;
      CITY_LAMP_HOOK
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    }
  }
  }
#endif
`;

const MAPS = /* glsl */ `
vec3 cityP = cameraPosition + ( - vViewPosition ) * mat3( viewMatrix );
vec3 cityN = inverseTransformDirection( geometryNormal, viewMatrix );
#if defined( RE_IndirectDiffuse )
  #ifdef USE_LIGHTMAP
    irradiance += texture2D( lightMap, vLightMapUv ).rgb * lightMapIntensity;
  #endif
  {
    vec3 cityAmb = max( mix( shGetIrradianceAt( cityN, uStreetSH ), shGetIrradianceAt( cityN, uSkySH ), smoothstep( 2.0, 46.0, cityP.y ) ), 0.0 );
    #if defined( STANDARD )
      iblIrradiance += cityAmb;
    #else
      irradiance += cityAmb;
    #endif
    irradiance += citySpill( cityP, cityN );
  }
#endif
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
  #ifdef CITY_RADIANCE
    CITY_RADIANCE
  #else
    radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );
    #ifdef USE_CLEARCOAT
      clearcoatRadiance += getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness );
    #endif
  #endif
#endif
${LAMPS}
`;

// Soft shadows: a rotated Vogel disc, one rotation per pixel and frame (temporal anti-aliasing resolves the noise).
const SHADOW = /* glsl */ `
	uniform float uFrame;
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		if ( shadowCoord.w <= 0.0 ) return 1.0;
		shadowCoord.xyz /= shadowCoord.w;
		shadowCoord.z += shadowBias;
		vec2 edge = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
		float inside = smoothstep( 0.0, 0.06, min( edge.x, edge.y ) );
		if ( inside <= 0.0 || shadowCoord.z > 1.0 ) return 1.0;
		float a = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy + uFrame * 5.588238, vec2( 0.06711056, 0.00583715 ) ) ) );
		float sum = 0.0;
		vec2 texel = shadowRadius / shadowMapSize;
		for ( int i = 0; i < CITY_SHADOW_TAPS; i ++ ) {
			float r = sqrt( ( float( i ) + 0.5 ) / float( CITY_SHADOW_TAPS ) );
			float t = float( i ) * 2.39996323 + a;
			sum += texture2DCompare( shadowMap, shadowCoord.xy + vec2( cos( t ), sin( t ) ) * r * texel, shadowCoord.z );
		}
		return mix( 1.0, sum / float( CITY_SHADOW_TAPS ), inside );
	}
`;

// Aerial haze: denser near the ground, coloured by the sky behind it and by the lit street below.
export const FOG_GLSL = /* glsl */ `
#ifndef CITY_FOG
#define CITY_FOG
uniform vec4 uFog;
uniform vec3 uFogLamp;
uniform float uSkyGain;
vec3 cityHaze( const in vec3 d ) {
  vec3 sun = normalize( vec3( 0.0998, 0.02, - 0.995 ) );
  float c = max( dot( normalize( vec3( d.x, max( d.y, 0.0 ) * 0.6, d.z ) ), sun ), 0.0 );
  vec3 col = mix( vec3( 0.62, 0.62, 1.0 ), vec3( 1.6, 1.3, 1.45 ), smoothstep( 0.05, 0.85, c ) );
  col += vec3( 3.6, 0.95, 0.1 ) * pow( c, 26.0 ) + vec3( 1.5, 0.5, 0.12 ) * pow( c, 8.0 );
  return col * uSkyGain * 0.82;
}
float cityFogAmount( const in vec3 v, const in float camY ) {
  float dist = length( v );
  float h = uFog.y;
  float dy = v.y / max( dist, 0.001 ) * h;
  float x = dist * dy;
  float path = abs( x ) > 0.002 ? ( 1.0 - exp( - clamp( x, - 20.0, 20.0 ) ) ) / dy : dist;
  return 1.0 - exp( - uFog.x * exp( - max( camY, 0.0 ) * h ) * max( path - uFog.z, 0.0 ) );
}
vec3 cityApplyFog( vec3 col, const in vec3 v, const in float camY ) {
  float f = cityFogAmount( v, camY ) * uFog.w;
  vec3 d = normalize( v );
  float low = exp( - max( camY + v.y * 0.5, 0.0 ) * 0.06 );
  return mix( col, cityHaze( d ) + uFogLamp * low, f );
}
#endif
`;

let installed = false;
export function installLighting({ lampReach = 1, shadowTaps = 10, shadows = true } = {}) {
  if (installed) return;
  installed = true;
  C.lights_pars_begin += PARS;
  C.lights_fragment_maps = MAPS.replaceAll('CITY_LAMP_REACH', String(lampReach)).replace('CITY_LAMP_HOOK', '#ifdef CITY_LAMP_EXTRA\n CITY_LAMP_EXTRA\n#endif');
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.replace(/float getShadow\([\s\S]*?return shadow;\s*\}/, SHADOW.replaceAll('CITY_SHADOW_TAPS', String(shadowTaps)));
  // spot lights 0 and 1 exist only to render the street lamps' shadow maps
  if (shadows) {
    C.lights_fragment_begin = C.lights_fragment_begin
      .replace('spotLight = spotLights[ i ];', '#if ( UNROLLED_LOOP_INDEX > 1 )\n\t\tspotLight = spotLights[ i ];')
      .replace(/(getShadow\( spotShadowMap\[ i \][^;]*;\s*#endif\s*RE_Direct\([^;]*;)/, '$1\n\t\t#endif');
  }
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogDir;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDir = mvPosition.xyz * mat3( viewMatrix );\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vFogDir;\n${FOG_GLSL}\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
    #ifdef CITY_ADDITIVE
      gl_FragColor.rgb *= 1.0 - cityFogAmount( vFogDir, cameraPosition.y );
    #else
      gl_FragColor.rgb = cityApplyFog( gl_FragColor.rgb, vFogDir, cameraPosition.y );
    #endif
  #endif`;
  // stock materials pick up the shared uniforms; materials with their own hook call shareUniforms()
  THREE.Material.prototype.onBeforeCompile = function (shader) {
    if (!this.isShaderMaterial) shareUniforms(shader);
  };
}

export function shareUniforms(shader) {
  Object.assign(shader.uniforms, U);
}

/** Attach extra shader edits to a material while keeping the shared lighting. */
export function patchMaterial(mat, key, fn) {
  mat.onBeforeCompile = (shader, r) => {
    shareUniforms(shader);
    fn(shader, r);
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

/* ---------------- sky ---------------- */
export function createSky(skyTexture) {
  skyTexture.colorSpace = THREE.NoColorSpace;
  skyTexture.wrapS = THREE.RepeatWrapping;
  skyTexture.wrapT = THREE.ClampToEdgeWrapping;
  skyTexture.generateMipmaps = false;
  skyTexture.minFilter = THREE.LinearFilter;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: true,
    uniforms: { tSky: { value: skyTexture }, uSkyGain: U.uSkyGain, uFog: U.uFog, uFogLamp: U.uFogLamp, uTime: U.uTime },
    vertexShader: `varying vec3 vD;
      void main() { vD = position; vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1.0 ); gl_Position = p.xyww; }`,
    fragmentShader: `varying vec3 vD; uniform sampler2D tSky; uniform float uTime;
      ${FOG_GLSL}
      vec4 cubic( float v ) { vec4 n = vec4( 1.0, 2.0, 3.0, 4.0 ) - v; vec4 s = n * n * n; float x = s.x; float y = s.y - 4.0 * s.x; float z = s.z - 4.0 * s.y + 6.0 * s.x; return vec4( x, y, z, 6.0 - x - y - z ) / 6.0; }
      vec3 bicubic( vec2 uv ) {
        vec2 sz = vec2( textureSize( tSky, 0 ) ); uv = uv * sz - 0.5; vec2 f = fract( uv ); uv -= f;
        vec4 xc = cubic( f.x ), yc = cubic( f.y ); vec4 c = uv.xxyy + vec2( -0.5, 1.5 ).xyxy; vec4 s = vec4( xc.xz + xc.yw, yc.xz + yc.yw );
        vec4 o = ( c + vec4( xc.yw, yc.yw ) / s ) / sz.xxyy; float sx = s.x / ( s.x + s.y ), sy = s.z / ( s.z + s.w );
        return mix( mix( texture2D( tSky, o.yw ).rgb, texture2D( tSky, o.xw ).rgb, sx ), mix( texture2D( tSky, o.yz ).rgb, texture2D( tSky, o.xz ).rgb, sx ), sy );
      }
      void main() {
        vec3 d = normalize( vD );
        float az = atan( d.x, - d.z ) - ${SUNSET_YAW.toFixed(3)};
        float el = asin( clamp( d.y, -1.0, 1.0 ) );
        vec2 uv = vec2( 0.5 + az / 6.2831853, clamp( el / 1.5707963, 0.002, 0.998 ) );
        vec3 c = ( exp2( bicubic( uv ) * 7.592457 ) - 1.0 ) / 8.0 * uSkyGain;
        // the haze layer thickens towards the horizon, exactly as it does over the buildings
        float h = cityFogAmount( d * 2600.0, cameraPosition.y ) * uFog.w;
        c = mix( c, cityHaze( d ) + uFogLamp * 0.4, clamp( h * 0.72, 0.0, 1.0 ) );
        gl_FragColor = vec4( c, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.onBeforeRender = function (r, s, cam) {
    this.modelViewMatrix.copy(cam.matrixWorldInverse);
  };
  return sky;
}

/* ---------------- light spilling from shopfronts and signs ---------------- */
const spillSources = [];
/** Register a glowing facade element: position, width/height in metres and linear colour (radiance). */
export function addSpill({ x, y, z, w, h, color, gain = 1 }) {
  spillSources.push({ x, y, z, a: w * h * gain, w, c: color });
}
export function buildSpillMap() {
  const W = 48;
  const H = 1092;
  const data = new Uint16Array(W * H * 4);
  const acc = new Float32Array(W * H * 3);
  for (const s of spillSources) {
    const R = 17;
    const i0 = Math.max(0, Math.floor(((s.z - R + 648) / 728) * H));
    const i1 = Math.min(H - 1, Math.ceil(((s.z + R + 648) / 728) * H));
    const r2 = (s.w * s.w) / 10;
    for (let i = i0; i <= i1; i++) {
      const z = ((i + 0.5) / H) * 728 - 648;
      for (let j = 0; j < W; j++) {
        const x = ((j + 0.5) / W) * 32 - 16;
        const dx = s.x - x;
        const dz = s.z - z;
        const dy = s.y - 0.6;
        const d2 = dx * dx + dz * dz + dy * dy + r2 + 0.5;
        const cosS = Math.abs(dx) / Math.sqrt(d2);
        const e = ((s.a * cosS) / (Math.PI * d2)) * Math.max(0, 1 - d2 / (R * R)) * 1.6;
        const o = (i * W + j) * 3;
        acc[o] += s.c.r * e;
        acc[o + 1] += s.c.g * e;
        acc[o + 2] += s.c.b * e;
      }
    }
  }
  for (let i = 0; i < W * H; i++) {
    for (let k = 0; k < 3; k++) data[i * 4 + k] = THREE.DataUtils.toHalfFloat(Math.min(60, acc[i * 3 + k]));
    data[i * 4 + 3] = THREE.DataUtils.toHalfFloat(1);
  }
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  U.tSpill.value?.dispose();
  U.tSpill.value = t;
  return spillSources.length;
}

/* ---------------- measured street light: average of small cube captures ---------------- */
export function captureStreetSH(renderer, scene, points, { size = 24, blend = 1, layers = [] } = {}) {
  const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
  const cc = new THREE.CubeCamera(0.4, 900, rt);
  cc.children.forEach((c) => layers.forEach((l) => c.layers.enable(l)));
  const out = Array.from({ length: 9 }, () => new THREE.Vector3());
  const buf = new Uint16Array(size * size * 4);
  const f = THREE.DataUtils.fromHalfFloat;
  const d = new THREE.Vector3();
  const tm = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  for (const p of points) {
    cc.position.set(...p);
    cc.update(renderer, scene);
    let wsum = 0;
    const acc = Array.from({ length: 9 }, () => [0, 0, 0]);
    for (let face = 0; face < 6; face++) {
      renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf, face);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const u = -(1 - ((x + 0.5) / size) * 2);
          const v = 1 - ((y + 0.5) / size) * 2;
          if (face === 0) d.set(1, v, -u);
          else if (face === 1) d.set(-1, v, u);
          else if (face === 2) d.set(u, 1, -v);
          else if (face === 3) d.set(u, -1, v);
          else if (face === 4) d.set(u, v, 1);
          else d.set(-u, v, -1);
          const l2 = d.lengthSq();
          const w = 4 / (Math.sqrt(l2) * l2);
          wsum += w;
          d.divideScalar(Math.sqrt(l2));
          const o = (y * size + x) * 4;
          const c = [0, 1, 2].map((k) => { const q = f(buf[o + k]); return Number.isFinite(q) ? Math.min(q, 12) : 0; });
          const B = [0.282095, 0.488603 * d.y, 0.488603 * d.z, 0.488603 * d.x, 1.092548 * d.x * d.y, 1.092548 * d.y * d.z, 0.315392 * (3 * d.z * d.z - 1), 1.092548 * d.x * d.z, 0.546274 * (d.x * d.x - d.y * d.y)];
          for (let i = 0; i < 9; i++) for (let k = 0; k < 3; k++) acc[i][k] += c[k] * B[i] * w;
        }
      }
    }
    const n = (4 * Math.PI) / wsum / points.length;
    acc.forEach((a, i) => { out[i].x += a[0] * n; out[i].y += a[1] * n; out[i].z += a[2] * n; });
  }
  renderer.toneMapping = tm;
  rt.dispose();
  // a corrupt read-back must never turn the street black: keep the built-in estimate instead
  if (!(out[0].x > 0.02 && out[0].x < 40 && out[0].y > 0.02)) return false;
  U.uStreetSH.value.forEach((v, i) => v.lerp(out[i], blend));
  return true;
}
