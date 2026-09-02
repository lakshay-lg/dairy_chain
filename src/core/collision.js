// collision.js (v2) — accurate ground + building collision, ZERO dependencies.
// Replaces the three-mesh-bvh version: the broadphase is a built-in uniform
// grid and the capsule-vs-triangle math is implemented here (Ericson,
// Real-Time Collision Detection), so the whole solver is testable headlessly
// and has no external failure modes. Drop-in API-compatible:
//
//   import { buildWorldCollider, CapsuleController } from './core/collision.js';
//   worldCollider = buildWorldCollider(currentBgScene);        // per map load
//   const controller = new CapsuleController({ radius: 0.4, height: 1.8, centerOffset: 1.0 });
//   ...per frame:
//   isGrounded = controller.update(playerMesh, worldCollider, movementDelta, delta);
//
// The index.html no longer needs a "three-mesh-bvh" importmap entry
// (leaving it there is harmless — importmap entries are lazy).

// ===================================================================== math
const EPS = 1e-10;

function closestPtPointTriangle(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) { out[0] = ax; out[1] = ay; out[2] = az; return; }
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { out[0] = bx; out[1] = by; out[2] = bz; return; }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    out[0] = ax + abx * v; out[1] = ay + aby * v; out[2] = az + abz * v; return;
  }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { out[0] = cx; out[1] = cy; out[2] = cz; return; }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    out[0] = ax + acx * w; out[1] = ay + acy * w; out[2] = az + acz * w; return;
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
    out[0] = bx + (cx - bx) * w; out[1] = by + (cy - by) * w; out[2] = bz + (cz - bz) * w; return;
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  out[0] = ax + abx * v + acx * w;
  out[1] = ay + aby * v + acy * w;
  out[2] = az + abz * v + acz * w;
}

// closest points between segments p1q1 / p2q2 (Ericson 5.1.9)
function closestPtSegmentSegment(p1x, p1y, p1z, q1x, q1y, q1z, p2x, p2y, p2z, q2x, q2y, q2z, out) {
  const d1x = q1x - p1x, d1y = q1y - p1y, d1z = q1z - p1z;
  const d2x = q2x - p2x, d2y = q2y - p2y, d2z = q2z - p2z;
  const rx = p1x - p2x, ry = p1y - p2y, rz = p1z - p2z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2x * d2x + d2y * d2y + d2z * d2z;
  const f = d2x * rx + d2y * ry + d2z * rz;
  let s, t;
  if (a <= EPS && e <= EPS) { s = 0; t = 0; }
  else if (a <= EPS) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= EPS) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = d1x * d2x + d1y * d2y + d1z * d2z;
      const denom = a * e - b * b;
      s = denom > EPS ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
      else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  out[0] = p1x + d1x * s; out[1] = p1y + d1y * s; out[2] = p1z + d1z * s;
  out[3] = p2x + d2x * t; out[4] = p2y + d2y * t; out[5] = p2z + d2z * t;
}

const _p = new Float64Array(3), _s = new Float64Array(6), _best = new Float64Array(6);

/**
 * Closest points between segment (p,q) and triangle (a,b,c).
 * Writes [onSegX..Z, onTriX..Z] into `out`; returns distance.
 * If the segment pierces the triangle, returns -1 and writes the triangle
 * normal (oriented toward the segment's dominant side) into out[0..2].
 */
