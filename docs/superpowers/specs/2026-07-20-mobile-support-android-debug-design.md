# Mobile Support & Android Debug-Mode Port — Design

**Date:** 2026-07-20
**Status:** Approved (design), pending implementation plan
**Scope:** Make the Three.js farm scene playable on touch devices (Android/mobile) and port debug/edit mode to touch, including resolution (DPR) and touch-input adjustments. Desktop keyboard/mouse behavior is left unchanged.

## Goal

Today the app is keyboard+mouse only: movement reads a `keys` object populated by `keydown`/`keyup` (`src/main.js:373-396`), and camera uses `OrbitControls` on `renderer.domElement`. Debug/edit mode is entered with `Shift+G` and drives a `lil-gui` panel, a `Stats` panel, and the road/river/scene editors, with `T`/`R`/`S`/`P` keyboard shortcuts. None of this is reachable on a phone.

This project adds a self-contained mobile input + UI layer that:

1. Lets a player move (analog joystick), look (camera drag), run, and jump entirely by touch.
2. Renders at an appropriate, performance-safe resolution on high-DPI Android screens and adapts to orientation changes.
3. Exposes debug/edit mode on touch via an on-screen button, with on-screen replacements for the `T`/`R`/`S`/`P` shortcuts and touch-friendly panel sizing.
4. Changes **nothing** on desktop — the existing keyboard/mouse code path is entered by the same code as today.

## Non-Goals (YAGNI)

- No gamepad support, no gyroscope/tilt controls, no haptics.
- No new third-party runtime dependencies (no nipplejs); the joystick is hand-rolled pointer math.
- No rewrite of the physics/`PlayerMotion`/camera systems — we only feed the existing input path.
- No redesign of the editors' authoring logic (they already use unified pointer events).
- No PWA/installable/offline packaging.

## Chosen Approach

**Isolated `src/mobile/` module + thin hooks in `main.js`** (Approach A of three considered; B = inline into main.js, rejected for bloating the 2826-line file; C = joystick library, rejected to stay dependency-light). This matches the repo's folder-per-concern convention (`core/`, `editor/`, `systems/`) and keeps desktop paths literally unchanged.

## Architecture

### New files
```
src/mobile/
  device.js         # detection + resolution helpers (pure, no DOM overlay)
  touch-controls.js # DOM overlay: move zone/joystick, action buttons, debug + T/R/S/P buttons
  mobile.css        # injected styles: safe-area, touch-action, gui/stats scaling
```

### Module responsibilities & interfaces

**`device.js`**
- `isTouchDevice()` → `matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window`.
- `clampPixelRatio(renderer, scale = 1)` → `renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * scale)`. `scale` is the debug Render-Scale multiplier (0.5–2 range applied on top of the DPR cap, final value still clamped to a sane max).
- `onViewportChange(callback)` → subscribes `callback` to `resize`, `orientationchange`, and `visualViewport` `resize` (when available); returns an unsubscribe function. Callback is what recomputes camera aspect + renderer size + DPR.

**`touch-controls.js`** — `createTouchControls({ onDebugToggle, onTransformMode, onPrintPosition })` returns a controller object:
- Builds the DOM overlay and injects `mobile.css` once.
- Exposes a live, read-only input state:
  - `input.moveX` (−1..1 strafe), `input.moveY` (−1..1 forward), `input.magnitude` (0..1),
  - `input.run` (bool, while RUN held),
  - `input.jumpPressed` (one-shot bool; consumer reads-and-clears each frame, or module exposes `consumeJump()`).
- Methods: `setDebugActive(bool)` (show/hide the T/R/S/P cluster + reflect ⚙ state), `setItemMode(bool)` (show T/R/S only in item-edit mode), `destroy()`.
- Callbacks wire to main.js: `onDebugToggle` → `toggleDebugMode()`; `onTransformMode('translate'|'rotate'|'scale')` → editor/transform mode; `onPrintPosition` → the existing `P` handler.

### `main.js` hooks (additive only)
1. After renderer creation: `if (isTouchDevice()) { clampPixelRatio(renderer); }` — desktop skips this and keeps default DPR 1.
2. Replace the body of the existing `resize` listener with a shared `handleViewportResize()` that updates aspect + size, and additionally re-clamps DPR on the mobile path; register it through `onViewportChange` on mobile (desktop keeps a plain `resize`).
3. Init `const touch = isTouchDevice() ? createTouchControls({...}) : null;`.
4. In the movement block (`src/main.js:1443-1451`), when `touch` is active and its magnitude > 0, set `inputDirection` from `touch.moveY * playerForward + touch.moveX * playerRight`, set `keys.shift = touch.run`, and set `keys.space` from `touch.consumeJump()`. Keyboard still works if a keyboard is present (both simply write the same state).
5. Wire the debug/transform/print callbacks; call `touch?.setDebugActive(isDebugMode)` inside `toggleDebugMode()` and `touch?.setItemMode(...)` where the editor mode changes.

