# Three.js Farm Scene v3 — Architecture and Project Context

Last reviewed: **2026-07-28**

This is the maintained context checkpoint for the project. Read this file before making a feature change. It records what the current code actually does, how the folders are organized, where the important coordinates live, and which limitations are already known.

## 1. What the project is

The project is an interactive third-person farm sandbox rendered with Three.js. It is not yet a packaged game or a framework-based app. A single browser page loads a large scene orchestrator, which combines:

- selectable GLB environment maps;
- a custom capsule-versus-triangle character controller;
- a collision-aware buddy that can follow, wait, and guide across exterior and interior transitions;
- three code-built player appearances, including the Mountain River explorer, and procedural animation;
- animated GLB cows, hens, and a windmill;
- a day/night and weather system with optional live weather;
- GPU-driven river, waterfall water, crop, foliage, tornado, and ambient VFX systems;
- a lil-gui debug panel with scene-scoped item transforms, an integrated road builder, persistent authoring data, and non-destructive GLB export.

The current default environment is the low-poly farm GLB. The richer farm-specific augmentation path—river, fields, animals, PBR terrain replacement, and VFX—runs for the Original Main Map and Optimized Main Map presets.

## 2. Runtime and dependencies

- Entry page: `index.html`
- Application entry module: `src/main.js`
- Browser modules: Three.js `0.160.0` and lil-gui `0.19.1`, loaded from the unpkg import map in `index.html`
- Local Node dependency: Puppeteer `^25.3.0`, used only for browser smoke testing
- Local server: `scripts/dev-server.mjs`
- No bundler is currently used.

Because the import map points at unpkg, the first application load requires internet access. Models and textures are local under `public/assets/`. Live weather additionally calls Open-Meteo and requires browser geolocation permission.

## 3. Folder layout

```text
.
├── index.html                  Browser shell and import map
├── README.md                   Quick start and controls
├── implementation.md           This maintained context checkpoint
├── package.json
├── src/
│   ├── main.js                 Scene orchestration and remaining monolithic systems
│   ├── characters/
│   │   └── mountain-river-character.js  Third debug-selectable player visual
│   ├── config/
│   │   └── assets.js           All active asset URLs and scene preset identifiers
│   ├── core/
│   │   ├── buddy-controller.js Companion follow/guide state and movement
│   │   ├── graphics-quality.js Device detection and graphics preset budgets
│   │   └── collision.js        Static triangle collider and capsule controller
│   └── systems/
│       ├── crops/
│       │   ├── pumpkins.js
│       │   └── sunflowers.js
│       ├── environment/
│       │   ├── map-signposts.js
│       │   ├── mountain-river-scene.js
│       │   ├── mountain-river-water.js
│       │   ├── water-interaction.js
│       │   ├── river.js
│       │   ├── tornado.js
│       │   ├── vfx.js
│       │   └── weather.js
│       └── props/
│           └── windmills.js
├── public/assets/
│   ├── models/
│   │   ├── animals/
│   │   ├── environments/
│   │   └── props/
│   └── textures/
│       ├── animals/cow/
│       ├── road/
│       └── terrain/
├── scripts/                    Dev server and verification commands
├── tools/                      Standalone character authoring/viewer page
└── archive/                    Preserved prototypes, experiments, and old notes
```

`archive/` is intentionally outside the active runtime. Files there are reference material, not imports of the current app.

## 4. Boot and frame flow

### Boot sequence

1. `index.html` defines CDN module mappings and loads `src/main.js`.
2. `main.js` restores `farmGameState` from `localStorage` when available.
3. It creates the scene, camera, renderer, OrbitControls, TransformControls, lights, player visuals, collision controller, weather system, and global loaders.
4. Cow and hen templates begin loading in parallel.
5. `loadScene(DEFAULT_SCENE)` loads the low-poly farm map.
6. For a GLB map, materials are normalized, map-specific augmentation may be added, and `buildWorldCollider()` extracts static world-space triangles.
7. `animate()` starts the requestAnimationFrame loop.

### Per-frame order

The frame loop currently performs these responsibilities in one function:

1. update real-time or accelerated in-game time;
2. reposition the directional light as the sun;
3. update weather, sky, fog, precipitation, and lightning;
4. update river, crops, windmill animation, tornado, and VFX;
5. update the visible player animation;
6. advance animal mixers and AI state machines;
7. calculate camera-relative player movement and resolve capsule collision;
8. synchronize both player visual models;
9. perform third-person camera follow and camera collision avoidance;
10. update the buddy controller and its procedural animation;
11. render and refresh debug performance statistics.

This ordering matters. New per-frame systems should be inserted deliberately and should expose an `update(delta, elapsedTime)` style API instead of adding another independent animation loop.

`src/core/gameplay-activation.js` keeps gameplay work location-aware. Only the
director belonging to the active MCC, MPP, or DC interior can update. Exterior
site workflows run inside cached facility radii, while tankers, flatbeds, and
the DC courier remain active for the duration of a route so a quest cannot
freeze when it leaves its source facility. Farm-life AI runs only near its
authored habitats. Dynamic player collision uses the same environment mode,
vehicle centre-distance broad phases, and early exit after the first hit instead
of invoking every resolver. Facility streaming/LOD and reward proximity checks
run at 10 Hz; rendering, movement, door interaction, and active workflows keep
their normal cadence. `getGameplayActivationState()` exposes the live gates for
debugging.

## 5. Main modules and responsibilities

### `src/config/assets.js`

This is the source of truth for runtime file paths and environment selector values. Add or rename assets here first. The procedural environments use identifiers such as `procedural:water-pond-test` instead of pretending to be GLB files; this fixes the old Water Pond and Crop Farm selector mismatch.

### `src/core/collision.js`

- Extracts triangle data from visible collidable meshes in the current GLB root.
- Skips invisible nodes, `userData.ignoreCollision`, and InstancedMesh objects unless explicitly requested.
- Uses a uniform-grid broadphase and custom capsule/triangle narrow-phase math, with no BVH dependency.
- `CapsuleController` handles gravity, jumping, ceiling contacts, lateral sliding, slope classification, downhill snap, movement substeps, and a safety respawn below Y = -80.
- Current player capsule defaults: radius `0.4`, height `1.8`, center offset `1.0`.

### `src/core/player-motion.js`

Turns normalized camera-relative input into a persistent horizontal velocity. Acceleration, ground braking, air acceleration, and air drag are frame-rate independent; diagonal input is normalized so it is no faster than straight movement. It outputs a movement delta to the existing CapsuleController and does not replace gravity, jumping, slopes, or collision.

Default feel values are walk speed `10`, run multiplier `1.65`, acceleration `24`, braking `30`, air acceleration `8`, air drag `1.8`, and visual turn response `8`. Player motion is reset on scene changes and whenever an editor tool captures input.

### `src/core/follow-camera.js`

Owns the gameplay follow rig while preserving OrbitControls orientation. The focus point eases toward the player with velocity look-ahead, camera orbit input uses damping and reduced sensitivity, and the previous forced pitch has been removed. Camera collision snaps inward quickly but eases outward more slowly, avoiding the old abrupt zoom-out after passing an obstacle. Collision queries inspect only the current environment root.

The world/road editor bypasses the follow update and keeps its free orbit/pan/zoom camera unchanged. On returning to play, the rig synchronizes from the editor camera rather than jumping back to stale state.

