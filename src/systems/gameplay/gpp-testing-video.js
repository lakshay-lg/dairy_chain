import * as THREE from 'three';
import {
    DEFAULT_GPP_VIDEO_LAYOUT,
    GPP_VIDEO_LAYOUT_SAVE_URL,
    GPP_VIDEO_LAYOUT_URL,
    normalizeGppVideoLayout,
} from '../../config/gpp-video-layout.js';

const STYLE_ID = 'gpp-testing-video-styles';
// Anchored a fixed distance up from the viewport bottom (safe-area inset
// aside) so its position never depends on device type, breakpoint, or
// orientation, and always clears the mobile joystick zone beneath it.
const STYLE_TEXT = `
.gpp-testing-video-ui{width:75%;position:fixed;bottom:calc(env(safe-area-inset-bottom,0px) + 40px);left:50%;z-index:10000;display:none;flex-direction:column;gap:9px;max-width:1000vw;padding:12px 34px;border:1px solid rgba(108,246,211,.48);border-radius:10px;color:#edfffa;background:rgba(6,31,34,1);box-shadow:0 10px 30px rgba(0,9,12,.4);transform:translateX(-50%);font:700 12px/1.2 Inter,system-ui,sans-serif;pointer-events:auto}
.gpp-testing-video-ui[data-visible='true']{display:flex}
.gpp-testing-video-ui__row{display:flex;align-items:center;gap:13px}
.gpp-testing-video-ui__progress{color:#7fe5ce;white-space:nowrap}
.gpp-testing-video-ui button{min-height:34px;padding:0 13px;border:0;border-radius:999px;color:#07332d;background:#76ead5;font:850 12px/1 system-ui,sans-serif;cursor:pointer}
@media(max-width:520px){.gpp-testing-video-ui{font-size:11px}}
.gpp-testing-video-pause{position:fixed;right:calc(env(safe-area-inset-right,0px) + 18px);top:80%;transform:translateY(-50%);z-index:10000;display:none;font:850 12px/1 system-ui,sans-serif;pointer-events:auto}
.gpp-testing-video-pause[data-visible='true']{display:block}
.gpp-testing-video-pause button{min-height:38px;padding:0 16px;border:0;border-radius:999px;color:#07332d;background:#76ead5;font:850 12px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 6px 18px rgba(0,9,12,.4)}
@media(max-width:520px){.gpp-testing-video-pause{font-size:11px}}
/* Focus mode: while the player stands in the observation circle, everything
   except the joystick (movement must stay available) and this popup hides. */
body[data-gpp-video-focus='true'] .game-shell__objective,
body[data-gpp-video-focus='true'] .game-shell__autopilot,
body[data-gpp-video-focus='true'] .game-shell__pause-trigger,
body[data-gpp-video-focus='true'] .game-shell__toast-region,
body[data-gpp-video-focus='true'] #avatar-customizer-toggle,
body[data-gpp-video-focus='true'] #map-switcher-toggle,
body[data-gpp-video-focus='true'] .reward-ui__hud,
body[data-gpp-video-focus='true'] #facility-door-prompt,
body[data-gpp-video-focus='true'] .gpp-workflow-hud,
body[data-gpp-video-focus='true'] #mcc-process-hud,
body[data-gpp-video-focus='true'] #mpp-workflow-hud,
body[data-gpp-video-focus='true'] #dc-workflow-hud,
body[data-gpp-video-focus='true'] #mobile-actions,
body[data-gpp-video-focus='true'] #mobile-run,
body[data-gpp-video-focus='true'] #mobile-debug,
body[data-gpp-video-focus='true'] #mobile-transform,
body[data-gpp-video-focus='true'] #mobile-fps {
    visibility: hidden !important;
    pointer-events: none !important;
}
`;

function injectStyles(documentRef) {
    if (!documentRef?.head || documentRef.getElementById(STYLE_ID)) return;
    const style = documentRef.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    documentRef.head.appendChild(style);
}

function markNonColliding(root) {
    root.traverse((object) => {
        object.userData.ignoreCollision = true;
        object.userData.ignoreEditorSelection = true;
        if (object.isMesh) {
            object.castShadow = false;
            object.receiveShadow = false;
        }
    });
}

function disposeObject(root) {
    root?.traverse((object) => {
        object.geometry?.dispose?.();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material?.dispose?.();
    });
}

