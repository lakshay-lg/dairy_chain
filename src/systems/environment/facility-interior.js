import * as THREE from 'three';
import { FacilityInteriorVisualEnhancement } from './facility-interior-visuals.js';

// Facility interiors are separate ENVIRONMENTS, not facility LODs.
//
// Facility exteriors stay children of the main map, managed by
// MainMapFacilitySystem in facility-lod.js, and keep their distance-based
// streaming. This module deliberately does not touch that. An interior is
// never parented to the exterior facility root or its THREE.LOD, and is never
// loaded because the player walked near the building — only an explicit
// door interaction brings it in.
//
// Every interior has one complete visual asset. LOD belongs to the exterior
// facility system only: once the player enters a room, no reduced proxy scene
// can be selected by graphics quality or distance. Loading begins only after
// the player presses the door interaction key; proximity merely shows a prompt.

const COLLIDER_PREFIXES = ['COLLIDER_', 'COL_MPP_'];
const RESERVED_PREFIXES = ['COLLIDER_', 'COL_MPP_', 'TRIGGER_', 'PIVOT_', 'DISPLAY_'];
const DEFAULT_CONTRACT = Object.freeze({
    spawnAnchor: 'MCC_INTERIOR_SPAWN_MAIN',
    exitTrigger: 'TRIGGER_MCC_INTERIOR_EXIT',
    exteriorEntryTrigger: 'MCC_GATE_ENTRY_TRIGGER',
    exteriorReturnAnchor: 'MCC_EXTERIOR_RETURN_MAIN',
    exteriorDoorPosition: null,
    facilityLabel: 'Facility',
    hiddenExteriorNames: Object.freeze([]),
    disabledExteriorColliderNames: Object.freeze([]),
    interactionPrefixes: Object.freeze(['MCC_']),
    focusPrefixes: Object.freeze([]),
    screenPrefixes: Object.freeze(['DISPLAY_']),
    spawnPosition: null,
    spawnLookAt: null,
    spawnOffset: Object.freeze([0, 0, 0]),
    entryCameraOffset: null,
    exteriorExitPosition: null,
    exteriorExitLookAt: null,
    exteriorExitRequiresCompletedFlow: false,
    exitTriggerPosition: null,
    openPassages: Object.freeze([]),
    hiddenVisualNames: Object.freeze([]),
    hiddenVisualSuffixes: Object.freeze([]),
    disabledColliderNames: Object.freeze([]),
    colliderAllowlist: null,
    visualColliderNames: Object.freeze([]),
    runtimeColliders: Object.freeze([]),
});

function isCollider(object) {
    return COLLIDER_PREFIXES.some((prefix) => object.name.startsWith(prefix)) ||
        object.userData.assetRole === 'collision';
}

function forEachMaterial(object, callback) {
    if (!object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) callback(material);
}

function hasNamedAncestor(object, names, root) {
    let current = object;
    while (current) {
        if (names.has(current.name)) return true;
        if (current === root) break;
        current = current.parent;
    }
    return false;
}

function runtimeNameSet(names = []) {
    const result = new Set();
    for (const name of names) {
        result.add(name);
        result.add(THREE.PropertyBinding.sanitizeNodeName(name));
    }
    return result;
}

// Same disposal contract as facility-lod.js: geometries, materials and every
// texture hanging off a material. Shared loader infrastructure (GLTFLoader,
// DRACOLoader) is owned by main.js and is never touched here.
function disposeObject(root) {
    if (!root) return;
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        forEachMaterial(object, (material) => {
            materials.add(material);
            for (const value of Object.values(material)) {
                if (value?.isTexture) textures.add(value);
            }
        });
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
}

function prepareInteriorCore(root, maxAnisotropy) {
    const colliders = [];
    root.traverse((object) => {
        object.userData.ignoreEditorSelection = true;
        if (!object.isMesh) return;
        const collider = isCollider(object);
        object.userData.ignoreCollision = !collider;
        object.castShadow = !collider;
        object.receiveShadow = !collider;
        if (collider) colliders.push(object);
        forEachMaterial(object, (material) => {
            // The core contains only runtime metadata: colliders, triggers,
            // interaction anchors, pivots, and optional process-flow guides.
            // Keep every core material non-rendering while leaving the mesh
            // objects themselves visible for collision/raycast collection.
            material.visible = false;
            for (const value of Object.values(material)) {
                if (!value?.isTexture) continue;
                value.anisotropy = maxAnisotropy;
                value.needsUpdate = true;
            }
        });
    });
    return colliders;
}

