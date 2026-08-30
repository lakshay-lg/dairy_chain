// Click-to-place vegetation tool. A peer of RoadEditor and RiverEditor: same
// attach/detach/setMode/toJSON/load/beginExport surface, same root-local
// coordinates, same per-scene persistence.
//
// Owns no geometry. All geometry lives in VegetationField.

import * as THREE from 'three';
import { VegetationField } from '../systems/vegetation/vegetation-field.js';
import { SPECIES_PRESETS, SPECIES_IDS, PICKER_GROUPS } from '../systems/vegetation/species-presets.js';

export const VEGETATION_MODES = new Set(['plant']);

export const VEGETATION_DEFAULTS = Object.freeze({
    species: 'Any tree',
    scaleMin: 0.85,
    scaleMax: 1.25,
    randomYaw: true,
    maxSlope: 32,
    snapToGround: true,
    avoidPaths: true,
    // Vegetation debug sessions start in full-detail mode so tree reviews do
    // not silently show the simplified LOD2 crowns. The dropdown can still be
    // switched back to Auto for performance comparisons.
    lodMode: 'lod0',
});

// Debug LOD override. 'auto' runs the two distance-driven tiers; 'lod0'
// forces everything inside the cull radius to full detail, so the cost of the
// LOD system can be measured by toggling between them.
export const LOD_MODE_OPTIONS = Object.freeze({
    'Auto (LOD0 + LOD2)': 'auto',
    'LOD0 only (no LOD)': 'lod0',
});

// Options the dropdown offers beyond the 12 concrete species.
export const SPECIES_OPTIONS = Object.freeze(['Any', 'Any tree', 'Any bush', ...SPECIES_IDS]);

// A trunk on a slope shows a gap on its uphill side unless its base is pushed
// a little under the surface.
const BASE_SINK = 0.15;
// A road or river surface found within this vertical window of the ground point
// means the click landed on a path, not on plantable ground.
const PATH_CLEARANCE = 2.5;

function hasEditorFlag(object, flag) {
    let current = object;
    while (current) {
        if (current.userData?.[flag]) return true;
        current = current.parent;
    }
    return false;
}

export class VegetationEditor {
    constructor({ camera, domElement, transformControl, onChanged = () => {}, onColliderChanged = () => {} }) {
        this.camera = camera;
        this.domElement = domElement;
        this.transformControl = transformControl;
        this.onChanged = onChanged;
        this.onColliderChanged = onColliderChanged;
        this.root = null;
        this.field = null;
        this.mode = 'off';
        this.debugEnabled = false;
        this.settings = { ...VEGETATION_DEFAULTS };
        this.selectedId = null;
        this.pointerDown = null;
        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();
        this.down = new THREE.Vector3(0, -1, 0);

        // TransformControls needs a real Object3D to drag. Rather than making
        // every instance an Object3D (which would destroy instancing), one
        // proxy stands in for whichever instance is selected.
        this.proxy = new THREE.Object3D();
        this.proxy.name = 'SceneEditor_VegetationProxy';
        this.proxy.userData.sceneEditorOwned = true;
        this.proxy.userData.ignoreCollision = true;
        this.proxy.userData.ignoreEditorSelection = true;

        this.boundPointerDown = (event) => {
            if (!VEGETATION_MODES.has(this.mode) || event.button !== 0) return;
            this.pointerDown = { x: event.clientX, y: event.clientY };
        };
        this.boundPointerUp = (event) => this.handlePointerUp(event);
        this.boundKeyDown = (event) => {
            if (!VEGETATION_MODES.has(this.mode)) return;
            if (event.key === 'Escape') this.select(null);
            if (event.key === 'Delete' || event.key === 'Backspace') this.deleteSelected();
        };
        this.boundObjectChange = () => this.commitProxy();

        domElement.addEventListener('pointerdown', this.boundPointerDown, true);
        domElement.addEventListener('pointerup', this.boundPointerUp, true);
        window.addEventListener('keydown', this.boundKeyDown);
        transformControl.addEventListener('objectChange', this.boundObjectChange);
    }

    attach(root, data = null) {
        this.detach();
        this.root = root;
        this.field = new VegetationField(root, {
            onColliderChanged: () => this.onColliderChanged(),
        });
        root.add(this.proxy);
        // Re-apply the debug LOD override so a scene switch cannot silently
        // reset the toggle while the GUI still shows the previous value.
        this.field.setLodMode(this.debugEnabled ? this.settings.lodMode : 'auto');
        if (data) this.field.load(data);
    }

    detach() {
        this.select(null);
        this.proxy.removeFromParent();
        this.field?.dispose();
        this.field = null;
        this.root = null;
    }

    setMode(mode) {
        this.mode = VEGETATION_MODES.has(mode) ? mode : 'off';
        if (this.mode === 'off') this.select(null);
    }

