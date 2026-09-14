import * as THREE from 'three';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';
import { MCCProcessHUD } from './mcc-process.js';
import {
    buildRoadVehicleRoute,
    sampleCurvedVehicleConnector,
} from './road-vehicle-route.js';

const PLAYER_RADIUS = 0.42;
const VEHICLE_APPROACH_DISTANCE = 11;
export const MCC_DISPATCH_VEHICLE_SOURCE_NAME = 'MPP_TANKER_01';
export const MCC_DISPATCH_VEHICLE_RUNTIME_NAME = 'MCC_DISPATCH_VEHICLE_RUNTIME';
const _world = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _parkedLocal = new THREE.Vector3();
const _parentWorldQuaternion = new THREE.Quaternion();
const _desiredWorldQuaternion = new THREE.Quaternion();
const _worldUp = new THREE.Vector3(0, 1, 0);
let truckHornVolume = 1;

const routePoint = (x, z, y = 0.025) => new THREE.Vector3(x, y, z);

export const MCC_DISPATCH_ROUTE_PROFILES = Object.freeze({
    farm: Object.freeze({
        id: 'farm-mcc-to-mpp',
        destinationLabel: 'MPP',
        indicatorTitle: 'Dispatch tanker',
        startPoint: routePoint(28.5, -101.0),
        pathPoints: Object.freeze([
            routePoint(24.0, -92.7),
            routePoint(18.7, -81.7),
            routePoint(13.8, -72.0),
            routePoint(11.1, -67.2),
            routePoint(8.5, -63.3),
            routePoint(4.6, -58.4),
            routePoint(0.6, -54.0),
            routePoint(-3.8, -48.7),
            routePoint(-7.7, -44.6),
            routePoint(-12.1, -40.5),
            routePoint(-18.7, -34.5),
            routePoint(-26.1, -28.8),
            routePoint(-34.0, -24.5),
            routePoint(-42.6, -20.9),
            routePoint(-51.8, -17.9),
            routePoint(-59.1, -16.1),
            routePoint(-72.6, -14.3),
            routePoint(-79.1, -14.1),
            routePoint(-88.2, -14.5),
            routePoint(-95.1, -15.5),
            routePoint(-105.5, -17.4),
            routePoint(-113.6, -19.5),
            routePoint(-125.3, -23.1),
            routePoint(-131.3, -25.1),
            routePoint(-137.5, -22.2),
            routePoint(-139.7, -14.2),
            routePoint(-141.6, -5.7),
        ]),
        finalStopPoint: routePoint(-126.8, 8.0),
    }),
    gcc: Object.freeze({
        id: 'gcc-mcc-to-gpp',
        destinationLabel: 'Ghee Processing Plant',
        indicatorTitle: 'Dispatch tanker · MCC → Ghee',
        startPoint: routePoint(16.4, -100.5),
        pathPoints: Object.freeze([
            routePoint(9.9, -100.3),
            routePoint(2.7, -100.2),
            routePoint(-5.9, -98.5),
            routePoint(-9.4, -97.3),
            routePoint(-11.7, -96.4),
            routePoint(-15.5, -94.2),
            routePoint(-18.3, -91.6),
            // routePoint(-18.5, -65.5),
            routePoint(-22.2, -88.2),
            routePoint(-27.4, -83.4),
            routePoint(-30.1, -81.3),
            routePoint(-31.6, -80.0),
            routePoint(-33.4, -78.7),
            routePoint(-38.0, -75.6),
            routePoint(-40.7, -73.7),
            routePoint(-43.1, -72.6),
            routePoint(-46.1, -71.5),
            routePoint(-48.7, -71.0),
            routePoint(-54.4, -70.1),
            routePoint(-57.6, -69.9),
            routePoint(-60.0, -69.9),
            routePoint(-66.7, -69.7),
            routePoint(-72.4, -70.1),
            routePoint(-76.5, -70.4),
            routePoint(-84.7, -69.7),
            routePoint(-91.9, -65.6),
            routePoint(-93.9, -57.7),
            routePoint(-93.4, -52.0),
            routePoint(-89.8, -47.0),
            routePoint(-80.6, -44.0),
            // routePoint(-104.8, -49.6),
        ]),
        finalStopPoint: routePoint(-80.6, -44.0),
        // finalStopPoint: routePoint(-104.8, -49.6),
        parked: routePoint(16.4, -100.5),
        // roadStart: routePoint(16.4, -100.5),
        // roadEnd: routePoint(-103.203, -76.141),
        departurePoints: Object.freeze([
            routePoint(16.4, -100.5),
        ]),
        parkingPoints: Object.freeze([
            routePoint(-98.5, -65.5),
            routePoint(-91.8, -52.8),
            routePoint(-94.5, -45.5),
            routePoint(-104.8, -49.6),
        ]),
    }),
});

