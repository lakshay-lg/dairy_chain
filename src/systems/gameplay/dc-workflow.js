import * as THREE from 'three';
import { registerNavigationPoints, registerNavigationSequence, navigationHeading } from './npc-navigation.js';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';
import { RiggedCharacter } from '../../characters/rigged-character.js';
import { buildRoadVehicleRoute } from './road-vehicle-route.js';
import { ActionAreaMarker } from './action-area-marker.js';

const PLAYER_RADIUS = 0.42;
const INTERIOR_FLOOR_Y = 1.22;
const EXTERIOR_START_DISTANCE = 28;
// Every stop along the home-delivery leg — road stops, gates, and the
// courier's wait spot — shares this single flat height. There is no
// per-point Y anywhere below: each location is authored as [x, z] only and
// this is the only height value the whole leg ever references. Ground-
// sampling (and, before that, a differing authored Y per gate) made the
// courier visibly rise/climb mid-walk on the approach to gates that sit even
// slightly above the street, which read as him floating or climbing up out
// of nowhere. A single shared, never-varying Y removes that entirely.
const CITY_DELIVERY_GROUND_Y = 0.1;
// Fixed spot the city delivery boy stands at while waiting to depart, in
// world space — converted via this.group.worldToLocal() at use time, same
// as every other _WORLD-suffixed list in this file (this.group sits at the
// gate's own position/rotation, not at the map origin, so a raw world
// coordinate can't be used as a local one directly).
const DELIVERY_BOY_WAIT_WORLD = new THREE.Vector3(-215.3, CITY_DELIVERY_GROUND_Y, -173.8);
// Five hand-authored road-stop / gate [x, z] pairs for the random
// home-delivery stop. Index N's gate is the destination that belongs to
// index N's road stop. Y is intentionally not part of this data — see
// CITY_DELIVERY_GROUND_Y above.
const CITY_DELIVERY_ROAD_STOPS_XZ = Object.freeze([
    Object.freeze([-141.9, -246.9]),
    Object.freeze([-124.7, -274.9]),
    Object.freeze([-115.3, -291.2]),
    Object.freeze([-98.4, -281.8]),
    Object.freeze([-88.2, -254.9]),
]);
const CITY_DELIVERY_GATE_STOPS_XZ = Object.freeze([
    Object.freeze([-154.3, -253.8]),
    Object.freeze([-135.5, -283.0]),
    Object.freeze([-117.9, -308.0]),
    Object.freeze([-88.5, -298.5]),
    Object.freeze([-77.6, -248.0]),
]);
const CITY_DELIVERY_ROAD_STOPS_WORLD = Object.freeze(
    CITY_DELIVERY_ROAD_STOPS_XZ.map(([x, z]) => new THREE.Vector3(x, CITY_DELIVERY_GROUND_Y, z)),
);
const CITY_DELIVERY_GATE_STOPS_WORLD = Object.freeze(
    CITY_DELIVERY_GATE_STOPS_XZ.map(([x, z]) => new THREE.Vector3(x, CITY_DELIVERY_GROUND_Y, z)),
);
const CITY_DELIVERY_INSTRUCTION_SETS = Object.freeze([
    Object.freeze({ lines: Object.freeze(['Leave at the door', 'Ring the bell']), ringBell: true, handToCustomer: false }),
    Object.freeze({ lines: Object.freeze(['Leave at the door', "Don't ring the bell"]), ringBell: false, handToCustomer: false }),
    Object.freeze({ lines: Object.freeze(['Ring the bell', 'Hand the package to the customer']), ringBell: true, handToCustomer: true }),
]);
const DC_UNLOAD_TRIGGER_WORLD = new THREE.Vector3(-236.6, 1.2, -149.5);
// Hand-authored crate-relay path for the outer unloading workers, in world
// space. Point 0 is the storage-side start/disappear point; point 4 is the
// pickup point beside the parked reefer. Converted to the facility's local
// frame once its ground-truth transform is known (installAtGate()).
const DC_CRATE_WORKER_PATH_WORLD = Object.freeze([
    new THREE.Vector3(-245.8, 0.03, -146.9),
    new THREE.Vector3(-243.4, 0.03, -146.5),
    new THREE.Vector3(-242.7, 0.03, -144.2),
    new THREE.Vector3(-241.3, 0.03, -139.5),
    new THREE.Vector3(-241.4, 0.03, -138.1),
]);
// 3 workers x 2 crates = the 6-crate load, matching the GPP cold-storage
// crate crews this was modelled after.
const DC_CRATE_WORKER_COUNT = 3;
const DC_CRATE_WORKER_LANE_OFFSET = 0.35;
const EXTERIOR_RETURN_ANCHOR = 'COLD_STORAGE_EXTERIOR_RETURN_MAIN';
const BACKPACK_POSITION = Object.freeze([0, 0.78, -0.34]);
const BACKPACK_ROTATION = Object.freeze([0, Math.PI, 0]);
const STORAGE_BOX_SCALE = Object.freeze([0.93, 0.92, 0.94]);
const INTERIOR_STORAGE_BOX_TEMPLATE = 'DC_INVENTORY_CRATE_01';
const REFRIGERATED_TRUCK_TEMPLATE = 'COLD_REEFER_TRUCK_01_RUNTIME_ROOT';
const INTERIOR_COLLIDER_NAMES = Object.freeze([
    'COLLIDER_DC_LOGISTICS_DESK_BACK',
    'COLLIDER_DC_LOGISTICS_DESK_RETURN',
    'COLLIDER_DC_RACK_ROW_01',
    'COLLIDER_DC_RACK_ROW_02',
    'COLLIDER_DC_RACK_ROW_03',
    'COLLIDER_DC_RACK_ROW_04',
    'COLLIDER_DC_RACK_ROW_05',
    'COLLIDER_DC_RACK_ROW_06',
]);
const _world = new THREE.Vector3();
const _local = new THREE.Vector3();
const _target = new THREE.Vector3();
const _start = new THREE.Vector3();
const _end = new THREE.Vector3();
const _parentQuaternion = new THREE.Quaternion();
const _worldQuaternion = new THREE.Quaternion();

const point = (x, z, y = INTERIOR_FLOOR_Y) => new THREE.Vector3(x, y, z);
const exteriorPoint = (x, z, y = 0) => new THREE.Vector3(x, y, z);
const clamp01 = (value) => Math.max(0, Math.min(1, value));
const smooth = (value) => {
    const t = clamp01(value);
    return t * t * (3 - 2 * t);
};

const INTERIOR = Object.freeze({
    gate: point(8, 6.25),
    receptionApproach: point(10.65, -3.75),
    operator1: point(11.15, -6.35),
    operator2: point(9.45, -6.35),
    scanner: new THREE.Vector3(11.15, 2.16, -4.78),
    deskCrate: new THREE.Vector3(9.6, 2.4, -4.72),
    bagPacking: new THREE.Vector3(12.15, 2.12, -4.72),
    coldGateOutside: point(1.85, -2.75),
    coldGateInside: point(0.15, -2.75),
    // These are genuine empty bays in the authored cold-room rack grid. Each
    // placement copies the exact centre/scale convention used by the blue
    // inventory boxes already present in the room. Approaches stay in aisles.
    rackSlots: Object.freeze([
        Object.freeze({
            id: 'R02_M02_L01',
            approach: point(-9.35, -6.1),
            placement: new THREE.Vector3(-10.7, 1.84, -6.1),
        }),
        Object.freeze({
            id: 'R03_M03_L01',
            approach: point(-8.35, -9.2),
            placement: new THREE.Vector3(-7, 1.84, -9.2),
        }),
        Object.freeze({
            id: 'R06_M01_L01',
            approach: point(0.05, -3),
            placement: new THREE.Vector3(-1.1, 1.84, -3),
        }),
        Object.freeze({
            id: 'R01_M01_L02',
            approach: point(-13, -3),
            placement: new THREE.Vector3(-11.8, 3.14, -3),
        }),
    ]),
    deskProductPositions: Object.freeze([
        new THREE.Vector3(10.05, 2.17, -4.68),
        new THREE.Vector3(10.42, 2.17, -4.68),
        new THREE.Vector3(10.78, 2.17, -4.68),
        new THREE.Vector3(11.13, 2.17, -4.68),
        new THREE.Vector3(11.48, 2.17, -4.68),
    ]),
});

const PROP_NAMES = Object.freeze({
    truck: 'DC_PROP_FLATBED_TRUCK__ROOT',
    crate: 'DC_PROP_FILLED_CRATE__ROOT',
    bag: 'DC_PROP_DELIVERY_BAG__ROOT',
    phone: 'DC_PROP_QR_PHONE__ROOT',
    scanner: 'DC_PROP_QR_SCANNER__ROOT',
    products: Object.freeze([
        'DC_PROP_MILK_CARTON__ROOT',
        'DC_PROP_YOGURT_CUP__ROOT',
        'DC_PROP_BUTTER_PACK__ROOT',
        'DC_PROP_CHEESE_PACK__ROOT',
        'DC_PROP_LASSI_BOTTLE__ROOT',
    ]),
});

function setRuntimeFlags(root) {
    root.traverse((object) => {
        object.userData.ignoreCollision = true;
        object.userData.ignoreEditorSelection = true;
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
    });
}

function disposeObject(root) {
    if (!root) return;
    const geometries = new Set();
    const materials = new Set();
    root.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        const objectMaterials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of objectMaterials) if (material) materials.add(material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
}

function cloneProp(source, name, cloneName) {
    const template = source.getObjectByName(name);
    if (!template) throw new Error(`[dc-workflow] prop asset is missing ${name}`);
    const clone = template.clone(true);
    clone.name = cloneName;
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.set(1, 1, 1);
    clone.visible = true;
    setRuntimeFlags(clone);
    return clone;
}

