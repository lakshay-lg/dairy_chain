/**
 * Convert glTF textures to KTX2 / Basis so they stay compressed in GPU memory.
 *
 * PNG and WebP textures are cheap to download but are expanded to full RGBA when
 * uploaded: one 2048x2048 map costs ~22 MB of GPU memory no matter how small the
 * file was. `little_kid_assistant.glb` is 2.2 MB on disk and 213 MB on the GPU.
 * KTX2 textures stay compressed on the GPU, trading a somewhat larger file for
 * roughly an 8x cut in texture memory.
 *
 * Requirements (not installed by this repo):
 *   - `gltf-transform` CLI  ->  npm i -g @gltf-transform/cli
 *   - `ktx` from KTX-Software on PATH  ->  https://github.com/KhronosGroup/KTX-Software/releases
 *
 * Usage:
 *   node scripts/compress-textures.mjs --dry-run
 *   node scripts/compress-textures.mjs public/assets/models/characters
 *   node scripts/compress-textures.mjs --backup-dir /tmp/glb-backup
 *
 * Normal/ORM maps use UASTC (higher quality, larger); colour maps use ETC1S.
 */
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const UASTC_SLOTS = '{normalTexture,occlusionTexture,metallicRoughnessTexture}';
const ETC1S_SLOTS = '{baseColorTexture,emissiveTexture}';

/**
 * Draco quantises positions inside each primitive's own bounding box, so the
 * world-space error is (extent x node scale) / 2^bits. The largest mesh in the
 * main map spans ~746 m, which at Draco's default 14 bits is a 4.6 cm error --
 * enough to move the ground under a capsule collider, since the world collider
 * is built from these very triangles. 16 bits brings that to ~1.1 cm and costs
 * only ~3% more bytes.
 */
const QUANTIZE_POSITION = 16;

function parseArgs(argv) {
    const targets = [];
    let dryRun = false;
    let backupDir = null;
    let textures = true;
    let geometry = true;
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--dry-run') dryRun = true;
        else if (arg === '--skip-textures') textures = false;
        else if (arg === '--skip-geometry') geometry = false;
        else if (arg === '--backup-dir') { backupDir = argv[i + 1]; i += 1; }
        else targets.push(arg);
    }
    if (!targets.length) targets.push('public/assets/models');
    return { targets, dryRun, backupDir, textures, geometry };
}

async function requireTool(command, args, hint) {
    try {
        await run(command, args);
    } catch (error) {
        throw new Error(
            `Required tool "${command}" is unavailable (${error.code ?? error.message}).\n  ${hint}`,
        );
    }
}

async function collectModels(targets) {
    const found = [];
    const walk = async (dir) => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) await walk(full);
            else if (/\.(glb|gltf)$/i.test(entry.name)) found.push(full);
        }
    };
    for (const target of targets) {
        const full = path.resolve(projectRoot, target);
        const info = await stat(full);
        if (info.isDirectory()) await walk(full);
        else found.push(full);
    }
    return found.sort();
}

/** Estimated GPU bytes: uncompressed maps expand to RGBA, KTX2 stays ~0.5 B/px. */
let readerPromise = null;

/** A reader that can open Draco-compressed files, not just write them. */
async function getReader() {
    if (!readerPromise) {
        readerPromise = (async () => {
            const { NodeIO } = await import('@gltf-transform/core');
            const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
            const draco3d = (await import('draco3dgltf')).default;
            // Registering KHR_draco_mesh_compression without its decoder makes
            // every read of an already-compressed file throw, so re-running the
            // pipeline would fail on its own output.
            return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
                'draco3d.decoder': await draco3d.createDecoderModule(),
                'draco3d.encoder': await draco3d.createEncoderModule(),
            });
        })();
    }
    return readerPromise;
}

