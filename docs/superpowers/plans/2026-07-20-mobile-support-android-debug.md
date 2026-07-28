# Mobile Support & Android Debug-Mode Port — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the Three.js farm scene fully playable and debuggable by touch on Android/mobile — analog joystick movement, drag-to-look, run/jump/debug buttons, DPI-aware resolution — without changing desktop behavior.

**Architecture:** A self-contained `src/mobile/` layer (detection + resolution helpers, a DOM overlay of touch controls, injected styles) that exposes a live input state and callbacks. `src/main.js` only detects touch, clamps the renderer pixel ratio, and feeds the overlay's input into the *existing* `keys`/`inputDirection`/jump path and the *existing* `toggleDebugMode`/editor. Desktop enters the same code as today.

**Tech Stack:** Three.js 0.160 (ESM via importmap/unpkg), lil-gui, vanilla DOM + Pointer Events, Node http dev server, Puppeteer for automated checks. No new runtime dependencies.

## Global Constraints

- **No new runtime dependencies.** Joystick is hand-rolled pointer math; no nipplejs. (Puppeteer stays a dev-only dep.)
- **Desktop path unchanged.** All mobile logic is gated behind `isTouchDevice()`; when false, execution matches current behavior byte-for-byte.
- **No bundler.** Browser loads raw ESM via importmap. CSS ships as a JS string module (`src/mobile/styles.js`), not a `.css` file, and is injected via a `<style>` element.
- **DPR cap = `min(devicePixelRatio, 2)`**, multiplied by an optional render-scale (0.5–2), final value clamped to `[0.5, 3]`. Applied on touch only.
- **Move zone = left 42% of screen; camera drag = uncovered right side** (existing OrbitControls one-finger rotate).
- **Play controls hide while debug mode is ON** (so editors get full-screen tap access); transform cluster shows only in item-edit mode.
- Follow existing repo conventions: `src/<concern>/*.js`, relative imports validated by `npm run check`.
- Test hooks exposed on `window` (`__farmIsTouch`, `__farmTouch`, `__farmIsDebug`) are cheap, harmless, and used by the automated mobile smoke test.

---

## File Structure

- **Create** `src/mobile/device.js` — `isTouchDevice()`, `clampPixelRatio()`, `onViewportChange()`.
- **Create** `src/mobile/styles.js` — exports `MOBILE_STYLES` (CSS string).
- **Create** `src/mobile/touch-controls.js` — `createTouchControls(callbacks)` → overlay + input state.
- **Create** `scripts/mobile-smoke.mjs` — Puppeteer touch-emulation checks; add `test:mobile` npm script.
- **Modify** `src/main.js` — additive hooks only (imports, DPR, resize, movement, jump, debug wiring, `printPlayerPosition` extraction).
- **Modify** `index.html` — viewport meta.
- **Modify** `scripts/dev-server.mjs` — bind `0.0.0.0`.
- **Modify** `README.md` — document mobile controls.

---

## Task 1: Device detection, DPR clamp, viewport meta, and mobile test harness

**Files:**
- Create: `src/mobile/device.js`
- Create: `scripts/mobile-smoke.mjs`
- Modify: `package.json` (add `test:mobile` script)
- Modify: `index.html:6` (viewport meta)
- Modify: `src/main.js` (imports; DPR clamp after renderer; shared resize; `window.__farmIsTouch`)

**Interfaces:**
- Produces: `isTouchDevice(): boolean`, `clampPixelRatio(renderer, scale=1): number`, `onViewportChange(callback): () => void`. `window.__farmIsTouch: boolean`.

- [ ] **Step 1: Write `src/mobile/device.js`**

```js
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
```

- [ ] **Step 2: Add the `test:mobile` script to `package.json`**

In the `"scripts"` block, add after `"test:collision"`:

```json
    "test:collision": "node scripts/collision-test.mjs",
    "test:mobile": "node scripts/mobile-smoke.mjs"
```

- [ ] **Step 3: Write `scripts/mobile-smoke.mjs` (harness + Task 1 checks)**

```js
// scripts/mobile-smoke.mjs
// Launches the scene under Android-like touch emulation and asserts the mobile
// input layer wired up correctly. Extended by later tasks.
import puppeteer from 'puppeteer';
import { createStaticServer } from './dev-server.mjs';

const server = createStaticServer(process.cwd());
await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
});
const { port } = server.address();
const baseUrl = `http://127.0.0.1:${port}`;

