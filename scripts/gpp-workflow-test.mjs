import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
    GPPInteriorWorkflowDirector,
    GPPNarrationPlayer,
    GPP_NARRATION_CAPTIONS,
    GPP_WORKFLOW_COUNTS,
} from '../src/systems/gameplay/gpp-workflow.js';

const AUDIO_DIRECTORY = 'public/assets/audio/gpp-storyline';
const GPP_INTERIOR_ASSET = 'public/assets/models/facilities/gpp_interior.glb';

const gppInteriorBytes = fs.readFileSync(GPP_INTERIOR_ASSET);
assert.equal(gppInteriorBytes.subarray(0, 4).toString('ascii'), 'glTF', 'GPP interior should be a GLB');
const gppJsonChunkLength = gppInteriorBytes.readUInt32LE(12);
const gppAsset = JSON.parse(
    gppInteriorBytes.subarray(20, 20 + gppJsonChunkLength).toString('utf8'),
);
const gppExtensions = new Set(gppAsset.extensionsUsed ?? []);
assert(gppExtensions.has('KHR_draco_mesh_compression'), 'GPP interior should use Draco geometry');
assert(gppExtensions.has('KHR_texture_basisu'), 'GPP interior should use KTX2 textures');
assert((gppAsset.images ?? []).length > 0, 'GPP interior should contain textures');
assert(
    gppAsset.images.every((image) => image.mimeType === 'image/ktx2'),
    'all embedded GPP interior textures should be KTX2',
);
assert(
    gppInteriorBytes.byteLength < 4 * 1024 * 1024,
    `optimized GPP interior should remain below 4 MiB: ${gppInteriorBytes.byteLength} bytes`,
);

const audioFiles = fs.readdirSync(AUDIO_DIRECTORY)
    .filter((entry) => entry.endsWith('.mp3'))
    .sort();
const expectedAudioFiles = Array.from(
    { length: GPP_WORKFLOW_COUNTS.voiceLines },
    (_, index) => `${String(index + 1).padStart(3, '0')}.mp3`,
);

assert.deepEqual(audioFiles, expectedAudioFiles, 'all numbered GPP voice tracks should be present');
assert.equal(GPP_NARRATION_CAPTIONS.length, GPP_WORKFLOW_COUNTS.voiceLines);
for (const file of audioFiles) {
    const bytes = fs.readFileSync(path.join(AUDIO_DIRECTORY, file));
    const hasId3Header = bytes.subarray(0, 3).toString('ascii') === 'ID3';
    const hasMpegFrame = bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
    assert(bytes.length > 1_000, `${file} should contain a non-empty voice track`);
    assert(hasId3Header || hasMpegFrame, `${file} should contain MP3 audio`);
}

class FakeAudio {
    constructor() {
        this.listeners = new Map();
        this.src = '';
        this.currentTime = 0;
        this.volume = 1;
        this.muted = false;
        this.playbackRate = 1;
        this.paused = true;
    }

    addEventListener(type, callback) { this.listeners.set(type, callback); }
    removeEventListener(type) { this.listeners.delete(type); }
    load() {}
    play() {
        this.paused = false;
        return Promise.resolve();
    }
    pause() { this.paused = true; }
    removeAttribute(attribute) {
        if (attribute === 'src') this.src = '';
    }
}

const narrationHudStates = [];
const narrationAudio = new FakeAudio();
const narration = new GPPNarrationPlayer({
    baseUrl: '/public/assets/audio/gpp-storyline',
    hud: { setAudioToggle() {}, setNarration: (state) => narrationHudStates.push(state) },
    audioFactory: () => narrationAudio,
});
assert.equal(narration.start(), true);
narrationAudio.currentTime = 2.5;
narration.setPaused(true);
assert.equal(narrationAudio.paused, true, 'pausing gameplay must stop the voice');
assert.equal(narration.toggle(), false, 'voice controls must not restart a paused workflow');
narration.update();
assert.equal(narrationAudio.currentTime, 2.5);
narration.setPaused(false);
assert.equal(narrationAudio.paused, false);
assert.equal(narrationAudio.currentTime, 2.5, 'resuming must preserve the current cue position');
const narrationUrls = [narrationAudio.src];
for (let index = 1; index < GPP_WORKFLOW_COUNTS.voiceLines; index += 1) {
    narration.advance();
    narrationUrls.push(narrationAudio.src);
}
assert.deepEqual(
    narrationUrls,
    expectedAudioFiles.map((file) => `/public/assets/audio/gpp-storyline/${file}`),
    'the narration player should address every supplied track in numerical order',
);
narration.advance();
assert.equal(narration.getState().complete, true);
assert.equal(narrationHudStates.at(-1).state, 'complete');
narration.dispose();