// Core proxies remain the default collision source. A facility contract can
// opt specific, named visual batches into collision when their exact visible
// silhouette is materially better than a broad authored proxy (for example an
// L-shaped counter). Keeping this list explicit prevents decorative detail or
// a future re-export from silently becoming collidable.
function prepareInteriorVisual(
    root,
    maxAnisotropy,
    hiddenNames = [],
    hiddenSuffixes = [],
    colliderNames = [],
) {
    const exactHiddenNames = runtimeNameSet(hiddenNames);
    const exactColliderNames = runtimeNameSet(colliderNames);
    const hiddenVisualNames = [];
    const visualColliders = [];
    root.name = `${root.name || 'Facility_Interior'}_VISUAL`;
    root.traverse((object) => {
        object.userData.ignoreEditorSelection = true;
        const hideObject = exactHiddenNames.has(object.name) ||
            hiddenSuffixes.some((suffix) => object.name.endsWith(suffix));
        if (hideObject) {
            object.visible = false;
            hiddenVisualNames.push(object.name);
        }
        if (!object.isMesh) return;
        // A multi-material glTF node is represented by a Group with generated
        // Mesh children. Treat naming the authored parent as opting all of its
        // render primitives into collision.
        const collider = hasNamedAncestor(object, exactColliderNames, root);
        object.userData.ignoreCollision = !collider;
        if (collider) visualColliders.push(object);
        object.castShadow = true;
        object.receiveShadow = true;
        forEachMaterial(object, (material) => {
            for (const value of Object.values(material)) {
                if (!value?.isTexture) continue;
                value.anisotropy = maxAnisotropy;
                value.needsUpdate = true;
            }
        });
    });
    return { hiddenVisualNames, visualColliders };
}

// Source interiors contain no authoring lights. A facility may opt into a
// small shadow-free runtime rig so an enclosed building stays readable through
// the outdoor day/night cycle without multiplying mobile shadow passes.
function createRuntimeLighting(config) {
    if (!config) return null;
    const rig = new THREE.Group();
    rig.name = 'INTERIOR_RUNTIME_LIGHTS';

    if (config.hemisphereIntensity > 0) {
        const fill = new THREE.HemisphereLight(
            config.hemisphereSky ?? 0xffffff,
            config.hemisphereGround ?? 0x444444,
            config.hemisphereIntensity,
        );
        fill.name = 'INTERIOR_HEMISPHERE_FILL';
        rig.add(fill);
    }
    if (config.keyIntensity > 0) {
        const key = new THREE.DirectionalLight(
            config.keyColor ?? 0xffffff,
            config.keyIntensity,
        );
        key.name = 'INTERIOR_DIRECTIONAL_KEY';
        key.position.fromArray(config.keyPosition ?? [20, 30, 10]);
        key.castShadow = false;
        key.target.name = 'INTERIOR_DIRECTIONAL_TARGET';
        key.target.position.fromArray(config.keyTarget ?? [0, 0, 0]);
        rig.add(key, key.target);
    }
    for (const [index, definition] of (config.pointLights ?? []).entries()) {
        if (!(definition.intensity > 0) || !Array.isArray(definition.position)) continue;
        const light = new THREE.PointLight(
            definition.color ?? 0xffffff,
            definition.intensity,
            definition.distance ?? 0,
            definition.decay ?? 2,
        );
        light.name = `INTERIOR_POINT_FILL_${String(index + 1).padStart(2, '0')}`;
        light.position.fromArray(definition.position);
        light.castShadow = false;
        rig.add(light);
    }
    return rig;
}

// Some combined facility exports retain useful visual geometry after their
// authored collider transforms have gone stale. Contracts can add a small set
// of primitive proxies at the current world-space positions instead of making
// high-detail render meshes part of the movement collider.
function createColliderFromDefinition(definition) {
    const position = definition?.position;
    if (!definition?.name || !Array.isArray(position) || position.length < 3) return null;

    let geometry = null;
    if (definition.shape === 'cylinder') {
        const radius = Number(definition.radius);
        const height = Number(definition.height);
        if (!(radius > 0) || !(height > 0)) return null;
        geometry = new THREE.CylinderGeometry(
            radius,
            radius,
            height,
            Math.max(6, Number(definition.radialSegments) || 12),
        );
    } else {
        const size = definition.size;
        if (!Array.isArray(size) || size.length < 3) return null;
        const dimensions = size.map((value) => Number(value));
        if (!dimensions.every((value) => value > 0)) return null;
        geometry = new THREE.BoxGeometry(...dimensions);
    }

    const material = new THREE.MeshBasicMaterial({ visible: false });
    const collider = new THREE.Mesh(geometry, material);
    collider.name = definition.name;
    collider.position.fromArray(position);
    if (Array.isArray(definition.rotation)) {
        collider.rotation.set(
            Number(definition.rotation[0]) || 0,
            Number(definition.rotation[1]) || 0,
            Number(definition.rotation[2]) || 0,
        );
    }
    collider.castShadow = false;
    collider.receiveShadow = false;
    collider.userData.assetRole = 'collision';
    collider.userData.ignoreCollision = false;
    collider.userData.ignoreEditorSelection = true;
    collider.userData.runtimeCollider = true;
    return collider;
}

function createRuntimeColliders(parent, definitions = []) {
    const colliders = [];
    for (const definition of definitions) {
        const collider = createColliderFromDefinition(definition);
        if (!collider) continue;
        parent.add(collider);
        colliders.push(collider);
    }
    return colliders;
}

