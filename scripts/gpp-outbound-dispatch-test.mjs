import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GPPOutboundDispatchDirector } from '../src/systems/gameplay/gpp-outbound-dispatch.js';
import {
    MCCDispatchDirector,
    MCC_DISPATCH_ROUTE_PROFILES,
} from '../src/systems/gameplay/mcc-dispatch.js';

const environment = new THREE.Group();
const sourceScene = new THREE.Group();
const sourceVehicle = new THREE.Group();
sourceVehicle.name = 'MPP_DELIVERY_TRUCK_01';
const vehicleMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 2.6, 6.4),
    new THREE.MeshStandardMaterial({ color: 0xe8f4ed }),
);
sourceVehicle.add(vehicleMesh);
sourceScene.add(sourceVehicle);

const gccEdits = JSON.parse(fs.readFileSync(
    'public/assets/scene-edits/ghee-main-map-1fbdym3.json',
    'utf8',
));
const roadNetwork = {
    opts: gccEdits.roads.opts,
    graph: {
        nodes: gccEdits.roads.nodes.map(({ id, x, y, z }) => ({
            id,
            pos: new THREE.Vector3(x, y, z),
        })),
        edges: gccEdits.roads.edges,
    },
};

const indicatorEvents = [];
const statusIndicators = {
    set: (id, state) => indicatorEvents.push({ type: 'set', id, ...state }),
    remove: (id) => indicatorEvents.push({ type: 'remove', id }),
};
let completedCount = 0;
const director = new GPPOutboundDispatchDirector({
    getEnvironmentRoot: () => environment,
    getRoadNetwork: () => roadNetwork,
    loader: { loadAsync: async () => ({ scene: sourceScene }) },
    vehicleAssetUrl: 'test://mpp-exterior-vehicles',
    statusIndicators,
    hud: { show() {}, hide() {}, dispose() {} },
    timeScale: 20,
    onComplete: () => { completedCount += 1; },
});

await director.arm();
assert.equal(director.state, 'moving', 'GPP exit should start the outbound run without a player proximity gate');
assert.equal(director.vehicle?.name, 'GPP_OUTBOUND_DELIVERY_TRUCK_RUNTIME');
assert.equal(director.vehicle?.userData.dispatchSourceName, 'MPP_DELIVERY_TRUCK_01');
for (let frame = 0; frame < 20; frame += 1) director.update(1 / 60);
const outboundCheckpoint = director.captureTravelState();
const resumedOutbound = new GPPOutboundDispatchDirector({
    getEnvironmentRoot: () => environment,
    hud: { show() {}, hide() {}, dispose() {} }, resumeState: outboundCheckpoint,
});
resumedOutbound.vehicle = new THREE.Group();
environment.add(resumedOutbound.vehicle);
resumedOutbound.route = director.route.map((point) => point.clone());
assert.equal(resumedOutbound.beginRoute(), true);
assert.deepEqual(resumedOutbound.vehicle.position.toArray(), director.vehicle.position.toArray());
assert.equal(resumedOutbound.routeIndex, director.routeIndex);
assert.equal(resumedOutbound.speed, director.speed);
resumedOutbound.update(1 / 60);
assert.notDeepEqual(resumedOutbound.vehicle.position.toArray(), outboundCheckpoint.position,
    'resumed outbound vehicle must continue without a player-follow gate');
resumedOutbound.dispose();

let observedFade = false;
for (let frame = 0; frame < 1500 && director.state !== 'complete'; frame += 1) {
    director.update(1 / 60);
    if (director.fadeProgress > 0 && director.fadeProgress < 1) observedFade = true;
}

const state = director.getDebugState();
assert.equal(state.state, 'complete', 'the truck should finish even when no player position is supplied');
assert.equal(state.completed, true);
assert.equal(completedCount, 1, 'the one-shot completion callback should fire once');
assert.equal(state.temperatureControlled, true);
assert(state.routePointCount > 40, 'the vehicle should follow a dense curved lane route');
assert.deepEqual(state.routeNodeIds, [1, 2, 3, 4, 5, 9]);
assert(observedFade, 'the truck should visibly fade only after it reaches the map exit');
assert.equal(state.fadeProgress, 1);
assert.equal(director.vehicle.visible, false);
const indicator = indicatorEvents.find((event) => event.type === 'set');
assert.deepEqual(indicator?.lines, [
    'Vehicle tracked',
    'Temperature controlled',
    'Hygiene maintained',
]);
assert(indicatorEvents.some((event) => event.type === 'remove'), 'the tracking card should be removed at map exit');

director.dispose();

const tankerEnvironment = new THREE.Group();
const tankerSourceScene = new THREE.Group();
const tanker = new THREE.Group();
tanker.name = 'MPP_TANKER_01';
const tankerMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2.5, 2.8, 7.2),
    new THREE.MeshStandardMaterial({ color: 0xdcebef }),
);
tanker.add(tankerMesh);
tankerSourceScene.add(tanker);
const tankerDirector = new MCCDispatchDirector({
    getEnvironmentRoot: () => tankerEnvironment,
    getRoadNetwork: () => roadNetwork,
    loader: { loadAsync: async () => ({ scene: tankerSourceScene }) },
    vehicleAssetUrl: 'test://mpp-exterior-vehicles',
    routeProfile: MCC_DISPATCH_ROUTE_PROFILES.gcc,
    hud: { show() {}, hide() {}, dispose() {} },
    timeScale: 20,
});
await tankerDirector.arm();
assert.equal(tankerDirector.state, 'waiting-player');
assert.equal(tankerDirector.beginDeparture(), true);
const playerRemainingAtMcc = new THREE.Vector3(46.1, 1.1, -91.1);
for (let frame = 0; frame < 1500 && tankerDirector.state !== 'arrived'; frame += 1) {
    tankerDirector.update(1 / 60, playerRemainingAtMcc);
}
const tankerState = tankerDirector.getDebugState();
assert.equal(tankerState.state, 'arrived', 'the incoming tanker should park without the player travelling to GPP');
assert.equal(tankerState.routeProfile, 'gcc-mcc-to-gpp');
assert.deepEqual(tankerState.routeNodeIds, [4, 3, 2, 1]);
assert.deepEqual(tankerState.parkingBay, [-104.8, 0.05, -49.6]);
assert.equal(tankerState.parkingComplete, true);
assert.equal(tankerState.sourceVehicleName, 'MPP_TANKER_01');
tankerDirector.dispose();

console.log('GPP transport tests passed:', { outbound: state, incoming: tankerState });
