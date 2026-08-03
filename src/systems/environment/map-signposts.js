import * as THREE from 'three';

const DESTINATIONS = Object.freeze({
    mpp: Object.freeze({
        label: 'MPP',
        anchorNames: Object.freeze(['MPP_STATIC_SITE_05_MPP_MAT_YardConcrete']),
    }),
    mcc: Object.freeze({
        label: 'MCC',
        anchorNames: Object.freeze(['MCC_STATIC_SITE_05_MCC_MAT_WashableYard']),
    }),
    coldStorage: Object.freeze({
        label: 'COLD STORAGE',
        anchorNames: Object.freeze(['COLD_STATIC_SITE_01_COLD_MAT_ConcreteYard']),
    }),
    city: Object.freeze({
        label: 'CITY',
        fallbackPosition: Object.freeze([-105, 0.55, -237]),
    }),
    waterfall: Object.freeze({
        label: 'WATERFALL',
        anchorNames: Object.freeze(['MountainRiver_Runtime']),
    }),
    rice: Object.freeze({
        label: 'RICE FARM',
        anchorNames: Object.freeze(['Plane011']),
        fallbackPosition: Object.freeze([230, 0.162, -217]),
    }),
    wheat: Object.freeze({
        label: 'WHEAT FARM',
        anchorNames: Object.freeze(['Plane012']),
        fallbackPosition: Object.freeze([336, 0.162, -292]),
    }),
    sugarcane: Object.freeze({
        label: 'SUGARCANE',
        anchorNames: Object.freeze(['Plane013']),
        fallbackPosition: Object.freeze([336, 0.162, -212]),
    }),
});

// Positions are just outside the saved road ribbons at useful decision points.
// They intentionally remain runtime-owned rather than entering scene-edit JSON.
export const MAP_SIGNPOST_DEFINITIONS = Object.freeze([
    Object.freeze({
        id: 'central-route',
        position: Object.freeze([-26, 0.04, -18]),
        destinations: Object.freeze(['mpp', 'mcc', 'coldStorage', 'city', 'waterfall']),
    }),
    Object.freeze({
        id: 'western-industrial-route',
        position: Object.freeze([-231, 0.04, -106]),
        destinations: Object.freeze(['coldStorage', 'mpp', 'mcc', 'waterfall']),
    }),
    Object.freeze({
        id: 'city-farm-split',
        position: Object.freeze([165, 0.04, -250]),
        destinations: Object.freeze(['city', 'mcc', 'rice', 'wheat', 'sugarcane']),
    }),
    Object.freeze({
        id: 'farm-crossroads',
        position: Object.freeze([309, 0.04, -163]),
        destinations: Object.freeze(['rice', 'wheat', 'sugarcane', 'city']),
    }),
]);

const BOARD_WIDTH = 3.25;
const BOARD_HEIGHT = 0.58;
const BOARD_DEPTH = 0.11;
const BOARD_TIP = 0.48;
const BOARD_GAP = 0.12;
const LOWEST_BOARD_Y = 1.75;
const POLE_RADIUS = 0.105;

function markRuntimeObject(object) {
    object.userData.sceneEditorOwned = true;
    object.userData.ignoreEditorSelection = true;
    object.userData.ignoreCollision = true;
}

function forEachMaterial(object, callback) {
    if (!object.material) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) callback(material);
}

function disposeObject(root) {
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

function findAnchor(root, names = []) {
    for (const name of names) {
        const exact = root.getObjectByName(name);
        if (exact) return exact;
        let partial = null;
        root.traverse((object) => {
            if (!partial && object.name.includes(name)) partial = object;
        });
        if (partial) return partial;
    }
    return null;
}

function resolveDestinationPosition(root, definition) {
    const anchor = findAnchor(root, definition.anchorNames);
    if (anchor) {
        anchor.updateWorldMatrix(true, false);
        const world = anchor.getWorldPosition(new THREE.Vector3());
        return root.worldToLocal(world);
    }
    return definition.fallbackPosition
        ? new THREE.Vector3().fromArray(definition.fallbackPosition)
        : null;
}

function createArrowGeometry() {
    const shape = new THREE.Shape();
    shape.moveTo(0, -BOARD_HEIGHT * 0.5);
    shape.lineTo(BOARD_WIDTH - BOARD_TIP, -BOARD_HEIGHT * 0.5);
    shape.lineTo(BOARD_WIDTH, 0);
    shape.lineTo(BOARD_WIDTH - BOARD_TIP, BOARD_HEIGHT * 0.5);
    shape.lineTo(0, BOARD_HEIGHT * 0.5);
    shape.lineTo(0.12, 0);
    shape.closePath();
    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth: BOARD_DEPTH,
        bevelEnabled: true,
        bevelSegments: 1,
        bevelSize: 0.025,
        bevelThickness: 0.02,
        curveSegments: 1,
    });
    geometry.translate(0, 0, -BOARD_DEPTH * 0.5);
    return geometry;
}

function createLabelTexture(label, maxAnisotropy) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#ffffff';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.font = `700 ${label.length > 10 ? 43 : 50}px Arial, sans-serif`;
    context.shadowColor = 'rgba(0, 0, 0, 0.35)';
    context.shadowBlur = 2;
    context.fillText(label, canvas.width * 0.5, canvas.height * 0.52);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = maxAnisotropy;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.magFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
}

