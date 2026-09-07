import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {
    DEFAULT_GPP_VIDEO_LAYOUT,
    isValidGppVideoLayout,
    normalizeGppVideoLayout,
} from '../src/config/gpp-video-layout.js';
import { GPPTestingVideoSystem } from '../src/systems/gameplay/gpp-testing-video.js';

const media = fs.readFileSync('public/assets/video/ghee-testing-kit.mp4');
assert(media.length > 1024 * 1024, 'the local GPP testing video must be present');
assert.equal(media.subarray(4, 8).toString('ascii'), 'ftyp', 'the GPP testing asset must be an MP4');

assert.equal(isValidGppVideoLayout(DEFAULT_GPP_VIDEO_LAYOUT), true);
assert.equal(isValidGppVideoLayout({ version: 1 }), false);
assert.deepEqual(normalizeGppVideoLayout({
    screen: { height: -10 },
    observation: { radius: 100 },
}).screen.position, [357.1, 0.8, -6]);
assert.equal(normalizeGppVideoLayout({ screen: { height: -10 } }).screen.height, 1);
assert.equal(normalizeGppVideoLayout({ observation: { radius: 100 } }).observation.radius, 10);

class FakeVideo {
    constructor() {
        this.listeners = new Map();
        this.currentTime = 0;
        this.duration = 71.338667;
        this.volume = 1;
        this.paused = true;
        this.ended = false;
    }
    addEventListener(type, callback) { this.listeners.set(type, callback); }
    removeEventListener(type) { this.listeners.delete(type); }
    setAttribute() {}
    removeAttribute() {}
    load() {}
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
    dispatch(type) { this.listeners.get(type)?.(); }
}

const video = new FakeVideo();
const observationStates = [];
let completions = 0;
let savedBody = null;
const root = new THREE.Group();
root.updateMatrixWorld(true);
const system = new GPPTestingVideoSystem({
    root,
    videoUrl: '/public/assets/video/ghee-testing-kit.mp4',
    videoFactory: () => video,
    documentRef: null,
    createVisuals: false,
    fetchApi: async (_url, options = {}) => {
        if (options.method === 'POST') {
            savedBody = JSON.parse(options.body);
            return { ok: true, json: async () => ({ saved: true }) };
        }
        return { ok: true, json: async () => DEFAULT_GPP_VIDEO_LAYOUT };
    },
    getVolume: () => 0.42,
    onObservationChange: (inside) => observationStates.push(inside),
    onComplete: () => { completions += 1; },
});
await system.initialize();
system.update(new THREE.Vector3(0, 0, 0));
assert.equal(system.inside, false);
system.update(new THREE.Vector3(334, 0, -6.9));
assert.equal(system.inside, true);
assert.equal(video.paused, false, 'entering the circle must start the video');
assert.equal(video.volume, 0.42);
video.currentTime = 19;
system.update(new THREE.Vector3(336, 0, -6.9));
assert.equal(video.paused, true, 'leaving the circle must pause without resetting');
assert.equal(video.currentTime, 19);
assert(system.getDebugState().progress > 0.26, 'video progress must track elapsed playback');
system.update(new THREE.Vector3(334, 0, -6.9));
video.ended = true;
video.paused = true;
video.dispatch('ended');
video.dispatch('ended');
assert.equal(completions, 1, 'video completion must be emitted once');
assert.equal(system.inside, true, 'completion must not clear the observation pause while standing inside');
system.update(new THREE.Vector3(337, 0, -6.9));
assert.deepEqual(observationStates, [true, false, true, false]);

system.applyLayout({
    version: 1,
    screen: { position: [350, 2, 8], yawDegrees: 15, height: 7, bottomClearance: 1 },
    observation: { position: [320, 1, -4], radius: 2 },
});
await system.saveLayout();
assert.equal(isValidGppVideoLayout(savedBody), true);
assert.deepEqual(savedBody.observation.position, [320, 1, -4]);
system.dispose();

console.log('GPP testing video tests passed.');
