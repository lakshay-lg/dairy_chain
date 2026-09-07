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
    browser = await puppeteer.launch({
        executablePath: [process.env.PUPPETEER_EXECUTABLE_PATH, '/usr/bin/google-chrome',
            '/home/lakshay/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome']
            .find((path) => path && fs.existsSync(path)),
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-angle=swiftshader'],
    });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const base = `http://127.0.0.1:${server.address().port}`;
    await page.goto(`${base}/scripts/fixtures/npc-navigation.html`);
    await page.waitForFunction(() => Boolean(window.testNavigation));
    const editorState = await page.evaluate(() => {
        const { editor, camera } = testNavigation;
        editor.settings.filter = 'stops.1';
        editor.refreshOptions(); editor.update(camera);
        const filtered = [...editor.markers.values()].filter((item) => item.marker.visible);
        const selectedLabel = filtered.length === 1 && filtered[0].label.visible;
        editor.settings.x = 7;
        editor.commit();
        const dirty = editor.settings.saveStatus;
        const route = editor.selected.route.geometry.attributes.position;
        const version = route.version;
        editor.setDebugEnabled(false); editor.update(camera);
        const hidden = [...editor.markers.values()].every((item) => !item.marker.visible);
        const idle = version === route.version;
        editor.setDebugEnabled(true);
        editor.settings.filter = 'no matching point'; editor.refreshOptions(); editor.update(camera);
        return { count: filtered.length, selectedLabel, dirty, hidden, idle, noStaleGizmo: !editor.gizmo.object };
    });
    assert.deepEqual(editorState, { count: 1, selectedLabel: true, dirty: 'Unsaved edits',
        hidden: true, idle: true, noStaleGizmo: true });

    const shellState = await page.evaluate(async () => {
        const { GameShell } = await import('/src/ui/game-shell.js');
        let saved = null;
        const storage = { getItem: () => saved, setItem: (key, value) => { saved = value; } };
        const shell = new GameShell({ autoShowTitle: false, storage });
        const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        shell.spawnDirectly();
        const direct = shell.started && shell.screen === null && !shell.capturesInput();
        const hint = !shell.refs.toast.hidden && shell.refs.toastAction.textContent === 'How to play';
        shell.refs.toastAction.click();
        const toastHiddenInGuide = shell.refs.toast.parentElement.hidden;
        escape();
        const helpReturnsToGame = shell.screen === null;
        shell.pause(); shell.showTutorial({ force: true, returnScreen: 'pause' }); escape();
        const helpReturnsToPause = shell.screen === 'pause';
        shell.destroy();
        const second = new GameShell({ autoShowTitle: false, storage });
        second.spawnDirectly();
        const once = second.refs.toast.hidden;
        second.showTitle();
        second.showToast({ tone: 'error', message: 'Map load failed', actionLabel: 'Reload game', duration: 0 });
        const recoveryVisible = !second.refs.toast.parentElement.hidden && !second.refs.toastAction.hidden;
        second.showToast({ key: 'persistent-warning', tone: 'warning', message: 'Keep watching', duration: 0 });
        const persistentVisible = second.isToastVisible('persistent-warning') && second.toastTimer === null;
        const wrongKeyPreservesToast = !second.hideToast('another-owner')
            && second.isToastVisible('persistent-warning');
        const matchingKeyHidesToast = second.hideToast('persistent-warning') && second.refs.toast.hidden;
        second.destroy();
        return {
            direct,
            hint,
            toastHiddenInGuide,
            helpReturnsToGame,
            helpReturnsToPause,
            once,
            recoveryVisible,
            persistentVisible,
            wrongKeyPreservesToast,
            matchingKeyHidesToast,
        };
    });
    assert(Object.values(shellState).every(Boolean), JSON.stringify(shellState));

    await page.goto(`${base}/index.html`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__gameShell?.started && !window.__gameShell.loading, { timeout: 120000 });
    assert.equal(await page.evaluate(() => window.__farmNPCNavigationEditor), null);
    await page.keyboard.down('Shift'); await page.keyboard.press('G'); await page.keyboard.up('Shift');
    await page.evaluate(() => window.__enterFacilityInterior('mccInterior'));
    assert.equal(await page.evaluate(() => window.__farmNPCNavigationEditor), null,
        'ordinary debug and facility entry must not initialize navigation authoring');
    await page.evaluate(() => {
        const select = [...document.querySelectorAll('select')].find((element) =>
            [...element.options].some((option) => option.textContent === 'NPC Navigation'));
        select.selectedIndex = [...select.options].findIndex((option) => option.textContent === 'NPC Navigation');
        select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.waitForFunction(() => window.__farmNPCNavigationEditor?.selected);
    await page.evaluate(() => {
        const editor = window.__farmNPCNavigationEditor;
        editor.onFocus(editor.selected.marker);
        document.activeElement?.blur();
    });
    assert.equal(await page.evaluate(() => window.__farmEditorViewport.active), true);
    await page.keyboard.down('Shift'); await page.keyboard.press('G'); await page.keyboard.up('Shift');
    const debugState = await page.evaluate(() => ({
        exited: !window.__farmIsDebug,
        detached: !window.__farmNPCNavigationEditor.gizmo.object,
        disposed: window.__farmNPCNavigationEditor.markers.size === 0
            && !window.__farmNPCNavigationEditor.gizmo.parent,
        mapHidden: getComputedStyle(document.querySelector('#map-switcher-toggle')).display === 'none',
    }));
    assert(Object.values(debugState).every(Boolean), JSON.stringify(debugState));
    await page.evaluate(() => window.__exitFacilityInterior());
    await page.evaluate(async () => {
        const { SCENES } = await import('/src/config/assets.js');
        await window.__loadScene(SCENES.GCC_MAIN_MAP);
    });
    const navigationInactive = () => {
        const editor = window.__farmNPCNavigationEditor;
        return !editor.enabled && editor.markers.size === 0 && !editor.gizmo.parent;
    };
    assert.equal(await page.evaluate(navigationInactive), true, 'second map must leave authoring off');
    await page.evaluate(() => window.__enterFacilityInterior('gppInterior'));
    assert.equal(await page.evaluate(navigationInactive), true, 'GPP interior must leave authoring off');
    assert.deepEqual(errors, []);
    console.log('Game refinements passed: direct spawn, optional help, editor filtering, hidden-marker work, debug exit, and map visibility.');
} finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
}
