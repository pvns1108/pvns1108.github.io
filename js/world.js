// Assembles PK City: loads the asset packs, lays out streets, buildings, trees, people and traffic,
// and owns the lights that follow the player (lamp shadows, moving reflections on the car).
import * as THREE from 'three';
import { installLighting, createSky, CITY, U, lamps, buildSpillMap, captureStreetSH } from './light.js';
import { loadPack, loadTexture, loadTextureArray } from './assets.js';
import { buildStreets, createMirror, noiseTexture, MAIN_ONLY, MIRROR_ONLY } from './ground.js';
import { createCity, WALLS } from './city.js';
import { createProps } from './props.js';
import { createPeople } from './people.js';
import { createTraffic, mirrorCar, vehicleMaterial, codeGeometry } from './traffic.js';
import { buildSportsCar, carCube } from './car.js';
import { mergeStatic } from './signs.js';

const PEOPLE = ['driver', 'm15', 'm17', 'f06', 'f03', 'm11'];

/** lite: phones and weak GPUs get smaller texture arrays and the light car body. */
export async function loadWorldAssets(renderer, { lite = false } = {}) {
  const data = { srgb: false };
  const t = (n, o) => loadTexture(`${n}.webp`, { half: lite && !/leaves|tread/.test(n), ...o });
  const aniso = Math.min(lite ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
  const size = lite ? 512 : 1024;
  const people = lite ? PEOPLE.slice(0, 4) : PEOPLE;
  const [car, carMid, carFar, carTiny, kit, props, trees, peoplePack, tex, wallA, wallN, faces] = await Promise.all([
    loadPack('car.json'), loadPack('car_mid.json'), loadPack('car_far.json'), loadPack('car_tiny.json'), loadPack('kit.json'), loadPack('props.json'), loadPack('trees.json'), loadPack('people.json'),
    Promise.all([
      t('sky', { ...data, mip: false }), t('car_ao', { ...data, repeat: false }), t('car_tread_n', data), t('asphalt', { aniso }), t('asphalt_n', { ...data, aniso }), t('asphalt2_n', { ...data, aniso }), t('paver', { aniso }), t('paver_n', { ...data, aniso }),
      t('concrete_n', data), t('rooms', { ...data, repeat: false, aniso: 2 }), t('signs', { repeat: false, aniso }), t('leaves', { repeat: false, aniso: 2 }), t('bark', { aniso: 2 }), t('bark_n', data), t('grass', { aniso: 4 }),
    ]),
    loadTextureArray(renderer, WALLS.map((w) => `${w}.webp`), size, { aniso }), loadTextureArray(renderer, WALLS.map((w) => `${w}_n.webp`), size, { srgb: false, aniso }),
    Promise.all(people.map((n) => t(`p_${n}`, { repeat: false, aniso: 4 }))),
  ]);
  const [sky, carAO, tread, asphalt, asphaltN, crackN, paver, paverN, concreteN, rooms, signs, leaves, bark, barkN, grass] = tex;
  tread.repeat.set(1, 4);
  return {
    packs: { car, carMid, carFar, carTiny, kit, props, trees, people: peoplePack },
    tex: { sky, carAO, tread, asphalt, asphaltN, crackN, paver, paverN, concreteN, rooms, signs, leaves, bark, barkN, grass, wallA, wallN, noise: noiseTexture() },
    faces: Object.fromEntries(people.map((n, i) => [n, faces[i]])),
  };
}

export function createWorld({ renderer, scene, assets, rnd, aniso = 8 }) {
  installLighting(); // no effect if the page has already installed it with its own options
  const { packs, tex, faces } = assets;
  const reserved = [];
  const reserve = (side, zA, zB) => reserved.push({ side, z0: Math.min(zA, zB), z1: Math.max(zA, zB) });
  const isReserved = (side, z0, z1) => reserved.some((r) => r.side === side && z1 > r.z0 && z0 < r.z1);

  scene.add(createSky(tex.sky));
  const mirror = createMirror(renderer);
  const streets = buildStreets(scene, tex, mirror);
  const city = createCity(packs.kit, tex, rnd);
  const props = createProps(scene, packs, tex, rnd);

  /* hero car: full body for the camera, one light shell for the road's reflection */
  const midGeo = packs.carMid.meshes.get('car').geometry;
  const hero = buildSportsCar({ pack: packs.car, mid: midGeo, ao: tex.carAO, treadN: tex.tread }, { aniso });
  hero.group.traverse((o) => o.isMesh && o.layers.set(MAIN_ONLY));
  const ghost = mirrorCar(midGeo, '#a3060f');
  hero.body.add(ghost);
  hero.ghost = ghost;
  hero.group.userData.live = true;
  scene.add(hero.group);

  // Hide the bodywork but never the car's lights: a change in the number of lights would recompile every shader.
  const showCar = (v) => {
    hero.body.visible = v;
    hero.wheels.forEach((w) => (w.pivot.visible = v));
  };
  /** A parked car in any colour (the light body, lamps off). */
  function makeCar(paint) {
    const m = vehicleMaterial();
    m.userData.paint = new THREE.Color(paint);
    m.userData.lights.value.set(0, 0, 0);
    const mesh = new THREE.Mesh(codeGeometry(midGeo), m);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }

  /* the two nearest street lamps cast real shadows that sweep past as you drive */
  const spots = (renderer.shadowMap.enabled ? [0, 1] : []).map(() => {
    const s = new THREE.SpotLight('#ffffff', 0, 40, 1.12, 0.2, 2);
    s.castShadow = true;
    s.shadow.mapSize.set(1024, 1024);
    s.shadow.camera.near = 0.5;
    s.shadow.camera.far = 34;
    s.shadow.bias = -0.0012;
    s.shadow.radius = 3;
    s.userData.k = -99;
    s.userData.fade = 0;
    return s;
  });
  // add in front of the car's own spotlight, so their shadow maps keep slots 0 and 1
  scene.children.unshift(...spots.flatMap((s) => [s, s.target]));
  spots.forEach((s) => { s.parent = scene; s.target.parent = scene; });

  function lampShadows(x, z, dt, on) {
    spots.forEach((s, side) => {
      let best = null;
      let bd = Infinity;
      for (const l of lamps) {
        if (l.s !== side) continue;
        const d = Math.abs(l.z - z);
        if (d < bd) { bd = d; best = l; }
      }
      const u = s.userData;
      const v = U.uLampShadow.value;
      if (!on || !best) { v.setComponent(2 + side, 0); return; }
      if (u.k !== best.k) {
        // fade the old shadow out before handing over to the next lamp
        u.fade = Math.max(0, u.fade - dt * 7);
        if (u.fade <= 0 || u.k === -99) {
          u.k = best.k;
          s.position.set(best.x, CITY.LAMP_Y, best.z);
          s.target.position.set(best.x - best.side * 1.5, 0, best.z);
          s.updateMatrixWorld();
          s.target.updateMatrixWorld();
        }
      } else u.fade = Math.min(1, u.fade + dt * 6);
      v.setComponent(side, u.k);
      v.setComponent(2 + side, u.fade);
    });
  }

  /* ordinary buildings between the landmarks, taller blocks behind, skyline beyond */
  function fill() {
    const styles = ['stucco', 'plaster', 'brick', 'concrete', 'ribbon', 'glass', 'oldbrick', 'stucco', 'plaster', 'stucco'];
    const crossing = (zc, d, pad = 7) => CITY.CROSS.some((c) => Math.abs(zc - c) < d / 2 + pad);
    let lastStyle = '';
    for (const side of [-1, 1]) {
      let z = CITY.ROAD_Z0 + 26;
      while (z > CITY.ROAD_Z1 + 8) {
        const bays = 3 + Math.floor(rnd() * 3);
        const d = bays * 3.6;
        const zc = z - d / 2;
        if (isReserved(side, z - d, z)) { z -= 1.2; continue; }
        if (crossing(zc, d)) { z -= 1.2; continue; }
        const w = 10.8 + Math.floor(rnd() * 2) * 3.6;
        let style = styles[Math.floor(rnd() * styles.length)];
        if (style === lastStyle) style = styles[Math.floor(rnd() * styles.length)];
        lastStyle = style;
        city.building({ x: side * (city.FACE_X + w / 2), z: zc, w, d: d - 0.12, h: 11 + rnd() * (style === 'glass' || style === 'ribbon' ? 26 : 18), side, style });
        z -= d;
      }
      z = CITY.ROAD_Z0 + 34;
      while (z > CITY.ROAD_Z1 - 40) {
        const d = 14 + rnd() * 10;
        const zc = z - d / 2;
        if (!crossing(zc, d)) {
          const w = 14 + rnd() * 8;
          city.distant({ x: side * (43 + w / 2 + rnd() * 6), z: zc, w, d: d - 2, h: 20 + rnd() * 46 });
        }
        z -= d;
      }
    }
    for (let i = 0; i < 280; i++) {
      const s = i % 2 ? 1 : -1;
      city.distant({ x: s * (84 + rnd() * 240), z: 190 - rnd() * 1080, w: 14 + rnd() * 16, d: 14 + rnd() * 16, h: 22 + rnd() * rnd() * 95 });
    }
    // the far end stays open in the middle: that is where the sun went down
    for (let i = 0; i < 40; i++) {
      const s = i % 2 ? 1 : -1;
      const x = s * (30 + rnd() * 170);
      city.distant({ x, z: -690 - rnd() * 240, w: 14 + rnd() * 18, d: 14 + rnd() * 16, h: 24 + rnd() * 80 * Math.min(1, Math.abs(x) / 90) });
    }
    for (let i = 0; i < 26; i++) city.distant({ x: (rnd() - 0.5) * 360, z: 130 + rnd() * 160, w: 16 + rnd() * 16, d: 16 + rnd() * 14, h: 24 + rnd() * 60 });
  }

  let people = null;
  let traffic = null;
  let cableMesh = null;
  function finish({ crowd = 30 } = {}) {
    fill();
    const merged = mergeStatic(scene); // before the moving lists are added
    const stats = { ...city.build(scene), merged };
    const spans = props.furnish((side, z, what) => isReserved(side, z - 3, z + 3) && what !== 'lamp');
    props.build();
    cableMesh = props.cables(spans);
    traffic = createTraffic(scene, packs.carFar.meshes.get('car').geometry, packs.carTiny.meshes.get('car').geometry, rnd);
    people = createPeople(scene, { pack: packs.people, textures: faces }, rnd, { crowd, avoid: () => false });
    buildSpillMap();
    return stats;
  }

  /* light and reflections measured from the finished street */
  let envTarget = null;
  const pmrem = new THREE.PMREMGenerator(renderer);
  function captureEnvironment(z = -20, { size = 256 } = {}) {
    showCar(false);
    const wasOn = mirror.enabled;
    mirror.set(false);
    const tone = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.needsUpdate = true;
    const pts = [[0, 2.2, z], [0, 2.2, z - 70], [0, 2.2, z - 170]];
    const ok = captureStreetSH(renderer, scene, pts, { layers: [MAIN_ONLY] });
    const rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
    const cc = new THREE.CubeCamera(0.5, 900, rt);
    cc.position.set(0, 7, z);
    cc.children.forEach((c) => c.layers.enable(MAIN_ONLY));
    cc.update(renderer, scene);
    const next = pmrem.fromCubemap(rt.texture);
    envTarget?.dispose();
    envTarget = next;
    scene.environment = next.texture;
    rt.dispose();
    if (ok) captureStreetSH(renderer, scene, pts, { layers: [MAIN_ONLY] }); // second bounce
    renderer.toneMapping = tone;
    mirror.set(wasOn);
    showCar(true);
    return ok;
  }

  /** A first environment from the sky alone, so shaders are compiled once, in their final form. */
  function skyEnvironment() {
    const only = new THREE.Scene();
    const sky = scene.children.find((o) => o.renderOrder === -10);
    const tone = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    only.add(sky);
    envTarget = pmrem.fromScene(only, 0, 0.1, 1400);
    scene.add(sky);
    renderer.toneMapping = tone;
    scene.environment = envTarget.texture;
  }

  /* moving reflections: one or two faces of a cube around the car, every frame */
  const cube = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const cubeCam = new THREE.CubeCamera(0.6, 320, cube);
  let cubeReady = false;
  cubeCam.children.forEach((c) => { c.layers.set(0); c.layers.enable(MIRROR_ONLY); });
  let face = 0;
  function carReflections(on, faces_ = 1) {
    carCube.uCarCube.value = on && cubeReady ? 1 : 0;
    if (!on) { cubeReady = false; face = 0; return; }
    if (!carCube.tCarCube.value) carCube.tCarCube.value = cube.texture;
    if (cubeCam.coordinateSystem !== renderer.coordinateSystem) { cubeCam.coordinateSystem = renderer.coordinateSystem; cubeCam.updateCoordinateSystem(); }
    cubeCam.position.copy(hero.group.position).setY(0.95);
    cubeCam.updateMatrixWorld();
    ghost.visible = false;
    const wasOn = mirror.enabled;
    mirror.set(false);
    const need = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    const prev = renderer.getRenderTarget();
    for (let i = 0; i < faces_; i++) {
      renderer.setRenderTarget(cube, face);
      renderer.render(scene, cubeCam.children[face]);
      face = (face + 1) % 6;
      if (face === 0) cubeReady = true;
    }
    renderer.setRenderTarget(prev);
    renderer.shadowMap.needsUpdate = need;
    mirror.set(wasOn);
    ghost.visible = true;
  }

  return {
    scene, city, props, hero, mirror, streets, spots, reserve, isReserved, makeCar, finish, skyEnvironment, captureEnvironment, carReflections, lampShadows, assets,
    get people() { return people; },
    get traffic() { return traffic; },
    get cables() { return cableMesh; },
    updateLOD(z, range, dir = -1) {
      city.updateLOD(z, range, dir);
      props.updateLOD(z, Math.min(range * 0.85, 70), dir);
    },
  };
}
