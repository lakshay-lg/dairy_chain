import * as THREE from 'three';
import {
    DEFAULT_GPP_VIDEO_LAYOUT,
    GPP_VIDEO_LAYOUT_SAVE_URL,
    GPP_VIDEO_LAYOUT_URL,
    normalizeGppVideoLayout,
} from '../../config/gpp-video-layout.js';

const STYLE_ID = 'gpp-testing-video-styles';
const STYLE_TEXT = `
.gpp-testing-video-ui{width:75%;position:fixed;top:calc(env(safe-area-inset-top,0px) + 14px);left:50%;z-index:10000;display:none;align-items:center;gap:13px;max-width:1000vw;padding:19px 34px;border:1px solid rgba(108,246,211,.48);border-radius:10px;color:#edfffa;background:rgba(6,31,34,1);box-shadow:0 10px 30px rgba(0,9,12,.4);transform:translateX(-50%);font:700 12px/1.2 Inter,system-ui,sans-serif;pointer-events:auto}
.gpp-testing-video-ui[data-visible='true']{display:flex}.gpp-testing-video-ui__progress{color:#7fe5ce;white-space:nowrap}.gpp-testing-video-ui button{min-height:34px;padding:0 13px;border:0;border-radius:999px;color:#07332d;background:#76ead5;font:850 12px/1 system-ui,sans-serif;cursor:pointer}
@media(max-width:760px),(pointer:coarse){.gpp-testing-video-ui{top:calc(env(safe-area-inset-top,0px) + 72px)}}
@media(max-width:520px){.gpp-testing-video-ui{font-size:11px}}
@media(max-height:520px) and (orientation:landscape){.gpp-testing-video-ui{top:calc(env(safe-area-inset-top,0px) + 10px)}}
@media(max-height:520px) and (orientation:landscape) and (max-width:740px){.gpp-testing-video-ui{top:72px}}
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
    context.fillStyle = '#9cf5b5';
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
        this.ui.innerHTML = '<span data-gpp-video-message>GPP testing video</span><span class="gpp-testing-video-ui__progress" data-gpp-video-progress>0%</span><button type="button" data-gpp-video-play hidden>Play video</button>';
        this.document.body.appendChild(this.ui);
        this.playButton = this.ui.querySelector('[data-gpp-video-play]');
        this.handlePlayClick = () => this.attemptPlay();
        this.playButton?.addEventListener('click', this.handlePlayClick);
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
        this.onObservationChange?.(inside, {
            source: 'proximity',
            completed: this.completed,
        });
        if (inside && !this.completed) this.attemptPlay();
        if (!inside) {
            this.blocked = false;
            this.video?.pause?.();
        }
        this.updateMarker();
        this.syncUi();
    }

    attemptPlay() {
        if (!this.inside || this.completed || !this.video) return false;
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

    finish() {
        if (this.completed) return;
        this.completed = true;
        this.blocked = false;
        if (!this.completionNotified) {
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
        this.progress = this.completed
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
        if (this.markerRoot) this.markerRoot.visible = !this.completed || this.inside;
    }

    syncUi() {
        if (!this.ui) return;
        this.ui.dataset.visible = String(this.inside);
        const progress = Math.round(this.progress * 100);
        const message = this.completed
            ? 'Testing video complete · Step out to resume GPP'
            : this.blocked
                ? 'Testing video is ready'
                : 'GPP process paused · Stay in the circle to keep watching';
        this.ui.querySelector('[data-gpp-video-message]').textContent = message;
        this.ui.querySelector('[data-gpp-video-progress]').textContent = `${progress}%`;
        if (this.playButton) this.playButton.hidden = !this.blocked;
    }

    getDebugState() {
        return {
            inside: this.inside,
            completed: this.completed,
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
        this.video?.pause?.();
        this.video?.removeEventListener?.('ended', this.handleEnded);
        this.video?.removeEventListener?.('timeupdate', this.handleTimeUpdate);
        this.video?.removeEventListener?.('loadedmetadata', this.handleTimeUpdate);
        this.video?.removeAttribute?.('src');
        this.video?.load?.();
        this.playButton?.removeEventListener?.('click', this.handlePlayClick);
        this.ui?.remove();
        this.videoTexture?.dispose?.();
        this.markerLabel?.material?.map?.dispose?.();
        disposeObject(this.group);
        this.group?.removeFromParent();
    }
}

export default GPPTestingVideoSystem;
