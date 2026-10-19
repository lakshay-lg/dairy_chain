import * as THREE from 'three';
import {
    CSS3DObject,
    CSS3DRenderer,
} from 'three/examples/jsm/renderers/CSS3DRenderer.js';

import { raycastWorldCollider } from '../../core/collision.js';

const DEFAULT_VIDEO_POLICY = Object.freeze({
    maxActive: 1,
    maxDistance: 90,
    lookThreshold: 0.78,
    checkInterval: 0.25,
    unloadDelay: 30,
    audioMaxDistance: 18,
    audioFullVolumeDistance: 4,
    audioMaxVolume: 0.72,
    playbackQuality: 'medium',
    embedWidth: 640,
    embedHeight: 360,
});

const FRONT_FACE_EPSILON = 0.04;
const OVERLAY_OCCLUSION_INTERVAL = 0.08;
const OCCLUDER_REFRESH_INTERVAL = 1;
const OCCLUSION_RAY_MARGIN = 0.06;
const FOREGROUND_OVERLAP_MARGIN = 0.01;
const OCCLUSION_SAMPLES = Object.freeze([
    Object.freeze([0, 0]),
    Object.freeze([-0.36, -0.36]),
    Object.freeze([0.36, -0.36]),
    Object.freeze([-0.36, 0.36]),
    Object.freeze([0.36, 0.36]),
]);

let youtubeApiPromise = null;

function loadYouTubeIframeAPI() {
    if (window.YT?.Player) return Promise.resolve(window.YT);
    if (youtubeApiPromise) return youtubeApiPromise;

    youtubeApiPromise = new Promise((resolve, reject) => {
        let settled = false;
        const timeout = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            youtubeApiPromise = null;
            reject(new Error('Timed out loading the YouTube IFrame API.'));
        }, 15000);
        const finishResolve = () => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeout);
            resolve(window.YT);
        };
        const finishReject = (error) => {
            if (settled) return;
            settled = true;
            window.clearTimeout(timeout);
            youtubeApiPromise = null;
            reject(error);
        };
        const previousReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
            try {
                previousReady?.();
            } finally {
                if (window.YT?.Player) finishResolve();
                else finishReject(new Error(
                    'YouTube IFrame API loaded without YT.Player.',
                ));
            }
        };

        const existing = document.querySelector(
            'script[src="https://www.youtube.com/iframe_api"]',
        );
        if (existing) {
            existing.addEventListener('error', () => {
                finishReject(new Error('Unable to load the YouTube IFrame API.'));
            }, { once: true });
            return;
        }

        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.onerror = () => {
            finishReject(new Error('Unable to load the YouTube IFrame API.'));
        };
        document.head.appendChild(script);
    });
    return youtubeApiPromise;
}

function extractYouTubeVideoId(input) {
    let source = String(input ?? '').trim();
    const iframeSource = source.match(/<iframe[^>]+src=["']([^"']+)["']/i)?.[1];
    if (iframeSource) source = iframeSource;
    if (/^[A-Za-z0-9_-]{11}$/.test(source)) return source;

    try {
        const url = new URL(source, window.location.href);
        const host = url.hostname.replace(/^www\./, '');
        if (host === 'youtu.be') return url.pathname.split('/').filter(Boolean)[0] ?? null;
        if (!host.endsWith('youtube.com') && !host.endsWith('youtube-nocookie.com')) {
            return null;
        }
        if (url.pathname === '/watch') return url.searchParams.get('v');
        const parts = url.pathname.split('/').filter(Boolean);
        if (['embed', 'shorts', 'live'].includes(parts[0])) return parts[1] ?? null;
    } catch (_) {
        return null;
    }
    return null;
}

function resolveVideoPolicy(settings = {}) {
    const audioMaxDistance = Math.max(1,
        settings.billboardAudioMaxDistance ?? settings.audioMaxDistance ??
        DEFAULT_VIDEO_POLICY.audioMaxDistance,
    );
    return {
        maxActive: Math.max(0, Math.floor(
            settings.billboardVideoMaxActive ?? settings.maxActive ??
            DEFAULT_VIDEO_POLICY.maxActive,
        )),
        maxDistance: Math.max(0,
            settings.billboardVideoMaxDistance ?? settings.maxDistance ??
            DEFAULT_VIDEO_POLICY.maxDistance,
        ),
        lookThreshold: THREE.MathUtils.clamp(
            settings.billboardVideoLookThreshold ?? settings.lookThreshold ??
            DEFAULT_VIDEO_POLICY.lookThreshold,
            -1,
            1,
        ),
        checkInterval: Math.max(0.1,
            settings.billboardVideoCheckInterval ?? settings.checkInterval ??
            DEFAULT_VIDEO_POLICY.checkInterval,
        ),
        unloadDelay: Math.max(5,
            settings.billboardVideoUnloadDelay ?? settings.unloadDelay ??
            DEFAULT_VIDEO_POLICY.unloadDelay,
        ),
        audioMaxDistance,
        audioFullVolumeDistance: THREE.MathUtils.clamp(
            settings.billboardAudioFullVolumeDistance ??
            settings.audioFullVolumeDistance ??
            DEFAULT_VIDEO_POLICY.audioFullVolumeDistance,
            0,
            audioMaxDistance,
        ),
        audioMaxVolume: THREE.MathUtils.clamp(
            settings.billboardAudioMaxVolume ?? settings.audioMaxVolume ??
            DEFAULT_VIDEO_POLICY.audioMaxVolume,
            0,
            1,
        ),
        playbackQuality:
            settings.billboardVideoQuality ?? settings.playbackQuality ??
            DEFAULT_VIDEO_POLICY.playbackQuality,
        embedWidth: Math.max(356, Math.round(
            settings.billboardVideoEmbedWidth ?? settings.embedWidth ??
            DEFAULT_VIDEO_POLICY.embedWidth,
        )),
        embedHeight: Math.max(200, Math.round(
            settings.billboardVideoEmbedHeight ?? settings.embedHeight ??
            DEFAULT_VIDEO_POLICY.embedHeight,
        )),
    };
}

function inferYouTubeDimensions(url, width, height) {
    const resolvedWidth = Number(width);
    const resolvedHeight = Number(height);
    if (resolvedWidth > 0 && resolvedHeight > 0) {
        return { width: resolvedWidth, height: resolvedHeight };
    }
    return /(?:youtube\.com\/shorts\/|youtu\.be\/shorts\/)/i.test(String(url))
        ? { width: 720, height: 1280 }
        : { width: 1280, height: 720 };
}

function fitVideoEmbedSize(sourceWidth, sourceHeight, policy) {
    const aspect = Math.max(0.01, sourceWidth / Math.max(1, sourceHeight));
    const longEdge = Math.max(policy.embedWidth, policy.embedHeight);
    if (aspect >= 1) {
        return {
            width: longEdge,
            height: Math.max(200, Math.round(longEdge / aspect)),
        };
    }
    return {
        width: Math.max(200, Math.round(longEdge * aspect)),
        height: longEdge,
    };
}

/**
 * The three factory placements are local to their authored yard markers.
 * A PlaneGeometry faces local +Z, which is also the exterior gate-facing
 * direction in all three facility asset contracts.
 */
export const BILLBOARD_DEFINITIONS = Object.freeze([
    Object.freeze({
        id: 'coldStorage',
        label: 'Cold Storage',
        anchorName: 'COLD_STATIC_SITE_01_COLD_MAT_ConcreteYard',
        position: Object.freeze([0, 0.12, 23.5]),
        rotationY: 0,
        accent: '#40c4ff',
    }),
    Object.freeze({
        id: 'mcc',
        label: 'MCC',
        anchorName: 'MCC_STATIC_SITE_05_MCC_MAT_WashableYard',
        position: Object.freeze([-6.5, 0.11, 16.5]),
        rotationY: 0,
        accent: '#ffca28',
    }),
    Object.freeze({
        id: 'mpp',
        label: 'MPP',
        anchorName: 'MPP_STATIC_SITE_05_MPP_MAT_YardConcrete',
        position: Object.freeze([3, 0.11, 31.5]),
        rotationY: 0,
        accent: '#8bd450',
    }),
    Object.freeze({
        id: 'city',
        label: 'City',
        position: Object.freeze([-121, 0, -261.6]),
        rotationY: THREE.MathUtils.degToRad(-55),
        accent: '#ff6f91',
    }),
    // Additional main-map placements. World-space (no authored anchor node
    // needed), with an explicit rotationY — freely repositioned/re-aimed
    // afterwards from the debug panel's Billboards › Position & Rotation
    // editor or the 3D Edit Items gizmo, both of which write straight to
    // position/rotationY with nothing computed on top to override them.
    Object.freeze({
        id: 'centralJunction',
        label: 'Central Junction',
        positionSpace: 'world',
        position: Object.freeze([-42.3, 0, -10.3]),
        rotationY: THREE.MathUtils.degToRad(141),
        accent: '#b388ff',
    }),
    Object.freeze({
        id: 'industrialRoad',
        label: 'Industrial Road',
        positionSpace: 'world',
        position: Object.freeze([-182.05, 0, -206.3]),
        rotationY: THREE.MathUtils.degToRad(-22),
        accent: '#ffa726',
    }),
    Object.freeze({
        id: 'farmGateway',
        label: 'Farm Gateway',
        positionSpace: 'world',
        position: Object.freeze([135.2, 0, -242.65]),
        rotationY: THREE.MathUtils.degToRad(-48),
        accent: '#66bb6a',
    }),
]);

