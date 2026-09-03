import {
    DEFAULT_AVATAR_APPEARANCE,
    OUTFIT_PRESETS,
    normalizeAvatarAppearance,
} from '../characters/player-avatar.js';

export const AVATAR_STORAGE_KEY = 'farmPlayerAppearanceV1';

const CUSTOMIZER_STYLES = `
#avatar-customizer-toggle {
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 18px);
    right: calc(env(safe-area-inset-right, 0px) + 18px);
    z-index: 7200;
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 44px;
    padding: 0 16px 0 10px;
    border: 1px solid rgba(179, 239, 229, 0.52);
    border-radius: 999px;
    color: #effdfa;
    background: rgba(9, 37, 43, 0.9);
    box-shadow: 0 8px 24px rgba(3, 20, 24, 0.28);
    font: 750 12px/1 system-ui, sans-serif;
    letter-spacing: 0.11em;
    cursor: pointer;
    touch-action: manipulation;
}
#avatar-customizer-toggle::before {
    content: '';
    width: 25px;
    height: 25px;
    border-radius: 50%;
    background:
        radial-gradient(circle at 50% 35%, var(--avatar-toggle-skin, #dca47c) 0 25%, transparent 27%),
        linear-gradient(135deg, var(--avatar-toggle-top, #f4f0e7) 50%, var(--avatar-toggle-accent, #27b7aa) 51%);
    box-shadow: inset 0 0 0 2px rgba(255,255,255,0.55);
}
#avatar-customizer-toggle:focus-visible,
.avatar-customizer button:focus-visible {
    outline: 3px solid #78ead9;
    outline-offset: 2px;
}
.avatar-customizer {
    position: fixed;
    inset: 0;
    z-index: 8000;
    pointer-events: none;
    font-family: Inter, ui-sans-serif, system-ui, sans-serif;
    color: #eaf7f5;
}
.avatar-customizer[data-open='true'] { pointer-events: auto; }
.avatar-customizer__backdrop {
    position: absolute;
    inset: 0;
    border: 0;
    padding: 0;
    background: rgba(3, 14, 17, 0.62);
    opacity: 0;
    transition: opacity 160ms ease;
}
.avatar-customizer[data-open='true'] .avatar-customizer__backdrop { opacity: 1; }
.avatar-customizer__panel {
    position: absolute;
    top: 0;
    right: 0;
    width: min(430px, 94vw);
    height: 100%;
    display: flex;
    flex-direction: column;
    background: #0d272d;
    border-left: 1px solid rgba(124, 218, 204, 0.26);
    box-shadow: -18px 0 55px rgba(0, 8, 10, 0.42);
    transform: translateX(102%);
    transition: transform 190ms ease;
    overflow: hidden;
}
.avatar-customizer[data-open='true'] .avatar-customizer__panel { transform: translateX(0); }
.avatar-customizer__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(env(safe-area-inset-top, 0px) + 18px) 20px 14px;
    border-bottom: 1px solid rgba(138, 221, 209, 0.15);
}
.avatar-customizer__eyebrow {
    margin: 0 0 5px;
    color: #76dbc9;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.16em;
    text-transform: uppercase;
}
.avatar-customizer h2 {
    margin: 0;
    font-size: 23px;
    line-height: 1.1;
    letter-spacing: -0.02em;
}
.avatar-customizer__close {
    width: 42px;
    height: 42px;
    border-radius: 50%;
    border: 1px solid rgba(178, 229, 221, 0.28);
    color: #f0fbf9;
    background: #18373d;
    font-size: 23px;
    cursor: pointer;
}
.avatar-customizer__scroll {
    flex: 1;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 18px 20px 28px;
}
.avatar-customizer__hero {
    display: grid;
    grid-template-columns: 92px 1fr;
    align-items: center;
    gap: 17px;
    min-height: 116px;
    padding: 14px;
    border: 1px solid rgba(131, 220, 207, 0.2);
    border-radius: 18px;
    background: linear-gradient(145deg, #173a41, #102d34);
}
.avatar-customizer__preview {
    position: relative;
    width: 86px;
    height: 92px;
    border-radius: 19px;
    overflow: hidden;
    background: radial-gradient(circle at 50% 32%, #d9f3ee 0, #8fc7be 48%, #4e8d85 100%);
}
.avatar-preview__head {
    position: absolute;
    left: 50%;
    top: 16px;
    width: 35px;
    height: 39px;
    transform: translateX(-50%);
    border-radius: 45% 45% 48% 48%;
    background: var(--avatar-skin);
    box-shadow: inset -5px -4px 0 rgba(78, 39, 25, 0.12);
}
.avatar-preview__hair {
    position: absolute;
    left: 50%;
    top: 12px;
    width: 39px;
    height: 21px;
    transform: translateX(-50%);
    border-radius: 50% 50% 32% 32%;
    background: var(--avatar-hair);
    z-index: 2;
}
.avatar-preview__eyes {
    position: absolute;
    left: 50%;
    top: 34px;
    width: 18px;
    height: 4px;
    transform: translateX(-50%);
    border-left: 4px solid #182124;
    border-right: 4px solid #182124;
    z-index: 3;
}
.avatar-preview__body {
    position: absolute;
    left: 50%;
    bottom: -13px;
    width: 62px;
    height: 54px;
    transform: translateX(-50%);
    border-radius: 18px 18px 8px 8px;
    background: linear-gradient(90deg, var(--avatar-top) 0 48%, var(--avatar-accent) 49% 54%, var(--avatar-top) 55%);
}
.avatar-customizer__hero strong { display: block; font-size: 16px; }
.avatar-customizer__hero p {
    margin: 6px 0 0;
    color: #b8d4d0;
    font-size: 12px;
    line-height: 1.45;
}
.avatar-customizer__section { margin-top: 24px; }
.avatar-customizer__section-title {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    margin-bottom: 10px;
}
.avatar-customizer__section h3 {
    margin: 0;
    font-size: 13px;
    letter-spacing: 0.03em;
}
.avatar-customizer__section small { color: #7fa9a3; font-size: 10px; }
.avatar-customizer__swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
}
.avatar-customizer__swatch {
    width: 43px;
    height: 43px;
    padding: 4px;
    border: 2px solid transparent;
    border-radius: 50%;
    background: transparent;
    cursor: pointer;
}
.avatar-customizer__swatch span {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: var(--swatch);
    box-shadow: inset 0 0 0 1px rgba(255,255,255,0.24);
}
.avatar-customizer__swatch[aria-pressed='true'] {
    border-color: #72dfce;
    background: rgba(114, 223, 206, 0.12);
}
.avatar-customizer__cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 9px;
}
.avatar-customizer__card {
    min-height: 56px;
    padding: 10px 11px;
    border: 1px solid rgba(151, 210, 201, 0.19);
    border-radius: 12px;
    color: #d9ebe8;
    background: #143239;
    text-align: left;
    font: 650 12px/1.25 system-ui, sans-serif;
    cursor: pointer;
}
.avatar-customizer__card span {
    display: block;
    width: 100%;
    height: 7px;
    margin-top: 8px;
    border-radius: 99px;
    background: var(--card-accent, #5da99e);
}
.avatar-customizer__card[aria-pressed='true'] {
    border-color: #72dfce;
    color: #fff;
    background: #1c4650;
    box-shadow: inset 0 0 0 1px rgba(114, 223, 206, 0.28);
}
.avatar-customizer[data-loading='true'] .avatar-customizer__card[aria-pressed='true'] {
    cursor: progress;
    opacity: 0.68;
}
.avatar-customizer__footer {
    display: grid;
    grid-template-columns: 1fr 1fr 1.3fr;
    gap: 9px;
    padding: 13px 20px calc(env(safe-area-inset-bottom, 0px) + 14px);
    border-top: 1px solid rgba(138, 221, 209, 0.15);
    background: #0b2227;
}
.avatar-customizer__footer button {
    min-height: 44px;
    border: 1px solid rgba(156, 220, 211, 0.25);
    border-radius: 12px;
    color: #dbeae8;
    background: #17343a;
    font-weight: 750;
    cursor: pointer;
}
.avatar-customizer__footer .avatar-customizer__done {
    border-color: #5fd6c4;
    color: #092523;
    background: #72dfce;
}
body.avatar-customizer-open canvas { pointer-events: none; }
@media (max-width: 680px) {
    #avatar-customizer-toggle {
        top: calc(env(safe-area-inset-top, 0px) + 12px);
        right: calc(env(safe-area-inset-right, 0px) + 12px);
        min-height: 42px;
        padding-right: 13px;
    }
    .avatar-customizer__panel {
        top: auto;
        bottom: 0;
        width: 100%;
        height: min(84vh, 760px);
        border-top: 1px solid rgba(124, 218, 204, 0.3);
        border-left: 0;
        border-radius: 22px 22px 0 0;
        transform: translateY(102%);
    }
    .avatar-customizer[data-open='true'] .avatar-customizer__panel { transform: translateY(0); }
    .avatar-customizer__header { padding-top: 16px; }
    .avatar-customizer__scroll { padding: 14px 16px 24px; }
    .avatar-customizer__footer { padding-left: 16px; padding-right: 16px; }
}
@media (prefers-reduced-motion: reduce) {
    .avatar-customizer__panel, .avatar-customizer__backdrop { transition: none; }
}
`;

