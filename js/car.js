// Procedural hero car: a low, wide sports coupe with clear-coat paint, LED lighting,
// GT wing, quad exhausts, multi-spoke wheels with brakes, and animated suspension.
// Faces -Z. About 4.7 m long, 2.0 m wide, 1.27 m tall.
import * as THREE from 'three';

const sstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const bump = (x, c, w) => Math.exp(-((x - c) * (x - c)) / (w * w));

// Plan-view and cross-section shaping applied to the extruded side profile.
function widthFactor(y, z) {
  const ends = 1 - 0.13 * sstep(1.55, 2.45, Math.abs(z));
  const roof = 1 - 0.3 * sstep(0.84, 1.24, y);
  const fender = 1 + 0.055 * (bump(z, -1.42, 0.55) + bump(z, 1.42, 0.6)) * bump(y, 0.62, 0.26);
  const waist = 1 - 0.03 * bump(z, 0, 0.6) * bump(y, 0.55, 0.2);
  return ends * roof * fender * waist;
}

function shellGeometry(draw, depth, bevel) {
  const shape = new THREE.Shape();
  draw(shape);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth, steps: 1, curveSegments: 28,
    bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.85, bevelSegments: 6,
  });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2); // profile x → world z (front is -z), extrusion → world x
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    p.setX(i, x * widthFactor(y, z));
  }
  geo.computeVertexNormals();
  return geo;
}

function canvasTex(w, h, draw, aniso = 4) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

