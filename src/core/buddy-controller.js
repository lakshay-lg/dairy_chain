import * as THREE from 'three';
import { CapsuleController } from './collision.js';
import { PlayerMotion } from './player-motion.js';

export const BUDDY_MODES = Object.freeze({
    FOLLOW: 'follow',
    GUIDE: 'guide',
    WAIT: 'wait',
});

const DEFAULTS = Object.freeze({
    followDistance: 2.5,
    sideOffset: 1.15,
    stopRadius: 0.35,
    walkSpeed: 4.5,
    runSpeed: 8,
    acceleration: 12,
    braking: 18,
    turnSharpness: 9,
    catchUpGain: 1.35,
    runDistance: 5,
    teleportDistance: 22,
    stuckTeleportDelay: 3,
    maxGuideLead: 7,
    guideArrivalRadius: 1.2,
});

const _targetPosition = new THREE.Vector3();

function horizontalDistance(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Movement-only companion controller.
 *
 * The visual model, animation mixer, UI, dialogue, and interior-specific
 * processes stay outside this class. That lets the same buddy movement survive
 * a later model replacement and lets interiors suspend/relocate it explicitly.
 */
export class BuddyController {
    constructor({
        object,
        target,
        getCollider = () => null,
        settings = {},
        onStateChange = () => {},
        onArrive = () => {},
    }) {
        if (!object?.position || !target?.position) {
            throw new Error('BuddyController requires object and target Object3Ds');
        }
        this.object = object;
        this.target = target;
        this.getCollider = getCollider;
        this.settings = { ...DEFAULTS, ...settings };
        this.onStateChange = onStateChange;
        this.onArrive = onArrive;

        this.mode = BUDDY_MODES.FOLLOW;
        this.motionState = 'idle';
        this.environmentId = null;
        this.transitionState = 'exterior';
        this.enabled = true;
        this.suspended = false;
        this.destination = null;
        this.destinationLabel = null;
        this.stuckTime = 0;
        this.lastHorizontalMove = 0;

        this.capsule = new CapsuleController({
            radius: 0.32,
            height: 1.72,
            centerOffset: 0.92,
            gravity: 25,
            jumpVelocity: 0,
            snapDown: 0.38,
            maxSubsteps: 12,
        });
        this.motion = new PlayerMotion();
        this.goal = new THREE.Vector3();
        this.direction = new THREE.Vector3();
        this.moveDelta = new THREE.Vector3();
        this.beforeMove = new THREE.Vector3();
        this.forward = new THREE.Vector3();
        this.right = new THREE.Vector3();
    }

    configure(values = {}) {
        Object.assign(this.settings, values);
    }

    setEnabled(enabled) {
        this.enabled = Boolean(enabled);
        this.object.visible = this.enabled && !this.suspended;
        if (!this.enabled) {
            this.motion.reset();
            this.setMotionState('idle');
        }
    }

    follow() {
        this.mode = BUDDY_MODES.FOLLOW;
        this.destination = null;
        this.destinationLabel = null;
        this.stuckTime = 0;
        return this.mode;
    }

    wait() {
        this.mode = BUDDY_MODES.WAIT;
        this.destination = null;
        this.destinationLabel = null;
        this.motion.reset();
        this.setMotionState('waiting');
        return this.mode;
    }

    guideTo(position, { label = 'Destination', arrivalRadius } = {}) {
        if (!position || !Number.isFinite(position.x + position.y + position.z)) return false;
        this.destination = new THREE.Vector3(position.x, position.y, position.z);
        this.destinationLabel = String(label);
        this.guideArrivalRadius = Math.max(
            0.25,
            Number(arrivalRadius) || this.settings.guideArrivalRadius,
        );
        this.mode = BUDDY_MODES.GUIDE;
        this.stuckTime = 0;
        return true;
    }

    followPoint(out = new THREE.Vector3()) {
        const yaw = Number(this.target.rotation?.y) || 0;
        this.forward.set(Math.sin(yaw), 0, Math.cos(yaw));
        this.right.set(this.forward.z, 0, -this.forward.x);
        return out.copy(this.target.position)
            .addScaledVector(this.forward, -this.settings.followDistance)
            .addScaledVector(this.right, this.settings.sideOffset);
    }

    relocateNearTarget() {
        this.followPoint(this.goal);
        this.object.position.copy(this.goal);
        // Preserve the player's logical capsule height; collision recovery then
        // corrects it for a bridge, slope, or authored interior floor.
        this.object.position.y = this.target.position.y;
        this.capsule.reset();
        this.capsule.recoverToSurface(this.object, this.getCollider(), { onlyIfBelow: false });
        this.motion.reset();
        this.stuckTime = 0;
        this.setMotionState('idle');
        return this.object.position;
    }

    onEnvironmentChanged(environmentId) {
        this.environmentId = environmentId == null ? null : String(environmentId);
        if (this.mode === BUDDY_MODES.GUIDE) this.follow();
        if (!this.suspended) this.relocateNearTarget();
    }

    setTransitionState(state) {
        if (!['exterior', 'entering', 'interior', 'exiting'].includes(state)) return;
        this.transitionState = state;
        this.suspended = state === 'entering' || state === 'exiting';
        if (this.suspended && this.mode === BUDDY_MODES.GUIDE) this.follow();
        this.object.visible = this.enabled && !this.suspended;
        this.motion.reset();
        if (this.suspended) this.setMotionState('transition');
        else this.relocateNearTarget();
    }

    chooseGoal() {
        if (this.mode === BUDDY_MODES.WAIT) return null;
        if (this.mode === BUDDY_MODES.FOLLOW) return this.followPoint(this.goal);

        const arrivalRadius = this.guideArrivalRadius ?? this.settings.guideArrivalRadius;
        const buddyToDestination = horizontalDistance(this.object.position, this.destination);
        const playerToDestination = horizontalDistance(this.target.position, this.destination);
        if (buddyToDestination <= arrivalRadius) {
            if (playerToDestination <= arrivalRadius * 1.6) {
                const arrived = {
                    label: this.destinationLabel,
                    position: this.destination.clone(),
                };
                this.follow();
                this.onArrive(arrived);
                return this.followPoint(this.goal);
            }
            this.setMotionState('waiting-at-destination');
            return null;
        }

        const lead = horizontalDistance(this.object.position, this.target.position);
        if (lead > this.settings.maxGuideLead) {
            this.setMotionState('waiting-for-player');
            return null;
        }
        return this.goal.copy(this.destination);
    }

    faceDirection(direction, delta) {
        if (direction.lengthSq() < 1e-6) return;
        const targetYaw = Math.atan2(direction.x, direction.z);
        let difference = targetYaw - this.object.rotation.y;
        difference = Math.atan2(Math.sin(difference), Math.cos(difference));
        const alpha = 1 - Math.exp(-this.settings.turnSharpness * Math.min(Math.max(delta, 0), 0.1));
        this.object.rotation.y += difference * alpha;
    }

    faceTarget(delta) {
        this.direction.copy(this.target.position).sub(this.object.position);
        this.direction.y = 0;
        this.faceDirection(this.direction, delta);
    }

    setMotionState(next) {
        if (this.motionState === next) return;
        this.motionState = next;
        this.onStateChange(this.getDebugState());
    }

    update(delta, { paused = false } = {}) {
        const dt = Math.min(Math.max(Number(delta) || 0, 0), 0.1);
        if (!this.enabled || this.suspended || paused || dt === 0) {
            this.motion.reset();
            if (!this.suspended) this.setMotionState(paused ? 'paused' : 'idle');
            return this.getFrameState();
        }

        if (
            this.mode === BUDDY_MODES.FOLLOW &&
            horizontalDistance(this.object.position, this.target.position) > this.settings.teleportDistance
        ) {
            this.relocateNearTarget();
            return this.getFrameState();
        }

        const goal = this.chooseGoal();
        if (!goal) {
            this.motion.update(this.direction.set(0, 0, 0), 0, dt, {
                acceleration: this.settings.acceleration,
                braking: this.settings.braking,
            });
            this.faceTarget(dt);
            return this.getFrameState();
        }

        this.direction.copy(goal).sub(this.object.position);
        this.direction.y = 0;
        const distance = this.direction.length();
        if (distance <= this.settings.stopRadius) {
            this.motion.update(this.direction.set(0, 0, 0), 0, dt, {
                acceleration: this.settings.acceleration,
                braking: this.settings.braking,
            });
            this.setMotionState(this.mode === BUDDY_MODES.GUIDE ? 'guiding' : 'idle');
            return this.getFrameState();
        }

        this.direction.normalize();
        const followError = this.mode === BUDDY_MODES.FOLLOW
            ? Math.max(0, distance - this.settings.stopRadius)
            : 0;
        const targetSpeed = Math.min(
            this.settings.runSpeed,
            this.settings.walkSpeed + followError * this.settings.catchUpGain,
        );
        this.motion.update(this.direction, targetSpeed, dt, {
            grounded: this.capsule.grounded,
            acceleration: this.settings.acceleration,
            braking: this.settings.braking,
            airAcceleration: this.settings.acceleration,
            airDrag: this.settings.braking,
        });
        this.motion.writeMovementDelta(this.moveDelta, dt);

        this.beforeMove.copy(this.object.position);
        this.capsule.update(this.object, this.getCollider(), this.moveDelta, dt, false);
        this.lastHorizontalMove = horizontalDistance(this.beforeMove, this.object.position);
        const intendedMove = Math.hypot(this.moveDelta.x, this.moveDelta.z);
        if (intendedMove > 0.02 && this.lastHorizontalMove < intendedMove * 0.15) this.stuckTime += dt;
        else this.stuckTime = Math.max(0, this.stuckTime - dt * 2);

        // Capsule sliding handles normal corners. This is the recovery path for
        // a companion trapped on the wrong side of a door or after a streamed
        // obstacle changes underneath it.
        if (
            this.mode === BUDDY_MODES.FOLLOW &&
            this.stuckTime >= this.settings.stuckTeleportDelay &&
            horizontalDistance(this.object.position, this.target.position) > this.settings.followDistance * 2.5
        ) {
            this.relocateNearTarget();
            return this.getFrameState();
        }

        this.faceDirection(this.motion.velocity, dt);
        const speed = this.motion.speed;
        this.setMotionState(
            this.mode === BUDDY_MODES.GUIDE
                ? 'guiding'
                : (speed >= this.settings.walkSpeed * 1.12 ? 'running' : 'walking'),
        );
        return this.getFrameState();
    }

    getFrameState() {
        const speed = this.motion.speed;
        return {
            mode: this.mode,
            motionState: this.motionState,
            speed,
            animation: speed < 0.1 ? 'Idle' : (speed >= this.settings.walkSpeed * 1.12 ? 'Run' : 'Walk'),
        };
    }

    getDebugState() {
        this.target.getWorldPosition(_targetPosition);
        return {
            enabled: this.enabled,
            mode: this.mode,
            motionState: this.motionState,
            transitionState: this.transitionState,
            environmentId: this.environmentId,
            position: this.object.position.toArray(),
            targetPosition: _targetPosition.toArray(),
            distanceToPlayer: +horizontalDistance(this.object.position, this.target.position).toFixed(2),
            destination: this.destination ? {
                label: this.destinationLabel,
                position: this.destination.toArray(),
            } : null,
            stuckTime: +this.stuckTime.toFixed(2),
        };
    }
}
