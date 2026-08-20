import * as THREE from 'three';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';
import { RiggedCharacter } from '../../characters/rigged-character.js';

const PLAYER_RADIUS = 0.42;
const FLOOR_Y = 0.08;
const EXTERIOR_START_DISTANCE = 13;
const DC_ROAD_APPROACH = new THREE.Vector3(-217.44, 0.025, -169.06);
const MPP_GATE = 'MPP_GATE_ENTRY_TRIGGER';
const MPP_RETURN = 'MPP_EXTERIOR_RETURN_MAIN';
const DC_GATE = 'COLD_STORAGE_GATE_ENTRY_TRIGGER';
const DC_RETURN = 'COLD_STORAGE_EXTERIOR_RETURN_MAIN';
const INBOUND_TRUCK_NAME = 'MPP_TO_DC_FLATBED_RUNTIME';
const _world = new THREE.Vector3();
const _local = new THREE.Vector3();
const _target = new THREE.Vector3();
const _start = new THREE.Vector3();
const _end = new THREE.Vector3();
const _parentQuaternion = new THREE.Quaternion();
const _worldQuaternion = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);
const NAV_MIN_Y = 0.16;
const NAV_MAX_Y = 1.9;
const NAV_SPATIAL_CELL = 2.5;
const NAV_GRID_STEP = 0.8;
const NAV_MARGIN = 0.12;

const point = (x, z, y = FLOOR_Y) => new THREE.Vector3(x, y, z);
const clamp01 = (value) => Math.max(0, Math.min(1, value));
const smooth = (value) => {
    const t = clamp01(value);
    return t * t * (3 - 2 * t);
};

const INTERIOR = Object.freeze({
    receivingEntry: point(71.25, 26.5),
    labDoor: point(78.5, -2.75),
    labReceiver: point(78.5, -3.85),
    pumpTechHome: point(79.5, 21.5),
    pumpStation: point(64, -21.5),
    collectorHome: point(3.2, -3.3),
    collectorWork: point(2.95, -6.05),
    qaHome: point(10, -3.2),
    qaPickup: point(1.8, -10.8),
    coldWorkerHome: point(-6.9, -9.9),
    coldPickup: point(-1.8, -10.8),
    crateFill: new THREE.Vector3(0, 2.016, -7.5),
    crateFull: new THREE.Vector3(0, 2.016, -12.25),
    emptyCrateStandby: new THREE.Vector3(-1.5, 2.016, -12.25),
    pouchSources: Object.freeze([
        new THREE.Vector3(6.375, 1.72, -6),
        new THREE.Vector3(7.125, 1.72, -6),
        new THREE.Vector3(13.125, 1.72, -6),
        new THREE.Vector3(13.875, 1.72, -6),
        new THREE.Vector3(14.625, 1.72, -6),
    ]),
    // Verified empty lower-shelf slots in authored rack rows 04, 03 and 02.
    // X values combine the row origin (-27.5) with an actually vacant bay;
    // Y is the exact centre height of the detailed cold-room crate geometry.
    coldPlacements: Object.freeze([
        new THREE.Vector3(-33.125, 1.148, -12.5),
        new THREE.Vector3(-29.755, 1.148, -6.25),
        new THREE.Vector3(-37.255, 1.148, 0),
    ]),
    coldDropPoints: Object.freeze([
        point(-33.125, -10.95),
        point(-29.755, -7.8),
        point(-37.255, -1.55),
    ]),
});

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

function createSampleVial(name = 'MPP_RUNTIME_SAMPLE_VIAL') {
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

function createSampleCarrier(name = 'MPP_RUNTIME_QA_SAMPLE_CARRIER') {
    const group = new THREE.Group();
    group.name = name;
    const shell = new THREE.MeshStandardMaterial({ color: 0xe9f4f5, roughness: 0.42, metalness: 0.04 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x167f8c, roughness: 0.46, metalness: 0.16 });
    const label = new THREE.MeshStandardMaterial({ color: 0xf8ffff, roughness: 0.68 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.24, 0.2), shell);
    body.position.y = 0.12;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.055, 0.215), trim);
    lid.position.y = 0.267;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.014, 6, 16, Math.PI), trim);
    handle.position.y = 0.337;
    const frontLabel = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.012), label);
    frontLabel.position.set(0, 0.13, 0.106);
    const latchLeft = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.055, 0.025), trim);
    latchLeft.position.set(-0.12, 0.235, 0.112);
    const latchRight = latchLeft.clone();
    latchRight.position.x = 0.12;
    group.add(body, lid, handle, frontLabel, latchLeft, latchRight);
    setRuntimeFlags(group);
    return group;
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

class InteriorNavigation {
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

