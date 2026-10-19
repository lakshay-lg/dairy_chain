import * as THREE from 'three';
import { RoadEditor, SNAP_ANGLES } from './road-editor.js';
import { RiverEditor } from './river-editor.js';
import { VegetationEditor, SPECIES_OPTIONS, VEGETATION_DEFAULTS, LOD_MODE_OPTIONS } from './vegetation-editor.js';
import { createStandaloneBridge } from '../systems/environment/river.js';
import { thawTransforms } from '../core/static-transforms.js';

const EDIT_VERSION = 1;
const MODE_TO_ROAD_MODE = Object.freeze({
    Play: 'off',
    'NPC Navigation': 'off',
    'Edit Items': 'off',
    'Build Roads': 'build',
    'Move Road Nodes': 'move',
    'Delete Road Nodes': 'delete',
    'Build Rivers': 'off',
    'Move River Nodes': 'off',
    'Delete River Nodes': 'off',
    'Select River Branch': 'off',
    'Plant Vegetation': 'off',
});
const MODE_TO_RIVER_MODE = Object.freeze({
    Play: 'off',
    'NPC Navigation': 'off',
    'Edit Items': 'off',
    'Build Roads': 'off',
    'Move Road Nodes': 'off',
    'Delete Road Nodes': 'off',
    'Build Rivers': 'build',
    'Move River Nodes': 'move',
    'Delete River Nodes': 'delete',
    'Select River Branch': 'select',
    'Plant Vegetation': 'off',
});
const MODE_TO_VEGETATION_MODE = Object.freeze({
    Play: 'off',
    'NPC Navigation': 'off',
    'Edit Items': 'off',
    'Build Roads': 'off',
    'Move Road Nodes': 'off',
    'Delete Road Nodes': 'off',
    'Build Rivers': 'off',
    'Move River Nodes': 'off',
    'Delete River Nodes': 'off',
    'Select River Branch': 'off',
    'Plant Vegetation': 'plant',
});

function sceneKey(sceneId) {
    const text = String(sceneId);
    const base = text.split(/[\\/]/).pop().replace(/\.[^.]+$/, '') || 'scene';
    const slug = base.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'scene';
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return `${slug}-${(hash >>> 0).toString(36)}`;
}

function objectPath(root, object) {
    const path = [];
    let current = object;
    while (current && current !== root) {
        const parent = current.parent;
        if (!parent) return null;
        const index = parent.children.indexOf(current);
        if (index < 0) return null;
        path.unshift(index);
        current = parent;
    }
    return current === root ? path : null;
}

function objectAtPath(root, path) {
    let object = root;
    for (const index of path) {
        object = object?.children[index];
        if (!object) return null;
    }
    return object;
}

function hasEditorFlag(object, flag) {
    let current = object;
    while (current) {
        if (current.userData?.[flag]) return true;
        current = current.parent;
    }
    return false;
}

function validVector(values, size) {
    return Array.isArray(values) && values.length === size && values.every((value) => Number.isFinite(Number(value)));
}

function graphHasRenderableNetwork(graph) {
    return Array.isArray(graph?.edges) && graph.edges.length > 0;
}

function disposeObjectResources(object) {
    object.traverse((child) => {
        child.geometry?.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material?.dispose();
    });
}

function downloadBlob(blob, filename) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

