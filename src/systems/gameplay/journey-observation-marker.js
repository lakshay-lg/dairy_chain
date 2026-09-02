import * as THREE from 'three';

const DEFAULT_COLOR = 0x63ddca;
const ACTIVE_COLOR = 0x9cf5b5;
const DEFAULT_GROUND_LIFT = 0.035;
const MIN_SCALE = 0.001;

function markerMaterial(color, opacity) {
    return new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
    });
}

function validPosition(position) {
    return Boolean(
        position
        && Number.isFinite(Number(position.x))
        && Number.isFinite(Number(position.z)),
    );
}

/**
 * One reusable world-space marker for the currently actionable dairy-journey
 * observation gate. It lives on the top-level scene so environment swaps do
 * not allocate new geometry, while update() hides it during unavailable gates
 * and transition locks.
 */
export class JourneyObservationMarker {
    constructor({
        scene,
        touchOptimized = false,
        color = DEFAULT_COLOR,
        activeColor = ACTIVE_COLOR,
    } = {}) {
        if (!scene) throw new Error('JourneyObservationMarker requires a scene');

        this.scene = scene;
        this.color = color;
        this.activeColor = activeColor;
        this.time = 0;
        this.gateId = null;
        this.inside = false;
        this.radius = 0;
        this.progress = 0;
        this.worldPosition = new THREE.Vector3();

        // 28 radial segments remain round at the largest journey radius while
        // keeping the overlay inexpensive on tile-based Android GPUs.
        const segments = touchOptimized ? 28 : 40;
        this.group = new THREE.Group();
        this.group.name = 'DAIRY_JOURNEY_OBSERVATION_MARKER_RUNTIME';
        this.group.visible = false;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;

        this.area = new THREE.Group();
        this.area.name = 'DAIRY_JOURNEY_OBSERVATION_RADIUS_RUNTIME';

        this.discMaterial = markerMaterial(color, 0.105);
        this.progressMaterial = markerMaterial(color, 0.31);
        this.accentMaterial = markerMaterial(color, 0.9);
        this.beaconMaterial = markerMaterial(color, 0.38);

        this.disc = new THREE.Mesh(
            new THREE.CircleGeometry(1, segments),
            this.discMaterial,
        );
        this.disc.rotation.x = -Math.PI / 2;

        this.progressFill = new THREE.Mesh(
            new THREE.CircleGeometry(0.88, segments),
            this.progressMaterial,
        );
        this.progressFill.name = 'DAIRY_JOURNEY_OBSERVATION_PROGRESS_RUNTIME';
        this.progressFill.rotation.x = -Math.PI / 2;
        this.progressFill.position.y = 0.012;
        this.progressFill.scale.setScalar(MIN_SCALE);
        this.progressFill.visible = false;

        this.ring = new THREE.Mesh(
            new THREE.RingGeometry(0.91, 1, segments),
            this.accentMaterial,
        );
        this.ring.name = 'DAIRY_JOURNEY_OBSERVATION_RING_RUNTIME';
        this.ring.rotation.x = -Math.PI / 2;
        this.ring.position.y = 0.024;

        // A compact vertical beacon makes the centre readable from a third-
        // person camera without adding text sprites or another canvas texture.
        this.beacon = new THREE.Mesh(
            new THREE.CylinderGeometry(0.035, 0.065, 1.15, 8, 1, true),
            this.beaconMaterial,
        );
        this.beacon.name = 'DAIRY_JOURNEY_OBSERVATION_BEACON_RUNTIME';
        this.beacon.position.y = 0.67;

        this.pointer = new THREE.Mesh(
            new THREE.ConeGeometry(0.18, 0.38, 10),
            this.accentMaterial,
        );
        this.pointer.name = 'DAIRY_JOURNEY_OBSERVATION_CENTRE_RUNTIME';
        this.pointer.position.y = 1.55;
        this.pointer.rotation.x = Math.PI;

        this.area.add(this.disc, this.progressFill, this.ring);
        this.group.add(this.area, this.beacon, this.pointer);
        this.group.traverse((object) => {
            object.userData.ignoreCollision = true;
            object.userData.ignoreEditorSelection = true;
            if (object.isMesh) {
                object.castShadow = false;
                object.receiveShadow = false;
                object.renderOrder = 24;
            }
        });
        scene.add(this.group);
    }