function segTriangle(px, py, pz, qx, qy, qz, ax, ay, az, bx, by, bz, cx, cy, cz, out) {
  // plane normal (unnormalized)
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const acx = cx - ax, acy = cy - ay, acz = cz - az;
  let nx = aby * acz - abz * acy;
  let ny = abz * acx - abx * acz;
  let nz = abx * acy - aby * acx;
  const dp = (px - ax) * nx + (py - ay) * ny + (pz - az) * nz;
  const dq = (qx - ax) * nx + (qy - ay) * ny + (qz - az) * nz;
  if (dp * dq < 0) {
    const t = dp / (dp - dq);
    const ix = px + (qx - px) * t, iy = py + (qy - py) * t, iz = pz + (qz - pz) * t;
    // inside test (barycentric signs against n)
    const c1 = ((bx - ax) * (iz - az) - (bz - az) * (ix - ax)) * ny
      + ((bz - az) * (iy - ay) - (by - ay) * (iz - az)) * nx
      + ((by - ay) * (ix - ax) - (bx - ax) * (iy - ay)) * nz;
    const c2 = ((cx - bx) * (iz - bz) - (cz - bz) * (ix - bx)) * ny
      + ((cz - bz) * (iy - by) - (cy - by) * (iz - bz)) * nx
      + ((cy - by) * (ix - bx) - (cx - bx) * (iy - by)) * nz;
    const c3 = ((ax - cx) * (iz - cz) - (az - cz) * (ix - cx)) * ny
      + ((az - cz) * (iy - cy) - (ay - cy) * (iz - cz)) * nx
      + ((ay - cy) * (ix - cx) - (ax - cx) * (iy - cy)) * nz;
    if ((c1 >= 0 && c2 >= 0 && c3 >= 0) || (c1 <= 0 && c2 <= 0 && c3 <= 0)) {
      const inv = 1 / (Math.hypot(nx, ny, nz) || 1);
      const side = Math.abs(dp) > Math.abs(dq) ? Math.sign(dp) : Math.sign(dq);
      out[0] = nx * inv * side; out[1] = ny * inv * side; out[2] = nz * inv * side;
      return -1;   // piercing
    }
  }
  // not piercing: min over endpoint-triangle and edge-edge pairs
  let bestD2 = Infinity;
  closestPtPointTriangle(px, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz, _p);
  let dx = px - _p[0], dy = py - _p[1], dz = pz - _p[2];
  let d2 = dx * dx + dy * dy + dz * dz;
  if (d2 < bestD2) { bestD2 = d2; _best[0] = px; _best[1] = py; _best[2] = pz; _best[3] = _p[0]; _best[4] = _p[1]; _best[5] = _p[2]; }
  closestPtPointTriangle(qx, qy, qz, ax, ay, az, bx, by, bz, cx, cy, cz, _p);
  dx = qx - _p[0]; dy = qy - _p[1]; dz = qz - _p[2];
  d2 = dx * dx + dy * dy + dz * dz;
  if (d2 < bestD2) { bestD2 = d2; _best[0] = qx; _best[1] = qy; _best[2] = qz; _best[3] = _p[0]; _best[4] = _p[1]; _best[5] = _p[2]; }
  const edges = [ax, ay, az, bx, by, bz, bx, by, bz, cx, cy, cz, cx, cy, cz, ax, ay, az];
  for (let e = 0; e < 3; e++) {
    const o = e * 6;
    closestPtSegmentSegment(px, py, pz, qx, qy, qz,
      edges[o], edges[o + 1], edges[o + 2], edges[o + 3], edges[o + 4], edges[o + 5], _s);
    dx = _s[0] - _s[3]; dy = _s[1] - _s[4]; dz = _s[2] - _s[5];
    d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; _best.set(_s); }
  }
  out.set(_best);
  return Math.sqrt(bestD2);
}

// ===================================================================== collider
/**
 * Build a collider from a flat Float32Array of world-space triangles
 * (9 floats per triangle). Uniform-grid broadphase; triangles with a large
 * footprint go into an always-tested list instead of flooding cells.
 */
export function buildColliderFromTriangles(tris, cellSize = 2.5) {
  const triCount = Math.floor(tris.length / 9);
  const grid = new Map();
  const large = [];
  const key = (ix, iy, iz) => ix + ',' + iy + ',' + iz;
  for (let t = 0; t < triCount; t++) {
    const o = t * 9;
    let mnx = Infinity, mny = Infinity, mnz = Infinity, mxx = -Infinity, mxy = -Infinity, mxz = -Infinity;
    let bad = false;
    for (let k = 0; k < 3; k++) {
      const x = tris[o + k * 3], y = tris[o + k * 3 + 1], z = tris[o + k * 3 + 2];
      if (!Number.isFinite(x + y + z)) { bad = true; break; }
      mnx = Math.min(mnx, x); mny = Math.min(mny, y); mnz = Math.min(mnz, z);
      mxx = Math.max(mxx, x); mxy = Math.max(mxy, y); mxz = Math.max(mxz, z);
    }
    if (bad) continue;
    if (mxx - mnx > 20 || mxy - mny > 20 || mxz - mnz > 20) { large.push(t); continue; }
    const ix0 = Math.floor(mnx / cellSize), ix1 = Math.floor(mxx / cellSize);
    const iy0 = Math.floor(mny / cellSize), iy1 = Math.floor(mxy / cellSize);
    const iz0 = Math.floor(mnz / cellSize), iz1 = Math.floor(mxz / cellSize);
    for (let ix = ix0; ix <= ix1; ix++)
      for (let iy = iy0; iy <= iy1; iy++)
        for (let iz = iz0; iz <= iz1; iz++) {
          const k = key(ix, iy, iz);
          let arr = grid.get(k);
          if (!arr) { arr = []; grid.set(k, arr); }
          arr.push(t);
        }
  }
  const stamp = new Uint32Array(triCount);
  let gen = 0;
  return {
    tris, triCount, cellSize, grid, large,
    /** call cb(triIndex) for every triangle whose cell overlaps the AABB */
    query(mnx, mny, mnz, mxx, mxy, mxz, cb) {
      gen++;
      for (const t of large) { stamp[t] = gen; cb(t); }
      const ix0 = Math.floor(mnx / cellSize), ix1 = Math.floor(mxx / cellSize);
      const iy0 = Math.floor(mny / cellSize), iy1 = Math.floor(mxy / cellSize);
      const iz0 = Math.floor(mnz / cellSize), iz1 = Math.floor(mxz / cellSize);
      for (let ix = ix0; ix <= ix1; ix++)
        for (let iy = iy0; iy <= iy1; iy++)
          for (let iz = iz0; iz <= iz1; iz++) {
            const arr = grid.get(key(ix, iy, iz));
            if (!arr) continue;
            for (const t of arr) {
              if (stamp[t] === gen) continue;
              stamp[t] = gen;
              cb(t);
            }
          }
    },
  };
}

