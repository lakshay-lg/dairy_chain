import {
    HIDDEN_REWARD_TYPES,
    MAX_HIDDEN_REWARDS_PER_DAY,
    REWARD_AMOUNTS,
    REWARD_SCHEMA_VERSION,
    REWARD_STORAGE_KEY,
    REWARD_TYPES,
    WHEEL_BASE_VALUES,
    WHEEL_PRODUCT_ID,
} from './reward-config.js';
import { createGuestId } from './reward-identity.js';
import { sanitizeLocationVerdict } from './reward-location.js';
import { getWeekForProgressDay, isDayKey } from './reward-time.js';
import { getWheelWeekMultiplier } from './reward-wheel.js';

const KNOWN_REWARD_TYPES = new Set(Object.values(REWARD_TYPES));
const HIDDEN_TYPES = new Set(HIDDEN_REWARD_TYPES);
const SAFE_ID_PATTERN = /^(?:guest|profile|installation):[a-zA-Z0-9-]{8,128}$/;

export class UnsupportedRewardSchemaError extends Error {
    constructor(version) {
        super(`Reward data schema ${version} is newer than supported schema ${REWARD_SCHEMA_VERSION}.`);
        this.name = 'UnsupportedRewardSchemaError';
        this.version = version;
    }
}

export class RewardStateConflictError extends Error {
    constructor(expectedRevision, actualRevision) {
        super(`Reward data changed from revision ${expectedRevision} to ${actualRevision}.`);
        this.name = 'RewardStateConflictError';
        this.expectedRevision = expectedRevision;
        this.actualRevision = actualRevision;
    }
}

function validIsoDate(value) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}

function safeId(value, prefix) {
    const id = String(value ?? '');
    return id.startsWith(`${prefix}:`) && SAFE_ID_PATTERN.test(id) ? id : null;
}

function serializableValue(value, depth = 0) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (depth >= 5) return null;
    if (Array.isArray(value)) {
        return value.slice(0, 50).map((entry) => serializableValue(entry, depth + 1));
    }
    if (!value || typeof value !== 'object') return null;
    const sanitized = {};
    for (const [key, entry] of Object.entries(value).slice(0, 50)) {
        if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
        sanitized[String(key).slice(0, 80)] = serializableValue(entry, depth + 1);
    }
    return sanitized;
}

export function sanitizeRewardMetadata(value) {
    return serializableValue(value && typeof value === 'object' ? value : {});
}

function sanitizeLedgerEntry(value) {
    if (!value || typeof value !== 'object' || !KNOWN_REWARD_TYPES.has(value.type)) return null;
    const amount = Math.trunc(Number(value.amount));
    const baseAmount = Math.trunc(Number(value.baseAmount));
    const multiplier = Math.trunc(Number(value.multiplier));
    const awardedAt = validIsoDate(value.awardedAt);
    const dayKey = String(value.dayKey ?? '');
    const id = String(value.id ?? '').slice(0, 250);
    const claimKey = String(value.claimKey ?? '').slice(0, 250);
    const metadata = sanitizeRewardMetadata(value.metadata);
    // A wheel spin that lands on the direct-product segment awards no coins,
    // so it's the one ledger entry allowed a zero amount.
    const isDailyProductWin = value.type === REWARD_TYPES.DAILY_SIGN_IN && metadata.product === true;
    const amountOk = Number.isSafeInteger(amount) && (isDailyProductWin ? amount === 0 : amount > 0);
    const baseAmountOk = Number.isSafeInteger(baseAmount) && (isDailyProductWin ? baseAmount === 0 : baseAmount > 0);
    if (
        !id || !claimKey || !awardedAt || !isDayKey(dayKey) ||
        !amountOk || !baseAmountOk ||
        multiplier <= 0 || multiplier > 100
    ) return null;
    const canonicalPrefix = `reward:v1:${value.type}:${dayKey}`;
    if (HIDDEN_TYPES.has(value.type)) {
        const slot = Math.trunc(Number(metadata.slot));
        if (
            slot < 1 || slot > MAX_HIDDEN_REWARDS_PER_DAY ||
            claimKey !== `${canonicalPrefix}:${slot}`
        ) return null;
    } else if (claimKey !== canonicalPrefix) {
        return null;
    }
    if (value.type === REWARD_TYPES.DAILY_SIGN_IN) {
        const progressDay = Math.trunc(Number(metadata.progressDay));
        if (progressDay < 1) return null;
        const expectedMultiplier = getWheelWeekMultiplier(getWeekForProgressDay(progressDay));
        if (multiplier !== expectedMultiplier) return null;
        if (isDailyProductWin) {
            if (metadata.productId !== WHEEL_PRODUCT_ID) return null;
        } else {
            if (!WHEEL_BASE_VALUES.includes(baseAmount)) return null;
            if (amount !== baseAmount * expectedMultiplier) return null;
        }
    } else {
        const expectedAmount = REWARD_AMOUNTS[value.type];
        if (amount !== expectedAmount || baseAmount !== expectedAmount || multiplier !== 1) return null;
    }
    return {
        id,
        claimKey,
        type: value.type,
        amount,
        baseAmount,
        multiplier,
        dayKey,
        awardedAt,
        metadata,
    };
}