// Some authored doors are prepared for later animation but need to begin open
// in the current gameplay build. Keep that decision in the per-asset contract:
// collision and visuals change together, while pivots remain discoverable for
// a future interactive door controller.
function applyOpenPassages(core, visual, passages = []) {
    const states = [];
    const replacementColliders = [];
    const removedColliders = [];
    for (const passage of passages) {
        const disabledColliderNames = [];
        const hiddenVisualNames = [];
        const translucentVisualNames = [];
        const replacementColliderNames = [];
        for (const name of passage.colliderNames ?? []) {
            const collider = core.getObjectByName(name);
            if (!collider) continue;
            collider.userData.ignoreCollision = true;
            collider.removeFromParent();
            removedColliders.push(collider);
            disabledColliderNames.push(name);
        }
        // A collider-less passage normally means the door mesh is simply
        // hidden (it's "open"). A passage can instead opt into staying
        // visible but translucent — e.g. a walk-through cold-storage gate
        // that should still read as a gate rather than an empty gap — via
        // `visualOpacity`. Materials are cloned per-object first since these
        // are commonly shared with unrelated meshes elsewhere in the file.
        if (Number.isFinite(passage.visualOpacity)) {
            for (const name of passage.visualNames ?? []) {
                const object = visual.getObjectByName(name);
                if (!object?.isMesh) continue;
                const wasArray = Array.isArray(object.material);
                const materials = (wasArray ? object.material : [object.material]).map((material) => {
                    if (!material) return material;
                    const clone = material.clone();
                    clone.transparent = true;
                    clone.opacity = passage.visualOpacity;
                    clone.depthWrite = false;
                    return clone;
                });
                object.material = wasArray ? materials : materials[0];
                translucentVisualNames.push(name);
            }
        } else {
            for (const name of passage.visualNames ?? []) {
                const object = visual.getObjectByName(name);
                if (!object) continue;
                object.visible = false;
                hiddenVisualNames.push(name);
            }
        }
        for (const replacement of passage.replacementColliders ?? []) {
            const collider = createColliderFromDefinition(replacement);
            if (!collider) continue;
            core.add(collider);
            replacementColliders.push(collider);
            replacementColliderNames.push(collider.name);
        }
        states.push({
            id: passage.id,
            disabledColliderNames,
            hiddenVisualNames,
            translucentVisualNames,
            replacementColliderNames,
        });
    }
    return { states, replacementColliders, removedColliders };
}

/**
 * Interaction anchors.
 *
 * Each facility contract declares its authoritative prefixes (`INTERACT_MCC_`,
 * `INTERACT_DC_`, or `INTERACT_MPP_`). Reserved collider, trigger, focus, and
 * pivot nodes are excluded so interaction code only receives gameplay anchors.
 */
function collectNamedObjects(root, prefixes, {
    meshesOnly = false,
    exclude = [],
    excludeReserved = true,
} = {}) {
    const anchors = new Map();
    root.traverse((object) => {
        const name = object.name || '';
        if (!prefixes.some((prefix) => name.startsWith(prefix))) return;
        if (meshesOnly && !object.isMesh) return;
        if (excludeReserved && RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix))) return;
        if (exclude.includes(name)) return;
        anchors.set(name, object);
    });
    return anchors;
}

// Screen meshes live in the full visual, not the core. Exposed by name only —
// no CanvasTexture or video-texture logic here yet, by design.
function collectScreens(root, prefixes) {
    return collectNamedObjects(root, prefixes, { meshesOnly: true, excludeReserved: false });
}

// Animation pivots (agitators, pump rotors, valves, doors). Discovered and
// exposed for later animation work; nothing here drives them.
function collectPivots(root) {
    const pivots = new Map();
    root.traverse((object) => {
        if (object.name.startsWith('PIVOT_')) pivots.set(object.name, object);
    });
    return pivots;
}

/**
 * Loads, owns and tears down one facility interior environment.
 *
 * The caller drives entry and exit; this class owns nothing about triggers or
 * the main world. It is deliberately ignorant of MainMapFacilitySystem.
 */
export class FacilityInterior {
    constructor({
        id,
        assets,
        loader,
        maxAnisotropy = 1,
        onCollidersChanged = () => {},
    }) {
        this.id = id;
        this.assets = assets;
        this.loader = loader;
        this.maxAnisotropy = maxAnisotropy;
        this.contract = { ...DEFAULT_CONTRACT, ...(assets.contract ?? {}) };
        this.onCollidersChanged = onCollidersChanged;

        this.group = new THREE.Group();
        this.group.name = `${id}_INTERIOR`;
        // Stays hidden until core, visual AND colliders are all present, so the
        // player can never be dropped into a half-built room.
        this.group.visible = false;

        this.core = null;
        this.visual = null;
        this.colliders = [];
        this.anchors = new Map();
        this.focusAnchors = new Map();
        this.screens = new Map();
        this.pivots = new Map();
        this.lighting = null;
        this.visualEnhancement = null;
        this.openPassages = [];
        this.hiddenVisualNames = [];
        this.visualColliderNames = [];
        this.runtimeColliderNames = [];
        this.disabledColliderNames = [];
        this.prunedColliders = [];
        this.spawn = null;
        this.exitTrigger = null;
        this.loadedFiles = [];
        this.ready = false;
        this.disposed = false;
    }

