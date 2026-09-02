import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createGltfLoader, initTextureTranscoder } from '../src/core/gltf-loader.js';

/**
 * KTX2 textures stay GPU-compressed instead of expanding to RGBA on upload —
 * the character rig alone drops from 213 MB to 27 MB of texture memory. But a
 * GLTFLoader without a KTX2Loader cannot read those files at all, and the
 * codebase had six independent loader instances. They all have to come from
 * one configured factory or a converted asset silently fails to load.
 */

// --- the factory wires up both transcoders ---------------------------------
{
    const loader = createGltfLoader();
    assert.ok(loader.dracoLoader, 'DRACO geometry decoding must stay configured');
    assert.ok(loader.ktx2Loader, 'KTX2 texture transcoding must be configured');
    assert.match(
        loader.ktx2Loader.transcoderPath,
        /basis\/$/,
        'the basis transcoder path must be set or KTX2 textures cannot decode',
    );
}

// --- separate calls share one transcoder ------------------------------------
{
    const a = createGltfLoader();
    const b = createGltfLoader();
    assert.equal(
        a.ktx2Loader,
        b.ktx2Loader,
        'one transcoder worker pool should be shared across loaders',
    );
}

// --- detectSupport is deferred until a renderer exists ----------------------
{
    // Modules build their loader at import time, long before the WebGLRenderer
    // is constructed, so support detection has to be a separate later step.
    let detectedWith = null;
    const fakeRenderer = { __fake: true };
    const loader = createGltfLoader();
    const original = loader.ktx2Loader.detectSupport.bind(loader.ktx2Loader);
    loader.ktx2Loader.detectSupport = (renderer) => { detectedWith = renderer; };
    initTextureTranscoder(fakeRenderer);
    loader.ktx2Loader.detectSupport = original;
    assert.equal(
        detectedWith,
        fakeRenderer,
        'initTextureTranscoder must forward the renderer to detectSupport',
    );
}

// --- no module may construct a bare GLTFLoader ------------------------------
{
    const srcDir = fileURLToPath(new URL('../src', import.meta.url));
    const offenders = [];
    const walk = async (dir) => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) { await walk(full); continue; }
            if (!entry.name.endsWith('.js')) continue;
            if (full.endsWith(path.join('core', 'gltf-loader.js'))) continue;
            const source = await readFile(full, 'utf8');
            if (/new GLTFLoader\(/.test(source)) {
                offenders.push(path.relative(srcDir, full));
            }
        }
    };
    await walk(srcDir);
    assert.deepEqual(
        offenders,
        [],
        'every loader must come from createGltfLoader() so KTX2 assets load',
    );
}

console.log(
    'GLTF loader tests passed: shared DRACO + KTX2 factory, deferred support detection, no bare loaders.',
);
