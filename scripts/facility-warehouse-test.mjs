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
try {
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { createFacilityWarehouse } = await import('/src/systems/environment/facility-warehouse.js');
        const configs = [
            { id: 'MCC', label: 'MCC MILK WAREHOUSE', position: [23.5, 0, 0], size: [13, 6.4, 13], accent: 0x1b9d8b },
            { id: 'MPP', label: 'MPP PACKAGING WAREHOUSE', position: [50, 0, 0], size: [20, 8, 20], accent: 0x247a9f },
        ];
        return configs.map((config) => {
            const warehouse = createFacilityWarehouse(config, 4);
            const colliders = [];
            const visuals = [];
            warehouse.traverse((object) => {
                if (!object.isMesh) return;
                if (object.userData.assetRole === 'collision') colliders.push(object);
                else visuals.push(object);
            });
            const sign = warehouse.getObjectByName(`${config.id}_WAREHOUSE_SIGN`);
            return {
                name: warehouse.name,
                position: warehouse.position.toArray(),
                debug: warehouse.userData.warehouseDebug,
                colliderCount: colliders.length,
                colliderIgnored: colliders.some((object) => object.userData.ignoreCollision),
                visualCount: visuals.length,
                visualsIgnored: visuals.every((object) => object.userData.ignoreCollision),
                signTexture: Boolean(sign?.material?.map),
            };
        });
    });

    assert.equal(result.length, 2);
    assert.deepEqual(result.map((item) => item.position), [[23.5, 0, 0], [50, 0, 0]]);
    assert(result.every((item) => item.name.endsWith('_WAREHOUSE_RUNTIME')));
    assert(result.every((item) => item.colliderCount === 1 && !item.colliderIgnored));
    assert(result.every((item) => item.visualCount >= 25 && item.visualsIgnored));
    assert(result.every((item) => item.signTexture));
    assert(result.every((item) => item.debug.colliderCount === 1));
    console.log('Facility warehouse test passed: MCC/MPP placement, signs, batched collision, and visual hierarchy verified.');
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

