const MIN_VEGETATION_SCALE = 0.25;
const MAX_VEGETATION_SCALE = 1;
const MIN_TOTAL_POPULATION = 10_000;
const MAX_TOTAL_POPULATION = 18_000;

const LOD_SETTINGS = Object.freeze({
    compatibility: Object.freeze({ near: 14, mid: 35, far: 70, cull: 105 }),
    low: Object.freeze({ near: 18, mid: 45, far: 90, cull: 130 }),
    medium: Object.freeze({ near: 25, mid: 60, far: 115, cull: 165 }),
    high: Object.freeze({ near: 32, mid: 75, far: 145, cull: 210 }),
});

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

export function resolveCropPopulationBudget(vegetationScale = 1) {
    const scale = clamp(
        Number(vegetationScale) || MIN_VEGETATION_SCALE,
        MIN_VEGETATION_SCALE,
        MAX_VEGETATION_SCALE,
    );
    const ratio = (scale - MIN_VEGETATION_SCALE) /
        (MAX_VEGETATION_SCALE - MIN_VEGETATION_SCALE);
    return Math.round(
        MIN_TOTAL_POPULATION +
        (MAX_TOTAL_POPULATION - MIN_TOTAL_POPULATION) * ratio,
    );
}

export function allocateCropPopulation(totalPopulation) {
    const total = Math.max(3, Math.round(
        Number(totalPopulation) || MIN_TOTAL_POPULATION,
    ));
    const sugarcane = Math.min(
        total - 2,
        Math.max(800, Math.round(total * 0.07)),
    );
    const remaining = total - sugarcane;
    const rice = Math.round(remaining * 0.55);
    return Object.freeze({
        rice,
        wheat: remaining - rice,
        sugarcane,
        total,
    });
}

export function resolveCropLodSettings(profileId = 'medium') {
    return LOD_SETTINGS[profileId] ?? LOD_SETTINGS.medium;
}
