import * as THREE from 'three';
import {
    MPPBaseDirector,
    MPPSequence,
    createRuntimeCrate,
    createSampleVial,
    samplePolyline,
} from './mpp-workflow.js';

const FLOOR_Y = 0.08;
const CREAM_CRATE_COUNT = 6;
const PACKED_CRATE_COUNT = 9;
const BOTTLES_PER_CRATE = 10;
const BULK_BOTTLE_COUNT = PACKED_CRATE_COUNT * BOTTLES_PER_CRATE;
const BULK_BOTTLE_HEADWAY = 0.38;
const BULK_BOTTLE_TRAVEL_SECONDS = 3.8;
const FLOW_PARTICLE_COUNT = 14;
const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);
const _quaternion = new THREE.Quaternion();

const point = (x, z, y = FLOOR_Y) => new THREE.Vector3(x, y, z);
const clamp01 = (value) => Math.max(0, Math.min(1, value));
const smooth = (value) => {
    const t = clamp01(value);
    return t * t * (3 - 2 * t);
};

export const GPP_WORKFLOW_COUNTS = Object.freeze({
    creamCrates: CREAM_CRATE_COUNT,
    packedCrates: PACKED_CRATE_COUNT,
    bottlesPerCrate: BOTTLES_PER_CRATE,
    packedBottles: BULK_BOTTLE_COUNT,
    coldStorageWorkers: 3,
    finalTransferWorkers: 4,
    voiceLines: 37,
});

export const GPP_NARRATION_CAPTIONS = Object.freeze([
    'Welcome to our Ghee Processing Plant, where fresh milk begins its carefully controlled journey into pure ghee.',
    'Before milk enters production, it must first prove its quality.',
    'A sample from the incoming milk is handed to the laboratory team for detailed testing.',
    'The milk can move ahead only after every required quality parameter is verified.',
    'Composition, sensory characteristics, purity, and overall quality are checked.',
    'Seventy-two quality parameters are assessed against the required standards.',
    'Only milk that passes every check is approved for processing.',
    'With quality checks complete, the milk is ready to be received into the plant.',
    'The IoT-controlled receiving system keeps the transfer monitored and controlled.',
    'The approved milk now begins its journey through the processing plant.',
    'Chilled milk is transferred into the raw-milk storage tank.',
    'It is held safely under controlled conditions before processing continues.',
    'Controlled storage preserves quality and keeps production flowing steadily.',
    'The milk is pasteurised, temperature-adjusted in the plate heat exchanger, and sent to the cream separator.',
    'Cream moves forward for ghee preparation while low-fat milk is transferred separately.',
    'The low-fat milk is stored for use in other dairy products.',
    'Freshly separated cream is transferred to cold storage.',
    'The process does not move directly to churning.',
    'The cream remains under controlled cold conditions for about two days so it can crystallise.',
    'Crystallisation prepares the cream for efficient churning and high-quality ghee.',
    'Inside cold storage, cream-filled crates are organised systematically.',
    'Workers manage the crates between the storage positions.',
    'This creates an organised, controlled, and continuous cold-storage flow.',
    'After crystallisation is complete, the cream is ready for churning.',
    'The crystallised cream is collected from cold storage and moved to the cream churner.',
    'The next transformation begins here.',
    'The prepared cream is fed into the cream churner.',
    'Controlled churning separates and forms the butter.',
    'The butter is transferred to the boiling tank for the critical ghee-making stage.',
    'The butter is slowly boiled for approximately one hour.',
    'Steam provides controlled, uniform heat instead of direct heating.',
    'Indirect heating prevents burning and unwanted clots while the desired texture develops.',
    'After boiling, the ghee settles naturally, passes through UV filtration, and enters the packaging line; the first bottle remains part of the quality journey.',
    'A finished-product sample returns to the laboratory for final verification.',
    'The packed batch is checked for moisture, fat, peroxide value, adulteration, and sensory quality.',
    'Only a batch that passes all final checks is cleared for storage.',
    'The approved packed-ghee batch is transferred to cold storage under controlled conditions until dispatch.',
]);

// Start times are taken from the supplied MP3 durations. The visual sequence
// follows the same five-minute story even when browser autoplay is blocked, so
// audio permission can never freeze the factory.
const T = Object.freeze({
    ARRIVAL: 0,
    SAMPLE_HANDOFF: 15.912,
    INTAKE_TEST_DETAILS: 27.432,
    INTAKE_TEST_PARAMETERS: 38.208,
    INTAKE_TEST_FINAL: 45.216,
    INTAKE_APPROVED: 50.304,
    RAW_STORAGE: 72.72,
    PASTEURISATION: 92.736,
    LOW_FAT_STORAGE: 114.552,
    CREAM_COLD_STORAGE: 129.144,
    COLD_ORGANISING: 150.768,
    CRYSTALLISATION_READY: 173.184,
    CHURN_PREP: 182.976,
    BOILING: 193.464,
    SETTLING_AND_PACKING: 222.072,
    FIRST_BOTTLE_WINDOW: 248,
    FINAL_SAMPLE: 265.08,
    FINAL_TEST_DETAILS: 271.008,
    FINAL_QA_REQUESTED: 285.384,
    BULK_PACKAGING_REQUESTED: 292.608,
});

const P = Object.freeze({
    entry: point(326.1, 21.4),
    entryHall: point(323.2, 23.5),
    labOutside: point(307.2, 29.2),
    labDoor: point(305.8, 30.6),
    receptionChairOne: point(337.45, 25.6),
    receptionChairTwo: point(341.75, 25.65),
    receptionApproach: point(337.8, 23.9),
    receptionScreen: point(337.5, 27.25),
    receivingPanel: point(327.2, 37.2),
    rawControl: point(328.7, -38.2),
    pasteuriserControl: point(280.9, -41.1),
    pheControl: point(253.1, -40.1),
    separatorControl: point(234.2, -8.8),
    separatorWait: point(237.6, -6.2),
    creamGateOuter: point(278.05, 18.15),
    creamGateInner: point(278.05, 22.25),
    churner: point(217.4, 1.1),
    churnerPour: point(219.4, 2.25),
    churnPanel: point(217.45, 1.15),
    boilingPanel: point(213.55, 10.3),
    uvPanel: point(233.1, -3.2),
    packagingPanel: point(237.7, 19.65),
    packagingWorker: point(242.2, 24.45),
    packagingPickup: point(246.3, 24.5),
    packedCrateLoading: new THREE.Vector3(247.05, 0.82, 26.8),
    packedGateOuter: point(229.35, -43.25),
    packedGateInner: point(226.9, -46.15),
});

const RAW_FLOW_PATH = Object.freeze([
    new THREE.Vector3(331.4, 2.2, -50.4),
    new THREE.Vector3(322, 2.2, -42),
    new THREE.Vector3(286, 2.2, -42),
]);
const PHE_FLOW_PATH = Object.freeze([
    new THREE.Vector3(286, 2.25, -42),
    new THREE.Vector3(253, 2.25, -41),
    new THREE.Vector3(234, 2.25, -10),
]);
const CREAM_FLOW_PATH = Object.freeze([
    new THREE.Vector3(234, 1.6, -9),
    new THREE.Vector3(232, 1.25, -5),
    new THREE.Vector3(231, 1.05, -1.5),
]);
const GHEE_FLOW_PATH = Object.freeze([
    new THREE.Vector3(217.5, 2.1, 1.2),
    new THREE.Vector3(213.6, 2.1, 10.3),
    new THREE.Vector3(233.1, 2.1, -3.2),
    new THREE.Vector3(237.7, 2.1, 19.7),
]);
const BOTTLE_BELT_PATH = Object.freeze([
    new THREE.Vector3(235.25, 1.72, 20.8),
    new THREE.Vector3(235.25, 1.72, 22.3),
    new THREE.Vector3(238.6, 1.72, 24.5),
    new THREE.Vector3(246.3, 1.72, 24.5),
]);

