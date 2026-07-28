import * as THREE from 'three';

// Facility interiors are separate ENVIRONMENTS, not facility LODs.
//
// The exterior MCC stays a child of the main map, managed by
// MainMapFacilitySystem in facility-lod.js, and keeps its distance-based
// streaming. This module deliberately does not touch that. An interior is
// never parented to the exterior facility root or its THREE.LOD, and is never
// loaded because the player walked near the building — only an explicit
// trigger crossing brings it in.
//
// The three `lodN` files are COMPLETE alternative interiors, picked once by
// device tier at load time. There is no distance switching between them: the
// player is always within a few metres of every piece of MCC equipment, so a
// distance LOD would pop constantly and buy nothing.

const COLLIDER_PREFIXES = ['COLLIDER_', 'COL_MPP_'];
const RESERVED_PREFIXES = ['COLLIDER_', 'COL_MPP_', 'TRIGGER_', 'PIVOT_', 'DISPLAY_'];

function isCollider(object) {
    return COLLIDER_PREFIXES.some((prefix) => object.name.startsWith(prefix)) ||
        object.userData.assetRole === 'collision';
}

function forEachMaterial(object, callback) {
    if (!object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) callback(material);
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
            if (collider) material.visible = false;
            for (const value of Object.values(material)) {
                if (!value?.isTexture) continue;
                value.anisotropy = maxAnisotropy;
                value.needsUpdate = true;
            }
        });
    });
    return colliders;
}

// The visual tier carries no collision at all. Everything walkable comes from
// the core's COLLIDER_* volumes, so a re-exported visual can never silently
// change where the player can stand.
function prepareInteriorVisual(root, tier, maxAnisotropy) {
    root.name = `${root.name || 'MCC_Interior'}_TIER${tier}`;
    root.traverse((object) => {
        object.userData.ignoreEditorSelection = true;
        if (!object.isMesh) return;
        object.userData.ignoreCollision = true;
        object.castShadow = tier < 2;
        object.receiveShadow = tier < 2;
        forEachMaterial(object, (material) => {
            for (const value of Object.values(material)) {
                if (!value?.isTexture) continue;
                value.anisotropy = maxAnisotropy;
                value.needsUpdate = true;
            }
        });
    });
}

/**
 * Interaction anchors.
 *
 * NOTE ON NAMING: the integration brief specified an `INTERACT_` prefix, but no
 * node in mcc_interior_core.glb uses one. The anchors are authored as bare
 * `MCC_*` names (MCC_WEIGH_BATCH, MCC_SAMPLE_DRAW, MCC_ANALYZER_TEST, ...),
 * which map one-to-one onto the production processes the brief lists. We match
 * those and exclude the reserved prefixes rather than invent a prefix that
 * matches nothing in the asset.
 */
function collectInteractionAnchors(root) {
    const anchors = new Map();
    root.traverse((object) => {
        const name = object.name || '';
        if (!name.startsWith('MCC_')) return;
        if (RESERVED_PREFIXES.some((prefix) => name.startsWith(prefix))) return;
        if (name === 'MCC_INTERIOR_SPAWN_MAIN') return;
        anchors.set(name, object);
    });
    return anchors;
}

// Screen meshes live in the VISUAL tier, not the core, so discovery has to run
// against whichever tier was loaded. Exposed by name only — no CanvasTexture or
// video-texture logic here yet, by design.
function collectScreens(root) {
    const screens = new Map();
    root.traverse((object) => {
        if (object.isMesh && object.name.startsWith('DISPLAY_')) screens.set(object.name, object);
    });
    return screens;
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
        tier = 0,
        onCollidersChanged = () => {},
    }) {
        this.id = id;
        this.assets = assets;
        this.loader = loader;
        this.maxAnisotropy = maxAnisotropy;
        this.tier = tier;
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
        this.screens = new Map();
        this.pivots = new Map();
        this.spawn = null;
        this.exitTrigger = null;
        this.loadedFiles = [];
        this.ready = false;
        this.disposed = false;
    }

    tierFile() {
        return this.assets[`lod${this.tier}`] ?? this.assets.lod0;
    }

    async load() {
        if (this.disposed) return false;
        const corePath = this.assets.core;
        const visualPath = this.tierFile();

        // Both in flight together; the group stays invisible until both land.
        const [core, visual] = await Promise.all([
            this.loadGltf(corePath),
            this.loadGltf(visualPath),
        ]);
        if (this.disposed) {
            disposeObject(core);
            disposeObject(visual);
            return false;
        }
        if (!core || !visual) {
            console.error(`[interior] ${this.id}: core or visual failed to load`);
            return false;
        }

        core.name = `${this.id}_CORE`;
        this.colliders = prepareInteriorCore(core, this.maxAnisotropy);
        prepareInteriorVisual(visual, this.tier, this.maxAnisotropy);

        this.group.add(core);
        this.group.add(visual);
        this.core = core;
        this.visual = visual;
        this.loadedFiles = [corePath, visualPath];

        this.anchors = collectInteractionAnchors(core);
        this.pivots = collectPivots(core);
        this.screens = collectScreens(visual);
        this.spawn = core.getObjectByName('MCC_INTERIOR_SPAWN_MAIN') ?? null;
        this.exitTrigger = core.getObjectByName('TRIGGER_MCC_INTERIOR_EXIT') ?? null;

        if (!this.spawn) console.warn(`[interior] ${this.id}: MCC_INTERIOR_SPAWN_MAIN not found`);
        if (!this.exitTrigger) console.warn(`[interior] ${this.id}: TRIGGER_MCC_INTERIOR_EXIT not found`);
        if (!this.colliders.length) console.warn(`[interior] ${this.id}: no COLLIDER_* nodes found`);

        this.ready = true;
        this.group.visible = true;
        this.onCollidersChanged();
        console.info(`[interior] ${this.id} ready: tier ${this.tier}, ${this.colliders.length} colliders, ${this.anchors.size} anchors, ${this.screens.size} screens`);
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
        if (!this.spawn) return null;
        this.spawn.updateWorldMatrix(true, false);
        return this.spawn.getWorldPosition(target);
    }

    getDebugState() {
        return {
            id: this.id,
            tier: this.tier,
            ready: this.ready,
            loadedFiles: [...this.loadedFiles],
            colliderCount: this.colliders.length,
            interactionCount: this.anchors.size,
            interactionNames: [...this.anchors.keys()],
            screenCount: this.screens.size,
            screenNames: [...this.screens.keys()],
            pivotCount: this.pivots.size,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.ready = false;
        this.group.visible = false;
        this.group.removeFromParent();
        disposeObject(this.core);
        disposeObject(this.visual);
        this.core = null;
        this.visual = null;
        this.colliders.length = 0;
        this.anchors.clear();
        this.screens.clear();
        this.pivots.clear();
        this.spawn = null;
        this.exitTrigger = null;
        this.loadedFiles = [];
    }
}