export class SceneEditor {
    constructor({
        viewport,
        domElement,
        transformControl,
        onGeometryChanged = () => {},
        onRequestReload = () => {},
        onCaptureChange = () => {},
        onModeChange = () => {},
    }) {
        if (!viewport?.camera || !viewport?.controls) {
            throw new Error('SceneEditor requires a dedicated EditorViewport');
        }
        this.viewport = viewport;
        this.camera = viewport.camera;
        this.domElement = domElement;
        this.controls = viewport.controls;
        this.transformControl = transformControl;
        this.transformControl.enabled = false;
        this.onGeometryChanged = onGeometryChanged;
        this.onRequestReload = onRequestReload;
        this.onCaptureChange = onCaptureChange;
        this.onModeChange = onModeChange;
        this.debugEnabled = false;
        this.sceneId = null;
        this.root = null;
        this.loadToken = 0;
        this.transformRecords = new Map();
        this.bridges = [];
        this.nextBridgeId = 1;
        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();
        this.pointerDown = null;
        this.controllers = [];
        this.nodeWidthController = null;
        this.riverNodeWidthController = null;
        this.riverNodeHeightController = null;
        this.riverBranchBankController = null;
        this.geometryChangeTimer = null;
        this.navigationCaptured = false;

        this.settings = {
            scene: 'No scene attached',
            mode: 'Play',
            transform: 'translate',
            selectedObject: 'None',
            bridgeHelp: 'Use Edit Items + T/R/S',
            saveStatus: 'Not saved',
            roadStyle: 'curved',
            roadSurface: 'asphalt',
            roadBridge: false,
            roadWidth: 7,
            roadLanes: 2,
            roadSidewalk: 1.4,
            roadSmoothness: 18,
            bridgeHeight: 6,
            angleSnap: 'Off',
            selectedNodeWidth: 7,
            riverBankStyle: 'Terrain',
            riverWidth: 6,
            riverBankWidth: 1.25,
            riverBankDrop: 0.5,
            riverNaturalness: 0.5,
            riverBedDepth: 0.75,
            riverWaterLift: 0.03,
            riverSmoothness: 16,
            riverFlowSpeed: 0.09,
            selectedRiverNodeWidth: 6,
            selectedRiverNodeHeight: 0,
            selectedRiverBranchBank: 'Muddy',
            vegetationSpecies: VEGETATION_DEFAULTS.species,
            vegetationScaleMin: VEGETATION_DEFAULTS.scaleMin,
            vegetationScaleMax: VEGETATION_DEFAULTS.scaleMax,
            vegetationRandomYaw: VEGETATION_DEFAULTS.randomYaw,
            vegetationMaxSlope: VEGETATION_DEFAULTS.maxSlope,
            vegetationSnapToGround: VEGETATION_DEFAULTS.snapToGround,
            vegetationAvoidPaths: VEGETATION_DEFAULTS.avoidPaths,
            vegetationLodMode: VEGETATION_DEFAULTS.lodMode,
            vegetationPlaced: 0,
            vegetationDrawn: 'none',
        };

        this.roadEditor = new RoadEditor({
            camera: this.camera,
            domElement,
            onChanged: (reason = 'road-network-changed') => {
                this.markDirty(reason.replaceAll('-', ' '));
                // Road ribbons are part of the static world collider. This is
                // especially visible for bridges: without a rebuild the raised
                // deck renders correctly but the player still collides only
                // with the terrain underneath and walks straight through it.
                this.scheduleGeometryChanged();
            },
            onSelectionChanged: (width) => {
                if (width != null) this.settings.selectedNodeWidth = width;
                this.nodeWidthController?.updateDisplay();
            },
        });
        this.riverEditor = new RiverEditor({
            camera: this.camera,
            domElement,
            onChanged: (reason, options = {}) => {
                this.markDirty(reason.replaceAll('-', ' '));
                if (options.collision !== false) this.scheduleGeometryChanged();
            },
            onSelectionChanged: ({ nodeWidth, nodeHeight, bankStyle }) => {
                if (nodeWidth != null) this.settings.selectedRiverNodeWidth = nodeWidth;
                if (nodeHeight != null) this.settings.selectedRiverNodeHeight = nodeHeight;
                if (bankStyle) this.settings.selectedRiverBranchBank = bankStyle === 'terrain' ? 'Terrain' : 'Muddy';
                this.riverNodeWidthController?.updateDisplay();
                this.riverNodeHeightController?.updateDisplay();
                this.riverBranchBankController?.updateDisplay();
            },
            onWarning: (message) => {
                console.warn('[river-editor]', message);
                this.settings.saveStatus = `Warning: ${message}`;
            },
        });
        this.vegetationEditor = new VegetationEditor({
            camera: this.camera,
            domElement,
            transformControl,
            onChanged: (reason) => this.markDirty(reason.replaceAll('-', ' ')),
            onColliderChanged: () => this.scheduleGeometryChanged(),
        });

        this.boundObjectChange = () => this.recordAttachedTransform();
        this.boundPointerDown = (event) => {
            if (!this.isItemMode() || event.button !== 0) return;
            this.pointerDown = { x: event.clientX, y: event.clientY };
        };
        this.boundPointerUp = (event) => this.handleItemPointerUp(event);
        transformControl.addEventListener('objectChange', this.boundObjectChange);
        domElement.addEventListener('pointerdown', this.boundPointerDown, true);
        domElement.addEventListener('pointerup', this.boundPointerUp, true);

        this.fileInput = document.createElement('input');
        this.fileInput.type = 'file';
        this.fileInput.accept = 'application/json,.json';
        this.fileInput.style.display = 'none';
        this.fileInput.addEventListener('change', async () => {
            const file = this.fileInput.files?.[0];
            this.fileInput.value = '';
            if (!file) return;
            try {
                const payload = JSON.parse(await file.text());
                if (payload.sceneId !== this.sceneId) {
                    throw new Error(`This edit file belongs to a different scene: ${payload.sceneId}`);
                }
                await this.persistPayload(payload);
                this.onRequestReload();
            } catch (error) {
                alert(`Could not import scene edits: ${error.message}`);
            }
        });
        document.body.appendChild(this.fileInput);
    }

