import * as THREE from 'three';
import { createFacilityWarehouse } from './facility-warehouse.js';
import {
    createFacilityBoundaryExpansion,
    trimFacilityBoundaryVisual,
} from './facility-boundary-expansion.js';

const COLLIDER_PREFIXES = ['COLLIDER_', 'COL_MPP_'];
const DEFAULT_LOD_DISTANCES = Object.freeze({ 0: 0, 1: 60, 2: 150 });
const IDENTITY_QUATERNION = new THREE.Quaternion();
const UNIT_SCALE = new THREE.Vector3(1, 1, 1);

function isCollider(object) {
    return COLLIDER_PREFIXES.some((prefix) => object.name.startsWith(prefix)) ||
        object.userData.assetRole === 'collision';
}

function forEachMaterial(object, callback) {
    if (!object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) callback(material);
}

function prepareVisual(root, level, maxAnisotropy, boundaryExpansion = null) {
    root.name = `${root.name || 'Facility'}_LOD${level}`;
    const trimmedTriangles = trimFacilityBoundaryVisual(
        root,
        boundaryExpansion?.trimVisualBounds,
    );
    if (trimmedTriangles) {
        console.info(`[facilities] ${boundaryExpansion.id} removed ${trimmedTriangles} obsolete boundary triangles from LOD${level}`);
    }
    root.traverse((object) => {
        object.userData.ignoreEditorSelection = true;
        if (!object.isMesh) return;
        object.userData.ignoreCollision = true;
        object.castShadow = level < 2;
        object.receiveShadow = level < 2;
        forEachMaterial(object, (material) => {
            for (const value of Object.values(material)) {
                if (!value?.isTexture) continue;
                value.anisotropy = maxAnisotropy;
                value.needsUpdate = true;
            }
        });
    });
}

function prepareCore(root, maxAnisotropy, boundaryExpansion = null) {
    const colliders = [];
    const disabledColliders = new Set(boundaryExpansion?.disabledColliderNames ?? []);
    root.traverse((object) => {
        object.userData.ignoreEditorSelection = true;
        if (!object.isMesh) return;
        const disabledCollider = disabledColliders.has(object.name);
        const collider = isCollider(object) && !disabledCollider;
        object.userData.ignoreCollision = !collider;
        object.castShadow = !collider;
        object.receiveShadow = !collider;
        if (collider) colliders.push(object);
        forEachMaterial(object, (material) => {
            if (collider || disabledCollider) material.visible = false;
            for (const value of Object.values(material)) {
                if (!value?.isTexture) continue;
                value.anisotropy = maxAnisotropy;
                value.needsUpdate = true;
            }
        });
    });
    return colliders;
}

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

function copyMarkerPlacement(root, marker, sourceMarkerPosition, target) {
    root.updateMatrixWorld(true);
    marker.updateMatrixWorld(true);

    const sourceMarkerMatrix = new THREE.Matrix4().compose(
        new THREE.Vector3().fromArray(sourceMarkerPosition),
        IDENTITY_QUATERNION,
        UNIT_SCALE,
    );
    const placementWorld = marker.matrixWorld.clone().multiply(sourceMarkerMatrix.invert());
    const placementLocal = root.matrixWorld.clone().invert().multiply(placementWorld);
    placementLocal.decompose(target.position, target.quaternion, target.scale);
    target.updateMatrix();
}

function hideMarkerMaterial(marker) {
    const originalMaterial = marker.material;
    if (!originalMaterial) return null;
    const hiddenMaterial = Array.isArray(originalMaterial)
        ? originalMaterial.map((material) => {
            const clone = material.clone();
            clone.visible = false;
            return clone;
        })
        : (() => {
            const clone = originalMaterial.clone();
            clone.visible = false;
            return clone;
        })();
    marker.material = hiddenMaterial;
    return { originalMaterial, hiddenMaterial };
}

function restoreMarkerMaterial(marker, record) {
    if (!record) return;
    marker.material = record.originalMaterial;
    const materials = Array.isArray(record.hiddenMaterial)
        ? record.hiddenMaterial
        : [record.hiddenMaterial];
    for (const material of materials) material.dispose();
}

