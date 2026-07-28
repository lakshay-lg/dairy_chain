import * as THREE from 'three';

const FOAM_COLOR = 0xecf2e5;

/**
 * Visual-only character/water feedback. It reads the logical player position
 * but intentionally never modifies it, the capsule controller, or the camera.
 */
export class WaterInteraction {
    constructor(root, volumes, { submergeDepth = 0, rippleCount = 6 } = {}) {
        this.root = root;
        this.volumeProvider = typeof volumes === 'function' ? volumes : null;
        this.volumes = Array.isArray(volumes) ? volumes : [];
        this.submergeDepth = submergeDepth;
        this.visualOffset = 0;
        this.inWater = false;
        this.activeVolume = null;
        this.nextRippleAt = 0;
        this.rippleCursor = 0;
        this.localRipplePosition = new THREE.Vector3();

        this.rippleGroup = new THREE.Group();
        this.rippleGroup.name = 'MountainRiver_PlayerRipples';
        this.rippleGroup.userData.ignoreCollision = true;
        root.add(this.rippleGroup);

        this.rippleGeometry = new THREE.RingGeometry(0.28, 0.34, 24);
        this.ripples = [];
        for (let index = 0; index < rippleCount; index += 1) {
            const material = new THREE.MeshBasicMaterial({
                color: FOAM_COLOR,
                transparent: true,
                opacity: 0,
                depthTest: true,
                depthWrite: false,
                side: THREE.DoubleSide,
                toneMapped: false,
            });
            const mesh = new THREE.Mesh(this.rippleGeometry, material);
            mesh.name = `MountainRiver_PlayerRipple_${index}`;
            mesh.rotation.x = -Math.PI * 0.5;
            mesh.renderOrder = 5;
            mesh.visible = false;
            mesh.userData.ignoreCollision = true;
            this.rippleGroup.add(mesh);
            this.ripples.push({ mesh, material, age: 0, duration: 1 });
        }
    }

    waterAt(position) {
        if (this.volumeProvider) return this.volumeProvider(position);
        for (const volume of this.volumes) {
            if (
                position.x >= volume.box.min.x &&
                position.x <= volume.box.max.x &&
                position.z >= volume.box.min.z &&
                position.z <= volume.box.max.z
            ) {
                return volume;
            }
        }
        return null;
    }

    spawnRipple(position, surfaceY, energetic = false) {
        if (this.ripples.length === 0) return;
        const ripple = this.ripples[this.rippleCursor];
        this.rippleCursor = (this.rippleCursor + 1) % this.ripples.length;
        ripple.age = 0;
        ripple.duration = energetic ? 0.95 : 1.25;

        this.root.updateMatrixWorld(true);
        this.localRipplePosition.set(position.x, surfaceY + 0.035, position.z);
        this.root.worldToLocal(this.localRipplePosition);
        ripple.mesh.position.copy(this.localRipplePosition);
        ripple.mesh.scale.setScalar(energetic ? 0.8 : 0.62);
        ripple.material.opacity = energetic ? 0.72 : 0.48;
        ripple.mesh.visible = true;
    }

    updateRipples(delta) {
        for (const ripple of this.ripples) {
            if (!ripple.mesh.visible) continue;
            ripple.age += delta;
            const progress = ripple.age / ripple.duration;
            if (progress >= 1) {
                ripple.mesh.visible = false;
                ripple.material.opacity = 0;
                continue;
            }
            ripple.mesh.scale.setScalar(0.62 + progress * 2.15);
            ripple.material.opacity = (1 - progress) * 0.55;
        }
    }

    update(delta, time, playerPosition, moving, { enabled = true } = {}) {
        const previousInWater = this.inWater;
        this.activeVolume = enabled ? this.waterAt(playerPosition) : null;
        this.inWater = Boolean(this.activeVolume);

        const targetOffset = this.inWater ? this.submergeDepth : 0;
        this.visualOffset = THREE.MathUtils.lerp(
            this.visualOffset,
            targetOffset,
            1 - Math.exp(-8 * delta),
        );

        this.updateRipples(delta);
        if (this.activeVolume && time >= this.nextRippleAt) {
            this.spawnRipple(playerPosition, this.activeVolume.surfaceY, moving || !previousInWater);
            this.nextRippleAt = time + (moving ? 0.38 : 1.25);
        }
        if (!previousInWater && this.activeVolume) {
            this.spawnRipple(playerPosition, this.activeVolume.surfaceY, true);
        }

        return {
            inWater: this.inWater,
            visualOffset: this.visualOffset,
            volume: this.activeVolume,
        };
    }

    dispose() {
        this.root.remove(this.rippleGroup);
        this.rippleGeometry.dispose();
        for (const ripple of this.ripples) ripple.material.dispose();
        this.ripples.length = 0;
    }
}
