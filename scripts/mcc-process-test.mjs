import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';
import {
    ASSETS,
    DEFAULT_SCENE,
    EXPERIMENTAL_SCENE_OPTIONS,
    FARM_MAIN_SCENES,
    SCENES,
    SCENE_OPTIONS,
    isFarmMainScene,
    usesTerrainGroundTexture,
} from '../src/config/assets.js';

assert.equal(
    ASSETS.models.props.mccTestingWorkstationV2,
    './public/assets/models/props/mcc_testing_workstation_v2.glb',
    'the workstation must remain registered alongside the existing prop assets',
);
assert.equal(
    ASSETS.models.props.windmill,
    './public/assets/models/props/windmill-spinning.glb',
    'registering the workstation must not replace existing prop assets',
);
for (const [id, expectedVisual] of Object.entries({
    coldStorageInterior: './public/assets/models/facilities/cold_storage_dc_interior.glb',
    mccInterior: './public/assets/models/facilities/mcc_interior.glb',
    mppInterior: './public/assets/models/facilities/mpp_interior.glb',
})) {
    const interior = ASSETS.models.facilities[id];
    assert.equal(interior.visual, expectedVisual, `${id} must use its one complete visual asset`);
    assert(Object.keys(interior).every((key) => !/^lod\d$/i.test(key)), `${id} must not expose interior LOD variants`);
}
assert.deepEqual(
    Object.keys(SCENES),
    ['ORIGINAL_MAIN_MAP', 'OPTIMIZED_MAIN_MAP', 'GCC_MAIN_MAP'],
    'the runtime scenes must include both farm variants and the GCC map',
);
assert.deepEqual(
    Object.keys(SCENE_OPTIONS),
    ['Optimized Main Map', 'GCC / Ghee Main Map'],
    'the standard scene dropdown must expose the optimized farm and GCC maps',
);
assert.deepEqual(
    Object.keys(EXPERIMENTAL_SCENE_OPTIONS),
    ['Original Main Map (Archived)'],
    'the archived original map must be isolated behind the experimental-map toggle',
);
assert.equal(
    ASSETS.models.environments.originalMainMap,
    './assets/archive/not-in-game/scenes/original-main-map.glb',
    'the original farm export must load from the archive when experimental maps are enabled',
);
assert.equal(
    ASSETS.models.environments.optimizedMainMap,
    './public/assets/models/environments/optimized-main-map.glb',
    'the optimized farm export must use its independent environment asset',
);
assert.deepEqual(
    FARM_MAIN_SCENES,
    [SCENES.ORIGINAL_MAIN_MAP, SCENES.OPTIMIZED_MAIN_MAP],
    'both farm exports must share the farm gameplay contract',
);
assert(isFarmMainScene(SCENES.ORIGINAL_MAIN_MAP), 'the original map must be classified as a farm scene');
assert(isFarmMainScene(SCENES.OPTIMIZED_MAIN_MAP), 'the optimized map must be classified as a farm scene');
assert(!isFarmMainScene(SCENES.GCC_MAIN_MAP), 'the GCC map must retain its separate gameplay contract');
for (const sceneId of Object.values(SCENES)) {
    assert(usesTerrainGroundTexture(sceneId), `${sceneId} must receive the shared terrain ground texture`);
}
assert.equal(DEFAULT_SCENE, SCENES.OPTIMIZED_MAIN_MAP, 'Optimized Main Map must be the default scene');

const optimizedMapPath = 'public/assets/models/environments/optimized-main-map.glb';
const optimizedMapBuffer = fs.readFileSync(optimizedMapPath);
const optimizedMapJsonLength = optimizedMapBuffer.readUInt32LE(12);
const optimizedMapGltf = JSON.parse(
    optimizedMapBuffer.subarray(20, 20 + optimizedMapJsonLength).toString('utf8'),
);
const optimizedMapNodes = new Set((optimizedMapGltf.nodes ?? []).map((node) => node.name));
for (const name of [
    'MountainRiver_Runtime',
    'COLD_STATIC_SITE_01_COLD_MAT_ConcreteYard',
    'MCC_STATIC_SITE_05_MCC_MAT_WashableYard',
    'MPP_STATIC_SITE_05_MPP_MAT_YardConcrete',
]) {
    assert(optimizedMapNodes.has(name), `optimized main map is missing gameplay marker ${name}`);
}
assert((optimizedMapGltf.meshes ?? []).length > 0, 'optimized main map must contain renderable meshes');

