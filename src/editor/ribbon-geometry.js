import * as THREE from 'three';

// Shared centerline-extrusion math for the road and river builders.
//
// Both builders take a polyline and sweep offset rings along it. Getting the
// cross-section normal right at joins, and un-folding the offset curve on
// corners tighter than the offset width, is the hard part — this module owns
// both so the two builders cannot drift apart. Lifted from road-network.js,
// where the code was already unit-tested.

/** Discrete radius of curvature through three consecutive XZ points. */
function turnRadius(a, b, c) {
  const cross = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const area = Math.abs(cross) / 2;
  if (area < 1e-9) return Infinity;
  const ab = Math.hypot(b.x - a.x, b.z - a.z);
  const bc = Math.hypot(c.x - b.x, c.z - b.z);
  const ca = Math.hypot(c.x - a.x, c.z - a.z);
  return (ab * bc * ca) / (4 * area);
}

/**
 * Round a centerline in place until it never turns tighter than `minRadius`.
 *
 * This is the root fix for ribbons breaking on steep curves. Everything
 * downstream — the offset rings, the mitre, the fold clamp — is well behaved as
 * long as the path does not out-turn the width being swept along it. Clamping
 * the offsets afterwards instead only redistributes the damage: every ring hits
 * the same cap at the apex, the cross-section necks to a point, and the surface
 * throws shards across the channel. Fixing the path removes the cause, and a
 * river that eases through its bends is what one looks like anyway.
 *
 * Y is left alone: it carries terrain height along the path.
 */
export function relaxCenterline(pts, minRadiusAt, iterations = 32) {
  const n = pts.length;
  if (n < 3) return pts;
  const radiusOf = typeof minRadiusAt === 'function' ? minRadiusAt : () => minRadiusAt;
  for (let pass = 0; pass < iterations; pass++) {
    const moves = new Array(n).fill(null);
    let tightest = Infinity;
    for (let i = 1; i < n - 1; i++) {
      const target = radiusOf(i);
      const radius = turnRadius(pts[i - 1], pts[i], pts[i + 1]);
      if (radius >= target) continue;
      tightest = Math.min(tightest, radius);
      // Ease toward the neighbours' midpoint, harder the tighter the turn.
      const strength = Math.min(0.5, ((target - radius) / target) * 0.5);
      moves[i] = {
        x: pts[i].x + ((pts[i - 1].x + pts[i + 1].x) * 0.5 - pts[i].x) * strength,
        z: pts[i].z + ((pts[i - 1].z + pts[i + 1].z) * 0.5 - pts[i].z) * strength,
      };
    }
    if (tightest === Infinity) break;
    for (let i = 1; i < n - 1; i++) {
      if (moves[i]) { pts[i].x = moves[i].x; pts[i].z = moves[i].z; }
    }
  }
  return pts;
}