    async load() {
        if (this.disposed) return false;
        const combinedPath = this.assets.combined;
        const corePath = this.assets.core;
        const visualPath = this.assets.visual;

        // Most interiors use a lightweight core plus a complete visual. GPP is
        // authored as one combined file, so load it once and classify each mesh
        // by name without duplicating the whole building.
        const [core, visual] = combinedPath
            ? [await this.loadGltf(combinedPath), null]
            : await Promise.all([
                this.loadGltf(corePath),
                this.loadGltf(visualPath),
            ]);
        if (this.disposed) {
            disposeObject(core);
            disposeObject(visual);
            return false;
        }
        if (!core || (!combinedPath && !visual)) {
            console.error(`[interior] ${this.id}: core or visual failed to load`);
            disposeObject(core);
            disposeObject(visual);
            return false;
        }

        core.name = combinedPath ? `${this.id}_COMBINED` : `${this.id}_CORE`;
        const visualColliderNames = this.contract.visualColliderNames ?? [];
        const visualColliderNameSet = runtimeNameSet(visualColliderNames);
        const combinedVisualColliders = [];
        if (combinedPath) {
            core.traverse((object) => {
                object.userData.ignoreEditorSelection = true;
                if (!object.isMesh) return;
                const collider = isCollider(object);
                const visualCollider = !collider && hasNamedAncestor(
                    object,
                    visualColliderNameSet,
                    core,
                );
                object.userData.ignoreCollision = !(collider || visualCollider);
                object.castShadow = !collider;
                object.receiveShadow = !collider;
                if (collider) this.colliders.push(object);
                if (visualCollider) combinedVisualColliders.push(object);
                forEachMaterial(object, (material) => {
                    if (collider) material.visible = false;
                    for (const value of Object.values(material)) {
                        if (!value?.isTexture) continue;
                        value.anisotropy = this.maxAnisotropy;
                        value.needsUpdate = true;
                    }
                });
            });
        } else {
            this.colliders = prepareInteriorCore(core, this.maxAnisotropy);
        }
        const disabledColliderNames = new Set(this.contract.disabledColliderNames ?? []);
        const colliderAllowlist = Array.isArray(this.contract.colliderAllowlist)
            ? new Set(this.contract.colliderAllowlist)
            : null;
        for (const collider of this.colliders) {
            if (
                disabledColliderNames.has(collider.name)
                || (colliderAllowlist && !colliderAllowlist.has(collider.name))
            ) {
                collider.userData.ignoreCollision = true;
                collider.removeFromParent();
                this.prunedColliders.push(collider);
            }
        }
        this.disabledColliderNames = this.colliders
            .filter((collider) => (
                disabledColliderNames.has(collider.name)
                || (colliderAllowlist && !colliderAllowlist.has(collider.name))
            ))
            .map((collider) => collider.name);
        this.colliders = this.colliders
            .filter((collider) => (
                !disabledColliderNames.has(collider.name)
                && (!colliderAllowlist || colliderAllowlist.has(collider.name))
            ));

        const visualRoot = combinedPath ? core : visual;
        const visualResult = combinedPath
            ? { hiddenVisualNames: [], visualColliders: combinedVisualColliders }
            : prepareInteriorVisual(
                visual,
                this.maxAnisotropy,
                this.contract.hiddenVisualNames,
                this.contract.hiddenVisualSuffixes,
                visualColliderNames,
            );
        this.hiddenVisualNames = visualResult.hiddenVisualNames;
        this.visualColliderNames = visualResult.visualColliders.map((object) => object.name);
        this.colliders.push(...visualResult.visualColliders);

        this.group.add(core);
        if (visual) this.group.add(visual);
        const runtimeColliders = createRuntimeColliders(
            core,
            this.contract.runtimeColliders,
        );
        this.colliders.push(...runtimeColliders);
        this.runtimeColliderNames = runtimeColliders.map((collider) => collider.name);
        this.lighting = createRuntimeLighting(this.contract.runtimeLighting);
        if (this.lighting) this.group.add(this.lighting);
        this.visualEnhancement = new FacilityInteriorVisualEnhancement({
            id: this.id,
            visual: visualRoot,
            config: this.contract.visualEnhancement,
        });
        if (this.visualEnhancement.group) this.group.add(this.visualEnhancement.group);
        const passageResult = applyOpenPassages(
            core,
            visualRoot,
            this.contract.openPassages,
        );
        this.openPassages = passageResult.states;
        this.prunedColliders.push(...passageResult.removedColliders);
        const disabledColliders = new Set(
            this.openPassages.flatMap((passage) => passage.disabledColliderNames),
        );
        this.colliders = this.colliders.filter((collider) => !disabledColliders.has(collider.name));
        this.colliders.push(...passageResult.replacementColliders);
        this.core = core;
        this.visual = visualRoot;
        this.loadedFiles = combinedPath ? [combinedPath] : [corePath, visualPath];

        this.anchors = collectNamedObjects(core, this.contract.interactionPrefixes, {
            exclude: [this.contract.spawnAnchor],
        });
        this.focusAnchors = collectNamedObjects(core, this.contract.focusPrefixes);
        this.pivots = collectPivots(core);
        this.screens = collectScreens(visualRoot, this.contract.screenPrefixes);
        this.spawn = core.getObjectByName(this.contract.spawnAnchor) ?? null;
        this.exitTrigger = core.getObjectByName(this.contract.exitTrigger) ?? null;
        // Spawn anchors are usually empties. If an author uses a visible plane
        // to place one in Blender, retain its transform but never render the
        // marker in-game.
        if (this.spawn?.isMesh) this.spawn.visible = false;
        const exitTriggerPosition = this.contract.exitTriggerPosition;
        if (this.exitTrigger && Array.isArray(exitTriggerPosition) && exitTriggerPosition.length >= 3) {
            this.exitTrigger.position.fromArray(exitTriggerPosition);
            this.exitTrigger.updateMatrixWorld(true);
        }

        if (!this.spawn) console.warn(`[interior] ${this.id}: ${this.contract.spawnAnchor} not found`);
        if (!this.exitTrigger) console.warn(`[interior] ${this.id}: ${this.contract.exitTrigger} not found`);
        if (!this.colliders.length) console.warn(`[interior] ${this.id}: no COLLIDER_* nodes found`);

        this.ready = true;
        this.group.visible = true;
        this.onCollidersChanged();
        console.info(`[interior] ${this.id} ready: full visual, ${this.colliders.length} colliders, ${this.anchors.size} anchors, ${this.screens.size} screens`);
        return true;
    }

