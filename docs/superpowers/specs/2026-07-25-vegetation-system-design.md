# Vegetation System — Design

**Date:** 2026-07-25
**Status:** Approved for planning

## Goal

Add hand-placed vegetation to the world: trees, bushes, riverside plants and deadwood, generated
procedurally in code, placed by clicking in the editor, with a randomly-chosen variant per
placement. Visual quality should exceed the existing baked low-poly trees (142–1104 tris) while
staying comfortably within an Android frame budget.

## Non-goals

- **Populating the map.** This delivers the tool and the presets. Authoring the world is a separate
  activity done by hand in the editor afterwards.
- **Painting / brush scatter / region auto-fill.** Placement is one instance per click. The runtime
  is designed so a brush could be layered on later without restructuring, but no brush ships here.
- **External model assets.** Nothing is downloaded; no new `.glb` files enter the repo.
- **Alpha-cutout foliage.** Explicitly rejected — see Rendering.
- **Grass.** The existing grass tuft system in `main.js` is untouched.

## Decisions taken

| Question | Decision |
|---|---|
| Asset source | Procedural generator in code |
| Placement UX | Click-to-place only (click plants one, click selects, Del removes) |
| Species | All four groups — 12 presets total |
| Collision | Trunks block; canopies, bushes, ferns and reeds pass through |
| Foliage rendering | Opaque clustered geometry, 3 LOD tiers, no alpha test |

### Why opaque instead of alpha-cutout leaf cards

Mobile tiled GPUs (Mali, Adreno) disable early-Z rejection for alpha-tested surfaces. Foliage is
the worst case for this: many overlapping, mostly-transparent quads, each shading fragments that a
depth test would otherwise have thrown away. Triangle count stops predicting cost and fill rate
takes over. Opaque canopy clusters keep early-Z, bound overdraw, and let the triangle budget be
spent on silhouette instead of on fill.

The consequence, which shapes the LOD design: the conventional far-LOD — a camera-facing alpha
billboard — is unavailable. A cross-quad rendered opaque reads as a solid X-shaped slab, which
looks worse than the geometry it replaces. **The far tier is therefore a simplified solid blob,
not a billboard.**

## Architecture

Four new modules. The split follows the existing river precedent, where pure geometry math
(`ribbon-geometry.js`) is separated from the runtime network (`river-network.js`) which is separated
from the editor tool (`river-editor.js`) — the reason being that the pure layer is testable
headlessly in Node.

| File | Responsibility | Depends on |
|---|---|---|
| `src/systems/vegetation/species-presets.js` | Data only: the 12 preset parameter blocks and the group they belong to. | nothing |
| `src/systems/vegetation/vegetation-generator.js` | Pure: `buildSpecies(preset, seed)` → geometries + collider spec. Deterministic. No scene, camera or editor knowledge. | `three` (BufferGeometry only) |
| `src/systems/vegetation/vegetation-field.js` | Runtime: owns the instance list, chunk grid, LOD bucketing, materials, wind, trunk collider mesh, disposal. | generator, presets, `three` |
| `src/editor/vegetation-editor.js` | Tool: click-to-place / select / delete, GUI settings, JSON round-trip. Owns no geometry. | field, `three` |

Modified:

- `src/editor/scene-editor.js` — new mode, construct the editor, attach/detach/load/payload/export hooks
- `src/main.js` — pass the camera into the editor's update call, and trigger
  `rebuildActiveWorldCollider()` when the trunk collider changes
- `package.json` — `test:vegetation` script

The field is owned by `VegetationEditor`, not by `main.js`. This matches roads and rivers: their
networks are also editor-owned, and they still render during Play because `SceneEditor` is
instantiated unconditionally (`main.js:1440`) and merely switches its tools to mode `'off'`. Placed
vegetation is world content and is visible in every mode.

New test: `scripts/vegetation-test.mjs`.

### Coordinate space

Instance positions are stored in **root-local space**, matching `river-editor.pointOnTerrain()`
which returns `this.root.worldToLocal(hit.point)`. This keeps saved edits valid if the scene root is
ever repositioned, and is consistent with how road and river nodes already serialize.

## The generator

`buildSpecies(preset, seed)` returns:

```
{
  lod0: { bark: BufferGeometry, foliage: BufferGeometry | null },
  lod1: { bark: BufferGeometry, foliage: BufferGeometry | null },
  lod2: { bark: BufferGeometry, foliage: BufferGeometry | null },
  collider: { radius: number, height: number } | null,
  bounds: { radius: number, height: number },
}
```

`bounds` is the species' unscaled horizontal radius and height. It is used for two things: expanding
a chunk's bounding sphere so tall instances near a chunk edge are not culled while still on screen,
and as the trunk-overlap radius for the `avoid roads/rivers` rejection test.

