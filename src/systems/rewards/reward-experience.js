import {
    HIDDEN_REWARD_TYPES,
    LocalRewardRepository,
    REWARD_AMOUNTS,
    REWARD_TYPES,
    RewardService,
    getDelhiDayKey,
    isEligibilityCurrent,
    verifyLocationEligibility,
} from './index.js';
import { ASSETS } from '../../config/assets.js';
import { FarmRewardTracker } from './farm-reward-tracker.js';
import { HiddenCollectibleManager } from './hidden-collectibles.js';
import { RewardUI } from './reward-ui.js';

const HIDDEN_TYPES = new Set(HIDDEN_REWARD_TYPES);

const PROCESS_LABELS = Object.freeze({
    [REWARD_TYPES.HIDDEN]: 'Hidden discovery',
    [REWARD_TYPES.GHEE_HIDDEN]: 'Ghee-map discovery',
    [REWARD_TYPES.FARM]: 'Farm exploration',
    [REWARD_TYPES.MCC]: 'MCC process',
    [REWARD_TYPES.GHEE_MCC]: 'Ghee-map MCC process',
    [REWARD_TYPES.MPP]: 'MPP packaging',
    [REWARD_TYPES.GPP]: 'Ghee processing',
    [REWARD_TYPES.GPP_VIDEO]: 'GPP testing video',
    [REWARD_TYPES.DC]: 'DC fulfilment',
    [REWARD_TYPES.DELIVERY]: 'City delivery',
});

