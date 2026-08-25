import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ASSETS } from '../../config/assets.js';

// This plot follows the user-authored mixed farm plan: a loose orchard at the
// north, bananas through the middle, and two compact kitchen-garden beds at the
// south. All positions are expressed in normalized plot coordinates so the
// original four surveyed corners remain the source of truth.
export const REGIONAL_FRUIT_CONTEXT = Object.freeze({
    region: 'Delhi NCR mixed farm',
    plan: 'Orchard, banana row, herbs, brassicas, carrots and radishes',
    crops: Object.freeze([
        'mango', 'guava', 'ber', 'mausambi', 'lemon', 'banana',
        'coriander', 'chilli', 'cabbage', 'cauliflower', 'carrot', 'radish',
    ]),
});

export const ORCHARD_LAYOUT = Object.freeze({
    corners: Object.freeze({
        northWest: Object.freeze({ x: 254.6, z: -265.9 }),
        northEast: Object.freeze({ x: 292.1, z: -266.4 }),
        southEast: Object.freeze({ x: 295.3, z: -342.1 }),
        southWest: Object.freeze({ x: 257.5, z: -343.4 }),
    }),
    minX: 254.6,
    maxX: 295.3,
    minZ: -343.4,
    maxZ: -265.9,
    marginU: 0.06,
    marginV: 0.055,
    fallbackY: 1,
});

const TREE_SPECIES = Object.freeze({
    mango: Object.freeze({
        label: 'AAM / MANGO', height: 6.4, trunkHeight: 3.45, trunkRadius: 0.43,
        canopyRadius: 2.75, canopyY: 0.7, canopyClusters: 7, fruitCount: 17,
        fruitRadius: 0.18, bark: 0x5b3d27, foliage: 0x285f31,
        foliageLight: 0x3f7a3a, fruit: 0xc4a837, seed: 0x4d414e47,
        shape: 'broad',
    }),
    guava: Object.freeze({
        label: 'GUAVA / AMROOD', height: 4.05, trunkHeight: 2.2, trunkRadius: 0.29,
        canopyRadius: 1.65, canopyY: 0.78, canopyClusters: 6, fruitCount: 13,
        fruitRadius: 0.14, bark: 0x80674d, foliage: 0x4f873e,
        foliageLight: 0x73a64d, fruit: 0x9fc95c, seed: 0x47554156,
        shape: 'open',
    }),
    ber: Object.freeze({
        label: 'BER / INDIAN JUJUBE', height: 3.35, trunkHeight: 1.72, trunkRadius: 0.27,
        canopyRadius: 1.5, canopyY: 0.9, canopyClusters: 7, fruitCount: 18,
        fruitRadius: 0.095, bark: 0x51402d, foliage: 0x657b33,
        foliageLight: 0x829344, fruit: 0xa84a32, seed: 0x42455231,
        shape: 'dense',
    }),
    mausambi: Object.freeze({
        label: 'MAUSAMBI / SWEET LIME', height: 4.35, trunkHeight: 2.05, trunkRadius: 0.31,
        canopyRadius: 1.82, canopyY: 0.95, canopyClusters: 7, fruitCount: 16,
        fruitRadius: 0.14, bark: 0x64462f, foliage: 0x326d36,
        foliageLight: 0x4f8a43, fruit: 0xc7be49, seed: 0x4d415553,
        shape: 'round',
    }),
    lemon: Object.freeze({
        label: 'LEMON / NIMBU', height: 2.85, trunkHeight: 1.42, trunkRadius: 0.22,
        canopyRadius: 1.22, canopyY: 0.82, canopyClusters: 6, fruitCount: 14,
        fruitRadius: 0.105, bark: 0x68482f, foliage: 0x3c7639,
        foliageLight: 0x5e9346, fruit: 0xe5ce3f, seed: 0x4c454d4e,
        shape: 'compact',
    }),
});

const TREE_PLACEMENTS = Object.freeze([
    Object.freeze({ species: 'guava', u: 0.23, v: 0.15, scale: 1.02, sx: 0.96, sz: 1.05, yaw: -0.18 }),
    Object.freeze({ species: 'guava', u: 0.52, v: 0.15, scale: 0.87, sx: 1.04, sz: 0.94, yaw: 0.24 }),
    Object.freeze({ species: 'ber', u: 0.80, v: 0.17, scale: 1.03, sx: 1.08, sz: 0.96, yaw: -0.12 }),
    Object.freeze({ species: 'mausambi', u: 0.17, v: 0.36, scale: 0.98, sx: 0.96, sz: 1.04, yaw: 0.2 }),
    Object.freeze({ species: 'mango', u: 0.47, v: 0.34, scale: 1.04, sx: 1.08, sz: 0.98, yaw: -0.08 }),
    Object.freeze({ species: 'guava', u: 0.81, v: 0.40, scale: 0.94, sx: 0.92, sz: 1.07, yaw: 0.31 }),
    Object.freeze({ species: 'lemon', u: 0.16, v: 0.75, scale: 0.96, sx: 1.03, sz: 0.95, yaw: -0.21 }),
]);

