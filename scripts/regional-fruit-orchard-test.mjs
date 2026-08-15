import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const mainSource = fs.readFileSync('src/main.js', 'utf8');
assert(mainSource.includes('new RegionalFruitOrchard'), 'the regional orchard must be integrated into the main map');
assert(mainSource.includes("buildFarmOnPlane('rice', '#7db543', '#c1ad45', 2500"), 'the orchard must not replace the rice field');
assert(!mainSource.includes("matName.includes('material.002')"), 'generic Material.002 must never identify road geometry');
assert(mainSource.includes("name === 'plane.008'"), 'legacy road objects should use exact-name matching');
assert(!mainSource.includes('(road|asphalt|street)'), 'runtime procedural roads must never be selected by a broad name regex');
const bananaAsset = 'public/assets/models/props/banana_tree_combined.glb';
assert(fs.existsSync(bananaAsset), 'the combined Blender banana-tree GLB must exist');
assert(fs.statSync(bananaAsset).size < 1_500_000, 'the combined banana-tree asset must remain compact for Android');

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
        await orchard.ready;
        const state = orchard.getDebugState();
        const names = orchard.group.children.map((child) => child.name);
        const labels = orchard.labels.map((label) => ({
            name: label.name,
            yaw: label.rotation.y,
            texture: Boolean(label.material?.map),
        }));
        const visualMeshes = orchard.meshes.map((mesh) => ({
            name: mesh.name,
            count: mesh.isInstancedMesh ? mesh.count : 1,
            ignoreCollision: mesh.userData.ignoreCollision,
        }));
        const bananaMaterials = orchard.materials
            .filter((material) => material.name.toLowerCase().includes('banana'))
            .map((material) => ({ name: material.name, color: material.color.getHex() }));
        const bedMesh = orchard.meshes.find((mesh) => mesh.name === 'MixedFarm_RaisedBedSoil');
        const bedNormals = bedMesh?.geometry?.getAttribute('normal');
        let bedNormalY = 0;
        if (bedNormals?.count) {
            for (let index = 0; index < bedNormals.count; index += 1) bedNormalY += bedNormals.getY(index);
            bedNormalY /= bedNormals.count;
        }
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
        const positionsInside = orchard.plantRecords.every((plant) => (
            insideQuad(plant)
            && plant.u >= ORCHARD_LAYOUT.marginU
            && plant.u <= 1 - ORCHARD_LAYOUT.marginU
            && plant.v >= ORCHARD_LAYOUT.marginV
            && plant.v <= 1 - ORCHARD_LAYOUT.marginV
            && plant.y >= 0.25
            && plant.y <= 0.315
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
            bananaMaterials,
            bedNormalY,
            positionsInside,
            uniqueTriangles,
            collider,
            removedOnDispose: root.children.length === 0,
        };
    });

    assert.equal(result.state.treeCount, 7, 'the authored plan should contain seven realistically scaled fruit trees');
    assert.equal(result.state.plantCount, 109, 'all trees, bananas, herbs, brassicas and root crops should be represented');
    assert.deepEqual(result.state.species, { guava: 3, ber: 1, mausambi: 1, mango: 1, lemon: 1 });
    assert.deepEqual(result.state.plants, {
        guava: 3,
        ber: 1,
        mausambi: 1,
        mango: 1,
        lemon: 1,
        banana: 10,
        coriander: 18,
        chilli: 10,
        cabbage: 8,
        cauliflower: 8,
        carrot: 24,
        radish: 24,
    });
    assert.deepEqual(result.context.crops, [
        'mango', 'guava', 'ber', 'mausambi', 'lemon', 'banana',
        'coriander', 'chilli', 'cabbage', 'cauliflower', 'carrot', 'radish',
    ]);
    assert.deepEqual(result.state.bounds.corners, {
        northWest: { x: 254.6, z: -265.9 },
        northEast: { x: 292.1, z: -266.4 },
        southEast: { x: 295.3, z: -342.1 },
        southWest: { x: 257.5, z: -343.4 },
    }, 'the orchard must use the four user-authored field corners');
    assert(result.positionsInside, 'every tree and crop must stay inside the user-authored quadrilateral and sit on its ground');
    assert.equal(result.state.riceFieldUntouched, true, 'the original rice plot must remain untouched');
    assert.equal(result.state.drawMeshCount, 17, 'the detailed mixed farm should batch the three banana materials into three instanced parts');
    assert.equal(result.state.labelCount, 4, 'each planting zone needs one readable physical sign');
    assert(result.labels.every((label) => label.yaw === 0 && label.texture), 'labels must face the player without mirrored text');
    assert(result.visualMeshes.every((mesh) => mesh.count > 0 && mesh.ignoreCollision), 'batched visuals should be populated and excluded from triangle collision');
    assert(result.bedNormalY > 0.9, 'raised-bed soil surfaces must face upward and remain visible above the field');
    assert([
        'MixedFarm_Tree_mango',
        'MixedFarm_Tree_guava',
        'MixedFarm_Tree_ber',
        'MixedFarm_Tree_mausambi',
        'MixedFarm_Tree_lemon',
        'MixedFarm_BananaRow',
        'MixedFarm_Crop_coriander',
        'MixedFarm_Crop_chilli',
        'MixedFarm_Crop_cabbage',
        'MixedFarm_Crop_cauliflower',
        'MixedFarm_Crop_carrot',
        'MixedFarm_Crop_radish',
    ].every((name) => result.names.includes(name)), 'every planned species and crop batch must be present');
    const heights = result.state.treeHeights.map(({ height }) => height);
    assert(Math.max(...heights) - Math.min(...heights) > 3.5, 'mango, citrus and compact lemon trees must not share one uniform size');
    const guavaHeights = result.state.treeHeights.filter(({ species }) => species === 'guava').map(({ height }) => height);
    assert(Math.max(...guavaHeights) - Math.min(...guavaHeights) > 0.5, 'even trees of the same species should have natural size variation');
    assert.equal(result.state.bananaCount, 10, 'the middle banana row must match the plan');
    assert.equal(result.state.bananaModel.status, 'loaded', 'the combined Blender banana model must replace the procedural row');
    assert.equal(result.state.bananaModel.asset, './public/assets/models/props/banana_tree_combined.glb');
    assert.equal(result.state.bananaModel.instancedParts, 3, 'the one-object GLB should render as three material batches');
    assert.deepEqual(
        Object.fromEntries(result.bananaMaterials.map(({ name, color }) => [name, color])),
        {
            'Banana-Leaf': 0x3f9145,
            'Banana-Trunk': 0x806a35,
            Banana: 0xe8c73a,
        },
        'banana leaves, trunk and fruit must retain their explicit runtime palette',
    );
    assert.equal(result.state.bananaModel.uniqueYawCount, 10, 'every banana tree should have a distinct deterministic rotation');
    assert(result.state.bananaModel.sourceTriangles >= 16_000 && result.state.bananaModel.sourceTriangles < 18_000, 'the expected detailed combined banana geometry should be loaded');
    assert(result.collider.exists && !result.collider.ignored && result.collider.role, 'one merged trunk collider must cover the orchard');
    assert(result.uniqueTriangles < 40_000, `mixed-farm unique geometry exceeds the mid-range Android budget: ${result.uniqueTriangles}`);
    assert(result.removedOnDispose, 'orchard disposal must remove its runtime root');
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

console.log('Mixed fruit farm test passed: authored layout, realistic size variation, crop beds, batching, rice preservation, and collision verified.');
