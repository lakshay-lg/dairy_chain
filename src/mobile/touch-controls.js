// src/mobile/touch-controls.js
// DOM overlay of touch controls (move zone + analog joystick now; action and
// debug buttons added in later tasks). Exposes a live input state and callbacks
// that main.js wires into the existing movement + debug systems.
import { MOBILE_STYLES } from './styles.js';

const JOYSTICK_RADIUS = 55; // px of travel that maps to full deflection

function injectStyles() {
    if (document.getElementById('mobile-ui-styles')) return;
    const style = document.createElement('style');
    style.id = 'mobile-ui-styles';
    style.textContent = MOBILE_STYLES;
    document.head.appendChild(style);
}

export function createTouchControls(callbacks = {}) {
    injectStyles();

    const input = { moveX: 0, moveY: 0, magnitude: 0, run: false };
    let jumpQueued = false;
    let itemMode = false;
    let debugActive = false;
    let suspended = false;
    let runLocked = false;

    const root = document.createElement('div');
    root.id = 'mobile-ui';

    const moveZone = document.createElement('div');
    moveZone.id = 'mobile-move-zone';
    const joystick = document.createElement('div');
    joystick.id = 'mobile-joystick';
    const knob = document.createElement('div');
    knob.id = 'mobile-joystick-knob';
    joystick.appendChild(knob);
    moveZone.appendChild(joystick);
    root.appendChild(moveZone);

    // --- Action buttons (RUN toggle, JUMP one-shot) ---
    const actions = document.createElement('div');
    actions.id = 'mobile-actions';

    const makeButton = (id, label) => {
        const btn = document.createElement('button');
        btn.id = id;
        btn.className = 'mobile-btn';
        btn.type = 'button';
        btn.textContent = label;
        return btn;
    };

    const jumpBtn = makeButton('mobile-jump', 'JUMP');
    const runBtn = makeButton('mobile-run', 'RUN');
    runBtn.setAttribute('aria-label', 'Lock running on');
    runBtn.setAttribute('aria-pressed', 'false');
    actions.appendChild(jumpBtn);
    root.appendChild(actions);
    // RUN belongs to the movement cluster. Keeping it directly above the
    // fixed stick makes the left thumb controls predictable on every launch.
    root.appendChild(runBtn);

    // --- Debug toggle + transform cluster ---
    const debugBtn = makeButton('mobile-debug', '⚙'); // gear
    debugBtn.setAttribute('aria-pressed', 'false');
    // Player-facing settings live in the pause menu. Keep authoring controls out
    // of the normal Android HUD unless a developer explicitly requests them.
    debugBtn.hidden = callbacks.showDebugTools !== true;
    root.appendChild(debugBtn);

    const transform = document.createElement('div');
    transform.id = 'mobile-transform';
    const tModes = [['translate', 'T'], ['rotate', 'R'], ['scale', 'S']];
    for (const [mode, label] of tModes) {
        const b = makeButton('mobile-mode-' + mode, label);
        b.dataset.mode = mode;
        b.addEventListener('click', () => callbacks.onTransformMode?.(mode));
        transform.appendChild(b);
    }
    const printBtn = makeButton('mobile-print', 'P');
    printBtn.addEventListener('click', () => callbacks.onPrintPosition?.());
    transform.appendChild(printBtn);
    root.appendChild(transform);

    debugBtn.addEventListener('click', () => callbacks.onDebugToggle?.());

    document.body.appendChild(root);

    // --- Joystick pointer handling ---
    let activeId = null;
    let originX = 0;
    let originY = 0;

    const resetStick = () => {
        activeId = null;
        input.moveX = input.moveY = input.magnitude = 0;
        knob.style.transform = 'translate(0px, 0px)';
    };

    const updateStick = (clientX, clientY) => {
        let dx = clientX - originX;
        let dy = clientY - originY;
        const len = Math.hypot(dx, dy);
        const clamped = Math.min(len, JOYSTICK_RADIUS);
        if (len > 0) {
            dx = (dx / len) * clamped;
            dy = (dy / len) * clamped;
        }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        input.moveX = dx / JOYSTICK_RADIUS;
        input.moveY = -dy / JOYSTICK_RADIUS;
        input.magnitude = clamped / JOYSTICK_RADIUS;
    };

    moveZone.addEventListener('pointerdown', (e) => {
        if (activeId !== null) return;
        // Touching the stick hands movement fully back to the joystick: a
        // standing run-lock is cleared rather than silently stacking with it.
        if (runLocked) setRunLocked(false);
        activeId = e.pointerId;
        const bounds = joystick.getBoundingClientRect();
        originX = bounds.left + bounds.width / 2;
        originY = bounds.top + bounds.height / 2;
        updateStick(e.clientX, e.clientY);
        try { moveZone.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
    });

    moveZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== activeId) return;
        updateStick(e.clientX, e.clientY);
        e.preventDefault();
    });

    const endHandler = (e) => {
        if (e.pointerId !== activeId) return;
        try { moveZone.releasePointerCapture(e.pointerId); } catch (_) {}
        resetStick();
    };
    moveZone.addEventListener('pointerup', endHandler);
    moveZone.addEventListener('pointercancel', endHandler);

    // RUN: first activation locks sprinting on; the next turns it off. Using a
    // click keeps touch, mouse, keyboard, and assistive activation equivalent.
    const setRunLocked = (active) => {
        runLocked = Boolean(active);
        input.run = runLocked && !suspended && !(debugActive && itemMode);
        runBtn.classList.toggle('active', runLocked);
        runBtn.setAttribute('aria-pressed', String(runLocked));
        runBtn.setAttribute('aria-label', runLocked ? 'Unlock running' : 'Lock running on');
    };
    runBtn.addEventListener('click', () => setRunLocked(!runLocked));

    // JUMP: one-shot per press.
    jumpBtn.addEventListener('pointerdown', (e) => { jumpQueued = true; jumpBtn.classList.add('active'); e.preventDefault(); });
    const jumpUp = () => jumpBtn.classList.remove('active');
    jumpBtn.addEventListener('pointerup', jumpUp);
    jumpBtn.addEventListener('pointercancel', jumpUp);

    // Placeholders for controls added in later tasks (kept as no-ops so the
    // interface is stable from Task 2 onward).
    const syncGameplayControls = () => {
        // Walking remains available while inspecting normal debug panels.
        // Only item-transform mode takes ownership of the touch surface.
        const controlsHidden = suspended || (debugActive && itemMode);
        moveZone.style.display = controlsHidden ? 'none' : 'block';
        actions.style.display = controlsHidden ? 'none' : 'flex';
        runBtn.style.display = controlsHidden ? 'none' : 'flex';
        input.run = runLocked && !controlsHidden;
        if (controlsHidden) {
            resetStick();
        }
    };

    const controller = {
        input,
        consumeJump() { const j = jumpQueued; jumpQueued = false; return j; },
        _queueJump() { jumpQueued = true; },
        setDebugActive(active) {
            debugActive = active;
            debugBtn.classList.toggle('active', active);
            debugBtn.setAttribute('aria-pressed', String(active));
            if (!active) { itemMode = false; transform.style.display = 'none'; }
            syncGameplayControls();
        },
        setItemMode(active) {
            if (itemMode === active) return;
            itemMode = active;
            transform.style.display = active ? 'flex' : 'none';
            syncGameplayControls();
        },
        setSuspended(active) {
            suspended = Boolean(active);
            syncGameplayControls();
        },
        // For callers that hide the RUN button through their own CSS/state
        // (rather than setSuspended, which would also hide the joystick) —
        // otherwise a run-lock left on keeps auto-advancing the character
        // with no visible, reachable button left to turn it back off.
        setRunLocked,
        get itemMode() { return itemMode; },
        get suspended() { return suspended; },
        get runLocked() { return runLocked; },
        root, moveZone,
        destroy() {
            setRunLocked(false);
            resetStick();
            root.remove();
        },
    };
    return controller;
}