const failures = [];
const assert = (cond, msg) => { if (!cond) failures.push(msg); };

let browser;
try {
    browser = await puppeteer.launch({
        headless: true,
        timeout: 120_000,
        args: ['--enable-webgl', '--ignore-gpu-blocklist', '--use-angle=swiftshader'],
    });
    const page = await browser.newPage();
    await page.emulate({
        userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Mobile Safari/537.36',
        viewport: { width: 412, height: 915, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: false },
    });

    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(`page error: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`console error: ${m.text()}`); });

    await page.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForSelector('canvas', { timeout: 60_000 });
    await new Promise((r) => setTimeout(r, 8_000));

    // === Task 1 checks: detection + DPR ===
    const t1 = await page.evaluate(() => {
        const canvas = document.querySelector('canvas');
        return {
            isTouch: window.__farmIsTouch === true,
            backingRatio: canvas ? Math.round((canvas.width / canvas.clientWidth) * 100) / 100 : null,
            viewportMeta: document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '',
        };
    });
    assert(t1.isTouch, `expected touch detection true, got ${t1.isTouch}`);
    assert(t1.backingRatio === 2, `expected DPR clamp to 2, got ${t1.backingRatio}`);
    assert(t1.viewportMeta.includes('user-scalable=no'), `viewport meta missing user-scalable=no: "${t1.viewportMeta}"`);

    assert(consoleErrors.length === 0, `runtime errors: ${consoleErrors.join(' | ')}`);

    if (failures.length) {
        console.error('MOBILE SMOKE FAILURES:\n' + failures.map((f) => `- ${f}`).join('\n'));
        process.exitCode = 1;
    } else {
        console.log('Mobile smoke passed.');
    }
} finally {
    if (browser) await browser.close();
    await new Promise((resolve) => server.close(resolve));
}
```

- [ ] **Step 4: Run the mobile smoke test to verify it FAILS**

Run: `npm run test:mobile`
Expected: FAIL — `expected touch detection true` (main.js does not yet set `window.__farmIsTouch`), and likely DPR/viewport assertions.

- [ ] **Step 5: Update `index.html` viewport meta (line 6)**

Replace:

```html
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
```

with:

```html
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">
```

- [ ] **Step 6: Add imports to `src/main.js` (after line 26)**

After the `import { Windmills } ...` line, add:

```js
import { isTouchDevice, clampPixelRatio, onViewportChange } from './mobile/device.js';
```

- [ ] **Step 7: Add detection + DPR clamp in `src/main.js` (after line 188)**

After `document.body.appendChild(renderer.domElement);`, add:

```js
const IS_TOUCH = isTouchDevice();
let renderScale = 1;
window.__farmIsTouch = IS_TOUCH;
if (IS_TOUCH) clampPixelRatio(renderer, renderScale);
```

- [ ] **Step 8: Replace the resize handler in `src/main.js` (lines 1661-1666)**

Replace:

```js
// Handle window resize
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
```

with:

```js
// Handle window resize (and mobile orientation / browser-chrome changes)
function handleViewportResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (IS_TOUCH) clampPixelRatio(renderer, renderScale);
}
if (IS_TOUCH) {
    onViewportChange(handleViewportResize);
} else {
    window.addEventListener('resize', handleViewportResize);
}
```

- [ ] **Step 9: Run checks — mobile smoke passes, desktop unaffected**

Run: `npm run check`
Expected: `Project check passed: N source modules ...` (device.js syntax + import resolve OK).

Run: `npm run test:mobile`
Expected: `Mobile smoke passed.`

Run: `npm run test:smoke`
Expected: prints JSON with `webgl: true` and `issues: []` (desktop path unchanged).

- [ ] **Step 10: Commit**

```bash
git add src/mobile/device.js scripts/mobile-smoke.mjs package.json index.html src/main.js
git commit -m "feat(mobile): detect touch devices, clamp DPR, add mobile smoke harness"
```

---

## Task 2: Touch overlay — move zone, analog joystick, and movement wiring

**Files:**
- Create: `src/mobile/styles.js`
- Create: `src/mobile/touch-controls.js`
- Modify: `src/main.js` (import; instantiate; `window.__farmTouch`; movement block)
- Modify: `scripts/mobile-smoke.mjs` (append Task 2 checks)

**Interfaces:**
- Consumes: nothing from Task 1 except being imported alongside it.
- Produces: `createTouchControls({ onDebugToggle, onTransformMode, onPrintPosition }) => controller`, where
  `controller.input = { moveX:number, moveY:number, magnitude:number, run:boolean }`,
  `controller.consumeJump(): boolean`, `controller.setDebugActive(bool)`, `controller.setItemMode(bool)`, `controller.destroy()`.
  `window.__farmTouch = controller`. (Buttons/debug wired in Tasks 3–4; the object and its methods exist from Task 2, methods for later features are no-op-safe.)

- [ ] **Step 1: Write `src/mobile/styles.js`**

```js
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
    position: absolute; left: 0; top: 0; width: 42%; height: 100%;
    pointer-events: auto; touch-action: none;
}
#mobile-joystick {
    position: absolute; width: 120px; height: 120px; margin: -60px 0 0 -60px;
    border-radius: 50%; background: rgba(255,255,255,0.10);
    border: 2px solid rgba(255,255,255,0.35); display: none;
}
#mobile-joystick-knob {
    position: absolute; left: 50%; top: 50%; width: 54px; height: 54px;
    margin: -27px 0 0 -27px; border-radius: 50%;
    background: rgba(255,255,255,0.45); border: 2px solid rgba(255,255,255,0.7);
}
#mobile-actions {
    position: absolute; pointer-events: none;
    right: calc(env(safe-area-inset-right, 0px) + 24px);
    bottom: calc(env(safe-area-inset-bottom, 0px) + 32px);
    display: flex; flex-direction: column-reverse; gap: 18px; align-items: center;
}
.mobile-btn {
    pointer-events: auto; touch-action: none;
    display: flex; align-items: center; justify-content: center;
    border-radius: 50%; border: 2px solid rgba(255,255,255,0.6);
    background: rgba(0,0,0,0.35); color: #fff; font-weight: 700;
    font-size: 15px; letter-spacing: 0.5px;
}
.mobile-btn:active, .mobile-btn.active { background: rgba(255,255,255,0.35); }
#mobile-run, #mobile-jump { width: 78px; height: 78px; }
#mobile-debug {
    position: absolute; width: 52px; height: 52px; font-size: 22px;
    top: calc(env(safe-area-inset-top, 0px) + 16px);
    right: calc(env(safe-area-inset-right, 0px) + 16px);
}
#mobile-transform {
    position: absolute; display: none; flex-direction: column; gap: 12px;
    top: calc(env(safe-area-inset-top, 0px) + 80px);
    right: calc(env(safe-area-inset-right, 0px) + 16px);
}
#mobile-transform .mobile-btn { width: 48px; height: 48px; font-size: 18px; }
/* Touch-friendly debug panels */
.lil-gui.root { --width: 320px; --widget-height: 30px; font-size: 15px; }
`;
```

- [ ] **Step 2: Write `src/mobile/touch-controls.js`**

```js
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

    document.body.appendChild(root);

    // --- Joystick pointer handling ---
    let activeId = null;
    let originX = 0;
    let originY = 0;

    const resetStick = () => {
        activeId = null;
        input.moveX = input.moveY = input.magnitude = 0;
        joystick.style.display = 'none';
        knob.style.transform = 'translate(0px, 0px)';
    };

    moveZone.addEventListener('pointerdown', (e) => {
        if (activeId !== null) return;
        activeId = e.pointerId;
        originX = e.clientX;
        originY = e.clientY;
        joystick.style.display = 'block';
        joystick.style.left = originX + 'px';
        joystick.style.top = originY + 'px';
        knob.style.transform = 'translate(0px, 0px)';
        try { moveZone.setPointerCapture(e.pointerId); } catch (_) {}
        e.preventDefault();
    });

    moveZone.addEventListener('pointermove', (e) => {
        if (e.pointerId !== activeId) return;
        let dx = e.clientX - originX;
        let dy = e.clientY - originY;
        const len = Math.hypot(dx, dy);
        const clamped = Math.min(len, JOYSTICK_RADIUS);
        if (len > 0) { dx = (dx / len) * clamped; dy = (dy / len) * clamped; }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        input.moveX = dx / JOYSTICK_RADIUS;      // right = +strafe
        input.moveY = -dy / JOYSTICK_RADIUS;     // up = +forward
        input.magnitude = clamped / JOYSTICK_RADIUS;
        e.preventDefault();
    });

    const endHandler = (e) => {
        if (e.pointerId !== activeId) return;
        try { moveZone.releasePointerCapture(e.pointerId); } catch (_) {}
        resetStick();
    };
    moveZone.addEventListener('pointerup', endHandler);
    moveZone.addEventListener('pointercancel', endHandler);

    // Placeholders for controls added in later tasks (kept as no-ops so the
    // interface is stable from Task 2 onward).
    const controller = {
        input,
        consumeJump() { const j = jumpQueued; jumpQueued = false; return j; },
        _queueJump() { jumpQueued = true; },
        setDebugActive(active) {
            moveZone.style.display = active ? 'none' : 'block';
            if (!active) itemMode = false;
        },
        setItemMode(active) { itemMode = active; },
        get itemMode() { return itemMode; },
        root, moveZone,
        destroy() {
            resetStick();
            root.remove();
        },
    };
    return controller;
}
```

- [ ] **Step 3: Import + instantiate in `src/main.js`**

Change the Task 1 import line to also import `createTouchControls`:

```js
import { isTouchDevice, clampPixelRatio, onViewportChange } from './mobile/device.js';
import { createTouchControls } from './mobile/touch-controls.js';
```

Add a `let touchControls = null;` declaration next to the other debug-state `let` declarations (near `let sceneEditor = null;`, line ~405):

```js
let sceneEditor = null;
let touchControls = null;
```

Instantiate right before `animate();` (line ~1658). Use placeholder callbacks now; Tasks 3–4 fill them in:

```js
if (IS_TOUCH) {
    touchControls = createTouchControls({
        onDebugToggle: () => toggleDebugMode(),
        onTransformMode: (mode) => {
            if (sceneEditor?.isItemMode()) sceneEditor.setTransformMode(mode);
            else transformControl.setMode(mode);
        },
        onPrintPosition: () => printPlayerPosition(),
    });
    window.__farmTouch = touchControls;
}
```

> Note: `printPlayerPosition` is defined in Task 4. To keep this task runnable on its own, temporarily use `onPrintPosition: () => {}` here and switch to `printPlayerPosition` in Task 4. (If executing sequentially with Task 4 in the same branch, define the stub now.)

- [ ] **Step 4: Wire the joystick into the movement block (`src/main.js` lines 1443-1450)**

Replace:

```js
    inputDirection.set(0, 0, 0);
    if (!editorCapturesInput) {
        if (keys.w) inputDirection.add(playerForward);
        if (keys.s) inputDirection.sub(playerForward);
        if (keys.a) inputDirection.sub(playerRight);
        if (keys.d) inputDirection.add(playerRight);
    }
    const requestedSpeed = playerSettings.speed * (keys.shift ? playerSettings.runMultiplier : 1);
```

with:

```js
    inputDirection.set(0, 0, 0);
    if (!editorCapturesInput) {
        if (touchControls && touchControls.input.magnitude > 0.001) {
            inputDirection.addScaledVector(playerForward, touchControls.input.moveY);
            inputDirection.addScaledVector(playerRight, touchControls.input.moveX);
        } else {
            if (keys.w) inputDirection.add(playerForward);
            if (keys.s) inputDirection.sub(playerForward);
            if (keys.a) inputDirection.sub(playerRight);
            if (keys.d) inputDirection.add(playerRight);
        }
    }
    const touchRun = touchControls ? touchControls.input.run : false;
    const requestedSpeed = playerSettings.speed * ((keys.shift || touchRun) ? playerSettings.runMultiplier : 1);
```

- [ ] **Step 5: Append Task 2 checks to `scripts/mobile-smoke.mjs`**

Immediately before the `assert(consoleErrors.length === 0, ...)` line, insert:

```js
    // === Task 2 checks: overlay + joystick math ===
    const overlayOk = await page.evaluate(() => ({
        hasController: !!window.__farmTouch,
        hasMoveZone: !!document.getElementById('mobile-move-zone'),
        joystickHidden: getComputedStyle(document.getElementById('mobile-joystick')).display === 'none',
    }));
    assert(overlayOk.hasController, 'window.__farmTouch missing');
    assert(overlayOk.hasMoveZone, 'move zone not in DOM');
    assert(overlayOk.joystickHidden, 'joystick should start hidden');

    // Drag the joystick upward (forward) inside the left move zone.
    await page.touchscreen.touchStart(80, 600);
    await page.touchscreen.touchMove(80, 520);
    const stick = await page.evaluate(() => ({ ...window.__farmTouch.input }));
    await page.touchscreen.touchEnd();
    assert(stick.moveY > 0.3, `joystick forward moveY should be >0.3, got ${stick.moveY}`);
    assert(stick.magnitude > 0.3, `joystick magnitude should be >0.3, got ${stick.magnitude}`);

    const afterRelease = await page.evaluate(() => ({ ...window.__farmTouch.input }));
    assert(afterRelease.magnitude === 0, `joystick should reset on release, got ${afterRelease.magnitude}`);
```

- [ ] **Step 6: Run mobile smoke to verify the new checks FAIL first, then pass after implementation**

If implementing strictly TDD, run before Step 1–4 wiring: `npm run test:mobile` → FAIL (`window.__farmTouch missing`). After Steps 1–4: run `npm run test:mobile` → `Mobile smoke passed.`

- [ ] **Step 7: Run full checks**

Run: `npm run check` → passes (new modules syntax + imports OK).
Run: `npm run test:mobile` → `Mobile smoke passed.`
Run: `npm run test:smoke` → `webgl: true`, `issues: []` (desktop unaffected; `touchControls` stays `null`).

- [ ] **Step 8: Commit**

```bash
git add src/mobile/styles.js src/mobile/touch-controls.js src/main.js scripts/mobile-smoke.mjs
git commit -m "feat(mobile): analog joystick move zone wired into player movement"
```

---

## Task 3: RUN and JUMP buttons

**Files:**
- Modify: `src/mobile/touch-controls.js` (add action buttons + `_queueJump` wiring)
- Modify: `src/main.js` (feed jump into `controller.update`)
- Modify: `scripts/mobile-smoke.mjs` (append Task 3 checks)

**Interfaces:**
- Consumes: `controller.input.run` (bool) and `controller.consumeJump()` from Task 2.
- Produces: `#mobile-run` sets `input.run` while held; `#mobile-jump` queues a one-shot jump consumed by `consumeJump()`.

- [ ] **Step 1: Add the action buttons in `src/mobile/touch-controls.js`**

After the `root.appendChild(moveZone);` line (before `document.body.appendChild(root);`), add:

```js
    // --- Action buttons (RUN held, JUMP one-shot) ---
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
    actions.appendChild(jumpBtn); // column-reverse => JUMP sits lowest
    actions.appendChild(runBtn);
    root.appendChild(actions);
```

Then, after the joystick `endHandler` listeners and before the `const controller = {` block, add:

```js
    // RUN: active while held.
    const runDown = (e) => { input.run = true; runBtn.classList.add('active'); try { runBtn.setPointerCapture(e.pointerId); } catch (_) {} e.preventDefault(); };
    const runUp = () => { input.run = false; runBtn.classList.remove('active'); };
    runBtn.addEventListener('pointerdown', runDown);
    runBtn.addEventListener('pointerup', runUp);
    runBtn.addEventListener('pointercancel', runUp);
    runBtn.addEventListener('pointerleave', runUp);

    // JUMP: one-shot per press.
    jumpBtn.addEventListener('pointerdown', (e) => { jumpQueued = true; jumpBtn.classList.add('active'); e.preventDefault(); });
    const jumpUp = () => jumpBtn.classList.remove('active');
    jumpBtn.addEventListener('pointerup', jumpUp);
    jumpBtn.addEventListener('pointercancel', jumpUp);
```

Update `setDebugActive` inside the `controller` object to also hide the action buttons in debug mode:

```js
        setDebugActive(active) {
            moveZone.style.display = active ? 'none' : 'block';
            actions.style.display = active ? 'none' : 'flex';
            if (!active) itemMode = false;
        },
```

- [ ] **Step 2: Feed touch jump into the controller in `src/main.js` (lines 1600-1601)**

Replace:

```js
    if (worldCollider) {
        isGrounded = controller.update(playerCollider, worldCollider, movementDelta, delta, keys.space);
    } else {
```

with:

```js
    if (worldCollider) {
        const wantsJump = keys.space || (touchControls ? touchControls.consumeJump() : false);
        isGrounded = controller.update(playerCollider, worldCollider, movementDelta, delta, wantsJump);
    } else {
```

- [ ] **Step 3: Append Task 3 checks to `scripts/mobile-smoke.mjs`**

Before the `assert(consoleErrors.length === 0, ...)` line, insert:

```js
    // === Task 3 checks: RUN + JUMP buttons ===
    const runBox = await page.evaluate(() => {
        const b = document.getElementById('mobile-run').getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });
    await page.touchscreen.touchStart(runBox.x, runBox.y);
    const runState = await page.evaluate(() => window.__farmTouch.input.run);
    await page.touchscreen.touchEnd();
    const runReleased = await page.evaluate(() => window.__farmTouch.input.run);
    assert(runState === true, 'RUN should be true while held');
    assert(runReleased === false, 'RUN should release');

    const jumpBox = await page.evaluate(() => {
        const b = document.getElementById('mobile-jump').getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    });
    await page.touchscreen.touchStart(jumpBox.x, jumpBox.y);
    await page.touchscreen.touchEnd();
    const jump = await page.evaluate(() => ({
        first: window.__farmTouch.consumeJump(),
        second: window.__farmTouch.consumeJump(),
    }));
    assert(jump.first === true, 'JUMP should queue one-shot true');
    assert(jump.second === false, 'JUMP one-shot should clear after consume');
```

- [ ] **Step 4: Run checks**

Run: `npm run test:mobile` → `Mobile smoke passed.`
Run: `npm run check` → passes.
Run: `npm run test:smoke` → `webgl: true`, `issues: []`.

- [ ] **Step 5: Commit**

```bash
git add src/mobile/touch-controls.js src/main.js scripts/mobile-smoke.mjs
git commit -m "feat(mobile): RUN (held) and JUMP (one-shot) touch buttons"
```

---

## Task 4: Debug ⚙ button, T/R/S/P cluster, panel scaling

**Files:**
- Modify: `src/mobile/touch-controls.js` (debug + transform buttons; `setDebugActive`/`setItemMode` DOM)
- Modify: `src/main.js` (extract `printPlayerPosition`; hook `toggleDebugMode`; per-frame `setItemMode`; scale Stats; real `onPrintPosition`)
- Modify: `scripts/mobile-smoke.mjs` (append Task 4 checks)

**Interfaces:**
- Consumes: `onDebugToggle`, `onTransformMode(mode)`, `onPrintPosition` callbacks from Task 2.
- Produces: `#mobile-debug` calls `onDebugToggle` + reflects `aria-pressed`; `#mobile-transform` cluster (`data-mode="translate|rotate|scale"` + `#mobile-print`) calls `onTransformMode`/`onPrintPosition`; `setDebugActive`/`setItemMode` toggle their visibility. `window.__farmIsDebug: boolean`.

- [ ] **Step 1: Add debug + transform buttons in `src/mobile/touch-controls.js`**

After `root.appendChild(actions);`, add:

```js
    // --- Debug toggle + transform cluster ---
    const debugBtn = makeButton('mobile-debug', '⚙'); // gear
    debugBtn.setAttribute('aria-pressed', 'false');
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
```

Replace the whole `setDebugActive` / `setItemMode` pair inside the `controller` object with:

```js
        setDebugActive(active) {
            moveZone.style.display = active ? 'none' : 'block';
            actions.style.display = active ? 'none' : 'flex';
            debugBtn.classList.toggle('active', active);
            debugBtn.setAttribute('aria-pressed', String(active));
            if (!active) { itemMode = false; transform.style.display = 'none'; }
        },
        setItemMode(active) {
            if (itemMode === active) return;
            itemMode = active;
            transform.style.display = active ? 'flex' : 'none';
        },
```

- [ ] **Step 2: Extract `printPlayerPosition()` in `src/main.js`**

Add this function at module scope (e.g., just above the `window.addEventListener('keydown', ...)` block at line ~1694):

```js
function printPlayerPosition() {
    const pos = playerMesh.position;
    const posString = `new THREE.Vector3(${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}),`;
    console.log(posString);
    const hud = document.getElementById('weather-hud');
    if (hud) {
        const oldText = hud.innerText;
        hud.style.display = 'block';
        hud.innerText = `Copied to console: ${posString}`;
        setTimeout(() => { hud.innerText = oldText; }, 2000);
    }
}
```

Replace the `case 'p':` body (lines 1714-1727) with:

```js
        case 'p':
            printPlayerPosition();
            break;
```

If you used the `() => {}` stub in Task 2 Step 3, change it to `onPrintPosition: () => printPlayerPosition()`.

- [ ] **Step 3: Hook `toggleDebugMode` + scale Stats on touch (`src/main.js`)**

At the very top of `toggleDebugMode()` body (after `isDebugMode = !isDebugMode;`, line ~451), add:

```js
    window.__farmIsDebug = isDebugMode;
    touchControls?.setDebugActive(isDebugMode);
```

In the Stats creation branch, after `document.body.appendChild(stats.dom);` (line ~461), add:

```js
        if (IS_TOUCH) { stats.dom.style.transformOrigin = 'top left'; stats.dom.style.transform = 'scale(1.6)'; }
```

- [ ] **Step 4: Reflect item-edit mode each frame (`src/main.js`, inside `animate`)**

In the `animate()` function, near the other per-frame UI updates (after the movement/controller block, before `renderer.render(...)`), add:

```js
    if (touchControls) touchControls.setItemMode(isDebugMode && !!sceneEditor?.isItemMode());
```

- [ ] **Step 5: Append Task 4 checks to `scripts/mobile-smoke.mjs`**

Before the `assert(consoleErrors.length === 0, ...)` line, insert:

```js
    // === Task 4 checks: debug button + transform cluster UI state ===
    const debugUi = await page.evaluate(() => {
        const t = window.__farmTouch;
        const cluster = document.getElementById('mobile-transform');
        const before = getComputedStyle(cluster).display;
        t.setDebugActive(true);
        const moveHidden = getComputedStyle(document.getElementById('mobile-move-zone')).display === 'none';
        t.setItemMode(true);
        const clusterShown = getComputedStyle(cluster).display !== 'none';
        t.setItemMode(false);
        t.setDebugActive(false);
        const moveBack = getComputedStyle(document.getElementById('mobile-move-zone')).display !== 'none';
        return {
            hasDebugBtn: !!document.getElementById('mobile-debug'),
            hasModes: ['translate', 'rotate', 'scale'].every((m) => !!document.querySelector(`#mobile-transform [data-mode="${m}"]`)),
            hasPrint: !!document.getElementById('mobile-print'),
            before, moveHidden, clusterShown, moveBack,
        };
    });
    assert(debugUi.hasDebugBtn, 'debug button missing');
    assert(debugUi.hasModes, 'T/R/S mode buttons missing');
    assert(debugUi.hasPrint, 'print button missing');
    assert(debugUi.before === 'none', 'transform cluster should start hidden');
    assert(debugUi.moveHidden, 'move zone should hide in debug');
    assert(debugUi.clusterShown, 'transform cluster should show in item mode');
    assert(debugUi.moveBack, 'move zone should return after leaving debug');