function dampAngle(current, target, lambda, delta) {
    const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + difference * (1 - Math.exp(-lambda * delta));
}

function pointInsideExpandedBoxXZ(position, box, radius) {
    return position.x >= box.minX - radius && position.x <= box.maxX + radius &&
        position.z >= box.minZ - radius && position.z <= box.maxZ + radius;
}

function expandedBoxPenetrationXZ(position, box, radius) {
    const minX = box.minX - radius;
    const maxX = box.maxX + radius;
    const minZ = box.minZ - radius;
    const maxZ = box.maxZ + radius;
    return Math.min(
        position.x - minX,
        maxX - position.x,
        position.z - minZ,
        maxZ - position.z,
    );
}

function segmentIntersectsExpandedBoxXZ(start, end, box, radius) {
    const minX = box.minX - radius;
    const maxX = box.maxX + radius;
    const minZ = box.minZ - radius;
    const maxZ = box.maxZ + radius;
    const startInside = pointInsideExpandedBoxXZ(start, box, radius);
    const endInside = pointInsideExpandedBoxXZ(end, box, radius);
    // Allow an actor authored just inside an expanded safety margin to escape
    // over several normal-sized frames. The previous all-or-nothing check only
    // worked when an accelerated test jumped outside the margin in one frame,
    // leaving Operator 2 permanently seated during real-time play.
    if (startInside) {
        if (!endInside) return false;
        return expandedBoxPenetrationXZ(end, box, radius) >=
            expandedBoxPenetrationXZ(start, box, radius) - 1e-6;
    }
    if (endInside) return true;

    const dx = end.x - start.x;
    const dz = end.z - start.z;
    let near = 0;
    let far = 1;
    const slab = (origin, direction, min, max) => {
        if (Math.abs(direction) < 1e-8) return origin >= min && origin <= max;
        let a = (min - origin) / direction;
        let b = (max - origin) / direction;
        if (a > b) [a, b] = [b, a];
        near = Math.max(near, a);
        far = Math.min(far, b);
        return near <= far;
    };
    return slab(start.x, dx, minX, maxX) && slab(start.z, dz, minZ, maxZ) &&
        far >= 0 && near <= 1;
}

function cylinderBetween(start, end, radius, material, radialSegments = 8) {
    const direction = end.clone().sub(start);
    const length = direction.length();
    const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, length, radialSegments),
        material,
    );
    mesh.position.copy(start).add(end).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    return mesh;
}

function createDeliveryBike() {
    const bike = new THREE.Group();
    bike.name = 'DC_RUNTIME_DELIVERY_BIKE';
    const dark = new THREE.MeshStandardMaterial({ color: 0x17252b, roughness: 0.72, metalness: 0.35 });
    const frame = new THREE.MeshStandardMaterial({ color: 0x1ca6a8, roughness: 0.5, metalness: 0.42 });
    const accent = new THREE.MeshStandardMaterial({ color: 0xf0a52f, roughness: 0.58, metalness: 0.18 });
    const wheelGroups = [];
    for (const z of [-0.78, 0.78]) {
        const wheelGroup = new THREE.Group();
        wheelGroup.position.set(0, 0.38, z);
        wheelGroup.rotation.y = Math.PI / 2;
        const tyre = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.055, 6, 18), dark);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 8), accent);
        hub.rotation.x = Math.PI / 2;
        wheelGroup.add(tyre, hub);
        bike.add(wheelGroup);
        wheelGroups.push(wheelGroup);
    }
    const frameSegments = [
        [[0, 0.42, -0.72], [0, 0.82, -0.08]],
        [[0, 0.82, -0.08], [0, 0.42, 0.7]],
        [[0, 0.42, -0.72], [0, 0.42, 0.7]],
        [[0, 0.82, -0.08], [0, 1.02, 0.62]],
    ];
    for (const [a, b] of frameSegments) {
        bike.add(cylinderBetween(new THREE.Vector3(...a), new THREE.Vector3(...b), 0.045, frame));
    }
    const handlebar = cylinderBetween(
        new THREE.Vector3(-0.32, 1.03, 0.65),
        new THREE.Vector3(0.32, 1.03, 0.65),
        0.035,
        dark,
    );
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.28), dark);
    seat.position.set(0, 0.89, -0.15);
    const battery = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.42), accent);
    battery.position.set(0, 0.62, 0.06);
    bike.add(handlebar, seat, battery);
    bike.userData.wheelGroups = wheelGroups;
    setRuntimeFlags(bike);
    return bike;
}

export class DCWorkflowHUD {
    constructor() {
        this.element = document.createElement('div');
        this.element.id = 'dc-workflow-hud';
        this.element.style.cssText = [
            'position:fixed', 'left:50%', 'top:max(18px, env(safe-area-inset-top))',
            'transform:translateX(-50%)', 'z-index:120', 'min-width:min(420px, calc(100vw - 32px))',
            'max-width:min(640px, calc(100vw - 32px))', 'padding:12px 18px',
            'border:1px solid rgba(83,210,205,.5)', 'border-radius:12px',
            'background:linear-gradient(135deg,rgba(9,27,34,.93),rgba(18,55,58,.9))',
            'box-shadow:0 10px 30px rgba(0,0,0,.32)', 'backdrop-filter:blur(8px)',
            'font-family:Inter,system-ui,sans-serif', 'color:#f7fffd', 'pointer-events:none',
            'opacity:0', 'transition:opacity .22s ease',
        ].join(';');
        this.element.innerHTML = '<div data-title style="font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#7de1da"></div><div data-detail style="font-size:13px;line-height:1.35;margin-top:3px;color:#e2f2ee"></div>';
        document.body.appendChild(this.element);
        this.title = this.element.querySelector('[data-title]');
        this.detail = this.element.querySelector('[data-detail]');
    }

    show(title, detail = '') {
        this.title.textContent = title;
        this.detail.textContent = detail;
        this.detail.style.display = detail ? 'block' : 'none';
        this.element.style.opacity = '1';
    }

    hide() {
        this.element.style.opacity = '0';
    }

    dispose() {
        this.element.remove();
    }
}

class DCActor {
    constructor(director, id, {
        profile = 'worker',
        position = new THREE.Vector3(),
        radius = 0.38,
        palette = {},
    } = {}) {
        this.director = director;
        this.id = id;
        this.radius = radius;
        this.character = this.director.characterFactory({
            name: `DC_RUNTIME_${id}`,
            profile,
            palette,
            features: true,
        });
        this.root = this.character.group;
        this.root.position.copy(position);
        this.director.group.add(this.root);
        this.active = true;
        this.moving = false;
        this.carrying = false;
        this.action = 'Idle';
        this.animation = null;
        this.blocked = false;
        this.riding = false;
        this.vehicle = null;
        this.vehicleWheels = [];
    }

    setActive(active) {
        this.active = Boolean(active);
        this.root.visible = this.active;
    }

    reset(position, rotationY = 0) {
        this.root.position.copy(position);
        this.root.rotation.set(0, rotationY, 0);
        this.moving = false;
        this.carrying = false;
        this.action = 'Idle';
        this.blocked = false;
        this.riding = false;
        this.setActive(true);
    }

    setVehicle(vehicle) {
        this.vehicle = vehicle;
        this.vehicleWheels = vehicle?.userData.wheelGroups ?? [];
        if (vehicle) this.root.add(vehicle);
    }

    faceTowards(target, delta) {
        const heading = navigationHeading(target, this.navigationHeading ?? Math.atan2(
            target.x - this.root.position.x,
            target.z - this.root.position.z,
        ));
        this.root.rotation.y = dampAngle(this.root.rotation.y, heading, 8, delta);
        return Math.abs(Math.atan2(
            Math.sin(heading - this.root.rotation.y),
            Math.cos(heading - this.root.rotation.y),
        ));
    }

    faceInstant(target) {
        this.root.rotation.y = Math.atan2(
            target.x - this.root.position.x,
            target.z - this.root.position.z,
        );
    }

    moveTowards(target, speed, delta) {
        const dx = target.x - this.root.position.x;
        const dz = target.z - this.root.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance <= 0.08) {
            this.root.position.set(target.x, target.y, target.z);
            this.moving = false;
            this.blocked = false;
            return true;
        }
        this.faceTowards(target, delta);
        const step = Math.min(distance, speed * delta);
        const amount = step / distance;
        _target.set(
            this.root.position.x + dx / distance * step,
            this.root.position.y + (target.y - this.root.position.y) * amount,
            this.root.position.z + dz / distance * step,
        );
        if (!this.director.canActorMove(this, _target)) {
            this.moving = false;
            this.blocked = true;
            return false;
        }
        this.root.position.copy(_target);
        for (const wheel of this.vehicleWheels) wheel.rotation.z -= step / 0.36;
        this.moving = true;
        this.blocked = false;
        return distance <= step + 0.08;
    }

    update(delta) {
        if (!this.active) return;
        const desired = this.riding
            ? 'Sit'
            : (this.moving
                ? (this.carrying ? 'CarryWalk' : 'Walk')
                : (this.carrying && this.action === 'Idle' ? 'CarryIdle' : this.action));
        if (desired !== this.animation) {
            this.animation = desired;
            this.character.setAnimation(desired);
        }
        this.character.update(delta);
    }

    blocker() {
        this.root.getWorldPosition(_world);
        return {
            id: `dc-${this.id}`,
            x: _world.x,
            z: _world.z,
            radius: this.radius,
            enabled: this.active && this.root.visible,
        };
    }

    dispose() {
        disposeObject(this.vehicle);
        this.vehicle = null;
        this.vehicleWheels = [];
        this.character.dispose();
    }
}

