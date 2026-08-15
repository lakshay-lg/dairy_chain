import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';
import { ASSETS } from '../src/config/assets.js';

const assetPath = 'public/assets/models/props/dc_workflow_props.glb';
assert.equal(
    ASSETS.models.props.dcWorkflow,
    './public/assets/models/props/dc_workflow_props.glb',
    'the DC workflow prop library must stay registered in the shared asset manifest',
);

const buffer = fs.readFileSync(assetPath);
const jsonLength = buffer.readUInt32LE(12);
const gltf = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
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
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`${baseUrl}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded', timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
        const { DCInteriorWorkflowDirector, DCExteriorWorkflowDirector } = await import('/src/systems/gameplay/dc-workflow.js');

        const messages = [];
        const hud = () => ({
            show: (title, detail) => messages.push([title, detail]),
            hide: () => {},
            dispose: () => {},
        });
        const farPlayer = new THREE.Vector3(1000, 1, 1000);

        const interiorRoot = new THREE.Group();
        const interior = new DCInteriorWorkflowDirector({
            root: interiorRoot,
            loader: new GLTFLoader(),
            propAssetUrl: '/public/assets/models/props/dc_workflow_props.glb',
            hud: hud(),
            timeScale: 20,
        });
        await interior.init();
        let interiorFrames = 0;
        for (; interiorFrames < 12_000; interiorFrames += 1) {
            interior.update(1 / 60, farPlayer);
            if (interior.completedWorkerTrips >= 4 && interior.completedDeliveryCycles >= 1) break;
        }
        const interiorState = interior.getDebugState();
        const productRoots = interior.productStates.map(({ prop }) => prop.name);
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

        const exterior = new DCExteriorWorkflowDirector({
            root: exteriorRoot,
            loader: new GLTFLoader(),
            propAssetUrl: '/public/assets/models/props/dc_workflow_props.glb',
            hud: hud(),
            timeScale: 20,
        });
        await exterior.init();
        const nearGate = gate.getWorldPosition(new THREE.Vector3());
        let exteriorFrames = 0;
        for (; exteriorFrames < 12_000; exteriorFrames += 1) {
            exterior.update(1 / 60, nearGate);
            if (exterior.completedCrates === 6 && exterior.deliveryReachedCity) break;
        }
        const exteriorState = exterior.getDebugState();
        const installedTruck = Boolean(exterior.props.truck);
        const truckSlots = [
            exterior.props.truck?.getObjectByName('DC_TRUCK_CRATE_SLOT_1_1')?.children.length ?? -1,
            exterior.props.truck?.getObjectByName('DC_TRUCK_CRATE_SLOT_3_2')?.children.length ?? -1,
        ];
        exterior.dispose();

        return {
            interiorFrames,
            interiorState,
            productRoots,
            hasInteriorCollision,
            exteriorFrames,
            exteriorState,
            installedTruck,
            truckSlots,
            messageCount: messages.length,
        };
    });

    assert.equal(result.interiorState.ready, true, 'the interior workflow should initialize');
    assert.equal(result.interiorState.workerCount, 4, 'the receiving team should contain four workers');
    assert.deepEqual(result.interiorState.deskOperators, { female: 1, male: 1 }, 'reception should retain its two distinct operators');
    assert.equal(result.interiorState.deliveryBoyCount, 1, 'only one delivery boy should be spawned inside');
    assert(result.interiorState.completedWorkerTrips >= 4, 'all four workers should reach a cold-room rack and return');
    assert(result.interiorState.completedDeliveryCycles >= 1, 'the QR/order collection sequence should complete');
    assert.deepEqual(
        result.interiorState.mixedProducts,
        ['milk', 'yogurt', 'butter', 'cheese', 'lassi'],
        'the order must contain mixed dairy products rather than milk only',
    );
    assert.equal(result.productRoots.length, 5, 'exactly five reusable product props should be active');
    assert.equal(result.hasInteriorCollision, true, 'interior actors should participate in dynamic collision');

    assert.equal(result.exteriorState.ready, true, 'the exterior workflow should install at the streamed DC gate');
    assert.equal(result.exteriorState.started, true, 'approaching the gate should start unloading');
    assert.equal(result.exteriorState.workerCount, 4, 'the exterior should contain four unloaders, without duplicate teams');
    assert.equal(result.exteriorState.deliveryBoyCount, 1, 'only one city-bound delivery boy should be spawned');
    assert.equal(result.exteriorState.completedCrates, 6, 'each of the six truck crates should be unloaded exactly once');
    assert.equal(result.exteriorState.remainingCrates, 0, 'no reserved crate should remain in the truck queue');
    assert.equal(result.exteriorState.deliveryReachedCity, true, 'the delivery boy should complete the city route');
    assert.equal(result.installedTruck, true, 'the flatbed should be attached to the exterior gate workflow');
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
