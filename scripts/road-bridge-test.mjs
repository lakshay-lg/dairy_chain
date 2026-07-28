// Browser regression for editor-built bridge collision. The road modules import
// Three.js through the browser import map, while the actual capsule/world
// collider implementation is the same dependency-free module used at runtime.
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
        const { RoadNetwork } = await import('/src/editor/road-network.js');
        const { EditorViewport } = await import('/src/editor/editor-viewport.js');
        const { SceneEditor } = await import('/src/editor/scene-editor.js');
        const { buildWorldCollider, CapsuleController, findWalkableSurfaceY } =
            await import('/src/core/collision.js');

        // Prove the editor change hook actually requests a collider rebuild.
        // Before this regression fix, RoadEditor only marked the scene dirty.
        let geometryChanges = 0;
        const canvas = document.createElement('canvas');
        document.body.appendChild(canvas);
        const gameplayCamera = new THREE.PerspectiveCamera();
        gameplayCamera.position.set(0, 2.5, 5);
        const gameplayTarget = new THREE.Vector3(0, 1, 0);
        const viewport = new EditorViewport({
            domElement: canvas,
            aspect: 1,
            referenceCamera: gameplayCamera,
            getReferenceTarget: () => gameplayTarget,
        });
        const captureChanges = [];
        const transformControl = new THREE.EventDispatcher();
        transformControl.object = null;
        transformControl.dragging = false;
        transformControl.detach = () => { transformControl.object = null; };
        transformControl.attach = (object) => { transformControl.object = object; };
        transformControl.setMode = () => {};
        const editor = new SceneEditor({
            viewport,
            domElement: canvas,
            transformControl,
            onGeometryChanged: () => { geometryChanges += 1; },
            onCaptureChange: (capturing) => { captureChanges.push(capturing); },
        });
        editor.root = new THREE.Group();
        editor.sceneId = 'bridge-collision-test';
        editor.setDebugEnabled(true);
        const debugPlayNavigation = {
            active: viewport.active,
            controlsEnabled: viewport.controls.enabled,
        };
        const playCameraBefore = {
            position: gameplayCamera.position.toArray(),
            target: gameplayTarget.toArray(),
        };
        editor.setMode('Edit Items');
        const editorNavigation = {
            active: viewport.active,
            controlsEnabled: viewport.controls.enabled,
            zoomToCursor: viewport.controls.zoomToCursor,
            zoomSpeed: viewport.controls.zoomSpeed,
            minDistance: viewport.controls.minDistance,
            maxDistance: viewport.controls.maxDistance,
            cameraIsIndependent: viewport.camera !== gameplayCamera,
        };
        // A slow frame can receive dozens of queued wheel events at once.
        // They must be coalesced into one bounded intent and eased over visible
        // intermediate frames instead of instantly hitting maxDistance.
        const burstZoomStart = viewport.currentDistance();
        for (let index = 0; index < 100; index += 1) {
            canvas.dispatchEvent(new WheelEvent('wheel', {
                deltaY: 120,
                cancelable: true,
            }));
        }
        const burstBeforeUpdate = viewport.currentDistance();
        const burstZoomFrames = [];
        for (let frame = 0; frame < 12; frame += 1) {
            viewport.update(1 / 60);
            burstZoomFrames.push(viewport.currentDistance());
        }
        const burstDesiredDistance = viewport.desiredDistance;
        viewport.camera.position.set(40, 30, 20);
        viewport.controls.target.set(20, 0, 0);
        editor.setMode('Play');
        const restoredPlayCamera = {
            position: gameplayCamera.position.toArray(),
            target: gameplayTarget.toArray(),
        };
        editor.setMode('Edit Items');
        const resumedEditorCamera = {
            position: viewport.camera.position.toArray(),
            target: viewport.controls.target.toArray(),
        };
        editor.setMode('Play');
        editor.roadEditor.onChanged('road-built');
        await new Promise((resolve) => setTimeout(resolve, 450));
        const roadEditGeometryChanges = geometryChanges;

        // The legacy standalone arch is now a first-class editor object:
        // add/select, transform, serialize, reload, collide, and delete.
        const placed = editor.addPlaceableBridge();
        placed.position.set(7, 1.4, -4);
        placed.rotation.set(0.08, 0.45, -0.03);
        placed.scale.set(1.3, 0.8, 1.15);
        placed.updateMatrix();
        editor.recordAttachedTransform();
        await new Promise((resolve) => setTimeout(resolve, 450));
        const placedPayload = editor.buildPayload();
        const placedRecord = placedPayload.bridges[0];
        editor.loadPlaceableBridges(placedPayload.bridges);
        const reloaded = editor.bridges[0];
        editor.root.updateMatrixWorld(true);
        const placedCollider = buildWorldCollider(editor.root);
        const placedSurface = findWalkableSurfaceY(placedCollider, 7, -4, 0);
        transformControl.attach(reloaded);
        const deleted = editor.deleteSelectedBridge();

        // Build the exact runtime road geometry and walk a gameplay capsule from
        // one approach, over the six-metre crest, to the opposite approach.
        const root = new THREE.Group();
        const road = new RoadNetwork(root, {
            width: 7,
            lanes: 2,
            smooth: 18,
            sidewalk: 1.4,
            bridgeH: 6,
        });
        const from = road.addNode(new THREE.Vector3(-30, 0, 0));
        const to = road.addNode(new THREE.Vector3(30, 0, 0));
        road.connect(from, to, 'curved', true, 'asphalt');
        road.rebuild();
        const collider = buildWorldCollider(root);

        const startX = -27;
        const startSurface = findWalkableSurfaceY(collider, startX, 0, 0);
        const actor = { position: { x: startX, y: (startSurface ?? 0) + 1.035, z: 0 } };
        const capsule = new CapsuleController();
        for (let frame = 0; frame < 30; frame += 1) {
            capsule.update(actor, collider, { x: 0, z: 0 }, 1 / 60);
        }

        let peakY = actor.position.y;
        let minimumY = actor.position.y;
        let groundedFrames = 0;
        for (let frame = 0; frame < 620 && actor.position.x < 26; frame += 1) {
            capsule.update(actor, collider, { x: 0.09, z: 0 }, 1 / 60);
            peakY = Math.max(peakY, actor.position.y);
            minimumY = Math.min(minimumY, actor.position.y);
            if (capsule.grounded) groundedFrames += 1;
        }

        return {
            geometryChanges,
            roadEditGeometryChanges,
            debugPlayNavigation,
            playCameraBefore,
            editorNavigation,
            burstZoomStart,
            burstBeforeUpdate,
            burstZoomFrames,
            burstDesiredDistance,
            restoredPlayCamera,
            resumedEditorCamera,
            captureChanges,
            placedCount: placedPayload.bridges.length,
            placedKind: placedRecord?.kind,
            reloadedPosition: reloaded.position.toArray(),
            reloadedScale: reloaded.scale.toArray(),
            placedSurface,
            deleted,
            remainingBridges: editor.bridges.length,
            colliderTriangles: collider.triCount,
            startSurface,
            finalX: actor.position.x,
            finalY: actor.position.y,
            peakY,
            minimumY,
            groundedFrames,
        };
    });

    assert.equal(result.roadEditGeometryChanges, 1, 'a completed road edit must schedule one debounced collider rebuild');
    assert.deepEqual(result.debugPlayNavigation, {
        active: false,
        controlsEnabled: false,
    }, 'debug Play mode must leave the editor viewport dormant');
    assert.deepEqual(result.editorNavigation, {
        active: true,
        controlsEnabled: true,
        zoomToCursor: false,
        zoomSpeed: 0.45,
        minDistance: 0.5,
        maxDistance: 1200,
        cameraIsIndependent: true,
    }, 'edit mode must use its isolated, stable camera rig');
    assert.equal(result.burstBeforeUpdate, result.burstZoomStart, 'wheel events must not dolly directly between render frames');
    assert.ok(
        result.burstZoomFrames.every((distance, index, values) => index === 0 || distance > values[index - 1]),
        'burst zoom must expose smooth monotonic intermediate distances',
    );
    assert.ok(
        result.burstZoomFrames[0] > result.burstZoomStart &&
        result.burstZoomFrames.at(-1) < result.burstDesiredDistance &&
        result.burstDesiredDistance < result.burstZoomStart * 1.3,
        'one queued wheel burst must remain bounded instead of reaching a camera limit',
    );
    assert.deepEqual(result.restoredPlayCamera, result.playCameraBefore, 'editing must never mutate the gameplay camera');
    assert.ok(
        result.resumedEditorCamera.position.every((value, index) => Math.abs(value - [40, 30, 20][index]) < 1e-9) &&
        result.resumedEditorCamera.target.every((value, index) => Math.abs(value - [20, 0, 0][index]) < 1e-9),
        're-entering edit mode must restore the independent editor camera',
    );
    assert.ok(result.captureChanges.includes(true) && result.captureChanges.includes(false), 'camera ownership changes were not reported');
    assert.ok(result.geometryChanges >= 2, 'adding/transforming a placeable bridge must rebuild collision');
    assert.equal(result.placedCount, 1, 'placeable bridge was not serialized');
    assert.equal(result.placedKind, 'faceted-arch', 'placeable bridge kind was not serialized');
    assert.deepEqual(result.reloadedPosition, [7, 1.4, -4], 'placeable bridge position did not round-trip');
    assert.deepEqual(result.reloadedScale, [1.3, 0.8, 1.15], 'placeable bridge scale did not round-trip');
    assert.ok(result.placedSurface != null && result.placedSurface > 4, 'reloaded placeable bridge is not collidable');
    assert.equal(result.deleted, true, 'selected placeable bridge could not be deleted');
    assert.equal(result.remainingBridges, 0, 'deleted placeable bridge remained in editor state');
    assert.ok(result.colliderTriangles > 100, `bridge emitted only ${result.colliderTriangles} collision triangles`);
    assert.ok(result.startSurface != null, 'bridge approach has no walkable surface');
    assert.ok(result.finalX >= 26, `capsule failed to cross the bridge, stopped at x=${result.finalX}`);
    assert.ok(result.peakY > 6.7, `capsule never climbed the raised deck, peak player Y=${result.peakY}`);
    assert.ok(result.minimumY > 0.9, `capsule fell through the bridge to Y=${result.minimumY}`);
    assert.ok(result.groundedFrames > 500, `capsule lost bridge support too often (${result.groundedFrames} grounded frames)`);

    console.log(
        `Road bridge test passed: ${result.colliderTriangles} collision triangles, ` +
        `capsule crossed to x=${result.finalX.toFixed(1)}, peak Y=${result.peakY.toFixed(2)}.`,
    );
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}
