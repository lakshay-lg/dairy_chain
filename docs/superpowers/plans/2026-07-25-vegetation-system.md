# Vegetation System Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add procedurally generated trees, bushes, riverside plants and deadwood to the world, placed one-per-click in the editor with a randomly chosen variant, rendered as opaque chunked instances with three LOD tiers so it stays within an Android frame budget.

**Architecture:** A pure generator (`vegetation-generator.js`) turns data-only presets (`species-presets.js`) into per-LOD `BufferGeometry`. A runtime field (`vegetation-field.js`) owns the instance list and buckets it into `InstancedMesh` objects keyed by spatial chunk × species × variant × LOD, re-bucketing only when the camera moves far enough to change a tier. An editor tool (`vegetation-editor.js`) is a peer of `RoadEditor`/`RiverEditor` and rides the existing per-scene `scene-edits` persistence.

**Tech Stack:** Three.js 0.160 (ESM via importmap from unpkg, no bundler), lil-gui 0.19.1, Puppeteer for headless geometry tests.

**Spec:** `docs/superpowers/specs/2026-07-25-vegetation-system-design.md`

## Global Constraints

Every task's requirements implicitly include this section.

- **Never run `git commit`, `git add`, `git checkout`, or `git init`.** This repository is deliberately kept uncommitted; the git root is `~/Code` and spans unrelated projects. Where a normal plan would commit, this plan verifies instead.
- **Do not modify `public/assets/models/environments/original-main-map.glb`.**
- **Do not change existing placement-anchor calculations, or exterior MCC/MPP/Cold Storage LOD behaviour.**
- **`EDIT_VERSION` in `src/editor/scene-editor.js` stays at `1`.** Adding a payload key is backward-compatible; bumping the version invalidates every saved road and river edit already on disk and in localStorage.
- **Three.js 0.160 only, imported as `'three'`.** No bundler, no new npm dependencies, no new importmap entries. CSS/config ship as JS modules.
- **Instance positions are root-local**, matching `river-editor.pointOnTerrain()` which returns `this.root.worldToLocal(hit.point)`.
- **Every generated geometry must carry `position`, `normal`, `uv`, `color`, and `swayWeight`.** The shared materials set `vertexColors: true`; a geometry missing `color` renders **black**. This exact failure already happened once in this project on the riverbanks.
- **Never put an `InstancedBufferAttribute` on a generated geometry.** Geometries are shared across many `InstancedMesh` objects with different counts; a geometry-level instanced attribute would be shared across chunks and corrupt. Per-instance variation comes only from `instanceMatrix` and `instanceColor`.
- **Any material using `onBeforeCompile` must also set `customProgramCacheKey`**, or Three.js reuses an uncustomised cached program (see `sunflowers.js:142-144`).
- **Tests run in Puppeteer against a fixture HTML page**, not bare Node — the modules import `three` from an importmap. Follow `scripts/river-geometry-test.mjs` + `scripts/fixtures/river-geometry.html`.
- **`page.evaluate` returns data over a JSON channel: `Infinity` and `NaN` become `null`.** Never return them from a browser-side measurement; convert to a sentinel number or a boolean first.
- Set `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome` if Puppeteer's bundled Chrome is missing.

## Deviations from the spec (deliberate, with reasons)

1. **Sway amplitude comes from a baked `swayWeight` vertex attribute, not from local vertex height.** The spec said height-scaled. With one shared `foliageMaterial` a uniform cannot carry per-species height, so a fixed coefficient produces a 0.64 m wobble on an 8 m crown. A normalised non-instanced attribute is the same intent done correctly, and additionally lets ferns and cattails sway along their whole length while tree trunks stay rigid.
2. **The generator has six form builders, not one algorithm.** `tree`, `bush`, `blades`, `log`, `stump`, `hedge`. One algorithm cannot honestly cover both an oak and a cattail. They share all helpers (PRNG, prism, blob, sink, colour ramp); only anchor layout differs.

## File Structure

| File | Responsibility |
|---|---|
| `src/systems/vegetation/species-presets.js` | **New.** Data only: 12 preset parameter blocks, group membership, budgets. Imports nothing. |
| `src/systems/vegetation/vegetation-generator.js` | **New.** Pure. `buildSpecies(preset, seed)` → per-LOD geometries + collider spec + bounds. Imports only `three`. |
| `src/systems/vegetation/vegetation-field.js` | **New.** Runtime: instance list, chunk grid, LOD bucketing, shared materials, wind, trunk collider, disposal. |
| `src/editor/vegetation-editor.js` | **New.** Tool: click place/select/delete, GUI config, JSON round-trip, export hook. Owns no geometry. |
| `src/editor/scene-editor.js` | **Modify.** New mode, construct the editor, attach/detach/load/payload/export/update wiring. |
| `src/main.js` | **Modify.** Forward the collider-changed signal into `rebuildActiveWorldCollider()`. |
| `scripts/fixtures/vegetation.html` | **New.** Importmap-only fixture page, mirroring `river-geometry.html`. |
| `scripts/fixtures/vegetation-review.html` | **New.** Renders all 12 species side by side for visual tuning. |
| `scripts/vegetation-test.mjs` | **New.** Headless geometry + field regressions. |
| `scripts/smoke-test.mjs` | **Modify.** Draw-call and triangle ceilings for a seeded 300-instance field. |
| `package.json` | **Modify.** Add `test:vegetation`. |

---

### Task 1: Species presets and test harness scaffold

**Files:**
- Create: `src/systems/vegetation/species-presets.js`
- Create: `scripts/fixtures/vegetation.html`
- Create: `scripts/vegetation-test.mjs`
- Modify: `package.json:14` (add script after `test:interior`)

**Interfaces:**
- Consumes: nothing.
- Produces: `SPECIES_PRESETS` (frozen object keyed by species id), `SPECIES_IDS` (string[] of all 12 in display order), `PICKER_GROUPS` (`{ tree: string[], bush: string[], all: string[] }`). Each preset has exactly these fields: `id`, `label`, `group`, `form`, `trunk`, `branches`, `canopy`, `bark`, `foliage`, `budget`, `collider`, `boundsMax`, `sway`.

- [ ] **Step 1: Write the failing test**

Create `scripts/vegetation-test.mjs`:

```js
// Geometry and runtime regressions for the vegetation system.
//
// Needs a browser because the modules import three from the importmap.
// Set PUPPETEER_EXECUTABLE_PATH if puppeteer's bundled Chrome is not installed.
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();

let browser;
const failures = [];
try {
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/vegetation.html`, {
        waitUntil: 'domcontentloaded', timeout: 60_000,
    });

    const presets = await page.evaluate(async () => {
        const { SPECIES_PRESETS, SPECIES_IDS, PICKER_GROUPS } = await import('/src/systems/vegetation/species-presets.js');
        const FORMS = ['tree', 'bush', 'blades', 'log', 'stump', 'hedge'];
        return SPECIES_IDS.map((id) => {
            const p = SPECIES_PRESETS[id];
            return {
                id,
                present: Boolean(p),
                idMatches: p?.id === id,
                formValid: FORMS.includes(p?.form),
                budgetOk: Array.isArray(p?.budget) && p.budget.length === 3
                    && p.budget.every((n) => Number.isFinite(n) && n > 0)
                    && p.budget[0] > p.budget[1] && p.budget[1] > p.budget[2],
                boundsOk: Number.isFinite(p?.boundsMax?.radius) && p.boundsMax.radius > 0
                    && Number.isFinite(p?.boundsMax?.height) && p.boundsMax.height > 0,
                hasParts: Boolean(p?.bark) || Boolean(p?.foliage),
                swayOk: Number.isFinite(p?.sway) && p.sway >= 0 && p.sway <= 1,
                labelOk: typeof p?.label === 'string' && p.label.length > 0,
            };
        }).concat([{
            id: '__meta__',
            present: SPECIES_IDS.length === 12,
            idMatches: Object.keys(SPECIES_PRESETS).length === 12,
            formValid: PICKER_GROUPS.tree.length === 5,
            budgetOk: PICKER_GROUPS.bush.length === 3,
            boundsOk: PICKER_GROUPS.all.length === 12,
            hasParts: PICKER_GROUPS.all.every((sid) => SPECIES_IDS.includes(sid)),
            swayOk: true,
            labelOk: true,
        }]);
    });

    for (const row of presets) {
        for (const [key, ok] of Object.entries(row)) {
            if (key === 'id') continue;
            if (!ok) failures.push(`${row.id}: failed check "${key}"`);
        }
    }
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

assert.equal(failures.length, 0, `\n- ${failures.join('\n- ')}\n`);
console.log('Vegetation tests passed.');
```

- [ ] **Step 2: Create the fixture page**

Create `scripts/fixtures/vegetation.html`:

```html
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <title>Vegetation fixture</title>
    <!-- Importmap only: vegetation-test.mjs dynamically imports the real
         vegetation modules here without booting the whole scene. -->
    <script type="importmap">
        {
            "imports": {
                "three": "https://unpkg.com/three@0.160.0/build/three.module.js"
            }
        }
    </script>
</head>

<body></body>

</html>
```

- [ ] **Step 3: Add the npm script**

In `package.json`, after the `"test:interior"` line:

```json
    "test:vegetation": "node scripts/vegetation-test.mjs"
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `npm run test:vegetation`
Expected: FAIL — a page error that `/src/systems/vegetation/species-presets.js` cannot be resolved.

- [ ] **Step 5: Write the presets**

Create `src/systems/vegetation/species-presets.js`:

```js
// Data-only vegetation species definitions. Imports nothing so it can be read
// from a test fixture, from the generator, and from the editor GUI alike.
//
// `form` selects which builder in vegetation-generator.js handles the species.
// One algorithm cannot honestly cover both an oak and a cattail, so there are
// six; they share every helper and differ only in how anchors are laid out.
//
// `budget` is [lod0, lod1, lod2] triangle CAPS, asserted by the test suite. They
// are ceilings, not targets — coming in under is fine and desirable.
//
// `sway` is the wind coefficient for this species, 0 = rigid. It scales the
// baked per-vertex swayWeight, so a value here is comparable across species
// regardless of their height.
//
// `collider` non-null means the trunk blocks the player. Everything the player
// should walk through leaves it null.

export const SPECIES_PRESETS = Object.freeze({
    broadleaf: {
        id: 'broadleaf', label: 'Broadleaf Tree', group: 'Core trees', form: 'tree',
        trunk: { height: [4.4, 6.6], baseRadius: 0.28, taper: 0.5, sides: 7, lean: 0.06, segments: 3 },
        branches: { levels: 2, perLevel: [4, 3], spread: [0.55, 0.85], lengthFactor: [0.46, 0.34], sides: 5 },
        canopy: { clusters: 11, radius: [1.0, 1.65], spread: 1.9, rise: [0.5, 1.0], detail: 1 },
        bark: { top: 0x6b5238, bottom: 0x4a3928 },
        foliage: { top: 0x74a842, bottom: 0x33562a },
        budget: [1800, 550, 90], collider: { radiusScale: 1.15 },
        boundsMax: { radius: 2.6, height: 7.6 }, sway: 0.09,
    },
    conifer: {
        id: 'conifer', label: 'Conifer', group: 'Core trees', form: 'tree',
        trunk: { height: [6.0, 8.4], baseRadius: 0.24, taper: 0.35, sides: 6, lean: 0.02, segments: 3 },
        branches: { levels: 1, perLevel: [5], spread: [1.05], lengthFactor: [0.3], sides: 4 },
        canopy: { clusters: 6, radius: [0.85, 1.6], spread: 0.55, rise: [0.25, 0.98], detail: 0, cone: true },
        bark: { top: 0x5a4530, bottom: 0x3d2f20 },
        foliage: { top: 0x2f5d3a, bottom: 0x1e3f27 },
        budget: [900, 300, 60], collider: { radiusScale: 1.1 },
        boundsMax: { radius: 1.9, height: 9.0 }, sway: 0.045,
    },
    birch: {
        id: 'birch', label: 'Birch', group: 'Core trees', form: 'tree',
        trunk: { height: [5.6, 7.8], baseRadius: 0.17, taper: 0.62, sides: 6, lean: 0.09, segments: 4 },
        branches: { levels: 2, perLevel: [3, 2], spread: [0.4, 0.7], lengthFactor: [0.38, 0.3], sides: 4 },
        canopy: { clusters: 8, radius: [0.8, 1.35], spread: 1.5, rise: [0.55, 1.0], detail: 1 },
        bark: { top: 0xd8d2c4, bottom: 0xa9a293 },
        foliage: { top: 0x8cbf52, bottom: 0x4a7a30 },
        budget: [1400, 450, 80], collider: { radiusScale: 1.2 },
        boundsMax: { radius: 2.0, height: 8.5 }, sway: 0.12,
    },
    shrub: {
        id: 'shrub', label: 'Shrub', group: 'Bushes', form: 'bush',
        trunk: { height: [0.18, 0.3], baseRadius: 0.07, taper: 0.7, sides: 5, lean: 0.1, segments: 1 },
        branches: null,
        canopy: { clusters: 5, radius: [0.42, 0.7], spread: 0.55, rise: [0.1, 0.7], detail: 1 },
        bark: { top: 0x54452f, bottom: 0x3d3222 },
        foliage: { top: 0x5f9440, bottom: 0x355926 },
        budget: [500, 160, 40], collider: null,
        boundsMax: { radius: 1.2, height: 1.5 }, sway: 0.16,
    },
    floweringBush: {
        id: 'floweringBush', label: 'Flowering Bush', group: 'Bushes', form: 'bush',
        trunk: { height: [0.16, 0.26], baseRadius: 0.06, taper: 0.7, sides: 5, lean: 0.12, segments: 1 },
        branches: null,
        // The colour ramp does the blooms: the occlusion ramp already puts `top`
        // on outward-facing crown faces, so a pink top reads as flowers over
        // green shade with no extra mechanism.
        canopy: { clusters: 6, radius: [0.36, 0.62], spread: 0.5, rise: [0.1, 0.75], detail: 1 },
        bark: { top: 0x54452f, bottom: 0x3d3222 },
        foliage: { top: 0xd07fae, bottom: 0x3a6029 },
        budget: [600, 200, 45], collider: null,
        boundsMax: { radius: 1.1, height: 1.4 }, sway: 0.16,
    },
    fern: {
        id: 'fern', label: 'Fern', group: 'Bushes', form: 'blades',
        trunk: null, branches: null,
        canopy: { clusters: 9, radius: [0.34, 0.58], spread: 0.12, rise: [0.0, 0.3], detail: 0, arch: 0.75, width: 0.11 },
        bark: null,
        foliage: { top: 0x6fae4a, bottom: 0x3c6b28 },
        budget: [350, 120, 30], collider: null,
        boundsMax: { radius: 0.95, height: 1.0 }, sway: 0.22,
    },
    willow: {
        id: 'willow', label: 'Willow', group: 'Riverside', form: 'tree',
        trunk: { height: [3.4, 4.8], baseRadius: 0.34, taper: 0.55, sides: 7, lean: 0.14, segments: 3 },
        branches: { levels: 2, perLevel: [5, 4], spread: [0.75, 1.15], lengthFactor: [0.5, 0.42], sides: 4 },
        canopy: { clusters: 6, radius: [1.1, 1.7], spread: 2.1, rise: [0.6, 1.0], detail: 1, droop: { count: 22, segments: 4, length: [1.4, 2.6], sides: 3, width: 0.06 } },
        bark: { top: 0x6a5a42, bottom: 0x46392a },
        foliage: { top: 0x9cbf63, bottom: 0x5c7f3c },
        budget: [2200, 700, 110], collider: { radiusScale: 1.15 },
        boundsMax: { radius: 3.3, height: 7.2 }, sway: 0.15,
    },
    cattails: {
        id: 'cattails', label: 'Cattails', group: 'Riverside', form: 'blades',
        trunk: null, branches: null,
        canopy: { clusters: 7, radius: [0.9, 1.5], spread: 0.16, rise: [0.0, 0.2], detail: 0, arch: 0.25, width: 0.055, vertical: true },
        bark: null,
        foliage: { top: 0x93a95c, bottom: 0x5d6b34 },
        budget: [250, 90, 24], collider: null,
        boundsMax: { radius: 0.7, height: 1.9 }, sway: 0.24,
    },
    deadTree: {
        id: 'deadTree', label: 'Dead Tree', group: 'Deadwood', form: 'tree',
        trunk: { height: [3.8, 5.6], baseRadius: 0.26, taper: 0.42, sides: 6, lean: 0.16, segments: 3 },
        branches: { levels: 2, perLevel: [4, 3], spread: [0.8, 1.1], lengthFactor: [0.44, 0.32], sides: 4 },
        canopy: null,
        bark: { top: 0x6f6355, bottom: 0x4a4238 },
        foliage: null,
        budget: [700, 240, 50], collider: { radiusScale: 1.15 },
        boundsMax: { radius: 2.3, height: 6.5 }, sway: 0,
    },
    stump: {
        id: 'stump', label: 'Stump', group: 'Deadwood', form: 'stump',
        // segments must be >= 3. Task 2 derives segment count as
        // round(segments * lodDetail) with details 1.0/0.5/0.34, so a
        // 2-segment trunk collapses to 1 at BOTH lod1 and lod2 and fails the
        // strict triangle-monotonicity assertion. No detail value fixes it.
        trunk: { height: [0.34, 0.62], baseRadius: 0.32, taper: 0.82, sides: 9, lean: 0.04, segments: 3 },
        branches: null, canopy: null,
        bark: { top: 0x6f6355, bottom: 0x463f34 },
        foliage: null,
        // 9 sides = 18 side triangles + a 7-triangle top cap = 25 per segment,
        // so lod2's single segment needs a cap above 25.
        budget: [200, 70, 30], collider: null,
        boundsMax: { radius: 0.75, height: 0.8 }, sway: 0,
    },
    fallenLog: {
        id: 'fallenLog', label: 'Fallen Log', group: 'Deadwood', form: 'log',
        trunk: { height: [2.2, 3.6], baseRadius: 0.23, taper: 0.85, sides: 8, lean: 0.1, segments: 3 },
        branches: null, canopy: null,
        bark: { top: 0x655a4a, bottom: 0x413a30 },
        foliage: null,
        budget: [260, 90, 24], collider: null,
        boundsMax: { radius: 1.9, height: 0.7 }, sway: 0,
    },
    hedgeSegment: {
        id: 'hedgeSegment', label: 'Hedge Segment', group: 'Deadwood', form: 'hedge',
        trunk: { height: [0.2, 0.3], baseRadius: 0.06, taper: 0.8, sides: 4, lean: 0, segments: 1 },
        branches: null,
        canopy: { clusters: 5, radius: [0.5, 0.66], spread: 1.5, rise: [0.35, 0.8], detail: 1, along: 2.2 },
        bark: { top: 0x4a3c2a, bottom: 0x352b1e },
        foliage: { top: 0x4f8036, bottom: 0x2c4a20 },
        // 440, not 400: the LOD0 canopy is 5 clusters x IcosahedronGeometry(1,1)
        // = 5 x 80 = exactly 400 triangles, so a 400 cap left no room for the
        // 8-triangle trunk (4 sides, and taper 0.8 puts the top radius at 0.012,
        // below emitPrism's 0.04 cap threshold, so there is no end cap).
        budget: [440, 140, 36], collider: { radiusScale: 3.4 },
        boundsMax: { radius: 1.5, height: 1.7 }, sway: 0.07,
    },
});

// Display order for the editor dropdown.
export const SPECIES_IDS = Object.freeze([
    'broadleaf', 'conifer', 'birch',
    'shrub', 'floweringBush', 'fern',
    'willow', 'cattails',
    'deadTree', 'stump', 'fallenLog', 'hedgeSegment',
]);

// Membership for the randomizing dropdown entries. Willow and the dead tree
// count as trees; the fern counts as a bush.
export const PICKER_GROUPS = Object.freeze({
    tree: Object.freeze(['broadleaf', 'conifer', 'birch', 'willow', 'deadTree']),
    bush: Object.freeze(['shrub', 'floweringBush', 'fern']),
    all: SPECIES_IDS,
});
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm run test:vegetation`
Expected: PASS — `Vegetation tests passed.`