## Feature detail

### Touch controls (play mode)
- **Move zone:** transparent overlay covering the **left ~40%** of the screen. `pointerdown` inside spawns a dynamic joystick base at the touch point; drag computes a normalized vector clamped to a max radius; `pointerup` recenters/hides. Because the overlay sits above the canvas, its touches never reach `OrbitControls` — clean move-vs-look separation.
- **Camera:** the **right side stays uncovered**, so the existing `OrbitControls` one-finger rotate handles orbit exactly as on desktop. Pan/zoom remain disabled in play mode (unchanged).
- **Action buttons** (bottom-right, safe-area aware): `RUN` (hold → `keys.shift`), `JUMP` (tap → one-shot `keys.space`). Both use pointer capture so a slide off the button still releases cleanly.
- **Analog:** `input.magnitude` is available for a walk→run gradient **only if `PlayerMotion.update` preserves input-vector magnitude**; verify during implementation. If it normalizes internally, magnitude is directional-only and RUN governs speed (acceptable fallback).

### Resolution / DPR
- Mobile only: `setPixelRatio(min(devicePixelRatio, 2) * renderScale)`. Desktop untouched.
- `orientationchange` / `visualViewport` resize → recompute aspect, `setSize(innerWidth, innerHeight)`, re-clamp DPR.
- `index.html` viewport meta → add `viewport-fit=cover, maximum-scale=1, user-scalable=no`.
- CSS: `touch-action: none` on canvas + overlay; disable pull-to-refresh, double-tap zoom, text selection, tap highlight; buttons positioned with `env(safe-area-inset-*)` for notches/gesture bars.
- **Render Scale** control (0.5–2) added to the debug panel so a real device can trade sharpness for FPS live.

### Debug mode on touch
- **⚙ button** (top-right, safe-area aware) → `toggleDebugMode()`. Reflects active state via `setDebugActive`.
- **On-screen `T` / `R` / `S`** buttons visible only in item-edit mode → `onTransformMode(...)` mapping to `sceneEditor.setTransformMode(...)` (item mode) or `transformControl.setMode(...)`. Plus a **`P`** button → print position (reuses existing HUD feedback).
- **Panel scaling** (`mobile.css`): widen `lil-gui`, enlarge the `Stats` panel and control tap targets for high-DPI screens.
- Road/river/scene editors already use pointer events, so tap-to-place authoring works unchanged. The `TransformControls` gizmo is touch-draggable but its handles are small → **flagged as a verify-on-device risk**; if unusable, follow-up is enlarging gizmo size in debug (out of scope unless it fails testing).

### Detection & desktop isolation
`isTouchDevice()` gates the mobile UI and DPR logic. When false, execution is byte-for-byte the current desktop path. A touch laptop is treated as touch (coarse pointer OR `ontouchstart`); keyboard still functions because both input sources write the same `keys`/`inputDirection` state.

### Dev server (for real-device testing)
`scripts/dev-server.mjs:136` binds `127.0.0.1`; change to `0.0.0.0` (still logging a reachable URL) so a phone on the same Wi-Fi can open `http://<LAN-IP>:4173`. Localhost access is unaffected.

## Testing & verification

- **Automated (me), Chrome device emulation:** load an Android/Pixel profile (touch + DPR), confirm: joystick moves the player, RUN/JUMP work, right-drag orbits, ⚙ enters debug, T/R/S/P appear and function in item mode, layout respects safe areas, orientation change re-lays-out and re-clamps DPR, desktop profile is unchanged.
- **Existing checks:** `npm run check`, `npm run test:smoke` must still pass (no regressions to desktop path).
- **Manual (you), real Android device:** joystick/camera feel, button ergonomics, GPU performance at DPR cap, Render-Scale slider effect, TransformControls gizmo touch usability.

## Risks / open items

- `TransformControls` gizmo handle size on touch — verify on device; enlarge only if it fails.
- `PlayerMotion` magnitude preservation — verify; fall back to directional-only + RUN if normalized.
- Mobile-browser UI chrome (address bar show/hide) changing `innerHeight` — handled via `visualViewport`/`orientationchange` re-layout.
- `lil-gui` on very small screens — scaling should keep it usable; if it overflows, allow it to scroll (it already does).

## Files touched (summary)

- **New:** `src/mobile/device.js`, `src/mobile/touch-controls.js`, `src/mobile/mobile.css`.
- **Edited:** `src/main.js` (additive hooks: DPR, resize, input, debug wiring), `index.html` (viewport meta), `scripts/dev-server.mjs` (bind host).
- **Docs:** update `README.md` Controls section with mobile/touch notes.
