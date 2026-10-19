import {
    HIDDEN_REWARD_TYPES,
    MAX_HIDDEN_REWARDS_PER_DAY,
    PROCESS_REWARD_TYPES,
    REWARD_AMOUNTS,
    REWARD_TYPES,
} from './reward-config.js';
import { createDemoProfileIdentity, createGuestId } from './reward-identity.js';
import { isEligibilityCurrent, sanitizeLocationVerdict } from './reward-location.js';
import {
    calculateLedgerBalance,
    cloneRewardData,
    deepFreezeRewardData,
    RewardStateConflictError,
    sanitizeRewardMetadata,
} from './reward-state.js';
import {
    dayKeyToOrdinal,
    getDayInWeek,
    getDelhiDayKey,
    getWeekForProgressDay,
    resolveNextDailyProgress,
} from './reward-time.js';
import { getWheelSegments, getWheelWeekMultiplier, pickWheelSegment, randomUnitInterval } from './reward-wheel.js';

const PROCESS_TYPES = new Set(PROCESS_REWARD_TYPES);
const HIDDEN_TYPES = new Set(HIDDEN_REWARD_TYPES);

function timestamp(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) throw new TypeError('A valid clock is required.');
    return date;
}

function createAccount(identity, now) {
    return {
        id: identity.id,
        kind: identity.kind,
        contactType: identity.contactType ?? null,
        maskedContact: identity.maskedContact ?? null,
        createdAt: now.toISOString(),
        ledger: [],
        daily: { progressDay: 0, lastClaimDayKey: null },
    };
}

function latestLedgerDay(account) {
    let latest = null;
    let ordinal = -Infinity;
    for (const entry of account?.ledger ?? []) {
        const candidate = dayKeyToOrdinal(entry.dayKey);
        if (candidate > ordinal) {
            latest = entry.dayKey;
            ordinal = candidate;
        }
    }
    return latest;
}

function chooseDailyState(first, second) {
    if (!first?.lastClaimDayKey) return cloneRewardData(second);
    if (!second?.lastClaimDayKey) return cloneRewardData(first);
    const difference = dayKeyToOrdinal(first.lastClaimDayKey) -
        dayKeyToOrdinal(second.lastClaimDayKey);
    if (difference > 0) return cloneRewardData(first);
    if (difference < 0) return cloneRewardData(second);
    return {
        lastClaimDayKey: first.lastClaimDayKey,
        progressDay: Math.max(first.progressDay, second.progressDay),
    };
}

function mergeGuestAccount(profile, guest) {
    const existingClaims = new Set(profile.ledger.map((entry) => entry.claimKey));
    let mergedEntryCount = 0;
    for (const entry of guest.ledger) {
        if (existingClaims.has(entry.claimKey)) continue;
        profile.ledger.push(cloneRewardData(entry));
        existingClaims.add(entry.claimKey);
        mergedEntryCount += 1;
    }
    profile.ledger.sort((first, second) =>
        first.awardedAt.localeCompare(second.awardedAt) || first.id.localeCompare(second.id));
    profile.daily = chooseDailyState(profile.daily, guest.daily);
    return mergedEntryCount;
}

function accountHasProgress(account) {
    return Boolean(
        account?.ledger?.length ||
        account?.daily?.lastClaimDayKey ||
        Number(account?.daily?.progressDay) > 0
    );
}

function failure(reason, extra = {}) {
    return deepFreezeRewardData({ ok: false, reason, ...extra });
}

function success(entry, account, extra = {}) {
    return deepFreezeRewardData({
        ok: true,
        entry: cloneRewardData(entry),
        balance: calculateLedgerBalance(account),
        ...extra,
    });
}

/**
 * Coordinates reward-domain mutations over any repository implementing
 * async load() and save(state). Gameplay callers never supply coin amounts.
 */