class DCSequence {
    constructor(director, actor, stages, onComplete = null) {
        this.director = director;
        this.actor = actor;
        this.stages = stages;
        registerNavigationSequence(this);
        this.onComplete = onComplete;
        this.index = -1;
        this.stage = null;
        this.stageData = {};
        this.elapsed = 0;
        this.complete = false;
        this.advance();
    }

    advance() {
        this.stage?.onEnd?.(this.director, this.actor, this.stageData);
        this.index += 1;
        this.elapsed = 0;
        this.stageData = { waypoint: 0 };
        this.stage = this.stages[this.index] ?? null;
        if (!this.stage) {
            this.complete = true;
            this.actor.moving = false;
            this.actor.action = 'Idle';
            this.onComplete?.();
            return;
        }
        this.actor.moving = false;
        this.actor.carrying = Boolean(this.stage.carrying);
        this.actor.action = this.stage.pose ?? (this.actor.carrying ? 'CarryIdle' : 'Idle');
        this.stage.onStart?.(this.director, this.actor, this.stageData);
        if (this.stage.label) this.director.setStatus(this.stage.label, this.stage.detail ?? '');
    }

    update(delta) {
        if (this.complete || !this.stage) return;
        const stage = this.stage;
        if (stage.faceTarget && this.actor.faceTowards(stage.faceTarget, delta) > 0.05) return;

        if (stage.kind === 'condition') {
            stage.onUpdate?.(this.director, this.actor, 0.5, this.stageData);
            if (stage.test(this.director, this.actor)) this.advance();
            return;
        }
        if (stage.kind === 'move') {
            const target = stage.path[this.stageData.waypoint];
            if (!target) {
                this.advance();
                return;
            }
            const reached = this.actor.moveTowards(
                target,
                (stage.speed ?? 1.2) * this.director.movementSpeedMultiplier,
                delta,
            );
            stage.onUpdate?.(this.director, this.actor, 0, this.stageData);
            if (reached) {
                this.stageData.waypoint += 1;
                if (this.stageData.waypoint >= stage.path.length) this.advance();
            }
            return;
        }

        this.actor.moving = false;
        this.elapsed += delta;
        const duration = Math.max(0.001, stage.duration ?? 0.001);
        const progress = clamp01(this.elapsed / duration);
        stage.onUpdate?.(this.director, this.actor, progress, this.stageData);
        if (progress >= 1) this.advance();
    }
}

class DCBaseDirector {
    constructor({
        root,
        loader,
        propAssetUrl,
        hud = new DCWorkflowHUD(),
        timeScale = 1,
        movementSpeedMultiplier = 1.8,
        groupName,
        characterFactory = (options) => new RiggedCharacter(options),
    }) {
        this.root = root;
        this.loader = loader;
        if (groupName?.includes('INTERIOR')) registerNavigationPoints(this, INTERIOR);
        this.propAssetUrl = propAssetUrl;
        this.hud = hud;
        this.timeScale = timeScale;
        this.movementSpeedMultiplier = movementSpeedMultiplier;
        this.characterFactory = characterFactory;
        this.group = new THREE.Group();
        this.group.name = groupName;
        this.group.userData.ignoreEditorSelection = true;
        this.root.add(this.group);
        this.source = null;
        this.actors = new Map();
        this.props = {};
        this.sequences = new Set();
        this.staticObstacles = [];
        this.localPlayer = new THREE.Vector3(1000, 1000, 1000);
        this.ready = false;
        this.disposed = false;
        this.status = { title: 'DISTRIBUTION CENTER', detail: 'Preparing logistics workflow…' };
    }

    setStatus(title, detail = '') {
        this.status = { title, detail };
        this.hud.show(title, detail);
    }

    setTimeScale(value) {
        this.timeScale = THREE.MathUtils.clamp(Number(value) || 1, 0.1, 20);
        return this.timeScale;
    }

    createActor(id, options) {
        const actor = new DCActor(this, id, options);
        this.actors.set(id, actor);
        return actor;
    }

    addProp(id, template, position = new THREE.Vector3()) {
        const prop = cloneProp(this.source, template, `DC_RUNTIME_${id}`);
        prop.position.copy(position);
        this.group.add(prop);
        this.props[id] = prop;
        return prop;
    }

    attachToActor(actor, prop, position, rotation = null) {
        actor.root.add(prop);
        prop.position.copy(position);
        prop.rotation.set(0, 0, 0);
        if (rotation) prop.rotation.set(rotation.x, rotation.y, rotation.z);
        prop.visible = true;
    }

    attachBackpack(actor, prop) {
        this.attachToActor(
            actor,
            prop,
            new THREE.Vector3(...BACKPACK_POSITION),
            new THREE.Euler(...BACKPACK_ROTATION),
        );
        actor.carrying = true;
    }

    detachToGroup(prop, position, rotation = null) {
        this.group.attach(prop);
        prop.position.copy(position);
        prop.rotation.set(0, 0, 0);
        if (rotation) prop.rotation.set(rotation.x, rotation.y, rotation.z);
        prop.visible = true;
    }

    setStaticObstaclesFromNames(names) {
        this.staticObstacles = [];
        this.root.updateMatrixWorld(true);
        this.group.updateMatrixWorld(true);
        for (const name of names) {
            const object = this.root.getObjectByName(name);
            if (!object) continue;
            const worldBox = new THREE.Box3().setFromObject(object);
            if (worldBox.isEmpty()) continue;
            const localBox = new THREE.Box3();
            for (const x of [worldBox.min.x, worldBox.max.x]) {
                for (const y of [worldBox.min.y, worldBox.max.y]) {
                    for (const z of [worldBox.min.z, worldBox.max.z]) {
                        localBox.expandByPoint(this.group.worldToLocal(new THREE.Vector3(x, y, z)));
                    }
                }
            }
            this.staticObstacles.push({
                id: name,
                minX: localBox.min.x,
                maxX: localBox.max.x,
                minZ: localBox.min.z,
                maxZ: localBox.max.z,
            });
        }
    }

    canActorMove(actor, target) {
        return !this.staticObstacles.some((obstacle) =>
            segmentIntersectsExpandedBoxXZ(actor.root.position, target, obstacle, actor.radius));
    }

    updateSequences(delta) {
        for (const sequence of [...this.sequences]) {
            sequence.update(delta);
            if (sequence.complete) this.sequences.delete(sequence);
        }
    }

    updateActors(delta) {
        for (const actor of this.actors.values()) actor.update(delta);
    }

    updatePlayerLocal(playerPosition) {
        _local.copy(playerPosition);
        this.group.worldToLocal(_local);
        this.localPlayer.copy(_local);
    }

    getDynamicObstacles() {
        // NPCs pass freely through the player — only props/vehicles (added
        // by subclasses) still block it.
        return [];
    }

    hasDynamicObstacleNear() {
        return false;
    }

    resolvePlayerCollision(current, previous) {
        if (!this.ready || this.disposed) return false;
        return resolveCircleMovementXZ(current, previous, this.getDynamicObstacles(), PLAYER_RADIUS);
    }

    actorDebug() {
        return Object.fromEntries([...this.actors].map(([id, actor]) => [id, {
            active: actor.active && actor.root.visible,
            position: actor.root.position.toArray().map((value) => Number(value.toFixed(3))),
            animation: actor.animation,
            moving: actor.moving,
            carrying: actor.carrying,
            blocked: actor.blocked,
            riding: actor.riding,
        }]));
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.sequences.clear();
        for (const actor of this.actors.values()) actor.dispose();
        this.actors.clear();
        this.hud.dispose();
        this.group.removeFromParent();
        disposeObject(this.source);
        this.source = null;
        this.props = {};
    }
}

export class DCInteriorWorkflowDirector extends DCBaseDirector {
    constructor({
        autoStart = false,
        onReceivingComplete = null,
        onOrderComplete = null,
        statusIndicators = null,
        ...options
    }) {
        super({ ...options, groupName: 'DC_INTERIOR_WORKFLOW_RUNTIME' });
        this.statusIndicators = statusIndicators;
        this.autoStart = autoStart;
        this.onReceivingComplete = onReceivingComplete;
        this.onOrderComplete = onOrderComplete;
        this.completedWorkerTrips = 0;
        this.completedWorkerIds = new Set();
        this.completedDeliveryCycles = 0;
        this.operatorCrateReady = false;
        this.deliveryActive = false;
        this.deliveryCooldown = 0;
        this.productStates = [];
        this.storageBoxTemplate = null;
        this.receivingStarted = false;
        this.receivingNotified = false;
        this.orderStarted = false;
        this.orderNotified = false;
        this.focusState = null;
    }

    setFocus(state) {
        this.focusState = state;
    }

    resolveFocusTarget(target = new THREE.Vector3()) {
        if (!this.ready || !this.focusState) return null;
        const actor = this.actors.get(this.focusState);
        if (!actor) return null;
        actor.root.getWorldPosition(target);
        return target;
    }

    async init() {
        try {
            const gltf = await this.loader.loadAsync(this.propAssetUrl);
            if (this.disposed) return false;
            this.source = gltf.scene;
            this.buildRuntime();
            await Promise.all([...this.actors.values()].map((actor) => actor.character.whenReady()));
            if (this.disposed) return false;
            this.ready = true;
            this.setStatus('DC RECEIVING READY', 'Observe the receiving lane to begin placing the six incoming crates into cold storage.');
            if (this.autoStart) this.startReceiving();
            this.installColdStorageHygieneSign();
            return true;
        } catch (error) {
            console.error('[dc-workflow] failed to initialize interior workflow', error);
            this.setStatus('DISTRIBUTION CENTER', 'The logistics team or workflow props could not be loaded.');
            return false;
        }
    }

