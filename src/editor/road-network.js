import * as THREE from 'three';
import { arcLengths, clampRibbonFolds, mitredFrames } from './ribbon-geometry.js';

// Extracted from road_builder(withDirt&modifiableWidth).html.
// This file contains only its renderer-independent road graph and geometry engine.

const ROAD_VERT = `
attribute vec2 aWS;       // x: asphalt width at this cross-section (m), y: surface blend
varying vec2 vUv;
varying vec3 vWorld;
varying float vW;
varying float vSurf;
void main() {
  vUv = uv;
  vW = aWS.x;
  vSurf = aWS.y;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const ROAD_FRAG = `
precision highp float;
uniform float uMode;      // 0 road strip, 1 crosswalk strip, 2 junction fill, 3 sidewalk pad
uniform float uRoadW;     // fallback asphalt width when no attribute is bound
uniform float uSideW;     // sidewalk / shoulder width each side, meters
uniform float uLanes;
uniform vec3 uAsphalt;
uniform vec3 uSideCol;
uniform vec3 uLineCol;
uniform vec3 uCurbCol;
uniform vec3 uDirt;       // village earthen surface
uniform vec3 uShoulder;   // grass shoulder alongside dirt roads
varying vec2 vUv;         // x: 0..1 across full ribbon, y: meters along road
varying vec3 vWorld;
varying float vW;         // asphalt width at this cross-section, meters
varying float vSurf;      // 0 = city asphalt, 1 = village dirt (blends smoothly)

float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float speckle(vec2 p, float freq) {
  return (hash21(floor(p * freq)) - 0.5) * 2.0;
}
// Anti-aliased band: 1 where |x| < halfW, smooth pixel-wide falloff outside.
float band(float x, float halfW) {
  float a = max(fwidth(x), 1e-4);
  return 1.0 - smoothstep(halfW - a, halfW + a, abs(x));
}

