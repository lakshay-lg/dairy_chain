const GAME_SHELL_STYLE_ID = 'dairy-game-shell-styles';
const RAD_TO_DEG = 180 / Math.PI;

export const GAME_SHELL_STORAGE_KEY = 'dairyGameShellV1';

export const COUNTRY_DELIGHT_STORE_URLS = Object.freeze({
    android: 'https://play.google.com/store/apps/details?id=app.mycountrydelight.in.countrydelight&hl=en_IN',
    ios: 'https://apps.apple.com/in/app/country-delight-milk-grocery/id1090309756',
});

export function resolveCountryDelightStoreUrl({
    userAgent = globalThis.navigator?.userAgent ?? '',
    platform = globalThis.navigator?.platform ?? '',
    maxTouchPoints = globalThis.navigator?.maxTouchPoints ?? 0,
} = {}) {
    const isIos = /iPad|iPhone|iPod/i.test(userAgent)
        || (platform === 'MacIntel' && maxTouchPoints > 1);
    return isIos ? COUNTRY_DELIGHT_STORE_URLS.ios : COUNTRY_DELIGHT_STORE_URLS.android;
}

export const DEFAULT_GAME_SETTINGS = Object.freeze({
    graphicsQuality: 'auto',
    masterVolume: 80,
    reducedMotion: false,
    showGuidance: true,
    haptics: true,
});

export const DEFAULT_TUTORIAL_STEPS = Object.freeze([
    Object.freeze({
        icon: '↗',
        title: 'Move through the dairy chain',
        body: 'Explore each facility in order, from milk collection to the final home delivery.',
        desktopHint: 'Use W A S D to move, Shift to run, and Space to jump.',
        touchHint: 'Use the fixed left joystick to move. RUN sits above it; JUMP stays on the right.',
    }),
    Object.freeze({
        icon: '◉',
        title: 'Follow the current objective',
        body: 'The objective card stays at the top of the screen and updates as the journey progresses.',
        desktopHint: 'Press E when an interaction prompt appears.',
        touchHint: 'Use Click to enter when the facility prompt appears at mid-right.',
    }),
    Object.freeze({
        icon: '◎',
        title: 'Step into marked areas',
        body: 'A glowing circle marks where you need to stand and observe before the next process begins.',
        desktopHint: 'Remain inside until the observation ring fills.',
        touchHint: 'Remain inside until the observation ring fills.',
    }),
    Object.freeze({
        icon: '✓',
        title: 'Your journey is saved',
        body: 'If you leave a facility or close the game, you can continue from the latest safe checkpoint.',
        desktopHint: 'Press Escape at any time to pause or change settings.',
        touchHint: 'Use the pause button at the top-right to change settings.',
    }),
]);

const QUALITY_OPTIONS = Object.freeze([
    ['auto', 'Auto — recommended'],
    ['compatibility', 'Compatibility'],
    ['low', 'Low-end'],
    ['medium', 'Mid-range'],
    ['high', 'High-end'],
]);

