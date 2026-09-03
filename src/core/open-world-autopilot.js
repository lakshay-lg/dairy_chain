import * as THREE from 'three';
import { raycastWorldCollider } from './collision.js';

const EPSILON = 1e-6;

const DEFAULTS = Object.freeze({
    arrivalRadius: 1.5,
    waypointRadius: 1.15,
    lookAhead: 2.5,
    blockedTimeout: 8,
});

function horizontalDistance(a, b) {
    return Math.hypot(Number(a?.x) - Number(b?.x), Number(a?.z) - Number(b?.z));
}

function validPosition(position) {
    return Boolean(
        position
        && Number.isFinite(Number(position.x))
        && Number.isFinite(Number(position.y))
        && Number.isFinite(Number(position.z)),
    );
}

function copyPoint(position) {
    return new THREE.Vector3(Number(position.x), Number(position.y), Number(position.z));
}

function rotateDirectionXZ(target, source, angle) {
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    return target.set(
        source.x * cosine - source.z * sine,
        0,
        source.x * sine + source.z * cosine,
    );
}

/**
 * Produces collision-aware movement intent for the existing player controller.
 * It never moves or teleports the player itself: PlayerMotion and
 * CapsuleController remain authoritative for acceleration, slopes, gravity,
 * and collision resolution.
 */
export class OpenWorldAutopilot {
    constructor(options = {}) {
        this.options = { ...DEFAULTS, ...options };
        this.active = false;
        this.targetId = null;
        this.targetLabel = '';
        this.target = new THREE.Vector3();
        this.arrivalRadius = this.options.arrivalRadius;
        this.waypoints = [];
        this.waypointIndex = 0;
        this.direction = new THREE.Vector3();
        this.directDirection = new THREE.Vector3();
        this.candidateDirection = new THREE.Vector3();
        this.rayOrigin = new THREE.Vector3();
        this.lastPosition = new THREE.Vector3();
        this.hasLastPosition = false;
        this.commandedLastFrame = false;
        this.blockedSeconds = 0;
        this.avoidanceSide = 1;
        this.avoidancePhase = -1;
        this.avoiding = false;
        this.lastReason = 'idle';
        this.routeKind = 'direct';
    }

    start({
        id,
        label = 'Current objective',
        position,
        arrivalRadius = this.options.arrivalRadius,
        waypoints = [],
        from = null,
        routeKind = 'direct',
    } = {}) {
        if (!id || !validPosition(position)) return false;

        this.targetId = String(id);
        this.targetLabel = String(label);
        this.target.copy(position);
        this.arrivalRadius = Math.max(0.5, Number(arrivalRadius) || this.options.arrivalRadius);
        this.waypoints = [];
        for (const point of waypoints) {
            if (!validPosition(point)) continue;
            const waypoint = copyPoint(point);
            const previous = this.waypoints.at(-1);
            if (previous && horizontalDistance(previous, waypoint) < 0.4) continue;
            this.waypoints.push(waypoint);
        }
        if (!this.waypoints.length || horizontalDistance(this.waypoints.at(-1), this.target) > 0.4) {
            this.waypoints.push(this.target.clone());
        } else {
            this.waypoints[this.waypoints.length - 1].copy(this.target);
        }

        this.waypointIndex = 0;
        this.direction.set(0, 0, 0);
        this.blockedSeconds = 0;
        this.avoidancePhase = -1;
        this.avoiding = false;
        this.commandedLastFrame = false;
        this.hasLastPosition = validPosition(from);
        if (this.hasLastPosition) this.lastPosition.copy(from);
        this.lastReason = 'active';
        this.routeKind = String(routeKind || 'direct');
        this.active = true;
        return true;
    }

    cancel(reason = 'cancelled') {
        const wasActive = this.active;
        const targetId = this.targetId;
        this.active = false;
        this.direction.set(0, 0, 0);
        this.commandedLastFrame = false;
        this.avoiding = false;
        this.lastReason = String(reason);
        return { changed: wasActive, reason: this.lastReason, targetId };
    }

    updateTarget(position) {
        if (!this.active || !validPosition(position)) return false;
        this.target.copy(position);
        if (this.waypoints.length) this.waypoints[this.waypoints.length - 1].copy(this.target);
        return true;
    }

    advanceWaypoints(position) {
        while (this.waypointIndex < this.waypoints.length - 1) {
            const waypoint = this.waypoints[this.waypointIndex];
            if (horizontalDistance(position, waypoint) > this.options.waypointRadius) break;
            this.waypointIndex += 1;
        }
    }

