import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ASSETS } from '../config/assets.js';
import { AvatarClothing } from './avatar-clothing.js';

const VARIANT_URLS = Object.freeze({
    male: ASSETS.models.characters.humanoidMale,
    female: ASSETS.models.characters.humanoidFemale,
});

const VARIANT_SPECIALIST_URLS = Object.freeze({
    male: ASSETS.models.characters.humanoidMaleSpecialistAnimations,
    female: ASSETS.models.characters.humanoidFemaleSpecialistAnimations,
});

export const DEFAULT_CHARACTER_PALETTE = Object.freeze({
    skin: 0xdca47c,
    hair: 0x241914,
    top: 0xf4f0e7,
    topSecondary: 0x1d6680,
    bottom: 0x274758,
    footwear: 0x26343b,
    accent: 0x27b7aa,
});

export const CHARACTER_PROFILES = Object.freeze({
    worker: Object.freeze({ variant: 'male', outfit: 'factory', hair: 0x3a2a20, top: 0xf2f3f5, topSecondary: 0x2e5fa8, bottom: 0x27476e, footwear: 0x343942, accent: 0x3a6fc4 }),
    factoryStaffFemale: Object.freeze({ variant: 'female', outfit: 'factory', features: true, hair: 0x3f302a, top: 0xd5dfdc, topSecondary: 0x0f4050, bottom: 0x061725, footwear: 0x030608, accent: 0x05ac9e }),
    delivery: Object.freeze({ variant: 'male', outfit: 'delivery', features: true, hair: 0x2c211c, top: 0xed5d0e, topSecondary: 0x0a283c, bottom: 0x0d1318, footwear: 0x030609, accent: 0xf6b01b }),
    buddy: Object.freeze({ variant: 'male', hair: 0x2c211c, top: 0xf3a847, topSecondary: 0x3f7f72, bottom: 0x27584f, footwear: 0x3c332e, accent: 0xd65b45 }),
    explorer: Object.freeze({ variant: 'female', hair: 0x3d3a48, top: 0xf2bf43, topSecondary: 0xb84d4d, bottom: 0x91423f, footwear: 0x3d3a48, accent: 0x64635f }),
    caretaker: Object.freeze({ variant: 'female', hair: 0x4f2f25, top: 0x7f4b9c, topSecondary: 0xd49a3e, bottom: 0x315d68, footwear: 0x49382d, accent: 0xe3bd63 }),
    farmer: Object.freeze({ variant: 'male', hair: 0x3b2a22, top: 0x4d7b42, topSecondary: 0xd8aa42, bottom: 0x315d8c, footwear: 0x49382d, accent: 0xf2c75c }),
    mccFarmerMale: Object.freeze({ variant: 'male', hair: 0x35271f, top: 0x4f813f, topSecondary: 0xd6a43c, bottom: 0x2f5d87, footwear: 0x44352c, accent: 0xe9c662 }),
    mccFarmerFemale: Object.freeze({ variant: 'female', hair: 0x4c2c25, top: 0xa64f73, topSecondary: 0xe0a348, bottom: 0x315c70, footwear: 0x49352e, accent: 0xf0c875 }),
    technician: Object.freeze({ variant: 'male', outfit: 'factory', hair: 0x272b2d, top: 0xe7f0ef, topSecondary: 0xb8d4d4, bottom: 0x24445b, footwear: 0x253139, accent: 0x1aa8a0 }),
    supervisor: Object.freeze({ variant: 'female', outfit: 'supervisor', features: true, hair: 0x55362b, top: 0xe9e3d6, topSecondary: 0x2f6b75, bottom: 0x354554, footwear: 0x29343a, accent: 0xd09c36 }),
    resident: Object.freeze({ variant: 'female', outfit: 'resident', features: true, hair: 0x3d2926, top: 0x7c304f, topSecondary: 0xdba57f, bottom: 0x133e45, footwear: 0x1b1312, accent: 0xd98334 }),
});

const loader = new GLTFLoader();
const sourcePromises = new Map();
const loadCounts = new Map();
const specialistAnimationPromises = new Map();

const BASIC_ANIMATION_ALIASES = Object.freeze({
    CarryIdle: 'Idle',
    CarryWalk: 'Walk',
    Inspect: 'Idle',
    Operate: 'Idle',
    Pet: 'Idle',
    Pour: 'Idle',
    Sit: 'Idle',
    Smell: 'Idle',
    Talk: 'Idle',
    Taste: 'Idle',
    Work: 'Idle',
});

