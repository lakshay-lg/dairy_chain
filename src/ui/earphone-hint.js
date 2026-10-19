const STYLE_ID = 'earphone-hint-styles';

// Light-orange background per request; border/shadow/radius still echo the
// reward-completed toast (src/systems/rewards/reward-ui.js
// .reward-ui__toast[data-tone='reward']), and it's given a z-index above
// every other root the app appends to document.body (highest elsewhere is
// 10000), so it can never end up hidden behind the objective card, a reward
// popup, or a workflow HUD.
function injectStyles(doc) {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
.earphone-hint-popup {
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 14px);
    left: 50%;
    z-index: 10050;
    display: flex;
    align-items: center;
    gap: 12px;
    width: min(430px, calc(100vw - 32px));
    padding: 13px 16px;
    border: 1px solid rgba(196, 120, 26, .55);
    border-radius: 13px;
    color: #4a2b0a;
    background: rgba(255, 167, 38, .95);
    box-shadow: 0 12px 35px rgba(0, 7, 9, .28);
    backdrop-filter: blur(10px);
    transform: translateX(-50%) translateY(-14px);
    opacity: 0;
    pointer-events: none;
    font: 600 13px/1.35 Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    transition: opacity 220ms ease, transform 220ms ease;
}
.earphone-hint-popup[data-visible='true'] {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
}
.earphone-hint-popup__icon { font-size: 20px; line-height: 1; flex: 0 0 auto; }
.earphone-hint-popup__copy { min-width: 0; }
.earphone-hint-popup__copy strong { display: block; margin-bottom: 2px; font-size: 17px; }
.earphone-hint-popup__copy span { display: block; color: #6b4423; font-size: 12px; line-height: 1.35; font-weight: 500; }
@media (max-width: 520px), (pointer: coarse) {
    .earphone-hint-popup { top: calc(env(safe-area-inset-top, 0px) + 72px); }
}
`;
    doc.head.appendChild(style);
}

let showTimer = null;
let hideTimer = null;

export function showEarphoneHint({
    title = 'Use Earphones',
    message = 'Use Earphones, for better experience',
    icon = '🎧',
    duration = 4500,
    doc = document,
} = {}) {
    injectStyles(doc);
    clearTimeout(showTimer);
    clearTimeout(hideTimer);

    let popup = doc.querySelector('.earphone-hint-popup');
    if (!popup) {
        popup = doc.createElement('div');
        popup.className = 'earphone-hint-popup';
        popup.setAttribute('role', 'status');
        popup.setAttribute('aria-live', 'polite');
        popup.innerHTML = '<span class="earphone-hint-popup__icon" aria-hidden="true"></span>'
            + '<span class="earphone-hint-popup__copy"><strong data-earphone-hint-title></strong><span data-earphone-hint-message></span></span>';
        doc.body.appendChild(popup);
    }
    popup.querySelector('.earphone-hint-popup__icon').textContent = icon;
    popup.querySelector('[data-earphone-hint-title]').textContent = title;
    popup.querySelector('[data-earphone-hint-message]').textContent = message;

    // Reset then re-trigger the entrance transition (matters if this ever
    // fires twice in a row — it forces the fade/slide-in to replay).
    popup.dataset.visible = 'false';
    void popup.offsetWidth;
    console.info(`[earphone-hint] requested — will show "${title}" for ${duration}ms`);
    showTimer = setTimeout(() => {
        popup.dataset.visible = 'true';
        console.info('[earphone-hint] popup shown');
    }, 16);
    hideTimer = setTimeout(() => {
        popup.dataset.visible = 'false';
        console.info('[earphone-hint] popup hidden');
    }, duration);
}