/**
 * Return the closest hit distance for a finite world-space ray segment.
 * The world collider's uniform grid limits triangle tests to cells touched by
 * the short camera segment, avoiding recursive raycasts through visual meshes.
 */
export function raycastWorldCollider(collider, origin, direction, maxDistance) {
  if (!collider?.query || !collider?.tris || !origin || !direction) return null;
  const limit = Math.max(0, Number(maxDistance) || 0);
  const directionLength = Math.hypot(direction.x, direction.y, direction.z);
  if (limit <= EPS || directionLength <= EPS) return null;

  const dx = direction.x / directionLength;
  const dy = direction.y / directionLength;
  const dz = direction.z / directionLength;
  const endX = origin.x + dx * limit;
  const endY = origin.y + dy * limit;
  const endZ = origin.z + dz * limit;
  const padding = 1e-5;
  let closest = Infinity;

  collider.query(
    Math.min(origin.x, endX) - padding,
    Math.min(origin.y, endY) - padding,
    Math.min(origin.z, endZ) - padding,
    Math.max(origin.x, endX) + padding,
    Math.max(origin.y, endY) + padding,
    Math.max(origin.z, endZ) + padding,
    (triangleIndex) => {
      const offset = triangleIndex * 9;
      const triangles = collider.tris;
      const ax = triangles[offset];
      const ay = triangles[offset + 1];
      const az = triangles[offset + 2];
      const edge1X = triangles[offset + 3] - ax;
      const edge1Y = triangles[offset + 4] - ay;
      const edge1Z = triangles[offset + 5] - az;
      const edge2X = triangles[offset + 6] - ax;
      const edge2Y = triangles[offset + 7] - ay;
      const edge2Z = triangles[offset + 8] - az;

      const pX = dy * edge2Z - dz * edge2Y;
      const pY = dz * edge2X - dx * edge2Z;
      const pZ = dx * edge2Y - dy * edge2X;
      const determinant = edge1X * pX + edge1Y * pY + edge1Z * pZ;
      if (Math.abs(determinant) <= EPS) return;

      const inverseDeterminant = 1 / determinant;
      const tX = origin.x - ax;
      const tY = origin.y - ay;
      const tZ = origin.z - az;
      const u = (tX * pX + tY * pY + tZ * pZ) * inverseDeterminant;
      if (u < 0 || u > 1) return;

      const qX = tY * edge1Z - tZ * edge1Y;
      const qY = tZ * edge1X - tX * edge1Z;
      const qZ = tX * edge1Y - tY * edge1X;
      const v = (dx * qX + dy * qY + dz * qZ) * inverseDeterminant;
      if (v < 0 || u + v > 1) return;

      const distance = (edge2X * qX + edge2Y * qY + edge2Z * qZ) * inverseDeterminant;
      if (distance > padding && distance <= limit && distance < closest) closest = distance;
    },
  );

  return Number.isFinite(closest) ? closest : null;
}

/**
 * Returns whether a standing capsule fits at a world-space ground point.
 * Ground contact itself is allowed; walls, props, and low ceilings are not.
 */
