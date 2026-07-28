import * as THREE from 'three';
import { RoadNetwork } from './road-network.js';

const ROAD_MODES = new Set(['build', 'move', 'delete']);
const SNAP_ANGLES = Object.freeze({ Off: 0, '90°': 90, '45°': 45, '30°': 30 });

function hasEditorFlag(object, flag) {
    let current = object;
    while (current) {
        if (current.userData?.[flag]) return true;
        current = current.parent;
    }
    return false;
}

export class RoadEditor {
    constructor({ camera, domElement, onChanged = () => {}, onSelectionChanged = () => {} }) {
        this.camera = camera;
        this.domElement = domElement;
        this.onChanged = onChanged;
        this.onSelectionChanged = onSelectionChanged;
        this.root = null;
        this.network = null;
        this.mode = 'off';
        this.style = 'curved';
        this.surface = 'asphalt';
        this.bridge = false;
        this.snapAngle = 0;
        this.selectedNode = null;
        this.draggingNode = null;
        this.pointerDown = null;
        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();
        this.fallbackPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

        this.nodeGeometry = new THREE.SphereGeometry(0.55, 12, 8);
        this.nodeMaterial = new THREE.MeshBasicMaterial({ color: 0x55e6a5, depthTest: false });
        this.selectedNodeMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false });
        this.nodeGroup = new THREE.Group();
        this.nodeGroup.name = 'SceneEditor_RoadNodes';
        this.nodeGroup.renderOrder = 1000;
        this.nodeGroup.userData.sceneEditorOwned = true;
        this.nodeGroup.userData.ignoreCollision = true;
        this.nodeGroup.userData.ignoreEditorSelection = true;
        this.nodeGroup.visible = false;

        this.boundPointerDown = (event) => this.handlePointerDown(event);
        this.boundPointerMove = (event) => this.handlePointerMove(event);
        this.boundPointerUp = (event) => this.handlePointerUp(event);
        this.boundContextMenu = (event) => {
            if (ROAD_MODES.has(this.mode)) event.preventDefault();
        };
        this.boundKeyDown = (event) => {
            if (ROAD_MODES.has(this.mode) && event.key === 'Escape') this.selectNode(null);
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
        this.network = new RoadNetwork(root, { width: 7, lanes: 2, smooth: 18, sidewalk: 1.4, bridgeH: 6 });
        this.network.group.name = 'SceneEditor_RoadNetwork';
        this.network.group.userData.sceneEditorOwned = true;
        this.network.group.userData.isEditorRoadNetwork = true;
        const roadMeshes = [
            [this.network.roadMesh, 'road'],
            [this.network.cwMesh, 'crosswalk'],
            [this.network.junMesh, 'junction'],
            [this.network.padMesh, 'shoulder'],
        ];
        for (const [mesh, type] of roadMeshes) {
            mesh.name = `SceneEditor_Road_${type}`;
            mesh.userData.sceneEditorOwned = true;
            mesh.userData.isEditorRoadSurface = true;
            mesh.userData.roadSurfaceType = type;
            mesh.receiveShadow = true;
        }
        root.add(this.nodeGroup);
        if (data) this.network.load(data);
        else this.network.rebuild();
        this.selectNode(null);
        this.refreshNodeGizmos();
    }

    detach() {
        this.selectNode(null);
        this.nodeGroup.removeFromParent();
        if (this.network) this.network.dispose();
        this.network = null;
        this.root = null;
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
    }

    setMode(mode) {
        this.mode = ROAD_MODES.has(mode) ? mode : 'off';
        if (this.mode === 'off') this.selectNode(null);
        this.nodeGroup.visible = this.mode !== 'off';
        this.refreshNodeGizmos();
    }

    configure({ style, surface, bridge, snap, width, lanes, sidewalk, smooth, bridgeHeight }) {
        if (style) this.style = style;
        if (surface) this.surface = surface;
        if (bridge != null) this.bridge = Boolean(bridge);
        if (snap != null) this.snapAngle = SNAP_ANGLES[snap] ?? (Number(snap) || 0);
        if (!this.network) return;
        if (width != null && width !== this.network.opts.width) this.network.setWidth(width);
        if (lanes != null && lanes !== this.network.opts.lanes) this.network.setLanes(lanes);
        if (sidewalk != null && sidewalk !== this.network.opts.sidewalk) this.network.setSidewalk(sidewalk);
        if (smooth != null && smooth !== this.network.opts.smooth) this.network.setSmooth(smooth);
        if (bridgeHeight != null && bridgeHeight !== this.network.opts.bridgeH) this.network.setBridgeH(bridgeHeight);
        this.refreshNodeGizmos();
    }

    toJSON() {
        return this.network?.toJSON() ?? { nodes: [], edges: [], opts: {} };
    }

    load(data) {
        if (!this.network) return;
        this.network.load(data ?? {});
        this.selectNode(null);
        this.refreshNodeGizmos();
    }

    clear() {
        if (!this.network) return;
        this.network.clear();
        this.selectNode(null);
        this.refreshNodeGizmos();
        this.onChanged('roads-cleared');
    }

    selectNode(node) {
        this.selectedNode = node;
        this.onSelectionChanged(node ? (node.w ?? this.network?.opts.width ?? 7) : null);
        this.refreshNodeGizmos();
    }

    setSelectedNodeWidth(width) {
        if (!this.selectedNode || !this.network) return;
        this.selectedNode.w = THREE.MathUtils.clamp(Number(width), 3, 20);
        this.network.rebuild();
        this.refreshNodeGizmos();
        this.onChanged('road-node-width');
    }

    useGlobalWidthForSelected() {
        if (!this.selectedNode || !this.network) return;
        delete this.selectedNode.w;
        this.network.rebuild();
        this.onSelectionChanged(this.network.opts.width);
        this.refreshNodeGizmos();
        this.onChanged('road-node-width-auto');
    }

    refreshNodeGizmos() {
        this.nodeGroup.clear();
        if (!this.network) return;
        for (const node of this.network.nodes) {
            const mesh = new THREE.Mesh(
                this.nodeGeometry,
                node === this.selectedNode ? this.selectedNodeMaterial : this.nodeMaterial,
            );
            mesh.position.copy(node.pos);
            mesh.renderOrder = 1000;
            mesh.userData.node = node;
            mesh.userData.sceneEditorOwned = true;
            mesh.userData.ignoreCollision = true;
            mesh.userData.ignoreEditorSelection = true;
            this.nodeGroup.add(mesh);
        }
        this.nodeGroup.visible = this.mode !== 'off';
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

    pointOnWorld(event) {
        if (!this.root) return null;
        this.raycaster.setFromCamera(this.eventNdc(event), this.camera);
        const hits = this.raycaster.intersectObject(this.root, true);
        for (const hit of hits) {
            const object = hit.object;
            if (!object.visible || object.userData.ignoreCollision || object.isInstancedMesh) continue;
            if (hasEditorFlag(object, 'sceneEditorOwned')) continue;
            return hit.point.clone().add(new THREE.Vector3(0, 0.025, 0));
        }
        const y = this.selectedNode?.pos.y ?? 0;
        this.fallbackPlane.constant = -y;
        const point = new THREE.Vector3();
        return this.raycaster.ray.intersectPlane(this.fallbackPlane, point) ? point : null;
    }

    snappedPoint(from, point) {
        if (!this.snapAngle) return point;
        const dx = point.x - from.x;
        const dz = point.z - from.z;
        const length = Math.hypot(dx, dz);
        if (length < 1e-6) return point;
        const step = THREE.MathUtils.degToRad(this.snapAngle);
        const angle = Math.round(Math.atan2(dz, dx) / step) * step;
        return new THREE.Vector3(from.x + Math.cos(angle) * length, point.y, from.z + Math.sin(angle) * length);
    }

    handlePointerDown(event) {
        if (!ROAD_MODES.has(this.mode) || event.button !== 0) return;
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
        const point = this.pointOnWorld(event);
        if (!point) return;
        this.draggingNode.pos.copy(point);
        this.network.rebuild();
        this.refreshNodeGizmos();
        event.preventDefault();
        event.stopPropagation();
    }

    handlePointerUp(event) {
        if (!ROAD_MODES.has(this.mode) || event.button !== 0 || !this.network) return;
        if (this.draggingNode) {
            this.draggingNode = null;
            this.onChanged('road-node-moved');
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
            if (node) {
                if (node === this.selectedNode) this.selectNode(null);
                this.network.deleteNode(node);
                this.network.rebuild();
                this.refreshNodeGizmos();
                this.onChanged('road-node-deleted');
            }
            return;
        }

        if (this.mode === 'move') {
            this.selectNode(this.pickNode(event));
            return;
        }

        let point = this.pointOnWorld(event);
        if (!point) return;
        let target = this.network.nearestNode(point, 2.5);
        if (!target && this.selectedNode) {
            point = this.snappedPoint(this.selectedNode.pos, point);
            target = this.network.nearestNode(point, 2.5);
        }
        target ??= this.network.addNode(point);
        if (this.selectedNode && target === this.selectedNode) {
            this.selectNode(null);
            return;
        }
        if (this.selectedNode) {
            this.network.connect(this.selectedNode, target, this.style, this.bridge, this.surface);
        }
        this.selectNode(target);
        this.network.rebuild();
        this.refreshNodeGizmos();
        this.onChanged('road-built');
    }

    beginExport() {
        if (!this.network) return () => {};
        const previousNodeVisibility = this.nodeGroup.visible;
        this.nodeGroup.visible = false;
        const meshes = [
            [this.network.roadMesh, 0x41454d],
            [this.network.cwMesh, 0xe9ebee],
            [this.network.junMesh, 0x41454d],
            [this.network.padMesh, 0x9aa0a8],
        ];
        const swaps = meshes.map(([mesh, color]) => {
            const original = mesh.material;
            const material = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0 });
            mesh.material = material;
            return { mesh, original, material };
        });
        return () => {
            this.nodeGroup.visible = previousNodeVisibility;
            for (const swap of swaps) {
                swap.mesh.material = swap.original;
                swap.material.dispose();
            }
        };
    }
}

export { SNAP_ANGLES };
