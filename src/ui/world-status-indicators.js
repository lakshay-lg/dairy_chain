import * as THREE from 'three';

const DEFAULT_MAX_DISTANCE = 14;
const _worldPosition = new THREE.Vector3();
const _screenPosition = new THREE.Vector3();

const STYLES = `
#world-status-indicators{position:fixed;inset:0;z-index:116;overflow:hidden;pointer-events:none;font-family:Inter,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.world-status-indicator{position:absolute;left:0;top:0;display:none;max-width:min(300px,calc(100vw - 24px));box-sizing:border-box;color:#e9fff8;transform:translate(-50%,calc(-100% - 12px));transform-origin:50% 100%;will-change:left,top,opacity,transform}
.world-status-indicator__card{border:1px solid rgba(126,235,201,.5);border-radius:13px;background:linear-gradient(145deg,rgba(9,41,34,.96),rgba(5,25,23,.93));box-shadow:0 7px 22px rgba(0,0,0,.36);backdrop-filter:blur(6px);overflow:hidden}
.world-status-indicator__heading{display:flex;align-items:center;gap:7px;padding:8px 10px;color:#8ff0c5;font-size:10px;font-weight:850;line-height:1.1;letter-spacing:.07em;text-transform:uppercase;white-space:nowrap}
.world-status-indicator__dot{width:8px;height:8px;flex:0 0 auto;border-radius:50%;background:#59e99e;box-shadow:0 0 0 3px rgba(89,233,158,.14),0 0 10px rgba(89,233,158,.72);animation:world-status-pulse 1.15s ease-in-out infinite}
.world-status-indicator__shield{display:none;width:17px;height:19px;flex:0 0 auto;color:#71eca9;filter:drop-shadow(0 0 5px rgba(79,225,154,.42))}
.world-status-indicator__shield svg{display:block;width:100%;height:100%;overflow:visible}.world-status-indicator__shield path:first-child{fill:rgba(69,205,140,.18);stroke:currentColor;stroke-width:1.8}.world-status-indicator__shield path:last-child{fill:none;stroke:#e9fff6;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.world-status-indicator__lines{display:grid;gap:4px;padding:0 10px 9px;color:#d9f4ec;font-size:10px;font-weight:650;line-height:1.2;white-space:nowrap}
.world-status-indicator__line::before{content:'\\2713';margin-right:6px;color:#67e2ab;font-weight:900}
.world-status-indicator[data-kind='pill'] .world-status-indicator__card{border-radius:999px}
.world-status-indicator[data-kind='pill'] .world-status-indicator__heading{padding:8px 11px;text-transform:none;letter-spacing:.01em}
.world-status-indicator[data-kind='pill'] .world-status-indicator__lines{display:none}
.world-status-indicator[data-kind='assurance'] .world-status-indicator__card{border-color:rgba(113,236,169,.68);background:linear-gradient(145deg,rgba(11,48,34,.97),rgba(5,27,23,.95))}
.world-status-indicator[data-kind='assurance'] .world-status-indicator__heading{color:#9af3c5;text-transform:none;letter-spacing:.015em}
.world-status-indicator[data-kind='assurance'] .world-status-indicator__dot{display:none}
.world-status-indicator[data-kind='assurance'] .world-status-indicator__shield{display:block}
.world-status-indicator[data-size='large']{max-width:min(390px,calc(100vw - 24px))}
.world-status-indicator[data-size='large'] .world-status-indicator__card{border-width:2px;border-radius:18px;box-shadow:0 10px 34px rgba(0,0,0,.45),0 0 24px rgba(69,213,157,.13)}
.world-status-indicator[data-size='large'] .world-status-indicator__heading{gap:11px;padding:13px 16px;font-size:14px;line-height:1.2}
.world-status-indicator[data-size='large'] .world-status-indicator__shield{width:25px;height:28px}
.world-status-indicator[data-size='large'] .world-status-indicator__lines{padding:0 16px 14px;font-size:12px}
.world-status-indicator__stages{display:flex;align-items:flex-start;gap:0;padding:2px 10px 10px;min-width:250px}
.world-status-indicator__stage{position:relative;flex:1;min-width:0;padding-top:18px;color:#688e86;font-size:8px;font-weight:750;line-height:1.15;text-align:center}
.world-status-indicator__stage::before{content:'';position:absolute;top:4px;left:50%;width:9px;height:9px;border:2px solid #567b74;border-radius:50%;background:#102e2a;transform:translateX(-50%);z-index:1}
.world-status-indicator__stage:not(:last-child)::after{content:'';position:absolute;top:9px;left:calc(50% + 6px);right:calc(-50% + 6px);height:2px;background:#355a53}
.world-status-indicator__stage[data-state='active']{color:#f8fffd}.world-status-indicator__stage[data-state='active']::before{border-color:#ffd268;background:#ffb62e;box-shadow:0 0 9px rgba(255,182,46,.72)}
.world-status-indicator__stage[data-state='complete']{color:#9be3cf}.world-status-indicator__stage[data-state='complete']::before{border-color:#62e4ab;background:#36c98c}.world-status-indicator__stage[data-state='complete']::after{background:#4ccf9b}
@keyframes world-status-pulse{0%,100%{opacity:.45;transform:scale(.78)}50%{opacity:1;transform:scale(1.08)}}
@media(max-width:600px){.world-status-indicator__stages{min-width:min(244px,calc(100vw - 30px))}.world-status-indicator__heading{font-size:9px}.world-status-indicator__lines{font-size:9px}}
@media(prefers-reduced-motion:reduce){.world-status-indicator__dot{animation:none}.world-status-indicator{will-change:auto}}
`;

