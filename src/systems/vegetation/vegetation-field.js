// Runtime vegetation. Owns the instance list and renders it as chunked
// InstancedMesh buckets.
//
// Two materials serve the entire system, so draw calls scale with chunks,
// variants and LODs in view — never with the number of species.

import * as THREE from 'three';
import { SPECIES_PRESETS } from './species-presets.js';
import { buildSpecies } from './vegetation-generator.js';

export const CHUNK_SIZE = 80;
// An instance must cross a boundary by this fraction of the boundary distance
// before it demotes, so one sitting exactly on a threshold cannot flip tier on
// every re-bucket.
export const LOD_HYSTERESIS = 0.15;
// Below this camera movement nothing is re-bucketed. Above it, every live
// bucket's instanceMatrix (and, when the instance list itself changed,
// instanceColor) is fully rewritten and re-uploaded — at walking speed that
// is roughly 1-2 Hz, which is why acquireBucket() sets DynamicDrawUsage
// rather than StaticDrawUsage on instanceMatrix.
export const REBUCKET_DISTANCE = 3;
// How many prisms rebuildCollider() marches along a barrier species' local X
// axis (see `collider.span` in species-presets.js). 3 prisms of the hedge's
// 0.55 radius spaced over its 2.2 canopy.along run overlap slightly and form
// a continuous wall rather than a string of separate posts.
export const SPAN_PRISMS = 3;

// Distances were originally chosen before the generator existed, assuming
// trees ~7.6 units tall. Built trees actually measure 10.6-14.6 units, so at
// the old d01=40 a tree still filled roughly a quarter of screen height and
// the LOD0->LOD1 swap happened in plain view. These values preserve the same
// ratios between tiers, scaled up so the swap happens further from camera.
export const TIER_SETTINGS = Object.freeze({
    0: Object.freeze({ variants: 3, wind: true, d01: 70, d12: 140, cull: 260, foliageShadows: true }),
    1: Object.freeze({ variants: 2, wind: true, d01: 52, d12: 105, cull: 195, foliageShadows: false }),
    2: Object.freeze({ variants: 2, wind: false, d01: 35, d12: 75, cull: 145, foliageShadows: false }),
});

// Mirrors selectFacilityMinimumLOD() in systems/environment/facility-lod.js.
export function selectVegetationTier() {
    const memory = navigator.deviceMemory;
    if (Number.isFinite(memory) && memory <= 2) return 2;
    if (Number.isFinite(memory) && memory <= 4) return 1;
    return 0;
}

// Sway phase comes from instanceMatrix, not from a per-instance attribute:
// geometries are shared across chunks, so a geometry-level instanced attribute
// would be shared with mismatched counts. Amplitude comes from the baked,
// non-instanced swayWeight attribute, which shares correctly and lets a fern
// bend along its whole length while a tree trunk stays rigid.
//
// Only ever applied to foliageMaterial (see the constructor), so foliage
// shadows do NOT sway: the shadow pass renders with MeshDepthMaterial, which
// this function never touches and three provides no hook to patch. A cosmetic
// limitation worth recording so it is not rediscovered as a bug — a plant's
// cast shadow stays rigid while its canopy waves above it.
//
// Exported solely so the customProgramCacheKey invariant is directly
// testable against two different `strength` values in isolation, without
// needing two full VegetationField instances sharing one renderer.
export function applyWindSway(material, strength) {
    material.userData.shader = null;
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = { value: 0 };
        shader.uniforms.uWindStrength = { value: strength };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `
                #include <common>
                uniform float uTime;
                uniform float uWindStrength;
                attribute float swayWeight;
            `)
            .replace('#include <begin_vertex>', `
                #include <begin_vertex>
                #ifdef USE_INSTANCING
                    float swayPhase = instanceMatrix[3][0] * 0.35 + instanceMatrix[3][2] * 0.27;
                #else
                    float swayPhase = 0.0;
                #endif
                float swayAmp = uWindStrength * swayWeight;
                transformed.x += sin(uTime * 1.25 + swayPhase) * swayAmp;
                transformed.z += cos(uTime * 0.95 + swayPhase * 1.3) * swayAmp * 0.6;
            `);
        material.userData.shader = shader;
    };
    // Without this three reuses an uncustomised cached program for any material
    // with the same parameter hash. See sunflowers.js:142-144.
    material.customProgramCacheKey = () => `vegetationWind:${strength}`;
}

let nextInstanceId = 1;

