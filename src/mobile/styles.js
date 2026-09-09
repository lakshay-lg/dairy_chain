// src/mobile/styles.js
// CSS for the mobile touch overlay, shipped as a string because the project
// has no bundler. Injected once by touch-controls.js via a <style> element.
export const MOBILE_STYLES = `
#mobile-ui {
    position: fixed; inset: 0; z-index: 200;
    pointer-events: none; touch-action: none; user-select: none;
    -webkit-user-select: none; -webkit-tap-highlight-color: transparent;
    font-family: sans-serif;
}
#mobile-ui * { -webkit-tap-highlight-color: transparent; }
#mobile-move-zone {
    position: absolute;
    left: calc(env(safe-area-inset-left, 0px) + 16px);
    bottom: calc(env(safe-area-inset-bottom, 0px) + 18px);
    width: 148px; height: 148px;
    pointer-events: auto; touch-action: none;
}
#mobile-joystick {
    position: absolute; left: 30px; top:  -95px; width: 120px; height: 120px;
    border-radius: 50%; background: rgba(255,255,255,0.10);
    border: 2px solid rgba(255,255,255,0.35); display: block;
    box-shadow: inset 0 0 24px rgba(0,0,0,.18), 0 8px 24px rgba(0,0,0,.18);
}
#mobile-joystick-knob {
    position: absolute; left: 50%; top: 50%; width: 45px; height: 45px;
    margin: -24px 0 0 -24px; border-radius: 50%;
    background: rgba(255,255,255,0.45); border: 2px solid rgba(255,255,255,0.7);
}
#mobile-actions {
    position: absolute; pointer-events: none;
    right: calc(env(safe-area-inset-right, 0px) + 24px);
    bottom: calc(env(safe-area-inset-bottom, 0px) + 135px);
    display: flex; flex-direction: column; gap: 18px; align-items: center;
}
.mobile-btn {
    pointer-events: auto; touch-action: none;
    display: flex; align-items: center; justify-content: center;
    border-radius: 50%; border: 2px solid rgba(255,255,255,0.6);
    background: rgba(0,0,0,0.35); color: #fff; font-weight: 700;
    font-size: 15px; letter-spacing: 0.5px;
}
.mobile-btn:active, .mobile-btn.active { background: rgba(255,255,255,0.35); }
#mobile-run.active {
    border-color: rgba(126, 255, 220, .95);
    background: rgba(32, 170, 139, .78);
    box-shadow: 0 0 0 5px rgba(70, 224, 190, .18), 0 8px 24px rgba(0,0,0,.24);
}
#mobile-run, #mobile-jump { width: 60px; height: 60px; }
#mobile-run {
    position: absolute;
    left: calc(env(safe-area-inset-left, 0px) + 10px);
    bottom: calc(env(safe-area-inset-bottom, 0px) + 274px);
}
// #mobile-debug {
//     position: absolute; width: 52px; height: 52px; font-size: 22px;
//     /* Keep the gear below lil-gui's collapsed "Controls" header. */
//     top: calc(env(safe-area-inset-top, 0px) + 70px);
//     right: calc(env(safe-area-inset-right, 0px) + 16px);
// }
#mobile-fps {
    position: fixed !important;
    top: calc(env(safe-area-inset-top, 0px) + 70px) !important;
    left: calc(env(safe-area-inset-left, 0px) + 12px) !important;
    z-index: 230 !important;
    transform-origin: top left !important;
}
#mobile-transform {
    position: absolute; display: none; flex-direction: column; gap: 12px;
    top: calc(env(safe-area-inset-top, 0px) + 132px);
    right: calc(env(safe-area-inset-right, 0px) + 16px);
}
#mobile-transform .mobile-btn { width: 48px; height: 48px; font-size: 18px; }
#farm-bounds-debug { display: none !important; }
/* Touch-friendly debug panels */
.lil-gui.root { --width: 320px; --widget-height: 30px; font-size: 15px; }
@media(max-height:520px) and (orientation:landscape){
    #mobile-move-zone{width:124px;height:124px;bottom:14px}
    #mobile-joystick{left:14px;top:14px;width:96px;height:96px}
    #mobile-run{bottom:150px}
    #mobile-actions{bottom:24px}
    #facility-door-prompt{top:132px!important;transform:none!important}
}
`;