function hexCss(value) {
    return `#${Number(value).toString(16).padStart(6, '0')}`;
}

function injectStyles() {
    if (document.getElementById('avatar-customizer-styles')) return;
    const style = document.createElement('style');
    style.id = 'avatar-customizer-styles';
    style.textContent = CUSTOMIZER_STYLES;
    document.head.appendChild(style);
}

export function loadAvatarAppearance(storage = globalThis.localStorage) {
    if (!storage) return { ...DEFAULT_AVATAR_APPEARANCE };
    try {
        const saved = JSON.parse(storage.getItem(AVATAR_STORAGE_KEY) ?? '{}');
        return normalizeAvatarAppearance(saved);
    } catch (_) {
        return { ...DEFAULT_AVATAR_APPEARANCE };
    }
}

export function saveAvatarAppearance(appearance, storage = globalThis.localStorage) {
    const normalized = normalizeAvatarAppearance(appearance);
    try { storage?.setItem(AVATAR_STORAGE_KEY, JSON.stringify(normalized)); } catch (_) {}
    return normalized;
}

function swatchButtons(field, catalog) {
    return Object.entries(catalog).map(([id, option]) => `
        <button class="avatar-customizer__swatch" type="button"
            data-avatar-field="${field}" data-avatar-value="${id}"
            aria-label="${option.label}" aria-pressed="false"
            style="--swatch:${hexCss(option.color)}"><span></span></button>
    `).join('');
}

