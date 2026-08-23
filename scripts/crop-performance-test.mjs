import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
    allocateCropPopulation,
    resolveCropLodSettings,
    resolveCropPopulationBudget,
} from '../src/systems/crops/crop-performance-policy.js';

assert.equal(resolveCropPopulationBudget(0.25), 10_000);
assert.equal(resolveCropPopulationBudget(0.5), 12_667);
assert.equal(resolveCropPopulationBudget(0.75), 15_333);
assert.equal(resolveCropPopulationBudget(1), 18_000);
assert.equal(resolveCropPopulationBudget(-10), 10_000);
assert.equal(resolveCropPopulationBudget(10), 18_000);

for (const total of [10_000, 12_667, 15_333, 18_000]) {
    const allocation = allocateCropPopulation(total);
    assert.equal(
        allocation.rice + allocation.wheat + allocation.sugarcane,
        total,
    );
    assert.equal(allocation.total, total);
    assert.ok(allocation.rice > allocation.wheat);
    assert.ok(allocation.wheat > allocation.sugarcane);
}

for (const profile of ['compatibility', 'low', 'medium', 'high']) {
    const lod = resolveCropLodSettings(profile);
    assert.ok(lod.near < lod.mid);
    assert.ok(lod.mid < lod.far);
    assert.ok(lod.far < lod.cull);
}
assert.deepEqual(
    resolveCropLodSettings('unknown'),
    resolveCropLodSettings('medium'),
);

const fieldSource = await readFile(
    new URL('../src/systems/crops/chunked-crop-field.js', import.meta.url),
    'utf8',
);
assert.match(fieldSource, /new THREE\.InstancedMesh/);
assert.match(fieldSource, /mesh\.frustumCulled = true/);
assert.match(fieldSource, /mesh\.castShadow = false/);
assert.match(fieldSource, /mesh\.receiveShadow = false/);
assert.match(fieldSource, /new THREE\.MeshLambertMaterial/);
assert.match(fieldSource, /new THREE\.MeshBasicMaterial/);
assert.match(fieldSource, /chunkSize/);
assert.match(fieldSource, /distance <= farLimit/);

const mainSource = await readFile(
    new URL('../src/main.js', import.meta.url),
    'utf8',
);
assert.match(mainSource, /resolveCropPopulationBudget\(profile\?\.vegetationScale\)/);
assert.match(mainSource, /updateOriginalCropLods\(renderCamera, delta\)/);
assert.match(mainSource, /window\.getCropPerformanceState/);

console.log('Crop performance tests passed: population, LOD, culling, and material policies verified.');