        const margin = 12;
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

function nearestRoadNode(graph, position) {
    let nearest = null;
    let distance = Infinity;
    for (const node of graph?.nodes ?? []) {
        const value = (node.pos.x - position.x) ** 2 + (node.pos.z - position.z) ** 2;
        if (value >= distance) continue;
        nearest = node;
        distance = value;
    }
    return nearest;
}

function shortestRoadNodePath(network, start, end) {
    const graph = network?.graph ?? network;
    if (!graph?.nodes?.length || !graph?.edges?.length) return null;
    const source = nearestRoadNode(graph, start);
    const destination = nearestRoadNode(graph, end);
    if (!source || !destination) return null;
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const adjacency = new Map(graph.nodes.map((node) => [node.id, []]));
    for (const edge of graph.edges) {
        const a = byId.get(edge.a);
        const b = byId.get(edge.b);
        if (!a || !b) continue;
        const weight = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
        adjacency.get(a.id).push({ id: b.id, weight });
        adjacency.get(b.id).push({ id: a.id, weight });
    }
    const distances = new Map(graph.nodes.map((node) => [node.id, Infinity]));
    const previous = new Map();
    const remaining = new Set(graph.nodes.map((node) => node.id));
    distances.set(source.id, 0);
    while (remaining.size) {
        let current = null;
        let best = Infinity;
        for (const id of remaining) {
            const value = distances.get(id);
            if (value < best) {
                current = id;
                best = value;
            }
        }
        if (current == null || best === Infinity) break;
        remaining.delete(current);
        if (current === destination.id) break;
        for (const neighbour of adjacency.get(current) ?? []) {
            const candidate = best + neighbour.weight;
            if (!remaining.has(neighbour.id) || candidate >= distances.get(neighbour.id)) continue;
            distances.set(neighbour.id, candidate);
            previous.set(neighbour.id, current);
        }
    }
    if (source.id !== destination.id && !previous.has(destination.id)) return null;
    const ids = [destination.id];
    while (ids[0] !== source.id) ids.unshift(previous.get(ids[0]));
    return { ids, points: ids.map((id) => byId.get(id).pos.clone()) };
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
            name: `MPP_RUNTIME_${id}`,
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
        const heading = Math.atan2(target.x - this.root.position.x, target.z - this.root.position.z);
        this.root.rotation.y = dampAngle(this.root.rotation.y, heading, 8, delta);
    }

    moveTowards(target, speed, delta) {
        const dx = target.x - this.root.position.x;
        const dz = target.z - this.root.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance <= 0.08) {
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
        return Math.hypot(target.x - this.root.position.x, target.z - this.root.position.z) <= 0.08;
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

    blocker() {
        this.root.getWorldPosition(_world);
        return { id: `mpp-${this.id}`, x: _world.x, z: _world.z, radius: this.navigationRadius, enabled: this.active };
    }

    localBlocker() {
        return {
            id: `mpp-${this.id}`,
            x: this.root.position.x,
            z: this.root.position.z,
            radius: this.navigationRadius,
            enabled: this.active,
        };
    }

    dispose() { this.character.dispose(); }
}

class MPPSequence {
    constructor(director, actor, stages, onComplete = null) {
        this.director = director;
        this.actor = actor;
        this.stages = stages;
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
            const destination = this.stage.destination ?? authoredPath[authoredPath.length - 1];
            this.data.destination = destination;
            this.data.stalledFor = 0;
            this.data.path = this.stage.navigate && destination
                ? this.director.planActorPath(this.actor, destination)
                : [...authoredPath];
            this.data.routeFailed = this.data.path.length === 0;
        }
        if (this.stage.label) this.director.setStatus(this.stage.label, this.stage.detail ?? '');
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
                if (!this.data.routeFailed) this.advance();
                return;
            }
            if (this.actor.moveTowards(target, this.stage.speed ?? 1.2, delta)) {
                this.data.stalledFor = 0;
                this.data.waypoint += 1;
                if (this.data.waypoint >= this.data.path.length) this.advance();
            } else if (this.stage.navigate) {
                this.data.stalledFor = this.actor.moving ? 0 : this.data.stalledFor + delta;
                if (this.data.stalledFor >= 0.5) {
                    this.data.path = this.director.planActorPath(this.actor, this.data.destination);
                    this.data.waypoint = 0;
                    this.data.routeFailed = this.data.path.length === 0;
                    this.data.stalledFor = 0;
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

class MPPBaseDirector {
    constructor({
        root,
        hud = new MPPWorkflowHUD(),
        timeScale = 1,
        groupName,
        characterFactory = (options) => new RiggedCharacter(options),
    }) {
        this.root = root;
        this.hud = hud;
        this.timeScale = timeScale;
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
        const blockers = [...this.actors.values()]
            .filter((other) => other !== actor && other.active)
            .map((other) => other.localBlocker());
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
        if (this.routeHistory.length > 64) this.routeHistory.shift();
        if (!path.length) {
            console.warn(`[mpp-workflow] no collision-free route for ${actor.id}`, destination.toArray());
        }
        return path;
    }

    moveActorSafely(actor, previous, proposed) {
        if (
            this.navigation
            && !this.navigation.isSegmentClear(previous, proposed, actor.navigationRadius + 0.02)
        ) {
            proposed.copy(previous);
            return false;
        }
        const obstacles = [...this.actors.values()]
            .filter((other) => other !== actor && other.active)
            .map((other) => other.localBlocker());
        const collided = resolveCircleMovementXZ(
            proposed,
            previous,
            obstacles,
            actor.navigationRadius,
        );
        if (
            this.navigation
            && !this.navigation.isSegmentClear(previous, proposed, actor.navigationRadius + 0.02)
        ) {
            proposed.copy(previous);
            return false;
        }
        return !collided;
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
                ) - a.navigationRadius - b.navigationRadius;
                this.minimumActorClearance = Math.min(this.minimumActorClearance, clearance);
            }
        }
    }

