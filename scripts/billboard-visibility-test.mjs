import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { GHEE_BILLBOARD_DEFINITIONS } from '../src/systems/environment/advertising-billboards.js';

const source = await readFile(
    new URL(
        '../src/systems/environment/advertising-billboards.js',
        import.meta.url,
    ),
    'utf8',
);
const mainSource = await readFile(
    new URL('../src/main.js', import.meta.url),
    'utf8',
);

assert.match(source, /side: THREE\.FrontSide/);
assert.match(source, /if \(facingDot <= FRONT_FACE_EPSILON\) return null/);
assert.doesNotMatch(
    source,
    /!proximityActivated && facingDot <=/,
    'proximity must never bypass the front-face check',
);
assert.match(source, /updateOverlayVisibility\(/);
assert.match(source, /isOverlayOccluded\(/);
assert.match(source, /isForegroundActorOverlapping\(/);
assert.match(source, /projectedBoundsOverlap\(/);
assert.match(source, /actorNearDistance >= panelDistance/);
assert.match(source, /overlayActorOccluded = this\.isForegroundActorOverlapping/);
assert.match(source, /overlayEnvironmentOccluded = this\.isOverlayOccluded/);
// Environment occlusion resolves through the indexed world collider; the raw
// mesh scan survives only as the fallback for consumers without a collider.
// See scripts/billboard-occlusion-test.mjs for the behavioural contract.
assert.match(source, /isOcclusionRayBlocked\(/);
assert.match(source, /raycastWorldCollider\(collider, origin, direction, distance\)/);
assert.match(source, /raycaster\.intersectObjects\(meshes, false\)/);
assert.match(source, /OCCLUSION_SAMPLES/);
assert.match(source, /-webkit-backface-visibility:hidden/);
assert.match(source, /overlayOccluded: this\.overlayOccluded/);
assert.match(source, /collisionRole = 'billboard-structure'/);
assert.match(source, /object\.userData\.ignoreCollision = false/);
assert.match(source, /GHEE_BILLBOARD_DEFINITIONS/);
assert.deepEqual(
    GHEE_BILLBOARD_DEFINITIONS.map(({ id, position }) => [id, [...position]]),
    [
        ['mcc', [-9.5, 0, -107.3]],
        ['gpp', [-49.5, 0, -63.4]],
        ['gheeEntrance', [-90, 0, -84]],
        ['gheeOverlook', [-129.3, 0, -80]],
    ],
    'the GCC billboards should use the requested world positions',
);
// rotationY is used exactly as authored — no computed look-target that could
// silently override a hand-edited position or rotation (see instantiateBillboard).
assert.doesNotMatch(
    source,
    /faceTarget/,
    'billboard rotation must never be recomputed from a look-target',
);
assert.match(source, /positionIsWorld/);
assert.match(source, /definitions = BILLBOARD_DEFINITIONS/);
assert.match(source, /for \(const definition of definitions\)/);
assert.match(source, /if \(this\.hasPanelLayout && layoutChanged\) this\.onGeometryChange\?\.\(\)/);
assert.match(mainSource, /getOcclusionRoots: \(\) => \[/);
assert.match(mainSource, /getForegroundActors: \(\) => \[/);
assert.match(mainSource, /onGeometryChange: \(\) => rebuildActiveWorldCollider\(\)/);
assert.match(mainSource, /filename === SCENES\.GCC_MAIN_MAP[\s\S]{0,160}GHEE_BILLBOARD_DEFINITIONS/);
assert.match(
    mainSource,
    /getOcclusionRoots:[\s\S]{0,120}currentBgScene/,
);
for (const actor of [
    'playerMesh',
    'workerMesh',
    'mountainRiverCharacterMesh',
    'buddyRoot',
]) {
    assert.match(mainSource, new RegExp(`getForegroundActors:[\\s\\S]{0,240}${actor}`));
}

console.log('Billboard tests passed: front-only media, actor/environment occlusion, and physical collision contracts verified.');
