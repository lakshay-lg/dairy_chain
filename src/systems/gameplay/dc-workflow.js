import * as THREE from 'three';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';
import { RiggedCharacter } from '../../characters/rigged-character.js';

const PLAYER_RADIUS = 0.42;
const INTERIOR_FLOOR_Y = 1.22;
const EXTERIOR_START_DISTANCE = 28;
const CITY_POSITION = Object.freeze([-105, 0.04, -237]);
const EXTERIOR_RETURN_ANCHOR = 'COLD_STORAGE_EXTERIOR_RETURN_MAIN';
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
    deskCrate: new THREE.Vector3(9.6, 2.14, -4.72),
    coldGateOutside: point(1.85, -2.75),
    coldGateInside: point(0.15, -2.75),
    rackApproaches: Object.freeze([
        point(-9.15, -3.0),
        point(-9.15, -6.1),
        point(-4.15, -6.1),
        point(-4.15, -9.2),
    ]),
    rackPlacements: Object.freeze([
        new THREE.Vector3(-10.05, 1.53, -3.0),
        new THREE.Vector3(-10.05, 1.53, -6.1),
        new THREE.Vector3(-5.25, 1.53, -6.1),
        new THREE.Vector3(-5.25, 1.53, -9.2),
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
        this.character = new RiggedCharacter({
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
        this.setActive(true);
    }

    faceTowards(target, delta) {
        const heading = Math.atan2(
            target.x - this.root.position.x,
            target.z - this.root.position.z,
        );
        this.root.rotation.y = dampAngle(this.root.rotation.y, heading, 8, delta);
        return Math.abs(Math.atan2(
            Math.sin(heading - this.root.rotation.y),
            Math.cos(heading - this.root.rotation.y),
        ));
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
        _target.set(
            this.root.position.x + dx / distance * step,
            target.y,
            this.root.position.z + dz / distance * step,
        );
        if (!this.director.canActorMove(this, _target)) {
            this.moving = false;
            this.blocked = true;
            return false;
        }
        this.root.position.copy(_target);
        this.moving = true;
        this.blocked = false;
        return distance <= step + 0.08;
    }

    update(delta) {
        if (!this.active) return;
        const desired = this.moving
            ? (this.carrying ? 'CarryWalk' : 'Walk')
            : (this.carrying && this.action === 'Idle' ? 'CarryIdle' : this.action);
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
        this.character.dispose();
    }
}

class DCSequence {
    constructor(director, actor, stages, onComplete = null) {
        this.director = director;
        this.actor = actor;
        this.stages = stages;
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
            const reached = this.actor.moveTowards(target, stage.speed ?? 1.2, delta);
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
    constructor({ root, loader, propAssetUrl, hud = new DCWorkflowHUD(), timeScale = 1, groupName }) {
        this.root = root;
        this.loader = loader;
        this.propAssetUrl = propAssetUrl;
        this.hud = hud;
        this.timeScale = timeScale;
        this.group = new THREE.Group();
        this.group.name = groupName;
        this.group.userData.ignoreEditorSelection = true;
        this.root.add(this.group);
        this.source = null;
        this.actors = new Map();
        this.props = {};
        this.sequences = new Set();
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
        prop.scale.set(1, 1, 1);
        prop.visible = true;
    }

    detachToGroup(prop, position, rotation = null) {
        this.group.attach(prop);
        prop.position.copy(position);
        prop.rotation.set(0, 0, 0);
        if (rotation) prop.rotation.set(rotation.x, rotation.y, rotation.z);
        prop.scale.set(1, 1, 1);
        prop.visible = true;
    }

    canActorMove() {
        // Actor spacing is controlled by staggered starts and offset lanes. NPC
        // steering stays non-blocking so neither the shared dock gate nor a
        // player watching from the activation prompt can deadlock the scene.
        // Player movement still resolves against every actor and the truck.
        return true;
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
        return [...this.actors.values()]
            .map((actor) => actor.blocker())
            .filter((obstacle) => obstacle.enabled !== false);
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
    constructor(options) {
        super({ ...options, groupName: 'DC_INTERIOR_WORKFLOW_RUNTIME' });
        this.completedWorkerTrips = 0;
        this.completedDeliveryCycles = 0;
        this.operatorCrateReady = false;
        this.deliveryActive = false;
        this.deliveryCooldown = 0;
        this.productStates = [];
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
            for (let index = 0; index < 4; index += 1) this.startWorkerLoop(index, index * 1.9);
            this.deliveryCooldown = 4.5;
            this.setStatus('DC RECEIVING ACTIVE', 'Four workers are carrying filled crates from the main gate to cold-room racks.');
            return true;
        } catch (error) {
            console.error('[dc-workflow] failed to initialize interior workflow', error);
            this.setStatus('DISTRIBUTION CENTER', 'The logistics team or workflow props could not be loaded.');
            return false;
        }
    }

    buildRuntime() {
        for (let index = 0; index < 4; index += 1) {
            this.createActor(`worker${index + 1}`, {
                profile: 'worker',
                position: INTERIOR.gate.clone().add(new THREE.Vector3((index - 1.5) * 0.42, 0, 0.45)),
                palette: { accent: index % 2 ? 0xf0aa35 : 0x35b8c8 },
            });
            this.addProp(`workerCrate${index + 1}`, PROP_NAMES.crate);
        }

        const operator1 = this.createActor('operator1Female', {
            profile: 'supervisor',
            position: INTERIOR.operator1,
            palette: { topSecondary: 0x236a76, accent: 0xe8a23d },
        });
        operator1.root.rotation.y = Math.PI;
        operator1.action = 'Sit';

        const operator2 = this.createActor('operator2Male', {
            profile: 'technician',
            position: INTERIOR.operator2,
            palette: { topSecondary: 0x2b6688, accent: 0x36b5a5 },
        });
        operator2.root.rotation.y = Math.PI;
        operator2.action = 'Sit';

        const delivery = this.createActor('deliveryBoy', {
            profile: 'buddy',
            position: INTERIOR.gate.clone().add(new THREE.Vector3(0.65, 0, 0.6)),
            radius: 0.4,
            palette: { top: 0xf19a35, topSecondary: 0x24596d, accent: 0xf0c64f },
        });
        delivery.setActive(false);

        const scanner = this.addProp('scanner', PROP_NAMES.scanner, INTERIOR.scanner);
        scanner.rotation.y = Math.PI;
        this.addProp('retrievalCrate', PROP_NAMES.crate).visible = false;
        this.addProp('deliveryBag', PROP_NAMES.bag).visible = false;
        this.addProp('phone', PROP_NAMES.phone).visible = false;
        this.productStates = PROP_NAMES.products.map((name, index) => {
            const prop = this.addProp(`product${index + 1}`, name);
            prop.visible = false;
            return { prop, desk: INTERIOR.deskProductPositions[index] };
        });
    }

    workerPath(index) {
        const offset = (index - 1.5) * 0.32;
        const rack = INTERIOR.rackApproaches[index];
        return [
            point(7.3 + offset, 5.25),
            point(5.4 + offset, 3.9),
            point(3.1 + offset, 1.25),
            point(1.85, -1.65 + offset),
            INTERIOR.coldGateOutside,
            INTERIOR.coldGateInside,
            point(rack.x * 0.52, rack.z),
            rack,
        ];
    }

    attachWorkerCrate(index) {
        const actor = this.actors.get(`worker${index + 1}`);
        const crate = this.props[`workerCrate${index + 1}`];
        this.attachToActor(actor, crate, new THREE.Vector3(0, 1.02, 0.5));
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
        const rackPlacement = INTERIOR.rackPlacements[index];
        const sequence = new DCSequence(this, actor, [
            { kind: 'wait', duration: delay, carrying: true },
            { kind: 'move', path: inbound, speed: 1.16, carrying: true },
            {
                kind: 'wait', duration: 1.0, carrying: true, pose: 'Work', faceTarget: rackPlacement,
                onEnd: () => {
                    this.detachToGroup(crate, rackPlacement, new THREE.Euler(0, Math.PI / 2, 0));
                    actor.carrying = false;
                },
            },
            { kind: 'wait', duration: 1.2, pose: 'Work', faceTarget: rackPlacement },
            { kind: 'move', path: outbound, speed: 1.28 },
            { kind: 'wait', duration: 2.5 + index * 0.35 },
        ], () => {
            this.completedWorkerTrips += 1;
            this.startWorkerLoop(index, 0);
        });
        this.sequences.add(sequence);
    }

    operatorRetrievalPath() {
        return [
            point(9.15, -5.4),
            point(7.45, -4.2),
            point(5.1, -3.2),
            INTERIOR.coldGateOutside,
            INTERIOR.coldGateInside,
            point(-2.2, -3.2),
            point(-4.15, -6.1),
        ];
    }

    startOperatorRetrieval() {
        const actor = this.actors.get('operator2Male');
        const crate = this.props.retrievalCrate;
        this.operatorCrateReady = false;
        const inbound = this.operatorRetrievalPath();
        const outbound = [...inbound].reverse();
        const sequence = new DCSequence(this, actor, [
            {
                kind: 'move', path: inbound, speed: 1.28,
                label: 'OPERATOR 2 • COLD-ROOM PICK',
                detail: 'The male desk operator is retrieving the delivery order from cold storage.',
            },
            {
                kind: 'wait', duration: 0.9, pose: 'Work', faceTarget: INTERIOR.rackPlacements[2],
                onEnd: () => this.attachToActor(actor, crate, new THREE.Vector3(0, 1.02, 0.5)),
            },
            { kind: 'move', path: outbound, speed: 1.14, carrying: true },
            { kind: 'move', path: [point(9.2, -5.2)], speed: 1.05, carrying: true },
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
        if (this.deliveryActive || this.disposed) return;
        this.deliveryActive = true;
        this.operatorCrateReady = false;
        const delivery = this.actors.get('deliveryBoy');
        const operator1 = this.actors.get('operator1Female');
        const operator2 = this.actors.get('operator2Male');
        const bag = this.props.deliveryBag;
        const phone = this.props.phone;
        const crate = this.props.retrievalCrate;

        delivery.reset(INTERIOR.gate.clone().add(new THREE.Vector3(0.65, 0, 0.65)), Math.PI);
        operator1.reset(INTERIOR.operator1, Math.PI);
        operator1.action = 'Sit';
        operator2.reset(INTERIOR.operator2, Math.PI);
        operator2.action = 'Sit';
        crate.visible = false;
        phone.visible = false;
        this.attachToActor(delivery, bag, new THREE.Vector3(-0.43, 0.68, -0.08));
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
            },
            ...this.productStates.map((state, index) => this.productTransferStage(state, index, true)),
            {
                kind: 'wait', duration: 0.7, pose: 'CarryIdle', carrying: true,
                label: 'DELIVERY BAG PACKED',
                detail: 'All products are secured in the insulated delivery bag.',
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
            this.deliveryCooldown = 8;
            this.setStatus('DC RECEIVING ACTIVE', 'Workers continue placing incoming filled crates onto cold-room racks.');
        });
        this.sequences.add(sequence);
    }

    update(delta, playerPosition) {
        if (this.disposed) return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        this.updatePlayerLocal(playerPosition);
        this.updateSequences(dt);
        this.updateActors(dt);
        if (this.ready && !this.deliveryActive) {
            this.deliveryCooldown -= dt;
            if (this.deliveryCooldown <= 0) this.startDeliveryCycle();
        }
    }

    getDebugState() {
        return {
            mode: 'interior',
            ready: this.ready,
            propsLoaded: Boolean(this.source),
            workerCount: [...this.actors.keys()].filter((id) => id.startsWith('worker')).length,
            deskOperators: { female: 1, male: 1 },
            deliveryBoyCount: this.actors.has('deliveryBoy') ? 1 : 0,
            completedWorkerTrips: this.completedWorkerTrips,
            completedDeliveryCycles: this.completedDeliveryCycles,
            deliveryActive: this.deliveryActive,
            operatorCrateReady: this.operatorCrateReady,
            productCount: this.productStates.length,
            mixedProducts: ['milk', 'yogurt', 'butter', 'cheese', 'lassi'],
            status: { ...this.status },
            actors: this.actorDebug(),
            dynamicObstacleCount: this.getDynamicObstacles().length,
        };
    }
}

export class DCExteriorWorkflowDirector extends DCBaseDirector {
    constructor({ onCityDeparture = null, ...options }) {
        super({ ...options, groupName: 'DC_EXTERIOR_WORKFLOW_RUNTIME' });
        this.onCityDeparture = onCityDeparture;
        this.installed = false;
        this.started = false;
        this.completedCrates = 0;
        this.deliveryDeparted = false;
        this.deliveryReachedCity = false;
        this.crateQueue = [];
        this.gate = null;
        this.hud.hide();
    }

    async init() {
        try {
            const gltf = await this.loader.loadAsync(this.propAssetUrl);
            if (this.disposed) return false;
            this.source = gltf.scene;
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

        const truck = this.addProp('truck', PROP_NAMES.truck, exteriorPoint(0, 5.0));
        for (let index = 0; index < 6; index += 1) {
            const crate = this.addProp(`truckCrate${index + 1}`, PROP_NAMES.crate);
            const row = Math.floor(index / 2) + 1;
            const side = index % 2 + 1;
            const slot = truck.getObjectByName(`DC_TRUCK_CRATE_SLOT_${row}_${side}`);
            if (!slot) throw new Error(`[dc-workflow] truck slot ${row}_${side} is missing`);
            slot.add(crate);
            crate.position.set(0, 0, 0);
            crate.rotation.set(0, 0, 0);
            this.crateQueue.push(crate);
        }

        for (let index = 0; index < 4; index += 1) {
            const actor = this.createActor(`unloader${index + 1}`, {
                profile: 'worker',
                position: exteriorPoint((index - 1.5) * 0.45, -1.4),
                palette: { accent: index % 2 ? 0xf0aa35 : 0x35b8c8 },
            });
            actor.root.rotation.y = 0;
        }
        const delivery = this.createActor('cityDeliveryBoy', {
            profile: 'buddy',
            position: exteriorPoint(2.4, 7.4),
            radius: 0.4,
            palette: { top: 0xf19a35, topSecondary: 0x24596d, accent: 0xf0c64f },
        });
        const bag = this.addProp('cityDeliveryBag', PROP_NAMES.bag);
        this.attachToActor(delivery, bag, new THREE.Vector3(-0.43, 0.68, -0.08));
        delivery.carrying = true;

        this.installed = true;
        this.ready = true;
        this.startCityDeparture();
        return true;
    }

    cityLocalPosition() {
        _world.fromArray(CITY_POSITION);
        this.root.localToWorld(_world);
        return this.group.worldToLocal(_world.clone());
    }

    startCityDeparture() {
        const actor = this.actors.get('cityDeliveryBoy');
        const city = this.cityLocalPosition();
        city.y = 0;
        const route = [
            exteriorPoint(2.4, 7.4),
            exteriorPoint(7, 5),
            exteriorPoint(18, -3),
            exteriorPoint(42, -24),
            city,
        ];
        const sequence = new DCSequence(this, actor, [
            { kind: 'wait', duration: 1.6, carrying: true },
            { kind: 'move', path: route, speed: 5.2, carrying: true },
        ], () => {
            actor.setActive(false);
            this.deliveryReachedCity = true;
        });
        this.deliveryDeparted = true;
        this.sequences.add(sequence);
    }

    startUnloader(index, delay = 0) {
        const actor = this.actors.get(`unloader${index + 1}`);
        if (!actor || !this.crateQueue.length) return;
        // Reserve the crate now so several returning workers cannot claim the
        // same final queue entry before any of them reaches the truck.
        const reservedCrate = this.crateQueue.shift();
        actor.reset(exteriorPoint((index - 1.5) * 0.45, -1.4), 0);
        const truckSide = exteriorPoint(index % 2 ? 1.65 : -1.65, 4.1 - Math.floor(index / 2) * 1.0);
        const sequence = new DCSequence(this, actor, [
            { kind: 'wait', duration: delay },
            { kind: 'move', path: [exteriorPoint((index - 1.5) * 0.45, 0), truckSide], speed: 1.25 },
            {
                kind: 'wait', duration: 0.8, pose: 'Work', faceTarget: exteriorPoint(0, 4.5),
                onEnd: () => {
                    this.attachToActor(actor, reservedCrate, new THREE.Vector3(0, 1.02, 0.5));
                    actor.carrying = true;
                },
            },
            { kind: 'move', path: [exteriorPoint((index - 1.5) * 0.45, 0), exteriorPoint((index - 1.5) * 0.45, -3.4)], speed: 1.16, carrying: true },
            {
                kind: 'wait', duration: 0.7, carrying: true,
                onEnd: () => {
                    reservedCrate.visible = false;
                    actor.carrying = false;
                    this.completedCrates += 1;
                },
            },
        ], () => {
            actor.setActive(false);
            if (this.crateQueue.length) this.startUnloader(index, 1.2);
            else if (this.completedCrates >= 6) {
                this.setStatus('DC UNLOADING COMPLETE', 'All six filled crates have moved from the flatbed into cold storage.');
            }
        });
        this.sequences.add(sequence);
    }

    beginUnloading() {
        if (this.started) return;
        this.started = true;
        if (typeof this.onCityDeparture === 'function') {
            _world.fromArray(CITY_POSITION);
            this.root.localToWorld(_world);
            this.onCityDeparture(_world.clone());
        }
        this.setStatus('DC OUTSIDE • UNLOADING', 'Four workers are collecting filled crates from the flatbed one by one.');
        for (let index = 0; index < 4; index += 1) this.startUnloader(index, index * 1.35);
    }

    update(delta, playerPosition) {
        if (this.disposed) return;
        if (!this.installed && !this.installAtGate()) return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        this.updatePlayerLocal(playerPosition);
        if (!this.started && this.localPlayer.length() <= EXTERIOR_START_DISTANCE) this.beginUnloading();
        this.updateSequences(dt);
        this.updateActors(dt);
    }

    getDynamicObstacles() {
        const obstacles = super.getDynamicObstacles();
        if (this.installed && this.props.truck?.visible) {
            this.props.truck.getWorldPosition(_world);
            obstacles.push({ id: 'dc-flatbed-truck', x: _world.x, z: _world.z, radius: 3.2 });
        }
        return obstacles;
    }

    getDebugState() {
        return {
            mode: 'exterior',
            ready: this.ready,
            propsLoaded: Boolean(this.source),
            installed: this.installed,
            started: this.started,
            workerCount: [...this.actors.keys()].filter((id) => id.startsWith('unloader')).length,
            deliveryBoyCount: this.actors.has('cityDeliveryBoy') ? 1 : 0,
            crateCapacity: 6,
            remainingCrates: this.crateQueue.length,
            completedCrates: this.completedCrates,
            deliveryDeparted: this.deliveryDeparted,
            deliveryReachedCity: this.deliveryReachedCity,
            cityPosition: [...CITY_POSITION],
            status: { ...this.status },
            actors: this.actorDebug(),
            dynamicObstacleCount: this.getDynamicObstacles().length,
        };
    }
}
