import assert from 'node:assert/strict';
import { createReadStream, readFileSync } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(scriptDirectory, '..');
const optimizedMap = path.join(
    projectRoot,
    'public/assets/models/environments/optimized-main-map.glb',
);
const originalMap = path.join(
    projectRoot,
    'assets/archive/not-in-game/backups/original-main-map-pre-object-batching.glb',
);
const runtimeMapPath = '/public/assets/models/environments/optimized-main-map.glb';

const MIME_TYPES = {
    '.css': 'text/css; charset=utf-8',
    '.exr': 'application/octet-stream',
    '.glb': 'model/gltf-binary',
    '.html': 'text/html; charset=utf-8',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.png': 'image/png',
};

function glbStats(filePath) {
    const buffer = readFileSync(filePath);
    assert.equal(buffer.toString('ascii', 0, 4), 'glTF', `${filePath} is not a GLB`);
    const jsonLength = buffer.readUInt32LE(12);
    const gltf = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
    const instanceNodes = (gltf.nodes ?? []).filter(
        (node) => node.extensions?.EXT_mesh_gpu_instancing,
    );
    const instanceCounts = instanceNodes.map((node) => {
        const attributes = node.extensions.EXT_mesh_gpu_instancing.attributes;
        const accessorIndex = attributes.TRANSLATION ?? attributes.ROTATION ?? attributes.SCALE;
        return gltf.accessors[accessorIndex].count;
    });

    let expandedTriangles = 0;
    for (const node of gltf.nodes ?? []) {
        if (node.mesh == null) continue;
        const mesh = gltf.meshes[node.mesh];
        const instances = node.extensions?.EXT_mesh_gpu_instancing
            ? gltf.accessors[
                node.extensions.EXT_mesh_gpu_instancing.attributes.TRANSLATION
                ?? node.extensions.EXT_mesh_gpu_instancing.attributes.ROTATION
                ?? node.extensions.EXT_mesh_gpu_instancing.attributes.SCALE
            ].count
            : 1;
        const triangles = mesh.primitives.reduce((sum, primitive) => {
            const accessor = primitive.indices == null
                ? gltf.accessors[primitive.attributes.POSITION]
                : gltf.accessors[primitive.indices];
            return sum + accessor.count / 3;
        }, 0);
        expandedTriangles += triangles * instances;
    }

    return {
        bytes: buffer.length,
        nodes: gltf.nodes?.length ?? 0,
        meshDrawNodes: (gltf.nodes ?? []).filter((node) => node.mesh != null).length,
        meshDefinitions: gltf.meshes?.length ?? 0,
        primitives: (gltf.meshes ?? []).reduce(
            (sum, mesh) => sum + mesh.primitives.length,
            0,
        ),
        expandedTriangles,
        instancedDrawNodes: instanceNodes.length,
        instances: instanceCounts.reduce((sum, count) => sum + count, 0),
        largestInstanceBatch: Math.max(0, ...instanceCounts),
    };
}

let selectedMap = optimizedMap;

function createBenchmarkServer() {
    return http.createServer(async (request, response) => {
        try {
            const requestUrl = new URL(request.url ?? '/', 'http://localhost');
            const pathname = decodeURIComponent(requestUrl.pathname);
            const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
            const candidate = pathname === runtimeMapPath
                ? selectedMap
                : path.resolve(projectRoot, relativePath);

            if (
                candidate !== selectedMap
                && candidate !== projectRoot
                && !candidate.startsWith(`${projectRoot}${path.sep}`)
            ) {
                response.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
                response.end('Forbidden');
                return;
            }

            let filePath = candidate;
            const fileStat = await stat(filePath);
            if (fileStat.isDirectory()) filePath = path.join(filePath, 'index.html');
            const finalStat = fileStat.isDirectory() ? await stat(filePath) : fileStat;
            const contentType = MIME_TYPES[path.extname(filePath).toLowerCase()]
                ?? 'application/octet-stream';
            response.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Length': finalStat.size,
                'Content-Type': contentType,
            });
            createReadStream(filePath).pipe(response);
        } catch (error) {
            if (error?.code === 'ENOENT') {
                response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                response.end('Not found');
                return;
            }
            console.error(error);
            response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
            response.end('Server error');
        }
    });
}

