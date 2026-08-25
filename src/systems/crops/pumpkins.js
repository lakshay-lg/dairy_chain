// Pumpkins.js
//
// Procedural, GPU-instanced pumpkin patch for the farm scene.
// Same "code-driven dynamic asset" pattern as Sunflowers.js / Windmills.js:
// the static scene comes from a baked GLB, repeated props like these are
// generated + instanced in code.
//
// Unlike the sunflowers, pumpkins are STATIC - no wind sway. They're heavy
// fruit resting on the ground, so a bending/bobbing shader would read as
// jelly, not a gourd. That also makes them cheaper.
//
// Cost profile:
//   - 2 draw calls TOTAL for the whole patch (body, stem), regardless of
//     instance count.
//   - No per-frame work at all: matrices are set once at scatter() time and
//     never touched again. There is no update() to call.
//
// Usage:
//   import { Pumpkins } from './systems/crops/pumpkins.js';
//   const patch = new Pumpkins({ count: 40 });
//   patch.scatter(originX, originZ, { rows: 5, cols: 8, spacing: 0.7, jitter: 0.2 });
//   scene.add(patch.group);
//   // no render-loop call needed.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const BODY_RADIUS = 0.32;
const SQUASH = 0.68; // vertical scale; <1 = squashed/wide pumpkin

// Body faces +Y, rests with its base at y=0. Built once, shared across all
// instances. Body and stem are separate geometries so they can carry
// different materials (orange / green) => 2 draw calls when instanced.
function buildPumpkinGeometry() {
    // Body: sphere squashed on Y, lifted so it sits ON the ground.
    const body = new THREE.SphereGeometry(BODY_RADIUS, 12, 8);
    body.scale(1.0, SQUASH, 1.0);
    body.translate(0, BODY_RADIUS * SQUASH, 0);

    // Stem: short tapered nub, slightly leaned, sitting at the top of the body.
    const stem = new THREE.CylinderGeometry(0.03, 0.05, 0.16, 5, 1);
    stem.translate(0, 0.08, 0);
    stem.rotateZ(0.25);
    stem.translate(0, BODY_RADIUS * SQUASH * 2 - 0.02, 0);

    return {
        bodyGeo: mergeGeometries([body], false),
        stemGeo: mergeGeometries([stem], false),
    };
}

export class Pumpkins {
    constructor({ count = 40 } = {}) {
        this.count = count;
        this.group = new THREE.Group();
        this.group.name = 'PumpkinPatch';

        const { bodyGeo, stemGeo } = buildPumpkinGeometry();

        this.bodyMat = new THREE.MeshStandardMaterial({ color: 0xe8791e, roughness: 0.85, flatShading: true });
        this.stemMat = new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.9, flatShading: true });

        this.bodyMesh = new THREE.InstancedMesh(bodyGeo, this.bodyMat, count);
        this.stemMesh = new THREE.InstancedMesh(stemGeo, this.stemMat, count);

        for (const m of [this.bodyMesh, this.stemMesh]) {
            m.castShadow = false;
            m.receiveShadow = true;
            m.instanceMatrix.setUsage(THREE.StaticDrawUsage);
            this.group.add(m);
        }

        this._dummy = new THREE.Object3D();
        this._placed = 0;
    }

    // Scatter `count` pumpkins in a jittered grid starting at (originX, originZ).
    // Each gets a random Y-rotation and slight scale variation. Body and stem
    // share the same per-instance matrix so the stem stays planted on its
    // pumpkin. A small independent stem tilt is baked into the geometry, not
    // per-instance, to keep this to 2 draw calls.
    scatter(originX, originZ, { rows = 5, cols = 8, spacing = 0.7, jitter = 0.2, offsetY = 0.0 } = {}) {
        let i = 0;
        for (let r = 0; r < rows && i < this.count; r++) {
            for (let c = 0; c < cols && i < this.count; c++) {
                const x = originX + c * spacing + (Math.random() - 0.5) * jitter;
                const z = originZ + r * spacing + (Math.random() - 0.5) * jitter;
                const s = 0.8 + Math.random() * 0.45; // vary size for a natural patch
                const rotY = Math.random() * Math.PI * 2;

                this._dummy.position.set(x, offsetY, z);
                this._dummy.rotation.set(0, rotY, 0);
                // slight non-uniform squash variation so they aren't identical
                this._dummy.scale.set(s * (0.95 + Math.random() * 0.2), s, s * (0.95 + Math.random() * 0.2));
                this._dummy.updateMatrix();

                this.bodyMesh.setMatrixAt(i, this._dummy.matrix);
                this.stemMesh.setMatrixAt(i, this._dummy.matrix);
                i++;
            }
        }
        this._placed = i;
        this.bodyMesh.count = i;
        this.stemMesh.count = i;
        this.bodyMesh.instanceMatrix.needsUpdate = true;
        this.stemMesh.instanceMatrix.needsUpdate = true;
        return this;
    }

    dispose() {
        for (const m of [this.bodyMesh, this.stemMesh]) {
            m.geometry.dispose();
            m.material.dispose();
        }
    }
}