    setDebugEnabled(enabled) {
        this.debugEnabled = Boolean(enabled);
        this.field?.setLodMode(this.debugEnabled ? this.settings.lodMode : 'auto');
    }

    configure(values = {}) {
        Object.assign(this.settings, values);
        this.settings.scaleMin = Math.max(0.1, Number(this.settings.scaleMin) || 0.1);
        this.settings.scaleMax = Math.max(this.settings.scaleMin, Number(this.settings.scaleMax) || this.settings.scaleMin);
        // Debug A/B switch, forwarded straight through — it lives on the field
        // because that is what decides tiers, and it is deliberately not part of
        // toJSON(): it describes how the world is being measured, not what it is.
        this.field?.setLodMode(this.debugEnabled ? this.settings.lodMode : 'auto');
    }

    // Vegetation-only counters for the debug GUI. Null before attach.
    getFieldState() {
        return this.field?.getDebugState() ?? null;
    }

    // Resolves the dropdown selection to a concrete species id, rolling the
    // randomizing entries. Called once per placement; the result is stored.
    resolveSpecies() {
        const choice = this.settings.species;
        if (SPECIES_PRESETS[choice]) return choice;
        const pool = choice === 'Any bush' ? PICKER_GROUPS.bush
            : choice === 'Any tree' ? PICKER_GROUPS.tree
                : PICKER_GROUPS.all;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    toJSON() {
        return this.field?.toJSON() ?? { instances: [] };
    }

    load(data) {
        this.select(null);
        this.field?.load(data ?? {});
    }

    clear() {
        this.select(null);
        this.field?.clear();
        this.onChanged('vegetation-cleared');
    }

    update(args = {}) {
        // Picking always uses the editor camera, but runtime LOD must follow
        // whichever camera is currently rendering (gameplay in Play mode,
        // editor while authoring).
        this.field?.update({ camera: args.camera ?? this.camera, time: args.time ?? 0 });
    }

    // The invisible trunk colliders must not be baked into an exported GLB.
    //
    // Also forces every instance to LOD0 for the duration of the export.
    // Left alone, the exported buckets would be whatever the last rebucket()
    // produced for the editor's camera: instances beyond `cull` are absent
    // from the scene graph entirely, and distant ones sit at LOD2 —
    // so exporting from a typical editing viewpoint would silently drop
    // distant plants and downgrade the rest.
    beginExport() {
        if (!this.field) return () => {};
        const field = this.field;
        const colliderVisible = field.colliderMesh.visible;
        const proxyVisible = this.proxy.visible;
        field.colliderMesh.visible = false;
        this.proxy.visible = false;

        // A large FINITE number, not Infinity: lodFor()'s distance compares
        // still resolve every instance to LOD0 with headroom far beyond any
        // real scene extent, and unlike Infinity this survives the
        // page.evaluate JSON channel the tests use to inspect field.settings.
        const FULL_DETAIL_DISTANCE = 1e6;
        const originalSettings = field.settings;
        field.settings = {
            ...originalSettings,
            lod0Distance: FULL_DETAIL_DISTANCE,
            cull: FULL_DETAIL_DISTANCE,
        };
        field.forceRebucket = true;
        field.rebucket();

        return () => {
            if (!this.field) return;
            field.settings = originalSettings;
            field.colliderMesh.visible = colliderVisible;
            this.proxy.visible = proxyVisible;
            field.forceRebucket = true;
            field.rebucket();
        };
    }

    eventNdc(event) {
        const rect = this.domElement.getBoundingClientRect();
        this.ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        return this.ndc;
    }

    // Mirrors river-editor.pointOnTerrain: skips instanced meshes, non-collidable
    // decoration, and editor-owned gizmos, and returns a ROOT-LOCAL point.
    groundAt(event) {
        if (!this.root) return null;
        this.raycaster.setFromCamera(this.eventNdc(event), this.camera);
        const hits = this.raycaster.intersectObject(this.root, true);
        for (const hit of hits) {
            const object = hit.object;
            if (!object.isMesh || !object.visible || object.isInstancedMesh) continue;
            if (object.userData.ignoreCollision || hasEditorFlag(object, 'sceneEditorOwned')) continue;
            const normal = hit.face
                ? hit.face.normal.clone().transformDirection(object.matrixWorld)
                : new THREE.Vector3(0, 1, 0);
            return { point: this.root.worldToLocal(hit.point.clone()), normal };
        }
        return null;
    }

    // RoadNetwork has no centreline-distance query, so both roads and rivers are
    // tested the same way: cast straight down onto their placed surfaces. Probing
    // the footprint's compass points as well as its centre rejects a trunk whose
    // canopy would overhang a road edge, not just one standing on the tarmac.
    onPath(localPoint, radius) {
        if (!this.root) return false;
        const offsets = [
            [0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius],
        ];
        for (const [dx, dz] of offsets) {
            const origin = this.root.localToWorld(
                new THREE.Vector3(localPoint.x + dx, localPoint.y + 2, localPoint.z + dz),
            );
            this.raycaster.set(origin, this.down);
            const hits = this.raycaster.intersectObject(this.root, true);
            for (const hit of hits) {
                if (hit.distance > PATH_CLEARANCE) break;
                if (!hit.object.isMesh || hit.object.isInstancedMesh) continue;
                if (hasEditorFlag(hit.object, 'sceneEditorOwned')) return true;
            }
        }
        return false;
    }

    plantAt(localPoint, normal) {
        if (!this.field) return null;
        const speciesId = this.resolveSpecies();
        const preset = SPECIES_PRESETS[speciesId];
        if (!preset) return null;

        if (normal) {
            const slope = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(normal.y, -1, 1)));
            if (slope > this.settings.maxSlope) return null;
        }
        if (this.settings.avoidPaths && this.onPath(localPoint, preset.boundsMax.radius * 0.5)) return null;