A preset declares trunk profile (base radius, taper, height range, lean), branching rules (levels,
count per level, angle spread, length falloff), canopy layout (cluster count, cluster radius,
vertical distribution), and two colour ramps (bark, foliage). The generator runs a seeded PRNG to
produce a skeleton — trunk, then branches, then canopy anchor points — and places a deformed
low-poly polyhedron at each anchor. Everything merges into at most two geometries per LOD.

`foliage` is `null` for the deadwood presets that have none (dead tree, stump, fallen log).
`collider` is `null` for everything the player walks through (bushes, fern, cattails, stump, fallen
log). Hedge segments get a collider; they are barriers by purpose.

### LOD by regeneration, not decimation

Each LOD is produced by re-running the generator with reduced parameters — fewer branch levels,
fewer and larger canopy clusters, coarser polyhedra — rather than by simplifying LOD0's mesh. This
is less code than a simplifier and produces better silhouettes, because cluster placement is
re-solved for the lower budget instead of being approximated.

LOD2 is a solid blob of ~2–4 merged polyhedra plus a trunk stub. It must preserve the species'
silhouette proportions and mean colour; it is not required to preserve structure.

### Triangle budgets

Caps enforced by test. LOD0 / LOD1 / LOD2:

| Species | Group | Budget | Collider |
|---|---|---|---|
| Broadleaf | Core trees | 1800 / 550 / 90 | yes |
| Conifer | Core trees | 900 / 300 / 60 | yes |
| Birch | Core trees | 1400 / 450 / 80 | yes |
| Shrub | Bushes | 500 / 160 / 40 | no |
| Flowering bush | Bushes | 600 / 200 / 45 | no |
| Fern | Bushes | 350 / 120 / 30 | no |
| Willow | Riverside | 2200 / 700 / 110 | yes |
| Cattails | Riverside | 250 / 90 / 24 | no |
| Dead tree | Deadwood | 700 / 240 / 50 | yes |
| Stump | Deadwood | 200 / 70 / 20 | no |
| Fallen log | Deadwood | 260 / 90 / 24 | no |
| Hedge segment | Deadwood | 400 / 140 / 36 | yes |

Broadleaf LOD0 at 1800 tris is ~2.4× the existing baked `tree_c` (764), satisfying "not really low
poly" while remaining opaque.

### Vertex attributes

Every generated geometry supplies `position`, `normal`, `uv` and `color`. The `color` attribute
carries a baked occlusion ramp — darker where canopy meets trunk and at cluster undersides, brighter
at the crown. For opaque low-poly foliage this is the main thing separating "stylized" from "flat
blob", and it costs nothing at runtime.

**This is load-bearing, not cosmetic.** The shared materials set `vertexColors: true`; a geometry
that omits `color` renders black. This is the same failure that turned the riverbanks black earlier
in the project. The test suite asserts the attribute's presence on every geometry of every species
at every LOD.

### Variants

**3 variants per species**, each a different seed, generated lazily on first use and cached. Bounded
geometry memory and bounded draw calls. Per-instance yaw, non-uniform scale and colour tint multiply
the apparent variety well beyond 3.

Device tier 1 and 2 generate only 2 variants (see Device tiers). An instance referencing variant
index 2 on a 2-variant device falls back to `index % variantCount`, so a world authored on desktop
loads correctly on a phone.

## Runtime rendering

### Two materials, system-wide

`barkMaterial` and `foliageMaterial`, both `MeshStandardMaterial` with `vertexColors: true`, shared
by every species. Draw calls therefore scale with chunks × variants × LODs in view, never with the
number of species.

Per-instance hue variation uses `InstancedMesh.setColorAt` (`instanceColor`). This composes with the
baked ramp rather than replacing it: Three.js emits `vColor *= color` for `USE_COLOR` then
`vColor.xyz *= instanceColor.xyz` for `USE_INSTANCING_COLOR`, so both apply.

### Chunked instancing

Instances live in one flat array on the field. A spatial grid with **80 m cells** buckets them into
`InstancedMesh` objects keyed `chunkId : speciesId : variantIndex : lod`. Meshes are allocated
lazily and only when non-empty.

Chunking exists for frustum culling. `InstancedMesh` is culled as a unit by its bounding sphere, so
a single mesh spanning the whole map is never rejected and every tree is submitted every frame.
Spatially compact chunks restore culling, and because a chunk is compact its instances nearly always
share one LOD — so a distant chunk typically costs one draw call per part.

### LOD selection and re-bucketing

The three tier numbers per device tier are `[d01, d12, cull]`:

- instance closer than `d01` → LOD0
- between `d01` and `d12` → LOD1
- between `d12` and `cull` → LOD2
- beyond `cull` → not emitted at all

A whole chunk is skipped when the camera-to-chunk distance, minus the chunk's bounding radius,
exceeds `cull`. This is a cheap rejection ahead of any per-instance work; Three.js frustum culling
then handles off-screen chunks that are within range.