const BANANA_COUNT = 10;
const BANANA_TARGET_HEIGHT = 3.25;

function resolveProjectAsset(path) {
    const normalized = path.replace(/^\.\//, '/');
    return new URL(normalized, globalThis.location?.origin ?? import.meta.url).href;
}

function orchardPoint(u, v, target = new THREE.Vector3()) {
    const { northWest, northEast, southEast, southWest } = ORCHARD_LAYOUT.corners;
    const northX = THREE.MathUtils.lerp(northWest.x, northEast.x, u);
    const northZ = THREE.MathUtils.lerp(northWest.z, northEast.z, u);
    const southX = THREE.MathUtils.lerp(southWest.x, southEast.x, u);
    const southZ = THREE.MathUtils.lerp(southWest.z, southEast.z, u);
    return target.set(
        THREE.MathUtils.lerp(northX, southX, v),
        ORCHARD_LAYOUT.fallbackY,
        THREE.MathUtils.lerp(northZ, southZ, v),
    );
}

function seededRandom(seed) {
    let value = seed >>> 0;
    return () => {
        value += 0x6d2b79f5;
        let result = value;
        result = Math.imul(result ^ (result >>> 15), result | 1);
        result ^= result + Math.imul(result ^ (result >>> 7), result | 61);
        return ((result ^ (result >>> 14)) >>> 0) / 4294967296;
    };
}

function colorGeometry(source, color) {
    let geometry = source;
    if (geometry.index) {
        const indexed = geometry;
        geometry = indexed.toNonIndexed();
        indexed.dispose();
    }
    geometry.deleteAttribute('uv');
    const count = geometry.getAttribute('position').count;
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
        colors[index * 3] = rgb.r;
        colors[index * 3 + 1] = rgb.g;
        colors[index * 3 + 2] = rgb.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
}

function mergeColored(pieces) {
    const geometries = pieces.map(({ geometry, color }) => colorGeometry(geometry, color));
    const geometry = BufferGeometryUtils.mergeGeometries(geometries, false);
    geometries.forEach((item) => item.dispose());
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
}

function mergePlain(geometries) {
    const compatible = geometries.map((source) => {
        const geometry = source.index ? source.toNonIndexed() : source;
        if (geometry !== source) source.dispose();
        geometry.deleteAttribute('uv');
        return geometry;
    });
    const geometry = BufferGeometryUtils.mergeGeometries(compatible, false);
    compatible.forEach((item) => item.dispose());
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
}

function cylinderBetween(from, to, radius, sides = 7) {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    const geometry = new THREE.CylinderGeometry(radius * 0.72, radius, length, sides, 1, false);
    geometry.translate(0, length * 0.5, 0);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        axis.normalize(),
    ));
    geometry.translate(from.x, from.y, from.z);
    return geometry;
}

function ellipsoid(radius, scale, position, detail = 1) {
    const geometry = new THREE.IcosahedronGeometry(radius, detail);
    geometry.scale(scale.x, scale.y, scale.z);
    geometry.translate(position.x, position.y, position.z);
    return geometry;
}

function buildTreeGeometry(spec) {
    const rng = seededRandom(spec.seed);
    const pieces = [];
    const forkY = spec.trunkHeight * (spec.shape === 'open' ? 0.43 : 0.66);
    pieces.push({
        geometry: cylinderBetween(
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, spec.trunkHeight, 0),
            spec.trunkRadius,
            8,
        ),
        color: spec.bark,
    });

    const canopyCenterY = spec.height - spec.canopyRadius * 0.5;
    const branchCount = spec.shape === 'open' ? 5 : 4;
    for (let index = 0; index < branchCount; index += 1) {
        const angle = index / branchCount * Math.PI * 2 + rng() * 0.35;
        const reach = spec.canopyRadius * (0.48 + rng() * 0.16);
        pieces.push({
            geometry: cylinderBetween(
                new THREE.Vector3(0, forkY, 0),
                new THREE.Vector3(
                    Math.cos(angle) * reach,
                    canopyCenterY + (rng() - 0.5) * spec.canopyRadius * 0.28,
                    Math.sin(angle) * reach,
                ),
                spec.trunkRadius * 0.42,
                6,
            ),
            color: index % 2 ? spec.bark : new THREE.Color(spec.bark).offsetHSL(0, 0, 0.035),
        });
    }

    const spreadMultiplier = spec.shape === 'broad' ? 0.82 : spec.shape === 'dense' ? 0.57 : 0.67;
    const yScale = spec.canopyY;
    for (let index = 0; index < spec.canopyClusters; index += 1) {
        const central = index === 0;
        const angle = index / Math.max(1, spec.canopyClusters - 1) * Math.PI * 2 + rng() * 0.28;
        const spread = central ? 0 : spec.canopyRadius * spreadMultiplier * (0.72 + rng() * 0.28);
        const radius = spec.canopyRadius * (central ? 0.72 : 0.57 + rng() * 0.1);
        const center = new THREE.Vector3(
            Math.cos(angle) * spread,
            canopyCenterY + (central ? 0.2 : (rng() - 0.5) * spec.canopyRadius * 0.45),
            Math.sin(angle) * spread,
        );
        pieces.push({
            geometry: ellipsoid(
                radius,
                new THREE.Vector3(1.08 + rng() * 0.12, yScale, 0.98 + rng() * 0.14),
                center,
                1,
            ),
            color: index % 2 ? spec.foliageLight : spec.foliage,
        });
    }

    for (let index = 0; index < spec.fruitCount; index += 1) {
        const angle = rng() * Math.PI * 2;
        const spread = spec.canopyRadius * (0.38 + rng() * 0.62);
        const fruitY = canopyCenterY - spec.canopyRadius * 0.2 + rng() * spec.canopyRadius * 0.85;
        pieces.push({
            geometry: ellipsoid(
                spec.fruitRadius * (0.82 + rng() * 0.32),
                new THREE.Vector3(0.9, spec === TREE_SPECIES.mango ? 1.42 : 1.04, 0.9),
                new THREE.Vector3(Math.cos(angle) * spread, fruitY, Math.sin(angle) * spread),
                0,
            ),
            color: index % 4 === 0
                ? new THREE.Color(spec.fruit).offsetHSL(0.02, 0.04, 0.07)
                : spec.fruit,
        });
    }

    return mergeColored(pieces);
}