    updateRuntime(delta) {
        for (const sequence of [...this.sequences]) {
            sequence.update(delta);
            if (sequence.complete) this.sequences.delete(sequence);
        }
        for (const actor of this.actors.values()) actor.update(delta);
        this.updateMinimumActorClearance();
    }

    getDynamicObstacles() {
        return [...this.actors.values()].map((actor) => actor.blocker()).filter((entry) => entry.enabled);
    }

    resolvePlayerCollision(current, previous) {
        if (!this.ready || this.disposed) return false;
        return resolveCircleMovementXZ(current, previous, this.getDynamicObstacles(), PLAYER_RADIUS);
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
        this.hud.dispose();
        this.group.removeFromParent();
    }
}

export class MPPExteriorWorkflowDirector extends MPPBaseDirector {
    constructor({ getMccDispatchState = null, onSampleCollected = null, ...options }) {
        super({ ...options, groupName: 'MPP_EXTERIOR_WORKFLOW_RUNTIME' });
        this.getMccDispatchState = getMccDispatchState;
        this.onSampleCollected = onSampleCollected;
        this.installed = false;
        this.installing = false;
        this.started = false;
        this.sampleCollected = false;
        this.gatePosition = null;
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
        this.addProp('tankerSample', createSampleVial());
        this.props.tankerSample.visible = false;
        await actor.character.whenReady();
        if (this.disposed) return false;
        this.installed = true;
        this.installing = false;
        this.ready = true;
        return true;
    }

    startSampling(tanker) {
        if (this.started) return;
        this.started = true;
        tanker.getWorldPosition(_world);
        const tankerPosition = this.root.worldToLocal(_world.clone());
        const actor = this.actors.get('outsideLabTechnician');
        const vial = this.props.tankerSample;
        actor.reset(this.gatePosition, Math.PI);
        const approach = tankerPosition.clone().add(new THREE.Vector3(2.4, 0, 0));
        const sequence = new MPPSequence(this, actor, [
            {
                kind: 'move', path: [this.gatePosition.clone().lerp(approach, 0.45), approach], speed: 1.45,
                label: 'MPP RECEIVING • SAMPLE COLLECTION',
                detail: 'A lab technician is approaching the arrived MCC tanker to draw the intake sample.',
            },
            {
                kind: 'wait', duration: 2, pose: 'Work', faceTarget: tankerPosition,
                onEnd: () => this.attach(actor, vial, new THREE.Vector3(0.24, 1.08, 0.3)),
            },
            {
                kind: 'move', path: [this.gatePosition], speed: 1.35, carrying: true,
                label: 'MPP SAMPLE SEALED',
                detail: 'The technician is carrying the sealed tanker sample into the processing plant.',
            },
        ], () => {
            actor.setActive(false);
            this.sampleCollected = true;
            this.onSampleCollected?.();
            this.setStatus('ENTER THE MPP', 'The intake sample is ready. Enter through the MPP gate to follow laboratory approval.');
        });
        this.sequences.add(sequence);
    }

    update(delta, playerPosition) {
        if (this.disposed) return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        if (!this.installed) {
            void this.install();
            return;
        }
        if (!this.started && this.getMccDispatchState?.()?.state === 'arrived') {
            const tanker = this.root.getObjectByName('MCC_TANKER_DISPATCH_RUNTIME');
            if (tanker) {
                tanker.getWorldPosition(_world);
                if (_world.distanceTo(playerPosition) <= EXTERIOR_START_DISTANCE) this.startSampling(tanker);
                else this.setStatus('MPP INTAKE READY', 'Approach the arrived milk tanker to begin intake sampling.');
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
            status: { ...this.status },
            actors: this.actorDebug(),
        };
    }
}

export class MPPInteriorWorkflowDirector extends MPPBaseDirector {
    constructor({ sampleReady = false, onPackagingComplete = null, ...options }) {
        super({ ...options, groupName: 'MPP_INTERIOR_WORKFLOW_RUNTIME' });
        this.sampleReady = sampleReady;
        this.onPackagingComplete = onPackagingComplete;
        this.labApproved = false;
        this.pumpStarted = false;
        this.packagingStarted = false;
        this.packagingComplete = false;
        this.completedCrates = 0;
        this.packagingDelay = 0;
        this.crates = [];
        this.pouches = [];
        this.cycleTransfers = new Map();
    }

