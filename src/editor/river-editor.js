import * as THREE from 'three';
import { RiverNetwork, RIVER_DEFAULTS } from './river-network.js';
import { WaterInteraction } from '../systems/environment/water-interaction.js';

const RIVER_MODES = new Set(['build', 'move', 'delete', 'select']);

function hasEditorFlag(object, flag) {
    let current = object;
    while (current) {
        if (current.userData?.[flag]) return true;
        current = current.parent;
    }
    return false;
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

// The authored map contains several ground-like meshes (Grass.Ground,
// Ground.001, GroundPlane, and the embedded waterfall's RT_Terrain). Rivers
// deliberately target only the exact object named "Ground". Looking it up once
// also means a prop in front of the ground cannot steal a placement raycast.
function findRiverGround(root) {
    const namedGround = root?.getObjectByName('Ground');
    if (namedGround?.isMesh) return namedGround;

    // Keep the contract usable if a future export preserves Ground as a group
    // and puts its render mesh one level below it.
    let groundMesh = null;
    namedGround?.traverse((object) => {
        if (!groundMesh && object.isMesh) groundMesh = object;
    });
    return groundMesh;
}

export class RiverEditor {
    constructor({
        camera,
        domElement,
        onChanged = () => {},
        onSelectionChanged = () => {},
        onWarning = () => {},
    }) {
        this.camera = camera;
        this.domElement = domElement;
        this.onChanged = onChanged;
        this.onSelectionChanged = onSelectionChanged;
        this.onWarning = onWarning;
        this.root = null;
        this.groundObject = null;
        this.network = null;
        this.interaction = null;
        this.mode = 'off';
        this.bankStyle = 'terrain';
        this.selectedNode = null;
        this.selectedEdge = null;
        this.draggingNode = null;
        this.pointerDown = null;
        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();

        this.nodeGeometry = new THREE.SphereGeometry(0.58, 12, 8);
        this.nodeMaterial = new THREE.MeshBasicMaterial({ color: 0x4cc9c0, depthTest: false });
        this.selectedNodeMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false });
        this.branchMaterial = new THREE.LineBasicMaterial({ color: 0xffe083, depthTest: false, linewidth: 2 });
        this.nodeGroup = new THREE.Group();
        this.nodeGroup.name = 'SceneEditor_RiverNodes';
        this.nodeGroup.renderOrder = 1001;
        this.nodeGroup.userData.sceneEditorOwned = true;
        this.nodeGroup.userData.ignoreCollision = true;
        this.nodeGroup.userData.ignoreEditorSelection = true;
        this.nodeGroup.visible = false;
        this.branchGroup = new THREE.Group();
        this.branchGroup.name = 'SceneEditor_RiverBranchSelection';
        this.branchGroup.userData.sceneEditorOwned = true;
        this.branchGroup.userData.ignoreCollision = true;
        this.branchGroup.userData.ignoreEditorSelection = true;

        this.boundPointerDown = (event) => this.handlePointerDown(event);
        this.boundPointerMove = (event) => this.handlePointerMove(event);
        this.boundPointerUp = (event) => this.handlePointerUp(event);
        this.boundContextMenu = (event) => {
            if (RIVER_MODES.has(this.mode)) event.preventDefault();
        };
        this.boundKeyDown = (event) => {
            if (RIVER_MODES.has(this.mode) && event.key === 'Escape') this.selectNode(null);
        };
        domElement.addEventListener('pointerdown', this.boundPointerDown, true);
        domElement.addEventListener('pointermove', this.boundPointerMove, true);
        domElement.addEventListener('pointerup', this.boundPointerUp, true);
        domElement.addEventListener('contextmenu', this.boundContextMenu);
        window.addEventListener('keydown', this.boundKeyDown);
    }

    attach(root, data = null) {
        this.detach();
        this.root = root;
        this.groundObject = findRiverGround(root);
        this.network = new RiverNetwork(root, RIVER_DEFAULTS, this.onWarning, this.groundObject);
        root.add(this.nodeGroup, this.branchGroup);
        this.interaction = new WaterInteraction(root, (position) => this.network?.waterAt(position), { rippleCount: 6 });
        this.interaction.rippleGroup.name = 'SceneEditor_River_PlayerRipples';
        this.interaction.rippleGroup.userData.sceneEditorOwned = true;
        this.interaction.rippleGroup.userData.ignoreEditorSelection = true;
        if (data) this.network.load(data);
        else this.network.rebuild();
        this.selectNode(null);
        this.selectEdge(null);
        this.refreshGizmos();
    }

    detach() {
        this.selectNode(null);
        this.selectEdge(null);
        this.nodeGroup.removeFromParent();
        this.branchGroup.removeFromParent();
        this.interaction?.dispose();
        this.interaction = null;
        this.network?.dispose();
        this.network = null;
        this.groundObject = null;
        this.root = null;
    }

    setMode(mode) {
        this.mode = RIVER_MODES.has(mode) ? mode : 'off';
        if (this.mode !== 'off' && !this.groundObject) {
            this.onWarning('River editing requires a mesh named "Ground".');
        }
        if (this.mode === 'off') {
            this.selectNode(null);
            this.selectEdge(null);
        }
        this.refreshGizmos();
    }

    configure(values = {}) {
        if (values.bankStyle) this.bankStyle = values.bankStyle === 'terrain' ? 'terrain' : 'muddy';
        this.network?.configure(values);
        this.refreshGizmos();
    }

    toJSON() {
        return this.network?.toJSON() ?? { nodes: [], edges: [], settings: { ...RIVER_DEFAULTS } };
    }

    load(data) {
        this.network?.load(data ?? {});
        this.selectNode(null);
        this.selectEdge(null);
        this.refreshGizmos();
    }

    clear() {
        this.network?.clear();
        this.selectNode(null);
        this.selectEdge(null);
        this.refreshGizmos();
        this.onChanged('rivers-cleared', { collision: true });
    }

    selectNode(node) {
        this.selectedNode = node;
        this.onSelectionChanged({
            nodeWidth: node ? (node.w ?? this.network?.opts.width ?? RIVER_DEFAULTS.width) : null,
            nodeHeight: node?.heightOffset ?? 0,
            bankStyle: this.selectedEdge?.bankStyle ?? null,
        });
        this.refreshGizmos();
    }

    selectEdge(edge) {
        this.selectedEdge = edge;
        this.onSelectionChanged({
            nodeWidth: this.selectedNode ? (this.selectedNode.w ?? this.network?.opts.width) : null,
            nodeHeight: this.selectedNode?.heightOffset ?? 0,
            bankStyle: edge?.bankStyle ?? null,
        });
        this.refreshBranchSelection();
    }

    setSelectedNodeWidth(value) {
        if (!this.selectedNode || !this.network) return;
        this.selectedNode.w = THREE.MathUtils.clamp(Number(value), 1, 40);
        this.network.rebuild();
        this.refreshGizmos();
        this.onChanged('river-node-width', { collision: true });
    }

    useGlobalWidthForSelected() {
        if (!this.selectedNode || !this.network) return;
        delete this.selectedNode.w;
        this.network.rebuild();
        this.onSelectionChanged({ nodeWidth: this.network.opts.width, nodeHeight: this.selectedNode.heightOffset ?? 0, bankStyle: this.selectedEdge?.bankStyle ?? null });
        this.refreshGizmos();
        this.onChanged('river-node-width-auto', { collision: true });
    }

    setSelectedNodeHeight(value) {
        if (!this.selectedNode || !this.network) return;
        this.selectedNode.heightOffset = THREE.MathUtils.clamp(Number(value), -2, 2);
        this.network.rebuild();
        this.refreshGizmos();
        this.onChanged('river-node-height', { collision: true });
    }

    useTerrainHeightForSelected() {
        if (!this.selectedNode || !this.network) return;
        delete this.selectedNode.heightOffset;
        this.network.rebuild();
        this.onSelectionChanged({ nodeWidth: this.selectedNode.w ?? this.network.opts.width, nodeHeight: 0, bankStyle: this.selectedEdge?.bankStyle ?? null });
        this.refreshGizmos();
        this.onChanged('river-node-height-auto', { collision: true });
    }

    setSelectedBranchBankStyle(style) {
        if (!this.selectedEdge || !this.network) return;
        this.network.setBranchBankStyle(this.selectedEdge, style);
        this.onSelectionChanged({ nodeWidth: this.selectedNode?.w ?? null, nodeHeight: this.selectedNode?.heightOffset ?? 0, bankStyle: this.selectedEdge.bankStyle });
        this.refreshBranchSelection();
        this.onChanged('river-branch-bank-style', { collision: true });
    }

    reverseSelectedBranch() {
        if (!this.selectedEdge || !this.network) return;
        this.network.reverseBranch(this.selectedEdge);
        this.refreshBranchSelection();
        this.onChanged('river-branch-reversed', { collision: false });
    }

    eventNdc(event) {
        const rect = this.domElement.getBoundingClientRect();
        this.ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        return this.ndc;
    }

    pickNode(event) {
        if (!this.network) return null;
        this.raycaster.setFromCamera(this.eventNdc(event), this.camera);
        return this.raycaster.intersectObjects(this.nodeGroup.children, false)[0]?.object.userData.node ?? null;
    }

    pointOnTerrain(event) {
        if (!this.root || !this.groundObject) return null;
        this.raycaster.setFromCamera(this.eventNdc(event), this.camera);
        // TerrainCarver swaps a cut copy onto Ground. Raycast its preserved
        // source geometry instead, otherwise the pointer has no placement
        // surface inside the existing river opening while moving a node.
        const renderedGeometry = this.groundObject.geometry;
        const sourceGeometry = this.network?.groundRaycastGeometry();
        let hits;
        try {
            if (sourceGeometry) this.groundObject.geometry = sourceGeometry;
            hits = this.raycaster.intersectObject(this.groundObject, true);
        } finally {
            this.groundObject.geometry = renderedGeometry;
        }
        for (const hit of hits) {
            const object = hit.object;
            if (!object.isMesh || !object.visible || object.isInstancedMesh) continue;
            if (object.userData.ignoreCollision || hasEditorFlag(object, 'sceneEditorOwned')) continue;
            const local = this.root.worldToLocal(hit.point.clone());
            return {
                point: local,
                terrain: {
                    path: objectPath(this.root, object),
                    materialIndex: Number.isInteger(hit.face?.materialIndex) ? hit.face.materialIndex : 0,
                },
            };
        }
        return null;
    }

    pickEdge(event) {
        const hit = this.pointOnTerrain(event);
        return hit ? this.network?.nearestEdge(hit.point, Math.max(2.5, (this.network.opts.width + this.network.opts.bankWidth) * 0.7)) : null;
    }

    refreshGizmos() {
        this.nodeGroup.clear();
        if (!this.network) return;
        for (const node of this.network.nodes) {
            const mesh = new THREE.Mesh(this.nodeGeometry, node === this.selectedNode ? this.selectedNodeMaterial : this.nodeMaterial);
            mesh.position.copy(node.pos);
            mesh.renderOrder = 1001;
            mesh.userData.node = node;
            mesh.userData.sceneEditorOwned = true;
            mesh.userData.ignoreCollision = true;
            mesh.userData.ignoreEditorSelection = true;
            this.nodeGroup.add(mesh);
        }
        this.nodeGroup.visible = this.mode !== 'off';
        this.refreshBranchSelection();
    }

    refreshBranchSelection() {
        for (const child of [...this.branchGroup.children]) {
            child.geometry?.dispose();
            child.removeFromParent();
        }
        if (!this.network || !this.selectedEdge || this.mode !== 'select') return;
        for (const edge of this.network.branchEdges(this.selectedEdge)) {
            const points = this.network.sampleEdge(edge).map((sample) => sample.pos.clone().setY(sample.waterY + 0.08));
            if (points.length < 2) continue;
            const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), this.branchMaterial);
            line.renderOrder = 1002;
            line.userData.sceneEditorOwned = true;
            this.branchGroup.add(line);
        }
    }

    handlePointerDown(event) {
        if (!RIVER_MODES.has(this.mode) || event.button !== 0) return;
        this.pointerDown = { x: event.clientX, y: event.clientY };
        if (this.mode !== 'move') return;
        const node = this.pickNode(event);
        if (!node) return;
        this.draggingNode = node;
        this.selectNode(node);
        this.domElement.setPointerCapture(event.pointerId);
        event.preventDefault();
        event.stopPropagation();
    }

    handlePointerMove(event) {
        if (!this.draggingNode || !this.network) return;
        const hit = this.pointOnTerrain(event);
        if (!hit) return;
        this.draggingNode.pos.copy(hit.point);
        if (hit.terrain) {
            this.draggingNode.terrainPath = hit.terrain.path ? [...hit.terrain.path] : null;
            this.draggingNode.materialIndex = hit.terrain.materialIndex;
        }
        this.network.rebuild();
        this.refreshGizmos();
        event.preventDefault();
        event.stopPropagation();
    }

    handlePointerUp(event) {
        if (!RIVER_MODES.has(this.mode) || event.button !== 0 || !this.network) return;
        if (this.draggingNode) {
            this.draggingNode = null;
            this.onChanged('river-node-moved', { collision: true });
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (!this.pointerDown) return;
        const dx = event.clientX - this.pointerDown.x;
        const dy = event.clientY - this.pointerDown.y;
        this.pointerDown = null;
        if (dx * dx + dy * dy > 36) return;

        if (this.mode === 'delete') {
            const node = this.pickNode(event);
            if (!node) return;
            if (node === this.selectedNode) this.selectNode(null);
            this.network.deleteNode(node);
            this.selectEdge(null);
            this.refreshGizmos();
            this.onChanged('river-node-deleted', { collision: true });
            return;
        }
        if (this.mode === 'move') {
            this.selectNode(this.pickNode(event));
            return;
        }
        if (this.mode === 'select') {
            this.selectEdge(this.pickEdge(event));
            return;
        }

        const hit = this.pointOnTerrain(event);
        if (!hit) return;
        let target = this.network.nearestNode(hit.point, 2.5);
        target ??= this.network.addNode(hit.point, hit.terrain);
        if (this.selectedNode && target === this.selectedNode) {
            this.selectNode(null);
            return;
        }
        const createdEdge = this.selectedNode
            ? this.network.connect(this.selectedNode, target, this.bankStyle, hit.terrain)
            : null;
        this.selectNode(target);
        this.selectEdge(null);
        this.network.rebuild();
        this.refreshGizmos();
        // One isolated node has no water, bed, shelf, or corridor, so rebuilding
        // the full world collider at this point is both expensive and unsafe.
        this.onChanged('river-built', { collision: Boolean(createdEdge) });
    }

    update({ time, delta, playerPosition, moving, authoredWaterActive = false }) {
        this.network?.update(time);
        return this.interaction?.update(delta, time, playerPosition, moving, { enabled: !authoredWaterActive }) ?? null;
    }

    getCollisionExclusions() {
        return this.network?.getCollisionExclusions() ?? [];
    }

    syncTerrainCarve() {
        this.network?.syncTerrainCarve();
    }

    beginExport() {
        if (!this.network) return () => {};
        const nodeVisible = this.nodeGroup.visible;
        const branchVisible = this.branchGroup.visible;
        const shelfVisible = this.network.shelfMesh.visible;
        const rippleVisible = this.interaction?.rippleGroup.visible ?? false;
        const originalWaterMaterial = this.network.waterMesh.material;
        const portableWater = new THREE.MeshStandardMaterial({
            name: 'RiverWater_PortableExport', color: 0x58ada9, roughness: 0.36, metalness: 0,
            transparent: true, opacity: 0.9, side: THREE.DoubleSide,
        });
        this.nodeGroup.visible = false;
        this.branchGroup.visible = false;
        this.network.shelfMesh.visible = false;
        if (this.interaction) this.interaction.rippleGroup.visible = false;
        this.network.waterMesh.material = portableWater;
        return () => {
            this.nodeGroup.visible = nodeVisible;
            this.branchGroup.visible = branchVisible;
            this.network.shelfMesh.visible = shelfVisible;
            if (this.interaction) this.interaction.rippleGroup.visible = rippleVisible;
            this.network.waterMesh.material = originalWaterMaterial;
            portableWater.dispose();
        };
    }

    destroy() {
        this.detach();
        this.domElement.removeEventListener('pointerdown', this.boundPointerDown, true);
        this.domElement.removeEventListener('pointermove', this.boundPointerMove, true);
        this.domElement.removeEventListener('pointerup', this.boundPointerUp, true);
        this.domElement.removeEventListener('contextmenu', this.boundContextMenu);
        window.removeEventListener('keydown', this.boundKeyDown);
        this.nodeGeometry.dispose();
        this.nodeMaterial.dispose();
        this.selectedNodeMaterial.dispose();
        this.branchMaterial.dispose();
    }
}
