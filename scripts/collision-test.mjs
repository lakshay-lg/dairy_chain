import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
    buildColliderFromTriangles,
    buildWorldCollider,
    CapsuleController,
    findWalkableSurfaceY,
    raycastWorldCollider,
} from '../src/core/collision.js';
import { FollowCamera } from '../src/core/follow-camera.js';

function addQuad(triangles, a, b, c, d) {
    triangles.push(...a, ...b, ...c, ...b, ...d, ...c);
}

function makeCollider({ seam = false, wall = false } = {}) {
    const triangles = [];
    if (seam) {
        addQuad(triangles, [-8, 0, -5], [-0.03, 0, -5], [-8, 0, 5], [-0.03, 0, 5]);
        addQuad(triangles, [0.03, 0, -5], [8, 0, -5], [0.03, 0, 5], [8, 0, 5]);
    } else {
        addQuad(triangles, [-8, 0, -5], [8, 0, -5], [-8, 0, 5], [8, 0, 5]);
    }
    if (wall) addQuad(triangles, [2, 0, -3], [2, 3, -3], [2, 0, 3], [2, 3, 3]);
    return buildColliderFromTriangles(new Float32Array(triangles));
}

function player(x = 0, y = 1, z = 0) {
    return { position: { x, y, z } };
}

function fakeInstancedTriangle(includeWorldCollision) {
    const positions = [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 1],
    ];
    const identity = [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ];
    const translated = [...identity];
    translated[12] = 5;
    const mesh = {
        isMesh: true,
        isInstancedMesh: true,
        visible: true,
        userData: { includeWorldCollision },
        count: 2,
        matrixWorld: { elements: identity },
        instanceMatrix: { array: new Float32Array([...identity, ...translated]) },
        geometry: {
            index: null,
            getAttribute(name) {
                if (name !== 'position') return null;
                return {
                    count: positions.length,
                    getX(index) { return positions[index][0]; },
                    getY(index) { return positions[index][1]; },
                    getZ(index) { return positions[index][2]; },
                };
            },
        },
    };
    return {
        updateMatrixWorld() {},
        traverse(callback) { callback(mesh); },
    };
}

// Camera obstruction uses the same indexed triangles as player collision and
// returns the nearest two-sided hit along a finite segment.
{
    const collider = makeCollider({ wall: true });
    assert.equal(
        raycastWorldCollider(collider, { x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 5),
        2,
    );
    assert.equal(
        raycastWorldCollider(collider, { x: 4, y: 1.5, z: 0 }, { x: -2, y: 0, z: 0 }, 5),
        2,
    );
    assert.equal(
        raycastWorldCollider(collider, { x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 1.5),
        null,
    );
}

// FollowCamera consumes the indexed collider directly and does not fall back
// to recursively raycasting the rendered environment when that index exists.
{
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(5, 1.1, 0);
    const controls = {
        target: new THREE.Vector3(0, 1.1, 0),
        addEventListener() {},
    };
    const target = { position: new THREE.Vector3() };
    let legacyRootQueries = 0;
    const followCamera = new FollowCamera({
        camera,
        controls,
        target,
        settings: {
            distance: 5,
            minDistance: 1.2,
            targetHeight: 1.1,
            collisionMargin: 0.25,
            collisionInSharpness: 24,
            collisionOutSharpness: 4,
        },
        getWorldCollider: () => makeCollider({ wall: true }),
        getCollisionRoots: () => {
            legacyRootQueries += 1;
            return [];
        },
    });
    followCamera.update(0.1, new THREE.Vector3());
    assert.equal(legacyRootQueries, 0);
    assert(camera.position.distanceTo(controls.target) < 2.5, 'camera should retract in front of the indexed wall');
}

// A resting capsule should not jitter or gradually sink into a coplanar floor.
{
    const collider = makeCollider();
    const capsule = new CapsuleController();
    const actor = player();
    for (let frame = 0; frame < 240; frame += 1) {
        capsule.update(actor, collider, { x: 0, z: 0 }, 1 / 60);
    }
    assert.equal(capsule.grounded, true);
    assert.ok(actor.position.y > 1 && actor.position.y < 1.04, `unexpected resting height ${actor.position.y}`);
}

// A narrow split between adjacent terrain pieces should not produce a lost-ground fall.
{
    const collider = makeCollider({ seam: true });
    const capsule = new CapsuleController();
    const actor = player(-1);
    for (let frame = 0; frame < 150; frame += 1) {
        capsule.update(actor, collider, { x: 0.016, z: 0 }, 1 / 60);
        assert.ok(actor.position.y > 0.92, `fell at seam on frame ${frame}`);
    }
    assert.ok(actor.position.x > 1);
}

// A large frame movement is adaptively subdivided and cannot tunnel through a thin wall.
{
    const collider = makeCollider({ wall: true });
    const capsule = new CapsuleController();
    const actor = player();
    capsule.update(actor, collider, { x: 0, z: 0 }, 1 / 60);
    capsule.update(actor, collider, { x: 4, z: 0 }, 0.1);
    assert.ok(actor.position.x < 1.7, `tunnelled through wall to x=${actor.position.x}`);
    assert.ok(actor.position.y > 0.95, `lost floor contact at wall: y=${actor.position.y}`);
}

// A saved position below the base plate is recovered before gameplay begins.
{
    const collider = makeCollider();
    const capsule = new CapsuleController();
    const actor = player(0, -12, 0);
    assert.equal(findWalkableSurfaceY(collider, 0, 0, -13), 0);
    assert.equal(capsule.recoverToSurface(actor, collider, { onlyIfBelow: true }), true);
    assert.ok(actor.position.y > 1 && actor.position.y < 1.1, `bad recovered height ${actor.position.y}`);
    capsule.update(actor, collider, { x: 0, z: 0 }, 1 / 60);
    assert.equal(capsule.grounded, true);
}

// Kill-plane recovery must resolve a real surface and never reuse an invalid reset coordinate.
{
    const collider = makeCollider();
    const capsule = new CapsuleController();
    const actor = player(0, -90, 0);
    capsule.reset();
    capsule.update(actor, collider, { x: 0, z: 0 }, 1 / 60);
    assert.ok(actor.position.y > 1 && actor.position.y < 1.1, `kill-plane recovery failed: ${actor.position.y}`);
}

// Static instances authored into the GLB stay collidable after draw-call
// batching, while runtime crop/VFX instances retain the existing skip policy.
{
    const runtimeInstances = buildWorldCollider(fakeInstancedTriangle(false));
    const authoredInstances = buildWorldCollider(fakeInstancedTriangle(true));
    assert.equal(runtimeInstances.triCount, 0);
    assert.equal(authoredInstances.triCount, 2);
    assert.equal(authoredInstances.tris[9], 5);
}

console.log('Collision tests passed: floor stability, seam support, wall blocking, and below-ground spawn recovery.');