function normalizeVariant(value) {
    return value === 'female' ? 'female' : 'male';
}

function normalizeColor(value, fallback) {
    if (value?.isColor) return value.getHex();
    return Number.isFinite(value) ? value : fallback;
}

export function normalizeCharacterPalette(value = {}) {
    return {
        skin: normalizeColor(value.skin, DEFAULT_CHARACTER_PALETTE.skin),
        hair: normalizeColor(value.hair, DEFAULT_CHARACTER_PALETTE.hair),
        top: normalizeColor(value.top ?? value.shirt, DEFAULT_CHARACTER_PALETTE.top),
        topSecondary: normalizeColor(value.topSecondary ?? value.overall, DEFAULT_CHARACTER_PALETTE.topSecondary),
        bottom: normalizeColor(value.bottom ?? value.overall, DEFAULT_CHARACTER_PALETTE.bottom),
        footwear: normalizeColor(value.footwear, DEFAULT_CHARACTER_PALETTE.footwear),
        accent: normalizeColor(value.accent ?? value.cap, DEFAULT_CHARACTER_PALETTE.accent),
    };
}

function loadSource(variant) {
    const key = normalizeVariant(variant);
    if (!sourcePromises.has(key)) {
        loadCounts.set(key, (loadCounts.get(key) ?? 0) + 1);
        // Asset registry paths are page-relative for the main entry point.
        // Resolve them from the site root so isolated test/editor routes load
        // the exact same shared character files.
        const url = VARIANT_URLS[key].replace(/^\.\//, '/');
        const specialistUrl = VARIANT_SPECIALIST_URLS[key].replace(/^\.\//, '/');
        if (!specialistAnimationPromises.has(key)) {
            specialistAnimationPromises.set(key, loader.loadAsync(specialistUrl));
        }
        sourcePromises.set(key, Promise.all([
            loader.loadAsync(url),
            specialistAnimationPromises.get(key),
        ]).then(([source, specialist]) => {
            const clipNames = new Set(source.animations.map((clip) => clip.name));
            source.animations = [
                ...source.animations,
                ...specialist.animations.filter((clip) => !clipNames.has(clip.name)),
            ];
            return source;
        }));
    }
    return sourcePromises.get(key);
}

function createPaletteMaterial(palette) {
    const uniforms = {
        skin: { value: new THREE.Color(palette.skin) },
    };
    const material = new THREE.MeshStandardMaterial({
        name: 'PLANAR_CHARACTER_BASE',
        color: palette.skin,
        roughness: 0.72,
        metalness: 0,
        flatShading: false,
    });
    material.userData.characterPalette = uniforms;
    return material;
}

function updatePaletteMaterial(material, palette) {
    const uniforms = material?.userData?.characterPalette;
    if (!uniforms) return;
    uniforms.skin.value.setHex(palette.skin);
    material.color.setHex(palette.skin);
}

function disposeObjectMaterial(object) {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) material?.dispose?.();
}

const HEAD_FEATURE_GEOMETRIES = Object.freeze({
    hair: new THREE.SphereGeometry(0.5, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5),
    eye: new THREE.SphereGeometry(0.5, 8, 6),
});

const HEAD_FEATURE_LAYOUTS = Object.freeze({
    male: Object.freeze({
        hairPosition: Object.freeze([0, 0.135, 0.025]),
        hairScale: Object.freeze([0.2, 0.17, 0.24]),
        eyeX: 0.038,
        eyeY: 0.105,
        eyeZ: 0.119,
    }),
    female: Object.freeze({
        hairPosition: Object.freeze([0, 0.137, 0.03]),
        hairScale: Object.freeze([0.24, 0.18, 0.25]),
        eyeX: 0.044,
        eyeY: 0.103,
        eyeZ: 0.075,
    }),
});

function addHeadFeatures(character) {
    const head = character.getBone('head') ?? character.getBone('Head');
    if (!head) return;
    const settings = character.features === true
        ? { hair: true, eyes: true }
        : { hair: true, eyes: true, ...character.features };
    const layout = HEAD_FEATURE_LAYOUTS[character.variant];
    const group = new THREE.Group();
    group.name = `${character.group.name}_HeadFeatures`;

    let hairMaterial = null;
    if (settings.hair) {
        hairMaterial = new THREE.MeshStandardMaterial({
            name: 'RIGGED_CHARACTER_HAIR',
            color: character.palette.hair,
            roughness: 0.9,
            metalness: 0,
            flatShading: true,
        });
        const hair = new THREE.Mesh(HEAD_FEATURE_GEOMETRIES.hair, hairMaterial);
        hair.name = `${character.group.name}_Hair`;
        hair.position.fromArray(layout.hairPosition);
        hair.scale.fromArray(layout.hairScale);
        hair.castShadow = character.castShadow;
        group.add(hair);
    }

    let eyeMaterial = null;
    if (settings.eyes) {
        eyeMaterial = settings.eyeMaterial ?? new THREE.MeshStandardMaterial({
            name: 'RIGGED_CHARACTER_EYES',
            color: 0x15191c,
            roughness: 0.52,
            metalness: 0,
        });
        const eyes = new THREE.InstancedMesh(HEAD_FEATURE_GEOMETRIES.eye, eyeMaterial, 2);
        eyes.name = `${character.group.name}_Eyes`;
        const matrix = new THREE.Matrix4();
        for (const [index, x] of [-layout.eyeX, layout.eyeX].entries()) {
            matrix.compose(
                new THREE.Vector3(x, layout.eyeY, layout.eyeZ),
                new THREE.Quaternion(),
                new THREE.Vector3(0.016, 0.016, 0.01),
            );
            eyes.setMatrixAt(index, matrix);
        }
        eyes.instanceMatrix.needsUpdate = true;
        group.add(eyes);
    }
    group.traverse((object) => {
        object.userData.ignoreCollision = true;
        object.userData.ignoreEditorSelection = true;
    });
    head.add(group);
    character.headFeatures = group;
    character.featureMaterials = { hair: hairMaterial, eyes: eyeMaterial };
}

export class RiggedCharacter {
    constructor({
        name = 'RiggedCharacter',
        variant = 'male',
        profile = null,
        palette = {},
        visualYaw = 0,
        visualOffsetY = 0,
        scale = 1,
        widthScale = 1,
        depthScale = 1,
        initialAnimation = 'Idle',
        features = null,
        outfit = null,
        outfitAssets = undefined,
        castShadow = true,
        receiveShadow = true,
    } = {}) {
        const selectedProfile = typeof profile === 'string' ? CHARACTER_PROFILES[profile] : profile;
        this.variant = normalizeVariant(selectedProfile?.variant ?? variant);
        this.palette = normalizeCharacterPalette({ ...selectedProfile, ...palette });
        this.group = new THREE.Group();
        this.group.name = name;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        this.visual = new THREE.Group();
        this.visual.name = `${name}_RigVisual`;
        this.visual.rotation.y = visualYaw;
        this.visual.position.y = visualOffsetY;
        // Base meshes already have finished anatomical proportions. Keep any
        // optional caller scaling visual-only so paths and collision stay put.
        this.visual.scale.set(scale * widthScale, scale, scale * depthScale);
        this.group.add(this.visual);
        this.scene = null;
        this.mixer = null;
        this.actions = new Map();
        this.materials = new Set();
        this.ready = false;
        this.disposed = false;
        this.requestedAnimation = initialAnimation;
        this.features = features ?? selectedProfile?.features ?? false;
        this.outfit = outfit ?? selectedProfile?.outfit ?? null;
        this.outfitAssets = outfitAssets;
        this.clothing = null;
        this.castShadow = castShadow;
        this.receiveShadow = receiveShadow;
        this.currentAnimation = null;
        this.loadError = null;
        this.loadPromise = this.load();
    }

    async load() {
        try {
            const source = await loadSource(this.variant);
            if (this.disposed) return this;
            this.scene = SkeletonUtils.clone(source.scene);
            this.scene.name = `${this.group.name}_${this.variant}`;
            this.scene.traverse((object) => {
                object.userData.ignoreCollision = true;
                object.userData.ignoreEditorSelection = true;
                if (!object.isMesh) return;
                object.castShadow = this.castShadow;
                object.receiveShadow = this.receiveShadow;
                object.frustumCulled = true;
                const material = createPaletteMaterial(this.palette);
                object.material = material;
                this.materials.add(material);
            });
            this.visual.add(this.scene);
            if (this.features) addHeadFeatures(this);
            this.mixer = new THREE.AnimationMixer(this.scene);
            for (const clip of source.animations) {
                const action = this.mixer.clipAction(clip);
                if (clip.name === 'Jump' || clip.name === 'Pour') {
                    action.setLoop(THREE.LoopOnce, 1);
                    action.clampWhenFinished = true;
                }
                this.actions.set(clip.name, action);
            }
            this.ready = true;
            this.setAnimation(this.requestedAnimation, { fade: 0 });
            if (this.outfit) {
                this.clothing = new AvatarClothing({
                    rig: this,
                    ...(this.outfitAssets ? { assets: this.outfitAssets } : {}),
                    castShadow: this.castShadow,
                    receiveShadow: this.receiveShadow,
                });
                await this.clothing.setOutfit(this.outfit);
            }
            this.group.userData.riggedCharacter = this;
            this.group.dispatchEvent({ type: 'character-ready', character: this });
            return this;
        } catch (error) {
            this.loadError = error;
            console.error(`[character-rig] failed to load ${this.variant} character`, error);
            return this;
        }
    }

    whenReady() {
        return this.loadPromise;
    }

    applyPalette(value = {}) {
        this.palette = normalizeCharacterPalette({ ...this.palette, ...value });
        for (const material of this.materials) updatePaletteMaterial(material, this.palette);
        this.featureMaterials?.hair?.color.setHex(this.palette.hair);
        return { ...this.palette };
    }

    async setOutfit(outfit = 'base') {
        this.outfit = outfit;
        if (!this.ready) await this.whenReady();
        if (!this.ready || this.disposed) return false;
        if (!this.clothing) {
            this.clothing = new AvatarClothing({
                rig: this,
                ...(this.outfitAssets ? { assets: this.outfitAssets } : {}),
                castShadow: this.castShadow,
                receiveShadow: this.receiveShadow,
            });
        }
        return this.clothing.setOutfit(outfit);
    }

    setAnimation(name, { fade = 0.16, progress = null, timeScale = 1 } = {}) {
        this.requestedAnimation = name;
        if (!this.ready) return false;
        const resolvedName = this.actions.has(name)
            ? name
            : (BASIC_ANIMATION_ALIASES[name] ?? 'Idle');
        const next = this.actions.get(resolvedName) ?? this.actions.get('Idle');
        if (!next) return false;
        if (this.currentAnimation !== next) {
            const previous = this.currentAnimation;
            next.reset().enabled = true;
            next.setEffectiveWeight(1).play();
            if (previous && fade > 0) next.crossFadeFrom(previous, fade, false);
            else previous?.stop();
            this.currentAnimation = next;
        }
        next.setEffectiveTimeScale(Number.isFinite(timeScale) ? Math.max(0.05, timeScale) : 1);
        if (Number.isFinite(progress)) {
            next.paused = true;
            next.time = THREE.MathUtils.clamp(progress, 0, 1) * next.getClip().duration;
            this.mixer.update(0);
        } else {
            next.paused = false;
        }
        return true;
    }

    update(delta) {
        if (!this.ready || this.disposed) return;
        this.mixer.update(Math.min(Math.max(delta, 0), 0.1));
    }

    getBone(name) {
        return this.scene?.getObjectByName(name) ?? null;
    }

    getDebugState() {
        let skinnedMeshCount = 0;
        let triangleCount = 0;
        let vertexCount = 0;
        this.scene?.traverse((object) => {
            if (!object.isSkinnedMesh) return;
            skinnedMeshCount += 1;
            vertexCount += object.geometry.attributes.position?.count ?? 0;
            triangleCount += object.geometry.index
                ? object.geometry.index.count / 3
                : (object.geometry.attributes.position?.count ?? 0) / 3;
        });
        return {
            ready: this.ready,
            variant: this.variant,
            skinnedMeshCount,
            vertexCount,
            triangleCount: Math.round(triangleCount),
            materialCount: this.materials.size,
            animationCount: this.actions.size,
            animation: this.currentAnimation?.getClip().name ?? this.requestedAnimation,
            clothing: this.clothing?.getDebugState() ?? null,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.mixer?.stopAllAction();
        this.clothing?.dispose();
        this.scene?.traverse(disposeObjectMaterial);
        this.group.removeFromParent();
        this.actions.clear();
        this.materials.clear();
    }
}

export function getRiggedCharacterCacheDebug() {
    return {
        variants: [...sourcePromises.keys()],
        loads: Object.fromEntries(loadCounts),
    };
}
