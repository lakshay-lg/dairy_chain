// Authoring values stay live in the animation routes. Nothing is saved implicitly.
const registries = new WeakMap();
const pointEntries = new WeakMap();
const overrides = new Map();
const pendingDefinitions = new WeakMap();
const sequenceUpdates = new WeakMap();
let authoringEnabled = false;

function registerPendingPoints(director) {
    const definitions = pendingDefinitions.get(director) ?? [];
    pendingDefinitions.delete(director);
    for (const { values, prefix } of definitions) registerNavigationPoints(director, values, prefix);
}

export function setNavigationAuthoringEnabled(enabled, directors = []) {
    authoringEnabled = Boolean(enabled);
    for (const director of directors.filter((item) => item && !item.disposed)) {
        if (authoringEnabled) registerPendingPoints(director);
        for (const sequence of director.sequences ?? []) {
            if (authoringEnabled) registerNavigationSequence(sequence);
            else if (overrides.size === 0 && sequenceUpdates.has(sequence)) {
                sequence.update = sequenceUpdates.get(sequence);
                sequenceUpdates.delete(sequence);
            }
        }
    }
}

export function navigationEntries(director) {
    if (!registries.has(director)) registries.set(director, new Map());
    return registries.get(director);
}

export function registerNavigationPoints(director, values, prefix = 'anchors') {
    // Keep only references until authoring is explicitly opened. No traversal in normal play.
    if (!authoringEnabled && overrides.size === 0) {
        const definitions = pendingDefinitions.get(director) ?? [];
        definitions.push({ values, prefix });
        pendingDefinitions.set(director, definitions);
        return;
    }
    const entries = navigationEntries(director);
    const visit = (value, name) => {
        if (value?.isVector3) {
            if (pointEntries.has(value)) {
                entries.set(name, pointEntries.get(value));
                return;
            }
            const key = `${director.constructor.name}/${name}`;
            const entry = { key, name, point: value, original: value.toArray(), heading: null };
            const saved = overrides.get(key);
            if (saved) { value.fromArray(saved.position); entry.heading = saved.heading; }
            entries.set(name, entry);
            pointEntries.set(value, entry);
        } else if (value && typeof value === 'object') {
            for (const [key, child] of Object.entries(value)) visit(child, `${name}.${key}`);
            if (Array.isArray(value)) value.forEach((point, index) => {
                const entry = pointEntries.get(point);
                if (entry && index > 0 && value[index - 1]?.isVector3) entry.previous = value[index - 1];
            });
        }
    };
    visit(values, prefix);
}

export function navigationHeading(target, fallback) {
    const heading = pointEntries.get(target)?.heading;
    return Number.isFinite(heading) ? heading * Math.PI / 180 : fallback;
}

export function registerNavigationSequence(sequence) {
    if ((!authoringEnabled && overrides.size === 0) || sequenceUpdates.has(sequence)) return;
    const { director, actor, stages } = sequence;
    registerPendingPoints(director);
    // Geometry identifies repeatable routes without relying on execution counters.
    const identity = (point) => {
        if (!point) return null;
        const entry = pointEntries.get(point) ?? [...navigationEntries(director).values()]
            .find((candidate) => candidate.point.equals(point));
        return entry && !entry.name.includes('/route-') ? entry.key : entry?.original ?? point.toArray();
    };
    const signature = stages.map((stage) => [stage.kind, stage.pose, stage.path?.map(identity),
        identity(stage.destination), identity(stage.faceTarget)]);
    let hash = 2166136261;
    for (const char of JSON.stringify(signature)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
    const prefix = `${actor.id ?? actor.prefix}/route-${(hash >>> 0).toString(36)}`;
    stages.forEach((stage, index) => {
        const entries = navigationEntries(director);
        const canonical = (point, name) => {
            if (!point) return point;
            const match = pointEntries.get(point) ?? entries.get(name)
                ?? [...entries.values()].find((entry) => entry.point.equals(point));
            if (match) return match.point;
            registerNavigationPoints(director, point, name);
            return point;
        };
        const name = `${prefix}/stage-${index + 1}-${stage.pose ?? stage.kind}`;
        if (stage.path) stage.path = stage.path.map((point, i) => canonical(point, `${name}.path.${i}`));
        if (stage.destination) stage.destination = canonical(stage.destination, `${name}.destination`);
        if (stage.faceTarget) stage.faceTarget = canonical(stage.faceTarget, `${name}.faceTarget`);
        registerNavigationPoints(director, {
            path: stage.path, destination: stage.destination, faceTarget: stage.faceTarget,
        }, `${prefix}/stage-${index + 1}-${stage.pose ?? stage.kind}`);
    });
    sequenceUpdates.set(sequence, sequence.update);
    const update = sequence.update.bind(sequence);
    sequence.update = (delta) => {
        if (director.navigationPaused) return;
        const data = sequence.data ?? sequence.stageData;
        const stage = sequence.stage;
        const target = stage?.kind === 'move'
            ? data?.destination ?? stage.path?.[data?.waypoint ?? 0]
            : stage?.faceTarget;
        actor.navigationHeading = navigationHeading(target, undefined);
        update(delta);
        actor.navigationHeading = undefined;
    };
    if (sequence.stage?.navigate || sequence.stage?.navigateEach) {
        const stage = sequence.stage;
        sequence.data.authoredPath = stage.path ?? [];
        sequence.data.destination = stage.navigateEach
            ? stage.path?.[sequence.data.authoredWaypoint ?? 0]
            : stage.destination ?? stage.path?.at(-1);
        sequence.replanCurrentLeg?.();
    }
}

export function editNavigationEntry(entry, position, heading) {
    if (!Array.isArray(position) || position.length !== 3 || !position.every(Number.isFinite)
        || (heading !== null && !Number.isFinite(heading))) throw new Error('Invalid navigation point');
    entry.point.fromArray(position);
    entry.heading = heading;
    overrides.set(entry.key, { position: [...position], heading });
}

export function exportNavigation() {
    return { version: 1, points: Object.fromEntries(overrides) };
}

export function validateNavigation(data) {
    if (data?.version !== 1 || !data.points || typeof data.points !== 'object' || Array.isArray(data.points)) {
        throw new Error('Expected a version 1 NPC navigation file');
    }
    for (const value of Object.values(data.points)) {
        if (!Array.isArray(value?.position) || value.position.length !== 3 || !value.position.every(Number.isFinite)
            || (value.heading !== null && !Number.isFinite(value.heading))) throw new Error('Invalid navigation point');
    }
}

export function importNavigation(data, directors = []) {
    validateNavigation(data);
    for (const [key, value] of Object.entries(data.points)) overrides.set(key, value);
    for (const director of directors.filter(Boolean)) {
        registerPendingPoints(director);
        for (const entry of navigationEntries(director).values()) {
            const value = overrides.get(entry.key);
            if (value) editNavigationEntry(entry, value.position, value.heading);
        }
    }
}

export async function loadProjectNavigation() {
    const response = await fetch('./public/assets/scene-edits/npc-navigation.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Navigation layout could not be loaded (${response.status})`);
    importNavigation(await response.json());
}