function eligibilityUiState(verdict, current) {
    if (current) return { status: 'eligible', message: 'Reward availability confirmed.' };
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

function dailySpinToast(ui, entry) {
    if (entry.metadata?.product) {
        ui.showToast({
            title: 'Amazing spin!',
            message: `You won a ${entry.metadata.productLabel ?? 'direct product'} prize!`,
            tone: 'reward',
        });
        return;
    }
    rewardToast(ui, entry, 'Daily spin claimed');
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
        gheeMapId = null,
        storage = globalThis.localStorage,
        cryptoApi = globalThis.crypto,
        fetchApi = globalThis.fetch?.bind(globalThis),
        geolocation = globalThis.navigator?.geolocation,
        uiRoot = globalThis.document?.body,
        onOpenChange = null,
        capturesExternalInput = null,
        clock = () => new Date(),
        random,
    } = {}) {
        if (!boundaryUrl || !originalMapId) {
            throw new Error('RewardExperience requires boundaryUrl and originalMapId.');
        }
        this.boundaryUrl = boundaryUrl;
        this.originalMapId = originalMapId;
        this.gheeMapId = gheeMapId;
        this.activeMapId = originalMapId;
        this.fetchApi = fetchApi;
        this.geolocation = geolocation;
        this.clock = clock;
        this.externalOpenChange = onOpenChange;
        this.capturesExternalInput = capturesExternalInput;
        this.repository = new LocalRewardRepository({ storage, cryptoApi, clock });
        this.service = new RewardService({ repository: this.repository, cryptoApi, clock, random });
        this.farm = new FarmRewardTracker();
        this.hidden = null;
        this.hiddenPromptState = null;
        this.hiddenRewardType = REWARD_TYPES.HIDDEN;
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
        this.locationCheckPromise = null;
        this.initialized = false;

        this.ui = new RewardUI({
            root: uiRoot,
            context: { onboardingOpen: false, staticMode: true, productImageUrl: ASSETS.ui.rewards.wheelProduct },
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
        // A device-local guest keeps rewards usable without putting an account
        // choice in front of gameplay. Players can still save or switch the
        // profile later from the rewards drawer.
        if (!this.service.getActiveAccount()) await this.service.continueAsGuest();
        this.initialized = true;
        this.syncUi();
        const snapshot = this.service.getSnapshot();
        const eligible = isEligibilityCurrent(snapshot?.eligibility, this.clock());
        this.ui.setOpen(false, { notify: false });
        this.handleOpenChange({ onboarding: false, drawer: false });
        // Browser permission persistence remains authoritative. A first visit
        // prompts once; subsequent launches with permission already granted
        // refresh silently. The saved verdict avoids another check the same day.
        if (!eligible) void this.requestLocation({ background: true });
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
        if (!this.fetchApi) throw new Error('This browser cannot load reward availability data.');
        if (!this.boundaryPromise) {
            this.boundaryPromise = this.fetchApi(this.boundaryUrl, { cache: 'no-cache' }).then(async (response) => {
                if (!response.ok) throw new Error(`Reward availability data failed to load (${response.status}).`);
                const boundary = await response.json();
                if (boundary?.type !== 'FeatureCollection' || !Array.isArray(boundary.features)) {
                    throw new Error('Reward availability data is invalid.');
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

    async requestLocation({ background = false } = {}) {
        if (this.locationCheckPromise) return this.locationCheckPromise;
        const operation = this.performLocationCheck(background);
        this.locationCheckPromise = operation;
        try {
            return await operation;
        } finally {
            if (this.locationCheckPromise === operation) this.locationCheckPromise = null;
            if (this.initialized) this.syncUi();
        }
    }

    async performLocationCheck(background) {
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
            return verdict;
        } catch (error) {
            this.ui.setContext({
                eligibility: { status: 'unavailable', message: error?.message || 'Location check failed.' },
            });
            if (!background) throw error;
            console.warn('[rewards] background location check failed', error);
            return null;
        }
    }

    ensureEligible() {
        const snapshot = this.service.getSnapshot();
        if (!isEligibilityCurrent(snapshot?.eligibility, this.clock())) {
            throw new Error('Location approval is required before continuing.');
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
        // The reward is recorded the instant the wheel is spun (today's one
        // spin is consumed either way), but the balance/toast stay hidden
        // until the player taps Claim on the reveal — matching the two-step
        // Spin -> Claim flow from the design.
        const result = await this.service.claimDaily();
        if (result.ok) {
            await this.ui.playSpinResult(result.entry.metadata.segmentIndex);
            await this.ui.showSpinResult(result.entry);
            dailySpinToast(this.ui, result.entry);
        } else if (result.reason !== 'already-claimed') {
            throw new Error(this.claimFailureMessage(result.reason));
        }
        this.syncUi();
        return {};
    }

    claimFailureMessage(reason) {
        return {
            'no-session': 'Choose a contact profile or guest mode first.',
            'location-ineligible': 'Location approval is required to earn this reward.',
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
        const gheeMap = this.activeMapId === this.gheeMapId;
        const completion = {
            mccInterior: Number(evidence.completedCycles) >= 1,
            mppInterior: evidence.packagingComplete === true && Number(evidence.completedCrates) >= 10,
            gppInterior: evidence.workflowComplete === true,
            coldStorageInterior: Number(evidence.completedWorkerCount) >= 4 &&
                Number(evidence.completedDeliveryCycles) >= 1,
        }[facilityId];
        const type = {
            mccInterior: gheeMap ? REWARD_TYPES.GHEE_MCC : REWARD_TYPES.MCC,
            mppInterior: REWARD_TYPES.MPP,
            gppInterior: REWARD_TYPES.GPP,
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

    claimGppVideo(metadata = {}) {
        if (this.activeMapId !== this.gheeMapId) return Promise.resolve(false);
        return this.claimProcess(REWARD_TYPES.GPP_VIDEO, metadata);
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

    setActiveMap(mapId) {
        const next = String(mapId ?? '');
        if (!next || next === this.activeMapId) return this.activeMapId;
        this.activeMapId = next;
        this.liveEvidence = {};
        this.lastUiFingerprint = null;
        this.syncUi();
        return this.activeMapId;
    }

    attachMap({
        root,
        mapId = this.originalMapId,
        hiddenRewardType = REWARD_TYPES.HIDDEN,
        placementVersion,
        sampleGround,
        validateCandidate = null,
        placementZones = null,
        avoidanceZones = [],
    } = {}) {
        this.detachMap();
        if (!root) return;
        this.setActiveMap(mapId);
        this.hiddenRewardType = hiddenRewardType;
        this.mapContext = { root, mapId, sampleGround, validateCandidate, placementZones, avoidanceZones };
        this.hidden = new HiddenCollectibleManager({
            root,
            allowedMapId: mapId,
            placementVersion,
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

    attachOriginalMap(options = {}) {
        return this.attachMap({ ...options, hiddenRewardType: REWARD_TYPES.HIDDEN });
    }

    detachMap() {
        this.hidden?.dispose();
        this.hidden = null;
        this.mapContext = null;
        this.lastHiddenContextKey = null;
        this.setHiddenPrompt(null);
    }

    claimedHiddenSlots(account, dayKey, type = this.hiddenRewardType) {
        return (account?.ledger ?? [])
            .filter((entry) => entry.type === type && entry.dayKey === dayKey)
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
        const claimedIds = this.claimedHiddenSlots(account, dayKey, this.hiddenRewardType);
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
        const type = this.hiddenRewardType;
        const key = `hidden:${type}:${slot}`;
        if (this.pendingClaims.has(key)) return false;
        this.pendingClaims.add(key);
        try {
            const result = await this.service.claimHiddenReward(slot, {
                placementId: String(detail.id ?? `slot-${slot}`),
                mapId: this.activeMapId,
            }, type);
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
        if (this.activeMapId === this.gheeMapId) {
            const hiddenType = REWARD_TYPES.GHEE_HIDDEN;
            const hiddenClaimed = Number(today.hiddenClaimedByType?.[hiddenType]) || 0;
            const gppState = this.liveEvidence.gpp ?? {};
            const videoState = this.liveEvidence.gppVideo ?? {};
            const videoDuration = Number(videoState.duration) || 0;
            const videoProgress = videoState.completed
                ? 100
                : videoDuration > 0
                    ? Math.min(100, Math.round((Number(videoState.currentTime) || 0) / videoDuration * 100))
                    : 0;
            return [
                {
                    id: hiddenType, label: 'Hidden discoveries', coins: REWARD_AMOUNTS[hiddenType] * 2,
                    current: hiddenClaimed, target: 2, complete: hiddenClaimed >= 2,
                    detail: `${hiddenClaimed}/2 found today`,
                },
                {
                    id: REWARD_TYPES.GHEE_MCC, label: 'Complete MCC flow', coins: REWARD_AMOUNTS[REWARD_TYPES.GHEE_MCC],
                    current: complete(REWARD_TYPES.GHEE_MCC) ? 1 : Math.min(1, mccCycles), target: 1,
                    complete: complete(REWARD_TYPES.GHEE_MCC),
                    detail: complete(REWARD_TYPES.GHEE_MCC) ? 'Claimed today' : 'Complete a cycle and exit MCC',
                },
                {
                    id: REWARD_TYPES.GPP, label: 'Complete GPP flow', coins: REWARD_AMOUNTS[REWARD_TYPES.GPP],
                    current: complete(REWARD_TYPES.GPP) ? 1 : Number(Boolean(gppState.workflowComplete)), target: 1,
                    complete: complete(REWARD_TYPES.GPP),
                    detail: complete(REWARD_TYPES.GPP)
                        ? 'Claimed today'
                        : gppState.workflowComplete ? 'Exit GPP to redeem' : 'Complete the narrated GPP process',
                },
                {
                    id: REWARD_TYPES.GPP_VIDEO, label: 'Watch GPP testing video', coins: REWARD_AMOUNTS[REWARD_TYPES.GPP_VIDEO],
                    current: complete(REWARD_TYPES.GPP_VIDEO) ? 100 : videoProgress, target: 100,
                    complete: complete(REWARD_TYPES.GPP_VIDEO),
                    detail: complete(REWARD_TYPES.GPP_VIDEO) ? 'Claimed today' : `${videoProgress}% watched`,
                },
            ];
        }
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
            eligibility: this.locationCheckPromise
                ? { status: 'checking', message: '' }
                : eligibilityUiState(snapshot?.eligibility, currentEligibility),
            session: accountSession(account),
            daily: {
                claimable: today.daily.status === 'claimable',
                claimed: today.daily.status === 'already-claimed',
                progressDay: dailyPreview.progressDay,
                week: dailyPreview.week,
                dayInWeek: dailyPreview.dayInWeek,
                multiplier: dailyPreview.multiplier,
                segments: dailyPreview.segments,
            },
            uncollectedRewards: currentEligibility && today.daily.status === 'claimable' ? 1 : 0,
            progress: this.progressItems(today, farmState).map((item) => ({
                ...item,
                group: HIDDEN_TYPES.has(item.id) ? 'hidden' : 'checkpoint',
            })),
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
            activeMapId: this.activeMapId,
            hiddenRewardType: this.hiddenRewardType,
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
