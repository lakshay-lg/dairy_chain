import * as THREE from 'three';

function markVisual(object) {
    object.userData.ignoreCollision = true;
    object.userData.ignoreEditorSelection = true;
    if (object.isMesh) {
        object.castShadow = true;
        object.receiveShadow = true;
    }
    return object;
}

function makeBox(name, size, position, material, rotationZ = 0) {
    const mesh = markVisual(new THREE.Mesh(
        new THREE.BoxGeometry(size[0], size[1], size[2]),
        material,
    ));
    mesh.name = name;
    mesh.position.fromArray(position);
    mesh.rotation.z = rotationZ;
    return mesh;
}

function createSignTexture(text, accent, maxAnisotropy) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    context.fillStyle = '#122b36';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = accent;
    context.fillRect(0, 0, canvas.width, 18);
    context.fillRect(0, canvas.height - 18, canvas.width, 18);
    context.strokeStyle = '#d9edf0';
    context.lineWidth = 6;
    context.strokeRect(20, 26, canvas.width - 40, canvas.height - 52);
    context.fillStyle = '#f5fbfa';
    context.font = '700 64px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, canvas.width / 2, canvas.height / 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.max(1, maxAnisotropy);
    return texture;
}

function addRollupDoor(group, {
    id,
    x,
    z,
    width,
    height,
    materials,
}) {
    const door = makeBox(
        `${id}_ROLLUP_DOOR`,
        [width, height, 0.16],
        [x, 0.28 + height * 0.5, z],
        materials.door,
    );
    group.add(door);

    const frameThickness = 0.16;
    group.add(
        makeBox(`${id}_FRAME_LEFT`, [frameThickness, height + 0.3, 0.24], [x - width * 0.5 - 0.08, 0.25 + height * 0.5, z + 0.01], materials.frame),
        makeBox(`${id}_FRAME_RIGHT`, [frameThickness, height + 0.3, 0.24], [x + width * 0.5 + 0.08, 0.25 + height * 0.5, z + 0.01], materials.frame),
        makeBox(`${id}_FRAME_HEADER`, [width + 0.32, frameThickness, 0.24], [x, 0.32 + height, z + 0.01], materials.frame),
    );

    for (let slat = 1; slat < 7; slat += 1) {
        group.add(makeBox(
            `${id}_SLAT_${String(slat).padStart(2, '0')}`,
            [width * 0.94, 0.035, 0.03],
            [x, 0.28 + height * slat / 7, z + 0.1],
            materials.slat,
        ));
    }
}

/**
 * Creates a compact, collidable warehouse in a facility site's LOCAL space.
 * The visible shell is excluded from triangle collision and one simple box
 * supplies the solid footprint, keeping the main-map collider inexpensive.
 */
