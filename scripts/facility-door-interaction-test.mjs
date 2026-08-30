import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { ASSETS } from '../src/config/assets.js';
import { createStaticServer } from './dev-server.mjs';

function readGlbJson(path) {
    const bytes = fs.readFileSync(path);
    const jsonLength = bytes.readUInt32LE(12);
    return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
}

const hasColliderPrefix = (name) =>
    name.startsWith('COLLIDER_') || name.startsWith('COL_MPP_');

const facilities = [
    {
        id: 'mccInterior',
        core: 'public/assets/models/facilities/mcc_exterior_industrial_core.glb',
        lod0: 'public/assets/models/facilities/mcc_exterior_industrial_lod0.glb',
        doorName: 'MCC_ENTRY_GATE',
        assets: ASSETS.models.facilities.mccInterior,
    },
    {
        id: 'mppInterior',
        core: 'public/assets/models/facilities/mpp_exterior_core.glb',
        lod0: 'public/assets/models/facilities/mpp_exterior_lod0.glb',
        doorName: 'MPP_ENTRANCE_GATE',
        assets: ASSETS.models.facilities.mppInterior,
    },
    {
        id: 'coldStorageInterior',
        core: 'public/assets/models/facilities/cold_storage_core.glb',
        lod0: 'public/assets/models/facilities/cold_storage_exterior_lod0.glb',
        doorName: 'COLD_STORAGE_ENTRANCE_GATE',
        assets: ASSETS.models.facilities.coldStorageInterior,
    },
];

const gccNodeNames = new Set(
    (readGlbJson('public/assets/models/environments/ghee-main-map.glb').nodes ?? [])
        .map((node) => node.name),
);
assert(gccNodeNames.has('GPP_ENTRANCE_GATE'), 'GCC map must expose the GPP entrance gate');
assert(gccNodeNames.has('MCC_ENTRY_GATE'), 'GCC map must expose the MCC entrance gate');
const gppNodeNames = new Set(
    (readGlbJson('public/assets/models/facilities/gpp_interior.glb').nodes ?? [])
        .map((node) => node.name),
);
assert(gppNodeNames.has('GPP_INTERIOR_SPAWN_MAIN'), 'GPP interior needs its spawn anchor');
assert(gppNodeNames.has('GPP_INTERIOR_EXIT'), 'GPP interior needs its exit trigger');
assert.equal(
    ASSETS.models.facilities.gppInterior.combined,
    './public/assets/models/facilities/gpp_interior.glb',
    'GPP must use its combined authored interior once',
);

for (const facility of facilities) {
    const names = new Set((readGlbJson(facility.core).nodes ?? []).map((node) => node.name));
    const contract = facility.assets.contract;
    assert.equal(contract.exteriorDoorPosition.length, 3, `${facility.id} needs a door-side interaction position`);
    assert(names.has(contract.exteriorEntryTrigger), `${facility.id} entry trigger is missing: ${contract.exteriorEntryTrigger}`);
    assert(names.has(contract.exteriorReturnAnchor), `${facility.id} return anchor is missing: ${contract.exteriorReturnAnchor}`);

    const door = (readGlbJson(facility.lod0).nodes ?? [])
        .find((node) => node.name === facility.doorName);
    assert(door?.translation, `${facility.id} visual entrance is missing: ${facility.doorName}`);
    assert(
        Math.hypot(
            contract.exteriorDoorPosition[0] - door.translation[0],
            contract.exteriorDoorPosition[2] - door.translation[2],
        ) < 0.25,
        `${facility.id} interaction point must align with ${facility.doorName}`,
    );
    for (const name of contract.hiddenExteriorNames) {
        assert(names.has(name), `${facility.id} hidden exterior object is missing: ${name}`);
    }
    for (const name of contract.disabledExteriorColliderNames ?? []) {
        assert(names.has(name), `${facility.id} disabled exterior collider is missing: ${name}`);
        assert(hasColliderPrefix(name), `${facility.id} disabled exterior collision entry is not a collider: ${name}`);
    }
    for (const name of contract.preservedExteriorNames) {
        assert(names.has(name), `${facility.id} pedestrian-gate object is missing: ${name}`);
        assert(!contract.hiddenExteriorNames.includes(name), `${facility.id} must not hide pedestrian gateway ${name}`);
    }
}

const coldStorageContract = ASSETS.models.facilities.coldStorageInterior.contract;
assert.deepEqual(
    coldStorageContract.disabledExteriorColliderNames,
    ['COLLIDER_COLD_PEDESTRIAN_GATE'],
    'the cold-storage entrance gate must remain non-collidable',
);
assert(
    coldStorageContract.openPassages.some((passage) =>
        passage.colliderNames.includes('COLLIDER_DC_COLD_STORAGE_GATE')),
    'the cold-storage interior gate must remain an open passage',
);

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});

