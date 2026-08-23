import {
    LocalRewardRepository,
    REWARD_AMOUNTS,
    REWARD_TYPES,
    RewardService,
    getDelhiDayKey,
    isEligibilityCurrent,
    verifyLocationEligibility,
} from './index.js';
import { FarmRewardTracker } from './farm-reward-tracker.js';
import { HiddenCollectibleManager } from './hidden-collectibles.js';
import { RewardUI } from './reward-ui.js';

const PROCESS_LABELS = Object.freeze({
    [REWARD_TYPES.HIDDEN]: 'Hidden discovery',
    [REWARD_TYPES.FARM]: 'Farm exploration',
    [REWARD_TYPES.MCC]: 'MCC process',
    [REWARD_TYPES.MPP]: 'MPP packaging',
    [REWARD_TYPES.DC]: 'DC fulfilment',
    [REWARD_TYPES.DELIVERY]: 'City delivery',
});

function eligibilityUiState(verdict, current) {
    if (current) return { status: 'eligible', message: 'Delhi NCR eligibility confirmed for today.' };
    if (!verdict) return { status: 'unknown', message: 'Location has not been checked yet.' };
    const status = {
        eligible: 'stale',
        'outside-region': 'outside',
        'permission-denied': 'denied',
        'position-unavailable': 'unavailable',
        timeout: 'unavailable',
        inaccurate: 'unavailable',
        unsupported: 'unavailable',
        error: 'unavailable',
    }[verdict.status] ?? 'unavailable';
    const message = verdict.status === 'inaccurate'
        ? `Location accuracy was ${verdict.accuracy ?? 'too many'} metres. Move to an open area and retry.`
        : '';
    return { status, message };
}

function accountSession(account) {
    if (!account) return { status: 'anonymous', label: '' };
    return account.kind === 'profile'
        ? { status: 'contact', label: account.maskedContact ?? 'Local contact profile' }
        : { status: 'guest', label: 'Guest on this device' };
}

function rewardToast(ui, entry, title = 'Reward earned') {
    ui.showToast({
        title,
        message: `${PROCESS_LABELS[entry.type] ?? 'Daily reward'} completed.`,
        coins: entry.amount,
        tone: 'reward',
    });
}

function plainPosition(position) {
    if (!position) return null;
    return {
        x: Number(position.x.toFixed(2)),
        y: Number(position.y.toFixed(2)),
        z: Number(position.z.toFixed(2)),
    };
}

export class RewardExperience {
    constructor({
        boundaryUrl,
        originalMapId,
        storage = globalThis.localStorage,
        cryptoApi = globalThis.crypto,
        fetchApi = globalThis.fetch?.bind(globalThis),
        geolocation = globalThis.navigator?.geolocation,
        uiRoot = globalThis.document?.body,
        onOpenChange = null,
        capturesExternalInput = null,
        clock = () => new Date(),
    } = {}) {
        if (!boundaryUrl || !originalMapId) {
            throw new Error('RewardExperience requires boundaryUrl and originalMapId.');
        }
        this.boundaryUrl = boundaryUrl;
        this.originalMapId = originalMapId;
        this.fetchApi = fetchApi;
        this.geolocation = geolocation;
        this.clock = clock;
        this.externalOpenChange = onOpenChange;
        this.capturesExternalInput = capturesExternalInput;
        this.repository = new LocalRewardRepository({ storage, cryptoApi, clock });
        this.service = new RewardService({ repository: this.repository, cryptoApi, clock });
        this.farm = new FarmRewardTracker();
        this.hidden = null;
        this.hiddenPromptState = null;
        this.lastHiddenContextKey = null;
        this.mapContext = null;
        this.boundary = null;
        this.boundaryPromise = null;
        this.debug = false;
        this.pendingClaims = new Set();
        this.claimedDayKey = null;
        this.claimedTypes = new Set();
        this.claimRetryAfter = new Map();
        this.liveEvidence = {};
        this.lastUiRefresh = 0;
        this.lastUiFingerprint = null;
        this.lastFarmBounds = null;
        this.initialized = false;

        this.ui = new RewardUI({
            root: uiRoot,
            context: { onboardingOpen: true, staticMode: true },
            callbacks: {
                requestLocation: () => this.requestLocation(),
                continueGuest: () => this.continueAsGuest(),
                contactLogin: (payload) => this.loginWithContact(payload),
                claimDaily: () => this.claimDaily(),
                manageSession: () => this.manageSession(),
                openChange: (state) => this.handleOpenChange(state),
            },
        });
        this.unsubscribe = this.service.subscribe(() => this.syncUi());
        this.storageEventTarget = uiRoot?.ownerDocument?.defaultView ?? globalThis.window;
        this.handleStorageEvent = (event) => {
            if (event.key !== this.repository.storageKey) return;
            void this.service.reload().catch((error) => {
                console.error('[rewards] failed to refresh cross-tab state', error);
            });
        };
        this.storageEventTarget?.addEventListener?.('storage', this.handleStorageEvent);
    }