function createMarkerLabel(documentRef) {
    const canvas = documentRef?.createElement?.('canvas');
    const context = canvas?.getContext?.('2d');
    if (!canvas || !context) return null;
    canvas.width = 1024;
    canvas.height = 256;
    context.font = '700 300px Arial, sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    // Warm gold instead of the previous mint green, which blended into the
    // surrounding grass/foliage — gold reads clearly against greenery,
    // concrete, and interior surfaces alike, and matches this game's other
    // "look here" accents (objective-expand badge, facility-door prompt).
    context.fillStyle = '#ffd166';
    context.strokeStyle = 'rgba(4, 18, 22, .92)';
    context.lineWidth = 12;
    context.strokeText('Watch', 512, 128);
    context.fillText('Watch', 512, 128);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
    }));
    sprite.scale.set(4.4, 1.1, 1);
    sprite.position.y = 3;
    return sprite;
}

// Tune the overlay label's look here. Font sizes are canvas pixels (the
// heading line reads larger than the supporting line below it); a line is
// only shrunk below its requested size if it would otherwise clip past the
// canvas edge. The ratio/max pair below controls its on-screen (world-space)
// size — ratio is the fraction of the video screen's width/height it may
// fill, and max is a hard cap in world units so it never dwarfs a very large
// screen.
const OVERLAY_LABEL_CANVAS_WIDTH = 1536;
const OVERLAY_LABEL_CANVAS_HEIGHT = 640;
const OVERLAY_LABEL_HORIZONTAL_MARGIN = 48;
const OVERLAY_LABEL_LINE_FONT_SIZES = [190, 108];
const OVERLAY_LABEL_LINE_GAP = 190;
const OVERLAY_LABEL_WIDTH_RATIO = 0.92;
const OVERLAY_LABEL_HEIGHT_RATIO = 0.62;
const OVERLAY_LABEL_MAX_WIDTH = 9.6;
const OVERLAY_LABEL_MAX_HEIGHT = 3.2;

// Fraction of the camera's vertical FOV reserved above/below the screen while
// the camera is locked onto it (see getCameraFocusPoint and
// fitScreenToViewport below). More room on top than bottom is deliberate: the
// goal is headroom above the screen, not a dead-centered frame.
const CAMERA_FOCUS_TOP_PADDING = 0.16;
const CAMERA_FOCUS_BOTTOM_PADDING = 0.04;

function createOverlayLabel(documentRef, lines) {
    const canvas = documentRef?.createElement?.('canvas');
    const context = canvas?.getContext?.('2d');
    if (!canvas || !context) return null;
    canvas.width = OVERLAY_LABEL_CANVAS_WIDTH;
    canvas.height = OVERLAY_LABEL_CANVAS_HEIGHT;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#ffe27a';
    context.strokeStyle = 'rgba(4, 18, 22, .92)';
    const maxTextWidth = canvas.width - OVERLAY_LABEL_HORIZONTAL_MARGIN * 2;
    const startY = canvas.height / 2 - ((lines.length - 1) * OVERLAY_LABEL_LINE_GAP) / 2;
    lines.forEach((line, index) => {
        let fontSize = OVERLAY_LABEL_LINE_FONT_SIZES[index]
            ?? OVERLAY_LABEL_LINE_FONT_SIZES[OVERLAY_LABEL_LINE_FONT_SIZES.length - 1];
        context.font = `700 ${fontSize}px Arial, sans-serif`;
        // Only shrink as far as needed to keep this exact line from clipping
        // at the canvas edge; short lines still render at the full size.
        const measuredWidth = context.measureText(line).width;
        if (measuredWidth > maxTextWidth) {
            fontSize *= maxTextWidth / measuredWidth;
            context.font = `700 ${fontSize}px Arial, sans-serif`;
        }
        context.lineWidth = fontSize * 0.12;
        const y = startY + index * OVERLAY_LABEL_LINE_GAP;
        context.strokeText(line, canvas.width / 2, y);
        context.fillText(line, canvas.width / 2, y);
    });
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Sprite(new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
    }));
}

