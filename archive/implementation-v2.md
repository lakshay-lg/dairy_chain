# Three.js Farm Scene - Project Architecture & Implementation Log

This document serves as a comprehensive context checkpoint for the `threejs main scene v2` project. It summarizes the overall scope, architectural decisions, core systems, and features implemented across the codebase so that future AI sessions or developers can immediately understand the project structure without reading every file.

## 1. Project Overview & Scope
This project is an interactive, 3D WebGL Farm Simulation sandbox built using **Three.js**. It features a playable third-person character, dynamic environments (weather, water), AI-driven animals, collision detection, and highly optimized procedural GPU instancing for foliage and props.

The entry point is `index.html` mapping module imports via an `<importmap>`. The core logic is orchestrated in `main.js`.

---

## 2. Core Systems & Modules

### A. Character Controller & Collision (`collision.js`)
- **Physics**: Implements a custom `CapsuleController` for the player, handling gravity, jumping, sliding against walls, and slope detection.
- **Collision World**: Uses an Octree / BVH (`buildWorldCollider`) generated from the loaded environment GLTF map to provide performant, static environment collision.

### B. Player & Animation (`main.js`)
- **Player Models**: Supports switching between a procedurally generated "Farmer" model (boxes/cylinders) and a rigged "MilkRunWorker" model.
- **Animation System**: The worker model uses a `THREE.AnimationMixer` with procedurally generated keyframe tracks (Idle, Walk, Run) utilizing math-driven gait cycles (`makeClip` in `main.js`).

### C. Dynamic Weather System (`weather.js`)
- **Atmosphere**: A robust `WeatherSystem` class controlling directional lighting, ambient lighting, sky color (`scene.fog` and `scene.background`), and particle effects.
- **Conditions**: Supports conditions like 'clear', 'rain', 'storm', 'fog', and 'snow'.
- **Live Integration**: Capable of fetching live geographic weather via an external API and applying it to the 3D scene.

### D. Procedural River System (`river.js`)
- **Mesh Generation**: Generates a river strip and riverbed following a `CatmullRomCurve3`.
- **GPU Shaders**: Uses custom Vertex and Fragment Shaders (`ShaderMaterial`). The vertex shader physically displaces the mesh vertices to create flowing waves, while the fragment shader handles depth gradients, current streaks, and foam without costly reflections.
- **Bridge**: Procedurally generates a faceted arch bridge (`createStandaloneBridge`) that spans the river curve.

### E. GPU-Instanced Props & Crops
To combat high draw calls from the original static GLB scenes, repetitive props were extracted into dynamic, GPU-instanced modules:
- **Sunflowers (`sunflower.js`)**: Uses `THREE.InstancedMesh`. Wind sway animation is computed **entirely on the GPU** via custom vertex shaders (`material.onBeforeCompile`), reacting to `uTime`, `uWindStrength`, and `uWindSpeed`.
- **Pumpkins (`pumpkin.js`)**: Static `THREE.InstancedMesh` scattered procedurally on a jittered grid to save CPU overhead.
- **Windmills (`windmill.js`)**: Loads an external animated `Windmill_spinning.glb` once and uses `SkeletonUtils.clone()` to spawn instances, each with their own `AnimationMixer` desynced by a phase offset.

### F. AI Animals (`main.js`)
- **Chickens**: Loads `hen_rigged_animated.glb`. Instantiated chickens wander within bounded cylindrical pens, utilizing a state machine for wandering, idle, and pecking animations.
- **Cows**: `milk-run-cow.glb`.

### G. Material Upgrades & PBR Injection
- **Terrain**: The `loadScene` function intercepts the loaded GLB terrain and replaces flat colored materials with full PBR textures (`aerial_grass_rock_diff`, `rough`, `disp`). It specifically filters out roofs, water, and invisible collision boundaries (`Plane.001`).
- **Roads**: Applies a repeating asphalt/stripe texture (`road_3.5X9.0_3_.png`) to specific road meshes in the scene.

---

## 3. UI and Debugging (`Lil-GUI`)
A comprehensive debug panel is available (toggled via Edit Mode) that heavily controls the scene in real-time:
- **Environment**: Switch between multiple `.glb` map files (Original, LowPoly Farm, Grass Test, etc.).
- **Camera & Player**: Adjust camera distance, player speed, jump power, and swap models.
- **Crops & Props**: Real-time sliders for spacing, jitter, and exact `X/Z` coordinate placement for Sunflowers, Pumpkins, and Windmills.
- **River & Weather**: Sliders for river wave height, flow speed, and forcing weather conditions.
- **Farm Boundaries**: Debug visualization and editing of farm field dimensions.
- **Performance Stats**: Live tracker for Draw Calls, Triangles, Geometries, and Textures.
- **GLB Exporter**: Ability to export the currently modified scene back into a `.glb` file.

---

## 4. Specific Coordinates (Hardcoded Defaults)
- **Sunflowers Center**: `posX: 220`, `posZ: -134.5` (Spacing: 1.4, Jitter: 0.248)
- **Pumpkins Center**: `posX: 219`, `posZ: -115` (Spacing: 1.4, Jitter: 0.4)
- **Windmill**: `posX: 214.5`, `posZ: -139.5` (Scale: 0.125)
- **Bridge**: `x: -260.5`, `y: -0.7`, `z: 68`
- **Chicken Pen Center**: `x: 214.686`, `z: -294.042`
