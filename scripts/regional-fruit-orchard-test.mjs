import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const mainSource = fs.readFileSync('src/main.js', 'utf8');
assert(mainSource.includes('new RegionalFruitOrchard'), 'the regional orchard must be integrated into the main map');
assert(mainSource.includes("buildFarmOnPlane('rice', '#7db543', '#c1ad45', 2500"), 'the orchard must not replace the rice field');

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();

let browser;
try {
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const {
            ORCHARD_LAYOUT,
            REGIONAL_FRUIT_CONTEXT,
            RegionalFruitOrchard,
        } = await import('/src/systems/crops/regional-fruit-orchard.js');

        const root = new THREE.Group();
        const orchard = new RegionalFruitOrchard({ root, sampleGround: () => 0.25 });
        const state = orchard.getDebugState();
        const names = orchard.group.children.map((child) => child.name);
        const labels = orchard.labels.map((label) => ({
            name: label.name,
            yaw: label.rotation.y,
            texture: Boolean(label.material?.map),
        }));
        const visualMeshes = orchard.meshes.map((mesh) => ({
            name: mesh.name,
            count: mesh.count,
            ignoreCollision: mesh.userData.ignoreCollision,
        }));
        const corners = [
            ORCHARD_LAYOUT.corners.northWest,
            ORCHARD_LAYOUT.corners.northEast,
            ORCHARD_LAYOUT.corners.southEast,
            ORCHARD_LAYOUT.corners.southWest,
        ];
        const insideQuad = (tree) => {
            let sign = 0;
            for (let index = 0; index < corners.length; index += 1) {
                const start = corners[index];
                const end = corners[(index + 1) % corners.length];
                const cross = (end.x - start.x) * (tree.z - start.z)
                    - (end.z - start.z) * (tree.x - start.x);
                const edgeSign = Math.sign(cross);
                if (edgeSign === 0) continue;
                if (sign === 0) sign = edgeSign;
                else if (edgeSign !== sign) return false;
            }
            return true;
        };
        const positionsInside = orchard.treeRecords.every((tree) => (
            insideQuad(tree)
            && tree.u >= ORCHARD_LAYOUT.marginU
            && tree.u <= 1 - ORCHARD_LAYOUT.marginU
            && tree.v >= ORCHARD_LAYOUT.marginV
            && tree.v <= 1 - ORCHARD_LAYOUT.marginV
            && Math.abs(tree.y - 0.25) < 1e-6
        ));
        const uniqueTriangles = orchard.geometries.reduce((sum, geometry) => {
            const position = geometry?.getAttribute?.('position');
            return sum + (position ? position.count / 3 : 0);
        }, 0);
        const collider = {
            exists: Boolean(orchard.collider),
            ignored: Boolean(orchard.collider?.userData.ignoreCollision),
            role: orchard.collider?.userData.orchardCollider,
        };
        orchard.dispose();

        return {
            state,
            context: REGIONAL_FRUIT_CONTEXT,
            names,
            labels,
            visualMeshes,
            positionsInside,
            uniqueTriangles,
            collider,
            removedOnDispose: root.children.length === 0,
        };
    });

    assert.equal(result.state.treeCount, 42, 'the orchard should contain 42 readable, spaced trees');
    assert.deepEqual(result.state.species, { guava: 18, kinnow: 12, ber: 6, aonla: 6 });
    assert.deepEqual(result.context.hectares, { guava: 562, kinnow: 375, ber: 86, aonla: 75 });
    assert.deepEqual(result.state.bounds.corners, {
        northWest: { x: 254.6, z: -265.9 },
        northEast: { x: 292.1, z: -266.4 },
        southEast: { x: 295.3, z: -342.1 },
        southWest: { x: 257.5, z: -343.4 },
    }, 'the orchard must use the four user-authored field corners');
    assert(result.positionsInside, 'every fruit tree must stay inside the user-authored quadrilateral');
    assert.equal(result.state.riceFieldUntouched, true, 'the original rice plot must remain untouched');
    assert.equal(result.state.drawMeshCount, 13, 'the orchard visuals should remain batched into 13 instanced meshes');
    assert.equal(result.state.labelCount, 4, 'each regional fruit section needs a label');
    assert(result.labels.every((label) => label.yaw === 0 && label.texture), 'labels must face the player without mirrored text');
    assert(result.visualMeshes.every((mesh) => mesh.count > 0 && mesh.ignoreCollision), 'instanced visuals should be populated and excluded from triangle collision');
    assert(result.collider.exists && !result.collider.ignored && result.collider.role, 'one merged trunk collider must cover the orchard');
    assert(result.uniqueTriangles < 25_000, `orchard unique geometry exceeds budget: ${result.uniqueTriangles}`);
    assert(result.removedOnDispose, 'orchard disposal must remove its runtime root');
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

console.log('Regional fruit orchard test passed: Gurugram crop mix, plot bounds, batching, labels, rice preservation, and trunk collision verified.');
