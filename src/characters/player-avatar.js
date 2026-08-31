import * as THREE from 'three';
import { RiggedCharacter } from './rigged-character.js';

export const OUTFIT_PRESETS = Object.freeze({
    base: Object.freeze({
        label: 'Base Template',
        description: 'The original unmodified male PLANAR character base.',
        variant: 'male',
        features: false,
        skin: 0xdca47c,
        hair: 0x241914,
        top: 0xdca47c,
        topSecondary: 0xdca47c,
        bottom: 0xdca47c,
        footwear: 0xdca47c,
        accent: 0x9b6c52,
    }),
    dairy: Object.freeze({
        label: 'Dairy Field Uniform',
        description: 'Fitted dairy jacket, work trousers, and safety boots.',
        variant: 'male',
        features: false,
        skin: 0xdca47c,
        hair: 0x241914,
        top: 0xe7edeb,
        topSecondary: 0x0e4d64,
        bottom: 0x051b28,
        footwear: 0x030609,
        accent: 0x048f82,
    }),
    factory: Object.freeze({
        label: 'Factory Staff',
        description: 'Hygienic work jacket with teal safety bands.',
        variant: 'male',
        features: false,
        skin: 0xdca47c,
        hair: 0x241914,
        top: 0xd5dfdc,
        topSecondary: 0x0f4050,
        bottom: 0x061725,
        footwear: 0x030608,
        accent: 0x05ac9e,
    }),
    supervisor: Object.freeze({
        label: 'Supervisor',
        description: 'Structured female uniform with teal and gold authority accents.',
        variant: 'female',
        features: true,
        skin: 0xd8a27c,
        hair: 0x55362b,
        top: 0xdfd8c6,
        topSecondary: 0x0a4650,
        bottom: 0x121b21,
        footwear: 0x050709,
        accent: 0xc98925,
    }),
});

export const DEFAULT_AVATAR_APPEARANCE = Object.freeze({ outfit: 'dairy' });

const LEGACY_OUTFIT_MAP = Object.freeze({
    technician: 'factory',
    farm: 'dairy',
    heritage: 'dairy',
    trail: 'dairy',
});

export function normalizeAvatarAppearance(value = {}) {
    const outfit = LEGACY_OUTFIT_MAP[value.outfit] ?? value.outfit;
    return {
        outfit: Object.hasOwn(OUTFIT_PRESETS, outfit)
            ? outfit
            : DEFAULT_AVATAR_APPEARANCE.outfit,
    };
}