    buildRuntime() {
        this.setStaticObstaclesFromNames(INTERIOR_COLLIDER_NAMES);
        for (let index = 0; index < 4; index += 1) {
            this.createActor(`worker${index + 1}`, {
                profile: 'worker',
                position: INTERIOR.gate.clone().add(new THREE.Vector3((index - 1.5) * 0.42, 0, 0.45)),
                palette: { accent: index % 2 ? 0xf0aa35 : 0x35b8c8 },
            });
            this.addInteriorStorageBox(`workerCrate${index + 1}`);
        }

        const operator1 = this.createActor('operator1Female', {
            profile: 'supervisor',
            position: INTERIOR.operator1,
            palette: { topSecondary: 0x236a76, accent: 0xe8a23d },
        });
        operator1.root.rotation.y = 0;
        operator1.action = 'Sit';

        const operator2 = this.createActor('operator2Male', {
            profile: 'technician',
            position: INTERIOR.operator2,
            palette: { topSecondary: 0x2b6688, accent: 0x36b5a5 },
        });
        operator2.root.rotation.y = 0;
        operator2.action = 'Idle';

        const delivery = this.createActor('deliveryBoy', {
            profile: 'delivery',
            position: INTERIOR.gate.clone().add(new THREE.Vector3(0.65, 0, 0.6)),
            radius: 0.4,
        });
        delivery.setActive(false);

        const scanner = this.addProp('scanner', PROP_NAMES.scanner, INTERIOR.scanner);
        scanner.rotation.y = Math.PI;
        this.addInteriorStorageBox('retrievalCrate').visible = false;
        const deliveryBag = this.addProp('deliveryBag', PROP_NAMES.bag);
        deliveryBag.scale.setScalar(0.78);
        deliveryBag.visible = false;
        this.addProp('phone', PROP_NAMES.phone).visible = false;
        this.productStates = PROP_NAMES.products.map((name, index) => {
            const prop = this.addProp(`product${index + 1}`, name);
            prop.visible = false;
            return { prop, desk: INTERIOR.deskProductPositions[index] };
        });
    }

    addInteriorStorageBox(id) {
        const template = this.root.getObjectByName(INTERIOR_STORAGE_BOX_TEMPLATE);
        if (!template) {
            this.storageBoxTemplate = PROP_NAMES.crate;
            return this.addProp(id, PROP_NAMES.crate);
        }
        const box = template.clone(true);
        box.name = `DC_RUNTIME_${id}`;
        box.position.set(0, 0, 0);
        box.rotation.set(0, 0, 0);
        box.scale.set(...STORAGE_BOX_SCALE);
        box.visible = true;
        setRuntimeFlags(box);
        this.group.add(box);
        this.props[id] = box;
        this.storageBoxTemplate = INTERIOR_STORAGE_BOX_TEMPLATE;
        return box;
    }

    workerPath(index) {
        const offset = (index - 1.5) * 0.32;
        const rack = INTERIOR.rackSlots[index].approach;
        return [
            point(7.3 + offset, 5.25),
            point(5.4 + offset, 3.9),
            point(3.1 + offset, 1.25),
            point(1.85, -1.65 + offset),
            INTERIOR.coldGateOutside,
            INTERIOR.coldGateInside,
            point(0.15, -0.65),
            point(rack.x, -0.65),
            rack,
        ];
    }

    attachWorkerCrate(index) {
        const actor = this.actors.get(`worker${index + 1}`);
        const crate = this.props[`workerCrate${index + 1}`];
        this.attachToActor(actor, crate, new THREE.Vector3(0, 1.02, 0.45));
        actor.carrying = true;
    }

    startWorkerLoop(index, delay = 0) {
        if (this.disposed) return;
        const actor = this.actors.get(`worker${index + 1}`);
        const crate = this.props[`workerCrate${index + 1}`];
        const start = INTERIOR.gate.clone().add(new THREE.Vector3((index - 1.5) * 0.42, 0, 0.45));
        actor.reset(start, Math.PI);
        this.attachWorkerCrate(index);
        const inbound = this.workerPath(index);
        const outbound = [...inbound].reverse();
        const rackPlacement = INTERIOR.rackSlots[index].placement;
        const sequence = new DCSequence(this, actor, [
            { kind: 'wait', duration: delay, carrying: true },
            { kind: 'move', path: inbound, speed: 1.16, carrying: true },
            {
                kind: 'wait', duration: 1.0, carrying: true, pose: 'Work', faceTarget: rackPlacement,
                onEnd: () => {
                    this.detachToGroup(crate, rackPlacement);
                    actor.carrying = false;
                },
            },
            { kind: 'wait', duration: 1.2, pose: 'Work', faceTarget: rackPlacement },
            { kind: 'move', path: outbound, speed: 1.28 },
            { kind: 'wait', duration: 2.5 + index * 0.35 },
        ], () => {
            this.completedWorkerTrips += 1;
            this.completedWorkerIds.add(actor.id);
            actor.setActive(false);
            if (this.completedWorkerIds.size === 4 && !this.receivingNotified) {
                this.receivingNotified = true;
                this.setStatus('DC RECEIVING COMPLETE', 'All received crates are racked. Observe reception to begin the customer order.');
                this.onReceivingComplete?.();
                if (this.autoStart) this.startOrder();
            }
        });
        this.sequences.add(sequence);
    }

    startReceiving() {
        if (!this.ready || this.disposed || this.receivingStarted) return false;
        this.receivingStarted = true;
        this.setStatus('DC RECEIVING ACTIVE', 'Four workers are carrying filled crates from the main gate to cold-room racks.');
        this.setFocus('worker1');
        for (let index = 0; index < 4; index += 1) this.startWorkerLoop(index, index * 1.25);
        return true;
    }

    operatorRetrievalPath() {
        return [
            // Starting point unchanged (operator2's own seat) — only the
            // walk from there to the cold-storage gate is authored below;
            // everything from the gate onward is untouched.
            point(9.9, -9.7),
            point(6.5, -8.9),
            point(5.2, -4.9),
            point(2.0, -2.9),
            INTERIOR.coldGateOutside,
            INTERIOR.coldGateInside,
            point(0.15, -0.65),
            point(-4.15, -0.65),
            point(-4.15, -9.2),
        ];
    }

    operatorReturnPath() {
        return [
            point(-4.15, -0.65),
            point(0.15, -0.65),
            INTERIOR.coldGateInside,
            INTERIOR.coldGateOutside,
            point(5.1, -3.2),
            point(7.45, -3.2),
            point(10.2, -3.75),
        ];
    }

    startOperatorRetrieval() {
        const actor = this.actors.get('operator2Male');
        const crate = this.props.retrievalCrate;
        this.operatorCrateReady = false;
        const inbound = this.operatorRetrievalPath();
        const outbound = this.operatorReturnPath();
        const sequence = new DCSequence(this, actor, [
            {
                kind: 'move', path: inbound, speed: 1.28,
                label: 'OPERATOR 2 • COLD-ROOM PICK',
                detail: 'The male desk operator is retrieving the delivery order from cold storage.',
            },
            {
                kind: 'wait', duration: 0.9, pose: 'Work', faceTarget: INTERIOR.rackSlots[1].placement,
                onEnd: () => this.attachToActor(actor, crate, new THREE.Vector3(0, 1.02, 0.5)),
            },
            { kind: 'move', path: outbound, speed: 1.14, carrying: true },
            {
                kind: 'wait', duration: 1.0, pose: 'Work', carrying: true, faceTarget: INTERIOR.deskCrate,
                label: 'ORDER CRATE AT RECEPTION',
                detail: 'The filled crate is placed on the reception worktop.',
                onEnd: () => {
                    this.detachToGroup(crate, INTERIOR.deskCrate);
                    actor.carrying = false;
                    this.operatorCrateReady = true;
                },
            },
        ], () => {
            actor.action = 'Idle';
        });
        this.sequences.add(sequence);
    }

    productTransferStage(productState, index, packing = false) {
        return {
            kind: 'wait',
            duration: 0.85,
            pose: 'Work',
            faceTarget: packing ? INTERIOR.deskProductPositions[2] : INTERIOR.deskCrate,
            carrying: false,
            label: packing ? `PACKING PRODUCT ${index + 1}/5` : `UNPACKING PRODUCT ${index + 1}/5`,
            detail: packing
                ? 'The delivery boy is placing the checked item into the insulated delivery bag.'
                : 'Operator 2 is placing a mixed dairy product on the desk for handoff.',
            onStart: (director, actor, data) => {
                productState.prop.visible = true;
                data.start = packing
                    ? productState.desk.clone()
                    : INTERIOR.deskCrate.clone().add(new THREE.Vector3(0, 0.28, 0));
                data.end = packing ? this.bagDockPosition() : productState.desk.clone();
                this.detachToGroup(productState.prop, data.start);
            },
            onUpdate: (director, actor, progress, data) => {
                const t = smooth(progress);
                productState.prop.position.lerpVectors(data.start, data.end, t);
                productState.prop.position.y += Math.sin(Math.PI * t) * 0.18;
            },
            onEnd: () => {
                if (packing) productState.prop.visible = false;
                else productState.prop.position.copy(productState.desk);
            },
        };
    }

    bagDockPosition() {
        const bag = this.props.deliveryBag;
        bag.updateWorldMatrix(true, false);
        const dock = bag.getObjectByName('DC_BAG_PRODUCT_DOCK');
        if (dock) dock.getWorldPosition(_world);
        else bag.getWorldPosition(_world);
        return this.group.worldToLocal(_world.clone());
    }