function cardButtons(field, catalog, colorResolver = null) {
    return Object.entries(catalog).map(([id, option]) => `
        <button class="avatar-customizer__card" type="button"
            data-avatar-field="${field}" data-avatar-value="${id}"
            aria-pressed="false" style="--card-accent:${colorResolver ? colorResolver(option) : '#5da99e'}">
            ${option.label}<span></span>
        </button>
    `).join('');
}

function section(title, hint, content, className = '') {
    return `
        <section class="avatar-customizer__section ${className}">
            <div class="avatar-customizer__section-title"><h3>${title}</h3><small>${hint}</small></div>
            ${content}
        </section>
    `;
}

function isEditableTarget(target) {
    return target instanceof HTMLElement && (
        target.isContentEditable ||
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    );
}

export class AvatarCustomizer {
    constructor({
        avatar,
        initialAppearance = loadAvatarAppearance(),
        onChange = null,
        onOpenChange = null,
        launcherVisible = true,
        storage = globalThis.localStorage,
    } = {}) {
        if (!avatar) throw new Error('AvatarCustomizer requires an avatar');
        injectStyles();
        this.avatar = avatar;
        this.available = avatar.supportsOutfits !== false;
        this.launcherVisible = this.available && Boolean(launcherVisible);
        this.storage = storage;
        this.onChange = onChange;
        this.onOpenChange = onOpenChange;
        this.isOpen = false;
        this.appearance = normalizeAvatarAppearance(initialAppearance);
        this.handleAvatarLoading = () => {
            if (this.root) this.root.dataset.loading = 'true';
        };
        this.handleAvatarSettled = (event) => {
            this.appearance = normalizeAvatarAppearance(event.appearance);
            saveAvatarAppearance(this.appearance, this.storage);
            if (this.root) this.refresh();
        };
        this.avatar.group.addEventListener('appearance-loading', this.handleAvatarLoading);
        this.avatar.group.addEventListener('appearance-settled', this.handleAvatarSettled);
        this.avatar.group.addEventListener('appearance-error', this.handleAvatarSettled);
        this.avatar.applyAppearance(this.appearance);
        this.build();
        this.toggle.hidden = !this.launcherVisible;
        this.root.hidden = !this.available;
        this.toggle.style.display = this.launcherVisible ? '' : 'none';
        this.root.style.display = this.available ? '' : 'none';
        this.bind();
        this.refresh();
    }

