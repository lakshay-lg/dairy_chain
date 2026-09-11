import * as THREE from 'three';
import { registerNavigationPoints, registerNavigationSequence, navigationHeading } from './npc-navigation.js';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';
import { RiggedCharacter } from '../../characters/rigged-character.js';
import { MCC_DISPATCH_VEHICLE_SOURCE_NAME } from './mcc-dispatch.js';
import { ActionAreaMarker } from './action-area-marker.js';
import {
    sampleCurvedVehicleConnector,
} from './road-vehicle-route.js';
import { NarrationPlayer } from './narration-player.js';

const PLAYER_RADIUS = 0.42;
const FLOOR_Y = 0.08;
const EXTERIOR_START_DISTANCE = 13;
// The entire MPP -> DC road, hand-authored end to end (no road-network
// pathfinding involved) so the bridge crossing keeps its real elevation
// instead of being flattened. Y values are the originally authored heights
// minus 0.975 — that's (lowest authored point, 1.0) - 0.025, the same
// ground-height convention the MCC -> MPP tanker route uses — so the lowest
// point in this path sits exactly on the ground and every other point keeps
// its authored height above that.
const MPP_TO_DC_BRIDGE_PATH = Object.freeze([
    new THREE.Vector3(-151.5, 0.125, -31.7),
    new THREE.Vector3(-156.1, 0.125, -33.6),
    new THREE.Vector3(-160.4, 0.125, -35.1),
    new THREE.Vector3(-164.6, 0.125, -36.8),
    new THREE.Vector3(-167.7, 0.125, -38.1),
    new THREE.Vector3(-171.7, 0.125, -40.3),
    new THREE.Vector3(-174.9, 0.125, -42.1),
    new THREE.Vector3(-177.9, 0.125, -44.8),
    new THREE.Vector3(-181.7, 0.025, -48.6),
    new THREE.Vector3(-183.7, 0.125, -50.9),
    new THREE.Vector3(-184.7, 0.425, -52.3),
    new THREE.Vector3(-185.8, 0.925, -53.6),
    new THREE.Vector3(-188.2, 2.425, -56.9),
    new THREE.Vector3(-190.0, 3.225, -59.1),
    new THREE.Vector3(-191.7, 3.525, -61.3),
    new THREE.Vector3(-194.5, 3.525, -64.8),
    new THREE.Vector3(-198.4, 3.525, -70.0),
    new THREE.Vector3(-200.2, 3.525, -72.4),
    new THREE.Vector3(-202.2, 3.025, -74.9),
    new THREE.Vector3(-205.9, 1.025, -79.4),
    new THREE.Vector3(-208.7, 0.025, -83.3),
    new THREE.Vector3(-210.1, 0.025, -85.4),
    new THREE.Vector3(-212.4, 0.025, -88.8),
    new THREE.Vector3(-214.4, 0.125, -92.8),
    new THREE.Vector3(-218.1, 0.125, -97.8),
    new THREE.Vector3(-221.5, 0.125, -103.9),
    new THREE.Vector3(-223.8, 0.125, -112.7),
    new THREE.Vector3(-224.7, 0.125, -119.4),
    new THREE.Vector3(-224.9, 0.125, -126.0),
    new THREE.Vector3(-225.1, 0.125, -130.2),
    new THREE.Vector3(-225.2, 0.125, -136.4),
    new THREE.Vector3(-224.9, 0.125, -143.2),
    new THREE.Vector3(-228.4, 0.125, -147.6),
    new THREE.Vector3(-232.0, 0.025, -149.7),
    new THREE.Vector3(-238.6, 0.225, -150.4),
    new THREE.Vector3(-240.4, 0.225, -146.7),
    new THREE.Vector3(-241.4, 0.225, -136.6),
    new THREE.Vector3(-242.1, 0.225, -132.7),
]);
// Flip to -1 if the truck's nose pitches the wrong way (down when climbing)
// once this is actually seen running — the sign depends on the reefer
// model's local forward axis, which isn't verifiable from code alone.
const MPP_TO_DC_PITCH_SIGN = 1;
const MPP_GATE = 'MPP_GATE_ENTRY_TRIGGER';
const MPP_RETURN = 'MPP_EXTERIOR_RETURN_MAIN';
const REEFER_SOURCE_NAME = 'COLD_REEFER_TRUCK_01_RUNTIME_ROOT';
const INBOUND_TRUCK_NAME = 'MPP_TO_DC_REEFER_RUNTIME';
const MPP_TANKER_TRIGGER_WORLD = new THREE.Vector3(-142.1, 1.2, -5.7);
const MPP_TANKER_PARK_WORLD = new THREE.Vector3(-151.7, 0.025, 8.5);
// Hand-authored path for the outside sample-collection technician, world
// space. Point 0 sits near the MPP gate (the technician's start/return
// point); point 6 sits beside where the arrived tanker parks. Smoothed
// through sampleCurvedVehicleConnector so the walk has no abrupt turns.
const MPP_SAMPLE_TECH_PATH_WORLD = Object.freeze([
    new THREE.Vector3(-140.8, 0.025, 8.4),
    new THREE.Vector3(-140.1, 0.025, 6.4),
    new THREE.Vector3(-137.5, 0.025, 3.5),
    new THREE.Vector3(-132.7, 0.025, 2.7),
    new THREE.Vector3(-129.7, 0.025, 2.1),
    new THREE.Vector3(-126.7, 0.025, 3.2),
    new THREE.Vector3(-124.7, 0.025, 7.8),
]);
const _world = new THREE.Vector3();
const _local = new THREE.Vector3();
const _target = new THREE.Vector3();
const _start = new THREE.Vector3();
const _end = new THREE.Vector3();
const _retreat = new THREE.Vector3();
const NAV_MIN_Y = 0.16;
const NAV_MAX_Y = 1.9;
const NAV_SPATIAL_CELL = 2.5;
const NAV_GRID_STEP = 0.8;
// A little breathing room beyond an actor's own footprint when snapping to
// or planning around geometry, so routes don't habitually hug a wall or
// rack edge right at the limit of what's technically clear.
const NAV_MARGIN = 0.18;
const PACKAGES_PER_CRATE = 8;
const TOTAL_PACKAGING_CRATES = 10;
const CONVEYOR_SPEED = 2.25;
const CONVEYOR_HEADWAY = 0.75;
const PACKAGE_HANDLING_SECONDS = 0.55;
const DEFAULT_PACKAGE_TEXTURE = '/public/assets/textures/mpp-packaging/cow-milk-package.png';

const point = (x, z, y = FLOOR_Y) => new THREE.Vector3(x, y, z);
const clamp01 = (value) => Math.max(0, Math.min(1, value));

const INTERIOR = Object.freeze({
    receivingOutside: point(71.25, 30.5),
    receivingEntry: point(71.25, 26.5),
    labDoor: point(78.5, -2.75),
    labReceiver: point(78.5, -3.85),
    receptionChair1: point(69.29, 17),
    receptionChair2: point(73.75, 16.75),
    receptionKeyboard: point(69.76, 18.4),
    supervisorPanel: point(59.33, 29.72),
    packagePickup: point(3.45, -4.9),
    packageHandoff: point(77.3, -3.6),
    coldWorkerHome: point(-7.5, -9.9),
    coldPickup: point(-1.4, -7.5),
    processChair: point(6.7, 0.75),
    crateLoading: new THREE.Vector3(0, 0.82, -10.5),
    // y=1.3 sits just above the MPP_PACKAGING_INSPECTION collider added in
    // assets.js (top at y=1.22) — real belt-surface meshes along this run
    // (MPP_POUCH_PACKER_B_CONVEYOR_BELT / MPP_PACKAGING_INSPECTION_BELT) sit
    // between y=1.17 and y=1.31, so this also now matches the actual model.
    conveyorPath: Object.freeze([
        new THREE.Vector3(13.75, 1.3, -8.45),
        new THREE.Vector3(13.75, 1.3, -5.05),
        new THREE.Vector3(9.65, 1.3, -4.89),
        new THREE.Vector3(3.75, 1.3, -4.89),
    ]),
    coldPlacements: Object.freeze([
        new THREE.Vector3(-37.25, 0.82, -12.5),
        new THREE.Vector3(-32.25, 0.82, -12.5),
        new THREE.Vector3(-37.25, 0.82, -6.25),
        new THREE.Vector3(-32.25, 0.82, -6.25),
        new THREE.Vector3(-37.25, 0.82, 0),
        new THREE.Vector3(-32.25, 0.82, 0),
        new THREE.Vector3(-37.25, 0.82, 6.25),
        new THREE.Vector3(-32.25, 0.82, 6.25),
        new THREE.Vector3(-37.25, 0.82, -18.75),
        new THREE.Vector3(-32.25, 0.82, -18.75),
    ]),
    coldDropPoints: Object.freeze([
        point(-37.25, -10.95),
        point(-32.25, -10.95),
        point(-37.25, -4.65),
        point(-32.25, -4.65),
        point(-37.25, 1.6),
        point(-32.25, 1.6),
        point(-37.25, 4.65),
        point(-32.25, 4.65),
        point(-37.25, -17.15),
        point(-32.25, -17.15),
    ]),
});

// Hand-authored MPP interior routes. Coordinates are already in this
// director's local frame (same convention as the INTERIOR points above —
// several of these lists' endpoints line up almost exactly with existing
// anchors: e.g. NPC1_HANDOFF_PATH's last point with INTERIOR.packageHandoff,
// NPC2_TO_ENTRANCE_PANEL_PATH's last point with INTERIOR.supervisorPanel).
// Walked literally (no navmesh routing), matching how GPP's addSequence
// paths work, then smoothed once via sampleCurvedVehicleConnector so there
// are no abrupt turns at the authored control points.
const NPC1_HANDOFF_PATH = Object.freeze([
    point(72.7, 26.4),
    point(75.3, 22.2),
    point(77.8, 19.5),
    point(78.2, 16.2),
    point(78.2, 11.0),
    point(78.2, 4.7),
    point(78.3, 0.9),
    point(77.8, -3.3),
]);
const NPC1_RETURN_PATH = Object.freeze([
    point(77.4, -1.0),
    point(76.3, 0.6),
    point(74.4, 4.0),
    point(73.6, 8.0),
    point(73.2, 12.6),
    point(73.1, 15.2),
    point(73.6, 17.5),
]);
const NPC2_TO_ENTRANCE_PANEL_PATH = Object.freeze([
    point(69.6, 17.0),
    point(65.9, 16.4),
    point(61.1, 16.4),
    point(59.7, 17.6),
    point(59.4, 22.5),
    point(59.3, 28.9),
]);
const NPC2_TO_PASTEURIZER_PANEL_PATH = Object.freeze([
    point(58.6, 25.3),
    point(54.9, 17.2),
    point(51.6, 9.5),
    point(48.6, 1.8),
    point(46.1, -4.9),
    point(43.7, -8.9),
]);
const NPC2_TO_PACKAGING_PANEL_PATH = Object.freeze([
    point(40.5, -8.5),
    point(36.8, -8.2),
    point(29.9, -8.4),
    point(23.6, -9.3),
    point(17.2, -9.6),
]);
const NPC2_RETURN_TO_CHAIR_PATH = Object.freeze([
    point(21.7, -9.7),
    point(43.6, 2.9),
    point(58.5, 11.3),
    point(66.5, 15.9),
    point(69.7, 17.1),
]);
// New idle stances for the first-pack lab courier and the packaging-line
// worker — both face IOT_PANEL_STATIC.002 (this.points.iotTwo), the same
// "packaging line" panel NPC2's tour visits.
const NPC4_LAB_COURIER_HOME = point(3.1, -3.2);
const NPC5_PACKAGING_WORKER_HOME = point(1.5, -4.8);
// Cold-storage crate crew size, matching the GPP cold-storage worker crew
// convention this was modelled on.
const COLD_STORAGE_WORKER_COUNT = 4;

function dampAngle(current, target, lambda, delta) {
    const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + difference * (1 - Math.exp(-lambda * delta));
}

function setRuntimeFlags(root) {
    root.traverse((object) => {
        object.userData.ignoreCollision = true;
        object.userData.ignoreEditorSelection = true;
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
    });
}

function disposeObject(root) {
    if (!root) return;
    const geometries = new Set();
    const materials = new Set();
    root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        const entries = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of entries) if (material) materials.add(material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
}

function cloneNamed(root, name, cloneName) {
    const source = root.getObjectByName(name);
    if (!source) throw new Error(`[mpp-workflow] missing authored object ${name}`);
    const clone = source.clone(true);
    clone.name = cloneName;
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.visible = true;
    setRuntimeFlags(clone);
    return clone;
}

export function createSampleVial(name = 'MPP_RUNTIME_SAMPLE_VIAL') {
    const group = new THREE.Group();
    group.name = name;
    const glass = new THREE.MeshStandardMaterial({
        color: 0xd9f6ff,
        roughness: 0.18,
        metalness: 0,
        transparent: true,
        opacity: 0.72,
    });
    const milk = new THREE.MeshStandardMaterial({ color: 0xf6f2da, roughness: 0.58 });
    const cap = new THREE.MeshStandardMaterial({ color: 0x168f98, roughness: 0.5, metalness: 0.18 });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.22, 10), glass);
    tube.position.y = 0.11;
    const fill = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.044, 0.12, 10), milk);
    fill.position.y = 0.065;
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.045, 10), cap);
    lid.position.y = 0.235;
    group.add(tube, fill, lid);
    setRuntimeFlags(group);
    return group;
}

function createFallbackPackageTexture() {
    const pixels = new Uint8Array([
        242, 246, 241, 255,
        25, 146, 99, 255,
        25, 146, 99, 255,
        242, 246, 241, 255,
    ]);
    const texture = new THREE.DataTexture(pixels, 2, 2, THREE.RGBAFormat);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
}

async function loadPackageTexture(url) {
    try {
        const texture = await new THREE.TextureLoader().loadAsync(url);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.wrapS = THREE.ClampToEdgeWrapping;
        texture.wrapT = THREE.ClampToEdgeWrapping;
        texture.anisotropy = 4;
        return texture;
    } catch (error) {
        console.warn(`[mpp-workflow] package texture unavailable at ${url}; using fallback`, error);
        return createFallbackPackageTexture();
    }
}

