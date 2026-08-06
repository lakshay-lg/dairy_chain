const EPSILON = 1e-8;

function obstacleRadius(obstacle, moverRadius) {
    return Math.max(0, Number(obstacle.radius) || 0) + Math.max(0, moverRadius);
}

export function segmentIntersectsCircleXZ(start, end, obstacle, moverRadius = 0) {
    if (obstacle.enabled === false) return false;
    const radius = obstacleRadius(obstacle, moverRadius);
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const fx = start.x - obstacle.x;
    const fz = start.z - obstacle.z;
    const a = dx * dx + dz * dz;
    if (a <= EPSILON) return fx * fx + fz * fz < radius * radius;
    const t = Math.max(0, Math.min(1, -(fx * dx + fz * dz) / a));
    const qx = start.x + dx * t - obstacle.x;
    const qz = start.z + dz * t - obstacle.z;
    return qx * qx + qz * qz < radius * radius;
}

/**
 * Continuous XZ collision for moving gameplay actors that are not part of the
 * static triangle world. The movement is clamped at the first swept-circle
 * contact, then depenetrated for obstacles that moved onto the player.
 */
export function resolveCircleMovementXZ(current, previous, obstacles, moverRadius = 0.42) {
    let collided = false;
    let endX = current.x;
    let endZ = current.z;

    for (const obstacle of obstacles) {
        if (obstacle.enabled === false) continue;
        const radius = obstacleRadius(obstacle, moverRadius);
        const sx = previous.x - obstacle.x;
        const sz = previous.z - obstacle.z;
        const dx = endX - previous.x;
        const dz = endZ - previous.z;
        const startDistanceSq = sx * sx + sz * sz;

        if (startDistanceSq >= radius * radius) {
            const a = dx * dx + dz * dz;
            if (a > EPSILON) {
                const b = 2 * (sx * dx + sz * dz);
                const c = startDistanceSq - radius * radius;
                const discriminant = b * b - 4 * a * c;
                if (discriminant >= 0) {
                    const root = Math.sqrt(discriminant);
                    const t0 = (-b - root) / (2 * a);
                    const t1 = (-b + root) / (2 * a);
                    const entry = t0 >= 0 && t0 <= 1 ? t0 : (t1 >= 0 && t1 <= 1 ? t1 : null);
                    if (entry != null) {
                        const safeT = Math.max(0, entry - 0.002);
                        endX = previous.x + dx * safeT;
                        endZ = previous.z + dz * safeT;
                        collided = true;
                    }
                }
            }
        }

        let ox = endX - obstacle.x;
        let oz = endZ - obstacle.z;
        let distance = Math.hypot(ox, oz);
        if (distance >= radius) continue;
        if (distance <= EPSILON) {
            ox = previous.x - obstacle.x;
            oz = previous.z - obstacle.z;
            distance = Math.hypot(ox, oz);
        }
        if (distance <= EPSILON) {
            ox = 1;
            oz = 0;
            distance = 1;
        }
        endX = obstacle.x + ox / distance * radius;
        endZ = obstacle.z + oz / distance * radius;
        collided = true;
    }

    current.x = endX;
    current.z = endZ;
    return collided;
}