let browser;
try {
    const executablePath = [
        process.env.PUPPETEER_EXECUTABLE_PATH,
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/home/lakshay/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',
    ].find((path) => path && fs.existsSync(path));
    browser = await puppeteer.launch({
        headless: true,
        executablePath,
        timeout: 120_000,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const { FacilityInterior, FacilityInteriorTransition } = await import('/src/systems/environment/facility-interior.js');
        const { buildWorldCollider, findWalkableSurfaceY } = await import('/src/core/collision.js');
        const { ASSETS } = await import('/src/config/assets.js');
        const labels = {
            mccInterior: 'Milk Collection Center',
            mppInterior: 'Milk Processing Plant',
            coldStorageInterior: 'Distribution Center',
            gppInterior: 'Ghee Processing Plant',
        };
        const interiors = Object.fromEntries(Object.entries(labels).map(([id, facilityLabel]) => [
            id,
            { contract: { facilityLabel } },
        ]));
        const world = new THREE.Group();
        const positions = {
            mccInterior: [0, 0.1, 0],
            mppInterior: [20, 0.1, 0],
            coldStorageInterior: [40, 0.1, 0],
            gppInterior: [60, 0.1, 0],
        };
        const markers = {};
        for (const [id, position] of Object.entries(positions)) {
            const marker = new THREE.Object3D();
            marker.position.fromArray(position);
            world.add(marker);
            markers[id] = marker;
        }
        world.updateMatrixWorld(true);

        const transition = new FacilityInteriorTransition({
            scene: new THREE.Group(),
            loader: null,
            interiors,
            enterEnvironment: async () => {},
            exitEnvironment: async () => {},
            placePlayer: () => {},
        });
        const entered = [];
        transition.enter = async (id) => { entered.push(id); transition.setState('interior'); return true; };
        for (const [id, marker] of Object.entries(markers)) transition.watchEntryTrigger(id, marker, marker);

        transition.update(new THREE.Vector3(20, 1, 1.8));
        const entryPrompt = transition.getDebugState().interaction;
        const enteredOnProximity = [...entered];
        const entryAccepted = await transition.interact();

        const exitDoor = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.25));
        world.add(exitDoor);
        world.updateMatrixWorld(true);
        let exits = 0;
        transition.state = 'interior';
        transition.activeId = 'mppInterior';
        transition.interior = { exitTrigger: exitDoor, update: () => {}, getDebugState: () => ({}) };
        transition.exit = async () => { exits += 1; transition.setState('exterior'); return true; };
        transition.update(new THREE.Vector3(0, 1, 2));
        const exitPrompt = transition.getDebugState().interaction;
        const exitsOnProximity = exits;
        const exitAccepted = await transition.interact();

        const gpp = new FacilityInterior({
            id: 'gppInterior',
            assets: {
                ...ASSETS.models.facilities.gppInterior,
                combined: ASSETS.models.facilities.gppInterior.combined.replace(/^\.\//, '/'),
            },
            loader: new GLTFLoader(),
        });
        const gppLoaded = await gpp.load();
        const gppState = gpp.getDebugState();
        const gppSpawn = gpp.spawnPosition(new THREE.Vector3())?.toArray() ?? null;
        const gppWorldCollider = buildWorldCollider(gpp.group);
        const gppGroundY = gppSpawn
            ? findWalkableSurfaceY(gppWorldCollider, gppSpawn[0], gppSpawn[2], gppSpawn[1])
            : null;
        const gppSpawnVisible = gpp.spawn?.visible ?? null;
        const gppExit = gpp.exitTrigger?.name ?? null;
        gpp.dispose();

        return {
            entryPrompt,
            enteredOnProximity,
            entryAccepted,
            entered,
            exitPrompt,
            exitsOnProximity,
            exitAccepted,
            exits,
            gppLoaded,
            gppState,
            gppSpawn,
            gppGroundY,
            gppSpawnVisible,
            gppExit,
        };
    });

    assert.deepEqual(result.enteredOnProximity, [], 'door proximity must not auto-enter');
    assert.equal(result.entryPrompt?.id, 'mppInterior', 'the nearest MPP door should own the prompt');
    assert.equal(result.entryPrompt?.label, 'Enter Milk Processing Plant');
    assert.equal(result.entryAccepted, true);
    assert.deepEqual(result.entered, ['mppInterior'], 'explicit interaction should enter only the selected facility');
    assert.equal(result.exitsOnProximity, 0, 'door proximity must not auto-exit');
    assert.equal(result.exitPrompt?.mode, 'exit');
    assert.equal(result.exitAccepted, true);
    assert.equal(result.exits, 1, 'explicit interaction should exit exactly once');
    assert.equal(result.gppLoaded, true, 'the combined GPP interior should load');
    assert(result.gppState.colliderCount > 0, 'the combined GPP interior should expose colliders');
    assert.equal(result.gppState.loadedFiles.length, 1, 'the combined GPP interior must load only once');
    assert.equal(result.gppExit, 'GPP_INTERIOR_EXIT');
    assert.equal(result.gppSpawn?.length, 3, 'the GPP spawn anchor should resolve in world space');
    assert.notEqual(result.gppGroundY, null, 'the GPP spawn must have collidable ground beneath it');
    assert(result.gppGroundY <= result.gppSpawn[1], 'the GPP floor must be at or below the spawn anchor');
    assert.equal(result.gppSpawnVisible, false, 'the authored GPP spawn marker must not render in-game');
    assert.equal(result.gppState.runtimeLightCount, 8, 'GPP should install two broad lights and six localized fills');
    assert(
        result.gppState.visualEnhancement.texturedMaterialNames.includes('GPP_MAT_HygienicFloor'),
        'GPP should texture its otherwise flat hygienic shell',
    );

    console.log('Facility door interaction test passed:', {
        entry: result.entryPrompt.label,
        exit: result.exitPrompt.label,
        coldStorageGateCollidable: false,
        gppColliders: result.gppState.colliderCount,
    });
} finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
}