// The ghee map embeds its GPP and MCC directly rather than streaming the
// modular facility exteriors. These are authored world placements with an
// explicit rotationY — no computed look-target, so moving one (via the debug
// panel or the 3D editor) never gets its rotation silently overridden.
const GHEE_MCC_BILLBOARD_DEFINITION = Object.freeze({
    id: 'mcc',
    label: 'Milk Collection Centre',
    positionSpace: 'world',
    position: Object.freeze([-9.5, 0, -107.3]),
    rotationY: THREE.MathUtils.degToRad(53),
    accent: '#55e7ce',
});

const GHEE_GPP_BILLBOARD_DEFINITION = Object.freeze({
    id: 'gpp',
    label: 'Ghee Processing Plant',
    positionSpace: 'world',
    position: Object.freeze([-49.5, 0, -63.4]),
    rotationY: THREE.MathUtils.degToRad(141),
    accent: '#8bd450',
});

const GHEE_ENTRANCE_BILLBOARD_DEFINITION = Object.freeze({
    id: 'gheeEntrance',
    label: 'Ghee Entrance',
    positionSpace: 'world',
    position: Object.freeze([-90, 0, -84]),
    rotationY: THREE.MathUtils.degToRad(27),
    accent: '#ffca28',
});

const GHEE_WAREHOUSE_ENTRANCE_BILLBOARD_DEFINITION = Object.freeze({
    id: 'gheeWarehouseEntrance',
    label: 'Ghee WAREHOUSE Entrance',
    positionSpace: 'world',
    position: Object.freeze([-110.15, 0, -67.15]),
    rotationY: THREE.MathUtils.degToRad(168),
    accent: '#ffca28',
});

const GHEE_OVERLOOK_BILLBOARD_DEFINITION = Object.freeze({
    id: 'gheeOverlook',
    label: 'Ghee Overlook',
    positionSpace: 'world',
    position: Object.freeze([-129.3, 0, -80]),
    rotationY: THREE.MathUtils.degToRad(89),
    accent: '#40c4ff',
});

export const GHEE_BILLBOARD_DEFINITIONS = Object.freeze([
    GHEE_MCC_BILLBOARD_DEFINITION,
    GHEE_GPP_BILLBOARD_DEFINITION,
    GHEE_ENTRANCE_BILLBOARD_DEFINITION,
    GHEE_WAREHOUSE_ENTRANCE_BILLBOARD_DEFINITION,
    GHEE_OVERLOOK_BILLBOARD_DEFINITION,
]);

// Feeds the debug-panel Billboards folder, which needs one entry per
// billboard across both maps (not just the main map + the ghee gpp board) so
// every billboard — old and new — gets media, audio and transform controls.
export const ALL_BILLBOARD_DEFINITIONS = Object.freeze([
    ...BILLBOARD_DEFINITIONS,
    ...GHEE_BILLBOARD_DEFINITIONS,
]);

function markRuntimeObject(object) {
    object.userData.sceneEditorOwned = true;
    object.userData.ignoreEditorSelection = true;
    object.userData.ignoreCollision = true;
}

function isDescendantOf(object, ancestor) {
    for (let current = object; current; current = current.parent) {
        if (current === ancestor) return true;
    }
    return false;
}

function isWorldVisible(object) {
    for (let current = object; current; current = current.parent) {
        if (!current.visible) return false;
    }
    return true;
}

function materialCanOcclude(material) {
    const materials = Array.isArray(material) ? material : [material];
    return materials.some((candidate) => Boolean(
        candidate &&
        candidate.visible !== false &&
        candidate.colorWrite !== false &&
        (!candidate.transparent || (candidate.opacity ?? 1) > 0.12)
    ));
}

function canRaycastForOverlayOcclusion(object) {
    return Boolean(
        object?.isMesh &&
        !object.isInstancedMesh &&
        materialCanOcclude(object.material)
    );
}

/**
 * Resolve one overlay occlusion sample: is anything solid between `origin` and
 * a point `distance` along `direction`?
 *
 * The indexed world collider only tests triangles in the uniform-grid cells the
 * short camera-to-panel segment actually touches, so the cost is independent of
 * world size. Scanning `meshes` with a raycaster instead is O(scene): three.js
 * has no BVH, and map-sized meshes such as the terrain fail the cheap bounds
 * rejection and fall through to a full triangle loop on every ray. That path is
 * kept only for isolated consumers that never build a collider, mirroring the
 * follow camera's obstruction probe.
 */
export function isOcclusionRayBlocked({
    collider = null,
    meshes = [],
    raycaster = null,
    origin,
    direction,
    distance,
    acceptHit = null,
}) {
    if (!(distance > 0)) return false;

    if (collider) {
        return raycastWorldCollider(collider, origin, direction, distance) != null;
    }

    if (!raycaster || !meshes.length) return false;
    raycaster.near = 0.02;
    raycaster.far = distance;
    raycaster.set(origin, direction);
    const hits = raycaster.intersectObjects(meshes, false);
    return acceptHit ? hits.some((hit) => acceptHit(hit)) : hits.length > 0;
}

function resetProjectedBounds(bounds) {
    bounds.minX = Infinity;
    bounds.maxX = -Infinity;
    bounds.minY = Infinity;
    bounds.maxY = -Infinity;
    bounds.count = 0;
}

function projectedBoundsOverlap(a, b, margin = 0) {
    return Boolean(
        a.count > 0 &&
        b.count > 0 &&
        a.maxX >= b.minX + margin &&
        a.minX <= b.maxX - margin &&
        a.maxY >= b.minY + margin &&
        a.minY <= b.maxY - margin
    );
}

function fitPhysicalPanel(width, height, {
    targetArea = 36,
    maxWidth = 12,
    maxHeight = 7,
} = {}) {
    const aspect = Math.max(0.01, Number(width) / Math.max(1, Number(height)));
    let panelHeight = Math.sqrt(targetArea / aspect);
    let panelWidth = panelHeight * aspect;
    const scale = Math.min(1, maxWidth / panelWidth, maxHeight / panelHeight);
    panelWidth *= scale;
    panelHeight *= scale;
    return {
        aspect,
        width: panelWidth,
        height: panelHeight,
    };
}

function configureColorTexture(texture, anisotropy = 1, mipmaps = true) {
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.ClampToEdgeWrapping;
    texture.wrapT = THREE.ClampToEdgeWrapping;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = mipmaps
        ? THREE.LinearMipmapLinearFilter
        : THREE.LinearFilter;
    texture.generateMipmaps = mipmaps;
    texture.anisotropy = Math.max(1, anisotropy);
    texture.needsUpdate = true;
    return texture;
}


function createVideoStandbyTexture({
    label,
    accent,
    maxTextureSize,
    sourceWidth = 1280,
    sourceHeight = 720,
}) {
    const uploadScale = Math.min(
        1,
        maxTextureSize / sourceWidth,
        maxTextureSize / sourceHeight,
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(sourceWidth * uploadScale));
    canvas.height = Math.max(1, Math.round(sourceHeight * uploadScale));
    const context = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    const shortest = Math.min(width, height);

    const gradient = context.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#07131d');
    gradient.addColorStop(1, '#193247');
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);

    context.strokeStyle = accent;
    context.lineWidth = Math.max(4, height * 0.012);
    context.strokeRect(width * 0.035, height * 0.06, width * 0.93, height * 0.88);

    context.fillStyle = accent;
    context.beginPath();
    context.moveTo(width * 0.46, height * 0.34);
    context.lineTo(width * 0.46, height * 0.66);
    context.lineTo(width * 0.67, height * 0.5);
    context.closePath();
    context.fill();

    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#ffffff';
    context.font = `800 ${Math.max(22, shortest * 0.085)}px system-ui, sans-serif`;
    context.fillText(`${label.toUpperCase()} VIDEO`, width * 0.5, height * 0.18);
    context.fillStyle = 'rgba(255,255,255,0.78)';
    context.font = `600 ${Math.max(16, shortest * 0.045)}px system-ui, sans-serif`;
    context.fillText('LOOK AT THE BILLBOARD TO PLAY', width * 0.5, height * 0.82);

    return {
        texture: configureColorTexture(new THREE.CanvasTexture(canvas), 1, true),
        sourceWidth,
        sourceHeight,
        uploadWidth: canvas.width,
        uploadHeight: canvas.height,
    };
}