### `src/core/buddy-controller.js`

Owns companion movement and state independently of the current visual model. It has `follow`, `wait`, and `guide` modes, uses its own `CapsuleController` against the active world collider, accelerates through `PlayerMotion`, waits when it gets too far ahead while guiding, and recovers if environment streaming or a doorway leaves it trapped. The buddy is suspended during interior enter/exit transitions and relocated beside the player when the active environment is ready.

`main.js` provides the current code-built visual, animation mixer, debug UI, and scripting helpers. Environment objects named `BUDDY_GUIDE_<label>` are discovered as guide anchors. Quest or interior-process code should call `buddyGuideToMarker('<label>')` rather than hard-coding coordinates. This keeps future authored buddy models, dialogue, and process logic separate from locomotion.

### `src/systems/environment/map-signposts.js`

Builds four physical roadside signposts at useful junctions in the saved road
network. Each post has a metal pole and multiple green, white-bordered arrow
boards labelled for MPP, MCC, Cold Storage, the city, waterfall, and relevant
crop farms. Every board is rotated in world space toward its destination.
Facility and waterfall positions come from authored scene anchors; crop and
city fallbacks reuse runtime placement coordinates already used elsewhere. The
signposts are visual-only, ignored by collision/editor selection, and disposed
with the current environment.

### `src/core/graphics-quality.js`

Defines Compatibility, Low-end, Mid-range, and High-end rendering budgets plus Auto detection. `main.js` applies the active budget to pixel ratio, render cadence, shadow quality, camera far plane, decorative VFX, vegetation count, animal animation/LOD floors, facility/interior LOD floors, and texture anisotropy. `WeatherSystem.setQuality()` independently scales the skydome, clouds, and precipitation draw ranges.

Directional shadows use a snapped player-centred orthographic camera instead
of covering the entire map: Mid-range covers 64 × 64 m at 12 shadow refreshes
per second and High-end covers 96 × 96 m at 20 refreshes per second. Shadow-map
auto-update is disabled, while the normal colour pass keeps the preset's full
render cadence. Grass, field crops, kitchen-garden crops, sunflowers, and
pumpkins do not cast into this pass; each keeps its existing receive-shadow
policy.

`src/core/adaptive-stylization.js` injects either the original final-luminance
band quantizer or the alternate Abeto-inspired shadow cut into supported lit
materials without replacing their maps, skinning, or custom vertex hooks. The
alternate mode derives a cool, half-value shadow from `diffuseColor` and drives
the cut from `reflectedLight.directDiffuse`, so authored lights and shadow maps
still determine which side of the cut a fragment uses. The two material cel
models do not stack: enabling the Abeto mode holds the original band selection
and disabling it resumes that selection. The outline pass remains independently
controlled and its composer/render targets are still allocated only while
outlines are active.

The selected preset persists under `farmGraphicsQuality`; material cel choices
persist under `farmCelShading` and `farmAbetoCel`; `?graphics=<preset>`,
`?cel=<off|2|3|4|auto>`, and `?abeto=<off|on|auto>` are startup overrides.
Gameplay simulation and collision are never reduced. Compatibility still
requires a working WebGL context, either hardware-backed or supplied by the
browser through software rendering. With no saved or query-string override,
standard cel shading now starts **Off**.

### `src/systems/environment/advertising-billboards.js`

Owns the four Original Main Map advertising displays. The Cold Storage, MCC,
and MPP instances are parented to their authored facility yard markers at local
positions `(0, 0.12, 23.5)`, `(-6.5, 0.11, 16.5)`, and
`(3, 0.11, 31.5)` respectively, so their placement follows the same rotation as
the streamed facility exterior. The city display is placed in world space at
`(-105, 0.55, -237)` beside the existing parking/supermarket district.

All four billboards now start in YouTube mode: Cold Storage and MPP use the
landscape test video, while MCC and City use the portrait test video. This does
not start four simultaneous players—the existing gaze, distance, device-tier,
and maximum-active-video policy still creates/plays media only when relevant.

`DynamicAdvertisingBillboard` retains a unit plane/box mesh set and changes
transforms rather than rebuilding geometry. Media width/height determine an
aspect-preserving physical panel with a target area of `36 m²` and maximum
footprint of `12×7 m`; frame members, backing, post count/spacing, and footings
are recomputed after every source change. Billboard meshes are runtime-owned
and non-selectable. Their screen remains a visual-only surface, while the
backing, posts, and feet participate in player and camera collision. Changing
media aspect ratio or billboard visibility rebuilds the active world collider
so the physical structure always matches the displayed panel.

YouTube's CSS layer is front-face and frustum gated. Environment geometry uses
sampled camera-to-panel raycasts for occlusion, while the active player and
companion use projected screen bounds every rendered frame. This keeps the
video behind buildings and prevents it from drawing over a jumping character.

Generated canvas advertisements provide the current landscape, square,
portrait, and ultra-wide test sources. Source metadata remains unchanged while
the actual uploaded texture is downscaled to the active graphics profile's
`billboardTextureSize` cap. Compatibility/Low/Medium/High use
`512/768/1024/2048` respectively.

`AdvertisingBillboardSystem.setImage()` loads CORS-enabled images and downsizes
oversized sources before upload. `setVideo()` creates a muted inline
`HTMLVideoElement` plus `THREE.VideoTexture`, sizes the panel from
`videoWidth/videoHeight`, and handles autoplay rejection without destroying the
first frame. Generation tokens prevent stale asynchronous image/video loads
from replacing newer media. Disposal pauses video, clears its source, releases
textures/materials/geometries, and detaches all four instances during scene or
interior transitions.

`main.js` exposes per-billboard debug controls and the runtime helpers
`getBillboardState`, `setBillboardVisible`, `setBillboardSample`,
`setBillboardImage`, and `setBillboardVideo`. A future campaign API adapter
should resolve targeting and signed media URLs outside the rendering class,
then dispatch the chosen payload through these methods.

### `src/systems/environment/weather.js`

- Conditions: clear, partly cloudy, overcast, fog, rain, thunder, and snow.
- Blends sky, horizon, fog, sun color/intensity, ambient intensity, clouds, wind, rain, and snow.
- Owns the skydome shader, procedural stars/shooting stars, cloud meshes, precipitation points, and lightning flashes. The star field uses stable sparse cells (`0.15%` populated), per-star size/brightness variation, and permits only `15%` of stars to pulse on randomized roughly `21–35` second cycles; this remains a single sky-shader draw call for mobile efficiency.
- Maps WMO codes from Open-Meteo to local conditions.
- Sets `justStoppedRaining`, which `main.js` uses to trigger the rainbow.

### `src/characters/mountain-river-character.js`

Recreates the Mountain River demo explorer (yellow shirt, red shorts, dark hair, and satchel) as a visual-only playable appearance. Its limb animation is driven from the existing movement state; it has no input, physics, or camera code.

### `src/systems/environment/mountain-river-water.js`

Reusable shader-material set copied from the Mountain River runtime package. It owns the generated noise texture and separate animated materials for river surfaces, falls, impact foam, and mist.

### `src/systems/environment/mountain-river-scene.js`