    async init() {
        try {
            // These authored objects are clone sources, not additional stock.
            // Exclude them before navigation is baked so invisible templates
            // neither double the runtime props nor become phantom obstacles.
            for (const name of ['MPP_CRATE_INSTANCE_SOURCE', 'MPP_POUCH_SAMPLE_01']) {
                const source = this.root.getObjectByName(name);
                if (!source) continue;
                source.visible = false;
                source.userData.ignoreCollision = true;
            }
            this.navigation = new InteriorNavigation(this.root);
            this.buildRuntime();
            await Promise.all([...this.actors.values()].map((actor) => actor.character.whenReady()));
            if (this.disposed) return false;
            this.ready = true;
            this.startLabApproval();
            return true;
        } catch (error) {
            console.error('[mpp-workflow] failed to initialize interior sequence', error);
            this.setStatus('MPP WORKFLOW UNAVAILABLE', 'The authored packaging or laboratory objects could not be prepared.');
            return false;
        }
    }

    buildRuntime() {
        const sampleTech = this.createActor('intakeTechnician', {
            profile: 'technician',
            position: INTERIOR.receivingEntry,
        });
        sampleTech.faceInstant(INTERIOR.labDoor);
        const labReceiver = this.createActor('labReceiver', {
            profile: 'supervisor',
            position: INTERIOR.labReceiver,
        });
        labReceiver.faceInstant(INTERIOR.labDoor);
        const pumpTech = this.createActor('pumpTechnician', {
            profile: 'technician',
            position: INTERIOR.pumpTechHome,
        });
        pumpTech.faceInstant(INTERIOR.pumpStation);
        const collector = this.createActor('packagingCollectorFemale', {
            profile: { variant: 'female', top: 0xe9edf2, topSecondary: 0x2b7891, bottom: 0x29465a, accent: 0xe4a43c },
            position: INTERIOR.collectorHome,
        });
        collector.faceInstant(point(5, -4.625));
        const coldWorker = this.createActor('coldStorageWorker', {
            profile: 'worker',
            position: INTERIOR.coldWorkerHome,
        });
        coldWorker.faceInstant(INTERIOR.coldPickup);
        const qaWorker = this.createActor('packagingQaTechnician', {
            profile: 'technician',
            position: INTERIOR.qaHome,
        });
        qaWorker.faceInstant(point(5, -4.625));
        const supervisor = this.createActor('packagingSupervisor', {
            profile: 'supervisor',
            position: point(17.2, -4),
        });
        supervisor.faceInstant(point(13.5, -4.625));
        supervisor.action = 'Inspect';
        for (const actor of [collector, coldWorker, qaWorker, supervisor]) actor.setActive(false);

        const intakeSample = this.addProp('intakeSample', createSampleVial('MPP_RUNTIME_INTAKE_SAMPLE'));
        this.attach(sampleTech, intakeSample, new THREE.Vector3(0.24, 1.08, 0.3));
        const packetSample = this.addProp('packetSample', cloneNamed(this.root, 'MPP_POUCH_SAMPLE_01', 'MPP_RUNTIME_PACKET_SAMPLE'));
        packetSample.visible = false;
        const sampleCarrier = this.addProp('sampleCarrier', createSampleCarrier());
        sampleCarrier.visible = false;
        for (let index = 0; index < 3; index += 1) {
            const crate = this.addProp(`filledCrate${index + 1}`, cloneNamed(this.root, 'MPP_CRATE_INSTANCE_SOURCE', `MPP_RUNTIME_FILLED_CRATE_${index + 1}`));
            crate.visible = false;
            this.crates.push(crate);
        }
        const emptyCrate = this.addProp('emptyCrate', cloneNamed(this.root, 'MPP_CRATE_INSTANCE_SOURCE', 'MPP_RUNTIME_EMPTY_CRATE'));
        emptyCrate.position.copy(INTERIOR.emptyCrateStandby);
        emptyCrate.visible = false;
        this.pouches = INTERIOR.pouchSources.map((position, index) => {
            const pouch = this.addProp(`pouch${index + 1}`, cloneNamed(this.root, 'MPP_POUCH_SAMPLE_01', `MPP_RUNTIME_POUCH_${index + 1}`));
            pouch.position.copy(position);
            pouch.visible = false;
            return pouch;
        });
    }