let visualHandoffReady = false;
const gatedAudio = new FakeAudio();
const gatedNarration = new GPPNarrationPlayer({
    baseUrl: '/public/assets/audio/gpp-storyline',
    hud: { setAudioToggle() {}, setNarration() {}, update() {} },
    audioFactory: () => gatedAudio,
    canAdvance: () => visualHandoffReady,
});
gatedNarration.start();
assert.equal(gatedNarration.advance(), false, 'narration should wait when its visual handoff is incomplete');
assert.equal(gatedNarration.getState().waitingForVisual, true);
assert.equal(gatedAudio.paused, true);
visualHandoffReady = true;
gatedNarration.setPaused(true);
gatedNarration.update();
assert.equal(gatedNarration.getState().cue, 1, 'visual gates must not advance during pause');
gatedNarration.setPaused(false);
gatedNarration.update();
assert.equal(gatedNarration.getState().waitingForVisual, false);
assert.equal(gatedNarration.getState().cue, 2, 'narration should resume with the next supplied voice line');
gatedNarration.dispose();

const interruptedAudio = new FakeAudio();
let rejectPlayback;
interruptedAudio.play = () => new Promise((resolve, reject) => { rejectPlayback = reject; });
const interruptedNarration = new GPPNarrationPlayer({ audioFactory: () => interruptedAudio });
interruptedNarration.start();
interruptedNarration.setPaused(true);
rejectPlayback(new Error('Playback interrupted by pause'));
await Promise.resolve();
assert.equal(interruptedNarration.blocked, false, 'an interrupted play request is not an autoplay failure');
interruptedNarration.advance();
assert.equal(interruptedNarration.index, 0, 'late audio completion must wait while gameplay is paused');
interruptedAudio.play = FakeAudio.prototype.play;
interruptedNarration.setPaused(false);
assert.equal(interruptedNarration.index, 1, 'resume must consume a deferred completion once');
interruptedNarration.setPaused(false);
assert.equal(interruptedNarration.index, 1);
interruptedNarration.dispose();

const characterProfiles = {};
const characterFactory = ({ name, profile }) => {
    characterProfiles[name] = profile;
    const group = new THREE.Group();
    group.name = `${name}_TEST_DOUBLE`;
    return {
        group,
        whenReady: async () => {},
        setAnimation: () => true,
        update: () => {},
        dispose: () => group.removeFromParent(),
    };
};

const hudEvents = [];
const hud = {
    show: (title, detail) => hudEvents.push({ title, detail }),
    hide() {},
    setAudioToggle() {},
    setNarration() {},
    dispose() {},
};
const indicatorStates = new Map();
const indicatorEvents = [];
const statusIndicators = {
    set(id, state) {
        indicatorStates.set(id, state);
        indicatorEvents.push({ type: 'set', id, state });
    },
    remove(id) {
        indicatorStates.delete(id);
        indicatorEvents.push({ type: 'remove', id });
    },
};
let completionCount = 0;
const root = new THREE.Group();
const director = new GPPInteriorWorkflowDirector({
    root,
    hud,
    statusIndicators,
    audioFactory: () => new FakeAudio(),
    characterFactory,
    timeScale: 60,
    onComplete: () => { completionCount += 1; },
});

assert.equal(await director.init(), true);
director.update(1 / 60, new THREE.Vector3(1_000, 0, 1_000));
const beforePause = director.getDebugState();
const pausedActorPositions = Object.fromEntries(
    [...director.actors].map(([id, actor]) => [id, actor.root.position.toArray()]),
);
director.narration.audio.currentTime = 3.25;
director.setPauseReason('gpp-testing-video', true);
director.setPauseReason('ui-overlay', true);
for (let frame = 0; frame < 30; frame += 1) {
    director.update(1 / 60, new THREE.Vector3(1_000, 0, 1_000));
}
const duringPause = director.getDebugState();
assert.equal(duringPause.paused, true);
assert.deepEqual(duringPause.pauseReasons, ['gpp-testing-video', 'ui-overlay']);
assert.equal(duringPause.timelineElapsed, beforePause.timelineElapsed, 'paused GPP timeline must not advance');
assert.deepEqual(
    Object.fromEntries([...director.actors].map(([id, actor]) => [id, actor.root.position.toArray()])),
    pausedActorPositions,
    'paused GPP actors must not move or animate through their sequences',
);
assert.equal(director.narration.audio.paused, true, 'observation must pause the GPP voice line');
assert.equal(director.narration.audio.currentTime, 3.25, 'pausing must retain voice-line position');
director.setPauseReason('ui-overlay', false);
assert.equal(director.paused, true, 'clearing one pause reason must preserve the other');
director.setPauseReason('gpp-testing-video', false);
assert.equal(director.paused, false);
assert.equal(director.narration.audio.paused, false, 'voice line must resume after the last reason clears');
const initialCreamPositions = director.creamCrates.map((crate) => crate.position.clone());
assert.equal(initialCreamPositions.length, 6);
initialCreamPositions.forEach((position, index) => {
    assert.deepEqual(position.toArray(), [
        257.2 + (index % 3) * 1.55,
        1.0,
        -36.4 + Math.floor(index / 3) * 1.45,
    ], `cream crate ${index + 1} must spawn in the requested staging grid before cold storage`);
});
let frames = 0;
let creamStoredPositions = null;
for (; frames < 4_000 && !director.workflowComplete; frames += 1) {
    director.update(1 / 60, new THREE.Vector3(1_000, 0, 1_000));
    if (
        !creamStoredPositions
        && director.creamStoredCount === GPP_WORKFLOW_COUNTS.creamCrates
    ) {
        creamStoredPositions = director.creamCrates.map((crate) => crate.position.toArray());
    }
}

