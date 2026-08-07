import * as THREE from 'three';

export const SKIN_TONES = Object.freeze({
    almond: Object.freeze({ label: 'Almond', color: 0xf0c7a4 }),
    honey: Object.freeze({ label: 'Honey', color: 0xdca47c }),
    amber: Object.freeze({ label: 'Amber', color: 0xbd7b55 }),
    bronze: Object.freeze({ label: 'Bronze', color: 0x965b3e }),
    umber: Object.freeze({ label: 'Umber', color: 0x6f402f }),
    ebony: Object.freeze({ label: 'Ebony', color: 0x442820 }),
});

export const HAIR_COLORS = Object.freeze({
    espresso: Object.freeze({ label: 'Espresso', color: 0x241914 }),
    charcoal: Object.freeze({ label: 'Charcoal', color: 0x151719 }),
    chestnut: Object.freeze({ label: 'Chestnut', color: 0x5a3022 }),
    auburn: Object.freeze({ label: 'Auburn', color: 0x873f27 }),
    silver: Object.freeze({ label: 'Silver', color: 0x8f9398 }),
});

export const HAIR_STYLES = Object.freeze({
    crop: Object.freeze({ label: 'Textured Crop' }),
    waves: Object.freeze({ label: 'Soft Waves' }),
    bun: Object.freeze({ label: 'Tied Bun' }),
    braid: Object.freeze({ label: 'Long Braid' }),
});

export const HEADWEAR_OPTIONS = Object.freeze({
    none: Object.freeze({ label: 'None', hidesHair: false }),
    cap: Object.freeze({ label: 'Dairy Cap', hidesHair: false }),
    straw: Object.freeze({ label: 'Field Hat', hidesHair: false }),
    beanie: Object.freeze({ label: 'Cold Beanie', hidesHair: true }),
    helmet: Object.freeze({ label: 'Safety Helmet', hidesHair: true }),
});

export const OUTFIT_PRESETS = Object.freeze({
    dairy: Object.freeze({
        label: 'Dairy Explorer',
        description: 'Clean field jacket with dairy-blue accents.',
        top: 0xf4f0e7,
        topSecondary: 0x1d6680,
        bottom: 0x274758,
        footwear: 0x26343b,
        accent: 0x27b7aa,
        detail: 'explorer',
    }),
    farm: Object.freeze({
        label: 'Farm Hand',
        description: 'Rolled sleeves and practical indigo overalls.',
        top: 0xe9c36b,
        topSecondary: 0x315d8c,
        bottom: 0x284f78,
        footwear: 0x49382d,
        accent: 0xf2a83b,
        detail: 'overall',
    }),
    technician: Object.freeze({
        label: 'Plant Technician',
        description: 'Bright lab coat with hygienic teal detailing.',
        top: 0xe7f0ef,
        topSecondary: 0xb8d4d4,
        bottom: 0x24445b,
        footwear: 0x253139,
        accent: 0x1aa8a0,
        detail: 'technician',
    }),
    heritage: Object.freeze({
        label: 'Village Heritage',
        description: 'A modern kurta-inspired rural outfit.',
        top: 0xb84e42,
        topSecondary: 0xe6a85f,
        bottom: 0x27384a,
        footwear: 0x3c2b25,
        accent: 0xf0cf82,
        detail: 'heritage',
    }),
    trail: Object.freeze({
        label: 'Trail Runner',
        description: 'Lightweight activewear for long journeys.',
        top: 0x356b5b,
        topSecondary: 0x203f3a,
        bottom: 0x242d38,
        footwear: 0xe8e5d8,
        accent: 0xf0a33c,
        detail: 'trail',
    }),
});

export const DEFAULT_AVATAR_APPEARANCE = Object.freeze({
    skinTone: 'honey',
    outfit: 'dairy',
    hairStyle: 'crop',
    hairColor: 'espresso',
    headwear: 'none',
});

function normalizeChoice(value, catalog, fallback) {
    return Object.hasOwn(catalog, value) ? value : fallback;
}