function playTruckHorn() {
    if (truckHornVolume <= 0) return;
    const windowRef = globalThis.window;
    if (!windowRef) return;
    const AudioContext = windowRef.AudioContext || windowRef.webkitAudioContext;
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
    const peakVolume = Math.max(0.0001, 0.16 * truckHornVolume);
    gain.gain.exponentialRampToValueAtTime(peakVolume, now + 0.05);
    gain.gain.setValueAtTime(peakVolume, now + 0.62);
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

export function setMCCDispatchAudioVolume(value) {
    truckHornVolume = THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
    return truckHornVolume;
}

function disposeObjectResources(root) {
    if (!root) return;
    root.removeFromParent();
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        const objectMaterials = Array.isArray(object.material)
            ? object.material
            : [object.material];
        for (const material of objectMaterials) {
            if (!material) continue;
            materials.add(material);
            for (const value of Object.values(material)) {
                if (value?.isTexture) textures.add(value);
            }
        }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
}

function buildAuthoredRoute(points, spacing = 1.35) {
    const validPoints = points.filter((value) => value?.isVector3).reduce((result, value) => {
        if (!result.at(-1)?.equals(value)) result.push(value);
        return result;
    }, []);
    if (validPoints.length < 2) return null;
    return sampleCurvedVehicleConnector(validPoints, spacing);
}

export class MCCDispatchDirector {
    constructor({
        getEnvironmentRoot,
        getRoadNetwork,
        loader,
        vehicleAssetUrl,
        vehicleNodeName = MCC_DISPATCH_VEHICLE_SOURCE_NAME,
        hud = new MCCProcessHUD(),
        timeScale = 1,
        autoDeparture = false,
        routeProfile = MCC_DISPATCH_ROUTE_PROFILES.farm,
        statusIndicators = null,
        onArrive = null,
        resumeState = null,
    }) {
        this.getEnvironmentRoot = getEnvironmentRoot;
        this.getRoadNetwork = getRoadNetwork;
        this.loader = loader;
        this.vehicleAssetUrl = vehicleAssetUrl;
        this.vehicleNodeName = vehicleNodeName;
        this.hud = hud;
        this.state = 'idle';
        this.vehicle = null;
        this.vehicleLoadPromise = null;
        this.loadGeneration = 0;
        this.routeIndex = 0;
        this.route = [];
        this.routeNodeIds = [];
        this.routeMetadata = null;
        this.speed = 0;
        this.hornTimer = 0;
        this.arrivalTimer = 0;
        this.disposed = false;
        this.loadedFromVehicleAsset = false;
        this.lastDistanceToPlayer = null;
        this.timeScale = timeScale;
        this.autoDeparture = Boolean(autoDeparture);
        this.routeProfile = routeProfile ?? MCC_DISPATCH_ROUTE_PROFILES.farm;
        this.statusIndicators = statusIndicators;
        this.onArrive = onArrive;
        this.resumeState = resumeState;
        this.arrivalNotified = false;
        this.parkingComplete = false;
        this.hud.hide();
    }

    arm() {
        if (this.disposed) return;
        this.loadGeneration += 1;
        disposeObjectResources(this.vehicle);
        this.state = 'waiting-asset';
        this.vehicle = null;
        this.vehicleLoadPromise = null;
        this.routeIndex = 0;
        this.route = [];
        this.routeNodeIds = [];
        this.routeMetadata = null;
        this.speed = 0;
        this.loadedFromVehicleAsset = false;
        this.arrivalNotified = false;
        this.parkingComplete = false;
        this.statusIndicators?.remove('mcc-dispatch-vehicle');
        this.hud.show('NEW OBJECTIVE', 'Preparing the MCC milk tanker for dispatch…');
        return this.loadDispatchVehicle();
    }

    setTimeScale(value) {
        this.timeScale = THREE.MathUtils.clamp(Number(value) || 1, 0.1, 20);
        return this.timeScale;
    }

    async loadDispatchVehicle() {
        if (this.vehicle?.parent) return true;
        if (this.vehicleLoadPromise) return this.vehicleLoadPromise;
        const environment = this.getEnvironmentRoot?.();
        if (!environment || !this.loader?.loadAsync || !this.vehicleAssetUrl) {
            this.state = 'error';
            this.hud.show('DISPATCH UNAVAILABLE', 'The MCC milk tanker could not be prepared.');
            return false;
        }

        const generation = ++this.loadGeneration;
        this.vehicleLoadPromise = this.loader.loadAsync(this.vehicleAssetUrl)
            .then((gltf) => {
                if (this.disposed || generation !== this.loadGeneration) {
                    disposeObjectResources(gltf.scene);
                    return false;
                }
                const vehicle = gltf.scene.getObjectByName(this.vehicleNodeName);
                const activeEnvironment = this.getEnvironmentRoot?.();
                if (!vehicle || !activeEnvironment) {
                    disposeObjectResources(gltf.scene);
                    throw new Error(`vehicle node missing: ${this.vehicleNodeName}`);
                }

                vehicle.removeFromParent();
                vehicle.name = MCC_DISPATCH_VEHICLE_RUNTIME_NAME;
                vehicle.userData.dispatchSourceName = this.vehicleNodeName;
                vehicle.userData.ignoreEditorSelection = true;
                vehicle.traverse((object) => {
                    object.userData.ignoreCollision = true;
                    object.userData.ignoreEditorSelection = true;
                    if (object.isMesh) {
                        object.castShadow = true;
                        object.receiveShadow = true;
                    }
                });
                activeEnvironment.add(vehicle);
                this.vehicle = vehicle;
                this.statusIndicators?.set('mcc-dispatch-vehicle', {
                    anchor: vehicle,
                    visible: true,
                    kind: 'vehicle',
                    title: this.routeProfile.indicatorTitle,
                    lines: [
                        'Vehicle tracked',
                        'Temperature controlled',
                        'Hygiene maintained',
                    ],
                    offsetY: 3.15,
                    maxDistance: 18,
                });
                if (!this.prepareRoadRoute()) {
                    this.state = 'waiting-road';
                    this.hud.show('DISPATCH PREPARING', 'Waiting for the authored road route to become available…');
                    return true;
                }
                this.loadedFromVehicleAsset = true;
                this.state = 'waiting-player';
                this.hud.show(
                    'FOLLOW THE MILK TANKER',
                    `Approach the parked tanker when you are ready to send it to the ${this.routeProfile.destinationLabel}.`,
                );
                this.restoreTravelState();
                return true;
            })
            .catch((error) => {
                if (this.disposed || generation !== this.loadGeneration) return false;
                console.error('[mcc-dispatch] failed to load dispatch vehicle', error);
                this.state = 'error';
                this.hud.show('DISPATCH UNAVAILABLE', 'The MCC milk tanker could not be loaded.');
                return false;
            })
            .finally(() => {
                if (generation === this.loadGeneration) this.vehicleLoadPromise = null;
            });
        return this.vehicleLoadPromise;
    }

    prepareRoadRoute() {
        if (!this.vehicle?.parent) return false;
        const profile = this.routeProfile;
        if (profile.pathPoints?.length) {
            const explicitPoints = buildAuthoredRoute([
                profile.startPoint ?? profile.parked,
                ...profile.pathPoints,
                profile.finalStopPoint,
            ], profile.pathSpacing ?? 1.35);
            if (!explicitPoints) return false;
            this.route = explicitPoints;
            this.routeNodeIds = [];
            this.routeMetadata = {
                curved: true,
                laneOffset: 0,
                bridgeSampleCount: 0,
                maximumElevation: Math.max(...this.route.map((value) => value.y)),
                explicit: true,
                controlPointCount: profile.pathPoints.length + 2,
            };
            this.placeVehicleAtRouteStart();
            return true;
        }
        const roadRoute = buildRoadVehicleRoute(
            this.getRoadNetwork?.(),
            profile.roadStart,
            profile.roadEnd,
        );
        if (!roadRoute?.points?.length) return false;
        const roadY = roadRoute.points[0].y;
        const atRoadHeight = (point) => new THREE.Vector3(point.x, roadY, point.z);
        const departureConnector = sampleCurvedVehicleConnector([
            atRoadHeight(profile.parked),
            ...profile.departurePoints.map(atRoadHeight),
            roadRoute.points[0],
        ]);
        const parkingConnector = sampleCurvedVehicleConnector([
            roadRoute.points.at(-1),
            ...profile.parkingPoints.map(atRoadHeight),
        ]);
        this.route = [
            ...departureConnector,
            ...roadRoute.points.slice(1),
            ...parkingConnector.slice(1),
        ];
        this.routeNodeIds = [...roadRoute.ids];
        this.routeMetadata = roadRoute;
        this.placeVehicleAtRouteStart();
        this.vehicle.userData.temperatureControlled = true;
        this.vehicle.userData.routeLane = 'left';
        return true;
    }

    placeVehicleAtRouteStart() {
        const parked = this.route[0];
        const departureTarget = this.route[1];
        this.vehicle.parent.updateMatrixWorld(true);
        _parkedLocal.copy(parked);
        this.vehicle.parent.worldToLocal(_parkedLocal);
        this.vehicle.position.copy(_parkedLocal);

        const heading = Math.atan2(
            departureTarget.x - parked.x,
            departureTarget.z - parked.z,
        );
        _desiredWorldQuaternion.setFromAxisAngle(_worldUp, heading);
        this.vehicle.parent.getWorldQuaternion(_parentWorldQuaternion).invert();
        this.vehicle.quaternion.copy(
            _parentWorldQuaternion.multiply(_desiredWorldQuaternion),
        );
        this.vehicle.updateMatrixWorld(true);
        // Waypoint zero is now the parking bay, so departure must continue to
        // the next road point rather than driving back through the MCC gate.
        this.routeIndex = 1;
    }

    beginDeparture() {
        if (this.state !== 'waiting-player') return false;
        this.state = 'horn';
        this.hornTimer = 1.25;
        this.speed = 0;
        playTruckHorn();
        this.hud.show(
            'TANKER DEPARTING',
            `The tanker will travel and park at the ${this.routeProfile.destinationLabel} automatically.`,
        );
        return true;
    }

    captureTravelState() {
        if (!this.vehicle?.parent || !['waiting-player', 'horn', 'moving', 'arrived'].includes(this.state)) return null;
        return {
            profile: this.routeProfile.id, state: this.state,
            position: this.vehicle.getWorldPosition(new THREE.Vector3()).toArray(),
            quaternion: this.vehicle.getWorldQuaternion(new THREE.Quaternion()).toArray(),
            route: this.route.map((point) => point.toArray()), routeIndex: this.routeIndex,
            speed: this.speed, hornTimer: this.hornTimer, arrivalTimer: this.arrivalTimer,
            parkingComplete: this.parkingComplete, arrivalNotified: this.arrivalNotified,
            timeScale: this.timeScale,
        };
    }

    restoreTravelState() {
        const saved = this.resumeState;
        if (!saved || saved.profile !== this.routeProfile.id) return;
        this.resumeState = null;
        this.route = saved.route.map((point) => new THREE.Vector3().fromArray(point));
        for (const key of ['state', 'routeIndex', 'speed', 'hornTimer', 'arrivalTimer',
            'parkingComplete', 'arrivalNotified', 'timeScale']) this[key] = saved[key];
        this.vehicle.position.copy(this.vehicle.parent.worldToLocal(new THREE.Vector3().fromArray(saved.position)));
        this.vehicle.quaternion.copy(this.vehicle.parent.getWorldQuaternion(new THREE.Quaternion()).invert()
            .multiply(new THREE.Quaternion().fromArray(saved.quaternion)));
        if (this.state !== 'waiting-player') this.hud.hide();
    }

    getObservationTarget(target = new THREE.Vector3()) {
        if (!this.vehicle?.parent) return null;
        return this.vehicle.getWorldPosition(target);
    }

    getVehicle() {
        return this.vehicle?.parent ? this.vehicle : null;
    }

    update(delta, playerPosition) {
        if (this.disposed || this.state === 'idle') return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        if (this.state === 'waiting-asset') {
            void this.loadDispatchVehicle();
            return;
        }
        if (this.state === 'waiting-road') {
            if (this.prepareRoadRoute()) {
                this.loadedFromVehicleAsset = true;
                this.state = 'waiting-player';
                this.hud.show(
                    'FOLLOW THE INSULATED MILK TANKER',
                    `Approach the parked tanker when you are ready to send it to the ${this.routeProfile.destinationLabel}.`,
                );
                this.restoreTravelState();
            }
            return;
        }
        if (!this.vehicle?.parent) {
            disposeObjectResources(this.vehicle);
            this.state = 'waiting-asset';
            this.vehicle = null;
            this.loadedFromVehicleAsset = false;
            return;
        }

        this.vehicle.getWorldPosition(_world);
        this.lastDistanceToPlayer = _world.distanceTo(playerPosition);
        if (this.state === 'waiting-player') {
            if (this.autoDeparture && this.lastDistanceToPlayer <= VEHICLE_APPROACH_DISTANCE) this.beginDeparture();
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
        if (!this.vehicle || !this.route[this.routeIndex]) return;
        const currentIndex = this.routeIndex;
        const previous = this.route[Math.max(0, currentIndex - 1)];
        const next = this.route[Math.min(this.route.length - 1, currentIndex + 1)];
        const target = currentIndex === this.route.length - 1 ? this.route[currentIndex] : next;
        this.vehicle.getWorldPosition(_world);
        const heading = Math.atan2(target.x - previous.x, target.z - previous.z);
        // Keep steering in quaternion space. Euler Y folds beyond ±90 degrees,
        // so modifying it alone can turn the cab away from the route.
        _desiredWorldQuaternion.setFromAxisAngle(_worldUp, heading);
        this.vehicle.parent.getWorldQuaternion(_parentWorldQuaternion).invert();
        this.vehicle.quaternion.slerp(
            _parentWorldQuaternion.multiply(_desiredWorldQuaternion),
            1 - Math.exp(-responsiveness * delta),
        );
    }

    updateMovement(delta, playerPosition) {
        let target = this.route[this.routeIndex];
        if (!target) {
            this.state = 'arrived';
            this.speed = 0;
            this.parkingComplete = true;
            this.arrivalTimer = 6;
            this.hud.show(
                `TANKER PARKED AT ${this.routeProfile.destinationLabel.toUpperCase()}`,
                'The chilled milk has arrived. Move to the marked receiving area when you are ready to observe unloading.',
            );
            if (!this.arrivalNotified) {
                this.arrivalNotified = true;
                this.onArrive?.();
            }
            return;
        }

        this.vehicle.getWorldPosition(_world);
        const dx = target.x - _world.x;
        const dz = target.z - _world.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 1.1) {
            this.vehicle.position.copy(this.vehicle.parent.worldToLocal(target.clone()));
            this.routeIndex += 1;
            target = this.route[this.routeIndex];
            if (!target) {
                this.updateMovement(delta, playerPosition);
                return;
            }
        }

        this.faceNextRoutePoint(delta);
        this.vehicle.getWorldPosition(_world);
        let targetSpeed = 3;
        // Player proximity is only the departure trigger. Once moving, the
        // tanker owns its route and does not slow down when the player falls
        // behind. It eases only for the final MPP approach or a character
        // physically blocking the lane immediately ahead

        const obstacles = this.vehicleObstacles();
        const forwardSafetyZone = obstacles[obstacles.length - 1];
        const safetyGap = forwardSafetyZone.radius + PLAYER_RADIUS + 0.25;
        const playerBlockingLane =
            (playerPosition.x - forwardSafetyZone.x) ** 2 +
            (playerPosition.z - forwardSafetyZone.z) ** 2 < safetyGap * safetyGap;
        if (playerBlockingLane) targetSpeed = 0;

        
        this.speed = targetSpeed;
        const next = this.route[this.routeIndex];
        const ndx = next.x - _world.x;
        const ndy = next.y - _world.y;
        const ndz = next.z - _world.z;
        const remaining = Math.hypot(ndx, ndz);
        if (remaining > 0.001) {
            const step = Math.min(remaining, this.speed * delta);
            const amount = step / remaining;
            _world.x += ndx / remaining * step;
            _world.y += ndy * amount;
            _world.z += ndz / remaining * step;
            this.vehicle.position.copy(this.vehicle.parent.worldToLocal(_world));
        }
    }

    vehicleObstacles() {
        if (!this.vehicle?.parent) return [];
        this.vehicle.getWorldPosition(_world);
        this.vehicle.getWorldDirection(_forward);
        _forward.y = 0;
        if (_forward.lengthSq() < 1e-6) _forward.set(0, 0, 1);
        else _forward.normalize();
        return [-3.0, 0, 3.0].map((offset, index) => ({
            id: `mcc-dispatch-vehicle-${index}`,
            x: _world.x + _forward.x * offset,
            z: _world.z + _forward.z * offset,
            radius: 1.72,
        }));
    }

    isPlayerNearVehicle(position, padding = 8) {
        if (!this.vehicle?.parent || this.disposed || !position) return false;
        this.vehicle.getWorldPosition(_world);
        const radius = Math.max(0, Number(padding) || 0);
        const dx = position.x - _world.x;
        const dz = position.z - _world.z;
        return dx * dx + dz * dz <= radius * radius;
    }

    resolvePlayerCollision(current, previous) {
        if (!this.vehicle || this.disposed) return false;
        return resolveCircleMovementXZ(current, previous, this.vehicleObstacles(), PLAYER_RADIUS);
    }

    getDebugState() {
        const position = this.vehicle?.parent
            ? this.vehicle.getWorldPosition(new THREE.Vector3()).toArray().map((value) => Number(value.toFixed(3)))
            : null;
        return {
            state: this.state,
            vehicleFound: Boolean(this.vehicle?.parent),
            sourceVehicleName: this.vehicle?.userData.dispatchSourceName ?? null,
            loadedFromVehicleAsset: this.loadedFromVehicleAsset,
            routeIndex: this.routeIndex,
            routePointCount: this.route.length,
            routeNodeIds: [...this.routeNodeIds],
            routeProfile: this.routeProfile.id,
            curvedLaneRoute: Boolean(this.routeMetadata?.curved),
            laneOffset: Number((this.routeMetadata?.laneOffset ?? 0).toFixed(3)),
            bridgeSampleCount: this.routeMetadata?.bridgeSampleCount ?? 0,
            maximumRouteElevation: Number((this.routeMetadata?.maximumElevation ?? 0).toFixed(3)),
            temperatureControlled: Boolean(this.vehicle?.userData.temperatureControlled),
            parkingComplete: this.parkingComplete,
            parkingBay: this.route.at(-1)?.toArray().map((value) => Number(value.toFixed(3))) ?? null,
            speed: Number(this.speed.toFixed(3)),
            distanceToPlayer: this.lastDistanceToPlayer == null ? null : Number(this.lastDistanceToPlayer.toFixed(2)),
            timeScale: this.timeScale,
            position,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.loadGeneration += 1;
        this.statusIndicators?.remove('mcc-dispatch-vehicle');
        this.hud.dispose();
        disposeObjectResources(this.vehicle);
        this.vehicle = null;
        this.vehicleLoadPromise = null;
        this.state = 'idle';
    }
}
