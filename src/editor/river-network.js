import * as THREE from 'three';
import { createNoiseTexture, createWaterMaterial } from '../systems/environment/mountain-river-water.js';
import { curvatureLimits, mitredFrames, offsetRing, signedAreaXZ } from './ribbon-geometry.js';
import { TerrainCarver } from './terrain-carve.js';
import { createRiverbankTextures } from './riverbank-texture.js';
import { fbmXZ } from './river-noise.js';

export const RIVER_DEFAULTS = Object.freeze({
    width: 6,
    bankWidth: 1.25,
    bedDepth: 0.75,
    // How far the water surface sits BELOW the terrain. This is what makes the
    // river read as a cut channel; the terrain is carved back to match so the
    // surface is not hidden under it.
    bankDrop: 0.5,
    waterLift: 0.03,
    wadingDepth: 0.40,
    smooth: 16,
    // 0 reproduces a dead-uniform canal; 1 is maximum procedural variation in
    // width, path and shoreline. See river-noise.js for why it is stable under
    // editing.
    naturalness: 0.5,
    flowSpeed: 0.09,
});

const EPSILON = 1e-5;
// Bank and bed tints. The mud noise map averages ~0.75 and multiplies into
// these, landing on roughly 0x59412f and 0x40362c — the flat colours the bank
// used before it was textured.
const MUD_TINT = 0x76563e;
const BED_TINT = 0x554739;

function disposeGeometry(mesh) {
    mesh.geometry?.dispose();
    mesh.geometry = new THREE.BufferGeometry();
}

function safeNumber(value, fallback, min = -Infinity, max = Infinity) {
    const number = Number(value);
    return Number.isFinite(number) ? THREE.MathUtils.clamp(number, min, max) : fallback;
}

