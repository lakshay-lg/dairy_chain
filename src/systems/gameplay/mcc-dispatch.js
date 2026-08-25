import * as THREE from 'three';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';
import { MCCProcessHUD } from './mcc-process.js';

const PLAYER_RADIUS = 0.42;
const TANKER_APPROACH_DISTANCE = 11;
const _world = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _parkedLocal = new THREE.Vector3();
const _parentWorldQuaternion = new THREE.Quaternion();
const _desiredWorldQuaternion = new THREE.Quaternion();
const _worldUp = new THREE.Vector3(0, 1, 0);

// The authored road graph's asphalt chain from the MCC access road to the MPP
// entrance. The first and last points join the two facility vehicle gates.
const ROUTE_TO_MPP = Object.freeze([
    new THREE.Vector3(24.94, 0.03, -97.11),
    new THREE.Vector3(5.74, 0.03, -61.66),
    new THREE.Vector3(-33.15, 0.03, -26.08),
    new THREE.Vector3(-87.08, 0.03, -15.32),
    new THREE.Vector3(-118.0, 0.03, -15.0),
    new THREE.Vector3(-139.1, 0.03, -14.8),
]);

function playTruckHorn() {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const context = playTruckHorn.context ?? new AudioContext();
    playTruckHorn.context = context;
    void context.resume();
    const now = context.currentTime + 0.02;
    const gain = context.createGain();
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.16, now + 0.05);
    gain.gain.setValueAtTime(0.16, now + 0.62);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
    filter.connect(gain).connect(context.destination);
    for (const frequency of [174, 218]) {
        const oscillator = context.createOscillator();
        oscillator.type = 'sawtooth';
        oscillator.frequency.setValueAtTime(frequency, now);
        oscillator.frequency.linearRampToValueAtTime(frequency * 0.985, now + 0.9);
        oscillator.connect(filter);
        oscillator.start(now);
        oscillator.stop(now + 1.02);
    }
}

export class MCCDispatchDirector {
    constructor({ getEnvironmentRoot, hud = new MCCProcessHUD(), timeScale = 1 }) {
        this.getEnvironmentRoot = getEnvironmentRoot;
        this.hud = hud;
        this.state = 'idle';
        this.tanker = null;
        this.routeIndex = 0;
        this.speed = 0;
        this.hornTimer = 0;
        this.arrivalTimer = 0;
        this.disposed = false;
        this.detachComplete = false;
        this.lastDistanceToPlayer = null;
        this.timeScale = timeScale;
        this.hud.hide();
    }

    arm() {
        if (this.disposed) return;
        this.state = 'waiting-asset';
        this.tanker = null;
        this.routeIndex = 0;
        this.speed = 0;
        this.detachComplete = false;
        this.hud.show('NEW OBJECTIVE', 'Find the parked milk tanker outside the MCC. It will wait for you.');
    }

    setTimeScale(value) {
        this.timeScale = THREE.MathUtils.clamp(Number(value) || 1, 0.1, 20);
        return this.timeScale;
    }

    findTanker() {
        const environment = this.getEnvironmentRoot?.();
        if (!environment) return false;
        const tanker = environment.getObjectByName('MCC_TANKER_RUNTIME_ROOT');
        if (!tanker) return false;
        tanker.updateMatrixWorld(true);
        environment.attach(tanker);
        tanker.name = 'MCC_TANKER_DISPATCH_RUNTIME';
        tanker.userData.ignoreEditorSelection = true;
        tanker.traverse((object) => {
            object.userData.ignoreCollision = true;
            object.userData.ignoreEditorSelection = true;
            if (object.isMesh) {
                object.castShadow = true;
                object.receiveShadow = true;
            }
        });
        this.tanker = tanker;
        this.parkTankerOnRoad();
        this.detachComplete = true;
        this.state = 'waiting-player';
        this.hud.show('FOLLOW THE MILK TANKER', 'Approach the parked tanker when you are ready to leave for the MPP.');
        return true;
    }

    parkTankerOnRoad() {
        if (!this.tanker?.parent) return;
        const parked = ROUTE_TO_MPP[0];
        const departureTarget = ROUTE_TO_MPP[1];
        this.tanker.parent.updateMatrixWorld(true);
        _parkedLocal.copy(parked);
        this.tanker.parent.worldToLocal(_parkedLocal);
        this.tanker.position.copy(_parkedLocal);

        const heading = Math.atan2(
            departureTarget.x - parked.x,
            departureTarget.z - parked.z,
        );
        _desiredWorldQuaternion.setFromAxisAngle(_worldUp, heading);
        this.tanker.parent.getWorldQuaternion(_parentWorldQuaternion).invert();
        this.tanker.quaternion.copy(
            _parentWorldQuaternion.multiply(_desiredWorldQuaternion),
        );
        this.tanker.updateMatrixWorld(true);
        // Waypoint zero is now the parking bay, so departure must continue to
        // the next road point rather than driving back through the MCC gate.
        this.routeIndex = 1;
    }

    beginDeparture() {
        this.state = 'horn';
        this.hornTimer = 1.25;
        this.speed = 0;
        playTruckHorn();
        this.hud.show('TANKER DEPARTING', 'Follow the tanker along the road to the Milk Processing Plant.');
    }

