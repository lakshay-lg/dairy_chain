import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';
import { ASSETS } from '../src/config/assets.js';

function readGlbJson(path) {
    const bytes = fs.readFileSync(path);
    const jsonLength = bytes.readUInt32LE(12);
    return {
        bytes,
        json: JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8')),
    };
}

const assetPath = 'public/assets/models/props/dc_workflow_props.glb';
assert.equal(
    ASSETS.models.props.dcWorkflow,
    './public/assets/models/props/dc_workflow_props.glb',
    'the DC workflow prop library must stay registered in the shared asset manifest',
);

const { bytes: buffer, json: gltf } = readGlbJson(assetPath);
const nodeNames = new Set((gltf.nodes ?? []).map((node) => node.name));
for (const name of [
    'DC_PROP_FLATBED_TRUCK__ROOT',
    'DC_PROP_FILLED_CRATE__ROOT',
    'DC_PROP_DELIVERY_BAG__ROOT',
    'DC_PROP_QR_PHONE__ROOT',
    'DC_PROP_QR_SCANNER__ROOT',
    'DC_PROP_MILK_CARTON__ROOT',
    'DC_PROP_YOGURT_CUP__ROOT',
    'DC_PROP_BUTTER_PACK__ROOT',
    'DC_PROP_CHEESE_PACK__ROOT',
    'DC_PROP_LASSI_BOTTLE__ROOT',
    'DC_BAG_PRODUCT_DOCK',
    'DC_PHONE_GRIP',
    'DC_QR_SCAN_POINT',
    'DC_TRUCK_CRATE_SLOT_1_1',
    'DC_TRUCK_CRATE_SLOT_3_2',
]) assert(nodeNames.has(name), `DC workflow prop asset is missing ${name}`);

const triangles = (gltf.meshes ?? []).reduce((sum, mesh) => sum + mesh.primitives.reduce((meshSum, primitive) => {
    const count = primitive.indices == null
        ? gltf.accessors[primitive.attributes.POSITION].count
        : gltf.accessors[primitive.indices].count;
    return meshSum + count / 3;
}, 0), 0);
assert(triangles < 8_000, `DC prop library exceeds its 8k triangle budget: ${triangles}`);
assert(buffer.byteLength < 700_000, `DC prop library exceeds its 700 KB budget: ${buffer.byteLength}`);

// Verify the real facility metadata without loading its large visual/core GLBs
// into Chromium. The browser simulation below uses tiny boxes at these same
// authored coordinates, keeping this default regression laptop-friendly.
const { json: interiorVisualGltf } = readGlbJson('public/assets/models/facilities/cold_storage_dc_interior.glb');
const { json: interiorCoreGltf } = readGlbJson('public/assets/models/facilities/cold_storage_dc_interior_core.glb');
const interiorVisualNodes = new Map((interiorVisualGltf.nodes ?? []).map((node) => [node.name, node]));
const interiorCoreNodeNames = new Set((interiorCoreGltf.nodes ?? []).map((node) => node.name));
assert(interiorVisualNodes.has('DC_INVENTORY_CRATE_01'), 'the cold room must retain its inventory-box template');
for (const [name, position] of [
    ['DC_RACK_ROW_02_MODULE_02', [-10.7, 3.6, -6.1]],
    ['DC_RACK_ROW_03_MODULE_03', [-7, 3.6, -9.2]],
    ['DC_RACK_ROW_06_MODULE_01', [-1.1, 3.6, -3]],
    ['DC_RACK_ROW_01_MODULE_01', [-11.8, 3.6, -3]],
]) {
    const node = interiorVisualNodes.get(name);
    assert(node, `the cold room is missing rack bay ${name}`);
    assert(node.translation.every((value, index) => Math.abs(value - position[index]) < 0.01), `${name} moved away from its authored rack grid`);
}
for (const name of [
    'COLLIDER_DC_LOGISTICS_DESK_BACK',
    'COLLIDER_DC_LOGISTICS_DESK_RETURN',
    'COLLIDER_DC_RACK_ROW_01',
    'COLLIDER_DC_RACK_ROW_02',
    'COLLIDER_DC_RACK_ROW_03',
    'COLLIDER_DC_RACK_ROW_04',
    'COLLIDER_DC_RACK_ROW_05',
    'COLLIDER_DC_RACK_ROW_06',
]) assert(interiorCoreNodeNames.has(name), `the cold-room core is missing ${name}`);

