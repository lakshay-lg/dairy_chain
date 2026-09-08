import * as THREE from 'three';
import { raycastWorldCollider } from './collision.js';

function damp(current, target, sharpness, delta) {
    return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-Math.max(0, sharpness) * delta));
}

function shortestAngle(from, to) {
    return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/**
 * Soft third-person follow camera that preserves player-controlled orbit.
 * It eases the focal point toward the character, looks slightly ahead of the
 * current velocity, gently recenters behind sustained movement, snaps inward
 * around obstacles, and returns outward slowly.
 */
export class FollowCamera {
    constructor({
        camera,
        controls,
        target,
        settings,
        getWorldCollider = () => null,
        getCollisionRoots = () => [],
        isBlockingHit = () => true,
    }) {
        this.camera = camera;
        this.controls = controls;
        this.target = target;
        this.settings = settings;
        this.getWorldCollider = getWorldCollider;
        this.getCollisionRoots = getCollisionRoots;
        this.isBlockingHit = isBlockingHit;
        this.raycaster = new THREE.Raycaster();
        this.desiredTarget = new THREE.Vector3();
        this.previousTarget = new THREE.Vector3();
        this.targetShift = new THREE.Vector3();
        this.offset = new THREE.Vector3();
        this.direction = new THREE.Vector3();
        this.lookAhead = new THREE.Vector3();
        this.currentDistance = camera.position.distanceTo(controls.target);
        this.manualOrbiting = false;
        this.manualOrbitCooldown = 0;
        // Set while the player must stay oriented toward a fixed point (e.g. a
        // facility screen). Soft-locks yaw the same way heading-follow does:
        // manual orbiting still overrides it, and it eases back once released.
        this.focusPoint = null;
        this.focusDirection = new THREE.Vector3();

        // OrbitControls emits these only for actual pointer/wheel interaction,
        // so normal camera updates do not accidentally disable heading assist.
        controls.addEventListener('start', () => {
            this.manualOrbiting = true;
        });
        controls.addEventListener('end', () => {
            this.manualOrbiting = false;
            this.manualOrbitCooldown = this.settings.manualOrbitDelay ?? 1.35;
        });
    }

    setFocusPoint(point) {
        if (!point) {
            this.focusPoint = null;
            return;
        }
        if (!this.focusPoint) this.focusPoint = new THREE.Vector3();
        this.focusPoint.copy(point);
    }

    syncFromCurrent() {
        this.currentDistance = Math.max(0.01, this.camera.position.distanceTo(this.controls.target));
    }

    snapToTarget() {
        this.previousTarget.copy(this.controls.target);
        this.desiredTarget.copy(this.target.position).addScaledVector(this.camera.up, this.settings.targetHeight ?? 1.1);
        this.targetShift.subVectors(this.desiredTarget, this.previousTarget);
        this.controls.target.copy(this.desiredTarget);
        this.camera.position.add(this.targetShift);
        this.syncFromCurrent();
    }

    update(delta, horizontalVelocity) {
        const dt = Math.min(Math.max(delta, 0), 0.1);
        const settings = this.settings;
        this.manualOrbitCooldown = Math.max(0, this.manualOrbitCooldown - dt);
        this.previousTarget.copy(this.controls.target);
        this.desiredTarget.copy(this.target.position);
        this.desiredTarget.y += settings.targetHeight ?? 1.1;

        this.lookAhead.copy(horizontalVelocity).multiplyScalar(settings.lookAheadTime ?? 0.18);
        this.lookAhead.y = 0;
        const maxLookAhead = settings.maxLookAhead ?? 2.4;
        if (this.lookAhead.lengthSq() > maxLookAhead * maxLookAhead) this.lookAhead.setLength(maxLookAhead);
        this.desiredTarget.add(this.lookAhead);

        const targetAlpha = 1 - Math.exp(-(settings.followSharpness ?? 6.5) * dt);
        this.controls.target.lerp(this.desiredTarget, targetAlpha);
        this.targetShift.subVectors(this.controls.target, this.previousTarget);
        this.camera.position.add(this.targetShift);

        // Same gate as the yaw lock below: manual dragging always wins while
        // it's happening, and this only resumes once the cooldown clears —
        // otherwise it would fight the player's own vertical drag input.
        const focusActive = Boolean(this.focusPoint);
        const focusLockAllowed = settings.headingFollow !== false
            && !this.manualOrbiting && this.manualOrbitCooldown <= 0;
        if (focusActive && focusLockAllowed) {
            // Applied directly to the target's height, after the general
            // player-follow step above rather than blended into it, and
            // eased at the same headingSharpness pace as the yaw lock below
            // — so both axes recover from a manual drag at matching speed
            // instead of vertical snapping noticeably faster or slower. The
            // caller already bakes the desired framing padding into
            // focusPoint.y (see GPPTestingVideoSystem.getCameraFocusPoint),
            // so easing straight toward it is correct at any distance,
            // unlike a fixed blend fraction toward the raw screen height.
            const verticalAlpha = 1 - Math.exp(-(settings.headingSharpness ?? 1.45) * dt);
            this.controls.target.y = THREE.MathUtils.lerp(this.controls.target.y, this.focusPoint.y, verticalAlpha);
        }

        this.offset.subVectors(this.camera.position, this.controls.target);
        if (this.offset.lengthSq() < 1e-6) this.offset.set(0, 1.5, 5);

        // Ease the orbit behind the direction of travel. Pitch and distance are
        // preserved, and recent manual orbit input always takes priority.
        const speed = Math.hypot(horizontalVelocity.x, horizontalVelocity.z);
        const minSpeed = settings.headingMinSpeed ?? 0.75;
        if (focusLockAllowed && (focusActive || speed > minSpeed)) {
            const horizontalRadius = Math.hypot(this.offset.x, this.offset.z);
            if (horizontalRadius > 1e-4) {
                const currentYaw = Math.atan2(this.offset.x, this.offset.z);
                let desiredYaw;
                let speedWeight;
                if (focusActive) {
                    // Camera stays on the far side of the player from the focus
                    // point, so player and target line up in view beyond them.
                    this.focusDirection.set(
                        this.controls.target.x - this.focusPoint.x,
                        0,
                        this.controls.target.z - this.focusPoint.z,
                    );
                    desiredYaw = this.focusDirection.lengthSq() > 1e-6
                        ? Math.atan2(this.focusDirection.x, this.focusDirection.z)
                        : currentYaw;
                    speedWeight = 1;
                } else {
                    desiredYaw = Math.atan2(-horizontalVelocity.x, -horizontalVelocity.z);
                    const fullSpeed = Math.max(minSpeed + 0.01, settings.headingFullSpeed ?? 7);
                    speedWeight = THREE.MathUtils.smoothstep(speed, minSpeed, fullSpeed);
                }
                const yawAlpha = 1 - Math.exp(-(settings.headingSharpness ?? 1.45) * speedWeight * dt);
                const nextYaw = currentYaw + shortestAngle(currentYaw, desiredYaw) * yawAlpha;
                this.offset.x = Math.sin(nextYaw) * horizontalRadius;
                this.offset.z = Math.cos(nextYaw) * horizontalRadius;
            }
        }
        this.direction.copy(this.offset).normalize();

        const desiredDistance = Math.max(settings.minDistance ?? 1.2, settings.distance ?? 5);
        let unobstructedDistance = desiredDistance;
        const collider = this.getWorldCollider();
        const colliderDistance = raycastWorldCollider(
            collider,
            this.controls.target,
            this.direction,
            desiredDistance,
        );
        if (colliderDistance != null) {
            unobstructedDistance = Math.max(
                settings.minDistance ?? 1.2,
                colliderDistance - (settings.collisionMargin ?? 0.25),
            );
        } else if (!collider) {
            // Retain the legacy root path for isolated consumers that do not
            // provide the indexed world collider. The main scene never enters
            // this branch once its environment is ready.
            const roots = this.getCollisionRoots();
            if (!roots?.length) return this.finishUpdate(dt, unobstructedDistance);
            this.raycaster.set(this.controls.target, this.direction);
            this.raycaster.far = desiredDistance;
            const hits = this.raycaster.intersectObjects(roots, true);
            const blockingHit = hits.find((hit) => this.isBlockingHit(hit));
            if (blockingHit) {
                unobstructedDistance = Math.max(
                    settings.minDistance ?? 1.2,
                    blockingHit.distance - (settings.collisionMargin ?? 0.25),
                );
            }
        }

        this.finishUpdate(dt, unobstructedDistance);
    }

    finishUpdate(dt, unobstructedDistance) {
        const settings = this.settings;
        const sharpness = unobstructedDistance < this.currentDistance
            ? (settings.collisionInSharpness ?? 24)
            : (settings.collisionOutSharpness ?? 4);
        this.currentDistance = damp(this.currentDistance, unobstructedDistance, sharpness, dt);
        this.camera.position.copy(this.controls.target).addScaledVector(this.direction, this.currentDistance);
    }
}
