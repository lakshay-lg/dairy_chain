const REQUIRED_DWELL_SECONDS = 5;

const FARM_ZONE_SCALES = Object.freeze({
    'Farm 3 (Rice)': Object.freeze({ id: 'rice', width: 1.9, depth: 1.9 }),
    'Farm 4 (Wheat)': Object.freeze({ id: 'wheat', width: 1.8, depth: 1.9 }),
    'Farm 4 (Sugarcane)': Object.freeze({ id: 'sugarcane', width: 1.75, depth: 1.9 }),
});

function normalizedZone(name, bounds) {
    const scale = FARM_ZONE_SCALES[name];
    const center = bounds?.planePos;
    const width = Number(bounds?.width) * scale?.width;
    const depth = Number(bounds?.depth) * scale?.depth;
    if (
        !scale || !center || !Number.isFinite(center.x) || !Number.isFinite(center.z) ||
        !Number.isFinite(width) || width <= 0 || !Number.isFinite(depth) || depth <= 0
    ) return null;
    return {
        id: scale.id,
        x: center.x,
        z: center.z,
        halfWidth: width * 0.5,
        halfDepth: depth * 0.5,
    };
}

function insideZone(position, zone) {
    return Math.abs(position.x - zone.x) <= zone.halfWidth &&
        Math.abs(position.z - zone.z) <= zone.halfDepth;
}

export class FarmRewardTracker {
    constructor({ requiredDwellSeconds = REQUIRED_DWELL_SECONDS } = {}) {
        this.requiredDwellSeconds = Math.max(0.1, Number(requiredDwellSeconds) || REQUIRED_DWELL_SECONDS);
        this.contextKey = null;
        this.zones = new Map();
        this.conversationComplete = false;
        this.dwell = { rice: 0, wheat: 0, sugarcane: 0 };
    }

    setContext(identityId, dayKey) {
        const nextKey = identityId && dayKey ? `${identityId}::${dayKey}` : null;
        if (nextKey === this.contextKey) return false;
        this.contextKey = nextKey;
        this.conversationComplete = false;
        this.dwell = { rice: 0, wheat: 0, sugarcane: 0 };
        return true;
    }

    setFarmBounds(farmBounds = {}) {
        this.zones.clear();
        for (const [name, bounds] of Object.entries(farmBounds)) {
            const zone = normalizedZone(name, bounds);
            if (zone) this.zones.set(zone.id, zone);
        }
    }

    markConversationComplete() {
        if (!this.contextKey) return false;
        this.conversationComplete = true;
        return true;
    }

    update(position, deltaSeconds, { enabled = true } = {}) {
        if (!enabled || !this.contextKey || !position) return this.getState();
        const delta = Math.min(0.25, Math.max(0, Number(deltaSeconds) || 0));
        for (const [id, zone] of this.zones) {
            if (!insideZone(position, zone)) continue;
            this.dwell[id] = Math.min(this.requiredDwellSeconds, this.dwell[id] + delta);
        }
        return this.getState();
    }

    getState() {
        const zones = Object.fromEntries(Object.entries(this.dwell).map(([id, seconds]) => [id, {
            seconds: Number(seconds.toFixed(2)),
            requiredSeconds: this.requiredDwellSeconds,
            complete: seconds >= this.requiredDwellSeconds,
        }]));
        return {
            conversationComplete: this.conversationComplete,
            zones,
            complete: Boolean(
                this.contextKey &&
                this.conversationComplete &&
                Object.values(zones).every((zone) => zone.complete)
            ),
        };
    }
}

export { FARM_ZONE_SCALES, REQUIRED_DWELL_SECONDS };