export function capsuleHasClearance(collider, x, feetY, z, {
  radius = 0.5,
  height = 1.8,
  contactAllowance = 0.025,
} = {}) {
  if (!collider?.query || !collider?.tris || !Number.isFinite(x + feetY + z)) return false;
  const safeRadius = Math.max(0.05, Number(radius) || 0.5);
  const safeHeight = Math.max(safeRadius * 2, Number(height) || 1.8);
  const allowance = Math.max(0, Math.min(safeRadius * 0.5, Number(contactAllowance) || 0));
  const bottomY = feetY + safeRadius;
  const topY = feetY + safeHeight - safeRadius;
  const blockingDistance = safeRadius - allowance;
  let clear = true;

  collider.query(
    x - safeRadius, feetY - allowance, z - safeRadius,
    x + safeRadius, feetY + safeHeight + allowance, z + safeRadius,
    (triangleIndex) => {
      if (!clear) return;
      const offset = triangleIndex * 9;
      const triangles = collider.tris;
      const distance = segTriangle(
        x, bottomY, z, x, topY, z,
        triangles[offset], triangles[offset + 1], triangles[offset + 2],
        triangles[offset + 3], triangles[offset + 4], triangles[offset + 5],
        triangles[offset + 6], triangles[offset + 7], triangles[offset + 8],
        _out,
      );
      if (distance < 0 || distance < blockingDistance) clear = false;
    },
  );
  return clear;
}

/**
 * Extract every collidable mesh of `root` into world-space triangles and
 * build the grid collider. Skips userData.ignoreCollision, invisible
 * objects, and (by default) runtime InstancedMesh crops/rocks. Authored GLB
 * instances can opt back in with `userData.includeWorldCollision` so static
 * batching does not make walls or props non-solid.
 * Loud by design: logs stats, and errors are console.error'd, not swallowed.
 */
