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
        const openStates = [];
        const switcher = new MapSwitcher({
            activeScene: '/main.glb',
            options: [
                { id: '/main.glb', label: 'Main Map', kicker: 'Farm-to-home', description: 'Main world' },
                { id: '/gcc.glb', label: 'GCC Main', kicker: 'Ghee route', description: 'GCC world' },
            ],
            onSelect: (sceneId) => { selections.push(sceneId); },
            onOpenChange: (open) => openStates.push(open),
        });
        const toggle = document.getElementById('map-switcher-toggle');
        const toggleBounds = toggle.getBoundingClientRect();
        toggle.click();
        const openState = switcher.getDebugState();
        const labels = [...document.querySelectorAll('.map-switcher__option strong')]
            .map((element) => element.textContent);
        const activeBefore = document.querySelector('.map-switcher__option[aria-pressed="true"] strong')?.textContent;
        await switcher.select('/gcc.glb');
        const selectedState = switcher.getDebugState();
        switcher.setOpen(true);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        const escapedClosed = !switcher.isOpen;
        switcher.setAvailable(false);
        const hiddenWhenUnavailable = toggle.hidden && toggle.disabled;
        switcher.destroy();
        return {
            toggleText: toggle.textContent,
            toggleBounds: {
                width: toggleBounds.width,
                height: toggleBounds.height,
                top: toggleBounds.top,
                right: innerWidth - toggleBounds.right,
            },
            labels,
            activeBefore,
            openState,
            selectedState,
            selections,
            openStates,
            escapedClosed,
            hiddenWhenUnavailable,
            removed: !document.getElementById('map-switcher-toggle') && !document.querySelector('.map-switcher'),
        };
    });

    assert.equal(result.toggleText, 'MAPS');
    assert.deepEqual(result.labels, ['Main Map', 'GCC Main']);
    assert.equal(result.activeBefore, 'Main Map');
    assert.equal(result.openState.open, true);
    assert.equal(result.openState.options.length, 2);
    assert.deepEqual(result.selections, ['/gcc.glb']);
    assert.equal(result.selectedState.activeScene, '/gcc.glb');
    assert.equal(result.selectedState.open, false);
    assert.equal(result.escapedClosed, true);
    assert.equal(result.hiddenWhenUnavailable, true);
    assert.equal(result.removed, true);
    assert.equal(result.toggleBounds.width, 48);
    assert.equal(result.toggleBounds.height, 48);
    assert(Math.abs(result.toggleBounds.top - 12) < 1);
    assert(Math.abs(result.toggleBounds.right - 12) < 1);

    console.log('Map switcher tests passed:', result);
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}
