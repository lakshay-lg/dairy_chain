import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';
import Stats from 'three/examples/jsm/libs/stats.module.js';
import GUI from 'lil-gui';
import {
    ASSETS,
    DEFAULT_SCENE,
    EXPERIMENTAL_SCENE_OPTIONS,
    SCENE_OPTIONS,
    SCENES,
    SCENE_SPAWNS,
    isFarmMainScene,
    usesTerrainGroundTexture,
} from './config/assets.js';
import { buildColliderFromTriangles, buildWorldCollider, capsuleHasClearance, CapsuleController } from './core/collision.js';
import { BuddyController, BUDDY_MODES } from './core/buddy-controller.js';
import { FollowCamera } from './core/follow-camera.js';
import { AdaptiveStylization } from './core/adaptive-stylization.js';
import {
    ABETO_CEL_OPTIONS,
    CEL_SHADING_OPTIONS,
    GRAPHICS_PRESET_OPTIONS,
    OUTLINE_OPTIONS,
    normalizeAbetoCelChoice,
    normalizeCelShadingChoice,
    normalizeGraphicsChoice,
    normalizeOutlineChoice,
    resolveGraphicsPreset,
    resolveStylization,
} from './core/graphics-quality.js';
import { PlayerMotion } from './core/player-motion.js';
import { OpenWorldAutopilot } from './core/open-world-autopilot.js';
import {
    GAMEPLAY_ACTIVITY_RADIUS,
    isTransitWorkflowState,
    isWithinActivityRadius,
    selectInteriorWorkflow,
} from './core/gameplay-activation.js';
import { EditorViewport } from './editor/editor-viewport.js';
import { SceneEditor } from './editor/scene-editor.js';
import { NPCNavigationEditor } from './editor/npc-navigation-editor.js';
import { setNavigationAuthoringEnabled, loadProjectNavigation } from './systems/gameplay/npc-navigation.js';
import { WeatherSystem, CONDITIONS } from './systems/environment/weather.js';
import {
    AdvertisingBillboardSystem,
    ALL_BILLBOARD_DEFINITIONS,
    BILLBOARD_DEFINITIONS,
    GHEE_BILLBOARD_DEFINITIONS,
} from './systems/environment/advertising-billboards.js';
import { prepareMountainRiverScene } from './systems/environment/mountain-river-scene.js';
import { AmbientAudioController } from './systems/audio/ambient-audio.js';
import { showEarphoneHint } from './ui/earphone-hint.js';
import { ColliderDebugOverlay } from './systems/environment/collider-debug-overlay.js';
import { MainMapFacilitySystem, selectFacilityMinimumLOD } from './systems/environment/facility-lod.js';
import { FacilityInteriorTransition } from './systems/environment/facility-interior.js';
import { WaterInteraction } from './systems/environment/water-interaction.js';
import { createMountainRiverCharacter } from './characters/mountain-river-character.js';
import { PlayerAvatar } from './characters/player-avatar.js';
import { RiggedCharacter } from './characters/rigged-character.js';
import { AssistantCharacter } from './characters/assistant-character.js';
import { AvatarCustomizer, loadAvatarAppearance } from './ui/avatar-customizer.js';
import { createGameShell, createGameShellNarrationHud } from './ui/game-shell.js';
import { NavigationArrow } from './ui/navigation-arrow.js';
import { MapSwitcher } from './ui/map-switcher.js';
import { WorldStatusIndicatorSystem } from './ui/world-status-indicators.js';
import { setupRiverScene } from './systems/environment/river.js';
import { Tornado } from './systems/environment/tornado.js';
import { Fireflies, Dandelions, BirdFlock, Rainbow } from './systems/environment/vfx.js';
import { Sunflowers } from './systems/crops/sunflowers.js';
import { Pumpkins } from './systems/crops/pumpkins.js';
import { applyCropGroundMaterial } from './systems/crops/crop-ground-materials.js';
import { ChunkedCropField } from './systems/crops/chunked-crop-field.js';
import {
    allocateCropPopulation,
    resolveCropPopulationBudget,
} from './systems/crops/crop-performance-policy.js';
import { RegionalFruitOrchard } from './systems/crops/regional-fruit-orchard.js';
import { Windmills } from './systems/props/windmills.js';
import { isTouchDevice, onViewportChange } from './mobile/device.js';
import { createTouchControls } from './mobile/touch-controls.js';
import { GroundDirectionSignSystem } from './systems/environment/ground-direction-signs.js';
import { MCCProcessDirector } from './systems/gameplay/mcc-process.js';
import {
    MCCDispatchDirector,
    MCC_DISPATCH_ROUTE_PROFILES,
    setMCCDispatchAudioVolume,
} from './systems/gameplay/mcc-dispatch.js';
import { GPPOutboundDispatchDirector } from './systems/gameplay/gpp-outbound-dispatch.js';
import { GPPInteriorWorkflowDirector } from './systems/gameplay/gpp-workflow.js';
import { GPPTestingVideoSystem } from './systems/gameplay/gpp-testing-video.js';
import { DCExteriorWorkflowDirector, DCInteriorWorkflowDirector } from './systems/gameplay/dc-workflow.js';
import {
    MPPDispatchDirector,
    MPPExteriorWorkflowDirector,
    MPPInteriorWorkflowDirector,
    MPP_TO_DC_TRUCK_NAME,
} from './systems/gameplay/mpp-workflow.js';
import { FarmLifeDirector } from './systems/gameplay/farm-life.js';
import {
    DAIRY_JOURNEY_PHASES,
    DairyJourneyDirector,
} from './systems/gameplay/dairy-journey.js';
import { JourneyObservationMarker } from './systems/gameplay/journey-observation-marker.js';
import { FacilityCheckpointMarker } from './systems/gameplay/facility-checkpoint-marker.js';
import { buildRoadVehicleRoute } from './systems/gameplay/road-vehicle-route.js';
import { RewardExperience } from './systems/rewards/reward-experience.js';
import { REWARD_TYPES } from './systems/rewards/reward-config.js';
import {
    DEFAULT_GHEE_EXTERIOR_REWARD_ZONES,
    GHEE_EXTERIOR_REWARD_ZONE_VERSION,
} from './systems/rewards/hidden-collectibles.js';

// Apply project-authored navigation before any workflow creates its anchors or routes.
try { await loadProjectNavigation(); }
catch (error) { console.error('Using default NPC navigation:', error); }
import { freezeSceneRoot, freezeStaticTransforms } from './core/static-transforms.js';
import { createGltfLoader, initTextureTranscoder } from './core/gltf-loader.js';

const savedStateStr = localStorage.getItem('farmGameState');
let savedState = null;
try { if (savedStateStr) savedState = JSON.parse(savedStateStr); } catch (e) { }

// Setup Three.js basics
const scene = new THREE.Scene();
// The scene root never moves, but left on automatic updates it recomposes its
// identity matrix every frame and force-rebuilds the world matrix of all ~2600
// descendants — which would cancel out freezing the map below.
freezeSceneRoot(scene);
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
if (savedState && savedState.camPos) {
    camera.position.set(savedState.camPos.x, savedState.camPos.y, savedState.camPos.z);
} else {
    camera.position.set(0, 2.5, 5);
}

const IS_TOUCH = isTouchDevice();
const GRAPHICS_STORAGE_KEY = 'farmGraphicsQuality';
const CEL_SHADING_STORAGE_KEY = 'farmCelShading';
const ABETO_CEL_STORAGE_KEY = 'farmAbetoCel';
const OUTLINE_STORAGE_KEY = 'farmCelOutlines';
const graphicsQueryParams = new URLSearchParams(window.location.search);
const graphicsQuery = graphicsQueryParams.get('graphics');
const initialGraphicsChoice = normalizeGraphicsChoice(
    graphicsQuery ?? localStorage.getItem(GRAPHICS_STORAGE_KEY) ?? 'auto',
);
const initialCelShadingChoice = normalizeCelShadingChoice(
    graphicsQueryParams.get('cel') ??
    localStorage.getItem(CEL_SHADING_STORAGE_KEY) ??
    'off',
);
const initialAbetoCelChoice = normalizeAbetoCelChoice(
    graphicsQueryParams.get('abeto') ??
    localStorage.getItem(ABETO_CEL_STORAGE_KEY) ??
    'off',
);
const initialOutlineChoice = normalizeOutlineChoice(
    graphicsQueryParams.get('outlines') ??
    localStorage.getItem(OUTLINE_STORAGE_KEY) ??
    'off',
);

function createRenderer() {
    try {
        return new THREE.WebGLRenderer({
            antialias: initialGraphicsChoice !== 'compatibility' && initialGraphicsChoice !== 'low',
            powerPreference: initialGraphicsChoice === 'high' ? 'high-performance' : 'default',
        });
    } catch (error) {
        const message = document.createElement('div');
        message.style.cssText = [
            'position:fixed', 'inset:0', 'display:grid', 'place-items:center',
            'padding:32px', 'background:#17202a', 'color:#f4f7f9',
            'font:16px/1.5 system-ui,sans-serif', 'text-align:center', 'z-index:10000',
        ].join(';');
        message.innerHTML = '<div><h1>3D graphics unavailable</h1><p>This game needs WebGL. Enable browser hardware acceleration or software WebGL, then reload with <code>?graphics=compatibility</code>.</p></div>';
        document.body.appendChild(message);
        throw error;
    }
}

const renderer = createRenderer();
// KTX2 textures need to know which compressed formats this GPU accepts before
// any model is parsed.
initTextureTranscoder(renderer);
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

function rendererName() {
    const gl = renderer.getContext();
    const extension = gl.getExtension('WEBGL_debug_renderer_info');
    return extension
        ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL)
        : gl.getParameter(gl.RENDERER);
}

const graphicsCapabilities = {
    deviceMemory: navigator.deviceMemory,
    hardwareConcurrency: navigator.hardwareConcurrency,
    isTouch: IS_TOUCH,
    rendererName: rendererName(),
};
let activeGraphicsProfile = resolveGraphicsPreset(initialGraphicsChoice, graphicsCapabilities);
const graphicsSettings = {
    preset: initialGraphicsChoice,
    active: activeGraphicsProfile.label,
    resolutionScale: 1,
    renderer: graphicsCapabilities.rendererName,
    celShading: initialCelShadingChoice,
    abetoCel: initialAbetoCelChoice,
    outlines: initialOutlineChoice,
    activeCelShading: 'Off',
    activeAbetoCel: 'Off',
    activeOutlines: 'Off',
};
let adaptiveStylization = null;

function applyGraphicsPixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    const ratio = Math.min(
        3,
        Math.max(
            0.5,
            Math.min(dpr, activeGraphicsProfile.pixelRatioCap) * graphicsSettings.resolutionScale,
        ),
    );
    renderer.setPixelRatio(ratio);
    adaptiveStylization?.resize(window.innerWidth, window.innerHeight, ratio);
    return ratio;
}

window.__farmIsTouch = IS_TOUCH;
applyGraphicsPixelRatio();
adaptiveStylization = new AdaptiveStylization({ renderer, scene });
adaptiveStylization.resize(
    window.innerWidth,
    window.innerHeight,
    renderer.getPixelRatio(),
);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enablePan = false;
controls.enableZoom = false;
controls.enableRotate = true;
controls.enableDamping = true;
controls.dampingFactor = 0.085;
controls.rotateSpeed = 0.65;
controls.zoomSpeed = 0.8;
controls.panSpeed = 0.8;
controls.minPolarAngle = 0.45;
controls.maxPolarAngle = 1.48;
controls.minDistance = 1.2;
controls.maxDistance = 50;

const editorViewport = new EditorViewport({
    domElement: renderer.domElement,
    aspect: window.innerWidth / window.innerHeight,
    referenceCamera: camera,
    getReferenceTarget: () => controls.target,
});

const clock = new THREE.Clock();

// Gameplay's legacy animal gizmo and the scene editor gizmo deliberately use
// different cameras. A transform control projects its handles through the
// camera it was constructed with, so sharing one would reintroduce the same
// camera coupling as the old editor viewer.
const transformControl = new TransformControls(camera, renderer.domElement);
transformControl.addEventListener('dragging-changed', function (event) {
    controls.enabled = !event.value && !capturesGameplayInput();
});
scene.add(transformControl);

const editorTransformControl = new TransformControls(editorViewport.camera, renderer.domElement);
editorTransformControl.enabled = false;
editorTransformControl.addEventListener('dragging-changed', (event) => {
    editorViewport.setTransformDragging(event.value);
});
scene.add(editorTransformControl);

// Raycaster for selecting cows
const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

// --- Player Character Setup ---
const playerMesh = new THREE.Group();
playerMesh.userData = {};
// The logical movement root and capsule stay unchanged. Appearance swaps only
// touch this visual child. Separately skinned garments never rebuild physics or
// environment collision; each lazily loaded body keeps and reuses its own mixer.
const playerAvatar = new PlayerAvatar({ appearance: loadAvatarAppearance() });
const originalPlayerVisual = playerAvatar.group;
playerMesh.userData.avatar = playerAvatar;
playerMesh.add(originalPlayerVisual);

if (savedState && savedState.pos) {
    playerMesh.position.set(savedState.pos.x, savedState.pos.y, savedState.pos.z);
} else {
    playerMesh.position.set(0, 1, 0); // Center at y=1, same as old capsule
}
scene.add(playerMesh);

const worker = new RiggedCharacter({
    name: 'MilkRunWorker',
    profile: 'worker',
    castShadow: false,
});
const workerMesh = worker.group;
workerMesh.position.copy(playerMesh.position);
scene.add(workerMesh);

const mountainRiverCharacter = createMountainRiverCharacter();
const mountainRiverCharacterMesh = mountainRiverCharacter.group;
mountainRiverCharacterMesh.position.copy(playerMesh.position);
scene.add(mountainRiverCharacterMesh);

function playWorkerAction(name) {
    worker.setAnimation(name, { fade: 0.2 });
}

// Create a separate logical object for collision so the visual mesh can smoothly interpolate Y
const playerCollider = new THREE.Object3D();
playerCollider.position.copy(playerMesh.position);

// Player movement state
const CHARACTER_MODELS = Object.freeze(['Custom Avatar', 'Worker', 'Mountain River Girl']);
const savedCharacter = savedState?.character === 'Original'
    ? 'Custom Avatar'
    : savedState?.character;
const playerSettings = {
    speed: 10,
    runMultiplier: 1.65,
    acceleration: 24,
    braking: 30,
    airAcceleration: 8,
    airDrag: 1.8,
    turnResponsiveness: 8,
    jumpVelocity: 10,
    character: savedCharacter ?? 'Custom Avatar'
};
const playerMotion = new PlayerMotion();
// MCC and the Distribution Center are small, tightly laid-out interiors —
// full outdoor joystick/run speed blows past the process stations before
// the player can actually focus on them. Both walk and run are scaled down
// together by the same factor; every other interior and the open world are
// unaffected.
const INTERIOR_SPEED_MULTIPLIER = Object.freeze({
    mccInterior: 0.4,
    coldStorageInterior: 0.4,
});
function currentInteriorSpeedScale() {
    if (interiorTransition?.state !== 'interior') return 1;
    return INTERIOR_SPEED_MULTIPLIER[interiorTransition.activeId] ?? 1;
}
if (!CHARACTER_MODELS.includes(playerSettings.character)) playerSettings.character = 'Custom Avatar';

function applyCharacterSelection() {
    playerMesh.visible = playerSettings.character === 'Custom Avatar';
    workerMesh.visible = playerSettings.character === 'Worker';
    mountainRiverCharacterMesh.visible = playerSettings.character === 'Mountain River Girl';
}

// The debug selector swaps only visuals; all three use the original controller and camera target.
applyCharacterSelection();

// Persist only terrain-confirmed positions. This prevents a fall caused by a
// temporary collider/load problem from becoming the next session's spawn.
setInterval(() => {
    if (
        !gameShell?.started
        || interiorTransition?.state !== 'exterior'
        || !controller.grounded
        || playerMesh.position.y < -50
    ) return;
    localStorage.setItem('farmGameState', JSON.stringify({
        pos: playerMesh.position,
        camPos: camera.position,
        character: playerSettings.character,
        appearance: playerAvatar.appearance,
    }));
}, 1000);
let yVelocity = 0; // Legacy yVelocity for UI, maybe unused now by controller
let isGrounded = true;
let worldCollider = null;
let playerWorldCollider = null;

const PLAYER_BOUNDARY_MAPS = new Set([
    SCENES.GCC_MAIN_MAP,
    SCENES.OPTIMIZED_MAIN_MAP,
]);
const PLAYER_BOUNDARY_FLOOR = -100;
const PLAYER_BOUNDARY_CEILING = 100;

// Four world-space corners per map (only .x/.z are read — THREE.Vector3 or a
// plain {x, z} both work), given in order around the rectangle so that
// walking corner-to-corner in sequence (wrapping from the last back to the
// first) traces its perimeter. A map with no entry here falls back to a wall
// flush with the scene's own bounding box. Fill these in once the real map
// edges are known.
const PLAYER_BOUNDARY_CORNERS = {
    [SCENES.OPTIMIZED_MAIN_MAP]: [
        new THREE.Vector3(397.0, 1.0, -357.4),
        new THREE.Vector3(397.4, 1.0, 200.5),
        new THREE.Vector3(-324.3, 13.5, 200.5),
        new THREE.Vector3(-336.1, 1.0, -357.2),
    ],
    [SCENES.GCC_MAIN_MAP]: [
        new THREE.Vector3(-160.2, 1.0, 9.0),
        new THREE.Vector3(53.7, 1.0, 9.0),
        new THREE.Vector3(53.7, 1.0, -149.8),
        new THREE.Vector3(-160.2, 1.0, -149.8),
    ],
};

// One vertical quad per edge, from corner[i] to corner[i + 1] (wrapping),
// spanning minY..maxY. Used both for the explicit-corner rectangles above
// and for the bounding-box fallback, so both paths produce identical
// geometry for the same four corners.
function buildBoundaryWallQuads(corners, minY, maxY) {
    return corners.map((corner, index) => {
        const next = corners[(index + 1) % corners.length];
        return [
            [corner.x, minY, corner.z], [corner.x, maxY, corner.z],
            [next.x, maxY, next.z], [next.x, minY, next.z],
        ];
    });
}

function appendPlayerBoundaryWalls(root, collider) {
    if (!collider?.tris || root !== currentBgScene || !PLAYER_BOUNDARY_MAPS.has(exteriorSceneFile)) return collider;
    root.updateMatrixWorld(true);

    const configuredCorners = PLAYER_BOUNDARY_CORNERS[exteriorSceneFile];
    let walls;
    if (Array.isArray(configuredCorners) && configuredCorners.length === 4) {
        walls = buildBoundaryWallQuads(configuredCorners, PLAYER_BOUNDARY_FLOOR, PLAYER_BOUNDARY_CEILING);
    } else {
        const bounds = new THREE.Box3().setFromObject(root);
        if (!Number.isFinite(bounds.min.x + bounds.min.z + bounds.max.x + bounds.max.z)) return collider;
        const minY = Math.min(PLAYER_BOUNDARY_FLOOR, bounds.min.y);
        const maxY = Math.max(PLAYER_BOUNDARY_CEILING, bounds.max.y);
        walls = buildBoundaryWallQuads(
            [
                { x: bounds.min.x, z: bounds.min.z },
                { x: bounds.min.x, z: bounds.max.z },
                { x: bounds.max.x, z: bounds.max.z },
                { x: bounds.max.x, z: bounds.min.z },
            ],
            minY, maxY,
        );
    }

    const boundaryTriangles = new Float32Array(walls.length * 18);
    let offset = 0;
    for (const [a, b, c, d] of walls) {
        for (const vertex of [a, b, c, a, c, d]) {
            boundaryTriangles.set(vertex, offset);
            offset += 3;
        }
    }
    const triangles = new Float32Array(collider.tris.length + boundaryTriangles.length);
    triangles.set(collider.tris);
    triangles.set(boundaryTriangles, collider.tris.length);
    return buildColliderFromTriangles(triangles, collider.cellSize);
}
const controller = new CapsuleController({ radius: 0.4, height: 1.8, centerOffset: 1.0 });
const keys = { w: false, a: false, s: false, d: false, space: false, shift: false };

function clearGameplayInput() {
    keys.w = keys.a = keys.s = keys.d = keys.space = keys.shift = false;
    playerMotion.reset();
}

function capturesNonShellGameplayInput() {
    return Boolean(
        avatarCustomizer?.isOpen
        || sceneEditor?.capturesInput()
        || rewardExperience?.ui?.onboardingOpen
        || rewardExperience?.ui?.drawerOpen
    );
}

function capturesGameplayInput() {
    return Boolean(gameShell?.capturesInput() || capturesNonShellGameplayInput());
}

function syncGppWorkflowPauseReasons(captured = capturesGameplayInput()) {
    gppInteriorWorkflowDirector?.setPauseReason('ui-overlay', Boolean(captured));
    gppInteriorWorkflowDirector?.setPauseReason('document-hidden', Boolean(document.hidden));
    gppInteriorWorkflowDirector?.setPauseReason('npc-navigation', Boolean(npcNavigationEditor?.paused));
}

// Same problem as GPP's narration: the pause screen zeroes delta, which
// freezes every visual sequence, but the narration's HTMLAudioElement plays
// in real wall-clock time regardless of delta, so it kept talking through a
// paused MCC animation.
function syncMccWorkflowPauseReasons(captured = capturesGameplayInput()) {
    mccProcessDirector?.setPauseReason('ui-overlay', Boolean(captured));
    mccProcessDirector?.setPauseReason('document-hidden', Boolean(document.hidden));
    mccProcessDirector?.setPauseReason('npc-navigation', Boolean(npcNavigationEditor?.paused));
}

// Same problem as GPP's/MCC's narration: real wall-clock HTMLAudioElement
// playback doesn't stop just because delta is zeroed, so MPP's voiceover
// needs the same explicit pause-reason wiring.
function syncMppWorkflowPauseReasons(captured = capturesGameplayInput()) {
    mppInteriorWorkflowDirector?.setPauseReason('ui-overlay', Boolean(captured));
    mppInteriorWorkflowDirector?.setPauseReason('document-hidden', Boolean(document.hidden));
    mppInteriorWorkflowDirector?.setPauseReason('npc-navigation', Boolean(npcNavigationEditor?.paused));
}

function isEditingText(target) {
    return Boolean(target?.isContentEditable || target?.closest?.('input, textarea, select'));
}

function syncGameplayInputAvailability() {
    gameShell?.setExternalOverlayActive(capturesNonShellGameplayInput());
    const captured = capturesGameplayInput();
    syncGppWorkflowPauseReasons(captured);
    syncMccWorkflowPauseReasons(captured);
    syncMppWorkflowPauseReasons(captured);
    gppTestingVideoSystem?.setExternallyPaused(captured);
    if (captured) {
        clearGameplayInput();
        if (openWorldAutopilot?.active) {
            openWorldAutopilot.cancel('ui-blocked');
            gameShell?.setAutopilot(null);
        }
    }
    touchControls?.setSuspended(captured);
    controls.enabled = !captured && !transformControl.dragging;
    mapSwitcher?.setAvailable(Boolean(
        gameShell?.started
        && !gameShell.loading
        && interiorTransition?.state === 'exterior'
        && !interiorTransition?.locked
    ));
}

// Animated meshes cannot share the deliberately low-rate environment shadow
// map without leaving a stale silhouette behind them. This small contact patch
// follows the logical player every frame, costs one unlit draw, and remains at
// the last confirmed ground height while the player jumps.
const PLAYER_CONTACT_SHADOW_OPACITY = 0.24;
const playerContactShadowMaterial = new THREE.MeshBasicMaterial({
    color: 0x101419,
    transparent: true,
    opacity: PLAYER_CONTACT_SHADOW_OPACITY,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    side: THREE.DoubleSide,
    toneMapped: false,
});
const playerContactShadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 20),
    playerContactShadowMaterial,
);
playerContactShadow.name = 'Player_ContactShadow';
playerContactShadow.rotation.x = -Math.PI / 2;
playerContactShadow.scale.set(0.72, 1.08, 1);
playerContactShadow.castShadow = false;
playerContactShadow.receiveShadow = false;
playerContactShadow.userData.ignoreCollision = true;
playerContactShadow.userData.ignoreEditorSelection = true;
scene.add(playerContactShadow);

let playerContactGroundY = playerCollider.position.y - controller.centerOffset;

function updatePlayerContactShadow(waterSubmerge = 0) {
    const feetY = playerCollider.position.y - controller.centerOffset;
    if (
        isGrounded ||
        !Number.isFinite(playerContactGroundY) ||
        Math.abs(feetY - playerContactGroundY) > 6
    ) {
        playerContactGroundY = feetY;
    }

    const groundDistance = Math.abs(feetY - playerContactGroundY);
    const airborneFade = 1 - THREE.MathUtils.smoothstep(groundDistance, 0.08, 1.8);
    const waterFade = 1 - THREE.MathUtils.smoothstep(Math.max(0, waterSubmerge), 0.15, 0.75);
    const opacity = PLAYER_CONTACT_SHADOW_OPACITY * airborneFade * waterFade;

    playerContactShadow.position.set(
        playerCollider.position.x,
        playerContactGroundY + 0.018,
        playerCollider.position.z,
    );
    playerContactShadowMaterial.opacity = opacity;
    playerContactShadow.visible = opacity > 0.004;
}

const avatarCustomizer = new AvatarCustomizer({
    avatar: playerAvatar,
    initialAppearance: playerAvatar.appearance,
    launcherVisible: false,
    onChange: () => {
        // Customization always previews the modular avatar, even if an old
        // debug-only alternate character was selected in a previous session.
        playerSettings.character = 'Custom Avatar';
        applyCharacterSelection();
    },
    onOpenChange: (open) => {
        window.__farmAvatarCustomizing = open;
        syncGameplayInputAvailability();
    },
});
window.getPlayerAppearance = () => avatarCustomizer.getDebugState();
window.setPlayerAppearance = (appearance) => avatarCustomizer.setAppearance(appearance);
window.openCharacterCustomizer = () => avatarCustomizer.setOpen(true);
window.closeCharacterCustomizer = () => avatarCustomizer.setOpen(false);

// --- Walking assistant --------------------------------------------------
// The logical root owns collision and movement while the optimized authored
// character remains a replaceable visual child.
const buddyCharacter = new AssistantCharacter({
    name: 'Assistant_Visual',
    height: 1.42,
});
const buddyRoot = new THREE.Group();
buddyRoot.name = 'Assistant_Companion';
buddyRoot.userData.ignoreCollision = true;
buddyRoot.userData.ignoreEditorSelection = true;
buddyRoot.position.copy(playerMesh.position);
const buddyVisual = buddyCharacter.group;
buddyVisual.name = 'Assistant_Visual';
buddyVisual.position.y = -1;
buddyVisual.rotation.y = 0;
buddyRoot.add(buddyVisual);
scene.add(buddyRoot);

function playBuddyAction(name) {
    buddyCharacter.setAnimation(name, { fade: 0.18 });
}

const buddyGuideMarker = new THREE.Group();
buddyGuideMarker.name = 'Buddy_GuideDestination';
buddyGuideMarker.userData.ignoreCollision = true;
buddyGuideMarker.userData.ignoreEditorSelection = true;
buddyGuideMarker.visible = false;
const buddyGuideRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.72, 0.08, 6, 24),
    new THREE.MeshBasicMaterial({ color: 0xffd45c, transparent: true, opacity: 0.9, depthWrite: false }),
);
buddyGuideRing.rotation.x = Math.PI / 2;
buddyGuideMarker.add(buddyGuideRing);
scene.add(buddyGuideMarker);

const buddySettings = {
    enabled: false,
    mode: 'Follow',
    followDistance: 2.5,
    sideOffset: 1.15,
    walkSpeed: 4.5,
    runSpeed: 8,
    guideX: playerMesh.position.x,
    guideZ: playerMesh.position.z,
    status: 'Following',
};
const buddyGuidePoints = new Map();

const buddyController = new BuddyController({
    object: buddyRoot,
    target: playerMesh,
    getCollider: () => worldCollider,
    settings: {
        followDistance: buddySettings.followDistance,
        sideOffset: buddySettings.sideOffset,
        walkSpeed: buddySettings.walkSpeed,
        runSpeed: buddySettings.runSpeed,
    },
    onStateChange: (state) => {
        buddySettings.status = state.motionState;
    },

    onArrive: ({ label }) => {
        buddyGuideMarker.visible = false;
        buddySettings.mode = 'Follow';
        buddySettings.status = `Arrived: ${label}`;
    },
});
buddyController.setEnabled(false);
buddyController.relocateNearTarget();

function setBuddyFollow() {
    buddyController.follow();
    buddyGuideMarker.visible = false;
    buddySettings.mode = 'Follow';
    buddySettings.status = 'Following';
}

function setBuddyWait() {
    buddyController.wait();
    buddyGuideMarker.visible = false;
    buddySettings.mode = 'Wait';
    buddySettings.status = 'Waiting';
}

function guideBuddyTo(position, label = 'Destination') {
    const destination = position?.isVector3
        ? position
        : new THREE.Vector3(Number(position?.x), Number(position?.y), Number(position?.z));
    if (!destination || !Number.isFinite(destination.x + destination.y + destination.z)) return false;
    const accepted = buddyController.guideTo(destination, { label });
    if (!accepted) return false;
    buddyGuideMarker.position.set(destination.x, destination.y - 0.9 + 0.08, destination.z);
    buddyGuideMarker.visible = true;
    buddySettings.mode = 'Guide';
    buddySettings.status = `Guiding to ${label}`;
    return true;
}

function guideBuddyToCoordinates() {
    return guideBuddyTo(
        new THREE.Vector3(
            Number(buddySettings.guideX),
            playerMesh.position.y,
            Number(buddySettings.guideZ),
        ),
        `X ${Number(buddySettings.guideX).toFixed(1)}, Z ${Number(buddySettings.guideZ).toFixed(1)}`,
    );
}

function discoverBuddyGuidePoints(root) {
    buddyGuidePoints.clear();
    root?.traverse((object) => {
        if (!object.name.startsWith('BUDDY_GUIDE_')) return;
        object.updateWorldMatrix(true, false);
        const label = object.name.slice('BUDDY_GUIDE_'.length).replaceAll('_', ' ') || object.name;
        buddyGuidePoints.set(label, object.getWorldPosition(new THREE.Vector3()));
    });
}

window.getBuddyState = () => buddyController.getDebugState();
window.getBuddyGuidePoints = () => Object.fromEntries(
    [...buddyGuidePoints].map(([name, position]) => [name, position.toArray()]),
);
window.buddyFollow = () => setBuddyFollow();
window.buddyWait = () => setBuddyWait();
window.buddyGuideTo = (x, z, label = 'Console destination') => guideBuddyTo(
    new THREE.Vector3(Number(x), playerMesh.position.y, Number(z)),
    label,
);
window.buddyGuideToMarker = (name) => {
    const point = buddyGuidePoints.get(String(name));
    return point ? guideBuddyTo(point, name) : false;
};

window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || isEditingText(event.target) || capturesGameplayInput()) return;
    switch (event.key.toLowerCase()) {
        case 'w': keys.w = true; break;
        case 'a': keys.a = true; break;
        case 's': keys.s = true; break;
        case 'd': keys.d = true; break;
        case ' ': keys.space = true; break;
        case 'shift': keys.shift = true; break;
    }
});

window.addEventListener('keyup', (event) => {
    switch (event.key.toLowerCase()) {
        case 'w': keys.w = false; break;
        case 'a': keys.a = false; break;
        case 's': keys.s = false; break;
        case 'd': keys.d = false; break;
        case ' ': keys.space = false; break;
        case 'shift': keys.shift = false; break;
    }
});
window.addEventListener('blur', clearGameplayInput);
document.addEventListener('focusin', (event) => {
    if (isEditingText(event.target)) clearGameplayInput();
});

// Look at the player initially
controls.target.copy(playerMesh.position);

// Debug Mode & GUI
let isDebugMode = false;
let gui = null;
let billboardFolder = null;
let stats = null;
let sceneEditor = null;
let npcNavigationEditor = null;
let npcNavigationGuiFolder = null;
let rewardExperience = null;
let touchControls = null;
let gameShell = null;
let mapSwitcher = null;
let openWorldAutopilot = null;
let activeRiver = null;
let sunflowerField = null;
let pumpkinField = null;
let windmillSystem = null;
let activeTornado = null;
let vfxFireflies = null;
let vfxDandelions = null;
let vfxBirds = null;
let vfxRainbow = null;
const cameraSettings = {
    distance: 7,
    targetHeight: 2.0,
    lookAheadTime: 0.18,
    maxLookAhead: 2.4,
    followSharpness: 6.5,
    collisionInSharpness: 24,
    collisionOutSharpness: 4,
    collisionMargin: 0.15,
    minDistance: 0.7,
    // Indoors the camera has to tuck in far tighter than outdoors or it sits
    // inside a wall whenever the player stands near one. Applied while a
    // facility interior is active.
    interiorMinDistance: 0.3,
    interiorCollisionMargin: 0.04,
    interiorDistance: 7,
    headingFollow: true,
    headingSharpness: 1.45,
    headingMinSpeed: 0.75,
    headingFullSpeed: 7,
    manualOrbitDelay: 1.35,
};

const timeSettings = {
    timeOfDay: 12.0,
    realtimeSync: false,
    timeMultiplier: 1.0 // Start in daylight; a full day/night cycle takes 48 minutes.
};
const envSettings = {
    sceneFile: DEFAULT_SCENE,
    experimentalMaps: false,
};
let sceneSelectionController = null;

function selectableSceneOptions() {
    return envSettings.experimentalMaps
        ? { ...SCENE_OPTIONS, ...EXPERIMENTAL_SCENE_OPTIONS }
        : SCENE_OPTIONS;
}

function setExperimentalMapsEnabled(enabled) {
    envSettings.experimentalMaps = Boolean(enabled);
    sceneSelectionController?.options(selectableSceneOptions());
    if (
        !envSettings.experimentalMaps &&
        Object.values(EXPERIMENTAL_SCENE_OPTIONS).includes(envSettings.sceneFile)
    ) {
        loadScene(DEFAULT_SCENE);
    }
    return envSettings.experimentalMaps;
}

window.setExperimentalMapsEnabled = setExperimentalMapsEnabled;
window.getSceneSelectionState = () => ({
    defaultScene: DEFAULT_SCENE,
    activeScene: envSettings.sceneFile,
    experimentalMaps: envSettings.experimentalMaps,
    selectableScenes: { ...selectableSceneOptions() },
});
const colliderDebugOverlay = new ColliderDebugOverlay({ scene });
const colliderDebugSettings = {
    enabled: false,
    outlined: 0,
};
const ambientAudio = new AmbientAudioController();
const sunflowerSettings = { spacing: 1.4, jitter: 0.248, windStrength: 0.06, windSpeed: 1.4, offsetY: 0.0, posX: 220, posZ: -134.5 };
const pumpkinSettings = { spacing: 1.4, jitter: 0.4, offsetY: 0.81, posX: 219, posZ: -115 };
const windmillSettings = { scale: 0.125, offsetY: 0.0, posX: 214.5, posZ: -139.5 };
const riverSettings = { waveHeight: 0.35, flowSpeed: 0.5, baseHeight: 0.45 };
const vfxSettings = { fireflyCount: 50, fireflyIntensity: 1.0 };
const perfStats = {
    draws: 0,
    triangles: 0,
    geometries: 0,
    textures: 0,
};
const rewardDebugSettings = {
    eligibility: 'initializing',
    identity: 'none',
    day: '—',
    balance: 0,
    hidden: '0 / 2',
};

function refreshRewardDebugSettings() {
    const state = rewardExperience?.getDebugState();
    rewardDebugSettings.eligibility = state?.eligibility?.status ?? (state?.initialized ? 'unchecked' : 'initializing');
    rewardDebugSettings.identity = state?.activeAccount?.kind === 'profile'
        ? state.activeAccount.maskedContact ?? 'contact'
        : state?.activeAccount?.kind ?? 'none';
    rewardDebugSettings.day = state?.today?.dayKey ?? '—';
    rewardDebugSettings.balance = state?.today?.balance ?? 0;
    const hiddenType = state?.hiddenRewardType ?? REWARD_TYPES.HIDDEN;
    const hiddenClaimed = state?.today?.hiddenClaimedByType?.[hiddenType]
        ?? state?.today?.hiddenClaimed
        ?? 0;
    rewardDebugSettings.hidden = `${hiddenClaimed} / 2`;
}
// Default content handed out across the billboards: some get a single link,
// a couple get a looping playlist of several. Purely starting data — the
// debug panel's Video/Image URL and Playlist fields can override any of it
// per billboard at any time.
const BILLBOARD_CONTENT_DEFAULTS = {
    coldStorage: { mediaUrl: 'https://www.youtube.com/embed/YlP__UO0cHs' },
    mcc: { mediaUrl: 'https://youtu.be/Ub8V3hKmtpI?si=p4S3gMH9oPTZZ7WM' },
    mpp: { mediaUrl: 'https://youtu.be/7LRoVOQ0M_8?si=MG3Aca3XDXPcAGod' },
    city: { mediaUrl: 'https://youtu.be/O_vLp2BYsrs?si=ZwAQjFR71e9Y-4k7' },
    centralJunction: { mediaUrl: 'https://youtube.com/shorts/KFBNeGpr2f8?si=Pnft020Cn1J013Y5' },
    industrialRoad: { mediaUrl: 'https://youtube.com/shorts/ZLiMc0yM844?si=J8wEP8PZlyYilxaX' },
    farmGateway: {
        playlistUrls: [
            'https://www.youtube.com/embed/YlP__UO0cHs',
            'https://youtu.be/7LRoVOQ0M_8?si=MG3Aca3XDXPcAGod',
        ],
    },
    gpp: {
        playlistUrls: [
            'https://txlsvxuazmbkkffkrtms.supabase.co/storage/v1/object/public/Map%20videos/Carbide%20testing.mp4',
            'https://txlsvxuazmbkkffkrtms.supabase.co/storage/v1/object/public/Map%20videos/Carbide%20testing.mp4'
        ],
    },
    gheeEntrance: { mediaUrl: 'https://txlsvxuazmbkkffkrtms.supabase.co/storage/v1/object/public/Map%20videos/Country-Delight-Reviews-SnapYT.App.mp4' },
    gheeWarehouseEntrance: { mediaUrl: 'https://txlsvxuazmbkkffkrtms.supabase.co/storage/v1/object/public/Map%20videos/images/Ozone%20Cleaning%20Banner.png' },
    gheeOverlook: { mediaUrl: 'https://youtube.com/shorts/ZLiMc0yM844?si=J8wEP8PZlyYilxaX' },
};

const billboardDebugSettings = Object.fromEntries(
    ALL_BILLBOARD_DEFINITIONS.map((definition) => {
        const defaults = BILLBOARD_CONTENT_DEFAULTS[definition.id];
        return [definition.id, {
            enabled: true,
            // A single URL — image or video/YouTube, auto-detected — with no
            // separate media-type/resolution controls; the billboard's
            // physical size always derives from whatever this actually loads.
            mediaUrl: defaults?.mediaUrl ?? '',
            media: 'Waiting for a supported exterior map',
            playback: '—',
            panelSize: '—',
            playlistUrls: defaults?.playlistUrls?.join(', ') ?? '',
            playlistHoldSeconds: 3,
            playlistStatus: '—',
        }];
    }),
);
// Position/rotation the debug panel can tune live. Anchor-parented billboards
// (Cold Storage/MCC/MPP) store values local to their anchor node, exactly as
// authored in BILLBOARD_DEFINITIONS; world-space billboards store real world
// coordinates. Either way this mirrors whatever billboardSystem.getTransform
// reports once a map is loaded — see refreshBillboardTransformSettings().
const billboardTransformSettings = Object.fromEntries(
    ALL_BILLBOARD_DEFINITIONS.map((definition) => [definition.id, {
        posX: definition.position[0],
        posY: definition.position[1],
        posZ: definition.position[2],
        rotationYDeg: THREE.MathUtils.radToDeg(definition.rotationY ?? 0),
    }]),
);
let nextCustomBillboardIndex = 1;

function refreshBillboardTransformSettings() {
    if (!billboardSystem) return;
    for (const [id, settings] of Object.entries(billboardTransformSettings)) {
        const transform = billboardSystem.getTransform(id);
        if (!transform) continue;
        settings.posX = transform.position[0];
        settings.posY = transform.position[1];
        settings.posZ = transform.position[2];
        settings.rotationYDeg = THREE.MathUtils.radToDeg(transform.rotationY);
    }
}

function setDebugBillboardTransform(id) {
    const settings = billboardTransformSettings[id];
    if (!settings || !billboardSystem?.getState(id)) return;
    billboardSystem.setTransform(id, {
        position: [settings.posX, settings.posY, settings.posZ],
        rotationY: THREE.MathUtils.degToRad(settings.rotationYDeg),
    });
}

function logBillboardTransforms() {
    if (!billboardSystem) {
        console.info('[billboards] load a main or ghee map first');
        return;
    }
    console.table(
        Object.keys(billboardTransformSettings)
            .filter((id) => billboardSystem.getState(id))
            .map((id) => {
                const transform = billboardSystem.getTransform(id);
                return {
                    id,
                    x: transform.position[0].toFixed(2),
                    y: transform.position[1].toFixed(2),
                    z: transform.position[2].toFixed(2),
                    rotationYDeg: THREE.MathUtils.radToDeg(transform.rotationY).toFixed(1),
                };
            }),
    );
}

// Places a brand new billboard at the player's current position on whichever
// map is currently loaded. Kept live-only (like the sunflower/pumpkin/windmill
// position sliders above) — use "Log Billboard Transforms" to read back the
// final numbers and hand-add them to BILLBOARD_DEFINITIONS/
// GHEE_BILLBOARD_DEFINITIONS in advertising-billboards.js to keep them.
function addDebugBillboardAtPlayer() {
    if (!billboardSystem || !currentBgScene) {
        alert('Load a main or ghee map first.');
        return;
    }
    const isGhee = exteriorSceneFile === SCENES.GCC_MAIN_MAP;
    const id = `custom${isGhee ? 'Ghee' : 'Main'}${nextCustomBillboardIndex++}`;
    const definition = {
        id,
        label: `Custom Billboard (${id})`,
        positionSpace: 'world',
        position: [playerMesh.position.x, playerMesh.position.y + 0.3, playerMesh.position.z],
        rotationY: playerMesh.rotation.y ?? 0,
        accent: '#ffffff',
    };
    billboardDebugSettings[id] = {
        enabled: true,
        mediaUrl: '',
        media: 'Waiting for a supported exterior map',
        playback: '—',
        panelSize: '—',
        playlistUrls: '',
        playlistHoldSeconds: 3,
        playlistStatus: '—',
    };
    billboardTransformSettings[id] = {
        posX: definition.position[0],
        posY: definition.position[1],
        posZ: definition.position[2],
        rotationYDeg: THREE.MathUtils.radToDeg(definition.rotationY),
    };
    billboardSystem.addBillboard(definition, billboardDebugSettings[id]);
    buildBillboardDebugFolder(definition);
    refreshBillboardTransformSettings();
}
const billboardAudioDebugSettings = {
    farDistance: 18,
    volumeLevel: 72,
};
const ambientMusicDebugSettings = {
    enabled: false,
    track: ASSETS.audio.mapMusic[2]?.id ?? '',
    volume: Math.round(ambientAudio.musicVolume * 100),
};
const zoneAmbienceDebugSettings = {
    waterfallEnabled: false,
    waterfallVolume: 60,
    waterfallFullDistance: 6,
    waterfallMaxDistance: 26,
    farmEnabled: false,
    farmVolume: 55,
    farmFullDistance: 12,
    farmMaxDistance: 45,
};

function applyAmbientMusicDebugSettings() {
    ambientAudio.setMusicEnabled(ambientMusicDebugSettings.enabled);
    ambientAudio.setTrack(ambientMusicDebugSettings.track);
    ambientAudio.setMusicVolume(ambientMusicDebugSettings.volume / 100);
}

function applyZoneAmbienceDebugSettings() {
    ambientAudio.setZoneEnabled('waterfall', zoneAmbienceDebugSettings.waterfallEnabled);
    ambientAudio.setZoneVolume('waterfall', zoneAmbienceDebugSettings.waterfallVolume / 100);
    ambientAudio.setZoneDistances('waterfall', {
        fullDistance: zoneAmbienceDebugSettings.waterfallFullDistance,
        maxDistance: zoneAmbienceDebugSettings.waterfallMaxDistance,
    });
    ambientAudio.setZoneEnabled('farm', zoneAmbienceDebugSettings.farmEnabled);
    ambientAudio.setZoneVolume('farm', zoneAmbienceDebugSettings.farmVolume / 100);
    ambientAudio.setZoneDistances('farm', {
        fullDistance: zoneAmbienceDebugSettings.farmFullDistance,
        maxDistance: zoneAmbienceDebugSettings.farmMaxDistance,
    });
}
applyAmbientMusicDebugSettings();
applyZoneAmbienceDebugSettings();
const gppVideoLayoutSettings = {
    screenX: 357.1,
    screenY: 0.8,
    screenZ: -6,
    yawDegrees: -90,
    panelHeight: 15.5,
    bottomClearance: 0.8,
    observationX: 334,
    observationY: 0,
    observationZ: -6.9,
    observationRadius: 1.5,
    saveStatus: 'Enter GPP to edit',
};

function syncGppVideoLayoutSettings(layout) {
    if (!layout) return;
    [
        gppVideoLayoutSettings.screenX,
        gppVideoLayoutSettings.screenY,
        gppVideoLayoutSettings.screenZ,
    ] = layout.screen.position;
    gppVideoLayoutSettings.yawDegrees = layout.screen.yawDegrees;
    gppVideoLayoutSettings.panelHeight = layout.screen.height;
    gppVideoLayoutSettings.bottomClearance = layout.screen.bottomClearance;
    [
        gppVideoLayoutSettings.observationX,
        gppVideoLayoutSettings.observationY,
        gppVideoLayoutSettings.observationZ,
    ] = layout.observation.position;
    gppVideoLayoutSettings.observationRadius = layout.observation.radius;
}

function applyGppVideoLayoutSettings() {
    if (!gppTestingVideoSystem) {
        gppVideoLayoutSettings.saveStatus = 'Enter GPP to edit';
        return false;
    }
    gppTestingVideoSystem.applyLayout({
        version: 1,
        screen: {
            position: [
                gppVideoLayoutSettings.screenX,
                gppVideoLayoutSettings.screenY,
                gppVideoLayoutSettings.screenZ,
            ],
            yawDegrees: gppVideoLayoutSettings.yawDegrees,
            height: gppVideoLayoutSettings.panelHeight,
            bottomClearance: gppVideoLayoutSettings.bottomClearance,
        },
        observation: {
            position: [
                gppVideoLayoutSettings.observationX,
                gppVideoLayoutSettings.observationY,
                gppVideoLayoutSettings.observationZ,
            ],
            radius: gppVideoLayoutSettings.observationRadius,
        },
    });
    gppVideoLayoutSettings.saveStatus = 'Unsaved edits';
    return true;
}

async function saveGppVideoLayout() {
    if (!gppTestingVideoSystem) {
        gppVideoLayoutSettings.saveStatus = 'Enter GPP to save';
        return false;
    }
    applyGppVideoLayoutSettings();
    gppVideoLayoutSettings.saveStatus = 'Saving…';
    try {
        await gppTestingVideoSystem.saveLayout();
        gppVideoLayoutSettings.saveStatus = 'Saved to project';
        return true;
    } catch (error) {
        gppVideoLayoutSettings.saveStatus = `Save failed: ${error.message}`;
        return false;
    }
}

function refreshColliderDebugSettings(state = colliderDebugOverlay.getState()) {
    colliderDebugSettings.outlined = state.count;
    return state;
}

function applyColliderDebugSetting() {
    colliderDebugOverlay.setEnabled(isDebugMode && colliderDebugSettings.enabled);
    colliderDebugOverlay.invalidate();
    return refreshColliderDebugSettings(
        colliderDebugOverlay.update(getActiveEnvironmentRoot(), 0),
    );
}

function getBillboardPlaybackPolicy() {
    return {
        ...activeGraphicsProfile,
        billboardAudioMaxDistance: billboardAudioDebugSettings.farDistance,
        billboardAudioMaxVolume:
            billboardAudioDebugSettings.volumeLevel / 100,
    };
}

function applyBillboardAudioDebugSettings() {
    billboardSystem?.setPlaybackPolicy(getBillboardPlaybackPolicy());
    setMCCDispatchAudioVolume(billboardAudioDebugSettings.volumeLevel / 100);
    gameShell?.setSettings(
        { masterVolume: billboardAudioDebugSettings.volumeLevel },
        { notify: false },
    );
}

function syncBillboardDebugState(id, state) {
    const settings = billboardDebugSettings[id];
    if (!settings || !state) return;
    settings.enabled = state.visible;
    if (state.source && (state.kind === 'youtube' || state.kind === 'video' || state.kind === 'image')) {
        settings.mediaUrl = state.source;
    }
    const resized = state.uploadWidth !== state.sourceWidth ||
        state.uploadHeight !== state.sourceHeight;
    const upload = !resized
        ? ''
        : state.kind === 'youtube'
            ? ` → player ${state.uploadWidth}×${state.uploadHeight}`
            : ` → GPU ${state.uploadWidth}×${state.uploadHeight}`;
    settings.media = `${state.kind} ${state.sourceWidth}×${state.sourceHeight}${upload}`;
    settings.playback = state.playbackStatus ??
        (state.videoPlaying ? 'playing' : 'paused');
    settings.panelSize =
        `${state.panelWidth.toFixed(2)} × ${state.panelHeight.toFixed(2)} m`;
    settings.playlistStatus = state.playlistLength > 1
        ? `Clip ${state.playlistIndex + 1} / ${state.playlistLength}${state.playbackStatus === 'holding' ? ' (holding)' : ''}`
        : '—';
}

function markBillboardDebugUnavailable() {
    for (const settings of Object.values(billboardDebugSettings)) {
        settings.media = 'Waiting for a supported exterior map';
        settings.playback = '—';
        settings.panelSize = '—';
        settings.playlistStatus = '—';
    }
}

function setDebugBillboardVisible(id, enabled) {
    billboardDebugSettings[id].enabled = Boolean(enabled);
    if (billboardSystem?.getState(id)) billboardSystem.setVisible(id, enabled);
}

// Single entry point for the "Video/Image URL" field: the billboard
// auto-detects image vs. video/YouTube from the URL and auto-sizes its
// physical panel to whatever that media actually reports — no separate
// media-type or resolution controls.
async function setDebugBillboardMedia(id) {
    const settings = billboardDebugSettings[id];
    if (!settings || !billboardSystem?.getState(id)) return;
    try {
        if (settings.mediaUrl) {
            settings.media = 'Loading — look at billboard to play';
            settings.playback = 'standby';
        }
        await billboardSystem.setMedia(id, settings.mediaUrl);
    } catch (error) {
        settings.media = `Media error: ${error.message}`;
        settings.playback = 'error';
        console.warn(`[billboards] failed to set media for ${id}`, error);
    }
}

// Parses the comma-separated "Playlist URLs" field and hands it to the
// billboard: it plays each entry in order, freezes on the last frame for
// Hold Seconds once one ends, then advances to the next, looping forever.
// Entries can be YouTube links or direct video file URLs, mixed freely.
async function setDebugBillboardPlaylist(id) {
    const settings = billboardDebugSettings[id];
    if (!settings) return;
    const urls = settings.playlistUrls
        .split(',')
        .map((url) => url.trim())
        .filter(Boolean);
    if (!billboardSystem?.getState(id)) return;
    try {
        await billboardSystem.setPlaylist(id, urls, {}, settings.playlistHoldSeconds);
    } catch (error) {
        settings.media = `Playlist error: ${error.message}`;
        settings.playback = 'error';
        console.warn(`[billboards] failed to set playlist for ${id}`, error);
    }
}

function setDebugBillboardPlaylistHold(id) {
    const settings = billboardDebugSettings[id];
    if (!settings || !billboardSystem?.getState(id)) return;
    billboardSystem.setPlaylistHoldSeconds(id, settings.playlistHoldSeconds);
}

function clearDebugBillboardPlaylist(id) {
    const settings = billboardDebugSettings[id];
    if (settings) settings.playlistUrls = '';
    if (billboardSystem?.getState(id)) billboardSystem.clearPlaylist(id);
}

// Builds one lil-gui sub-folder for a billboard (media controls + a
// Position & Rotation editor). Called once per entry in
// ALL_BILLBOARD_DEFINITIONS when the debug panel first opens, and again from
// addDebugBillboardAtPlayer() for any billboard created afterwards — both
// paths need billboardFolder (the panel's "Dynamic Advertising Billboards"
// folder) to already exist.
function buildBillboardDebugFolder(definition) {
    if (!billboardFolder) return null;
    const settings = billboardDebugSettings[definition.id];
    const folder = billboardFolder.addFolder(definition.label);
    folder.add(settings, 'enabled')
        .name('Enabled')
        .onChange((enabled) => {
            setDebugBillboardVisible(definition.id, enabled);
        })
        .listen();
    folder.add(settings, 'mediaUrl')
        .name('Video / Image URL')
        .onFinishChange(() => {
            void setDebugBillboardMedia(definition.id);
        });
    folder.add({
        reloadMedia: () => void setDebugBillboardMedia(definition.id),
    }, 'reloadMedia').name('Load / Reload Media');
    const mediaController = folder.add(settings, 'media')
        .name('Active Media')
        .listen();
    const sizeController = folder.add(settings, 'panelSize')
        .name('Physical Panel')
        .listen();
    const playbackController = folder.add(settings, 'playback')
        .name('Video Playback')
        .listen();
    if (mediaController.disable) mediaController.disable();
    if (sizeController.disable) sizeController.disable();
    if (playbackController.disable) playbackController.disable();

    const playlistFolder = folder.addFolder('Playlist (multiple videos)');
    playlistFolder.add(settings, 'playlistUrls')
        .name('Video URLs (comma-separated)')
        .onFinishChange(() => {
            void setDebugBillboardPlaylist(definition.id);
        });
    playlistFolder.add(settings, 'playlistHoldSeconds', 0.5, 10, 0.5)
        .name('Hold Last Frame (s)')
        .onChange(() => setDebugBillboardPlaylistHold(definition.id));
    const playlistStatusController = playlistFolder.add(settings, 'playlistStatus')
        .name('Now Playing')
        .listen();
    if (playlistStatusController.disable) playlistStatusController.disable();
    playlistFolder.add({
        clearPlaylist: () => clearDebugBillboardPlaylist(definition.id),
    }, 'clearPlaylist').name('Clear Playlist');

    const transformSettings = billboardTransformSettings[definition.id];
    const transformFolder = folder.addFolder('Position & Rotation');
    transformFolder.add(transformSettings, 'posX', -400, 400, 0.05)
        .name('Position X')
        .listen()
        .onChange(() => setDebugBillboardTransform(definition.id));
    transformFolder.add(transformSettings, 'posY', -20, 40, 0.02)
        .name('Position Y')
        .listen()
        .onChange(() => setDebugBillboardTransform(definition.id));
    transformFolder.add(transformSettings, 'posZ', -400, 400, 0.05)
        .name('Position Z')
        .listen()
        .onChange(() => setDebugBillboardTransform(definition.id));
    transformFolder.add(transformSettings, 'rotationYDeg', -180, 180, 1)
        .name('Rotation Y (deg)')
        .listen()
        .onChange(() => setDebugBillboardTransform(definition.id));
    return folder;
}

function toggleDebugMode() {
    isDebugMode = !isDebugMode;
    window.__farmIsDebug = isDebugMode;
    rewardExperience?.setDebug(isDebugMode);
    touchControls?.setDebugActive(isDebugMode);
    sceneEditor?.setDebugEnabled(isDebugMode);
    applyColliderDebugSetting();

    if (isDebugMode) {
        if (!stats) {
            stats = new Stats();
            stats.dom.style.position = 'absolute';
            stats.dom.style.top = '0px';
            document.body.appendChild(stats.dom);
            if (IS_TOUCH) {
                stats.dom.id = 'mobile-fps';
                stats.dom.style.transformOrigin = 'top left';
                stats.dom.style.transform = 'scale(1.6)';
            }
        } else {
            stats.dom.style.display = 'block';
        }

        if (!gui) {
            gui = new GUI();
            gui.domElement.style.top = 'calc(env(safe-area-inset-top, 0px) + 132px)';
            gui.domElement.style.maxHeight = 'calc(100dvh - env(safe-area-inset-top, 0px) - 144px)';

            const timeFolder = gui.addFolder('Time & Day/Night');
            timeFolder.add(timeSettings, 'timeOfDay', 0.0, 24.0).name('Time of Day').listen();
            timeFolder.add(timeSettings, 'realtimeSync').name('Realtime Sync');
            timeFolder.add(timeSettings, 'timeMultiplier', 1.0, 5000.0).name('Time Multiplier');

            const sunflowerFolder = gui.addFolder('Sunflowers');
            sunflowerFolder.add(sunflowerSettings, 'spacing', 0.2, 2.0).name('Spacing').onChange(updateSunflowers);
            sunflowerFolder.add(sunflowerSettings, 'jitter', 0.0, 1.0).name('Jitter').onChange(updateSunflowers);
            sunflowerFolder.add(sunflowerSettings, 'posX', 100.0, 300.0).name('Position X').onChange(updateSunflowers);
            sunflowerFolder.add(sunflowerSettings, 'offsetY', -1.0, 2.0).name('Pivot Height').onChange(updateSunflowers);
            sunflowerFolder.add(sunflowerSettings, 'posZ', -300.0, 0.0).name('Position Z').onChange(updateSunflowers);
            sunflowerFolder.add(sunflowerSettings, 'windStrength', 0.0, 0.2).name('Wind Strength').onChange(updateWind);
            sunflowerFolder.add(sunflowerSettings, 'windSpeed', 0.0, 5.0).name('Wind Speed').onChange(updateWind);

            function updateSunflowers() {
                if (!sunflowerField) return;
                const sunflowerStartX = sunflowerSettings.posX - (8 * sunflowerSettings.spacing) / 2;
                const sunflowerStartZ = sunflowerSettings.posZ - (5 * sunflowerSettings.spacing) / 2;
                sunflowerField.scatter(sunflowerStartX, sunflowerStartZ, {
                    rows: 5, cols: 8,
                    spacing: sunflowerSettings.spacing,
                    jitter: sunflowerSettings.jitter,
                    offsetY: sunflowerSettings.offsetY
                });
            }

            const pumpkinFolder = gui.addFolder('Pumpkins');
            pumpkinFolder.add(pumpkinSettings, 'spacing', 0.2, 2.0).name('Spacing').onChange(updatePumpkins);
            pumpkinFolder.add(pumpkinSettings, 'jitter', 0.0, 1.0).name('Jitter').onChange(updatePumpkins);
            pumpkinFolder.add(pumpkinSettings, 'posX', 100.0, 300.0).name('Position X').onChange(updatePumpkins);
            pumpkinFolder.add(pumpkinSettings, 'offsetY', -1.0, 2.0).name('Pivot Height').onChange(updatePumpkins);
            pumpkinFolder.add(pumpkinSettings, 'posZ', -300.0, 0.0).name('Position Z').onChange(updatePumpkins);

            function updatePumpkins() {
                if (!pumpkinField) return;
                const pumpkinStartX = pumpkinSettings.posX - (8 * pumpkinSettings.spacing) / 2;
                const pumpkinStartZ = pumpkinSettings.posZ - (5 * pumpkinSettings.spacing) / 2;
                pumpkinField.scatter(pumpkinStartX, pumpkinStartZ, {
                    rows: 5, cols: 8,
                    spacing: pumpkinSettings.spacing,
                    jitter: pumpkinSettings.jitter,
                    offsetY: pumpkinSettings.offsetY
                });
            }

            const windmillFolder = gui.addFolder('Windmill');
            windmillFolder.add(windmillSettings, 'scale', 0.01, 2.0).name('Scale').onChange(updateWindmills);
            windmillFolder.add(windmillSettings, 'posX', 100.0, 300.0).name('Position X').onChange(updateWindmills);
            windmillFolder.add(windmillSettings, 'offsetY', -50.0, 50.0).name('Height Offset').onChange(updateWindmills);
            windmillFolder.add(windmillSettings, 'posZ', -300.0, 0.0).name('Position Z').onChange(updateWindmills);

            function updateWindmills() {
                if (!windmillSystem || windmillSystem.instances.length === 0) return;
                const inst = windmillSystem.instances[0]; // assuming 1 windmill for now
                inst.root.scale.setScalar(windmillSettings.scale);
                inst.root.position.set(windmillSettings.posX, windmillSettings.offsetY, windmillSettings.posZ);
            }

            function updateWind() {
                if (!sunflowerField) return;
                for (const mat of [sunflowerField.stemMat, sunflowerField.headMat, sunflowerField.petalMat]) {
                    const shader = mat.userData.shader;
                    if (shader) {
                        shader.uniforms.uWindStrength.value = sunflowerSettings.windStrength;
                        shader.uniforms.uWindSpeed.value = sunflowerSettings.windSpeed;
                    }
                }
            }

            const envFolder = gui.addFolder('Environment');
            sceneSelectionController = envFolder
                .add(envSettings, 'sceneFile', selectableSceneOptions())
                .name('Scene')
                .onChange((val) => {
                    loadScene(val);
                });
            envFolder.add(envSettings, 'experimentalMaps')
                .name('Experimental Maps')
                .onChange(setExperimentalMapsEnabled);
            envFolder.add(colliderDebugSettings, 'enabled')
                .name('Outline All Colliders')
                .onChange(applyColliderDebugSetting);
            const colliderCountController = envFolder
                .add(colliderDebugSettings, 'outlined')
                .name('Outlined Colliders')
                .listen();
            if (colliderCountController.disable) colliderCountController.disable();
            envFolder.add({
                printColliderNames: () => console.table(
                    colliderDebugOverlay.getState().names.map((name) => ({ collider: name })),
                ),
            }, 'printColliderNames').name('Print Collider Names');

            const exportData = {
                exportCurrentScene: function () {
                    if (currentBgScene) {
                        const restoreEditorMaterials = sceneEditor?.beginExport() ?? (() => {});
                        exportGLTF(currentBgScene, sceneEditor?.exportFilename() ?? 'scene-edited.glb', restoreEditorMaterials);
                    } else {
                        alert("No scene to export.");
                    }
                }
            };
            envFolder.add(exportData, 'exportCurrentScene').name('Download Edited GLB');

            const ambientMusicFolder = gui.addFolder('Ambient Music');
            ambientMusicFolder.add(ambientMusicDebugSettings, 'enabled')
                .name('Enabled')
                .onChange(applyAmbientMusicDebugSettings);
            ambientMusicFolder.add(ambientMusicDebugSettings, 'track', ambientAudio.getTrackOptions())
                .name('Track')
                .onChange(applyAmbientMusicDebugSettings);
            ambientMusicFolder.add(ambientMusicDebugSettings, 'volume', 0, 100, 1)
                .name('Volume (%)')
                .onChange(applyAmbientMusicDebugSettings);

            const zoneAmbienceFolder = gui.addFolder('Zone Ambience');
            const waterfallFolder = zoneAmbienceFolder.addFolder('Waterfall (Main Map)');
            waterfallFolder.add(zoneAmbienceDebugSettings, 'waterfallEnabled')
                .name('Enabled')
                .onChange(applyZoneAmbienceDebugSettings);
            waterfallFolder.add(zoneAmbienceDebugSettings, 'waterfallVolume', 0, 100, 1)
                .name('Volume (%)')
                .onChange(applyZoneAmbienceDebugSettings);
            waterfallFolder.add(zoneAmbienceDebugSettings, 'waterfallFullDistance', 0, 40, 0.5)
                .name('Full Volume Distance (m)')
                .onChange(applyZoneAmbienceDebugSettings);
            waterfallFolder.add(zoneAmbienceDebugSettings, 'waterfallMaxDistance', 1, 100, 0.5)
                .name('Far Distance (m)')
                .onChange(applyZoneAmbienceDebugSettings);
            const farmZoneFolder = zoneAmbienceFolder.addFolder('Farm (Main Map)');
            farmZoneFolder.add(zoneAmbienceDebugSettings, 'farmEnabled')
                .name('Enabled')
                .onChange(applyZoneAmbienceDebugSettings);
            farmZoneFolder.add(zoneAmbienceDebugSettings, 'farmVolume', 0, 100, 1)
                .name('Volume (%)')
                .onChange(applyZoneAmbienceDebugSettings);
            farmZoneFolder.add(zoneAmbienceDebugSettings, 'farmFullDistance', 0, 60, 0.5)
                .name('Full Volume Distance (m)')
                .onChange(applyZoneAmbienceDebugSettings);
            farmZoneFolder.add(zoneAmbienceDebugSettings, 'farmMaxDistance', 1, 150, 0.5)
                .name('Far Distance (m)')
                .onChange(applyZoneAmbienceDebugSettings);

            billboardFolder = gui.addFolder('Dynamic Advertising Billboards');
            const billboardAudioFolder = billboardFolder.addFolder('Proximity Audio');
            billboardAudioFolder.add(
                billboardAudioDebugSettings,
                'farDistance',
                2,
                60,
                1,
            )
                .name('Far Distance (m)')
                .onChange(applyBillboardAudioDebugSettings)
                .listen();
            billboardAudioFolder.add(
                billboardAudioDebugSettings,
                'volumeLevel',
                0,
                100,
                1,
            )
                .name('Volume Level (%)')
                .onChange(applyBillboardAudioDebugSettings)
                .listen();
            billboardFolder.add({ addBillboard: () => addDebugBillboardAtPlayer() }, 'addBillboard')
                .name('Add Billboard At Player');
            billboardFolder.add({ logTransforms: () => logBillboardTransforms() }, 'logTransforms')
                .name('Log Billboard Transforms');
            for (const definition of ALL_BILLBOARD_DEFINITIONS) {
                buildBillboardDebugFolder(definition);
            }

            const gppVideoFolder = gui.addFolder('GPP Testing Video Layout');
            for (const [property, label, minimum, maximum, step] of [
                ['screenX', 'Screen X', -500, 500, 0.1],
                ['screenY', 'Screen Y', -10, 30, 0.1],
                ['screenZ', 'Screen Z', -200, 200, 0.1],
                ['yawDegrees', 'Screen Yaw', -180, 180, 1],
                ['panelHeight', 'Panel Height', 1, 20, 0.1],
                ['bottomClearance', 'Bottom Clearance', 0, 10, 0.1],
                ['observationX', 'Observe X', -500, 500, 0.1],
                ['observationY', 'Observe Y', -10, 30, 0.1],
                ['observationZ', 'Observe Z', -200, 200, 0.1],
                ['observationRadius', 'Observe Radius', 0.5, 10, 0.1],
            ]) {
                gppVideoFolder.add(gppVideoLayoutSettings, property, minimum, maximum, step)
                    .name(label)
                    .listen()
                    .onChange(applyGppVideoLayoutSettings);
            }
            gppVideoFolder.add({ reset: () => {
                if (!gppTestingVideoSystem) {
                    gppVideoLayoutSettings.saveStatus = 'Enter GPP to reset';
                    return;
                }
                syncGppVideoLayoutSettings(gppTestingVideoSystem.resetLayout());
                gppVideoLayoutSettings.saveStatus = 'Defaults restored · unsaved';
            } }, 'reset').name('Reset Layout');
            gppVideoFolder.add({ save: () => void saveGppVideoLayout() }, 'save')
                .name('Save Layout to Project');
            const gppVideoSaveController = gppVideoFolder
                .add(gppVideoLayoutSettings, 'saveStatus')
                .name('Save Status')
                .listen();
            if (gppVideoSaveController.disable) gppVideoSaveController.disable();
            gppVideoFolder.close();

            const editorFolder = gui.addFolder('World, Road & River Editor');
            sceneEditor?.installGui(editorFolder);
            npcNavigationGuiFolder = editorFolder;
            
            const vfxFolder = gui.addFolder('VFX (Fireflies)');
            vfxFolder.add(vfxSettings, 'fireflyCount', 0, 150).step(1).name('Count').onChange(val => {
                if (vfxFireflies) {
                    vfxFireflies.mesh.material.uniforms.uCount.value = Math.round(
                        val * activeGraphicsProfile.fireflyScale,
                    );
                }
            });
            vfxFolder.add(vfxSettings, 'fireflyIntensity', 0, 1).name('Intensity').onChange(val => {
                if (vfxFireflies) {
                    vfxFireflies.mesh.material.uniforms.uIntensity.value = val;
                }
            });

            const camFolder = gui.addFolder('Camera & Player');
            camFolder.add(cameraSettings, 'distance', 3, 30, 0.25).name('Camera Distance');
            camFolder.add(cameraSettings, 'followSharpness', 2, 15, 0.25).name('Camera Follow');
            camFolder.add(cameraSettings, 'lookAheadTime', 0, 0.45, 0.01).name('Camera Look Ahead');
            camFolder.add(cameraSettings, 'headingFollow').name('Follow Move Heading');
            camFolder.add(cameraSettings, 'headingSharpness', 0.25, 4, 0.05).name('Heading Smoothness');
            camFolder.add(cameraSettings, 'manualOrbitDelay', 0, 3, 0.05).name('Manual Orbit Hold');
            camFolder.add(cameraSettings, 'collisionOutSharpness', 1, 12, 0.25).name('Collision Recovery');
            camFolder.add(playerSettings, 'speed', 1, 30, 0.5).name('Walk Speed');
            camFolder.add(playerSettings, 'runMultiplier', 1, 2.5, 0.05).name('Run Multiplier');
            camFolder.add(playerSettings, 'acceleration', 5, 80, 1).name('Acceleration');
            camFolder.add(playerSettings, 'braking', 5, 100, 1).name('Braking');
            camFolder.add(playerSettings, 'turnResponsiveness', 2, 20, 0.5).name('Turn Response');
            camFolder.add(playerSettings, 'jumpVelocity', 5, 30).name('Jump Power');
            camFolder.add(playerSettings, 'character', CHARACTER_MODELS).name('Character Model').onChange(applyCharacterSelection);

            const buddyFolder = gui.addFolder('Assistant Companion');
            buddyFolder.add(buddySettings, 'enabled').name('Enabled').onChange((enabled) => {
                buddyController.setEnabled(enabled);
            });

            buddyFolder.add(buddySettings, 'mode', ['Follow', 'Wait']).name('Behavior').onChange((mode) => {
                if (mode === 'Wait') setBuddyWait();
                else setBuddyFollow();
            });
            buddyFolder.add(buddySettings, 'followDistance', 1.25, 6, 0.1).name('Follow Distance').onChange((value) => {
                buddyController.configure({ followDistance: value });
            });
            buddyFolder.add(buddySettings, 'sideOffset', -3, 3, 0.1).name('Side Offset').onChange((value) => {
                buddyController.configure({ sideOffset: value });
            });
            buddyFolder.add(buddySettings, 'walkSpeed', 1, 10, 0.25).name('Walk Speed').onChange((value) => {
                buddyController.configure({ walkSpeed: value });
            });
            buddyFolder.add(buddySettings, 'runSpeed', 3, 16, 0.25).name('Catch-up Speed').onChange((value) => {
                buddyController.configure({ runSpeed: value });
            });
            buddyFolder.add(buddySettings, 'guideX', -1000, 1000, 0.5).name('Guide X');
            buddyFolder.add(buddySettings, 'guideZ', -1000, 1000, 0.5).name('Guide Z');
            const buddyActionsGui = {
                followMe: () => setBuddyFollow(),
                waitHere: () => setBuddyWait(),
                copyPlayerPosition: () => {
                    buddySettings.guideX = playerMesh.position.x;
                    buddySettings.guideZ = playerMesh.position.z;
                },
                guideToXZ: () => guideBuddyToCoordinates(),
            };
            buddyFolder.add(buddyActionsGui, 'followMe').name('Follow Me');
            buddyFolder.add(buddyActionsGui, 'waitHere').name('Wait Here');
            buddyFolder.add(buddyActionsGui, 'copyPlayerPosition').name('Copy Player X/Z');
            buddyFolder.add(buddyActionsGui, 'guideToXZ').name('Guide to X/Z');
            const buddyStatusController = buddyFolder.add(buddySettings, 'status').name('Status').listen();
            if (buddyStatusController.disable) buddyStatusController.disable();

            const graphicsFolder = gui.addFolder('Graphics Quality');
            graphicsFolder.add(graphicsSettings, 'preset', GRAPHICS_PRESET_OPTIONS)
                .name('Device Preset')
                .onChange((value) => applyGraphicsQuality(value));
            graphicsFolder.add(graphicsSettings, 'resolutionScale', 0.5, 1.25, 0.05)
                .name('Resolution Scale')
                .onChange(() => applyGraphicsPixelRatio());
            graphicsFolder.add(graphicsSettings, 'celShading', CEL_SHADING_OPTIONS)
                .name('Cel Shading')
                .onChange((value) => setCelShading(value));
            graphicsFolder.add(graphicsSettings, 'abetoCel', ABETO_CEL_OPTIONS)
                .name('Abeto-style Cel')
                .onChange((value) => setAbetoCel(value));
            graphicsFolder.add(graphicsSettings, 'outlines', OUTLINE_OPTIONS)
                .name('Cel Outlines')
                .onChange((value) => setOutlines(value));
            const graphicsActiveController = graphicsFolder
                .add(graphicsSettings, 'active')
                .name('Active Profile')
                .listen();
            const graphicsCelController = graphicsFolder
                .add(graphicsSettings, 'activeCelShading')
                .name('Active Cel Mode')
                .listen();
            const graphicsAbetoController = graphicsFolder
                .add(graphicsSettings, 'activeAbetoCel')
                .name('Active Abeto Cel')
                .listen();
            const graphicsOutlineController = graphicsFolder
                .add(graphicsSettings, 'activeOutlines')
                .name('Active Outlines')
                .listen();
            const graphicsRendererController = graphicsFolder
                .add(graphicsSettings, 'renderer')
                .name('Detected Renderer');
            if (graphicsActiveController.disable) graphicsActiveController.disable();
            if (graphicsCelController.disable) graphicsCelController.disable();
            if (graphicsAbetoController.disable) graphicsAbetoController.disable();
            if (graphicsOutlineController.disable) graphicsOutlineController.disable();
            if (graphicsRendererController.disable) graphicsRendererController.disable();

            const perfFolder = gui.addFolder('Performance Stats');
            perfFolder.add(perfStats, 'draws').name('Draw Calls').listen();
            perfFolder.add(perfStats, 'triangles').name('Triangles').listen();
            perfFolder.add(perfStats, 'geometries').name('Geometries').listen();
            perfFolder.add(perfStats, 'textures').name('Textures').listen();

            const rewardsFolder = gui.addFolder('Journey Rewards');
            const rewardEligibilityController = rewardsFolder.add(rewardDebugSettings, 'eligibility').name('Eligibility').listen();
            const rewardIdentityController = rewardsFolder.add(rewardDebugSettings, 'identity').name('Identity').listen();
            const rewardDayController = rewardsFolder.add(rewardDebugSettings, 'day').name('Reward Day').listen();
            const rewardBalanceController = rewardsFolder.add(rewardDebugSettings, 'balance').name('Balance').listen();
            const rewardHiddenController = rewardsFolder.add(rewardDebugSettings, 'hidden').name('Hidden Found').listen();
            for (const controller of [rewardEligibilityController, rewardIdentityController, rewardDayController, rewardBalanceController, rewardHiddenController]) {
                if (controller.disable) controller.disable();
            }
            rewardsFolder.add({ openRewards: () => rewardExperience?.ui.setOpen(true) }, 'openRewards').name('Open Rewards');
            rewardsFolder.add({ printState: () => console.log(rewardExperience?.getDebugState()) }, 'printState').name('Print Reward State');

            const lightFolder = gui.addFolder('Lighting');
            lightFolder.add(ambientLight, 'intensity', 0, 5).name('Ambient Intensity');
            lightFolder.add(dirLight, 'intensity', 0, 5).name('Directional Intensity');
            lightFolder.add(dirLight.position, 'x', -50, 50).name('Dir Light X');
            lightFolder.add(dirLight.position, 'y', -50, 50).name('Dir Light Y');
            lightFolder.add(dirLight.position, 'z', -50, 50).name('Dir Light Z');

            const riverFolder = gui.addFolder('River System');
            function applyRiverSettings() {
                if (!activeRiver) return;
                activeRiver.river.material.uniforms.uWaveHeight.value = riverSettings.waveHeight;
                activeRiver.river.material.uniforms.uFlowSpeed.value = riverSettings.flowSpeed;
                activeRiver.river.material.uniforms.uBaseHeight.value = riverSettings.baseHeight;
            }
            riverFolder.add(riverSettings, 'waveHeight', 0.0, 2.0).name('Wave Height').onChange(applyRiverSettings);
            riverFolder.add(riverSettings, 'flowSpeed', 0.0, 5.0).name('Flow Speed').onChange(applyRiverSettings);
            riverFolder.add(riverSettings, 'baseHeight', -2.0, 2.0).name('Water Level').onChange(applyRiverSettings);

            const wxFolder = gui.addFolder('Weather');
            const wxSettings = { condition: 'clear', status: 'Idle' };
            wxFolder.add(wxSettings, 'condition', Object.keys(CONDITIONS)).name('Condition').onChange(val => {
                weatherSystem.setCondition(val);
            });

            const wxActions = {
                fetchLive: () => {
                    wxSettings.status = 'Fetching...';
                    weatherSystem.fetchLive();
                }
            };
            wxFolder.add(wxActions, 'fetchLive').name('Live Weather (Geo)');
            wxFolder.add(wxSettings, 'status').name('Debug').listen().disable();
            weatherSystem.onStatusChange = (msg) => {
                wxSettings.status = msg;
                const hud = document.getElementById('weather-hud');
                if (hud) {
                    hud.innerText = msg;
                    hud.style.display = 'block';
                }
                console.log('[Weather]', msg);
            };

            window.animalEditParams = {
                enableEdit: false,
                freezeChickens: false,
                loadChickenSliders: () => {
                    if (window.chickenGUIFolder) {
                        window.chickenGUIFolder.destroy();
                    }
                    window.chickenGUIFolder = gui.addFolder('Chicken Layout');
                    let cIndex = 1;
                    activeAnimals.forEach(a => {
                        if (a.mesh.userData.isChicken) {
                            const folder = window.chickenGUIFolder.addFolder('Chicken ' + cIndex++);
                            folder.add(a.mesh.position, 'x', -500, 500).name('Pos X').listen();
                            folder.add(a.mesh.position, 'y', -10, 50).name('Pos Y').listen();
                            folder.add(a.mesh.position, 'z', -500, 500).name('Pos Z').listen();
                            folder.add(a.mesh.rotation, 'x', -Math.PI, Math.PI).name('Rotation X').listen();
                            folder.add(a.mesh.rotation, 'y', -Math.PI, Math.PI).name('Rotation Y').listen();
                            folder.add(a.mesh.rotation, 'z', -Math.PI, Math.PI).name('Rotation Z').listen();

                            a.mesh.userData.guiScale = a.mesh.scale.x / 0.01;
                            folder.add(a.mesh.userData, 'guiScale', 0.1, 10).name('Scale (Normalized)').listen().onChange(v => {
                                a.mesh.scale.setScalar(0.01 * v);
                            });
                        }
                    });
                    window.chickenGUIFolder.open();
                }
            };
            gui.add(window.animalEditParams, 'enableEdit').name('Enable Animal Edit (Double Click)');
            gui.add(window.animalEditParams, 'freezeChickens').name('Freeze Chickens (Stop Wandering)');
            gui.add(window.animalEditParams, 'loadChickenSliders').name('Load Chicken Sliders');

            const farmFolder = gui.addFolder('Farm Boundaries');
            window.farmGUIParams = {
                f3W: 1.9, f3D: 1.9, f3X: 0, f3Z: 0, f3Den: 15,
                f4wW: 1.8, f4wD: 1.9, f4wX: 0, f4wZ: 0, f4wDen: 12,
                f4cW: 1.75, f4cD: 1.9, f4cX: 0, f4cZ: 0, f4cDen: 1
            };
            const updateFarms = () => {
                if (window.farmBounds) {
                    if (window.farmBounds['Farm 3 (Rice)']) window.farmBounds['Farm 3 (Rice)'].updateLayout(window.farmGUIParams.f3W, window.farmGUIParams.f3D, window.farmGUIParams.f3X, window.farmGUIParams.f3Z, window.farmGUIParams.f3Den);
                    if (window.farmBounds['Farm 4 (Wheat)']) window.farmBounds['Farm 4 (Wheat)'].updateLayout(window.farmGUIParams.f4wW, window.farmGUIParams.f4wD, window.farmGUIParams.f4wX, window.farmGUIParams.f4wZ, window.farmGUIParams.f4wDen);
                    if (window.farmBounds['Farm 4 (Sugarcane)']) window.farmBounds['Farm 4 (Sugarcane)'].updateLayout(window.farmGUIParams.f4cW, window.farmGUIParams.f4cD, window.farmGUIParams.f4cX, window.farmGUIParams.f4cZ, window.farmGUIParams.f4cDen);

                    const boundsDiv = document.getElementById('farm-bounds-debug');
                    if (boundsDiv) {
                        let html = '<b>Farm Boundaries:</b><br/>';
                        for (let key in window.farmBounds) {
                            const b = window.farmBounds[key];
                            let activeW = b.width;
                            let activeD = b.depth;
                            if (key.includes('3')) { activeW *= window.farmGUIParams.f3W; activeD *= window.farmGUIParams.f3D; }
                            if (key.includes('Wheat')) { activeW *= window.farmGUIParams.f4wW; activeD *= window.farmGUIParams.f4wD; }
                            if (key.includes('Sugarcane')) { activeW *= window.farmGUIParams.f4cW; activeD *= window.farmGUIParams.f4cD; }
                            html += `${key}: Width ${activeW.toFixed(2)} x Length ${activeD.toFixed(2)}<br/>`;
                        }
                        boundsDiv.innerHTML = html;
                    }
                }
            };
            farmFolder.add(window.farmGUIParams, 'f3W', 0.1, 3.0).name('Rice Width').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f3D', 0.1, 3.0).name('Rice Depth').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f3X', -50, 50).name('Rice Offset X').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f3Z', -50, 50).name('Rice Offset Z').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f3Den', 0.1, 15.0).name('Rice Density').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4wW', 0.1, 3.0).name('Wheat Width').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4wD', 0.1, 3.0).name('Wheat Depth').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4wX', -50, 50).name('Wheat Offset X').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4wZ', -50, 50).name('Wheat Offset Z').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4wDen', 0.1, 15.0).name('Wheat Density').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4cW', 0.1, 3.0).name('Sugarcane Width').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4cD', 0.1, 3.0).name('Sugarcane Depth').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4cX', -50, 50).name('Sugarcane Offset X').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4cZ', -50, 50).name('Sugarcane Offset Z').onChange(updateFarms);
            farmFolder.add(window.farmGUIParams, 'f4cDen', 0.1, 15.0).name('Sugarcane Density').onChange(updateFarms);
        }
        gui.show();

        if (!IS_TOUCH) {
            let boundsDiv = document.getElementById('farm-bounds-debug');
            if (!boundsDiv) {
                boundsDiv = document.createElement('div');
                boundsDiv.id = 'farm-bounds-debug';
                boundsDiv.style.position = 'absolute';
                boundsDiv.style.bottom = '20px';
                boundsDiv.style.left = '20px';
                boundsDiv.style.color = 'white';
                boundsDiv.style.backgroundColor = 'rgba(0,0,0,0.7)';
                boundsDiv.style.padding = '10px';
                boundsDiv.style.fontFamily = 'monospace';
                boundsDiv.style.pointerEvents = 'none';
                boundsDiv.style.zIndex = '9999';
                document.body.appendChild(boundsDiv);
            }
            boundsDiv.style.display = 'block';

            let html = '<b>Farm Boundaries:</b><br/>';
            if (window.farmBounds && Object.keys(window.farmBounds).length > 0) {
                for (let key in window.farmBounds) {
                    const b = window.farmBounds[key];
                    html += `${key}: Width ${b.width.toFixed(2)} x Length ${b.depth.toFixed(2)}<br/>`;
                }
            } else {
                html += 'No farms loaded.';
            }
            boundsDiv.innerHTML = html;
        } else {
            const boundsDiv = document.getElementById('farm-bounds-debug');
            if (boundsDiv) boundsDiv.style.display = 'none';
        }

    } else {
        if (gui) gui.hide();
        if (stats) stats.dom.style.display = 'none';

        const boundsDiv = document.getElementById('farm-bounds-debug');
        if (boundsDiv) boundsDiv.style.display = 'none';

        transformControl.detach();
    }
}
controls.target.copy(playerMesh.position);

// Add some lighting
const ambientLight = new THREE.AmbientLight(0xffffff, 1.2);
scene.add(ambientLight);
const dirLight = new THREE.DirectionalLight(0xffffff, 1.5);
dirLight.position.set(10, 10, 10);
dirLight.castShadow = true;
dirLight.shadow.mapSize.width = 2048;
dirLight.shadow.mapSize.height = 2048;
dirLight.shadow.camera.near = 1;
dirLight.shadow.camera.far = 280;
dirLight.shadow.camera.left = -48;
dirLight.shadow.camera.right = 48;
dirLight.shadow.camera.top = 48;
dirLight.shadow.camera.bottom = -48;
dirLight.shadow.bias = -0.00015;
dirLight.shadow.normalBias = 0.035;
scene.add(dirLight);
// DirectionalLight targets are not added to the scene automatically. Its target
// moves with the shadow focus so the light direction remains stable everywhere
// on the large map instead of tilting as the player travels away from origin.
scene.add(dirLight.target);

// Need to enable shadow map on renderer
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// The shadow texture is refreshed by updateDirectionalShadow() on a tiered
// cadence. The main colour pass can still render at the display refresh rate.
renderer.shadowMap.autoUpdate = false;

const directionalLightOffset = new THREE.Vector3(10, 10, 10);
const directionalShadowFocus = new THREE.Vector3();
let directionalShadowElapsed = Infinity;
let directionalShadowRefreshForced = true;

function configureDirectionalShadow(profile = activeGraphicsProfile) {
    renderer.shadowMap.autoUpdate = false;
    directionalShadowRefreshForced = true;
    directionalShadowElapsed = Infinity;
    if (!profile.shadows) {
        renderer.shadowMap.needsUpdate = false;
        return;
    }

    const radius = profile.shadowRadius;
    const shadowCamera = dirLight.shadow.camera;
    shadowCamera.near = 1;
    shadowCamera.far = profile.shadowCameraFar;
    shadowCamera.left = -radius;
    shadowCamera.right = radius;
    shadowCamera.top = radius;
    shadowCamera.bottom = -radius;
    shadowCamera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = true;
}

function updateDirectionalShadow(delta, focus) {
    if (!activeGraphicsProfile.shadows || !renderer.shadowMap.enabled) return;

    directionalShadowElapsed += Math.min(Math.max(delta, 0), 0.25);
    if (
        !directionalShadowRefreshForced &&
        directionalShadowElapsed < activeGraphicsProfile.shadowUpdateInterval
    ) return;

    const snap = Math.max(0.25, activeGraphicsProfile.shadowFocusSnap);
    directionalShadowFocus.set(
        Math.round(focus.x / snap) * snap,
        // Coarser vertical snapping prevents a jump animation from shifting the
        // whole shadow projection while still following hills and interiors.
        Math.round((focus.y - 1) / 4) * 4,
        Math.round(focus.z / snap) * snap,
    );
    dirLight.target.position.copy(directionalShadowFocus);
    dirLight.position.copy(directionalShadowFocus).add(directionalLightOffset);
    dirLight.target.updateMatrixWorld();
    dirLight.updateMatrixWorld();

    renderer.shadowMap.needsUpdate = true;
    directionalShadowElapsed = 0;
    directionalShadowRefreshForced = false;
}

const weatherSystem = new WeatherSystem(scene, dirLight, ambientLight);

let baseCowLODs = null;
const pendingChickens = [];
const activeAnimals = [];

const COW_HEALTH_INDICATOR_DISTANCE = 12;
const COW_HEALTH_INDICATOR_FADE_START = 9;
const cowHealthWorldPosition = new THREE.Vector3();
const cowHealthScreenPosition = new THREE.Vector3();
let cowHealthIndicatorLayer = null;

function getCowHealthIndicatorLayer() {
    if (cowHealthIndicatorLayer) return cowHealthIndicatorLayer;

    cowHealthIndicatorLayer = document.createElement('div');
    cowHealthIndicatorLayer.id = 'cow-health-indicators';
    cowHealthIndicatorLayer.setAttribute('aria-hidden', 'true');
    cowHealthIndicatorLayer.style.cssText = [
        'position:fixed',
        'inset:0',
        'overflow:hidden',
        'pointer-events:none',
        'z-index:115',
        'font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    ].join(';');
    document.body.appendChild(cowHealthIndicatorLayer);
    return cowHealthIndicatorLayer;
}

function createCowHealthIndicator() {
    const element = document.createElement('div');
    element.style.cssText = [
        'position:absolute',
        'left:0',
        'top:0',
        'display:none',
        'padding:7px 10px',
        'box-sizing:border-box',
        'border:1px solid rgba(174,255,199,0.6)',
        'border-radius:999px',
        'background:linear-gradient(145deg,rgba(15,39,29,0.94),rgba(8,24,18,0.9))',
        'box-shadow:0 6px 18px rgba(0,0,0,0.34)',
        'color:#72e89a',
        'font-size:11px',
        'font-weight:750',
        'line-height:1',
        'white-space:nowrap',
        'backdrop-filter:blur(5px)',
        'transform:translate(-50%,calc(-100% - 12px))',
        'transform-origin:50% 100%',
        'will-change:left,top,opacity,transform',
    ].join(';');
    element.textContent = '\u2665 Healthy';
    getCowHealthIndicatorLayer().appendChild(element);
    return { element };
}

function updateCowHealthIndicators(viewCamera) {
    if (!viewCamera || !activeAnimals.length) return;

    viewCamera.updateMatrixWorld();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const showInCurrentScene = interiorTransition?.state === 'exterior';

    for (const animal of activeAnimals) {
        const indicator = animal.healthIndicator;
        if (!indicator) continue;

        animal.mesh.getWorldPosition(cowHealthWorldPosition);
        const distance = cowHealthWorldPosition.distanceTo(playerMesh.position);
        if (!showInCurrentScene || !animal.mesh.visible || distance > COW_HEALTH_INDICATOR_DISTANCE) {
            indicator.element.style.display = 'none';
            continue;
        }

        animal.healthIndicatorAnchor.getWorldPosition(cowHealthWorldPosition);
        cowHealthScreenPosition.copy(cowHealthWorldPosition).project(viewCamera);
        if (
            cowHealthScreenPosition.z < -1 ||
            cowHealthScreenPosition.z > 1 ||
            Math.abs(cowHealthScreenPosition.x) > 1.08 ||
            Math.abs(cowHealthScreenPosition.y) > 1.08
        ) {
            indicator.element.style.display = 'none';
            continue;
        }

        const fade = distance <= COW_HEALTH_INDICATOR_FADE_START
            ? 1
            : 1 - ((distance - COW_HEALTH_INDICATOR_FADE_START) /
                (COW_HEALTH_INDICATOR_DISTANCE - COW_HEALTH_INDICATOR_FADE_START));
        const scale = 0.92 + fade * 0.08;
        indicator.element.style.display = 'block';
        indicator.element.style.left = `${(cowHealthScreenPosition.x * 0.5 + 0.5) * viewportWidth}px`;
        indicator.element.style.top = `${(-cowHealthScreenPosition.y * 0.5 + 0.5) * viewportHeight}px`;
        indicator.element.style.opacity = fade.toFixed(2);
        indicator.element.style.transform = `translate(-50%,calc(-100% - 12px)) scale(${scale.toFixed(3)})`;
    }
}

function clearCowHealthIndicators() {
    for (const animal of activeAnimals) {
        animal.healthIndicator?.element.remove();
    }
}

const ANIMAL_LOD_LEVELS = Object.freeze([0, 2]);
const COW_LOD_DISTANCES = Object.freeze({ 0: 0, 2: 45 });
const COW_MAX_ANIMATION_DISTANCE = 120;
const COW_DEVICE_MEMORY = Number(navigator.deviceMemory) || 8;
const COW_DEVICE_MIN_LOD = IS_TOUCH && COW_DEVICE_MEMORY <= 2
    ? 2
    : 0;
const currentAnimalMinimumLOD = () => (
    Math.max(COW_DEVICE_MIN_LOD, activeGraphicsProfile.animalMinimumLOD) >= 2 ? 2 : 0
);

// A hen is 0.74 m long against the cow's 2.84 m, so it reaches any given
// apparent size roughly 4x closer and needs correspondingly shorter tiers.
// Not scaled all the way down by that ratio though: aggressive tiers on a small
// animated silhouette read as a pop, which is the same mistake the vegetation
// LOD distances made before they were re-derived.
const HEN_LOD_DISTANCES = Object.freeze({ 0: 0, 2: 32 });
const HEN_MAX_ANIMATION_DISTANCE = 60;

const loader = createGltfLoader();

const facilityAssets = ASSETS.models.facilities;
const FACILITY_DOOR_ANCHOR_PREFIX = 'FACILITY_DOOR_INTERACTION_';

function prepareFacilityExteriorInteractions(root) {
    for (const [id, assets] of Object.entries(facilityAssets)) {
        const contract = assets.contract;
        if (!contract?.exteriorEntryTrigger || !contract.exteriorDoorPosition) continue;

        for (const name of contract.hiddenExteriorNames ?? []) {
            root.traverse((object) => {
                if (object.name !== name) return;
                object.visible = false;
                object.userData.ignoreCollision = true;
            });
        }

        for (const name of contract.disabledExteriorColliderNames ?? []) {
            root.traverse((object) => {
                if (object.name !== name) return;
                object.userData.ignoreCollision = true;
            });
        }

        const legacyMarker = root.getObjectByName(contract.exteriorEntryTrigger);
        if (!legacyMarker?.parent) {
            interiorTransition?.watchEntryTrigger(id, null);
            continue;
        }
        const anchorName = `${FACILITY_DOOR_ANCHOR_PREFIX}${id}`;
        let doorAnchor = root.getObjectByName(anchorName);
        if (!doorAnchor) {
            doorAnchor = new THREE.Object3D();
            doorAnchor.name = anchorName;
            doorAnchor.position.fromArray(contract.exteriorDoorPosition);
            doorAnchor.userData.ignoreCollision = true;
            doorAnchor.userData.ignoreEditorSelection = true;
            legacyMarker.parent.add(doorAnchor);
        }
        interiorTransition?.watchEntryTrigger(id, doorAnchor, doorAnchor);
    }
}

function prepareEmbeddedFacilityInteractions(root) {
    const embeddedEntries = [
        ['gppInterior', 'GPP_ENTRANCE_GATE'],
        ['mccInterior', 'MCC_ENTRY_GATE'],
    ];
    for (const [id, objectName] of embeddedEntries) {
        const gate = root.getObjectByName(objectName);
        // With no separate return marker, the transition captures the player's
        // exact door-side position before unloading the GCC map.
        interiorTransition?.watchEntryTrigger(id, gate ?? null);
    }
}

function clearFacilityExteriorInteractions() {
    for (const [id, assets] of Object.entries(facilityAssets)) {
        if (assets.contract?.exteriorEntryTrigger) {
            interiorTransition?.watchEntryTrigger(id, null);
        }
    }
}

// The two "Ghee Processing Plant" signs baked into the GCC exterior model are
// authored 3D text geometry (nodes 'Text' and 'Text.001' in ghee-main-map.glb
// — confirmed by inspecting the glTF JSON directly), not a texture, so their
// wording can't be edited without touching the source file. Instead each
// original text mesh is hidden and a matching flat, transparent canvas-text
// plane reading the new copy is placed in its exact spot (same parent
// transform, same local bbox), leaving the backing board/wall mesh and the
// .glb itself untouched.
const GPP_EXTERIOR_SIGN_REPLACEMENTS = Object.freeze([
    // Ground sign in front of the building.
    { nodeName: 'Text', width: 20.21, height: 2.07, centerX: 10.22, centerZ: -0.52 },
    // Smaller sign mounted higher on the building wall. The loader strips the
    // dot from this node's authored name ('Text.001' -> 'Text001'), unlike
    // the ground sign's plain 'Text' — confirmed by traversing the live scene.
    { nodeName: 'Text001', width: 13.47, height: 1.38, centerX: 6.81, centerZ: -0.35 },
]);
const GPP_EXTERIOR_SIGN_TEXT = 'Processing Plant';

function createGppExteriorSignTexture(documentRef) {
    const canvas = documentRef.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 128;
    const context = canvas.getContext('2d');
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#1c1c1c';
    let fontSize = 92;
    context.font = `700 ${fontSize}px Arial, sans-serif`;
    const maxTextWidth = canvas.width - 60;
    const measured = context.measureText(GPP_EXTERIOR_SIGN_TEXT).width;
    if (measured > maxTextWidth) {
        fontSize *= maxTextWidth / measured;
        context.font = `700 ${fontSize}px Arial, sans-serif`;
    }
    context.fillText(GPP_EXTERIOR_SIGN_TEXT, canvas.width / 2, canvas.height / 2);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
}

function applyGppExteriorSignOverrides(root) {
    if (!root || !globalThis.document) return;
    for (const { nodeName, width, height, centerX, centerZ } of GPP_EXTERIOR_SIGN_REPLACEMENTS) {
        const original = root.getObjectByName(nodeName);
        if (!original?.parent) {
            console.warn(`[gpp-sign] could not find node "${nodeName}" under the loaded exterior scene; leaving it untouched.`);
            continue;
        }
        original.visible = false;
        original.userData.ignoreCollision = true;
        const plane = new THREE.Mesh(
            new THREE.PlaneGeometry(width, height),
            new THREE.MeshBasicMaterial({
                map: createGppExteriorSignTexture(globalThis.document),
                transparent: true,
                side: THREE.DoubleSide,
                toneMapped: false,
            }),
        );
        // The original text mesh already lies flat in its own local XZ plane
        // (its extrusion/thickness axis is local Y) — matching that here
        // keeps this replacement aligned once the parent's authored
        // rotation stands the whole group upright in world space.
        plane.rotation.x = -Math.PI / 2;
        plane.position.set(centerX, 0.05, centerZ);
        plane.userData.ignoreCollision = true;
        plane.userData.ignoreEditorSelection = true;
        plane.renderOrder = 5;
        const replacement = new THREE.Group();
        replacement.name = `${nodeName}_SIGN_REPLACEMENT`;
        replacement.position.copy(original.position);
        replacement.quaternion.copy(original.quaternion);
        replacement.scale.copy(original.scale);
        replacement.add(plane);
        original.parent.add(replacement);
    }
}

const MAIN_MAP_FACILITIES = Object.freeze([
    Object.freeze({
        id: 'COLD_STORAGE',
        markerName: 'COLD_STATIC_SITE_01_COLD_MAT_ConcreteYard',
        sourceMarkerPosition: [0, -0.12, 0],
        core: facilityAssets.coldStorageExterior.core,
        disabledColliderNames:
            facilityAssets.coldStorageInterior.contract.disabledExteriorColliderNames,
        lods: Object.freeze({
            0: facilityAssets.coldStorageExterior.lod0,
            2: facilityAssets.coldStorageExterior.lod2,
        }),
        loadRadius: 240,
        lod0LoadDistance: 80,
        unloadRadius: 360,
        unloadDelay: 15,
    }),
    Object.freeze({
        id: 'MCC',
        markerName: 'MCC_STATIC_SITE_05_MCC_MAT_WashableYard',
        // Suppress both reduced-yard copies still embedded in the base map.
        // They are legacy placement geometry, not streamed facility tiers.
        markerAliases: Object.freeze([
            'MCC_LOD1_09_MCC_MAT_WashableYard',
            'MCC_LOD2_09_MCC_MAT_WashableYard',
        ]),
        sourceMarkerPosition: [0, -0.11, 0],
        core: facilityAssets.mccExteriorIndustrial.core,
        disabledColliderNames:
            facilityAssets.mccInterior.contract.disabledExteriorColliderNames,
        lods: Object.freeze({
            0: facilityAssets.mccExteriorIndustrial.lod0,
            2: facilityAssets.mccExteriorIndustrial.lod2,
        }),
        loadRadius: 220,
        lod0LoadDistance: 75,
        unloadRadius: 340,
        unloadDelay: 15,
    }),
    Object.freeze({
        id: 'MPP',
        markerName: 'MPP_STATIC_SITE_05_MPP_MAT_YardConcrete',
        sourceMarkerPosition: [0, -0.11, 0],
        core: facilityAssets.mppExterior.core,
        disabledColliderNames:
            facilityAssets.mppInterior.contract.disabledExteriorColliderNames,
        vehicles: facilityAssets.mppExterior.vehicles,
        lods: Object.freeze({
            0: facilityAssets.mppExterior.lod0,
            2: facilityAssets.mppExterior.lod2,
        }),
        loadRadius: 240,
        lod0LoadDistance: 85,
        vehicleLoadDistance: 120,
        unloadRadius: 380,
        unloadDelay: 15,
    }),
]);

// Facility placement markers exist in every supported main-map variant and are
// stable for the lifetime of that environment. Cache their world positions once
// so director activation never performs recursive scene-name searches per frame.
const exteriorGameplayCenters = new Map();

function cacheExteriorGameplayCenters(root) {
    exteriorGameplayCenters.clear();
    if (!root) return;
    root.updateMatrixWorld(true);
    for (const facility of MAIN_MAP_FACILITIES) {
        const marker = root.getObjectByName(facility.markerName);
        if (!marker) continue;
        exteriorGameplayCenters.set(
            facility.id,
            marker.getWorldPosition(new THREE.Vector3()),
        );
    }
}

function isPlayerNearExteriorSite(siteId, playerPosition) {
    const center = exteriorGameplayCenters.get(siteId);
    // Missing authoring data must not deadlock a workflow, so the conservative
    // fallback keeps that subsystem eligible.
    if (!center) return true;
    return isWithinActivityRadius(
        playerPosition,
        center,
        GAMEPLAY_ACTIVITY_RADIUS[siteId],
    );
}

const pendingCows = [];

// Load one shared template for each authored cow LOD. SkeletonUtils clones the
// rigs per animal while geometry, materials and textures remain shared.
const cowLODAssets = ANIMAL_LOD_LEVELS.map((level) => ({
    level,
    url: ASSETS.models.animals.cow[`lod${level}`],
}));

Promise.all(cowLODAssets.map(({ level, url }) => loader.loadAsync(url).then((gltf) => {
    gltf.scene.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = level === 0;
            child.receiveShadow = level === 0;
            child.userData.ignoreCollision = true;
        }
    });

    return { level, scene: gltf.scene, animations: gltf.animations };
}))).then((templates) => {
    baseCowLODs = templates;

    const queuedCows = pendingCows.splice(0);
    queuedCows.forEach((cow) => spawnCow(
        cow.parent,
        cow.position,
        cow.rotationY,
        cow.rotationX,
        cow.rotationZ,
        cow.options,
    ));
}).catch((error) => {
    console.error('[animals] failed to load refined dairy-cow LODs', error);
});

let baseHenLODs = null;

// One shared template per authored hen LOD, mirroring the dairy-cow loader
// above. SkeletonUtils clones the rig per bird while geometry, materials and
// textures stay shared.
const henLODAssets = ANIMAL_LOD_LEVELS.map((level) => ({
    level,
    url: ASSETS.models.animals.hen[`lod${level}`],
}));

Promise.all(henLODAssets.map(({ level, url }) => loader.loadAsync(url).then((gltf) => {
    gltf.scene.traverse((child) => {
        if (child.isMesh) {
            child.castShadow = level === 0;
            child.receiveShadow = level === 0;
            child.userData.ignoreCollision = true;
        }
    });

    return { level, scene: gltf.scene, animations: gltf.animations };
}))).then((templates) => {
    baseHenLODs = templates;

    const queued = pendingChickens.splice(0);
    queued.forEach((c) => spawnChicken(c.parent, c.position, c.rotationY, c.rotationX, c.rotationZ, c.scale));
}).catch((error) => {
    console.error('[animals] failed to load refined farm-hen LODs', error);
});

// Load the farm scene background
let currentBgScene = null;
let sceneLoadToken = 0;
let facilitySystem = null;
let billboardSystem = null;
let groundDirectionSignSystem = null;
let interiorTransition = null;
let mccProcessDirector = null;
let mccDispatchDirector = null;
// Lightweight, session-only transport checkpoints. Never retain inactive map meshes.
const mapTankerProgress = new Map();
let gccOutboundProgress = null;
let gppOutboundDispatchDirector = null;
let gppInteriorWorkflowDirector = null;
let gppTestingVideoSystem = null;
const GPP_VIDEO_WARNING_TOAST_KEY = 'gpp-testing-video-observation';
let mppExteriorWorkflowDirector = null;
let mppInteriorWorkflowDirector = null;
let mppDispatchDirector = null;
let dcExteriorWorkflowDirector = null;
let dcInteriorWorkflowDirector = null;
const dairyJourneyDirector = new DairyJourneyDirector();
const JOURNEY = DAIRY_JOURNEY_PHASES;
// DAIRY_JOURNEY_PHASES is declared in strict narrative order, so its key
// order doubles as an ordinal timeline — used to tell "this facility hasn't
// started yet" (bootstrap it on entry) apart from "already in progress or
// finished" (leave the phase alone so re-entering never regresses it).
const JOURNEY_PHASE_ORDER = Object.values(JOURNEY);
function journeyPhaseIndex(phase) {
    return JOURNEY_PHASE_ORDER.indexOf(phase);
}
const GCC_FLOW = Object.freeze({
    MCC_OBSERVE: 'gcc-mcc-observe',
    MCC_RUNNING: 'gcc-mcc-running',
    MCC_COMPLETE: 'gcc-mcc-complete',
    TANKER_OBSERVE: 'gcc-tanker-observe',
    TANKER_TRANSIT: 'gcc-tanker-transit',
    TANKER_PARKED: 'gcc-tanker-parked',
    GPP_INSIDE: 'gcc-gpp-inside',
    OUTBOUND_OBSERVE: 'gcc-outbound-observe',
    OUTBOUND_TRANSIT: 'gcc-outbound-transit',
    COMPLETE: 'gcc-complete',
});

// These are deliberately independent of the authored door objects. Adjusting
// a point here moves the checkpoint marker without changing facility entry or
// exit interaction geometry.
const FACILITY_CHECKPOINT_MARKER_POINTS = Object.freeze({
    gcc: Object.freeze({
        mccInterior: Object.freeze({ entry: Object.freeze([16.4, 0.12, -119.7]), exit: Object.freeze([7.2, 0.6, 6.3]) }),
        gppInterior: Object.freeze({ entry: Object.freeze([-90.3, 0.12, -42.3]), exit: Object.freeze([342.4, 0.12, 38.0]) }),
    }),
    farm: Object.freeze({
        mccInterior: Object.freeze({ entry: Object.freeze([17.1, 0.12, -120.9]), exit: Object.freeze([7.2, 0.6, 6.3]) }),
        mppInterior: Object.freeze({ entry: Object.freeze([-140.9, 0.12, 7.5]), exit: Object.freeze([70.3, 0.6, 28.5]) }),
        coldStorageInterior: Object.freeze({ entry: Object.freeze([-245.2, 0.12, -148.9]), exit: Object.freeze([8.2, 0.6, 5.9]) }),
    }),
});

// Ground-level wayfinding arrows, authored per-map as (from -> to, label)
// pairs. Replaces the old crossroad signpost poles.
const GROUND_DIRECTION_SIGNS = Object.freeze({
    gcc: Object.freeze([
        Object.freeze({ from: [2.5, 1.1, -101.7], to: [0.8, 1.1, -101.4], label: 'Processing Plant' }),
        Object.freeze({ from: [-53.5, 1.1, -71.6], to: [-51.5, 1.1, -71.8], label: 'Milk Collection Center' }),
    ]),
    farm: Object.freeze([
        Object.freeze({ from: [42.4, 1.1, -126.1], to: [43.2, 1.1, -127.4], label: 'Farm' }),
        Object.freeze({ from: [26.2, 1.1, -99.3], to: [25.5, 1.1, -98.0], label: 'Processing Plant' }),
        Object.freeze({ from: [-104.8, 1.1, -18.4], to: [-103.4, 1.1, -18.1], label: 'Milk Collection Center' }),
        Object.freeze({ from: [-149.1, 1.1, -32.3], to: [-150.4, 1.1, -32.8], label: 'Distribution Center' }),
        Object.freeze({ from: [-223.4, 1.1, -115.4], to: [-223.3, 1.1, -113.6], label: 'Processing Plant' }),
        Object.freeze({ from: [-219.9, 1.1, -164.0], to: [-219.1, 1.1, -165.9], label: 'City' }),
        Object.freeze({ from: [113.2, 1.1, -228.2], to: [112.4, 1.1, -227.0], label: 'Milk Collection Center' }),
    ]),
});

const GCC_FLOW_COPY = Object.freeze({
    [GCC_FLOW.MCC_OBSERVE]: Object.freeze([1, 'Milk Collection', 'Enter the Milk Collection Center']),
    [GCC_FLOW.MCC_RUNNING]: Object.freeze([1, 'Milk Collection', 'Watch the Milk Approval and Collection Cycle']),
    [GCC_FLOW.MCC_COMPLETE]: Object.freeze([1, 'Milk Collection', 'Reward Complete, Exit the facility to Redeem']),
    [GCC_FLOW.TANKER_OBSERVE]: Object.freeze([2, 'Tanker to Ghee Plant', 'Navigate to the Marked Location']),
    [GCC_FLOW.TANKER_TRANSIT]: Object.freeze([2, 'Tanker to Ghee Plant', 'Tanker carry milk to Processing Plant']),
    [GCC_FLOW.TANKER_PARKED]: Object.freeze([3, 'Ghee Processing Plant', 'Enter the Processing facility']),
    [GCC_FLOW.GPP_INSIDE]: Object.freeze([3, 'Ghee Processing Plant', 'Explore the Ghee Production Process']),
    [GCC_FLOW.OUTBOUND_OBSERVE]: Object.freeze([4, 'Final Distribution', 'Navigate to the marked vehicle location']),
    [GCC_FLOW.OUTBOUND_TRANSIT]: Object.freeze([4, 'Final Distribution', 'Packed crates are transported for Distribution']),
    [GCC_FLOW.COMPLETE]: Object.freeze([4, 'Final Distribution', 'Congratulations 🎉 You’ve completed the Journey!']),
});


let gccFlowPhase = GCC_FLOW.MCC_OBSERVE;
let pendingGppOutboundDeparture = false;
let gccCompletionShown = false;
const JOURNEY_CHAPTERS = Object.freeze([
    Object.freeze({ id: 'mcc', label: 'MCC Collection' }),
    Object.freeze({ id: 'tanker', label: 'Tanker to MPP' }),
    Object.freeze({ id: 'mpp', label: 'MPP Processing' }),
    Object.freeze({ id: 'flatbed', label: 'Refrigerated Transport' }),
    Object.freeze({ id: 'dc', label: 'Cold Storage' }),
    Object.freeze({ id: 'home', label: 'Home Delivery' }),
]);
const journeyInitialState = dairyJourneyDirector.getState();
let lastJourneyPhase = journeyInitialState.phase;

function hasJourneyProgress(state = dairyJourneyDirector.getState()) {
    return state.phase !== JOURNEY.MCC_OBSERVE || state.completed.length > 0;
}

function journeyChapter(state) {
    const index = Math.max(0, JOURNEY_CHAPTERS.findIndex(({ id }) => id === state.chapter));
    return { ...JOURNEY_CHAPTERS[index], index };
}

// These interiors run their own narrated objective card (wired via
// createGameShellNarrationHud, giving each facility's process director sole
// ownership of the shared objective-card DOM — transcript, voice toggle, and
// all). Without this guard, a journey-phase change firing while the player is
// inside one of them (e.g. onIntakeComplete advancing MPP to
// MPP_PACKAGING_OBSERVE) calls gameShell.setObjective() with this function's
// own title/progress and no narration payload, which both wipes the
// facility's transcript/voice UI and — since this function's `progress` is
// always a number, never null — leaves the otherwise-always-hidden progress
// bar visibly stuck on until the facility's own hud happens to re-render.
const NARRATED_INTERIOR_IDS = Object.freeze(['mccInterior', 'gppInterior', 'mppInterior']);

function syncGccObjective() {
    if (!gameShell || exteriorSceneFile !== SCENES.GCC_MAIN_MAP) return;
    if (NARRATED_INTERIOR_IDS.includes(interiorTransition?.activeId)) return;
    const [step, label, title] = GCC_FLOW_COPY[gccFlowPhase] ?? GCC_FLOW_COPY[GCC_FLOW.MCC_OBSERVE];
    const observationState = dairyJourneyDirector.getState().observation;
    const observation = observationState.available
        ? {
            active: true,
            progress: observationState.progress,
            label: observationState.elapsed > 0
                ? 'Observing process'
                : 'Stand in the marked area',
        }
        : null;
    gameShell.setObjective({
        eyebrow: `GCC Route · ${label}`,
        title,
        detail: 'This GCC demonstration is separate from the saved daily farm-to-home journey.',
        step,
        total: 4,
        progress: gccFlowPhase === GCC_FLOW.COMPLETE ? 1 : (step - 1) / 4,
        observation,
    });
}

function setGccFlowPhase(phase) {
    if (!Object.values(GCC_FLOW).includes(phase) || gccFlowPhase === phase) return gccFlowPhase;
    gccFlowPhase = phase;
    syncGccObjective();
    if (phase === GCC_FLOW.COMPLETE && !gccCompletionShown && gameShell?.started) {
        gccCompletionShown = true;
        gameShell.showCompletion({
            title: 'Ghee delivery dispatched',
            message: 'You followed collection, chilled tanker transport, plant arrival, and final cold-chain distribution across the GCC map.',
            stats: [
                { value: '3', label: 'Approved farmers' },
                { value: '2', label: 'Tracked vehicles' },
                { value: '100%', label: 'GCC route' },
            ],
            reward: '✓ Temperature control and hygiene maintained end to end',
            secondaryLabel: 'Watch Milk Process',
            onSecondary: () => { void mapSwitcher?.toggle(); },
        });
    }
    return gccFlowPhase;
}

function resetGccFlow() {
    gccFlowPhase = GCC_FLOW.MCC_OBSERVE;
    pendingGppOutboundDeparture = false;
    gccCompletionShown = false;
    syncGccObjective();
}

function applyPlayerFacingSetting(key, value) {
    if (key === 'graphicsQuality') {
        applyGraphicsQuality(value);
        return;
    }
    if (key === 'masterVolume') {
        const normalizedVolume = THREE.MathUtils.clamp(Number(value) || 0, 0, 100);
        billboardAudioDebugSettings.volumeLevel = normalizedVolume;
        applyBillboardAudioDebugSettings();
    }
}

function applyPlayerFacingSettings(settings) {
    applyPlayerFacingSetting('graphicsQuality', settings.graphicsQuality);
    applyPlayerFacingSetting('masterVolume', settings.masterVolume);
}

function syncJourneyObjective(state = dairyJourneyDirector.getState()) {
    if (!gameShell) return;
    if (exteriorSceneFile === SCENES.GCC_MAIN_MAP) {
        syncGccObjective();
        return;
    }
    if (NARRATED_INTERIOR_IDS.includes(interiorTransition?.activeId)) return;
    if (!isFarmMainScene(exteriorSceneFile)) {
        gameShell?.clearObjective();
        return;
    }
    const chapter = journeyChapter(state);
    const observation = state.observation?.available
        ? {
            active: true,
            progress: state.observation.progress,
            label: state.observation.elapsed > 0
                ? 'Observing process'
                : 'Stand in the marked area',
        }
        : null;
    gameShell.setObjective({
        eyebrow: `Step ${chapter.index + 1} · ${chapter.label}`,
        title: state.objective,
        detail: state.resetAfterCheckpoint
            ? 'A new day has started. This active process will reset at the next safe checkpoint.'
            : 'Progress is saved automatically at safe checkpoints.',
        step: chapter.index + 1,
        total: JOURNEY_CHAPTERS.length,
        progress: state.completed.length / JOURNEY_CHAPTERS.length,
        observation,
    });
}

function showJourneyCompletion(state) {
    gameShell?.showCompletion({
        title: 'Fresh milk, safely delivered',
        message: 'You followed today’s complete dairy journey from the farmer’s milk collection to the family doorstep.',
        stats: [
            { value: '6 / 6', label: 'Stages complete' },
            { value: '100%', label: 'Journey progress' },
            { value: state.dayKey, label: 'Journey day' },
        ],
        reward: '✓ Temperature-controlled farm-to-home chain completed',
        onPrimary: () => gameShell?.showToast({
            title: 'Free exploration enabled',
            message: 'You can keep exploring the dairy world, or restart from the pause menu.',
        }),
        secondaryLabel: 'Watch Ghee Process',
        onSecondary: () => { void mapSwitcher?.toggle(); },
    });
}

gameShell = createGameShell({
    autoShowTitle: false,
    canContinue: hasJourneyProgress(journeyInitialState),
    initialSettings: {
        graphicsQuality: initialGraphicsChoice,
    },
    callbacks: {
        onStart: ({ mode }) => {
            const beforeStart = dairyJourneyDirector.getState();
            if (mode === 'new' && hasJourneyProgress(beforeStart)) {
                dairyJourneyDirector.restart();
            } else if (mode === 'continue' && hasJourneyProgress(beforeStart)) {
                gameShell.showRecovery({
                    message: 'You are back at the latest safe checkpoint. Your current objective is ready.',
                });
            }
            gameShell.setCanContinue(true);
            syncJourneyObjective();
            syncGameplayInputAvailability();
        },
        onPauseChange: () => syncGameplayInputAvailability(),
        onScreenChange: () => syncGameplayInputAvailability(),
        onRestartRequest: () => {
            if (exteriorSceneFile === SCENES.GCC_MAIN_MAP) {
                mapTankerProgress.delete(SCENES.GCC_MAIN_MAP);
                gccOutboundProgress = null;
                resetGccFlow();
                mccDispatchDirector?.dispose();
                mccDispatchDirector = null;
                gppOutboundDispatchDirector?.dispose();
                gppOutboundDispatchDirector = null;
                if (interiorTransition?.state === 'interior') {
                    void interiorTransition.exit().then(() => {
                        resetGccFlow();
                        loadScene(SCENES.GCC_MAIN_MAP);
                    }).catch(showSceneLoadFailure);
                } else loadScene(SCENES.GCC_MAIN_MAP);
            } else dairyJourneyDirector.restart();
            gameShell.showToast({
                title: 'Journey restarted',
                message: 'Today’s route has been reset to milk collection at the MCC.',
            });
            return true;
        },
        onReturnToTitle: () => syncGameplayInputAvailability(),
        onSettingChange: (key, value) => applyPlayerFacingSetting(key, value),
        onAutopilotToggle: () => toggleOpenWorldAutopilot(),
    },
});
mapSwitcher = new MapSwitcher({
    activeScene: DEFAULT_SCENE,
    options: [
        {
            id: SCENES.OPTIMIZED_MAIN_MAP,
            label: 'Milk Process',
            buttonLabel: 'Milk Process',
            kicker: 'Farm-to-home journey',
            description: 'Explore the optimized dairy world and follow the complete milk journey.',
        },
        {
            id: SCENES.GCC_MAIN_MAP,
            label: 'Ghee Process',
            buttonLabel: 'Ghee Process',
            kicker: 'Ghee production route',
            description: 'Follow milk collection, tanker transport, ghee processing, and dispatch.',
        },
    ],
    onSelect: (sceneId) => {
        if (
            interiorTransition?.state !== 'exterior'
            || interiorTransition?.locked
            || gameShell?.loading
        ) {
            gameShell?.showToast({
                title: 'Finish the current transition',
                message: 'Map switching is available once you are safely back in the open world.',
                tone: 'warning',
            });
            return false;
        }
        loadScene(sceneId);
        return true;
    },
});
window.getMapSwitcherState = () => mapSwitcher?.getDebugState() ?? null;
window.switchMap = () => mapSwitcher?.toggle() ?? false;
const journeyObservationMarker = new JourneyObservationMarker({
    scene,
    touchOptimized: IS_TOUCH,
});
const facilityCheckpointMarker = new FacilityCheckpointMarker({
    scene,
});
const worldStatusIndicators = new WorldStatusIndicatorSystem({
    getOcclusionCollider: () => worldCollider,
});
const navigationArrow = new NavigationArrow({ scene });
// GPP's own "look here next" guide — same look and back-and-forth motion as
// the main navigation arrow, but it tracks the interior storyline's current
// focus actor instead of an autopilot destination, and it's colored
// differently so the two are never confused if a player somehow sees both.
const gppFocusArrow = new NavigationArrow({ scene, color: 0xffc94a });
const gppFocusTarget = new THREE.Vector3();
const gppFocusFrustum = new THREE.Frustum();
const gppFocusProjScreenMatrix = new THREE.Matrix4();
const GPP_FOCUS_HIDE_RADIUS = 10;

// Small downward-pointing cone hovering over the currently focused NPC's
// head, so the player can spot who to watch even once they're close enough
// that the arrow above has already hidden itself. Only shown when the focus
// is an actual actor — not the fixed 'lab-entrance' point, which has no NPC
// standing at it to mark.
const GPP_FOCUS_CONE_HEIGHT = 2.25;
const gppFocusConeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc94a,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    toneMapped: false,
});
const gppFocusCone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 16), gppFocusConeMaterial);
gppFocusCone.name = 'GPP_FOCUS_NPC_CONE_RUNTIME';
gppFocusCone.rotation.x = Math.PI;
gppFocusCone.renderOrder = 30;
gppFocusCone.visible = false;
gppFocusCone.userData.ignoreCollision = true;
gppFocusCone.userData.ignoreEditorSelection = true;
scene.add(gppFocusCone);
let gppFocusConeTime = 0;

// Used to decide when the GPP focus arrow can hide: the target NPC must be
// both close by and actually inside the camera's view frustum, not just
// nearby off to the side or behind the player.
function isPositionOnScreen(position, cam) {
    gppFocusProjScreenMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    gppFocusFrustum.setFromProjectionMatrix(gppFocusProjScreenMatrix);
    return gppFocusFrustum.containsPoint(position);
}

// MPP interior's own "look here next" guide — identical mechanism to GPP's
// (same NavigationArrow look, same cone-over-the-head marker, same
// hide-when-close-and-onscreen rule via the shared isPositionOnScreen()).
const mppFocusArrow = new NavigationArrow({ scene, color: 0xffc94a });
const mppFocusTarget = new THREE.Vector3();
const MPP_FOCUS_HIDE_RADIUS = 10;
const MPP_FOCUS_CONE_HEIGHT = 2.25;
const mppFocusConeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc94a,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    toneMapped: false,
});
const mppFocusCone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 16), mppFocusConeMaterial);
mppFocusCone.name = 'MPP_FOCUS_NPC_CONE_RUNTIME';
mppFocusCone.rotation.x = Math.PI;
mppFocusCone.renderOrder = 30;
mppFocusCone.visible = false;
mppFocusCone.userData.ignoreCollision = true;
mppFocusCone.userData.ignoreEditorSelection = true;
scene.add(mppFocusCone);
let mppFocusConeTime = 0;

// DC interior's own "look here next" guide — identical mechanism to GPP's
// and MPP's (same NavigationArrow look, same cone-over-the-head marker, same
// hide-when-close-and-onscreen rule via the shared isPositionOnScreen()).
const dcFocusArrow = new NavigationArrow({ scene, color: 0xffc94a });
const dcFocusTarget = new THREE.Vector3();
const DC_FOCUS_HIDE_RADIUS = 10;
const DC_FOCUS_CONE_HEIGHT = 2.25;
const dcFocusConeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc94a,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    toneMapped: false,
});
const dcFocusCone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 16), dcFocusConeMaterial);
dcFocusCone.name = 'DC_FOCUS_NPC_CONE_RUNTIME';
dcFocusCone.rotation.x = Math.PI;
dcFocusCone.renderOrder = 30;
dcFocusCone.visible = false;
dcFocusCone.userData.ignoreCollision = true;
dcFocusCone.userData.ignoreEditorSelection = true;
scene.add(dcFocusCone);
let dcFocusConeTime = 0;

// MPP exterior's own "look here next" guide — same mechanism as the interior
// directors', but tracking the outside sample-collection technician instead;
// unlike the interior ones, it isn't gated on interiorWorkflow since this
// technician walks around in the open world, not inside a facility.
const mppExteriorFocusArrow = new NavigationArrow({ scene, color: 0xffc94a });
const mppExteriorFocusTarget = new THREE.Vector3();
const MPP_EXTERIOR_FOCUS_HIDE_RADIUS = 10;
const MPP_EXTERIOR_FOCUS_CONE_HEIGHT = 2.25;
const mppExteriorFocusConeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc94a,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    toneMapped: false,
});
const mppExteriorFocusCone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 16), mppExteriorFocusConeMaterial);
mppExteriorFocusCone.name = 'MPP_EXTERIOR_FOCUS_NPC_CONE_RUNTIME';
mppExteriorFocusCone.rotation.x = Math.PI;
mppExteriorFocusCone.renderOrder = 30;
mppExteriorFocusCone.visible = false;
mppExteriorFocusCone.userData.ignoreCollision = true;
mppExteriorFocusCone.userData.ignoreEditorSelection = true;
scene.add(mppExteriorFocusCone);
let mppExteriorFocusConeTime = 0;

// DC exterior's own "look here next" guide — same mechanism, tracking the
// home-delivery courier once the player has actually reached his road stop
// (see DCExteriorWorkflowDirector.startDeliveryEncounter()'s setFocus call).
const dcExteriorFocusArrow = new NavigationArrow({ scene, color: 0xffc94a });
const dcExteriorFocusTarget = new THREE.Vector3();
const DC_EXTERIOR_FOCUS_HIDE_RADIUS = 10;
const DC_EXTERIOR_FOCUS_CONE_HEIGHT = 2.25;
const dcExteriorFocusConeMaterial = new THREE.MeshBasicMaterial({
    color: 0xffc94a,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    toneMapped: false,
});
const dcExteriorFocusCone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 16), dcExteriorFocusConeMaterial);
dcExteriorFocusCone.name = 'DC_EXTERIOR_FOCUS_NPC_CONE_RUNTIME';
dcExteriorFocusCone.rotation.x = Math.PI;
dcExteriorFocusCone.renderOrder = 30;
dcExteriorFocusCone.visible = false;
dcExteriorFocusCone.userData.ignoreCollision = true;
dcExteriorFocusCone.userData.ignoreEditorSelection = true;
scene.add(dcExteriorFocusCone);
let dcExteriorFocusConeTime = 0;

openWorldAutopilot = new OpenWorldAutopilot();
const journeyObservationTarget = new THREE.Vector3();
const autopilotEntryTarget = new THREE.Vector3();
const gppVideoFocusPoint = new THREE.Vector3();
const objectiveCameraForward = new THREE.Vector3();
let currentJourneyObservationGate = null;
let lastAutopilotArrivalId = null;
const AUTOPILOT_SPEED_MULTIPLIER = 1.15;

function getFacilityCheckpointMarkerPoint(facilityId, type) {
    const mapPoints = exteriorSceneFile === SCENES.GCC_MAIN_MAP
        ? FACILITY_CHECKPOINT_MARKER_POINTS.gcc
        : FACILITY_CHECKPOINT_MARKER_POINTS.farm;
    const point = mapPoints[facilityId]?.[type];
    return point ? new THREE.Vector3().fromArray(point) : null;
}

const FACILITY_ENTER_MARKER_RADIUS = 20;

// Enter/Exit door prompts are a pure proximity cue now — every facility
// door on the current map shows "Enter" as soon as the player is close
// enough, and every interior shows "Exit", regardless of gccFlowPhase /
// dairyJourneyDirector.phase. The event-stage state machine still drives
// autopilot targeting elsewhere; it no longer gates whether a door merely
// *displays* its prompt.
function resolveFacilityCheckpointMarker(playerPosition) {
    if (
        !gameShell?.started
        || !gameShell.settings.showGuidance
        || interiorTransition?.locked
    ) return null;

    if (interiorTransition?.state === 'interior') {
        const facilityId = interiorTransition.activeId;
        const position = getFacilityCheckpointMarkerPoint(facilityId, 'exit');
        return position ? { position, type: 'Exit' } : null;
    }

    if (!playerPosition) return null;
    const mapPoints = exteriorSceneFile === SCENES.GCC_MAIN_MAP
        ? FACILITY_CHECKPOINT_MARKER_POINTS.gcc
        : FACILITY_CHECKPOINT_MARKER_POINTS.farm;
    let nearestPosition = null;
    let nearestDistance = FACILITY_ENTER_MARKER_RADIUS;
    for (const facilityId of Object.keys(mapPoints)) {
        const position = getFacilityCheckpointMarkerPoint(facilityId, 'entry');
        if (!position) continue;
        const distance = position.distanceTo(playerPosition);
        if (distance < nearestDistance) {
            nearestDistance = distance;
            nearestPosition = position;
        }
    }
    return nearestPosition ? { position: nearestPosition, type: 'Enter' } : null;
}
const AUTOPILOT_ENTRY_TARGETS = Object.freeze({
    [JOURNEY.MCC_OBSERVE]: Object.freeze({
        facilityId: 'mccInterior',
        label: 'Milk Collection Centre entrance',
    }),
    [JOURNEY.MPP_ENTRY_READY]: Object.freeze({
        facilityId: 'mppInterior',
        label: 'Milk Processing Plant entrance',
    }),
    [JOURNEY.DC_ENTRY_READY]: Object.freeze({
        facilityId: 'coldStorageInterior',
        label: 'Cold Storage entrance',
    }),
});
const GCC_AUTOPILOT_ENTRY_TARGETS = Object.freeze({
    [GCC_FLOW.MCC_OBSERVE]: Object.freeze({
        facilityId: 'mccInterior',
        label: 'Milk Collection Centre entrance',
    }),
    [GCC_FLOW.TANKER_PARKED]: Object.freeze({
        facilityId: 'gppInterior',
        label: 'Ghee Processing Plant entrance',
    }),
});
let farmLifeDirector = null;
let regionalFruitOrchard = null;
let facilityUpdateAccumulator = 0;
let rewardUpdateAccumulator = 0;
let farmLifeActiveThisFrame = false;
const originalSceneCropFields = new Map();
const cropLodCameraPosition = new THREE.Vector3();
let cropLodUpdateTimer = 0;
let mppSampleReady = false;
let mppPackagingComplete = false;

function distanceXZ(a, b) {
    return Math.hypot(a.x - b.x, a.z - b.z);
}

function resolveOpenWorldAutopilotTarget() {
    const supportedOpenWorld = isFarmMainScene(exteriorSceneFile)
        || exteriorSceneFile === SCENES.GCC_MAIN_MAP;
    if (
        !gameShell?.started
        || !supportedOpenWorld
        || interiorTransition?.state !== 'exterior'
        || interiorTransition?.locked
    ) return null;

    const gate = currentJourneyObservationGate;
    if (
        gate?.position
        && Number.isFinite(gate.position.x + gate.position.y + gate.position.z)
    ) {
        const radius = Math.max(1, Number(gate.radius) || 1);
        return {
            id: `observe:${gate.id}`,
            kind: 'observation',
            label: exteriorSceneFile === SCENES.GCC_MAIN_MAP
                ? GCC_FLOW_COPY[gccFlowPhase]?.[2] ?? 'Current GCC objective'
                : dairyJourneyDirector.getState().objective,
            position: gate.position.clone(),
            arrivalRadius: THREE.MathUtils.clamp(radius * 0.42, 1.1, 2.8),
        };
    }

    // Same reasoning as the matching fallback in resolveNavigationArrowTarget():
    // these two phases can have no gate yet (DC_UNLOAD_OBSERVE while
    // DCExteriorWorkflowDirector is still mid-install) or never have one at
    // all (HOME_DELIVERY_TRANSIT has no dwell circle), so autopilot needs an
    // explicit target rather than going dark.
    if (exteriorSceneFile !== SCENES.GCC_MAIN_MAP) {
        const phase = dairyJourneyDirector.phase;
        const dispatchTarget = phase === JOURNEY.DC_UNLOAD_OBSERVE
            ? mppDispatchDirector?.getVehicle?.()?.getWorldPosition?.(autopilotEntryTarget)
            : phase === JOURNEY.HOME_DELIVERY_TRANSIT
                ? dcExteriorWorkflowDirector?.getObservationTarget('home', autopilotEntryTarget)
                : null;
        if (dispatchTarget) {
            return {
                id: `dispatch:${phase}`,
                kind: 'dispatch',
                label: dairyJourneyDirector.getState().objective,
                position: dispatchTarget.clone(),
                arrivalRadius: 3,
            };
        }
    }

    const entry = exteriorSceneFile === SCENES.GCC_MAIN_MAP
        ? GCC_AUTOPILOT_ENTRY_TARGETS[gccFlowPhase]
        : AUTOPILOT_ENTRY_TARGETS[dairyJourneyDirector.phase];
    const position = entry
        ? interiorTransition?.getEntryTarget(entry.facilityId, autopilotEntryTarget)
        : null;
    if (!position) return null;
    return {
        id: `entry:${entry.facilityId}`,
        kind: 'entry',
        label: entry.label,
        position: position.clone(),
        // The authored door trigger is already expanded by 2.35 m for manual
        // interaction. Stopping here leaves the capsule safely outside while
        // making the same Enter/Tap prompt available.
        arrivalRadius: 1.75,
    };
}

function resolveNavigationArrowTarget() {
    if (
        !gameShell?.started
        || !gameShell.settings.showGuidance
        || interiorTransition?.locked
    ) return null;

    if (interiorTransition?.state === 'interior') {
        if (!facilityFlowIsComplete(interiorTransition.activeId)) return null;
        return getFacilityCheckpointMarkerPoint(interiorTransition.activeId, 'exit');
    }

    const observation = currentJourneyObservationGate?.position;
    if (observation) return observation;

    const phase = exteriorSceneFile === SCENES.GCC_MAIN_MAP
        ? gccFlowPhase
        : dairyJourneyDirector.phase;
    // The GPP outbound delivery is deliberately excluded here: once the
    // fleet vehicle starts driving, it should no longer be arrow-guided —
    // the player already watched it depart and the arrow chasing it down
    // the road adds nothing.
    const dispatch = phase === GCC_FLOW.TANKER_TRANSIT || phase === JOURNEY.TANKER_TRANSIT
        ? mccDispatchDirector?.getVehicle?.()
        : phase === JOURNEY.FLATBED_TRANSIT
            ? mppDispatchDirector?.getVehicle?.()
            // The unload-observe gate depends on DCExteriorWorkflowDirector
            // finishing several install checks (gate trigger, crates) once
            // the reefer arrives, and can sit unresolved for a few frames —
            // fall back to the reefer itself so guidance is never dark while
            // that settles.
            : phase === JOURNEY.DC_UNLOAD_OBSERVE
                ? mppDispatchDirector?.getVehicle?.()
                : null;
    if (dispatch?.getWorldPosition) return dispatch.getWorldPosition(new THREE.Vector3());

    // TRANSIT phases have no observation gate at all (no dwell circle to
    // stand in) — the delivery-boy actor is the only thing worth pointing
    // at while the home-delivery leg is playing out.
    if (phase === JOURNEY.HOME_DELIVERY_TRANSIT) {
        const courier = dcExteriorWorkflowDirector?.getObservationTarget('home', new THREE.Vector3());
        if (courier) return courier;
    }

    return resolveOpenWorldAutopilotTarget()?.position ?? null;
}

function buildOpenWorldAutopilotRoute(from, target) {
    const directDistance = distanceXZ(from, target);
    const network = sceneEditor?.roadEditor?.network ?? null;
    if (directDistance < 22 || !network?.graph?.nodes?.length) {
        return { waypoints: [], routeKind: 'direct' };
    }
    const route = buildRoadVehicleRoute(network, from, target, {
        spacing: 2.4,
        laneOffset: 0,
        heightOffset: 0,
    });
    if (!route?.points?.length) return { waypoints: [], routeKind: 'direct' };

    const waypoints = [];
    let previous = from;
    for (const point of route.points) {
        if (distanceXZ(from, point) < 1.25) continue;
        if (distanceXZ(previous, point) < 1.8) continue;
        waypoints.push(point.clone());
        previous = point;
    }
    let routeDistance = 0;
    previous = from;
    for (const point of [...waypoints, target]) {
        routeDistance += distanceXZ(previous, point);
        previous = point;
    }
    // A stale or sparsely connected editor graph should never send the player
    // on an unreasonable tour. Collision-aware direct steering is the fallback.
    if (!waypoints.length || routeDistance > directDistance * 2.8 + 80) {
        return { waypoints: [], routeKind: 'direct' };
    }
    return { waypoints, routeKind: 'road' };
}

function syncOpenWorldAutopilot(target = resolveOpenWorldAutopilotTarget()) {
    if (!target) {
        if (openWorldAutopilot?.active) openWorldAutopilot.cancel('target-unavailable');
        lastAutopilotArrivalId = null;
        gameShell?.setAutopilot(null);
        const localTarget = currentJourneyObservationGate?.position ?? null;
        syncObjectiveDirection(localTarget);
        return null;
    }
    if (openWorldAutopilot?.active) {
        if (openWorldAutopilot.targetId !== target.id) {
            openWorldAutopilot.cancel('target-changed');
            lastAutopilotArrivalId = null;
        } else {
            openWorldAutopilot.updateTarget(target.position);
        }
    }

    const directDistance = distanceXZ(playerCollider.position, target.position);
    const arrived = !openWorldAutopilot?.active
        && lastAutopilotArrivalId === target.id
        && directDistance <= target.arrivalRadius * 1.35;
    gameShell?.setAutopilot({
        available: true,
        active: Boolean(openWorldAutopilot?.active),
        arrived,
        distance: openWorldAutopilot?.active
            ? openWorldAutopilot.remainingDistance(playerCollider.position)
            : directDistance,
        targetId: target.id,
    });
    syncObjectiveDirection(target.position);
    return target;
}

function syncObjectiveDirection(targetPosition) {
    if (!targetPosition || !playerCollider?.position || !camera) {
        gameShell?.setObjectiveDirection(null);
        return;
    }
    const dx = targetPosition.x - playerCollider.position.x;
    const dz = targetPosition.z - playerCollider.position.z;
    if (Math.hypot(dx, dz) < 0.75) {
        gameShell?.setObjectiveDirection(null);
        return;
    }
    camera.getWorldDirection(objectiveCameraForward);
    objectiveCameraForward.y = 0;
    if (objectiveCameraForward.lengthSq() < 1e-6) {
        gameShell?.setObjectiveDirection(null);
        return;
    }
    objectiveCameraForward.normalize();
    const cameraBearing = Math.atan2(objectiveCameraForward.x, objectiveCameraForward.z);
    const targetBearing = Math.atan2(dx, dz);
    // Positive CSS rotation is clockwise, so target minus camera bearing
    // turns the upward arrow toward the target as seen from the current view.
    gameShell?.setObjectiveDirection(targetBearing - cameraBearing);
}

function stopOpenWorldAutopilot(reason = 'cancelled', { notify = false } = {}) {
    if (!openWorldAutopilot?.active) return false;
    openWorldAutopilot.cancel(reason);
    lastAutopilotArrivalId = null;
    playerMotion.reset();
    syncOpenWorldAutopilot();
    if (notify) {
        gameShell?.showToast({
            title: 'Autopilot stopped',
            message: 'Manual movement is active again.',
            tone: 'warning',
            duration: 2400,
        });
    }
    return true;
}

function toggleOpenWorldAutopilot() {
    if (openWorldAutopilot?.active) return stopOpenWorldAutopilot('player', { notify: true });
    const target = resolveOpenWorldAutopilotTarget();
    if (!target) {
        gameShell?.showToast({
            title: 'No travel target yet',
            message: 'Autopilot appears when the current open-world objective has a destination.',
            tone: 'warning',
        });
        return false;
    }
    const route = buildOpenWorldAutopilotRoute(playerCollider.position, target.position);
    if (!openWorldAutopilot.start({
        ...target,
        ...route,
        from: playerCollider.position,
    })) return false;
    lastAutopilotArrivalId = null;
    syncOpenWorldAutopilot(target);
    gameShell?.showToast({
        title: 'Autopilot started',
        message: route.routeKind === 'road'
            ? 'Following the road toward your objective. Move manually at any time to take control.'
            : 'Walking toward your objective. Move manually at any time to take control.',
        duration: 3600,
    });
    if (IS_TOUCH && gameShell?.settings.haptics) {
        try { navigator.vibrate?.(24); } catch { }
    }
    return true;
}

function handleOpenWorldAutopilotEvent(event, target) {
    if (!event) return;
    playerMotion.reset();
    if (event.reason === 'arrived') {
        lastAutopilotArrivalId = event.targetId;
        gameShell?.showToast({
            title: 'Destination reached',
            message: target?.kind === 'entry'
                ? 'Use the Enter/Tap prompt to go inside.'
                : 'Stay in the marked area while the observation completes.',
            duration: 3600,
        });
    } else if (event.reason === 'blocked') {
        lastAutopilotArrivalId = null;
        gameShell?.showRecovery({
            title: 'Autopilot paused',
            message: 'The route is blocked here. Move around the obstacle, then start autopilot again.',
            duration: 6500,
        });
    }
    syncOpenWorldAutopilot();
}

window.getOpenWorldAutopilotState = () => openWorldAutopilot?.getFrameState(playerCollider.position) ?? null;
window.toggleOpenWorldAutopilot = () => toggleOpenWorldAutopilot();
// Fires once after the next loadScene() finishes building its collider. Used by
// the interior exit path to place the player only after the exterior world is
// actually ready.
let onSceneReadyOnce = null;
let onSceneLoadErrorOnce = null;
let exteriorSceneFile = DEFAULT_SCENE;
const capturesExternalOverlayInput = () => Boolean(
    avatarCustomizer.isOpen || sceneEditor?.capturesInput() || gameShell?.capturesInput()
);
syncGameplayInputAvailability();
window.__gameShell = gameShell;

function createMccJourneyDispatch() {
    if (mccDispatchDirector || !currentBgScene) return mccDispatchDirector;
    const gccMap = exteriorSceneFile === SCENES.GCC_MAIN_MAP;
    const mapId = exteriorSceneFile;
    const environment = currentBgScene;
    mccDispatchDirector = new MCCDispatchDirector({
        getEnvironmentRoot: () => environment,
        getRoadNetwork: () => sceneEditor?.roadEditor?.network ?? null,
        loader,
        vehicleAssetUrl: facilityAssets.mppExterior.vehicles,
        routeProfile: gccMap
            ? MCC_DISPATCH_ROUTE_PROFILES.gcc
            : MCC_DISPATCH_ROUTE_PROFILES.farm,
        statusIndicators: worldStatusIndicators,
        resumeState: mapTankerProgress.get(mapId) ?? null,
        onArrive: () => {
            if (currentBgScene !== environment || exteriorSceneFile !== mapId) return;
            if (gccMap) {
                setGccFlowPhase(GCC_FLOW.TANKER_PARKED);
            } else {
                dairyJourneyDirector.setPhase(JOURNEY.MPP_RECEIVING_OBSERVE);
            }
        },
    });
    const director = mccDispatchDirector;
    director.mapId = mapId;
    void director.arm().then(() => {
        if (
            mccDispatchDirector === director
            && (
                (exteriorSceneFile === SCENES.GCC_MAIN_MAP && gccFlowPhase === GCC_FLOW.TANKER_TRANSIT)
                || (exteriorSceneFile !== SCENES.GCC_MAIN_MAP && dairyJourneyDirector.phase === JOURNEY.TANKER_TRANSIT)
            )
        ) director.beginDeparture();
    });
    return mccDispatchDirector;
}

function createGppOutboundDispatch() {
    if (
        gppOutboundDispatchDirector
        || !currentBgScene
        || exteriorSceneFile !== SCENES.GCC_MAIN_MAP
    ) return gppOutboundDispatchDirector;
    const environment = currentBgScene;
    const director = new GPPOutboundDispatchDirector({
        getEnvironmentRoot: () => environment,
        getRoadNetwork: () => sceneEditor?.roadEditor?.network ?? null,
        loader,
        vehicleAssetUrl: facilityAssets.mppExterior.vehicles,
        autoStart: gccFlowPhase === GCC_FLOW.OUTBOUND_TRANSIT,
        statusIndicators: worldStatusIndicators,
        resumeState: gccOutboundProgress,
        onComplete: () => {
            if (gppOutboundDispatchDirector !== director) return;
            pendingGppOutboundDeparture = false;
            gccOutboundProgress = null;
            setGccFlowPhase(GCC_FLOW.COMPLETE);
        },
    });
    gppOutboundDispatchDirector = director;
    void director.arm();
    return director;
}

function createMppJourneyDispatch() {
    if (mppDispatchDirector || !currentBgScene) return mppDispatchDirector;
    mppDispatchDirector = new MPPDispatchDirector({
        getEnvironmentRoot: () => currentBgScene,
        getRoadNetwork: () => sceneEditor?.roadEditor?.network ?? null,
        loader,
        propAssetUrl: ASSETS.models.props.dcWorkflow,
        vehicleAssetUrl: facilityAssets.mppExterior.vehicles,
        onArrive: () => {
            dairyJourneyDirector.setPhase(JOURNEY.DC_UNLOAD_OBSERVE, { completeChapter: 'flatbed' });
            createDcJourneyExterior({ enableReceiving: true, incomingTruckName: MPP_TO_DC_TRUCK_NAME });
        },
    });
    void mppDispatchDirector.arm();
    return mppDispatchDirector;
}

function createDcJourneyExterior({ enableReceiving, incomingTruckName = null } = {}) {
    if (!currentBgScene) return null;
    if (dcExteriorWorkflowDirector?.enableReceiving === Boolean(enableReceiving)) {
        if (!enableReceiving) dcExteriorWorkflowDirector.setHomeDeliveryReady(true);
        return dcExteriorWorkflowDirector;
    }
    dcExteriorWorkflowDirector?.dispose();
    const director = new DCExteriorWorkflowDirector({
        root: currentBgScene,
        loader,
        propAssetUrl: ASSETS.models.props.dcWorkflow,
        vehicleAssetUrl: facilityAssets.mppExterior.vehicles,
        getRoadNetwork: () => sceneEditor?.roadEditor?.network ?? null,
        incomingTruckName,
        enableReceiving: Boolean(enableReceiving),
        statusIndicators: worldStatusIndicators,
        onUnloadingComplete: () => dairyJourneyDirector.setPhase(JOURNEY.DC_ENTRY_READY),
        onCityDeparture: (cityWorld) => {
            playerMesh.rotation.y = Math.atan2(
                cityWorld.x - playerMesh.position.x,
                cityWorld.z - playerMesh.position.z,
            );
        },
        onHomeArrival: () => dairyJourneyDirector.setPhase(JOURNEY.HOME_HANDOFF_OBSERVE),
        onCityArrival: (endpoint, actorPosition) => {
            return rewardExperience?.handleCityArrival(
                endpoint,
                actorPosition,
                playerMesh.position.clone(),
            ) ?? true;
        },
        onHomeHandoffComplete: () => {
            dairyJourneyDirector.setPhase(JOURNEY.COMPLETE, { completeChapter: 'home' });
        },
    });
    dcExteriorWorkflowDirector = director;
    void director.init().then(() => {
        if (dcExteriorWorkflowDirector === director && !enableReceiving) {
            director.setHomeDeliveryReady(true);
        }
    });
    return dcExteriorWorkflowDirector;
}

function syncExteriorJourneyDirectors() {
    if (!currentBgScene || interiorTransition?.state !== 'exterior') return;
    if (exteriorSceneFile === SCENES.GCC_MAIN_MAP) {
        if ([GCC_FLOW.TANKER_OBSERVE, GCC_FLOW.TANKER_TRANSIT, GCC_FLOW.TANKER_PARKED].includes(gccFlowPhase)) {
            createMccJourneyDispatch();
        }
        if ([GCC_FLOW.OUTBOUND_OBSERVE, GCC_FLOW.OUTBOUND_TRANSIT].includes(gccFlowPhase)) {
            createGppOutboundDispatch();
        }
        syncGccObjective();
        return;
    }
    const savedTanker = mapTankerProgress.get(exteriorSceneFile);
    let phase = savedTanker && dairyJourneyDirector.phase === JOURNEY.TANKER_TRANSIT
        ? dairyJourneyDirector.phase : dairyJourneyDirector.restoreCheckpoint();
    const completed = new Set(dairyJourneyDirector.getState().completed);
    const recoverableMccPhase = [
        JOURNEY.MCC_OBSERVE,
        JOURNEY.MCC_RUNNING,
        JOURNEY.MCC_COMPLETE,
    ].includes(phase);
    if (phase === JOURNEY.MCC_COMPLETE || (recoverableMccPhase && completed.has('mcc'))) {
        phase = dairyJourneyDirector.setPhase(JOURNEY.TANKER_OBSERVE, { completeChapter: 'mcc' });
    }
    // A facility reload can roll a transient interior phase back to its entry
    // checkpoint. Completed chapters are stronger evidence than that rollback:
    // recover the next exterior handoff instead of asking the player to repeat
    // an already-finished production run.
    const recoverableMppPhase = [
        JOURNEY.MPP_RECEIVING_OBSERVE,
        JOURNEY.MPP_SAMPLING,
        JOURNEY.MPP_ENTRY_READY,
        JOURNEY.MPP_INTAKE_OBSERVE,
        JOURNEY.MPP_INTAKE_RUNNING,
        JOURNEY.MPP_PACKAGING_OBSERVE,
        JOURNEY.MPP_PACKAGING_RUNNING,
        JOURNEY.MPP_COMPLETE,
    ].includes(phase);
    if (recoverableMppPhase && (mppPackagingComplete || completed.has('mpp'))) {
        phase = dairyJourneyDirector.setPhase(JOURNEY.FLATBED_OBSERVE, { completeChapter: 'mpp' });
    } else if (phase === JOURNEY.MPP_COMPLETE) {
        phase = dairyJourneyDirector.setPhase(JOURNEY.FLATBED_OBSERVE, { completeChapter: 'mpp' });
    }
    const recoverableDcPhase = [
        JOURNEY.DC_ENTRY_READY,
        JOURNEY.DC_RECEIVING_OBSERVE,
        JOURNEY.DC_RECEIVING,
        JOURNEY.DC_ORDER_OBSERVE,
        JOURNEY.DC_ORDER,
    ].includes(phase);
    if (recoverableDcPhase && completed.has('dc')) {
        phase = dairyJourneyDirector.setPhase(JOURNEY.HOME_DELIVERY_OBSERVE, { completeChapter: 'dc' });
    }
    if (phase === JOURNEY.TANKER_OBSERVE || phase === JOURNEY.TANKER_TRANSIT
        || (savedTanker && phase === JOURNEY.MPP_RECEIVING_OBSERVE)) {
        createMccJourneyDispatch();
    }
    if (phase === JOURNEY.FLATBED_OBSERVE || phase === JOURNEY.FLATBED_TRANSIT) {
        createMppJourneyDispatch();
    }
    if ([JOURNEY.DC_UNLOAD_OBSERVE, JOURNEY.DC_UNLOADING].includes(phase)) {
        createDcJourneyExterior({
            enableReceiving: true,
            incomingTruckName: currentBgScene.getObjectByName(MPP_TO_DC_TRUCK_NAME)
                ? MPP_TO_DC_TRUCK_NAME
                : null,
        });
    }
    if ([
        JOURNEY.HOME_DELIVERY_OBSERVE,
        JOURNEY.HOME_DELIVERY_TRANSIT,
        JOURNEY.HOME_HANDOFF_OBSERVE,
        JOURNEY.HOME_HANDOFF,
        JOURNEY.COMPLETE,
    ].includes(phase)) {
        createDcJourneyExterior({ enableReceiving: false });
    }
}

function journeyGate(phase, id, position, radius, trigger, options = {}) {
    if (!position) return null;
    return { phase, id, position, radius, onTrigger: trigger, ...options };
}

function resolveDairyJourneyObservationGate() {
    const phase = dairyJourneyDirector.phase;
    if (exteriorSceneFile === SCENES.GCC_MAIN_MAP) {
        // MCC restarts its own cycle any time the player is standing in its
        // collection lane and it's genuinely idle — independent of
        // gccFlowPhase, so walking back in to replay MCC always works even
        // after the event-stage has moved on (e.g. the player skipped ahead
        // to GPP first). The event stage itself is only advanced here when
        // this is the normal, in-sequence first visit; an out-of-sequence
        // restart leaves gccFlowPhase — and autopilot targeting — alone.
        if (
            interiorTransition?.activeId === 'mccInterior'
            && mccProcessDirector?.getDebugState()?.waitingForTrigger
        ) {
            // No more stand-in-the-circle requirement — the process starts
            // the instant the interior is ready, retried every frame until
            // the director confirms it (it no-ops once already running).
            if (mccProcessDirector?.startCycle() && gccFlowPhase === GCC_FLOW.MCC_OBSERVE) {
                setGccFlowPhase(GCC_FLOW.MCC_RUNNING);
            }
            return null;
        }
        if (gccFlowPhase === GCC_FLOW.TANKER_OBSERVE) {
            return journeyGate(
                phase,
                'gcc-mcc-tanker',
                mccDispatchDirector?.getObservationTarget(journeyObservationTarget),
                11,
                () => {
                    if (!mccDispatchDirector?.beginDeparture()) return false;
                    setGccFlowPhase(GCC_FLOW.TANKER_TRANSIT);
                    return true;
                },
            );
        }
        if (gccFlowPhase === GCC_FLOW.OUTBOUND_OBSERVE) {
            return journeyGate(
                phase,
                'gcc-gpp-outbound-vehicle',
                gppOutboundDispatchDirector?.getObservationTarget(journeyObservationTarget),
                11,
                () => {
                    if (!gppOutboundDispatchDirector?.beginRoute()) return false;
                    setGccFlowPhase(GCC_FLOW.OUTBOUND_TRANSIT);
                    return true;
                },
            );
        }
        return null;
    }
    // Same as the GCC branch above: restart MCC any time it's idle and the
    // player is in its lane, regardless of the current journey phase, so
    // replaying it out of sequence always works without disturbing the
    // journey phase (and therefore autopilot) when this is a replay.
    if (
        interiorTransition?.activeId === 'mccInterior'
        && mccProcessDirector?.getDebugState()?.waitingForTrigger
    ) {
        // No more stand-in-the-circle requirement — see the matching GCC
        // branch above for why this just fires directly every frame.
        if (mccProcessDirector?.startCycle() && phase === JOURNEY.MCC_OBSERVE) {
            dairyJourneyDirector.setPhase(JOURNEY.MCC_RUNNING);
        }
        return null;
    }
    if (phase === JOURNEY.TANKER_OBSERVE) {
        return journeyGate(phase, 'mcc-tanker', mccDispatchDirector?.getObservationTarget(journeyObservationTarget), 9, () => {
            if (!mccDispatchDirector?.beginDeparture()) return false;
            dairyJourneyDirector.setPhase(JOURNEY.TANKER_TRANSIT);
            return true;
        });
    }
    if (phase === JOURNEY.MPP_RECEIVING_OBSERVE) {
        return journeyGate(phase, 'mpp-tanker-receiving', mppExteriorWorkflowDirector?.getObservationTarget(journeyObservationTarget), 3, () => {
            if (!mppExteriorWorkflowDirector?.startSampling()) return false;
            dairyJourneyDirector.setPhase(JOURNEY.MPP_SAMPLING);
            return true;
        }, { dwellSeconds: 1, useExistingMarker: true });
    }
    if (phase === JOURNEY.MPP_INTAKE_OBSERVE) {
        // Interior animation starter — auto-fires, no observation circle.
        if (mppInteriorWorkflowDirector?.startLabApproval()) {
            dairyJourneyDirector.setPhase(JOURNEY.MPP_INTAKE_RUNNING);
        }
        return null;
    }
    if (phase === JOURNEY.MPP_PACKAGING_OBSERVE) {
        // Interior animation starter — auto-fires, no observation circle.
        if (mppInteriorWorkflowDirector?.startPackaging()) {
            dairyJourneyDirector.setPhase(JOURNEY.MPP_PACKAGING_RUNNING);
        }
        return null;
    }
    if (phase === JOURNEY.FLATBED_OBSERVE) {
        return journeyGate(phase, 'mpp-flatbed', mppDispatchDirector?.getObservationTarget(journeyObservationTarget), 12, () => {
            if (!mppDispatchDirector?.beginDeparture()) return false;
            dairyJourneyDirector.setPhase(JOURNEY.FLATBED_TRANSIT);
            return true;
        });
    }
    if (phase === JOURNEY.DC_UNLOAD_OBSERVE) {
        return journeyGate(phase, 'dc-unloading', dcExteriorWorkflowDirector?.getObservationTarget('unload', journeyObservationTarget), 3, () => {
            if (!dcExteriorWorkflowDirector?.beginUnloading()) return false;
            dairyJourneyDirector.setPhase(JOURNEY.DC_UNLOADING);
            return true;
        }, { dwellSeconds: 1, useExistingMarker: true });
    }
    if (phase === JOURNEY.DC_RECEIVING_OBSERVE) {
        // Interior animation starter — auto-fires, no observation circle.
        if (dcInteriorWorkflowDirector?.startReceiving()) {
            dairyJourneyDirector.setPhase(JOURNEY.DC_RECEIVING);
        }
        return null;
    }
    if (phase === JOURNEY.DC_ORDER_OBSERVE) {
        // Interior animation starter — auto-fires, no observation circle.
        if (dcInteriorWorkflowDirector?.startOrder()) {
            dairyJourneyDirector.setPhase(JOURNEY.DC_ORDER);
        }
        return null;
    }
    if (phase === JOURNEY.HOME_DELIVERY_OBSERVE) {
        return journeyGate(phase, 'dc-home-courier', dcExteriorWorkflowDirector?.getObservationTarget('home', journeyObservationTarget), 4, () => {
            if (!dcExteriorWorkflowDirector?.startCityDeparture()) return false;
            dairyJourneyDirector.setPhase(JOURNEY.HOME_DELIVERY_TRANSIT);
            return true;
        });
    }
    if (phase === JOURNEY.HOME_HANDOFF_OBSERVE) {
        // 'home' tracks the courier's own live position — he's stationary at
        // the random road stop by this point, which is also the location
        // the player is asked to stand at.
        return journeyGate(phase, 'home-resident-handoff', dcExteriorWorkflowDirector?.getObservationTarget('home', journeyObservationTarget), 7, () => {
            if (!dcExteriorWorkflowDirector?.startDeliveryEncounter()) return false;
            dairyJourneyDirector.setPhase(JOURNEY.HOME_HANDOFF);
            return true;
        });
    }
    return null;
}

function updateActiveGameplayDirectors(delta, playerPosition) {
    const transitionState = interiorTransition?.state ?? 'exterior';
    const interiorWorkflow = selectInteriorWorkflow(
        transitionState,
        interiorTransition?.activeId,
    );
    if (interiorWorkflow === 'gppInterior') {
        // Observation remains responsive while the GPP simulation is frozen.
        gppTestingVideoSystem?.update(playerPosition, delta);
        // Soft-lock the camera toward the screen while watching; joystick
        // movement still works, and manual orbiting still overrides this.
        followCamera.setFocusPoint(
            gppTestingVideoSystem?.inside
                ? gppTestingVideoSystem.getCameraFocusPoint(camera, gppVideoFocusPoint)
                : null,
        );
        if (gppTestingVideoSystem?.inside && !gppTestingVideoSystem.completed) {
            // Keep this guidance occupying the same top-centre layer as the
            // journey-saved toast for the full observation session.
            if (!gameShell?.isToastVisible(GPP_VIDEO_WARNING_TOAST_KEY)) {
                gameShell?.showToast({
                    key: GPP_VIDEO_WARNING_TOAST_KEY,
                    title: 'GPP process and voice paused',
                    message: 'Keep standing in the observation circle to continue watching the testing video. Leaving the circle pauses the video.',
                    tone: 'warning',
                    icon: '!',
                    duration: 0,
                });
            }
        } else {
            gameShell?.hideToast(GPP_VIDEO_WARNING_TOAST_KEY);
        }
    } else if (followCamera.focusPoint) {
        followCamera.setFocusPoint(null);
    }
    if (npcNavigationEditor?.paused) return;

    // Exactly one interior workflow is eligible. Transition states intentionally
    // update none: input and movement are locked while environments swap.
    if (interiorWorkflow === 'mccProcess') {
        mccProcessDirector?.update(delta, playerPosition);
    } else if (interiorWorkflow === 'mppInterior') {
        mppInteriorWorkflowDirector?.update(delta, playerPosition);
    } else if (interiorWorkflow === 'gppInterior') {
        gppInteriorWorkflowDirector?.update(delta, playerPosition);
    } else if (interiorWorkflow === 'dcInterior') {
        dcInteriorWorkflowDirector?.update(delta, playerPosition);
    } else if (transitionState === 'exterior') {
        const nearDc = isPlayerNearExteriorSite('COLD_STORAGE', playerPosition);

        // Dispatch owns its movement, including asset/road preparation after a
        // map return. Distance must not strand a restored vehicle in waiting-road.
        mccDispatchDirector?.update(delta, playerPosition);

        // The GPP outbound run is deliberately independent of player distance:
        // exiting the plant is the one-shot trigger and the delivery completes
        // along the road even when the player stays at the gate.
        gppOutboundDispatchDirector?.update(delta, playerPosition);

        // Also distance-independent: gating this behind nearMpp meant install()
        // (and therefore getObservationTarget(), which the nav arrow/autopilot
        // read every frame regardless of distance) never ran until the player
        // was already close — guidance stayed dark the whole walk over.
        mppExteriorWorkflowDirector?.update(delta, playerPosition);

        mppDispatchDirector?.update(delta, playerPosition);

        // A home delivery travels all the way out to a random city stop, far
        // from the DC building — same distance-independence reasoning as
        // MPP's fix above applies here too. Gating this on deliveryDeparted/
        // deliveryReachedCity missed every state before departure (not yet
        // installed, waiting for the road network, prepared but idle at the
        // wait spot), which is exactly the "reload far from DC, no nav arrow
        // or autopilot ever appears" bug: install() (and therefore
        // getObservationTarget()) never got a chance to run. The crate/truck
        // unloading leg is still distance-gated — that one stays local to
        // the DC building.
        const dcHomeDeliveryActive = dcExteriorWorkflowDirector?.enableReceiving === false;
        if (nearDc || dcHomeDeliveryActive) {
            dcExteriorWorkflowDirector?.update(delta, playerPosition);
        }
    }
    const observationGate = resolveDairyJourneyObservationGate();
    currentJourneyObservationGate = observationGate;
    dairyJourneyDirector.update(delta, playerPosition, observationGate);
    journeyObservationMarker.update(gameShell?.settings.reducedMotion ? 0 : delta, {
        gate: observationGate,
        observation: dairyJourneyDirector.observation,
        playerPosition,
        active: Boolean(
            gameShell?.started
            && !gameShell.capturesInput()
            && gameShell.settings.showGuidance
            && !interiorTransition?.locked
        ),
    });
    facilityCheckpointMarker.update(gameShell?.settings.reducedMotion ? 0 : delta, resolveFacilityCheckpointMarker(playerPosition));
    navigationArrow.update(playerMesh.position, resolveNavigationArrowTarget(), Boolean(
        gameShell?.started
        && !gameShell.loading
        && !gameShell.capturesInput()
        && !interiorTransition?.locked,
    ));

    if (interiorWorkflow === 'gppInterior') {
        const focusTarget = gppInteriorWorkflowDirector?.resolveFocusTarget(gppFocusTarget) ?? null;
        let focusEnabled = false;
        if (focusTarget) {
            const distance = playerMesh.position.distanceTo(focusTarget);
            const onScreen = isPositionOnScreen(focusTarget, camera);
            focusEnabled = Boolean(
                gameShell?.started
                && !gameShell.loading
                && !gameShell.capturesInput()
                && !interiorTransition?.locked
                && !(distance <= GPP_FOCUS_HIDE_RADIUS && onScreen),
            );
        }
        gppFocusArrow.update(playerMesh.position, focusTarget, focusEnabled);

        const isActorFocus = Boolean(focusTarget)
            && gppInteriorWorkflowDirector?.focusState
            && gppInteriorWorkflowDirector.focusState !== 'lab-entrance';
        gppFocusCone.visible = isActorFocus;
        if (isActorFocus) {
            gppFocusConeTime += delta;
            const wave = Math.sin(gppFocusConeTime * 3.2);
            gppFocusCone.position.set(focusTarget.x, focusTarget.y + GPP_FOCUS_CONE_HEIGHT + wave * 0.12, focusTarget.z);
            gppFocusCone.rotation.y += delta * 1.6;
        }
    } else {
        gppFocusArrow.update(null, null, false);
        gppFocusCone.visible = false;
    }

    if (interiorWorkflow === 'mppInterior') {
        const focusTarget = mppInteriorWorkflowDirector?.resolveFocusTarget(mppFocusTarget) ?? null;
        let focusEnabled = false;
        if (focusTarget) {
            const distance = playerMesh.position.distanceTo(focusTarget);
            const onScreen = isPositionOnScreen(focusTarget, camera);
            focusEnabled = Boolean(
                gameShell?.started
                && !gameShell.loading
                && !gameShell.capturesInput()
                && !interiorTransition?.locked
                && !(distance <= MPP_FOCUS_HIDE_RADIUS && onScreen),
            );
        }
        mppFocusArrow.update(playerMesh.position, focusTarget, focusEnabled);

        const isActorFocus = Boolean(focusTarget)
            && mppInteriorWorkflowDirector?.focusState
            && mppInteriorWorkflowDirector.focusState !== 'lab-door';
        mppFocusCone.visible = isActorFocus;
        if (isActorFocus) {
            mppFocusConeTime += delta;
            const wave = Math.sin(mppFocusConeTime * 3.2);
            mppFocusCone.position.set(focusTarget.x, focusTarget.y + MPP_FOCUS_CONE_HEIGHT + wave * 0.12, focusTarget.z);
            mppFocusCone.rotation.y += delta * 1.6;
        }
    } else {
        mppFocusArrow.update(null, null, false);
        mppFocusCone.visible = false;
    }

    if (interiorWorkflow === 'dcInterior') {
        const focusTarget = dcInteriorWorkflowDirector?.resolveFocusTarget(dcFocusTarget) ?? null;
        let focusEnabled = false;
        if (focusTarget) {
            const distance = playerMesh.position.distanceTo(focusTarget);
            const onScreen = isPositionOnScreen(focusTarget, camera);
            focusEnabled = Boolean(
                gameShell?.started
                && !gameShell.loading
                && !gameShell.capturesInput()
                && !interiorTransition?.locked
                && !(distance <= DC_FOCUS_HIDE_RADIUS && onScreen),
            );
        }
        dcFocusArrow.update(playerMesh.position, focusTarget, focusEnabled);

        const isActorFocus = Boolean(focusTarget) && Boolean(dcInteriorWorkflowDirector?.focusState);
        dcFocusCone.visible = isActorFocus;
        if (isActorFocus) {
            dcFocusConeTime += delta;
            const wave = Math.sin(dcFocusConeTime * 3.2);
            dcFocusCone.position.set(focusTarget.x, focusTarget.y + DC_FOCUS_CONE_HEIGHT + wave * 0.12, focusTarget.z);
            dcFocusCone.rotation.y += delta * 1.6;
        }
    } else {
        dcFocusArrow.update(null, null, false);
        dcFocusCone.visible = false;
    }

    {
        const focusTarget = mppExteriorWorkflowDirector?.resolveFocusTarget(mppExteriorFocusTarget) ?? null;
        let focusEnabled = false;
        if (focusTarget) {
            const distance = playerMesh.position.distanceTo(focusTarget);
            const onScreen = isPositionOnScreen(focusTarget, camera);
            focusEnabled = Boolean(
                gameShell?.started
                && !gameShell.loading
                && !gameShell.capturesInput()
                && !interiorTransition?.locked
                && !(distance <= MPP_EXTERIOR_FOCUS_HIDE_RADIUS && onScreen),
            );
        }
        mppExteriorFocusArrow.update(playerMesh.position, focusTarget, focusEnabled);

        const isActorFocus = Boolean(focusTarget) && Boolean(mppExteriorWorkflowDirector?.focusState);
        mppExteriorFocusCone.visible = isActorFocus;
        if (isActorFocus) {
            mppExteriorFocusConeTime += delta;
            const wave = Math.sin(mppExteriorFocusConeTime * 3.2);
            mppExteriorFocusCone.position.set(focusTarget.x, focusTarget.y + MPP_EXTERIOR_FOCUS_CONE_HEIGHT + wave * 0.12, focusTarget.z);
            mppExteriorFocusCone.rotation.y += delta * 1.6;
        }
    }

    {
        const focusTarget = dcExteriorWorkflowDirector?.resolveFocusTarget(dcExteriorFocusTarget) ?? null;
        let focusEnabled = false;
        if (focusTarget) {
            const distance = playerMesh.position.distanceTo(focusTarget);
            const onScreen = isPositionOnScreen(focusTarget, camera);
            focusEnabled = Boolean(
                gameShell?.started
                && !gameShell.loading
                && !gameShell.capturesInput()
                && !interiorTransition?.locked
                && !(distance <= DC_EXTERIOR_FOCUS_HIDE_RADIUS && onScreen),
            );
        }
        dcExteriorFocusArrow.update(playerMesh.position, focusTarget, focusEnabled);

        const isActorFocus = Boolean(focusTarget) && Boolean(dcExteriorWorkflowDirector?.focusState);
        dcExteriorFocusCone.visible = isActorFocus;
        if (isActorFocus) {
            dcExteriorFocusConeTime += delta;
            const wave = Math.sin(dcExteriorFocusConeTime * 3.2);
            dcExteriorFocusCone.position.set(focusTarget.x, focusTarget.y + DC_EXTERIOR_FOCUS_CONE_HEIGHT + wave * 0.12, focusTarget.z);
            dcExteriorFocusCone.rotation.y += delta * 1.6;
        }
    }
}

function resolveActivePlayerDynamicCollisions(current, previous) {
    const transitionState = interiorTransition?.state ?? 'exterior';
    const interiorWorkflow = selectInteriorWorkflow(
        transitionState,
        interiorTransition?.activeId,
    );

    // Interior collision is mutually exclusive by construction. This replaces
    // seven optional resolver calls with one direct branch.
    if (interiorWorkflow === 'mccProcess') {
        return mccProcessDirector?.resolvePlayerCollision(current, previous) ?? false;
    }
    if (interiorWorkflow === 'mppInterior') {
        return mppInteriorWorkflowDirector?.resolvePlayerCollision(current, previous) ?? false;
    }
    if (interiorWorkflow === 'gppInterior') {
        return gppInteriorWorkflowDirector?.resolvePlayerCollision(current, previous) ?? false;
    }
    if (interiorWorkflow === 'dcInterior') {
        return dcInteriorWorkflowDirector?.resolvePlayerCollision(current, previous) ?? false;
    }
    if (transitionState !== 'exterior') return false;

    // Moving vehicles get a constant-time centre-distance broad phase before
    // their three-circle body resolver is allowed to allocate obstacle records.
    if (
        mccDispatchDirector?.isPlayerNearVehicle(current) &&
        mccDispatchDirector.resolvePlayerCollision(current, previous)
    ) return true;
    if (
        mppDispatchDirector?.isPlayerNearVehicle(current) &&
        mppDispatchDirector.resolvePlayerCollision(current, previous)
    ) return true;
    if (
        gppOutboundDispatchDirector?.isPlayerNearVehicle(current) &&
        gppOutboundDispatchDirector.resolvePlayerCollision(current, previous)
    ) return true;

    if (
        isPlayerNearExteriorSite('MPP', current) &&
        mppExteriorWorkflowDirector?.resolvePlayerCollision(current, previous)
    ) return true;

    const nearDcSite = isPlayerNearExteriorSite('COLD_STORAGE', current);
    if (
        (nearDcSite || dcExteriorWorkflowDirector?.hasDynamicObstacleNear(current)) &&
        dcExteriorWorkflowDirector?.resolvePlayerCollision(current, previous)
    ) return true;

    if (
        farmLifeDirector?.isPlayerNearActivity(current, 10) &&
        farmLifeDirector.resolvePlayerCollision(current, previous)
    ) return true;

    return false;
}

function cropPopulationForProfile(profile = activeGraphicsProfile) {
    return allocateCropPopulation(
        resolveCropPopulationBudget(profile?.vegetationScale),
    );
}

function applyOriginalCropQuality(profile = activeGraphicsProfile) {
    if (originalSceneCropFields.size === 0) return;
    const populations = cropPopulationForProfile(profile);
    for (const [type, field] of originalSceneCropFields) {
        field.setQuality({
            profileId: profile.id,
            populationCap: populations[type],
        });
    }
    camera.getWorldPosition(cropLodCameraPosition);
    for (const field of originalSceneCropFields.values()) {
        field.updateLod(cropLodCameraPosition, { force: true });
    }
    cropLodUpdateTimer = 0;
}

function updateOriginalCropLods(renderCamera, delta) {
    if (originalSceneCropFields.size === 0) return;
    cropLodUpdateTimer -= delta;
    if (cropLodUpdateTimer > 0) return;
    cropLodUpdateTimer = 0.15;
    renderCamera.getWorldPosition(cropLodCameraPosition);
    for (const field of originalSceneCropFields.values()) {
        field.updateLod(cropLodCameraPosition);
    }
}

function disposeOriginalSceneCrops() {
    for (const field of originalSceneCropFields.values()) field.dispose();
    originalSceneCropFields.clear();
    cropLodUpdateTimer = 0;
}

window.getCropPerformanceState = () => ({
    profile: activeGraphicsProfile.id,
    vegetationScale: activeGraphicsProfile.vegetationScale,
    populationBudget: cropPopulationForProfile(activeGraphicsProfile),
    fields: Object.fromEntries(
        [...originalSceneCropFields].map(([type, field]) => [type, field.getDebugState()]),
    ),
});

try {
    rewardExperience = new RewardExperience({
        boundaryUrl: ASSETS.data.delhiNcrBoundary,
        originalMapId: SCENES.ORIGINAL_MAIN_MAP,
        gheeMapId: SCENES.GCC_MAIN_MAP,
        capturesExternalInput: capturesExternalOverlayInput,
        onOpenChange: ({ onboarding, drawer }) => {
            if (onboarding || drawer) clearGameplayInput();
            syncGameplayInputAvailability();
        },
    });
    rewardExperience.setDebug(isDebugMode);
    void rewardExperience.initialize().catch((error) => {
        console.error('[rewards] failed to initialize static reward mode', error);
        rewardExperience?.ui.showToast({
            title: 'Rewards unavailable',
            message: 'The scene remains playable, but local reward storage could not start.',
            tone: 'warning',
        });
    });
} catch (error) {
    console.error('[rewards] failed to create reward experience', error);
}

window.getRewardState = () => rewardExperience?.getDebugState() ?? null;
window.openRewards = () => rewardExperience?.ui.setOpen(true) ?? false;
window.collectHiddenReward = () => rewardExperience?.interactHidden() ?? Promise.resolve(false);
window.getFacilityLODState = () => facilitySystem?.getDebugState() ?? null;
window.getFacilityInteriorState = () => interiorTransition?.getDebugState() ?? null;
window.getColliderDebugState = () => colliderDebugOverlay.getState();
window.setColliderDebugEnabled = (enabled) => {
    colliderDebugSettings.enabled = Boolean(enabled);
    return applyColliderDebugSetting();
};
window.getBillboardState = (id = null) => billboardSystem?.getState(id) ?? null;
window.getMapSignpostState = () => groundDirectionSignSystem?.getState() ?? null;
window.getMCCProcessState = () => mccProcessDirector?.getDebugState() ?? null;
window.getMCCDispatchState = () => mccDispatchDirector?.getDebugState() ?? null;
window.getGPPOutboundDispatchState = () => gppOutboundDispatchDirector?.getDebugState() ?? null;
window.getGPPInteriorWorkflowState = () => gppInteriorWorkflowDirector?.getDebugState() ?? null;
window.getGPPTestingVideoState = () => gppTestingVideoSystem?.getDebugState() ?? null;
window.saveGPPTestingVideoLayout = () => saveGppVideoLayout();
window.getGCCFlowState = () => ({
    phase: gccFlowPhase,
    pendingGppOutboundDeparture,
    active: exteriorSceneFile === SCENES.GCC_MAIN_MAP,
});
window.getWorldStatusIndicatorState = () => worldStatusIndicators.getState();
window.getMPPExteriorWorkflowState = () => mppExteriorWorkflowDirector?.getDebugState() ?? null;
window.getMPPInteriorWorkflowState = () => mppInteriorWorkflowDirector?.getDebugState() ?? null;
window.getMPPDispatchState = () => mppDispatchDirector?.getDebugState() ?? null;
window.getDCExteriorWorkflowState = () => dcExteriorWorkflowDirector?.getDebugState() ?? null;
window.getDCInteriorWorkflowState = () => dcInteriorWorkflowDirector?.getDebugState() ?? null;
window.getDairyJourneyState = () => dairyJourneyDirector.getState();
window.getPlayerWorldPosition = () => playerMesh.position.toArray()
    .map((value) => Number(value.toFixed(3)));
window.restartDairyJourney = () => dairyJourneyDirector.restart();
window.getFarmLifeState = () => farmLifeDirector?.getDebugState() ?? null;
window.getRegionalFruitOrchardState = () => regionalFruitOrchard?.getDebugState() ?? null;
window.getGameplayActivationState = () => {
    const transitionState = interiorTransition?.state ?? 'exterior';
    const near = {
        mcc: transitionState === 'exterior' && isPlayerNearExteriorSite('MCC', playerMesh.position),
        mpp: transitionState === 'exterior' && isPlayerNearExteriorSite('MPP', playerMesh.position),
        dc: transitionState === 'exterior' && isPlayerNearExteriorSite('COLD_STORAGE', playerMesh.position),
        farm: farmLifeActiveThisFrame,
    };
    return {
        transitionState,
        activeInteriorId: interiorTransition?.activeId ?? null,
        selectedInteriorWorkflow: selectInteriorWorkflow(
            transitionState,
            interiorTransition?.activeId,
        ),
        near,
        transit: {
            mccDispatch: isTransitWorkflowState('mccDispatch', mccDispatchDirector?.state),
            gppOutbound: gppOutboundDispatchDirector?.state === 'moving',
            mppDispatch: isTransitWorkflowState('mppDispatch', mppDispatchDirector?.state),
            dcDelivery: Boolean(
                dcExteriorWorkflowDirector?.deliveryDeparted &&
                !dcExteriorWorkflowDirector?.deliveryReachedCity,
            ),
        },
        facilityUpdateHz: 10,
        rewardUpdateHz: 10,
    };
};
window.talkToGrassFarmer = () => farmLifeDirector?.talkToCaretaker() ?? false;
window.setMCCProcessTimeScale = (value) => mccProcessDirector?.setTimeScale(value) ?? null;
window.setMCCDispatchTimeScale = (value) => mccDispatchDirector?.setTimeScale(value) ?? null;
window.setGPPOutboundTimeScale = (value) => gppOutboundDispatchDirector?.setTimeScale(value) ?? null;
window.setGPPWorkflowTimeScale = (value) => gppInteriorWorkflowDirector?.setTimeScale(value) ?? null;
window.setMPPWorkflowTimeScale = (value) => ({
    exterior: mppExteriorWorkflowDirector?.setTimeScale(value) ?? null,
    interior: mppInteriorWorkflowDirector?.setTimeScale(value) ?? null,
    dispatch: mppDispatchDirector?.setTimeScale(value) ?? null,
});
window.setDCWorkflowTimeScale = (value) => ({
    exterior: dcExteriorWorkflowDirector?.setTimeScale(value) ?? null,
    interior: dcInteriorWorkflowDirector?.setTimeScale(value) ?? null,
});
window.setBillboardVisible = (id, visible) => {
    if (!billboardSystem) throw new Error('Load a farm main map first.');
    const settings = billboardDebugSettings[id];
    if (!settings) throw new Error(`Unknown billboard: ${id}`);
    settings.enabled = Boolean(visible);
    return billboardSystem.setVisible(id, visible);
};
window.setBillboardImage = (id, url) => {
    if (!billboardSystem) {
        return Promise.reject(new Error('Load a farm main map first.'));
    }
    return billboardSystem.setImage(id, url);
};
window.setBillboardVideo = (id, url, options = {}) => {
    if (!billboardSystem) {
        return Promise.reject(new Error('Load a farm main map first.'));
    }
    return billboardSystem.setVideo(id, url, options);
};
window.setBillboardMedia = (id, url) => {
    if (!billboardSystem) {
        return Promise.reject(new Error('Load a farm main map first.'));
    }
    const settings = billboardDebugSettings[id];
    if (settings) settings.mediaUrl = url ?? '';
    return billboardSystem.setMedia(id, url);
};
const grassUniforms = { uTime: { value: 0 } };
const waterUniforms = {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3() },
    uPlayerMoving: { value: 0 }
};
const MOUNTAIN_RIVER_SPAWN = new THREE.Vector3(3.2, 0.60, 1.35);
let mountainRiverRuntime = null;
let mountainRiverInteraction = null;
let playerWaterSubmerge = 0;
let lastGraphicsRenderTime = -Infinity;

function applyGraphicsQualityToEffects() {
    const profile = activeGraphicsProfile;
    if (vfxFireflies) {
        const count = Math.round(vfxSettings.fireflyCount * profile.fireflyScale);
        vfxFireflies.mesh.visible = count > 0;
        vfxFireflies.mesh.material.uniforms.uCount.value = count;
    }
    if (vfxDandelions) vfxDandelions.mesh.visible = profile.dandelions;
    if (vfxBirds) vfxBirds.mesh.visible = profile.birds;
    if (vfxRainbow) vfxRainbow.mesh.visible = profile.rainbow;
    if (activeTornado?.mesh) activeTornado.mesh.visible = profile.tornado;
}

function applyStylization({ persist = true } = {}) {
    const stylization = resolveStylization(activeGraphicsProfile, {
        celShading: graphicsSettings.celShading,
        abetoCel: graphicsSettings.abetoCel,
        outlines: graphicsSettings.outlines,
    });
    adaptiveStylization.setQuality(stylization);
    graphicsSettings.activeCelShading = stylization.abetoEnabled
        ? `Held (${stylization.classicCelBands || 'off'}; Abeto active)`
        : (stylization.celBands > 0 ? `${stylization.celBands} bands` : 'Off');
    graphicsSettings.activeAbetoCel = stylization.abetoEnabled
        ? `On (${Math.round(stylization.abetoStrength * 100)}% shadow cut)`
        : 'Off';
    graphicsSettings.activeOutlines = stylization.outlines
        ? `On (${Math.round(stylization.outlineResolutionScale * 100)}% post resolution)`
        : 'Off';
    if (persist) {
        localStorage.setItem(CEL_SHADING_STORAGE_KEY, graphicsSettings.celShading);
        localStorage.setItem(ABETO_CEL_STORAGE_KEY, graphicsSettings.abetoCel);
        localStorage.setItem(OUTLINE_STORAGE_KEY, graphicsSettings.outlines);
    }
    return stylization;
}

function setCelShading(choice) {
    graphicsSettings.celShading = normalizeCelShadingChoice(choice);
    applyStylization();
    return getGraphicsState();
}

function setAbetoCel(choice) {
    graphicsSettings.abetoCel = normalizeAbetoCelChoice(choice);
    applyStylization();
    return getGraphicsState();
}

function setOutlines(choice) {
    graphicsSettings.outlines = normalizeOutlineChoice(choice);
    applyStylization();
    return getGraphicsState();
}

function getGraphicsState() {
    const stylization = adaptiveStylization.getState();
    return {
        requested: graphicsSettings.preset,
        active: activeGraphicsProfile.id,
        activeLabel: activeGraphicsProfile.label,
        detected: activeGraphicsProfile.detected,
        renderer: graphicsCapabilities.rendererName,
        deviceMemory: graphicsCapabilities.deviceMemory ?? null,
        hardwareConcurrency: graphicsCapabilities.hardwareConcurrency ?? null,
        touchDevice: graphicsCapabilities.isTouch,
        pixelRatio: renderer.getPixelRatio(),
        targetFps: activeGraphicsProfile.targetFps || 'display',
        shadows: renderer.shadowMap.enabled,
        shadowMapSize: activeGraphicsProfile.shadowMapSize,
        shadowRadius: activeGraphicsProfile.shadowRadius,
        shadowUpdateFps: activeGraphicsProfile.shadowUpdateInterval > 0
            ? Math.round(1 / activeGraphicsProfile.shadowUpdateInterval)
            : 0,
        simpleSky: activeGraphicsProfile.simpleSky,
        precipitationScale: activeGraphicsProfile.precipitationScale,
        vegetationScale: activeGraphicsProfile.vegetationScale,
        cropPopulationTarget: resolveCropPopulationBudget(
            activeGraphicsProfile.vegetationScale,
        ),
        animalMinimumLOD: activeGraphicsProfile.animalMinimumLOD,
        facilityMinimumLOD: activeGraphicsProfile.facilityMinimumLOD,
        billboardTextureSize: activeGraphicsProfile.billboardTextureSize,
        billboardVideoMaxActive: activeGraphicsProfile.billboardVideoMaxActive,
        billboardVideoMaxDistance: activeGraphicsProfile.billboardVideoMaxDistance,
        billboardVideoQuality: activeGraphicsProfile.billboardVideoQuality,
        celShadingChoice: graphicsSettings.celShading,
        celBands: stylization.celBands,
        classicCelBands: stylization.classicCelBands,
        abetoCelChoice: graphicsSettings.abetoCel,
        abetoCel: stylization.abetoEnabled,
        abetoCelStrength: stylization.abetoStrength,
        outlinesChoice: graphicsSettings.outlines,
        outlines: stylization.outlines,
        outlineResolutionScale: stylization.outlineResolutionScale,
    };
}

function applyGraphicsQuality(choice, { persist = true } = {}) {
    const requested = normalizeGraphicsChoice(choice);
    activeGraphicsProfile = resolveGraphicsPreset(requested, graphicsCapabilities);
    graphicsSettings.preset = requested;
    graphicsSettings.active = requested === 'auto'
        ? `${activeGraphicsProfile.label} (auto)`
        : activeGraphicsProfile.label;

    applyGraphicsPixelRatio();
    camera.far = activeGraphicsProfile.farPlane;
    camera.updateProjectionMatrix();

    renderer.shadowMap.enabled = activeGraphicsProfile.shadows;
    renderer.shadowMap.type = activeGraphicsProfile.softShadows
        ? THREE.PCFSoftShadowMap
        : THREE.PCFShadowMap;
    dirLight.castShadow = activeGraphicsProfile.shadows;
    if (activeGraphicsProfile.shadows) {
        const shadowSize = activeGraphicsProfile.shadowMapSize;
        if (
            dirLight.shadow.mapSize.width !== shadowSize ||
            dirLight.shadow.mapSize.height !== shadowSize
        ) {
            dirLight.shadow.map?.dispose();
            dirLight.shadow.map = null;
            dirLight.shadow.mapSize.set(shadowSize, shadowSize);
        }
    }
    configureDirectionalShadow(activeGraphicsProfile);

    weatherSystem.setQuality(activeGraphicsProfile);
    facilitySystem?.setMinimumLOD(Math.max(
        selectFacilityMinimumLOD(),
        activeGraphicsProfile.facilityMinimumLOD,
    ));
    billboardSystem?.setTextureSizeCap(
        activeGraphicsProfile.billboardTextureSize,
    );
    billboardSystem?.setPlaybackPolicy(getBillboardPlaybackPolicy());
    applyOriginalCropQuality(activeGraphicsProfile);
    applyGraphicsQualityToEffects();
    applyStylization({ persist: false });
    lastGraphicsRenderTime = -Infinity;
    if (persist) localStorage.setItem(GRAPHICS_STORAGE_KEY, requested);
    gameShell?.setSettings({ graphicsQuality: requested }, { notify: false });
    return getGraphicsState();
}

window.setGraphicsQuality = (choice) => applyGraphicsQuality(choice);
window.setCelShading = (choice) => setCelShading(choice);
window.setAbetoCelShading = (choice) => setAbetoCel(choice);
window.setCelOutlines = (choice) => setOutlines(choice);
window.getGraphicsState = () => getGraphicsState();

// The environment the player currently occupies: a facility interior when one
// is active, otherwise the loaded background scene. The indexed world collider
// is shared by player movement and camera avoidance, so detailed visual meshes
// are never recursively raycast every frame.
//
// Interiors deliberately do NOT use `scene`: the player's own body meshes, the
// worker, the river character and the editor gizmo are all children of it, and
// feeding those to buildWorldCollider makes the player collide with itself.
function getActiveEnvironmentRoot() {
    return interiorTransition?.interior?.group ?? currentBgScene ?? null;
}

function rebuildActiveWorldCollider() {
    const root = getActiveEnvironmentRoot();
    worldCollider = root
        ? buildWorldCollider(root, { exclusionCorridors: sceneEditor?.getCollisionExclusions() ?? [] })
        : null;
    playerWorldCollider = root
        ? appendPlayerBoundaryWalls(root, worldCollider)
        : null;
    return worldCollider;
}

const followCamera = new FollowCamera({
    camera,
    controls,
    target: playerMesh,
    settings: cameraSettings,
    getWorldCollider: () => worldCollider,
});

function resetMountainRiverRuntime() {
    if (mountainRiverInteraction) mountainRiverInteraction.dispose();
    if (mountainRiverRuntime) mountainRiverRuntime.dispose();
    mountainRiverInteraction = null;
    mountainRiverRuntime = null;
    playerWaterSubmerge = 0;
    originalPlayerVisual.position.y = 0;
}

// Same camera/controller bookkeeping as the mountain-river spawn, for any
// arbitrary world position (interior spawn, exterior return anchor).
function placePlayerAtWorldPosition(position, cameraOffset = null, lookAt = null) {
    const sceneDelta = position.clone().sub(playerMesh.position);
    playerMesh.position.copy(position);
    playerCollider.position.copy(position);
    let facingTarget = null;
    if (lookAt) {
        const target = Array.isArray(lookAt)
            ? new THREE.Vector3().fromArray(lookAt)
            : new THREE.Vector3(Number(lookAt.x), Number(lookAt.y), Number(lookAt.z));
        if (Number.isFinite(target.x + target.y + target.z)) {
            facingTarget = target;
            playerMesh.rotation.y = Math.atan2(
                target.x - position.x,
                target.z - position.z,
            );
        }
    }
    controller.reset();
    if (Array.isArray(cameraOffset) && cameraOffset.length >= 3) {
        camera.position.copy(position).add(new THREE.Vector3(
            Number(cameraOffset[0]) || 0,
            Number(cameraOffset[1]) || 0,
            Number(cameraOffset[2]) || 0,
        ));
        controls.target.copy(position);
        controls.target.y += cameraSettings.targetHeight;
    } else if (facingTarget) {
        const forward = facingTarget.clone().sub(position).setY(0);
        if (forward.lengthSq() < 1e-6) forward.set(0, 0, 1);
        else forward.normalize();
        controls.target.copy(position);
        controls.target.y += cameraSettings.targetHeight;
        camera.position.copy(controls.target)
            .addScaledVector(forward, -cameraSettings.distance);
        camera.position.y += 1.25;
    } else {
        camera.position.add(sceneDelta);
        controls.target.add(sceneDelta);
    }
    playerMotion.reset();
    followCamera.syncFromCurrent();
    buddyController.relocateNearTarget();
}

// The pedestrian gate remains deliberately non-collidable. This narrow floor
// support only bridges the authored terrain gap under the Cold Storage exit so
// a returning capsule cannot fall before it reaches the outdoor walkable mesh.
function installColdStorageExitThreshold(root) {
    if (!root || root.getObjectByName('COLLIDER_COLD_EXIT_THRESHOLD_RUNTIME')) return null;
    const support = new THREE.Mesh(
        new THREE.BoxGeometry(7.5, 0.3, 8.5),
        new THREE.MeshBasicMaterial({ visible: false }),
    );
    support.name = 'COLLIDER_COLD_EXIT_THRESHOLD_RUNTIME';
    support.userData.assetRole = 'collision';
    support.userData.ignoreCollision = false;
    support.userData.ignoreEditorSelection = true;
    const [exitX, exitY, exitZ] = facilityAssets.coldStorageInterior.contract.exteriorExitPosition;
    const localPosition = root.worldToLocal(new THREE.Vector3(exitX, exitY - 1.15, exitZ));
    support.position.copy(localPosition);
    root.add(support);
    return support;
}

function placePlayerAtMountainRiverSpawn() {
    const sceneDelta = MOUNTAIN_RIVER_SPAWN.clone().sub(playerMesh.position);
    playerMesh.position.copy(MOUNTAIN_RIVER_SPAWN);
    playerCollider.position.copy(MOUNTAIN_RIVER_SPAWN);
    controller.reset();
    camera.position.add(sceneDelta);
    controls.target.add(sceneDelta);
    playerMotion.reset();
    followCamera.syncFromCurrent();
    buddyController.relocateNearTarget();
}

function attachSceneEditor(sceneId, root) {
    discoverBuddyGuidePoints(root);
    buddyController.onEnvironmentChanged(sceneId);
    buddyGuideMarker.visible = false;
    buddySettings.mode = 'Follow';
    sceneEditor?.attachScene(sceneId, root).catch((error) => {
        console.error('[scene-editor] failed to attach scene edits', error);
    });
}

// Teardown shared by loadScene() and the facility-interior transition, so the
// two can never drift apart. GLB geometry is intentionally NOT disposed here —
// the loader caches source scenes and they are reused across loads.
function disposeCurrentEnvironment() {
    const tankerProgress = mccDispatchDirector?.captureTravelState();
    if (tankerProgress) mapTankerProgress.set(mccDispatchDirector.mapId, tankerProgress);
    const outboundProgress = gppOutboundDispatchDirector?.captureTravelState();
    if (outboundProgress) gccOutboundProgress = outboundProgress;
    colliderDebugOverlay.clear();
    openWorldAutopilot?.cancel('environment-change');
    navigationArrow.update(null, null, false);
    gppFocusArrow.update(null, null, false);
    gppFocusCone.visible = false;
    mppFocusArrow.update(null, null, false);
    mppFocusCone.visible = false;
    dcFocusArrow.update(null, null, false);
    dcFocusCone.visible = false;
    mppExteriorFocusArrow.update(null, null, false);
    mppExteriorFocusCone.visible = false;
    dcExteriorFocusArrow.update(null, null, false);
    dcExteriorFocusCone.visible = false;
    currentJourneyObservationGate = null;
    lastAutopilotArrivalId = null;
    gameShell?.setAutopilot(null);
    exteriorGameplayCenters.clear();
    facilityUpdateAccumulator = 0;
    rewardUpdateAccumulator = 0;
    farmLifeActiveThisFrame = false;
    playerMotion.reset();
    rewardExperience?.detachMap();
    disposeOriginalSceneCrops();
    farmLifeDirector?.dispose();
    farmLifeDirector = null;
    regionalFruitOrchard?.dispose();
    regionalFruitOrchard = null;
    mccProcessDirector?.dispose();
    mccProcessDirector = null;
    mccDispatchDirector?.dispose();
    mccDispatchDirector = null;
    gppOutboundDispatchDirector?.dispose();
    gppOutboundDispatchDirector = null;
    gppTestingVideoSystem?.dispose();
    gppTestingVideoSystem = null;
    gppInteriorWorkflowDirector?.dispose();
    gppInteriorWorkflowDirector = null;
    mppExteriorWorkflowDirector?.dispose();
    mppExteriorWorkflowDirector = null;
    mppInteriorWorkflowDirector?.dispose();
    mppInteriorWorkflowDirector = null;
    mppDispatchDirector?.dispose();
    mppDispatchDirector = null;
    dcExteriorWorkflowDirector?.dispose();
    dcExteriorWorkflowDirector = null;
    dcInteriorWorkflowDirector?.dispose();
    dcInteriorWorkflowDirector = null;
    sceneEditor?.detachScene();
    resetMountainRiverRuntime();
    groundDirectionSignSystem?.dispose();
    groundDirectionSignSystem = null;
    billboardSystem?.dispose();
    billboardSystem = null;
    markBillboardDebugUnavailable();
    facilitySystem?.dispose();
    facilitySystem = null;
    clearCowHealthIndicators();
    worldStatusIndicators.clear();
    if (!currentBgScene) return;
    scene.remove(currentBgScene);
    activeAnimals.length = 0; // stop animating old animals
    pendingCows.length = 0; // cancel any loading cows for old scene
    pendingChickens.length = 0;

    if (activeTornado) {
        activeTornado.destroy();
        activeTornado = null;
    }

    // Let JS garbage collect the VFX since they are attached to currentBgScene
    vfxFireflies = null;
    vfxDandelions = null;
    vfxBirds = null;
    vfxRainbow = null;
}

function sceneLoadingName(filename) {
    if (filename === SCENES.OPTIMIZED_MAIN_MAP) return 'the Milk Process';
    if (filename === SCENES.ORIGINAL_MAIN_MAP) return 'the archived main map';
    if (filename === SCENES.GCC_MAIN_MAP) return 'the Ghee Process';
    return 'the selected map';
}

function showSceneLoadFailure(error) {
    console.error('[scene] failed to load environment', error);
    gameShell?.hideLoading();
    // A failed load must not leave the player staring at the boot splash
    // forever with no visible error — reveal whatever's underneath so the
    // toast/title screen below is actually seen.
    gameShell?.dismissBootSplash();
    if (gameShell?.started) gameShell.showTitle({ canContinue: true });
    gameShell?.setStartEnabled(false);
    gameShell?.showToast({
        title: 'This World could not be loaded',
        message: 'Your journey progress is safe. Reload the game to return to the latest checkpoint.',
        tone: 'error',
        duration: 0,
        actionLabel: 'Reload game',
        onAction: () => window.location.reload(),
    });
    syncGameplayInputAvailability();
}

// A couple of rendered frames plus a short grace window for any stray async
// work (texture uploads, the terrain's EXR normal map, adaptive stylization)
// that isn't tracked by a promise we can await directly. This is the only
// "world ready" signal available for a scene with no facility-LOD system of
// its own (the GCC/Ghee map bakes everything into one core GLTF, so once
// that resolves there is nothing more precise left to wait on).
const MAP_SETTLE_GRACE_MS = 350;

function waitTwoAnimationFrames() {
    return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// Forces every main-map facility within reach of the player's current spot
// to load whichever LOD tier FacilitySite's own distance rule says it should
// already be showing — the same core/LOD2 tier for anything inside
// loadRadius, plus LOD0 for anything close enough to need it (e.g. MCC at
// spawn) — and waits for that tier instead of letting the player see it pop
// in over the next few seconds of normal proximity-driven streaming. Only
// applies to the dairy map; the GCC/Ghee map has no facilitySystem at all.
async function ensureNearbyFacilitiesReady(playerPosition) {
    if (!facilitySystem) return;
    const facilityWorldPosition = new THREE.Vector3();
    const readyPromises = [];
    for (const site of facilitySystem.sites) {
        site.group.getWorldPosition(facilityWorldPosition);
        const distance = facilityWorldPosition.distanceTo(playerPosition);
        if (distance > site.config.loadRadius) continue;
        site.begin();
        readyPromises.push(site.ensureLevel(2));
        if (site.minimumLOD === 0 && distance <= site.config.lod0LoadDistance) {
            readyPromises.push(site.ensureLevel(0));
        }
    }
    await Promise.all(readyPromises);
}

// Gates the visual reveal of a freshly loaded scene — the loading card on
// every load, and on the very first load the boot splash pair from
// index.html — behind the surroundings actually being ready, instead of the
// instant the core GLTF itself resolves. `requestedLoad` is re-checked after
// every await so a superseded load (the player switched maps again before
// this one finished settling) never reveals a scene that's no longer current.
async function revealSceneWhenSurroundingsReady(requestedLoad, filename, returningOutside) {
    await ensureNearbyFacilitiesReady(playerMesh.position);
    if (requestedLoad !== sceneLoadToken) return;
    await waitTwoAnimationFrames();
    await wait(MAP_SETTLE_GRACE_MS);
    if (requestedLoad !== sceneLoadToken) return;
    gameShell?.hideLoading();
    gameShell?.dismissBootSplash();
    // The loading card (and, on first boot, the splash pair) paint over the
    // toast region — see .game-shell__toast-region's DOM position relative to
    // .game-shell__loading in game-shell.js. A toast fired any earlier is
    // rendered but invisible, hidden behind that overlay. Only queue the
    // earphone hint once both are confirmed gone.
    maybeShowEarphoneHint(filename, returningOutside);
}

const EARPHONE_HINT_MAP_LABELS = {
    [SCENES.ORIGINAL_MAIN_MAP]: 'mainMap',
    [SCENES.OPTIMIZED_MAIN_MAP]: 'mainMap',
    [SCENES.GCC_MAIN_MAP]: 'gheeMap',
};

// Shown every time a map (main map, ghee map) loads — including the initial
// site load and every later map switch — but never on a return from an
// interior. Called from revealSceneWhenSurroundingsReady() only after the
// loading card/boot splash are confirmed gone, so it fires the instant the
// world becomes visible. Uses its own dedicated popup
// (src/ui/earphone-hint.js), not gameShell's shared toast slot — it needs to
// render above the objective card and any reward popup, which a single
// shared toast can't guarantee.
function maybeShowEarphoneHint(filename, returningOutside) {
    if (returningOutside) {
        console.info('[earphone-hint] skipped — returning from an interior, not a fresh map load');
        return;
    }
    const mapLabel = EARPHONE_HINT_MAP_LABELS[filename];
    if (!mapLabel) {
        console.info('[earphone-hint] skipped — scene is not a main/ghee map', filename);
        return;
    }
    console.info(`[earphone-hint] map loaded (${mapLabel}) — requesting popup`);
    showEarphoneHint();
}

function loadScene(filename) {
    if (!Object.values(SCENES).includes(filename)) {
        console.warn('[scene] Unknown scene; loading the default map.', filename);
        filename = DEFAULT_SCENE;
    }
    const requestedLoad = ++sceneLoadToken;
    const returningOutside = interiorTransition?.state === 'exiting';
    envSettings.sceneFile = filename;
    exteriorSceneFile = filename;
    rewardExperience?.setActiveMap(
        isFarmMainScene(filename) ? SCENES.ORIGINAL_MAIN_MAP : filename,
    );
    mapSwitcher?.setActiveScene(filename);
    gameShell?.showLoading({
        title: returningOutside ? 'Returning outdoors' : 'Preparing your journey',
        message: `Loading ${sceneLoadingName(filename)}…`,
    });
    gameShell?.setStartEnabled(false);
    disposeCurrentEnvironment();

    loader.load(filename, (gltf) => {
            if (requestedLoad !== sceneLoadToken) return;
            currentBgScene = gltf.scene;
            cacheExteriorGameplayCenters(currentBgScene);

            // Fix texture filtering on the floor (and other meshes) so they don't blur at grazing angles
            const maxAnisotropy = Math.min(
                renderer.capabilities.getMaxAnisotropy(),
                activeGraphicsProfile.maxAnisotropy,
            );
            currentBgScene.traverse((child) => {
                // GLB-authored instances are static world geometry. Keep them
                // solid for player and camera collision; runtime crop/VFX
                // InstancedMeshes are added later and intentionally stay out of
                // the world collider.
                if (child.isInstancedMesh) {
                    child.userData.includeWorldCollision = true;
                }
                if (child.isMesh && child.material) {
                    const materials = Array.isArray(child.material) ? child.material : [child.material];
                    materials.forEach(mat => {
                        if (mat.map) {
                            mat.map.anisotropy = maxAnisotropy;
                            mat.map.needsUpdate = true; // Crucial for updating texture parameters
                        }
                        // Fix for GLTF models exporting with metallic materials rendering black without an env map
                        if (mat.isMeshStandardMaterial || mat.isMeshPhysicalMaterial) {
                            mat.metalness = 0.0;
                        }
                    });
                }
            });

            // Support both the standalone waterfall scene and a Mountain River
            // hierarchy embedded in any combined GLB. The exact parent name is
            // the scene-authoring contract used by the Blender export.
            let mountainRiverRoot = currentBgScene.getObjectByName('MountainRiver_Runtime');
            // A re-export/merge of a combined map can flatten the hierarchy,
            // reparenting the RT_* water meshes onto the scene root and leaving
            // MountainRiver_Runtime as an empty node. Detect that and fall back to
            // the whole scene so the runtime water materials still bind by mesh
            // name; otherwise the falls/pool keep their white RTM_ placeholders.
            if (
                mountainRiverRoot &&
                !mountainRiverRoot.getObjectByName('RT_Fall_Main_A') &&
                currentBgScene.getObjectByName('RT_Fall_Main_A')
            ) {
                mountainRiverRoot = currentBgScene;
            }
            if (mountainRiverRoot) {
                mountainRiverRuntime = prepareMountainRiverScene(mountainRiverRoot);
                mountainRiverInteraction = new WaterInteraction(mountainRiverRoot, mountainRiverRuntime.volumes);
            }

            // Zone ambience only applies to the main map — clear both anchors
            // on every scene load, then re-arm whichever apply to this one.
            ambientAudio.setZoneAnchor('waterfall', null);
            ambientAudio.setZoneAnchor('farm', null);
            const waterfallMesh = mountainRiverRoot?.getObjectByName('RT_Fall_Main_A');
            if (waterfallMesh) {
                ambientAudio.setZoneAnchor('waterfall', waterfallMesh.getWorldPosition(new THREE.Vector3()));
            }
            if (isFarmMainScene(filename)) {
                // Matches the existing 'farm-signpost' reward-avoidance landmark
                // below (DEFAULT_GHEE_EXTERIOR_REWARD_ZONES's main-map sibling) —
                // the same authored farm-area reference point used elsewhere.
                ambientAudio.setZoneAnchor('farm', new THREE.Vector3(309, 1, -163));
            }

            scene.add(currentBgScene);
            // The map's own geometry is placed exactly once. Freezing it here —
            // before farm life, crops, facilities, billboards and animals parent
            // themselves into the same root — keeps those later additions on the
            // normal automatic-update path while the thousands of static map
            // nodes stop recomposing their matrices every frame.
            freezeStaticTransforms(currentBgScene);
            if (isFarmMainScene(filename)) installColdStorageExitThreshold(currentBgScene);
            clearFacilityExteriorInteractions();
            if (isFarmMainScene(filename)) {
                farmLifeDirector = new FarmLifeDirector({
                    root: currentBgScene,
                    createFarmer: (colors, role) => new RiggedCharacter({
                        name: role === 'caretaker' ? 'GrassFarmCaretakerRig' : 'MainFarmFarmerRig',
                        profile: role === 'caretaker' ? 'caretaker' : 'farmer',
                        palette: colors,
                        // Farm-life steering is authored around a -X-facing
                        // character root; rotate only the visual skeleton.
                        visualYaw: -Math.PI / 2,
                    }),
                    sampleGround: (x, z, fallbackY) => groundYUnder(currentBgScene, x, z, fallbackY),
                    transitionAnimal: transitionAnimalActions,
                    onConversationComplete: (detail) => rewardExperience?.markFarmConversation(detail),
                    capturesInput: () => Boolean(
                        capturesExternalOverlayInput() || rewardExperience?.capturesInput()
                    ),
                });
                spawnOriginalSceneWater(currentBgScene);
                spawnOriginalSceneCrops(currentBgScene);
                regionalFruitOrchard = new RegionalFruitOrchard({
                    root: currentBgScene,
                    sampleGround: (x, z, fallbackY) => groundYUnder(currentBgScene, x, z, fallbackY),
                    maxAnisotropy: Math.min(
                        renderer.capabilities.getMaxAnisotropy(),
                        activeGraphicsProfile.maxAnisotropy,
                    ),
                });
                adaptiveStylization.refresh(regionalFruitOrchard.group);

                // Initialize the dynamic river system on the main scene so it doesn't get baked into the collision Octree!
                // You can change the shape of the river by modifying these points:
                const riverPoints = [
                    new THREE.Vector3(-325, 0, 28.6),
                    new THREE.Vector3(-263, 0, 70),
                    new THREE.Vector3(-196, 0, 61),
                    new THREE.Vector3(-184.7, 0, 119),
                    new THREE.Vector3(-280, 0, 157.9),
                ];
                // activeRiver = setupRiverScene(scene, riverPoints);

                // Add Sunflower field (coordinates derived from the original scene's Cube001)
                if (!sunflowerField) {
                    sunflowerField = new Sunflowers({ count: 40, windStrength: sunflowerSettings.windStrength, windSpeed: sunflowerSettings.windSpeed });
                } else {
                    currentBgScene.remove(sunflowerField.group);
                }
                const sunflowerStartX = sunflowerSettings.posX - (8 * sunflowerSettings.spacing) / 2;
                const sunflowerStartZ = sunflowerSettings.posZ - (5 * sunflowerSettings.spacing) / 2;
                sunflowerField.scatter(sunflowerStartX, sunflowerStartZ, { rows: 5, cols: 8, spacing: sunflowerSettings.spacing, jitter: sunflowerSettings.jitter, offsetY: sunflowerSettings.offsetY });
                currentBgScene.add(sunflowerField.group);

                // Add Pumpkin field (Coordinates derived from original scene's Cube003)
                if (!pumpkinField) {
                    pumpkinField = new Pumpkins({ count: 40 });
                } else {
                    currentBgScene.remove(pumpkinField.group);
                }
                const pumpkinStartX = pumpkinSettings.posX - (8 * pumpkinSettings.spacing) / 2;
                const pumpkinStartZ = pumpkinSettings.posZ - (5 * pumpkinSettings.spacing) / 2;
                pumpkinField.scatter(pumpkinStartX, pumpkinStartZ, { rows: 5, cols: 8, spacing: pumpkinSettings.spacing, jitter: pumpkinSettings.jitter, offsetY: pumpkinSettings.offsetY });
                currentBgScene.add(pumpkinField.group);

                // Add Windmills based on GUI coordinates
                const placeWindmills = () => {
                    // clear existing windmills if we are re-placing
                    while (windmillSystem.instances.length > 0) {
                        windmillSystem.remove(windmillSystem.instances[0]);
                    }
                    windmillSystem.place({
                        position: [windmillSettings.posX, windmillSettings.offsetY, windmillSettings.posZ],
                        rotationY: Math.PI / 4,
                        scale: windmillSettings.scale
                    });
                    adaptiveStylization.refresh(scene);
                };

                if (!windmillSystem) {
                    windmillSystem = new Windmills(scene);
                    windmillSystem.load(ASSETS.models.props.windmill).then(() => {
                        if (currentBgScene) placeWindmills();
                    });
                } else {
                    for (const inst of [...windmillSystem.instances]) windmillSystem.remove(inst);
                    placeWindmills();
                }

                // The 4 hens, bounded within the cylindrical pen (centre
                // 214.686, -294.042). The Y passed here is only a fallback:
                // spawnChicken samples the ground under each bird, which is what
                // stops them hovering. The old call sites carried Y=1.6,
                // RotX=-1.545, RotZ=-0.358 and Scale=0.3 purely to compensate
                // for the previous asset being Z-up, 100x oversized and pivoted
                // 118 units below its own feet; the refined hen is authored in
                // metres with minY=0, so all of that is gone.
                spawnChicken(currentBgScene, new THREE.Vector3(216.686, 0, -292.042), 1.427);
                spawnChicken(currentBgScene, new THREE.Vector3(212.686, 0, -292.042), -0.665);
                spawnChicken(currentBgScene, new THREE.Vector3(216.686, 0, -296.042), 1.105);
                spawnChicken(currentBgScene, new THREE.Vector3(212.686, 0, -296.042), -0.035);

                farmLifeDirector.setHabitat('henPen', {
                    type: 'circle',
                    x: 214.686,
                    z: -294.042,
                    radius: 4.6,
                });
                farmLifeDirector.setHabitat('mainFarmWorkerZone', {
                    type: 'circle',
                    x: 207.8,
                    z: -294.042,
                    radius: 2.8,
                });
                farmLifeDirector.addFarmer({
                    role: 'farm',
                    position: new THREE.Vector3(
                        207.8,
                        groundYUnder(currentBgScene, 207.8, -294.042, 0),
                        -294.042,
                    ),
                    habitatId: 'mainFarmWorkerZone',
                    colors: { shirt: 0xd79a2b, overall: 0x315f55, cap: 0xb44b32 },
                    speed: 0.9,
                });

                // --- Initialize VFX ---
                vfxFireflies = new Fireflies(currentBgScene, 150, 400); // We allocate 150 but control active ones via uCount
                vfxFireflies.mesh.material.uniforms.uCount.value = vfxSettings.fireflyCount;
                vfxFireflies.mesh.material.uniforms.uIntensity.value = vfxSettings.fireflyIntensity;
                
                vfxDandelions = new Dandelions(currentBgScene, 32, 400);
                vfxBirds = new BirdFlock(currentBgScene, 15);
                vfxRainbow = new Rainbow(currentBgScene);
                applyGraphicsQualityToEffects();
            }

            {
                const signDefinitions = filename === SCENES.GCC_MAIN_MAP
                    ? GROUND_DIRECTION_SIGNS.gcc
                    : isFarmMainScene(filename)
                        ? GROUND_DIRECTION_SIGNS.farm
                        : null;
                if (signDefinitions) {
                    groundDirectionSignSystem = new GroundDirectionSignSystem({
                        root: currentBgScene,
                        definitions: signDefinitions,
                        sampleGround: (x, z, fallbackY) => groundYUnder(currentBgScene, x, z, fallbackY),
                    });
                }
            }

                if (usesTerrainGroundTexture(filename)) {
                    const terrainRoot = currentBgScene;
                    const texLoader = new THREE.TextureLoader();
                    const diffMap = texLoader.load(ASSETS.textures.terrain.diffuse);
                    const roughMap = texLoader.load(ASSETS.textures.terrain.roughness);
                    const dispMap = texLoader.load(ASSETS.textures.terrain.displacement);

                    const texs = [diffMap, roughMap, dispMap];
                    texs.forEach(tex => {
                        tex.wrapS = THREE.RepeatWrapping;
                        tex.wrapT = THREE.RepeatWrapping;
                        tex.repeat.set(50, 50); // Scale the texture so it's not pixelated across a huge map
                        tex.anisotropy = Math.min(
                            renderer.capabilities.getMaxAnisotropy(),
                            activeGraphicsProfile.maxAnisotropy,
                        );
                    });
                    diffMap.colorSpace = THREE.SRGBColorSpace;

                    const applyPBR = (normalMap) => {
                        const createNewMat = (oldMat) => {
                            if (!oldMat) return null;
                            const newMat = new THREE.MeshStandardMaterial({
                                map: diffMap,
                                roughnessMap: roughMap,
                                normalMap: normalMap || null,
                                roughness: 1.0,
                                color: 0xffffff,
                            });
                            // Crucial: Copy over properties so it doesn't disappear if it was double-sided or transparent!
                            if (oldMat.side !== undefined) newMat.side = oldMat.side;
                            if (oldMat.transparent !== undefined) newMat.transparent = oldMat.transparent;
                            if (oldMat.opacity !== undefined) newMat.opacity = oldMat.opacity;
                            if (oldMat.alphaTest !== undefined) newMat.alphaTest = oldMat.alphaTest;

                            return newMat;
                        };

                        if (currentBgScene !== terrainRoot) return;
                        terrainRoot.traverse((child) => {
                            if (child.isMesh) {
                                const name = child.name.toLowerCase();
                                const matName = child.material && child.material.name ? child.material.name.toLowerCase() : '';

                                // The user's invisible plane (Plane.001) is blocking movement/causing weird collision
                                if (matName.includes('plane.001') || name === 'plane.001' || name === 'plane01' || name.includes('groundplane_plane_0')) {
                                    child.userData.ignoreCollision = true;
                                    child.visible = false;
                                }

                                // Exclude specific hand-painted patches AND GrassALPHA materials from getting PBR mud
                                const isExcluded =
                                    name.includes('ground.001') ||
                                    name.includes('plane.001') ||
                                    name.includes('ground01') ||
                                    name.includes('plane01') ||
                                    matName.includes('ground.001') ||
                                    matName.includes('plane.001') ||
                                    matName.includes('ground01') ||
                                    matName.includes('plane01') ||
                                    matName.includes('alpha'); // EXCLUDE GrassALPHA!

                                // Broaden the filter to catch the green hills (often named Plane or Grass) 
                                // while avoiding roofs, water, tall grass sprigs, and the excluded patches
                                const isGroundMesh = !isExcluded && (
                                    name.includes('ground') ||
                                    name.includes('dirt') ||
                                    (name.includes('plane') && !name.includes('water')) ||
                                    (name.includes('grass') && !name.includes('roof') && !name.includes('tall')) ||
                                    matName.includes('ground') ||
                                    matName.includes('dirt') ||
                                    matName.includes('grass')
                                );

                                // Legacy bitmap-road IDs must match the complete
                                // static object name. Generic Blender materials
                                // are reused by unrelated farm plots, suffix
                                // matches catch Plane.008_GrassALPHA_0, and name
                                // tokens such as "road" would replace the
                                // SceneEditor_Road_* procedural ShaderMaterials.
                                const isAuthoredRoadMesh =
                                    name === 'plane.008'
                                    || name === 'plane.014';

                                if (isAuthoredRoadMesh) {
                                    // This is the road mesh, apply the road texture
                                    if (!window.roadTexture) {
                                        window.roadTexture = texLoader.load(ASSETS.textures.road);
                                        window.roadTexture.wrapS = THREE.RepeatWrapping;
                                        window.roadTexture.wrapT = THREE.RepeatWrapping;
                                        // Removed the custom scale/offset here because it shifted the yellow lines
                                        // completely off the road on certain segments of the map!
                                        window.roadTexture.colorSpace = THREE.SRGBColorSpace;
                                    }

                                    const applyRoadMat = (oldMat) => {
                                        if (!oldMat) return null;
                                        const newMat = new THREE.MeshStandardMaterial({
                                            map: window.roadTexture,
                                            roughness: 0.8,
                                            color: 0xffffff,
                                        });
                                        if (oldMat.side !== undefined) newMat.side = oldMat.side;
                                        if (oldMat.transparent !== undefined) newMat.transparent = oldMat.transparent;
                                        if (oldMat.opacity !== undefined) newMat.opacity = oldMat.opacity;
                                        return newMat;
                                    };

                                    if (Array.isArray(child.material)) {
                                        child.material = child.material.map(m => applyRoadMat(m) || m);
                                    } else {
                                        child.material = applyRoadMat(child.material) || child.material;
                                    }
                                } else if (isGroundMesh) {
                                    if (Array.isArray(child.material)) {
                                        child.material = child.material.map(m => {
                                            const mName = m.name ? m.name.toLowerCase() : '';
                                            if (mName.includes('alpha') || mName.includes('ground.001') || mName.includes('plane.001')) return m;
                                            return createNewMat(m) || m;
                                        });
                                    } else {
                                        child.material = createNewMat(child.material) || child.material;
                                    }
                                }
                            }
                        });
                        adaptiveStylization.refresh(terrainRoot);
                    };

                    const exrLoader = new EXRLoader();
                    exrLoader.load(ASSETS.textures.terrain.normal, (norMap) => {
                        norMap.wrapS = THREE.RepeatWrapping;
                        norMap.wrapT = THREE.RepeatWrapping;
                        norMap.repeat.set(50, 50);
                        applyPBR(norMap);
                    }, undefined, (err) => {
                        console.warn('Failed to load EXR normal map', err);
                        applyPBR(null);
                    });
                }

            if (isFarmMainScene(filename)) {
                const facilityRoot = currentBgScene;
                facilitySystem = new MainMapFacilitySystem({
                    root: facilityRoot,
                    camera,
                    player: playerMesh,
                    loader,
                    facilities: MAIN_MAP_FACILITIES,
                    maxAnisotropy: Math.min(
                        renderer.capabilities.getMaxAnisotropy(),
                        activeGraphicsProfile.maxAnisotropy,
                    ),
                    minimumLOD: Math.max(
                        selectFacilityMinimumLOD(),
                        activeGraphicsProfile.facilityMinimumLOD,
                    ),
                    onCollidersChanged: () => {
                        if (currentBgScene !== facilityRoot) return;
                        // The vehicle barriers are removed from both rendering
                        // and collision. Pedestrian gateways remain untouched;
                        // building entry is registered at each actual door.
                        prepareFacilityExteriorInteractions(facilityRoot);
                        adaptiveStylization.refresh(facilityRoot);
                        worldCollider = buildWorldCollider(facilityRoot, {
                            exclusionCorridors: sceneEditor?.getCollisionExclusions() ?? [],
                        });
                        playerWorldCollider = appendPlayerBoundaryWalls(facilityRoot, worldCollider);
                    },
                });
                mppExteriorWorkflowDirector = new MPPExteriorWorkflowDirector({
                    root: facilityRoot,
                    getMccDispatchState: () => mccDispatchDirector?.getDebugState() ?? null,
                    getMccDispatchVehicle: () => mccDispatchDirector?.getVehicle() ?? null,
                    getAuthoredVehicleRoot: () => facilitySystem?.getVehicleRoot('MPP') ?? null,
                    onSampleCollected: () => {
                        mppSampleReady = true;
                        dairyJourneyDirector.setPhase(JOURNEY.MPP_ENTRY_READY, { completeChapter: 'tanker' });
                    },
                });
                syncExteriorJourneyDirectors();
            }

            if (filename === SCENES.GCC_MAIN_MAP) {
                prepareEmbeddedFacilityInteractions(currentBgScene);
                applyGppExteriorSignOverrides(currentBgScene);
                syncExteriorJourneyDirectors();
            }

            if (isFarmMainScene(filename) || filename === SCENES.GCC_MAIN_MAP) {
                const definitions = filename === SCENES.GCC_MAIN_MAP
                    ? GHEE_BILLBOARD_DEFINITIONS
                    : BILLBOARD_DEFINITIONS;
                billboardSystem = new AdvertisingBillboardSystem({
                    root: currentBgScene,
                    renderer,
                    definitions,
                    getOcclusionRoots: () => [
                        currentBgScene,
                    ].filter(Boolean),
                    // Same environment root the occlusion meshes came from, but
                    // indexed: overlay occlusion probes the uniform grid instead
                    // of brute-forcing every mesh in the map.
                    getOcclusionCollider: () => worldCollider,
                    getForegroundActors: () => [
                        playerMesh,
                        workerMesh,
                        mountainRiverCharacterMesh,
                        buddyRoot,
                    ].filter((actor) => actor?.visible),
                    initialState: billboardDebugSettings,
                    maxAnisotropy: Math.min(
                        renderer.capabilities.getMaxAnisotropy(),
                        activeGraphicsProfile.maxAnisotropy,
                    ),
                    textureSizeCap: activeGraphicsProfile.billboardTextureSize,
                    videoPolicy: getBillboardPlaybackPolicy(),
                    onGeometryChange: () => rebuildActiveWorldCollider(),
                    onChange: syncBillboardDebugState,
                });
                refreshBillboardTransformSettings();
                // A single mediaUrl restores automatically via initialState
                // above; a configured playlist needs an explicit kick-off,
                // same as the debug panel's own Playlist field does.
                for (const [id, defaults] of Object.entries(BILLBOARD_CONTENT_DEFAULTS)) {
                    if (defaults.playlistUrls?.length > 1 && billboardSystem.getState(id)) {
                        void setDebugBillboardPlaylist(id);
                    }
                }
            }

            // Rebuild the world collider for the newly loaded GLTF scene. Water visuals and triggers are excluded.
            worldCollider = buildWorldCollider(currentBgScene);
            playerWorldCollider = appendPlayerBoundaryWalls(currentBgScene, worldCollider);
            controller.reset();
            if (isFarmMainScene(filename) || filename === SCENES.GCC_MAIN_MAP) {
                const rewardRoot = currentBgScene;
                const rewardGroundMeshes = [];
                rewardRoot.traverse((object) => {
                    if (object.isMesh && object.visible && !object.userData.ignoreCollision) {
                        rewardGroundMeshes.push(object);
                    }
                });
                const gheeRewards = filename === SCENES.GCC_MAIN_MAP;
                rewardExperience?.attachMap({
                    root: rewardRoot,
                    // Milk geometry variants share one pair; the Ghee route
                    // uses its own reward type and its own seeded zones.
                    mapId: gheeRewards ? SCENES.GCC_MAIN_MAP : SCENES.ORIGINAL_MAIN_MAP,
                    hiddenRewardType: gheeRewards ? REWARD_TYPES.GHEE_HIDDEN : REWARD_TYPES.HIDDEN,
                    placementZones: gheeRewards ? DEFAULT_GHEE_EXTERIOR_REWARD_ZONES : null,
                    placementVersion: gheeRewards ? GHEE_EXTERIOR_REWARD_ZONE_VERSION : undefined,
                    sampleGround: (x, z, fallbackY) => hiddenRewardGroundY(
                        rewardRoot,
                        rewardGroundMeshes,
                        x,
                        z,
                        fallbackY,
                    ),
                    validateCandidate: (position, { groundY }) => {
                        hiddenRewardClearancePoint.set(position.x, groundY, position.z);
                        rewardRoot.localToWorld(hiddenRewardClearancePoint);
                        return capsuleHasClearance(
                            worldCollider,
                            hiddenRewardClearancePoint.x,
                            hiddenRewardClearancePoint.y,
                            hiddenRewardClearancePoint.z,
                            { radius: 0.55, height: 1.9 },
                        );
                    },
                    avoidanceZones: gheeRewards
                        ? [
                            { id: 'ghee-spawn', x: 46.1, z: -91.1, radius: 10 },
                            { id: 'ghee-mcc-entry', x: 16.47, z: -120.47, radius: 8 },
                            { id: 'ghee-gpp-entry', x: -90.58, z: -41.17, radius: 8 },
                        ]
                        : [
                            { id: 'default-spawn', x: 0, z: 0, radius: 14 },
                            { id: 'city-destination', x: -105, z: -237, radius: 10 },
                            { id: 'central-signpost', x: -26, z: -18, radius: 5 },
                            { id: 'industrial-signpost', x: -231, z: -106, radius: 5 },
                            { id: 'farm-signpost', x: 309, z: -163, radius: 5 },
                        ],
                });
            }
            const configuredSpawn = SCENE_SPAWNS[filename];
            if (configuredSpawn && !onSceneReadyOnce) {
                const coordinates = Array.isArray(configuredSpawn)
                    ? configuredSpawn
                    : configuredSpawn.position;
                const [x, authoredY, z] = coordinates;
                const lookAt = !Array.isArray(configuredSpawn)
                    ? configuredSpawn.lookAtPosition?.length >= 3
                        ? configuredSpawn.lookAtPosition
                        : configuredSpawn.lookAt?.length >= 3
                            ? configuredSpawn.lookAt
                            : configuredSpawn.lookAtAnchor
                                ? currentBgScene.getObjectByName(configuredSpawn.lookAtAnchor)
                                    ?.getWorldPosition(new THREE.Vector3()) ?? null
                                : null
                    : null;
                placePlayerAtWorldPosition(
                    new THREE.Vector3(x, authoredY, z),
                    null,
                    lookAt,
                );
            }
            if (controller.recoverToSurface(playerCollider, worldCollider, { onlyIfBelow: true })) {
                playerMesh.position.copy(playerCollider.position);
            }
            adaptiveStylization.refresh(currentBgScene);
            attachSceneEditor(filename, currentBgScene);
            if (onSceneReadyOnce) {
                const ready = onSceneReadyOnce;
                onSceneReadyOnce = null;
                onSceneLoadErrorOnce = null;
                ready(currentBgScene);
            }
            lastGraphicsRenderTime = -Infinity;
            syncJourneyObjective();
            gameShell?.setStartEnabled(true);
            gameShell?.spawnDirectly();
            syncGameplayInputAvailability();
            // Game state/input is already live above — only the visual
            // reveal (the loading card, and on first boot the ImaX/"farm to
            // home" splash pair) waits here, so the player is never shown a
            // world that's still visibly streaming in around them. The
            // earphone hint is queued from inside this once that reveal is
            // confirmed, not before — see revealSceneWhenSurroundingsReady().
            void revealSceneWhenSurroundingsReady(requestedLoad, filename, returningOutside);
        }, (progressEvent) => {
            if (requestedLoad !== sceneLoadToken) return;
            const total = Number(progressEvent.total);
            const loaded = Number(progressEvent.loaded);
            gameShell?.updateLoading(
                total > 0 && Number.isFinite(loaded) ? loaded / total : null,
            );
        }, (error) => {
            if (requestedLoad !== sceneLoadToken) return;
            currentBgScene = null;
            worldCollider = null;
            playerWorldCollider = null;
            const rejectTransition = onSceneLoadErrorOnce;
            onSceneReadyOnce = null;
            onSceneLoadErrorOnce = null;
            if (rejectTransition) rejectTransition(error);
            else showSceneLoadFailure(error);
        });
}

sceneEditor = new SceneEditor({
    viewport: editorViewport,
    domElement: renderer.domElement,
    transformControl: editorTransformControl,
    onGeometryChanged: (root) => {
        if (root === currentBgScene) {
            worldCollider = buildWorldCollider(root, { exclusionCorridors: sceneEditor?.getCollisionExclusions() ?? [] });
            playerWorldCollider = appendPlayerBoundaryWalls(root, worldCollider);
        }
    },
    onRequestReload: () => {
        const sceneId = sceneEditor?.sceneId ?? envSettings.sceneFile;
        envSettings.sceneFile = sceneId;
        loadScene(sceneId);
    },
    onCaptureChange: (capturing) => {
        if (capturing) clearGameplayInput();
        syncGameplayInputAvailability();
    },
    onModeChange: setNPCNavigationMode,
});
sceneEditor.setDebugEnabled(isDebugMode);
function getNPCNavigationDirectors() {
    return [mccProcessDirector, mppExteriorWorkflowDirector, mppInteriorWorkflowDirector,
        gppInteriorWorkflowDirector, dcExteriorWorkflowDirector, dcInteriorWorkflowDirector];
}

function setNPCNavigationMode(mode) {
    const enabled = isDebugMode && mode === 'NPC Navigation';
    setNavigationAuthoringEnabled(enabled, getNPCNavigationDirectors());
    if (enabled && !npcNavigationEditor) {
        npcNavigationEditor = new NPCNavigationEditor({
            scene, camera, domElement: renderer.domElement,
            getDirectors: getNPCNavigationDirectors,
            onDragging: (dragging) => {
                editorViewport.setTransformDragging(dragging);
                controls.enabled = !dragging && !capturesGameplayInput();
            },
            onFocus: (marker) => {
                const target = marker.getWorldPosition(new THREE.Vector3());
                editorViewport.controls.target.copy(target);
                editorViewport.camera.position.copy(target).add(new THREE.Vector3(4, 6, 6));
                editorViewport.camera.lookAt(target);
            },
        });
        if (npcNavigationGuiFolder) npcNavigationEditor.installGui(npcNavigationGuiFolder);
        window.__farmNPCNavigationEditor = npcNavigationEditor;
    }
    npcNavigationEditor?.setDebugEnabled(enabled);
    syncGameplayInputAvailability();
}
window.__farmNPCNavigationEditor = npcNavigationEditor;
window.__farmEditorViewport = editorViewport;

// --- facility interiors -------------------------------------------------
// A separate environment, never a child of the exterior facility root and never
// streamed by proximity. Entry and exit both swap the whole environment, which
// is the brief's preferred path on constrained Android devices and makes "the
// main map is not visible behind the interior" true by construction.
const OUTDOOR_CAMERA = Object.freeze({
    distance: cameraSettings.distance,
    minDistance: cameraSettings.minDistance,
    collisionMargin: cameraSettings.collisionMargin,
});

applyPlayerFacingSettings(gameShell.getSettings());

// Deliberately its own warm amber/orange palette — every other on-screen
// element (objective card, autopilot pill, toasts, HUD) shares the same
// teal/cyan-on-dark scheme, which made this prompt easy to miss against them.
// A pulsing glow (own @keyframes below, since inline styles can't define one)
// adds motion so it reads as "come tap this" rather than blending into the HUD.
const facilityDoorPromptStyle = document.createElement('style');
facilityDoorPromptStyle.id = 'facility-door-prompt-style';
facilityDoorPromptStyle.textContent = `
@keyframes facility-door-prompt-pulse {
    0%, 100% { box-shadow: 0 8px 26px rgba(0,0,0,.4), 0 0 0 2px rgba(255,178,84,.45), 0 0 22px rgba(255,150,40,.55); }
    50% { box-shadow: 0 8px 26px rgba(0,0,0,.4), 0 0 0 6px rgba(255,178,84,.22), 0 0 34px rgba(255,150,40,.85); }
}
@media (prefers-reduced-motion: reduce) {
    #facility-door-prompt { animation: none !important; }
}
`;
document.head.appendChild(facilityDoorPromptStyle);

const facilityDoorPrompt = document.createElement('button');
facilityDoorPrompt.id = 'facility-door-prompt';
facilityDoorPrompt.type = 'button';
facilityDoorPrompt.hidden = true;
facilityDoorPrompt.setAttribute('aria-live', 'polite');
facilityDoorPrompt.style.cssText = [
    'position:fixed', 'left:50%',
    IS_TOUCH ? 'top:50%' : 'bottom:calc(env(safe-area-inset-bottom, 0px) + 24px)',
    'transform:translate(-50%,-50%)',
    'z-index:124', 'display:none', 'align-items:center', 'justify-content:center',
    'gap:11px', 'min-height:52px', 'max-width:calc(100vw - 32px)', 'padding:10px 20px 10px 16px',
    'border:1px solid rgba(255,214,158,.85)',
    'border-radius:999px', 'background:linear-gradient(135deg,#ffb347,#ff7a1a)', 'color:#2b1400',
    'box-shadow:0 8px 26px rgba(0,0,0,.4), 0 0 0 2px rgba(255,178,84,.45), 0 0 22px rgba(255,150,40,.55)',
    'animation:facility-door-prompt-pulse 1.6s ease-in-out infinite',
    'font:800 15px/1.2 Inter,system-ui,sans-serif',
    'letter-spacing:.01em', 'cursor:pointer', 'pointer-events:auto',
].join(';');
const facilityDoorKey = document.createElement('span');
facilityDoorKey.textContent = IS_TOUCH ? 'TAP' : 'E';
facilityDoorKey.style.cssText = [
    `display:${IS_TOUCH ? 'none' : 'grid'}`, 'place-items:center', 'width:28px', 'height:28px',
    'border:1px solid rgba(43,20,0,.35)', 'border-radius:6px',
    'background:#2b1400', 'color:#ffd69e', 'font-weight:900', 'font-size:14px',
].join(';');
const facilityDoorLabel = document.createElement('span');
facilityDoorPrompt.append(facilityDoorKey, facilityDoorLabel);
document.body.appendChild(facilityDoorPrompt);

function setFacilityDoorPrompt(interaction) {
    facilityDoorPrompt.hidden = !interaction;
    facilityDoorPrompt.style.display = interaction ? 'flex' : 'none';
    facilityDoorLabel.textContent = interaction
        ? (IS_TOUCH ? `Click to ${interaction.mode}` : interaction.label)
        : '';
    facilityDoorPrompt.setAttribute(
        'aria-label',
        interaction ? (IS_TOUCH ? `Click to ${interaction.mode}` : `Press E to ${interaction.label}`) : '',
    );
}

function facilityFlowIsComplete(id) {
    if (id === 'mccInterior') {
        return Number(mccProcessDirector?.getDebugState()?.completedFarmerBatches) >= 1;
    }
    if (id === 'mppInterior') {
        const state = mppInteriorWorkflowDirector?.getDebugState() ?? {};
        const target = Math.max(1, Number(state.targetCrates) || 10);
        return Boolean(state.packagingComplete) || Number(state.completedCrates) >= target;
    }
    if (id === 'gppInterior') {
        return Boolean(gppInteriorWorkflowDirector?.getDebugState()?.workflowComplete);
    }
    if (id === 'coldStorageInterior') {
        return Number(dcInteriorWorkflowDirector?.getDebugState()?.completedDeliveryCycles) >= 1;
    }
    return true;
}

function showFacilityRewardExitCue(facilityLabel) {
    gameShell?.showToast({
        title: 'Reward ready — exit to claim',
        message: `${facilityLabel} is complete. Exit the facility to claim your reward and continue the journey.`,
        tone: 'reward',
        icon: '★',
        duration: 9000,
    });
}

interiorTransition = new FacilityInteriorTransition({
    scene,
    loader,
    maxAnisotropy: Math.min(
        renderer.capabilities.getMaxAnisotropy(),
        activeGraphicsProfile.maxAnisotropy,
    ),
    interiors: ASSETS.models.facilities,
    beforeExit: ({ id }) => {
        if (facilityFlowIsComplete(id)) return true;
        return gameShell?.showConfirmation({
            title: 'Leave before completion?',
            message: 'You will lose this facility reward if you leave now. Complete the whole flow to earn it — or exit anyway and return later.',
            confirmLabel: 'Exit anyway',
            cancelLabel: 'Keep watching',
        }) ?? true;
    },
    enterEnvironment: async () => {
        disposeCurrentEnvironment();
        currentBgScene = null;
        worldCollider = null;
    },
    exitEnvironment: (returnState) => new Promise((resolve, reject) => {
        onSceneLoadErrorOnce = reject;
        onSceneReadyOnce = (root) => {
            // The facility system has already been recreated by loadScene and
            // rediscovers the unchanged facility placement anchor on its own.
            //
            // The return position was captured on the way IN, while the exterior
            // core was still loaded. It cannot be looked up here: FacilitySite
            // streams that core asynchronously and it has not landed yet at this
            // point, which previously dropped the player at the map's default
            // spawn instead of outside the facility.
            const saved = returnState?.worldPosition;
            const anchor = saved
                ? new THREE.Vector3(saved.x, saved.y, saved.z)
                : root?.getObjectByName(returnState?.anchorName ?? 'MCC_EXTERIOR_RETURN_MAIN')
                    ?.getWorldPosition(new THREE.Vector3());
            if (anchor) {
                placePlayerAtWorldPosition(anchor, null, returnState?.lookAt);
                rebuildActiveWorldCollider();
                if (controller.recoverToSurface(playerCollider, worldCollider, { onlyIfBelow: true })) {
                    playerMesh.position.copy(playerCollider.position);
                }
            } else {
                console.warn('[interior] no return position available; player left where the map placed them');
            }
            resolve();
        };
        envSettings.sceneFile = exteriorSceneFile;
        loadScene(exteriorSceneFile);
    }),
    placePlayer: (position, { cameraOffset = null, lookAt = null } = {}) => {
        placePlayerAtWorldPosition(position, cameraOffset, lookAt);
        // The interior's COLLIDER_* volumes are the only walkable surface here.
        rebuildActiveWorldCollider();
        controller.reset();
    },
    onInteractionChange: setFacilityDoorPrompt,
    onStateChange: (state) => {
        const facilityLabel = {
            mccInterior: 'Milk Collection Centre',
            mppInterior: 'Milk Processing Plant',
            gppInterior: 'Ghee Processing Plant',
            coldStorageInterior: 'Cold Storage',
        }[interiorTransition?.activeId] ?? 'facility';
        if (state === 'entering') {
            gameShell?.showLoading({
                title: 'Entering facility',
                message: 'Preparing the interior, people, and active process…',
            });
        } else if (state === 'exiting') {
            gameShell?.showLoading({
                title: `Leaving ${facilityLabel}`,
                message: 'Restoring the exterior world and your safe return point…',
            });
        } else if (state === 'interior' || state === 'exterior') {
            gameShell?.hideLoading();
            syncGameplayInputAvailability();
        }
        if (state === 'exiting') {
            const activeId = interiorTransition?.activeId;
            const mccState = activeId === 'mccInterior' ? mccProcessDirector?.getDebugState() ?? {} : null;
            const mppState = activeId === 'mppInterior' ? mppInteriorWorkflowDirector?.getDebugState() ?? {} : null;
            const gppState = activeId === 'gppInterior' ? gppInteriorWorkflowDirector?.getDebugState() ?? {} : null;
            const dcState = activeId === 'coldStorageInterior' ? dcInteriorWorkflowDirector?.getDebugState() ?? {} : null;
            const completionEvidence = mccState ?? mppState ?? gppState ?? dcState;
            if (activeId && completionEvidence) {
                rewardExperience?.handleFacilityExit(activeId, completionEvidence);
            }
            if (activeId === 'mccInterior') {
                if (exteriorSceneFile === SCENES.GCC_MAIN_MAP) {
                    setGccFlowPhase(
                        Number(mccState?.completedFarmerBatches) >= 1
                            ? GCC_FLOW.TANKER_OBSERVE
                            : GCC_FLOW.MCC_OBSERVE,
                    );
                } 
                const recoverableMccPhase = [
                    JOURNEY.MCC_OBSERVE,
                    JOURNEY.MCC_RUNNING,
                    JOURNEY.MCC_COMPLETE,
                ].includes(dairyJourneyDirector.phase);
                if (
                    exteriorSceneFile !== SCENES.GCC_MAIN_MAP
                    && recoverableMccPhase && (
                        dairyJourneyDirector.phase === JOURNEY.MCC_COMPLETE ||
                        Number(mccState?.completedFarmerBatches) >= 1
                    )
                ) {
                    dairyJourneyDirector.setPhase(JOURNEY.TANKER_TRANSIT, { completeChapter: 'mcc' });
                }
            }
            if (activeId === 'gppInterior' && exteriorSceneFile === SCENES.GCC_MAIN_MAP) {
                // Completing the workflow always advances the flow, even if
                // gccFlowPhase never reached GPP_INSIDE on the way in (e.g. a
                // direct/replayed entry into the facility) — the old code
                // required that exact phase here, so a completed GPP workflow
                // silently produced no outbound departure and no further
                // animations, only the "exit to claim" toast from onComplete.
                if (gppState?.workflowComplete && !pendingGppOutboundDeparture) {
                    pendingGppOutboundDeparture = true;
                    setGccFlowPhase(GCC_FLOW.OUTBOUND_OBSERVE);
                } else if (!gppState?.workflowComplete && gccFlowPhase === GCC_FLOW.GPP_INSIDE) {
                    // An early exit is allowed, but the finished-goods truck
                    // remains parked and the plant stays available to replay.
                    // Only revert from GPP_INSIDE specifically, so this can't
                    // knock the flow backwards from a later phase.
                    setGccFlowPhase(GCC_FLOW.TANKER_PARKED);
                }
            }
            if (activeId === 'mppInterior') {
                const targetCrates = Math.max(1, Number(mppState?.targetCrates) || 10);
                const processingFinished =
                    dairyJourneyDirector.phase === JOURNEY.MPP_COMPLETE ||
                    Boolean(mppState?.packagingComplete) ||
                    Number(mppState?.cratesFilled) >= targetCrates;
                mppPackagingComplete = mppPackagingComplete || processingFinished;
                if (processingFinished) {
                    dairyJourneyDirector.setPhase(JOURNEY.FLATBED_OBSERVE, { completeChapter: 'mpp' });
                }
            }
            if (activeId === 'coldStorageInterior') {
                const recoverableDcPhase = [
                    JOURNEY.DC_ENTRY_READY,
                    JOURNEY.DC_RECEIVING_OBSERVE,
                    JOURNEY.DC_RECEIVING,
                    JOURNEY.DC_ORDER_OBSERVE,
                    JOURNEY.DC_ORDER,
                ].includes(dairyJourneyDirector.phase);
                const orderFinished =
                    Number(dcState?.completedDeliveryCycles) >= 1;
                if (recoverableDcPhase && orderFinished) {
                    dairyJourneyDirector.setPhase(JOURNEY.HOME_DELIVERY_OBSERVE, { completeChapter: 'dc' });
                }
            }
            const returnState = interiorTransition?.returnState;
            const completedFlow = activeId === 'mccInterior'
                ? (
                    (exteriorSceneFile === SCENES.GCC_MAIN_MAP
                        ? [GCC_FLOW.TANKER_OBSERVE, GCC_FLOW.TANKER_TRANSIT].includes(gccFlowPhase)
                        : [JOURNEY.TANKER_OBSERVE, JOURNEY.TANKER_TRANSIT].includes(dairyJourneyDirector.phase))
                    || Number(mccState?.completedFarmerBatches) >= 1
                )
                : true;
            if (
                returnState?.configuredWorldPosition
                && (!returnState.configuredExitRequiresCompletedFlow || completedFlow)
            ) {
                returnState.worldPosition = { ...returnState.configuredWorldPosition };
                returnState.lookAt = returnState.configuredLookAt
                    ? { ...returnState.configuredLookAt }
                    : null;
            }
            mccProcessDirector?.dispose();
            mccProcessDirector = null;
        }
        if (state === 'entering' || state === 'exiting') {
            mppInteriorWorkflowDirector?.dispose();
            mppInteriorWorkflowDirector = null;
            gppTestingVideoSystem?.dispose();
            gppTestingVideoSystem = null;
            gppInteriorWorkflowDirector?.dispose();
            gppInteriorWorkflowDirector = null;
            dcInteriorWorkflowDirector?.dispose();
            dcInteriorWorkflowDirector = null;
        }
        buddyController.setTransitionState(state);
        if (state === 'entering' || state === 'exiting') {
            buddyGuideMarker.visible = false;
            buddySettings.mode = 'Follow';
        }
        if (state === 'interior') {
            const interiorRoot = getActiveEnvironmentRoot();
            discoverBuddyGuidePoints(interiorRoot);
            adaptiveStylization.refresh(interiorRoot);
            if (interiorTransition?.activeId === 'mccInterior') {
                mccProcessDirector?.dispose();
                mccProcessDirector = new MCCProcessDirector({
                    root: interiorRoot,
                    loader,
                    assetUrl: ASSETS.models.characters.mccNpcs,
                    workstationAssetUrl: ASSETS.models.props.mccTestingWorkstationV2,
                    hud: createGameShellNarrationHud(gameShell, 'Milk Collection Centre'),
                    statusIndicators: worldStatusIndicators,
                    voiceBaseUrl: ASSETS.audio.mccStoryline,
                    getVolume: () => (gameShell?.settings.masterVolume ?? 72) / 100,
                    onFarmerBatchComplete: () => {
                        if (exteriorSceneFile === SCENES.GCC_MAIN_MAP) {
                            const firstCompletion = gccFlowPhase !== GCC_FLOW.MCC_COMPLETE;
                            if (firstCompletion) {
                                setGccFlowPhase(GCC_FLOW.MCC_COMPLETE);
                                showFacilityRewardExitCue('MCC collection');
                            }
                        } else {
                            const firstCompletion = dairyJourneyDirector.phase !== JOURNEY.MCC_COMPLETE;
                            if (firstCompletion) {
                                dairyJourneyDirector.setPhase(JOURNEY.MCC_COMPLETE, { completeChapter: 'mcc' });
                                showFacilityRewardExitCue('MCC collection');
                            }
                        }
                    },
                });
                void mccProcessDirector.init();
                syncMccWorkflowPauseReasons();
            }
            if (
                interiorTransition?.activeId === 'gppInterior'
                && exteriorSceneFile === SCENES.GCC_MAIN_MAP
                && gccFlowPhase === GCC_FLOW.TANKER_PARKED
            ) {
                setGccFlowPhase(GCC_FLOW.GPP_INSIDE);
            }
            if (interiorTransition?.activeId === 'gppInterior') {
                gppInteriorWorkflowDirector?.dispose();
                gppInteriorWorkflowDirector = new GPPInteriorWorkflowDirector({
                    root: interiorRoot,
                    hud: createGameShellNarrationHud(gameShell),
                    statusIndicators: worldStatusIndicators,
                    voiceBaseUrl: ASSETS.audio.gppStoryline,
                    getVolume: () => (gameShell?.settings.masterVolume ?? 72) / 100,
                    onComplete: () => {
                        showFacilityRewardExitCue('Ghee processing');
                    },
                });
                void gppInteriorWorkflowDirector.init();
                syncGppWorkflowPauseReasons();
                gppTestingVideoSystem?.dispose();
                gppTestingVideoSystem = new GPPTestingVideoSystem({
                    root: interiorRoot,
                    videoUrl: ASSETS.video.gppTesting,
                    getVolume: () => (gameShell?.settings.masterVolume ?? 72) / 100,
                    onObservationChange: (inside, detail = {}) => {
                        gppInteriorWorkflowDirector?.setPauseReason('gpp-testing-video', inside);
                        if (detail.source !== 'proximity') {
                            if (!inside) gameShell?.hideToast(GPP_VIDEO_WARNING_TOAST_KEY);
                            return;
                        }
                        if (inside) {
                            // The RUN button hides while watching (focus mode
                            // is CSS-only and touch-controls has no idea why
                            // it's hidden), so a run-lock left on would keep
                            // auto-advancing the player straight into the
                            // screen with no reachable button left to stop it.
                            touchControls?.setRunLocked(false);
                            gameShell?.showToast({
                                key: GPP_VIDEO_WARNING_TOAST_KEY,
                                title: 'GPP process and voice paused',
                                message: 'Keep standing in the observation circle to continue watching the testing video. Leaving the circle pauses the video.',
                                tone: 'warning',
                                icon: '!',
                                duration: 0,
                            });
                        } else if (!detail.completed) {
                            gameShell?.hideToast(GPP_VIDEO_WARNING_TOAST_KEY);
                            gameShell?.showToast({
                                title: 'Testing video paused',
                                message: 'Return to the marked observation circle to continue from the same point.',
                                tone: 'warning',
                                icon: '!',
                                duration: 6000,
                            });
                        } else {
                            gameShell?.hideToast(GPP_VIDEO_WARNING_TOAST_KEY);
                        }
                    },
                    onComplete: (metadata) => {
                        gameShell?.hideToast(GPP_VIDEO_WARNING_TOAST_KEY);
                        void rewardExperience?.claimGppVideo(metadata);
                    },
                    onLayoutChange: (layout) => {
                        syncGppVideoLayoutSettings(layout);
                        gppVideoLayoutSettings.saveStatus = 'Loaded project layout';
                    },
                });
                void gppTestingVideoSystem.initialize();
            }
            if (interiorTransition?.activeId === 'mppInterior') {
                // Entering MPP always starts its own animation, whether or
                // not MCC was ever finished — only skip this when MPP's own
                // flow is already in progress or done, so re-entering never
                // rewinds real progress.
                if (journeyPhaseIndex(dairyJourneyDirector.phase) < journeyPhaseIndex(JOURNEY.MPP_INTAKE_OBSERVE)) {
                    dairyJourneyDirector.setPhase(JOURNEY.MPP_INTAKE_OBSERVE);
                }
                mppInteriorWorkflowDirector?.dispose();
                mppInteriorWorkflowDirector = new MPPInteriorWorkflowDirector({
                    root: interiorRoot,
                    statusIndicators: worldStatusIndicators,
                    hud: createGameShellNarrationHud(gameShell, 'Milk Processing Plant'),
                    voiceBaseUrl: ASSETS.audio.mppStoryline,
                    getVolume: () => (gameShell?.settings.masterVolume ?? 72) / 100,
                    sampleReady: mppSampleReady || [
                        JOURNEY.MPP_INTAKE_OBSERVE,
                        JOURNEY.MPP_INTAKE_RUNNING,
                        JOURNEY.MPP_PACKAGING_OBSERVE,
                        JOURNEY.MPP_PACKAGING_RUNNING,
                        JOURNEY.MPP_COMPLETE,
                    ].includes(dairyJourneyDirector.phase),
                    packageTextureUrl: ASSETS.textures.mppPackaging,
                    onIntakeComplete: () => {
                        dairyJourneyDirector.setPhase(JOURNEY.MPP_PACKAGING_OBSERVE);
                    },
                    onPackagingComplete: () => {
                        mppPackagingComplete = true;
                        dairyJourneyDirector.setPhase(JOURNEY.MPP_COMPLETE, { completeChapter: 'mpp' });
                        showFacilityRewardExitCue('Milk processing');
                    },
                });
                void mppInteriorWorkflowDirector.init();
                syncMppWorkflowPauseReasons();
            }
            if (interiorTransition?.activeId === 'coldStorageInterior') {
                // Same as MPP: entering DC always starts its own animation
                // regardless of whether MPP was finished first, unless DC's
                // own flow is already under way or complete.
                if (journeyPhaseIndex(dairyJourneyDirector.phase) < journeyPhaseIndex(JOURNEY.DC_RECEIVING_OBSERVE)) {
                    dairyJourneyDirector.setPhase(JOURNEY.DC_RECEIVING_OBSERVE);
                }
                dcInteriorWorkflowDirector?.dispose();
                dcInteriorWorkflowDirector = new DCInteriorWorkflowDirector({
                    root: interiorRoot,
                    loader,
                    statusIndicators: worldStatusIndicators,
                    propAssetUrl: ASSETS.models.props.dcWorkflow,
                    onReceivingComplete: () => {
                        dairyJourneyDirector.setPhase(JOURNEY.DC_ORDER_OBSERVE);
                    },
                    onOrderComplete: () => {
                        dairyJourneyDirector.setPhase(JOURNEY.HOME_DELIVERY_OBSERVE, { completeChapter: 'dc' });
                        showFacilityRewardExitCue('Cold-storage fulfilment');
                    },
                });
                void dcInteriorWorkflowDirector.init();
            }
        }
        if (state === 'exterior') {
            syncExteriorJourneyDirectors();
        }
        // Pull the camera boom in while indoors and restore it on the way out.
        const inside = state === 'interior' || state === 'interior-colliders';
        cameraSettings.distance = inside ? cameraSettings.interiorDistance : OUTDOOR_CAMERA.distance;
        cameraSettings.minDistance = inside ? cameraSettings.interiorMinDistance : OUTDOOR_CAMERA.minDistance;
        cameraSettings.collisionMargin = inside ? cameraSettings.interiorCollisionMargin : OUTDOOR_CAMERA.collisionMargin;
    },
});

function activateFacilityDoorInteraction(event = null) {
    if (capturesGameplayInput()) return false;
    if (!interiorTransition?.nearbyInteraction || interiorTransition.locked) return false;
    event?.preventDefault();
    event?.stopImmediatePropagation();
    void interiorTransition.interact().then((changed) => {
        if (changed !== false) return;
        gameShell?.hideLoading();
        gameShell?.showToast({
            title: 'Facility unavailable',
            message: 'The facility could not be opened. Your exterior checkpoint is still safe.',
            tone: 'warning',
        });
    }).catch((error) => showSceneLoadFailure(error));
    return true;
}

window.addEventListener('keydown', (event) => {
    if (event.code !== 'KeyE' || event.repeat) return;
    if (event.defaultPrevented || isEditingText(event.target) || capturesGameplayInput()) return;
    activateFacilityDoorInteraction(event);
}, true);
facilityDoorPrompt.addEventListener('click', () => activateFacilityDoorInteraction());

dairyJourneyDirector.subscribe((state, type) => {
    syncJourneyObjective(state);
    gameShell?.setCanContinue(hasJourneyProgress(state));

    const phaseChanged = state.phase !== lastJourneyPhase;
    if (
        type === 'phase'
        && phaseChanged
        && IS_TOUCH
        && gameShell?.started
        && gameShell.settings.haptics
    ) {
        try { navigator.vibrate?.(state.phase === JOURNEY.COMPLETE ? [35, 45, 70] : 24); } catch { }
    }
    if (type === 'phase' && phaseChanged && state.phase === JOURNEY.COMPLETE && gameShell?.started) {
        showJourneyCompletion(state);
    }
    lastJourneyPhase = state.phase;

    if (type !== 'restart' && type !== 'daily-reset') return;
    for (const mapId of mapTankerProgress.keys()) {
        if (isFarmMainScene(mapId)) mapTankerProgress.delete(mapId);
    }
    // A reset of the farm journey must not restart or unload the GCC transport.
    if (exteriorSceneFile === SCENES.GCC_MAIN_MAP) return;
    mccDispatchDirector?.dispose();
    mccDispatchDirector = null;
    mppSampleReady = false;
    mppPackagingComplete = false;
    gameShell?.showToast({
        title: type === 'daily-reset' ? 'A new daily journey is ready' : 'Journey reset',
        message: 'Starting again from milk collection at the MCC.',
        tone: 'success',
    });
    if (interiorTransition?.state === 'interior') {
        void interiorTransition.exit().catch((error) => showSceneLoadFailure(error));
    } else if (currentBgScene && isFarmMainScene(exteriorSceneFile)) {
        loadScene(exteriorSceneFile);
    }
});

syncJourneyObjective(journeyInitialState);
loadScene(envSettings.sceneFile);


// 2. Function to generate an independently animated, distance-LOD cow.
function spawnCow(parent, position, rotationY = null, rotationX = 0, rotationZ = 0, options = {}) {
    if (!baseCowLODs) {
        pendingCows.push({ parent, position, rotationY, rotationX, rotationZ, options });
        return;
    }

    const cowRoot = new THREE.Group();
    const species = options.species === 'calf' ? 'calf' : 'cow';
    cowRoot.name = species === 'calf' ? 'DairyCalf' : 'DairyCow';
    cowRoot.position.copy(position);

    if (rotationY !== null) {
        cowRoot.rotation.set(rotationX, rotationY, rotationZ);
    } else {
        cowRoot.rotation.y = Math.random() * Math.PI * 2;
    }

    // The replacement cow is authored in metres, so the old 1.8 scale
    // multiplier must not be applied.
    cowRoot.scale.setScalar(species === 'calf' ? (options.scale ?? 0.66) : (options.scale ?? 1));

    const cowLOD = new THREE.LOD();
    cowLOD.name = 'DairyCow_LOD';
    cowLOD.autoUpdate = false;
    cowRoot.add(cowLOD);

    const idlePhase = Math.random();
    const mixers = [];
    const actionSets = [];

    baseCowLODs.forEach((template) => {
        const lodLevel = template.level;
        const level = SkeletonUtils.clone(template.scene);
        level.name = `DairyCow_LOD${lodLevel}`;
        level.userData.lodLevel = lodLevel;
        cowLOD.addLevel(level, COW_LOD_DISTANCES[lodLevel]);

        const mixer = new THREE.AnimationMixer(level);
        const idleClip = template.animations.find((clip) => clip.name === 'Idle') || template.animations[0];
        const walkClip = template.animations.find((clip) => clip.name === 'Walk') || idleClip;
        const eatClip = template.animations.find((clip) => clip.name === 'Eat') || idleClip;
        const lookClip = template.animations.find((clip) => clip.name === 'Look') || idleClip;
        const tailSwishClip = template.animations.find((clip) => clip.name === 'TailSwish') || null;
        const actions = {
            idleAction: mixer.clipAction(idleClip),
            walkAction: mixer.clipAction(walkClip),
            eatAction: mixer.clipAction(eatClip),
            lookAction: mixer.clipAction(lookClip),
            tailSwishAction: tailSwishClip ? mixer.clipAction(tailSwishClip) : null,
        };

        actions.idleAction.play();
        actions.idleAction.time = idlePhase * idleClip.duration;
        mixers.push(mixer);
        actionSets.push(actions);
    });

    const initialLOD = currentAnimalMinimumLOD();
    cowLOD.levels.forEach((entry) => {
        entry.object.visible = entry.object.userData.lodLevel === initialLOD;
    });

    const primaryActions = actionSets[0];
    cowRoot.userData = {
        state: 'idle',
        stateTimer: Math.random() * 5 + 2,
        idleAction: primaryActions.idleAction,
        walkAction: primaryActions.walkAction,
        eatAction: primaryActions.eatAction,
        lookAction: primaryActions.lookAction,
        actionSets,
        baseMoveSpeed: 0.5 + Math.random() * 0.5,
        moveSpeed: 0,
        targetRotation: cowRoot.rotation.y,
        origin: position.clone(),
        currentLOD: initialLOD,
        isCow: true,
        isCalf: species === 'calf',
    };

    const healthIndicatorAnchor = new THREE.Object3D();
    healthIndicatorAnchor.name = 'CowHealthIndicatorAnchor';
    healthIndicatorAnchor.position.y = species === 'calf' ? 1.65 : 2.1;
    cowRoot.add(healthIndicatorAnchor);

    parent.add(cowRoot);
    adaptiveStylization.refresh(cowRoot);

    const animalEntry = {
        mesh: cowRoot,
        lod: cowLOD,
        lodLevels: ANIMAL_LOD_LEVELS,
        mixers,
        mixerAccumulators: mixers.map(() => 0),
        healthIndicator: createCowHealthIndicator(),
        healthIndicatorAnchor,
    };
    activeAnimals.push(animalEntry);
    if (farmLifeDirector?.root === parent) {
        farmLifeDirector.registerAnimal(animalEntry, {
            species,
            habitatId: 'cowPasture',
            radius: species === 'calf' ? 0.82 : 1.34,
        });
    }
}

const groundRay = new THREE.Raycaster();
// groundYUnder() below intersects a whole subtree recursively (not a
// pre-filtered mesh list), so it can land on a THREE.Sprite (ground-sign
// labels, facility checkpoint markers, …) along the way. Sprite.raycast()
// throws unless the raycaster's camera is set, even though we only ever
// care about mesh hits — this satisfies that requirement app-wide instead
// of leaving it to whichever caller happens to run after those sprites
// exist in the scene.
groundRay.camera = camera;
const GROUND_DOWN = new THREE.Vector3(0, -1, 0);
const groundProbe = new THREE.Vector3();
const hiddenRewardGroundPoint = new THREE.Vector3();
const hiddenRewardGroundNormal = new THREE.Vector3();
const hiddenRewardClearancePoint = new THREE.Vector3();

// Reward spots must resolve to a nearby, walkable outdoor surface. Limiting
// the probe to the authored zone's floor avoids selecting roofs or tree tops.
function hiddenRewardGroundY(parent, groundMeshes, localX, localZ, fallbackY = 0) {
    if (!parent || !Number.isFinite(localX + localZ + fallbackY)) return null;
    groundProbe.set(localX, fallbackY + 6, localZ);
    parent.localToWorld(groundProbe);
    groundRay.set(groundProbe, GROUND_DOWN);
    groundRay.far = 12;
    const hits = groundRay.intersectObjects(groundMeshes, false);
    for (const hit of hits) {
        const object = hit.object;
        if (!object.isMesh || !object.visible || object.userData.ignoreCollision) continue;
        if (hit.face) {
            hiddenRewardGroundNormal.copy(hit.face.normal).transformDirection(object.matrixWorld);
            if (Math.abs(hiddenRewardGroundNormal.y) < 0.72) continue;
        }
        hiddenRewardGroundPoint.copy(hit.point);
        parent.worldToLocal(hiddenRewardGroundPoint);
        if (Math.abs(hiddenRewardGroundPoint.y - fallbackY) > 1.5) continue;
        return hiddenRewardGroundPoint.y;
    }
    return null;
}

// Surface height under a point expressed in `parent`'s local space, returned in
// that same local space. Drops a ray from well overhead rather than trusting an
// authored Y — that hardcoded Y is what left the old hens hovering.
//
// Skips anything flagged ignoreCollision, which covers the animals themselves,
// editor gizmos and instanced vegetation, so a bird cannot land on its own back
// or on a bush.
function groundYUnder(parent, localX, localZ, fallbackY = 0) {
    if (!parent) return fallbackY;
    groundProbe.set(localX, 0, localZ);
    parent.localToWorld(groundProbe);
    groundRay.set(new THREE.Vector3(groundProbe.x, groundProbe.y + 400, groundProbe.z), GROUND_DOWN);
    groundRay.far = 2000;
    const hits = groundRay.intersectObject(parent, true);
    for (const hit of hits) {
        const object = hit.object;
        if (!object.isMesh || !object.visible) continue;
        if (object.userData.ignoreCollision) continue;
        return parent.worldToLocal(hit.point.clone()).y;
    }
    return fallbackY;
}

function spawnChicken(parent, position, rotationY = 0, rotationX = 0, rotationZ = 0, scale = 1.0) {
    if (!baseHenLODs) {
        pendingChickens.push({ parent, position, rotationY, rotationX, rotationZ, scale });
        return;
    }

    const henRoot = new THREE.Group();
    henRoot.name = 'FarmHen';
    // The refined hen is authored in metres with minY = 0, so the root sits
    // exactly at foot level: sampling the ground and using it directly is all
    // the grounding required. `rotationX`/`rotationZ` are deliberately ignored —
    // they only ever existed to stand the old Z-up asset upright, and applying
    // them here would tip the bird onto its side.
    henRoot.position.set(
        position.x,
        groundYUnder(parent, position.x, position.z, position.y),
        position.z,
    );
    henRoot.rotation.y = rotationY;
    henRoot.scale.setScalar(scale);

    const henLOD = new THREE.LOD();
    henLOD.name = 'FarmHen_LOD';
    henLOD.autoUpdate = false;
    henRoot.add(henLOD);

    const idlePhase = Math.random();
    const mixers = [];
    const actionSets = [];

    baseHenLODs.forEach((template) => {
        const lodLevel = template.level;
        const level = SkeletonUtils.clone(template.scene);
        level.name = `FarmHen_LOD${lodLevel}`;
        level.userData.lodLevel = lodLevel;
        henLOD.addLevel(level, HEN_LOD_DISTANCES[lodLevel]);

        const mixer = new THREE.AnimationMixer(level);
        const pick = (name) => template.animations.find((clip) => clip.name === name);
        const idleClip = pick('Idle') || template.animations[0];
        const actions = {
            idleAction: mixer.clipAction(idleClip),
            walkAction: mixer.clipAction(pick('Walk') || idleClip),
            eatAction: mixer.clipAction(pick('Eat') || idleClip),
            lookAction: mixer.clipAction(pick('Look') || idleClip),
        };

        actions.idleAction.play();
        actions.idleAction.time = idlePhase * idleClip.duration;
        mixers.push(mixer);
        actionSets.push(actions);
    });

    const initialLOD = currentAnimalMinimumLOD();
    henLOD.levels.forEach((entry) => {
        entry.object.visible = entry.object.userData.lodLevel === initialLOD;
    });

    const primaryActions = actionSets[0];
    henRoot.userData = {
        state: 'idle',
        stateTimer: Math.random() * 5 + 2,
        idleAction: primaryActions.idleAction,
        walkAction: primaryActions.walkAction,
        eatAction: primaryActions.eatAction,
        lookAction: primaryActions.lookAction,
        actionSets,
        baseMoveSpeed: 0.25 + Math.random() * 0.25,
        moveSpeed: 0,
        targetRotation: henRoot.rotation.y,
        origin: henRoot.position.clone(),
        currentLOD: initialLOD,
        // Re-sampled while walking so the bird follows terrain instead of
        // sliding along the plane it spawned on.
        groundTimer: Math.random() * 0.2,
        groundY: henRoot.position.y,
        isChicken: true,
    };

    parent.add(henRoot);
    adaptiveStylization.refresh(henRoot);

    const animalEntry = {
        mesh: henRoot,
        lod: henLOD,
        lodDistances: HEN_LOD_DISTANCES,
        lodLevels: ANIMAL_LOD_LEVELS,
        maxAnimationDistance: HEN_MAX_ANIMATION_DISTANCE,
        mixers,
        mixerAccumulators: mixers.map(() => 0),
    };
    activeAnimals.push(animalEntry);
    if (farmLifeDirector?.root === parent) {
        farmLifeDirector.registerAnimal(animalEntry, {
            species: 'hen',
            habitatId: 'henPen',
            radius: 0.3,
        });
    }
}

function actionForAnimalState(actionSet, state) {
    if (state === 'walk') return actionSet.walkAction;
    if (state === 'eat') return actionSet.eatAction;
    if (state === 'look') return actionSet.lookAction;
    return actionSet.idleAction;
}

function transitionAnimalActions(data, previousState, nextState) {
    const actionSets = data.actionSets || [data];

    actionSets.forEach((actionSet) => {
        const previousAction = actionForAnimalState(actionSet, previousState);
        const nextAction = actionForAnimalState(actionSet, nextState);
        if (!nextAction) return;

        nextAction.reset().play();
        if (previousAction && previousAction !== nextAction) {
            nextAction.crossFadeFrom(previousAction, 0.5, false);
        }
    });
}

const animalWorldPosition = new THREE.Vector3();

function updateAnimalMixers(animal, delta, viewCamera = camera) {
    if (!animal.lod) {
        animal.mixer.update(delta);
        return;
    }

    animal.mesh.getWorldPosition(animalWorldPosition);
    const distance = viewCamera.position.distanceTo(animalWorldPosition);
    // Per-animal tiers: a hen reaches a given apparent size ~4x closer than a
    // cow, so they cannot share one distance table. Defaults to the cow's for
    // entries registered before this was parameterised.
    const lodDistances = animal.lodDistances || COW_LOD_DISTANCES;
    let targetLOD = distance < lodDistances[2] ? 0 : 2;
    targetLOD = Math.max(targetLOD, currentAnimalMinimumLOD());

    const data = animal.mesh.userData;
    if (targetLOD !== data.currentLOD) {
        animal.lod.levels.forEach((entry) => {
            entry.object.visible = entry.object.userData.lodLevel === targetLOD;
        });
        data.currentLOD = targetLOD;
    }

    const animationDistance = Math.min(
        animal.maxAnimationDistance || COW_MAX_ANIMATION_DISTANCE,
        activeGraphicsProfile.animalAnimationDistance,
    );
    if (distance > animationDistance) return;

    const lodLevels = animal.lodLevels ?? ANIMAL_LOD_LEVELS;
    animal.mixers.forEach((mixer, lodIndex) => {
        if (lodLevels[lodIndex] === targetLOD) {
            mixer.update(delta);
            return;
        }

        animal.mixerAccumulators[lodIndex] += delta;
        if (animal.mixerAccumulators[lodIndex] >= (1 / 15)) {
            mixer.update(animal.mixerAccumulators[lodIndex]);
            animal.mixerAccumulators[lodIndex] = 0;
        }
    });
}

// Grounding check for the hens: reports each bird's Y alongside the surface
// height sampled directly beneath it, so `groundDelta` near 0 means it is
// standing on the terrain rather than hovering. The refined hen has minY = 0,
// so a correct bird reads ~0 with no offset to subtract.
window.getHenState = () => activeAnimals
    .filter((animal) => animal.mesh.userData.isChicken)
    .map((animal) => {
        const mesh = animal.mesh;
        const ground = groundYUnder(mesh.parent, mesh.position.x, mesh.position.z, NaN);
        const groundDelta = Number.isNaN(ground) ? null : Number((mesh.position.y - ground).toFixed(4));
        return {
            position: mesh.position.toArray().map((v) => Number(v.toFixed(3))),
            groundY: Number.isNaN(ground) ? null : Number(ground.toFixed(3)),
            groundDelta,
            lod: mesh.userData.currentLOD,
            state: mesh.userData.state,
            scale: Number(mesh.scale.x.toFixed(3)),
        };
    });

// Exposed for headless verification and perf probing, alongside the debug
// hooks above.
window.__loadScene = (filename) => loadScene(filename);
window.__scene = scene;
window.__renderer = renderer;
window.__enterFacilityInterior = (id) => interiorTransition?.enter(id) ?? Promise.resolve(false);
window.__exitFacilityInterior = () => interiorTransition?.exit() ?? Promise.resolve(false);
window.__interactFacilityDoor = () => interiorTransition?.interact() ?? Promise.resolve(false);
window.__debugNavArrow = () => {
    const target = resolveNavigationArrowTarget();
    const enabled = Boolean(
        gameShell?.started
        && !gameShell.loading
        && !gameShell.capturesInput()
        && !interiorTransition?.locked,
    );
    return {
        gameShellStarted: gameShell?.started ?? null,
        gameShellLoading: gameShell?.loading ?? null,
        gameShellCapturesInput: gameShell?.capturesInput?.() ?? null,
        showGuidance: gameShell?.settings?.showGuidance ?? null,
        interiorState: interiorTransition?.state ?? null,
        interiorActiveId: interiorTransition?.activeId ?? null,
        interiorLocked: interiorTransition?.locked ?? null,
        flowComplete: interiorTransition?.activeId
            ? facilityFlowIsComplete(interiorTransition.activeId)
            : null,
        mccDebugState: mccProcessDirector?.getDebugState?.() ?? null,
        resolvedTarget: target ? target.toArray() : null,
        playerPosition: playerMesh?.position?.toArray?.() ?? null,
        arrowEnabled: enabled,
        arrowGroupVisible: navigationArrow?.group?.visible ?? null,
    };
};
window.getFacilityDoorState = () => ({
    interaction: interiorTransition?.nearbyInteraction
        ? { ...interiorTransition.nearbyInteraction }
        : null,
    promptVisible: !facilityDoorPrompt.hidden && facilityDoorPrompt.style.display !== 'none',
    promptText: facilityDoorLabel.textContent,
    facilities: Object.fromEntries(Object.entries(facilityAssets)
        .filter(([, assets]) => assets.contract?.exteriorDoorPosition)
        .map(([id, assets]) => {
            const anchor = currentBgScene?.getObjectByName(`${FACILITY_DOOR_ANCHOR_PREFIX}${id}`);
            const worldPosition = anchor?.getWorldPosition(new THREE.Vector3());
            const stateFor = (name) => {
                const object = currentBgScene?.getObjectByName(name);
                return object ? {
                    visible: object.visible,
                    ignoreCollision: Boolean(object.userData.ignoreCollision),
                } : null;
            };
            return [id, {
                doorWorldPosition: worldPosition?.toArray() ?? null,
                vehicleGates: Object.fromEntries((assets.contract.hiddenExteriorNames ?? [])
                    .map((name) => [name, stateFor(name)])),
                pedestrianGates: Object.fromEntries((assets.contract.preservedExteriorNames ?? [])
                    .map((name) => [name, stateFor(name)])),
                disabledColliders: Object.fromEntries((assets.contract.disabledExteriorColliderNames ?? [])
                    .map((name) => [name, stateFor(name)])),
            }];
        })),
});
window.__placePlayerAtWorldPosition = (x, y, z) => {
    const position = x?.isVector3
        ? x
        : (typeof x === 'object'
            ? new THREE.Vector3(Number(x.x), Number(x.y), Number(x.z))
            : new THREE.Vector3(Number(x), Number(y), Number(z)));
    if (!Number.isFinite(position.x + position.y + position.z)) return false;
    placePlayerAtWorldPosition(position);
    if (worldCollider && controller.recoverToSurface(playerCollider, worldCollider, { onlyIfBelow: true })) {
        playerMesh.position.copy(playerCollider.position);
    }
    return true;
};

window.getCowLODState = () => activeAnimals
    .filter((animal) => animal.mesh.userData.isCow)
    .map((animal) => ({
        position: animal.mesh.position.toArray(),
        lod: animal.mesh.userData.currentLOD,
        state: animal.mesh.userData.state,
        scale: animal.mesh.scale.x,
        healthIndicatorVisible: animal.healthIndicator?.element.style.display === 'block',
    }));

// 3. Update them all in your render loop
const playerForward = new THREE.Vector3();
const playerRight = new THREE.Vector3();
const inputDirection = new THREE.Vector3();
const movementDelta = new THREE.Vector3();
const playerPositionBeforeDynamicCollision = new THREE.Vector3();
const buddyPositionBeforeDynamicCollision = new THREE.Vector3();

let gameplayElapsedTime = 0;
let renderElapsedTime = 0;
let lastRewardEvidenceTime = -Infinity;
let rewardWorkflowEvidence = {};

function animate() {
    requestAnimationFrame(animate);
    const frameDelta = Math.min(clock.getDelta(), 0.1);
    renderElapsedTime += frameDelta;
    const editorCapturesInput = capturesGameplayInput();
    syncGppWorkflowPauseReasons(editorCapturesInput);
    syncMccWorkflowPauseReasons(editorCapturesInput);
    syncMppWorkflowPauseReasons(editorCapturesInput);
    const delta = editorCapturesInput ? 0 : frameDelta;
    if (!editorCapturesInput) gameplayElapsedTime += frameDelta;
    const elapsedTime = gameplayElapsedTime;
    const renderCamera = sceneEditor?.getRenderCamera(camera) ?? camera;
    
    // --- Day / Night Logic ---
    if (timeSettings.realtimeSync && (!gameShell?.started || !editorCapturesInput)) {
        const d = new Date();
        timeSettings.timeOfDay = d.getHours() + (d.getMinutes() / 60) + (d.getSeconds() / 3600);
    } else if (!timeSettings.realtimeSync) {
        const inGameHoursPassed = (delta * timeSettings.timeMultiplier) / 3600;
        timeSettings.timeOfDay = (timeSettings.timeOfDay + inGameHoursPassed) % 24;
    }

    // Orbit the sun: 6:00 (Dawn) = East (x>0, y=0), 12:00 (Noon) = Zenith (x=0, y>0), 18:00 (Dusk) = West (x<0, y=0)
    const sunAngle = ((timeSettings.timeOfDay - 6) / 12) * Math.PI; 
    // The distance does not affect a directional light's intensity. Keeping the
    // source close enough for a shallow shadow camera improves depth precision.
    const sunDistance = 120;
    // Keeping z slightly offset so shadows cast diagonally across the farm
    const solarElevation = Math.sin(sunAngle);
    // At night the same directional light becomes soft moonlight. Keeping it
    // above the ground lets it illuminate top-facing terrain instead of shining
    // upward from beneath the world.
    const lightElevation = solarElevation >= 0 ? solarElevation : Math.abs(solarElevation) * 0.45;
    directionalLightOffset.set(
        Math.cos(sunAngle) * sunDistance,
        Math.max(lightElevation, 0.06) * sunDistance,
        60,
    );

    weatherSystem.update(elapsedTime, delta, playerMesh.position, timeSettings.timeOfDay);

    if (activeGraphicsProfile.animatedEnvironment) {
        grassUniforms.uTime.value = elapsedTime;
        waterUniforms.uTime.value = elapsedTime;
    }
    waterUniforms.uPlayerPos.value.copy(playerMesh.position);

    if (activeGraphicsProfile.animatedEnvironment) {
        if (activeRiver) activeRiver.update(delta);
        if (mountainRiverRuntime) mountainRiverRuntime.update(elapsedTime, renderCamera);
        if (sunflowerField) sunflowerField.update(elapsedTime);
        if (windmillSystem) windmillSystem.update(delta);
    }
    if (activeTornado && activeGraphicsProfile.tornado) activeTornado.update(delta);
    // Main-world facility streaming is paused while an interior is active or a
    // transition is running.
    if (facilitySystem && interiorTransition?.state === 'exterior') {
        facilitySystem.setCamera(renderCamera);
        facilityUpdateAccumulator += delta;
        if (facilityUpdateAccumulator >= 0.1) {
            facilitySystem.update(Math.min(facilityUpdateAccumulator, 0.25));
            facilityUpdateAccumulator = 0;
        }
    } else {
        facilityUpdateAccumulator = 0;
    }
    interiorTransition?.update(playerMesh.position, delta);
    updateActiveGameplayDirectors(delta, playerMesh.position);
    if (colliderDebugOverlay.enabled) {
        refreshColliderDebugSettings(
            colliderDebugOverlay.update(getActiveEnvironmentRoot(), delta),
        );
    }
    if (elapsedTime - lastRewardEvidenceTime >= 0.25) {
        lastRewardEvidenceTime = elapsedTime;
        rewardWorkflowEvidence = {
            mcc: mccProcessDirector?.getDebugState() ?? null,
            mpp: mppInteriorWorkflowDirector?.getDebugState() ?? null,
            gpp: gppInteriorWorkflowDirector?.getDebugState() ?? null,
            gppVideo: gppTestingVideoSystem?.getDebugState() ?? null,
            dc: dcInteriorWorkflowDirector?.getDebugState() ?? null,
            delivery: dcExteriorWorkflowDirector?.getDebugState() ?? null,
        };
        refreshRewardDebugSettings();
    }
    rewardUpdateAccumulator += delta;
    if (rewardUpdateAccumulator >= 0.1) {
        rewardExperience?.update(Math.min(rewardUpdateAccumulator, 0.25), {
            playerPosition: playerMesh.position,
            farmBounds: isFarmMainScene(envSettings.sceneFile) ? window.farmBounds : null,
            workflow: rewardWorkflowEvidence,
            elapsedTime,
        });
        rewardUpdateAccumulator = 0;
    }
    updateOriginalCropLods(renderCamera, delta);
    
    // --- Update VFX ---
    if (vfxFireflies && activeGraphicsProfile.fireflyScale > 0) {
        vfxFireflies.update(elapsedTime, timeSettings.timeOfDay);
    }
    // Dandelions use the global wind strength/speed from sunflowers for now
    if (vfxDandelions && activeGraphicsProfile.dandelions) vfxDandelions.update(
        elapsedTime, sunflowerSettings.windSpeed, sunflowerSettings.windStrength, timeSettings.timeOfDay,
    );
    if (vfxBirds && activeGraphicsProfile.birds) vfxBirds.update(elapsedTime, delta);
    if (!activeGraphicsProfile.rainbow && weatherSystem.justStoppedRaining) {
        weatherSystem.justStoppedRaining = false;
    }
    if (vfxRainbow && activeGraphicsProfile.rainbow) {
        // Trigger rainbow logic
        if (weatherSystem.justStoppedRaining) {
            weatherSystem.justStoppedRaining = false;
            vfxRainbow.show();
            // Rainbow lasts for 4 in-game hours
            vfxRainbow.fadeTime = timeSettings.timeOfDay + 4.0;
        }
        
        // Check if rainbow should hide
        if (vfxRainbow.fadeTime) {
            let currentT = timeSettings.timeOfDay;
            // Handle day wrap around
            if (currentT < vfxRainbow.fadeTime - 12) currentT += 24; 
            if (currentT >= vfxRainbow.fadeTime) {
                vfxRainbow.hide();
                vfxRainbow.fadeTime = null;
            }
        }
        
        vfxRainbow.update(delta);
    }

    // Convert raw input to a normalized desired direction, then let PlayerMotion
    // accelerate/brake toward it instead of applying full speed in one frame.
    camera.getWorldDirection(playerForward);
    playerForward.y = 0;
    if (playerForward.lengthSq() < 1e-6) playerForward.set(0, 0, -1);
    else playerForward.normalize();
    playerRight.crossVectors(playerForward, camera.up).normalize();
    const openWorldTarget = syncOpenWorldAutopilot();
    inputDirection.set(0, 0, 0);
    if (!editorCapturesInput) {
        if (touchControls && touchControls.input.magnitude > 0.001) {
            inputDirection.addScaledVector(playerForward, touchControls.input.moveY);
            inputDirection.addScaledVector(playerRight, touchControls.input.moveX);
        } else if (touchControls?.input.run) {
            // RUN with the stick untouched auto-advances the character forward;
            // touching the stick cancels the lock (see touch-controls.js) and
            // movement falls through to the joystick branch above instead.
            inputDirection.add(playerForward);
        } else {
            if (keys.w) inputDirection.add(playerForward);
            if (keys.s) inputDirection.sub(playerForward);
            if (keys.a) inputDirection.sub(playerRight);
            if (keys.d) inputDirection.add(playerRight);
        }
    }
    const manualMovement = inputDirection.lengthSq() > 0.001;
    if (manualMovement && openWorldAutopilot?.active) {
        stopOpenWorldAutopilot('manual-input');
    }
    let autopilotDriving = false;
    if (!manualMovement && openWorldAutopilot?.active) {
        const autopilotFrame = openWorldAutopilot.update(delta, playerCollider.position, {
            collider: worldCollider,
            enabled: Boolean(
                !editorCapturesInput
                && openWorldTarget
                && interiorTransition?.state === 'exterior'
            ),
            targetId: openWorldTarget?.id ?? null,
        });
        if (autopilotFrame.event) {
            handleOpenWorldAutopilotEvent(autopilotFrame.event, openWorldTarget);
        } else if (autopilotFrame.active) {
            inputDirection.copy(autopilotFrame.direction);
            autopilotDriving = inputDirection.lengthSq() > 0.001;
        }
    }
    const touchRun = touchControls ? touchControls.input.run : false;
    const effectiveBaseSpeed = playerSettings.speed * currentInteriorSpeedScale();
    const requestedSpeed = effectiveBaseSpeed * (
        autopilotDriving
            ? AUTOPILOT_SPEED_MULTIPLIER
            : (keys.shift || touchRun) ? playerSettings.runMultiplier : 1
    );
    playerMotion.update(inputDirection, requestedSpeed, delta, {
        enabled: !editorCapturesInput,
        grounded: isGrounded,
        acceleration: playerSettings.acceleration,
        braking: playerSettings.braking,
        airAcceleration: playerSettings.airAcceleration,
        airDrag: playerSettings.airDrag,
    });
    playerMotion.writeMovementDelta(movementDelta, delta);
    const horizontalSpeed = playerMotion.speed;
    const isMoving = horizontalSpeed > 0.15 && isGrounded;
    const isRunning = isMoving && horizontalSpeed > effectiveBaseSpeed * 1.08;
    // Smoothly fade player moving state for ripple dissipation
    waterUniforms.uPlayerMoving.value = THREE.MathUtils.lerp(waterUniforms.uPlayerMoving.value, isMoving ? 1.0 : 0.0, delta * 5);

    // --- Player Animation ---
    if (!playerMesh.userData.walkCycle) playerMesh.userData.walkCycle = 0;

    if (isMoving) {
        // Increment walk cycle based on speed
        playerMesh.userData.walkCycle += delta * horizontalSpeed * 1.65;
        const targetAngle = Math.atan2(playerMotion.velocity.x, playerMotion.velocity.z);
        let diff = targetAngle - playerMesh.rotation.y;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const turnAlpha = 1 - Math.exp(-playerSettings.turnResponsiveness * delta);
        playerMesh.rotation.y += diff * turnAlpha;
    }

    const targetMoveBlend = isMoving ? THREE.MathUtils.clamp(horizontalSpeed / effectiveBaseSpeed, 0, 1) : 0;
    playerMesh.userData.moveBlend = THREE.MathUtils.damp(playerMesh.userData.moveBlend ?? 0, targetMoveBlend, 10, delta);
    const moveBlend = playerMesh.userData.moveBlend;
    const walk = playerMesh.userData.walkCycle;
    playerAvatar.updateAnimation({
        elapsedTime,
        walkCycle: walk,
        moveBlend,
        isRunning,
        grounded: isGrounded,
    });

    for (const animal of activeAnimals) updateAnimalMixers(animal, delta, renderCamera);
    farmLifeActiveThisFrame = Boolean(
        interiorTransition?.state === 'exterior' &&
        farmLifeDirector?.isPlayerNearActivity(
            playerMesh.position,
            GAMEPLAY_ACTIVITY_RADIUS.FARM_PADDING,
        ),
    );
    if (farmLifeActiveThisFrame) {
        farmLifeDirector.update(delta, playerMesh.position, [{ position: buddyRoot.position, radius: 0.32 }]);
    }

    // --- Player Movement ---
    // movementDelta was prepared above from the smoothed horizontal velocity.
    // CapsuleController continues to own gravity, jumping, slopes, and collision.
    movementDelta.y = 0;

    // Move the player using the controller
    controller.jumpVelocity = playerSettings.jumpVelocity;
    playerPositionBeforeDynamicCollision.copy(playerCollider.position);
    if (worldCollider) {
        const wantsJump = keys.space || (touchControls ? touchControls.consumeJump() : false);
        isGrounded = controller.update(playerCollider, playerWorldCollider ?? worldCollider, movementDelta, delta, wantsJump);
    } else {
        // Keep collider at the saved position until the collision world loads
        playerCollider.position.copy(playerMesh.position);
    }

    const hitDynamicActor = resolveActivePlayerDynamicCollisions(
        playerCollider.position,
        playerPositionBeforeDynamicCollision,
    );
    if (hitDynamicActor) {
        playerMotion.velocity.x = 0;
        playerMotion.velocity.z = 0;
    }

    // Sync visual player mesh horizontally immediately, but smoothly interpolate Y to avoid jitter
    playerMesh.position.x = playerCollider.position.x;
    playerMesh.position.z = playerCollider.position.z;
    playerMesh.position.y = THREE.MathUtils.lerp(playerMesh.position.y, playerCollider.position.y, 1.0 - Math.exp(-15.0 * delta));

    buddyPositionBeforeDynamicCollision.copy(buddyRoot.position);
    const buddyFrame = buddyController.update(delta, {
        paused: editorCapturesInput || interiorTransition?.locked,
    });
    if (
        farmLifeDirector?.isPlayerNearActivity(buddyRoot.position, 10) &&
        farmLifeDirector.resolveNpcCollision(
            buddyRoot.position,
            buddyPositionBeforeDynamicCollision,
            0.32,
        )
    ) {
        buddyController.motion.reset();
        buddyFrame.animation = 'Idle';
    }
    playBuddyAction(buddyFrame.animation);
    buddyCharacter.update(delta);
    if (buddyGuideMarker.visible) {
        const markerPulse = 1 + Math.sin(elapsedTime * 4) * 0.1;
        buddyGuideMarker.scale.setScalar(markerPulse);
        buddyGuideMarker.rotation.y += delta * 0.7;
    }

    // Water feedback is visual-only: the collider and logical player root remain unchanged.
    let authoredWaterActive = false;
    if (mountainRiverInteraction) {
        const waterState = mountainRiverInteraction.update(delta, elapsedTime, playerMesh.position, isMoving);
        playerWaterSubmerge = waterState.visualOffset;
        authoredWaterActive = waterState.inWater;
    }
    ambientAudio.setBillboardDuckLevel(billboardSystem?.getMaxAudioLevel() ?? 0);
    ambientAudio.update(delta, {
        playerPosition: playerMesh.position,
        inMap: interiorTransition?.state === 'exterior',
    });
    sceneEditor?.update({
        time: elapsedTime,
        delta,
        camera: renderCamera,
        playerPosition: playerMesh.position,
        moving: isMoving,
        authoredWaterActive,
    });
    // Keeps the debug panel's per-billboard Position & Rotation sliders
    // showing the real live transform, including after a billboard was just
    // dragged in Edit Items mode — otherwise nudging a slider afterwards
    // would snap it back to whatever stale value the slider last held.
    if (isDebugMode) refreshBillboardTransformSettings();
    if (npcNavigationEditor?.enabled) npcNavigationEditor.update(renderCamera);
    originalPlayerVisual.position.y = -playerWaterSubmerge;
    updatePlayerContactShadow(playerWaterSubmerge);

    // Sync alternate character visuals to the original player root.
    workerMesh.position.copy(playerMesh.position);
    workerMesh.position.y -= 1.0 + playerWaterSubmerge; // Alternate visual origins are at the feet.
    workerMesh.rotation.y = playerMesh.rotation.y;

    mountainRiverCharacterMesh.position.copy(playerMesh.position);
    mountainRiverCharacterMesh.position.y -= 1.0 + playerWaterSubmerge;
    mountainRiverCharacterMesh.rotation.y = playerMesh.rotation.y;
    mountainRiverCharacter.update(elapsedTime, isMoving, isRunning);

    // Update worker animation
    if (isMoving) {
        playWorkerAction(isRunning ? 'Run' : 'Walk');
    } else {
        playWorkerAction('Idle');
    }
    worker.update(delta);

    // The editor rig is updated by SceneEditor. Gameplay's follow camera and
    // OrbitControls remain dormant and unchanged for the whole edit session.
    if (!editorCapturesInput) {
        followCamera.update(delta, playerMotion.velocity);
        controls.update();
        gppTestingVideoSystem?.fitScreenToViewport(camera);
    }

    updateCowHealthIndicators(renderCamera);
    worldStatusIndicators.update(renderCamera, playerMesh.position, {
        enabled: Boolean(
            gameShell?.started
            && !gameShell.loading
            && !gameShell.capturesInput()
            && !interiorTransition?.locked
        ),
    });

    updateDirectionalShadow(delta, playerMesh.position);

    if (touchControls) touchControls.setItemMode(isDebugMode && !!sceneEditor?.isItemMode());

    const renderInterval = activeGraphicsProfile.targetFps > 0
        ? 1 / activeGraphicsProfile.targetFps
        : 0;
    const shouldRender = renderInterval === 0 ||
        renderElapsedTime - lastGraphicsRenderTime >= renderInterval * 0.9;
    if (shouldRender) {
        adaptiveStylization.render(scene, renderCamera);
        billboardSystem?.renderOverlay(renderCamera, playerMesh.position);
        lastGraphicsRenderTime = renderElapsedTime;
    }

    if (isDebugMode && shouldRender) {
        if (stats) stats.update();
        perfStats.draws = renderer.info.render.calls;
        perfStats.triangles = renderer.info.render.triangles;
        perfStats.geometries = renderer.info.memory.geometries;
        perfStats.textures = renderer.info.memory.textures;
    }
}

if (IS_TOUCH) {
    touchControls = createTouchControls({
        showDebugTools: graphicsQueryParams.get('debug') === '1',
        onDebugToggle: () => toggleDebugMode(),
        onTransformMode: (mode) => {
            if (sceneEditor?.isItemMode()) sceneEditor.setTransformMode(mode);
            else transformControl.setMode(mode);
        },
        onPrintPosition: () => printPlayerPosition(),
    });
    window.__farmTouch = touchControls;
    syncGameplayInputAvailability();
}

// Start the animation loop
animate();

// Handle window resize (and mobile orientation / browser-chrome changes)
function handleViewportResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    editorViewport.resize(window.innerWidth, window.innerHeight);
    renderer.setSize(window.innerWidth, window.innerHeight);
    billboardSystem?.resize(window.innerWidth, window.innerHeight);
    applyGraphicsPixelRatio();
}
if (IS_TOUCH) {
    onViewportChange(handleViewportResize);
} else {
    window.addEventListener('resize', handleViewportResize);
}

// Debug Mode Selection & Transform
window.addEventListener('dblclick', (event) => {
    if (capturesGameplayInput()) return;
    if (!window.animalEditParams || !window.animalEditParams.enableEdit) return;

    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(mouse, camera);

    // Only allow editing chickens as requested
    const animalMeshes = activeAnimals.filter(a => a.mesh.userData.isChicken).map(a => a.mesh);
    // recursive=true to detect clicks on animal sub-meshes
    const intersects = raycaster.intersectObjects(animalMeshes, true);

    if (intersects.length > 0) {
        let object = intersects[0].object;
        // Find the root of the cow instance
        while (object.parent && object.parent !== scene) {
            object = object.parent;
        }
        transformControl.attach(object);
    } else {
        transformControl.detach();
    }
});

function printPlayerPosition() {
    const pos = playerMesh.position;
    const posString = `new THREE.Vector3(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}),`;
    console.log(posString);
    const hud = document.getElementById('weather-hud');
    if (hud) {
        const oldText = hud.innerText;
        hud.style.display = 'block';
        hud.innerText = `Copied to console: ${posString}`;
        setTimeout(() => { hud.innerText = oldText; }, 2000);
    }
}

window.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || isEditingText(event.target)) return;
    // Debug toggle: Shift + G
    if (event.shiftKey && event.key.toLowerCase() === 'g') {
        if (event.repeat || gameShell?.capturesInput() || avatarCustomizer?.isOpen) return;
        event.preventDefault();
        toggleDebugMode();
        return;
    }
    if (capturesGameplayInput()) return;

    switch (event.key.toLowerCase()) {
        case 't':
            if (sceneEditor?.isItemMode()) sceneEditor.setTransformMode('translate');
            else transformControl.setMode('translate');
            break;
        case 'r':
            if (sceneEditor?.isItemMode()) sceneEditor.setTransformMode('rotate');
            else transformControl.setMode('rotate');
            break;
        case 's':
            if (sceneEditor?.isItemMode()) sceneEditor.setTransformMode('scale');
            else transformControl.setMode('scale');
            break;
        case 'p':
            printPlayerPosition();
            break;
        case 'b':
            if (event.repeat || sceneEditor?.capturesInput()) break;
            if (buddyController.mode === BUDDY_MODES.WAIT) setBuddyFollow();
            else setBuddyWait();
            break;
    }
});

function spawnOptimizedGrass(parent, grassTexture, totalTufts = 2000) {
    // 1. Create a more detailed cross-plane geometry with height segments for bending
    const p1 = new THREE.PlaneGeometry(0.5, 0.5, 1, 4);
    p1.translate(0, 0.25, 0); // Shift pivot so base is at y=0
    const p2 = p1.clone().rotateY(Math.PI / 2);
    const p3 = p1.clone().rotateY(Math.PI / 4);
    const p4 = p1.clone().rotateY(-Math.PI / 4);
    const grassGeometry = BufferGeometryUtils.mergeGeometries([p1, p2, p3, p4]);

    // 2. Create a standard material with lighting support and wind animation
    const grassMaterial = new THREE.MeshStandardMaterial({
        map: grassTexture,
        alphaTest: 0.5, // Cuts out transparent edges cleanly
        side: THREE.DoubleSide,
        roughness: 0.8,
        metalness: 0.1
    });

    // Inject wind animation into the vertex shader
    grassMaterial.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = grassUniforms.uTime;
        shader.vertexShader = `
            uniform float uTime;
            ${shader.vertexShader}
        `.replace(
            `#include <begin_vertex>`,
            `
            #include <begin_vertex>
            // Wind sway effect based on position
            float sway = sin(uTime * 2.0 + instanceMatrix[3][0] * 0.5 + instanceMatrix[3][2] * 0.5) * 0.1;
            // The higher the vertex (position.y), the more it sways
            transformed.x += sway * pow(position.y, 1.5) * 4.0;
            transformed.z += sway * pow(position.y, 1.5) * 4.0;
            `
        );
    };

    // 3. Create the Instanced Mesh container (Geometry, Material, Max Count)
    const grassInstance = new THREE.InstancedMesh(grassGeometry, grassMaterial, totalTufts);
    // Thousands of alpha-cutout blades are disproportionately expensive in the
    // shadow pass and add little readable detail at this scale.
    grassInstance.castShadow = false;
    grassInstance.receiveShadow = true;

    // Dummy object used to calculate positions mathematically
    const dummy = new THREE.Object3D();

    for (let i = 0; i < totalTufts; i++) {
        // Distribute within your farm's boundary coordinates (e.g., -25 to 25)
        const x = (Math.random() - 0.5) * 50;
        const z = (Math.random() - 0.5) * 50;
        const y = 0.0; // on the flat terrain floor mesh

        dummy.position.set(x, y, z);

        // Give each grass tuft a slightly randomized height scale so it looks natural
        const randomScale = 0.7 + Math.random() * 0.6;
        dummy.scale.set(randomScale, randomScale, randomScale);

        // Randomly rotate around the Y axis so they don't look perfectly uniform
        dummy.rotation.y = Math.random() * Math.PI;

        // Save the mathematical matrix to the GPU instance array
        dummy.updateMatrix();
        grassInstance.setMatrixAt(i, dummy.matrix);
    }

    // Tell the GPU the matrices are ready to be uploaded to VRAM
    grassInstance.instanceMatrix.needsUpdate = true;

    parent.add(grassInstance);
}

function spawnLowPolyHill(parent) {
    // 1. Procedural Low-Poly Terrain
    // We use a relatively low segment count (40x40 = 1600 polys) to keep it light for Android
    const terrainGeo = new THREE.PlaneGeometry(120, 120, 40, 40);
    terrainGeo.rotateX(-Math.PI / 2);

    const posAttribute = terrainGeo.attributes.position;
    for (let i = 0; i < posAttribute.count; i++) {
        const x = posAttribute.getX(i);
        const z = posAttribute.getZ(i);

        const distFromCenter = Math.abs(x);

        // Leave the center flat for the road
        if (distFromCenter > 6) {
            // Math-based procedural hills
            let height = (distFromCenter - 6) * 0.4;
            height += Math.sin(x * 0.15) * 3;
            height += Math.cos(z * 0.15) * 3;
            height += (Math.random() - 0.5) * 1.5; // Adding roughness
            posAttribute.setY(i, Math.max(0, height));
        } else {
            // Very slight noise for the road itself so it isn't perfectly flat
            posAttribute.setY(i, (Math.random() - 0.5) * 0.2);
        }
    }

    // Crucial for flat shading lighting to work properly
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
        color: 0x5a8a5a,
        flatShading: true,
        roughness: 0.9,
        metalness: 0.0
    });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = true;
    parent.add(terrain);

    // 2. The Road
    // Very lightweight 2-polygon plane
    const roadGeo = new THREE.PlaneGeometry(12, 120);
    roadGeo.rotateX(-Math.PI / 2);
    roadGeo.translate(0, 0.2, 0); // Lift slightly to avoid z-fighting

    const roadMat = new THREE.MeshStandardMaterial({
        color: 0x444444,
        roughness: 0.8,
        metalness: 0.1
    });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.receiveShadow = true;
    parent.add(road);

    // 3. Side Rocks (InstancedMesh for single draw call on Android)
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
        color: 0x777777,
        flatShading: true,
        roughness: 0.9
    });

    const numRocks = 150;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, numRocks);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < numRocks; i++) {
        // Spawn rocks on either side of the road
        const side = Math.random() > 0.5 ? 1 : -1;
        const rx = (7 + Math.random() * 50) * side;
        const rz = (Math.random() - 0.5) * 120;

        // Approximate the height of the terrain at this point
        const distFromCenter = Math.abs(rx);
        let ry = (distFromCenter - 6) * 0.4 + Math.sin(rx * 0.15) * 3 + Math.cos(rz * 0.15) * 3;
        ry = Math.max(0, ry) - 0.5; // sink into ground slightly

        dummy.position.set(rx, ry, rz);

        const scale = 0.5 + Math.random() * 2.5;
        dummy.scale.set(scale, scale, scale);

        dummy.rotation.set(
            Math.random() * Math.PI,
            Math.random() * Math.PI,
            Math.random() * Math.PI
        );

        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
    }

    rockInst.instanceMatrix.needsUpdate = true;
    parent.add(rockInst);
}

function spawnSmallHillBase(parent) {
    // 1. The Hill (Mound)
    // Tapered cylinder for the base. Top radius=5 for the house, bottom radius=12, height=6.
    const hillGeo = new THREE.CylinderGeometry(5, 12, 6, 16, 4);
    hillGeo.translate(0, 3, 0); // Base at y=0, top plateau at y=6

    // Displace vertices for organic low-poly look
    const posAttribute = hillGeo.attributes.position;
    for (let i = 0; i < posAttribute.count; i++) {
        const x = posAttribute.getX(i);
        const y = posAttribute.getY(i);
        const z = posAttribute.getZ(i);

        // Keep the top plateau mostly flat for the house
        if (y > 5.5) {
            posAttribute.setY(i, y + (Math.random() - 0.5) * 0.2);
        } else if (y > 0.5) {
            // Displace the sides
            posAttribute.setX(i, x + (Math.random() - 0.5) * 1.5);
            posAttribute.setZ(i, z + (Math.random() - 0.5) * 1.5);
            posAttribute.setY(i, y + (Math.random() - 0.5) * 0.8);
        }
    }
    hillGeo.computeVertexNormals();

    const hillMat = new THREE.MeshStandardMaterial({
        color: 0x5a8a5a,
        flatShading: true,
        roughness: 0.9,
        metalness: 0.0
    });
    const hill = new THREE.Mesh(hillGeo, hillMat);
    hill.receiveShadow = true;
    hill.castShadow = true;
    parent.add(hill);

    // 2. The Stone Steps (Path winding up)
    // 6-sided cylinder looks like a nice low-poly stone
    const stepGeo = new THREE.CylinderGeometry(1.2, 1.2, 0.4, 6);
    const stepMat = new THREE.MeshStandardMaterial({
        color: 0x88929e,
        flatShading: true,
        roughness: 0.8,
        metalness: 0.1
    });

    const numSteps = 15;
    const stepInst = new THREE.InstancedMesh(stepGeo, stepMat, numSteps);
    stepInst.castShadow = true;
    stepInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < numSteps; i++) {
        const t = i / (numSteps - 1); // 0 to 1 (bottom to top)

        // Winding path math: Angle goes from -PI/2 to PI/2 wrapping around the front
        const angle = -Math.PI / 2 + t * Math.PI;
        // Radius decreases as it goes up the hill
        const radius = 12 * (1 - t) + 5 * t + 0.5;

        const sx = Math.cos(angle) * radius;
        const sz = Math.sin(angle) * radius;
        const sy = t * 6 + 0.2; // Height goes from 0 to 6

        dummy.position.set(sx, sy, sz);

        // Flatten the steps a bit for walking
        dummy.scale.set(1.5, 0.5, 1.2);

        // Rotate steps to follow the path and sit flat
        dummy.rotation.set(
            (Math.random() - 0.5) * 0.2, // slight tilt
            -angle, // point towards center
            (Math.random() - 0.5) * 0.2
        );

        dummy.updateMatrix();
        stepInst.setMatrixAt(i, dummy.matrix);
    }
    stepInst.instanceMatrix.needsUpdate = true;
    parent.add(stepInst);

    // 3. Large Rocks Around the Hill (Like the reference image)
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
        color: 0x6a707a,
        flatShading: true,
        roughness: 0.9,
        metalness: 0.1
    });

    const numRocks = 25;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, numRocks);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;

    for (let i = 0; i < numRocks; i++) {
        const angle = Math.random() * Math.PI * 2;
        // Cluster some rocks at the base, some halfway up
        const isBase = Math.random() > 0.4;
        const radius = isBase ? 11 + Math.random() * 3 : 7 + Math.random() * 3;
        const ry = isBase ? (Math.random() - 0.5) * 1.5 : 2 + Math.random() * 2.5;

        const rx = Math.cos(angle) * radius;
        const rz = Math.sin(angle) * radius;

        dummy.position.set(rx, ry, rz);

        // Make them chunky and irregular
        const s = isBase ? 1.5 + Math.random() * 2.5 : 1 + Math.random() * 1.5;
        dummy.scale.set(s, s + Math.random(), s);

        dummy.rotation.set(
            Math.random() * Math.PI,
            Math.random() * Math.PI,
            Math.random() * Math.PI
        );

        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    parent.add(rockInst);

    // 4. A larger base ground platform so it's not floating in nothing
    const groundGeo = new THREE.CylinderGeometry(22, 22, 0.5, 16);
    groundGeo.translate(0, -0.25, 0);
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x4a7c59, flatShading: true });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    parent.add(ground);
}

// --- GLTF EXPORT LOGIC ---
function exportGLTF(input, filename = 'scene-edited.glb', onComplete = () => {}) {
    const gltfExporter = new GLTFExporter();
    let finished = false;
    const finish = () => {
        if (finished) return;
        finished = true;
        onComplete();
    };

    try {
        gltfExporter.parse(
            input,
            function (result) {
                try {
                    if (result instanceof ArrayBuffer) {
                        saveArrayBuffer(result, filename);
                    } else {
                        const output = JSON.stringify(result, null, 2);
                        saveString(output, filename.replace(/\.glb$/i, '.gltf'));
                    }
                } finally {
                    finish();
                }
            },
            function (error) {
                console.error('An error happened during parsing', error);
                alert('Error exporting scene. See console.');
                finish();
            },
            { binary: true },
        );
    } catch (error) {
        console.error('An error happened while starting the export', error);
        alert('Error exporting scene. See console.');
        finish();
    }
}

function save(blob, filename) {
    const link = document.createElement('a');
    link.style.display = 'none';
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

function saveArrayBuffer(buffer, filename) {
    save(new Blob([buffer], { type: 'application/octet-stream' }), filename);
}

function saveString(text, filename) {
    save(new Blob([text], { type: 'text/plain' }), filename);
}

function spawnWaterPondTest(parent) {
    // 1. Basin Terrain (Sandy/Rocky Lake Bed)
    // We use a decent segment count for procedural hills
    const terrainGeo = new THREE.PlaneGeometry(100, 100, 40, 40);
    terrainGeo.rotateX(-Math.PI / 2);
    const posAttr = terrainGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const z = posAttr.getZ(i);
        const dist = Math.sqrt(x * x + z * z);

        // Basin shape: deeper in the center, rising at the edges
        let y = (dist - 20) * 0.3;
        y += Math.sin(x * 0.2) * 2.0 + Math.cos(z * 0.2) * 2.0;
        y += (Math.random() - 0.5) * 1.5; // low poly crunch
        // Cap the bottom depth
        y = Math.max(-4, y);
        posAttr.setY(i, y);
    }
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
        color: 0xc2a672, // Sandy beach color
        flatShading: true,
        roughness: 0.9,
    });
    const terrain = new THREE.Mesh(terrainGeo, terrainMat);
    terrain.receiveShadow = true;
    terrain.castShadow = true;
    parent.add(terrain);

    // 2. Dynamic Low-Poly Water Surface
    // Enough segments to show wave displacement
    const waterGeo = new THREE.PlaneGeometry(100, 100, 50, 50);
    waterGeo.rotateX(-Math.PI / 2);

    const waterMat = new THREE.MeshStandardMaterial({
        color: 0x1da2d8,
        transparent: true,
        opacity: 0.8,
        flatShading: true, // Crucial! Gives the faceted low-poly water look automatically
        roughness: 0.1,
        metalness: 0.4
    });

    waterMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = waterUniforms.uTime;
        shader.vertexShader = `
            uniform float uTime;
            ${shader.vertexShader}
        `.replace(
            `#include <begin_vertex>`,
            `
            #include <begin_vertex>
            // Generate chunky, rolling waves
            float wave = sin(position.x * 0.3 + uTime * 2.0) * 0.6;
            wave += cos(position.z * 0.4 - uTime * 1.5) * 0.6;
            // Add some erratic secondary noise
            wave += sin((position.x + position.z) * 0.8 + uTime) * 0.3;
            transformed.y += wave;
            `
        );
    };

    const water = new THREE.Mesh(waterGeo, waterMat);
    water.position.y = -1.0; // Water level slightly below the outer terrain rim
    water.receiveShadow = true;
    water.userData.ignoreCollision = true; // Ignore raycaster collision so we walk on the lake bed
    parent.add(water);

    // 3. Scattered Low-Poly Rocks
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
        color: 0x6a707a,
        flatShading: true,
        roughness: 0.8
    });

    const numRocks = 60;
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, numRocks);
    rockInst.castShadow = true;
    rockInst.receiveShadow = true;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < numRocks; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = Math.random() * 45;
        const rx = Math.cos(angle) * radius;
        const rz = Math.sin(angle) * radius;

        // Find terrain height at this rough point to place rock
        const dist = Math.sqrt(rx * rx + rz * rz);
        let ry = (dist - 20) * 0.3 + Math.sin(rx * 0.2) * 2.0 + Math.cos(rz * 0.2) * 2.0;
        ry = Math.max(-4, ry);

        dummy.position.set(rx, ry - 0.5, rz);

        const scale = 1.5 + Math.random() * 3.5;
        dummy.scale.set(scale, scale * (1 + Math.random()), scale);

        dummy.rotation.set(
            Math.random() * Math.PI,
            Math.random() * Math.PI,
            Math.random() * Math.PI
        );

        dummy.updateMatrix();
        rockInst.setMatrixAt(i, dummy.matrix);
    }
    rockInst.instanceMatrix.needsUpdate = true;
    parent.add(rockInst);
}

function spawnOriginalSceneWater(parent) {
    // Hide the static blue cylinder from the original map
    parent.traverse((child) => {
        if (child.isMesh && child.name === 'Cylinder') {
            child.visible = false;
        }
    });

    // Create a 140x140 plane (diameter needed for scale 68.13)
    const waterGeo = new THREE.PlaneGeometry(140, 140, 60, 60);
    waterGeo.rotateX(-Math.PI / 2);

    const waterMat = new THREE.MeshStandardMaterial({
        color: 0x1da2d8,
        transparent: true,
        opacity: 0.8,
        flatShading: true,
        roughness: 0.1,
        metalness: 0.4
    });

    waterMat.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = waterUniforms.uTime;
        shader.vertexShader = `
            uniform float uTime;
            varying vec3 vLocalPos;
            ${shader.vertexShader}
        `.replace(
            `#include <begin_vertex>`,
            `
            #include <begin_vertex>
            vLocalPos = position;
            
            float w = sin(position.x * 0.3 + uTime * 2.0);
            w += cos(position.z * 0.4 - uTime * 1.5);
            w += sin((position.x + position.z) * 0.8 + uTime);
            
            // Keep water completely flat at the base, only rise up for the wave peaks
            float wave = max(0.0, w - 1.0) * 0.8;
            
            // Taper the waves at the edges of the cylinder radius (~68.13)
            float dist = length(position.xz);
            float mask = 1.0 - smoothstep(60.0, 68.13, dist);
            
            transformed.y += wave * mask;
            `
        );

        shader.fragmentShader = `
            varying vec3 vLocalPos;
            ${shader.fragmentShader}
        `.replace(
            `#include <map_fragment>`,
            `
            #include <map_fragment>
            // Mask into a perfect circle matching the cylinder radius
            float distCenter = length(vLocalPos.xz);
            if (distCenter > 68.13) discard;
            `
        );
    };

    const water = new THREE.Mesh(waterGeo, waterMat);
    // Position it at 5cm exactly at the cylinder's world coordinates
    water.position.set(201.811, 0.05, 127.134);
    water.receiveShadow = true;
    water.userData.ignoreCollision = true; // Walk on the real floor
    parent.add(water);
}

function spawnOriginalSceneCrops(parent) {
    disposeOriginalSceneCrops();
    const findCropPlane = (name) => {
        const exact = parent.getObjectByName(name);
        if (exact?.isMesh) return exact;
        let fallback = null;
        parent.traverse((child) => {
            if (
                !fallback &&
                child.isMesh &&
                child.name.includes(name) &&
                !child.name.toLowerCase().includes('grassalpha')
            ) {
                fallback = child;
            }
        });
        return fallback;
    };

    let wheatPlane = findCropPlane('Plane012');
    let canePlane = findCropPlane('Plane013');
    let farm3Plane = findCropPlane('Plane011');
    const cylinder = parent.getObjectByName('Cylinder001') ?? null;

    // Fallback if planes not found by name
    if (!wheatPlane || !canePlane || !farm3Plane) {
        parent.traverse((child) => {
            if (!child.isMesh) return;
            const wPos = new THREE.Vector3();
            child.getWorldPosition(wPos);
            if (!wheatPlane && wPos.distanceTo(new THREE.Vector3(336, 0.162, -292)) < 10) {
                wheatPlane = child;
            }
            if (!canePlane && wPos.distanceTo(new THREE.Vector3(336, 0.162, -212)) < 5) {
                canePlane = child;
            }
            if (!farm3Plane && wPos.distanceTo(new THREE.Vector3(230, 0.162, -217)) < 5) {
                farm3Plane = child;
            }
        });
    }

    // Replace the GLB's bright flat field colors with crop-specific tilled
    // ground. These are deterministic CanvasTextures, so they add no network
    // request and remain portable when the edited scene is exported.
    const maxAnisotropy = Math.min(
        renderer.capabilities.getMaxAnisotropy(),
        activeGraphicsProfile.maxAnisotropy,
    );
    applyCropGroundMaterial(farm3Plane, 'rice', maxAnisotropy);
    applyCropGroundMaterial(wheatPlane, 'wheat', maxAnisotropy);
    applyCropGroundMaterial(canePlane, 'sugarcane', maxAnisotropy);

    // These thin field pads sit 16 cm above the continuous Ground mesh. Their
    // exposed triangle edges make the capsule behave as though it has hit an
    // invisible rounded wall when crossing between adjacent farms. Keep the
    // textured pads as visual overlays and use Ground as the uninterrupted
    // walkable surface below them.
    [farm3Plane, wheatPlane, canePlane].forEach((plane) => {
        if (!plane) return;
        plane.userData.ignoreCollision = true;
        plane.userData.collisionRole = 'visual-ground-overlay';
    });

    // Helper to generate the crop InstancedMesh
    function buildFarmOnPlane(type, color1, color2, planeMesh, heightScale, excludeObj) {
        if (!planeMesh) return;

        // --- 1. Canvas Texture Generation ---
        const canvas = document.createElement('canvas');
        canvas.width = 128; canvas.height = 128;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, 128, 128);

        for (let i = 0; i < 15; i++) {
            let bx = type === 'wheat' ? 64 : Math.random() * 120 + 4;
            let by = 128;
            let h = 40 + Math.random() * 80;
            let tx = type === 'wheat' ? 64 + (Math.random() - 0.5) * 80 : bx + (Math.random() - 0.5) * 30;
            let ty = 128 - h;

            if (type === 'wheat') {
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.quadraticCurveTo(bx, ty, tx, ty); // simple stalk
                ctx.lineWidth = 3;
                ctx.strokeStyle = i % 2 === 0 ? color1 : color2;
                ctx.stroke();

                // Ear of wheat (grain heads)
                ctx.fillStyle = i % 2 === 0 ? color1 : color2;
                for (let e = 0; e < 6; e++) {
                    let ey = ty + e * 4;
                    let ex = tx + (bx - tx) * (e * 4 / h);
                    ctx.beginPath();
                    ctx.ellipse(ex - 3, ey, 2, 4, Math.PI / 4, 0, Math.PI * 2);
                    ctx.ellipse(ex + 3, ey, 2, 4, -Math.PI / 4, 0, Math.PI * 2);
                    ctx.fill();
                }
            } else if (type === 'sugarcane') {
                // Thick straight stalks (Yellowish green base)
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.lineTo(bx, ty);
                ctx.lineWidth = 6;
                ctx.strokeStyle = '#b5d342';
                ctx.stroke();

                // Joints (bamboo-like)
                ctx.strokeStyle = color2;
                ctx.lineWidth = 2;
                for (let j = 1; j < 5; j++) {
                    let jy = by - j * (h / 5);
                    ctx.beginPath(); ctx.moveTo(bx - 4, jy); ctx.lineTo(bx + 4, jy); ctx.stroke();
                }

                // Long, thin, broad leaves at top (Green)
                ctx.fillStyle = color1;
                ctx.beginPath(); ctx.moveTo(bx, ty);
                ctx.quadraticCurveTo(bx - 30, ty - 30, bx - 45, ty + 5);
                ctx.quadraticCurveTo(bx - 20, ty - 10, bx, ty);
                ctx.fill();
                ctx.beginPath(); ctx.moveTo(bx, ty);
                ctx.quadraticCurveTo(bx + 30, ty - 30, bx + 45, ty + 5);
                ctx.quadraticCurveTo(bx + 20, ty - 10, bx, ty);
                ctx.fill();
            } else {
                // Generic Grass / Basic Crop
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.quadraticCurveTo(bx, ty + 20, tx, ty);
                ctx.lineWidth = 2;
                ctx.strokeStyle = i % 2 === 0 ? color1 : color2;
                ctx.stroke();
            }
        }

        const cropTexture = new THREE.CanvasTexture(canvas);
        cropTexture.colorSpace = THREE.SRGBColorSpace;

        // Extract the authored field size and preserve world-space bounds for
        // gameplay systems that already consume window.farmBounds.
        const planePos = new THREE.Vector3();
        planeMesh.getWorldPosition(planePos);
        const planeScale = new THREE.Vector3();
        planeMesh.getWorldScale(planeScale);

        // Some planes use scale.z for depth, some use scale.y if rotated
        const width = planeScale.x;
        const depth = planeScale.z === 1.0 ? planeScale.y : planeScale.z;

        // Crop instances live in the environment root's local coordinates.
        // This remains correct if the loaded GLB root is transformed later.
        const fieldCenter = parent.worldToLocal(planePos.clone());
        let exclusion = null;
        if (excludeObj) {
            const exPos = new THREE.Vector3();
            excludeObj.getWorldPosition(exPos);
            parent.worldToLocal(exPos);
            const exScale = new THREE.Vector3();
            excludeObj.getWorldScale(exScale);
            exclusion = {
                x: exPos.x,
                z: exPos.z,
                radius: Math.max(exScale.x, exScale.z) * 1.1,
            };
        }

        const defaultDensity = {
            rice: 15,
            wheat: 12,
            sugarcane: 1,
        }[type] ?? 1;
        const populations = cropPopulationForProfile(activeGraphicsProfile);
        const cropField = new ChunkedCropField({
            root: parent,
            type,
            texture: cropTexture,
            center: fieldCenter,
            width,
            depth,
            heightScale,
            exclusion,
            timeUniform: grassUniforms.uTime,
            profileId: activeGraphicsProfile.id,
            populationCap: populations[type] ?? Math.round(populations.total / 3),
            defaultDensity,
            chunkSize: 18,
        });
        originalSceneCropFields.set(type, cropField);

        const updateLayout = (
            widthScale,
            depthScale,
            offsetX,
            offsetZ,
            densityScale = defaultDensity,
        ) => {
            cropField.updateLayout(
                widthScale,
                depthScale,
                offsetX,
                offsetZ,
                densityScale,
            );
            camera.getWorldPosition(cropLodCameraPosition);
            cropField.updateLod(cropLodCameraPosition, { force: true });
        };

        const groundMap = planeMesh.material?.map;
        return {
            planePos,
            width,
            depth,
            updateLayout,
            renderer: cropField,
            ground: {
                kind: planeMesh.userData.cropGroundType ?? null,
                material: planeMesh.material?.name ?? null,
                texture: groundMap?.name ?? null,
                repeat: groundMap?.repeat?.toArray() ?? null,
            },
        }; // Return bounds for cow spawning, adjustments, and debug inspection.
    }

    window.farmBounds = {};

    // Build Farm 3 rice crop on Plane011.
    const farm3Bounds = buildFarmOnPlane('rice', '#7db543', '#c1ad45', farm3Plane, 1.0, null);
    if (farm3Bounds) {
        farm3Bounds.updateLayout(1.9, 1.9, 0, 0, 15);
        window.farmBounds['Farm 3 (Rice)'] = farm3Bounds;
    }

    // Build Wheat on Plane012 (Exclude Cylinder001)
    const wheatBounds = buildFarmOnPlane('wheat', '#e8ca46', '#c9a320', wheatPlane, 1.0, cylinder);
    if (wheatBounds) {
        wheatBounds.updateLayout(1.8, 1.9, 0, 0, 12);
        window.farmBounds['Farm 4 (Wheat)'] = wheatBounds;
    }

    // Build Sugarcane on Plane013
    const caneBounds = buildFarmOnPlane('sugarcane', '#2d5e23', '#47823b', canePlane, 2.5, null);
    if (caneBounds) {
        caneBounds.updateLayout(1.75, 1.9, 0, 0, 1.0);
        window.farmBounds['Farm 4 (Sugarcane)'] = caneBounds;
    }

    // Update debug div if it exists and debug mode is active
    const boundsDiv = document.getElementById('farm-bounds-debug');
    if (boundsDiv && isDebugMode) {
        let html = '<b>Farm Boundaries:</b><br/>';
        for (let key in window.farmBounds) {
            const b = window.farmBounds[key];
            let activeW = b.width;
            let activeD = b.depth;
            if (key.includes('3')) { activeW *= 1.9; activeD *= 1.9; }
            if (key.includes('Wheat')) { activeW *= 1.8; activeD *= 1.9; }
            if (key.includes('Sugarcane')) { activeW *= 1.75; activeD *= 1.9; }
            html += `${key}: Width ${activeW.toFixed(2)} x Length ${activeD.toFixed(2)}<br/>`;
        }
        boundsDiv.innerHTML = html;
    }

    // --- 4. Spawn Cows in Farm 3 ---
    if (farm3Bounds) {
        const pastureHalfWidth = farm3Bounds.width * 1.9 * 0.45;
        const pastureHalfDepth = farm3Bounds.depth * 1.9 * 0.45;
        farmLifeDirector?.setHabitat('cowPasture', {
            type: 'rect',
            x: farm3Bounds.planePos.x,
            z: farm3Bounds.planePos.z,
            halfWidth: pastureHalfWidth,
            halfDepth: pastureHalfDepth,
        });

        const cowPositions = [];
        const herd = [
            ...Array.from({ length: 7 }, () => ({ species: 'cow', clearance: 6 })),
            { species: 'calf', clearance: 4.5 },
            { species: 'calf', clearance: 4.5 },
        ];
        for (const herdMember of herd) {
            let cx, cz;
            let valid = false;
            // Try up to 20 times to find a non-overlapping position
            for (let attempt = 0; attempt < 20; attempt++) {
                cx = farm3Bounds.planePos.x + (Math.random() - 0.5) * farm3Bounds.width * 1.9 * 0.8;
                cz = farm3Bounds.planePos.z + (Math.random() - 0.5) * farm3Bounds.depth * 1.9 * 0.8;
                valid = true;

                if (valid) {
                    for (let prev of cowPositions) {
                        if (Math.hypot(cx - prev.x, cz - prev.z) < herdMember.clearance) {
                            valid = false;
                            break;
                        }
                    }
                }

                if (valid) break;
            }

            if (valid) {
                cowPositions.push({ x: cx, z: cz });
                spawnCow(
                    parent,
                    new THREE.Vector3(cx, farm3Bounds.planePos.y, cz),
                    null,
                    0,
                    0,
                    { species: herdMember.species },
                );
            }
        }

        const caretakerX = farm3Bounds.planePos.x - pastureHalfWidth + 3.2;
        const caretakerZ = farm3Bounds.planePos.z;
        farmLifeDirector?.addFarmer({
            role: 'caretaker',
            position: new THREE.Vector3(
                caretakerX,
                groundYUnder(parent, caretakerX, caretakerZ, farm3Bounds.planePos.y),
                caretakerZ,
            ),
            habitatId: 'cowPasture',
            colors: { shirt: 0x6c9147, overall: 0x3d6192, cap: 0x4c7d38 },
            speed: 1.15,
        });
    }
}

function spawnCropFarmTest(parent) {
    // 1. Dirt Ground Plane
    const groundGeo = new THREE.PlaneGeometry(100, 100);
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 0.9 });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.receiveShadow = true;
    parent.add(groundMesh);

    // 2. Helper function to create an InstancedMesh for a specific crop type
    function createCropField(type, color1, color2, xOffset, zOffset, count, heightScale = 1.0) {
        const canvas = document.createElement('canvas');
        canvas.width = 128; canvas.height = 128;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, 128, 128);

        // Draw customized stalks for this crop type
        for (let i = 0; i < 15; i++) {
            // For wheat, they all diverge from the exact center (64)
            let bx = type === 'wheat' ? 64 : Math.random() * 120 + 4;
            let by = 128;
            let h = 40 + Math.random() * 80;
            // Wheat fans out widely since they start from one point
            let tx = type === 'wheat' ? 64 + (Math.random() - 0.5) * 80 : bx + (Math.random() - 0.5) * 30;
            let ty = 128 - h;

            if (type === 'wheat') {
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.quadraticCurveTo(bx, ty, tx, ty); // simple stalk
                ctx.lineWidth = 3;
                ctx.strokeStyle = i % 2 === 0 ? color1 : color2;
                ctx.stroke();

                // Ear of wheat (grain heads)
                ctx.fillStyle = i % 2 === 0 ? color1 : color2;
                for (let e = 0; e < 6; e++) {
                    let ey = ty + e * 4;
                    let ex = tx + (bx - tx) * (e * 4 / h);
                    ctx.beginPath();
                    ctx.ellipse(ex - 3, ey, 2, 4, Math.PI / 4, 0, Math.PI * 2);
                    ctx.ellipse(ex + 3, ey, 2, 4, -Math.PI / 4, 0, Math.PI * 2);
                    ctx.fill();
                }
            } else if (type === 'sugarcane') {
                // Thick straight stalks (Yellowish green base)
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.lineTo(bx, ty);
                ctx.lineWidth = 6;
                ctx.strokeStyle = '#b5d342';
                ctx.stroke();

                // Joints (bamboo-like)
                ctx.strokeStyle = color2;
                ctx.lineWidth = 2;
                for (let j = 1; j < 5; j++) {
                    let jy = by - j * (h / 5);
                    ctx.beginPath(); ctx.moveTo(bx - 4, jy); ctx.lineTo(bx + 4, jy); ctx.stroke();
                }

                // Long, thin, broad leaves at top (Green)
                ctx.fillStyle = color1;
                // Left leaf
                ctx.beginPath(); ctx.moveTo(bx, ty);
                ctx.quadraticCurveTo(bx - 30, ty - 30, bx - 45, ty + 5);
                ctx.quadraticCurveTo(bx - 20, ty - 10, bx, ty);
                ctx.fill();
                // Right leaf
                ctx.beginPath(); ctx.moveTo(bx, ty);
                ctx.quadraticCurveTo(bx + 30, ty - 30, bx + 45, ty + 5);
                ctx.quadraticCurveTo(bx + 20, ty - 10, bx, ty);
                ctx.fill();
            } else if (type === 'maize') {
                // Stalk
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.lineTo(bx, ty);
                ctx.lineWidth = 5;
                ctx.strokeStyle = color1;
                ctx.stroke();

                // Leaves branching out all the way up
                ctx.fillStyle = color1;
                for (let l = 1; l < 4; l++) {
                    let ly = by - l * (h / 4);
                    let dir = l % 2 === 0 ? 1 : -1;
                    ctx.beginPath();
                    ctx.moveTo(bx, ly);
                    ctx.quadraticCurveTo(bx + 15 * dir, ly - 10, bx + 20 * dir, ly + 5);
                    ctx.lineTo(bx, ly);
                    ctx.fill();
                }

                // Corn cob in the middle
                ctx.fillStyle = '#ebd834'; // Bright Yellow
                let cobY = by - (h / 2);
                ctx.beginPath();
                ctx.ellipse(bx + 3, cobY, 4, 10, Math.PI / 8, 0, Math.PI * 2);
                ctx.fill();
            } else {
                // Rice / Generic grass
                ctx.beginPath();
                ctx.moveTo(bx, by);
                ctx.quadraticCurveTo(bx, ty + 20, tx, ty);
                ctx.lineWidth = 2;
                ctx.strokeStyle = color1;
                ctx.stroke();

                // Drooping seed clusters for rice
                ctx.fillStyle = color2;
                for (let s = 0; s < 5; s++) {
                    let sy = ty + s * 5;
                    let sx = tx + (bx - tx) * (s * 5 / h) + 3; // hanging to the side
                    ctx.beginPath();
                    ctx.arc(sx, sy, 2, 0, Math.PI * 2);
                    ctx.fill();
                }
            }
        }

        const cropTexture = new THREE.CanvasTexture(canvas);
        cropTexture.colorSpace = THREE.SRGBColorSpace;

        // Cross-plane geometry
        const p1 = new THREE.PlaneGeometry(1.0, 1.0, 1, 4);
        p1.translate(0, 0.5, 0); // pivot at base
        const p2 = p1.clone().rotateY(Math.PI / 2);
        const cropGeo = BufferGeometryUtils.mergeGeometries([p1, p2]);

        const cropMat = new THREE.MeshStandardMaterial({
            map: cropTexture,
            alphaTest: 0.5,
            side: THREE.DoubleSide,
            roughness: 0.8
        });

        // Add wind swaying shader
        cropMat.onBeforeCompile = (shader) => {
            shader.uniforms.uTime = grassUniforms.uTime;
            shader.vertexShader = `
                uniform float uTime;
                ${shader.vertexShader}
            `.replace(
                `#include <begin_vertex>`,
                `
                #include <begin_vertex>
                float sway = sin(uTime * 2.0 + instanceMatrix[3][0] * 0.5 + instanceMatrix[3][2] * 0.5) * 0.1;
                transformed.x += sway * pow(position.y, 1.5) * 0.25;
                transformed.z += sway * pow(position.y, 1.5) * 0.25;
                `
            );
        };

        const cropInstance = new THREE.InstancedMesh(cropGeo, cropMat, count);
        cropInstance.castShadow = false;
        cropInstance.receiveShadow = true;

        const dummy = new THREE.Object3D();

        // Spawn them in a grid-like patch
        if (type === 'wheat' || type === 'sugarcane') {
            const cols = Math.ceil(Math.sqrt(count));
            const rows = Math.ceil(count / cols);
            let i = 0;
            for (let r = 0; r < rows; r++) {
                for (let c = 0; c < cols; c++) {
                    if (i >= count) break;
                    // Grid spanning -10 to +10 (a 20x20 patch)
                    const lx = -10 + (c / (cols - 1)) * 20;
                    const lz = -10 + (r / (rows - 1)) * 20;

                    // Add minor jitter so rows don't look perfectly robotic
                    const jx = (Math.random() - 0.5) * 0.01;
                    const jz = (Math.random() - 0.5) * 0.01;

                    dummy.position.set(xOffset + lx + jx, 0, zOffset + lz + jz);
                    const randomScale = 0.7 + Math.random() * 0.5;
                    dummy.scale.set(randomScale, randomScale * heightScale, randomScale);

                    // For crops in rows, align them slightly but with some random variance
                    dummy.rotation.y = (Math.random() - 0.5) * Math.PI * 0.4;
                    dummy.updateMatrix();
                    cropInstance.setMatrixAt(i, dummy.matrix);
                    i++;
                }
            }
        } else {
            // Random scatter for others
            for (let i = 0; i < count; i++) {
                const lx = (Math.random() - 0.5) * 20;
                const lz = (Math.random() - 0.5) * 20;
                dummy.position.set(xOffset + lx, 0, zOffset + lz);

                const randomScale = 0.7 + Math.random() * 0.5;
                dummy.scale.set(randomScale, randomScale * heightScale, randomScale);
                dummy.rotation.y = Math.random() * Math.PI;
                dummy.updateMatrix();
                cropInstance.setMatrixAt(i, dummy.matrix);
            }
        }

        cropInstance.instanceMatrix.needsUpdate = true;
        parent.add(cropInstance);
    }

    // 3. Spawn the specific requested crops!

    //createCropField(type, color1, color2, xOffset, zOffset, count, heightScale = 1.0)


    // Wheat (Golden, normal height)
    createCropField('wheat', '#e8ca46', '#c9a320', -15, -15, 2500, 1.0);

    // Rice (Vibrant watery green, slightly shorter)
    createCropField('rice', '#7db543', '#5a8f27', 15, -15, 1000, 0.8);

    // Sugarcane (Thick dark green, very tall)
    createCropField('sugarcane', '#2d5e23', '#47823b', -15, 15, 500, 2.5);

    // Maize / Corn (Bright green and yellow, tall)
    createCropField('maize', '#32a852', '#ebd834', 15, 15, 1000, 1.8);
}