- [ ] **Step 7: Verify nothing else regressed**

Run: `npm run check && npm run test:river`
Expected: both pass. No existing file was modified except `package.json`.

---

### Task 2: Generator — PRNG, bark geometry, collider spec

Delivers the three species that have no foliage at all (`deadTree`, `stump`, `fallenLog` are bark-only), so this task ships complete, reviewable species rather than half of every species.

**Files:**
- Create: `src/systems/vegetation/vegetation-generator.js`
- Modify: `src/systems/vegetation/species-presets.js` (`stump.trunk.segments` + `stump.budget` per
  Step 0; every preset's `boundsMax` per Step 0b. No other field in this file changes.)
- Modify: `scripts/vegetation-test.mjs` (append a second measurement block)

**Interfaces:**
- Consumes: `SPECIES_PRESETS`, `SPECIES_IDS` from Task 1.
- Produces:
  - `makeRng(seed) -> () => number` — mulberry32, returns [0,1).
  - `buildSpecies(preset, seed) -> { lod0, lod1, lod2, collider, bounds }` where each `lodN` is `{ bark: BufferGeometry|null, foliage: BufferGeometry|null }`, `collider` is `{ radius, height }|null`, `bounds` is `{ radius, height }`.
  - `countTriangles(geometry) -> number`.
  - `LOD_COUNT = 3`.

- [ ] **Step 0: Correct the `stump` preset**

Task 1 shipped `stump` with `trunk.segments: 2` and `budget: [200, 70, 30]`. Two segments cannot
split three ways: this task derives segment count as `round(segments * lodDetail)` with details
`1.0 / 0.5 / 0.34`, so `round(2*0.5)` and `round(2*0.34)` are both `1` and LOD1/LOD2 emit identical
triangle counts, failing Step 1's strict monotonicity assertion. No detail value avoids it.

In `src/systems/vegetation/species-presets.js`, change the `stump` preset's `trunk.segments` from
`2` to `3`, and verify its `budget` reads `[200, 70, 30]`. If the budget still reads
`[200, 70, 20]`, correct it to `[200, 70, 30]`: with 9 sides each segment is 18 side triangles plus
a 7-triangle top cap = 25, so LOD2's single segment needs a cap above 25.

Change nothing else in that file. Expected triangle counts after this fix: 75 / 50 / 25.

- [ ] **Step 0b: Re-derive every `boundsMax` from measurement**

The `boundsMax` values Task 1 shipped were authored by hand before the generator existed and do not
match what it produces. Measured against seed 1234: `broadleaf` height 8.95 vs 7.6, `conifer` radius
2.75 vs 1.9, `birch` height 9.50 vs 8.5, `deadTree` radius 2.83 vs 2.3 and height 7.05 vs 6.5. Only
`willow` fits. The cause is legitimate generator behaviour, not a bug: `buildSpecies.bounds` is the
envelope across **all three** LODs, and `LOD_SCALES[1].radius = 1.05` / `[2].radius = 1.15`
deliberately fatten the lower tiers to hold the silhouette, so the envelope is wider than LOD0's
shape.

`boundsMax` is a **runaway detector**, not a shape specification. Its job is to catch a branch-spread
or scale bug that throws geometry many units out — not to pin down normal seed-to-seed variation. So
derive it mechanically rather than by taste.

**Derive it only for a species whose geometry is COMPLETE in this task.** `buildFoliage` is a stub
here, so only the three presets with `foliage: null` — `deadTree`, `stump`, `fallenLog` — have their
final shape. Measuring the other nine yields a bark-only skeleton that does not represent them: a
`branches: null` bush measures a bare trunk stub (`shrub` 0.11 radius, `hedgeSegment` 0.069), which
would set a ceiling its own `canopy.along: 2.2` and `canopy.radius` exceed by more than 15×. Task 3
derives those nine, once foliage exists.

1. After the generator is working (do this at the end, once Steps 3-5 are in), for **`deadTree`,
   `stump` and `fallenLog` only**, call `buildSpecies(preset, seed)` for **each** of these seeds:
   `1234, 9999, 4242, 777, 31337`. **Leave the other nine presets' `boundsMax` at their Task 1
   hand-authored values** — they are not bounds-asserted in this task, since only these three are
   strict.
2. Take the maximum `bounds.radius` and maximum `bounds.height` across those five builds.
3. Set `boundsMax.radius` and `boundsMax.height` to that maximum × **1.2**, rounded **up** to one
   decimal place.

Five seeds plus 20% headroom accepts ordinary variation while still failing loudly on a runaway.
Record the measured maxima and the resulting values in your report so the reviewer can check the
arithmetic without re-running anything.

Do not change any other preset field to make bounds fit, and do not touch `LOD_SCALES`.

- [ ] **Step 1: Write the failing test**

In `scripts/vegetation-test.mjs`, insert this block after the preset `for` loop and before the `} finally {`:

```js
    const bark = await page.evaluate(async () => {
        const { SPECIES_PRESETS, SPECIES_IDS } = await import('/src/systems/vegetation/species-presets.js');
        const { buildSpecies, countTriangles } = await import('/src/systems/vegetation/vegetation-generator.js');

        const hash = (geo) => {
            if (!geo) return 'null';
            const a = geo.getAttribute('position').array;
            let h = 2166136261;
            for (let i = 0; i < a.length; i += 1) {
                h ^= Math.round(a[i] * 4096) | 0;
                h = Math.imul(h, 16777619);
            }
            return (h >>> 0).toString(36);
        };
        const REQUIRED = ['position', 'normal', 'uv', 'color', 'swayWeight'];

        return SPECIES_IDS.map((id) => {
            const preset = SPECIES_PRESETS[id];
            const a = buildSpecies(preset, 1234);
            const b = buildSpecies(preset, 1234);
            const c = buildSpecies(preset, 9999);
            const lods = [a.lod0, a.lod1, a.lod2];

            const missing = [];
            let minBaseY = 1e9;
            let maxY = -1e9;
            let maxRadius = 0;
            for (let i = 0; i < lods.length; i += 1) {
                for (const part of ['bark', 'foliage']) {
                    const geo = lods[i][part];
                    if (!geo) continue;
                    for (const name of REQUIRED) {
                        if (!geo.getAttribute(name)) missing.push(`lod${i}.${part}.${name}`);
                    }
                    geo.computeBoundingBox();
                    const bb = geo.boundingBox;
                    minBaseY = Math.min(minBaseY, bb.min.y);
                    maxY = Math.max(maxY, bb.max.y);
                    maxRadius = Math.max(maxRadius,
                        Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z));
                }
            }

            const tris = lods.map((l) => countTriangles(l.bark) + countTriangles(l.foliage));
            // `fern` and `cattails` have bark: null, and in Task 2 foliage is
            // still a stub — so they produce no geometry at all. Hashing
            // `lod0.bark` for them compares 'null' to 'null', which makes
            // `deterministic` vacuously true and `seedVaries` IMPOSSIBLE.
            // Measure whichever part exists, and record whether anything does.
            const anyGeometry = lods.some((l) => l.bark || l.foliage);
            const partOf = (built) => built.lod0.bark ?? built.lod0.foliage;
            return {
                id,
                anyGeometry,
                deterministic: hash(partOf(a)) === hash(partOf(b)),
                // No species is exempt where geometry exists: every form draws
                // its height and lean from the rng, so a different seed must
                // change the geometry. Species with no geometry yet are skipped
                // by the assertion below, not silently passed here.
                seedVaries: anyGeometry ? hash(partOf(a)) !== hash(partOf(c)) : null,
                missingAttributes: missing,
                barkPresent: preset.bark ? Boolean(a.lod0.bark) : true,
                barkAbsent: preset.bark ? true : a.lod0.bark === null,
                tris,
                budget: preset.budget,
                withinBudget: tris.every((t, i) => t <= preset.budget[i]),
                monotonic: tris[0] > tris[1] && tris[1] > tris[2],
                // The plant sits ON the origin plane. Two distinct failures are
                // worth catching, and a flat +/-0.05 band catches neither
                // cleanly: a plant floating above the ground, and a plant
                // buried in it.
                //
                // A tight lower bound is simply wrong. `emitPrism` builds each
                // ring PERPENDICULAR to its segment axis, so a thick leaning
                // trunk's base ring necessarily dips below y=0 by roughly
                // baseRadius * sin(tilt) — measured at -0.069 for willow, whose
                // 0.34 base radius is the fattest of any preset. Bush canopies
                // legitimately dip below the origin too, since foliage should
                // meet the ground rather than hover over it.
                //
                // So: something must reach the ground plane (catches floating),
                // and nothing may be buried deeper than a quarter of the plant's
                // own height (catches sinking, and scales across a 0.6-unit
                // stump and a 9-unit birch alike).
                baseAtOrigin: anyGeometry
                    ? (minBaseY <= 0.06 && minBaseY >= -(maxY * 0.25))
                    : null,
                // Reported so a failure message can state the measurement.
                // Both stay finite even with no geometry (the 1e9 / -1e9
                // sentinels survive the page.evaluate JSON channel; Infinity
                // would not).
                minBaseY: Math.round(minBaseY * 1000) / 1000,
                maxY: Math.round(maxY * 1000) / 1000,
                measuredRadius: Math.round(maxRadius * 1000) / 1000,
                withinBounds: maxRadius <= preset.boundsMax.radius && maxY <= preset.boundsMax.height,
                boundsReported: a.bounds.radius > 0 && a.bounds.height > 0
                    && a.bounds.radius <= preset.boundsMax.radius
                    && a.bounds.height <= preset.boundsMax.height,
                colliderMatches: preset.collider
                    ? (a.collider !== null && a.collider.radius > 0 && a.collider.height > 0)
                    : a.collider === null,
                // Collider must never be narrower than the trunk it stands in for.
                colliderCoversTrunk: preset.collider
                    ? a.collider.radius >= preset.trunk.baseRadius
                    : true,
            };
        });
    });

    // Only the four foliage-free species are complete after Task 2. The rest
    // are re-checked by the same assertions once Task 3 lands foliage.
    const BARK_ONLY = new Set(['deadTree', 'stump', 'fallenLog']);
    for (const row of bark) {
        const strict = BARK_ONLY.has(row.id);
        if (!row.deterministic) failures.push(`${row.id}: same seed produced different geometry`);
        // `null` means not-applicable (no geometry exists for this species yet),
        // not pass. Task 3 asserts every species has geometry, so a species
        // cannot stay permanently exempt.
        if (row.seedVaries === false) failures.push(`${row.id}: different seeds produced identical geometry — the seed is being ignored`);
        if (row.missingAttributes.length) failures.push(`${row.id}: missing attributes ${row.missingAttributes.join(', ')} — a geometry without "color" renders black under vertexColors`);
        if (!row.barkPresent) failures.push(`${row.id}: preset declares bark but none was generated`);
        if (!row.barkAbsent) failures.push(`${row.id}: preset declares no bark but bark was generated`);
        if (!row.colliderMatches) failures.push(`${row.id}: collider presence disagrees with the preset`);
        if (!row.colliderCoversTrunk) failures.push(`${row.id}: collider radius is narrower than the trunk it stands in for`);
        if (row.baseAtOrigin === false) failures.push(`${row.id}: base is not on the origin plane (min y ${row.minBaseY}, height ${row.maxY}) — floating above it or buried more than a quarter of its height below it`);
        if (strict && !row.withinBudget) failures.push(`${row.id}: triangle counts ${row.tris.join('/')} exceed budget ${row.budget.join('/')}`);
        if (strict && !row.monotonic) failures.push(`${row.id}: triangle counts ${row.tris.join('/')} are not strictly decreasing across LODs`);
        if (strict && !row.withinBounds) failures.push(`${row.id}: geometry exceeds declared boundsMax`);
        if (strict && !row.boundsReported) failures.push(`${row.id}: reported bounds are missing or exceed boundsMax`);
    }
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:vegetation`
Expected: FAIL — page error, `/src/systems/vegetation/vegetation-generator.js` cannot be resolved.

- [ ] **Step 3: Write the generator's shared foundation**

Create `src/systems/vegetation/vegetation-generator.js`:

```js
// Procedural vegetation geometry. Pure: no scene, camera, editor or DOM access,
// so the whole file is exercisable from a test fixture.
//
// Everything is flat-shaded by construction — each triangle gets its own face
// normal rather than sharing smoothed vertex normals. That is the look the rest
// of the farm uses (see sunflowers.js `flatShading: true`), and it means the
// material needs no derivative-based shading.
//
// Colour is baked per-vertex as an occlusion ramp between the preset's `bottom`
// and `top` colours. For opaque low-poly foliage this is the main thing that
// separates a readable canopy from a flat blob, and it costs nothing at runtime.

import * as THREE from 'three';

export const LOD_COUNT = 3;

// mulberry32. Deterministic and seedable, which is the whole requirement:
// re-running a build with a stored seed must reproduce the authored world.
export function makeRng(seed) {
    let a = (seed | 0) + 0x6d2b79f5;
    return function rng() {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function countTriangles(geometry) {
    if (!geometry) return 0;
    const position = geometry.getAttribute('position');
    return position ? position.count / 3 : 0;
}

const lerp = (a, b, t) => a + (b - a) * t;
const pick = (rng, [min, max]) => lerp(min, max, rng());

// Accumulates flat-shaded triangles with per-vertex colour and sway weight.
// Non-indexed on purpose: flat shading needs unshared vertices anyway, and it
// keeps the emit path a straight append with no vertex dedup bookkeeping.
class MeshSink {
    constructor() {
        this.pos = [];
        this.norm = [];
        this.uv = [];
        this.col = [];
        this.sway = [];
        this._ab = new THREE.Vector3();
        this._ac = new THREE.Vector3();
        this._n = new THREE.Vector3();
    }

    tri(a, b, c, colA, colB, colC, swayA, swayB, swayC) {
        this._ab.subVectors(b, a);
        this._ac.subVectors(c, a);
        this._n.crossVectors(this._ab, this._ac);
        if (this._n.lengthSq() < 1e-12) return; // degenerate, contributes nothing
        this._n.normalize();
        for (const v of [a, b, c]) this.pos.push(v.x, v.y, v.z);
        for (let i = 0; i < 3; i += 1) this.norm.push(this._n.x, this._n.y, this._n.z);
        // Planar UV from XZ. Nothing samples a map today; the attribute exists
        // so a future texture pass has somewhere to land.
        for (const v of [a, b, c]) this.uv.push(v.x * 0.25, v.z * 0.25);
        for (const col of [colA, colB, colC]) this.col.push(col.r, col.g, col.b);
        this.sway.push(swayA, swayB, swayC);
    }

    quad(a, b, c, d, colA, colB, colC, colD, swayA, swayB, swayC, swayD) {
        this.tri(a, b, c, colA, colB, colC, swayA, swayB, swayC);
        this.tri(a, c, d, colA, colC, colD, swayA, swayC, swayD);
    }

    commit() {
        if (!this.pos.length) return null;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
        // Non-instanced on purpose. Geometries are shared across many
        // InstancedMesh objects with different counts, so an
        // InstancedBufferAttribute here would be shared across chunks and
        // corrupt. Per-instance variation comes from instanceMatrix/instanceColor.
        geo.setAttribute('swayWeight', new THREE.Float32BufferAttribute(this.sway, 1));
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
        return geo;
    }
}

// Colour ramp helper. `t` 0 = shaded bottom, 1 = lit top.
function rampColor(ramp, t) {
    const bottom = new THREE.Color(ramp.bottom);
    const top = new THREE.Color(ramp.top);
    return bottom.lerp(top, THREE.MathUtils.clamp(t, 0, 1));
}
```

- [ ] **Step 4: Add the prism emitter and the trunk/branch skeleton**

Append to `src/systems/vegetation/vegetation-generator.js`:

```js
// A tapered prism between two points. `sides` >= 3. Caps are emitted only for
// the top, and only when it is wide enough to be seen — a trunk bottom is
// underground and a twig tip is a point.
function emitPrism(sink, from, to, radiusFrom, radiusTo, sides, ramp, tRange, swayRange, tiltAxis) {
    const axis = new THREE.Vector3().subVectors(to, from);
    const length = axis.length();
    if (length < 1e-5) return;
    axis.normalize();
    const ref = Math.abs(axis.y) > 0.94 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(axis, ref).normalize();
    // The roll MUST be applied to u before v is derived from it. Deriving v
    // first and then rotating u leaves them non-perpendicular by exactly the
    // roll angle, so the ring degenerates into a skewed ellipse — and at a roll
    // of 90 degrees u and v become parallel and the ring collapses to a LINE.
    // Measured on `fallenLog` at seed 4242: segment 0 drew a 91.3 degree roll
    // and its ring narrowed to 0.016 of a unit circle (98.4% collapsed) with a
    // max of 1.414 = sqrt(2), the signature of u parallel to v. On screen the
    // log rendered as two flattened boxes joined by a thin rod.
    if (tiltAxis) u.applyAxisAngle(axis, tiltAxis);
    const v = new THREE.Vector3().crossVectors(axis, u).normalize();

    const ringLow = [];
    const ringHigh = [];
    for (let i = 0; i < sides; i += 1) {
        const a = (i / sides) * Math.PI * 2;
        const dir = new THREE.Vector3()
            .addScaledVector(u, Math.cos(a))
            .addScaledVector(v, Math.sin(a));
        ringLow.push(new THREE.Vector3().copy(from).addScaledVector(dir, radiusFrom));
        ringHigh.push(new THREE.Vector3().copy(to).addScaledVector(dir, radiusTo));
    }
    const colLow = rampColor(ramp, tRange[0]);
    const colHigh = rampColor(ramp, tRange[1]);
    for (let i = 0; i < sides; i += 1) {
        const j = (i + 1) % sides;
        sink.quad(
            ringLow[i], ringLow[j], ringHigh[j], ringHigh[i],
            colLow, colLow, colHigh, colHigh,
            swayRange[0], swayRange[0], swayRange[1], swayRange[1],
        );
    }
    if (radiusTo > 0.04) {
        for (let i = 1; i < sides - 1; i += 1) {
            sink.tri(ringHigh[0], ringHigh[i], ringHigh[i + 1], colHigh, colHigh, colHigh,
                swayRange[1], swayRange[1], swayRange[1]);
        }
    }
}

// Builds the woody skeleton and returns the canopy anchor points a form builder
// can hang foliage from. Anchors carry the sway weight of the branch tip they
// sit on, so foliage inherits a plausible stiffness for free.
function buildSkeleton(sink, preset, rng, scale) {
    const anchors = [];
    const trunkSpec = preset.trunk;
    if (!trunkSpec) return { anchors, height: 0, radius: 0 };

    const height = pick(rng, trunkSpec.height) * scale.height;
    const baseRadius = trunkSpec.baseRadius * scale.radius;
    const segments = Math.max(1, Math.round(trunkSpec.segments * scale.detail));
    const lean = new THREE.Vector3(
        (rng() * 2 - 1) * trunkSpec.lean * height,
        0,
        (rng() * 2 - 1) * trunkSpec.lean * height,
    );

    let maxRadius = baseRadius;
    const nodeAt = (t) => new THREE.Vector3(
        lean.x * t * t, height * t, lean.z * t * t,
    );
    const radiusAt = (t) => baseRadius * lerp(1, 1 - trunkSpec.taper, t);

    for (let s = 0; s < segments; s += 1) {
        const t0 = s / segments;
        const t1 = (s + 1) / segments;
        emitPrism(
            sink, nodeAt(t0), nodeAt(t1), radiusAt(t0), radiusAt(t1),
            trunkSpec.sides, preset.bark, [0.15 + t0 * 0.6, 0.15 + t1 * 0.6],
            // Trunks are rigid: sway weight stays 0 all the way up the bole.
            [0, 0], rng() * Math.PI,
        );
    }

    const branchSpec = preset.branches;
    if (!branchSpec) {
        anchors.push({ point: nodeAt(1), radius: radiusAt(1), sway: 0.35 });
        return { anchors, height, radius: maxRadius };
    }

    // Level 0 branches leave the trunk; level 1 branches leave level 0. Each
    // level is shorter, thinner and swayed more than its parent.
    let parents = [{ point: nodeAt(1), dir: new THREE.Vector3(0, 1, 0), length: height, radius: radiusAt(1), sway: 0 }];
    const levels = Math.max(0, Math.round(branchSpec.levels * scale.detail));
    for (let level = 0; level < levels; level += 1) {
        const next = [];
        const count = Math.max(1, Math.round(branchSpec.perLevel[level] * scale.branch));
        for (const parent of parents) {
            for (let b = 0; b < count; b += 1) {
                const azimuth = ((b + rng() * 0.7) / count) * Math.PI * 2;
                const spread = branchSpec.spread[level] * (0.7 + rng() * 0.6);
                const dir = new THREE.Vector3(
                    Math.cos(azimuth) * Math.sin(spread),
                    Math.cos(spread),
                    Math.sin(azimuth) * Math.sin(spread),
                ).normalize();
                const length = parent.length * branchSpec.lengthFactor[level] * (0.75 + rng() * 0.5);
                // Branch origins walk down the parent so they do not all burst
                // from a single point, which is the classic procedural tell.
                const origin = new THREE.Vector3().copy(parent.point)
                    .addScaledVector(parent.dir, -parent.length * rng() * 0.28);
                const tip = new THREE.Vector3().copy(origin).addScaledVector(dir, length);
                const rFrom = parent.radius * 0.62;
                const rTo = rFrom * 0.45;
                const swayFrom = lerp(parent.sway, 1, level / Math.max(1, levels));
                const swayTo = lerp(swayFrom, 1, 0.5);
                emitPrism(sink, origin, tip, rFrom, rTo, branchSpec.sides, preset.bark,
                    [0.4, 0.85], [swayFrom, swayTo], rng() * Math.PI);
                maxRadius = Math.max(maxRadius, Math.hypot(tip.x, tip.z));
                next.push({ point: tip, dir, length, radius: rTo, sway: swayTo });
            }
        }
        parents = next;
    }
    for (const parent of parents) {
        anchors.push({ point: parent.point, radius: parent.radius, sway: parent.sway });
    }
    return { anchors, height, radius: maxRadius };
}
```

- [ ] **Step 5: Add the bark-only form builders and `buildSpecies`**

Append to `src/systems/vegetation/vegetation-generator.js`:

```js
// LOD is produced by regenerating at reduced parameters, not by decimating
// LOD0. Cheaper to write than a simplifier, and cluster/branch layout is
// re-solved for the smaller budget instead of being approximated — which is
// what keeps the silhouette readable at LOD2.
const LOD_SCALES = [
    { detail: 1.0, branch: 1.0, cluster: 1.0, radius: 1.0, height: 1.0, blobDetail: 0 },
    { detail: 0.5, branch: 0.5, cluster: 0.55, radius: 1.05, height: 1.0, blobDetail: -1 },
    { detail: 0.34, branch: 0.0, cluster: 0.28, radius: 1.15, height: 1.0, blobDetail: -1 },
];

function buildStump(barkSink, preset, rng, scale) {
    return buildSkeleton(barkSink, preset, rng, scale);
}

function buildLog(barkSink, preset, rng, scale) {
    // A log is a trunk lying down. Build it along +X and let the taper read as
    // the thick end, then scatter a couple of stubs so it is not a bare tube.
    const spec = preset.trunk;
    const length = pick(rng, spec.height) * scale.height;
    const radius = spec.baseRadius * scale.radius;
    const segments = Math.max(1, Math.round(spec.segments * scale.detail));
    const yaw = rng() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const from = new THREE.Vector3().addScaledVector(dir, -length * 0.5);
    from.y = radius * 0.85; // resting on the ground, not buried
    let maxRadius = 0;
    for (let s = 0; s < segments; s += 1) {
        const t0 = s / segments;
        const t1 = (s + 1) / segments;
        const p0 = new THREE.Vector3().copy(from).addScaledVector(dir, length * t0);
        const p1 = new THREE.Vector3().copy(from).addScaledVector(dir, length * t1);
        emitPrism(barkSink, p0, p1, radius * lerp(1, spec.taper, t0), radius * lerp(1, spec.taper, t1),
            spec.sides, preset.bark, [0.2, 0.7], [0, 0], rng() * Math.PI);
        maxRadius = Math.max(maxRadius, Math.hypot(p1.x, p1.z));
    }
    return { anchors: [], height: radius * 1.7, radius: maxRadius };
}

const FORM_BARK = {
    tree: buildSkeleton,
    bush: buildSkeleton,
    hedge: buildSkeleton,
    stump: buildStump,
    log: buildLog,
    blades: () => ({ anchors: [], height: 0, radius: 0 }),
};

export function buildSpecies(preset, seed) {
    const result = { collider: null, bounds: { radius: 0, height: 0 } };
    let maxRadius = 0;
    let maxHeight = 0;
    let trunkRadius = preset.trunk ? preset.trunk.baseRadius : 0;

    for (let lod = 0; lod < LOD_COUNT; lod += 1) {
        // Re-seeded identically per LOD so the three tiers describe the same
        // individual plant rather than three unrelated ones.
        const rng = makeRng(seed);
        const scale = LOD_SCALES[lod];
        const barkSink = new MeshSink();
        const foliageSink = new MeshSink();

        let skeleton = { anchors: [], height: 0, radius: 0 };
        if (preset.bark) {
            skeleton = (FORM_BARK[preset.form] ?? buildSkeleton)(barkSink, preset, rng, scale);
        }
        buildFoliage(foliageSink, preset, rng, scale, skeleton);

        result[`lod${lod}`] = { bark: barkSink.commit(), foliage: foliageSink.commit() };
        maxRadius = Math.max(maxRadius, skeleton.radius);
        maxHeight = Math.max(maxHeight, skeleton.height);
    }

    // Bounds come from measured geometry, not from the preset, so boundsMax
    // stays an assertion rather than a self-fulfilling declaration.
    for (const lod of ['lod0', 'lod1', 'lod2']) {
        for (const part of ['bark', 'foliage']) {
            const geo = result[lod][part];
            if (!geo) continue;
            const bb = geo.boundingBox;
            maxHeight = Math.max(maxHeight, bb.max.y);
            maxRadius = Math.max(maxRadius,
                Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z));
        }
    }
    result.bounds = { radius: maxRadius, height: maxHeight };

    if (preset.collider) {
        result.collider = {
            radius: Math.max(trunkRadius * preset.collider.radiusScale, trunkRadius),
            height: Math.max(maxHeight * 0.75, 0.5),
        };
    }
    return result;
}

// Foliage lands in Task 3. Bark-only species never call into it.
function buildFoliage(sink, preset, rng, scale, skeleton) {
    if (!preset.foliage) return;
}
```

- [ ] **Step 6: Run the test to verify bark-only species pass**

Run: `npm run test:vegetation`
Expected: PASS. `deadTree`, `stump` and `fallenLog` satisfy the strict budget, monotonicity and bounds checks; the nine foliage species satisfy only the non-strict checks (determinism, attributes, collider, base plane) because `buildFoliage` is still a stub.

- [ ] **Step 7: Verify**

Run: `npm run check && npm run test:river && npm run test:collision`
Expected: all pass. No existing source file was modified in this task.

---

### Task 3: Generator — foliage clusters, occlusion ramp, visual review page

**Files:**
- Modify: `src/systems/vegetation/vegetation-generator.js` (replace the `buildFoliage` stub)
- Create: `scripts/fixtures/vegetation-review.html`
- Modify: `scripts/vegetation-test.mjs` (promote all 12 species to strict checks)

**Interfaces:**
- Consumes: `MeshSink`, `emitPrism`, `rampColor`, `pick`, `lerp`, `LOD_SCALES`, and the `skeleton.anchors` array from Task 2.
- Produces: no new exports. `buildSpecies` now returns non-null `foliage` for all nine foliage species.

- [ ] **Step 0a: Raise `hedgeSegment`'s LOD0 budget from 400 to 440**

Task 1 shipped `hedgeSegment` with `budget: [400, 140, 36]`. That cap was miscalculated and cannot be
met: the LOD0 canopy is 5 clusters × `IcosahedronGeometry(1, 1)` = 5 × 80 = **exactly 400** triangles,
leaving nothing for the trunk. The trunk adds 8 (4 sides; `taper: 0.8` puts the top radius at 0.012,
under `emitPrism`'s 0.04 cap threshold, so no end cap is emitted) for a total of **408**.

In `species-presets.js`, change `hedgeSegment.budget` to `[440, 140, 36]`. Leave LOD1 and LOD2 alone —
they measure 68 and 28 against caps of 140 and 36, and monotonicity holds at 408 > 68 > 28.

This is a corrected arithmetic error in the cap, not a relaxation to make failing geometry pass. Every
other species has real headroom under its cap; do not raise any other budget. If a different species
breaches, reduce its `canopy.clusters` or `canopy.detail` per Step 5 and report it.

- [ ] **Step 0b: Re-derive `boundsMax` for the nine foliage species**

Task 2 derived `boundsMax` only for `deadTree`, `stump` and `fallenLog` — the three presets with
`foliage: null`, whose geometry was already complete there. The other nine still carry Task 1's
hand-authored guesses, because a bark-only measurement does not represent a species that will have a
canopy: a `branches: null` bush measures a bare trunk stub (0.07–0.11 radius) while its own
`canopy.radius` reaches 0.7, and `hedgeSegment.canopy.along: 2.2` alone spreads clusters to ±1.1.

Foliage exists after this task, so apply the same mechanical rule **at the end of this task**, once
`buildFoliage` is implemented, to all nine: `broadleaf`, `conifer`, `birch`, `shrub`,
`floweringBush`, `fern`, `willow`, `cattails`, `hedgeSegment`.

1. Call `buildSpecies(preset, seed)` for seeds `1234, 9999, 4242, 777, 31337`.
2. Take the maximum `bounds.radius` and maximum `bounds.height` across the five builds.
3. Set `boundsMax.radius` / `boundsMax.height` to that maximum × **1.2**, rounded **up** to one
   decimal place.

Report the measured maxima and resulting values. Change nothing else in `species-presets.js` unless a
budget breach forces a `canopy.clusters` or `canopy.detail` change, which Step 5 already covers.

- [ ] **Step 1: Promote the test to strict for every species**

In `scripts/vegetation-test.mjs`, replace these three lines:

```js
    const BARK_ONLY = new Set(['deadTree', 'stump', 'fallenLog']);
    for (const row of bark) {
        const strict = BARK_ONLY.has(row.id);
```

with:

```js
    for (const row of bark) {
        const strict = true;
```

and add, inside the same loop, after the `colliderCoversTrunk` check:

```js
        if (!row.foliagePresent) failures.push(`${row.id}: preset declares foliage but none was generated`);
        if (!row.foliageAbsent) failures.push(`${row.id}: preset declares no foliage but foliage was generated`);
        // Task 2 let `fern` and `cattails` skip seedVaries/baseAtOrigin because
        // they had no geometry at all (bark: null plus a stubbed foliage
        // builder). Foliage lands in this task, so that exemption must now be
        // impossible for anyone — otherwise a species could go permanently
        // unchecked behind a not-applicable verdict.
        if (!row.anyGeometry) failures.push(`${row.id}: produced no geometry at all — every species must have bark, foliage, or both by Task 3`);
```

Then, in the `page.evaluate` return object for each species, add these two fields next to `barkPresent`:

```js
                foliagePresent: preset.foliage ? Boolean(a.lod0.foliage) : true,
                foliageAbsent: preset.foliage ? true : a.lod0.foliage === null,
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:vegetation`
Expected: FAIL — nine `preset declares foliage but none was generated` entries, plus `not strictly decreasing across LODs` for those species (a bark-only LOD chain is not guaranteed monotonic on its own).

- [ ] **Step 3: Implement the blob emitter**

In `src/systems/vegetation/vegetation-generator.js`, add above the `buildFoliage` stub:

```js
// A deformed icosahedron. This is the canopy's atom: opaque, convex, cheap, and
// it holds a silhouette when scaled down, which an alpha cross-quad cannot do
// once alpha is off the table.
//
// detail 0 = 20 triangles, detail 1 = 80. Anything above 1 blows every budget.
function emitBlob(sink, center, radius, detail, rng, ramp, swayWeight, squash) {
    const base = new THREE.IcosahedronGeometry(1, Math.max(0, detail));
    const position = base.getAttribute('position');
    const verts = [];
    for (let i = 0; i < position.count; i += 1) {
        const v = new THREE.Vector3().fromBufferAttribute(position, i);
        // Deform radially so repeated blobs are not visibly the same ball.
        // Keyed off the direction, so shared vertices deform identically and
        // the surface stays closed.
        const wobble = 0.82 + 0.36 * ((Math.sin(v.x * 5.1 + v.y * 3.7) + Math.sin(v.z * 4.3)) * 0.25 + 0.5);
        verts.push(new THREE.Vector3(
            center.x + v.x * radius * wobble,
            center.y + v.y * radius * wobble * (squash ?? 1),
            center.z + v.z * radius * wobble,
        ));
    }
    base.dispose();

    // Occlusion ramp: darkest at the blob's underside and where it sits deepest
    // inside the canopy, brightest on the upper outward faces.
    const colorOf = (v) => {
        const up = (v.y - (center.y - radius)) / Math.max(1e-4, radius * 2);
        return rampColor(ramp, THREE.MathUtils.clamp(up * 0.85 + 0.15, 0, 1));
    };
    for (let i = 0; i < verts.length; i += 3) {
        const [a, b, c] = [verts[i], verts[i + 1], verts[i + 2]];
        sink.tri(a, b, c, colorOf(a), colorOf(b), colorOf(c), swayWeight, swayWeight, swayWeight);
    }
}

// A tapered blade: two triangles per segment, arching away from vertical.
// Used by ferns and cattails, which have no woody part at all.
function emitBlade(sink, origin, dir, length, width, segments, arch, ramp, swayBase) {
    const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
    let prevL = new THREE.Vector3().copy(origin).addScaledVector(side, width * 0.5);
    let prevR = new THREE.Vector3().copy(origin).addScaledVector(side, -width * 0.5);
    for (let s = 1; s <= segments; s += 1) {
        const t = s / segments;
        const w = width * (1 - t) * 0.5;
        const point = new THREE.Vector3().copy(origin)
            .addScaledVector(dir, length * t)
            .add(new THREE.Vector3(0, -arch * length * t * t, 0));
        const nextL = new THREE.Vector3().copy(point).addScaledVector(side, w);
        const nextR = new THREE.Vector3().copy(point).addScaledVector(side, -w);
        const colLow = rampColor(ramp, lerp(0.2, 1, (s - 1) / segments));
        const colHigh = rampColor(ramp, lerp(0.2, 1, t));
        // Sway rises along the blade, so the tip whips and the root holds.
        const swayLow = lerp(swayBase, 1, (s - 1) / segments);
        const swayHigh = lerp(swayBase, 1, t);
        sink.quad(prevR, prevL, nextL, nextR, colLow, colLow, colHigh, colHigh,
            swayLow, swayLow, swayHigh, swayHigh);
        prevL = nextL;
        prevR = nextR;
    }
}
```

- [ ] **Step 4: Replace the `buildFoliage` stub**

Replace the stub at the bottom of `src/systems/vegetation/vegetation-generator.js`:

```js
function buildFoliage(sink, preset, rng, scale, skeleton) {
    if (!preset.foliage || !preset.canopy) return;
    const spec = preset.canopy;
    const detail = Math.max(0, (spec.detail ?? 1) + scale.blobDetail);
    const clusters = Math.max(1, Math.round(spec.clusters * scale.cluster));

    if (preset.form === 'blades') {
        for (let i = 0; i < clusters; i += 1) {
            const azimuth = ((i + rng() * 0.6) / clusters) * Math.PI * 2;
            const tilt = spec.vertical ? 0.08 + rng() * 0.12 : 0.45 + rng() * 0.35;
            const dir = new THREE.Vector3(
                Math.cos(azimuth) * Math.sin(tilt),
                Math.cos(tilt),
                Math.sin(azimuth) * Math.sin(tilt),
            ).normalize();
            const length = pick(rng, spec.radius) * scale.height;
            const segments = Math.max(1, Math.round(3 * scale.detail));
            emitBlade(sink, new THREE.Vector3(0, 0, 0), dir, length,
                spec.width * scale.radius, segments, spec.arch, preset.foliage, 0.25);
        }
        return;
    }

    // Anchor points for cluster centres. Trees and bushes hang clusters off
    // branch tips; a hedge distributes them along its run instead, which is
    // what makes it read as a wall rather than a row of balls.
    const anchors = skeleton.anchors.length ? skeleton.anchors : [{ point: new THREE.Vector3(0, skeleton.height, 0), radius: 0.1, sway: 0.4 }];
    for (let i = 0; i < clusters; i += 1) {
        const anchor = anchors[i % anchors.length];
        const radius = pick(rng, spec.radius) * scale.radius;
        const rise = pick(rng, spec.rise);
        const center = new THREE.Vector3().copy(anchor.point);
        if (spec.along) {
            // Hedge: march along local X, ignore the branch anchor's spread.
            center.set(
                (i / Math.max(1, clusters - 1) - 0.5) * spec.along,
                skeleton.height + radius * 0.55,
                (rng() - 0.5) * spec.spread * 0.25,
            );
        } else if (spec.cone) {
            // Conifer: clusters stack up the bole, narrowing toward the tip.
            const t = i / Math.max(1, clusters - 1);
            center.set(
                (rng() - 0.5) * spec.spread * 0.4,
                skeleton.height * lerp(0.28, 0.99, t),
                (rng() - 0.5) * spec.spread * 0.4,
            );
        } else {
            const azimuth = rng() * Math.PI * 2;
            const reach = rng() * spec.spread * 0.5;
            center.x += Math.cos(azimuth) * reach;
            center.z += Math.sin(azimuth) * reach;
            center.y += radius * rise * 0.5;
        }
        const clusterRadius = spec.cone
            ? radius * lerp(1.15, 0.35, i / Math.max(1, clusters - 1))
            : radius;
        emitBlob(sink, center, clusterRadius, detail, rng, preset.foliage,
            Math.max(anchor.sway, preset.sway > 0 ? 0.35 : 0), spec.cone ? 0.62 : 0.86);
    }

    // Willow's drooping fronds. They are what makes a willow a willow, so they
    // are worth their triangles; LOD1 halves them and LOD2 drops them entirely.
    const droop = spec.droop;
    if (droop && scale.branch > 0) {
        const count = Math.max(0, Math.round(droop.count * scale.branch));
        for (let i = 0; i < count; i += 1) {
            const anchor = anchors[i % anchors.length];
            const azimuth = rng() * Math.PI * 2;
            const dir = new THREE.Vector3(Math.cos(azimuth) * 0.55, -0.83, Math.sin(azimuth) * 0.55).normalize();
            const length = pick(rng, droop.length) * scale.height;
            emitBlade(sink, anchor.point, dir, length, droop.width * scale.radius,
                Math.max(1, Math.round(droop.segments * scale.detail)), 0.25, preset.foliage, 0.5);
        }
    }
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm run test:vegetation`
Expected: PASS for all 12 species on every strict check.

If a species exceeds its budget, reduce `canopy.clusters` or `canopy.detail` **in the preset**, never in the generator — presets are the tuning surface. If a species is not monotonic, the usual cause is `LOD_SCALES[2].cluster` rounding up to the same count as LOD1; lower it.

- [ ] **Step 6: Create the visual review page**

Create `scripts/fixtures/vegetation-review.html`:

```html
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <title>Vegetation species review</title>
    <style>
        body { margin: 0; background: #8fb9d6; overflow: hidden; }
        #hud { position: absolute; top: 8px; left: 8px; color: #fff; font: 12px sans-serif;
               background: rgba(0,0,0,.55); padding: 6px 10px; border-radius: 6px; }
    </style>
    <script type="importmap">
        {
            "imports": {
                "three": "https://unpkg.com/three@0.160.0/build/three.module.js",
                "three/examples/jsm/controls/OrbitControls.js": "https://unpkg.com/three@0.160.0/examples/jsm/controls/OrbitControls.js"
            }
        }
    </script>
</head>

<body>
    <div id="hud">Drag to orbit. Press 0 / 1 / 2 to switch LOD.</div>
    <script type="module">
        import * as THREE from 'three';
        import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
        import { SPECIES_PRESETS, SPECIES_IDS } from '/src/systems/vegetation/species-presets.js';
        import { buildSpecies } from '/src/systems/vegetation/vegetation-generator.js';

        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setSize(innerWidth, innerHeight);
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
        document.body.appendChild(renderer.domElement);

        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x8fb9d6);
        const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 400);
        camera.position.set(0, 6, 34);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.set(0, 2.5, 0);

        scene.add(new THREE.HemisphereLight(0xdfefff, 0x4a5a3a, 1.1));
        const sun = new THREE.DirectionalLight(0xfff3d6, 1.5);
        sun.position.set(9, 16, 7);
        scene.add(sun);
        const ground = new THREE.Mesh(
            new THREE.PlaneGeometry(140, 40),
            new THREE.MeshStandardMaterial({ color: 0x6d8f4a, roughness: 1 }),
        );
        ground.rotation.x = -Math.PI / 2;
        scene.add(ground);

        const bark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
        const foliage = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
        const built = SPECIES_IDS.map((id) => buildSpecies(SPECIES_PRESETS[id], 4242));
        const row = new THREE.Group();
        scene.add(row);

        function show(lod) {
            row.clear();
            built.forEach((species, i) => {
                const x = (i - (built.length - 1) / 2) * 5.5;
                for (const [part, material] of [['bark', bark], ['foliage', foliage]]) {
                    const geo = species[`lod${lod}`][part];
                    if (!geo) continue;
                    const mesh = new THREE.Mesh(geo, material);
                    mesh.position.x = x;
                    row.add(mesh);
                }
            });
            document.getElementById('hud').textContent =
                `LOD ${lod} — ${SPECIES_IDS.join(', ')}. Press 0 / 1 / 2 to switch.`;
        }
        show(0);
        addEventListener('keydown', (e) => { if ('012'.includes(e.key)) show(Number(e.key)); });
        addEventListener('resize', () => {
            camera.aspect = innerWidth / innerHeight;
            camera.updateProjectionMatrix();
            renderer.setSize(innerWidth, innerHeight);
        });
        renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene, camera); });
    </script>
</body>

</html>
```

- [ ] **Step 8: Cross-section integrity regression (added after the visual review gate)**

The visual review caught `fallenLog` rendering as two flattened boxes joined by a thin rod. Root cause
was in `emitPrism`'s basis construction, shared by **every** bark call site — trunks, branches and logs
alike — so all bark geometry was being randomly squashed. The fix is in Task 2 Step 4's code block.

**No existing assertion could catch this**, which is the important part. The suite measured triangle
counts, attribute presence, determinism, budgets, monotonicity, bounds and the base plane. A collapsed
prism satisfies every one of them — it emits the same triangle count, keeps all five attributes, is
perfectly deterministic, and is *smaller*, so it passes bounds more easily than correct geometry would.
Nothing measured whether a cross-section was still a cross-section.

Add that measurement. `stump` and `fallenLog` are the right subjects: each is a single prism with no
branches, so its bounding box isolates the ring, and because `emitPrism` is shared, proving it on those
two proves it everywhere.

**Test the invariant directly, not through a bounding box.** A bounding box cannot express "this
cross-section is circular" for an arbitrarily oriented prism, and two attempts to make it do so both
failed, for instructive reasons:

- Measuring the **stump**'s smaller horizontal extent is the right quantity, but building only seed
  1234 misses the defect — that seed's rolls happen to fall away from 90°. Seeds 4242, 777 and 31337
  measure 0.49, 0.394 and 0.272.
- Measuring the **log**'s vertical extent measures the wrong axis entirely. For a horizontal prism `u`
  is horizontal and `v` vertical, so after the faulty roll the ring's horizontal cross-axis component
  collapses as `cos(t)` while its vertical component *inflates* to `sqrt(1 + sin^2 t)`. So
  `size.y / diameter` climbs from 1.0 to 1.414 as the ring degenerates — it never falls below any
  floor, and that check could never fire.

The invariant that actually matters is that the ring basis is orthonormal. Make it directly testable.

**In `vegetation-generator.js`,** extract the basis construction out of `emitPrism` into an exported
pure function, and have `emitPrism` call it so there is exactly one implementation:

```js
// Orthonormal ring basis for a prism along `axis`, rolled by `tiltAxis` about it.
// `axis` must already be normalized.
//
// Exported solely so the orthonormality invariant is directly testable, because
// it is the invariant that matters: if u and v stop being perpendicular the ring
// degenerates from a circle into a skewed ellipse, and at a 90 degree roll into a
// straight line. That rendered fallenLog as two flattened boxes joined by a thin
// rod — and no count-, size- or determinism-based assertion could see it, since a
// collapsed prism has the same triangle count, the same attributes, identical
// determinism, and SMALLER bounds than a correct one.
export function prismBasis(axis, tiltAxis) {
    const ref = Math.abs(axis.y) > 0.94 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const u = new THREE.Vector3().crossVectors(axis, ref).normalize();
    // The roll must be applied BEFORE v is derived from u. Swapping these two
    // lines is precisely the defect described above.
    if (tiltAxis) u.applyAxisAngle(axis, tiltAxis);
    const v = new THREE.Vector3().crossVectors(axis, u).normalize();
    return { u, v };
}
```

`emitPrism` then replaces its own `ref`/`u`/`v`/roll lines with:

```js
    const { u, v } = prismBasis(axis, tiltAxis);
```

**In `scripts/vegetation-test.mjs`,** add a standalone measurement block — not part of the per-species
loop — before the assertions:

```js
    const basis = await page.evaluate(async () => {
        const THREE = await import('three');
        const { prismBasis } = await import('/src/systems/vegetation/vegetation-generator.js');

        // Axes chosen to exercise BOTH branches of prismBasis's `|axis.y| > 0.94`
        // reference-vector conditional: near-vertical (trunks) and horizontal
        // (fallen logs, near-horizontal branches).
        const axes = [
            [0, 1, 0], [0.05, 0.998, 0.03], [1, 0, 0], [0, 0, 1],
            [0.7, 0.1, -0.7], [-0.3, 0.5, 0.81],
        ];
        // Math.PI / 2 is the total-collapse case and must be included.
        const rolls = [0, 0.2, Math.PI / 6, Math.PI / 4, Math.PI / 3, Math.PI / 2, 2, 2.6, Math.PI];

        let worstOrtho = 0;
        let worstUnit = 0;
        let worstAxisOrtho = 0;
        for (const a of axes) {
            const axis = new THREE.Vector3(a[0], a[1], a[2]).normalize();
            for (const roll of rolls) {
                const { u, v } = prismBasis(axis, roll);
                worstOrtho = Math.max(worstOrtho, Math.abs(u.dot(v)));
                worstUnit = Math.max(worstUnit, Math.abs(u.length() - 1), Math.abs(v.length() - 1));
                worstAxisOrtho = Math.max(worstAxisOrtho, Math.abs(u.dot(axis)), Math.abs(v.dot(axis)));
            }
        }
        return { worstOrtho, worstUnit, worstAxisOrtho };
    });

    // A degenerate basis reaches |u.v| = 1 at a 90 degree roll; a correct one
    // stays at floating-point zero.
    if (basis.worstOrtho > 1e-6) failures.push(`prismBasis: u and v are not perpendicular (worst |u.v| = ${basis.worstOrtho}) — the ring degenerates into an ellipse, and into a straight line at a 90 degree roll`);
    if (basis.worstUnit > 1e-6) failures.push(`prismBasis: u or v is not unit length (worst error ${basis.worstUnit})`);
    if (basis.worstAxisOrtho > 1e-6) failures.push(`prismBasis: u or v is not perpendicular to the prism axis (worst ${basis.worstAxisOrtho})`);
```

**Also add a mesh-level guard**, so the invariant is verified end to end and not only in isolation. In
the per-species measurement block, add to the returned object:

```js
                // End-to-end companion to the prismBasis check: confirms a real
                // stump mesh is still radially symmetric about its vertical axis.
                // Swept across all five seeds because seed 1234 alone rolls away
                // from 90 degrees and misses the defect. For a regular n-gon the
                // inradius/circumradius ratio is cos(pi/n) = 0.940 at 9 sides, so
                // a correct stump clears 0.85; a collapsed one measured 0.272.
                stumpSymmetry: preset.form !== 'stump' ? null : (() => {
                    let worst = Infinity;
                    for (const seed of [1234, 9999, 4242, 777, 31337]) {
                        const built = buildSpecies(preset, seed);
                        for (const lod of [built.lod0, built.lod1, built.lod2]) {
                            if (!lod.bark) continue;
                            lod.bark.computeBoundingBox();
                            const bb = lod.bark.boundingBox;
                            worst = Math.min(
                                worst,
                                Math.min(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / (preset.trunk.baseRadius * 2),
                            );
                        }
                    }
                    return Math.round(worst * 1000) / 1000;
                })(),
```

and the matching assertion:

```js
        if (row.stumpSymmetry !== null && row.stumpSymmetry < 0.85) {
            failures.push(`${row.id}: mesh cross-section collapsed to ${row.stumpSymmetry} of its diameter (min 0.85) — the prism ring is no longer circular`);
        }
```

- [ ] **Step 7: Verify, then stop for visual review**

Run: `npm run test:vegetation && npm run check && npm run test:river`
Expected: all pass.

**This is a review gate.** Report to the user: start `npm run dev`, open
`http://localhost:<port>/scripts/fixtures/vegetation-review.html`, and check all 12 species at LOD 0,
1 and 2. Presets are pure data, so any tuning they ask for is a preset edit and cannot break the
generator. Do not proceed to Task 4 until they have looked.

---

### Task 4: Field — instances, shared materials, wind, flat instancing

**Files:**
- Create: `src/systems/vegetation/vegetation-field.js`
- Modify: `scripts/vegetation-test.mjs` (append a field measurement block)

**Interfaces:**
- Consumes: `buildSpecies`, `SPECIES_PRESETS`, `SPECIES_IDS`.
- Produces:
  - `selectVegetationTier() -> 0|1|2`
  - `TIER_SETTINGS` — frozen, keyed by tier: `{ variants, wind, d01, d12, cull, foliageShadows }`
  - `CHUNK_SIZE = 80`, `LOD_HYSTERESIS = 0.15`, `REBUCKET_DISTANCE = 3`
  - `class VegetationField` with `group`, `addInstance(spec) -> id`, `removeInstance(id) -> boolean`, `getInstance(id)`, `updateInstance(id, patch)`, `instanceCount()`, `raycast(raycaster) -> {id, point}|null`, `update({ camera, time })`, `toJSON()`, `load(data)`, `clear()`, `dispose()`

- [ ] **Step 1: Write the failing test**

Append to `scripts/vegetation-test.mjs`, before the `} finally {`:

```js
    const field = await page.evaluate(async () => {
        const THREE = await import('three');
        const { VegetationField, TIER_SETTINGS, selectVegetationTier } = await import('/src/systems/vegetation/vegetation-field.js');

        const root = new THREE.Group();
        const f = new VegetationField(root, { tier: 0 });
        const idA = f.addInstance({ speciesId: 'broadleaf', x: 4, y: 0, z: 6, yaw: 0.4, sx: 1, sy: 1.1, sz: 1, tint: 0xffffff, variant: 0 });
        const idB = f.addInstance({ speciesId: 'fern', x: -3, y: 0, z: 2, yaw: 1.2, sx: 1, sy: 1, sz: 1, tint: 0xdddddd, variant: 1 });

        const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
        camera.position.set(0, 2, 0);
        camera.updateMatrixWorld(true);
        f.update({ camera, time: 0 });

        let visibleMeshes = 0;
        let materials = new Set();
        f.group.traverse((o) => {
            if (!o.isInstancedMesh) return;
            if (o.count > 0) visibleMeshes += 1;
            materials.add(o.material.uuid);
            // A geometry-level instanced attribute would be shared across
            // chunks with mismatched counts. It must never appear.
            for (const name of Object.keys(o.geometry.attributes)) {
                if (o.geometry.attributes[name].isInstancedBufferAttribute) {
                    materials.add(`ILLEGAL:${name}`);
                }
            }
        });

        const json = f.toJSON();
        const g = new VegetationField(new THREE.Group(), { tier: 0 });
        g.load(json);
        const reloaded = g.toJSON();

        const removed = f.removeInstance(idA);
        const afterRemove = f.instanceCount();

        const tierShape = [0, 1, 2].every((t) => {
            const s = TIER_SETTINGS[t];
            return s && s.variants >= 1 && s.d01 > 0 && s.d12 > s.d01 && s.cull > s.d12;
        });

        f.dispose();
        g.dispose();
        return {
            added: idA !== idB && Number.isFinite(idA) && Number.isFinite(idB),
            visibleMeshes,
            materialCount: materials.size,
            illegalAttribute: [...materials].some((m) => String(m).startsWith('ILLEGAL:')),
            roundTrip: JSON.stringify(json) === JSON.stringify(reloaded),
            instancesInJson: json.instances.length,
            removed,
            afterRemove,
            tierShape,
            tierValid: [0, 1, 2].includes(selectVegetationTier()),
        };
    });

    if (!field.added) failures.push('field: addInstance did not return distinct finite ids');
    if (field.visibleMeshes < 2) failures.push(`field: expected at least one mesh per species, got ${field.visibleMeshes}`);
    if (field.illegalAttribute) failures.push('field: a geometry carries an InstancedBufferAttribute — geometries are shared across chunks and this corrupts them');
    // Two materials system-wide (bark + foliage) is the whole point: draw calls
    // must scale with chunks and variants, never with species count.
    if (field.materialCount !== 2) failures.push(`field: expected exactly 2 shared materials, got ${field.materialCount}`);
    if (!field.roundTrip) failures.push('field: toJSON -> load -> toJSON is not identity');
    if (field.instancesInJson !== 2) failures.push(`field: expected 2 serialized instances, got ${field.instancesInJson}`);
    if (!field.removed) failures.push('field: removeInstance returned false for a live id');
    if (field.afterRemove !== 1) failures.push(`field: instanceCount after one removal should be 1, got ${field.afterRemove}`);
    if (!field.tierShape) failures.push('field: TIER_SETTINGS distances must satisfy 0 < d01 < d12 < cull for every tier');
    if (!field.tierValid) failures.push('field: selectVegetationTier returned an out-of-range tier');
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:vegetation`
Expected: FAIL — page error, `/src/systems/vegetation/vegetation-field.js` cannot be resolved.

- [ ] **Step 3: Write the field's materials, tiers and instance store**

Create `src/systems/vegetation/vegetation-field.js`:

```js
// Runtime vegetation. Owns the instance list and renders it as chunked
// InstancedMesh buckets.
//
// Two materials serve the entire system, so draw calls scale with chunks,
// variants and LODs in view — never with the number of species.

import * as THREE from 'three';
import { SPECIES_PRESETS } from './species-presets.js';
import { buildSpecies } from './vegetation-generator.js';

export const CHUNK_SIZE = 80;
// An instance must cross a boundary by this fraction of the boundary distance
// before it demotes, so one sitting exactly on a threshold cannot flip tier on
// every re-bucket.
export const LOD_HYSTERESIS = 0.15;
// Below this camera movement nothing is re-bucketed, so instanceMatrix keeps
// StaticDrawUsage and no matrix is rewritten.
export const REBUCKET_DISTANCE = 3;

// Distances were originally chosen before the generator existed, assuming
// trees ~7.6 units tall. Built trees actually measure 10.6-14.6 units, so at
// the old d01=40 a tree still filled roughly a quarter of screen height and
// the LOD0->LOD1 swap happened in plain view. These values preserve the same
// ratios between tiers, scaled up so the swap happens further from camera.
export const TIER_SETTINGS = Object.freeze({
    0: Object.freeze({ variants: 3, wind: true, d01: 70, d12: 140, cull: 260, foliageShadows: true }),
    1: Object.freeze({ variants: 2, wind: true, d01: 52, d12: 105, cull: 195, foliageShadows: false }),
    2: Object.freeze({ variants: 2, wind: false, d01: 35, d12: 75, cull: 145, foliageShadows: false }),
});

// Mirrors selectFacilityMinimumLOD() in systems/environment/facility-lod.js.
export function selectVegetationTier() {
    const memory = navigator.deviceMemory;
    if (Number.isFinite(memory) && memory <= 2) return 2;
    if (Number.isFinite(memory) && memory <= 4) return 1;
    return 0;
}

// Sway phase comes from instanceMatrix, not from a per-instance attribute:
// geometries are shared across chunks, so a geometry-level instanced attribute
// would be shared with mismatched counts. Amplitude comes from the baked,
// non-instanced swayWeight attribute, which shares correctly and lets a fern
// bend along its whole length while a tree trunk stays rigid.
function applyWindSway(material, strength) {
    material.userData.shader = null;
    material.onBeforeCompile = (shader) => {
        shader.uniforms.uTime = { value: 0 };
        shader.uniforms.uWindStrength = { value: strength };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', `
                #include <common>
                uniform float uTime;
                uniform float uWindStrength;
                attribute float swayWeight;
            `)
            .replace('#include <begin_vertex>', `
                #include <begin_vertex>
                #ifdef USE_INSTANCING
                    float swayPhase = instanceMatrix[3][0] * 0.35 + instanceMatrix[3][2] * 0.27;
                #else
                    float swayPhase = 0.0;
                #endif
                float swayAmp = uWindStrength * swayWeight;
                transformed.x += sin(uTime * 1.25 + swayPhase) * swayAmp;
                transformed.z += cos(uTime * 0.95 + swayPhase * 1.3) * swayAmp * 0.6;
            `);
        material.userData.shader = shader;
    };
    // Without this three reuses an uncustomised cached program for any material
    // with the same parameter hash. See sunflowers.js:142-144.
    material.customProgramCacheKey = () => `vegetationWind:${strength}`;
}

let nextInstanceId = 1;

export class VegetationField {
    constructor(root, { tier = selectVegetationTier(), onColliderChanged = () => {} } = {}) {
        this.root = root;
        this.tier = tier;
        this.settings = TIER_SETTINGS[tier] ?? TIER_SETTINGS[0];
        this.onColliderChanged = onColliderChanged;

        this.instances = new Map();   // id -> instance record
        this.speciesCache = new Map(); // `${speciesId}:${variant}` -> buildSpecies result
        this.buckets = new Map();      // bucketKey -> InstancedMesh
        this.dirty = true;
        this.lastCamera = new THREE.Vector3(Infinity, Infinity, Infinity);
        this._dummy = new THREE.Object3D();
        this._color = new THREE.Color();

        this.group = new THREE.Group();
        this.group.name = 'VegetationField';
        // Instanced foliage must never be pickable as a scene item or eaten by
        // the terrain raycast used for placement.
        this.group.userData.sceneEditorOwned = true;
        this.group.userData.ignoreCollision = true;
        this.group.userData.ignoreEditorSelection = true;
        root.add(this.group);

        this.barkMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
        this.foliageMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
        if (this.settings.wind) applyWindSway(this.foliageMaterial, 0.11);
    }

    speciesFor(speciesId, variant) {
        const preset = SPECIES_PRESETS[speciesId];
        if (!preset) return null;
        // A world authored on desktop can reference variant 2 on a 2-variant
        // phone. Fold rather than fail.
        const resolved = variant % this.settings.variants;
        const key = `${speciesId}:${resolved}`;
        let built = this.speciesCache.get(key);
        if (!built) {
            built = buildSpecies(preset, hashSeed(speciesId, resolved));
            this.speciesCache.set(key, built);
        }
        return built;
    }

    addInstance(spec) {
        const preset = SPECIES_PRESETS[spec.speciesId];
        if (!preset) return null;
        const id = nextInstanceId;
        nextInstanceId += 1;
        this.instances.set(id, {
            id,
            speciesId: spec.speciesId,
            variant: Number.isInteger(spec.variant) ? spec.variant : 0,
            x: spec.x, y: spec.y, z: spec.z,
            yaw: spec.yaw ?? 0,
            sx: spec.sx ?? 1, sy: spec.sy ?? 1, sz: spec.sz ?? 1,
            tint: Number.isFinite(spec.tint) ? spec.tint : 0xffffff,
        });
        this.dirty = true;
        return id;
    }

    removeInstance(id) {
        const existed = this.instances.delete(id);
        if (existed) this.dirty = true;
        return existed;
    }

    getInstance(id) {
        return this.instances.get(id) ?? null;
    }

    updateInstance(id, patch) {
        const instance = this.instances.get(id);
        if (!instance) return false;
        Object.assign(instance, patch);
        this.dirty = true;
        return true;
    }

    instanceCount() {
        return this.instances.size;
    }

    toJSON() {
        const instances = [];
        for (const i of this.instances.values()) {
            instances.push([i.speciesId, round(i.x), round(i.y), round(i.z),
                round(i.yaw), round(i.sx), round(i.sy), round(i.sz), i.tint, i.variant]);
        }
        return { instances };
    }

    load(data) {
        this.instances.clear();
        for (const row of data?.instances ?? []) {
            const [speciesId, x, y, z, yaw, sx, sy, sz, tint, variant] = row;
            this.addInstance({ speciesId, x, y, z, yaw, sx, sy, sz, tint, variant });
        }
        this.dirty = true;
    }

    clear() {
        this.instances.clear();
        this.dirty = true;
    }

    dispose() {
        for (const mesh of this.buckets.values()) mesh.removeFromParent();
        this.buckets.clear();
        for (const built of this.speciesCache.values()) {
            for (const lod of ['lod0', 'lod1', 'lod2']) {
                built[lod].bark?.dispose();
                built[lod].foliage?.dispose();
            }
        }
        this.speciesCache.clear();
        this.instances.clear();
        this.barkMaterial.dispose();
        this.foliageMaterial.dispose();
        this.group.removeFromParent();
    }
}

function round(value) {
    return Math.round(value * 1000) / 1000;
}

// Stable per-(species, variant) seed so a variant looks the same in every
// scene and across reloads.
function hashSeed(speciesId, variant) {
    let hash = 2166136261 ^ variant;
    for (let i = 0; i < speciesId.length; i += 1) {
        hash ^= speciesId.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
}
```

- [ ] **Step 4: Add flat bucketing, raycast and update**

Append to `src/systems/vegetation/vegetation-field.js`, inside the `VegetationField` class (before the closing brace):

```js
    // Flat bucketing: one InstancedMesh per (species, variant, lod, part), all
    // instances at LOD0. Task 5 replaces the keying with chunk + distance.
    rebucket() {
        for (const mesh of this.buckets.values()) mesh.count = 0;
        const groups = new Map();
        for (const instance of this.instances.values()) {
            const key = `${instance.speciesId}:${instance.variant % this.settings.variants}:0`;
            let list = groups.get(key);
            if (!list) { list = []; groups.set(key, list); }
            list.push(instance);
        }

        for (const [key, list] of groups) {
            const [speciesId, variantText] = key.split(':');
            const variant = Number(variantText);
            const built = this.speciesFor(speciesId, variant);
            if (!built) continue;
            for (const part of ['bark', 'foliage']) {
                const geometry = built.lod0[part];
                if (!geometry) continue;
                const mesh = this.acquireBucket(`${key}:${part}`, geometry, part, list.length);
                for (let i = 0; i < list.length; i += 1) {
                    const instance = list[i];
                    this._dummy.position.set(instance.x, instance.y, instance.z);
                    this._dummy.rotation.set(0, instance.yaw, 0);
                    this._dummy.scale.set(instance.sx, instance.sy, instance.sz);
                    this._dummy.updateMatrix();
                    mesh.setMatrixAt(i, this._dummy.matrix);
                    mesh.setColorAt(i, this._color.setHex(instance.tint));
                }
                mesh.count = list.length;
                mesh.userData.ids = list.map((instance) => instance.id);
                mesh.instanceMatrix.needsUpdate = true;
                if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
                mesh.computeBoundingSphere();
            }
        }
        this.dirty = false;
    }

    acquireBucket(key, geometry, part, capacity) {
        let mesh = this.buckets.get(key);
        // InstancedMesh capacity is fixed at construction, so a bucket that has
        // outgrown its allocation is replaced rather than resized.
        if (mesh && mesh.instanceMatrix.count < capacity) {
            mesh.removeFromParent();
            this.buckets.delete(key);
            mesh = null;
        }
        if (!mesh) {
            const material = part === 'bark' ? this.barkMaterial : this.foliageMaterial;
            mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, capacity));
            mesh.name = `Vegetation_${key}`;
            mesh.castShadow = part === 'bark' ? true : this.settings.foliageShadows;
            mesh.receiveShadow = true;
            mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
            mesh.userData.ignoreCollision = true;
            mesh.userData.ignoreEditorSelection = true;
            mesh.userData.ids = [];
            this.buckets.set(key, mesh);
            this.group.add(mesh);
        }
        return mesh;
    }

    // Maps an InstancedMesh hit back to the instance that produced it.
    raycast(raycaster) {
        const meshes = [...this.buckets.values()].filter((mesh) => mesh.count > 0);
        const hits = raycaster.intersectObjects(meshes, false);
        for (const hit of hits) {
            const id = hit.object.userData.ids?.[hit.instanceId];
            if (id != null) return { id, point: hit.point.clone() };
        }
        return null;
    }

    update({ camera, time = 0 } = {}) {
        if (this.settings.wind) {
            const shader = this.foliageMaterial.userData.shader;
            if (shader) shader.uniforms.uTime.value = time;
        }
        if (!camera) return;
        const moved = camera.position.distanceTo(this.lastCamera);
        if (!this.dirty && moved < REBUCKET_DISTANCE) return;
        this.lastCamera.copy(camera.position);
        this.rebucket();
    }
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm run test:vegetation`
Expected: PASS.

- [ ] **Step 6: Verify**

Run: `npm run check && npm run test:river && npm run test:collision`
Expected: all pass.

---

### Task 5: Field — chunk grid, LOD tiers, hysteresis

**Files:**
- Modify: `src/systems/vegetation/vegetation-field.js` (replace `rebucket`, add LOD resolution)
- Modify: `scripts/vegetation-test.mjs` (append an LOD-stability block)

**Interfaces:**
- Consumes: everything from Task 4.
- Produces: `VegetationField.prototype.lodFor(distance, currentLod) -> 0|1|2|-1` (−1 = beyond cull), and `chunkKeyFor(x, z) -> string`. Instance records gain a private `_lod` field holding the tier chosen last re-bucket, which is what hysteresis compares against.

- [ ] **Step 1: Write the failing test**

Append to `scripts/vegetation-test.mjs`, before the `} finally {`:

```js
    const lod = await page.evaluate(async () => {
        const THREE = await import('three');
        const { VegetationField, TIER_SETTINGS, LOD_HYSTERESIS } = await import('/src/systems/vegetation/vegetation-field.js');

        const f = new VegetationField(new THREE.Group(), { tier: 0 });
        const s = TIER_SETTINGS[0];

        // Record WHERE each transition happens, not merely how many there are.
        // A monotonic sweep out and back across a single boundary ALWAYS yields
        // exactly two transitions — with hysteresis, without it, or with the
        // no-op bug where lodFor is handed a constant instead of the stored
        // tier. Counting them therefore proves nothing. What actually
        // distinguishes working hysteresis is that the outward crossing and the
        // return crossing sit at DIFFERENT distances, separated by the margin.
        let flips = 0;
        let outAt = null;
        let backAt = null;
        let current = f.lodFor(0, 0);
        const sweep = [];
        for (let d = 0; d < s.d01 * 1.4; d += 0.25) sweep.push([d, true]);
        for (let d = s.d01 * 1.4; d >= 0; d -= 0.25) sweep.push([d, false]);
        for (const [d, rising] of sweep) {
            const next = f.lodFor(d, current);
            if (next !== current) {
                flips += 1;
                if (rising && outAt === null) outAt = d;
                if (!rising) backAt = d;
            }
            current = next;
        }

        // Chunk keys must partition space: two points 200 units apart cannot
        // share a chunk, and a point and itself always must.
        const sameChunk = f.chunkKeyFor(4, 4) === f.chunkKeyFor(6, 6);
        const farChunk = f.chunkKeyFor(0, 0) !== f.chunkKeyFor(200, 200);

        // Spread instances far enough apart that they must land in different
        // chunks, then confirm distant ones resolve to cheaper tiers.
        const ids = [];
        for (let i = 0; i < 40; i += 1) {
            ids.push(f.addInstance({
                speciesId: 'broadleaf', x: i * 12, y: 0, z: 0, yaw: 0,
                sx: 1, sy: 1, sz: 1, tint: 0xffffff, variant: 0,
            }));
        }
        const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
        camera.position.set(0, 2, 0);
        camera.updateMatrixWorld(true);
        f.update({ camera, time: 0 });

        const lodsUsed = new Set();
        let culled = 0;
        f.group.traverse((o) => {
            if (o.isInstancedMesh && o.count > 0) lodsUsed.add(o.name.split(':')[2]);
        });
        for (const id of ids) {
            const inst = f.getInstance(id);
            if (inst._lod === -1) culled += 1;
        }

        const before = f.rebucketCount ?? 0;
        camera.position.set(0.5, 2, 0);
        camera.updateMatrixWorld(true);
        f.update({ camera, time: 0 });
        const afterSmallMove = f.rebucketCount ?? 0;
        camera.position.set(60, 2, 0);
        camera.updateMatrixWorld(true);
        f.update({ camera, time: 0 });
        const afterBigMove = f.rebucketCount ?? 0;

        f.dispose();
        return {
            flips,
            outAt,
            backAt,
            hysteresisNonZero: LOD_HYSTERESIS > 0,
            sameChunk,
            farChunk,
            distinctLods: lodsUsed.size,
            culled,
            throttled: afterSmallMove === before && afterBigMove > before,
        };
    });

    if (lod.flips !== 2) failures.push(`field: sweeping across the LOD0/1 boundary and back produced ${lod.flips} transitions, expected exactly 2 — the tier is fluttering`);
    // The separation, not the count, is what proves hysteresis exists. Correct
    // hysteresis puts the crossings d01 - d01/1.15 = 5.22 units apart, measured
    // 5.5 at this sweep's 0.25 resolution. Remove hysteresis, or pass lodFor a
    // constant instead of the stored tier, and the gap collapses to one sweep
    // step (0.25) while the flip COUNT stays at 2. A 4.0 bar separates them
    // unambiguously.
    if (lod.outAt === null || lod.backAt === null) {
        failures.push('field: the LOD sweep never crossed a boundary in both directions, so the hysteresis separation was not measured');
    } else if (lod.outAt - lod.backAt < 4.0) {
        failures.push(`field: the outward and return LOD crossings are only ${(lod.outAt - lod.backAt).toFixed(2)} units apart (min 4.0) — hysteresis is a no-op. Counting transitions cannot detect this; only their separation can.`);
    }
    if (!lod.hysteresisNonZero) failures.push('field: LOD_HYSTERESIS must be greater than 0');
    if (!lod.sameChunk) failures.push('field: two nearby points landed in different chunks');
    if (!lod.farChunk) failures.push('field: two points 200 units apart shared a chunk');
    if (lod.distinctLods < 2) failures.push(`field: a 480-unit line of trees resolved to ${lod.distinctLods} LOD tier(s) — distance is not selecting tiers`);
    if (lod.culled < 1) failures.push('field: nothing beyond the cull distance was dropped');
    if (!lod.throttled) failures.push('field: re-bucketing must be skipped for sub-threshold camera movement and run for a large one');
```

**Proving the separation guard actually discriminates.** A guard that has only been seen passing has
not been tested. To demonstrate this one fails when hysteresis is removed, break it **inside
`lodFor`** — make `bound01`/`bound12` ignore `currentLod` so both boundaries stay fixed — then re-run,
confirm the gap collapses to one sweep step (0.25) and the separation assertion fires, and revert.

Do **not** try to break it by changing `rebucket()`'s `instance._lod ?? 0` to a constant: the sweep
calls `lodFor` directly and never enters `rebucket()`, so that edit cannot affect this assertion.
(That was the controller's first suggestion and it was wrong; the Task 5 implementer caught it.)

Note the consequence, recorded as a known gap: this assertion guards `lodFor`'s hysteresis logic, but
**nothing tests that `rebucket()` actually passes the stored `instance._lod` into it.** That wiring is
verified only by reading. An end-to-end check — update at one camera position, move slightly across a
boundary, update again, assert the tier held — would close it.

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:vegetation`
Expected: FAIL — `f.lodFor is not a function`.

- [ ] **Step 3: Add LOD and chunk resolution**

In `src/systems/vegetation/vegetation-field.js`, add these methods to the class:

```js
    chunkKeyFor(x, z) {
        return `${Math.floor(x / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`;
    }

    // `currentLod` is the tier this instance held at the last re-bucket. An
    // instance only demotes to a cheaper tier once it is LOD_HYSTERESIS beyond
    // the boundary, so one sitting on a threshold cannot flutter.
    lodFor(distance, currentLod) {
        const { d01, d12, cull } = this.settings;
        const slack = 1 + LOD_HYSTERESIS;
        // An already-culled instance (-1) must re-enter at the plain cull
        // distance, while a visible one holds out to cull * slack. That single
        // comparison covers both directions; a separate `currentLod === -1`
        // check after it would be unreachable, because this line already
        // returns for that case.
        if (distance > cull * (currentLod === -1 ? 1 : slack)) return -1;
        const bound01 = currentLod > 0 ? d01 / slack : d01;
        const bound12 = currentLod > 1 ? d12 / slack : d12;
        if (distance <= bound01) return 0;
        if (distance <= bound12) return 1;
        return 2;
    }
```

- [ ] **Step 4: Replace `rebucket` with the chunked, LOD-aware version**

Replace the whole `rebucket()` method written in Task 4 with:

```js
    rebucket() {
        this.rebucketCount = (this.rebucketCount ?? 0) + 1;
        for (const mesh of this.buckets.values()) mesh.count = 0;

        const cameraPos = this.lastCamera;
        const groups = new Map();
        for (const instance of this.instances.values()) {
            const dx = instance.x - cameraPos.x;
            const dz = instance.z - cameraPos.z;
            const dy = instance.y - cameraPos.y;
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            const lod = this.lodFor(distance, instance._lod ?? 0);
            instance._lod = lod;
            if (lod === -1) continue; // beyond cull: not emitted at all
            const variant = instance.variant % this.settings.variants;
            const key = `${this.chunkKeyFor(instance.x, instance.z)}:${instance.speciesId}:${lod}:${variant}`;
            let list = groups.get(key);
            if (!list) { list = []; groups.set(key, list); }
            list.push(instance);
        }

        for (const [key, list] of groups) {
            const [, speciesId, lodText, variantText] = key.split(':');
            const built = this.speciesFor(speciesId, Number(variantText));
            if (!built) continue;
            for (const part of ['bark', 'foliage']) {
                const geometry = built[`lod${lodText}`][part];
                if (!geometry) continue;
                // Bucket name embeds the LOD at index 2, which the test reads.
                const mesh = this.acquireBucket(`${key}:${part}`, geometry, part, list.length);
                for (let i = 0; i < list.length; i += 1) {
                    const instance = list[i];
                    this._dummy.position.set(instance.x, instance.y, instance.z);
                    this._dummy.rotation.set(0, instance.yaw, 0);
                    this._dummy.scale.set(instance.sx, instance.sy, instance.sz);
                    this._dummy.updateMatrix();
                    mesh.setMatrixAt(i, this._dummy.matrix);
                    mesh.setColorAt(i, this._color.setHex(instance.tint));
                }
                mesh.count = list.length;
                mesh.userData.ids = list.map((instance) => instance.id);
                mesh.instanceMatrix.needsUpdate = true;
                if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
                mesh.computeBoundingSphere();
            }
        }
        this.dirty = false;
    }
```

**Note on the bucket name:** `acquireBucket` sets `mesh.name = \`Vegetation_${key}\``, and `key` is now `chunk:species:lod:variant:part`. `name.split(':')[2]` is therefore the LOD, which is what the test reads. Do not reorder the key.

- [ ] **Step 5: Fix the first-frame camera position**

`rebucket()` reads `this.lastCamera`, which `update()` sets before calling it — but the constructor initialises it to `Infinity`. In `update()`, the `lastCamera.copy` already happens before `rebucket()`, so this is correct. Confirm by reading `update()`; if `rebucket()` is ever called directly (as `load()` does not), it must be preceded by a `lastCamera` write.

Change the constructor's initialiser from `Infinity` to a finite sentinel so a direct `rebucket()` cannot produce `NaN` distances:

```js
        this.lastCamera = new THREE.Vector3(0, 0, 0);
        this.forceRebucket = true;
```

and in `update()`, replace the early-out with:

```js
        const moved = camera.position.distanceTo(this.lastCamera);
        if (!this.dirty && !this.forceRebucket && moved < REBUCKET_DISTANCE) return;
        this.forceRebucket = false;
        this.lastCamera.copy(camera.position);
        this.rebucket();
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `npm run test:vegetation`
Expected: PASS.

If `flips` is more than 2, the hysteresis comparison is using the *new* tier instead of the stored one — `lodFor` must be passed `instance._lod`, not its own return value.

- [ ] **Step 7: Verify**

Run: `npm run check && npm run test:river && npm run test:collision`
Expected: all pass.

---

### Task 6: Field — trunk collider mesh

**Files:**
- Modify: `src/systems/vegetation/vegetation-field.js`
- Modify: `scripts/vegetation-test.mjs`

**Interfaces:**
- Consumes: `buildSpecies(...).collider`, the instance list.
- Produces: `VegetationField.prototype.colliderMesh` (a `THREE.Mesh` added to `this.group`), rebuilt by `rebuildCollider()` whenever the instance list changes; `onColliderChanged()` fires after.

- [ ] **Step 1: Write the failing test**

Append to `scripts/vegetation-test.mjs`, before the `} finally {`:

```js
    const collider = await page.evaluate(async () => {
        const THREE = await import('three');
        const { VegetationField } = await import('/src/systems/vegetation/vegetation-field.js');
        const { SPECIES_PRESETS } = await import('/src/systems/vegetation/species-presets.js');

        let colliderSignals = 0;
        const f = new VegetationField(new THREE.Group(), {
            tier: 0, onColliderChanged: () => { colliderSignals += 1; },
        });

        // Three collidable (broadleaf) and three pass-through (fern, stump,
        // fallenLog). Only the first three may contribute triangles.
        for (let i = 0; i < 3; i += 1) {
            f.addInstance({ speciesId: 'broadleaf', x: i * 6, y: 0, z: 0, yaw: 0, sx: 1, sy: 1, sz: 1, tint: 0xffffff, variant: 0 });
        }
        for (const speciesId of ['fern', 'stump', 'fallenLog']) {
            f.addInstance({ speciesId, x: 40, y: 0, z: 0, yaw: 0, sx: 1, sy: 1, sz: 1, tint: 0xffffff, variant: 0 });
        }
        const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
        camera.position.set(0, 2, 0);
        camera.updateMatrixWorld(true);
        f.update({ camera, time: 0 });
        const signalsAfterFirstUpdate = colliderSignals;

        // Second update: move the camera far past REBUCKET_DISTANCE but change
        // NO instances. Colliders depend only on the instance list, so this must
        // re-bucket without rebuilding them.
        //
        // This call is what gives the `listChanged` gate any test coverage at
        // all. With a single update, `listChanged` is true regardless, so the
        // gate could be deleted entirely — rebuilding colliders on every camera
        // movement — and every other assertion here would still pass.
        camera.position.set(0, 2, 120);
        camera.updateMatrixWorld(true);
        f.update({ camera, time: 0 });
        const signalsAfterCameraMove = colliderSignals;

        const mesh = f.colliderMesh;
        const tris = mesh?.geometry ? mesh.geometry.getAttribute('position').count / 3 : 0;
        // 6-sided prism, sides only, no caps = 12 triangles per collidable trunk.
        const perTrunk = 12;

        mesh.geometry.computeBoundingBox();
        const halfWidth = Math.max(
            Math.abs(mesh.geometry.boundingBox.min.z),
            Math.abs(mesh.geometry.boundingBox.max.z),
        );
        const expectRadius = SPECIES_PRESETS.broadleaf.trunk.baseRadius;

        const result = {
            tris,
            expectedTris: perTrunk * 3,
            invisibleMaterial: mesh.material.visible === false,
            objectVisible: mesh.visible === true,
            collidable: mesh.userData.ignoreCollision === false,
            radiusCoversTrunk: halfWidth >= expectRadius,
            signalsAfterAdd: colliderSignals > 0,
            signalsAfterFirstUpdate,
            signalsAfterCameraMove,
        };
        f.dispose();
        return result;
    });

    if (collider.tris !== collider.expectedTris) failures.push(`collider: expected ${collider.expectedTris} triangles (12 per collidable trunk, 3 collidable of 6 instances), got ${collider.tris} — pass-through species must contribute nothing`);
    if (!collider.invisibleMaterial) failures.push('collider: material.visible must be false so the prisms never render');
    if (!collider.objectVisible) failures.push('collider: object.visible must stay true or buildWorldCollider skips it');
    if (!collider.collidable) failures.push('collider: userData.ignoreCollision must be false so buildWorldCollider picks it up');
    if (!collider.radiusCoversTrunk) failures.push('collider: prism is narrower than the trunk it stands in for');
    if (!collider.signalsAfterAdd) failures.push('collider: onColliderChanged never fired after instances were added');
    // The discriminating check. Without it the `listChanged` gate can be deleted
    // and nothing notices: a single update() has listChanged true either way.
    if (collider.signalsAfterCameraMove !== collider.signalsAfterFirstUpdate) {
        failures.push(`collider: moving the camera rebuilt the colliders (${collider.signalsAfterFirstUpdate} -> ${collider.signalsAfterCameraMove}) — they depend only on the instance list, never on the camera`);
    }
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:vegetation`
Expected: FAIL — `Cannot read properties of undefined (reading 'geometry')`, because `colliderMesh` does not exist.

- [ ] **Step 3: Implement the collider**

In `src/systems/vegetation/vegetation-field.js`, add to the constructor after the materials:

```js
        // One merged invisible mesh carries every trunk collider. Configured
        // exactly like the MCC interior's COLLIDER_* meshes — visible object,
        // invisible material, collision enabled — so buildWorldCollider picks
        // it up with no changes to collision.js.
        this.colliderMaterial = new THREE.MeshBasicMaterial({ visible: false });
        this.colliderMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.colliderMaterial);
        this.colliderMesh.name = 'VegetationTrunkColliders';
        this.colliderMesh.visible = true;
        this.colliderMesh.userData.ignoreCollision = false;
        this.colliderMesh.userData.ignoreEditorSelection = true;
        this.colliderMesh.castShadow = false;
        this.colliderMesh.receiveShadow = false;
        this.group.add(this.colliderMesh);
```

Add the builder method to the class:

```js
    // 12 triangles per collidable trunk: a 6-sided prism, sides only. The
    // player cannot reach the top, so caps would be wasted.
    rebuildCollider() {
        const SIDES = 6;
        const positions = [];
        for (const instance of this.instances.values()) {
            const built = this.speciesFor(instance.speciesId, instance.variant);
            const collider = built?.collider;
            if (!collider) continue;
            const horizontal = Math.max(Math.abs(instance.sx), Math.abs(instance.sz));
            const radius = collider.radius * horizontal;
            const height = collider.height * Math.abs(instance.sy);
            const low = instance.y;
            const high = instance.y + height;
            for (let i = 0; i < SIDES; i += 1) {
                const a0 = instance.yaw + (i / SIDES) * Math.PI * 2;
                const a1 = instance.yaw + ((i + 1) / SIDES) * Math.PI * 2;
                const x0 = instance.x + Math.cos(a0) * radius;
                const z0 = instance.z + Math.sin(a0) * radius;
                const x1 = instance.x + Math.cos(a1) * radius;
                const z1 = instance.z + Math.sin(a1) * radius;
                positions.push(
                    x0, low, z0, x1, low, z1, x1, high, z1,
                    x0, low, z0, x1, high, z1, x0, high, z0,
                );
            }
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.computeVertexNormals();
        geometry.computeBoundingSphere();
        this.colliderMesh.geometry.dispose();
        this.colliderMesh.geometry = geometry;
        this.onColliderChanged();
    }
```

In `update()`, rebuild the collider whenever the instance list changed. Replace:

```js
        this.forceRebucket = false;
        this.lastCamera.copy(camera.position);
        this.rebucket();
```

with:

```js
        const listChanged = this.dirty;
        this.forceRebucket = false;
        this.lastCamera.copy(camera.position);
        this.rebucket();
        // Colliders depend only on the instance list, never on the camera, so
        // they are rebuilt on edits and not on movement.
        if (listChanged) this.rebuildCollider();
```

In `dispose()`, add before `this.group.removeFromParent()`:

```js
        this.colliderMesh.geometry.dispose();
        this.colliderMaterial.dispose();
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm run test:vegetation`
Expected: PASS.

- [ ] **Step 5: Verify the collider is actually consumed**

Run: `npm run test:collision && npm run check && npm run test:river`
Expected: all pass.

---

### Task 7: The editor tool

**Files:**
- Create: `src/editor/vegetation-editor.js`
- Modify: `scripts/vegetation-test.mjs`

**Interfaces:**
- Consumes: `VegetationField`, `SPECIES_PRESETS`, `SPECIES_IDS`, `PICKER_GROUPS`.
- Produces: `VEGETATION_MODES` (a `Set` containing `'plant'`), `VEGETATION_DEFAULTS`, and `class VegetationEditor` with `attach(root, data)`, `detach()`, `setMode(mode)`, `configure(values)`, `toJSON()`, `load(data)`, `clear()`, `update(args)`, `beginExport()`, `deleteSelected()`, `resolveSpecies()` — no parameters; it reads
  `this.settings.species` and uses `Math.random()` directly. (An earlier revision of this line said
  `resolveSpecies(rng)`, implying an injectable RNG. Nothing needs one: placement randomness is rolled
  once and stored, so there is no determinism requirement to satisfy at this layer.)

- [ ] **Step 1: Write the failing test**

Append to `scripts/vegetation-test.mjs`, before the `} finally {`:

```js
    const editor = await page.evaluate(async () => {
        const THREE = await import('three');
        const { VegetationEditor, VEGETATION_MODES } = await import('/src/editor/vegetation-editor.js');
        const { PICKER_GROUPS } = await import('/src/systems/vegetation/species-presets.js');

        const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
        camera.position.set(0, 20, 0);
        camera.updateMatrixWorld(true);
        const domElement = document.createElement('canvas');
        const transformControl = new THREE.EventDispatcher();
        transformControl.object = null;
        transformControl.attach = function attach(o) { this.object = o; };
        transformControl.detach = function detach() { this.object = null; };
        transformControl.setMode = () => {};

        let changes = 0;
        const ed = new VegetationEditor({
            camera, domElement, transformControl,
            onChanged: () => { changes += 1; },
        });

        const root = new THREE.Group();
        ed.attach(root);
        ed.setMode('plant');

        // Randomizing entries must only ever yield ids from their group.
        ed.configure({ species: 'Any tree' });
        const treePicks = new Set();
        for (let i = 0; i < 60; i += 1) treePicks.add(ed.resolveSpecies());
        ed.configure({ species: 'Any bush' });
        const bushPicks = new Set();
        for (let i = 0; i < 60; i += 1) bushPicks.add(ed.resolveSpecies());

        ed.configure({ species: 'broadleaf', scaleMin: 0.9, scaleMax: 1.2, randomYaw: true });
        // 40 placements, not 5, and the count is load-bearing for `scalesInRange`
        // below. The regression that check targets is `configure()` silently
        // leaking the wider default range [0.85, 1.25] instead of honouring the
        // configured [0.9, 1.2]. A single leaked roll lands inside the
        // configured band — and so escapes detection — with probability
        // 0.3/0.4 = 0.75. Five samples therefore miss the regression 0.75^5 =
        // 24% of the time; forty miss it 0.75^40 = 0.001% of the time.
        //
        // Raising the count is the right lever rather than narrowing the
        // configured window: collapsing it to a single value would make every
        // roll identical and break the neighbouring `scaleVariety` check.
        const PLANT_COUNT = 40;
        const planted = [];
        for (let i = 0; i < PLANT_COUNT; i += 1) {
            planted.push(ed.plantAt(new THREE.Vector3(i * 7, 0, 0), new THREE.Vector3(0, 1, 0)));
        }

        const json = ed.toJSON();
        ed.load(json);
        const reloaded = ed.toJSON();

        // Variant/yaw/scale are rolled once and stored, never re-derived, so a
        // reload must reproduce the authored world byte for byte.
        const stable = JSON.stringify(json) === JSON.stringify(reloaded);

        const yaws = new Set(json.instances.map((row) => row[4]));
        const scales = new Set(json.instances.map((row) => row[5]));

        const restore = ed.beginExport();
        const hiddenDuringExport = ed.field.colliderMesh.visible === false;
        restore();
        const restoredAfterExport = ed.field.colliderMesh.visible === true;

        ed.clear();
        const afterClear = ed.field.instanceCount();
        ed.detach();

        return {
            modeSet: VEGETATION_MODES.has('plant'),
            treeGroupOnly: [...treePicks].every((id) => PICKER_GROUPS.tree.includes(id)),
            bushGroupOnly: [...bushPicks].every((id) => PICKER_GROUPS.bush.includes(id)),
            treeVariety: treePicks.size > 1,
            plantedCount: planted.filter((id) => id != null).length,
            stable,
            yawVariety: yaws.size > 1,
            scaleVariety: scales.size > 1,
            scalesInRange: json.instances.every((row) => row[5] >= 0.9 - 1e-6 && row[5] <= 1.2 + 1e-6),
            hiddenDuringExport,
            restoredAfterExport,
            afterClear,
            changed: changes > 0,
        };
    });

    if (!editor.modeSet) failures.push('editor: VEGETATION_MODES must contain "plant"');
    if (!editor.treeGroupOnly) failures.push('editor: "Any tree" yielded a species outside PICKER_GROUPS.tree');
    if (!editor.bushGroupOnly) failures.push('editor: "Any bush" yielded a species outside PICKER_GROUPS.bush');
    if (!editor.treeVariety) failures.push('editor: "Any tree" always picked the same species — placement is not randomizing');
    if (editor.plantedCount !== 40) failures.push(`editor: expected 40 plantings, got ${editor.plantedCount}`);
    if (!editor.stable) failures.push('editor: toJSON -> load -> toJSON changed — the random roll must be stored at placement, not re-derived on load');
    if (!editor.yawVariety) failures.push('editor: every instance got the same yaw despite randomYaw');
    if (!editor.scaleVariety) failures.push('editor: every instance got the same scale');
    if (!editor.scalesInRange) failures.push('editor: a stored scale fell outside the configured min/max');
    if (!editor.hiddenDuringExport) failures.push('editor: beginExport must hide the invisible collider mesh so it is not baked into an exported GLB');
    if (!editor.restoredAfterExport) failures.push('editor: the beginExport restore function did not restore collider visibility');
    if (editor.afterClear !== 0) failures.push(`editor: clear() left ${editor.afterClear} instances`);
    if (!editor.changed) failures.push('editor: onChanged never fired');
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm run test:vegetation`
Expected: FAIL — page error, `/src/editor/vegetation-editor.js` cannot be resolved.

- [ ] **Step 3: Write the editor**

Create `src/editor/vegetation-editor.js`:

```js
// Click-to-place vegetation tool. A peer of RoadEditor and RiverEditor: same
// attach/detach/setMode/toJSON/load/beginExport surface, same root-local
// coordinates, same per-scene persistence.
//
// Owns no geometry. All geometry lives in VegetationField.

import * as THREE from 'three';
import { VegetationField } from '../systems/vegetation/vegetation-field.js';
import { SPECIES_PRESETS, SPECIES_IDS, PICKER_GROUPS } from '../systems/vegetation/species-presets.js';

export const VEGETATION_MODES = new Set(['plant']);

export const VEGETATION_DEFAULTS = Object.freeze({
    species: 'Any tree',
    scaleMin: 0.85,
    scaleMax: 1.25,
    randomYaw: true,
    maxSlope: 32,
    snapToGround: true,
    avoidPaths: true,
});

// Options the dropdown offers beyond the 12 concrete species.
export const SPECIES_OPTIONS = Object.freeze(['Any', 'Any tree', 'Any bush', ...SPECIES_IDS]);

// A trunk on a slope shows a gap on its uphill side unless its base is pushed
// a little under the surface.
const BASE_SINK = 0.15;
// A road or river surface found within this vertical window of the ground point
// means the click landed on a path, not on plantable ground.
const PATH_CLEARANCE = 2.5;

function hasEditorFlag(object, flag) {
    let current = object;
    while (current) {
        if (current.userData?.[flag]) return true;
        current = current.parent;
    }
    return false;
}

export class VegetationEditor {
    constructor({ camera, domElement, transformControl, onChanged = () => {}, onColliderChanged = () => {} }) {
        this.camera = camera;
        this.domElement = domElement;
        this.transformControl = transformControl;
        this.onChanged = onChanged;
        this.onColliderChanged = onColliderChanged;
        this.root = null;
        this.field = null;
        this.mode = 'off';
        this.settings = { ...VEGETATION_DEFAULTS };
        this.selectedId = null;
        this.pointerDown = null;
        this.raycaster = new THREE.Raycaster();
        this.ndc = new THREE.Vector2();
        this.down = new THREE.Vector3(0, -1, 0);

        // TransformControls needs a real Object3D to drag. Rather than making
        // every instance an Object3D (which would destroy instancing), one
        // proxy stands in for whichever instance is selected.
        this.proxy = new THREE.Object3D();
        this.proxy.name = 'SceneEditor_VegetationProxy';
        this.proxy.userData.sceneEditorOwned = true;
        this.proxy.userData.ignoreCollision = true;
        this.proxy.userData.ignoreEditorSelection = true;

        this.boundPointerDown = (event) => {
            if (!VEGETATION_MODES.has(this.mode) || event.button !== 0) return;
            this.pointerDown = { x: event.clientX, y: event.clientY };
        };
        this.boundPointerUp = (event) => this.handlePointerUp(event);
        this.boundKeyDown = (event) => {
            if (!VEGETATION_MODES.has(this.mode)) return;
            if (event.key === 'Escape') this.select(null);
            if (event.key === 'Delete' || event.key === 'Backspace') this.deleteSelected();
        };
        this.boundObjectChange = () => this.commitProxy();

        domElement.addEventListener('pointerdown', this.boundPointerDown, true);
        domElement.addEventListener('pointerup', this.boundPointerUp, true);
        window.addEventListener('keydown', this.boundKeyDown);
        transformControl.addEventListener('objectChange', this.boundObjectChange);
    }

    attach(root, data = null) {
        this.detach();
        this.root = root;
        this.field = new VegetationField(root, {
            onColliderChanged: () => this.onColliderChanged(),
        });
        root.add(this.proxy);
        if (data) this.field.load(data);
    }

    detach() {
        this.select(null);
        this.proxy.removeFromParent();
        this.field?.dispose();
        this.field = null;
        this.root = null;
    }

    setMode(mode) {
        this.mode = VEGETATION_MODES.has(mode) ? mode : 'off';
        if (this.mode === 'off') this.select(null);
    }

    configure(values = {}) {
        Object.assign(this.settings, values);
        this.settings.scaleMin = Math.max(0.1, Number(this.settings.scaleMin) || 0.1);
        this.settings.scaleMax = Math.max(this.settings.scaleMin, Number(this.settings.scaleMax) || this.settings.scaleMin);
    }

    // Resolves the dropdown selection to a concrete species id, rolling the
    // randomizing entries. Called once per placement; the result is stored.
    resolveSpecies() {
        const choice = this.settings.species;
        if (SPECIES_PRESETS[choice]) return choice;
        const pool = choice === 'Any bush' ? PICKER_GROUPS.bush
            : choice === 'Any tree' ? PICKER_GROUPS.tree
                : PICKER_GROUPS.all;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    toJSON() {
        return this.field?.toJSON() ?? { instances: [] };
    }

    load(data) {
        this.select(null);
        this.field?.load(data ?? {});
    }

    clear() {
        this.select(null);
        this.field?.clear();
        this.onChanged('vegetation-cleared');
    }

    update(args = {}) {
        this.field?.update({ camera: this.camera, time: args.time ?? 0 });
    }

    // The invisible trunk colliders must not be baked into an exported GLB.
    beginExport() {
        if (!this.field) return () => {};
        const colliderVisible = this.field.colliderMesh.visible;
        const proxyVisible = this.proxy.visible;
        this.field.colliderMesh.visible = false;
        this.proxy.visible = false;
        return () => {
            if (this.field) this.field.colliderMesh.visible = colliderVisible;
            this.proxy.visible = proxyVisible;
        };
    }
}
```

- [ ] **Step 4: Add placement, selection and the proxy write-back**

Append these methods to the `VegetationEditor` class, before its closing brace:

```js
    eventNdc(event) {
        const rect = this.domElement.getBoundingClientRect();
        this.ndc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
        this.ndc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
        return this.ndc;
    }

    // Mirrors river-editor.pointOnTerrain: skips instanced meshes, non-collidable
    // decoration, and editor-owned gizmos, and returns a ROOT-LOCAL point.
    groundAt(event) {
        if (!this.root) return null;
        this.raycaster.setFromCamera(this.eventNdc(event), this.camera);
        const hits = this.raycaster.intersectObject(this.root, true);
        for (const hit of hits) {
            const object = hit.object;
            if (!object.isMesh || !object.visible || object.isInstancedMesh) continue;
            if (object.userData.ignoreCollision || hasEditorFlag(object, 'sceneEditorOwned')) continue;
            const normal = hit.face
                ? hit.face.normal.clone().transformDirection(object.matrixWorld)
                : new THREE.Vector3(0, 1, 0);
            return { point: this.root.worldToLocal(hit.point.clone()), normal };
        }
        return null;
    }

    // RoadNetwork has no centreline-distance query, so both roads and rivers are
    // tested the same way: cast straight down onto their placed surfaces. Probing
    // the footprint's compass points as well as its centre rejects a trunk whose
    // canopy would overhang a road edge, not just one standing on the tarmac.
    onPath(localPoint, radius) {
        if (!this.root) return false;
        const offsets = [
            [0, 0], [radius, 0], [-radius, 0], [0, radius], [0, -radius],
        ];
        for (const [dx, dz] of offsets) {
            const origin = this.root.localToWorld(
                new THREE.Vector3(localPoint.x + dx, localPoint.y + 2, localPoint.z + dz),
            );
            this.raycaster.set(origin, this.down);
            const hits = this.raycaster.intersectObject(this.root, true);
            for (const hit of hits) {
                if (hit.distance > PATH_CLEARANCE) break;
                if (!hit.object.isMesh || hit.object.isInstancedMesh) continue;
                if (hasEditorFlag(hit.object, 'sceneEditorOwned')) return true;
            }
        }
        return false;
    }

    plantAt(localPoint, normal) {
        if (!this.field) return null;
        const speciesId = this.resolveSpecies();
        const preset = SPECIES_PRESETS[speciesId];
        if (!preset) return null;

        if (normal) {
            const slope = THREE.MathUtils.radToDeg(Math.acos(THREE.MathUtils.clamp(normal.y, -1, 1)));
            if (slope > this.settings.maxSlope) return null;
        }
        if (this.settings.avoidPaths && this.onPath(localPoint, preset.boundsMax.radius * 0.5)) return null;

        const { scaleMin, scaleMax } = this.settings;
        const scale = scaleMin + Math.random() * (scaleMax - scaleMin);
        const id = this.field.addInstance({
            speciesId,
            variant: Math.floor(Math.random() * 3),
            x: localPoint.x,
            y: localPoint.y - (this.settings.snapToGround ? BASE_SINK : 0),
            z: localPoint.z,
            // No slope tilt: trees grow vertical regardless of the hillside.
            // Tilting them is what produces the pasted-on-perpendicular look.
            yaw: this.settings.randomYaw ? Math.random() * Math.PI * 2 : 0,
            sx: scale,
            sy: scale * (0.92 + Math.random() * 0.16),
            sz: scale,
            tint: hueJitter(),
        });
        this.onChanged('vegetation-planted');
        return id;
    }

    handlePointerUp(event) {
        if (!VEGETATION_MODES.has(this.mode) || event.button !== 0 || !this.field) return;
        if (!this.pointerDown) return;
        const dx = event.clientX - this.pointerDown.x;
        const dy = event.clientY - this.pointerDown.y;
        this.pointerDown = null;
        // Same 36 px² click-versus-drag threshold scene-editor already uses.
        if (dx * dx + dy * dy > 36) return;

        this.raycaster.setFromCamera(this.eventNdc(event), this.camera);
        const existing = this.field.raycast(this.raycaster);
        if (existing) {
            this.select(existing.id);
            return;
        }
        const ground = this.groundAt(event);
        if (ground) this.plantAt(ground.point, ground.normal);
    }

    select(id) {
        this.selectedId = null;
        if (id == null || !this.field) {
            if (this.transformControl.object === this.proxy) this.transformControl.detach();
            return;
        }
        const instance = this.field.getInstance(id);
        if (!instance) {
            if (this.transformControl.object === this.proxy) this.transformControl.detach();
            return;
        }
        this.selectedId = id;
        this.proxy.position.set(instance.x, instance.y, instance.z);
        this.proxy.rotation.set(0, instance.yaw, 0);
        this.proxy.scale.set(instance.sx, instance.sy, instance.sz);
        this.proxy.updateMatrix();
        this.transformControl.attach(this.proxy);
        this.transformControl.setMode?.('translate');
    }

    // Writes the dragged proxy transform back into the instance record.
    commitProxy() {
        if (this.transformControl.object !== this.proxy || this.selectedId == null || !this.field) return;
        this.field.updateInstance(this.selectedId, {
            x: this.proxy.position.x,
            y: this.proxy.position.y,
            z: this.proxy.position.z,
            yaw: this.proxy.rotation.y,
            sx: this.proxy.scale.x,
            sy: this.proxy.scale.y,
            sz: this.proxy.scale.z,
        });
        this.onChanged('vegetation-moved');
    }

    deleteSelected() {
        if (this.selectedId == null || !this.field) return;
        const id = this.selectedId;
        this.select(null);
        if (this.field.removeInstance(id)) this.onChanged('vegetation-removed');
    }
```

And add this module-level helper at the bottom of the file:

```js
// A narrow per-instance hue/brightness jitter. instanceColor multiplies the
// baked occlusion ramp rather than replacing it, so keeping this close to white
// varies the plant without flattening its shading.
function hueJitter() {
    const value = 0.88 + Math.random() * 0.18;
    const warm = 0.96 + Math.random() * 0.08;
    const r = Math.round(THREE.MathUtils.clamp(value * warm, 0, 1) * 255);
    const g = Math.round(THREE.MathUtils.clamp(value, 0, 1) * 255);
    const b = Math.round(THREE.MathUtils.clamp(value * (1.02 - (warm - 0.96)), 0, 1) * 255);
    return (r << 16) | (g << 8) | b;
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm run test:vegetation`
Expected: PASS.

- [ ] **Step 6: Verify**

Run: `npm run check && npm run test:river && npm run test:collision && npm run test:interior`
Expected: all pass.

---

### Task 8: Wire into the scene editor and main loop

**Files:**
- Modify: `src/editor/scene-editor.js` — lines 1-27 (imports, mode maps), 126-154 (settings), 156-184 (construction), 218-289 (GUI), 296-300 (setMode), 397-411 (add `syncVegetationSettings`), 459-467 (attach/load), 478-490 (detach), 592-602 (payload), 654-656 (update), 662-669 (export)
- Modify: `scripts/smoke-test.mjs` — append a vegetation ceiling case

**Interfaces:**
- Consumes: `VegetationEditor`, `VEGETATION_DEFAULTS`, `SPECIES_OPTIONS`.
- Produces: a `Plant Vegetation` editor mode and a `vegetation` key in the saved payload.

- [ ] **Step 1: Add the import and the mode maps**

In `src/editor/scene-editor.js`, after line 3:

```js
import { VegetationEditor, SPECIES_OPTIONS, VEGETATION_DEFAULTS } from './vegetation-editor.js';
```

Add `'Plant Vegetation': 'off',` as the last entry of **both** `MODE_TO_ROAD_MODE` and
`MODE_TO_RIVER_MODE`, then add a third map after them:

```js
const MODE_TO_VEGETATION_MODE = Object.freeze({
    Play: 'off',
    'Edit Items': 'off',
    'Build Roads': 'off',
    'Move Road Nodes': 'off',
    'Delete Road Nodes': 'off',
    'Build Rivers': 'off',
    'Move River Nodes': 'off',
    'Delete River Nodes': 'off',
    'Select River Branch': 'off',
    'Plant Vegetation': 'plant',
});
```

**`Plant Vegetation` must be present in `MODE_TO_ROAD_MODE`.** `setMode` validates with
`MODE_TO_ROAD_MODE[mode] != null` and `installGui` builds the dropdown from
`Object.keys(MODE_TO_ROAD_MODE)`; omitting it there makes the mode unselectable.

- [ ] **Step 2: Add settings, construct the editor**

In the `this.settings` object (after `selectedRiverBranchBank`):

```js
            vegetationSpecies: VEGETATION_DEFAULTS.species,
            vegetationScaleMin: VEGETATION_DEFAULTS.scaleMin,
            vegetationScaleMax: VEGETATION_DEFAULTS.scaleMax,
            vegetationRandomYaw: VEGETATION_DEFAULTS.randomYaw,
            vegetationMaxSlope: VEGETATION_DEFAULTS.maxSlope,
            vegetationSnapToGround: VEGETATION_DEFAULTS.snapToGround,
            vegetationAvoidPaths: VEGETATION_DEFAULTS.avoidPaths,
```

After the `this.riverEditor = new RiverEditor({...});` block:

```js
        this.vegetationEditor = new VegetationEditor({
            camera,
            domElement,
            transformControl,
            onChanged: (reason) => this.markDirty(reason.replaceAll('-', ' ')),
            onColliderChanged: () => this.scheduleGeometryChanged(),
        });
```

- [ ] **Step 3: Add the GUI folder**

In `installGui`, after the river folder's controllers (after the `riverBranchBankController` line):

```js
        const vegetationFolder = folder.addFolder('Vegetation');
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationSpecies', SPECIES_OPTIONS).name('Species').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationScaleMin', 0.3, 2, 0.05).name('Scale Min').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationScaleMax', 0.3, 2.5, 0.05).name('Scale Max').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationRandomYaw').name('Random Rotation').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationMaxSlope', 0, 70, 1).name('Max Slope (deg)').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationSnapToGround').name('Snap To Ground').onChange(() => this.syncVegetationSettings()));
        this.controllers.push(vegetationFolder.add(this.settings, 'vegetationAvoidPaths').name('Avoid Roads/Rivers').onChange(() => this.syncVegetationSettings()));
```

In the `actions` object:

```js
            deleteSelectedPlant: () => this.vegetationEditor.deleteSelected(),
            clearVegetation: () => {
                if (confirm(`Clear vegetation only for ${this.settings.scene}?`)) this.vegetationEditor.clear();
            },
```

And after the `clearRiverNetwork` registration:

```js
        vegetationFolder.add(actions, 'deleteSelectedPlant').name('Delete Selected Plant');
        vegetationFolder.add(actions, 'clearVegetation').name('Clear Vegetation');
```

- [ ] **Step 4: Add `syncVegetationSettings` and wire the lifecycle**

After `syncRiverSettings`:

```js
    syncVegetationSettings() {
        this.vegetationEditor.configure({
            species: this.settings.vegetationSpecies,
            scaleMin: this.settings.vegetationScaleMin,
            scaleMax: this.settings.vegetationScaleMax,
            randomYaw: this.settings.vegetationRandomYaw,
            maxSlope: this.settings.vegetationMaxSlope,
            snapToGround: this.settings.vegetationSnapToGround,
            avoidPaths: this.settings.vegetationAvoidPaths,
        });
    }
```

In `setMode`, after the `this.riverEditor.setMode(...)` line:

```js
        this.vegetationEditor.setMode(MODE_TO_VEGETATION_MODE[nextMode]);
```

Next to `this.riverEditor.attach(root);`:

```js
        this.vegetationEditor.attach(root);
```

Next to `this.riverEditor.load(payload.rivers ?? {});`:

```js
            this.vegetationEditor.load(payload.vegetation ?? {});
```

In `detachScene`, next to `this.riverEditor.detach();`:

```js
        this.vegetationEditor.detach();
```

In `buildPayload`, after `rivers: this.riverEditor.toJSON(),`:

```js
            vegetation: this.vegetationEditor.toJSON(),
```

`EDIT_VERSION` stays at `1`.

- [ ] **Step 5: Wire `update` and `beginExport` without dropping the river's return value**

`update()` currently returns `this.riverEditor.update(args)` directly, and `main.js` uses that value
for water interaction. Replace it with:

```js
    update(args) {
        // The river's return value drives water interaction in main.js and must
        // survive; vegetation only needs to be ticked.
        const riverState = this.riverEditor.update(args);
        this.vegetationEditor.update(args);
        return riverState;
    }
```

Replace `beginExport()`:

```js
    beginExport() {
        const restoreRoads = this.roadEditor.beginExport();
        const restoreRivers = this.riverEditor.beginExport();
        const restoreVegetation = this.vegetationEditor.beginExport();
        return () => {
            restoreVegetation();
            restoreRivers();
            restoreRoads();
        };
    }
```

- [ ] **Step 6: Add the smoke-test ceilings**

`scripts/smoke-test.mjs` is 52 lines. It collects problems in an array named **`issues`** (declared at
line 23), logs `{ state, issues }` at line 47, and sets `process.exitCode = 1` at line 48 when
`issues` is non-empty. There is no `failures` array and no `assert` import — push to `issues`.

Insert this **after** the `const state = await page.evaluate(...)` block (line 45) and **before** the
`console.log(...)` at line 47, so a ceiling breach lands in `issues` and trips the existing exit code:

```js
// Vegetation draw-call and triangle ceilings.
//
// Measured from `renderer.info.render.calls` after an ACTUAL render, not by
// counting non-empty buckets. That distinction is the whole point of the test:
// chunking exists so frustum culling can reject entire chunks, and counting
// buckets bypasses precisely the mechanism under test. Measured on the
// adversarial case: 393 buckets versus 96 real draw calls — a 4.1x difference,
// so a bucket count would have condemned a design that is in fact working.
//
// Two scenarios, because placement pattern dominates everything else:
//   clustered — what click-to-place authoring actually produces, since a user
//               plants a copse of one species at a time. Measured 15 calls.
//   uniform   — 12 species scattered independently. The worst case for spatial
//               bucketing: ~1.6 instances per (chunk, species) bucket, so there
//               is nothing left to batch. Measured 96 calls.
//
// Variant count is NOT a meaningful lever here — measured 390 buckets at 3
// variants versus 276 at 1. The dominant term is chunks x species present.
const veg = await page.evaluate(async () => {
    const THREE = await import('three');
    const { VegetationField } = await import('/src/systems/vegetation/vegetation-field.js');
    const { SPECIES_IDS } = await import('/src/systems/vegetation/species-presets.js');

    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    const seeded = (s) => () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
    };

    function measure(layout) {
        const scene = new THREE.Scene();
        scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1));
        const root = new THREE.Group();
        scene.add(root);
        const field = new VegetationField(root, { tier: 0 });
        const rand = seeded(12345);

        for (let i = 0; i < 300; i += 1) {
            let speciesId;
            let x;
            let z;
            if (layout === 'uniform') {
                speciesId = SPECIES_IDS[Math.floor(rand() * SPECIES_IDS.length)];
                x = (rand() - 0.5) * 300;
                z = (rand() - 0.5) * 300;
            } else {
                const copse = Math.floor(i / 50);
                speciesId = SPECIES_IDS[(copse * 2) % SPECIES_IDS.length];
                x = ((copse % 3) - 1) * 100 + (rand() - 0.5) * 40;
                z = (Math.floor(copse / 3) - 0.5) * 100 + (rand() - 0.5) * 40;
            }
            field.addInstance({
                speciesId, variant: Math.floor(rand() * 3),
                x, y: 0, z, yaw: rand() * Math.PI * 2,
                sx: 1, sy: 1, sz: 1, tint: 0xffffff,
            });
        }

        const camera = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 500);
        camera.position.set(0, 2, 0);
        camera.lookAt(50, 2, 50);
        camera.updateMatrixWorld(true);
        field.update({ camera, time: 0 });

        let buckets = 0;
        field.group.traverse((o) => { if (o.isInstancedMesh && o.count > 0) buckets += 1; });
        renderer.info.reset();
        renderer.render(scene, camera);
        const out = {
            buckets,
            calls: renderer.info.render.calls,
            triangles: renderer.info.render.triangles,
        };
        field.dispose();
        return out;
    }

    const result = { clustered: measure('clustered'), uniform: measure('uniform') };
    renderer.dispose();
    return result;
});

