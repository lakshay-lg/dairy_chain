import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Windmills — loads the animated windmill GLB once, then lets you place
 * several instances by hand, each spinning independently.
 *
 * Fits the "static scene = GLB, dynamic things = code" split: the windmill
 * geometry lives in its own asset, the spin is driven per-frame by a mixer
 * you tick in your render loop.
 *
 * Usage:
 *   const windmills = new Windmills(scene);
 *   await windmills.load('./public/assets/models/props/windmill-spinning.glb');
 *   windmills.place({ position: [120, 0, -40], rotationY: Math.PI * 0.25 });
 *   windmills.place({ position: [80, 0, 30], scale: 1.3, speed: 0.6, phase: 0.5 });
 *   // in your loop:
 *   windmills.update(delta);
 */
export class Windmills {
    constructor(scene) {
        this.scene = scene;
        this.template = null;      // the loaded GLTF scene (prototype)
        this.clip = null;          // the SpinRotor AnimationClip
        this.instances = [];       // { root, mixer, action }
    }

    async load(url) {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(url);
        this.template = gltf.scene;

        // grab the spin clip by name, falling back to the first clip present
        this.clip =
            THREE.AnimationClip.findByName(gltf.animations, 'SpinRotor') ||
            gltf.animations[0] ||
            null;

        if (!this.clip) {
            console.warn('[Windmills] no animation clip found in', url);
        }

        // sensible defaults for a scene object
        this.template.traverse((o) => {
            if (o.isMesh) {
                o.castShadow = true;
                o.receiveShadow = true;
            }
        });

        return this;
    }

    /**
     * Place one windmill instance.
     * @param {Object} opts
     * @param {[number,number,number]} opts.position  world position
     * @param {number} [opts.rotationY]  yaw in radians (face the windmill)
     * @param {number} [opts.scale]      uniform scale (default 1)
     * @param {number} [opts.speed]      spin speed multiplier (default 1)
     * @param {number} [opts.phase]      0..1 offset so they don't spin in lockstep
     */
    place({ position = [0, 0, 0], rotationY = 0, scale = 1, speed = 1, phase = 0 } = {}) {
        if (!this.template) {
            throw new Error('[Windmills] call load() before place()');
        }

        // SkeletonUtils.clone preserves the node graph the animation targets.
        // (THREE.Object3D.clone() can break animation bindings; use this instead.)
        const root = skeletonClone(this.template);
        root.position.set(...position);
        root.rotation.y = rotationY;
        root.scale.setScalar(scale);

        const mixer = new THREE.AnimationMixer(root);
        let action = null;

        if (this.clip) {
            action = mixer.clipAction(this.clip);
            action.play();
            action.timeScale = speed;
            // offset start time so instances are out of phase
            action.time = (phase % 1) * this.clip.duration;
        }

        this.scene.add(root);
        const inst = { root, mixer, action };
        this.instances.push(inst);
        return inst;
    }

    /** Change one instance's spin speed at runtime (e.g. gusts of wind). */
    setSpeed(inst, speed) {
        if (inst.action) inst.action.timeScale = speed;
    }

    /** Call every frame with the frame delta in seconds. */
    update(delta) {
        for (const inst of this.instances) inst.mixer.update(delta);
    }

    /** Remove a single instance. */
    remove(inst) {
        const i = this.instances.indexOf(inst);
        if (i === -1) return;
        inst.mixer.stopAllAction();
        this.scene.remove(inst.root);
        this.instances.splice(i, 1);
    }

    dispose() {
        for (const inst of [...this.instances]) this.remove(inst);
        this.template = null;
        this.clip = null;
    }
}
