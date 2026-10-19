const STYLE_ID = 'dairy-reward-ui-styles';

const REWARD_UI_STYLES = `
.reward-ui {
    --reward-ink: #edfdf8;
    --reward-muted: #aad0c5;
    --reward-teal: #35d0ad;
    --reward-teal-dark: #0b806d;
    --reward-gold: #ffd166;
    --reward-panel: rgba(8, 31, 35, .96);
    --reward-border: rgba(139, 236, 210, .24);
    position: fixed;
    inset: 0;
    z-index: 7450;
    pointer-events: none;
    color: var(--reward-ink);
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
}
.reward-ui *, .reward-ui *::before, .reward-ui *::after { box-sizing: border-box; }
.reward-ui button, .reward-ui input { font: inherit; }
.reward-ui button { touch-action: manipulation; }
.reward-ui button:focus-visible, .reward-ui input:focus-visible {
    outline: 3px solid #78ead9;
    outline-offset: 3px;
}
.reward-ui__hud {
    position: absolute;
    top: calc(env(safe-area-inset-top, 0px) + 18px);
    left: calc(env(safe-area-inset-left, 0px) + 18px);
    min-height: 48px;
    display: grid;
    grid-template-columns: 34px auto;
    align-items: center;
    gap: 9px;
    padding: 6px 14px 6px 7px;
    border: 1px solid rgba(255, 218, 119, .46);
    border-radius: 999px;
    color: var(--reward-ink);
    background: rgba(7, 30, 34, .91);
    box-shadow: 0 9px 28px rgba(0, 10, 12, .32);
    backdrop-filter: blur(10px);
    cursor: pointer;
    pointer-events: auto;
}
.reward-ui__coin {
    width: 34px;
    height: 34px;
    display: grid;
    place-items: center;
    border: 2px solid #ffe29a;
    border-radius: 50%;
    color: #5f3a00;
    background: radial-gradient(circle at 36% 28%, #fff0a8 0 10%, #ffd15c 34%, #dc921a 100%);
    box-shadow: inset 0 0 0 3px rgba(151, 91, 3, .22), 0 2px 8px rgba(255, 190, 54, .24);
    font-weight: 900;
}
.reward-ui__coin-wrap { position: relative; width: 34px; height: 34px; }
.reward-ui__hud-indicator {
    position: absolute;
    top: -4px;
    right: -5px;
    min-width: 15px;
    height: 15px;
    display: grid;
    place-items: center;
    padding: 0 3px;
    border: 2px solid rgba(7, 30, 34, .96);
    border-radius: 999px;
    color: #052b27;
    background: #63dfa8;
    box-shadow: 0 2px 7px rgba(0, 0, 0, .34);
    font-size: 8px;
    font-weight: 950;
    line-height: 1;
}
.reward-ui__hud-indicator[hidden] { display: none; }
.reward-ui__hud-indicator[data-tone='reward'] {
    color: #5f3a00;
    background: #ffd166;
    animation: reward-ui-indicator-pulse 1.8s ease-in-out infinite;
}
.reward-ui__hud-indicator[data-tone='checking'] {
    min-width: 10px;
    width: 10px;
    height: 10px;
    top: -1px;
    right: -2px;
    padding: 0;
    border-width: 1px;
    background: #72d7ff;
    animation: reward-ui-pulse 1s ease-in-out infinite;
}
.reward-ui__hud-copy { display: grid; gap: 2px; text-align: left; }
.reward-ui__hud-label { font-size: 13px; font-weight: 850; letter-spacing: .04em; }
.reward-ui__balance { font-size: 17px; font-weight: 850; line-height: 1; letter-spacing: -.01em; }
.reward-ui__hud-meta { color: var(--reward-muted); font-size: 10px; font-weight: 700; letter-spacing: .06em; }
.reward-ui[data-eligibility-status]:not([data-eligibility-status='eligible']) .reward-ui__hud {
    border-color: rgba(198, 216, 212, .27);
}
.reward-ui[data-eligibility-status]:not([data-eligibility-status='eligible']) .reward-ui__coin {
    filter: grayscale(.78);
    opacity: .72;
}
.reward-ui__drawer-scrim, .reward-ui__onboarding {
    position: absolute;
    inset: 0;
    opacity: 0;
    visibility: hidden;
    transition: opacity 170ms ease, visibility 170ms ease;
}
.reward-ui__drawer-scrim { background: rgba(3, 13, 15, .34); }
.reward-ui[data-drawer-open='true'] .reward-ui__drawer-scrim,
.reward-ui[data-onboarding-open='true'] .reward-ui__onboarding {
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
}
.reward-ui__drawer {
    position: absolute;
    top: 0;
    left: 0;
    width: min(390px, calc(100vw - 24px));
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    pointer-events: auto;
    border-right: 1px solid var(--reward-border);
    background: var(--reward-panel);
    box-shadow: 18px 0 55px rgba(0, 8, 10, .42);
    transform: translateX(-103%);
    transition: transform 190ms ease;
}
.reward-ui:not([data-drawer-open='true']) .reward-ui__drawer {
    visibility: hidden;
    transition: transform 190ms ease, visibility 0s linear 190ms;
}
.reward-ui[data-drawer-open='true'] .reward-ui__drawer { visibility: visible; transform: translateX(0); }
.reward-ui__drawer-header, .reward-ui__modal-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 18px;
}
.reward-ui__drawer-header {
    padding: calc(env(safe-area-inset-top, 0px) + 22px) 22px 17px;
    border-bottom: 1px solid var(--reward-border);
}
.reward-ui__eyebrow {
    margin: 0 0 5px;
    color: #74e2c8;
    font-size: 10px;
    font-weight: 850;
    letter-spacing: .15em;
    text-transform: uppercase;
}
.reward-ui h2, .reward-ui h3, .reward-ui p { margin-top: 0; }
.reward-ui h2 { margin-bottom: 0; font-size: 25px; line-height: 1.1; letter-spacing: -.025em; }
.reward-ui h3 { margin-bottom: 8px; font-size: 22px; line-height: 1.15; letter-spacing: -.02em; }
.reward-ui__icon-button {
    flex: 0 0 auto;
    width: 42px;
    height: 42px;
    border: 1px solid var(--reward-border);
    border-radius: 50%;
    color: var(--reward-ink);
    background: #173c40;
    font-size: 22px;
    cursor: pointer;
}
.reward-ui__drawer-scroll { flex: 1; overflow: auto; overscroll-behavior: contain; padding: 18px 20px 28px; }
.reward-ui__tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 7px;
    padding: 5px;
    margin-bottom: 18px;
    border-radius: 12px;
    background: rgba(2, 23, 26, .62);
}
.reward-ui__tabs button { min-height: 39px; border: 0; border-radius: 9px; color: var(--reward-muted); background: transparent; cursor: pointer; font-weight: 800; font-size: 12px; }
.reward-ui__tabs button[aria-selected='true'] { color: #edfff9; background: #21524f; box-shadow: inset 0 0 0 1px rgba(119, 226, 199, .24); }
.reward-ui__tabpanel[hidden] { display: none; }
.reward-ui__spin-nudge {
    width: 100%;
    min-height: 43px;
    margin: -11px 0 22px;
    border: 1px solid rgba(255, 216, 105, .42);
    border-radius: 12px;
    color: #fff1bd;
    background: rgba(91, 70, 19, .46);
    cursor: pointer;
    font-size: 12px;
    font-weight: 800;
}
.reward-ui__week-caption {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    margin: -6px 0 16px;
    color: var(--reward-muted);
    font-size: 11px;
    font-weight: 750;
    letter-spacing: .05em;
    text-transform: uppercase;
    text-align: center;
}
.reward-ui__multiplier-chip {
    padding: 3px 10px;
    border: 1px solid rgba(255, 209, 102, .5);
    border-radius: 999px;
    background: rgba(255, 209, 102, .16);
    color: #ffd166;
    font-weight: 900;
    letter-spacing: .02em;
}
.reward-ui__daytrack { position: relative; display: flex; justify-content: space-between; align-items: center; margin-bottom: 22px; padding: 0 4px; }
.reward-ui__daytrack::before {
    content: '';
    position: absolute;
    left: 14px;
    right: 14px;
    top: 50%;
    height: 2px;
    background: rgba(139, 236, 210, .22);
    transform: translateY(-50%);
    z-index: 0;
}
.reward-ui__day-dot {
    position: relative;
    z-index: 1;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    border: 2px solid rgba(139, 236, 210, .2);
    background: #0a2b2e;
    color: rgba(205, 232, 224, .5);
    font-size: 10px;
    font-weight: 800;
    transition: width 160ms ease, height 160ms ease;
}
.reward-ui__day-dot[data-state='done'] {
    border-color: #2fcf98;
    background: #163f36;
    color: #baffe4;
    font-size: 12px;
}
.reward-ui__day-dot[data-state='current'] {
    width: 32px;
    height: 32px;
    border-color: #ffd166;
    background: #5a4415;
    color: #fff3cf;
    font-size: 13px;
    font-weight: 900;
    box-shadow: 0 0 0 5px rgba(255, 209, 102, .2), 0 2px 10px rgba(255, 209, 102, .3);
}
.reward-ui__wallet-inline { margin: -6px 0 16px; color: #cce4dd; font-size: 12px; text-align: center; }
.reward-ui__wallet-inline strong { color: #ffdf81; }
.reward-ui__wheel-wrap { position: relative; width: 200px; height: 200px; margin: 4px auto 20px; }
.reward-ui__wheel-pointer {
    position: absolute;
    top: -9px;
    left: 50%;
    width: 0;
    height: 0;
    border-left: 10px solid transparent;
    border-right: 10px solid transparent;
    border-top: 16px solid #ffd166;
    transform: translateX(-50%);
    z-index: 2;
    filter: drop-shadow(0 2px 4px rgba(0, 0, 0, .4));
}
.reward-ui__wheel {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    border: 4px solid rgba(255, 216, 105, .55);
    box-shadow: 0 10px 32px rgba(0, 6, 8, .5), inset 0 0 0 2px rgba(8, 31, 35, .5);
    transform: rotate(0deg);
    transition: transform 2.6s cubic-bezier(.15, .67, .1, 1);
}
.reward-ui__wheel-labels { position: absolute; inset: 0; }
.reward-ui__wheel-label {
    position: absolute;
    display: grid;
    place-items: center;
    min-width: 30px;
    color: #f5fffb;
    font-size: 12px;
    font-weight: 850;
    text-shadow: 0 1px 3px rgba(0, 0, 0, .55);
    transform: translate(-50%, -50%);
}
.reward-ui__wheel-label img { width: 30px; height: 30px; border-radius: 50%; border: 2px solid #ffd166; object-fit: cover; }
.reward-ui__wheel-label.reward-ui__wheel-label--coin { display: flex; align-items: center; gap: 3px; min-width: 0; }
.reward-ui__wheel-coin-icon {
    width: 14px;
    height: 14px;
    display: grid;
    place-items: center;
    border: 1.5px solid #ffe29a;
    border-radius: 50%;
    background: radial-gradient(circle at 36% 28%, #fff0a8 0 10%, #ffd15c 34%, #dc921a 100%);
    color: #5f3a00;
    font-size: 8px;
    font-weight: 950;
    text-shadow: none;
}
.reward-ui__wheel-hub {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    border: 2px solid #ffe29a;
    background: radial-gradient(circle at 36% 28%, #fff0a8 0 10%, #ffd15c 34%, #dc921a 100%);
    transform: translate(-50%, -50%);
    z-index: 1;
}
.reward-ui__spin-button { display: block; width: 100%; }
.reward-ui__spin-button[hidden] { display: none; }
.reward-ui__spin-button:disabled { cursor: wait; opacity: .55; }
.reward-ui__wheel-status { min-height: 15px; margin: 10px 0 0; color: var(--reward-muted); font-size: 11px; text-align: center; }
.reward-ui__spin-result { display: grid; gap: 10px; text-align: center; }
.reward-ui__spin-result[hidden] { display: none; }
.reward-ui__spin-result-text { margin: 0; color: #ffdf81; font-size: 16px; font-weight: 850; }
.reward-ui__session-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 12px 13px;
    margin: -9px 0 20px;
    border: 1px solid rgba(139, 225, 204, .15);
    border-radius: 13px;
    background: rgba(19, 58, 61, .52);
}
.reward-ui__session-copy { min-width: 0; }
.reward-ui__session-copy small { display: block; margin-bottom: 3px; color: var(--reward-muted); font-size: 10px; font-weight: 750; letter-spacing: .07em; text-transform: uppercase; }
.reward-ui__session-copy strong { display: block; overflow: hidden; color: #edfbf7; font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
.reward-ui__session-action { flex: 0 0 auto; min-height: 35px; padding: 0 11px; border: 1px solid rgba(121, 224, 199, .25); border-radius: 9px; color: #dcf8f0; background: #1a4a49; font-size: 11px; font-weight: 800; cursor: pointer; }
.reward-ui__section-heading { margin: 0 0 11px; color: #dcefeb; font-size: 12px; font-weight: 800; letter-spacing: .09em; text-transform: uppercase; }
.reward-ui__progress-list { display: grid; gap: 10px; }
.reward-ui__progress-list--hidden { margin-top: 18px; }
.reward-ui__progress-empty {
    padding: 17px;
    border: 1px dashed rgba(157, 214, 201, .28);
    border-radius: 13px;
    color: var(--reward-muted);
    font-size: 13px;
    line-height: 1.45;
}
.reward-ui__progress-item {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 8px 12px;
    padding: 13px;
    border: 1px solid rgba(139, 225, 204, .15);
    border-radius: 13px;
    background: rgba(19, 58, 61, .74);
}
.reward-ui__progress-item[data-complete='true'] { border-color: rgba(89, 226, 167, .42); }
.reward-ui__progress-item[data-group='hidden'] { border-color: rgba(255, 200, 120, .3); background: rgba(69, 54, 22, .38); }
.reward-ui__progress-item[data-group='hidden'][data-complete='true'] { border-color: rgba(255, 200, 120, .55); }
.reward-ui__progress-copy strong { display: block; color: #edfbf7; font-size: 13px; }
.reward-ui__progress-copy small { display: block; margin-top: 3px; color: var(--reward-muted); font-size: 11px; line-height: 1.35; }
.reward-ui__progress-coins { color: var(--reward-gold); font-size: 12px; font-weight: 800; white-space: nowrap; }
.reward-ui__progress-track {
    grid-column: 1 / -1;
    height: 5px;
    overflow: hidden;
    border-radius: 999px;
    background: rgba(206, 239, 231, .12);
}
.reward-ui__progress-fill { height: 100%; width: var(--reward-progress, 0%); border-radius: inherit; background: linear-gradient(90deg, #25a888, #62e1ae); }
.reward-ui__drawer-footer { padding: 12px 20px calc(env(safe-area-inset-bottom, 0px) + 16px); border-top: 1px solid var(--reward-border); }
.reward-ui__eligibility-note { margin: 0; color: var(--reward-muted); font-size: 11px; line-height: 1.45; }
.reward-ui__footer-action { margin-top: 9px; padding: 7px 10px; border: 1px solid var(--reward-border); border-radius: 9px; color: #dff8f1; background: #173f43; cursor: pointer; font-size: 11px; font-weight: 800; }
.reward-ui__modal-backdrop { position: absolute; inset: 0; border: 0; background: rgba(2, 13, 15, .7); }
.reward-ui__modal {
    position: absolute;
    top: 50%;
    left: 50%;
    width: min(520px, calc(100vw - 30px));
    max-height: min(720px, calc(100dvh - 30px));
    overflow: auto;
    padding: 23px;
    border: 1px solid rgba(142, 232, 210, .31);
    border-radius: 22px;
    background: linear-gradient(150deg, #12373b, #08282d 64%);
    box-shadow: 0 28px 90px rgba(0, 6, 8, .58);
    transform: translate(-50%, -48%) scale(.98);
    transition: transform 180ms ease;
}
.reward-ui[data-onboarding-open='true'] .reward-ui__modal { transform: translate(-50%, -50%) scale(1); }
.reward-ui__modal-header { margin-bottom: 20px; }
.reward-ui__step { display: none; }
.reward-ui__step[data-active='true'] { display: block; }
.reward-ui__lead { margin-bottom: 16px; color: #c8e1da; font-size: 14px; line-height: 1.58; }
.reward-ui__status {
    display: flex;
    align-items: flex-start;
    gap: 11px;
    padding: 13px;
    margin: 0 0 16px;
    border: 1px solid rgba(134, 224, 203, .18);
    border-radius: 13px;
    color: #cfe7e1;
    background: rgba(4, 28, 31, .55);
    font-size: 12px;
    line-height: 1.45;
}
.reward-ui__status-dot { flex: 0 0 auto; width: 10px; height: 10px; margin-top: 3px; border-radius: 50%; background: #8ba49e; box-shadow: 0 0 0 4px rgba(139, 164, 158, .12); }
.reward-ui__status[data-tone='success'] .reward-ui__status-dot { background: #47dca1; box-shadow: 0 0 0 4px rgba(71, 220, 161, .13); }
.reward-ui__status[data-tone='warning'] .reward-ui__status-dot { background: #f7bd53; box-shadow: 0 0 0 4px rgba(247, 189, 83, .13); }
.reward-ui__status[data-tone='busy'] .reward-ui__status-dot { background: #72d7ff; animation: reward-ui-pulse 1s ease-in-out infinite; }
.reward-ui__actions { display: flex; flex-wrap: wrap; gap: 10px; }
.reward-ui__button {
    min-height: 45px;
    padding: 0 17px;
    border: 1px solid rgba(125, 225, 202, .29);
    border-radius: 12px;
    color: #ecfcf8;
    background: #173f43;
    font-weight: 750;
    cursor: pointer;
}
.reward-ui__button[data-primary='true'] { border-color: #48d7b3; color: #052b27; background: #55dcb9; }
.reward-ui__button:disabled { cursor: wait; opacity: .55; }
.reward-ui__choice {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 7px;
    padding: 5px;
    margin-bottom: 13px;
    border-radius: 12px;
    background: rgba(2, 23, 26, .62);
}
.reward-ui__choice button { min-height: 39px; border: 0; border-radius: 9px; color: var(--reward-muted); background: transparent; cursor: pointer; font-weight: 750; }
.reward-ui__choice button[aria-pressed='true'] { color: #edfff9; background: #21524f; box-shadow: inset 0 0 0 1px rgba(119, 226, 199, .24); }
.reward-ui__field { display: grid; gap: 7px; margin-bottom: 13px; color: #d9eee8; font-size: 12px; font-weight: 750; }
.reward-ui__field input { width: 100%; height: 47px; padding: 0 13px; border: 1px solid rgba(137, 222, 202, .27); border-radius: 11px; color: #effdf9; background: rgba(3, 24, 27, .78); }
.reward-ui__field input::placeholder { color: #779b92; }
.reward-ui__field-error { min-height: 17px; margin: -5px 0 8px; color: #ffc190; font-size: 11px; }
.reward-ui__disclosure {
    margin: 15px 0 0;
    padding: 11px 12px;
    border-left: 3px solid #e8b650;
    color: #d5c9a8;
    background: rgba(97, 70, 17, .18);
    font-size: 11px;
    line-height: 1.5;
}
.reward-ui__toasts {
    position: absolute;
    top: calc(env(safe-area-inset-top, 0px) + 14px);
    left: 50%;
    width: min(430px, calc(100vw - 32px));
    transform: translateX(-50%);
    z-index: 1;
    display: grid;
    gap: 9px;
    pointer-events: none;
}
.reward-ui__toast {
    padding: 13px 15px;
    border: 1px solid rgba(124, 226, 199, .3);
    border-radius: 13px;
    color: #edfff9;
    background: rgba(7, 41, 43, .95);
    box-shadow: 0 12px 35px rgba(0, 7, 9, .38);
    animation: reward-ui-toast-in 180ms ease-out;
}
.reward-ui__toast[data-tone='reward'] { border-color: rgba(255, 215, 102, .5); }
.reward-ui__toast strong { display: block; margin-bottom: 3px; font-size: 13px; }
.reward-ui__toast span { color: #bcd9d1; font-size: 12px; line-height: 1.35; }
.reward-ui__toast b { color: var(--reward-gold); }
@keyframes reward-ui-pulse { 50% { opacity: .4; transform: scale(.75); } }
@keyframes reward-ui-indicator-pulse { 50% { transform: scale(1.12); box-shadow: 0 2px 10px rgba(255, 209, 102, .42); } }
@keyframes reward-ui-toast-in { from { opacity: 0; transform: translateY(-8px); } }
@media (max-width: 640px) {
    .reward-ui__hud { top: calc(env(safe-area-inset-top, 0px) + 12px); left: calc(env(safe-area-inset-left, 0px) + 12px); }
    .reward-ui__modal { padding: 19px; max-height: calc(100dvh - 20px); }
    .reward-ui__drawer { top: auto; bottom: 0; width: 100%; height: min(82dvh, 680px); border: 0; border-top: 1px solid var(--reward-border); border-radius: 22px 22px 0 0; transform: translateY(103%); }
    .reward-ui[data-drawer-open='true'] .reward-ui__drawer { transform: translateY(0); }
    .reward-ui__drawer-header { padding-top: 18px; }
    .reward-ui__actions { display: grid; grid-template-columns: 1fr; }
    .reward-ui__button { width: 100%; }
    .reward-ui__toasts { top: calc(env(safe-area-inset-top, 0px) + 72px); }
}
@media (prefers-reduced-motion: reduce) {
    .reward-ui__drawer, .reward-ui__drawer-scrim, .reward-ui__onboarding, .reward-ui__modal, .reward-ui__wheel { transition: none; }
    .reward-ui__toast, .reward-ui__status-dot { animation: none !important; }
}
`;