function createTetrapack(texture, name) {
    const group = new THREE.Group();
    group.name = name;
    const side = new THREE.MeshStandardMaterial({
        name: 'MPP_RUNTIME_PACKAGE_SIDE',
        color: 0xf1f5ef,
        roughness: 0.68,
        metalness: 0,
    });
    const label = new THREE.MeshStandardMaterial({
        name: 'MPP_RUNTIME_PACKAGE_LABEL',
        color: 0xffffff,
        roughness: 0.6,
        metalness: 0,
        map: texture,
        transparent: true,
        alphaTest: 0.02,
    });
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.44, 0.11, 0.5),
        [side, side, label, label, side, side],
    );
    body.name = `${name}_BODY`;
    body.position.y = 0.055;
    const seamMaterial = new THREE.MeshStandardMaterial({
        name: 'MPP_RUNTIME_PACKAGE_SEAM',
        color: 0xe8eee9,
        roughness: 0.82,
        metalness: 0,
    });
    for (const z of [-0.265, 0.265]) {
        const seam = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.035, 0.03), seamMaterial);
        seam.position.set(0, 0.055, z);
        group.add(seam);
    }
    group.add(body);
    setRuntimeFlags(group);
    return group;
}

export function createRuntimeCrate(name) {
    const group = new THREE.Group();
    group.name = name;
    const blue = new THREE.MeshStandardMaterial({
        name: 'MPP_RUNTIME_COLD_CRATE_BLUE',
        color: 0x176c91,
        roughness: 0.58,
        metalness: 0.08,
    });
    const dark = new THREE.MeshStandardMaterial({
        name: 'MPP_RUNTIME_COLD_PALLET',
        color: 0x18333e,
        roughness: 0.72,
        metalness: 0.18,
    });
    const addBox = (size, position, material) => {
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
        mesh.position.fromArray(position);
        group.add(mesh);
    };
    addBox([1.12, 0.12, 0.9], [0, 0.06, 0], dark);
    addBox([1.08, 0.08, 0.86], [0, 0.16, 0], blue);
    for (const x of [-0.52, 0.52]) addBox([0.08, 0.62, 0.9], [x, 0.45, 0], blue);
    for (const z of [-0.41, 0.41]) addBox([1.04, 0.62, 0.08], [0, 0.45, z], blue);
    for (const x of [-0.31, -0.1, 0.1, 0.31]) {
        addBox([0.06, 0.48, 0.035], [x, 0.45, 0.452], dark);
        addBox([0.06, 0.48, 0.035], [x, 0.45, -0.452], dark);
    }
    setRuntimeFlags(group);
    return group;
}

export function polylineLength(points) {
    let total = 0;
    for (let index = 1; index < points.length; index += 1) total += points[index - 1].distanceTo(points[index]);
    return total;
}

export function samplePolyline(points, progress, target = new THREE.Vector3()) {
    const total = polylineLength(points);
    let remaining = clamp01(progress) * total;
    for (let index = 1; index < points.length; index += 1) {
        const from = points[index - 1];
        const to = points[index];
        const segment = from.distanceTo(to);
        if (remaining <= segment || index === points.length - 1) {
            return target.lerpVectors(from, to, segment > 0 ? remaining / segment : 1);
        }
        remaining -= segment;
    }
    return target.copy(points[points.length - 1]);
}

function pointSegmentDistanceSqXZ(px, pz, ax, az, bx, bz) {
    const dx = bx - ax;
    const dz = bz - az;
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq <= 1e-10) return (px - ax) ** 2 + (pz - az) ** 2;
    const t = clamp01(((px - ax) * dx + (pz - az) * dz) / lengthSq);
    const qx = ax + dx * t;
    const qz = az + dz * t;
    return (px - qx) ** 2 + (pz - qz) ** 2;
}

function pointTriangleDistanceSqXZ(px, pz, triangle) {
    const { ax, az, bx, bz, cx, cz } = triangle;
    const ab = (bx - ax) * (pz - az) - (bz - az) * (px - ax);
    const bc = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx);
    const ca = (ax - cx) * (pz - cz) - (az - cz) * (px - cx);
    const hasNegative = ab < -1e-8 || bc < -1e-8 || ca < -1e-8;
    const hasPositive = ab > 1e-8 || bc > 1e-8 || ca > 1e-8;
    if (!(hasNegative && hasPositive)) return 0;
    return Math.min(
        pointSegmentDistanceSqXZ(px, pz, ax, az, bx, bz),
        pointSegmentDistanceSqXZ(px, pz, bx, bz, cx, cz),
        pointSegmentDistanceSqXZ(px, pz, cx, cz, ax, az),
    );
}

function pathLength(start, path) {
    let length = 0;
    let previous = start;
    for (const entry of path) {
        length += Math.hypot(entry.x - previous.x, entry.z - previous.z);
        previous = entry;
    }
    return length;
}

export class InteriorNavigation {
    constructor(root) {
        this.root = root;
        this.triangles = [];
        this.cells = new Map();
        this.build();
    }

    cellKey(x, z) { return `${x},${z}`; }

    build() {
        this.root.updateMatrixWorld(true);
        const inverseRoot = this.root.matrixWorld.clone().invert();
        const localMatrix = new THREE.Matrix4();
        const a = new THREE.Vector3();
        const b = new THREE.Vector3();
        const c = new THREE.Vector3();
        this.root.traverse((object) => {
            if (!object.isMesh || !object.visible || object.userData.ignoreCollision) return;
            if (object.isInstancedMesh) return;
            const position = object.geometry?.getAttribute?.('position');
            if (!position) return;
            const index = object.geometry.index;
            const count = index ? index.count : position.count;
            localMatrix.multiplyMatrices(inverseRoot, object.matrixWorld);
            for (let offset = 0; offset + 2 < count; offset += 3) {
                const vertices = [a, b, c];
                for (let corner = 0; corner < 3; corner += 1) {
                    const vertex = index ? index.getX(offset + corner) : offset + corner;
                    vertices[corner].set(
                        position.getX(vertex),
                        position.getY(vertex),
                        position.getZ(vertex),
                    ).applyMatrix4(localMatrix);
                }
                const minY = Math.min(a.y, b.y, c.y);
                const maxY = Math.max(a.y, b.y, c.y);
                if (maxY <= NAV_MIN_Y || minY >= NAV_MAX_Y) continue;
                const triangle = {
                    ax: a.x, az: a.z,
                    bx: b.x, bz: b.z,
                    cx: c.x, cz: c.z,
                    minX: Math.min(a.x, b.x, c.x),
                    maxX: Math.max(a.x, b.x, c.x),
                    minZ: Math.min(a.z, b.z, c.z),
                    maxZ: Math.max(a.z, b.z, c.z),
                };
                const triangleIndex = this.triangles.push(triangle) - 1;
                const minCellX = Math.floor(triangle.minX / NAV_SPATIAL_CELL);
                const maxCellX = Math.floor(triangle.maxX / NAV_SPATIAL_CELL);
                const minCellZ = Math.floor(triangle.minZ / NAV_SPATIAL_CELL);
                const maxCellZ = Math.floor(triangle.maxZ / NAV_SPATIAL_CELL);
                for (let x = minCellX; x <= maxCellX; x += 1) {
                    for (let z = minCellZ; z <= maxCellZ; z += 1) {
                        const key = this.cellKey(x, z);
                        if (!this.cells.has(key)) this.cells.set(key, []);
                        this.cells.get(key).push(triangleIndex);
                    }
                }
            }
        });
    }

    candidates(minX, minZ, maxX, maxZ) {
        const result = new Set();
        for (let x = Math.floor(minX / NAV_SPATIAL_CELL); x <= Math.floor(maxX / NAV_SPATIAL_CELL); x += 1) {
            for (let z = Math.floor(minZ / NAV_SPATIAL_CELL); z <= Math.floor(maxZ / NAV_SPATIAL_CELL); z += 1) {
                for (const index of this.cells.get(this.cellKey(x, z)) ?? []) result.add(index);
            }
        }
        return result;
    }

    isPointClear(position, radius) {
        const radiusSq = radius * radius;
        for (const index of this.candidates(
            position.x - radius,
            position.z - radius,
            position.x + radius,
            position.z + radius,
        )) {
            const triangle = this.triangles[index];
            if (
                triangle.maxX < position.x - radius || triangle.minX > position.x + radius
                || triangle.maxZ < position.z - radius || triangle.minZ > position.z + radius
            ) continue;
            if (pointTriangleDistanceSqXZ(position.x, position.z, triangle) < radiusSq) return false;
        }
        return true;
    }

    isSegmentClear(start, end, radius) {
        const distance = Math.hypot(end.x - start.x, end.z - start.z);
        const sampleDistance = Math.max(0.16, Math.min(NAV_GRID_STEP * 0.45, radius * 0.45));
        const samples = Math.max(1, Math.ceil(distance / sampleDistance));
        for (let index = 0; index <= samples; index += 1) {
            const t = index / samples;
            _target.set(
                THREE.MathUtils.lerp(start.x, end.x, t),
                FLOOR_Y,
                THREE.MathUtils.lerp(start.z, end.z, t),
            );
            if (!this.isPointClear(_target, radius)) return false;
        }
        return true;
    }

    nearestClear(preferred, radius, searchRadius = 3.2) {
        if (this.isPointClear(preferred, radius)) return preferred.clone();
        let best = null;
        let bestDistance = Infinity;
        for (let ring = 0.25; ring <= searchRadius; ring += 0.25) {
            for (let index = 0; index < 24; index += 1) {
                const angle = index / 24 * Math.PI * 2;
                const candidate = point(
                    preferred.x + Math.cos(angle) * ring,
                    preferred.z + Math.sin(angle) * ring,
                    preferred.y,
                );
                if (!this.isPointClear(candidate, radius)) continue;
                const distance = candidate.distanceToSquared(preferred);
                if (distance < bestDistance) {
                    best = candidate;
                    bestDistance = distance;
                }
            }
            if (best) return best;
        }
        return preferred.clone();
    }

    plan(start, requestedTarget, radius, blockers = []) {
        const isDynamicallyClear = (position) => blockers.every((blocker) => (
            Math.hypot(position.x - blocker.x, position.z - blocker.z)
            >= radius + blocker.radius
        ));
        const isClear = (position) => this.isPointClear(position, radius) && isDynamicallyClear(position);
        const isSegmentNavigable = (from, to) => (
            this.isSegmentClear(from, to, radius)
            && blockers.every((blocker) => pointSegmentDistanceSqXZ(
                blocker.x,
                blocker.z,
                from.x,
                from.z,
                to.x,
                to.z,
            ) >= (radius + blocker.radius) ** 2)
        );
        const nearestNavigable = (preferred, searchRadius = 3.2) => {
            if (isClear(preferred)) return preferred.clone();
            for (let ring = 0.25; ring <= searchRadius; ring += 0.25) {
                for (let index = 0; index < 24; index += 1) {
                    const angle = index / 24 * Math.PI * 2;
                    const candidate = point(
                        preferred.x + Math.cos(angle) * ring,
                        preferred.z + Math.sin(angle) * ring,
                        preferred.y,
                    );
                    if (isClear(candidate)) return candidate;
                }
            }
            return this.nearestClear(preferred, radius);
        };
        const target = nearestNavigable(requestedTarget);
        if (!this.triangles.length && !blockers.length) return [target];
        if (isSegmentNavigable(start, target)) return [target];

        // The reception counter and lab partition require a wider search than
        // the direct start/target bounds; otherwise valid routes around their
        // far ends are incorrectly reported as disconnected.
        const margin = 32;
        const minGridX = Math.floor((Math.min(start.x, target.x) - margin) / NAV_GRID_STEP);
        const maxGridX = Math.ceil((Math.max(start.x, target.x) + margin) / NAV_GRID_STEP);
        const minGridZ = Math.floor((Math.min(start.z, target.z) - margin) / NAV_GRID_STEP);
        const maxGridZ = Math.ceil((Math.max(start.z, target.z) + margin) / NAV_GRID_STEP);
        const key = (x, z) => `${x},${z}`;
        const positionFor = (x, z) => point(x * NAV_GRID_STEP, z * NAV_GRID_STEP);
        const pointCache = new Map();
        const isGridClear = (x, z) => {
            const id = key(x, z);
            if (!pointCache.has(id)) pointCache.set(id, isClear(positionFor(x, z)));
            return pointCache.get(id);
        };
        const nearestGrid = (position) => {
            const baseX = Math.round(position.x / NAV_GRID_STEP);
            const baseZ = Math.round(position.z / NAV_GRID_STEP);
            const candidates = [];
            for (let ring = 0; ring <= 7; ring += 1) {
                for (let x = baseX - ring; x <= baseX + ring; x += 1) {
                    for (let z = baseZ - ring; z <= baseZ + ring; z += 1) {
                        if (Math.max(Math.abs(x - baseX), Math.abs(z - baseZ)) !== ring) continue;
                        if (x < minGridX || x > maxGridX || z < minGridZ || z > maxGridZ) continue;
                        const candidate = positionFor(x, z);
                        if (!isGridClear(x, z) || !isSegmentNavigable(position, candidate)) continue;
                        candidates.push({ x, z, distance: candidate.distanceToSquared(position) });
                    }
                }
                if (candidates.length) break;
            }
            candidates.sort((left, right) => left.distance - right.distance);
            return candidates[0] ?? null;
        };
        const source = nearestGrid(start);
        const destination = nearestGrid(target);
        if (!source || !destination) return [];

        const open = [];
        const pushOpen = (entry) => {
            open.push(entry);
            let child = open.length - 1;
            while (child > 0) {
                const parent = Math.floor((child - 1) / 2);
                if (open[parent].score <= open[child].score) break;
                [open[parent], open[child]] = [open[child], open[parent]];
                child = parent;
            }
        };
        const popOpen = () => {
            const first = open[0];
            const last = open.pop();
            if (open.length && last) {
                open[0] = last;
                let parent = 0;
                while (true) {
                    const left = parent * 2 + 1;
                    const right = left + 1;
                    let child = parent;
                    if (left < open.length && open[left].score < open[child].score) child = left;
                    if (right < open.length && open[right].score < open[child].score) child = right;
                    if (child === parent) break;
                    [open[parent], open[child]] = [open[child], open[parent]];
                    parent = child;
                }
            }
            return first;
        };
        const sourceKey = key(source.x, source.z);
        const destinationKey = key(destination.x, destination.z);
        const distance = new Map([[sourceKey, 0]]);
        const previous = new Map();
        const closed = new Set();
        pushOpen({ x: source.x, z: source.z, score: 0 });
        const neighbours = [-1, 0, 1].flatMap((x) => [-1, 0, 1]
            .filter((z) => x !== 0 || z !== 0)
            .map((z) => [x, z]));
        let visited = 0;
        while (open.length && visited < 50000) {
            const current = popOpen();
            const currentKey = key(current.x, current.z);
            if (closed.has(currentKey)) continue;
            closed.add(currentKey);
            visited += 1;
            if (currentKey === destinationKey) break;
            const currentPosition = positionFor(current.x, current.z);
            for (const [dx, dz] of neighbours) {
                const x = current.x + dx;
                const z = current.z + dz;
                if (x < minGridX || x > maxGridX || z < minGridZ || z > maxGridZ) continue;
                if (!isGridClear(x, z)) continue;
                const nextPosition = positionFor(x, z);
                if (!isSegmentNavigable(currentPosition, nextPosition)) continue;
                const nextKey = key(x, z);
                const candidate = (distance.get(currentKey) ?? Infinity) + Math.hypot(dx, dz) * NAV_GRID_STEP;
                if (candidate >= (distance.get(nextKey) ?? Infinity)) continue;
                distance.set(nextKey, candidate);
                previous.set(nextKey, currentKey);
                const heuristic = Math.hypot(destination.x - x, destination.z - z) * NAV_GRID_STEP;
                pushOpen({ x, z, score: candidate + heuristic });
            }
        }
        if (!closed.has(destinationKey)) return [];
        const gridPath = [];
        let cursor = destinationKey;
        while (cursor !== sourceKey) {
            const [x, z] = cursor.split(',').map(Number);
            gridPath.unshift(positionFor(x, z));
            cursor = previous.get(cursor);
        }
        gridPath.unshift(positionFor(source.x, source.z));
        const raw = [start.clone(), ...gridPath, target];
        const simplified = [];
        let from = 0;
        while (from < raw.length - 1) {
            let to = raw.length - 1;
            while (to > from + 1 && !isSegmentNavigable(raw[from], raw[to])) to -= 1;
            simplified.push(raw[to]);
            from = to;
        }
        return simplified;
    }
}