const GAME_SHELL_STYLES = `
.game-shell {
    --shell-ink: #effcf8;
    --shell-muted: #a9ccc4;
    --shell-teal: #58dec0;
    --shell-teal-bright: #7aecd2;
    --shell-deep: #071f24;
    --shell-panel: rgba(8, 35, 40, .96);
    --shell-border: rgba(139, 231, 211, .26);
    --shell-gold: #ffd166;
    position: fixed;
    inset: 0;
    z-index: 9000;
    pointer-events: none;
    color: var(--shell-ink);
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    -webkit-tap-highlight-color: transparent;
}
.game-shell *, .game-shell *::before, .game-shell *::after { box-sizing: border-box; }
.game-shell button, .game-shell input, .game-shell select { font: inherit; }
.game-shell button, .game-shell select, .game-shell input[type='range'] { touch-action: manipulation; }
.game-shell button:focus-visible, .game-shell a:focus-visible, .game-shell select:focus-visible, .game-shell input:focus-visible {
    outline: 3px solid var(--shell-teal-bright);
    outline-offset: 3px;
}
.game-shell [hidden] { display: none !important; }
body[data-game-shell-blocking='true'] #avatar-customizer-toggle,
body[data-game-shell-blocking='true'] #map-switcher-toggle,
body[data-game-shell-blocking='true'] .reward-ui__hud,
body[data-game-shell-blocking='true'] #facility-door-prompt,
body[data-game-shell-blocking='true'] .gpp-workflow-hud,
body[data-game-shell-blocking='true'] #mobile-ui {
    visibility: hidden !important;
    pointer-events: none !important;
}
/* The game shell is the single player-facing process HUD. The older workflow
   cards remain available to their directors for state tracking, but must not
   compete for the same top-centre screen space. */
body[data-game-shell-mounted='true'] #mcc-process-hud,
body[data-game-shell-mounted='true'] #mpp-workflow-hud,
body[data-game-shell-mounted='true'] #dc-workflow-hud {
    display: none !important;
}

.game-shell__objective {
    position: absolute;
    top: calc(env(safe-area-inset-top, 0px) + 14px);
    left: 50%;
    width: min(430px, calc(100vw - 330px));
    min-width: 260px;
    overflow: hidden;
    border: 1px solid var(--shell-border);
    border-radius: 15px;
    color: var(--shell-ink);
    background: rgba(7, 31, 37, .70);
    box-shadow: 0 10px 32px rgba(0, 10, 13, .32);
    backdrop-filter: blur(11px);
    transform: translateX(-50%);
    pointer-events: auto;
}
.game-shell__objective-button {
    width: 100%;
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) auto 16px;
    align-items: center;
    gap: 10px;
    min-height: 58px;
    padding: 9px 12px;
    border: 0;
    color: inherit;
    background: transparent;
    text-align: left;
    cursor: pointer;
}
.game-shell__objective-icon {
    width: 28px;
    height: 28px;
    display: grid;
    place-items: center;
    border: 1px solid rgba(117, 231, 205, .36);
    border-radius: 50%;
    color: #062c29;
    background: linear-gradient(145deg, #78ead0, #32bda4);
    font-size: 15px;
    font-weight: 950;
    transform: rotate(var(--shell-objective-direction, 0deg));
    transition: transform 120ms ease-out;
}
.game-shell__objective-icon[data-guided='false'] { transform: none; }
.game-shell__objective-copy { min-width: 0; }
.game-shell__objective-eyebrow {
    display: block;
    margin-bottom: 3px;
    overflow: hidden;
    color: #7fddca;
    font-size: 9px;
    font-weight: 850;
    letter-spacing: .13em;
    text-overflow: ellipsis;
    text-transform: uppercase;
    white-space: nowrap;
}
.game-shell__objective-title {
    display: block;
    overflow: hidden;
    font-size: 13px;
    font-weight: 760;
    line-height: 1.22;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.game-shell__objective-step {
    color: #a8c8c1;
    font-size: 10px;
    font-weight: 800;
    white-space: nowrap;
}
.game-shell__objective-expand {
    display: none;
    width: 20px;
    height: 20px;
    color: #062c29;
    font-size: 10px;
    line-height: 1;
    border-radius: 50%;
    align-items: center;
    justify-content: center;
    transform: translate(-10px, -1px);
    transition: transform 120ms ease-out, background 120ms ease-out;
}
.game-shell__objective[data-expandable='true'] .game-shell__objective-expand {
    display: flex;
    background: radial-gradient(circle, #ffcf5c, #ff9f43);
    box-shadow: 0 0 0 2px rgba(255, 159, 67, .35), 0 2px 8px rgba(255, 159, 67, .5);
    animation: game-shell-objective-expand-pulse 1.6s ease-in-out infinite;
}
.game-shell__objective[data-expanded='true'] .game-shell__objective-expand {
    transform: translate(-6px, 4px) rotate(180deg);
    animation: none;
}
@keyframes game-shell-objective-expand-pulse {
    0%, 100% { box-shadow: 0 0 0 2px rgba(255, 159, 67, .35), 0 2px 8px rgba(255, 159, 67, .5); }
    50% { box-shadow: 0 0 0 5px rgba(255, 159, 67, .18), 0 2px 10px rgba(255, 159, 67, .65); }
}
.game-shell__objective-detail {
    margin: 0;
    padding: 0 13px 11px 50px;
    color: #c5ded8;
    font-size: 11px;
    line-height: 1.42;
}
.game-shell__objective[data-expanded='false'] .game-shell__objective-detail { display: none; }
.game-shell__objective-narration {
    display: none;
    gap: 10px;
    align-items: flex-start;
    padding: 0 12px 12px 50px;
}
.game-shell__objective[data-expanded='true'] .game-shell__objective-narration { display: flex; }
.game-shell__objective-transcript {
    min-width: 0;
    flex: 1;
    margin: 0;
    color: #d7eee9;
    font-size: 11px;
    line-height: 1.45;
}
.game-shell__objective-voice {
    min-width: 78px;
    min-height: 38px;
    padding: 0 9px;
    border: 1px solid rgba(129, 225, 204, .3);
    border-radius: 10px;
    color: #dff8f2;
    background: #19474a;
    font-size: 10px;
    font-weight: 850;
    cursor: pointer;
}
.game-shell__objective-progress {
    height: 4px;
    overflow: hidden;
    background: rgba(200, 238, 230, .12);
}
.game-shell__objective-progress-fill {
    width: var(--shell-objective-progress, 0%);
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, #24ac91, #75e7c9);
    transition: width 160ms linear;
}
.game-shell__observe {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 7px 12px;
    border-top: 1px solid rgba(124, 220, 201, .13);
    color: #93e8d7;
    background: rgba(17, 63, 67, .72);
    font-size: 9px;
    font-weight: 850;
    letter-spacing: .08em;
    text-transform: uppercase;
}
.game-shell__observe::before {
    content: '';
    width: 8px;
    height: 8px;
    flex: 0 0 auto;
    border-radius: 50%;
    background: #64e1c1;
    box-shadow: 0 0 0 4px rgba(100, 225, 193, .13);
    animation: game-shell-pulse 1.6s ease-in-out infinite;
}
.game-shell__observe-label { flex: 1; }
.game-shell__observe-value { color: #fff; }
.game-shell__autopilot {
    position: absolute;
    left: 50%;
    bottom: calc(env(safe-area-inset-bottom, 0px) + 24px);
    width: min(310px, calc(100vw - 36px));
    min-height: 43px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 9px 6px 12px;
    border: 1px solid rgba(124, 220, 201, .3);
    border-radius: 14px;
    color: #a9ccc4;
    background: rgba(8, 40, 44, .76);
    box-shadow: 0 10px 28px rgba(0, 12, 15, .3);
    backdrop-filter: blur(10px);
    transform: translateX(-50%);
    pointer-events: auto;
}
.game-shell__autopilot[data-active='true'] {
    color: #dffff7;
    background: rgba(28, 91, 85, .8);
}
.game-shell__autopilot-status {
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 7px;
    overflow: hidden;
    font-size: 10px;
    font-weight: 760;
    letter-spacing: .04em;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.game-shell__autopilot-icon {
    color: #69dfc5;
    font-size: 15px;
    line-height: 1;
}
.game-shell__autopilot-button {
    min-width: 76px;
    min-height: 34px;
    flex: 0 0 auto;
    padding: 0 11px;
    border: 1px solid rgba(113, 226, 201, .42);
    border-radius: 10px;
    color: #062a28;
    background: linear-gradient(145deg, #78ead0, #42c8ad);
    font-size: 9px;
    font-weight: 900;
    letter-spacing: .1em;
    text-transform: uppercase;
    cursor: pointer;
}
.game-shell__autopilot[data-active='true'] .game-shell__autopilot-button {
    color: #e8faf6;
    background: rgba(5, 34, 38, .8);
}
.game-shell__autopilot-button:disabled {
    cursor: default;
    filter: saturate(.35);
    opacity: .64;
}

.game-shell__pause-trigger {
    position: absolute;
    top: calc(env(safe-area-inset-top, 0px) + 16px);
    right: calc(env(safe-area-inset-right, 0px) + 16px);
    min-width: 48px;
    height: 48px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 9px;
    padding: 0 15px;
    border: 1px solid rgba(176, 234, 224, .38);
    border-radius: 999px;
    color: #effcf9;
    background: rgba(8, 35, 41, .91);
    box-shadow: 0 8px 24px rgba(3, 18, 22, .3);
    backdrop-filter: blur(10px);
    cursor: pointer;
    pointer-events: auto;
}
.game-shell__pause-glyph { display: flex; gap: 4px; }
.game-shell__pause-glyph::before, .game-shell__pause-glyph::after {
    content: '';
    width: 4px;
    height: 16px;
    border-radius: 3px;
    background: #80e5d0;
}
.game-shell__pause-label { font-size: 10px; font-weight: 850; letter-spacing: .1em; text-transform: uppercase; }

.game-shell__screen {
    position: absolute;
    inset: 0;
    display: none;
    align-items: center;
    justify-content: center;
    overflow: auto;
    overscroll-behavior: contain;
    padding:
        calc(env(safe-area-inset-top, 0px) + 22px)
        calc(env(safe-area-inset-right, 0px) + 22px)
        calc(env(safe-area-inset-bottom, 0px) + 22px)
        calc(env(safe-area-inset-left, 0px) + 22px);
    pointer-events: auto;
}
.game-shell__screen[data-active='true'] { display: flex; }
.game-shell__scrim {
    position: fixed;
    inset: 0;
    border: 0;
    background: rgba(2, 13, 16, .7);
    backdrop-filter: blur(7px);
}
.game-shell__title-screen {
    background:
        radial-gradient(circle at 18% 18%, rgba(50, 190, 157, .23), transparent 34%),
        radial-gradient(circle at 86% 75%, rgba(241, 180, 72, .13), transparent 31%),
        linear-gradient(125deg, rgba(3, 19, 23, .88), rgba(6, 37, 40, .7));
    backdrop-filter: blur(4px);
}
.game-shell__title-layout {
    position: relative;
    width: min(1040px, 100%);
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(310px, .8fr);
    align-items: center;
    gap: clamp(28px, 7vw, 88px);
}
.game-shell__brand-mark {
    width: 68px;
    height: 68px;
    display: grid;
    place-items: center;
    margin-bottom: 22px;
    border: 1px solid rgba(140, 234, 213, .38);
    border-radius: 22px;
    color: #d8fff6;
    background: linear-gradient(145deg, rgba(33, 134, 121, .92), rgba(11, 67, 69, .95));
    box-shadow: 0 18px 46px rgba(0, 18, 21, .3), inset 0 1px rgba(255, 255, 255, .17);
}
.game-shell__brand-mark svg { width: 37px; height: 45px; fill: currentColor; }
.game-shell__kicker {
    margin: 0 0 11px;
    color: #79dfcb;
    font-size: 11px;
    font-weight: 900;
    letter-spacing: .2em;
    text-transform: uppercase;
}
.game-shell__title-copy h1 {
    max-width: 720px;
    margin: 0;
    font-size: clamp(45px, 7vw, 86px);
    font-weight: 850;
    letter-spacing: -.055em;
    line-height: .94;
    text-wrap: balance;
}
.game-shell__title-copy > p:last-child {
    max-width: 590px;
    margin: 20px 0 0;
    color: #bad6d0;
    font-size: clamp(14px, 2vw, 18px);
    line-height: 1.55;
}
.game-shell__title-actions {
    display: grid;
    gap: 10px;
    padding: 20px;
    border: 1px solid var(--shell-border);
    border-radius: 22px;
    background: rgba(6, 30, 35, .84);
    box-shadow: 0 24px 70px rgba(0, 8, 11, .37);
    backdrop-filter: blur(16px);
}
.game-shell__title-actions-note {
    margin: 5px 2px 0;
    color: #82a9a3;
    font-size: 10px;
    line-height: 1.45;
    text-align: center;
}

.game-shell__panel {
    position: relative;
    width: min(480px, 100%);
    max-height: min(740px, calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 44px));
    overflow: auto;
    border: 1px solid var(--shell-border);
    border-radius: 24px;
    background: linear-gradient(150deg, #11383d, #08262c 66%);
    box-shadow: 0 28px 85px rgba(0, 7, 10, .56);
}
.game-shell__panel-header { padding: 25px 25px 17px; }
.game-shell__panel-eyebrow {
    margin: 0 0 7px;
    color: #75dfca;
    font-size: 10px;
    font-weight: 900;
    letter-spacing: .16em;
    text-transform: uppercase;
}
.game-shell__panel h2 { margin: 0; font-size: 28px; line-height: 1.12; letter-spacing: -.03em; }
.game-shell__panel-lead { margin: 9px 0 0; color: #afd0c8; font-size: 13px; line-height: 1.5; }
.game-shell__panel-body { padding: 5px 25px 25px; }
.game-shell__menu { display: grid; gap: 10px; }

.game-shell__button {
    min-height: 50px;
    padding: 0 18px;
    border: 1px solid rgba(143, 224, 208, .25);
    border-radius: 13px;
    color: #eafbf7;
    background: #173f45;
    font-size: 13px;
    font-weight: 800;
    cursor: pointer;
}
.game-shell__button:hover { background: #1d4a4f; }
.game-shell__button[data-primary='true'] {
    border-color: #64e1c2;
    color: #062b28;
    background: linear-gradient(135deg, #72e8cc, #48cdb1);
    box-shadow: 0 8px 22px rgba(59, 204, 173, .18);
}
.game-shell__button[data-danger='true'] { color: #ffd4c8; background: rgba(104, 45, 39, .43); border-color: rgba(236, 128, 105, .26); }
.game-shell__button[data-quiet='true'] { background: transparent; }
.game-shell__button:disabled { cursor: wait; opacity: .52; }

.game-shell__tutorial-panel { width: min(590px, 100%); }
.game-shell__tutorial-card {
    min-height: 232px;
    display: grid;
    grid-template-columns: 92px 1fr;
    align-items: center;
    gap: 22px;
    padding: 19px;
    border: 1px solid rgba(130, 220, 203, .18);
    border-radius: 19px;
    background: rgba(17, 57, 62, .72);
}
.game-shell__tutorial-icon {
    width: 86px;
    height: 86px;
    display: grid;
    place-items: center;
    border: 1px solid rgba(128, 232, 208, .3);
    border-radius: 28px;
    color: #052e2a;
    background: linear-gradient(145deg, #80ead0, #39baa3);
    font-size: 38px;
    font-weight: 900;
}
.game-shell__tutorial-card h3 { margin: 0 0 9px; font-size: 21px; line-height: 1.18; }
.game-shell__tutorial-card p { margin: 0; color: #bcd8d2; font-size: 13px; line-height: 1.5; }
.game-shell__tutorial-hint {
    display: block;
    margin-top: 13px;
    padding-top: 12px;
    border-top: 1px solid rgba(133, 218, 203, .13);
    color: #89e0cf;
    font-size: 11px;
    font-weight: 750;
    line-height: 1.45;
}
.game-shell__tutorial-footer { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 12px; margin-top: 17px; }
.game-shell__tutorial-dots { display: flex; justify-content: center; gap: 7px; }
.game-shell__tutorial-dot { width: 7px; height: 7px; border-radius: 50%; background: #456c6c; }
.game-shell__tutorial-dot[data-active='true'] { width: 20px; border-radius: 9px; background: #69dfc5; }
.game-shell__tutorial-footer .game-shell__button { min-width: 100px; }
.game-shell__skip { min-height: 44px; display: block; margin: 8px auto 0; padding: 7px 12px; border: 0; color: #8eb2ab; background: transparent; font-size: 11px; cursor: pointer; }

.game-shell__settings-list { display: grid; gap: 19px; }
.game-shell__setting { display: grid; gap: 8px; }
.game-shell__setting-row { display: flex; align-items: center; justify-content: space-between; gap: 18px; }
.game-shell__setting-copy { min-width: 0; }
.game-shell__setting-copy strong { display: block; font-size: 13px; }
.game-shell__setting-copy small { display: block; margin-top: 3px; color: #8fb4ad; font-size: 10px; line-height: 1.35; }
.game-shell__select {
    width: min(200px, 48%);
    min-height: 45px;
    padding: 0 34px 0 12px;
    border: 1px solid rgba(143, 224, 208, .25);
    border-radius: 11px;
    color: #effbf8;
    background: #12373d;
}
.game-shell__range-wrap { display: grid; grid-template-columns: 1fr 42px; align-items: center; gap: 11px; }
.game-shell__range { width: 100%; accent-color: #63dec2; }
.game-shell__range-value { color: #cce6df; font-size: 11px; font-weight: 800; text-align: right; }
.game-shell__switch {
    position: relative;
    width: 52px;
    height: 30px;
    flex: 0 0 auto;
}
.game-shell__switch input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.game-shell__switch-track { position: absolute; inset: 0; border: 1px solid rgba(175, 220, 213, .23); border-radius: 99px; background: #17373d; cursor: pointer; transition: background 140ms ease; }
.game-shell__switch-track::after { content: ''; position: absolute; top: 4px; left: 4px; width: 20px; height: 20px; border-radius: 50%; background: #a8c0bc; transition: transform 140ms ease, background 140ms ease; }
.game-shell__switch input:checked + .game-shell__switch-track { background: #176e63; }
.game-shell__switch input:checked + .game-shell__switch-track::after { background: #82ecd5; transform: translateX(22px); }
.game-shell__settings-footer { display: grid; grid-template-columns: 1fr 1.4fr; gap: 9px; margin-top: 24px; }

.game-shell__loading {
    position: absolute;
    inset: 0;
    display: none;
    align-items: center;
    justify-content: center;
    padding: 25px;
    background: rgba(3, 18, 22, .86);
    backdrop-filter: blur(8px);
    pointer-events: auto;
}
.game-shell[data-loading='true'] .game-shell__loading { display: flex; }
.game-shell__loading-card { width: min(390px, 100%); text-align: center; }
.game-shell__loader {
    position: relative;
    width: 70px;
    height: 70px;
    margin: 0 auto 20px;
    border: 2px solid rgba(102, 224, 196, .17);
    border-top-color: #68e0c5;
    border-radius: 50%;
    animation: game-shell-spin .85s linear infinite;
}
.game-shell__loader::after { content: ''; position: absolute; inset: 13px; border-radius: 50%; background: radial-gradient(circle at 40% 30%, #a6f6e4, #38bca4); opacity: .8; }
.game-shell__loading-card h2 { margin: 0 0 8px; font-size: 21px; }
.game-shell__loading-card p { min-height: 20px; margin: 0 0 17px; color: #a8cbc4; font-size: 12px; line-height: 1.45; }
.game-shell__loading-track { height: 5px; overflow: hidden; border-radius: 99px; background: rgba(181, 226, 217, .13); }
.game-shell__loading-fill { width: var(--shell-loading-progress, 35%); height: 100%; border-radius: inherit; background: linear-gradient(90deg, #2aa98f, #76e7cb); transition: width 180ms ease; }
.game-shell__loading[data-indeterminate='true'] .game-shell__loading-fill { width: 34%; animation: game-shell-loading 1.35s ease-in-out infinite; }
.game-shell__loading-value { display: block; margin-top: 8px; color: #80afa7; font-size: 10px; font-weight: 800; }

.game-shell__toast-region {
    position: absolute;
    top: calc(env(safe-area-inset-top, 0px) + 14px);
    left: 50%;
    width: min(430px, calc(100vw - 32px));
    z-index: 2;
    transform: translateX(-50%);
    pointer-events: none;
}
.game-shell__toast {
    display: grid;
    grid-template-columns: 34px minmax(0, 1fr) auto;
    align-items: center;
    gap: 11px;
    padding: 11px;
    border: 1px solid rgba(130, 220, 203, .28);
    border-radius: 16px;
    background: rgba(8, 35, 40, .95);
    box-shadow: 0 16px 45px rgba(0, 10, 13, .43);
    backdrop-filter: blur(12px);
    pointer-events: none;
    animation: game-shell-toast-in 180ms ease-out both;
}
.game-shell__toast-icon { width: 34px; height: 34px; display: grid; place-items: center; border-radius: 50%; color: #062a27; background: #65dfc2; font-weight: 950; }
.game-shell__toast[data-tone='warning'] .game-shell__toast-icon { color: #4b3100; background: #f4c45e; }
.game-shell__toast[data-tone='error'] .game-shell__toast-icon { color: #4b170e; background: #f28f78; }
.game-shell__toast[data-tone='reward'] { border-color: rgba(255,215,104,.62); background: linear-gradient(145deg,rgba(55,42,14,.97),rgba(15,45,39,.96)); box-shadow:0 16px 48px rgba(255,190,55,.16),0 16px 45px rgba(0,10,13,.43); }
.game-shell__toast[data-tone='reward'] .game-shell__toast-icon { color:#4b3100;background:linear-gradient(145deg,#fff0a8,#ffc94e);box-shadow:0 0 20px rgba(255,202,73,.35); }
.game-shell__toast[data-tone='reward'] .game-shell__toast-copy strong { color:#ffe79b;font-family:Georgia,"Times New Roman",serif;font-size:15px;letter-spacing:.025em; }
.game-shell__toast[data-tone='reward'] .game-shell__toast-copy span { color:#f6e7b8;font-size:11px; }
.game-shell__toast-copy { min-width: 0; }
.game-shell__toast-copy strong { display: block; margin-bottom: 2px; font-size: 12px; }
.game-shell__toast-copy span { display: block; overflow: hidden; color: #a8c9c2; font-size: 10px; line-height: 1.35; text-overflow: ellipsis; }
.game-shell__toast-action { pointer-events: auto; min-height: 38px; padding: 0 11px; border: 1px solid rgba(129, 225, 204, .24); border-radius: 10px; color: #dff8f2; background: #19474a; font-size: 10px; font-weight: 850; cursor: pointer; }

.game-shell__completion-hero { padding: 28px 25px 19px; text-align: center; }
.game-shell__completion-mark { width: 76px; height: 76px; display: grid; place-items: center; margin: 0 auto 17px; border: 2px solid rgba(255, 224, 139, .6); border-radius: 50%; color: #563a00; background: radial-gradient(circle at 38% 28%, #fff0ae, #ffd164 46%, #d9911a); box-shadow: 0 12px 34px rgba(233, 172, 47, .22); font-size: 34px; font-weight: 950; }
.game-shell__completion-hero h2 { margin: 0; font-size: 30px; }
.game-shell__completion-hero p { margin: 10px auto 0; max-width: 390px; color: #b4d2cc; font-size: 13px; line-height: 1.5; }
.game-shell__stats { display: grid; grid-template-columns: repeat(var(--shell-stat-columns, 3), minmax(0, 1fr)); gap: 8px; margin-bottom: 18px; }
.game-shell__stat { min-width: 0; padding: 12px 8px; border: 1px solid rgba(132, 218, 201, .16); border-radius: 13px; background: rgba(19, 59, 63, .63); text-align: center; }
.game-shell__stat strong { display: block; overflow: hidden; color: #f1fffb; font-size: 17px; text-overflow: ellipsis; white-space: nowrap; }
.game-shell__stat small { display: block; margin-top: 4px; color: #8db2aa; font-size: 9px; letter-spacing: .07em; text-transform: uppercase; }
.game-shell__completion-reward { display: flex; align-items: center; justify-content: center; gap: 8px; min-height: 43px; margin-bottom: 17px; border: 1px solid rgba(255, 215, 104, .27); border-radius: 12px; color: #ffecb0; background: rgba(83, 63, 19, .37); font-size: 12px; font-weight: 800; }
.game-shell__completion-actions { display: grid; grid-template-columns: 1.35fr 1fr; gap: 9px; }
.game-shell__completion-app {
    position: relative;
    isolation: isolate;
    grid-column: 1 / -1;
    min-height: 54px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 11px;
    overflow: hidden;
    padding: 0 22px;
    border: 1px solid rgba(255, 224, 166, .72);
    border-radius: 13px;
    color: #fffdf8;
    background: linear-gradient(108deg, #ed3f2b 0%, #ff7028 48%, #f6aa35 100%);
    box-shadow: 0 10px 28px rgba(237, 63, 43, .3), 0 1px 0 rgba(255, 244, 210, .34) inset;
    font-size: 14px;
    font-weight: 900;
    line-height: 1.15;
    text-align: center;
    text-decoration: none;
    cursor: pointer;
    transition: transform 160ms ease, box-shadow 160ms ease, filter 160ms ease;
}
.game-shell__completion-app::before {
    content: '';
    position: absolute;
    inset: -45% auto -45% -28%;
    z-index: -1;
    width: 22%;
    background: linear-gradient(90deg, transparent, rgba(255, 255, 255, .58), transparent);
    transform: translateX(-180%) skewX(-18deg);
    animation: game-shell-app-sheen 3.8s ease-in-out .65s 3;
}
.game-shell__completion-app:hover { filter: saturate(1.08) brightness(1.04); box-shadow: 0 13px 34px rgba(237, 63, 43, .4), 0 1px 0 rgba(255, 244, 210, .4) inset; transform: translateY(-1px); }
.game-shell__completion-app:active { transform: translateY(1px); }
.game-shell__completion-app-icon { position: relative; z-index: 1; width: 29px; height: 27px; flex: 0 0 auto; object-fit: contain; animation: game-shell-app-icon 3.8s ease-in-out .65s 3; }
.game-shell__completion-app-label { position: relative; z-index: 1; }
.game-shell__warning-panel { width:min(470px,100%); border-color:rgba(255,190,78,.48); background:linear-gradient(155deg,rgba(48,31,13,.98),rgba(9,31,34,.98)); box-shadow:0 28px 90px rgba(0,0,0,.62),0 0 0 1px rgba(255,203,105,.08) inset; }
.game-shell__warning-mark { width:64px;height:64px;display:grid;place-items:center;margin:0 auto 16px;border:1px solid rgba(255,205,100,.52);border-radius:21px;color:#3e2900;background:linear-gradient(145deg,#ffe6a0,#f5b93f);box-shadow:0 12px 34px rgba(244,185,63,.18);font-size:30px;font-weight:950; }
.game-shell__warning-copy { padding:26px 25px 19px;text-align:center; }
.game-shell__warning-copy h2 { margin:0;font-size:25px; }
.game-shell__warning-copy p { margin:11px auto 0;max-width:390px;color:#ecdcb9;font-size:13px;line-height:1.52; }
.game-shell__warning-actions { display:grid;grid-template-columns:1.25fr 1fr;gap:9px;padding:0 22px 22px; }
.game-shell__warning-exit { border-color:rgba(242,143,120,.38);color:#ffd9cf;background:rgba(91,36,27,.55); }

@keyframes game-shell-spin { to { transform: rotate(360deg); } }
@keyframes game-shell-loading { 0% { transform: translateX(-110%); } 55% { transform: translateX(185%); } 100% { transform: translateX(295%); } }
@keyframes game-shell-pulse { 50% { opacity: .55; transform: scale(.82); } }
@keyframes game-shell-toast-in { from { opacity: 0; transform: translateY(12px) scale(.98); } }
@keyframes game-shell-app-sheen {
    0%, 52% { opacity: 0; transform: translateX(-180%) skewX(-18deg); }
    61% { opacity: .82; }
    76%, 100% { opacity: 0; transform: translateX(590%) skewX(-18deg); }
}
@keyframes game-shell-app-icon {
    0%, 52%, 82%, 100% { transform: translateX(0); }
    65% { transform: translateX(4px); }
}

@media (max-width: 760px), (pointer: coarse) {
    .game-shell__title-layout { grid-template-columns: 1fr; gap: 27px; }
    .game-shell__title-copy { text-align: center; }
    .game-shell__brand-mark { width: 58px; height: 58px; margin: 0 auto 16px; border-radius: 19px; }
    .game-shell__title-copy h1 { font-size: clamp(42px, 13vw, 67px); }
    .game-shell__title-copy > p:last-child { margin: 14px auto 0; font-size: 14px; }
    .game-shell__title-actions { width: min(440px, 100%); margin: auto; }
    .game-shell__objective { top: calc(env(safe-area-inset-top, 0px) + 72px); width: calc(100vw - 32px); min-width: 0; }
    .game-shell__objective-button { grid-template-columns: 25px minmax(0, 1fr) auto 14px; min-height: 52px; padding: 7px 9px; gap: 8px; }
    .game-shell__objective-icon { width: 25px; height: 25px; font-size: 13px; }
    .game-shell__objective-detail { padding: 0 10px 9px 42px; }
    .game-shell__objective-narration { padding: 0 10px 10px 42px; }
    .game-shell__autopilot { left:auto;right:calc(env(safe-area-inset-right, 0px) + 18px);bottom:calc(env(safe-area-inset-bottom, 0px) + 35px);width:125px;min-height:48px;padding:2px;transform:none; }
    .game-shell__autopilot-status { display:flex; width:100%; justify-content:center; font-size:10px; white-space:normal; }
    .game-shell__autopilot { width:156px; flex-direction:column; gap:4px; padding:6px; border-radius:22px; }
    .game-shell__autopilot-button { width:100%;min-width:84px;min-height:40px; }
    .game-shell__pause-trigger { top: calc(env(safe-area-inset-top, 0px) + 10px); right: auto; left: 50%; width: 52px; height: 52px; padding: 0; transform: translateX(-50%); }
    .game-shell__pause-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
    .game-shell__screen { padding: calc(env(safe-area-inset-top, 0px) + 14px) calc(env(safe-area-inset-right, 0px) + 14px) calc(env(safe-area-inset-bottom, 0px) + 14px) calc(env(safe-area-inset-left, 0px) + 14px); }
    .game-shell__panel { max-height: calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 28px); border-radius: 20px; }
    .game-shell__panel-header { padding: 21px 20px 15px; }
    .game-shell__panel-body { padding: 4px 20px 20px; }
    .game-shell__tutorial-card { min-height: 250px; grid-template-columns: 1fr; align-content: center; justify-items: center; gap: 16px; padding: 18px; text-align: center; }
    .game-shell__tutorial-icon { width: 72px; height: 72px; border-radius: 24px; font-size: 32px; }
    .game-shell__tutorial-footer { grid-template-columns: 1fr 1fr; }
    .game-shell__tutorial-dots { grid-column: 1 / -1; grid-row: 1; }
    .game-shell__tutorial-footer .game-shell__button { min-width: 0; }
    .game-shell__setting-row { gap: 10px; }
    .game-shell__select { width: 100%; }
    .game-shell__toast-region { top: calc(env(safe-area-inset-top, 0px) + 72px); }
    /* Reward, pause, and map switcher stay in separate Android top-bar slots. */
    body[data-game-shell-mounted='true'] .reward-ui__hud {
        width: 124px;
        min-width: 124px;
        grid-template-columns: 30px minmax(0, 1fr);
        gap: 6px;
        padding: 6px 9px;
    }
    body[data-game-shell-mounted='true'] .reward-ui__hud-copy {
        display: grid;
    }
    body[data-game-shell-mounted='true'] .reward-ui__coin-wrap,
    body[data-game-shell-mounted='true'] .reward-ui__coin { width:30px; height:30px; }
    body[data-game-shell-mounted='true'] .reward-ui__balance { font-size:10px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    body[data-game-shell-mounted='true'] .reward-ui__hud-meta { display:none; }
    .game-shell__objective-title { white-space:normal; }
}

@media (max-width: 390px) {
    .game-shell__objective-eyebrow, .game-shell__objective-step { display: block; font-size:8px; }
    .game-shell__objective { width: calc(100vw - 28px); }
    .game-shell__objective-title { font-size: 12px; }
    .game-shell__settings-footer, .game-shell__completion-actions, .game-shell__warning-actions { grid-template-columns: 1fr; }
    .game-shell__stats { grid-template-columns: 1fr 1fr; }
}

@media (max-width:350px) {
    body[data-game-shell-mounted='true'] .reward-ui__hud { width:112px;min-width:112px;gap:4px;padding:6px; }
}

@media (max-height: 520px) and (orientation: landscape) {
    .game-shell__screen { align-items: flex-start; padding-top: calc(env(safe-area-inset-top, 0px) + 10px); padding-bottom: calc(env(safe-area-inset-bottom, 0px) + 10px); }
    .game-shell__title-layout { grid-template-columns: 1fr minmax(280px, .7fr); gap: 28px; }
    .game-shell__brand-mark { width: 50px; height: 50px; margin: 0 0 12px; }
    .game-shell__brand-mark svg { width: 27px; height: 35px; }
    .game-shell__title-copy { text-align: left; }
    .game-shell__title-copy h1 { font-size: clamp(39px, 8vw, 62px); }
    .game-shell__title-copy > p:last-child { margin: 10px 0 0; font-size: 12px; }
    .game-shell__title-actions { padding: 13px; }
    .game-shell__button { min-height: 46px; }
    .game-shell__panel { width: min(720px, 100%); }
    .game-shell__panel-header { padding: 17px 21px 11px; }
    .game-shell__panel-body { padding: 3px 21px 17px; }
    .game-shell__panel h2 { font-size: 23px; }
    .game-shell__tutorial-card { min-height: 150px; grid-template-columns: 72px 1fr; justify-items: stretch; text-align: left; }
    .game-shell__tutorial-icon { width: 68px; height: 68px; }
    .game-shell__tutorial-footer { grid-template-columns: auto 1fr auto; }
    .game-shell__tutorial-dots { grid-column: auto; grid-row: auto; }
    .game-shell__settings-list { grid-template-columns: 1fr 1fr; gap: 13px 25px; }
    .game-shell__completion-hero { padding: 17px 21px 12px; }
    .game-shell__completion-mark { width: 52px; height: 52px; margin-bottom: 9px; font-size: 25px; }
    .game-shell__objective { top: calc(env(safe-area-inset-top, 0px) + 10px); width: min(360px, calc(100vw - 260px)); }
    .game-shell__pause-trigger { right:auto;left:calc(env(safe-area-inset-left, 0px) + 150px);transform:none;width:48px;height:48px; }
    .game-shell__toast-region { top: calc(env(safe-area-inset-top, 0px) + 10px); width: min(420px, calc(100vw - 250px)); }
    .game-shell__autopilot { left:auto;right:calc(env(safe-area-inset-right, 0px) + 104px);bottom:calc(env(safe-area-inset-bottom, 0px) + 10px);width:132px;transform:none; }
}

@media (max-height:520px) and (orientation:landscape) and (max-width:740px) {
    .game-shell__objective { top:72px; width:calc(100vw - 32px); }
    .game-shell__pause-trigger { left:50%;transform:translateX(-50%); }
}

@media (pointer: coarse) {
    .game-shell__button { min-height: 52px; }
    .game-shell__skip { min-height: 48px; }
    .game-shell__select { min-height: 48px; }
    .game-shell__range { min-height: 44px; }
    .game-shell__switch { height: 48px; }
    .game-shell__switch-track { top: 9px; bottom: 9px; }
    .game-shell__toast-action { min-height: 44px; }
    .game-shell__autopilot-button { min-height: 44px; }
}

@media (prefers-reduced-motion: reduce) {
    .game-shell *, .game-shell *::before, .game-shell *::after { scroll-behavior: auto !important; animation-duration: .001ms !important; animation-iteration-count: 1 !important; transition-duration: .001ms !important; }
    .game-shell__completion-app::before, .game-shell__completion-app-icon { animation: none !important; }
}
.game-shell[data-reduced-motion='true'] *, .game-shell[data-reduced-motion='true'] *::before, .game-shell[data-reduced-motion='true'] *::after { animation-duration: .001ms !important; animation-iteration-count: 1 !important; transition-duration: .001ms !important; }
.game-shell[data-reduced-motion='true'] .game-shell__completion-app::before, .game-shell[data-reduced-motion='true'] .game-shell__completion-app-icon { animation: none !important; }
`;

