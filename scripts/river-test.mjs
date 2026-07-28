import assert from 'node:assert/strict';
import { clipTerrainTriangleXZ, triangleIntersectsCorridorXZ } from '../src/core/collision.js';
import { createStaticServer } from './dev-server.mjs';

const triangle = [
    { x: 0, y: 0, z: 0 },
    { x: 8, y: 0, z: 0 },
    { x: 0, y: 0, z: 8 },
];

assert.equal(
    triangleIntersectsCorridorXZ(triangle, { ax: -2, az: 2, bx: 7, bz: 2, radius: 0.5 }),
    true,
    'a river corridor crossing a terrain triangle must exclude it',
);
assert.equal(
    triangleIntersectsCorridorXZ(triangle, { ax: 12, az: 12, bx: 18, bz: 12, radius: 0.5 }),
    false,
    'a distant river corridor must not exclude unrelated terrain',
);
assert.equal(
    triangleIntersectsCorridorXZ(triangle, { ax: 7.3, az: 1.0, bx: 10, bz: 1.0, radius: 0.25 }),
    true,
    'corridor radius must catch a near-edge intersection',
);

const coarseTerrain = [
    { x: -500, y: 0, z: -500 },
    { x: 500, y: 0, z: -500 },
    { x: -500, y: 0, z: 500 },
];
const clipped = clipTerrainTriangleXZ(coarseTerrain, [
    { ax: -8, az: 0, bx: 8, bz: 0, radius: 4.25 },
]);
assert.ok(clipped.kept > 0, 'a river must preserve collision outside a coarse terrain triangle corridor');
assert.ok(clipped.excluded > 0, 'a river must still open a local collision channel');
assert.ok(clipped.triangles.length > 9, 'coarse terrain should be subdivided instead of deleting its entire triangle');

// --- river noise -------------------------------------------------------
const { noiseXZ, fbmXZ } = await import('../src/editor/river-noise.js');

let noiseMin = Infinity;
let noiseMax = -Infinity;
for (let x = -400; x <= 400; x += 7.3) {
    for (let z = -400; z <= 400; z += 11.7) {
        const value = fbmXZ(x, z, 0.03, 1301, 3);
        noiseMin = Math.min(noiseMin, value);
        noiseMax = Math.max(noiseMax, value);
    }
}
assert.ok(noiseMin >= -1 && noiseMax <= 1, `noise must stay in [-1,1], got [${noiseMin}, ${noiseMax}]`);
assert.ok(noiseMax - noiseMin > 0.5, `noise must actually vary, range was ${noiseMax - noiseMin}`);

assert.equal(
    noiseXZ(12.5, -8.25, 0.03, 7),
    noiseXZ(12.5, -8.25, 0.03, 7),
    'noise must be deterministic for the same input',
);
assert.notEqual(
    noiseXZ(12.5, -8.25, 0.03, 7),
    noiseXZ(12.5, -8.25, 0.03, 8),
    'different seeds must give different fields',
);

// Smooth: a small step in world space must not jump the value.
let worstJump = 0;
for (let x = -50; x < 50; x += 0.37) {
    worstJump = Math.max(worstJump, Math.abs(noiseXZ(x, 3, 0.03, 11) - noiseXZ(x + 0.05, 3, 0.03, 11)));
}
assert.ok(worstJump < 0.05, `noise must be smooth, worst 0.05-unit jump was ${worstJump}`);

// Negative coordinates must behave like positive ones (Math.floor / imul).
assert.ok(Number.isFinite(noiseXZ(-123.4, -567.8, 0.03, 3)), 'noise must handle negative coordinates');

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});

try {
    const { port } = server.address();
    const key = 'river-builder-roundtrip';
    const payload = {
        version: 1,
        sceneId: './public/assets/models/test-world.glb',
        sceneKey: key,
        savedAt: new Date().toISOString(),
        transforms: [],
        roads: { nodes: [], edges: [], opts: {} },
        rivers: {
            nodes: [
                { id: 1, position: [0, 0, 0], width: 7, terrainPath: [0, 2], materialIndex: 1 },
                { id: 2, position: [8, 0.2, 3], heightOffset: 0.04 },
            ],
            edges: [{ id: 1, from: 1, to: 2, bankStyle: 'terrain', terrainPath: [0, 2], materialIndex: 1 }],
            settings: { width: 6, bankWidth: 1.25, bedDepth: 0.75, bankDrop: 0.5, waterLift: 0.03, wadingDepth: 0.4, smooth: 16, flowSpeed: -0.12, naturalness: 0.35 },
        },
    };

    const save = await fetch(`http://127.0.0.1:${port}/api/scene-edits/${key}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
    });
    assert.equal(save.status, 200, await save.text());
    const load = await fetch(`http://127.0.0.1:${port}/public/assets/scene-edits/${key}.json`);
    assert.equal(load.status, 200);
    assert.deepEqual((await load.json()).rivers, payload.rivers, 'river graph and signed flow must round-trip');
    assert.equal(
        (await (await fetch(`http://127.0.0.1:${port}/public/assets/scene-edits/${key}.json`)).json()).rivers.settings.naturalness,
        0.35,
        'naturalness must round-trip through the scene edit file',
    );
    const remove = await fetch(`http://127.0.0.1:${port}/api/scene-edits/${key}`, { method: 'DELETE' });
    assert.equal(remove.status, 204);

    const oldKey = 'river-builder-old-payload';
    const oldPayload = { ...payload, sceneKey: oldKey };
    delete oldPayload.rivers;
    const oldSave = await fetch(`http://127.0.0.1:${port}/api/scene-edits/${oldKey}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(oldPayload),
    });
    assert.equal(oldSave.status, 200, 'version-1 edit files without rivers must remain valid');
    await fetch(`http://127.0.0.1:${port}/api/scene-edits/${oldKey}`, { method: 'DELETE' });
} finally {
    await new Promise((resolve) => server.close(resolve));
}

console.log('River tests passed: local coarse-terrain cutouts, corridor scoping, JSON round-trip, and old compatibility.');
