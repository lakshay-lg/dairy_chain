// Sunflowers.js
//
// Procedural, GPU-instanced sunflower field for the farm scene.
// Fits the same "code-driven dynamic asset" pattern as Windmills.js:
// static barn/scene comes from a baked GLB, repeated small props like
// this are generated + instanced in code instead of being separate
// meshes per flower.
//
// Cost profile:
//   - 3 draw calls TOTAL for the whole field (stem+leaves, head, petals),
//     regardless of instance count (was 1 object per flower before).
//   - Wind sway is done entirely in the vertex shader via a single
//     uTime uniform updated once per frame. No per-instance CPU work
//     in the render loop, no matrix recompute for the sway itself.
//   - Each instance gets a random phase + slight scale/rotation baked
//     into its instance matrix (set once at creation) so the field
//     doesn't look like a grid of clones, and a per-instance sway
//     phase attribute so they don't all wave in lockstep.
//
// Usage:
//   import { Sunflowers } from './systems/crops/sunflowers.js';
//   const field = new Sunflowers({ count: 40 });
//   field.scatter(originX, originZ, { rows: 5, cols: 8, spacing: 0.55, jitter: 0.15 });
//   scene.add(field.group);
//   // in render loop:
//   field.update(elapsedTime);

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const STEM_HEIGHT = 1.6;

// Geometry is built in a local frame where the head faces +Y (up), then
// the whole head+petal assembly is tilted forward and lifted to the stem
// top. Petals are slender tapered blades radiating outward in the disc
// plane (two staggered rings), NOT flat boxes. This shape is render-verified.
function buildSunflowerGeometry() {
    const stemLeaf = [];
    const headParts = [];
    const petalParts = [];

    // Stem
    const stem = new THREE.CylinderGeometry(0.03, 0.05, STEM_HEIGHT, 6, 3);
    stem.translate(0, STEM_HEIGHT / 2, 0);
    stemLeaf.push(stem);

    // Leaves: flat tapered blades off the stem
    function leaf(y, yaw, side) {
        const l = new THREE.CylinderGeometry(0.005, 0.10, 0.32, 4, 1);
        l.rotateZ((Math.PI / 2) * side);
        l.translate(0.20 * side, 0, 0);
        l.rotateZ(side * 0.5);
        l.rotateY(yaw);
        l.scale(1, 1, 0.35); // flatten into a blade
        l.translate(0, y, 0);
        return l;
    }
    stemLeaf.push(leaf(0.5, 0.3, 1));
    stemLeaf.push(leaf(0.8, 2.4, -1));

    // Center disc (brown) + low dome for seed-head roundness
    const disc = new THREE.CylinderGeometry(0.17, 0.19, 0.06, 14, 1);
    headParts.push(disc);
    const dome = new THREE.SphereGeometry(0.17, 14, 5, 0, Math.PI * 2, 0, Math.PI * 0.4);
    dome.scale(1, 0.45, 1);
    dome.translate(0, 0.03, 0);
    headParts.push(dome);

    // Petals: slender tapered rays radiating outward in the XZ plane.
    function ring(count, radius, length, width, tilt, phaseOff) {
        for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2 + phaseOff;
            const p = new THREE.CylinderGeometry(0.005, width, length, 4, 1);
            p.rotateZ(Math.PI / 2);                 // length now along X
            p.translate(radius + length / 2, 0, 0); // base at disc edge
            p.scale(1, 0.25, 1);                    // flatten into a petal
            p.rotateZ(tilt);                        // lift outer tip
            p.rotateY(a);                           // place around ring
            petalParts.push(p);
        }
    }
    ring(18, 0.15, 0.40, 0.055, 0.10, 0);
    ring(18, 0.13, 0.32, 0.05, 0.20, Math.PI / 18);

    let headGeo = mergeGeometries(headParts, false);
    let petalsGeo = mergeGeometries(petalParts, false);

    // Tilt head forward+up, then lift to stem top. Both head and petals get
    // the same transform so they stay aligned as one face.
    const tilt = new THREE.Matrix4().makeRotationX(-0.32);
    const lift = new THREE.Matrix4().makeTranslation(0, STEM_HEIGHT, 0);
    const m = new THREE.Matrix4().multiplyMatrices(lift, tilt);
    headGeo.applyMatrix4(m);
    petalsGeo.applyMatrix4(m);

    return {
        stemLeafGeo: mergeGeometries(stemLeaf, false),
        headGeo,
        petalsGeo,
    };
}

