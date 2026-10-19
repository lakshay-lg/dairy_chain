import * as THREE from 'three';

export const HIDDEN_COLLECTIBLE_COUNT = 2;
export const ORIGINAL_EXTERIOR_REWARD_ZONE_VERSION = 'original-exterior-rewards-v1';
export const GHEE_EXTERIOR_REWARD_ZONE_VERSION = 'ghee-exterior-rewards-v1';

/**
 * Reviewed path-adjacent regions for the original exterior map. Integrators
 * should still provide collision-aware `sampleGround` and `validateCandidate`
 * callbacks because map geometry may be re-authored without changing this file.
 */
export const DEFAULT_ORIGINAL_EXTERIOR_REWARD_ZONES = Object.freeze([
    Object.freeze({ id: 'main-farm-lane', shape: 'circle', x: 194, y: 0, z: -281, radius: 8 }),
    Object.freeze({ id: 'rice-field-edge', shape: 'rect', x: 197, y: 0, z: -217, halfWidth: 10, halfDepth: 16 }),
    Object.freeze({ id: 'crop-crossing', shape: 'rect', x: 292, y: 0, z: -253, halfWidth: 9, halfDepth: 12 }),
    Object.freeze({ id: 'sugarcane-edge', shape: 'rect', x: 303, y: 0, z: -211, halfWidth: 8, halfDepth: 13 }),
    Object.freeze({ id: 'mcc-yard-edge', shape: 'circle', x: 30, y: 0, z: -102, radius: 10 }),
    Object.freeze({ id: 'mpp-yard-edge', shape: 'circle', x: -104, y: 0, z: 42, radius: 11 }),
    Object.freeze({ id: 'cold-store-yard-edge', shape: 'circle', x: -225, y: 0, z: -119, radius: 11 }),
]);

// Walkable, route-adjacent pockets between the embedded MCC and GPP. Runtime
// ground sampling and capsule checks remain authoritative if the map is edited.
export const DEFAULT_GHEE_EXTERIOR_REWARD_ZONES = Object.freeze([
    Object.freeze({ id: 'mcc-departure-road', shape: 'circle', x: 8, y: 0, z: -103, radius: 7 }),
    Object.freeze({ id: 'east-route-verge', shape: 'circle', x: -13, y: 0, z: -91, radius: 7 }),
    Object.freeze({ id: 'central-route-verge', shape: 'circle', x: -36, y: 0, z: -75, radius: 7 }),
    Object.freeze({ id: 'gpp-approach-road', shape: 'circle', x: -62, y: 0, z: -61, radius: 7 }),
    Object.freeze({ id: 'gpp-yard-edge', shape: 'circle', x: -96, y: 0, z: -61, radius: 7 }),
]);

