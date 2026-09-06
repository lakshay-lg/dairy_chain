import assert from 'node:assert/strict';
import * as THREE from 'three';
import { MPPSequence } from '../src/systems/gameplay/mpp-workflow.js';
import {
    registerNavigationPoints, navigationEntries, navigationHeading, setNavigationAuthoringEnabled,
    editNavigationEntry, exportNavigation, importNavigation,
} from '../src/systems/gameplay/npc-navigation.js';

class TestDirector {
    movementSpeedMultiplier = 1;
    planActorPath(actor, destination) { return [destination.clone()]; }
}
const director = new TestDirector();
const stop = new THREE.Vector3(2, 0, 3);
registerNavigationPoints(director, { stop });
assert.equal(navigationEntries(director).size, 0, 'normal play must not scan anchors');
let observed;
const actor = {
    id: 'courier',
    moveTowards(target) { observed = { position: target.toArray(), heading: this.navigationHeading }; return false; },
};
const sequence = new MPPSequence(director, actor, [
    { kind: 'move', navigate: true, path: [stop.clone()] },
]);
director.sequences = new Set([sequence]);
const originalUpdate = sequence.update;
assert.equal(Object.hasOwn(sequence, 'update'), false, 'normal play must not wrap animation updates');
setNavigationAuthoringEnabled(true, [director]);
assert.notEqual(sequence.update, originalUpdate, 'opening authoring must register active animations');
setNavigationAuthoringEnabled(false, [director]);
assert.equal(sequence.update, originalUpdate, 'leaving without edits must remove authoring wrappers');
setNavigationAuthoringEnabled(true, [director]);
const entry = navigationEntries(director).get('anchors.stop');
editNavigationEntry(entry, [5, 0.4, 6], 90);
sequence.replanCurrentLeg();
setNavigationAuthoringEnabled(false, [director]);
sequence.update(0.1);
assert.deepEqual(observed.position, [5, 0.4, 6], 'edited stops must reach the planned animation route');
assert.equal(observed.heading, Math.PI / 2, 'fixed heading must survive navigation path cloning');
assert.equal(actor.navigationHeading, undefined, 'heading must not leak into another animation');
const saved = JSON.parse(JSON.stringify(exportNavigation()));
assert.equal(saved.points[entry.key].heading, 90);
editNavigationEntry(entry, [8, 0, 9], null);
assert.equal(navigationHeading(stop, 0.3), 0.3, 'automatic facing must use its normal fallback');
importNavigation(saved, [director]);
assert.deepEqual(stop.toArray(), [5, 0.4, 6]);
assert.equal(navigationHeading(stop, 0), Math.PI / 2);
const before = JSON.stringify(exportNavigation());
assert.throws(() => importNavigation({ version: 1, points: { invalid: { position: [1, 2], heading: null } } }, [director]));
assert.equal(JSON.stringify(exportNavigation()), before, 'invalid imports must be atomic');
const replacement = new TestDirector();
const replacementStop = new THREE.Vector3(2, 0, 3);
registerNavigationPoints(replacement, { stop: replacementStop });
assert.deepEqual(replacementStop.toArray(), [5, 0.4, 6], 'manual imports must survive director recreation');
console.log('NPC navigation tests passed: live routes, facing, save/load, validation, and recreation.');
