import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ASSETS } from '../src/config/assets.js';
import { GRAPHICS_PRESETS } from '../src/core/graphics-quality.js';

const root = process.cwd();
const authoredLevels = ['lod0', 'lod2'];
const levelKeys = (record) => Object.keys(record).filter((key) => /^lod\d$/i.test(key)).sort();

for (const id of ['coldStorageExterior', 'mccExteriorIndustrial', 'mppExterior']) {
    assert.deepEqual(levelKeys(ASSETS.models.facilities[id]), authoredLevels, `${id} must expose only LOD0 and LOD2`);
}
for (const id of ['cow', 'hen']) {
    assert.deepEqual(levelKeys(ASSETS.models.animals[id]), authoredLevels, `${id} must expose only LOD0 and LOD2`);
}

function walk(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const fullPath = path.join(directory, entry.name);
        return entry.isDirectory() ? walk(fullPath) : [fullPath];
    });
}

const obsoleteModelPattern = /lod(?:_|-)?1/i;
const obsoleteModels = walk(path.join(root, 'public/assets/models'))
    .filter((file) => file.endsWith('.glb') && obsoleteModelPattern.test(path.basename(file)))
    .map((file) => path.relative(root, file));
assert.deepEqual(obsoleteModels, [], 'no authored middle-detail GLBs may remain');

for (const preset of Object.values(GRAPHICS_PRESETS)) {
    assert([0, 2].includes(preset.animalMinimumLOD), `${preset.id} animal floor must be 0 or 2`);
    assert([0, 2].includes(preset.facilityMinimumLOD), `${preset.id} facility floor must be 0 or 2`);
}
assert.equal(GRAPHICS_PRESETS.medium.facilityMinimumLOD, 0, 'Medium must permit close-range exterior LOD0');

const facilitySource = fs.readFileSync(path.join(root, 'src/systems/environment/facility-lod.js'), 'utf8');
const obsoleteFacilityIdentifiers = [
    'ensureLevel(1)',
    'levels.get(1)',
    ['lod', '1', 'LoadDistance'].join(''),
];
assert(obsoleteFacilityIdentifiers.every((identifier) => !facilitySource.includes(identifier)), 'facility streaming must not load a middle tier');

const mainSource = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
assert(mainSource.includes('ANIMAL_LOD_LEVELS = Object.freeze([0, 2])'), 'animal runtime must use only levels 0 and 2');

const vegetationSource = fs.readFileSync(path.join(root, 'src/systems/vegetation/vegetation-generator.js'), 'utf8');
assert(vegetationSource.includes('VEGETATION_LOD_LEVELS = Object.freeze([0, 2])'), 'vegetation generator must use only levels 0 and 2');

console.log('LOD policy tests passed: runtime and authored assets use only LOD0/LOD2, with close Medium LOD0 enabled.');