function injectStyles(documentRef) {
    if (!documentRef || documentRef.getElementById('world-status-indicator-styles')) return;
    const style = documentRef.createElement('style');
    style.id = 'world-status-indicator-styles';
    style.textContent = STYLES;
    documentRef.head.appendChild(style);
}

function isWorldVisible(object) {
    for (let current = object; current; current = current.parent) {
        if (!current.visible) return false;
    }
    return true;
}

function normalizedStages(stages) {
    if (!Array.isArray(stages)) return [];
    return stages.map((stage) => ({
        label: String(stage?.label ?? ''),
        state: ['pending', 'active', 'complete'].includes(stage?.state)
            ? stage.state
            : 'pending',
    }));
}

export class WorldStatusIndicatorSystem {
    constructor({ documentRef = globalThis.document } = {}) {
        this.document = documentRef;
        this.entries = new Map();
        this.layer = null;
        if (!this.document) return;
        injectStyles(this.document);
        this.layer = this.document.createElement('div');
        this.layer.id = 'world-status-indicators';
        this.layer.setAttribute('aria-hidden', 'true');
        this.document.body.appendChild(this.layer);
    }

    set(id, state = {}) {
        if (!id || !this.layer) return null;
        const key = String(id);
        let entry = this.entries.get(key);
        if (!entry) {
            const element = this.document.createElement('div');
            element.className = 'world-status-indicator';
            element.innerHTML = `
                <div class="world-status-indicator__card">
                    <div class="world-status-indicator__heading">
                        <span class="world-status-indicator__dot"></span>
                        <span class="world-status-indicator__shield" aria-hidden="true"><svg viewBox="0 0 24 26"><path d="M12 1.8 21 5v7.1c0 5.7-3.8 10.2-9 12.1-5.2-1.9-9-6.4-9-12.1V5z"/><path d="m7.8 12.7 2.7 2.8 5.9-6.2"/></svg></span>
                        <span data-world-status-heading></span>
                    </div>
                    <div class="world-status-indicator__lines" data-world-status-lines></div>
                    <div class="world-status-indicator__stages" data-world-status-stages hidden></div>
                </div>`;
            this.layer.appendChild(element);
            entry = {
                id: key,
                element,
                heading: element.querySelector('[data-world-status-heading]'),
                lines: element.querySelector('[data-world-status-lines]'),
                stages: element.querySelector('[data-world-status-stages]'),
                anchor: null,
                visible: false,
                kind: 'pill',
                size: 'normal',
                typewriter: false,
                typewriterStart: null,
                typedCharacters: -1,
                title: '',
                lineValues: [],
                stageValues: [],
                offsetY: 0,
                maxDistance: DEFAULT_MAX_DISTANCE,
            };
            this.entries.set(key, entry);
        }

        if ('anchor' in state) entry.anchor = state.anchor;
        if ('visible' in state) entry.visible = Boolean(state.visible);
        if ('offsetY' in state) entry.offsetY = Number(state.offsetY) || 0;
        if ('maxDistance' in state) {
            entry.maxDistance = Math.max(1, Number(state.maxDistance) || DEFAULT_MAX_DISTANCE);
        }
        const kind = String(state.kind ?? entry.kind ?? 'pill');
        const size = state.size === 'large' ? 'large' : (state.size === 'normal' ? 'normal' : entry.size);
        const typewriter = 'typewriter' in state ? Boolean(state.typewriter) : entry.typewriter;
        const title = String(state.title ?? entry.title ?? '');
        const lines = Array.isArray(state.lines)
            ? state.lines.map((line) => String(line))
            : entry.lineValues;
        const stages = 'stages' in state ? normalizedStages(state.stages) : entry.stageValues;
        const contentChanged = entry.kind !== kind
            || entry.size !== size
            || entry.typewriter !== typewriter
            || entry.title !== title
            || JSON.stringify(entry.lineValues) !== JSON.stringify(lines)
            || JSON.stringify(entry.stageValues) !== JSON.stringify(stages);
        entry.kind = kind;
        entry.size = size;
        entry.typewriter = typewriter;
        entry.title = title;
        entry.lineValues = lines;
        entry.stageValues = stages;
        if (contentChanged) this.renderEntry(entry);
        return entry;
    }

