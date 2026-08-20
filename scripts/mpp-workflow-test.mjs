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
    'MPP_LAB_CHEMISTRY',
    'MPP_PACKAGING_INSPECTION',
    'MPP_CRATE_INSTANCE_SOURCE',
    'MPP_POUCH_SAMPLE_01',
    'MPP_COLD_RACK_V2_ROW_01',
    'MPP_COLD_RACK_V2_ROW_05',
]) assert(interiorNames.has(name), `MPP interior is missing authored workflow anchor ${name}`);

const crateNode = interiorGltf.nodes.find((node) => node.name === 'MPP_CRATE_INSTANCE_SOURCE');
const crateMesh = interiorGltf.meshes?.[crateNode?.mesh];
const cratePositionCount = (crateMesh?.primitives ?? []).reduce((sum, primitive) => (
    sum + (interiorGltf.accessors?.[primitive.attributes?.POSITION]?.count ?? 0)
), 0);
const crateMaterialNames = (crateMesh?.primitives ?? []).map((primitive) => (
    interiorGltf.materials?.[primitive.material]?.name
));
assert(cratePositionCount > 800, 'the packaging crate should use the detailed cold-room crate geometry');
assert(crateMaterialNames.includes('MPP_MAT_ColdCrateBlueV2'), 'the packaging crate should use the cold-room crate material');
assert(crateMaterialNames.includes('MPP_MAT_ColdPalletV2'), 'the packaging crate should retain its matching pallet base');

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
        const {
            MPPDispatchDirector,
            MPPExteriorWorkflowDirector,
            MPPInteriorWorkflowDirector,
            MPP_TO_DC_TRUCK_NAME,
        } = await import('/src/systems/gameplay/mpp-workflow.js');
        const { DCExteriorWorkflowDirector } = await import('/src/systems/gameplay/dc-workflow.js');

        const hud = () => ({ show: () => {}, hide: () => {}, dispose: () => {} });
        const characterFactory = ({ name }) => {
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
        const tanker = namedGroup('MCC_TANKER_DISPATCH_RUNTIME', [4, 0, 0]);
        exteriorRoot.add(mppGate, mppReturn, tanker);
        const exterior = new MPPExteriorWorkflowDirector({
            root: exteriorRoot,
            hud: hud(),
            timeScale: 60,
            characterFactory,
            getMccDispatchState: () => ({ state: 'arrived' }),
        });
        await exterior.install();
        for (let frame = 0; frame < 120 && !exterior.sampleCollected; frame += 1) {
            exterior.update(1 / 60, new THREE.Vector3(4, 0, 0));
        }
        const exteriorState = exterior.getDebugState();
        exterior.dispose();

        const interiorRoot = new THREE.Group();
        interiorRoot.add(namedGroup('MPP_CRATE_INSTANCE_SOURCE'));
        interiorRoot.add(namedGroup('MPP_POUCH_SAMPLE_01'));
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
        let interiorFrames = 0;
        for (; interiorFrames < 800 && !interior.packagingComplete; interiorFrames += 1) {
            interior.update(1 / 60, new THREE.Vector3(1000, 0, 1000));
        }
        const interiorState = interior.getDebugState();
        const coldCratePositions = interior.crates.map((crate) => crate.position.toArray());
        interior.dispose();

        const dcGate = namedGroup('COLD_STORAGE_GATE_ENTRY_TRIGGER', [-220, 0, -170]);
        const dcReturn = namedGroup('COLD_STORAGE_EXTERIOR_RETURN_MAIN', [-220, 0, -165]);
        exteriorRoot.add(dcGate, dcReturn);
        const propSource = new THREE.Group();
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
                    { a: 9, b: 12 },
                ],
            },
        };
        const dispatch = new MPPDispatchDirector({
            getEnvironmentRoot: () => exteriorRoot,
            getRoadNetwork: () => roadNetwork,
            loader: fakeLoader,
            propAssetUrl: 'test://dc-props',
            hud: hud(),
            timeScale: 60,
            characterFactory,
        });
        await dispatch.arm();
        let dispatchFrames = 0;
        for (; dispatchFrames < 180 && dispatch.state !== 'arrived'; dispatchFrames += 1) {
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
            interiorFrames,
            interiorState,
            coldCratePositions,
            dispatchFrames,
            dispatchState,
            dcState,
            sameTruck,
            adoptedCrates,
        };
    });

    assert.equal(result.exteriorState.sampleCollected, true, 'the outside technician should collect the tanker sample');
    assert.equal(result.interiorState.labApproved, true, 'the lab should approve the intake sample');
    assert.equal(result.interiorState.pumpStarted, true, 'the raw-receiving motor should start after approval');
    assert.equal(result.interiorState.packagingComplete, true, 'all packaging cycles should complete');
    assert.equal(result.interiorState.completedCrates, 3, 'three filled crates should reach cold storage');
    assert.deepEqual(result.interiorState.staffing, {
        labTechnicians: 4,
        femaleSupervisors: 2,
        packagingWorkers: 3,
    }, 'MPP staffing should stay within the reference counts');
    assert.deepEqual(result.coldCratePositions.map(([x, y, z]) => [
        Number(x.toFixed(3)),
        Number(y.toFixed(3)),
        Number(z.toFixed(3)),
    ]), [
        [-33.125, 1.148, -12.5],
        [-29.755, 1.148, -6.25],
        [-37.255, 1.148, 0],
    ], 'filled crates should align with the three verified empty cold-room rack slots');
    assert(result.interiorState.sampleCarrierSize.every((value) => value < 0.55), 'the QA sample carrier should remain hand-sized');
    assert(result.interiorState.sampleCarrierSize.every((value) => value > 0.1), 'the QA sample carrier should remain visible and usable');
    assert(result.interiorState.navigation.triangleCount > 0, 'the interior navigator should index solid equipment');
    assert.equal(result.interiorState.navigation.failedRouteCount, 0, 'every worker route should have a collision-free solution');
    assert(result.interiorState.navigation.routes.some((route) => route.points.length > 1), 'a blocked direct path should detour around equipment');
    assert(result.interiorState.navigation.minimumActorClearance >= -0.001, 'active workers should never overlap each other');
    assert.equal(result.dispatchState.state, 'arrived', 'the flatbed should reach the DC gate');
    assert.equal(result.dispatchState.roadConstrained, true, 'the flatbed should use the road graph');
    assert.equal(result.dispatchState.crateCount, 6, 'the flatbed should carry six crates');
    assert.equal(result.dispatchState.transportationWorkerCount, 1, 'the flatbed should have one transport driver');
    assert.equal(result.dcState.adoptedIncomingTruck, true, 'DC should adopt the incoming MPP flatbed');
    assert.equal(result.sameTruck, true, 'DC must not replace the MPP flatbed with a duplicate');
    assert.equal(result.adoptedCrates, 6, 'DC should inherit all six crates from the same flatbed');

    console.log('MPP workflow test passed:', {
        interiorFrames: result.interiorFrames,
        completedCrates: result.interiorState.completedCrates,
        dispatchFrames: result.dispatchFrames,
        route: result.dispatchState.routeNodeIds,
        adoptedIncomingTruck: result.dcState.adoptedIncomingTruck,
    });
} finally {
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve) ?? resolve());
}