const DEFAULT_CONTEXT = Object.freeze({
    balance: 0,
    staticMode: true,
    eligibility: Object.freeze({ status: 'unknown', message: '' }),
    session: Object.freeze({ status: 'anonymous', label: '' }),
    daily: Object.freeze({
        claimable: false,
        claimed: false,
        progressDay: 1,
        week: 1,
        dayInWeek: 1,
        multiplier: 1,
        segments: Object.freeze([]),
    }),
    uncollectedRewards: 0,
    progress: Object.freeze([]),
    productImageUrl: '',
});

const ELIGIBILITY_STATES = new Set([
    'unknown', 'checking', 'eligible', 'outside', 'denied', 'unavailable', 'stale',
]);

function injectStyles(documentRef) {
    if (!documentRef || documentRef.getElementById(STYLE_ID)) return;
    const style = documentRef.createElement('style');
    style.id = STYLE_ID;
    style.textContent = REWARD_UI_STYLES;
    documentRef.head.appendChild(style);
}

function finiteNumber(value, fallback = 0) {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : fallback;
}

function integer(value, fallback = 0, minimum = 0) {
    return Math.max(minimum, Math.floor(finiteNumber(value, fallback)));
}

function normalizeContext(previous, patch = {}) {
    const eligibilityPatch = typeof patch.eligibility === 'string'
        ? { status: patch.eligibility }
        : (patch.eligibility ?? {});
    const sessionPatch = patch.identity ?? patch.session ?? {};
    const eligibilityStatus = ELIGIBILITY_STATES.has(eligibilityPatch.status)
        ? eligibilityPatch.status
        : previous.eligibility.status;
    const sessionStatus = ['anonymous', 'guest', 'contact'].includes(sessionPatch.status)
        ? sessionPatch.status
        : previous.session.status;

    const normalized = {
        ...previous,
        ...patch,
        balance: integer(patch.balance ?? patch.wallet?.balance, previous.balance),
        uncollectedRewards: integer(patch.uncollectedRewards, previous.uncollectedRewards),
        staticMode: patch.staticMode == null ? previous.staticMode : Boolean(patch.staticMode),
        eligibility: {
            ...previous.eligibility,
            ...eligibilityPatch,
            status: eligibilityStatus,
        },
        session: {
            ...previous.session,
            ...sessionPatch,
            status: sessionStatus,
        },
        daily: {
            ...previous.daily,
            ...(patch.daily ?? {}),
            progressDay: integer(patch.daily?.progressDay, previous.daily.progressDay, 1),
            week: integer(patch.daily?.week, previous.daily.week, 1),
            dayInWeek: integer(patch.daily?.dayInWeek, previous.daily.dayInWeek, 1),
            multiplier: Math.max(1, finiteNumber(patch.daily?.multiplier, previous.daily.multiplier)),
            segments: Array.isArray(patch.daily?.segments) ? patch.daily.segments : previous.daily.segments,
        },
        progress: Array.isArray(patch.progress) ? patch.progress.slice() : previous.progress,
    };
    // These are UI commands or accepted aliases, not durable reward context.
    delete normalized.onboardingOpen;
    delete normalized.drawerOpen;
    delete normalized.identity;
    delete normalized.wallet;
    return normalized;
}

