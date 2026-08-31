import assert from 'node:assert/strict';
import {
    DAIRY_JOURNEY_PHASES as P,
    DAIRY_JOURNEY_STORAGE_KEY,
    DairyJourneyDirector,
    getDairyJourneyDayKey,
} from '../src/systems/gameplay/dairy-journey.js';

class MemoryStorage {
    constructor(seed = {}) {
        this.values = new Map(Object.entries(seed));
    }

    getItem(key) {
        return this.values.get(key) ?? null;
    }

    setItem(key, value) {
        this.values.set(key, String(value));
    }
}

const morningUtc = new Date('2026-08-30T20:00:00.000Z');
assert.equal(getDairyJourneyDayKey(morningUtc), '2026-08-31', 'journey dates should roll over in Asia/Kolkata');

const storage = new MemoryStorage();
let now = new Date('2026-08-31T06:00:00.000Z');
const journey = new DairyJourneyDirector({ storage, clock: () => now, dwellSeconds: 3 });
const player = { x: 0, z: 0 };
let triggers = 0;
const gate = {
    phase: P.MCC_OBSERVE,
    id: 'mcc-test',
    position: { x: 0, z: 0 },
    radius: 4,
    onTrigger: () => {
        triggers += 1;
        journey.setPhase(P.MCC_RUNNING);
        return true;
    },
};

journey.update(1.5, player, gate);
journey.update(0.25, { x: 20, z: 20 }, gate);
assert.equal(journey.getState().observation.elapsed, 0, 'leaving the observation area should reset dwell progress');
journey.update(1, player, gate);
journey.update(1, player, gate);
journey.update(1, player, gate);
assert.equal(triggers, 1, 'continuous dwell should trigger a major handoff exactly once');
assert.equal(journey.phase, P.MCC_RUNNING);

const shortGateJourney = new DairyJourneyDirector({ storage: new MemoryStorage(), clock: () => now });
let shortGateTriggers = 0;
shortGateJourney.update(1, player, {
    phase: P.MCC_OBSERVE,
    id: 'one-second-marker',
    position: player,
    radius: 3,
    dwellSeconds: 1,
    onTrigger: () => { shortGateTriggers += 1; },
});
assert.equal(shortGateTriggers, 1, 'an exterior action marker should override the default dwell with one second');
assert.equal(shortGateJourney.getState().observation.required, 1);

const restoredDuringRun = new DairyJourneyDirector({ storage, clock: () => now });
assert.equal(restoredDuringRun.phase, P.MCC_OBSERVE, 'a reload during a running stage should return to its observation gate');

journey.setPhase(P.MCC_COMPLETE, { completeChapter: 'mcc' });
journey.setPhase(P.TANKER_OBSERVE);
const restoredCheckpoint = new DairyJourneyDirector({ storage, clock: () => now });
assert.equal(restoredCheckpoint.phase, P.TANKER_OBSERVE, 'completed checkpoints should persist on the device');
assert.deepEqual(restoredCheckpoint.getState().completed, ['mcc']);

journey.setPhase(P.MPP_PACKAGING_OBSERVE);
const restoredInteriorGate = new DairyJourneyDirector({ storage, clock: () => now });
assert.equal(restoredInteriorGate.phase, P.MPP_ENTRY_READY, 'an interrupted interior prerequisite should resume at facility entry');

journey.setPhase(P.TANKER_TRANSIT);
now = new Date('2026-09-01T06:00:00.000Z');
journey.update(0.1, player, null);
assert.equal(journey.getState().resetAfterCheckpoint, true, 'a day change should wait for the active stage checkpoint');
journey.setPhase(P.MPP_RECEIVING_OBSERVE);
assert.equal(journey.phase, P.MCC_OBSERVE, 'the next checkpoint should apply the queued daily reset');
assert.equal(JSON.parse(storage.getItem(DAIRY_JOURNEY_STORAGE_KEY)).dayKey, '2026-09-01');

console.log('Dairy journey test passed: dwell gates, one-shot triggers, checkpoint rollback, persistence, and Kolkata daily reset verified.');
