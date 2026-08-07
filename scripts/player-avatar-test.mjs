import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();

const failures = [];
let browser;
try {
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const {
            PlayerAvatar,
            OUTFIT_PRESETS,
            SKIN_TONES,
            HAIR_STYLES,
            HAIR_COLORS,
            HEADWEAR_OPTIONS,
        } = await import('/src/characters/player-avatar.js');
        const {
            AvatarCustomizer,
            AVATAR_STORAGE_KEY,
        } = await import('/src/ui/avatar-customizer.js');

        localStorage.removeItem(AVATAR_STORAGE_KEY);
        const avatar = new PlayerAvatar();
        const before = avatar.getDebugState();
        const geometryIds = [];
        const meshIds = [];
        avatar.group.traverse((object) => {
            if (!object.isMesh) return;
            geometryIds.push(object.geometry.uuid);
            meshIds.push(object.uuid);
        });

        let maxVisibleMeshes = 0;
        let maxVisibleTriangles = 0;
        for (const outfit of Object.keys(OUTFIT_PRESETS)) {
            avatar.applyAppearance({ outfit });
            const debug = avatar.getDebugState();
            maxVisibleMeshes = Math.max(maxVisibleMeshes, debug.visibleMeshCount);
            maxVisibleTriangles = Math.max(maxVisibleTriangles, debug.visibleTriangleCount);
        }
        for (const hairStyle of Object.keys(HAIR_STYLES)) avatar.applyAppearance({ hairStyle });
        for (const hairColor of Object.keys(HAIR_COLORS)) avatar.applyAppearance({ hairColor });
        for (const headwear of Object.keys(HEADWEAR_OPTIONS)) {
            avatar.applyAppearance({ headwear });
            const debug = avatar.getDebugState();
            maxVisibleMeshes = Math.max(maxVisibleMeshes, debug.visibleMeshCount);
            maxVisibleTriangles = Math.max(maxVisibleTriangles, debug.visibleTriangleCount);
        }
        for (const skinTone of Object.keys(SKIN_TONES)) avatar.applyAppearance({ skinTone });

        const geometryIdsAfter = [];
        const meshIdsAfter = [];
        avatar.group.traverse((object) => {
            if (!object.isMesh) return;
            geometryIdsAfter.push(object.geometry.uuid);
            meshIdsAfter.push(object.uuid);
        });

        avatar.updateAnimation({ elapsedTime: 1.2, walkCycle: 1.1, moveBlend: 1, isRunning: true, grounded: true });
        const runningPose = {
            arm: avatar.parts.leftArm.rotation.x,
            leg: avatar.parts.leftLeg.rotation.x,
            torso: avatar.parts.torso.position.y,
        };
        avatar.updateAnimation({ elapsedTime: 2.4, walkCycle: 2.2, moveBlend: 0, isRunning: false, grounded: true });
        const idlePose = {
            arm: avatar.parts.leftArm.rotation.x,
            leg: avatar.parts.leftLeg.rotation.x,
            torso: avatar.parts.torso.position.y,
        };

        let changeEvents = 0;
        let openEvents = 0;
        const customizer = new AvatarCustomizer({
            avatar,
            storage: localStorage,
            onChange: () => { changeEvents += 1; },
            onOpenChange: () => { openEvents += 1; },
        });
        customizer.setOpen(true);
        document.querySelector('[data-avatar-field="outfit"][data-avatar-value="technician"]').click();
        customizer.setAppearance({
            skinTone: 'bronze',
            hairStyle: 'bun',
            hairColor: 'auburn',
            headwear: 'helmet',
        });
        const uiState = customizer.getDebugState();
        const saved = JSON.parse(localStorage.getItem(AVATAR_STORAGE_KEY));
        const bodyOpen = document.body.classList.contains('avatar-customizer-open');
        const activeOutfitButtons = document.querySelectorAll('[data-avatar-field="outfit"][aria-pressed="true"]').length;
        customizer.setOpen(false);
        const closedCleanly = !document.body.classList.contains('avatar-customizer-open');
        customizer.destroy();
        const uiRemoved = !document.getElementById('avatar-customizer-toggle') && !document.querySelector('.avatar-customizer');
        avatar.dispose();

        return {
            before,
            maxVisibleMeshes,
            maxVisibleTriangles,
            sameGeometry: JSON.stringify(geometryIds) === JSON.stringify(geometryIdsAfter),
            sameMeshes: JSON.stringify(meshIds) === JSON.stringify(meshIdsAfter),
            runningPose,
            idlePose,
            uiState,
            saved,
            bodyOpen,
            closedCleanly,
            activeOutfitButtons,
            changeEvents,
            openEvents,
            uiRemoved,
        };
    });

    assert.equal(result.before.textureCount, 0, 'avatar should not allocate textures');
    assert.equal(result.before.skinnedMeshCount, 0, 'avatar should avoid skinning cost');
    assert(result.before.uniqueGeometryCount <= 10, `avatar uses ${result.before.uniqueGeometryCount} geometries`);
    assert(result.before.uniqueMaterialCount <= 12, `avatar uses ${result.before.uniqueMaterialCount} materials`);
    assert(result.maxVisibleMeshes <= 40, `avatar exposes ${result.maxVisibleMeshes} visible meshes/draws`);
    assert(result.maxVisibleTriangles <= 1600, `avatar exposes ${result.maxVisibleTriangles} visible triangles`);
    assert(result.sameGeometry, 'appearance changes rebuilt avatar geometry');
    assert(result.sameMeshes, 'appearance changes rebuilt avatar meshes');
    assert.notEqual(result.runningPose.arm, result.idlePose.arm, 'arm animation did not change pose');
    assert.notEqual(result.runningPose.leg, result.idlePose.leg, 'leg animation did not change pose');
    assert(Object.values(result.runningPose).every(Number.isFinite), 'running pose contains invalid transforms');
    assert.equal(result.uiState.optionCount, 25, 'customizer does not expose every appearance option');
    assert.equal(result.uiState.appearance.outfit, 'technician');
    assert.equal(result.uiState.appearance.skinTone, 'bronze');
    assert.equal(result.uiState.appearance.headwear, 'helmet');
    assert.deepEqual(result.saved, result.uiState.appearance, 'appearance was not persisted');
    assert(result.bodyOpen, 'opening the customizer did not capture the game UI');
    assert(result.closedCleanly, 'closing the customizer left game UI captured');
    assert.equal(result.activeOutfitButtons, 1, 'customizer selection state is ambiguous');
    assert(result.changeEvents >= 2, 'customizer change callback did not run');
    assert.equal(result.openEvents, 2, 'customizer open callback did not run for open and close');
    assert(result.uiRemoved, 'customizer did not dispose its DOM');
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
} else {
    console.log('Player-avatar test passed: modular appearance, animation, persistence, UI state, and Android budgets verified.');
}