    startDeliveryCycle() {
        if (this.deliveryActive || this.disposed || this.completedWorkerIds.size < 4 || this.completedDeliveryCycles > 0) return false;
        this.deliveryActive = true;
        this.operatorCrateReady = false;
        this.setFocus('deliveryBoy');
        const delivery = this.actors.get('deliveryBoy');
        const operator1 = this.actors.get('operator1Female');
        const operator2 = this.actors.get('operator2Male');
        const bag = this.props.deliveryBag;
        const phone = this.props.phone;
        const crate = this.props.retrievalCrate;

        delivery.reset(INTERIOR.gate.clone().add(new THREE.Vector3(0.65, 0, 0.65)), Math.PI);
        operator1.reset(INTERIOR.operator1, 0);
        operator1.action = 'Sit';
        operator2.reset(INTERIOR.operator2, 0);
        operator2.action = 'Idle';
        crate.visible = false;
        phone.visible = false;
        this.attachBackpack(delivery, bag);
        this.productStates.forEach(({ prop }) => { prop.visible = false; });

        const entryPath = [
            point(8.0, 5.35),
            point(8.8, 2.8),
            point(9.7, -0.2),
            INTERIOR.receptionApproach,
        ];
        const exitPath = [...entryPath].reverse().concat([point(8, 6.65)]);
        const stages = [
            {
                kind: 'move', path: entryPath, speed: 1.35,
                label: 'DELIVERY BOY ENTERING',
                detail: 'The delivery boy is walking from the main gate to the reception desk.',
            },
            {
                kind: 'wait', duration: 1.0, pose: 'Inspect', faceTarget: INTERIOR.operator1,
                label: 'ORDER QR PRESENTED',
                detail: 'The delivery boy is showing the order QR on his phone to Operator 1.',
                onStart: () => this.attachToActor(delivery, phone, new THREE.Vector3(0.28, 1.24, 0.32), new THREE.Euler(-0.2, 0, 0)),
            },
            {
                kind: 'wait', duration: 2.0, pose: 'Inspect', faceTarget: INTERIOR.operator1,
                label: 'OPERATOR 1 • QR SCAN',
                detail: 'The female desk operator is scanning and validating the phone QR.',
                onStart: () => { operator1.action = 'Operate'; },
                onEnd: () => {
                    operator1.action = 'Sit';
                    phone.visible = false;
                    this.startOperatorRetrieval();
                },
            },
            {
                kind: 'condition', pose: 'Idle', faceTarget: INTERIOR.operator2,
                test: () => this.operatorCrateReady,
                label: 'ORDER BEING RETRIEVED',
                detail: 'Please wait while Operator 2 returns from the cold-room rack.',
            },
            ...this.productStates.map((state, index) => this.productTransferStage(state, index, false)),
            {
                kind: 'wait', duration: 0.9, pose: 'Inspect', faceTarget: INTERIOR.deskCrate,
                label: 'ORDER CHECK COMPLETE',
                detail: 'Milk, yogurt, butter, cheese, and lassi are ready for packing.',
                onEnd: () => this.detachToGroup(bag, INTERIOR.bagPacking),
            },
            ...this.productStates.map((state, index) => this.productTransferStage(state, index, true)),
            {
                kind: 'wait', duration: 0.7, pose: 'CarryIdle', carrying: true,
                label: 'DELIVERY BAG PACKED',
                detail: 'All products are secured in the insulated delivery bag.',
                onStart: () => this.attachBackpack(delivery, bag),
            },
            {
                kind: 'move', path: exitPath, speed: 1.42, carrying: true,
                label: 'DELIVERY BOY DEPARTING',
                detail: 'The completed order is leaving through the DC main gate.',
            },
        ];
        const sequence = new DCSequence(this, delivery, stages, () => {
            delivery.setActive(false);
            this.completedDeliveryCycles += 1;
            this.deliveryActive = false;
            this.setFocus(null);
            this.setStatus('ORDER READY FOR HOME DELIVERY', 'The packed order has left reception. Exit the DC and meet the courier outside.');
            if (!this.orderNotified) {
                this.orderNotified = true;
                this.onOrderComplete?.();
            }
        });
        this.sequences.add(sequence);
        return true;
    }

    startOrder() {
        if (!this.ready || this.orderStarted || this.completedWorkerIds.size < 4) return false;
        this.orderStarted = true;
        if (this.startDeliveryCycle()) return true;
        this.orderStarted = false;
        return false;
    }

    getObservationTarget(kind = 'receiving', target = new THREE.Vector3()) {
        if (!this.ready) return null;
        const localTarget = kind === 'order' ? INTERIOR.receptionApproach : INTERIOR.gate;
        target.copy(localTarget);
        return this.group.localToWorld(target);
    }

    update(delta, playerPosition) {
        if (this.disposed) return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        this.updatePlayerLocal(playerPosition);
        this.updateSequences(dt);
        this.updateActors(dt);
    }

    getDebugState() {
        const deliveryBag = this.props.deliveryBag ?? null;
        const deliveryBoy = this.actors.get('deliveryBoy') ?? null;
        return {
            mode: 'interior',
            ready: this.ready,
            propsLoaded: Boolean(this.source),
            workerCount: [...this.actors.keys()].filter((id) => id.startsWith('worker')).length,
            deskOperators: { female: 1, male: 1 },
            deliveryBoyCount: this.actors.has('deliveryBoy') ? 1 : 0,
            backpackAttached: Boolean(
                deliveryBag
                && deliveryBoy
                && deliveryBag.parent === deliveryBoy.root
                && Math.abs(deliveryBag.position.x) < 0.001
                && deliveryBag.position.z < 0
            ),
            completedWorkerTrips: this.completedWorkerTrips,
            completedWorkerIds: [...this.completedWorkerIds].sort(),
            completedWorkerCount: this.completedWorkerIds.size,
            completedDeliveryCycles: this.completedDeliveryCycles,
            deliveryActive: this.deliveryActive,
            receivingStarted: this.receivingStarted,
            waitingForReceivingTrigger: this.ready && !this.receivingStarted,
            orderStarted: this.orderStarted,
            waitingForOrderTrigger: this.receivingNotified && !this.orderStarted,
            oneShot: true,
            operatorCrateReady: this.operatorCrateReady,
            productCount: this.productStates.length,
            mixedProducts: ['milk', 'yogurt', 'butter', 'cheese', 'lassi'],
            storageBoxTemplate: this.storageBoxTemplate,
            rackSlotIds: INTERIOR.rackSlots.map((slot) => slot.id),
            rackPlacements: INTERIOR.rackSlots.map((slot) => slot.placement.toArray()),
            staticObstacleCount: this.staticObstacles.length,
            status: { ...this.status },
            actors: this.actorDebug(),
            dynamicObstacleCount: this.getDynamicObstacles().length,
        };
    }

    // No authored gate/door object exists for this room, so the anchor is a
    // hand-placed point at the same in/out threshold the cold-storage
    // workers already walk through (INTERIOR.coldGateInside), raised to wall
    // sign height — same precedent GPP's own cold-gate signs use.
    installColdStorageHygieneSign() {
        const anchor = new THREE.Object3D();
        anchor.position.set(INTERIOR.coldGateInside.x, 2.4, INTERIOR.coldGateInside.z);
        anchor.userData.ignoreCollision = true;
        anchor.userData.ignoreEditorSelection = true;
        this.group.add(anchor);
        this.coldStorageHygieneAnchor = anchor;
        this.statusIndicators?.set('dc-cold-storage-hygiene', {
            anchor,
            visible: true,
            kind: 'assurance',
            size: 'compact',
            title: 'Hygiene maintained',
            offsetY: 0,
            maxDistance: 40,
        });
    }

    dispose() {
        this.statusIndicators?.remove('dc-cold-storage-hygiene');
        super.dispose();
    }
}

export class DCExteriorWorkflowDirector extends DCBaseDirector {
    constructor({
        onCityDeparture = null,
        onCityArrival = null,
        onUnloadingComplete = null,
        onHomeArrival = null,
        onHomeHandoffComplete = null,
        getRoadNetwork = null,
        vehicleAssetUrl = null,
        incomingTruckName = null,
        autoStart = false,
        enableReceiving = true,
        statusIndicators = null,
        ...options
    }) {
        super({ ...options, groupName: 'DC_EXTERIOR_WORKFLOW_RUNTIME' });
        this.onCityDeparture = onCityDeparture;
        this.onCityArrival = onCityArrival;
        this.onUnloadingComplete = onUnloadingComplete;
        this.onHomeArrival = onHomeArrival;
        this.onHomeHandoffComplete = onHomeHandoffComplete;
        this.getRoadNetwork = getRoadNetwork;
        this.vehicleAssetUrl = vehicleAssetUrl;
        this.vehicleSource = null;
        this.incomingTruckName = incomingTruckName;
        this.autoStart = autoStart;
        this.enableReceiving = enableReceiving;
        this.statusIndicators = statusIndicators;
        this.deliveryChoice = null;
        this.deliveryInstructionAnchor = null;
        // Cached by prepareCityDelivery() and reused by startDeliveryEncounter()
        // to retrace the outbound road route home without recomputing it.
        this.deliveryStartLocal = null;
        this.deliveryEndLocal = null;
        // Which actor the "look here next" arrow/cone should track — see
        // setFocus()/resolveFocusTarget() (same mechanism as the interior
        // directors' focus system). Only ever set once the player has
        // actually reached the courier's road stop.
        this.focusState = null;
        this.adoptedIncomingTruck = false;
        this.installed = false;
        this.started = false;
        this.completedCrates = 0;
        this.deliveryDeparted = false;
        this.deliveryReachedCity = false;
        this.deliveryRewardAccepted = false;
        this.deliveryAttempts = 0;
        this.unloadingNotified = false;
        this.homeDeliveryReady = false;
        this.homeDeliveryPrepared = false;
        this.homeArrivalNotified = false;
        this.homeHandoffStarted = false;
        this.homeHandoffComplete = false;
        this.crateQueue = [];
        this.gate = null;
        this.deliveryRouteNodeIds = [];
        this.deliveryRoute = [];
        this.deliveryRouteMetadata = null;
        this.unloadMarker = new ActionAreaMarker({
            root: this.root,
            name: 'DC_UNLOAD_TRIGGER_MARKER_RUNTIME',
            worldPosition: DC_UNLOAD_TRIGGER_WORLD,
            radius: 3,
            dwellSeconds: 1,
            color: 0x78d8ff,
        });
        this.hud.hide();
    }

