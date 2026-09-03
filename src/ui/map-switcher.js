const MAP_SWITCHER_STYLE_ID = 'map-switcher-styles';

const MAP_SWITCHER_STYLES = `
#map-switcher-toggle {
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 78px);
    right: calc(env(safe-area-inset-right, 0px) + 18px);
    z-index: 7200;
    display: inline-flex;
    align-items: center;
    gap: 9px;
    min-height: 44px;
    padding: 0 16px 0 10px;
    border: 1px solid rgba(179, 239, 229, .52);
    border-radius: 999px;
    color: #effdfa;
    background: rgba(9, 37, 43, .92);
    box-shadow: 0 8px 24px rgba(3, 20, 24, .28);
    font: 800 11px/1 Inter, system-ui, sans-serif;
    letter-spacing: .11em;
    cursor: pointer;
    touch-action: manipulation;
}
#map-switcher-toggle::before {
    content: '';
    width: 25px;
    height: 25px;
    flex: 0 0 auto;
    border-radius: 8px;
    background:
        linear-gradient(135deg, transparent 46%, rgba(255,255,255,.82) 47% 53%, transparent 54%),
        linear-gradient(45deg, #71e2c8 0 46%, #247e83 47% 100%);
    box-shadow: inset 0 0 0 2px rgba(255,255,255,.42);
    transform: rotate(-5deg);
}
#map-switcher-toggle:focus-visible,
.map-switcher button:focus-visible {
    outline: 3px solid #78ead9;
    outline-offset: 2px;
}
.map-switcher {
    position: fixed;
    inset: 0;
    z-index: 8000;
    color: #eaf7f5;
    font-family: Inter, ui-sans-serif, system-ui, sans-serif;
    pointer-events: none;
}
.map-switcher[data-open='true'] { pointer-events: auto; }
.map-switcher__backdrop {
    position: absolute;
    inset: 0;
    padding: 0;
    border: 0;
    background: rgba(3, 14, 17, .64);
    opacity: 0;
    transition: opacity 160ms ease;
}
.map-switcher[data-open='true'] .map-switcher__backdrop { opacity: 1; }
.map-switcher__panel {
    position: absolute;
    top: 0;
    right: 0;
    width: min(430px, 94vw);
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-left: 1px solid rgba(124, 218, 204, .26);
    background: #0d272d;
    box-shadow: -18px 0 55px rgba(0, 8, 10, .42);
    transform: translateX(102%);
    transition: transform 190ms ease;
}
.map-switcher[data-open='true'] .map-switcher__panel { transform: translateX(0); }
.map-switcher__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(env(safe-area-inset-top, 0px) + 18px) 20px 14px;
    border-bottom: 1px solid rgba(138, 221, 209, .15);
}
.map-switcher__eyebrow {
    margin: 0 0 5px;
    color: #76dbc9;
    font-size: 10px;
    font-weight: 850;
    letter-spacing: .16em;
    text-transform: uppercase;
}
.map-switcher h2 { margin: 0; font-size: 23px; line-height: 1.1; letter-spacing: -.02em; }
.map-switcher__close {
    width: 42px;
    height: 42px;
    border: 1px solid rgba(178, 229, 221, .28);
    border-radius: 50%;
    color: #f0fbf9;
    background: #18373d;
    font-size: 23px;
    cursor: pointer;
}
.map-switcher__content {
    flex: 1;
    overflow: auto;
    overscroll-behavior: contain;
    padding: 18px 20px 28px;
}
.map-switcher__intro {
    margin: 0 0 16px;
    color: #b8d4d0;
    font-size: 12px;
    line-height: 1.5;
}
.map-switcher__options { display: grid; gap: 11px; }
.map-switcher__option {
    position: relative;
    min-height: 118px;
    padding: 16px;
    overflow: hidden;
    border: 1px solid rgba(151, 210, 201, .2);
    border-radius: 17px;
    color: #e8f8f5;
    background: linear-gradient(145deg, #173a41, #102d34);
    text-align: left;
    cursor: pointer;
}
.map-switcher__option::after {
    content: '';
    position: absolute;
    right: -22px;
    bottom: -32px;
    width: 112px;
    height: 112px;
    border: 1px solid rgba(103, 225, 195, .22);
    border-radius: 50%;
    box-shadow: 0 0 0 18px rgba(103, 225, 195, .045), 0 0 0 39px rgba(103, 225, 195, .025);
}
.map-switcher__option[aria-pressed='true'] {
    border-color: #72dfce;
    background: linear-gradient(145deg, #1c4c50, #12363c);
    box-shadow: inset 0 0 0 1px rgba(114, 223, 206, .23);
}
.map-switcher__option-kicker {
    display: block;
    margin-bottom: 8px;
    color: #77dfca;
    font-size: 9px;
    font-weight: 900;
    letter-spacing: .14em;
    text-transform: uppercase;
}
.map-switcher__option strong { display: block; font-size: 17px; }
.map-switcher__option small {
    display: block;
    max-width: 275px;
    margin-top: 7px;
    color: #aacbc5;
    font-size: 11px;
    line-height: 1.42;
}
.map-switcher__current {
    position: absolute;
    top: 13px;
    right: 13px;
    padding: 5px 8px;
    border-radius: 999px;
    color: #092a27;
    background: #7ae6ce;
    font-size: 8px;
    font-weight: 950;
    letter-spacing: .08em;
    text-transform: uppercase;
}
.map-switcher__option:not([aria-pressed='true']) .map-switcher__current { display: none; }
.map-switcher[data-busy='true'] .map-switcher__option { cursor: progress; opacity: .58; }
body.map-switcher-open canvas { pointer-events: none; }

@media (max-width: 680px) {
    #map-switcher-toggle {
        top: calc(env(safe-area-inset-top, 0px) + 12px);
        right: calc(env(safe-area-inset-right, 0px) + 12px);
        width: 48px;
        min-height: 48px;
        justify-content: center;
        gap: 0;
        padding: 0;
        overflow: hidden;
        color: transparent;
        font-size: 0;
        letter-spacing: 0;
    }
    .map-switcher__panel {
        top: auto;
        bottom: 0;
        width: 100%;
        height: min(72vh, 620px);
        border-top: 1px solid rgba(124, 218, 204, .3);
        border-left: 0;
        border-radius: 22px 22px 0 0;
        transform: translateY(102%);
    }
    .map-switcher[data-open='true'] .map-switcher__panel { transform: translateY(0); }
    .map-switcher__header { padding-top: 16px; }
    .map-switcher__content { padding: 16px; }
    .map-switcher__option { min-height: 108px; }
}
@media (prefers-reduced-motion: reduce) {
    .map-switcher__panel, .map-switcher__backdrop { transition: none; }
}
`;