function textureFromImage(image, maxTextureSize, anisotropy) {
    const width = image.naturalWidth || image.width || 1;
    const height = image.naturalHeight || image.height || 1;
    const uploadScale = Math.min(
        1,
        maxTextureSize / width,
        maxTextureSize / height,
    );

    if (uploadScale >= 1) {
        return {
            texture: configureColorTexture(
                new THREE.Texture(image),
                anisotropy,
                true,
            ),
            width,
            height,
            uploadWidth: width,
            uploadHeight: height,
        };
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * uploadScale));
    canvas.height = Math.max(1, Math.round(height * uploadScale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return {
        texture: configureColorTexture(
            new THREE.CanvasTexture(canvas),
            anisotropy,
            true,
        ),
        width,
        height,
        uploadWidth: canvas.width,
        uploadHeight: canvas.height,
    };
}

class DynamicAdvertisingBillboard {
    constructor({
        definition,
        geometries,
        maxTextureSize,
        anisotropy,
        videoPolicy,
        ensureOverlay,
        onGeometryChange,
        onChange,
    }) {
        this.definition = definition;
        this.maxTextureSize = maxTextureSize;
        this.anisotropy = anisotropy;
        this.onChange = onChange;
        this.onGeometryChange = onGeometryChange;
        this.ensureOverlay = ensureOverlay;
        this.videoPolicy = resolveVideoPolicy(videoPolicy);
        this.mediaGeneration = 0;
        this.mediaTexture = null;
        this.mediaElement = null;
        this.videoPlayPending = false;
        this.resumeVideoWhenVisible = false;
        this.desiredVideoPlayback = false;
        this.youtubeVideoId = null;
        this.youtubeSource = null;
        this.youtubePlayer = null;
        this.youtubePlayerReady = false;
        this.youtubePlayerPromise = null;
        this.youtubeLoadToken = 0;
        this.youtubeLoadFailed = false;
        this.youtubeElement = null;
        this.youtubeObject = null;
        this.youtubeInactiveSince = null;
        this.audioUnlocked = false;
        this.audioTargetVolume = 0;
        // Multi-video playlist support: play each URL in order, freeze on its
        // last frame for playlistHoldMs once it ends, then advance to the
        // next one, wrapping back to the start after the last. A playlist of
        // 0-1 URLs behaves exactly like the original single-video/loop path.
        this.playlist = [];
        this.playlistIndex = 0;
        this.playlistHoldMs = 3000;
        this.playlistItemEnded = false;
        this.playlistHoldTimer = null;
        this.worldPosition = new THREE.Vector3();
        this.worldNormal = new THREE.Vector3();
        this.toPanel = new THREE.Vector3();
        this.cameraDirection = new THREE.Vector3();
        this.occlusionOrigin = new THREE.Vector3();
        this.occlusionTarget = new THREE.Vector3();
        this.occlusionDirection = new THREE.Vector3();
        this.foregroundBounds = new THREE.Box3();
        this.foregroundSphere = new THREE.Sphere();
        this.projectionPoint = new THREE.Vector3();
        this.cameraSpacePoint = new THREE.Vector3();
        this.panelProjectedBounds = {};
        this.actorProjectedBounds = {};
        this.overlayFrontFacing = false;
        this.overlayInFrustum = false;
        this.overlayActorOccluded = false;
        this.overlayEnvironmentOccluded = false;
        this.overlayOccluded = false;
        this.overlayVisible = false;
        this.hasPanelLayout = false;
        this.state = {
            id: definition.id,
            label: definition.label,
            visible: true,
            kind: 'blank',
            source: null,
            sourceWidth: 1,
            sourceHeight: 1,
            uploadWidth: 1,
            uploadHeight: 1,
            aspect: 1,
            panelWidth: 1,
            panelHeight: 1,
            videoPlaying: false,
            playbackStatus: 'blank',
            viewActivated: false,
            audioAudible: false,
            audioVolume: 0,
            playlistLength: 0,
            playlistIndex: 0,
        };

        this.group = new THREE.Group();
        this.group.name = `AD_BILLBOARD_${definition.id.toUpperCase()}`;
        this.group.position.fromArray(definition.position);
        this.group.rotation.y = definition.rotationY;
        // Deliberately NOT markRuntimeObject()'d, unlike this.youtubeObject
        // below: the scene editor's Edit Items mode needs to raycast-select
        // and drag this whole group as a normal object — see
        // billboardForObject()/handleItemPointerUp() in
        // editor/scene-editor.js, and recordAttachedTransform() there, which
        // persists edited billboard transforms the same way it does for any
        // other plain scene object. Collision still comes only from the
        // specific structural meshes flagged further down, unaffected by this.
        this.group.userData.isAdvertisingBillboard = true;
        this.group.userData.billboardId = definition.id;
        this.group.userData.billboardLabel = definition.label;

        this.panelGroup = new THREE.Group();
        this.panelGroup.name = `${this.group.name}_PANEL`;
        this.group.add(this.panelGroup);

        this.frameMaterial = new THREE.MeshStandardMaterial({
            color: 0x263746,
            roughness: 0.72,
            metalness: 0.28,
        });
        this.backMaterial = new THREE.MeshStandardMaterial({
            color: 0x111a22,
            roughness: 0.82,
            metalness: 0.18,
        });
        this.mediaMaterial = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            toneMapped: false,
            side: THREE.FrontSide,
        });
        this.mediaMaterial.userData.disableCelShading = true;

        this.backing = new THREE.Mesh(geometries.box, this.backMaterial);
        this.screen = new THREE.Mesh(geometries.plane, this.mediaMaterial);
        this.screen.name = `${this.group.name}_MEDIA`;
        this.screen.renderOrder = 2;
        this.screen.castShadow = false;
        this.screen.receiveShadow = false;
        this.panelGroup.add(this.backing, this.screen);

        this.frame = Array.from({ length: 4 }, (_, index) => {
            const member = new THREE.Mesh(geometries.box, this.frameMaterial);
            member.name = `${this.group.name}_FRAME_${index}`;
            this.panelGroup.add(member);
            return member;
        });
        this.posts = Array.from({ length: 2 }, (_, index) => {
            const post = new THREE.Mesh(geometries.box, this.frameMaterial);
            post.name = `${this.group.name}_POST_${index}`;
            this.group.add(post);
            return post;
        });
        this.feet = Array.from({ length: 2 }, (_, index) => {
            const foot = new THREE.Mesh(geometries.box, this.backMaterial);
            foot.name = `${this.group.name}_FOOT_${index}`;
            this.group.add(foot);
            return foot;
        });

        this.group.traverse((object) => {
            // Collision-only default (this group is not editor-owned/hidden
            // — see above); the structural meshes below opt back in to real
            // collision, same as before this was split out of markRuntimeObject().
            object.userData.ignoreCollision = true;
            if (!object.isMesh || object === this.screen) return;
            object.castShadow = true;
            object.receiveShadow = true;
        });
        this.collisionMeshes = [this.backing, ...this.posts, ...this.feet];
        for (const object of this.collisionMeshes) {
            object.userData.ignoreCollision = false;
            object.userData.collisionRole = 'billboard-structure';
        }
    }

    syncYouTubeObjectVisibility() {
        this.overlayVisible = Boolean(
            this.youtubeObject &&
            this.desiredVideoPlayback &&
            this.state.visible &&
            this.overlayFrontFacing &&
            this.overlayInFrustum &&
            !this.overlayOccluded
        );
        if (this.youtubeObject) this.youtubeObject.visible = this.overlayVisible;
        return this.overlayVisible;
    }

    isOverlayOccluded(camera, raycaster, occlusionMeshes, collider = null) {
        if (!collider && !occlusionMeshes.length) return false;
        camera.getWorldPosition(this.occlusionOrigin);
        this.screen.updateWorldMatrix(true, false);

        for (const [sampleX, sampleY] of OCCLUSION_SAMPLES) {
            this.occlusionTarget.set(sampleX, sampleY, 0);
            this.screen.localToWorld(this.occlusionTarget);
            this.occlusionDirection.subVectors(
                this.occlusionTarget,
                this.occlusionOrigin,
            );
            const panelDistance = this.occlusionDirection.length();
            if (panelDistance <= OCCLUSION_RAY_MARGIN) continue;

            // Stopping short of the panel keeps the billboard's own screen and
            // frame out of the result, which the collider path cannot filter by
            // object identity.
            if (isOcclusionRayBlocked({
                collider,
                meshes: occlusionMeshes,
                raycaster,
                origin: this.occlusionOrigin,
                direction: this.occlusionDirection.multiplyScalar(1 / panelDistance),
                distance: panelDistance - OCCLUSION_RAY_MARGIN,
                acceptHit: (hit) => (
                    isWorldVisible(hit.object) &&
                    !isDescendantOf(hit.object, this.group)
                ),
            })) return true;
        }
        return false;
    }

    includeProjectedPoint(bounds, point, camera) {
        this.cameraSpacePoint.copy(point).applyMatrix4(camera.matrixWorldInverse);
        if (this.cameraSpacePoint.z >= -camera.near) return false;

        point.project(camera);
        if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
        bounds.minX = Math.min(bounds.minX, point.x);
        bounds.maxX = Math.max(bounds.maxX, point.x);
        bounds.minY = Math.min(bounds.minY, point.y);
        bounds.maxY = Math.max(bounds.maxY, point.y);
        bounds.count += 1;
        return true;
    }

    isForegroundActorOverlapping(camera, foregroundActors) {
        if (!foregroundActors.length) return false;

        resetProjectedBounds(this.panelProjectedBounds);
        for (let corner = 0; corner < 4; corner += 1) {
            this.projectionPoint.set(
                corner & 1 ? 0.5 : -0.5,
                corner & 2 ? 0.5 : -0.5,
                0,
            );
            this.screen.localToWorld(this.projectionPoint);
            this.includeProjectedPoint(
                this.panelProjectedBounds,
                this.projectionPoint,
                camera,
            );
        }
        if (!this.panelProjectedBounds.count) return false;

        camera.getWorldPosition(this.occlusionOrigin);
        this.screen.getWorldPosition(this.occlusionTarget);
        const panelDistance = this.occlusionOrigin.distanceTo(
            this.occlusionTarget,
        );

        for (const actor of foregroundActors) {
            if (
                !actor ||
                !isWorldVisible(actor) ||
                isDescendantOf(actor, this.group)
            ) continue;

            this.foregroundBounds.setFromObject(actor);
            if (this.foregroundBounds.isEmpty()) continue;
            this.foregroundBounds.getBoundingSphere(this.foregroundSphere);
            const actorNearDistance = this.occlusionOrigin.distanceTo(
                this.foregroundSphere.center,
            ) - this.foregroundSphere.radius;
            if (actorNearDistance >= panelDistance - OCCLUSION_RAY_MARGIN) {
                continue;
            }

            resetProjectedBounds(this.actorProjectedBounds);
            const { min, max } = this.foregroundBounds;
            for (let corner = 0; corner < 8; corner += 1) {
                this.projectionPoint.set(
                    corner & 1 ? max.x : min.x,
                    corner & 2 ? max.y : min.y,
                    corner & 4 ? max.z : min.z,
                );
                this.includeProjectedPoint(
                    this.actorProjectedBounds,
                    this.projectionPoint,
                    camera,
                );
            }
            if (projectedBoundsOverlap(
                this.panelProjectedBounds,
                this.actorProjectedBounds,
                FOREGROUND_OVERLAP_MARGIN,
            )) return true;
        }
        return false;
    }

    updateOverlayVisibility(
        camera,
        frustum,
        raycaster,
        occlusionMeshes,
        foregroundActors,
        { checkOcclusion = true, collider = null } = {},
    ) {
        if (!this.youtubeObject || this.state.kind !== 'youtube') {
            this.overlayFrontFacing = false;
            this.overlayInFrustum = false;
            this.overlayActorOccluded = false;
            this.overlayEnvironmentOccluded = false;
            this.overlayOccluded = false;
            return this.syncYouTubeObjectVisibility();
        }

        this.screen.updateWorldMatrix(true, false);
        this.screen.getWorldPosition(this.worldPosition);
        camera.getWorldPosition(this.toPanel);
        this.toPanel.subVectors(this.toPanel, this.worldPosition).normalize();
        this.worldNormal.set(0, 0, 1).transformDirection(
            this.screen.matrixWorld,
        );
        this.overlayFrontFacing = this.worldNormal.dot(this.toPanel) >
            FRONT_FACE_EPSILON;
        this.overlayInFrustum = frustum.intersectsObject(this.screen);

        if (
            this.desiredVideoPlayback &&
            this.overlayFrontFacing &&
            this.overlayInFrustum
        ) {
            // Actor bounds are inexpensive and checked every rendered frame so
            // a jump cannot spend several frames behind the CSS video layer.
            this.overlayActorOccluded = this.isForegroundActorOverlapping(
                camera,
                foregroundActors,
            );
            if (checkOcclusion) {
                this.overlayEnvironmentOccluded = this.isOverlayOccluded(
                    camera,
                    raycaster,
                    occlusionMeshes,
                    collider,
                );
            }
            this.overlayOccluded = this.overlayActorOccluded ||
                this.overlayEnvironmentOccluded;
        } else {
            this.overlayActorOccluded = false;
            this.overlayEnvironmentOccluded = false;
            this.overlayOccluded = false;
        }

        return this.syncYouTubeObjectVisibility();
    }

    notify() {
        this.onChange?.(this.definition.id, this.getState());
    }

    destroyYouTubeSurface({ preserveConfig = false } = {}) {
        this.youtubeLoadToken += 1;
        try {
            this.youtubePlayer?.destroy?.();
        } catch (_) {
            // A partially initialized cross-origin player may already be gone.
        }
        this.youtubeObject?.removeFromParent();
        this.youtubeElement?.remove();
        this.youtubePlayer = null;
        this.youtubePlayerReady = false;
        this.youtubePlayerPromise = null;
        this.youtubeElement = null;
        this.youtubeObject = null;
        this.youtubeLoadFailed = false;
        this.overlayFrontFacing = false;
        this.overlayInFrustum = false;
        this.overlayActorOccluded = false;
        this.overlayEnvironmentOccluded = false;
        this.overlayOccluded = false;
        this.overlayVisible = false;
        if (!preserveConfig) {
            this.youtubeVideoId = null;
            this.youtubeSource = null;
        }
    }

    releaseMedia() {
        this.audioTargetVolume = 0;
        this.applyAudioOutput(false);
        this.destroyYouTubeSurface();
        this.mediaTexture?.dispose();
        this.mediaTexture = null;
        if (this.mediaElement?.pause) {
            this.mediaElement.pause();
            this.mediaElement.removeAttribute('src');
            this.mediaElement.load();
        }
        this.mediaElement = null;
        this.videoPlayPending = false;
        this.resumeVideoWhenVisible = false;
        this.desiredVideoPlayback = false;
        this.youtubeInactiveSince = null;
        this.playlistItemEnded = false;
        this.mediaMaterial.map = null;
        this.mediaMaterial.needsUpdate = true;
    }

    applyMedia({
        texture,
        element = null,
        kind,
        source,
        width,
        height,
        uploadWidth = width,
        uploadHeight = height,
        videoPlaying = false,
        resumeVideoWhenVisible = false,
        // A billboard with no media configured tints its screen a neutral
        // color instead of showing a texture; real media always resets this
        // to white so the texture's own colors aren't multiplied/tinted.
        color = 0xffffff,
    }) {
        this.releaseMedia();
        this.mediaTexture = texture;
        this.mediaElement = element;
        this.resumeVideoWhenVisible = resumeVideoWhenVisible;
        this.mediaMaterial.map = texture;
        this.mediaMaterial.color.set(color);
        this.mediaMaterial.needsUpdate = true;
        this.resizeToMedia(width, height);
        Object.assign(this.state, {
            kind,
            source,
            sourceWidth: width,
            sourceHeight: height,
            uploadWidth,
            uploadHeight,
            videoPlaying,
            playbackStatus: ['video', 'youtube'].includes(kind) ? 'standby' : (kind === 'blank' ? 'blank' : 'image'),
            viewActivated: false,
            audioAudible: false,
            audioVolume: 0,
        });
        this.notify();
    }

    resizeToMedia(width, height) {
        const previousWidth = this.state.panelWidth;
        const previousHeight = this.state.panelHeight;
        const panel = fitPhysicalPanel(width, height);
        const border = THREE.MathUtils.clamp(
            Math.min(panel.width, panel.height) * 0.045,
            0.12,
            0.28,
        );
        const clearance = 2.15;
        const panelDepth = 0.18;
        const panelCenterY = clearance + panel.height * 0.5;
        const postHeight = clearance + Math.min(0.7, panel.height * 0.16);
        const dualPosts = panel.width >= 3.2;
        const postOffset = dualPosts ? panel.width * 0.32 : 0;

        this.panelGroup.position.y = panelCenterY;
        this.backing.scale.set(
            panel.width + border * 2,
            panel.height + border * 2,
            panelDepth,
        );
        this.screen.position.z = panelDepth * 0.5 + 0.012;
        this.screen.scale.set(panel.width, panel.height, 1);

        const [top, bottom, left, right] = this.frame;
        top.position.set(0, panel.height * 0.5 + border * 0.5, panelDepth * 0.58);
        bottom.position.set(0, -panel.height * 0.5 - border * 0.5, panelDepth * 0.58);
        top.scale.set(panel.width + border * 2, border, panelDepth * 1.2);
        bottom.scale.copy(top.scale);
        left.position.set(-panel.width * 0.5 - border * 0.5, 0, panelDepth * 0.58);
        right.position.set(panel.width * 0.5 + border * 0.5, 0, panelDepth * 0.58);
        left.scale.set(border, panel.height, panelDepth * 1.2);
        right.scale.copy(left.scale);

        this.posts[0].visible = true;
        this.posts[1].visible = dualPosts;
        this.posts[0].position.set(dualPosts ? -postOffset : 0, postHeight * 0.5, -0.08);
        this.posts[1].position.set(postOffset, postHeight * 0.5, -0.08);
        for (const post of this.posts) post.scale.set(0.22, postHeight, 0.22);

        this.feet[0].visible = true;
        this.feet[1].visible = dualPosts;
        this.feet[0].position.set(dualPosts ? -postOffset : 0, 0.1, -0.08);
        this.feet[1].position.set(postOffset, 0.1, -0.08);
        for (const foot of this.feet) foot.scale.set(0.62, 0.2, 0.62);

        Object.assign(this.state, {
            aspect: panel.aspect,
            panelWidth: panel.width,
            panelHeight: panel.height,
        });
        const layoutChanged = Math.abs(previousWidth - panel.width) > 1e-4 ||
            Math.abs(previousHeight - panel.height) > 1e-4;
        if (this.hasPanelLayout && layoutChanged) this.onGeometryChange?.();
        this.hasPanelLayout = true;
        this.syncYouTubeSurfaceSize();
    }

    syncYouTubeSurfaceSize() {
        if (!this.youtubeObject || !this.youtubeElement) return;
        const { width, height } = this.getVideoEmbedSize();
        this.youtubeElement.style.width = `${width}px`;
        this.youtubeElement.style.height = `${height}px`;
        this.youtubeObject.position.copy(this.screen.position);
        this.youtubeObject.scale.set(
            this.state.panelWidth / width,
            this.state.panelHeight / height,
            1,
        );
        if (this.youtubePlayerReady) this.youtubePlayer?.setSize?.(width, height);
    }

    getVideoEmbedSize() {
        return fitVideoEmbedSize(
            this.state.sourceWidth,
            this.state.sourceHeight,
            this.videoPolicy,
        );
    }

    setVisible(visible) {
        const next = Boolean(visible);
        const changed = this.state.visible !== next;
        this.state.visible = next;
        this.group.visible = this.state.visible;
        for (const object of this.collisionMeshes) {
            object.userData.ignoreCollision = !next;
        }
        if (!this.state.visible) this.setPlaybackActive(false);
        if (changed && this.hasPanelLayout) this.onGeometryChange?.();
        this.notify();
        return this.getState();
    }

    setTextureSizeCap(maxTextureSize) {
        const resolved = Math.max(256, Number(maxTextureSize) || 2048);
        if (resolved === this.maxTextureSize) return this.getState();
        this.maxTextureSize = resolved;
        return this.getState();
    }

    setVideoPolicy(settings = {}) {
        this.videoPolicy = resolveVideoPolicy(settings);
        if (this.state.kind === 'youtube') {
            const embed = this.getVideoEmbedSize();
            this.state.uploadWidth = embed.width;
            this.state.uploadHeight = embed.height;
            this.syncYouTubeSurfaceSize();
            if (this.youtubePlayerReady) {
                this.youtubePlayer?.setPlaybackQuality?.(
                    this.videoPolicy.playbackQuality,
                );
            }
        }
        if (this.videoPolicy.maxActive <= 0) this.setPlaybackActive(false);
        this.notify();
        return this.getState();
    }

    getPlaybackCandidate(camera, frustum, listenerPosition = null) {
        if (
            !this.resumeVideoWhenVisible ||
            !this.state.visible ||
            !this.group.visible ||
            !['video', 'youtube'].includes(this.state.kind) ||
            this.videoPolicy.maxActive <= 0 ||
            document.hidden
        ) return null;

        const audioDistance = this.getAudioDistance(listenerPosition);
        const proximityActivated = audioDistance <=
            this.videoPolicy.audioMaxDistance;
        this.screen.getWorldPosition(this.worldPosition);
        camera.getWorldPosition(this.toPanel);
        this.toPanel.subVectors(this.worldPosition, this.toPanel);
        const distance = this.toPanel.length();
        if (
            distance <= 0.01 ||
            (!proximityActivated && distance > this.videoPolicy.maxDistance)
        ) return null;

        this.screen.updateWorldMatrix(true, false);
        // CSS3D video has no WebGL depth or material-side test. Always require
        // the real screen plane to be in view and facing the camera, even when
        // proximity audio would otherwise activate playback from behind.
        if (!frustum.intersectsObject(this.screen)) return null;

        this.toPanel.multiplyScalar(1 / distance);
        camera.getWorldDirection(this.cameraDirection);
        const lookDot = this.cameraDirection.dot(this.toPanel);
        if (!proximityActivated && lookDot < this.videoPolicy.lookThreshold) return null;

        this.worldNormal.set(0, 0, 1).transformDirection(
            this.screen.matrixWorld,
        );
        const facingDot = this.worldNormal.dot(
            this.cameraDirection.copy(this.toPanel).multiplyScalar(-1),
        );
        if (facingDot <= FRONT_FACE_EPSILON) return null;

        return {
            billboard: this,
            distance,
            audioDistance,
            score: proximityActivated
                ? 100 - audioDistance / this.videoPolicy.audioMaxDistance
                : lookDot * 2.5 + facingDot - distance / this.videoPolicy.maxDistance,
        };
    }

    getAudioDistance(listenerPosition) {
        if (!listenerPosition) return Infinity;
        this.group.getWorldPosition(this.worldPosition);
        return Math.hypot(
            this.worldPosition.x - listenerPosition.x,
            this.worldPosition.z - listenerPosition.z,
        );
    }

    setAudioUnlocked(unlocked) {
        this.audioUnlocked = Boolean(unlocked);
        this.applyAudioOutput();
    }

    setProximityAudio(distance) {
        const { audioMaxDistance, audioFullVolumeDistance, audioMaxVolume } =
            this.videoPolicy;
        let volume = 0;
        if (Number.isFinite(distance) && distance < audioMaxDistance) {
            const fade = 1 - THREE.MathUtils.smootherstep(
                distance,
                audioFullVolumeDistance,
                audioMaxDistance,
            );
            volume = audioMaxVolume * fade;
        }
        this.audioTargetVolume = THREE.MathUtils.clamp(volume, 0, 1);
        this.applyAudioOutput();
    }

    applyAudioOutput(notify = true) {
        const audible = Boolean(
            this.audioUnlocked &&
            this.desiredVideoPlayback &&
            this.state.videoPlaying &&
            this.audioTargetVolume > 0.001 &&
            !document.hidden
        );
        const volume = audible ? this.audioTargetVolume : 0;

        if (this.youtubePlayerReady && this.youtubePlayer) {
            this.youtubePlayer.setVolume?.(Math.round(volume * 100));
            if (audible) this.youtubePlayer.unMute?.();
            else this.youtubePlayer.mute?.();
        }
        if (this.state.kind === 'video' && this.mediaElement) {
            this.mediaElement.volume = volume;
            this.mediaElement.muted = !audible;
        }

        const changed = this.state.audioAudible !== audible ||
            Math.abs(this.state.audioVolume - volume) > 0.005;
        this.state.audioAudible = audible;
        this.state.audioVolume = volume;
        if (changed && notify) this.notify();
        return changed;
    }

    setPlaybackState(playing, status) {
        const changed = this.state.videoPlaying !== playing ||
            this.state.playbackStatus !== status ||
            this.state.viewActivated !== this.desiredVideoPlayback;
        this.state.videoPlaying = playing;
        this.state.playbackStatus = status;
        this.state.viewActivated = this.desiredVideoPlayback;
        const audioChanged = this.applyAudioOutput(false);
        if (changed || audioChanged) this.notify();
    }

    setPlaybackActive(active, timeSeconds = performance.now() / 1000) {
        const shouldPlay = Boolean(
            active && this.state.visible && this.resumeVideoWhenVisible,
        );
        const changed = this.desiredVideoPlayback !== shouldPlay;
        this.desiredVideoPlayback = shouldPlay;

        if (this.state.kind === 'youtube') {
            if (shouldPlay) {
                this.youtubeInactiveSince = null;
                if (changed) this.youtubeLoadFailed = false;
                this.syncYouTubeObjectVisibility();
                if (this.youtubePlayerReady && this.youtubePlayer) {
                    if (changed) this.youtubePlayer.mute?.();
                    if (
                        !this.playlistItemEnded &&
                        !this.state.videoPlaying &&
                        !['starting', 'buffering'].includes(this.state.playbackStatus)
                    ) {
                        this.youtubePlayer.playVideo?.();
                        this.setPlaybackState(false, 'starting');
                    }
                } else if (!this.youtubeLoadFailed) {
                    this.setPlaybackState(false, 'loading');
                    void this.ensureYouTubeSurface().catch((error) => {
                        if (!this.desiredVideoPlayback) return;
                        console.warn(
                            `[billboards] YouTube player failed for ${this.definition.id}`,
                            error,
                        );
                        this.setPlaybackState(false, 'error');
                    });
                }
            } else {
                this.syncYouTubeObjectVisibility();
                if (this.youtubePlayerReady) this.youtubePlayer?.pauseVideo?.();
                if (this.youtubeInactiveSince == null) {
                    this.youtubeInactiveSince = timeSeconds;
                }
                this.setPlaybackState(false, this.youtubePlayer ? 'paused' : 'standby');
            }
            return;
        }

        if (this.state.kind === 'video' && this.mediaElement) {
            const video = this.mediaElement;
            if (!shouldPlay) {
                video.pause();
                this.setPlaybackState(false, 'paused');
            } else if (this.playlistItemEnded) {
                // Frozen on the last frame between playlist clips; the
                // pending hold timer (handlePlaylistItemEnded) owns resuming
                // playback, not the proximity system.
                this.setPlaybackState(false, 'holding');
            } else if (video.paused) {
                if (this.videoPlayPending) {
                    this.setPlaybackState(false, 'loading');
                    return;
                }
                this.videoPlayPending = true;
                this.setPlaybackState(false, 'loading');
                void video.play()
                    .then(() => {
                        if (this.mediaElement === video && this.desiredVideoPlayback) {
                            this.setPlaybackState(true, 'playing');
                        } else {
                            video.pause();
                        }
                    })
                    .catch((error) => {
                        console.warn(
                            `[billboards] autoplay blocked for ${this.definition.id}`,
                            error,
                        );
                        if (this.mediaElement === video && this.desiredVideoPlayback) {
                            this.setPlaybackState(false, 'blocked');
                        }
                    })
                    .finally(() => {
                        if (this.mediaElement === video) this.videoPlayPending = false;
                    });
            } else {
                this.setPlaybackState(true, 'playing');
            }
        }
    }

    updateInactiveMedia(timeSeconds) {
        if (
            this.state.kind !== 'youtube' ||
            this.desiredVideoPlayback ||
            !this.youtubePlayerReady ||
            !this.youtubePlayer ||
            this.youtubeInactiveSince == null ||
            timeSeconds - this.youtubeInactiveSince < this.videoPolicy.unloadDelay
        ) return;

        this.destroyYouTubeSurface({ preserveConfig: true });
        this.youtubeInactiveSince = null;
        this.setPlaybackState(false, 'unloaded');
    }

    ensureYouTubeSurface() {
        if (this.youtubePlayerReady && this.youtubePlayer) {
            return Promise.resolve(this.youtubePlayer);
        }
        if (this.youtubePlayerPromise) return this.youtubePlayerPromise;
        if (!this.youtubeVideoId) {
            return Promise.reject(new Error('No YouTube video is configured.'));
        }

        this.ensureOverlay?.();
        const generation = this.mediaGeneration;
        const loadToken = ++this.youtubeLoadToken;
        const { width, height } = this.getVideoEmbedSize();
        const wrapper = document.createElement('div');
        wrapper.className = 'billboard-youtube-surface';
        wrapper.style.cssText = [
            `width:${width}px`,
            `height:${height}px`,
            'overflow:hidden',
            'background:#000',
            'pointer-events:none',
            'backface-visibility:hidden',
            '-webkit-backface-visibility:hidden',
            'transform-style:preserve-3d',
        ].join(';');
        const mount = document.createElement('div');
        mount.style.width = '100%';
        mount.style.height = '100%';
        mount.style.backfaceVisibility = 'hidden';
        mount.style.webkitBackfaceVisibility = 'hidden';
        wrapper.appendChild(mount);

        this.youtubeElement = wrapper;
        this.youtubeObject = new CSS3DObject(wrapper);
        this.youtubeObject.name = `${this.group.name}_YOUTUBE`;
        this.youtubeObject.visible = false;
        markRuntimeObject(this.youtubeObject);
        this.panelGroup.add(this.youtubeObject);
        this.syncYouTubeSurfaceSize();

        this.youtubePlayerPromise = loadYouTubeIframeAPI().then((YT) => (
            new Promise((resolve, reject) => {
                let settled = false;
                const finishReject = (error) => {
                    if (settled) return;
                    settled = true;
                    reject(error);
                };
                // A multi-clip playlist owns advancing itself (see
                // onStateChange's ENDED branch below) and must not use
                // YouTube's own loop=1/playlist trick, which would silently
                // replay this same clip forever instead of handing off.
                const usePlaylistMode = this.playlist.length > 1;
                const playerVars = {
                    autoplay: 0,
                    controls: 0,
                    disablekb: 1,
                    fs: 0,
                    iv_load_policy: 3,
                    playsinline: 1,
                    rel: 0,
                    cc_load_policy: 0,
                };
                if (usePlaylistMode) {
                    playerVars.loop = 0;
                } else {
                    playerVars.loop = 1;
                    playerVars.playlist = this.youtubeVideoId;
                }
                if (/^https?:/.test(window.location.origin)) {
                    playerVars.origin = window.location.origin;
                }

                const player = new YT.Player(mount, {
                    width,
                    height,
                    videoId: this.youtubeVideoId,
                    playerVars,
                    events: {
                        onReady: (event) => {
                            if (
                                generation !== this.mediaGeneration ||
                                loadToken !== this.youtubeLoadToken
                            ) {
                                event.target.destroy?.();
                                finishReject(new Error('Stale YouTube player load.'));
                                return;
                            }
                            this.youtubePlayer = event.target;
                            this.youtubePlayerReady = true;
                            this.youtubeLoadFailed = false;
                            const iframe = event.target.getIframe?.();
                            if (iframe) {
                                iframe.title = `${this.definition.label} billboard video`;
                                iframe.tabIndex = -1;
                                iframe.style.pointerEvents = 'none';
                                iframe.style.backfaceVisibility = 'hidden';
                                iframe.style.webkitBackfaceVisibility = 'hidden';
                                iframe.setAttribute(
                                    'allow',
                                    'autoplay; encrypted-media; picture-in-picture',
                                );
                            }
                            event.target.mute?.();
                            event.target.setPlaybackQuality?.(
                                this.videoPolicy.playbackQuality,
                            );
                            if (this.desiredVideoPlayback) {
                                event.target.playVideo?.();
                                this.setPlaybackState(false, 'starting');
                            } else {
                                event.target.pauseVideo?.();
                                this.syncYouTubeObjectVisibility();
                            }
                            if (!settled) {
                                settled = true;
                                resolve(event.target);
                            }
                        },
                        onStateChange: (event) => {
                            if (
                                generation !== this.mediaGeneration ||
                                loadToken !== this.youtubeLoadToken
                            ) return;
                            if (event.data === YT.PlayerState.ENDED) {
                                if (this.playlist.length > 1) {
                                    // Seeking just short of the end and
                                    // pausing (rather than leaving the player
                                    // in the ENDED state) avoids YouTube's own
                                    // end-screen suggestions overlay covering
                                    // the frozen last frame during the hold.
                                    const duration = event.target.getDuration?.() ?? 0;
                                    if (duration > 0.3) {
                                        event.target.seekTo?.(duration - 0.15, true);
                                    }
                                    event.target.pauseVideo?.();
                                    this.handlePlaylistItemEnded();
                                    this.setPlaybackState(false, 'holding');
                                } else if (this.desiredVideoPlayback) {
                                    event.target.playVideo?.();
                                }
                            }
                            if (event.data === YT.PlayerState.PLAYING) {
                                this.setPlaybackState(true, 'playing');
                            } else if (event.data === YT.PlayerState.BUFFERING) {
                                this.setPlaybackState(false, 'buffering');
                            } else if (!this.desiredVideoPlayback) {
                                this.setPlaybackState(false, 'paused');
                            }
                        },
                        onError: (event) => {
                            this.youtubeLoadFailed = true;
                            const error = new Error(`YouTube player error ${event.data}.`);
                            this.setPlaybackState(false, 'error');
                            finishReject(error);
                        },
                        onAutoplayBlocked: () => {
                            this.setPlaybackState(false, 'blocked');
                        },
                    },
                });
                this.youtubePlayer = player;
            })
        )).catch((error) => {
            if (
                generation === this.mediaGeneration &&
                loadToken === this.youtubeLoadToken
            ) {
                this.youtubeLoadFailed = true;
                this.youtubePlayerPromise = null;
                this.destroyYouTubeSurface({ preserveConfig: true });
                this.youtubeLoadFailed = true;
            }
            throw error;
        });
        return this.youtubePlayerPromise;
    }

    // The no-media state: a plain neutral panel sized to a standard 16:9
    // aspect until a real video/image URL is configured.
    showBlank() {
        this.clearPlaylist();
        this.mediaGeneration += 1;
        this.applyMedia({
            texture: null,
            kind: 'blank',
            source: null,
            width: 16,
            height: 9,
            color: 0x223140,
        });
        return this.getState();
    }

    // Single entry point for the debug panel's one "Video/Image URL" field
    // and for restoring a saved billboard's media on load: auto-detects
    // image vs. video/YouTube from the URL itself, so there is no separate
    // media-type switch to set.
    async setMedia(url, options = {}) {
        const trimmed = String(url ?? '').trim();
        if (!trimmed) {
            this.showBlank();
            return this.getState();
        }
        if (!extractYouTubeVideoId(trimmed) && /\.(png|jpe?g|gif|webp|avif|bmp|svg)(\?.*)?(#.*)?$/i.test(trimmed)) {
            return this.setImage(trimmed);
        }
        return this.setVideo(trimmed, options);
    }

    async setImage(url) {
        if (!url) throw new Error('An image URL is required.');
        this.clearPlaylist();
        const generation = ++this.mediaGeneration;
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        image.src = url;
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(
                new Error(`Unable to load billboard image: ${url}`),
            );
        });
        if (generation !== this.mediaGeneration) return this.getState();

        const media = textureFromImage(
            image,
            this.maxTextureSize,
            this.anisotropy,
        );
        this.applyMedia({
            texture: media.texture,
            kind: 'image',
            source: url,
            width: media.width,
            height: media.height,
            uploadWidth: media.uploadWidth,
            uploadHeight: media.uploadHeight,
        });
        return this.getState();
    }

    setYouTube(url, {
        autoplay = true,
        width = null,
        height = null,
    } = {}) {
        const videoId = extractYouTubeVideoId(url);
        if (!videoId) throw new Error(`Invalid YouTube URL or video ID: ${url}`);
        const dimensions = inferYouTubeDimensions(url, width, height);
        const embed = fitVideoEmbedSize(
            dimensions.width,
            dimensions.height,
            this.videoPolicy,
        );
        this.mediaGeneration += 1;
        const standby = createVideoStandbyTexture({
            label: this.definition.label,
            accent: this.definition.accent,
            maxTextureSize: this.maxTextureSize,
            sourceWidth: dimensions.width,
            sourceHeight: dimensions.height,
        });
        this.applyMedia({
            texture: standby.texture,
            kind: 'youtube',
            source: url,
            width: standby.sourceWidth,
            height: standby.sourceHeight,
            uploadWidth: embed.width,
            uploadHeight: embed.height,
            videoPlaying: false,
            resumeVideoWhenVisible: autoplay,
        });
        this.youtubeVideoId = videoId;
        this.youtubeSource = url;
        this.state.playbackStatus = 'standby';
        this.notify();
        return Promise.resolve(this.getState());
    }

    async setVideo(url, {
        muted = true,
        loop = true,
        autoplay = true,
        width = null,
        height = null,
    } = {}, { fromPlaylist = false } = {}) {
        if (!url) throw new Error('A video URL is required.');
        if (!fromPlaylist) this.clearPlaylist();
        const playlistActive = this.playlist.length > 1;
        if (extractYouTubeVideoId(url)) {
            return this.setYouTube(url, { autoplay, width, height });
        }
        const generation = ++this.mediaGeneration;
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.preload = 'metadata';
        video.playsInline = true;
        video.muted = muted;
        // A playlist of 2+ clips needs a real 'ended' event to advance, so it
        // never loops the individual clip — looping back to clip 1 is handled
        // by handlePlaylistItemEnded() instead.
        video.loop = playlistActive ? false : loop;
        video.src = url;
        video.addEventListener('ended', () => {
            if (this.mediaElement === video && this.playlist.length > 1) {
                this.handlePlaylistItemEnded();
            }
        });
        await new Promise((resolve, reject) => {
            video.onloadedmetadata = resolve;
            video.onerror = () => reject(
                new Error(`Unable to load billboard video: ${url}`),
            );
            video.load();
        });
        if (generation !== this.mediaGeneration) {
            video.removeAttribute('src');
            video.load();
            return this.getState();
        }

        const texture = configureColorTexture(
            new THREE.VideoTexture(video),
            1,
            false,
        );
        this.applyMedia({
            texture,
            element: video,
            kind: 'video',
            source: url,
            width: video.videoWidth || 1,
            height: video.videoHeight || 1,
            uploadWidth: video.videoWidth || 1,
            uploadHeight: video.videoHeight || 1,
            videoPlaying: false,
            resumeVideoWhenVisible: autoplay,
        });
        this.updatePlaylistStateFields();
        // Playback is deliberately deferred until the billboard passes the
        // view/distance gate in AdvertisingBillboardSystem.update().
        return this.getState();
    }

    // Plays each URL in order; when one ends, its last frame stays on screen
    // for holdSeconds before the next one loads, wrapping back to the first
    // after the last. Passing 0-1 URLs is equivalent to a plain setMedia
    // call with no playlist behavior.
    async setPlaylist(urls, options = {}, holdSeconds = null) {
        const cleaned = (Array.isArray(urls) ? urls : [])
            .map((entry) => String(entry ?? '').trim())
            .filter(Boolean);
        this.clearPlaylistHold();
        this.playlist = cleaned;
        this.playlistIndex = 0;
        this.playlistItemEnded = false;
        if (Number.isFinite(holdSeconds)) {
            this.playlistHoldMs = Math.max(0, holdSeconds) * 1000;
        }
        this.updatePlaylistStateFields();
        if (!cleaned.length) return this.getState();
        return this.playPlaylistIndex(0, options);
    }

    setPlaylistHoldSeconds(seconds) {
        this.playlistHoldMs = Math.max(0, Number(seconds) || 0) * 1000;
    }

    async playPlaylistIndex(index, options = {}) {
        const url = this.playlist[index];
        if (!url) return this.getState();
        this.playlistIndex = index;
        this.playlistItemEnded = false;
        this.updatePlaylistStateFields();
        // A single-URL "playlist" has nothing to advance to — loop it in
        // place exactly like a plain setVideo() call, instead of freezing
        // forever after the first (and only) 'ended' event.
        const loop = this.playlist.length <= 1;
        return this.setVideo(url, { muted: true, loop, autoplay: true, ...options }, { fromPlaylist: true });
    }

    clearPlaylistHold() {
        if (this.playlistHoldTimer) {
            clearTimeout(this.playlistHoldTimer);
            this.playlistHoldTimer = null;
        }
    }

    clearPlaylist() {
        this.clearPlaylistHold();
        this.playlist = [];
        this.playlistIndex = 0;
        this.playlistItemEnded = false;
        this.updatePlaylistStateFields();
    }

    updatePlaylistStateFields() {
        const changed = this.state.playlistLength !== this.playlist.length ||
            this.state.playlistIndex !== this.playlistIndex;
        this.state.playlistLength = this.playlist.length;
        this.state.playlistIndex = this.playlistIndex;
        if (changed) this.notify();
    }

    // Called when the currently playing clip (video 'ended' event, or the
    // YouTube ENDED state) reaches its natural end while more than one clip
    // is configured. Freezes on the last frame for playlistHoldMs, then
    // advances — wrapping back to index 0 after the last clip — and keeps
    // going indefinitely.
    handlePlaylistItemEnded() {
        if (this.playlist.length <= 1) return;
        this.playlistItemEnded = true;
        this.clearPlaylistHold();
        this.playlistHoldTimer = setTimeout(() => {
            this.playlistHoldTimer = null;
            const nextIndex = (this.playlistIndex + 1) % this.playlist.length;
            void this.playPlaylistIndex(nextIndex).catch((error) => {
                console.warn(
                    `[billboards] failed to advance playlist for ${this.definition.id}`,
                    error,
                );
            });
        }, this.playlistHoldMs);
    }

    getState() {
        this.group.getWorldPosition(this.worldPosition);
        return {
            ...this.state,
            worldPosition: this.worldPosition.toArray()
                .map((value) => Number(value.toFixed(3))),
            rotationY: Number(this.group.rotation.y.toFixed(4)),
            overlayVisible: this.overlayVisible,
            overlayFrontFacing: this.overlayFrontFacing,
            overlayInFrustum: this.overlayInFrustum,
            overlayActorOccluded: this.overlayActorOccluded,
            overlayEnvironmentOccluded: this.overlayEnvironmentOccluded,
            overlayOccluded: this.overlayOccluded,
        };
    }

    dispose() {
        this.mediaGeneration += 1;
        this.releaseMedia();
        this.group.removeFromParent();
        this.frameMaterial.dispose();
        this.backMaterial.dispose();
        this.mediaMaterial.dispose();
    }
}