Adapts either the standalone Mountain River GLB or a hierarchy named `MountainRiver_Runtime` embedded in any combined GLB. At load time it assigns runtime water materials, hides authored trigger/guide nodes, excludes visual water from collision, fixes the secondary fall lip, extracts water volumes, creates invisible collision beds `0.40` units below each transformed water surface, animates the shaders, and billboards the mist cards. Embedded volume height comes from the transformed world-space bounding box rather than standalone height metadata. The merged Original Main Map lost its authored MainPool and SecondaryPool triggers; when both are absent, runtime derives one lower-pool fallback volume from `RT_WaterSurface_LowerPool` and creates the same knee-depth bed across its visible footprint. The standalone asset retains its authored volumes and does not use this fallback.

### `src/systems/environment/water-interaction.js`

Owns six pooled ripple rings and water-volume detection. It no longer adds a downward visual offset; the raised collision beds provide the visible knee-deep wading while leaving the player transform, capsule controller, movement input, and camera target unchanged.

### `src/systems/environment/river.js`

- Builds a Catmull-Rom curve from world-space control points.
- Generates a subdivided river ribbon and a synchronized trough/riverbed.
- Animates waves and flow entirely in shaders.
- Exposes a separate faceted arch bridge generator. `SceneEditor` reuses it for scene-scoped bridges that can be placed, transformed, saved, exported, and walked on.

### `src/systems/environment/tornado.js`

- Creates one tall shader-driven tapered cylinder.
- Twists, bends, scrolls procedural noise, softens edges, and wanders around an anchor point.
- The tornado is currently added only for the Optimized Main Map.

### `src/systems/environment/vfx.js`

- `Fireflies`: GPU points that appear at night and blink/wander.
- `Dandelions`: GPU points moved by the shared crop wind settings.
- `BirdFlock`: InstancedMesh birds with shader wing flapping and CPU-updated circular flight paths.
- `Rainbow`: a shader-colored half torus that fades in after rain stops and is scheduled to hide four in-game hours later.

### `src/systems/crops/sunflowers.js`

- Procedurally builds stems/leaves, seed heads, and two petal rings.
- Uses three InstancedMesh draw calls for the whole field.
- Injects height-weighted wind sway into MeshStandardMaterial shaders.
- Per-instance phase, scale, rotation, and jitter prevent synchronized clones.

### `src/systems/crops/pumpkins.js`

- Procedurally builds a squashed body and stem.
- Uses two static InstancedMesh draw calls.
- Has no per-frame update because pumpkins are intentionally static.

### `src/systems/props/windmills.js`

- Loads the windmill GLB once.
- Uses SkeletonUtils cloning and an independent AnimationMixer per instance.
- Supports per-instance position, yaw, scale, spin speed, and phase.

### `src/editor/road-network.js`

Reusable road graph and mesh generator extracted from `road_builder(withDirt&modifiableWidth).html`. It supports connected nodes, curved or straight edges, asphalt or dirt surfaces, walkable bridge profiles with railings/supports, lanes, sidewalks/shoulders, per-node widths, junctions, crosswalks, JSON serialization, and explicit GPU-resource disposal.

### `src/editor/road-editor.js`

Connects the road engine to the game's existing renderer and camera. Terrain raycasts place road nodes on the current world; node gizmos provide build, move, and delete interactions. Road geometry is attached beneath the active scene root, marked as editor-owned, and temporarily receives export-safe standard materials when producing a GLB.

### `src/editor/river-network.js`

Directed tributary graph plus merged runtime geometry. Each maximal branch is sampled as a chain-level quadratic Bézier spline: endpoints and tributary junctions are anchors, while ordinary degree-two nodes are off-curve controls. It creates continuous water ribbons, water/bed junction patches, sloped banks, a visible bed, and an invisible walkable shelf at knee depth. It reuses the Mountain River surface shader and records sampled interaction/collision corridors. Edges retain draw direction; branches are maximal chains between endpoints or junctions.

### `src/editor/river-editor.js`

Owns river pointer modes, node/branch gizmos, the designated `Ground` binding, pooled player ripples, branch reversal/bank changes, scene attach/detach, JSON load/save, collision exclusions, shader updates, and portable GLB export preparation.

### `src/editor/scene-editor.js`

Owns debug authoring modes, item selection and TransformControls, exact scene identity, stable child-index transform records, road/river settings, JSON import/export, localStorage fallback, and project-file persistence. It rejects edit imports for a different `sceneId` and detaches both graph editors fully whenever the environment changes.

### `src/main.js`

This remains the project orchestrator and largest technical-debt area. It currently contains:

- Original/Worker player visuals plus Mountain River Girl integration and animation setup;
- renderer/camera/control initialization;
- keyboard input and localStorage persistence;
- debug GUI and transform editing;
- environment loading and map-specific material overrides;
- cow/hen template loading, spawning, animation, and wandering AI;
- player movement and camera behavior;
- procedural test environments;
- main-map crop generation and farm boundary editing;
- GLTF export helpers.

The folder cleanup deliberately did not split these tightly coupled blocks during the same pass as the asset move. The next safe structural refactor is to extract player, animal, debug GUI, procedural test scenes, and main-map augmentation behind explicit create/update/dispose APIs.

## 6. Environment presets

The selector options live in `src/config/assets.js`.

| Preset | Source | Extra behavior |
|---|---|---|
| Low-Poly Farm | Local GLB | Default map; generic material normalization and collider |
| Final Farm | Local GLB | Generic material normalization and collider |
| Mountain River Waterfall | Local GLB | Runtime river/fall/foam/mist shaders, hidden water-volume triggers, pooled player ripples, knee-depth collision beds |
| Original Main Map | Local GLB | Dynamic circular pond, procedural crop fields/cows, river, sunflower/pumpkin fields, windmill, hens, VFX, terrain PBR replacement, road texture |
| Optimized Main Map | Local GLB | Same augmentation as Original Main Map plus tornado |
| Grass Test | Procedural | Flat ground and 5,000 instanced grass tufts |
| Low-Poly Hill | Procedural | Displaced terrain, road, and instanced rocks |
| Small Hill Base | Procedural | Mound, winding steps, rocks, and base platform |
| Water Pond Test | Procedural | Basin, animated faceted water, and rocks |
| Crop Farm Test | Procedural | Four generated crop patches: wheat, rice, sugarcane, maize |

## 7. Player, camera, and persistence

- Three appearances exist: `Original` block farmer, `Worker` procedural Milk Run character, and `Mountain River Girl` explorer.
- The debug GUI’s Camera & Player folder selects the appearance. All appearances follow the same `playerMesh`, `playerCollider`, movement input, and camera code.
- The Worker has generated Idle, Walk, and Run AnimationClips; the Original farmer and Mountain River Girl animate their mesh limbs directly.
- In Mountain River water volumes, ripple feedback applies to whichever appearance is selected. Invisible collision beds keep the character’s feet no more than `0.40` units below the authored surface, so all appearances wade at roughly knee height instead of falling to the deep terrain bed.
- Movement is camera-relative but now accelerates and brakes through `PlayerMotion`; diagonals are normalized, airborne steering is reduced, visual turning is damped, and gait amplitude fades during starts/stops. Jumping, gravity, slopes, and collision remain in `CapsuleController`.
- The gameplay camera preserves player-controlled OrbitControls yaw/pitch, follows a damped velocity-look-ahead target, and uses fast collision entry with slower recovery. It no longer forces the camera back to one pitch every frame.
- Position, camera position, and selected character are saved every second under localStorage key `farmGameState`.
- Default movement speed is `10`; Shift doubles movement speed. Default jump velocity is `10`.