    async initialize() {
        await this.service.initialize();
        this.initialized = true;
        this.syncUi();
        const snapshot = this.service.getSnapshot();
        const account = this.service.getActiveAccount();
        const today = this.service.getTodayStatus();
        const eligible = isEligibilityCurrent(snapshot?.eligibility, this.clock());
        const needsAttention = !eligible || !account || today.daily.status === 'claimable';
        this.ui.setOpen(needsAttention, { notify: false });
        this.handleOpenChange({ onboarding: needsAttention, drawer: false });
        return this.getDebugState();
    }

    handleOpenChange(state) {
        this.externalOpenChange?.(state);
    }

    capturesInput() {
        return Boolean(
            this.ui?.onboardingOpen ||
            this.ui?.drawerOpen ||
            this.capturesExternalInput?.()
        );
    }

    async loadBoundary() {
        if (this.boundary) return this.boundary;
        if (!this.fetchApi) throw new Error('This browser cannot load the Delhi NCR boundary.');
        if (!this.boundaryPromise) {
            this.boundaryPromise = this.fetchApi(this.boundaryUrl, { cache: 'no-cache' }).then(async (response) => {
                if (!response.ok) throw new Error(`Delhi NCR boundary failed to load (${response.status}).`);
                const boundary = await response.json();
                if (boundary?.type !== 'FeatureCollection' || !Array.isArray(boundary.features)) {
                    throw new Error('Delhi NCR boundary data is invalid.');
                }
                this.boundary = boundary;
                return boundary;
            }).catch((error) => {
                this.boundaryPromise = null;
                throw error;
            });
        }
        return this.boundaryPromise;
    }

    async requestLocation() {
        this.ui.setContext({ eligibility: { status: 'checking', message: '' } });
        try {
            const geoJson = await this.loadBoundary();
            const verdict = await verifyLocationEligibility({
                geoJson,
                boundaryVersion: geoJson.metadata?.revision ?? 'unknown',
                geolocation: this.geolocation,
                maximumAccuracyMeters: 5_000,
                now: this.clock,
            });
            await this.service.setEligibility(verdict);
            this.syncUi();
            return {};
        } catch (error) {
            this.ui.setContext({
                eligibility: { status: 'unavailable', message: error?.message || 'Location check failed.' },
            });
            throw error;
        }
    }

    ensureEligible() {
        const snapshot = this.service.getSnapshot();
        if (!isEligibilityCurrent(snapshot?.eligibility, this.clock())) {
            throw new Error('Confirm your Delhi NCR location before continuing.');
        }
    }

    async continueAsGuest() {
        this.ensureEligible();
        await this.service.continueAsGuest();
        this.syncUi();
        return {};
    }