class FacilitySite {
    constructor({
        config,
        root,
        marker,
        loader,
        camera,
        maxAnisotropy,
        minimumLOD,
        onCollidersChanged,
    }) {
        this.config = config;
        this.root = root;
        this.marker = marker;
        this.loader = loader;
        this.camera = camera;
        this.maxAnisotropy = maxAnisotropy;
        this.minimumLOD = minimumLOD;
        this.onCollidersChanged = onCollidersChanged;
        this.generation = 0;
        this.started = false;
        this.disposed = false;
        this.farSeconds = 0;
        this.core = null;
        this.vehicles = null;
        this.corePromise = null;
        this.vehiclePromise = null;
        this.levels = new Map();
        this.levelPromises = new Map();
        this.markerMaterialRecord = null;
        this.warehouse = createFacilityWarehouse(config.warehouse, maxAnisotropy);
        this.boundaryExpansion = createFacilityBoundaryExpansion(config.boundaryExpansion);

        this.group = new THREE.Group();
        this.group.name = `${config.id}_FACILITY_RUNTIME`;
        this.group.userData.sceneEditorOwned = true;
        this.group.userData.ignoreEditorSelection = true;
        copyMarkerPlacement(root, marker, config.sourceMarkerPosition, this.group);

        this.lod = new THREE.LOD();
        this.lod.name = `${config.id}_VISUAL_LOD`;
        this.lod.autoUpdate = false;
        this.group.add(this.lod);
        if (this.boundaryExpansion) this.group.add(this.boundaryExpansion);
        if (this.warehouse) this.group.add(this.warehouse);
        root.add(this.group);

        this.aliasRecords = [];
        for (const aliasName of config.markerAliases ?? []) {
            const alias = root.getObjectByName(aliasName);
            if (!alias || alias === marker) continue;
            this.aliasRecords.push({
                object: alias,
                visible: alias.visible,
                ignoreCollision: alias.userData.ignoreCollision,
            });
            alias.visible = false;
            alias.userData.ignoreCollision = true;
        }
    }

    async loadScene(url, generation) {
        const gltf = await this.loader.loadAsync(url);
        if (this.disposed || generation !== this.generation) {
            disposeObject(gltf.scene);
            return null;
        }
        return gltf.scene;
    }

    begin() {
        if (this.started || this.disposed) return;
        this.started = true;
        this.farSeconds = 0;
        void this.ensureCore();
        void this.ensureLevel(2);
        console.info(`[facilities] ${this.config.id} streaming started`);
    }

    async ensureCore() {
        if (this.core || this.corePromise || !this.config.core) return this.corePromise;
        const generation = this.generation;
        this.corePromise = this.loadScene(this.config.core, generation)
            .then((root) => {
                if (!root) return null;
                root.name = `${this.config.id}_CORE`;
                const colliders = prepareCore(
                    root,
                    this.maxAnisotropy,
                    this.config.boundaryExpansion,
                );
                this.group.add(root);
                this.core = root;
                if (colliders.length) this.onCollidersChanged?.();
                return root;
            })
            .catch((error) => {
                console.error(`[facilities] failed to load ${this.config.id} core`, error);
                return null;
            })
            .finally(() => {
                if (generation === this.generation) this.corePromise = null;
            });
        return this.corePromise;
    }

    async ensureVehicles() {
        if (this.vehicles || this.vehiclePromise || !this.config.vehicles) return this.vehiclePromise;
        const generation = this.generation;
        this.vehiclePromise = this.loadScene(this.config.vehicles, generation)
            .then((root) => {
                if (!root) return null;
                root.name = `${this.config.id}_RUNTIME_VEHICLES`;
                prepareVisual(root, 0, this.maxAnisotropy);
                this.group.add(root);
                this.vehicles = root;
                return root;
            })
            .catch((error) => {
                console.error(`[facilities] failed to load ${this.config.id} vehicles`, error);
                return null;
            })
            .finally(() => {
                if (generation === this.generation) this.vehiclePromise = null;
            });
        return this.vehiclePromise;
    }