    loadGltf(path) {
        return new Promise((resolve) => {
            this.loader.load(
                path,
                (gltf) => resolve(gltf.scene),
                undefined,
                (error) => {
                    console.error(`[interior] failed to load ${path}`, error);
                    resolve(null);
                },
            );
        });
    }

    /** World-space spawn position, or null if the anchor is missing. */
    spawnPosition(target = new THREE.Vector3()) {
        const exactPosition = this.contract.spawnPosition;
        if (Array.isArray(exactPosition) && exactPosition.length >= 3) {
            return target.fromArray(exactPosition);
        }
        if (!this.spawn) return null;
        this.spawn.updateWorldMatrix(true, false);
        this.spawn.getWorldPosition(target);
        const offset = this.contract.spawnOffset;
        if (Array.isArray(offset) && offset.length >= 3) {
            target.x += Number(offset[0]) || 0;
            target.y += Number(offset[1]) || 0;
            target.z += Number(offset[2]) || 0;
        }
        return target;
    }

    update(delta) {
        this.visualEnhancement?.update(delta);
    }

    getDebugState() {
        return {
            id: this.id,
            ready: this.ready,
            loadedFiles: [...this.loadedFiles],
            colliderCount: this.colliders.length,
            interactionCount: this.anchors.size,
            interactionNames: [...this.anchors.keys()],
            focusCount: this.focusAnchors.size,
            focusNames: [...this.focusAnchors.keys()],
            screenCount: this.screens.size,
            screenNames: [...this.screens.keys()],
            pivotCount: this.pivots.size,
            runtimeLightCount: this.lighting?.children.filter((object) => object.isLight).length ?? 0,
            visualEnhancement: this.visualEnhancement?.getDebugState() ?? null,
            hiddenVisualNames: [...this.hiddenVisualNames],
            visualColliderNames: [...this.visualColliderNames],
            runtimeColliderNames: [...this.runtimeColliderNames],
            disabledColliderNames: [...this.disabledColliderNames],
            prunedColliderNames: [
                ...this.disabledColliderNames,
                ...this.openPassages.flatMap((passage) => passage.disabledColliderNames),
            ],
            openPassages: this.openPassages.map((passage) => ({
                id: passage.id,
                disabledColliderNames: [...passage.disabledColliderNames],
                hiddenVisualNames: [...passage.hiddenVisualNames],
                replacementColliderNames: [...passage.replacementColliderNames],
            })),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.ready = false;
        this.group.visible = false;
        this.group.removeFromParent();
        this.visualEnhancement?.dispose();
        this.visualEnhancement = null;
        disposeObject(this.core);
        if (this.visual !== this.core) disposeObject(this.visual);
        for (const collider of this.prunedColliders) disposeObject(collider);
        this.core = null;
        this.visual = null;
        this.colliders.length = 0;
        this.anchors.clear();
        this.focusAnchors.clear();
        this.screens.clear();
        this.pivots.clear();
        this.lighting?.clear();
        this.lighting = null;
        this.openPassages = [];
        this.hiddenVisualNames = [];
        this.visualColliderNames = [];
        this.runtimeColliderNames = [];
        this.disabledColliderNames = [];
        this.prunedColliders = [];
        this.spawn = null;
        this.exitTrigger = null;
        this.loadedFiles = [];
    }
}

const _triggerBox = new THREE.Box3();
const _triggerPoint = new THREE.Vector3();

// Door interactions are authored in two forms: interior doors generally use
// mesh volumes while exterior door prompts use empty markers. Proximity is
// deliberately broader than collision, because the player should see the
// prompt before physically touching a door.
const POINT_TRIGGER_RADIUS = 1.5;
const POINT_TRIGGER_VERTICAL_TOLERANCE = 3;
const PLAYER_TRIGGER_RADIUS = 0.4;
const PLAYER_TRIGGER_BELOW_ROOT = 1;
const PLAYER_TRIGGER_ABOVE_ROOT = 0.8;
const DOOR_INTERACTION_DISTANCE = 2.35;
const DOOR_INTERACTION_VERTICAL_TOLERANCE = 4;

/**
 * Drives entry into and exit from a facility interior.
 *
 * Owns the transition lock and the saved return state, and nothing else. The
 * host supplies two callbacks that perform the actual environment swap using
 * the project's existing environment system (loadScene), because that path
 * already disposes the facility system, clears animals/props and rebuilds the
 * world collider — reimplementing it here would duplicate teardown that is
 * easy to get subtly wrong.
 *
 * Both directions use FULL environment disposal rather than retaining the main
 * map behind the interior. That is the brief's preferred path on constrained
 * Android devices, and it makes "the main map is not visible behind the
 * interior" true by construction instead of by z-order luck.
 */
export class FacilityInteriorTransition {
    constructor({
        scene,
        loader,
        maxAnisotropy = 1,
        interiors,
        enterEnvironment,
        exitEnvironment,
        placePlayer,
        beforeExit = () => true,
        onStateChange = () => {},
        onInteractionChange = () => {},
    }) {
        this.scene = scene;
        this.loader = loader;
        this.maxAnisotropy = maxAnisotropy;
        this.interiors = interiors;
        this.enterEnvironment = enterEnvironment;
        this.exitEnvironment = exitEnvironment;
        this.placePlayer = placePlayer;
        this.beforeExit = beforeExit;
        this.onStateChange = onStateChange;
        this.onInteractionChange = onInteractionChange;

        this.state = 'exterior';   // exterior | entering | interior | exiting
        this.activeId = null;
        this.interior = null;
        this.returnState = null;
        this.entryTriggers = new Map();
        this.nearbyInteraction = null;
        this.disposed = false;
        // Last position seen by update(), so the diagnostic can report how far
        // the player still is from the nearest entry door.
        this.lastPlayerPosition = new THREE.Vector3();
    }