// Realistic authoring. Measured 15 calls / 5,516 triangles.
if (veg.clustered.calls > 40) issues.push(`vegetation: clustered placement drew ${veg.clustered.calls} calls (ceiling 40)`);
// 40k leaves ~7x headroom over the measured 5.5k while still catching LOD
// demotion being disabled, which pushes this into six figures.
if (veg.clustered.triangles > 40_000) issues.push(`vegetation: clustered placement drew ${veg.clustered.triangles} triangles (ceiling 40000)`);
// Adversarial tripwire, not a target. Measured 96.
if (veg.uniform.calls > 130) issues.push(`vegetation: uniform 12-species scatter drew ${veg.uniform.calls} calls (ceiling 130)`);
// The assertion that actually tests chunking's premise. Frustum culling is the
// entire justification for a spatial grid, and nothing else in the suite covers
// it. Measured 96 of 393 buckets rendered = 0.24. If this ratio approaches 1,
// chunks have stopped being spatially compact and the grid is buying nothing.
if (veg.uniform.calls > veg.uniform.buckets * 0.6) {
    issues.push(`vegetation: ${veg.uniform.calls} of ${veg.uniform.buckets} buckets rendered — frustum culling is rejecting almost nothing, so chunking is not buying spatial rejection`);
}
```

Note that `smoke-test.mjs` loads `/index.html`, which carries the full importmap, so the dynamic
`import('three')` inside `page.evaluate` resolves. Do not add an importmap entry.

- [ ] **Step 7: Run every test**

Run: `npm run check && npm run test:vegetation && npm run test:river && npm run test:collision && npm run test:interior && npm run test:smoke`
Expected: all pass.

- [ ] **Step 8: Live verification, then report**

Run `npm run dev`. In the browser:

1. `Shift+G` to open the debug GUI. Confirm **Plant Vegetation** appears in the Editor Mode dropdown.
2. Select it, set Species to `Any tree`, and click several times on open ground. Confirm different
   species appear, at different rotations and sizes.
3. Set Species to `Any bush` and plant a few at the base of a tree.
4. Click an existing plant — TransformControls should attach. Drag it, then press `Delete`.
5. Walk the player into a tree trunk: it must block. Walk into a bush: it must not.
6. **Save This Scene**, reload the page, confirm the vegetation returns identically — same species,
   same rotations, same sizes, same positions.
7. Switch to a different scene and back, confirming no leaks and no duplicated vegetation.
8. Set Editor Mode to `Play` and confirm the vegetation is still visible and still sways.

Report results. Do not claim any of these pass without having run them.

---

## Plan self-review

**Spec coverage.** Every spec section maps to a task: module layout → all tasks; generator, LOD by
regeneration, budgets, vertex attributes, variants → Tasks 2–3; two materials, chunked instancing,
LOD/hysteresis/re-bucket throttle, wind → Tasks 4–5; collision → Task 6; editor mode, interactions,
settings, stored randomization, avoid roads/rivers → Task 7; persistence, device tiers, placement
rules → Tasks 4, 7, 8; testing items 1–9 → Tasks 1–7; smoke ceilings → Task 8.

**Two spec requirements moved, deliberately, and are recorded in "Deviations from the spec":** sway
amplitude uses a baked `swayWeight` attribute rather than raw vertex height, and the generator has
six form builders rather than one algorithm.

**Type consistency.** `buildSpecies` returns `{ lod0, lod1, lod2, collider, bounds }` in Task 2 and is
consumed with exactly those names in Tasks 4 and 6. `addInstance` takes
`{ speciesId, variant, x, y, z, yaw, sx, sy, sz, tint }` in Task 4 and is called with exactly that
shape in Tasks 6, 7 and 8. `toJSON` emits ten-element rows in Task 4 and `load` destructures ten in
the same task. The bucket key order `chunk:species:lod:variant:part` is fixed in Task 5 and the test
reads index 2 for the LOD.

**One known ordering hazard, called out at its step:** Task 5 Step 5 changes `lastCamera` from
`Infinity` to a finite sentinel. Left as `Infinity`, the first `rebucket()` computes `NaN` distances
and every instance silently resolves to LOD2.