function summarize(values) {
    const sorted = [...values].sort((left, right) => left - right);
    const percentile = (fraction) => sorted[Math.min(
        sorted.length - 1,
        Math.max(0, Math.ceil(sorted.length * fraction) - 1),
    )];
    return {
        mean: values.reduce((sum, value) => sum + value, 0) / values.length,
        median: percentile(0.5),
        p95: percentile(0.95),
        min: sorted[0],
        max: sorted.at(-1),
    };
}

async function configurePage(page, cpuRate) {
    await page.emulate({
        userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
        viewport: {
            width: 412,
            height: 915,
            deviceScaleFactor: 2.625,
            isMobile: true,
            hasTouch: true,
            isLandscape: false,
        },
    });
    await page.evaluateOnNewDocument(() => {
        let seed = 0x4d434350;
        Math.random = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        };
        localStorage.setItem('farmGraphicsQuality', 'low');
        localStorage.setItem('dairyGameShellV1', JSON.stringify({
            schemaVersion: 1,
            tutorialSeen: true,
            settings: { graphicsQuality: 'low' },
        }));
    });
    const client = await page.createCDPSession();
    await client.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
    return client;
}

async function waitForMainWorld(page) {
    await page.waitForSelector('canvas', { timeout: 120_000 });
    await page.waitForFunction(
        () => Boolean(
            window.__renderer
            && window.__farmEditorViewport?.camera
            && window.__scene?.getObjectByName('Ground')
            && window.__scene?.getObjectByName('MCC_STATIC_SITE_05_MCC_MAT_WashableYard')
            && window.__scene?.getObjectByName('MPP_STATIC_SITE_05_MPP_MAT_YardConcrete'),
        ),
        { timeout: 120_000 },
    );
    await page.waitForFunction(() => window.__gameShell?.startEnabled === true, {
        timeout: 120_000,
    });
    await page.click('[data-shell-title-primary]');
    await page.waitForFunction(() => window.__gameShell?.getUiState().started === true, {
        timeout: 10_000,
    });
    return page.evaluate(() => performance.now());
}

async function warmBrowser(browser, baseUrl, cpuRate) {
    selectedMap = optimizedMap;
    const page = await browser.newPage();
    await configurePage(page, cpuRate);
    await page.goto(`${baseUrl}/index.html?benchmark=warmup`, {
        waitUntil: 'domcontentloaded',
        timeout: 120_000,
    });
    await waitForMainWorld(page);
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    await page.close();
}

