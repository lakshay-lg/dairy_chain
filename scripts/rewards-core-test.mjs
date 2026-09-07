import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
    LocalRewardRepository,
    MemoryRewardStorage,
    REWARD_TYPES,
    RewardService,
    UnsupportedRewardSchemaError,
    createDemoProfileIdentity,
    getDailyReward,
    getDelhiDayKey,
    getPreviousWeekCheckpoint,
    migrateRewardState,
    normalizeContact,
    pointInGeoJson,
    resolveNextDailyProgress,
    verifyLocationEligibility,
} from '../src/systems/rewards/index.js';

assert.equal(getDelhiDayKey('2026-08-22T18:29:59.000Z'), '2026-08-22');
assert.equal(getDelhiDayKey('2026-08-22T18:30:00.000Z'), '2026-08-23');
assert.deepEqual(getDailyReward(1), {
    progressDay: 1,
    week: 1,
    dayInWeek: 1,
    baseAmount: 10,
    multiplier: 1,
    amount: 10,
});
assert.equal(getDailyReward(8).amount, 20);
assert.equal(getDailyReward(15).amount, 30);
assert.equal(getDailyReward(29).amount, 50);
assert.equal(getDailyReward(36).amount, 50, 'weekly multiplier must remain capped at 5x');
assert.equal(getPreviousWeekCheckpoint(6), 1);
assert.equal(getPreviousWeekCheckpoint(10), 7);
assert.equal(getPreviousWeekCheckpoint(18), 14);
assert.equal(resolveNextDailyProgress({
    progressDay: 10,
    lastClaimDayKey: '2026-08-20',
}, '2026-08-23').progressDay, 7);
assert.equal(resolveNextDailyProgress({
    progressDay: 10,
    lastClaimDayKey: '2026-08-23',
}, '2026-08-23').status, 'already-claimed');
assert.equal(resolveNextDailyProgress({
    progressDay: 10,
    lastClaimDayKey: '2026-08-24',
}, '2026-08-23').status, 'clock-regression');

assert.deepEqual(normalizeContact(' TEST@Example.COM '), {
    type: 'email',
    value: 'test@example.com',
});
assert.deepEqual(normalizeContact('98765 43210'), {
    type: 'phone',
    value: '+919876543210',
});
const firstIdentity = await createDemoProfileIdentity('test@example.com');
const secondIdentity = await createDemoProfileIdentity(' TEST@example.com ');
assert.equal(firstIdentity.id, secondIdentity.id);
assert.equal(firstIdentity.maskedContact, 'te**@example.com');

const boundary = {
    type: 'Feature',
    properties: { name: 'test NCR boundary' },
    geometry: {
        type: 'Polygon',
        coordinates: [
            [[76, 27], [78, 27], [78, 29], [76, 29], [76, 27]],
            [[76.5, 27.5], [77, 27.5], [77, 28], [76.5, 28], [76.5, 27.5]],
        ],
    },
};
assert.equal(pointInGeoJson([77.2, 28.6], boundary), true);
assert.equal(pointInGeoJson([75, 28], boundary), false);
assert.equal(pointInGeoJson([76, 28], boundary), true, 'outer boundary is eligible');
assert.equal(pointInGeoJson([76.75, 27.75], boundary), false, 'polygon holes are excluded');

const ncrBoundary = JSON.parse(fs.readFileSync('public/assets/data/delhi-ncr-boundary.geojson', 'utf8'));
for (const [name, coordinate] of Object.entries({
    Delhi: [77.209, 28.6139],
    Gurugram: [77.0266, 28.4595],
    Noida: [77.391, 28.5355],
    Alwar: [76.6346, 27.553],
})) {
    assert.equal(pointInGeoJson(coordinate, ncrBoundary), true, `${name} must be inside the bundled NCR boundary`);
}
for (const [name, coordinate] of Object.entries({
    Jaipur: [75.7873, 26.9124],
    Mumbai: [72.8777, 19.076],
})) {
    assert.equal(pointInGeoJson(coordinate, ncrBoundary), false, `${name} must be outside the bundled NCR boundary`);
}

