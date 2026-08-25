const SOFTWARE_RENDERER_PATTERN = /swiftshader|llvmpipe|software|softpipe|swrast|mesa offscreen/i;
const INTEGRATED_RENDERER_PATTERN = /intel.*(?:hd graphics|uhd|iris)|amd.*(?:radeon\(tm\) graphics|vega \d)|apple gpu/i;

export const GRAPHICS_PRESET_OPTIONS = Object.freeze({
    Auto: 'auto',
    'Compatibility (software / no dedicated GPU)': 'compatibility',
    'Low-end': 'low',
    'Mid-range': 'medium',
    'High-end': 'high',
});

export const CEL_SHADING_OPTIONS = Object.freeze({
    'Auto (device profile)': 'auto',
    Off: 'off',
    'Light — 2 bands': '2',
    'Balanced — 3 bands': '3',
    'Strong — 4 bands': '4',
});

export const ABETO_CEL_OPTIONS = Object.freeze({
    Off: 'off',
    'Auto (mid/high-end)': 'auto',
    On: 'on',
});

export const OUTLINE_OPTIONS = Object.freeze({
    'Auto (high-end only)': 'auto',
    Off: 'off',
    On: 'on',
});

export const GRAPHICS_PRESETS = Object.freeze({
    compatibility: Object.freeze({
        id: 'compatibility',
        label: 'Compatibility',
        pixelRatioCap: 0.65,
        targetFps: 30,
        shadows: false,
        softShadows: false,
        shadowMapSize: 0,
        shadowRadius: 0,
        shadowCameraFar: 0,
        shadowUpdateInterval: 0,
        shadowFocusSnap: 0,
        farPlane: 500,
        simpleSky: true,
        cloudLimit: 0,
        precipitationScale: 0,
        fireflyScale: 0,
        dandelions: false,
        birds: false,
        rainbow: false,
        tornado: false,
        animatedEnvironment: false,
        animalMinimumLOD: 2,
        animalAnimationDistance: 24,
        facilityMinimumLOD: 2,
        maxAnisotropy: 1,
        billboardTextureSize: 512,
        billboardVideoMaxActive: 1,
        billboardVideoMaxDistance: 28,
        billboardVideoLookThreshold: 0.84,
        billboardVideoCheckInterval: 0.5,
        billboardVideoUnloadDelay: 12,
        billboardVideoQuality: 'small',
        billboardVideoEmbedWidth: 356,
        billboardVideoEmbedHeight: 200,
        vegetationScale: 0.25,
        toonBands: 0,
        toonStrength: 0,
        abetoCel: false,
        abetoCelStrength: 0.68,
        outlines: false,
        outlineStrength: 0.62,
        outlineThreshold: 0.1,
        outlineResolutionScale: 0.5,
    }),
    low: Object.freeze({
        id: 'low',
        label: 'Low-end',
        pixelRatioCap: 0.8,
        targetFps: 30,
        shadows: false,
        softShadows: false,
        shadowMapSize: 0,
        shadowRadius: 0,
        shadowCameraFar: 0,
        shadowUpdateInterval: 0,
        shadowFocusSnap: 0,
        farPlane: 650,
        simpleSky: true,
        cloudLimit: 2,
        precipitationScale: 0.25,
        fireflyScale: 0,
        dandelions: false,
        birds: false,
        rainbow: false,
        tornado: false,
        animatedEnvironment: true,
        animalMinimumLOD: 2,
        animalAnimationDistance: 40,
        facilityMinimumLOD: 2,
        maxAnisotropy: 1,
        billboardTextureSize: 768,
        billboardVideoMaxActive: 1,
        billboardVideoMaxDistance: 48,
        billboardVideoLookThreshold: 0.82,
        billboardVideoCheckInterval: 0.4,
        billboardVideoUnloadDelay: 18,
        billboardVideoQuality: 'small',
        billboardVideoEmbedWidth: 426,
        billboardVideoEmbedHeight: 240,
        vegetationScale: 0.5,
        toonBands: 2,
        toonStrength: 0.58,
        abetoCel: false,
        abetoCelStrength: 0.76,
        outlines: false,
        outlineStrength: 0.64,
        outlineThreshold: 0.095,
        outlineResolutionScale: 0.65,
    }),
    medium: Object.freeze({
        id: 'medium',
        label: 'Mid-range',
        pixelRatioCap: 1,
        targetFps: 60,
        shadows: true,
        softShadows: false,
        shadowMapSize: 1024,
        // A 64 x 64 m player-centred shadow footprint. The previous global
        // camera covered 600 x 600 m and submitted almost the entire map.
        shadowRadius: 32,
        shadowCameraFar: 240,
        shadowUpdateInterval: 1 / 12,
        shadowFocusSnap: 1.5,
        farPlane: 850,
        simpleSky: false,
        cloudLimit: 8,
        precipitationScale: 0.6,
        fireflyScale: 0.5,
        dandelions: true,
        birds: true,
        rainbow: true,
        tornado: false,
        animatedEnvironment: true,
        animalMinimumLOD: 0,
        animalAnimationDistance: 80,
        facilityMinimumLOD: 0,
        maxAnisotropy: 4,
        billboardTextureSize: 1024,
        billboardVideoMaxActive: 1,
        billboardVideoMaxDistance: 90,
        billboardVideoLookThreshold: 0.78,
        billboardVideoCheckInterval: 0.25,
        billboardVideoUnloadDelay: 30,
        billboardVideoQuality: 'medium',
        billboardVideoEmbedWidth: 640,
        billboardVideoEmbedHeight: 360,
        vegetationScale: 0.75,
        toonBands: 3,
        toonStrength: 0.7,
        abetoCel: true,
        abetoCelStrength: 0.86,
        outlines: false,
        outlineStrength: 0.68,
        outlineThreshold: 0.085,
        outlineResolutionScale: 0.8,
    }),
    high: Object.freeze({
        id: 'high',
        label: 'High-end',
        pixelRatioCap: 2,
        targetFps: 0,
        shadows: true,
        softShadows: true,
        shadowMapSize: 2048,
        // High-end keeps the softer filter and a little more view coverage,
        // while still avoiding a global-map shadow pass.
        shadowRadius: 48,
        shadowCameraFar: 280,
        shadowUpdateInterval: 1 / 20,
        shadowFocusSnap: 1,
        farPlane: 1000,
        simpleSky: false,
        cloudLimit: 14,
        precipitationScale: 1,
        fireflyScale: 1,
        dandelions: true,
        birds: true,
        rainbow: true,
        tornado: true,
        animatedEnvironment: true,
        animalMinimumLOD: 0,
        animalAnimationDistance: 120,
        facilityMinimumLOD: 0,
        maxAnisotropy: 16,
        billboardTextureSize: 2048,
        billboardVideoMaxActive: 1,
        billboardVideoMaxDistance: 140,
        billboardVideoLookThreshold: 0.74,
        billboardVideoCheckInterval: 0.15,
        billboardVideoUnloadDelay: 45,
        billboardVideoQuality: 'hd720',
        billboardVideoEmbedWidth: 960,
        billboardVideoEmbedHeight: 540,
        vegetationScale: 1,
        toonBands: 4,
        toonStrength: 0.82,
        abetoCel: true,
        abetoCelStrength: 0.92,
        outlines: true,
        outlineStrength: 0.72,
        outlineThreshold: 0.075,
        outlineResolutionScale: 1,
    }),
});