export class MPPWorkflowHUD {
    constructor() {
        this.element = document.createElement('div');
        this.element.id = 'mpp-workflow-hud';
        this.element.style.cssText = [
            'position:fixed', 'left:50%', 'top:max(18px, env(safe-area-inset-top))',
            'transform:translateX(-50%)', 'z-index:121', 'min-width:min(420px, calc(100vw - 32px))',
            'max-width:min(680px, calc(100vw - 32px))', 'padding:12px 18px',
            'border:1px solid rgba(76,187,224,.55)', 'border-radius:12px',
            'background:linear-gradient(135deg,rgba(10,28,39,.94),rgba(24,70,82,.91))',
            'box-shadow:0 10px 30px rgba(0,0,0,.32)', 'font-family:Inter,system-ui,sans-serif',
            'color:#f7fffd', 'pointer-events:none', 'opacity:0', 'transition:opacity .22s ease',
        ].join(';');
        this.element.innerHTML = '<div data-title style="font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#7cddf3"></div><div data-detail style="font-size:13px;line-height:1.35;margin-top:3px;color:#e4f4f7"></div>';
        document.body.appendChild(this.element);
        this.title = this.element.querySelector('[data-title]');
        this.detail = this.element.querySelector('[data-detail]');
    }

    show(title, detail = '') {
        this.title.textContent = title;
        this.detail.textContent = detail;
        this.detail.style.display = detail ? 'block' : 'none';
        this.element.style.opacity = '1';
    }

    hide() { this.element.style.opacity = '0'; }
    dispose() { this.element.remove(); }
}

class MPPActor {
    constructor(director, id, { profile = 'technician', position = new THREE.Vector3(), radius = 0.38, palette = {} } = {}) {
        this.director = director;
        this.id = id;
        this.radius = radius;
        this.character = director.characterFactory({
            name: `${director.actorNamePrefix}_${id}`,
            profile,
            palette,
            features: true,
        });
        this.root = this.character.group;
        this.root.position.copy(position);
        this.director.group.add(this.root);
        this.active = true;
        this.moving = false;
        this.carrying = false;
        this.carryRadius = 0;
        this.action = 'Idle';
        this.animation = null;
    }

    get navigationRadius() { return this.radius + this.carryRadius; }
    get occupiedRadius() { return this.radius + (this.carrying ? this.carryRadius : 0); }

    setActive(value) {
        this.active = Boolean(value);
        this.root.visible = this.active;
    }

    reset(position, rotationY = 0) {
        this.root.position.copy(position);
        this.root.rotation.set(0, rotationY, 0);
        this.moving = false;
        this.carrying = false;
        this.carryRadius = 0;
        this.action = 'Idle';
        this.setActive(true);
    }

    faceInstant(target) {
        this.root.rotation.y = Math.atan2(
            target.x - this.root.position.x,
            target.z - this.root.position.z,
        );
    }

    faceTowards(target, delta) {
        const heading = navigationHeading(target, this.navigationHeading ?? Math.atan2(target.x - this.root.position.x, target.z - this.root.position.z));
        this.root.rotation.y = dampAngle(this.root.rotation.y, heading, 8, delta);
    }

    moveTowards(target, speed, delta) {
        const dx = target.x - this.root.position.x;
        const dz = target.z - this.root.position.z;
        const distance = Math.hypot(dx, dz);
        // if (distance <= 0.08) {
        //     this.root.position.copy(target);
        //     this.moving = false;
        //     return true;
        // }


        const arrivalTolerance = 0.35;

        if (distance <= arrivalTolerance) {
            this.root.position.copy(target);
            this.moving = false;
            return true;
        }

        this.faceTowards(target, delta);
        const step = Math.min(distance, speed * delta);
        _start.copy(this.root.position);
        _end.set(
            this.root.position.x + dx / distance * step,
            target.y,
            this.root.position.z + dz / distance * step,
        );
        this.director.moveActorSafely(this, _start, _end);
        this.root.position.copy(_end);
        this.moving = Math.hypot(_end.x - _start.x, _end.z - _start.z) > 1e-4;
        return Math.hypot(target.x - this.root.position.x, target.z - this.root.position.z) <= arrivalTolerance;
    }

    update(delta) {
        if (!this.active) return;
        const desired = this.moving
            ? (this.carrying ? 'CarryWalk' : 'Walk')
            : (this.carrying && this.action === 'Idle' ? 'CarryIdle' : this.action);
        if (desired !== this.animation) {
            this.animation = desired;
            this.character.setAnimation(desired);
        }
        this.character.update(delta);
    }

    dispose() { this.character.dispose(); }
}

export class MPPSequence {
    constructor(director, actor, stages, onComplete = null) {
        this.director = director;
        this.actor = actor;
        this.stages = stages;
        registerNavigationSequence(this);
        this.onComplete = onComplete;
        this.index = -1;
        this.stage = null;
        this.data = {};
        this.elapsed = 0;
        this.complete = false;
        this.advance();
    }

    advance() {
        this.stage?.onEnd?.(this.director, this.actor, this.data);
        this.index += 1;
        this.elapsed = 0;
        this.data = { waypoint: 0 };
        this.stage = this.stages[this.index] ?? null;
        if (!this.stage) {
            this.complete = true;
            this.actor.moving = false;
            this.actor.action = 'Idle';
            this.onComplete?.();
            return;
        }
        this.actor.moving = false;
        this.actor.carrying = Boolean(this.stage.carrying);
        // A pickup approach may reserve clearance for the prop before it is
        // attached, avoiding a valid empty-handed stop that becomes trapped
        // as soon as the worker's carried footprint grows.
        this.actor.carryRadius = this.stage.carryRadius ?? 0;
        this.actor.action = this.stage.pose ?? (this.actor.carrying ? 'CarryIdle' : 'Idle');
        this.stage.onStart?.(this.director, this.actor, this.data);
        if (this.stage.kind === 'move') {
            const authoredPath = this.stage.path ?? [];
            this.data.authoredPath = authoredPath;
            this.data.authoredWaypoint = 0;
            const destination = this.stage.navigateEach
                ? authoredPath[0]
                : this.stage.destination ?? authoredPath[authoredPath.length - 1];
            this.data.destination = destination ?? null;
            this.data.stalledFor = 0;
            this.data.path = (this.stage.navigate || this.stage.navigateEach) && destination
                ? this.director.planActorPath(this.actor, destination)
                : [...authoredPath];
            this.data.routeFailed = this.data.path.length === 0;
        }
        if (this.stage.label) this.director.setStatus(this.stage.label, this.stage.detail ?? '');
    }

    startNextAuthoredLeg() {
        if (!this.stage?.navigateEach) return false;
        const nextWaypoint = this.data.authoredWaypoint + 1;
        const destination = this.data.authoredPath[nextWaypoint];
        if (!destination) return false;
        this.data.authoredWaypoint = nextWaypoint;
        this.data.destination = destination;
        this.data.path = this.director.planActorPath(this.actor, destination);
        this.data.waypoint = 0;
        this.data.routeFailed = this.data.path.length === 0;
        this.data.stalledFor = 0;
        this.data.recoveryAttempts = 0;
        return true;
    }

    replanCurrentLeg() {
        if (!this.data.destination) return;
        this.data.path = this.director.planActorPath(this.actor, this.data.destination);
        this.data.waypoint = 0;
        this.data.routeFailed = this.data.path.length === 0;
        this.data.stalledFor = 0;
    }

    // Step a short distance back the way the actor came, onto verified
    // clear ground, before handing off to replanCurrentLeg(). A plain
    // replan alone only helps when the blockage was never physical — a
    // moving obstacle that has since cleared, or a target that only needed
    // re-snapping. An actor genuinely wedged against static geometry (or
    // squeezed against another actor with nowhere to slide) keeps computing
    // the same static route from the same spot and stays stuck; backing off
    // first gives it room the route planner can actually use.
    retreatFromBlockage() {
        const nav = this.director.navigation;
        const actor = this.actor;
        const away = this.data.path[this.data.waypoint] ?? this.data.destination;
        if (!nav || !away) return;
        const dx = actor.root.position.x - away.x;
        const dz = actor.root.position.z - away.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 1e-3) return;
        const step = 1.2;
        _retreat.set(
            actor.root.position.x + (dx / distance) * step,
            actor.root.position.y,
            actor.root.position.z + (dz / distance) * step,
        );
        const radius = actor.navigationRadius + NAV_MARGIN;
        const clear = nav.nearestClear(_retreat, radius, 2.5);
        if (nav.isSegmentClear(actor.root.position, clear, actor.navigationRadius + 0.02)) {
            actor.root.position.copy(clear);
        }
    }

    // A stall that survives one fresh plan is no longer a dynamic hiccup —
    // the actor is physically stuck. Escalate to a retreat before trying
    // again, and keep escalating (never giving up) for as long as the leg
    // remains blocked; recoveryAttempts only resets once real movement
    // resumes, so a long-lived obstruction gets backed away from repeatedly
    // rather than retried forever from the same wedged spot.
    recoverFromStall() {
        this.data.recoveryAttempts = (this.data.recoveryAttempts ?? 0) + 1;
        if (this.data.recoveryAttempts > 1) this.retreatFromBlockage();
        this.replanCurrentLeg();
    }

    update(delta) {
        if (this.complete || !this.stage) return;
        if (this.stage.faceTarget) this.actor.faceTowards(this.stage.faceTarget, delta);
        if (this.stage.kind === 'condition') {
            this.stage.onUpdate?.(this.director, this.actor, 0, this.data);
            if (this.stage.test(this.director, this.actor)) this.advance();
            return;
        }
        if (this.stage.kind === 'move') {
            const target = this.data.path[this.data.waypoint];

            if (!target) {
                this.actor.moving = false;

                // A failed route is NOT an arrival.
                // Keep the stage alive and periodically try to find a route again.
                if (this.data.routeFailed) {
                    if (
                        (this.stage.navigate || this.stage.navigateEach) &&
                        this.stage.replanOnStall !== false
                    ) {
                        this.data.stalledFor += delta;

                        if (this.data.stalledFor >= 0.5) {
                            this.recoverFromStall();
                        }
                    }

                    return;
                }

                // Only move to the next authored leg when the current
                // destination was actually reached.
                if (!this.startNextAuthoredLeg()) {
                    this.advance();
                }

                return;
            }

            if (this.actor.moveTowards(
                target,
                (this.stage.speed ?? 1.2) * this.director.movementSpeedMultiplier,
                delta,
            )) {
                this.data.stalledFor = 0;
                this.data.recoveryAttempts = 0;
                this.data.waypoint += 1;

                if (
                    this.data.waypoint >= this.data.path.length &&
                    !this.startNextAuthoredLeg()
                ) {
                    this.advance();
                }
            } else if (
                (this.stage.navigate || this.stage.navigateEach) &&
                this.stage.replanOnStall !== false
            ) {
                // Only count time toward a replan while the actor is truly
                // wedged (zero physical movement this frame). Using raw
                // delta here mistook ordinary multi-frame travel on a long
                // leg for a stall — under time-accelerated updates in
                // particular, a single frame's delta can itself exceed the
                // 0.5s threshold, forcing a mid-leg replan from whatever
                // real-time position the actor happened to occupy that
                // frame. A route already under way should only be
                // abandoned when it has actually stopped progressing.
                if (this.actor.moving) {
                    this.data.stalledFor = 0;
                    this.data.recoveryAttempts = 0;
                } else {
                    this.data.stalledFor += delta;
                }

                if (this.data.stalledFor >= 0.5) {
                    this.recoverFromStall();
                }
            }

            return;
        }
        this.actor.moving = false;
        this.elapsed += delta;
        const progress = clamp01(this.elapsed / Math.max(0.001, this.stage.duration ?? 0.001));
        this.stage.onUpdate?.(this.director, this.actor, progress, this.data);
        if (progress >= 1) this.advance();
    }
}

export class MPPBaseDirector {
    constructor({
        root,
        hud = new MPPWorkflowHUD(),
        timeScale = 1,
        movementSpeedMultiplier = 1.45,
        groupName,
        actorNamePrefix = 'MPP_RUNTIME',
        characterFactory = (options) => new RiggedCharacter(options),
    }) {
        this.root = root;
        this.hud = hud;
        this.timeScale = timeScale;
        this.movementSpeedMultiplier = Math.max(0.1, Number(movementSpeedMultiplier) || 1.45);
        this.actorNamePrefix = actorNamePrefix;
        if (actorNamePrefix === 'MPP_RUNTIME' && groupName?.includes('INTERIOR')) registerNavigationPoints(this, INTERIOR);
        this.characterFactory = characterFactory;
        this.group = new THREE.Group();
        this.group.name = groupName;
        this.group.userData.ignoreEditorSelection = true;
        this.root.add(this.group);
        this.actors = new Map();
        this.props = {};
        this.sequences = new Set();
        this.navigation = null;
        this.routeHistory = [];
        this.minimumActorClearance = Infinity;
        this.minimumActorClearancePair = null;
        this.minimumPlayerClearance = Infinity;
        this.playerBlocker = null;
        this.ready = false;
        this.disposed = false;
        this.status = { title: 'MILK PROCESSING PLANT', detail: 'Preparing process workflow…' };
    }

