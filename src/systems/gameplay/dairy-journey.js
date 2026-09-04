import { REWARD_TIME_ZONE } from '../rewards/reward-config.js';

export const DAIRY_JOURNEY_STORAGE_KEY = 'dairyJourneyV1';
export const DAIRY_JOURNEY_SCHEMA_VERSION = 1;
export const DAIRY_JOURNEY_DWELL_SECONDS = 3;

export const DAIRY_JOURNEY_PHASES = Object.freeze({
    MCC_OBSERVE: 'mcc-observe',
    MCC_RUNNING: 'mcc-running',
    MCC_COMPLETE: 'mcc-complete',
    TANKER_OBSERVE: 'tanker-observe',
    TANKER_TRANSIT: 'tanker-transit',
    MPP_RECEIVING_OBSERVE: 'mpp-receiving-observe',
    MPP_SAMPLING: 'mpp-sampling',
    MPP_ENTRY_READY: 'mpp-entry-ready',
    MPP_INTAKE_OBSERVE: 'mpp-intake-observe',
    MPP_INTAKE_RUNNING: 'mpp-intake-running',
    MPP_PACKAGING_OBSERVE: 'mpp-packaging-observe',
    MPP_PACKAGING_RUNNING: 'mpp-packaging-running',
    MPP_COMPLETE: 'mpp-complete',
    FLATBED_OBSERVE: 'flatbed-observe',
    FLATBED_TRANSIT: 'flatbed-transit',
    DC_UNLOAD_OBSERVE: 'dc-unload-observe',
    DC_UNLOADING: 'dc-unloading',
    DC_ENTRY_READY: 'dc-entry-ready',
    DC_RECEIVING_OBSERVE: 'dc-receiving-observe',
    DC_RECEIVING: 'dc-receiving',
    DC_ORDER_OBSERVE: 'dc-order-observe',
    DC_ORDER: 'dc-order',
    HOME_DELIVERY_OBSERVE: 'home-delivery-observe',
    HOME_DELIVERY_TRANSIT: 'home-delivery-transit',
    HOME_HANDOFF_OBSERVE: 'home-handoff-observe',
    HOME_HANDOFF: 'home-handoff',
    COMPLETE: 'complete',
});

const P = DAIRY_JOURNEY_PHASES;
const PHASES = new Set(Object.values(P));
const RUNNING_ROLLBACK = Object.freeze({
    [P.MCC_RUNNING]: P.MCC_OBSERVE,
    [P.TANKER_TRANSIT]: P.TANKER_OBSERVE,
    [P.MPP_SAMPLING]: P.MPP_RECEIVING_OBSERVE,
    [P.MPP_INTAKE_RUNNING]: P.MPP_ENTRY_READY,
    [P.MPP_PACKAGING_RUNNING]: P.MPP_ENTRY_READY,
    [P.FLATBED_TRANSIT]: P.FLATBED_OBSERVE,
    [P.DC_UNLOADING]: P.DC_UNLOAD_OBSERVE,
    [P.DC_RECEIVING]: P.DC_ENTRY_READY,
    [P.DC_ORDER]: P.DC_ENTRY_READY,
    [P.HOME_DELIVERY_TRANSIT]: P.HOME_DELIVERY_OBSERVE,
    [P.HOME_HANDOFF]: P.HOME_DELIVERY_OBSERVE,
});
const RUNNING_PHASES = new Set(Object.keys(RUNNING_ROLLBACK));
const RESTORE_CHECKPOINT = Object.freeze({
    ...RUNNING_ROLLBACK,
    [P.MPP_INTAKE_OBSERVE]: P.MPP_ENTRY_READY,
    [P.MPP_PACKAGING_OBSERVE]: P.MPP_ENTRY_READY,
    [P.DC_RECEIVING_OBSERVE]: P.DC_ENTRY_READY,
    [P.DC_ORDER_OBSERVE]: P.DC_ENTRY_READY,
    [P.HOME_HANDOFF_OBSERVE]: P.HOME_DELIVERY_OBSERVE,
});

const CHAPTERS = Object.freeze([
    Object.freeze({ id: 'mcc', label: 'MCC Collection' }),
    Object.freeze({ id: 'tanker', label: 'Tanker to MPP' }),
    Object.freeze({ id: 'mpp', label: 'MPP Processing' }),
    Object.freeze({ id: 'flatbed', label: 'Refrigerated Transport' }),
    Object.freeze({ id: 'dc', label: 'Cold Storage' }),
    Object.freeze({ id: 'home', label: 'Home Delivery' }),
]);