    async ensureLevel(level) {
        if (this.levels.has(level)) return this.levels.get(level);
        if (this.levelPromises.has(level)) return this.levelPromises.get(level);
        const url = this.config.lods[level];
        if (!url) return null;
        const generation = this.generation;
        const promise = this.loadScene(url, generation)
            .then((root) => {
                if (!root) return null;
                prepareVisual(
                    root,
                    level,
                    this.maxAnisotropy,
                    this.config.boundaryExpansion,
                );
                this.levels.set(level, root);
                this.rebuildLOD();
                if (level === 2 && !this.markerMaterialRecord) {
                    this.markerMaterialRecord = hideMarkerMaterial(this.marker);
                }
                console.info(`[facilities] ${this.config.id} LOD${level} ready`);
                return root;
            })
            .catch((error) => {
                console.error(`[facilities] failed to load ${this.config.id} LOD${level}`, error);
                return null;
            })
            .finally(() => {
                if (generation === this.generation) this.levelPromises.delete(level);
            });
        this.levelPromises.set(level, promise);
        return promise;
    }

    rebuildLOD() {
        for (const entry of [...this.lod.levels]) this.lod.remove(entry.object);
        this.lod.levels.length = 0;

        const lod0 = this.levels.get(0);
        const lod1 = this.levels.get(1);
        const lod2 = this.levels.get(2);
        if (lod0) {
            this.lod.addLevel(lod0, DEFAULT_LOD_DISTANCES[0], 0.1);
            if (lod1) this.lod.addLevel(lod1, DEFAULT_LOD_DISTANCES[1], 0.1);
            if (lod2) this.lod.addLevel(lod2, DEFAULT_LOD_DISTANCES[2], 0.1);
        } else if (lod1) {
            this.lod.addLevel(lod1, 0, 0.1);
            if (lod2) this.lod.addLevel(lod2, DEFAULT_LOD_DISTANCES[2], 0.1);
        } else if (lod2) {
            this.lod.addLevel(lod2, 0, 0.1);
        }
        this.updateLOD();
    }

    updateLOD() {
        if (!this.lod.levels.length) return;
        this.lod.update(this.camera);

        const selectedLevel = [...this.levels]
            .find(([, root]) => root.visible)?.[0];
        if (selectedLevel == null || selectedLevel >= this.minimumLOD) return;

        const fallbackLevel = [this.minimumLOD, this.minimumLOD + 1, 2]
            .find((level) => this.levels.has(level));
        if (fallbackLevel == null) return;
        for (const root of this.levels.values()) root.visible = false;
        this.levels.get(fallbackLevel).visible = true;
    }

    setMinimumLOD(level) {
        this.minimumLOD = THREE.MathUtils.clamp(Math.round(Number(level) || 0), 0, 2);
        this.updateLOD();
    }

    updateStreaming(distance, delta) {
        if (!this.started) {
            if (distance <= this.config.loadRadius) this.begin();
            return;
        }

        if (this.minimumLOD <= 1 && distance <= this.config.lod1LoadDistance) {
            void this.ensureLevel(1);
        }
        if (this.minimumLOD === 0 && distance <= this.config.lod0LoadDistance) {
            void this.ensureLevel(0);
        }
        if (this.config.vehicles && distance <= this.config.vehicleLoadDistance) {
            void this.ensureVehicles();
        }

        if (distance > this.config.unloadRadius) {
            this.farSeconds += delta;
            if (this.farSeconds >= this.config.unloadDelay) this.unload(true);
        } else {
            this.farSeconds = 0;
        }
    }

    unload(notifyCollision) {
        if (!this.started) return;
        const hadCore = Boolean(this.core);
        this.generation += 1;
        this.started = false;
        this.farSeconds = 0;

        for (const entry of [...this.lod.levels]) this.lod.remove(entry.object);
        this.lod.levels.length = 0;
        for (const root of this.levels.values()) disposeObject(root);
        this.levels.clear();
        this.levelPromises.clear();

        if (this.core) {
            this.group.remove(this.core);
            disposeObject(this.core);
            this.core = null;
        }
        if (this.vehicles) {
            this.group.remove(this.vehicles);
            disposeObject(this.vehicles);
            this.vehicles = null;
        }
        this.corePromise = null;
        this.vehiclePromise = null;

        restoreMarkerMaterial(this.marker, this.markerMaterialRecord);
        this.markerMaterialRecord = null;
        if (notifyCollision && hadCore) this.onCollidersChanged?.();
        console.info(`[facilities] ${this.config.id} unloaded`);
    }