### Ambient sky and field particles

Dandelion seeds are limited to 32 smaller points on the Original/Optimized Main Map. They ease in from 06:30-08:00, remain visible through 16:45, ease out by 18:15, and stop drawing at night. Fireflies remain map-specific, with 50 active by default and a night fade from 18:00-19:00 / 05:00-06:00. Procedural stars and occasional shooting stars remain in the global skydome; stars fade in from 18:00-20:00 and out from 04:00-06:00.

### Comfortable day/night lighting

The time palette uses eased keyframes for night, pre-dawn, dawn, morning, noon, golden hour, sunset, and blue hour. Sunset uses muted peach/lavender values rather than saturated red across sky, fog, and light. Night uses blue-grey sky/fog, cool ambient color, ambient intensity `0.34` in clear weather, moonlight `0.24`, and minimum post-weather floors of `0.18` ambient / `0.08` directional. Night fog range increases up to 15%, and the directional light follows an above-ground moon arc so top-facing terrain remains readable. Non-realtime testing defaults to `120x` instead of `1000x`.

## 8. Animals

- Cow LOD templates: `public/assets/models/animals/refined/dairy-cow-lod0.glb` and `dairy-cow-lod2.glb`
- Hen LOD templates: `public/assets/models/animals/refined/farm-hen-lod0.glb` and `farm-hen-lod2.glb`
- Templates load once; instances use SkeletonUtils clones and independent mixers while sharing source geometry, materials, textures, and clips.
- Each animal owns one two-level `THREE.LOD`: cows use LOD0 below 45 m and LOD2 beyond 45 m; hens switch at 32 m. Medium and High profiles permit close LOD0, while Low, Compatibility, and touch devices reporting at most 2 GB stay on LOD2. Hidden mixers are synchronized at roughly 15 FPS; cow animation pauses beyond 120 m and hen animation beyond 60 m.
- Refined cows use their authored metre scale (`1.0`) and local `-X` forward direction; the former `1.8` runtime scale multiplier is no longer applied.
- Animals alternate among idle, walk, and—when supported—eat or look states.
- Cows spawned for Farm 3 try to keep at least six world units apart and wander around their origin.
- Four hens are placed manually inside a circular pen and turn around near radius `4.6`.
- Animal meshes set `ignoreCollision`; they do not enter the static player collider.

## 9. Important hardcoded coordinates

These values are scene-authoring data and currently live in `src/main.js`.

| Item | Current value |
|---|---|
| Sunflower field center | X `220`, Z `-134.5`; spacing `1.4`, jitter `0.248` |
| Pumpkin field center | X `219`, Z `-115`; Y offset `0.81`; spacing `1.4`, jitter `0.4` |
| Windmill | X `214.5`, Y `0`, Z `-139.5`; scale `0.125`; yaw `PI/4` |
| Chicken pen center | X `214.686`, Z `-294.042`; movement radius `4.6` |
| Main pond center | X `201.811`, Y `0.05`, Z `127.134`; radius `68.13` |
| River control points | `(-325,0,28.6)`, `(-263,0,70)`, `(-196,0,61)`, `(-184.7,0,119)`, `(-280,0,157.9)` |
| Tornado anchor | `(-100, 0, 100)` |
| Mountain River player spawn | logical root `(3.2, 0.60, 1.35)`; source water surface is near Y `0`, with feet on the Y `-0.40` wading bed |

Farm planes are primarily found by GLB node names `Plane011` (rice), `Plane012` (wheat), and `Plane013` (sugarcane), with coordinate-based fallbacks. At runtime their flat GLB colors are replaced with deterministic, tiled CanvasTextures: damp paddy soil, dry straw-flecked tilled earth, and dark moist furrows respectively. The crop exclusion cylinder is expected as `Cylinder001`. Terrain/road replacement also depends on GLB node and material naming, so Blender export renames can break those filters.

## 10. Debug and authoring controls

- `Shift+G`: toggle debug mode and lil-gui.
- **Environment → Outline All Colliders** draws every mesh consumed by the active world-collider build as a depth-independent magenta wireframe, including ordinary visible scenery and authored invisible proxies. The overlay follows exterior/interior swaps and facility streaming, remains outside the environment root, and therefore cannot enter collision or GLB exports. It is intentionally debug-only because outlining the full map adds one wireframe draw for every collidable mesh.
- In **World, Road & River Editor**, choose **Edit Items**; the road modes; or **Build Rivers**, **Move River Nodes**, **Delete River Nodes**, and **Select River Branch**. **Play** returns input and camera follow to the character.
- **Edit Items**: single-click a visible scene mesh, then use the TransformControls gizmo. `T`, `R`, and `S` select translate, rotate, and scale.
- **Placeable Arch Bridge**: **Add at View Center** raycasts from the middle of the editor view to the scene ground, creates the former faceted overhead bridge there, switches to **Edit Items**, and selects it. Use `T` for position, `R` for rotation, and `S` for independent span (X), height (Y), and width (Z). **Delete Selected Bridge** removes the selected bridge.
- Editor camera: entering an editor mode saves the gameplay camera, focuses OrbitControls on visible environment geometry instead of the character, and restores the last editor view on later entries. Left-drag orbits, right-drag pans, and the mouse wheel performs moderated cursor-focused zoom within `0.75–800` units and never beyond 80% of the camera far plane. **Top View / Frame Scene** fits the active world into a near-perfect overhead view. Returning to **Play** restores the exact pre-editor camera pose and resynchronizes the follow rig, so editor distance cannot leak into gameplay. Character movement and follow-camera recentering pause while an editor mode owns input.
- **Build Roads**: click the terrain to place a node; successive clicks connect it. Clicking near an existing node joins it; clicking the active node ends the current chain.
- **Move Road Nodes**: drag a node over the terrain. **Delete Road Nodes** removes a clicked node and its connected edges.
- Road controls include curved/straight style, asphalt/dirt surface, bridge flag, angle snapping, width, lanes, sidewalk/shoulder, curve smoothness, bridge height, and selected-node width override/auto width.
- **Build Rivers** connects successive clicks on the exact mesh named **Ground** in drawing order. Other meshes and empty space are ignored, with no fallback plane. Clicking an existing node joins it, and selecting an existing node as the start of a new chain creates a tributary. Clicking the active node ends the chain.
- **Move River Nodes** drags nodes across Ground and refreshes its material slot reference; dragging stops when the pointer leaves Ground. **Delete River Nodes** removes a node and its incident edges. **Select River Branch** highlights the maximal chain between junctions/endpoints for Muddy/Terrain bank changes or direction reversal.
- River controls expose global width, bank width, bed depth, water lift, curve smoothness, signed visual flow, per-node width/water-height override, and auto reset actions. Flow ranges from `-0.25` to `0.25`, defaults to `0.09`, and never applies physical force.
- **Camera & Player** exposes camera distance/follow/look-ahead/collision recovery plus walk speed, run multiplier, acceleration, braking, turn response, jump power, and character model.
- `P`: log the current player position as a `THREE.Vector3` expression.
- Double-click still selects a hen only when the legacy animal editor is enabled and the new world editor is not capturing input.

