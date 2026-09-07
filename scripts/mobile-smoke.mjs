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

    await page.goto(`${baseUrl}/index.html?debug=1`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('canvas', { timeout: 60_000 });
    await page.waitForFunction(
        () => window.__gameShell?.startEnabled === true && window.__gameShell?.loading === false,
        { timeout: 120_000 },
    );

    // Direct spawning must release movement without a title or tutorial gate.
    const titleState = await page.evaluate(() => {
        const shell = document.querySelector('.game-shell');
        const primary = document.querySelector('[data-shell-pause-trigger]');
        const box = primary?.getBoundingClientRect();
        return {
            bootRemoved: !document.getElementById('game-boot-splash'),
            screen: window.__gameShell?.getUiState().screen,
            suspended: window.__farmTouch?.suspended,
            noHorizontalOverflow: shell ? shell.scrollWidth <= window.innerWidth : false,
            primaryTargetHeight: box?.height ?? 0,
        };
    });
    assert(titleState.bootRemoved, 'static boot splash should hand off to gameplay');
    assert(titleState.screen === null, `expected direct gameplay, got ${titleState.screen}`);
    assert(titleState.suspended === false, 'touch movement must be available after direct spawning');
    assert(titleState.noHorizontalOverflow, 'game shell must not overflow the Android viewport');
    assert(titleState.primaryTargetHeight >= 48, `primary touch target is too small: ${titleState.primaryTargetHeight}px`);

    await page.click('[data-shell-pause-trigger]');
    await page.click('[data-shell-pause-tutorial]');
    await page.waitForFunction(() => window.__gameShell?.getUiState().screen === 'tutorial');
    await page.click('[data-shell-tutorial-skip]');
    await page.click('.game-shell__menu [data-shell-resume]');
    await page.waitForFunction(() => window.__gameShell?.getUiState().started === true);

    // The compact Android top bar must keep rewards, pause, wardrobe, and the
    // objective in separate lanes. Legacy per-facility workflow cards are
    // superseded by the single journey objective and stay hidden.
    const hudLayout = await page.evaluate(() => {
        const rectFor = (selector) => {
            const rect = document.querySelector(selector)?.getBoundingClientRect();
            return rect ? {
                left: rect.left,
                top: rect.top,
                right: rect.right,
                bottom: rect.bottom,
            } : null;
        };
        const overlaps = (a, b) => Boolean(
            a && b &&
            a.left < b.right && a.right > b.left &&
            a.top < b.bottom && a.bottom > b.top
        );
        const rects = {
            reward: rectFor('.reward-ui__hud'),
            objective: rectFor('[data-shell-objective]'),
            pause: rectFor('[data-shell-pause-trigger]'),
            wardrobe: rectFor('#avatar-customizer-toggle'),
        };
        const legacyProbe = document.createElement('div');
        legacyProbe.id = 'dc-workflow-hud';
        document.body.append(legacyProbe);
        const legacyDisplay = getComputedStyle(legacyProbe).display;
        legacyProbe.remove();
        return {
            rects,
            legacyDisplay,
            horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
            collisions: [
                overlaps(rects.reward, rects.pause),
                overlaps(rects.reward, rects.wardrobe),
                overlaps(rects.pause, rects.wardrobe),
                overlaps(rects.reward, rects.objective),
                overlaps(rects.pause, rects.objective),
                overlaps(rects.wardrobe, rects.objective),
            ],
        };
    });
    assert(Object.values(hudLayout.rects).every(Boolean), 'all four player HUD controls must be present');
    assert(hudLayout.collisions.every((collision) => !collision), 'Android top-bar controls must not overlap');
    assert(hudLayout.legacyDisplay === 'none', 'legacy facility workflow HUD must stay hidden under the game shell');
    assert(!hudLayout.horizontalOverflow, 'in-game HUD must not create horizontal overflow');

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
    const overlayOk = await page.evaluate(() => {
        const rectFor = (id) => {
            const rect = document.getElementById(id)?.getBoundingClientRect();
            return rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null;
        };
        const overlaps = (a, b) => Boolean(
            a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
        );
        window.__gameShell?.setAutopilot({ available: true, active: false, distance: 80 });
        const joystick = rectFor('mobile-joystick');
        const run = rectFor('mobile-run');
        const jump = rectFor('mobile-jump');
        const autopilotRect = document.querySelector('[data-shell-autopilot]')?.getBoundingClientRect();
        const autopilot = autopilotRect
            ? { left: autopilotRect.left, top: autopilotRect.top, right: autopilotRect.right, bottom: autopilotRect.bottom }
            : null;
        return {
            hasController: !!window.__farmTouch,
            hasMoveZone: !!document.getElementById('mobile-move-zone'),
            joystickVisible: getComputedStyle(document.getElementById('mobile-joystick')).display !== 'none',
            runAboveJoystick: run?.bottom <= joystick?.top,
            autopilotInLowerHalf: autopilot?.top > window.innerHeight / 2,
            autopilotClear: !overlaps(autopilot, joystick) && !overlaps(autopilot, run) && !overlaps(autopilot, jump),
            joystick,
        };
    });
    assert(overlayOk.hasController, 'window.__farmTouch missing');
    assert(overlayOk.hasMoveZone, 'move zone not in DOM');
    assert(overlayOk.joystickVisible, 'fixed joystick should remain visible during gameplay');
    assert(overlayOk.runAboveJoystick, 'RUN should sit above the fixed joystick');
    assert(overlayOk.autopilotInLowerHalf, 'Autopilot should sit in the lower half of the Android viewport');
    assert(overlayOk.autopilotClear, 'Autopilot must not overlap RUN, JUMP, or the fixed joystick');

    // Drag the fixed joystick upward (forward).
    const joystickCenter = await page.evaluate(() => {
        const box = document.getElementById('mobile-joystick').getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    await page.touchscreen.touchStart(joystickCenter.x, joystickCenter.y);
    await page.touchscreen.touchMove(joystickCenter.x, joystickCenter.y - 54);
    const stick = await page.evaluate(() => ({ ...window.__farmTouch.input }));
    await page.touchscreen.touchEnd();
    assert(stick.moveY > 0.3, `joystick forward moveY should be >0.3, got ${stick.moveY}`);
    assert(stick.magnitude > 0.3, `joystick magnitude should be >0.3, got ${stick.magnitude}`);

    const afterRelease = await page.evaluate(() => {
        const box = document.getElementById('mobile-joystick').getBoundingClientRect();
        return {
            input: { ...window.__farmTouch.input },
            joystick: { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
        };
    });
    assert(afterRelease.input.magnitude === 0, `joystick should reset on release, got ${afterRelease.input.magnitude}`);
    assert(
        JSON.stringify(afterRelease.joystick) === JSON.stringify(overlayOk.joystick),
        'fixed joystick should not move when the touch is released',
    );

    // Pause is reachable with one large Android-safe target and freezes touch.
    await page.click('[data-shell-pause-trigger]');
    const paused = await page.evaluate(() => ({
        state: window.__gameShell?.getUiState(),
        suspended: window.__farmTouch?.suspended,
        pausePanelFits: document.querySelector('[data-shell-screen="pause"] .game-shell__panel')
            ?.getBoundingClientRect().bottom <= window.innerHeight,
    }));
    assert(paused.state?.screen === 'pause', `expected pause screen, got ${paused.state?.screen}`);
    assert(paused.suspended === true, 'touch movement must suspend while paused');
    assert(paused.pausePanelFits, 'pause panel must fit inside the Android viewport');
    await page.click('.game-shell__menu [data-shell-resume]');
    await page.waitForFunction(() => window.__gameShell?.getUiState().screen === null);

    // === Task 3 checks: RUN + JUMP buttons ===
    const runBox = await page.evaluate(() => {
        const b = document.getElementById('mobile-run').getBoundingClientRect();
        const x = b.x + b.width / 2;
        const y = b.y + b.height / 2;
        return { x, y, hit: document.elementFromPoint(x, y)?.outerHTML.slice(0, 180) };
    });
    await page.touchscreen.touchStart(runBox.x, runBox.y);
    await page.touchscreen.touchEnd();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const runLocked = await page.evaluate(() => ({
        run: window.__farmTouch.input.run,
        locked: window.__farmTouch.runLocked,
        pressed: document.getElementById('mobile-run').getAttribute('aria-pressed'),
        active: document.getElementById('mobile-run').classList.contains('active'),
    }));
    assert(Object.values(runLocked).every((value) => value === true || value === 'true'),
        `first RUN tap should lock running on: ${JSON.stringify(runLocked)}; ${JSON.stringify(runBox)}`);
    const suspendedRun = await page.evaluate(() => {
        window.__farmTouch.setSuspended(true);
        const paused = { run: window.__farmTouch.input.run, locked: window.__farmTouch.runLocked };
        window.__farmTouch.setSuspended(false);
        return { paused, resumed: window.__farmTouch.input.run };
    });
    assert(suspendedRun.paused.run === false && suspendedRun.paused.locked === true && suspendedRun.resumed === true,
        `run lock should pause safely and resume: ${JSON.stringify(suspendedRun)}`);
    await page.touchscreen.touchStart(runBox.x, runBox.y);
    await page.touchscreen.touchEnd();
    await page.evaluate(() => new Promise(requestAnimationFrame));
    const runUnlocked = await page.evaluate(() => ({
        run: window.__farmTouch.input.run,
        locked: window.__farmTouch.runLocked,
        pressed: document.getElementById('mobile-run').getAttribute('aria-pressed'),
        active: document.getElementById('mobile-run').classList.contains('active'),
    }));
    assert(Object.values(runUnlocked).every((value) => value === false || value === 'false'),
        `second RUN tap should unlock running: ${JSON.stringify(runUnlocked)}`);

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

    // Mobile UI parity: labels and complete narration survive portrait and landscape.
    await page.evaluate(async () => {
        const { GPPWorkflowHUD } = await import('/src/systems/gameplay/gpp-workflow.js');
        window.__mobileHudProbe = new GPPWorkflowHUD();
        window.__mobileHudProbe.show('Cream separation and cold storage', 'Six cream crates are ready for transfer to cold storage.');
        window.__mobileHudProbe.caption.textContent = 'Complete narration remains readable on mobile. '.repeat(20);
    });
    for (const [width, height] of [[320, 640], [390, 844], [640, 360], [844, 390]]) {
        await page.setViewport({ width, height, deviceScaleFactor: 1, isMobile: true, hasTouch: true, isLandscape: width > height });
        await page.evaluate(() => new Promise(requestAnimationFrame));
        const parity = await page.evaluate(() => {
            const selectors = ['.reward-ui__hud', '#map-switcher-toggle', '[data-shell-pause-trigger]'];
            const boxes = selectors.map((s) => document.querySelector(s).getBoundingClientRect());
            const overlap = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
            return {
                labeledRewards: getComputedStyle(document.querySelector('.reward-ui__hud-copy')).display !== 'none'
                    && document.querySelector('.reward-ui__hud-label').textContent === 'Rewards',
                labeledMap: parseFloat(getComputedStyle(document.querySelector('#map-switcher-toggle')).fontSize) >= 10,
                controlsFit: boxes.every((b) => b.left >= 0 && b.right <= innerWidth && b.height >= 44),
                noOverlap: boxes.every((a, i) => boxes.every((b, j) => i === j || !overlap(a, b))),
                details: getComputedStyle(document.querySelector('.gpp-workflow-hud__detail')).display !== 'none',
                completeCaption: getComputedStyle(document.querySelector('.gpp-workflow-hud__caption-copy')).webkitLineClamp === 'none',
                scrollable: getComputedStyle(window.__mobileHudProbe.element).overflowY === 'auto',
                voiceTarget: document.querySelector('[data-gpp-audio]').getBoundingClientRect().height >= 44,
            };
        });
        assert(Object.values(parity).every(Boolean), `mobile parity ${width}x${height}: ${JSON.stringify(parity)}`);
    }
    await page.evaluate(() => window.__mobileHudProbe.dispose());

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
