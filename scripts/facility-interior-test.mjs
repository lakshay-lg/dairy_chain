// Facility-interior integration checks.
//
// Covers what can be verified headlessly: device-tier selection, that the
// interior's colliders come only from the core, that visual meshes never become
// collidable, that the documented anchors/triggers exist, that loading is
// idempotent, and that disposal releases GPU resources rather than just
// dropping references.
//
// Set PUPPETEER_EXECUTABLE_PATH if puppeteer's bundled Chrome is not installed.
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
const check = (condition, message) => { if (!condition) failures.push(message); };

let browser;
try {
    browser = await puppeteer.launch({ headless: true, timeout: 120_000, args: ['--no-sandbox'] });
    const page = await browser.newPage();
    page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
    await page.goto(`http://127.0.0.1:${port}/scripts/fixtures/river-geometry.html`, {
        waitUntil: 'domcontentloaded', timeout: 60_000,
    });

    // --- device tier policy -------------------------------------------------
    const tiers = await page.evaluate(async () => {
        const { selectInteriorTier } = await import('/src/systems/environment/facility-interior.js');
        const original = Object.getOwnPropertyDescriptor(navigator, 'deviceMemory');
        const set = (value) => Object.defineProperty(navigator, 'deviceMemory', { value, configurable: true });
        const out = {};
        for (const memory of [undefined, 8, 4, 3, 2, 1]) {
            set(memory);
            out[String(memory)] = selectInteriorTier();
        }
        if (original) Object.defineProperty(navigator, 'deviceMemory', original);
        return out;
    });
    check(tiers['8'] === 0, `8GB should select tier 0, got ${tiers['8']}`);
    check(tiers['undefined'] === 0, `absent deviceMemory should fall back to tier 0, got ${tiers['undefined']}`);
    check(tiers['4'] === 1, `4GB should select tier 1, got ${tiers['4']}`);
    check(tiers['3'] === 1, `3GB should select tier 1, got ${tiers['3']}`);
    check(tiers['2'] === 2, `2GB should select tier 2, got ${tiers['2']}`);
    check(tiers['1'] === 2, `1GB should select tier 2, got ${tiers['1']}`);

    // --- load, inspect, dispose --------------------------------------------
    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { GLTFLoader } = await import('https://unpkg.com/three@0.160.0/examples/jsm/loaders/GLTFLoader.js');
        const { FacilityInterior } = await import('/src/systems/environment/facility-interior.js');
        const { ASSETS } = await import('/src/config/assets.js');

        const loader = new GLTFLoader();
        // Asset paths are authored relative ('./public/...') because the real
        // app loads them from the page root. This fixture lives deeper, so
        // rebase them onto the origin root for the test only.
        const rebase = (paths) => Object.fromEntries(
            Object.entries(paths).map(([k, v]) => [k, v.replace(/^\.\//, '/')]),
        );
        const scene = new THREE.Group();
        let colliderEvents = 0;

        const interior = new FacilityInterior({
            id: 'mccInterior',
            assets: rebase(ASSETS.models.facilities.mccInterior),
            loader,
            tier: 0,
            onCollidersChanged: () => { colliderEvents += 1; },
        });
        scene.add(interior.group);

        const visibleBeforeLoad = interior.group.visible;
        const ok = await interior.load();
        if (!ok) return { ok: false, loadFailed: true };

        // Every collider must come from the core, and nothing from the visual.
        let visualMeshes = 0;
        let visualCollidable = 0;
        interior.visual.traverse((o) => {
            if (!o.isMesh) return;
            visualMeshes += 1;
            if (!o.userData.ignoreCollision) visualCollidable += 1;
        });
        const collidersInCore = interior.colliders.every((c) => {
            let node = c;
            while (node) { if (node === interior.core) return true; node = node.parent; }
            return false;
        });

        const state = interior.getDebugState();
        const spawn = interior.spawnPosition();

        // Track a geometry to prove disposal actually happened.
        let sampleGeometry = null;
        interior.visual.traverse((o) => { if (!sampleGeometry && o.geometry) sampleGeometry = o.geometry; });
        let disposed = false;
        sampleGeometry.addEventListener('dispose', () => { disposed = true; });

        // --- world collider must come from the interior, never the app scene.
        // The player's own body meshes live on the top-level scene; building
        // from there makes the player collide with itself.
        const { buildWorldCollider } = await import('/src/core/collision.js');
        const fakePlayer = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1));
        fakePlayer.name = 'PlayerBody';
        const appScene = new THREE.Group();
        appScene.add(scene);
        appScene.add(fakePlayer);
        appScene.updateMatrixWorld(true);

        const fromInterior = buildWorldCollider(interior.group);
        const fromAppScene = buildWorldCollider(appScene);
        const colliderTriangles = (c) => (c?.triCount ?? 0);   // buildColliderFromTriangles returns { tris, triCount, ... }

        // --- camera obstacle raycast must find the interior's COLLIDER walls.
        // The follow camera only pulls in when a hit passes isCameraBlockingHit:
        // object.visible && !isInstancedMesh && !userData.ignoreCollision.
        const spawnPoint = interior.spawnPosition(new THREE.Vector3());
        const ray = new THREE.Raycaster();
        const blockingByDirection = [];
        for (const dir of [[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]]) {
            ray.set(new THREE.Vector3(spawnPoint.x, spawnPoint.y + 1.1, spawnPoint.z),
                    new THREE.Vector3(...dir).normalize());
            ray.far = 40;
            const hits = ray.intersectObject(interior.group, true);
            const blocking = hits.find((h) => h.object.visible &&
                !h.object.isInstancedMesh &&
                !h.object.userData.ignoreCollision);
            blockingByDirection.push(blocking ? blocking.object.name : null);
        }

        const parentBefore = interior.group.parent !== null;
        interior.dispose();

        return {
            ok,
            visibleBeforeLoad,
            visibleAfterDispose: interior.group.visible,
            parentBefore,
            parentAfterDispose: interior.group.parent !== null,
            colliderEvents,
            visualMeshes,
            visualCollidable,
            collidersInCore,
            state,
            hasSpawn: spawn !== null,
            geometryDisposed: disposed,
            interiorColliderTriangles: colliderTriangles(fromInterior),
            appSceneColliderTriangles: colliderTriangles(fromAppScene),
            blockingByDirection,
            coreAfterDispose: interior.core,
            interactionsAfterDispose: interior.anchors.size,
        };
    });

    if (result.loadFailed) {
        failures.push('interior.load() failed — the remaining assertions could not run');
    }
    check(result.ok === true, 'interior.load() should resolve true');
    check(result.visibleBeforeLoad === false, 'interior group must stay hidden until load completes');
    check(result.state.ready === true, 'interior should report ready after load');
    check(result.colliderEvents === 1, `onCollidersChanged should fire exactly once, fired ${result.colliderEvents}`);
    check(result.state.colliderCount > 0, 'interior must register COLLIDER_* nodes');
    check(result.collidersInCore === true, 'every collider must come from the interior core');
    check(result.visualMeshes > 0, 'the visual tier should contain meshes');
    check(result.visualCollidable === 0, `visual meshes must never be collidable, ${result.visualCollidable} were`);
    check(result.hasSpawn === true, 'MCC_INTERIOR_SPAWN_MAIN must resolve to a world position');
    check(result.state.interactionCount > 0, 'interaction anchors must be registered');
    check(result.state.screenCount > 0, 'DISPLAY_* screen meshes must be discoverable by name');
    check(result.state.loadedFiles.length === 2, `expected core + one visual tier, got ${result.state.loadedFiles.length}`);
    check(
        result.state.loadedFiles.some((f) => f.includes('mcc_interior_lod0')),
        `tier 0 should load lod0, loaded ${result.state.loadedFiles.join(', ')}`,
    );
    check(
        !result.state.loadedFiles.some((f) => f.includes('lod1') || f.includes('lod2')),
        'exactly one visual tier may be loaded — no distance switching between complete interiors',
    );
    check(
        result.interiorColliderTriangles > 0,
        'building the collider from the interior group must produce collidable triangles',
    );
    check(
        result.appSceneColliderTriangles > result.interiorColliderTriangles,
        'building from the app scene must sweep in extra meshes (the player body) — this is the bug the interior path must avoid',
    );
    const blocked = result.blockingByDirection.filter(Boolean);
    check(
        blocked.length === 4,
        `camera raycast must hit a blocking surface in all 4 directions from spawn, got ${blocked.length}: ${JSON.stringify(result.blockingByDirection)}`,
    );
    check(
        blocked.every((name) => name.startsWith('COLLIDER_')),
        `camera must be blocked by COLLIDER_* volumes, got ${JSON.stringify(blocked)}`,
    );
    check(result.geometryDisposed === true, 'dispose() must release GPU geometry, not just drop references');
    check(result.parentBefore === true && result.parentAfterDispose === false, 'dispose() must detach the interior group');
    check(result.coreAfterDispose === null, 'dispose() must clear the core reference');
    check(result.interactionsAfterDispose === 0, 'dispose() must clear interaction registrations');

    // --- trigger detection --------------------------------------------------
    // MCC_GATE_ENTRY_TRIGGER is an EMPTY marker (no geometry), so Box3
    // containment returns an empty box and can never fire. The exit trigger IS
    // a mesh. Both forms must work, and a trigger must not re-fire until the
    // player has left it — MCC_EXTERIOR_RETURN_MAIN sits only 2.4 units from
    // the entry marker, so without a latch an exit would immediately re-enter.
    const triggers = await page.evaluate(async () => {
        const THREE = await import('three');
        const { FacilityInteriorTransition } = await import('/src/systems/environment/facility-interior.js');

        const world = new THREE.Group();
        const marker = new THREE.Object3D();       // empty, like the real gate
        marker.position.set(6.3, 0.1, 12.8);
        world.add(marker);
        const volume = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
        volume.position.set(0, 1, 0);
        world.add(volume);
        world.updateMatrixWorld(true);

        const t = new FacilityInteriorTransition({
            scene: new THREE.Group(),
            loader: null,
            interiors: {},
            enterEnvironment: async () => {},
            exitEnvironment: async () => {},
            placePlayer: () => {},
        });
        let entries = 0;
        t.enter = async () => { entries += 1; t.setState('interior'); return true; };
        t.watchEntryTrigger('mccInterior', marker);

        const P = (x, y, z) => new THREE.Vector3(x, y, z);
        const out = {};

        // Empty-marker trigger: near must hit, far must not.
        out.boxIsEmptyForMarker = (() => {
            const b = new THREE.Box3().setFromObject(marker);
            return b.isEmpty();
        })();
        out.nearMarker = t.containsPlayer(marker, P(6.3, 1.0, 13.2));
        out.farMarker = t.containsPlayer(marker, P(6.3, 1.0, 16.0));
        out.wrongFloor = t.containsPlayer(marker, P(6.3, 40, 12.8));
        // Mesh volume trigger still uses real containment.
        out.insideVolume = t.containsPlayer(volume, P(0, 1, 0));
        out.outsideVolume = t.containsPlayer(volume, P(9, 1, 9));

        // Latch: starts disarmed, arms once the player is outside, fires once.
        t.update(P(6.3, 1.0, 13.2)); out.firedWhileDisarmed = entries;
        t.update(P(6.3, 1.0, 30.0));                       // leave -> arm
        t.update(P(6.3, 1.0, 13.2)); out.firedAfterArming = entries;
        t.update(P(6.3, 1.0, 13.2)); out.firedOnRepeat = entries;

        // The return position must be captured on the way IN, from the anchor,
        // because the exterior core has not streamed back in by the time the map
        // finishes reloading on exit.
        const anchor = new THREE.Object3D();
        anchor.position.set(6.3, 0.1, 15.2);            // real MCC_EXTERIOR_RETURN_MAIN
        world.add(anchor);
        world.updateMatrixWorld(true);
        const t2 = new FacilityInteriorTransition({
            scene: new THREE.Group(), loader: null, interiors: {},
            enterEnvironment: async () => {}, exitEnvironment: async () => {}, placePlayer: () => {},
        });
        t2.watchEntryTrigger('mccInterior', marker, anchor);
        t2.lastPlayerPosition.set(6.3, 1.0, 12.9);       // standing in the gate
        const captured = t2.captureReturnState('mccInterior');
        out.capturedFromAnchor = captured.worldPosition;
        out.capturedFallback = captured.fallback ?? null;

        // With no anchor available it must still fall back to the gate, never
        // to nothing (which leaves the player at the map's default spawn).
        const t3 = new FacilityInteriorTransition({
            scene: new THREE.Group(), loader: null, interiors: {},
            enterEnvironment: async () => {}, exitEnvironment: async () => {}, placePlayer: () => {},
        });
        t3.watchEntryTrigger('mccInterior', marker, null);
        t3.lastPlayerPosition.set(6.3, 1.0, 12.9);
        const fallback = t3.captureReturnState('mccInterior');
        out.fallbackPosition = fallback.worldPosition;
        out.fallbackReason = fallback.fallback ?? null;

        // Returning at the real MCC_EXTERIOR_RETURN_MAIN offset must not re-enter.
        t.setState('exterior');
        t.update(P(6.3, 1.0, 15.2)); out.reEntryFromReturnAnchor = entries;
        return out;
    });

    check(triggers.boxIsEmptyForMarker === true, 'an empty marker must produce an empty Box3 — the premise of the fallback');
    check(triggers.nearMarker === true, 'point trigger must fire within its radius');
    check(triggers.farMarker === false, 'point trigger must not fire far away');
    check(triggers.wrongFloor === false, 'point trigger must not fire from a different floor');
    check(triggers.insideVolume === true, 'mesh trigger must still use real Box3 containment');
    check(triggers.outsideVolume === false, 'mesh trigger must not fire outside its volume');
    check(triggers.firedWhileDisarmed === 0, 'a trigger must not fire before the player has left it once');
    check(triggers.firedAfterArming === 1, `entering after arming should fire once, fired ${triggers.firedAfterArming}`);
    check(triggers.firedOnRepeat === 1, `staying inside must not re-fire, fired ${triggers.firedOnRepeat}`);
    check(triggers.reEntryFromReturnAnchor === 1, 'landing on the return anchor must not immediately re-enter');
    check(
        triggers.capturedFromAnchor
            && Math.abs(triggers.capturedFromAnchor.x - 6.3) < 1e-6
            && Math.abs(triggers.capturedFromAnchor.z - 15.2) < 1e-6,
        `return position must be captured from MCC_EXTERIOR_RETURN_MAIN, got ${JSON.stringify(triggers.capturedFromAnchor)}`,
    );
    check(triggers.capturedFallback === null, 'capturing from a real anchor must not report a fallback');
    check(
        triggers.fallbackPosition && Math.abs(triggers.fallbackPosition.z - 12.9) < 1e-6,
        `without an anchor the return must fall back to the gate, got ${JSON.stringify(triggers.fallbackPosition)}`,
    );
    check(triggers.fallbackReason === 'player-position', 'the fallback must be reported, not silent');

    console.log('  tier policy:', JSON.stringify(tiers));
    console.log('  triggers:', JSON.stringify(triggers));
    console.log(`  collider tris: interior=${result.interiorColliderTriangles} appScene=${result.appSceneColliderTriangles} (extra = self-collision the interior path avoids)`);
    console.log('  camera blockers from spawn:', JSON.stringify(result.blockingByDirection));
    console.log(`  interior: ${result.state.colliderCount} colliders, ${result.state.interactionCount} anchors, ${result.state.screenCount} screens, ${result.state.pivotCount} pivots`);
    console.log(`  anchors: ${result.state.interactionNames.slice(0, 6).join(', ')}...`);
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

assert.equal(failures.length, 0, `\n- ${failures.join('\n- ')}\n`);
console.log('Facility interior tests passed.');