    renderEntry(entry) {
        entry.element.dataset.kind = entry.kind;
        entry.element.dataset.size = entry.size;
        entry.heading.textContent = entry.title;
        entry.lines.replaceChildren(...entry.lineValues.map((line) => {
            const row = this.document.createElement('div');
            row.className = 'world-status-indicator__line';
            row.dataset.fullText = line;
            row.textContent = entry.typewriter ? '' : line;
            return row;
        }));
        entry.typewriterStart = entry.typewriter ? null : 0;
        entry.typedCharacters = entry.typewriter ? 0 : Number.POSITIVE_INFINITY;
        entry.lines.hidden = entry.lineValues.length === 0;
        entry.stages.replaceChildren(...entry.stageValues.map((stage) => {
            const item = this.document.createElement('span');
            item.className = 'world-status-indicator__stage';
            item.dataset.state = stage.state;
            item.textContent = stage.label;
            return item;
        }));
        entry.stages.hidden = entry.stageValues.length === 0;
    }

    updateTypewriter(entry) {
        if (!entry.typewriter || !entry.lineValues.length) return;
        const reducedMotion = this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        const now = this.document.defaultView?.performance?.now?.() ?? Date.now();
        if (entry.typewriterStart == null) entry.typewriterStart = now;
        const totalCharacters = entry.lineValues.reduce((total, line) => total + line.length, 0);
        const target = reducedMotion
            ? totalCharacters
            : Math.min(totalCharacters, Math.floor((now - entry.typewriterStart) * 0.036));
        if (target === entry.typedCharacters) return;
        entry.typedCharacters = target;
        let remaining = target;
        const rows = entry.lines.querySelectorAll('.world-status-indicator__line');
        rows.forEach((row, index) => {
            const text = entry.lineValues[index] ?? '';
            const count = Math.max(0, Math.min(text.length, remaining));
            row.textContent = text.slice(0, count);
            row.style.visibility = count > 0 || target >= totalCharacters ? 'visible' : 'hidden';
            remaining -= count;
        });
    }

    hide(id) {
        const entry = this.entries.get(String(id));
        if (!entry) return false;
        entry.visible = false;
        entry.element.style.display = 'none';
        return true;
    }

    remove(id) {
        const key = String(id);
        const entry = this.entries.get(key);
        if (!entry) return false;
        entry.element.remove();
        this.entries.delete(key);
        return true;
    }

    update(camera, playerPosition, { enabled = true } = {}) {
        if (!this.layer || !camera || !playerPosition) return;
        camera.updateMatrixWorld();
        const width = globalThis.innerWidth || 1;
        const height = globalThis.innerHeight || 1;
        for (const entry of this.entries.values()) {
            const anchor = typeof entry.anchor === 'function' ? entry.anchor() : entry.anchor;
            if (!enabled || !entry.visible || !anchor?.parent || !isWorldVisible(anchor)) {
                entry.element.style.display = 'none';
                continue;
            }
            anchor.getWorldPosition(_worldPosition);
            const distance = _worldPosition.distanceTo(playerPosition);
            if (distance > entry.maxDistance) {
                entry.element.style.display = 'none';
                continue;
            }
            _worldPosition.y += entry.offsetY;
            _screenPosition.copy(_worldPosition).project(camera);
            if (
                _screenPosition.z < -1
                || _screenPosition.z > 1
                || Math.abs(_screenPosition.x) > 1.08
                || Math.abs(_screenPosition.y) > 1.08
            ) {
                entry.element.style.display = 'none';
                continue;
            }
            const fadeStart = entry.maxDistance * 0.72;
            const fade = distance <= fadeStart
                ? 1
                : 1 - (distance - fadeStart) / Math.max(0.1, entry.maxDistance - fadeStart);
            const scale = 0.92 + Math.max(0, fade) * 0.08;
            entry.element.style.display = 'block';
            this.updateTypewriter(entry);
            entry.element.style.left = `${(_screenPosition.x * 0.5 + 0.5) * width}px`;
            entry.element.style.top = `${(-_screenPosition.y * 0.5 + 0.5) * height}px`;
            entry.element.style.opacity = Math.max(0, fade).toFixed(2);
            entry.element.style.transform = `translate(-50%,calc(-100% - 12px)) scale(${scale.toFixed(3)})`;
        }
    }

    clear() {
        for (const entry of this.entries.values()) entry.element.remove();
        this.entries.clear();
    }

    getState() {
        return Object.fromEntries([...this.entries].map(([id, entry]) => [id, {
            visible: entry.visible,
            kind: entry.kind,
            size: entry.size,
            typewriter: entry.typewriter,
            title: entry.title,
            lines: [...entry.lineValues],
            stages: entry.stageValues.map((stage) => ({ ...stage })),
            attached: Boolean(entry.anchor?.parent),
        }]));
    }

    dispose() {
        this.clear();
        this.layer?.remove();
        this.layer = null;
    }
}