export class AdvertisingBillboardSystem {
    constructor({
        root,
        renderer,
        definitions = BILLBOARD_DEFINITIONS,
        getOcclusionRoots = null,
        getOcclusionCollider = null,
        getForegroundActors = null,
        initialState = {},
        maxAnisotropy = 1,
        textureSizeCap = 2048,
        videoPolicy = {},
        onGeometryChange = null,
        onChange = null,
    }) {
        this.root = root;
        this.renderer = renderer;
        this.getOcclusionRoots = typeof getOcclusionRoots === 'function'
            ? getOcclusionRoots
            : () => [root];
        this.getOcclusionCollider = typeof getOcclusionCollider === 'function'
            ? getOcclusionCollider
            : () => null;
        this.getForegroundActors = typeof getForegroundActors === 'function'
            ? getForegroundActors
            : () => [];
        this.onChange = onChange;
        this.onGeometryChange = onGeometryChange;
        this.initializing = true;
        this.videoPolicy = resolveVideoPolicy(videoPolicy);
        this.billboards = new Map();
        this.cssRenderer = null;
        this.lastPlaybackCheck = -Infinity;
        this.lastOcclusionCheck = -Infinity;
        this.lastOccluderRefresh = -Infinity;
        this.occlusionMeshes = [];
        this.occlusionRaycaster = new THREE.Raycaster();
        this.audioUnlocked = false;
        this.projectionView = new THREE.Matrix4();
        this.frustum = new THREE.Frustum();
        this.handleAudioUnlock = () => {
            if (this.audioUnlocked) return;
            this.audioUnlocked = true;
            this.lastPlaybackCheck = -Infinity;
            for (const billboard of this.billboards.values()) {
                billboard.setAudioUnlocked(true);
            }
            window.removeEventListener('pointerdown', this.handleAudioUnlock);
            window.removeEventListener('keydown', this.handleAudioUnlock);
        };
        window.addEventListener('pointerdown', this.handleAudioUnlock, { passive: true });
        window.addEventListener('keydown', this.handleAudioUnlock);
        this.handleVisibilityChange = () => {
            if (!document.hidden) return;
            const now = performance.now() / 1000;
            for (const billboard of this.billboards.values()) {
                billboard.setPlaybackActive(false, now);
            }
        };
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
        this.geometries = {
            plane: new THREE.PlaneGeometry(1, 1),
            box: new THREE.BoxGeometry(1, 1, 1),
        };
        this.maxTextureSize = Math.max(
            256,
            Math.min(
                textureSizeCap,
                renderer.capabilities.maxTextureSize || textureSizeCap,
            ),
        );
        this.maxAnisotropy = Math.max(1, maxAnisotropy);

        root.updateMatrixWorld(true);
        for (const definition of definitions) {
            this.instantiateBillboard(definition, initialState[definition.id] ?? {});
        }
        this.initializing = false;
    }