export function normalizeAvatarAppearance(value = {}) {
    return {
        skinTone: normalizeChoice(value.skinTone, SKIN_TONES, DEFAULT_AVATAR_APPEARANCE.skinTone),
        outfit: normalizeChoice(value.outfit, OUTFIT_PRESETS, DEFAULT_AVATAR_APPEARANCE.outfit),
        hairStyle: normalizeChoice(value.hairStyle, HAIR_STYLES, DEFAULT_AVATAR_APPEARANCE.hairStyle),
        hairColor: normalizeChoice(value.hairColor, HAIR_COLORS, DEFAULT_AVATAR_APPEARANCE.hairColor),
        headwear: normalizeChoice(value.headwear, HEADWEAR_OPTIONS, DEFAULT_AVATAR_APPEARANCE.headwear),
    };
}

function material(name, color, options = {}) {
    const instance = new THREE.MeshStandardMaterial({
        color,
        roughness: options.roughness ?? 0.82,
        metalness: options.metalness ?? 0.03,
        flatShading: true,
        transparent: options.transparent ?? false,
        opacity: options.opacity ?? 1,
    });
    instance.name = `AVATAR_MAT_${name}`;
    return instance;
}

function createGeometries() {
    const pivotCylinder = new THREE.CylinderGeometry(0.5, 0.44, 1, 8, 1, false);
    pivotCylinder.translate(0, -0.5, 0);
    const taperedTorso = new THREE.CylinderGeometry(0.44, 0.38, 1, 8, 1, false);
    const unitCone = new THREE.ConeGeometry(0.5, 1, 6, 1, false);
    const facetedSoft = new THREE.IcosahedronGeometry(0.5, 1);
    return Object.freeze({
        torso: taperedTorso,
        pivotCylinder,
        box: new THREE.BoxGeometry(1, 1, 1),
        head: facetedSoft,
        soft: facetedSoft,
        round: new THREE.SphereGeometry(0.5, 8, 5),
        eye: new THREE.SphereGeometry(0.5, 6, 4),
        cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 10, 1, false),
        cone: unitCone,
    });
}

const GEOMETRIES = createGeometries();

function setMaterialColor(target, color) {
    target.color.setHex(color);
    target.needsUpdate = true;
}

function darker(color, amount = 0.82) {
    return new THREE.Color(color).multiplyScalar(amount).getHex();
}

function addMesh(parent, {
    name,
    geometry = GEOMETRIES.box,
    material: meshMaterial,
    position = [0, 0, 0],
    scale = [1, 1, 1],
    rotation = [0, 0, 0],
    shadow = true,
}) {
    const mesh = new THREE.Mesh(geometry, meshMaterial);
    mesh.name = name;
    mesh.position.fromArray(position);
    mesh.scale.fromArray(scale);
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    mesh.userData.ignoreCollision = true;
    mesh.userData.ignoreEditorSelection = true;
    parent.add(mesh);
    return mesh;
}

function addJoint(parent, name, position) {
    const joint = new THREE.Group();
    joint.name = name;
    joint.position.fromArray(position);
    joint.userData.ignoreCollision = true;
    joint.userData.ignoreEditorSelection = true;
    parent.add(joint);
    return joint;
}

function effectiveVisibility(object, boundary) {
    let current = object;
    while (current && current !== boundary) {
        if (!current.visible) return false;
        current = current.parent;
    }
    return boundary.visible;
}

function triangleCount(geometry) {
    if (!geometry) return 0;
    if (geometry.index) return geometry.index.count / 3;
    return (geometry.attributes.position?.count ?? 0) / 3;
}

export class PlayerAvatar {
    constructor({ appearance = DEFAULT_AVATAR_APPEARANCE } = {}) {
        this.group = new THREE.Group();
        this.group.name = 'OriginalPlayer_Visual';
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;

        this.materials = {
            skin: material('SKIN', 0xdca47c),
            skinShade: material('SKIN_SHADE', 0xb98563),
            hair: material('HAIR', 0x241914),
            eye: material('EYE', 0x15191c, { roughness: 0.48 }),
            eyeWhite: material('EYE_WHITE', 0xf6f1e7, { roughness: 0.62 }),
            top: material('TOP', 0xf4f0e7),
            topSecondary: material('TOP_SECONDARY', 0x1d6680),
            bottom: material('BOTTOM', 0x274758),
            footwear: material('FOOTWEAR', 0x26343b),
            accent: material('ACCENT', 0x27b7aa),
            headwear: material('HEADWEAR', 0x1d6680),
            headwearAccent: material('HEADWEAR_ACCENT', 0x27b7aa),
        };

        this.parts = {};
        this.hairGroups = {};
        this.headwearGroups = {};
        this.outfitGroups = {};
        this.buildBody();
        this.buildHair();
        this.buildHeadwear();
        this.buildOutfitDetails();
        this.appearance = normalizeAvatarAppearance(appearance);
        this.applyAppearance(this.appearance);
        this.group.userData.playerAvatar = this;
    }

