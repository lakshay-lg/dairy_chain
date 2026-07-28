import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

const DEFAULT_FOV = 60;
const DEFAULT_NEAR = 0.05;
const DEFAULT_FAR = 5000;
const DEFAULT_MIN_DISTANCE = 0.5;
const DEFAULT_MAX_DISTANCE = 1200;
const MIN_INITIAL_DISTANCE = 18;
const MAX_INITIAL_DISTANCE = 48;
const FRAME_MARGIN = 1.15;
const WHEEL_EVENT_LIMIT = 120;
const WHEEL_FRAME_LIMIT = 240;
const WHEEL_ZOOM_EXPONENT = 0.001;
const ZOOM_RESPONSE = 14;
const MAX_ZOOM_FRAME_DELTA = 1 / 30;

function finiteVector(vector) {
    return Number.isFinite(vector?.x) && Number.isFinite(vector?.y) && Number.isFinite(vector?.z);
}

function hasAncestorFlag(object, flag) {
    let current = object;
    while (current) {
        if (current.userData?.[flag]) return true;
        current = current.parent;
    }
    return false;
}

function isUsefulSurface(object) {
    return object.visible &&
        object.material?.visible !== false &&
        !object.name.toLowerCase().includes('sky') &&
        !hasAncestorFlag(object, 'ignoreEditorFraming');
}

function expandEditorBounds(root, bounds) {
    root.updateMatrixWorld(true);
    root.traverse((object) => {
        if (!object.isMesh || !isUsefulSurface(object)) return;
        if (object.userData.ignoreCollision && !object.userData.isEditorRoadSurface) return;
        bounds.expandByObject(object, true);
    });
    return bounds;
}

/**
 * Camera rig owned exclusively by the scene editor.
 *
 * Gameplay never lends this class its camera or OrbitControls. The only values
 * copied from gameplay are a one-time focus point and heading when a scene has
 * no remembered editor view yet.
 */
export class EditorViewport {
    constructor({
        domElement,
        aspect = 1,
        referenceCamera = null,
        getReferenceTarget = () => null,
    }) {
        this.camera = new THREE.PerspectiveCamera(DEFAULT_FOV, aspect, DEFAULT_NEAR, DEFAULT_FAR);
        this.controls = new OrbitControls(this.camera, domElement);
        this.referenceCamera = referenceCamera;
        this.getReferenceTarget = getReferenceTarget;
        this.domElement = domElement;
        this.active = false;
        this.draggingTransform = false;
        this.sceneId = null;
        this.root = null;
        this.views = new Map();
        this.raycaster = new THREE.Raycaster();
        this.down = new THREE.Vector3(0, -1, 0);
        this.zoomOffset = new THREE.Vector3();
        this.pendingWheel = 0;
        this.desiredDistance = null;
        this.zooming = false;

        // Target-centred dolly is deliberately used here. zoomToCursor can move
        // the orbit target by hundreds of metres when a wide scene is under the
        // pointer, which was the source of the old "one wheel tick = blank sky"
        // behaviour.
        this.controls.enabled = false;
        this.controls.enablePan = true;
        // Wheel zoom is handled below rather than directly by OrbitControls.
        // OrbitControls applies every queued wheel event immediately. On this
        // large scene, an input burst can arrive between two rendered frames
        // and slam the camera straight from minDistance to maxDistance.
        this.controls.enableZoom = false;
        this.controls.enableRotate = true;
        this.controls.enableDamping = true;
        this.controls.dampingFactor = 0.11;
        this.controls.rotateSpeed = 0.55;
        this.controls.zoomSpeed = 0.45;
        this.controls.panSpeed = 0.7;
        this.controls.screenSpacePanning = true;
        this.controls.zoomToCursor = false;
        this.controls.minPolarAngle = 0.02;
        this.controls.maxPolarAngle = Math.PI - 0.02;
        this.controls.minAzimuthAngle = -Infinity;
        this.controls.maxAzimuthAngle = Infinity;
        this.controls.minDistance = DEFAULT_MIN_DISTANCE;
        this.controls.maxDistance = DEFAULT_MAX_DISTANCE;

        this.boundWheel = (event) => this.handleWheel(event);
        domElement.addEventListener('wheel', this.boundWheel, { capture: true, passive: false });
    }