    chooseCollisionAwareDirection(position, collider, goalDistance) {
        this.direction.copy(this.directDirection);
        this.avoiding = false;
        if (!collider || goalDistance <= this.arrivalRadius) return;

        const lookAhead = Math.min(
            Math.max(1.1, goalDistance),
            Math.max(1.1, Number(this.options.lookAhead) || DEFAULTS.lookAhead),
        );
        this.rayOrigin.copy(position);
        this.rayOrigin.y += 0.35;
        const directHit = raycastWorldCollider(
            collider,
            this.rayOrigin,
            this.directDirection,
            lookAhead,
        );
        const needsAvoidance = (directHit != null && directHit < lookAhead * 0.96)
            || this.blockedSeconds > 0.28;
        if (!needsAvoidance) return;

        const phase = Math.floor(this.blockedSeconds / 1.35);
        if (phase !== this.avoidancePhase) {
            if (this.avoidancePhase >= 0) this.avoidanceSide *= -1;
            this.avoidancePhase = phase;
        }
        const side = this.avoidanceSide;
        const angles = [
            side * 0.58,
            -side * 0.58,
            side * 1.02,
            -side * 1.02,
            side * 1.43,
            -side * 1.43,
        ];
        let bestScore = -Infinity;
        let bestAngle = null;
        for (const angle of angles) {
            rotateDirectionXZ(this.candidateDirection, this.directDirection, angle);
            const hit = raycastWorldCollider(
                collider,
                this.rayOrigin,
                this.candidateDirection,
                lookAhead,
            );
            const clearance = hit == null ? lookAhead : hit;
            const alignment = this.candidateDirection.dot(this.directDirection);
            const preferredSide = Math.sign(angle) === side ? 0.08 : 0;
            const score = clearance / lookAhead + alignment * 0.32 + preferredSide;
            if (score <= bestScore) continue;
            bestScore = score;
            bestAngle = angle;
        }
        if (bestAngle == null) return;
        rotateDirectionXZ(this.direction, this.directDirection, bestAngle).normalize();
        this.avoiding = true;
    }

    remainingDistance(position) {
        if (!this.active || !validPosition(position)) return 0;
        let distance = 0;
        let previous = position;
        for (let index = this.waypointIndex; index < this.waypoints.length; index += 1) {
            const waypoint = this.waypoints[index];
            distance += horizontalDistance(previous, waypoint);
            previous = waypoint;
        }
        return distance;
    }

    update(delta, position, {
        collider = null,
        enabled = true,
        targetId = this.targetId,
    } = {}) {
        const dt = Math.min(0.1, Math.max(0, Number(delta) || 0));
        if (!this.active) return this.getFrameState(position);
        if (!enabled) {
            const event = this.cancel('unavailable');
            return { ...this.getFrameState(position), event };
        }
        if (targetId == null || String(targetId) !== this.targetId) {
            const event = this.cancel('target-changed');
            return { ...this.getFrameState(position), event };
        }
        if (!validPosition(position)) {
            const event = this.cancel('invalid-position');
            return { ...this.getFrameState(position), event };
        }

        if (this.hasLastPosition && this.commandedLastFrame && dt > 0) {
            const moved = horizontalDistance(this.lastPosition, position);
            if (moved < 0.012) this.blockedSeconds += dt;
            else this.blockedSeconds = Math.max(0, this.blockedSeconds - dt * 1.8);
        }
        this.lastPosition.copy(position);
        this.hasLastPosition = true;

        if (this.blockedSeconds >= this.options.blockedTimeout) {
            const event = this.cancel('blocked');
            return { ...this.getFrameState(position), event };
        }

        this.advanceWaypoints(position);
        const targetDistance = horizontalDistance(position, this.target);
        if (targetDistance <= this.arrivalRadius) {
            const event = this.cancel('arrived');
            return { ...this.getFrameState(position), event, distance: targetDistance };
        }

        const goal = this.waypoints[this.waypointIndex] ?? this.target;
        this.directDirection.copy(goal).sub(position);
        this.directDirection.y = 0;
        const goalDistance = this.directDirection.length();
        if (goalDistance < EPSILON) {
            this.waypointIndex = Math.min(this.waypointIndex + 1, this.waypoints.length - 1);
            this.commandedLastFrame = false;
            return this.getFrameState(position);
        }
        this.directDirection.multiplyScalar(1 / goalDistance);
        this.chooseCollisionAwareDirection(position, collider, goalDistance);
        this.commandedLastFrame = this.direction.lengthSq() > EPSILON;
        return this.getFrameState(position);
    }

    getFrameState(position = null) {
        return {
            active: this.active,
            targetId: this.targetId,
            label: this.targetLabel,
            direction: this.direction,
            distance: validPosition(position) ? this.remainingDistance(position) : 0,
            straightDistance: validPosition(position) ? horizontalDistance(position, this.target) : 0,
            waypoint: this.waypointIndex,
            waypointCount: this.waypoints.length,
            avoiding: this.avoiding,
            blockedSeconds: Number(this.blockedSeconds.toFixed(2)),
            routeKind: this.routeKind,
            reason: this.lastReason,
        };
    }
}