export class GPPTestingVideoSystem {
    constructor({
        root,
        videoUrl,
        layoutUrl = GPP_VIDEO_LAYOUT_URL,
        saveUrl = GPP_VIDEO_LAYOUT_SAVE_URL,
        fetchApi = globalThis.fetch?.bind(globalThis),
        documentRef = globalThis.document,
        videoFactory = null,
        getVolume = () => 1,
        onObservationChange = null,
        onComplete = null,
        onLayoutChange = null,
        createVisuals = true,
    } = {}) {
        if (!root?.add || !root?.remove) throw new Error('GPPTestingVideoSystem requires a Three.js root.');
        this.root = root;
        this.videoUrl = videoUrl;
        this.layoutUrl = layoutUrl;
        this.saveUrl = saveUrl;
        this.fetchApi = fetchApi;
        this.document = documentRef;
        this.getVolume = getVolume;
        this.onObservationChange = onObservationChange;
        this.onComplete = onComplete;
        this.onLayoutChange = onLayoutChange;
        this.layout = normalizeGppVideoLayout(DEFAULT_GPP_VIDEO_LAYOUT);
        this.inside = false;
        this.completed = false;
        this.completionNotified = false;
        this.rewatching = false;
        this.externallyPaused = false;
        this.manuallyPaused = false;
        this.blocked = false;
        this.disposed = false;
        this.progress = 0;
        this.elapsed = 0;
        this.lastPlayerLocal = new THREE.Vector3();

        this.video = videoFactory?.() ?? this.document?.createElement?.('video') ?? null;
        if (this.video) {
            this.video.preload = 'metadata';
            this.video.playsInline = true;
            this.video.loop = false;
            this.video.src = videoUrl;
            this.video.setAttribute?.('playsinline', '');
            this.video.addEventListener?.('ended', this.handleEnded = () => this.finish());
            this.video.addEventListener?.('timeupdate', this.handleTimeUpdate = () => this.syncUi());
            this.video.addEventListener?.('loadedmetadata', this.handleTimeUpdate);
            this.video.load?.();
        }
        if (createVisuals) this.createWorldVisuals();
        this.createUi();
        this.applyLayout(this.layout);
    }

    async initialize() {
        if (!this.fetchApi || !this.layoutUrl) return this.getDebugState();
        try {
            const response = await this.fetchApi(this.layoutUrl, { cache: 'no-store' });
            if (!response.ok) throw new Error(`layout request failed (${response.status})`);
            this.applyLayout(await response.json());
        } catch (error) {
            console.warn('[gpp-testing-video] using the built-in layout', error);
        }
        return this.getDebugState();
    }

