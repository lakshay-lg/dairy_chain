// Deterministic value noise over world XZ, used to give rivers natural
// variation in width, path and shoreline.
//
// Keyed to world POSITION on purpose. The variation becomes a property of
// place, so dragging one node re-rolls only its own neighbourhood instead of
// reshuffling the whole river, and a save/reload reproduces it exactly. Keying
// to sample index or arc length would shift every downstream sample whenever a
// node is inserted or removed.
//
// Deliberately free of any `three` import so it can be tested in plain Node.

function hash2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Smooth value noise in [-1, 1]. `frequency` is cycles per world unit. */
export function noiseXZ(x, z, frequency, seed = 0) {
  const gx = x * frequency;
  const gz = z * frequency;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  const top = a + (b - a) * sx;
  const bottom = c + (d - c) * sx;
  return (top + (bottom - top) * sz) * 2 - 1;
}

/** Fractal sum of `octaves` noise layers, normalised back into [-1, 1]. */
export function fbmXZ(x, z, frequency, seed = 0, octaves = 3) {
  let sum = 0;
  let total = 0;
  let amplitude = 1;
  let step = frequency;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += noiseXZ(x, z, step, seed + octave * 101) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    step *= 2;
  }
  return sum / total;
}