    createActor(id, options) {
        const resolvedOptions = { ...options };
        if (this.navigation && options?.position) {
            resolvedOptions.position = this.navigation.nearestClear(
                options.position,
                (options.radius ?? 0.38) + NAV_MARGIN,
            );
        }
        const actor = new MPPActor(this, id, resolvedOptions);
        this.actors.set(id, actor);
        return actor;
    }

    resetActor(actor, preferredPosition, faceTarget = null) {
        const position = this.navigation
            ? this.navigation.nearestClear(
                preferredPosition,
                actor.radius + NAV_MARGIN,
            )
            : preferredPosition;
        actor.reset(position);
        if (faceTarget) actor.faceInstant(faceTarget);
        return position;
    }

    addProp(id, prop) {
        this.group.add(prop);
        this.props[id] = prop;
        return prop;
    }

    authoredPoint(name, fallback, offset = null) {
        const object = this.root.getObjectByName(name);
        if (!object) return fallback.clone();
        object.getWorldPosition(_world);
        const position = this.root.worldToLocal(_world.clone());
        position.y = FLOOR_Y;
        if (offset) position.add(offset);
        return position;
    }

    setPlayerPosition(worldPosition) {
        if (!worldPosition?.isVector3) {
            this.playerBlocker = null;
            return;
        }
        const local = this.root.worldToLocal(worldPosition.clone());
        this.playerBlocker = {
            id: 'mpp-player',
            x: local.x,
            z: local.z,
            radius: PLAYER_RADIUS,
            enabled: true,
        };
    }

    localObstacles() {
        // NPCs pass through each other and through the player — only
        // static geometry (walls, racks, equipment) still blocks movement,
        // via the navigation-mesh segment checks in moveActorSafely/plan().
        return [];
    }

    planningObstacles(actor) {
        return this.localObstacles(actor);
    }

    attach(actor, prop, position = new THREE.Vector3(0, 1.05, 0.38)) {
        actor.root.add(prop);
        prop.position.copy(position);
        prop.rotation.set(0, 0, 0);
        prop.visible = true;
        actor.carrying = true;
    }

    detach(prop, position, rotationY = 0) {
        this.group.attach(prop);
        prop.position.copy(position);
        prop.rotation.set(0, rotationY, 0);
        prop.visible = true;
    }

    setStatus(title, detail = '') {
        this.status = { title, detail };
        this.hud.show(title, detail);
    }

    setTimeScale(value) {
        this.timeScale = THREE.MathUtils.clamp(Number(value) || 1, 0.1, 60);
        return this.timeScale;
    }

    planActorPath(actor, destination) {
        const start = actor.root.position.clone();
        const blockers = this.planningObstacles(actor);
        const path = this.navigation
            ? this.navigation.plan(start, destination, actor.navigationRadius + NAV_MARGIN, blockers)
            : [destination.clone()];
        const directDistance = Math.hypot(destination.x - start.x, destination.z - start.z);
        const plannedDistance = pathLength(start, path);
        this.routeHistory.push({
            actorId: actor.id,
            start: start.toArray(),
            destination: destination.toArray(),
            points: path.map((entry) => entry.toArray()),
            directDistance: Number(directDistance.toFixed(3)),
            plannedDistance: Number(plannedDistance.toFixed(3)),
        });
        if (this.routeHistory.length > 512) this.routeHistory.shift();
        if (!path.length) {
            console.warn(`[mpp-workflow] no collision-free route for ${actor.id}`, destination.toArray());
        }
        return path;
    }

    moveActorSafely(actor, previous, proposed) {
        // Only static geometry blocks a step now — actors and the player
        // pass freely through one another.
        if (
            this.navigation
            && !this.navigation.isSegmentClear(previous, proposed, actor.navigationRadius + 0.02)
        ) {
            proposed.copy(previous);
            return false;
        }
        return true;
    }

    updateMinimumActorClearance() {
        const active = [...this.actors.values()].filter((actor) => actor.active);
        for (let left = 0; left < active.length; left += 1) {
            for (let right = left + 1; right < active.length; right += 1) {
                const a = active[left];
                const b = active[right];
                const clearance = Math.hypot(
                    a.root.position.x - b.root.position.x,
                    a.root.position.z - b.root.position.z,
                ) - a.occupiedRadius - b.occupiedRadius;
                if (clearance < this.minimumActorClearance) {
                    this.minimumActorClearance = clearance;
                    this.minimumActorClearancePair = {
                        actors: [a.id, b.id],
                        positions: [a.root.position.toArray(), b.root.position.toArray()],
                    };
                }
            }
            if (this.playerBlocker?.enabled) {
                const actor = active[left];
                const clearance = Math.hypot(
                    actor.root.position.x - this.playerBlocker.x,
                    actor.root.position.z - this.playerBlocker.z,
                ) - actor.navigationRadius - this.playerBlocker.radius;
                this.minimumPlayerClearance = Math.min(this.minimumPlayerClearance, clearance);
            }
        }
    }

    resolveActorOverlaps() {}

    updateRuntime(delta) {
        for (const sequence of [...this.sequences]) {
            sequence.update(delta);
            if (sequence.complete) this.sequences.delete(sequence);
        }
        this.resolveActorOverlaps();
        for (const actor of this.actors.values()) actor.update(delta);
        this.updateMinimumActorClearance();
    }

    resolvePlayerCollision() {
        // The player passes freely through NPCs; only static geometry
        // (handled by the world/interior collider elsewhere) still blocks it.
        return false;
    }

    actorDebug() {
        return Object.fromEntries([...this.actors].map(([id, actor]) => [id, {
            active: actor.active,
            position: actor.root.position.toArray().map((value) => Number(value.toFixed(3))),
            animation: actor.animation,
            moving: actor.moving,
            carrying: actor.carrying,
            navigationRadius: Number(actor.navigationRadius.toFixed(3)),
        }]));
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.sequences.clear();
        for (const actor of this.actors.values()) actor.dispose();
        this.actors.clear();
        disposeObject(this.group);
        this.hud.dispose();
        this.group.removeFromParent();
    }
}

export class MPPExteriorWorkflowDirector extends MPPBaseDirector {
    constructor({
        getMccDispatchState = null,
        getMccDispatchVehicle = null,
        getAuthoredVehicleRoot = null,
        onSampleCollected = null,
        autoStart = false,
        ...options
    }) {
        super({ ...options, groupName: 'MPP_EXTERIOR_WORKFLOW_RUNTIME' });
        this.getMccDispatchState = getMccDispatchState;
        this.getMccDispatchVehicle = getMccDispatchVehicle;
        this.getAuthoredVehicleRoot = getAuthoredVehicleRoot;
        this.onSampleCollected = onSampleCollected;
        this.autoStart = Boolean(autoStart);
        this.dispatchVehicle = null;
        this.authoredVehicleRoot = null;
        this.authoredTankers = [];
        this.installed = false;
        this.installing = false;
        this.started = false;
        this.sampleCollected = false;
        this.gatePosition = null;
        this.sampleTechPathLocal = null;
        this.parkingRoute = [];
        this.parkingRouteIndex = 0;
        this.parkingSpeed = 0;
        this.parking = false;
        // Which actor the "look here next" arrow/cone should track — see
        // setFocus()/resolveFocusTarget() (same mechanism as the interior
        // directors' focus system).
        this.focusState = null;
        this.marker = new ActionAreaMarker({
            root: this.root,
            name: 'MPP_TANKER_TRIGGER_MARKER_RUNTIME',
            worldPosition: MPP_TANKER_TRIGGER_WORLD,
            radius: 3,
            dwellSeconds: 1,
            color: 0x55e7ce,
        });
        this.hud.hide();
    }

    async install() {
        if (this.installed || this.installing) return this.installed;
        this.installing = true;
        const gate = this.root.getObjectByName(MPP_GATE);
        if (!gate) {
            this.installing = false;
            return false;
        }
        gate.getWorldPosition(_world);
        this.gatePosition = this.root.worldToLocal(_world.clone());
        const actor = this.createActor('outsideLabTechnician', {
            profile: 'technician',
            position: this.gatePosition,
        });
        actor.setActive(false);
        this.addProp('dispatchSample', createSampleVial());
        this.props.dispatchSample.visible = false;
        await actor.character.whenReady();
        if (this.disposed) return false;
        this.installed = true;
        this.installing = false;
        this.ready = true;
        return true;
    }

    resolveDispatchVehicle() {
        if (this.dispatchVehicle?.parent) return this.dispatchVehicle;
        const vehicle = this.getMccDispatchVehicle?.() ?? null;
        this.dispatchVehicle = vehicle?.parent ? vehicle : null;
        return this.dispatchVehicle;
    }

    syncAuthoredTankers() {
        const vehicleRoot = this.getAuthoredVehicleRoot?.() ?? null;
        if (vehicleRoot === this.authoredVehicleRoot) return;
        this.authoredVehicleRoot = vehicleRoot;
        this.authoredTankers.length = 0;
        if (!vehicleRoot) return;
        vehicleRoot.traverse((object) => {
            if (object.name === MCC_DISPATCH_VEHICLE_SOURCE_NAME) {
                object.visible = false;
                object.userData.replacedByJourneyDispatch = true;
                this.authoredTankers.push(object);
            }
        });
    }

    startSampling(vehicle = this.resolveDispatchVehicle()) {
        if (this.started || !vehicle?.parent || !this.ready) return false;
        this.dispatchVehicle = vehicle;
        this.started = true;
        // MCCDispatchDirector now owns the complete trip, including the curved
        // gate turn and final parking bay. Reaching this observation marker
        // starts unloading/testing immediately; it never moves the tanker.
        this.parking = false;
        this.parkingRoute = [];
        this.parkingRouteIndex = 0;
        vehicle.userData.mppParkingBay = 'screenshot-reference-wall-bay';
        this.setStatus(
            'Milk RECEIVING STARTED',
            'The parked temperature-controlled tanker is ready for intake sampling.',
        );
        const samplingStarted = this.startTechnicianSampling(vehicle);
        if (!samplingStarted) this.started = false;
        return samplingStarted;
    }

    startTechnicianSampling(vehicle) {
        if (!vehicle?.parent || !this.ready) return false;
        // Smoothed once and cached — the path itself doesn't depend on the
        // tanker's exact live position, only that it has arrived (checked
        // above via `vehicle`).
        if (!this.sampleTechPathLocal) {
            this.sampleTechPathLocal = sampleCurvedVehicleConnector(
                MPP_SAMPLE_TECH_PATH_WORLD.map((point) => this.root.worldToLocal(point.clone())),
            );
        }
        const path = this.sampleTechPathLocal;
        const actor = this.actors.get('outsideLabTechnician');
        const vial = this.props.dispatchSample;
        const initialHeading = Math.atan2(path[1].x - path[0].x, path[1].z - path[0].z);
        actor.reset(path[0], initialHeading);
        this.setFocus('outsideLabTechnician');
        const outbound = path.slice(1);
        const inbound = path.slice(0, -1).reverse();
        const sequence = new MPPSequence(this, actor, [
            {
                kind: 'move', path: outbound, speed: 1.45,
                label: 'MPP RECEIVING • SAMPLE COLLECTION',
                detail: 'A lab technician is approaching the arrived MCC tanker to draw the intake sample.',
            },
            {
                kind: 'wait', duration: 2, pose: 'Work', faceTarget: path.at(-1),
                onEnd: () => this.attach(actor, vial, new THREE.Vector3(0.24, 1.025, 0.3)),
            },
            {
                // Traces the same path straight back to the start.
                kind: 'move', path: inbound, speed: 1.35, carrying: true,
                label: 'MPP SAMPLE SEALED',
                detail: 'The technician is carrying the sealed tanker sample back toward the processing plant.',
            },
        ], () => {
            actor.setActive(false);
            this.sampleCollected = true;
            this.setFocus(null);
            this.onSampleCollected?.();
            this.setStatus('ENTER THE Plant', 'The intake sample is ready. Enter through the gate to follow laboratory approval.');
        });
        this.sequences.add(sequence);
        return true;
    }

    setFocus(state) {
        this.focusState = state;
    }

    resolveFocusTarget(target = new THREE.Vector3()) {
        if (!this.focusState) return null;
        const actor = this.actors.get(this.focusState);
        if (!actor?.root) return null;
        return actor.root.getWorldPosition(target);
    }

    moveParkingVehicle(vehicle, target, delta) {
        const dx = target.x - vehicle.position.x;
        const dz = target.z - vehicle.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance <= 0.28) return true;
        const heading = Math.atan2(dx, dz);
        vehicle.rotation.y = dampAngle(vehicle.rotation.y, heading, 4.8, delta);
        this.parkingSpeed += (3.5 - this.parkingSpeed) * (1 - Math.exp(-1.8 * delta));
        const step = Math.min(distance, this.parkingSpeed * delta);
        vehicle.position.x += dx / distance * step;
        vehicle.position.y += (target.y - vehicle.position.y) * Math.min(1, delta * 4);
        vehicle.position.z += dz / distance * step;
        return distance <= step + 0.28;
    }

    updateParking(delta, vehicle) {
        const target = this.parkingRoute[this.parkingRouteIndex];
        if (!target) {
            this.parking = false;
            this.parkingSpeed = 0;
            this.startTechnicianSampling(vehicle);
            return;
        }
        if (this.moveParkingVehicle(vehicle, target, delta)) {
            vehicle.position.copy(target);
            this.parkingRouteIndex += 1;
        }
    }

    getObservationTarget(target = new THREE.Vector3()) {
        if (
            this.started
            || !this.ready
            || this.getMccDispatchState?.()?.state !== 'arrived'
            || !this.resolveDispatchVehicle()?.parent
        ) return null;
        return this.marker.getWorldPosition(target);
    }

    update(delta, playerPosition) {
        if (this.disposed) return;
        const frameDelta = Math.min(Math.max(delta, 0), 0.1);
        const dt = frameDelta * this.timeScale;
        if (!this.installed) {
            void this.install();
            return;
        }
        this.syncAuthoredTankers();
        const vehicle = this.resolveDispatchVehicle();
        const readyForTrigger = Boolean(
            !this.started
            && vehicle?.parent
            && this.getMccDispatchState?.()?.state === 'arrived',
        );
        this.marker.update(frameDelta, playerPosition, readyForTrigger);
        if (this.autoStart && !this.started && this.getMccDispatchState?.()?.state === 'arrived') {
            if (vehicle) {
                vehicle.getWorldPosition(_world);
                if (_world.distanceTo(playerPosition) <= EXTERIOR_START_DISTANCE) this.startSampling(vehicle);
                else this.setStatus('Milk INTAKE READY', 'Approach the arrived milk tanker to begin sampling.');
            }
        }
        this.updateRuntime(dt);
    }

    getDebugState() {
        return {
            mode: 'exterior-sampling',
            ready: this.ready,
            installed: this.installed,
            started: this.started,
            sampleCollected: this.sampleCollected,
            focusState: this.focusState,
            parking: this.parking,
            parkingRoutePointCount: this.parkingRoute.length,
            parkingRouteIndex: this.parkingRouteIndex,
            parkingBay: MPP_TANKER_PARK_WORLD.toArray(),
            dispatchVehicleCached: Boolean(this.dispatchVehicle?.parent),
            authoredTankersHidden: this.authoredTankers.length,
            marker: this.marker.getDebugState(),
            status: { ...this.status },
            actors: this.actorDebug(),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.marker.dispose();
        super.dispose();
    }
}

