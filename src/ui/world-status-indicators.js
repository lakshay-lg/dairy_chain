import * as THREE from 'three';
import { isOcclusionRayBlocked } from '../systems/environment/advertising-billboards.js';

const DEFAULT_MAX_DISTANCE = 14;
// Skips the line-of-sight raycast once this close to the camera, and clears
// the ray's near/far ends short of both endpoints so the indicator's own
// (invisible) anchor and any collider noise right at the camera don't count
// as an occluder.
const OCCLUSION_RAY_MARGIN = 0.15;
const _worldPosition = new THREE.Vector3();
const _screenPosition = new THREE.Vector3();
const _occlusionOrigin = new THREE.Vector3();
const _occlusionDirection = new THREE.Vector3();

// Progress-bar color grading: red -> orange -> yellow -> green as the
// fraction of completed stages increases.
const PROGRESS_COLOR_STOPS = [
    [0, [229, 72, 77]],
    [0.34, [237, 137, 54]],
    [0.67, [237, 197, 66]],
    [1, [56, 193, 118]],
];

function progressColor(value) {
    const v = THREE.MathUtils.clamp(value, 0, 1);
    for (let i = 1; i < PROGRESS_COLOR_STOPS.length; i += 1) {
        const [prevT, prevC] = PROGRESS_COLOR_STOPS[i - 1];
        const [nextT, nextC] = PROGRESS_COLOR_STOPS[i];
        if (v <= nextT) {
            const t = (v - prevT) / Math.max(1e-6, nextT - prevT);
            const r = Math.round(THREE.MathUtils.lerp(prevC[0], nextC[0], t));
            const g = Math.round(THREE.MathUtils.lerp(prevC[1], nextC[1], t));
            const b = Math.round(THREE.MathUtils.lerp(prevC[2], nextC[2], t));
            return `rgb(${r},${g},${b})`;
        }
    }
    const [, last] = PROGRESS_COLOR_STOPS[PROGRESS_COLOR_STOPS.length - 1];
    return `rgb(${last[0]},${last[1]},${last[2]})`;
}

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
.world-status-indicator[data-size='compact']{max-width:min(230px,calc(100vw - 24px))}
.world-status-indicator[data-size='compact'] .world-status-indicator__card{border-width:2px;border-radius:14px}
.world-status-indicator[data-size='compact'] .world-status-indicator__heading{padding:9px 14px;font-size:14px;gap:9px;white-space:normal;text-align:center;justify-content:center}
.world-status-indicator[data-size='compact'] .world-status-indicator__shield{width:22px;height:24px}
.world-status-indicator[data-kind='shield-badge'] .world-status-indicator__card{border-radius:999px;border-color:rgba(113,236,169,.68);background:linear-gradient(145deg,rgba(11,48,34,.97),rgba(5,27,23,.95))}
.world-status-indicator[data-kind='shield-badge']{max-width:min(230px,calc(100vw - 24px))}
.world-status-indicator[data-kind='shield-badge'] .world-status-indicator__heading{justify-content:center;gap:10px;padding:10px 22px;color:#9af3c5;font-size:13px;text-transform:none;letter-spacing:.02em}
.world-status-indicator[data-kind='shield-badge'] .world-status-indicator__dot{display:none}
.world-status-indicator[data-kind='shield-badge'] .world-status-indicator__shield{display:flex;align-items:center;justify-content:center;box-sizing:border-box;width:22px;height:22px;padding:3px;border:1.5px solid rgba(113,236,169,.6);border-radius:50%;background:rgba(113,236,169,.16)}
.world-status-indicator[data-kind='shield-badge'] .world-status-indicator__lines,
.world-status-indicator[data-kind='shield-badge'] .world-status-indicator__stages{display:none}
.world-status-indicator__wipe{display:none;min-height:2.4em;padding:2px 16px 8px;color:#f4fffb;font-size:15px;font-weight:850;line-height:1.2;letter-spacing:.01em;text-align:center}
.world-status-indicator__progress{display:none;height:6px;margin:0 16px 12px;overflow:hidden;border-radius:999px;background:rgba(255,255,255,.14)}
.world-status-indicator__progress-fill{width:0%;height:100%;border-radius:inherit;background:#e5484d;transition:width .35s ease,background-color .35s ease}
.world-status-indicator[data-kind='progress']{max-width:min(340px,calc(100vw - 24px))}
.world-status-indicator[data-kind='progress'] .world-status-indicator__wipe,
.world-status-indicator[data-kind='progress'] .world-status-indicator__progress{display:block}
.world-status-indicator[data-kind='progress'] .world-status-indicator__lines,
.world-status-indicator[data-kind='progress'] .world-status-indicator__stages{display:none}
.world-status-indicator[data-kind='checkpoint-progress']{max-width:min(390px,calc(100vw - 24px))}
.world-status-indicator[data-kind='checkpoint-progress'] .world-status-indicator__progress{display:block}
.world-status-indicator[data-kind='checkpoint-progress'] .world-status-indicator__lines{display:none}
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
    constructor({ documentRef = globalThis.document, getOcclusionCollider = null } = {}) {
        this.document = documentRef;
        this.getOcclusionCollider = typeof getOcclusionCollider === 'function' ? getOcclusionCollider : null;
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
                    <div class="world-status-indicator__wipe" data-world-status-wipe></div>
                    <div class="world-status-indicator__progress" data-world-status-progress>
                        <div class="world-status-indicator__progress-fill" data-world-status-progress-fill></div>
                    </div>
                    <div class="world-status-indicator__lines" data-world-status-lines></div>
                    <div class="world-status-indicator__stages" data-world-status-stages hidden></div>
                </div>`;
            this.layer.appendChild(element);
            entry = {
                id: key,
                element,
                heading: element.querySelector('[data-world-status-heading]'),
                wipe: element.querySelector('[data-world-status-wipe]'),
                progressFill: element.querySelector('[data-world-status-progress-fill]'),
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
                wipeTarget: '',
                wipeDisplayed: '',
                wipeFrom: '',
                wipeStart: null,
                progressValue: -1,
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
        const size = ['large', 'normal', 'compact'].includes(state.size) ? state.size : entry.size;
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
        if ('wipeText' in state) this.setWipeText(entry, state.wipeText);
        if ('progress' in state) this.setProgress(entry, state.progress);
        return entry;
    }

    setWipeText(entry, text) {
        const next = String(text ?? '');
        if (entry.wipeTarget === next) return;
        entry.wipeFrom = entry.wipeDisplayed;
        entry.wipeTarget = next;
        entry.wipeStart = null;
    }

    setProgress(entry, value) {
        const next = THREE.MathUtils.clamp(Number(value) || 0, 0, 1);
        if (entry.progressValue === next) return;
        entry.progressValue = next;
        entry.progressFill.style.width = `${Math.round(next * 100)}%`;
        entry.progressFill.style.backgroundColor = progressColor(next);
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

    // "Progress" kind only: erases the previously displayed phrase character
    // by character, then types the new target in — rather than the additive,
    // never-erasing typewriter above, which is built for a growing checklist.
    updateWipeText(entry) {
        if (entry.kind !== 'progress') return;
        const reducedMotion = this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (reducedMotion) {
            if (entry.wipeDisplayed !== entry.wipeTarget) {
                entry.wipeDisplayed = entry.wipeTarget;
                entry.wipe.textContent = entry.wipeDisplayed;
            }
            return;
        }
        const now = this.document.defaultView?.performance?.now?.() ?? Date.now();
        if (entry.wipeStart == null) entry.wipeStart = now;
        const elapsed = now - entry.wipeStart;
        const eraseDuration = entry.wipeFrom.length ? Math.min(260, entry.wipeFrom.length * 14) : 0;
        const charDuration = 32;
        let displayed;
        if (elapsed < eraseDuration) {
            const remaining = Math.max(0, Math.round(entry.wipeFrom.length * (1 - elapsed / eraseDuration)));
            displayed = entry.wipeFrom.slice(0, remaining);
        } else {
            const typedCount = Math.max(0, Math.min(
                entry.wipeTarget.length,
                Math.floor((elapsed - eraseDuration) / charDuration),
            ));
            displayed = entry.wipeTarget.slice(0, typedCount);
        }
        if (displayed !== entry.wipeDisplayed) {
            entry.wipeDisplayed = displayed;
            entry.wipe.textContent = displayed;
        }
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
            if (this.getOcclusionCollider) {
                camera.getWorldPosition(_occlusionOrigin);
                _occlusionDirection.subVectors(_worldPosition, _occlusionOrigin);
                const rayDistance = _occlusionDirection.length();
                if (rayDistance > OCCLUSION_RAY_MARGIN) {
                    _occlusionDirection.multiplyScalar(1 / rayDistance);
                    const occluded = isOcclusionRayBlocked({
                        collider: this.getOcclusionCollider() ?? null,
                        origin: _occlusionOrigin,
                        direction: _occlusionDirection,
                        distance: rayDistance - OCCLUSION_RAY_MARGIN,
                    });
                    if (occluded) {
                        entry.element.style.display = 'none';
                        continue;
                    }
                }
            }
            const fadeStart = entry.maxDistance * 0.72;
            const fade = distance <= fadeStart
                ? 1
                : 1 - (distance - fadeStart) / Math.max(0.1, entry.maxDistance - fadeStart);
            const scale = 0.92 + Math.max(0, fade) * 0.08;
            entry.element.style.display = 'block';
            this.updateTypewriter(entry);
            this.updateWipeText(entry);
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
            wipeText: entry.wipeTarget,
            progress: entry.progressValue,
            attached: Boolean(entry.anchor?.parent),
        }]));
    }

    dispose() {
        this.clear();
        this.layer?.remove();
        this.layer = null;
    }
}
