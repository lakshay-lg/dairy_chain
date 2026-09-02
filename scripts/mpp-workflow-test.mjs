import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

function readGlbJson(path) {
    const bytes = fs.readFileSync(path);
    const jsonLength = bytes.readUInt32LE(12);
    return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
}

const interiorGltf = readGlbJson('public/assets/models/facilities/mpp_interior.glb');
const interiorNames = new Set((interiorGltf.nodes ?? []).map((node) => node.name));
for (const name of [
    'MPP_MOTOR_A_RAW_RECEIVING',
    'MPP_STATIC_LAB',
    'MPP_PACKAGING_INSPECTION_BELT',
    'MPP_POUCH_PACKER_B',
    'MPP_POUCH_PACKER_B_CONVEYOR_BELT',
    'MPP_CRATE_LOADING',
    'MPP_COLD_LOADS_V2_FOR_WORKER.003',
    'MPP_COLD_RACK_V2_ROW_01',
    'MPP_COLD_RACK_V2_ROW_05',
    'DC_LOGISTICS_CHAIR_ARM_PAD_01',
    'DC_LOGISTICS_CHAIR_ARM_PAD_01.001',
    'DC_LOGISTICS_CHAIR_ARM_PAD_01.002',
    'DC_LOGISTICS_COMPUTER_KEYBOARD',
    'IOT_PANEL_STATIC',
    'IOT_PANEL_STATIC.001',
    'IOT_PANEL_STATIC.002',
    'IOT_PANEL_STATIC.003',
]) assert(interiorNames.has(name), `MPP interior is missing authored workflow anchor ${name}`);

const packageTexturePath = 'public/assets/textures/mpp-packaging/cow-milk-package.png';
assert(fs.existsSync(packageTexturePath), 'the replaceable MPP package-label PNG should exist');
const packagePng = fs.readFileSync(packageTexturePath);
assert.equal(packagePng.subarray(1, 4).toString('ascii'), 'PNG', 'the MPP package label should be a PNG image');

const exteriorGltf = readGlbJson('public/assets/models/facilities/mpp_exterior_core.glb');
const exteriorNames = new Set((exteriorGltf.nodes ?? []).map((node) => node.name));
for (const name of ['MPP_GATE_ENTRY_TRIGGER', 'MPP_EXTERIOR_RETURN_MAIN']) {
    assert(exteriorNames.has(name), `MPP exterior core is missing ${name}`);
}

