import assert from 'node:assert/strict';
import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { ASSETS } from '../src/config/assets.js';
import { createStaticServer } from './dev-server.mjs';

function readGlbJson(path) {
    const bytes = fs.readFileSync(path);
    const jsonLength = bytes.readUInt32LE(12);
    return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
}

const facilities = [
    {
        id: 'mccInterior',
        core: 'public/assets/models/facilities/mcc_exterior_industrial_core.glb',
        assets: ASSETS.models.facilities.mccInterior,
    },
    {
        id: 'mppInterior',
        core: 'public/assets/models/facilities/mpp_exterior_core.glb',
        assets: ASSETS.models.facilities.mppInterior,
    },
    {
        id: 'coldStorageInterior',
        core: 'public/assets/models/facilities/cold_storage_core.glb',
        assets: ASSETS.models.facilities.coldStorageInterior,
    },
];

for (const facility of facilities) {
    const names = new Set((readGlbJson(facility.core).nodes ?? []).map((node) => node.name));
    const contract = facility.assets.contract;
    assert.equal(contract.exteriorDoorPosition.length, 3, `${facility.id} needs a door-side interaction position`);
    for (const name of contract.hiddenExteriorNames) {
        assert(names.has(name), `${facility.id} vehicle-gate object is missing: ${name}`);
    }
    for (const name of contract.preservedExteriorNames) {
        assert(names.has(name), `${facility.id} pedestrian-gate object is missing: ${name}`);
        assert(!contract.hiddenExteriorNames.includes(name), `${facility.id} must not hide pedestrian gateway ${name}`);
    }
}

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});

let browser;
try {
    const executablePath = [
        process.env.PUPPETEER_EXECUTABLE_PATH,
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/home/lakshay/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome',
    ].find((path) => path && fs.existsSync(path));
    browser = await puppeteer.launch({
        headless: true,
        executablePath,
        timeout: 120_000,
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { FacilityInteriorTransition } = await import('/src/systems/environment/facility-interior.js');
        const labels = {
            mccInterior: 'Milk Collection Center',
            mppInterior: 'Milk Processing Plant',
            coldStorageInterior: 'Distribution Center',
        };
        const interiors = Object.fromEntries(Object.entries(labels).map(([id, facilityLabel]) => [
            id,
            { contract: { facilityLabel } },
        ]));
        const world = new THREE.Group();
        const positions = {
            mccInterior: [0, 0.1, 0],
            mppInterior: [20, 0.1, 0],
            coldStorageInterior: [40, 0.1, 0],
        };
        const markers = {};
        for (const [id, position] of Object.entries(positions)) {
            const marker = new THREE.Object3D();
            marker.position.fromArray(position);
            world.add(marker);
            markers[id] = marker;
        }
        world.updateMatrixWorld(true);

        const transition = new FacilityInteriorTransition({
            scene: new THREE.Group(),
            loader: null,
            interiors,
            enterEnvironment: async () => {},
            exitEnvironment: async () => {},
            placePlayer: () => {},
        });
        const entered = [];
        transition.enter = async (id) => { entered.push(id); transition.setState('interior'); return true; };
        for (const [id, marker] of Object.entries(markers)) transition.watchEntryTrigger(id, marker, marker);

        transition.update(new THREE.Vector3(20, 1, 1.8));
        const entryPrompt = transition.getDebugState().interaction;
        const enteredOnProximity = [...entered];
        const entryAccepted = await transition.interact();

        const exitDoor = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 0.25));
        world.add(exitDoor);
        world.updateMatrixWorld(true);
        let exits = 0;
        transition.state = 'interior';
        transition.activeId = 'mppInterior';
        transition.interior = { exitTrigger: exitDoor, update: () => {}, getDebugState: () => ({}) };
        transition.exit = async () => { exits += 1; transition.setState('exterior'); return true; };
        transition.update(new THREE.Vector3(0, 1, 2));
        const exitPrompt = transition.getDebugState().interaction;
        const exitsOnProximity = exits;
        const exitAccepted = await transition.interact();

        return {
            entryPrompt,
            enteredOnProximity,
            entryAccepted,
            entered,
            exitPrompt,
            exitsOnProximity,
            exitAccepted,
            exits,
        };
    });

    assert.deepEqual(result.enteredOnProximity, [], 'door proximity must not auto-enter');
    assert.equal(result.entryPrompt?.id, 'mppInterior', 'the nearest MPP door should own the prompt');
    assert.equal(result.entryPrompt?.label, 'Enter Milk Processing Plant');
    assert.equal(result.entryAccepted, true);
    assert.deepEqual(result.entered, ['mppInterior'], 'explicit interaction should enter only the selected facility');
    assert.equal(result.exitsOnProximity, 0, 'door proximity must not auto-exit');
    assert.equal(result.exitPrompt?.mode, 'exit');
    assert.equal(result.exitAccepted, true);
    assert.equal(result.exits, 1, 'explicit interaction should exit exactly once');

    console.log('Facility door interaction test passed:', {
        entry: result.entryPrompt.label,
        exit: result.exitPrompt.label,
        vehicleGatesRemoved: facilities.length,
    });
} finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
}
