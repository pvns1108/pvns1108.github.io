// The camera: everything between the lit scene and the screen.
//   ambient occlusion → light scattered by the damp air around each lamp → temporal anti-aliasing →
//   motion blur → depth of field → bloom → exposure, film tone curve, grade, vignette, grain.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { lamps, U, CITY } from './light.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const SAFE = `vec3 safe( vec3 c ) { if ( any( isnan( c ) ) || any( isinf( c ) ) ) return vec3( 0.0 ); return clamp( c, 0.0, 400.0 ); }
  float luma( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }`;
const IGN = 'float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }';

const mk = (uniforms, fragmentShader, defines = {}) =>
  new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false }));

const target = (w, h, o = {}) => {
  const t = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, ...o });
  t.texture.generateMipmaps = false;
  return t;
};

const LAMPS = 26;

// Tone curve: AgX (as in Blender), with a slightly punchier look for a night street.
export const TONE = `
  vec3 agxCurve( vec3 x ) { vec3 x2 = x * x; vec3 x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
  vec3 agx( vec3 c ) {
    const mat3 inset = mat3( 0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859 );
    const mat3 outset = mat3( 1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405 );
    const mat3 toRec2020 = mat3( 0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956 );
    const mat3 fromRec2020 = mat3( 1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187 );
    c = inset * ( toRec2020 * c );
    c = clamp( ( log2( max( c, 1e-10 ) ) + 12.47393 ) / 16.5, 0.0, 1.0 );
    c = agxCurve( c );
    float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
    c = pow( max( c, 0.0 ), vec3( uContrast ) );
    c = l + ( c - l ) * uSaturation;
    c = outset * c;
    c = pow( max( c, 0.0 ), vec3( 2.2 ) );
    return clamp( fromRec2020 * c, 0.0, 1.0 );
  }`;

/**
 * features: { taa, ao, scatter, motion, bloom, dof }. Any of them can be switched off for slower devices.
 */
export function createPipeline(renderer, scene, camera, features = {}) {
  const F = { taa: true, ao: true, scatter: true, motion: true, bloom: true, dof: true, ...features };
  const needDepth = F.taa || F.ao || F.scatter || F.motion || F.dof;
  const samples = F.taa ? 0 : F.msaa ?? 4;
  let W = 4;
  let H = 4;
  const rt = {};
  const Z = { tDepth: { value: null }, uInvProj: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uInvView: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() }, uFrame: { value: 0 } };
  const VIEWPOS = `uniform sampler2D tDepth; uniform mat4 uInvProj; uniform mat4 uProj; uniform mat4 uInvView; uniform vec2 uRes; uniform float uFrame;
    vec3 viewPos( vec2 uv, float z ) { vec4 p = uInvProj * vec4( vec3( uv, z ) * 2.0 - 1.0, 1.0 ); return p.xyz / p.w; }
    vec3 viewPos( vec2 uv ) { return viewPos( uv, texture2D( tDepth, uv ).x ); }`;

  /* ambient occlusion (ground-truth style horizon search), half resolution */
  const ao = mk({ ...Z }, `varying vec2 vUv; ${VIEWPOS} ${IGN}
    vec3 normalAt( vec2 uv, vec3 p ) {
      vec2 t = 1.0 / uRes;
      vec3 l = viewPos( uv - vec2( t.x, 0.0 ) ), r = viewPos( uv + vec2( t.x, 0.0 ) ), d = viewPos( uv - vec2( 0.0, t.y ) ), u = viewPos( uv + vec2( 0.0, t.y ) );
      vec3 dx = abs( l.z - p.z ) < abs( r.z - p.z ) ? p - l : r - p;
      vec3 dy = abs( d.z - p.z ) < abs( u.z - p.z ) ? p - d : u - p;
      return normalize( cross( dx, dy ) );
    }
    void main() {
      float z = texture2D( tDepth, vUv ).x;
      if ( z > 0.99999 ) { gl_FragColor = vec4( 1.0 ); return; }
      vec3 P = viewPos( vUv, z );
      float fade = 1.0 - smoothstep( 45.0, 90.0, - P.z );
      if ( fade <= 0.0 ) { gl_FragColor = vec4( 1.0 ); return; }
      vec3 N = normalAt( vUv, P );
      vec3 V = normalize( - P );
      P += N * 0.012 * ( 1.0 - P.z * 0.02 );
      float R = 1.7;
      float px = min( R * uProj[ 1 ][ 1 ] * 0.5 / - P.z, 0.22 );
      float n1 = ign( gl_FragCoord.xy + uFrame * 5.588238 );
      float n2 = ign( gl_FragCoord.yx + 47.0 + uFrame * 3.1 );
      float vis = 0.0;
      for ( int s = 0; s < 2; s ++ ) {
        float ph = ( float( s ) + n1 ) * 1.5707963;
        vec2 om = vec2( cos( ph ), sin( ph ) );
        vec3 dv = vec3( om, 0.0 );
        vec3 od = dv - dot( dv, V ) * V;
        vec3 ax = normalize( cross( dv, V ) );
        vec3 pn = N - ax * dot( N, ax );
        float pl = max( length( pn ), 1e-4 );
        float cn = clamp( dot( pn, V ) / pl, 0.0, 1.0 );
        float n = sign( dot( od, pn ) ) * acos( cn );
        for ( int side = 0; side < 2; side ++ ) {
          float sg = side == 0 ? -1.0 : 1.0;
          float low = cos( n + sg * 1.5707963 );
          float hc = low;
          for ( int i = 0; i < 5; i ++ ) {
            float t = ( float( i ) + n2 + 0.15 ) / 5.0;
            vec2 o = om * sg * t * t * px * vec2( uRes.y / uRes.x, 1.0 );
            vec3 D = viewPos( vUv + o ) - P;
            float len = max( length( D ), 1e-4 );
            float c = mix( dot( D, V ) / len, low, clamp( len / R * 1.6 - 0.6, 0.0, 1.0 ) );
            hc = max( hc, c );
          }
          float h = n + clamp( sg * acos( clamp( hc, -1.0, 1.0 ) ) - n, -1.5707963, 1.5707963 );
          vis += pl * ( cn + 2.0 * h * sin( n ) - cos( 2.0 * h - n ) ) * 0.25;
        }
      }
      vis = clamp( vis * 0.5, 0.0, 1.0 );
      gl_FragColor = vec4( vec3( mix( 1.0, vis, fade ) ), 1.0 );
    }`);
  const aoBlur = mk({ ...Z, tAO: { value: null } }, `varying vec2 vUv; ${VIEWPOS} uniform sampler2D tAO; uniform vec2 uTexel;
    void main() {
      float z0 = viewPos( vUv ).z; float s = 0.0, w = 0.0;
      for ( int y = -2; y <= 2; y ++ ) for ( int x = -2; x <= 2; x ++ ) {
        vec2 uv = vUv + vec2( float( x ), float( y ) ) * uTexel;
        float k = exp( - abs( viewPos( uv ).z - z0 ) * 6.0 / ( 1.0 - z0 * 0.12 ) ) + 1e-4;
        s += texture2D( tAO, uv ).r * k; w += k;
      }
      gl_FragColor = vec4( vec3( s / w ), 1.0 );
    }`);
  aoBlur.material.uniforms.uTexel = { value: new THREE.Vector2() };

  /* light scattered towards the eye by the damp air: closed form for each lamp along the view ray */
  const lampData = Array.from({ length: LAMPS }, () => new THREE.Vector4());
  const scatter = mk({ ...Z, uL: { value: lampData }, uLampCol: U.uLampCol, uCam: { value: new THREE.Vector3() }, uHead: { value: new THREE.Vector4() }, uHeadDir: { value: new THREE.Vector3() }, uTime: U.uTime }, `varying vec2 vUv; ${VIEWPOS} ${IGN}
    uniform vec4 uL[ ${LAMPS} ]; uniform vec3 uLampCol; uniform vec3 uCam; uniform vec4 uHead; uniform vec3 uHeadDir; uniform float uTime;
    void main() {
      vec3 vp = viewPos( vUv );
      float T = min( length( vp ), 220.0 );
      vec3 D = normalize( mat3( uInvView ) * vp );
      vec3 acc = vec3( 0.0 );
      for ( int i = 0; i < ${LAMPS}; i ++ ) {
        vec4 l = uL[ i ]; if ( l.w <= 0.0 ) continue;
        vec3 o = l.xyz - uCam; float b = dot( o, D ); float h = sqrt( max( dot( o, o ) - b * b, 0.02 ) );
        float I = ( atan( ( T - b ) / h ) - atan( - b / h ) ) / h;
        // the lantern is shielded: most of the glow hangs in the cone beneath it
        float tc = clamp( b, 0.0, T ); vec3 rel = D * tc - o; float down = - rel.y / max( length( rel ), 0.05 );
        float cone = mix( 0.16, 1.0, smoothstep( 0.05, 0.62, down ) );
        acc += uLampCol * ( I * l.w * cone * exp( - tc * 0.012 ) );
      }
      acc *= 0.00036;
      if ( uHead.w > 0.0 ) {
        float j = ign( gl_FragCoord.xy + uFrame * 5.588238 ); vec3 hs = vec3( 0.0 ); float L = min( T, 34.0 );
        for ( int i = 0; i < 8; i ++ ) {
          vec3 p = uCam + D * L * ( float( i ) + j ) / 8.0 - uHead.xyz; float d = max( length( p ), 0.6 ); float c = dot( p / d, uHeadDir );
          hs += smoothstep( 0.86, 0.985, c ) / ( 1.0 + d * d * 0.09 );
        }
        acc += vec3( 0.72, 0.86, 1.0 ) * hs * L / 8.0 * 0.0055 * uHead.w;
      }
      gl_FragColor = vec4( acc, 1.0 );
    }`);

  const composite = mk({ ...Z, tColor: { value: null }, tAO: { value: null }, tScatter: { value: null }, uHalf: { value: new THREE.Vector2() } }, `varying vec2 vUv; ${VIEWPOS} ${SAFE}
    uniform sampler2D tColor; uniform sampler2D tAO; uniform sampler2D tScatter; uniform vec2 uHalf;
    void main() {
      vec4 s = texture2D( tColor, vUv ); vec3 c = safe( s.rgb );
      #ifdef USE_AO
        // depth-aware upsampling keeps occlusion from bleeding across edges
        float z0 = viewPos( vUv ).z; float a = 0.0, w = 0.0; vec2 b = ( floor( vUv / uHalf - 0.5 ) + 0.5 ) * uHalf;
        for ( int i = 0; i < 4; i ++ ) { vec2 uv = b + vec2( float( i & 1 ), float( i >> 1 ) ) * uHalf; vec2 f = 1.0 - abs( vUv - uv ) / uHalf; float k = ( max( f.x, 0.0 ) * max( f.y, 0.0 ) + 0.01 ) / ( 0.02 + abs( viewPos( uv ).z - z0 ) ); a += texture2D( tAO, uv ).r * k; w += k; }
        a /= w; float l = luma( c );
        a = mix( a, 1.0, smoothstep( 0.9, 3.5, l ) );
        vec3 alb = clamp( c / ( l + 0.25 ), 0.0, 1.0 ) * 0.5; vec3 A = 2.0404 * alb - 0.3324, B = - 4.7951 * alb + 0.6417, C = 2.7552 * alb + 0.6903;
        c *= max( vec3( a ), ( ( a * A + B ) * a + C ) * a );
      #endif
      #ifdef USE_SCATTER
        c += texture2D( tScatter, vUv ).rgb;
      #endif
      gl_FragColor = vec4( c, s.a );
    }`);

  const M = { uInvVP: { value: new THREE.Matrix4() }, uPrevVP: { value: new THREE.Matrix4() }, uCarM: { value: new THREE.Matrix4() } };
  const REPROJECT = `uniform mat4 uInvVP; uniform mat4 uPrevVP; uniform mat4 uCarM;
    vec2 prevUv( vec2 uv, float z, float car ) {
      vec4 w = uInvVP * vec4( vec3( uv, z ) * 2.0 - 1.0, 1.0 ); w /= w.w;
      if ( car > 0.5 ) w = uCarM * w;
      vec4 p = uPrevVP * w; return p.w > 1e-4 ? p.xy / p.w * 0.5 + 0.5 : uv;
    }
    float isCar( float a ) { return step( abs( a - 0.25 ), 0.12 ); }`;
  const taa = mk({ ...Z, ...M, tColor: { value: null }, tHistory: { value: null }, uReset: { value: 1 }, uJitter: { value: new THREE.Vector2() } }, `varying vec2 vUv; ${VIEWPOS} ${SAFE} ${REPROJECT}
    uniform sampler2D tColor; uniform sampler2D tHistory; uniform float uReset; uniform vec2 uJitter;
    vec3 toY( vec3 c ) { return vec3( dot( c, vec3( 0.25, 0.5, 0.25 ) ), dot( c, vec3( 0.5, 0.0, -0.5 ) ), dot( c, vec3( -0.25, 0.5, -0.25 ) ) ); }
    vec3 toRGB( vec3 c ) { float t = c.x - c.z; return vec3( t + c.y, c.x + c.z, t - c.y ); }
    vec3 tm( vec3 c ) { return c / ( 1.0 + luma( c ) ); }
    vec3 itm( vec3 c ) { return c / max( 1.0 - luma( c ), 0.004 ); }
    vec3 hist( vec2 uv ) { // Catmull-Rom, five taps: keeps the accumulated image sharp
      vec2 p = uv * uRes; vec2 c = floor( p - 0.5 ) + 0.5; vec2 f = p - c;
      vec2 w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) ), w1 = 1.0 + f * f * ( -2.5 + 1.5 * f ), w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) ), w3 = f * f * ( -0.5 + 0.5 * f );
      vec2 w12 = w1 + w2; vec2 t0 = ( c - 1.0 ) / uRes, t3 = ( c + 2.0 ) / uRes, t12 = ( c + w2 / w12 ) / uRes;
      vec4 r = vec4( texture2D( tHistory, vec2( t12.x, t0.y ) ).rgb, 1.0 ) * ( w12.x * w0.y ) + vec4( texture2D( tHistory, vec2( t0.x, t12.y ) ).rgb, 1.0 ) * ( w0.x * w12.y )
        + vec4( texture2D( tHistory, t12 ).rgb, 1.0 ) * ( w12.x * w12.y ) + vec4( texture2D( tHistory, vec2( t3.x, t12.y ) ).rgb, 1.0 ) * ( w3.x * w12.y ) + vec4( texture2D( tHistory, vec2( t12.x, t3.y ) ).rgb, 1.0 ) * ( w12.x * w3.y );
      return max( r.rgb / r.a, 0.0 );
    }
    void main() {
      vec2 t = 1.0 / uRes; vec4 c0 = texture2D( tColor, vUv );
      vec3 m1 = vec3( 0.0 ), m2 = vec3( 0.0 ), mn = vec3( 1e5 ), mx = vec3( -1e5 ), cs = vec3( 0.0 ); float ws = 0.0; float zb = 1.0; vec2 oz = vec2( 0.0 );
      for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
        vec2 o = vec2( float( x ), float( y ) ); vec3 c = tm( safe( texture2D( tColor, vUv + o * t ).rgb ) ); vec3 q = toY( c );
        m1 += q; m2 += q * q; mn = min( mn, q ); mx = max( mx, q );
        vec2 dj = o + uJitter; float w = exp( - 2.2 * dot( dj, dj ) ); cs += c * w; ws += w;
        float z = texture2D( tDepth, vUv + o * t ).x; if ( z < zb ) { zb = z; oz = o * t; }
      }
      vec3 cur = cs / ws;
      float car = isCar( texture2D( tColor, vUv + oz ).a );
      vec2 pu = prevUv( vUv + oz, zb, car ) - oz;
      if ( uReset > 0.5 || pu.x < 0.0 || pu.y < 0.0 || pu.x > 1.0 || pu.y > 1.0 ) { gl_FragColor = vec4( itm( cur ), c0.a ); return; }
      vec3 h = toY( tm( safe( hist( pu ) ) ) );
      m1 /= 9.0; vec3 sd = sqrt( max( m2 / 9.0 - m1 * m1, 0.0 ) ); float px = length( ( vUv - pu ) * uRes );
      float g = mix( 1.35, 0.85, clamp( px / 24.0, 0.0, 1.0 ) ); vec3 lo = max( mn, m1 - sd * g ), hi = min( mx, m1 + sd * g );
      vec3 ce = 0.5 * ( lo + hi ), ex = 0.5 * ( hi - lo ) + 1e-4; vec3 v = h - ce; vec3 u = abs( v / ex ); float mu = max( u.x, max( u.y, u.z ) ); if ( mu > 1.0 ) h = ce + v / mu;
      float k = mix( 0.09, 0.2, clamp( px / 40.0, 0.0, 1.0 ) );
      gl_FragColor = vec4( itm( mix( toRGB( h ), cur, k ) ), c0.a );
    }`);

  const motion = mk({ ...Z, ...M, tColor: { value: null }, uStrength: { value: 0 } }, `varying vec2 vUv; ${VIEWPOS} ${SAFE} ${IGN} ${REPROJECT} uniform sampler2D tColor; uniform float uStrength;
    void main() {
      vec4 b = texture2D( tColor, vUv ); float car = isCar( b.a ); float z = texture2D( tDepth, vUv ).x;
      vec2 v = ( vUv - prevUv( vUv, z, car ) ) * uStrength; float l = length( v ); if ( l > 0.05 ) v *= 0.05 / l;
      if ( car > 0.5 || l * uRes.x < 0.6 ) { gl_FragColor = b; return; }
      vec3 a = b.rgb; float n = 1.0; float j = ign( gl_FragCoord.xy + uFrame * 5.588238 ) - 0.5;
      for ( int i = 0; i < 12; i ++ ) { float t = ( float( i ) + 0.5 + j ) / 12.0 - 0.5; vec4 s = texture2D( tColor, vUv + v * t ); float w = 1.0 - isCar( s.a ); a += s.rgb * w; n += w; }
      gl_FragColor = vec4( a / n, b.a );
    }`);

  const dof = mk({ ...Z, tColor: { value: null }, uFocus: { value: 8 }, uAperture: { value: 0 } }, `varying vec2 vUv; ${VIEWPOS} ${SAFE} ${IGN} uniform sampler2D tColor; uniform float uFocus; uniform float uAperture;
    float coc( vec2 uv ) { float d = - viewPos( uv ).z; return clamp( ( d - uFocus ) / max( d, 0.1 ) * uAperture, -1.0, 1.0 ); }
    void main() {
      vec4 b = texture2D( tColor, vUv ); float c0 = coc( vUv ); float r0 = abs( c0 );
      if ( uAperture <= 0.0 ) { gl_FragColor = b; return; }
      vec3 a = b.rgb; float n = 1.0; float an = ign( gl_FragCoord.xy + uFrame * 5.588238 ) * 6.2831853; float mr = 0.016;
      for ( int i = 1; i <= 28; i ++ ) {
        float r = sqrt( float( i ) / 28.0 ); float t = float( i ) * 2.39996323 + an; vec2 o = vec2( cos( t ) * uRes.y / uRes.x, sin( t ) ) * r * mr;
        float c = coc( vUv + o ); float w = smoothstep( r - 0.12, r + 0.02, c > c0 + 0.06 ? r0 : abs( c ) );
        vec3 s = min( safe( texture2D( tColor, vUv + o ).rgb ), 14.0 ); w *= 1.0 + luma( s ) * 0.05; a += s * w; n += w;
      }
      gl_FragColor = vec4( a / n, b.a );
    }`);

  /* bloom: the glare of a real lens, a wide pyramid rather than a thresholded glow */
  const LEVELS = 6;
  const down = mk({ tColor: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, `varying vec2 vUv; ${SAFE} uniform sampler2D tColor; uniform vec2 uTexel; uniform float uFirst;
    vec3 s( float x, float y ) { return safe( texture2D( tColor, vUv + vec2( x, y ) * uTexel ).rgb ); }
    vec3 k( vec3 c ) { return c / ( 1.0 + luma( c ) * 0.25 * uFirst ); }
    void main() {
      vec3 a = s( -2.0, 2.0 ), b = s( 0.0, 2.0 ), c = s( 2.0, 2.0 ), d = s( -2.0, 0.0 ), e = s( 0.0, 0.0 ), f = s( 2.0, 0.0 ), g = s( -2.0, -2.0 ), h = s( 0.0, -2.0 ), i = s( 2.0, -2.0 ), j = s( -1.0, 1.0 ), l = s( 1.0, 1.0 ), m = s( -1.0, -1.0 ), n = s( 1.0, -1.0 );
      vec3 r = k( ( j + l + m + n ) * 0.25 ) * 0.5 + ( k( ( a + b + d + e ) * 0.25 ) + k( ( b + c + e + f ) * 0.25 ) + k( ( d + e + g + h ) * 0.25 ) + k( ( e + f + h + i ) * 0.25 ) ) * 0.125;
      gl_FragColor = vec4( r, 1.0 );
    }`);
  const up = mk({ tColor: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } }, `varying vec2 vUv; uniform sampler2D tColor; uniform vec2 uTexel; uniform float uGain;
    vec3 s( float x, float y ) { return texture2D( tColor, vUv + vec2( x, y ) * uTexel ).rgb; }
    void main() { vec3 c = s( 0.0, 0.0 ) * 4.0 + ( s( -1.0, 0.0 ) + s( 1.0, 0.0 ) + s( 0.0, -1.0 ) + s( 0.0, 1.0 ) ) * 2.0 + s( -1.0, -1.0 ) + s( 1.0, -1.0 ) + s( -1.0, 1.0 ) + s( 1.0, 1.0 ); gl_FragColor = vec4( c / 16.0 * uGain, 1.0 ); }`);
  up.material.blending = THREE.AdditiveBlending;
  up.material.transparent = true;

  const final = mk({
    tColor: { value: null }, tBloom: { value: null }, uBloom: { value: 0.06 }, uExposure: { value: 1 }, uContrast: { value: 1.3 }, uSaturation: { value: 1.2 },
    uRes: Z.uRes, uTime: { value: 0 }, uBoost: { value: 0 }, uSharp: { value: 0.35 }, uGrain: { value: 0.022 }, uFade: { value: 0 },
  }, `varying vec2 vUv; ${SAFE} uniform sampler2D tColor; uniform sampler2D tBloom; uniform float uBloom; uniform float uExposure; uniform float uContrast; uniform float uSaturation;
    uniform vec2 uRes; uniform float uTime; uniform float uBoost; uniform float uSharp; uniform float uGrain; uniform float uFade; ${TONE}
    float h2( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
    vec3 tx( vec2 uv ) { return safe( texture2D( tColor, uv ).rgb ); }
    void main() {
      vec2 c = vUv - 0.5; float d = length( c * vec2( uRes.x / uRes.y, 1.0 ) ) / 1.02; vec2 t = 1.0 / uRes; vec3 col;
      float ca = ( 0.0007 + uBoost * 0.0045 ) * d * d;
      if ( uBoost > 0.01 ) { col = vec3( 0.0); for ( int i = 0; i < 6; i ++ ) { vec2 uv = vUv - c * uBoost * 0.03 * smoothstep( 0.35, 1.0, d ) * float( i ) / 5.0; col += vec3( tx( uv + c * ca ).r, tx( uv ).g, tx( uv - c * ca ).b ); } col /= 6.0; }
      else col = vec3( tx( vUv + c * ca ).r, tx( vUv ).g, tx( vUv - c * ca ).b );
      if ( uSharp > 0.0 ) {
        vec3 a = tx( vUv + vec2( t.x, 0.0 ) ), b = tx( vUv - vec2( t.x, 0.0 ) ), e = tx( vUv + vec2( 0.0, t.y ) ), f = tx( vUv - vec2( 0.0, t.y ) ); vec3 mn = min( col, min( min( a, b ), min( e, f ) ) ), mx = max( col, max( max( a, b ), max( e, f ) ) );
        vec3 sh = col + ( col - ( a + b + e + f ) * 0.25 ) * uSharp * 2.0; col = clamp( sh, mn * 0.85, mx * 1.12 );
      }
      #ifdef USE_BLOOM
        col = mix( col, texture2D( tBloom, vUv ).rgb * 0.203, uBloom );
      #endif
      col *= uExposure * mix( 1.0, 0.62, smoothstep( 0.45, 1.25, d ) );
      col *= vec3( 0.93, 1.0, 1.13 ); // camera white balance, a touch cool so the lamps read warm
      col = agx( col );
      // grade: cool the shadows a touch, keep highlights warm
      float l = luma( col ); col = mix( col * vec3( 0.95, 0.985, 1.07 ), col * vec3( 1.035, 1.005, 0.955 ), smoothstep( 0.04, 0.55, l ) );
      col = mix( col * 12.92, 1.055 * pow( max( col, 1e-6 ), vec3( 1.0 / 2.4 ) ) - 0.055, step( 0.0031308, col ) );
      float g = h2( gl_FragCoord.xy + fract( uTime * 7.13 ) * 611.0 ) + h2( gl_FragCoord.xy + 71.0 + fract( uTime * 3.77 ) * 419.0 ) - 1.0;
      col += g * uGrain * ( 1.0 - l * 0.6 );
      gl_FragColor = vec4( mix( col, vec3( 0.0 ), uFade ), 1.0 );
    }`);
  if (F.bloom) final.material.defines.USE_BLOOM = 1;
  if (F.ao) composite.material.defines.USE_AO = 1;
  if (F.scatter) composite.material.defines.USE_SCATTER = 1;

  const all = [ao, aoBlur, scatter, composite, taa, motion, dof, down, up, final];
  let hist = 0;
  let frame = 0;
  let reset = true;
  const prevVP = new THREE.Matrix4();
  const curVP = new THREE.Matrix4();
  const prevCar = new THREE.Matrix4();
  const carInv = new THREE.Matrix4();
  const camPos = new THREE.Vector3();
  const near = [];
  const halton = (i, b) => {
    let f = 1;
    let r = 0;
    while (i > 0) {
      f /= b;
      r += f * (i % b);
      i = Math.floor(i / b);
    }
    return r;
  };

  function dispose() {
    Object.values(rt).flat().forEach((t) => {
      t.depthTexture?.dispose();
      t.dispose();
    });
    for (const k of Object.keys(rt)) delete rt[k];
  }

  function setSize(w, h) {
    w = Math.max(2, Math.floor(w));
    h = Math.max(2, Math.floor(h));
    if (w === W && h === H && rt.scene) return;
    W = w;
    H = h;
    dispose();
    rt.scene = target(W, H, { depthBuffer: true, samples });
    if (needDepth && !samples) {
      rt.scene.depthTexture = new THREE.DepthTexture(W, H, THREE.UnsignedIntType);
      rt.scene.depthTexture.minFilter = rt.scene.depthTexture.magFilter = THREE.NearestFilter;
    }
    rt.a = target(W, H);
    rt.b = target(W, H);
    if (F.taa) rt.hist = [target(W, H), target(W, H)];
    const hw = Math.ceil(W / 2);
    const hh = Math.ceil(H / 2);
    if (F.ao) {
      rt.ao = target(hw, hh, { type: THREE.UnsignedByteType });
      rt.ao2 = target(hw, hh, { type: THREE.UnsignedByteType });
    }
    if (F.scatter) rt.sc = target(hw, hh);
    if (F.bloom) {
      rt.bloom = [];
      let bw = hw;
      let bh = hh;
      for (let i = 0; i < LEVELS && bw > 3 && bh > 3; i++) {
        rt.bloom.push(target(bw, bh));
        bw = Math.ceil(bw / 2);
        bh = Math.ceil(bh / 2);
      }
    }
    Z.uRes.value.set(W, H);
    composite.material.uniforms.uHalf.value.set(1 / hw, 1 / hh);
    aoBlur.material.uniforms.uTexel.value.set(1 / hw, 1 / hh);
    reset = true;
  }

  const draw = (q, to) => {
    renderer.setRenderTarget(to);
    q.render(renderer);
  };

  function render(dt, { blur = 0, boost = 0, cut = false, exposure = 1, car = null, head = null, focus = 0, aperture = 0, fade = 0, toScreen = true } = {}) {
    if (cut) reset = true;
    const depth = !!rt.scene.depthTexture;
    frame = (frame + 1) % 1024;
    U.uFrame.value = Z.uFrame.value = F.taa ? frame % 64 : 0;
    camera.updateMatrixWorld();
    const p = camera.projectionMatrix.elements;
    const p8 = p[8];
    const p9 = p[9];
    let jx = 0;
    let jy = 0;
    curVP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (F.taa) {
      const i = (frame % 8) + 1;
      jx = halton(i, 2) - 0.5;
      jy = halton(i, 3) - 0.5;
      p[8] += (jx * 2) / W;
      p[9] += (jy * 2) / H;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    Z.uProj.value.copy(camera.projectionMatrix);
    Z.uInvProj.value.copy(camera.projectionMatrixInverse);
    Z.uInvView.value.copy(camera.matrixWorld);
    renderer.setRenderTarget(rt.scene);
    renderer.render(scene, camera);
    p[8] = p8;
    p[9] = p9;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    let src = rt.scene;
    if (depth) {
      Z.tDepth.value = rt.scene.depthTexture;
      if (F.ao) {
        draw(ao, rt.ao);
        aoBlur.material.uniforms.tAO.value = rt.ao.texture;
        draw(aoBlur, rt.ao2);
      }
      if (F.scatter) {
        camPos.setFromMatrixPosition(camera.matrixWorld);
        near.length = 0;
        for (const l of lamps) if (l.on > 0) near.push([(l.x - camPos.x) ** 2 + (l.z - camPos.z) ** 2, l]);
        near.sort((a, b) => a[0] - b[0]);
        lampData.forEach((v, i) => {
          const l = near[i]?.[1];
          if (l) v.set(l.x, CITY.LAMP_Y, l.z, l.on * l.gain);
          else v.w = 0;
        });
        const u = scatter.material.uniforms;
        u.uCam.value.copy(camPos);
        if (head) {
          u.uHead.value.set(head.pos.x, head.pos.y, head.pos.z, head.on);
          u.uHeadDir.value.copy(head.dir);
        } else u.uHead.value.w = 0;
        draw(scatter, rt.sc);
      }
    }
    const cu = composite.material.uniforms;
    cu.tColor.value = src.texture;
    cu.tAO.value = rt.ao2?.texture || null;
    cu.tScatter.value = rt.sc?.texture || null;
    if (!depth && (composite.material.defines.USE_AO || composite.material.defines.USE_SCATTER)) {
      delete composite.material.defines.USE_AO;
      delete composite.material.defines.USE_SCATTER;
      composite.material.needsUpdate = true;
    }
    draw(composite, rt.a);
    src = rt.a;

    if (depth) {
      M.uInvVP.value.copy(curVP).invert();
      if (reset) prevVP.copy(curVP);
      M.uPrevVP.value.copy(prevVP);
      if (car) {
        if (reset) prevCar.copy(car);
        M.uCarM.value.multiplyMatrices(prevCar, carInv.copy(car).invert());
        prevCar.copy(car);
      }
    }
    if (F.dof && depth && aperture > 0.001) {
      const u = dof.material.uniforms;
      u.tColor.value = src.texture;
      u.uFocus.value = focus;
      u.uAperture.value = aperture;
      draw(dof, rt.b);
      src = rt.b;
    }
    if (F.taa) {
      const u = taa.material.uniforms;
      u.tColor.value = src.texture;
      u.tHistory.value = rt.hist[hist].texture;
      u.uReset.value = reset ? 1 : 0;
      u.uJitter.value.set(jx, jy);
      hist = 1 - hist;
      draw(taa, rt.hist[hist]);
      src = rt.hist[hist];
    }
    if (F.motion && depth && blur > 0 && !reset) {
      motion.material.uniforms.tColor.value = src.texture;
      motion.material.uniforms.uStrength.value = blur * Math.min(2, 1 / 60 / Math.max(dt, 1 / 240));
      const dst = src === rt.b ? rt.a : rt.b;
      draw(motion, dst);
      src = dst;
    }
    if (F.bloom) {
      let s = src;
      rt.bloom.forEach((t, i) => {
        const u = down.material.uniforms;
        u.tColor.value = s.texture;
        u.uTexel.value.set(1 / s.width, 1 / s.height);
        u.uFirst.value = i === 0 ? 1 : 0;
        draw(down, t);
        s = t;
      });
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      for (let i = rt.bloom.length - 1; i > 0; i--) {
        const u = up.material.uniforms;
        u.tColor.value = rt.bloom[i].texture;
        u.uTexel.value.set(1 / rt.bloom[i].width, 1 / rt.bloom[i].height);
        u.uGain.value = 0.92;
        draw(up, rt.bloom[i - 1]);
      }
      renderer.autoClear = ac;
      final.material.uniforms.tBloom.value = rt.bloom[0].texture;
    }
    const f = final.material.uniforms;
    f.tColor.value = src.texture;
    f.uExposure.value = exposure;
    f.uTime.value = (f.uTime.value + dt) % 100;
    f.uBoost.value += (boost - f.uBoost.value) * Math.min(1, dt * 5);
    f.uFade.value = fade;
    if (toScreen) draw(final, null);
    renderer.setRenderTarget(null);
    prevVP.copy(curVP);
    reset = false;
  }

  return {
    render, setSize, features: F, final, targets: rt,
    get size() { return [W, H]; },
    dispose() {
      dispose();
      all.forEach((q) => {
        q.material.dispose();
        q.dispose();
      });
    },
  };
}
