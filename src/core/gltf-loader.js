import { WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';

/**
 * One place that knows how to read this project's glTF assets.
 *
 * Textures shipped as PNG/WebP are cheap to download but expand to full RGBA in
 * GPU memory — a single 2048² map costs ~22 MB there regardless of how small the
 * file was. KTX2/Basis textures stay compressed on the GPU, so they need a
 * KTX2Loader attached to every GLTFLoader that might touch a converted asset.
 * Modules used to build their own loaders, which meant a converted file would
 * simply fail to load in whichever module had been missed.
 */

const THREE_LIBS = 'https://unpkg.com/three@0.160.0/examples/jsm/libs/';

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath(`${THREE_LIBS}draco/gltf/`);

// Shared so the transcoder's worker pool is created once, not per loader.
const ktx2Loader = new KTX2Loader();
ktx2Loader.setTranscoderPath(`${THREE_LIBS}basis/`);

/**
 * Tell the transcoder which compressed formats this GPU accepts.
 *
 * Loaders are built at module import time, long before the WebGLRenderer
 * exists, so this has to run separately — call it once the renderer is created
 * and before any model loads.
 */
export function initTextureTranscoder(renderer) {
    if (!renderer) return false;
    ktx2Loader.detectSupport(renderer);
    detected = true;
    return true;
}

let detected = false;

/**
 * Fall back to a throwaway renderer when nothing called
 * `initTextureTranscoder`. Headless harnesses exercise the gameplay directors
 * without ever building a renderer, and a KTX2 asset is unreadable until the
 * transcoder knows which formats the GPU accepts — without this they would fail
 * on the texture rather than on the behaviour under test.
 */
function ensureTranscoderSupport() {
    if (detected || typeof document === 'undefined') return detected;
    try {
        const probe = new WebGLRenderer();
        ktx2Loader.detectSupport(probe);
        probe.dispose();
        detected = true;
    } catch (error) {
        console.warn('[gltf-loader] KTX2 support detection unavailable:', error?.message);
    }
    return detected;
}

/** A GLTFLoader that can read this project's DRACO geometry and KTX2 textures. */
export function createGltfLoader() {
    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);
    loader.setKTX2Loader(ktx2Loader);

    // Detection is deferred to first use: modules build their loaders at import
    // time, before main.js has constructed the real renderer.
    for (const method of ['load', 'loadAsync', 'parse', 'parseAsync']) {
        const original = loader[method].bind(loader);
        loader[method] = (...args) => {
            ensureTranscoderSupport();
            return original(...args);
        };
    }
    return loader;
}

export { dracoLoader, ktx2Loader };
