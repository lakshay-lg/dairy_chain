import { getDelhiDayKey, isDayKey } from './reward-time.js';

const EPSILON = 1e-10;
const ELIGIBILITY_STATUSES = new Set([
    'eligible',
    'outside-region',
    'permission-denied',
    'position-unavailable',
    'timeout',
    'inaccurate',
    'unsupported',
    'error',
]);

function isCoordinate(value) {
    return Array.isArray(value) &&
        value.length >= 2 &&
        Number.isFinite(value[0]) &&
        Number.isFinite(value[1]);
}

function pointOnSegment([x, y], first, second) {
    if (!isCoordinate(first) || !isCoordinate(second)) return false;
    const [x1, y1] = first;
    const [x2, y2] = second;
    const cross = (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1);
    if (Math.abs(cross) > EPSILON) return false;
    const dot = (x - x1) * (x - x2) + (y - y1) * (y - y2);
    return dot <= EPSILON;
}

// Returns 1 for inside, 0 for boundary, and -1 for outside.
function ringRelation(point, ring) {
    if (!isCoordinate(point) || !Array.isArray(ring) || ring.length < 3) return -1;
    let inside = false;
    for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index++) {
        const first = ring[previous];
        const second = ring[index];
        if (pointOnSegment(point, first, second)) return 0;
        if (!isCoordinate(first) || !isCoordinate(second)) continue;
        const intersects = (first[1] > point[1]) !== (second[1] > point[1]) &&
            point[0] < (second[0] - first[0]) * (point[1] - first[1]) /
                (second[1] - first[1]) + first[0];
        if (intersects) inside = !inside;
    }
    return inside ? 1 : -1;
}

function pointInPolygon(point, coordinates) {
    if (!Array.isArray(coordinates) || coordinates.length === 0) return false;
    const outerRelation = ringRelation(point, coordinates[0]);
    if (outerRelation === -1) return false;
    if (outerRelation === 0) return true;
    for (let index = 1; index < coordinates.length; index += 1) {
        // A point inside a hole, including on its boundary, is outside the region.
        if (ringRelation(point, coordinates[index]) >= 0) return false;
    }
    return true;
}

function pointInGeometry(point, geometry) {
    if (!geometry || typeof geometry !== 'object') return false;
    if (geometry.type === 'Polygon') return pointInPolygon(point, geometry.coordinates);
    if (geometry.type === 'MultiPolygon') {
        return Array.isArray(geometry.coordinates) &&
            geometry.coordinates.some((polygon) => pointInPolygon(point, polygon));
    }
    if (geometry.type === 'GeometryCollection') {
        return Array.isArray(geometry.geometries) &&
            geometry.geometries.some((entry) => pointInGeometry(point, entry));
    }
    return false;
}

export function pointInGeoJson(point, geoJson) {
    if (!isCoordinate(point)) throw new TypeError('Point must be [longitude, latitude].');
    if (!geoJson || typeof geoJson !== 'object') throw new TypeError('Valid GeoJSON is required.');
    if (geoJson.type === 'Feature') return pointInGeometry(point, geoJson.geometry);
    if (geoJson.type === 'FeatureCollection') {
        return Array.isArray(geoJson.features) && geoJson.features.some((feature) =>
            feature?.type === 'Feature' && pointInGeometry(point, feature.geometry));
    }
    return pointInGeometry(point, geoJson);
}

function makeVerdict({ status, boundaryVersion, checkedAt, accuracy = null }) {
    return Object.freeze({
        status,
        eligible: status === 'eligible',
        boundaryVersion: String(boundaryVersion || 'unknown'),
        checkedAt: checkedAt.toISOString(),
        checkedAtDayKey: getDelhiDayKey(checkedAt),
        accuracy: Number.isFinite(accuracy) ? Math.round(Math.max(0, accuracy)) : null,
    });
}

function geolocationStatus(error) {
    if (error?.code === 1) return 'permission-denied';
    if (error?.code === 2) return 'position-unavailable';
    if (error?.code === 3) return 'timeout';
    return 'error';
}

export function sanitizeLocationVerdict(value) {
    if (!value || !ELIGIBILITY_STATUSES.has(value.status)) return null;
    if (!isDayKey(value.checkedAtDayKey)) return null;
    const checkedAtDate = new Date(value.checkedAt);
    if (!Number.isFinite(checkedAtDate.getTime())) return null;
    return Object.freeze({
        status: value.status,
        eligible: value.status === 'eligible' && value.eligible === true,
        boundaryVersion: String(value.boundaryVersion || 'unknown').slice(0, 100),
        checkedAt: checkedAtDate.toISOString(),
        checkedAtDayKey: value.checkedAtDayKey,
        accuracy: Number.isFinite(value.accuracy)
            ? Math.round(Math.max(0, value.accuracy))
            : null,
    });
}

export function isEligibilityCurrent(verdict, at = new Date()) {
    const sanitized = sanitizeLocationVerdict(verdict);
    return Boolean(
        sanitized?.eligible && sanitized.checkedAtDayKey === getDelhiDayKey(at),
    );
}

export async function verifyLocationEligibility({
    geoJson,
    boundaryVersion,
    geolocation = globalThis.navigator?.geolocation,
    maximumAccuracyMeters = 5_000,
    positionOptions = {
        enableHighAccuracy: true,
        timeout: 15_000,
        maximumAge: 60_000,
    },
    now = () => new Date(),
} = {}) {
    // Validate the boundary before asking the browser for private location data.
    if (!geoJson || typeof geoJson !== 'object') throw new TypeError('Valid GeoJSON is required.');
    const readCheckedAt = () => {
        const checkedAt = new Date(now());
        if (!Number.isFinite(checkedAt.getTime())) throw new TypeError('A valid clock is required.');
        return checkedAt;
    };
    readCheckedAt();
    if (!geolocation?.getCurrentPosition) {
        return makeVerdict({
            status: 'unsupported',
            boundaryVersion,
            checkedAt: readCheckedAt(),
        });
    }

    let position;
    try {
        position = await new Promise((resolve, reject) => {
            geolocation.getCurrentPosition(resolve, reject, positionOptions);
        });
    } catch (error) {
        return makeVerdict({
            status: geolocationStatus(error),
            boundaryVersion,
            checkedAt: readCheckedAt(),
        });
    }

    const longitude = Number(position?.coords?.longitude);
    const latitude = Number(position?.coords?.latitude);
    const accuracy = Number(position?.coords?.accuracy);
    if (!Number.isFinite(longitude) || !Number.isFinite(latitude)) {
        return makeVerdict({
            status: 'position-unavailable',
            boundaryVersion,
            checkedAt: readCheckedAt(),
        });
    }
    if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > maximumAccuracyMeters) {
        return makeVerdict({
            status: 'inaccurate',
            boundaryVersion,
            checkedAt: readCheckedAt(),
            accuracy,
        });
    }
    const status = pointInGeoJson([longitude, latitude], geoJson)
        ? 'eligible'
        : 'outside-region';
    // Coordinates deliberately do not escape this function.
    return makeVerdict({
        status,
        boundaryVersion,
        checkedAt: readCheckedAt(),
        accuracy,
    });
}