function taperedLeaf(length, width, lift, yaw, color) {
    const segments = 4;
    const positions = [];
    const indices = [];
    const colors = [];
    const rgb = new THREE.Color(color);
    for (let index = 0; index <= segments; index += 1) {
        const t = index / segments;
        const halfWidth = Math.sin(Math.PI * t) * width * 0.5;
        const distance = t * length;
        const height = Math.sin(Math.PI * t) * lift - t * t * lift * 0.62;
        for (const side of [-1, 1]) {
            const localX = side * halfWidth;
            const localZ = distance;
            positions.push(
                localX * Math.cos(yaw) + localZ * Math.sin(yaw),
                height,
                -localX * Math.sin(yaw) + localZ * Math.cos(yaw),
            );
            colors.push(rgb.r, rgb.g, rgb.b);
        }
        if (index < segments) {
            const base = index * 2;
            indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
}

function buildBananaGeometry() {
    const pieces = [];
    const stem = new THREE.CylinderGeometry(0.17, 0.27, 2.45, 8, 3, false);
    stem.translate(0, 1.225, 0);
    pieces.push({ geometry: stem, color: 0x76933f });
    for (let index = 0; index < 9; index += 1) {
        const yaw = index / 9 * Math.PI * 2 + (index % 2) * 0.12;
        const leaf = taperedLeaf(1.6 + (index % 3) * 0.18, 0.58, 0.5, yaw, index % 2 ? 0x4d8a3d : 0x63a64a);
        leaf.translate(0, 2.35 + (index % 3) * 0.07, 0);
        pieces.push({ geometry: leaf, color: index % 2 ? 0x4d8a3d : 0x63a64a });
    }
    const bunchStem = cylinderBetween(
        new THREE.Vector3(0.18, 2.34, 0.06),
        new THREE.Vector3(0.22, 1.93, 0.08),
        0.035,
        5,
    );
    pieces.push({ geometry: bunchStem, color: 0x526f31 });
    for (let ring = 0; ring < 3; ring += 1) {
        for (let index = 0; index < 5; index += 1) {
            const angle = index / 5 * Math.PI * 2 + ring * 0.3;
            pieces.push({
                geometry: ellipsoid(
                    0.075,
                    new THREE.Vector3(0.7, 1.5, 0.7),
                    new THREE.Vector3(
                        0.22 + Math.cos(angle) * (0.11 + ring * 0.015),
                        1.91 - ring * 0.13,
                        0.08 + Math.sin(angle) * (0.11 + ring * 0.015),
                    ),
                    0,
                ),
                color: 0x78a83d,
            });
        }
    }
    return mergeColored(pieces);
}

function buildCorianderGeometry() {
    const pieces = [];
    const rng = seededRandom(0x434f5249);
    for (let index = 0; index < 7; index += 1) {
        const angle = index / 7 * Math.PI * 2;
        const height = 0.22 + rng() * 0.13;
        const end = new THREE.Vector3(Math.cos(angle) * 0.12, height, Math.sin(angle) * 0.12);
        pieces.push({ geometry: cylinderBetween(new THREE.Vector3(), end, 0.012, 5), color: 0x4d7f32 });
        for (let leaf = 0; leaf < 2; leaf += 1) {
            pieces.push({
                geometry: ellipsoid(
                    0.065,
                    new THREE.Vector3(1.25, 0.35, 0.72),
                    end.clone().multiplyScalar(0.72 + leaf * 0.24),
                    0,
                ),
                color: leaf ? 0x5f9b3b : 0x447a32,
            });
        }
    }
    return mergeColored(pieces);
}

function buildChilliGeometry() {
    const pieces = [];
    pieces.push({
        geometry: cylinderBetween(new THREE.Vector3(), new THREE.Vector3(0, 0.48, 0), 0.035, 6),
        color: 0x52713a,
    });
    for (let index = 0; index < 8; index += 1) {
        const angle = index / 8 * Math.PI * 2;
        const center = new THREE.Vector3(Math.cos(angle) * 0.2, 0.28 + (index % 3) * 0.11, Math.sin(angle) * 0.2);
        pieces.push({
            geometry: ellipsoid(0.12, new THREE.Vector3(1.15, 0.45, 0.68), center, 0),
            color: index % 2 ? 0x3d7936 : 0x55913e,
        });
        if (index % 2 === 0) {
            pieces.push({
                geometry: ellipsoid(
                    0.055,
                    new THREE.Vector3(0.68, 1.75, 0.68),
                    center.clone().add(new THREE.Vector3(0, -0.13, 0)),
                    0,
                ),
                color: index % 4 ? 0xb3392f : 0x4f8e36,
            });
        }
    }
    return mergeColored(pieces);
}

function buildRosetteGeometry({ cauliflower = false } = {}) {
    const pieces = [];
    for (let ring = 0; ring < 2; ring += 1) {
        const count = ring ? 7 : 5;
        for (let index = 0; index < count; index += 1) {
            const angle = index / count * Math.PI * 2 + ring * 0.35;
            const radius = ring ? 0.26 : 0.13;
            pieces.push({
                geometry: ellipsoid(
                    ring ? 0.25 : 0.21,
                    new THREE.Vector3(1.2, 0.25, 0.62),
                    new THREE.Vector3(Math.cos(angle) * radius, 0.12 + ring * 0.02, Math.sin(angle) * radius),
                    0,
                ),
                color: ring ? 0x4f813d : 0x689849,
            });
        }
    }
    pieces.push({
        geometry: ellipsoid(
            cauliflower ? 0.2 : 0.25,
            new THREE.Vector3(1, cauliflower ? 0.74 : 0.88, 1),
            new THREE.Vector3(0, cauliflower ? 0.28 : 0.24, 0),
            cauliflower ? 1 : 0,
        ),
        color: cauliflower ? 0xe4dfbf : 0x7fa651,
    });
    return mergeColored(pieces);
}

function buildRootCropGeometry({ radish = false } = {}) {
    const pieces = [];
    const rootColor = radish ? 0xb44c56 : 0xd87527;
    const root = ellipsoid(
        radish ? 0.11 : 0.085,
        new THREE.Vector3(radish ? 1 : 0.72, radish ? 1.15 : 1.8, radish ? 1 : 0.72),
        new THREE.Vector3(0, radish ? 0.07 : 0.055, 0),
        0,
    );
    pieces.push({ geometry: root, color: rootColor });
    for (let index = 0; index < 5; index += 1) {
        const angle = index / 5 * Math.PI * 2;
        pieces.push({
            geometry: ellipsoid(
                0.12,
                new THREE.Vector3(0.48, 1.5, 0.28),
                new THREE.Vector3(Math.cos(angle) * 0.06, 0.23 + (index % 2) * 0.04, Math.sin(angle) * 0.06),
                0,
            ),
            color: index % 2 ? 0x4b863b : 0x649b47,
        });
    }
    return mergeColored(pieces);
}

function createCanvasLabel(text, accent, anisotropy) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 112;
    const context = canvas.getContext('2d');
    context.fillStyle = '#173e2c';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.strokeStyle = accent;
    context.lineWidth = 8;
    context.strokeRect(4, 4, canvas.width - 8, canvas.height - 8);
    context.fillStyle = '#f3efd8';
    context.font = '700 31px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, canvas.width / 2, canvas.height / 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, anisotropy);
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(4.8, 1.05), material);
    board.userData.ignoreCollision = true;
    return board;
}

