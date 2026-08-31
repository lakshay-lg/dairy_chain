import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ASSETS } from '../config/assets.js';

const gltfLoader = new GLTFLoader();
const textureLoader = new THREE.TextureLoader();
const sourcePromises = new Map();
const maskPromises = new Map();
const loadCounts = new Map();
const maskedGeometryCache = new WeakMap();

const EXPOSED_BODY_BONES = new Set(['head', 'neck1', 'neck2', 'handl', 'handr']);

function siteUrl(value) {
    return value.replace(/^\.\//, '/');
}

function canonicalBoneName(value) {
    return String(value ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();
}

function configureMask(texture) {
    texture.name = 'PLANAR_FULL_UNIFORM_BODY_MASK_RUNTIME';
    texture.channel = 1;
    texture.flipY = false;
    texture.colorSpace = THREE.NoColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
}

function getOutfitSource(url) {
    const resolved = siteUrl(url);
    if (!sourcePromises.has(resolved)) {
        loadCounts.set(resolved, (loadCounts.get(resolved) ?? 0) + 1);
        sourcePromises.set(resolved, gltfLoader.loadAsync(resolved));
    }
    return sourcePromises.get(resolved);
}

function getMaskSource(url) {
    const resolved = siteUrl(url);
    if (!maskPromises.has(resolved)) {
        loadCounts.set(resolved, (loadCounts.get(resolved) ?? 0) + 1);
        maskPromises.set(resolved, textureLoader.loadAsync(resolved).then(configureMask));
    }
    return maskPromises.get(resolved);
}

function meshMaterials(mesh) {
    return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function triangleCount(geometry) {
    if (!geometry) return 0;
    return geometry.index
        ? geometry.index.count / 3
        : (geometry.attributes.position?.count ?? 0) / 3;
}

function drawCallCount(mesh) {
    if (!Array.isArray(mesh.material)) return 1;
    return Math.max(1, mesh.geometry.groups.length || mesh.material.length);
}

function activeBoneMap(rig) {
    const bones = new Map();
    rig.scene?.traverse((object) => {
        if (object.isBone) bones.set(object.name, object);
    });
    return bones;
}

function makeBodyMaskGeometry(mesh) {
    const source = mesh.geometry;
    if (maskedGeometryCache.has(source)) return maskedGeometryCache.get(source);
    const skinIndex = source.attributes.skinIndex;
    const skinWeight = source.attributes.skinWeight;
    if (!skinIndex || !skinWeight || !mesh.skeleton) {
        throw new Error(`Body mesh ${mesh.name} has no usable skin attributes`);
    }

    const geometry = source.clone();
    const maskUv = new Float32Array(skinIndex.count * 2);
    const components = ['getX', 'getY', 'getZ', 'getW'];
    for (let vertex = 0; vertex < skinIndex.count; vertex += 1) {
        let exposedWeight = 0;
        for (let component = 0; component < 4; component += 1) {
            const boneIndex = skinIndex[components[component]](vertex);
            const weight = skinWeight[components[component]](vertex);
            const bone = mesh.skeleton.bones[boneIndex];
            if (EXPOSED_BODY_BONES.has(canonicalBoneName(bone?.name))) exposedWeight += weight;
        }
        maskUv[vertex * 2] = THREE.MathUtils.clamp(exposedWeight, 0, 1);
        maskUv[vertex * 2 + 1] = 0.5;
    }
    geometry.setAttribute('uv1', new THREE.BufferAttribute(maskUv, 2));
    geometry.userData.avatarBodyMaskUv = true;
    maskedGeometryCache.set(source, geometry);
    return geometry;
}

export class AvatarClothing {
    constructor({
        rig,
        assets = ASSETS.models.characters.outfits,
        castShadow = false,
        receiveShadow = true,
    } = {}) {
        if (!rig) throw new Error('AvatarClothing requires a RiggedCharacter');
        this.rig = rig;
        this.assets = assets;
        this.castShadow = castShadow;
        this.receiveShadow = receiveShadow;
        this.group = new THREE.Group();
        this.group.name = `${rig.group.name}_Clothing`;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        this.rig.visual.add(this.group);

        this.selectedOutfit = 'base';
        this.activeOutfit = 'base';
        this.status = 'ready';
        this.error = null;
        this.failedOutfit = null;
        this.disposed = false;
        this.requestVersion = 0;
        this.instances = new Map();
        this.loadPromises = new Map();
        this.bodyStates = [];
        this.activeMaskTexture = null;
    }

    async setOutfit(value) {
        const outfit = value === 'base' ? 'base' : String(value ?? 'base');
        const requestVersion = ++this.requestVersion;
        const previousOutfit = this.activeOutfit;
        this.selectedOutfit = outfit;
        this.status = 'loading';
        this.error = null;
        this.failedOutfit = null;

        try {
            if (!this.rig.ready) await this.rig.whenReady();
            if (!this.rig.ready) throw this.rig.loadError ?? new Error('Character rig failed to load');
            if (this.disposed || requestVersion !== this.requestVersion) return false;

            if (outfit === 'base') {
                this.activate('base');
                this.status = 'ready';
                return true;
            }

            const definition = this.assets?.[this.rig.variant]?.[outfit];
            if (!definition?.model || !definition?.bodyMask) {
                throw new Error(`No ${this.rig.variant} asset is registered for outfit ${outfit}`);
            }
            const instance = await this.ensureOutfit(outfit, definition);
            if (this.disposed || requestVersion !== this.requestVersion) return false;
            this.activate(outfit, instance);
            this.status = 'ready';
            return true;
        } catch (error) {
            if (!this.disposed && requestVersion === this.requestVersion) {
                this.error = error instanceof Error ? error : new Error(String(error));
                this.failedOutfit = outfit;
                this.selectedOutfit = previousOutfit;
                this.status = 'error';
                console.error('[avatar-clothing] retaining the previous outfit', this.error);
            }
            return false;
        }
    }

    ensureOutfit(outfit, definition) {
        if (this.instances.has(outfit)) return Promise.resolve(this.instances.get(outfit));
        if (!this.loadPromises.has(outfit)) {
            this.loadPromises.set(outfit, this.loadOutfit(outfit, definition));
        }
        return this.loadPromises.get(outfit);
    }

    async loadOutfit(outfit, definition) {
        const [source, maskTexture] = await Promise.all([
            getOutfitSource(definition.model),
            getMaskSource(definition.bodyMask),
        ]);
        if (this.disposed) throw new Error('Character clothing was disposed while loading');

        const clone = SkeletonUtils.clone(source.scene);
        clone.updateMatrixWorld(true);
        const garments = [];
        clone.traverse((object) => {
            if (object.isSkinnedMesh) garments.push(object);
        });
        if (garments.length !== 1) {
            throw new Error(`Outfit ${outfit} must contain exactly one skinned garment; found ${garments.length}`);
        }

        const garment = garments[0];
        const garmentMatrix = garment.matrixWorld.clone();
        const sourceSkeleton = garment.skeleton;
        const liveBones = activeBoneMap(this.rig);
        const missingBones = sourceSkeleton.bones
            .map((bone) => bone.name)
            .filter((name) => !liveBones.has(name));
        if (missingBones.length > 0) {
            throw new Error(`Outfit ${outfit} has unmatched bones: ${missingBones.join(', ')}`);
        }

        garment.removeFromParent();
        this.group.add(garment);
        garmentMatrix.decompose(garment.position, garment.quaternion, garment.scale);
        garment.bind(new THREE.Skeleton(
            sourceSkeleton.bones.map((bone) => liveBones.get(bone.name)),
            sourceSkeleton.boneInverses.map((matrix) => matrix.clone()),
        ), garment.bindMatrix.clone());
        garment.normalizeSkinWeights();
        const sourceMaterials = meshMaterials(garment);
        const garmentMaterials = sourceMaterials.map((sourceMaterial) => {
            const material = sourceMaterial.clone();
            // The fitted garments are closed visual layers over an alpha-masked
            // base body. Force a fully opaque, two-sided depth-writing surface
            // so close MPP cameras cannot reveal back-face holes or shared GLTF
            // alpha state at oblique angles.
            material.transparent = false;
            material.opacity = 1;
            material.alphaMap = null;
            material.alphaTest = 0;
            material.depthTest = true;
            material.depthWrite = true;
            material.side = THREE.DoubleSide;
            material.needsUpdate = true;
            return material;
        });
        garment.material = Array.isArray(garment.material)
            ? garmentMaterials
            : garmentMaterials[0];
        garment.castShadow = this.castShadow;
        garment.receiveShadow = this.receiveShadow;
        // Skinned bounds can lag behind animated vertices, particularly for
        // the seven moving MPP workers. Avoid angle-dependent garment culling.
        garment.frustumCulled = false;
        garment.visible = false;
        garment.userData.ignoreCollision = true;
        garment.userData.ignoreEditorSelection = true;

        this.prepareBodyMeshes();
        const instance = { outfit, garment, maskTexture, garmentMaterials };
        this.instances.set(outfit, instance);
        return instance;
    }

    prepareBodyMeshes() {
        if (this.bodyStates.length > 0) return;
        this.rig.scene.traverse((object) => {
            if (!object.isSkinnedMesh) return;
            const materials = meshMaterials(object).map((material) => ({
                material,
                alphaMap: material.alphaMap,
                alphaTest: material.alphaTest,
                transparent: material.transparent,
            }));
            this.bodyStates.push({
                mesh: object,
                sourceGeometry: object.geometry,
                geometry: makeBodyMaskGeometry(object),
                materials,
            });
            object.geometry = this.bodyStates.at(-1).geometry;
        });
    }

    activate(outfit, instance = null) {
        for (const cached of this.instances.values()) cached.garment.visible = cached === instance;
        this.activeOutfit = outfit;
        this.selectedOutfit = outfit;
        this.activeMaskTexture = instance?.maskTexture ?? null;
        for (const state of this.bodyStates) {
            for (const saved of state.materials) {
                saved.material.alphaMap = this.activeMaskTexture ?? saved.alphaMap;
                saved.material.alphaTest = this.activeMaskTexture ? 0.5 : saved.alphaTest;
                saved.material.transparent = this.activeMaskTexture ? false : saved.transparent;
                saved.material.needsUpdate = true;
            }
        }
    }

    getDebugState() {
        const active = this.instances.get(this.activeOutfit) ?? null;
        const liveBones = new Set();
        this.rig.scene?.traverse((object) => {
            if (object.isBone) liveBones.add(object);
        });
        const sharesActiveSkeleton = Boolean(active) &&
            active.garment.skeleton.bones.every((bone) => liveBones.has(bone));
        return {
            selectedOutfit: this.selectedOutfit,
            activeOutfit: this.activeOutfit,
            status: this.status,
            error: this.error?.message ?? null,
            failedOutfit: this.failedOutfit,
            cachedOutfits: [...this.instances.keys()],
            garmentReady: Boolean(active),
            garmentVisible: Boolean(active?.garment.visible),
            garmentMeshCount: active ? 1 : 0,
            garmentTriangleCount: Math.round(triangleCount(active?.garment.geometry)),
            garmentDrawCalls: active ? drawCallCount(active.garment) : 0,
            bodyMaskActive: Boolean(this.activeMaskTexture),
            bodyMaskUvReady: this.bodyStates.length > 0 &&
                this.bodyStates.every(({ geometry }) => Boolean(geometry.attributes.uv1)),
            rebindStatus: active ? 'bound' : 'not-required',
            sharesActiveSkeleton,
            garmentOpaque: Boolean(active) && active.garmentMaterials.every((material) =>
                !material.transparent && material.opacity === 1 && material.alphaTest === 0),
            garmentDoubleSided: Boolean(active) && active.garmentMaterials.every((material) =>
                material.side === THREE.DoubleSide),
            garmentDepthWrite: Boolean(active) && active.garmentMaterials.every((material) =>
                material.depthWrite),
            garmentFrustumCulled: active?.garment.frustumCulled ?? null,
            ownedTextureCount: new Set(
                [...this.instances.values()].map(({ maskTexture }) => maskTexture),
            ).size,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.requestVersion += 1;
        this.activate('base');
        for (const state of this.bodyStates) {
            if (state.mesh.geometry === state.geometry) state.mesh.geometry = state.sourceGeometry;
        }
        this.bodyStates.length = 0;
        for (const instance of this.instances.values()) {
            instance.garment.removeFromParent();
            for (const material of instance.garmentMaterials) material.dispose();
        }
        this.instances.clear();
        this.loadPromises.clear();
        this.group.removeFromParent();
    }
}

export function getAvatarClothingCacheDebug() {
    return {
        sources: [...sourcePromises.keys()],
        masks: [...maskPromises.keys()],
        loads: Object.fromEntries(loadCounts),
    };
}
