import * as THREE from 'three';

const EPSILON = 1e-5;

function moveTowards(current, target, maxDelta) {
    const dx = target.x - current.x;
    const dz = target.z - current.z;
    const distance = Math.hypot(dx, dz);
    if (distance <= maxDelta || distance < EPSILON) {
        current.x = target.x;
        current.z = target.z;
        return;
    }
    const scale = maxDelta / distance;
    current.x += dx * scale;
    current.z += dz * scale;
}

/**
 * Frame-rate independent horizontal motion intent.
 * Collision remains the responsibility of CapsuleController; this class only
 * turns raw input into a smooth velocity and per-frame movement delta.
 */
export class PlayerMotion {
    constructor() {
        this.velocity = new THREE.Vector3();
        this.desiredVelocity = new THREE.Vector3();
    }

    reset() {
        this.velocity.set(0, 0, 0);
        this.desiredVelocity.set(0, 0, 0);
    }

    update(inputDirection, maxSpeed, delta, {
        enabled = true,
        grounded = true,
        acceleration = 24,
        braking = 30,
        airAcceleration = 8,
        airDrag = 1.8,
    } = {}) {
        const dt = Math.min(Math.max(delta, 0), 0.1);
        if (!enabled) {
            this.reset();
            return this.velocity;
        }

        const hasInput = inputDirection.lengthSq() > EPSILON;
        if (hasInput) {
            this.desiredVelocity.copy(inputDirection).normalize().multiplyScalar(Math.max(0, maxSpeed));
        } else {
            this.desiredVelocity.set(0, 0, 0);
        }

        const rate = hasInput
            ? (grounded ? acceleration : airAcceleration)
            : (grounded ? braking : airDrag);
        moveTowards(this.velocity, this.desiredVelocity, Math.max(0, rate) * dt);
        this.velocity.y = 0;
        if (!hasInput && this.velocity.lengthSq() < 0.0004) this.velocity.set(0, 0, 0);
        return this.velocity;
    }

    writeMovementDelta(target, delta) {
        return target.copy(this.velocity).multiplyScalar(Math.min(Math.max(delta, 0), 0.1));
    }

    get speed() {
        return Math.hypot(this.velocity.x, this.velocity.z);
    }
}