export function buildSportsCar({ envMap = null, color = '#c8102e', accent = '#ffcc00', plate = 'UP65 PK 1108', aniso = 4 } = {}) {
  const root = new THREE.Group(); // positioned and yawed by the game
  const body = new THREE.Group(); // pitches and rolls with the suspension
  root.add(body);

  const env = { envMap, envMapIntensity: 1.4 };
  const paint = new THREE.MeshPhysicalMaterial({
    color, metalness: 0.55, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, ...env, envMapIntensity: 1.8,
  });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#04060b', metalness: 0.3, roughness: 0.03, clearcoat: 1, ...env, envMapIntensity: 2.4 });
  const carbonTex = canvasTex(64, 64, (g, w) => {
    g.fillStyle = '#0d0f13';
    g.fillRect(0, 0, w, w);
    for (let y = 0; y < w; y += 8) {
      for (let x = 0; x < w; x += 8) {
        g.fillStyle = (x + y) % 16 ? '#1b1e25' : '#121419';
        g.fillRect(x, y, 8, 8);
      }
    }
  }, aniso);
  carbonTex.wrapS = carbonTex.wrapT = THREE.RepeatWrapping;
  carbonTex.repeat.set(6, 6);
  const carbon = new THREE.MeshStandardMaterial({ color: '#ffffff', map: carbonTex, metalness: 0.5, roughness: 0.38, ...env });
  const blackGloss = new THREE.MeshStandardMaterial({ color: '#07080b', metalness: 0.6, roughness: 0.18, ...env });
  const matteBlack = new THREE.MeshStandardMaterial({ color: '#050608', roughness: 0.85 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#e6e9f0', metalness: 1, roughness: 0.12, ...env, envMapIntensity: 2 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#23262e', metalness: 0.92, roughness: 0.22, ...env });
  const rubber = new THREE.MeshStandardMaterial({ color: '#0c0d10', roughness: 0.9 });
  const discMat = new THREE.MeshStandardMaterial({ color: '#7d828c', metalness: 0.95, roughness: 0.35, ...env });
  const caliperMat = new THREE.MeshStandardMaterial({ color: accent, metalness: 0.3, roughness: 0.35, emissive: accent, emissiveIntensity: 0.08 });
  const lamp = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });
  const headMat = lamp('#3c3e44', 1);
  const drlMat = lamp('#dff4ff', 1);
  const tailMat = lamp('#4a0508', 1);
  const brakeMat = lamp('#4a0508', 1);

  // ---- Body shell
  const shell = new THREE.Mesh(
    shellGeometry((s) => {
      s.moveTo(-2.16, 0.3);
      s.lineTo(-2.25, 0.39);
      s.quadraticCurveTo(-2.3, 0.57, -2.08, 0.61);
      s.quadraticCurveTo(-1.42, 0.69, -0.93, 0.8);
      s.quadraticCurveTo(-0.46, 1.06, -0.05, 1.12);
      s.quadraticCurveTo(0.36, 1.16, 0.72, 1.11);
      s.quadraticCurveTo(1.45, 0.98, 2.04, 0.86);
      s.lineTo(2.22, 0.86);
      s.quadraticCurveTo(2.31, 0.7, 2.24, 0.42);
      s.lineTo(2.1, 0.28);
      s.lineTo(-2.16, 0.3);
    }, 1.74, 0.13),
    paint,
  );
  body.add(shell);

  // ---- Greenhouse glass (black panoramic canopy)
  const glassGeo = shellGeometry((s) => {
    s.moveTo(-0.9, 0.82);
    s.quadraticCurveTo(-0.46, 1.075, -0.05, 1.133);
    s.quadraticCurveTo(0.36, 1.172, 0.72, 1.122);
    s.quadraticCurveTo(1.28, 1.02, 1.74, 0.915);
    s.lineTo(1.55, 0.86);
    s.lineTo(-0.74, 0.79);
  }, 1.74, 0.13);
  glassGeo.scale(1.012, 1.004, 1);
  body.add(new THREE.Mesh(glassGeo, glass));

  // ---- Front end
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.035, 0.42), carbon);
  splitter.position.set(0, 0.2, -2.12);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.15, 0.12), matteBlack);
  grille.position.set(0, 0.36, -2.31);
  body.add(splitter, grille);
  for (const s of [-1, 1]) {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.12), matteBlack);
    intake.position.set(s * 0.68, 0.37, -2.27);
    intake.rotation.y = s * 0.28;
    body.add(intake);
    // LED headlight: dark housing, eyebrow DRL, twin projectors
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.06), blackGloss);
    housing.position.set(s * 0.63, 0.585, -2.2);
    housing.rotation.set(-0.35, s * 0.32, s * -0.12);
    const drl = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.022, 0.03), drlMat);
    drl.position.set(s * 0.63, 0.625, -2.205);
    drl.rotation.copy(housing.rotation);
    body.add(housing, drl);
    for (const k of [0, 1]) {
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.04, 16), headMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(s * (0.5 + k * 0.17), 0.58, -2.235 + k * 0.035);
      body.add(lens);
    }
    // hood vents
    const vent = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.012, 0.26), matteBlack);
    vent.position.set(s * 0.34, 0.715, -1.5);
    vent.rotation.x = 0.17;
    body.add(vent);
    // mirrors
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.05), carbon);
    stalk.position.set(s * 0.9, 0.91, -0.66);
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.09, 0.2), paint);
    mirror.position.set(s * 0.98, 0.94, -0.66);
    mirror.scale.z = 0.8;
    body.add(stalk, mirror);
    // side skirt and intake
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.085, 2.25), carbon);
    skirt.position.set(s * 0.985, 0.25, 0.02);
    const sideIntake = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.2, 0.5), matteBlack);
    sideIntake.position.set(s * 0.97, 0.56, 0.78);
    sideIntake.rotation.y = s * -0.12;
    body.add(skirt, sideIntake);
  }

  // ---- Rear end: light bar, diffuser, quad exhausts, wing
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.03, 0.03), tailMat);
  tailBar.position.set(0, 0.8, 2.255);
  body.add(tailBar);
  for (const s of [-1, 1]) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.03), brakeMat);
    c.position.set(s * 0.84, 0.73, 2.25);
    const c2 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.03), brakeMat);
    c2.position.set(s * 0.72, 0.655, 2.262);
    body.add(c, c2);
  }
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.13, 0.36), carbon);
  diffuser.position.set(0, 0.27, 2.12);
  body.add(diffuser);
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.3), carbon);
    fin.position.set(i * 0.26, 0.24, 2.2);
    body.add(fin);
  }
  const exhausts = [];
  const flameMats = [];
  for (const x of [-0.42, -0.3, 0.3, 0.42]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.16, 18, 1, true), chrome);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(x, 0.33, 2.25);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(0.045, 16), matteBlack);
    inner.position.set(x, 0.33, 2.24);
    body.add(tip, inner);
    // boost flame: additive cone pointing backwards
    const fm = new THREE.MeshBasicMaterial({ color: '#6fb8ff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.5, 12, 1, true), fm);
    flame.rotation.x = Math.PI / 2;
    flame.position.set(x, 0.33, 2.55);
    body.add(flame);
    exhausts.push(flame);
    flameMats.push(fm);
  }
  // GT wing
  for (const s of [-1, 1]) {
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.26, 0.16), carbon);
    stand.position.set(s * 0.55, 1.0, 1.98);
    stand.rotation.x = -0.25;
    body.add(stand);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.16, 0.42), carbon);
    plate.position.set(s * 0.96, 1.13, 2.02);
    body.add(plate);
  }
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.quadraticCurveTo(0.12, 0.07, 0.4, 0.02);
  wingShape.lineTo(0.4, 0.0);
  wingShape.quadraticCurveTo(0.15, 0.02, 0, 0);
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 1.9, bevelEnabled: false, curveSegments: 10 });
  wingGeo.translate(0, 0, -0.95);
  wingGeo.rotateY(-Math.PI / 2);
  const wing = new THREE.Mesh(wingGeo, carbon);
  wing.position.set(0, 1.12, 1.82);
  wing.rotation.x = 0.06;
  body.add(wing);

  // ---- Number plates (Varanasi registration)
  const plateTex = canvasTex(512, 112, (g, w, h) => {
    g.fillStyle = '#f4f4f0';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#111';
    g.lineWidth = 6;
    g.strokeRect(4, 4, w - 8, h - 8);
    g.fillStyle = '#1a3d8f';
    g.fillRect(8, 8, 46, h - 16);
    g.fillStyle = '#fff';
    g.font = '700 22px sans-serif';
    g.textAlign = 'center';
    g.fillText('IND', 31, h / 2 + 8);
    g.fillStyle = '#111';
    g.font = '800 64px "Saira Condensed", "Arial Narrow", sans-serif';
    g.textBaseline = 'middle';
    g.fillText(plate, w / 2 + 24, h / 2 + 4);
  }, aniso);
  const plateMat = new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.5 });
  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.114), plateMat);
  rearPlate.position.set(0, 0.52, 2.3);
  const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.1), plateMat);
  frontPlate.position.set(0, 0.29, -2.33);
  frontPlate.rotation.y = Math.PI;
  body.add(rearPlate, frontPlate);

  // ---- Wheels
  const R = 0.36;
  const tyreGeo = new THREE.CylinderGeometry(R, R, 0.3, 36);
  tyreGeo.rotateZ(Math.PI / 2);
  const wallGeo = new THREE.TorusGeometry(R - 0.035, 0.035, 10, 36);
  wallGeo.rotateY(Math.PI / 2);
  const barrelGeo = new THREE.CylinderGeometry(0.255, 0.255, 0.28, 28, 1, true);
  barrelGeo.rotateZ(Math.PI / 2);
  const lipGeo = new THREE.TorusGeometry(0.255, 0.012, 8, 36);
  lipGeo.rotateY(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(0.03, 0.2, 0.04);
  spokeGeo.translate(0, 0.13, 0);
  const hubGeo = new THREE.CylinderGeometry(0.06, 0.07, 0.05, 16);
  hubGeo.rotateZ(Math.PI / 2);
  const discGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.03, 32);
  discGeo.rotateZ(Math.PI / 2);
  const caliperGeo = new THREE.BoxGeometry(0.06, 0.16, 0.12);
  const archGeo = new THREE.RingGeometry(R + 0.03, R + 0.1, 32, 1, 0, Math.PI);

  const wheels = [];
  for (const [x, z] of [[-0.9, -1.42], [0.9, -1.42], [-0.9, 1.42], [0.9, 1.42]]) {
    const out = Math.sign(x);
    const pivot = new THREE.Group(); // steering
    pivot.position.set(x, R, z);
    const spin = new THREE.Group(); // rolling
    spin.add(new THREE.Mesh(tyreGeo, rubber));
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(wallGeo, rubber);
      wall.position.x = s * 0.13;
      spin.add(wall);
    }
    spin.add(new THREE.Mesh(barrelGeo, rimMat));
    const lip = new THREE.Mesh(lipGeo, chrome);
    lip.position.x = out * 0.14;
    spin.add(lip);
    for (let k = 0; k < 10; k++) {
      const sp = new THREE.Mesh(spokeGeo, rimMat);
      sp.position.x = out * 0.13;
      sp.rotation.x = (k / 10) * Math.PI * 2 + (k % 2 ? 0.08 : -0.08);
      spin.add(sp);
    }
    const hub = new THREE.Mesh(hubGeo, chrome);
    hub.position.x = out * 0.14;
    spin.add(hub);
    pivot.add(spin);
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.x = out * 0.03;
    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(out * 0.07, 0.12, -0.1);
    caliper.rotation.x = -0.6;
    pivot.add(disc, caliper);
    root.add(pivot);
    const arch = new THREE.Mesh(archGeo, matteBlack);
    arch.position.set(x * 1.11, R, z);
    arch.rotation.y = out * Math.PI / 2;
    body.add(arch);
    wheels.push({ pivot, spin, front: z < 0 });
  }

  // ---- Lighting attached to the car
  const headSpot = new THREE.SpotLight('#eaf4ff', 0, 80, 0.4, 0.5, 1.15);
  headSpot.position.set(0, 0.7, -2.2);
  headSpot.target.position.set(0, 0, -26);
  root.add(headSpot, headSpot.target);

  const gradient = (stops, w = 128, h = 256) =>
    canvasTex(w, h, (g) => {
      const grd = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) / 2);
      stops.forEach(([o, c]) => grd.addColorStop(o, c));
      g.fillStyle = grd;
      g.fillRect(0, 0, w, h);
    });
  const beamTex = canvasTex(256, 512, (g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h * 0.92, 0, w / 2, h * 0.6, h * 0.62);
    grd.addColorStop(0, 'rgba(235,245,255,0.95)');
    grd.addColorStop(0.45, 'rgba(225,238,255,0.35)');
    grd.addColorStop(1, 'rgba(225,238,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  });
  const beam = new THREE.Mesh(
    new THREE.PlaneGeometry(8, 20),
    new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  beam.rotation.x = -Math.PI / 2;
  beam.position.set(0, 0.035, -12);
  root.add(beam);

  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 5.4),
    new THREE.MeshBasicMaterial({ map: gradient([[0, 'rgba(90,200,255,0.9)'], [1, 'rgba(90,200,255,0)']]), transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = 0.025;
  root.add(glow);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.7, 5.6),
    new THREE.MeshBasicMaterial({ map: gradient([[0, 'rgba(0,0,0,0.92)'], [0.6, 'rgba(0,0,0,0.6)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.02;
  root.add(shadow);

  const tailGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 2.2),
    new THREE.MeshBasicMaterial({ map: gradient([[0, 'rgba(255,30,40,0.8)'], [1, 'rgba(255,30,40,0)']], 256, 256), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
  );
  tailGlow.rotation.x = -Math.PI / 2;
  tailGlow.position.set(0, 0.03, 3.1);
  root.add(tailGlow);

  // ---- State
  let lightsOn = false;
  const state = { pitch: 0, roll: 0, flameT: 0 };

  function setLights(on) {
    lightsOn = on;
    headMat.color.set(on ? '#ffffff' : '#3c3e44').multiplyScalar(on ? 4 : 1);
    drlMat.color.set('#dff4ff').multiplyScalar(on ? 4.5 : 1.2);
    tailMat.color.set(on ? '#ff1626' : '#4a0508').multiplyScalar(on ? 3 : 1);
    headSpot.intensity = on ? 260 : 0;
    beam.material.opacity = on ? 0.55 : 0;
    tailGlow.material.opacity = on ? 0.35 : 0;
  }

  /**
   * @param {number} dt
   * @param {{speed:number, steer:number, accel:number, braking:number, boost:number, slip:number}} s
   */
  function update(dt, s) {
    const roll = 1 - Math.exp(-6 * dt);
    const spinStep = (s.speed * dt) / R;
    for (const w of wheels) {
      w.spin.rotation.x -= spinStep;
      if (w.front) w.pivot.rotation.y = s.steer * 0.42;
    }
    const targetPitch = THREE.MathUtils.clamp(-s.accel * 0.0022, -0.035, 0.035);
    const targetRoll = THREE.MathUtils.clamp(-s.steer * Math.min(Math.abs(s.speed) / 30, 1) * 0.035, -0.04, 0.04);
    state.pitch += (targetPitch - state.pitch) * roll;
    state.roll += (targetRoll - state.roll) * roll;
    body.rotation.x = state.pitch;
    body.rotation.z = state.roll;
    body.position.y = Math.sin(performance.now() * 0.03) * 0.002 * Math.min(Math.abs(s.speed) / 20, 1);

    const b = s.braking > 0.1 || (lightsOn && Math.abs(s.speed) < 0.3);
    brakeMat.color.set(b ? '#ff2a36' : lightsOn ? '#ff1626' : '#4a0508').multiplyScalar(b ? 5 : lightsOn ? 2 : 1);
    tailGlow.material.opacity = lightsOn ? (b ? 0.75 : 0.35) : 0;

    state.flameT += dt * 40;
    exhausts.forEach((f, i) => {
      const on = s.boost > 0.05;
      const flick = 0.75 + Math.sin(state.flameT + i * 1.7) * 0.25;
      f.scale.set(1, on ? 0.6 + flick * 0.9 : 0.01, 1);
      flameMats[i].opacity = on ? 0.8 * s.boost * flick : 0;
      flameMats[i].color.set(i % 2 ? '#7cc4ff' : '#ff9a3c');
    });
  }

  return { group: root, body, wheels, setLights, update, paint };
}