    async loginWithContact(payload = {}) {
        this.ensureEligible();
        await this.service.loginWithContact(payload.contact, {
            type: payload.kind,
            mergeGuest: true,
        });
        this.syncUi();
        return {};
    }

    async manageSession() {
        // Logging out only clears the active pointer. Guest data remains on the
        // installation and is still merged once when a contact profile is chosen.
        await this.service.logout();
        this.ui.setContext({ session: { status: 'anonymous', label: '' }, onboardingOpen: true });
        return {};
    }

    async claimDaily() {
        const result = await this.service.claimDaily();
        if (result.ok) rewardToast(this.ui, result.entry, 'Daily check-in claimed');
        else if (result.reason !== 'already-claimed') throw new Error(this.claimFailureMessage(result.reason));
        this.syncUi();
        return {};
    }

    claimFailureMessage(reason) {
        return {
            'no-session': 'Choose a contact profile or guest mode first.',
            'location-ineligible': 'A current Delhi NCR location check is required.',
            'clock-regression': 'The device date moved backwards. Restore the correct date and retry.',
        }[reason] ?? 'This reward cannot be claimed right now.';
    }

    async claimProcess(type, metadata = {}) {
        const dayKey = getDelhiDayKey(this.clock());
        if (this.claimedDayKey === dayKey && this.claimedTypes.has(type)) return true;
        const retryKey = `${this.service.getActiveAccount()?.id ?? 'anonymous'}|${dayKey}|${type}`;
        if ((this.claimRetryAfter.get(retryKey) ?? 0) > Date.now()) return false;
        if (this.pendingClaims.has(type)) return false;
        this.pendingClaims.add(type);
        try {
            const result = await this.service.claimProcessReward(type, metadata);
            if (result.ok) rewardToast(this.ui, result.entry);
            if (!result.ok && result.reason !== 'already-claimed') {
                this.claimRetryAfter.set(retryKey, Date.now() + 30_000);
                this.ui.showToast({
                    title: 'Reward not saved yet',
                    message: this.claimFailureMessage(result.reason),
                    tone: 'warning',
                });
            } else {
                this.claimRetryAfter.delete(retryKey);
            }
            this.syncUi();
            return result.ok || result.reason === 'already-claimed';
        } catch (error) {
            this.claimRetryAfter.set(retryKey, Date.now() + 30_000);
            console.error(`[rewards] failed to claim ${type}`, error);
            this.ui.showToast({
                title: 'Reward not saved yet',
                message: 'Your completion was detected, but local reward storage failed. Try again shortly.',
                tone: 'warning',
            });
            return false;
        } finally {
            this.pendingClaims.delete(type);
        }
    }

    markFarmConversation(detail = {}) {
        if (!this.canEarn()) return false;
        const marked = this.farm.markConversationComplete();
        if (marked) this.syncUi();
        return marked;
    }

    handleFacilityExit(facilityId, evidence = {}) {
        const completion = {
            mccInterior: Number(evidence.completedCycles) >= 1,
            mppInterior: evidence.packagingComplete === true && Number(evidence.completedCrates) >= 10,
            coldStorageInterior: Number(evidence.completedWorkerCount) >= 4 &&
                Number(evidence.completedDeliveryCycles) >= 1,
        }[facilityId];
        const type = {
            mccInterior: REWARD_TYPES.MCC,
            mppInterior: REWARD_TYPES.MPP,
            coldStorageInterior: REWARD_TYPES.DC,
        }[facilityId];
        if (completion && type) {
            void this.claimProcess(type, {
                facilityId,
                completedCycles: Number(evidence.completedCycles) || 0,
                completedCrates: Number(evidence.completedCrates) || 0,
                completedWorkerCount: Number(evidence.completedWorkerCount) || 0,
                completedDeliveryCycles: Number(evidence.completedDeliveryCycles) || 0,
            });
        }
        return Boolean(completion);
    }

