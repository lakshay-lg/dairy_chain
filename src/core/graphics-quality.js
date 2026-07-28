const SOFTWARE_RENDERER_PATTERN = /swiftshader|llvmpipe|software|softpipe|swrast|mesa offscreen/i;

export const GRAPHICS_PRESET_OPTIONS = Object.freeze({
    Auto: 'auto',
    'Compatibility (software / no dedicated GPU)': 'compatibility',
    'Low-end': 'low',
    'Mid-range': 'medium',
    'High-end': 'high',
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
        vegetationScale: 0.25,
    }),
    low: Object.freeze({
        id: 'low',
        label: 'Low-end',
        pixelRatioCap: 0.8,
        targetFps: 30,
        shadows: false,
        softShadows: false,
        shadowMapSize: 0,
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
        vegetationScale: 0.5,
    }),
    medium: Object.freeze({
        id: 'medium',
        label: 'Mid-range',
        pixelRatioCap: 1,
        targetFps: 60,
        shadows: true,
        softShadows: false,
        shadowMapSize: 1024,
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
        animalMinimumLOD: 1,
        animalAnimationDistance: 80,
        facilityMinimumLOD: 1,
        maxAnisotropy: 4,
        vegetationScale: 0.75,
    }),
    high: Object.freeze({
        id: 'high',
        label: 'High-end',
        pixelRatioCap: 2,
        targetFps: 0,
        shadows: true,
        softShadows: true,
        shadowMapSize: 2048,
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
        vegetationScale: 1,
    }),
});

export function normalizeGraphicsChoice(value) {
    const choice = String(value ?? '').toLowerCase();
    return choice === 'auto' || GRAPHICS_PRESETS[choice] ? choice : 'auto';
}

export function rendererLooksSoftware(rendererName = '') {
    return SOFTWARE_RENDERER_PATTERN.test(String(rendererName));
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
        requested,
        detected,
    };
}
