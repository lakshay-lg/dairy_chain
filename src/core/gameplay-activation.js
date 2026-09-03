export const GAMEPLAY_ACTIVITY_RADIUS = Object.freeze({
    MCC: 100,
    MPP: 110,
    COLD_STORAGE: 120,
    FARM_PADDING: 55,
});

const INTERIOR_WORKFLOW_BY_ID = Object.freeze({
    mccInterior: 'mccProcess',
    mppInterior: 'mppInterior',
    gppInterior: 'gppInterior',
    coldStorageInterior: 'dcInterior',
});

const TRANSIT_STATES = Object.freeze({
    mccDispatch: new Set(['horn', 'moving']),
    mppDispatch: new Set([
        'moving-road',
        'waiting-dc-gate',
        'moving-dc-forward',
        'moving-dc-reverse',
    ]),
});

export function distanceSquaredXZ(left, right) {
    if (!left || !right) return Infinity;
    const dx = Number(left.x) - Number(right.x);
    const dz = Number(left.z) - Number(right.z);
    return dx * dx + dz * dz;
}

export function isWithinActivityRadius(position, center, radius) {
    const safeRadius = Math.max(0, Number(radius) || 0);
    return distanceSquaredXZ(position, center) <= safeRadius * safeRadius;
}

export function selectInteriorWorkflow(transitionState, activeInteriorId) {
    if (transitionState !== 'interior') return null;
    return INTERIOR_WORKFLOW_BY_ID[activeInteriorId] ?? null;
}

export function isTransitWorkflowState(kind, state) {
    return TRANSIT_STATES[kind]?.has(state) ?? false;
}
