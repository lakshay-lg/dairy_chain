import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const mainSource = fs.readFileSync('src/main.js', 'utf8');
assert(mainSource.includes("{ species: 'calf', clearance: 4.5 }"), 'the main pasture must spawn calves');
assert(mainSource.includes('farmLifeDirector.resolvePlayerCollision'), 'farm animals must block the player');
assert(mainSource.includes('farmLifeDirector?.isPlayerNearActivity'), 'farm collision must use a location broad phase');
assert(mainSource.includes("role: 'caretaker'"), 'the grass-farm caretaker must be present');
assert(mainSource.includes("role: 'farm'"), 'the main-farm worker must be present');
assert(mainSource.includes("buildFarmOnPlane('rice', '#7db543', '#c1ad45', farm3Plane"), 'the original rice field must remain intact');
assert(!mainSource.includes("buildFarmOnPlane('pasture'"), 'the rice field must not be replaced by a pasture layer');

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();

const failures = [];
let browser;
try {
    const installedChromium = [
        process.env.PUPPETEER_EXECUTABLE_PATH,
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/home/lakshay/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',
    ].find((path) => path && fs.existsSync(path));
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        executablePath: installedChromium,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { FarmLifeDirector } = await import('/src/systems/gameplay/farm-life.js');

        const root = new THREE.Group();
        const makeFarmer = () => {
            const group = new THREE.Group();
            const shoulder = new THREE.Group();
            shoulder.name = 'ShoulderR';
            const forearm = new THREE.Group();
            forearm.name = 'ForearmR';
            shoulder.add(forearm);
            group.add(shoulder);
            return {
                group,
                clips: {
                    idle: new THREE.AnimationClip('Idle', 1, []),
                    walk: new THREE.AnimationClip('Walk', 1, []),
                },
            };
        };
        const hudMessages = [];
        const completedConversationCallbacks = [];
        const completedConversationEvents = [];
        const onConversationEvent = ({ detail }) => completedConversationEvents.push({
            role: detail.role,
            completedConversationCount: detail.completedConversationCount,
        });
        window.addEventListener('farm:caretaker-conversation-complete', onConversationEvent);
        const hud = {
            show: (title, detail) => hudMessages.push([title, detail]),
            hide() {},
            dispose() {},
        };
        let farmInputCaptured = false;
        const director = new FarmLifeDirector({
            root,
            createFarmer: makeFarmer,
            sampleGround: () => 0,
            transitionAnimal: () => {},
            random: () => 0.5,
            hud,
            onConversationComplete: (detail) => completedConversationCallbacks.push({
                role: detail.role,
                completedConversationCount: detail.completedConversationCount,
            }),
            capturesInput: () => farmInputCaptured,
        });
        director.setHabitat('cowPasture', { type: 'rect', x: 0, z: 0, halfWidth: 10, halfDepth: 8 });
        director.setHabitat('henPen', { type: 'circle', x: 20, z: 0, radius: 4 });
        director.setHabitat('mainFarmWorkerZone', { type: 'circle', x: 28, z: 0, radius: 3 });

        const createAnimal = (species, x, z, rotation = 0) => {
            const mesh = new THREE.Group();
            mesh.position.set(x, 0, z);
            mesh.rotation.y = rotation;
            mesh.userData = {
                state: 'idle',
                stateTimer: 0.15,
                baseMoveSpeed: species === 'hen' ? 0.35 : 0.65,
                moveSpeed: 0,
                targetRotation: rotation,
                isChicken: species === 'hen',
            };
            root.add(mesh);
            const entry = { mesh };
            director.registerAnimal(entry, {
                species,
                habitatId: species === 'hen' ? 'henPen' : 'cowPasture',
            });
            return entry;
        };

        createAnimal('cow', -3, 0, 0);
        createAnimal('cow', 3, 0, Math.PI);
        createAnimal('calf', 0, 3, Math.PI * 0.5);
        createAnimal('hen', 18.5, 0, 0);
        createAnimal('hen', 21.5, 0, Math.PI);
        createAnimal('hen', 20, 2, Math.PI * 0.5);
        director.addFarmer({
            role: 'caretaker',
            position: new THREE.Vector3(-5, 0, -2),
            habitatId: 'cowPasture',
        });
        director.addFarmer({
            role: 'farm',
            position: new THREE.Vector3(28, 0, 0),
            habitatId: 'mainFarmWorkerZone',
        });

        const player = new THREE.Vector3(100, 0, 100);
        const lockedPositions = new Map();
        let pettingFrames = 0;
        let maxTurnStep = 0;
        let minimumAnimalGap = Infinity;
        const previousRotations = director.animals.map((animal) => animal.mesh.rotation.y);

        for (let frame = 0; frame < 7200; frame += 1) {
            director.update(1 / 60, player);
            const debug = director.getDebugState();
            if (!debug.animals.every((animal) => animal.insideHabitat)) {
                return { error: 'animal left habitat', debug };
            }
            director.animals.forEach((animal, index) => {
                const rotation = animal.mesh.rotation.y;
                const step = Math.abs(Math.atan2(
                    Math.sin(rotation - previousRotations[index]),
                    Math.cos(rotation - previousRotations[index]),
                ));
                maxTurnStep = Math.max(maxTurnStep, step);
                previousRotations[index] = rotation;

                if (animal.mesh.userData.pettingLock) {
                    pettingFrames += 1;
                    const previous = lockedPositions.get(animal);
                    if (previous && previous.distanceToSquared(animal.mesh.position) > 1e-9) {
                        return { error: 'petted cow moved', debug };
                    }
                    lockedPositions.set(animal, animal.mesh.position.clone());
                } else {
                    lockedPositions.delete(animal);
                }
            });
            for (let a = 0; a < director.animals.length; a += 1) {
                for (let b = a + 1; b < director.animals.length; b += 1) {
                    const first = director.animals[a];
                    const second = director.animals[b];
                    const gap = first.mesh.position.distanceTo(second.mesh.position) - first.radius - second.radius;
                    minimumAnimalGap = Math.min(minimumAnimalGap, gap);
                }
            }
        }

        const firstCow = director.animals.find((animal) => animal.species === 'cow');
        const previous = {
            x: firstCow.mesh.position.x - 5,
            y: 0,
            z: firstCow.mesh.position.z,
        };
        const current = {
            x: firstCow.mesh.position.x + 5,
            y: 0,
            z: firstCow.mesh.position.z,
        };
        const collision = director.resolvePlayerCollision(current, previous, 0.42);
        const clearance = Math.hypot(
            current.x - firstCow.mesh.position.x,
            current.z - firstCow.mesh.position.z,
        );
        const caretaker = director.farmers.find((farmer) => farmer.role === 'caretaker');
        const nearbyPlayer = caretaker.group.position.clone();
        director.update(1 / 60, nearbyPlayer);
        farmInputCaptured = true;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e', code: 'KeyE' }));
        const modalBlockedConversation = director.getDebugState().conversation.active;
        farmInputCaptured = false;
        director.talkToCaretaker();
        director.update(11, nearbyPlayer);
        const abortedConversationCount = director.getDebugState().completedConversationCount;
        director.update(1 / 60, player);

        director.talkToCaretaker();
        const caretakerBeforeTalk = caretaker.group.position.clone();
        director.update(1, nearbyPlayer);
        const farmerStoppedForConversation = caretakerBeforeTalk.distanceToSquared(caretaker.group.position) < 1e-9
            && caretaker.animation === 'idle';
        for (let line = 0; line < director.dialogue.length; line += 1) director.talkToCaretaker();
        director.advanceConversation();
        const debug = director.getDebugState();
        window.removeEventListener('farm:caretaker-conversation-complete', onConversationEvent);
        director.dispose();

        return {
            debug,
            maxTurnStep,
            minimumAnimalGap,
            pettingFrames,
            collision,
            clearance,
            farmerStoppedForConversation,
            hudMessages,
            abortedConversationCount,
            modalBlockedConversation,
            completedConversationCallbacks,
            completedConversationEvents,
        };
    });

    assert(!result.error, result.error ?? 'farm-life simulation failed');
    assert.deepEqual(result.debug.species, { cow: 2, calf: 1, hen: 3 });
    assert.equal(result.debug.farmers.length, 2, 'both farmers must be active');
    assert(result.debug.animals.every((animal) => animal.insideHabitat), 'all animals must remain bounded');
    assert(result.maxTurnStep <= 1.45 / 60 + 1e-5, `animal turn snapped by ${result.maxTurnStep} radians`);
    assert(result.minimumAnimalGap >= -1e-4, `animals overlapped by ${-result.minimumAnimalGap} metres`);
    assert(result.pettingFrames > 120, 'the caretaker must reach and pet a cow');
    assert(result.collision, 'the player must collide with a cow');
    assert(result.clearance >= 1.34 + 0.42 - 0.02, 'player collision must preserve cow clearance');
    assert(result.farmerStoppedForConversation, 'the caretaker must stop walking while talking');
    assert.equal(result.debug.conversation.active, false, 'the conversation must close after its final line');
    assert.equal(result.debug.conversation.lockedUntilExit, true, 'dialogue must not loop until the player leaves');
    assert.equal(result.abortedConversationCount, 0, 'a dialogue timeout must not count as conversation completion');
    assert.equal(result.modalBlockedConversation, false, 'captured modal input must not start farm interactions');
    assert.equal(result.debug.completedConversationCount, 1, 'deliberately closing the final dialogue line must count exactly once');
    assert.deepEqual(result.completedConversationCallbacks, [{
        role: 'caretaker',
        completedConversationCount: 1,
    }], 'the completion callback must fire exactly once for deliberate completion');
    assert.deepEqual(result.completedConversationEvents, [{
        role: 'caretaker',
        completedConversationCount: 1,
    }], 'the caretaker completion event must mirror the callback exactly once');
    const dialogue = result.debug.dialogue.join(' ').toLowerCase();
    for (const phrase of ['naturally', 'without exploitation', 'natural green fodder', 'health checks', 'grazing']) {
        assert(dialogue.includes(phrase), `caretaker dialogue is missing: ${phrase}`);
    }
    assert(result.hudMessages.some(([title]) => title === 'GRASS-FARM CARETAKER'), 'caretaker dialogue must reach the HUD');
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

if (failures.length > 0) {
    console.error(failures.join('\n'));
    process.exitCode = 1;
} else {
    console.log('Farm-life test passed: bounded herd/flock, smooth turns, separation, petting lock, dialogue, and player collision verified.');
}