function createBoard({
    destinationId,
    destination,
    position,
    boardGeometry,
    boardMaterial,
    outlineMaterial,
    labelMaterial,
}) {
    const board = new THREE.Group();
    board.name = `MapSign_${destinationId}`;
    markRuntimeObject(board);
    board.position.y = position;

    const body = new THREE.Mesh(boardGeometry, boardMaterial);
    body.name = `${board.name}_Body`;
    markRuntimeObject(body);
    body.castShadow = true;
    body.receiveShadow = true;
    board.add(body);

    const outline = new THREE.LineSegments(
        new THREE.EdgesGeometry(boardGeometry, 24),
        outlineMaterial,
    );
    outline.name = `${board.name}_Border`;
    markRuntimeObject(outline);
    board.add(outline);

    const labelWidth = BOARD_WIDTH - BOARD_TIP - 0.35;
    const labelGeometry = new THREE.PlaneGeometry(labelWidth, BOARD_HEIGHT * 0.7);
    const labelX = labelWidth * 0.5 + 0.12;
    const front = new THREE.Mesh(labelGeometry, labelMaterial);
    front.name = `${board.name}_LabelFront`;
    front.position.set(labelX, 0, BOARD_DEPTH * 0.5 + 0.032);
    markRuntimeObject(front);
    board.add(front);

    const back = new THREE.Mesh(labelGeometry, labelMaterial);
    back.name = `${board.name}_LabelBack`;
    back.position.set(labelX, 0, -BOARD_DEPTH * 0.5 - 0.032);
    back.rotation.y = Math.PI;
    markRuntimeObject(back);
    board.add(back);

    const dx = destination.x;
    const dz = destination.z;
    board.rotation.y = Math.atan2(-dz, dx);
    return board;
}

export class MapSignpostSystem {
    constructor({
        root,
        definitions = MAP_SIGNPOST_DEFINITIONS,
        maxAnisotropy = 1,
    }) {
        this.root = root;
        this.definitions = definitions;
        this.maxAnisotropy = Math.max(1, maxAnisotropy);
        this.group = new THREE.Group();
        this.group.name = 'MapDirectionalSignposts';
        markRuntimeObject(this.group);
        this.posts = [];
        this.destinationPositions = new Map();
        this.disposed = false;

        root.updateMatrixWorld(true);
        for (const [id, definition] of Object.entries(DESTINATIONS)) {
            const position = resolveDestinationPosition(root, definition);
            if (position) this.destinationPositions.set(id, position);
        }
        this.build();
        root.add(this.group);
    }

    build() {
        const boardGeometry = createArrowGeometry();
        const boardMaterial = new THREE.MeshStandardMaterial({
            color: 0x147a47,
            roughness: 0.72,
            metalness: 0.04,
            flatShading: true,
        });
        const outlineMaterial = new THREE.LineBasicMaterial({ color: 0xffffff });
        const poleMaterial = new THREE.MeshStandardMaterial({
            color: 0xb9c0c3,
            roughness: 0.42,
            metalness: 0.68,
        });
        const labelMaterials = new Map();
        for (const [id, destination] of Object.entries(DESTINATIONS)) {
            if (!this.destinationPositions.has(id)) continue;
            labelMaterials.set(id, new THREE.MeshBasicMaterial({
                map: createLabelTexture(destination.label, this.maxAnisotropy),
                transparent: true,
                depthWrite: false,
                toneMapped: false,
            }));
        }

        for (const definition of this.definitions) {
            const available = definition.destinations
                .filter((id) => this.destinationPositions.has(id));
            if (!available.length) continue;
            const post = new THREE.Group();
            post.name = `MapSignpost_${definition.id}`;
            markRuntimeObject(post);
            post.position.fromArray(definition.position);

            const poleHeight = LOWEST_BOARD_Y +
                (available.length - 1) * (BOARD_HEIGHT + BOARD_GAP) +
                BOARD_HEIGHT * 0.5 + 0.45;
            const pole = new THREE.Mesh(
                new THREE.CylinderGeometry(POLE_RADIUS, POLE_RADIUS * 1.08, poleHeight, 12),
                poleMaterial,
            );
            pole.name = `${post.name}_Pole`;
            pole.position.y = poleHeight * 0.5;
            pole.castShadow = true;
            pole.receiveShadow = true;
            markRuntimeObject(pole);
            post.add(pole);

            const cap = new THREE.Mesh(
                new THREE.SphereGeometry(POLE_RADIUS * 1.28, 12, 8),
                poleMaterial,
            );
            cap.name = `${post.name}_Cap`;
            cap.position.y = poleHeight;
            cap.castShadow = true;
            markRuntimeObject(cap);
            post.add(cap);

            const postPosition = new THREE.Vector3().fromArray(definition.position);
            available.forEach((destinationId, index) => {
                const destinationPosition = this.destinationPositions.get(destinationId);
                const direction = destinationPosition.clone().sub(postPosition);
                direction.y = 0;
                const board = createBoard({
                    destinationId,
                    destination: direction,
                    position: LOWEST_BOARD_Y + index * (BOARD_HEIGHT + BOARD_GAP),
                    boardGeometry,
                    boardMaterial,
                    outlineMaterial,
                    labelMaterial: labelMaterials.get(destinationId),
                });
                post.add(board);
            });

            this.group.add(post);
            this.posts.push({
                id: definition.id,
                position: post.position.clone(),
                destinations: [...available],
            });
        }
    }

    getState() {
        return {
            postCount: this.posts.length,
            posts: this.posts.map((post) => ({
                id: post.id,
                position: post.position.toArray(),
                destinations: [...post.destinations],
            })),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.group.removeFromParent();
        disposeObject(this.group);
        this.posts = [];
        this.destinationPositions.clear();
    }
}
