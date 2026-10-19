import {
    MAX_WEEKLY_MULTIPLIER,
    WHEEL_BASE_VALUES,
    WHEEL_PRODUCT_ID,
    WHEEL_PRODUCT_LABEL,
    WHEEL_PRODUCT_PROBABILITY,
} from './reward-config.js';

// Higher face value -> lower chance, per the design brief. Each coin segment's
// weight is proportional to 1 / value; the rare product segment gets a fixed,
// very small slice on top and every coin weight is scaled down to make room
// for it, so all segment probabilities (coins + product) always sum to 1.
const COIN_WEIGHT_POOL = 1 - WHEEL_PRODUCT_PROBABILITY;
const RAW_COIN_WEIGHTS = WHEEL_BASE_VALUES.map((value) => 1 / value);
const RAW_COIN_WEIGHT_TOTAL = RAW_COIN_WEIGHTS.reduce((sum, weight) => sum + weight, 0);

export function getWheelWeekMultiplier(week) {
    return Math.max(1, Math.min(Math.trunc(Number(week) || 1), MAX_WEEKLY_MULTIPLIER));
}

/**
 * The fixed, ordered list of wheel segments for a given progress week. Values
 * scale with the week's multiplier so the wheel always displays the exact
 * amount a spin can award; the product segment's probability never changes.
 */
export function getWheelSegments(week) {
    const multiplier = getWheelWeekMultiplier(week);
    const segments = WHEEL_BASE_VALUES.map((baseValue, index) => ({
        kind: 'coin',
        index,
        baseValue,
        value: baseValue * multiplier,
        probability: (RAW_COIN_WEIGHTS[index] / RAW_COIN_WEIGHT_TOTAL) * COIN_WEIGHT_POOL,
    }));
    segments.push({
        kind: 'product',
        index: segments.length,
        productId: WHEEL_PRODUCT_ID,
        productLabel: WHEEL_PRODUCT_LABEL,
        baseValue: 0,
        value: 0,
        probability: WHEEL_PRODUCT_PROBABILITY,
    });
    return Object.freeze(segments.map((segment) => Object.freeze(segment)));
}

/**
 * Picks a segment given a uniform random value in [0, 1). Pulled out as a
 * pure function so tests can supply an exact draw instead of real randomness.
 */
export function pickWheelSegment(segments, randomUnit) {
    const unit = Math.min(Math.max(Number(randomUnit) || 0, 0), 1 - Number.EPSILON);
    let cursor = 0;
    for (const segment of segments) {
        cursor += segment.probability;
        if (unit < cursor) return segment;
    }
    return segments[segments.length - 1];
}

export function randomUnitInterval(cryptoApi = globalThis.crypto) {
    if (!cryptoApi?.getRandomValues) throw new Error('The Web Crypto API is required.');
    const buffer = new Uint32Array(1);
    cryptoApi.getRandomValues(buffer);
    return buffer[0] / 2 ** 32;
}

export function spinWheel(week, randomUnit) {
    const segments = getWheelSegments(week);
    return { segments, result: pickWheelSegment(segments, randomUnit) };
}