function injectGameShellStyles() {
    if (document.getElementById(GAME_SHELL_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = GAME_SHELL_STYLE_ID;
    style.textContent = GAME_SHELL_STYLES;
    document.head.append(style);
}

function clamp01(value) {
    return Math.max(0, Math.min(1, Number(value) || 0));
}

function normalizeSettings(settings = {}) {
    const quality = QUALITY_OPTIONS.some(([value]) => value === settings.graphicsQuality)
        ? settings.graphicsQuality
        : DEFAULT_GAME_SETTINGS.graphicsQuality;
    const requestedVolume = Number(settings.masterVolume);
    return {
        graphicsQuality: quality,
        masterVolume: Number.isFinite(requestedVolume)
            ? Math.round(Math.max(0, Math.min(100, requestedVolume)))
            : DEFAULT_GAME_SETTINGS.masterVolume,
        reducedMotion: Boolean(settings.reducedMotion),
        showGuidance: settings.showGuidance !== false,
        haptics: settings.haptics !== false,
    };
}

function readStoredState(storage, storageKey) {
    try {
        const value = JSON.parse(storage?.getItem(storageKey) ?? 'null');
        if (!value || value.schemaVersion !== 1) return null;
        return value;
    } catch {
        return null;
    }
}

function createOption(value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
}

function callSafely(callback, ...args) {
    try {
        return callback?.(...args);
    } catch (error) {
        console.error('[GameShell] callback failed', error);
        return undefined;
    }
}

/**
 * Player-facing UI shell. It owns DOM presentation only; callers retain
 * authority over gameplay, audio, renderer quality, persistence, and routing.
 */
export class GameShell {
    constructor({
        title = 'Dairy Journey',
        kicker = 'Farm to home',
        subtitle = 'Follow the journey of milk through collection, processing, cold storage, and delivery.',
        storage = globalThis.localStorage,
        storageKey = GAME_SHELL_STORAGE_KEY,
        initialSettings = {},
        tutorialSteps = DEFAULT_TUTORIAL_STEPS,
        canContinue = false,
        autoShowTitle = true,
        autoPauseWhenHidden = true,
        bootSplashId = 'game-boot-splash',
        callbacks = {},
    } = {}) {
        injectGameShellStyles();
        this.storage = storage;
        this.storageKey = storageKey;
        this.callbacks = callbacks;
        this.autoPauseWhenHidden = autoPauseWhenHidden;
        this.tutorialSteps = Array.isArray(tutorialSteps) && tutorialSteps.length
            ? [...tutorialSteps]
            : [...DEFAULT_TUTORIAL_STEPS];
        this.tutorialIndex = 0;
        this.pendingStartMode = null;
        this.tutorialReturnScreen = 'title';
        this.started = false;
        this.paused = false;
        this.loading = false;
        this.screen = null;
        this.externalOverlayActive = false;
        this.settingsReturnScreen = 'pause';
        this.canContinue = Boolean(canContinue);
        this.startEnabled = true;
        this.toastTimer = null;
        this.toastKey = null;
        this.lastFocusedElement = null;
        this.completionCallbacks = null;
        this.confirmationResolve = null;
        this.objectiveDirection = null;
        this.autopilot = { available: false, active: false, arrived: false, distance: null };
        this.inertSiblings = new Map();

        const stored = readStoredState(storage, storageKey);
        this.tutorialSeen = Boolean(stored?.tutorialSeen);
        this.controlsHintSeen = Boolean(stored?.controlsHintSeen);
        this.settings = normalizeSettings({
            ...DEFAULT_GAME_SETTINGS,
            ...initialSettings,
            ...stored?.settings,
        });

        this.element = document.createElement('div');
        this.element.className = 'game-shell';
        this.element.dataset.loading = 'false';
        this.element.dataset.reducedMotion = String(this.settings.reducedMotion);
        this.element.innerHTML = `
            <aside class="game-shell__objective" data-shell-objective hidden data-expanded="false" aria-live="polite">
                <button class="game-shell__objective-button" data-shell-objective-toggle type="button" aria-expanded="false">
                    <span class="game-shell__objective-icon" data-shell-objective-direction data-guided="false" aria-hidden="true">◉</span>
                    <span class="game-shell__objective-copy">
                        <span class="game-shell__objective-eyebrow" data-shell-objective-eyebrow>Current objective</span>
                        <strong class="game-shell__objective-title" data-shell-objective-title></strong>
                    </span>
                    <span class="game-shell__objective-step" data-shell-objective-step></span>
                    <span class="game-shell__objective-expand" data-shell-objective-expand aria-hidden="true">▼</span>
                </button>
                <p class="game-shell__objective-detail" data-shell-objective-detail hidden></p>
                <div class="game-shell__objective-narration" data-shell-objective-narration hidden>
                    <p class="game-shell__objective-transcript" data-shell-objective-transcript></p>
                    <button class="game-shell__objective-voice" data-shell-objective-voice type="button"></button>
                </div>
                <div class="game-shell__observe" data-shell-observe hidden>
                    <span class="game-shell__observe-label" data-shell-observe-label>Stand in the marked area</span>
                    <span class="game-shell__observe-value" data-shell-observe-value>0%</span>
                </div>
                <div class="game-shell__objective-progress" data-shell-objective-progress hidden><div class="game-shell__objective-progress-fill"></div></div>
            </aside>

            <div class="game-shell__autopilot" data-shell-autopilot data-active="false" hidden>
                <span class="game-shell__autopilot-status"><span class="game-shell__autopilot-icon" aria-hidden="true">↗</span><span data-shell-autopilot-status>Target available</span></span>
                <button class="game-shell__autopilot-button" data-shell-autopilot-toggle type="button" aria-pressed="false">Autopilot</button>
            </div>

            <button class="game-shell__pause-trigger" data-shell-pause-trigger type="button" aria-label="Pause game" hidden>
                <span class="game-shell__pause-glyph" aria-hidden="true"></span><span class="game-shell__pause-label">Pause</span>
            </button>

            <section class="game-shell__screen game-shell__title-screen" data-shell-screen="title" role="dialog" aria-modal="true" aria-labelledby="game-shell-title">
                <div class="game-shell__title-layout">
                    <div class="game-shell__title-copy">
                        <div class="game-shell__brand-mark" aria-hidden="true"><svg viewBox="0 0 32 42"><path d="M16 1C13 8 3.5 17.2 3.5 27.2A12.5 12.5 0 0 0 16 39.7a12.5 12.5 0 0 0 12.5-12.5C28.5 17.2 19 8 16 1Zm-6 27.3c.7 3.8 3 6 6.7 6.7-5.2 1-9.4-3.2-8.4-8.4.3.6.9 1.2 1.7 1.7Z"/></svg></div>
                        <p class="game-shell__kicker"></p>
                        <h1 id="game-shell-title"></h1>
                        <p data-shell-subtitle></p>
                    </div>
                    <div class="game-shell__title-actions">
                        <button class="game-shell__button" data-primary="true" data-shell-title-primary type="button">Begin journey</button>
                        <button class="game-shell__button" data-shell-title-new type="button" hidden>Start a new journey</button>
                        <button class="game-shell__button" data-shell-title-tutorial type="button">How to play</button>
                        <button class="game-shell__button" data-shell-title-settings type="button">Settings</button>
                        <p class="game-shell__title-actions-note">Progress is saved at safe checkpoints on this device.</p>
                    </div>
                </div>
            </section>

            <section class="game-shell__screen" data-shell-screen="tutorial" role="dialog" aria-modal="true" aria-labelledby="game-shell-tutorial-title">
                <button class="game-shell__scrim" type="button" tabindex="-1" aria-label="Close tutorial" data-shell-tutorial-scrim></button>
                <div class="game-shell__panel game-shell__tutorial-panel">
                    <header class="game-shell__panel-header">
                        <p class="game-shell__panel-eyebrow">Quick guide</p>
                        <h2 id="game-shell-tutorial-title">Before you begin</h2>
                    </header>
                    <div class="game-shell__panel-body">
                        <article class="game-shell__tutorial-card">
                            <div class="game-shell__tutorial-icon" data-shell-tutorial-icon aria-hidden="true"></div>
                            <div><h3 data-shell-tutorial-heading></h3><p data-shell-tutorial-body></p><span class="game-shell__tutorial-hint" data-shell-tutorial-hint></span></div>
                        </article>
                        <div class="game-shell__tutorial-footer">
                            <button class="game-shell__button" data-quiet="true" data-shell-tutorial-back type="button">Back</button>
                            <div class="game-shell__tutorial-dots" data-shell-tutorial-dots aria-hidden="true"></div>
                            <button class="game-shell__button" data-primary="true" data-shell-tutorial-next type="button">Next</button>
                        </div>
                        <button class="game-shell__skip" data-shell-tutorial-skip type="button">Skip guide</button>
                    </div>
                </div>
            </section>

            <section class="game-shell__screen" data-shell-screen="pause" role="dialog" aria-modal="true" aria-labelledby="game-shell-pause-title">
                <button class="game-shell__scrim" data-shell-resume type="button" tabindex="-1" aria-label="Resume game"></button>
                <div class="game-shell__panel">
                    <header class="game-shell__panel-header"><p class="game-shell__panel-eyebrow">Journey paused</p><h2 id="game-shell-pause-title">Take a breather</h2><p class="game-shell__panel-lead">Your progress is safe. Resume whenever you are ready.</p></header>
                    <div class="game-shell__panel-body game-shell__menu">
                        <button class="game-shell__button" data-primary="true" data-shell-resume type="button">Resume journey</button>
                        <button class="game-shell__button" data-shell-pause-tutorial type="button">How to play</button>
                        <button class="game-shell__button" data-shell-pause-settings type="button">Settings</button>
                        <button class="game-shell__button" data-shell-restart type="button">Restart today’s journey</button>
                        <button class="game-shell__button" data-quiet="true" data-shell-return-title type="button">Return to title</button>
                    </div>
                </div>
            </section>

            <section class="game-shell__screen" data-shell-screen="settings" role="dialog" aria-modal="true" aria-labelledby="game-shell-settings-title">
                <button class="game-shell__scrim" data-shell-settings-back type="button" tabindex="-1" aria-label="Close settings"></button>
                <div class="game-shell__panel">
                    <header class="game-shell__panel-header"><p class="game-shell__panel-eyebrow">Player settings</p><h2 id="game-shell-settings-title">Settings</h2><p class="game-shell__panel-lead">Changes are saved on this device.</p></header>
                    <div class="game-shell__panel-body">
                        <div class="game-shell__settings-list">
                            <label class="game-shell__setting">
                                <span class="game-shell__setting-copy"><strong>Graphics quality</strong><small>Auto is recommended for Android devices.</small></span>
                                <select class="game-shell__select" data-shell-setting="graphicsQuality" aria-label="Graphics quality"></select>
                            </label>
                            <label class="game-shell__setting">
                                <span class="game-shell__setting-row"><span class="game-shell__setting-copy"><strong>Master volume</strong><small>Controls game sounds and ambience.</small></span></span>
                                <span class="game-shell__range-wrap"><input class="game-shell__range" data-shell-setting="masterVolume" type="range" min="0" max="100" step="5"><output class="game-shell__range-value" data-shell-volume-value></output></span>
                            </label>
                            <div class="game-shell__setting-row">
                                <span class="game-shell__setting-copy"><strong>Guidance markers</strong><small>Show marked observation areas in the 3D world.</small></span>
                                <label class="game-shell__switch"><input data-shell-setting="showGuidance" type="checkbox"><span class="game-shell__switch-track"></span></label>
                            </div>
                            <div class="game-shell__setting-row">
                                <span class="game-shell__setting-copy"><strong>Reduce motion</strong><small>Limits UI movement and pulsing effects.</small></span>
                                <label class="game-shell__switch"><input data-shell-setting="reducedMotion" type="checkbox"><span class="game-shell__switch-track"></span></label>
                            </div>
                            <div class="game-shell__setting-row" data-shell-haptics-row>
                                <span class="game-shell__setting-copy"><strong>Touch feedback</strong><small>Use a short vibration for supported actions.</small></span>
                                <label class="game-shell__switch"><input data-shell-setting="haptics" type="checkbox"><span class="game-shell__switch-track"></span></label>
                            </div>
                        </div>
                        <div class="game-shell__settings-footer">
                            <button class="game-shell__button" data-quiet="true" data-shell-settings-reset type="button">Reset defaults</button>
                            <button class="game-shell__button" data-primary="true" data-shell-settings-back type="button">Done</button>
                        </div>
                    </div>
                </div>
            </section>

            <section class="game-shell__screen" data-shell-screen="completion" role="dialog" aria-modal="true" aria-labelledby="game-shell-completion-title">
                <div class="game-shell__scrim"></div>
                <div class="game-shell__panel">
                    <div class="game-shell__completion-hero"><div class="game-shell__completion-mark" aria-hidden="true">✓</div><p class="game-shell__panel-eyebrow">Journey complete</p><h2 id="game-shell-completion-title" data-shell-completion-title>From farm to home</h2><p data-shell-completion-message></p></div>
                    <div class="game-shell__panel-body">
                        <div class="game-shell__stats" data-shell-completion-stats hidden></div>
                        <div class="game-shell__completion-reward" data-shell-completion-reward hidden></div>
                        <div class="game-shell__completion-actions">
                            <button class="game-shell__button" data-shell-completion-primary type="button">Keep exploring</button>
                            <button class="game-shell__button" data-primary="true" data-shell-completion-secondary type="button">Return to title</button>
                            <a class="game-shell__completion-app" data-shell-country-delight-app href="${resolveCountryDelightStoreUrl()}" target="_blank" rel="noopener noreferrer" aria-label="Download Country Delight App for your device">
                                <img class="game-shell__completion-app-icon" src="/public/assets/ui/country-delight-download.png" alt="">
                                <span class="game-shell__completion-app-label">Download Country Delight App</span>
                            </a>
                        </div>
                    </div>
                </div>
            </section>

            <section class="game-shell__screen" data-shell-screen="confirm" role="alertdialog" aria-modal="true" aria-labelledby="game-shell-confirm-title" aria-describedby="game-shell-confirm-message">
                <div class="game-shell__scrim"></div>
                <div class="game-shell__panel game-shell__warning-panel">
                    <div class="game-shell__warning-copy">
                        <div class="game-shell__warning-mark" aria-hidden="true">!</div>
                        <p class="game-shell__panel-eyebrow">Reward checkpoint</p>
                        <h2 id="game-shell-confirm-title" data-shell-confirm-title>Leave before completion?</h2>
                        <p id="game-shell-confirm-message" data-shell-confirm-message></p>
                    </div>
                    <div class="game-shell__warning-actions">
                        <button class="game-shell__button" data-primary="true" data-shell-confirm-cancel type="button">Keep watching</button>
                        <button class="game-shell__button game-shell__warning-exit" data-shell-confirm-accept type="button">Exit anyway</button>
                    </div>
                </div>
            </section>

            <div class="game-shell__toast-region" aria-live="polite" aria-atomic="true"><div class="game-shell__toast" data-shell-toast hidden><span class="game-shell__toast-icon" data-shell-toast-icon aria-hidden="true">✓</span><span class="game-shell__toast-copy"><strong data-shell-toast-title></strong><span data-shell-toast-message></span></span><button class="game-shell__toast-action" data-shell-toast-action type="button" hidden></button></div></div>

            <section class="game-shell__loading" data-shell-loading role="status" aria-live="polite" aria-atomic="true" data-indeterminate="true">
                <div class="game-shell__loading-card"><div class="game-shell__loader" aria-hidden="true"></div><h2 data-shell-loading-title>Loading the dairy</h2><p data-shell-loading-message>Please wait while the next area is prepared.</p><div class="game-shell__loading-track"><div class="game-shell__loading-fill"></div></div><span class="game-shell__loading-value" data-shell-loading-value>Loading…</span></div>
            </section>`;

        document.body.append(this.element);
        document.body.dataset.gameShellMounted = 'true';
        // The static boot splash (index.html) is left in place here — it now
        // stays up, covering this shell and the canvas beneath it, until the
        // caller explicitly calls dismissBootSplash() once the world behind
        // it is actually ready to look at. See dismissBootSplash() below.
        this.bootSplashId = bootSplashId;
        this.bootSplashDismissed = !bootSplashId;
        this.refs = this.#collectRefs();
        // Keep the process card below the objective even when its text wraps or expands.
        this.updateWorkflowTop = () => {
            const bottom = this.refs.objective.getBoundingClientRect().bottom;
            document.documentElement.style.setProperty('--mobile-workflow-top', `${Math.max(72, bottom + 8)}px`);
        };
        if (globalThis.ResizeObserver) {
            this.objectiveObserver = new ResizeObserver(this.updateWorkflowTop);
            this.objectiveObserver.observe(this.refs.objective);
        }
        window.addEventListener('resize', this.updateWorkflowTop);
        this.refs.title.textContent = title;
        this.refs.kicker.textContent = kicker;
        this.refs.subtitle.textContent = subtitle;
        for (const [value, label] of QUALITY_OPTIONS) this.refs.quality.append(createOption(value, label));
        if (!globalThis.navigator || !('vibrate' in globalThis.navigator)) this.refs.hapticsRow.hidden = true;
        this.#bindEvents();
        this.setCanContinue(this.canContinue);
        this.#syncSettingsControls();
        this.#renderTutorial();
        if (autoShowTitle) this.showTitle({ canContinue });
        else this.#syncVisibility();
    }

    #collectRefs() {
        const one = (selector) => this.element.querySelector(selector);
        return {
            title: one('#game-shell-title'),
            kicker: one('.game-shell__kicker'),
            subtitle: one('[data-shell-subtitle]'),
            titlePrimary: one('[data-shell-title-primary]'),
            titleNew: one('[data-shell-title-new]'),
            pauseTrigger: one('[data-shell-pause-trigger]'),
            objective: one('[data-shell-objective]'),
            objectiveToggle: one('[data-shell-objective-toggle]'),
            objectiveDirection: one('[data-shell-objective-direction]'),
            objectiveEyebrow: one('[data-shell-objective-eyebrow]'),
            objectiveTitle: one('[data-shell-objective-title]'),
            objectiveDetail: one('[data-shell-objective-detail]'),
            objectiveStep: one('[data-shell-objective-step]'),
            objectiveNarration: one('[data-shell-objective-narration]'),
            objectiveTranscript: one('[data-shell-objective-transcript]'),
            objectiveVoice: one('[data-shell-objective-voice]'),
            objectiveExpand: one('[data-shell-objective-expand]'),
            objectiveProgress: one('[data-shell-objective-progress]'),
            observe: one('[data-shell-observe]'),
            observeLabel: one('[data-shell-observe-label]'),
            observeValue: one('[data-shell-observe-value]'),
            autopilot: one('[data-shell-autopilot]'),
            autopilotStatus: one('[data-shell-autopilot-status]'),
            autopilotToggle: one('[data-shell-autopilot-toggle]'),
            tutorialIcon: one('[data-shell-tutorial-icon]'),
            tutorialHeading: one('[data-shell-tutorial-heading]'),
            tutorialBody: one('[data-shell-tutorial-body]'),
            tutorialHint: one('[data-shell-tutorial-hint]'),
            tutorialDots: one('[data-shell-tutorial-dots]'),
            tutorialBack: one('[data-shell-tutorial-back]'),
            tutorialNext: one('[data-shell-tutorial-next]'),
            tutorialSkip: one('[data-shell-tutorial-skip]'),
            quality: one('[data-shell-setting="graphicsQuality"]'),
            volume: one('[data-shell-setting="masterVolume"]'),
            volumeValue: one('[data-shell-volume-value]'),
            guidance: one('[data-shell-setting="showGuidance"]'),
            reducedMotion: one('[data-shell-setting="reducedMotion"]'),
            haptics: one('[data-shell-setting="haptics"]'),
            hapticsRow: one('[data-shell-haptics-row]'),
            completionTitle: one('[data-shell-completion-title]'),
            completionMessage: one('[data-shell-completion-message]'),
            completionStats: one('[data-shell-completion-stats]'),
            completionReward: one('[data-shell-completion-reward]'),
            completionPrimary: one('[data-shell-completion-primary]'),
            completionSecondary: one('[data-shell-completion-secondary]'),
            confirmTitle: one('[data-shell-confirm-title]'),
            confirmMessage: one('[data-shell-confirm-message]'),
            confirmAccept: one('[data-shell-confirm-accept]'),
            confirmCancel: one('[data-shell-confirm-cancel]'),
            toast: one('[data-shell-toast]'),
            toastIcon: one('[data-shell-toast-icon]'),
            toastTitle: one('[data-shell-toast-title]'),
            toastMessage: one('[data-shell-toast-message]'),
            toastAction: one('[data-shell-toast-action]'),
            loading: one('[data-shell-loading]'),
            loadingTitle: one('[data-shell-loading-title]'),
            loadingMessage: one('[data-shell-loading-message]'),
            loadingValue: one('[data-shell-loading-value]'),
        };
    }

    #bindEvents() {
        const on = (selector, event, handler) => {
            for (const element of this.element.querySelectorAll(selector)) element.addEventListener(event, handler);
        };
        on('[data-shell-title-primary]', 'click', () => this.#requestStart(this.canContinue ? 'continue' : 'new'));
        on('[data-shell-title-new]', 'click', () => this.#requestStart('new'));
        on('[data-shell-title-tutorial]', 'click', () => this.showTutorial({ force: true, returnScreen: 'title' }));
        on('[data-shell-title-settings]', 'click', () => this.openSettings('title'));
        on('[data-shell-pause-trigger]', 'click', () => this.pause());
        on('[data-shell-resume]', 'click', () => this.resume());
        on('[data-shell-pause-tutorial]', 'click', () => this.showTutorial({ force: true, returnScreen: 'pause' }));
        on('[data-shell-pause-settings]', 'click', () => this.openSettings('pause'));
        on('[data-shell-restart]', 'click', () => {
            if (callSafely(this.callbacks.onRestartRequest) === false) return;
            this.resume();
        });
        on('[data-shell-return-title]', 'click', () => {
            callSafely(this.callbacks.onReturnToTitle);
            this.showTitle({ canContinue: true });
        });
        on('[data-shell-objective-toggle]', 'click', () => {
            if (this.refs.objective.dataset.expandable !== 'true') return;
            const expanded = this.refs.objective.dataset.expanded !== 'true';
            this.refs.objective.dataset.expanded = String(expanded);
            this.refs.objectiveToggle.setAttribute('aria-expanded', String(expanded));
        });
        on('[data-shell-objective-voice]', 'click', () => callSafely(this.objectiveNarration?.onToggle));
        on('[data-shell-autopilot-toggle]', 'click', () => {
            callSafely(this.callbacks.onAutopilotToggle, { ...this.autopilot });
        });
        on('[data-shell-tutorial-back]', 'click', () => {
            if (this.tutorialIndex > 0) {
                this.tutorialIndex -= 1;
                this.#renderTutorial();
            } else if (this.pendingStartMode) {
                this.pendingStartMode = null;
                this.#setScreen('title');
            } else {
                this.#setScreen(this.tutorialReturnScreen);
            }
        });
        on('[data-shell-tutorial-next]', 'click', () => {
            if (this.tutorialIndex < this.tutorialSteps.length - 1) {
                this.tutorialIndex += 1;
                this.#renderTutorial();
            } else {
                this.#completeTutorial();
            }
        });
        on('[data-shell-tutorial-skip]', 'click', () => this.#completeTutorial());
        on('[data-shell-tutorial-scrim]', 'click', () => {
            if (!this.pendingStartMode) this.#setScreen(this.tutorialReturnScreen);
        });
        on('[data-shell-settings-back]', 'click', () => this.closeSettings());
        on('[data-shell-settings-reset]', 'click', () => this.setSettings(DEFAULT_GAME_SETTINGS));
        on('[data-shell-setting]', 'change', (event) => this.#readSetting(event.currentTarget));
        on('[data-shell-setting="masterVolume"]', 'input', (event) => this.#readSetting(event.currentTarget));
        on('[data-shell-completion-primary]', 'click', () => this.#closeCompletion('primary'));
        on('[data-shell-completion-secondary]', 'click', () => this.#closeCompletion('secondary'));
        on('[data-shell-confirm-accept]', 'click', () => this.#closeConfirmation(true));
        on('[data-shell-confirm-cancel]', 'click', () => this.#closeConfirmation(false));

        this.handleKeydown = (event) => {
            if (event.key === 'Tab' && this.screen) {
                this.#trapFocus(event);
                return;
            }
            if (event.key !== 'Escape' || event.repeat || this.loading) return;
            if (this.screen === 'confirm') this.#closeConfirmation(false);
            else if (this.screen === 'settings') this.closeSettings();
            else if (this.screen === 'tutorial') {
                if (this.pendingStartMode) this.#completeTutorial();
                else this.#setScreen(this.tutorialReturnScreen);
            }
            else if (this.screen === 'pause') this.resume();
            else if (!this.screen && this.started) this.pause();
        };
        this.handleVisibilityChange = () => {
            if (document.hidden && this.autoPauseWhenHidden && this.started && !this.screen && !this.loading) this.pause('visibility');
        };
        window.addEventListener('keydown', this.handleKeydown, true);
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }

    #requestStart(mode) {
        if (!this.startEnabled) return;
        if (!this.tutorialSeen) {
            this.pendingStartMode = mode;
            this.showTutorial({ force: true });
            return;
        }
        this.#finishStart(mode);
    }

    spawnDirectly() {
        if (this.started || !this.startEnabled) return;
        const firstVisit = !this.canContinue && !this.controlsHintSeen && !this.tutorialSeen;
        this.#finishStart(this.canContinue ? 'continue' : 'new');
        if (firstVisit) {
            const touch = globalThis.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
            this.showToast({
                title: 'Explore the dairy',
                message: touch ? 'Move with the joystick. Drag on the right to look around. Follow the objective arrow.'
                    : 'WASD to move · Drag to look · Shift to run · Esc to pause. Follow the objective arrow.',
                icon: '↗', duration: 12000, actionLabel: 'How to play',
                onAction: () => this.showTutorial({ force: true, returnScreen: null }),
            });
            this.controlsHintSeen = true;
            this.#persist();
        }
    }

    #finishStart(mode) {
        this.pendingStartMode = null;
        this.started = true;
        const wasPaused = this.paused;
        this.paused = false;
        this.#setScreen(null);
        if (wasPaused) callSafely(this.callbacks.onPauseChange, false, { source: 'start' });
        callSafely(this.callbacks.onStart, { mode, settings: this.getSettings() });
    }

    #completeTutorial() {
        this.tutorialSeen = true;
        this.#persist();
        callSafely(this.callbacks.onTutorialComplete);
        if (this.pendingStartMode) this.#finishStart(this.pendingStartMode);
        else this.#setScreen(this.tutorialReturnScreen);
    }

    #renderTutorial() {
        const step = this.tutorialSteps[this.tutorialIndex] ?? this.tutorialSteps[0];
        const touch = globalThis.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
        this.refs.tutorialIcon.textContent = step.icon ?? '◉';
        this.refs.tutorialHeading.textContent = step.title ?? '';
        this.refs.tutorialBody.textContent = step.body ?? '';
        this.refs.tutorialHint.textContent = touch ? (step.touchHint ?? step.desktopHint ?? '') : (step.desktopHint ?? step.touchHint ?? '');
        this.refs.tutorialBack.textContent = this.tutorialIndex === 0 && !this.pendingStartMode ? 'Close' : 'Back';
        this.refs.tutorialNext.textContent = this.tutorialIndex === this.tutorialSteps.length - 1
            ? (this.pendingStartMode ? 'Start journey' : 'Done')
            : 'Next';
        this.refs.tutorialSkip.textContent = this.pendingStartMode ? 'Skip guide' : 'Close guide';
        this.refs.tutorialDots.replaceChildren();
        this.tutorialSteps.forEach((_, index) => {
            const dot = document.createElement('span');
            dot.className = 'game-shell__tutorial-dot';
            dot.dataset.active = String(index === this.tutorialIndex);
            this.refs.tutorialDots.append(dot);
        });
    }

    #readSetting(input) {
        const key = input.dataset.shellSetting;
        if (!key) return;
        const value = input.type === 'checkbox'
            ? input.checked
            : input.type === 'range'
                ? Number(input.value)
                : input.value;
        this.setSettings({ [key]: value });
    }

    #syncSettingsControls() {
        this.refs.quality.value = this.settings.graphicsQuality;
        this.refs.volume.value = String(this.settings.masterVolume);
        this.refs.volumeValue.value = `${this.settings.masterVolume}%`;
        this.refs.volumeValue.textContent = `${this.settings.masterVolume}%`;
        this.refs.guidance.checked = this.settings.showGuidance;
        this.refs.reducedMotion.checked = this.settings.reducedMotion;
        this.refs.haptics.checked = this.settings.haptics;
        this.element.dataset.reducedMotion = String(this.settings.reducedMotion);
    }

    #persist() {
        try {
            this.storage?.setItem(this.storageKey, JSON.stringify({
                schemaVersion: 1,
                tutorialSeen: this.tutorialSeen,
                controlsHintSeen: this.controlsHintSeen,
                settings: this.settings,
            }));
        } catch {
            // The shell stays usable when storage is unavailable or full.
        }
    }

    #setScreen(screen) {
        const previous = this.screen;
        if (previous === screen) return;
        if (!previous && screen) this.lastFocusedElement = document.activeElement;
        this.screen = screen;
        this.#syncVisibility();
        if (screen) {
            requestAnimationFrame(() => {
                const activeScreen = this.element.querySelector(`[data-shell-screen="${screen}"]`);
                activeScreen?.querySelector('button:not(:disabled):not([tabindex="-1"]), select:not(:disabled), input:not(:disabled)')?.focus();
            });
        } else if (this.lastFocusedElement?.isConnected) {
            this.lastFocusedElement.focus?.();
        }
        callSafely(this.callbacks.onScreenChange, this.getUiState());
    }

    #syncVisibility() {
        for (const screen of this.element.querySelectorAll('[data-shell-screen]')) {
            screen.dataset.active = String(screen.dataset.shellScreen === this.screen);
        }
        const inGame = this.started && !this.screen && !this.loading && !this.externalOverlayActive;
        this.refs.pauseTrigger.hidden = !inGame;
        this.refs.objective.style.visibility = this.screen || this.loading || this.externalOverlayActive ? 'hidden' : '';
        this.refs.autopilot.style.visibility = this.screen || this.loading || this.externalOverlayActive ? 'hidden' : '';
        this.#syncToastVisibility();
        const blocking = Boolean(this.screen || this.loading);
        document.body.dataset.gameShellBlocking = String(blocking);
        if (blocking) {
            for (const sibling of document.body.children) {
                if (sibling === this.element || this.inertSiblings.has(sibling)) continue;
                this.inertSiblings.set(sibling, sibling.hasAttribute('inert'));
                sibling.inert = true;
            }
        } else {
            for (const [sibling, wasInert] of this.inertSiblings) {
                if (sibling.isConnected && !wasInert) sibling.inert = false;
            }
            this.inertSiblings.clear();
        }
    }

    #trapFocus(event) {
        const screen = this.element.querySelector(`[data-shell-screen="${this.screen}"]`);
        if (!screen) return;
        const focusable = [...screen.querySelectorAll('button:not(:disabled):not([tabindex="-1"]), select:not(:disabled), input:not(:disabled)')]
            .filter((element) => !element.hidden && element.getClientRects().length > 0);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    }

    #syncToastVisibility() {
        // A failed map load returns to the title; its recovery action must remain usable.
        const recoveryOnTitle = this.screen === 'title' && this.refs.toast.dataset.tone === 'error';
        this.refs.toast.parentElement.hidden = Boolean(
            (this.screen && !recoveryOnTitle) || this.loading || this.externalOverlayActive,
        );
    }

    #closeCompletion(action) {
        const callbacks = this.completionCallbacks;
        this.completionCallbacks = null;
        this.#setScreen(null);
        this.paused = false;
        callSafely(this.callbacks.onPauseChange, false, { source: 'completion' });
        if (action === 'primary') callSafely(callbacks?.onPrimary);
        else if (callbacks?.onSecondary) callSafely(callbacks.onSecondary);
        else this.showTitle({ canContinue: true });
    }

    #closeConfirmation(confirmed) {
        const resolve = this.confirmationResolve;
        this.confirmationResolve = null;
        this.#setScreen(null);
        resolve?.(Boolean(confirmed));
    }

    showTitle({ canContinue = this.canContinue, message = '' } = {}) {
        this.setCanContinue(canContinue);
        const wasPaused = this.paused;
        this.started = false;
        this.paused = false;
        if (message) this.showRecovery({ message });
        this.#setScreen('title');
        if (wasPaused) callSafely(this.callbacks.onPauseChange, false, { source: 'title' });
    }

    setCanContinue(canContinue) {
        this.canContinue = Boolean(canContinue);
        this.refs.titlePrimary.textContent = this.canContinue ? 'Continue journey' : 'Begin journey';
        this.refs.titleNew.hidden = !this.canContinue;
    }

    setStartEnabled(enabled) {
        this.startEnabled = Boolean(enabled);
        this.refs.titlePrimary.disabled = !this.startEnabled;
        this.refs.titleNew.disabled = !this.startEnabled;
    }

    showTutorial({ force = false, returnScreen = this.screen ?? (this.started ? null : 'title') } = {}) {
        if (this.tutorialSeen && !force) return false;
        this.tutorialReturnScreen = returnScreen;
        this.tutorialIndex = 0;
        this.#renderTutorial();
        this.#setScreen('tutorial');
        return true;
    }

    pause(source = 'player') {
        if (!this.started || this.loading || this.externalOverlayActive || this.screen === 'completion') return false;
        this.paused = true;
        this.#setScreen('pause');
        callSafely(this.callbacks.onPauseChange, true, { source });
        return true;
    }

    resume() {
        if (!this.started) return false;
        const wasPaused = this.paused;
        this.paused = false;
        this.#setScreen(null);
        if (wasPaused) callSafely(this.callbacks.onPauseChange, false, { source: 'player' });
        return true;
    }

    openSettings(returnScreen = this.screen ?? (this.started ? 'pause' : 'title')) {
        this.settingsReturnScreen = returnScreen;
        this.#setScreen('settings');
    }

    closeSettings() {
        this.#setScreen(this.settingsReturnScreen === 'pause' && !this.started ? 'title' : this.settingsReturnScreen);
    }

    getSettings() {
        return { ...this.settings };
    }

    setExternalOverlayActive(active) {
        const next = Boolean(active);
        if (next === this.externalOverlayActive) return;
        this.externalOverlayActive = next;
        this.#syncVisibility();
    }

    setSettings(partial = {}, { notify = true } = {}) {
        const previous = this.settings;
        this.settings = normalizeSettings({ ...this.settings, ...partial });
        this.#syncSettingsControls();
        this.#persist();
        if (notify) {
            for (const key of Object.keys(this.settings)) {
                if (this.settings[key] !== previous[key]) callSafely(this.callbacks.onSettingChange, key, this.settings[key], this.getSettings());
            }
            callSafely(this.callbacks.onSettingsChange, this.getSettings());
        }
        return this.getSettings();
    }

    setObjective(objective = null) {
        if (!objective) {
            this.clearObjective();
            return;
        }
        const value = typeof objective === 'string' ? { title: objective } : objective;
        this.refs.objective.hidden = false;
        this.refs.objectiveEyebrow.textContent = value.eyebrow ?? value.chapter ?? 'Current objective';
        this.refs.objectiveTitle.textContent = value.title ?? value.objective ?? '';
        this.refs.objectiveDetail.textContent = value.detail ?? '';
        this.refs.objectiveDetail.hidden = !value.detail;
        this.refs.objectiveStep.textContent = value.step != null && value.total != null ? `${value.step}/${value.total}` : (value.stepLabel ?? '');
        this.setObjectiveNarration(value.narration ?? null);
        if (value.progress == null) {
            this.refs.objectiveProgress.hidden = true;
        } else {
            this.refs.objectiveProgress.hidden = false;
            this.refs.objective.style.setProperty('--shell-objective-progress', `${Math.round(clamp01(value.progress) * 100)}%`);
        }
        if (value.observation) this.setObservation(value.observation);
        else this.setObservation(null);
        if ('direction' in value) this.setObjectiveDirection(value.direction);
    }

    clearObjective() {
        this.refs.objective.hidden = true;
        this.setObjectiveNarration(null);
        this.setObjectiveDirection(null);
        this.setObservation(null);
        this.setAutopilot(null);
    }

    setObjectiveNarration(narration = null) {
        this.objectiveNarration = narration ? { ...narration } : null;
        const transcript = this.objectiveNarration?.transcript ?? '';
        const expandable = Boolean(transcript || this.objectiveNarration?.onToggle);
        this.refs.objective.dataset.expandable = String(expandable);
        this.refs.objectiveNarration.hidden = !expandable;
        this.refs.objectiveTranscript.textContent = transcript;
        this.refs.objectiveVoice.textContent = this.objectiveNarration?.voiceLabel ?? 'Voice';
        this.refs.objectiveVoice.setAttribute('aria-label', this.objectiveNarration?.voiceLabel ?? 'Toggle voice narration');
        if (!expandable) {
            this.refs.objective.dataset.expanded = 'false';
            this.refs.objectiveToggle.setAttribute('aria-expanded', 'false');
        }
    }

    setObjectiveDirection(direction = null) {
        const numeric = Number(direction);
        if (direction == null || !Number.isFinite(numeric)) {
            if (this.objectiveDirection == null) return;
            this.objectiveDirection = null;
            this.refs.objectiveDirection.dataset.guided = 'false';
            this.refs.objectiveDirection.textContent = '◉';
            this.refs.objectiveDirection.style.removeProperty('--shell-objective-direction');
            return;
        }
        const normalized = Math.atan2(Math.sin(numeric), Math.cos(numeric));
        if (this.objectiveDirection != null && Math.abs(normalized - this.objectiveDirection) < 0.006) return;
        this.objectiveDirection = normalized;
        this.refs.objectiveDirection.dataset.guided = 'true';
        this.refs.objectiveDirection.textContent = '↑';
        this.refs.objectiveDirection.style.setProperty('--shell-objective-direction', `${RAD_TO_DEG * normalized}deg`);
    }

    setObservation(observation = null) {
        if (!observation || observation.active === false) {
            this.refs.observe.hidden = true;
            return;
        }
        const progress = clamp01(observation.progress);
        this.refs.observe.hidden = false;
        this.refs.observeLabel.textContent = observation.label ?? 'Stand in the marked area';
        this.refs.observeValue.textContent = observation.value ?? `${Math.round(progress * 100)}%`;
        this.refs.objectiveProgress.hidden = false;
        this.refs.objective.style.setProperty('--shell-objective-progress', `${Math.round(progress * 100)}%`);
    }

    setAutopilot(state = null) {
        if (!state || state.available === false) {
            if (!this.autopilot.available) return;
            this.autopilot = { available: false, active: false, arrived: false, distance: null };
            this.refs.autopilot.hidden = true;
            this.refs.autopilot.dataset.active = 'false';
            this.refs.autopilotToggle.setAttribute('aria-pressed', 'false');
            return;
        }
        const distance = Number(state.distance);
        const active = Boolean(state.active);
        const arrived = Boolean(state.arrived);
        const next = {
            available: true,
            active,
            arrived,
            distance: Number.isFinite(distance) ? Math.max(0, Math.round(distance)) : null,
            targetId: state.targetId == null ? null : String(state.targetId),
        };
        if (
            this.autopilot.available === next.available
            && this.autopilot.active === next.active
            && this.autopilot.arrived === next.arrived
            && this.autopilot.distance === next.distance
            && this.autopilot.targetId === next.targetId
        ) return;
        this.autopilot = next;
        const distanceCopy = this.autopilot.distance == null
            ? ''
            : ` · ${this.autopilot.distance} m`;
        this.refs.autopilot.hidden = false;
        this.refs.autopilot.dataset.active = String(active);
        this.refs.autopilotStatus.textContent = arrived
            ? 'You are at the target'
            : active
                ? `Navigating${distanceCopy}`
                : `Travel assistance${distanceCopy}`;
        this.refs.autopilotToggle.textContent = active ? 'Stop' : arrived ? 'Arrived' : 'Autopilot';
        this.refs.autopilotToggle.disabled = arrived && !active;
        this.refs.autopilotToggle.setAttribute('aria-pressed', String(active));
        this.refs.autopilotToggle.setAttribute(
            'aria-label',
            active ? 'Stop autopilot' : arrived ? 'You are at the current target' : 'Start autopilot to the current target',
        );
    }

    showLoading({ title = 'Loading the dairy', message = 'Please wait while the next area is prepared.', progress = null } = {}) {
        this.loading = true;
        this.refs.loadingTitle.textContent = title;
        this.refs.loadingMessage.textContent = message;
        this.updateLoading(progress);
        this.element.dataset.loading = 'true';
        this.#syncVisibility();
        callSafely(this.callbacks.onScreenChange, this.getUiState());
    }

    updateLoading(progress = null, message = null) {
        if (message != null) this.refs.loadingMessage.textContent = message;
        const numeric = Number(progress);
        const determinate = progress != null && Number.isFinite(numeric);
        this.refs.loading.dataset.indeterminate = String(!determinate);
        if (determinate) {
            const value = clamp01(numeric);
            this.element.style.setProperty('--shell-loading-progress', `${Math.round(value * 100)}%`);
            this.refs.loadingValue.textContent = `${Math.round(value * 100)}%`;
        } else {
            this.refs.loadingValue.textContent = 'Loading…';
        }
    }

    hideLoading() {
        if (!this.loading) return;
        this.loading = false;
        this.element.dataset.loading = 'false';
        this.#syncVisibility();
        callSafely(this.callbacks.onScreenChange, this.getUiState());
    }

    // Slides the static boot splash (the "farm to home" page from index.html
    // — the ImaX intro ahead of it dismisses itself on its own timer,
    // independent of this) up and off-screen using the same
    // .boot-page--leaving transition it's styled with there, then removes
    // it. Call only once the world underneath is actually ready to reveal;
    // safe to call repeatedly or when it was never present.
    dismissBootSplash() {
        if (this.bootSplashDismissed) return;
        this.bootSplashDismissed = true;
        const element = document.getElementById(this.bootSplashId);
        if (!element) return;
        element.classList.add('boot-page--leaving');
        element.addEventListener('transitionend', () => element.remove(), { once: true });
        // Belt-and-braces in case the transition never fires (element hidden
        // by an ancestor, reduced-motion collapsing it instantly, etc.).
        window.setTimeout(() => element.remove(), 900);
    }

    showConfirmation({
        title = 'Leave before completion?',
        message = 'You will lose this facility reward. Complete the whole process before exiting to earn it.',
        confirmLabel = 'Exit anyway',
        cancelLabel = 'Keep watching',
    } = {}) {
        if (this.confirmationResolve) this.confirmationResolve(false);
        this.refs.confirmTitle.textContent = title;
        this.refs.confirmMessage.textContent = message;
        this.refs.confirmAccept.textContent = confirmLabel;
        this.refs.confirmCancel.textContent = cancelLabel;
        this.#setScreen('confirm');
        return new Promise((resolve) => {
            this.confirmationResolve = resolve;
        });
    }

    showToast({
        title = '',
        message = '',
        tone = 'success',
        icon = null,
        duration = 5000,
        actionLabel = '',
        onAction = null,
        key = null,
    } = {}) {
        clearTimeout(this.toastTimer);
        this.toastTimer = null;
        this.toastKey = key == null ? null : String(key);
        this.refs.toast.dataset.tone = tone;
        this.refs.toastIcon.textContent = icon ?? (tone === 'error' ? '!' : tone === 'warning' ? '•' : '✓');
        this.refs.toastTitle.textContent = title;
        this.refs.toastTitle.hidden = !title;
        this.refs.toastMessage.textContent = message;
        this.refs.toastAction.textContent = actionLabel;
        this.refs.toastAction.hidden = !actionLabel;
        this.refs.toast.hidden = false;
        this.#syncToastVisibility();
        this.refs.toastAction.onclick = actionLabel
            ? () => { callSafely(onAction); this.hideToast(this.toastKey); }
            : null;
        if (duration > 0) {
            const toastKey = this.toastKey;
            this.toastTimer = setTimeout(() => this.hideToast(toastKey), duration);
        }
    }

    showRecovery({ title = 'Journey restored', message = 'You are back at the latest safe checkpoint.', actionLabel = '', onAction = null, duration = 7000 } = {}) {
        this.showToast({ title, message, tone: 'success', icon: '↺', actionLabel, onAction, duration });
    }

    isToastVisible(key = null) {
        return !this.refs.toast.hidden
            && (key == null || this.toastKey === String(key));
    }

    hideToast(key = null) {
        if (key != null && this.toastKey !== String(key)) return false;
        clearTimeout(this.toastTimer);
        this.toastTimer = null;
        this.toastKey = null;
        this.refs.toast.hidden = true;
        this.refs.toastAction.onclick = null;
        return true;
    }

    showCompletion({
        title = 'From farm to home',
        message = 'You followed the complete journey of milk from collection to doorstep.',
        stats = [],
        reward = '',
        primaryLabel = 'Keep exploring',
        secondaryLabel = 'Return to title',
        onPrimary = null,
        onSecondary = null,
    } = {}) {
        this.refs.completionTitle.textContent = title;
        this.refs.completionMessage.textContent = message;
        this.refs.completionStats.replaceChildren();
        this.refs.completionStats.hidden = !stats.length;
        this.refs.completionStats.style.setProperty('--shell-stat-columns', String(Math.min(3, Math.max(1, stats.length))));
        for (const stat of stats) {
            const item = document.createElement('div');
            item.className = 'game-shell__stat';
            const value = document.createElement('strong');
            value.textContent = stat.value ?? '';
            const label = document.createElement('small');
            label.textContent = stat.label ?? '';
            item.append(value, label);
            this.refs.completionStats.append(item);
        }
        this.refs.completionReward.textContent = reward;
        this.refs.completionReward.hidden = !reward;
        this.refs.completionPrimary.textContent = primaryLabel;
        this.refs.completionSecondary.textContent = secondaryLabel;
        this.completionCallbacks = { onPrimary, onSecondary };
        this.paused = true;
        this.#setScreen('completion');
        callSafely(this.callbacks.onPauseChange, true, { source: 'completion' });
    }

    getUiState() {
        return {
            screen: this.screen,
            loading: this.loading,
            paused: this.paused,
            started: this.started,
            externalOverlayActive: this.externalOverlayActive,
            autopilot: { ...this.autopilot },
            capturesInput: Boolean(this.screen || this.loading),
        };
    }

    capturesInput() {
        return Boolean(this.screen || this.loading);
    }

    destroy() {
        this.objectiveObserver?.disconnect();
        window.removeEventListener('resize', this.updateWorkflowTop);
        document.documentElement.style.removeProperty('--mobile-workflow-top');
        clearTimeout(this.toastTimer);
        this.confirmationResolve?.(false);
        this.confirmationResolve = null;
        window.removeEventListener('keydown', this.handleKeydown, true);
        document.removeEventListener('visibilitychange', this.handleVisibilityChange);
        delete document.body.dataset.gameShellBlocking;
        delete document.body.dataset.gameShellMounted;
        for (const [sibling, wasInert] of this.inertSiblings) {
            if (sibling.isConnected && !wasInert) sibling.inert = false;
        }
        this.inertSiblings.clear();
        this.element.remove();
    }

    dispose() {
        this.destroy();
    }
}