    async handleCityArrival(endpoint, actorPosition, playerPosition) {
        if (!endpoint || !playerPosition) return false;
        // Delivery gameplay must finish normally when the location-gated reward
        // programme is inactive. A retry is only useful for an eligible player.
        if (!this.canEarn()) return true;
        const distance = Math.hypot(
            endpoint.x - playerPosition.x,
            endpoint.y - playerPosition.y,
            endpoint.z - playerPosition.z,
        );
        this.liveEvidence.delivery = { reached: true, distance };
        if (distance <= 12) {
            return this.claimProcess(REWARD_TYPES.DELIVERY, {
                distance: Number(distance.toFixed(2)),
                endpoint: plainPosition(endpoint),
                rider: plainPosition(actorPosition),
            });
        }
        this.ui.showToast({
            title: 'Delivery reached the city',
            message: `Reach within 12 m of the destination to earn this reward. You were ${distance.toFixed(1)} m away.`,
            tone: 'warning',
        });
        this.syncUi();
        return false;
    }

    canEarn() {
        return Boolean(this.initialized && this.service.getActiveAccount() &&
            isEligibilityCurrent(this.service.getSnapshot()?.eligibility, this.clock()));
    }

    attachOriginalMap({
        root,
        mapId = this.originalMapId,
        sampleGround,
        validateCandidate = null,
        placementZones = null,
        avoidanceZones = [],
    } = {}) {
        this.detachMap();
        if (!root) return;
        this.mapContext = { root, mapId, sampleGround, validateCandidate, placementZones, avoidanceZones };
        this.hidden = new HiddenCollectibleManager({
            root,
            allowedMapId: this.originalMapId,
            sampleGround,
            validateCandidate,
            placementZones: placementZones ?? undefined,
            avoidanceZones,
            debug: this.debug,
            onCollect: (detail) => this.collectHidden(detail),
            onPromptChange: (prompt) => this.setHiddenPrompt(prompt),
            onPlacementError: (error) => console.warn('[rewards] hidden collectible placement failed', error),
            capturesInput: () => this.capturesInput(),
        });
        this.refreshHiddenContext();
    }

    detachMap() {
        this.hidden?.dispose();
        this.hidden = null;
        this.mapContext = null;
        this.lastHiddenContextKey = null;
        this.setHiddenPrompt(null);
    }

    claimedHiddenSlots(account, dayKey) {
        return (account?.ledger ?? [])
            .filter((entry) => entry.type === REWARD_TYPES.HIDDEN && entry.dayKey === dayKey)
            .map((entry) => Number(entry.metadata?.slot))
            .filter((slot) => slot === 1 || slot === 2);
    }

    refreshHiddenContext() {
        if (!this.hidden || !this.initialized) return;
        if ([...this.pendingClaims].some((key) => String(key).startsWith('hidden:'))) return;
        const snapshot = this.service.getSnapshot();
        const account = this.service.getActiveAccount();
        const dayKey = getDelhiDayKey(this.clock());
        const eligible = this.canEarn();
        const claimedIds = this.claimedHiddenSlots(account, dayKey);
        const contextKey = [
            account?.id ?? snapshot?.installationId ?? 'anonymous',
            dayKey,
            this.mapContext?.mapId ?? '',
            eligible || this.debug,
            claimedIds.join(','),
        ].join('|');
        if (contextKey === this.lastHiddenContextKey) return;
        this.lastHiddenContextKey = contextKey;
        this.hidden.setContext({
            userId: account?.id ?? snapshot?.installationId ?? 'anonymous',
            dayKey,
            mapId: this.mapContext?.mapId,
            eligible: eligible || this.debug,
            claimedIds,
            placementZones: this.mapContext?.placementZones ?? undefined,
            avoidanceZones: this.mapContext?.avoidanceZones ?? [],
        });
    }