The editor is always bound to the exact value selected in **Environment > Scene**. A monotonically increasing load token prevents a late GLB callback from taking ownership after a newer scene was selected.

### Scene-scoped river implementation

The builder is non-destructive: it never deforms or rewrites source terrain/GLBs. The apparent depression is generated as a sloped bank and visible bed below the sampled **Ground** mesh, with Ground collider triangles omitted only inside the recorded river corridor. The embedded waterfall terrain and every other scene object are ineligible for both placement and carving.

| Default | Value |
|---|---:|
| Water width | `6` |
| Bank width | `1.25` |
| Visible bed depth | `0.75` |
| Water above sampled terrain | `0.03` |
| Maximum wading depth / shelf offset | `0.40` |
| Smoothness | `16` |
| Signed visual flow | `0.09` |

- Water uses `createWaterMaterial()` from the Mountain River implementation, including its cozy deep/mid/light/foam palette and procedural noise. Only the shader time/speed uniforms change per frame; CPU vertices do not animate.
- Directed edge UVs follow draw order. Reversing a selected branch swaps each edge's endpoints, which reverses visual texture flow. A negative global speed reverses all visual flow again; zero stops it.
- Water edges dip visually by up to `0.035` beneath the center surface, while a multi-step bank shoulder eases from terrain height to a small raised shoreline lip. This creates a recessed channel impression without modifying source terrain.
- Ordinary degree-two controls are converted to joined quadratic Bézier spans whose derivatives match at the shared edge midpoints. True tributaries stay anchored and use a convex directional junction fitted to connected branch edges, with linear flow UVs instead of circular/radial water. Width and water-height follow the same smooth interpolation as the centerline.
- Each sampled cross-section owns one shared side vector used by both neighbouring segments, preventing transverse water/bank/shelf cracks. The invisible shelf overlaps the shoreline by up to `0.45` units (and tributary shelves expand by `1.14x`) so the player capsule cannot slip between the shelf and bank.
- Each generated river has one water mesh, one bank/bed mesh, and one invisible shelf mesh. After generation, bank/bed triangle indices are reordered by material so every used material has exactly one contiguous geometry group and therefore one draw call, independent of river length or smoothness. Muddy banks share one material. Terrain banks clone the designated Ground material slot and use local/world-projected XZ UVs; a missing Ground material falls back to Muddy and reports a warning.
- `SceneEditor.getCollisionExclusions()` returns world-space sampled corridors for the designated **Ground** mesh only. `buildWorldCollider(root, { exclusionCorridors })` uses an XZ spatial grid and locally subdivides coarse Ground triangles before omitting only the small pieces inside the corridor. Legacy endpoint paths cannot add another carve target. Generated bank/bed/shelf triangles remain collidable; water, ripples, and gizmos do not. Collision rebuilds are debounced after completed edits and repeated on save/load.
- `WaterInteraction` accepts either the original Mountain River volume array or a curved provider function. River ripples are pooled. `SceneEditor.update({ time, delta, playerPosition, moving, authoredWaterActive })` suppresses generated-water interaction when an authored Mountain River volume is already active, avoiding double ripples.
- `rivers` is an optional additive field in version-1 scene JSON. It stores nodes, directed edges, per-branch bank/source material metadata, per-node overrides, and global settings. Missing `rivers` loads as an empty network, so old files remain valid.
- **Download Edited GLB** includes water/banks/bed, hides gizmos, ripples, and the collision shelf, and temporarily swaps the shader water for a portable `MeshStandardMaterial`. Shader settings and graph editability live in JSON, which remains authoritative.
- Scene switching disposes the shader/noise, generated geometries/material clones, shelf, ripples, and editor gizmos with the active root.

Android/mobile guidance: keep smoothness near the default and avoid dense clusters of very short nodes. Bank draw calls are capped by the number of distinct materials rather than segment count; rendering otherwise uses shared materials/merged buffers and only a shader-uniform update per frame. Collision/remeshing occurs while authoring, not every gameplay frame. Flow-only edits do not rebuild geometry.

### Saving editor changes

**Save This Scene** stores one versioned payload containing `sceneId`, `sceneKey`, changed object transforms, placeable bridges, vegetation, and the complete road and optional river graph/settings.

- When served by `npm.cmd run dev`, the guarded local API writes `public/assets/scene-edits/<scene-key>.json`. The filename key and payload key must match, and the payload's exact `sceneId` is checked again when it is loaded.
- The same payload is saved under scene-specific localStorage as an immediate fallback. At load time, the newer valid project-file or browser-local copy normally wins. If the newer browser-local payload has an empty road or river graph while the Git-tracked project payload has a non-empty one, only that missing graph section is recovered from the project payload; this prevents an older tab from silently blanking authored networks. After graph load, the rendered Ground carve is reapplied before world collision is rebuilt, so recessed river geometry is immediately visible.
- **Reload Saved Edits**, **Clear Saved Edits**, **Download Edit JSON**, and **Import Edit JSON** operate only on the currently bound scene. Import refuses a JSON file belonging to another scene.
- Source GLB files are never overwritten. **Download Edited GLB** creates a new scene-named GLB containing current item transforms, placeable bridges, and baked road/visible river geometry. JSON remains authoritative; export uses portable standard materials where custom editor shaders cannot be represented.
- Completed road/river geometry edits, placeable-bridge transforms, saves, and loads rebuild the static world collider. Raised decks and approaches therefore become walkable immediately; road-bridge support tops remain below the local sloped deck so they cannot block traversal.

Object transforms are addressed by child-index paths beneath the original scene root. Appending editor roads does not change those original indices. This is reliable while a GLB/procedural scene keeps the same hierarchy; re-exporting a GLB with reordered nodes can invalidate old transform paths. Avoid saving transforms for runtime-spawned actors whose insertion order is not stable.

## 11. Asset notes

Active and retained asset paths are centralized in `src/config/assets.js`.

- `mountain-river-runtime.glb` is the validated runtime export copied from `C:\Users\Lakshay\Documents\MountainRiver_Project\Runtime\MountainRiver_Runtime.glb`; it has no external textures or required glTF extensions.
- `final-farm-scene.glb` and `final-farm-scene-copy.glb` are byte-for-byte duplicates retained to avoid deleting source material. Only the first is exposed in the scene selector.
- The former Milk Run cow, Milk Run chicken GLB, high-poly hens GLB, SK cow GLB, and standalone cow textures are retained but not used by the current runtime.
- The displacement texture is loaded in the main-map PBR block but is not currently assigned to a material displacement map.
- Animal prototypes under `archive/prototypes/animals/` contain duplicate Milk Run cow/chicken GLBs for their standalone pages.

Do not add new raw asset paths directly to `main.js`; add them to `src/config/assets.js` and reference the constant.

## 12. Historical/reference material

- `tools/character-viewer.html`: standalone code-built worker viewer and GLB exporter.
- `archive/prototypes/animals/`: six procedural animal generators/viewer, exported animal GLBs, and a large standalone Milk Run game prototype.
- `archive/prototypes/weather/`: earlier weather/game integration and the same Milk Run prototype snapshot.
- `archive/prototypes/river/`: older standalone river demo using Three.js `0.128.0` globals.
- `archive/experiments/three-package-test/`: isolated npm experiment using Three.js `^0.185.1`; it is not an active dependency.
- `archive/implementation-v2.md`: the pre-reorganization context note.