function formatCoins(value) {
    return integer(value).toLocaleString('en-IN');
}

function isEditableTarget(target) {
    const ElementCtor = globalThis.HTMLElement;
    return Boolean(ElementCtor && target instanceof ElementCtor && (
        target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
    ));
}

function focusableElements(container) {
    return [...container.querySelectorAll(
        'button:not([disabled]):not([hidden]), input:not([disabled]):not([hidden]), [tabindex]:not([tabindex="-1"]):not([hidden])',
    )].filter((element) => !element.closest('[hidden]'));
}

/**
 * Callback-driven presentation for location consent, demo identity, daily claims,
 * wallet balance and reward progress. This class owns no auth or reward state.
 */
export class RewardUI {
    constructor({
        root = globalThis.document?.body,
        context = {},
        callbacks = {},
        onRequestLocation = null,
        onContinueGuest = null,
        onContactLogin = null,
        onClaimDaily = null,
        onManageSession = null,
        onOpenChange = null,
    } = {}) {
        if (!root?.ownerDocument) throw new Error('RewardUI requires a DOM root');
        this.host = root;
        this.document = root.ownerDocument;
        this.window = this.document.defaultView ?? globalThis.window;
        this.callbacks = {
            requestLocation: callbacks.requestLocation ?? onRequestLocation,
            continueGuest: callbacks.continueGuest ?? onContinueGuest,
            contactLogin: callbacks.contactLogin ?? onContactLogin,
            claimDaily: callbacks.claimDaily ?? onClaimDaily,
            manageSession: callbacks.manageSession ?? onManageSession,
            openChange: callbacks.openChange ?? onOpenChange,
        };
        this.context = normalizeContext(DEFAULT_CONTEXT, context);
        this.contactKind = 'phone';
        this.busyAction = null;
        this.drawerOpen = false;
        this.onboardingOpen = context.onboardingOpen !== false;
        this.activeTab = 'daily';
        this.wheelRotation = 0;
        this.lastWheelSegmentsKey = null;
        this.pendingSpin = null;
        this.toastTimers = new Set();
        this.lastFocused = null;
        this.disposed = false;

        injectStyles(this.document);
        this.build();
        this.bind();
        this.render();
    }

