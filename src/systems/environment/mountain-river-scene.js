import * as THREE from 'three';
import { createWaterMaterialSet } from './mountain-river-water.js';

const MAX_WADING_DEPTH = 0.40;

const MIST_FACING = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    Math.PI * 0.5,
);

function alignSecondaryFallGeometry(geometry) {
    if (geometry.userData.secondaryFallAligned) return;

    const position = geometry.getAttribute('position');
    const columns = 7;
    const rows = 6;
    if (!position || position.count !== columns * rows) return;

    const lipYaw = THREE.MathUtils.degToRad(27.25);
    for (let row = 0; row < rows; row += 1) {
        const rowStart = row * columns;
        let centerX = 0;
        let centerY = 0;
        let centerZ = 0;
        for (let column = 0; column < columns; column += 1) {
            const index = rowStart + column;
            centerX += position.getX(index);
            centerY += position.getY(index);
            centerZ += position.getZ(index);
        }
        centerX /= columns;
        centerY /= columns;
        centerZ /= columns;

        const halfWidth = Math.abs(position.getX(rowStart) - position.getX(rowStart + columns - 1)) * 0.5;
        const topWeight = 1 - row / (rows - 1);
        const alignment = topWeight * topWeight * (3 - 2 * topWeight);
        const angle = lipYaw * alignment;
        const cosAngle = Math.cos(angle);
        const sinAngle = Math.sin(angle);

        for (let column = 0; column < columns; column += 1) {
            const index = rowStart + column;
            const across = 1 - (column / (columns - 1)) * 2;
            const originalYOffset = position.getY(index) - centerY;
            position.setXYZ(
                index,
                centerX + across * halfWidth * cosAngle,
                centerY - 0.04 * alignment + originalYOffset * (1 - alignment),
                centerZ - across * halfWidth * sinAngle,
            );
        }
    }

    position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.userData.secondaryFallAligned = true;
}

/**
 * Applies the Mountain River runtime materials and extracts its hidden trigger
 * volumes. The resulting surface/fall/foam/mist meshes are visual-only so the
 * existing world collider continues to use terrain, cliffs, stones and props.
 */