    buildBody() {
        const mats = this.materials;
        const root = this.group;
        const torso = addJoint(root, 'Avatar_Torso', [0, 0.01, 0]);
        const torsoShell = addMesh(torso, {
            name: 'Avatar_TorsoShell',
            geometry: GEOMETRIES.torso,
            material: mats.top,
            position: [0, 0.27, 0],
            scale: [0.9, 0.58, 0.68],
        });
        addMesh(torso, {
            name: 'Avatar_Waist',
            geometry: GEOMETRIES.cylinder,
            material: mats.bottom,
            position: [0, -0.02, 0],
            scale: [0.68, 0.18, 0.54],
        });
        addMesh(torso, {
            name: 'Avatar_Neck',
            geometry: GEOMETRIES.cylinder,
            material: mats.skinShade,
            position: [0, 0.61, 0],
            scale: [0.2, 0.16, 0.2],
        });

        const head = addJoint(torso, 'Avatar_Head', [0, 0.64, 0]);
        addMesh(head, {
            name: 'Avatar_Face',
            geometry: GEOMETRIES.head,
            material: mats.skin,
            position: [0, 0.12, 0],
            scale: [0.67, 0.75, 0.65],
        });
        for (const side of [-1, 1]) {
            addMesh(head, {
                name: `Avatar_Ear_${side < 0 ? 'L' : 'R'}`,
                geometry: GEOMETRIES.soft,
                material: mats.skinShade,
                position: [side * 0.34, 0.12, 0],
                scale: [0.1, 0.15, 0.08],
                shadow: false,
            });
        }
        for (const side of [-1, 1]) {
            addMesh(head, {
                name: `Avatar_EyeWhite_${side < 0 ? 'L' : 'R'}`,
                geometry: GEOMETRIES.eye,
                material: mats.eyeWhite,
                position: [side * 0.115, 0.16, 0.303],
                scale: [0.105, 0.082, 0.045],
                shadow: false,
            });
            addMesh(head, {
                name: `Avatar_Eye_${side < 0 ? 'L' : 'R'}`,
                geometry: GEOMETRIES.eye,
                material: mats.eye,
                position: [side * 0.115, 0.16, 0.334],
                scale: [0.048, 0.054, 0.028],
                shadow: false,
            });
            addMesh(head, {
                name: `Avatar_Brow_${side < 0 ? 'L' : 'R'}`,
                material: mats.hair,
                position: [side * 0.115, 0.245, 0.32],
                scale: [0.13, 0.025, 0.025],
                rotation: [0, 0, side * -0.08],
                shadow: false,
            });
        }
        addMesh(head, {
            name: 'Avatar_Nose',
            geometry: GEOMETRIES.cone,
            material: mats.skinShade,
            position: [0, 0.095, 0.352],
            scale: [0.065, 0.09, 0.065],
            rotation: [Math.PI / 2, 0, 0],
            shadow: false,
        });
        addMesh(head, {
            name: 'Avatar_Smile',
            material: mats.eye,
            position: [0, 0.012, 0.328],
            scale: [0.105, 0.018, 0.022],
            shadow: false,
        });

        const makeArm = (side) => {
            const suffix = side < 0 ? 'L' : 'R';
            const arm = addJoint(torso, `Avatar_Arm_${suffix}`, [side * 0.34, 0.5, 0]);
            addMesh(arm, {
                name: `Avatar_UpperArm_${suffix}`,
                geometry: GEOMETRIES.pivotCylinder,
                material: mats.top,
                scale: [0.18, 0.35, 0.2],
            });
            const forearm = addJoint(arm, `Avatar_Forearm_${suffix}`, [0, -0.33, 0]);
            addMesh(forearm, {
                name: `Avatar_ForearmMesh_${suffix}`,
                geometry: GEOMETRIES.pivotCylinder,
                material: mats.skin,
                scale: [0.15, 0.29, 0.17],
            });
            addMesh(forearm, {
                name: `Avatar_Hand_${suffix}`,
                geometry: GEOMETRIES.soft,
                material: mats.skinShade,
                position: [0, -0.31, 0.018],
                scale: [0.17, 0.18, 0.15],
            });
            return { arm, forearm };
        };

        const makeLeg = (side) => {
            const suffix = side < 0 ? 'L' : 'R';
            const leg = addJoint(root, `Avatar_Leg_${suffix}`, [side * 0.155, -0.16, 0]);
            addMesh(leg, {
                name: `Avatar_Thigh_${suffix}`,
                geometry: GEOMETRIES.pivotCylinder,
                material: mats.bottom,
                scale: [0.25, 0.39, 0.28],
            });
            const calf = addJoint(leg, `Avatar_Calf_${suffix}`, [0, -0.365, 0]);
            addMesh(calf, {
                name: `Avatar_CalfMesh_${suffix}`,
                geometry: GEOMETRIES.pivotCylinder,
                material: mats.bottom,
                scale: [0.22, 0.34, 0.24],
            });
            addMesh(calf, {
                name: `Avatar_Shoe_${suffix}`,
                material: mats.footwear,
                position: [0, -0.34, 0.075],
                scale: [0.27, 0.13, 0.42],
            });
            return { leg, calf };
        };

        const leftArm = makeArm(-1);
        const rightArm = makeArm(1);
        const leftLeg = makeLeg(-1);
        const rightLeg = makeLeg(1);
        this.parts = {
            torso,
            torsoShell,
            head,
            leftArm: leftArm.arm,
            rightArm: rightArm.arm,
            leftForearm: leftArm.forearm,
            rightForearm: rightArm.forearm,
            leftLeg: leftLeg.leg,
            rightLeg: rightLeg.leg,
            leftCalf: leftLeg.calf,
            rightCalf: rightLeg.calf,
        };
    }

