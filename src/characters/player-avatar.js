import * as THREE from 'three';
import { RiggedCharacter } from './rigged-character.js';

export const OUTFIT_PRESETS = Object.freeze({
    dairy: Object.freeze({
        label: 'Dairy Explorer',
        description: 'Clean field clothing with dairy-blue accents.',
        top: 0xf4f0e7,
        topSecondary: 0x1d6680,
        bottom: 0x274758,
        footwear: 0x26343b,
        accent: 0x27b7aa,
    }),
    farm: Object.freeze({
        label: 'Farm Hand',
        description: 'Practical ochre and indigo farm clothing.',
        top: 0xe9c36b,
        topSecondary: 0x315d8c,
        bottom: 0x284f78,
        footwear: 0x49382d,
        accent: 0xf2a83b,
    }),
    technician: Object.freeze({
        label: 'Plant Technician',
        description: 'A bright hygienic uniform with teal detailing.',
        top: 0xe7f0ef,
        topSecondary: 0xb8d4d4,
        bottom: 0x24445b,
        footwear: 0x253139,
        accent: 0x1aa8a0,
    }),
    heritage: Object.freeze({
        label: 'Village Heritage',
        description: 'Warm rural colors inspired by a modern kurta.',
        top: 0xb84e42,
        topSecondary: 0xe6a85f,
        bottom: 0x27384a,
        footwear: 0x3c2b25,
        accent: 0xf0cf82,
    }),
    trail: Object.freeze({
        label: 'Trail Runner',
        description: 'Lightweight green activewear for long journeys.',
        top: 0x356b5b,
        topSecondary: 0x203f3a,
        bottom: 0x242d38,
        footwear: 0xe8e5d8,
        accent: 0xf0a33c,
    }),
});

export const DEFAULT_AVATAR_APPEARANCE = Object.freeze({ outfit: 'dairy' });

export function normalizeAvatarAppearance(value = {}) {
    return {
        outfit: Object.hasOwn(OUTFIT_PRESETS, value.outfit)
            ? value.outfit
            : DEFAULT_AVATAR_APPEARANCE.outfit,
    };
}

function paletteForAppearance(appearance) {
    const outfit = OUTFIT_PRESETS[appearance.outfit];
    return {
        // Identity is intentionally fixed. Only the clothing palette is
        // customizable so no incompatible legacy face/hair parts are needed.
        skin: 0xdca47c,
        hair: 0x241914,
        top: outfit.top,
        topSecondary: outfit.topSecondary,
        bottom: outfit.bottom,
        footwear: outfit.footwear,
        accent: outfit.accent,
    };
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
    return geometry.index
        ? geometry.index.count / 3
        : (geometry.attributes.position?.count ?? 0) / 3;
}

export class PlayerAvatar {
    constructor({ appearance = DEFAULT_AVATAR_APPEARANCE } = {}) {
        this.group = new THREE.Group();
        this.group.name = 'OriginalPlayer_Visual';
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        // This trial deliberately exposes only the imported anatomical base.
        // Keep the wardrobe data dormant so it can be restored without
        // rebuilding the player system after the rig is approved.
        this.supportsOutfits = false;

        this.appearance = normalizeAvatarAppearance(appearance);
        this.rig = new RiggedCharacter({
            name: 'PlayerSharedRig',
            variant: 'male',
            palette: paletteForAppearance(this.appearance),
            visualOffsetY: -1,
            initialAnimation: 'Idle',
            // The world shadow map is intentionally refreshed below display
            // rate. A skinned player in that pass leaves a delayed silhouette
            // while walking, so gameplay supplies a cheap contact shadow.
            castShadow: false,
            // The PLANAR trial intentionally uses the authored base mesh only.
            features: false,
        });
        this.group.add(this.rig.group);
        this.ready = this.rig.whenReady();
        this.lastAnimationTime = null;
        this.motionState = 'Idle';
        this.group.userData.playerAvatar = this;
    }

    applyAppearance(value = {}) {
        this.appearance = normalizeAvatarAppearance({ ...this.appearance, ...value });
        this.rig.applyPalette(paletteForAppearance(this.appearance));
        return { ...this.appearance };
    }

    updateAnimation({ elapsedTime = 0, moveBlend = 0, isRunning = false, grounded = true } = {}) {
        const delta = this.lastAnimationTime == null
            ? 0
            : THREE.MathUtils.clamp(elapsedTime - this.lastAnimationTime, 0, 0.1);
        this.lastAnimationTime = elapsedTime;

        const move = THREE.MathUtils.clamp(moveBlend, 0, 1);
        // A small hysteresis band prevents Idle/Walk from switching every
        // frame as acceleration crosses the threshold.
        const moving = this.motionState === 'Idle' ? move > 0.11 : move > 0.045;
        const nextState = !grounded
            ? 'Jump'
            : moving
                ? (isRunning ? 'Run' : 'Walk')
                : 'Idle';

        let fade = 0.2;
        if (nextState === 'Jump') fade = 0.1;
        else if (this.motionState === 'Jump') fade = 0.16;
        else if ((nextState === 'Run') !== (this.motionState === 'Run')) fade = 0.18;

        const timeScale = nextState === 'Jump'
            // The authored 1.42 s takeoff/landing clip is compressed to match
            // the controller's roughly 0.82 s physical airtime.
            ? 1.7
            : nextState === 'Walk'
                ? THREE.MathUtils.lerp(0.78, 1.18, move)
                : nextState === 'Run'
                    ? THREE.MathUtils.lerp(0.92, 1.14, move)
                    : 1;

        this.rig.setAnimation(nextState, { fade, timeScale });
        this.rig.update(delta);
        this.motionState = nextState;
    }

    whenReady() {
        return this.ready;
    }

    getDebugState() {
        const allMeshes = [];
        const visibleMeshes = [];
        const geometries = new Set();
        const materials = new Set();
        let visibleTriangles = 0;
        let skinnedMeshCount = 0;
        this.group.traverse((object) => {
            if (!object.isMesh) return;
            if (object.isSkinnedMesh) skinnedMeshCount += 1;
            allMeshes.push(object);
            geometries.add(object.geometry.uuid);
            const meshMaterials = Array.isArray(object.material) ? object.material : [object.material];
            for (const material of meshMaterials) materials.add(material.uuid);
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
            skinnedMeshCount,
            textureCount: 0,
            rigReady: Boolean(this.rig.ready),
            animationCount: this.rig.actions.size,
            animation: this.motionState,
        };
    }

    dispose() {
        this.rig.dispose();
        this.group.removeFromParent();
    }
}
