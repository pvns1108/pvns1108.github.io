// Buildings: a modelled kit of parts (windows, balconies, AC units, shopfronts, shutters, roofs) placed bay by bay
// with GPU instancing. One physically based material covers it all: scanned walls, grime and rain streaks,
// metal, fabric, lit signs, and glass with real rooms behind it (interior mapping of path-traced rooms).
import * as THREE from 'three';
import { CITY, patchMaterial, addSpill, U } from './light.js';
import { MAIN_ONLY, MIRROR_ONLY } from './ground.js';

const BAY = 3.6;
const FLOOR = 3.3;
const GROUND = 4.2;
const FACE_X = 13.5;
export const WALLS = ['plaster', 'stucco', 'concrete', 'formwork', 'brick', 'oldbrick'];
const WALL_M = [3.0, 2.4, 3.2, 2.6, 0.8, 1.2]; // metres covered by one repeat of each scan

// first room and number of rooms in the atlas for each use
export const ROOMS = { home: [0, 7], office: [7, 3], study: [10, 1], stairs: [11, 1], cafe: [12, 1], grocery: [13, 1], clothes: [14, 1], books: [15, 1], electro: [16, 1], pharmacy: [17, 1] };
const SHOP_TYPES = ['cafe', 'grocery', 'clothes', 'books', 'electro', 'pharmacy'];

// Looks: wall scan, trim scan, tints, and which modules make up the columns.
const STYLES = {
  stucco: { wall: 1, trim: 1, tints: ['#d9c3a0', '#c9b79f', '#b9a78e', '#d4b59a', '#a9b0a6', '#c7a184', '#cfc6b4'], trimTint: '#d8d0c2', cols: [['bal_a', 'res_ac', 'bal_b'], ['res_b', 'bal_a'], ['bal_b', 'res_ac'], ['res_a', 'bal_a', 'res_b', 'res_ac']], frame: 1, rooms: 'home', lit: 0.62 },
  plaster: { wall: 0, trim: 2, tints: ['#cdbfa6', '#b8ad9c', '#c9b38f', '#aeb3a8', '#d1a98a', '#b7a08a'], trimTint: '#bcb5a8', cols: [['res_b', 'res_ac', 'res_b'], ['res_ac', 'bal_b'], ['res_a', 'res_b', 'res_ac']], frame: 2, rooms: 'home', lit: 0.58 },
  concrete: { wall: 2, trim: 3, tints: ['#a9a8a4', '#9b9a98', '#b4b0a8'], trimTint: '#a29e96', cols: [['off_a'], ['off_a', 'off_a', 'jaali']], frame: 0, rooms: 'office', lit: 0.55 },
  ribbon: { wall: 1, trim: 2, tints: ['#c9c6bf', '#a7adb2', '#8f8b85', '#c4b8a4'], trimTint: '#b9b6b0', cols: [['off_b']], frame: 0, rooms: 'office', lit: 0.55 },
  glass: { wall: 2, trim: 2, tints: ['#6f7478'], trimTint: '#7d8184', cols: [['cw_a']], frame: 0, rooms: 'office', lit: 0.5 },
  brick: { wall: 4, trim: 2, tints: ['#e8d8cc', '#d8c4b8', '#f0dcd0'], trimTint: '#c9c0b0', cols: [['brk_a'], ['brk_a', 'brk_ac', 'brk_a']], frame: 1, rooms: 'home', lit: 0.6 },
  oldbrick: { wall: 5, trim: 3, tints: ['#e2dcd4', '#d6cabc'], trimTint: '#b9b0a2', cols: [['brk_a', 'brk_ac'], ['brk_a']], frame: 2, rooms: 'home', lit: 0.55 },
};

