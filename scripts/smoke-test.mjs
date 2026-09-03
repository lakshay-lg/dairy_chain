import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});

const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;
let browser;

try {
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 720 });
    const issues = [];

    page.on('pageerror', (error) => issues.push(`page error: ${error.message}`));
    page.on('console', (message) => {
        if (message.type() !== 'error') return;
        const text = message.text();
        // The browser reports optional saved-scene probes and favicon misses as
        // generic resource errors. Actual asset/network failures remain covered
        // by requestfailed below and by the loaders' detailed console errors.
        if (/Failed to load resource/i.test(text)) return;
        issues.push(`console error: ${text}`);
    });
    page.on('requestfailed', (request) => {
        issues.push(`request failed: ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
    });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('canvas', { timeout: 60_000 });
    await new Promise((resolve) => setTimeout(resolve, 8_000));

    const state = await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        return {
            canvasCount: document.querySelectorAll('canvas').length,
            canvasSize: canvas ? [canvas.width, canvas.height] : null,
            title: document.title,
            webgl: Boolean(canvas?.getContext('webgl2') || canvas?.getContext('webgl')),
            mapSwitcherPresent: Boolean(document.getElementById('map-switcher-toggle')),
            mapOptions: [...document.querySelectorAll('.map-switcher__option strong')]
                .map((element) => element.textContent),
            outfitLauncherVisible: Boolean(
                document.getElementById('avatar-customizer-toggle')
                && getComputedStyle(document.getElementById('avatar-customizer-toggle')).display !== 'none'
            ),
        };
    });

    if (!state.mapSwitcherPresent) issues.push('player-facing map switcher is missing');
    if (state.mapOptions.join('|') !== 'Main Map|GCC Main') {
        issues.push(`map switcher options are incorrect: ${state.mapOptions.join(', ')}`);
    }
    if (state.outfitLauncherVisible) issues.push('outfit launcher should not remain player-facing');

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

    console.log(JSON.stringify({ state, veg, issues }, null, 2));
    if (!state.webgl || issues.length > 0) process.exitCode = 1;
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}
