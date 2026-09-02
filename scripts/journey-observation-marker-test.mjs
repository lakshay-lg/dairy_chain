import assert from 'node:assert/strict';
import * as THREE from 'three';
import { JourneyObservationMarker } from '../src/systems/gameplay/journey-observation-marker.js';

const scene = new THREE.Scene();
const marker = new JourneyObservationMarker({ scene, touchOptimized: true });
const sharedTarget = new THREE.Vector3(4, 1.2, -8);
const gate = {
    id: 'current-observation',
    phase: 'observe',
    position: sharedTarget,
    radius: 6,
};

assert.equal(marker.group.visible, false, 'marker should start hidden');
assert.equal(marker.disc.geometry.parameters.segments, 28, 'touch marker should use its lower geometry budget');

marker.update(0.5, {
    gate,
    playerPosition: new THREE.Vector3(4, 2.2, -8),
    observation: {
        id: gate.id,
        available: true,
        elapsed: 1.5,
        required: 3,
    },
});

const activeState = marker.getDebugState();
assert.equal(activeState.visible, true);
assert.equal(activeState.gateId, gate.id);
assert.equal(activeState.position[0], 4);
assert.ok(Math.abs(activeState.position[1] - 1.235) < 1e-9);
assert.equal(activeState.position[2], -8);
assert.equal(activeState.radius, 6);
assert.equal(activeState.inside, true);
assert.equal(activeState.progress, 0.5);
assert.ok(marker.progressFill.scale.x > 0.7, 'world fill should reflect observation dwell progress');

// Gate targets share a scratch Vector3 in main.js. The marker must track and
// copy the current value rather than retaining a stale object reference.
sharedTarget.set(14, 0.64, 3);
marker.update(0.1, {
    gate,
    playerPosition: new THREE.Vector3(40, 1.6, 40),
    observation: { id: gate.id, available: true, elapsed: 0, required: 3 },
});
assert.equal(marker.getDebugState().position[0], 14);
assert.ok(Math.abs(marker.getDebugState().position[1] - 0.675) < 1e-9);
assert.equal(marker.getDebugState().position[2], 3);
assert.equal(marker.getDebugState().inside, false);

marker.update(0.1, {
    gate: { ...gate, useExistingMarker: true },
    playerPosition: sharedTarget,
    observation: { id: gate.id, available: true, elapsed: 0, required: 1 },
});
assert.equal(marker.group.visible, false, 'a workflow-owned ActionAreaMarker should not be visually duplicated');

marker.update(0.1, {
    gate,
    playerPosition: sharedTarget,
    observation: { id: gate.id, available: true, elapsed: 0, required: 3 },
    active: false,
});
assert.equal(marker.group.visible, false, 'transition locks should hide the marker');

marker.dispose();
assert.equal(marker.group.parent, null, 'dispose should detach the persistent marker');

console.log('Journey observation marker test passed: radius, target tracking, progress, deduplication, transition visibility, and touch geometry verified.');
