// Picks a level of detail for the device, then keeps the frame rate steady: it measures real frames and
// trades resolution and effects up or down one step at a time.
export const LEVELS = [
  // scale: share of the (capped) pixel ratio. lod: metres of fully detailed facades.
  { name: 'ultra', cap: 1.5, scale: 1.0, taa: 1, ao: 1, scatter: 1, motion: 1, bloom: 1, dof: 1, mirror: 0.5, cube: 1, shadows: 1, lod: 84, crowd: 1 },
  { name: 'ultra-', cap: 1.25, scale: 0.9, taa: 1, ao: 1, scatter: 1, motion: 1, bloom: 1, dof: 1, mirror: 0.5, cube: 1, shadows: 1, lod: 74, crowd: 1 },
  { name: 'high', cap: 1, scale: 0.92, taa: 1, ao: 1, scatter: 1, motion: 1, bloom: 1, dof: 1, mirror: 0.42, cube: 0, shadows: 1, lod: 62, crowd: 1 },
  { name: 'high-', cap: 1, scale: 0.78, taa: 1, ao: 1, scatter: 1, motion: 1, bloom: 1, dof: 0, mirror: 0.4, cube: 0, shadows: 1, lod: 52, crowd: 1 },
  { name: 'medium', cap: 1, scale: 0.72, taa: 1, ao: 0, scatter: 1, motion: 1, bloom: 1, dof: 0, mirror: 0.36, cube: 0, shadows: 1, lod: 40, crowd: 1 },
  { name: 'medium-', cap: 1, scale: 0.6, taa: 1, ao: 0, scatter: 0, motion: 0, bloom: 1, dof: 0, mirror: 0.3, cube: 0, shadows: 0, lod: 30, crowd: 1 },
  { name: 'low', cap: 1.25, scale: 1.0, taa: 0, msaa: 4, ao: 0, scatter: 0, motion: 0, bloom: 1, dof: 0, mirror: 0, cube: 0, shadows: 0, lod: 24, crowd: 1 },
  { name: 'low-', cap: 1, scale: 0.8, taa: 0, msaa: 2, ao: 0, scatter: 0, motion: 0, bloom: 0, dof: 0, mirror: 0, cube: 0, shadows: 0, lod: 12, crowd: 0 },
  { name: 'minimum', cap: 1, scale: 0.55, taa: 0, msaa: 0, ao: 0, scatter: 0, motion: 0, bloom: 0, dof: 0, mirror: 0, cube: 0, shadows: 0, lod: 0, crowd: 0 },
];
export const LOW = 6; // first level of "low graphics"
// Slowest acceptable frame (ms) at each level. High levels aim for 50+ fps; weak devices keep a nicer picture at about 30.
const LIMIT = [21.5, 21.5, 21.5, 22, 24, 28, 36, 42, 999];

/** First guess from the GPU's name; measurements correct it within a couple of seconds. */
export function guessLevel(renderer, { coarse = false } = {}) {
  let name = '';
  try {
    const gl = renderer.getContext();
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    name = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  } catch {}
  if (/swiftshader|llvmpipe|software|basic render/i.test(name)) return { level: 8, name };
  if (coarse) return { level: /apple|adreno.*(7[3-9]\d|8\d\d)|mali-g7[1-9]|immortalis|xclipse/i.test(name) ? 6 : 7, name };
  if (/rtx|radeon rx (6|7|9)\d{3}|radeon pro|apple m[1-9]|arc\(?tm\)? ?[ab]\d/i.test(name)) return { level: 1, name };
  if (/geforce|gtx|quadro|radeon rx|apple/i.test(name)) return { level: 2, name };
  if (/iris|arc|radeon|vega|7\d0m/i.test(name)) return { level: 4, name };
  if (/intel|uhd|hd graphics|mali|adreno|powervr/i.test(name)) return { level: 5, name };
  return { level: 3, name };
}

/** apply(level) is called with the index of the level to use. */
export function createGovernor({ start, min = 0, max = LEVELS.length - 1, apply }) {
  let level = start;
  let lo = min;
  let hi = max;
  let frames = [];
  let skip = 24;
  let steady = 0;
  let frozen = false;
  const tried = new Set();
  function set(l, why) {
    level = Math.max(lo, Math.min(hi, l));
    frames = [];
    skip = 20;
    steady = 0;
    apply(level, why);
  }
  return {
    get level() { return level; },
    get frozen() { return frozen; },
    set,
    freeze(v) { frozen = v; frames = []; skip = 12; },
    range(a, b) { lo = a; hi = b; tried.clear(); if (level < lo || level > hi) set(level, 'range'); },
    /** ms: true time between frames. */
    sample(ms) {
      if (frozen || ms > 900) return;
      if (skip > 0) { skip--; return; }
      frames.push(ms);
      // very slow frames need no long average to act on
      const slow = frames.length >= 6 && frames.every((f) => f > 75);
      if (frames.length < 45 && !slow) return;
      const s = [...frames].sort((a, b) => a - b);
      const med = s[s.length >> 1];
      frames = [];
      if (med > LIMIT[level] && level < hi) {
        tried.add(level);
        set(level + (med > LIMIT[level] * 2.6 ? 3 : med > LIMIT[level] * 1.6 ? 2 : 1), `slow ${med.toFixed(1)}ms`);
      } else if (med < 17.6) {
        steady++;
        // there may be headroom: try one level up, once, and come back if it does not hold
        if (steady >= 3 && level > lo && !tried.has(level - 1)) set(level - 1, `fast ${med.toFixed(1)}ms`);
      } else steady = 0;
    },
  };
}