    // Shared by the constructor's initial pass and addBillboard() (the debug
    // panel's "Add Billboard" action), so a billboard created after startup
    // resolves anchors/face-targets and restores media state identically to
    // one declared in BILLBOARD_DEFINITIONS/GHEE_BILLBOARD_DEFINITIONS.
    instantiateBillboard(definition, state = {}) {
        const root = this.root;
        const positionIsWorld = definition.positionSpace === 'world';
        const parent = definition.anchorName && !positionIsWorld
            ? root.getObjectByName(definition.anchorName)
            : root;
        if (!parent) {
            console.warn(
                `[billboards] placement anchor not found: ${definition.anchorName}`,
            );
            return null;
        }

        parent.updateWorldMatrix(true, false);
        const localPosition = new THREE.Vector3().fromArray(definition.position);
        if (positionIsWorld) parent.worldToLocal(localPosition);
        // rotationY is used exactly as authored — nothing here recomputes or
        // overrides it, so an edited position never silently changes facing,
        // and an edited rotation always sticks.
        const resolvedDefinition = {
            ...definition,
            position: localPosition.toArray(),
        };

        const billboard = new DynamicAdvertisingBillboard({
            definition: resolvedDefinition,
            geometries: this.geometries,
            maxTextureSize: this.maxTextureSize,
            anisotropy: this.maxAnisotropy,
            videoPolicy: this.videoPolicy,
            ensureOverlay: () => this.ensureOverlayRenderer(),
            onGeometryChange: () => {
                if (!this.initializing) this.onGeometryChange?.();
            },
            onChange: (id, changedState) => this.onChange?.(id, changedState),
        });
        parent.add(billboard.group);
        billboard.setAudioUnlocked(this.audioUnlocked);
        this.billboards.set(definition.id, billboard);
        if (state.mediaUrl) {
            void billboard.setMedia(state.mediaUrl).catch((error) => {
                console.warn(
                    `[billboards] unable to restore media for ${definition.id}`,
                    error,
                );
                billboard.showBlank();
            });
        } else {
            billboard.showBlank();
        }
        billboard.setVisible(state.enabled ?? true);
        return billboard;
    }