const GPP_HUD_STYLE = `
.gpp-workflow-hud{position:fixed;left:max(14px,env(safe-area-inset-left));bottom:max(88px,calc(env(safe-area-inset-bottom) + 76px));z-index:121;width:min(430px,calc(100vw - 28px));box-sizing:border-box;padding:11px 13px;border:1px solid rgba(106,224,191,.58);border-radius:14px;background:linear-gradient(145deg,rgba(7,33,30,.96),rgba(8,24,31,.94));box-shadow:0 9px 28px rgba(0,0,0,.34);color:#effff9;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;pointer-events:none;opacity:0;transform:translateY(8px);transition:opacity .2s ease,transform .2s ease}
.gpp-workflow-hud[data-visible='true']{opacity:1;transform:none}
.gpp-workflow-hud__top{display:flex;align-items:center;gap:8px;min-width:0}
.gpp-workflow-hud__stage{min-width:0;flex:1;color:#7de7c4;font-size:10px;font-weight:850;line-height:1.15;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.gpp-workflow-hud__audio{display:inline-flex;align-items:center;gap:5px;min-height:30px;padding:5px 9px;border:1px solid rgba(137,235,207,.45);border-radius:999px;background:rgba(18,72,63,.72);color:#dffff5;font:750 10px/1 Inter,system-ui,sans-serif;pointer-events:auto;cursor:pointer}
.gpp-workflow-hud__detail{margin-top:4px;color:#cae4df;font-size:11px;line-height:1.3}
.gpp-workflow-hud__narration{display:grid;grid-template-columns:auto 1fr;gap:7px;margin-top:8px;padding-top:8px;border-top:1px solid rgba(118,210,187,.2)}
.gpp-workflow-hud__voice{color:#6eddbb;font-size:10px;font-weight:850;line-height:1.35;white-space:nowrap}
.gpp-workflow-hud__caption{color:#f4fffc;font-size:12px;font-weight:620;line-height:1.35;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
@media(max-width:700px){.gpp-workflow-hud{left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom) + 112px);width:auto;padding:9px 11px}.gpp-workflow-hud__detail{display:none}.gpp-workflow-hud__caption{font-size:11px;-webkit-line-clamp:2}.gpp-workflow-hud__narration{margin-top:6px;padding-top:6px}}
@media(prefers-reduced-motion:reduce){.gpp-workflow-hud{transition:none}}
`;

function installHudStyle(documentRef) {
    if (!documentRef || documentRef.getElementById('gpp-workflow-hud-style')) return;
    const style = documentRef.createElement('style');
    style.id = 'gpp-workflow-hud-style';
    style.textContent = GPP_HUD_STYLE;
    documentRef.head.appendChild(style);
}

export class GPPWorkflowHUD {
    constructor({ documentRef = globalThis.document } = {}) {
        this.document = documentRef;
        this.element = null;
        this.audioButton = null;
        this.audioToggle = null;
        if (!this.document) return;
        installHudStyle(this.document);
        this.element = this.document.createElement('section');
        this.element.className = 'gpp-workflow-hud';
        this.element.dataset.visible = 'false';
        this.element.setAttribute('aria-live', 'polite');
        this.element.innerHTML = `
            <div class="gpp-workflow-hud__top">
                <div class="gpp-workflow-hud__stage" data-gpp-stage>Ghee Processing Plant</div>
                <button class="gpp-workflow-hud__audio" type="button" data-gpp-audio aria-label="Toggle GPP narration">&#9654; Voice</button>
            </div>
            <div class="gpp-workflow-hud__detail" data-gpp-detail></div>
            <div class="gpp-workflow-hud__narration">
                <div class="gpp-workflow-hud__voice" data-gpp-voice>Voice 1/37</div>
                <div class="gpp-workflow-hud__caption" data-gpp-caption></div>
            </div>`;
        this.stage = this.element.querySelector('[data-gpp-stage]');
        this.detail = this.element.querySelector('[data-gpp-detail]');
        this.voice = this.element.querySelector('[data-gpp-voice]');
        this.caption = this.element.querySelector('[data-gpp-caption]');
        this.audioButton = this.element.querySelector('[data-gpp-audio]');
        this.audioButton.addEventListener('click', () => this.audioToggle?.());
        this.document.body.appendChild(this.element);
    }

    setAudioToggle(callback) { this.audioToggle = callback; }

    show(title, detail = '') {
        if (!this.element) return;
        this.stage.textContent = title;
        this.detail.textContent = detail;
        this.element.dataset.visible = 'true';
    }

    setNarration({ index = 0, total = 37, caption = '', state = 'ready' } = {}) {
        if (!this.element) return;
        this.voice.textContent = `Voice ${Math.min(total, index + 1)}/${total}`;
        this.caption.textContent = caption;
        const labels = {
            blocked: '\u25b6 Play voice',
            muted: '\u{1f507} Voice off',
            playing: '\u{1f50a} Voice on',
            complete: '\u2713 Voice complete',
            ready: '\u25b6 Voice',
        };
        this.audioButton.textContent = labels[state] ?? labels.ready;
        this.audioButton.dataset.state = state;
    }

    hide() {
        if (this.element) this.element.dataset.visible = 'false';
    }

    dispose() {
        this.audioToggle = null;
        this.element?.remove();
        this.element = null;
    }
}

export class GPPNarrationPlayer {
    constructor({
        baseUrl,
        hud,
        getVolume = () => 1,
        audioFactory = () => new Audio(),
    }) {
        this.baseUrl = String(baseUrl ?? '').replace(/^\.\//, '/').replace(/\/$/, '');
        this.hud = hud;
        this.getVolume = getVolume;
        this.audio = audioFactory();
        this.index = 0;
        this.started = false;
        this.complete = false;
        this.blocked = false;
        this.muted = false;
        this.disposed = false;
        this.playbackRate = 1;
        this.onEnded = () => this.advance();
        this.onError = () => this.advance();
        this.audio.preload = 'auto';
        this.audio.addEventListener?.('ended', this.onEnded);
        this.audio.addEventListener?.('error', this.onError);
        this.hud?.setAudioToggle?.(() => this.toggle());
        this.syncHud('ready');
    }

    cueUrl(index) {
        return `${this.baseUrl}/${String(index + 1).padStart(3, '0')}.mp3`;
    }

    syncHud(forcedState = null) {
        const state = forcedState ?? (
            this.complete ? 'complete'
                : this.muted ? 'muted'
                    : this.blocked ? 'blocked'
                        : this.started ? 'playing'
                            : 'ready'
        );
        this.hud?.setNarration?.({
            index: this.index,
            total: GPP_NARRATION_CAPTIONS.length,
            caption: GPP_NARRATION_CAPTIONS[this.index] ?? GPP_NARRATION_CAPTIONS.at(-1),
            state,
        });
    }

    start() {
        if (this.started || this.disposed) return false;
        this.started = true;
        this.playCue(0);
        return true;
    }

    playCue(index) {
        if (this.disposed || index >= GPP_NARRATION_CAPTIONS.length) {
            this.complete = true;
            this.audio.pause?.();
            this.syncHud('complete');
            return;
        }
        this.index = index;
        this.blocked = false;
        this.audio.src = this.cueUrl(index);
        this.audio.currentTime = 0;
        this.audio.volume = clamp01(Number(this.getVolume?.()) || 0);
        this.audio.muted = this.muted;
        this.audio.playbackRate = this.playbackRate;
        this.audio.load?.();
        this.syncHud();
        const result = this.audio.play?.();
        result?.catch?.(() => {
            if (this.disposed) return;
            this.blocked = true;
            this.syncHud('blocked');
        });
    }

    advance() {
        if (this.disposed || this.complete) return;
        this.playCue(this.index + 1);
    }

    toggle() {
        if (this.disposed || this.complete) return false;
        if (this.blocked || this.audio.paused) {
            this.blocked = false;
            this.muted = false;
            this.audio.muted = false;
            const result = this.audio.play?.();
            result?.then?.(() => this.syncHud('playing')).catch?.(() => {
                this.blocked = true;
                this.syncHud('blocked');
            });
            return true;
        }
        this.muted = !this.muted;
        this.audio.muted = this.muted;
        this.syncHud();
        return true;
    }

    setPlaybackRate(value) {
        this.playbackRate = THREE.MathUtils.clamp(Number(value) || 1, 0.5, 4);
        this.audio.playbackRate = this.playbackRate;
    }

    update() {
        if (this.disposed) return;
        this.audio.volume = clamp01(Number(this.getVolume?.()) || 0);
    }

    getState() {
        return {
            started: this.started,
            complete: this.complete,
            blocked: this.blocked,
            muted: this.muted,
            cue: this.index + 1,
            total: GPP_NARRATION_CAPTIONS.length,
            src: this.audio.src || this.cueUrl(this.index),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.audio.pause?.();
        this.audio.removeEventListener?.('ended', this.onEnded);
        this.audio.removeEventListener?.('error', this.onError);
        this.audio.removeAttribute?.('src');
        this.audio.load?.();
    }
}

function markRuntimeObject(root) {
    root.traverse((object) => {
        object.userData.ignoreCollision = true;
        object.userData.ignoreEditorSelection = true;
        if (!object.isMesh) return;
        object.castShadow = true;
        object.receiveShadow = true;
    });
    return root;
}

function createProcessFlow() {
    const geometry = new THREE.SphereGeometry(0.105, 7, 5);
    const material = new THREE.MeshStandardMaterial({
        name: 'GPP_RUNTIME_PROCESS_FLOW_MATERIAL',
        color: 0xb9efff,
        emissive: 0x168fb7,
        emissiveIntensity: 1.7,
        roughness: 0.38,
        metalness: 0.04,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, FLOW_PARTICLE_COUNT);
    mesh.name = 'GPP_RUNTIME_PROCESS_FLOW';
    mesh.count = 0;
    mesh.frustumCulled = false;
    markRuntimeObject(mesh);
    return { mesh, path: [], elapsed: 0, speed: 0.12 };
}

function createGheeBottle(name = 'GPP_RUNTIME_GHEE_BOTTLE') {
    const group = new THREE.Group();
    group.name = name;
    const glass = new THREE.MeshStandardMaterial({
        name: 'GPP_RUNTIME_GHEE_GLASS',
        color: 0xffb21c,
        emissive: 0x7a3000,
        emissiveIntensity: 0.16,
        roughness: 0.24,
        metalness: 0.02,
        transparent: true,
        opacity: 0.9,
    });
    const capMaterial = new THREE.MeshStandardMaterial({
        name: 'GPP_RUNTIME_GHEE_CAP',
        color: 0xf4e7bd,
        roughness: 0.58,
    });
    const labelMaterial = new THREE.MeshStandardMaterial({
        name: 'GPP_RUNTIME_GHEE_LABEL',
        color: 0x168b68,
        roughness: 0.62,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.145, 0.46, 10), glass);
    body.position.y = 0.25;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.09, 10), capMaterial);
    cap.position.y = 0.525;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.148, 0.13, 10, 1, true), labelMaterial);
    label.position.y = 0.27;
    group.add(body, cap, label);
    return markRuntimeObject(group);
}

