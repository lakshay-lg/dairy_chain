import * as THREE from 'three';
import { registerNavigationPoints, registerNavigationSequence, navigationHeading } from './npc-navigation.js';
import { resolveCircleMovementXZ } from '../../core/dynamic-obstacles.js';
import { RiggedCharacter } from '../../characters/rigged-character.js';
import { NarrationPlayer } from './narration-player.js';

export const MCC_NARRATION_CAPTIONS = Object.freeze([
    'Welcome to the Milk Collection Centre, where milk from individual farmers is received, tested, and prepared for onward transportation.',
    'The weight of the received milk is recorded first.',
    'Once the weighing is successfully completed, milk samples are collected for quality testing.',
    'Each milk sample undergoes a sensory evaluation, followed by detailed analysis using a Milk Analyzer.',
    "The sensory evaluation includes checking the milk's smell, taste, and colour.",
    'The Milk Analyzer extracts key milk quality parameters, helping detect adulteration such as added water and thickening agents.',
    'Any milk that fails the quality checks is rejected at the collection centre itself.',
    'Once the milk is approved, it is transferred into the dump tank.',
    'Before further processing, the milk is filtered to remove any foreign particles.',
    'The filtered milk is then chilled using a Plate Heat Exchanger before being transferred to the Dispatch Silo.',
    'Once the milk collection cycle is complete, the collected milk is transported to the Processing Plant.',
]);

const FLOOR_Y = 0.64;
const COUNTER_FALLBACK_Y = 1.87;
const PLAYER_RADIUS = 0.42;
const UP = new THREE.Vector3(0, 1, 0);
const _worldPosition = new THREE.Vector3();
const _worldQuaternion = new THREE.Quaternion();
const _parentQuaternion = new THREE.Quaternion();
const _counterVertex = new THREE.Vector3();
const _anchorPosition = new THREE.Vector3();
const _streamStart = new THREE.Vector3();
const _streamEnd = new THREE.Vector3();
const _boundsCorner = new THREE.Vector3();

export const MCC_FARMERS_PER_DISPATCH = 3;
const DUMP_RIM_CLEARANCE = 0.12;
const MCC_TESTING_CHECKPOINTS = Object.freeze({
    sample: Object.freeze(['Tools ready', 'Composite sample', 'Sample split', 'Cup queued']),
    reception: Object.freeze(['Appearance', 'Taste', 'Smell', 'Temperature']),
    analyzer: Object.freeze(['Sample loaded', 'Analyze', 'Record result', 'Pass rack']),
    approval: Object.freeze(['Supervisor review', 'Approved']),
});
const MCC_TESTING_PHASES = Object.freeze(Object.keys(MCC_TESTING_CHECKPOINTS));

function createTestingCheckpointState() {
    return Object.fromEntries(MCC_TESTING_PHASES.map((phase) => [phase, {
        started: false,
        activeIndex: 0,
        completed: MCC_TESTING_CHECKPOINTS[phase].map(() => false),
    }]));
}

const point = (x, z, y = FLOOR_Y) => new THREE.Vector3(x, y, z);
const clamp01 = (value) => Math.max(0, Math.min(1, value));
const smooth = (value) => {
    const t = clamp01(value);
    return t * t * (3 - 2 * t);
};
const heldPose = (value, enterEnd = 0.18, exitStart = 0.82) => {
    const progress = clamp01(value);
    if (progress < enterEnd) return smooth(progress / enterEnd);
    if (progress > exitStart) return smooth((1 - progress) / (1 - exitStart));
    return 1;
};

const PATHS = Object.freeze({
    farmerToScale: Object.freeze([
        point(7.2, 6.25),
        point(6.25, 5.55),
        point(5.15, 4.85),
        point(4.35, 4.55),
    ]),
    farmerWait: Object.freeze([
        point(5.25, 4.75),
        point(5.85, 4.25),
    ]),
    farmerCollect: Object.freeze([
        point(5.2, 4.75),
        point(4.35, 4.55),
    ]),
    farmerToDump: Object.freeze([
        point(3.5, 5.05),
        point(2.15, 5.15),
        point(1.05, 4.85),
        point(0.55, 4.25),
    ]),
    farmerExit: Object.freeze([
        point(1.15, 5.15),
        point(3.4, 5.55),
        point(5.6, 5.65),
        point(7.15, 6.35),
        point(7.2, 7.15),
    ]),
    supervisorToIot: Object.freeze([
        point(5.15, -5.0),
        point(3.2, -4.3),
        point(1.6, -2.7),
        point(1.3, 0.2),
        point(1.25, 4.65),
        point(-1.35, 5.75),
    ]),
    supervisorFromIot: Object.freeze([
        point(1.25, 4.65),
        point(1.3, 0.2),
        point(1.6, -2.7),
        point(3.2, -4.3),
        point(5.15, -5.0),
        point(6.35, -5.12),
    ]),
    technician1ToSample: Object.freeze([
        point(3.8, -1.65),
        point(2.45, -1.55),
        point(1.65, -0.65),
        point(1.65, 1.6),
        point(2.45, 2.8),
        point(3.25, 3.35),
    ]),
    technician1Home: Object.freeze([
        point(2.45, 2.8),
        point(1.65, 1.6),
        point(1.65, -0.65),
        point(2.45, -1.55),
        point(3.8, -1.65),
    ]),
    technician1ToRack: Object.freeze([
        point(4.55, -1.28),
        point(5.45, -1.18),
        point(6.15, -1.08),
    ]),
    technician1ToInspection: Object.freeze([
        point(5.45, -1.18),
        point(4.72, -1.1),
    ]),
    technician1ReturnHome: Object.freeze([
        point(4.35, -1.25),
        point(3.8, -1.65),
    ]),
    technician2ToRack: Object.freeze([
        point(6.9, -4.0),
        point(7.1, -3.25),
        point(7.15, -2.2),
        point(7.0, -1.35),
        point(6.55, -1.08),
    ]),
    technician2ToAnalyzer: Object.freeze([
        point(6.95, -1.3),
        point(7.15, -1.82),
    ]),
    technician2ToPassRack: Object.freeze([
        point(6.95, -1.3),
        point(6.55, -1.08),
    ]),
    technician2Home: Object.freeze([
        point(7.0, -1.35),
        point(7.15, -2.2),
        point(7.1, -3.25),
        point(6.9, -4.0),
    ]),
});

const PLACEMENTS = Object.freeze({
    technician1Home: point(3.8, -1.65),
    // Inside the L-counter. The return counter's inner face is x=7.775, so
    // this position and every Technician 2 waypoint remain on its clear side.
    technician2Home: point(6.9, -4.0),
    // The seated character root belongs at the centre of the chair seat.
    supervisor: point(6.35, -5.12),
    chair: point(6.35, -5.12),
    scaleTrolley: point(4.3, 3.35),
    samplingDock: new THREE.Vector3(3.35, COUNTER_FALLBACK_Y, -0.18),
    inspectionStation: new THREE.Vector3(4.72, COUNTER_FALLBACK_Y, -0.18),
    sampleRack: new THREE.Vector3(6.2, COUNTER_FALLBACK_Y, -0.18),
    analyzer: new THREE.Vector3(8.2, COUNTER_FALLBACK_Y, -1.82),
    rapidTestBay: new THREE.Vector3(8.2, COUNTER_FALLBACK_Y, -3.05),
    rinseWaste: new THREE.Vector3(8.2, COUNTER_FALLBACK_Y, -4.05),
    inspectionCupPrep: new THREE.Vector3(3.76, COUNTER_FALLBACK_Y, -0.1),
    analyzerCupPrep: new THREE.Vector3(3.98, COUNTER_FALLBACK_Y, -0.1),
    dispatchIot: new THREE.Vector3(-2.47, 1.79, 6.76),
    workflowStart: point(-0.6, -0.3),
});

const DUMP_TANK_FALLBACK = Object.freeze({
    center: new THREE.Vector3(-2.81, 1.22, 3.25),
    // The stainless opening is 5.213 x 3.267 m; retain a small wall gap.
    sizeX: 5.03,
    sizeZ: 3.09,
    // The dark basin floor is 3.708 x 2.218 m; retain the same gap there.
    bottomSizeX: 3.59,
    bottomSizeZ: 2.1,
    // The authored sloped shell is not perfectly concentric from floor to rim.
    topOffsetX: -0.058,
    topOffsetZ: -0.019,
    // MCC_LOD0_DUMP_REVISED_DARK tops out at y=1.212: that is the inner tank
    // floor, not the room floor. Start just above it to prevent a milk volume
    // from extending below the trough.
    minY: 1.22,
    // Current exports are measured at runtime. This fallback matches the
    // lowered stainless rim in the September 2026 MCC visual.
    maxY: 1.806,
    capacityCans: 3,
});

const TROUGH_TRIANGLE_CORNERS = Object.freeze([
    0, 2, 1, 0, 3, 2,
    4, 5, 6, 4, 6, 7,
    0, 1, 5, 0, 5, 4,
    1, 2, 6, 1, 6, 5,
    2, 3, 7, 2, 7, 6,
    3, 0, 4, 3, 4, 7,
]);

function createTroughVolumeGeometry() {
    const geometry = new THREE.BufferGeometry();
    // Non-indexed faces keep the horizontal liquid normal separate from the
    // sloped wall normals, avoiding the rounded/slab-like shading caused by
    // sharing the eight corner vertices.
    geometry.setAttribute(
        'position',
        new THREE.BufferAttribute(new Float32Array(TROUGH_TRIANGLE_CORNERS.length * 3), 3),
    );
    // One closed mesh, two surface treatments: opaque milk body on the bottom
    // and sides, glossy liquid material on the integrated top face.
    geometry.addGroup(0, 6, 0);
    geometry.addGroup(6, 6, 1);
    geometry.addGroup(12, 24, 0);
    geometry.getAttribute('position').setUsage(THREE.DynamicDrawUsage);
    return geometry;
}

function updateTroughVolumeGeometry(geometry, tank, level, height) {
    const topSizeX = THREE.MathUtils.lerp(tank.bottomSizeX, tank.sizeX, level);
    const topSizeZ = THREE.MathUtils.lerp(tank.bottomSizeZ, tank.sizeZ, level);
    const bottomX = tank.bottomSizeX / 2;
    const bottomZ = tank.bottomSizeZ / 2;
    const topX = topSizeX / 2;
    const topZ = topSizeZ / 2;
    const topCenterX = tank.topOffsetX * level;
    const topCenterZ = tank.topOffsetZ * level;
    const position = geometry.getAttribute('position');
    const corners = [
        [-bottomX, 0, -bottomZ], [bottomX, 0, -bottomZ],
        [bottomX, 0, bottomZ], [-bottomX, 0, bottomZ],
        [topCenterX - topX, height, topCenterZ - topZ],
        [topCenterX + topX, height, topCenterZ - topZ],
        [topCenterX + topX, height, topCenterZ + topZ],
        [topCenterX - topX, height, topCenterZ + topZ],
    ];
    TROUGH_TRIANGLE_CORNERS.forEach((cornerIndex, vertexIndex) => {
        position.setXYZ(vertexIndex, ...corners[cornerIndex]);
    });
    position.needsUpdate = true;
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    geometry.userData.currentHeight = height;
    return { topSizeX, topSizeZ };
}

function boundsInLocalSpace(object, localRoot) {
    if (!object || !localRoot) return null;
    object.updateWorldMatrix(true, true);
    localRoot.updateWorldMatrix(true, false);
    const world = new THREE.Box3().setFromObject(object);
    if (world.isEmpty()) return null;
    const local = new THREE.Box3().makeEmpty();
    for (const x of [world.min.x, world.max.x]) {
        for (const y of [world.min.y, world.max.y]) {
            for (const z of [world.min.z, world.max.z]) {
                _boundsCorner.set(x, y, z);
                localRoot.worldToLocal(_boundsCorner);
                local.expandByPoint(_boundsCorner);
            }
        }
    }
    return local;
}

function dampAngle(current, target, lambda, delta) {
    const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + difference * (1 - Math.exp(-lambda * delta));
}

function setShadows(root) {
    root.traverse((object) => {
        object.userData.ignoreCollision = true;
        object.userData.ignoreEditorSelection = true;
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
    });
}

function cloneNamed(source, name, cloneName = name) {
    const template = source.getObjectByName(name);
    if (!template) throw new Error(`[mcc-process] asset node missing: ${name}`);
    const clone = template.clone(true);
    clone.name = cloneName;
    clone.position.set(0, 0, 0);
    clone.rotation.set(0, 0, 0);
    clone.scale.set(1, 1, 1);
    setShadows(clone);
    return clone;
}

class MCCActor {
    constructor(director, root, prefix, radius = 0.38, character = null) {
        this.director = director;
        this.root = root;
        this.prefix = prefix;
        this.radius = radius;
        this.active = true;
        this.moving = false;
        this.blocked = false;
        this.action = 'idle';
        this.actionProgress = 0;
        this.walkTime = 0;
        this.seated = false;
        this.carrying = false;
        this.character = character;
        this.basePositions = new Map();
        this.joints = {};

        for (const suffix of [
            'HIPS', 'TORSO', 'HEAD',
            'SHOULDER_L', 'SHOULDER_R', 'ELBOW_L', 'ELBOW_R',
            'WRIST_L', 'WRIST_R', 'HIP_L', 'HIP_R', 'KNEE_L', 'KNEE_R',
        ]) {
            const object = root.getObjectByName(`${prefix}__${suffix}`);
            if (!object) continue;
            this.joints[suffix] = object;
            this.basePositions.set(suffix, object.position.clone());
        }
    }

    setActive(active) {
        this.active = Boolean(active);
        this.root.visible = this.active;
    }

