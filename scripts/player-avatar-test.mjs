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
        } = await import('/src/characters/player-avatar.js');
        const {
            AvatarCustomizer,
            AVATAR_STORAGE_KEY,
        } = await import('/src/ui/avatar-customizer.js');

        localStorage.removeItem(AVATAR_STORAGE_KEY);
        const avatar = new PlayerAvatar();
        await avatar.whenReady();
        const before = avatar.getDebugState();
        const animationNames = [...avatar.rig.actions.keys()].sort();
        const geometryIds = [];
        const meshIds = [];
        let shadowCasterCount = 0;
        avatar.group.traverse((object) => {
            if (!object.isMesh) return;
            geometryIds.push(object.geometry.uuid);
            meshIds.push(object.uuid);
            if (object.castShadow) shadowCasterCount += 1;
        });

        let maxVisibleMeshes = 0;
        let maxVisibleTriangles = 0;
        for (const outfit of Object.keys(OUTFIT_PRESETS)) {
            avatar.applyAppearance({ outfit });
            const debug = avatar.getDebugState();
            maxVisibleMeshes = Math.max(maxVisibleMeshes, debug.visibleMeshCount);
            maxVisibleTriangles = Math.max(maxVisibleTriangles, debug.visibleTriangleCount);
        }
        const geometryIdsAfter = [];
        const meshIdsAfter = [];
        avatar.group.traverse((object) => {
            if (!object.isMesh) return;
            geometryIdsAfter.push(object.geometry.uuid);
            meshIdsAfter.push(object.uuid);
        });

        const samplePose = () => ({
            arm: avatar.rig.getBone('upperArmL').quaternion.toArray(),
            leg: avatar.rig.getBone('thighL').quaternion.toArray(),
            hips: avatar.rig.getBone('pelvis_torsoControl').position.toArray(),
        });
        avatar.updateAnimation({ elapsedTime: 0, moveBlend: 0, isRunning: false, grounded: true });
        const idlePose = samplePose();
        avatar.updateAnimation({ elapsedTime: 1 / 60, moveBlend: 1, isRunning: false, grounded: true });
        const walkBlendWeight = avatar.rig.actions.get('Walk').getEffectiveWeight();
        for (let frame = 2; frame <= 36; frame += 1) {
            avatar.updateAnimation({ elapsedTime: frame / 60, moveBlend: 1, isRunning: false, grounded: true });
        }
        const walkingPose = samplePose();
        const walkTimeScale = avatar.rig.actions.get('Walk').getEffectiveTimeScale();
        avatar.updateAnimation({ elapsedTime: 37 / 60, moveBlend: 1, isRunning: false, grounded: false });
        for (let frame = 38; frame <= 48; frame += 1) {
            avatar.updateAnimation({ elapsedTime: frame / 60, moveBlend: 1, isRunning: false, grounded: false });
        }
        const jumpPose = samplePose();

        avatar.rig.setAnimation('Walk', { fade: 0, progress: 0.25 });
        avatar.rig.scene.updateMatrixWorld(true);
        const handLeft = avatar.rig.getBone('handL');
        const handRight = avatar.rig.getBone('handR');
        const limbState = {
            quarterLeftZ: handLeft.matrixWorld.elements[14],
            quarterRightZ: handRight.matrixWorld.elements[14],
        };
        avatar.rig.setAnimation('Walk', { fade: 0, progress: 0.75 });
        avatar.rig.scene.updateMatrixWorld(true);
        limbState.threeQuarterLeftZ = handLeft.matrixWorld.elements[14];
        limbState.threeQuarterRightZ = handRight.matrixWorld.elements[14];

        let changeEvents = 0;
        let openEvents = 0;
        const customizer = new AvatarCustomizer({
            avatar,
            storage: localStorage,
            onChange: () => { changeEvents += 1; },
            onOpenChange: () => { openEvents += 1; },
        });
        const wardrobeHidden = document.getElementById('avatar-customizer-toggle').hidden &&
            document.querySelector('.avatar-customizer').hidden;
        customizer.setOpen(true);
        document.querySelector('[data-avatar-field="outfit"][data-avatar-value="technician"]').click();
        customizer.setAppearance({ hairStyle: 'bun', headwear: 'helmet' });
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
            shadowCasterCount,
            maxVisibleMeshes,
            maxVisibleTriangles,
            sameGeometry: JSON.stringify(geometryIds) === JSON.stringify(geometryIdsAfter),
            sameMeshes: JSON.stringify(meshIds) === JSON.stringify(meshIdsAfter),
            walkingPose,
            idlePose,
            jumpPose,
            limbState,
            walkBlendWeight,
            walkTimeScale,
            uiState,
            saved,
            bodyOpen,
            closedCleanly,
            activeOutfitButtons,
            changeEvents,
            openEvents,
            uiRemoved,
            wardrobeHidden,
            animationNames,
        };
    });

    assert.equal(result.before.textureCount, 0, 'avatar should not allocate textures');
    assert.equal(result.before.rigReady, true, 'the shared player rig did not finish loading');
    assert.equal(result.before.skinnedMeshCount, 1, 'avatar should use exactly one skinned body mesh');
    assert.equal(result.shadowCasterCount, 0, 'player mesh must stay out of the throttled world shadow pass');
    assert.equal(result.before.animationCount, 15, 'the PLANAR rig is missing a locomotion or specialist clip');
    assert.deepEqual(result.animationNames, [
        'CarryIdle', 'CarryWalk', 'Idle', 'Inspect', 'Jump',
        'Operate', 'Pet', 'Pour', 'Run', 'Sit', 'Smell',
        'Talk', 'Taste', 'Walk', 'Work',
    ], 'the PLANAR runtime action library is incomplete');
    assert(result.before.uniqueGeometryCount <= 1, `avatar uses ${result.before.uniqueGeometryCount} geometries`);
    assert(result.before.uniqueMaterialCount <= 1, `avatar uses ${result.before.uniqueMaterialCount} materials`);
    assert(result.maxVisibleMeshes <= 1, `avatar exposes ${result.maxVisibleMeshes} visible meshes/draws`);
    assert(result.maxVisibleTriangles <= 3700, `avatar exposes ${result.maxVisibleTriangles} visible triangles`);
    assert(result.sameGeometry, 'appearance changes rebuilt avatar geometry');
    assert(result.sameMeshes, 'appearance changes rebuilt avatar meshes');
    assert.notDeepEqual(result.walkingPose.arm, result.idlePose.arm, 'walk animation did not change the arm pose');
    assert.notDeepEqual(result.walkingPose.leg, result.idlePose.leg, 'walk animation did not change the leg pose');
    assert.notDeepEqual(result.jumpPose.leg, result.walkingPose.leg, 'jump animation did not change the leg pose');
    assert(Object.values(result.walkingPose).flat().every(Number.isFinite), 'walking pose contains invalid transforms');
    assert(
        (result.limbState.threeQuarterLeftZ - result.limbState.quarterLeftZ) *
        (result.limbState.threeQuarterRightZ - result.limbState.quarterRightZ) < 0,
        'walk cycle arms should swing in opposite directions');
    assert(result.walkBlendWeight > 0 && result.walkBlendWeight < 1, 'idle-to-walk transition did not crossfade');
    assert(result.walkTimeScale > 1, 'walk clip did not scale with movement speed');
    assert.equal(result.uiState.optionCount, 5, 'wardrobe should expose clothing options only');
    assert.equal(result.uiState.appearance.outfit, 'technician');
    assert.deepEqual(Object.keys(result.uiState.appearance), ['outfit'], 'legacy cosmetic fields were retained');
    assert.deepEqual(result.saved, result.uiState.appearance, 'appearance was not persisted');
    assert(result.bodyOpen, 'opening the customizer did not capture the game UI');
    assert(result.closedCleanly, 'closing the customizer left game UI captured');
    assert.equal(result.activeOutfitButtons, 1, 'customizer selection state is ambiguous');
    assert(result.wardrobeHidden, 'the PLANAR base-only trial exposed clothing controls');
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
    console.log('Player-avatar test passed: PLANAR base import, 15-clip animation library, blending, hidden wardrobe state, and Android budgets verified.');
}
