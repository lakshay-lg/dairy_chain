# River Naturalness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give editor-drawn rivers procedural width variation, gentle meander, and an irregular shoreline, driven by one 0–1 "Naturalness" dial that defaults to 0.5.

**Architecture:** All variation is applied by modulating the per-sample chain data inside `RiverNetwork.rebuild()`, between `chainPoints()` and the offset-ring construction. Everything downstream — mitred frames, offset rings, containment, terrain carve radius, collision corridors, wading shelf — already consumes per-sample position and width, so it inherits the variation with no further change. Noise is keyed to **world XZ** so variation is a property of place.

**Tech Stack:** Vanilla ES modules, Three.js 0.160 via importmap (no bundler), Puppeteer for browser-side geometry tests, plain Node for pure-math tests.

**Spec:** `docs/superpowers/specs/2026-07-21-river-naturalness-design.md`

## Global Constraints

- **No git commits.** The user is deliberately keeping this repository uncommitted. Every task ends with a verification step instead of a commit. Do not run `git commit`, `git add`, or `git checkout`.
- **No new dependencies.** No bundler exists; browser code resolves `three` through the importmap in `index.html`.
- **`src/editor/river-noise.js` must not import `three`** so it stays testable in plain Node.
- Browser tests need `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome` on this machine (Puppeteer's bundled Chrome is not installed).
- `naturalness: 0` must reproduce the current uniform channel exactly. This is the escape hatch and is asserted by tests.
- Indentation in `src/editor/river-network.js` and `src/editor/scene-editor.js` is **4 spaces**. In `src/editor/ribbon-geometry.js` and `src/core/collision.js` it is **2 spaces**. Match the file you are editing.
- Do not weaken or delete existing assertions in `scripts/river-geometry-test.mjs`. They encode invariants that took a long debugging session to establish.

## File Structure

| File | Responsibility |
|---|---|
| `src/editor/river-noise.js` (new) | Deterministic world-XZ value noise. Pure math, no `three`. |
| `src/editor/river-network.js` (modify) | `naturalness` setting; the three modulations inside `rebuild()`; `chainPoints` returns node indices. |
| `src/editor/scene-editor.js` (modify) | GUI slider and settings sync. |
| `scripts/river-test.mjs` (modify) | Fast offline tests: noise properties, settings round-trip. |
| `scripts/river-geometry-test.mjs` (modify) | Browser geometry tests, parameterised over naturalness. |
| `README.md` (modify) | Document the dial. |

---

### Task 1: Deterministic world-XZ noise

**Files:**
- Create: `src/editor/river-noise.js`
- Test: `scripts/river-test.mjs` (append before the `createStaticServer` section)

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `noiseXZ(x: number, z: number, frequency: number, seed?: number) -> number` in `[-1, 1]`
  - `fbmXZ(x: number, z: number, frequency: number, seed?: number, octaves?: number) -> number` in `[-1, 1]`

- [ ] **Step 1: Write the failing test**

Append to `scripts/river-test.mjs`, immediately after the existing `clipped` assertions and before `const server = createStaticServer(process.cwd());`:

```js
// --- river noise -------------------------------------------------------
const { noiseXZ, fbmXZ } = await import('../src/editor/river-noise.js');

let noiseMin = Infinity;
let noiseMax = -Infinity;
for (let x = -400; x <= 400; x += 7.3) {
    for (let z = -400; z <= 400; z += 11.7) {
        const value = fbmXZ(x, z, 0.03, 1301, 3);
        noiseMin = Math.min(noiseMin, value);
        noiseMax = Math.max(noiseMax, value);
    }
}
assert.ok(noiseMin >= -1 && noiseMax <= 1, `noise must stay in [-1,1], got [${noiseMin}, ${noiseMax}]`);
assert.ok(noiseMax - noiseMin > 0.5, `noise must actually vary, range was ${noiseMax - noiseMin}`);

assert.equal(
    noiseXZ(12.5, -8.25, 0.03, 7),
    noiseXZ(12.5, -8.25, 0.03, 7),
    'noise must be deterministic for the same input',
);
assert.notEqual(
    noiseXZ(12.5, -8.25, 0.03, 7),
    noiseXZ(12.5, -8.25, 0.03, 8),
    'different seeds must give different fields',
);

// Smooth: a small step in world space must not jump the value.
let worstJump = 0;
for (let x = -50; x < 50; x += 0.37) {
    worstJump = Math.max(worstJump, Math.abs(noiseXZ(x, 3, 0.03, 11) - noiseXZ(x + 0.05, 3, 0.03, 11)));
}
assert.ok(worstJump < 0.05, `noise must be smooth, worst 0.05-unit jump was ${worstJump}`);

// Negative coordinates must behave like positive ones (Math.floor / imul).
assert.ok(Number.isFinite(noiseXZ(-123.4, -567.8, 0.03, 3)), 'noise must handle negative coordinates');
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:river`
Expected: FAIL — `Cannot find module '.../src/editor/river-noise.js'`

- [ ] **Step 3: Write the implementation**

Create `src/editor/river-noise.js` (2-space indent, new file, no `three` import):

```js
// Deterministic value noise over world XZ, used to give rivers natural
// variation in width, path and shoreline.
//
// Keyed to world POSITION on purpose. The variation becomes a property of
// place, so dragging one node re-rolls only its own neighbourhood instead of
// reshuffling the whole river, and a save/reload reproduces it exactly. Keying
// to sample index or arc length would shift every downstream sample whenever a
// node is inserted or removed.
//
// Deliberately free of any `three` import so it can be tested in plain Node.

function hash2(ix, iz, seed) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(seed, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Smooth value noise in [-1, 1]. `frequency` is cycles per world unit. */
export function noiseXZ(x, z, frequency, seed = 0) {
  const gx = x * frequency;
  const gz = z * frequency;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  const top = a + (b - a) * sx;
  const bottom = c + (d - c) * sx;
  return (top + (bottom - top) * sz) * 2 - 1;
}

/** Fractal sum of `octaves` noise layers, normalised back into [-1, 1]. */
export function fbmXZ(x, z, frequency, seed = 0, octaves = 3) {
  let sum = 0;
  let total = 0;
  let amplitude = 1;
  let step = frequency;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += noiseXZ(x, z, step, seed + octave * 101) * amplitude;
    total += amplitude;
    amplitude *= 0.5;
    step *= 2;
  }
  return sum / total;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npm run test:river`
Expected: PASS — ends with `River tests passed: ...` (the browser geometry stage runs after; it should also still pass)

- [ ] **Step 5: Verify no regression**

Run: `npm run check`
Expected: `Project check passed: 29 source modules and 33 configured assets.` (module count rises from 28 to 29)

---

### Task 2: `naturalness` setting and GUI

**Files:**
- Modify: `src/editor/river-network.js` — `RIVER_DEFAULTS` (line ~7), `configure()` (line ~284)
- Modify: `src/editor/scene-editor.js` — settings defaults (~line 145), River Builder folder (~line 244), `syncRiverSettings` (~line 401), `syncSettingsFromRiverData` (~line 417)
- Test: `scripts/river-test.mjs` (existing round-trip payload)

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `this.opts.naturalness` — a number in `[0, 1]`, read by Tasks 4, 5 and 6.

- [ ] **Step 1: Write the failing test**

In `scripts/river-test.mjs`, find the `rivers.settings` object inside `payload` and replace it with:

```js
            settings: { width: 6, bankWidth: 1.25, bedDepth: 0.75, bankDrop: 0.5, waterLift: 0.03, wadingDepth: 0.4, smooth: 16, flowSpeed: -0.12, naturalness: 0.35 },
```

Then add, immediately after the existing `assert.deepEqual(... 'river graph and signed flow must round-trip')` line:

```js
assert.equal(
    (await (await fetch(`http://127.0.0.1:${port}/public/assets/scene-edits/${key}.json`)).json()).rivers.settings.naturalness,
    0.35,
    'naturalness must round-trip through the scene edit file',
);
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npm run test:river`
Expected: FAIL — the `deepEqual` on `rivers` fails because the saved settings do not contain `naturalness`.

- [ ] **Step 3: Add the setting**

In `src/editor/river-network.js`, inside `RIVER_DEFAULTS`, add after the `smooth: 16,` line:

```js
    // 0 reproduces a dead-uniform canal; 1 is maximum procedural variation in
    // width, path and shoreline. See river-noise.js for why it is stable under
    // editing.
    naturalness: 0.5,
