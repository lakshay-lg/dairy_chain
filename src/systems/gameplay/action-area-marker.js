import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * A small, non-colliding world marker for one-second proximity actions.
 * The logical position stays at capsule-root height while the rendered ring is
 * lowered to the ground plane. Its fill mirrors the same dwell calculation
 * used by DairyJourneyDirector, so the player gets spatial feedback in-world.
 */
export class ActionAreaMarker {
    constructor({
        root,
        name,
        worldPosition,
        radius = 3,
        dwellSeconds = 1,
        color = 0x55e7ce,
        groundOffset = -1.06,
    }) {
        this.root = root;
        this.name = name;
        this.worldPosition = worldPosition.clone();
        this.radius = Math.max(0.25, Number(radius) || 3);
        this.dwellSeconds = Math.max(0.1, Number(dwellSeconds) || 1);
        this.elapsed = 0;
        this.time = 0;
        this.active = false;

        this.group = new THREE.Group();
        this.group.name = name;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        this.group.position.copy(root.worldToLocal(worldPosition.clone()));
        this.group.position.y += groundOffset;

        this.discMaterial = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.13,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        this.fillMaterial = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        this.ringMaterial = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.82,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        const disc = new THREE.Mesh(
            new THREE.CircleGeometry(this.radius, 48),
            this.discMaterial,
        );
        disc.rotation.x = -Math.PI / 2;
        const fill = new THREE.Mesh(
            new THREE.CircleGeometry(this.radius * 0.9, 48),
            this.fillMaterial,
        );
        fill.name = `${name}_CONFIRMATION_FILL`;
        fill.rotation.x = -Math.PI / 2;
        fill.position.y = 0.012;
        fill.scale.setScalar(0.001);
        const ring = new THREE.Mesh(
            new THREE.RingGeometry(this.radius * 0.91, this.radius, 64),
            this.ringMaterial,
        );
        ring.name = `${name}_PULSE_RING`;
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.02;
        const pointer = new THREE.Mesh(
            new THREE.ConeGeometry(0.22, 0.48, 16),
            this.ringMaterial,
        );
        pointer.name = `${name}_POINTER`;
        pointer.position.y = 1.6;
        pointer.rotation.x = Math.PI;
        this.group.add(disc, fill, ring, pointer);
        this.group.traverse((object) => {
            object.userData.ignoreCollision = true;
            object.userData.ignoreEditorSelection = true;
        });
        this.fill = fill;
        this.ring = ring;
        this.pointer = pointer;
        this.group.visible = false;
        root.add(this.group);
    }

    getWorldPosition(target = new THREE.Vector3()) {
        return target.copy(this.worldPosition);
    }

    update(delta, playerPosition, active = true) {
        this.active = Boolean(active);
        this.group.visible = this.active;
        if (!this.active) {
            this.elapsed = 0;
            this.fill.scale.setScalar(0.001);
            return 0;
        }
        const dt = Math.max(0, Number(delta) || 0);
        this.time += dt;
        const dx = Number(playerPosition?.x) - this.worldPosition.x;
        const dz = Number(playerPosition?.z) - this.worldPosition.z;
        const inside = Number.isFinite(dx + dz) && dx * dx + dz * dz <= this.radius * this.radius;
        this.elapsed = inside
            ? Math.min(this.dwellSeconds, this.elapsed + dt)
            : 0;
        const progress = this.elapsed / this.dwellSeconds;
        this.fill.scale.setScalar(Math.max(0.001, Math.sqrt(progress)));
        const pulse = 1 + Math.sin(this.time * 4.4) * 0.045;
        this.ring.scale.setScalar(pulse);
        this.ringMaterial.opacity = 0.68 + Math.sin(this.time * 4.4) * 0.18;
        this.pointer.position.y = 1.55 + Math.sin(this.time * 3.2) * 0.13;
        this.pointer.quaternion.setFromUnitVectors(UP, new THREE.Vector3(0, -1, 0));
        return progress;
    }

    getDebugState() {
        return {
            name: this.name,
            active: this.active,
            position: this.worldPosition.toArray(),
            radius: this.radius,
            dwellSeconds: this.dwellSeconds,
            progress: Number((this.elapsed / this.dwellSeconds).toFixed(3)),
        };
    }

    dispose() {
        this.group.removeFromParent();
        this.group.traverse((object) => object.geometry?.dispose());
        this.discMaterial.dispose();
        this.fillMaterial.dispose();
        this.ringMaterial.dispose();
    }
}