export function createFacilityWarehouse(config, maxAnisotropy = 1) {
    if (!config) return null;
    const width = Number(config.size?.[0]) || 14;
    const height = Number(config.size?.[1]) || 6.5;
    const depth = Number(config.size?.[2]) || 13;
    const accentHex = config.accent ?? 0x20a38f;
    const accentCss = `#${new THREE.Color(accentHex).getHexString()}`;

    const group = new THREE.Group();
    group.name = `${config.id}_WAREHOUSE_RUNTIME`;
    group.position.fromArray(config.position ?? [0, 0, 0]);
    group.rotation.y = Number(config.rotationY) || 0;
    group.userData.facilityWarehouse = true;
    group.userData.ignoreEditorSelection = true;

    const materials = {
        wall: new THREE.MeshStandardMaterial({ color: 0xc5d0cf, roughness: 0.88, metalness: 0.08 }),
        lowerWall: new THREE.MeshStandardMaterial({ color: 0x344b53, roughness: 0.9, metalness: 0.12 }),
        roof: new THREE.MeshStandardMaterial({ color: 0x26414d, roughness: 0.72, metalness: 0.3 }),
        accent: new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.62, metalness: 0.22 }),
        door: new THREE.MeshStandardMaterial({ color: 0x9eafb2, roughness: 0.58, metalness: 0.42 }),
        frame: new THREE.MeshStandardMaterial({ color: 0x20333c, roughness: 0.62, metalness: 0.5 }),
        slat: new THREE.MeshBasicMaterial({ color: 0x526b73 }),
        dock: new THREE.MeshStandardMaterial({ color: 0x626b69, roughness: 1 }),
        safety: new THREE.MeshStandardMaterial({ color: 0xf2ae36, roughness: 0.68 }),
        lamp: new THREE.MeshStandardMaterial({
            color: 0xd9f8ff,
            emissive: 0x69d9ef,
            emissiveIntensity: 1.8,
            roughness: 0.35,
        }),
    };

    const visuals = new THREE.Group();
    visuals.name = `${config.id}_WAREHOUSE_VISUALS`;
    visuals.userData.ignoreCollision = true;
    visuals.userData.ignoreEditorSelection = true;
    group.add(visuals);

    visuals.add(
        makeBox(`${config.id}_WAREHOUSE_SHELL`, [width, height, depth], [0, height * 0.5 + 0.18, 0], materials.wall),
        makeBox(`${config.id}_WAREHOUSE_LOWER_BAND`, [width + 0.08, 1.05, depth + 0.08], [0, 0.7, 0], materials.lowerWall),
        makeBox(`${config.id}_WAREHOUSE_DOCK`, [width * 0.78, 0.35, 2.2], [0, 0.18, depth * 0.5 + 0.9], materials.dock),
        makeBox(`${config.id}_WAREHOUSE_CANOPY`, [width * 0.82, 0.18, 1.55], [0, height - 0.62, depth * 0.5 + 0.72], materials.accent, -0.08),
    );

    const roofRise = Math.max(1.1, width * 0.12);
    const halfRun = width * 0.5 + 0.45;
    const roofLength = Math.hypot(halfRun, roofRise);
    const roofAngle = Math.atan2(roofRise, halfRun);
    visuals.add(
        makeBox(`${config.id}_WAREHOUSE_ROOF_LEFT`, [roofLength, 0.22, depth + 0.9], [-width * 0.25, height + roofRise * 0.5 + 0.18, 0], materials.roof, roofAngle),
        makeBox(`${config.id}_WAREHOUSE_ROOF_RIGHT`, [roofLength, 0.22, depth + 0.9], [width * 0.25, height + roofRise * 0.5 + 0.18, 0], materials.roof, -roofAngle),
    );

    const doorWidth = width * 0.31;
    const doorHeight = Math.min(height * 0.58, 4.2);
    const frontZ = depth * 0.5 + 0.09;
    addRollupDoor(visuals, {
        id: `${config.id}_WAREHOUSE_BAY_01`,
        x: -width * 0.21,
        z: frontZ,
        width: doorWidth,
        height: doorHeight,
        materials,
    });
    addRollupDoor(visuals, {
        id: `${config.id}_WAREHOUSE_BAY_02`,
        x: width * 0.21,
        z: frontZ,
        width: doorWidth,
        height: doorHeight,
        materials,
    });

    for (const x of [-width * 0.43, width * 0.43]) {
        const bollard = markVisual(new THREE.Mesh(
            new THREE.CylinderGeometry(0.12, 0.15, 0.9, 8),
            materials.safety,
        ));
        bollard.name = `${config.id}_WAREHOUSE_BOLLARD_${x < 0 ? 'LEFT' : 'RIGHT'}`;
        bollard.position.set(x, 0.45, depth * 0.5 + 1.25);
        visuals.add(bollard);
    }

    for (const x of [-width * 0.22, width * 0.22]) {
        visuals.add(makeBox(
            `${config.id}_WAREHOUSE_LOADING_LIGHT_${x < 0 ? 'LEFT' : 'RIGHT'}`,
            [0.55, 0.24, 0.14],
            [x, height - 0.35, depth * 0.5 + 0.16],
            materials.lamp,
        ));
    }

    const signTexture = createSignTexture(config.label ?? 'MILK WAREHOUSE', accentCss, maxAnisotropy);
    const signMaterial = new THREE.MeshBasicMaterial({ map: signTexture, side: THREE.DoubleSide });
    const sign = markVisual(new THREE.Mesh(
        new THREE.PlaneGeometry(width * 0.68, 1.35),
        signMaterial,
    ));
    sign.name = `${config.id}_WAREHOUSE_SIGN`;
    sign.position.set(0, height - 1.25, depth * 0.5 + 0.2);
    visuals.add(sign);

    const colliderMaterial = new THREE.MeshBasicMaterial({ visible: false });
    const collider = new THREE.Mesh(
        new THREE.BoxGeometry(width, height + roofRise, depth),
        colliderMaterial,
    );
    collider.name = `COLLIDER_${config.id}_WAREHOUSE`;
    collider.position.y = (height + roofRise) * 0.5 + 0.12;
    collider.userData.ignoreCollision = false;
    collider.userData.ignoreEditorSelection = true;
    collider.userData.assetRole = 'collision';
    group.add(collider);

    group.userData.warehouseDebug = {
        id: config.id,
        label: config.label,
        position: [...group.position.toArray()],
        size: [width, height, depth],
        visualMeshCount: 0,
        colliderCount: 1,
    };
    visuals.traverse((object) => {
        if (object.isMesh) group.userData.warehouseDebug.visualMeshCount += 1;
    });

    return group;
}