    startLabApproval() {
        const actor = this.actors.get('intakeTechnician');
        const receiver = this.actors.get('labReceiver');
        const sample = this.props.intakeSample;
        const stages = [
            {
                kind: 'move', path: [INTERIOR.labDoor], navigate: true, speed: 1.5, carrying: true,
                label: 'MPP LAB • INTAKE SAMPLE',
                detail: this.sampleReady
                    ? 'The same outside technician is carrying the sealed tanker sample to the laboratory.'
                    : 'The intake technician is taking the prepared tanker sample to the laboratory.',
            },
            {
                kind: 'wait', duration: 1.2, pose: 'Work', carrying: true, faceTarget: INTERIOR.labReceiver,
                onEnd: () => {
                    this.detach(sample, INTERIOR.labReceiver.clone().add(new THREE.Vector3(0, 1.05, 0.2)));
                    sample.visible = false;
                    actor.carrying = false;
                    receiver.action = 'Operate';
                },
            },
            {
                kind: 'wait', duration: 3.2, pose: 'Inspect', faceTarget: INTERIOR.labReceiver,
                label: 'LAB TESTING IN PROGRESS',
                detail: 'The intake sample is being checked before raw-milk unloading is authorized.',
            },
            {
                kind: 'wait', duration: 1, pose: 'Work', faceTarget: INTERIOR.labReceiver,
                label: 'LAB RESULT • APPROVED',
                detail: 'The tanker batch passed. Reception can now start the hose and raw-receiving motor.',
                onStart: () => {
                    this.labApproved = true;
                    receiver.action = 'Idle';
                },
            },
        ];
        this.sequences.add(new MPPSequence(this, actor, stages, () => {
            actor.setActive(false);
            this.startPumpSequence();
        }));
    }

    startPumpSequence() {
        const actor = this.actors.get('pumpTechnician');
        this.sequences.add(new MPPSequence(this, actor, [
            {
                kind: 'move', path: [INTERIOR.pumpStation], navigate: true, speed: 1.65,
                label: 'RAW RECEIVING AUTHORIZED',
                detail: 'The reception technician is taking the shortest clear route to the hose motor.',
            },
            {
                kind: 'wait', duration: 2, pose: 'Operate', faceTarget: point(63.5, -23),
                label: 'HOSE CONNECTED • MOTOR STARTING',
                detail: 'Approved milk is transferring from the tanker into the raw-receiving line.',
                onStart: () => { this.pumpStarted = true; },
            },
            { kind: 'move', path: [INTERIOR.pumpTechHome], navigate: true, speed: 1.7 },
        ], () => {
            actor.action = 'Sit';
            this.packagingDelay = 3;
            this.setStatus('EXPLORE THE MPP', 'Move toward the packaging area. The next production stage will begin shortly.');
        }));
    }

    pouchTransferStage(pouch, index) {
        const source = INTERIOR.pouchSources[index];
        const destination = INTERIOR.crateFill.clone().add(new THREE.Vector3(
            (index % 2) * 0.24 - 0.12,
            -0.1 + Math.floor(index / 2) * 0.09,
            (index % 3) * 0.12 - 0.12,
        ));
        return {
            kind: 'wait', duration: 0.75, pose: 'Work', faceTarget: source,
            label: `PACKAGING • POUCH ${index + 1}/5`,
            detail: 'Worker 1 is collecting sealed pouches from the line and stacking them in the active crate.',
            onStart: (director, actor, data) => {
                pouch.visible = true;
                pouch.position.copy(source);
                data.start = source.clone();
                data.end = destination;
            },
            onUpdate: (director, actor, progress, data) => {
                const t = smooth(progress);
                pouch.position.lerpVectors(data.start, data.end, t);
                pouch.position.y += Math.sin(Math.PI * t) * 0.22;
            },
        };
    }

    startPackaging() {
        if (this.packagingStarted) return;
        this.packagingStarted = true;
        for (const id of ['packagingCollectorFemale', 'coldStorageWorker', 'packagingQaTechnician', 'packagingSupervisor']) {
            this.actors.get(id).setActive(true);
        }
        this.runPackagingCycle();
    }