async function textureReport(file) {
    const io = await getReader();
    const doc = await io.read(file);
    let gpuBytes = 0;
    let ktx2 = 0;
    let count = 0;
    const draco = doc.getRoot().listExtensionsUsed()
        .some((e) => e.extensionName === 'KHR_draco_mesh_compression');
    for (const texture of doc.getRoot().listTextures()) {
        const size = texture.getSize();
        if (!size) continue;
        count += 1;
        const compressed = texture.getMimeType() === 'image/ktx2';
        if (compressed) ktx2 += 1;
        gpuBytes += size[0] * size[1] * (compressed ? 0.5 : 4) * 1.333;
    }
    return { gpuBytes, ktx2, count, draco, diskBytes: (await stat(file)).size };
}

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} MB`;

async function convert(file, scratch, { textures, geometry, needsTextures, needsGeometry }) {
    let current = file;
    let step = 0;
    const next = (label) => path.join(scratch, `${step += 1}-${label}.glb`);

    if (textures && needsTextures) {
        // The KTX encoder only reads PNG/JPEG, and these assets ship as WebP.
        const decoded = next('png');
        await run('gltf-transform', ['png', current, decoded, '--formats', '*']);
        const withUastc = next('uastc');
        await run('gltf-transform', ['uastc', decoded, withUastc, '--slots', UASTC_SLOTS]);
        const encoded = next('etc1s');
        await run('gltf-transform', ['etc1s', withUastc, encoded, '--slots', ETC1S_SLOTS]);
        current = encoded;
    }
    if (geometry && needsGeometry) {
        const compressed = next('draco');
        await run('gltf-transform', [
            'draco', current, compressed,
            '--quantize-position', String(QUANTIZE_POSITION),
        ]);
        current = compressed;
    }
    return current === file ? null : current;
}

const { targets, dryRun, backupDir, textures, geometry } = parseArgs(process.argv.slice(2));

await requireTool('gltf-transform', ['--version'], 'npm i -g @gltf-transform/cli');
// Only the texture stage shells out to the KTX encoder.
if (textures) {
    await requireTool('ktx', ['--version'],
        'Install KTX-Software and put `ktx` on PATH: https://github.com/KhronosGroup/KTX-Software/releases');
}

const models = await collectModels(targets);
console.log(`Scanning ${models.length} model(s)\n`);

let beforeGpu = 0;
let afterGpu = 0;
let beforeDisk = 0;
let afterDisk = 0;
let converted = 0;
let skipped = 0;

for (const file of models) {
    const relative = path.relative(projectRoot, file);
    const before = await textureReport(file);
    beforeGpu += before.gpuBytes;
    beforeDisk += before.diskBytes;

    const needsTextures = before.count > 0 && before.ktx2 !== before.count;
    const needsGeometry = !before.draco;
    const todo = [
        textures && needsTextures ? 'textures' : null,
        geometry && needsGeometry ? 'geometry' : null,
    ].filter(Boolean);

    if (!todo.length) {
        skipped += 1;
        afterGpu += before.gpuBytes;
        afterDisk += before.diskBytes;
        console.log(`  skip  ${relative} (already compressed)`);
        continue;
    }
    if (dryRun) {
        skipped += 1;
        afterGpu += before.gpuBytes;
        afterDisk += before.diskBytes;
        console.log(`  would compress ${todo.join(' + ')}  ${relative}  ${mb(before.diskBytes)}`);
        continue;
    }

    const scratch = await mkdtemp(path.join(os.tmpdir(), 'ktx2-'));
    try {
        if (backupDir) {
            const backup = path.join(backupDir, relative);
            await mkdir(path.dirname(backup), { recursive: true });
            await copyFile(file, backup);
        }
        const encoded = await convert(file, scratch,
            { textures, geometry, needsTextures, needsGeometry });
        if (encoded) await copyFile(encoded, file);
        const after = await textureReport(file);
        afterGpu += after.gpuBytes;
        afterDisk += after.diskBytes;
        converted += 1;
        console.log(
            `  ok    ${relative}  [${todo.join(' + ')}]\n` +
            `          GPU  ${mb(before.gpuBytes)} -> ${mb(after.gpuBytes)}` +
            `   disk ${mb(before.diskBytes)} -> ${mb(after.diskBytes)}`,
        );
    } catch (error) {
        afterGpu += before.gpuBytes;
        afterDisk += before.diskBytes;
        console.error(`  FAIL  ${relative}: ${String(error.stderr || error.message).slice(0, 200)}`);
    } finally {
        await rm(scratch, { recursive: true, force: true });
    }
}

console.log(
    `\nConverted ${converted}, skipped ${skipped}.\n` +
    `GPU textures : ${mb(beforeGpu)} -> ${mb(afterGpu)}\n` +
    `On disk      : ${mb(beforeDisk)} -> ${mb(afterDisk)}`,
);
