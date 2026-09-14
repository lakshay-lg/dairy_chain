import * as THREE from 'three';

const DEFAULT_SPACING = 1.35;
const DEFAULT_WIDTH = 7;
const DEFAULT_LANES = 2;
const DEFAULT_BRIDGE_HEIGHT = 6;

function graphFor(network) {
    return network?.graph ?? network ?? null;
}

function optionsFor(network) {
    return network?.opts ?? {};
}

function nearestNode(graph, position) {
    let nearest = null;
    let nearestDistance = Infinity;
    for (const node of graph?.nodes ?? []) {
        const distance = (node.pos.x - position.x) ** 2 + (node.pos.z - position.z) ** 2;
        if (distance >= nearestDistance) continue;
        nearest = node;
        nearestDistance = distance;
    }
    return nearest;
}

function edgeBetween(graph, a, b) {
    return graph.edges.find((edge) =>
        (edge.a === a && edge.b === b) || (edge.a === b && edge.b === a));
}

function pointSegmentDistanceSquaredXZ(point, a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lengthSquared = dx * dx + dz * dz;
    if (lengthSquared < 1e-8) return (point.x - a.x) ** 2 + (point.z - a.z) ** 2;
    const amount = THREE.MathUtils.clamp(
        ((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSquared,
        0,
        1,
    );
    const x = a.x + dx * amount;
    const z = a.z + dz * amount;
    return (point.x - x) ** 2 + (point.z - z) ** 2;
}

function closestIncidentNeighbour(graph, node, position, excludedId = null) {
    let nearest = null;
    let nearestDistance = Infinity;
    for (const edge of graph.edges) {
        let neighbourId = null;
        if (edge.a === node.id) neighbourId = edge.b;
        if (edge.b === node.id) neighbourId = edge.a;
        if (neighbourId == null || neighbourId === excludedId) continue;
        const neighbour = graph.nodes.find((entry) => entry.id === neighbourId);
        if (!neighbour) continue;
        const distance = pointSegmentDistanceSquaredXZ(position, node.pos, neighbour.pos);
        if (distance >= nearestDistance) continue;
        nearest = neighbour;
        nearestDistance = distance;
    }
    return nearest;
}

export function shortestRoadNodeIds(network, start, end) {
    const graph = graphFor(network);
    if (!graph?.nodes?.length || !graph?.edges?.length) return null;
    const source = nearestNode(graph, start);
    const destination = nearestNode(graph, end);
    if (!source || !destination) return null;

    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const adjacency = new Map(graph.nodes.map((node) => [node.id, []]));
    for (const edge of graph.edges) {
        const a = byId.get(edge.a);
        const b = byId.get(edge.b);
        if (!a || !b) continue;
        const weight = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
        adjacency.get(a.id).push({ id: b.id, weight });
        adjacency.get(b.id).push({ id: a.id, weight });
    }

    const distances = new Map(graph.nodes.map((node) => [node.id, Infinity]));
    const previous = new Map();
    const remaining = new Set(graph.nodes.map((node) => node.id));
    distances.set(source.id, 0);
    while (remaining.size) {
        let current = null;
        let best = Infinity;
        for (const id of remaining) {
            const value = distances.get(id) ?? Infinity;
            if (value < best) {
                current = id;
                best = value;
            }
        }
        if (current == null || best === Infinity) break;
        remaining.delete(current);
        if (current === destination.id) break;
        for (const neighbour of adjacency.get(current) ?? []) {
            if (!remaining.has(neighbour.id)) continue;
            const candidate = best + neighbour.weight;
            if (candidate >= (distances.get(neighbour.id) ?? Infinity)) continue;
            distances.set(neighbour.id, candidate);
            previous.set(neighbour.id, current);
        }
    }
    if (source.id !== destination.id && !previous.has(destination.id)) return null;
    const ids = [destination.id];
    while (ids[0] !== source.id) ids.unshift(previous.get(ids[0]));
    return ids;
}

function densify(points, spacing) {
    const sampled = [points[0].clone()];
    for (let index = 1; index < points.length; index += 1) {
        const start = points[index - 1];
        const end = points[index];
        const count = Math.max(1, Math.ceil(start.distanceTo(end) / spacing));
        for (let step = 1; step <= count; step += 1) {
            sampled.push(start.clone().lerp(end, step / count));
        }
    }
    return sampled;
}

function applyBridgeProfile(points, height) {
    if (points.length < 2 || !(height > 0)) return;
    const distances = [0];
    for (let index = 1; index < points.length; index += 1) {
        distances.push(distances[index - 1] + points[index].distanceTo(points[index - 1]));
    }
    const total = distances.at(-1);
    if (total < 0.5) return;
    const ramp = Math.min(total * 0.42, Math.max(6, height * 4));
    const smoothstep = (value) => {
        const amount = THREE.MathUtils.clamp(value, 0, 1);
        return amount * amount * (3 - 2 * amount);
    };
    for (let index = 0; index < points.length; index += 1) {
        points[index].y = height *
            smoothstep(distances[index] / ramp) *
            smoothstep((total - distances[index]) / ramp);
    }
}

function sampleRuns(graph, ids, spacing, bridgeHeight) {
    const byId = new Map(graph.nodes.map((node) => [node.id, node]));
    const runs = [];
    let run = null;
    for (let index = 1; index < ids.length; index += 1) {
        const edge = edgeBetween(graph, ids[index - 1], ids[index]);
        if (!edge) return null;
        const style = edge.style ?? 'curved';
        const bridge = Boolean(edge.bridge);
        if (!run || run.style !== style || run.bridge !== bridge) {
            run = { style, bridge, ids: [ids[index - 1], ids[index]] };
            runs.push(run);
        } else {
            run.ids.push(ids[index]);
        }
    }

    const points = [];
    let bridgeSampleCount = 0;
    for (const entry of runs) {
        const controls = entry.ids.map((id) => byId.get(id).pos.clone());
        let sampled;
        if (entry.style === 'curved' && controls.length > 2) {
            let approximateLength = 0;
            for (let index = 1; index < controls.length; index += 1) {
                approximateLength += controls[index].distanceTo(controls[index - 1]);
            }
            const count = Math.max(4, Math.ceil(approximateLength / spacing));
            sampled = new THREE.CatmullRomCurve3(
                controls,
                false,
                'catmullrom',
                0.5,
            ).getSpacedPoints(count);
        } else {
            sampled = densify(controls, spacing);
        }
        if (entry.bridge) {
            applyBridgeProfile(sampled, bridgeHeight);
            bridgeSampleCount += sampled.filter((point) => point.y > 0.1).length;
        }
        if (points.length && sampled.length) sampled.shift();
        points.push(...sampled);
    }
    return { points, bridgeSampleCount };
}

export function closestPointIndex(points, position, from = 0, to = points.length - 1) {
    let nearest = from;
    let nearestDistance = Infinity;
    for (let index = from; index <= to; index += 1) {
        const distance = (points[index].x - position.x) ** 2 +
            (points[index].z - position.z) ** 2;
        if (distance >= nearestDistance) continue;
        nearest = index;
        nearestDistance = distance;
    }
    return nearest;
}

function offsetToLane(points, offset) {
    if (Math.abs(offset) < 1e-6) return points.map((point) => point.clone());
    return points.map((point, index) => {
        const before = points[Math.max(0, index - 1)];
        const after = points[Math.min(points.length - 1, index + 1)];
        const tangentX = after.x - before.x;
        const tangentZ = after.z - before.z;
        const length = Math.hypot(tangentX, tangentZ) || 1;
        return point.clone().add(new THREE.Vector3(
            -tangentZ / length * offset,
            0,
            tangentX / length * offset,
        ));
    });
}

/**
 * Produces the actual vehicle centreline used by gameplay: curved road samples,
 * the authored bridge elevation, and a lane-centre offset. Coordinates remain
 * in the road graph's local space.
 */
export function buildRoadVehicleRoute(network, start, end, {
    spacing = DEFAULT_SPACING,
    laneSide = 'left',
    laneOffset = null,
    heightOffset = 0.025,
} = {}) {
    const graph = graphFor(network);
    const options = optionsFor(network);
    const ids = shortestRoadNodeIds(network, start, end);
    if (!graph || !ids?.length) return null;

    const sampledIds = [...ids];
    const first = graph.nodes.find((node) => node.id === sampledIds[0]);
    const last = graph.nodes.find((node) => node.id === sampledIds.at(-1));
    if (!first || !last) return null;
    const before = closestIncidentNeighbour(graph, first, start, sampledIds[1] ?? null);
    const after = closestIncidentNeighbour(graph, last, end, sampledIds.at(-2) ?? null);
    if (before) sampledIds.unshift(before.id);
    if (after) sampledIds.push(after.id);

    let sampled;
    if (sampledIds.length === 1) {
        sampled = { points: [first.pos.clone()], bridgeSampleCount: 0 };
    } else {
        sampled = sampleRuns(
            graph,
            sampledIds,
            Math.max(0.4, Number(spacing) || DEFAULT_SPACING),
            Number(options.bridgeH) || DEFAULT_BRIDGE_HEIGHT,
        );
    }
    if (!sampled?.points.length) return null;

    const startIndex = closestPointIndex(sampled.points, start);
    const endIndex = closestPointIndex(sampled.points, end, startIndex);
    const trimmed = sampled.points.slice(startIndex, Math.max(startIndex, endIndex) + 1);
    if (trimmed.length < 2 && sampled.points.length > 1) {
        trimmed.push(sampled.points[Math.min(sampled.points.length - 1, startIndex + 1)].clone());
    }

    const width = Number(options.width) || DEFAULT_WIDTH;
    const lanes = Math.max(1, Number(options.lanes) || DEFAULT_LANES);
    const resolvedLaneOffset = laneOffset == null
        ? width / lanes / 2 * (laneSide === 'right' ? -1 : 1)
        : Number(laneOffset) || 0;
    const points = offsetToLane(trimmed, resolvedLaneOffset);
    for (const point of points) point.y += heightOffset;
    const maximumElevation = Math.max(...points.map((point) => point.y));
    const elevatedSamples = points.filter((point) => point.y > 0.15).length;

    return {
        ids,
        sampledIds,
        points,
        laneOffset: resolvedLaneOffset,
        bridgeSampleCount: elevatedSamples,
        maximumElevation,
        curved: points.length > ids.length,
    };
}

export function sampleCurvedVehicleConnector(controlPoints, spacing = DEFAULT_SPACING) {
    const controls = controlPoints
        .filter(Boolean)
        .map((point) => point.clone());
    if (controls.length < 2) return controls;
    let approximateLength = 0;
    for (let index = 1; index < controls.length; index += 1) {
        approximateLength += controls[index].distanceTo(controls[index - 1]);
    }
    const count = Math.max(2, Math.ceil(approximateLength / Math.max(0.4, spacing)));
    if (controls.length === 2) return densify(controls, spacing);
    return new THREE.CatmullRomCurve3(controls, false, 'centripetal').getSpacedPoints(count);
}