    build() {
        this.toggle = document.createElement('button');
        this.toggle.id = 'avatar-customizer-toggle';
        this.toggle.type = 'button';
        this.toggle.textContent = 'OUTFITS';
        this.toggle.setAttribute('aria-haspopup', 'dialog');
        this.toggle.setAttribute('aria-expanded', 'false');

        this.root = document.createElement('div');
        this.root.className = 'avatar-customizer';
        this.root.dataset.open = 'false';
        this.root.inert = true;
        this.root.setAttribute('aria-hidden', 'true');
        this.root.innerHTML = `
            <button class="avatar-customizer__backdrop" type="button" aria-label="Close character studio"></button>
            <section class="avatar-customizer__panel" role="dialog" aria-modal="true" aria-label="Player Wardrobe">
                <header class="avatar-customizer__header">
                    <div><p class="avatar-customizer__eyebrow">Player clothing</p><h2>Wardrobe</h2></div>
                    <button class="avatar-customizer__close" type="button" aria-label="Close">×</button>
                </header>
                <div class="avatar-customizer__scroll">
                    <div class="avatar-customizer__hero">
                        <div class="avatar-customizer__preview" aria-hidden="true">
                            <div class="avatar-preview__body"></div>
                            <div class="avatar-preview__head"></div>
                            <div class="avatar-preview__hair"></div>
                            <div class="avatar-preview__eyes"></div>
                        </div>
                        <div><strong data-avatar-summary>Dairy Field Uniform</strong><p>Choose a fitted role uniform. Supervisor switches to the cached female character while movement and collision stay unchanged.</p></div>
                    </div>
                    ${section('Outfit', '4 fitted choices', `<div class="avatar-customizer__cards">${cardButtons('outfit', OUTFIT_PRESETS, (option) => hexCss(option.accent))}</div>`)}
                </div>
                <footer class="avatar-customizer__footer">
                    <button type="button" data-avatar-action="reset">Reset</button>
                    <button type="button" data-avatar-action="randomize">Try another</button>
                    <button class="avatar-customizer__done" type="button" data-avatar-action="done">Done</button>
                </footer>
            </section>
        `;
        document.body.append(this.toggle, this.root);
        this.panel = this.root.querySelector('.avatar-customizer__panel');
        this.summary = this.root.querySelector('[data-avatar-summary]');
        this.preview = this.root.querySelector('.avatar-customizer__preview');
    }