void main() {
  vec3 col;
  if (uMode > 1.5) {
    // Junction fill (2) / pad (3): world-anchored surface, blended by vSurf.
    vec3 baseA = (uMode < 2.5) ? uAsphalt : uSideCol;
    vec3 baseD = (uMode < 2.5) ? uDirt : uShoulder;
    float n = speckle(vWorld.xz, 6.0);
    float nD = speckle(vWorld.xz, 1.1);
    vec3 cA = baseA * (1.0 + n * 0.05);
    vec3 cD = baseD * (1.0 + n * 0.09 + nD * 0.10);
    col = mix(cA, cD, clamp(vSurf, 0.0, 1.0));
  } else {
    float roadW = vW > 0.01 ? vW : uRoadW;
    float totalW = roadW + 2.0 * uSideW;
    float xm = vUv.x * totalW;          // meters from the left outer edge
    float c = xm - totalW * 0.5;        // signed meters from centerline
    float ac = abs(c);
    float halfR = roadW * 0.5;
    float dist = vUv.y;                 // meters along the road
    float aEdge = max(fwidth(ac), 1e-4);

    // ---- city asphalt look ----
    vec3 asph = uAsphalt * (1.0 + speckle(vec2(xm, dist), 7.0) * 0.06);
    vec3 side = uSideCol * (1.0 + speckle(vec2(xm, dist), 4.0) * 0.04);
    float gj = dist / 1.5;
    float dJoint = abs(gj - floor(gj + 0.5)) * 1.5;
    side = mix(side, side * 0.82, band(dJoint, 0.015));
    float inRoad = 1.0 - smoothstep(halfR - aEdge, halfR + aEdge, ac);
    if (uSideW < 0.01) inRoad = 1.0;
    vec3 colA = mix(side, asph, inRoad);
    if (uMode < 0.5) {
      float edge = band(ac - (halfR - 0.4), 0.075);
      float posR = c + halfR;
      float laneW = roadW / uLanes;
      float bIdx = floor(posR / laneW + 0.5);
      float dLane = abs(posR - bIdx * laneW);
      float interior = step(0.5, bIdx) * step(bIdx, uLanes - 0.5);
      float dashOn = fract(dist / 3.0) < 0.5333 ? 1.0 : 0.0;
      float lane = band(dLane, 0.075) * interior * dashOn;
      colA = mix(colA, uLineCol, max(edge, lane) * inRoad * 0.95);
    } else {
      float posR = c + halfR;
      float ph = posR / 0.9;
      float dBar = abs(ph - floor(ph + 0.5)) * 0.9;
      float zebra = band(dBar, 0.225);
      float margin = smoothstep(0.30, 0.45, posR) * smoothstep(0.30, 0.45, roadW - posR);
      float along = smoothstep(0.28, 0.40, dist) * smoothstep(0.28, 0.40, 2.4 - dist);
      colA = mix(colA, uLineCol, zebra * margin * along * inRoad * 0.92);
    }
    if (uSideW > 0.01) {
      colA = mix(colA, uCurbCol, band(ac - halfR, 0.06) * 0.9);
    }

    // ---- village dirt look: mottled earth, soft wheel ruts, ragged grassy edge ----
    vec3 dirt = uDirt * (1.0
      + speckle(vec2(xm, dist), 5.0) * 0.09
      + speckle(vec2(xm * 0.3, dist * 0.3), 1.0) * 0.12);
    float rut = 1.0 - smoothstep(0.0, roadW * 0.12, abs(ac - roadW * 0.24));
    dirt *= 1.0 - rut * 0.10;
    vec3 shoulder = uShoulder * (1.0
      + speckle(vec2(xm, dist), 3.0) * 0.12
      + speckle(vec2(xm * 0.4, dist * 0.4), 0.8) * 0.10);
    float jag = speckle(vec2(dist, 3.7), 0.9) * 0.45;   // edge wanders in and out
    float inD = 1.0 - smoothstep(halfR - 0.55 + jag - aEdge, halfR + 0.15 + jag + aEdge, ac);
    if (uSideW < 0.01) inD = 1.0;
    vec3 colD = mix(shoulder, dirt, inD);

    col = mix(colA, colD, clamp(vSurf, 0.0, 1.0));
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

// Raw sRGB color -> vec3 uniform, bypassing color management entirely so the
// unlit shader outputs exactly the designed hex values.
const srgb = h => new THREE.Vector3(((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255);

function makeRoadMaterials(opts) {
  const shared = {
    uRoadW:   { value: opts.width },
    uSideW:   { value: opts.sidewalk },
    uLanes:   { value: opts.lanes },
    uAsphalt: { value: srgb(0x41454d) },
    uSideCol: { value: srgb(0x9aa0a8) },
    uLineCol: { value: srgb(0xe9ebee) },
    uCurbCol: { value: srgb(0xc9cdd3) },
    uDirt:     { value: srgb(0xb08a5f) },
    uShoulder: { value: srgb(0x6f7d4c) },
  };
  const make = mode => new THREE.ShaderMaterial({
    vertexShader: ROAD_VERT,
    fragmentShader: ROAD_FRAG,
    uniforms: { ...shared, uMode: { value: mode } }, // shared refs: one write updates all
    side: THREE.DoubleSide, // unlit + double-sided: winding can never black anything out
  });
  return { shared, road: make(0), crosswalk: make(1), junction: make(2), pad: make(3) };
}

// ---------------------------------------------------------------------------
// RoadGraph — pure data: nodes, edges, chain extraction, (de)serialization
// ---------------------------------------------------------------------------
class RoadGraph {
  constructor() { this.nodes = []; this.edges = []; this._nid = 0; this._eid = 0; }

  addNode(pos) {
    const n = { id: this._nid++, pos: pos.clone(), edges: new Set() };
    this.nodes.push(n); return n;
  }
  getNode(id) { return this.nodes.find(n => n.id === id); }
  degree(n) { return n.edges.size; }
  nearestNode(pos, maxDist) {
    let best = null, bd = maxDist * maxDist;
    for (const n of this.nodes) {
      const d = n.pos.distanceToSquared(pos);
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }
  connect(a, b, style = 'curved', bridge = false, surface = 'asphalt') {
    if (a.id === b.id) return null;
    for (const eid of a.edges) {
      const e = this.edges.find(e => e.id === eid);
      if (e && (e.a === b.id || e.b === b.id)) return e;
    }
    const e = { id: this._eid++, a: a.id, b: b.id, style, bridge: !!bridge, surface };
    this.edges.push(e); a.edges.add(e.id); b.edges.add(e.id);
    return e;
  }
  edgeStyle(e) { return e.style || 'curved'; }
  edgeBetween(aId, bId) {
    return this.edges.find(e => (e.a === aId && e.b === bId) || (e.a === bId && e.b === aId));
  }
  // Mean surface value (0 asphalt, 1 dirt) of a node's incident edges. Used
  // as the blend target so roads feather into each other at shared nodes and
  // junction fills match the arms that meet them. Surface changes do NOT
  // break chains: they blend smoothly instead.
  nodeSurfVal(n) {
    if (!n.edges.size) return 0;
    let s = 0;
    for (const eid of n.edges) {
      const e = this.edges.find(x => x.id === eid);
      if (e && e.surface === 'dirt') s++;
    }
    return s / n.edges.size;
  }
  // A node "breaks" a chain if it's a junction/dead-end, or a degree-2 node
  // where the road style changes (curved <-> straight) or a bridge starts/ends.
  isBreak(n) {
    if (this.degree(n) !== 2) return true;
    const es = [...n.edges].map(id => this.edges.find(e => e.id === id));
    if (!es[0] || !es[1]) return true;
    return this.edgeStyle(es[0]) !== this.edgeStyle(es[1]) || !!es[0].bridge !== !!es[1].bridge;
  }
  deleteNode(n) {
    for (const eid of [...n.edges]) this.deleteEdge(this.edges.find(e => e.id === eid));
    this.nodes = this.nodes.filter(x => x.id !== n.id);
  }
  deleteEdge(e) {
    if (!e) return;
    this.getNode(e.a)?.edges.delete(e.id);
    this.getNode(e.b)?.edges.delete(e.id);
    this.edges = this.edges.filter(x => x.id !== e.id);
  }
  clear() { this.nodes = []; this.edges = []; this._nid = 0; this._eid = 0; }

  // Chains: runs of edges through degree-2 bend nodes, ending at junctions
  // (deg>=3), dead ends (deg 1), or forming closed loops. One chain = one
  // continuous spline road. (Unit-tested in v3; unchanged.)
  chains() {
    const visited = new Set();
    const out = [];
    const otherNode = (e, n) => this.getNode(e.a === n.id ? e.b : e.a);
    const edgesOf = n => [...n.edges].map(id => this.edges.find(e => e.id === id)).filter(Boolean);

    for (const start of this.nodes) {
      if (!this.isBreak(start)) continue;
      for (const e0 of edgesOf(start)) {
        if (visited.has(e0.id)) continue;
        const style = this.edgeStyle(e0), bridge = !!e0.bridge;
        const list = [start];
        let prev = start, e = e0;
        while (true) {
          visited.add(e.id);
          const nxt = otherNode(e, prev);
          list.push(nxt);
          if (this.isBreak(nxt)) break;
          const nextEdge = edgesOf(nxt).find(x => x.id !== e.id && this.edgeStyle(x) === style && !!x.bridge === bridge);
          if (!nextEdge || visited.has(nextEdge.id)) break;
          prev = nxt; e = nextEdge;
        }
        out.push({ nodes: list, closed: false, style, bridge });
      }
    }
    for (const e0 of this.edges) {
      if (visited.has(e0.id)) continue;
      const style = this.edgeStyle(e0), bridge = !!e0.bridge;
      const start = this.getNode(e0.a);
      const list = [start];
      let prev = start, e = e0;
      while (true) {
        visited.add(e.id);
        const nxt = otherNode(e, prev);
        if (nxt.id === start.id) break;
        list.push(nxt);
        const nextEdge = edgesOf(nxt).find(x => x.id !== e.id && !visited.has(x.id) && this.edgeStyle(x) === style && !!x.bridge === bridge);
        if (!nextEdge) break;
        prev = nxt; e = nextEdge;
      }
      out.push({ nodes: list, closed: true, style, bridge });
    }
    return out;
  }

  toJSON() {
    return {
      nodes: this.nodes.map(n => ({ id: n.id, x: n.pos.x, y: n.pos.y, z: n.pos.z, ...(n.w != null ? { w: n.w } : {}) })),
      edges: this.edges.map(e => ({ a: e.a, b: e.b, style: e.style || 'curved', bridge: !!e.bridge, surface: e.surface || 'asphalt' })),
    };
  }
  load(data) {
    this.clear();
    const map = new Map();
    for (const n of (data.nodes || [])) {
      const node = this.addNode(new THREE.Vector3(n.x || 0, n.y || 0, n.z || 0));
      if (n.w != null) node.w = n.w;
      map.set(n.id, node);
    }
    for (const e of (data.edges || [])) {
      const a = map.get(e.a), b = map.get(e.b);
      if (a && b) this.connect(a, b, e.style || 'curved', !!e.bridge, e.surface || 'asphalt');
    }
  }
}

// ---------------------------------------------------------------------------
// Geometry helpers (all previously unit-tested)
// ---------------------------------------------------------------------------
function slicePolyline(pts, arc, d0, d1) {
  const total = arc[arc.length - 1];
  d0 = Math.max(0, Math.min(d0, total)); d1 = Math.max(d0, Math.min(d1, total));
  const at = d => {
    let i = 1; while (i < arc.length - 1 && arc[i] < d) i++;
    const t = (d - arc[i - 1]) / ((arc[i] - arc[i - 1]) || 1);
    return pts[i - 1].clone().lerp(pts[i], t);
  };
  const out = [at(d0)];
  for (let i = 0; i < pts.length; i++) {
    if (arc[i] > d0 + 0.02 && arc[i] < d1 - 0.02) out.push(pts[i].clone());
  }
  out.push(at(d1));
  return out;
}

// Triangle accumulator: positions + uv + per-vertex [width, surface] pairs.
// No normals (unlit rendering).
class Buffers {
  constructor() { this.pos = []; this.uv = []; this.ws = []; }
  tri(a, b, c, ua = [0, 0], ub = [0, 0], uc = [0, 0], wa = [0, 0], wb = [0, 0], wc = [0, 0]) {
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.uv.push(ua[0], ua[1], ub[0], ub[1], uc[0], uc[1]);
    this.ws.push(wa[0], wa[1], wb[0], wb[1], wc[0], wc[1]);
  }
  quad(a, b, c, d, ua, ub, uc, ud, wa, wb, wc, wd) {
    this.tri(a, b, c, ua, ub, uc, wa, wb, wc);
    this.tri(a, c, d, ua, uc, ud, wa, wc, wd);
  }
  commit(geo) {
    geo.dispose();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setAttribute('aWS', new THREE.Float32BufferAttribute(this.ws, 2));
    geo.computeBoundingSphere();
  }
}

// Extrude a centerline into a flat ribbon. uv.x: 0..1 across, uv.y: meters
// along (times vScale). No wrapping needed — the shader uses fract().
function emitRibbon(buf, pts, halfTotal, vScale = 1, closed = false, ws = null) {
  const n = pts.length;
  if (n < 2) return null;
  const halfAt = i => Array.isArray(halfTotal) ? halfTotal[i] : halfTotal;
  const wsAt = i => ws ? ws[i] : [0, 0];
  const arc = arcLengths(pts);
  const wrapLen = closed ? pts[0].distanceTo(pts[n - 1]) : 0;
  const total = arc[n - 1] + wrapLen;
  const frames = mitredFrames(pts, closed);
  const L = [], R = [];
  for (let i = 0; i < n; i++) {
    const { normal: nrm, miter } = frames[i];
    const off = halfAt(i) * miter;
    const lp = pts[i].clone().addScaledVector(nrm, off); lp.y = pts[i].y + 0.02;
    const rp = pts[i].clone().addScaledVector(nrm, -off); rp.y = pts[i].y + 0.02;
    L.push(lp); R.push(rp);
  }
  clampRibbonFolds(pts, L, R, closed);
  // Hard guarantee: never emit an inverted triangle. Inverted tris only occur
  // inside self-overlap zones at extreme kinks, where the surface is covered
  // by the overlapping layers anyway — dropping them cannot create a hole.
  const sY = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
  const quads = closed ? n : n - 1;
  for (let i = 0; i < quads; i++) {
    const j = (i + 1) % n;
    const v0 = arc[i] * vScale;
    const v1 = (closed && j === 0 ? total : arc[i + 1]) * vScale;
    const A = L[i], B = L[j], C = R[j], D = R[i];
    if (sY(A, B, C) <= 1e-9) buf.tri(A, B, C, [0, v0], [0, v1], [1, v1], wsAt(i), wsAt(j), wsAt(j));
    if (sY(A, C, D) <= 1e-9) buf.tri(A, C, D, [0, v0], [1, v1], [1, v0], wsAt(i), wsAt(j), wsAt(i));
  }
  return { pts, L, R, closed };
}

// Insert intermediate points so sparse straight polylines can carry a smooth
// elevation profile (corners are preserved; inserted points are collinear).
function densifyPolyline(pts, step, closed = false) {
  const out = [pts[0].clone()];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const k = Math.max(1, Math.ceil(a.distanceTo(b) / step));
    for (let s = 1; s <= k; s++) out.push(a.clone().lerp(b, s / k));
  }
  if (closed) {
    const a = pts[pts.length - 1], b = pts[0];
    const k = Math.max(1, Math.ceil(a.distanceTo(b) / step));
    for (let s = 1; s < k; s++) out.push(a.clone().lerp(b, s / k));
  }
  return out;
}

// Per-chain parameter interpolation. Maps a distance along the *sampled*
// polyline proportionally onto the control polyline, then:
//  - width: smoothsteps between per-node widths across each full segment
//  - surf:  each segment holds its edge's surface, blending to the node's
//    mixed value within T (<=8 m) of each node, so a city street doesn't
//    "dirtify" along its whole length just because it meets a village lane.
function makeChainParams(ctrl, closed, nodeW, nodeS, segS, sampledTotal) {
  const m = ctrl.length;
  const segs = closed ? m : m - 1;
  const D = [0];
  for (let i = 1; i <= segs; i++) D.push(D[i - 1] + ctrl[i % m].distanceTo(ctrl[i - 1]));
  const Dt = D[segs] || 1;
  const sm = u => { u = Math.min(Math.max(u, 0), 1); return u * u * (3 - 2 * u); };
  const seg = cd => { let k = 1; while (k < D.length - 1 && D[k] < cd) k++; return k - 1; };
  const map = d => Math.min(Math.max(d / Math.max(sampledTotal, 1e-6), 0), 1) * Dt;
  return {
    width: d => {
      const cd = map(d), k = seg(cd);
      const u = sm((cd - D[k]) / ((D[k + 1] - D[k]) || 1));
      return nodeW[k] + (nodeW[(k + 1) % m] - nodeW[k]) * u;
    },
    surf: d => {
      const cd = map(d), k = seg(cd);
      const len = (D[k + 1] - D[k]) || 1;
      const T = Math.min(8, len / 2);
      const base = segS[k];
      const dl = cd - D[k], dr = D[k + 1] - cd;
      if (dl < T) return nodeS[k] + (base - nodeS[k]) * sm(dl / T);
      if (dr < T) return nodeS[(k + 1) % m] + (base - nodeS[(k + 1) % m]) * sm(dr / T);
      return base;
    },
  };
}

// Bridge elevation: smoothstep ramps at both ends up to height H, flat deck
// between. Ramp length adapts to H (gentle grade) and clamps for short spans,
// where the profile naturally becomes a low arch. Endpoints stay at y=0 so
// the deck meets ground-level junctions, caps, and connectors seamlessly.
// Closed chains have no endpoints: they become a fully elevated ring.
function applyBridgeProfile(pts, H, closed = false) {
  if (pts.length < 2 || !(H > 0)) return;
  if (closed) { for (const p of pts) p.y = H; return; }
  const arc = arcLengths(pts);
  const total = arc[arc.length - 1];
  if (total < 0.5) return;
  const R = Math.min(total * 0.42, Math.max(6, H * 4));
  const s = x => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
  for (let i = 0; i < pts.length; i++) {
    pts[i].y = H * s(arc[i] / R) * s((total - arc[i]) / R);
  }
}

// Railings along the elevated deck edges + concrete support pillars every
// ~12 m. Emitted into the pad buffer (mode 3: world-noise concrete). Unlit
// double-sided rendering means quad winding is irrelevant here.
function emitBridgeExtras(buf, rib, THREE_NS) {
  const { pts, L, R, closed } = rib;
  const n = pts.length;
  const RAIL = 0.9, MIN = 0.25;
  const lim = closed ? n : n - 1;
  for (let i = 0; i < lim; i++) {
    const j = (i + 1) % n;
    if (pts[i].y < MIN && pts[j].y < MIN) continue;
    for (const S of [L, R]) {
      const a = S[i], b = S[j];
      const at = a.clone(); at.y += RAIL;
      const bt = b.clone(); bt.y += RAIL;
      buf.quad(a, b, bt, at);
    }
  }
  const arc = arcLengths(pts);
  let next = 6;
  for (let i = 0; i < n; i++) {
    if (arc[i] < next) continue;
    next = arc[i] + 12;
    if (pts[i].y < 2) continue;
    const t = pts[Math.min(i + 1, n - 1)].clone().sub(pts[Math.max(i - 1, 0)]); t.y = 0;
    if (t.lengthSq() < 1e-8) t.set(1, 0, 0); else t.normalize();
    const nr = new THREE_NS.Vector3(-t.z, 0, t.x);
    const hw = 0.55, hl = 0.8, c = pts[i];
    // A flat pillar top based only on the centre sample pokes through the
    // uphill side of a sloped deck. The capsule then meets that exposed front
    // edge as a wall. Drop the whole pillar below the lowest deck underside
    // across its longitudinal half-length, with enough clearance for the
    // collision skin.
    const previous = pts[Math.max(i - 1, 0)];
    const following = pts[Math.min(i + 1, n - 1)];
    const horizontalRun = Math.max(1e-6, Math.hypot(following.x - previous.x, following.z - previous.z));
    const grade = Math.abs(following.y - previous.y) / horizontalRun;
    const top = pts[i].y - grade * hl - 0.12;
    const corner = (sn, st, yy) => new THREE_NS.Vector3(
      c.x + nr.x * sn * hw + t.x * st * hl, yy, c.z + nr.z * sn * hw + t.z * st * hl);
    const sides = [[1, 1, 1, -1], [1, -1, -1, -1], [-1, -1, -1, 1], [-1, 1, 1, 1]];
    for (const [s0, t0, s1, t1] of sides) {
      buf.quad(corner(s0, t0, 0), corner(s1, t1, 0), corner(s1, t1, top), corner(s0, t0, top));
    }
  }
}

// Junction fill: polygon through the exact ribbon end cross-sections (ports),
// with rounded corners between adjacent road mouths. `rOf(port)` gives each
// port its own radius so variable-width arms join correctly; `surf` is the
// junction's blended surface value. `pull` bows corners toward the node.
function emitJunction(buf, THREE_NS, center, ports, rOf, over, y, pull, surf = 0) {
  const wsv = [0, surf];
  const ring = [];
  ports.forEach((p, idx) => {
    const base = p.center.clone().addScaledVector(p.dirIn, over);
    const radius = rOf(p);
    ring.push({ pos: base.clone().addScaledVector(p.normal, radius).setY(y), port: idx });
    ring.push({ pos: base.clone().addScaledVector(p.normal, -radius).setY(y), port: idx });
  });
  const ang = q => Math.atan2(q.pos.z - center.z, q.pos.x - center.x);
  ring.sort((a, b) => ang(a) - ang(b));

  const poly = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    poly.push(a.pos);
    if (a.port !== b.port) {
      let a0 = ang(a), a1 = ang(b);
      if (a1 <= a0) a1 += Math.PI * 2;
      const r0 = Math.hypot(a.pos.x - center.x, a.pos.z - center.z);
      const r1 = Math.hypot(b.pos.x - center.x, b.pos.z - center.z);
      const K = 4;
      for (let k = 1; k < K; k++) {
        const t = k / K;
        const A = a0 + (a1 - a0) * t;
        const r = (r0 + (r1 - r0) * t) * (1 - pull * Math.sin(Math.PI * t));
        poly.push(new THREE_NS.Vector3(center.x + Math.cos(A) * r, y, center.z + Math.sin(A) * r));
      }
    }
  }
  const c = center.clone(); c.y = y;
  for (let i = 0; i < poly.length; i++) {
    buf.tri(c, poly[i], poly[(i + 1) % poly.length], [0, 0], [0, 0], [0, 0], wsv, wsv, wsv);
  }
}

// Rounded dead-end cap bulging over the terminal node.
function emitCap(buf, port, half, y, surf = 0) {
  const wsv = [0, surf];
  const c = port.center.clone(); c.y = y;
  const steps = 7;
  const pt = a => {
    const p = port.center.clone()
      .addScaledVector(port.normal, Math.cos(a) * half)
      .addScaledVector(port.dirOut, Math.sin(a) * half * 0.9);
    p.y = y; return p;
  };
  for (let i = 0; i < steps; i++) {
    buf.tri(c, pt(Math.PI * i / steps), pt(Math.PI * (i + 1) / steps), [0, 0], [0, 0], [0, 0], wsv, wsv, wsv);
  }
}

// Control-polyline length of a chain (exact for straight roads, the natural
// editable measure for curved ones).
function chainLength(chain) {
  const ns = chain.nodes;
  let L = 0;
  for (let i = 1; i < ns.length; i++) L += ns[i].pos.distanceTo(ns[i - 1].pos);
  if (chain.closed) L += ns[0].pos.distanceTo(ns[ns.length - 1].pos);
  return L;
}

// Resize an open chain to a target length by uniformly scaling its nodes
// about an anchored endpoint. The movable end must be a dead end (degree 1)
// so no other road is disturbed; interior bend nodes are exclusive to the
// chain by construction. Returns false for closed chains and for chains
// locked at both ends (junction-to-junction).
function resizeChain(graph, chain, targetLen) {
  if (chain.closed || chain.nodes.length < 2) return false;
  const cur = chainLength(chain);
  if (cur < 0.1 || !(targetLen > 0.5)) return false;
  const nodes = chain.nodes;
  const n0 = nodes[0], n1 = nodes[nodes.length - 1];
  let anchor;
  if (graph.degree(n1) === 1) anchor = n0;
  else if (graph.degree(n0) === 1) anchor = n1;
  else return false;
  const f = targetLen / cur;
  const a = anchor.pos;
  for (const nd of nodes) {
    if (nd === anchor) continue;
    nd.pos.set(a.x + (nd.pos.x - a.x) * f, nd.pos.y, a.z + (nd.pos.z - a.z) * f);
  }
  return true;
}

// ---------------------------------------------------------------------------
// RoadNetwork — orchestrates graph -> meshes. 4 draw calls, any network size.
// ---------------------------------------------------------------------------
class RoadNetwork {
  constructor(scene, opts = {}) {
    this.opts = Object.assign({ width: 7, lanes: 2, smooth: 18, sidewalk: 1.4, bridgeH: 6 }, opts);
    this.graph = new RoadGraph();
    this.mats = makeRoadMaterials(this.opts);

    this.padMesh  = new THREE.Mesh(new THREE.BufferGeometry(), this.mats.pad);
    this.junMesh  = new THREE.Mesh(new THREE.BufferGeometry(), this.mats.junction);
    this.roadMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mats.road);
    this.cwMesh   = new THREE.Mesh(new THREE.BufferGeometry(), this.mats.crosswalk);
    this.group = new THREE.Group();
    this.group.add(this.padMesh, this.junMesh, this.roadMesh, this.cwMesh);
    scene.add(this.group);
  }

  // graph conveniences used by the editor
  get nodes() { return this.graph.nodes; }
  get edges() { return this.graph.edges; }
  addNode(p) { return this.graph.addNode(p); }
  connect(a, b, style, bridge, surface) { return this.graph.connect(a, b, style, bridge, surface); }
  deleteNode(n) { this.graph.deleteNode(n); }
  nearestNode(p, d) { return this.graph.nearestNode(p, d); }
  clear() { this.graph.clear(); this.rebuild(); }

  // Parameter updates. Lanes is shader-only (instant); width/sidewalk change
  // both shader regions and geometry offsets, so they also rebuild.
  setLanes(v)    { this.opts.lanes = v; this.mats.shared.uLanes.value = v; }
  setWidth(v)    { this.opts.width = v; this.mats.shared.uRoadW.value = v; this.rebuild(); }
  setSidewalk(v) { this.opts.sidewalk = v; this.mats.shared.uSideW.value = v; this.rebuild(); }
  setSmooth(v)   { this.opts.smooth = v; this.rebuild(); }
  setBridgeH(v)  { this.opts.bridgeH = v; this.rebuild(); }

  rebuild() {
    const sw = this.opts.sidewalk;
    const CW = 2.4, DASH = 3.0;                      // crosswalk length, dash cycle (m)
    const step = Math.max(0.3, 10 / this.opts.smooth);
    const isTrans = nd => this.graph.degree(nd) === 2 && this.graph.isBreak(nd);

    const road = new Buffers(), cw = new Buffers(), jun = new Buffers(), pad = new Buffers();
    const ports = new Map();
    const addPort = (node, p) => {
      if (!ports.has(node.id)) ports.set(node.id, []);
      ports.get(node.id).push(p);
    };

    for (const chain of this.graph.chains()) {
      // control points + per-node parameters (width, blended surface value)
      const ctrl = [], nodeW = [], nodeS = [];
      for (const nd of chain.nodes) {
        if (!ctrl.length || ctrl[ctrl.length - 1].distanceToSquared(nd.pos) > 1e-6) {
          ctrl.push(nd.pos.clone());
          nodeW.push(nd.w != null ? nd.w : this.opts.width);
          nodeS.push(this.graph.nodeSurfVal(nd));
        }
      }
      // per-segment surface from the actual edges of the chain
      const segCount = chain.closed ? ctrl.length : ctrl.length - 1;
      const segS = [];
      {
        const ns = chain.nodes;
        const lim = chain.closed ? ns.length : ns.length - 1;
        for (let i = 0; i < lim && segS.length < segCount; i++) {
          const e = this.graph.edgeBetween(ns[i].id, ns[(i + 1) % ns.length].id);
          segS.push(e && e.surface === 'dirt' ? 1 : 0);
        }
        while (segS.length < segCount) segS.push(segS.length ? segS[segS.length - 1] : 0);
      }
      // straight chains only need dense sampling when a parameter varies
      const varied =
        nodeW.some(w => Math.abs(w - nodeW[0]) > 1e-6) ||
        segS.some(s => s !== segS[0]) ||
        nodeS.some(s => Math.abs(s - nodeS[0]) > 1e-6);

      if (chain.closed) {
        if (ctrl.length < 3) continue;
        let pts;
        if (chain.style === 'straight') {
          pts = ctrl.map(p => p.clone());
          if (chain.bridge || varied) pts = densifyPolyline(pts, 1.5, true);
        } else {
          let approx = 0;
          for (let i = 0; i < ctrl.length; i++) approx += ctrl[i].distanceTo(ctrl[(i + 1) % ctrl.length]);
          const n = Math.min(2000, Math.max(12, Math.ceil(approx / step)));
          const curve = new THREE.CatmullRomCurve3(ctrl, true, 'catmullrom', 0.5);
          pts = curve.getSpacedPoints(n);
          pts.pop(); // closed curves duplicate the first point at the end
        }
        const arc = arcLengths(pts);
        const total = arc[arc.length - 1] + pts[0].distanceTo(pts[pts.length - 1]);
        const prm = makeChainParams(ctrl, true, nodeW, nodeS, segS, total);
        // scale distance so the dash pattern completes whole cycles around the loop
        const vScale = Math.max(1, Math.round(total / DASH)) * DASH / Math.max(total, 1e-6);
        if (chain.bridge) applyBridgeProfile(pts, this.opts.bridgeH, true);
        const halfs = pts.map((p, i) => prm.width(arc[i]) / 2 + sw);
        const wsArr = pts.map((p, i) => [prm.width(arc[i]), prm.surf(arc[i])]);
        const rib = emitRibbon(road, pts, halfs, vScale, true, wsArr);
        if (chain.bridge && rib) emitBridgeExtras(pad, rib, THREE);
        continue;
      }

      if (ctrl.length < 2) continue;
      let approx = 0;
      for (let i = 1; i < ctrl.length; i++) approx += ctrl[i].distanceTo(ctrl[i - 1]);
      const n = Math.min(2000, Math.max(4, Math.ceil(approx / step)));

      let pts;
      if (chain.style === 'straight') {
        pts = ctrl.map(p => p.clone());   // straight runs with sharp corners
      } else if (ctrl.length === 2) {
        pts = [];
        for (let i = 0; i <= n; i++) pts.push(ctrl[0].clone().lerp(ctrl[1], i / n));
      } else {
        pts = new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.5).getSpacedPoints(n);
      }

      const arc = arcLengths(pts);
      const L = arc[arc.length - 1];
      if (L < 0.2) continue;
      const prm = makeChainParams(ctrl, false, nodeW, nodeS, segS, L);

      const nA = chain.nodes[0], nB = chain.nodes[chain.nodes.length - 1];
      const dA = this.graph.degree(nA), dB = this.graph.degree(nB);
      // setbacks sized from the local width at each end
      const htA = nodeW[0] / 2 + sw, htB = nodeW[nodeW.length - 1] / 2 + sw;
      let sbA = dA >= 3 ? htA * 1.25 + 0.6 : (dA === 1 ? Math.max(0.3, nodeW[0] * 0.2) : (isTrans(nA) ? htA * 0.5 + 0.25 : 0));
      let sbB = dB >= 3 ? htB * 1.25 + 0.6 : (dB === 1 ? Math.max(0.3, nodeW[nodeW.length - 1] * 0.2) : (isTrans(nB) ? htB * 0.5 + 0.25 : 0));
      const room = Math.max(0, L - 0.2);
      if (sbA + sbB > room && sbA + sbB > 0) {
        const s = room / (sbA + sbB); sbA *= s; sbB *= s;
      }

      let sliced = slicePolyline(pts, arc, sbA, L - sbB);
      if (sliced.length < 2) continue;
      if (chain.style === 'straight' && (chain.bridge || varied)) sliced = densifyPolyline(sliced, 1.5);
      if (chain.bridge) {
        // elevation applies to the trimmed centerline so the deck starts at
        // y=0 exactly where junction fills / connectors / caps sit
        applyBridgeProfile(sliced, this.opts.bridgeH);
      }

      // parameters as a function of distance along the trimmed centerline
      const wAt = d => prm.width(sbA + d);
      const sAt = d => prm.surf(sbA + d);

      const t0 = sliced[1].clone().sub(sliced[0]); t0.y = 0;
      const arc2 = arcLengths(sliced);
      const L2 = arc2[arc2.length - 1];
      if (t0.lengthSq() > 1e-8) {
        t0.normalize();
        addPort(nA, {
          center: sliced[0].clone(),
          dirIn: t0.clone(), dirOut: t0.clone().negate(),
          normal: new THREE.Vector3(-t0.z, 0, t0.x),
          halfA: wAt(0) / 2, surf: sAt(0),
        });
      }
      const m = sliced.length - 1;
      const t1 = sliced[m].clone().sub(sliced[m - 1]); t1.y = 0;
      if (t1.lengthSq() > 1e-8) {
        t1.normalize();
        addPort(nB, {
          center: sliced[m].clone(),
          dirIn: t1.clone().negate(), dirOut: t1.clone(),
          normal: new THREE.Vector3(-t1.z, 0, t1.x),
          halfA: wAt(L2) / 2, surf: sAt(L2),
        });
      }

      // emit a sub-slice of the trimmed centerline with interpolated params
      const emitPiece = (buf, dFrom, dTo) => {
        const piece = slicePolyline(sliced, arc2, dFrom, dTo);
        if (piece.length < 2) return null;
        const pa = arcLengths(piece);
        const halfs = piece.map((p, i) => wAt(dFrom + pa[i]) / 2 + sw);
        const wsArr = piece.map((p, i) => [wAt(dFrom + pa[i]), sAt(dFrom + pa[i])]);
        return emitRibbon(buf, piece, halfs, 1, false, wsArr);
      };

      let d0 = 0, d1 = L2;
      if (dA >= 3 && L2 > CW * 2.2) { emitPiece(cw, 0, CW); d0 = CW; }
      if (dB >= 3 && d1 - d0 > CW * 1.2) { emitPiece(cw, L2 - CW, L2); d1 = L2 - CW; }
      if (d1 - d0 > 0.1) {
        const rib = emitPiece(road, d0, d1);
        if (chain.bridge && rib) emitBridgeExtras(pad, rib, THREE);
      }
    }

    for (const nd of this.graph.nodes) {
      const ps = ports.get(nd.id) || [];
      const d = this.graph.degree(nd);
      const surf = this.graph.nodeSurfVal(nd);
      if (d >= 3 && ps.length >= 2) {
        emitJunction(pad, THREE, nd.pos, ps, p => p.halfA + sw + 0.35, 0.08, 0.012, 0.10, surf);
        emitJunction(jun, THREE, nd.pos, ps, p => p.halfA, 0.35, 0.016, 0.16, surf);
      } else if (d === 1 && ps.length === 1) {
        emitCap(jun, ps[0], ps[0].halfA, 0.016, ps[0].surf);
      } else if (d === 2 && this.graph.isBreak(nd) && ps.length >= 2) {
        // curved <-> straight / ground <-> bridge transition connector
        emitJunction(pad, THREE, nd.pos, ps, p => p.halfA + sw + 0.10, 0.06, 0.012, 0.06, surf);
        emitJunction(jun, THREE, nd.pos, ps, p => p.halfA, 0.30, 0.016, 0.06, surf);
      }
    }

    road.commit(this.roadMesh.geometry);
    cw.commit(this.cwMesh.geometry);
    jun.commit(this.junMesh.geometry);
    pad.commit(this.padMesh.geometry);
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of [this.padMesh, this.junMesh, this.roadMesh, this.cwMesh]) mesh.geometry.dispose();
    for (const material of [this.mats.pad, this.mats.junction, this.mats.road, this.mats.crosswalk]) material.dispose();
  }

  toJSON() { return { ...this.graph.toJSON(), opts: { ...this.opts } }; }
  load(data) {
    this.graph.load(data);
    if (data.opts) {
      if (data.opts.width != null)    this.setWidth(data.opts.width);
      if (data.opts.lanes != null)    this.setLanes(data.opts.lanes);
      if (data.opts.sidewalk != null) this.setSidewalk(data.opts.sidewalk);
      if (data.opts.smooth != null)   this.opts.smooth = data.opts.smooth;
      if (data.opts.bridgeH != null)  this.opts.bridgeH = data.opts.bridgeH;
    }
    this.rebuild();
  }
}

export { RoadGraph, RoadNetwork };