    dispose() {
        if (this.disposed) return;
        this.unload(false);
        this.disposed = true;
        this.generation += 1;
        if (this.warehouse) {
            disposeObject(this.warehouse);
            this.warehouse = null;
        }
        if (this.boundaryExpansion) {
            disposeObject(this.boundaryExpansion);
            this.boundaryExpansion = null;
        }
        this.root.remove(this.group);
        for (const record of this.aliasRecords) {
            record.object.visible = record.visible;
            record.object.userData.ignoreCollision = record.ignoreCollision;
        }
        this.aliasRecords.length = 0;
    }

    getDebugState(playerPosition) {
        this.group.getWorldPosition(FacilitySite._worldPosition);
        return {
            id: this.config.id,
            distance: playerPosition.distanceTo(FacilitySite._worldPosition),
            started: this.started,
            core: Boolean(this.core),
            vehicles: Boolean(this.vehicles),
            levels: [...this.levels.keys()].sort(),
            warehouse: this.warehouse?.userData.warehouseDebug ?? null,
            boundaryExpansion: this.boundaryExpansion?.userData.boundaryExpansionDebug ?? null,
        };
    }
}

FacilitySite._worldPosition = new THREE.Vector3();

export class MainMapFacilitySystem {
    constructor({
        root,
        camera,
        player,
        loader,
        facilities,
        maxAnisotropy = 1,
        minimumLOD = 0,
        onCollidersChanged = () => {},
    }) {
        this.root = root;
        this.camera = camera;
        this.player = player;
        this.loader = loader;
        this.minimumLOD = minimumLOD;
        this.streamAccumulator = 0;
        this.disposed = false;
        this.sites = [];

        for (const config of facilities) {
            const marker = root.getObjectByName(config.markerName);
            if (!marker) {
                console.warn(`[facilities] marker not found: ${config.markerName}`);
                continue;
            }
            this.sites.push(new FacilitySite({
                config,
                root,
                marker,
                loader,
                camera,
                maxAnisotropy,
                minimumLOD,
                onCollidersChanged,
            }));
        }
        console.info(`[facilities] registered ${this.sites.length}/${facilities.length} main-map sites`);
    }

    update(delta) {
        if (this.disposed) return;
        for (const site of this.sites) site.updateLOD();

        this.streamAccumulator += delta;
        if (this.streamAccumulator < 0.25) return;
        const step = this.streamAccumulator;
        this.streamAccumulator = 0;
        for (const site of this.sites) {
            site.group.getWorldPosition(MainMapFacilitySystem._worldPosition);
            const distance = this.player.position.distanceTo(MainMapFacilitySystem._worldPosition);
            site.updateStreaming(distance, step);
        }
    }

    setCamera(camera) {
        if (!camera || camera === this.camera) return;
        this.camera = camera;
        for (const site of this.sites) site.camera = camera;
    }

    setMinimumLOD(level) {
        this.minimumLOD = THREE.MathUtils.clamp(Math.round(Number(level) || 0), 0, 2);
        for (const site of this.sites) site.setMinimumLOD(this.minimumLOD);
    }

    getDebugState() {
        return {
            minimumLOD: this.minimumLOD,
            sites: this.sites.map((site) => site.getDebugState(this.player.position)),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        for (const site of this.sites) site.dispose();
        this.sites.length = 0;
    }
}

MainMapFacilitySystem._worldPosition = new THREE.Vector3();

export function selectFacilityMinimumLOD() {
    const memory = navigator.deviceMemory;
    if (Number.isFinite(memory) && memory <= 2) return 2;
    if (Number.isFinite(memory) && memory <= 4) return 1;
    return 0;
}