```

`toJSON()` and `load()` need **no change**: `toJSON()` already emits
`settings: { ...this.opts }` and `load()` already does
`{ ...RIVER_DEFAULTS, ...data.settings }`, so a new key round-trips for free.
The test in Step 1 is what proves it.

In `configure()`, add this line directly after the `bankDrop:` line:

```js
            naturalness: safeNumber(values.naturalness, this.opts.naturalness, 0, 1),
```

and change the `geometryChanged` list to include it:

```js
        const geometryChanged = ['width', 'bankWidth', 'bedDepth', 'bankDrop', 'waterLift', 'wadingDepth', 'smooth', 'naturalness']
```

- [ ] **Step 4: Wire the GUI**

In `src/editor/scene-editor.js`, add to the settings defaults right after `riverBankDrop: 0.5,`:

```js
            riverNaturalness: 0.5,
```

Add the control directly after the `riverSmoothness` controller line:

```js
        this.controllers.push(riverFolder.add(this.settings, 'riverNaturalness', 0, 1, 0.05).name('Naturalness').onChange(() => this.syncRiverSettings()));
```

In `syncRiverSettings()`, add after the `bankDrop:` line:

```js
            naturalness: this.settings.riverNaturalness,
```

In `syncSettingsFromRiverData()`, add after the `this.settings.riverBankDrop = opts.bankDrop;` line:

```js
        this.settings.riverNaturalness = opts.naturalness;
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npm run check && npm run test:river`
Expected: `Project check passed: 29 source modules...` then `River tests passed: ...` and `River geometry tests passed: ...`

The setting exists and round-trips but changes nothing yet — that is correct at this point.

---

### Task 3: Parameterise the geometry test over naturalness

This task adds the safety net **before** any geometry changes, so Tasks 4–6 are guarded from the first line.

**Files:**
- Modify: `scripts/river-geometry-test.mjs`

**Interfaces:**
- Consumes: `naturalness` from Task 2.
- Produces: a test harness that runs every case at naturalness `0` and `0.5`, plus per-case `widthRatio` and `positionHash` measurements used by Tasks 4–6.

- [ ] **Step 1: Change the harness to run each case twice**

Replace the `SETTINGS` constant with a base plus a level list:

```js
const BASE_SETTINGS = { width: 6, bankWidth: 1.25, bedDepth: 0.75, bankDrop: 0.5, waterLift: 0.03, wadingDepth: 0.4, smooth: 16, flowSpeed: 0.09 };
// Every invariant is asserted at both ends of the dial: 0 is the uniform
// canal that must never regress, 0.5 is the shipping default.
// 1.0 is included because the GUI slider reaches it and because it is the only
// regime where meander's curvature cap actually binds — at 0.5 the coefficient
// term always wins the Math.min, leaving the anti-shard guard unexercised.
const LEVELS = [0, 0.5, 1];
```

Change the `page.evaluate` call at the bottom of the block from `}, CASES, SETTINGS);` to:

```js
    }, CASES, BASE_SETTINGS, LEVELS);