    async collectHidden(detail = {}) {
        if (!this.canEarn()) {
            this.ui.setOpen(true);
            return false;
        }
        if (detail.userId !== this.service.getActiveAccount()?.id) return false;
        const slot = Number(detail.slot ?? detail.id);
        const key = `hidden:${slot}`;
        if (this.pendingClaims.has(key)) return false;
        this.pendingClaims.add(key);
        try {
            const result = await this.service.claimHiddenReward(slot, {
                placementId: String(detail.id ?? `slot-${slot}`),
            });
            if (result.ok) rewardToast(this.ui, result.entry, 'Hidden reward found');
            this.syncUi();
            return result.ok || result.reason === 'already-claimed';
        } finally {
            this.pendingClaims.delete(key);
        }
    }

    setHiddenPrompt(prompt) {
        this.hiddenPromptState = prompt?.visible ? prompt : null;
    }

    async interactHidden() {
        if (!this.hidden || !this.hiddenPromptState) return false;
        return this.hidden.interact();
    }

    setDebug(enabled) {
        this.debug = Boolean(enabled);
        this.hidden?.setDebug(this.debug);
        this.refreshHiddenContext();
    }

    update(delta, {
        playerPosition,
        farmBounds = null,
        workflow = {},
        elapsedTime = 0,
    } = {}) {
        if (!this.initialized) return;
        this.hidden?.update(delta, playerPosition);
        this.liveEvidence = { ...this.liveEvidence, ...workflow };
        const account = this.service.getActiveAccount();
        const dayKey = getDelhiDayKey(this.clock());
        this.farm.setContext(account?.id ?? null, dayKey);
        if (farmBounds && farmBounds !== this.lastFarmBounds) {
            this.lastFarmBounds = farmBounds;
            this.farm.setFarmBounds(farmBounds);
        }
        const farmState = this.farm.update(playerPosition, delta, { enabled: this.canEarn() && Boolean(this.mapContext) });
        if (farmState.complete) void this.claimProcess(REWARD_TYPES.FARM, {
            conversationComplete: true,
            exploredZones: Object.keys(farmState.zones),
            dwellSecondsPerZone: this.farm.requiredDwellSeconds,
        });
        if (elapsedTime - this.lastUiRefresh >= 0.25) {
            this.lastUiRefresh = elapsedTime;
            this.syncUi();
        }
    }