    get locked() {
        return this.state === 'entering' || this.state === 'exiting';
    }

    /**
     * Point the controller at the interaction marker of a loaded exterior.
     * Called by the host once the exterior facility core has streamed in; the
     * interior is NOT loaded here, and approaching the exterior must never
     * cause a load.
     */
    watchEntryTrigger(id, triggerObject, returnAnchorObject = null) {
        // Exterior cores can finish streaming while exitEnvironment() is still
        // resolving. Register them during `exiting` so the freshly restored
        // map has working door prompts as soon as state becomes `exterior`.
        if (this.state !== 'exterior' && this.state !== 'exiting') return;
        if (!triggerObject) {
            this.entryTriggers.delete(id);
            return;
        }
        const contract = {
            ...DEFAULT_CONTRACT,
            ...(this.interiors?.[id]?.contract ?? {}),
        };
        this.entryTriggers.set(id, {
            id,
            object: triggerObject,
            returnAnchor: returnAnchorObject,
            returnAnchorName: contract.exteriorReturnAnchor,
        });
        // Held so the return position can be captured on the way IN. Both nodes
        // live in the exterior core, which FacilitySite streams asynchronously —
        // by the time the map has reloaded on exit it has not landed yet, so
        // looking the anchor up then finds nothing and the player is left at the
        // map's default spawn instead of outside the facility.
    }

    /** Return the authored exterior door centre for player guidance systems. */
    getEntryTarget(id, target = new THREE.Vector3()) {
        if (this.state !== 'exterior') return null;
        const entry = this.entryTriggers.get(id);
        if (!entry?.object?.parent) return null;
        entry.object.updateWorldMatrix(true, false);
        _triggerBox.setFromObject(entry.object);
        if (!_triggerBox.isEmpty()) return _triggerBox.getCenter(target);
        return entry.object.getWorldPosition(target);
    }

    /** Per-frame proximity test. It only shows a prompt; it never transitions. */
    update(playerPosition, delta = 0) {
        this.lastPlayerPosition.copy(playerPosition);
        this.interior?.update(delta);
        if (this.disposed || this.locked) {
            this.setNearbyInteraction(null);
            return;
        }
        let activeEntry = null;
        let door = this.interior?.exitTrigger;
        if (this.state === 'exterior') {
            door = null;
            for (const entry of this.entryTriggers.values()) {
                if (!entry.object?.parent) continue;
                if (!this.isNearDoor(entry.object, playerPosition)) continue;
                activeEntry = entry;
                door = entry.object;
                break;
            }
        }
        if (!door || !this.isNearDoor(door, playerPosition)) {
            this.setNearbyInteraction(null);
            return;
        }
        const id = this.state === 'exterior' ? activeEntry.id : this.activeId;
        const contract = {
            ...DEFAULT_CONTRACT,
            ...(this.interiors?.[id]?.contract ?? {}),
        };
        this.setNearbyInteraction({
            id,
            mode: this.state === 'exterior' ? 'enter' : 'exit',
            label: `${this.state === 'exterior' ? 'Enter' : 'Exit'} ${contract.facilityLabel}`,
        });
    }

    setNearbyInteraction(interaction) {
        const previous = this.nearbyInteraction;
        if (
            previous?.id === interaction?.id
            && previous?.mode === interaction?.mode
            && previous?.label === interaction?.label
        ) return;
        this.nearbyInteraction = interaction;
        this.onInteractionChange(interaction ? { ...interaction } : null);
    }