export class RewardService {
    constructor({
        repository,
        clock = () => new Date(),
        cryptoApi = globalThis.crypto,
        lockManager = globalThis.navigator?.locks,
        random = () => randomUnitInterval(cryptoApi),
    } = {}) {
        if (!repository?.load || !repository?.save) {
            throw new TypeError('A reward repository with load() and save() is required.');
        }
        if (!cryptoApi?.randomUUID) throw new Error('The Web Crypto API is required.');
        this.repository = repository;
        this.clock = clock;
        this.cryptoApi = cryptoApi;
        this.lockManager = lockManager;
        // Pulled out so tests can inject an exact draw instead of real
        // randomness; production always defaults to Web Crypto.
        this.random = random;
        this.lockName = `dairy-rewards:${repository.storageKey ?? 'default'}`;
        this.state = null;
        this.initialization = null;
        this.writeQueue = Promise.resolve();
        this.listeners = new Set();
    }

    async initialize() {
        if (!this.initialization) {
            this.initialization = Promise.resolve(this.repository.load()).then((state) => {
                this.state = state;
                return this.getSnapshot();
            });
        }
        return this.initialization;
    }

    getSnapshot() {
        if (!this.state) return null;
        const activeAccount = this.state.activeIdentityId
            ? this.state.accounts[this.state.activeIdentityId]
            : null;
        const snapshot = cloneRewardData(this.state);
        snapshot.balance = calculateLedgerBalance(activeAccount);
        return deepFreezeRewardData(snapshot);
    }

    getActiveAccount() {
        if (!this.state?.activeIdentityId) return null;
        const account = this.state.accounts[this.state.activeIdentityId];
        if (!account) return null;
        const snapshot = cloneRewardData(account);
        snapshot.balance = calculateLedgerBalance(account);
        return deepFreezeRewardData(snapshot);
    }

    getBalance() {
        return calculateLedgerBalance(this.getActiveAccount());
    }

    subscribe(listener) {
        if (typeof listener !== 'function') throw new TypeError('Listener must be a function.');
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    emit(reason) {
        const snapshot = this.getSnapshot();
        for (const listener of this.listeners) {
            try {
                listener(snapshot, reason);
            } catch (error) {
                console.error('[rewards] listener failed', error);
            }
        }
    }

    async mutate(reason, mutation) {
        await this.initialize();
        const execute = async () => {
            const maxAttempts = 4;
            for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
                const latest = await this.repository.load();
                const draft = cloneRewardData(latest);
                const outcome = await mutation(draft);
                if (outcome?.save === false) {
                    this.state = latest;
                    this.emit('sync');
                    return outcome.result;
                }
                try {
                    this.state = await this.repository.save(draft, {
                        expectedRevision: latest.revision,
                    });
                    this.emit(reason);
                    return outcome?.result;
                } catch (error) {
                    if (!(error instanceof RewardStateConflictError) || attempt === maxAttempts - 1) throw error;
                }
            }
            throw new Error('Reward mutation retry limit reached.');
        };
        const operation = this.writeQueue.then(() => this.lockManager?.request
            ? this.lockManager.request(this.lockName, { mode: 'exclusive' }, execute)
            : execute());
        this.writeQueue = operation.catch(() => {});
        return operation;
    }

    async reload() {
        await this.initialize();
        const operation = this.writeQueue.then(async () => {
            this.state = await this.repository.load();
            this.emit('sync');
            return this.getSnapshot();
        });
        this.writeQueue = operation.catch(() => {});
        return operation;
    }

    async continueAsGuest() {
        return this.mutate('session', async (state) => {
            const now = timestamp(this.clock());
            if (!state.accounts[state.guestId]) {
                state.accounts[state.guestId] = createAccount({
                    id: state.guestId,
                    kind: 'guest',
                }, now);
            }
            state.activeIdentityId = state.guestId;
            return {
                result: deepFreezeRewardData({
                    identity: cloneRewardData(state.accounts[state.guestId]),
                    balance: calculateLedgerBalance(state.accounts[state.guestId]),
                }),
            };
        });
    }

