import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();

let browser;
try {
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        args: ['--no-sandbox'],
    });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { createGltfLoader } = await import('/src/core/gltf-loader.js');
        const { buildWorldCollider, raycastWorldCollider } = await import('/src/core/collision.js');
        const { FacilityInterior } = await import('/src/systems/environment/facility-interior.js');
        const { GPPInteriorWorkflowDirector } = await import('/src/systems/gameplay/gpp-workflow.js');
        const { ASSETS } = await import('/src/config/assets.js');

        const definition = ASSETS.models.facilities.gppInterior;
        const interior = new FacilityInterior({
            id: 'gppInterior',
            assets: {
                ...definition,
                combined: definition.combined.replace(/^\.\//, '/'),
            },
            loader: createGltfLoader(),
        });
        const loaded = await interior.load();
        interior.group.updateMatrixWorld(true);

        const runtime = interior.colliders
            .filter((collider) => collider.userData.runtimeCollider)
            .map((collider) => {
                const bounds = new THREE.Box3().setFromObject(collider);
                return {
                    name: collider.name,
                    visible: collider.visible,
                    materialVisible: collider.material.visible,
                    center: bounds.getCenter(new THREE.Vector3()).toArray(),
                    size: bounds.getSize(new THREE.Vector3()).toArray(),
                };
            });
        const collider = buildWorldCollider(interior.group);
        const segmentClear = (from, to) => {
            const origin = new THREE.Vector3(...from);
            const direction = new THREE.Vector3(...to).sub(origin);
            const distance = direction.length();
            return raycastWorldCollider(collider, origin, direction, distance) === null;
        };
        const passages = {
            mainEntry: segmentClear([326.1, 1.5, 21.4], [323.2, 1.5, 23.5]),
            creamColdGate: segmentClear([231, 1.5, -45.7], [227.8, 1.5, -45.7]),
            packedColdGate: segmentClear([278.05, 1.5, 18.15], [278.05, 1.5, 22.25]),
            creamRackAisle: segmentClear([206.8, 1.5, -43.25], [206.8, 1.5, -46.75]),
            packedRackAisle: segmentClear([276, 1.5, 30.6], [280.8, 1.5, 30.6]),
            packagingOperatorAisle: segmentClear([238.3, 1.5, 17], [238.3, 1.5, 23.3]),
        };
        const packagingHits = {
            packerBody: !segmentClear([230, 1.5, 19.39], [240, 1.5, 19.39]),
            packerOutfeed: !segmentClear([235.23, 0.8, 20.5], [235.23, 0.8, 23.8]),
            inspectionConveyor: !segmentClear([238.64, 0.8, 22.5], [238.64, 0.8, 26.5]),
        };
        const coldWallHits = {
            creamNorth: !segmentClear([220, 1.5, -33], [220, 1.5, -28]),
            creamEast: !segmentClear([226, 1.5, -36.4], [232, 1.5, -36.4]),
            packedWest: !segmentClear([266, 1.5, 29], [270, 1.5, 29]),
            packedSouth: !segmentClear([272, 1.5, 18], [272, 1.5, 22]),
        };
        const labEntryBlocked = !segmentClear(
            [300.084, 1.5, 21.5],
            [300.084, 1.5, 25],
        );
        const coldWallAppearance = [
            { name: 'Cube.003', inside: [208.8, 1.5, -44.65], direction: [0, 0, 1] },
            { name: 'Cube.004', inside: [278.03, 1.5, 29.17], direction: [0, 0, 1] },
        ].map((definition) => {
            const wall = interior.visual.getObjectByName(definition.name)
                ?? interior.visual.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(definition.name));
            const materials = [];
            let meshCount = 0;
            wall?.traverse((object) => {
                if (!object.isMesh || !object.material) return;
                meshCount += 1;
                const objectMaterials = Array.isArray(object.material)
                    ? object.material
                    : [object.material];
                for (const material of objectMaterials) {
                    materials.push({
                        name: material.name,
                        color: material.color?.getHex() ?? null,
                        side: material.side,
                    });
                }
            });
            const raycaster = new THREE.Raycaster(
                new THREE.Vector3(...definition.inside),
                new THREE.Vector3(...definition.direction),
                0,
                30,
            );
            return {
                name: definition.name,
                meshCount,
                materials,
                visibleFromInside: Boolean(wall && raycaster.intersectObject(wall, true).length),
            };
        });
        const trainBColliderMeshes = [
            'GPP_STATIC_BATCH_TRAIN_B_DARKSTRUCTURE.002',
            'GPP_STATIC_BATCH_TRAIN_B_EQUIPMENTSTEEL',
        ].map((name) => {
            const object = interior.visual.getObjectByName(name)
                ?? interior.visual.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
            let meshCount = 0;
            let collidableCount = 0;
            object?.traverse((child) => {
                if (!child.isMesh) return;
                meshCount += 1;
                if (!child.userData.ignoreCollision) collidableCount += 1;
            });
            return { name, meshCount, collidableCount };
        });

        class SilentAudio {
            constructor() {
                this.src = '';
                this.currentTime = 0;
                this.volume = 1;
                this.muted = false;
                this.playbackRate = 1;
                this.paused = true;
            }
            addEventListener() {}
            removeEventListener() {}
            load() {}
            play() { this.paused = false; return Promise.resolve(); }
            pause() { this.paused = true; }
            removeAttribute(attribute) { if (attribute === 'src') this.src = ''; }
        }
        const characterFactory = ({ name }) => {
            const group = new THREE.Group();
            group.name = `${name}_COLLIDER_TEST_DOUBLE`;
            return {
                group,
                whenReady: async () => {},
                setAnimation: () => true,
                update() {},
                dispose: () => group.removeFromParent(),
            };
        };
        const workflowDirector = new GPPInteriorWorkflowDirector({
            root: interior.group,
            hud: {
                show() {}, hide() {}, setAudioToggle() {}, setNarration() {}, dispose() {},
            },
            statusIndicators: { set() {}, remove() {} },
            audioFactory: () => new SilentAudio(),
            characterFactory,
            timeScale: 60,
        });
        const workflowReady = await workflowDirector.init();
        let workflowFrames = 0;
        for (; workflowFrames < 800 && !workflowDirector.workflowComplete; workflowFrames += 1) {
            workflowDirector.update(1 / 60, new THREE.Vector3(1_000, 0, 1_000));
        }
        const workflow = workflowDirector.getDebugState();
        workflow.frames = workflowFrames;
        workflowDirector.dispose();

        const debug = interior.getDebugState();
        interior.dispose();
        return {
            loaded,
            colliderTriangles: collider.triCount,
            colliderCount: debug.colliderCount,
            visualColliderNames: debug.visualColliderNames,
            runtimeColliderNames: debug.runtimeColliderNames,
            disabledColliderNames: debug.disabledColliderNames,
            runtime,
            passages,
            packagingHits,
            coldWallHits,
            labEntryBlocked,
            coldWallAppearance,
            trainBColliderMeshes,
            workflowReady,
            workflow,
        };
    });

    const expectedRuntime = [
        'COLLIDER_GPP_CREAM_COLD_WEST_WALL',
        'COLLIDER_GPP_CREAM_COLD_NORTH_WALL',
        'COLLIDER_GPP_CREAM_COLD_SOUTH_WALL_A',
        'COLLIDER_GPP_CREAM_COLD_SOUTH_WALL_B',
        'COLLIDER_GPP_CREAM_COLD_EAST_WALL_A',
        'COLLIDER_GPP_CREAM_COLD_EAST_WALL_B',
        'COLLIDER_GPP_PACKED_COLD_WEST_WALL',
        'COLLIDER_GPP_PACKED_COLD_EAST_WALL',
        'COLLIDER_GPP_PACKED_COLD_NORTH_WALL',
        'COLLIDER_GPP_PACKED_COLD_SOUTH_WALL_A',
        'COLLIDER_GPP_PACKED_COLD_SOUTH_WALL_B',
        'COLLIDER_GPP_LAB_ENTRY',
        'COLLIDER_GPP_COLD_RACK_WEST_01',
        'COLLIDER_GPP_COLD_RACK_WEST_02',
        'COLLIDER_GPP_COLD_RACK_WEST_03',
        'COLLIDER_GPP_PACKED_RACK_01',
        'COLLIDER_GPP_PACKED_RACK_02',
        'COLLIDER_GPP_PACKER_BODY',
        'COLLIDER_GPP_PACKER_OUTFEED',
        'COLLIDER_GPP_PACKAGING_INSPECTION',
    ];
    if (process.env.DEBUG_GPP_COLLIDERS) {
        console.log(JSON.stringify({
            workflowFrames: result.workflow.frames,
            navigation: result.workflow.navigation,
            actors: result.workflow.actors,
        }, null, 2));
    }
    assert.equal(result.loaded, true, 'GPP interior must load');
    assert.equal(result.colliderCount, 44, 'GPP must register the floor, coarse visuals, and runtime proxies');
    assert.deepEqual(result.runtimeColliderNames, expectedRuntime);
    assert.equal(result.runtime.length, expectedRuntime.length);
    assert(result.runtime.every((entry) => entry.visible && !entry.materialVisible));
    assert(result.trainBColliderMeshes.every((entry) => (
        entry.meshCount > 0 && entry.meshCount === entry.collidableCount
    )), `both Train B batches must be collidable: ${JSON.stringify(result.trainBColliderMeshes)}`);
    assert.equal(result.disabledColliderNames.length, 47, 'all stale authored proxies except the floor must remain disabled');
    // Draco may discard degenerate triangles while preserving the collider shape,
    // so enforce the intended budget instead of a compressor-specific exact count.
    assert(
        result.colliderTriangles > 0 && result.colliderTriangles <= 12_972,
        `GPP collision should stay on the lightweight geometry budget: ${result.colliderTriangles}`,
    );
    assert.deepEqual(result.passages, {
        mainEntry: true,
        creamColdGate: true,
        packedColdGate: true,
        creamRackAisle: true,
        packedRackAisle: true,
        packagingOperatorAisle: true,
    });
    assert.deepEqual(result.packagingHits, {
        packerBody: true,
        packerOutfeed: true,
        inspectionConveyor: true,
    });
    assert.deepEqual(result.coldWallHits, {
        creamNorth: true,
        creamEast: true,
        packedWest: true,
        packedSouth: true,
    });
    assert.equal(result.labEntryBlocked, true, 'the laboratory doorway must block the player');
    assert.equal(result.workflowReady, true, 'GPP workflow navigation must initialize against the loaded plant');
    assert.equal(
        result.workflow.workflowComplete,
        true,
        `GPP workflow must complete around the real colliders: ${JSON.stringify(result.workflow)}`,
    );
    assert(result.workflow.navigation.triangles > 0, 'GPP NPC navigation must index the plant colliders');
    assert(result.workflow.navigation.plannedRoutes > 0, 'GPP NPC movement must use planned routes');
    assert(
        result.workflow.navigation.minimumActorClearance >= -0.02,
        `GPP workers must not overlap: ${result.workflow.navigation.minimumActorClearance}`,
    );
    assert.equal(result.coldWallAppearance.length, 2);
    assert(result.coldWallAppearance.every((wall) => (
        wall.meshCount > 0
        && wall.visibleFromInside
        && wall.materials.length > 0
        && wall.materials.every((material) => (
            material.color === 0xc8e4e9
            && material.side === 2
            && material.name.startsWith('GPP_MAT_COLD_ROOM_WALL_')
        ))
    )), `cold-room walls need a light double-sided finish: ${JSON.stringify(result.coldWallAppearance)}`);

    console.log(`GPP collider test passed: ${result.colliderCount} colliders, ${result.colliderTriangles.toLocaleString()} triangles.`);
} finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
}
