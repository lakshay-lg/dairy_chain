import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';

import { buildWorldCollider } from '../src/core/collision.js';
import { isOcclusionRayBlocked } from '../src/systems/environment/advertising-billboards.js';

/**
 * Overlay occlusion used to brute-force `raycaster.intersectObjects` over every
 * mesh in the background scene (486 meshes / 419k triangles in the main map),
 * costing ~13.7 ms per ray. The indexed world collider answers the same
 * "is anything between the camera and this panel" question from the uniform
 * grid, exactly like the follow camera's obstruction probe.
 */

function makeWall(z) {
    const wall = new THREE.Mesh(
        new THREE.BoxGeometry(6, 4, 0.4),
        new THREE.MeshBasicMaterial(),
    );
    wall.position.set(0, 2, z);
    wall.name = 'OcclusionWall';
    return wall;
}

function sceneWith(...objects) {
    const root = new THREE.Group();
    for (const object of objects) root.add(object);
    root.updateMatrixWorld(true);
    return root;
}

const origin = new THREE.Vector3(0, 2, 0);
const direction = new THREE.Vector3(0, 0, 1);
const panelDistance = 10;
const rayDistance = panelDistance - 0.06;

// --- the collider answers the occlusion query -------------------------------
{
    const collider = buildWorldCollider(sceneWith(makeWall(5)));
    assert.equal(
        isOcclusionRayBlocked({
            collider,
            meshes: [],
            raycaster: new THREE.Raycaster(),
            origin,
            direction,
            distance: rayDistance,
        }),
        true,
        'a wall in the indexed collider must block the occlusion ray',
    );
}

// --- clear line of sight is not blocked -------------------------------------
{
    const collider = buildWorldCollider(sceneWith(makeWall(40)));
    assert.equal(
        isOcclusionRayBlocked({
            collider,
            meshes: [],
            raycaster: new THREE.Raycaster(),
            origin,
            direction,
            distance: rayDistance,
        }),
        false,
        'geometry beyond the panel must not count as occlusion',
    );
}

// --- the expensive mesh scan is skipped whenever a collider exists ----------
{
    const wall = makeWall(5);
    sceneWith(wall);
    const emptyCollider = buildWorldCollider(sceneWith());
    assert.equal(
        isOcclusionRayBlocked({
            collider: emptyCollider,
            meshes: [wall],
            raycaster: new THREE.Raycaster(),
            origin,
            direction,
            distance: rayDistance,
        }),
        false,
        'with a collider available the raw mesh list must never be scanned',
    );
}

// --- isolated consumers without a collider keep the legacy mesh path --------
{
    const wall = makeWall(5);
    sceneWith(wall);
    assert.equal(
        isOcclusionRayBlocked({
            collider: null,
            meshes: [wall],
            raycaster: new THREE.Raycaster(),
            origin,
            direction,
            distance: rayDistance,
        }),
        true,
        'without a collider the mesh-list fallback still resolves occlusion',
    );
}

// --- the fallback still honours the caller's hit filter ---------------------
{
    const wall = makeWall(5);
    sceneWith(wall);
    assert.equal(
        isOcclusionRayBlocked({
            collider: null,
            meshes: [wall],
            raycaster: new THREE.Raycaster(),
            origin,
            direction,
            distance: rayDistance,
            acceptHit: (hit) => hit.object !== wall,
        }),
        false,
        'hits rejected by acceptHit must not count as occlusion',
    );
}

// --- the system wires the collider through to the occlusion probe ----------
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

assert.match(
    source,
    /raycastWorldCollider/,
    'occlusion must use the indexed world collider',
);
assert.doesNotMatch(
    source,
    /raycaster\.intersectObjects\(occlusionMeshes, false\)(?![\s\S]{0,400}getOcclusionCollider)/,
    'the brute-force mesh scan must sit behind the collider fallback',
);
assert.match(
    mainSource,
    /getOcclusionCollider: \(\) => worldCollider/,
    'main.js must hand the active world collider to the billboard system',
);

console.log(
    'Billboard occlusion tests passed: indexed collider probe, clear line of sight, mesh-scan bypass, and legacy fallback verified.',
);
