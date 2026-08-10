import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ASSETS } from '../config/assets.js';

const loader = new GLTFLoader();
let sourcePromise = null;

function loadSource() {
    if (!sourcePromise) {
        const url = ASSETS.models.characters.assistant.replace(/^\.\//, '/');
        sourcePromise = loader.loadAsync(url);
    }
    return sourcePromise;
}

function runtimeClipName(name) {
    const tail = String(name).split('|').pop();
    const normalized = tail?.trim().toLowerCase();
    if (normalized === 'walk') return 'Walk';
    if (normalized === 'run') return 'Run';
    return 'Idle';
}

function limitEyeExposure(
    mesh,
    verticalExposure = 0.3,
    depthExposure = 0.07,
    recess = 0.015,
) {
    if (!/^CC_Base_Eye_/.test(mesh.name)) return false;
    // Keep the authored GLB and its complete eye spheres untouched. Each
    // assistant receives a private runtime geometry whose visible vertical
    // profile fits beneath the baked eyelids instead of showing a full globe.
    mesh.geometry = mesh.geometry.clone();
    const positions = mesh.geometry.attributes.position;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let index = 0; index < positions.count; index += 1) {
        minY = Math.min(minY, positions.getY(index));
        maxY = Math.max(maxY, positions.getY(index));
        minZ = Math.min(minZ, positions.getZ(index));
        maxZ = Math.max(maxZ, positions.getZ(index));
    }
    const centerY = (minY + maxY) * 0.5;
    const centerZ = (minZ + maxZ) * 0.5;
    for (let index = 0; index < positions.count; index += 1) {
        positions.setY(
            index,
            centerY + (positions.getY(index) - centerY) * verticalExposure,
        );
        positions.setZ(
            index,
            centerZ + (positions.getZ(index) - centerZ) * depthExposure,
        );
    }
    positions.needsUpdate = true;
    // This node-level offset happens after skin binding. Moving vertices in
    // Blender is otherwise neutralized by this asset's inverse bind matrices.
    mesh.position.z -= recess;
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
    return true;
}

/**
 * Optimized authored visual for the walking assistant.
 *
 * Navigation and collision deliberately remain in BuddyController. This class
 * owns only loading, visual normalization, shadows, and animation blending, so
 * the assistant can be replaced without disturbing follow behavior.
 */
export class AssistantCharacter {
    constructor({
        name = 'LittleKidAssistant',
        height = 1.42,
        visualYaw = 0,
        initialAnimation = 'Idle',
    } = {}) {
        this.group = new THREE.Group();
        this.group.name = name;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        this.height = height;
        this.visualYaw = visualYaw;
        this.requestedAnimation = initialAnimation;
        this.scene = null;
        this.mixer = null;
        this.actions = new Map();
        this.ownedGeometries = new Set();
        this.currentAnimation = null;
        this.ready = false;
        this.disposed = false;
        this.loadError = null;
        this.loadPromise = this.load();
    }

    async load() {
        try {
            const source = await loadSource();
            if (this.disposed) return this;

            this.scene = SkeletonUtils.clone(source.scene);
            this.scene.name = `${this.group.name}_AuthoredVisual`;
            this.scene.rotation.y = this.visualYaw;
            this.scene.updateMatrixWorld(true);

            const bounds = new THREE.Box3().setFromObject(this.scene);
            const sourceHeight = Math.max(0.001, bounds.max.y - bounds.min.y);
            const scale = this.height / sourceHeight;
            this.scene.scale.setScalar(scale);
            this.scene.position.y = -bounds.min.y * scale;

            this.scene.traverse((object) => {
                object.userData.ignoreCollision = true;
                object.userData.ignoreEditorSelection = true;
                if (!object.isMesh) return;
                if (limitEyeExposure(object)) {
                    this.ownedGeometries.add(object.geometry);
                }
                object.castShadow = true;
                object.receiveShadow = true;
                // The authored hair and dress have larger animated bounds than
                // their rest-pose geometry. Keep this one nearby assistant out
                // of rest-pose frustum culling so individual pieces never pop.
                object.frustumCulled = false;
                const materials = Array.isArray(object.material)
                    ? object.material
                    : [object.material];
                for (const material of materials) {
                    if (!material) continue;
                    if (/Hair|Scalp/i.test(material.name)) {
                        material.side = THREE.DoubleSide;
                    }
                    if (/Hair_Transparency/i.test(material.name)) {
                        // Alpha test avoids the angle-dependent sorting holes
                        // produced by overlapping transparent hair cards.
                        material.transparent = false;
                        material.alphaTest = 0.08;
                        material.depthWrite = true;
                    }
                    if (/Material_001_002/i.test(material.name)) {
                        material.side = THREE.DoubleSide;
                    }
                    material.needsUpdate = true;
                }
            });
            this.group.add(this.scene);

            this.mixer = new THREE.AnimationMixer(this.scene);
            for (const clip of source.animations) {
                const name = runtimeClipName(clip.name);
                if (this.actions.has(name)) continue;
                const action = this.mixer.clipAction(clip);
                action.setLoop(THREE.LoopRepeat, Infinity);
                this.actions.set(name, action);
            }

            this.ready = true;
            this.setAnimation(this.requestedAnimation, { fade: 0 });
            this.group.userData.assistantCharacter = this;
            this.group.dispatchEvent({ type: 'character-ready', character: this });
            return this;
        } catch (error) {
            this.loadError = error;
            console.error('[assistant-character] failed to load authored assistant', error);
            return this;
        }
    }

    whenReady() {
        return this.loadPromise;
    }

    setAnimation(name, { fade = 0.18, timeScale = 1 } = {}) {
        this.requestedAnimation = name;
        if (!this.ready) return false;
        const next = this.actions.get(name) ?? this.actions.get('Idle');
        if (!next) return false;
        if (this.currentAnimation !== next) {
            const previous = this.currentAnimation;
            next.reset().enabled = true;
            next.setEffectiveWeight(1).play();
            if (previous && fade > 0) next.crossFadeFrom(previous, fade, false);
            else previous?.stop();
            this.currentAnimation = next;
        }
        next.setEffectiveTimeScale(
            Number.isFinite(timeScale) ? Math.max(0.05, timeScale) : 1,
        );
        return true;
    }

    update(delta) {
        if (!this.ready || this.disposed) return;
        this.mixer.update(THREE.MathUtils.clamp(Number(delta) || 0, 0, 0.1));
    }

    getDebugState() {
        let triangles = 0;
        let meshes = 0;
        this.scene?.traverse((object) => {
            if (!object.isMesh) return;
            meshes += 1;
            triangles += object.geometry.index
                ? object.geometry.index.count / 3
                : (object.geometry.attributes.position?.count ?? 0) / 3;
        });
        return {
            ready: this.ready,
            meshes,
            triangles: Math.round(triangles),
            animations: [...this.actions.keys()],
            animation: this.currentAnimation?.getClip().name ?? this.requestedAnimation,
            loadError: this.loadError?.message ?? null,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.mixer?.stopAllAction();
        this.group.removeFromParent();
        this.actions.clear();
        for (const geometry of this.ownedGeometries) geometry.dispose();
        this.ownedGeometries.clear();
    }
}
