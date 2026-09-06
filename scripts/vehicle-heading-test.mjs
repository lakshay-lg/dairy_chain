import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MCCDispatchDirector, MCC_DISPATCH_ROUTE_PROFILES } from '../src/systems/gameplay/mcc-dispatch.js';

const hud = { hide() {}, show() {}, dispose() {} };
for (const profile of Object.values(MCC_DISPATCH_ROUTE_PROFILES)) {
    for (const parentYaw of [0, 0.7, -2.4]) {
        for (const heading of [-3, -2, -1, 0, 1, 2, 3]) {
            const root = new THREE.Group();
            root.position.set(13, 0, -9);
            root.rotation.y = parentYaw;
            root.scale.setScalar(1.4);
            const director = new MCCDispatchDirector({ getEnvironmentRoot: () => root, routeProfile: profile, hud });
            director.vehicle = new THREE.Group();
            root.add(director.vehicle);
            const start = director.vehicle.getWorldPosition(new THREE.Vector3());
            const direction = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
            director.route = [start.clone().addScaledVector(direction, 100)];
            const desired = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
            director.vehicle.quaternion.copy(root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(desired));
            director.faceNextRoutePoint(0.1);
            assert(director.vehicle.getWorldDirection(new THREE.Vector3()).dot(direction) > 0.99999,
                `${profile.id}: aligned cab must not turn away at heading ${heading}`);
            director.updateMovement(0.1, new THREE.Vector3(10000, 0, 10000));
            const movement = director.vehicle.getWorldPosition(new THREE.Vector3()).sub(start);
            assert(movement.length() > 0, 'tanker must move with the player far away');
            assert(movement.normalize().dot(direction) > 0.99999, 'movement must follow the world-space route');
            director.state = 'moving';
            const saved = director.captureTravelState();
            const resumed = new MCCDispatchDirector({ getEnvironmentRoot: () => root, routeProfile: profile, hud, resumeState: saved });
            resumed.vehicle = new THREE.Group();
            root.add(resumed.vehicle);
            resumed.restoreTravelState();
            assert.equal(resumed.state, 'moving');
            assert(resumed.vehicle.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3().fromArray(saved.position)) < 1e-8);
            assert.equal(resumed.speed, director.speed);
            resumed.route[0].x += 10;
            assert.notEqual(resumed.route[0].x, director.route[0].x, 'restored maps must not share mutable route points');
            resumed.dispose();
            director.dispose();
        }
    }
}
const wrongMap = new MCCDispatchDirector({ routeProfile: MCC_DISPATCH_ROUTE_PROFILES.gcc, hud,
    resumeState: { profile: MCC_DISPATCH_ROUTE_PROFILES.farm.id, state: 'moving' } });
wrongMap.restoreTravelState();
assert.equal(wrongMap.state, 'idle', 'main-map progress must never restore into the GCC tanker');
wrongMap.dispose();
console.log('Vehicle heading passed: both route profiles, all heading quadrants, transformed map roots, and distant player.');
