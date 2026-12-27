// Hero car. Geometry: "Car Concept" by Eric Chadwick / Darmstadt Graphics Group (CC BY 4.0, after Unity Fan's CC0 car),
// rebuilt for this game with a GT wing, diffuser, quad exhausts, LED blade and Varanasi number plates.
// Faces -Z, 4.4 m long. Materials: flake paint under clear coat, tinted glass, carbon, lit instruments.
import * as THREE from 'three';
import { patchMaterial } from './light.js';

const canvasTex = (w, h, draw, aniso = 8, srgb = true) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  return t;
};

// Reflections: a cube map rendered around the car (sharp, moving with the street) blended over the static environment.
export const carCube = { tCarCube: { value: null }, uCarCube: { value: 0 } };
const CUBE_PARS = `uniform samplerCube tCarCube; uniform float uCarCube;
  vec3 carRadiance( const in vec3 v, const in vec3 n, const in float rough, const in vec3 base ) {
    if ( uCarCube <= 0.0 ) return base;
    vec3 r = reflect( - v, n );
    r = inverseTransformDirection( normalize( mix( r, n, rough * rough ) ), viewMatrix );
    return mix( base, textureLod( tCarCube, r, 1.0 + rough * 7.0 ).rgb, uCarCube * ( 1.0 - smoothstep( 0.5, 0.8, rough ) ) );
  }`;
const CUBE_RAD = `
    radiance += carRadiance( geometryViewDir, geometryNormal, material.roughness, getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) );
    #ifdef USE_CLEARCOAT
      clearcoatRadiance += carRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness, getIBLRadiance( geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness ) );
    #endif`;

// The car writes a marker into the alpha channel so the camera pipeline can track its motion separately.
const markCar = (sh) => {
  sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n#ifdef OPAQUE\n gl_FragColor.a = 0.25;\n#endif');
};
const glow = (p) => patchMaterial(new THREE.MeshBasicMaterial({ fog: false, ...p }), 'car-glow', markCar);

