const MAP_SWITCHER_STYLE_ID = 'map-switcher-styles';

const MAP_SWITCHER_STYLES = `
#map-switcher-toggle {
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 78px);
    right: calc(env(safe-area-inset-right, 0px) + 18px);
    z-index: 7200;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    min-width: 112px;
    min-height: 44px;
    padding: 0 15px 0 10px;
    border: 1px solid rgba(179, 239, 229, .52);
    border-radius: 999px;
    color: #effdfa;
    background: rgba(9, 37, 43, .92);
    box-shadow: 0 8px 24px rgba(3, 20, 24, .28);
    font: 800 10px/1 Inter, system-ui, sans-serif;
    letter-spacing: .09em;
    text-transform: uppercase;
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
#map-switcher-toggle:hover:not(:disabled) {
    border-color: rgba(128, 238, 216, .8);
    background: rgba(15, 58, 62, .96);
}
#map-switcher-toggle:active:not(:disabled) { transform: translateY(1px); }
#map-switcher-toggle:disabled { cursor: progress; opacity: .58; }
#map-switcher-toggle:focus-visible { outline: 3px solid #78ead9; outline-offset: 2px; }

@media (max-width: 680px) {
    #map-switcher-toggle {
        top: calc(env(safe-area-inset-top, 0px) + 12px);
        right: calc(env(safe-area-inset-right, 0px) + 12px);
        width: 48px;
        min-width: 48px;
        min-height: 48px;
        gap: 0;
        overflow: hidden;
        padding: 0;
        color: transparent;
        font-size: 0;
        letter-spacing: 0;
    }
}
@media (prefers-reduced-motion: reduce) {
    #map-switcher-toggle { transition: none; }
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
        documentRef = globalThis.document,
    } = {}) {
        if (!documentRef) throw new Error('MapSwitcher requires a document');
        if (options.length !== 2) throw new Error('MapSwitcher requires exactly two map options');
        this.document = documentRef;
        this.options = options.map((option) => ({ ...option }));
        this.activeScene = activeScene;
        this.onSelect = onSelect;
        this.available = true;
        this.busy = false;
        injectStyles(this.document);
        this.build();
        this.bind();
        this.refresh();
    }

    build() {
        this.toggleButton = this.document.createElement('button');
        this.toggleButton.id = 'map-switcher-toggle';
        this.toggleButton.type = 'button';
        this.document.body.appendChild(this.toggleButton);
    }

    bind() {
        this.handleToggle = () => { void this.toggle(); };
        this.toggleButton.addEventListener('click', this.handleToggle);
    }

    targetOption() {
        return this.options.find(({ id }) => id !== this.activeScene) ?? this.options[0];
    }

    setAvailable(available) {
        this.available = Boolean(available);
        this.toggleButton.hidden = !this.available;
        this.toggleButton.disabled = !this.available || this.busy;
        return this.available;
    }

    async toggle() {
        if (!this.available || this.busy) return false;
        return this.select(this.targetOption().id);
    }

    async select(sceneId) {
        if (
            !this.available
            || this.busy
            || sceneId === this.activeScene
            || !this.options.some(({ id }) => id === sceneId)
        ) return false;
        this.busy = true;
        this.toggleButton.disabled = true;
        this.toggleButton.setAttribute('aria-busy', 'true');
        try {
            const accepted = await this.onSelect?.(sceneId);
            if (accepted === false) return false;
            this.setActiveScene(sceneId);
            return true;
        } catch (error) {
            console.error('[map-switcher] map selection failed', error);
            return false;
        } finally {
            this.busy = false;
            this.toggleButton.removeAttribute('aria-busy');
            this.toggleButton.disabled = !this.available;
        }
    }

    setActiveScene(sceneId) {
        this.activeScene = sceneId;
        this.refresh();
        return this.activeScene;
    }

    refresh() {
        const target = this.targetOption();
        this.toggleButton.textContent = target.buttonLabel ?? target.label;
        this.toggleButton.setAttribute('aria-label', `Switch to ${target.label}`);
        this.toggleButton.title = `Switch to ${target.label}`;
        this.toggleButton.dataset.targetScene = target.id;
    }

    getDebugState() {
        const target = this.targetOption();
        return {
            available: this.available,
            busy: this.busy,
            activeScene: this.activeScene,
            targetScene: target.id,
            targetLabel: target.label,
            options: this.options.map(({ id, label }) => ({ id, label })),
        };
    }

    destroy() {
        this.toggleButton.removeEventListener('click', this.handleToggle);
        this.toggleButton.remove();
    }
}