    buildHair() {
        const head = this.parts.head;
        const hair = this.materials.hair;
        const makeStyle = (id) => {
            const group = addJoint(head, `Avatar_Hair_${id}`, [0, 0, 0]);
            this.hairGroups[id] = group;
            return group;
        };
        const addScalp = (group, scale = [0.72, 0.35, 0.68], y = 0.32) => addMesh(group, {
            name: `${group.name}_Scalp`,
            geometry: GEOMETRIES.soft,
            material: hair,
            position: [0, y, -0.01],
            scale,
        });

        const crop = makeStyle('crop');
        addScalp(crop, [0.7, 0.31, 0.66], 0.32);
        for (const x of [-0.2, 0, 0.2]) {
            addMesh(crop, {
                name: `Avatar_Hair_crop_Tuft_${x}`,
                geometry: GEOMETRIES.cone,
                material: hair,
                position: [x, 0.43, 0.02],
                scale: [0.16, 0.11, 0.15],
                rotation: [0, 0, -x * 0.65],
                shadow: false,
            });
        }

        const waves = makeStyle('waves');
        addScalp(waves, [0.73, 0.39, 0.69], 0.31);
        for (const [x, y, z] of [[-0.3, 0.2, -0.03], [0.3, 0.2, -0.03], [-0.25, 0.36, 0.02], [0.25, 0.36, 0.02]]) {
            addMesh(waves, {
                name: `Avatar_Hair_waves_${x}_${y}`,
                geometry: GEOMETRIES.soft,
                material: hair,
                position: [x, y, z],
                scale: [0.2, 0.23, 0.19],
            });
        }

        const bun = makeStyle('bun');
        addScalp(bun, [0.7, 0.32, 0.66], 0.32);
        addMesh(bun, {
            name: 'Avatar_Hair_bun_Knot',
            geometry: GEOMETRIES.soft,
            material: hair,
            position: [0, 0.34, -0.34],
            scale: [0.31, 0.31, 0.28],
        });

        const braid = makeStyle('braid');
        addScalp(braid, [0.7, 0.34, 0.66], 0.32);
        // Keep the plait narrow and overlapping against the nape. The previous
        // widely-spaced round segments read as separate black circles from the
        // normal rear gameplay camera instead of one continuous braid.
        addMesh(braid, {
            name: 'Avatar_Hair_braid_Core',
            material: hair,
            position: [0, -0.08, -0.334],
            scale: [0.07, 0.56, 0.045],
        });
        for (let segment = 0; segment < 5; segment += 1) {
            const taper = 1 - segment * 0.08;
            addMesh(braid, {
                name: `Avatar_Hair_braid_${segment}`,
                material: hair,
                position: [0, 0.13 - segment * 0.1, -0.352],
                scale: [0.125 * taper, 0.135 * taper, 0.062 * taper],
                rotation: [0.04, 0, (segment % 2 === 0 ? -1 : 1) * 0.38],
            });
        }
        addMesh(braid, {
            name: 'Avatar_Hair_braid_Tie',
            geometry: GEOMETRIES.cylinder,
            material: this.materials.headwearAccent,
            position: [0, -0.38, -0.346],
            scale: [0.075, 0.045, 0.075],
            shadow: false,
        });
    }

