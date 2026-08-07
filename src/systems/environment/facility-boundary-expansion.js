import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

function mergedBoxes(boxes) {
    const geometries = boxes.map(({ size, position }) => {
        const geometry = new THREE.BoxGeometry(...size);
        geometry.translate(...position);
        return geometry;
    });
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    return merged;
}

function prepareVisual(mesh) {
    mesh.userData.ignoreCollision = true;
    mesh.userData.ignoreEditorSelection = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
}

/**
 * Removes the former right-hand perimeter wall from an authored facility LOD.
 *
 * Exterior GLBs batch walls together by material, so the old divider cannot be
 * hidden as an Object3D. Rebuilding only the index keeps every vertex/material
 * attribute intact while dropping triangles whose centroids occupy the narrow
 * old-wall volume. This runs once when an exterior LOD streams in.
 */
export function trimFacilityBoundaryVisual(root, bounds) {
    if (!root || !bounds) return 0;
    root.updateMatrixWorld(true);
    const min = bounds.min;
    const max = bounds.max;
    let removedTriangles = 0;

    root.traverse((object) => {
        if (!object.isMesh || object.isInstancedMesh || !object.geometry?.attributes?.position) return;
        const geometry = object.geometry;
        const position = geometry.attributes.position;
        const sourceIndex = geometry.index?.array;
        const indexCount = sourceIndex?.length ?? position.count;
        const groups = geometry.groups.length
            ? geometry.groups.map((group) => ({ ...group }))
            : [{ start: 0, count: indexCount, materialIndex: 0 }];
        const retained = [];
        const retainedGroups = [];
        let objectRemoved = 0;

        const readIndex = (offset) => sourceIndex ? sourceIndex[offset] : offset;
        for (const group of groups) {
            const outputStart = retained.length;
            const end = Math.min(indexCount, group.start + group.count);
            for (let offset = group.start; offset + 2 < end; offset += 3) {
                const ia = readIndex(offset);
                const ib = readIndex(offset + 1);
                const ic = readIndex(offset + 2);
                _a.fromBufferAttribute(position, ia).applyMatrix4(object.matrixWorld);
                _b.fromBufferAttribute(position, ib).applyMatrix4(object.matrixWorld);
                _c.fromBufferAttribute(position, ic).applyMatrix4(object.matrixWorld);
                const x = (_a.x + _b.x + _c.x) / 3;
                const y = (_a.y + _b.y + _c.y) / 3;
                const z = (_a.z + _b.z + _c.z) / 3;
                const inside = x >= min[0] && x <= max[0]
                    && y >= min[1] && y <= max[1]
                    && z >= min[2] && z <= max[2];
                if (inside) {
                    objectRemoved += 1;
                } else {
                    retained.push(ia, ib, ic);
                }
            }
            const count = retained.length - outputStart;
            if (count) retainedGroups.push({
                start: outputStart,
                count,
                materialIndex: group.materialIndex,
            });
        }

        if (!objectRemoved) return;
        geometry.setIndex(retained);
        geometry.clearGroups();
        for (const group of retainedGroups) {
            geometry.addGroup(group.start, group.count, group.materialIndex);
        }
        geometry.computeBoundingSphere();
        removedTriangles += objectRemoved;
    });

    root.userData.boundaryTrimmedTriangles = removedTriangles;
    return removedTriangles;
}

/**
 * Adds a low-cost, permanently available yard and perimeter extension in the
 * facility's local coordinate space. Three merged visual meshes and one merged
 * collider enclose the warehouse without multiplying draw calls.
 */
export function createFacilityBoundaryExpansion(config) {
    if (!config) return null;
    const {
        id,
        originalRightX,
        expandedRightX,
        rearZ,
        frontZ,
        wallHeight,
        wallThickness = 0.4,
        floorThickness = 0.12,
        wallColor = 0x929c99,
        capColor = 0x26383e,
        yardColor = 0x687875,
    } = config;
    const extensionWidth = expandedRightX - originalRightX;
    if (!(extensionWidth > 0) || !(frontZ > rearZ)) return null;

    const group = new THREE.Group();
    group.name = `${id}_BOUNDARY_EXPANSION_RUNTIME`;
    group.userData.ignoreEditorSelection = true;

    const wallCenterY = wallHeight * 0.5;
    const horizontalCenterX = originalRightX + extensionWidth * 0.5;
    const depth = frontZ - rearZ;
    const wallBoxes = [
        {
            size: [extensionWidth + wallThickness, wallHeight, wallThickness],
            position: [horizontalCenterX, wallCenterY, rearZ],
        },
        {
            size: [extensionWidth + wallThickness, wallHeight, wallThickness],
            position: [horizontalCenterX, wallCenterY, frontZ],
        },
        {
            size: [wallThickness, wallHeight, depth + wallThickness],
            position: [expandedRightX, wallCenterY, (rearZ + frontZ) * 0.5],
        },
    ];
    const capHeight = 0.13;
    const capBoxes = wallBoxes.map((box) => ({
        size: [box.size[0] + 0.08, capHeight, box.size[2] + 0.08],
        position: [box.position[0], wallHeight + capHeight * 0.5, box.position[2]],
    }));

    const wallMaterial = new THREE.MeshStandardMaterial({
        color: wallColor,
        roughness: 0.94,
        metalness: 0.04,
    });
    const capMaterial = new THREE.MeshStandardMaterial({
        color: capColor,
        roughness: 0.72,
        metalness: 0.22,
    });
    const yardMaterial = new THREE.MeshStandardMaterial({
        color: yardColor,
        roughness: 0.96,
        metalness: 0.02,
    });

    const walls = prepareVisual(new THREE.Mesh(mergedBoxes(wallBoxes), wallMaterial));
    walls.name = `${id}_BOUNDARY_EXPANSION_WALLS`;
    const caps = prepareVisual(new THREE.Mesh(mergedBoxes(capBoxes), capMaterial));
    caps.name = `${id}_BOUNDARY_EXPANSION_CAPS`;
    const yard = prepareVisual(new THREE.Mesh(
        mergedBoxes([{
            size: [extensionWidth, floorThickness, depth],
            position: [horizontalCenterX, -floorThickness * 0.5, (rearZ + frontZ) * 0.5],
        }]),
        yardMaterial,
    ));
    yard.name = `${id}_BOUNDARY_EXPANSION_YARD`;
    yard.castShadow = false;

    const collider = new THREE.Mesh(
        mergedBoxes(wallBoxes),
        new THREE.MeshBasicMaterial({ visible: false }),
    );
    collider.name = `COLLIDER_${id}_BOUNDARY_EXPANSION`;
    collider.userData.assetRole = 'collision';
    collider.userData.ignoreCollision = false;
    collider.userData.ignoreEditorSelection = true;

    group.add(yard, walls, caps, collider);
    group.userData.boundaryExpansionDebug = {
        id,
        originalRightX,
        expandedRightX,
        rearZ,
        frontZ,
        wallHeight,
        visualMeshCount: 3,
        colliderCount: 1,
    };
    return group;
}
