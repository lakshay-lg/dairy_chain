import * as THREE from 'three';

/**
 * Match buildWorldCollider's default mesh filter. Most ordinary visible
 * scenery is part of the collision world, so the full debug mode deliberately
 * outlines it alongside authored invisible proxies.
 */
export function isWorldColliderMesh(object) {
    if (!object?.isMesh || !object.geometry?.getAttribute?.('position')) return false;
    if (object.visible === false || object.userData?.ignoreCollision) return false;
    if (object.userData?.colliderDebugOverlay) return false;
    if (object.isInstancedMesh && !object.userData?.includeWorldCollision) return false;
    return true;
}

function createOverlayMesh(source, material) {
    const overlay = source.clone(false);
    overlay.name = `ColliderOutline:${source.name || source.uuid}`;
    overlay.material = material;
    overlay.visible = true;
    overlay.castShadow = false;
    overlay.receiveShadow = false;
    overlay.frustumCulled = false;
    overlay.renderOrder = 50_000;
    overlay.matrixAutoUpdate = false;
    overlay.userData = {
        colliderDebugOverlay: true,
        ignoreCollision: true,
        ignoreEditorSelection: true,
        sourceName: source.name || source.uuid,
    };
    // The overlay lives outside the environment root and should never become
    // selectable or camera-blocking even if a future raycaster targets scene.
    overlay.raycast = () => {};
    return overlay;
}

export class ColliderDebugOverlay {
    constructor({ scene, color = 0xff2bd6, syncInterval = 0.35 } = {}) {
        if (!scene?.add) throw new Error('ColliderDebugOverlay requires a Three.js scene');
        this.scene = scene;
        this.syncInterval = Math.max(0.05, Number(syncInterval) || 0.35);
        this.elapsed = Infinity;
        this.enabled = false;
        this.root = null;
        this.entries = new Map();
        this.material = new THREE.MeshBasicMaterial({
            name: 'ColliderDebugWireframe',
            color,
            wireframe: true,
            transparent: true,
            opacity: 0.9,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
        });
        this.group = new THREE.Group();
        this.group.name = 'ColliderDebugOverlay';
        this.group.visible = false;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        this.group.userData.colliderDebugOverlay = true;
        scene.add(this.group);
    }

    setEnabled(enabled) {
        const next = Boolean(enabled);
        if (next === this.enabled) return;
        this.enabled = next;
        this.group.visible = next;
        this.elapsed = Infinity;
        if (!next) this.clear();
    }

    invalidate() {
        this.elapsed = Infinity;
    }

    update(root, delta = 0) {
        if (!this.enabled) return this.getState();
        if (!root) {
            this.clear();
            this.root = null;
            return this.getState();
        }

        this.elapsed += Math.max(0, Number(delta) || 0);
        if (root !== this.root || this.elapsed >= this.syncInterval) {
            this.sync(root);
            this.elapsed = 0;
        }
        return this.getState();
    }

    sync(root) {
        this.root = root;
        root.updateMatrixWorld(true);
        const active = new Set();

        root.traverse((source) => {
            if (!isWorldColliderMesh(source)) return;
            active.add(source.uuid);
            let entry = this.entries.get(source.uuid);
            const needsReplacement = !entry ||
                entry.source !== source ||
                entry.overlay.type !== source.type;
            if (needsReplacement) {
                if (entry) this.removeEntry(source.uuid, entry);
                entry = {
                    source,
                    overlay: createOverlayMesh(source, this.material),
                };
                this.entries.set(source.uuid, entry);
                this.group.add(entry.overlay);
            }

            const overlay = entry.overlay;
            if (overlay.geometry !== source.geometry) overlay.geometry = source.geometry;
            if (source.isInstancedMesh && overlay.isInstancedMesh) {
                overlay.count = source.count;
                overlay.instanceMatrix.copy(source.instanceMatrix);
                overlay.instanceMatrix.needsUpdate = true;
            }
            overlay.matrix.copy(source.matrixWorld);
            overlay.visible = true;
            overlay.userData.sourceName = source.name || source.uuid;
        });

        for (const [uuid, entry] of this.entries) {
            if (!active.has(uuid)) this.removeEntry(uuid, entry);
        }
    }

    removeEntry(uuid, entry) {
        entry.overlay.removeFromParent();
        // Geometry belongs to the real collider and is intentionally shared.
        // Only the shared overlay material is owned by this system.
        this.entries.delete(uuid);
    }

    clear() {
        for (const [uuid, entry] of [...this.entries]) this.removeEntry(uuid, entry);
        this.root = null;
        this.group.visible = this.enabled;
    }

    getState() {
        return {
            enabled: this.enabled,
            count: this.entries.size,
            names: [...this.entries.values()]
                .map(({ source }) => source.name || source.uuid)
                .sort(),
        };
    }

    dispose() {
        this.enabled = false;
        this.clear();
        this.group.removeFromParent();
        this.material.dispose();
    }
}