export function triangleIntersectsCorridorXZ(triangle, corridor) {
  const [a, b, c] = triangle;
  const r2 = corridor.radius * corridor.radius;
  const pointSegmentDistanceSq = (p, x1, z1, x2, z2) => {
    const dx = x2 - x1, dz = z2 - z1;
    const denom = dx * dx + dz * dz;
    const t = denom > EPS ? Math.max(0, Math.min(1, ((p.x - x1) * dx + (p.z - z1) * dz) / denom)) : 0;
    const qx = x1 + dx * t, qz = z1 + dz * t;
    return (p.x - qx) ** 2 + (p.z - qz) ** 2;
  };
  const orient = (p, q, r) => (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const intersects = (p1, p2, q1, q2) => {
    const o1 = orient(p1, p2, q1), o2 = orient(p1, p2, q2);
    const o3 = orient(q1, q2, p1), o4 = orient(q1, q2, p2);
    const onSegment = (p, q, r) => q.x >= Math.min(p.x, r.x) - EPS && q.x <= Math.max(p.x, r.x) + EPS &&
      q.z >= Math.min(p.z, r.z) - EPS && q.z <= Math.max(p.z, r.z) + EPS;
    if (Math.abs(o1) <= EPS && onSegment(p1, q1, p2)) return true;
    if (Math.abs(o2) <= EPS && onSegment(p1, q2, p2)) return true;
    if (Math.abs(o3) <= EPS && onSegment(q1, p1, q2)) return true;
    if (Math.abs(o4) <= EPS && onSegment(q1, p2, q2)) return true;
    return (o1 > 0) !== (o2 > 0) && (o3 > 0) !== (o4 > 0);
  };
  const pointInTriangle = (p) => {
    const d1 = orient(a, b, p), d2 = orient(b, c, p), d3 = orient(c, a, p);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const p = { x: corridor.ax, z: corridor.az };
  const q = { x: corridor.bx, z: corridor.bz };
  if ([a, b, c].some((vertex) => pointSegmentDistanceSq(vertex, p.x, p.z, q.x, q.z) <= r2)) return true;
  if (pointInTriangle(p) || pointInTriangle(q)) return true;
  for (const [u, v] of [[a, b], [b, c], [c, a]]) {
    if (intersects(u, v, p, q)) return true;
    if (pointSegmentDistanceSq(p, u.x, u.z, v.x, v.z) <= r2 || pointSegmentDistanceSq(q, u.x, u.z, v.x, v.z) <= r2) return true;
  }
  return false;
}

/**
 * Recursively split a triangle along its longest edge until each piece lies
 * wholly inside or wholly outside the corridors, handing the outside pieces to
 * `emit`. Vertices may carry an `attrs` Float32Array (uv, colour, normal, ...);
 * it is interpolated at every split so the same routine can carve rendered
 * geometry, not just collision, without dropping the terrain's vertex data.
 */
export function subdivideTriangleOutsideCorridors(triangle, corridorIndex, emit, stats, depth = 0) {
  const minX = Math.min(triangle[0].x, triangle[1].x, triangle[2].x);
  const maxX = Math.max(triangle[0].x, triangle[1].x, triangle[2].x);
  const minZ = Math.min(triangle[0].z, triangle[1].z, triangle[2].z);
  const maxZ = Math.max(triangle[0].z, triangle[1].z, triangle[2].z);
  const intersecting = [];
  for (const corridor of corridorIndex.query(minX, minZ, maxX, maxZ)) {
    if (triangleIntersectsCorridorXZ(triangle, corridor)) intersecting.push(corridor);
  }

  if (!intersecting.length) {
    emit(triangle);
    stats.kept += 1;
    return;
  }

  const edgeLengthSq = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
  const edges = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
  let longest = edges[0];
  let longestSq = edgeLengthSq(triangle[0], triangle[1]);
  for (let index = 1; index < edges.length; index += 1) {
    const [a, b] = edges[index];
    const lengthSq = edgeLengthSq(triangle[a], triangle[b]);
    if (lengthSq > longestSq) { longestSq = lengthSq; longest = edges[index]; }
  }

  // Coarse GLB terrain is often only two triangles for an entire field. Do
  // not remove either giant triangle. Split only the intersecting area until
  // the discarded pieces are small relative to the authored corridor.
  const targetSize = corridorIndex.minFeatureSize
    ?? Math.max(0.55, Math.min(...intersecting.map((corridor) => corridor.radius)) * 0.32);
  if (Math.sqrt(longestSq) <= targetSize || depth >= 18) {
    stats.excluded += 1;
    return;
  }

  const [aIndex, bIndex, oppositeIndex] = longest;
  const a = triangle[aIndex];
  const b = triangle[bIndex];
  const opposite = triangle[oppositeIndex];
  const midpoint = {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: (a.z + b.z) * 0.5,
  };
  if (a.attrs && b.attrs) {
    const attrs = new Float32Array(a.attrs.length);
    for (let i = 0; i < attrs.length; i += 1) attrs[i] = (a.attrs[i] + b.attrs[i]) * 0.5;
    midpoint.attrs = attrs;
  }
  subdivideTriangleOutsideCorridors([a, midpoint, opposite], corridorIndex, emit, stats, depth + 1);
  subdivideTriangleOutsideCorridors([midpoint, b, opposite], corridorIndex, emit, stats, depth + 1);
}

function appendTerrainTriangleOutsideCorridors(triangle, corridorIndex, output, stats, depth = 0) {
  subdivideTriangleOutsideCorridors(triangle, corridorIndex, (piece) => {
    for (const vertex of piece) output.push(vertex.x, vertex.y, vertex.z);
  }, stats, depth);
}

export function clipTerrainTriangleXZ(triangle, corridors) {
  const corridorIndex = makeCorridorIndex(corridors);
  const output = [];
  const stats = { kept: 0, excluded: 0 };
  appendTerrainTriangleOutsideCorridors(triangle, corridorIndex, output, stats);
  return { triangles: new Float32Array(output), ...stats };
}

export { makeCorridorIndex };

/**
 * `minFeatureSize` overrides how small the discarded pieces must get before the
 * split stops. Collision leaves it unset (a ragged edge is invisible to a
 * capsule); rendering asks for a finer value so the visible cut edge is not
 * obviously stair-stepped.
 */
function makeCorridorIndex(segments, { cellSize = 12, minFeatureSize = null } = {}) {
  const cells = new Map();
  const key = (x, z) => x + ',' + z;
  for (const segment of segments) {
    const minX = Math.floor((Math.min(segment.ax, segment.bx) - segment.radius) / cellSize);
    const maxX = Math.floor((Math.max(segment.ax, segment.bx) + segment.radius) / cellSize);
    const minZ = Math.floor((Math.min(segment.az, segment.bz) - segment.radius) / cellSize);
    const maxZ = Math.floor((Math.max(segment.az, segment.bz) + segment.radius) / cellSize);
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
      const k = key(x, z);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k).push(segment);
    }
  }
  return {
    minFeatureSize,
    query(minX, minZ, maxX, maxZ) {
      const result = new Set();
      for (let x = Math.floor(minX / cellSize); x <= Math.floor(maxX / cellSize); x++)
        for (let z = Math.floor(minZ / cellSize); z <= Math.floor(maxZ / cellSize); z++)
          for (const segment of cells.get(key(x, z)) ?? []) result.add(segment);
      return result;
    },
  };
}

/**
 * Extract collidable meshes and optionally remove triangles only from terrain
 * objects explicitly associated with authored river corridors.
 */