async function measureVariant(browser, baseUrl, variant, runIndex, cpuRate) {
    selectedMap = variant === 'original' ? originalMap : optimizedMap;
    const page = await browser.newPage();
    const client = await configurePage(page, cpuRate);
    const collisionBuilds = [];
    const issues = [];

    page.on('pageerror', (error) => issues.push(`page error: ${error.message}`));
    page.on('requestfailed', (request) => {
        issues.push(`request failed: ${request.url()} (${request.failure()?.errorText ?? 'unknown'})`);
    });
    page.on('console', (message) => {
        const text = message.text();
        const collision = text.match(
            /\[collision\] collider built: (\d+) meshes, (\d+) triangles.*?, (\d+) ms/,
        );
        if (collision) {
            collisionBuilds.push({
                meshes: Number(collision[1]),
                triangles: Number(collision[2]),
                milliseconds: Number(collision[3]),
            });
        }
        if (message.type() === 'error' && !/Failed to load resource/i.test(text)) {
            issues.push(`console error: ${text}`);
        }
    });

    try {
        await page.goto(`${baseUrl}/index.html?benchmark=${variant}-${runIndex}`, {
            waitUntil: 'domcontentloaded',
            timeout: 120_000,
        });
        const readyAt = await waitForMainWorld(page);
        await new Promise((resolve) => setTimeout(resolve, 7_000));
        await page.evaluate(() => {
            window.setGraphicsQuality?.('low');
            document.querySelector('.avatar-customizer__done')?.click();
        });
        await new Promise((resolve) => setTimeout(resolve, 1_000));

        const sceneState = await page.evaluate(() => {
            const resource = performance.getEntriesByType('resource').find(
                (entry) => entry.name.endsWith('/public/assets/models/environments/optimized-main-map.glb'),
            );
            const ground = window.__scene.getObjectByName('Ground');
            let root = ground;
            while (root.parent && root.parent !== window.__scene) root = root.parent;

            let objects = 0;
            let meshes = 0;
            let instancedMeshes = 0;
            let instances = 0;
            const geometries = new Set();
            root.traverse((object) => {
                objects += 1;
                if (!object.isMesh) return;
                meshes += 1;
                if (object.geometry) geometries.add(object.geometry.uuid);
                if (object.isInstancedMesh) {
                    instancedMeshes += 1;
                    instances += object.count;
                }
            });

            return {
                modelResource: resource ? {
                    duration: resource.duration,
                    responseEnd: resource.responseEnd,
                    transferSize: resource.transferSize,
                    decodedBodySize: resource.decodedBodySize,
                } : null,
                root: { objects, meshes, instancedMeshes, instances, geometries: geometries.size },
                rendererMemory: { ...window.__renderer.info.memory },
                graphics: window.getGraphicsState?.(),
                viewport: {
                    width: window.innerWidth,
                    height: window.innerHeight,
                    pixelRatio: window.devicePixelRatio,
                    canvasWidth: window.__renderer.domElement.width,
                    canvasHeight: window.__renderer.domElement.height,
                },
            };
        });

        const frameTiming = await page.evaluate(async (sampleCount) => {
            const intervals = [];
            const calls = [];
            let previous = null;
            await new Promise((resolve) => {
                const sample = (now) => {
                    if (previous != null) {
                        intervals.push(now - previous);
                        calls.push(window.__renderer.info.render.calls);
                    }
                    previous = now;
                    if (intervals.length >= sampleCount) resolve();
                    else requestAnimationFrame(sample);
                };
                requestAnimationFrame(sample);
            });
            return { intervals, calls };
        }, 120);

        const manualRender = await page.evaluate(async () => {
            window.requestAnimationFrame = () => 0;
            await new Promise((resolve) => setTimeout(resolve, 100));
            document.querySelectorAll('body > *:not(canvas):not(script):not(style)').forEach(
                (element) => element.style.setProperty('display', 'none', 'important'),
            );

            const renderer = window.__renderer;
            const scene = window.__scene;
            const camera = window.__farmEditorViewport.camera;
            const gl = renderer.getContext();
            const views = [
                { name: 'mcc', camera: [52, 34, -72], target: [8.6, 2, -119.4] },
                { name: 'mpp', camera: [-72, 38, 74], target: [-129, 3, 19] },
                { name: 'cold', camera: [-205, 36, -82], target: [-253, 2, -138] },
                { name: 'river', camera: [-222, 46, 170], target: [-272, 5, 115] },
            ];
            const result = {};

            for (const view of views) {
                camera.position.set(...view.camera);
                camera.aspect = window.innerWidth / window.innerHeight;
                camera.near = 0.1;
                camera.far = 1_000;
                camera.updateProjectionMatrix();
                camera.lookAt(...view.target);
                camera.updateMatrixWorld(true);
                scene.updateMatrixWorld(true);

                renderer.render(scene, camera);
                renderer.render(scene, camera);
                gl.finish();
                const iterations = 12;
                const started = performance.now();
                for (let index = 0; index < iterations; index += 1) {
                    renderer.render(scene, camera);
                }
                gl.finish();
                const elapsed = performance.now() - started;
                result[view.name] = {
                    millisecondsPerRender: elapsed / iterations,
                    calls: renderer.info.render.calls,
                    triangles: renderer.info.render.triangles,
                };
            }
            return result;
        });

        const pageMetrics = await page.metrics();
        await client.send('HeapProfiler.collectGarbage');
        const cleanMetrics = await page.metrics();
        const intervalStats = summarize(frameTiming.intervals);
        const callStats = summarize(frameTiming.calls);

        return {
            variant,
            runIndex,
            readyAt,
            setupAfterModelResponse: sceneState.modelResource
                ? readyAt - sceneState.modelResource.responseEnd
                : null,
            sceneState,
            collisionBuilds,
            frameTiming: {
                milliseconds: intervalStats,
                approximateFpsFromMean: 1_000 / intervalStats.mean,
                calls: callStats,
                over33ms: frameTiming.intervals.filter((value) => value > 33.34).length,
            },
            manualRender,
            pageMetrics: {
                jsHeapUsed: pageMetrics.JSHeapUsedSize,
                jsHeapUsedAfterGc: cleanMetrics.JSHeapUsedSize,
                nodes: pageMetrics.Nodes,
                layoutObjects: pageMetrics.LayoutObjects,
            },
            issues,
        };
    } finally {
        await page.close();
    }
}