export function arcLengths(pts) {
  const a = [0];
  for (let i = 1; i < pts.length; i++) a.push(a[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return a;
}

/**
 * Per-sample cross-section frame: the XZ normal to offset along, plus the
 * miter scale that keeps a ribbon at full width through a corner.
 *
 * Deriving the normal from a one-sided secant (only the previous or only the
 * next point) makes two ribbons that share an endpoint disagree about which
 * way "sideways" points — on a 90 degree join that is a 22 degree error, and
 * the ribbons tear apart by offset*2*sin(11deg). Using the corner bisector of
 * the incoming AND outgoing tangents is continuous across the join by
 * construction, so ribbons meeting at a shared node always agree.
 */
export function mitredFrames(pts, closed = false) {
  const n = pts.length;
  const frames = [];
  for (let i = 0; i < n; i++) {
    const a = closed ? pts[(i - 1 + n) % n] : pts[Math.max(0, i - 1)];
    const b = closed ? pts[(i + 1) % n]     : pts[Math.min(n - 1, i + 1)];
    const tIn = pts[i].clone().sub(a); tIn.y = 0;
    const tOut = b.clone().sub(pts[i]); tOut.y = 0;
    if (tIn.lengthSq() < 1e-10 && tOut.lengthSq() < 1e-10) { tIn.set(1, 0, 0); tOut.set(1, 0, 0); }
    else if (tIn.lengthSq() < 1e-10) tIn.copy(tOut);
    else if (tOut.lengthSq() < 1e-10) tOut.copy(tIn);
    tIn.normalize(); tOut.normalize();
    // Miter joint: offset along the corner bisector, scaled by 1/cos(turn/2)
    // so the ribbon keeps full width through sharp corners (straight-style
    // grids). Dense curve samples turn ~1 degree per step, so scale ~= 1
    // there and curved paths are unaffected. Miter limit 3x -- tightening it
    // does not help the stray slivers on hairpins and does starve the OUTSIDE
    // of a sharp bend, tearing a real gap in the ribbon there.
    const tAvg = tIn.clone().add(tOut);
    let normal, miter;
    if (tAvg.lengthSq() < 1e-6) {   // ~180 degree reversal: miter undefined
      normal = new THREE.Vector3(-tOut.z, 0, tOut.x); miter = 1;
    } else {
      tAvg.normalize();
      normal = new THREE.Vector3(-tAvg.z, 0, tAvg.x);
      miter = 1 / Math.max(tAvg.dot(tOut), 1 / 3);
    }
    frames.push({ normal, miter });
  }
  return frames;
}

/**
 * Offset one ring of vertices from the centerline. `radiusAt(i)` is the signed
 * lateral distance (negative mirrors to the other bank) and `heightAt(i)` the
 * absolute Y, so callers can stack several rings on one shared frame set.
 */
export function offsetRing(pts, frames, radiusAt, heightAt) {
  return pts.map((p, i) => {
    const offset = radiusAt(i) * frames[i].miter;
    const v = p.clone().addScaledVector(frames[i].normal, offset);
    v.y = heightAt(i);
    return v;
  });
}

// Miter clamp: on corners tighter than the offset width, the inner edge would
// cross the centerline and fold the ribbon. Pull folding vertices in.
export function clampRibbonFolds(pts, L, R, closed = false) {
  const n = pts.length;
  const last = closed ? n : n - 1;
  for (let pass = 0; pass < 10; pass++) {   // iterate: fixing one edge can expose a neighbor
    let changed = false;
    for (let i = 0; i < last; i++) {
      const j = closed ? (i + 1) % n : i + 1;
      const cDir = pts[j].clone().sub(pts[i]); cDir.y = 0;
      if (cDir.lengthSq() < 1e-10) continue;
      const lDir = L[j].clone().sub(L[i]); lDir.y = 0;
      const rDir = R[j].clone().sub(R[i]); rDir.y = 0;
      if (cDir.dot(lDir) < 0) { L[i].lerp(pts[i], 0.92); L[j].lerp(pts[j], 0.92); changed = true; }
      if (cDir.dot(rDir) < 0) { R[i].lerp(pts[i], 0.92); R[j].lerp(pts[j], 0.92); changed = true; }
    }
    if (!changed) break;
  }
  // Triangle-level sweep: a pinched quad can invert one triangle without either
  // offset edge fully reversing, which the pass above misses. Check the actual
  // signed area of both triangles per quad; on a bad quad, pull in the shorter
  // (inner) side. Signs: correctly wound tris here have signedY <= 0.
  const signedY = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (let i = 0; i < last; i++) {
      const j = closed ? (i + 1) % n : i + 1;
      const bad = signedY(L[i], L[j], R[j]) > 1e-9 || signedY(L[i], R[j], R[i]) > 1e-9;
      if (!bad) continue;
      // Snap the shorter (inner) side exactly onto the centerline (keeping its
      // height). Lerping only shrinks a twisted quad without ever un-twisting
      // it; an exact snap resolves the winding to the healthy outer side.
      if (L[i].distanceToSquared(L[j]) <= R[i].distanceToSquared(R[j])) {
        L[i].set(pts[i].x, L[i].y, pts[i].z); L[j].set(pts[j].x, L[j].y, pts[j].z);
      } else {
        R[i].set(pts[i].x, R[i].y, pts[i].z); R[j].set(pts[j].x, R[j].y, pts[j].z);
      }
      changed = true;
    }
    if (!changed) break;
  }
}

// Signed XZ area of a triangle. Correctly wound ribbon tris are <= 0; anything
// positive is inverted and must not be emitted.
export function signedAreaXZ(a, b, c) {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

/**
 * Largest offset each side can take at each sample before the offset curve
 * folds through itself: the local radius of curvature, on whichever side the
 * path is turning toward. Beyond it the inside of the bend turns inside-out.
 *
 * `clampRibbonFolds` repairs a fold by snapping the inner edge onto the
 * centerline, which suits a road surface because the surface spans the
 * centerline anyway. A river's bank rings sit in an annulus *beside* the
 * water, so snapping them to the middle of the channel is not a repair — it
 * drags the bank across the river. Limiting the radius instead makes the bank
 * pinch shut on the inside of a tight bend, which is what a real one does, and
 * keeps the rings nested because `min` preserves their ordering.
 *
 * KNOWN LIMIT: where the turn radius falls below the river's own width the
 * whole cross-section clamps to the same value and the channel necks down at
 * that sample. Smoothing the limit along the ribbon, or scaling the section
 * proportionally, were both tried and each traded the neck for a worse artifact
 * (a radial hole through the bank, and inverted triangles respectively). Only
 * hairpins tighter than the river is wide are affected.
 */
export function curvatureLimits(pts) {
  const crossXZ = (u, v) => u.x * v.z - u.z * v.x;
  const left = new Array(pts.length).fill(Infinity);
  const right = new Array(pts.length).fill(Infinity);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const ab = { x: b.x - a.x, z: b.z - a.z };
    const bc = { x: c.x - b.x, z: c.z - b.z };
    const lenAB = Math.hypot(ab.x, ab.z);
    const lenBC = Math.hypot(bc.x, bc.z);
    const lenCA = Math.hypot(c.x - a.x, c.z - a.z);
    const area = Math.abs(crossXZ(ab, { x: c.x - a.x, z: c.z - a.z })) / 2;
    if (area < 1e-9) continue;
    const radius = (lenAB * lenBC * lenCA) / (4 * area);
    // Normal is (-t.z, 0, t.x), so +normal is the left side. A positive turn
    // puts the centre of curvature on the left, making left the inside.
    if (crossXZ(ab, bc) > 0) left[i] = radius; else right[i] = radius;
  }

  return pts.map((_, i) => ({ left: left[i], right: right[i] }));
}