    createWorldVisuals() {
        this.group = new THREE.Group();
        this.group.name = 'GPP_TESTING_VIDEO_RUNTIME';

        this.screenRoot = new THREE.Group();
        this.screenRoot.name = 'GPP_TESTING_VIDEO_SCREEN';
        this.frame = new THREE.Mesh(
            new THREE.BoxGeometry(1, 1, 0.2),
            new THREE.MeshStandardMaterial({ color: 0x11262b, roughness: 0.46, metalness: 0.62 }),
        );
        this.frame.name = 'GPP_TESTING_VIDEO_FRAME';
        this.screenRoot.add(this.frame);

        const materialOptions = { color: 0xffffff, toneMapped: false, side: THREE.DoubleSide };
        if (this.video) {
            this.videoTexture = new THREE.VideoTexture(this.video);
            this.videoTexture.colorSpace = THREE.SRGBColorSpace;
            this.videoTexture.minFilter = THREE.LinearFilter;
            this.videoTexture.magFilter = THREE.LinearFilter;
            materialOptions.map = this.videoTexture;
        } else materialOptions.color = 0x092a31;
        this.screen = new THREE.Mesh(
            new THREE.PlaneGeometry(1, 1),
            new THREE.MeshBasicMaterial(materialOptions),
        );
        this.screen.name = 'GPP_TESTING_VIDEO_DISPLAY';
        this.screen.position.z = 0.105;
        this.screenRoot.add(this.screen);

        // Covers the frozen last frame whenever the video is paused partway
        // through, before it has ever been completed once.
        this.completionOverlay = new THREE.Mesh(
            new THREE.PlaneGeometry(1, 1),
            new THREE.MeshBasicMaterial({
                color: 0x081014,
                transparent: true,
                opacity: 0.94,
                side: THREE.DoubleSide,
                depthWrite: false,
                toneMapped: false,
            }),
        );
        this.completionOverlay.name = 'GPP_TESTING_VIDEO_OVERLAY';
        this.completionOverlay.position.z = 0.11;
        this.completionOverlay.visible = false;
        this.completionOverlayLabel = createOverlayLabel(this.document, ['Claim Your Reward', 'by completing the video']);
        if (this.completionOverlayLabel) {
            this.completionOverlayLabel.position.z = 0.115;
            this.completionOverlayLabel.visible = false;
            this.screenRoot.add(this.completionOverlayLabel);
        }
        this.screenRoot.add(this.completionOverlay);
        this.group.add(this.screenRoot);

        this.markerRoot = new THREE.Group();
        this.markerRoot.name = 'GPP_TESTING_VIDEO_OBSERVATION';
        const markerMaterial = new THREE.MeshBasicMaterial({
            color: 0x59efd0,
            transparent: true,
            opacity: 0.72,
            side: THREE.DoubleSide,
            depthWrite: false,
        });
        this.markerFill = new THREE.Mesh(new THREE.CircleGeometry(1, 48), markerMaterial.clone());
        this.markerFill.material.opacity = 0.13;
        this.markerFill.rotation.x = -Math.PI / 2;
        markerMaterial.opacity = 0.22;
        this.markerRing = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64), markerMaterial);
        this.markerRing.rotation.x = -Math.PI / 2;
        this.progressSegments = 64;
        this.progressRing = new THREE.Mesh(
            new THREE.RingGeometry(0.8, 1.02, this.progressSegments),
            new THREE.MeshBasicMaterial({
                color: 0xffd66e,
                transparent: true,
                opacity: 0.96,
                side: THREE.DoubleSide,
                depthWrite: false,
                toneMapped: false,
            }),
        );
        this.progressRing.name = 'GPP_TESTING_VIDEO_PROGRESS_RING';
        this.progressRing.rotation.x = -Math.PI / 2;
        this.progressRing.position.y = 0.018;
        this.progressRing.geometry.setDrawRange(0, 0);

        this.approachMarker = new THREE.Group();
        this.approachMarker.name = 'GPP_TESTING_VIDEO_APPROACH_MARKER';
        this.approachArrow = new THREE.Mesh(
            new THREE.ConeGeometry(0.3, 0.86, 28),
            new THREE.MeshBasicMaterial({
                color: 0x63ddca,
                transparent: true,
                opacity: 0.96,
                depthWrite: false,
                toneMapped: false,
            }),
        );
        this.approachArrow.rotation.x = Math.PI;
        this.approachArrow.position.y = 2;
        this.markerLabel = createMarkerLabel(this.document);
        this.approachMarker.add(this.approachArrow);
        if (this.markerLabel) this.approachMarker.add(this.markerLabel);
        this.markerRoot.add(this.markerFill, this.markerRing, this.progressRing, this.approachMarker);
        this.group.add(this.markerRoot);
        markNonColliding(this.group);
        this.group.traverse((object) => {
            if (object.isMesh || object.isSprite) object.renderOrder = 30;
        });
        this.root.add(this.group);
    }

    createUi() {
        if (!this.document?.body) return;
        injectStyles(this.document);
        this.ui = this.document.createElement('div');
        this.ui.className = 'gpp-testing-video-ui';
        this.ui.dataset.visible = 'false';
        this.ui.setAttribute('role', 'status');
        this.ui.innerHTML = '<div class="gpp-testing-video-ui__row"><span data-gpp-video-message>GPP testing video</span><span class="gpp-testing-video-ui__progress" data-gpp-video-progress>0%</span><button type="button" data-gpp-video-play hidden>Play video</button><button type="button" data-gpp-video-watch-again hidden>Watch again</button></div>';
        this.document.body.appendChild(this.ui);
        this.playButton = this.ui.querySelector('[data-gpp-video-play]');
        this.watchAgainButton = this.ui.querySelector('[data-gpp-video-watch-again]');
        this.handlePlayClick = () => this.attemptPlay();
        this.handleWatchAgainClick = () => this.watchAgain();
        this.playButton?.addEventListener('click', this.handlePlayClick);
        this.watchAgainButton?.addEventListener('click', this.handleWatchAgainClick);

        // Kept as a separate fixed element (not part of the popup) so its
        // position on the right edge of the screen is independent of the
        // popup's own layout/width.
        this.pauseControl = this.document.createElement('div');
        this.pauseControl.className = 'gpp-testing-video-pause';
        this.pauseControl.dataset.visible = 'false';
        this.pauseControl.innerHTML = '<button type="button" data-gpp-video-pause>Pause video</button>';
        this.document.body.appendChild(this.pauseControl);
        this.pauseButton = this.pauseControl.querySelector('[data-gpp-video-pause]');
        this.handlePauseClick = () => this.togglePause();
        this.pauseButton?.addEventListener('click', this.handlePauseClick);
    }

    applyLayout(value) {
        this.layout = normalizeGppVideoLayout(value);
        const { screen, observation } = this.layout;
        const width = screen.height * 16 / 9;
        if (this.screenRoot) {
            this.screenRoot.position.fromArray(screen.position);
            this.screenRoot.position.y += screen.bottomClearance + screen.height / 2;
            this.screenRoot.rotation.y = THREE.MathUtils.degToRad(screen.yawDegrees);
            this.frame.scale.set(width + 0.36, screen.height + 0.36, 1);
            this.screen.scale.set(width, screen.height, 1);
            this.completionOverlay?.scale.set(width, screen.height, 1);
            this.completionOverlayLabel?.scale.set(
                Math.min(width * OVERLAY_LABEL_WIDTH_RATIO, OVERLAY_LABEL_MAX_WIDTH),
                Math.min(screen.height * OVERLAY_LABEL_HEIGHT_RATIO, OVERLAY_LABEL_MAX_HEIGHT),
                1,
            );
        }
        if (this.markerRoot) {
            this.markerRoot.position.fromArray(observation.position);
            this.markerRoot.position.y += 0.025;
            this.markerRoot.scale.setScalar(observation.radius);
        }
        this.onLayoutChange?.(this.getLayout());
        return this.getLayout();
    }

    getLayout() {
        return normalizeGppVideoLayout(this.layout);
    }

    getScreenWorldPosition(target = new THREE.Vector3()) {
        if (!this.screenRoot) return target.set(0, 0, 0);
        return this.screenRoot.getWorldPosition(target);
    }

    // The camera's soft-lock aims straight at whatever point this returns
    // (see FollowCamera.setFocusPoint), so the top/bottom padding is baked in
    // here rather than by centering on the screen and hoping for the best.
    // Reserving more room above than below means the screen settles low in
    // frame with clear headroom, without being dead-centered. Deriving the
    // bias from the camera's actual FOV/distance (not a fixed world offset)
    // keeps it correct at any viewing distance or manual pitch the player
    // ends up at, matching CAMERA_FOCUS_*_PADDING used by fitScreenToViewport
    // below so the aim and the scale never disagree with each other.
    getCameraFocusPoint(camera, target = new THREE.Vector3()) {
        this.getScreenWorldPosition(target);
        if (!camera?.isPerspectiveCamera) return target;
        const viewDistance = Math.max(0.1, camera.position.distanceTo(target));
        const verticalExtent = 2 * viewDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        target.y += ((CAMERA_FOCUS_TOP_PADDING - CAMERA_FOCUS_BOTTOM_PADDING) / 2) * verticalExtent;
        return target;
    }

    // Shrinks the screen uniformly about its own center (never repositioning
    // it) so its full extent stays inside the camera frustum, with padding,
    // on whatever viewport the device actually has.
    fitScreenToViewport(camera) {
        if (!this.screenRoot) return;
        if (!this.inside || !camera?.isPerspectiveCamera) {
            if (this.screenRoot.scale.x !== 1) this.screenRoot.scale.setScalar(1);
            return;
        }
        this._fitScreenPos ??= new THREE.Vector3();
        this._fitCameraForward ??= new THREE.Vector3();
        this._fitToScreen ??= new THREE.Vector3();
        this.screenRoot.getWorldPosition(this._fitScreenPos);
        camera.getWorldDirection(this._fitCameraForward);
        this._fitToScreen.subVectors(this._fitScreenPos, camera.position);
        const viewDistance = Math.max(0.1, this._fitToScreen.dot(this._fitCameraForward));
        const verticalExtent = 2 * viewDistance * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
        const horizontalExtent = verticalExtent * camera.aspect;
        const horizontalPadding = 0.88; // leaves breathing room either side
        // Reserves exactly the top/bottom room getCameraFocusPoint's aim bias
        // creates, instead of a flat padding that assumes a centered screen.
        const verticalPadding = 1 - CAMERA_FOCUS_TOP_PADDING - CAMERA_FOCUS_BOTTOM_PADDING;
        const { screen } = this.layout;
        const width = screen.height * 16 / 9;
        const height = screen.height;
        const factor = Math.min(
            1,
            (horizontalExtent * horizontalPadding) / width,
            (verticalExtent * verticalPadding) / height,
        );
        this.screenRoot.scale.setScalar(Number.isFinite(factor) && factor > 0 ? factor : 1);
    }

    resetLayout() {
        return this.applyLayout(DEFAULT_GPP_VIDEO_LAYOUT);
    }

    async saveLayout() {
        if (!this.fetchApi) throw new Error('Project saving is unavailable in this browser.');
        const response = await this.fetchApi(this.saveUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(this.getLayout()),
        });
        if (!response.ok) {
            if (response.status === 404) {
                throw new Error('Save endpoint not found. Restart npm run dev and try again.');
            }
            throw new Error((await response.text()) || `Save failed (${response.status}).`);
        }
        return response.json();
    }

    update(playerPosition, delta = 0) {
        if (this.disposed) return;
        this.elapsed += Math.max(0, Number(delta) || 0);
        if (playerPosition) {
            this.lastPlayerLocal.copy(playerPosition);
            this.root.worldToLocal(this.lastPlayerLocal);
        }
        const [x, , z] = this.layout.observation.position;
        const inside = Math.hypot(this.lastPlayerLocal.x - x, this.lastPlayerLocal.z - z)
            <= this.layout.observation.radius;
        if (inside !== this.inside) this.setInside(inside);
        if (this.video) this.video.volume = THREE.MathUtils.clamp(Number(this.getVolume?.()) || 0, 0, 1);
        this.updateMarker();
        this.syncUi();
    }

    setInside(value) {
        const inside = Boolean(value);
        if (this.inside === inside) return;
        this.inside = inside;
        if (this.document?.body) this.document.body.dataset.gppVideoFocus = String(inside);
        this.onObservationChange?.(inside, {
            source: 'proximity',
            completed: this.completed,
        });
        // A rewatch resumes automatically like the first watch does; a fully
        // completed, non-rewatching video only restarts via "Watch again".
        if (inside && (!this.completed || this.rewatching)) this.attemptPlay();
        if (!inside) {
            this.blocked = false;
            this.video?.pause?.();
        }
        this.updateMarker();
        this.syncUi();
    }

    // Pauses/resumes for reasons outside proximity: the pause menu opening,
    // the tab going hidden, or any other UI overlay capturing input. Distinct
    // from leaving the observation circle, which always pauses on its own.
    setExternallyPaused(paused) {
        const value = Boolean(paused);
        if (this.externallyPaused === value) return;
        this.externallyPaused = value;
        if (value) this.video?.pause?.();
        else this.attemptPlay();
        this.syncUi();
    }

    attemptPlay() {
        if (
            !this.inside
            || (this.completed && !this.rewatching)
            || this.externallyPaused
            || this.manuallyPaused
            || !this.video
        ) return false;
        this.blocked = false;
        this.video.volume = THREE.MathUtils.clamp(Number(this.getVolume?.()) || 0, 0, 1);
        const result = this.video.play?.();
        result?.catch?.(() => {
            if (this.disposed || !this.inside) return;
            this.blocked = true;
            this.syncUi();
        });
        this.syncUi();
        return true;
    }

    // A standalone play/pause control: only starts or stops video playback.
    // It never touches proximity, the camera lock, focus mode, or the marker
    // — those are driven entirely by setInside/setExternallyPaused.
    togglePause() {
        if (!this.video) return;
        this.manuallyPaused = !this.manuallyPaused;
        if (this.manuallyPaused) this.video.pause?.();
        else this.attemptPlay();
        this.syncUi();
    }

    // Restarts the video from the beginning after a full completion. Rewards
    // are never re-granted: completionNotified already guards that in finish().
    watchAgain() {
        if (!this.completed || !this.video) return;
        this.rewatching = true;
        this.manuallyPaused = false;
        this.blocked = false;
        try {
            this.video.currentTime = 0;
        } catch {
            // Some browsers reject a seek before metadata is ready; play()
            // still starts from wherever the element currently is.
        }
        this.attemptPlay();
    }

    finish() {
        const firstCompletion = !this.completed;
        this.completed = true;
        this.rewatching = false;
        this.blocked = false;
        if (firstCompletion && !this.completionNotified) {
            this.completionNotified = true;
            this.onComplete?.({
                duration: Number(this.video?.duration) || null,
                videoUrl: this.videoUrl,
            });
        }
        this.updateMarker();
        this.syncUi();
    }

    updateMarker() {
        const duration = Number(this.video?.duration);
        const currentTime = Number(this.video?.currentTime) || 0;
        this.progress = this.completed && !this.rewatching
            ? 1
            : Number.isFinite(duration) && duration > 0
                ? THREE.MathUtils.clamp(currentTime / duration, 0, 1)
                : 0;
        if (this.progressRing) {
            const completedSegments = Math.min(
                this.progressSegments,
                Math.ceil(this.progress * this.progressSegments),
            );
            this.progressRing.geometry.setDrawRange(0, completedSegments * 6);
        }
        if (this.approachMarker) {
            this.approachMarker.visible = !this.inside && !this.completed;
            const wave = Math.sin(this.elapsed * 3.5);
            this.approachArrow.position.y = 2 + wave * 0.22;
        }
        // The observation circle stays available forever so a completed video
        // can always be rewatched, rather than disappearing after one visit.
        if (this.markerRoot) this.markerRoot.visible = true;
        const showIncompleteOverlay = !this.completed && this.progress > 0.1 && Boolean(this.video?.paused);
        if (this.completionOverlay) this.completionOverlay.visible = showIncompleteOverlay;
        if (this.completionOverlayLabel) this.completionOverlayLabel.visible = showIncompleteOverlay;
    }

    syncUi() {
        if (!this.ui) return;
        this.ui.dataset.visible = String(this.inside);
        const progress = Math.round(this.progress * 100);
        const offerRewatch = this.completed && !this.rewatching;
        const message = offerRewatch
            ? 'Testing video complete · Step out to resume GPP, or watch again'
            : this.completed
                ? 'Rewatching the testing video'
                : this.blocked
                    ? 'Testing video is ready'
                    : 'GPP process paused · Stay in the circle to keep watching';
        this.ui.querySelector('[data-gpp-video-message]').textContent = message;
        this.ui.querySelector('[data-gpp-video-progress]').textContent = `${progress}%`;
        if (this.playButton) this.playButton.hidden = offerRewatch || !this.blocked;
        if (this.watchAgainButton) this.watchAgainButton.hidden = !offerRewatch;
        if (this.pauseControl) this.pauseControl.dataset.visible = String(this.inside && !offerRewatch);
        if (this.pauseButton) this.pauseButton.textContent = this.manuallyPaused ? 'Resume video' : 'Pause video';
    }

    getDebugState() {
        return {
            inside: this.inside,
            completed: this.completed,
            rewatching: this.rewatching,
            externallyPaused: this.externallyPaused,
            manuallyPaused: this.manuallyPaused,
            blocked: this.blocked,
            playing: Boolean(this.video && !this.video.paused && !this.video.ended),
            currentTime: Number(this.video?.currentTime) || 0,
            duration: Number(this.video?.duration) || null,
            progress: Number(this.progress.toFixed(3)),
            progressArcDegrees: Math.round(this.progress * 360),
            approachMarkerVisible: Boolean(this.approachMarker?.visible),
            layout: this.getLayout(),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        if (this.inside) this.onObservationChange?.(false, {
            source: 'dispose',
            completed: this.completed,
        });
        this.inside = false;
        if (this.document?.body) delete this.document.body.dataset.gppVideoFocus;
        this.video?.pause?.();
        this.video?.removeEventListener?.('ended', this.handleEnded);
        this.video?.removeEventListener?.('timeupdate', this.handleTimeUpdate);
        this.video?.removeEventListener?.('loadedmetadata', this.handleTimeUpdate);
        this.video?.removeAttribute?.('src');
        this.video?.load?.();
        this.pauseButton?.removeEventListener?.('click', this.handlePauseClick);
        this.playButton?.removeEventListener?.('click', this.handlePlayClick);
        this.watchAgainButton?.removeEventListener?.('click', this.handleWatchAgainClick);
        this.pauseControl?.remove();
        this.ui?.remove();
        this.videoTexture?.dispose?.();
        this.markerLabel?.material?.map?.dispose?.();
        this.completionOverlayLabel?.material?.map?.dispose?.();
        disposeObject(this.group);
        this.group?.removeFromParent();
    }
}

export default GPPTestingVideoSystem;