function average(values) {
    return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function aggregateRuns(runs) {
    const renderViews = ['mcc', 'mpp', 'cold', 'river'];
    return {
        readyAt: average(runs.map((run) => run.readyAt)),
        modelTransferDuration: average(
            runs.map((run) => run.sceneState.modelResource.duration),
        ),
        setupAfterModelResponse: average(runs.map((run) => run.setupAfterModelResponse)),
        initialColliderMs: average(runs.map((run) => run.collisionBuilds[0]?.milliseconds ?? NaN)),
        frameMeanMs: average(runs.map((run) => run.frameTiming.milliseconds.mean)),
        frameP95Ms: average(runs.map((run) => run.frameTiming.milliseconds.p95)),
        frameFps: average(runs.map((run) => run.frameTiming.approximateFpsFromMean)),
        frameCalls: average(runs.map((run) => run.frameTiming.calls.mean)),
        jsHeapAfterGc: average(runs.map((run) => run.pageMetrics.jsHeapUsedAfterGc)),
        rendererGeometries: average(
            runs.map((run) => run.sceneState.rendererMemory.geometries),
        ),
        manualRender: Object.fromEntries(renderViews.map((view) => [view, {
            millisecondsPerRender: average(
                runs.map((run) => run.manualRender[view].millisecondsPerRender),
            ),
            calls: average(runs.map((run) => run.manualRender[view].calls)),
            triangles: average(runs.map((run) => run.manualRender[view].triangles)),
        }])),
        issues: runs.flatMap((run) => run.issues),
    };
}

const server = createBenchmarkServer();
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;
const cpuRate = Number(process.env.MAIN_WORLD_BENCH_CPU_RATE ?? 2);
let browser;

try {
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        args: [
            '--enable-webgl',
            '--ignore-gpu-blocklist',
            '--use-angle=swiftshader',
            '--enable-precise-memory-info',
        ],
    });

    await warmBrowser(browser, baseUrl, cpuRate);
    const order = ['original', 'optimized', 'optimized', 'original'];
    const runs = [];
    for (let index = 0; index < order.length; index += 1) {
        runs.push(await measureVariant(browser, baseUrl, order[index], index + 1, cpuRate));
    }

    const originalRuns = runs.filter((run) => run.variant === 'original');
    const optimizedRuns = runs.filter((run) => run.variant === 'optimized');
    const report = {
        environment: {
            device: 'Pixel 7 viewport/touch emulation',
            viewport: '412x915 @ DPR 2.625',
            graphicsPreset: 'low',
            cpuThrottleRate: cpuRate,
            renderer: 'Chromium headless / SwiftShader',
            order,
        },
        glb: {
            original: glbStats(originalMap),
            optimized: glbStats(optimizedMap),
        },
        aggregate: {
            original: aggregateRuns(originalRuns),
            optimized: aggregateRuns(optimizedRuns),
        },
        runs,
    };
    const reportPath = process.env.MAIN_WORLD_BENCH_REPORT
        ?? '/tmp/main-world-performance-report.json';
    await writeFile(reportPath, JSON.stringify(report, null, 2));
    console.log(`Detailed report written to ${reportPath}`);
    console.log('MAIN_WORLD_PERFORMANCE_REPORT=' + JSON.stringify(report));
} finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
}
