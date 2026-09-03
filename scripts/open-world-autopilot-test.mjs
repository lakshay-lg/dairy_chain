import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildWorldCollider } from '../src/core/collision.js';
import { OpenWorldAutopilot } from '../src/core/open-world-autopilot.js';

const current = new THREE.Vector3(0, 1, 0);
const target = new THREE.Vector3(12, 1, 0);
const autopilot = new OpenWorldAutopilot();

assert.equal(autopilot.start({
    id: 'test-target',
    label: 'Test target',
    position: target,
    from: current,
    waypoints: [new THREE.Vector3(0, 1, 5), new THREE.Vector3(8, 1, 5)],
    routeKind: 'road',
}), true);
let frame = autopilot.update(1 / 60, current, { targetId: 'test-target' });
assert.equal(frame.active, true);
assert.equal(frame.routeKind, 'road');
assert.ok(frame.direction.z > 0.95, 'autopilot should initially face its first route waypoint');

current.set(0, 1, 5);
frame = autopilot.update(1 / 60, current, { targetId: 'test-target' });
assert.ok(frame.waypoint >= 1, 'autopilot should advance reached route waypoints');

frame = autopilot.update(1 / 60, current, { targetId: 'different-target' });
assert.equal(frame.active, false);
assert.equal(frame.event?.reason, 'target-changed');

const environment = new THREE.Group();
const wall = new THREE.Mesh(
    new THREE.BoxGeometry(0.35, 3, 8),
    new THREE.MeshBasicMaterial(),
);
wall.position.set(1.7, 1.5, 0);
environment.add(wall);
environment.updateMatrixWorld(true);
const collider = buildWorldCollider(environment);

current.set(0, 1, 0);
autopilot.start({ id: 'behind-wall', position: new THREE.Vector3(8, 1, 0), from: current });
frame = autopilot.update(1 / 60, current, { collider, targetId: 'behind-wall' });
assert.equal(frame.avoiding, true, 'autopilot should steer when its direct route is obstructed');
assert.ok(Math.abs(frame.direction.z) > 0.2, 'avoidance steering should turn away from the obstruction');

const blocked = new OpenWorldAutopilot({ blockedTimeout: 0.2 });
blocked.start({ id: 'blocked', position: new THREE.Vector3(10, 1, 0), from: current });
let blockedFrame = blocked.update(0.1, current, { targetId: 'blocked' });
for (let index = 0; index < 4 && blockedFrame.active; index += 1) {
    blockedFrame = blocked.update(0.1, current, { targetId: 'blocked' });
}
assert.equal(blockedFrame.event?.reason, 'blocked');
assert.equal(blockedFrame.active, false, 'autopilot must stop instead of teleporting through a blockage');

const arrival = new OpenWorldAutopilot();
arrival.start({
    id: 'nearby',
    position: new THREE.Vector3(1, 1, 0),
    arrivalRadius: 1.2,
    from: current,
});
const arrivalFrame = arrival.update(1 / 60, current, { targetId: 'nearby' });
assert.equal(arrivalFrame.event?.reason, 'arrived');
assert.equal(arrivalFrame.active, false);

console.log('Open-world autopilot test passed: routing, target changes, obstacle steering, blocked recovery, and arrival verified.');
