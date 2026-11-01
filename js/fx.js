// Visual effects: post-processing stack, tyre smoke, cross-street traffic.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

// Cinematic finishing pass, applied after tone mapping:
// speed-driven radial blur, chromatic aberration, teal/orange grade, vignette, grain.
const FinishShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uBoost: { value: 0 },
    uGrain: { value: 0.035 },
    uVignette: { value: 1.0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uSpeed; uniform float uBoost;
    uniform float uGrain; uniform float uVignette; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float d = length(c);
      float blur = (uSpeed * 0.018 + uBoost * 0.03) * smoothstep(0.15, 0.75, d);
      vec3 col = vec3(0.0);
      float total = 0.0;
      for (int i = 0; i < 8; i++) {
        float t = float(i) / 7.0;
        vec2 uv = vUv - c * blur * t;
        float ca = (0.0015 + uBoost * 0.004) * d;
        col.r += texture2D(tDiffuse, uv + c * ca).r;
        col.g += texture2D(tDiffuse, uv).g;
        col.b += texture2D(tDiffuse, uv - c * ca).b;
        total += 1.0;
      }
      col /= total;
      // grade: cool shadows, warm highlights, gentle S-curve
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col * vec3(0.92, 1.0, 1.08), col * vec3(1.06, 1.0, 0.93), smoothstep(0.25, 0.8, l));
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.35);
      col *= 1.0 + uBoost * 0.08;
      // vignette
      col *= mix(1.0, smoothstep(0.85, 0.25, d), 0.55 * uVignette);
      // grain
      col += (hash(vUv * 1000.0 + uTime) - 0.5) * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export function createPost(renderer, scene, camera, { quality = 'high' } = {}) {
  const size = renderer.getDrawingBufferSize(new THREE.Vector2());
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 0 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), quality === 'high' ? 0.85 : 0.6, 0.6, 0.78);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const finish = new ShaderPass(FinishShader);
  composer.addPass(finish);
  return {
    composer,
    bloom,
    finish,
    setSize(w, h) {
      composer.setSize(w, h);
    },
    render(dt, { speed = 0, boost = 0 } = {}) {
      finish.uniforms.uTime.value = (finish.uniforms.uTime.value + dt) % 100;
      finish.uniforms.uSpeed.value += (speed - finish.uniforms.uSpeed.value) * Math.min(1, dt * 4);
      finish.uniforms.uBoost.value += (boost - finish.uniforms.uBoost.value) * Math.min(1, dt * 5);
      composer.render(dt);
    },
  };
}

/* ------------------------------------------------------------------ */
/* Tyre smoke: a pooled particle system with per-particle size and alpha */
/* ------------------------------------------------------------------ */
export function createSmoke(scene, count = 220) {
  const pos = new Float32Array(count * 3);
  const alpha = new Float32Array(count);
  const size = new Float32Array(count);
  const vel = new Float32Array(count * 3);
  const life = new Float32Array(count);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { map: { value: new THREE.CanvasTexture(c) }, color: { value: new THREE.Color('#c9d2e4') } },
    vertexShader: `attribute float aAlpha; attribute float aSize; varying float vA;
      void main(){ vA = aAlpha; vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = aSize * (320.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 color; varying float vA;
      void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(color, t.a * vA); }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  let next = 0;
  return {
    emit(x, y, z, vx, vz, amount = 1) {
      const i = next;
      next = (next + 1) % count;
      pos.set([x, y, z], i * 3);
      vel.set([vx + (Math.random() - 0.5) * 1.5, 0.8 + Math.random() * 1.2, vz + (Math.random() - 0.5) * 1.5], i * 3);
      life[i] = 1;
      size[i] = 0.6 * amount;
      alpha[i] = 0.5 * amount;
    },
    update(dt) {
      for (let i = 0; i < count; i++) {
        if (life[i] <= 0) {
          alpha[i] = 0;
          continue;
        }
        life[i] -= dt * 0.7;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        vel[i * 3] *= 0.96;
        vel[i * 3 + 2] *= 0.96;
        size[i] += dt * 3.2;
        alpha[i] = Math.max(0, life[i]) * 0.45;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aAlpha.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
    },
  };
}

/* ------------------------------------------------------------------ */
/* Cross-street traffic: simple cars with lights that yield to the player */
/* ------------------------------------------------------------------ */
export function createTraffic(scene, crossStreets, { colors = ['#1f2a44', '#3a3f4a', '#5a1820', '#d8dbe2', '#14161c', '#2b4a3a'] } = {}) {
  const bodyGeo = new THREE.BoxGeometry(4.3, 0.75, 1.85);
  bodyGeo.translate(0, 0.62, 0);
  const cabinGeo = new THREE.BoxGeometry(2.2, 0.55, 1.6);
  cabinGeo.translate(-0.2, 1.25, 0);
  const headGeo = new THREE.BoxGeometry(0.05, 0.12, 1.5);
  const glassMat = new THREE.MeshStandardMaterial({ color: '#06080d', metalness: 0.6, roughness: 0.15 });
  const headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4dc').multiplyScalar(3), toneMapped: false });
  const tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2030').multiplyScalar(2.5), toneMapped: false });
  const cars = [];
  crossStreets.forEach((cz, i) => {
    for (const dir of [1, -1]) {
      const g = new THREE.Group();
      const paint = new THREE.MeshStandardMaterial({ color: colors[(i * 2 + (dir > 0 ? 0 : 1)) % colors.length], metalness: 0.5, roughness: 0.35 });
      g.add(new THREE.Mesh(bodyGeo, paint), new THREE.Mesh(cabinGeo, glassMat));
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(2.16, 0.7, 0);
      const tail = new THREE.Mesh(headGeo, tailMat);
      tail.position.set(-2.16, 0.75, 0);
      g.add(head, tail);
      // lane: drive on the left relative to travel direction
      g.position.set((Math.random() - 0.5) * 300, 0, cz + (dir > 0 ? -2.6 : 2.6));
      g.rotation.y = dir > 0 ? 0 : Math.PI;
      scene.add(g);
      cars.push({ g, dir, cz, speed: 9 + Math.random() * 7, v: 0 });
    }
  });
  return {
    update(dt, player) {
      for (const c of cars) {
        const x = c.g.position.x;
        // yield: stop before the main road if the player is near this junction
        const nearJunction = Math.abs(player.z - c.cz) < 16;
        const before = c.dir > 0 ? x < -9 && x > -20 : x > 9 && x < 20;
        const target = nearJunction && before ? 0 : c.speed;
        c.v += (target - c.v) * Math.min(1, dt * (target ? 1.2 : 4));
        c.g.position.x += c.dir * c.v * dt;
        if (c.g.position.x > 210) c.g.position.x = -210;
        if (c.g.position.x < -210) c.g.position.x = 210;
      }
    },
  };
}
