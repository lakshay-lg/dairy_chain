// src/mobile/device.js
// Device detection + resolution helpers for the touch/mobile build.
// Pure helpers: importing this on desktop does nothing until a function is called.

export function isTouchDevice() {
    if (typeof window === 'undefined') return false;
    const coarse = typeof window.matchMedia === 'function'
        && window.matchMedia('(pointer: coarse)').matches;
    const maxTouch = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
    return coarse || maxTouch || 'ontouchstart' in window;
}

// Cap the device pixel ratio so high-DPI Android screens don't render at a
// crippling native resolution. `scale` is the debug Render-Scale multiplier.
export function clampPixelRatio(renderer, scale = 1) {
    const dpr = window.devicePixelRatio || 1;
    const capped = Math.min(dpr, 2);
    const finalRatio = Math.min(Math.max(capped * scale, 0.5), 3);
    renderer.setPixelRatio(finalRatio);
    return finalRatio;
}

// Subscribe to every event that can change the drawable viewport on mobile
// (rotation, browser-chrome show/hide). Returns an unsubscribe function.
export function onViewportChange(callback) {
    const handler = () => callback();
    window.addEventListener('resize', handler);
    window.addEventListener('orientationchange', handler);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', handler);
    return () => {
        window.removeEventListener('resize', handler);
        window.removeEventListener('orientationchange', handler);
        if (window.visualViewport) window.visualViewport.removeEventListener('resize', handler);
    };
}