// Cue order matches the numbered MP3s in ASSETS.audio.mppStoryline
// (001.mp3 .. 020.mp3), generated from "MPP Milk Voices.md".
export const MPP_NARRATION_CAPTIONS = Object.freeze([
    'Welcome to our Milk Processing Plant, where fresh milk is tested, pasteurized, and carefully packed before reaching you',
    'Every received batch of milk is first tested for quality.',
    'A sample from received milk is sent to our laboratory for detailed testing.',
    'The lab checks the milk across multiple quality parameters, including composition, sensory characteristics, purity, and overall quality.',
    'Only milk that passes all quality checks is approved for processing.',
    'Once approved, the milk is received through our IoT-enabled system, ensuring that every step is tracked and recorded',
    'The received chilled milk is then transferred into the Raw Milk Storage Tank.',
    'Here, the milk is safely stored under controlled conditions until the next step',
    'The milk is then pasteurized to eliminate harmful microorganisms and make the milk safe for consumption.',
    'The milk then passes through the Plate Heat Exchanger, here milk is set to the right temperature for the next step',
    'The milk is then transferred to the overhead storage tanks, where it is temporarily stored before packaging.',
    'From the overhead tanks, the milk is sent to the packaging line.',
    'Here, the milk is filled and sealed into packets',
    'But the quality check does not end with packaging.',
    'The first packed milk packet is sent to the laboratory for final quality testing.',
    'The packed sample is tested for E. Coli Concentration, Chemical contamination',
    'Only after the packed milk passes the required quality checks is the batch approved for dispatch.',
    'The approved milk packets are then transferred to cold storage, where they are kept under controlled conditions.',
    'From cold storage, the finished milk is dispatched to various distribution centres.',
    'From fresh milk at the plant to packed milk ready for delivery, every stage is carefully monitored to maintain quality and safety.',
]);

// Thin MPP-flavoured wrapper: same mechanics as GPP's/MCC's narration
// players, just defaulted to the MPP caption list.
export class MPPNarrationPlayer extends NarrationPlayer {
    constructor(options = {}) {
        super({ captions: MPP_NARRATION_CAPTIONS, ...options });
    }
}