    reset(position) {
        this.root.position.copy(position);
        this.root.rotation.set(0, 0, 0);
        this.moving = false;
        this.blocked = false;
        this.action = 'idle';
        this.actionProgress = 0;
        this.walkTime = 0;
        this.carrying = false;
    }

    moveTowards(target, speed, delta) {
        const dx = target.x - this.root.position.x;
        const dz = target.z - this.root.position.z;
        const distance = Math.hypot(dx, dz);
        if (distance < 0.035) {
            this.root.position.x = target.x;
            this.root.position.y = target.y;
            this.root.position.z = target.z;
            this.moving = false;
            return true;
        }

        const step = Math.min(distance, Math.max(0, speed) * delta);
        const next = new THREE.Vector3(
            this.root.position.x + dx / distance * step,
            this.root.position.y + (target.y - this.root.position.y) * step / distance,
            this.root.position.z + dz / distance * step,
        );
        if (!this.director.canActorMove(this, next)) {
            this.moving = false;
            this.blocked = true;
            return false;
        }

        this.blocked = false;
        this.moving = true;
        this.root.position.copy(next);
        const heading = navigationHeading(target, this.navigationHeading ?? Math.atan2(dx, dz));
        this.root.rotation.y = dampAngle(this.root.rotation.y, heading, 10, delta);
        return distance <= step + 0.04;
    }

    faceTowards(target, delta) {
        if (!target) return 0;
        const dx = target.x - this.root.position.x;
        const dz = target.z - this.root.position.z;
        if (Math.hypot(dx, dz) < 0.001) return 0;
        const heading = navigationHeading(target, this.navigationHeading ?? Math.atan2(dx, dz));
        this.root.rotation.y = dampAngle(this.root.rotation.y, heading, 12, delta);
        return Math.abs(Math.atan2(
            Math.sin(this.root.rotation.y - heading),
            Math.cos(this.root.rotation.y - heading),
        ));
    }

    jointTargets(time) {
        const targets = new Map();
        const set = (name, x = 0, y = 0, z = 0) => targets.set(name, { x, y, z });
        const pulse = Math.sin(Math.PI * clamp01(this.actionProgress));

        if (this.seated) {
            set('HIP_L', -1.34, 0, 0);
            set('HIP_R', -1.34, 0, 0);
            set('KNEE_L', 1.28, 0, 0);
            set('KNEE_R', 1.28, 0, 0);
            set('TORSO', 0.08, 0, 0);
            set('SHOULDER_L', -0.45, 0, -0.12);
            set('ELBOW_L', -0.85, 0, 0);
            set('SHOULDER_R', -0.35, 0, 0.12);
            set('ELBOW_R', -0.7, 0, 0);
        } else if (this.moving) {
            const gait = Math.sin(this.walkTime * 8.2);
            set('HIP_L', -gait * 0.58, 0, 0);
            set('HIP_R', gait * 0.58, 0, 0);
            set('KNEE_L', Math.max(0, gait) * 0.48, 0, 0);
            set('KNEE_R', Math.max(0, -gait) * 0.48, 0, 0);
            if (this.carrying) {
                set('SHOULDER_L', -0.72, 0, -0.08);
                set('SHOULDER_R', -0.72, 0, 0.08);
                set('ELBOW_L', -0.88, 0, 0);
                set('ELBOW_R', -0.88, 0, 0);
            } else {
                set('SHOULDER_L', gait * 0.52, 0, 0);
                set('SHOULDER_R', -gait * 0.52, 0, 0);
            }
        } else {
            const idle = Math.sin(time * 1.55) * 0.035;
            set('SHOULDER_L', idle, 0, 0);
            set('SHOULDER_R', -idle, 0, 0);
            set('HEAD', 0, Math.sin(time * 0.63) * 0.045, 0);
        }

        switch (this.action) {
            case 'weigh':
                set('TORSO', -0.12 * pulse, 0, 0);
                set('HEAD', 0.18 * pulse, -0.2 * pulse, 0);
                set('SHOULDER_R', -0.95 * pulse, 0, 0.12 * pulse);
                set('ELBOW_R', -0.72 * pulse, 0, 0);
                break;
            case 'sample': {
                const side = this.actionProgress < 0.52 ? 'L' : 'R';
                set('TORSO', -0.24 * pulse, 0, 0);
                set('HEAD', 0.22 * pulse, 0, 0);
                set(`SHOULDER_${side}`, -1.05 * pulse, 0, side === 'L' ? -0.15 : 0.15);
                set(`ELBOW_${side}`, -0.62 * pulse, 0, 0);
                break;
            }
            case 'transfer': {
                const hold = heldPose(this.actionProgress, 0.16, 0.9);
                set('TORSO', -0.13 * hold, 0, 0.04 * hold);
                set('HEAD', 0.2 * hold, -0.08 * hold, 0);
                set('SHOULDER_R', -1.24 * hold, 0, 0.24 * hold);
                set('ELBOW_R', -0.82 * hold, 0, 0);
                set('WRIST_R', 0, 0, -0.82 * hold);
                break;
            }
            case 'place':
            case 'pick':
                set('TORSO', -0.1 * pulse, 0, 0);
                set('SHOULDER_L', -0.92 * pulse, 0, -0.1 * pulse);
                set('SHOULDER_R', -0.92 * pulse, 0, 0.1 * pulse);
                set('ELBOW_L', -0.7 * pulse, 0, 0);
                set('ELBOW_R', -0.7 * pulse, 0, 0);
                break;
            case 'inspect':
            {
                const hold = heldPose(this.actionProgress, 0.18, 0.86);
                const turn = Math.sin(this.actionProgress * Math.PI * 2.5) * hold;
                set('TORSO', -0.06 * hold, 0, -0.05 * hold);
                set('HEAD', -0.16 * hold, -0.1 * hold, 0.13 * hold);
                set('SHOULDER_L', -1.78 * hold, 0, -0.24 * hold);
                set('ELBOW_L', -1.08 * hold, 0, 0.08 * hold);
                set('WRIST_L', -0.18 * hold, 0, turn * 0.5);
                break;
            }
            case 'smell':
            {
                const hold = heldPose(this.actionProgress, 0.16, 0.88);
                const sniffWindow = smooth((this.actionProgress - 0.28) / 0.12) *
                    (1 - smooth((this.actionProgress - 0.76) / 0.12));
                const sniff = Math.sin(this.actionProgress * Math.PI * 8) * sniffWindow;
                set('TORSO', 0.09 * hold + sniff * 0.018, 0, 0);
                set('HEAD', 0.25 * hold + sniff * 0.075, 0, -0.04 * hold);
                set('SHOULDER_L', -2.08 * hold, 0, -0.18 * hold);
                set('ELBOW_L', -1.32 * hold, 0, 0.06 * hold);
                set('WRIST_L', -0.12 * hold, 0, 0.14 * hold);
                break;
            }
            case 'temperature': {
                const hold = heldPose(this.actionProgress, 0.15, 0.9);
                set('TORSO', -0.16 * hold, 0, 0);
                set('HEAD', 0.28 * hold, -0.1 * hold, 0);
                set('SHOULDER_R', -1.2 * hold, 0, 0.12 * hold);
                set('ELBOW_R', -0.88 * hold, 0, 0);
                set('WRIST_R', -0.12 * hold, 0, 0.08 * hold);
                break;
            }
            case 'taste': {
                const active = heldPose(this.actionProgress, 0.14, 0.9);
                const lift = smooth((this.actionProgress - 0.3) / 0.18);
                const lower = smooth((this.actionProgress - 0.78) / 0.14);
                const atMouth = lift * (1 - lower);
                const tasteNod = Math.sin(this.actionProgress * Math.PI * 5) * atMouth * 0.035;
                // Keep the beaker on the worktop so the enlarged tasting
                // spoon has a clean silhouette: dip, lift to mouth, hold, and
                // lower. The left arm uses the same proven face-reaching arc
                // as the aroma test.
                set('SHOULDER_L', (-0.94 - atMouth * 1.14) * active, 0, -0.2 * active);
                set('ELBOW_L', (-0.52 - atMouth * 0.8) * active, 0, 0.06 * active);
                set('WRIST_L', -0.16 * active, 0, (-0.12 + atMouth * 0.36) * active);
                set('HEAD', 0.17 * atMouth + tasteNod, 0, 0);
                break;
            }
            case 'analyze':
                set('HEAD', 0.04, -0.14, 0);
                set('SHOULDER_L', -0.32, 0, 0);
                set('ELBOW_L', -0.55, 0, 0);
                break;
            case 'operate': {
                const hold = heldPose(this.actionProgress, 0.16, 0.82);
                set('TORSO', -0.1 * hold, 0, 0);
                set('HEAD', 0.04 * hold, -0.18 * hold, 0);
                set('SHOULDER_R', -1.08 * hold, 0, 0.08 * hold);
                set('ELBOW_R', -0.72 * hold, 0, 0);
                break;
            }
            case 'record': {
                const glance = heldPose(this.actionProgress, 0.12, 0.9);
                set('HEAD', 0.08 * glance, -0.22 * glance, 0);
                set('SHOULDER_L', -0.34 * glance, 0, -0.08 * glance);
                set('ELBOW_L', -0.58 * glance, 0, 0);
                break;
            }
            case 'approved':
                set('HEAD', Math.sin(this.actionProgress * Math.PI * 3) * 0.16 * pulse, 0, 0);
                set('SHOULDER_R', -0.48 * pulse, 0, 0.15 * pulse);
                break;
            case 'pour':
                set('TORSO', -0.18 * pulse, 0, 0);
                set('SHOULDER_L', -1.15 * pulse, 0, -0.18 * pulse);
                set('SHOULDER_R', -1.15 * pulse, 0, 0.18 * pulse);
                set('ELBOW_L', -0.55 * pulse, 0, 0);
                set('ELBOW_R', -0.55 * pulse, 0, 0);
                break;
            case 'supervise':
                set('HEAD', 0, Math.sin(time * 0.4) * 0.18, 0);
                break;
            default:
                break;
        }
        return targets;
    }

    updatePose(delta, time) {
        if (!this.active) return;
        if (this.moving) this.walkTime += delta;
        if (this.character) {
            const actionClips = {
                weigh: 'Work',
                sample: 'Work',
                transfer: 'CarryIdle',
                place: 'Work',
                pick: 'Work',
                inspect: 'Inspect',
                smell: 'Smell',
                temperature: 'Inspect',
                taste: 'Taste',
                analyze: 'Operate',
                operate: 'Operate',
                record: 'Operate',
                approved: 'Talk',
                pour: 'Pour',
                supervise: 'Sit',
            };
            let clip = this.seated
                ? 'Sit'
                : (this.moving ? (this.carrying ? 'CarryWalk' : 'Walk') : (this.carrying ? 'CarryIdle' : 'Idle'));
            let progress = null;
            if (!this.moving && actionClips[this.action]) {
                clip = actionClips[this.action];
                // The process director already owns exact stage timing. Drive
                // one-shot work poses from that normalized progress so hands,
                // beakers, streams, and analyzer events stay synchronized.
                if (!['supervise'].includes(this.action)) progress = this.actionProgress;
            }
            this.character.setAnimation(clip, { fade: 0.1, progress });
            this.character.update(delta);
            return;
        }
        const targets = this.jointTargets(time);
        for (const [name, joint] of Object.entries(this.joints)) {
            const target = targets.get(name) ?? { x: 0, y: 0, z: 0 };
            const alpha = 1 - Math.exp(-12 * delta);
            joint.rotation.x += (target.x - joint.rotation.x) * alpha;
            joint.rotation.y += (target.y - joint.rotation.y) * alpha;
            joint.rotation.z += (target.z - joint.rotation.z) * alpha;
            const base = this.basePositions.get(name);
            if (base) {
                joint.position.x += (base.x - joint.position.x) * alpha;
                joint.position.z += (base.z - joint.position.z) * alpha;
                const bob = name === 'HIPS' && this.moving ? Math.abs(Math.sin(this.walkTime * 8.2)) * 0.035 : 0;
                joint.position.y += (base.y + bob - joint.position.y) * alpha;
            }
        }
    }

    blocker() {
        this.root.getWorldPosition(_worldPosition);
        return {
            id: this.prefix,
            x: _worldPosition.x,
            z: _worldPosition.z,
            radius: this.radius,
            enabled: this.active && this.root.visible,
        };
    }
}

class MCCSequence {
    constructor(director, actor, stages, onComplete = null) {
        this.director = director;
        this.actor = actor;
        this.stages = stages;
        registerNavigationSequence(this);
        this.onComplete = onComplete;
        this.index = -1;
        this.stage = null;
        this.elapsed = 0;
        this.stageData = null;
        this.complete = false;
        this.advance();
    }

    advance() {
        if (this.stage?.onEnd) this.stage.onEnd(this.director, this.actor, this.stageData);
        this.index += 1;
        this.elapsed = 0;
        this.stageData = {};
        this.stage = this.stages[this.index] ?? null;
        if (!this.stage) {
            this.complete = true;
            this.actor.moving = false;
            this.actor.action = 'idle';
            this.actor.actionProgress = 0;
            this.onComplete?.();
            return;
        }
        this.actor.action = this.stage.pose ?? 'idle';
        this.actor.actionProgress = 0;
        this.actor.moving = false;
        this.stageData.waypoint = 0;
        this.stage.onStart?.(this.director, this.actor, this.stageData);
        if (this.stage.label) this.director.setStatus(this.stage.label, this.stage.detail ?? '');
    }

