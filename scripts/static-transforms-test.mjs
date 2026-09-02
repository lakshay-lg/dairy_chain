import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
    freezeStaticTransforms,
    thawTransforms,
} from '../src/core/static-transforms.js';

/**
 * The main map keeps ~2600 objects in the graph and every one of them was
 * recomposing its local matrix each frame. Placed world geometry never moves,
 * so it can opt out — but anything skeleton-driven, editor-driven, or flagged
 * dynamic has to keep updating or it silently freezes in place.
 */

function placedMesh(x, y, z, name = 'Placed') {
    const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial(),
    );
    mesh.position.set(x, y, z);
    mesh.name = name;
    return mesh;
}

function worldTranslation(object) {
    const { elements } = object.matrixWorld;
    return [elements[12], elements[13], elements[14]];
}

// --- placed geometry stops recomposing, but keeps its placement -------------
{
    const root = new THREE.Group();
    const child = placedMesh(1, 2, 3);
    root.add(child);

    const summary = freezeStaticTransforms(root);

    assert.equal(child.matrixAutoUpdate, false, 'placed geometry must opt out');
    assert.ok(summary.frozen >= 2, 'root and child both count as frozen');

    root.updateMatrixWorld();
    assert.deepEqual(
        worldTranslation(child),
        [1, 2, 3],
        'freezing must preserve the placement already baked into the matrix',
    );
}

// --- skeleton-driven objects keep updating ---------------------------------
{
    const root = new THREE.Group();
    const bone = new THREE.Bone();
    bone.name = 'Spine';
    const skinned = new THREE.SkinnedMesh(
        new THREE.BoxGeometry(1, 1, 1),
        new THREE.MeshBasicMaterial(),
    );
    root.add(bone);
    root.add(skinned);

    freezeStaticTransforms(root);

    assert.equal(bone.matrixAutoUpdate, true, 'bones are animated every frame');
    assert.equal(
        skinned.matrixAutoUpdate,
        true,
        'skinned meshes follow their skeleton',
    );
}

// --- an explicitly dynamic subtree is left entirely alone -------------------
{
    const root = new THREE.Group();
    const cart = new THREE.Group();
    cart.userData.dynamicTransform = true;
    const wheel = placedMesh(0, 0, 0, 'Wheel');
    cart.add(wheel);
    root.add(cart);

    freezeStaticTransforms(root);

    assert.equal(cart.matrixAutoUpdate, true, 'flagged object stays dynamic');
    assert.equal(
        wheel.matrixAutoUpdate,
        true,
        'descendants of a dynamic object must stay dynamic too',
    );
}

// --- the caller can veto objects it knows will move -------------------------
{
    const root = new THREE.Group();
    const door = placedMesh(4, 0, 0, 'SlidingDoor');
    root.add(door);

    freezeStaticTransforms(root, {
        isDynamic: (object) => object.name === 'SlidingDoor',
    });

    assert.equal(door.matrixAutoUpdate, true, 'isDynamic veto must be honoured');
}

// --- thawing restores movement for the editor ------------------------------
{
    const root = new THREE.Group();
    const child = placedMesh(1, 2, 3);
    root.add(child);
    freezeStaticTransforms(root);

    thawTransforms(child);
    child.position.set(7, 8, 9);
    root.updateMatrixWorld();

    assert.deepEqual(
        worldTranslation(child),
        [7, 8, 9],
        'a thawed object must follow its transform again',
    );
}

// --- thawing reaches descendants so a moved group carries its parts --------
{
    const root = new THREE.Group();
    const group = new THREE.Group();
    const child = placedMesh(0, 1, 0);
    group.add(child);
    group.position.set(5, 0, 0);
    root.add(group);
    freezeStaticTransforms(root);

    thawTransforms(group);
    group.position.set(5, 0, 6);
    root.updateMatrixWorld();

    assert.deepEqual(
        worldTranslation(child),
        [5, 1, 6],
        'children of a thawed group must follow it',
    );
}