const eligibleVerdict = await verifyLocationEligibility({
    geoJson: boundary,
    boundaryVersion: 'test-v1',
    geolocation: {
        getCurrentPosition(success) {
            success({ coords: { longitude: 77.2, latitude: 28.6, accuracy: 12.4 } });
        },
    },
    now: () => new Date('2026-08-23T06:00:00.000Z'),
});
assert.equal(eligibleVerdict.status, 'eligible');
assert.equal(eligibleVerdict.accuracy, 12);
assert.equal('longitude' in eligibleVerdict, false, 'location verifier must not expose coordinates');
assert.equal(JSON.stringify(eligibleVerdict).includes('77.2'), false);
const deniedVerdict = await verifyLocationEligibility({
    geoJson: boundary,
    boundaryVersion: 'test-v1',
    geolocation: {
        getCurrentPosition(_success, fail) {
            fail({ code: 1 });
        },
    },
    now: () => new Date('2026-08-23T06:00:00.000Z'),
});
assert.equal(deniedVerdict.status, 'permission-denied');

assert.throws(
    () => migrateRewardState({ schemaVersion: 999 }),
    UnsupportedRewardSchemaError,
);
const recovered = migrateRewardState({ schemaVersion: 0, accounts: 'invalid' });
assert.equal(recovered.schemaVersion, 1);
assert.ok(recovered.accounts[recovered.guestId]);

let currentTime = new Date('2026-08-23T06:00:00.000Z');
const clock = () => new Date(currentTime);

const sharedStorage = new MemoryRewardStorage();
const sharedFirst = new RewardService({
    repository: new LocalRewardRepository({ storage: sharedStorage, clock }),
    clock,
});
const sharedSecond = new RewardService({
    repository: new LocalRewardRepository({ storage: sharedStorage, clock }),
    clock,
});
await Promise.all([sharedFirst.initialize(), sharedSecond.initialize()]);
await sharedFirst.continueAsGuest();
await sharedFirst.setEligibility(eligibleVerdict);
const [sharedHidden, sharedDaily] = await Promise.all([
    sharedFirst.claimHiddenReward(1),
    sharedSecond.claimDaily(),
]);
assert.equal(sharedHidden.ok, true);
assert.equal(sharedDaily.ok, true);
const sharedReload = new RewardService({
    repository: new LocalRewardRepository({ storage: sharedStorage, clock }),
    clock,
});
await sharedReload.initialize();
assert.equal(sharedReload.getBalance(), 30, 'concurrent tabs must preserve both reward claims');
assert.deepEqual(
    new Set(sharedReload.getTodayStatus().claimedTypes),
    new Set([REWARD_TYPES.HIDDEN, REWARD_TYPES.DAILY_SIGN_IN]),
);

const storage = new MemoryRewardStorage();
const repository = new LocalRewardRepository({ storage, clock });
const rewards = new RewardService({ repository, clock });
await rewards.initialize();
assert.equal((await rewards.claimDaily()).reason, 'no-session');
await rewards.continueAsGuest();
assert.equal((await rewards.claimDaily()).reason, 'location-ineligible');
await rewards.setEligibility(eligibleVerdict);

const daily = await rewards.claimDaily();
assert.equal(daily.ok, true);
assert.equal(daily.entry.amount, 10);
assert.equal((await rewards.claimDaily()).reason, 'already-claimed');

const [hiddenA, hiddenDuplicate] = await Promise.all([
    rewards.claimHiddenReward(1, { source: 'test' }),
    rewards.claimHiddenReward(1, { source: 'duplicate' }),
]);
assert.equal(hiddenA.ok, true);
assert.equal(hiddenDuplicate.reason, 'already-claimed');
assert.equal((await rewards.claimHiddenReward(2)).entry.amount, 20);
await assert.rejects(() => rewards.claimHiddenReward(3), RangeError);
assert.equal((await rewards.claimHiddenReward(1, { map: 'ghee' }, REWARD_TYPES.GHEE_HIDDEN)).entry.amount, 20);
assert.equal((await rewards.claimHiddenReward(2, { map: 'ghee' }, REWARD_TYPES.GHEE_HIDDEN)).entry.amount, 20);