    update(delta) {
        if (this.complete || !this.stage) return;
        this.actor.moving = false;
        const stage = this.stage;
        const facingError = stage.faceTarget
            ? this.actor.faceTowards(stage.faceTarget, delta)
            : 0;
        // Finish the turn before advancing the action timer. This prevents a
        // colour, aroma, temperature, or analyzer pose from starting while
        // the actor is still carrying the heading of the preceding path leg.
        if (facingError > 0.04) {
            this.actor.actionProgress = 0;
            return;
        }

        if (stage.kind === 'condition') {
            this.actor.actionProgress = 0.5;
            stage.onUpdate?.(this.director, this.actor, 0.5, this.stageData);
            if (stage.test(this.director, this.actor)) this.advance();
            return;
        }

        if (stage.kind === 'move') {
            this.actor.carrying = Boolean(stage.carrying);
            const target = stage.path[this.stageData.waypoint];
            if (!target) {
                this.advance();
                return;
            }
            const reached = this.actor.moveTowards(target, stage.speed ?? 1.25, delta);
            stage.onUpdate?.(this.director, this.actor, 0, this.stageData);
            if (reached) {
                this.stageData.waypoint += 1;
                if (this.stageData.waypoint >= stage.path.length) this.advance();
            }
            return;
        }

        this.elapsed += delta;
        const duration = Math.max(0.001, stage.duration ?? 0.001);
        const progress = clamp01(this.elapsed / duration);
        this.actor.actionProgress = progress;
        stage.onUpdate?.(this.director, this.actor, progress, this.stageData);
        if (progress >= 1) this.advance();
    }
}