const dispatchVehiclePath = 'public/assets/models/facilities/mpp_exterior_vehicles.glb';
const dispatchVehicleBuffer = fs.readFileSync(dispatchVehiclePath);
const dispatchVehicleJsonLength = dispatchVehicleBuffer.readUInt32LE(12);
const dispatchVehicleGltf = JSON.parse(
    dispatchVehicleBuffer.subarray(20, 20 + dispatchVehicleJsonLength).toString('utf8'),
);
const dispatchVehicleNodes = new Set((dispatchVehicleGltf.nodes ?? []).map((node) => node.name));
assert(
    dispatchVehicleNodes.has('MPP_TANKER_01'),
    'the shared MPP vehicle asset must expose MPP_TANKER_01 for MCC dispatch',
);

const mccExteriorCorePath = 'public/assets/models/facilities/mcc_exterior_industrial_core.glb';
const mccExteriorCoreBuffer = fs.readFileSync(mccExteriorCorePath);
const mccExteriorCoreJsonLength = mccExteriorCoreBuffer.readUInt32LE(12);
const mccExteriorCoreGltf = JSON.parse(
    mccExteriorCoreBuffer.subarray(20, 20 + mccExteriorCoreJsonLength).toString('utf8'),
);
const legacyTankerNodeIndex = (mccExteriorCoreGltf.nodes ?? [])
    .findIndex((node) => node.name === 'MCC_TANKER_RUNTIME_ROOT');
const hasRenderableDescendant = (nodeIndex) => {
    const node = mccExteriorCoreGltf.nodes?.[nodeIndex];
    return Boolean(node && (
        node.mesh != null ||
        (node.children ?? []).some(hasRenderableDescendant)
    ));
};
assert(
    legacyTankerNodeIndex < 0 || !hasRenderableDescendant(legacyTankerNodeIndex),
    'the redundant tanker root in the MCC exterior core must remain mesh-free',
);

const assetPath = 'public/assets/models/characters/mcc_npcs.glb';
const buffer = fs.readFileSync(assetPath);
const jsonLength = buffer.readUInt32LE(12);
const gltf = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
const nodeNames = new Set((gltf.nodes ?? []).map((node) => node.name));
const requiredNodes = [
    'MCC_FARMER_MALE__ROOT',
    'MCC_FARMER_FEMALE__ROOT',
    'MCC_TECHNICIAN_1__ROOT',
    'MCC_TECHNICIAN_2__ROOT',
    'MCC_SUPERVISOR__ROOT',
    'MCC_PROP_MILK_CAN__ROOT',
    'MCC_PROP_CAN_TROLLEY__ROOT',
    'MCC_PROP_BEAKER__ROOT',
    'MCC_PROP_TASTING_SPOON__ROOT',
    'MCC_PROP_SAMPLE_TRAY__ROOT',
    'MCC_PROP_SUPERVISOR_CHAIR__ROOT',
];
for (const name of requiredNodes) assert(nodeNames.has(name), `MCC asset is missing ${name}`);
const triangles = (gltf.meshes ?? []).reduce((sum, mesh) => sum + mesh.primitives.reduce((meshSum, primitive) => {
    const count = primitive.indices == null
        ? gltf.accessors[primitive.attributes.POSITION].count
        : gltf.accessors[primitive.indices].count;
    return meshSum + count / 3;
}, 0), 0);
assert(triangles < 45_000, `MCC NPC asset exceeds its 45k triangle budget: ${triangles}`);
assert(buffer.byteLength < 2_000_000, `MCC NPC asset exceeds its 2 MB budget: ${buffer.byteLength}`);