/* ------------------------------------------------------------------ */
/* The facade material                                                 */
/* ------------------------------------------------------------------ */
const FACADE_GLSL = `
  uniform mediump sampler2DArray tWallA; uniform mediump sampler2DArray tWallN; uniform sampler2D tNoise; uniform sampler2D tRooms; uniform sampler2D tSigns; uniform float uWake; uniform float uTime;
  varying vec3 vWorld; varying vec3 vWN; varying vec3 vRm; flat varying vec3 vId; flat varying vec4 vA; flat varying vec4 vB; flat varying vec4 vC;
  #define vRoom vRm.xy
  #define vAO vRm.z
  #define vFloorH vId.z
 
  const float WM[ 6 ] = float[ 6 ]( 3.0, 2.4, 3.2, 2.6, 0.8, 1.2 );
  float h11( float n ) { return fract( sin( n * 91.345 ) * 47453.5453 ); }
  float h21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  vec3 decodeRoom( vec3 e ) { return ( exp2( e * 6.189825 ) - 1.0 ) / 6.0; }
  struct Skin { vec3 albedo; vec3 normal; float rough; float metal; vec3 glow; float ao; float gloss; };

  // A room behind the pane: intersect the view ray with the room's box, then look the hit point up in a
  // path-traced picture of that room.
  vec3 room( vec2 uv, vec3 d, float h, float cell, float flip, out float hz ) {
    float D = h > 3.8 ? 5.6 : 4.2; vec2 half_ = vec2( 1.8, h * 0.5 );
    vec3 p = vec3( ( uv.x - 0.5 ) * 3.6, uv.y * h - half_.y, 0.0 );
    if ( flip > 0.5 ) { p.x = - p.x; d.x = - d.x; }
    vec3 t = vec3( ( ( d.x > 0.0 ? half_.x : - half_.x ) - p.x ) / ( abs( d.x ) < 1e-4 ? 1e-4 : d.x ), ( ( d.y > 0.0 ? half_.y : - half_.y ) - p.y ) / ( abs( d.y ) < 1e-4 ? 1e-4 : d.y ), D / max( d.z, 1e-3 ) );
    float m = min( t.x, min( t.y, t.z ) ); vec3 q = p + d * m; hz = q.z;
    vec2 r = q.xy * ( D / ( D + q.z ) ) / ( half_ * 2.0 ) + 0.5;
    r = clamp( r, 0.004, 0.996 ); vec2 c = vec2( mod( cell, 4.0 ), floor( cell / 4.0 + 0.001 ) );
    vec2 a = vec2( ( c.x + r.x ) / 4.0, 1.0 - ( c.y + 1.0 - r.y ) / 5.0 );
    return decodeRoom( textureLod( tRooms, a, clamp( log2( max( length( dFdx( uv ) ), length( dFdy( uv ) ) ) * 512.0 ), 0.0, 4.0 ) ).rgb );
  }

  Skin facadeSkin( vec3 toEye ) {
    Skin S; int id = int( vId.x * 255.0 + 0.5 ); float ex = vId.y; vec3 n = normalize( vWN ); bool flat_ = abs( n.y ) > 0.7;
    vec3 T = abs( n.x ) > abs( n.z ) ? vec3( 0.0, 0.0, - sign( n.x ) ) : vec3( sign( n.z ), 0.0, 0.0 ); if ( flat_ ) T = vec3( 1.0, 0.0, 0.0 ); vec3 B = flat_ ? vec3( 0.0, 0.0, - 1.0 ) : vec3( 0.0, 1.0, 0.0 );
    vec2 w = vec2( dot( vWorld, T ), dot( vWorld, B ) ); vec4 nz = texture2D( tNoise, w / 9.0 + vA.z ), nf = texture2D( tNoise, w / 2.1 ); float seed = vA.z;
    S.ao = vAO; S.metal = 0.0; S.glow = vec3( 0.0 ); S.normal = n; S.gloss = 1.0; vec3 pn = vec3( 0.0, 0.0, 1.0 );
    if ( id <= 1 ) { // walls and trim: scanned plaster, concrete or brick
      float L = id == 0 ? vA.x : vA.y; float s = WM[ int( L + 0.5 ) ]; vec2 u = w / s; vec3 c = texture( tWallA, vec3( u, L ) ).rgb; vec3 nt = texture( tWallN, vec3( u, L ) ).rgb;
      vec3 tint = id == 0 ? vB.rgb : mix( vB.rgb, vec3( 0.62, 0.6, 0.56 ), 0.55 ); S.albedo = c * tint * 1.35 * mix( 0.8, 1.14, nz.r ); pn = vec3( ( nt.xy * 2.0 - 1.0 ) * 0.9, 1.0 ); S.rough = 0.86;
      // weather: rain streaks under every ledge, soot in corners, splash-back at the foot of the wall
      if ( ! flat_ ) {
        float col = texture2D( tNoise, vec2( w.x / 3.3, w.y / 60.0 + seed ) ).b * 0.7 + texture2D( tNoise, vec2( w.x / 0.9, w.y / 30.0 ) ).g * 0.4;
        float run = smoothstep( 0.52, 0.86, col ) * smoothstep( 0.1, 0.95, fract( vRoom.y ) ) * ( id == 0 ? 0.62 : 0.5 );
        S.albedo *= mix( vec3( 1.0 ), vec3( 0.36, 0.34, 0.31 ), run ); S.albedo *= mix( vec3( 0.42, 0.39, 0.35 ), vec3( 1.0 ), smoothstep( 0.0, 1.1, vWorld.y + nf.r * 0.7 - 0.2 ) );
      } else S.albedo *= mix( 0.45, 0.85, nf.r );
      S.albedo *= mix( vec3( 0.5, 0.47, 0.44 ), vec3( 1.0 ), smoothstep( 0.1, 0.85, vAO ) );
    } else if ( id == 2 ) { // window frames: anodised, white or bronze aluminium
      S.albedo = vC.z < 0.5 ? vec3( 0.035, 0.037, 0.042 ) : vC.z < 1.5 ? vec3( 0.52, 0.51, 0.48 ) : vec3( 0.1, 0.062, 0.038 ); S.rough = 0.38; S.metal = vC.z < 0.5 ? 0.75 : 0.1; S.albedo *= mix( 0.7, 1.05, nf.r );
    } else if ( id == 3 ) { // glass
      S.albedo = vec3( 0.004 ); S.rough = 0.035; S.gloss = 2.2;
      vec2 pane = floor( vec2( vRoom.x * 2.0, 1.0 ) ); float hp = h21( pane + vec2( seed * 13.0, vB.w * 7.0 ) );
      S.normal = normalize( n + T * ( ( hp - 0.5 ) * 0.022 + ( nz.g - 0.5 ) * 0.02 ) + B * ( ( fract( hp * 7.7 ) - 0.5 ) * 0.022 + ( nz.r - 0.5 ) * 0.02 ) );
      if ( ex < 0.5 ) {
        float h0 = h11( seed * 7.13 + vB.w ), h1 = h11( seed * 3.7 + 1.3 ), h2 = h11( seed * 5.9 + 2.1 ), h3 = h11( seed * 11.0 + 0.7 );
        float on = step( vA.w, vC.w * uWake ); vec3 d = vec3( dot( toEye, T ), toEye.y, - dot( toEye, n ) ); float hz;
        vec3 c = room( vRoom, d, vFloorH, vC.x, step( 0.5, h2 ), hz );
        float gain = mix( 0.55, 1.35, vC.y ); vec3 tone = mix( vec3( 1.12, 0.96, 0.74 ), vec3( 0.86, 0.98, 1.16 ), step( 0.8, h11( seed * 17.0 ) ) );
        bool shop = vFloorH > 3.8; float cover = 0.0; vec3 cloth = vec3( 0.0 );
        if ( ! shop ) {
          float k = h11( seed * 23.0 + 4.0 ); vec3 dye = mix( vec3( 0.9, 0.78, 0.6 ), vec3( h1, h2, h3 ) * 0.5 + 0.35, 0.35 );
          if ( k < 0.24 ) { float edge = mix( 0.25, 0.7, h2 ); cover = smoothstep( edge - 0.004, edge + 0.004, vRoom.y ); cloth = dye * ( 0.3 + 0.18 * nf.r ) * ( 0.8 + 0.4 * vRoom.y ); }                  // roller blind
          else if ( k < 0.44 ) { float half2 = mix( 0.12, 0.3, h3 ); float dx = 0.5 - abs( vRoom.x - 0.5 ); float fold = 0.72 + 0.28 * sin( vRoom.x * 95.0 + 2.0 * sin( vRoom.x * 21.0 ) ); cover = 1.0 - smoothstep( half2 - 0.006, half2 + 0.006, dx - 0.22 ); cloth = dye * 0.42 * fold; } // curtains
          else if ( k < 0.58 ) { float sl = fract( vRoom.y * 46.0 ); float a = clamp( 0.5 + d.y * 0.9, 0.12, 0.9 ); cover = step( a, sl ) * 0.94; cloth = vec3( 0.42, 0.4, 0.36 ) * ( 0.6 + 0.4 * sl ); }                        // venetian blind
        }
        vec3 light = mix( c * tone, cloth * tone * 0.95, cover ) * gain * ( shop ? 1.55 : 1.05 );
        vec3 dark = mix( c * vec3( 0.55, 0.62, 0.9 ) * 0.02, vec3( 0.012, 0.013, 0.017 ), cover );
        S.glow = mix( dark, light, on );
      } else { S.albedo = vec3( 0.012, 0.015, 0.02 ); S.rough = 0.08; }
    } else if ( id == 4 ) { float k = h11( seed + 3.0 ); S.albedo = k < 0.3 ? vec3( 0.03, 0.03, 0.033 ) : k < 0.5 ? vec3( 0.035, 0.09, 0.06 ) : k < 0.7 ? vec3( 0.1, 0.05, 0.03 ) : k < 0.85 ? vec3( 0.42, 0.42, 0.4 ) : vec3( 0.04, 0.075, 0.15 ); S.albedo = mix( vec3( 0.13, 0.06, 0.03 ), S.albedo, smoothstep( 0.2, 0.42, nf.b ) ); S.rough = 0.5; S.metal = 0.25;
    } else if ( id == 5 ) { S.albedo = vec3( 0.5, 0.49, 0.45 ) * mix( 0.5, 1.05, nf.r ) * mix( vec3( 0.75, 0.7, 0.62 ), vec3( 1.0 ), nz.g ); S.rough = 0.5;
    } else if ( id == 6 ) { S.albedo = vec3( 0.4 ); S.rough = 0.6; S.glow = vec3( 1.0, 0.76, 0.46 ) * ex * 9.0 * uWake;
    } else if ( id == 7 ) { float k = h11( seed * 2.0 + 5.0 ); vec3 a = k < 0.25 ? vec3( 0.42, 0.045, 0.035 ) : k < 0.5 ? vec3( 0.03, 0.17, 0.085 ) : k < 0.75 ? vec3( 0.045, 0.08, 0.26 ) : vec3( 0.5, 0.24, 0.03 ); float st = step( 0.5, fract( vRoom.x * 9.0 ) ); S.albedo = mix( a, vec3( 0.55, 0.52, 0.46 ), st * step( 0.3, fract( k * 9.0 ) ) ) * mix( 0.62, 1.0, nf.r ); S.rough = 0.88; S.glow = S.albedo * vec3( 1.0, 0.72, 0.42 ) * ( ex > 0.1 ? 0.9 : 0.16 ) * uWake * step( 0.4, ex + 0.3 );
    } else if ( id == 8 ) { S.albedo = ex > 0.3 ? vec3( 0.012 ) : vec3( 0.006 ); S.rough = ex > 0.3 ? 0.38 : 0.9; S.gloss = ex > 0.3 ? 1.0 : 0.2;
    } else if ( id == 9 ) { // illuminated sign box
      float cell = vB.w; vec2 c = vec2( mod( cell, 4.0 ), floor( cell / 4.0 + 0.001 ) ); vec2 uv = clamp( vRoom, 0.004, 0.996 ); vec3 t = texture2D( tSigns, vec2( ( c.x + uv.x ) / 4.0, 1.0 - ( c.y + 1.0 - uv.y ) / 12.0 ) ).rgb;
      float tubes = 0.78 + 0.22 * cos( ( uv.y - 0.5 ) * 6.0 ); float live = ( ex > 0.5 ? 0.0 : 1.0 ) * uWake; S.albedo = t * 0.6; S.rough = 0.32; S.glow = t * tubes * 1.7 * live; if ( n.z * n.z + n.x * n.x < 0.5 || abs( dot( n, T ) ) > 0.7 ) S.glow *= 0.3;
    } else if ( id == 10 ) { float k = h11( seed * 4.0 + 2.0 ); S.albedo = k < 0.35 ? vec3( 0.2, 0.21, 0.21 ) : k < 0.6 ? vec3( 0.05, 0.13, 0.22 ) : k < 0.8 ? vec3( 0.06, 0.18, 0.13 ) : vec3( 0.3, 0.2, 0.1 ); float rust = smoothstep( 0.55, 0.8, nf.g * 0.6 + nz.b * 0.5 + ( 1.0 - vRoom.y ) * 0.1 ); S.albedo = mix( S.albedo, vec3( 0.16, 0.07, 0.03 ), rust ) * mix( 0.7, 1.0, nf.r ); S.rough = 0.46 + 0.3 * rust; S.metal = 0.4 * ( 1.0 - rust );
    } else if ( id == 11 ) { S.albedo = vec3( 0.13, 0.065, 0.03 ) * mix( 0.6, 1.2, texture2D( tNoise, vec2( w.x / 0.25, w.y / 4.0 ) ).b ); S.rough = 0.45;
    } else { S.albedo = vec3( 0.2, 0.2, 0.205 ) * mix( 0.55, 1.05, nf.r ); S.rough = 0.42; S.metal = 0.8; }
    if ( id != 3 ) S.normal = normalize( T * pn.x + B * pn.y + n * pn.z );
    return S;
  }
  // Reflections on glass: aim the captured environment as if it surrounded the street, not a single point.
  vec3 canyon( vec3 r, vec3 P ) {
    float tx = ( ( r.x > 0.0 ? 13.4 : - 13.4 ) - P.x ) / ( abs( r.x ) < 1e-3 ? 1e-3 : r.x ); float ty = r.y < - 1e-3 ? - P.y / r.y : 1e3; float t = clamp( min( tx, ty ), 0.5, 260.0 );
    return normalize( vec3( P.x + r.x * t, P.y + r.y * t - 7.0, r.z * t ) );
  }`;