    build() {
        this.element = this.document.createElement('div');
        this.element.className = 'reward-ui';
        this.element.innerHTML = `
            <button class="reward-ui__hud" type="button" aria-haspopup="dialog" aria-expanded="false" aria-label="Open rewards">
                <span class="reward-ui__coin-wrap" aria-hidden="true"><span class="reward-ui__coin">C</span><span class="reward-ui__hud-indicator" data-reward-hud-indicator hidden></span></span>
                <span class="reward-ui__hud-copy"><span class="reward-ui__hud-label">Rewards</span><strong class="reward-ui__balance" data-reward-balance></strong><span class="reward-ui__hud-meta" data-reward-hud-meta></span></span>
            </button>
            <div class="reward-ui__drawer-scrim" data-reward-drawer-scrim></div>
            <aside class="reward-ui__drawer" role="dialog" aria-modal="false" aria-label="Rewards and progress" tabindex="-1">
                <header class="reward-ui__drawer-header">
                    <div class="reward-ui__tabs" role="tablist" aria-label="Reward categories">
                        <button type="button" role="tab" data-reward-tab="daily" aria-selected="true">Daily Rewards</button>
                        <button type="button" role="tab" data-reward-tab="progress" aria-selected="false">Progress Reward</button>
                    </div>
                    <button class="reward-ui__icon-button" type="button" data-reward-action="close-drawer" aria-label="Close rewards">×</button>
                </header>
                <div class="reward-ui__drawer-scroll">
                    <section class="reward-ui__session-row" aria-label="Current reward profile">
                        <span class="reward-ui__session-copy"><small>Current profile</small><strong data-reward-session-label></strong></span>
                        <button class="reward-ui__session-action" type="button" data-reward-action="manage-session"></button>
                    </section>
                    <button class="reward-ui__spin-nudge" type="button" data-reward-action="focus-daily-tab" data-reward-spin-nudge hidden>Today's spin is ready</button>
                    <div class="reward-ui__tabpanel" data-reward-tabpanel="daily">
                        <p class="reward-ui__wallet-inline" data-reward-wallet-inline aria-label="Coin balance"></p>
                        <p class="reward-ui__week-caption" data-reward-week-caption></p>
                        <div class="reward-ui__daytrack" data-reward-daytrack></div>
                        <div class="reward-ui__wheel-wrap">
                            <div class="reward-ui__wheel-pointer" aria-hidden="true"></div>
                            <div class="reward-ui__wheel" data-reward-wheel>
                                <div class="reward-ui__wheel-labels" data-reward-wheel-labels></div>
                            </div>
                            <div class="reward-ui__wheel-hub" aria-hidden="true"></div>
                        </div>
                        <button class="reward-ui__button reward-ui__spin-button" data-primary="true" type="button" data-reward-action="claim-daily" data-reward-spin-button>Spin ×1</button>
                        <div class="reward-ui__spin-result" data-reward-spin-result hidden>
                            <p class="reward-ui__spin-result-text" data-reward-spin-result-text></p>
                            <button class="reward-ui__button reward-ui__spin-button" data-primary="true" type="button" data-reward-action="acknowledge-spin">Claim</button>
                        </div>
                        <p class="reward-ui__wheel-status" data-reward-wheel-status></p>
                    </div>
                    <div class="reward-ui__tabpanel" data-reward-tabpanel="progress" hidden>
                        <div class="reward-ui__progress-list" data-reward-progress-checkpoint></div>
                        <div class="reward-ui__progress-list reward-ui__progress-list--hidden" data-reward-progress-hidden></div>
                    </div>
                </div>
                <footer class="reward-ui__drawer-footer"><p class="reward-ui__eligibility-note" data-reward-eligibility-note></p><button class="reward-ui__footer-action" type="button" data-reward-action="request-location" data-reward-location-retry hidden>Check again</button></footer>
            </aside>
            <div class="reward-ui__onboarding">
                <button class="reward-ui__modal-backdrop" type="button" data-reward-action="close-onboarding" aria-label="Continue playing without opening rewards"></button>
                <section class="reward-ui__modal" role="dialog" aria-modal="true" aria-labelledby="reward-onboarding-title" tabindex="-1">
                    <header class="reward-ui__modal-header">
                        <div><p class="reward-ui__eyebrow">Dairy journey rewards</p><h2 id="reward-onboarding-title" data-reward-modal-title></h2></div>
                        <button class="reward-ui__icon-button" type="button" data-reward-action="close-onboarding" aria-label="Close">×</button>
                    </header>
                    <div class="reward-ui__step" data-reward-step="location">
                        <p class="reward-ui__lead">Allow location access to check whether rewards are available where you are. Gameplay continues while this runs in the background.</p>
                        <div class="reward-ui__status" data-reward-location-status><span class="reward-ui__status-dot" aria-hidden="true"></span><span data-reward-location-message></span></div>
                        <div class="reward-ui__actions">
                            <button class="reward-ui__button" data-primary="true" type="button" data-reward-action="request-location" data-reward-location-request>Check availability</button>
                            <button class="reward-ui__button" type="button" data-reward-action="close-onboarding">Continue playing</button>
                        </div>
                        <p class="reward-ui__disclosure">Your exact coordinates are used only for the region check and should not be saved by the reward service.</p>
                    </div>
                    <div class="reward-ui__step" data-reward-step="identity">
                        <p class="reward-ui__lead">Choose a local profile to keep this device's progress together, or continue as a guest.</p>
                        <div class="reward-ui__choice" role="group" aria-label="Contact type">
                            <button type="button" data-reward-contact-kind="phone" aria-pressed="true">Phone</button>
                            <button type="button" data-reward-contact-kind="email" aria-pressed="false">Email</button>
                        </div>
                        <form data-reward-contact-form novalidate>
                            <label class="reward-ui__field"><span data-reward-contact-label>Phone number</span><input data-reward-contact-input type="tel" autocomplete="tel" inputmode="tel" placeholder="+91 98765 43210"></label>
                            <p class="reward-ui__field-error" data-reward-contact-error aria-live="polite"></p>
                            <div class="reward-ui__actions">
                                <button class="reward-ui__button" data-primary="true" type="submit" data-reward-action="contact-login">Continue with contact</button>
                                <button class="reward-ui__button" type="button" data-reward-action="continue-guest">Continue as guest</button>
                            </div>
                        </form>
                        <p class="reward-ui__disclosure" data-reward-static-disclosure><strong>Demo mode:</strong> this contact is not OTP-verified and progress stays in this browser. Clearing site data can remove it.</p>
                    </div>
                    <div class="reward-ui__step" data-reward-step="daily">
                        <p class="reward-ui__lead">Today's spin is ready. Give the daily wheel a spin to bank today's coins — or the rare chance of a direct product prize.</p>
                        <div class="reward-ui__actions">
                            <button class="reward-ui__button" data-primary="true" type="button" data-reward-action="open-daily">Spin the wheel</button>
                            <button class="reward-ui__button" type="button" data-reward-action="close-onboarding">Not now</button>
                        </div>
                    </div>
                    <div class="reward-ui__step" data-reward-step="ready">
                        <p class="reward-ui__lead" data-reward-ready-message></p>
                        <div class="reward-ui__actions">
                            <button class="reward-ui__button" data-primary="true" type="button" data-reward-action="open-drawer">View today's progress</button>
                            <button class="reward-ui__button" type="button" data-reward-action="close-onboarding">Start exploring</button>
                        </div>
                    </div>
                </section>
            </div>
            <div class="reward-ui__toasts" role="status" aria-live="polite" aria-relevant="additions" data-reward-toasts></div>
        `;
        this.host.appendChild(this.element);
        this.hud = this.element.querySelector('.reward-ui__hud');
        this.drawer = this.element.querySelector('.reward-ui__drawer');
        this.onboarding = this.element.querySelector('.reward-ui__onboarding');
        this.modal = this.element.querySelector('.reward-ui__modal');
        this.contactForm = this.element.querySelector('[data-reward-contact-form]');
        this.contactInput = this.element.querySelector('[data-reward-contact-input]');
        this.contactError = this.element.querySelector('[data-reward-contact-error]');
        this.toastRoot = this.element.querySelector('[data-reward-toasts]');
        this.wheelEl = this.element.querySelector('[data-reward-wheel]');
        this.wheelLabelsEl = this.element.querySelector('[data-reward-wheel-labels]');
    }