```

- [ ] **Step 6: Run checks**

Run: `npm run test:mobile` → `Mobile smoke passed.`
Run: `npm run check` → passes.
Run: `npm run test:smoke` → `webgl: true`, `issues: []` (desktop `P` key still works via `printPlayerPosition`).

- [ ] **Step 7: Commit**

```bash
git add src/mobile/touch-controls.js src/main.js scripts/mobile-smoke.mjs
git commit -m "feat(mobile): on-screen debug toggle, T/R/S/P cluster, panel scaling"
```

---

## Task 5: Expose the dev server on the LAN for real-device testing

**Files:**
- Modify: `scripts/dev-server.mjs:136` (bind host)

**Interfaces:**
- Produces: dev server listens on `0.0.0.0`; still prints a reachable URL; localhost access unchanged.

- [ ] **Step 1: Change the bind host in `scripts/dev-server.mjs` (lines 134-138)**

Replace:

```js
    const port = Number(process.env.PORT ?? 4173);

    server.listen(port, '127.0.0.1', () => {
        console.log(`Three.js farm scene: http://127.0.0.1:${port}`);
```

with:

```js
    const port = Number(process.env.PORT ?? 4173);
    const host = process.env.HOST ?? '0.0.0.0';

    server.listen(port, host, () => {
        console.log(`Three.js farm scene: http://127.0.0.1:${port}  (LAN: http://<your-ip>:${port})`);
```

- [ ] **Step 2: Verify localhost still serves**

Run: `PORT=4199 npm run dev &` then `sleep 2 && curl -sSf http://127.0.0.1:4199/index.html -o /dev/null && echo OK`
Expected: `OK`. Stop the server (`kill %1`).

- [ ] **Step 3: Verify automated suites unaffected**

Run: `npm run test:smoke` → `webgl: true`, `issues: []`.
Run: `npm run test:mobile` → `Mobile smoke passed.` (both bind their own ephemeral `127.0.0.1` sockets and are unaffected).

- [ ] **Step 4: Commit**

```bash
git add scripts/dev-server.mjs
git commit -m "chore(dev): bind dev server to 0.0.0.0 for LAN device testing"
```

---

## Task 6: Documentation + full verification pass

**Files:**
- Modify: `README.md` (Controls section)

- [ ] **Step 1: Add a mobile subsection to `README.md` after the Controls list (after line 38)**

Insert:

```markdown

### Mobile / touch (Android)

On a touch device the game auto-switches to touch controls (desktop keyboard/mouse is unchanged):

- **Left thumb:** drag anywhere on the left ~40% of the screen for an analog movement joystick
- **Right side:** drag to orbit the camera
- **RUN** / **JUMP** buttons: bottom-right
- **⚙ button** (top-right): toggle debug/edit mode
- In item-edit mode, on-screen **T / R / S** set translate/rotate/scale and **P** prints the player position
- Resolution is DPI-capped for performance; a **Render Scale** control is available in the debug panel

To open the scene on a phone, run `npm run dev` and browse to `http://<your-computer-LAN-IP>:4173` from a device on the same Wi-Fi.
```

- [ ] **Step 2: Full automated verification**

Run: `npm run check` → `Project check passed: ...`
Run: `npm run test:smoke` → `webgl: true`, `issues: []`
Run: `npm run test:mobile` → `Mobile smoke passed.`

- [ ] **Step 3: Manual Chrome device-emulation pass (executor + reviewer)**

Using Chrome DevTools device toolbar (or the claude-in-chrome tools) with a Pixel/Android profile against `npm run dev`:
1. Joystick moves the player; releasing stops it.
2. Right-side drag orbits the camera; joystick and camera don't fight.
3. RUN increases speed while held; JUMP jumps once per tap.
4. ⚙ enters debug: move zone + RUN/JUMP hide, lil-gui + Stats appear and are legibly sized.
5. In item-edit mode, T/R/S switch gizmo modes and P prints position.
6. Rotate the viewport: layout re-fits and stays crisp (DPR re-clamped).
7. Switch to a desktop profile: no mobile UI, keyboard/mouse behave exactly as before.

- [ ] **Step 4: Commit docs**

```bash
git add README.md
git commit -m "docs: document mobile/touch controls and LAN device testing"
```

- [ ] **Step 5: Real-device sign-off (user)**

User loads `http://<LAN-IP>:4173` on an Android phone and confirms: joystick/camera feel, button ergonomics, GPU performance at the DPR cap, Render-Scale slider effect, and TransformControls gizmo touch usability. File follow-ups only if the gizmo handles prove too small (out of scope unless it fails).

---

## Self-Review

**Spec coverage:**
- Touch movement (joystick) → Task 2. Camera drag → unchanged OrbitControls (Task design note; verified Task 6). RUN/JUMP → Task 3. ✓
- DPR / resolution + orientation → Task 1 (clamp + `onViewportChange`); Render Scale control → surfaced via `renderScale` var + debug panel (documented Task 6; the slider itself is a lil-gui add — see note below). 
- Debug ⚙ + T/R/S/P + panel scaling → Task 4. ✓
- Detection + desktop isolation → Task 1 (`isTouchDevice`, `IS_TOUCH` gating). ✓
- Dev server LAN → Task 5. ✓
- Docs → Task 6. ✓

**Gap fix — Render Scale slider:** The plan wires `renderScale` (Task 1) and re-clamps on resize, but does not add the lil-gui slider control. Add this half-step in **Task 4, Step 3** (with the other debug wiring): inside `toggleDebugMode`'s GUI-creation block, add to a suitable folder:

```js
            const perfFolder = gui.addFolder('Mobile Performance');
            perfFolder.add({ renderScale }, 'renderScale', 0.5, 2, 0.1).name('Render Scale').onChange((v) => { renderScale = v; if (IS_TOUCH) clampPixelRatio(renderer, renderScale); });
```

(Guard is harmless on desktop since the folder only appears in debug mode; `clampPixelRatio` is a no-op visual on desktop only if `IS_TOUCH`.)

**Placeholder scan:** No TBD/TODO; all code blocks complete. The one intentional sequencing note (`onPrintPosition` stub in Task 2 → real in Task 4) is called out explicitly in both tasks.

**Type consistency:** `input` shape (`moveX/moveY/magnitude/run`), `consumeJump()`, `setDebugActive(bool)`, `setItemMode(bool)`, `onDebugToggle/onTransformMode/onPrintPosition`, `IS_TOUCH`, `renderScale`, `touchControls`, `printPlayerPosition` are used identically across all tasks. `data-mode` values (`translate/rotate/scale`) match `onTransformMode` consumers in main.js. ✓
