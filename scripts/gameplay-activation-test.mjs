import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    GAMEPLAY_ACTIVITY_RADIUS,
    isTransitWorkflowState,
    isWithinActivityRadius,
    selectInteriorWorkflow,
} from '../src/core/gameplay-activation.js';

assert.equal(selectInteriorWorkflow('exterior', 'mccInterior'), null);
assert.equal(selectInteriorWorkflow('entering', 'mccInterior'), null);
assert.equal(selectInteriorWorkflow('interior', 'mccInterior'), 'mccProcess');
assert.equal(selectInteriorWorkflow('interior', 'mppInterior'), 'mppInterior');
assert.equal(selectInteriorWorkflow('interior', 'gppInterior'), 'gppInterior');
assert.equal(selectInteriorWorkflow('interior', 'coldStorageInterior'), 'dcInterior');
assert.equal(selectInteriorWorkflow('interior', 'unknown'), null);

assert.equal(isWithinActivityRadius({ x: 10, z: 10 }, { x: 0, z: 0 }, 15), true);
assert.equal(isWithinActivityRadius({ x: 16, z: 0 }, { x: 0, z: 0 }, 15), false);
assert.equal(isTransitWorkflowState('mccDispatch', 'moving'), true);
assert.equal(isTransitWorkflowState('mccDispatch', 'waiting-player'), false);
assert.equal(isTransitWorkflowState('mppDispatch', 'moving-dc-forward'), true);
assert.equal(isTransitWorkflowState('mppDispatch', 'moving-dc-reverse'), true);
assert.equal(isTransitWorkflowState('mppDispatch', 'arrived'), false);
assert(GAMEPLAY_ACTIVITY_RADIUS.MPP < 150);
assert(GAMEPLAY_ACTIVITY_RADIUS.COLD_STORAGE < 150);

const mainSource = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
assert(mainSource.includes('updateActiveGameplayDirectors(delta, playerMesh.position)'));
assert(mainSource.includes('resolveActivePlayerDynamicCollisions('));
assert(mainSource.includes("selectInteriorWorkflow("));
assert(mainSource.includes('isPlayerNearVehicle(current)'));
assert(mainSource.includes('window.getGameplayActivationState'));
assert(!mainSource.includes('const hitInteriorActor ='));
assert(!mainSource.includes('const hitDispatchTanker ='));

console.log('Gameplay activation tests passed: location gating, transit continuity, and collision routing verified.');
