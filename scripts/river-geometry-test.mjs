// Geometry regressions for the river builder's ribbon extrusion.
//
// Two invariants any correct river must satisfy, both measured off the emitted
// BufferGeometry so they hold regardless of how the ribbon is built:
//
//   1. The bank band around an interior node is fully covered. Where two
//      ribbons meeting at a node disagree about which way "sideways" points,
//      the band tears open into a wedge-shaped hole on one side. Measured by
//      probing a grid inside the annulus and asking which probes land on no
//      triangle. Before the miter fix this ran 3.7% (7.6 deg seam) to 29.8%
//      (47 deg seam) uncovered; a continuous ribbon leaves none.
//   2. Inside the channel, the topmost surface is water. Bank geometry that
//      sits above the waterline must never end up over the river — at a corner
//      the two arms come close enough that one arm's bank lands on the other
//      arm's water, which a per-cross-section check cannot see. Measured by
//      casting rays down over each interior node, which is what the eye does.
//
// Winding is deliberately NOT asserted: every bank material is DoubleSide, so a
// flipped triangle is visually and collisionally identical, and the containment
// pass intentionally repositions vertices near corners, which re-winds some.
//
// Needs a browser because the editor modules import three from the importmap.
// Set PUPPETEER_EXECUTABLE_PATH if puppeteer's bundled Chrome is not installed.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const BASE_SETTINGS = { width: 6, bankWidth: 1.25, bedDepth: 0.75, bankDrop: 0.5, waterLift: 0.03, wadingDepth: 0.4, smooth: 16, flowSpeed: 0.09 };
// Every invariant is asserted at both ends of the dial: 0 is the uniform
// canal that must never regress, 0.5 is the shipping default.
// 1.0 is included because the GUI slider reaches it and because it is the only
// regime where meander's curvature cap actually binds — at 0.5 the coefficient
// term always wins the Math.min, leaving the anti-shard guard unexercised.
const LEVELS = [0, 0.5, 1];

// The bends measured while diagnosing the wedge. Node-seam error in the old
// secant-based extrusion: 7.6 deg (gentle) up to 47 deg (sharp V, short arms).
const CASES = [
    { name: 'gentle bend', points: [[-30, 0, 0], [0, 0, 0], [26, 0, -15]] },
    { name: 'sharp 90 degree V', points: [[-20, 0, -20], [0, 0, 0], [20, 0, -20]] },
    { name: 'sharp V with short arms', points: [[-7, 0, -7], [0, 0, 0], [7, 0, -7]] },
    { name: 'asymmetric arms', points: [[-40, 0, -6], [0, 0, 0], [6, 0, -9]] },
    { name: 'S-curve chain', points: [[-24, 0, 0], [-8, 0, 10], [8, 0, -10], [24, 0, 0]] },
    // Bends tighter than the river is wide: the inner offset curve self-crosses
    // here, which threw bank geometry across the channel.
    { name: 'hairpin', points: [[-28, 0, 14], [0, 0, -10], [8, 0, 16]] },
    { name: 'tight zigzag', points: [[-30, 0, 0], [-12, 0, 12], [4, 0, -8], [20, 0, 10], [32, 0, -4]] },
];

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();