    currentDistance() {
        return this.camera.position.distanceTo(this.controls.target);
    }

    syncZoomDistance() {
        this.desiredDistance = THREE.MathUtils.clamp(
            this.currentDistance(),
            this.controls.minDistance,
            this.controls.maxDistance,
        );
        this.pendingWheel = 0;
        this.zooming = false;
    }

    handleWheel(event) {
        if (!this.active) return;
        event.preventDefault();
        // Stop both editor OrbitControls and the dormant gameplay controls
        // from applying the same wheel event after this capture listener.
        event.stopImmediatePropagation();
        if (this.draggingTransform || !Number.isFinite(event.deltaY) || event.deltaY === 0) return;

        let delta = event.deltaY;
        if (event.deltaMode === 1) delta *= 16;
        else if (event.deltaMode === 2) {
            delta *= this.domElement.clientHeight || window.innerHeight || 800;
        }
        delta = THREE.MathUtils.clamp(delta, -WHEEL_EVENT_LIMIT, WHEEL_EVENT_LIMIT);
        this.pendingWheel = THREE.MathUtils.clamp(
            this.pendingWheel + delta,
            -WHEEL_FRAME_LIMIT,
            WHEEL_FRAME_LIMIT,
        );
    }

    captureView() {
        return {
            position: this.camera.position.clone(),
            target: this.controls.target.clone(),
            zoom: this.camera.zoom,
        };
    }

    restoreView(view) {
        if (!view || !finiteVector(view.position) || !finiteVector(view.target)) return false;
        this.camera.position.copy(view.position);
        this.controls.target.copy(view.target);
        this.camera.zoom = Number.isFinite(view.zoom) ? view.zoom : 1;
        this.camera.updateProjectionMatrix();
        this.camera.lookAt(this.controls.target);
        this.controls.update();
        this.syncZoomDistance();
        return true;
    }

    surfaceBelow(point, root) {
        if (!root || !finiteVector(point)) return null;
        const bounds = expandEditorBounds(root, new THREE.Box3());
        const castHeight = bounds.isEmpty()
            ? point.y + 1000
            : Math.max(point.y, bounds.max.y) + Math.max(bounds.getSize(new THREE.Vector3()).y, 100);
        this.raycaster.set(new THREE.Vector3(point.x, castHeight, point.z), this.down);
        const hit = this.raycaster.intersectObject(root, true).find(({ object }) => isUsefulSurface(object));
        return hit?.point ?? null;
    }

    initializeView(root) {
        const referenceTarget = this.getReferenceTarget?.();
        let target = finiteVector(referenceTarget) ? referenceTarget.clone() : null;
        const groundedTarget = target ? this.surfaceBelow(target, root) : null;
        if (groundedTarget) target.copy(groundedTarget);

        if (!target) {
            const bounds = expandEditorBounds(root, new THREE.Box3());
            target = bounds.isEmpty() ? new THREE.Vector3() : bounds.getCenter(new THREE.Vector3());
        }

        const heading = new THREE.Vector3(1, 0, 1);
        let referenceDistance = 5;
        if (this.referenceCamera && finiteVector(this.referenceCamera.position)) {
            heading.copy(this.referenceCamera.position).sub(target);
            referenceDistance = heading.length();
            heading.y = 0;
            if (heading.lengthSq() < 1e-6) this.referenceCamera.getWorldDirection(heading).multiplyScalar(-1);
        }
        heading.y = 0;
        if (heading.lengthSq() < 1e-6) heading.set(1, 0, 1);
        heading.normalize();

        const distance = THREE.MathUtils.clamp(referenceDistance * 4, MIN_INITIAL_DISTANCE, MAX_INITIAL_DISTANCE);
        this.controls.target.copy(target);
        this.camera.position.copy(target)
            .addScaledVector(heading, distance * 0.78)
            .addScaledVector(THREE.Object3D.DEFAULT_UP, distance * 0.63);
        this.camera.zoom = 1;
        this.camera.updateProjectionMatrix();
        this.camera.lookAt(target);
        this.controls.update();
        this.syncZoomDistance();
    }