    buildHeadwear() {
        const head = this.parts.head;
        const mats = this.materials;
        const makeOption = (id) => {
            const group = addJoint(head, `Avatar_Headwear_${id}`, [0, 0, 0]);
            this.headwearGroups[id] = group;
            return group;
        };
        this.headwearGroups.none = makeOption('none');

        const cap = makeOption('cap');
        addMesh(cap, {
            name: 'Avatar_Cap_Crown',
            geometry: GEOMETRIES.soft,
            material: mats.headwear,
            position: [0, 0.39, 0],
            scale: [0.74, 0.34, 0.7],
        });
        addMesh(cap, {
            name: 'Avatar_Cap_Brim',
            material: mats.headwearAccent,
            position: [0, 0.35, 0.34],
            scale: [0.42, 0.055, 0.34],
        });

        const straw = makeOption('straw');
        addMesh(straw, {
            name: 'Avatar_Straw_Brim',
            geometry: GEOMETRIES.cylinder,
            material: mats.headwear,
            position: [0, 0.39, 0],
            scale: [0.88, 0.055, 0.88],
        });
        addMesh(straw, {
            name: 'Avatar_Straw_Crown',
            geometry: GEOMETRIES.cylinder,
            material: mats.headwear,
            position: [0, 0.52, 0],
            scale: [0.52, 0.27, 0.52],
        });
        addMesh(straw, {
            name: 'Avatar_Straw_Band',
            geometry: GEOMETRIES.cylinder,
            material: mats.headwearAccent,
            position: [0, 0.44, 0],
            scale: [0.545, 0.065, 0.545],
        });

        const beanie = makeOption('beanie');
        addMesh(beanie, {
            name: 'Avatar_Beanie_Crown',
            geometry: GEOMETRIES.soft,
            material: mats.headwear,
            position: [0, 0.38, 0],
            scale: [0.72, 0.44, 0.68],
        });
        addMesh(beanie, {
            name: 'Avatar_Beanie_Cuff',
            geometry: GEOMETRIES.cylinder,
            material: mats.headwearAccent,
            position: [0, 0.3, 0],
            scale: [0.69, 0.12, 0.66],
        });

        const helmet = makeOption('helmet');
        addMesh(helmet, {
            name: 'Avatar_Helmet_Dome',
            geometry: GEOMETRIES.soft,
            material: mats.headwear,
            position: [0, 0.42, 0],
            scale: [0.76, 0.37, 0.72],
        });
        addMesh(helmet, {
            name: 'Avatar_Helmet_Rim',
            geometry: GEOMETRIES.cylinder,
            material: mats.headwearAccent,
            position: [0, 0.33, 0],
            scale: [0.78, 0.07, 0.74],
        });
        addMesh(helmet, {
            name: 'Avatar_Helmet_Ridge',
            material: mats.headwearAccent,
            position: [0, 0.59, 0],
            scale: [0.08, 0.13, 0.55],
        });
    }