    update(delta, playerPosition) {
        if (this.disposed || this.state === 'idle') return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        if (this.state === 'waiting-asset') {
            this.findTanker();
            return;
        }
        if (!this.tanker?.parent) {
            this.state = 'waiting-asset';
            this.tanker = null;
            return;
        }

        this.tanker.getWorldPosition(_world);
        this.lastDistanceToPlayer = _world.distanceTo(playerPosition);
        if (this.state === 'waiting-player') {
            if (this.lastDistanceToPlayer <= TANKER_APPROACH_DISTANCE) this.beginDeparture();
            return;
        }
        if (this.state === 'horn') {
            this.hornTimer -= dt;
            this.faceNextRoutePoint(dt, 2.4);
            if (this.hornTimer <= 0) this.state = 'moving';
            return;
        }
        if (this.state === 'moving') {
            this.updateMovement(dt, playerPosition);
            return;
        }
        if (this.state === 'arrived') {
            this.arrivalTimer -= dt;
            if (this.arrivalTimer <= 0) this.hud.hide();
        }
    }

    faceNextRoutePoint(delta, responsiveness = 4.5) {
        const target = ROUTE_TO_MPP[this.routeIndex];
        if (!target || !this.tanker) return;
        this.tanker.getWorldPosition(_world);
        const heading = Math.atan2(target.x - _world.x, target.z - _world.z);
        const difference = Math.atan2(
            Math.sin(heading - this.tanker.rotation.y),
            Math.cos(heading - this.tanker.rotation.y),
        );
        this.tanker.rotation.y += difference * (1 - Math.exp(-responsiveness * delta));
    }

    updateMovement(delta, playerPosition) {
        let target = ROUTE_TO_MPP[this.routeIndex];
        if (!target) {
            this.state = 'arrived';
            this.speed = 0;
            this.arrivalTimer = 6;
            this.hud.show('TANKER ARRIVED AT MPP', 'Objective complete. The milk batch has reached the processing plant.');
            return;
        }

        this.tanker.getWorldPosition(_world);
        const dx = target.x - _world.x;
        const dz = target.z - _world.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 1.1) {
            this.routeIndex += 1;
            target = ROUTE_TO_MPP[this.routeIndex];
            if (!target) {
                this.updateMovement(delta, playerPosition);
                return;
            }
        }

        this.faceNextRoutePoint(delta);
        this.tanker.getWorldPosition(_world);
        let targetSpeed = 5.4;
        // Player proximity is only the departure trigger. Once moving, the
        // tanker owns its route and does not slow down when the player falls
        // behind. It eases only for the final MPP approach or a character
        // physically blocking the lane immediately ahead.
        if (this.routeIndex === ROUTE_TO_MPP.length - 1) targetSpeed = Math.min(targetSpeed, 2.6);

        const obstacles = this.tankerObstacles();
        const forwardSafetyZone = obstacles[obstacles.length - 1];
        const safetyGap = forwardSafetyZone.radius + PLAYER_RADIUS + 0.25;
        const playerBlockingLane =
            (playerPosition.x - forwardSafetyZone.x) ** 2 +
            (playerPosition.z - forwardSafetyZone.z) ** 2 < safetyGap * safetyGap;
        if (playerBlockingLane) targetSpeed = 0;

        const rate = targetSpeed > this.speed ? 1.15 : 3.5;
        this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-rate * delta));
        const next = ROUTE_TO_MPP[this.routeIndex];
        const ndx = next.x - this.tanker.position.x;
        const ndz = next.z - this.tanker.position.z;
        const remaining = Math.hypot(ndx, ndz);
        if (remaining > 0.001) {
            const step = Math.min(remaining, this.speed * delta);
            this.tanker.position.x += ndx / remaining * step;
            this.tanker.position.z += ndz / remaining * step;
        }
    }

    tankerObstacles() {
        if (!this.tanker?.parent) return [];
        this.tanker.getWorldPosition(_world);
        this.tanker.getWorldDirection(_forward);
        _forward.y = 0;
        if (_forward.lengthSq() < 1e-6) _forward.set(0, 0, 1);
        else _forward.normalize();
        return [-3.0, 0, 3.0].map((offset, index) => ({
            id: `mcc-tanker-${index}`,
            x: _world.x + _forward.x * offset,
            z: _world.z + _forward.z * offset,
            radius: 1.72,
        }));
    }

    isPlayerNearVehicle(position, padding = 8) {
        if (!this.tanker?.parent || this.disposed || !position) return false;
        this.tanker.getWorldPosition(_world);
        const radius = Math.max(0, Number(padding) || 0);
        const dx = position.x - _world.x;
        const dz = position.z - _world.z;
        return dx * dx + dz * dz <= radius * radius;
    }

    resolvePlayerCollision(current, previous) {
        if (!this.tanker || this.disposed) return false;
        return resolveCircleMovementXZ(current, previous, this.tankerObstacles(), PLAYER_RADIUS);
    }

    getDebugState() {
        const position = this.tanker?.parent
            ? this.tanker.getWorldPosition(new THREE.Vector3()).toArray().map((value) => Number(value.toFixed(3)))
            : null;
        return {
            state: this.state,
            tankerFound: Boolean(this.tanker?.parent),
            detachedFromFacilityCore: this.detachComplete,
            routeIndex: this.routeIndex,
            routePointCount: ROUTE_TO_MPP.length,
            speed: Number(this.speed.toFixed(3)),
            distanceToPlayer: this.lastDistanceToPlayer == null ? null : Number(this.lastDistanceToPlayer.toFixed(2)),
            timeScale: this.timeScale,
            position,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.hud.dispose();
        this.tanker = null;
        this.state = 'idle';
    }
}