const workstationPath = 'public/assets/models/props/mcc_testing_workstation_v2.glb';
const workstationBuffer = fs.readFileSync(workstationPath);
const workstationJsonLength = workstationBuffer.readUInt32LE(12);
const workstationGltf = JSON.parse(workstationBuffer.subarray(20, 20 + workstationJsonLength).toString('utf8'));
const workstationNodes = new Set((workstationGltf.nodes ?? []).map((node) => node.name));
for (const name of [
    'MCC_PROP_SAMPLING_DOCK_V2__ROOT',
    'MCC_PROP_INSPECTION_STATION_V2__ROOT',
    'MCC_PROP_SAMPLE_RACK_V2__ROOT',
    'MCC_PROP_MILK_ANALYZER_V2__ROOT',
    'MCC_PROP_RINSE_WASTE_STATION_V2__ROOT',
    'MCC_PROP_SAMPLE_CUP_V2__ROOT',
    'MCC_ANALYZER_V2_SAMPLE_DOCK',
    'MCC_SAMPLE_RACK_V2_DOCK_INCOMING',
    'MCC_SAMPLE_RACK_V2_DOCK_TESTED',
]) assert(workstationNodes.has(name), `MCC workstation asset is missing ${name}`);

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();

const failures = [];
let browser;
try {
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded', timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { GLTFLoader } = await import('https://unpkg.com/three@0.160.0/examples/jsm/loaders/GLTFLoader.js');
        const { MCCProcessDirector } = await import('/src/systems/gameplay/mcc-process.js');
        const { MCCDispatchDirector } = await import('/src/systems/gameplay/mcc-dispatch.js');
        const { resolveCircleMovementXZ } = await import('/src/core/dynamic-obstacles.js');

        const messages = [];
        const hud = () => ({
            show: (title, detail) => messages.push([title, detail]),
            hide: () => {},
            dispose: () => {},
        });
        const root = new THREE.Group();
        const process = new MCCProcessDirector({
            root,
            loader: new GLTFLoader(),
            assetUrl: '/public/assets/models/characters/mcc_npcs.glb',
            workstationAssetUrl: '/public/assets/models/props/mcc_testing_workstation_v2.glb',
            random: () => 0.5,
            hud: hud(),
            timeScale: 20,
        });
        await process.init();
        const farPlayer = new THREE.Vector3(1000, 1, 1000);
        const angleError = (actor, target) => {
            const heading = Math.atan2(
                target.x - actor.root.position.x,
                target.z - actor.root.position.z,
            );
            return Math.abs(Math.atan2(
                Math.sin(actor.root.rotation.y - heading),
                Math.cos(actor.root.rotation.y - heading),
            ));
        };
        const pathValidation = {
            technician2MaxX: -Infinity,
            technician1FacingSamples: 0,
            technician1MaxFacingError: 0,
            technician2FacingSamples: 0,
            technician2MaxFacingError: 0,
        };
        const intermediateDumpLevels = new Set();
        const completedCycleLevels = [];
        let recordedCycles = 0;
        for (let frame = 0; frame < 5000 && process.completedCycles < 6; frame += 1) {
            process.update(1 / 60, farPlayer);
            if (process.dumpMilkLevel > 0 && process.dumpMilkLevel < 1) {
                intermediateDumpLevels.add(Math.round(process.dumpMilkLevel * 1000));
            }
            const technician1 = process.actors.get('technician1');
            const technician2 = process.actors.get('technician2');
            pathValidation.technician2MaxX = Math.max(
                pathValidation.technician2MaxX,
                technician2.root.position.x,
            );
            if (
                ['inspect', 'smell', 'temperature'].includes(technician1.action)
                && technician1.actionProgress > 0.35
            ) {
                pathValidation.technician1FacingSamples += 1;
                pathValidation.technician1MaxFacingError = Math.max(
                    pathValidation.technician1MaxFacingError,
                    angleError(technician1, new THREE.Vector3(4.72, 1.87, -0.18)),
                );
            }
            if (
                ['place', 'operate', 'analyze', 'record', 'pick'].includes(technician2.action)
                && technician2.root.position.x > 7
                && technician2.root.position.z < -1.4
                && technician2.actionProgress > 0.35
            ) {
                pathValidation.technician2FacingSamples += 1;
                pathValidation.technician2MaxFacingError = Math.max(
                    pathValidation.technician2MaxFacingError,
                    angleError(technician2, new THREE.Vector3(8.2, 1.87, -1.82)),
                );
            }
            if (process.completedCycles > recordedCycles) {
                recordedCycles = process.completedCycles;
                completedCycleLevels.push(Number(process.dumpMilkLevel.toFixed(3)));
            }
        }
        pathValidation.dumpMilkIntermediateSteps = intermediateDumpLevels.size;
        pathValidation.completedCycleLevels = completedCycleLevels;
        const processState = process.getDebugState();

        const previous = { x: -2, y: 0, z: 0 };
        const current = { x: 2, y: 0, z: 0 };
        const collision = resolveCircleMovementXZ(
            current,
            previous,
            [{ x: 0, z: 0, radius: 0.5 }],
            0.4,
        );

        const environment = new THREE.Group();
        const dispatch = new MCCDispatchDirector({
            getEnvironmentRoot: () => environment,
            loader: new GLTFLoader(),
            vehicleAssetUrl: '/public/assets/models/facilities/mpp_exterior_vehicles.glb',
            hud: hud(),
            timeScale: 20,
        });
        await dispatch.arm();
        const dispatchVehicle = environment.getObjectByName('MCC_DISPATCH_VEHICLE_RUNTIME');
        const dispatchVehicleMesh = dispatchVehicle?.getObjectByName('MPP_TANKER_01_MESH');
        const approach = new THREE.Vector3(32.94, 1, -97.11);
        dispatch.update(1 / 60, approach);
        dispatch.update(1 / 60, approach);
        const parkedState = dispatch.getDebugState();
        const departurePlayerPosition = approach.clone();
        for (let frame = 0; frame < 5000 && dispatch.state !== 'arrived'; frame += 1) {
            dispatch.update(1 / 60, departurePlayerPosition);
        }
        const dispatchState = dispatch.getDebugState();
        const processObstacleCount = processState.dynamicObstacleCount;
        process.dispose();
        dispatch.dispose();

        return {
            processState,
            pathValidation,
            processObstacleCount,
            collision: { hit: collision, x: current.x, clearance: Math.hypot(current.x, current.z) },
            parkedState,
            dispatchState,
            dispatchVehicleLoaded: Boolean(dispatchVehicle),
            dispatchVehicleMeshLoaded: Boolean(dispatchVehicleMesh),
            messageCount: messages.length,
        };
    });

    assert.equal(result.processState.completedCycles, 6, 'six MCC batches should fill the 12-can tank without resetting');
    assert.equal(result.processState.counterTopY, 1.87, 'sample props should rest on the fallback counter surface');
    assert.equal(result.processState.workstationInstalled, true, 'the modular MCC workstation should be installed');
    assert.equal(result.processState.analyzerState, 'passed', 'the authored analyzer should finish with its PASS indicator active');
    assert(
        result.pathValidation.technician2MaxX <= 7.151,
        `Technician 2 left the inside L-counter lane: x=${result.pathValidation.technician2MaxX}`,
    );
    assert(result.pathValidation.technician1FacingSamples > 0, 'Technician 1 test-facing orientation was not exercised');
    assert(
        result.pathValidation.technician1MaxFacingError < 0.08,
        `Technician 1 faced away from the inspection table by ${result.pathValidation.technician1MaxFacingError} radians`,
    );
    assert(result.pathValidation.technician2FacingSamples > 0, 'Technician 2 analyzer-facing orientation was not exercised');
    assert(
        result.pathValidation.technician2MaxFacingError < 0.08,
        `Technician 2 faced away from the analyzer by ${result.pathValidation.technician2MaxFacingError} radians`,
    );
    assert.equal(result.processState.dumpMilkLevel, 1, 'all approved cans should visibly fill the dump tank to the batch level');
    assert(result.processState.dumpMilkY > 2.19, `dump-tank milk surface did not rise near the visible rim: ${result.processState.dumpMilkY}`);
    assert.equal(result.processState.dumpMilkVisible, true, 'the filled tank must retain both its milk surface and volume');
    assert.equal(result.processState.dumpMilkIntegratedVolume, true, 'milk must be one closed 3D volume with an integrated top face');
    assert(result.processState.dumpMilkVolumeHeight > 0.99, `the filled milk volume is too shallow: ${result.processState.dumpMilkVolumeHeight}`);
    assert.deepEqual(result.processState.dumpMilkFootprint, [5.03, 3.09], 'the milk surface must fit the measured tank opening');
    assert.deepEqual(result.processState.dumpMilkBottomFootprint, [3.59, 2.1], 'the milk volume must taper to the dump-tank floor');
    assert.equal(result.processState.dumpMilkCapacityCans, 12, 'the tank fill threshold should represent twelve milk cans');
    assert.equal(result.processState.dumpMilkRippleCount, 3, 'the pour should provide three animated surface ripples');
    assert(
        result.pathValidation.dumpMilkIntermediateSteps >= 4,
        `dump-tank fill did not progress through enough visible steps: ${result.pathValidation.dumpMilkIntermediateSteps}`,
    );
    assert.deepEqual(
        result.pathValidation.completedCycleLevels,
        [0.167, 0.333, 0.5, 0.667, 0.833, 1],
        'milk must accumulate across farmers until the tank reaches its capped threshold',
    );
    assert.deepEqual(result.processState.lastCompletedBatch, {
        cycle: 6,
        farmerGender: 'female',
        containerCount: 2,
        sensoryPassed: true,
        analyzerPassed: true,
        approved: true,
    });
    assert(result.processObstacleCount >= 4, 'staff, supervisor, and chair should expose dynamic blockers');
    assert.equal(result.collision.hit, true, 'swept player collision should detect an NPC blocker');
    assert(result.collision.x < -0.89, `swept collision tunneled through the blocker: ${result.collision.x}`);
    assert(result.collision.clearance >= 0.9, `collision clearance is too small: ${result.collision.clearance}`);
    assert.equal(result.dispatchVehicleLoaded, true, 'MCC dispatch must add a runtime vehicle to the environment');
    assert.equal(result.dispatchVehicleMeshLoaded, true, 'MCC dispatch must preserve the MPP_TANKER_01 mesh hierarchy');
    assert.equal(result.parkedState.sourceVehicleName, 'MPP_TANKER_01', 'MCC dispatch must use the requested MPP tanker');
    assert.equal(result.parkedState.loadedFromVehicleAsset, true, 'MCC dispatch must load the tanker independently from the vehicle GLB');
    assert.equal(result.parkedState.state, 'horn', 'the parked tanker should horn only after player approach');
    assert.deepEqual(result.parkedState.position, [24.94, 0.03, -97.11], 'the tanker must already be parked on the road when MCC dispatch arms');
    assert.equal(result.parkedState.routeIndex, 1, 'departure should skip the old inside-to-road waypoint');
    assert.equal(result.dispatchState.state, 'arrived', 'the tanker should complete its route to the MPP');
    assert.equal(result.dispatchState.routeIndex, result.dispatchState.routePointCount, 'the complete dispatch route should be consumed');
    assert(
        result.dispatchState.distanceToPlayer > 100,
        'the tanker should finish autonomously even when the player remains at the MCC departure point',
    );
    assert(result.messageCount >= 10, 'the process should publish useful player-facing status changes');

    console.log(JSON.stringify({
        asset: { bytes: buffer.byteLength, triangles, nodes: gltf.nodes.length },
        process: result.processState.lastCompletedBatch,
        pathValidation: result.pathValidation,
        blockers: result.processObstacleCount,
        collision: result.collision,
        dispatch: result.dispatchState,
    }, null, 2));
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

assert.equal(failures.length, 0, `\n- ${failures.join('\n- ')}\n`);
console.log('MCC process tests passed.');
