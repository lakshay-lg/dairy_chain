import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const baseUrl = `http://127.0.0.1:${server.address().port}`;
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
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
    });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
        if (message.type() !== 'error' || /Failed to load resource/i.test(message.text())) return;
        errors.push(message.text());
    });
    await page.evaluateOnNewDocument(() => {
        localStorage.setItem('dairyGameShellV1', JSON.stringify({
            schemaVersion: 1,
            tutorialSeen: true,
            settings: {},
        }));
    });
    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForFunction(() => window.__gameShell?.started && !window.__gameShell.loading, {
        timeout: 60_000,
    });
    const entered = await page.evaluate(() => window.__enterFacilityInterior('gppInterior'));
    assert.equal(entered, true, 'the live GPP interior should open');
    await page.waitForFunction(() =>
        window.getGPPTestingVideoState?.()?.layout?.screen &&
        window.getGPPInteriorWorkflowState?.()?.ready,
    { timeout: 60_000 });
    const installed = await page.evaluate(() => ({
        screen: window.__scene.getObjectByName('GPP_TESTING_VIDEO_DISPLAY')?.name ?? null,
        marker: window.__scene.getObjectByName('GPP_TESTING_VIDEO_OBSERVATION')?.name ?? null,
        layout: window.getGPPTestingVideoState().layout,
    }));
    assert.equal(installed.screen, 'GPP_TESTING_VIDEO_DISPLAY');
    assert.equal(installed.marker, 'GPP_TESTING_VIDEO_OBSERVATION');
    assert.deepEqual(installed.layout.screen.position, [357.1, 0.8, -6]);
    assert.deepEqual(installed.layout.observation.position, [334, 0, -6.9]);

    assert.equal(await page.evaluate(() => window.getGPPTestingVideoState().approachMarkerVisible), true);
    await page.evaluate(() => window.__placePlayerAtWorldPosition(334, 1, -6.9));
    await page.waitForFunction(() =>
        window.getGPPTestingVideoState?.()?.inside &&
        window.getGPPInteriorWorkflowState?.()?.pauseReasons?.includes('gpp-testing-video'),
    { timeout: 10_000 });
    const timelineBefore = await page.evaluate(() => window.getGPPInteriorWorkflowState().timelineElapsed);
    await new Promise((resolve) => setTimeout(resolve, 750));
    const observed = await page.evaluate(() => ({
        timeline: window.getGPPInteriorWorkflowState().timelineElapsed,
        narrationPaused: window.getGPPInteriorWorkflowState().narration.paused,
        videoTime: window.getGPPTestingVideoState().currentTime,
        progressArcDegrees: window.getGPPTestingVideoState().progressArcDegrees,
        progressDrawCount: window.__scene.getObjectByName('GPP_TESTING_VIDEO_PROGRESS_RING')?.geometry.drawRange.count,
        approachMarkerVisible: window.getGPPTestingVideoState().approachMarkerVisible,
        uiVisible: document.querySelector('.gpp-testing-video-ui')?.dataset.visible,
        warningTitle: document.querySelector('[data-shell-toast-title]')?.textContent,
        warningMessage: document.querySelector('[data-shell-toast-message]')?.textContent,
        warningPersistent: window.__gameShell?.toastTimer === null,
        warningOverlaysObjective: Number.parseInt(getComputedStyle(
            document.querySelector('.game-shell__toast-region'),
        ).zIndex, 10) > (Number.parseInt(getComputedStyle(
            document.querySelector('.game-shell__objective'),
        ).zIndex, 10) || 0),
        videoUiAlignedWithObjective: Math.abs(
            document.querySelector('.gpp-testing-video-ui').getBoundingClientRect().top
            - document.querySelector('.game-shell__objective').getBoundingClientRect().top
        ) < 1,
    }));
    assert.equal(observed.timeline, timelineBefore, 'live GPP simulation must freeze inside the video circle');
    assert.equal(observed.narrationPaused, true);
    assert(observed.videoTime > 0, 'the local testing video must advance while GPP is frozen');
    assert(observed.progressArcDegrees > 0, 'video playback must advance the 360-degree progress state');
    assert(observed.progressDrawCount > 0, 'the outer progress ring must draw its completed arc');
    assert.equal(observed.approachMarkerVisible, false, 'the approach marker must hide inside the circle');
    assert.equal(observed.uiVisible, 'true');
    assert.equal(observed.warningTitle, 'GPP process and voice paused');
    assert.match(observed.warningMessage, /Keep standing in the observation circle/);
    assert.equal(observed.warningPersistent, true, 'the warning must not expire while observing');
    assert.equal(observed.warningOverlaysObjective, true, 'the warning must overlay the objective card');
    assert.equal(observed.videoUiAlignedWithObjective, true,
        'the video status panel must share the objective card vertical anchor');

    await page.evaluate(() => window.__placePlayerAtWorldPosition(338, 1, -6.9));
    await page.waitForFunction(() =>
        !window.getGPPTestingVideoState?.()?.inside &&
        !window.getGPPInteriorWorkflowState?.()?.pauseReasons?.includes('gpp-testing-video'),
    { timeout: 10_000 });
    assert.equal(errors.length, 0, errors.join('\n'));
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

console.log('GPP testing video live test passed.');
