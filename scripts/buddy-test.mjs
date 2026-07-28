import assert from 'node:assert/strict';
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();

let browser;
try {
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
    });

    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { buildWorldCollider } = await import('/src/core/collision.js');
        const { BuddyController } = await import('/src/core/buddy-controller.js');

        const environment = new THREE.Group();
        const ground = new THREE.Mesh(
            new THREE.BoxGeometry(80, 0.2, 80),
            new THREE.MeshBasicMaterial(),
        );
        ground.position.y = -0.1;
        environment.add(ground);
        environment.updateMatrixWorld(true);
        const collider = buildWorldCollider(environment);

        const player = new THREE.Object3D();
        player.position.set(0, 1, 0);
        const buddy = new THREE.Object3D();
        buddy.position.set(8, 1, -8);
        let arrivals = 0;
        const controller = new BuddyController({
            object: buddy,
            target: player,
            getCollider: () => collider,
            settings: {
                followDistance: 2.5,
                sideOffset: 1.15,
                walkSpeed: 4.5,
                runSpeed: 8,
                maxGuideLead: 7,
            },
            onArrive: () => { arrivals += 1; },
        });

        controller.relocateNearTarget();
        for (let frame = 0; frame < 300; frame += 1) {
            player.position.z += 0.025;
            controller.update(1 / 60);
        }
        const followGoal = controller.followPoint(new THREE.Vector3());
        const followError = Math.hypot(buddy.position.x - followGoal.x, buddy.position.z - followGoal.z);

        controller.wait();
        const waitPosition = buddy.position.clone();
        player.position.add(new THREE.Vector3(3, 0, 0));
        for (let frame = 0; frame < 90; frame += 1) controller.update(1 / 60);
        const waitDrift = Math.hypot(buddy.position.x - waitPosition.x, buddy.position.z - waitPosition.z);

        player.position.set(0, 1, 0);
        controller.relocateNearTarget();
        controller.guideTo(new THREE.Vector3(12, 1, 0), { label: 'Test shed' });
        for (let frame = 0; frame < 420; frame += 1) controller.update(1 / 60);
        const guideWaitState = controller.getDebugState();

        for (let frame = 0; frame < 520; frame += 1) {
            player.position.x = Math.min(12, player.position.x + 0.035);
            controller.update(1 / 60);
        }
        const guideArrivalState = controller.getDebugState();

        const beforeTransition = buddy.position.toArray();
        controller.setTransitionState('entering');
        player.position.set(35, 4, 22);
        for (let frame = 0; frame < 60; frame += 1) controller.update(1 / 60);
        const duringTransition = {
            visible: buddy.visible,
            position: buddy.position.toArray(),
        };
        controller.setTransitionState('interior');
        const afterTransition = controller.getDebugState();

        player.position.set(-30, 1, -30);
        controller.follow();
        controller.update(1 / 60);
        const recoveryDistance = Math.hypot(
            buddy.position.x - player.position.x,
            buddy.position.z - player.position.z,
        );

        return {
            colliderTriangles: collider.triCount,
            followError,
            waitDrift,
            guideWaitState,
            guideArrivalState,
            arrivals,
            beforeTransition,
            duringTransition,
            afterTransition,
            recoveryDistance,
        };
    });

    assert.ok(result.colliderTriangles > 0, 'buddy test environment did not build collision');
    assert.ok(result.followError < 0.8, `buddy did not settle into its follow slot (${result.followError})`);
    assert.ok(result.waitDrift < 0.01, `Wait mode drifted ${result.waitDrift}`);
    assert.equal(result.guideWaitState.mode, 'guide', 'buddy abandoned guidance while waiting for the player');
    assert.ok(
        ['waiting-for-player', 'waiting-at-destination'].includes(result.guideWaitState.motionState),
        `buddy did not pause its lead (${result.guideWaitState.motionState})`,
    );
    assert.equal(result.arrivals, 1, 'buddy did not complete guidance when the player arrived');
    assert.equal(result.guideArrivalState.mode, 'follow', 'buddy did not resume follow mode after guidance');
    assert.equal(result.duringTransition.visible, false, 'buddy remained visible during environment teardown');
    assert.deepEqual(
        result.duringTransition.position,
        result.beforeTransition,
        'buddy moved while an environment transition was active',
    );
    assert.equal(result.afterTransition.transitionState, 'interior', 'buddy did not enter interior state');
    assert.equal(result.afterTransition.enabled, true, 'buddy was not restored after entering');
    assert.ok(result.recoveryDistance < 5, `buddy failed long-distance recovery (${result.recoveryDistance})`);

    console.log(
        `Buddy tests passed: follow error ${result.followError.toFixed(2)}m, ` +
        `guide/wait/arrival and interior relocation verified.`,
    );
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

