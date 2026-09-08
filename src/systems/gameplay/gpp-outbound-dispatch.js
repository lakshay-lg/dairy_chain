import * as THREE from 'three';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';
import { MCCProcessHUD } from './mcc-process.js';
import {
    buildRoadVehicleRoute,
    sampleCurvedVehicleConnector,
} from './road-vehicle-route.js';

const PLAYER_RADIUS = 0.42;
const VEHICLE_SOURCE_NAME = 'MPP_DELIVERY_TRUCK_01';
const VEHICLE_RUNTIME_NAME = 'GPP_OUTBOUND_DELIVERY_TRUCK_RUNTIME';
const PARKING_BAY = new THREE.Vector3(-101.8, 0.025, -74.3);
const ROAD_START = new THREE.Vector3(-106.1, 0.025, -75.9);
const ROAD_END = new THREE.Vector3(152.8, 0.025, -98.5);
const _world = new THREE.Vector3();
const _forward = new THREE.Vector3();

function disposeObjectResources(root) {
    if (!root) return;
    root.removeFromParent();
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();
    root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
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

export class GPPOutboundDispatchDirector {
    constructor({
        getEnvironmentRoot,
        getRoadNetwork,
        loader,
        vehicleAssetUrl,
        statusIndicators = null,
        hud = new MCCProcessHUD(),
        timeScale = 1,
        autoStart = true,
        onComplete = null,
        resumeState = null,
    }) {
        this.getEnvironmentRoot = getEnvironmentRoot;
        this.getRoadNetwork = getRoadNetwork;
        this.loader = loader;
        this.vehicleAssetUrl = vehicleAssetUrl;
        this.statusIndicators = statusIndicators;
        this.hud = hud;
        this.timeScale = timeScale;
        this.autoStart = Boolean(autoStart);
        this.onComplete = onComplete;
        this.resumeState = resumeState;
        this.state = 'idle';
        this.vehicle = null;
        this.vehicleLoadPromise = null;
        this.loadGeneration = 0;
        this.route = [];
        this.routeIndex = 0;
        this.routeNodeIds = [];
        this.routeMetadata = null;
        this.fadeStartIndex = Infinity;
        this.fadeProgress = 0;
        this.fadeMaterials = [];
        this.speed = 0;
        this.completed = false;
        this.disposed = false;
        this.hud.hide();
    }

    arm() {
        if (this.disposed || this.state !== 'idle') return this.vehicleLoadPromise;
        this.state = 'waiting-asset';
        this.hud.show(
            'GHEE DELIVERY READY',
            'Preparing the temperature-controlled delivery truck at the Ghee Processing Plant.',
        );
        return this.loadVehicle();
    }

    setTimeScale(value) {
        this.timeScale = THREE.MathUtils.clamp(Number(value) || 1, 0.1, 20);
        return this.timeScale;
    }

    async loadVehicle() {
        if (this.vehicle?.parent) return true;
        if (this.vehicleLoadPromise) return this.vehicleLoadPromise;
        const environment = this.getEnvironmentRoot?.();
        if (!environment || !this.loader?.loadAsync || !this.vehicleAssetUrl) {
            this.state = 'error';
            return false;
        }
        const generation = ++this.loadGeneration;
        this.vehicleLoadPromise = this.loader.loadAsync(this.vehicleAssetUrl)
            .then((gltf) => {
                if (this.disposed || generation !== this.loadGeneration) {
                    disposeObjectResources(gltf.scene);
                    return false;
                }
                const source = gltf.scene.getObjectByName(VEHICLE_SOURCE_NAME);
                const activeEnvironment = this.getEnvironmentRoot?.();
                if (!source || !activeEnvironment) {
                    disposeObjectResources(gltf.scene);
                    throw new Error(`vehicle node missing: ${VEHICLE_SOURCE_NAME}`);
                }
                source.removeFromParent();
                source.name = VEHICLE_RUNTIME_NAME;
                source.userData.dispatchSourceName = VEHICLE_SOURCE_NAME;
                source.userData.temperatureControlled = true;
                source.userData.ignoreEditorSelection = true;
                source.traverse((object) => {
                    object.userData.ignoreCollision = true;
                    object.userData.ignoreEditorSelection = true;
                    if (!object.isMesh) return;
                    object.castShadow = true;
                    object.receiveShadow = true;
                    const sourceMaterials = Array.isArray(object.material)
                        ? object.material
                        : [object.material];
                    const materials = sourceMaterials.filter(Boolean).map((material) => {
                        const clone = material.clone();
                        clone.transparent = true;
                        clone.opacity = material.opacity ?? 1;
                        clone.depthWrite = true;
                        this.fadeMaterials.push({ material: clone, opacity: clone.opacity });
                        return clone;
                    });
                    object.material = Array.isArray(object.material) ? materials : materials[0];
                });
                activeEnvironment.add(source);
                this.vehicle = source;
                this.statusIndicators?.set('gpp-outbound-vehicle', {
                    anchor: source,
                    visible: true,
                    kind: 'vehicle',
                    title: 'Fleet vehicle · Ghee plant → Market',
                    lines: [
                        'Vehicle tracked',
                        'Temperature controlled',
                        'Hygiene maintained',
                    ],
                    offsetY: 3.05,
                    maxDistance: 24,
                });
                if (this.prepareRoute()) {
                    if (this.autoStart) this.beginRoute();
                    else this.hud.show(
                        'DELIVERY READY',
                        'Navigate to the marked fleet vehicle location to start the outbound delivery.',
                    );
                }
                else {
                    this.state = 'waiting-road';
                    this.hud.show('DELIVERY PREPARING', 'Waiting for the GCC road route to become available…');
                }
                return true;
            })
            .catch((error) => {
                if (this.disposed || generation !== this.loadGeneration) return false;
                console.error('[gpp-outbound-dispatch] failed to load delivery truck', error);
                this.state = 'error';
                this.hud.show('DELIVERY UNAVAILABLE', 'The Ghee Plant delivery truck could not be loaded.');
                return false;
            })
            .finally(() => {
                if (generation === this.loadGeneration) this.vehicleLoadPromise = null;
            });
        return this.vehicleLoadPromise;
    }

    prepareRoute() {
        if (!this.vehicle?.parent) return false;
        const roadRoute = buildRoadVehicleRoute(
            this.getRoadNetwork?.(),
            ROAD_START,
            ROAD_END,
        );
        if (!roadRoute?.points?.length) return false;
        const y = roadRoute.points[0].y;
        const point = (x, z) => new THREE.Vector3(x, y, z);
        const departure = sampleCurvedVehicleConnector([
            point(PARKING_BAY.x, PARKING_BAY.z),
            point(-101.5, -45.2),
            point(-93.2, -52.5),
            point(-98.5, -66.2),
            roadRoute.points[0],
        ]);
        const exit = sampleCurvedVehicleConnector([
            roadRoute.points.at(-1),
            point(69, -84),
            point(86, -80),
        ]);
        const worldRoute = [
            ...departure,
            ...roadRoute.points.slice(1),
            ...exit.slice(1),
        ];
        // Keep the truck visible for the whole public road, then fade only as
        // it reaches the far exit connector at the opposite end of the map.
        this.fadeStartIndex = Math.max(1, worldRoute.length - 7);
        this.vehicle.parent.updateMatrixWorld(true);
        this.route = worldRoute.map((worldPoint) => this.vehicle.parent.worldToLocal(worldPoint.clone()));
        this.routeNodeIds = [...roadRoute.ids];
        this.routeMetadata = roadRoute;
        this.routeIndex = Math.min(1, this.route.length - 1);
        this.vehicle.position.copy(this.route[0]);
        this.faceNextRoutePoint(1, 100);
        this.vehicle.updateMatrixWorld(true);
        return true;
    }

    beginRoute() {
        if (!this.vehicle?.parent || this.route.length < 2) return false;
        this.state = 'moving';
        this.speed = 0;
        if (this.resumeState) {
            const saved = this.resumeState;
            this.resumeState = null;
            for (const key of ['routeIndex', 'speed', 'fadeProgress', 'timeScale']) this[key] = saved[key];
            this.route = saved.route.map((point) => new THREE.Vector3().fromArray(point));
            this.vehicle.position.fromArray(saved.position);
            this.vehicle.quaternion.fromArray(saved.quaternion);
        }
        this.hud.show(
            'GHEE DELIVERY DEPARTING',
            'The tracked cold-chain vehicle is following the GCC road toward the market.',
        );
        return true;
    }

    captureTravelState() {
        if (!this.vehicle?.parent || this.state !== 'moving') return null;
        return {
            position: this.vehicle.position.toArray(), quaternion: this.vehicle.quaternion.toArray(),
            route: this.route.map((point) => point.toArray()), routeIndex: this.routeIndex,
            speed: this.speed, fadeProgress: this.fadeProgress, timeScale: this.timeScale,
        };
    }

    faceNextRoutePoint(delta, responsiveness = 4.6) {
        const target = this.route[this.routeIndex];
        if (!target || !this.vehicle) return;
        const heading = Math.atan2(
            target.x - this.vehicle.position.x,
            target.z - this.vehicle.position.z,
        );
        const difference = Math.atan2(
            Math.sin(heading - this.vehicle.rotation.y),
            Math.cos(heading - this.vehicle.rotation.y),
        );
        this.vehicle.rotation.y += difference * (1 - Math.exp(-responsiveness * delta));
    }

    update(delta) {
        if (this.disposed || ['idle', 'complete', 'error'].includes(this.state)) return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        if (this.state === 'waiting-asset') {
            void this.loadVehicle();
            return;
        }
        if (this.state === 'waiting-road') {
            if (this.prepareRoute()) {
                if (this.autoStart) this.beginRoute();
                else this.hud.show(
                    'DELIVERY READY',
                    'Navigate to the marked fleet vehicle location to start the outbound delivery.',
                );
            }
            return;
        }
        if (!this.vehicle?.parent) {
            this.state = 'error';
            return;
        }

        let target = this.route[this.routeIndex];
        if (!target) {
            this.completeRoute();
            return;
        }
        const dx = target.x - this.vehicle.position.x;
        const dz = target.z - this.vehicle.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.8) {
            this.routeIndex += 1;
            target = this.route[this.routeIndex];
            if (!target) {
                this.completeRoute();
                return;
            }
        }
        this.faceNextRoutePoint(dt);
        const targetSpeed = this.routeIndex < 8 ? 4.6 : 7.4;
        this.speed += (targetSpeed - this.speed) * (1 - Math.exp(-1.45 * dt));
        const ndx = target.x - this.vehicle.position.x;
        const ndy = target.y - this.vehicle.position.y;
        const ndz = target.z - this.vehicle.position.z;
        const remaining = Math.hypot(ndx, ndz);
        if (remaining > 0.001) {
            const step = Math.min(remaining, this.speed * dt);
            this.vehicle.position.x += ndx / remaining * step;
            this.vehicle.position.y += ndy * (step / remaining);
            this.vehicle.position.z += ndz / remaining * step;
        }
        if (this.routeIndex >= this.fadeStartIndex) {
            this.fadeProgress = Math.min(1, this.fadeProgress + dt / 2.1);
            for (const { material, opacity } of this.fadeMaterials) {
                material.opacity = opacity * (1 - this.fadeProgress);
                material.depthWrite = this.fadeProgress < 0.3;
            }
            // Route completion owns removal. Fading must never stop the truck
            // halfway down the final road segment.
        }
    }

    completeRoute() {
        if (this.completed) return;
        this.completed = true;
        this.state = 'complete';
        this.speed = 0;
        if (this.vehicle) this.vehicle.visible = false;
        this.statusIndicators?.remove('gpp-outbound-vehicle');
        this.hud.show(
            'GHEE DELIVERY COMPLETE',
            'The cold-chain vehicle has left the GCC map for final distribution.',
        );
        this.onComplete?.();
    }

    vehicleObstacles() {
        if (!this.vehicle?.parent || !this.vehicle.visible || this.completed) return [];
        this.vehicle.getWorldPosition(_world);
        this.vehicle.getWorldDirection(_forward).setY(0);
        if (_forward.lengthSq() < 1e-6) _forward.set(0, 0, 1);
        else _forward.normalize();
        return [-2.7, 0, 2.7].map((offset, index) => ({
            id: `gpp-outbound-vehicle-${index}`,
            x: _world.x + _forward.x * offset,
            z: _world.z + _forward.z * offset,
            radius: 1.65,
        }));
    }

    isPlayerNearVehicle(position, padding = 8) {
        if (!this.vehicle?.parent || !this.vehicle.visible || !position) return false;
        this.vehicle.getWorldPosition(_world);
        const radius = Math.max(0, Number(padding) || 0);
        return (position.x - _world.x) ** 2 + (position.z - _world.z) ** 2 <= radius ** 2;
    }

    getVehicle() {
        return this.vehicle?.parent && this.vehicle.visible && !this.completed ? this.vehicle : null;
    }

    getObservationTarget() {
        return this.getVehicle();
    }

    resolvePlayerCollision(current, previous) {
        return resolveCircleMovementXZ(current, previous, this.vehicleObstacles(), PLAYER_RADIUS);
    }

    getDebugState() {
        return {
            state: this.state,
            vehicleFound: Boolean(this.vehicle?.parent),
            sourceVehicleName: this.vehicle?.userData.dispatchSourceName ?? null,
            temperatureControlled: Boolean(this.vehicle?.userData.temperatureControlled),
            routeIndex: this.routeIndex,
            routePointCount: this.route.length,
            routeNodeIds: [...this.routeNodeIds],
            curvedLaneRoute: Boolean(this.routeMetadata?.curved),
            laneOffset: Number((this.routeMetadata?.laneOffset ?? 0).toFixed(3)),
            fadeProgress: Number(this.fadeProgress.toFixed(3)),
            completed: this.completed,
            speed: Number(this.speed.toFixed(3)),
            position: this.vehicle?.parent
                ? this.vehicle.getWorldPosition(new THREE.Vector3()).toArray()
                    .map((value) => Number(value.toFixed(3)))
                : null,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.loadGeneration += 1;
        this.statusIndicators?.remove('gpp-outbound-vehicle');
        this.hud.dispose();
        disposeObjectResources(this.vehicle);
        this.vehicle = null;
        this.vehicleLoadPromise = null;
        this.state = 'idle';
    }
}