export function buildWorldCollider(root, opts = {}) {
  try {
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    root.updateMatrixWorld(true);
    const corridorIndexes = new Map();
    for (const entry of opts.exclusionCorridors ?? []) {
      if (entry?.object?.isMesh && Array.isArray(entry.segments) && entry.segments.length) {
        corridorIndexes.set(entry.object, makeCorridorIndex(entry.segments));
      }
    }
    const chunks = [];
    let meshCount = 0, triCount = 0, excludedCount = 0;
    root.traverse((o) => {
      if (!o.isMesh || !o.visible || o.userData.ignoreCollision) return;
      if (
        o.isInstancedMesh &&
        !opts.includeInstanced &&
        !o.userData.includeWorldCollision
      ) return;
      const pos = o.geometry?.getAttribute?.('position');
      if (!pos) return;
      meshCount++;
      const idx = o.geometry.index;
      const n = idx ? idx.count : pos.count;
      const matrices = [];
      if (o.isInstancedMesh) {
        const im = o.instanceMatrix.array, W = o.matrixWorld.elements;
        for (let i = 0; i < o.count; i++) {
          const L = im.subarray(i * 16, i * 16 + 16), M = new Float64Array(16);
          for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
            let s = 0;
            for (let k = 0; k < 4; k++) s += W[k * 4 + r] * L[c * 4 + k];
            M[c * 4 + r] = s;
          }
          matrices.push(M);
        }
      } else matrices.push(o.matrixWorld.elements);
      const corridorIndex = corridorIndexes.get(o);
      for (const e of matrices) {
        const output = [];
        for (let i = 0; i + 2 < n; i += 3) {
          const triangle = [];
          for (let corner = 0; corner < 3; corner++) {
            const vi = idx ? idx.getX(i + corner) : i + corner;
            const x = pos.getX(vi), y = pos.getY(vi), z = pos.getZ(vi);
            triangle.push({
              x: e[0] * x + e[4] * y + e[8] * z + e[12],
              y: e[1] * x + e[5] * y + e[9] * z + e[13],
              z: e[2] * x + e[6] * y + e[10] * z + e[14],
            });
          }
          if (corridorIndex) {
            const stats = { kept: 0, excluded: 0 };
            appendTerrainTriangleOutsideCorridors(triangle, corridorIndex, output, stats);
            triCount += stats.kept;
            excludedCount += stats.excluded;
          } else {
            for (const vertex of triangle) output.push(vertex.x, vertex.y, vertex.z);
            triCount++;
          }
        }
        if (output.length) chunks.push(new Float32Array(output));
      }
    });
    const all = new Float32Array(triCount * 9);
    let off = 0;
    for (const chunk of chunks) { all.set(chunk, off); off += chunk.length; }
    const collider = buildColliderFromTriangles(all);
    const ms = ((typeof performance !== 'undefined' ? performance : Date).now() - t0).toFixed(0);
    console.log(`[collision] collider built: ${meshCount} meshes, ${triCount} triangles` +
      (excludedCount ? `, ${excludedCount} river-corridor triangles excluded` : '') +
      `, ${collider.grid.size} cells + ${collider.large.length} large tris, ${ms} ms`);
    return collider;
  } catch (err) {
    console.error('[collision] buildWorldCollider FAILED — falling back to flat floor:', err);
    return null;
  }
}

// ===================================================================== controller
const _out = new Float64Array(6);

/**
 * Find the walkable triangle surface at a world-space X/Z coordinate.
 * The closest surface is used normally; if the reference point is clearly
 * below the entire scene, the highest surface wins so recovery prefers a
 * river wading shelf or terrain over a deeper decorative bed.
 */
export function findWalkableSurfaceY(collider, x, z, referenceY = 0, normalThreshold = 0.55) {
  if (!collider?.tris?.length || !Number.isFinite(x + z + referenceY)) return null;
  const T = collider.tris;
  const candidates = [];
  const tolerance = 1e-5;
  for (let offset = 0; offset + 8 < T.length; offset += 9) {
    const ax = T[offset], ay = T[offset + 1], az = T[offset + 2];
    const bx = T[offset + 3], by = T[offset + 4], bz = T[offset + 5];
    const cx = T[offset + 6], cy = T[offset + 7], cz = T[offset + 8];
    const abx = bx - ax, aby = by - ay, abz = bz - az;
    const acx = cx - ax, acy = cy - ay, acz = cz - az;
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const normalLength = Math.hypot(nx, ny, nz);
    if (normalLength < EPS || Math.abs(ny) / normalLength < normalThreshold) continue;

    const denominator = abx * acz - acx * abz;
    if (Math.abs(denominator) < EPS) continue;
    const px = x - ax, pz = z - az;
    const weightB = (px * acz - acx * pz) / denominator;
    const weightC = (abx * pz - px * abz) / denominator;
    const weightA = 1 - weightB - weightC;
    if (weightA < -tolerance || weightB < -tolerance || weightC < -tolerance) continue;
    candidates.push(weightA * ay + weightB * by + weightC * cy);
  }
  if (!candidates.length) return null;
  const lowest = Math.min(...candidates);
  if (referenceY < lowest - 1) return Math.max(...candidates);
  let closest = candidates[0];
  for (let index = 1; index < candidates.length; index++) {
    if (Math.abs(candidates[index] - referenceY) < Math.abs(closest - referenceY)) closest = candidates[index];
  }
  return closest;
}