        const { scaleMin, scaleMax } = this.settings;
        const scale = scaleMin + Math.random() * (scaleMax - scaleMin);
        const id = this.field.addInstance({
            speciesId,
            variant: Math.floor(Math.random() * 3),
            x: localPoint.x,
            y: localPoint.y - (this.settings.snapToGround ? BASE_SINK : 0),
            z: localPoint.z,
            // No slope tilt: trees grow vertical regardless of the hillside.
            // Tilting them is what produces the pasted-on-perpendicular look.
            yaw: this.settings.randomYaw ? Math.random() * Math.PI * 2 : 0,
            sx: scale,
            sy: scale * (0.92 + Math.random() * 0.16),
            sz: scale,
            tint: hueJitter(),
        });
        this.onChanged('vegetation-planted');
        return id;
    }

    handlePointerUp(event) {
        if (!VEGETATION_MODES.has(this.mode) || event.button !== 0 || !this.field) return;
        if (!this.pointerDown) return;
        const dx = event.clientX - this.pointerDown.x;
        const dy = event.clientY - this.pointerDown.y;
        this.pointerDown = null;
        // Same 36 px² click-versus-drag threshold scene-editor already uses.
        if (dx * dx + dy * dy > 36) return;

        this.raycaster.setFromCamera(this.eventNdc(event), this.camera);
        const existing = this.field.raycast(this.raycaster);
        if (existing) {
            this.select(existing.id);
            return;
        }
        const ground = this.groundAt(event);
        if (ground) this.plantAt(ground.point, ground.normal);
    }

    select(id) {
        this.selectedId = null;
        if (id == null || !this.field) {
            if (this.transformControl.object === this.proxy) this.transformControl.detach();
            return;
        }
        const instance = this.field.getInstance(id);
        if (!instance) {
            if (this.transformControl.object === this.proxy) this.transformControl.detach();
            return;
        }
        this.selectedId = id;
        this.proxy.position.set(instance.x, instance.y, instance.z);
        this.proxy.rotation.set(0, instance.yaw, 0);
        this.proxy.scale.set(instance.sx, instance.sy, instance.sz);
        this.proxy.updateMatrix();
        this.transformControl.attach(this.proxy);
        this.transformControl.setMode?.('translate');
    }

    // Writes the dragged proxy transform back into the instance record.
    commitProxy() {
        if (this.transformControl.object !== this.proxy || this.selectedId == null || !this.field) return;
        this.field.updateInstance(this.selectedId, {
            x: this.proxy.position.x,
            y: this.proxy.position.y,
            z: this.proxy.position.z,
            yaw: this.proxy.rotation.y,
            sx: this.proxy.scale.x,
            sy: this.proxy.scale.y,
            sz: this.proxy.scale.z,
        });
        this.onChanged('vegetation-moved');
    }

    deleteSelected() {
        if (this.selectedId == null || !this.field) return;
        const id = this.selectedId;
        this.select(null);
        if (this.field.removeInstance(id)) this.onChanged('vegetation-removed');
    }
}

// A narrow per-instance hue/brightness jitter. instanceColor multiplies the
// baked occlusion ramp rather than replacing it, so keeping this close to white
// varies the plant without flattening its shading.
function hueJitter() {
    const value = 0.88 + Math.random() * 0.18;
    const warm = 0.96 + Math.random() * 0.08;
    const r = Math.round(THREE.MathUtils.clamp(value * warm, 0, 1) * 255);
    const g = Math.round(THREE.MathUtils.clamp(value, 0, 1) * 255);
    const b = Math.round(THREE.MathUtils.clamp(value * (1.02 - (warm - 0.96)), 0, 1) * 255);
    return (r << 16) | (g << 8) | b;
}