function createCreamCrate(index) {
    const crate = createRuntimeCrate(`GPP_RUNTIME_CREAM_CRATE_${String(index + 1).padStart(2, '0')}`);
    const creamMaterial = new THREE.MeshStandardMaterial({
        name: 'GPP_RUNTIME_CRYSTALLISING_CREAM',
        color: 0xfff3c9,
        roughness: 0.72,
    });
    const fill = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.42, 0.62), creamMaterial);
    fill.name = `${crate.name}_CREAM_FILL`;
    fill.position.y = 0.22;
    fill.scale.y = 0.01;
    crate.add(fill);
    crate.userData.fill = fill;
    crate.userData.filled = false;
    crate.userData.stored = false;
    crate.userData.returned = false;
    crate.visible = false;
    return crate;
}

function setPackedCrateBottleCount(crate, count) {
    const bottles = crate.userData.bottles;
    const safeCount = Math.max(0, Math.min(BOTTLES_PER_CRATE, Math.floor(count)));
    bottles.count = safeCount;
    for (let index = 0; index < safeCount; index += 1) {
        const column = index % 5;
        const row = Math.floor(index / 5);
        _position.set((column - 2) * 0.19, 0.43, (row - 0.5) * 0.34);
        _matrix.compose(_position, _quaternion, _scale);
        bottles.setMatrixAt(index, _matrix);
    }
    bottles.instanceMatrix.needsUpdate = true;
    crate.userData.bottleCount = safeCount;
}

function createPackedCrate(index) {
    const crate = createRuntimeCrate(`GPP_RUNTIME_PACKED_CRATE_${String(index + 1).padStart(2, '0')}`);
    const geometry = new THREE.CylinderGeometry(0.07, 0.082, 0.42, 8);
    const material = new THREE.MeshStandardMaterial({
        name: 'GPP_RUNTIME_PACKED_GHEE',
        color: 0xf3a71e,
        emissive: 0x7d3400,
        emissiveIntensity: 0.12,
        roughness: 0.42,
        metalness: 0.02,
    });
    const bottles = new THREE.InstancedMesh(geometry, material, BOTTLES_PER_CRATE);
    bottles.name = `${crate.name}_TEN_BOTTLES`;
    bottles.frustumCulled = false;
    crate.add(bottles);
    crate.userData.bottles = bottles;
    crate.userData.full = false;
    crate.userData.stored = false;
    setPackedCrateBottleCount(crate, 0);
    crate.visible = false;
    return crate;
}

function creamFillPosition(index) {
    return new THREE.Vector3(230.2 + (index % 3) * 1.38, 0.82, -3.3 + Math.floor(index / 3) * 1.45);
}

function creamFreshStoragePosition(index) {
    return new THREE.Vector3(273.25 + (index % 2) * 1.25, 0.82, 25.3 + Math.floor(index / 2) * 2.2);
}

function creamCrystalStoragePosition(index) {
    return new THREE.Vector3(281.65 + (index % 2) * 1.25, 0.82, 25.3 + Math.floor(index / 2) * 2.2);
}

function creamChurnStagingPosition(index) {
    return new THREE.Vector3(221.1 + (index % 3) * 1.35, 0.82, -0.8 + Math.floor(index / 3) * 1.45);
}

function packedStagingPosition(index) {
    return new THREE.Vector3(246.2 + (index % 3) * 1.32, 0.82, 27.2 + Math.floor(index / 3) * 1.2);
}

function packedStoragePosition(index) {
    return new THREE.Vector3(210.5 + (index % 3) * 1.45, 0.82, -36.2 - Math.floor(index / 3) * 1.35);
}

function actorBusy(director, actorId) {
    return [...director.sequences].some((sequence) => (
        !sequence.complete && sequence.actor?.id === actorId
    ));
}

export class GPPInteriorWorkflowDirector extends MPPBaseDirector {
    constructor({
        root,
        hud = null,
        statusIndicators = null,
        voiceBaseUrl = '/public/assets/audio/gpp-storyline',
        getVolume = () => 1,
        audioFactory = () => new Audio(),
        onComplete = null,
        ...options
    }) {
        const resolvedHud = hud ?? new GPPWorkflowHUD();
        super({
            ...options,
            root,
            hud: resolvedHud,
            groupName: 'GPP_INTERIOR_WORKFLOW_RUNTIME',
            actorNamePrefix: 'GPP_RUNTIME',
            movementSpeedMultiplier: options.movementSpeedMultiplier ?? 1.55,
        });
        this.statusIndicators = statusIndicators;
        this.voiceBaseUrl = voiceBaseUrl;
        this.getVolume = getVolume;
        this.audioFactory = audioFactory;
        this.onComplete = onComplete;
        this.narration = null;
        this.started = false;
        this.timelineElapsed = 0;
        this.timelineEventIndex = 0;
        this.currentTimelineEvent = 'loading';
        this.rawQaPassed = false;
        this.rawTestingMilestone = 0;
        this.creamFillElapsed = 0;
        this.creamFillingActive = false;
        this.creamFillingComplete = false;
        this.creamStoredCount = 0;
        this.creamRetrievalRequested = false;
        this.creamRetrievalStarted = false;
        this.creamReturnedCount = 0;
        this.churnRequested = false;
        this.churnPouringStarted = false;
        this.creamCratesPoured = 0;
        this.downstreamRequested = false;
        this.downstreamStarted = false;
        this.packagingAuthorized = false;
        this.firstBottleWindowOpen = false;
        this.firstBottleStarted = false;
        this.firstBottleInFlight = false;
        this.firstBottleElapsed = 0;
        this.finalSampleDelivered = false;
        this.finalQaRequested = false;
        this.finalQaPassed = false;
        this.bulkPackagingRequested = false;
        this.bulkPackagingActive = false;
        this.bulkBottleSpawnTimer = 0;
        this.bulkBottlesSpawned = 0;
        this.bulkBottlesPacked = 0;
        this.finalCratesFilled = 0;
        this.finalTransferStarted = false;
        this.finalCratesStored = 0;
        this.workflowComplete = false;
        this.flow = null;
        this.creamCrates = [];
        this.packedCrates = [];
        this.bulkBottlePool = [];
        this.firstBottle = null;
        this.indicatorAnchors = {};
        this.status = {
            title: 'GHEE PROCESSING PLANT',
            detail: 'Preparing the narrated production line…',
        };
        this.timelineEvents = [
            [T.ARRIVAL, 'reception-arrival', () => this.startReceptionArrival()],
            [T.SAMPLE_HANDOFF, 'incoming-sample-test', () => this.startIncomingLabTest()],
            [T.INTAKE_TEST_DETAILS, 'incoming-quality-details', () => this.setRawTestingMilestone(1)],
            [T.INTAKE_TEST_PARAMETERS, 'seventy-two-parameters', () => this.setRawTestingMilestone(2)],
            [T.INTAKE_TEST_FINAL, 'incoming-quality-final', () => this.setRawTestingMilestone(3)],
            [T.INTAKE_APPROVED, 'milk-receiving', () => this.approveIncomingMilk()],
            [T.RAW_STORAGE, 'raw-storage', () => this.startRawStorageFlow()],
            [T.PASTEURISATION, 'pasteurisation-phe-separator', () => this.startPasteurisationFlow()],
            [T.LOW_FAT_STORAGE, 'separation', () => this.startSeparationFlow()],
            [T.CREAM_COLD_STORAGE, 'cream-cold-storage', () => this.startCreamColdStorageFlow()],
            [T.COLD_ORGANISING, 'cold-storage-organising', () => this.showColdOrganisingStage()],
            [T.CRYSTALLISATION_READY, 'crystallised-cream-return', () => this.requestCreamRetrieval()],
            [T.CHURN_PREP, 'cream-churning', () => this.requestChurnSequence()],
            [T.BOILING, 'controlled-boiling', () => this.showBoilingStage()],
            [T.SETTLING_AND_PACKING, 'settling-filtration-packaging', () => this.requestDownstreamSequence()],
            [T.FIRST_BOTTLE_WINDOW, 'first-packed-bottle', () => this.openFirstBottleWindow()],
            [T.FINAL_SAMPLE, 'final-sample', () => this.showFinalSampleStage()],
            [T.FINAL_TEST_DETAILS, 'final-quality-details', () => this.showFinalQaDetails()],
            [T.FINAL_QA_REQUESTED, 'final-quality-approved', () => this.requestFinalQaApproval()],
            [T.BULK_PACKAGING_REQUESTED, 'quality-assured-packaging', () => this.requestBulkPackaging()],
        ];
    }