const externalBaseUrl = process.env.DC_TEST_BASE_URL?.replace(/\/$/, '') ?? null;
const server = externalBaseUrl ? null : createStaticServer(process.cwd());
if (server) {
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
}
const baseUrl = externalBaseUrl ?? `http://127.0.0.1:${server.address().port}`;

const failures = [];
let browser;
try {
    const installedChromium = [
        process.env.PUPPETEER_EXECUTABLE_PATH,
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/home/lakshay/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',
    ].find((path) => path && fs.existsSync(path));
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        executablePath: installedChromium,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`${baseUrl}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded', timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { createGltfLoader } = await import('/src/core/gltf-loader.js');
        const { DCInteriorWorkflowDirector, DCExteriorWorkflowDirector } = await import('/src/systems/gameplay/dc-workflow.js');

        const messages = [];
        const cityArrivals = [];
        const hud = () => ({
            show: (title, detail) => messages.push([title, detail]),
            hide: () => {},
            dispose: () => {},
        });
        const farPlayer = new THREE.Vector3(1000, 1, 1000);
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
        const addCollider = (root, name, position, size) => {
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size));
            mesh.name = name;
            mesh.position.fromArray(position);
            root.add(mesh);
        };

        const interiorRoot = new THREE.Group();
        const interiorLoader = createGltfLoader();
        const inventoryBox = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.5775, 0.75));
        inventoryBox.name = 'DC_INVENTORY_CRATE_01';
        inventoryBox.position.set(-11.8, 1.84, -3);
        interiorRoot.add(inventoryBox);
        addCollider(interiorRoot, 'COLLIDER_DC_LOGISTICS_DESK_BACK', [10.855731, 1.65, -5.034663], [5.55, 0.92, 1.18]);
        addCollider(interiorRoot, 'COLLIDER_DC_LOGISTICS_DESK_RETURN', [8.705731, 1.65, -7.014662], [1.22, 0.92, 2.85]);
        for (const [index, x] of [-11.8, -10.7, -7, -5.9, -2.2, -1.1].entries()) {
            addCollider(interiorRoot, `COLLIDER_DC_RACK_ROW_0${index + 1}`, [x, 3.62, -6.1], [1.08, 4.88, 9.45]);
        }
        const interior = new DCInteriorWorkflowDirector({
            root: interiorRoot,
            loader: interiorLoader,
            propAssetUrl: '/public/assets/models/props/dc_workflow_props.glb',
            hud: hud(),
            timeScale: 60,
            characterFactory,
        });
        const preInitInteriorState = interior.getDebugState();
        await interior.init();
        interior.startReceiving();
        let interiorFrames = 0;
        for (; interiorFrames < 3_000; interiorFrames += 1) {
            interior.update(1 / 60, farPlayer);
            if (interior.completedWorkerIds.size === 4 && !interior.orderStarted) interior.startOrder();
            if (interior.completedWorkerIds.size === 4 && interior.completedDeliveryCycles >= 1) break;
            if (interiorFrames % 100 === 0) await new Promise((resolve) => setTimeout(resolve, 1));
        }
        const interiorState = interior.getDebugState();
        const productRoots = interior.productStates.map(({ prop }) => prop.name);
        const worker = interior.actors.get('worker1');
        const workerPosition = worker.root.position.clone();
        worker.root.position.set(10.8, 1.22, -3.5);
        const deskCrossingBlocked = !interior.canActorMove(
            worker,
            new THREE.Vector3(10.8, 1.22, -5),
        );
        worker.root.position.copy(workerPosition);
        const operator2 = interior.actors.get('operator2Male');
        operator2.reset(new THREE.Vector3(9.45, 1.22, -6.35), Math.PI);
        const operatorDeskEscapeAllowed = interior.canActorMove(
            operator2,
            new THREE.Vector3(9.45 + 1.28 / 60, 1.22, -6.35),
        );
        const hasInteriorCollision = interior.resolvePlayerCollision(
            interior.actors.get('operator1Female').root.position.clone(),
            new THREE.Vector3(11.15, 1.22, -8),
        );
        interior.dispose();

        const exteriorRoot = new THREE.Group();
        exteriorRoot.position.set(12, 0, -8);
        const gate = new THREE.Group();
        gate.name = 'COLD_STORAGE_GATE_ENTRY_TRIGGER';
        gate.rotation.y = Math.PI / 5;
        exteriorRoot.add(gate);
        const returnAnchor = new THREE.Group();
        returnAnchor.name = 'COLD_STORAGE_EXTERIOR_RETURN_MAIN';
        returnAnchor.position.z = 3;
        exteriorRoot.add(returnAnchor);
        exteriorRoot.updateMatrixWorld(true);

        const roadNodes = [
            { id: 100, pos: new THREE.Vector3(0, 0.025, 0) },
            { id: 101, pos: new THREE.Vector3(-38, 0.025, -72) },
            { id: 102, pos: new THREE.Vector3(-105, 0.04, -237) },
        ];
        const roadNetwork = {
            opts: { width: 10.5, lanes: 2, bridgeH: 3.5 },
            graph: {
                nodes: roadNodes,
                edges: [
                    { id: 0, a: 100, b: 101, style: 'curved', bridge: false },
                    { id: 1, a: 101, b: 102, style: 'straight', bridge: false },
                ],
            },
        };

        const exterior = new DCExteriorWorkflowDirector({
            root: exteriorRoot,
            loader: createGltfLoader(),
            propAssetUrl: '/public/assets/models/props/dc_workflow_props.glb',
            vehicleAssetUrl: '/public/assets/models/facilities/mpp_exterior_vehicles.glb',
            hud: hud(),
            timeScale: 60,
            getRoadNetwork: () => roadNetwork,
            characterFactory,
            onCityArrival: async (endpoint, actorPosition) => {
                cityArrivals.push({
                    endpoint: endpoint.toArray(),
                    actorPosition: actorPosition.toArray(),
                });
                return true;
            },
        });
        await exterior.init();
        const nearGate = gate.getWorldPosition(new THREE.Vector3());
        let unloadingCompleteFrames = null;
        let homeArrivalFrames = null;
        let exteriorFrames = 0;
        for (; exteriorFrames < 3_000; exteriorFrames += 1) {
            exterior.update(1 / 60, nearGate);
            if (exterior.installed && !exterior.started) exterior.beginUnloading();
            if (exterior.completedCrates === 6 && !exterior.homeDeliveryReady) {
                unloadingCompleteFrames = exteriorFrames;
                exterior.setHomeDeliveryReady(true);
            }
            if (exterior.homeDeliveryPrepared && !exterior.deliveryDeparted) exterior.startCityDeparture();
            if (exterior.deliveryReachedCity && !exterior.homeHandoffStarted) {
                homeArrivalFrames = exteriorFrames;
                exterior.startHomeHandoff();
            }
            if (exterior.homeHandoffComplete && exterior.deliveryRewardAccepted) break;
            if (exteriorFrames % 100 === 0) await new Promise((resolve) => setTimeout(resolve, 1));
        }
        for (let frame = 0; frame < 30; frame += 1) exterior.update(1 / 60, nearGate);
        const exteriorState = exterior.getDebugState();
        const installedTruck = Boolean(exterior.props.truck);
        const truckSlots = [
            exterior.props.truck?.getObjectByName('DC_TRUCK_CRATE_SLOT_1_1')?.children.length ?? -1,
            exterior.props.truck?.getObjectByName('DC_TRUCK_CRATE_SLOT_3_2')?.children.length ?? -1,
        ];
        exterior.dispose();

        return {
            preInitInteriorState,
            interiorFrames,
            interiorState,
            productRoots,
            deskCrossingBlocked,
            operatorDeskEscapeAllowed,
            hasInteriorCollision,
            exteriorFrames,
            unloadingCompleteFrames,
            homeArrivalFrames,
            exteriorState,
            installedTruck,
            truckSlots,
            messageCount: messages.length,
            cityArrivals,
            characterProfiles,
        };
    });

    assert.equal(result.preInitInteriorState.ready, false, 'an early interior exit should report an uninitialized workflow safely');
    assert.equal(result.preInitInteriorState.backpackAttached, false, 'an early interior exit must not inspect a missing delivery bag');
    assert.equal(result.interiorState.ready, true, 'the interior workflow should initialize');
    assert.equal(result.interiorState.workerCount, 4, 'the receiving team should contain four workers');
    assert.deepEqual(result.interiorState.deskOperators, { female: 1, male: 1 }, 'reception should retain its two distinct operators');
    assert.equal(result.interiorState.deliveryBoyCount, 1, 'only one delivery boy should be spawned inside');
    assert.equal(result.characterProfiles.DC_RUNTIME_deliveryBoy, 'delivery', 'the interior courier should use the fitted delivery uniform');
    assert.equal(result.interiorState.backpackAttached, true, 'the delivery bag should be centred behind the interior courier');
    assert(result.interiorState.completedWorkerTrips >= 4, 'all four workers should reach a cold-room rack and return');
    assert.deepEqual(
        result.interiorState.completedWorkerIds,
        ['worker1', 'worker2', 'worker3', 'worker4'],
        'completion evidence must identify every worker that has finished a rack trip',
    );
    assert.equal(result.interiorState.completedWorkerCount, 4, 'all four distinct workers must finish at least one rack trip');
    assert(result.interiorState.completedDeliveryCycles >= 1, 'the QR/order collection sequence should complete');
    assert.deepEqual(
        result.interiorState.mixedProducts,
        ['milk', 'yogurt', 'butter', 'cheese', 'lassi'],
        'the order must contain mixed dairy products rather than milk only',
    );
    assert.equal(result.productRoots.length, 5, 'exactly five reusable product props should be active');
    assert.equal(
        result.interiorState.storageBoxTemplate,
        'DC_INVENTORY_CRATE_01',
        'incoming containers should clone the existing cold-room inventory box',
    );
    assert.deepEqual(
        result.interiorState.rackSlotIds,
        ['R02_M02_L01', 'R03_M03_L01', 'R06_M01_L01', 'R01_M01_L02'],
        'incoming boxes should occupy explicit empty rack bays',
    );
    assert.equal(result.interiorState.staticObstacleCount, 8, 'the desk and six rack rows should block NPC movement');
    assert.equal(result.deskCrossingBlocked, true, 'an NPC path must not cross the logistics desk');
    assert.equal(result.operatorDeskEscapeAllowed, true, 'Operator 2 must be able to leave the desk margin at a normal 60 FPS step');
    assert.equal(result.hasInteriorCollision, true, 'interior actors should participate in dynamic collision');

    assert.equal(result.exteriorState.ready, true, 'the exterior workflow should install at the streamed DC gate');
    assert.equal(result.exteriorState.started, true, 'approaching the gate should start unloading');
    assert.equal(result.exteriorState.workerCount, 4, 'the exterior should contain four unloaders, without duplicate teams');
    assert.equal(result.exteriorState.deliveryBoyCount, 1, 'only one city-bound delivery boy should be spawned');
    assert.equal(result.characterProfiles.DC_RUNTIME_cityDeliveryBoy, 'delivery', 'the city courier should use the fitted delivery uniform');
    assert.equal(result.characterProfiles.DC_RUNTIME_resident, 'resident', 'the recipient should use the fitted casual resident outfit');
    assert.equal(result.exteriorState.deliveryVehicle, 'DC_RUNTIME_DELIVERY_BIKE', 'the courier should ride a delivery bike');
    assert.equal(result.exteriorState.deliveryBackpackAttached, true, 'the city courier should wear the bag on his back');
    assert.equal(result.exteriorState.roadConstrainedDelivery, true, 'the delivery route should come from the authored road graph');
    assert.deepEqual(result.exteriorState.deliveryRouteNodeIds, [100, 101, 102], 'the courier should follow the connected road nodes in order');
    assert.equal(result.exteriorState.deliveryCurvedLaneRoute, true, 'the courier should follow sampled road curvature');
    assert.equal(result.exteriorState.deliveryLaneOffset, 2.625, 'the courier should stay centred in one left-hand lane');
    assert.equal(result.exteriorState.temperatureControlledTruck, true, 'the DC receiving truck should be a closed reefer');
    assert.deepEqual(result.exteriorState.unloadMarker.position, [-241, 1.2, -136.1], 'unloading should use the requested three-metre exterior trigger marker');
    assert.equal(result.exteriorState.completedCrates, 6, 'each of the six truck crates should be unloaded exactly once');
    assert.equal(result.exteriorState.remainingCrates, 0, 'no reserved crate should remain in the truck queue');
    assert.equal(result.exteriorState.deliveryReachedCity, true, 'the delivery boy should complete the city route');
    assert.equal(result.exteriorState.homeHandoffComplete, true, 'the courier should hand the packed order to the resident');
    assert.equal(result.exteriorState.deliveryRewardAccepted, true, 'the completed resident handoff should settle the delivery reward');
    assert.equal(result.exteriorState.deliveryAttempts, 1, 'the user-triggered home route should run exactly once');
    assert.equal(result.cityArrivals.length, 1, 'the reward callback should run once after the visible handoff');
    assert.deepEqual(result.cityArrivals[0].endpoint, [-93, 0.04, -245], 'the callback must report the city endpoint in world space');
    assert(
        Math.hypot(
            result.cityArrivals[0].actorPosition[0] - result.cityArrivals[0].endpoint[0],
            result.cityArrivals[0].actorPosition[2] - result.cityArrivals[0].endpoint[2],
        ) < 4,
        'the visible handoff must remain at the city endpoint',
    );
    assert.equal(result.installedTruck, true, 'the refrigerated truck should be attached to the exterior gate workflow');
    assert(result.messageCount > 0, 'workflow stages should produce status updates');
    assert.equal(failures.length, 0, failures.join('\n'));

    console.log(JSON.stringify({
        asset: { bytes: buffer.byteLength, triangles },
        interior: {
            frames: result.interiorFrames,
            workerTrips: result.interiorState.completedWorkerTrips,
            deliveryCycles: result.interiorState.completedDeliveryCycles,
            actors: result.interiorState.dynamicObstacleCount,
        },
        exterior: {
            frames: result.exteriorFrames,
            unloadingCompleteFrames: result.unloadingCompleteFrames,
            homeArrivalFrames: result.homeArrivalFrames,
            crates: result.exteriorState.completedCrates,
            reachedCity: result.exteriorState.deliveryReachedCity,
            actors: result.exteriorState.dynamicObstacleCount,
        },
    }, null, 2));
    console.log('DC workflow test passed.');
} finally {
    await browser?.close();
    if (server) await new Promise((resolve) => server.close(resolve));
}