    async interact() {
        if (this.disposed || this.locked || !this.nearbyInteraction) return false;
        const interaction = this.nearbyInteraction;
        this.setNearbyInteraction(null);
        if (interaction.mode === 'exit') {
            const allowed = await this.beforeExit?.({
                id: interaction.id,
                interior: this.interior,
            });
            // A declined confirmation is a handled interaction, not a failed
            // facility load. The proximity prompt is restored on the next
            // update while the player remains safely inside.
            if (allowed === false) return null;
        }
        return interaction.mode === 'enter'
            ? this.enter(interaction.id)
            : this.exit();
    }

    isNearDoor(object, playerPosition) {
        object.updateWorldMatrix(true, false);
        _triggerBox.setFromObject(object);
        if (!_triggerBox.isEmpty()) {
            const bodyMinY = playerPosition.y - PLAYER_TRIGGER_BELOW_ROOT;
            const bodyMaxY = playerPosition.y + PLAYER_TRIGGER_ABOVE_ROOT;
            return playerPosition.x >= _triggerBox.min.x - DOOR_INTERACTION_DISTANCE
                && playerPosition.x <= _triggerBox.max.x + DOOR_INTERACTION_DISTANCE
                && playerPosition.z >= _triggerBox.min.z - DOOR_INTERACTION_DISTANCE
                && playerPosition.z <= _triggerBox.max.z + DOOR_INTERACTION_DISTANCE
                && bodyMaxY >= _triggerBox.min.y - 0.75
                && bodyMinY <= _triggerBox.max.y + 0.75;
        }
        object.getWorldPosition(_triggerPoint);
        if (Math.abs(playerPosition.y - _triggerPoint.y) > DOOR_INTERACTION_VERTICAL_TOLERANCE) return false;
        return Math.hypot(
            playerPosition.x - _triggerPoint.x,
            playerPosition.z - _triggerPoint.z,
        ) <= DOOR_INTERACTION_DISTANCE;
    }

    containsPlayer(object, playerPosition) {
        object.updateWorldMatrix(true, false);
        _triggerBox.setFromObject(object);
        if (!_triggerBox.isEmpty()) {
            // `playerPosition` is the capsule root/centre, not the character's
            // feet. Trigger volumes should activate when any part of the
            // capsule overlaps them; exact point containment misses low-authored
            // volumes such as TRIGGER_DC_INTERIOR_EXIT.
            const bodyMinY = playerPosition.y - PLAYER_TRIGGER_BELOW_ROOT;
            const bodyMaxY = playerPosition.y + PLAYER_TRIGGER_ABOVE_ROOT;
            return playerPosition.x >= _triggerBox.min.x - PLAYER_TRIGGER_RADIUS
                && playerPosition.x <= _triggerBox.max.x + PLAYER_TRIGGER_RADIUS
                && playerPosition.z >= _triggerBox.min.z - PLAYER_TRIGGER_RADIUS
                && playerPosition.z <= _triggerBox.max.z + PLAYER_TRIGGER_RADIUS
                && bodyMaxY >= _triggerBox.min.y
                && bodyMinY <= _triggerBox.max.y;
        }
        // Empty box => an empty marker rather than a volume mesh.
        object.getWorldPosition(_triggerPoint);
        if (Math.abs(playerPosition.y - _triggerPoint.y) > POINT_TRIGGER_VERTICAL_TOLERANCE) return false;
        const dx = playerPosition.x - _triggerPoint.x;
        const dz = playerPosition.z - _triggerPoint.z;
        return (dx * dx + dz * dz) <= POINT_TRIGGER_RADIUS * POINT_TRIGGER_RADIUS;
    }

    async enter(id) {
        if (this.locked || this.state !== 'exterior') return false;
        const assets = this.interiors?.[id];
        if (!assets) {
            console.warn(`[interior] no asset definition for ${id}`);
            return false;
        }
        this.setState('entering');

        // Saved BEFORE the environment is torn down, or the anchor is gone.
        this.returnState = this.captureReturnState(id);
        this.entryTriggers.clear();

        // Host tears the main world down: disposes MainMapFacilitySystem,
        // removes the main map, pauses main-world simulation. Exterior facility
        // visual LODs go with it.
        try {
            await this.enterEnvironment();
        } catch (error) {
            this.returnState = null;
            this.setState('exterior');
            throw error;
        }

        const interior = new FacilityInterior({
            id,
            assets,
            loader: this.loader,
            maxAnisotropy: this.maxAnisotropy,
            onCollidersChanged: () => this.onStateChange('interior-colliders'),
        });
        this.scene.add(interior.group);
        let loadError = null;
        let ok = false;
        try {
            ok = await interior.load();
        } catch (error) {
            loadError = error;
        }
        if (!ok) {
            // Do not strand the player in an empty scene.
            console.error(`[interior] ${id} failed to load; returning to the exterior`);
            interior.dispose();
            this.interior = null;
            this.activeId = null;
            try {
                await this.exitEnvironment(this.returnState);
            } finally {
                this.returnState = null;
                this.setState('exterior');
            }
            if (loadError) throw loadError;
            return false;
        }

        this.interior = interior;
        this.activeId = id;
        const spawn = interior.spawnPosition();
        if (spawn) {
            this.placePlayer(spawn, {
                id,
                cameraOffset: interior.contract.entryCameraOffset,
                lookAt: interior.contract.spawnLookAt,
            });
        }
        else console.warn(`[interior] ${id}: no spawn anchor, player left at current position`);

        this.setState('interior');
        return true;
    }

