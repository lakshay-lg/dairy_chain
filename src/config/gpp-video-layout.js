export const GPP_VIDEO_LAYOUT_VERSION = 1;
export const GPP_VIDEO_LAYOUT_URL = './public/assets/scene-edits/gpp-video-layout.json';
export const GPP_VIDEO_LAYOUT_SAVE_URL = '/api/gpp-video-layout';

export const DEFAULT_GPP_VIDEO_LAYOUT = Object.freeze({
    version: GPP_VIDEO_LAYOUT_VERSION,
    screen: Object.freeze({
        position: Object.freeze([357.1, 0.8, -6.0]),
        yawDegrees: -90,
        height: 15.5,
        bottomClearance: 0.8,
    }),
    observation: Object.freeze({
        position: Object.freeze([334.0, 0.0, -6.9]),
        radius: 1.5,
    }),
});

function finite(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
}

function vector3(value, fallback) {
    if (!Array.isArray(value) || value.length < 3) return [...fallback];
    return value.slice(0, 3).map((entry, index) => finite(entry, fallback[index]));
}

export function normalizeGppVideoLayout(value = {}) {
    const defaults = DEFAULT_GPP_VIDEO_LAYOUT;
    return {
        version: GPP_VIDEO_LAYOUT_VERSION,
        screen: {
            position: vector3(value.screen?.position, defaults.screen.position),
            yawDegrees: finite(value.screen?.yawDegrees, defaults.screen.yawDegrees),
            height: Math.min(20, Math.max(1, finite(value.screen?.height, defaults.screen.height))),
            bottomClearance: Math.min(10, Math.max(0, finite(
                value.screen?.bottomClearance,
                defaults.screen.bottomClearance,
            ))),
        },
        observation: {
            position: vector3(value.observation?.position, defaults.observation.position),
            radius: Math.min(10, Math.max(0.5, finite(
                value.observation?.radius,
                defaults.observation.radius,
            ))),
        },
    };
}

export function isValidGppVideoLayout(value) {
    if (!value || value.version !== GPP_VIDEO_LAYOUT_VERSION) return false;
    const screenPosition = value.screen?.position;
    const observationPosition = value.observation?.position;
    return Array.isArray(screenPosition) && screenPosition.length === 3
        && screenPosition.every(Number.isFinite)
        && Number.isFinite(value.screen?.yawDegrees)
        && Number.isFinite(value.screen?.height) && value.screen.height >= 1 && value.screen.height <= 20
        && Number.isFinite(value.screen?.bottomClearance)
        && value.screen.bottomClearance >= 0 && value.screen.bottomClearance <= 10
        && Array.isArray(observationPosition) && observationPosition.length === 3
        && observationPosition.every(Number.isFinite)
        && Number.isFinite(value.observation?.radius)
        && value.observation.radius >= 0.5 && value.observation.radius <= 10;
}