Thresholds use **hysteresis**: an instance must cross a boundary by **15% of that boundary's
distance** before demoting to the cheaper tier, so with `d01 = 70` the 0→1 transition happens at 70 m
but 1→0 does not happen until 60.9 m. Without this, an instance sitting exactly on a boundary flips
tier on every re-bucket.

Re-bucketing runs only when:

1. the camera has moved more than **3 m** since the last re-bucket, or
2. the instance list changed (placement, deletion, transform edit).

Between re-buckets no matrix is written, so `instanceMatrix` keeps `StaticDrawUsage`, consistent with
`sunflowers.js:170`.

### Wind

`foliageMaterial.onBeforeCompile` injects a vertex-shader sway. Phase derives from
`instanceMatrix[3][0]` and `instanceMatrix[3][2]` — the pattern already used by the grass system at
`main.js:2156` — so each instance moves independently with no per-instance CPU cost. Amplitude
scales with local vertex height, so crowns move and trunk bases do not. One `uTime` uniform.

`barkMaterial` does not sway. Trunks staying rigid while canopies move is both cheaper and more
correct.

## Editor

### Mode

A new mode `Plant Vegetation` joins the existing mode maps. `MODE_TO_ROAD_MODE` and
`MODE_TO_RIVER_MODE` map it to `'off'`; a new `MODE_TO_VEGETATION_MODE` maps every existing mode to
`'off'` and `Plant Vegetation` to `'plant'`.

### Interactions

- **LMB click on terrain** — plants one instance. Ground point comes from a terrain raycast
  following `river-editor.pointOnTerrain()`, which already skips `InstancedMesh`, `ignoreCollision`
  and `sceneEditorOwned` objects — so planted vegetation never blocks a subsequent ground pick.
- **LMB click on an existing instance** — a separate raycast against the field's meshes yields
  `instanceId`. A hidden proxy `Object3D` is created at that instance's transform and
  `TransformControls` attaches to it; on `objectChange` the proxy transform is written back to the
  instance record and the owning chunk is marked dirty. Deselecting disposes the proxy.
- **Del with an instance selected** — removes it.

Click-versus-drag is disambiguated by the 36 px² movement threshold already used in
`scene-editor.handleItemPointerUp()`.

### Settings

Species dropdown listing all 12 presets plus three randomizing entries:

- `Any tree` — broadleaf, conifer, birch, willow, dead tree
- `Any bush` — shrub, flowering bush, fern
- `Any` — all 12

Plus scale min/max, yaw randomization on/off, max slope, `snap to ground`, `avoid roads/rivers`.
`Clear Vegetation` follows the existing confirm-dialog pattern used by Clear Roads / Clear Rivers.

### Randomization is rolled once and stored

Variant index, yaw, per-axis scale within range, and tint are chosen at placement time and written
into the instance record. They are never re-derived at load. Reload must reproduce the authored world
exactly — the same stability requirement that drove keying river naturalness to world XZ rather than
to sample index.

### Avoiding roads and rivers

`RoadNetwork` exposes `nearestNode` but no centreline-distance query, and adding one is out of scope.
The check is therefore done by **raycast against the placed surfaces**, which works uniformly for both
and needs no new network API: from `groundPoint + up * 2`, cast straight down against the road group
and the river water/bank groups. A hit within 2.5 m rejects the placement.

The test is applied at the four compass points of the instance's `bounds.radius` as well as at the
centre, so a trunk is rejected when its footprint clips a road edge rather than only when its pivot
sits on the surface.

Rejection is silent; the click simply plants nothing.

## Collision

Trunk-only, via geometry rather than new collision code.

Each instance with a non-null `collider` contributes a **6-sided prism** (sides only, no caps — the
player cannot reach the top) at its trunk radius, scaled by the instance's horizontal scale. All
prisms merge into **one geometry** on a single mesh per field, configured exactly as the MCC interior
colliders are: `visible: true`, `material.visible: false`, `userData.ignoreCollision: false`. This
makes `buildWorldCollider` pick it up with no changes to `collision.js`.

Cost: 12 triangles per collidable instance; 200 trees ≈ 2400 triangles.

The collider mesh is rebuilt when the instance list changes, and the existing
`rebuildActiveWorldCollider()` path in `main.js` is triggered afterwards.

Canopies, bushes, ferns, cattails, stumps and fallen logs contribute nothing.

## Persistence

`buildPayload()` gains a `vegetation` key. **`EDIT_VERSION` stays at 1** — adding a key is
backward-compatible (older payloads simply have no vegetation), whereas bumping the version would
invalidate every saved road and river edit already on disk and in localStorage.

Instances serialize as packed arrays rather than objects, to keep the file small:

