import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';
import { FarmRewardTracker } from '../src/systems/rewards/farm-reward-tracker.js';
import { buildColliderFromTriangles, capsuleHasClearance } from '../src/core/collision.js';

const clearanceCollider = buildColliderFromTriangles(new Float32Array([
    -3, 0, -3, 3, 0, -3, 3, 0, 3,
    -3, 0, -3, 3, 0, 3, -3, 0, 3,
    0.35, 0, -1, 0.35, 2, -1, 0.35, 2, 1,
    0.35, 0, -1, 0.35, 2, 1, 0.35, 0, 1,
]));
assert.equal(capsuleHasClearance(clearanceCollider, 1.5, 0, 0), true);
assert.equal(capsuleHasClearance(clearanceCollider, 0, 0, 0), false, 'reward spots must reject nearby walls');

const farm = new FarmRewardTracker();
farm.setContext('guest:test', '2026-08-23');
farm.setFarmBounds({
    'Farm 3 (Rice)': { planePos: { x: 10, z: 10 }, width: 10, depth: 10 },
    'Farm 4 (Wheat)': { planePos: { x: 30, z: 10 }, width: 10, depth: 10 },
    'Farm 4 (Sugarcane)': { planePos: { x: 50, z: 10 }, width: 10, depth: 10 },
});
farm.markConversationComplete();
for (const x of [10, 30, 50]) {
    for (let frame = 0; frame < 20; frame += 1) farm.update({ x, z: 10 }, 0.25);
}
assert.equal(farm.getState().complete, true, 'conversation and five seconds in every field must complete farm exploration');
farm.setContext('profile:different', '2026-08-23');
assert.equal(farm.getState().complete, false, 'changing identity must reset unclaimed farm progress');

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});