    async init() {
        try {
            const [gltf, vehicleGltf] = await Promise.all([
                this.loader.loadAsync(this.propAssetUrl),
                this.vehicleAssetUrl ? this.loader.loadAsync(this.vehicleAssetUrl) : Promise.resolve(null),
            ]);
            if (this.disposed) return false;
            this.source = gltf.scene;
            this.vehicleSource = vehicleGltf?.scene ?? null;
            return true;
        } catch (error) {
            console.error('[dc-workflow] failed to load exterior workflow props', error);
            return false;
        }
    }

    installAtGate() {
        if (this.installed || !this.source) return this.installed;
        this.gate = this.root.getObjectByName('COLD_STORAGE_GATE_ENTRY_TRIGGER');
        if (!this.gate) return false;
        const incomingTruck = this.enableReceiving && this.incomingTruckName
            ? this.root.getObjectByName(this.incomingTruckName)
            : null;
        if (this.enableReceiving && this.incomingTruckName && !incomingTruck) return false;
        const incomingCrates = [];
        if (incomingTruck) {
            for (let index = 0; index < 6; index += 1) {
                const row = Math.floor(index / 2) + 1;
                const side = index % 2 + 1;
                const slot = incomingTruck.getObjectByName(`DC_TRUCK_CRATE_SLOT_${row}_${side}`);
                const crate = slot?.children.find((child) => child.name.startsWith('MPP_TO_DC_CRATE_'));
                if (!crate) return false;
                incomingCrates.push(crate);
            }
        }
        this.root.updateMatrixWorld(true);
        this.gate.updateWorldMatrix(true, false);
        this.gate.getWorldPosition(_world);
        this.group.position.copy(this.root.worldToLocal(_world.clone()));
        const returnAnchor = this.root.getObjectByName(EXTERIOR_RETURN_ANCHOR);
        if (returnAnchor) {
            returnAnchor.getWorldPosition(_target);
            const outwardHeading = Math.atan2(_target.x - _world.x, _target.z - _world.z);
            _worldQuaternion.setFromEuler(new THREE.Euler(0, outwardHeading, 0));
        } else {
            this.gate.getWorldQuaternion(_worldQuaternion);
        }
        this.root.getWorldQuaternion(_parentQuaternion).invert();
        this.group.quaternion.copy(_parentQuaternion.multiply(_worldQuaternion));
        this.group.updateMatrixWorld(true);

        if (this.enableReceiving) {
            let truck = incomingTruck;
            if (truck) {
                this.group.attach(truck);
                this.props.truck = truck;
                this.adoptedIncomingTruck = true;
                this.crateQueue.push(...incomingCrates);
            } else {
                const refrigeratedTemplate = this.vehicleSource?.getObjectByName(REFRIGERATED_TRUCK_TEMPLATE);
                if (refrigeratedTemplate) {
                    truck = cloneProp(
                        this.vehicleSource,
                        REFRIGERATED_TRUCK_TEMPLATE,
                        'DC_RUNTIME_refrigeratedTruck',
                    );
                    truck.position.copy(exteriorPoint(0, 5.0));
                    this.group.add(truck);
                    this.props.truck = truck;
                } else {
                    truck = this.addProp('truck', PROP_NAMES.truck, exteriorPoint(0, 5.0));
                }
                truck.userData.transportType = refrigeratedTemplate ? 'closed-refrigerated' : 'legacy-fallback';
                truck.userData.temperatureControlled = Boolean(refrigeratedTemplate);
                for (let index = 0; index < 6; index += 1) {
                    const crate = this.addProp(`truckCrate${index + 1}`, PROP_NAMES.crate);
                    const row = Math.floor(index / 2) + 1;
                    const side = index % 2 + 1;
                    let slot = truck.getObjectByName(`DC_TRUCK_CRATE_SLOT_${row}_${side}`);
                    if (!slot && refrigeratedTemplate) {
                        slot = new THREE.Group();
                        slot.name = `DC_TRUCK_CRATE_SLOT_${row}_${side}`;
                        slot.position.set(side === 1 ? -0.62 : 0.62, 1.05, -0.75 - row * 0.92);
                        truck.add(slot);
                    }
                    if (!slot) throw new Error(`[dc-workflow] truck cargo slot ${row}_${side} is missing`);
                    slot.add(crate);
                    crate.position.set(0, 0, 0);
                    crate.rotation.set(0, 0, 0);
                    if (refrigeratedTemplate) crate.visible = false;
                    this.crateQueue.push(crate);
                }
            }

            // Crate workers are intentionally NOT created here — they must
            // not exist (or be visible, standing idle) until beginUnloading()
            // actually fires. See beginUnloading()/startCrateWorker().
        }
        const delivery = this.createActor('cityDeliveryBoy', {
            profile: 'delivery',
            position: exteriorPoint(0, 0),
            radius: 0.82,
        });
        delivery.setActive(false);
        const bag = this.addProp('cityDeliveryBag', PROP_NAMES.bag);
        bag.scale.setScalar(0.78);
        this.attachBackpack(delivery, bag);
        const bike = createDeliveryBike();
        delivery.setVehicle(bike);
        this.props.deliveryBike = bike;
        const phone = this.addProp('cityDeliveryPhone', PROP_NAMES.phone);
        phone.visible = false;
        const resident = this.createActor('resident', {
            profile: 'resident',
            position: exteriorPoint(0, 0),
            radius: 0.38,
        });
        resident.setActive(false);

        this.installed = true;
        this.ready = true;
        return true;
    }

    // World -> this.root's local space (the road network operates in this
    // frame, matching how `_start` is derived from the gate below).
    worldToRootLocal(worldVector) {
        return this.root.worldToLocal(worldVector.clone());
    }

    // World -> this.group's local space (every actor/prop position in this
    // class is expressed here — this.group sits at the gate's own transform,
    // not the map origin, so this is never the same as worldToRootLocal()).
    worldToGroupLocal(worldVector) {
        return this.group.worldToLocal(worldVector.clone());
    }

    // Picks (once per director instance, i.e. once per DC visit) a random
    // road-stop/gate pair and a random instruction set. Both already carry
    // the flat CITY_DELIVERY_GROUND_Y baked in — see its comment above.
    resolveCityDeliveryChoice() {
        if (this.deliveryChoice) return this.deliveryChoice;
        const index = Math.floor(Math.random() * CITY_DELIVERY_ROAD_STOPS_WORLD.length);
        const roadWorld = CITY_DELIVERY_ROAD_STOPS_WORLD[index].clone();
        const gateWorld = CITY_DELIVERY_GATE_STOPS_WORLD[index].clone();
        const instructions = CITY_DELIVERY_INSTRUCTION_SETS[
            Math.floor(Math.random() * CITY_DELIVERY_INSTRUCTION_SETS.length)
        ];
        this.deliveryChoice = { index, roadWorld, gateWorld, instructions };
        return this.deliveryChoice;
    }

    prepareCityDelivery() {
        if (this.homeDeliveryPrepared) return true;
        if (!this.installed || !this.homeDeliveryReady) return false;
        const network = this.getRoadNetwork?.();
        if (!network) return false;
        const choice = this.resolveCityDeliveryChoice();
        // The road route starts at the courier's own ground-sampled waiting
        // spot, NOT the DC gate. The gate can sit well away from that spot,
        // so routing from the gate made him detour back through the old gate
        // location first before heading toward the city — instead of riding
        // straight off from right where the player watches him wait.
        const waitWorld = DELIVERY_BOY_WAIT_WORLD.clone();
        _start.copy(this.worldToRootLocal(waitWorld));
        _end.copy(this.worldToRootLocal(choice.roadWorld));
        const roadPath = buildRoadVehicleRoute(network, _start, _end);
        if (!roadPath?.points?.length) return false;

        this.deliveryRouteNodeIds = [...roadPath.ids];
        this.deliveryRouteMetadata = roadPath;
        this.deliveryRoute = roadPath.points.map((roadPoint) => {
            _world.copy(roadPoint);
            this.root.localToWorld(_world);
            return this.group.worldToLocal(_world.clone());
        });
        const startpoint = this.worldToGroupLocal(waitWorld);
        if (!this.deliveryRoute[0]?.equals(startpoint)) this.deliveryRoute.unshift(startpoint);
        const endpoint = this.worldToGroupLocal(choice.roadWorld);
        if (!this.deliveryRoute.at(-1)?.equals(endpoint)) this.deliveryRoute.push(endpoint);
        // Cached so startDeliveryEncounter() can retrace this exact route in
        // reverse for the courier's return trip, without recomputing it.
        this.deliveryStartLocal = startpoint.clone();
        this.deliveryEndLocal = endpoint.clone();
        const actor = this.actors.get('cityDeliveryBoy');
        actor.reset(this.deliveryRoute[0], 0);
        actor.faceInstant(this.deliveryRoute[1] ?? endpoint);
        actor.riding = true;
        actor.carrying = true;
        this.homeDeliveryPrepared = true;
        this.setStatus('HOME DELIVERY READY', 'Observe the courier at the DC gate to dispatch the packed order.');
        return true;
    }