export class CapsuleController {
  constructor(opts = {}) {
    this.radius = opts.radius ?? 0.4;
    this.height = opts.height ?? 1.8;
    this.centerOffset = opts.centerOffset ?? 1.0;
    this.gravity = opts.gravity ?? 25;
    this.jumpVelocity = opts.jumpVelocity ?? 10;
    this.groundNormalY = opts.groundNormalY ?? 0.55;  // > this = walkable slope
    this.snapDown = opts.snapDown ?? 0.3;             // downhill ground stick
    this.skinWidth = opts.skinWidth ?? 0.015;         // prevents coplanar seam chatter
    this.maxResolveIterations = opts.maxResolveIterations ?? 5;
    this.maxDepenetration = opts.maxDepenetration ?? 0.24;
    this.maxSubsteps = opts.maxSubsteps ?? 16;
    this.substepFraction = opts.substepFraction ?? 0.35;
    this.groundGrace = opts.groundGrace ?? 0.1;
    this.velocityY = 0;
    this.grounded = false;
    this._justJumped = false;
    this._groundGraceRemaining = 0;
    this._lastSafePosition = null;
  }

  reset() {
    this.velocityY = 0;
    this.grounded = false;
    this._justJumped = false;
    this._groundGraceRemaining = 0;
    // A scene-load or saved position is not safe until terrain confirms it.
    this._lastSafePosition = null;
  }

  recoverToSurface(player, collider, { onlyIfBelow = false, clearance = 0.035 } = {}) {
    const feetY = player.position.y - this.centerOffset;
    const surfaceY = findWalkableSurfaceY(collider, player.position.x, player.position.z, feetY, this.groundNormalY);
    if (surfaceY == null || (onlyIfBelow && feetY >= surfaceY - clearance)) return false;
    player.position.y = surfaceY + this.centerOffset + this.skinWidth + clearance;
    this.velocityY = 0;
    this.grounded = false;
    this._justJumped = false;
    this._groundGraceRemaining = this.groundGrace;
    this._lastSafePosition = { x: player.position.x, y: player.position.y, z: player.position.z };
    return true;
  }

  jump() {
    if (this.grounded) {
      this.velocityY = this.jumpVelocity;
      this.grounded = false;
      this._groundGraceRemaining = 0;
      this._justJumped = true;
    }
  }

  /** resolve capsule at (cx, feetY, cz); mutates this._rx/_ry/_rz; returns contact flags */
  _resolve(collider, cx, feetY, cz, maxIter = this.maxResolveIterations) {
    const r = this.radius;
    const contactRadius = r + this.skinWidth;
    let sx = cx, sy = feetY + r, sz = cz;                       // bottom sphere center
    let ex = cx, ey = feetY + this.height - r, ez = cz;         // top sphere center
    let ground = false, ceiling = false, lateral = false;
    for (let iter = 0; iter < maxIter; iter++) {
      let moved = false;
      const m = contactRadius + 0.005;
      collider.query(
        Math.min(sx, ex) - m, Math.min(sy, ey) - m, Math.min(sz, ez) - m,
        Math.max(sx, ex) + m, Math.max(sy, ey) + m, Math.max(sz, ez) + m,
        (t) => {
          const o = t * 9, T = collider.tris;
          const d = segTriangle(sx, sy, sz, ex, ey, ez,
            T[o], T[o + 1], T[o + 2], T[o + 3], T[o + 4], T[o + 5], T[o + 6], T[o + 7], T[o + 8], _out);
          let dx, dy, dz, depth;
          if (d < 0) {                       // piercing: recover in bounded increments
            dx = _out[0]; dy = _out[1]; dz = _out[2];
            depth = Math.min(contactRadius, this.maxDepenetration);
          } else if (d < contactRadius) {
            depth = Math.min(contactRadius - d, this.maxDepenetration);
            dx = _out[0] - _out[3]; dy = _out[1] - _out[4]; dz = _out[2] - _out[5];
            const len = Math.hypot(dx, dy, dz);
            if (len < 1e-9) return;
            dx /= len; dy /= len; dz /= len;
          } else return;
          sx += dx * depth; sy += dy * depth; sz += dz * depth;
          ex += dx * depth; ey += dy * depth; ez += dz * depth;
          moved = true;
          if (dy > this.groundNormalY) ground = true;
          else if (dy < -0.5) ceiling = true;
          else lateral = true;
        });
      if (!moved) break;
    }
    this._rx = sx; this._ry = sy - this.radius; this._rz = sz;   // resolved feet
    return { ground, ceiling, lateral };
  }