export function facadeMaterial(tex) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 });
  const extra = { tWallA: { value: tex.wallA }, tWallN: { value: tex.wallN }, tNoise: { value: tex.noise }, tRooms: { value: tex.rooms }, tSigns: { value: tex.signs } };
  return patchMaterial(mat, 'facade', (sh) => {
    Object.assign(sh.uniforms, extra);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aPart; attribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute float aFloorH;
        varying vec3 vWorld; varying vec3 vWN; varying vec3 vRm; flat varying vec3 vId; flat varying vec4 vA; flat varying vec4 vB; flat varying vec4 vC;
  #define vRoom vRm.xy
  #define vAO vRm.z
  #define vFloorH vId.z
 `)
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          #ifdef USE_INSTANCING
            mat4 im = modelMatrix * instanceMatrix;
          #else
            mat4 im = modelMatrix;
          #endif
          vWorld = ( im * vec4( transformed, 1.0 ) ).xyz; vWN = mat3( im ) * objectNormal; vRm = vec3( uv, aPart.r ); vId = vec3( aPart.gb, aFloorH ); vA = aA; vB = aB; vC = aC; }`)
      .replace('#include <uv_vertex>', '');
    sh.vertexShader = sh.vertexShader.replace('attribute vec4 aPart;', 'attribute vec2 uv_; attribute vec4 aPart;').replace('vRm = vec3( uv, ', 'vRm = vec3( uv_, ');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${FACADE_GLSL}`)
      .replace('#include <map_fragment>', 'Skin skin = facadeSkin( normalize( vWorld - cameraPosition ) ); diffuseColor.rgb = skin.albedo;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = skin.rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = skin.metal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( mat3( viewMatrix ) * skin.normal );')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = skin.glow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n material.specularColor *= skin.gloss;')
      .replace('#include <lights_fragment_maps>', `
        #define CITY_RADIANCE { vec3 rr = inverseTransformDirection( normalize( mix( reflect( - geometryViewDir, geometryNormal ), geometryNormal, material.roughness * material.roughness ) ), viewMatrix ); radiance += textureCubeUV( envMap, canyon( rr, vWorld ), material.roughness ).rgb * envMapIntensity; }
        #include <lights_fragment_maps>
        iblIrradiance *= skin.ao; irradiance *= mix( 1.0, skin.ao, 0.6 ); radiance *= skin.ao;
        reflectedLight.directDiffuse *= mix( 0.35, 1.0, skin.ao ); reflectedLight.directSpecular *= skin.ao;`);
  });
}

/* ------------------------------------------------------------------ */
/* Distant buildings: one box each, windows drawn in the shader         */
/* ------------------------------------------------------------------ */
function distantMaterial(tex) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 });
  const extra = { tWallA: { value: tex.wallA }, tNoise: { value: tex.noise }, tRooms: { value: tex.rooms } };
  return patchMaterial(mat, 'distant', (sh) => {
    Object.assign(sh.uniforms, extra);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aA; attribute vec4 aB; varying vec3 vWorld; varying vec3 vWN; flat varying vec4 vA; flat varying vec4 vB; flat varying float vTop;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { mat4 im = modelMatrix * instanceMatrix; vWorld = ( im * vec4( transformed, 1.0 ) ).xyz; vWN = mat3( im ) * objectNormal; vA = aA; vB = aB; vTop = length( im[ 1 ].xyz ); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform mediump sampler2DArray tWallA; uniform sampler2D tNoise; uniform sampler2D tRooms; uniform float uWake; varying vec3 vWorld; varying vec3 vWN; flat varying vec4 vA; flat varying vec4 vB; flat varying float vTop;
        float h21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        float box_( vec2 p, vec2 lo, vec2 hi, vec2 aa ) { vec2 a = smoothstep( lo - aa, lo + aa, p ) * ( 1.0 - smoothstep( hi - aa, hi + aa, p ) ); return a.x * a.y; }
        vec3 dAlb; float dRough; vec3 dGlow; float dGlass;
        void distantSkin( vec3 eye ) {
          vec3 n = normalize( vWN ); vec3 T = abs( n.x ) > abs( n.z ) ? vec3( 0.0, 0.0, - sign( n.x ) ) : vec3( sign( n.z ), 0.0, 0.0 ); vec2 w = vec2( dot( vWorld, T ), vWorld.y ); float seed = vA.z;
          vec4 nz = texture2D( tNoise, w / 31.0 + seed ); vec3 wall = texture( tWallA, vec3( w / 2.8, vA.x ) ).rgb * vB.rgb * 1.3 * mix( 0.75, 1.1, nz.r ); float run = texture2D( tNoise, vec2( w.x / 6.0, w.y / 90.0 + seed ) ).b; wall *= mix( 1.0, 0.6, smoothstep( 0.55, 0.85, run ) );
          dGlow = vec3( 0.0 ); dGlass = 0.0; dRough = 0.85; dAlb = wall; if ( abs( n.y ) > 0.7 ) { dAlb = vec3( 0.09, 0.088, 0.085 ) * mix( 0.6, 1.2, nz.g ); return; }
          vec2 cell = vA.y < 0.5 ? vec2( 3.6, 3.3 ) : vA.y < 1.5 ? vec2( 1.8, 3.3 ) : vec2( 7.2, 3.3 ); vec2 c = floor( w / cell ); vec2 f = fract( w / cell ); vec2 aa = fwidth( w / cell ) * 0.6 + 0.004;
          vec2 lo = vA.y < 0.5 ? vec2( 0.22, 0.26 ) : vA.y < 1.5 ? vec2( 0.03, 0.27 ) : vec2( 0.02, 0.3 ); vec2 hi = vA.y < 0.5 ? vec2( 0.78, 0.8 ) : vA.y < 1.5 ? vec2( 0.97, 0.98 ) : vec2( 0.98, 0.8 );
          float win = box_( f, lo, hi, aa ) * step( vWorld.y, vTop - 1.4 ); float frame = box_( f, lo - 0.03, hi + 0.03, aa ) - win; dAlb = mix( dAlb, vec3( 0.05 ), clamp( frame, 0.0, 1.0 ) * 0.8 );
          float slab = ( 1.0 - smoothstep( 0.03, 0.03 + aa.y, f.y ) ) * step( vA.y, 1.9 ); dAlb *= mix( 1.0, 0.72, slab );
          float hh = h21( c + seed * 57.0 ), h2 = h21( c * 1.7 + seed * 31.0 + 4.0 ); float on = step( hh, vB.w * uWake ); vec2 r = ( f - lo ) / ( hi - lo );
          vec2 cl = vec2( mod( floor( h2 * 10.0 ), 4.0 ), floor( floor( h2 * 10.0 ) / 4.0 ) ); vec3 rm = ( exp2( textureLod( tRooms, vec2( ( cl.x + 0.12 + r.x * 0.76 ) / 4.0, 1.0 - ( cl.y + 1.0 - ( 0.2 + r.y * 0.7 ) ) / 5.0 ), 3.0 ).rgb * 6.189825 ) - 1.0 ) / 6.0;
          vec3 tone = mix( vec3( 1.1, 0.88, 0.6 ), vec3( 0.8, 0.95, 1.15 ), step( 0.78, h21( c + 9.0 + seed ) ) ); dGlow = rm * tone * mix( 0.4, 1.1, h2 ) * on * win; dAlb = mix( dAlb, vec3( 0.006 ), win ); dRough = mix( dRough, 0.08, win ); dGlass = win;
        }`)
      .replace('#include <map_fragment>', 'distantSkin( normalize( vWorld - cameraPosition ) ); diffuseColor.rgb = dAlb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = dRough;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = dGlow;')
      .replace('#include <lights_fragment_maps>', '#define CITY_NO_LAMPS\n#include <lights_fragment_maps>\n float lowAO = mix( 0.55, 1.0, smoothstep( 0.0, 22.0, vWorld.y ) ); iblIrradiance *= lowAO;');
  });
}

