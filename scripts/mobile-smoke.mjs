// scripts/mobile-smoke.mjs
// Launches the scene under Android-like touch emulation and asserts the mobile
// input layer wired up correctly. Extended by later tasks.
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const failures = [];
const assert = (cond, msg) => { if (!cond) failures.push(msg); };

let browser;
try {
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'],
    });
    const page = await browser.newPage();
    await page.emulate({
        userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',
        viewport: { width: 412, height: 915, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: false },
    });

    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(`page error: ${e.message}`));
    page.on('console', (m) => {
        if (m.type() !== 'error') return;
        const text = m.text();
        // Ignore benign resource 404s (favicon; optional saved scene-edits probes)
        // so this asserts on real JS runtime errors only.
        if (/Failed to load resource/i.test(text)) return;
        consoleErrors.push(`console error: ${text}`);
    });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('canvas', { timeout: 60_000 });
    await new Promise((r) => setTimeout(r, 8_000));

    // === Task 1 checks: detection + DPR ===
    const t1 = await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        return {
            isTouch: window.__farmIsTouch === true,
            backingRatio: canvas ? Math.round((canvas.width / canvas.clientWidth) * 100) / 100 : null,
            configuredRatio: window.getGraphicsState?.().pixelRatio ?? null,
            viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
        };
    });
    assert(t1.isTouch, `expected touch detection true, got ${t1.isTouch}`);
    assert(
        t1.backingRatio >= 0.5 && t1.backingRatio <= 2,
        `mobile backing ratio must stay in the supported 0.5-2 range, got ${t1.backingRatio}`,
    );
    assert(
        Math.abs(t1.backingRatio - t1.configuredRatio) < 0.01,
        `canvas backing ratio ${t1.backingRatio} must match the active graphics preset ${t1.configuredRatio}`,
    );
    assert(t1.viewportMeta.includes('user-scalable=no'), `viewport meta missing user-scalable=no: "${t1.viewportMeta}"`);

    // === Task 2 checks: overlay + joystick math ===
    const overlayOk = await page.evaluate(() => ({
        hasController: !!window.__farmTouch,
        hasMoveZone: !!document.getElementById('mobile-move-zone'),
        joystickHidden: getComputedStyle(document.getElementById('mobile-joystick')).display === 'none',
    }));
    assert(overlayOk.hasController, 'window.__farmTouch missing');
    assert(overlayOk.hasMoveZone, 'move zone not in DOM');
    assert(overlayOk.joystickHidden, 'joystick should start hidden');

    // Drag the joystick upward (forward) inside the left move zone.
    await page.touchscreen.touchStart(80, 600);
    await page.touchscreen.touchMove(80, 520);
    const stick = await page.evaluate(() => ({ ...window.__farmTouch.input }));
    await page.touchscreen.touchEnd();
    assert(stick.moveY > 0.3, `joystick forward moveY should be >0.3, got ${stick.moveY}`);
    assert(stick.magnitude > 0.3, `joystick magnitude should be >0.3, got ${stick.magnitude}`);

    const afterRelease = await page.evaluate(() => ({ ...window.__farmTouch.input }));
    assert(afterRelease.magnitude === 0, `joystick should reset on release, got ${afterRelease.magnitude}`);

    // === Task 3 checks: RUN + JUMP buttons ===
    const runBox = await page.evaluate(() => {
        const b = document.getElementById('mobile-run').getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });
    await page.touchscreen.touchStart(runBox.x, runBox.y);
    const runState = await page.evaluate(() => window.__farmTouch.input.run);
    await page.touchscreen.touchEnd();
    const runReleased = await page.evaluate(() => window.__farmTouch.input.run);
    assert(runState === true, 'RUN should be true while held');
    assert(runReleased === false, 'RUN should release');

    // JUMP: one-shot. The running game loop also drains consumeJump() every
    // frame, so spy on the queue instead of racing the loop for the value.
    await page.evaluate(() => {
        window.__jumpObserved = false;
        const c = window.__farmTouch;
        const orig = c.consumeJump.bind(c);
        c.consumeJump = () => { const v = orig(); if (v) window.__jumpObserved = true; return v; };
    });
    const jumpBox = await page.evaluate(() => {
        const b = document.getElementById('mobile-jump').getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });
    await page.touchscreen.touchStart(jumpBox.x, jumpBox.y);
    await page.touchscreen.touchEnd();
    await new Promise((r) => setTimeout(r, 250)); // allow a frame to consume the one-shot
    const jump = await page.evaluate(() => ({
        observed: window.__jumpObserved === true,
        cleared: window.__farmTouch.consumeJump() === false, // nothing left queued
    }));
    assert(jump.observed === true, 'JUMP tap should queue a one-shot consumed as true');
    assert(jump.cleared === true, 'JUMP one-shot should not persist after consume');

    // === Task 4 checks: debug button + transform cluster UI state ===
    const debugUi = await page.evaluate(() => {
        const t = window.__farmTouch;
        const cluster = document.getElementById('mobile-transform');
        const before = getComputedStyle(cluster).display;
        t.setDebugActive(true);
        t.setItemMode(true);
        const moveHidden = getComputedStyle(document.getElementById('mobile-move-zone')).display === 'none';
        const clusterShown = getComputedStyle(cluster).display !== 'none';
        t.setItemMode(false);
        t.setDebugActive(false);
        const moveBack = getComputedStyle(document.getElementById('mobile-move-zone')).display !== 'none';
        return {
            hasDebugBtn: !!document.getElementById('mobile-debug'),
            hasModes: ['translate', 'rotate', 'scale'].every((m) => !!document.querySelector(`#mobile-transform [data-mode="${m}"]`)),
            hasPrint: !!document.getElementById('mobile-print'),
            before, moveHidden, clusterShown, moveBack,
        };
    });
    assert(debugUi.hasDebugBtn, 'debug button missing');
    assert(debugUi.hasModes, 'T/R/S mode buttons missing');
    assert(debugUi.hasPrint, 'print button missing');
    assert(debugUi.before === 'none', 'transform cluster should start hidden');
    assert(debugUi.moveHidden, 'move zone should hide while item-transform mode owns touch input');
    assert(debugUi.clusterShown, 'transform cluster should show in item mode');
    assert(debugUi.moveBack, 'move zone should return after leaving debug');

    assert(consoleErrors.length === 0, `runtime errors: ${consoleErrors.join(' | ')}`);

    if (failures.length) {
        console.error('MOBILE SMOKE FAILURES:\n' + failures.map((f) => `- ${f}`).join('\n'));
        process.exitCode = 1;
    } else {
        console.log('Mobile smoke passed.');
    }
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}
