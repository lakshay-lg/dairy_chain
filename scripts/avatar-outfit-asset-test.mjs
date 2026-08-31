import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const characterRoot = path.join(root, 'public/assets/models/characters');
const maskPath = path.join(root, 'public/assets/textures/characters/planar_full_uniform_body_mask.png');
const authoringPath = path.join(root, 'assets/blender/character-source/Planar_Player_Outfits.blend');

function readGlbJson(filePath) {
    const buffer = fs.readFileSync(filePath);
    assert.equal(buffer.toString('ascii', 0, 4), 'glTF', `${path.basename(filePath)} is not a GLB`);
    assert.equal(buffer.readUInt32LE(4), 2, `${path.basename(filePath)} is not glTF 2.0`);
    const jsonLength = buffer.readUInt32LE(12);
    assert.equal(buffer.toString('ascii', 16, 20), 'JSON', `${path.basename(filePath)} has no JSON chunk`);
    return JSON.parse(buffer.subarray(20, 20 + jsonLength).toString().replace(/\0+$/u, ''));
}

function skinBoneNames(gltf) {
    assert.equal(gltf.skins?.length, 1, 'asset should contain exactly one skin');
    return gltf.skins[0].joints.map((nodeIndex) => gltf.nodes[nodeIndex].name);
}

const bases = {
    male: readGlbJson(path.join(characterRoot, 'planar_male_base_rigged.glb')),
    female: readGlbJson(path.join(characterRoot, 'planar_female_base_rigged.glb')),
};
const contracts = [
    {
        id: 'dairy', variant: 'male', file: 'planar_male_outfit_dairy.glb',
        node: 'OUTFIT_DAIRY_MALE', material: 'DAIRY_UNIFORM', triangles: 2426,
    },
    {
        id: 'factory', variant: 'male', file: 'planar_male_outfit_factory_staff.glb',
        node: 'OUTFIT_FACTORY_STAFF_MALE', material: 'FACTORY_STAFF_UNIFORM', triangles: 2426,
    },
    {
        id: 'delivery', variant: 'male', file: 'planar_male_outfit_delivery.glb',
        node: 'OUTFIT_DELIVERY_MALE', material: 'DELIVERY_UNIFORM', triangles: 2426,
    },
    {
        id: 'factory', variant: 'female', file: 'planar_female_outfit_factory_staff.glb',
        node: 'OUTFIT_FACTORY_STAFF_FEMALE', material: 'FACTORY_STAFF_FEMALE_UNIFORM', triangles: 2398,
    },
    {
        id: 'supervisor', variant: 'female', file: 'planar_female_outfit_supervisor.glb',
        node: 'OUTFIT_SUPERVISOR_FEMALE', material: 'SUPERVISOR_UNIFORM', triangles: 2398,
    },
    {
        id: 'resident', variant: 'female', file: 'planar_female_outfit_resident.glb',
        node: 'OUTFIT_RESIDENT_FEMALE', material: 'RESIDENT_CASUAL', triangles: 2398,
    },
];

for (const contract of contracts) {
    const outfit = readGlbJson(path.join(characterRoot, contract.file));
    assert.deepEqual(
        skinBoneNames(outfit),
        skinBoneNames(bases[contract.variant]),
        `${contract.id} skeleton does not match its ${contract.variant} base`,
    );
    assert.equal(outfit.meshes?.length, 1, `${contract.id} should export one garment mesh`);
    assert.equal(outfit.animations?.length ?? 0, 0, `${contract.id} must not duplicate animations`);
    const primitives = outfit.meshes[0].primitives;
    assert.equal(primitives.length, 1, `${contract.id} should remain one skinned primitive`);
    const primitive = primitives[0];
    for (const attribute of ['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0', 'JOINTS_0', 'WEIGHTS_0']) {
        assert(Object.hasOwn(primitive.attributes, attribute), `${contract.id} is missing ${attribute}`);
    }
    assert.notEqual(primitive.indices, undefined, `${contract.id} should use indexed geometry`);
    const triangles = outfit.accessors[primitive.indices].count / 3;
    assert.equal(triangles, contract.triangles, `${contract.id} triangle count changed`);
    assert(triangles <= 3000, `${contract.id} exceeds its 3,000 triangle budget`);
    assert.deepEqual(outfit.materials.map(({ name }) => name), [contract.material]);
    const garmentNode = outfit.nodes.find((node) => node.mesh === 0);
    assert.equal(garmentNode?.name, contract.node);
    assert.equal(garmentNode?.extras?.outfitId, contract.id);
    assert.equal(garmentNode?.extras?.variant, contract.variant);
    assert.equal(garmentNode?.extras?.bodyMask, path.basename(maskPath));
}

const png = fs.readFileSync(maskPath);
assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', 'body mask is not a PNG');
assert.equal(png.readUInt32BE(16), 256, 'body mask width changed');
assert.equal(png.readUInt32BE(20), 4, 'body mask height changed');
assert(fs.existsSync(authoringPath), 'combined non-destructive outfit authoring file is missing');

console.log('Avatar outfit assets passed: 6 single-mesh garments, exact variant skeletons, shared mask, and no duplicate animations.');