function injectStyles(documentRef) {
    if (!documentRef || documentRef.getElementById(MAP_SWITCHER_STYLE_ID)) return;
    const style = documentRef.createElement('style');
    style.id = MAP_SWITCHER_STYLE_ID;
    style.textContent = MAP_SWITCHER_STYLES;
    documentRef.head.appendChild(style);
}

export class MapSwitcher {
    constructor({
        options = [],
        activeScene = null,
        onSelect = null,
        onOpenChange = null,
        documentRef = globalThis.document,
    } = {}) {
        if (!documentRef) throw new Error('MapSwitcher requires a document');
        this.document = documentRef;
        this.options = options.map((option) => ({ ...option }));
        if (this.options.length < 2) throw new Error('MapSwitcher requires at least two map options');
        this.activeScene = activeScene;
        this.onSelect = onSelect;
        this.onOpenChange = onOpenChange;
        this.isOpen = false;
        this.available = true;
        this.busy = false;
        injectStyles(this.document);
        this.build();
        this.bind();
        this.refresh();
    }

    build() {
        this.toggle = this.document.createElement('button');
        this.toggle.id = 'map-switcher-toggle';
        this.toggle.type = 'button';
        this.toggle.textContent = 'MAPS';
        this.toggle.setAttribute('aria-label', 'Switch map');
        this.toggle.setAttribute('aria-haspopup', 'dialog');
        this.toggle.setAttribute('aria-expanded', 'false');

        this.root = this.document.createElement('div');
        this.root.className = 'map-switcher';
        this.root.dataset.open = 'false';
        this.root.dataset.busy = 'false';
        this.root.inert = true;
        this.root.setAttribute('aria-hidden', 'true');
        const optionMarkup = this.options.map((option, index) => `
            <button class="map-switcher__option" type="button" data-map-index="${index}" aria-pressed="false">
                <span class="map-switcher__option-kicker">${option.kicker ?? 'Available world'}</span>
                <strong>${option.label}</strong>
                <small>${option.description ?? ''}</small>
                <span class="map-switcher__current">Current</span>
            </button>
        `).join('');
        this.root.innerHTML = `
            <button class="map-switcher__backdrop" type="button" aria-label="Close map selection"></button>
            <section class="map-switcher__panel" role="dialog" aria-modal="true" aria-label="Choose a map">
                <header class="map-switcher__header">
                    <div><p class="map-switcher__eyebrow">Explore another world</p><h2>Choose map</h2></div>
                    <button class="map-switcher__close" type="button" aria-label="Close">×</button>
                </header>
                <div class="map-switcher__content">
                    <p class="map-switcher__intro">Switching maps safely reloads the open world. Your saved dairy-journey progress is retained.</p>
                    <div class="map-switcher__options">${optionMarkup}</div>
                </div>
            </section>`;
        this.document.body.append(this.toggle, this.root);
        this.panel = this.root.querySelector('.map-switcher__panel');
    }