    // These actors follow fixed, lane-separated production choreography. If
    // they are treated as reciprocal dynamic blockers at a shared cold-room
    // doorway, two carriers can pin the returning worker and deadlock the
    // entire batch. They remain player obstacles through getDynamicObstacles;
    // only actor-to-actor blocking is disabled for their scripted movement.
    localObstacles() {
        return [];
    }

    async init() {
        try {
            this.buildRuntime();
            await Promise.all([...this.actors.values()].map((actor) => actor.character.whenReady()));
            if (this.disposed) return false;
            this.ready = true;
            this.installIndicators();
            this.narration = new GPPNarrationPlayer({
                baseUrl: this.voiceBaseUrl,
                hud: this.hud,
                getVolume: this.getVolume,
                audioFactory: this.audioFactory,
            });
            this.start();
            return true;
        } catch (error) {
            console.error('[gpp-workflow] failed to initialize GPP storyline', error);
            this.setStatus('GPP WORKFLOW UNAVAILABLE', 'The plant remains explorable, but the narrated process could not be prepared.');
            return false;
        }
    }

    addIndicatorAnchor(id, position) {
        const anchor = new THREE.Object3D();
        anchor.name = `GPP_RUNTIME_INDICATOR_${id.toUpperCase()}`;
        anchor.position.copy(position);
        anchor.userData.ignoreCollision = true;
        anchor.userData.ignoreEditorSelection = true;
        this.group.add(anchor);
        this.indicatorAnchors[id] = anchor;
        return anchor;
    }

    buildRuntime() {
        const npc1 = this.createActor('npc1Receptionist', {
            profile: 'technician',
            position: P.entry,
        });
        npc1.faceInstant(P.labOutside);
        const npc2 = this.createActor('npc2ProcessOperator', {
            profile: 'worker',
            position: P.receptionChairOne,
        });
        npc2.faceInstant(P.receptionScreen);
        npc2.action = 'Sit';
        const npc3 = this.createActor('npc3LabTechnician', {
            profile: 'factoryStaffFemale',
            position: P.labOutside,
        });
        npc3.faceInstant(P.entryHall);

        for (let index = 0; index < 3; index += 1) {
            const actor = this.createActor(`npc${index + 4}ColdWorker`, {
                profile: 'worker',
                position: P.creamGateInner.clone().add(new THREE.Vector3((index - 1) * 0.9, 0, 1.1)),
            });
            actor.faceInstant(P.creamGateOuter);
        }
        const packagingWorker = this.createActor('npc7PackagingWorker', {
            profile: 'worker',
            position: P.packagingWorker,
        });
        packagingWorker.faceInstant(P.packagingPickup);
        const qaCourier = this.createActor('npc8FinalQaCourier', {
            profile: 'worker',
            position: P.packagingPickup.clone().add(new THREE.Vector3(1.2, 0, 1.2)),
        });
        qaCourier.faceInstant(P.packagingPickup);

        const incomingSample = this.addProp('incomingSample', createSampleVial('GPP_RUNTIME_INCOMING_MILK_SAMPLE'));
        this.attach(npc1, incomingSample, new THREE.Vector3(0.24, 1.08, 0.3));

        this.flow = createProcessFlow();
        this.group.add(this.flow.mesh);
        for (let index = 0; index < CREAM_CRATE_COUNT; index += 1) {
            const crate = this.addProp(`creamCrate${index + 1}`, createCreamCrate(index));
            crate.position.copy(creamFillPosition(index));
            this.creamCrates.push(crate);
        }
        for (let index = 0; index < PACKED_CRATE_COUNT; index += 1) {
            const crate = this.addProp(`packedCrate${index + 1}`, createPackedCrate(index));
            this.packedCrates.push(crate);
        }
        this.firstBottle = this.addProp('firstBottle', createGheeBottle('GPP_RUNTIME_FIRST_GHEE_BOTTLE'));
        this.firstBottle.visible = false;
        const bottleTemplate = createGheeBottle('GPP_RUNTIME_BULK_GHEE_BOTTLE_TEMPLATE');
        for (let index = 0; index < 12; index += 1) {
            const bottle = this.addProp(`bulkBottle${index + 1}`, bottleTemplate.clone(true));
            bottle.name = `GPP_RUNTIME_BULK_GHEE_BOTTLE_${String(index + 1).padStart(2, '0')}`;
            bottle.visible = false;
            this.bulkBottlePool.push({ bottle, active: false, elapsed: 0 });
        }
        // Clones intentionally share this small template's geometry and
        // materials. MPPBaseDirector disposes those shared resources once when
        // the workflow group is torn down.

        this.addIndicatorAnchor('rawQa', new THREE.Vector3(306.5, 2.45, 29.1));
        this.addIndicatorAnchor('finalQa', new THREE.Vector3(306.5, 2.45, 32.1));
        this.addIndicatorAnchor('creamGate', new THREE.Vector3(278.05, 3.2, 19.85));
        this.addIndicatorAnchor('packedGate', new THREE.Vector3(229.35, 3.2, -45.7));
        this.addIndicatorAnchor('packedCrates', P.packedCrateLoading.clone().setY(1.45));
    }

    installIndicators() {
        this.statusIndicators?.set('gpp-cold-gate-cream-hygiene', {
            anchor: this.indicatorAnchors.creamGate,
            visible: true,
            kind: 'assurance',
            title: 'Hygiene maintained',
            offsetY: 0,
            maxDistance: 15,
        });
        this.statusIndicators?.set('gpp-cold-gate-packed-hygiene', {
            anchor: this.indicatorAnchors.packedGate,
            visible: true,
            kind: 'assurance',
            title: 'Hygiene maintained',
            offsetY: 0,
            maxDistance: 15,
        });
        this.statusIndicators?.set('gpp-incoming-quality', {
            anchor: this.indicatorAnchors.rawQa,
            visible: false,
            kind: 'checkpoint',
            title: 'Incoming milk · Testing',
            offsetY: 0,
            maxDistance: 20,
        });
        this.statusIndicators?.set('gpp-final-quality', {
            anchor: this.indicatorAnchors.finalQa,
            visible: false,
            kind: 'quality',
            title: 'Packed ghee · Final testing',
            offsetY: 0,
            maxDistance: 20,
        });
        this.statusIndicators?.set('gpp-packed-crate-assurance', {
            anchor: this.indicatorAnchors.packedCrates,
            visible: false,
            kind: 'assurance',
            title: 'Test quality assured',
            offsetY: 1.1,
            maxDistance: 18,
        });
    }

    start() {
        if (!this.ready || this.started || this.disposed) return false;
        this.started = true;
        this.setStatus('GPP STORYLINE STARTED', 'Follow the narrated batch from incoming milk to quality-assured packed ghee.');
        this.narration?.start();
        this.runTimelineEvents();
        return true;
    }

    addSequence(actorId, stages, onComplete = null) {
        const actor = this.actors.get(actorId);
        if (!actor) return null;
        const sequence = new MPPSequence(this, actor, stages, onComplete);
        this.sequences.add(sequence);
        return sequence;
    }