    buildOutfitDetails() {
        const torso = this.parts.torso;
        const mats = this.materials;
        const makeDetail = (id) => {
            const group = addJoint(torso, `Avatar_Outfit_${id}`, [0, 0, 0]);
            this.outfitGroups[id] = group;
            return group;
        };

        const explorer = makeDetail('explorer');
        for (const side of [-1, 1]) {
            addMesh(explorer, {
                name: `Avatar_Explorer_Panel_${side}`,
                material: mats.topSecondary,
                position: [side * 0.16, 0.27, 0.245],
                scale: [0.16, 0.46, 0.055],
                rotation: [0, 0, side * 0.035],
            });
        }
        addMesh(explorer, {
            name: 'Avatar_Explorer_Collar',
            material: mats.accent,
            position: [0, 0.51, 0.27],
            scale: [0.28, 0.075, 0.055],
        });
        addMesh(explorer, {
            name: 'Avatar_Explorer_Badge',
            material: mats.accent,
            position: [0.18, 0.33, 0.283],
            scale: [0.09, 0.075, 0.025],
            shadow: false,
        });

        const overall = makeDetail('overall');
        addMesh(overall, {
            name: 'Avatar_Overall_Bib',
            material: mats.topSecondary,
            position: [0, 0.23, 0.25],
            scale: [0.36, 0.33, 0.055],
        });
        for (const side of [-1, 1]) {
            addMesh(overall, {
                name: `Avatar_Overall_Strap_${side}`,
                material: mats.topSecondary,
                position: [side * 0.13, 0.46, 0.257],
                scale: [0.07, 0.28, 0.045],
                rotation: [0, 0, side * -0.1],
            });
        }
        addMesh(overall, {
            name: 'Avatar_Overall_Pocket',
            material: mats.accent,
            position: [0, 0.23, 0.283],
            scale: [0.19, 0.13, 0.025],
            shadow: false,
        });

        const technician = makeDetail('technician');
        for (const side of [-1, 1]) {
            addMesh(technician, {
                name: `Avatar_LabCoat_Panel_${side}`,
                material: mats.topSecondary,
                position: [side * 0.15, 0.22, 0.253],
                scale: [0.17, 0.56, 0.06],
            });
        }
        addMesh(technician, {
            name: 'Avatar_LabCoat_Placket',
            material: mats.accent,
            position: [0, 0.28, 0.289],
            scale: [0.035, 0.44, 0.025],
            shadow: false,
        });
        addMesh(technician, {
            name: 'Avatar_LabCoat_Pocket',
            material: mats.accent,
            position: [-0.18, 0.16, 0.288],
            scale: [0.13, 0.11, 0.025],
            shadow: false,
        });

        const heritage = makeDetail('heritage');
        addMesh(heritage, {
            name: 'Avatar_Heritage_Placket',
            material: mats.topSecondary,
            position: [0, 0.36, 0.277],
            scale: [0.075, 0.32, 0.04],
        });
        addMesh(heritage, {
            name: 'Avatar_Heritage_Collar',
            material: mats.accent,
            position: [0, 0.53, 0.24],
            scale: [0.26, 0.08, 0.06],
        });
        addMesh(heritage, {
            name: 'Avatar_Heritage_Sash',
            material: mats.topSecondary,
            position: [0, 0.03, 0.01],
            scale: [0.69, 0.09, 0.56],
        });

        const trail = makeDetail('trail');
        addMesh(trail, {
            name: 'Avatar_Trail_ChestStripe',
            material: mats.accent,
            position: [0, 0.34, 0.275],
            scale: [0.42, 0.1, 0.045],
            rotation: [0, 0, -0.12],
        });
        for (const side of [-1, 1]) {
            addMesh(trail, {
                name: `Avatar_Trail_Shoulder_${side}`,
                material: mats.topSecondary,
                position: [side * 0.29, 0.47, 0.04],
                scale: [0.18, 0.11, 0.48],
            });
        }
    }

    applyAppearance(value = {}) {
        this.appearance = normalizeAvatarAppearance({ ...this.appearance, ...value });
        const skin = SKIN_TONES[this.appearance.skinTone].color;
        const hair = HAIR_COLORS[this.appearance.hairColor].color;
        const outfit = OUTFIT_PRESETS[this.appearance.outfit];
        setMaterialColor(this.materials.skin, skin);
        setMaterialColor(this.materials.skinShade, darker(skin, 0.82));
        setMaterialColor(this.materials.hair, hair);
        setMaterialColor(this.materials.top, outfit.top);
        setMaterialColor(this.materials.topSecondary, outfit.topSecondary);
        setMaterialColor(this.materials.bottom, outfit.bottom);
        setMaterialColor(this.materials.footwear, outfit.footwear);
        setMaterialColor(this.materials.accent, outfit.accent);
        const headwearPalette = {
            straw: [0xd9b765, 0x7b3e2d],
            helmet: [0xf2b63d, 0x263a43],
            beanie: [outfit.topSecondary, outfit.accent],
            cap: [outfit.topSecondary, outfit.accent],
            none: [outfit.topSecondary, outfit.accent],
        }[this.appearance.headwear];
        setMaterialColor(this.materials.headwear, headwearPalette[0]);
        setMaterialColor(this.materials.headwearAccent, headwearPalette[1]);

        for (const [id, group] of Object.entries(this.outfitGroups)) group.visible = id === outfit.detail;
        for (const [id, group] of Object.entries(this.headwearGroups)) group.visible = id === this.appearance.headwear;
        const hidesHair = HEADWEAR_OPTIONS[this.appearance.headwear].hidesHair;
        for (const [id, group] of Object.entries(this.hairGroups)) {
            group.visible = !hidesHair && id === this.appearance.hairStyle;
        }
        return { ...this.appearance };
    }