const PROMPT_STYLE_ID = 'hidden-reward-prompt-styles';
// Anchored in the same top-centre slot as the objective card and the toast
// region (see game-shell.js), with matching width/height, so it reads as one
// more popup in that stack instead of a separate bottom-of-screen element.
// z-index sits above .game-shell itself (9000) — when a reward is actually
// nearby (the only time this is visible, via [data-visible='true']), it must
// win over the objective card rather than being covered by it.
const PROMPT_STYLES = `
.hidden-reward-prompt {
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 14px);
    left: 50%;
    z-index: 9500;
    display: none;
    align-items: center;
    gap: 11px;
    min-height: 58px;
    width: min(430px, calc(100vw - 330px));
    min-width: 260px;
    padding: 9px 12px 9px 15px;
    border: 1px solid rgba(255, 218, 116, .55);
    border-radius: 15px;
    color: #f4fffb;
    background: rgba(7, 33, 35, .94);
    box-shadow: 0 10px 35px rgba(0, 8, 10, .42);
    transform: translateX(-50%);
    backdrop-filter: blur(8px);
    font: 700 13px/1.2 Inter, ui-sans-serif, system-ui, sans-serif;
    pointer-events: auto;
}
.hidden-reward-prompt[data-visible='true'] { display: flex; }
.hidden-reward-prompt__coin { color: #ffd66e; font-size: 18px; }
.hidden-reward-prompt__key {
    min-width: 148px;
    min-height: 34px;
    display: grid;
    place-items: center;
    margin-left: auto;
    padding: 0 18px;
    border: 1px solid rgba(255, 228, 157, .38);
    border-radius: 999px;
    color: #4a3100;
    background: #ffd66e;
    font-weight: 900;
    cursor: pointer;
    touch-action: manipulation;
    white-space: nowrap;
}
.hidden-reward-prompt__key:focus-visible { outline: 3px solid #76ead5; outline-offset: 3px; }
.hidden-reward-prompt__key:disabled { cursor: wait; opacity: .58; }
@media (max-width: 760px), (pointer: coarse) {
    .hidden-reward-prompt { top: calc(env(safe-area-inset-top, 0px) + 72px); width: calc(100vw - 32px); min-width: 0; }
}
@media (max-width: 520px) {
    .hidden-reward-prompt__key { min-width: 118px; font-size: 12px; padding: 0 12px; }
}
@media (max-width: 390px) {
    .hidden-reward-prompt { width: calc(100vw - 28px); }
}
@media (max-height: 520px) and (orientation: landscape) {
    .hidden-reward-prompt { top: calc(env(safe-area-inset-top, 0px) + 10px); width: min(360px, calc(100vw - 260px)); }
}
@media (max-height: 520px) and (orientation: landscape) and (max-width: 740px) {
    .hidden-reward-prompt { top: 72px; width: calc(100vw - 32px); }
}
`;

const tempAnchorPosition = new THREE.Vector3();

function finite(value, fallback = 0) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
}

function isPromiseLike(value) {
    return Boolean(value && typeof value.then === 'function');
}

function isEditableTarget(target) {
    const ElementCtor = globalThis.HTMLElement;
    return Boolean(ElementCtor && target instanceof ElementCtor && (
        target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    ));
}

function fnv1a(value) {
    let hash = 0x811c9dc5;
    const text = String(value);
    for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}

function createRandom(seed) {
    let state = seed >>> 0 || 0x6d2b79f5;
    return () => {
        state += 0x6d2b79f5;
        let result = state;
        result = Math.imul(result ^ result >>> 15, result | 1);
        result ^= result + Math.imul(result ^ result >>> 7, result | 61);
        return ((result ^ result >>> 14) >>> 0) / 4294967296;
    };
}

function shuffled(values, random) {
    const result = values.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
        const swapIndex = Math.floor(random() * (index + 1));
        [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
    }
    return result;
}

