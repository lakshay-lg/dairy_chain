import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const overlaySource = await readFile(
    new URL('../src/systems/environment/collider-debug-overlay.js', import.meta.url),
    'utf8',
);
const mainSource = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const vfxSource = await readFile(
    new URL('../src/systems/environment/vfx.js', import.meta.url),
    'utf8',
);

assert.match(overlaySource, /export function isWorldColliderMesh/);
assert.match(overlaySource, /object\.visible === false/);
assert.match(overlaySource, /object\.userData\?\.ignoreCollision/);
assert.match(overlaySource, /object\.isInstancedMesh/);
assert.match(overlaySource, /includeWorldCollision/);
assert.match(overlaySource, /wireframe: true/);
assert.match(overlaySource, /depthTest: false/);
assert.match(overlaySource, /overlay\.matrix\.copy\(source\.matrixWorld\)/);
assert.match(overlaySource, /entry\.overlay\.removeFromParent\(\)/);
assert.match(overlaySource, /ignoreEditorSelection: true/);
assert.match(overlaySource, /ignoreCollision: true/);

assert.match(mainSource, /new ColliderDebugOverlay\(\{ scene \}\)/);
assert.match(mainSource, /Outline All Colliders/);
assert.match(mainSource, /Print Collider Names/);
assert.match(mainSource, /colliderDebugOverlay\.update\(getActiveEnvironmentRoot\(\), delta\)/);
assert.match(mainSource, /colliderDebugOverlay\.clear\(\)/);
assert.match(mainSource, /window\.getColliderDebugState/);

assert.match(vfxSource, /this\.mesh\.name = 'Rainbow_VFX'/);
assert.match(vfxSource, /this\.mesh\.userData\.ignoreCollision = true/);

console.log('Collider debug overlay contracts passed.');