export class MPPInteriorWorkflowDirector extends MPPBaseDirector {
    constructor({
        sampleReady = false,
        onIntakeComplete = null,
        onPackagingComplete = null,
        packageTextureUrl = DEFAULT_PACKAGE_TEXTURE,
        statusIndicators = null,
        voiceBaseUrl = null,
        getVolume = () => 1,
        audioFactory = () => new Audio(),
        ...options
    }) {
        super({ ...options, groupName: 'MPP_INTERIOR_WORKFLOW_RUNTIME' });
        this.statusIndicators = statusIndicators;
        this.sampleReady = sampleReady;
        this.onIntakeComplete = onIntakeComplete;
        this.onPackagingComplete = onPackagingComplete;
        this.packageTextureUrl = packageTextureUrl.replace(/^\.\//, '/');
        this.packageTexture = null;
        this.voiceBaseUrl = voiceBaseUrl;
        this.getVolume = getVolume;
        this.audioFactory = audioFactory;
        this.narration = null;
        this.pauseReasons = new Set();
        this.labApproved = false;
        this.intakeStarted = false;
        this.pumpStarted = false;
        this.npc1Seated = false;
        this.supervisorCycleComplete = false;
        this.packagingStarted = false;
        this.packagingComplete = false;
        this.firstPackageQaComplete = false;
        this.firstPackageCourierComplete = false;
        this.firstPackHandedToLab = false;
        this.completedCrates = 0;
        this.cratesFilled = 0;
        this.packagesProduced = 0;
        this.bulkPackagingActive = false;
        this.bulkSpawned = 0;
        this.bulkSpawnTimer = 0;
        this.conveyorInFlight = [];
        this.conveyorArrivals = [];
        this.packageHandler = null;
        this.coldTransferQueue = [];
        this.coldTransferBusyWorkers = new Set();
        this.maxConcurrentPackages = 0;
        this.crates = [];
        this.pouches = [];
        this.points = {};
        this.npc7PatrolIndex = 0;
        this.rawTestingMilestone = 0;
        this.indicatorAnchors = {};
        // Which actor (or the lab-door indicator) the "look here next" arrow
        // should track — see setFocus()/resolveFocusTarget().
        this.focusState = null;
        this.coldFocusSet = false;
    }

    async init() {
        try {
            for (const name of ['MPP_CRATE_INSTANCE_SOURCE', 'MPP_POUCH_SAMPLE_01']) {
                const source = this.root.getObjectByName(name);
                if (!source) continue;
                source.visible = false;
                source.userData.ignoreCollision = true;
            }
            for (const name of [
                'MPP_RAW_RECEIVING_DOOR',
                'COLLIDER_MPP_RAW_RECEIVING_DOOR',
                'MPP_COLD_AIRLOCK_INNER_DOOR',
                'MPP_COLD_AIRLOCK_OUTER_DOOR',
                'COLLIDER_MPP_COLD_AIRLOCK_INNER_DOOR',
                'COLLIDER_MPP_COLD_AIRLOCK_OUTER_DOOR',
            ]) {
                const passage = this.root.getObjectByName(name);
                if (passage) passage.userData.ignoreCollision = true;
            }
            this.root.traverse((object) => {
                if (object.name.startsWith('DC_LOGISTICS_CHAIR_')) {
                    object.userData.ignoreCollision = true;
                }
            });
            this.navigation = new InteriorNavigation(this.root);
            this.packageTexture = await loadPackageTexture(this.packageTextureUrl);
            if (this.disposed) return false;
            this.buildRuntime();
            await Promise.all([...this.actors.values()].map((actor) => actor.character.whenReady()));
            if (this.disposed) return false;
            this.ready = true;
            this.setStatus('MILK PROCESSING READY', 'Observe raw receiving to begin laboratory approval for the arrived batch.');
            this.installColdStorageHygieneSign();
            this.installQualityIndicators();
            this.setFocus('npc3');
            this.narration = new MPPNarrationPlayer({
                baseUrl: this.voiceBaseUrl,
                hud: this.hud,
                getVolume: this.getVolume,
                audioFactory: this.audioFactory,
                canAdvance: (cueIndex) => this.canAdvanceNarration(cueIndex),
            });
            this.narration.setPaused(this.pauseReasons.size > 0);
            this.narration.start();
            return true;
        } catch (error) {
            console.error('[mpp-workflow] failed to initialize interior sequence', error);
            this.setStatus('MILK WORKFLOW UNAVAILABLE', 'The authored packaging or laboratory objects could not be prepared.');
            return false;
        }
    }

    buildRuntime() {
        this.points = {
            chair1: this.authoredPoint('DC_LOGISTICS_CHAIR_ARM_PAD_01.001', INTERIOR.receptionChair1),
            chair2: this.authoredPoint('DC_LOGISTICS_CHAIR_ARM_PAD_01.002', INTERIOR.receptionChair2),
            keyboard: this.authoredPoint('DC_LOGISTICS_COMPUTER_KEYBOARD', INTERIOR.receptionKeyboard),
            supervisorPanel: this.authoredPoint('IOT_PANEL_STATIC.003', INTERIOR.supervisorPanel),
            processChair: this.authoredPoint('DC_LOGISTICS_CHAIR_ARM_PAD_01', INTERIOR.processChair),
            // Approach the PHE through its authored control side; the vessel
            // centre itself is correctly inside solid equipment geometry.
            chillingPhe: this.authoredPoint('MPP_CHILLING_PHE_CONTROL', point(22.125, -14.75)),
            iotMain: this.authoredPoint('IOT_PANEL_STATIC', point(-4.76, -5.06)),
            iotOne: this.authoredPoint('IOT_PANEL_STATIC.001', point(43.65, -9.87)),
            iotTwo: this.authoredPoint('IOT_PANEL_STATIC.002', point(16.13, -9.73)),
            crateLoading: this.authoredPoint('MPP_CRATE_LOADING', point(0, -7.5)),
        };
        this.points.crateLoading.y = INTERIOR.crateLoading.y;
        this.points.crateDrop = point(this.points.crateLoading.x + 1.35, this.points.crateLoading.z);
        registerNavigationPoints(this, this.points, 'workstations');

        const npc1 = this.createActor('npc1IntakeCourier', {
            profile: 'delivery',
            position: INTERIOR.receivingOutside,
        });
        npc1.faceInstant(INTERIOR.receivingEntry);
        const npc2 = this.createActor('npc2ReceptionSupervisor', {
            profile: 'technician',
            position: this.points.chair1,
        });
        npc2.faceInstant(this.points.keyboard);
        npc2.action = 'Sit';
        npc2.root.position.copy(this.points.chair1);
        const npc3 = this.createActor('npc3LabAssistant', {
            profile: 'factoryStaffFemale',
            position: INTERIOR.labReceiver,
        });
        npc3.faceInstant(INTERIOR.labDoor);
        const npc4 = this.createActor('npc4FirstPackCourier', {
            profile: 'delivery',
            position: NPC4_LAB_COURIER_HOME,
        });
        npc4.faceInstant(this.points.iotTwo);
        const npc5 = this.createActor('npc5PackagingWorker', {
            profile: 'worker',
            position: NPC5_PACKAGING_WORKER_HOME,
        });
        npc5.faceInstant(this.points.iotTwo);
        for (let index = 0; index < COLD_STORAGE_WORKER_COUNT; index += 1) {
            const coldWorker = this.createActor(`npc6ColdStorageWorker${index + 1}`, {
                profile: 'worker',
                position: INTERIOR.coldWorkerHome.clone().add(new THREE.Vector3(0, 0, index * 0.9)),
            });
            coldWorker.faceInstant(INTERIOR.coldPickup);
        }
        const npc7 = this.createActor('npc7ProcessSupervisor', {
            profile: 'supervisor',
            position: this.points.processChair,
        });
        npc7.faceInstant(INTERIOR.packagePickup);
        npc7.action = 'Sit';

        const intakeSample = this.addProp('intakeSample', createSampleVial('MPP_RUNTIME_INTAKE_SAMPLE'));
        this.attach(npc1, intakeSample, new THREE.Vector3(0.24, 1.08, 0.3));

        const packageTemplate = createTetrapack(this.packageTexture, 'MPP_RUNTIME_PACKAGE_TEMPLATE');
        const packageCount = 1 + PACKAGES_PER_CRATE * TOTAL_PACKAGING_CRATES;
        for (let index = 0; index < packageCount; index += 1) {
            const pouch = this.addProp(`pouch${index + 1}`, packageTemplate.clone(true));
            pouch.name = `MPP_RUNTIME_TETRAPACK_${String(index + 1).padStart(3, '0')}`;
            pouch.visible = false;
            this.pouches.push(pouch);
        }
        const crateTemplate = createRuntimeCrate('MPP_RUNTIME_COLD_CRATE_TEMPLATE');
        for (let index = 0; index < TOTAL_PACKAGING_CRATES; index += 1) {
            const crate = this.addProp(`filledCrate${index + 1}`, crateTemplate.clone(true));
            crate.name = `MPP_RUNTIME_FILLED_CRATE_${String(index + 1).padStart(2, '0')}`;
            crate.visible = false;
            this.crates.push(crate);
        }
    }

    startLabApproval() {
        if (!this.ready || this.disposed || this.intakeStarted) return false;
        this.intakeStarted = true;
        const actor = this.actors.get('npc1IntakeCourier');
        const sample = this.props.intakeSample;
        // NPC1 starts from its existing spawn point (INTERIOR.receivingOutside);
        // only the route it walks from there is authored below.
        const outbound = sampleCurvedVehicleConnector([INTERIOR.receivingOutside, ...NPC1_HANDOFF_PATH]);
        const inbound = sampleCurvedVehicleConnector([INTERIOR.packageHandoff, ...NPC1_RETURN_PATH]);
        const stages = [
            {
                kind: 'move', path: outbound.slice(1), speed: 1.4, carrying: true,
                label: 'MILK RAW RECEIVING',
                detail: this.sampleReady
                    ? 'RECEPTIONIST is carrying the sealed tanker sample to PACKAGING OPERATOR outside the laboratory.'
                    : 'RECEPTIONIST is taking the prepared milk sample to PACKAGING OPERATOR outside the laboratory.',
            },
            {
                kind: 'wait', duration: 1.2, pose: 'Work', carrying: true, faceTarget: INTERIOR.labReceiver,
                label: 'MILK SAMPLE HANDOVER',
                detail: 'RECEPTIONIST is handing the intake sample to PACKAGING OPERATOR for laboratory approval.',
                onEnd: () => {
                    sample.visible = false;
                    actor.carrying = false;
                    this.startIntakeLabTest();
                },
            },
            {
                kind: 'wait', duration: 1.2, pose: 'Idle', faceTarget: INTERIOR.labDoor,
                detail: 'RECEPTIONIST waits for SUPERVISOR to clear the shared laboratory doorway before returning.',
            },
            {
                kind: 'move', path: inbound.slice(1), speed: 1.5,
                label: 'RECEPTIONIST • RETURNING TO RECEPTION',
                detail: 'RECEPTIONIST is walking back to the second reception chair.',
            },
            {
                kind: 'wait', duration: 0.8, pose: 'Sit', faceTarget: this.points.keyboard,
                onStart: () => actor.root.position.copy(this.points.chair2),
            },
        ];
        this.sequences.add(new MPPSequence(this, actor, stages, () => {
            actor.action = 'Sit';
            this.npc1Seated = true;
        }));
        return true;
    }

    startIntakeLabTest() {
        const actor = this.actors.get('npc3LabAssistant');
        this.setRawTestingMilestone(0);
        this.sequences.add(new MPPSequence(this, actor, [
            {
                kind: 'wait', duration: 1, pose: 'Work', faceTarget: INTERIOR.packageHandoff,
                label: 'LAB ASSISTANT • SAMPLE RECEIVED',
                detail: 'PACKAGING OPERATOR is logging the raw-milk sample before entering the testing laboratory.',
            },
            {
                kind: 'wait', duration: 2, pose: 'Operate', faceTarget: INTERIOR.labDoor,
                label: 'LAB TESTING IN PROGRESS',
                detail: 'PACKAGING OPERATOR is inside the laboratory testing the intake sample.',
                onStart: () => {
                    actor.setActive(false);
                    this.setRawTestingMilestone(1);
                },
            },
            {
                kind: 'wait', duration: 2, pose: 'Operate',
                onStart: () => this.setRawTestingMilestone(2),
            },
            {
                kind: 'condition',
                test: () => this.npc1Seated,
                onStart: () => this.setRawTestingMilestone(3),
            },
            {
                kind: 'wait', duration: 1, pose: 'Work',
                label: 'LAB RESULT • APPROVED',
                detail: 'The tanker batch passed. SUPERVISOR can now start the raw-receiving motor.',
                onStart: () => {
                    this.resetActor(actor, INTERIOR.labReceiver, INTERIOR.packageHandoff);
                    this.labApproved = true;
                    this.showIncomingQualityResult();
                    this.setFocus('lab-door');
                },
            },
        ], () => {
            actor.action = 'Idle';
            // NPC2 only stands up once the incoming-milk result is out —
            // showIncomingQualityResult() above already ran before this
            // fires.
            this.startSupervisorMotorSequence();
        }));
    }

    startSupervisorMotorSequence() {
        const actor = this.actors.get('npc2ReceptionSupervisor');
        actor.action = 'Idle';
        this.setFocus('npc2');
        // NPC2 starts from its own chair; each leg below is one authored,
        // curve-smoothed route continuing on from where the previous leg
        // ended, so the whole four-panel tour reads as one continuous walk.
        const toEntrance = sampleCurvedVehicleConnector([this.points.chair1, ...NPC2_TO_ENTRANCE_PANEL_PATH]);
        const toPasteurizer = sampleCurvedVehicleConnector([toEntrance.at(-1), ...NPC2_TO_PASTEURIZER_PANEL_PATH]);
        const toPackaging = sampleCurvedVehicleConnector([toPasteurizer.at(-1), ...NPC2_TO_PACKAGING_PANEL_PATH]);
        const toChair = sampleCurvedVehicleConnector([toPackaging.at(-1), ...NPC2_RETURN_TO_CHAIR_PATH]);
        this.sequences.add(new MPPSequence(this, actor, [
            {
                kind: 'wait', duration: 0.6, pose: 'Idle', faceTarget: toEntrance[1],
            },
            {
                kind: 'move', path: toEntrance.slice(1), speed: 1.75,
                label: 'RAW RECEIVING AUTHORIZED',
                detail: 'SUPERVISOR is walking to the entrance-gate receiving panel.',
            },
            {
                kind: 'wait', duration: 3.7, pose: 'Operate', faceTarget: toEntrance.at(-1),
                label: 'MILK MOTOR • STARTING',
                detail: 'SUPERVISOR is pressing the IoT controls to start the approved milk-transfer motor.',
                onEnd: () => { this.pumpStarted = true; },
            },
            {
                kind: 'move', path: toPasteurizer.slice(1), speed: 1.95,
                label: 'SUPERVISOR • PASTEURIZER IOT',
                detail: 'SUPERVISOR is walking to the pasteurizer IoT panel.',
            },
            {
                kind: 'wait', duration: 3.1, pose: 'Operate', faceTarget: toPasteurizer.at(-1),
                label: 'PASTEURIZER IOT • ACTIVE',
                detail: 'SUPERVISOR is confirming pasteuriser settings on the IoT panel.',
            },
            {
                kind: 'move', path: toPackaging.slice(1), speed: 1.55,
                label: 'SUPERVISOR • PACKAGING LINE IOT',
                detail: 'SUPERVISOR is walking to the packaging line IoT panel.',
            },
            {
                kind: 'wait', duration: 4.2, pose: 'Operate', faceTarget: toPackaging.at(-1),
                label: 'PACKAGING LINE • AUTHORISED',
                detail: 'SUPERVISOR authorises the packaging line to start.',
                // The packaging line starts here, right at the panel — NPC2's
                // walk back to the chair continues afterward without
                // blocking it.
                onEnd: () => {
                    this.supervisorCycleComplete = true;
                    this.setStatus('PACKAGING LINE STARTED', 'The first finished pack will be carried to the lab for QA automatically.');
                    this.setFocus('npc4');
                    this.onIntakeComplete?.();
                },
            },
            {
                kind: 'move', path: toChair.slice(1), speed: 1.6,
                label: 'SUPERVISOR • RETURNING TO RECEPTION',
                detail: 'The supervisor is returning to the reception chair while the line runs.',
            },
            {
                kind: 'wait', duration: 0.8, pose: 'Sit', faceTarget: this.points.keyboard,
                onStart: () => actor.root.position.copy(this.points.chair1),
            },
        ], () => {
            actor.action = 'Sit';
        }));
    }

    packageConveyorStage(pouch, packageNumber, detail) {
        const path = INTERIOR.conveyorPath;
        return {
            kind: 'wait',
            duration: polylineLength(path) / CONVEYOR_SPEED,
            pose: 'Inspect',
            faceTarget: INTERIOR.packagePickup,
            label: `PACKAGING LINE • PACK ${packageNumber}/${1 + PACKAGES_PER_CRATE * TOTAL_PACKAGING_CRATES}`,
            detail,
            onStart: (director, actor, data) => {
                pouch.visible = true;
                this.group.attach(pouch);
                pouch.position.copy(path[0]);
                pouch.rotation.set(0, Math.PI / 2, 0);
                this.packagesProduced = Math.max(this.packagesProduced, packageNumber);
            },
            onUpdate: (director, actor, progress) => {
                samplePolyline(path, progress, pouch.position);
                pouch.position.y += Math.sin(progress * Math.PI * 16) * 0.008;
            },
        };
    }

    startPackaging() {
        if (this.packagingStarted || !this.supervisorCycleComplete || this.disposed) return false;
        this.packagingStarted = true;
        for (const id of ['npc1IntakeCourier', 'npc2ReceptionSupervisor']) {
            const actor = this.actors.get(id);
            actor.faceInstant(this.points.keyboard);
            actor.action = 'Operate';
        }
        this.startFirstPackageQaRun();
        return true;
    }

    startFirstPackageQaRun() {
        const actor = this.actors.get('npc4FirstPackCourier');
        const pouch = this.pouches[0];
        this.resetActor(actor, NPC4_LAB_COURIER_HOME, this.points.iotTwo);
        this.sequences.add(new MPPSequence(this, actor, [
            this.packageConveyorStage(
                pouch,
                1,
                'The first company-branded pack is moving from MPP_POUCH_PACKER_B to the inspection belt for QA.',
            ),
            {
                // Stays at his fixed station and picks the pack up right
                // there — no walk to the pickup point first.
                kind: 'wait', duration: 0.6, pose: 'Work', faceTarget: INTERIOR.packagePickup,
                label: 'FIRST PACK • PICKED UP',
                detail: 'PACKAGING EXECUTIVE picks up the first finished pack at his station.',
                onEnd: () => this.attach(actor, pouch, new THREE.Vector3(0.25, 0.92, 0.36)),
            },
            {
                kind: 'move', path: [INTERIOR.packageHandoff], navigate: true, speed: 2.4, carrying: true, carryRadius: 0.05,
                label: 'FIRST PACK • LAB QUALITY ANALYSIS',
                detail: 'PACKAGING OPERATOR is carrying the first finished pack from his station to LAB for laboratory testing.',
            },
            {
                kind: 'wait', duration: 1.1, pose: 'Work', carrying: true, faceTarget: INTERIOR.labReceiver,
                label: 'FIRST PACK HANDED TO PACKAGING OPERATOR',
                detail: 'PACKAGING OPERATOR receives the one-time finished-package sample and enters the laboratory.',
                onEnd: () => {
                    pouch.visible = false;
                    actor.carrying = false;
                    this.firstPackHandedToLab = true;
                    this.startPackagedSampleTest();
                },
            },
            { kind: 'move', path: [NPC4_LAB_COURIER_HOME], navigate: true, speed: 2.7 },
        ], () => {
            actor.action = 'Idle';
            this.firstPackageCourierComplete = true;
            this.startNpc7Patrol();
            this.maybeStartBulkPackaging();
        }));
    }

    startPackagedSampleTest() {
        const actor = this.actors.get('npc3LabAssistant');
        this.resetActor(actor, INTERIOR.labReceiver, INTERIOR.packageHandoff);
        this.sequences.add(new MPPSequence(this, actor, [
            {
                kind: 'wait', duration: 1.2, pose: 'Work', faceTarget: INTERIOR.packageHandoff,
                label: 'FINISHED-PACK QUALITY ANALYSIS • SAMPLE LOGGED',
                detail: 'PACKAGING OPERATOR is recording the first finished pack before laboratory testing.',
            },
            {
                kind: 'wait', duration: 1.8, pose: 'Operate', faceTarget: INTERIOR.labDoor,
                label: 'FINISHED-PACK LAB TESTING',
                detail: 'PACKAGING OPERATOR is inside the lab checking the first sealed production pack.',
                onStart: () => {
                    actor.setActive(false);
                    this.showPackedQualityTesting();
                },
            },
        ], () => {
            this.resetActor(actor, INTERIOR.labReceiver, INTERIOR.packageHandoff);
            actor.action = 'Idle';
            this.firstPackageQaComplete = true;
            this.showPackedQualityResult();
            this.maybeStartBulkPackaging();
        }));
    }

    cratePackageSlot(index) {
        return new THREE.Vector3(
            (index % 2) * 0.48 - 0.24,
            0.24 + Math.floor(index / 4) * 0.14,
            (Math.floor(index / 2) % 2) * 0.46 - 0.23,
        );
    }

    placePackageInCrate(actor, pouch, crate, slotIndex) {
        crate.add(pouch);
        pouch.position.copy(this.cratePackageSlot(slotIndex));
        pouch.rotation.set(0, (slotIndex % 2) * Math.PI, 0);
        pouch.visible = true;
        actor.carrying = false;
        actor.carryRadius = 0;
    }

    maybeStartBulkPackaging() {
        if (
            this.bulkPackagingActive || !this.firstPackageQaComplete || this.disposed
        ) return false;
        this.bulkPackagingActive = true;
        this.bulkSpawnTimer = 0;
        const actor = this.actors.get('npc5PackagingWorker');
        this.resetActor(actor, NPC5_PACKAGING_WORKER_HOME, this.points.crateLoading);
        actor.action = 'Inspect';
        this.setFocus('npc5');
        this.setStatus(
            'BULK PACKAGING STARTED',
            'Approved packs now travel concurrently along the belt while finished crates move to cold storage.',
        );
        return true;
    }

    crateStagingPosition(index) {
        return this.points.crateLoading.clone().add(new THREE.Vector3(
            ((index % 3) - 1) * 1.2,
            0,
            1.25 + Math.floor(index / 3) * 1.05,
        ));
    }

    spawnBulkPackage() {
        if (this.bulkSpawned >= PACKAGES_PER_CRATE * TOTAL_PACKAGING_CRATES) return false;
        const pouchIndex = 1 + this.bulkSpawned;
        const pouch = this.pouches[pouchIndex];
        this.group.attach(pouch);
        pouch.visible = true;
        pouch.position.copy(INTERIOR.conveyorPath[0]);
        pouch.rotation.set(0, Math.PI / 2, 0);
        this.conveyorInFlight.push({ pouch, pouchIndex, elapsed: 0 });
        this.bulkSpawned += 1;
        this.packagesProduced = Math.max(this.packagesProduced, pouchIndex + 1);
        this.maxConcurrentPackages = Math.max(this.maxConcurrentPackages, this.conveyorInFlight.length);
        return true;
    }

    beginPackageHandling(entry) {
        if (this.cratesFilled >= TOTAL_PACKAGING_CRATES) return false;
        const crate = this.crates[this.cratesFilled];
        const slot = crate.children.filter((child) => child.name.startsWith('MPP_RUNTIME_TETRAPACK_')).length;
        if (slot === 0) {
            crate.position.copy(this.points.crateLoading);
            crate.rotation.set(0, 0, 0);
            crate.visible = true;
        }
        const start = entry.pouch.position.clone();
        const end = crate.position.clone().add(this.cratePackageSlot(slot));
        this.packageHandler = { ...entry, crate, cycle: this.cratesFilled, slot, elapsed: 0, start, end };
        const actor = this.actors.get('npc5PackagingWorker');
        actor.action = 'Work';
        actor.carrying = true;
        return true;
    }

    finishPackageHandling(handler) {
        const actor = this.actors.get('npc5PackagingWorker');
        this.placePackageInCrate(actor, handler.pouch, handler.crate, handler.slot);
        if (handler.slot + 1 >= PACKAGES_PER_CRATE) {
            handler.crate.position.copy(this.crateStagingPosition(handler.cycle));
            this.cratesFilled += 1;
            this.coldTransferQueue.push(handler.cycle);
            this.setStatus(
                `CRATE ${this.cratesFilled}/${TOTAL_PACKAGING_CRATES} FILLED`,
                'The belt continues while the cold-room worker transfers the completed crate.',
            );
            this.startNextColdTransfer();
        }
        actor.action = this.conveyorArrivals.length ? 'Work' : 'Inspect';
        actor.carrying = false;
        this.packageHandler = null;
    }

    updatePackageHandling(delta) {
        let remaining = Math.max(0, delta);
        while (remaining > 1e-6) {
            if (!this.packageHandler) {
                const next = this.conveyorArrivals.shift();
                if (!next || !this.beginPackageHandling(next)) break;
            }
            const handler = this.packageHandler;
            const step = Math.min(remaining, PACKAGE_HANDLING_SECONDS - handler.elapsed);
            handler.elapsed += step;
            remaining -= step;
            const raw = clamp01(handler.elapsed / PACKAGE_HANDLING_SECONDS);
            const progress = raw * raw * (3 - 2 * raw);
            handler.pouch.position.lerpVectors(handler.start, handler.end, progress);
            handler.pouch.position.y += Math.sin(progress * Math.PI) * 0.2;
            if (raw >= 1) this.finishPackageHandling(handler);
        }
    }

    updateBulkPackaging(delta) {
        if (!this.bulkPackagingActive || this.packagingComplete) return;
        this.bulkSpawnTimer -= delta;
        while (
            this.bulkSpawnTimer <= 0 &&
            this.bulkSpawned < PACKAGES_PER_CRATE * TOTAL_PACKAGING_CRATES
        ) {
            this.spawnBulkPackage();
            this.bulkSpawnTimer += CONVEYOR_HEADWAY;
        }

        const duration = polylineLength(INTERIOR.conveyorPath) / CONVEYOR_SPEED;
        for (let index = this.conveyorInFlight.length - 1; index >= 0; index -= 1) {
            const entry = this.conveyorInFlight[index];
            entry.elapsed += delta;
            const progress = clamp01(entry.elapsed / duration);
            samplePolyline(INTERIOR.conveyorPath, progress, entry.pouch.position);
            entry.pouch.position.y += Math.sin(progress * Math.PI * 16) * 0.008;
            if (progress >= 1) {
                this.conveyorInFlight.splice(index, 1);
                this.conveyorArrivals.push(entry);
            }
        }
        this.maxConcurrentPackages = Math.max(this.maxConcurrentPackages, this.conveyorInFlight.length);
        this.updatePackageHandling(delta);
        this.checkBulkPackagingComplete();
    }

    startNextColdTransfer() {
        if (!this.coldTransferQueue.length || this.disposed) return false;
        let freeWorker = -1;
        for (let index = 0; index < COLD_STORAGE_WORKER_COUNT; index += 1) {
            if (!this.coldTransferBusyWorkers.has(index)) { freeWorker = index; break; }
        }
        if (freeWorker === -1) return false;
        this.coldTransferBusyWorkers.add(freeWorker);
        this.startColdTransfer(this.coldTransferQueue.shift(), freeWorker);
        return true;
    }

    checkBulkPackagingComplete() {
        if (
            this.bulkSpawned >= PACKAGES_PER_CRATE * TOTAL_PACKAGING_CRATES &&
            this.conveyorInFlight.length === 0 && this.conveyorArrivals.length === 0 &&
            !this.packageHandler && this.cratesFilled >= TOTAL_PACKAGING_CRATES
        ) this.finishPackaging();
    }

    startColdTransfer(cycle, workerIndex = 0) {
        if (!this.coldFocusSet) {
            this.coldFocusSet = true;
            this.setFocus('npc6');
        }
        const actor = this.actors.get(`npc6ColdStorageWorker${workerIndex + 1}`);
        const home = INTERIOR.coldWorkerHome.clone().add(new THREE.Vector3(0, 0, workerIndex * 0.9));
        const crate = this.crates[cycle];
        const placement = INTERIOR.coldPlacements[cycle];
        const dropPoint = INTERIOR.coldDropPoints[cycle];
        this.resetActor(actor, home, INTERIOR.coldPickup);
        this.sequences.add(new MPPSequence(this, actor, [
            {
                kind: 'move', path: [INTERIOR.coldPickup], navigate: true, speed: 2.05, carryRadius: 0.42,
                label: `NPC 6.${workerIndex + 1} • FULL CRATE ${cycle + 1}/10`,
                detail: 'A cold-storage worker is coming out of cold storage to collect the eight-pack crate.',
            },
            {
                kind: 'wait', duration: 0.45, pose: 'Work', faceTarget: crate.position,
                onEnd: () => this.attach(actor, crate, new THREE.Vector3(0, 0.72, 0.62)),
            },
            {
                kind: 'move', path: [dropPoint], navigate: true, speed: 2.15,
                carrying: true, carryRadius: 0.42,
            },
            {
                kind: 'wait', duration: 0.5, pose: 'Work', carrying: true, carryRadius: 0.42, faceTarget: placement,
                label: `COLD ROOM • RACK SLOT ${cycle + 1}/10`,
                detail: 'The full crate is being seated on the lower rack shelf at the authored shelf height.',
                onEnd: () => {
                    this.detach(crate, placement);
                    actor.carrying = false;
                },
            },
            { kind: 'move', path: [home], navigate: true, speed: 2.2 },
        ], () => {
            this.completedCrates += 1;
            this.coldTransferBusyWorkers.delete(workerIndex);
            this.startNextColdTransfer();
            this.checkBulkPackagingComplete();
        }));
    }

    startNpc7Patrol() {
        if (this.packagingComplete || this.disposed) return;
        const actor = this.actors.get('npc7ProcessSupervisor');
        const patrol = [
            { name: 'MPP_CHILLING_PHE', point: this.points.chillingPhe, pose: 'Inspect' },
            { name: 'IOT_PANEL_STATIC.001', point: this.points.iotOne, pose: 'Operate' },
            { name: 'IOT_PANEL_STATIC.002', point: this.points.iotTwo, pose: 'Operate' },
            { name: 'IOT_PANEL_STATIC', point: this.points.iotMain, pose: 'Work' },
        ][this.npc7PatrolIndex % 4];
        this.sequences.add(new MPPSequence(this, actor, [
            {
                kind: 'wait', duration: 6 + (this.npc7PatrolIndex % 3) * 2, pose: 'Sit',
                faceTarget: INTERIOR.packagePickup,
            },
            {
                kind: 'move', path: [patrol.point], navigate: true, speed: 1.35,
                label: `NPC 7 • ${patrol.name}`,
                detail: 'The process supervisor is taking the shortest clear route to inspect settings and note performance or defects.',
            },
            {
                kind: 'wait', duration: 3.5, pose: patrol.pose, faceTarget: patrol.point,
                label: `NPC 7 • CHECKING ${patrol.name}`,
                detail: 'The supervisor is tweaking IoT settings and recording process observations.',
            },
            { kind: 'move', path: [this.points.processChair], navigate: true, speed: 1.4 },
            { kind: 'wait', duration: 0.8, pose: 'Sit', faceTarget: INTERIOR.packagePickup },
        ], () => {
            actor.action = 'Sit';
            this.npc7PatrolIndex += 1;
            this.startNpc7Patrol();
        }));
    }

    finishPackaging() {
        if (this.packagingComplete) return;
        this.packagingComplete = true;
        this.bulkPackagingActive = false;
        this.setFocus(null);
        for (const id of ['npc1IntakeCourier', 'npc2ReceptionSupervisor']) {
            this.actors.get(id).action = 'Sit';
        }
        this.onPackagingComplete?.();
        this.setStatus(
            'Milk PACKAGING COMPLETE • 10 CRATES FILLED',
            'Production has stopped after 80 storage packs. Cold-room rack transfer can continue while you exit for dispatch.',
        );
    }

    getObservationTarget(kind = 'intake', target = new THREE.Vector3()) {
        const local = kind === 'packaging'
            ? INTERIOR.conveyorPath[Math.floor(INTERIOR.conveyorPath.length / 2)]
            : INTERIOR.receivingEntry;
        this.root.updateWorldMatrix(true, false);
        return this.root.localToWorld(target.copy(local));
    }

    // Cue indexes follow MPP_NARRATION_CAPTIONS / the numbered MP3s. Holds
    // only at the same kind of physical handoffs GPP gates on, letting
    // descriptive lines run continuously so the voice never announces a
    // step before its visual actually happens.
    canAdvanceNarration(cueIndex) {
        if (cueIndex === 4) return this.labApproved;
        if (cueIndex === 11) return this.supervisorCycleComplete;
        if (cueIndex === 14) return this.firstPackHandedToLab;
        if (cueIndex === 15) return this.firstPackageQaComplete;
        if (cueIndex === 17) return this.completedCrates >= 1;
        if (cueIndex === 18) return this.packagingComplete;
        return true;
    }

    update(delta, playerPosition = null) {
        if (this.disposed) return;
        this.setPlayerPosition(playerPosition);
        if (this.pauseReasons.size > 0) return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        this.updateRuntime(dt);
        this.updateBulkPackaging(dt);
        this.narration?.update();
    }

    setPauseReason(reason, active) {
        const key = String(reason ?? '').trim();
        if (!key) throw new TypeError('An MPP pause reason is required.');
        if (active) this.pauseReasons.add(key);
        else this.pauseReasons.delete(key);
        this.narration?.setPaused(this.pauseReasons.size > 0);
        return this.pauseReasons.size > 0;
    }

    get paused() {
        return this.pauseReasons.size > 0;
    }

    setTimeScale(value) {
        const next = super.setTimeScale(value);
        this.narration?.setPlaybackRate(next);
        return next;
    }

    getDebugState() {
        const detourRatios = this.routeHistory
            .filter((route) => route.directDistance > 0.01)
            .map((route) => route.plannedDistance / route.directDistance);
        return {
            mode: 'interior-process',
            ready: this.ready,
            paused: this.paused,
            pauseReasons: [...this.pauseReasons].sort(),
            narration: this.narration?.getState() ?? null,
            focusState: this.focusState,
            rawTestingMilestone: this.rawTestingMilestone,
            sampleReady: this.sampleReady,
            intakeStarted: this.intakeStarted,
            labApproved: this.labApproved,
            pumpStarted: this.pumpStarted,
            npc1Seated: this.npc1Seated,
            supervisorCycleComplete: this.supervisorCycleComplete,
            packagingStarted: this.packagingStarted,
            packagingComplete: this.packagingComplete,
            firstPackHandedToLab: this.firstPackHandedToLab,
            firstPackageQaComplete: this.firstPackageQaComplete,
            completedCrates: this.completedCrates,
            packagesProduced: this.packagesProduced,
            cratesFilled: this.cratesFilled,
            packagesPerCrate: PACKAGES_PER_CRATE,
            targetCrates: TOTAL_PACKAGING_CRATES,
            conveyorSpeed: CONVEYOR_SPEED,
            conveyorHeadway: CONVEYOR_HEADWAY,
            conveyorInFlight: this.conveyorInFlight.length,
            conveyorArrivalQueue: this.conveyorArrivals.length,
            maxConcurrentPackages: this.maxConcurrentPackages,
            coldTransferQueue: this.coldTransferQueue.length,
            waitingForIntakeTrigger: this.ready && !this.intakeStarted,
            waitingForPackagingTrigger: this.supervisorCycleComplete && !this.packagingStarted,
            packageTextureUrl: this.packageTextureUrl,
            crateFillCounts: this.crates.map((crate) => crate.children.filter((child) => child.name.startsWith('MPP_RUNTIME_TETRAPACK_')).length),
            staffing: {
                total: 5 + COLD_STORAGE_WORKER_COUNT,
                male: 3 + COLD_STORAGE_WORKER_COUNT,
                female: 2,
                roles: Object.freeze({
                    npc1: 'male intake courier / reception computer',
                    npc2: 'male reception supervisor / motor control',
                    npc3: 'female laboratory assistant',
                    npc4: 'male first-package QA courier',
                    npc5: 'male packaging-to-crate worker',
                    npc6: `male cold-storage crate worker x${COLD_STORAGE_WORKER_COUNT}`,
                    npc7: 'female process supervisor',
                }),
            },
            coldPlacementCount: INTERIOR.coldPlacements.length,
            coldPlacements: INTERIOR.coldPlacements.map((entry) => entry.toArray()),
            coldDropPoints: INTERIOR.coldDropPoints.map((entry) => entry.toArray()),
            navigation: {
                triangleCount: this.navigation?.triangles.length ?? 0,
                routeCount: this.routeHistory.length,
                failedRouteCount: this.routeHistory.filter((route) => route.points.length === 0).length,
                directRouteCount: this.routeHistory.filter((route) => route.points.length === 1).length,
                maxDetourRatio: Number(Math.max(1, ...detourRatios).toFixed(3)),
                minimumActorClearance: Number.isFinite(this.minimumActorClearance)
                    ? Number(this.minimumActorClearance.toFixed(3))
                    : null,
                minimumPlayerClearance: Number.isFinite(this.minimumPlayerClearance)
                    ? Number(this.minimumPlayerClearance.toFixed(3))
                    : null,
                // NPCs no longer avoid the player — they pass freely through
                // one another, matching how workers already treat each other.
                playerAvoidanceEnabled: false,
                routes: this.routeHistory.map((route) => ({ ...route, points: route.points.map((entry) => [...entry]) })),
            },
            status: { ...this.status },
            actors: this.actorDebug(),
        };
    }

    // The cold room's airlock inner door is a real authored object right at
    // the room's threshold, unlike most other facilities' hand-placed points.
    installColdStorageHygieneSign() {
        const door = this.root.getObjectByName('MPP_COLD_AIRLOCK_INNER_DOOR');
        if (!door) return;
        this.statusIndicators?.set('mpp-cold-storage-hygiene', {
            anchor: door,
            visible: true,
            kind: 'assurance',
            size: 'compact',
            title: 'Hygiene maintained',
            offsetY: 2.2,
            maxDistance: 40,
        });
    }

    setFocus(state) {
        this.focusState = state;
    }

    resolveFocusTarget(target) {
        if (!this.focusState) return null;
        if (this.focusState === 'lab-door') {
            const anchor = this.indicatorAnchors.incomingQa;
            if (!anchor) return null;
            return anchor.getWorldPosition(target);
        }
        const actorId = {
            npc3: 'npc3LabAssistant',
            npc2: 'npc2ReceptionSupervisor',
            npc4: 'npc4FirstPackCourier',
            npc5: 'npc5PackagingWorker',
            npc6: 'npc6ColdStorageWorker1',
        }[this.focusState];
        const actor = actorId ? this.actors.get(actorId) : null;
        if (!actor?.root) return null;
        return actor.root.getWorldPosition(target);
    }

    addIndicatorAnchor(id, position) {
        const anchor = new THREE.Object3D();
        anchor.name = `MPP_RUNTIME_INDICATOR_${id.toUpperCase()}`;
        anchor.position.copy(position);
        anchor.userData.ignoreCollision = true;
        anchor.userData.ignoreEditorSelection = true;
        this.group.add(anchor);
        this.indicatorAnchors[id] = anchor;
        return anchor;
    }

    // Same rectangular status-card system GPP's lab door uses
    // (WorldStatusIndicatorSystem), positioned on the MPP lab door.
    installQualityIndicators() {
        // packedQa previously sat at z=-4.4 — past INTERIOR.labReceiver
        // (z=-3.85), i.e. inside the lab room rather than on the door facing
        // the corridor the player actually stands in, so it rendered
        // occluded behind the door/wall. It now shares incomingQa's outward-
        // facing anchor and stacks above it via offsetY instead.
        this.addIndicatorAnchor('incomingQa', new THREE.Vector3(78.5, 1.6, -2.2));
        this.addIndicatorAnchor('packedQa', new THREE.Vector3(78.5, 1.6, -2.2));
        this.statusIndicators?.set('mpp-incoming-quality', {
            anchor: this.indicatorAnchors.incomingQa,
            visible: false,
            kind: 'checkpoint',
            typewriter: true,
            title: 'Receiving milk · Testing',
            offsetY: 0.4,
            maxDistance: 80,
        });
        this.statusIndicators?.set('mpp-packed-quality', {
            anchor: this.indicatorAnchors.packedQa,
            visible: false,
            kind: 'quality',
            typewriter: true,
            title: 'Packed milk · Final testing',
            offsetY: 1.6,
            maxDistance: 80,
        });
    }

    // Mirrors GPP's rawTestingStages()/setRawTestingMilestone() exactly —
    // same four labels, same checkpoint bar behaviour.
    rawTestingStages() {
        const labels = ['Sample', 'Composition', 'Purity', 'Quality Parameters'];
        return labels.map((label, index) => ({
            label,
            state: index < this.rawTestingMilestone
                ? 'complete'
                : index === this.rawTestingMilestone ? 'active' : 'pending',
        }));
    }

    setRawTestingMilestone(value) {
        this.rawTestingMilestone = Math.max(this.rawTestingMilestone, Math.min(3, value));
        this.statusIndicators?.set('mpp-incoming-quality', {
            visible: true,
            kind: 'checkpoint',
            stages: this.rawTestingStages(),
        });
    }

    // Same result values GPP's incoming-quality bar shows, per your request
    // to reuse them here.
    showIncomingQualityResult() {
        this.rawTestingMilestone = 4;
        this.statusIndicators?.set('mpp-incoming-quality', {
            visible: true,
            kind: 'quality',
            typewriter: true,
            title: 'Quality Test Summary',
            lines: [
                'No adulteration found',
                'Sensory checks passed',
                'SNF and fat recorded',
                'Tested on All 72 parameters',
            ],
            stages: [],
        });
    }

    // Packed-milk final testing bar — same card, left for the pass-criteria
    // lines to be filled in later (see the two empty `lines: []` below).
    showPackedQualityTesting() {
        this.statusIndicators?.set('mpp-packed-quality', {
            visible: true,
            kind: 'quality',
            typewriter: true,
            title: 'Packed milk · Final testing',
            lines: ["Recording SNF and Fat Percent", "Checking Purity", "Checking Bacterial Count"], // TODO: fill in the in-progress testing lines.
        });
    }

    showPackedQualityResult() {
        this.statusIndicators?.set('mpp-packed-quality', {
            visible: true,
            kind: 'assurance',
            typewriter: true,
            title: 'Packed milk · Quality passed',
            lines: ["SNF and Fat Percentage Recorded", "No Foreign Particles", "No Chemical Contamination", "No E. Coliform Bacteria Found"], // TODO: fill in the passed-result lines.
        });
    }

    dispose() {
        this.statusIndicators?.remove('mpp-cold-storage-hygiene');
        this.statusIndicators?.remove('mpp-incoming-quality');
        this.statusIndicators?.remove('mpp-packed-quality');
        this.packageTexture?.dispose();
        this.packageTexture = null;
        this.narration?.dispose();
        this.narration = null;
        super.dispose();
    }
}

function cloneDispatchProp(source, name, cloneName) {
    const prop = cloneNamed(source, name, cloneName);
    prop.scale.set(1, 1, 1);
    return prop;
}

export class MPPDispatchDirector {
    constructor({
        getEnvironmentRoot,
        getRoadNetwork,
        loader,
        propAssetUrl,
        vehicleAssetUrl = propAssetUrl,
        hud = new MPPWorkflowHUD(),
        timeScale = 1,
        autoDeparture = false,
        onArrive = null,
        characterFactory = (options) => new RiggedCharacter(options),
    }) {
        this.getEnvironmentRoot = getEnvironmentRoot;
        this.getRoadNetwork = getRoadNetwork;
        this.loader = loader;
        this.propAssetUrl = propAssetUrl;
        this.vehicleAssetUrl = vehicleAssetUrl;
        this.hud = hud;
        this.timeScale = timeScale;
        this.autoDeparture = autoDeparture;
        this.onArrive = onArrive;
        this.characterFactory = characterFactory;
        this.source = null;
        this.vehicleSource = null;
        this.truck = null;
        this.driver = null;
        this.route = [];
        this.routeNodeIds = [];
        this.routeIndex = 0;
        this.routeMetadata = null;
        this.speed = 0;
        this.truckPitch = 0;
        this.state = 'idle';
        this.disposed = false;
        this.crateCount = 0;
        this.arrivalNotified = false;
        this.parkingInsideFacility = false;
        this.hiddenAuthoredReefer = null;
    }