const state = director.getDebugState();
if (!state.workflowComplete) {
    console.error('GPP workflow stalled:', JSON.stringify(state, null, 2));
}
assert.equal(state.ready, true);
assert.equal(state.started, true);
assert.equal(state.rawQaPassed, true);
assert.equal(state.creamFillingComplete, true);
assert.equal(state.creamStoredCount, GPP_WORKFLOW_COUNTS.creamCrates);
assert.equal(state.creamReturnedCount, GPP_WORKFLOW_COUNTS.creamCrates);
assert.equal(state.creamCratesPoured, GPP_WORKFLOW_COUNTS.creamCrates);
assert.equal(state.packagingAuthorized, true);
assert.equal(state.firstBottleStarted, true);
assert.equal(state.finalSampleDelivered, true);
assert.equal(state.finalQaPassed, true);
assert.equal(state.bulkBottlesSpawned, GPP_WORKFLOW_COUNTS.packedBottles);
assert.equal(state.bulkBottlesPacked, GPP_WORKFLOW_COUNTS.packedBottles);
assert.equal(state.finalCratesFilled, GPP_WORKFLOW_COUNTS.packedCrates);
assert.equal(state.finalCratesStored, GPP_WORKFLOW_COUNTS.packedCrates);
assert.deepEqual(
    state.packedCrateBottleCounts,
    Array(GPP_WORKFLOW_COUNTS.packedCrates).fill(GPP_WORKFLOW_COUNTS.bottlesPerCrate),
);
assert.equal(state.workflowComplete, true, `GPP storyline stalled after ${frames} accelerated frames`);
assert.equal(completionCount, 1, 'completion should be announced exactly once');
assert.equal(state.staffing.coldStorageWorkers, 3);
assert.equal(state.staffing.finalTransferWorkers, 3);
assert(state.navigation.plannedRoutes > 0, 'GPP workers should use collision-aware waypoint routes');
assert(
    state.navigation.minimumActorClearance >= -0.02,
    `GPP workers should not overlap: ${JSON.stringify(state.navigation.minimumActorClearancePair)}`,
);
assert(
    Object.values(state.actors).every((actor) => Math.abs(actor.position[1] - 0.08) < 1e-6),
    'NPC roots should remain on the GPP floor while interacting with raised props',
);
assert.equal(Object.keys(characterProfiles).length, 8);
assert(hudEvents.some(({ title }) => title.includes('GPP BATCH COMPLETE')));
assert(creamStoredPositions, 'cream crates should complete their cold-storage transfer');
assert(creamStoredPositions.every(([x, , z]) => (
    x > 188.2 && x < 229.4 && z > -59.1 && z < -30.2
)), `cream crates should use the west cold room: ${JSON.stringify(creamStoredPositions)}`);
const packedStoragePositions = director.packedCrates.map((crate) => crate.position.toArray());
assert(packedStoragePositions.every(([x, , z]) => (
    x > 268.3 && x < 287.8 && z > 19.9 && z < 38.4
)), `packed crates should use the east cold room: ${JSON.stringify(packedStoragePositions)}`);

for (const id of ['gpp-cold-gate-cream-hygiene', 'gpp-cold-gate-packed-hygiene']) {
    const indicator = indicatorStates.get(id);
    assert.equal(indicator?.kind, 'assurance');
    assert.equal(indicator?.title, 'Hygiene maintained');
}
assert.deepEqual(
    indicatorStates.get('gpp-cold-gate-cream-hygiene').anchor.position.toArray(),
    [229.35, 3.2, -45.7],
    'the cream-flow indicator should mark the west cold room',
);
assert.deepEqual(
    indicatorStates.get('gpp-cold-gate-packed-hygiene').anchor.position.toArray(),
    [278.05, 3.2, 19.85],
    'the packed-ghee indicator should mark the east cold room',
);
const crateAssurance = indicatorStates.get('gpp-packed-crate-assurance');
assert.equal(crateAssurance?.kind, 'assurance');
assert.equal(crateAssurance?.title, 'Test quality assured');
assert.deepEqual(crateAssurance?.lines, ['Packed crate 9/9 · 10 bottles']);

director.dispose();
for (const id of [
    'gpp-cold-gate-cream-hygiene',
    'gpp-cold-gate-packed-hygiene',
    'gpp-incoming-quality',
    'gpp-final-quality',
    'gpp-packed-crate-assurance',
]) {
    assert(indicatorEvents.some((event) => event.type === 'remove' && event.id === id));
}
assert.equal(root.getObjectByName('GPP_INTERIOR_WORKFLOW_RUNTIME'), undefined);

console.log('GPP workflow tests passed:', {
    frames,
    audioTracks: audioFiles.length,
    creamCrates: state.creamStoredCount,
    packedBottles: state.bulkBottlesPacked,
    packedCrates: state.finalCratesStored,
});