let browser;
const failures = [];
try {
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded', timeout: 60_000,
    });

    const results = await page.evaluate(async (cases, baseSettings, levels) => {
        const THREE = await import('three');
        const { RiverNetwork } = await import('/src/editor/river-network.js');

        const signedAreaXZ = (a, b, c) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);

        // Inclusive of edges: a probe sitting exactly on a shared triangle edge
        // is covered, not a hole.
        function covers(p, a, b, c) {
            const area = signedAreaXZ(a, b, c);
            if (Math.abs(area) < 1e-9) return false;
            const w0 = signedAreaXZ(a, b, p) / area;
            const w1 = signedAreaXZ(b, c, p) / area;
            const w2 = signedAreaXZ(c, a, p) / area;
            return w0 >= -1e-7 && w1 >= -1e-7 && w2 >= -1e-7;
        }

        const runs = [];
        for (const testCase of cases) for (const naturalness of levels) runs.push({ testCase, naturalness });
        return runs.map(({ testCase, naturalness }) => {
            const settings = { ...baseSettings, naturalness };
            const root = new THREE.Group();
            const network = new RiverNetwork(root, settings);
            network.load({
                nodes: testCase.points.map((position, index) => ({ id: index + 1, position })),
                edges: testCase.points.slice(1).map((_, index) => ({ id: index + 1, from: index + 1, to: index + 2 })),
                settings,
            });

            const waterPosition = network.waterMesh.geometry.getAttribute('position');
            let waterlineY = -Infinity;
            for (let i = 0; i < waterPosition.count; i += 1) waterlineY = Math.max(waterlineY, waterPosition.getY(i));
            waterlineY -= 0.01;

            const geometry = network.bankMesh.geometry;
            const position = geometry.getAttribute('position');
            const index = geometry.getIndex();
            const vertex = (i) => ({ x: position.getX(i), y: position.getY(i), z: position.getZ(i) });

            // Bank surface only: material index 1 is the submerged bed, which
            // legitimately spans the channel and crosses the centerline.
            const bankRanges = geometry.groups
                .filter((group) => group.materialIndex !== 1)
                .map((group) => [group.start, group.start + group.count]);
            const inBank = (triangleStart) => bankRanges.some(([s, e]) => triangleStart >= s && triangleStart < e);

            const triangles = [];
            let positive = 0;
            let negative = 0;
            let covering = 0;
            for (let i = 0; i < index.count; i += 3) {
                if (!inBank(i)) continue;
                const a = vertex(index.getX(i));
                const b = vertex(index.getX(i + 1));
                const c = vertex(index.getX(i + 2));
                const area = signedAreaXZ(a, b, c);
                if (Math.abs(area) < 1e-7) continue;   // degenerate, not rendered
                if (area > 0) positive += 1; else negative += 1;
                triangles.push([a, b, c]);
            }

            // Shortest distance from a probe to the river centerline.
            const distanceToCentre = (x, z) => distanceToCenterline({ x, z });
            const distanceToCenterline = (p) => {
                let best = Infinity;
                for (const s of network.samples) {
                    const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
                    const lengthSq = dx * dx + dz * dz;
                    const t = lengthSq > 1e-9
                        ? Math.max(0, Math.min(1, ((p.x - s.a.x) * dx + (p.z - s.a.z) * dz) / lengthSq))
                        : 0;
                    best = Math.min(best, Math.hypot(s.a.x + dx * t - p.x, s.a.z + dz * t - p.z));
                }
                return best;
            };

            // Edge ownership changes halfway around each Bézier control. These
            // are the visible turns which used to sit directly on authored
            // nodes; probe the emitted centerline instead now that interior
            // nodes are intentionally off-curve controls.
            const centrelineJoints = [];
            for (let index = 1; index < network.samples.length; index += 1) {
                if (network.samples[index - 1].edgeId !== network.samples[index].edgeId) {
                    centrelineJoints.push(network.samples[index].a);
                }
            }
            if (!centrelineJoints.length && network.samples.length) {
                centrelineJoints.push(network.samples[Math.floor(network.samples.length / 2)].a);
            }

            // Ray down over each emitted turn: inside the channel the eye must
            // meet water, never bank that sits above the waterline.
            network.waterMesh.updateMatrixWorld(true);
            network.bankMesh.updateMatrixWorld(true);
            const raycaster = new THREE.Raycaster();
            let inChannel = 0;
            for (const center of centrelineJoints) {
                for (let dx = -5; dx <= 5; dx += 0.25) {
                    for (let dz = -5; dz <= 5; dz += 0.25) {
                        const x = center.x + dx;
                        const z = center.z + dz;
                        if (distanceToCentre(x, z) > settings.width / 2 - 0.2) continue;
                        raycaster.set(new THREE.Vector3(x, 60, z), new THREE.Vector3(0, -1, 0));
                        const hit = raycaster.intersectObjects([network.waterMesh, network.bankMesh], false)[0];
                        if (!hit) continue;
                        inChannel += 1;
                        if (hit.object !== network.waterMesh && hit.point.y > waterlineY) covering += 1;
                    }
                }
            }

            // Probe the bank annulus around every emitted turn.
            const halfWidth = settings.width / 2;
            const outer = halfWidth + settings.bankWidth;
            let probes = 0;
            let uncovered = 0;
            for (const center of centrelineJoints) {
                for (let dx = -outer; dx <= outer; dx += 0.12) {
                    for (let dz = -outer; dz <= outer; dz += 0.12) {
                        const p = { x: center.x + dx, z: center.z + dz };
                        const d = distanceToCenterline(p);
                        if (d < halfWidth + 0.08 || d > outer - 0.08) continue;
                        probes += 1;
                        if (!triangles.some((t) => covers(p, t[0], t[1], t[2]))) uncovered += 1;
                    }
                }
            }

            // Does the dial actually do anything, and is it stable?
            let minWidth = Infinity;
            let maxWidth = 0;
            for (const s of network.samples) {
                minWidth = Math.min(minWidth, s.widthA, s.widthB);
                maxWidth = Math.max(maxWidth, s.widthA, s.widthB);
            }
            const widthRatio = minWidth > 0 ? maxWidth / minWidth : 0;

            // Ends and tributary junctions are true anchors. Degree-two nodes
            // are Bézier controls and should normally sit off the emitted path.
            let maxAnchorDrift = 0;
            let maxControlOffset = 0;
            for (const node of network.nodes) {
                const distance = distanceToCenterline(node.pos);
                if (network.degree(node) === 2) maxControlOffset = Math.max(maxControlOffset, distance);
                else maxAnchorDrift = Math.max(maxAnchorDrift, distance);
            }

            let riverLength = 0;
            for (const s of network.samples) riverLength += Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);

            // Discrete tangent change is the visible bend per ribbon segment.
            // A sampled Bézier should distribute it over the corner instead of
            // concentrating most of the turn at one authored control.
            let maxTurnDegrees = 0;
            for (let index = 1; index < network.samples.length; index += 1) {
                const previous = network.samples[index - 1];
                const current = network.samples[index];
                if (previous.b.distanceToSquared(current.a) > 1e-8) continue;
                const ax = previous.b.x - previous.a.x;
                const az = previous.b.z - previous.a.z;
                const bx = current.b.x - current.a.x;
                const bz = current.b.z - current.a.z;
                const denominator = Math.hypot(ax, az) * Math.hypot(bx, bz);
                if (denominator < 1e-9) continue;
                const cosine = Math.max(-1, Math.min(1, (ax * bx + az * bz) / denominator));
                maxTurnDegrees = Math.max(maxTurnDegrees, Math.acos(cosine) * 180 / Math.PI);
            }

            // The longitudinal V coordinate must continue across every sampled
            // turn. Four water-column quads emit sixteen vertices per segment.
            const waterUv = network.waterMesh.geometry.getAttribute('uv');
            let maxUvSeam = 0;
            for (let index = 1; index < network.samples.length; index += 1) {
                const previous = network.samples[index - 1];
                const current = network.samples[index];
                if (previous.b.distanceToSquared(current.a) > 1e-8) continue;
                const previousEndV = waterUv.getY((index - 1) * 16 + 1);
                const currentStartV = waterUv.getY(index * 16);
                maxUvSeam = Math.max(maxUvSeam, Math.abs(previousEndV - currentStartV));
            }

            const hashPositions = (mesh) => {
                const array = mesh.geometry.getAttribute('position').array;
                let hash = 2166136261;
                for (let i = 0; i < array.length; i += 1) {
                    hash ^= Math.round(array[i] * 4096);
                    hash = Math.imul(hash, 16777619);
                }
                return hash >>> 0;
            };
            const positionHash = hashPositions(network.bankMesh);

            // Same graph, same settings, built again: must be identical.
            const repeat = new RiverNetwork(new THREE.Group(), settings);
            repeat.load({
                nodes: testCase.points.map((position, index) => ({ id: index + 1, position })),
                edges: testCase.points.slice(1).map((_, index) => ({ id: index + 1, from: index + 1, to: index + 2 })),
                settings,
            });
            const repeatHash = hashPositions(repeat.bankMesh);
            repeat.dispose();

            // Clearing must detach the geometry, not just dispose it.
            network.clear();
            const clearedTriangles = (network.bankMesh.geometry.getIndex()?.count ?? 0)
                + (network.waterMesh.geometry.getIndex()?.count ?? 0)
                + (network.shelfMesh.geometry.getIndex()?.count ?? 0);

            network.dispose();
            return {
                name: `${testCase.name} @ n=${naturalness}`,
                clearedTriangles,
                triangles: triangles.length,
                inverted: Math.min(positive, negative),
                covering,
                inChannel,
                probes,
                uncovered,
                uncoveredPct: probes ? Number((100 * uncovered / probes).toFixed(2)) : 0,
                naturalness,
                widthRatio,
                maxAnchorDrift,
                maxControlOffset,
                maxTurnDegrees,
                maxUvSeam,
                riverLength,
                deterministic: positionHash === repeatHash,
            };
        });
    }, CASES, BASE_SETTINGS, LEVELS);

    // Probe-grid tolerance: a couple of probes can land within a rounding error
    // of the annulus boundary. The defect this guards produced 3.7% to 29.8%.
    const MAX_UNCOVERED_PCT = 1.5;

    for (const result of results) {
        console.log(`  ${result.name}: ${result.triangles} bank tris, bank over water ${result.covering}/${result.inChannel}, max turn ${result.maxTurnDegrees.toFixed(1)}°, width ratio ${result.widthRatio.toFixed(2)}, bank band ${result.uncoveredPct}% uncovered (${result.uncovered}/${result.probes}), len ${result.riverLength.toFixed(0)}`);
        if (result.triangles === 0) failures.push(`${result.name}: emitted no bank geometry`);
        if (result.clearedTriangles !== 0) failures.push(`${result.name}: clear() left ${result.clearedTriangles} indices attached (stale geometry stays on screen)`);
        if (result.probes === 0) failures.push(`${result.name}: no bank-band probes ran, test is not measuring anything`);
        if (result.inChannel === 0) failures.push(`${result.name}: no in-channel rays hit anything, test is not measuring`);
        if (!result.deterministic) {
            failures.push(`${result.name}: rebuilding the same graph produced different geometry — variation must be keyed to world position, not to sample index or call order`);
        }
        if (result.naturalness === 0 && result.widthRatio > 1.0001) {
            failures.push(`${result.name}: naturalness 0 must reproduce a uniform channel, width ratio was ${result.widthRatio.toFixed(3)}`);
        }
        // A river only a few channel widths long cannot traverse enough of the
        // noise field to vary much, and a real creek that short does not vary
        // much either. Amplitude caps the achievable ratio at 1.5, and the
        // 20-unit case measured 1.06 at EVERY frequency tried — so assert the
        // variation only where it is geometrically achievable.
        //
        // The 1.10 bar is calibrated from MEASURED output, not predicted: the
        // weakest long case (sharp 90 degree V, 57 units) sits at 1.115.
        // An earlier 1.12 came from an offline straight-line model and was
        // slightly optimistic because the emitted path is a sampled curve.
        const MIN_LENGTH_FOR_WIDTH_VARIATION = 40;
        if (result.naturalness > 0 && result.riverLength >= MIN_LENGTH_FOR_WIDTH_VARIATION && result.widthRatio < 1.10) {
            failures.push(`${result.name}: naturalness ${result.naturalness} barely varied the width (ratio ${result.widthRatio.toFixed(3)} over ${result.riverLength.toFixed(0)} units) — the dial is not doing anything`);
        }
        if (result.maxAnchorDrift > 1e-4) {
            failures.push(`${result.name}: an endpoint/junction anchor drifted ${result.maxAnchorDrift.toFixed(3)} units off the channel`);
        }
        if (result.maxControlOffset < 0.5) {
            failures.push(`${result.name}: interior controls remain on the centerline (${result.maxControlOffset.toFixed(2)} offset) — the spline is still constrained through authored corners`);
        }
        if (result.naturalness === 0 && result.maxTurnDegrees > 15) {
            failures.push(`${result.name}: one sampled segment still turns ${result.maxTurnDegrees.toFixed(1)}° at once instead of distributing the bend`);
        }
        if (result.maxUvSeam > 1e-5) {
            failures.push(`${result.name}: longitudinal water UV jumps by ${result.maxUvSeam} at a sampled turn`);
        }
        // Not zero, and deliberately so: where a river doubles back inside its
        // own width the two arms' channels genuinely intersect, and some bank
        // must overlap the neighbouring arm's water. 'sharp V with short arms'
        // has 9.9-unit arms on an 8.5-wide channel. Before the containment pass
        // this ran far higher and was a solid brown X over open water.
        const MAX_BANK_OVER_WATER_PCT = 1;
        const overPct = (100 * result.covering) / result.inChannel;
        if (overPct > MAX_BANK_OVER_WATER_PCT) {
            failures.push(`${result.name}: ${overPct.toFixed(2)}% of the channel shows bank above the waterline instead of water (max ${MAX_BANK_OVER_WATER_PCT}%)`);
        }
        if (result.uncoveredPct > MAX_UNCOVERED_PCT) {
            failures.push(`${result.name}: bank band ${result.uncoveredPct}% uncovered at nodes (max ${MAX_UNCOVERED_PCT}%) — ribbons tear apart at the join`);
        }
    }
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

assert.equal(failures.length, 0, `\n- ${failures.join('\n- ')}\n`);
console.log('River geometry tests passed: no folded or centerline-crossing bank ribbon.');
