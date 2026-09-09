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
    SCENE_SPAWNS,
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
    ['Milk Processing', 'Ghee Processing'],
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
assert([SCENES.OPTIMIZED_MAIN_MAP, SCENES.GCC_MAIN_MAP].includes(DEFAULT_SCENE),
    'Either supported gameplay map may be the default scene');
assert.deepEqual(SCENE_SPAWNS[SCENES.OPTIMIZED_MAIN_MAP].lookAtPosition, [22.8, 1.0, -117.6],
    'the optimized main map should use a coordinate-based MCC gate target');
assert.deepEqual(SCENE_SPAWNS[SCENES.GCC_MAIN_MAP], {
    position: [46.1, 1.1, -91.1],
    lookAtPosition: [16.46695, 1.57, -120.47045],
}, 'the Ghee map should use the resolved MCC gate coordinate for spawn facing');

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
assert(
    dispatchVehicleNodes.has('MPP_DELIVERY_TRUCK_01'),
    'the shared vehicle asset must expose a distinct closed delivery truck for GPP distribution',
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
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded', timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { createGltfLoader } = await import('/src/core/gltf-loader.js');
        const { MCCProcessDirector } = await import('/src/systems/gameplay/mcc-process.js');
        const { MCCDispatchDirector } = await import('/src/systems/gameplay/mcc-dispatch.js');
        const { resolveCircleMovementXZ } = await import('/src/core/dynamic-obstacles.js');

        const messages = [];
        const indicatorEvents = [];
        const indicatorState = new Map();
        const statusIndicators = {
            set: (id, state) => {
                indicatorState.set(id, { ...(indicatorState.get(id) ?? {}), ...state });
                indicatorEvents.push({ id, ...state });
            },
            hide: (id) => {
                const previous = indicatorState.get(id) ?? {};
                indicatorState.set(id, { ...previous, visible: false });
                indicatorEvents.push({ id, visible: false });
            },
            remove: (id) => indicatorState.delete(id),
        };
        const hud = () => ({
            show: (title, detail) => messages.push([title, detail]),
            hide: () => {},
            dispose: () => {},
        });
        const root = new THREE.Group();
        const process = new MCCProcessDirector({
            root,
            loader: createGltfLoader(),
            assetUrl: '/public/assets/models/characters/mcc_npcs.glb',
            workstationAssetUrl: '/public/assets/models/props/mcc_testing_workstation_v2.glb',
            random: () => 0.5,
            hud: hud(),
            timeScale: 20,
            statusIndicators,
        });
        await process.init();
        const processStarted = process.startCycle();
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
            tasteActionSamples: 0,
            technician2FacingSamples: 0,
            technician2MaxFacingError: 0,
        };
        const intermediateDumpLevels = new Set();
        const completedCycleLevels = [];
        const farmerBatchLevels = [];
        let recordedCycles = 0;
        let recordedFarmerBatches = 0;
        let maximumDumpLevel = 0;
        let processFrames = 0;
        for (; processFrames < 5000 && process.completedCycles < 1; processFrames += 1) {
            process.update(1 / 60, farPlayer);
            maximumDumpLevel = Math.max(maximumDumpLevel, process.dumpMilkLevel);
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
                ['inspect', 'taste', 'smell', 'temperature'].includes(technician1.action)
                && technician1.actionProgress > 0.35
            ) {
                pathValidation.technician1FacingSamples += 1;
                if (technician1.action === 'taste') pathValidation.tasteActionSamples += 1;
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
            if (process.completedFarmerBatches > recordedFarmerBatches) {
                recordedFarmerBatches = process.completedFarmerBatches;
                farmerBatchLevels.push(Number(process.collectionTankLevel.toFixed(3)));
            }
        }
        pathValidation.dumpMilkIntermediateSteps = intermediateDumpLevels.size;
        pathValidation.completedCycleLevels = completedCycleLevels;
        pathValidation.maximumDumpLevel = Number(maximumDumpLevel.toFixed(3));
        pathValidation.farmerBatchLevels = farmerBatchLevels;
        const processState = process.getDebugState();
        const indicatorStateAtDispatch = Object.fromEntries([...indicatorState].map(([id, state]) => [id, {
            visible: state.visible,
            kind: state.kind,
            title: state.title,
            lines: state.lines,
            stages: state.stages,
            progress: state.progress,
        }]));
        for (let frame = 0; frame < 300; frame += 1) process.update(1 / 60, farPlayer);
        const continuedProcessState = process.getDebugState();

        const previous = { x: -2, y: 0, z: 0 };
        const current = { x: 2, y: 0, z: 0 };
        const collision = resolveCircleMovementXZ(
            current,
            previous,
            [{ x: 0, z: 0, radius: 0.5 }],
            0.4,
        );

        const environment = new THREE.Group();
        const roadNetwork = {
            opts: { width: 10.5, lanes: 2, bridgeH: 3.5 },
            graph: {
                nodes: [
                    [4, 24.94, -97.11],
                    [5, 5.74, -61.66],
                    [6, -33.15, -26.08],
                    [7, -87.08, -15.32],
                    [8, -159.11, -35.75],
                ].map(([id, x, z]) => ({ id, pos: new THREE.Vector3(x, 0.025, z) })),
                edges: [
                    { a: 4, b: 5, style: 'curved', bridge: false },
                    { a: 5, b: 6, style: 'curved', bridge: false },
                    { a: 6, b: 7, style: 'curved', bridge: false },
                    { a: 7, b: 8, style: 'curved', bridge: false },
                ],
            },
        };
        const dispatch = new MCCDispatchDirector({
            getEnvironmentRoot: () => environment,
            getRoadNetwork: () => roadNetwork,
            loader: createGltfLoader(),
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
        const departureStarted = dispatch.beginDeparture();
        const departurePlayerPosition = approach.clone();
        let dispatchFrames = 0;
        for (; dispatchFrames < 5000 && dispatch.state !== 'arrived'; dispatchFrames += 1) {
            dispatch.update(1 / 60, departurePlayerPosition);
        }
        const dispatchState = dispatch.getDebugState();
        const processObstacleCount = processState.dynamicObstacleCount;
        process.dispose();
        dispatch.dispose();

        return {
            processState,
            processStarted,
            processScriptSeconds: Number((processFrames / 3).toFixed(1)),
            pathValidation,
            processObstacleCount,
            collision: { hit: collision, x: current.x, clearance: Math.hypot(current.x, current.z) },
            parkedState,
            departureStarted,
            dispatchState,
            dispatchScriptSeconds: Number((dispatchFrames / 3).toFixed(1)),
            dispatchVehicleLoaded: Boolean(dispatchVehicle),
            dispatchVehicleMeshLoaded: Boolean(dispatchVehicleMesh),
            continuedProcessState,
            indicatorStateAtDispatch,
            indicatorEvents: indicatorEvents.map(({ anchor, ...event }) => event),
            messageCount: messages.length,
        };
    });

    assert.equal(result.processStarted, true, 'the observation gate should be able to start one MCC batch');
    assert.equal(result.processState.completedCycles, 1, 'three farmer batches should produce one completed tanker dispatch');
    assert.equal(result.processState.completedFarmerBatches, 3, 'one dispatch must collect exactly three farmer batches');
    assert.equal(result.processState.currentDispatchBatchCount, 0, 'the farmer counter should reset after tanker dispatch');
    assert.equal(result.processState.farmersPerDispatch, 3, 'the collection tank should use the requested three-farmer threshold');
    assert.equal(result.processState.counterTopY, 1.87, 'sample props should rest on the fallback counter surface');
    assert.equal(result.processState.workstationInstalled, true, 'the modular MCC workstation should be installed');
    assert.equal(result.processState.analyzerState, 'passed', 'the analyzer should remain PASS until the next farmer begins');
    assert(
        result.pathValidation.technician2MaxX <= 7.151,
        `Technician 2 left the inside L-counter lane: x=${result.pathValidation.technician2MaxX}`,
    );
    assert(result.pathValidation.technician1FacingSamples > 0, 'Technician 1 test-facing orientation was not exercised');
    assert(result.pathValidation.tasteActionSamples > 0, 'the Taste checkpoint must have a real NPC animation');
    assert(
        result.pathValidation.technician1MaxFacingError < 0.08,
        `Technician 1 faced away from the inspection table by ${result.pathValidation.technician1MaxFacingError} radians`,
    );
    assert(result.pathValidation.technician2FacingSamples > 0, 'Technician 2 analyzer-facing orientation was not exercised');
    assert(
        result.pathValidation.technician2MaxFacingError < 0.08,
        `Technician 2 faced away from the analyzer by ${result.pathValidation.technician2MaxFacingError} radians`,
    );
    assert.equal(result.processState.dumpMilkLevel, 0, 'the dump tank should empty immediately after the scripted farmer finishes pouring');
    assert.equal(result.processState.dumpMilkY, 1.22, 'the emptied dump tank surface should return to its authored floor');
    assert.equal(result.processState.dumpMilkVisible, false, 'the dump-tank liquid should no longer remain after transfer');
    assert.equal(result.processState.dumpMilkIntegratedVolume, true, 'milk must be one closed 3D volume with an integrated top face');
    assert.equal(typeof result.processState.dumpTankMeasuredFromVisual, 'boolean', 'the liquid debug state should report whether visual bounds were available');
    assert(result.processState.dumpMilkFootprint[0] > result.processState.dumpMilkBottomFootprint[0], 'the milk volume must widen toward the sloped tank rim');
    assert(result.processState.dumpMilkFootprint[1] > result.processState.dumpMilkBottomFootprint[1], 'the milk volume must taper to the dump-tank floor');
    assert(result.processState.dumpTankMaxY < 1.93, `milk must stay below the lowered stainless rim: ${result.processState.dumpTankMaxY}`);
    assert.equal(result.processState.dumpMilkCapacityCans, 3, 'the scripted farmer’s three cans should reach the transfer threshold');
    assert.equal(result.processState.dumpMilkRippleCount, 3, 'the pour should provide three animated surface ripples');
    assert(
        result.pathValidation.dumpMilkIntermediateSteps >= 4,
        `dump-tank fill did not progress through enough visible steps: ${result.pathValidation.dumpMilkIntermediateSteps}`,
    );
    assert(
        result.pathValidation.maximumDumpLevel <= 0.334,
        `one farmer must not fill the dump tank: ${result.pathValidation.maximumDumpLevel}`,
    );
    assert.deepEqual(
        result.pathValidation.farmerBatchLevels,
        [0.333, 0.667, 0],
        'the collection tank should accumulate two partial farmer loads and dispatch only after the third',
    );
    assert.deepEqual(
        result.pathValidation.completedCycleLevels,
        [0],
        'the three-batch dispatch should complete only after the dump-to-silo transfer has drained the tank',
    );
    assert.equal(result.processState.collectionTankLevel, 0, 'the dispatch motor should drain the collection tank to the exterior tanker');
    assert.equal(result.processState.collectionGaugeMounted, true, 'the collection tank should carry an illuminated level gauge');
    assert.equal(result.processState.collectionTransferComplete, true, 'the chilled dump-to-collection transfer should complete');
    assert.equal(result.processState.outboundTransferComplete, true, 'MCC completion should require outbound tanker transfer');
    assert.equal(result.processState.transferStage, 'outbound-complete');
    assert.deepEqual(result.processState.lastCompletedBatch, {
        cycle: 3,
        dispatchBatch: 3,
        farmerGender: 'male',
        containerCount: 3,
        sensoryPassed: true,
        analyzerPassed: true,
        approved: true,
        collectionTransferComplete: true,
        outboundTransferred: true,
    });
    assert.deepEqual(result.processState.lastCompletedDispatch, {
        dispatch: 1,
        farmerBatches: 3,
        outboundTransferred: true,
    });
    assert.equal(result.processState.oneShot, false, 'the MCC farmer flow should continue after dispatch');
    assert(result.continuedProcessState.cycle > 3, 'the next farmer should enter automatically after the first dispatch');
    assert.equal(result.continuedProcessState.analyzerState !== 'passed' || result.continuedProcessState.tests.approved, true, 'PASS must clear when the next farmer begins testing');
    assert.equal(result.indicatorStateAtDispatch['mcc-analyzer-quality']?.visible, true, 'the nearby analyzer PASS pill should remain visible until the next farmer');
    const farmerTestingEvents = result.indicatorEvents.filter((event) => event.id === 'mcc-farmer-testing');
    assert(farmerTestingEvents.some((event) => event.kind === 'checkpoint-progress'),
        'farmer testing should use the checkpoint progress presentation');
    assert(farmerTestingEvents.some((event) => event.progress > 0 && event.progress < 1),
        'the unlabeled overall testing bar should advance between checkpoints');
    assert(farmerTestingEvents.some((event) =>
        event.stages?.map((stage) => stage.label).join('|') === 'Appearance|Taste|Smell|Temperature'),
    'the active reception phase should expose its detailed checkpoints');
    assert(farmerTestingEvents.every((event) => !event.stages?.some((stage) =>
        ['Sample', 'Reception', 'Analyzer', 'Approval'].includes(stage.label))),
    'major testing stage names must remain hidden');
    // Staff no longer expose dynamic blockers — NPCs and the player pass
    // freely through one another. Only props (the supervisor's chair here)
    // still block the player.
    assert(result.processObstacleCount >= 1, 'the supervisor chair should still expose a dynamic blocker');
    assert.equal(result.collision.hit, true, 'swept player collision should detect an NPC blocker');
    assert(result.collision.x < -0.89, `swept collision tunneled through the blocker: ${result.collision.x}`);
    assert(result.collision.clearance >= 0.9, `collision clearance is too small: ${result.collision.clearance}`);
    assert.equal(result.dispatchVehicleLoaded, true, 'MCC dispatch must add a runtime vehicle to the environment');
    assert.equal(result.dispatchVehicleMeshLoaded, true, 'MCC dispatch must preserve the MPP_TANKER_01 mesh hierarchy');
    assert.equal(result.parkedState.sourceVehicleName, 'MPP_TANKER_01', 'MCC dispatch must use the requested MPP tanker');
    assert.equal(result.parkedState.loadedFromVehicleAsset, true, 'MCC dispatch must load the tanker independently from the vehicle GLB');
    assert.equal(result.parkedState.state, 'waiting-player', 'proximity alone must not dispatch the parked tanker');
    assert.equal(result.departureStarted, true, 'the explicit journey handoff should dispatch the parked tanker');
    assert.equal(result.parkedState.curvedLaneRoute, true, 'the tanker should use dense curved road samples');
    assert.equal(result.parkedState.laneOffset, 2.625, 'the tanker should be centred in one left-hand lane');
    assert.equal(result.parkedState.temperatureControlled, true, 'the MCC tanker should be marked as temperature controlled');
    assert(result.parkedState.routePointCount > 20, 'the tanker route should not be a handful of straight node-to-node segments');
    assert.equal(result.parkedState.routeIndex, 1, 'departure should skip the old inside-to-road waypoint');
    assert.equal(result.dispatchState.state, 'arrived', 'the tanker should complete its route to the MPP');
    assert.equal(result.dispatchState.parkingComplete, true, 'arrival should include the final MPP parking maneuver');
    assert.deepEqual(result.dispatchState.parkingBay, [-151.7, 0.05, 8.5], 'the route should finish in the screenshot-derived MPP wall bay');
    assert.equal(result.dispatchState.routeIndex, result.dispatchState.routePointCount, 'the complete dispatch route should be consumed');
    assert(
        result.dispatchState.distanceToPlayer > 100,
        'the tanker should finish autonomously even when the player remains at the MCC departure point',
    );
    assert(result.messageCount >= 10, 'the process should publish useful player-facing status changes');

    console.log(JSON.stringify({
        asset: { bytes: buffer.byteLength, triangles, nodes: gltf.nodes.length },
        process: result.processState.lastCompletedBatch,
        processScriptSeconds: result.processScriptSeconds,
        pathValidation: result.pathValidation,
        blockers: result.processObstacleCount,
        collision: result.collision,
        dispatch: result.dispatchState,
        dispatchScriptSeconds: result.dispatchScriptSeconds,
    }, null, 2));
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

assert.equal(failures.length, 0, `\n- ${failures.join('\n- ')}\n`);
console.log('MCC process tests passed.');