    bind() {
        this.handleToggle = () => this.setOpen(!this.isOpen);
        this.handleClick = (event) => {
            const option = event.target.closest('[data-avatar-field]');
            if (option) {
                this.setAppearance({ [option.dataset.avatarField]: option.dataset.avatarValue });
                return;
            }
            const action = event.target.closest('[data-avatar-action]')?.dataset.avatarAction;
            if (action === 'done') this.setOpen(false);
            if (action === 'reset') this.setAppearance(DEFAULT_AVATAR_APPEARANCE);
            if (action === 'randomize') this.randomize();
            if (event.target.closest('.avatar-customizer__close, .avatar-customizer__backdrop')) this.setOpen(false);
        };
        this.handleKey = (event) => {
            if (event.key === 'Escape' && this.isOpen) {
                event.preventDefault();
                this.setOpen(false);
                return;
            }
            if (
                event.key.toLowerCase() === 'c' &&
                this.launcherVisible &&
                !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
                !isEditableTarget(event.target)
            ) {
                event.preventDefault();
                this.setOpen(!this.isOpen);
            }
        };
        this.toggle.addEventListener('click', this.handleToggle);
        this.root.addEventListener('click', this.handleClick);
        window.addEventListener('keydown', this.handleKey);
    }

    setOpen(open) {
        const next = Boolean(open);
        if (next === this.isOpen) return;
        this.isOpen = next;
        this.root.dataset.open = String(next);
        this.root.inert = !next;
        this.root.setAttribute('aria-hidden', String(!next));
        this.toggle.setAttribute('aria-expanded', String(next));
        document.body.classList.toggle('avatar-customizer-open', next);
        if (next) {
            requestAnimationFrame(() => this.root.querySelector('.avatar-customizer__close')?.focus());
        } else {
            this.toggle.focus({ preventScroll: true });
        }
        this.onOpenChange?.(next);
    }

    setAppearance(patch, { persist = true } = {}) {
        this.appearance = normalizeAvatarAppearance({ ...this.appearance, ...patch });
        this.avatar.applyAppearance(this.appearance);
        if (persist) saveAvatarAppearance(this.appearance, this.storage);
        this.refresh();
        this.onChange?.({ ...this.appearance });
        return { ...this.appearance };
    }

    randomize() {
        const pick = (catalog) => {
            const ids = Object.keys(catalog);
            return ids[Math.floor(Math.random() * ids.length)];
        };
        return this.setAppearance({ outfit: pick(OUTFIT_PRESETS) });
    }

    refresh() {
        for (const button of this.root.querySelectorAll('[data-avatar-field]')) {
            const active = this.appearance[button.dataset.avatarField] === button.dataset.avatarValue;
            button.setAttribute('aria-pressed', String(active));
        }
        const outfit = OUTFIT_PRESETS[this.appearance.outfit];
        this.root.dataset.loading = String(this.avatar.transitionState === 'loading');
        this.summary.textContent = outfit.label;
        this.preview.style.setProperty('--avatar-skin', hexCss(outfit.skin));
        this.preview.style.setProperty('--avatar-hair', hexCss(outfit.hair));
        this.preview.style.setProperty('--avatar-top', hexCss(outfit.top));
        this.preview.style.setProperty('--avatar-accent', hexCss(outfit.accent));
        this.toggle.style.setProperty('--avatar-toggle-skin', hexCss(outfit.skin));
        this.toggle.style.setProperty('--avatar-toggle-top', hexCss(outfit.top));
        this.toggle.style.setProperty('--avatar-toggle-accent', hexCss(outfit.accent));
    }

    getDebugState() {
        return {
            open: this.isOpen,
            appearance: { ...this.appearance },
            optionCount: this.root.querySelectorAll('[data-avatar-field]').length,
            avatar: this.avatar.getDebugState(),
        };
    }

    destroy() {
        this.toggle.removeEventListener('click', this.handleToggle);
        this.root.removeEventListener('click', this.handleClick);
        window.removeEventListener('keydown', this.handleKey);
        this.avatar.group.removeEventListener('appearance-loading', this.handleAvatarLoading);
        this.avatar.group.removeEventListener('appearance-settled', this.handleAvatarSettled);
        this.avatar.group.removeEventListener('appearance-error', this.handleAvatarSettled);
        document.body.classList.remove('avatar-customizer-open');
        this.toggle.remove();
        this.root.remove();
    }
}