    runPackagingCycle() {
        const cycle = this.completedCrates;
        if (cycle >= this.crates.length) {
            this.packagingComplete = true;
            this.onPackagingComplete?.();
            this.setStatus('MPP PACKAGING COMPLETE', 'Exit the MPP. The filled flatbed will wait outside and depart for the Distribution Center with you.');
            return;
        }
        const actor = this.actors.get('packagingCollectorFemale');
        const crate = this.crates[cycle];
        const emptyCrate = this.props.emptyCrate;
        this.resetActor(actor, INTERIOR.collectorHome, point(5, -4.625));
        crate.position.copy(INTERIOR.crateFill);
        crate.visible = true;
        emptyCrate.position.copy(INTERIOR.emptyCrateStandby);
        emptyCrate.visible = true;
        for (const pouch of this.pouches) pouch.visible = false;
        const stages = [
            { kind: 'move', path: [INTERIOR.collectorWork], navigate: true, speed: 1.2 },
            ...this.pouches.map((pouch, index) => this.pouchTransferStage(pouch, index)),
            {
                kind: 'wait', duration: 1, pose: 'Work', faceTarget: INTERIOR.crateFull,
                label: 'CRATE FULL • CHANGEOVER',
                detail: 'Worker 1 slides the filled crate aside and moves the empty crate into the loading position.',
                onUpdate: (director, worker, progress) => {
                    const t = smooth(progress);
                    crate.position.lerpVectors(INTERIOR.crateFill, INTERIOR.crateFull, t);
                    emptyCrate.position.lerpVectors(INTERIOR.emptyCrateStandby, INTERIOR.crateFill, t);
                },
                onEnd: () => {
                    for (const pouch of this.pouches) pouch.visible = false;
                    emptyCrate.visible = false;
                },
            },
            {
                kind: 'move', path: [INTERIOR.collectorHome], navigate: true, speed: 1.25,
                label: 'PACKAGING • TRANSFER LANE CLEAR',
                detail: 'Worker 1 returns to her marked standby point before QA and cold-room pickup begin.',
            },
        ];
        this.sequences.add(new MPPSequence(this, actor, stages, () => {
            this.cycleTransfers.set(cycle, new Set());
            this.startQaTransfer(cycle);
            this.startColdTransfer(cycle);
        }));
    }

    startQaTransfer(cycle) {
        const actor = this.actors.get('packagingQaTechnician');
        const sample = this.props.sampleCarrier;
        this.resetActor(actor, INTERIOR.qaHome, point(5, -4.625));
        this.sequences.add(new MPPSequence(this, actor, [
            {
                kind: 'move', path: [INTERIOR.qaPickup], navigate: true, speed: 1.35, carryRadius: 0.04,
                label: 'PACKAGING QA • SAMPLE PICK',
                detail: 'Worker 3 is taking one sealed packet from the completed crate.',
            },
            {
                kind: 'wait', duration: 0.8, pose: 'Work', faceTarget: INTERIOR.crateFull,
                onEnd: () => this.attach(actor, sample, new THREE.Vector3(0.26, 0.88, 0.34)),
            },
            {
                kind: 'move', path: [INTERIOR.labDoor], navigate: true, speed: 1.8, carrying: true, carryRadius: 0.04,
                label: 'PACKAGING SAMPLE TO LAB',
                detail: 'The sealed packet is protected in a compact sample carrier on the shortest clear route to the laboratory.',
            },
            {
                kind: 'wait', duration: 1.2, pose: 'Work', carrying: true, faceTarget: INTERIOR.labReceiver,
                label: 'PACKAGING SAMPLE HANDED OVER',
                detail: 'Laboratory testing begins on the finished packet while the crate moves to cold storage.',
                onEnd: () => {
                    sample.visible = false;
                    actor.carrying = false;
                },
            },
            { kind: 'move', path: [INTERIOR.qaHome], navigate: true, speed: 1.9 },
        ], () => this.finishCycleTransfer(cycle, 'qa')));
    }

    startColdTransfer(cycle) {
        const actor = this.actors.get('coldStorageWorker');
        const crate = this.crates[cycle];
        const placement = INTERIOR.coldPlacements[cycle];
        const dropPoint = INTERIOR.coldDropPoints[cycle];
        this.resetActor(actor, INTERIOR.coldWorkerHome, INTERIOR.coldPickup);
        this.sequences.add(new MPPSequence(this, actor, [
            {
                kind: 'condition',
                test: () => this.actors.get('packagingQaTechnician').carrying,
            },
            {
                kind: 'move', path: [INTERIOR.coldPickup], navigate: true, speed: 1.35, carryRadius: 0.34,
                label: 'COLD-STORAGE WORKER • CRATE PICKUP',
                detail: 'Worker 2 approaches after the QA technician has cleared the crate pickup lane.',
            },
            {
                kind: 'wait', duration: 0.9, pose: 'Work', faceTarget: INTERIOR.crateFull,
                onEnd: () => this.attach(actor, crate, new THREE.Vector3(0, 0.82, 0.6)),
            },
            {
                kind: 'move', path: [dropPoint], navigate: true, speed: 1.25,
                carrying: true, carryRadius: 0.34,
            },
            {
                kind: 'wait', duration: 1, pose: 'Work', carrying: true, carryRadius: 0.34, faceTarget: placement,
                label: `COLD ROOM • RACK SLOT ${cycle + 1}`,
                detail: 'The detailed blue crate is aligned into a verified empty lower-shelf rack slot.',
                onEnd: () => {
                    this.detach(crate, placement);
                    actor.carrying = false;
                },
            },
            { kind: 'move', path: [INTERIOR.coldWorkerHome], navigate: true, speed: 1.4 },
        ], () => this.finishCycleTransfer(cycle, 'cold')));
    }

