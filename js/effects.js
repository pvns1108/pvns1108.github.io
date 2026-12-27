// Tyre smoke and the spray that wheels throw up from a wet road.
import * as THREE from 'three';
import { FOG_GLSL, U } from './light.js';

export function createParticles(scene, count = 260) {
  const N = count;
  const pos = new Float32Array(N * 3);
  const data = new Float32Array(N * 4); // size, alpha, rotation, kind (0 smoke, 1 spray)
  const vel = new Float32Array(N * 3);
  const life = new Float32Array(N);
  const max = new Float32Array(N);
  const grow = new Float32Array(N);
  const a0 = new Float32Array(N);
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry();
  g.index = quad.index;
  g.setAttribute('position', quad.attributes.position);
  g.setAttribute('uv', quad.attributes.uv);
  const aP = new THREE.InstancedBufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aD = new THREE.InstancedBufferAttribute(data, 4).setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aP', aP);
  g.setAttribute('aD', aD);
  g.instanceCount = N;
  // four soft puffs in one sheet
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  let s = 7;
  const rnd = () => ((s = (s * 16807) % 2147483647) & 0xffff) / 0xffff;
  for (let i = 0; i < 4; i++) {
    const cx = (i % 2) * 128 + 64;
    const cy = (i >> 1) * 128 + 64;
    for (let k = 0; k < 46; k++) {
      const a = rnd() * 6.28;
      const r = Math.sqrt(rnd()) * 34;
      const rad = 10 + rnd() * 20;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      const gr = x.createRadialGradient(px, py, 0, px, py, rad);
      gr.addColorStop(0, 'rgba(255,255,255,0.12)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr;
      x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
  }
  const map = new THREE.CanvasTexture(c);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { map: { value: map }, uSkySH: U.uSkySH, uStreetSH: U.uStreetSH, uLampCol: U.uLampCol, uFog: U.uFog, uFogLamp: U.uFogLamp, uSkyGain: U.uSkyGain },
    vertexShader: `attribute vec3 aP; attribute vec4 aD; varying vec2 vUv; varying float vA; varying vec3 vW; varying float vK; varying float vFade;
      void main() { float c = cos( aD.z ), s = sin( aD.z ); vec2 q = mat2( c, s, -s, c ) * position.xy * aD.x; vec4 mv = viewMatrix * vec4( aP, 1.0 ); mv.xy += q; vA = aD.y; vK = aD.w; float id = float( gl_InstanceID % 4 );
        vUv = ( uv + vec2( mod( id, 2.0 ), floor( id / 2.0 ) ) ) * 0.5; vW = aP; vFade = smoothstep( 0.6, 2.6, - mv.z ); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `varying vec2 vUv; varying float vA; varying vec3 vW; varying float vK; varying float vFade; uniform sampler2D map; uniform vec3 uStreetSH[ 9 ]; uniform vec3 uLampCol; ${FOG_GLSL}
      void main() { float a = texture2D( map, vUv ).a * vA * vFade; if ( a < 0.003 ) discard;
        vec3 amb = uStreetSH[ 0 ] * 0.2821; float dz = mod( vW.z - 43.0 + 5.5, 11.0 ) - 5.5; float lamp = 1.0 / ( 52.0 + dz * dz );
        vec3 c = ( amb * 1.25 + uLampCol * lamp * 0.22 ) * mix( 0.62, 0.8, vK ); gl_FragColor = vec4( cityApplyFog( c, vW - cameraPosition, cameraPosition.y ), a ); }`,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  scene.add(mesh);
  let next = 0;
  function spawn(kind, px, py, pz, vx, vy, vz, size, alpha, ttl, growth) {
    const i = next;
    next = (next + 1) % N;
    pos.set([px, py, pz], i * 3);
    vel.set([vx, vy, vz], i * 3);
    data.set([size, 0, Math.random() * 6.28, kind], i * 4);
    life[i] = ttl;
    max[i] = ttl;
    grow[i] = growth;
    a0[i] = alpha;
  }
  const j = () => Math.random() - 0.5;
  return {
    mesh,
    smoke(px, py, pz, vx, vz, amount) {
      spawn(0, px + j() * 0.2, py, pz + j() * 0.2, vx + j() * 1.2, 0.5 + Math.random() * 0.8, vz + j() * 1.2, 0.5, 0.5 * amount, 1.5 + Math.random() * 0.7, 2.6);
    },
    spray(px, pz, vx, vz, amount) {
      spawn(1, px + j() * 0.18, 0.14, pz + j() * 0.3, vx + j() * 1.4, 0.9 + Math.random() * 1.3 * amount, vz + j() * 1.4, 0.34, 0.3 * amount, 0.55 + Math.random() * 0.35, 3.0);
    },
    update(dt) {
      let any = false;
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) { data[i * 4 + 1] = 0; continue; }
        any = true;
        life[i] -= dt;
        const k = Math.max(0, life[i] / max[i]);
        for (let q = 0; q < 3; q++) pos[i * 3 + q] += vel[i * 3 + q] * dt;
        const drag = Math.exp(-dt * 2.2);
        vel[i * 3] *= drag;
        vel[i * 3 + 2] *= drag;
        vel[i * 3 + 1] = data[i * 4 + 3] > 0.5 ? vel[i * 3 + 1] - 3.2 * dt : vel[i * 3 + 1] * drag;
        data[i * 4] += grow[i] * dt;
        data[i * 4 + 1] = a0[i] * k * Math.min(1, (1 - k) * 9);
      }
      mesh.visible = any;
      if (!any) return;
      aP.needsUpdate = true;
      aD.needsUpdate = true;
    },
  };
}