    // Debug-panel "Add Billboard": registers and instantiates a brand new
    // billboard at runtime. `definition` follows the same shape as entries in
    // BILLBOARD_DEFINITIONS (id/label/position/rotationY/positionSpace/...).
    addBillboard(definition, state = {}) {
        if (!definition?.id || this.billboards.has(definition.id)) {
            console.warn(`[billboards] cannot add billboard, invalid or duplicate id: ${definition?.id}`);
            return null;
        }
        return this.instantiateBillboard(definition, state);
    }

    setTransform(id, { position, rotationY } = {}) {
        const billboard = this.requireBillboard(id);
        if (Array.isArray(position) && position.length === 3) {
            billboard.group.position.fromArray(position.map(Number));
        }
        if (Number.isFinite(rotationY)) {
            billboard.group.rotation.y = rotationY;
        }
        return this.getTransform(id);
    }

    getTransform(id) {
        const billboard = this.billboards.get(id);
        if (!billboard) return null;
        return {
            position: billboard.group.position.toArray(),
            rotationY: billboard.group.rotation.y,
        };
    }

    // Normalized 0..1 across all billboards: how loud any billboard's own
    // video audio is currently playing, relative to its configured ceiling.
    // Used to duck the open-world ambient music while a billboard voice-over
    // plays, and to let it fade back in once nothing is audible.
    getMaxAudioLevel() {
        let max = 0;
        for (const billboard of this.billboards.values()) {
            if (!billboard.state.audioAudible) continue;
            const ceiling = billboard.videoPolicy?.audioMaxVolume || 0;
            if (ceiling <= 0) continue;
            max = Math.max(max, billboard.state.audioVolume / ceiling);
        }
        return THREE.MathUtils.clamp(max, 0, 1);
    }