    setHomeDeliveryReady(ready = true) {
        this.homeDeliveryReady = Boolean(ready);
        if (this.homeDeliveryReady) this.prepareCityDelivery();
        return this.homeDeliveryReady;
    }

    startCityDeparture() {
        if (this.deliveryDeparted) return true;
        if (!this.prepareCityDelivery()) return false;
        const actor = this.actors.get('cityDeliveryBoy');
        this.deliveryReachedCity = false;
        const choice = this.resolveCityDeliveryChoice();
        this.onCityDeparture?.(choice.roadWorld.clone());
        const sequence = new DCSequence(this, actor, [
            { kind: 'wait', duration: 0.8, carrying: true },
            { kind: 'move', path: this.deliveryRoute, speed: 5, carrying: true },
        ], () => {
            // The courier stays seated on the bike here — he only dismounts
            // once the delivery encounter itself starts (startDeliveryEncounter()),
            // triggered by the player actually reaching this stop.
            this.deliveryReachedCity = true;
            this.deliveryAttempts += 1;
            if (!this.homeArrivalNotified) {
                this.homeArrivalNotified = true;
                this.onHomeArrival?.();
            }
            this.setStatus('COURIER WAITING', 'The delivery courier has stopped nearby. Approach to see the delivery instructions.');
        });
        this.deliveryDeparted = true;
        this.sequences.add(sequence);
        return true;
    }

    // Shows the two-line delivery instruction as a typewriter card anchored
    // just above the courier's head — same rectangular-card component GPP's
    // and MPP's lab doors use (WorldStatusIndicatorSystem), just parented to
    // a moving actor instead of a fixed point.
    installDeliveryInstructionCard(actor, lines) {
        if (!this.statusIndicators) return;
        if (!this.deliveryInstructionAnchor) {
            this.deliveryInstructionAnchor = new THREE.Object3D();
            this.deliveryInstructionAnchor.name = 'DC_RUNTIME_INDICATOR_DELIVERY_INSTRUCTIONS';
            this.deliveryInstructionAnchor.userData.ignoreCollision = true;
            this.deliveryInstructionAnchor.userData.ignoreEditorSelection = true;
        }
        this.deliveryInstructionAnchor.position.set(0, 1.9, 0);
        actor.root.add(this.deliveryInstructionAnchor);
        this.statusIndicators.set('dc-delivery-instructions', {
            anchor: this.deliveryInstructionAnchor,
            visible: true,
            kind: 'quality',
            typewriter: true,
            title: 'Delivery instructions',
            lines,
            offsetY: 0,
            maxDistance: 60,
        });
    }

    // Dismount -> check phone -> reveal the instruction card -> walk to the
    // gate -> follow the chosen instruction set: either leave the parcel at
    // the gate (with or without ringing the bell), or ring the bell and hand
    // the parcel to the customer once they come out -> walk back to the
    // parked bike -> ride the same road route home. The "journey complete"
    // signal (onHomeHandoffComplete) only fires once he's actually back at
    // the DC, not the instant the customer has the package.
    startDeliveryEncounter() {
        if (!this.deliveryReachedCity || this.homeHandoffStarted || this.disposed) return false;
        const actor = this.actors.get('cityDeliveryBoy');
        if (!actor?.active) return false;
        this.homeHandoffStarted = true;
        this.setFocus('cityDeliveryBoy');
        const choice = this.resolveCityDeliveryChoice();
        const bag = this.props.cityDeliveryBag;
        const phone = this.props.cityDeliveryPhone;
        const gateLocal = this.worldToGroupLocal(choice.gateWorld);
        // Where the bike gets parked on dismount (below) — the courier must
        // walk back to this exact spot before riding home.
        const roadStopLocal = this.deliveryEndLocal?.clone() ?? this.worldToGroupLocal(choice.roadWorld);
        const returnRoute = this.deliveryRoute?.length
            ? [...this.deliveryRoute].reverse()
            : [roadStopLocal, this.deliveryStartLocal ?? roadStopLocal];
        const stages = [
            {
                kind: 'wait', duration: 0.5, carrying: true,
                label: 'COURIER • DISMOUNTING',
                detail: 'The delivery courier is stepping off the bike.',
                onStart: () => {
                    const bike = this.props.deliveryBike;
                    if (bike?.parent === actor.root) {
                        this.group.attach(bike);
                        actor.vehicle = bike;
                        actor.vehicleWheels = [];
                    }
                    actor.riding = false;
                    actor.action = 'Idle';
                },
            },
            {
                kind: 'wait', duration: 1.8, pose: 'Inspect', carrying: true,
                label: 'COURIER • CHECKING DELIVERY INSTRUCTIONS',
                detail: 'The courier is checking the delivery instructions on their phone.',
                onStart: () => {
                    this.attachToActor(actor, phone, new THREE.Vector3(0.28, 1.24, 0.32), new THREE.Euler(-0.2, 0, 0));
                    this.installDeliveryInstructionCard(actor, choice.instructions.lines);
                },
                onEnd: () => {
                    // Just hide it — detachToGroup() always forces
                    // visible=true, which would undo this immediately.
                    phone.visible = false;
                },
            },
            {
                kind: 'move', path: [gateLocal], speed: 1.55, carrying: true,
                label: 'COURIER • APPROACHING THE GATE',
                detail: "The courier is walking to the customer's gate with the packed order.",
            },
        ];
        const resident = this.actors.get('resident');
        if (choice.instructions.handToCustomer) {
            stages.push(
                {
                    kind: 'wait', duration: 1.0, pose: 'Work', carrying: true, faceTarget: gateLocal,
                    label: 'COURIER • RINGING THE BELL',
                    detail: 'The courier rings the doorbell and waits.',
                },
                {
                    kind: 'wait', duration: 1.2, pose: 'Idle', carrying: true, faceTarget: gateLocal,
                    label: 'CUSTOMER • COMING TO THE DOOR',
                    detail: 'The customer is coming to the gate to receive the order.',
                    onStart: () => {
                        const residentPosition = gateLocal.clone().add(exteriorPoint(0.8, 0.6));
                        resident.reset(residentPosition, 0);
                        resident.faceInstant(gateLocal);
                    },
                },
                {
                    kind: 'wait', duration: 1.25, pose: 'Talk', carrying: true, faceTarget: gateLocal,
                    onStart: () => {
                        resident.action = 'Talk';
                        actor.faceInstant(resident.root.position);
                    },
                },
                {
                    kind: 'wait', duration: 1.0, pose: 'Work', carrying: true, faceTarget: gateLocal,
                    label: 'HOME DELIVERY • HANDOFF',
                    detail: 'The courier hands the insulated dairy order to the customer.',
                    onEnd: () => {
                        bag.visible = false;
                        actor.carrying = false;
                        resident.action = 'CarryIdle';
                    },
                },
            );
        } else {
            stages.push({
                kind: 'wait', duration: 0.9, pose: 'Work', carrying: true, faceTarget: gateLocal,
                label: 'COURIER • LEAVING THE PACKAGE',
                detail: 'The courier places the packed order at the gate.',
                onEnd: () => {
                    this.detachToGroup(bag, gateLocal.clone());
                    actor.carrying = false;
                },
            });
            if (choice.instructions.ringBell) {
                stages.push({
                    kind: 'wait', duration: 0.9, pose: 'Inspect', faceTarget: gateLocal,
                    label: 'COURIER • RINGING THE BELL',
                    detail: 'The courier rings the doorbell before leaving.',
                });
            }
        }
        // Reward eligibility is checked right here, at the moment of
        // handoff, against the player's position at that instant — it must
        // not wait for the return ride, or a player who wanders off while
        // watching the courier head home would lose a reward they already
        // earned.
        stages.push({
            kind: 'wait', duration: 0.1,
            label: 'ORDER DELIVERED',
            detail: choice.instructions.handToCustomer
                ? 'The customer has received the fresh dairy order.'
                : "The packed order has been left at the customer's gate.",
            onStart: () => {
                this.statusIndicators?.remove('dc-delivery-instructions');
                // The customer only exists for the hand-to-customer branch —
                // once they've taken the order, they go back inside instead
                // of standing at the gate forever.
                if (choice.instructions.handToCustomer) resident.setActive(false);
                const endpoint = this.group.localToWorld(gateLocal.clone());
                const actorPosition = actor.root.getWorldPosition(new THREE.Vector3());
                const settle = (accepted) => {
                    if (this.disposed) return;
                    this.deliveryRewardAccepted = accepted !== false;
                };
                try {
                    const result = this.onCityArrival?.(endpoint, actorPosition);
                    if (result && typeof result.then === 'function') {
                        Promise.resolve(result).then(settle).catch((error) => {
                            console.warn('[dc-workflow] city-arrival callback failed', error);
                            settle(false);
                        });
                    } else {
                        settle(result ?? true);
                    }
                } catch (error) {
                    console.warn('[dc-workflow] city-arrival callback failed', error);
                    settle(false);
                }
            },
        });
        // Walk back to the parked bike, remount, and retrace the same road
        // route home before the delivery leg is considered finished.
        stages.push(
            {
                kind: 'move', path: [roadStopLocal], speed: 1.55,
                label: 'COURIER • RETURNING TO THE BIKE',
                detail: 'The courier is walking back to the parked bike.',
            },
            {
                kind: 'wait', duration: 0.4,
                label: 'COURIER • HEADING BACK TO THE DC',
                detail: 'The courier is riding back to the distribution centre.',
                onStart: () => {
                    const bike = this.props.deliveryBike;
                    if (bike?.parent === this.group) {
                        actor.root.add(bike);
                        actor.vehicle = bike;
                        actor.vehicleWheels = bike.userData.wheelGroups ?? [];
                    }
                    actor.riding = true;
                },
            },
            { kind: 'move', path: returnRoute, speed: 5 },
        );
        const sequence = new DCSequence(this, actor, stages, () => {
            actor.riding = false;
            // Vanish, same as every other one-shot DC actor once its loop is
            // done — this also hides the bike, still parented under him.
            actor.setActive(false);
            this.homeHandoffComplete = true;
            this.setFocus(null);
            this.setStatus('FARM-TO-HOME COMPLETE', 'The courier is back at the distribution centre.');
            this.onHomeHandoffComplete?.();
        });
        this.sequences.add(sequence);
        return true;
    }

