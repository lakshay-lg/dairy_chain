import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ASSETS } from '../src/config/assets.js';

async function nodeNames(path) {
    const bytes = await readFile(new URL(`../${path}`, import.meta.url));
    const jsonLength = bytes.readUInt32LE(12);
    const gltf = JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
    return new Set((gltf.nodes ?? []).map((node) => node.name).filter(Boolean));
}

const hasColliderPrefix = (name) => name.startsWith('COLLIDER_') || name.startsWith('COL_MPP_');
const cleanVisualAssets = [
    'public/assets/models/facilities/cold_storage_exterior_lod0.glb',
    'public/assets/models/facilities/mcc_exterior_industrial_lod0.glb',
    'public/assets/models/facilities/mpp_exterior_lod0.glb',
    'public/assets/models/facilities/cold_storage_dc_interior.glb',
    'public/assets/models/facilities/mcc_interior.glb',
    'public/assets/models/facilities/mpp_interior.glb',
];

for (const path of cleanVisualAssets) {
    const colliders = [...await nodeNames(path)].filter(hasColliderPrefix);
    assert.deepEqual(colliders, [], `${path} must not embed collider nodes`);
}

const mccContract = ASSETS.models.facilities.mccInterior.contract;
assert(
    mccContract.disabledColliderNames.includes('COLLIDER_MCC_BATCH_TEMPERATURE'),
    'the orphaned MCC temperature proxy must remain disabled',
);
for (const name of [
    'COLLIDER_MCC_CEILING_FRONT',
    'COLLIDER_MCC_CEILING_REAR',
    'COLLIDER_MCC_COMPLETE_ROOF',
    'COLLIDER_MCC_UPPER_FLOOR',
]) {
    assert(
        !mccContract.disabledColliderNames.includes(name),
        `${name} must remain active with the restored MCC roof`,
    );
}
assert.deepEqual(
    mccContract.visualColliderNames,
    ['MCC_LOD0_TEMPERATURE_STATIC'],
    'MCC collision must follow the moved temperature station',
);

const gppNames = await nodeNames('public/assets/models/facilities/gpp_interior.glb');
const gppContract = ASSETS.models.facilities.gppInterior.contract;
const gppAuthoredColliders = [...gppNames].filter(hasColliderPrefix);
assert.equal(gppAuthoredColliders.length, 48, 'GPP source collider inventory changed; re-audit the allowlist');
assert.deepEqual(gppContract.colliderAllowlist, ['COLLIDER_GPP_FLOOR']);
for (const name of gppContract.colliderAllowlist) {
    assert(gppNames.has(name), `GPP allowlisted collider is missing: ${name}`);
}
for (const name of gppContract.visualColliderNames) {
    assert(gppNames.has(name), `GPP visual collider batch is missing: ${name}`);
}

const loaderSource = await readFile(
    new URL('../src/systems/environment/facility-interior.js', import.meta.url),
    'utf8',
);
assert.match(loaderSource, /colliderAllowlist/);
assert.match(loaderSource, /collider\.removeFromParent\(\)/);
assert.match(loaderSource, /this\.prunedColliders\.push/);

console.log(
    `Facility collider contracts passed: ${cleanVisualAssets.length} clean visuals, ` +
    `${gppAuthoredColliders.length - gppContract.colliderAllowlist.length} orphaned GPP proxies pruned.`,
);
