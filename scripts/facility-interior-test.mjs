// Facility-interior integration checks.
//
// Covers what can be verified headlessly: each facility loads its one complete
// interior visual, colliders come from the core/explicit visual contracts,
// documented anchors and triggers exist, and disposal releases GPU resources.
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

    // --- load, inspect, dispose --------------------------------------------
    const result = await page.evaluate(async () => {
        const THREE = await import('three');
        const { createGltfLoader } = await import('/src/core/gltf-loader.js');
        const {
            FacilityInterior,
            FacilityInteriorTransition,
        } = await import('/src/systems/environment/facility-interior.js');
        const { ASSETS } = await import('/src/config/assets.js');

        const loader = createGltfLoader();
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
            onCollidersChanged: () => { colliderEvents += 1; },
        });
        scene.add(interior.group);

        const visibleBeforeLoad = interior.group.visible;
        const ok = await interior.load();
        if (!ok) return { ok: false, loadFailed: true };

        // Every collider must come from the core, and nothing from the visual.
        let visualMeshes = 0;
        let visualTriangles = 0;
        let visualCollidable = 0;
        const renderableCoreMeshNames = [];
        interior.core.traverse((o) => {
            if (!o.isMesh) return;
            const materials = Array.isArray(o.material) ? o.material : [o.material];
            if (materials.some((material) => material?.visible !== false)) {
                renderableCoreMeshNames.push(o.name);
            }
        });
        interior.visual.traverse((o) => {
            if (!o.isMesh) return;
            visualMeshes += 1;
            const vertexCount = o.geometry?.index?.count
                ?? o.geometry?.attributes?.position?.count
                ?? 0;
            visualTriangles += vertexCount / 3;
            if (!o.userData.ignoreCollision) visualCollidable += 1;
        });
        const collidersOwnedByInterior = interior.colliders.every((c) => {
            let node = c;
            while (node) {
                if (node === interior.core || node === interior.visual) return true;
                node = node.parent;
            }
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

        const inspectFacility = async (id, assetDefinition) => {
            const facility = new FacilityInterior({
                id,
                assets: rebase(assetDefinition),
                loader,
            });
            scene.add(facility.group);
            const loaded = await facility.load();
            if (!loaded) return { loaded: false };

            let visualMeshCount = 0;
            let visualTriangles = 0;
            let visualCollidable = 0;
            let embeddedLights = 0;
            let embeddedCameras = 0;
            const renderableCoreMeshNames = [];
            const materials = new Set();
            const textures = new Set();
            for (const assetRoot of [facility.core, facility.visual]) {
                assetRoot.traverse((object) => {
                    if (object.isLight) embeddedLights += 1;
                    if (object.isCamera) embeddedCameras += 1;
                });
            }
            facility.visual.traverse((object) => {
                if (!object.isMesh) return;
                visualMeshCount += 1;
                const vertexCount = object.geometry?.index?.count
                    ?? object.geometry?.attributes?.position?.count
                    ?? 0;
                visualTriangles += vertexCount / 3;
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
            facility.core.traverse((object) => {
                if (!object.isMesh) return;
                const objectMaterials = Array.isArray(object.material)
                    ? object.material
                    : [object.material];
                if (objectMaterials.some((material) => material?.visible !== false)) {
                    renderableCoreMeshNames.push(object.name);
                }
            });

            const spawnPosition = facility.spawnPosition(new THREE.Vector3());
            const bounds = new THREE.Box3().setFromObject(facility.group);
            const size = bounds.getSize(new THREE.Vector3());
            const debug = facility.getDebugState();
            const transform = {
                position: facility.group.position.toArray(),
                rotation: facility.group.rotation.toArray().slice(0, 3),
                scale: facility.group.scale.toArray(),
            };
            const exitTriggerName = facility.exitTrigger?.name ?? null;
            const exitTriggerPosition = facility.exitTrigger
                ?.getWorldPosition(new THREE.Vector3())
                ?.toArray() ?? null;
            const visualCollisionNames = [];
            facility.visual.traverse((object) => {
                if (object.isMesh && !object.userData.ignoreCollision) {
                    visualCollisionNames.push(object.name);
                }
            });

            // The MPP cold room is reached through the airlock at z=-10.
            // Probe a player-width corridor through both authored doors, then
            // prove that the destination still has a collidable floor.
            const airlockBlockers = [];
            const roomPassageBlockers = [];
            const exitDoorBlockers = [];
            let coldFloorHit = null;
            let exitTriggerAcceptsGroundedPlayer = null;
            if (id === 'mppInterior') {
                const raycaster = new THREE.Raycaster();
                for (const z of [-10.3, -10, -9.7]) {
                    for (const y of [0.7, 1.7]) {
                        raycaster.set(
                            new THREE.Vector3(-2, y, z),
                            new THREE.Vector3(-1, 0, 0),
                        );
                        raycaster.far = 10;
                        const blocking = raycaster
                            .intersectObject(facility.core, true)
                            .find((hit) => !hit.object.userData.ignoreCollision);
                        if (blocking) airlockBlockers.push(blocking.object.name);
                    }
                }
                raycaster.set(
                    new THREE.Vector3(-10, 4, -10),
                    new THREE.Vector3(0, -1, 0),
                );
                raycaster.far = 8;
                coldFloorHit = raycaster
                    .intersectObject(facility.core, true)
                    .find((hit) => !hit.object.userData.ignoreCollision)
                    ?.object?.name ?? null;
            }
            if (id === 'coldStorageInterior') {
                facility.group.updateMatrixWorld(true);
                const raycaster = new THREE.Raycaster();
                // The authored gate spans z=-4.05..-1.13. Probe three
                // capsule-width lanes at two body heights while crossing the
                // partition from reception (+x) into cold storage (-x).
                for (const z of [-3.05, -2.75, -2.45]) {
                    for (const y of [2.1, 3.1]) {
                        raycaster.set(
                            new THREE.Vector3(3, y, z),
                            new THREE.Vector3(-1, 0, 0),
                        );
                        // Stop just beyond the partition; rack row 6 begins
                        // farther into the cold room and is intentionally solid.
                        raycaster.far = 2.4;
                        const blocking = raycaster
                            .intersectObject(facility.core, true)
                            .find((hit) => !hit.object.userData.ignoreCollision);
                        if (blocking) roomPassageBlockers.push(blocking.object.name);
                    }
                }

                const triggerProbe = new FacilityInteriorTransition({
                    scene: new THREE.Group(),
                    loader: null,
                    interiors: {},
                    enterEnvironment: async () => {},
                    exitEnvironment: async () => {},
                    placePlayer: () => {},
                });
                exitTriggerAcceptsGroundedPlayer = triggerProbe.containsPlayer(
                    facility.exitTrigger,
                    new THREE.Vector3(8, 1.015, 6.05),
                );
                for (const y of [2.1, 3.1]) {
                    raycaster.set(
                        new THREE.Vector3(8, y, 5),
                        new THREE.Vector3(0, 0, 1),
                    );
                    raycaster.far = 2.2;
                    const blocking = raycaster
                        .intersectObject(facility.core, true)
                        .find((hit) => !hit.object.userData.ignoreCollision);
                    if (blocking) exitDoorBlockers.push(blocking.object.name);
                }
            }

            facility.dispose();
            return {
                loaded,
                debug,
                transform,
                spawnPosition: spawnPosition?.toArray() ?? null,
                exitTriggerName,
                exitTriggerPosition,
                size: size.toArray(),
                visualMeshCount,
                visualTriangles,
                visualCollidable,
                visualCollisionNames,
                renderableCoreMeshNames,
                embeddedLights,
                embeddedCameras,
                materialCount: materials.size,
                textureCount: textures.size,
                texturesReady: [...textures].every((texture) => {
                    const source = texture.source?.data ?? texture.image;
                    return !source || (source.width > 0 && source.height > 0);
                }),
                airlockBlockers,
                roomPassageBlockers,
                exitDoorBlockers,
                coldFloorHit,
                exitTriggerAcceptsGroundedPlayer,
                disposed: facility.core === null && facility.visual === null && !facility.group.parent,
            };
        };

        const mccRepeat1 = await inspectFacility(
            'mccInterior',
            ASSETS.models.facilities.mccInterior,
        );
        const mccRepeat2 = await inspectFacility(
            'mccInterior',
            ASSETS.models.facilities.mccInterior,
        );
        const coldInitial = await inspectFacility(
            'coldStorageInterior',
            ASSETS.models.facilities.coldStorageInterior,
        );
        const coldRepeat1 = await inspectFacility(
            'coldStorageInterior',
            ASSETS.models.facilities.coldStorageInterior,
        );
        const coldRepeat2 = await inspectFacility(
            'coldStorageInterior',
            ASSETS.models.facilities.coldStorageInterior,
        );

        // Repeated loads must resolve to the same full visual.
        const mppInitial = await inspectFacility(
            'mppInterior',
            ASSETS.models.facilities.mppInterior,
        );
        const mppRepeat = await inspectFacility(
            'mppInterior',
            ASSETS.models.facilities.mppInterior,
        );

        return {
            ok,
            visibleBeforeLoad,
            visibleAfterDispose: interior.group.visible,
            parentBefore,
            parentAfterDispose: interior.group.parent !== null,
            colliderEvents,
            visualMeshes,
            visualTriangles,
            visualCollidable,
            collidersOwnedByInterior,
            state,
            hasSpawn: spawn !== null,
            geometryDisposed: disposed,
            interiorColliderTriangles: colliderTriangles(fromInterior),
            appSceneColliderTriangles: colliderTriangles(fromAppScene),
            blockingByDirection,
            renderableCoreMeshNames,
            coreAfterDispose: interior.core,
            interactionsAfterDispose: interior.anchors.size,
            mccRepeat1,
            mccRepeat2,
            coldInitial,
            coldRepeat1,
            coldRepeat2,
            mppInitial,
            mppRepeat,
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
    check(result.collidersOwnedByInterior === true, 'every collider must belong to the active interior assets');
    check(result.visualMeshes > 0, 'the full visual should contain meshes');
    check(result.visualTriangles === 62_974, `MCC full visual should contain 62,974 triangles, got ${result.visualTriangles}`);
    check(result.visualCollidable === 2, `MCC must use both current temperature-station primitives, got ${result.visualCollidable}`);
    check(result.hasSpawn === true, 'MCC_INTERIOR_SPAWN_MAIN must resolve to a world position');
    check(result.state.colliderCount === 39, `MCC must register 39 active colliders, including its roof, got ${result.state.colliderCount}`);
    check(result.state.interactionCount === 17, `MCC must register 17 INTERACT_MCC_* anchors, got ${result.state.interactionCount}`);
    check(result.state.screenCount === 9, `MCC visual must expose 9 display/screen meshes, got ${result.state.screenCount}`);
    check(result.state.pivotCount === 11, `MCC must register 11 animation pivots, got ${result.state.pivotCount}`);
    check(result.state.runtimeLightCount === 2, `MCC must install two runtime lights, got ${result.state.runtimeLightCount}`);
    check(
        result.renderableCoreMeshNames.length === 0,
        `MCC core helpers must not render: ${JSON.stringify(result.renderableCoreMeshNames)}`,
    );
    const requiredMccHiddenVisuals = [
        'MCC_LOD0_L_COUNTER_EQUIPMENT_STATIC',
        'MCC_LOD0_L_COUNTER_SAMPLE_PROPS',
        'MCC_LOD0_L_COUNTER_FRONT_BODY_MESH_2',
    ];
    check(
        requiredMccHiddenVisuals.every((name) => result.state.hiddenVisualNames.includes(name)),
        `MCC must hide only its superseded workstation pieces: ${JSON.stringify(result.state.hiddenVisualNames)}`,
    );
    for (const roofName of [
        'MCC_COMPLETE_ROOF',
        'MCC_LOD0_ARCH_UPPER_FLOOR',
        'MCC_LOD0_IOT_ROOM_CEILING',
        'MCC_LOD0_UPPER_MAINTENANCE_RAIL',
    ]) {
        check(
            !result.state.hiddenVisualNames.includes(roofName),
            `${roofName} must be visible with the restored MCC roof`,
        );
    }
    check(
        !result.state.disabledColliderNames.includes('COLLIDER_MCC_COMPLETE_ROOF'),
        'the restored MCC roof collider must be active',
    );
    check(result.state.loadedFiles.length === 2, `expected core + one full visual, got ${result.state.loadedFiles.length}`);
    check(
        result.state.loadedFiles.some((f) => f.includes('mcc_interior.glb')),
        `MCC should load its full visual, loaded ${result.state.loadedFiles.join(', ')}`,
    );
    check(
        !result.state.loadedFiles.some((f) => /_lod[012]\.glb/.test(f)),
        'interior loading must not reference an LOD-suffixed visual',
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

    for (const [label, mcc] of [
        ['repeat-1', result.mccRepeat1],
        ['repeat-2', result.mccRepeat2],
    ]) {
        check(mcc.loaded === true, `MCC ${label} must load`);
        check(mcc.visualTriangles === 62_974, `MCC ${label} must load the full visual, got ${mcc.visualTriangles} triangles`);
        check(mcc.debug.colliderCount === 39, `MCC ${label} must register 39 active colliders, got ${mcc.debug.colliderCount}`);
        check(mcc.debug.interactionCount === 17, `MCC ${label} must register 17 interaction anchors, got ${mcc.debug.interactionCount}`);
        check(mcc.debug.pivotCount === 11, `MCC ${label} must register 11 pivots, got ${mcc.debug.pivotCount}`);
        check(mcc.debug.runtimeLightCount === 2, `MCC ${label} must install two runtime lights, got ${mcc.debug.runtimeLightCount}`);
        check(
            mcc.renderableCoreMeshNames.length === 0,
            `MCC ${label} core helpers must not render: ${JSON.stringify(mcc.renderableCoreMeshNames)}`,
        );
        check(
            !mcc.debug.hiddenVisualNames.includes('MCC_COMPLETE_ROOF'),
            `MCC ${label} must keep its roof visible: ${JSON.stringify(mcc.debug.hiddenVisualNames)}`,
        );
        check(mcc.visualCollidable === 2, `MCC ${label} must use both moved temperature-station primitives, got ${mcc.visualCollidable}`);
        check(
            mcc.spawnPosition
                && Math.abs(mcc.spawnPosition[0] + 2.3) < 1e-4
                && Math.abs(mcc.spawnPosition[1] - 1.6) < 1e-4
                && Math.abs(mcc.spawnPosition[2] + 2.1) < 1e-4,
            `MCC ${label} must use the exact testing-counter spawn: ${JSON.stringify(mcc.spawnPosition)}`,
        );
        check(mcc.disposed === true, `MCC ${label} must release and detach cleanly`);
    }

    for (const [
        label,
        cold,
    ] of [
        ['initial', result.coldInitial],
        ['repeat-1', result.coldRepeat1],
        ['repeat-2', result.coldRepeat2],
    ]) {
        const receptionPassage = cold.debug.openPassages?.find(
            (passage) => passage.id === 'reception-cold-storage-gate',
        );
        const exitPassage = cold.debug.openPassages?.find(
            (passage) => passage.id === 'exterior-exit-dock-03',
        );

        check(cold.loaded === true, `Cold Storage/DC ${label} must load`);
        check(cold.visualTriangles === 269_516, `Cold Storage/DC ${label} must load the full visual, got ${cold.visualTriangles} triangles`);
        check(cold.debug.colliderCount === 24, `Cold Storage/DC ${label} must register 24 colliders, got ${cold.debug.colliderCount}`);
        check(cold.debug.interactionCount === 2, `Cold Storage/DC ${label} must register 2 interaction anchors, got ${cold.debug.interactionCount}`);
        check(cold.debug.pivotCount === 5, `Cold Storage/DC ${label} must register 5 pivots, got ${cold.debug.pivotCount}`);
        check(cold.debug.screenCount === 4, `Cold Storage/DC ${label} should expose 4 screen meshes, got ${cold.debug.screenCount}`);
        check(cold.debug.runtimeLightCount === 2, `Cold Storage/DC ${label} must install two runtime lights, got ${cold.debug.runtimeLightCount}`);
        check(cold.debug.visualEnhancement?.coldAtmosphere === true, `Cold Storage/DC ${label} must install its chilled-room atmosphere`);
        check(cold.debug.visualEnhancement?.particleCount === 92, `Cold Storage/DC ${label} should use 92 subtle frost particles, got ${cold.debug.visualEnhancement?.particleCount}`);
        check(cold.debug.visualEnhancement?.coldLightCount === 2, `Cold Storage/DC ${label} must install two cold-zone lights`);
        check(cold.debug.visualEnhancement?.adjustedMaterialCount >= 4, `Cold Storage/DC ${label} must separate cold panels, floor and refrigeration equipment`);
        check(cold.visualCollidable === 0, `Cold Storage/DC ${label} visual geometry must be non-collidable`);
        check(cold.exitTriggerName === 'TRIGGER_DC_INTERIOR_EXIT', `Cold Storage/DC ${label} exit trigger was not resolved`);
        check(cold.embeddedLights === 0, `Cold Storage/DC ${label} must rely on runtime lighting`);
        check(cold.embeddedCameras === 0, `Cold Storage/DC ${label} must not import authoring cameras`);
        check(cold.disposed === true, `Cold Storage/DC ${label} must release and detach cleanly`);
        check(cold.debug.openPassages?.length === 2, `Cold Storage/DC ${label} must configure its internal gate and exterior exit`);
        check(
            receptionPassage?.disabledColliderNames?.length === 2,
            `Cold Storage/DC ${label} must disable the gate and solid front partition: ${JSON.stringify(cold.debug.openPassages)}`,
        );
        check(
            receptionPassage?.replacementColliderNames?.length === 2,
            `Cold Storage/DC ${label} must rebuild the partition around the door opening: ${JSON.stringify(cold.debug.openPassages)}`,
        );
        check(
            receptionPassage?.hiddenVisualNames?.length === 9,
            `Cold Storage/DC ${label} must hide its closed gate/partition geometry: ${JSON.stringify(cold.debug.openPassages)}`,
        );
        check(
            exitPassage?.disabledColliderNames?.length === 1,
            `Cold Storage/DC ${label} must disable the Dock 03 door collider: ${JSON.stringify(cold.debug.openPassages)}`,
        );
        check(
            exitPassage?.hiddenVisualNames?.length === 1,
            `Cold Storage/DC ${label} must hide the closed Dock 03 door: ${JSON.stringify(cold.debug.openPassages)}`,
        );
        check(
            cold.roomPassageBlockers.length === 0,
            `Cold Storage/DC ${label} reception-to-cold-room opening must be clear, blocked by ${JSON.stringify(cold.roomPassageBlockers)}`,
        );
        check(
            cold.exitDoorBlockers.length === 0,
            `Cold Storage/DC ${label} Dock 03 exit must be clear, blocked by ${JSON.stringify(cold.exitDoorBlockers)}`,
        );
        check(
            cold.exitTriggerAcceptsGroundedPlayer === true,
            `Cold Storage/DC ${label} exit trigger must overlap the grounded player capsule`,
        );
        check(
            cold.exitTriggerPosition
                && Math.abs(cold.exitTriggerPosition[0] - 8) < 1e-4
                && Math.abs(cold.exitTriggerPosition[1] - 2.25) < 1e-4
                && Math.abs(cold.exitTriggerPosition[2] - 6.05) < 1e-4,
            `Cold Storage/DC ${label} exit trigger must align with Dock 03: ${JSON.stringify(cold.exitTriggerPosition)}`,
        );
        check(
            cold.spawnPosition
                && Math.abs(cold.spawnPosition[0] - 11.5) < 1e-4
                && Math.abs(cold.spawnPosition[1] - 2.2) < 1e-4
                && Math.abs(cold.spawnPosition[2] + 2.4) < 1e-4,
            `Cold Storage/DC ${label} spawn transform is incorrect: ${JSON.stringify(cold.spawnPosition)}`,
        );
        check(
            cold.debug.loadedFiles.some((path) => path.includes('cold_storage_dc_interior.glb')),
            `Cold Storage/DC ${label} loaded the wrong visual: ${cold.debug.loadedFiles.join(', ')}`,
        );
    }

    for (const [label, mpp] of [['initial', result.mppInitial], ['repeat', result.mppRepeat]]) {
        check(mpp.loaded === true, `MPP ${label} must load`);
        check(mpp.debug.colliderCount === 41, `MPP ${label} must register 41 active colliders, got ${mpp.debug.colliderCount}`);
        check(mpp.debug.interactionCount === 29, `MPP ${label} must register 29 INTERACT_MPP_* anchors, got ${mpp.debug.interactionCount}`);
        check(mpp.debug.focusCount === 5, `MPP ${label} must register 5 FOCUS_MPP_* anchors, got ${mpp.debug.focusCount}`);
        check(mpp.debug.pivotCount === 14, `MPP ${label} must register 14 animation pivots, got ${mpp.debug.pivotCount}`);
        check(mpp.visualMeshCount > 0, `MPP ${label} visual must contain meshes`);
        check(mpp.visualCollidable === 4, `MPP ${label} must expose its four explicit visual collider batches`);
        check(mpp.exitTriggerName === 'COLLIDER_MPP_RAW_RECEIVING_DOOR', `MPP ${label} exit trigger was not resolved`);
        check(mpp.embeddedLights === 0, `MPP ${label} must rely on runtime lighting, found ${mpp.embeddedLights} embedded lights`);
        check(mpp.embeddedCameras === 0, `MPP ${label} must not import authoring cameras, found ${mpp.embeddedCameras}`);
        check(mpp.debug.runtimeLightCount === 2, `MPP ${label} must install its two shadow-free runtime lights, got ${mpp.debug.runtimeLightCount}`);
        check(mpp.debug.visualEnhancement?.coldAtmosphere === true, `MPP ${label} must install its cold-room atmosphere`);
        check(mpp.debug.visualEnhancement?.particleCount === 132, `MPP ${label} should use 132 subtle frost particles, got ${mpp.debug.visualEnhancement?.particleCount}`);
        check(mpp.debug.visualEnhancement?.coldLightCount === 2, `MPP ${label} must install two cold-room lights`);
        check(mpp.debug.visualEnhancement?.adjustedMaterialCount >= 9, `MPP ${label} must apply the wall/equipment contrast palette`);
        check(
            mpp.debug.visualEnhancement?.adjustedMaterialNames?.includes('MPP_MAT_YardConcrete')
                && mpp.debug.visualEnhancement?.adjustedMaterialNames?.includes('MPP_MAT_EquipmentSteel')
                && mpp.debug.visualEnhancement?.adjustedMaterialNames?.includes('MPP_MAT_DarkMetal'),
            `MPP ${label} must distinguish architecture, stainless equipment and dark machinery`,
        );
        check(mpp.materialCount > 0 && mpp.materialCount <= 31, `MPP ${label} material count must stay within the authored cap, got ${mpp.materialCount}`);
        check(mpp.textureCount > 0, `MPP ${label} must load its embedded material atlases`);
        check(mpp.texturesReady === true, `MPP ${label} contains an undecoded material texture`);
        check(mpp.disposed === true, `MPP ${label} must release and detach cleanly`);
        check(mpp.debug.openPassages?.length === 1, `MPP ${label} must configure its cold-room airlock passage`);
        check(
            mpp.debug.openPassages?.[0]?.disabledColliderNames?.length === 2,
            `MPP ${label} must disable both airlock door colliders: ${JSON.stringify(mpp.debug.openPassages)}`,
        );
        check(
            mpp.airlockBlockers.length === 0,
            `MPP ${label} cold-room airlock must have a player-width clear path, blocked by ${JSON.stringify(mpp.airlockBlockers)}`,
        );
        check(
            mpp.coldFloorHit === 'COLLIDER_MPP_COLD_FLOOR',
            `MPP ${label} cold room must retain a walkable floor, hit ${mpp.coldFloorHit}`,
        );
        check(
            mpp.transform.position.every((value) => Math.abs(value) < 1e-9)
                && mpp.transform.rotation.every((value) => Math.abs(value) < 1e-9)
                && mpp.transform.scale.every((value) => Math.abs(value - 1) < 1e-9),
            `MPP ${label} must load at its authored metre-scale origin: ${JSON.stringify(mpp.transform)}`,
        );
        check(
            mpp.spawnPosition
                && Math.abs(mpp.spawnPosition[0] - 59.7) < 1e-4
                && Math.abs(mpp.spawnPosition[1] - 1) < 1e-4
                && Math.abs(mpp.spawnPosition[2] - 16.7) < 1e-4,
            `MPP ${label} spawn transform is incorrect: ${JSON.stringify(mpp.spawnPosition)}`,
        );
        check(
            mpp.size[0] > 125 && mpp.size[0] < 140
                && mpp.size[1] > 17 && mpp.size[1] < 20
                && mpp.size[2] > 60 && mpp.size[2] < 65,
            `MPP ${label} bounds do not match the authored 132.5 x 60 x 13.125 m plant: ${JSON.stringify(mpp.size)}`,
        );
    }
    check(result.mppInitial.visualTriangles === 391_854, `MPP full visual should contain 391,854 triangles, got ${result.mppInitial.visualTriangles}`);
    check(result.mppInitial.debug.screenCount === 9, `MPP full visual should expose 9 SCREEN_MPP_* meshes, got ${result.mppInitial.debug.screenCount}`);
    check(
        result.mppInitial.debug.openPassages?.[0]?.hiddenVisualNames?.length === 1,
        `MPP visual must hide its remaining authored airlock leaf: ${JSON.stringify(result.mppInitial.debug.openPassages)}`,
    );
    check(
        result.mppInitial.debug.loadedFiles.some((path) => path.includes('mpp_interior.glb')),
        `MPP loaded the wrong visual: ${result.mppInitial.debug.loadedFiles.join(', ')}`,
    );
    check(result.mppRepeat.visualTriangles === 391_854, `MPP repeated load should use the same full visual, got ${result.mppRepeat.visualTriangles}`);
    check(result.mppRepeat.debug.screenCount === 9, `MPP repeated load should expose 9 screen meshes, got ${result.mppRepeat.debug.screenCount}`);
    check(
        result.mppRepeat.debug.openPassages?.[0]?.hiddenVisualNames?.length === 1,
        `MPP repeated load must hide its remaining authored airlock leaf: ${JSON.stringify(result.mppRepeat.debug.openPassages)}`,
    );
    check(
        result.mppRepeat.debug.loadedFiles.some((path) => path.includes('mpp_interior.glb')),
        `MPP repeated load must use the one full visual: ${result.mppRepeat.debug.loadedFiles.join(', ')}`,
    );

    // --- explicit door interaction -----------------------------------------
    // Proximity to either an empty exterior marker or a mesh interior door may
    // show a prompt, but must never transition until interact() (the E key path)
    // is called.
    const triggers = await page.evaluate(async () => {
        const THREE = await import('three');
        const { FacilityInteriorTransition } = await import('/src/systems/environment/facility-interior.js');

        const world = new THREE.Group();
        const marker = new THREE.Object3D();       // empty, like a real door marker
        marker.position.set(6.3, 0.1, 12.8);
        world.add(marker);
        const volume = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2));
        volume.position.set(0, 1, 0);
        world.add(volume);
        world.updateMatrixWorld(true);

        const t = new FacilityInteriorTransition({
            scene: new THREE.Group(),
            loader: null,
            interiors: { mccInterior: { contract: { facilityLabel: 'Milk Collection Center' } } },
            enterEnvironment: async () => {},
            exitEnvironment: async () => {},
            placePlayer: () => {},
        });
        let entries = 0;
        t.enter = async () => { entries += 1; t.setState('interior'); return true; };
        t.watchEntryTrigger('mccInterior', marker);

        const P = (x, y, z) => new THREE.Vector3(x, y, z);
        const out = {};

        // Empty-marker interaction: near must hit, far must not.
        out.boxIsEmptyForMarker = (() => {
            const b = new THREE.Box3().setFromObject(marker);
            return b.isEmpty();
        })();
        out.nearMarker = t.containsPlayer(marker, P(6.3, 1.0, 13.2));
        out.farMarker = t.containsPlayer(marker, P(6.3, 1.0, 16.0));
        out.wrongFloor = t.containsPlayer(marker, P(6.3, 40, 12.8));
        out.nearDoorMarker = t.isNearDoor(marker, P(6.3, 1.0, 14.9));
        // Mesh volume trigger still uses real containment.
        out.insideVolume = t.containsPlayer(volume, P(0, 1, 0));
        out.outsideVolume = t.containsPlayer(volume, P(9, 1, 9));

        t.update(P(6.3, 1.0, 13.2));
        out.entriesOnProximity = entries;
        out.entryPrompt = t.getDebugState().interaction;
        out.entryInteractResult = await t.interact();
        out.entriesAfterInteraction = entries;
        out.repeatInteractResult = await t.interact();
        out.entriesAfterRepeat = entries;

        const tExit = new FacilityInteriorTransition({
            scene: new THREE.Group(), loader: null,
            interiors: { mccInterior: { contract: { facilityLabel: 'Milk Collection Center' } } },
            enterEnvironment: async () => {}, exitEnvironment: async () => {}, placePlayer: () => {},
        });
        let exits = 0;
        tExit.state = 'interior';
        tExit.activeId = 'mccInterior';
        tExit.interior = { exitTrigger: volume, update: () => {}, getDebugState: () => ({}) };
        tExit.exit = async () => { exits += 1; tExit.setState('exterior'); return true; };
        tExit.update(P(2.5, 1, 0));
        out.exitsOnProximity = exits;
        out.exitPrompt = tExit.getDebugState().interaction;
        out.exitInteractResult = await tExit.interact();
        out.exitsAfterInteraction = exits;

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
        t2.lastPlayerPosition.set(6.3, 1.0, 12.9);       // standing at the door
        const captured = t2.captureReturnState('mccInterior');
        out.capturedFromAnchor = captured.worldPosition;
        out.capturedFallback = captured.fallback ?? null;

        // With no anchor available it must still fall back to the door, never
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

        // All three building doors may be registered at once. Proximity selects
        // one prompt, and only explicit interaction enters the matching facility.
        const mppMarker = new THREE.Object3D();
        mppMarker.position.set(-10, 0.1, 5);
        world.add(mppMarker);
        const coldMarker = new THREE.Object3D();
        coldMarker.position.set(15, 0.1, -8);
        world.add(coldMarker);
        world.updateMatrixWorld(true);
        const enteredIds = [];
        const tMulti = new FacilityInteriorTransition({
            scene: new THREE.Group(), loader: null,
            interiors: {
                mccInterior: { contract: { exteriorReturnAnchor: 'MCC_EXTERIOR_RETURN_MAIN' } },
                mppInterior: { contract: { exteriorReturnAnchor: 'MPP_EXTERIOR_RETURN_MAIN' } },
                coldStorageInterior: { contract: { exteriorReturnAnchor: 'COLD_STORAGE_EXTERIOR_RETURN_MAIN' } },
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
        tMulti.watchEntryTrigger('coldStorageInterior', coldMarker, null);
        out.registeredEntryIds = tMulti.getDebugState().watchingEntryTriggers;
        tMulti.update(P(-10, 1, 5));
        out.enteredBeforeInteraction = [...enteredIds];
        out.multiPrompt = tMulti.getDebugState().interaction;
        await tMulti.interact();
        out.enteredIds = enteredIds;

        // Returning beside the same door may show the prompt, but cannot re-enter.
        t.setState('exterior');
        t.update(P(6.3, 1.0, 12.8));
        out.reEntryFromReturnAnchor = entries;
        out.returnPrompt = t.getDebugState().interaction;
        return out;
    });

    check(triggers.boxIsEmptyForMarker === true, 'an empty marker must produce an empty Box3 — the premise of the fallback');
    check(triggers.nearMarker === true, 'point trigger must fire within its radius');
    check(triggers.farMarker === false, 'point trigger must not fire far away');
    check(triggers.wrongFloor === false, 'point trigger must not fire from a different floor');
    check(triggers.nearDoorMarker === true, 'door proximity should be broader than physical collision');
    check(triggers.insideVolume === true, 'mesh trigger must still use real Box3 containment');
    check(triggers.outsideVolume === false, 'mesh trigger must not fire outside its volume');
    check(triggers.entriesOnProximity === 0, 'standing near an exterior door must not auto-enter');
    check(triggers.entryPrompt?.mode === 'enter', `exterior proximity should show an enter prompt: ${JSON.stringify(triggers.entryPrompt)}`);
    check(triggers.entryInteractResult === true && triggers.entriesAfterInteraction === 1, 'pressing E should enter exactly once');
    check(triggers.repeatInteractResult === false && triggers.entriesAfterRepeat === 1, 'E without an active prompt must do nothing');
    check(triggers.exitsOnProximity === 0, 'standing near an interior door must not auto-exit');
    check(triggers.exitPrompt?.mode === 'exit', `interior proximity should show an exit prompt: ${JSON.stringify(triggers.exitPrompt)}`);
    check(triggers.exitInteractResult === true && triggers.exitsAfterInteraction === 1, 'pressing E should exit exactly once');
    check(triggers.reEntryFromReturnAnchor === 1, 'landing on the return anchor must not immediately re-enter');
    check(triggers.returnPrompt?.mode === 'enter', 'returning beside the door may offer entry without forcing it');
    check(
        triggers.capturedFromAnchor
            && Math.abs(triggers.capturedFromAnchor.x - 6.3) < 1e-6
            && Math.abs(triggers.capturedFromAnchor.z - 15.2) < 1e-6,
        `return position must be captured from MCC_EXTERIOR_RETURN_MAIN, got ${JSON.stringify(triggers.capturedFromAnchor)}`,
    );
    check(triggers.capturedFallback === null, 'capturing from a real anchor must not report a fallback');
    check(
        triggers.fallbackPosition && Math.abs(triggers.fallbackPosition.z - 12.9) < 1e-6,
        `without an anchor the return must fall back to the door, got ${JSON.stringify(triggers.fallbackPosition)}`,
    );
    check(triggers.fallbackReason === 'player-position', 'the fallback must be reported, not silent');
    check(
        triggers.registeredEntryIds?.length === 3
            && triggers.registeredEntryIds.includes('mccInterior')
            && triggers.registeredEntryIds.includes('mppInterior')
            && triggers.registeredEntryIds.includes('coldStorageInterior'),
        `MCC, MPP, and Cold Storage/DC entry triggers must coexist, got ${JSON.stringify(triggers.registeredEntryIds)}`,
    );
    check(
        triggers.enteredBeforeInteraction?.length === 0,
        `door proximity must not enter before E, got ${JSON.stringify(triggers.enteredBeforeInteraction)}`,
    );
    check(
        triggers.multiPrompt?.id === 'mppInterior',
        `the MPP door must select the MPP prompt, got ${JSON.stringify(triggers.multiPrompt)}`,
    );
    check(
        triggers.enteredIds?.length === 1 && triggers.enteredIds[0] === 'mppInterior',
        `interacting at the MPP door must enter mppInterior, got ${JSON.stringify(triggers.enteredIds)}`,
    );

    // --- complete MPP enter/exit lifecycle --------------------------------
    const lifecycle = await page.evaluate(async () => {
        const { createGltfLoader } = await import('/src/core/gltf-loader.js');
        // Isolate the requested graphics-profile floor from the headless
        // browser's host-dependent deviceMemory report.
        Object.defineProperty(navigator, 'deviceMemory', { value: 8, configurable: true });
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
            loader: createGltfLoader(),
            interiors: {
                mppInterior: rebase(ASSETS.models.facilities.mppInterior),
            },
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
    check(
        lifecycle.during.interior?.loadedFiles?.some((path) => path.includes('mpp_interior.glb')),
        `MPP transition must load its full visual: ${JSON.stringify(lifecycle.during.interior?.loadedFiles)}`,
    );
    check(lifecycle.childrenDuring.length === 1 && lifecycle.childrenDuring[0] === 'mppInterior_INTERIOR', `exterior must not remain behind the MPP interior: ${JSON.stringify(lifecycle.childrenDuring)}`);
    check(
        lifecycle.placedAt
            && Math.abs(lifecycle.placedAt[0] - 59.7) < 1e-4
            && Math.abs(lifecycle.placedAt[1] - 1) < 1e-4
            && Math.abs(lifecycle.placedAt[2] - 16.7) < 1e-4,
        `transition must place the player at the MPP raw-receiving entry, got ${JSON.stringify(lifecycle.placedAt)}`,
    );
    check(lifecycle.returnedState?.anchorName === 'MPP_EXTERIOR_RETURN_MAIN', `MPP exit must retain its own return-anchor contract: ${JSON.stringify(lifecycle.returnedState)}`);
    check(
        lifecycle.returnedState?.worldPosition
            && Math.abs(lifecycle.returnedState.worldPosition.x + 134.1) < 1e-6
            && Math.abs(lifecycle.returnedState.worldPosition.y - 1) < 1e-6
            && Math.abs(lifecycle.returnedState.worldPosition.z + 15.4) < 1e-6,
        `MPP must use its exact configured exterior exit: ${JSON.stringify(lifecycle.returnedState?.worldPosition)}`,
    );
    check(lifecycle.after.transitionState === 'exterior' && lifecycle.after.interior === null, `MPP exit must restore exterior state: ${JSON.stringify(lifecycle.after)}`);
    check(lifecycle.childrenAfter.length === 0, `MPP interior group must detach on exit: ${JSON.stringify(lifecycle.childrenAfter)}`);
    check(lifecycle.geometryDisposed === true, 'MPP exit must dispose the active visual geometry');
    check(
        ['entering', 'interior-colliders', 'interior', 'exiting', 'exterior']
            .every((state) => lifecycle.stateChanges.includes(state)),
        `MPP lifecycle did not emit all expected states: ${JSON.stringify(lifecycle.stateChanges)}`,
    );

    // --- complete Cold Storage/DC enter/exit lifecycle ---------------------
    const coldLifecycle = await page.evaluate(async () => {
        const { createGltfLoader } = await import('/src/core/gltf-loader.js');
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
        exterior.position.set(20, 0, 40);
        appScene.add(exterior);
        const gate = new THREE.Object3D();
        gate.position.set(12.8, 0.12, 18.8);
        exterior.add(gate);
        const returnAnchor = new THREE.Object3D();
        returnAnchor.position.set(12.8, 0.12, 21.7);
        exterior.add(returnAnchor);
        exterior.updateMatrixWorld(true);

        let enterCalls = 0;
        let exitCalls = 0;
        let returnedState = null;
        const placedAt = new THREE.Vector3();
        const stateChanges = [];
        const transition = new FacilityInteriorTransition({
            scene: appScene,
            loader: createGltfLoader(),
            interiors: {
                coldStorageInterior: rebase(ASSETS.models.facilities.coldStorageInterior),
            },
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
        transition.watchEntryTrigger('coldStorageInterior', gate, returnAnchor);
        const enterOk = await transition.enter('coldStorageInterior');
        const during = transition.getDebugState();
        const childrenDuring = appScene.children.map((child) => child.name);

        let geometryDisposed = false;
        transition.interior?.visual?.traverse((object) => {
            if (geometryDisposed || !object.geometry) return;
            object.geometry.addEventListener('dispose', () => { geometryDisposed = true; });
        });

        // Exercise the real gameplay path: walking near the door only exposes
        // the prompt; the explicit interaction performs the exit.
        transition.update(new THREE.Vector3(8, 2.215, 4.25));
        transition.update(new THREE.Vector3(8, 2.215, 6.05));
        const stateBeforeExitInteraction = transition.getDebugState().transitionState;
        const exitPrompt = transition.getDebugState().interaction;
        const exitPromise = transition.interact();
        const stateImmediatelyAfterExitInteraction = transition.getDebugState().transitionState;
        const exitInteractionAccepted = await exitPromise;
        for (let attempt = 0; attempt < 50 && transition.state !== 'exterior'; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
        const after = transition.getDebugState();
        const exitOk = after.transitionState === 'exterior';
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
            stateBeforeExitInteraction,
            exitPrompt,
            exitInteractionAccepted,
            stateImmediatelyAfterExitInteraction,
        };
    });

    check(coldLifecycle.enterOk === true && coldLifecycle.exitOk === true, 'Cold Storage/DC enter and exit should both complete successfully');
    check(
        coldLifecycle.enterCalls === 1 && coldLifecycle.exitCalls === 1,
        `Cold Storage/DC environment callbacks should run once each: ${JSON.stringify(coldLifecycle)}`,
    );
    check(
        coldLifecycle.during.activeEnvironment === 'interior:coldStorageInterior',
        `Cold Storage/DC must become the active environment: ${JSON.stringify(coldLifecycle.during)}`,
    );
    check(
        coldLifecycle.during.interior?.loadedFiles?.some((path) => path.includes('cold_storage_dc_interior.glb')),
        `Cold Storage/DC transition must load its full visual: ${JSON.stringify(coldLifecycle.during.interior?.loadedFiles)}`,
    );
    check(
        coldLifecycle.childrenDuring.length === 1
            && coldLifecycle.childrenDuring[0] === 'coldStorageInterior_INTERIOR',
        `exterior must not remain behind the Cold Storage/DC interior: ${JSON.stringify(coldLifecycle.childrenDuring)}`,
    );
    check(
        coldLifecycle.placedAt
            && Math.abs(coldLifecycle.placedAt[0] - 11.5) < 1e-4
            && Math.abs(coldLifecycle.placedAt[1] - 2.2) < 1e-4
            && Math.abs(coldLifecycle.placedAt[2] + 2.4) < 1e-4,
        `transition must place the player at DC_INTERIOR_SPAWN_MAIN, got ${JSON.stringify(coldLifecycle.placedAt)}`,
    );
    check(
        coldLifecycle.stateBeforeExitInteraction === 'interior',
        'walking into the Cold Storage/DC door area must not auto-exit',
    );
    check(
        coldLifecycle.exitPrompt?.mode === 'exit' && coldLifecycle.exitInteractionAccepted === true,
        `the Cold Storage/DC door must offer and accept an explicit exit: ${JSON.stringify(coldLifecycle.exitPrompt)}`,
    );
    check(
        coldLifecycle.stateImmediatelyAfterExitInteraction === 'exiting',
        `pressing E at the Cold Storage/DC door must start exit, got ${coldLifecycle.stateImmediatelyAfterExitInteraction}`,
    );
    check(
        coldLifecycle.returnedState?.anchorName === 'COLD_STORAGE_EXTERIOR_RETURN_MAIN',
        `Cold Storage/DC exit must retain its return-anchor contract: ${JSON.stringify(coldLifecycle.returnedState)}`,
    );
    check(
        coldLifecycle.returnedState?.worldPosition
            && Math.abs(coldLifecycle.returnedState.worldPosition.x + 226.3) < 1e-6
            && Math.abs(coldLifecycle.returnedState.worldPosition.y - 1.1) < 1e-6
            && Math.abs(coldLifecycle.returnedState.worldPosition.z + 152.1) < 1e-6,
        `Cold Storage/DC must use its exact configured exterior exit: ${JSON.stringify(coldLifecycle.returnedState?.worldPosition)}`,
    );
    check(
        coldLifecycle.after.transitionState === 'exterior' && coldLifecycle.after.interior === null,
        `Cold Storage/DC exit must restore exterior state: ${JSON.stringify(coldLifecycle.after)}`,
    );
    check(
        coldLifecycle.childrenAfter.length === 0,
        `Cold Storage/DC interior group must detach on exit: ${JSON.stringify(coldLifecycle.childrenAfter)}`,
    );
    check(coldLifecycle.geometryDisposed === true, 'Cold Storage/DC exit must dispose the active visual geometry');
    check(
        ['entering', 'interior-colliders', 'interior', 'exiting', 'exterior']
            .every((state) => coldLifecycle.stateChanges.includes(state)),
        `Cold Storage/DC lifecycle did not emit all expected states: ${JSON.stringify(coldLifecycle.stateChanges)}`,
    );

    console.log('  triggers:', JSON.stringify(triggers));
    console.log('  MPP lifecycle:', JSON.stringify(lifecycle.stateChanges));
    console.log('  Cold Storage/DC lifecycle:', JSON.stringify(coldLifecycle.stateChanges));
    console.log(`  collider tris: interior=${result.interiorColliderTriangles} appScene=${result.appSceneColliderTriangles} (extra = self-collision the interior path avoids)`);
    console.log('  camera blockers from spawn:', JSON.stringify(result.blockingByDirection));
    console.log(`  interior: ${result.state.colliderCount} colliders, ${result.state.interactionCount} anchors, ${result.state.screenCount} screens, ${result.state.pivotCount} pivots`);
    console.log(`  anchors: ${result.state.interactionNames.slice(0, 6).join(', ')}...`);
    console.log(`  Cold Storage/DC full visual: ${result.coldInitial.visualTriangles} triangles`);
    console.log(`  MPP full visual: ${result.mppInitial.debug.colliderCount} active colliders, ${result.mppInitial.visualTriangles} triangles, ${result.mppInitial.debug.screenCount} screens`);
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}

assert.equal(failures.length, 0, `\n- ${failures.join('\n- ')}\n`);
console.log('Facility interior tests passed.');