    bind() {
        this.handleHudClick = () => this.openDrawerSmart();
        this.handleClick = (event) => {
            const contactKind = event.target.closest('[data-reward-contact-kind]')?.dataset.rewardContactKind;
            if (contactKind) {
                this.setContactKind(contactKind);
                return;
            }
            const tab = event.target.closest('[data-reward-tab]')?.dataset.rewardTab;
            if (tab) {
                this.setActiveTab(tab);
                return;
            }
            const action = event.target.closest('[data-reward-action]')?.dataset.rewardAction;
            if (!action) {
                if (event.target.matches('[data-reward-drawer-scrim]')) this.setDrawerOpen(false);
                return;
            }
            if (action === 'close-drawer') this.setDrawerOpen(false);
            if (action === 'close-onboarding') this.setOpen(false);
            if (action === 'open-drawer') {
                this.setOpen(false);
                this.openDrawerSmart();
            }
            if (action === 'open-daily') {
                this.setOpen(false);
                this.setActiveTab('daily');
                this.setDrawerOpen(true);
            }
            if (action === 'focus-daily-tab') this.setActiveTab('daily');
            if (action === 'acknowledge-spin') this.acknowledgeSpin();
            if (action === 'request-location') this.invoke('requestLocation');
            if (action === 'continue-guest') this.invoke('continueGuest');
            if (action === 'claim-daily') this.invoke('claimDaily');
            if (action === 'manage-session') this.invoke('manageSession', {
                status: this.context.session.status,
                label: this.context.session.label,
            });
        };
        this.handleSubmit = (event) => {
            event.preventDefault();
            if (this.busyAction) return;
            const contact = this.contactInput.value.trim();
            const validationMessage = this.validateContact(contact);
            this.contactError.textContent = validationMessage;
            if (validationMessage) {
                this.contactInput.focus();
                return;
            }
            this.invoke('contactLogin', { kind: this.contactKind, contact });
        };
        this.handleKeydown = (event) => {
            if (event.key === 'Escape') {
                if (this.onboardingOpen) {
                    event.preventDefault();
                    this.setOpen(false);
                } else if (this.drawerOpen) {
                    event.preventDefault();
                    this.setDrawerOpen(false);
                }
                return;
            }
            if (event.key === 'Tab' && this.onboardingOpen) this.trapFocus(event, this.modal);
            if (
                event.key.toLowerCase() === 'r' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey &&
                !isEditableTarget(event.target) && this.context.enableKeyboardShortcut === true
            ) {
                event.preventDefault();
                this.setDrawerOpen(!this.drawerOpen);
            }
        };
        this.hud.addEventListener('click', this.handleHudClick);
        this.element.addEventListener('click', this.handleClick);
        this.contactForm.addEventListener('submit', this.handleSubmit);
        this.window?.addEventListener('keydown', this.handleKeydown);
    }

