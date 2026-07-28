// Procedural vegetation geometry. Pure: no scene, camera, editor or DOM access,
// so the whole file is exercisable from a test fixture.
//
// Everything is flat-shaded by construction — each triangle gets its own face
// normal rather than sharing smoothed vertex normals. That is the look the rest
// of the farm uses (see sunflowers.js `flatShading: true`), and it means the
// material needs no derivative-based shading.
//
// Colour is baked per-vertex as an occlusion ramp between the preset's `bottom`
// and `top` colours. For opaque low-poly foliage this is the main thing that
// separates a readable canopy from a flat blob, and it costs nothing at runtime.

import * as THREE from 'three';

export const LOD_COUNT = 3;

// mulberry32. Deterministic and seedable, which is the whole requirement:
// re-running a build with a stored seed must reproduce the authored world.
export function makeRng(seed) {
    let a = (seed | 0) + 0x6d2b79f5;
    return function rng() {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function countTriangles(geometry) {
    if (!geometry) return 0;
    const position = geometry.getAttribute('position');
    return position ? position.count / 3 : 0;
}

const lerp = (a, b, t) => a + (b - a) * t;
const pick = (rng, [min, max]) => lerp(min, max, rng());

// Accumulates flat-shaded triangles with per-vertex colour and sway weight.
// Non-indexed on purpose: flat shading needs unshared vertices anyway, and it
// keeps the emit path a straight append with no vertex dedup bookkeeping.
class MeshSink {
    constructor() {
        this.pos = [];
        this.norm = [];
        this.uv = [];
        this.col = [];
        this.sway = [];
        this._ab = new THREE.Vector3();
        this._ac = new THREE.Vector3();
        this._n = new THREE.Vector3();
    }

    tri(a, b, c, colA, colB, colC, swayA, swayB, swayC) {
        this._ab.subVectors(b, a);
        this._ac.subVectors(c, a);
        this._n.crossVectors(this._ab, this._ac);
        if (this._n.lengthSq() < 1e-12) return; // degenerate, contributes nothing
        this._n.normalize();
        for (const v of [a, b, c]) this.pos.push(v.x, v.y, v.z);
        for (let i = 0; i < 3; i += 1) this.norm.push(this._n.x, this._n.y, this._n.z);
        // Planar UV from XZ. Nothing samples a map today; the attribute exists
        // so a future texture pass has somewhere to land.
        for (const v of [a, b, c]) this.uv.push(v.x * 0.25, v.z * 0.25);
        for (const col of [colA, colB, colC]) this.col.push(col.r, col.g, col.b);
        this.sway.push(swayA, swayB, swayC);
    }

    quad(a, b, c, d, colA, colB, colC, colD, swayA, swayB, swayC, swayD) {
        this.tri(a, b, c, colA, colB, colC, swayA, swayB, swayC);
        this.tri(a, c, d, colA, colC, colD, swayA, swayC, swayD);
    }

    commit() {
        if (!this.pos.length) return null;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        // Non-instanced on purpose. Geometries are shared across many
        // InstancedMesh objects with different counts, so an
        // InstancedBufferAttribute here would be shared across chunks and
        // corrupt. Per-instance variation comes from instanceMatrix/instanceColor.
        geo.setAttribute('swayWeight', new THREE.Float32BufferAttribute(this.sway, 1));
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
        return geo;
    }
}

// Colour ramp helper. `t` 0 = shaded bottom, 1 = lit top.
function rampColor(ramp, t) {
    const bottom = new THREE.Color(ramp.bottom);
    const top = new THREE.Color(ramp.top);
    return bottom.lerp(top, THREE.MathUtils.clamp(t, 0, 1));
}

// Orthonormal ring basis for a prism along `axis`, rolled by `tiltAxis` about it.
// `axis` must already be normalized.
//
// Exported solely so the orthonormality invariant is directly testable, because
// it is the invariant that matters: if u and v stop being perpendicular the ring
// degenerates from a circle into a skewed ellipse, and at a 90 degree roll into a
// straight line. That rendered fallenLog as two flattened boxes joined by a thin
// rod — and no count-, size- or determinism-based assertion could see it, since a
// collapsed prism has the same triangle count, the same attributes, identical
// determinism, and SMALLER bounds than a correct one.
export function prismBasis(axis, tiltAxis) {
    const ref = Math.abs(axis.y) > 0.94 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(axis, ref).normalize();
    // The roll must be applied BEFORE v is derived from u. Swapping these two
    // lines is precisely the defect described above.
    if (tiltAxis) u.applyAxisAngle(axis, tiltAxis);
    const v = new THREE.Vector3().crossVectors(axis, u).normalize();
    return { u, v };
}

// A tapered prism between two points. `sides` >= 3. Caps are emitted only for
// the top, and only when it is wide enough to be seen — a trunk bottom is
// underground and a twig tip is a point.
function emitPrism(sink, from, to, radiusFrom, radiusTo, sides, ramp, tRange, swayRange, tiltAxis) {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    if (length < 1e-5) return;
    axis.normalize();
    const { u, v } = prismBasis(axis, tiltAxis);

    const ringLow = [];
    const ringHigh = [];
    for (let i = 0; i < sides; i += 1) {
        const a = (i / sides) * Math.PI * 2;
        const dir = new THREE.Vector3()
            .addScaledVector(u, Math.cos(a))
            .addScaledVector(v, Math.sin(a));
        ringLow.push(new THREE.Vector3().copy(from).addScaledVector(dir, radiusFrom));
        ringHigh.push(new THREE.Vector3().copy(to).addScaledVector(dir, radiusTo));
    }
    const colLow = rampColor(ramp, tRange[0]);
    const colHigh = rampColor(ramp, tRange[1]);
    for (let i = 0; i < sides; i += 1) {
        const j = (i + 1) % sides;
        sink.quad(
            ringLow[i], ringLow[j], ringHigh[j], ringHigh[i],
            colLow, colLow, colHigh, colHigh,
            swayRange[0], swayRange[0], swayRange[1], swayRange[1],
        );
    }
    if (radiusTo > 0.04) {
        for (let i = 1; i < sides - 1; i += 1) {
            sink.tri(ringHigh[0], ringHigh[i], ringHigh[i + 1], colHigh, colHigh, colHigh,
                swayRange[1], swayRange[1], swayRange[1]);
        }
    }
}

// Builds the woody skeleton and returns the canopy anchor points a form builder
// can hang foliage from. Anchors carry the sway weight of the branch tip they
// sit on, so foliage inherits a plausible stiffness for free.
function buildSkeleton(sink, preset, rng, scale) {
    const anchors = [];
    const trunkSpec = preset.trunk;
    if (!trunkSpec) return { anchors, height: 0, radius: 0 };

    const height = pick(rng, trunkSpec.height) * scale.height;
    const baseRadius = trunkSpec.baseRadius * scale.radius;
    const segments = Math.max(1, Math.round(trunkSpec.segments * scale.detail));
    const lean = new THREE.Vector3(
        (rng() * 2 - 1) * trunkSpec.lean * height,
        0,
        (rng() * 2 - 1) * trunkSpec.lean * height,
    );

    let maxRadius = baseRadius;
    const nodeAt = (t) => new THREE.Vector3(
        lean.x * t * t, height * t, lean.z * t * t,
    );
    const radiusAt = (t) => baseRadius * lerp(1, 1 - trunkSpec.taper, t);

    for (let s = 0; s < segments; s += 1) {
        const t0 = s / segments;
        const t1 = (s + 1) / segments;
        emitPrism(
            sink, nodeAt(t0), nodeAt(t1), radiusAt(t0), radiusAt(t1),
            trunkSpec.sides, preset.bark, [0.15 + t0 * 0.6, 0.15 + t1 * 0.6],
            // Trunks are rigid: sway weight stays 0 all the way up the bole.
            [0, 0], rng() * Math.PI,
        );
    }

    const branchSpec = preset.branches;
    if (!branchSpec) {
        anchors.push({ point: nodeAt(1), radius: radiusAt(1), sway: 0.35 });
        return { anchors, height, radius: maxRadius };
    }

    // Level 0 branches leave the trunk; level 1 branches leave level 0. Each
    // level is shorter, thinner and swayed more than its parent.
    let parents = [{ point: nodeAt(1), dir: new THREE.Vector3(0, 1, 0), length: height, radius: radiusAt(1), sway: 0 }];
    const levels = Math.max(0, Math.round(branchSpec.levels * scale.detail));
    for (let level = 0; level < levels; level += 1) {
        const next = [];
        const count = Math.max(1, Math.round(branchSpec.perLevel[level] * scale.branch));
        for (const parent of parents) {
            for (let b = 0; b < count; b += 1) {
                const azimuth = ((b + rng() * 0.7) / count) * Math.PI * 2;
                const spread = branchSpec.spread[level] * (0.7 + rng() * 0.6);
                const dir = new THREE.Vector3(
                    Math.cos(azimuth) * Math.sin(spread),
                    Math.cos(spread),
                    Math.sin(azimuth) * Math.sin(spread),
                ).normalize();
                const length = parent.length * branchSpec.lengthFactor[level] * (0.75 + rng() * 0.5);
                // Branch origins walk down the parent so they do not all burst
                // from a single point, which is the classic procedural tell.
                const origin = new THREE.Vector3().copy(parent.point)
                    .addScaledVector(parent.dir, -parent.length * rng() * 0.28);
                const tip = new THREE.Vector3().copy(origin).addScaledVector(dir, length);
                const rFrom = parent.radius * 0.62;
                const rTo = rFrom * 0.45;
                const swayFrom = lerp(parent.sway, 1, level / Math.max(1, levels));
                const swayTo = lerp(swayFrom, 1, 0.5);
                emitPrism(sink, origin, tip, rFrom, rTo, branchSpec.sides, preset.bark,
                    [0.4, 0.85], [swayFrom, swayTo], rng() * Math.PI);
                maxRadius = Math.max(maxRadius, Math.hypot(tip.x, tip.z));
                next.push({ point: tip, dir, length, radius: rTo, sway: swayTo });
            }
        }
        parents = next;
    }
    for (const parent of parents) {
        anchors.push({ point: parent.point, radius: parent.radius, sway: parent.sway });
    }
    return { anchors, height, radius: maxRadius };
}

// LOD is produced by regenerating at reduced parameters, not by decimating
// LOD0. Cheaper to write than a simplifier, and cluster/branch layout is
// re-solved for the smaller budget instead of being approximated — which is
// what keeps the silhouette readable at LOD2.
const LOD_SCALES = [
    { detail: 1.0, branch: 1.0, cluster: 1.0, radius: 1.0, height: 1.0, blobDetail: 0 },
    // blobDetail 0 (was -1): dropping cluster count AND per-blob detail in the
    // same step made LOD0->LOD1 read as a pop (measured broadleaf 857->144
    // triangles, a 6x collapse). LOD1 now sheds only cluster count and keeps
    // full-detail blobs; LOD2 still drops detail, since it is far enough away
    // that coarseness there does not read as a swap.
    { detail: 0.5, branch: 0.5, cluster: 0.55, radius: 1.05, height: 1.0, blobDetail: 0 },
    { detail: 0.34, branch: 0.0, cluster: 0.28, radius: 1.15, height: 1.0, blobDetail: -1 },
];

function buildStump(barkSink, preset, rng, scale) {
    return buildSkeleton(barkSink, preset, rng, scale);
}

function buildLog(barkSink, preset, rng, scale) {
    // A log is a trunk lying down. Build it along +X and let the taper read as
    // the thick end, then scatter a couple of stubs so it is not a bare tube.
    const spec = preset.trunk;
    const length = pick(rng, spec.height) * scale.height;
    const radius = spec.baseRadius * scale.radius;
    const segments = Math.max(1, Math.round(spec.segments * scale.detail));
    const yaw = rng() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const from = new THREE.Vector3().addScaledVector(dir, -length * 0.5);
    from.y = radius * 0.85; // resting on the ground, not buried
    let maxRadius = 0;
    for (let s = 0; s < segments; s += 1) {
        const t0 = s / segments;
        const t1 = (s + 1) / segments;
        const p0 = new THREE.Vector3().copy(from).addScaledVector(dir, length * t0);
        const p1 = new THREE.Vector3().copy(from).addScaledVector(dir, length * t1);
        emitPrism(barkSink, p0, p1, radius * lerp(1, spec.taper, t0), radius * lerp(1, spec.taper, t1),
            spec.sides, preset.bark, [0.2, 0.7], [0, 0], rng() * Math.PI);
        maxRadius = Math.max(maxRadius, Math.hypot(p1.x, p1.z));
    }
    return { anchors: [], height: radius * 1.7, radius: maxRadius };
}

const FORM_BARK = {
    tree: buildSkeleton,
    bush: buildSkeleton,
    hedge: buildSkeleton,
    stump: buildStump,
    log: buildLog,
    blades: () => ({ anchors: [], height: 0, radius: 0 }),
};

export function buildSpecies(preset, seed) {
    const result = { collider: null, bounds: { radius: 0, height: 0 } };
    let maxRadius = 0;
    let maxHeight = 0;
    let trunkRadius = preset.trunk ? preset.trunk.baseRadius : 0;

    for (let lod = 0; lod < LOD_COUNT; lod += 1) {
        // Re-seeded identically per LOD so the three tiers describe the same
        // individual plant rather than three unrelated ones.
        const rng = makeRng(seed);
        const scale = LOD_SCALES[lod];
        const barkSink = new MeshSink();
        const foliageSink = new MeshSink();

        let skeleton = { anchors: [], height: 0, radius: 0 };
        if (preset.bark) {
            skeleton = (FORM_BARK[preset.form] ?? buildSkeleton)(barkSink, preset, rng, scale);
        }
        buildFoliage(foliageSink, preset, rng, scale, skeleton);

        result[`lod${lod}`] = { bark: barkSink.commit(), foliage: foliageSink.commit() };
        maxRadius = Math.max(maxRadius, skeleton.radius);
        maxHeight = Math.max(maxHeight, skeleton.height);
    }

    // Bounds come from measured geometry, not from the preset, so boundsMax
    // stays an assertion rather than a self-fulfilling declaration.
    for (const lod of ['lod0', 'lod1', 'lod2']) {
        for (const part of ['bark', 'foliage']) {
            const geo = result[lod][part];
            if (!geo) continue;
            const bb = geo.boundingBox;
            maxHeight = Math.max(maxHeight, bb.max.y);
            maxRadius = Math.max(maxRadius,
                Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z));
        }
    }
    result.bounds = { radius: maxRadius, height: maxHeight };

    if (preset.collider) {
        // Most species block with their trunk, so radius is derived from it.
        // A species whose blocking extent is its canopy (the hedge) instead
        // declares an explicit absolute radius that overrides the derivation.
        const radius = preset.collider.radius != null
            ? preset.collider.radius
            : Math.max(trunkRadius * preset.collider.radiusScale, trunkRadius);
        result.collider = {
            radius,
            height: Math.max(maxHeight * 0.75, 0.5),
            // 0 for every trunk-blocking species: rebuildCollider() emits one
            // prism at the instance origin. Non-zero tells it to march several
            // prisms along local X instead, spaced across this run length.
            span: preset.collider.span ?? 0,
        };
    }
    return result;
}

// A deformed icosahedron. This is the canopy's atom: opaque, convex, cheap, and
// it holds a silhouette when scaled down, which an alpha cross-quad cannot do
// once alpha is off the table.
//
// detail 0 = 20 triangles, detail 1 = 80. Anything above 1 blows every budget.
function emitBlob(sink, center, radius, detail, ramp, swayWeight, squash) {
    const base = new THREE.IcosahedronGeometry(1, Math.max(0, detail));
    const position = base.getAttribute('position');
    const verts = [];
    for (let i = 0; i < position.count; i += 1) {
        const v = new THREE.Vector3().fromBufferAttribute(position, i);
        // Deform radially so repeated blobs are not visibly the same ball.
        // Keyed off the direction, so shared vertices deform identically and
        // the surface stays closed.
        const wobble = 0.82 + 0.36 * ((Math.sin(v.x * 5.1 + v.y * 3.7) + Math.sin(v.z * 4.3)) * 0.25 + 0.5);
        verts.push(new THREE.Vector3(
            center.x + v.x * radius * wobble,
            center.y + v.y * radius * wobble * (squash ?? 1),
            center.z + v.z * radius * wobble,
        ));
    }
    base.dispose();

    // Occlusion ramp: darkest at the blob's underside and where it sits deepest
    // inside the canopy, brightest on the upper outward faces.
    const colorOf = (v) => {
        const up = (v.y - (center.y - radius)) / Math.max(1e-4, radius * 2);
        return rampColor(ramp, THREE.MathUtils.clamp(up * 0.85 + 0.15, 0, 1));
    };
    for (let i = 0; i < verts.length; i += 3) {
        const [a, b, c] = [verts[i], verts[i + 1], verts[i + 2]];
        sink.tri(a, b, c, colorOf(a), colorOf(b), colorOf(c), swayWeight, swayWeight, swayWeight);
    }
}

// A tapered blade: two triangles per segment, arching away from vertical.
// Used by ferns and cattails, which have no woody part at all.
function emitBlade(sink, origin, dir, length, width, segments, arch, ramp, swayBase) {
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
    let prevL = new THREE.Vector3().copy(origin).addScaledVector(side, width * 0.5);
    let prevR = new THREE.Vector3().copy(origin).addScaledVector(side, -width * 0.5);
    for (let s = 1; s <= segments; s += 1) {
        const t = s / segments;
        const w = width * (1 - t) * 0.5;
        const point = new THREE.Vector3().copy(origin)
            .addScaledVector(dir, length * t)
            .add(new THREE.Vector3(0, -arch * length * t * t, 0));
        const nextL = new THREE.Vector3().copy(point).addScaledVector(side, w);
        const nextR = new THREE.Vector3().copy(point).addScaledVector(side, -w);
        const colLow = rampColor(ramp, lerp(0.2, 1, (s - 1) / segments));
        const colHigh = rampColor(ramp, lerp(0.2, 1, t));
        // Sway rises along the blade, so the tip whips and the root holds.
        const swayLow = lerp(swayBase, 1, (s - 1) / segments);
        const swayHigh = lerp(swayBase, 1, t);
        sink.quad(prevR, prevL, nextL, nextR, colLow, colLow, colHigh, colHigh,
            swayLow, swayLow, swayHigh, swayHigh);
        prevL = nextL;
        prevR = nextR;
    }
}

function buildFoliage(sink, preset, rng, scale, skeleton) {
    if (!preset.foliage || !preset.canopy) return;
    const spec = preset.canopy;
    const detail = Math.max(0, (spec.detail ?? 1) + scale.blobDetail);
    const clusters = Math.max(1, Math.round(spec.clusters * scale.cluster));

    if (preset.form === 'blades') {
        for (let i = 0; i < clusters; i += 1) {
            const azimuth = ((i + rng() * 0.6) / clusters) * Math.PI * 2;
            const tilt = spec.vertical ? 0.08 + rng() * 0.12 : 0.45 + rng() * 0.35;
            const dir = new THREE.Vector3(
                Math.cos(azimuth) * Math.sin(tilt),
                Math.cos(tilt),
                Math.sin(azimuth) * Math.sin(tilt),
            ).normalize();
            const length = pick(rng, spec.radius) * scale.height;
            const segments = Math.max(1, Math.round(3 * scale.detail));
            emitBlade(sink, new THREE.Vector3(0, 0, 0), dir, length,
                spec.width * scale.radius, segments, spec.arch, preset.foliage, 0.25);
        }
        return;
    }

    // Anchor points for cluster centres. Trees and bushes hang clusters off
    // branch tips; a hedge distributes them along its run instead, which is
    // what makes it read as a wall rather than a row of balls.
    const anchors = skeleton.anchors.length ? skeleton.anchors : [{ point: new THREE.Vector3(0, skeleton.height, 0), radius: 0.1, sway: 0.4 }];
    for (let i = 0; i < clusters; i += 1) {
        const anchor = anchors[i % anchors.length];
        const radius = pick(rng, spec.radius) * scale.radius;
        const rise = pick(rng, spec.rise);
        const center = new THREE.Vector3().copy(anchor.point);
        if (spec.along) {
            // Hedge: march along local X, ignore the branch anchor's spread.
            center.set(
                (i / Math.max(1, clusters - 1) - 0.5) * spec.along,
                skeleton.height + radius * 0.55,
                (rng() - 0.5) * spec.spread * 0.25,
            );
        } else if (spec.cone) {
            // Conifer: clusters stack up the bole, narrowing toward the tip.
            const t = i / Math.max(1, clusters - 1);
            center.set(
                (rng() - 0.5) * spec.spread * 0.4,
                skeleton.height * lerp(0.28, 0.99, t),
                (rng() - 0.5) * spec.spread * 0.4,
            );
        } else {
            const azimuth = rng() * Math.PI * 2;
            const reach = rng() * spec.spread * 0.5;
            center.x += Math.cos(azimuth) * reach;
            center.z += Math.sin(azimuth) * reach;
            center.y += radius * rise * 0.5;
        }
        const clusterRadius = spec.cone
            ? radius * lerp(1.15, 0.35, i / Math.max(1, clusters - 1))
            : radius;
        emitBlob(sink, center, clusterRadius, detail, preset.foliage,
            Math.max(anchor.sway, preset.sway > 0 ? 0.35 : 0), spec.cone ? 0.62 : 0.86);
    }

    // Willow's drooping fronds. They are what makes a willow a willow, so they
    // are worth their triangles; LOD1 halves them and LOD2 drops them entirely.
    const droop = spec.droop;
    if (droop && scale.branch > 0) {
        const count = Math.max(0, Math.round(droop.count * scale.branch));
        for (let i = 0; i < count; i += 1) {
            const anchor = anchors[i % anchors.length];
            const azimuth = rng() * Math.PI * 2;
            const dir = new THREE.Vector3(Math.cos(azimuth) * 0.55, -0.83, Math.sin(azimuth) * 0.55).normalize();
            const length = pick(rng, droop.length) * scale.height;
            emitBlade(sink, anchor.point, dir, length, droop.width * scale.radius,
                Math.max(1, Math.round(droop.segments * scale.detail)), 0.25, preset.foliage, 0.5);
        }
    }
}
