import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import * as gameShellModule from '../src/ui/game-shell.js';
import { createStaticServer } from './dev-server.mjs';

assert.equal(
    typeof gameShellModule.resolveCountryDelightStoreUrl,
    'function',
    'the completion CTA must expose device-aware Country Delight store routing',
);

const resolveStoreUrl = gameShellModule.resolveCountryDelightStoreUrl;
const playStoreUrl = 'https://play.google.com/store/apps/details?id=app.mycountrydelight.in.countrydelight&hl=en_IN';
const appStoreUrl = 'https://apps.apple.com/in/app/country-delight-milk-grocery/id1090309756';

assert.equal(
    resolveStoreUrl({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', platform: 'Linux armv8l' }),
    playStoreUrl,
    'Android completion CTA must open Google Play',
);
assert.equal(
    resolveStoreUrl({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', platform: 'iPhone' }),
    appStoreUrl,
    'iPhone completion CTA must open the App Store',
);
assert.equal(
    resolveStoreUrl({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15)', platform: 'MacIntel', maxTouchPoints: 5 }),
    appStoreUrl,
    'touch-capable iPadOS devices reporting as Mac must open the App Store',
);
assert.equal(
    resolveStoreUrl({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32' }),
    playStoreUrl,
    'desktop and unknown platforms must default to Google Play',
);

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});

let browser;
try {
    browser = await puppeteer.launch({
        executablePath: [
            process.env.PUPPETEER_EXECUTABLE_PATH,
            '/usr/bin/google-chrome',
            '/home/lakshay/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',
        ].find((path) => path && fs.existsSync(path)),
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/scripts/fixtures/npc-navigation.html`);

    const state = await page.evaluate(async () => {
        const { GameShell } = await import('/src/ui/game-shell.js');
        const shell = new GameShell({ autoShowTitle: false });
        shell.spawnDirectly();
        shell.showCompletion({
            primaryLabel: 'Keep watching',
            secondaryLabel: 'Explore other map',
        });

        const actions = document.querySelector('.game-shell__completion-actions');
        const primary = document.querySelector('[data-shell-completion-primary]');
        const cta = document.querySelector('[data-shell-country-delight-app]');
        if (!cta) {
            shell.destroy();
            return { exists: false };
        }
        window.__countryDelightTestShell = shell;
        const actionsRect = actions.getBoundingClientRect();
        const primaryRect = primary.getBoundingClientRect();
        const ctaRect = cta.getBoundingClientRect();
        const icon = cta.querySelector('img');
        const result = {
            exists: true,
            text: cta.textContent.trim().replace(/\s+/g, ' '),
            href: cta.href,
            target: cta.target,
            rel: cta.rel,
            iconSrc: icon?.getAttribute('src') ?? '',
            iconAlt: icon?.getAttribute('alt') ?? null,
            belowExistingRow: ctaRect.top >= primaryRect.bottom,
            fullRowWidth: Math.abs(ctaRect.width - actionsRect.width) < 1,
            animationName: getComputedStyle(cta, '::before').animationName,
        };
        return result;
    });

    assert.equal(state.exists, true, 'completion screen must include the Country Delight app CTA');
    assert.equal(state.text, 'Download Country Delight App');
    assert.equal(state.href, playStoreUrl, 'desktop CTA must use the approved Google Play fallback');
    assert.equal(state.target, '_blank');
    assert.match(state.rel, /noopener/);
    assert.match(state.rel, /noreferrer/);
    assert.equal(state.iconSrc, '/public/assets/ui/country-delight-download.png');
    assert.equal(state.iconAlt, '', 'decorative CTA icon must stay silent to assistive technology');
    assert.equal(state.belowExistingRow, true, 'app CTA must sit below both existing completion actions');
    assert.equal(state.fullRowWidth, true, 'app CTA must span the full combined action-row width');
    assert.notEqual(state.animationName, 'none', 'app CTA must include an attention animation');

    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    const reducedMotionAnimation = await page.evaluate(() => {
        const animationName = getComputedStyle(
            document.querySelector('[data-shell-country-delight-app]'),
            '::before',
        ).animationName;
        window.__countryDelightTestShell.destroy();
        delete window.__countryDelightTestShell;
        return animationName;
    });
    assert.equal(reducedMotionAnimation, 'none', 'app CTA animation must respect reduced-motion preferences');
} finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
}

console.log('Game shell app-download CTA passed.');