## 13. Verification commands

```powershell
npm run check
npm run test:river
npm run dev
npm run test:smoke
```

- `check` validates JavaScript syntax, local module imports, configured asset existence, and the HTML entry point.
- `test:collision` checks the shared static-world collider and capsule collision solver.
- `test:road` verifies editor road collision rebuilds, capsule traversal over a generated bridge, and the placeable arch bridge add/transform/save/load/collision/delete lifecycle.
- `test:river` checks scoped triangle/corridor intersection and round-trips river graph/settings through the localhost save API.
- `dev` serves the project at `http://127.0.0.1:4173` with correct GLB/EXR MIME handling and the local-only scene-edit POST/DELETE endpoint.
- `test:smoke` launches Puppeteer, waits for the WebGL canvas, and reports browser, console, and request failures. It requires access to the CDN modules in `index.html`.

## 14. Known limitations and next refactor targets

1. `src/main.js` is still about 2,700 lines and owns too many systems.
2. Scene switching removes the old background root but does not dispose all generic GLB geometries, materials, and textures; repeated switches can increase GPU memory use. The Mountain River ripple, generated water materials, and wading-bed resources do have explicit disposal.
3. The legacy hardcoded main-map procedural river is still attached globally and should eventually adopt the scene lifecycle. The new editor river is scene-root scoped and has explicit disposal.
4. Windmills are also attached to the global scene; switching from an augmented map to a simple map does not currently clear them.
5. Several debug/editor values are stored on `window` (`farmBounds`, GUI params, and texture cache), which creates hidden coupling.
6. Map augmentation relies on Blender-exported mesh/material names and hardcoded coordinates.
7. CDN dependencies prevent a fully offline run and are not locked by `package-lock.json`.
8. Targeted river corridor/API and bridge collision/lifecycle tests exist, but animal state transitions, general road geometry, full river mesh topology, GLB export, and scene lifecycle still need automated coverage.
9. Weather’s ambient light parameter is named like a hemisphere light in some internal variables, but the actual scene uses `AmbientLight`.
10. Some source comments still contain encoding artifacts inherited from earlier files; runtime behavior is unaffected.

Recommended extraction order before or alongside larger features:

1. add a scene lifecycle manager with `load`, `update`, and `dispose`;
2. extract player creation/input/controller/camera into a player module;
3. extract animal asset loading and AI into an animal system;
4. extract main-map augmentation and procedural test scenes;
5. extract debug GUI and replace `window` globals with an explicit editor state object;
6. move Three.js/lil-gui to local npm dependencies and introduce a lightweight build tool if offline or deployment builds are needed.

## 15. How to add a feature safely

1. Decide whether the feature is global, map-scoped, or debug-only.
2. Put reusable logic in a focused module under `src/systems/`; keep `main.js` as orchestration.
3. Give the feature explicit creation, update, and disposal behavior.
4. Add assets through `src/config/assets.js`.
5. Attach map-scoped objects to the current map root when possible so removal is automatic.
6. Mark non-collidable visual meshes with `userData.ignoreCollision = true` before rebuilding the collider.
7. Update this document with new state, controls, coordinates, lifecycle rules, and known tradeoffs.
8. Run `npm run check` and `npm run test:smoke`.


## Camera heading and collision refinement (July 2026)

- The gameplay follow camera now eases its yaw behind sustained character movement while preserving the current pitch and zoom. Manual orbit always wins and pauses automatic recentering for 1.35 seconds after release. The debug Camera & Player panel exposes the toggle, yaw smoothness, and manual-orbit hold.
- Capsule collision now uses a small contact skin, finer adaptive substeps (normally one or two per frame), bounded penetration recovery, an extended ground-support grace probe for triangle seams/downhill transitions, and last-safe-position recovery instead of resetting to the world origin.
- Collision state is reset whenever a scene is loaded or the player is placed at the Mountain River spawn, preventing grounding and fallback state from leaking across scenes.


### Spawn recovery correction

- Saved or scene-load coordinates are no longer treated as collision-safe until the capsule has established walkable ground contact. If a loaded coordinate lies below terrain, the controller samples the collider at that X/Z and places the capsule just above the nearest valid walkable surface.
- Falling/airborne coordinates are not persisted. Kill-plane recovery uses the last terrain-confirmed position; when none exists it resolves a real surface at the current X/Z and then at the scene origin instead of repeatedly restoring an invalid below-ground position.

## Main-map streamed dairy facilities (July 2026)

The Original Main Map and its separately selectable Optimized Main Map export
share a map-scoped `MainMapFacilitySystem` in
`src/systems/environment/facility-lod.js`. It progressively loads the cold
storage, industrial MCC, and MPP exterior assets from
`public/assets/models/facilities/`. Their independent scene IDs are
`public/assets/models/environments/original-main-map.glb` and
`public/assets/models/environments/optimized-main-map.glb`; scene-editor data
therefore stays isolated even though both maps use the same gameplay contract.

Placement comes from the authored yard marker meshes already embedded in the
main GLB. The runtime removes each marker mesh's original local floor offset
before applying its world transform to the facility root, preventing the yard
height from being applied twice.

| Facility | Main-map marker | Authored marker world position |
|---|---|---|
| Cold storage | `COLD_STATIC_SITE_01_COLD_MAT_ConcreteYard` | `(-253.6511, -0.12, -138.3556)` |
| Industrial MCC | `MCC_STATIC_SITE_05_MCC_MAT_WashableYard` | `(8.6263, -0.11, -119.4414)` |
| MPP | `MPP_STATIC_SITE_05_MPP_MAT_YardConcrete` | `(-129.0302, -0.11, 19.0089)` |

The two legacy MCC reduced-yard copies embedded in the base map are suppressed
at runtime. They remain placement compatibility markers rather than streamed
facility levels. The primary marker remains collision-active but its cloned
material becomes non-rendering after LOD2 arrives, so the streamed yard does
not z-fight while the marker still provides a walkable floor.

Each site loads its small core and LOD2 first. LOD0 is requested only within
the site's close radius: 80 m for cold storage, 75 m for MCC, and 85 m for MPP.
The same radius is the two-level `THREE.LOD` display boundary, so moving away
returns directly to LOD2. Sites unload after remaining beyond their unload
radius for 15 seconds. Medium and High profiles permit close LOD0, including
iPhones where `navigator.deviceMemory` is unavailable. Low, Compatibility, and
devices reporting at most 2 GB remain on LOD2. The MPP vehicle bundle is
independent and loads only within 120 m.

Core collision proxies remain `Object3D.visible` so `buildWorldCollider()` can
extract their triangles, while their materials are non-rendering. Visual LOD
meshes and runtime vehicles set `ignoreCollision`; collider changes rebuild the
current map collider. Scene switching disposes every loaded facility geometry,
material, and texture and cancels stale asynchronous ownership through a load
generation token. `window.getFacilityLODState()` is a read-only debug hook for
checking site distances and loaded tiers.

## MCC Interior Transition

