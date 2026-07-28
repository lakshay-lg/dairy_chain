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
            Object.entries(paths).map(([k, v]) => [
                k,
                typeof v === 'string' ? v.replace(/^\.\//, '/') : v,
            ]),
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

        const inspectMpp = async (requestedTier) => {
            const mpp = new FacilityInterior({
                id: 'mppInterior',
                assets: rebase(ASSETS.models.facilities.mppInterior),
                loader,
                tier: requestedTier,
            });
            scene.add(mpp.group);
            const loaded = await mpp.load();
            if (!loaded) return { loaded: false };

            let visualMeshCount = 0;
            let visualCollidable = 0;
            let embeddedLights = 0;
            let embeddedCameras = 0;
            const materials = new Set();
            const textures = new Set();
            for (const assetRoot of [mpp.core, mpp.visual]) {
                assetRoot.traverse((object) => {
                    if (object.isLight) embeddedLights += 1;
                    if (object.isCamera) embeddedCameras += 1;
                });
            }
            mpp.visual.traverse((object) => {
                if (!object.isMesh) return;
                visualMeshCount += 1;
                if (!object.userData.ignoreCollision) visualCollidable += 1;
                const objectMaterials = Array.isArray(object.material)
                    ? object.material
                    : [object.material];
                for (const material of objectMaterials) {
                    if (!material) continue;
                    materials.add(material);
                    for (const value of Object.values(material)) {
                        if (value?.isTexture) textures.add(value);
                    }
                }
            });

            const spawnPosition = mpp.spawnPosition(new THREE.Vector3());
            const bounds = new THREE.Box3().setFromObject(mpp.group);
            const size = bounds.getSize(new THREE.Vector3());
            const debug = mpp.getDebugState();
            const transform = {
                position: mpp.group.position.toArray(),
                rotation: mpp.group.rotation.toArray().slice(0, 3),
                scale: mpp.group.scale.toArray(),
            };
            const exitTriggerName = mpp.exitTrigger?.name ?? null;
            const visualCollisionNames = [];
            mpp.visual.traverse((object) => {
                if (object.isMesh && !object.userData.ignoreCollision) {
                    visualCollisionNames.push(object.name);
                }
            });

            mpp.dispose();
            return {
                loaded,
                requestedTier,
                debug,
                transform,
                spawnPosition: spawnPosition?.toArray() ?? null,
                exitTriggerName,
                size: size.toArray(),
                visualMeshCount,
                visualCollidable,
                visualCollisionNames,
                embeddedLights,
                embeddedCameras,
                materialCount: materials.size,
                textureCount: textures.size,
                texturesReady: [...textures].every((texture) => {
                    const source = texture.source?.data ?? texture.image;
                    return !source || (source.width > 0 && source.height > 0);
                }),
                disposed: mpp.core === null && mpp.visual === null && !mpp.group.parent,
            };
        };

        // MPP deliberately has no LOD1. High quality gets LOD0; a requested
        // medium tier must resolve to its complete mobile LOD2 alternative.
        const mppHigh = await inspectMpp(0);
        const mppMedium = await inspectMpp(1);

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
            mppHigh,
            mppMedium,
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

    for (const [label, mpp] of [['high', result.mppHigh], ['medium', result.mppMedium]]) {
        check(mpp.loaded === true, `MPP ${label} tier must load`);
        check(mpp.debug.colliderCount === 41, `MPP ${label} must register 41 core colliders, got ${mpp.debug.colliderCount}`);
        check(mpp.debug.interactionCount === 18, `MPP ${label} must register 18 INTERACT_MPP_* anchors, got ${mpp.debug.interactionCount}`);
        check(mpp.debug.focusCount === 5, `MPP ${label} must register 5 FOCUS_MPP_* anchors, got ${mpp.debug.focusCount}`);
        check(mpp.debug.pivotCount === 16, `MPP ${label} must register 16 animation pivots, got ${mpp.debug.pivotCount}`);
        check(mpp.visualMeshCount > 0, `MPP ${label} visual must contain meshes`);
        check(mpp.visualCollidable === 0, `MPP ${label} visual geometry must be non-collidable`);
        check(mpp.exitTriggerName === 'TRIGGER_MPP_INTERIOR_EXIT', `MPP ${label} exit trigger was not resolved`);
        check(mpp.embeddedLights === 0, `MPP ${label} must rely on runtime lighting, found ${mpp.embeddedLights} embedded lights`);
        check(mpp.embeddedCameras === 0, `MPP ${label} must not import authoring cameras, found ${mpp.embeddedCameras}`);
        check(mpp.debug.runtimeLightCount === 2, `MPP ${label} must install its two shadow-free runtime lights, got ${mpp.debug.runtimeLightCount}`);
        check(mpp.materialCount > 0 && mpp.materialCount <= 14, `MPP ${label} material count must stay within the authored cap, got ${mpp.materialCount}`);
        check(mpp.textureCount > 0, `MPP ${label} must load its embedded material atlases`);
        check(mpp.texturesReady === true, `MPP ${label} contains an undecoded material texture`);
        check(mpp.disposed === true, `MPP ${label} must release and detach cleanly`);
        check(
            mpp.transform.position.every((value) => Math.abs(value) < 1e-9)
                && mpp.transform.rotation.every((value) => Math.abs(value) < 1e-9)
                && mpp.transform.scale.every((value) => Math.abs(value - 1) < 1e-9),
            `MPP ${label} must load at its authored metre-scale origin: ${JSON.stringify(mpp.transform)}`,
        );
        check(
            mpp.spawnPosition
                && Math.abs(mpp.spawnPosition[0] - 6.25) < 1e-4
                && Math.abs(mpp.spawnPosition[1] - 0.0625) < 1e-4
                && Math.abs(mpp.spawnPosition[2] - 26.875) < 1e-4,
            `MPP ${label} spawn transform is incorrect: ${JSON.stringify(mpp.spawnPosition)}`,
        );
        check(
            mpp.size[0] > 125 && mpp.size[0] < 140
                && mpp.size[1] > 12 && mpp.size[1] < 16
                && mpp.size[2] > 55 && mpp.size[2] < 65,
            `MPP ${label} bounds do not match the authored 132.5 x 60 x 13.125 m plant: ${JSON.stringify(mpp.size)}`,
        );
    }
    check(result.mppHigh.debug.tier === 0, `MPP high quality should use LOD0, got LOD${result.mppHigh.debug.tier}`);
    check(result.mppHigh.debug.screenCount === 10, `MPP LOD0 should expose 10 SCREEN_MPP_* meshes, got ${result.mppHigh.debug.screenCount}`);
    check(
        result.mppHigh.debug.loadedFiles.some((path) => path.includes('mpp_interior_lod0.glb')),
        `MPP high quality loaded the wrong visual: ${result.mppHigh.debug.loadedFiles.join(', ')}`,
    );
    check(result.mppMedium.debug.requestedTier === 1, 'MPP medium test must exercise requested tier 1');
    check(result.mppMedium.debug.tier === 2, `MPP requested tier 1 must fall back to LOD2, got LOD${result.mppMedium.debug.tier}`);
    check(result.mppMedium.debug.screenCount === 0, `MPP LOD2 intentionally contains no screen meshes, got ${result.mppMedium.debug.screenCount}`);
    check(
        result.mppMedium.debug.loadedFiles.some((path) => path.includes('mpp_interior_lod2.glb')),
        `MPP medium quality must load LOD2: ${result.mppMedium.debug.loadedFiles.join(', ')}`,
    );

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

        // Both facility gates may be streamed at once. Registering MPP must not
        // replace MCC, and crossing the MPP marker must select mppInterior.
        const mppMarker = new THREE.Object3D();
        mppMarker.position.set(-10, 0.1, 5);
        world.add(mppMarker);
        world.updateMatrixWorld(true);
        const enteredIds = [];
        const tMulti = new FacilityInteriorTransition({
            scene: new THREE.Group(), loader: null,
            interiors: {
                mccInterior: { contract: { exteriorReturnAnchor: 'MCC_EXTERIOR_RETURN_MAIN' } },
                mppInterior: { contract: { exteriorReturnAnchor: 'MPP_EXTERIOR_RETURN_MAIN' } },
            },
            enterEnvironment: async () => {}, exitEnvironment: async () => {}, placePlayer: () => {},
        });
        tMulti.enter = async (id) => {
            enteredIds.push(id);
            tMulti.setState('interior');
            return true;
        };
        tMulti.watchEntryTrigger('mccInterior', marker, anchor);
        tMulti.watchEntryTrigger('mppInterior', mppMarker, null);
        out.registeredEntryIds = tMulti.getDebugState().watchingEntryTriggers;
        tMulti.update(P(30, 1, 30));                  // outside both -> arm
        tMulti.update(P(-10, 1, 5));                  // cross MPP gate
        out.enteredIds = enteredIds;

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
    check(
        triggers.registeredEntryIds?.length === 2
            && triggers.registeredEntryIds.includes('mccInterior')
            && triggers.registeredEntryIds.includes('mppInterior'),
        `MCC and MPP entry triggers must coexist, got ${JSON.stringify(triggers.registeredEntryIds)}`,
    );
    check(
        triggers.enteredIds?.length === 1 && triggers.enteredIds[0] === 'mppInterior',
        `crossing the MPP gate must enter mppInterior, got ${JSON.stringify(triggers.enteredIds)}`,
    );

    // --- complete MPP enter/exit lifecycle --------------------------------
    const lifecycle = await page.evaluate(async () => {
        const THREE = await import('three');
        const { GLTFLoader } = await import('https://unpkg.com/three@0.160.0/examples/jsm/loaders/GLTFLoader.js');
        const { FacilityInteriorTransition } = await import('/src/systems/environment/facility-interior.js');
        const { ASSETS } = await import('/src/config/assets.js');

        const rebase = (paths) => Object.fromEntries(
            Object.entries(paths).map(([key, value]) => [
                key,
                typeof value === 'string' ? value.replace(/^\.\//, '/') : value,
            ]),
        );
        const appScene = new THREE.Group();
        const exterior = new THREE.Group();
        exterior.position.set(100, 0, -50);
        appScene.add(exterior);
        const gate = new THREE.Object3D();
        gate.position.set(18, 0.12, 27.3);
        exterior.add(gate);
        const returnAnchor = new THREE.Object3D();
        returnAnchor.position.set(18, 0.12, 30.3);
        exterior.add(returnAnchor);
        exterior.updateMatrixWorld(true);

        let enterCalls = 0;
        let exitCalls = 0;
        let returnedState = null;
        const placedAt = new THREE.Vector3();
        const stateChanges = [];
        const transition = new FacilityInteriorTransition({
            scene: appScene,
            loader: new GLTFLoader(),
            interiors: {
                mppInterior: rebase(ASSETS.models.facilities.mppInterior),
            },
            getQualityTier: () => 1,
            enterEnvironment: async () => {
                enterCalls += 1;
                exterior.removeFromParent();
            },
            exitEnvironment: async (state) => {
                exitCalls += 1;
                returnedState = state;
            },
            placePlayer: (position) => placedAt.copy(position),
            onStateChange: (state) => stateChanges.push(state),
        });
        transition.watchEntryTrigger('mppInterior', gate, returnAnchor);
        const enterOk = await transition.enter('mppInterior');
        const during = transition.getDebugState();
        const childrenDuring = appScene.children.map((child) => child.name);

        let geometryDisposed = false;
        transition.interior?.visual?.traverse((object) => {
            if (geometryDisposed || !object.geometry) return;
            object.geometry.addEventListener('dispose', () => { geometryDisposed = true; });
        });

        const exitOk = await transition.exit();
        const after = transition.getDebugState();
        return {
            enterOk,
            exitOk,
            enterCalls,
            exitCalls,
            returnedState,
            placedAt: placedAt.toArray(),
            stateChanges,
            during,
            after,
            childrenDuring,
            childrenAfter: appScene.children.map((child) => child.name),
            geometryDisposed,
        };
    });

    check(lifecycle.enterOk === true && lifecycle.exitOk === true, 'MPP enter and exit should both complete successfully');
    check(lifecycle.enterCalls === 1 && lifecycle.exitCalls === 1, `MPP environment callbacks should run once each: ${JSON.stringify(lifecycle)}`);
    check(lifecycle.during.activeEnvironment === 'interior:mppInterior', `MPP must become the active environment: ${JSON.stringify(lifecycle.during)}`);
    check(lifecycle.during.interior?.tier === 2, `medium graphics must use MPP LOD2 during the actual transition, got ${lifecycle.during.interior?.tier}`);
    check(lifecycle.childrenDuring.length === 1 && lifecycle.childrenDuring[0] === 'mppInterior_INTERIOR', `exterior must not remain behind the MPP interior: ${JSON.stringify(lifecycle.childrenDuring)}`);
    check(
        lifecycle.placedAt
            && Math.abs(lifecycle.placedAt[0] - 6.25) < 1e-4
            && Math.abs(lifecycle.placedAt[2] - 26.875) < 1e-4,
        `transition must place the player at MPP_INTERIOR_SPAWN_MAIN, got ${JSON.stringify(lifecycle.placedAt)}`,
    );
    check(lifecycle.returnedState?.anchorName === 'MPP_EXTERIOR_RETURN_MAIN', `MPP exit must retain its own return-anchor contract: ${JSON.stringify(lifecycle.returnedState)}`);
    check(
        lifecycle.returnedState?.worldPosition
            && Math.abs(lifecycle.returnedState.worldPosition.x - 118) < 1e-6
            && Math.abs(lifecycle.returnedState.worldPosition.z + 19.7) < 1e-6,
        `MPP return transform must be captured before exterior cleanup: ${JSON.stringify(lifecycle.returnedState?.worldPosition)}`,
    );
    check(lifecycle.after.transitionState === 'exterior' && lifecycle.after.interior === null, `MPP exit must restore exterior state: ${JSON.stringify(lifecycle.after)}`);
    check(lifecycle.childrenAfter.length === 0, `MPP interior group must detach on exit: ${JSON.stringify(lifecycle.childrenAfter)}`);
    check(lifecycle.geometryDisposed === true, 'MPP exit must dispose the active visual geometry');
    check(
        ['entering', 'interior-colliders', 'interior', 'exiting', 'exterior']
            .every((state) => lifecycle.stateChanges.includes(state)),
        `MPP lifecycle did not emit all expected states: ${JSON.stringify(lifecycle.stateChanges)}`,
    );

    console.log('  tier policy:', JSON.stringify(tiers));
    console.log('  triggers:', JSON.stringify(triggers));
    console.log('  MPP lifecycle:', JSON.stringify(lifecycle.stateChanges));
    console.log(`  collider tris: interior=${result.interiorColliderTriangles} appScene=${result.appSceneColliderTriangles} (extra = self-collision the interior path avoids)`);
    console.log('  camera blockers from spawn:', JSON.stringify(result.blockingByDirection));
    console.log(`  interior: ${result.state.colliderCount} colliders, ${result.state.interactionCount} anchors, ${result.state.screenCount} screens, ${result.state.pivotCount} pivots`);
    console.log(`  anchors: ${result.state.interactionNames.slice(0, 6).join(', ')}...`);
    console.log(`  MPP high: ${result.mppHigh.debug.colliderCount} colliders, ${result.mppHigh.visualMeshCount} visual meshes, ${result.mppHigh.debug.screenCount} screens`);
    console.log(`  MPP medium: requested LOD1 -> LOD${result.mppMedium.debug.tier}, ${result.mppMedium.visualMeshCount} visual meshes`);
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

assert.equal(failures.length, 0, `\n- ${failures.join('\n- ')}\n`);
console.log('Facility interior tests passed.');