    installGui(folder) {
        const sceneController = folder.add(this.settings, 'scene').name('Bound Scene').listen();
        if (sceneController.disable) sceneController.disable();
        this.controllers.push(sceneController);
        this.controllers.push(folder.add(this.settings, 'mode', Object.keys(MODE_TO_ROAD_MODE)).name('Editor Mode').onChange((value) => this.setMode(value)));
        this.controllers.push(folder.add(this.settings, 'transform', ['translate', 'rotate', 'scale']).name('Item Transform').onChange((value) => this.setTransformMode(value)));
        const selectedController = folder.add(this.settings, 'selectedObject').name('Selected Item').listen();
        if (selectedController.disable) selectedController.disable();
        this.controllers.push(selectedController);

        const bridgeFolder = folder.addFolder('Placeable Arch Bridge');
        const bridgeHelpController = bridgeFolder.add(this.settings, 'bridgeHelp').name('Transform');
        if (bridgeHelpController.disable) bridgeHelpController.disable();
        this.controllers.push(bridgeHelpController);

        const roadFolder = folder.addFolder('Road Builder');
        this.controllers.push(roadFolder.add(this.settings, 'roadStyle', ['curved', 'straight']).name('New Road Style').onChange(() => this.syncRoadSettings()));
        this.controllers.push(roadFolder.add(this.settings, 'roadSurface', ['asphalt', 'dirt']).name('New Surface').onChange(() => this.syncRoadSettings()));
        this.controllers.push(roadFolder.add(this.settings, 'roadBridge').name('New Road Bridge').onChange(() => this.syncRoadSettings()));
        this.controllers.push(roadFolder.add(this.settings, 'angleSnap', Object.keys(SNAP_ANGLES)).name('Angle Snap').onChange(() => this.syncRoadSettings()));
        this.controllers.push(roadFolder.add(this.settings, 'roadWidth', 3, 16, 0.5).name('Global Width').onChange(() => this.syncRoadSettings()));
        this.controllers.push(roadFolder.add(this.settings, 'roadLanes', 1, 4, 1).name('Lanes').onChange(() => this.syncRoadSettings()));
        this.controllers.push(roadFolder.add(this.settings, 'roadSidewalk', 0, 5, 0.1).name('Sidewalk/Shoulder').onChange(() => this.syncRoadSettings()));
        this.controllers.push(roadFolder.add(this.settings, 'roadSmoothness', 4, 30, 1).name('Curve Smoothness').onChange(() => this.syncRoadSettings()));
        this.controllers.push(roadFolder.add(this.settings, 'bridgeHeight', 1, 20, 0.5).name('Bridge Height').onChange(() => this.syncRoadSettings()));
        this.nodeWidthController = roadFolder.add(this.settings, 'selectedNodeWidth', 3, 20, 0.5).name('Selected Node Width').onChange((value) => this.roadEditor.setSelectedNodeWidth(value));

        const riverFolder = folder.addFolder('River Builder');
        this.controllers.push(riverFolder.add(this.settings, 'riverBankStyle', ['Muddy', 'Terrain']).name('New Bank Style').onChange(() => this.syncRiverSettings({ collision: false })));
        this.controllers.push(riverFolder.add(this.settings, 'riverFlowSpeed', -0.25, 0.25, 0.005).name('Visual Flow').onChange(() => this.syncRiverSettings({ collision: false })));
        this.controllers.push(riverFolder.add(this.settings, 'riverWidth', 2, 20, 0.25).name('Global Width').onChange(() => this.syncRiverSettings()));
        this.controllers.push(riverFolder.add(this.settings, 'riverBankWidth', 0.25, 4, 0.05).name('Bank Width').onChange(() => this.syncRiverSettings()));
        this.controllers.push(riverFolder.add(this.settings, 'riverBankDrop', 0, 3, 0.05).name('Bank Drop').onChange(() => this.syncRiverSettings()));
        this.controllers.push(riverFolder.add(this.settings, 'riverBedDepth', 0.2, 3, 0.05).name('Visible Bed Depth').onChange(() => this.syncRiverSettings()));
        this.controllers.push(riverFolder.add(this.settings, 'riverWaterLift', 0, 0.15, 0.005).name('Water Lift').onChange(() => this.syncRiverSettings()));
        this.controllers.push(riverFolder.add(this.settings, 'riverSmoothness', 4, 30, 1).name('Curve Smoothness').onChange(() => this.syncRiverSettings()));
        this.controllers.push(riverFolder.add(this.settings, 'riverNaturalness', 0, 1, 0.05).name('Naturalness').onChange(() => this.syncRiverSettings()));
        this.riverNodeWidthController = riverFolder.add(this.settings, 'selectedRiverNodeWidth', 1, 40, 0.25).name('Selected Node Width').onChange((value) => this.riverEditor.setSelectedNodeWidth(value));
        this.riverNodeHeightController = riverFolder.add(this.settings, 'selectedRiverNodeHeight', -2, 2, 0.01).name('Node Water Offset').onChange((value) => this.riverEditor.setSelectedNodeHeight(value));
        this.riverBranchBankController = riverFolder.add(this.settings, 'selectedRiverBranchBank', ['Muddy', 'Terrain']).name('Selected Branch Banks').listen().onChange((value) => this.riverEditor.setSelectedBranchBankStyle(value.toLowerCase()));

        const vegetationFolder = folder.addFolder('Vegetation');
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationSpecies', SPECIES_OPTIONS).name('Species').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationScaleMin', 0.3, 2, 0.05).name('Scale Min').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationScaleMax', 0.3, 2.5, 0.05).name('Scale Max').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationRandomYaw').name('Random Rotation').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationMaxSlope', 0, 70, 1).name('Max Slope (deg)').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationSnapToGround').name('Snap To Ground').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationAvoidPaths').name('Avoid Roads/Rivers').onChange(() => this.syncVegetationSettings()));
        // Debug A/B for measuring what the LOD system buys. Toggle this and
        // watch Draw Calls / Triangles in the Performance folder and the FPS
        // meter. Not saved with the scene — it describes how the world is being
        // measured, not what it is.
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationLodMode', LOD_MODE_OPTIONS).name('LOD Mode (debug)').onChange(() => this.syncVegetationSettings()));
        const placedController = vegetationFolder.add(this.settings, 'vegetationPlaced').name('Plants Placed').listen();
        if (placedController.disable) placedController.disable();
        const drawnController = vegetationFolder.add(this.settings, 'vegetationDrawn').name('Buckets / LOD Split').listen();
        if (drawnController.disable) drawnController.disable();

        const actions = {
            useGlobalNodeWidth: () => this.roadEditor.useGlobalWidthForSelected(),
            clearRoadNetwork: () => {
                if (confirm(`Clear roads only for ${this.settings.scene}?`)) this.roadEditor.clear();
            },
            addPlaceableBridge: () => this.addPlaceableBridge(),
            deleteSelectedBridge: () => this.deleteSelectedBridge(),
            useGlobalRiverNodeWidth: () => this.riverEditor.useGlobalWidthForSelected(),
            useTerrainRiverNodeHeight: () => this.riverEditor.useTerrainHeightForSelected(),
            reverseSelectedRiverBranch: () => this.riverEditor.reverseSelectedBranch(),
            clearRiverNetwork: () => {
                if (confirm(`Clear rivers only for ${this.settings.scene}?`)) this.riverEditor.clear();
            },
            deleteSelectedPlant: () => this.vegetationEditor.deleteSelected(),
            clearVegetation: () => {
                if (confirm(`Clear vegetation only for ${this.settings.scene}?`)) this.vegetationEditor.clear();
            },
            saveThisScene: () => this.save(),
            reloadSavedEdits: () => this.onRequestReload(),
            clearSavedEdits: () => this.clearSavedEdits(),
            downloadEditJSON: () => this.downloadJSON(),
            importEditJSON: () => this.fileInput.click(),
            frameTopView: () => this.frameTopView(),
        };
        folder.add(actions, 'frameTopView').name('Top View / Frame Scene');
        bridgeFolder.add(actions, 'addPlaceableBridge').name('Add at View Center');
        bridgeFolder.add(actions, 'deleteSelectedBridge').name('Delete Selected Bridge');
        roadFolder.add(actions, 'useGlobalNodeWidth').name('Node Width: Auto');
        roadFolder.add(actions, 'clearRoadNetwork').name('Clear Road Network');
        riverFolder.add(actions, 'useGlobalRiverNodeWidth').name('Node Width: Auto');
        riverFolder.add(actions, 'useTerrainRiverNodeHeight').name('Node Height: Terrain');
        riverFolder.add(actions, 'reverseSelectedRiverBranch').name('Reverse Selected Branch');
        riverFolder.add(actions, 'clearRiverNetwork').name('Clear River Network');
        vegetationFolder.add(actions, 'deleteSelectedPlant').name('Delete Selected Plant');
        vegetationFolder.add(actions, 'clearVegetation').name('Clear Vegetation');

        const saveFolder = folder.addFolder('Scene-Specific Save');
        saveFolder.add(actions, 'saveThisScene').name('Save This Scene');
        saveFolder.add(actions, 'reloadSavedEdits').name('Reload Saved Edits');
        saveFolder.add(actions, 'clearSavedEdits').name('Clear Saved Edits');
        saveFolder.add(actions, 'downloadEditJSON').name('Download Edit JSON');
        saveFolder.add(actions, 'importEditJSON').name('Import Edit JSON');
        const statusController = saveFolder.add(this.settings, 'saveStatus').name('Save Status').listen();
        if (statusController.disable) statusController.disable();
        this.controllers.push(statusController);
    }

    bridgeForObject(object) {
        let current = object;
        while (current && current !== this.root) {
            if (current.userData?.isEditorPlaceableBridge) return current;
            current = current.parent;
        }
        return null;
    }

    // Advertising billboards raycast-hit on one of their child meshes (the
    // screen, frame, a post/foot) — walk up to the whole billboard group so
    // Edit Items mode moves/rotates the billboard as one piece instead of
    // just the mesh that happened to be under the cursor.
    billboardForObject(object) {
        let current = object;
        while (current && current !== this.root) {
            if (current.userData?.isAdvertisingBillboard) return current;
            current = current.parent;
        }
        return null;
    }

    bridgePlacementPoint() {
        if (!this.root) return new THREE.Vector3();
        this.root.updateMatrixWorld(true);
        this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
        const hit = this.raycaster.intersectObject(this.root, true).find(({ object }) =>
            object.visible &&
            !object.isInstancedMesh &&
            !object.userData.ignoreCollision &&
            !hasEditorFlag(object, 'sceneEditorOwned') &&
            !object.name.toLowerCase().includes('sky'),
        );
        if (hit) return this.root.worldToLocal(hit.point.clone());
        return this.root.worldToLocal(this.controls.target.clone());
    }

    createPlaceableBridge(record = null) {
        if (!this.root) return null;
        const halfWidth = 4;
        const bridge = createStandaloneBridge(
            new THREE.Vector3(0, 0, -halfWidth),
            new THREE.Vector3(0, 0, halfWidth),
            20,
        );
        const requestedId = Number(record?.id);
        const id = Number.isInteger(requestedId) && requestedId > 0 ? requestedId : this.nextBridgeId;
        this.nextBridgeId = Math.max(this.nextBridgeId, id + 1);
        bridge.name = `SceneEditor_PlaceableArchBridge_${id}`;
        bridge.userData.sceneEditorOwned = true;
        bridge.userData.isEditorPlaceableBridge = true;
        bridge.userData.editorBridgeId = id;
        bridge.receiveShadow = true;

        if (validVector(record?.position, 3)) bridge.position.fromArray(record.position.map(Number));
        else {
            const groundOffset = bridge.position.y;
            bridge.position.copy(this.bridgePlacementPoint());
            bridge.position.y += groundOffset;
        }
        if (validVector(record?.quaternion, 4)) bridge.quaternion.fromArray(record.quaternion.map(Number)).normalize();
        if (validVector(record?.scale, 3)) {
            bridge.scale.fromArray(record.scale.map((value) => THREE.MathUtils.clamp(Number(value), 0.05, 20)));
        }
        bridge.updateMatrix();
        this.root.add(bridge);
        this.bridges.push(bridge);
        return bridge;
    }

    addPlaceableBridge() {
        if (!this.root) return null;
        const bridge = this.createPlaceableBridge();
        if (!bridge) return null;
        this.setMode('Edit Items');
        this.transformControl.attach(bridge);
        this.transformControl.setMode(this.settings.transform);
        this.settings.selectedObject = `Placeable Arch Bridge ${bridge.userData.editorBridgeId}`;
        this.markDirty('Added placeable arch bridge');
        this.scheduleGeometryChanged();
        for (const controller of this.controllers) controller.updateDisplay?.();
        return bridge;
    }

    deleteSelectedBridge() {
        const bridge = this.bridgeForObject(this.transformControl.object);
        if (!bridge) return false;
        this.transformControl.detach();
        this.bridges = this.bridges.filter((candidate) => candidate !== bridge);
        bridge.removeFromParent();
        disposeObjectResources(bridge);
        this.settings.selectedObject = 'None';
        this.markDirty('Deleted placeable arch bridge');
        this.scheduleGeometryChanged();
        for (const controller of this.controllers) controller.updateDisplay?.();
        return true;
    }

    clearPlaceableBridges() {
        this.transformControl.detach();
        for (const bridge of this.bridges) {
            bridge.removeFromParent();
            disposeObjectResources(bridge);
        }
        this.bridges = [];
        this.nextBridgeId = 1;
    }

    loadPlaceableBridges(records) {
        this.clearPlaceableBridges();
        for (const record of Array.isArray(records) ? records : []) this.createPlaceableBridge(record);
    }

    serializePlaceableBridges() {
        return this.bridges.map((bridge) => ({
            id: bridge.userData.editorBridgeId,
            kind: 'faceted-arch',
            position: bridge.position.toArray(),
            quaternion: bridge.quaternion.toArray(),
            scale: bridge.scale.toArray(),
        }));
    }

    setDebugEnabled(enabled) {
        this.debugEnabled = enabled;
        this.vegetationEditor.setDebugEnabled(enabled);
        this.setMode(enabled ? this.settings.mode : 'Play');
    }

    setMode(mode) {
        const nextMode = this.debugEnabled && MODE_TO_ROAD_MODE[mode] != null ? mode : 'Play';
        this.settings.mode = nextMode;
        this.roadEditor.setMode(MODE_TO_ROAD_MODE[nextMode]);
        this.riverEditor.setMode(MODE_TO_RIVER_MODE[nextMode]);
        this.vegetationEditor.setMode(MODE_TO_VEGETATION_MODE[nextMode]);
        if (nextMode !== 'Edit Items') {
            this.transformControl.detach();
            this.settings.selectedObject = 'None';
        }
        const editorNavigation = nextMode !== 'Play';
        this.setNavigationCaptured(editorNavigation);
        this.transformControl.enabled = editorNavigation && nextMode !== 'NPC Navigation';
        this.onModeChange(nextMode);
        for (const controller of this.controllers) controller.updateDisplay?.();
    }

    setNavigationCaptured(capturing) {
        const next = Boolean(capturing);
        const changed = next !== this.navigationCaptured;
        this.navigationCaptured = next;
        if (next) this.viewport.activate(this.sceneId, this.root);
        else this.viewport.deactivate();
        this.transformControl.enabled = next;
        if (changed) this.onCaptureChange(next);
    }

    frameTopView() {
        this.viewport.frameScene(this.root);
    }

    setTransformMode(mode) {
        if (!['translate', 'rotate', 'scale'].includes(mode)) return;
        this.settings.transform = mode;
        this.transformControl.setMode(mode);
        for (const controller of this.controllers) controller.updateDisplay?.();
    }

    capturesInput() {
        return this.navigationCaptured;
    }

    isItemMode() {
        return this.navigationCaptured && this.settings.mode === 'Edit Items';
    }

    syncRoadSettings() {
        const previous = this.roadEditor.network?.opts;
        const geometryChanged = previous && (
            previous.width !== this.settings.roadWidth ||
            previous.sidewalk !== this.settings.roadSidewalk ||
            previous.smooth !== this.settings.roadSmoothness ||
            previous.bridgeH !== this.settings.bridgeHeight
        );
        this.roadEditor.configure({
            style: this.settings.roadStyle,
            surface: this.settings.roadSurface,
            bridge: this.settings.roadBridge,
            snap: this.settings.angleSnap,
            width: this.settings.roadWidth,
            lanes: this.settings.roadLanes,
            sidewalk: this.settings.roadSidewalk,
            smooth: this.settings.roadSmoothness,
            bridgeHeight: this.settings.bridgeHeight,
        });
        this.markDirty('Road settings changed');
        if (geometryChanged) this.scheduleGeometryChanged();
    }

    syncRiverSettings({ collision = true } = {}) {
        this.riverEditor.configure({
            bankStyle: this.settings.riverBankStyle.toLowerCase(),
            width: this.settings.riverWidth,
            bankWidth: this.settings.riverBankWidth,
            bedDepth: this.settings.riverBedDepth,
            bankDrop: this.settings.riverBankDrop,
            naturalness: this.settings.riverNaturalness,
            waterLift: this.settings.riverWaterLift,
            smooth: this.settings.riverSmoothness,
            flowSpeed: this.settings.riverFlowSpeed,
            wadingDepth: 0.40,
        });
        this.markDirty('River settings changed');
        if (collision) this.scheduleGeometryChanged();
    }

    syncVegetationSettings() {
        this.vegetationEditor.configure({
            species: this.settings.vegetationSpecies,
            scaleMin: this.settings.vegetationScaleMin,
            scaleMax: this.settings.vegetationScaleMax,
            randomYaw: this.settings.vegetationRandomYaw,
            maxSlope: this.settings.vegetationMaxSlope,
            snapToGround: this.settings.vegetationSnapToGround,
            avoidPaths: this.settings.vegetationAvoidPaths,
            lodMode: this.settings.vegetationLodMode,
        });
    }

    // Refreshes the read-only vegetation counters. Called from update(), and the
    // controllers are .listen()ing, so the GUI picks the new values up itself.
    syncVegetationReadout() {
        const state = this.vegetationEditor.getFieldState();
        if (!state) {
            this.settings.vegetationPlaced = 0;
            this.settings.vegetationDrawn = 'none';
            return;
        }
        this.settings.vegetationPlaced = state.instances;
        this.settings.vegetationDrawn = `${state.buckets} buckets · LOD0 ${state.atLod0} / LOD2 ${state.atLod2}`;
    }

    syncSettingsFromRiverData() {
        const opts = this.riverEditor.network?.opts;
        if (!opts) return;
        this.settings.riverWidth = opts.width;
        this.settings.riverBankWidth = opts.bankWidth;
        this.settings.riverBedDepth = opts.bedDepth;
        this.settings.riverBankDrop = opts.bankDrop;
        this.settings.riverNaturalness = opts.naturalness;
        this.settings.riverWaterLift = opts.waterLift;
        this.settings.riverSmoothness = opts.smooth;
        this.settings.riverFlowSpeed = opts.flowSpeed;
        for (const controller of this.controllers) controller.updateDisplay?.();
    }

    scheduleGeometryChanged(delay = 350) {
        clearTimeout(this.geometryChangeTimer);
        const root = this.root;
        this.geometryChangeTimer = setTimeout(() => {
            this.geometryChangeTimer = null;
            if (root !== this.root || !root) return;
            // Carve first: the collider is then built from the cut terrain.
            this.riverEditor.syncTerrainCarve();
            this.onGeometryChanged(root);
        }, delay);
    }

    syncSettingsFromRoadData() {
        const opts = this.roadEditor.network?.opts;
        if (!opts) return;
        this.settings.roadWidth = opts.width;
        this.settings.roadLanes = opts.lanes;
        this.settings.roadSidewalk = opts.sidewalk;
        this.settings.roadSmoothness = opts.smooth;
        this.settings.bridgeHeight = opts.bridgeH;
        for (const controller of this.controllers) controller.updateDisplay?.();
    }

    async attachScene(sceneId, root) {
        this.detachScene();
        const token = this.loadToken;
        this.sceneId = String(sceneId);
        this.root = root;
        this.settings.scene = `${this.sceneId} [${sceneKey(this.sceneId)}]`;
        this.settings.saveStatus = 'Loading scene edits…';
        this.transformRecords.clear();
        this.roadEditor.attach(root);
        this.riverEditor.attach(root);
        this.vegetationEditor.attach(root);

        const payload = await this.loadPayload();
        if (token !== this.loadToken || root !== this.root) return;
        if (payload) {
            this.applyTransforms(payload.transforms ?? []);
            this.roadEditor.load(payload.roads ?? {});
            this.riverEditor.load(payload.rivers ?? {});
            this.vegetationEditor.load(payload.vegetation ?? {});
            this.loadPlaceableBridges(payload.bridges ?? []);
            this.settings.saveStatus =
                `Loaded ${payload.storage ?? 'saved'} · ` +
                `Roads ${payload.roads?.nodes?.length ?? 0}/${payload.roads?.edges?.length ?? 0} · ` +
                `Rivers ${payload.rivers?.nodes?.length ?? 0}/${payload.rivers?.edges?.length ?? 0}`;
        } else {
            this.loadPlaceableBridges([]);
            this.settings.saveStatus = 'No saved edits for this scene';
        }
        this.syncSettingsFromRoadData();
        this.syncSettingsFromRiverData();
        this.setMode(this.settings.mode);
        // Saved river water sits below Ground by design. Reapply the rendered
        // terrain opening before rebuilding collision, otherwise a freshly
        // loaded river is present but completely covered until the next edit.
        this.riverEditor.syncTerrainCarve();
        this.onGeometryChanged(root);
    }

    detachScene() {
        this.loadToken += 1;
        if (this.settings.mode === 'NPC Navigation') this.setMode('Play');
        this.setNavigationCaptured(false);
        this.transformControl.detach();
        clearTimeout(this.geometryChangeTimer);
        this.geometryChangeTimer = null;
        this.clearPlaceableBridges();
        this.roadEditor.detach();
        this.riverEditor.detach();
        this.vegetationEditor.detach();
        this.sceneId = null;
        this.root = null;
        this.transformRecords.clear();
        this.settings.scene = 'No scene attached';
        this.settings.selectedObject = 'None';
    }

    localStorageKey() {
        return this.sceneId ? `farmSceneEdits:v${EDIT_VERSION}:${sceneKey(this.sceneId)}` : null;
    }

    async loadPayload() {
        if (!this.sceneId) return null;
        let projectPayload = null;
        let localPayload = null;
        try {
            const response = await fetch(`./public/assets/scene-edits/${sceneKey(this.sceneId)}.json`, { cache: 'no-store' });
            if (response.ok) projectPayload = await response.json();
        } catch (error) {
            console.info('[scene-editor] project edit file unavailable', error);
        }
        try {
            const raw = localStorage.getItem(this.localStorageKey());
            if (raw) localPayload = JSON.parse(raw);
        } catch (error) {
            console.warn('[scene-editor] local edit data could not be read', error);
        }
        const candidates = [projectPayload, localPayload]
            .filter((payload) => payload?.version === EDIT_VERSION && payload.sceneId === this.sceneId)
            .sort((a, b) => String(b.savedAt ?? '').localeCompare(String(a.savedAt ?? '')));
        if (!candidates.length) return null;
        let selected = candidates[0];
        const recoveredGraphs = [];
        // Browser-local is an immediate save fallback, but an empty/stale
        // graph must not silently erase a non-empty Git-tracked network. This
        // can happen when an older tab saves before its async scene payload has
        // finished loading. Preserve other newer local edits and recover only
        // the missing graph sections from the project file.
        if (
            selected === localPayload &&
            candidates.includes(projectPayload)
        ) {
            for (const key of ['roads', 'rivers']) {
                if (
                    !graphHasRenderableNetwork(selected[key]) &&
                    graphHasRenderableNetwork(projectPayload[key])
                ) {
                    if (selected === localPayload) selected = { ...localPayload };
                    selected[key] = projectPayload[key];
                    recoveredGraphs.push(key);
                }
            }
        }
        selected.storage = selected === projectPayload
            ? 'project-file'
            : recoveredGraphs.length
                ? `browser-local + project ${recoveredGraphs.join('/')}`
                : 'browser-local';
        return selected;
    }

    applyTransforms(records) {
        if (!this.root) return;
        for (const record of records) {
            if (!Array.isArray(record.path)) continue;
            const object = objectAtPath(this.root, record.path);
            if (!object || hasEditorFlag(object, 'sceneEditorOwned')) continue;
            if (record.position?.length === 3) object.position.fromArray(record.position);
            if (record.quaternion?.length === 4) object.quaternion.fromArray(record.quaternion);
            if (record.scale?.length === 3) object.scale.fromArray(record.scale);
            object.updateMatrix();
            this.transformRecords.set(record.path.join('.'), { ...record });
        }
        this.root.updateMatrixWorld(true);
    }

    recordAttachedTransform() {
        const object = this.transformControl.object;
        if (!object || !this.root || !this.isItemMode()) return;
        const bridge = this.bridgeForObject(object);
        if (bridge) {
            this.markDirty(`Changed ${bridge.name}`);
            // The mesh itself is the walkable collider. Debouncing prevents a
            // full world rebuild on every TransformControls drag event.
            this.scheduleGeometryChanged();
            return;
        }
        if (object.userData.isAdvertisingBillboard) {
            // A billboard's backing/posts/feet are real collision geometry
            // (see the collisionMeshes list in advertising-billboards.js), so
            // moving one needs the same debounced world-collider rebuild as
            // a bridge, otherwise the player would collide with its old spot.
            // (markDirty() happens below, same as any other plain object.)
            this.scheduleGeometryChanged();
        }
        const path = objectPath(this.root, object);
        if (!path || hasEditorFlag(object, 'sceneEditorOwned')) return;
        const record = {
            path,
            name: object.name || object.type,
            position: object.position.toArray(),
            quaternion: object.quaternion.toArray(),
            scale: object.scale.toArray(),
        };
        this.transformRecords.set(path.join('.'), record);
        this.markDirty(`Changed ${record.name}`);
    }

    eventNdc(event) {
        const rect = this.domElement.getBoundingClientRect();
        this.ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        return this.ndc;
    }

    handleItemPointerUp(event) {
        if (!this.isItemMode() || event.button !== 0 || !this.root || this.transformControl.dragging) return;
        if (!this.pointerDown) return;
        const dx = event.clientX - this.pointerDown.x;
        const dy = event.clientY - this.pointerDown.y;
        this.pointerDown = null;
        if (dx * dx + dy * dy > 36) return;
        this.raycaster.setFromCamera(this.eventNdc(event), this.camera);
        const hits = this.raycaster.intersectObject(this.root, true);
        const hit = hits.find(({ object }) => {
            const bridge = this.bridgeForObject(object);
            const billboard = this.billboardForObject(object);
            return object.visible &&
                object.material?.visible !== false &&
                !object.userData.ignoreEditorSelection &&
                !object.userData.isMountainRiverWadingBed &&
                (!hasEditorFlag(object, 'sceneEditorOwned') || Boolean(bridge) || Boolean(billboard));
        });
        if (!hit) {
            this.transformControl.detach();
            this.settings.selectedObject = 'None';
            return;
        }
        const selected = this.bridgeForObject(hit.object) ?? this.billboardForObject(hit.object) ?? hit.object;
        // Placed world geometry has its automatic matrix updates switched off.
        // TransformControls mutates position/quaternion/scale directly, so the
        // object has to start maintaining its own matrix again before it can be
        // dragged. (`applyTransforms` does not need this: it calls
        // updateMatrix() and forces a world update itself.)
        thawTransforms(selected);
        this.transformControl.attach(selected);
        this.transformControl.setMode(this.settings.transform);
        if (selected.userData.isEditorPlaceableBridge) {
            this.settings.selectedObject = `Placeable Arch Bridge ${selected.userData.editorBridgeId}`;
        } else if (selected.userData.isAdvertisingBillboard) {
            this.settings.selectedObject = `Billboard: ${selected.userData.billboardLabel ?? selected.userData.billboardId}`;
        } else {
            const path = objectPath(this.root, selected) ?? [];
            this.settings.selectedObject = `${selected.name || selected.type} [${path.join('.')}]`;
        }
        for (const controller of this.controllers) controller.updateDisplay?.();
    }

    markDirty(message) {
        if (!this.sceneId) return;
        this.settings.saveStatus = `Unsaved: ${message}`;
    }

    buildPayload() {
        return {
            version: EDIT_VERSION,
            sceneId: this.sceneId,
            sceneKey: sceneKey(this.sceneId),
            savedAt: new Date().toISOString(),
            transforms: [...this.transformRecords.values()],
            roads: this.roadEditor.toJSON(),
            rivers: this.riverEditor.toJSON(),
            vegetation: this.vegetationEditor.toJSON(),
            bridges: this.serializePlaceableBridges(),
        };
    }

    async persistPayload(payload) {
        if (!this.sceneId || payload.sceneId !== this.sceneId) throw new Error('Scene identity changed while saving');
        localStorage.setItem(this.localStorageKey(), JSON.stringify(payload));
        try {
            const response = await fetch(`/api/scene-edits/${sceneKey(this.sceneId)}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            if (!response.ok) throw new Error(await response.text());
            this.settings.saveStatus = `Saved project file: ${sceneKey(this.sceneId)}.json`;
            return 'project-file';
        } catch (error) {
            console.warn('[scene-editor] project save API unavailable; edit remains in localStorage', error);
            this.settings.saveStatus = 'Saved in browser only (run npm.cmd run dev for project-file save)';
            return 'browser-local';
        }
    }

    async save() {
        if (!this.sceneId || !this.root) return;
        const payload = this.buildPayload();
        await this.persistPayload(payload);
        this.onGeometryChanged(this.root);
    }

    async clearSavedEdits() {
        if (!this.sceneId || !confirm(`Remove saved edits only for ${this.settings.scene}? The source GLB will not be changed.`)) return;
        localStorage.removeItem(this.localStorageKey());
        try {
            await fetch(`/api/scene-edits/${sceneKey(this.sceneId)}`, { method: 'DELETE' });
        } catch (error) {
            console.warn('[scene-editor] project edit file could not be removed', error);
        }
        this.onRequestReload();
    }

    downloadJSON() {
        if (!this.sceneId) return;
        const payload = this.buildPayload();
        downloadBlob(
            new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
            `${sceneKey(this.sceneId)}-edits.json`,
        );
    }

    exportFilename() {
        return `${this.sceneId ? sceneKey(this.sceneId) : 'scene'}-edited.glb`;
    }

    update(args) {
        // main.js calls sceneEditor?.update(...) without using the return
        // value — water interaction actually comes from
        // mountainRiverInteraction.update() (main.js), not from here. Still
        // returning riverEditor's value is just defensive practice in case a
        // future caller starts consuming it; vegetation has no equivalent
        // state to propagate, so it only needs to be ticked.
        const riverState = this.riverEditor.update(args);
        this.vegetationEditor.update(args);
        this.viewport.update(args?.delta);
        if (this.debugEnabled) this.syncVegetationReadout();
        return riverState;
    }

    getRenderCamera(fallbackCamera) {
        return this.navigationCaptured ? this.camera : fallbackCamera;
    }

    getCollisionExclusions() {
        return this.riverEditor.getCollisionExclusions();
    }

    beginExport() {
        const restoreRoads = this.roadEditor.beginExport();
        const restoreRivers = this.riverEditor.beginExport();
        const restoreVegetation = this.vegetationEditor.beginExport();
        return () => {
            restoreVegetation();
            restoreRivers();
            restoreRoads();
        };
    }
}

export { sceneKey };
