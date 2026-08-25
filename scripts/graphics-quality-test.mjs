import assert from 'node:assert/strict';
import {
    GRAPHICS_PRESETS,
    detectGraphicsPreset,
    normalizeGraphicsChoice,
    rendererLooksSoftware,
    resolveGraphicsPreset,
} from '../src/core/graphics-quality.js';

assert.equal(normalizeGraphicsChoice('LOW'), 'low');
assert.equal(normalizeGraphicsChoice('unknown'), 'auto');
assert.equal(rendererLooksSoftware('ANGLE (Google, Vulkan SwiftShader Device)'), true);
assert.equal(detectGraphicsPreset({ rendererName: 'llvmpipe (LLVM 18.1)' }), 'compatibility');
assert.equal(detectGraphicsPreset({ deviceMemory: 2, hardwareConcurrency: 8 }), 'low');
assert.equal(detectGraphicsPreset({ deviceMemory: 4, hardwareConcurrency: 8 }), 'medium');
assert.equal(detectGraphicsPreset({ deviceMemory: 8, hardwareConcurrency: 8 }), 'high');
assert.equal(
    detectGraphicsPreset({ isTouch: true, hardwareConcurrency: 8 }),
    'medium',
);

const automatic = resolveGraphicsPreset('auto', {
    deviceMemory: 2,
    hardwareConcurrency: 8,
});
assert.equal(automatic.requested, 'auto');
assert.equal(automatic.detected, 'low');
assert.equal(automatic.id, 'low');

const explicitHigh = resolveGraphicsPreset('high', {
    rendererName: 'SwiftShader',
});
assert.equal(explicitHigh.id, 'high');
assert.equal(explicitHigh.detected, 'compatibility');

assert.equal(GRAPHICS_PRESETS.compatibility.shadows, false);
assert.equal(GRAPHICS_PRESETS.compatibility.simpleSky, true);
assert.equal(GRAPHICS_PRESETS.compatibility.targetFps, 30);
assert.deepEqual(
    [...new Set(Object.values(GRAPHICS_PRESETS).map((preset) => preset.animalMinimumLOD))].sort(),
    [0, 2],
);
assert.deepEqual(
    [...new Set(Object.values(GRAPHICS_PRESETS).map((preset) => preset.facilityMinimumLOD))].sort(),
    [0, 2],
);
assert.equal(GRAPHICS_PRESETS.medium.animalMinimumLOD, 0);
assert.equal(GRAPHICS_PRESETS.medium.facilityMinimumLOD, 0);
assert.equal(GRAPHICS_PRESETS.high.shadows, true);
assert.equal(GRAPHICS_PRESETS.high.shadowMapSize, 2048);
assert.equal(GRAPHICS_PRESETS.medium.shadowRadius, 32);
assert.equal(GRAPHICS_PRESETS.high.shadowRadius, 48);
assert.ok(GRAPHICS_PRESETS.medium.shadowUpdateInterval >= 1 / 15);
assert.ok(GRAPHICS_PRESETS.high.shadowUpdateInterval >= 1 / 24);
assert.ok(GRAPHICS_PRESETS.high.shadowCameraFar < 300);
assert.equal(GRAPHICS_PRESETS.high.vegetationScale, 1);

console.log('Graphics quality tests passed: detection, explicit overrides, and preset budgets verified.');