    updateAnimation({ elapsedTime = 0, walkCycle = 0, moveBlend = 0, isRunning = false, grounded = true } = {}) {
        const move = THREE.MathUtils.clamp(moveBlend, 0, 1);
        const run = isRunning ? 1 : 0;
        const stride = (0.76 + run * 0.24) * move;
        const gait = Math.sin(walkCycle);
        const opposing = Math.sin(walkCycle + Math.PI);
        const doubleStep = Math.abs(Math.sin(walkCycle * 2));
        const breath = Math.sin(elapsedTime * 2.15) * 0.007 * (1 - move);
        const bob = doubleStep * (0.035 + run * 0.018) * move;
        const airborne = grounded ? 0 : 1;

        this.parts.leftArm.rotation.x = opposing * stride * 0.82 - airborne * 0.2;
        this.parts.rightArm.rotation.x = gait * stride * 0.82 - airborne * 0.2;
        this.parts.leftArm.rotation.z = 0.035;
        this.parts.rightArm.rotation.z = -0.035;
        this.parts.leftForearm.rotation.x = -0.16 - Math.max(0, -gait) * move * (0.38 + run * 0.28) - airborne * 0.35;
        this.parts.rightForearm.rotation.x = -0.16 - Math.max(0, gait) * move * (0.38 + run * 0.28) - airborne * 0.35;

        this.parts.leftLeg.rotation.x = gait * stride;
        this.parts.rightLeg.rotation.x = opposing * stride;
        this.parts.leftCalf.rotation.x = Math.max(0, -gait) * move * (0.66 + run * 0.34) + airborne * 0.42;
        this.parts.rightCalf.rotation.x = Math.max(0, gait) * move * (0.66 + run * 0.34) + airborne * 0.42;

        this.parts.torso.position.y = 0.01 + breath + bob - airborne * 0.025;
        this.parts.torso.rotation.x = -move * (0.035 + run * 0.07);
        this.parts.torso.rotation.y = gait * move * 0.045;
        this.parts.head.rotation.x = move * 0.018 + airborne * 0.08;
        this.parts.head.rotation.y = -this.parts.torso.rotation.y * 0.65 + Math.sin(elapsedTime * 0.62) * 0.018 * (1 - move);
        this.parts.head.rotation.z = Math.sin(elapsedTime * 0.9) * 0.008 * (1 - move);
    }

    getDebugState() {
        const allMeshes = [];
        const visibleMeshes = [];
        const geometries = new Set();
        const materials = new Set();
        let visibleTriangles = 0;
        this.group.traverse((object) => {
            if (!object.isMesh) return;
            allMeshes.push(object);
            geometries.add(object.geometry.uuid);
            const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
            for (const entry of meshMaterials) materials.add(entry.uuid);
            if (effectiveVisibility(object, this.group)) {
                visibleMeshes.push(object);
                visibleTriangles += triangleCount(object.geometry);
            }
        });
        return {
            appearance: { ...this.appearance },
            allMeshCount: allMeshes.length,
            visibleMeshCount: visibleMeshes.length,
            uniqueGeometryCount: geometries.size,
            uniqueMaterialCount: materials.size,
            visibleTriangleCount: Math.round(visibleTriangles),
            estimatedDrawCalls: visibleMeshes.length,
            skinnedMeshCount: 0,
            textureCount: 0,
        };
    }

    dispose() {
        for (const entry of Object.values(this.materials)) entry.dispose();
        this.group.removeFromParent();
    }
}