    setProcessFlow(path, color = 0xb9efff, emissive = 0x168fb7) {
        this.flow.path = path.map((entry) => entry.clone());
        this.flow.mesh.material.color.setHex(color);
        this.flow.mesh.material.emissive.setHex(emissive);
        this.flow.mesh.count = path.length > 1 ? FLOW_PARTICLE_COUNT : 0;
        this.flow.mesh.visible = this.flow.mesh.count > 0;
    }

    startReceptionArrival() {
        const sample = this.props.incomingSample;
        this.addSequence('npc1Receptionist', [
            {
                kind: 'move', path: [P.entryHall, point(315.2, 23.8), P.labOutside], speed: 2.15, carrying: true,
                label: 'GPP RECEPTION • INCOMING SAMPLE',
                detail: 'NPC 1 is taking the shortest clear corridor from the entrance to the laboratory technician.',
            },
            {
                kind: 'wait', duration: 1.15, pose: 'Work', carrying: true, faceTarget: P.labDoor,
                label: 'MILK SAMPLE HANDOVER',
                detail: 'The sealed tanker sample is being handed to NPC 3 outside the testing laboratory.',
                onEnd: () => {
                    sample.visible = false;
                    this.actors.get('npc1Receptionist').carrying = false;
                },
            },
            {
                kind: 'move', path: [point(315.2, 23.8), P.receptionApproach, P.receptionChairTwo], speed: 2.3,
                label: 'NPC 1 • RETURNING TO RECEPTION',
                detail: 'The receptionist returns to the reception chair while laboratory testing begins.',
            },
            { kind: 'wait', duration: 0.65, pose: 'Sit', faceTarget: P.receptionScreen },
        ], () => { this.actors.get('npc1Receptionist').action = 'Sit'; });
    }

    rawTestingStages() {
        const labels = ['Sample', 'Composition', 'Purity', '72 checks'];
        return labels.map((label, index) => ({
            label,
            state: index < this.rawTestingMilestone
                ? 'complete'
                : index === this.rawTestingMilestone ? 'active' : 'pending',
        }));
    }

    setRawTestingMilestone(value) {
        this.rawTestingMilestone = Math.max(this.rawTestingMilestone, Math.min(3, value));
        this.statusIndicators?.set('gpp-incoming-quality', {
            visible: true,
            kind: 'checkpoint',
            title: 'Incoming milk · Testing',
            stages: this.rawTestingStages(),
        });
    }

    startIncomingLabTest() {
        this.setRawTestingMilestone(0);
        this.addSequence('npc3LabTechnician', [
            {
                kind: 'wait', duration: 1.1, pose: 'Work', faceTarget: P.labDoor,
                label: 'LABORATORY • SAMPLE LOGGED',
                detail: 'NPC 3 records the tanker sample before beginning the 72-parameter quality assessment.',
            },
            {
                kind: 'wait', duration: 31, pose: 'Operate',
                onStart: () => this.actors.get('npc3LabTechnician').setActive(false),
            },
        ], () => {
            this.resetActor(this.actors.get('npc3LabTechnician'), P.labOutside, P.receptionApproach);
        });
    }

    approveIncomingMilk() {
        this.rawQaPassed = true;
        this.rawTestingMilestone = 4;
        this.statusIndicators?.set('gpp-incoming-quality', {
            visible: true,
            kind: 'quality',
            title: 'Incoming milk · Quality passed',
            lines: [
                'No adulteration found',
                'Sensory checks passed',
                'SNF and fat recorded',
                'All 72 parameters complete',
            ],
            stages: [],
        });
        const operator = this.actors.get('npc2ProcessOperator');
        operator.action = 'Idle';
        this.addSequence('npc2ProcessOperator', [
            { kind: 'move', path: [P.receptionApproach, point(332, 29), P.receivingPanel], speed: 2.3 },
            {
                kind: 'wait', duration: 1.25, pose: 'Operate', faceTarget: P.receivingPanel,
                label: 'RAW MILK RECEIVING • IOT AUTHORISED',
                detail: 'NPC 2 starts the monitored milk-receiving system after laboratory approval.',
            },
            { kind: 'move', path: [point(326, 16), point(326, -18), P.rawControl], speed: 2.55 },
            {
                kind: 'wait', duration: 1.2, pose: 'Operate', faceTarget: P.rawControl,
                label: 'RAW STORAGE • TRANSFER ACTIVE',
                detail: 'The chilled batch is entering controlled raw-milk storage.',
            },
            { kind: 'move', path: [P.pasteuriserControl], speed: 2.7 },
            { kind: 'wait', duration: 1.2, pose: 'Operate', faceTarget: P.pasteuriserControl },
            { kind: 'move', path: [P.pheControl], speed: 2.8 },
            { kind: 'wait', duration: 1.25, pose: 'Operate', faceTarget: P.pheControl },
            { kind: 'move', path: [point(245, -32), P.separatorControl], speed: 2.8 },
            {
                kind: 'wait', duration: 1.35, pose: 'Operate', faceTarget: P.separatorControl,
                label: 'CREAM SEPARATOR • ACTIVE',
                detail: 'NPC 2 starts controlled cream separation and remains nearby to monitor the process.',
            },
            { kind: 'move', path: [P.separatorWait], speed: 2.2 },
            { kind: 'wait', duration: 0.6, pose: 'Inspect', faceTarget: P.separatorControl },
        ], () => { operator.action = 'Inspect'; });
    }

    startRawStorageFlow() {
        this.setProcessFlow(RAW_FLOW_PATH, 0xc8f2ff, 0x238fb0);
        this.setStatus('RAW MILK STORAGE', 'The approved chilled milk is held under monitored conditions before pasteurisation.');
    }

    startPasteurisationFlow() {
        this.setProcessFlow(PHE_FLOW_PATH, 0x9fe8ff, 0x087fa8);
        this.setStatus('PASTEURISATION • PHE • SEPARATION', 'Animated flow follows heat treatment, precise temperature adjustment, and cream separation.');
    }

    startSeparationFlow() {
        this.setProcessFlow(CREAM_FLOW_PATH, 0xfff0c4, 0xbe8431);
        this.setStatus('CREAM SEPARATED', 'Cream advances to ghee preparation while low-fat milk moves into its separate storage tank.');
    }

    creamOutboundPath(destination, laneOffset = 0) {
        return [
            P.creamGateOuter.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            point(267 + laneOffset, 15),
            point(253 + laneOffset, 7),
            point(241 + laneOffset, 0),
            destination,
        ];
    }

    creamInboundPath(destination, laneOffset = 0) {
        return [
            point(241 + laneOffset, 0),
            point(253 + laneOffset, 7),
            point(267 + laneOffset, 15),
            P.creamGateOuter.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            P.creamGateInner.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            destination,
        ];
    }

    startCreamWorkerStorage(workerIndex) {
        const actorId = `npc${workerIndex + 4}ColdWorker`;
        const laneOffset = (workerIndex - 1) * 0.9;
        const stages = [];
        for (const crateIndex of [workerIndex, workerIndex + 3]) {
            const crate = this.creamCrates[crateIndex];
            const pickup = creamFillPosition(crateIndex);
            const storage = creamFreshStoragePosition(crateIndex);
            stages.push(
                { kind: 'move', path: this.creamOutboundPath(pickup, laneOffset), speed: 3.4 },
                {
                    kind: 'condition', pose: 'Inspect', faceTarget: pickup,
                    test: () => crate.userData.filled,
                },
                {
                    kind: 'wait', duration: 0.45, pose: 'Work', faceTarget: pickup,
                    onEnd: () => this.attach(this.actors.get(actorId), crate, new THREE.Vector3(0, 0.76, 0.58)),
                },
                {
                    kind: 'move', path: this.creamInboundPath(storage, laneOffset), speed: 3.65, carrying: true, carryRadius: 0.36,
                    label: `CREAM CRATE ${crateIndex + 1}/${CREAM_CRATE_COUNT} • COLD STORAGE`,
                    detail: 'A filled cream crate is moving through the hygienic cold-room gate to the fresh-cream aisle.',
                },
                {
                    kind: 'wait', duration: 0.5, pose: 'Work', carrying: true, faceTarget: storage,
                    onEnd: () => {
                        this.detach(crate, storage);
                        crate.userData.stored = true;
                        this.creamStoredCount += 1;
                    },
                },
            );
        }
        this.addSequence(actorId, stages, () => {
            const actor = this.actors.get(actorId);
            actor.action = 'Inspect';
        });
    }