export function createGameShell(options = {}) {
    return new GameShell(options);
}

export function createGameShellNarrationHud(gameShell, eyebrow = 'Ghee Processing Plant') {
    let title = 'Current objective';
    let toggleVoice = null;
    let narration = null;

    const render = () => gameShell?.setObjective({
        eyebrow,
        title,
        narration,
    });

    return {
        show(nextTitle) {
            title = nextTitle ?? title;
            render();
        },
        setAudioToggle(callback) {
            toggleVoice = callback;
        },
        setNarration({ caption = '', state = 'ready' } = {}) {
            const labels = {
                blocked: 'Play voice',
                muted: 'Voice off',
                playing: 'Voice on',
                waiting: 'Voice waiting',
                paused: 'Voice paused',
                complete: 'Voice complete',
                ready: 'Voice',
            };
            const nextNarration = {
                transcript: caption,
                voiceLabel: labels[state] ?? labels.ready,
                onToggle: () => toggleVoice?.(),
            };
            if (
                narration?.transcript === nextNarration.transcript
                && narration?.voiceLabel === nextNarration.voiceLabel
            ) return;
            narration = nextNarration;
            render();
        },
        hide() {
            narration = null;
            gameShell?.clearObjective();
        },
        dispose() {
            this.hide();
            toggleVoice = null;
        },
    };
}