// Injects a cheap wind-sway into a material's vertex shader.
// Bends vertices increasingly with height (vWorldY-ish, here just local y
// since each flower's own stem base is at y=0), using a per-instance phase
// attribute so instances don't sway in unison.
function applyWindSway(material, { strength = 0.06, speed = 1.4 } = {}) {
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = { value: 0 };
        shader.uniforms.uWindStrength = { value: strength };
        shader.uniforms.uWindSpeed = { value: speed };
        material.userData.shader = shader;

        shader.vertexShader = shader.vertexShader
            .replace(
                '#include <common>',
                `
        #include <common>
        attribute float swayPhase;
        attribute float swayScale;
        uniform float uTime;
        uniform float uWindStrength;
        uniform float uWindSpeed;
        `
            )
            .replace(
                '#include <begin_vertex>',
                `
        #include <begin_vertex>
        {
          // Bend increases with height along the flower's local Y (stem base = 0).
          float heightFactor = clamp(position.y / ${STEM_HEIGHT.toFixed(2)}, 0.0, 1.0);
          heightFactor = heightFactor * heightFactor; // ease-in, stem base stays planted
          float wave = sin(uTime * uWindSpeed + swayPhase);
          float sway = wave * uWindStrength * heightFactor * swayScale;
          transformed.x += sway;
          transformed.z += sway * 0.6;
        }
        `
            );
    };
    // MeshStandardMaterial/Lambert cache shader programs by a hash; onBeforeCompile
    // customized materials need this so three doesn't reuse an uncustomized cache entry.
    material.customProgramCacheKey = () => 'sunflowerWindSway';
}

export class Sunflowers {
    constructor({ count = 40, windStrength = 0.06, windSpeed = 1.4 } = {}) {
        this.count = count;
        this.group = new THREE.Group();
        this.group.name = 'SunflowerField';

        const { stemLeafGeo, headGeo, petalsGeo } = buildSunflowerGeometry();

        this.stemMat = new THREE.MeshStandardMaterial({ color: 0x3f7d32, roughness: 0.9, flatShading: true });
        this.headMat = new THREE.MeshStandardMaterial({ color: 0x4a2c17, roughness: 0.95, flatShading: true });
        this.petalMat = new THREE.MeshStandardMaterial({ color: 0xf5c518, roughness: 0.6, flatShading: true });

        applyWindSway(this.stemMat, { strength: windStrength, speed: windSpeed });
        applyWindSway(this.headMat, { strength: windStrength, speed: windSpeed });
        applyWindSway(this.petalMat, { strength: windStrength, speed: windSpeed });

        this.stemMesh = new THREE.InstancedMesh(stemLeafGeo, this.stemMat, count);
        this.headMesh = new THREE.InstancedMesh(headGeo, this.headMat, count);
        this.petalMesh = new THREE.InstancedMesh(petalsGeo, this.petalMat, count);

        for (const m of [this.stemMesh, this.headMesh, this.petalMesh]) {
            // Small alpha-like foliage is intentionally excluded from the
            // directional shadow pass; the plants still receive ground shadow.
            m.castShadow = false;
            m.receiveShadow = true;
            m.instanceMatrix.setUsage(THREE.StaticDrawUsage); // matrices set once at scatter time, not per frame
            this.group.add(m);
        }

        // Per-instance sway phase + scale, shared across the three meshes
        // since they must animate together as one flower.
        const swayPhase = new Float32Array(count);
        const swayScale = new Float32Array(count);
        for (let i = 0; i < count; i++) {
            swayPhase[i] = Math.random() * Math.PI * 2;
            swayScale[i] = 0.75 + Math.random() * 0.5;
        }
        for (const geo of [stemLeafGeo, headGeo, petalsGeo]) {
            geo.setAttribute('swayPhase', new THREE.InstancedBufferAttribute(swayPhase, 1));
            geo.setAttribute('swayScale', new THREE.InstancedBufferAttribute(swayScale, 1));
        }

        this._dummy = new THREE.Object3D();
        this._placed = 0;
    }

    // Scatter `count` flowers in a jittered grid starting at (originX, originZ).
    // rotation is randomized per-instance; y-scale varies slightly for a
    // less uniform field.
    scatter(originX, originZ, { rows = 5, cols = 8, spacing = 0.5, jitter = 0.15, offsetY = 0.0 } = {}) {
        let i = 0;
        for (let r = 0; r < rows && i < this.count; r++) {
            for (let c = 0; c < cols && i < this.count; c++) {
                const x = originX + c * spacing + (Math.random() - 0.5) * jitter;
                const z = originZ + r * spacing + (Math.random() - 0.5) * jitter;
                const scale = 0.85 + Math.random() * 0.3;
                const rotY = Math.random() * Math.PI * 2;

                this._dummy.position.set(x, offsetY, z);
                this._dummy.rotation.set(0, rotY, 0);
                this._dummy.scale.set(scale, scale * (0.9 + Math.random() * 0.2), scale);
                this._dummy.updateMatrix();

                this.stemMesh.setMatrixAt(i, this._dummy.matrix);
                this.headMesh.setMatrixAt(i, this._dummy.matrix);
                this.petalMesh.setMatrixAt(i, this._dummy.matrix);
                i++;
            }
        }
        this._placed = i;
        this.stemMesh.count = i;
        this.headMesh.count = i;
        this.petalMesh.count = i;
        this.stemMesh.instanceMatrix.needsUpdate = true;
        this.headMesh.instanceMatrix.needsUpdate = true;
        this.petalMesh.instanceMatrix.needsUpdate = true;
        return this;
    }

    // Call once per frame with elapsed time in seconds.
    update(elapsedTime) {
        for (const mat of [this.stemMat, this.headMat, this.petalMat]) {
            const shader = mat.userData.shader;
            if (shader) shader.uniforms.uTime.value = elapsedTime;
        }
    }

    dispose() {
        for (const m of [this.stemMesh, this.headMesh, this.petalMesh]) {
            m.geometry.dispose();
            m.material.dispose();
        }
    }
}