function paletteForOutfit(outfitId) {
    const outfit = OUTFIT_PRESETS[outfitId] ?? OUTFIT_PRESETS.dairy;
    return {
        skin: outfit.skin,
        hair: outfit.hair,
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
    constructor({ appearance = DEFAULT_AVATAR_APPEARANCE, outfitAssets = undefined } = {}) {
        this.group = new THREE.Group();
        this.group.name = 'OriginalPlayer_Visual';
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        this.group.userData.playerAvatar = this;
        this.supportsOutfits = true;

        this.outfitAssets = outfitAssets;
        this.appearance = normalizeAvatarAppearance(appearance);
        this.rigSlots = new Map();
        this.activeSlot = null;
        this.activeOutfit = null;
        this.rig = null;
        this.clothing = null;
        this.transitionState = 'loading';
        this.transitionError = null;
        this.requestVersion = 0;
        this.lastAnimationTime = null;
        this.motionState = 'Idle';
        this.disposed = false;
        this.ready = this.activateAppearance(this.appearance.outfit);
    }

    createRigSlot(variant, initialOutfit) {
        const preset = OUTFIT_PRESETS[initialOutfit];
        const rig = new RiggedCharacter({
            name: `PlayerSharedRig_${variant}`,
            variant,
            palette: paletteForOutfit(initialOutfit),
            visualOffsetY: -1,
            initialAnimation: this.motionState,
            castShadow: false,
            features: preset.features,
            outfit: initialOutfit === 'base' ? null : initialOutfit,
            ...(this.outfitAssets ? { outfitAssets: this.outfitAssets } : {}),
        });
        rig.group.visible = false;
        this.group.add(rig.group);
        const slot = { variant, rig, outfit: initialOutfit };
        this.rigSlots.set(variant, slot);
        return slot;
    }

    async ensureRigSlot(variant, outfit) {
        const slot = this.rigSlots.get(variant) ?? this.createRigSlot(variant, outfit);
        await slot.rig.whenReady();
        if (!slot.rig.ready) throw slot.rig.loadError ?? new Error(`${variant} player rig failed to load`);
        slot.rig.applyPalette(paletteForOutfit(outfit));

        const activeClothing = slot.rig.clothing?.activeOutfit ?? 'base';
        if (activeClothing !== outfit) {
            const applied = await slot.rig.setOutfit(outfit);
            if (!applied) {
                throw slot.rig.clothing?.error ?? new Error(`Outfit ${outfit} failed to load`);
            }
        }
        slot.outfit = outfit;
        return slot;
    }

    syncAnimationPhase(previousRig, nextRig) {
        const previousAction = previousRig?.currentAnimation;
        const previousClip = previousAction?.getClip();
        const progress = previousClip?.duration
            ? (previousAction.time % previousClip.duration) / previousClip.duration
            : 0;
        const timeScale = previousAction?.getEffectiveTimeScale() ?? 1;
        nextRig.setAnimation(this.motionState, { fade: 0, timeScale });
        const nextAction = nextRig.currentAnimation;
        if (nextAction?.getClip().duration) {
            nextAction.time = progress * nextAction.getClip().duration;
            nextAction.paused = false;
            nextRig.mixer.update(0);
        }
    }

    async activateAppearance(outfitId) {
        const requestVersion = ++this.requestVersion;
        const requested = normalizeAvatarAppearance({ outfit: outfitId }).outfit;
        const preset = OUTFIT_PRESETS[requested];
        this.transitionState = 'loading';
        this.transitionError = null;
        this.group.dispatchEvent({ type: 'appearance-loading', appearance: { outfit: requested } });

        try {
            const slot = await this.ensureRigSlot(preset.variant, requested);
            if (this.disposed || requestVersion !== this.requestVersion) return false;
            this.syncAnimationPhase(this.activeSlot?.rig, slot.rig);
            if (this.activeSlot && this.activeSlot !== slot) this.activeSlot.rig.group.visible = false;
            slot.rig.group.visible = true;
            this.activeSlot = slot;
            this.activeOutfit = requested;
            this.rig = slot.rig;
            this.clothing = slot.rig.clothing;
            this.appearance = { outfit: requested };
            this.transitionState = 'ready';
            this.group.dispatchEvent({ type: 'appearance-settled', appearance: { ...this.appearance } });
            return true;
        } catch (error) {
            if (this.disposed || requestVersion !== this.requestVersion) return false;
            this.transitionError = error instanceof Error ? error : new Error(String(error));
            this.transitionState = 'error';
            console.error('[player-avatar] appearance switch failed', this.transitionError);

            if (!this.activeSlot) {
                const fallback = this.rigSlots.get('male') ?? this.createRigSlot('male', 'base');
                await fallback.rig.whenReady();
                await fallback.rig.setOutfit('base');
                fallback.rig.group.visible = true;
                fallback.outfit = 'base';
                this.activeSlot = fallback;
                this.activeOutfit = 'base';
                this.rig = fallback.rig;
                this.clothing = fallback.rig.clothing;
            }
            this.appearance = { outfit: this.activeOutfit ?? 'base' };
            this.group.dispatchEvent({
                type: 'appearance-error',
                appearance: { ...this.appearance },
                error: this.transitionError,
            });
            return false;
        }
    }

    applyAppearance(value = {}) {
        const next = normalizeAvatarAppearance({ ...this.appearance, ...value });
        this.appearance = next;
        this.ready = this.activateAppearance(next.outfit);
        return { ...next };
    }

    updateAnimation({ elapsedTime = 0, moveBlend = 0, isRunning = false, grounded = true } = {}) {
        const delta = this.lastAnimationTime == null
            ? 0
            : THREE.MathUtils.clamp(elapsedTime - this.lastAnimationTime, 0, 0.1);
        this.lastAnimationTime = elapsedTime;

        const move = THREE.MathUtils.clamp(moveBlend, 0, 1);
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
            ? 1.7
            : nextState === 'Walk'
                ? THREE.MathUtils.lerp(0.78, 1.18, move)
                : nextState === 'Run'
                    ? THREE.MathUtils.lerp(0.92, 1.14, move)
                    : 1;

        this.rig?.setAnimation(nextState, { fade, timeScale });
        this.rig?.update(delta);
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
        let visibleSkinnedMeshCount = 0;
        let estimatedDrawCalls = 0;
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
                if (object.isSkinnedMesh) visibleSkinnedMeshCount += 1;
                estimatedDrawCalls += Array.isArray(object.material)
                    ? Math.max(1, object.geometry.groups.length || object.material.length)
                    : 1;
            }
        });
        const clothing = this.clothing?.getDebugState() ?? null;
        return {
            appearance: { ...this.appearance },
            activeOutfit: this.activeOutfit,
            activeVariant: this.activeSlot?.variant ?? null,
            transitionState: this.transitionState,
            transitionError: this.transitionError?.message ?? null,
            cachedVariants: [...this.rigSlots.keys()],
            cachedSlots: [...this.rigSlots.values()].map((slot) => ({
                variant: slot.variant,
                outfit: slot.outfit,
                visible: slot.rig.group.visible,
                ready: slot.rig.ready,
                mixerTime: slot.rig.mixer?.time ?? 0,
            })),
            allMeshCount: allMeshes.length,
            visibleMeshCount: visibleMeshes.length,
            uniqueGeometryCount: geometries.size,
            uniqueMaterialCount: materials.size,
            visibleTriangleCount: Math.round(visibleTriangles),
            estimatedDrawCalls,
            skinnedMeshCount,
            visibleSkinnedMeshCount,
            textureCount: [...this.rigSlots.values()].reduce(
                (count, slot) => count + (slot.rig.clothing?.getDebugState().ownedTextureCount ?? 0),
                0,
            ),
            rigReady: Boolean(this.rig?.ready),
            animationCount: this.rig?.actions.size ?? 0,
            animation: this.motionState,
            clothing,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.requestVersion += 1;
        for (const slot of this.rigSlots.values()) slot.rig.dispose();
        this.rigSlots.clear();
        this.group.removeFromParent();
    }
}