const PHASE_COPY = Object.freeze({
    [P.MCC_OBSERVE]: ['mcc', 'Observe the MCC collection lane to welcome the farmer.'],
    [P.MCC_RUNNING]: ['mcc', 'Watch three farmers complete weighing, testing, approval, and collection.'],
    [P.MCC_COMPLETE]: ['mcc', 'Tanker filled. Exit the facility to claim your reward and begin dispatch.'],
    [P.TANKER_OBSERVE]: ['tanker', 'Observe the parked tanker outside the MCC to dispatch it.'],
    [P.TANKER_TRANSIT]: ['tanker', 'The tanker is carrying the approved milk to the MPP.'],
    [P.MPP_RECEIVING_OBSERVE]: ['tanker', 'Observe the tanker at MPP receiving for sample collection.'],
    [P.MPP_SAMPLING]: ['tanker', 'The intake technician is sealing the tanker sample.'],
    [P.MPP_ENTRY_READY]: ['mpp', 'Enter the MPP to continue the approved batch.'],
    [P.MPP_INTAKE_OBSERVE]: ['mpp', 'Observe raw receiving to begin laboratory approval.'],
    [P.MPP_INTAKE_RUNNING]: ['mpp', 'The sample is being approved and the transfer motor started.'],
    [P.MPP_PACKAGING_OBSERVE]: ['mpp', 'Move to and observe the packaging line to begin production.'],
    [P.MPP_PACKAGING_RUNNING]: ['mpp', 'First-pack QA and the ten-crate production run are active.'],
    [P.MPP_COMPLETE]: ['mpp', 'MPP production complete. Exit to meet the refrigerated truck in the yard.'],
    [P.FLATBED_OBSERVE]: ['flatbed', 'Observe the closed reefer truck inside the MPP yard to dispatch it.'],
    [P.FLATBED_TRANSIT]: ['flatbed', 'The temperature-controlled truck is carrying packaged dairy products to the DC.'],
    [P.DC_UNLOAD_OBSERVE]: ['dc', 'Observe the DC unloading area to begin receiving.'],
    [P.DC_UNLOADING]: ['dc', 'The six incoming crates are being unloaded.'],
    [P.DC_ENTRY_READY]: ['dc', 'Enter Cold Storage to follow the received products.'],
    [P.DC_RECEIVING_OBSERVE]: ['dc', 'Observe the interior receiving lane to begin rack placement.'],
    [P.DC_RECEIVING]: ['dc', 'Four workers are placing the received crates into cold storage.'],
    [P.DC_ORDER_OBSERVE]: ['dc', 'Observe the reception desk to begin one customer order.'],
    [P.DC_ORDER]: ['dc', 'The mixed dairy order is being retrieved, checked, and packed.'],
    [P.HOME_DELIVERY_OBSERVE]: ['home', 'Exit and observe the courier bike to start home delivery.'],
    [P.HOME_DELIVERY_TRANSIT]: ['home', 'Follow the courier to the home-delivery destination.'],
    [P.HOME_HANDOFF_OBSERVE]: ['home', 'Observe the waiting courier and resident to complete the handoff.'],
    [P.HOME_HANDOFF]: ['home', 'The insulated order is being handed to the resident.'],
    [P.COMPLETE]: ['home', 'Today’s farm-to-home dairy journey is complete.'],
});

function createDayFormatter() {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: REWARD_TIME_ZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    });
}

const dayFormatter = createDayFormatter();