export class MCCProcessHUD {
    constructor() {
        this.element = document.createElement('div');
        this.element.id = 'mcc-process-hud';
        this.element.style.cssText = [
            'position:fixed', 'left:50%', 'top:max(18px, env(safe-area-inset-top))',
            'transform:translateX(-50%)', 'z-index:120', 'min-width:min(420px, calc(100vw - 32px))',
            'max-width:min(620px, calc(100vw - 32px))', 'padding:12px 18px',
            'border:1px solid rgba(132,224,214,.48)', 'border-radius:12px',
            'background:linear-gradient(135deg,rgba(8,25,31,.92),rgba(12,46,50,.88))',
            'box-shadow:0 10px 30px rgba(0,0,0,.32)', 'backdrop-filter:blur(8px)',
            'font-family:Inter,system-ui,sans-serif', 'color:#f5fffd', 'pointer-events:none',
            'opacity:0', 'transition:opacity .22s ease',
        ].join(';');
        this.element.innerHTML = '<div data-title style="font-size:13px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8ce6d8"></div><div data-detail style="font-size:13px;line-height:1.35;margin-top:3px;color:#d9efec"></div>';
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

export class MCCProcessDirector {
    constructor({
        root,
        loader,
        assetUrl,
        workstationAssetUrl,
        random = Math.random,
        hud = new MCCProcessHUD(),
        timeScale = 1,
        paceMultiplier = 1.28,
        autoStart = false,
        autoContinue = true,
        farmersPerDispatch = MCC_FARMERS_PER_DISPATCH,
        statusIndicators = null,
        onFarmerBatchComplete = null,
        onDispatchComplete = null,
        onCycleComplete = null,
        voiceBaseUrl = '/public/assets/audio/mcc-storyline',
        getVolume = () => 1,
        audioFactory = () => new Audio(),
    }) {
        this.root = root;
        this.loader = loader;
        registerNavigationPoints(this, { PATHS, PLACEMENTS });
        this.assetUrl = assetUrl;
        this.workstationAssetUrl = workstationAssetUrl;
        this.random = random;
        this.hud = hud;
        this.voiceBaseUrl = voiceBaseUrl;
        this.getVolume = getVolume;
        this.audioFactory = audioFactory;
        this.narration = null;
        this.pauseReasons = new Set();
        // One-time latches for narration pacing — unlike testingMilestones
        // (reset every farmer by startCycle()), these only ever flip once so
        // the voice-over's single pass through the whole process can't be
        // confused by a later farmer resetting the same state.
        this.narrationFlags = {
            weighingStarted: false,
            weighed: false,
            sampled: false,
            sensoryDone: false,
            analyzerDone: false,
            approved: false,
            dumped: false,
            filtering: false,
        };
        this.timeScale = timeScale;
        this.paceMultiplier = Math.max(0.1, Number(paceMultiplier) || 1.28);
        this.autoStart = Boolean(autoStart);
        this.autoContinue = Boolean(autoContinue);
        this.farmersPerDispatch = Math.max(2, Math.round(Number(farmersPerDispatch) || MCC_FARMERS_PER_DISPATCH));
        this.farmerDumpLoad = 1 / this.farmersPerDispatch;
        this.statusIndicators = statusIndicators;
        this.onFarmerBatchComplete = onFarmerBatchComplete;
        // Keep the former callback as an alias for consumers that still regard
        // one full tanker dispatch as an MCC cycle.
        this.onDispatchComplete = onDispatchComplete ?? onCycleComplete;
        this.group = new THREE.Group();
        this.group.name = 'MCC_PROCESS_RUNTIME';
        this.group.userData.ignoreEditorSelection = true;
        this.root.add(this.group);

        this.ready = false;
        this.disposed = false;
        this.loading = null;
        this.source = null;
        this.workstationSource = null;
        this.actors = new Map();
        this.sequences = new Set();
        this.props = {};
        this.cycleIndex = 0;
        this.completedCycles = 0;
        this.completedFarmerBatches = 0;
        this.currentDispatchBatchCount = 0;
        this.lastCompletedBatch = null;
        this.lastCompletedDispatch = null;
        this.containerCount = 0;
        this.activeFarmer = null;
        this.activeFarmerGender = null;
        this.tech1Complete = false;
        this.tech2Complete = false;
        this.approvalInProgress = false;
        this.testsComplete = false;
        this.testingMilestones = {
            sample: false,
            reception: false,
            analyzer: false,
            approval: false,
        };
        this.testingCheckpointState = createTestingCheckpointState();
        this.loopStarted = false;
        this.cycleCooldown = 0;
        this.trolleyAttached = false;
        this.time = 0;
        this.counterTopY = COUNTER_FALLBACK_Y;
        this.dumpMilkLevel = 0;
        this.dumpTank = {
            ...DUMP_TANK_FALLBACK,
            center: DUMP_TANK_FALLBACK.center.clone(),
        };
        this.dumpMilkSurfaceY = this.dumpTank.minY;
        this.collectionTankLevel = 0;
        this.collectionTransferStarted = false;
        this.collectionTransferComplete = false;
        this.batchTransferComplete = false;
        this.outboundTransferComplete = false;
        this.transferStage = 'idle';
        this.transferMotorActive = false;
        this.dispatchMotorActive = false;
        this.chilledPipeActive = false;
        this.chilledPipeMaterials = [];
        this.status = { title: 'MCC COLLECTION', detail: 'Preparing the collection team…' };
        this.hud.show(this.status.title, this.status.detail);
    }

    async init() {
        if (this.loading) return this.loading;
        this.loading = Promise.all([
            this.loader.loadAsync(this.assetUrl),
            this.loader.loadAsync(this.workstationAssetUrl),
        ])
            .then(([characters, workstation]) => {
                if (this.disposed) return false;
                this.source = characters.scene;
                this.workstationSource = workstation.scene;
                this.buildRuntime();
                this.ready = true;
                this.setStatus('MCC COLLECTION READY', 'Observe the collection lane to welcome the first farmer.');
                this.narration = new NarrationPlayer({
                    captions: MCC_NARRATION_CAPTIONS,
                    baseUrl: this.voiceBaseUrl,
                    hud: this.hud,
                    getVolume: this.getVolume,
                    audioFactory: this.audioFactory,
                    canAdvance: (cueIndex) => this.canAdvanceNarration(cueIndex),
                });
                this.narration.setPaused(this.pauseReasons.size > 0);
                this.narration.start();
                if (this.autoStart) this.startCycle();
                return true;
            })
            .catch((error) => {
                console.error('[mcc-process] failed to load MCC process assets', error);
                this.setStatus('MCC COLLECTION', 'The collection team or testing workstation could not be loaded.');
                return false;
            });
        return this.loading;
    }

    // Cue indexes follow MCCvoices.md. Hold only at the physical handoffs
    // that would otherwise let the voice announce a process step before its
    // visual — weighing, sampling, sensory checks, the analyzer, approval,
    // the pour into the dump tank, and the filter/PHE transfer into the
    // dispatch silo — has actually happened. Descriptive lines in between
    // stay uninterrupted, same as GPP's narration.
    canAdvanceNarration(cueIndex) {
        if (cueIndex === 0) return this.narrationFlags.weighingStarted;
        if (cueIndex === 1) return this.narrationFlags.weighed;
        if (cueIndex === 2) return this.narrationFlags.sampled;
        // No gate between the sensory-detail line and the analyzer line —
        // both testers run in parallel during "TESTING IN PROGRESS", and
        // holding here for the sensory milestone produced an audible dead
        // gap right as the analyzer testing line was coming up.
        if (cueIndex === 5) return this.narrationFlags.analyzerDone;
        if (cueIndex === 6) return this.narrationFlags.approved;
        if (cueIndex === 7) return this.narrationFlags.dumped;
        if (cueIndex === 8) return this.narrationFlags.filtering;
        if (cueIndex === 9) return this.batchTransferComplete;
        return true;
    }

    // Mirrors GPP's own pause-reason set: the caller's update(delta) already
    // passes delta=0 while any reason is active, which freezes every visual
    // sequence, but the narration's HTMLAudioElement plays in real wall-clock
    // time and doesn't care about delta — without this it kept talking right
    // through a paused screen. Multiple independent reasons (UI overlay, the
    // window losing visibility, etc.) can be active at once, so this counts
    // rather than just setting a flag.
    setPauseReason(reason, active) {
        const key = String(reason ?? '').trim();
        if (!key) throw new TypeError('An MCC pause reason is required.');
        if (active) this.pauseReasons.add(key);
        else this.pauseReasons.delete(key);
        this.narration?.setPaused(this.pauseReasons.size > 0);
    }

    resolveCounterTopY() {
        this.root.updateMatrixWorld(true);
        this.group.updateMatrixWorld(true);

        // LOD0 combines the counter top and tall privacy/equipment panels in
        // one mesh. Reading the whole bounding box would place samples on top
        // of those panels, so use only the stainless work-surface groups.
        const detailedCounter = this.root.getObjectByName('MCC_LOD0_L_COUNTER_STATIC');
        let detailedTop = -Infinity;
        detailedCounter?.traverse((mesh) => {
            if (!mesh.isMesh || !mesh.geometry?.attributes?.position) return;
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            const surfaceMaterialIndices = new Set(materials
                .map((material, index) => (/stainless/i.test(material?.name ?? '') ? index : -1))
                .filter((index) => index >= 0));
            if (!surfaceMaterialIndices.size) return;

            const position = mesh.geometry.attributes.position;
            const index = mesh.geometry.index;
            const groups = mesh.geometry.groups.length
                ? mesh.geometry.groups
                : [{ start: 0, count: index?.count ?? position.count, materialIndex: 0 }];
            for (const geometryGroup of groups) {
                if (!surfaceMaterialIndices.has(geometryGroup.materialIndex ?? 0)) continue;
                const end = geometryGroup.start + geometryGroup.count;
                for (let cursor = geometryGroup.start; cursor < end; cursor += 1) {
                    const vertexIndex = index ? index.getX(cursor) : cursor;
                    _counterVertex.fromBufferAttribute(position, vertexIndex);
                    mesh.localToWorld(_counterVertex);
                    this.group.worldToLocal(_counterVertex);
                    detailedTop = Math.max(detailedTop, _counterVertex.y);
                }
            }
        });
        if (Number.isFinite(detailedTop)) return detailedTop + 0.012;

        return COUNTER_FALLBACK_Y;
    }

    onCounter(position, offset = 0) {
        return position.clone().setY(this.counterTopY + offset);
    }

    resolveDumpTankDimensions() {
        const floor = boundsInLocalSpace(
            this.root.getObjectByName('MCC_LOD0_DUMP_REVISED_DARK'),
            this.group,
        );
        const shell = boundsInLocalSpace(
            this.root.getObjectByName('MCC_LOD0_DUMP_REVISED_SS'),
            this.group,
        );
        if (!floor || !shell) return this.dumpTank;

        const floorSize = floor.getSize(new THREE.Vector3());
        const shellSize = shell.getSize(new THREE.Vector3());
        const floorCenter = floor.getCenter(new THREE.Vector3());
        const shellCenter = shell.getCenter(new THREE.Vector3());
        const minY = floor.max.y + 0.008;
        const maxY = Math.max(minY + 0.12, shell.max.y - DUMP_RIM_CLEARANCE);
        this.dumpTank = {
            center: new THREE.Vector3(floorCenter.x, minY, floorCenter.z),
            sizeX: Math.max(0.25, shellSize.x - 0.18),
            sizeZ: Math.max(0.25, shellSize.z - 0.18),
            bottomSizeX: Math.max(0.2, floorSize.x - 0.12),
            bottomSizeZ: Math.max(0.2, floorSize.z - 0.12),
            topOffsetX: shellCenter.x - floorCenter.x,
            topOffsetZ: shellCenter.z - floorCenter.z,
            minY,
            maxY,
            capacityCans: DUMP_TANK_FALLBACK.capacityCans,
            measuredFromVisual: true,
        };
        this.dumpMilkSurfaceY = minY;
        return this.dumpTank;
    }

    buildRuntime() {
        this.counterTopY = this.resolveCounterTopY();
        this.resolveDumpTankDimensions();

        const makeActor = (id, prefix, position, radius = 0.38, profile = 'technician') => {
            const character = new RiggedCharacter({
                name: `MCC_RUNTIME_${id}`,
                profile,
            });
            const root = character.group;
            this.group.add(root);
            root.position.copy(position);
            const actor = new MCCActor(this, root, prefix, radius, character);
            this.actors.set(id, actor);
            return actor;
        };

        const farmerMale = makeActor(
            'farmerMale',
            'MCC_FARMER_MALE',
            point(7.2, 7.15),
            0.4,
            'mccFarmerMale',
        );
        const farmerFemale = makeActor(
            'farmerFemale',
            'MCC_FARMER_FEMALE',
            point(7.2, 7.15),
            0.4,
            'mccFarmerFemale',
        );
        farmerMale.setActive(false);
        farmerFemale.setActive(false);

        const technician1 = makeActor(
            'technician1',
            'MCC_TECHNICIAN_1',
            PLACEMENTS.technician1Home,
            0.38,
            'technician',
        );
        technician1.root.rotation.y = 0.08;
        const technician2 = makeActor(
            'technician2',
            'MCC_TECHNICIAN_2',
            PLACEMENTS.technician2Home,
            0.38,
            'technician',
        );
        technician2.root.rotation.y = Math.PI / 2;
        const supervisor = makeActor(
            'supervisor',
            'MCC_SUPERVISOR',
            PLACEMENTS.supervisor,
            0.42,
            'supervisor',
        );
        supervisor.seated = true;
        supervisor.action = 'supervise';
        supervisor.actionProgress = 0.5;
        supervisor.root.rotation.y = -0.38;

        const addProp = (id, template, position = new THREE.Vector3()) => {
            const prop = cloneNamed(this.source, template, `MCC_RUNTIME_${id}`);
            prop.position.copy(position);
            this.group.add(prop);
            this.props[id] = prop;
            return prop;
        };

        addProp('chair', 'MCC_PROP_SUPERVISOR_CHAIR__ROOT', PLACEMENTS.chair).rotation.y = -0.38;
        addProp('trolley', 'MCC_PROP_CAN_TROLLEY__ROOT', point(7.2, 6.3));
        for (let index = 0; index < 3; index += 1) {
            addProp(`can${index}`, 'MCC_PROP_MILK_CAN__ROOT');
        }

        const addWorkstationProp = (id, template, position = new THREE.Vector3()) => {
            const prop = cloneNamed(this.workstationSource, template, `MCC_RUNTIME_${id}`);
            prop.position.copy(position);
            this.group.add(prop);
            this.props[id] = prop;
            return prop;
        };

        const samplingDock = addWorkstationProp(
            'samplingDock',
            'MCC_PROP_SAMPLING_DOCK_V2__ROOT',
            this.onCounter(PLACEMENTS.samplingDock),
        );
        samplingDock.rotation.y = Math.PI;
        const inspectionStation = addWorkstationProp(
            'inspectionStation',
            'MCC_PROP_INSPECTION_STATION_V2__ROOT',
            this.onCounter(PLACEMENTS.inspectionStation),
        );
        inspectionStation.rotation.y = Math.PI;
        const sampleRack = addWorkstationProp(
            'sampleRack',
            'MCC_PROP_SAMPLE_RACK_V2__ROOT',
            this.onCounter(PLACEMENTS.sampleRack),
        );
        sampleRack.rotation.y = Math.PI;
        const analyzer = addWorkstationProp(
            'analyzer',
            'MCC_PROP_MILK_ANALYZER_V2__ROOT',
            this.onCounter(PLACEMENTS.analyzer),
        );
        analyzer.rotation.y = Math.PI / 2;
        // Permanent certification badge, not a live analyzer-state readout —
        // always shown regardless of the analyzer's current test cycle.
        // maxDistance is generous enough to be reachable from anywhere in the
        // MCC interior; occlusion (built into WorldStatusIndicatorSystem)
        // hides it behind walls instead of a tight distance cutoff.
        this.statusIndicators?.set('mcc-analyzer-quality', {
            anchor: analyzer,
            visible: true,
            kind: 'shield-badge',
            size: 'compact',
            title: 'Quality Assured',
            offsetY: 1.15,
            maxDistance: 60,
        });
        const rapidTestBay = addWorkstationProp(
            'rapidTestBay',
            'MCC_PROP_RAPID_TEST_BAY_V2__ROOT',
            this.onCounter(PLACEMENTS.rapidTestBay),
        );
        rapidTestBay.rotation.y = Math.PI / 2;
        const rinseWaste = addWorkstationProp(
            'rinseWaste',
            'MCC_PROP_RINSE_WASTE_STATION_V2__ROOT',
            this.onCounter(PLACEMENTS.rinseWaste),
        );
        rinseWaste.rotation.y = Math.PI / 2;

        const inspectionCup = addWorkstationProp('inspectionCup', 'MCC_PROP_SAMPLE_CUP_V2__ROOT');
        const analyzerCup = addWorkstationProp('analyzerCup', 'MCC_PROP_SAMPLE_CUP_V2__ROOT');
        addWorkstationProp('compositeJug', 'MCC_PROP_COMPOSITE_JUG_V2__ROOT');
        addWorkstationProp('sampleDipper', 'MCC_PROP_SAMPLE_DIPPER_V2__ROOT');
        addWorkstationProp('thermometer', 'MCC_PROP_THERMOMETER_V2__ROOT');
        this.setSampleCupFilled(inspectionCup, false);
        this.setSampleCupFilled(analyzerCup, false);

        for (const name of ['STATUS_MCC_ANALYZER_V2_TESTING', 'STATUS_MCC_ANALYZER_V2_PASS']) {
            const light = analyzer.getObjectByName(name);
            if (!light?.material) continue;
            light.material = light.material.clone();
            this.props[name.endsWith('TESTING') ? 'analyzerTestingLight' : 'analyzerPassLight'] = light;
        }
        const inspectionLight = this.props.inspectionStation.getObjectByName('MCC_PROP_INSPECTION_STATION_V2__LIGHT_STRIP');
        if (inspectionLight?.material) {
            inspectionLight.material = inspectionLight.material.clone();
            this.props.inspectionLight = inspectionLight;
        }

        const makeStream = (name, radius, opacity) => {
            const material = new THREE.MeshStandardMaterial({
                color: 0xf7f8e9,
                emissive: 0x262718,
                emissiveIntensity: 0.12,
                roughness: 0.28,
                transparent: true,
                opacity,
            });
            const stream = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.72, radius, 1, 10), material);
            stream.name = name;
            stream.visible = false;
            stream.userData.ignoreCollision = true;
            this.group.add(stream);
            return stream;
        };
        this.props.milkStream = makeStream('MCC_RUNTIME_MILK_STREAM', 0.045, 0.9);
        this.props.sampleStream = makeStream('MCC_RUNTIME_SAMPLE_STREAM', 0.016, 0.86);

        const dumpMilkVisual = new THREE.Group();
        const dumpTank = this.dumpTank;
        dumpMilkVisual.name = 'MCC_RUNTIME_DUMP_TANK_MILK_VISUAL';
        dumpMilkVisual.userData.ignoreCollision = true;

        const dumpMilkVolume = new THREE.Mesh(
            createTroughVolumeGeometry(),
            [
                new THREE.MeshPhysicalMaterial({
                    color: 0xf8f2cf,
                    emissive: 0x34321f,
                    emissiveIntensity: 0.14,
                    roughness: 0.34,
                    transparent: true,
                    opacity: 0.88,
                    side: THREE.DoubleSide,
                }),
                new THREE.MeshPhysicalMaterial({
                    color: 0xfffde7,
                    emissive: 0x5a5737,
                    emissiveIntensity: 0.28,
                    roughness: 0.18,
                    clearcoat: 0.55,
                    clearcoatRoughness: 0.14,
                    transparent: true,
                    opacity: 0.98,
                    side: THREE.DoubleSide,
                }),
            ],
        );
        dumpMilkVolume.name = 'MCC_RUNTIME_DUMP_TANK_MILK_VOLUME';
        dumpMilkVolume.position.set(dumpTank.center.x, dumpTank.minY, dumpTank.center.z);
        dumpMilkVolume.visible = false;
        dumpMilkVolume.userData.ignoreCollision = true;

        const halfX = dumpTank.sizeX / 2;
        const halfZ = dumpTank.sizeZ / 2;
        const foamGeometry = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-halfX, 0, -halfZ),
            new THREE.Vector3(halfX, 0, -halfZ),
            new THREE.Vector3(halfX, 0, halfZ),
            new THREE.Vector3(-halfX, 0, halfZ),
        ]);
        const dumpMilkFoam = new THREE.LineLoop(
            foamGeometry,
            new THREE.LineBasicMaterial({
                color: 0xffffff,
                transparent: true,
                opacity: 0.72,
                depthWrite: false,
            }),
        );
        dumpMilkFoam.name = 'MCC_RUNTIME_DUMP_TANK_FOAM_EDGE';
        dumpMilkFoam.position.set(dumpTank.center.x, dumpTank.minY, dumpTank.center.z);
        dumpMilkFoam.visible = false;
        dumpMilkFoam.renderOrder = 3;
        dumpMilkFoam.userData.ignoreCollision = true;

        const dumpMilkRipples = Array.from({ length: 3 }, (_, index) => {
            const ripple = new THREE.Mesh(
                new THREE.RingGeometry(0.13, 0.18, 28),
                new THREE.MeshBasicMaterial({
                    color: 0xffffff,
                    side: THREE.DoubleSide,
                    transparent: true,
                    opacity: 0,
                    depthWrite: false,
                }),
            );
            ripple.name = `MCC_RUNTIME_DUMP_TANK_RIPPLE_${index + 1}`;
            ripple.rotation.x = -Math.PI / 2;
            ripple.visible = false;
            ripple.renderOrder = 4;
            ripple.userData.ignoreCollision = true;
            return ripple;
        });

        dumpMilkVisual.add(dumpMilkVolume, dumpMilkFoam, ...dumpMilkRipples);
        this.group.add(dumpMilkVisual);
        this.props.dumpMilkVisual = dumpMilkVisual;
        // Backward-compatible handle now points to the complete liquid body;
        // there is deliberately no separate floating surface slab.
        this.props.dumpMilk = dumpMilkVolume;
        this.props.dumpMilkVolume = dumpMilkVolume;
        this.props.dumpMilkFoam = dumpMilkFoam;
        this.props.dumpMilkRipples = dumpMilkRipples;

        this.setAnalyzerState('ready');
        this.setInspectionLight(false);
        this.setDumpMilkLevel(0);
        this.createCollectionTankGauge();
        this.createChilledPipeEffect();
        this.createIotRoomLabel();
        this.setCollectionTankLevel(0);
    }

    createIotRoomLabel() {
        if (typeof document === 'undefined') return;
        const canvas = document.createElement('canvas');
        canvas.width = 512;
        canvas.height = 128;
        const context = canvas.getContext('2d');
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#0c2a33';
        context.font = '800 60px Inter, sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText('IoT Room', canvas.width / 2, canvas.height / 2);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const label = new THREE.Mesh(
            new THREE.PlaneGeometry(1.5, 0.375),
            new THREE.MeshBasicMaterial({
                map: texture,
                transparent: true,
                depthWrite: false,
            }),
        );
        label.name = 'MCC_RUNTIME_IOT_ROOM_LABEL';
        // Front glass panel of the IoT room shell, centered to the right of
        // the door (world x -0.7..3.4, y 0.65..3.15, z ~-5.72..-5.68).
        label.position.set(1.35, 2.4, -5.6);
        label.userData.ignoreCollision = true;
        label.userData.ignoreEditorSelection = true;
        this.group.add(label);
        this.props.iotRoomLabel = label;
        this.props.iotRoomLabelTexture = texture;
    }

    createCollectionTankGauge() {
        const gauge = new THREE.Group();
        gauge.name = 'MCC_RUNTIME_COLLECTION_TANK_LEVEL_GAUGE';
        // Mounted on top of the dispatch tank's curved shell (tank collider
        // center [-22.047, 3.957, 0.163], radius 2.7) so the lower half sinks
        // behind the curvature and only the upper half of the gauge pokes
        // out above the tank, rather than floating beside it.
        gauge.position.set(-22.047, 6.657, 3.3);
        gauge.userData.ignoreCollision = true;
        gauge.userData.ignoreEditorSelection = true;

        const frameMaterial = new THREE.MeshStandardMaterial({
            color: 0x15313a,
            emissive: 0x071419,
            emissiveIntensity: 0.8,
            roughness: 0.48,
            metalness: 0.45,
        });
        const frame = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.32, 0.34), frameMaterial);
        frame.name = 'MCC_RUNTIME_COLLECTION_GAUGE_FRAME';
        const channel = new THREE.Mesh(
            new THREE.BoxGeometry(0.18, 2.02, 0.38),
            new THREE.MeshStandardMaterial({
                color: 0x07171d,
                emissive: 0x031014,
                emissiveIntensity: 0.8,
                roughness: 0.35,
            }),
        );
        channel.position.z = 0.025;
        const fill = new THREE.Mesh(
            new THREE.BoxGeometry(0.145, 1.88, 0.405),
            new THREE.MeshStandardMaterial({
                color: 0x7ce8ff,
                emissive: 0x1bc4e9,
                emissiveIntensity: 2.8,
                roughness: 0.2,
                transparent: true,
                opacity: 0.9,
            }),
        );
        fill.name = 'MCC_RUNTIME_COLLECTION_GAUGE_FILL';
        fill.position.z = 0.055;
        for (let index = 0; index <= 4; index += 1) {
            const tick = new THREE.Mesh(
                new THREE.BoxGeometry(index % 2 === 0 ? 0.42 : 0.34, 0.025, 0.42),
                new THREE.MeshBasicMaterial({ color: 0xe4fbff }),
            );
            tick.position.set(0, -0.94 + index * 0.47, 0.07);
            gauge.add(tick);
        }
        const status = new THREE.Mesh(
            new THREE.SphereGeometry(0.09, 16, 10),
            new THREE.MeshStandardMaterial({
                color: 0x4a5e60,
                emissive: 0x000000,
                emissiveIntensity: 0,
            }),
        );
        status.name = 'MCC_RUNTIME_COLLECTION_GAUGE_STATUS';
        status.position.set(0, 1.34, 0.07);

        if (typeof document !== 'undefined') {
            const canvas = document.createElement('canvas');
            canvas.width = 160;
            canvas.height = 512;
            const context = canvas.getContext('2d');
            context.clearRect(0, 0, canvas.width, canvas.height);
            context.fillStyle = '#e9fdff';
            context.font = '700 31px Inter, sans-serif';
            context.textAlign = 'left';
            context.textBaseline = 'middle';
            for (const [label, y] of [['100', 30], ['75', 143], ['50', 256], ['25', 369], ['0', 482]]) {
                context.fillText(label, 12, y);
            }
            const texture = new THREE.CanvasTexture(canvas);
            texture.colorSpace = THREE.SRGBColorSpace;
            const labels = new THREE.Sprite(new THREE.SpriteMaterial({
                map: texture,
                transparent: true,
                depthWrite: false,
            }));
            labels.name = 'MCC_RUNTIME_COLLECTION_GAUGE_LABELS';
            labels.position.set(0.55, 0, 0.1);
            labels.scale.set(0.65, 2.2, 1);
            gauge.add(labels);
            this.props.collectionGaugeLabelTexture = texture;
        }

        gauge.add(frame, channel, fill, status);
        gauge.traverse((object) => {
            object.userData.ignoreCollision = true;
            object.userData.ignoreEditorSelection = true;
        });
        this.group.add(gauge);
        this.props.collectionGauge = gauge;
        this.props.collectionGaugeFill = fill;
        this.props.collectionGaugeStatus = status;
    }

    createChilledPipeEffect() {
        const pipe = this.root.getObjectByName('MCC_PHE_TO_SILO_PIPE');
        if (!pipe) return;
        pipe.traverse((object) => {
            if (!object.isMesh || !object.material) return;
            const originals = Array.isArray(object.material) ? object.material : [object.material];
            const materials = originals.map((original) => {
                const material = original.clone();
                this.chilledPipeMaterials.push({
                    material,
                    emissive: material.emissive?.clone() ?? null,
                    emissiveIntensity: Number(material.emissiveIntensity) || 0,
                });
                return material;
            });
            object.material = Array.isArray(object.material) ? materials : materials[0];
        });

        // Bubble-flow particles were removed here by request — the pipe's
        // emissive blue pulse (driven off chilledPipeMaterials below) is the
        // only "milk is moving" cue now.
    }

    setTimeScale(value) {
        this.timeScale = THREE.MathUtils.clamp(Number(value) || 1, 0.1, 20);
        return this.timeScale;
    }

    setStatus(title, detail = '') {
        this.status = { title, detail };
        this.hud.show(title, detail);
    }

    activeTestingCheckpoints() {
        const phase = MCC_TESTING_PHASES.find((key) => {
            const state = this.testingCheckpointState[key];
            return state.started && state.completed.some((complete) => !complete);
        }) ?? [...MCC_TESTING_PHASES].reverse().find((key) =>
            this.testingCheckpointState[key].started)
            ?? MCC_TESTING_PHASES[0];
        const state = this.testingCheckpointState[phase];
        return MCC_TESTING_CHECKPOINTS[phase].map((label, index) => ({
            label,
            state: state.completed[index]
                ? 'complete'
                : index === state.activeIndex ? 'active' : 'pending',
        }));
    }

    testingCheckpointProgress() {
        let completed = 0;
        let total = 0;
        for (const phase of MCC_TESTING_PHASES) {
            total += this.testingCheckpointState[phase].completed.length;
            completed += this.testingCheckpointState[phase].completed.filter(Boolean).length;
        }
        return total > 0 ? completed / total : 0;
    }

    syncFarmerTestingIndicator(visible = true) {
        if (!this.activeFarmer) return;
        this.statusIndicators?.set('mcc-farmer-testing', {
            anchor: this.activeFarmer.root,
            visible,
            kind: 'checkpoint-progress',
            title: `Farmer ${this.currentDispatchBatchCount + 1}/${this.farmersPerDispatch} · Testing`,
            stages: this.activeTestingCheckpoints(),
            progress: this.testingCheckpointProgress(),
            offsetY: 2.45,
            maxDistance: 18,
        });
    }

    beginTestingCheckpoint(phase, index) {
        const state = this.testingCheckpointState[phase];
        if (!state || !Number.isInteger(index) || index < 0 || index >= state.completed.length) return;
        state.started = true;
        state.activeIndex = index;
        this.syncFarmerTestingIndicator(true);
    }

    completeTestingCheckpoint(phase, index) {
        const state = this.testingCheckpointState[phase];
        if (!state || !Number.isInteger(index) || index < 0 || index >= state.completed.length) return;
        state.completed[index] = true;
        if (state.activeIndex === index && index + 1 < state.completed.length) state.activeIndex = index + 1;
        this.syncFarmerTestingIndicator(true);
    }

    setTestingMilestone(id, complete = true) {
        if (!(id in this.testingMilestones)) return;
        this.testingMilestones[id] = Boolean(complete);
        this.syncFarmerTestingIndicator(true);
    }

    hideFarmerTestingIndicator() {
        this.statusIndicators?.hide('mcc-farmer-testing');
    }

    setSampleCupFilled(beaker, filled) {
        const milk = beaker.getObjectByName('MCC_PROP_SAMPLE_CUP_V2__MILK');
        if (milk) milk.visible = Boolean(filled);
    }

    setAnalyzerState(state) {
        this.analyzerState = state;
        const testing = this.props.analyzerTestingLight;
        const passed = this.props.analyzerPassLight;
        const setLight = (mesh, color, emissive, intensity) => {
            if (!mesh?.material) return;
            mesh.material.color.setHex(color);
            mesh.material.emissive.setHex(emissive);
            mesh.material.emissiveIntensity = intensity;
        };
        setLight(testing, state === 'testing' ? 0xffc247 : 0x58605f, state === 'testing' ? 0xff7a00 : 0x000000, state === 'testing' ? 3 : 0);
        setLight(passed, state === 'passed' ? 0x47e59b : 0x52605b, state === 'passed' ? 0x16b86d : 0x000000, state === 'passed' ? 3.2 : 0);
        // The 'Quality Assured' badge is permanent signage now (set once at
        // creation), not a live readout of this state — no per-state update.
        if (state === 'passed') {
            this.narrationFlags.analyzerDone = true;
        }
    }

    setInspectionLight(active) {
        const light = this.props.inspectionLight;
        if (!light?.material) return;
        light.material.color.setHex(active ? 0xffffff : 0xb9c3c1);
        light.material.emissive.setHex(active ? 0xf8fff7 : 0x000000);
        light.material.emissiveIntensity = active ? 2.4 : 0;
    }

    anchorPosition(name, fallback = new THREE.Vector3()) {
        const anchor = this.group.getObjectByName(name);
        if (!anchor) return fallback.clone();
        this.group.updateMatrixWorld(true);
        anchor.getWorldPosition(_anchorPosition);
        return this.group.worldToLocal(_anchorPosition.clone());
    }

    placePropAtAnchor(prop, anchorName, fallback, rotation = null) {
        this.detachProp(prop, this.anchorPosition(anchorName, fallback), rotation);
    }

    setDumpMilkLevel(level) {
        this.dumpMilkLevel = clamp01(level);
        const volume = this.props.dumpMilkVolume;
        if (!volume) return;
        const tank = this.dumpTank;
        const visible = this.dumpMilkLevel > 0.006;
        const surfaceY = THREE.MathUtils.lerp(tank.minY, tank.maxY, this.dumpMilkLevel);
        const topSizeX = THREE.MathUtils.lerp(
            tank.bottomSizeX,
            tank.sizeX,
            this.dumpMilkLevel,
        );
        const topSizeZ = THREE.MathUtils.lerp(
            tank.bottomSizeZ,
            tank.sizeZ,
            this.dumpMilkLevel,
        );
        const height = Math.max(0.025, surfaceY - tank.minY);
        this.dumpMilkSurfaceY = surfaceY;
        volume.visible = visible;
        volume.position.set(tank.center.x, tank.minY, tank.center.z);
        updateTroughVolumeGeometry(volume.geometry, tank, this.dumpMilkLevel, height);
        const foam = this.props.dumpMilkFoam;
        if (foam) {
            foam.visible = visible;
            foam.position.x = tank.center.x + tank.topOffsetX * this.dumpMilkLevel;
            foam.position.y = surfaceY + 0.024;
            foam.position.z = tank.center.z + tank.topOffsetZ * this.dumpMilkLevel;
            foam.scale.x = topSizeX / tank.sizeX;
            foam.scale.z = topSizeZ / tank.sizeZ;
        }
        for (const ripple of this.props.dumpMilkRipples ?? []) {
            ripple.position.y = surfaceY + 0.028;
        }
    }

    setCollectionTankLevel(level) {
        this.collectionTankLevel = clamp01(level);
        const fill = this.props.collectionGaugeFill;
        if (fill) {
            fill.visible = this.collectionTankLevel > 0.004;
            fill.scale.y = Math.max(0.001, this.collectionTankLevel);
            fill.position.y = -0.94 + this.collectionTankLevel * 0.94;
        }
        const statusMaterial = this.props.collectionGaugeStatus?.material;
        if (statusMaterial?.emissive) {
            const full = this.collectionTankLevel >= 0.995;
            statusMaterial.color.setHex(full ? 0x68ffc2 : 0x4a5e60);
            statusMaterial.emissive.setHex(full ? 0x13d886 : 0x000000);
            statusMaterial.emissiveIntensity = full ? 3.2 : 0;
        }
    }

    setChilledPipeActive(active) {
        this.chilledPipeActive = Boolean(active);
        if (this.chilledPipeActive) this.narrationFlags.filtering = true;
    }

    updateTransferEquipment(delta) {
        const coldPulse = this.chilledPipeActive
            ? 2.2 + Math.sin(this.time * 7.5) * 0.9
            : 0;
        for (const entry of this.chilledPipeMaterials) {
            const { material, emissive, emissiveIntensity } = entry;
            if (!material.emissive) continue;
            if (this.chilledPipeActive) {
                material.emissive.setHex(0x19c9ed);
                material.emissiveIntensity = coldPulse;
            } else {
                if (emissive) material.emissive.copy(emissive);
                material.emissiveIntensity = emissiveIntensity;
            }
        }
        if (this.transferMotorActive) {
            const rotor = this.root.getObjectByName('PIVOT_PUMP_ROTOR_MCC_TRANSFER');
            if (rotor) rotor.rotation.z += delta * 14;
        }
        // No rotor/agitator spin while the dispatch motor runs — the
        // supervisor's empty-out step is animation-free by request.
        if (this.props.collectionGaugeFill?.material) {
            this.props.collectionGaugeFill.material.emissiveIntensity = 2.5
                + Math.sin(this.time * 5.5) * 0.35;
        }
    }

    updateDumpMilkEffects() {
        const flowing = Boolean(this.props.milkStream?.visible && this.dumpMilkLevel > 0.006);
        const surfaceY = this.dumpMilkSurfaceY ?? this.dumpTank.minY;
        const ripples = this.props.dumpMilkRipples ?? [];
        for (let index = 0; index < ripples.length; index += 1) {
            const ripple = ripples[index];
            const phase = (this.time * 0.95 + index / ripples.length) % 1;
            const scale = 0.8 + phase * 2.5;
            ripple.visible = flowing;
            ripple.position.set(-1.28, surfaceY + 0.028 + index * 0.002, 3.62);
            ripple.scale.setScalar(scale);
            ripple.material.opacity = flowing ? (1 - phase) * 0.62 : 0;
        }
        if (this.props.dumpMilkFoam?.visible) {
            this.props.dumpMilkFoam.material.opacity = flowing
                ? 0.72 + Math.sin(this.time * 6) * 0.12
                : 0.58;
        }
    }

    attachProp(actor, side, prop, position = new THREE.Vector3(0, -0.13, 0.01)) {
        const wrist = actor.joints[`WRIST_${side}`];
        if (!wrist) return;
        wrist.add(prop);
        prop.position.copy(position);
        prop.rotation.set(0, 0, 0);
        prop.scale.set(1, 1, 1);
    }

    detachProp(prop, position, rotation = null) {
        this.group.attach(prop);
        prop.position.copy(position);
        prop.rotation.set(0, 0, 0);
        if (rotation) prop.rotation.set(rotation.x, rotation.y, rotation.z);
        prop.scale.set(1, 1, 1);
    }

    startCycle() {
        if (!this.ready || this.disposed || this.sequences.size) return false;
        this.loopStarted = true;
        this.cycleCooldown = 0;
        this.cycleIndex += 1;
        // Each farmer owns one readable three-can batch. The lowered dump tank
        // is emptied immediately after that batch, while the collection tank
        // accumulates three farmers before outbound dispatch.
        this.containerCount = this.dumpTank.capacityCans;
        this.activeFarmerGender = this.cycleIndex % 2 === 1 ? 'male' : 'female';
        const male = this.actors.get('farmerMale');
        const female = this.actors.get('farmerFemale');
        male.setActive(this.activeFarmerGender === 'male');
        female.setActive(this.activeFarmerGender === 'female');
        this.activeFarmer = this.activeFarmerGender === 'male' ? male : female;
        this.activeFarmer.reset(point(7.2, 7.15));
        this.tech1Complete = false;
        this.tech2Complete = false;
        this.approvalInProgress = false;
        this.testsComplete = false;
        this.testingMilestones = {
            sample: false,
            reception: false,
            analyzer: false,
            approval: false,
        };
        this.testingCheckpointState = createTestingCheckpointState();
        this.collectionTransferStarted = false;
        this.collectionTransferComplete = false;
        this.batchTransferComplete = false;
        this.outboundTransferComplete = false;
        this.transferStage = 'idle';
        this.transferMotorActive = false;
        this.dispatchMotorActive = false;
        this.setChilledPipeActive(false);
        this.setDumpMilkLevel(0);
        this.hideFarmerTestingIndicator();
        this.trolleyAttached = true;
        this.props.trolley.visible = true;
        this.props.trolley.position.copy(point(7.2, 6.25));
        for (let index = 0; index < 3; index += 1) {
            const can = this.props[`can${index}`];
            can.visible = index < this.containerCount;
            can.rotation.set(0, 0, 0);
        }
        this.placeCansOnTrolley();

        const technician1 = this.actors.get('technician1');
        const technician2 = this.actors.get('technician2');
        technician1.reset(PLACEMENTS.technician1Home);
        technician1.root.rotation.y = 0.08;
        technician2.reset(PLACEMENTS.technician2Home);
        technician2.root.rotation.y = Math.PI / 2;
        const supervisor = this.actors.get('supervisor');
        supervisor.action = 'supervise';
        supervisor.actionProgress = 0.5;
        this.resetSamples();

        const farmerStages = [
            {
                kind: 'wait', duration: 1.2, pose: 'idle',
                label: `FARMER ARRIVING • ${this.containerCount} CAN${this.containerCount > 1 ? 'S' : ''}`,
                detail: 'The next farmer is bringing milk into the collection centre.',
            },
            {
                kind: 'move', path: PATHS.farmerToScale, speed: 1.15,
                label: 'COLLECTIVE WEIGHING', detail: 'All of this farmer’s containers are moving onto the weighing platform.',
                onStart: () => { this.narrationFlags.weighingStarted = true; },
                onUpdate: () => this.updateTrolleyFromFarmer(),
                onEnd: () => {
                    this.trolleyAttached = false;
                    this.props.trolley.position.copy(PLACEMENTS.scaleTrolley);
                    this.props.trolley.rotation.y = Math.PI;
                    this.placeCansOnTrolley();
                },
            },
            {
                kind: 'wait', duration: 3.2, pose: 'weigh',
                label: 'MILK WEIGHED', detail: 'All containers are recorded together for this farmer.',
                onEnd: () => {
                    this.narrationFlags.weighed = true;
                    this.startTechnician1();
                },
            },
            {
                kind: 'move', path: PATHS.farmerWait, speed: 1.0,
                label: 'FARMER WAITING', detail: 'The farmer remains beside the counter until both tests finish.',
            },
            {
                kind: 'condition', pose: 'idle', test: () => this.testsComplete,
                label: 'TESTING IN PROGRESS', detail: 'Reception checks, analyzer testing, and supervisor review are in progress.',
            },
            {
                kind: 'wait', duration: 1.7, pose: 'approved',
                label: 'FARMER APPROVED', detail: 'All checks passed. The milk can now be poured into the dump tank.',
                onStart: () => this.beginTestingCheckpoint('approval', 1),
                onEnd: () => {
                    this.completeTestingCheckpoint('approval', 1);
                    this.setTestingMilestone('approval');
                    this.hideFarmerTestingIndicator();
                },
            },
            {
                kind: 'move', path: PATHS.farmerCollect, speed: 1.05,
                label: 'COLLECTING THE MILK', detail: 'The farmer returns to the weighed containers.',
                onEnd: () => {
                    this.trolleyAttached = true;
                    this.updateTrolleyFromFarmer();
                },
            },
            {
                kind: 'move', path: PATHS.farmerToDump, speed: 1.0,
                label: 'MOVING TO DUMP TANK', detail: 'The approved milk is following the marked process lane.',
                onUpdate: () => this.updateTrolleyFromFarmer(),
            },
            ...this.createPourStages(),
            {
                kind: 'wait', duration: 0.08, pose: 'idle',
                label: 'FARMER MILK POURED • TRANSFER STARTING',
                detail: 'The last can is empty. The milk immediately starts moving through the filter, pump, and plate heat exchanger.',
                onStart: () => this.startCollectionTransfer(),
            },
            {
                kind: 'move', path: PATHS.farmerExit, speed: 1.12,
                label: 'FARMER DEPARTING', detail: 'The farmer leaves with the empty cans while the approved milk is chilled and transferred.',
                onUpdate: () => this.updateTrolleyFromFarmer(),
                onEnd: () => {
                    this.activeFarmer.setActive(false);
                    this.props.trolley.visible = false;
                    for (let index = 0; index < 3; index += 1) this.props[`can${index}`].visible = false;
                },
            },
            {
                kind: 'condition', pose: 'idle', test: () => this.batchTransferComplete,
                label: 'MILK TRANSFER IN PROGRESS',
                detail: 'The farmer leaves only after the milk is safely inside the chilled collection system.',
            },
            { kind: 'wait', duration: 0.4, pose: 'idle' },
        ];

        const sequence = new MCCSequence(this, this.activeFarmer, farmerStages, () => {
            this.completedFarmerBatches += 1;
            this.currentDispatchBatchCount += 1;
            this.lastCompletedBatch = {
                cycle: this.cycleIndex,
                dispatchBatch: this.currentDispatchBatchCount,
                farmerGender: this.activeFarmerGender,
                containerCount: this.containerCount,
                sensoryPassed: this.tech1Complete,
                analyzerPassed: this.tech2Complete,
                approved: this.testsComplete,
                collectionTransferComplete: this.collectionTransferComplete,
                outboundTransferred: this.outboundTransferComplete,
            };
            this.activeFarmer.setActive(false);
            this.props.trolley.visible = false;
            for (let index = 0; index < 3; index += 1) this.props[`can${index}`].visible = false;
            this.onFarmerBatchComplete?.({
                ...this.lastCompletedBatch,
                completedFarmerBatches: this.completedFarmerBatches,
                farmersPerDispatch: this.farmersPerDispatch,
            });

            if (this.outboundTransferComplete) {
                this.completedCycles += 1;
                this.lastCompletedDispatch = {
                    dispatch: this.completedCycles,
                    farmerBatches: this.farmersPerDispatch,
                    outboundTransferred: true,
                };
                this.currentDispatchBatchCount = 0;
                this.cycleCooldown = 2.2;
                this.setStatus(
                    'MCC COLLECTION DISPATCHED',
                    `${this.farmersPerDispatch} approved farmers have filled the exterior tanker. The collection lane will continue for later arrivals.`,
                );
                this.onDispatchComplete?.({
                    ...this.lastCompletedDispatch,
                    completedCycles: this.completedCycles,
                    completedFarmerBatches: this.completedFarmerBatches,
                });
            } else {
                this.cycleCooldown = 1.4;
                const percent = Math.round(this.collectionTankLevel * 100);
                this.setStatus(
                    `FARMER COMPLETE • COLLECTION ${percent}%`,
                    'The dump tank is empty and ready for the next farmer.',
                );
            }
        });
        this.sequences.add(sequence);
        return true;
    }

    getObservationTarget(target = new THREE.Vector3()) {
        this.group.updateWorldMatrix(true, false);
        return this.group.localToWorld(target.copy(PLACEMENTS.workflowStart));
    }

    resetSamples() {
        const {
            inspectionCup, analyzerCup, compositeJug, sampleDipper, thermometer,
            sampleStream, milkStream,
        } = this.props;
        this.detachProp(inspectionCup, this.onCounter(PLACEMENTS.inspectionCupPrep));
        this.detachProp(analyzerCup, this.onCounter(PLACEMENTS.analyzerCupPrep));
        this.setSampleCupFilled(inspectionCup, false);
        this.setSampleCupFilled(analyzerCup, false);
        this.placePropAtAnchor(
            compositeJug,
            'MCC_SAMPLING_DOCK_V2_JUG_DOCK',
            this.onCounter(new THREE.Vector3(3.16, 0, -0.18)),
        );
        this.placePropAtAnchor(
            sampleDipper,
            'MCC_SAMPLING_DOCK_V2_DIPPER_DOCK',
            this.onCounter(new THREE.Vector3(3.6, 0, -0.18)),
        );
        this.placePropAtAnchor(
            thermometer,
            'MCC_PROP_INSPECTION_STATION_V2__THERMOMETER_DOCK',
            this.onCounter(new THREE.Vector3(4.95, 0.07, -0.12)),
        );
        sampleStream.visible = false;
        milkStream.visible = false;
        this.setAnalyzerState('ready');
        this.setInspectionLight(false);
    }

    updateSampleTransfer(actor, progress) {
        const { compositeJug, inspectionCup, analyzerCup, sampleStream } = this.props;
        const hold = heldPose(progress, 0.14, 0.92);
        compositeJug.rotation.z = -0.78 * hold;

        let target = null;
        if (progress >= 0.2 && progress <= 0.48) target = inspectionCup;
        if (progress >= 0.56 && progress <= 0.84) target = analyzerCup;
        if (progress > 0.43) this.setSampleCupFilled(inspectionCup, true);
        if (progress > 0.79) this.setSampleCupFilled(analyzerCup, true);

        if (!target) {
            sampleStream.visible = false;
            return;
        }
        this.group.updateMatrixWorld(true);
        compositeJug.getWorldPosition(_streamStart);
        target.getWorldPosition(_streamEnd);
        this.group.worldToLocal(_streamStart);
        this.group.worldToLocal(_streamEnd);
        _streamStart.add(new THREE.Vector3(-0.08, 0.08, 0));
        _streamEnd.y += 0.13;
        this.setStreamBetween(sampleStream, _streamStart, _streamEnd);
    }

    startTechnician1() {
        const actor = this.actors.get('technician1');
        const {
            analyzerCup, inspectionCup, compositeJug, sampleDipper, thermometer,
        } = this.props;
        this.beginTestingCheckpoint('sample', 0);
        this.narrationFlags.sampled = true;

        const stages = [
            {
                kind: 'wait', duration: 1.05, pose: 'pick',
                faceTarget: PLACEMENTS.samplingDock,
                label: 'TECHNICIAN 1 • PREPARING SAMPLING TOOLS',
                detail: 'A sanitized dipper and composite-sample jug are collected from their marked dock.',
                onStart: () => {
                    this.attachProp(actor, 'R', compositeJug, new THREE.Vector3(0, -0.2, 0.02));
                    this.attachProp(actor, 'L', sampleDipper, new THREE.Vector3(0, -0.3, 0.02));
                    actor.carrying = true;
                },
                onEnd: () => this.completeTestingCheckpoint('sample', 0),
            },
            {
                kind: 'move', path: PATHS.technician1ToSample, speed: 1.2, carrying: true,
                label: 'TECHNICIAN 1 • REPRESENTATIVE SAMPLING',
                detail: 'The clean sampling kit is moving to the collectively weighed milk.',
            },
            ...Array.from({ length: this.containerCount }, (_, index) => ({
                kind: 'wait', duration: 1.9, pose: 'sample',
                faceTarget: PLACEMENTS.scaleTrolley,
                label: `COMPOSITE SAMPLE • CAN ${index + 1}/${this.containerCount}`,
                detail: 'A small portion is drawn from each milk can into one representative sample.',
                onStart: index === 0
                    ? () => this.beginTestingCheckpoint('sample', 1)
                    : undefined,
                onEnd: index === this.containerCount - 1
                    ? () => this.completeTestingCheckpoint('sample', 1)
                    : undefined,
            })),
            {
                kind: 'move', path: PATHS.technician1Home, speed: 1.18, carrying: true,
                label: 'COMPOSITE SAMPLE COLLECTED', detail: 'Technician 1 is returning to the clean preparation area.',
            },
            {
                kind: 'wait', duration: 1.05, pose: 'place',
                faceTarget: PLACEMENTS.samplingDock,
                label: 'RETURNING SAMPLING TOOLS',
                detail: 'The dipper is returned to its holder before the representative sample is split.',
                onEnd: () => {
                    this.placePropAtAnchor(
                        sampleDipper,
                        'MCC_SAMPLING_DOCK_V2_DIPPER_DOCK',
                        this.onCounter(new THREE.Vector3(3.6, 0, -0.18)),
                    );
                    this.placePropAtAnchor(
                        compositeJug,
                        'MCC_SAMPLING_DOCK_V2_JUG_DOCK',
                        this.onCounter(new THREE.Vector3(3.16, 0, -0.18)),
                    );
                    actor.carrying = false;
                },
            },
            {
                kind: 'wait', duration: 3.2, pose: 'transfer',
                faceTarget: PLACEMENTS.samplingDock,
                label: 'SPLITTING THE REPRESENTATIVE SAMPLE',
                detail: 'The mixed sample is divided into a reception-check cup and a sealed analyzer cup.',
                onStart: () => {
                    this.beginTestingCheckpoint('sample', 2);
                    this.attachProp(actor, 'R', compositeJug, new THREE.Vector3(0, -0.2, 0.02));
                },
                onUpdate: (director, currentActor, progress) => director.updateSampleTransfer(currentActor, progress),
                onEnd: () => {
                    this.completeTestingCheckpoint('sample', 2);
                    this.props.sampleStream.visible = false;
                    this.setSampleCupFilled(inspectionCup, true);
                    this.setSampleCupFilled(analyzerCup, true);
                    this.placePropAtAnchor(
                        compositeJug,
                        'MCC_SAMPLING_DOCK_V2_JUG_DOCK',
                        this.onCounter(new THREE.Vector3(3.16, 0, -0.18)),
                    );
                },
            },
            {
                kind: 'move', path: PATHS.technician1ToRack, speed: 1.05, carrying: true,
                label: 'QUEUING ANALYZER SAMPLE',
                detail: 'The sealed analyzer cup is moving to the blue IN position.',
                onStart: () => {
                    this.beginTestingCheckpoint('sample', 3);
                    this.attachProp(actor, 'R', analyzerCup);
                },
            },
            {
                kind: 'wait', duration: 1.0, pose: 'place',
                faceTarget: PLACEMENTS.sampleRack,
                label: 'ANALYZER SAMPLE • IN QUEUE',
                detail: 'Technician 2 may now take the sealed cup without crossing Technician 1’s work area.',
                onEnd: () => {
                    this.placePropAtAnchor(
                        analyzerCup,
                        'MCC_SAMPLE_RACK_V2_DOCK_INCOMING',
                        this.onCounter(new THREE.Vector3(5.93, 0.085, -0.215)),
                    );
                    this.completeTestingCheckpoint('sample', 3);
                    this.setTestingMilestone('sample');
                    this.startTechnician2();
                },
            },
            {
                kind: 'move', path: PATHS.technician1ToInspection, speed: 1.05,
                label: 'TECHNICIAN 1 • RECEPTION CHECKS',
                detail: 'Technician 1 returns to the illuminated inspection station.',
            },
            {
                kind: 'wait', duration: 3.0, pose: 'inspect',
                faceTarget: PLACEMENTS.inspectionStation,
                label: 'APPEARANCE CHECK • COLOUR & CLARITY',
                detail: 'The sample is raised against the white inspection light to check colour and visible abnormalities.',
                onStart: () => {
                    this.beginTestingCheckpoint('reception', 0);
                    this.setInspectionLight(true);
                    this.attachProp(actor, 'L', inspectionCup);
                },
                onEnd: () => this.completeTestingCheckpoint('reception', 0),
            },
            {
                kind: 'wait', duration: 2.6, pose: 'taste',
                faceTarget: PLACEMENTS.inspectionStation,
                label: 'TASTE CHECK',
                detail: 'A controlled sensory taste check confirms the milk has no abnormal flavour.',
                onStart: () => this.beginTestingCheckpoint('reception', 1),
                onEnd: () => this.completeTestingCheckpoint('reception', 1),
            },
            {
                kind: 'wait', duration: 2.8, pose: 'smell',
                faceTarget: PLACEMENTS.inspectionStation,
                label: 'ODOUR CHECK',
                detail: 'The cup is held near the nose for a clear freshness and off-odour check.',
                onStart: () => this.beginTestingCheckpoint('reception', 2),
                onEnd: () => this.completeTestingCheckpoint('reception', 2),
            },
            {
                kind: 'wait', duration: 0.9, pose: 'place',
                faceTarget: PLACEMENTS.inspectionStation,
                label: 'POSITIONING FOR TEMPERATURE',
                onEnd: () => this.placePropAtAnchor(
                    inspectionCup,
                    'MCC_INSPECTION_V2_SAMPLE_DOCK',
                    this.onCounter(new THREE.Vector3(4.72, 0.068, -0.125)),
                ),
            },
            {
                kind: 'wait', duration: 3.0, pose: 'temperature',
                faceTarget: PLACEMENTS.inspectionStation,
                label: 'TEMPERATURE CHECK',
                detail: 'The sanitized digital probe is immersed in the reception sample and allowed to stabilize.',
                onStart: () => {
                    this.beginTestingCheckpoint('reception', 3);
                    this.attachProp(actor, 'R', thermometer, new THREE.Vector3(0, -0.25, 0.02));
                },
                onEnd: () => {
                    this.completeTestingCheckpoint('reception', 3);
                    this.placePropAtAnchor(
                        thermometer,
                        'MCC_PROP_INSPECTION_STATION_V2__THERMOMETER_DOCK',
                        this.onCounter(new THREE.Vector3(4.95, 0.07, -0.12)),
                    );
                },
            },
            {
                kind: 'move', path: PATHS.technician1ReturnHome, speed: 1.05,
                label: 'RECEPTION CHECKS • PASS',
                detail: 'Appearance, odour, and temperature are acceptable. Technician 1 returns to the home position.',
                onStart: () => this.setInspectionLight(false),
            },
        ];
        const sequence = new MCCSequence(this, actor, stages, () => {
            this.tech1Complete = true;
            this.setTestingMilestone('reception');
            this.narrationFlags.sensoryDone = true;
            actor.carrying = false;
            this.checkTestsComplete();
        });
        this.sequences.add(sequence);
    }

    startTechnician2() {
        const actor = this.actors.get('technician2');
        const cup = this.props.analyzerCup;
        const stages = [
            {
                kind: 'move', path: PATHS.technician2ToRack, speed: 1.18,
                label: 'TECHNICIAN 2 • SAMPLE HANDOFF', detail: 'Technician 2 follows the dedicated lane to the blue IN rack position.',
            },
            {
                kind: 'wait', duration: 1.0, pose: 'pick',
                faceTarget: PLACEMENTS.sampleRack,
                label: 'PICKING UP SEALED ANALYZER CUP',
                onEnd: () => this.attachProp(actor, 'L', cup),
            },
            {
                kind: 'move', path: PATHS.technician2ToAnalyzer, speed: 1.08, carrying: true,
                label: 'MOVING TO MILK ANALYZER',
                detail: 'The sealed cup is carried directly from the queue to the analyzer station.',
            },
            {
                kind: 'wait', duration: 1.05, pose: 'place',
                faceTarget: PLACEMENTS.analyzer,
                label: 'POSITIONING UNDER ASPIRATION PROBE',
                detail: 'The sample cup is aligned in the analyzer’s marked locator.',
                onStart: () => this.beginTestingCheckpoint('analyzer', 0),
                onEnd: () => {
                    this.completeTestingCheckpoint('analyzer', 0);
                    this.placePropAtAnchor(
                        cup,
                        'MCC_ANALYZER_V2_SAMPLE_DOCK',
                        this.onCounter(new THREE.Vector3(8.2, 0.13, -1.48)),
                    );
                },
            },
            {
                kind: 'wait', duration: 1.25, pose: 'operate',
                faceTarget: PLACEMENTS.analyzer,
                label: 'STARTING ANALYZER',
                detail: 'Technician 2 confirms the cup position and presses START.',
                onEnd: () => this.setAnalyzerState('testing'),
            },
            {
                kind: 'wait', duration: 4.0, pose: 'analyze',
                faceTarget: PLACEMENTS.analyzer,
                label: 'ANALYZER RUNNING', detail: 'The amber TESTING indicator remains lit while the sample is aspirated and processed.',
                onStart: () => this.beginTestingCheckpoint('analyzer', 1),
                onEnd: () => {
                    this.completeTestingCheckpoint('analyzer', 1);
                    this.setAnalyzerState('passed');
                },
            },
            {
                kind: 'wait', duration: 1.35, pose: 'record',
                faceTarget: PLACEMENTS.analyzer,
                label: 'ANALYZER RESULT • PASS',
                detail: 'Technician 2 verifies and records the displayed result before removing the cup.',
                onStart: () => this.beginTestingCheckpoint('analyzer', 2),
                onEnd: () => this.completeTestingCheckpoint('analyzer', 2),
            },
            {
                kind: 'wait', duration: 0.9, pose: 'pick',
                faceTarget: PLACEMENTS.analyzer,
                label: 'REMOVING TESTED SAMPLE',
                onEnd: () => this.attachProp(actor, 'L', cup),
            },
            {
                kind: 'move', path: PATHS.technician2ToPassRack, speed: 1.05, carrying: true,
                label: 'MOVING SAMPLE TO PASS RACK', detail: 'The tested cup follows the same clear lane back to the green PASS position.',
                onStart: () => this.beginTestingCheckpoint('analyzer', 3),
            },
            {
                kind: 'wait', duration: 1.0, pose: 'place',
                faceTarget: PLACEMENTS.sampleRack,
                label: 'ANALYZER SAMPLE • PASS',
                onEnd: () => {
                    this.placePropAtAnchor(
                        cup,
                        'MCC_SAMPLE_RACK_V2_DOCK_TESTED',
                        this.onCounter(new THREE.Vector3(6.2, 0.085, -0.215)),
                    );
                    this.completeTestingCheckpoint('analyzer', 3);
                },
            },
            {
                kind: 'move', path: PATHS.technician2Home, speed: 1.12,
                label: 'TECHNICIAN 2 RETURNING', detail: 'The analyzer workflow is complete.',
            },
        ];
        const sequence = new MCCSequence(this, actor, stages, () => {
            this.tech2Complete = true;
            this.completeTestingCheckpoint('analyzer', 3);
            this.setTestingMilestone('analyzer');
            actor.carrying = false;
            this.checkTestsComplete();
        });
        this.sequences.add(sequence);
    }

    checkTestsComplete() {
        if (!this.tech1Complete || !this.tech2Complete || this.approvalInProgress || this.testsComplete) return;
        this.approvalInProgress = true;
        const supervisor = this.actors.get('supervisor');
        const sequence = new MCCSequence(this, supervisor, [{
            kind: 'wait', duration: 1.8, pose: 'approved',
            label: 'SUPERVISOR REVIEW',
            detail: 'Both reception and analyzer results are confirmed before the farmer’s milk is released.',
            onStart: () => this.beginTestingCheckpoint('approval', 0),
        }], () => {
            this.completeTestingCheckpoint('approval', 0);
            this.beginTestingCheckpoint('approval', 1);
            this.testsComplete = true;
            this.approvalInProgress = false;
            this.narrationFlags.approved = true;
            supervisor.action = 'supervise';
            supervisor.actionProgress = 0.5;
            this.setStatus('ALL TESTS PASSED', 'The supervisor has cleared this farmer’s milk for the dump tank.');
        });
        this.sequences.add(sequence);
    }

    startCollectionTransfer() {
        if (this.collectionTransferStarted || this.disposed) return false;
        this.collectionTransferStarted = true;
        const supervisor = this.actors.get('supervisor');
        const collectionTarget = Math.min(
            1,
            this.collectionTankLevel + 1 / this.farmersPerDispatch,
        );
        const collectionWillBeFull = collectionTarget >= 0.999;
        const stages = [
            {
                kind: 'wait', duration: 4.2, pose: 'supervise',
                faceTarget: new THREE.Vector3(-10.5, 1.2, 1.3),
                label: 'CHILLING TRANSFER • DUMP TO COLLECTION TANK',
                detail: 'The dump tank is emptying through the filter, pump, and PHE. The cyan pipe effect shows chilled milk moving to the collection tank.',
                onStart: (director, actor, data) => {
                    data.dumpStart = director.dumpMilkLevel;
                    data.collectionStart = director.collectionTankLevel;
                    data.collectionTarget = collectionTarget;
                    director.transferStage = 'dump-to-collection';
                    director.transferMotorActive = true;
                    director.setChilledPipeActive(true);
                    actor.seated = true;
                },
                onUpdate: (director, actor, progress, data) => {
                    const eased = smooth(progress);
                    director.setDumpMilkLevel(THREE.MathUtils.lerp(data.dumpStart, 0, eased));
                    director.setCollectionTankLevel(THREE.MathUtils.lerp(
                        data.collectionStart,
                        data.collectionTarget,
                        eased,
                    ));
                },
                onEnd: (director) => {
                    director.setDumpMilkLevel(0);
                    director.setCollectionTankLevel(collectionTarget);
                    director.collectionTransferComplete = true;
                    director.transferMotorActive = false;
                    director.setChilledPipeActive(false);
                    director.transferStage = collectionWillBeFull
                        ? 'collection-full'
                        : 'collection-holding';
                },
            },
            ...(collectionWillBeFull ? [{
                kind: 'wait', duration: 0.65, pose: 'approved',
                label: 'COLLECTION TANK • 100%',
                detail: 'The illuminated tank gauge is full. The supervisor is leaving the chair to authorize outbound transfer.',
            },
            {
                kind: 'move', path: PATHS.supervisorToIot, speed: 1.3,
                label: 'SUPERVISOR • IOT CONTROL',
                detail: 'The supervisor is walking to the dispatch IoT panel.',
                onStart: (director, actor) => { actor.seated = false; },
            },
            {
                kind: 'wait', duration: 1.45, pose: 'operate',
                faceTarget: PLACEMENTS.dispatchIot,
                label: 'IOT MOTOR AUTHORIZATION',
                detail: 'The supervisor is activating the dispatch motor and silo agitator.',
                onEnd: (director) => {
                    director.dispatchMotorActive = true;
                    director.transferStage = 'collection-to-tanker';
                },
            },
            {
                kind: 'wait', duration: 4.5, pose: 'operate',
                faceTarget: PLACEMENTS.dispatchIot,
                label: 'CHILLED MILK • OUTBOUND TO TANKER',
                detail: 'The motor is transferring chilled milk from the collection tank to the waiting exterior tanker.',
                onStart: (director, actor, data) => {
                    data.collectionStart = director.collectionTankLevel;
                    director.dispatchMotorActive = true;
                    director.transferStage = 'collection-to-tanker';
                },
                onUpdate: (director, actor, progress, data) => {
                    director.setCollectionTankLevel(
                        THREE.MathUtils.lerp(data.collectionStart, 0, smooth(progress)),
                    );
                },
                onEnd: (director) => {
                    director.setCollectionTankLevel(0);
                    director.dispatchMotorActive = false;
                    director.outboundTransferComplete = true;
                    director.transferStage = 'outbound-complete';
                },
            },
            {
                kind: 'move', path: PATHS.supervisorFromIot, speed: 1.35,
                label: 'SUPERVISOR • RETURNING',
                detail: 'The IoT-authorized transfer is complete. The supervisor is returning to the monitoring chair.',
            },
            {
                kind: 'wait', duration: 0.45, pose: 'supervise',
                onStart: (director, actor) => {
                    actor.root.position.copy(PLACEMENTS.supervisor);
                    actor.root.rotation.y = -0.38;
                    actor.seated = true;
                },
            },
            ] : [{
                kind: 'wait', duration: 0.35, pose: 'supervise',
                label: `COLLECTION TANK • ${Math.round(collectionTarget * 100)}%`,
                detail: 'This farmer’s chilled milk is secure. The dump tank is clear for the next farmer.',
            }]),
        ];
        this.sequences.add(new MCCSequence(this, supervisor, stages, () => {
            supervisor.seated = true;
            supervisor.action = 'supervise';
            supervisor.actionProgress = 0.5;
            this.batchTransferComplete = true;
        }));
        return true;
    }

    createPourStages() {
        const stages = [];
        for (let index = 0; index < this.containerCount; index += 1) {
            stages.push({
                kind: 'wait', duration: 4.0, pose: 'pour',
                label: `POURING APPROVED MILK • CAN ${index + 1}/${this.containerCount}`,
                detail: 'The accepted milk is flowing into the MCC dump tank.',
                onStart: (director, actor, data) => {
                    data.can = director.props[`can${index}`];
                    data.canIndex = index;
                    data.start = data.can.position.clone();
                    data.startMilkLevel = director.dumpMilkLevel;
                    data.targetMilkLevel = (index + 1) / this.containerCount * this.farmerDumpLoad;
                    director.trolleyAttached = false;
                    director.narrationFlags.dumped = true;
                },
                onUpdate: (director, actor, progress, data) => director.updatePour(actor, progress, data),
                onEnd: (director, actor, data) => {
                    director.props.milkStream.visible = false;
                    director.setDumpMilkLevel(data.targetMilkLevel);
                    data.can.rotation.set(0, 0, 0);
                    director.trolleyAttached = true;
                    director.placeCansOnTrolley();
                },
            });
        }
        return stages;
    }

    canSlot(index) {
        const slots = [
            new THREE.Vector3(-0.22, 0.2, 0.05),
            new THREE.Vector3(0.22, 0.2, 0.05),
            new THREE.Vector3(0, 0.2, -0.25),
        ];
        const local = slots[index].clone();
        local.applyAxisAngle(UP, this.props.trolley.rotation.y);
        return local.add(this.props.trolley.position);
    }

    placeCansOnTrolley() {
        if (!this.props.trolley) return;
        for (let index = 0; index < 3; index += 1) {
            const can = this.props[`can${index}`];
            if (!can.visible || can.parent !== this.group) continue;
            can.position.copy(this.canSlot(index));
            can.rotation.set(0, this.props.trolley.rotation.y, 0);
        }
    }

    updateTrolleyFromFarmer() {
        if (!this.trolleyAttached || !this.activeFarmer) return;
        const offset = new THREE.Vector3(0, 0, -0.92).applyAxisAngle(UP, this.activeFarmer.root.rotation.y);
        this.props.trolley.position.copy(this.activeFarmer.root.position).add(offset);
        this.props.trolley.position.y = FLOOR_Y;
        this.props.trolley.rotation.y = this.activeFarmer.root.rotation.y + Math.PI;
        this.placeCansOnTrolley();
    }

    updatePour(actor, progress, data) {
        const can = data.can;
        const pickup = new THREE.Vector3(actor.root.position.x - 0.1, 1.15, actor.root.position.z + 0.15);
        const lip = new THREE.Vector3(-0.08, 1.88, 3.62);
        const returnPoint = this.canSlot(Number(can.name.match(/can(\d+)/i)?.[1]) || 0);
        if (progress < 0.2) {
            can.position.lerpVectors(data.start, pickup, smooth(progress / 0.2));
            can.rotation.z = 0;
        } else if (progress < 0.4) {
            const t = smooth((progress - 0.2) / 0.2);
            can.position.lerpVectors(pickup, lip, t);
            can.rotation.z = t * 1.18;
            this.props.milkStream.visible = false;
        } else if (progress < 0.78) {
            // Hold the can over the trough for a long, readable pour. The
            // liquid rises continuously throughout this phase rather than
            // jumping during the last few frames of the carry animation.
            can.position.copy(lip);
            can.rotation.z = 1.18;
            const flowProgress = smooth((progress - 0.4) / 0.38);
            const totalLevel = THREE.MathUtils.lerp(
                data.startMilkLevel,
                data.targetMilkLevel,
                flowProgress,
            );
            this.setDumpMilkLevel(totalLevel);
            const streamStart = can.position.clone().add(new THREE.Vector3(-0.25, 0.34, 0));
            const surfaceY = THREE.MathUtils.lerp(
                this.dumpTank.minY,
                this.dumpTank.maxY,
                totalLevel,
            );
            const streamEnd = new THREE.Vector3(-1.28, surfaceY + 0.025, 3.62);
            this.setCurvedStreamBetween(this.props.milkStream, streamStart, streamEnd);
        } else {
            this.props.milkStream.visible = false;
            const t = smooth((progress - 0.78) / 0.22);
            can.position.lerpVectors(lip, returnPoint, t);
            can.rotation.z = (1 - t) * 1.18;
        }
    }

    setCurvedStreamBetween(stream, start, end, radius = 0.045) {
        const length = start.distanceTo(end);
        if (length < 0.01) {
            stream.visible = false;
            return;
        }
        stream.visible = true;
        // Real poured milk leaves the lip mostly moving sideways and only
        // curves sharply downward as it falls (projectile motion), rather
        // than tracing a straight line to the tank surface. The control
        // point advances further along the horizontal (pour) direction than
        // it drops vertically, bowing the tube into that falling-arc shape.
        const control = new THREE.Vector3(
            THREE.MathUtils.lerp(start.x, end.x, 0.7),
            THREE.MathUtils.lerp(start.y, end.y, 0.22),
            THREE.MathUtils.lerp(start.z, end.z, 0.7),
        );
        const curve = new THREE.QuadraticBezierCurve3(start, control, end);
        stream.geometry?.dispose();
        stream.geometry = new THREE.TubeGeometry(curve, 14, radius, 6, false);
        stream.position.set(0, 0, 0);
        stream.scale.set(1, 1, 1);
        stream.quaternion.identity();
    }

    setStreamBetween(stream, start, end) {
        const midpoint = start.clone().add(end).multiplyScalar(0.5);
        const direction = end.clone().sub(start);
        const length = direction.length();
        stream.visible = length > 0.01;
        stream.position.copy(midpoint);
        stream.scale.set(1, length, 1);
        stream.quaternion.setFromUnitVectors(UP, direction.normalize());
    }

    canActorMove() {
        // NPCs and the player pass freely through one another — only the
        // props below (and the plant's static geometry, checked elsewhere)
        // still block a step.
        return true;
    }

    getDynamicObstacles() {
        const obstacles = [];
        if (this.props.chair?.visible) {
            this.props.chair.getWorldPosition(_worldPosition);
            obstacles.push({ id: 'supervisor-chair', x: _worldPosition.x, z: _worldPosition.z, radius: 0.48 });
        }
        if (this.props.trolley?.visible) {
            this.props.trolley.getWorldPosition(_worldPosition);
            obstacles.push({ id: 'milk-can-trolley', x: _worldPosition.x, z: _worldPosition.z, radius: 0.58 });
        }
        return obstacles;
    }

    resolvePlayerCollision(current, previous) {
        if (!this.ready || this.disposed) return false;
        return resolveCircleMovementXZ(current, previous, this.getDynamicObstacles(), PLAYER_RADIUS);
    }

    update(delta) {
        if (this.disposed) return;
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale * this.paceMultiplier;
        this.time += dt;

        for (const sequence of [...this.sequences]) {
            sequence.update(dt);
            if (sequence.complete) this.sequences.delete(sequence);
        }
        for (const actor of this.actors.values()) actor.updatePose(dt, this.time);
        this.updateDumpMilkEffects();
        this.updateTransferEquipment(dt);

        if (this.trolleyAttached) this.updateTrolleyFromFarmer();

        if (this.loopStarted && this.autoContinue && this.ready && this.sequences.size === 0) {
            this.cycleCooldown = Math.max(0, this.cycleCooldown - dt);
            if (this.cycleCooldown <= 0) this.startCycle();
        }

        this.narration?.update();
    }

    getDebugState() {
        const actorState = {};
        for (const [id, actor] of this.actors) {
            actorState[id] = {
                active: actor.active && actor.root.visible,
                position: actor.root.position.toArray().map((value) => Number(value.toFixed(3))),
                rotationY: Number(actor.root.rotation.y.toFixed(3)),
                action: actor.action,
                moving: actor.moving,
                blocked: actor.blocked,
            };
        }
        return {
            ready: this.ready,
            cycle: this.cycleIndex,
            completedCycles: this.completedCycles,
            completedFarmerBatches: this.completedFarmerBatches,
            currentDispatchBatchCount: this.currentDispatchBatchCount,
            farmersPerDispatch: this.farmersPerDispatch,
            lastCompletedBatch: this.lastCompletedBatch ? { ...this.lastCompletedBatch } : null,
            lastCompletedDispatch: this.lastCompletedDispatch ? { ...this.lastCompletedDispatch } : null,
            farmerGender: this.activeFarmerGender,
            containerCount: this.containerCount,
            tests: {
                reception: this.tech1Complete,
                sensory: this.tech1Complete,
                analyzer: this.tech2Complete,
                approved: this.testsComplete,
            },
            status: { ...this.status },
            narration: this.narration?.getState() ?? null,
            narrationFlags: { ...this.narrationFlags },
            counterTopY: Number(this.counterTopY.toFixed(3)),
            workstationInstalled: Boolean(
                this.props.samplingDock
                && this.props.inspectionStation
                && this.props.sampleRack
                && this.props.analyzer
                && this.props.rinseWaste
            ),
            analyzerState: this.analyzerState,
            dumpMilkLevel: Number(this.dumpMilkLevel.toFixed(3)),
            dumpMilkY: Number((this.dumpMilkSurfaceY ?? 0).toFixed(3)),
            dumpMilkVisible: Boolean(this.props.dumpMilkVolume?.visible),
            dumpMilkVolumeHeight: Number((
                this.props.dumpMilkVolume?.geometry?.userData?.currentHeight ?? 0
            ).toFixed(3)),
            dumpMilkIntegratedVolume: Boolean(
                this.props.dumpMilk === this.props.dumpMilkVolume
                && Array.isArray(this.props.dumpMilkVolume?.material)
                && this.props.dumpMilkVolume.material.length === 2
                && !this.group.getObjectByName('MCC_RUNTIME_DUMP_TANK_MILK_LEVEL')
            ),
            dumpMilkRippleCount: this.props.dumpMilkRipples?.length ?? 0,
            dumpMilkFootprint: [this.dumpTank.sizeX, this.dumpTank.sizeZ],
            dumpMilkBottomFootprint: [this.dumpTank.bottomSizeX, this.dumpTank.bottomSizeZ],
            dumpMilkCapacityCans: this.dumpTank.capacityCans,
            dumpMilkBatchPeak: Number(this.farmerDumpLoad.toFixed(3)),
            dumpTankMinY: Number(this.dumpTank.minY.toFixed(3)),
            dumpTankMaxY: Number(this.dumpTank.maxY.toFixed(3)),
            dumpTankMeasuredFromVisual: Boolean(this.dumpTank.measuredFromVisual),
            collectionTankLevel: Number(this.collectionTankLevel.toFixed(3)),
            collectionGaugeMounted: Boolean(this.props.collectionGauge?.parent),
            collectionTransferStarted: this.collectionTransferStarted,
            collectionTransferComplete: this.collectionTransferComplete,
            outboundTransferComplete: this.outboundTransferComplete,
            transferStage: this.transferStage,
            transferMotorActive: this.transferMotorActive,
            dispatchMotorActive: this.dispatchMotorActive,
            chilledPipeActive: this.chilledPipeActive,
            chilledPipeReference: this.root.getObjectByName('MCC_PHE_TO_SILO_PIPE')?.name ?? null,
            sequenceCount: this.sequences.size,
            waitingForTrigger: this.ready && !this.loopStarted && this.sequences.size === 0,
            autoContinue: this.autoContinue,
            cycleCooldown: Number(this.cycleCooldown.toFixed(3)),
            oneShot: false,
            dynamicObstacleCount: this.getDynamicObstacles().filter((item) => item.enabled !== false).length,
            actors: actorState,
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.sequences.clear();
        this.narration?.dispose();
        this.narration = null;
        this.statusIndicators?.remove('mcc-farmer-testing');
        this.statusIndicators?.remove('mcc-analyzer-quality');
        for (const actor of this.actors.values()) actor.character?.dispose();
        this.root.remove(this.group);
        for (const prop of [
            this.props.milkStream,
            this.props.sampleStream,
            this.props.dumpMilkVisual,
            this.props.collectionGauge,
            this.props.iotRoomLabel,
        ]) {
            prop?.traverse((object) => {
                object.geometry?.dispose();
                if (Array.isArray(object.material)) {
                    for (const material of object.material) material?.dispose();
                } else {
                    object.material?.dispose();
                }
            });
        }
        this.props.analyzerTestingLight?.material?.dispose();
        this.props.analyzerPassLight?.material?.dispose();
        this.props.inspectionLight?.material?.dispose();
        this.props.collectionGaugeLabelTexture?.dispose();
        this.props.iotRoomLabelTexture?.dispose();
        this.hud.dispose();
        this.actors.clear();
        this.props = {};
    }
}