    setCallbacks(callbacks = {}) {
        this.callbacks = { ...this.callbacks, ...callbacks };
        return this;
    }

    setContext(patch = {}) {
        if (this.disposed) return this;
        this.context = normalizeContext(this.context, patch);
        if (patch.onboardingOpen != null) this.setOpen(Boolean(patch.onboardingOpen), { notify: false });
        if (patch.drawerOpen != null) this.setDrawerOpen(Boolean(patch.drawerOpen), { notify: false });
        this.render();
        return this;
    }

    update(patch = {}) {
        return this.setContext(patch);
    }

    setProgress(items = []) {
        return this.setContext({ progress: Array.isArray(items) ? items : [] });
    }

    setContactKind(kind) {
        this.contactKind = kind === 'email' ? 'email' : 'phone';
        this.contactError.textContent = '';
        this.contactInput.value = '';
        this.renderContactKind();
    }

    validateContact(contact) {
        if (this.contactKind === 'email') {
            return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? '' : 'Enter a valid email address.';
        }
        const normalized = contact.replace(/[\s()-]/g, '');
        return /^\+?[0-9]{8,15}$/.test(normalized) ? '' : 'Enter a valid phone number with country code.';
    }

    async invoke(action, payload) {
        const callback = this.callbacks[action];
        if (typeof callback !== 'function' || this.busyAction) return false;
        this.busyAction = action;
        this.renderBusy();
        try {
            const result = await callback(payload, this.getContext());
            if (action === 'contactLogin' && result !== false) this.contactInput.value = '';
            if (result && typeof result === 'object') this.setContext(result);
            if (action === 'manageSession' && this.context.session.status === 'anonymous') {
                this.setDrawerOpen(false, { notify: false });
                this.setOpen(true, { notify: false });
            }
            return result !== false;
        } catch (error) {
            this.showToast({
                title: 'Could not continue',
                message: error?.message || 'Please try again.',
                tone: 'warning',
            });
            return false;
        } finally {
            this.busyAction = null;
            this.renderBusy();
        }
    }

    onboardingStep() {
        const { eligibility, session, daily } = this.context;
        if (eligibility.status !== 'eligible') return 'location';
        if (session.status === 'anonymous') return 'identity';
        if (daily.claimable && !daily.claimed) return 'daily';
        return 'ready';
    }

    render() {
        const { balance, eligibility, session, daily, staticMode, uncollectedRewards } = this.context;
        this.element.dataset.eligibilityStatus = eligibility.status;
        this.element.dataset.onboardingOpen = String(this.onboardingOpen);
        this.element.dataset.drawerOpen = String(this.drawerOpen);
        this.hud.setAttribute('aria-expanded', String(this.drawerOpen));
        this.drawer.inert = !this.drawerOpen;
        this.drawer.setAttribute('aria-hidden', String(!this.drawerOpen));
        this.onboarding.inert = !this.onboardingOpen;
        this.onboarding.setAttribute('aria-hidden', String(!this.onboardingOpen));

        this.element.querySelector('[data-reward-balance]').textContent = `${formatCoins(balance)} coins`;
        this.element.querySelector('[data-reward-wallet-inline]').innerHTML =
            `Available coin <strong>${formatCoins(balance)}</strong>`;
        this.element.querySelector('[data-reward-hud-meta]').textContent = eligibility.status === 'eligible'
            ? uncollectedRewards > 0
                ? `${uncollectedRewards} reward ready`
                : `Day ${daily.dayInWeek} · ${daily.multiplier}× week`
            : eligibility.status === 'checking'
                ? 'Checking reward availability…'
                : 'Rewards unavailable';
        const hudIndicator = this.element.querySelector('[data-reward-hud-indicator]');
        const indicatorVisible = eligibility.status === 'eligible' || eligibility.status === 'checking';
        hudIndicator.hidden = !indicatorVisible;
        hudIndicator.dataset.tone = uncollectedRewards > 0
            ? 'reward'
            : eligibility.status === 'checking' ? 'checking' : 'approved';
        hudIndicator.textContent = eligibility.status === 'checking'
            ? ''
            : uncollectedRewards > 0 ? String(uncollectedRewards) : '\u2713';
        this.hud.setAttribute('aria-label', eligibility.status === 'eligible'
            ? uncollectedRewards > 0
                ? `Open rewards, ${uncollectedRewards} reward ready`
                : 'Open rewards, location approved'
            : eligibility.status === 'checking' ? 'Open rewards, checking availability' : 'Open rewards');
        const sessionLabel = session.label || (session.status === 'guest' ? 'Guest on this device' : session.status === 'contact' ? 'Contact profile' : 'No profile selected');
        this.element.querySelector('[data-reward-session-label]').textContent = sessionLabel;
        const sessionAction = this.element.querySelector('[data-reward-action="manage-session"]');
        sessionAction.textContent = session.status === 'guest' ? 'Save guest progress' : session.status === 'contact' ? 'Switch profile' : 'Choose profile';
        sessionAction.hidden = typeof this.callbacks.manageSession !== 'function';
        this.element.querySelector('[data-reward-eligibility-note]').textContent = this.eligibilityNote();
        const locationRetry = this.element.querySelector('[data-reward-location-retry]');
        locationRetry.hidden = ['eligible', 'checking'].includes(eligibility.status);
        const spinNudge = this.element.querySelector('[data-reward-spin-nudge]');
        const spinReady = daily.claimable && eligibility.status === 'eligible';
        spinNudge.hidden = !spinReady || this.activeTab === 'daily';
        this.element.querySelector('[data-reward-static-disclosure]').hidden = !staticMode;

        const step = this.onboardingStep();
        for (const pane of this.element.querySelectorAll('[data-reward-step]')) {
            const active = pane.dataset.rewardStep === step;
            pane.dataset.active = String(active);
            pane.hidden = !active;
        }
        const titles = {
            location: 'Unlock local rewards',
            identity: 'Save your progress',
            daily: 'Daily spin ready',
            ready: 'Rewards are ready',
        };
        this.element.querySelector('[data-reward-modal-title]').textContent = titles[step];
        this.renderLocation();
        this.renderContactKind();
        this.element.querySelector('[data-reward-ready-message]').textContent = daily.claimed
            ? `Today's spin is claimed${session.label ? ` for ${session.label}` : ''}. Find hidden coins and complete the dairy journey to earn more.`
            : 'Your local profile is ready. Explore the map and complete dairy processes to earn coins.';
        this.renderTabs();
        this.element.querySelector('[data-reward-week-caption]').innerHTML =
            `Week ${daily.week} <span class="reward-ui__multiplier-chip">${daily.multiplier}× coin values</span>`;
        this.renderDayTrack();
        this.renderWheelSegments();
        const spinButton = this.element.querySelector('[data-reward-spin-button]');
        const spinStatus = this.element.querySelector('[data-reward-wheel-status]');
        const spinResult = this.element.querySelector('[data-reward-spin-result]');
        spinButton.hidden = !spinReady || Boolean(this.pendingSpin);
        spinResult.hidden = !this.pendingSpin;
        if (this.pendingSpin) {
            this.element.querySelector('[data-reward-spin-result-text]').textContent =
                this.formatSpinResultText(this.pendingSpin.entry);
            spinStatus.textContent = '';
        } else if (daily.claimed) {
            spinStatus.textContent = 'Come back tomorrow for your next spin.';
        } else if (eligibility.status !== 'eligible') {
            spinStatus.textContent = 'Rewards are unavailable in this area.';
        } else {
            spinStatus.textContent = '';
        }
        this.renderProgress();
        this.renderBusy();
    }

