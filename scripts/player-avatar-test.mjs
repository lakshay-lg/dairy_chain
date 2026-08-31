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
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/player-avatar.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const { PlayerAvatar, OUTFIT_PRESETS } = await import('/src/characters/player-avatar.js');
        const { RiggedCharacter } = await import('/src/characters/rigged-character.js');
        const { getAvatarClothingCacheDebug } = await import('/src/characters/avatar-clothing.js');
        const {
            AvatarCustomizer,
            AVATAR_STORAGE_KEY,
            loadAvatarAppearance,
        } = await import('/src/ui/avatar-customizer.js');

        localStorage.setItem(AVATAR_STORAGE_KEY, JSON.stringify({ outfit: 'technician' }));
        const migratedAppearance = loadAvatarAppearance(localStorage);
        localStorage.removeItem(AVATAR_STORAGE_KEY);

        const avatar = new PlayerAvatar();
        await avatar.whenReady();
        const dairy = avatar.getDebugState();
        const maleRig = avatar.rig;
        const maleMixer = maleRig.mixer;
        const maleBodyGeometry = maleRig.scene.getObjectByProperty('isSkinnedMesh', true).geometry;
        const dairyGarment = maleRig.clothing.instances.get('dairy').garment;
        const animationNames = [...maleRig.actions.keys()].sort();

        avatar.applyAppearance({ outfit: 'factory' });
        await avatar.whenReady();
        const factory = avatar.getDebugState();
        const factoryGarment = avatar.clothing.instances.get('factory').garment;
        const factoryUsesMaleRig = avatar.rig === maleRig && avatar.rig.mixer === maleMixer;
        const factoryBodyGeometryStable =
            avatar.rig.scene.getObjectByProperty('isSkinnedMesh', true).geometry === maleBodyGeometry;

        const validateActiveClips = () => animationNames.every((name) => {
            avatar.rig.setAnimation(name, { fade: 0, progress: 0.5 });
            avatar.rig.scene.updateMatrixWorld(true);
            const active = avatar.clothing.instances.get(avatar.activeOutfit);
            return active.garment.skeleton.bones.every((bone) =>
                bone.matrixWorld.elements.every(Number.isFinite));
        });
        const factoryClipsFinite = validateActiveClips();

        avatar.motionState = 'Walk';
        avatar.rig.setAnimation('Walk', { fade: 0, progress: 0.37, timeScale: 1.08 });
        avatar.rig.currentAnimation.paused = false;
        const maleMixerBeforeSupervisor = maleMixer.time;
        avatar.applyAppearance({ outfit: 'supervisor' });
        await avatar.whenReady();
        const supervisor = avatar.getDebugState();
        const femaleRig = avatar.rig;
        const femaleMixer = femaleRig.mixer;
        const supervisorPhase = femaleRig.currentAnimation.time / femaleRig.currentAnimation.getClip().duration;
        const supervisorClipsFinite = validateActiveClips();
        const supervisorHasFeatures = Boolean(femaleRig.headFeatures) &&
            femaleRig.headFeatures.children.length === 2;

        avatar.lastAnimationTime = null;
        for (let frame = 0; frame <= 30; frame += 1) {
            avatar.updateAnimation({ elapsedTime: frame / 60, moveBlend: 1, isRunning: false, grounded: true });
        }
        const onlyFemaleMixerAdvanced = maleMixer.time === maleMixerBeforeSupervisor && femaleMixer.time > 0;

        avatar.applyAppearance({ outfit: 'factory' });
        await avatar.whenReady();
        const factoryReturn = avatar.getDebugState();
        const reusedMaleSlot = avatar.rig === maleRig && avatar.rig.mixer === maleMixer;
        const reusedFactoryGarment = avatar.clothing.instances.get('factory').garment === factoryGarment;
        const dairyGarmentStillCached = avatar.clothing.instances.get('dairy').garment === dairyGarment;

        avatar.applyAppearance({ outfit: 'base' });
        await avatar.whenReady();
        const base = avatar.getDebugState();

        let changeEvents = 0;
        let openEvents = 0;
        const customizer = new AvatarCustomizer({
            avatar,
            initialAppearance: { outfit: 'factory' },
            storage: localStorage,
            onChange: () => { changeEvents += 1; },
            onOpenChange: () => { openEvents += 1; },
        });
        await avatar.whenReady();
        const wardrobeVisible = !document.getElementById('avatar-customizer-toggle').hidden &&
            !document.querySelector('.avatar-customizer').hidden;
        customizer.setOpen(true);
        document.querySelector('[data-avatar-field="outfit"][data-avatar-value="supervisor"]').click();
        await avatar.whenReady();
        await Promise.resolve();
        const uiState = customizer.getDebugState();
        const saved = JSON.parse(localStorage.getItem(AVATAR_STORAGE_KEY));
        const bodyOpen = document.body.classList.contains('avatar-customizer-open');
        const activeOutfitButtons = document.querySelectorAll('[data-avatar-field="outfit"][aria-pressed="true"]').length;
        customizer.setOpen(false);
        const closedCleanly = !document.body.classList.contains('avatar-customizer-open');
        customizer.destroy();
        const uiRemoved = !document.getElementById('avatar-customizer-toggle') && !document.querySelector('.avatar-customizer');

        const worker = new RiggedCharacter({ name: 'RoleWorker', profile: 'worker', castShadow: false });
        const femaleWorker = new RiggedCharacter({ name: 'RoleFemaleWorker', profile: 'factoryStaffFemale', castShadow: false });
        const delivery = new RiggedCharacter({ name: 'RoleDelivery', profile: 'delivery', castShadow: false });
        const technician = new RiggedCharacter({ name: 'RoleTechnician', profile: 'technician', castShadow: false });
        const roleSupervisor = new RiggedCharacter({ name: 'RoleSupervisor', profile: 'supervisor', castShadow: false });
        await Promise.all([
            worker.whenReady(), femaleWorker.whenReady(), delivery.whenReady(),
            technician.whenReady(), roleSupervisor.whenReady(),
        ]);
        const roleStates = {
            worker: worker.getDebugState(),
            femaleWorker: femaleWorker.getDebugState(),
            delivery: delivery.getDebugState(),
            technician: technician.getDebugState(),
            supervisor: roleSupervisor.getDebugState(),
            supervisorFeatures: roleSupervisor.headFeatures?.children.length ?? 0,
        };

        const clothingCache = getAvatarClothingCacheDebug();
        const failingAvatar = new PlayerAvatar({
            outfitAssets: {
                male: {
                    dairy: { model: '/missing-outfit.glb', bodyMask: '/missing-mask.png' },
                },
                female: {},
            },
        });
        await failingAvatar.whenReady();
        const failedOutfit = failingAvatar.getDebugState();

        failingAvatar.dispose();
        worker.dispose();
        femaleWorker.dispose();
        delivery.dispose();
        technician.dispose();
        roleSupervisor.dispose();
        avatar.dispose();

        return {
            dairy,
            factory,
            supervisor,
            factoryReturn,
            base,
            migratedAppearance,
            animationNames,
            factoryUsesMaleRig,
            factoryBodyGeometryStable,
            factoryClipsFinite,
            supervisorClipsFinite,
            supervisorHasFeatures,
            supervisorPhase,
            onlyFemaleMixerAdvanced,
            reusedMaleSlot,
            reusedFactoryGarment,
            dairyGarmentStillCached,
            uiState,
            saved,
            bodyOpen,
            closedCleanly,
            activeOutfitButtons,
            changeEvents,
            openEvents,
            uiRemoved,
            wardrobeVisible,
            outfitIds: Object.keys(OUTFIT_PRESETS),
            roleStates,
            clothingCache,
            failedOutfit,
        };
    });

    assert.deepEqual(result.migratedAppearance, { outfit: 'factory' }, 'technician did not migrate to Factory Staff');
    assert.deepEqual(result.outfitIds, ['base', 'dairy', 'factory', 'supervisor']);
    assert.deepEqual(result.animationNames, [
        'CarryIdle', 'CarryWalk', 'Idle', 'Inspect', 'Jump',
        'Operate', 'Pet', 'Pour', 'Run', 'Sit', 'Smell',
        'Talk', 'Taste', 'Walk', 'Work',
    ]);

    assert.equal(result.dairy.activeVariant, 'male');
    assert.equal(result.dairy.clothing.activeOutfit, 'dairy');
    assert(result.dairy.clothing.sharesActiveSkeleton);
    assert.equal(result.dairy.visibleSkinnedMeshCount, 2);
    assert(result.dairy.visibleTriangleCount <= 7500);
    assert(result.factoryUsesMaleRig, 'Factory Staff replaced the male rig or mixer');
    assert(result.factoryBodyGeometryStable, 'Factory Staff rebuilt the male body mask geometry');
    assert.equal(result.factory.activeVariant, 'male');
    assert.equal(result.factory.clothing.activeOutfit, 'factory');
    assert.equal(result.factory.clothing.garmentOpaque, true);
    assert.equal(result.factory.clothing.garmentDoubleSided, true);
    assert.equal(result.factory.clothing.garmentDepthWrite, true);
    assert.equal(result.factory.clothing.garmentFrustumCulled, false);
    assert(result.factory.clothing.cachedOutfits.includes('dairy'));
    assert(result.factory.clothing.cachedOutfits.includes('factory'));
    assert(result.factoryClipsFinite, 'Factory Staff has invalid garment transforms');

    assert.equal(result.supervisor.activeVariant, 'female');
    assert.equal(result.supervisor.clothing.activeOutfit, 'supervisor');
    assert(result.supervisor.clothing.sharesActiveSkeleton);
    assert.equal(result.supervisor.clothing.garmentOpaque, true);
    assert.equal(result.supervisor.clothing.garmentDoubleSided, true);
    assert.equal(result.supervisor.clothing.garmentFrustumCulled, false);
    assert(result.supervisorHasFeatures, 'Supervisor is missing procedural hair or eyes');
    assert(result.supervisor.visibleSkinnedMeshCount === 2);
    assert(result.supervisor.visibleTriangleCount <= 7500);
    assert(result.supervisor.estimatedDrawCalls <= 4);
    assert(Math.abs(result.supervisorPhase - 0.37) < 0.06, `animation phase changed during rig switch (${result.supervisorPhase})`);
    assert(result.supervisorClipsFinite, 'Supervisor has invalid garment transforms');
    assert(result.onlyFemaleMixerAdvanced, 'inactive male mixer advanced while Supervisor was active');

    assert(result.reusedMaleSlot, 'switching back did not reuse the cached male rig');
    assert(result.reusedFactoryGarment, 'switching back rebuilt Factory Staff');
    assert(result.dairyGarmentStillCached, 'Dairy garment was evicted during switching');
    assert.deepEqual(result.factoryReturn.cachedVariants, ['male', 'female']);
    assert.equal(result.factoryReturn.cachedSlots.filter(({ visible }) => visible).length, 1);

    assert.equal(result.base.activeVariant, 'male');
    assert.equal(result.base.visibleSkinnedMeshCount, 1);
    assert.equal(result.base.clothing.activeOutfit, 'base');
    assert.equal(result.base.clothing.bodyMaskActive, false);
    assert(result.base.visibleTriangleCount <= 3700);

    assert.equal(result.uiState.optionCount, 4);
    assert.equal(result.uiState.appearance.outfit, 'supervisor');
    assert.deepEqual(result.saved, { outfit: 'supervisor' });
    assert(result.bodyOpen);
    assert(result.closedCleanly);
    assert.equal(result.activeOutfitButtons, 1);
    assert(result.wardrobeVisible);
    assert(result.changeEvents >= 1);
    assert.equal(result.openEvents, 2);
    assert(result.uiRemoved);

    assert.equal(result.roleStates.worker.variant, 'male');
    assert.equal(result.roleStates.worker.clothing.activeOutfit, 'factory');
    assert.equal(result.roleStates.femaleWorker.variant, 'female');
    assert.equal(result.roleStates.femaleWorker.clothing.activeOutfit, 'factory');
    assert.equal(result.roleStates.delivery.variant, 'male');
    assert.equal(result.roleStates.delivery.clothing.activeOutfit, 'delivery');
    assert.equal(result.roleStates.technician.clothing.activeOutfit, 'factory');
    assert.equal(result.roleStates.supervisor.variant, 'female');
    assert.equal(result.roleStates.supervisor.clothing.activeOutfit, 'supervisor');
    assert.equal(result.roleStates.supervisorFeatures, 2);
    assert(Object.values(result.clothingCache.loads).every((count) => count === 1), 'shared clothing assets reloaded');

    assert.equal(result.failedOutfit.transitionState, 'error');
    assert.equal(result.failedOutfit.activeOutfit, 'base');
    assert.equal(result.failedOutfit.activeVariant, 'male');
    assert.equal(result.failedOutfit.visibleSkinnedMeshCount, 1);
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
} else {
    console.log('Player-avatar test passed: four outfits, cached body switching, role NPC clothing, shared skeletons, fallback, and animation budgets verified.');
}