The MCC interior is a **separate environment**, not a facility LOD. The exterior
MCC stays a child of `currentBgScene` under `MainMapFacilitySystem`
(`src/systems/environment/facility-lod.js`) with its distance streaming
unchanged. The interior is never parented to the exterior facility root or its
`THREE.LOD`, and approaching the exterior never loads it.

### Assets

`src/config/assets.js` → `ASSETS.models.facilities.mccInterior`:

| key | file |
|---|---|
| `core` | `public/assets/models/facilities/mcc_interior_core.glb` |
| `visual` | `public/assets/models/facilities/mcc_interior.glb` |

Every facility interior uses one complete visual asset. Interior loading is
trigger-driven and has no graphics-tier or distance-based model selection; the
LOD0/LOD2 policy applies only to exterior facilities, animals, and generated
vegetation.

### Triggers and anchors

| name | file | role |
|---|---|---|
| `MCC_GATE_ENTRY_TRIGGER` | exterior core | entry, **empty marker** at (6.3, 0.1, 12.8) |
| `MCC_EXTERIOR_RETURN_MAIN` | exterior core | where the player lands on exit |
| `TRIGGER_MCC_INTERIOR_EXIT` | interior core | exit, **mesh volume** at (5.8, 1.8, 4.6) |
| `MCC_INTERIOR_SPAWN_MAIN` | interior core | where the player lands on entry |
| `COLLIDER_MCC_*` (32) | interior core | the only walkable surfaces |
| `DISPLAY_MCC_*` (6 at lod0) | visual tier | screen meshes, discoverable by name |
| `PIVOT_*` (12) | interior core | animation pivots, discovered only |

**The two triggers are authored differently and both forms are supported.**
`TRIGGER_MCC_INTERIOR_EXIT` is a mesh, so `Box3` containment works.
`MCC_GATE_ENTRY_TRIGGER` is an *empty* marker with no geometry — `Box3` comes
back empty for it, so containment alone would never fire. `containsPlayer()`
falls back to a horizontal radius (`POINT_TRIGGER_RADIUS = 1.5`) compared on XZ
only, because the marker sits at floor level (y = 0.1) while the player's origin
does not.

`MCC_EXTERIOR_RETURN_MAIN` is only **2.4 units** from the entry marker, so an
exit would land the player back inside the entry radius. A trigger is therefore
*disarmed* until the player has been outside it once, and every state change
re-disarms — so spawning inside a trigger cannot fire it either.

**Naming deviation from the brief.** The brief specified `INTERACT_*` anchors.
No node in the asset uses that prefix. The anchors are authored as bare `MCC_*`
names, which map one-to-one onto the listed production processes, so
`collectInteractionAnchors()` matches `MCC_*` and excludes the reserved
`COLLIDER_`/`TRIGGER_`/`PIVOT_`/`DISPLAY_` prefixes. 19 anchors are registered,
including `MCC_WEIGH_BATCH`, `MCC_BATCH_TEMPERATURE`, `MCC_SAMPLE_DRAW`,
`MCC_ANALYZER_TEST`, `MCC_ACCEPT_REJECT`, `MCC_DUMP_TANK`, `MCC_PHE_COOLING`,
`MCC_HOLDING_TANK_A`/`_B`, `MCC_DISPATCH_TANK` and `MCC_TANKER_OUTLET`.

Screen meshes live in the **visual tier**, not the core, so discovery runs
against whichever tier was loaded.

### Lifecycle

`FacilityInteriorTransition` (`facility-interior.js`) owns the transition lock
and the saved return state; it knows nothing about `MainMapFacilitySystem`. The
host supplies `enterEnvironment` / `exitEnvironment` callbacks in `main.js`.

Both directions swap the **whole environment** through the existing environment
system rather than retaining the main map behind the interior. That is the
preferred path on constrained Android devices and makes "the main map is not
visible behind the interior" true by construction rather than by z-order.

`disposeCurrentEnvironment()` in `main.js` was extracted from `loadScene()` so
the interior transition and normal scene loading share one teardown and cannot
drift apart. GLB geometry is deliberately **not** disposed there — the loader
caches source scenes and reuses them across loads.

Entry: lock → save return state → `disposeCurrentEnvironment()` → load core and
the selected tier together → register `COLLIDER_*` from the core only → place
the player at `MCC_INTERIOR_SPAWN_MAIN` → reveal (`group.visible` stays `false`
until core, visual and colliders are all present) → unlock. If the load fails
the controller returns to the exterior rather than stranding the player.

Exit: lock → dispose the interior → `loadScene(ORIGINAL_MAIN_MAP)`, which
recreates `MainMapFacilitySystem` and lets it rediscover the unchanged
`MCC_STATIC_SITE_05_MCC_MAT_WashableYard` placement anchor → place the player at
the saved return position once the scene is ready (via the `onSceneReadyOnce`
hook) → rebuild the collider and recover to the surface → unlock.

**The return position is captured on the way IN, not looked up on the way out.**
`MCC_EXTERIOR_RETURN_MAIN` lives inside the exterior core, which `FacilitySite`
streams asynchronously. When the map finishes reloading on exit that core has
not landed yet, so a lookup at that moment finds nothing and the player is left
at the map's default spawn — which is exactly what happened in the first build.
`watchEntryTrigger()` therefore receives the anchor alongside the gate and
`captureReturnState()` snapshots its world position before the environment is
torn down. If the anchor is somehow unavailable it falls back to the player's
own position (they are standing in the gate) and reports `fallback:
'player-position'` rather than failing silently.

While inside, `facilitySystem.update()` is skipped, so exterior proximity
streaming is paused.

## MPP Interior Port (July 2026)

The latest Milk Processing Plant interior was ported from the asset workspace
without changing its authored metre scale or origin. The runtime sources of
truth were:

- `assets/blender/mpp_interior.blend`
- `MPP_INTERIOR_RUNTIME_NOTES.md`
- `exports/mpp_interior_report.json`
- `assets/glb/mpp_interior_core.glb`
- `assets/glb/mpp_interior_lod0.glb`
- `assets/glb/mpp_interior_lod2.glb`

The target copies live in `public/assets/models/facilities/`. SHA-256 hashes
were checked after copying. The MPP exterior files in the target already
matched the asset workspace, so they were not duplicated or replaced.

### MPP runtime selection

`src/config/assets.js` → `ASSETS.models.facilities.mppInterior` defines the
core, one complete `mpp_interior.glb` visual, and the authored node contract.
That same pair is loaded on every entry. It is never attached to a
distance-switched `THREE.LOD`.

### MPP contract and scale

| role | authored name |
|---|---|
| exterior entry | `MPP_GATE_ENTRY_TRIGGER` |
| exterior return | `MPP_EXTERIOR_RETURN_MAIN` |
| interior spawn | `PIVOT_MPP_RAW_RECEIVING_DOOR` + `(0, -3, -2.9)` inward offset |
| interior exit | `COLLIDER_MPP_RAW_RECEIVING_DOOR` |
| collision | `COLLIDER_MPP_*` proxies plus explicit visible equipment batches |
| process interactions | `INTERACT_MPP_*` (18 anchors) |
| camera focus | `FOCUS_MPP_*` (5 anchors) |
| animation pivots | `PIVOT_*` (16 anchors) |
| LOD0 screens | `SCREEN_MPP_*` (10 meshes) |

