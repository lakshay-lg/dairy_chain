import * as THREE from 'three';
import { makeCorridorIndex, subdivideTriangleOutsideCorridors } from '../core/collision.js';

// Cut river corridors out of terrain's RENDERED geometry so water can sit below
// ground level and still be visible. The map's terrain triangles are ~11.8 world
// units across — roughly twice the width of a 6-unit river — so there is no
// vertex inside a corridor to push down; the corridor has to be subdivided out
// of the surface instead, which is what src/core/collision.js already does for
// the collider.
//
// Every vertex attribute rides along through the subdivision. Dropping them
// would strip the terrain's uv and COLOR_0 vertex colours, which is exactly the
// damage a bad map re-export did to this project once already.
//
// Source geometry is never modified: carve() returns a new BufferGeometry and
// the caller keeps the original to restore.

/**
 * @param {THREE.BufferGeometry} geometry source terrain geometry (local space)
 * @param {Array} corridors capsule segments {ax,az,bx,bz,radius} in WORLD space
 * @param {THREE.Matrix4} matrixWorld the mesh's world matrix
 * @returns {{ geometry: THREE.BufferGeometry, kept: number, excluded: number }|null}
 */
export function carveTerrainGeometry(geometry, corridors, matrixWorld, minFeatureSize = 0.45) {
    const position = geometry.getAttribute('position');
    if (!position || !corridors?.length) return null;

    const names = Object.keys(geometry.attributes).filter((name) => name !== 'position');
    const sources = names.map((name) => geometry.attributes[name]);
    const sizes = sources.map((attribute) => attribute.itemSize);
    // attrs layout: local position, then every other attribute in order. The
    // subdivision runs in world space (corridors are world space) but carries
    // the local position along, so emitted vertices need no inverse transform.
    const stride = 3 + sizes.reduce((total, size) => total + size, 0);

    const corridorIndex = makeCorridorIndex(corridors, { minFeatureSize });
    const index = geometry.getIndex();
    const triangleCount = (index ? index.count : position.count) / 3;
    const groups = geometry.groups.length
        ? [...geometry.groups].sort((a, b) => a.start - b.start)
        : [{ start: 0, count: index ? index.count : position.count, materialIndex: 0 }];

    const world = new THREE.Vector3();
    const readVertex = (vi) => {
        const attrs = new Float32Array(stride);
        attrs[0] = position.getX(vi);
        attrs[1] = position.getY(vi);
        attrs[2] = position.getZ(vi);
        let offset = 3;
        for (let a = 0; a < sources.length; a += 1) {
            const source = sources[a];
            if (sizes[a] > 0) attrs[offset] = source.getX(vi);
            if (sizes[a] > 1) attrs[offset + 1] = source.getY(vi);
            if (sizes[a] > 2) attrs[offset + 2] = source.getZ(vi);
            if (sizes[a] > 3) attrs[offset + 3] = source.getW(vi);
            offset += sizes[a];
        }
        world.set(attrs[0], attrs[1], attrs[2]).applyMatrix4(matrixWorld);
        return { x: world.x, y: world.y, z: world.z, attrs };
    };

    const outPositions = [];
    const outOthers = names.map(() => []);
    const outGroups = [];
    const stats = { kept: 0, excluded: 0 };

    const emit = (piece) => {
        for (const vertex of piece) {
            const attrs = vertex.attrs;
            outPositions.push(attrs[0], attrs[1], attrs[2]);
            let offset = 3;
            for (let a = 0; a < names.length; a += 1) {
                for (let c = 0; c < sizes[a]; c += 1) outOthers[a].push(attrs[offset + c]);
                offset += sizes[a];
            }
        }
    };

    for (const group of groups) {
        const groupStart = outPositions.length / 3;
        const first = group.start;
        const last = Math.min(group.start + group.count, index ? index.count : position.count);
        for (let i = first; i + 2 < last; i += 3) {
            const triangle = [];
            for (let corner = 0; corner < 3; corner += 1) {
                triangle.push(readVertex(index ? index.getX(i + corner) : i + corner));
            }
            subdivideTriangleOutsideCorridors(triangle, corridorIndex, emit, stats);
        }
        const groupCount = outPositions.length / 3 - groupStart;
        if (groupCount > 0) outGroups.push({ start: groupStart, count: groupCount, materialIndex: group.materialIndex ?? 0 });
    }

    if (!stats.excluded) return null;   // corridor missed this mesh entirely

    const carved = new THREE.BufferGeometry();
    carved.setAttribute('position', new THREE.Float32BufferAttribute(outPositions, 3));
    names.forEach((name, a) => {
        carved.setAttribute(name, new THREE.Float32BufferAttribute(outOthers[a], sizes[a]));
    });
    if (geometry.groups.length) for (const group of outGroups) carved.addGroup(group.start, group.count, group.materialIndex);
    carved.computeBoundingBox();
    carved.computeBoundingSphere();
    carved.userData.riverCarved = true;
    return { geometry: carved, triangles: triangleCount, ...stats };
}

/**
 * Swaps carved geometry onto terrain meshes and remembers the originals.
 * Restoring puts every original back and disposes only what we created.
 */
export class TerrainCarver {
    constructor() {
        this.originals = new Map();   // mesh -> original BufferGeometry
    }

    apply(exclusions) {
        const wanted = new Set();
        for (const { object, segments } of exclusions ?? []) {
            if (!object?.isMesh || !segments?.length) continue;
            wanted.add(object);
            const original = this.originals.get(object) ?? object.geometry;
            object.updateMatrixWorld(true);
            const result = carveTerrainGeometry(original, segments, object.matrixWorld);
            if (!result) continue;
            if (!this.originals.has(object)) this.originals.set(object, original);
            else object.geometry.dispose();
            object.geometry = result.geometry;
        }
        // A mesh the river no longer touches goes back to its original surface.
        for (const [mesh, original] of [...this.originals]) {
            if (wanted.has(mesh)) continue;
            if (mesh.geometry !== original) mesh.geometry.dispose();
            mesh.geometry = original;
            this.originals.delete(mesh);
        }
    }

    sourceGeometry(mesh) {
        return this.originals.get(mesh) ?? mesh?.geometry ?? null;
    }

    restore() {
        for (const [mesh, original] of this.originals) {
            if (mesh.geometry !== original) mesh.geometry.dispose();
            mesh.geometry = original;
        }
        this.originals.clear();
    }
}
