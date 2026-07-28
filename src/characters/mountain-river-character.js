import * as THREE from 'three';

const CHARACTER_SCALE = 0.72;

function createMaterial(name, color) {
    return new THREE.MeshToonMaterial({ name, color, dithering: true });
}

function addPart(parent, geometry, material, position, scale = null) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    if (scale) mesh.scale.copy(scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
}

function createLimb(parent, geometry, material, x, y) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, 0);

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = -0.34;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    pivot.add(mesh);
    parent.add(pivot);
    return pivot;
}

/**
 * Recreates the compact yellow-shirt explorer from the Mountain River demo.
 * The returned visual has no movement logic; main.js keeps using the game's
 * existing player root, capsule controller, and camera-follow implementation.
 */
export function createMountainRiverCharacter() {
    const materials = [
        createMaterial('MountainRiverGirl_Shirt', 0xf2bf43),
        createMaterial('MountainRiverGirl_Shorts', 0xb84d4d),
        createMaterial('MountainRiverGirl_Skin', 0xd7aa8d),
        createMaterial('MountainRiverGirl_Hair', 0x3d3a48),
        createMaterial('MountainRiverGirl_Bag', 0x64635f),
        createMaterial('MountainRiverGirl_Eyes', 0x26242d),
    ];
    const [shirt, shorts, skin, hair, bag, eyes] = materials;
    const geometries = [];
    const geometry = (value) => {
        geometries.push(value);
        return value;
    };

    const group = new THREE.Group();
    group.name = 'MountainRiverGirl';
    group.scale.setScalar(CHARACTER_SCALE);

    const visual = new THREE.Group();
    visual.name = 'MountainRiverGirl_Visual';
    group.add(visual);

    addPart(
        visual,
        geometry(new THREE.SphereGeometry(0.5, 12, 8)),
        shirt,
        new THREE.Vector3(0, 1.42, 0),
        new THREE.Vector3(0.92, 1.08, 0.68),
    );
    addPart(
        visual,
        geometry(new THREE.BoxGeometry(0.76, 0.48, 0.48)),
        shorts,
        new THREE.Vector3(0, 0.88, 0),
    );
    addPart(
        visual,
        geometry(new THREE.SphereGeometry(0.32, 12, 8)),
        skin,
        new THREE.Vector3(0, 2.13, 0.025),
    );
    addPart(
        visual,
        geometry(new THREE.SphereGeometry(0.355, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.66)),
        hair,
        new THREE.Vector3(0, 2.21, -0.02),
    );

    const eyeGeometry = geometry(new THREE.SphereGeometry(0.035, 6, 4));
    addPart(visual, eyeGeometry, eyes, new THREE.Vector3(-0.11, 2.16, 0.295));
    addPart(visual, eyeGeometry, eyes, new THREE.Vector3(0.11, 2.16, 0.295));

    const bagMesh = addPart(
        visual,
        geometry(new THREE.BoxGeometry(0.52, 0.64, 0.18)),
        bag,
        new THREE.Vector3(0.05, 1.43, -0.36),
    );
    bagMesh.rotation.z = 0.13;

    const limbGeometry = geometry(new THREE.CylinderGeometry(0.09, 0.11, 0.68, 6));
    const limbs = {
        leftArm: createLimb(visual, limbGeometry, skin, -0.47, 1.62),
        rightArm: createLimb(visual, limbGeometry, skin, 0.47, 1.62),
        leftLeg: createLimb(visual, limbGeometry, skin, -0.2, 0.72),
        rightLeg: createLimb(visual, limbGeometry, skin, 0.2, 0.72),
    };

    return {
        group,
        update(time, moving, running) {
            const cadence = running ? 11.2 : 8.4;
            const amplitude = moving ? (running ? 0.72 : 0.58) : 0.035;
            const swing = Math.sin(time * (moving ? cadence : 1.4)) * amplitude;
            limbs.leftArm.rotation.x = swing;
            limbs.rightArm.rotation.x = -swing;
            limbs.leftLeg.rotation.x = -swing;
            limbs.rightLeg.rotation.x = swing;
            visual.position.y = moving ? Math.abs(Math.sin(time * cadence)) * 0.025 : 0;
        },
        dispose() {
            for (const material of materials) material.dispose();
            for (const item of new Set(geometries)) item.dispose();
        },
    };
}