export class VegetationField {
    constructor(root, { tier = selectVegetationTier(), onColliderChanged = () => {} } = {}) {
        this.root = root;
        this.tier = tier;
        this.settings = TIER_SETTINGS[tier] ?? TIER_SETTINGS[0];
        this.onColliderChanged = onColliderChanged;

        this.instances = new Map();   // id -> instance record
        this.speciesCache = new Map(); // `${speciesId}:${variant}` -> buildSpecies result
        this.buckets = new Map();      // bucketKey -> InstancedMesh
        this.dirty = true;
        // 'auto' | 'lod0' — see setLodMode(). LOD is opt-in so plant detail
        // stays consistent unless the user explicitly enables distance tiers.
        this.lodMode = 'lod0';
        this.lastCamera = new THREE.Vector3(0, 0, 0);
        this.forceRebucket = true;
        this._dummy = new THREE.Object3D();
        this._color = new THREE.Color();

        this.group = new THREE.Group();
        this.group.name = 'VegetationField';
        // Instanced foliage must never be pickable as a scene item or eaten by
        // the terrain raycast used for placement.
        this.group.userData.sceneEditorOwned = true;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        root.add(this.group);

        this.barkMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
        this.foliageMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
        if (this.settings.wind) applyWindSway(this.foliageMaterial, 0.11);

        // One merged invisible mesh carries every trunk collider. Configured
        // exactly like the MCC interior's COLLIDER_* meshes — visible object,
        // invisible material, collision enabled — so buildWorldCollider picks
        // it up with no changes to collision.js.
        this.colliderMaterial = new THREE.MeshBasicMaterial({ visible: false });
        this.colliderMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.colliderMaterial);
        this.colliderMesh.name = 'VegetationTrunkColliders';
        this.colliderMesh.visible = true;
        this.colliderMesh.userData.ignoreCollision = false;
        this.colliderMesh.userData.ignoreEditorSelection = true;
        this.colliderMesh.castShadow = false;
        this.colliderMesh.receiveShadow = false;
        this.group.add(this.colliderMesh);
    }

    speciesFor(speciesId, variant) {
        const preset = SPECIES_PRESETS[speciesId];
        if (!preset) return null;
        // A world authored on desktop can reference variant 2 on a 2-variant
        // phone. Fold rather than fail.
        const resolved = variant % this.settings.variants;
        const key = `${speciesId}:${resolved}`;
        let built = this.speciesCache.get(key);
        if (!built) {
            built = buildSpecies(preset, hashSeed(speciesId, resolved));
            this.speciesCache.set(key, built);
        }
        return built;
    }

    addInstance(spec) {
        const preset = SPECIES_PRESETS[spec.speciesId];
        if (!preset) return null;
        const id = nextInstanceId;
        nextInstanceId += 1;
        this.instances.set(id, {
            id,
            speciesId: spec.speciesId,
            variant: Number.isInteger(spec.variant) ? spec.variant : 0,
            x: spec.x, y: spec.y, z: spec.z,
            yaw: spec.yaw ?? 0,
            sx: spec.sx ?? 1, sy: spec.sy ?? 1, sz: spec.sz ?? 1,
            tint: Number.isFinite(spec.tint) ? spec.tint : 0xffffff,
        });
        this.dirty = true;
        return id;
    }

    removeInstance(id) {
        const existed = this.instances.delete(id);
        if (existed) this.dirty = true;
        return existed;
    }

    getInstance(id) {
        return this.instances.get(id) ?? null;
    }

    updateInstance(id, patch) {
        const instance = this.instances.get(id);
        if (!instance) return false;
        Object.assign(instance, patch);
        this.dirty = true;
        return true;
    }

    instanceCount() {
        return this.instances.size;
    }

    toJSON() {
        const instances = [];
        for (const i of this.instances.values()) {
            instances.push([i.speciesId, round(i.x), round(i.y), round(i.z),
                round(i.yaw), round(i.sx), round(i.sy), round(i.sz), i.tint, i.variant]);
        }
        return { instances };
    }

    load(data) {
        this.instances.clear();
        for (const row of data?.instances ?? []) {
            const [speciesId, x, y, z, yaw, sx, sy, sz, tint, variant] = row;
            this.addInstance({ speciesId, x, y, z, yaw, sx, sy, sz, tint, variant });
        }
        this.dirty = true;
    }

    clear() {
        this.instances.clear();
        this.dirty = true;
    }

    dispose() {
        // dispose(), not just removeFromParent(): in three 0.160 the
        // instanceMatrix/instanceColor GPU buffers are released only via the
        // 'dispose' event, which removeFromParent() never dispatches. Without
        // this every bucket's VBOs leak until GC of the whole renderer.
        for (const mesh of this.buckets.values()) {
            mesh.removeFromParent();
            mesh.dispose();
        }
        this.buckets.clear();
        for (const built of this.speciesCache.values()) {
            for (const lod of ['lod0', 'lod1', 'lod2']) {
                built[lod].bark?.dispose();
                built[lod].foliage?.dispose();
            }
        }
        this.speciesCache.clear();
        this.instances.clear();
        this.barkMaterial.dispose();
        this.foliageMaterial.dispose();
        this.colliderMesh.geometry.dispose();
        this.colliderMaterial.dispose();
        this.group.removeFromParent();
    }

    chunkKeyFor(x, z) {
        return `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
    }

    // 'auto' = the three distance-driven tiers. 'lod0' = everything still
    // inside the cull radius renders at full detail. Debug only; not persisted,
    // because it describes how the world is being measured, not what it is.
    setLodMode(mode) {
        const next = mode === 'lod0' ? 'lod0' : 'auto';
        if (next === this.lodMode) return;
        this.lodMode = next;
        // The instance list is unchanged, so `dirty` would be wrong here — but
        // every instance's tier just became stale, so a rebucket is required.
        this.forceRebucket = true;
    }

    // Vegetation-only counters, to isolate this system's contribution from the
    // whole-scene renderer.info figures in the Performance folder.
    getDebugState() {
        let buckets = 0;
        let drawnInstances = 0;
        const perLod = [0, 0, 0];
        for (const mesh of this.buckets.values()) {
            if (mesh.count === 0) continue;
            buckets += 1;
            drawnInstances += mesh.count;
            const lod = Number(mesh.name.split(':')[2]);
            if (perLod[lod] !== undefined) perLod[lod] += mesh.count;
        }
        return {
            lodMode: this.lodMode,
            instances: this.instances.size,
            buckets,
            // Counts parts, so a species with both bark and foliage is counted
            // twice — this is a relative gauge, not a headcount.
            drawnInstances,
            atLod0: perLod[0],
            atLod1: perLod[1],
            atLod2: perLod[2],
        };
    }

    // `currentLod` is the tier this instance held at the last re-bucket. An
    // instance only demotes to a cheaper tier once it is LOD_HYSTERESIS beyond
    // the boundary, so one sitting on a threshold cannot flutter.
    lodFor(distance, currentLod) {
        const { d01, d12, cull } = this.settings;
        const slack = 1 + LOD_HYSTERESIS;
        // An already-culled instance (-1) must re-enter at the plain cull
        // distance, while a visible one holds out to cull * slack. That single
        // comparison covers both directions; a separate `currentLod === -1`
        // check after it would be unreachable, because this line already
        // returns for that case.
        if (distance > cull * (currentLod === -1 ? 1 : slack)) return -1;
        // Debug A/B: force every still-visible instance to full detail, to
        // measure what the LOD system is actually buying. Deliberately placed
        // AFTER the cull test so distance culling still applies — skipping that
        // too would render the whole map and measure something other than LOD.
        // The suite's culled-count assertion is what catches this being moved.
        if (this.lodMode === 'lod0') return 0;
        const bound01 = currentLod > 0 ? d01 / slack : d01;
        const bound12 = currentLod > 1 ? d12 / slack : d12;
        if (distance <= bound01) return 0;
        if (distance <= bound12) return 1;
        return 2;
    }

    // Chunked, LOD-aware bucketing: one InstancedMesh per (chunk, species,
    // lod, variant, part). Distant chunks collapse to cheap LODs and instances
    // beyond cull are dropped entirely, and because each chunk is spatially
    // compact its bounding sphere lets the renderer frustum-cull whole chunks.
    rebucket() {
        this.rebucketCount = (this.rebucketCount ?? 0) + 1;
        // Captured before any code below can change it, so it reflects
        // exactly what caused THIS rebucket: an edit (add/remove/update), not
        // a camera-only re-bucket.
        // NOTE: a prior version gated instanceColor.needsUpdate on
        // listChanged, reasoning that tints only change when the instance
        // list does. That's wrong: bucket *membership* — which instance
        // occupies which buffer index — also changes on a pure camera-move
        // rebucket, since lodFor() is distance-based and runs every
        // rebucket(). acquireBucket() reuses a mesh (rather than allocating
        // fresh, which uploads unconditionally) whenever the new list fits
        // within its previously allocated capacity, so a bucket that shrinks
        // and later regrows with a *different* set of instances can reuse an
        // index whose GPU-side color buffer never gets re-uploaded, leaving
        // a stale tint. Do not reintroduce the listChanged gate here.
        const listChanged = this.dirty;
        for (const mesh of this.buckets.values()) mesh.count = 0;

        const cameraPos = this.lastCamera;
        const groups = new Map();
        for (const instance of this.instances.values()) {
            const dx = instance.x - cameraPos.x;
            const dz = instance.z - cameraPos.z;
            const dy = instance.y - cameraPos.y;
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const lod = this.lodFor(distance, instance._lod ?? 0);
            instance._lod = lod;
            if (lod === -1) continue; // beyond cull: not emitted at all
            const variant = instance.variant % this.settings.variants;
            const key = `${this.chunkKeyFor(instance.x, instance.z)}:${instance.speciesId}:${lod}:${variant}`;
            let list = groups.get(key);
            if (!list) { list = []; groups.set(key, list); }
            list.push(instance);
        }

        for (const [key, list] of groups) {
            const [, speciesId, lodText, variantText] = key.split(':');
            const built = this.speciesFor(speciesId, Number(variantText));
            if (!built) continue;
            for (const part of ['bark', 'foliage']) {
                const geometry = built[`lod${lodText}`][part];
                if (!geometry) continue;
                // Bucket name embeds the LOD at index 2, which the test reads.
                const mesh = this.acquireBucket(`${key}:${part}`, geometry, part, list.length);
                for (let i = 0; i < list.length; i += 1) {
                    const instance = list[i];
                    this._dummy.position.set(instance.x, instance.y, instance.z);
                    this._dummy.rotation.set(0, instance.yaw, 0);
                    this._dummy.scale.set(instance.sx, instance.sy, instance.sz);
                    this._dummy.updateMatrix();
                    mesh.setMatrixAt(i, this._dummy.matrix);
                    mesh.setColorAt(i, this._color.setHex(instance.tint));
                }
                mesh.count = list.length;
                mesh.userData.ids = list.map((instance) => instance.id);
                mesh.instanceMatrix.needsUpdate = true;
                if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
                mesh.computeBoundingSphere();
            }
        }

        // A bucket that resolved to 0 instances this pass is dead until some
        // future instance re-enters its exact (chunk, species, lod, variant)
        // key, which may be never. Left alone it still costs a frustum test
        // and a setProgram every frame — measured 722 buckets with 653
        // permanently empty after a camera walk. dispose() releases its GPU
        // buffers (see the comment in dispose()); this is the other half of
        // that same leak, for buckets that go empty rather than get replaced.
        for (const [key, mesh] of this.buckets) {
            if (mesh.count === 0) {
                mesh.removeFromParent();
                mesh.dispose();
                this.buckets.delete(key);
            }
        }
        this.dirty = false;
    }

    acquireBucket(key, geometry, part, capacity) {
        let mesh = this.buckets.get(key);
        // InstancedMesh capacity is fixed at construction, so a bucket that has
        // outgrown its allocation is replaced rather than resized.
        if (mesh && mesh.instanceMatrix.count < capacity) {
            mesh.removeFromParent();
            mesh.dispose();
            this.buckets.delete(key);
            mesh = null;
        }
        if (!mesh) {
            const material = part === 'bark' ? this.barkMaterial : this.foliageMaterial;
            mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, capacity));
            mesh.name = `Vegetation_${key}`;
            mesh.castShadow = part === 'bark' ? true : this.settings.foliageShadows;
            mesh.receiveShadow = true;
            // Every live bucket's matrix is rewritten on every rebucket this
            // instance's chunk/lod participates in (see REBUCKET_DISTANCE),
            // not merely at authoring time, so DynamicDrawUsage is the honest
            // hint — StaticDrawUsage promises the driver a buffer that in
            // practice gets re-uploaded at ~1-2 Hz while walking.
            mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            mesh.userData.ignoreCollision = true;
            mesh.userData.ignoreEditorSelection = true;
            mesh.userData.ids = [];
            this.buckets.set(key, mesh);
            this.group.add(mesh);
        }
        return mesh;
    }

    // Maps an InstancedMesh hit back to the instance that produced it.
    raycast(raycaster) {
        const meshes = [...this.buckets.values()].filter((mesh) => mesh.count > 0);
        const hits = raycaster.intersectObjects(meshes, false);
        for (const hit of hits) {
            const id = hit.object.userData.ids?.[hit.instanceId];
            if (id != null) return { id, point: hit.point.clone() };
        }
        return null;
    }

    // 12 triangles per collidable trunk: a 6-sided prism, sides only. The
    // player cannot reach the top, so caps would be wasted.
    rebuildCollider() {
        const SIDES = 6;
        // A hexagon's flat faces sit closer to its center than its vertices
        // do, by a factor of cos(pi/SIDES) = cos(30deg) = 0.866. Placing
        // vertices at exactly collider.radius therefore leaves the prism's
        // flat faces inside the true trunk radius for most species (measured
        // -0.41% for broadleaf's approved radiusScale of 1.15) — a player
        // grazing a flat face would clip solid bark, the exact defect this
        // task exists to prevent. Scaling the vertex radius up by the inverse
        // of that factor makes collider.radius the guaranteed worst-case
        // (apothem) clearance in every direction, not just at the 6 vertices.
        const APOTHEM_FACTOR = 1 / Math.cos(Math.PI / SIDES);
        const positions = [];
        for (const instance of this.instances.values()) {
            const built = this.speciesFor(instance.speciesId, instance.variant);
            const collider = built?.collider;
            if (!collider) continue;
            const horizontal = Math.max(Math.abs(instance.sx), Math.abs(instance.sz));
            const radius = collider.radius * horizontal * APOTHEM_FACTOR;
            const height = collider.height * Math.abs(instance.sy);
            const low = instance.y;
            const high = instance.y + height;

            // A hedge cannot be represented by a single prism: it is long in
            // local X (canopy.along) and thin in Z, so one prism is either too
            // narrow to block the run's ends or wide enough to wall off a much
            // bigger radius than the visible hedge — an invisible wall far
            // thicker than the plant. `collider.span` (set only for such
            // species) instead marches SPAN_PRISMS prisms along the
            // instance's local X axis, evenly spaced across the run and
            // scaled by the instance's own horizontal scale, so consecutive
            // prisms overlap slightly and the run reads as one continuous
            // barrier rather than a string of separate posts a player can
            // slip between.
            const span = (collider.span ?? 0) * Math.abs(instance.sx);
            const centerCount = span > 0 ? SPAN_PRISMS : 1;
            for (let c = 0; c < centerCount; c += 1) {
                const along = centerCount > 1 ? (c / (centerCount - 1) - 0.5) * span : 0;
                // Local +X rotated by the instance's yaw (matches the
                // rotation the dummy object applies in rebucket()).
                const cx = instance.x + Math.cos(instance.yaw) * along;
                const cz = instance.z - Math.sin(instance.yaw) * along;
                for (let i = 0; i < SIDES; i += 1) {
                    const a0 = instance.yaw + (i / SIDES) * Math.PI * 2;
                    const a1 = instance.yaw + ((i + 1) / SIDES) * Math.PI * 2;
                    const x0 = cx + Math.cos(a0) * radius;
                    const z0 = cz + Math.sin(a0) * radius;
                    const x1 = cx + Math.cos(a1) * radius;
                    const z1 = cz + Math.sin(a1) * radius;
                    positions.push(
                        x0, low, z0, x1, low, z1, x1, high, z1,
                        x0, low, z0, x1, high, z1, x0, high, z0,
                    );
                }
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        // No computeVertexNormals(): this mesh is permanently invisible
        // (material.visible = false) and collision.js reads only the
        // `position` attribute, so normals would be unused bytes.
        geometry.computeBoundingSphere();
        this.colliderMesh.geometry.dispose();
        this.colliderMesh.geometry = geometry;
        this.onColliderChanged();
    }

    update({ camera, time = 0 } = {}) {
        if (this.settings.wind) {
            const shader = this.foliageMaterial.userData.shader;
            if (shader) shader.uniforms.uTime.value = time;
        }
        if (!camera) return;
        const moved = camera.position.distanceTo(this.lastCamera);
        if (!this.dirty && !this.forceRebucket && moved < REBUCKET_DISTANCE) return;
        const listChanged = this.dirty;
        this.forceRebucket = false;
        this.lastCamera.copy(camera.position);
        this.rebucket();
        // Colliders depend only on the instance list, never on the camera, so
        // they are rebuilt on edits and not on movement.
        if (listChanged) this.rebuildCollider();
    }
}

function round(value) {
    return Math.round(value * 1000) / 1000;
}

// Stable per-(species, variant) seed so a variant looks the same in every
// scene and across reloads.
function hashSeed(speciesId, variant) {
    let hash = 2166136261 ^ variant;
    for (let i = 0; i < speciesId.length; i += 1) {
        hash ^= speciesId.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}