    formatSpinResultText(entry) {
        if (entry.metadata?.product) {
            return `You won ${entry.metadata.productLabel ?? 'a direct product'}!`;
        }
        return `You won +${formatCoins(entry.amount)} coins!`;
    }

    renderTabs() {
        for (const tab of this.element.querySelectorAll('[data-reward-tab]')) {
            tab.setAttribute('aria-selected', String(tab.dataset.rewardTab === this.activeTab));
        }
        for (const panel of this.element.querySelectorAll('[data-reward-tabpanel]')) {
            panel.hidden = panel.dataset.rewardTabpanel !== this.activeTab;
        }
    }

    setActiveTab(tab) {
        const next = tab === 'progress' ? 'progress' : 'daily';
        if (next === this.activeTab) return this;
        this.activeTab = next;
        this.render();
        return this;
    }

    openDrawerSmart() {
        this.setActiveTab(this.context.uncollectedRewards > 0 ? 'daily' : 'progress');
        this.setDrawerOpen(true);
        return this;
    }

    renderDayTrack() {
        const track = this.element.querySelector('[data-reward-daytrack]');
        track.replaceChildren();
        const { dayInWeek } = this.context.daily;
        for (let day = 1; day <= 7; day += 1) {
            const dot = this.document.createElement('span');
            dot.className = 'reward-ui__day-dot';
            const state = day < dayInWeek ? 'done' : day === dayInWeek ? 'current' : 'upcoming';
            dot.dataset.state = state;
            dot.textContent = state === 'done' ? '✓' : String(day);
            dot.setAttribute('aria-label', state === 'current' ? `Day ${day}, today` : `Day ${day}`);
            track.appendChild(dot);
        }
    }

    renderWheelSegments() {
        const segments = this.context.daily.segments;
        if (!segments.length || !this.wheelEl) return;
        const key = JSON.stringify(segments.map((segment) => [segment.kind, segment.value]));
        if (key === this.lastWheelSegmentsKey) return;
        this.lastWheelSegmentsKey = key;
        const count = segments.length;
        const step = 360 / count;
        const coinColors = ['#1f8a71', '#0c3b33'];
        let coinIndex = 0;
        const stops = segments
            .map((segment, index) => {
                const color = segment.kind === 'product'
                    ? '#7a5a1f'
                    : coinColors[(coinIndex++) % coinColors.length];
                return `${color} ${index * step}deg ${(index + 1) * step}deg`;
            })
            .join(', ');
        this.wheelEl.style.background = `conic-gradient(${stops})`;
        this.wheelLabelsEl.replaceChildren();
        const radius = 70;
        segments.forEach((segment, index) => {
            const angle = index * step + step / 2;
            const radians = (angle * Math.PI) / 180;
            const x = radius * Math.sin(radians);
            const y = -radius * Math.cos(radians);
            const label = this.document.createElement('span');
            label.style.left = `calc(50% + ${x.toFixed(1)}px)`;
            label.style.top = `calc(50% + ${y.toFixed(1)}px)`;
            if (segment.kind === 'product') {
                label.className = 'reward-ui__wheel-label';
                const img = this.document.createElement('img');
                img.src = this.context.productImageUrl;
                img.alt = segment.productLabel ?? 'Direct product prize';
                label.appendChild(img);
            } else {
                label.className = 'reward-ui__wheel-label reward-ui__wheel-label--coin';
                const value = this.document.createElement('span');
                value.textContent = formatCoins(segment.value);
                const icon = this.document.createElement('span');
                icon.className = 'reward-ui__wheel-coin-icon';
                icon.textContent = 'C';
                label.append(value, icon);
            }
            this.wheelLabelsEl.appendChild(label);
        });
    }

    /**
     * Spins the wheel to rest on the given segment index. Always adds full
     * turns on top of the previous resting rotation so the animation never
     * jumps backward, and resolves once the CSS transition settles.
     */
    playSpinResult(segmentIndex) {
        const segments = this.context.daily.segments;
        const count = segments.length || 1;
        const step = 360 / count;
        const targetAngle = segmentIndex * step + step / 2;
        const baseline = this.wheelRotation - (this.wheelRotation % 360);
        const next = baseline + 4 * 360 + (360 - targetAngle);
        this.wheelRotation = next;
        if (!this.wheelEl) return Promise.resolve();
        return new Promise((resolve) => {
            let settled = false;
            const settle = () => {
                if (settled) return;
                settled = true;
                this.wheelEl.removeEventListener('transitionend', settle);
                resolve();
            };
            this.wheelEl.addEventListener('transitionend', settle, { once: true });
            this.wheelEl.style.transform = `rotate(${next}deg)`;
            this.window?.setTimeout(settle, 3200);
        });
    }

    /**
     * Reveals the spin's outcome and holds it until the player taps Claim —
     * the reward was already recorded server-side the moment they spun, but
     * visually nothing changes (balance, toasts) until they acknowledge it.
     */
    showSpinResult(entry) {
        return new Promise((resolve) => {
            this.pendingSpin = { entry, resolve };
            this.render();
        });
    }

    acknowledgeSpin() {
        if (!this.pendingSpin) return;
        const { resolve } = this.pendingSpin;
        this.pendingSpin = null;
        this.render();
        resolve();
    }

    renderLocation() {
        const { status, message } = this.context.eligibility;
        const statusBox = this.element.querySelector('[data-reward-location-status]');
        const statusText = this.element.querySelector('[data-reward-location-message]');
        const requestButton = this.element.querySelector('[data-reward-location-request]');
        const defaults = {
            unknown: 'Location has not been checked yet.',
            checking: 'Checking reward availability in the background…',
            eligible: 'Reward availability confirmed.',
            outside: 'Rewards are not currently available in this area.',
            denied: 'Location permission was denied. Enable it in browser settings, then retry.',
            unavailable: 'A usable location could not be obtained. Check location services and retry.',
            stale: 'Today’s location check has expired. Check again to continue earning.',
        };
        statusText.textContent = message || defaults[status];
        statusBox.dataset.tone = status === 'checking' ? 'busy' : status === 'eligible' ? 'success' : ['outside', 'denied', 'unavailable'].includes(status) ? 'warning' : 'neutral';
        requestButton.textContent = status === 'unknown' ? 'Check availability' : 'Retry location check';
        requestButton.hidden = status === 'checking';
    }

    renderContactKind() {
        if (!this.contactInput) return;
        for (const button of this.element.querySelectorAll('[data-reward-contact-kind]')) {
            button.setAttribute('aria-pressed', String(button.dataset.rewardContactKind === this.contactKind));
        }
        const email = this.contactKind === 'email';
        this.element.querySelector('[data-reward-contact-label]').textContent = email ? 'Email address' : 'Phone number';
        this.contactInput.type = email ? 'email' : 'tel';
        this.contactInput.inputMode = email ? 'email' : 'tel';
        this.contactInput.autocomplete = email ? 'email' : 'tel';
        this.contactInput.placeholder = email ? 'you@example.com' : '+91 98765 43210';
    }

    renderProgress() {
        const checkpointContainer = this.element.querySelector('[data-reward-progress-checkpoint]');
        const hiddenContainer = this.element.querySelector('[data-reward-progress-hidden]');
        const checkpointItems = this.context.progress.filter((item) => item.group !== 'hidden');
        const hiddenItems = this.context.progress.filter((item) => item.group === 'hidden');
        this.renderProgressGroup(checkpointContainer, checkpointItems);
        this.renderProgressGroup(hiddenContainer, hiddenItems);
    }