export function normalizeGraphicsChoice(value) {
    const choice = String(value ?? '').toLowerCase();
    return choice === 'auto' || GRAPHICS_PRESETS[choice] ? choice : 'auto';
}

export function normalizeCelShadingChoice(value) {
    const choice = String(value ?? '').toLowerCase();
    return ['auto', 'off', '2', '3', '4'].includes(choice) ? choice : 'auto';
}

export function normalizeAbetoCelChoice(value) {
    const choice = String(value ?? '').toLowerCase();
    return ['auto', 'off', 'on'].includes(choice) ? choice : 'off';
}

export function normalizeOutlineChoice(value) {
    const choice = String(value ?? '').toLowerCase();
    return ['auto', 'off', 'on'].includes(choice) ? choice : 'auto';
}

export function rendererLooksSoftware(rendererName = '') {
    return SOFTWARE_RENDERER_PATTERN.test(String(rendererName));
}

export function rendererLooksIntegrated(rendererName = '') {
    return INTEGRATED_RENDERER_PATTERN.test(String(rendererName));
}

export function detectGraphicsPreset({
    deviceMemory,
    hardwareConcurrency,
    isTouch = false,
    rendererName = '',
} = {}) {
    if (rendererLooksSoftware(rendererName)) return 'compatibility';

    const memory = Number(deviceMemory);
    const cores = Number(hardwareConcurrency);
    if ((Number.isFinite(memory) && memory <= 2) || (Number.isFinite(cores) && cores <= 2)) {
        return 'low';
    }
    if (rendererLooksIntegrated(rendererName)) return 'medium';
    if (
        (Number.isFinite(memory) && memory <= 4) ||
        (Number.isFinite(cores) && cores <= 4) ||
        (isTouch && (!Number.isFinite(memory) || memory <= 6))
    ) {
        return 'medium';
    }
    return 'high';
}

export function resolveGraphicsPreset(choice, capabilities = {}) {
    const requested = normalizeGraphicsChoice(choice);
    const detected = detectGraphicsPreset(capabilities);
    const activeId = requested === 'auto' ? detected : requested;
    return {
        ...GRAPHICS_PRESETS[activeId],
        outlineResolutionScale: Math.max(
            0.4,
            GRAPHICS_PRESETS[activeId].outlineResolutionScale *
                (capabilities.isTouch ? 0.75 : 1),
        ),
        requested,
        detected,
    };
}

export function resolveStylization(profile, {
    celShading = 'auto',
    abetoCel = 'off',
    outlines = 'auto',
} = {}) {
    const celChoice = normalizeCelShadingChoice(celShading);
    const abetoChoice = normalizeAbetoCelChoice(abetoCel);
    const outlineChoice = normalizeOutlineChoice(outlines);
    const classicCelBands = celChoice === 'auto'
        ? profile.toonBands
        : (celChoice === 'off' ? 0 : Number(celChoice));
    const forcedCelStrength = {
        0: 0,
        2: 0.58,
        3: 0.7,
        4: 0.82,
    }[classicCelBands] ?? profile.toonStrength;
    const abetoEnabled = abetoChoice === 'auto'
        ? profile.abetoCel
        : abetoChoice === 'on';

    return {
        // The Abeto-inspired cut is an alternate cel model. Keep the selected
        // classic band count so it can resume unchanged when the toggle is off,
        // but do not stack both quantizers into the same material.
        celBands: abetoEnabled ? 0 : classicCelBands,
        classicCelBands,
        celStrength: celChoice === 'auto' ? profile.toonStrength : forcedCelStrength,
        abetoEnabled,
        abetoStrength: profile.abetoCelStrength,
        outlines: outlineChoice === 'auto' ? profile.outlines : outlineChoice === 'on',
        outlineStrength: profile.outlineStrength,
        outlineThreshold: profile.outlineThreshold,
        outlineResolutionScale: profile.outlineResolutionScale,
        celChoice,
        abetoChoice,
        outlineChoice,
    };
}