    async arm() {
        this.state = 'loading';
        try {
            const [propsGltf, vehicleGltf] = await Promise.all([
                this.loader.loadAsync(this.propAssetUrl),
                this.loader.loadAsync(this.vehicleAssetUrl),
            ]);
            if (this.disposed) return false;
            this.source = propsGltf.scene;
            this.vehicleSource = vehicleGltf.scene;
            this.state = 'waiting-environment';
            this.hud.show('MPP DISPATCH PREPARING', 'The closed refrigerated truck is being prepared in the plant yard.');
            return true;
        } catch (error) {
            console.error('[mpp-workflow] failed to load MPP dispatch props', error);
            this.state = 'error';
            return false;
        }
    }

    setTimeScale(value) {
        this.timeScale = THREE.MathUtils.clamp(Number(value) || 1, 0.1, 60);
        return this.timeScale;
    }

    installTruck() {
        const root = this.getEnvironmentRoot?.();
        if (!root || !this.source || !this.vehicleSource) return false;
        const authoredTruck = this.vehicleSource.getObjectByName(REEFER_SOURCE_NAME);
        if (!authoredTruck) return false;
        // The route is exactly MPP_TO_DC_BRIDGE_PATH, start to finish — no
        // yard-exit hand-off, parking point, or any other coordinate outside
        // that authored list. The truck spawns directly at its first point.
        this.route = sampleCurvedVehicleConnector([...MPP_TO_DC_BRIDGE_PATH]);
        this.routeMetadata = {
            curved: true,
            laneOffset: 0,
            bridgeSampleCount: 0,
            maximumElevation: Math.max(...MPP_TO_DC_BRIDGE_PATH.map((point) => point.y)),
            explicit: true,
            controlPointCount: MPP_TO_DC_BRIDGE_PATH.length,
        };

        const truck = cloneDispatchProp(this.vehicleSource, REEFER_SOURCE_NAME, 'MPP_TO_DC_REEFER_TRANSIT');
        root.add(truck);
        truck.position.copy(this.route[0]);
        truck.userData.transportType = 'closed-refrigerated';
        truck.userData.temperatureControlled = true;
        truck.userData.routeLane = 'left';
        for (let index = 0; index < 6; index += 1) {
            const crate = cloneDispatchProp(this.source, 'DC_PROP_FILLED_CRATE__ROOT', `MPP_TO_DC_CRATE_${index + 1}`);
            const row = Math.floor(index / 2) + 1;
            const side = index % 2 + 1;
            const slot = new THREE.Group();
            slot.name = `DC_TRUCK_CRATE_SLOT_${row}_${side}`;
            slot.position.set(side === 1 ? -0.62 : 0.62, 1.05, -0.75 - row * 0.92);
            truck.add(slot);
            slot.add(crate);
            crate.position.set(0, 0, 0);
            crate.rotation.set(0, 0, 0);
            // Cargo is enclosed by the reefer body. It becomes visible only as
            // each sealed container is removed at the cold-storage dock.
            crate.visible = false;
            this.crateCount += 1;
        }
        this.truck = truck;
        this.driver = this.characterFactory({
            name: 'MPP_RUNTIME_TRANSPORT_DRIVER',
            profile: 'delivery',
            scale: 0.82,
            features: true,
        });
        this.driver.group.position.set(-0.42, 1.05, 4.25);
        this.driver.group.rotation.y = Math.PI;
        this.driver.group.userData.ignoreCollision = true;
        truck.add(this.driver.group);
        this.driver.setAnimation('Sit');
        this.routeNodeIds = [];
        this.routeIndex = 1;
        this.parkingInsideFacility = false;
        const initialTarget = this.route[1];
        truck.rotation.y = Math.atan2(
            initialTarget.x - truck.position.x,
            initialTarget.z - truck.position.z,
        );
        this.hideAuthoredParkedReefer(root);
        this.state = 'waiting-player';
        this.hud.show('REFRIGERATED DISPATCH READY', 'Approach the closed reefer truck to dispatch it.');
        return true;
    }

