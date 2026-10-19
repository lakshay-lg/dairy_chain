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
const issues = [];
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
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-webgl', '--use-angle=swiftshader'],
    });
    const context = browser.defaultBrowserContext();
    await context.overridePermissions(baseUrl, ['geolocation']);
    const page = await browser.newPage();
    await page.evaluateOnNewDocument(() => {
        localStorage.setItem('dairyGameShellV1', JSON.stringify({
            schemaVersion: 1,
            tutorialSeen: true,
            settings: {},
        }));
    });
    await page.setGeolocation({ latitude: 28.6139, longitude: 77.209, accuracy: 18 });
    page.on('pageerror', (error) => issues.push(`page error: ${error.stack || error.message}`));
    page.on('console', (message) => {
        const text = message.text();
        if (/Raycaster\.camera|hidden collectible placement failed/i.test(text)) {
            issues.push(`console ${message.type()}: ${text}`);
        }
    });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForFunction(() =>
        window.getRewardState?.()?.initialized === true &&
        window.getRewardState()?.eligibility?.status === 'eligible' &&
        window.getRewardState()?.activeAccount?.kind === 'guest' &&
        document.querySelector('.reward-ui')?.dataset.onboardingOpen === 'false' &&
        document.querySelector('[data-reward-hud-indicator]')?.textContent === '1',
    { timeout: 60_000 });
    await page.waitForFunction(() => window.__gameShell?.startEnabled === true, { timeout: 60_000 });
    await page.waitForFunction(() => window.__gameShell?.started && !window.__gameShell.loading);
    await page.waitForFunction(() =>
        window.getRewardState?.()?.activeMapId?.includes('ghee-main-map.glb') &&
        window.getRewardState()?.hidden?.placementCount === 2,
    { timeout: 60_000 });
    await page.click('.reward-ui__hud');
    await page.waitForFunction(() =>
        document.querySelector('.reward-ui')?.dataset.drawerOpen === 'true' &&
        document.querySelector('[data-reward-spin-button]')?.hidden === false,
    { timeout: 10_000 });
    const gheeRewardLabels = await page.$$eval(
        '.reward-ui__progress-copy strong',
        (nodes) => nodes.map((node) => node.textContent),
    );
    assert(gheeRewardLabels.some((label) => label.includes('GPP')), 'Ghee map must show GPP rewards');
    assert(!gheeRewardLabels.some((label) => label.includes('MPP')), 'Ghee map must hide Milk-map MPP rewards');
    await page.evaluate(() => document.querySelector('[data-reward-spin-button]')?.click());
    await page.waitForFunction(() =>
        document.querySelector('[data-reward-spin-result]')?.hidden === false,
    { timeout: 10_000 });
    await page.evaluate(() => document.querySelector('[data-reward-action="acknowledge-spin"]')?.click());
    await page.waitForFunction(() =>
        window.getRewardState?.()?.today?.daily?.status === 'already-claimed' &&
        document.querySelector('[data-reward-hud-indicator]')?.textContent === '\u2713',
    { timeout: 30_000 });
    await page.evaluate(() => document.querySelector('[data-reward-action="close-drawer"]')?.click());
    await page.waitForFunction(() =>
        document.querySelector('.reward-ui')?.dataset.drawerOpen === 'false',
    { timeout: 10_000 });

    // Hidden collectible placements belong to the main map, regardless of startup map.
    await page.evaluate(async () => {
        const { SCENES } = await import('/src/config/assets.js');
        window.__loadScene(SCENES.OPTIMIZED_MAIN_MAP);
    });
    await page.waitForFunction(() => window.getRewardState?.()?.hidden?.placementCount === 2, {
        timeout: 60_000,
    });
    const milkRewardLabels = await page.$$eval(
        '.reward-ui__progress-copy strong',
        (nodes) => nodes.map((node) => node.textContent),
    );
    assert(milkRewardLabels.some((label) => label.includes('MPP')), 'Milk map must show MPP rewards');
    assert(!milkRewardLabels.some((label) => label.includes('GPP')), 'Milk map must hide GPP rewards');
    await page.evaluate(() => {
        window.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'G',
            code: 'KeyG',
            shiftKey: true,
            bubbles: true,
        }));
    });
    await page.waitForFunction(() => window.getRewardState?.()?.hidden?.debug === true, {
        timeout: 10_000,
    });
    await new Promise((resolve) => setTimeout(resolve, 1_500));

    const state = await page.evaluate(() => window.getRewardState());
    assert.equal(state.canEarn, true);
    assert.equal(state.activeAccount.kind, 'guest');
    assert.equal(state.today.daily.status, 'already-claimed');
    assert.equal(state.hidden.placementCount, 2);
    assert(state.hidden.placements.every((placement) => placement.position?.length === 3));
    const [first, second] = state.hidden.placements.map((placement) => placement.position);
    assert(
        Math.hypot(first[0] - second[0], first[2] - second[2]) >= 24,
        'live-map hidden rewards must preserve their minimum spacing',
    );
    assert.equal(issues.length, 0, issues.join('\n'));
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

console.log('Reward live-scene test passed: background location, quiet startup, safe placements, and debug markers verified.');