function pathKey(path) {
    return Array.isArray(path) ? path.join('.') : '';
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

function clonePortableTerrainMaterial(source) {
    if (!source?.isMaterial) return null;
    const material = source.clone();
    material.name = `RiverBank_${source.name || source.type}`;
    material.side = THREE.DoubleSide;
    material.vertexColors = true;
    return material;
}

function addVertex(target, point, uv = null, waterData = null, tint = null) {
    const index = target.positions.length / 3;
    target.positions.push(point.x, point.y, point.z);
    if (target.uvs) target.uvs.push(uv?.x ?? point.x * 0.12, uv?.y ?? point.z * 0.12);
    if (target.water) target.water.push(waterData?.x ?? 0.5, waterData?.y ?? 0, 0, 1);
    // A cloned terrain material may declare vertexColors; without a colour
    // attribute every bank vertex multiplies by zero and the trench renders
    // pure black. Terrain here is coloured by COLOR_0 rather than a map, so the
    // cut samples the ground's own colour and darkens it with depth instead of
    // inventing a mud tone beside it.
    if (target.colors) target.colors.push(tint?.[0] ?? 1, tint?.[1] ?? 1, tint?.[2] ?? 1);
    return index;
}

function addQuad(target, a, b, c, d, uvs = null, data = null, tints = null) {
    const start = target.indices.length;
    const ia = addVertex(target, a, uvs?.[0], data?.[0], tints?.[0]);
    const ib = addVertex(target, b, uvs?.[1], data?.[1], tints?.[1]);
    const ic = addVertex(target, c, uvs?.[2], data?.[2], tints?.[2]);
    const id = addVertex(target, d, uvs?.[3], data?.[3], tints?.[3]);
    // The fold clamp resolves tight corners by snapping the inner offset onto
    // the centerline, which collapses the pinched triangles to zero area.
    // Emitting those would leave slivers that z-fight the bank beside them.
    if (Math.abs(signedAreaXZ(a, b, d)) > 1e-9) target.indices.push(ia, ib, id);
    if (Math.abs(signedAreaXZ(b, c, d)) > 1e-9) target.indices.push(ib, ic, id);
    return target.indices.length - start;
}

function addFan(target, center, radius, y, segments = 16, water = false) {
    const centreIndex = addVertex(target, new THREE.Vector3(center.x, y, center.z), new THREE.Vector2(0.5, 0.5), new THREE.Vector2(0.75, 0));
    const ring = [];
    for (let i = 0; i <= segments; i += 1) {
        const angle = i / segments * Math.PI * 2;
        const x = center.x + Math.cos(angle) * radius;
        const z = center.z + Math.sin(angle) * radius;
        ring.push(addVertex(
            target,
            new THREE.Vector3(x, y, z),
            new THREE.Vector2(0.5 + Math.cos(angle) * 0.5, 0.5 + Math.sin(angle) * 0.5),
            water ? new THREE.Vector2(0.18, 0.7) : null,
        ));
    }
    for (let i = 0; i < segments; i += 1) target.indices.push(centreIndex, ring[i], ring[i + 1]);
}

function convexHullXZ(points) {
    const unique = [...new Map(points.map((point) => [`${point.x.toFixed(5)}:${point.z.toFixed(5)}`, point])).values()]
        .sort((a, b) => a.x - b.x || a.z - b.z);
    if (unique.length <= 3) return unique;
    const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
    const lower = [];
    for (const point of unique) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
        lower.push(point);
    }
    const upper = [];
    for (let index = unique.length - 1; index >= 0; index -= 1) {
        const point = unique[index];
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
        upper.push(point);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
}

function addDirectionalJunction(target, hull, y, flowDirection, water = false, scale = 1) {
    if (hull.length < 3) return;
    const center = hull.reduce((sum, point) => sum.add(point), new THREE.Vector3()).multiplyScalar(1 / hull.length);
    center.y = y;
    const direction = flowDirection.clone().setY(0);
    if (direction.lengthSq() < EPSILON) direction.set(0, 0, 1);
    direction.normalize();
    const side = new THREE.Vector3(-direction.z, 0, direction.x);
    const scaledHull = hull.map((point) => center.clone().addScaledVector(point.clone().sub(center).setY(0), scale).setY(y));
    const uvFor = (point) => new THREE.Vector2(point.dot(side) / 8, point.dot(direction) / 8);
    const centerIndex = addVertex(target, center, uvFor(center), water ? new THREE.Vector2(0.94, 0) : null);
    const boundary = scaledHull.map((point) => addVertex(
        target, point, uvFor(point), water ? new THREE.Vector2(0.2, 0.58) : null,
    ));
    for (let index = 0; index < boundary.length; index += 1) {
        target.indices.push(centerIndex, boundary[index], boundary[(index + 1) % boundary.length]);
    }
}

// Nearest-vertex COLOR_0 lookup over a terrain mesh, in world XZ. Terrain here
// is coarse (~12 world units between vertices), so nearest-vertex is as good as
// interpolating and far cheaper. Subsampled so a dense mesh cannot make the
// per-drag rebuild crawl.
function terrainColorSampler(object) {
    const position = object?.geometry?.getAttribute?.('position');
    const color = object?.geometry?.getAttribute?.('color');
    if (!position || !color) return null;
    const step = Math.max(1, Math.floor(position.count / 3000));
    const xs = [];
    const zs = [];
    const rgb = [];
    const point = new THREE.Vector3();
    object.updateMatrixWorld(true);
    for (let i = 0; i < position.count; i += step) {
        point.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(object.matrixWorld);
        xs.push(point.x);
        zs.push(point.z);
        rgb.push(color.getX(i), color.getY(i), color.getZ(i));
    }
    if (!xs.length) return null;
    return (x, z) => {
        let best = Infinity;
        let hit = 0;
        for (let i = 0; i < xs.length; i += 1) {
            const distance = (xs[i] - x) ** 2 + (zs[i] - z) ** 2;
            if (distance < best) { best = distance; hit = i; }
        }
        return [rgb[hit * 3], rgb[hit * 3 + 1], rgb[hit * 3 + 2]];
    };
}

function makeGeometry(data, { water = false } = {}) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
    if (data.uvs) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
    if (water) geometry.setAttribute('color_1', new THREE.Float32BufferAttribute(data.water, 4));
    if (data.colors) geometry.setAttribute('color', new THREE.Float32BufferAttribute(data.colors, 3));
    geometry.setIndex(data.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
}

// BufferGeometry renders every group as a separate draw call, even when many
// non-contiguous groups reference the same material. River generation emits
// ranges in path order because that is the simplest way to build its bands;
// reorder only the triangle indices afterward so all ranges for one material
// become contiguous. Vertex attributes and triangle winding stay untouched.
function batchMaterialGroups(target, sourceGroups, fallbackMaterialIndex = 0) {
    const source = target.indices;
    if (!source.length) return [];

    const ranges = [];
    let coveredUntil = 0;
    const orderedGroups = [...sourceGroups].sort((a, b) => a.start - b.start);
    const addRange = (start, end, materialIndex) => {
        if (end <= start) return;
        ranges.push({
            start,
            end,
            materialIndex: Number.isInteger(materialIndex) ? materialIndex : fallbackMaterialIndex,
        });
    };

    for (const group of orderedGroups) {
        const declaredStart = THREE.MathUtils.clamp(Math.trunc(group.start), 0, source.length);
        const declaredEnd = THREE.MathUtils.clamp(
            declaredStart + Math.max(0, Math.trunc(group.count)),
            declaredStart,
            source.length,
        );
        if (declaredStart > coveredUntil) {
            addRange(coveredUntil, declaredStart, fallbackMaterialIndex);
        }
        const start = Math.max(coveredUntil, declaredStart);
        addRange(start, declaredEnd, group.materialIndex);
        coveredUntil = Math.max(coveredUntil, declaredEnd);
    }
    addRange(coveredUntil, source.length, fallbackMaterialIndex);

    const counts = new Map();
    for (const range of ranges) {
        counts.set(range.materialIndex, (counts.get(range.materialIndex) ?? 0) + range.end - range.start);
    }

    const batchedGroups = [];
    const writeOffsets = new Map();
    let groupStart = 0;
    for (const [materialIndex, count] of [...counts].sort(([a], [b]) => a - b)) {
        batchedGroups.push({ start: groupStart, count, materialIndex });
        writeOffsets.set(materialIndex, groupStart);
        groupStart += count;
    }

    const reordered = new Array(source.length);
    for (const range of ranges) {
        let output = writeOffsets.get(range.materialIndex);
        for (let input = range.start; input < range.end; input += 1) {
            reordered[output] = source[input];
            output += 1;
        }
        writeOffsets.set(range.materialIndex, output);
    }
    target.indices = reordered;
    return batchedGroups;
}

function nodeWidth(node, opts) {
    return safeNumber(node.w, opts.width, 1, 40);
}

function nodeWaterY(node, opts) {
    return node.pos.y - opts.bankDrop + opts.waterLift + safeNumber(node.heightOffset, 0, -10, 10);
}

function lerpRiverSample(a, b, t) {
    return {
        pos: a.pos.clone().lerp(b.pos, t),
        width: THREE.MathUtils.lerp(a.width, b.width, t),
        waterY: THREE.MathUtils.lerp(a.waterY, b.waterY, t),
    };
}

function quadraticRiverSample(a, control, b, t) {
    const ab = lerpRiverSample(a, control, t);
    const bc = lerpRiverSample(control, b, t);
    return lerpRiverSample(ab, bc, t);
}

export class RiverNetwork {
    constructor(root, options = {}, onWarning = () => {}, groundObject = null) {
        this.root = root;
        this.onWarning = onWarning;
        this.groundObject = groundObject?.isMesh ? groundObject : null;
        this.groundPath = this.groundObject ? objectPath(this.root, this.groundObject) : null;
        this.opts = { ...RIVER_DEFAULTS, ...options };
        this.nodes = [];
        this.edges = [];
        this.nextNodeId = 1;
        this.nextEdgeId = 1;
        this.samples = [];
        this.materialClones = [];
        this.carver = new TerrainCarver();

        this.group = new THREE.Group();
        this.group.name = 'SceneEditor_RiverNetwork';
        this.group.userData.sceneEditorOwned = true;
        this.group.userData.isEditorRiverNetwork = true;

        this.waterMaterial = createWaterMaterial({ speed: this.opts.flowSpeed });
        this.waterMaterial.name = 'SceneEditor_River_CozyWater';
        // A flat fill reads as a brown sticker against textured terrain. The
        // bank already carries world-projected XZ UVs (see rebuild), so the
        // same value noise the water uses tiles over it as mud mottling; the
        // base colour is lifted because a map multiplies into it.
        this.mudTexture = createNoiseTexture(64, { monochrome: true });
        this.mudTexture.name = 'SceneEditor_River_MudNoise';
        this.mudTexture.colorSpace = THREE.SRGBColorSpace;
        this.mudMaterial = new THREE.MeshStandardMaterial({
            color: MUD_TINT, map: this.mudTexture, roughnessMap: this.mudTexture, vertexColors: true,
            roughness: 0.98, metalness: 0, side: THREE.DoubleSide,
        });
        this.bedMaterial = new THREE.MeshStandardMaterial({
            color: BED_TINT, map: this.mudTexture, vertexColors: true,
            roughness: 1, metalness: 0, side: THREE.DoubleSide,
        });
        // The visible cut face: silt and gravel at the bank's own tiling scale,
        // tinted per-vertex so its top edge blends into the surrounding ground.
        this.bankTextures = createRiverbankTextures(256);
        this.bankMaterial = new THREE.MeshStandardMaterial({
            name: 'SceneEditor_River_Bank',
            map: this.bankTextures.map, roughnessMap: this.bankTextures.roughnessMap,
            vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide,
        });
        this.shelfMaterial = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });

        this.waterMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.waterMaterial);
        this.bankMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.mudMaterial);
        this.shelfMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.shelfMaterial);
        this.waterMesh.name = 'SceneEditor_River_Water';
        this.bankMesh.name = 'SceneEditor_River_BanksAndBed';
        this.shelfMesh.name = 'SceneEditor_River_WadingShelf';
        this.waterMesh.userData.ignoreCollision = true;
        this.waterMesh.userData.ignoreEditorSelection = true;
        this.shelfMesh.userData.ignoreEditorSelection = true;
        this.shelfMesh.userData.isEditorRiverWadingShelf = true;
        for (const mesh of [this.waterMesh, this.bankMesh, this.shelfMesh]) {
            mesh.userData.sceneEditorOwned = true;
            mesh.userData.isEditorRiverGeometry = true;
            mesh.receiveShadow = mesh !== this.waterMesh;
            this.group.add(mesh);
        }
        root.add(this.group);
    }

    configure(values = {}) {
        const next = {
            width: safeNumber(values.width, this.opts.width, 1, 40),
            bankWidth: safeNumber(values.bankWidth, this.opts.bankWidth, 0.1, 10),
            bedDepth: safeNumber(values.bedDepth, this.opts.bedDepth, 0.05, 10),
            bankDrop: safeNumber(values.bankDrop, this.opts.bankDrop, 0, 4),
            naturalness: safeNumber(values.naturalness, this.opts.naturalness, 0, 1),
            waterLift: safeNumber(values.waterLift, this.opts.waterLift, -1, 2),
            wadingDepth: safeNumber(values.wadingDepth, this.opts.wadingDepth, 0.1, 1),
            smooth: Math.round(safeNumber(values.smooth, this.opts.smooth, 3, 40)),
            flowSpeed: safeNumber(values.flowSpeed, this.opts.flowSpeed, -0.25, 0.25),
        };
        const geometryChanged = ['width', 'bankWidth', 'bedDepth', 'bankDrop', 'waterLift', 'wadingDepth', 'smooth', 'naturalness']
            .some((key) => next[key] !== this.opts[key]);
        Object.assign(this.opts, next);
        this.waterMaterial.uniforms.uSpeed.value = this.opts.flowSpeed;
        if (geometryChanged) this.rebuild();
    }

    addNode(position, terrain = null) {
        const node = {
            id: this.nextNodeId++,
            pos: position.clone(),
            terrainPath: this.groundPath ? [...this.groundPath] : null,
            materialIndex: Number.isInteger(terrain?.materialIndex) ? terrain.materialIndex : 0,
        };
        this.nodes.push(node);
        return node;
    }

    connect(a, b, bankStyle = 'muddy', terrain = null) {
        if (!a || !b || a === b) return null;
        const existing = this.edges.find((edge) =>
            (edge.a === a.id && edge.b === b.id) || (edge.a === b.id && edge.b === a.id));
        if (existing) return existing;
        const edge = {
            id: this.nextEdgeId++, a: a.id, b: b.id,
            bankStyle: bankStyle === 'terrain' ? 'terrain' : 'muddy',
            terrainPath: this.groundPath ? [...this.groundPath] : null,
            materialIndex: Number.isInteger(terrain?.materialIndex) ? terrain.materialIndex : (b.materialIndex ?? 0),
        };
        this.edges.push(edge);
        return edge;
    }

    nodeById(id) { return this.nodes.find((node) => node.id === id) ?? null; }
    edgeById(id) { return this.edges.find((edge) => edge.id === id) ?? null; }
    incident(node) { return this.edges.filter((edge) => edge.a === node.id || edge.b === node.id); }
    degree(node) { return this.incident(node).length; }

    deleteNode(node) {
        this.nodes = this.nodes.filter((candidate) => candidate !== node);
        this.edges = this.edges.filter((edge) => edge.a !== node.id && edge.b !== node.id);
        this.rebuild();
    }

    nearestNode(point, radius = 2.5) {
        let result = null;
        let best = radius * radius;
        for (const node of this.nodes) {
            const distance = node.pos.distanceToSquared(point);
            if (distance <= best) { best = distance; result = node; }
        }
        return result;
    }

    nearestEdge(point, radius = 3) {
        let result = null;
        let best = radius * radius;
        for (const sample of this.samples) {
            const dx = sample.b.x - sample.a.x;
            const dz = sample.b.z - sample.a.z;
            const denominator = dx * dx + dz * dz;
            const t = denominator > EPSILON
                ? THREE.MathUtils.clamp(((point.x - sample.a.x) * dx + (point.z - sample.a.z) * dz) / denominator, 0, 1)
                : 0;
            const closestX = THREE.MathUtils.lerp(sample.a.x, sample.b.x, t);
            const closestZ = THREE.MathUtils.lerp(sample.a.z, sample.b.z, t);
            const distance = (closestX - point.x) ** 2 + (closestZ - point.z) ** 2;
            if (distance <= best) { best = distance; result = this.edgeById(sample.edgeId); }
        }
        return result;
    }

    branchEdges(startEdge) {
        if (!startEdge) return [];
        const found = new Map([[startEdge.id, startEdge]]);
        const walk = (nodeId, previousEdgeId) => {
            let currentNode = this.nodeById(nodeId);
            let previous = previousEdgeId;
            while (currentNode && this.degree(currentNode) === 2) {
                const next = this.incident(currentNode).find((edge) => edge.id !== previous);
                if (!next || found.has(next.id)) break;
                found.set(next.id, next);
                previous = next.id;
                currentNode = this.nodeById(next.a === currentNode.id ? next.b : next.a);
            }
        };
        walk(startEdge.a, startEdge.id);
        walk(startEdge.b, startEdge.id);
        return [...found.values()];
    }

    reverseBranch(startEdge) {
        for (const edge of this.branchEdges(startEdge)) [edge.a, edge.b] = [edge.b, edge.a];
        this.rebuild();
    }

    setBranchBankStyle(startEdge, style) {
        for (const edge of this.branchEdges(startEdge)) edge.bankStyle = style === 'terrain' ? 'terrain' : 'muddy';
        this.rebuild();
    }

    tangent(node, towardNode) {
        const incident = this.incident(node);
        const direction = towardNode.pos.clone().sub(node.pos).setY(0);
        if (direction.lengthSq() < EPSILON) return direction;
        direction.normalize();
        if (incident.length !== 2) return direction;
        const neighbours = incident
            .map((edge) => this.nodeById(edge.a === node.id ? edge.b : edge.a))
            .filter(Boolean);
        if (neighbours.length !== 2) return direction;
        const d1 = neighbours[0].pos.clone().sub(node.pos).setY(0).normalize();
        const d2 = neighbours[1].pos.clone().sub(node.pos).setY(0).normalize();
        const difference = d1.clone().sub(d2);
        // |d1 - d2| is 2 through a straight run and falls to 0 at a hairpin.
        // Normalising it away gave every corner a full-length tangent, so the
        // Keep the junction direction conservative: a full-length tangent at a
        // near reversal can extend a junction patch beyond the ribbon it joins.
        const sharpness = THREE.MathUtils.clamp(difference.length() / 2, 0.28, 1);
        const tangent = difference.normalize();
        if (tangent.dot(direction) < 0) tangent.negate();
        return tangent.lengthSq() > EPSILON ? tangent.multiplyScalar(sharpness) : direction;
    }

    sampleEdge(edge) {
        const emitted = this.samples.filter((sample) => sample.edgeId === edge?.id);
        if (emitted.length) {
            const points = emitted.map((sample) => ({
                pos: sample.a.clone(),
                width: sample.widthA,
                waterY: sample.a.y,
            }));
            const last = emitted.at(-1);
            points.push({ pos: last.b.clone(), width: last.widthB, waterY: last.b.y });
            return points;
        }

        // Before the first rebuild there is no emitted centerline to select.
        // A straight fallback is sufficient for that transient state.
        const a = this.nodeById(edge?.a);
        const b = this.nodeById(edge?.b);
        if (!a || !b) return [];
        return [
            { pos: a.pos.clone(), width: nodeWidth(a, this.opts), waterY: nodeWaterY(a, this.opts) },
            { pos: b.pos.clone(), width: nodeWidth(b, this.opts), waterY: nodeWaterY(b, this.opts) },
        ];
    }

    terrainMaterial(edge) {
        if (edge.bankStyle !== 'terrain') return { material: this.mudMaterial, key: 'muddy', object: null };
        const object = this.groundObject;
        const materials = Array.isArray(object?.material) ? object.material : [object?.material];
        const source = materials[edge.materialIndex ?? 0];
        const material = clonePortableTerrainMaterial(source);
        if (!object?.isMesh || !material) {
            this.onWarning('The designated "Ground" material is unavailable; using Muddy banks.');
            return { material: this.mudMaterial, key: 'muddy', object: null };
        }
        this.materialClones.push(material);
        return { material, key: `terrain:${pathKey(this.groundPath)}:${edge.materialIndex ?? 0}`, object };
    }

    // Maximal runs of edges joined by degree-two nodes, each ordered end to end.
    // Extruding a whole chain as one ribbon is what keeps the cross-section
    // continuous through a node: a per-edge ribbon has to guess the tangent at
    // its own endpoint from a one-sided secant, and two edges meeting there
    // guess differently (7 degrees on a gentle bend, 47 on a sharp short one),
    // which tears the bank open into a wedge.
    chains() {
        const visited = new Set();
        const result = [];
        for (const edge of this.edges) {
            if (visited.has(edge.id)) continue;
            visited.add(edge.id);
            const list = [edge];
            const extend = (fromNodeId, push) => {
                let node = this.nodeById(fromNodeId);
                let previous = list[push === 'end' ? list.length - 1 : 0];
                while (node && this.degree(node) === 2) {
                    const next = this.incident(node).find((candidate) => candidate.id !== previous.id);
                    if (!next || visited.has(next.id)) break;
                    visited.add(next.id);
                    if (push === 'end') list.push(next); else list.unshift(next);
                    previous = next;
                    node = this.nodeById(next.a === node.id ? next.b : next.a);
                }
            };
            extend(edge.b, 'end');
            extend(edge.a, 'start');
            result.push(this.orientChain(list));
        }
        return result;
    }

    // Walk an ordered edge run from one endpoint, recording which edges are
    // traversed against their own a -> b direction. If most are, flip the whole
    // chain so that reversing a branch's edges still reverses its visual flow.
    orientChain(list) {
        // Free end of the first edge: whichever of its nodes the second edge
        // does not also touch.
        const startNode = (edges) => {
            const [first, second] = edges;
            if (!second) return first.a;
            return (first.a === second.a || first.a === second.b) ? first.b : first.a;
        };
        const walk = (edges) => {
            let current = startNode(edges);
            return edges.map((edge) => {
                const reversed = edge.b === current;
                current = reversed ? edge.a : edge.b;
                return { edge, reversed };
            });
        };
        const forward = walk(list);
        if (forward.filter((entry) => entry.reversed).length * 2 <= forward.length) return forward;
        return walk([...list].reverse());
    }

    // One chain-level quadratic Bézier spline. Endpoints and tributary
    // junctions remain exact anchors, while degree-two authored nodes become
    // off-curve controls. Consecutive curves meet at edge midpoints:
    //
    //   endpoint -> midpoint -> control -> midpoint -> ... -> endpoint
    //
    // At every midpoint the outgoing and incoming derivatives are the same
    // half-edge vector, so the centerline is C1 continuous instead of being
    // forced through a corner. Sampling the complete chain here also keeps the
    // ribbon frames and longitudinal texture coordinate continuous.
    chainPoints(oriented) {
        if (!oriented.length) return { points: [], segmentEdges: [], nodeIndices: [] };

        const edges = oriented.map(({ edge }) => edge);
        const controls = [];
        for (let index = 0; index < oriented.length; index += 1) {
            const { edge, reversed } = oriented[index];
            const from = this.nodeById(reversed ? edge.b : edge.a);
            const to = this.nodeById(reversed ? edge.a : edge.b);
            if (!from || !to) return { points: [], segmentEdges: [], nodeIndices: [] };
            if (!controls.length) controls.push(from);
            controls.push(to);
        }

        const controlSamples = controls.map((node) => ({
            pos: node.pos.clone(),
            width: nodeWidth(node, this.opts),
            waterY: nodeWaterY(node, this.opts),
        }));
        const points = [];
        const segmentEdges = [];
        // These are curve-piece boundaries rather than authored nodes. The
        // naturalness pass tapers to zero there with a zero derivative, keeping
        // each Bézier join smooth and edits local to neighbouring controls.
        const nodeIndices = [0];
        const spacing = Math.max(0.6, 24 / this.opts.smooth);

        const append = (evaluate, lengthEstimate, edgeAt, { even = false } = {}) => {
            let divisions = Math.max(1, Math.ceil(lengthEstimate / spacing));
            if (even) {
                divisions = Math.max(2, divisions);
                if (divisions % 2) divisions += 1;
            }
            if (!points.length) points.push(evaluate(0));
            for (let index = 1; index <= divisions; index += 1) {
                const t = index / divisions;
                segmentEdges.push(edgeAt((index - 0.5) / divisions));
                points.push(evaluate(t));
            }
            nodeIndices.push(points.length - 1);
        };

        if (controlSamples.length === 2) {
            const [a, b] = controlSamples;
            append((t) => lerpRiverSample(a, b, t), a.pos.distanceTo(b.pos), () => edges[0]);
            return { points, segmentEdges, nodeIndices };
        }

        const firstMidpoint = lerpRiverSample(controlSamples[0], controlSamples[1], 0.5);
        append(
            (t) => lerpRiverSample(controlSamples[0], firstMidpoint, t),
            controlSamples[0].pos.distanceTo(firstMidpoint.pos),
            () => edges[0],
        );

        for (let index = 1; index < controlSamples.length - 1; index += 1) {
            const entry = lerpRiverSample(controlSamples[index - 1], controlSamples[index], 0.5);
            const control = controlSamples[index];
            const exit = lerpRiverSample(controlSamples[index], controlSamples[index + 1], 0.5);
            const lengthEstimate = entry.pos.distanceTo(control.pos) + control.pos.distanceTo(exit.pos);
            append(
                (t) => quadraticRiverSample(entry, control, exit, t),
                lengthEstimate,
                (t) => (t < 0.5 ? edges[index - 1] : edges[index]),
                { even: true },
            );
        }

        const last = controlSamples.length - 1;
        const lastMidpoint = lerpRiverSample(controlSamples[last - 1], controlSamples[last], 0.5);
        append(
            (t) => lerpRiverSample(lastMidpoint, controlSamples[last], t),
            lastMidpoint.pos.distanceTo(controlSamples[last].pos),
            () => edges.at(-1),
        );

        return { points, segmentEdges, nodeIndices };
    }

    // --- procedural naturalness ------------------------------------------
    // Widen and narrow the channel along its length, and let depth follow
    // inversely so wide stretches read as shallow riffles and narrow ones as
    // deeper pools. Sampled by world position, so this is stable when nodes
    // move: see river-noise.js.
    applyWidthWander(points) {
        const strength = this.opts.naturalness;
        for (const sample of points) {
            if (strength <= 0) { sample.depthScale = 1; continue; }
            const wobble = fbmXZ(sample.pos.x, sample.pos.z, 0.09, 1301, 3);
            const scale = THREE.MathUtils.clamp(1 + strength * 0.4 * wobble, 0.6, 1.4);
            sample.width *= scale;
            // Wide and shallow, or narrow and deep. Clamped tighter than the
            // width so the bed can never surface through the water.
            sample.depthScale = THREE.MathUtils.clamp(2 - scale, 0.75, 1.3);
        }
    }

    // Add stable small-scale drift to the Bézier base curve. It tapers to zero
    // with a zero derivative at curve-piece boundaries, preserving the smooth
    // joins and keeping a moved control's effect in its own neighbourhood.
    applyMeander(points, nodeIndices) {
        const strength = this.opts.naturalness;
        if (strength <= 0 || points.length < 3 || nodeIndices.length < 2) return;
        // Perpendiculars come from the UNMEANDERED path, captured before
        // anything moves, so the offset cannot feed back on itself.
        const base = points.map((sample) => sample.pos.clone());
        const offsets = new Array(points.length).fill(0);

        for (let span = 0; span < nodeIndices.length - 1; span += 1) {
            const from = nodeIndices[span];
            const to = nodeIndices[span + 1];
            if (to - from < 2) continue;
            const spanLength = base[from].distanceTo(base[to]);
            if (spanLength < EPSILON) continue;
            // A river cannot meander across a distance barely longer than it is
            // wide, and a real creek that short does not. Amplitude is zero at
            // or below 2 channel widths of run and reaches full strength at 6.
            // Without this one
            // 20-unit test river (9.9-unit arms on an 8.5-wide channel) drags
            // the coefficient down 7x for every other river on the map.
            const channelWidth = Math.max(points[from].width, EPSILON);
            const room = THREE.MathUtils.clamp(spanLength / (channelWidth * 4) - 0.5, 0, 1);
            if (room <= 0) continue;
            // A sine bulge of amplitude A over span L peaks at curvature
            // A*PI^2/L^2, i.e. radius L^2/(A*PI^2). Cap A so that radius stays
            // above the outer bank, or meander reintroduces the shard
            // artifacts that tight bends used to produce.
            const minRadius = this.opts.width * 0.5 + this.opts.bankWidth;
            const curvatureCap = (spanLength * spanLength) / (Math.PI * Math.PI * Math.max(minRadius, EPSILON));
            for (let i = from + 1; i < to; i += 1) {
                const t = (i - from) / (to - from);
                const taper = Math.sin(Math.PI * t) ** 2;
                const amplitude = strength * room * Math.min(
                    0.22 * spanLength,
                    2 * points[i].width,
                    curvatureCap,
                );
                offsets[i] = amplitude * taper * fbmXZ(base[i].x, base[i].z, 0.02, 7717, 2);
            }
        }

        for (let i = 1; i < points.length - 1; i += 1) {
            if (!offsets[i]) continue;
            const previous = base[Math.max(0, i - 1)];
            const next = base[Math.min(base.length - 1, i + 1)];
            const tx = next.x - previous.x;
            const tz = next.z - previous.z;
            const length = Math.hypot(tx, tz);
            if (length < EPSILON) continue;
            points[i].pos.x += (-tz / length) * offsets[i];
            points[i].pos.z += (tx / length) * offsets[i];
        }
    }

    rebuild() {
        this.waterMesh.geometry.dispose();
        this.bankMesh.geometry.dispose();
        this.shelfMesh.geometry.dispose();
        for (const material of this.materialClones) material.dispose();
        this.materialClones.length = 0;
        this.samples.length = 0;
        if (!this.edges.length) {
            // Disposing frees the GPU buffers but leaves them attached, so
            // clearing a river used to leave its geometry on screen.
            this.waterMesh.geometry = new THREE.BufferGeometry();
            this.bankMesh.geometry = new THREE.BufferGeometry();
            this.shelfMesh.geometry = new THREE.BufferGeometry();
            this.bankMesh.material = this.mudMaterial;
            return;
        }

        const water = { positions: [], uvs: [], water: [], indices: [] };
        const shelf = { positions: [], uvs: [], indices: [] };
        const bank = { positions: [], uvs: [], colors: [], indices: [] };
        const bankMaterials = [this.mudMaterial, this.bedMaterial, this.bankMaterial];
        const materialIndexByKey = new Map([['muddy', 0], ['bed', 1], ['bank', 2]]);
        const BANK_SURFACE = 2;
        const terrainMaterialCache = new Map();
        const groups = [];

        // Resolve (and cache) the bank surface for an edge, returning both the
        // material group index and the terrain object collision needs.
        const surfaceFor = (edge) => {
            const key = edge.bankStyle === 'terrain'
                ? `terrain:${pathKey(this.groundPath)}:${edge.materialIndex ?? 0}`
                : 'muddy';
            let terrain = terrainMaterialCache.get(key);
            if (!terrain) {
                terrain = this.terrainMaterial(edge);
                terrainMaterialCache.set(key, terrain);
            }
            let index = materialIndexByKey.get(terrain.key);
            if (index == null) {
                index = bankMaterials.length;
                materialIndexByKey.set(terrain.key, index);
                bankMaterials.push(terrain.material);
            }
            return { terrain, index };
        };

        // One colour sampler per terrain mesh, reused across every chain.
        this.root.updateMatrixWorld(true);
        const worldPoint = new THREE.Vector3();
        const samplerCache = new Map();
        const samplerFor = (edge) => {
            const object = surfaceFor(edge).terrain.object ?? this.groundObject;
            if (!object?.isMesh) return null;
            if (!samplerCache.has(object)) samplerCache.set(object, terrainColorSampler(object));
            return samplerCache.get(object);
        };

        const edgeDrop = (factor) => THREE.MathUtils.smoothstep(Math.abs(factor), 0.55, 1) * 0.035;
        const waterData = (factor) => new THREE.Vector2(
            THREE.MathUtils.lerp(0.14, 0.94, 1 - Math.abs(factor)),
            THREE.MathUtils.smoothstep(Math.abs(factor), 0.72, 1) * 0.72,
        );
        const shelfMargin = Math.min(0.45, this.opts.bankWidth * 0.35);
        const waterColumns = [-1, -0.72, 0, 0.72, 1];

        for (const oriented of this.chains()) {
            const { points, segmentEdges, nodeIndices } = this.chainPoints(oriented);
            if (points.length < 2) continue;

            this.applyWidthWander(points);
            this.applyMeander(points, nodeIndices);

            const centers = points.map((sample) => sample.pos);
            const frames = mitredFrames(centers);
            const halfWidth = points.map((sample) => sample.width * 0.5);
            const waterY = points.map((sample) => sample.waterY);
            const groundY = points.map((sample) => sample.pos.y);
            const bedY = waterY.map((y, i) => y - this.opts.bedDepth * (points[i].depthScale ?? 1));

            // Every ring shares one mitred frame set, so all of them stay
            // registered with each other and with the water across a node.
            //
            // Each side is also capped by the local turn radius, or the inside
            // of a tight bend folds through itself. Clamping each ring to that
            // cap independently collapses several rings onto the same radius,
            // and the bands between them vanish as degenerate quads — a hole
            // straight through the bank. Scaling the whole cross-section by one
            // factor instead keeps the rings distinct and their spacing
            // proportional, so the channel narrows but never tears.
            const apronMargin = Math.max(0.7, (this.opts.width * 0.5 + this.opts.bankWidth) * 0.4);
            const limits = curvatureLimits(centers);
            // The cap bounds the FINAL offset, and offsetRing multiplies radius
            // by the mitre stretch, so divide it out here.
            const capAt = (i, side) => limits[i][side] * 0.98 / Math.max(frames[i].miter, 1e-6);
            // Only the BANK is capped. Its outer edge meets the terrain, so a
            // fold there drags bank material across the channel. The water and
            // the wading shelf are single flat surfaces: where a tight bend
            // makes them overlap themselves the result is identical pixels and
            // identical collision, whereas capping them necks the channel shut
            // at the apex and exposes the bed underneath as a brown bowtie.
            const nestedRings = (radiusFns, heightFns, cap = true) => radiusFns.map((radiusAt, level) => ({
                left: offsetRing(centers, frames, (i) => (cap ? Math.min(radiusAt(i), capAt(i, 'left')) : radiusAt(i)), heightFns[level]),
                right: offsetRing(centers, frames, (i) => -(cap ? Math.min(radiusAt(i), capAt(i, 'right')) : radiusAt(i)), heightFns[level]),
            }));
            const ringPair = (radiusAt, heightAt, cap = true) => nestedRings([radiusAt], [heightAt], cap)[0];

            const waterMagnitudes = [...new Set(waterColumns.map(Math.abs))].filter((f) => f > 0).sort((a, b) => b - a);
            const waterPairs = nestedRings(
                waterMagnitudes.map((f) => (i) => f * halfWidth[i]),
                waterMagnitudes.map((f) => (i) => waterY[i] - edgeDrop(f)),
                false,
            );
            const waterRings = new Map();
            waterRings.set(0, offsetRing(centers, frames, () => 0, (i) => waterY[i] - edgeDrop(0)));
            waterMagnitudes.forEach((magnitude, level) => {
                waterRings.set(-magnitude, waterPairs[level].left);
                waterRings.set(magnitude, waterPairs[level].right);
            });

            const shelfRing = ringPair((i) => halfWidth[i] + shelfMargin, (i) => waterY[i] - this.opts.wadingDepth, false);

            // Trench profile. The terrain is cut back to the trench mouth, and
            // the surface then slopes down to the waterline and on to the bed.
            // Nothing is drawn above the terrain any more: the raised mud
            // shoulder that used to ring every river is gone, so terrain runs
            // straight into the water.
            //
            // Ring 0 is a flat apron tucked just under the terrain. The carve
            // subdivides only until the discarded pieces are small relative to
            // the corridor, so the cut edge is ragged by up to that size; the
            // apron reaches past it and sits below ground, letting the terrain
            // lip overlap it instead of leaving a sawtooth gap.
            const mouth = (i) => halfWidth[i] + this.opts.bankWidth;
            const bankRadius = [
                (i) => mouth(i) + apronMargin,
                mouth,
                (i) => halfWidth[i] + this.opts.bankWidth * 0.45,
                (i) => halfWidth[i],
                (i) => halfWidth[i] * 0.72,
            ];
            const bankHeight = [
                (i) => groundY[i] - 0.02,
                (i) => groundY[i] - 0.02,
                (i) => THREE.MathUtils.lerp(groundY[i], waterY[i], 0.62),
                // Flush with the water's own dropped edge. Standing 18mm proud
                // of it drew a hairline lip along the whole bank and z-fought
                // the surface at grazing angles.
                (i) => waterY[i] - edgeDrop(1),
                (i) => bedY[i],
            ];
            // The upper cut keeps the terrain's own surface, so the bank reads
            // as the same ground continuing down rather than a foreign strip
            // beside it; only the last stretch before the water turns to silt,
            // which is what actually gives a shoreline. Per band, per edge:
            // blend = how far toward the bank texture's own colour, shade =
            // how much darker with depth.
            const bandTints = [
                [[0, 1.00], [0, 1.00]],       // apron, buried under the terrain lip
                [[0, 1.00], [0, 0.96]],       // upper slope: still the ground
                [[0.80, 1.00], [0.95, 0.94]], // shoreline: ground gives way to silt
                [[0.95, 0.90], [0.95, 0.62]], // below the waterline: wet silt
            ];
            // Ground colour under each cross-section, so the cut continues the
            // terrain's own colouring rather than introducing a mud band.
            const groundTint = centers.map((center, i) => {
                const edge = segmentEdges[Math.min(i, segmentEdges.length - 1)];
                const sampler = samplerFor(edge);
                if (!sampler) return [1, 1, 1];
                worldPoint.copy(center).applyMatrix4(this.root.matrixWorld);
                return sampler(worldPoint.x, worldPoint.z);
            });
            const tintAt = (band, edge, i) => {
                const ground = groundTint[i];
                const [blend, shade] = bandTints[band][edge];
                return [
                    THREE.MathUtils.lerp(ground[0], 1, blend) * shade,
                    THREE.MathUtils.lerp(ground[1], 1, blend) * shade,
                    THREE.MathUtils.lerp(ground[2], 1, blend) * shade,
                ];
            };
            const bankRings = nestedRings(bankRadius, bankHeight);
            // A corner brings two arms of the channel close enough that the bank
            // of one lands on the water of the OTHER — the per-cross-section cap
            // cannot see that, because each vertex is correctly placed relative
            // to its own sample. Push every ABOVE-water bank vertex back out to
            // the water's edge, measured against the whole centerline. Ring 4 is
            // submerged, where overlap is hidden by opaque water.
            const nearestOnCentreline = (x, z) => {
                let best = Infinity;
                let bx = x;
                let bz = z;
                for (let k = 0; k < centers.length - 1; k += 1) {
                    const ax = centers[k].x, az = centers[k].z;
                    const ex = centers[k + 1].x - ax, ez = centers[k + 1].z - az;
                    const lengthSq = ex * ex + ez * ez;
                    const t = lengthSq > EPSILON
                        ? THREE.MathUtils.clamp(((x - ax) * ex + (z - az) * ez) / lengthSq, 0, 1)
                        : 0;
                    const px = ax + ex * t, pz = az + ez * t;
                    const distance = (px - x) ** 2 + (pz - z) ** 2;
                    if (distance < best) { best = distance; bx = px; bz = pz; }
                }
                return { distance: Math.sqrt(best), x: bx, z: bz };
            };
            // Push a little past the water's edge: vertices land exactly on the
            // boundary but the straight edge between two of them sags inside it.
            const channelRadius = Math.max(...halfWidth) * 1.02 + 0.06;
            for (let level = 0; level < bankRings.length - 1; level += 1) {
                for (const ring of [bankRings[level].left, bankRings[level].right]) {
                    for (const vertex of ring) {
                        const near = nearestOnCentreline(vertex.x, vertex.z);
                        if (near.distance >= channelRadius || near.distance < EPSILON) continue;
                        const scale = channelRadius / near.distance;
                        vertex.x = near.x + (vertex.x - near.x) * scale;
                        vertex.z = near.z + (vertex.z - near.z) * scale;
                    }
                }
            }

            // Break the shoreline off a perfect parallel offset: small coves
            // and points. Outward only, so the water edge can never move INTO
            // the channel, and applied to the water column and the bank's
            // waterline ring together so the two stay welded.
            //
            // This MUST run after the containment pass, not before it.
            // Containment touches bankRings and never waterRings, so a jittered
            // corner vertex whose global nearest-centreline distance shrinks
            // gets scaled by containment while the water column beside it does
            // not — which breaks the weld at the sharpest corner and regressed
            // bank-over-water to 1.05% / 1.21% against a 1% cap.
            if (this.opts.naturalness > 0) {
                const jitterFor = (seed) => centers.map((centre, i) => {
                    const amplitude = this.opts.naturalness * 0.15 * halfWidth[i];
                    return amplitude * (0.5 + 0.5 * fbmXZ(centre.x, centre.z, 0.09, seed, 2));
                });
                const leftJitter = jitterFor(4211);
                const rightJitter = jitterFor(9187);
                const nudge = (ring, jitter, sign) => {
                    if (!ring) return;
                    for (let i = 0; i < ring.length; i += 1) {
                        ring[i].x += frames[i].normal.x * jitter[i] * sign;
                        ring[i].z += frames[i].normal.z * jitter[i] * sign;
                    }
                };
                nudge(waterRings.get(-1), leftJitter, 1);
                nudge(bankRings[3].left, leftJitter, 1);
                nudge(waterRings.get(1), rightJitter, -1);
                nudge(bankRings[3].right, rightJitter, -1);
            }

            // Exact outer reach of the trench mouth, including the miter stretch
            // at corners. The terrain cut and the collision corridor both use
            // this, so neither can leave a lip poking into the trench. Measured
            // on ring 1, not the apron, so the apron stays buried.
            const outerReach = centers.map((center, i) => Math.max(
                Math.hypot(bankRings[1].left[i].x - center.x, bankRings[1].left[i].z - center.z),
                Math.hypot(bankRings[1].right[i].x - center.x, bankRings[1].right[i].z - center.z),
            ));

            let distance = 0;
            for (let index = 0; index < points.length - 1; index += 1) {
                const edge = segmentEdges[index];
                if (!edge) continue;
                const segmentLength = centers[index].distanceTo(centers[index + 1]);
                if (segmentLength < EPSILON) continue;
                const { terrain, index: surfaceIndex } = surfaceFor(edge);
                const uv0 = distance / 8;
                const uv1 = (distance + segmentLength) / 8;

                for (let column = 0; column < waterColumns.length - 1; column += 1) {
                    const f0 = waterColumns[column];
                    const f1 = waterColumns[column + 1];
                    const r0 = waterRings.get(f0);
                    const r1 = waterRings.get(f1);
                    addQuad(water, r0[index], r0[index + 1], r1[index + 1], r1[index],
                        [
                            new THREE.Vector2((f0 + 1) * 0.5, uv0), new THREE.Vector2((f0 + 1) * 0.5, uv1),
                            new THREE.Vector2((f1 + 1) * 0.5, uv1), new THREE.Vector2((f1 + 1) * 0.5, uv0),
                        ],
                        [waterData(f0), waterData(f0), waterData(f1), waterData(f1)]);
                }

                addQuad(shelf,
                    shelfRing.left[index], shelfRing.left[index + 1],
                    shelfRing.right[index + 1], shelfRing.right[index]);

                for (let level = 0; level < bankRings.length - 1; level += 1) {
                    const inner = bankRings[level];
                    const outer = bankRings[level + 1];
                    const i0 = tintAt(level, 0, index);
                    const i1 = tintAt(level, 0, index + 1);
                    const o0 = tintAt(level, 1, index);
                    const o1 = tintAt(level, 1, index + 1);
                    const bandStart = bank.indices.length;
                    addQuad(bank, inner.left[index], inner.left[index + 1], outer.left[index + 1], outer.left[index],
                        null, null, [i0, i1, o1, o0]);
                    addQuad(bank, outer.right[index], outer.right[index + 1], inner.right[index + 1], inner.right[index],
                        null, null, [o0, o1, i1, i0]);
                    // Bands 0-1 are the buried apron and the upper cut, which
                    // stay on the terrain surface so the bank matches the ground
                    // it came from. Only the shoreline bands turn to silt.
                    groups.push({
                        start: bandStart,
                        count: bank.indices.length - bandStart,
                        materialIndex: level <= 1 ? surfaceIndex : BANK_SURFACE,
                    });
                }

                const bed = bankRings.at(-1);
                const bedStart = bank.indices.length;
                const b0 = tintAt(bandTints.length - 1, 1, index);
                const b1 = tintAt(bandTints.length - 1, 1, index + 1);
                addQuad(bank, bed.left[index], bed.left[index + 1], bed.right[index + 1], bed.right[index],
                    null, null, [b0, b1, b1, b0]);
                groups.push({ start: bedStart, count: bank.indices.length - bedStart, materialIndex: 1 });

                this.samples.push({
                    edgeId: edge.id,
                    a: centers[index].clone().setY(waterY[index]),
                    b: centers[index + 1].clone().setY(waterY[index + 1]),
                    widthA: points[index].width, widthB: points[index + 1].width,
                    // MIN, not max: the corridor is a capsule, so a radius taken
                    // from the wider end sweeps a disc past where the mitred and
                    // curvature-clamped ribbon actually reaches, and the carve
                    // then removes terrain nothing covers -- a hole straight to
                    // the sky on the inside of a bend. Under-carving instead
                    // just leaves the terrain lip overlapping the apron, which
                    // is what the apron is for.
                    carveRadius: Math.min(outerReach[index], outerReach[index + 1]),
                    // Carving is intentionally bound to the designated Ground
                    // mesh. Never collect endpoint paths here: older saves may
                    // contain RT_Terrain or another mesh hit before this rule
                    // existed, and those objects must remain untouched.
                    terrainObject: terrain.object ?? this.groundObject,
                });
                distance += segmentLength;
            }
        }

        for (const node of this.nodes) {
            // Degree-two controls already belong to one continuous Bézier
            // ribbon. Adding a disc there caused visible circular dots and
            // radial-looking flow, so patches are reserved for true tributaries.
            const incident = this.incident(node);
            if (incident.length < 3) continue;
            const hullPoints = [];
            const flowDirection = new THREE.Vector3();
            let fallbackFlow = null;
            for (const edge of incident) {
                const other = this.nodeById(edge.a === node.id ? edge.b : edge.a);
                if (!other) continue;
                const outward = this.tangent(node, other).normalize();
                const side = new THREE.Vector3(-outward.z, 0, outward.x);
                const halfWidth = nodeWidth(node, this.opts) * 0.5;
                const blendLength = Math.min(halfWidth * 0.72, node.pos.distanceTo(other.pos) * 0.28);
                const blendCenter = node.pos.clone().addScaledVector(outward, blendLength);
                hullPoints.push(
                    blendCenter.clone().addScaledVector(side, halfWidth),
                    blendCenter.clone().addScaledVector(side, -halfWidth),
                );
                const directed = outward.clone().multiplyScalar(edge.a === node.id ? 1 : -1);
                flowDirection.add(directed);
                fallbackFlow ??= directed;
            }
            const hull = convexHullXZ(hullPoints);
            if (hull.length < 3) continue;
            if (flowDirection.lengthSq() < EPSILON && fallbackFlow) flowDirection.copy(fallbackFlow);
            const waterY = nodeWaterY(node, this.opts);
            addDirectionalJunction(water, hull, waterY, flowDirection, true);
            addDirectionalJunction(shelf, hull, waterY - this.opts.wadingDepth, flowDirection, false, 1.14);
            const bedStart = bank.indices.length;
            addDirectionalJunction(bank, hull, waterY - this.opts.bedDepth, flowDirection, false, 0.82);
            groups.push({ start: bedStart, count: bank.indices.length - bedStart, materialIndex: 1 });
        }

        // The path-oriented groups above can number in the hundreds. Sorting
        // their indices by material reduces them to one group/draw call per
        // used material without duplicating vertices or changing the surface.
        const batchedGroups = batchMaterialGroups(bank, groups);

        // Terrain materials receive stable XZ projection independent of their
        // source mesh UV unwrap and of transforms on the active scene root.
        this.root.updateMatrixWorld(true);
        const projected = new THREE.Vector3();
        for (let index = 0; index < bank.positions.length; index += 3) {
            projected.set(bank.positions[index], bank.positions[index + 1], bank.positions[index + 2])
                .applyMatrix4(this.root.matrixWorld);
            bank.uvs[index / 3 * 2] = projected.x * 0.12;
            bank.uvs[index / 3 * 2 + 1] = projected.z * 0.12;
        }
        this.waterMesh.geometry = makeGeometry(water, { water: true });
        this.shelfMesh.geometry = makeGeometry(shelf);
        this.bankMesh.geometry = makeGeometry(bank);
        this.bankMesh.material = bankMaterials;
        for (const group of batchedGroups) {
            this.bankMesh.geometry.addGroup(group.start, group.count, group.materialIndex);
        }
        this.waterMaterial.uniforms.uSpeed.value = this.opts.flowSpeed;
    }

    update(time) {
        this.waterMaterial.uniforms.uTime.value = time;
        this.waterMaterial.uniforms.uSpeed.value = this.opts.flowSpeed;
    }

    waterAt(worldPosition) {
        if (!this.samples.length) return null;
        const point = this.root.worldToLocal(worldPosition.clone());
        let best = Infinity;
        let active = null;
        for (const sample of this.samples) {
            const dx = sample.b.x - sample.a.x;
            const dz = sample.b.z - sample.a.z;
            const denominator = dx * dx + dz * dz;
            const t = denominator > EPSILON
                ? THREE.MathUtils.clamp(((point.x - sample.a.x) * dx + (point.z - sample.a.z) * dz) / denominator, 0, 1)
                : 0;
            const closest = sample.a.clone().lerp(sample.b, t);
            const distanceSq = (closest.x - point.x) ** 2 + (closest.z - point.z) ** 2;
            const halfWidth = THREE.MathUtils.lerp(sample.widthA, sample.widthB, t) * 0.5;
            if (distanceSq <= halfWidth * halfWidth && distanceSq < best) {
                best = distanceSq;
                const surface = this.root.localToWorld(closest.clone());
                active = { surfaceY: surface.y, flow: this.opts.flowSpeed, strength: 0, source: 'editor-river' };
            }
        }
        return active;
    }

    /**
     * Cut the corridor out of the terrain's rendered geometry so the sunken
     * water is visible. Expensive, so callers must debounce it: the editor
     * drives it from the same change hook that rebuilds the world collider,
     * never from rebuild(), which runs on every drag frame.
     */
    syncTerrainCarve() {
        this.carver.apply(this.getCollisionExclusions());
    }

    groundRaycastGeometry() {
        return this.groundObject ? this.carver.sourceGeometry(this.groundObject) : null;
    }

    getCollisionExclusions() {
        this.root.updateMatrixWorld(true);
        if (!this.groundObject?.isMesh) return [];
        // Corridors are world space; carveRadius is local, so scale it.
        const scale = this.root.getWorldScale(new THREE.Vector3()).x || 1;
        const segments = [];
        for (const sample of this.samples) {
            const a = this.root.localToWorld(sample.a.clone());
            const b = this.root.localToWorld(sample.b.clone());
            const radius = sample.carveRadius ?? (Math.max(sample.widthA, sample.widthB) * 0.5 + this.opts.bankWidth);
            segments.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, radius: radius * scale + 0.05 });
        }
        return segments.length ? [{ object: this.groundObject, segments }] : [];
    }

    toJSON() {
        return {
            nodes: this.nodes.map((node) => ({
                id: node.id, position: node.pos.toArray(),
                ...(node.w != null ? { width: node.w } : {}),
                ...(node.heightOffset != null ? { heightOffset: node.heightOffset } : {}),
                ...(node.terrainPath ? { terrainPath: [...node.terrainPath], materialIndex: node.materialIndex ?? 0 } : {}),
            })),
            edges: this.edges.map((edge) => ({
                id: edge.id, from: edge.a, to: edge.b, bankStyle: edge.bankStyle,
                ...(edge.terrainPath ? { terrainPath: [...edge.terrainPath], materialIndex: edge.materialIndex ?? 0 } : {}),
            })),
            settings: { ...this.opts },
        };
    }

    load(data = {}) {
        this.nodes = [];
        this.edges = [];
        this.opts = { ...RIVER_DEFAULTS, ...(data.settings ?? data.opts ?? {}) };
        for (const record of Array.isArray(data.nodes) ? data.nodes : []) {
            if (!Array.isArray(record.position) || record.position.length !== 3) continue;
            this.nodes.push({
                id: Number(record.id), pos: new THREE.Vector3().fromArray(record.position),
                ...(record.width != null ? { w: safeNumber(record.width, this.opts.width, 1, 40) } : {}),
                ...(record.heightOffset != null ? { heightOffset: safeNumber(record.heightOffset, 0, -10, 10) } : {}),
                terrainPath: this.groundPath ? [...this.groundPath] : null,
                materialIndex: Number.isInteger(record.materialIndex) ? record.materialIndex : 0,
            });
        }
        const ids = new Set(this.nodes.map((node) => node.id));
        for (const record of Array.isArray(data.edges) ? data.edges : []) {
            if (!ids.has(Number(record.from)) || !ids.has(Number(record.to))) continue;
            this.edges.push({
                id: Number(record.id), a: Number(record.from), b: Number(record.to),
                bankStyle: record.bankStyle === 'terrain' ? 'terrain' : 'muddy',
                terrainPath: this.groundPath ? [...this.groundPath] : null,
                materialIndex: Number.isInteger(record.materialIndex) ? record.materialIndex : 0,
            });
        }
        this.nextNodeId = Math.max(0, ...this.nodes.map((node) => node.id)) + 1;
        this.nextEdgeId = Math.max(0, ...this.edges.map((edge) => edge.id)) + 1;
        this.rebuild();
    }

    clear() {
        this.nodes = [];
        this.edges = [];
        this.rebuild();
    }

    dispose() {
        this.carver.restore();
        this.group.removeFromParent();
        disposeGeometry(this.waterMesh);
        disposeGeometry(this.bankMesh);
        disposeGeometry(this.shelfMesh);
        for (const material of this.materialClones) material.dispose();
        this.waterMaterial.userData.ownsNoiseTexture && this.waterMaterial.uniforms.uNoise.value.dispose();
        this.waterMaterial.dispose();
        this.mudTexture.dispose();
        this.bankTextures.map.dispose();
        this.bankTextures.roughnessMap.dispose();
        this.bankMaterial.dispose();
        this.mudMaterial.dispose();
        this.bedMaterial.dispose();
        this.shelfMaterial.dispose();
    }
}
