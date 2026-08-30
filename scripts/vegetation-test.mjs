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
    // WebGL flags (matching smoke-test.mjs) so the wind coverage block below
    // can build a real WebGLRenderer and get a real compiled program out of
    // it, rather than asserting on material configuration alone.
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        args: ['--no-sandbox', '--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'],
    });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/vegetation.html`, {
        waitUntil: 'domcontentloaded', timeout: 60_000,
    });

    const { presets, meta } = await page.evaluate(async () => {
        const { SPECIES_PRESETS, SPECIES_IDS, PICKER_GROUPS } = await import('/src/systems/vegetation/species-presets.js');
        const FORMS = ['tree', 'bush', 'blades', 'log', 'stump', 'hedge'];
        const presets = SPECIES_IDS.map((id) => {
            const p = SPECIES_PRESETS[id];
            return {
                id,
                present: Boolean(p),
                idMatches: p?.id === id,
                formValid: FORMS.includes(p?.form),
                budgetOk: Array.isArray(p?.budget) && p.budget.length === 2
                    && p.budget.every((n) => Number.isFinite(n) && n > 0)
                    && p.budget[0] > p.budget[1],
                boundsOk: Number.isFinite(p?.boundsMax?.radius) && p.boundsMax.radius > 0
                    && Number.isFinite(p?.boundsMax?.height) && p.boundsMax.height > 0,
                hasParts: Boolean(p?.bark) || Boolean(p?.foliage),
                swayOk: Number.isFinite(p?.sway) && p.sway >= 0 && p.sway <= 1,
                labelOk: typeof p?.label === 'string' && p.label.length > 0,
            };
        });

        // Set-level invariants, asserted separately from the per-species rows
        // above so each check keeps its own name instead of overloading the
        // per-preset field names with unrelated meaning.
        const meta = {
            speciesIdsCount: SPECIES_IDS.length === 12,
            presetKeysCount: Object.keys(SPECIES_PRESETS).length === 12,
            pickerTreeCount: PICKER_GROUPS.tree.length === 5,
            pickerBushCount: PICKER_GROUPS.bush.length === 3,
            pickerAllCount: PICKER_GROUPS.all.length === 12,
            pickerAllKnownToSpeciesIds: PICKER_GROUPS.all.every((sid) => SPECIES_IDS.includes(sid)),
        };

        return { presets, meta };
    });

    for (const row of presets) {
        for (const [key, ok] of Object.entries(row)) {
            if (key === 'id') continue;
            if (!ok) failures.push(`${row.id}: failed check "${key}"`);
        }
    }
    for (const [key, ok] of Object.entries(meta)) {
        if (!ok) failures.push(`__meta__: failed check "${key}"`);
    }

    const bark = await page.evaluate(async () => {
        const { SPECIES_PRESETS, SPECIES_IDS } = await import('/src/systems/vegetation/species-presets.js');
        const { buildSpecies, countTriangles, VEGETATION_LOD_LEVELS } = await import('/src/systems/vegetation/vegetation-generator.js');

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
        // Mirrors vegetation-field.js rebuildCollider()'s SIDES=6 prism: the
        // same factor that inflates a hexagon's vertex radius so its apothem
        // (worst-case clearance) meets collider.radius in every direction.
        const APOTHEM_FACTOR = 1 / Math.cos(Math.PI / 6);

        return SPECIES_IDS.map((id) => {
            const preset = SPECIES_PRESETS[id];
            const a = buildSpecies(preset, 1234);
            const b = buildSpecies(preset, 1234);
            const c = buildSpecies(preset, 9999);
            const lods = VEGETATION_LOD_LEVELS.map((level) => a[`lod${level}`]);

            const missing = [];
            let minBaseY = 1e9;
            let maxY = -1e9;
            let maxRadius = 0;
            // Measured on LOD0 only: the guarding check for barrier-species
            // colliders (`colliderSpansFootprint` below) cares about the
            // footprint a player actually meets up close, not a distant
            // LOD2 blob.
            let lod0MaxRadius = 0;
            // Foliage only, not bark: applyWindSway() in vegetation-field.js
            // is applied exclusively to foliageMaterial, so bark's baked
            // swayWeight is inert dead data the shader never reads (visible
            // e.g. on deadTree, whose rigid-branch bark bakes non-zero sway
            // purely as an artifact of buildSkeleton's level-based formula,
            // even though preset.sway is 0). Foliage swayWeight is what wind
            // actually animates, so it is what this invariant must measure.
            let maxFoliageSway = 0;
            for (let i = 0; i < lods.length; i += 1) {
                for (const part of ['bark', 'foliage']) {
                    const geo = lods[i][part];
                    if (!geo) continue;
                    for (const name of REQUIRED) {
                        if (!geo.getAttribute(name)) missing.push(`lod${VEGETATION_LOD_LEVELS[i]}.${part}.${name}`);
                    }
                    geo.computeBoundingBox();
                    const bb = geo.boundingBox;
                    minBaseY = Math.min(minBaseY, bb.min.y);
                    maxY = Math.max(maxY, bb.max.y);
                    maxRadius = Math.max(maxRadius,
                        Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z));
                    if (i === 0) {
                        lod0MaxRadius = Math.max(lod0MaxRadius,
                            Math.abs(bb.min.x), Math.abs(bb.max.x), Math.abs(bb.min.z), Math.abs(bb.max.z));
                    }
                    if (part === 'foliage') {
                        const sway = geo.getAttribute('swayWeight');
                        for (let k = 0; k < sway.count; k += 1) {
                            maxFoliageSway = Math.max(maxFoliageSway, sway.getX(k));
                        }
                    }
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
                foliagePresent: preset.foliage ? Boolean(a.lod0.foliage) : true,
                foliageAbsent: preset.foliage ? true : a.lod0.foliage === null,
                tris,
                budget: preset.budget,
                withinBudget: tris.every((t, i) => t <= preset.budget[i]),
                monotonic: tris[0] > tris[1],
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
                // Collider must never be narrower than the extent it blocks.
                // Most species block with their trunk, so a raw radius
                // comparison against baseRadius is the right (and stricter)
                // check. A `span` species (the hedge) blocks with its canopy
                // instead — comparing its stub trunk radius (0.06) would
                // pass at 88% see-through, which is the exact defect this
                // task exists to fix. For those, compare what the run of
                // prisms actually covers — (span / 2) + the apothem-corrected
                // radius rebuildCollider() really builds — against the
                // measured LOD0 footprint.
                colliderCoversTrunk: preset.collider
                    ? (preset.collider.span
                        ? (preset.collider.span / 2) + a.collider.radius * APOTHEM_FACTOR >= lod0MaxRadius
                        : a.collider.radius >= preset.trunk.baseRadius)
                    : true,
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
                        for (const lod of [built.lod0, built.lod2]) {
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
                // A generator emitting swayWeight=0 everywhere would still
                // pass the "attribute exists" check above and wind would be a
                // silent no-op. Measured on foliage only — see the comment
                // where maxFoliageSway is accumulated above for why bark is
                // excluded.
                maxFoliageSway: Math.round(maxFoliageSway * 1000) / 1000,
                swayMagnitudeOk: preset.sway > 0 ? maxFoliageSway > 0 : maxFoliageSway === 0,
            };
        });
    });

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

    for (const row of bark) {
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
        if (!row.foliagePresent) failures.push(`${row.id}: preset declares foliage but none was generated`);
        if (!row.foliageAbsent) failures.push(`${row.id}: preset declares no foliage but foliage was generated`);
        // Task 2 let `fern` and `cattails` skip seedVaries/baseAtOrigin because
        // they had no geometry at all (bark: null plus a stubbed foliage
        // builder). Foliage lands in this task, so that exemption must now be
        // impossible for anyone — otherwise a species could go permanently
        // unchecked behind a not-applicable verdict.
        if (!row.anyGeometry) failures.push(`${row.id}: produced no geometry at all — every species must have bark, foliage, or both by Task 3`);
        if (row.baseAtOrigin === false) failures.push(`${row.id}: base is not on the origin plane (min y ${row.minBaseY}, height ${row.maxY}) — floating above it or buried more than a quarter of its height below it`);
        if (!row.withinBudget) failures.push(`${row.id}: triangle counts ${row.tris.join('/')} exceed budget ${row.budget.join('/')}`);
        if (!row.monotonic) failures.push(`${row.id}: triangle counts ${row.tris.join('/')} are not strictly decreasing across LODs`);
        if (!row.withinBounds) failures.push(`${row.id}: geometry exceeds declared boundsMax`);
        if (!row.boundsReported) failures.push(`${row.id}: reported bounds are missing or exceed boundsMax`);
        if (!row.swayMagnitudeOk) failures.push(`${row.id}: measured max foliage swayWeight is ${row.maxFoliageSway}, which disagrees with preset.sway — a generator emitting 0 everywhere would make wind a silent no-op`);
        if (row.stumpSymmetry !== null && row.stumpSymmetry < 0.85) {
            failures.push(`${row.id}: mesh cross-section collapsed to ${row.stumpSymmetry} of its diameter (min 0.85) — the prism ring is no longer circular`);
        }
    }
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
            return s && s.variants >= 1 && s.lod0Distance > 0 && s.cull > s.lod0Distance;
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
    if (!field.tierShape) failures.push('field: TIER_SETTINGS distances must satisfy 0 < lod0Distance < cull for every tier');
    if (!field.tierValid) failures.push('field: selectVegetationTier returned an out-of-range tier');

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
        for (let d = 0; d < s.lod0Distance * 1.4; d += 0.25) sweep.push([d, true]);
        for (let d = s.lod0Distance * 1.4; d >= 0; d -= 0.25) sweep.push([d, false]);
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

    if (lod.flips !== 2) failures.push(`field: sweeping across the LOD0/2 boundary and back produced ${lod.flips} transitions, expected exactly 2 — the tier is fluttering`);
    // The separation, not the count, is what proves hysteresis exists. Correct
    // hysteresis puts the crossings lod0Distance - lod0Distance/1.15 about
    // 9 units apart at the high tier's 70-unit boundary. Remove hysteresis or
    // pass lodFor a constant instead of the stored tier, and the gap collapses
    // to one sweep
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

    // The debug LOD override, used to A/B the cost of the LOD system itself.
    const lodMode = await page.evaluate(async () => {
        const THREE = await import('three');
        const { VegetationField, TIER_SETTINGS } = await import('/src/systems/vegetation/vegetation-field.js');

        const s = TIER_SETTINGS[0];
        const f = new VegetationField(new THREE.Group(), { tier: 0 });
        // Spread across both tiers and past the cull radius, so all three
        // outcomes (LOD0/LOD2/culled) are represented.
        const spacing = Math.ceil((s.cull * 1.6) / 40);
        for (let i = 0; i < 40; i += 1) {
            f.addInstance({
                speciesId: 'broadleaf', variant: 0,
                x: i * spacing, y: 0, z: 0, yaw: 0, sx: 1, sy: 1, sz: 1, tint: 0xffffff,
            });
        }
        const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
        camera.position.set(0, 2, 0);
        camera.updateMatrixWorld(true);

        const sample = () => {
            f.update({ camera, time: 0 });
            const tiers = new Set();
            let culled = 0;
            for (const instance of f.instances.values()) {
                if (instance._lod === -1) culled += 1;
                else tiers.add(instance._lod);
            }
            return { tiers: [...tiers].sort(), culled };
        };

        f.setLodMode('auto');
        const auto = sample();
        f.setLodMode('lod0');
        const forced = sample();
        f.setLodMode('auto');
        const restored = sample();

        const state = f.getDebugState();
        f.dispose();
        return { auto, forced, restored, state };
    });

    if (lodMode.auto.tiers.length < 2) {
        failures.push(`field: 'auto' resolved only tier(s) ${lodMode.auto.tiers.join('/')} across a cull-spanning line — the sweep is not exercising multiple tiers`);
    }
    if (lodMode.forced.tiers.length !== 1 || lodMode.forced.tiers[0] !== 0) {
        failures.push(`field: 'lod0' mode left instances at tier(s) ${lodMode.forced.tiers.join('/')} — every visible instance must be LOD0`);
    }
    // The discriminating assertion. `lodFor` returns early for culled instances
    // BEFORE the lod0 override, deliberately: forcing full detail must not also
    // disable distance culling, or the A/B measures something other than LOD.
    // Move the override above the cull test and this is what catches it.
    if (lodMode.forced.culled !== lodMode.auto.culled) {
        failures.push(`field: 'lod0' mode changed the culled count (${lodMode.auto.culled} -> ${lodMode.forced.culled}) — it must force detail, not defeat culling`);
    }
    if (lodMode.forced.culled === 0) {
        failures.push('field: no instance fell beyond the cull radius, so the lod0-must-still-cull check proved nothing');
    }
    if (JSON.stringify(lodMode.restored) !== JSON.stringify(lodMode.auto)) {
        failures.push('field: switching back to \'auto\' did not restore the original tier distribution');
    }
    if (lodMode.state.lodMode !== 'auto' || lodMode.state.instances !== 40) {
        failures.push(`field: getDebugState reported ${JSON.stringify(lodMode.state)}, expected lodMode 'auto' and 40 instances`);
    }

    const collider = await page.evaluate(async () => {
        const THREE = await import('three');
        const { VegetationField } = await import('/src/systems/vegetation/vegetation-field.js');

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
        // At yaw 0 a 6-vertex ring's Z bounding-box half-extent lands exactly
        // on the apothem (the worst-case, tightest clearance direction — see
        // the APOTHEM_FACTOR comment in rebuildCollider()), not the full
        // vertex circumradius. That is what makes this the right axis to
        // measure: the X half-extent would instead land on the vertex
        // circumradius and pass trivially without proving the apothem
        // invariant at all.
        const halfWidth = Math.max(
            Math.abs(mesh.geometry.boundingBox.min.z),
            Math.abs(mesh.geometry.boundingBox.max.z),
        );
        // Compare against the built collider's actual radius (0.322 for
        // broadleaf: 0.28 baseRadius x 1.15 radiusScale), not the raw trunk
        // baseRadius (0.28). The old comparison left a 0.4% margin and is
        // what let the hedge's undersized collider ship — 0.204 >= 0.06
        // passed. This is the invariant the APOTHEM_FACTOR comment in
        // rebuildCollider() actually claims.
        const built = f.speciesFor('broadleaf', 0);

        const result = {
            tris,
            expectedTris: perTrunk * 3,
            invisibleMaterial: mesh.material.visible === false,
            objectVisible: mesh.visible === true,
            collidable: mesh.userData.ignoreCollision === false,
            apothem: halfWidth,
            builtColliderRadius: built.collider.radius,
            // The position attribute is a Float32BufferAttribute, so a
            // mathematically-exact-in-float64 equality (apothem ===
            // collider.radius, verified analytically: cos(pi/6) *
            // APOTHEM_FACTOR === 1) loses precision to float32 quantization
            // — measured a -3e-7 gap. 1e-4 absolute is ~300x looser than
            // that, still ~400x tighter than the old check's margin.
            apothemCoversCollider: halfWidth >= built.collider.radius - 1e-4,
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
    if (!collider.apothemCoversCollider) failures.push(`collider: measured apothem ${collider.apothem} is narrower than built.collider.radius ${collider.builtColliderRadius} — the APOTHEM_FACTOR invariant does not hold`);
    if (!collider.signalsAfterAdd) failures.push('collider: onColliderChanged never fired after instances were added');
    // The discriminating check. Without it the `listChanged` gate can be deleted
    // and nothing notices: a single update() has listChanged true either way.
    if (collider.signalsAfterCameraMove !== collider.signalsAfterFirstUpdate) {
        failures.push(`collider: moving the camera rebuilt the colliders (${collider.signalsAfterFirstUpdate} -> ${collider.signalsAfterCameraMove}) — they depend only on the instance list, never on the camera`);
    }

    // A hedge cannot block with a single trunk-derived prism (see the
    // `collider` comment in species-presets.js): one collidable hedge must
    // emit SPAN_PRISMS (3) separate prisms, and the run of prisms must
    // actually reach the hedge's visible LOD0 footprint rather than leaving
    // most of it walk-through, which was the original defect (a player could
    // walk through 88% of every hedge — 0.204 m of collider radius inside a
    // 1.69 m visible half-extent).
    const hedge = await page.evaluate(async () => {
        const THREE = await import('three');
        const { VegetationField } = await import('/src/systems/vegetation/vegetation-field.js');

        const f = new VegetationField(new THREE.Group(), { tier: 0 });
        f.addInstance({ speciesId: 'hedgeSegment', x: 0, y: 0, z: 0, yaw: 0, sx: 1, sy: 1, sz: 1, tint: 0xffffff, variant: 0 });
        const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
        camera.position.set(0, 2, 0);
        camera.updateMatrixWorld(true);
        f.update({ camera, time: 0 });

        const built = f.speciesFor('hedgeSegment', 0);
        // The species' true visible footprint along local X, measured
        // straight from its LOD0 geometry — the same axis and the same LOD
        // the original bug report measured (1.69 m).
        let measuredHalfX = 0;
        for (const part of ['bark', 'foliage']) {
            const geo = built.lod0[part];
            if (!geo) continue;
            geo.computeBoundingBox();
            const bb = geo.boundingBox;
            measuredHalfX = Math.max(measuredHalfX, Math.abs(bb.min.x), Math.abs(bb.max.x));
        }

        const mesh = f.colliderMesh;
        const tris = mesh?.geometry ? mesh.geometry.getAttribute('position').count / 3 : 0;
        mesh.geometry.computeBoundingBox();
        const colliderHalfX = Math.max(
            Math.abs(mesh.geometry.boundingBox.min.x),
            Math.abs(mesh.geometry.boundingBox.max.x),
        );

        const result = {
            tris,
            expectedTris: 36, // SPAN_PRISMS (3) x 12 triangles, one collidable hedge
            measuredHalfX: Math.round(measuredHalfX * 1000) / 1000,
            colliderHalfX: Math.round(colliderHalfX * 1000) / 1000,
            spansFootprint: colliderHalfX >= measuredHalfX,
        };
        f.dispose();
        return result;
    });

    if (hedge.tris !== hedge.expectedTris) failures.push(`hedge collider: expected ${hedge.expectedTris} triangles (3 prisms of 12 for one hedgeSegment instance), got ${hedge.tris} — a hedge must emit multiple prisms along its run, not one`);
    if (!hedge.spansFootprint) failures.push(`hedge collider: collider half-extent along the run (${hedge.colliderHalfX}) does not cover the hedge's measured visible LOD0 footprint (${hedge.measuredHalfX}) — the player could still walk around the ends of the hedge`);

    // Wind coverage. applyWindSway() was previously untested.
    //
    // In three 0.160's WebGLRenderer.getProgram(), material.onBeforeCompile
    // always runs once per (material object, programCacheKey) — that part is
    // per-material bookkeeping, so `userData.shader`/`uTime` populate and
    // advance even with NO customProgramCacheKey at all. That is NOT what
    // customProgramCacheKey protects against, and asserting only those two
    // things (as an earlier draft of this test did) is a guard that passes
    // whether or not the line under test exists — confirmed by temporarily
    // deleting it and watching every one of those assertions keep passing.
    //
    // What customProgramCacheKey actually controls is the GLOBAL compiled
    // GLSL program returned by programCache.acquireProgram(parameters,
    // cacheKey) — that cache IS shared across every material in the
    // renderer. Two applyWindSway materials with DIFFERENT `strength` values
    // produce onBeforeCompile closures with IDENTICAL toString() source (the
    // closed-over strength is never part of the source text), so without an
    // explicit key that embeds it, three's default fallback
    // (`onBeforeCompile.toString()`) collides them onto the SAME compiled
    // program — confirmed empirically below: `sameProgramObject` flips from
    // true to false depending solely on whether customProgramCacheKey is
    // present. Each material's OWN `userData.shader.uniforms` still reports
    // its own correct strength (that part is per-material JS state, per
    // above), but the actual GPU-bound program is whichever of the two
    // compiled first — so one of the two plants would silently render with
    // the other's wind amplitude, or in the general case with an unrelated
    // material's shader entirely if some other scene object happened to hash
    // to the same key.
    const wind = await page.evaluate(async () => {
        const THREE = await import('three');
        const { VegetationField, TIER_SETTINGS, applyWindSway } = await import('/src/systems/vegetation/vegetation-field.js');

        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });

        const root = new THREE.Group();
        const scene = new THREE.Scene();
        scene.add(root);
        const f = new VegetationField(root, { tier: 0 });
        f.addInstance({ speciesId: 'broadleaf', x: 0, y: 0, z: 0, yaw: 0, sx: 1, sy: 1, sz: 1, tint: 0xffffff, variant: 0 });

        const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
        // Framed to hold the WHOLE plant in the frustum, canopy included
        // (broadleaf's foliage bounding sphere centers around y=7, r~2.7). A
        // tighter framing that clips the foliage out of view means three
        // frustum-culls that InstancedMesh and never compiles its material,
        // silently defeating this test the same way the regression it guards
        // against would.
        camera.position.set(0, 5, 20);
        camera.lookAt(0, 3, 0);
        camera.updateMatrixWorld(true);
        f.update({ camera, time: 0 });

        const material = f.foliageMaterial;
        const cacheKeyIsFunction = typeof material.customProgramCacheKey === 'function';
        const cacheKeyNonEmpty = cacheKeyIsFunction && typeof material.customProgramCacheKey() === 'string'
            && material.customProgramCacheKey().length > 0;
        const onBeforeCompileSet = typeof material.onBeforeCompile === 'function';
        const shaderBeforeRender = material.userData.shader;

        renderer.render(scene, camera);
        const shaderAfterRender = material.userData.shader;
        const uTimeAfterRender = shaderAfterRender?.uniforms?.uTime?.value;

        f.update({ camera, time: 5 });
        const uTimeAfterUpdate = shaderAfterRender?.uniforms?.uTime?.value;

        f.dispose();

        // The discriminating check: two applyWindSway materials with
        // DIFFERENT strengths, rendered by the SAME renderer so they compete
        // for the same global program cache. A cube stands in for real
        // foliage geometry — the collision this proves is about
        // WebGLRenderer's cache keying, not about vegetation's own geometry.
        const geo = new THREE.BoxGeometry(1, 1, 1);
        const vertCount = geo.getAttribute('position').count;
        geo.setAttribute('swayWeight', new THREE.Float32BufferAttribute(new Array(vertCount).fill(1), 1));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(vertCount * 3).fill(1), 3));

        const matLow = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
        applyWindSway(matLow, 0.05);
        scene.add(new THREE.Mesh(geo, matLow));

        const matHigh = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
        applyWindSway(matHigh, 0.30);
        const meshHigh = new THREE.Mesh(geo, matHigh);
        meshHigh.position.x = 2;
        scene.add(meshHigh);

        camera.position.set(0, 0, 5);
        camera.lookAt(0, 0, 0);
        camera.updateMatrixWorld(true);
        renderer.render(scene, camera);

        const progLow = [...renderer.properties.get(matLow).programs.values()][0];
        const progHigh = [...renderer.properties.get(matHigh).programs.values()][0];
        const distinctPrograms = progLow !== progHigh;
        const strengthsStillDistinctInJs = matLow.userData.shader.uniforms.uWindStrength.value === 0.05
            && matHigh.userData.shader.uniforms.uWindStrength.value === 0.30;

        renderer.dispose();
        return {
            windEnabledForTier0: TIER_SETTINGS[0].wind === true,
            cacheKeyIsFunction,
            cacheKeyNonEmpty,
            onBeforeCompileSet,
            shaderNullBeforeRender: shaderBeforeRender === null,
            shaderPopulatedAfterRender: Boolean(shaderAfterRender),
            uTimeAfterRender,
            uTimeAdvanced: typeof uTimeAfterUpdate === 'number' && typeof uTimeAfterRender === 'number'
                && uTimeAfterUpdate > uTimeAfterRender,
            distinctPrograms,
            strengthsStillDistinctInJs,
        };
    });

    if (!wind.windEnabledForTier0) failures.push('wind: TIER_SETTINGS[0].wind must be true for this test to mean anything');
    if (!wind.cacheKeyIsFunction) failures.push('wind: foliageMaterial.customProgramCacheKey must be a function');
    if (!wind.cacheKeyNonEmpty) failures.push('wind: foliageMaterial.customProgramCacheKey() must return a non-empty string');
    if (!wind.onBeforeCompileSet) failures.push('wind: foliageMaterial.onBeforeCompile must be set when the tier has wind');
    if (!wind.shaderNullBeforeRender) failures.push('wind: foliageMaterial.userData.shader must start null, before three has compiled a program for it');
    if (!wind.shaderPopulatedAfterRender) failures.push('wind: foliageMaterial.userData.shader was never populated by a real render — the onBeforeCompile hook did not run');
    if (!wind.uTimeAdvanced) failures.push(`wind: uTime did not advance across two update() calls with different times (after render: ${wind.uTimeAfterRender}) — wind would be visually frozen`);
    if (!wind.strengthsStillDistinctInJs) failures.push('wind: two applyWindSway materials with different strengths did not each keep their own uWindStrength value — test setup is broken, not the assertion below');
    if (!wind.distinctPrograms) failures.push('wind: two applyWindSway materials with different strengths (0.05 and 0.30) were compiled to the SAME WebGLProgram — customProgramCacheKey is missing or not embedding the strength, so one of the two silently renders with the wrong wind amplitude (or, in general, with an unrelated material\'s shader)');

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
        const gameplayLodMode = ed.field.lodMode;
        ed.setDebugEnabled(true);
        const debugLodMode = ed.field.lodMode;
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
            lod0DebugDefault: ed.settings.lodMode === 'lod0',
            gameplayUsesAutomaticLod: gameplayLodMode === 'auto',
            debugUsesLod0: debugLodMode === 'lod0',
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
    if (!editor.lod0DebugDefault) failures.push('editor: vegetation debug mode must default to LOD0 only');
    if (!editor.gameplayUsesAutomaticLod) failures.push('editor: LOD0 debug default must not replace automatic gameplay LOD');
    if (!editor.debugUsesLod0) failures.push('editor: enabling vegetation debug mode must apply its LOD0-only default');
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
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

assert.equal(failures.length, 0, `\n- ${failures.join('\n- ')}\n`);
console.log('Vegetation tests passed.');