The interior group stays at position `(0, 0, 0)`, rotation `(0, 0, 0)`, and
scale `(1, 1, 1)`. Its measured footprint remains approximately
132.5 × 60 m with a 13.125 m height, and its entry spawn resolves to
`(71.25, 0.0625, 26.875)`, immediately inside `MPP_RAW_RECEIVING_DOOR`.
This matches the existing 1.8 m player capsule and
requires no corrective scale or axis rotation.

The core is the default collision/navigation source. Visual meshes are marked
`ignoreCollision` unless explicitly selected by the facility contract; collider
proxy objects remain visible to raycasting while their single proxy material is
non-rendering. This lets player navigation and the indoor follow-camera blocker
use the same collision volumes. Locked labs, IoT, and Automation rooms remain
excluded through the authored core colliders.

Disabled and opened-passage proxies are now detached from the runtime scene
rather than merely flagged non-collidable, then retained only for deterministic
resource disposal. The standalone exterior LOD0 and MCC/MPP/DC interior visual
GLBs contain no `COLLIDER_`/`COL_MPP_` nodes. The combined GPP export is the
exception: 47 proxies stranded at its former origin are pruned, its aligned
floor is retained, and 13 current coarse visual batches provide collision.
MCC similarly replaces the obsolete temperature-station proxy with the moved
station's two render primitives. `npm run test:facility-colliders` guards these
asset contracts against later re-exports.

The MPP is the one deliberate exception for named equipment batches. Its old
`COLLIDER_MPP_RECEPTION_DESK` was a solid rectangle around an L-shaped counter,
so the runtime disables that proxy and uses the exact visible raw-reception
batch instead. Pasteurization, packaging, and chilling equipment use the same
explicit opt-in on LOD0; LOD2 uses the corresponding lightweight visual proxy
meshes. Unlisted visual detail remains non-collidable.

LOD0 and LOD2 preserve the embedded atlas materials and contain no cameras or
authoring lights. In addition to the app's day/night lighting, the MPP contract
installs one shadow-free `HemisphereLight` fill and one shadow-free
`DirectionalLight` key. This keeps an enclosed plant readable at night without
adding fixtures, shadow maps, or draw calls. LOD2 disables per-mesh
cast/receive shadows through the existing interior quality policy.

### MPP entry, exit, and cleanup

`FacilityInteriorTransition` now stores a map of exterior gates. MCC and MPP
can both be registered when their independently streamed cores are present;
registering one no longer overwrites the other. Each entry record carries its
own exterior return-anchor name and object.

Crossing the MPP gate snapshots `MPP_EXTERIOR_RETURN_MAIN` before the exterior
is disposed, tears down the full main-map environment, loads core plus the
selected visual concurrently, builds collision, places the player at the
authored spawn, and reveals the group only when ready. Exit disposes all MPP
geometry, materials, and textures, detaches the interior group, reloads the
Original Main Map, restores the captured world position, rebuilds collision,
and recovers the capsule to the surface.

`npm run test:interior` verifies the MPP visual, exact transform/spawn,
footprint, embedded materials, absence of
authoring lights/cameras, 41 core colliders, interactions/focus/pivots/screens,
multi-gate routing, player placement, return capture, and GPU-resource cleanup.

Milk-flow logic, animated equipment, conveyor behavior, door/airlock
interlocks, screen content, localized process/fixture lighting, instancing
conversion, and KTX2/Basis texture transcoding remain deferred as documented
by the source asset workspace.

### Active environment root — shared by all interiors

`getActiveEnvironmentRoot()` in `main.js` is the single source of truth for
"the world the player is in": the active interior's group, else
`currentBgScene`. Both the world collider (`rebuildActiveWorldCollider()`) and
the follow camera's obstacle raycast (`getCollisionRoots`) read it, so any
future interior gets player collision and camera avoidance with no extra
wiring.

Two bugs this concept exists to prevent, both found in the first MCC build:

- **Never build an interior collider from `scene`.** `playerMesh`, `workerMesh`,
  `mountainRiverCharacterMesh` and the editor gizmo are all children of the
  top-level scene, so `buildWorldCollider(scene)` makes the player collide with
  its own body. Measured: 396 triangles from the app scene versus 384 from the
  interior group — those 12 extra were the player.
- **The camera loses its obstacle roots inside.** `getCollisionRoots` used to
  read `currentBgScene`, which the interior transition sets to `null`. The
  raycast was skipped entirely and the camera clipped straight through walls.

Camera avoidance indoors works off the invisible `COLLIDER_*` volumes:
`prepareInteriorCore()` leaves them at `userData.ignoreCollision = false` with
`object.visible = true` (only the *material* is hidden), which is exactly what
`isCameraBlockingHit()` requires. The visual tier is `ignoreCollision = true`
throughout and never blocks the camera.

`cameraSettings` gains `interiorDistance` (2.6), `interiorMinDistance` (0.55)
and `interiorCollisionMargin` (0.12), swapped in on `onStateChange` and restored
from `OUTDOOR_CAMERA` on exit. The outdoor boom of 5 units cannot fit in a room
this size.

### Debug API

`window.getFacilityInteriorState()`, alongside `window.getFacilityLODState()`:
active environment, transition state, lock flag, watched entry trigger, saved
return anchor, and — when inside — selected tier, loaded files, collider count,
interaction count and names, screen count and names, pivot count.

### Tests

`npm run test:interior` covers tier selection across `deviceMemory` 1/2/3/4/8
and absent; colliders originate only from the core; visual meshes are never
collidable; exactly one visual tier is loaded; the spawn anchor resolves;
anchors and screens are registered; `dispose()` releases GPU geometry (asserted
via a real `dispose` event, not a reference check); and trigger detection covers
both the empty-marker and mesh forms plus the arming latch, including the exact
2.4-unit return-anchor offset that would otherwise cause an entry loop. It also
asserts the collider is built from the interior group rather than the app scene,
and that a camera raycast from the spawn point is blocked by `COLLIDER_*`
volumes in all four horizontal directions.

### Left for later implementation

No dairy simulation exists yet. The following are registered and exposed but
have no behaviour:

- **Weighing / registration** — `MCC_WEIGH_BATCH`, `MCC_REGISTRATION` collider.
- **Temperature** — `MCC_BATCH_TEMPERATURE`.
- **Sampling / sensory** — `MCC_SAMPLE_DRAW`, `MCC_SENSORY_TEST`.
- **Analyser** — `MCC_ANALYZER_TEST`.
- **Approval / rejection** — `MCC_ACCEPT_REJECT`, `MCC_REJECT_RETURN`.
- **Dump tank** — `MCC_DUMP_TANK`.
- **PHE cooling** — `MCC_PHE_COOLING`, `MCC_FILTER`.
- **Storage** — `MCC_HOLDING_TANK_A`, `MCC_HOLDING_TANK_B`.
- **Dispatch** — `MCC_DISPATCH_TANK`, `MCC_TANKER_OUTLET`.
- **IoT / Automation rooms** — `MCC_IOT_VIEW`, `MCC_AUTOMATION_VIEW`; screens are
  discoverable by name for later `CanvasTexture` or video-texture updates. No
  dynamic screen logic exists yet, by design.
- **Animation** — `PIVOT_*` agitators, pump rotors, valves and doors are
  discovered but nothing drives them.