    ensureOverlayRenderer() {
        if (this.cssRenderer) return this.cssRenderer;
        const cssRenderer = new CSS3DRenderer();
        cssRenderer.domElement.id = 'billboard-video-layer';
        cssRenderer.domElement.style.cssText = [
            'position:fixed',
            'inset:0',
            'overflow:hidden',
            'pointer-events:none',
            'z-index:2',
        ].join(';');
        document.body.appendChild(cssRenderer.domElement);
        this.cssRenderer = cssRenderer;
        this.resize();
        return cssRenderer;
    }

    resize(width = window.innerWidth, height = window.innerHeight) {
        this.cssRenderer?.setSize(width, height);
    }

    updateFrustum(camera) {
        camera.updateMatrixWorld();
        this.projectionView.multiplyMatrices(
            camera.projectionMatrix,
            camera.matrixWorldInverse,
        );
        this.frustum.setFromProjectionMatrix(this.projectionView);
    }

    refreshOcclusionMeshes(timeSeconds) {
        if (
            timeSeconds - this.lastOccluderRefresh < OCCLUDER_REFRESH_INTERVAL
        ) return this.occlusionMeshes;
        this.lastOccluderRefresh = timeSeconds;

        const roots = this.getOcclusionRoots?.() ?? [];
        const resolvedRoots = Array.isArray(roots) ? roots : [roots];
        const seen = new Set();
        const meshes = [];
        for (const root of resolvedRoots) {
            root?.traverse?.((object) => {
                if (
                    seen.has(object) ||
                    !canRaycastForOverlayOcclusion(object)
                ) return;
                seen.add(object);
                meshes.push(object);
            });
        }
        this.occlusionMeshes = meshes;
        return meshes;
    }