    startCreamColdStorageFlow() {
        if (this.creamFillingActive) return;
        this.creamFillingActive = true;
        this.creamFillElapsed = 0;
        this.creamCrates.forEach((crate, index) => {
            crate.position.copy(creamFillPosition(index));
            crate.visible = true;
        });
        for (let index = 0; index < 3; index += 1) this.startCreamWorkerStorage(index);
        this.setStatus('CREAM CRATES • COLD CHAIN', 'Six crates fill progressively while three workers transfer them into controlled cold storage.');
    }

    showColdOrganisingStage() {
        this.setStatus('COLD STORAGE • CRYSTALLISATION', 'Six cream crates are organised on one aisle under controlled conditions for the simulated two-day crystallisation period.');
    }

    requestCreamRetrieval() {
        this.creamRetrievalRequested = true;
        this.maybeStartCreamRetrieval();
    }

    maybeStartCreamRetrieval() {
        if (
            !this.creamRetrievalRequested
            || this.creamRetrievalStarted
            || this.creamStoredCount < CREAM_CRATE_COUNT
            || [0, 1, 2].some((index) => actorBusy(this, `npc${index + 4}ColdWorker`))
        ) return false;
        this.creamRetrievalStarted = true;
        this.creamCrates.forEach((crate, index) => {
            crate.position.copy(creamCrystalStoragePosition(index));
        });
        for (let workerIndex = 0; workerIndex < 3; workerIndex += 1) {
            this.startCreamWorkerRetrieval(workerIndex);
        }
        this.setStatus('CRYSTALLISED CREAM • RETURN TO CHURNER', 'Three workers retrieve all six crates from the second cold-room aisle.');
        return true;
    }

    creamToChurnPath(destination, laneOffset = 0) {
        return [
            P.creamGateInner.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            P.creamGateOuter.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            point(266 + laneOffset, 15),
            point(250 + laneOffset, 9),
            point(233 + laneOffset, 4),
            destination,
        ];
    }

    churnToCreamPath(destination, laneOffset = 0) {
        return [
            point(233 + laneOffset, 4),
            point(250 + laneOffset, 9),
            point(266 + laneOffset, 15),
            P.creamGateOuter.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            P.creamGateInner.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            destination,
        ];
    }

    startCreamWorkerRetrieval(workerIndex) {
        const actorId = `npc${workerIndex + 4}ColdWorker`;
        const actor = this.actors.get(actorId);
        const laneOffset = (workerIndex - 1) * 0.9;
        this.resetActor(actor, P.creamGateInner.clone().add(new THREE.Vector3(laneOffset, 0, 1)), P.creamGateOuter);
        const stages = [];
        for (const crateIndex of [workerIndex, workerIndex + 3]) {
            const crate = this.creamCrates[crateIndex];
            const source = creamCrystalStoragePosition(crateIndex);
            const staging = creamChurnStagingPosition(crateIndex);
            stages.push(
                { kind: 'move', path: [source], speed: 4.7 },
                {
                    kind: 'wait', duration: 0.4, pose: 'Work', faceTarget: source,
                    onEnd: () => this.attach(actor, crate, new THREE.Vector3(0, 0.76, 0.58)),
                },
                {
                    kind: 'move', path: this.creamToChurnPath(staging, laneOffset), speed: 4.9, carrying: true, carryRadius: 0.36,
                    label: `CRYSTALLISED CREAM ${crateIndex + 1}/${CREAM_CRATE_COUNT}`,
                    detail: 'The filled crate is returning from cold storage to the cream churner.',
                },
                {
                    kind: 'wait', duration: 0.42, pose: 'Work', carrying: true, faceTarget: P.churner,
                    onEnd: () => {
                        this.detach(crate, staging);
                        crate.userData.returned = true;
                        this.creamReturnedCount += 1;
                    },
                },
            );
            if (crateIndex < workerIndex + 3) {
                stages.push({
                    kind: 'move',
                    path: this.churnToCreamPath(creamCrystalStoragePosition(workerIndex + 3), laneOffset),
                    speed: 5,
                });
            }
        }
        if (workerIndex > 0) {
            stages.push({ kind: 'move', path: this.churnToCreamPath(P.creamGateInner, laneOffset), speed: 5.1 });
        }
        this.addSequence(actorId, stages, () => {
            if (workerIndex > 0) actor.setActive(false);
            else actor.action = 'Inspect';
        });
    }

    requestChurnSequence() {
        this.churnRequested = true;
        this.downstreamRequested = true;
        this.maybeStartChurnPouring();
        this.maybeStartDownstreamOperator();
    }

    maybeStartChurnPouring() {
        const actorId = 'npc4ColdWorker';
        if (
            !this.churnRequested
            || this.churnPouringStarted
            || this.creamReturnedCount < CREAM_CRATE_COUNT
            || actorBusy(this, actorId)
        ) return false;
        this.churnPouringStarted = true;
        const actor = this.actors.get(actorId);
        actor.setActive(true);
        const stages = [];
        for (let index = 0; index < CREAM_CRATE_COUNT; index += 1) {
            const crate = this.creamCrates[index];
            const staging = creamChurnStagingPosition(index);
            stages.push(
                { kind: 'move', path: [staging], speed: 4.2 },
                {
                    kind: 'wait', duration: 0.34, pose: 'Work', faceTarget: staging,
                    onEnd: () => this.attach(actor, crate, new THREE.Vector3(0, 0.76, 0.58)),
                },
                { kind: 'move', path: [P.churnerPour], speed: 4.2, carrying: true, carryRadius: 0.36 },
                {
                    kind: 'wait', duration: 0.72, pose: 'Pour', carrying: true, faceTarget: P.churner,
                    label: `CREAM CHURNER • CRATE ${index + 1}/${CREAM_CRATE_COUNT}`,
                    detail: 'NPC 4 empties the crystallised cream into the churner one crate at a time.',
                    onEnd: () => {
                        crate.visible = false;
                        actor.carrying = false;
                        this.creamCratesPoured += 1;
                    },
                },
            );
        }
        this.addSequence(actorId, stages, () => {
            actor.action = 'Inspect';
            this.setProcessFlow(GHEE_FLOW_PATH.slice(0, 2), 0xffd36e, 0xb86b00);
        });
        return true;
    }

    maybeStartDownstreamOperator() {
        const actorId = 'npc2ProcessOperator';
        if (!this.downstreamRequested || this.downstreamStarted || actorBusy(this, actorId)) return false;
        this.downstreamStarted = true;
        const actor = this.actors.get(actorId);
        actor.setActive(true);
        this.addSequence(actorId, [
            { kind: 'move', path: [P.churnPanel], speed: 3.15 },
            {
                kind: 'wait', duration: 1.0, pose: 'Operate', faceTarget: P.churnPanel,
                label: 'CREAM CHURNER • IOT START',
                detail: 'NPC 2 authorises the controlled churning cycle.',
            },
            {
                kind: 'condition', pose: 'Inspect', faceTarget: P.churner,
                test: () => this.creamCratesPoured >= CREAM_CRATE_COUNT,
            },
            { kind: 'wait', duration: 3, pose: 'Inspect', faceTarget: P.churner },
            { kind: 'move', path: [P.boilingPanel], speed: 3.2 },
            {
                kind: 'wait', duration: 1.1, pose: 'Operate', faceTarget: P.boilingPanel,
                label: 'STEAM BOILING • CONTROLLED HEAT',
                detail: 'The butter enters the indirectly heated boiling stage.',
            },
            { kind: 'wait', duration: 5, pose: 'Inspect', faceTarget: P.boilingPanel },
            { kind: 'move', path: [P.uvPanel], speed: 3.35 },
            {
                kind: 'wait', duration: 1.15, pose: 'Operate', faceTarget: P.uvPanel,
                label: 'SETTLING COMPLETE • UV FILTRATION',
                detail: 'NPC 2 enables final filtration after the simulated settling period.',
            },
            { kind: 'move', path: [P.packagingPanel], speed: 3.4 },
            {
                kind: 'wait', duration: 1.2, pose: 'Operate', faceTarget: P.packagingPanel,
                label: 'PACKAGING LINE • AUTHORISED',
                detail: 'The packaging line is ready for first-bottle quality verification.',
                onEnd: () => {
                    this.packagingAuthorized = true;
                    this.maybeStartFirstBottle();
                },
            },
            { kind: 'move', path: [point(260, 22), point(300, 23), P.receptionChairOne], speed: 3.8 },
            { kind: 'wait', duration: 0.6, pose: 'Sit', faceTarget: P.receptionScreen },
        ], () => { actor.action = 'Sit'; });
        return true;
    }

    showBoilingStage() {
        this.setProcessFlow(GHEE_FLOW_PATH.slice(0, 2), 0xffc13d, 0xb35400);
        this.setStatus('BUTTER TO GHEE • STEAM BOILING', 'Indirect steam heat prevents burning and produces an even texture.');
    }