const failures = [];
let browser;
try {
    const installedChromium = [
        process.env.PUPPETEER_EXECUTABLE_PATH,
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/home/lakshay/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',
    ].find((candidate) => candidate && fs.existsSync(candidate));
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        executablePath: installedChromium,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${server.address().port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { RewardUI } = await import('/src/systems/rewards/reward-ui.js');
        const { HiddenCollectibleManager } = await import('/src/systems/rewards/hidden-collectibles.js');
        const { RewardExperience } = await import('/src/systems/rewards/reward-experience.js');

        const uiHost = document.createElement('div');
        document.body.appendChild(uiHost);
        let manageCalls = 0;
        let contactLoginCalls = 0;
        const ui = new RewardUI({
            root: uiHost,
            context: {
                eligibility: { status: 'eligible' },
                session: { status: 'guest', label: 'Guest on this device' },
                balance: 125,
                daily: { claimable: false, claimed: true, progressDay: 8, week: 2, dayInWeek: 1, multiplier: 2, segments: [] },
                progress: [
                    { id: 'farm', label: 'Farm', current: 2, target: 4, coins: 75 },
                    { id: 'mcc', label: 'MCC', current: 1, target: 1, complete: false, coins: 100 },
                ],
            },
            callbacks: {
                manageSession: () => {
                    manageCalls += 1;
                    return { session: { status: 'anonymous', label: '' } };
                },
                contactLogin: () => {
                    contactLoginCalls += 1;
                    return { session: { status: 'contact', label: '+91 ******3210' } };
                },
            },
        });
        const uiBalance = uiHost.querySelector('[data-reward-balance]').textContent;
        const uiSessionAction = uiHost.querySelector('[data-reward-action="manage-session"]').textContent;
        ui.setDrawerOpen(true);
        uiHost.querySelector('[data-reward-action="manage-session"]').click();
        await new Promise((resolve) => setTimeout(resolve, 0));
        const uiIdentityStep = uiHost.querySelector('[data-reward-step="identity"]').dataset.active;
        const prematureProgressComplete = uiHost
            .querySelectorAll('.reward-ui__progress-item')[1].dataset.complete;
        const contactField = uiHost.querySelector('[data-reward-contact-input]');
        contactField.value = '+91 98765 43210';
        uiHost.querySelector('[data-reward-contact-form]').dispatchEvent(new Event('submit', {
            bubbles: true,
            cancelable: true,
        }));
        await new Promise((resolve) => setTimeout(resolve, 0));
        const successfulContactCleared = contactField.value === '';
        const uiDebug = ui.getDebugState();
        ui.dispose();
        uiHost.remove();

        const collected = [];
        let hiddenInputCaptured = false;
        const hiddenRoot = new THREE.Group();
        const hiddenOptions = {
            root: hiddenRoot,
            allowedMapId: './public/assets/models/environments/original-main-map.glb',
            sampleGround: () => 0,
            validateCandidate: (position) => position.y === 0.72,
            showPrompt: false,
            capturesInput: () => hiddenInputCaptured,
            onCollect: (payload) => {
                collected.push({ slot: payload.slot, claimKey: payload.claimKey });
                return true;
            },
        };
        const hidden = new HiddenCollectibleManager(hiddenOptions);
        hidden.setContext({
            userId: 'guest:deterministic',
            dayKey: '2026-08-23',
            mapId: './public/assets/models/environments/original-main-map.glb',
            eligible: true,
        });
        const firstPlacements = hidden.getPlacements();
        const firstCoordinates = firstPlacements.map(({ position }) => position.toArray());
        const spacing = firstPlacements[0].position.distanceTo(firstPlacements[1].position);
        const redactedHiddenDebug = hidden.getDebugState();
        hidden.update(0, firstPlacements[0].position.clone().add(new THREE.Vector3(0, 5, 0)));
        const crossFloorInteraction = await hidden.interact();
        hiddenInputCaptured = true;
        hidden.update(0, firstPlacements[0].position);
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE' }));
        await new Promise((resolve) => setTimeout(resolve, 0));
        const capturedInputCollections = collected.length;
        hiddenInputCaptured = false;
        const preemptedEvent = new KeyboardEvent('keydown', {
            key: 'e', code: 'KeyE', cancelable: true,
        });
        preemptedEvent.preventDefault();
        window.dispatchEvent(preemptedEvent);
        await new Promise((resolve) => setTimeout(resolve, 0));
        const preemptedInputCollections = collected.length;
        hidden.update(0, firstPlacements[0].position);
        const interactionAccepted = await hidden.interact();
        hidden.setDebug(true);
        const hiddenDebug = hidden.getDebugState();
        hidden.dispose();

        const secondRoot = new THREE.Group();
        const second = new HiddenCollectibleManager({ ...hiddenOptions, root: secondRoot, onCollect: null });
        second.setContext({
            userId: 'guest:deterministic',
            dayKey: '2026-08-23',
            mapId: 'original-main-map.glb',
            eligible: true,
        });
        const secondCoordinates = second.getPlacements().map(({ position }) => position.toArray());
        second.dispose();

        const variedRoot = new THREE.Group();
        const varied = new HiddenCollectibleManager({ ...hiddenOptions, root: variedRoot, onCollect: null });
        varied.setContext({
            userId: 'guest:different-user',
            dayKey: '2026-08-24',
            mapId: 'original-main-map.glb',
            eligible: true,
        });
        const variedCoordinates = varied.getPlacements().map(({ position }) => position.toArray());
        varied.dispose();

        const transformedRoot = new THREE.Group();
        transformedRoot.position.set(100, 0, 50);
        const firstAnchor = new THREE.Group();
        const secondAnchor = new THREE.Group();
        firstAnchor.position.set(5, 0, 0);
        secondAnchor.position.set(45, 0, 0);
        transformedRoot.add(firstAnchor, secondAnchor);
        transformedRoot.updateMatrixWorld(true);
        const anchored = new HiddenCollectibleManager({
            root: transformedRoot,
            showPrompt: false,
            sampleGround: () => 0,
            placementZones: [
                { id: 'first-anchor', shape: 'anchor', anchor: firstAnchor, radius: 0 },
                { id: 'second-anchor', shape: 'anchor', anchor: secondAnchor, radius: 0 },
            ],
        });
        anchored.setContext({
            userId: 'guest:anchors', dayKey: '2026-08-23', mapId: 'original-main-map.glb', eligible: true,
        });
        const anchoredLocalXs = anchored.getPlacements().map(({ position }) => position.x).sort((a, b) => a - b);
        anchored.dispose();

        const avoidanceRoot = new THREE.Group();
        const avoiding = new HiddenCollectibleManager({
            root: avoidanceRoot,
            showPrompt: false,
            sampleGround: () => 0,
            placementZones: [
                { id: 'safe-left', shape: 'anchor', x: 0, z: 0, radius: 0 },
                { id: 'blocked-middle', shape: 'anchor', x: 40, z: 0, radius: 0 },
                { id: 'safe-right', shape: 'anchor', x: 80, z: 0, radius: 0 },
            ],
            avoidanceZones: [{ x: 40, z: 0, radius: 4 }],
        });
        avoiding.setContext({
            userId: 'guest:avoidance', dayKey: '2026-08-23', mapId: 'original-main-map.glb', eligible: true,
        });
        const avoidanceXs = avoiding.getPlacements().map(({ position }) => position.x).sort((a, b) => a - b);
        avoiding.dispose();

        const placementErrors = [];
        const failingRoot = new THREE.Group();
        const failingGround = new HiddenCollectibleManager({
            root: failingRoot,
            showPrompt: false,
            sampleGround: () => Promise.resolve(0),
            onPlacementError: (error) => placementErrors.push(error.code),
        });
        const failedPlacements = failingGround.setContext({
            userId: 'guest:failing-ground',
            dayKey: '2026-08-23',
            mapId: 'original-main-map.glb',
            eligible: true,
        });
        failingGround.dispose();

        const missingGroundRoot = new THREE.Group();
        const missingGround = new HiddenCollectibleManager({
            root: missingGroundRoot,
            showPrompt: false,
            sampleGround: () => null,
        });
        const missingGroundPlacements = missingGround.setContext({
            userId: 'guest:missing-ground',
            dayKey: '2026-08-23',
            mapId: 'original-main-map.glb',
            eligible: true,
        });
        missingGround.dispose();

        let resolveLateCollection;
        const lateRoot = new THREE.Group();
        const lateManager = new HiddenCollectibleManager({
            ...hiddenOptions,
            root: lateRoot,
            onCollect: () => new Promise((resolve) => { resolveLateCollection = resolve; }),
        });
        lateManager.setContext({
            userId: 'guest:late-claim',
            dayKey: '2026-08-23',
            mapId: 'original-main-map.glb',
            eligible: true,
        });
        lateManager.update(0, lateManager.getPlacements()[0].position);
        const lateInteractionPromise = lateManager.interact();
        lateManager.dispose();
        resolveLateCollection(true);
        const disposedInteractionAccepted = await lateInteractionPromise;

        localStorage.removeItem('dairyRewards:v1');
        const fixedTime = new Date('2026-08-23T06:00:00.000Z');
        const boundary = {
            type: 'FeatureCollection',
            metadata: { revision: 'test-boundary-v1' },
            features: [{
                type: 'Feature',
                properties: {},
                geometry: { type: 'Polygon', coordinates: [[[76, 27], [79, 27], [79, 30], [76, 30], [76, 27]]] },
            }],
        };
        const focusReturnButton = document.createElement('button');
        focusReturnButton.textContent = 'Return focus';
        document.body.appendChild(focusReturnButton);
        focusReturnButton.focus();
        const experienceHost = document.createElement('div');
        document.body.appendChild(experienceHost);
        let externalOverlayOpen = false;
        const experience = new RewardExperience({
            boundaryUrl: '/test-boundary.geojson',
            originalMapId: './public/assets/models/environments/original-main-map.glb',
            uiRoot: experienceHost,
            capturesExternalInput: () => externalOverlayOpen,
            clock: () => new Date(fixedTime),
            // Always lands on the wheel's first (lowest-value) segment so the
            // downstream balance total stays deterministic.
            random: () => 0,
            fetchApi: async () => ({ ok: true, json: async () => boundary }),
            geolocation: {
                getCurrentPosition(success) {
                    success({ coords: { longitude: 77.2, latitude: 28.6, accuracy: 18 } });
                },
            },
        });
        await experience.initialize();
        await experience.locationCheckPromise;
        const startupDeliveryAccepted = await experience.handleCityArrival(
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, 0, 0),
            new THREE.Vector3(0, 0, 0),
        );
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const startupOnboardingOpen = experience.ui.onboardingOpen;
        const startupFocusPreserved = document.activeElement === focusReturnButton;
        const startupAccountKind = experience.service.getActiveAccount()?.kind ?? null;
        const dailyClaimPromise = experience.claimDaily();
        for (let attempt = 0; attempt < 100 && !experience.ui.pendingSpin; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 50));
        }
        experience.ui.acknowledgeSpin();
        await dailyClaimPromise;
        const settleClaims = async () => {
            for (let attempt = 0; attempt < 20; attempt += 1) {
                await Promise.resolve();
                await experience.service.writeQueue;
                if (experience.pendingClaims.size === 0) return;
                await new Promise((resolve) => setTimeout(resolve, 0));
            }
            throw new Error('Reward claims did not settle');
        };

        const experienceRoot = new THREE.Group();
        experience.attachOriginalMap({
            root: experienceRoot,
            mapId: './public/assets/models/environments/original-main-map.glb',
            sampleGround: () => 0,
        });
        const integrationHiddenCount = experience.hidden.getPlacements().length;
        const overlayPlacement = experience.hidden.getPlacements()[0];
        experience.hidden.update(0, overlayPlacement.position);
        externalOverlayOpen = true;
        window.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'e', code: 'KeyE', cancelable: true,
        }));
        await Promise.resolve();
        const externalOverlayBlockedHidden = !experience.hidden.getPlacements()[0].collected;
        externalOverlayOpen = false;

        const farmBounds = {
            'Farm 3 (Rice)': { planePos: new THREE.Vector3(10, 0, 10), width: 10, depth: 10 },
            'Farm 4 (Wheat)': { planePos: new THREE.Vector3(30, 0, 10), width: 10, depth: 10 },
            'Farm 4 (Sugarcane)': { planePos: new THREE.Vector3(50, 0, 10), width: 10, depth: 10 },
        };
        let elapsedTime = 0;
        experience.update(0, { playerPosition: new THREE.Vector3(10, 0, 10), farmBounds, elapsedTime });
        experience.markFarmConversation();
        for (const x of [10, 30, 50]) {
            for (let frame = 0; frame < 20; frame += 1) {
                elapsedTime += 0.25;
                experience.update(0.25, {
                    playerPosition: new THREE.Vector3(x, 0, 10), farmBounds, elapsedTime,
                });
            }
        }
        await settleClaims();
        experience.handleFacilityExit('mccInterior', { completedCycles: 1 });
        experience.handleFacilityExit('mppInterior', { packagingComplete: true, completedCrates: 10 });
        experience.handleFacilityExit('coldStorageInterior', { completedWorkerCount: 4, completedDeliveryCycles: 1 });
        const endpoint = new THREE.Vector3(-105, 0.04, -237);
        experience.handleCityArrival(endpoint, endpoint.clone(), endpoint.clone());
        await settleClaims();

        const integrationPlacement = experience.hidden.getPlacements().find((placement) => !placement.collected);
        experience.hidden.update(0, integrationPlacement.position);
        await experience.interactHidden();
        await settleClaims();

        await experience.manageSession();
        const guestManagementStep = experience.ui.getDebugState().onboardingStep;
        const guestManagementAccount = experience.service.getActiveAccount();
        await experience.loginWithContact({ kind: 'phone', contact: '+91 98765 43210' });
        const experienceState = experience.getDebugState();
        const persistedRewardData = localStorage.getItem('dairyRewards:v1');
        experience.dispose();
        experienceHost.remove();
        focusReturnButton.remove();

        const failingValues = new Map();
        let failRewardWrites = false;
        const failingStorage = {
            getItem: (key) => failingValues.get(key) ?? null,
            setItem: (key, value) => {
                if (failRewardWrites) throw new Error('simulated storage failure');
                failingValues.set(key, String(value));
            },
            removeItem: (key) => failingValues.delete(key),
        };
        const failureHost = document.createElement('div');
        document.body.appendChild(failureHost);
        const failureExperience = new RewardExperience({
            boundaryUrl: '/test-boundary.geojson',
            originalMapId: 'original-main-map.glb',
            storage: failingStorage,
            uiRoot: failureHost,
            clock: () => new Date(fixedTime),
            fetchApi: async () => ({ ok: true, json: async () => boundary }),
            geolocation: {
                getCurrentPosition(success) {
                    success({ coords: { longitude: 77.2, latitude: 28.6, accuracy: 18 } });
                },
            },
        });
        await failureExperience.initialize();
        await failureExperience.locationCheckPromise;
        failRewardWrites = true;
        const failedProcessResult = await failureExperience.claimProcess('farm', { completed: true });
        const failedProcessPendingCount = failureExperience.pendingClaims.size;
        const failedProcessToastCount = failureHost.querySelectorAll('.reward-ui__toast').length;
        failureExperience.dispose();
        failureHost.remove();

        return {
            uiBalance,
            uiSessionAction,
            uiIdentityStep,
            contactLoginCalls,
            successfulContactCleared,
            prematureProgressComplete,
            uiDebug,
            manageCalls,
            firstCoordinates,
            secondCoordinates,
            variedCoordinates,
            anchoredLocalXs,
            avoidanceXs,
            spacing,
            redactedHiddenDebug,
            crossFloorInteraction,
            capturedInputCollections,
            preemptedInputCollections,
            interactionAccepted,
            collected,
            hiddenDebug,
            integrationHiddenCount,
            startupOnboardingOpen,
            startupFocusPreserved,
            startupAccountKind,
            startupDeliveryAccepted,
            externalOverlayBlockedHidden,
            failedPlacementCount: failedPlacements.length,
            missingGroundPlacementCount: missingGroundPlacements.length,
            placementErrors,
            disposedInteractionAccepted,
            guestManagementStep,
            guestManagementAccount,
            experienceBalance: experienceState.today.balance,
            experienceAccountKind: experienceState.activeAccount.kind,
            experienceClaims: experienceState.today.claimedTypes,
            hiddenClaimed: experienceState.today.hiddenClaimed,
            eligibilityHasCoordinates: /longitude|latitude|77\.2|28\.6/.test(JSON.stringify(experienceState.eligibility)),
            persistedHasCoordinates: /longitude|latitude|77\.2|28\.6/.test(persistedRewardData),
            failedProcessResult,
            failedProcessPendingCount,
            failedProcessToastCount,
        };
    });

    assert.equal(result.uiBalance, '125 coins');
    assert.equal(result.uiSessionAction, 'Save guest progress');
    assert.equal(result.manageCalls, 1);
    assert.equal(result.uiIdentityStep, 'true', 'guest profile management must open contact/guest identity choices');
    assert.equal(result.contactLoginCalls, 1);
    assert.equal(result.successfulContactCleared, true, 'successful contact login must clear raw contact data from the DOM');
    assert.equal(result.prematureProgressComplete, 'false', 'completed work must remain pending until its exit reward is claimed');
    assert.equal(result.uiDebug.context.daily.multiplier, 2);
    assert.equal(result.firstCoordinates.length, 2, 'exactly two hidden rewards must be placed');
    assert.deepEqual(result.firstCoordinates, result.secondCoordinates, 'placement must be deterministic for identity/day/map');
    assert.notDeepEqual(result.firstCoordinates, result.variedCoordinates, 'different identity/day seeds must vary placement');
    assert.deepEqual(result.anchoredLocalXs, [5, 45], 'world-space anchors must be converted into map-local positions');
    assert.deepEqual(result.avoidanceXs, [0, 80], 'avoidance zones must reject blocked placement anchors');
    assert(result.spacing >= 24, `hidden rewards were only ${result.spacing.toFixed(2)} m apart`);
    assert.equal('position' in result.redactedHiddenDebug.placements[0], false, 'coordinates must be hidden outside debug mode');
    assert.equal('zoneId' in result.redactedHiddenDebug.placements[0], false, 'placement zones must be hidden outside debug mode');
    assert.equal('claimKey' in result.redactedHiddenDebug.placements[0], false, 'claim keys must be hidden outside debug mode');
    assert.equal(result.crossFloorInteraction, false, 'a reward on another floor must not be collectable');
    assert.equal(result.capturedInputCollections, 0, 'reward modal input capture must block the E interaction');
    assert.equal(result.preemptedInputCollections, 0, 'another accepted E interaction must preempt hidden collection');
    assert.equal(result.interactionAccepted, true);
    assert.equal(result.collected.length, 1);
    assert.equal(result.hiddenDebug.placements[0].collected, true);
    assert.equal(result.integrationHiddenCount, 2);
    assert.equal(result.startupOnboardingOpen, false, 'rewards must not open a blocking modal at startup');
    assert.equal(result.startupFocusPreserved, true, 'background reward initialization must preserve gameplay focus');
    assert.equal(result.startupAccountKind, 'guest', 'a device guest should be selected without startup friction');
    assert.equal(result.startupDeliveryAccepted, true, 'reward initialization must not block delivery completion');
    assert.equal(result.externalOverlayBlockedHidden, true, 'other open overlays must block hidden reward input');
    assert.equal(result.failedPlacementCount, 0, 'invalid asynchronous ground samplers must fail closed');
    assert.equal(result.missingGroundPlacementCount, 0, 'missing sampled ground must not fall back to a floating authored height');
    assert(result.placementErrors.includes('placement-failed'));
    assert.equal(result.disposedInteractionAccepted, false, 'disposed scenes must ignore late collection completions');
    assert.equal(result.guestManagementStep, 'identity', 'saving guest progress must keep the contact chooser open');
    assert.equal(result.guestManagementAccount, null, 'profile management must clear the active guest session');
    assert.equal(result.experienceBalance, 630, 'daily, farm, three facilities, delivery, and one hidden reward must total 630');
    assert.equal(result.experienceAccountKind, 'profile', 'guest rewards must merge into the selected contact profile');
    for (const type of ['daily-sign-in', 'farm', 'mcc', 'mpp', 'dc', 'delivery', 'hidden']) {
        assert(result.experienceClaims.includes(type), `integrated experience did not claim ${type}`);
    }
    assert.equal(result.hiddenClaimed, 1);
    assert.equal(result.eligibilityHasCoordinates, false, 'eligibility snapshots must not retain coordinates');
    assert.equal(result.persistedHasCoordinates, false, 'persisted reward data must not retain coordinates');
    assert.equal(result.failedProcessResult, false, 'failed automatic claims must resolve safely');
    assert.equal(result.failedProcessPendingCount, 0, 'failed claims must release their pending latch');
    assert(result.failedProcessToastCount >= 1, 'failed claims must explain the storage problem in the UI');
    assert.equal(failures.length, 0, failures.join('\n'));
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

console.log('Reward UI/integration tests passed.');