    async loginWithContact(contact, { mergeGuest = true, ...identityOptions } = {}) {
        const identity = await createDemoProfileIdentity(contact, {
            ...identityOptions,
            cryptoApi: this.cryptoApi,
        });
        return this.mutate('session', async (state) => {
            const now = timestamp(this.clock());
            let profile = state.accounts[identity.id];
            if (!profile) {
                profile = createAccount(identity, now);
                state.accounts[identity.id] = profile;
            } else {
                profile.contactType = identity.contactType;
                profile.maskedContact = identity.maskedContact;
            }

            let mergedEntryCount = 0;
            const sourceGuestId = state.guestId;
            const sourceGuest = state.accounts[sourceGuestId];
            if (
                mergeGuest && sourceGuest && accountHasProgress(sourceGuest) &&
                !state.consumedGuestIds[sourceGuestId]
            ) {
                mergedEntryCount = mergeGuestAccount(profile, sourceGuest);
                state.consumedGuestIds[sourceGuestId] = {
                    profileId: identity.id,
                    consumedAt: now.toISOString(),
                };
                const replacementGuestId = createGuestId(this.cryptoApi);
                state.guestId = replacementGuestId;
                state.accounts[replacementGuestId] = createAccount({
                    id: replacementGuestId,
                    kind: 'guest',
                }, now);
            }
            state.activeIdentityId = identity.id;
            return {
                result: deepFreezeRewardData({
                    identity: cloneRewardData(profile),
                    mergedEntryCount,
                    balance: calculateLedgerBalance(profile),
                }),
            };
        });
    }

    async logout() {
        return this.mutate('session', async (state) => {
            state.activeIdentityId = null;
            return { result: true };
        });
    }

    async setEligibility(verdict) {
        const sanitized = sanitizeLocationVerdict(verdict);
        if (!sanitized) throw new TypeError('A valid location verdict is required.');
        return this.mutate('eligibility', async (state) => {
            state.eligibility = cloneRewardData(sanitized);
            return { result: sanitized };
        });
    }

    claimPrecondition(state, now) {
        const account = state.activeIdentityId ? state.accounts[state.activeIdentityId] : null;
        if (!account) return failure('no-session');
        if (!isEligibilityCurrent(state.eligibility, now)) {
            return failure('location-ineligible', { status: state.eligibility?.status ?? 'unchecked' });
        }
        const today = getDelhiDayKey(now);
        const latestDay = latestLedgerDay(account);
        if (latestDay && dayKeyToOrdinal(today) < dayKeyToOrdinal(latestDay)) {
            return failure('clock-regression');
        }
        return { account, today };
    }

    createLedgerEntry({ account, claimKey, type, amount, baseAmount, multiplier, dayKey, now, metadata }) {
        const entry = {
            id: `reward:${this.cryptoApi.randomUUID()}`,
            claimKey,
            type,
            amount,
            baseAmount,
            multiplier,
            dayKey,
            awardedAt: now.toISOString(),
            metadata: sanitizeRewardMetadata(metadata),
        };
        account.ledger = [...account.ledger, entry];
        return entry;
    }

    async claimDaily() {
        // Drawn before the mutation so a retried mutate() attempt (on a
        // storage conflict) still lands on the same segment for this call.
        const randomUnit = this.random();
        return this.mutate('claim', async (state) => {
            const now = timestamp(this.clock());
            const precondition = this.claimPrecondition(state, now);
            if (precondition.ok === false) return { save: false, result: precondition };
            const { account, today } = precondition;
            const progression = resolveNextDailyProgress(account.daily, today);
            if (progression.status !== 'claimable') {
                return { save: false, result: failure(progression.status) };
            }
            const claimKey = `reward:v1:${REWARD_TYPES.DAILY_SIGN_IN}:${today}`;
            const existing = account.ledger.find((entry) => entry.claimKey === claimKey);
            if (existing) {
                return { save: false, result: failure('already-claimed', { entry: existing }) };
            }
            const week = getWeekForProgressDay(progression.progressDay);
            const multiplier = getWheelWeekMultiplier(week);
            const segments = getWheelSegments(week);
            const segment = pickWheelSegment(segments, randomUnit);
            const isProduct = segment.kind === 'product';
            const entry = this.createLedgerEntry({
                account,
                claimKey,
                type: REWARD_TYPES.DAILY_SIGN_IN,
                amount: isProduct ? 0 : segment.value,
                baseAmount: isProduct ? 0 : segment.baseValue,
                multiplier,
                dayKey: today,
                now,
                metadata: {
                    progressDay: progression.progressDay,
                    week,
                    dayInWeek: getDayInWeek(progression.progressDay),
                    missedDays: progression.missedDays,
                    segmentIndex: segment.index,
                    ...(isProduct
                        ? { product: true, productId: segment.productId, productLabel: segment.productLabel }
                        : {}),
                },
            });
            account.daily = { progressDay: progression.progressDay, lastClaimDayKey: today };
            return { result: success(entry, account, { daily: cloneRewardData(account.daily) }) };
        });
    }