    async exit() {
        if (this.locked || this.state !== 'interior') return false;
        this.setState('exiting');

        const returnState = this.returnState;
        this.interior?.dispose();
        this.interior = null;
        this.activeId = null;

        // Host reloads the main map through the existing environment system,
        // which recreates MainMapFacilitySystem and lets it rediscover the
        // unchanged facility placement anchor.
        try {
            await this.exitEnvironment(returnState);
        } finally {
            // A failed exterior load must never leave the controller locked in
            // `exiting`. The host can now present a reload/recovery action while
            // keyboard, touch, and future transition attempts remain coherent.
            this.returnState = null;
            this.setState('exterior');
        }
        return true;
    }

    captureReturnState(id, entry = this.entryTriggers.get(id)) {
        const anchorName = entry?.returnAnchorName
            ?? this.interiors?.[id]?.contract?.exteriorReturnAnchor
            ?? DEFAULT_CONTRACT.exteriorReturnAnchor;
        const state = {
            interiorId: id,
            anchorName,
            worldPosition: null,
            lookAt: null,
            configuredWorldPosition: null,
            configuredLookAt: null,
            configuredExitRequiresCompletedFlow: false,
            capturedAt: Date.now(),
        };
        const contract = {
            ...DEFAULT_CONTRACT,
            ...(this.interiors?.[id]?.contract ?? {}),
        };
        if (Array.isArray(contract.exteriorExitPosition) && contract.exteriorExitPosition.length >= 3) {
            const [x, y, z] = contract.exteriorExitPosition;
            state.configuredWorldPosition = { x: Number(x), y: Number(y), z: Number(z) };
            state.configuredExitRequiresCompletedFlow = Boolean(
                contract.exteriorExitRequiresCompletedFlow,
            );
        }
        if (Array.isArray(contract.exteriorExitLookAt) && contract.exteriorExitLookAt.length >= 3) {
            const [x, y, z] = contract.exteriorExitLookAt;
            state.configuredLookAt = { x: Number(x), y: Number(y), z: Number(z) };
        }
        if (entry?.returnAnchor) {
            entry.returnAnchor.updateWorldMatrix(true, false);
            const position = entry.returnAnchor.getWorldPosition(new THREE.Vector3());
            state.worldPosition = { x: position.x, y: position.y, z: position.z };
        } else {
            // Falling back to the player's own position is still far better than
            // the map's default spawn: they are standing at the entry door.
            state.worldPosition = {
                x: this.lastPlayerPosition.x,
                y: this.lastPlayerPosition.y,
                z: this.lastPlayerPosition.z,
            };
            state.fallback = 'player-position';
            console.warn(`[interior] ${anchorName} was not available; using the door position for return`);
        }
        if (state.configuredWorldPosition && !state.configuredExitRequiresCompletedFlow) {
            state.worldPosition = { ...state.configuredWorldPosition };
            state.lookAt = state.configuredLookAt ? { ...state.configuredLookAt } : null;
        }
        return state;
    }

    setState(next) {
        this.state = next;
        this.setNearbyInteraction(null);
        try {
            this.onStateChange(next);
        } catch (error) {
            // UI/workflow observers are not allowed to strand the transition
            // state. The state change remains authoritative even if a consumer
            // fails while reacting to it.
            console.error(`[interior] state observer failed while entering ${next}`, error);
        }
    }

    getDebugState() {
        return {
            activeEnvironment: this.state === 'interior' ? `interior:${this.activeId}` : 'main-map',
            transitionState: this.state,
            locked: this.locked,
            watchingEntryTrigger: this.entryTriggers.keys().next().value ?? null,
            watchingEntryTriggers: [...this.entryTriggers.keys()],
            interaction: this.nearbyInteraction ? { ...this.nearbyInteraction } : null,
            entryTrigger: this.entryTriggerDebug(),
            entryTriggers: [...this.entryTriggers.keys()].map((id) => this.entryTriggerDebug(id)),
            returnState: this.returnState ? { ...this.returnState } : null,
            interior: this.interior?.getDebugState() ?? null,
        };
    }

    // Where the entry door marker is and how far the player still has to walk.
    entryTriggerDebug(id = this.entryTriggers.keys().next().value) {
        const entry = this.entryTriggers.get(id);
        const object = entry?.object;
        if (!object) return null;
        object.updateWorldMatrix(true, false);
        object.getWorldPosition(_triggerPoint);
        const dx = this.lastPlayerPosition.x - _triggerPoint.x;
        const dz = this.lastPlayerPosition.z - _triggerPoint.z;
        return {
            id,
            worldPosition: { x: +_triggerPoint.x.toFixed(2), y: +_triggerPoint.y.toFixed(2), z: +_triggerPoint.z.toFixed(2) },
            horizontalDistance: +Math.hypot(dx, dz).toFixed(2),
            radius: DOOR_INTERACTION_DISTANCE,
            insideNow: this.isNearDoor(object, this.lastPlayerPosition),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.interior?.dispose();
        this.interior = null;
        this.activeId = null;
        this.entryTriggers.clear();
        this.returnState = null;
        this.setNearbyInteraction(null);
        this.state = 'exterior';
    }
}