// --- the frozen subtree is skipped by the renderer's unforced walk ---------
// Freezing matrixAutoUpdate alone saves nothing: an ancestor that still
// recomposes each frame sets matrixWorldNeedsUpdate, and `force` then cascades
// through every descendant anyway. Pruning the walk is what actually pays.
{
    const root = new THREE.Group();
    const mapChunk = new THREE.Group();
    mapChunk.add(placedMesh(1, 0, 0));
    root.add(mapChunk);

    freezeStaticTransforms(root);

    assert.equal(
        mapChunk.matrixWorldAutoUpdate,
        false,
        'frozen top-level geometry is pruned from the per-frame walk',
    );
    assert.equal(
        root.matrixWorldAutoUpdate,
        true,
        'the root stays walkable so later dynamic children are still updated',
    );

    mapChunk.matrixWorldNeedsUpdate = true;
    root.updateMatrixWorld();
    assert.equal(
        mapChunk.matrixWorldNeedsUpdate,
        true,
        'an unforced update must not descend into pruned geometry',
    );
}

// --- a forced update still reaches frozen geometry -------------------------
// The scene editor relies on this: applyTransforms() calls updateMatrixWorld(true).
{
    const root = new THREE.Group();
    const mapChunk = new THREE.Group();
    mapChunk.add(placedMesh(1, 0, 0));
    root.add(mapChunk);
    freezeStaticTransforms(root);

    mapChunk.matrixWorldNeedsUpdate = true;
    root.updateMatrixWorld(true);
    assert.equal(
        mapChunk.matrixWorldNeedsUpdate,
        false,
        'a forced update must still reach frozen geometry',
    );
}

// --- dynamic children added after freezing are unaffected ------------------
{
    const root = new THREE.Group();
    root.add(placedMesh(1, 0, 0));
    freezeStaticTransforms(root);

    const npc = placedMesh(0, 0, 0, 'Npc');
    root.add(npc);
    npc.position.set(3, 0, 4);
    root.updateMatrixWorld();

    assert.deepEqual(
        worldTranslation(npc),
        [3, 0, 4],
        'objects parented in after the freeze keep normal automatic updates',
    );
}

// --- thawing restores the ancestor chain so the renderer reaches it again --
{
    const root = new THREE.Group();
    const mapChunk = new THREE.Group();
    const child = placedMesh(1, 0, 0);
    mapChunk.add(child);
    root.add(mapChunk);
    freezeStaticTransforms(root);

    thawTransforms(child);
    child.position.set(6, 0, 2);
    root.updateMatrixWorld();

    assert.deepEqual(
        worldTranslation(child),
        [6, 0, 2],
        'thawing must re-open the pruned ancestor chain',
    );
}

// --- wiring: frozen at load, thawed before the editor drags anything -------
{
    const { readFile } = await import('node:fs/promises');
    const mainSource = await readFile(
        new URL('../src/main.js', import.meta.url),
        'utf8',
    );
    const editorSource = await readFile(
        new URL('../src/editor/scene-editor.js', import.meta.url),
        'utf8',
    );

    // Freezing must happen before anything dynamic parents into the map root,
    // otherwise farm-life NPCs and workflow vehicles get frozen along with it.
    const addIndex = mainSource.indexOf('scene.add(currentBgScene);');
    const freezeIndex = mainSource.indexOf('freezeStaticTransforms(currentBgScene)');
    const farmLifeIndex = mainSource.indexOf('new FarmLifeDirector(');
    assert.ok(addIndex > 0 && freezeIndex > addIndex, 'freeze runs once the map is added');
    assert.ok(
        freezeIndex < farmLifeIndex,
        'the map must be frozen before dynamic systems parent into it',
    );

    assert.match(
        editorSource,
        /thawTransforms\(selected\);\s*\n\s*this\.transformControl\.attach\(selected\);/,
        'the editor must thaw an object before TransformControls drags it',
    );
}

console.log(
    'Static transform tests passed: placement preserved, skeletons and dynamic subtrees excluded, thaw restores movement, load/editor wiring verified.',
);

// --- wiring: the scene root must be frozen too ------------------------------
{
    const { readFile } = await import('node:fs/promises');
    const mainSource = await readFile(
        new URL('../src/main.js', import.meta.url),
        'utf8',
    );
    assert.match(
        mainSource,
        /freezeSceneRoot\(scene\)/,
        'without freezing the scene root, freezing the map saves nothing',
    );
}