    finishCycleTransfer(cycle, transfer) {
        const completed = this.cycleTransfers.get(cycle);
        if (!completed) return;
        completed.add(transfer);
        if (!completed.has('qa') || !completed.has('cold')) return;
        this.cycleTransfers.delete(cycle);
        this.completedCrates += 1;
        this.runPackagingCycle();
    }

    update(delta) {
        if (this.disposed) return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        this.updateRuntime(dt);
        if (this.pumpStarted && !this.packagingStarted && this.sequences.size === 0) {
            this.packagingDelay -= dt;
            if (this.packagingDelay <= 0) this.startPackaging();
        }
    }

    getDebugState() {
        const carrierSize = new THREE.Box3()
            .setFromObject(this.props.sampleCarrier)
            .getSize(new THREE.Vector3());
        const detourRatios = this.routeHistory
            .filter((route) => route.directDistance > 0.01)
            .map((route) => route.plannedDistance / route.directDistance);
        return {
            mode: 'interior-process',
            ready: this.ready,
            sampleReady: this.sampleReady,
            labApproved: this.labApproved,
            pumpStarted: this.pumpStarted,
            packagingStarted: this.packagingStarted,
            packagingComplete: this.packagingComplete,
            completedCrates: this.completedCrates,
            staffing: {
                labTechnicians: 4,
                femaleSupervisors: 2,
                packagingWorkers: 3,
            },
            coldPlacementCount: INTERIOR.coldPlacements.length,
            coldPlacements: INTERIOR.coldPlacements.map((entry) => entry.toArray()),
            coldDropPoints: INTERIOR.coldDropPoints.map((entry) => entry.toArray()),
            sampleCarrierSize: carrierSize.toArray().map((value) => Number(value.toFixed(3))),
            navigation: {
                triangleCount: this.navigation?.triangles.length ?? 0,
                routeCount: this.routeHistory.length,
                failedRouteCount: this.routeHistory.filter((route) => route.points.length === 0).length,
                directRouteCount: this.routeHistory.filter((route) => route.points.length === 1).length,
                maxDetourRatio: Number(Math.max(1, ...detourRatios).toFixed(3)),
                minimumActorClearance: Number.isFinite(this.minimumActorClearance)
                    ? Number(this.minimumActorClearance.toFixed(3))
                    : null,
                routes: this.routeHistory.map((route) => ({ ...route, points: route.points.map((entry) => [...entry]) })),
            },
            status: { ...this.status },
            actors: this.actorDebug(),
        };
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
        hud = new MPPWorkflowHUD(),
        timeScale = 1,
        characterFactory = (options) => new RiggedCharacter(options),
    }) {
        this.getEnvironmentRoot = getEnvironmentRoot;
        this.getRoadNetwork = getRoadNetwork;
        this.loader = loader;
        this.propAssetUrl = propAssetUrl;
        this.hud = hud;
        this.timeScale = timeScale;
        this.characterFactory = characterFactory;
        this.source = null;
        this.truck = null;
        this.driver = null;
        this.route = [];
        this.routeNodeIds = [];
        this.routeIndex = 0;
        this.speed = 0;
        this.state = 'idle';
        this.disposed = false;
        this.crateCount = 0;
    }