    hide() {
        this.group.visible = false;
        this.gateId = null;
        this.progress = 0;
        this.progressFill.visible = false;
        this.progressFill.scale.setScalar(MIN_SCALE);
        this.setInside(false);
    }

    setInside(inside) {
        const next = Boolean(inside);
        if (next === this.inside) return;
        this.inside = next;
        const color = next ? this.activeColor : this.color;
        this.accentMaterial.color.setHex(color);
        this.progressMaterial.color.setHex(color);
        this.beaconMaterial.color.setHex(color);
        this.discMaterial.opacity = next ? 0.16 : 0.105;
        this.beaconMaterial.opacity = next ? 0.54 : 0.38;
    }

    update(delta, {
        gate = null,
        observation = null,
        playerPosition = null,
        active = true,
    } = {}) {
        const gateId = gate ? String(gate.id ?? gate.phase ?? '') : null;
        const observationMatches = Boolean(
            observation?.available
            && String(observation.id ?? '') === gateId,
        );

        // Some exterior workflows already own an ActionAreaMarker at their
        // authored trigger. Reuse that marker instead of drawing two rings at
        // the same depth; all other journey gates use this shared marker.
        if (
            !active
            || !gate
            || gate.useExistingMarker
            || !validPosition(gate.position)
            || !observationMatches
        ) {
            this.hide();
            return 0;
        }

        const radius = Math.max(0.25, Number(gate.radius) || 10);
        const groundLift = Number.isFinite(Number(gate.markerGroundLift))
            ? Number(gate.markerGroundLift)
            : DEFAULT_GROUND_LIFT;
        this.worldPosition.set(
            Number(gate.position.x),
            (Number(gate.position.y) || 0) + groundLift,
            Number(gate.position.z),
        );
        this.group.position.copy(this.worldPosition);
        this.area.scale.set(radius, 1, radius);
        this.radius = radius;
        this.gateId = gateId;
        this.group.visible = true;

        const dx = Number(playerPosition?.x) - this.worldPosition.x;
        const dz = Number(playerPosition?.z) - this.worldPosition.z;
        this.setInside(Number.isFinite(dx + dz) && dx * dx + dz * dz <= radius * radius);

        const required = Math.max(0.1, Number(observation.required) || 1);
        this.progress = THREE.MathUtils.clamp(
            Number(observation.elapsed) / required || 0,
            0,
            1,
        );
        const fillScale = Math.max(MIN_SCALE, Math.sqrt(this.progress));
        this.progressFill.visible = this.progress > 0.001;
        this.progressFill.scale.setScalar(fillScale);

        const dt = Math.min(0.1, Math.max(0, Number(delta) || 0));
        this.time += dt;
        const pulseRate = this.inside ? 5.2 : 3.2;
        const wave = Math.sin(this.time * pulseRate);
        const ringScale = 1 + wave * (this.inside ? 0.032 : 0.018);
        this.ring.scale.setScalar(ringScale);
        this.accentMaterial.opacity = (this.inside ? 0.92 : 0.76) + wave * 0.08;
        this.pointer.position.y = 1.55 + Math.sin(this.time * 3.4) * 0.12;
        return this.progress;
    }

    getDebugState() {
        return {
            visible: this.group.visible,
            gateId: this.gateId,
            position: this.worldPosition.toArray(),
            radius: this.radius,
            inside: this.inside,
            progress: Number(this.progress.toFixed(3)),
        };
    }

    dispose() {
        this.group.removeFromParent();
        this.group.traverse((object) => object.geometry?.dispose());
        this.discMaterial.dispose();
        this.progressMaterial.dispose();
        this.accentMaterial.dispose();
        this.beaconMaterial.dispose();
    }
}