const externalBaseUrl = process.env.MPP_TEST_BASE_URL?.replace(/\/$/, '') ?? null;
const server = externalBaseUrl ? null : createStaticServer(process.cwd());
if (server) {
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
}
const baseUrl = externalBaseUrl ?? `http://127.0.0.1:${server.address().port}`;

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
    await page.goto(`${baseUrl}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const {
            MPPDispatchDirector,
            MPPExteriorWorkflowDirector,
            MPPInteriorWorkflowDirector,
            MPP_TO_DC_TRUCK_NAME,
        } = await import('/src/systems/gameplay/mpp-workflow.js');
        const { DCExteriorWorkflowDirector } = await import('/src/systems/gameplay/dc-workflow.js');

        const hud = () => ({ show: () => {}, hide: () => {}, dispose: () => {} });
        const characterProfiles = {};
        const characterFactory = ({ name, profile }) => {
            characterProfiles[name] = profile;
            const group = new THREE.Group();
            group.name = `${name}_TEST_DOUBLE`;
            return {
                group,
                whenReady: async () => {},
                setAnimation: () => true,
                update: () => {},
                dispose: () => group.removeFromParent(),
            };
        };
        const namedGroup = (name, position = [0, 0, 0]) => {
            const group = new THREE.Group();
            group.name = name;
            group.position.fromArray(position);
            return group;
        };

        const exteriorRoot = new THREE.Group();
        const mppGate = namedGroup('MPP_GATE_ENTRY_TRIGGER', [0, 0, 0]);
        const mppReturn = namedGroup('MPP_EXTERIOR_RETURN_MAIN', [0, 0, 4]);
        const dispatchVehicle = namedGroup('MCC_DISPATCH_VEHICLE_RUNTIME', [4, 0, 0]);
        const authoredVehicleRoot = namedGroup('MPP_RUNTIME_VEHICLES');
        const authoredTanker = namedGroup('MPP_TANKER_01');
        authoredVehicleRoot.add(authoredTanker);
        let authoredVehicleTraverseCount = 0;
        const authoredVehicleTraverse = authoredVehicleRoot.traverse;
        authoredVehicleRoot.traverse = function traverseOnceLoaded(callback) {
            authoredVehicleTraverseCount += 1;
            return authoredVehicleTraverse.call(this, callback);
        };
        exteriorRoot.add(mppGate, mppReturn, dispatchVehicle, authoredVehicleRoot);
        const exterior = new MPPExteriorWorkflowDirector({
            root: exteriorRoot,
            hud: hud(),
            timeScale: 60,
            characterFactory,
            getMccDispatchState: () => ({ state: 'arrived' }),
            getMccDispatchVehicle: () => dispatchVehicle,
            getAuthoredVehicleRoot: () => authoredVehicleRoot,
        });
        await exterior.install();
        exterior.startSampling(dispatchVehicle);
        for (let frame = 0; frame < 400 && !exterior.sampleCollected; frame += 1) {
            exterior.update(1 / 60, new THREE.Vector3(4, 0, 0));
        }
        const exteriorState = exterior.getDebugState();
        const authoredTankerVisible = authoredTanker.visible;
        exterior.dispose();

        const interiorRoot = new THREE.Group();
        const routeObstacle = new THREE.Mesh(
            new THREE.BoxGeometry(5, 3, 5),
            new THREE.MeshBasicMaterial(),
        );
        routeObstacle.name = 'MPP_TEST_ROUTE_OBSTACLE';
        routeObstacle.position.set(75, 1.5, 12);
        interiorRoot.add(routeObstacle);
        const interior = new MPPInteriorWorkflowDirector({
            root: interiorRoot,
            hud: hud(),
            timeScale: 60,
            characterFactory,
            sampleReady: true,
        });
        await interior.init();
        interior.startLabApproval();
        let packagingStarted = false;
        let intakeCompleteFrames = null;
        let bulkStartedFrames = null;
        let interiorFrames = 0;
        for (; interiorFrames < 8_000 && !interior.packagingComplete; interiorFrames += 1) {
            interior.update(1 / 60, new THREE.Vector3(1000, 0, 1000));
            if (!packagingStarted && interior.supervisorCycleComplete) {
                intakeCompleteFrames = interiorFrames;
                packagingStarted = interior.startPackaging();
            }
            if (bulkStartedFrames == null && interior.bulkPackagingActive) bulkStartedFrames = interiorFrames;
        }
        const packagingFrames = interiorFrames;
        for (; interiorFrames < 8_000 && interior.completedCrates < 10; interiorFrames += 1) {
            interior.update(1 / 60, new THREE.Vector3(1000, 0, 1000));
        }
        const interiorState = interior.getDebugState();
        const coldCratePositions = interior.crates.map((crate) => crate.position.toArray());
        interior.dispose();

        const actualLoader = new GLTFLoader();
        const [actualCore, actualVisual] = await Promise.all([
            actualLoader.loadAsync('/public/assets/models/facilities/mpp_interior_core.glb'),
            actualLoader.loadAsync('/public/assets/models/facilities/mpp_interior.glb'),
        ]);
        const actualInteriorRoot = new THREE.Group();
        actualInteriorRoot.add(actualCore.scene, actualVisual.scene);
        const actualInterior = new MPPInteriorWorkflowDirector({
            root: actualInteriorRoot,
            hud: hud(),
            timeScale: 60,
            characterFactory,
            sampleReady: true,
        });
        await actualInterior.init();
        actualInterior.startLabApproval();
        let actualPackagingStarted = false;
        let actualInteriorFrames = 0;
        for (; actualInteriorFrames < 8_000 && !actualInterior.packagingComplete; actualInteriorFrames += 1) {
            actualInterior.update(1 / 60, new THREE.Vector3(1000, 0, 1000));
            if (!actualPackagingStarted && actualInterior.supervisorCycleComplete) {
                actualPackagingStarted = actualInterior.startPackaging();
            }
        }
        const actualPackagingFrames = actualInteriorFrames;
        for (; actualInteriorFrames < 8_000 && actualInterior.completedCrates < 10; actualInteriorFrames += 1) {
            actualInterior.update(1 / 60, new THREE.Vector3(1000, 0, 1000));
        }
        const actualDebug = actualInterior.getDebugState();
        const actualInteriorState = {
            ready: actualDebug.ready,
            packagingComplete: actualDebug.packagingComplete,
            completedCrates: actualDebug.completedCrates,
            failedRouteCount: actualDebug.navigation.failedRouteCount,
            minimumActorClearance: actualDebug.navigation.minimumActorClearance,
            routeCount: actualDebug.navigation.routeCount,
        };
        actualInterior.dispose();

        const dcGate = namedGroup('COLD_STORAGE_GATE_ENTRY_TRIGGER', [-220, 0, -170]);
        const dcReturn = namedGroup('COLD_STORAGE_EXTERIOR_RETURN_MAIN', [-220, 0, -165]);
        exteriorRoot.add(dcGate, dcReturn);
        const propSource = new THREE.Group();
        const reeferSource = namedGroup('COLD_REEFER_TRUCK_01_RUNTIME_ROOT', [28.521, 0, -10.037]);
        propSource.add(reeferSource);
        const truckSource = namedGroup('DC_PROP_FLATBED_TRUCK__ROOT');
        for (let row = 1; row <= 3; row += 1) {
            for (let side = 1; side <= 2; side += 1) {
                truckSource.add(namedGroup(`DC_TRUCK_CRATE_SLOT_${row}_${side}`));
            }
        }
        propSource.add(truckSource);
        propSource.add(namedGroup('DC_PROP_FILLED_CRATE__ROOT'));
        propSource.add(namedGroup('DC_PROP_DELIVERY_BAG__ROOT'));
        const fakeLoader = { loadAsync: async () => ({ scene: propSource }) };
        const roadNetwork = {
            opts: { width: 10.5, lanes: 2, bridgeH: 3.5 },
            graph: {
                nodes: [
                    { id: 7, pos: new THREE.Vector3(0, 0, 0) },
                    { id: 8, pos: new THREE.Vector3(-80, 0, -55) },
                    { id: 9, pos: new THREE.Vector3(-150, 0, -115) },
                    { id: 12, pos: new THREE.Vector3(-217.44, 0.025, -169.06) },
                ],
                edges: [
                    { a: 7, b: 8 },
                    { a: 8, b: 9 },
                    { a: 9, b: 12, style: 'curved', bridge: true },
                ],
            },
        };
        const dispatch = new MPPDispatchDirector({
            getEnvironmentRoot: () => exteriorRoot,
            getRoadNetwork: () => roadNetwork,
            loader: fakeLoader,
            propAssetUrl: 'test://dc-props',
            vehicleAssetUrl: 'test://mpp-vehicles',
            hud: hud(),
            timeScale: 60,
            characterFactory,
        });
        await dispatch.arm();
        dispatch.update(1 / 60, new THREE.Vector3(0, 0, 0));
        dispatch.beginDeparture();
        let dispatchFrames = 0;
        for (; dispatchFrames < 800 && dispatch.state !== 'arrived'; dispatchFrames += 1) {
            dispatch.update(1 / 60, new THREE.Vector3(0, 0, 0));
        }
        const dispatchState = dispatch.getDebugState();
        const arrivedTruck = exteriorRoot.getObjectByName(MPP_TO_DC_TRUCK_NAME);

        const dc = new DCExteriorWorkflowDirector({
            root: exteriorRoot,
            loader: fakeLoader,
            propAssetUrl: 'test://dc-props',
            hud: hud(),
            characterFactory,
            getRoadNetwork: () => roadNetwork,
            incomingTruckName: MPP_TO_DC_TRUCK_NAME,
        });
        await dc.init();
        dc.update(1 / 60, new THREE.Vector3(1000, 0, 1000));
        const dcState = dc.getDebugState();
        const sameTruck = dc.props.truck === arrivedTruck;
        const adoptedCrates = dc.crateQueue.length;
        dc.dispose();
        dispatch.dispose();

        return {
            exteriorState,
            authoredTankerVisible,
            authoredVehicleTraverseCount,
            interiorFrames,
            packagingFrames,
            intakeCompleteFrames,
            bulkStartedFrames,
            interiorState,
            coldCratePositions,
            actualInteriorFrames,
            actualPackagingFrames,
            actualInteriorState,
            dispatchFrames,
            dispatchState,
            dcState,
            sameTruck,
            adoptedCrates,
            characterProfiles,
        };
    });

    assert.equal(result.exteriorState.sampleCollected, true, 'the outside technician should collect the tanker sample');
    assert.equal(result.exteriorState.parking, false, 'sampling should wait for the tanker to finish its curved yard parking route');
    assert.equal(result.exteriorState.dispatchVehicleCached, true, 'MPP receiving should retain the handed-off tanker reference');
    assert.equal(result.exteriorState.authoredTankersHidden, 1, 'the redundant authored tanker should be cached once');
    assert.equal(result.authoredTankerVisible, false, 'the redundant authored tanker should remain hidden');
    assert.equal(result.authoredVehicleTraverseCount, 1, 'MPP vehicle discovery must not traverse again on later frames');
    assert.deepEqual(result.exteriorState.parkingBay, [-151.7, 0.025, 8.5], 'the tanker should use the screenshot-derived wall bay');
    assert.deepEqual(result.exteriorState.marker.position, [-142.1, 1.2, -5.7], 'MPP receiving should expose the requested three-metre trigger marker');
    assert.equal(result.interiorState.labApproved, true, 'the lab should approve the intake sample');
    assert.equal(result.interiorState.pumpStarted, true, 'the raw-receiving motor should start after approval');
    assert.equal(result.interiorState.packagingComplete, true, 'all packaging cycles should complete');
    assert(result.packagingFrames < 180, `MPP production should reach its checkpoint in under three simulated minutes: ${result.packagingFrames}s`);
    assert.equal(result.interiorState.firstPackageQaComplete, true, 'NPC 4 should perform the first-package QA run once');
    assert.equal(result.interiorState.completedCrates, 10, 'ten filled crates should reach cold storage');
    assert.equal(result.interiorState.packagesProduced, 81, 'one QA pack plus 80 storage packs should be produced');
    assert.equal(result.interiorState.conveyorSpeed, 2.25, 'the packaging conveyor should use the faster production speed');
    assert.equal(result.interiorState.conveyorHeadway, 0.75, 'bulk packs should launch at a 0.75-second headway');
    assert(result.interiorState.maxConcurrentPackages >= 4, 'multiple packs should be moving through the conveyor pipeline together');
    assert.equal(result.interiorState.packagesPerCrate, 8, 'each cold-storage crate should contain eight packs');
    assert.equal(result.interiorState.targetCrates, 10, 'the packaging loop should target ten crates');
    assert.deepEqual(result.interiorState.crateFillCounts, Array(10).fill(8), 'all ten crates should visibly retain eight packs');
    assert.deepEqual(result.interiorState.staffing, {
        total: 7,
        male: 5,
        female: 2,
        roles: {
            npc1: 'male intake courier / reception computer',
            npc2: 'male reception supervisor / motor control',
            npc3: 'female laboratory assistant',
            npc4: 'male first-package QA courier',
            npc5: 'male packaging-to-crate worker',
            npc6: 'male cold-storage crate worker',
            npc7: 'female process supervisor',
        },
    }, 'MPP staffing should match the seven requested roles');
    assert.deepEqual({
        npc1: result.characterProfiles.MPP_RUNTIME_npc1IntakeCourier,
        npc2: result.characterProfiles.MPP_RUNTIME_npc2ReceptionSupervisor,
        npc3: result.characterProfiles.MPP_RUNTIME_npc3LabAssistant,
        npc4: result.characterProfiles.MPP_RUNTIME_npc4FirstPackCourier,
        npc5: result.characterProfiles.MPP_RUNTIME_npc5PackagingWorker,
        npc6: result.characterProfiles.MPP_RUNTIME_npc6ColdStorageWorker,
        npc7: result.characterProfiles.MPP_RUNTIME_npc7ProcessSupervisor,
        driver: result.characterProfiles.MPP_RUNTIME_TRANSPORT_DRIVER,
    }, {
        npc1: 'delivery',
        npc2: 'technician',
        npc3: 'factoryStaffFemale',
        npc4: 'delivery',
        npc5: 'worker',
        npc6: 'worker',
        npc7: 'supervisor',
        driver: 'delivery',
    }, 'every MPP actor should resolve to a fitted role outfit');
    assert.deepEqual(result.coldCratePositions.map(([x, y, z]) => [
        Number(x.toFixed(3)),
        Number(y.toFixed(3)),
        Number(z.toFixed(3)),
    ]), [
        [-37.25, 0.82, -12.5],
        [-32.25, 0.82, -12.5],
        [-37.25, 0.82, -6.25],
        [-32.25, 0.82, -6.25],
        [-37.25, 0.82, 0],
        [-32.25, 0.82, 0],
        [-37.25, 0.82, 6.25],
        [-32.25, 0.82, 6.25],
        [-37.25, 0.82, -18.75],
        [-32.25, 0.82, -18.75],
    ], 'filled crates should align with ten lower-shelf cold-room rack slots');
    assert.equal(result.interiorState.packageTextureUrl, '/public/assets/textures/mpp-packaging/cow-milk-package.png');
    assert(result.interiorState.navigation.triangleCount > 0, 'the interior navigator should index solid equipment');
    assert.equal(result.interiorState.navigation.failedRouteCount, 0, 'every worker route should have a collision-free solution');
    assert(result.interiorState.navigation.routes.some((route) => route.points.length > 1), 'a blocked direct path should detour around equipment');
    assert(result.interiorState.navigation.minimumActorClearance >= -0.001, 'active workers should never overlap each other');
    assert.equal(result.interiorState.navigation.playerAvoidanceEnabled, true, 'interior workers should treat the player as a dynamic obstacle');
    assert.equal(result.actualInteriorState.ready, true, 'the workflow should initialize against the authored MPP core and visual');
    assert.equal(result.actualInteriorState.packagingComplete, true, 'the authored MPP interior should complete all ten crate cycles');
    assert(result.actualPackagingFrames < 200, `authored MPP production should reach its checkpoint in under 200 simulated seconds: ${result.actualPackagingFrames}s`);
    assert.equal(result.actualInteriorState.completedCrates, 10, 'the authored MPP interior should rack ten filled crates');
    assert.equal(result.actualInteriorState.failedRouteCount, 0, 'the authored MPP geometry should provide a route for every NPC move');
    assert(result.actualInteriorState.minimumActorClearance >= -0.001, 'NPCs should not overlap in the authored MPP interior');
    assert.equal(result.dispatchState.state, 'arrived', 'the refrigerated truck should reach the DC gate');
    assert.equal(result.dispatchState.roadConstrained, true, 'the reefer should use the road graph');
    assert.equal(result.dispatchState.vehicleSourceName, 'COLD_REEFER_TRUCK_01_RUNTIME_ROOT');
    assert.equal(result.dispatchState.transportType, 'closed-refrigerated');
    assert.equal(result.dispatchState.temperatureControlled, true);
    assert.equal(result.dispatchState.parkingManeuver, 'forward-then-reverse', 'the DC approach should stage forward before reversing into the bay');
    assert.equal(result.dispatchState.parkingInsideFacility, true, 'the reefer should start in its authored MPP yard bay');
    assert.equal(result.dispatchState.curvedLaneRoute, true, 'the reefer should follow dense curved samples');
    assert.equal(result.dispatchState.laneOffset, 2.625, 'the reefer should remain in one left-hand lane');
    assert(result.dispatchState.bridgeSampleCount > 0, 'the reefer route should rise over the authored bridge');
    assert(result.dispatchState.maximumRouteElevation >= 3.5, 'the reefer should reach the bridge deck elevation');
    assert.equal(result.dispatchState.crateCount, 6, 'the reefer should carry six sealed containers');
    assert.equal(result.dispatchState.transportationWorkerCount, 1, 'the reefer should have one transport driver');
    assert.equal(result.dcState.adoptedIncomingTruck, true, 'DC should adopt the incoming MPP reefer');
    assert.equal(result.sameTruck, true, 'DC must not replace the MPP reefer with a duplicate');
    assert.equal(result.adoptedCrates, 6, 'DC should inherit all six sealed containers from the same reefer');

    console.log('MPP workflow test passed:', {
        interiorFrames: result.interiorFrames,
        packagingFrames: result.packagingFrames,
        intakeCompleteFrames: result.intakeCompleteFrames,
        bulkStartedFrames: result.bulkStartedFrames,
        completedCrates: result.interiorState.completedCrates,
        authoredInteriorFrames: result.actualInteriorFrames,
        authoredPackagingFrames: result.actualPackagingFrames,
        dispatchFrames: result.dispatchFrames,
        route: result.dispatchState.routeNodeIds,
        adoptedIncomingTruck: result.dcState.adoptedIncomingTruck,
    });
} finally {
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve) ?? resolve());
}