export function prepareMountainRiverScene(root) {
    const water = createWaterMaterialSet({ mistOpacity: 0.2 });
    const volumeMeshes = [];
    const surfaceMeshes = new Map();
    const mists = [];

    root.traverse((object) => {
        if (!object.isMesh) return;
        const name = object.name;

        if (name.includes('WaterVolume')) volumeMeshes.push(object);

        const runtimeInvisible =
            object.userData.runtime_invisible ||
            name.includes('WaterVolume') ||
            name.includes('FlowGuide') ||
            name.includes('InteractionReference');

        if (runtimeInvisible) {
            object.visible = false;
            object.userData.ignoreCollision = true;
            return;
        }

        if (name.includes('WaterSurface')) {
            surfaceMeshes.set(name, object);
            object.material = water.surface;
            object.renderOrder = 1;
            object.castShadow = object.receiveShadow = false;
            object.userData.ignoreCollision = true;
        } else if (name.startsWith('RT_Fall_')) {
            if (name === 'RT_Fall_Sec_A') alignSecondaryFallGeometry(object.geometry);
            object.material = water.waterfall;
            object.renderOrder = 2;
            object.castShadow = object.receiveShadow = false;
            object.userData.ignoreCollision = true;
        } else if (name.startsWith('RT_Foam')) {
            object.material = water.impactFoam;
            object.renderOrder = 3;
            object.castShadow = object.receiveShadow = false;
            object.userData.ignoreCollision = true;
        } else if (name.includes('MistCard')) {
            object.material = water.mist;
            object.renderOrder = 4;
            object.castShadow = object.receiveShadow = false;
            object.userData.ignoreCollision = true;
            mists.push({ mesh: object, baseScale: object.scale.clone(), phase: mists.length * 0.9 });
        }
    });

    root.updateMatrixWorld(true);
    const volumes = volumeMeshes.map((mesh) => {
        mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
        const sourceFlow = mesh.userData.flow_direction ?? [0, 0, 0];
        const flow = new THREE.Vector3(
            Number(sourceFlow[0] ?? 0),
            0,
            -Number(sourceFlow[1] ?? 0),
        );
        if (flow.lengthSq() > 0) flow.normalize();
        return {
            mesh,
            box,
            // The transformed volume top is valid after the hierarchy is moved
            // into a combined world; standalone authoring metadata is not.
            surfaceY: box.max.y,
            strength: Number(mesh.userData.current_strength ?? 0),
            flow,
        };
    });

    // The combined main-map export retained the visible lower pool but lost
    // RT_WaterVolume_MainPool and RT_WaterVolume_SecondaryPool. Without either
    // trigger no wading bed is generated, so the player falls to the authored
    // deep terrain and is submerged to the head. Reconstruct one lower-pool
    // gameplay volume from the visible surface footprint only when both
    // authored pool volumes are absent. The standalone Mountain River scene
    // keeps its authored volumes and is therefore unchanged.
    const authoredVolumeNames = new Set(volumeMeshes.map((mesh) => mesh.name));
    if (
        !authoredVolumeNames.has('RT_WaterVolume_MainPool') &&
        !authoredVolumeNames.has('RT_WaterVolume_SecondaryPool')
    ) {
        const lowerPool = surfaceMeshes.get('RT_WaterSurface_LowerPool');
        if (lowerPool) {
            lowerPool.geometry.computeBoundingBox();
            const box = lowerPool.geometry.boundingBox.clone().applyMatrix4(lowerPool.matrixWorld);
            volumes.push({
                mesh: lowerPool,
                box,
                surfaceY: box.max.y,
                strength: 0,
                flow: new THREE.Vector3(),
                syntheticName: 'RT_WaterVolume_LowerPoolFallback',
            });
        }
    }

    // The authored river terrain is intentionally deep in places. Add an invisible
    // collision shelf inside every gameplay volume so the existing capsule
    // controller naturally keeps the character at knee depth without any Y clamp.
    const wadingBedMaterial = new THREE.MeshBasicMaterial({
        name: 'MountainRiver_WadingBed_Invisible',
        visible: false,
        side: THREE.DoubleSide,
    });
    const wadingBedGeometries = [];
    const bedWorldPosition = new THREE.Vector3();
    for (const volume of volumes) {
        const width = volume.box.max.x - volume.box.min.x;
        const depth = volume.box.max.z - volume.box.min.z;
        const geometry = new THREE.PlaneGeometry(width, depth);
        wadingBedGeometries.push(geometry);

        const bed = new THREE.Mesh(geometry, wadingBedMaterial);
        bed.name = `MountainRiver_WadingBed_${volume.syntheticName ?? volume.mesh.name}`;
        bed.rotation.x = -Math.PI * 0.5;
        bed.userData.isMountainRiverWadingBed = true;
        bedWorldPosition.set(
            (volume.box.min.x + volume.box.max.x) * 0.5,
            volume.surfaceY - MAX_WADING_DEPTH,
            (volume.box.min.z + volume.box.max.z) * 0.5,
        );
        bed.position.copy(root.worldToLocal(bedWorldPosition));
        root.add(bed);
    }

    return {
        volumes,
        maxWadingDepth: MAX_WADING_DEPTH,
        update(time, camera) {
            water.update(time);
            for (const item of mists) {
                item.mesh.quaternion.copy(camera.quaternion).multiply(MIST_FACING);
                item.mesh.scale.copy(item.baseScale).multiplyScalar(1 + 0.055 * Math.sin(time * 0.72 + item.phase));
            }
        },
        dispose() {
            water.dispose();
            wadingBedMaterial.dispose();
            for (const geometry of wadingBedGeometries) geometry.dispose();
        },
    };
}