function sanitizeDaily(value) {
    const progressDay = Math.max(0, Math.trunc(Number(value?.progressDay) || 0));
    const lastClaimDayKey = isDayKey(value?.lastClaimDayKey) ? value.lastClaimDayKey : null;
    return { progressDay: lastClaimDayKey ? progressDay : 0, lastClaimDayKey };
}

function createAccount({ id, kind, now, contactType = null, maskedContact = null }) {
    return {
        id,
        kind,
        contactType,
        maskedContact,
        createdAt: now.toISOString(),
        ledger: [],
        daily: { progressDay: 0, lastClaimDayKey: null },
    };
}

function sanitizeAccount(value, id, now) {
    if (!value || typeof value !== 'object') return null;
    const kind = id.startsWith('guest:') ? 'guest' : id.startsWith('profile:') ? 'profile' : null;
    if (!kind) return null;
    const seenClaims = new Set();
    const ledger = [];
    for (const candidate of Array.isArray(value.ledger) ? value.ledger : []) {
        const entry = sanitizeLedgerEntry(candidate);
        if (!entry || seenClaims.has(entry.claimKey)) continue;
        seenClaims.add(entry.claimKey);
        ledger.push(entry);
    }
    return {
        id,
        kind,
        contactType: kind === 'profile' && ['phone', 'email'].includes(value.contactType)
            ? value.contactType
            : null,
        maskedContact: kind === 'profile' && typeof value.maskedContact === 'string'
            ? value.maskedContact.slice(0, 254)
            : null,
        createdAt: validIsoDate(value.createdAt) ?? now.toISOString(),
        ledger,
        daily: sanitizeDaily(value.daily),
    };
}

function createRandomId(prefix, cryptoApi) {
    if (!cryptoApi?.randomUUID) throw new Error('The Web Crypto API is required for reward storage.');
    return `${prefix}:${cryptoApi.randomUUID()}`;
}

export function createEmptyRewardState({
    cryptoApi = globalThis.crypto,
    now = new Date(),
} = {}) {
    const timestamp = new Date(now);
    if (!Number.isFinite(timestamp.getTime())) throw new TypeError('A valid clock is required.');
    const guestId = createGuestId(cryptoApi);
    return {
        schemaVersion: REWARD_SCHEMA_VERSION,
        revision: 0,
        installationId: createRandomId('installation', cryptoApi),
        guestId,
        activeIdentityId: null,
        accounts: {
            [guestId]: createAccount({ id: guestId, kind: 'guest', now: timestamp }),
        },
        consumedGuestIds: {},
        eligibility: null,
        updatedAt: timestamp.toISOString(),
    };
}

function upgradeLegacyState(value) {
    // Pre-release snapshots used the final aggregate shape without a version.
    // Assigning v1 lets the normal validator retain only well-formed fields.
    return { ...value, schemaVersion: REWARD_SCHEMA_VERSION };
}

