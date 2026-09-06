import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});

let browser;
try {
    const executablePath = [
        process.env.PUPPETEER_EXECUTABLE_PATH,
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/home/lakshay/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',
    ].find((candidate) => candidate && fs.existsSync(candidate));
    browser = await puppeteer.launch({
        headless: true,
        executablePath,
        timeout: 120_000,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await page.goto(`http://127.0.0.1:${server.address().port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const { MapSwitcher } = await import('/src/ui/map-switcher.js');
        const selections = [];
        const switcher = new MapSwitcher({
            activeScene: '/main.glb',
            options: [
                { id: '/main.glb', label: 'Milk Processing' },
                { id: '/gcc.glb', label: 'Ghee Processing' },
            ],
            onSelect: (sceneId) => { selections.push(sceneId); },
        });
        const toggle = document.getElementById('map-switcher-toggle');
        const bounds = toggle.getBoundingClientRect();
        const before = switcher.getDebugState();
        toggle.click();
        await new Promise((resolve) => setTimeout(resolve));
        const afterFirstClick = switcher.getDebugState();
        const firstLabel = toggle.textContent;
        toggle.click();
        await new Promise((resolve) => setTimeout(resolve));
        const afterSecondClick = switcher.getDebugState();
        const secondLabel = toggle.textContent;
        switcher.setAvailable(false);
        const hiddenWhenUnavailable = toggle.hidden && toggle.disabled
            && getComputedStyle(toggle).display === 'none' && toggle.getClientRects().length === 0;
        switcher.destroy();
        return {
            bounds: {
                width: bounds.width,
                height: bounds.height,
                top: bounds.top,
                right: innerWidth - bounds.right,
            },
            before,
            afterFirstClick,
            afterSecondClick,
            firstLabel,
            secondLabel,
            selections,
            hiddenWhenUnavailable,
            dialogCount: document.querySelectorAll('[role="dialog"]').length,
            removed: !document.getElementById('map-switcher-toggle'),
        };
    });

    assert.equal(result.before.activeScene, '/main.glb');
    assert.equal(result.before.targetScene, '/gcc.glb');
    assert.equal(result.afterFirstClick.activeScene, '/gcc.glb');
    assert.equal(result.afterFirstClick.targetScene, '/main.glb');
    assert.equal(result.afterSecondClick.activeScene, '/main.glb');
    assert.equal(result.afterSecondClick.targetScene, '/gcc.glb');
    assert.deepEqual(result.selections, ['/gcc.glb', '/main.glb']);
    assert.equal(result.firstLabel, 'Milk Processing');
    assert.equal(result.secondLabel, 'Ghee Processing');
    assert.equal(result.dialogCount, 0, 'one-tap map switching must not open a dialog');
    assert.equal(result.hiddenWhenUnavailable, true);
    assert.equal(result.removed, true);
    assert.equal(result.bounds.width, 112);
    assert.equal(result.bounds.height, 48);
    assert(Math.abs(result.bounds.top - 12) < 1);
    assert(Math.abs(result.bounds.right - 12) < 1);

    console.log('One-tap map switcher tests passed:', result);
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}
