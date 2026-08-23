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
    await page.setGeolocation({ latitude: 28.6139, longitude: 77.209, accuracy: 18 });
    page.on('pageerror', (error) => issues.push(`page error: ${error.stack || error.message}`));
    page.on('console', (message) => {
        const text = message.text();
        if (/Raycaster\.camera|hidden collectible placement failed/i.test(text)) {
            issues.push(`console ${message.type()}: ${text}`);
        }
    });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('.reward-ui[data-onboarding-open="true"]', { timeout: 60_000 });
    await page.click('[data-reward-action="request-location"]');
    await page.waitForFunction(() =>
        document.querySelector('[data-reward-step="identity"]')?.dataset.active === 'true' &&
        !document.querySelector('[data-reward-action="continue-guest"]')?.disabled,
    { timeout: 30_000 });
    await page.click('[data-reward-action="continue-guest"]');
    await page.waitForFunction(() =>
        document.querySelector('[data-reward-step="daily"]')?.dataset.active === 'true' &&
        !document.querySelector('[data-reward-action="claim-daily"]')?.disabled,
    { timeout: 30_000 });
    await page.click('[data-reward-action="claim-daily"]');
    await page.waitForFunction(() =>
        document.querySelector('[data-reward-step="ready"]')?.dataset.active === 'true',
    { timeout: 30_000 });
    await page.click('[data-reward-step="ready"] [data-reward-action="close-onboarding"]');

    await page.waitForFunction(() => window.getRewardState?.()?.hidden?.placementCount === 2, {
        timeout: 60_000,
    });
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

console.log('Reward live-scene test passed: Delhi onboarding, two safe placements, and debug markers verified.');
