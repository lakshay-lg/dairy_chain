/*
 * Temporary GPP outbound-dispatch testing helper.
 *
 * Load manually from the browser console while the app is running:
 *   await import('/scripts/gpp-complete-shortcut.js');
 *
 * Press F8 to fast-forward the real GPP workflow. Remove this file when the
 * outbound vehicle work is complete. It is intentionally not imported by the app.
 */
(() => {
    const shortcutKey = 'Shift + 0';
    const fastForwardScale = 20;
    const normalScale = 1;
    let pollingTimer = null;

    const stopPolling = () => {
        if (pollingTimer == null) return;
        window.clearInterval(pollingTimer);
        pollingTimer = null;
        window.setGPPWorkflowTimeScale?.(normalScale);
    };

    const fastForwardGpp = () => {
        const getState = window.getGPPInteriorWorkflowState;
        const setTimeScale = window.setGPPWorkflowTimeScale;
        if (typeof getState !== 'function' || typeof setTimeScale !== 'function') {
            console.warn('[gpp-shortcut] GPP debug APIs are not available.');
            return;
        }

        const state = getState();
        if (!state?.started) {
            console.warn('[gpp-shortcut] Start the GPP interior workflow first.');
            return;
        }
        if (state.workflowComplete) {
            console.info('[gpp-shortcut] GPP workflow is already complete.');
            return;
        }

        stopPolling();
        setTimeScale(fastForwardScale);
        console.info('[gpp-shortcut] Fast-forwarding GPP workflow at 20x.');
        pollingTimer = window.setInterval(() => {
            const nextState = getState();
            if (nextState?.workflowComplete) {
                stopPolling();
                console.info('[gpp-shortcut] GPP workflow complete. You can exit to test outbound dispatch.');
            }
        }, 100);
    };

    const onKeyDown = (event) => {
        if (event.key !== shortcutKey || event.repeat) return;
        const target = event.target;
        if (target?.matches?.('input, textarea, select, [contenteditable="true"]')) return;
        event.preventDefault();
        fastForwardGpp();
    };

    window.removeEventListener('keydown', window.__gppCompleteShortcutHandler);
    window.__gppCompleteShortcutHandler = onKeyDown;
    window.addEventListener('keydown', onKeyDown);
    window.__gppCompleteShortcut = {
        trigger: fastForwardGpp,
        dispose: () => {
            stopPolling();
            window.removeEventListener('keydown', onKeyDown);
            delete window.__gppCompleteShortcutHandler;
            delete window.__gppCompleteShortcut;
        },
    };
    console.info('[gpp-shortcut] Loaded. Press F8 to fast-forward the GPP interior workflow.');
})();