export function migrateRewardState(value, {
    cryptoApi = globalThis.crypto,
    now = new Date(),
} = {}) {
    const timestamp = new Date(now);
    if (!Number.isFinite(timestamp.getTime())) throw new TypeError('A valid clock is required.');
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return createEmptyRewardState({ cryptoApi, now: timestamp });
    }
    const incomingVersion = Number(value.schemaVersion ?? 0);
    if (incomingVersion > REWARD_SCHEMA_VERSION) {
        throw new UnsupportedRewardSchemaError(incomingVersion);
    }
    const source = incomingVersion < REWARD_SCHEMA_VERSION ? upgradeLegacyState(value) : value;
    const candidateRevision = Math.trunc(Number(source.revision));
    const revision = Number.isSafeInteger(candidateRevision) && candidateRevision >= 0
        ? candidateRevision
        : 0;
    const installationId = safeId(source.installationId, 'installation') ??
        createRandomId('installation', cryptoApi);
    let guestId = safeId(source.guestId, 'guest') ?? createGuestId(cryptoApi);
    const accounts = {};
    if (source.accounts && typeof source.accounts === 'object') {
        for (const [candidateId, candidate] of Object.entries(source.accounts)) {
            const id = safeId(candidateId, 'guest') ?? safeId(candidateId, 'profile');
            if (!id) continue;
            const account = sanitizeAccount(candidate, id, timestamp);
            if (account) accounts[id] = account;
        }
    }
    if (!accounts[guestId]) {
        accounts[guestId] = createAccount({ id: guestId, kind: 'guest', now: timestamp });
    }

    const consumedGuestIds = {};
    if (source.consumedGuestIds && typeof source.consumedGuestIds === 'object') {
        for (const [candidateGuestId, record] of Object.entries(source.consumedGuestIds)) {
            const consumedId = safeId(candidateGuestId, 'guest');
            const profileId = safeId(record?.profileId, 'profile');
            const consumedAt = validIsoDate(record?.consumedAt);
            if (consumedId && profileId && consumedAt) {
                consumedGuestIds[consumedId] = { profileId, consumedAt };
            }
        }
    }
    if (consumedGuestIds[guestId]) {
        guestId = createGuestId(cryptoApi);
        accounts[guestId] = createAccount({ id: guestId, kind: 'guest', now: timestamp });
    }
    const activeIdentityId = typeof source.activeIdentityId === 'string' &&
        accounts[source.activeIdentityId]
        ? source.activeIdentityId
        : null;
    return {
        schemaVersion: REWARD_SCHEMA_VERSION,
        revision,
        installationId,
        guestId,
        activeIdentityId,
        accounts,
        consumedGuestIds,
        eligibility: sanitizeLocationVerdict(source.eligibility),
        updatedAt: validIsoDate(source.updatedAt) ?? timestamp.toISOString(),
    };
}

export function calculateLedgerBalance(accountOrLedger) {
    const ledger = Array.isArray(accountOrLedger)
        ? accountOrLedger
        : accountOrLedger?.ledger;
    return (Array.isArray(ledger) ? ledger : []).reduce((total, entry) => {
        const amount = Number(entry?.amount);
        return total + (Number.isSafeInteger(amount) && amount > 0 ? amount : 0);
    }, 0);
}

export function cloneRewardData(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
}

export function deepFreezeRewardData(value) {
    if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
    for (const entry of Object.values(value)) deepFreezeRewardData(entry);
    return Object.freeze(value);
}

export class MemoryRewardStorage {
    constructor() {
        this.values = new Map();
    }

    getItem(key) {
        return this.values.has(key) ? this.values.get(key) : null;
    }

    setItem(key, value) {
        this.values.set(key, String(value));
    }

    removeItem(key) {
        this.values.delete(key);
    }
}

export class LocalRewardRepository {
    constructor({
        storage = globalThis.localStorage,
        storageKey = REWARD_STORAGE_KEY,
        cryptoApi = globalThis.crypto,
        clock = () => new Date(),
    } = {}) {
        if (!storage?.getItem || !storage?.setItem) {
            throw new TypeError('A Storage-compatible adapter is required.');
        }
        this.storage = storage;
        this.storageKey = storageKey;
        this.cryptoApi = cryptoApi;
        this.clock = clock;
        this.lastRecoveryReason = null;
    }

    async load() {
        const raw = this.storage.getItem(this.storageKey);
        if (!raw) return createEmptyRewardState({ cryptoApi: this.cryptoApi, now: this.clock() });
        try {
            return migrateRewardState(JSON.parse(raw), {
                cryptoApi: this.cryptoApi,
                now: this.clock(),
            });
        } catch (error) {
            if (error instanceof UnsupportedRewardSchemaError) throw error;
            this.lastRecoveryReason = error instanceof Error ? error.message : 'Invalid reward data';
            return createEmptyRewardState({ cryptoApi: this.cryptoApi, now: this.clock() });
        }
    }

    currentRevision() {
        const raw = this.storage.getItem(this.storageKey);
        if (!raw) return 0;
        try {
            return migrateRewardState(JSON.parse(raw), {
                cryptoApi: this.cryptoApi,
                now: this.clock(),
            }).revision;
        } catch (error) {
            if (error instanceof UnsupportedRewardSchemaError) throw error;
            return 0;
        }
    }

    async save(value, { expectedRevision = null } = {}) {
        const actualRevision = this.currentRevision();
        if (expectedRevision != null && actualRevision !== expectedRevision) {
            throw new RewardStateConflictError(expectedRevision, actualRevision);
        }
        const normalized = migrateRewardState(value, {
            cryptoApi: this.cryptoApi,
            now: this.clock(),
        });
        normalized.revision = actualRevision + 1;
        normalized.updatedAt = new Date(this.clock()).toISOString();
        this.storage.setItem(this.storageKey, JSON.stringify(normalized));
        return cloneRewardData(normalized);
    }

    async clear() {
        this.storage.removeItem(this.storageKey);
    }
}