    getObservationTarget(kind = 'unload', target = new THREE.Vector3()) {
        if (!this.installed) return null;
        if (kind === 'handoff') {
            const resident = this.actors.get('resident');
            return resident?.active ? resident.root.getWorldPosition(target) : null;
        }
        if (kind === 'home') {
            const actor = this.actors.get('cityDeliveryBoy');
            return actor?.active ? actor.root.getWorldPosition(target) : null;
        }
        if (
            this.started
            || !this.enableReceiving
            || !this.installed
            || !this.props.truck?.visible
        ) return null;
        return this.unloadMarker.getWorldPosition(target);
    }

    setFocus(state) {
        this.focusState = state;
    }

    resolveFocusTarget(target = new THREE.Vector3()) {
        if (!this.focusState) return null;
        const actor = this.actors.get(this.focusState);
        if (!actor?.root) return null;
        return actor.root.getWorldPosition(target);
    }

    // One worker's crate-relay leg: walk the authored path (with this
    // worker's own lane offset) out to the truck, pick up a crate, retrace
    // the same path back to the start, drop it, then vanish — reappearing
    // only if this worker still has another crate queued.
    startCrateWorker(workerIndex, delay = 0) {
        if (!this.crateWorkerLocalPath?.length || !this.crateQueue.length) return;
        const laneOffset = (workerIndex - (DC_CRATE_WORKER_COUNT - 1) / 2) * DC_CRATE_WORKER_LANE_OFFSET;
        const path = this.crateWorkerLocalPath;
        const direction = path.at(-1).clone().sub(path[0]).setY(0).normalize();
        const perpendicular = new THREE.Vector3(-direction.z, 0, direction.x);
        const jittered = path.map((waypoint) => waypoint.clone().addScaledVector(perpendicular, laneOffset));
        const outbound = jittered.slice(1);
        const inbound = jittered.slice(0, -1).reverse();

        const actorId = `crateWorker${workerIndex + 1}`;
        let actor = this.actors.get(actorId);
        if (actor) actor.reset(jittered[0], 0);
        else {
            actor = this.createActor(actorId, {
                profile: 'worker',
                position: jittered[0],
                palette: { accent: workerIndex % 2 ? 0xf0aa35 : 0x35b8c8 },
            });
        }
        // Reserve the crate now so a worker looping back for a second trip
        // cannot claim the same queue entry another worker already took.
        const reservedCrate = this.crateQueue.shift();
        const sequence = new DCSequence(this, actor, [
            { kind: 'wait', duration: delay },
            { kind: 'move', path: outbound, speed: 1.35 },
            {
                kind: 'wait', duration: 0.6, pose: 'Work',
                onEnd: () => {
                    this.attachToActor(actor, reservedCrate, new THREE.Vector3(0, 1.02, 0.5));
                    actor.carrying = true;
                },
            },
            { kind: 'move', path: inbound, speed: 1.15, carrying: true },
            {
                kind: 'wait', duration: 0.6, carrying: true,
                onEnd: () => {
                    reservedCrate.visible = false;
                    actor.carrying = false;
                    this.completedCrates += 1;
                },
            },
        ], () => {
            actor.setActive(false);
            if (this.crateQueue.length) this.startCrateWorker(workerIndex, 0.6);
            else if (this.completedCrates >= 6 && !this.unloadingNotified) {
                this.unloadingNotified = true;
                this.setStatus('DC UNLOADING COMPLETE', 'All six sealed containers have moved from the refrigerated truck into cold storage.');
                this.onUnloadingComplete?.();
            }
        });
        this.sequences.add(sequence);
    }

    beginUnloading() {
        if (!this.enableReceiving || !this.installed || this.started) return false;
        this.started = true;
        this.setStatus('DC OUTSIDE • UNLOADING', 'Workers are collecting sealed dairy containers from the refrigerated truck.');
        this.group.updateMatrixWorld(true);
        this.crateWorkerLocalPath = DC_CRATE_WORKER_PATH_WORLD.map(
            (point) => this.group.worldToLocal(point.clone()),
        );
        for (let index = 0; index < DC_CRATE_WORKER_COUNT; index += 1) {
            this.startCrateWorker(index, index * 1.6);
        }
        return true;
    }

    update(delta, playerPosition) {
        if (this.disposed) return;
        if (!this.installed && !this.installAtGate()) return;
        if (this.homeDeliveryReady && !this.homeDeliveryPrepared) this.prepareCityDelivery();
        const frameDelta = Math.min(Math.max(delta, 0), 0.1);
        const dt = frameDelta * this.timeScale;
        this.updatePlayerLocal(playerPosition);
        this.unloadMarker.update(
            frameDelta,
            playerPosition,
            this.enableReceiving && this.installed && !this.started,
        );
        if (this.autoStart && !this.started && this.localPlayer.length() <= EXTERIOR_START_DISTANCE) this.beginUnloading();
        this.updateSequences(dt);
        this.updateActors(dt);
    }

    getDynamicObstacles() {
        const obstacles = super.getDynamicObstacles();
        if (this.installed && this.props.truck?.visible) {
            this.props.truck.getWorldPosition(_world);
            obstacles.push({ id: 'dc-refrigerated-truck', x: _world.x, z: _world.z, radius: 3.2 });
        }
        return obstacles;
    }

    hasDynamicObstacleNear(position, padding = 8) {
        if (super.hasDynamicObstacleNear(position, padding)) return true;
        if (!this.installed || !this.props.truck?.visible || !position) return false;
        this.props.truck.getWorldPosition(_world);
        const radius = 3.2 + Math.max(0, Number(padding) || 0);
        const dx = position.x - _world.x;
        const dz = position.z - _world.z;
        return dx * dx + dz * dz <= radius * radius;
    }

    getDebugState() {
        return {
            mode: 'exterior',
            ready: this.ready,
            propsLoaded: Boolean(this.source),
            installed: this.installed,
            incomingTruckName: this.incomingTruckName,
            adoptedIncomingTruck: this.adoptedIncomingTruck,
            started: this.started,
            enableReceiving: this.enableReceiving,
            waitingForUnloadingTrigger: this.enableReceiving && this.installed && !this.started,
            unloadingNotified: this.unloadingNotified,
            workerCount: [...this.actors.keys()].filter((id) => id.startsWith('crateWorker')).length,
            deliveryBoyCount: this.actors.has('cityDeliveryBoy') ? 1 : 0,
            deliveryVehicle: this.props.deliveryBike?.name ?? null,
            deliveryBackpackAttached: Boolean(
                this.props.cityDeliveryBag &&
                this.props.cityDeliveryBag.parent === this.actors.get('cityDeliveryBoy')?.root &&
                Math.abs(this.props.cityDeliveryBag.position.x) < 0.001 &&
                this.props.cityDeliveryBag.position.z < 0
            ),
            roadConstrainedDelivery: this.deliveryRouteNodeIds.length > 1,
            deliveryRouteNodeIds: [...this.deliveryRouteNodeIds],
            deliveryRoutePointCount: this.deliveryRoute.length,
            deliveryCurvedLaneRoute: Boolean(this.deliveryRouteMetadata?.curved),
            deliveryLaneOffset: Number((this.deliveryRouteMetadata?.laneOffset ?? 0).toFixed(3)),
            deliveryBridgeSampleCount: this.deliveryRouteMetadata?.bridgeSampleCount ?? 0,
            temperatureControlledTruck: Boolean(this.props.truck?.userData.temperatureControlled),
            crateCapacity: 6,
            remainingCrates: this.crateQueue.length,
            completedCrates: this.completedCrates,
            unloadMarker: this.unloadMarker.getDebugState(),
            deliveryDeparted: this.deliveryDeparted,
            deliveryReachedCity: this.deliveryReachedCity,
            homeDeliveryReady: this.homeDeliveryReady,
            homeDeliveryPrepared: this.homeDeliveryPrepared,
            waitingForHomeDeliveryTrigger: this.homeDeliveryPrepared && !this.deliveryDeparted,
            waitingForHandoffTrigger: this.deliveryReachedCity && !this.homeHandoffStarted,
            homeHandoffStarted: this.homeHandoffStarted,
            homeHandoffComplete: this.homeHandoffComplete,
            residentCount: this.actors.has('resident') ? 1 : 0,
            deliveryRewardAccepted: this.deliveryRewardAccepted,
            deliveryAttempts: this.deliveryAttempts,
            focusState: this.focusState,
            deliveryChoiceIndex: this.deliveryChoice?.index ?? null,
            deliveryInstructionLines: this.deliveryChoice?.instructions.lines ?? null,
            deliveryHandToCustomer: this.deliveryChoice?.instructions.handToCustomer ?? null,
            status: { ...this.status },
            actors: this.actorDebug(),
            dynamicObstacleCount: this.getDynamicObstacles().length,
            oneShot: true,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.statusIndicators?.remove('dc-delivery-instructions');
        const vehicleSource = this.vehicleSource;
        this.vehicleSource = null;
        this.unloadMarker.dispose();
        super.dispose();
        disposeObject(vehicleSource);
    }
}