    async claimHiddenReward(slot, metadata = {}, type = REWARD_TYPES.HIDDEN) {
        const normalizedSlot = Math.trunc(Number(slot));
        if (normalizedSlot < 1 || normalizedSlot > MAX_HIDDEN_REWARDS_PER_DAY) {
            throw new RangeError(`Hidden reward slot must be 1-${MAX_HIDDEN_REWARDS_PER_DAY}.`);
        }
        if (!HIDDEN_TYPES.has(type)) throw new TypeError(`Unsupported hidden reward: ${type}`);
        return this.claimFixedReward(type, {
            claimSuffix: `:${normalizedSlot}`,
            metadata: { ...metadata, slot: normalizedSlot },
        });
    }

    async claimProcessReward(type, metadata = {}) {
        if (!PROCESS_TYPES.has(type)) throw new TypeError(`Unsupported process reward: ${type}`);
        return this.claimFixedReward(type, { metadata });
    }

    async claimFixedReward(type, { claimSuffix = '', metadata = {} } = {}) {
        const amount = REWARD_AMOUNTS[type];
        if (!Number.isSafeInteger(amount)) throw new TypeError(`Unsupported fixed reward: ${type}`);
        return this.mutate('claim', async (state) => {
            const now = timestamp(this.clock());
            const precondition = this.claimPrecondition(state, now);
            if (precondition.ok === false) return { save: false, result: precondition };
            const { account, today } = precondition;
            const claimKey = `reward:v1:${type}:${today}${claimSuffix}`;
            const existing = account.ledger.find((entry) => entry.claimKey === claimKey);
            if (existing) {
                return { save: false, result: failure('already-claimed', { entry: existing }) };
            }
            const entry = this.createLedgerEntry({
                account,
                claimKey,
                type,
                amount,
                baseAmount: amount,
                multiplier: 1,
                dayKey: today,
                now,
                metadata,
            });
            return { result: success(entry, account) };
        });
    }

    getTodayStatus(at = this.clock()) {
        const now = timestamp(at);
        const account = this.state?.activeIdentityId
            ? this.state.accounts[this.state.activeIdentityId]
            : null;
        const today = getDelhiDayKey(now);
        const progression = account
            ? resolveNextDailyProgress(account.daily, today)
            : { status: 'no-session', progressDay: 1, missedDays: 0 };
        const week = getWeekForProgressDay(progression.progressDay);
        const dailyPreview = {
            progressDay: progression.progressDay,
            week,
            dayInWeek: getDayInWeek(progression.progressDay),
            multiplier: getWheelWeekMultiplier(week),
            segments: getWheelSegments(week),
        };
        const todaysEntries = account?.ledger.filter((entry) => entry.dayKey === today) ?? [];
        return deepFreezeRewardData({
            dayKey: today,
            eligible: isEligibilityCurrent(this.state?.eligibility, now),
            daily: { ...progression, preview: dailyPreview },
            claimedTypes: [...new Set(todaysEntries.map((entry) => entry.type))],
            hiddenClaimed: todaysEntries.filter((entry) => entry.type === REWARD_TYPES.HIDDEN).length,
            hiddenClaimedByType: Object.fromEntries(HIDDEN_REWARD_TYPES.map((type) => [
                type,
                todaysEntries.filter((entry) => entry.type === type).length,
            ])),
            balance: calculateLedgerBalance(account),
        });
    }
}