    async arm() {
        this.state = 'loading';
        try {
            const gltf = await this.loader.loadAsync(this.propAssetUrl);
            if (this.disposed) return false;
            this.source = gltf.scene;
            this.state = 'waiting-environment';
            this.hud.show('MPP DISPATCH PREPARING', 'The packaged flatbed is being prepared outside the plant.');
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
        const gate = root?.getObjectByName(MPP_GATE);
        const network = this.getRoadNetwork?.();
        if (!root || !gate || !network || !this.source) return false;
        gate.getWorldPosition(_world);
        const start = root.worldToLocal(_world.clone());
        const path = shortestRoadNodePath(network, start, DC_ROAD_APPROACH);
        if (!path?.points?.length) return false;

        const truck = cloneDispatchProp(this.source, 'DC_PROP_FLATBED_TRUCK__ROOT', 'MPP_TO_DC_FLATBED_TRANSIT');
        root.add(truck);
        truck.position.copy(start);
        for (let index = 0; index < 6; index += 1) {
            const crate = cloneDispatchProp(this.source, 'DC_PROP_FILLED_CRATE__ROOT', `MPP_TO_DC_CRATE_${index + 1}`);
            const row = Math.floor(index / 2) + 1;
            const side = index % 2 + 1;
            const slot = truck.getObjectByName(`DC_TRUCK_CRATE_SLOT_${row}_${side}`);
            slot.add(crate);
            crate.position.set(0, 0, 0);
            crate.rotation.set(0, 0, 0);
            this.crateCount += 1;
        }
        this.truck = truck;
        this.driver = this.characterFactory({
            name: 'MPP_RUNTIME_TRANSPORT_DRIVER',
            profile: 'worker',
            scale: 0.82,
            features: true,
        });
        this.driver.group.position.set(-0.42, 0.38, 1.28);
        this.driver.group.rotation.y = Math.PI;
        this.driver.group.userData.ignoreCollision = true;
        truck.add(this.driver.group);
        this.driver.setAnimation('Sit');
        this.routeNodeIds = [...path.ids];
        this.route = [start, ...path.points];
        this.routeIndex = 1;
        this.state = 'waiting-player';
        this.hud.show('FOLLOW THE PACKAGED FLATBED', 'Approach the MPP flatbed. It will follow the defined road toward the Distribution Center.');
        return true;
    }

    faceTarget(target, delta) {
        if (!this.truck) return;
        const heading = Math.atan2(target.x - this.truck.position.x, target.z - this.truck.position.z);
        this.truck.rotation.y = dampAngle(this.truck.rotation.y, heading, 4.5, delta);
    }

    moveToward(target, delta, maxSpeed = 5.2) {
        const dx = target.x - this.truck.position.x;
        const dz = target.z - this.truck.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.8) return true;
        this.faceTarget(target, delta);
        this.speed += (maxSpeed - this.speed) * (1 - Math.exp(-1.3 * delta));
        const step = Math.min(distance, this.speed * delta);
        this.truck.position.x += dx / distance * step;
        this.truck.position.z += dz / distance * step;
        this.truck.position.y = target.y;
        return distance <= step + 0.8;
    }

    beginDeparture() {
        this.state = 'moving-road';
        this.hud.show('FLATBED DEPARTING MPP', 'Follow the truck along the road to the Distribution Center.');
    }

    coldGateTarget(root) {
        const gate = root.getObjectByName(DC_GATE);
        const returnAnchor = root.getObjectByName(DC_RETURN);
        if (!gate || !returnAnchor) return null;
        gate.getWorldPosition(_start);
        returnAnchor.getWorldPosition(_end);
        const outward = _end.clone().sub(_start).setY(0).normalize();
        const targetWorld = _start.clone().addScaledVector(outward, 5);
        const targetLocal = root.worldToLocal(targetWorld);
        return { targetLocal, outward };
    }

    finishAtColdGate(root, targetData) {
        this.truck.name = INBOUND_TRUCK_NAME;
        const heading = Math.atan2(targetData.outward.x, targetData.outward.z);
        _worldQuaternion.setFromAxisAngle(_up, heading);
        root.getWorldQuaternion(_parentQuaternion).invert();
        this.truck.quaternion.copy(_parentQuaternion.multiply(_worldQuaternion));
        this.speed = 0;
        this.state = 'arrived';
        this.hud.show('FLATBED ARRIVED AT DC', 'Approach the Distribution Center gate to begin unloading and delivery fulfilment.');
    }

    update(delta, playerPosition) {
        if (this.disposed || this.state === 'idle' || this.state === 'error') return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        this.driver?.update(dt);
        const root = this.getEnvironmentRoot?.();
        if (!root) return;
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
            if (_world.distanceTo(playerPosition) <= 12) this.beginDeparture();
            return;
        }
        if (this.state === 'moving-road') {
            const target = this.route[this.routeIndex];
            if (!target) {
                this.state = 'waiting-dc-gate';
                this.speed = 0;
                return;
            }
            if (this.moveToward(target, dt, this.routeIndex === this.route.length - 1 ? 3 : 5.4)) this.routeIndex += 1;
            return;
        }
        if (this.state === 'waiting-dc-gate') {
            const targetData = this.coldGateTarget(root);
            if (!targetData) return;
            this.state = 'moving-dc-access';
            this.dcTarget = targetData;
            return;
        }
        if (this.state === 'moving-dc-access' && this.moveToward(this.dcTarget.targetLocal, dt, 3.2)) {
            this.truck.position.copy(this.dcTarget.targetLocal);
            this.finishAtColdGate(root, this.dcTarget);
        }
    }

    truckObstacles() {
        if (!this.truck?.parent) return [];
        this.truck.getWorldPosition(_world);
        this.truck.getWorldDirection(_target).setY(0).normalize();
        return [-2.6, 0, 2.6].map((offset, index) => ({
            id: `mpp-flatbed-${index}`,
            x: _world.x + _target.x * offset,
            z: _world.z + _target.z * offset,
            radius: 1.65,
        }));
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
            routeIndex: this.routeIndex,
            speed: Number(this.speed.toFixed(3)),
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
        disposeObject(this.source);
        this.source = null;
    }
}

export { INBOUND_TRUCK_NAME as MPP_TO_DC_TRUCK_NAME };