  /**
   * Move `player` by horizontal moveDelta (uses .x/.z) with gravity,
   * resolved against `collider`. Returns grounded.
   */
  update(player, collider, moveDelta, dt, wantJump = false) {
    const frameDt = Math.min(Math.max(dt, 0), 0.1);
    if (wantJump) this.jump();
    if (!collider) {                                    // flat-floor fallback
      this.velocityY -= this.gravity * frameDt;
      player.position.x += moveDelta.x;
      player.position.z += moveDelta.z;
      player.position.y += this.velocityY * frameDt;
      if (player.position.y <= this.centerOffset) {
        player.position.y = this.centerOffset;
        this.velocityY = 0;
        this.grounded = true;
      } else this.grounded = false;
      return this.grounded;
    }

    const wasGrounded = this.grounded;
    this._groundGraceRemaining = Math.max(0, this._groundGraceRemaining - frameDt);
    // Adaptive substeps keep fast movement from crossing thin walls or narrow
    // generated river shelves. Normal 60-fps walking still uses only 1-2.
    const horiz = Math.hypot(moveDelta.x, moveDelta.z);
    const vert = Math.abs(this.velocityY) * frameDt;
    const maxStepDistance = Math.max(0.05, this.radius * this.substepFraction);
    const steps = Math.min(this.maxSubsteps, Math.max(1, Math.ceil(Math.max(horiz, vert) / maxStepDistance)));
    const hx = moveDelta.x / steps, hz = moveDelta.z / steps, sdt = frameDt / steps;

    let cx = player.position.x, cz = player.position.z;
    let feetY = player.position.y - this.centerOffset;
    let grounded = false;

    for (let s = 0; s < steps; s++) {
      this.velocityY -= this.gravity * sdt;
      cx += hx; cz += hz;
      feetY += this.velocityY * sdt;
      const c = this._resolve(collider, cx, feetY, cz);
      cx = this._rx; feetY = this._ry; cz = this._rz;
      if (c.ground) {
        grounded = true;
        if (this.velocityY < 0) this.velocityY = 0;
      }
      if (c.ceiling && this.velocityY > 0) this.velocityY = 0;
    }

    // Support probe: bridge brief triangle seams and follow shallow downhill
    // changes for a short grace window, while still allowing real cliff falls.
    const canProbeGround = wasGrounded || this._groundGraceRemaining > 0;
    if (!grounded && canProbeGround && !this._justJumped && this.velocityY <= 0) {
      const fallDuringFrame = Math.max(0, -this.velocityY * frameDt);
      const c = this._resolve(collider, cx, feetY - this.snapDown - fallDuringFrame, cz, 3);
      if (c.ground) {
        cx = this._rx; feetY = this._ry; cz = this._rz;
        grounded = true;
        this.velocityY = 0;
      }
    }
    this._justJumped = false;
    this.grounded = grounded;
    if (grounded) this._groundGraceRemaining = this.groundGrace;

    player.position.x = cx;
    player.position.z = cz;
    player.position.y = feetY + this.centerOffset;

    if (grounded && Number.isFinite(player.position.x + player.position.y + player.position.z)) {
      this._lastSafePosition = { x: player.position.x, y: player.position.y, z: player.position.z };
    }
    if (player.position.y < -80) {                       // safety respawn
      const safe = this._lastSafePosition;
      if (safe) {
        player.position.x = safe.x;
        player.position.z = safe.z;
        player.position.y = safe.y + 0.2;
        this.velocityY = 0;
        this.grounded = false;
        this._justJumped = false;
        this._groundGraceRemaining = this.groundGrace;
      } else {
        // First try directly above the current X/Z. If that point is outside
        // terrain, fall back to the scene origin and resolve its actual height.
        player.position.y = this.centerOffset - 81;
        if (!this.recoverToSurface(player, collider)) {
          player.position.x = 0;
          player.position.z = 0;
          player.position.y = this.centerOffset - 81;
          if (!this.recoverToSurface(player, collider)) {
            player.position.y = this.centerOffset + 2;
            this.velocityY = 0;
          }
        }
      }
    }
    return this.grounded;
  }
}