    activate(sceneId, root) {
        const nextSceneId = sceneId == null ? null : String(sceneId);
        if (this.active && this.sceneId === nextSceneId && this.root === root) {
            this.controls.enabled = !this.draggingTransform;
            return;
        }
        if (this.active) this.deactivate();

        this.active = true;
        this.sceneId = nextSceneId;
        this.root = root;
        this.controls.enabled = !this.draggingTransform;
        const remembered = nextSceneId ? this.views.get(nextSceneId) : null;
        if (!this.restoreView(remembered)) this.initializeView(root);
    }

    deactivate() {
        if (this.active && this.sceneId) this.views.set(this.sceneId, this.captureView());
        this.syncZoomDistance();
        this.active = false;
        this.draggingTransform = false;
        this.controls.enabled = false;
        this.sceneId = null;
        this.root = null;
    }

    setTransformDragging(dragging) {
        this.draggingTransform = Boolean(dragging);
        this.controls.enabled = this.active && !this.draggingTransform;
    }

    frameScene(root = this.root) {
        if (!this.active || !root) return false;
        const bounds = expandEditorBounds(root, new THREE.Box3());
        if (bounds.isEmpty()) return false;

        const center = bounds.getCenter(new THREE.Vector3());
        const size = bounds.getSize(new THREE.Vector3());
        const verticalHalfFov = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
        const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * this.camera.aspect);
        const fitDepth = Math.max(size.z, 1) * 0.5 / Math.tan(verticalHalfFov);
        const fitWidth = Math.max(size.x, 1) * 0.5 / Math.tan(horizontalHalfFov);
        const distance = THREE.MathUtils.clamp(
            Math.max(fitDepth, fitWidth, 10) * FRAME_MARGIN,
            this.controls.minDistance,
            this.controls.maxDistance * 0.95,
        );

        this.controls.target.copy(center);
        // Avoid the exact Y-up singularity while remaining visually top-down.
        this.camera.position.set(center.x, center.y + distance, center.z + distance * 0.001);
        this.camera.zoom = 1;
        this.camera.updateProjectionMatrix();
        this.camera.lookAt(center);
        this.controls.update();
        this.syncZoomDistance();
        return true;
    }

    update(delta = 1 / 60) {
        if (!this.active) return;

        if (this.pendingWheel !== 0) {
            if (!Number.isFinite(this.desiredDistance)) this.desiredDistance = this.currentDistance();
            this.desiredDistance = THREE.MathUtils.clamp(
                this.desiredDistance * Math.exp(this.pendingWheel * WHEEL_ZOOM_EXPONENT),
                this.controls.minDistance,
                this.controls.maxDistance,
            );
            this.pendingWheel = 0;
            this.zooming = true;
        }

        if (this.zooming) {
            const offset = this.zoomOffset.copy(this.camera.position).sub(this.controls.target);
            const current = offset.length();
            // Do not allow one late frame to complete most of the zoom. The
            // user must see real intermediate states even when the main scene
            // is rendering below 30 FPS.
            const frameDelta = THREE.MathUtils.clamp(
                Number(delta) || (1 / 60),
                1 / 240,
                MAX_ZOOM_FRAME_DELTA,
            );
            let next = THREE.MathUtils.damp(current, this.desiredDistance, ZOOM_RESPONSE, frameDelta);
            if (Math.abs(next - this.desiredDistance) < 0.001) {
                next = this.desiredDistance;
                this.zooming = false;
            }
            if (offset.lengthSq() < 1e-10) offset.set(0, 0, 1);
            this.camera.position.copy(this.controls.target).add(offset.setLength(next));
        }

        this.controls.update();
    }

    resize(width, height) {
        if (!(width > 0) || !(height > 0)) return;
        this.camera.aspect = width / height;
        this.camera.updateProjectionMatrix();
    }

    getDebugState() {
        return {
            active: this.active,
            sceneId: this.sceneId,
            position: this.camera.position.toArray(),
            target: this.controls.target.toArray(),
            controlsEnabled: this.controls.enabled,
            minDistance: this.controls.minDistance,
            maxDistance: this.controls.maxDistance,
            zoomToCursor: this.controls.zoomToCursor,
            distance: this.currentDistance(),
            desiredDistance: this.desiredDistance,
            pendingWheel: this.pendingWheel,
        };
    }

    dispose() {
        this.deactivate();
        this.domElement.removeEventListener('wheel', this.boundWheel, { capture: true });
        this.controls.dispose();
        this.views.clear();
    }
}