export function getDairyJourneyDayKey(value = new Date()) {
    const parts = dayFormatter.formatToParts(value instanceof Date ? value : new Date(value));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function chapterIndexForPhase(phase) {
    const chapter = PHASE_COPY[phase]?.[0] ?? 'mcc';
    return Math.max(0, CHAPTERS.findIndex((entry) => entry.id === chapter));
}

function sanitizedSavedState(value, today) {
    if (!value || value.schemaVersion !== DAIRY_JOURNEY_SCHEMA_VERSION || value.dayKey !== today) {
        return { phase: P.MCC_OBSERVE, completed: [] };
    }
    const phase = PHASES.has(value.phase) ? value.phase : P.MCC_OBSERVE;
    const safePhase = RESTORE_CHECKPOINT[phase] ?? phase;
    const completed = Array.isArray(value.completed)
        ? value.completed.filter((id) => CHAPTERS.some((chapter) => chapter.id === id))
        : [];
    return { phase: safePhase, completed: [...new Set(completed)] };
}

function loadSavedState(storage, today) {
    try {
        return sanitizedSavedState(JSON.parse(storage?.getItem(DAIRY_JOURNEY_STORAGE_KEY) ?? 'null'), today);
    } catch {
        return { phase: P.MCC_OBSERVE, completed: [] };
    }
}

const PANEL_STYLES = `
#dairy-journey-panel{position:fixed;left:calc(env(safe-area-inset-left,0px) + 18px);top:calc(env(safe-area-inset-top,0px) + 18px);z-index:7150;width:min(350px,calc(100vw - 36px));color:#edf9f6;font:500 12px/1.35 Inter,system-ui,sans-serif;background:rgba(8,31,37,.94);border:1px solid rgba(105,213,195,.34);border-radius:15px;box-shadow:0 12px 34px rgba(0,12,15,.35);overflow:hidden}
#dairy-journey-panel button{font:inherit;color:inherit;cursor:pointer}
.dairy-journey__header{display:flex;align-items:center;gap:10px;padding:12px 13px;background:linear-gradient(135deg,rgba(21,76,83,.96),rgba(10,44,51,.96))}
.dairy-journey__header-copy{flex:1;min-width:0}.dairy-journey__eyebrow{margin:0;color:#76ddca;font-size:9px;font-weight:850;letter-spacing:.16em}.dairy-journey__title{display:block;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:14px}
.dairy-journey__toggle{width:34px;height:34px;border:1px solid rgba(185,239,231,.25);border-radius:9px;background:#173f47;font-size:17px}
.dairy-journey__body{padding:12px 13px 13px}.dairy-journey__objective{margin:0 0 10px;color:#d9eeeb;font-size:12px}.dairy-journey__observe{display:none;margin:0 0 12px}.dairy-journey__observe[data-active='true']{display:block}.dairy-journey__observe-copy{display:flex;justify-content:space-between;margin-bottom:5px;color:#7fe1cf;font-size:10px;font-weight:750;text-transform:uppercase;letter-spacing:.08em}.dairy-journey__track{height:5px;border-radius:99px;background:#193e44;overflow:hidden}.dairy-journey__fill{height:100%;width:var(--journey-observe,0%);background:linear-gradient(90deg,#22a88f,#75e6c9);transition:width .12s linear}
.dairy-journey__chapters{display:grid;gap:6px;margin:0;padding:0;list-style:none}.dairy-journey__chapter{display:grid;grid-template-columns:20px 1fr auto;align-items:center;gap:7px;color:#77999b}.dairy-journey__chapter::before{content:'○';display:grid;place-items:center;color:#547a7d;font-size:15px}.dairy-journey__chapter[data-state='active']{color:#f3fffc;font-weight:750}.dairy-journey__chapter[data-state='active']::before{content:'●';color:#61dfc6}.dairy-journey__chapter[data-state='complete']{color:#9fd3c9}.dairy-journey__chapter[data-state='complete']::before{content:'✓';color:#68e0ac;font-weight:900}.dairy-journey__chapter small{font-size:9px;text-transform:uppercase;letter-spacing:.08em}
.dairy-journey__footer{display:flex;justify-content:space-between;align-items:center;margin-top:12px;padding-top:10px;border-top:1px solid rgba(132,205,194,.15);color:#72989a;font-size:9px}.dairy-journey__restart{border:0;padding:4px 0;background:transparent;color:#e6b870!important;font-weight:750}
#dairy-journey-panel[data-collapsed='true'] .dairy-journey__body{display:none}#dairy-journey-panel[data-collapsed='true']{width:min(300px,calc(100vw - 36px))}
@media(max-width:600px){#dairy-journey-panel{top:calc(env(safe-area-inset-top,0px) + 12px);bottom:auto;width:min(360px,calc(100vw - 32px));left:16px}.dairy-journey__chapters{grid-template-columns:1fr 1fr}.dairy-journey__body{max-height:min(58vh,430px);overflow:auto}}
`;

function injectPanelStyles() {
    if (document.getElementById('dairy-journey-styles')) return;
    const style = document.createElement('style');
    style.id = 'dairy-journey-styles';
    style.textContent = PANEL_STYLES;
    document.head.append(style);
}

export class DairyJourneyPanel {
    constructor({ journey } = {}) {
        injectPanelStyles();
        this.journey = journey;
        this.element = document.createElement('aside');
        this.element.id = 'dairy-journey-panel';
        this.element.dataset.collapsed = 'false';
        this.element.innerHTML = `
            <header class="dairy-journey__header">
                <div class="dairy-journey__header-copy"><p class="dairy-journey__eyebrow">FARM TO HOME</p><strong class="dairy-journey__title"></strong></div>
                <button class="dairy-journey__toggle" type="button" aria-label="Collapse dairy journey">−</button>
            </header>
            <div class="dairy-journey__body">
                <p class="dairy-journey__objective"></p>
                <div class="dairy-journey__observe"><div class="dairy-journey__observe-copy"><span>Observing process</span><span data-observe-value>0 / 3s</span></div><div class="dairy-journey__track"><div class="dairy-journey__fill"></div></div></div>
                <ol class="dairy-journey__chapters">${CHAPTERS.map((chapter, index) => `<li class="dairy-journey__chapter" data-chapter="${chapter.id}"><span>${chapter.label}</span><small>${index + 1}/6</small></li>`).join('')}</ol>
                <footer class="dairy-journey__footer"><span data-day></span><button class="dairy-journey__restart" type="button">Restart today’s journey</button></footer>
            </div>`;
        document.body.append(this.element);
        this.handleToggle = () => {
            const collapsed = this.element.dataset.collapsed !== 'true';
            this.element.dataset.collapsed = String(collapsed);
            this.element.querySelector('.dairy-journey__toggle').textContent = collapsed ? '+' : '−';
            this.element.querySelector('.dairy-journey__toggle').setAttribute('aria-label', collapsed ? 'Expand dairy journey' : 'Collapse dairy journey');
        };
        this.handleRestart = () => {
            if (window.confirm('Restart today’s farm-to-home journey from the MCC?')) this.journey.restart();
        };
        this.element.querySelector('.dairy-journey__toggle').addEventListener('click', this.handleToggle);
        this.element.querySelector('.dairy-journey__restart').addEventListener('click', this.handleRestart);
        this.unsubscribe = this.journey.subscribe(() => this.render());
        this.render();
    }

    render() {
        const state = this.journey.getState();
        const [, objective] = PHASE_COPY[state.phase] ?? PHASE_COPY[P.MCC_OBSERVE];
        const chapterIndex = chapterIndexForPhase(state.phase);
        this.element.querySelector('.dairy-journey__title').textContent = CHAPTERS[chapterIndex].label;
        this.element.querySelector('.dairy-journey__objective').textContent = objective;
        this.element.querySelector('[data-day]').textContent = state.dayKey;
        const observation = this.element.querySelector('.dairy-journey__observe');
        observation.dataset.active = String(state.observation.available);
        observation.style.setProperty('--journey-observe', `${Math.round(state.observation.progress * 100)}%`);
        observation.querySelector('[data-observe-value]').textContent = `${state.observation.elapsed.toFixed(1)} / ${state.observation.required.toFixed(0)}s`;
        for (const row of this.element.querySelectorAll('[data-chapter]')) {
            const index = CHAPTERS.findIndex((chapter) => chapter.id === row.dataset.chapter);
            row.dataset.state = state.completed.includes(row.dataset.chapter)
                ? 'complete'
                : index === chapterIndex ? 'active' : 'locked';
        }
    }

    setVisible(visible) {
        this.element.hidden = !visible;
    }

    dispose() {
        this.unsubscribe?.();
        this.element.querySelector('.dairy-journey__toggle').removeEventListener('click', this.handleToggle);
        this.element.querySelector('.dairy-journey__restart').removeEventListener('click', this.handleRestart);
        this.element.remove();
    }
}

export class DairyJourneyDirector {
    constructor({
        storage = globalThis.localStorage,
        clock = () => new Date(),
        dwellSeconds = DAIRY_JOURNEY_DWELL_SECONDS,
    } = {}) {
        this.storage = storage;
        this.clock = clock;
        this.dwellSeconds = Math.max(0.1, Number(dwellSeconds) || DAIRY_JOURNEY_DWELL_SECONDS);
        this.dayKey = getDairyJourneyDayKey(this.clock());
        const saved = loadSavedState(this.storage, this.dayKey);
        this.phase = saved.phase;
        this.completed = new Set(saved.completed);
        this.observation = { id: null, elapsed: 0, available: false, required: this.dwellSeconds };
        this.observationTriggered = false;
        this.observationSignature = '';
        this.resetAfterCheckpoint = false;
        this.listeners = new Set();
        this.disposed = false;
        this.save();
    }

    subscribe(listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    notify(type = 'change') {
        const state = this.getState();
        for (const listener of this.listeners) listener(state, type);
    }

    notifyObservation() {
        const signature = `${this.observation.id}|${this.observation.available}|${Math.floor(this.observation.elapsed * 10)}`;
        if (signature === this.observationSignature) return;
        this.observationSignature = signature;
        this.notify('observation');
    }

    save() {
        try {
            this.storage?.setItem(DAIRY_JOURNEY_STORAGE_KEY, JSON.stringify({
                schemaVersion: DAIRY_JOURNEY_SCHEMA_VERSION,
                dayKey: this.dayKey,
                phase: this.phase,
                completed: [...this.completed],
            }));
        } catch {
            // Storage is an enhancement; the active in-memory journey remains usable.
        }
    }

    setPhase(phase, { completeChapter = null } = {}) {
        if (!PHASES.has(phase)) throw new Error(`Unknown dairy journey phase: ${phase}`);
        if (completeChapter) this.completed.add(completeChapter);
        this.phase = phase;
        this.observation = { id: null, elapsed: 0, available: false, required: this.dwellSeconds };
        this.observationTriggered = false;
        this.observationSignature = '';
        if (this.resetAfterCheckpoint && !RUNNING_PHASES.has(phase)) {
            this.restart({ dayKey: getDairyJourneyDayKey(this.clock()), type: 'daily-reset' });
            return this.phase;
        }
        this.save();
        this.notify('phase');
        return this.phase;
    }

    restart({ dayKey = getDairyJourneyDayKey(this.clock()), type = 'restart' } = {}) {
        this.dayKey = dayKey;
        this.phase = P.MCC_OBSERVE;
        this.completed.clear();
        this.observation = { id: null, elapsed: 0, available: false, required: this.dwellSeconds };
        this.observationTriggered = false;
        this.observationSignature = '';
        this.resetAfterCheckpoint = false;
        this.save();
        this.notify(type);
        return this.getState();
    }

    syncDay() {
        const today = getDairyJourneyDayKey(this.clock());
        if (today === this.dayKey) return;
        if (RUNNING_PHASES.has(this.phase)) {
            this.resetAfterCheckpoint = true;
            return;
        }
        this.restart({ dayKey: today, type: 'daily-reset' });
    }

    restoreCheckpoint() {
        const restored = RESTORE_CHECKPOINT[this.phase] ?? this.phase;
        if (restored !== this.phase) this.setPhase(restored);
        return this.phase;
    }

    update(delta, playerPosition, gate = null) {
        if (this.disposed) return;
        this.syncDay();
        const gateReady = Boolean(
            gate && gate.phase === this.phase && gate.position && playerPosition &&
            typeof gate.onTrigger === 'function',
        );
        const gateId = gateReady ? String(gate.id ?? this.phase) : null;
        const required = gateReady
            ? Math.max(0.1, Number(gate.dwellSeconds) || this.dwellSeconds)
            : this.dwellSeconds;
        if (gateId !== this.observation.id) {
            this.observation = { id: gateId, elapsed: 0, available: gateReady, required };
            this.observationTriggered = false;
        }
        this.observation.available = gateReady;
        this.observation.required = required;
        if (!gateReady || this.observationTriggered) {
            this.notifyObservation();
            return;
        }
        const radius = Math.max(0.1, Number(gate.radius) || 10);
        const dx = Number(playerPosition.x) - Number(gate.position.x);
        const dz = Number(playerPosition.z) - Number(gate.position.z);
        if (dx * dx + dz * dz <= radius * radius) {
            this.observation.elapsed = Math.min(
                required,
                this.observation.elapsed + Math.max(0, Number(delta) || 0),
            );
        } else {
            this.observation.elapsed = 0;
        }
        if (this.observation.elapsed >= required) {
            this.observationTriggered = true;
            if (gate.onTrigger() === false) {
                this.observationTriggered = false;
                this.observation.elapsed = 0;
            }
        }
        this.notifyObservation();
    }

    getState() {
        return {
            schemaVersion: DAIRY_JOURNEY_SCHEMA_VERSION,
            dayKey: this.dayKey,
            phase: this.phase,
            chapter: PHASE_COPY[this.phase]?.[0] ?? 'mcc',
            objective: PHASE_COPY[this.phase]?.[1] ?? '',
            completed: [...this.completed],
            resetAfterCheckpoint: this.resetAfterCheckpoint,
            observation: {
                id: this.observation.id,
                available: this.observation.available,
                elapsed: Number(this.observation.elapsed.toFixed(3)),
                required: this.observation.required ?? this.dwellSeconds,
                progress: Math.min(
                    1,
                    this.observation.elapsed / (this.observation.required ?? this.dwellSeconds),
                ),
            },
        };
    }

    dispose() {
        this.disposed = true;
        this.listeners.clear();
    }
}