const expectedProcessAmounts = new Map([
    [REWARD_TYPES.FARM, 75],
    [REWARD_TYPES.MCC, 100],
    [REWARD_TYPES.GHEE_MCC, 100],
    [REWARD_TYPES.MPP, 150],
    [REWARD_TYPES.GPP, 150],
    [REWARD_TYPES.GPP_VIDEO, 50],
    [REWARD_TYPES.DC, 125],
    [REWARD_TYPES.DELIVERY, 150],
]);
for (const [type, amount] of expectedProcessAmounts) {
    const claim = await rewards.claimProcessReward(type, { completed: true });
    assert.equal(claim.entry.amount, amount);
    assert.equal((await rewards.claimProcessReward(type)).reason, 'already-claimed');
}
assert.equal(rewards.getBalance(), 990);

const guestBeforeMerge = rewards.getActiveAccount().id;
const login = await rewards.loginWithContact('rewards@example.com');
assert.equal(login.mergedEntryCount, 13);
assert.equal(login.balance, 990);
assert.equal(rewards.getActiveAccount().kind, 'profile');
const mergedSnapshot = rewards.getSnapshot();
assert.equal(mergedSnapshot.consumedGuestIds[guestBeforeMerge].profileId, login.identity.id);
assert.notEqual(mergedSnapshot.guestId, guestBeforeMerge);
assert.equal(mergedSnapshot.accounts[mergedSnapshot.guestId].ledger.length, 0);
assert.equal(
    storage.getItem('dairyRewards:v1').includes('rewards@example.com'),
    false,
    'raw contact details must never be persisted',
);

await rewards.logout();
await rewards.continueAsGuest();
assert.equal(rewards.getBalance(), 0, 'post-merge guest session must start with a new identity');
const emptyGuestSnapshot = rewards.getSnapshot();
const emptyGuestId = emptyGuestSnapshot.guestId;
const accountCountBeforeEmptyLogins = Object.keys(emptyGuestSnapshot.accounts).length;
const consumedCountBeforeEmptyLogins = Object.keys(emptyGuestSnapshot.consumedGuestIds).length;
for (let attempt = 0; attempt < 3; attempt += 1) {
    await rewards.loginWithContact('rewards@example.com');
    assert.equal(rewards.getBalance(), 990, 'an empty replacement guest must not duplicate rewards');
    if (attempt < 2) {
        await rewards.logout();
        await rewards.continueAsGuest();
    }
}
assert.equal(rewards.getBalance(), 990, 'an empty replacement guest must not duplicate rewards');
const afterEmptyLogins = rewards.getSnapshot();
assert.equal(afterEmptyLogins.guestId, emptyGuestId, 'empty contact logins must reuse the waiting guest');
assert.equal(Object.keys(afterEmptyLogins.accounts).length, accountCountBeforeEmptyLogins);
assert.equal(Object.keys(afterEmptyLogins.consumedGuestIds).length, consumedCountBeforeEmptyLogins);

currentTime = new Date('2026-08-24T06:00:00.000Z');
const refreshedVerdict = {
    ...eligibleVerdict,
    checkedAt: currentTime.toISOString(),
    checkedAtDayKey: '2026-08-24',
};
await rewards.setEligibility(refreshedVerdict);
const nextDaily = await rewards.claimDaily();
assert.equal(nextDaily.daily.progressDay, 2);
assert.equal(nextDaily.entry.amount, 15);

const restored = new RewardService({
    repository: new LocalRewardRepository({ storage, clock }),
    clock,
});
await restored.initialize();
assert.equal(restored.getBalance(), 1005);
assert.throws(() => {
    restored.getSnapshot().accounts = {};
}, TypeError, 'public reward state must be immutable');

const tampered = JSON.parse(storage.getItem('dairyRewards:v1'));
const profile = tampered.accounts[tampered.activeIdentityId];
profile.ledger.push({
    ...profile.ledger[0],
    id: 'forged-entry',
    claimKey: 'forged-claim',
    amount: 1_000_000,
});
const sanitizedTamperedState = migrateRewardState(tampered);
assert.equal(
    sanitizedTamperedState.accounts[tampered.activeIdentityId].ledger.length,
    profile.ledger.length - 1,
    'non-canonical and incorrectly valued ledger rows must be discarded',
);

console.log('Reward core tests passed.');