    hideAuthoredParkedReefer(root) {
        const authored = root?.getObjectByName(REEFER_SOURCE_NAME);
        if (!authored || authored === this.truck) return;
        authored.visible = false;
        authored.userData.replacedByJourneyDispatch = true;
        this.hiddenAuthoredReefer = authored;
    }

    faceTarget(target, delta, reverse = false) {
        if (!this.truck) return;
        const direction = reverse ? -1 : 1;
        const heading = Math.atan2(
            (target.x - this.truck.position.x) * direction,
            (target.z - this.truck.position.z) * direction,
        );
        this.truck.rotation.y = dampAngle(this.truck.rotation.y, heading, 4.5, delta);
    }

    // Pitches the cab to match the road's slope (the bridge climb/descent in
    // particular) instead of staying perfectly level through an elevation
    // change. Yaw and pitch are set independently on the default Euler order;
    // at these shallow bridge-ramp angles that reads correctly without
    // needing full quaternion composition.
    tiltTruck(target, delta, reverse = false) {
        if (!this.truck) return;
        const horizontalDistance = Math.hypot(target.x - this.truck.position.x, target.z - this.truck.position.z);
        const rise = target.y - this.truck.position.y;
        const direction = reverse ? -1 : 1;
        const targetPitch = horizontalDistance > 0.05
            ? THREE.MathUtils.clamp(Math.atan2(rise, horizontalDistance), -0.4, 0.4) * direction * MPP_TO_DC_PITCH_SIGN
            : 0;
        this.truckPitch = dampAngle(this.truckPitch ?? 0, targetPitch, 4, delta);
        this.truck.rotation.x = this.truckPitch;
    }

    moveToward(target, delta, maxSpeed = 5.2, { reverse = false } = {}) {
        const dx = target.x - this.truck.position.x;
        const dz = target.z - this.truck.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.8) return true;
        this.faceTarget(target, delta, reverse);
        this.tiltTruck(target, delta, reverse);
        this.speed += (maxSpeed - this.speed) * (1 - Math.exp(-1.3 * delta));
        const step = Math.min(distance, this.speed * delta);
        const amount = step / distance;
        this.truck.position.x += dx / distance * step;
        this.truck.position.y += (target.y - this.truck.position.y) * amount;
        this.truck.position.z += dz / distance * step;
        return distance <= step + 0.8;
    }

    beginDeparture() {
        if (this.state !== 'waiting-player') return false;
        this.state = 'moving-road';
        this.hud.show('REEFER DEPARTING MPP', 'Follow the temperature-controlled truck along its lane to the Distribution Center.');
        return true;
    }

    getObservationTarget(target = new THREE.Vector3()) {
        if (!this.truck?.parent || this.state !== 'waiting-player') return null;
        return this.truck.getWorldPosition(target);
    }

    getVehicle() {
        return this.truck?.parent ? this.truck : null;
    }

    finishAtColdGate() {
        this.truck.name = INBOUND_TRUCK_NAME;
        this.speed = 0;
        this.state = 'arrived';
        this.hud.show('REEFER ARRIVED AT DC', 'Approach the Distribution Center gate to begin unloading and delivery fulfilment.');
        if (!this.arrivalNotified) {
            this.arrivalNotified = true;
            this.onArrive?.(this.truck);
        }
    }

    update(delta, playerPosition) {
        if (this.disposed || this.state === 'idle' || this.state === 'error') return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        this.driver?.update(dt);
        const root = this.getEnvironmentRoot?.();
        if (!root) return;
        this.hideAuthoredParkedReefer(root);
        if (this.state === 'waiting-environment') {
            this.installTruck();
            return;
        }
        if (!this.truck?.parent) {
            this.truck = null;
            this.state = 'waiting-environment';
            return;
        }
        this.truck.getWorldPosition(_world);
        if (this.state === 'waiting-player') {
            if (this.autoDeparture && _world.distanceTo(playerPosition) <= 12) this.beginDeparture();
            return;
        }
        if (this.state === 'moving-road') {
            const target = this.route[this.routeIndex];
            if (!target) {
                // No reverse-parking/docking hook — the truck simply arrives
                // once it reaches the end of the authored path.
                this.finishAtColdGate();
                return;
            }
            if (this.moveToward(target, dt, this.routeIndex === this.route.length - 1 ? 4.5 : 7.2)) this.routeIndex += 1;
        }
    }

    truckObstacles() {
        if (!this.truck?.parent) return [];
        this.truck.getWorldPosition(_world);
        this.truck.getWorldDirection(_target).setY(0).normalize();
        return [-2.6, 0, 2.6].map((offset, index) => ({
            id: `mpp-reefer-${index}`,
            x: _world.x + _target.x * offset,
            z: _world.z + _target.z * offset,
            radius: 1.65,
        }));
    }

    isPlayerNearVehicle(position, padding = 8) {
        if (!this.truck?.parent || this.disposed || !position) return false;
        this.truck.getWorldPosition(_world);
        const radius = Math.max(0, Number(padding) || 0);
        const dx = position.x - _world.x;
        const dz = position.z - _world.z;
        return dx * dx + dz * dz <= radius * radius;
    }

    resolvePlayerCollision(current, previous) {
        if (!this.truck || this.disposed) return false;
        return resolveCircleMovementXZ(current, previous, this.truckObstacles(), PLAYER_RADIUS);
    }

    getDebugState() {
        return {
            state: this.state,
            ready: Boolean(this.source),
            truckInstalled: Boolean(this.truck?.parent),
            inboundTruckName: this.truck?.name ?? null,
            crateCount: this.crateCount,
            transportationWorkerCount: this.driver ? 1 : 0,
            roadConstrained: this.routeNodeIds.length > 1,
            routeNodeIds: [...this.routeNodeIds],
            routePointCount: this.route.length,
            routeIndex: this.routeIndex,
            speed: Number(this.speed.toFixed(3)),
            vehicleSourceName: REEFER_SOURCE_NAME,
            transportType: this.truck?.userData.transportType ?? null,
            temperatureControlled: Boolean(this.truck?.userData.temperatureControlled),
            parkingInsideFacility: this.parkingInsideFacility,
            curvedLaneRoute: Boolean(this.routeMetadata?.curved),
            laneOffset: Number((this.routeMetadata?.laneOffset ?? 0).toFixed(3)),
            bridgeSampleCount: this.routeMetadata?.bridgeSampleCount ?? 0,
            maximumRouteElevation: Number((this.routeMetadata?.maximumElevation ?? 0).toFixed(3)),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.hud.dispose();
        this.state = 'idle';
        this.driver?.dispose();
        this.driver = null;
        this.truck = null;
        const propSource = this.source;
        const vehicleSource = this.vehicleSource;
        disposeObject(propSource);
        this.source = null;
        if (vehicleSource && vehicleSource !== propSource) disposeObject(vehicleSource);
        this.vehicleSource = null;
    }
}

export { INBOUND_TRUCK_NAME as MPP_TO_DC_TRUCK_NAME };