```
[speciesId, x, y, z, yaw, sx, sy, sz, tint]
```

`speciesId` is a stable string key from the presets. `tint` is a packed 24-bit integer.

Wiring, mirroring roads and rivers exactly:

- `attachScene` — `vegetationEditor.attach(root)` then `load(payload.vegetation ?? {})`
- `detachScene` — `vegetationEditor.detach()`
- `buildPayload` — `vegetation: this.vegetationEditor.toJSON()`
- `beginExport` — a vegetation restore hook composed with the road and river hooks
- `update(args)` — `scene-editor.update()` currently returns `riverEditor.update(args)` directly; it
  must be changed to call vegetation's update as well as river's, and preserve the river return value

Because persistence rides the per-scene `scene-edits/<sceneKey>.json` mechanism, vegetation works in
every scene with no per-scene wiring.

## Device tiers

`selectVegetationTier()` mirrors the `navigator.deviceMemory` policy in `selectFacilityMinimumLOD()`
(`facility-lod.js:449`): `≤2 → 2`, `≤4 → 1`, else `0`.

The `d01`/`d12`/`cull` values below were originally chosen before the generator existed, assuming
trees ~7.6 units tall. Built trees actually measure 10.6-14.6 units, so at the original distances a
tree still filled roughly a quarter of screen height at `d01` and the LOD0→LOD1 swap happened in
plain view. The values were scaled up (ratios between tiers preserved) once real measurements showed
the taller heights.

| Tier | Variants | Wind | `d01` / `d12` / `cull` (m) | Foliage shadows |
|---|---|---|---|---|
| 0 — desktop | 3 | on | 70 / 140 / 260 | cast |
| 1 — mid Android | 2 | on | 52 / 105 / 195 | off |
| 2 — low Android | 2 | off | 35 / 75 / 145 | off |

Trunks cast shadows on every tier: it is cheap and it is what visually grounds the tree. Foliage
shadow casting is cut first, because it means a second full pass over the heaviest geometry in the
system.

## Placement rules

- **No slope tilt.** Trees, bushes and deadwood stay vertical regardless of terrain slope — that is
  how they grow, and tilting them produces the characteristic "pasted perpendicular to the hillside"
  artifact. Cattails are the sole exception and may lean.
- **Base sink of 0.15 m** below the sampled ground point, so a trunk on a slope shows no gap on its
  uphill side.
- **Max slope** rejects placement above the configured angle, sampled from the hit face normal.

## Testing

`scripts/vegetation-test.mjs`, headless in Node like `river-geometry-test.mjs`:

1. **Determinism** — `buildSpecies(preset, seed)` twice yields an identical position hash, for every
   preset.
2. **Budgets** — every LOD is within its cap from the table above.
3. **LOD monotonicity** — triangle count strictly decreases LOD0 > LOD1 > LOD2 for every species.
4. **Attributes** — `position`, `normal`, `uv`, `color` present on every geometry of every species at
   every LOD. Guards the black-material failure directly.
5. **Bounds** — trunk base at y ≈ 0 (within the sink tolerance), foliage above the base, bounding box
   within the preset's declared range.
6. **Collider correctness** — one prism per collidable instance, none for pass-through species, and
   prism radius ≥ the species' trunk radius so the visual never protrudes from its collider.
7. **Round-trip** — `toJSON()` → `load()` is identity over the instance list, including variant, yaw,
   scale and tint.
8. **LOD stability** — a simulated camera path across a threshold produces no oscillation, verifying
   the hysteresis margin.
9. **Variant fallback** — an instance referencing variant 2 loads on a 2-variant tier without error
   and resolves to a valid variant.

`scripts/smoke-test.mjs` gains a case that plants a seeded 300-instance mixed-species field spread
over roughly 300 × 300 m, positions the camera inside it, and asserts, from `renderer.info`:

- vegetation draw calls in view ≤ **60**
- vegetation triangles in view ≤ **180,000**
- no WebGL or shader-compile errors on the console

These are ceilings, not targets. They exist to catch the chunk × variant × LOD draw-call blowup named
in Risks, and they run under software GL — so they validate counts, not real GPU frame time. Actual
Android frame time is only measurable on the device.

## Risks

- **Procedural quality is iterative.** The first generator output will not look good; the presets
  will need visual tuning that only the user can judge. Mitigated by keeping presets as pure data,
  so tuning never touches generator logic, and by shipping a debug scene that renders all 12 species
  in a row for side-by-side review.
- **Chunk + variant + LOD multiplies draw calls** if many species are mixed densely in one area. The
  smoke-test ceiling is the guard; if it trips, the mitigation is merging bark across variants within
  a chunk, since bark shares one material.
- **`update()` signature change in `scene-editor.js`** currently returns river's value directly.
  A careless edit drops the river return and breaks water interaction. Called out explicitly above.