    requestDownstreamSequence() {
        this.downstreamRequested = true;
        this.setProcessFlow(GHEE_FLOW_PATH, 0xffc23e, 0xa94e00);
        this.setStatus('SETTLING • UV FILTRATION • PACKAGING', 'The settled ghee is purified and routed to the packaging line.');
        this.maybeStartDownstreamOperator();
    }

    openFirstBottleWindow() {
        this.firstBottleWindowOpen = true;
        this.maybeStartFirstBottle();
    }

    maybeStartFirstBottle() {
        if (!this.packagingAuthorized || !this.firstBottleWindowOpen || this.firstBottleStarted) return false;
        this.firstBottleStarted = true;
        this.firstBottleInFlight = true;
        this.firstBottleElapsed = 0;
        this.firstBottle.visible = true;
        this.firstBottle.position.copy(BOTTLE_BELT_PATH[0]);
        this.actors.get('npc7PackagingWorker').action = 'Work';
        this.setStatus('FIRST PACKED GHEE BOTTLE', 'The first bottle is isolated from the line and sent back to the laboratory for final verification.');
        return true;
    }

    startFinalQaCourier() {
        const actorId = 'npc8FinalQaCourier';
        const actor = this.actors.get(actorId);
        this.resetActor(actor, P.packagingPickup.clone().add(new THREE.Vector3(1.2, 0, 1.1)), P.packagingPickup);
        this.addSequence(actorId, [
            { kind: 'move', path: [P.packagingPickup], speed: 3.8 },
            {
                kind: 'wait', duration: 0.42, pose: 'Work', faceTarget: P.packagingPickup,
                onEnd: () => this.attach(actor, this.firstBottle, new THREE.Vector3(0.25, 0.92, 0.36)),
            },
            {
                kind: 'move', path: [point(260, 24), point(285, 24), P.labOutside], speed: 4.25, carrying: true,
                label: 'FINAL PACK QA • LABORATORY SAMPLE',
                detail: 'A packaging worker takes the first sealed ghee bottle to NPC 3 outside the testing laboratory.',
            },
            {
                kind: 'wait', duration: 0.85, pose: 'Work', carrying: true, faceTarget: P.labDoor,
                onEnd: () => {
                    this.firstBottle.visible = false;
                    actor.carrying = false;
                    this.finalSampleDelivered = true;
                    this.actors.get('npc3LabTechnician').setActive(false);
                    this.showFinalQaTesting();
                    if (this.finalQaRequested) this.approveFinalQa();
                },
            },
            { kind: 'move', path: [point(285, 24), point(260, 24), P.packagingWorker], speed: 4.45 },
        ], () => { actor.action = 'Work'; });
    }

    showFinalSampleStage() {
        this.setStatus('FINAL PRODUCT SAMPLE', 'The first packed bottle is being returned to the laboratory for finished-product verification.');
    }

    showFinalQaTesting() {
        this.statusIndicators?.set('gpp-final-quality', {
            visible: true,
            kind: 'quality',
            title: 'Packed ghee · Final testing',
            lines: [
                'Moisture below 0.15%',
                'Fat above 99.70%',
                'Peroxide value below 0.3',
            ],
        });
    }

    showFinalQaDetails() {
        if (!this.finalSampleDelivered) return;
        this.statusIndicators?.set('gpp-final-quality', {
            visible: true,
            kind: 'quality',
            title: 'Packed ghee · Final testing',
            lines: [
                'Moisture below 0.15%',
                'Fat above 99.70%',
                'Peroxide value below 0.3',
                'Baudouin test negative',
                'No sensory deviations',
            ],
        });
    }

    requestFinalQaApproval() {
        this.finalQaRequested = true;
        if (this.finalSampleDelivered) this.approveFinalQa();
    }

    approveFinalQa() {
        if (this.finalQaPassed) return;
        this.finalQaPassed = true;
        this.resetActor(this.actors.get('npc3LabTechnician'), P.labOutside, P.receptionApproach);
        this.statusIndicators?.set('gpp-final-quality', {
            visible: true,
            kind: 'assurance',
            title: 'Packed ghee · Quality passed',
            lines: [
                'Moisture below 0.15%',
                'Fat above 99.70%',
                'Peroxide below 0.3',
                'No adulteration found',
            ],
        });
        this.setStatus('FINAL QUALITY CHECK • PASSED', 'The packed batch is cleared for nine-crate production and controlled cold storage.');
        if (this.bulkPackagingRequested) this.startBulkPackaging();
    }

    requestBulkPackaging() {
        this.bulkPackagingRequested = true;
        if (this.finalQaPassed) this.startBulkPackaging();
    }

    startBulkPackaging() {
        if (this.bulkPackagingActive || this.finalCratesFilled >= PACKED_CRATE_COUNT) return false;
        this.bulkPackagingActive = true;
        this.bulkBottleSpawnTimer = 0;
        this.actors.get('npc7PackagingWorker').action = 'Work';
        this.actors.get('npc8FinalQaCourier').action = 'Work';
        this.setProcessFlow(GHEE_FLOW_PATH.slice(-2), 0xffce56, 0xa94e00);
        this.setStatus('QUALITY-ASSURED PACKAGING', 'Bottles move continuously with spacing; ten bottles fill each of nine final crates.');
        return true;
    }

    spawnBulkBottle() {
        if (this.bulkBottlesSpawned >= BULK_BOTTLE_COUNT) return false;
        const entry = this.bulkBottlePool.find((candidate) => !candidate.active);
        if (!entry) return false;
        entry.active = true;
        entry.elapsed = 0;
        entry.bottle.visible = true;
        entry.bottle.position.copy(BOTTLE_BELT_PATH[0]);
        this.bulkBottlesSpawned += 1;
        return true;
    }

    packBulkBottle(entry) {
        entry.active = false;
        entry.bottle.visible = false;
        this.bulkBottlesPacked += 1;
        const crateIndex = Math.floor((this.bulkBottlesPacked - 1) / BOTTLES_PER_CRATE);
        const crate = this.packedCrates[crateIndex];
        const count = ((this.bulkBottlesPacked - 1) % BOTTLES_PER_CRATE) + 1;
        if (count === 1) {
            crate.position.copy(P.packedCrateLoading);
            crate.visible = true;
        }
        setPackedCrateBottleCount(crate, count);
        if (count !== BOTTLES_PER_CRATE) return;
        crate.userData.full = true;
        crate.position.copy(packedStagingPosition(crateIndex));
        this.finalCratesFilled += 1;
        this.indicatorAnchors.packedCrates.position.copy(crate.position).setY(1.55);
        this.statusIndicators?.set('gpp-packed-crate-assurance', {
            anchor: this.indicatorAnchors.packedCrates,
            visible: true,
            kind: 'assurance',
            title: 'Test quality assured',
            lines: [`Packed crate ${this.finalCratesFilled}/${PACKED_CRATE_COUNT} · 10 bottles`],
        });
        this.setStatus(
            `PACKED CRATE ${this.finalCratesFilled}/${PACKED_CRATE_COUNT} • QUALITY ASSURED`,
            'The completed crate is staged beside the platform while the line continues.',
        );
        if (this.finalCratesFilled >= PACKED_CRATE_COUNT) {
            this.bulkPackagingActive = false;
            this.startFinalCrateTransfers();
        }
    }

    finalTransferPath(destination, laneOffset = 0) {
        return [
            point(244 + laneOffset, 17),
            point(238 + laneOffset, 3),
            point(233 + laneOffset, -19),
            P.packedGateOuter.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            P.packedGateInner.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            destination,
        ];
    }

    finalReturnPath(destination, laneOffset = 0) {
        return [
            P.packedGateInner.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            P.packedGateOuter.clone().add(new THREE.Vector3(laneOffset, 0, 0)),
            point(233 + laneOffset, -19),
            point(238 + laneOffset, 3),
            point(244 + laneOffset, 17),
            destination,
        ];
    }