function reflective(mat, key, edit = null) {
  return patchMaterial(mat, `car-${key}`, (sh) => {
    Object.assign(sh.uniforms, carCube);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <envmap_physical_pars_fragment>', `#include <envmap_physical_pars_fragment>\n${CUBE_PARS}`)
      .replace('#include <lights_fragment_maps>', `#define CITY_RADIANCE ${CUBE_RAD.replace(/\n/g, ' ').replace(/#ifdef USE_CLEARCOAT|#endif/g, '')}\n#include <lights_fragment_maps>`);
    markCar(sh);
    // clear-coat terms only exist on materials that have one
    if (!(mat.isMeshPhysicalMaterial && mat.clearcoat > 0)) sh.fragmentShader = sh.fragmentShader.replace(/clearcoatRadiance \+= carRadiance\([^;]*;/, '');
    edit?.(sh);
  });
}

/**
 * @param {{pack, mid, ao, tires}} assets loaded meshes and textures
 */
export function buildSportsCar(assets, { color = '#a3060f', plate = 'UP65 PK 1108', aniso = 8 } = {}) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const { pack, mid, ao, tireN, treadN } = assets;
  if (ao) ao.channel = 1;
  const aoP = ao ? { aoMap: ao, aoMapIntensity: 1 } : {};

  const carbonTex = canvasTex(128, 128, (g, w) => {
    g.fillStyle = '#0a0b0d';
    g.fillRect(0, 0, w, w);
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const on = (x + y) % 4 < 2;
        const gr = on ? g.createLinearGradient(x * 16, 0, x * 16 + 16, 0) : g.createLinearGradient(0, y * 16, 0, y * 16 + 16);
        gr.addColorStop(0, '#0c0d10');
        gr.addColorStop(0.5, on ? '#25282e' : '#17191d');
        gr.addColorStop(1, '#0c0d10');
        g.fillStyle = gr;
        g.fillRect(x * 16, y * 16, 16, 16);
      }
    }
  }, aniso);
  carbonTex.wrapS = carbonTex.wrapT = THREE.RepeatWrapping;
  carbonTex.repeat.set(9, 9);

  // paint: deep candy red base with sparkling metal flakes under a glossy clear coat
  const flakes = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj;
        vec3 flakeHash( vec3 p ) { p = fract( p * vec3( 443.897, 441.423, 437.195 ) ); p += dot( p, p.yzx + 19.19 ); return fract( ( p.xxy + p.yzz ) * p.zyx ); }`)
      .replace('#include <clearcoat_normal_fragment_begin>', `
        #ifdef USE_CLEARCOAT
          vec3 clearcoatNormal = normal; // the coat stays smooth; only the metal under it is flaked
        #endif
        {
          float fd = 1.0 - smoothstep( 1.2, 6.5, length( vViewPosition ) );
          vec3 h = flakeHash( floor( vObj * 1500.0 ) + 0.5 ) - 0.5;
          normal = normalize( normal + mat3( viewMatrix ) * h * 0.2 * fd );
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // candy depth: the layer looks darker and richer at glancing angles
          vec3 vn = normalize( vNormal );
          float f = pow( 1.0 - abs( dot( vn, normalize( vViewPosition ) ) ), 1.6 );
          diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.34, 0.12, 0.16 ), f );
        }`);
  };
  const paint = reflective(new THREE.MeshPhysicalMaterial({ color, metalness: 0.82, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.02, ...aoP }), 'paint', flakes);
  const std = (key, p) => reflective(new THREE.MeshStandardMaterial({ ...aoP, ...p }), key);
  const plain = (p) => new THREE.MeshStandardMaterial(p);
  const M = {
    paint,
    panel: reflective(new THREE.MeshPhysicalMaterial({ color: '#0b0c0e', metalness: 0.5, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.04, ...aoP }), 'panel'),
    black: std('black', { color: '#0c0d0f', metalness: 0.1, roughness: 0.42, side: THREE.DoubleSide }),
    interior: std('std', { color: '#141518', metalness: 0, roughness: 0.72 }),
    accent: std('std', { color: '#5a0c0c', metalness: 0, roughness: 0.55, side: THREE.DoubleSide }),
    metal: std('std', { color: '#55585e', metalness: 0.9, roughness: 0.42 }),
    mechanical: std('std', { color: '#2b2d31', metalness: 0.8, roughness: 0.55 }),
    chrome: reflective(plain({ color: '#e6e8ea', metalness: 1, roughness: 0.07 }), 'std-noao'),
    caliper: std('std', { color: '#c98a00', metalness: 0.3, roughness: 0.32 }),
    disc: std('std', { color: '#8b8d90', metalness: 1, roughness: 0.32 }),
    tire: std('std', { color: '#0d0d0e', metalness: 0, roughness: 0.72, normalMap: tireN || null }),
    tread: std('std', { color: '#0b0b0c', metalness: 0, roughness: 0.85, normalMap: treadN || null }),
    rim: std('std', { color: '#17181b', metalness: 0.85, roughness: 0.3 }),
    rimface: std('std', { color: '#b9bcc2', metalness: 1, roughness: 0.16 }),
    carbon: reflective(new THREE.MeshPhysicalMaterial({ map: carbonTex, color: '#b8b8b8', metalness: 0.1, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.18 }), 'carbon'),
    exhaust: reflective(plain({ color: '#8d7f78', metalness: 1, roughness: 0.2 }), 'std-noao'),
    head: glow({ color: '#ffffff' }),
    brake: glow({ color: '#ff0000' }),
    tailbar: glow({ color: '#ff0000' }),
    signal: glow({ color: '#ff8a10' }),
    dash: glow({ color: '#0b0402' }),
    plate: plain({
      color: '#ffffff', roughness: 0.45, metalness: 0,
      map: canvasTex(1024, 228, (g, w, h) => {
        g.fillStyle = '#eceae2';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#17181a';
        g.lineWidth = 9;
        g.beginPath();
        g.roundRect?.(12, 12, w - 24, h - 24, 18);
        g.stroke();
        g.fillStyle = '#173a8c';
        g.font = '700 34px "Saira Condensed", Arial, sans-serif';
        g.textAlign = 'center';
        g.fillText('IND', 70, h * 0.78);
        g.strokeStyle = '#8d99b3';
        g.lineWidth = 4;
        g.beginPath();
        g.arc(70, h * 0.36, 24, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = '#111214';
        g.textBaseline = 'middle';
        let s = 170;
        do {
          s -= 4;
          g.font = `700 ${s}px "Saira Condensed", "Arial Narrow", Arial, sans-serif`;
        } while (g.measureText(plate).width > w - 190);
        g.fillText(plate, w / 2 + 48, h * 0.54);
      }, aniso),
    }),
    // tinted glass: the reflection stays at full strength while the cabin shows through the tint
    glass: reflective(new THREE.MeshPhysicalMaterial({
      color: '#04060a', metalness: 0, roughness: 0.03, transparent: true, depthWrite: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }), 'glass', (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
        float gf = pow( 1.0 - clamp( dot( normalize( vViewPosition ), normal ), 0.0, 1.0 ), 4.0 );
        gl_FragColor = vec4( outgoingLight * 1.35, mix( 0.62, 1.0, gf ) );`);
    }),
  };

  const wheels = [];
  const { track, axle, radius } = pack.meta;
  const wheelParts = [];
  for (const [, m] of pack.meshes) {
    const mat = M[m.mat] || M.black;
    if (m.group === 'body') {
      const mesh = new THREE.Mesh(m.geometry, mat);
      mesh.renderOrder = m.mat === 'glass' ? 3 : 0;
      mesh.userData.part = m.mat;
      body.add(mesh);
    } else wheelParts.push([m, mat]);
  }
  // blurred disc that takes over from the spokes at speed, as a camera shutter would see them
  const blurTex = canvasTex(256, 256, (g, w) => {
    const c = w / 2;
    for (let r = c - 1; r > 2; r--) {
      const t = r / c;
      const v = 26 + 60 * Math.max(0, Math.sin(t * 9.5)) * (1 - t * 0.5) + (t > 0.9 ? 70 : 0) + (t < 0.2 ? 60 : 0);
      g.fillStyle = `rgba(${v},${v},${v * 1.04},${t < 0.16 ? 1 : 0.82})`;
      g.beginPath();
      g.arc(c, c, r, 0, Math.PI * 2);
      g.fill();
    }
  }, 4);
  const blurGeo = new THREE.CircleGeometry(0.297, 48);
  blurGeo.rotateY(-Math.PI / 2);
  const blurMat = new THREE.MeshStandardMaterial({ map: blurTex, transparent: true, opacity: 0, metalness: 0.85, roughness: 0.35, depthWrite: false });
  for (const z of [-axle, axle]) {
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * track, radius, z);
      const flip = new THREE.Group();
      flip.scale.x = -side; // the master wheel is the left rear one
      pivot.add(flip);
      const spin = new THREE.Group();
      flip.add(spin);
      for (const [m, mat] of wheelParts) {
        const mesh = new THREE.Mesh(m.geometry, mat);
        (m.group === 'wheel' ? spin : flip).add(mesh);
      }
      const disc = new THREE.Mesh(blurGeo, blurMat);
      disc.position.x = -0.118;
      disc.renderOrder = 2;
      flip.add(disc);
      root.add(pivot);
      wheels.push({ pivot, spin, disc, front: z < 0, y: radius });
    }
  }
  // solid objects cast through one light shell instead of 60 parts
  const shell = new THREE.Mesh(mid, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  shell.castShadow = true;
  shell.receiveShadow = false;
  body.traverse((o) => {
    if (o.isMesh && o !== shell) {
      o.receiveShadow = !/glass|head|brake|tailbar|signal|dash/.test(o.userData.part || '');
      o.castShadow = false;
    }
  });
  wheels.forEach((w) => w.pivot.traverse((o) => o.isMesh && (o.receiveShadow = true)));
  body.add(shell);

  /* ---- lights that shine on the world ---- */
  const cookie = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    for (const [x, y, rx, ry, a] of [[0.36, 0.6, 0.34, 0.15, 0.75], [0.64, 0.6, 0.34, 0.15, 0.75], [0.44, 0.545, 0.16, 0.05, 0.9], [0.56, 0.545, 0.16, 0.05, 0.9], [0.5, 0.74, 0.46, 0.2, 0.28]]) {
      g.save();
      g.translate(x * w, y * h);
      g.scale(rx * w, ry * h);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      gr.addColorStop(0, `rgba(255,255,255,${a})`);
      gr.addColorStop(0.55, `rgba(235,242,255,${a * 0.42})`);
      gr.addColorStop(1, 'rgba(220,232,255,0)');
      g.fillStyle = gr;
      g.fillRect(-1, -1, 2, 2);
      g.restore();
    }
    // low-beam cut-off: crisp upper edge with the kick-up towards the kerb
    g.globalCompositeOperation = 'source-over';
    const cut = g.createLinearGradient(0, h * 0.47, 0, h * 0.53);
    cut.addColorStop(0, 'rgba(0,0,0,0.97)');
    cut.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = cut;
    g.fillRect(0, 0, w, h * 0.53);
  }, 1, false);
  const headSpot = new THREE.SpotLight('#dfeaff', 0, 70, 0.62, 0.35, 1.7);
  headSpot.position.set(0, 0.66, -2.05);
  headSpot.target.position.set(0, -0.35, -14);
  headSpot.map = cookie;
  headSpot.castShadow = true;
  headSpot.shadow.mapSize.set(512, 512);
  headSpot.shadow.camera.near = 0.5;
  headSpot.shadow.camera.far = 60;
  headSpot.shadow.bias = -0.002;
  headSpot.shadow.radius = 2;
  root.add(headSpot, headSpot.target);
  const tailGlow = new THREE.PointLight('#ff1408', 0, 7, 1.9);
  tailGlow.position.set(0, 0.5, 2.75);
  root.add(tailGlow);

  /* ---- exhaust flames (boost) ---- */
  const flameMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uT: { value: 0 }, uP: { value: 0 } },
    vertexShader: 'varying vec2 vUv; varying float vN; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = abs(dot(normalize(normalMatrix*normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
    fragmentShader: `varying vec2 vUv; varying float vN; uniform float uT; uniform float uP;
      float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      void main(){
        float l = 1.0 - vUv.y; // 0 at the pipe
        float turb = n(vec2(vUv.x * 9.0, l * 5.0 - uT * 11.0));
        float d = 0.5 + 0.5 * cos(l * 26.0 - uT * 2.0);
        vec3 c = mix(vec3(0.35, 0.62, 1.9), vec3(2.6, 0.95, 0.25), smoothstep(0.12, 0.7, l + turb * 0.25));
        float a = pow(vN, 1.4) * (1.0 - smoothstep(0.35, 1.0, l + turb * 0.35)) * mix(1.0, d, 0.45 * (1.0 - l));
        gl_FragColor = vec4(c * a * uP * 5.0, 1.0);
      }`,
  });
  const flameGeo = new THREE.CylinderGeometry(0.012, 0.045, 0.62, 18, 8, true);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.31);
  const flames = [-0.545, -0.425, 0.425, 0.545].map((x) => {
    const f = new THREE.Mesh(flameGeo, flameMat);
    f.position.set(x, 0.285, 2.0);
    f.visible = false;
    body.add(f);
    return f;
  });

  let lightsOn = false;
  const st = { pitch: 0, roll: 0, heave: 0, vPitch: 0, vRoll: 0, t: 0, brake: 0, boost: 0 };
  const HEAD = new THREE.Color(0.78, 0.9, 1.0);
  const RED = new THREE.Color(1.0, 0.018, 0.012);

  function setLights(on) {
    lightsOn = !!on;
    M.head.color.copy(HEAD).multiplyScalar(on ? 26 : 0.35);
    M.dash.color.setRGB(1, 0.32, 0.06).multiplyScalar(on ? 0.5 : 0.02);
    headSpot.intensity = on ? 900 : 0;
  }
  setLights(false);

  function update(dt, s) {
    st.t += dt;
    const step = (s.speed * dt) / radius;
    const v = Math.abs(s.speed);
    const blur = THREE.MathUtils.smoothstep(v, 9, 24);
    blurMat.opacity = blur * 0.88;
    for (const w of wheels) {
      w.spin.rotation.x -= step;
      w.disc.visible = blur > 0.02;
      if (w.front) w.pivot.rotation.y = s.steer * 0.42;
    }
    // damped springs: the body squats, dives and leans, then settles
    const h = Math.min(dt, 0.033);
    const tp = THREE.MathUtils.clamp(s.accel * 0.0011, -0.03, 0.02);
    const tr = THREE.MathUtils.clamp(s.steer * Math.min(v / 28, 1) * 0.036 + (s.slip || 0) * 0.002, -0.05, 0.05);
    st.vPitch += ((tp - st.pitch) * 95 - st.vPitch * 11) * h;
    st.vRoll += ((tr - st.roll) * 80 - st.vRoll * 10) * h;
    st.pitch += st.vPitch * h;
    st.roll += st.vRoll * h;
    body.rotation.x = st.pitch;
    body.rotation.z = st.roll;
    body.position.y = Math.sin(st.t * 31) * 0.0016 * Math.min(v / 20, 1) + Math.sin(st.t * 13.7) * 0.0022 * Math.min(v / 40, 1);

    const b = s.braking > 0.1 || (lightsOn && v < 0.3) ? 1 : 0;
    st.brake += (b - st.brake) * Math.min(1, dt * 18);
    M.brake.color.copy(RED).multiplyScalar(0.05 + (lightsOn ? 1.1 : 0) + st.brake * 9);
    M.tailbar.color.copy(RED).multiplyScalar(0.04 + (lightsOn ? 2.6 : 0) + st.brake * 7);
    M.signal.color.setRGB(1, 0.32, 0.02).multiplyScalar(lightsOn ? 0.9 : 0.12);
    const glowI = (lightsOn ? 0.5 : 0) + st.brake * 2.6;

    st.boost += ((s.boost > 0.05 ? s.boost : 0) - st.boost) * Math.min(1, dt * 14);
    const p = st.boost * (0.82 + 0.18 * Math.sin(st.t * 57));
    flameMat.uniforms.uT.value = st.t % 50;
    flameMat.uniforms.uP.value = p;
    tailGlow.intensity = glowI + p * 9;
    tailGlow.color.setRGB(1, THREE.MathUtils.lerp(0.02, 0.34, p / (p + glowI * 0.2 + 0.001)), THREE.MathUtils.lerp(0.01, 0.08, p));
    flames.forEach((f, i) => {
      f.visible = p > 0.02;
      f.scale.set(1, 1, 0.55 + p * (0.75 + 0.25 * Math.sin(st.t * 71 + i * 2.1)));
    });
  }

  return { group: root, body, wheels, setLights, update, paint, shell, materials: M, headSpot, get lights() { return lightsOn; } };
}