    bind() {
        this.handleToggle = () => this.setOpen(!this.isOpen);
        this.handleClick = (event) => {
            if (event.target.closest('.map-switcher__close, .map-switcher__backdrop')) {
                this.setOpen(false);
                return;
            }
            const option = event.target.closest('[data-map-index]');
            if (!option) return;
            const selected = this.options[Number(option.dataset.mapIndex)];
            if (selected) void this.select(selected.id);
        };
        this.handleKey = (event) => {
            if (event.key === 'Escape' && this.isOpen) {
                event.preventDefault();
                this.setOpen(false);
            }
        };
        this.toggle.addEventListener('click', this.handleToggle);
        this.root.addEventListener('click', this.handleClick);
        globalThis.window?.addEventListener('keydown', this.handleKey);
    }

    setAvailable(available) {
        this.available = Boolean(available);
        this.toggle.hidden = !this.available;
        this.toggle.disabled = !this.available;
        if (!this.available && this.isOpen) this.setOpen(false);
        return this.available;
    }

    setOpen(open) {
        const next = Boolean(open) && this.available && !this.busy;
        if (next === this.isOpen) return this.isOpen;
        this.isOpen = next;
        this.root.dataset.open = String(next);
        this.root.inert = !next;
        this.root.setAttribute('aria-hidden', String(!next));
        this.toggle.setAttribute('aria-expanded', String(next));
        this.document.body.classList.toggle('map-switcher-open', next);
        if (next) {
            this.refresh();
            globalThis.requestAnimationFrame?.(() => this.root.querySelector('.map-switcher__close')?.focus());
        } else if (this.available) {
            this.toggle.focus({ preventScroll: true });
        }
        this.onOpenChange?.(next);
        return this.isOpen;
    }

    async select(sceneId) {
        if (this.busy || !this.options.some(({ id }) => id === sceneId)) return false;
        if (sceneId === this.activeScene) {
            this.setOpen(false);
            return false;
        }
        this.busy = true;
        this.root.dataset.busy = 'true';
        try {
            const accepted = await this.onSelect?.(sceneId);
            if (accepted === false) return false;
            this.setActiveScene(sceneId);
            this.setOpen(false);
            return true;
        } catch (error) {
            console.error('[map-switcher] map selection failed', error);
            return false;
        } finally {
            this.busy = false;
            this.root.dataset.busy = 'false';
        }
    }

    setActiveScene(sceneId) {
        this.activeScene = sceneId;
        this.refresh();
        return this.activeScene;
    }

    refresh() {
        for (const button of this.root.querySelectorAll('[data-map-index]')) {
            const option = this.options[Number(button.dataset.mapIndex)];
            button.setAttribute('aria-pressed', String(option?.id === this.activeScene));
        }
    }

    getDebugState() {
        return {
            open: this.isOpen,
            available: this.available,
            busy: this.busy,
            activeScene: this.activeScene,
            options: this.options.map(({ id, label }) => ({ id, label })),
        };
    }

    destroy() {
        this.toggle.removeEventListener('click', this.handleToggle);
        this.root.removeEventListener('click', this.handleClick);
        globalThis.window?.removeEventListener('keydown', this.handleKey);
        this.document.body.classList.remove('map-switcher-open');
        this.toggle.remove();
        this.root.remove();
    }
}