    startFinalCrateTransfers() {
        if (this.finalTransferStarted) return false;
        this.finalTransferStarted = true;
        const workerIds = [
            'npc4ColdWorker',
            'npc5ColdWorker',
            'npc6ColdWorker',
            'npc7PackagingWorker',
        ];
        for (const [workerIndex, actorId] of workerIds.entries()) {
            const actor = this.actors.get(actorId);
            const laneOffset = (workerIndex - 1.5) * 0.82;
            const assigned = [workerIndex, workerIndex + 4, workerIndex + 8]
                .filter((index) => index < PACKED_CRATE_COUNT);
            this.resetActor(actor, P.packagingWorker.clone().add(new THREE.Vector3(laneOffset, 0, 1.8)), P.packedCrateLoading);
            const stages = [{ kind: 'wait', duration: workerIndex * 0.6 }];
            for (const [assignmentIndex, crateIndex] of assigned.entries()) {
                const crate = this.packedCrates[crateIndex];
                const source = packedStagingPosition(crateIndex);
                const destination = packedStoragePosition(crateIndex);
                stages.push(
                    { kind: 'move', path: [source], speed: 4.5 },
                    {
                        kind: 'wait', duration: 0.4, pose: 'Work', faceTarget: source,
                        onEnd: () => this.attach(actor, crate, new THREE.Vector3(0, 0.76, 0.58)),
                    },
                    {
                        kind: 'move', path: this.finalTransferPath(destination, laneOffset), speed: 5.3, carrying: true, carryRadius: 0.36,
                        label: `FINAL CRATE ${crateIndex + 1}/${PACKED_CRATE_COUNT} • COLD STORAGE`,
                        detail: 'One of four workers is carrying a quality-assured ten-bottle crate through the hygienic entrance.',
                    },
                    {
                        kind: 'wait', duration: 0.45, pose: 'Work', carrying: true, faceTarget: destination,
                        onEnd: () => {
                            this.detach(crate, destination);
                            crate.userData.stored = true;
                            this.finalCratesStored += 1;
                            this.indicatorAnchors.packedCrates.position.copy(destination).setY(1.55);
                            if (this.finalCratesStored >= PACKED_CRATE_COUNT) this.finishWorkflow();
                        },
                    },
                );
                if (assignmentIndex < assigned.length - 1) {
                    stages.push({ kind: 'move', path: this.finalReturnPath(packedStagingPosition(assigned[assignmentIndex + 1]), laneOffset), speed: 5.45 });
                }
            }
            this.addSequence(actorId, stages, () => {
                actor.action = 'Inspect';
                actor.setActive(false);
            });
        }
        this.setStatus('FINAL COLD-STORAGE TRANSFER', 'Four workers are moving nine quality-assured crates through the hygienic packed-goods gate.');
        return true;
    }

    finishWorkflow() {
        if (this.workflowComplete) return;
        this.workflowComplete = true;
        this.flow.mesh.count = 0;
        this.flow.mesh.visible = false;
        this.setStatus('GPP BATCH COMPLETE • 9 CRATES STORED', 'All ninety packed bottles passed final QA and entered controlled cold storage for dispatch.');
        this.onComplete?.(this.getDebugState());
    }

    runTimelineEvents() {
        while (
            this.timelineEventIndex < this.timelineEvents.length
            && this.timelineElapsed + 1e-6 >= this.timelineEvents[this.timelineEventIndex][0]
        ) {
            const [, id, run] = this.timelineEvents[this.timelineEventIndex];
            this.currentTimelineEvent = id;
            this.timelineEventIndex += 1;
            run();
        }
    }

    updateCreamFilling(delta) {
        if (!this.creamFillingActive || this.creamFillingComplete) return;
        this.creamFillElapsed += delta;
        let complete = 0;
        this.creamCrates.forEach((crate, index) => {
            const progress = clamp01((this.creamFillElapsed - index * 2.35) / 2.8);
            const fill = crate.userData.fill;
            fill.scale.y = Math.max(0.01, smooth(progress));
            fill.position.y = 0.12 + 0.1 * smooth(progress);
            if (progress >= 1) {
                complete += 1;
                crate.userData.filled = true;
            }
        });
        if (complete >= CREAM_CRATE_COUNT) {
            this.creamFillingComplete = true;
            this.creamFillingActive = false;
        }
    }

    updateProcessFlow(delta) {
        if (!this.flow?.path?.length || this.flow.mesh.count === 0) return;
        this.flow.elapsed += delta;
        for (let index = 0; index < FLOW_PARTICLE_COUNT; index += 1) {
            const progress = (this.flow.elapsed * this.flow.speed + index / FLOW_PARTICLE_COUNT) % 1;
            samplePolyline(this.flow.path, progress, _position);
            _matrix.compose(_position, _quaternion, _scale);
            this.flow.mesh.setMatrixAt(index, _matrix);
        }
        this.flow.mesh.instanceMatrix.needsUpdate = true;
    }

    updateFirstBottle(delta) {
        if (!this.firstBottleInFlight) return;
        this.firstBottleElapsed += delta;
        const progress = clamp01(this.firstBottleElapsed / 4.2);
        samplePolyline(BOTTLE_BELT_PATH, progress, this.firstBottle.position);
        this.firstBottle.position.y += Math.sin(progress * Math.PI * 12) * 0.006;
        if (progress < 1) return;
        this.firstBottleInFlight = false;
        this.startFinalQaCourier();
    }

    updateBulkPackaging(delta) {
        if (!this.bulkPackagingActive) return;
        this.bulkBottleSpawnTimer -= delta;
        while (this.bulkBottleSpawnTimer <= 0 && this.bulkBottlesSpawned < BULK_BOTTLE_COUNT) {
            if (!this.spawnBulkBottle()) break;
            this.bulkBottleSpawnTimer += BULK_BOTTLE_HEADWAY;
        }
        for (const entry of this.bulkBottlePool) {
            if (!entry.active) continue;
            entry.elapsed += delta;
            const progress = clamp01(entry.elapsed / BULK_BOTTLE_TRAVEL_SECONDS);
            samplePolyline(BOTTLE_BELT_PATH, progress, entry.bottle.position);
            entry.bottle.position.y += Math.sin(progress * Math.PI * 12) * 0.006;
            if (progress >= 1) this.packBulkBottle(entry);
        }
    }

    update(delta, playerPosition = null) {
        if (this.disposed) return;
        this.setPlayerPosition(playerPosition);
        const dt = Math.min(Math.max(delta, 0), 0.1) * this.timeScale;
        if (this.started) {
            this.timelineElapsed += dt;
            this.runTimelineEvents();
        }
        this.updateRuntime(dt);
        this.updateCreamFilling(dt);
        this.updateProcessFlow(dt);
        this.updateFirstBottle(dt);
        this.updateBulkPackaging(dt);
        this.maybeStartCreamRetrieval();
        this.maybeStartChurnPouring();
        this.maybeStartDownstreamOperator();
        this.maybeStartFirstBottle();
        if (this.finalQaRequested && this.finalSampleDelivered) this.approveFinalQa();
        if (this.bulkPackagingRequested && this.finalQaPassed) this.startBulkPackaging();
        this.narration?.update();
    }

    setTimeScale(value) {
        const next = super.setTimeScale(value);
        this.narration?.setPlaybackRate(next);
        return next;
    }

    getDebugState() {
        return {
            mode: 'gpp-interior-storyline',
            ready: this.ready,
            started: this.started,
            timelineElapsed: Number(this.timelineElapsed.toFixed(3)),
            timelineEvent: this.currentTimelineEvent,
            timelineEventIndex: this.timelineEventIndex,
            narration: this.narration?.getState() ?? null,
            rawQaPassed: this.rawQaPassed,
            creamFillingComplete: this.creamFillingComplete,
            creamStoredCount: this.creamStoredCount,
            creamRetrievalStarted: this.creamRetrievalStarted,
            creamReturnedCount: this.creamReturnedCount,
            creamCratesPoured: this.creamCratesPoured,
            packagingAuthorized: this.packagingAuthorized,
            firstBottleStarted: this.firstBottleStarted,
            finalSampleDelivered: this.finalSampleDelivered,
            finalQaPassed: this.finalQaPassed,
            bulkBottlesSpawned: this.bulkBottlesSpawned,
            bulkBottlesPacked: this.bulkBottlesPacked,
            finalCratesFilled: this.finalCratesFilled,
            finalCratesStored: this.finalCratesStored,
            packedCrateBottleCounts: this.packedCrates.map((crate) => crate.userData.bottleCount),
            workflowComplete: this.workflowComplete,
            counts: { ...GPP_WORKFLOW_COUNTS },
            staffing: {
                total: this.actors.size,
                coldStorageWorkers: 3,
                finalTransferWorkers: 4,
            },
            indicators: {
                creamGate: Boolean(this.indicatorAnchors.creamGate?.parent),
                packedGate: Boolean(this.indicatorAnchors.packedGate?.parent),
                packedCrates: Boolean(this.indicatorAnchors.packedCrates?.parent),
            },
            status: { ...this.status },
            actors: this.actorDebug(),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.narration?.dispose();
        this.narration = null;
        for (const id of [
            'gpp-cold-gate-cream-hygiene',
            'gpp-cold-gate-packed-hygiene',
            'gpp-incoming-quality',
            'gpp-final-quality',
            'gpp-packed-crate-assurance',
        ]) this.statusIndicators?.remove(id);
        super.dispose();
    }
}