function basename(value) {
    return String(value ?? '')
        .split(/[?#]/, 1)[0]
        .replace(/\\/g, '/')
        .split('/')
        .pop()
        ?.toLowerCase() ?? '';
}

function resolveAnchor(zone, root) {
    const object = zone.anchor ?? zone.object ?? (zone.anchorName ? root?.getObjectByName?.(zone.anchorName) : null);
    if (object?.getWorldPosition) {
        object.getWorldPosition(tempAnchorPosition);
        const position = tempAnchorPosition.clone();
        root?.worldToLocal?.(position);
        return position;
    }
    if (Array.isArray(zone.position)) {
        return new THREE.Vector3(
            finite(zone.position[0]),
            finite(zone.position[1]),
            finite(zone.position[2]),
        );
    }
    if (zone.position?.isVector3) return zone.position.clone();
    if (zone.position && typeof zone.position === 'object') {
        return new THREE.Vector3(
            finite(zone.position.x),
            finite(zone.position.y),
            finite(zone.position.z),
        );
    }
    return new THREE.Vector3(finite(zone.x), finite(zone.y), finite(zone.z));
}

function normalizeZone(zone, index, root) {
    if (!zone || typeof zone !== 'object') return null;
    const center = resolveAnchor(zone, root);
    const shape = ['circle', 'rect', 'anchor'].includes(zone.shape) ? zone.shape : 'circle';
    return {
        ...zone,
        id: String(zone.id ?? zone.anchorName ?? `reward-zone-${index + 1}`),
        shape,
        center,
        radius: Math.max(0, finite(zone.radius ?? zone.jitterRadius, shape === 'anchor' ? 1.5 : 8)),
        halfWidth: Math.max(0, finite(zone.halfWidth ?? (zone.width == null ? undefined : Number(zone.width) / 2), 8)),
        halfDepth: Math.max(0, finite(zone.halfDepth ?? (zone.depth == null ? undefined : Number(zone.depth) / 2), 8)),
        fallbackY: finite(zone.fallbackY ?? center.y),
    };
}

function sampleZone(zone, random, target) {
    if (zone.shape === 'rect') {
        target.set(
            zone.center.x + (random() * 2 - 1) * zone.halfWidth,
            zone.fallbackY,
            zone.center.z + (random() * 2 - 1) * zone.halfDepth,
        );
        return target;
    }
    const angle = random() * Math.PI * 2;
    const radius = Math.sqrt(random()) * zone.radius;
    target.set(
        zone.center.x + Math.cos(angle) * radius,
        zone.fallbackY,
        zone.center.z + Math.sin(angle) * radius,
    );
    return target;
}

function sampledGroundY(result, fallbackY, samplerProvided = false) {
    if (result == null) return samplerProvided ? null : fallbackY;
    if (isPromiseLike(result)) {
        throw new Error('HiddenCollectibleManager sampleGround must be synchronous');
    }
    if (typeof result === 'number') return Number.isFinite(result) ? result : null;
    if (result === false || result.valid === false) return null;
    if (result.isVector3) return Number.isFinite(result.y) ? result.y : null;
    const value = result.y ?? result.height;
    return Number.isFinite(Number(value)) ? Number(value) : null;
}

function insideAvoidance(position, avoidance) {
    const center = avoidance.center ?? avoidance.position ?? avoidance;
    const x = finite(center.x ?? center[0]);
    const z = finite(center.z ?? center[2] ?? center[1]);
    if ((avoidance.shape ?? avoidance.type) === 'rect') {
        const halfWidth = Math.max(0, finite(avoidance.halfWidth ?? avoidance.width / 2));
        const halfDepth = Math.max(0, finite(avoidance.halfDepth ?? avoidance.depth / 2));
        const padding = Math.max(0, finite(avoidance.padding));
        return Math.abs(position.x - x) <= halfWidth + padding
            && Math.abs(position.z - z) <= halfDepth + padding;
    }
    const radius = Math.max(0, finite(avoidance.radius, 0) + finite(avoidance.padding, 0));
    return Math.hypot(position.x - x, position.z - z) <= radius;
}

function horizontalDistance(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
}

function spatialDistance(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function injectPromptStyles(documentRef) {
    if (!documentRef || documentRef.getElementById(PROMPT_STYLE_ID)) return;
    const style = documentRef.createElement('style');
    style.id = PROMPT_STYLE_ID;
    style.textContent = PROMPT_STYLES;
    documentRef.head.appendChild(style);
}

function createDebugLabel(text, documentRef) {
    if (!documentRef?.createElement) return null;
    const canvas = documentRef.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = 'rgba(4, 25, 28, .92)';
    context.strokeStyle = 'rgba(108, 246, 211, .92)';
    context.lineWidth = 5;
    context.beginPath();
    context.roundRect?.(4, 4, 504, 88, 18);
    if (typeof context.roundRect !== 'function') context.rect(4, 4, 504, 88);
    context.fill();
    context.stroke();
    context.fillStyle = '#eafff9';
    context.font = '700 28px system-ui, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(text, 256, 49, 480);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    const material = new THREE.SpriteMaterial({
        map: texture,
        depthTest: false,
        depthWrite: false,
        transparent: true,
    });
    const sprite = new THREE.Sprite(material);
    sprite.raycast = () => {};
    sprite.userData.ignoreCollision = true;
    sprite.scale.set(7.4, 1.39, 1);
    sprite.renderOrder = 1000;
    sprite.userData.debugDisposables = [texture, material];
    return sprite;
}

function placementSnapshot(placement) {
    return {
        id: placement.id,
        claimKey: placement.claimKey,
        slot: placement.slot,
        zoneId: placement.zoneId,
        collected: placement.collected,
        pending: placement.pending,
        position: placement.position.clone(),
    };
}

/**
 * Places two seeded collectibles for one identity/day on the original exterior.
 * Collection is committed only after `onCollect` resolves to a non-false value.
 */
export class HiddenCollectibleManager {
    constructor({
        root,
        placementZones = DEFAULT_ORIGINAL_EXTERIOR_REWARD_ZONES,
        sampleGround = null,
        validateCandidate = null,
        avoidanceZones = [],
        onCollect = null,
        onPromptChange = null,
        onPlacementError = null,
        allowedMapId = 'original-main-map.glb',
        placementVersion = ORIGINAL_EXTERIOR_REWARD_ZONE_VERSION,
        interactionRadius = 3,
        minSpacing = 24,
        hoverHeight = 0.72,
        maxAttemptsPerSlot = 96,
        debug = false,
        showPrompt = true,
        capturesInput = null,
        documentRef = globalThis.document,
    } = {}) {
        if (!root?.add || !root?.remove) throw new Error('HiddenCollectibleManager requires a Three.js root');
        this.root = root;
        this.document = documentRef;
        this.window = documentRef?.defaultView ?? globalThis.window;
        this.placementZones = placementZones.slice();
        this.avoidanceZones = avoidanceZones.slice();
        this.sampleGround = sampleGround;
        this.validateCandidate = validateCandidate;
        this.onCollect = onCollect;
        this.onPromptChange = onPromptChange;
        this.onPlacementError = onPlacementError;
        this.allowedMapId = basename(allowedMapId);
        this.placementVersion = String(placementVersion);
        this.interactionRadius = Math.max(0.5, finite(interactionRadius, 2));
        this.minSpacing = Math.max(1, finite(minSpacing, 24));
        this.hoverHeight = Math.max(0, finite(hoverHeight, 0.72));
        this.maxAttemptsPerSlot = Math.max(8, Math.floor(finite(maxAttemptsPerSlot, 96)));
        this.debug = Boolean(debug);
        this.showPrompt = Boolean(showPrompt);
        this.capturesInput = capturesInput;
        this.context = null;
        this.contextVersion = 0;
        this.placements = [];
        this.nearest = null;
        this.elapsed = 0;
        this.disposed = false;
        this.lastPromptKey = '';
        this.candidate = new THREE.Vector3();
        this.lastPlayerPosition = new THREE.Vector3();

        this.group = new THREE.Group();
        this.group.name = 'HiddenDailyRewards';
        this.group.userData.ignoreCollision = true;
        this.debugGroup = new THREE.Group();
        this.debugGroup.name = 'HiddenDailyRewards_Debug';
        this.debugGroup.visible = this.debug;
        this.debugGroup.userData.ignoreCollision = true;
        this.group.add(this.debugGroup);
        this.root.add(this.group);

        this.createResources();
        this.createPrompt();
        this.bind();
    }

    createResources() {
        this.coinGeometry = new THREE.CylinderGeometry(0.34, 0.34, 0.1, 20);
        this.coinEdgeGeometry = new THREE.TorusGeometry(0.27, 0.035, 7, 20);
        // toneMapped: false keeps the coin's brightness punchy and legible
        // against the scene's exposure/tone curve instead of getting dulled
        // down to blend with whatever the surrounding map contrast is doing.
        this.coinMaterial = new THREE.MeshStandardMaterial({
            color: 0xffd75c,
            emissive: 0xb85f00,
            emissiveIntensity: 1.1,
            metalness: 0.5,
            roughness: 0.22,
            toneMapped: false,
        });
        this.coinEdgeMaterial = new THREE.MeshStandardMaterial({
            color: 0xfff4c2,
            emissive: 0xc47800,
            emissiveIntensity: 0.95,
            metalness: 0.6,
            roughness: 0.16,
            toneMapped: false,
        });
        this.debugRingGeometry = new THREE.RingGeometry(0.68, 0.9, 28);
        this.debugBeamGeometry = new THREE.CylinderGeometry(0.035, 0.035, 4.6, 7);
    }

    createPrompt() {
        if (!this.showPrompt || !this.document?.body) return;
        injectPromptStyles(this.document);
        this.prompt = this.document.createElement('div');
        this.prompt.className = 'hidden-reward-prompt';
        this.prompt.dataset.visible = 'false';
        this.prompt.setAttribute('role', 'status');
        this.prompt.setAttribute('aria-live', 'polite');
        this.prompt.innerHTML = '<span class="hidden-reward-prompt__coin" aria-hidden="true">●</span><span data-hidden-reward-message>Hidden reward nearby</span><button class="hidden-reward-prompt__key" type="button" aria-label="Collect hidden reward"><span>Tap to collect</span></button>';
        this.document.body.appendChild(this.prompt);
        this.promptButton = this.prompt.querySelector('button');
    }

    bind() {
        this.handleKeydown = (event) => {
            if (
                event.defaultPrevented || event.key?.toLowerCase() !== 'e' || event.repeat ||
                event.ctrlKey || event.metaKey || event.altKey ||
                isEditableTarget(event.target) || this.capturesInput?.() || !this.nearest
            ) return;
            event.preventDefault();
            this.interact();
        };
        this.handlePromptClick = () => {
            if (!this.capturesInput?.()) this.interact();
        };
        this.window?.addEventListener('keydown', this.handleKeydown);
        this.promptButton?.addEventListener('click', this.handlePromptClick);
    }

    setContext({
        userId,
        dayKey,
        mapId,
        eligible = true,
        claimedIds = [],
        placementZones,
        avoidanceZones,
    } = {}) {
        if (this.disposed) return [];
        this.contextVersion += 1;
        if (placementZones) this.placementZones = placementZones.slice();
        if (avoidanceZones) this.avoidanceZones = avoidanceZones.slice();
        this.clearPlacements();
        this.context = {
            userId: String(userId ?? ''),
            dayKey: String(dayKey ?? ''),
            mapId: basename(mapId),
            eligible: Boolean(eligible),
            claimedIds: new Set([...claimedIds].map(String)),
        };
        if (!this.context.eligible || !this.context.userId || !this.context.dayKey || this.context.mapId !== this.allowedMapId) {
            this.refreshNearest(null);
            return [];
        }
        this.generatePlacements();
        return this.getPlacements();
    }

    setPlacementZones(zones = []) {
        this.placementZones = zones.slice();
        if (this.context) this.setContext({ ...this.context, claimedIds: this.context.claimedIds });
        return this;
    }

    setAvoidanceZones(zones = []) {
        this.avoidanceZones = zones.slice();
        if (this.context) this.setContext({ ...this.context, claimedIds: this.context.claimedIds });
        return this;
    }

    generatePlacements() {
        const zones = this.placementZones
            .map((zone, index) => normalizeZone(zone, index, this.root))
            .filter(Boolean);
        if (zones.length < HIDDEN_COLLECTIBLE_COUNT) {
            this.reportPlacementError(`At least ${HIDDEN_COLLECTIBLE_COUNT} placement zones are required`);
            return;
        }
        const seedSource = `${this.context.userId}|${this.context.dayKey}|${this.context.mapId}|${this.placementVersion}`;
        const random = createRandom(fnv1a(seedSource));
        const zoneOrder = shuffled(zones, random);
        let reportedGroundError = false;

        for (let slot = 0; slot < HIDDEN_COLLECTIBLE_COUNT; slot += 1) {
            let selected = null;
            for (let attempt = 0; attempt < this.maxAttemptsPerSlot; attempt += 1) {
                const zone = zoneOrder[(slot + attempt) % zoneOrder.length];
                sampleZone(zone, random, this.candidate);
                let groundY;
                try {
                    const sampled = this.sampleGround?.(
                        this.candidate.x,
                        this.candidate.z,
                        zone.fallbackY,
                        { slot, attempt, zoneId: zone.id },
                    );
                    groundY = sampledGroundY(
                        sampled,
                        zone.fallbackY,
                        typeof this.sampleGround === 'function',
                    );
                } catch (error) {
                    if (!reportedGroundError) {
                        reportedGroundError = true;
                        this.reportPlacementError(error?.message || 'Ground sampling failed', {
                            slot,
                            attempt,
                            cause: error,
                        });
                    }
                    continue;
                }
                if (groundY == null) continue;
                this.candidate.y = groundY + this.hoverHeight;
                if (!this.candidateIsValid(this.candidate, zone, slot, attempt, groundY)) continue;
                selected = { position: this.candidate.clone(), zoneId: zone.id };
                break;
            }
            if (!selected) {
                this.reportPlacementError(`Could not find a safe position for hidden reward slot ${slot + 1}`, { slot });
                this.clearPlacements();
                return;
            }
            this.addPlacement(slot, selected);
        }
    }

    candidateIsValid(position, zone, slot, attempt, groundY) {
        if (![position.x, position.y, position.z].every(Number.isFinite)) return false;
        if (this.avoidanceZones.some((avoidance) => insideAvoidance(position, avoidance))) return false;
        if (this.placements.some((placement) => horizontalDistance(position, placement.position) < this.minSpacing)) return false;
        if (typeof this.validateCandidate === 'function') {
            try {
                const result = this.validateCandidate(position.clone(), {
                    slot,
                    attempt,
                    zone: { ...zone, center: zone.center.clone() },
                    placements: this.getPlacements(),
                    groundY,
                    hoverHeight: this.hoverHeight,
                });
                if (isPromiseLike(result)) throw new Error('validateCandidate must be synchronous');
                if (result === false || result?.valid === false) return false;
            } catch (error) {
                this.reportPlacementError(error?.message || 'Candidate validation failed', { slot, attempt, cause: error });
                return false;
            }
        }
        return true;
    }

    addPlacement(slot, selected) {
        const claimKey = `hidden:${this.context.dayKey}:slot-${slot + 1}`;
        const collected = this.context.claimedIds.has(claimKey)
            || this.context.claimedIds.has(String(slot + 1))
            || this.context.claimedIds.has(`slot-${slot + 1}`);
        const placement = {
            id: `hidden-reward-${slot + 1}`,
            claimKey,
            slot: slot + 1,
            zoneId: selected.zoneId,
            position: selected.position,
            collected,
            pending: false,
            phase: slot * Math.PI + fnv1a(selected.zoneId) / 0xffffffff * Math.PI,
            visual: null,
            debugVisual: null,
        };
        placement.visual = this.createCollectibleVisual(placement);
        placement.visual.visible = !placement.collected;
        this.group.add(placement.visual);
        placement.debugVisual = this.createDebugVisual(placement);
        this.debugGroup.add(placement.debugVisual);
        this.placements.push(placement);
    }

    createCollectibleVisual(placement) {
        const group = new THREE.Group();
        group.name = `HiddenReward_Slot_${placement.slot}`;
        group.position.copy(placement.position);
        group.userData.ignoreCollision = true;
        group.userData.rewardClaimKey = placement.claimKey;
        const coin = new THREE.Mesh(this.coinGeometry, this.coinMaterial);
        coin.raycast = () => {};
        coin.userData.ignoreCollision = true;
        coin.rotation.z = Math.PI / 2;
        coin.castShadow = true;
        coin.receiveShadow = true;
        const edge = new THREE.Mesh(this.coinEdgeGeometry, this.coinEdgeMaterial);
        edge.raycast = () => {};
        edge.userData.ignoreCollision = true;
        edge.rotation.y = Math.PI / 2;
        edge.position.x = 0.056;
        const glint = new THREE.PointLight(0xffd76b, 1.1, 4.2, 2);
        glint.position.set(0, 0.18, 0);
        group.add(coin, edge, glint);
        return group;
    }

    createDebugVisual(placement) {
        const group = new THREE.Group();
        group.name = `HiddenReward_Debug_Slot_${placement.slot}`;
        group.position.set(placement.position.x, placement.position.y - this.hoverHeight + 0.02, placement.position.z);
        group.userData.ignoreCollision = true;
        const color = placement.collected ? 0x63e6a5 : 0x3df5d0;
        const material = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: placement.collected ? 0.42 : 0.78,
            side: THREE.DoubleSide,
            depthTest: false,
            depthWrite: false,
        });
        const ring = new THREE.Mesh(this.debugRingGeometry, material);
        ring.raycast = () => {};
        ring.userData.ignoreCollision = true;
        ring.rotation.x = -Math.PI / 2;
        ring.renderOrder = 999;
        const beamMaterial = material.clone();
        beamMaterial.opacity = placement.collected ? 0.18 : 0.34;
        const beam = new THREE.Mesh(this.debugBeamGeometry, beamMaterial);
        beam.raycast = () => {};
        beam.userData.ignoreCollision = true;
        beam.position.y = 2.3;
        beam.renderOrder = 998;
        group.add(ring, beam);
        const suffix = placement.collected ? ' · collected' : '';
        const label = createDebugLabel(
            `#${placement.slot}  ${placement.position.x.toFixed(1)}, ${placement.position.z.toFixed(1)}${suffix}`,
            this.document,
        );
        if (label) {
            label.position.y = 5.05;
            group.add(label);
        }
        group.userData.debugMaterials = [material, beamMaterial];
        return group;
    }

    update(delta, playerPosition) {
        if (this.disposed) return;
        this.elapsed += Math.max(0, finite(delta));
        if (playerPosition) this.lastPlayerPosition.copy(playerPosition);
        let nearest = null;
        let nearestDistance = Infinity;
        for (const placement of this.placements) {
            if (placement.collected || !placement.visual) continue;
            placement.visual.rotation.y = this.elapsed * 1.35 + placement.phase;
            placement.visual.position.y = placement.position.y + Math.sin(this.elapsed * 2.2 + placement.phase) * 0.1;
            const distance = spatialDistance(this.lastPlayerPosition, placement.position);
            if (distance <= this.interactionRadius && distance < nearestDistance) {
                nearest = placement;
                nearestDistance = distance;
            }
        }
        this.refreshNearest(nearest, nearestDistance);
    }

    refreshNearest(placement, distance = Infinity) {
        this.nearest = placement ?? null;
        const key = placement ? `${placement.claimKey}:${placement.pending}` : '';
        if (key === this.lastPromptKey) return;
        this.lastPromptKey = key;
        const promptState = {
            visible: Boolean(placement),
            pending: Boolean(placement?.pending),
            claimKey: placement?.claimKey ?? null,
            slot: placement?.slot ?? null,
            distance: Number.isFinite(distance) ? distance : null,
        };
        if (this.prompt) {
            this.prompt.dataset.visible = String(promptState.visible);
            this.prompt.querySelector('[data-hidden-reward-message]').textContent = promptState.pending
                ? 'Saving hidden reward…'
                : 'Hidden reward nearby';
            this.promptButton.disabled = promptState.pending;
        }
        this.onPromptChange?.(promptState);
    }

    async interact(playerPosition = null) {
        if (this.disposed) return false;
        if (playerPosition) this.update(0, playerPosition);
        const placement = this.nearest;
        if (!placement || placement.collected || placement.pending) return false;
        const contextVersion = this.contextVersion;
        placement.pending = true;
        this.refreshNearest(placement, spatialDistance(this.lastPlayerPosition, placement.position));
        const payload = placementSnapshot(placement);
        payload.userId = this.context.userId;
        payload.dayKey = this.context.dayKey;
        payload.mapId = this.context.mapId;
        try {
            const result = typeof this.onCollect === 'function' ? await this.onCollect(payload) : true;
            if (result === false || result?.accepted === false) return false;
            if (
                this.disposed || contextVersion !== this.contextVersion ||
                !this.placements.includes(placement)
            ) return false;
            placement.collected = true;
            placement.visual.visible = false;
            this.replaceDebugVisual(placement);
            this.refreshNearest(null);
            return true;
        } catch (error) {
            this.onPlacementError?.({
                message: error?.message || 'Hidden reward claim failed',
                code: 'claim-failed',
                claimKey: placement.claimKey,
                cause: error,
            });
            return false;
        } finally {
            placement.pending = false;
            if (
                !this.disposed && contextVersion === this.contextVersion &&
                this.placements.includes(placement) && !placement.collected
            ) {
                this.refreshNearest(placement, spatialDistance(this.lastPlayerPosition, placement.position));
            }
        }
    }

    replaceDebugVisual(placement) {
        if (placement.debugVisual) {
            this.disposeDebugVisual(placement.debugVisual);
            this.debugGroup.remove(placement.debugVisual);
        }
        placement.debugVisual = this.createDebugVisual(placement);
        this.debugGroup.add(placement.debugVisual);
    }

    setDebug(enabled) {
        this.debug = Boolean(enabled);
        this.debugGroup.visible = this.debug;
        return this.getDebugState();
    }

    getPlacements() {
        return this.placements.map(placementSnapshot);
    }

    getDebugState() {
        return {
            active: Boolean(this.context?.eligible && this.context.mapId === this.allowedMapId),
            debug: this.debug,
            allowedMapId: this.allowedMapId,
            placementVersion: this.placementVersion,
            interactionRadius: this.interactionRadius,
            expectedCount: HIDDEN_COLLECTIBLE_COUNT,
            placementCount: this.placements.length,
            nearestClaimKey: this.debug ? this.nearest?.claimKey ?? null : null,
            placements: this.getPlacements().map((placement) => {
                if (!this.debug) {
                    return {
                        id: placement.id,
                        slot: placement.slot,
                        collected: placement.collected,
                        pending: placement.pending,
                    };
                }
                return { ...placement, position: placement.position.toArray() };
            }),
        };
    }

    reportPlacementError(message, extra = {}) {
        this.onPlacementError?.({ message, code: 'placement-failed', ...extra });
    }

    disposeDebugVisual(group) {
        for (const material of group.userData.debugMaterials ?? []) material.dispose?.();
        group.traverse((object) => {
            for (const disposable of object.userData?.debugDisposables ?? []) disposable.dispose?.();
        });
    }

    clearPlacements() {
        this.refreshNearest(null);
        for (const placement of this.placements) {
            if (placement.visual) this.group.remove(placement.visual);
            if (placement.debugVisual) {
                this.disposeDebugVisual(placement.debugVisual);
                this.debugGroup.remove(placement.debugVisual);
            }
        }
        this.placements.length = 0;
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.contextVersion += 1;
        this.clearPlacements();
        this.window?.removeEventListener('keydown', this.handleKeydown);
        this.promptButton?.removeEventListener('click', this.handlePromptClick);
        this.prompt?.remove();
        this.root.remove(this.group);
        this.coinGeometry.dispose();
        this.coinEdgeGeometry.dispose();
        this.coinMaterial.dispose();
        this.coinEdgeMaterial.dispose();
        this.debugRingGeometry.dispose();
        this.debugBeamGeometry.dispose();
    }

    destroy() {
        this.dispose();
    }
}

export default HiddenCollectibleManager;