    progressItems(today, farmState) {
        const claimed = new Set(today.claimedTypes);
        const complete = (type) => claimed.has(type);
        const zoneComplete = Object.values(farmState.zones).filter((zone) => zone.complete).length;
        const farmCurrent = Number(farmState.conversationComplete) + zoneComplete;
        const mccCycles = Number(this.liveEvidence.mcc?.completedCycles) || 0;
        const mppCrates = Number(this.liveEvidence.mpp?.completedCrates) || 0;
        const dcWorkers = Number(this.liveEvidence.dc?.completedWorkerCount) || 0;
        const dcOrders = Number((this.liveEvidence.dc?.completedDeliveryCycles || 0) >= 1);
        return [
            {
                id: REWARD_TYPES.HIDDEN, label: 'Hidden discoveries', coins: REWARD_AMOUNTS[REWARD_TYPES.HIDDEN] * 2,
                current: today.hiddenClaimed, target: 2, complete: today.hiddenClaimed >= 2,
                detail: `${today.hiddenClaimed}/2 found today`,
            },
            {
                id: REWARD_TYPES.FARM, label: 'Explore the farms', coins: REWARD_AMOUNTS[REWARD_TYPES.FARM],
                current: complete(REWARD_TYPES.FARM) ? 4 : farmCurrent, target: 4, complete: complete(REWARD_TYPES.FARM),
                detail: farmState.conversationComplete ? `Caretaker complete · ${zoneComplete}/3 fields` : `${zoneComplete}/3 fields · talk to caretaker`,
            },
            {
                id: REWARD_TYPES.MCC, label: 'Complete MCC flow', coins: REWARD_AMOUNTS[REWARD_TYPES.MCC],
                current: complete(REWARD_TYPES.MCC) ? 1 : Math.min(1, mccCycles), target: 1, complete: complete(REWARD_TYPES.MCC),
                detail: complete(REWARD_TYPES.MCC) ? 'Claimed today' : 'Complete a cycle and exit MCC',
            },
            {
                id: REWARD_TYPES.MPP, label: 'Complete MPP flow', coins: REWARD_AMOUNTS[REWARD_TYPES.MPP],
                current: complete(REWARD_TYPES.MPP) ? 10 : Math.min(10, mppCrates), target: 10, complete: complete(REWARD_TYPES.MPP),
                detail: complete(REWARD_TYPES.MPP) ? 'Claimed today' : `${Math.min(10, mppCrates)}/10 crates · then exit`,
            },
            {
                id: REWARD_TYPES.DC, label: 'Complete DC flow', coins: REWARD_AMOUNTS[REWARD_TYPES.DC],
                current: complete(REWARD_TYPES.DC) ? 5 : Math.min(5, dcWorkers + dcOrders), target: 5, complete: complete(REWARD_TYPES.DC),
                detail: complete(REWARD_TYPES.DC) ? 'Claimed today' : `${Math.min(4, dcWorkers)}/4 workers · ${dcOrders}/1 order`,
            },
            {
                id: REWARD_TYPES.DELIVERY, label: 'Meet the city delivery', coins: REWARD_AMOUNTS[REWARD_TYPES.DELIVERY],
                current: complete(REWARD_TYPES.DELIVERY) ? 1 : 0, target: 1, complete: complete(REWARD_TYPES.DELIVERY),
                detail: complete(REWARD_TYPES.DELIVERY) ? 'Claimed today' : 'Be within 12 m when the rider arrives',
            },
        ];
    }

    syncUi() {
        if (!this.initialized) return;
        const snapshot = this.service.getSnapshot();
        const account = this.service.getActiveAccount();
        const today = this.service.getTodayStatus();
        this.claimedDayKey = today.dayKey;
        this.claimedTypes = new Set(today.claimedTypes);
        const currentEligibility = isEligibilityCurrent(snapshot?.eligibility, this.clock());
        const dailyPreview = today.daily.preview;
        const farmState = this.farm.getState();
        const uiContext = {
            balance: today.balance,
            eligibility: eligibilityUiState(snapshot?.eligibility, currentEligibility),
            session: accountSession(account),
            streak: {
                day: dailyPreview.progressDay,
                week: dailyPreview.week,
                multiplier: dailyPreview.multiplier,
            },
            daily: {
                claimable: today.daily.status === 'claimable',
                claimed: today.daily.status === 'already-claimed',
                amount: dailyPreview.amount,
            },
            progress: this.progressItems(today, farmState),
        };
        const fingerprint = JSON.stringify(uiContext);
        if (fingerprint !== this.lastUiFingerprint) {
            this.lastUiFingerprint = fingerprint;
            this.ui.setContext(uiContext);
        }
        this.refreshHiddenContext();
    }

    getDebugState() {
        return {
            initialized: this.initialized,
            canEarn: this.canEarn(),
            today: this.initialized ? this.service.getTodayStatus() : null,
            activeAccount: this.service.getActiveAccount(),
            eligibility: this.service.getSnapshot()?.eligibility ?? null,
            farm: this.farm.getState(),
            hidden: this.hidden?.getDebugState() ?? null,
            ui: this.ui?.getDebugState() ?? null,
            pendingClaims: [...this.pendingClaims],
        };
    }

    dispose() {
        this.detachMap();
        this.unsubscribe?.();
        this.storageEventTarget?.removeEventListener?.('storage', this.handleStorageEvent);
        this.ui?.dispose();
    }
}

export default RewardExperience;