export class RegionalFruitOrchard {
    constructor({ root, sampleGround = () => 0, maxAnisotropy = 4 } = {}) {
        if (!root) throw new Error('RegionalFruitOrchard requires a root');
        this.root = root;
        this.sampleGround = sampleGround;
        this.maxAnisotropy = maxAnisotropy;
        this.group = new THREE.Group();
        this.group.name = 'RegionalMixedFruitFarm_DelhiNCR';
        this.group.userData.regionalFruitOrchard = true;
        this.meshes = [];
        this.materials = [];
        this.geometries = [];
        this.labels = [];
        this.treeRecords = [];
        this.plantRecords = [];
        this.colliderRecords = [];
        this.bananaTransforms = [];
        this.bananaModelStatus = 'loading';
        this.bananaAssetUrl = resolveProjectAsset(ASSETS.models.props.bananaTree);
        this.bananaSourceHeight = 0;
        this.bananaSourceTriangles = 0;
        this.bananaInstancedParts = 0;
        this.disposed = false;
        this.vertexColorMaterial = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: true,
            roughness: 0.88,
            metalness: 0,
            side: THREE.DoubleSide,
        });
        this.materials.push(this.vertexColorMaterial);
        this.ready = this.build();
        root.add(this.group);
    }

    groundPoint(u, v, offset = 0) {
        const point = orchardPoint(u, v);
        point.y = this.sampleGround(point.x, point.z, ORCHARD_LAYOUT.fallbackY) + offset;
        return point;
    }

    addInstancedMesh(name, geometry, transforms, {
        collision = false,
        castShadow = false,
    } = {}) {
        const mesh = new THREE.InstancedMesh(geometry, this.vertexColorMaterial, transforms.length);
        mesh.name = name;
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        mesh.userData.ignoreCollision = !collision;
        const dummy = new THREE.Object3D();
        transforms.forEach((transform, index) => {
            dummy.position.copy(transform.position);
            dummy.rotation.set(0, transform.yaw ?? 0, 0);
            dummy.scale.set(
                (transform.scale ?? 1) * (transform.sx ?? 1),
                transform.scale ?? 1,
                (transform.scale ?? 1) * (transform.sz ?? 1),
            );
            dummy.updateMatrix();
            mesh.setMatrixAt(index, dummy.matrix);
        });
        mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingBox();
        mesh.computeBoundingSphere();
        this.geometries.push(geometry);
        this.meshes.push(mesh);
        this.group.add(mesh);
        return mesh;
    }

    createPatchGeometry(u0, u1, v0, v1, offset = 0.045) {
        const northWest = this.groundPoint(u0, v0, offset);
        const northEast = this.groundPoint(u1, v0, offset);
        const southEast = this.groundPoint(u1, v1, offset);
        const southWest = this.groundPoint(u0, v1, offset);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute([
            northWest.x, northWest.y, northWest.z,
            northEast.x, northEast.y, northEast.z,
            southWest.x, southWest.y, southWest.z,
            northEast.x, northEast.y, northEast.z,
            southEast.x, southEast.y, southEast.z,
            southWest.x, southWest.y, southWest.z,
        ], 3));
        geometry.computeVertexNormals();
        return geometry;
    }

    createBorderSegment(from, to, width = 0.18, height = 0.22) {
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const length = Math.hypot(dx, dz);
        const geometry = new THREE.BoxGeometry(width, height, length);
        geometry.rotateY(Math.atan2(dx, dz));
        geometry.translate((from.x + to.x) * 0.5, Math.max(from.y, to.y) + height * 0.5, (from.z + to.z) * 0.5);
        return geometry;
    }

    buildBeds() {
        const patches = [
            [0.075, 0.46, 0.665, 0.945],
            [0.56, 0.93, 0.665, 0.945],
            [0.075, 0.925, 0.525, 0.605],
        ];
        const bedGeometry = mergePlain(patches.map(([u0, u1, v0, v1]) => this.createPatchGeometry(u0, u1, v0, v1)));
        const bedMaterial = new THREE.MeshStandardMaterial({ color: 0x68472b, roughness: 1, flatShading: true });
        const bedMesh = new THREE.Mesh(bedGeometry, bedMaterial);
        bedMesh.name = 'MixedFarm_RaisedBedSoil';
        bedMesh.receiveShadow = true;
        bedMesh.userData.ignoreCollision = true;
        this.geometries.push(bedGeometry);
        this.materials.push(bedMaterial);
        this.meshes.push(bedMesh);
        this.group.add(bedMesh);

        const borders = [];
        for (const [u0, u1, v0, v1] of patches.slice(0, 2)) {
            const corners = [
                this.groundPoint(u0, v0, 0.03),
                this.groundPoint(u1, v0, 0.03),
                this.groundPoint(u1, v1, 0.03),
                this.groundPoint(u0, v1, 0.03),
            ];
            for (let index = 0; index < corners.length; index += 1) {
                borders.push(this.createBorderSegment(corners[index], corners[(index + 1) % corners.length]));
            }
        }
        const borderGeometry = mergePlain(borders);
        const borderMaterial = new THREE.MeshStandardMaterial({ color: 0x785b38, roughness: 0.94, flatShading: true });
        const borderMesh = new THREE.Mesh(borderGeometry, borderMaterial);
        borderMesh.name = 'MixedFarm_RaisedBedBorders';
        borderMesh.castShadow = true;
        borderMesh.receiveShadow = true;
        borderMesh.userData.ignoreCollision = true;
        this.geometries.push(borderGeometry);
        this.materials.push(borderMaterial);
        this.meshes.push(borderMesh);
        this.group.add(borderMesh);
    }

    buildTrees() {
        const bySpecies = {};
        TREE_PLACEMENTS.forEach((placement) => {
            const position = this.groundPoint(placement.u, placement.v);
            const spec = TREE_SPECIES[placement.species];
            const transform = { ...placement, position };
            (bySpecies[placement.species] ??= []).push(transform);
            const record = {
                type: placement.species,
                species: placement.species,
                x: position.x,
                y: position.y,
                z: position.z,
                u: placement.u,
                v: placement.v,
                scale: placement.scale,
                height: spec.height * placement.scale,
            };
            this.treeRecords.push(record);
            this.plantRecords.push(record);
            this.colliderRecords.push({ ...record, radius: spec.trunkRadius * placement.scale * 1.35, colliderHeight: 2.3 });
        });

        for (const [species, transforms] of Object.entries(bySpecies)) {
            this.addInstancedMesh(
                `MixedFarm_Tree_${species}`,
                buildTreeGeometry(TREE_SPECIES[species]),
                transforms,
                { castShadow: true },
            );
        }

        const basinGeometry = new THREE.RingGeometry(0.72, 1.05, 18);
        basinGeometry.rotateX(-Math.PI / 2);
        const basinMaterial = new THREE.MeshStandardMaterial({ color: 0x51402a, roughness: 1, side: THREE.DoubleSide });
        const basinTransforms = TREE_PLACEMENTS.slice(0, 6).map((placement) => ({
            position: this.groundPoint(placement.u, placement.v, 0.025),
            scale: placement.species === 'mango' ? 1.35 : 1,
            yaw: placement.yaw,
        }));
        const basins = new THREE.InstancedMesh(basinGeometry, basinMaterial, basinTransforms.length);
        basins.name = 'MixedFarm_IrrigationBasins';
        basins.receiveShadow = true;
        basins.userData.ignoreCollision = true;
        const dummy = new THREE.Object3D();
        basinTransforms.forEach((transform, index) => {
            dummy.position.copy(transform.position);
            dummy.scale.setScalar(transform.scale);
            dummy.updateMatrix();
            basins.setMatrixAt(index, dummy.matrix);
        });
        basins.instanceMatrix.needsUpdate = true;
        this.geometries.push(basinGeometry);
        this.materials.push(basinMaterial);
        this.meshes.push(basins);
        this.group.add(basins);
    }

    buildBananas() {
        const rng = seededRandom(0x42414e41);
        const transforms = [];
        this.bananaGroup = new THREE.Group();
        this.bananaGroup.name = 'MixedFarm_BananaRow';
        this.bananaGroup.userData.sourceAsset = ASSETS.models.props.bananaTree;
        this.group.add(this.bananaGroup);

        for (let index = 0; index < BANANA_COUNT; index += 1) {
            const u = 0.11 + index / (BANANA_COUNT - 1) * 0.79;
            const v = 0.565 + Math.sin(index * 0.72) * 0.008;
            const scale = 0.88 + rng() * 0.18;
            const position = this.groundPoint(u, v, 0.05);
            const yaw = rng() * Math.PI * 2;
            const leanX = (rng() - 0.5) * 0.045;
            const leanZ = (rng() - 0.5) * 0.045;
            const transform = {
                position,
                scale,
                sx: 0.94 + rng() * 0.12,
                sz: 0.94 + rng() * 0.12,
                yaw,
                leanX,
                leanZ,
            };
            transforms.push(transform);
            const record = {
                type: 'banana', x: position.x, y: position.y, z: position.z,
                u, v, scale, yaw, leanX, leanZ, height: BANANA_TARGET_HEIGHT * scale,
            };
            this.plantRecords.push(record);
            this.colliderRecords.push({ ...record, radius: 0.27 * scale, colliderHeight: 2.2 * scale });
        }
        this.bananaTransforms = transforms;

        return this.loadBananaModel(transforms).catch((error) => {
            if (this.disposed) return;
            console.warn('[mixed-farm] Combined banana model failed; using procedural fallback.', error);
            this.bananaModelStatus = 'fallback';
            const fallback = this.addInstancedMesh(
                'MixedFarm_BananaRow_Fallback',
                buildBananaGeometry(),
                transforms,
                { castShadow: true },
            );
            this.bananaGroup.add(fallback);
        });
    }

    prepareBananaMaterial(source) {
        const material = source.clone();
        const materialName = material.name.toLowerCase();
        const isLeaf = materialName.includes('leaf');
        const isTrunk = materialName.includes('trunk');
        // The compact GLB intentionally carries no textures, so keep a stable
        // authored palette here as a runtime safety net. Earlier exports left
        // the leaf and fruit base colors at glTF's white default.
        material.color.setHex(isLeaf ? 0x3f9145 : isTrunk ? 0x806a35 : 0xe8c73a);
        material.metalness = 0;
        material.side = isLeaf ? THREE.DoubleSide : THREE.FrontSide;
        material.transparent = false;
        material.alphaTest = 0;
        material.depthWrite = true;
        material.roughness = isLeaf ? 0.82 : 0.88;
        if (material.map) material.map.anisotropy = Math.min(4, this.maxAnisotropy);
        return material;
    }

    async loadBananaModel(transforms) {
        const gltf = await new GLTFLoader().loadAsync(this.bananaAssetUrl);
        if (this.disposed) {
            gltf.scene.traverse((object) => {
                object.geometry?.dispose?.();
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                materials.forEach((material) => material?.dispose?.());
            });
            return;
        }

        gltf.scene.updateMatrixWorld(true);
        const parts = [];
        gltf.scene.traverse((object) => {
            if (!object.isMesh || !object.geometry?.getAttribute('position')) return;
            const geometry = object.geometry.clone();
            geometry.applyMatrix4(object.matrixWorld);
            geometry.computeBoundingBox();
            parts.push({ geometry, sourceMaterial: object.material });
        });
        if (!parts.length) throw new Error('Combined banana GLB does not contain a renderable mesh');

        const bounds = new THREE.Box3();
        parts.forEach(({ geometry }) => bounds.union(geometry.boundingBox));
        const sourceHeight = bounds.max.y - bounds.min.y;
        if (!Number.isFinite(sourceHeight) || sourceHeight <= 0.01) {
            throw new Error(`Combined banana GLB has invalid height: ${sourceHeight}`);
        }
        const centerX = (bounds.min.x + bounds.max.x) * 0.5;
        const centerZ = (bounds.min.z + bounds.max.z) * 0.5;
        const modelScale = BANANA_TARGET_HEIGHT / sourceHeight;
        const dummy = new THREE.Object3D();
        dummy.rotation.order = 'YXZ';

        parts.forEach(({ geometry, sourceMaterial }, partIndex) => {
            geometry.translate(-centerX, -bounds.min.y, -centerZ);
            geometry.computeBoundingBox();
            geometry.computeBoundingSphere();

            const sourceMaterials = Array.isArray(sourceMaterial) ? sourceMaterial : [sourceMaterial];
            const preparedMaterials = sourceMaterials.map((material) => this.prepareBananaMaterial(material));
            const material = Array.isArray(sourceMaterial) ? preparedMaterials : preparedMaterials[0];
            const mesh = new THREE.InstancedMesh(geometry, material, transforms.length);
            mesh.name = `MixedFarm_BananaRow_ModelPart_${partIndex + 1}`;
            mesh.castShadow = preparedMaterials.every((item) => item.name.toLowerCase().includes('trunk'));
            mesh.receiveShadow = true;
            mesh.userData.ignoreCollision = true;
            mesh.userData.sourceAsset = ASSETS.models.props.bananaTree;

            transforms.forEach((transform, index) => {
                const instanceScale = modelScale * transform.scale;
                dummy.position.copy(transform.position);
                dummy.rotation.set(transform.leanX, transform.yaw, transform.leanZ);
                dummy.scale.set(
                    instanceScale * transform.sx,
                    instanceScale,
                    instanceScale * transform.sz,
                );
                dummy.updateMatrix();
                mesh.setMatrixAt(index, dummy.matrix);
            });
            mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
            mesh.instanceMatrix.needsUpdate = true;
            mesh.computeBoundingBox();
            mesh.computeBoundingSphere();
            this.geometries.push(geometry);
            this.materials.push(...preparedMaterials);
            this.meshes.push(mesh);
            this.bananaGroup.add(mesh);
        });

        this.bananaSourceHeight = sourceHeight;
        this.bananaSourceTriangles = parts.reduce((sum, { geometry }) => {
            if (geometry.index) return sum + geometry.index.count / 3;
            return sum + geometry.getAttribute('position').count / 3;
        }, 0);
        this.bananaInstancedParts = parts.length;
        this.bananaModelStatus = 'loaded';
        this.bananaGroup.userData.modelScale = modelScale;
        this.bananaGroup.userData.randomizedRotationCount = new Set(
            transforms.map(({ yaw }) => yaw.toFixed(4)),
        ).size;

        gltf.scene.traverse((object) => {
            object.geometry?.dispose?.();
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.forEach((material) => material?.dispose?.());
        });
    }

    makeGrid(type, u0, u1, v0, v1, columns, rows, seed, scaleRange = [0.9, 1.08]) {
        const rng = seededRandom(seed);
        const transforms = [];
        for (let row = 0; row < rows; row += 1) {
            for (let column = 0; column < columns; column += 1) {
                const u = THREE.MathUtils.lerp(u0, u1, columns === 1 ? 0.5 : column / (columns - 1)) + (rng() - 0.5) * 0.006;
                const v = THREE.MathUtils.lerp(v0, v1, rows === 1 ? 0.5 : row / (rows - 1)) + (rng() - 0.5) * 0.004;
                const scale = THREE.MathUtils.lerp(scaleRange[0], scaleRange[1], rng());
                const position = this.groundPoint(u, v, 0.065);
                transforms.push({ position, scale, sx: 0.92 + rng() * 0.16, sz: 0.92 + rng() * 0.16, yaw: rng() * Math.PI * 2 });
                this.plantRecords.push({ type, x: position.x, y: position.y, z: position.z, u, v, scale });
            }
        }
        return transforms;
    }

    buildKitchenGarden() {
        const cropGroups = [
            ['coriander', buildCorianderGeometry(), this.makeGrid('coriander', 0.27, 0.42, 0.70, 0.75, 6, 3, 0x434f5249, [0.9, 1.12])],
            ['chilli', buildChilliGeometry(), this.makeGrid('chilli', 0.27, 0.42, 0.79, 0.82, 5, 2, 0x4348494c, [0.9, 1.08])],
            ['cabbage', buildRosetteGeometry(), this.makeGrid('cabbage', 0.12, 0.25, 0.865, 0.925, 4, 2, 0x43414242, [0.92, 1.1])],
            ['cauliflower', buildRosetteGeometry({ cauliflower: true }), this.makeGrid('cauliflower', 0.31, 0.43, 0.865, 0.925, 4, 2, 0x4341554c, [0.92, 1.08])],
            ['carrot', buildRootCropGeometry(), this.makeGrid('carrot', 0.60, 0.89, 0.705, 0.79, 8, 3, 0x43415252, [0.9, 1.1])],
            ['radish', buildRootCropGeometry({ radish: true }), this.makeGrid('radish', 0.60, 0.89, 0.845, 0.925, 8, 3, 0x52414449, [0.9, 1.1])],
        ];
        cropGroups.forEach(([type, geometry, transforms]) => {
            this.addInstancedMesh(`MixedFarm_Crop_${type}`, geometry, transforms);
        });
    }

    buildLabels() {
        const signs = [
            { text: 'AAM • GUAVA • BER • MAUSAMBI', u: 0.49, v: 0.07, accent: '#9fc95c' },
            { text: 'BANANA ROW', u: 0.49, v: 0.625, accent: '#d6c244' },
            { text: 'LEMON • HERBS • BRASSICAS', u: 0.27, v: 0.965, accent: '#a9c85f' },
            { text: 'CARROT • RADISH', u: 0.75, v: 0.965, accent: '#d97738' },
        ];
        signs.forEach(({ text, u, v, accent }, index) => {
            const sign = createCanvasLabel(text, accent, this.maxAnisotropy);
            const position = this.groundPoint(u, v, 1.02);
            sign.name = `MixedFarm_ZoneLabel_${index + 1}`;
            sign.position.copy(position);
            sign.rotation.y = 0;
            this.labels.push(sign);
            this.geometries.push(sign.geometry);
            this.materials.push(sign.material);
            this.group.add(sign);
        });
    }

    buildCollider() {
        const parts = this.colliderRecords.map((record) => {
            const geometry = new THREE.CylinderGeometry(record.radius * 0.82, record.radius, record.colliderHeight, 7, 1, false);
            geometry.translate(record.x, record.y + record.colliderHeight * 0.5, record.z);
            return geometry;
        });
        const colliderGeometry = mergePlain(parts);
        const colliderMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, colorWrite: false, depthWrite: false });
        const collider = new THREE.Mesh(colliderGeometry, colliderMaterial);
        collider.name = 'MixedFarm_TreeAndBananaCollider';
        collider.userData.orchardCollider = true;
        collider.castShadow = false;
        collider.receiveShadow = false;
        this.geometries.push(colliderGeometry);
        this.materials.push(colliderMaterial);
        this.group.add(collider);
        this.collider = collider;
    }

    build() {
        this.buildBeds();
        this.buildTrees();
        const bananaReady = this.buildBananas();
        this.buildKitchenGarden();
        this.buildLabels();
        this.buildCollider();
        return bananaReady;
    }

    getDebugState() {
        const species = {};
        const plants = {};
        this.treeRecords.forEach((tree) => {
            species[tree.species] = (species[tree.species] ?? 0) + 1;
        });
        this.plantRecords.forEach((plant) => {
            plants[plant.type] = (plants[plant.type] ?? 0) + 1;
        });
        return {
            region: REGIONAL_FRUIT_CONTEXT.region,
            plan: REGIONAL_FRUIT_CONTEXT.plan,
            bounds: { ...ORCHARD_LAYOUT },
            treeCount: this.treeRecords.length,
            plantCount: this.plantRecords.length,
            species,
            plants,
            treeHeights: this.treeRecords.map(({ species: treeSpecies, height }) => ({ species: treeSpecies, height })),
            bananaCount: plants.banana ?? 0,
            bananaModel: {
                status: this.bananaModelStatus,
                asset: ASSETS.models.props.bananaTree,
                sourceHeight: this.bananaSourceHeight,
                sourceTriangles: this.bananaSourceTriangles,
                instancedParts: this.bananaInstancedParts,
                uniqueYawCount: new Set(this.bananaTransforms.map(({ yaw }) => yaw.toFixed(4))).size,
            },
            drawMeshCount: this.meshes.length,
            labelCount: this.labels.length,
            collider: Boolean(this.collider),
            riceFieldUntouched: true,
        };
    }

    dispose() {
        this.disposed = true;
        this.group.removeFromParent();
        this.geometries.forEach((geometry) => geometry.dispose?.());
        this.materials.forEach((material) => {
            material.map?.dispose?.();
            material.dispose?.();
        });
        this.meshes.length = 0;
        this.labels.length = 0;
        this.treeRecords.length = 0;
        this.plantRecords.length = 0;
        this.colliderRecords.length = 0;
        this.bananaTransforms.length = 0;
    }
}

export { TREE_SPECIES as REGIONAL_FRUIT_SPECIES };