const _triggerBox = new THREE.Box3();
const _playerPoint = new THREE.Vector3();
const _triggerPoint = new THREE.Vector3();

// The two triggers are authored differently, so both forms must work:
//   TRIGGER_MCC_INTERIOR_EXIT  is a MESH  -> real Box3 containment.
//   MCC_GATE_ENTRY_TRIGGER     is an EMPTY marker (no geometry) -> Box3 comes
//                                 back empty, so fall back to a radius.
// Compared on XZ only: the markers sit at floor level (y = 0.1) while the
// player's origin does not, so a spherical test would miss.
const POINT_TRIGGER_RADIUS = 1.5;
const POINT_TRIGGER_VERTICAL_TOLERANCE = 3;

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
        onStateChange = () => {},
        getQualityTier = () => 0,
    }) {
        this.scene = scene;
        this.loader = loader;
        this.maxAnisotropy = maxAnisotropy;
        this.interiors = interiors;
        this.enterEnvironment = enterEnvironment;
        this.exitEnvironment = exitEnvironment;
        this.placePlayer = placePlayer;
        this.onStateChange = onStateChange;
        this.getQualityTier = getQualityTier;

        this.state = 'exterior';   // exterior | entering | interior | exiting
        this.activeId = null;
        this.interior = null;
        this.returnState = null;
        this.entryTrigger = null;
        this.returnAnchor = null;
        this.disposed = false;
        // A trigger must not fire again until the player has left it once.
        // MCC_EXTERIOR_RETURN_MAIN sits only 2.4 units from the entry trigger,
        // so without this an exit would immediately re-enter.
        this.armed = false;
        // Last position seen by update(), so the diagnostic can report how far
        // the player still is from the entry trigger.
        this.lastPlayerPosition = new THREE.Vector3();
    }

    get locked() {
        return this.state === 'entering' || this.state === 'exiting';
    }

    /**
     * Point the controller at the entry trigger of a loaded exterior core.
     * Called by the host once the exterior facility core has streamed in; the
     * interior is NOT loaded here, and approaching the exterior must never
     * cause a load.
     */
    watchEntryTrigger(id, triggerObject, returnAnchorObject = null) {
        if (this.state !== 'exterior') return;
        this.entryTrigger = triggerObject ? { id, object: triggerObject } : null;
        // Held so the return position can be captured on the way IN. Both nodes
        // live in the exterior core, which FacilitySite streams asynchronously —
        // by the time the map has reloaded on exit it has not landed yet, so
        // looking the anchor up then finds nothing and the player is left at the
        // map's default spawn instead of outside the MCC.
        this.returnAnchor = returnAnchorObject ?? null;
    }

    /** Per-frame trigger test. Cheap: one Box3 containment against one node. */
    update(playerPosition) {
        this.lastPlayerPosition.copy(playerPosition);
        if (this.disposed || this.locked) return;
        const trigger = this.state === 'exterior'
            ? this.entryTrigger?.object
            : this.interior?.exitTrigger;
        if (!trigger || (this.state === 'exterior' && !trigger.parent)) return;

        const inside = this.containsPlayer(trigger, playerPosition);
        if (!inside) {
            this.armed = true;
            return;
        }
        if (!this.armed) return;
        this.armed = false;
        if (this.state === 'exterior') void this.enter(this.entryTrigger.id);
        else void this.exit();
    }

    containsPlayer(object, playerPosition) {
        object.updateWorldMatrix(true, false);
        _triggerBox.setFromObject(object);
        if (!_triggerBox.isEmpty()) {
            return _triggerBox.containsPoint(_playerPoint.copy(playerPosition));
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
        this.entryTrigger = null;
        this.returnAnchor = null;

        // Host tears the main world down: disposes MainMapFacilitySystem,
        // removes the main map, pauses main-world simulation. Exterior facility
        // visual LODs go with it.
        await this.enterEnvironment();

        const interior = new FacilityInterior({
            id,
            assets,
            loader: this.loader,
            maxAnisotropy: this.maxAnisotropy,
            tier: Math.max(selectInteriorTier(), Number(this.getQualityTier()) || 0),
            onCollidersChanged: () => this.onStateChange('interior-colliders'),
        });
        this.scene.add(interior.group);
        const ok = await interior.load();
        if (!ok) {
            // Do not strand the player in an empty scene.
            console.error(`[interior] ${id} failed to load; returning to the exterior`);
            interior.dispose();
            this.interior = null;
            this.activeId = null;
            await this.exitEnvironment(this.returnState);
            this.setState('exterior');
            return false;
        }

        this.interior = interior;
        this.activeId = id;
        const spawn = interior.spawnPosition();
        if (spawn) this.placePlayer(spawn);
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
        // unchanged MCC placement anchor.
        await this.exitEnvironment(returnState);

        this.returnState = null;
        this.setState('exterior');
        return true;
    }

    captureReturnState(id) {
        const state = {
            interiorId: id,
            anchorName: 'MCC_EXTERIOR_RETURN_MAIN',
            worldPosition: null,
            capturedAt: Date.now(),
        };
        if (this.returnAnchor) {
            this.returnAnchor.updateWorldMatrix(true, false);
            const position = this.returnAnchor.getWorldPosition(new THREE.Vector3());
            state.worldPosition = { x: position.x, y: position.y, z: position.z };
        } else {
            // Falling back to the player's own position is still far better than
            // the map's default spawn: they are standing in the gate.
            state.worldPosition = {
                x: this.lastPlayerPosition.x,
                y: this.lastPlayerPosition.y,
                z: this.lastPlayerPosition.z,
            };
            state.fallback = 'player-position';
            console.warn('[interior] MCC_EXTERIOR_RETURN_MAIN was not available; using the gate position for return');
        }
        return state;
    }

    setState(next) {
        this.state = next;
        // Spawning inside a trigger volume must not immediately fire it.
        if (next === 'interior' || next === 'exterior') this.armed = false;
        this.onStateChange(next);
    }

    getDebugState() {
        return {
            activeEnvironment: this.state === 'interior' ? `interior:${this.activeId}` : 'main-map',
            transitionState: this.state,
            locked: this.locked,
            watchingEntryTrigger: this.entryTrigger?.id ?? null,
            armed: this.armed,
            entryTrigger: this.entryTriggerDebug(),
            returnState: this.returnState ? { ...this.returnState } : null,
            interior: this.interior?.getDebugState() ?? null,
        };
    }

    // Where the entry trigger is and how far the player still has to walk.
    // MCC_GATE_ENTRY_TRIGGER is an empty marker, so it is invisible in-game and
    // there is otherwise no way to find it from the console.
    entryTriggerDebug() {
        const object = this.entryTrigger?.object;
        if (!object) return null;
        object.updateWorldMatrix(true, false);
        object.getWorldPosition(_triggerPoint);
        const dx = this.lastPlayerPosition.x - _triggerPoint.x;
        const dz = this.lastPlayerPosition.z - _triggerPoint.z;
        return {
            worldPosition: { x: +_triggerPoint.x.toFixed(2), y: +_triggerPoint.y.toFixed(2), z: +_triggerPoint.z.toFixed(2) },
            horizontalDistance: +Math.hypot(dx, dz).toFixed(2),
            radius: POINT_TRIGGER_RADIUS,
            insideNow: this.containsPlayer(object, this.lastPlayerPosition),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.interior?.dispose();
        this.interior = null;
        this.activeId = null;
        this.entryTrigger = null;
        this.returnAnchor = null;
        this.returnState = null;
        this.state = 'exterior';
    }
}

/**
 * Device tier for a complete interior. Mirrors selectFacilityMinimumLOD()'s
 * policy deliberately — same thresholds, separate function, because an interior
 * tier is a one-shot quality choice and an exterior minimum LOD is a floor for
 * distance streaming. Collapsing them would couple two unrelated decisions.
 *
 * navigator.deviceMemory is absent on iOS Safari and Firefox; the `undefined`
 * path falls through to tier 0, matching the existing exterior behaviour.
 */
export function selectInteriorTier() {
    const memory = navigator.deviceMemory;
    if (Number.isFinite(memory) && memory <= 2) return 2;
    if (Number.isFinite(memory) && memory <= 4) return 1;
    return 0;
}
