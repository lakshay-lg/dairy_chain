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
let frames = 0;
for (; frames < 4_000 && !director.workflowComplete; frames += 1) {
    director.update(1 / 60, new THREE.Vector3(1_000, 0, 1_000));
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
assert.equal(state.staffing.finalTransferWorkers, 4);
assert.equal(Object.keys(characterProfiles).length, 8);
assert(hudEvents.some(({ title }) => title.includes('GPP BATCH COMPLETE')));

for (const id of ['gpp-cold-gate-cream-hygiene', 'gpp-cold-gate-packed-hygiene']) {
    const indicator = indicatorStates.get(id);
    assert.equal(indicator?.kind, 'assurance');
    assert.equal(indicator?.title, 'Hygiene maintained');
}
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