    renderProgressGroup(container, items) {
        container.replaceChildren();
        if (!items.length) {
            const empty = this.document.createElement('p');
            empty.className = 'reward-ui__progress-empty';
            empty.textContent = 'Reward objectives will appear here as the journey loads.';
            container.appendChild(empty);
            return;
        }
        for (const rawItem of items) {
            const target = Math.max(1, finiteNumber(rawItem.target, 1));
            const current = Math.max(0, finiteNumber(rawItem.current, rawItem.complete ? target : 0));
            const complete = rawItem.complete == null
                ? current >= target
                : Boolean(rawItem.complete);
            const percent = Math.min(100, current / target * 100);
            const item = this.document.createElement('article');
            item.className = 'reward-ui__progress-item';
            item.dataset.complete = String(complete);
            item.dataset.group = rawItem.group === 'hidden' ? 'hidden' : 'checkpoint';
            const copy = this.document.createElement('span');
            copy.className = 'reward-ui__progress-copy';
            const label = this.document.createElement('strong');
            label.textContent = String(rawItem.label ?? rawItem.id ?? 'Reward');
            const detail = this.document.createElement('small');
            detail.textContent = String(rawItem.detail ?? (complete ? 'Complete' : `${Math.floor(current)} of ${Math.floor(target)}`));
            copy.append(label, detail);
            const coins = this.document.createElement('span');
            coins.className = 'reward-ui__progress-coins';
            coins.textContent = rawItem.coins == null ? (complete ? '✓' : '') : `+${formatCoins(rawItem.coins)}`;
            const track = this.document.createElement('div');
            track.className = 'reward-ui__progress-track';
            track.setAttribute('role', 'progressbar');
            track.setAttribute('aria-label', label.textContent);
            track.setAttribute('aria-valuemin', '0');
            track.setAttribute('aria-valuemax', String(target));
            track.setAttribute('aria-valuenow', String(Math.min(target, current)));
            const fill = this.document.createElement('div');
            fill.className = 'reward-ui__progress-fill';
            fill.style.setProperty('--reward-progress', `${percent}%`);
            track.appendChild(fill);
            item.append(copy, coins, track);
            container.appendChild(item);
        }
    }

    renderBusy() {
        if (!this.element) return;
        const busy = Boolean(this.busyAction);
        this.element.dataset.busy = String(busy);
        for (const button of this.element.querySelectorAll('[data-reward-action="request-location"], [data-reward-action="continue-guest"], [data-reward-action="contact-login"], [data-reward-action="claim-daily"], [data-reward-action="manage-session"]')) {
            button.disabled = busy;
        }
        if (this.busyAction === 'requestLocation') {
            const statusBox = this.element.querySelector('[data-reward-location-status]');
            statusBox.dataset.tone = 'busy';
            this.element.querySelector('[data-reward-location-message]').textContent = 'Waiting for a secure location result…';
        }
    }

    eligibilityNote() {
        const { eligibility, staticMode } = this.context;
        if (eligibility.status === 'eligible') {
            return staticMode
                ? 'Rewards available · demo progress is stored only in this browser.'
                : 'Reward availability confirmed.';
        }
        if (eligibility.status === 'checking') return 'Checking reward availability in the background…';
        if (eligibility.status === 'outside') return 'Gameplay remains available, but rewards are unavailable in this area.';
        if (eligibility.status === 'denied') return 'Location access is off. Enable it in browser settings to check reward availability.';
        return 'Location is used only to check reward availability; exact coordinates are not stored.';
    }

    setOpen(open, { notify = true } = {}) {
        const next = Boolean(open);
        if (this.disposed) return this;
        if (next === this.onboardingOpen) {
            if (next && this.document.activeElement !== this.modal) {
                const active = this.document.activeElement;
                if (active && !this.modal.contains(active)) this.lastFocused = active;
                this.window?.requestAnimationFrame(() => {
                    if (!this.disposed && this.onboardingOpen) this.modal.focus();
                });
            }
            return this;
        }
        this.onboardingOpen = next;
        this.element.dataset.onboardingOpen = String(next);
        this.onboarding.inert = !next;
        this.onboarding.setAttribute('aria-hidden', String(!next));
        if (next) {
            this.setDrawerOpen(false, { notify: false });
            this.lastFocused = this.document.activeElement;
            this.window?.requestAnimationFrame(() => this.modal.focus());
        } else {
            const target = this.lastFocused?.isConnected ? this.lastFocused : this.hud;
            target.focus({ preventScroll: true });
            if (this.document.activeElement !== target) this.hud.focus({ preventScroll: true });
        }
        if (notify) this.callbacks.openChange?.({ onboarding: next, drawer: this.drawerOpen });
        return this;
    }

    setDrawerOpen(open, { notify = true } = {}) {
        const next = Boolean(open);
        if (next === this.drawerOpen || this.disposed) return this;
        this.drawerOpen = next;
        this.element.dataset.drawerOpen = String(next);
        this.hud.setAttribute('aria-expanded', String(next));
        this.drawer.inert = !next;
        if (next) {
            this.setOpen(false, { notify: false });
            this.lastFocused = this.document.activeElement;
            this.window?.requestAnimationFrame(() => this.drawer.focus());
        } else if (this.lastFocused?.isConnected) {
            this.lastFocused.focus({ preventScroll: true });
        }
        if (notify) this.callbacks.openChange?.({ onboarding: this.onboardingOpen, drawer: next });
        return this;
    }

    trapFocus(event, container) {
        const elements = focusableElements(container);
        if (!elements.length) return;
        const first = elements[0];
        const last = elements[elements.length - 1];
        const active = this.document.activeElement;
        if (active === container || !container.contains(active)) {
            event.preventDefault();
            (event.shiftKey ? last : first).focus();
        } else if (event.shiftKey && active === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && active === last) {
            event.preventDefault();
            first.focus();
        }
    }

    showToast({ title = 'Reward update', message = '', coins = null, tone = 'info', duration = 4200 } = {}) {
        if (this.disposed) return null;
        const toast = this.document.createElement('div');
        toast.className = 'reward-ui__toast';
        toast.dataset.tone = tone;
        const heading = this.document.createElement('strong');
        heading.textContent = title;
        const body = this.document.createElement('span');
        body.textContent = message;
        toast.append(heading, body);
        if (coins != null) {
            const amount = this.document.createElement('b');
            amount.textContent = ` +${formatCoins(coins)} coins`;
            body.appendChild(amount);
        }
        this.toastRoot.appendChild(toast);
        const timer = this.window?.setTimeout(() => {
            toast.remove();
            this.toastTimers.delete(timer);
        }, Math.max(1200, finiteNumber(duration, 4200)));
        if (timer != null) this.toastTimers.add(timer);
        return toast;
    }

    getContext() {
        return {
            ...this.context,
            eligibility: { ...this.context.eligibility },
            session: { ...this.context.session },
            daily: { ...this.context.daily, segments: this.context.daily.segments.map((segment) => ({ ...segment })) },
            progress: this.context.progress.map((item) => ({ ...item })),
        };
    }

    getDebugState() {
        return {
            onboardingOpen: this.onboardingOpen,
            onboardingStep: this.onboardingStep(),
            drawerOpen: this.drawerOpen,
            activeTab: this.activeTab,
            busyAction: this.busyAction,
            context: this.getContext(),
        };
    }

    dispose() {
        if (this.disposed) return;
        this.disposed = true;
        this.hud.removeEventListener('click', this.handleHudClick);
        this.element.removeEventListener('click', this.handleClick);
        this.contactForm.removeEventListener('submit', this.handleSubmit);
        this.window?.removeEventListener('keydown', this.handleKeydown);
        for (const timer of this.toastTimers) this.window?.clearTimeout(timer);
        this.toastTimers.clear();
        this.element.remove();
    }

    destroy() {
        this.dispose();
    }
}

export default RewardUI;