    setPlaybackPolicy(settings = {}) {
        this.videoPolicy = resolveVideoPolicy(settings);
        for (const billboard of this.billboards.values()) {
            billboard.setVideoPolicy(this.videoPolicy);
        }
        this.lastPlaybackCheck = -Infinity;
        return this.getState();
    }

    update(
        camera,
        listenerPosition = null,
        timeSeconds = performance.now() / 1000,
    ) {
        if (
            timeSeconds - this.lastPlaybackCheck <
            this.videoPolicy.checkInterval
        ) return;
        this.lastPlaybackCheck = timeSeconds;

        this.updateFrustum(camera);

        const candidates = [];
        for (const billboard of this.billboards.values()) {
            const candidate = billboard.getPlaybackCandidate(
                camera,
                this.frustum,
                listenerPosition,
            );
            if (candidate) candidates.push(candidate);
        }
        candidates.sort((a, b) => b.score - a.score);
        const selected = new Map(
            candidates.slice(0, this.videoPolicy.maxActive)
                .map((candidate) => [candidate.billboard, candidate]),
        );

        for (const billboard of this.billboards.values()) {
            const candidate = selected.get(billboard);
            billboard.setPlaybackActive(Boolean(candidate), timeSeconds);
            billboard.setProximityAudio(candidate?.audioDistance ?? Infinity);
            billboard.updateInactiveMedia(timeSeconds);
        }
    }

    renderOverlay(camera, listenerPosition = null, timeSeconds) {
        const now = Number.isFinite(timeSeconds)
            ? timeSeconds
            : performance.now() / 1000;
        this.update(camera, listenerPosition, now);
        if (!this.cssRenderer) return;
        this.updateFrustum(camera);

        const hasActiveYouTube = [...this.billboards.values()].some(
            (billboard) => Boolean(
                billboard.youtubeObject && billboard.desiredVideoPlayback
            ),
        );
        const checkOcclusion = hasActiveYouTube &&
            now - this.lastOcclusionCheck >= OVERLAY_OCCLUSION_INTERVAL;
        // The collider already indexes the same environment root, so the
        // per-second full-scene traversal that collects occluder meshes is only
        // needed when no collider has been built.
        const occlusionCollider = checkOcclusion
            ? this.getOcclusionCollider() ?? null
            : null;
        const occlusionMeshes = checkOcclusion && !occlusionCollider
            ? this.refreshOcclusionMeshes(now)
            : this.occlusionMeshes;
        const foregroundActors = hasActiveYouTube
            ? this.getForegroundActors?.() ?? []
            : [];
        const resolvedForegroundActors = Array.isArray(foregroundActors)
            ? foregroundActors
            : [foregroundActors];
        if (checkOcclusion) this.lastOcclusionCheck = now;

        for (const billboard of this.billboards.values()) {
            billboard.updateOverlayVisibility(
                camera,
                this.frustum,
                this.occlusionRaycaster,
                occlusionMeshes,
                resolvedForegroundActors,
                { checkOcclusion, collider: occlusionCollider },
            );
        }

        const overlayVisible = [...this.billboards.values()].some(
            (billboard) => billboard.overlayVisible,
        );
        this.cssRenderer.domElement.style.display = overlayVisible ? 'block' : 'none';
        if (overlayVisible) this.cssRenderer.render(this.root, camera);
    }

    requireBillboard(id) {
        const billboard = this.billboards.get(id);
        if (!billboard) throw new Error(`Unknown billboard: ${id}`);
        return billboard;
    }

    setVisible(id, visible) {
        return this.requireBillboard(id).setVisible(visible);
    }

    setTextureSizeCap(maxTextureSize) {
        this.maxTextureSize = Math.max(
            256,
            Math.min(
                Number(maxTextureSize) || 2048,
                this.renderer.capabilities.maxTextureSize || 2048,
            ),
        );
        for (const billboard of this.billboards.values()) {
            billboard.setTextureSizeCap(this.maxTextureSize);
        }
        return this.getState();
    }

    setImage(id, url) {
        return this.requireBillboard(id).setImage(url);
    }

    setVideo(id, url, options) {
        return this.requireBillboard(id).setVideo(url, options);
    }

    // Single entry point for the debug panel's "Video/Image URL" field —
    // auto-detects image vs. video/YouTube from the URL.
    setMedia(id, url, options) {
        return this.requireBillboard(id).setMedia(url, options);
    }

    showBlank(id) {
        return this.requireBillboard(id).showBlank();
    }

    setPlaylist(id, urls, options, holdSeconds) {
        return this.requireBillboard(id).setPlaylist(urls, options, holdSeconds);
    }

    setPlaylistHoldSeconds(id, seconds) {
        return this.requireBillboard(id).setPlaylistHoldSeconds(seconds);
    }

    clearPlaylist(id) {
        return this.requireBillboard(id).clearPlaylist();
    }

    getState(id = null) {
        if (id) return this.billboards.get(id)?.getState() ?? null;
        return Object.fromEntries(
            [...this.billboards].map(([billboardId, billboard]) => [
                billboardId,
                billboard.getState(),
            ]),
        );
    }

    dispose() {
        document.removeEventListener('visibilitychange', this.handleVisibilityChange);
        window.removeEventListener('pointerdown', this.handleAudioUnlock);
        window.removeEventListener('keydown', this.handleAudioUnlock);
        for (const billboard of this.billboards.values()) billboard.dispose();
        this.billboards.clear();
        this.cssRenderer?.domElement.remove();
        this.cssRenderer = null;
        this.geometries.plane.dispose();
        this.geometries.box.dispose();
    }
}