/* ------------------------------------------------------------------ */
/* Street buildings further away: one box, same windows                */
/* ------------------------------------------------------------------ */
// Every window's light, room and shape is stored in a small texture, so the box shows the same lit windows,
// shop signs and balconies as the modelled building it replaces.
export const CELLS = 256; // texels per building: 8 bays x 30 floors, then the shops
const KIND = { res_a: 0, res_b: 0, res_ac: 0, bal_a: 1, bal_b: 1, off_a: 2, off_b: 3, cw_a: 4, brk_a: 5, brk_ac: 5, jaali: 6, blank: 7, blank_p: 7 };
const SHOPKIND = { shop_a: 0, shop_b: 1, shop_c: 0, shutter: 2, lobby: 3, gwall: 4 };
function blockMaterial(tex, data) {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, metalness: 0 });
  const extra = { tWallA: { value: tex.wallA }, tNoise: { value: tex.noise }, tRooms: { value: tex.rooms }, tSigns: { value: tex.signs }, tCells: { value: data } };
  return patchMaterial(mat, 'block', (sh) => {
    Object.assign(sh.uniforms, extra);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aA; attribute vec4 aB; attribute vec4 aC; attribute vec4 aD; varying vec3 vWorld; varying vec3 vWN; flat varying vec4 vA; flat varying vec4 vB; flat varying vec4 vC; flat varying vec4 vD;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n{ mat4 im = modelMatrix * instanceMatrix; vWorld = ( im * vec4( transformed, 1.0 ) ).xyz; vWN = mat3( im ) * objectNormal; vA = aA; vB = aB; vC = aC; vD = aD; }');
    // A: wall, trim, seed, row   B: tint, lit   C: bays, floors, bay scale, height of the first floor   D: centre z, side, top, frame
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform mediump sampler2DArray tWallA; uniform sampler2D tNoise; uniform sampler2D tRooms; uniform sampler2D tSigns; uniform sampler2D tCells; uniform float uWake;
        varying vec3 vWorld; varying vec3 vWN; flat varying vec4 vA; flat varying vec4 vB; flat varying vec4 vC; flat varying vec4 vD; vec3 dAlb; float dRough; vec3 dGlow; float dAO;
        const float WM[ 6 ] = float[ 6 ]( 3.0, 2.4, 3.2, 2.6, 0.8, 1.2 );
        float bx( vec2 p, vec2 lo, vec2 hi, vec2 aa ) { vec2 a = smoothstep( lo - aa, lo + aa, p ) * ( 1.0 - smoothstep( hi - aa, hi + aa, p ) ); return a.x * a.y; }
        vec3 roomFar( float cell, vec2 r ) { vec2 c = vec2( mod( cell, 4.0 ), floor( cell / 4.0 + 0.001 ) ); r = clamp( r, 0.02, 0.98 ); return ( exp2( textureLod( tRooms, vec2( ( c.x + r.x ) / 4.0, 1.0 - ( c.y + 1.0 - r.y ) / 5.0 ), 2.5 ).rgb * 6.189825 ) - 1.0 ) / 6.0; }
        void blockSkin() {
          vec3 n = normalize( vWN ); bool front = abs( n.x ) > 0.7; vec3 T = front ? vec3( 0.0, 0.0, - sign( n.x ) ) : vec3( sign( n.z ), 0.0, 0.0 ); vec2 w = vec2( dot( vWorld, T ), vWorld.y ); vec4 nz = texture2D( tNoise, w / 9.0 + vA.z );
          vec3 wall = texture( tWallA, vec3( w / WM[ int( vA.x + 0.5 ) ], vA.x ) ).rgb * vB.rgb * 1.35 * mix( 0.8, 1.14, nz.r ); float run = texture2D( tNoise, vec2( w.x / 3.3, w.y / 60.0 + vA.z ) ).b * 0.7 + 0.2; wall *= mix( 1.0, 0.62, smoothstep( 0.52, 0.86, run ) );
          dGlow = vec3( 0.0 ); dRough = 0.86; dAO = 1.0; dAlb = wall; if ( abs( n.y ) > 0.7 ) { dAlb = vec3( 0.1, 0.098, 0.094 ) * mix( 0.6, 1.2, nz.g ); return; }
          float along = front ? ( vWorld.z - vD.x ) * vD.y * -1.0 : w.x; vec2 cs = vec2( 3.6 * vC.z, 3.3 ); vec2 p = front ? vec2( - along / cs.x + vC.x * 0.5, ( vWorld.y - vC.w ) / cs.y ) : vec2( w.x / 3.6, ( vWorld.y - vC.w ) / cs.y ); vec2 c = floor( p ), f = fract( p ), aa = fwidth( p ) * 0.6 + 0.003;
          if ( vWorld.y > vD.z - 0.95 ) { dAlb = vWorld.y > vD.z - 0.14 ? mix( wall, vec3( 0.42, 0.4, 0.37 ), 0.5 ) : wall * 0.92; return; }
          vec3 fr = vD.w < 0.5 ? vec3( 0.035 ) : vD.w < 1.5 ? vec3( 0.5 ) : vec3( 0.1, 0.062, 0.038 ); int row = int( vA.w + 0.5 );
          if ( vWorld.y < vC.w ) { // street level
            if ( ! front || vC.w < 2.0 ) { dAlb *= mix( 0.6, 1.0, smoothstep( 0.0, 1.4, vWorld.y ) ); return; }
            vec4 d = texelFetch( tCells, ivec2( 240 + int( clamp( c.x, 0.0, 7.0 ) ), row ), 0 ); float kind = floor( d.b * 8.0 + 0.5 ), y = vWorld.y; float ax = abs( f.x - 0.5 );
            if ( kind > 3.5 ) return; if ( kind > 2.5 ) { float o = bx( vec2( f.x, y ), vec2( 0.1, 0.15 ), vec2( 0.9, 3.2 ), vec2( aa.x, aa.y * 3.3 ) ); dAlb = mix( wall, vec3( 0.03 ), o ); dGlow = roomFar( 11.0, vec2( f.x, y / 4.2 ) ) * o * 0.8 * uWake; return; }
            float cell = floor( d.r * 255.0 + 0.5 ); float sgn = bx( vec2( f.x, y ), vec2( 0.022, 3.02 ), vec2( 0.978, 3.88 ), vec2( aa.x, aa.y * 3.3 ) ); vec2 sc = vec2( mod( cell, 4.0 ), floor( cell / 4.0 + 0.001 ) ); vec2 su = clamp( vec2( ( f.x - 0.022 ) / 0.956, ( y - 3.02 ) / 0.86 ), 0.01, 0.99 ); vec3 st = textureLod( tSigns, vec2( ( sc.x + su.x ) / 4.0, 1.0 - ( sc.y + 1.0 - su.y ) / 12.0 ), clamp( log2( aa.x * 420.0 ), 0.0, 6.0 ) ).rgb;
            float gl = bx( vec2( f.x, y ), vec2( 0.06, 0.38 ), vec2( 0.94, 2.95 ), vec2( aa.x, aa.y * 3.3 ) ); float open = kind < 1.5 ? 1.0 : 0.0; vec3 rm = roomFar( floor( d.g * 255.0 + 0.5 ), vec2( f.x, y / 4.2 ) ) * 1.45 * uWake;
            if ( kind > 0.5 && kind < 1.5 ) { float aw = step( 2.2, y ) * step( y, 2.95 ); rm *= 1.0 - aw; dAlb = mix( dAlb, vec3( 0.3, 0.12, 0.08 ), aw ); }
            dAlb = mix( dAlb, open > 0.5 ? vec3( 0.02 ) : vec3( 0.12, 0.15, 0.16 ) * ( 0.7 + 0.3 * sin( y * 70.0 ) ), gl ); dGlow = rm * gl * open + st * sgn * ( open > 0.5 ? 1.5 : 0.1 ) * uWake; dAlb = mix( dAlb, st * 0.4, sgn ); return;
          }
          vec4 d = front ? texelFetch( tCells, ivec2( int( clamp( c.x, 0.0, 7.0 ) ) + int( clamp( c.y, 0.0, 29.0 ) ) * 8, row ), 0 ) : vec4( fract( sin( dot( c + vA.w, vec2( 12.99, 78.23 ) ) ) * 43758.5 ), vC.x * 0.0 + 0.012, mod( c.x + floor( vA.z * 7.0 ), 3.0 ) < 0.5 ? ( vA.x > 3.5 ? 5.0 : 0.0 ) / 8.0 : 7.0 / 8.0, 0.5 );
          float k = floor( d.b * 8.0 + 0.5 ); vec2 lo, hi; if ( k < 0.5 ) { lo = vec2( 0.236, 0.288 ); hi = vec2( 0.764, 0.772 ); } else if ( k < 1.5 ) { lo = vec2( 0.153, 0.018 ); hi = vec2( 0.847, 0.727 ); } else if ( k < 2.5 ) { lo = vec2( 0.05, 0.227 ); hi = vec2( 0.95, 0.864 ); } else if ( k < 3.5 ) { lo = vec2( -0.1, 0.288 ); hi = vec2( 1.1, 0.788 ); } else if ( k < 4.5 ) { lo = vec2( -0.1, 0.26 ); hi = vec2( 1.1, 1.1 ); } else if ( k < 5.5 ) { lo = vec2( 0.125, 0.258 ); hi = vec2( 0.875, 0.788 ); } else if ( k < 6.5 ) { lo = vec2( 0.083, 0.09 ); hi = vec2( 0.917, 0.894 ); } else { return; }
          float win = bx( f, lo, hi, aa ); if ( k > 4.5 && k < 5.5 ) win *= 1.0 - bx( f, vec2( 0.4, -1.0 ), vec2( 0.6, 2.0 ), aa ); float mull = 0.0; if ( k > 1.5 && k < 4.5 ) { float m = abs( fract( f.x * ( k > 3.5 ? 2.0 : 3.0 ) + ( k > 3.5 ? 0.0 : 0.0 ) ) - 0.5 ); mull = smoothstep( 0.5 - aa.x * 3.0 - 0.025, 0.5, m ); }
          float on = step( d.r, vB.w * uWake ); vec3 rm = k > 5.5 ? vec3( 0.5, 0.36, 0.22 ) : roomFar( floor( d.g * 255.0 + 0.5 ), f ) * vec3( 1.06, 0.96, 0.8 ); float gain = mix( 0.55, 1.35, d.a );
          dAlb = mix( dAlb, vec3( 0.008 ), win ); dAlb = mix( dAlb, fr, win * mull ); dRough = mix( dRough, 0.06, win ); dGlow = rm * gain * on * win * ( 1.0 - mull * 0.8 );
          // shade cast into the window recess, and the balcony's slab and rail
          dAlb *= mix( 1.0, 0.7, bx( f, lo - 0.02, hi + 0.02, aa ) * ( 1.0 - win ) ); if ( k > 0.5 && k < 1.5 ) { float rail = bx( f, vec2( 0.03, 0.0 ), vec2( 0.97, 0.3 ), aa ); dGlow *= 1.0 - rail * 0.45; dAlb = mix( dAlb, vec3( 0.05 ), rail * 0.4 ); dAlb = mix( dAlb, wall * 1.1, bx( f, vec2( 0.02, 0.96 ), vec2( 0.98, 1.0 ), aa ) ); dAO = mix( 1.0, 0.55, smoothstep( 0.55, 1.0, f.y ) ); }
          if ( k < 4.0 || k > 4.6 ) dAlb *= mix( 0.8, 1.0, smoothstep( 0.0, 0.05, f.y ) );
        }`)
      .replace('#include <map_fragment>', 'blockSkin(); diffuseColor.rgb = dAlb;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = dRough;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = dGlow;')
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n iblIrradiance *= dAO; radiance *= dAO;');
  });
}

/* ------------------------------------------------------------------ */
/* Placement                                                           */
/* ------------------------------------------------------------------ */
export function createCity(kit, tex, rnd) {
  const near = facadeMaterial(tex);
  const far = distantMaterial(tex);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const s3 = new THREE.Vector3();
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const lin = (hex) => new THREE.Color(hex);
  const groups = []; // one per building: its parts, its box and its window lights
  let group = null;

  // geometry attributes the facade shader expects, prepared once per module
  const geos = new Map();
  for (const [name, m] of kit.meshes) {
    const g = m.geometry;
    g.setAttribute('aPart', g.getAttribute('color'));
    g.deleteAttribute('color');
    g.setAttribute('uv_', g.getAttribute('uv'));
    g.deleteAttribute('uv');
    geos.set(name, g);
  }

  /** Start a building. box: stand-in shown from afar ({ x, z, w, d, h, bays, floors, sx, y0, side }). */
  function begin(z, box = null) {
    group = { z, box, parts: [], cells: new Uint8Array(CELLS * 4).fill(0) };
    groups.push(group);
    return group;
  }
  function put(module, x, y, z, ry, look, o = {}) {
    if (!group) begin(z);
    q.setFromEuler(e.set(0, ry, 0));
    const r = o.room ?? look.rooms;
    const lit = rnd();
    const cell = r[0] + Math.min(r[1] - 1, Math.floor(rnd() * r[1]));
    const gain = rnd();
    group.parts.push({
      module, m: m4.compose(v.set(x, y, z), q, s3.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1)).toArray(),
      a: [o.wall ?? look.wall, o.trim ?? look.trim, o.seed !== undefined ? o.seed % 97 : rnd(), lit],
      b: [look.tint.r, look.tint.g, look.tint.b, o.sign ?? Math.floor(rnd() * 97)],
      c: [cell, gain, look.frame, o.lit ?? look.lit],
    });
    if (o.cell !== undefined) {
      const kind = o.cell >= 240 ? SHOPKIND[module] : KIND[module];
      group.cells.set(o.cell >= 240 ? [o.sign ?? 0, cell, (kind / 8) * 255, 128] : [Math.min(254, lit * 255), cell, ((kind ?? 7) / 8) * 255, gain * 255], o.cell * 4);
    }
  }

  const lookOf = (style, o = {}) => {
    const st = STYLES[style] || STYLES.stucco;
    return { ...st, tint: o.tint ? lin(o.tint) : lin(pick(st.tints)), rooms: ROOMS[o.rooms || st.rooms], lit: o.lit ?? st.lit, cols: o.cols || pick(st.cols), style };
  };

  /**
   * A building of whole bays. (x, z) is its centre, w its depth from the street, d its frontage, h its height.
   * side: -1 left of the road, +1 right. ground: array of street-level modules, or null for ordinary shops.
   */
  function building({ x, z, w, d, h, side, style = 'stucco', ground, look: lo, faces = 'fbs', shops, roof = true, minFloors = 1, plinth = 0, gear = true }) {
    const look = lookOf(style, lo);
    const bays = Math.max(1, Math.round(d / BAY));
    const sx = d / (bays * BAY);
    const Y0 = plinth || GROUND;
    const floors = Math.max(minFloors, Math.round((h - Y0) / FLOOR));
    const H = Y0 + floors * FLOOR;
    const fx = x - (side * w) / 2;
    const ry = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    const seed0 = rnd();
    begin(z, { x, z, w, d, h: H, bays, floors, sx, y0: Y0, side, look });
    const zAt = (i) => z + side * (-d / 2 + (i + 0.5) * BAY * sx); // left to right as seen from the street
    const signIdx = [];
    // street level
    for (let i = 0; i < (plinth ? 0 : bays); i++) {
      const g = ground ? ground[i % ground.length] : pick(['shop_a', 'shop_b', 'shop_c', 'shop_a', 'shutter', i === 0 || i === bays - 1 ? 'lobby' : 'shop_c']);
      const type = shops ? shops[i % shops.length] : pick(SHOP_TYPES);
      const ti = SHOP_TYPES.indexOf(type);
      const sign = ti * 8 + Math.floor(rnd() * 8);
      const isShop = g.startsWith('shop');
      put(g, fx, 0, zAt(i), ry, look, { sx, room: isShop ? ROOMS[type] : g === 'lobby' ? ROOMS.stairs : look.rooms, sign, lit: isShop || g === 'lobby' ? 1 : look.lit, seed: rnd(), cell: 240 + i });
      if (isShop) {
        signIdx.push(sign);
        const c = type === 'pharmacy' || type === 'electro' ? new THREE.Color(0.95, 1.05, 1.15) : new THREE.Color(1.25, 0.92, 0.6);
        addSpill({ x: fx, y: 1.7, z: zAt(i), w: 3 * sx, h: 2.4, color: c, gain: 0.8 });
        addSpill({ x: fx, y: 3.4, z: zAt(i), w: 3.2 * sx, h: 0.8, color: new THREE.Color(1.1, 0.95, 0.8), gain: 0.6 });
      } else if (g === 'lobby') addSpill({ x: fx, y: 2.6, z: zAt(i), w: 2.4, h: 1.4, color: new THREE.Color(1.3, 0.95, 0.6), gain: 0.7 });
    }
    // upper floors, column by column
    const off = Math.floor(rnd() * look.cols.length);
    for (let i = 0; i < bays; i++) {
      const col = look.cols[(i + off) % look.cols.length];
      for (let f = 0; f < floors; f++) {
        const mod = col === 'jaali' || rnd() > 0.06 ? col : look.cols[0];
        put(mod, fx, Y0 + f * FLOOR, zAt(i), ry, look, { sx, seed: seed0 * 17 + i * 0.731 + f * 0.377, room: mod === 'jaali' ? ROOMS.stairs : undefined, cell: f < 30 ? i + f * 8 : undefined });
      }
      if (roof) put(look.style.includes('brick') ? 'cornice' : 'parapet', fx, H, zAt(i), ry, look, { sx });
    }
    // flanks: visible above the neighbours and at street corners
    const nb = Math.max(1, Math.round(w / BAY));
    const sw = w / (nb * BAY);
    const glass = style === 'glass' || style === 'ribbon';
    for (const [k, rot, zz] of [['f', 0, z + d / 2], ['b', Math.PI, z - d / 2]]) {
      if (!faces.includes(k)) continue;
      for (let i = 0; i < nb; i++) {
        const xx = x + (rot ? -1 : 1) * (-w / 2 + (i + 0.5) * BAY * sw);
        if (!plinth) put('gwall', xx, 0, zz, rot, look, { sx: sw });
        for (let f = 0; f < floors; f++) {
          const mod = glass ? look.cols[0] : (i + (side > 0 ? 0 : nb - 1)) % 3 === 1 ? (look.style.includes('brick') ? 'brk_ac' : look.rooms === ROOMS.office ? 'off_a' : 'res_b') : f % 4 === 2 && i % 2 ? 'blank_p' : 'blank';
          put(mod, xx, Y0 + f * FLOOR, zz, rot, look, { sx: sw, seed: seed0 * 31 + i * 0.53 + f * 0.91 + rot });
        }
        if (roof) put('parapet', xx, H, zz, rot, look, { sx: sw });
      }
      for (const cx of [-1, 1]) if (!glass) for (let f = 0; f < floors; f++) put('corner', x + (cx * w) / 2, Y0 + f * FLOOR, zz, 0, look);
    }
    put('core', x, H / 2, z, 0, look, { sx: w - 1.2, sy: H, sz: d - 1.2 });
    if (roof && gear) roofGear(x, H, z, w, d, look, side);
    group = null;
    return { H, fx, bays, floors, look, zAt, x, z, w, d, side };
  }

  function roofGear(x, y, z, w, d, look, side) {
    const r = () => rnd() - 0.5;
    const ry = side < 0 ? Math.PI / 2 : -Math.PI / 2;
    if (w > 7 && d > 7) put('stairhead', x + side * w * 0.18, y, z + r() * d * 0.4, ry, look);
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) { const s = 0.85 + rnd() * 0.35; put('tank', x + r() * w * 0.6, y, z + r() * d * 0.7, rnd() * 6, look, { sx: s, sz: s, sy: s }); }
    if (rnd() < 0.6) put('hvac', x + r() * w * 0.5, y, z + r() * d * 0.6, rnd() < 0.5 ? 0 : Math.PI / 2, look);
    if (rnd() < 0.5) put('mast', x + r() * w * 0.7, y, z + r() * d * 0.7, rnd() * 6, look);
  }

  /** Any geometry, finished in the same weathered materials. part: see the id list in the shader (1 trim, 2 frame, 12 metal...). */
  function solid(geometry, { part = 1, ex = 0, wall = 2, trim = 2, tint = '#ffffff', frame = 0, ao = 1, seed = 0.37 } = {}) {
    const n = geometry.attributes.position.count;
    const t = lin(tint);
    const fill = (vals) => { const a = new Float32Array(n * vals.length); for (let i = 0; i < n; i++) a.set(vals, i * vals.length); return new THREE.BufferAttribute(a, vals.length); };
    const uv = geometry.attributes.uv && geometry.attributes.uv.count === n ? geometry.attributes.uv : fill([0.5, 0.5]);
    for (const k of Object.keys(geometry.attributes)) if (k !== 'position' && k !== 'normal') geometry.deleteAttribute(k);
    geometry.setAttribute('uv_', uv);
    geometry.setAttribute('aPart', fill([ao, part / 255, ex, 0]));
    geometry.setAttribute('aA', fill([wall, trim, seed, 0]));
    geometry.setAttribute('aB', fill([t.r, t.g, t.b, 0]));
    geometry.setAttribute('aC', fill([0, 0, frame, 0]));
    geometry.setAttribute('aFloorH', fill([FLOOR]));
    const mesh = new THREE.Mesh(geometry, near);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  const towers = [];
  function distant({ x, z, w, d, h, style = pick(['stucco', 'concrete', 'ribbon', 'glass', 'plaster', 'glass']), lit = 0.34 + rnd() * 0.2 }) {
    const st = STYLES[style];
    towers.push({ x, z, w, d, h, a: [st.wall, style === 'glass' ? 1 : style === 'ribbon' ? 2 : 0, rnd(), 0], t: lin(pick(st.tints)), lit });
  }

  function instanced(geo, mat, items, attrs) {
    const g = new THREE.InstancedBufferGeometry();
    g.index = geo.index;
    for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.attributes[k]);
    for (const [name, size, get] of attrs) {
      const arr = new Float32Array(items.length * size);
      items.forEach((it, i) => { const val = get(it); if (size === 1) arr[i] = val; else arr.set(val, i * size); });
      g.setAttribute(name, new THREE.InstancedBufferAttribute(arr, size));
    }
    g.boundingSphere = geo.boundingSphere;
    g.boundingBox = geo.boundingBox;
    const mesh = new THREE.InstancedMesh(g, mat, items.length);
    items.forEach((it, i) => mesh.setMatrixAt(i, it.m));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    return mesh;
  }

  /* Everything detailed is drawn from one list per module, refilled from the buildings around the camera. */
  const lists = [];
  let block = null;
  let blockMirror = null;
  let blockAll = null;
  let stats = null;
  function build(scene) {
    groups.sort((a, b) => b.z - a.z);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const n = box.attributes.position.count;
    const part = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) part[i * 4] = 0.75;
    const core = new THREE.BufferGeometry();
    core.setIndex(box.index);
    for (const k of ['position', 'normal']) core.setAttribute(k, box.attributes[k]);
    core.setAttribute('uv_', box.attributes.uv);
    core.setAttribute('aPart', new THREE.BufferAttribute(part, 4));
    geos.set('core', core);

    const by = new Map();
    groups.forEach((g, gi) => g.parts.forEach((p) => { if (!by.has(p.module)) by.set(p.module, []); by.get(p.module).push([gi, p]); }));
    let instances = 0;
    for (const [name, items] of by) {
      const N = items.length;
      instances += N;
      const src = { m: new Float32Array(N * 16), a: new Float32Array(N * 4), b: new Float32Array(N * 4), c: new Float32Array(N * 4), start: new Uint32Array(groups.length + 1) };
      items.forEach(([, p], i) => { src.m.set(p.m, i * 16); src.a.set(p.a, i * 4); src.b.set(p.b, i * 4); src.c.set(p.c, i * 4); });
      let k = 0;
      for (let gi = 0; gi <= groups.length; gi++) { while (k < N && items[k][0] < gi) k++; src.start[gi] = k; }
      const geo = geos.get(name);
      const g = new THREE.InstancedBufferGeometry();
      g.index = geo.index;
      for (const key of Object.keys(geo.attributes)) g.setAttribute(key, geo.attributes[key]);
      const dyn = (size) => new THREE.InstancedBufferAttribute(new Float32Array(N * size), size).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aA', dyn(4));
      g.setAttribute('aB', dyn(4));
      g.setAttribute('aC', dyn(4));
      g.setAttribute('aFloorH', new THREE.InstancedBufferAttribute(new Float32Array(N).fill(/shop|shutter|lobby|gwall/.test(name) ? GROUND : FLOOR), 1));
      const mesh = new THREE.InstancedMesh(g, near, N);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.layers.set(MAIN_ONLY);
      mesh.count = 0;
      mesh.name = name;
      scene.add(mesh);
      lists.push({ mesh, src, roof: /tank|hvac|stairhead|mast|parapet|cornice/.test(name) });
    }

    // stand-in boxes and their window data
    const boxes = groups.filter((g) => g.box);
    const data = new Uint8Array(CELLS * boxes.length * 4);
    boxes.forEach((g, i) => { data.set(g.cells, i * CELLS * 4); g.row = i; });
    const dt = new THREE.DataTexture(data, CELLS, boxes.length, THREE.RGBAFormat);
    dt.minFilter = dt.magFilter = THREE.NearestFilter;
    dt.needsUpdate = true;
    const bm = blockMaterial(tex, dt);
    const attrs = [['aA', 4, (g) => [g.box.look.wall, g.box.look.trim, (g.row * 0.137) % 1, g.row]], ['aB', 4, (g) => [g.box.look.tint.r, g.box.look.tint.g, g.box.look.tint.b, g.box.look.lit]], ['aC', 4, (g) => [g.box.bays, g.box.floors, g.box.sx, g.box.y0]], ['aD', 4, (g) => [g.box.z, g.box.side, g.box.h + 0.95, g.box.look.frame]]];
    boxes.forEach((g) => { const b = g.box; g.m = new THREE.Matrix4().compose(new THREE.Vector3(b.x, (b.h + 0.95) / 2, b.z), new THREE.Quaternion(), new THREE.Vector3(b.w, b.h + 0.95, b.d)); });
    const make = () => { const m = instanced(box, bm, boxes, attrs); m.frustumCulled = false; scene.add(m); return m; };
    block = make();
    block.layers.set(MAIN_ONLY);
    blockMirror = make();
    blockMirror.layers.set(MIRROR_ONLY);
    blockAll = boxes;

    if (towers.length) {
      const items = towers.map((t) => ({ m: new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.h / 2, t.z), new THREE.Quaternion(), new THREE.Vector3(t.w, t.h, t.d)), a: t.a, b: [t.t.r, t.t.g, t.t.b, t.lit] }));
      const m = instanced(new THREE.BoxGeometry(1, 1, 1), far, items, [['aA', 4, (k) => k.a], ['aB', 4, (k) => k.b]]);
      m.frustumCulled = false;
      m.name = 'distant';
      scene.add(m);
    }
    groups.forEach((g) => { g.parts = null; g.cells = null; });
    stats = { instances, buildings: boxes.length, modules: lists.length };
    return stats;
  }

  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  /** Refill the detailed lists with the buildings between ahead and behind metres of z. dir: -1 when looking down the road. */
  function updateLOD(z, range = 70, dir = -1) {
    const back = Math.min(range, 30);
    const zHi = z + (dir < 0 ? back : range);
    const zLo = z - (dir < 0 ? range : back);
    const within = (hi, lo) => {
      let a = 0;
      while (a < groups.length && groups[a].z > hi + 9) a++;
      let b = a;
      while (b < groups.length && groups[b].z > lo - 9) b++;
      return [a, b];
    };
    const [a, b] = within(zHi, zLo);
    const [ra, rb] = within(zHi + 20, zLo - 40);
    let drawn = 0;
    for (const { mesh, src, roof } of lists) {
      const i0 = src.start[roof ? ra : a];
      const i1 = src.start[roof ? rb : b];
      const n = i1 - i0;
      mesh.count = n;
      mesh.visible = n > 0;
      if (!n) continue;
      drawn += n;
      const g = mesh.geometry.attributes;
      for (const [attr, from, size] of [[mesh.instanceMatrix, src.m, 16], [g.aA, src.a, 4], [g.aB, src.b, 4], [g.aC, src.c, 4]]) {
        attr.array.set(from.subarray(i0 * size, i1 * size));
        attr.clearUpdateRanges?.();
        attr.addUpdateRange?.(0, n * size);
        attr.needsUpdate = true;
      }
    }
    for (const g of blockAll) {
      const gi = groups.indexOf(g);
      block.setMatrixAt(g.row, gi >= a && gi < b ? hidden : g.m);
    }
    block.instanceMatrix.needsUpdate = true;
    return drawn;
  }
  return { building, distant, solid, begin, put, end: () => (group = null), lookOf, build, updateLOD, materials: { near, far }, get stats() { return stats; }, FACE_X };
}
void U;