```

and its signature from `async (cases, settings) => {` to:

```js
    const results = await page.evaluate(async (cases, baseSettings, levels) => {
```

- [ ] **Step 2: Build one result per (case, level)**

Replace `return cases.map((testCase) => {` with:

```js
        const runs = [];
        for (const testCase of cases) for (const naturalness of levels) runs.push({ testCase, naturalness });
        return runs.map(({ testCase, naturalness }) => {
            const settings = { ...baseSettings, naturalness };
```

Inside that callback, `network.load({ ... settings })` already passes `settings`, which now carries `naturalness`.

- [ ] **Step 3: Measure width variation, and hash the geometry twice**

Immediately before `network.clear();` in the same callback, add:

```js
            // Does the dial actually do anything, and is it stable?
            let minWidth = Infinity;
            let maxWidth = 0;
            for (const s of network.samples) {
                minWidth = Math.min(minWidth, s.widthA, s.widthB);
                maxWidth = Math.max(maxWidth, s.widthA, s.widthB);
            }
            const widthRatio = minWidth > 0 ? maxWidth / minWidth : 0;
            let riverLength = 0;
            for (const s of network.samples) riverLength += Math.hypot(s.b.x - s.a.x, s.b.z - s.a.z);

            const hashPositions = (mesh) => {
                const array = mesh.geometry.getAttribute('position').array;
                let hash = 2166136261;
                for (let i = 0; i < array.length; i += 1) {
                    hash ^= Math.round(array[i] * 4096);
                    hash = Math.imul(hash, 16777619);
                }
                return hash >>> 0;
            };
            const positionHash = hashPositions(network.bankMesh);

            // Same graph, same settings, built again: must be identical.
            const repeat = new RiverNetwork(new THREE.Group(), settings);
            repeat.load({
                nodes: testCase.points.map((position, index) => ({ id: index + 1, position })),
                edges: testCase.points.slice(1).map((_, index) => ({ id: index + 1, from: index + 1, to: index + 2 })),
                settings,
            });
            const repeatHash = hashPositions(repeat.bankMesh);
            repeat.dispose();
```

Add these to the returned object, after `clearedTriangles,`:

```js
                naturalness,
                widthRatio,
                riverLength,
                deterministic: positionHash === repeatHash,
```

and change the returned `name:` line to keep the level visible:

```js
                name: `${testCase.name} @ n=${naturalness}`,
```

- [ ] **Step 4: Assert determinism**

In the reporting loop at the bottom, add after the `inChannel === 0` check:

```js
        if (!result.deterministic) {
            failures.push(`${result.name}: rebuilding the same graph produced different geometry — variation must be keyed to world position, not to sample index or call order`);
        }
```

Update the per-result `console.log` line to include the ratio:

```js
        console.log(`  ${result.name}: ${result.triangles} bank tris, bank over water ${result.covering}/${result.inChannel}, width ratio ${result.widthRatio.toFixed(2)}, bank band ${result.uncoveredPct}% uncovered (${result.uncovered}/${result.probes})`);
```

- [ ] **Step 5: Run the test**

Run: `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome node scripts/river-geometry-test.mjs`
Expected: PASS — 14 lines (7 cases × 2 levels). Every `width ratio` prints `1.00`, because nothing varies yet. Determinism passes on current code.

If any line reports a width ratio other than `1.00` at this point, stop: something already varies and the later assertions will be meaningless.

---

### Task 4: Width wander, with depth following inversely

**Files:**
- Modify: `src/editor/river-network.js` — import (line 1–5), new method on `RiverNetwork`, `rebuild()` chain loop (~line 585), `bedY` (~line 593)
- Test: `scripts/river-geometry-test.mjs`

**Interfaces:**
- Consumes: `fbmXZ` from Task 1; `this.opts.naturalness` from Task 2; the harness from Task 3.
- Produces: `sample.depthScale: number` on every chain sample (1 when naturalness is 0), read nowhere else.

- [ ] **Step 1: Write the failing assertions**

In `scripts/river-geometry-test.mjs`, in the reporting loop, add after the determinism check:

```js
        if (result.naturalness === 0 && result.widthRatio > 1.0001) {
            failures.push(`${result.name}: naturalness 0 must reproduce a uniform channel, width ratio was ${result.widthRatio.toFixed(3)}`);
        }
        // A river only a few channel widths long cannot traverse enough of the
        // noise field to vary much, and a real creek that short does not vary
        // much either. Amplitude caps the achievable ratio at 1.5, and the
        // 20-unit case measured 1.06 at EVERY frequency tried — so assert the
        // variation only where it is geometrically achievable.
        //
        // The 1.10 bar is calibrated from MEASURED output, not predicted: the
        // weakest long case (sharp 90 degree V, 57 units) sits at 1.115.
        // An earlier 1.12 came from an offline straight-line model and was
        // slightly optimistic, because the real path is a Hermite curve.
        const MIN_LENGTH_FOR_WIDTH_VARIATION = 40;
        if (result.naturalness > 0 && result.riverLength >= MIN_LENGTH_FOR_WIDTH_VARIATION && result.widthRatio < 1.10) {
            failures.push(`${result.name}: naturalness ${result.naturalness} barely varied the width (ratio ${result.widthRatio.toFixed(3)} over ${result.riverLength.toFixed(0)} units) — the dial is not doing anything`);
        }
```

- [ ] **Step 2: Run test to verify it fails**

Run: `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome node scripts/river-geometry-test.mjs`
Expected: FAIL — 7 failures, one per case, all `naturalness 0.5 barely varied the width (ratio 1.000)`.

- [ ] **Step 3: Implement width wander**

In `src/editor/river-network.js`, add to the import block at the top:

```js
import { fbmXZ } from './river-noise.js';
```

Add this method to `RiverNetwork`, directly above `rebuild()`:

```js
    // --- procedural naturalness ------------------------------------------
    // Widen and narrow the channel along its length, and let depth follow
    // inversely so wide stretches read as shallow riffles and narrow ones as
    // deeper pools. Sampled by world position, so this is stable when nodes
    // move: see river-noise.js.
    applyWidthWander(points) {
        const strength = this.opts.naturalness;
        for (const sample of points) {
            if (strength <= 0) { sample.depthScale = 1; continue; }
            const wobble = fbmXZ(sample.pos.x, sample.pos.z, 0.09, 1301, 3);
            const scale = THREE.MathUtils.clamp(1 + strength * 0.4 * wobble, 0.6, 1.4);
            sample.width *= scale;
            // Wide and shallow, or narrow and deep. Clamped tighter than the
            // width so the bed can never surface through the water.
            sample.depthScale = THREE.MathUtils.clamp(2 - scale, 0.75, 1.3);
        }
    }
```

In `rebuild()`, directly after the `if (points.length < 2) continue;` line, add:

```js
            this.applyWidthWander(points);
```

Change the `bedY` line from `const bedY = waterY.map((y) => y - this.opts.bedDepth);` to:

```js
            const bedY = waterY.map((y, i) => y - this.opts.bedDepth * (points[i].depthScale ?? 1));
```

- [ ] **Step 4: Run test to verify it passes**

Run: `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome node scripts/river-geometry-test.mjs`
Expected: PASS — `n=0` lines show width ratio `1.00`, `n=0.5` lines show ratios above `1.15`, all existing invariants still `0`.

- [ ] **Step 5: Verify the whole suite**

Run: `npm run check && npm run test:river && npm run test:collision`
Expected: all pass. Collision must still pass because `this.samples` now carries the modulated widths, which is intended.

---

### Task 5: Meander between nodes

**Files:**
- Modify: `src/editor/river-network.js` — `chainPoints()` (~line 425), new method, `rebuild()` chain loop
- Test: `scripts/river-geometry-test.mjs`

**Interfaces:**
- Consumes: `fbmXZ` (Task 1), `this.opts.naturalness` (Task 2), harness (Task 3).
- Produces: `chainPoints()` return value gains `nodeIndices: number[]` — indices into `points` that correspond to authored nodes, always including `0` and `points.length - 1`.

- [ ] **Step 1: Write the failing assertion**

In `scripts/river-geometry-test.mjs`, inside the page callback, immediately after the `widthRatio` block from Task 3, add:

```js
            // Meander: the path between nodes must leave the straight line,
            // while the nodes themselves stay exactly where they were placed.
            let maxNodeDrift = 0;
            for (const node of network.nodes) {
                let nearest = Infinity;
                for (const s of network.samples) {
                    nearest = Math.min(nearest, Math.hypot(s.a.x - node.pos.x, s.a.z - node.pos.z));
                }
                maxNodeDrift = Math.max(maxNodeDrift, nearest);
            }
```

Add `maxNodeDrift,` to the returned object, and in the reporting loop:

```js
        if (result.maxNodeDrift > 0.35) {
            failures.push(`${result.name}: authored nodes drifted ${result.maxNodeDrift.toFixed(2)} units off the channel — meander must taper to zero at every node`);
        }
```

- [ ] **Step 2: Run test to verify it still passes**

Run: `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome node scripts/river-geometry-test.mjs`
Expected: PASS. This assertion guards Step 3 rather than failing first — it exists to catch the most likely way meander goes wrong.

- [ ] **Step 3: Have `chainPoints` report node positions**

Replace the body of `chainPoints(oriented)` with:

```js
    chainPoints(oriented) {
        const points = [];
        const segmentEdges = [];
        const nodeIndices = [];
        for (const { edge, reversed } of oriented) {
            let samples = this.sampleEdge(edge);
            if (samples.length < 2) continue;
            if (reversed) samples = samples.slice().reverse();
            if (!points.length) nodeIndices.push(0);
            for (let index = points.length ? 1 : 0; index < samples.length; index += 1) {
                points.push(samples[index]);
                if (points.length > 1) segmentEdges.push(edge);
            }
            nodeIndices.push(points.length - 1);
        }
        return { points, segmentEdges, nodeIndices };
    }
```

- [ ] **Step 4: Implement meander**

Add this method to `RiverNetwork`, directly below `applyWidthWander`:

```js
    // Drift the channel off the straight run between nodes, so a two-node
    // river is not a ruled line. Tapers to exactly zero at every authored node,
    // so the nodes you placed stay on the centreline.
    applyMeander(points, nodeIndices) {
        const strength = this.opts.naturalness;
        if (strength <= 0 || points.length < 3 || nodeIndices.length < 2) return;
        // Perpendiculars come from the UNMEANDERED path, captured before
        // anything moves, so the offset cannot feed back on itself.
        const base = points.map((sample) => sample.pos.clone());
        const offsets = new Array(points.length).fill(0);

        for (let span = 0; span < nodeIndices.length - 1; span += 1) {
            const from = nodeIndices[span];
            const to = nodeIndices[span + 1];
            if (to - from < 2) continue;
            const spanLength = base[from].distanceTo(base[to]);
            if (spanLength < EPSILON) continue;
            // A river cannot meander across a distance barely longer than it is
            // wide, and a real creek that short does not. Amplitude is zero at
            // or below 2 channel widths of run and reaches full strength at 6.
            // Without this one
            // 20-unit test river (9.9-unit arms on an 8.5-wide channel) drags
            // the coefficient down 7x for every other river on the map.
            const channelWidth = Math.max(points[from].width, EPSILON);
            const room = THREE.MathUtils.clamp(spanLength / (channelWidth * 4) - 0.5, 0, 1);
            if (room <= 0) continue;
            // A sine bulge of amplitude A over span L peaks at curvature
            // A*PI^2/L^2, i.e. radius L^2/(A*PI^2). Cap A so that radius stays
            // above the outer bank, or meander reintroduces the shard
            // artifacts that tight bends used to produce.
            const minRadius = this.opts.width * 0.5 + this.opts.bankWidth;
            const curvatureCap = (spanLength * spanLength) / (Math.PI * Math.PI * Math.max(minRadius, EPSILON));
            for (let i = from + 1; i < to; i += 1) {
                const t = (i - from) / (to - from);
                const taper = Math.sin(Math.PI * t);
                const amplitude = strength * room * Math.min(
                    0.22 * spanLength,
                    2 * points[i].width,
                    curvatureCap,
                );
                offsets[i] = amplitude * taper * fbmXZ(base[i].x, base[i].z, 0.02, 7717, 2);
            }
        }

        for (let i = 1; i < points.length - 1; i += 1) {
            if (!offsets[i]) continue;
            const previous = base[Math.max(0, i - 1)];
            const next = base[Math.min(base.length - 1, i + 1)];
            const tx = next.x - previous.x;
            const tz = next.z - previous.z;
            const length = Math.hypot(tx, tz);
            if (length < EPSILON) continue;
            points[i].pos.x += (-tz / length) * offsets[i];
            points[i].pos.z += (tx / length) * offsets[i];
        }
    }
```

In `rebuild()`, change the destructuring line and add the call:

```js
            const { points, segmentEdges, nodeIndices } = this.chainPoints(oriented);
            if (points.length < 2) continue;

            this.applyWidthWander(points);
            this.applyMeander(points, nodeIndices);
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome node scripts/river-geometry-test.mjs`
Expected: PASS — all invariants hold at both levels, node drift stays under 0.35.

If `bank over water` or `bank band uncovered` regresses at `n=0.5`, the curvature cap is too loose: lower the `0.22 * spanLength` term rather than removing the cap.

- [ ] **Step 6: Verify the whole suite**

Run: `npm run check && npm run test:river && npm run test:collision`
Expected: all pass.

---

### Task 6: Irregular waterline

**Files:**
- Modify: `src/editor/river-network.js` — `rebuild()`, AFTER the containment pass (see Step 2; the ordering is load-bearing)
- Modify: `scripts/river-geometry-test.mjs` — remove leftover scaffolding only

**Interfaces:**
- Consumes: `fbmXZ` (Task 1), `frames`, `halfWidth`, `waterRings`, `bankRings` local to the chain loop.
- Produces: nothing consumed elsewhere.

**This task deliberately adds no new assertion.** Three attempts at a shoreline
metric were designed, implemented and measured, and all three were unsound:

1. An absolute "shore roughness" threshold. The water ring is deliberately left
   uncapped at corners (capping it necked the channel shut and exposed the bed
   as a brown bowtie), so mitre stretch alone produced roughness of 0.43-0.98 on
   bent cases with **no jitter code present at all**, dwarfing the jitter's own
   0.45 maximum.
2. Left/right shore symmetry via nearest-segment lookup. The lookup picks the
   nearest segment across the whole polyline, so at bends and self-approaching
   geometry a vertex measures closest to a non-corresponding segment and flips
   sides. Left/right counts diverged in 12 of 14 non-zero runs.
3. The same symmetry check with an `Infinity` sentinel for count mismatch.
   `Infinity` does not survive Puppeteer's `page.evaluate` JSON channel — it
   arrives as `null`, and `null > 1e-4` is `false`, so the assertion silently
   defeated itself.

What the jitter needs verified is already covered elsewhere:

- **Per-side independence** is a property of the noise, not the mesh, and Task 1
  already asserts that two different seeds give different fields.
- **The `naturalness: 0` escape hatch** is guaranteed twice over structurally:
  the jitter sits inside `if (this.opts.naturalness > 0)`, and its amplitude is
  `naturalness * 0.15 * halfWidth`, which is zero at `n=0` regardless.

So this task's automated value is that the **existing** invariants — bank-band
coverage, bank-over-water, determinism, node drift — all still hold at
naturalness 0, 0.5 and 1 with the jitter present. That is the real risk, since
the jitter moves the water edge that the containment pass and the terrain carve
radius are both measured against. Visual confirmation that the shoreline
actually scallops is Task 7, Step 3, item 6.

- [ ] **Step 1: Remove leftover scaffolding**

Earlier blocked attempts may have left a `shoreRoughness` or `shoreAsymmetry`
measurement, a `signedOffset` helper, or related assertions in
`scripts/river-geometry-test.mjs`. Remove all of it. Confirm with:

Run: `grep -n "shoreRoughness\|shoreAsymmetry\|signedOffset" scripts/river-geometry-test.mjs`
Expected: no output.

Do not remove anything else. `maxNodeDrift`, `widthRatio`, `riverLength`,
`deterministic`, `covering`, `inChannel` and every existing assertion stay.

- [ ] **Step 2: Implement the shoreline jitter**

In `rebuild()`, insert this **after the containment pass has finished** — that
is, after the `for (let level = 0; level < bankRings.length - 1; ...)` loop that
pushes above-water bank vertices back outside `channelRadius`, and before the
`// Exact outer reach of the trench mouth` comment.

**The ordering is load-bearing and was got wrong once.** Placing the jitter
*before* containment fails: containment only touches `bankRings`, never
`waterRings`, so when a jittered corner vertex reads a smaller *global*
nearest-centreline distance (its nearest point jumps to a different segment even
though it moved outward in its own local frame), containment scales that bank
vertex and not the water column beside it. The weld between the waterline ring
and the water edge breaks at exactly the sharpest corner, and `bank over water`
regresses — measured at 1.05% on `sharp 90 degree V @ n=0.5` and 1.21% on
`asymmetric arms @ n=1`, against a 1% cap, from 0% at their own `n=0` baselines.

Running it afterwards leaves containment operating on un-jittered rings exactly
as it did before this feature existed, and nothing runs after the jitter to pull
the two apart. Insert:

```js
            // Break the shoreline off a perfect parallel offset: small coves
            // and points. Outward only, so the water edge can never move INTO
            // the channel and trip the containment pass below, and applied to
            // the water column and the bank's waterline ring together so the
            // two stay welded. Independent seeds per side, or the two shores
            // come out as mirror images of each other.
            if (this.opts.naturalness > 0) {
                const jitterFor = (seed) => centers.map((centre, i) => {
                    const amplitude = this.opts.naturalness * 0.15 * halfWidth[i];
                    return amplitude * (0.5 + 0.5 * fbmXZ(centre.x, centre.z, 0.09, seed, 2));
                });
                const leftJitter = jitterFor(4211);
                const rightJitter = jitterFor(9187);
                const nudge = (ring, jitter, sign) => {
                    if (!ring) return;
                    for (let i = 0; i < ring.length; i += 1) {
                        ring[i].x += frames[i].normal.x * jitter[i] * sign;
                        ring[i].z += frames[i].normal.z * jitter[i] * sign;
                    }
                };
                nudge(waterRings.get(-1), leftJitter, 1);
                nudge(bankRings[3].left, leftJitter, 1);
                nudge(waterRings.get(1), rightJitter, -1);
                nudge(bankRings[3].right, rightJitter, -1);
            }
```

`waterRings` is a `Map` keyed by signed column factor: `-1` is the LEFT outer
water column, `+1` the RIGHT. `bankRings[3]` is the waterline ring.

Do NOT apply the jitter to `bankRings[0]`, `[1]` or `[2]` — those form the
trench mouth the terrain cut is measured against, and jittering them would
ripple the carve edge.

- [ ] **Step 3: Run the geometry test**

Run: `PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome node scripts/river-geometry-test.mjs`
Expected: all 21 lines pass (7 cases x naturalness 0, 0.5, 1).

If `bank over water` regresses, the jitter is going inward somewhere: confirm
the `0.5 + 0.5 *` mapping is present so the term is never negative. Report the
numbers; do not tune any threshold.

- [ ] **Step 4: Verify the whole suite**

Run: `npm run check && PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome npm run test:river && PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome npm run test:collision && PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome npm run test:mobile`
Expected: all pass.

---

### Task 7: Documentation and final verification

**Files:**
- Modify: `README.md` — River builder section

- [ ] **Step 1: Document the dial**

In `README.md`, in the "River builder" section, find the sentence beginning `Defaults are width \`6\`, bank width \`1.25\`, bank drop \`0.5\`` and add `naturalness \`0.5\`,` after `bank drop \`0.5\`,`. Then add this paragraph directly after that sentence's paragraph:

```markdown
**Naturalness** (`0`–`1`) drives procedural variation: the channel widens and narrows along its length, wanders off the straight run between nodes, and its shoreline breaks off a perfect parallel offset into small coves and points. Depth follows width inversely, so wide stretches read as shallow riffles and narrow ones as deeper pools. The nodes you place always stay on the centreline. Set it to `0` for a dead-straight uniform channel — a canal or an irrigation ditch.

The variation is keyed to world position, so it is stable: dragging one node re-rolls only its own neighbourhood, and saving and reloading reproduces the same river exactly.
```

- [ ] **Step 2: Run the full suite**

Run:

```bash
npm run check
PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome npm run test:river
PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome npm run test:collision
PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome npm run test:mobile
PUPPETEER_EXECUTABLE_PATH=/usr/bin/google-chrome npm run test:smoke
```

Expected: `check` reports 29 modules; river, collision and mobile all pass; smoke reports `"webgl": true` with only the two known benign 404s (favicon and the optional scene-edits probe).

- [ ] **Step 3: Manual check in the editor**

Run `npm run dev`, open the scene, press `Shift+G`, choose **Build Rivers**, and:

1. Draw a **two-node** river. It must not read as a ruled line.
2. Drag **Naturalness to 0**. The river must snap back to a uniform straight channel.
3. Return it to `0.5`, then **drag one node**. The rest of the river must not visibly reshuffle.
4. **Save This Scene**, reload, and confirm the river comes back with the same shape.
5. Walk the player into the river at a wide stretch and a narrow one, and confirm the wading shelf still catches you in both.
6. Look along the water's edge at `0.5`: it should break into shallow coves and points rather than running perfectly parallel to the channel. Compare against `0`, where it must be exactly parallel. This is the only check that the shoreline jitter of Task 6 is doing its job.

---

## Notes for the implementer

- `EPSILON` is already defined at the top of `src/editor/river-network.js` as `1e-5`. Use it rather than introducing another constant.
- `THREE.MathUtils.clamp` is available; `river-network.js` already imports `three` as `THREE`.
- The chain loop mutates `points[i].pos` in place. Those `Vector3`s are freshly created by `sampleEdge()` on every rebuild, so mutation is safe and is what makes collision corridors and the terrain carve follow the meander automatically.
- Do not apply the shoreline jitter to `bankRings[0]`, `[1]` or `[2]`. Those form the trench mouth that the terrain cut is measured against; jittering them would ripple the carve edge.
- If a task's test fails in a way the plan does not describe, stop and investigate the root cause rather than adjusting thresholds. The invariants in this test file were expensive to establish.
