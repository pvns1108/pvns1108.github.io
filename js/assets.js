// Asset loading: compact mesh packs (PKM1), textures and texture arrays, with one progress counter.
import * as THREE from 'three';

const BASE = new URL('../assets/world/', import.meta.url).href;
export const assetUrl = (name) => BASE + name;

const listeners = new Set();
let wanted = 0;
let done = 0;
export const onProgress = (fn) => listeners.add(fn);
const bump = () => {
  done++;
  for (const fn of listeners) fn(wanted ? done / wanted : 1);
};
function track(promise) {
  wanted++;
  return promise.then((v) => (bump(), v), (e) => { bump(); throw e; });
}

async function gunzip(bytes) {
  if (typeof DecompressionStream !== 'undefined') {
    const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  const { gunzipSync } = await import('three/addons/libs/fflate.module.js');
  return gunzipSync(bytes);
}

function fromBase64(s) {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s);
  const b = atob(s);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

const un16 = (src, off, n, c, signed) => {
  const out = signed ? new Int16Array(n * c) : new Uint16Array(n * c);
  const hi = off + n * c;
  for (let k = 0; k < c; k++) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      const j = k * n + i;
      v = (v + (src[off + j] | (src[hi + j] << 8))) & 65535;
      out[i * c + k] = v;
    }
  }
  return out;
};
const un8 = (src, off, n, c, signed) => {
  const out = signed ? new Int8Array(n * c) : new Uint8Array(n * c);
  for (let k = 0; k < c; k++) {
    let v = 0;
    for (let i = 0; i < n; i++) {
      v = (v + src[off + k * n + i]) & 255;
      out[i * c + k] = v;
    }
  }
  return out;
};

function decode(raw) {
  const dv = new DataView(raw.buffer, raw.byteOffset);
  const hl = dv.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(raw.subarray(8, 8 + hl)));
  const d = raw.subarray(8 + hl);
  const meshes = new Map();
  for (const m of head.meshes) {
    const g = new THREE.BufferGeometry();
    const n = m.count;
    for (const [name, [type, c, off]] of Object.entries(m.attrs)) {
      const signed = type[0] === 'i';
      const a = type.endsWith('16') ? un16(d, off, n, c, signed) : un8(d, off, n, c, signed);
      if (name === 'position') {
        const p = new Float32Array(n * 3);
        for (let k = 0; k < 3; k++) {
          const s = (m.bmax[k] - m.bmin[k]) / 65535;
          for (let i = 0; i < n; i++) p[i * 3 + k] = m.bmin[k] + a[i * 3 + k] * s;
        }
        g.setAttribute(name, new THREE.BufferAttribute(p, 3));
      } else if (name === 'uv' || name === 'uv1') {
        const r = m[`${name}r`];
        const p = new Float32Array(n * 2);
        for (let i = 0; i < n; i++) {
          p[i * 2] = r[0] + (a[i * 2] / 65535) * r[2];
          p[i * 2 + 1] = r[1] + (a[i * 2 + 1] / 65535) * r[3];
        }
        g.setAttribute(name, new THREE.BufferAttribute(p, 2));
      } else if (name === 'normal') {
        // pad to four components: three-component byte/short attributes are slow on some GPUs
        const p = type === 'i16' ? new Int16Array(n * 4) : new Int8Array(n * 4);
        for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) p[i * 4 + k] = a[i * 3 + k];
        const ib = new THREE.InterleavedBuffer(p, 4);
        g.setAttribute(name, new THREE.InterleavedBufferAttribute(ib, 3, 0, true));
      } else {
        g.setAttribute(name, new THREE.BufferAttribute(a, c, name !== 'skinIndex'));
      }
    }
    const idx = n > 65535 ? new Uint32Array(m.icount) : new Uint16Array(m.icount);
    const N = m.icount;
    let v = 0;
    for (let i = 0; i < N; i++) {
      const o = m.index + i;
      const z = (d[o] | (d[o + N] << 8) | (d[o + 2 * N] << 16) | (d[o + 3 * N] << 24)) >>> 0;
      v += (z >>> 1) ^ -(z & 1);
      idx[i] = v;
    }
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingBox = new THREE.Box3(new THREE.Vector3(...m.bmin), new THREE.Vector3(...m.bmax));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
    meshes.set(m.name, { geometry: g, mat: m.mat, group: m.group, extra: m.extra });
  }
  const blobs = {};
  for (const [name, [n, c, off, scale]] of Object.entries(head.meta?.blobs || {})) {
    const q = un16(d, off, n, c, true);
    blobs[name] = { frames: n, size: c, data: Float32Array.from(q, (x) => (x / 32767) * scale) };
  }
  return { meshes, blobs, meta: head.meta };
}

/** Load a PKM1 mesh pack (base64 gzip in a JSON string, so any static host serves it). */
export function loadPack(name) {
  return track(
    fetch(assetUrl(name))
      .then((r) => {
        if (!r.ok) throw new Error(`${name}: ${r.status}`);
        return r.json();
      })
      .then((s) => gunzip(fromBase64(s)))
      .then(decode),
  );
}

const texLoader = new THREE.TextureLoader();
export function loadTexture(name, { srgb = true, repeat = true, aniso = 8, flipY = true, mip = true, base = BASE, half = false } = {}) {
  return track(
    texLoader.loadAsync(base + name).then((t) => {
      if (half) {
        // phones: a quarter of the memory, no visible difference on a small screen
        const c = document.createElement('canvas');
        c.width = Math.max(1, t.image.width >> 1);
        c.height = Math.max(1, t.image.height >> 1);
        c.getContext('2d').drawImage(t.image, 0, 0, c.width, c.height);
        t = new THREE.CanvasTexture(c);
      }
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = aniso;
      t.flipY = flipY;
      if (!mip) {
        t.generateMipmaps = false;
        t.minFilter = THREE.LinearFilter;
      }
      return t;
    }),
  );
}

/** Pack same-sized images into one texture array, uploaded layer by layer without a CPU readback. */
export async function loadTextureArray(renderer, names, size, { srgb = true, aniso = 8 } = {}) {
  const imgs = await Promise.all(names.map((n) => track(texLoader.loadAsync(assetUrl(n)).then((t) => t.image))));
  const t = new THREE.DataArrayTexture(new Uint8Array(size * size * 4 * names.length), size, size, names.length);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  renderer.initTexture(t);
  t.image.data = null; // the layers below are uploaded straight from the images
  const gl = renderer.getContext();
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  renderer.state.activeTexture(gl.TEXTURE0);
  renderer.state.bindTexture(gl.TEXTURE_2D_ARRAY, renderer.properties.get(t).__webglTexture);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  imgs.forEach((img, i) => {
    let src = img;
    if (img.width !== size || img.height !== size) {
      g.clearRect(0, 0, size, size);
      g.drawImage(img, 0, 0, size, size);
      src = c;
    }
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, src);
  });
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  renderer.state.unbindTexture();
  return t;
}
