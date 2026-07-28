// Data-only vegetation species definitions. Imports nothing so it can be read
// from a test fixture, from the generator, and from the editor GUI alike.
//
// `form` selects which builder in vegetation-generator.js handles the species.
// One algorithm cannot honestly cover both an oak and a cattail, so there are
// six; they share every helper and differ only in how anchors are laid out.
//
// `budget` is [lod0, lod1, lod2] triangle CAPS, asserted by the test suite. They
// are ceilings, not targets — coming in under is fine and desirable.
//
// `sway` is the wind coefficient for this species, 0 = rigid. It scales the
// baked per-vertex swayWeight, so a value here is comparable across species
// regardless of their height.
//
// `collider` non-null means the trunk blocks the player. Everything the player
// should walk through leaves it null.

export const SPECIES_PRESETS = Object.freeze({
    broadleaf: {
        id: 'broadleaf', label: 'Broadleaf Tree', group: 'Core trees', form: 'tree',
        trunk: { height: [4.4, 6.6], baseRadius: 0.28, taper: 0.5, sides: 7, lean: 0.06, segments: 3 },
        branches: { levels: 2, perLevel: [4, 3], spread: [0.55, 0.85], lengthFactor: [0.46, 0.34], sides: 5 },
        canopy: { clusters: 8, radius: [1.0, 1.65], spread: 1.9, rise: [0.5, 1.0], detail: 1 },
        bark: { top: 0x6b5238, bottom: 0x4a3928 },
        foliage: { top: 0x74a842, bottom: 0x33562a },
        budget: [1800, 550, 90], collider: { radiusScale: 1.15 },
        boundsMax: { radius: 4.5, height: 12.8 }, sway: 0.09,
    },
    conifer: {
        id: 'conifer', label: 'Conifer', group: 'Core trees', form: 'tree',
        trunk: { height: [6.0, 8.4], baseRadius: 0.24, taper: 0.35, sides: 6, lean: 0.02, segments: 3 },
        branches: { levels: 1, perLevel: [5], spread: [1.05], lengthFactor: [0.3], sides: 4 },
        canopy: { clusters: 6, radius: [0.85, 1.6], spread: 0.55, rise: [0.25, 0.98], detail: 0, cone: true },
        bark: { top: 0x5a4530, bottom: 0x3d2f20 },
        foliage: { top: 0x2f5d3a, bottom: 0x1e3f27 },
        budget: [900, 300, 60], collider: { radiusScale: 1.1 },
        boundsMax: { radius: 3.4, height: 10.9 }, sway: 0.045,
    },
    birch: {
        id: 'birch', label: 'Birch', group: 'Core trees', form: 'tree',
        trunk: { height: [5.6, 7.8], baseRadius: 0.17, taper: 0.62, sides: 6, lean: 0.09, segments: 4 },
        branches: { levels: 2, perLevel: [3, 2], spread: [0.4, 0.7], lengthFactor: [0.38, 0.3], sides: 4 },
        canopy: { clusters: 8, radius: [0.8, 1.35], spread: 1.5, rise: [0.55, 1.0], detail: 1 },
        bark: { top: 0xd8d2c4, bottom: 0xa9a293 },
        foliage: { top: 0x8cbf52, bottom: 0x4a7a30 },
        budget: [1400, 450, 80], collider: { radiusScale: 1.2 },
        boundsMax: { radius: 3.9, height: 14.6 }, sway: 0.12,
    },
    shrub: {
        id: 'shrub', label: 'Shrub', group: 'Bushes', form: 'bush',
        trunk: { height: [0.18, 0.3], baseRadius: 0.07, taper: 0.7, sides: 5, lean: 0.1, segments: 1 },
        branches: null,
        canopy: { clusters: 5, radius: [0.42, 0.7], spread: 0.55, rise: [0.1, 0.7], detail: 1 },
        bark: { top: 0x54452f, bottom: 0x3d3222 },
        foliage: { top: 0x5f9440, bottom: 0x355926 },
        budget: [500, 300, 40], collider: null,
        boundsMax: { radius: 1.2, height: 1.3 }, sway: 0.16,
    },
    floweringBush: {
        id: 'floweringBush', label: 'Flowering Bush', group: 'Bushes', form: 'bush',
        trunk: { height: [0.16, 0.26], baseRadius: 0.06, taper: 0.7, sides: 5, lean: 0.12, segments: 1 },
        branches: null,
        // The colour ramp does the blooms: the occlusion ramp already puts `top`
        // on outward-facing crown faces, so a pink top reads as flowers over
        // green shade with no extra mechanism.
        canopy: { clusters: 5, radius: [0.36, 0.62], spread: 0.5, rise: [0.1, 0.75], detail: 1 },
        bark: { top: 0x54452f, bottom: 0x3d3222 },
        foliage: { top: 0xd07fae, bottom: 0x3a6029 },
        budget: [600, 300, 45], collider: null,
        boundsMax: { radius: 1.1, height: 1.2 }, sway: 0.16,
    },
    fern: {
        id: 'fern', label: 'Fern', group: 'Bushes', form: 'blades',
        trunk: null, branches: null,
        canopy: { clusters: 9, radius: [0.34, 0.58], spread: 0.12, rise: [0.0, 0.3], detail: 0, arch: 0.75, width: 0.11 },
        bark: null,
        foliage: { top: 0x6fae4a, bottom: 0x3c6b28 },
        budget: [350, 120, 30], collider: null,
        boundsMax: { radius: 0.5, height: 0.2 }, sway: 0.22,
    },
    willow: {
        id: 'willow', label: 'Willow', group: 'Riverside', form: 'tree',
        trunk: { height: [3.4, 4.8], baseRadius: 0.34, taper: 0.55, sides: 7, lean: 0.14, segments: 3 },
        branches: { levels: 2, perLevel: [5, 4], spread: [0.75, 1.15], lengthFactor: [0.5, 0.42], sides: 4 },
        canopy: { clusters: 6, radius: [1.1, 1.7], spread: 2.1, rise: [0.6, 1.0], detail: 1, droop: { count: 22, segments: 4, length: [1.4, 2.6], sides: 3, width: 0.06 } },
        bark: { top: 0x6a5a42, bottom: 0x46392a },
        foliage: { top: 0x9cbf63, bottom: 0x5c7f3c },
        budget: [2200, 700, 110], collider: { radiusScale: 1.15 },
        boundsMax: { radius: 5.9, height: 10.1 }, sway: 0.15,
    },
    cattails: {
        id: 'cattails', label: 'Cattails', group: 'Riverside', form: 'blades',
        trunk: null, branches: null,
        canopy: { clusters: 7, radius: [0.9, 1.5], spread: 0.16, rise: [0.0, 0.2], detail: 0, arch: 0.25, width: 0.055, vertical: true },
        bark: null,
        foliage: { top: 0x93a95c, bottom: 0x5d6b34 },
        budget: [250, 90, 24], collider: null,
        boundsMax: { radius: 0.4, height: 1.4 }, sway: 0.24,
    },
    deadTree: {
        id: 'deadTree', label: 'Dead Tree', group: 'Deadwood', form: 'tree',
        trunk: { height: [3.8, 5.6], baseRadius: 0.26, taper: 0.42, sides: 6, lean: 0.16, segments: 3 },
        branches: { levels: 2, perLevel: [4, 3], spread: [0.8, 1.1], lengthFactor: [0.44, 0.32], sides: 4 },
        canopy: null,
        bark: { top: 0x6f6355, bottom: 0x4a4238 },
        foliage: null,
        budget: [700, 240, 50], collider: { radiusScale: 1.15 },
        boundsMax: { radius: 3.4, height: 8.6 }, sway: 0,
    },
    stump: {
        id: 'stump', label: 'Stump', group: 'Deadwood', form: 'stump',
        trunk: { height: [0.34, 0.62], baseRadius: 0.32, taper: 0.82, sides: 9, lean: 0.04, segments: 3 },
        branches: null, canopy: null,
        bark: { top: 0x6f6355, bottom: 0x463f34 },
        foliage: null,
        budget: [200, 70, 30], collider: null,
        boundsMax: { radius: 0.7, height: 0.8 }, sway: 0,
    },
    fallenLog: {
        id: 'fallenLog', label: 'Fallen Log', group: 'Deadwood', form: 'log',
        trunk: { height: [2.2, 3.6], baseRadius: 0.23, taper: 0.85, sides: 8, lean: 0.1, segments: 3 },
        branches: null, canopy: null,
        bark: { top: 0x655a4a, bottom: 0x413a30 },
        foliage: null,
        budget: [260, 90, 24], collider: null,
        boundsMax: { radius: 2.1, height: 0.8 }, sway: 0,
    },
    hedgeSegment: {
        id: 'hedgeSegment', label: 'Hedge Segment', group: 'Hedges', form: 'hedge',
        trunk: { height: [0.2, 0.3], baseRadius: 0.06, taper: 0.8, sides: 4, lean: 0, segments: 1 },
        branches: null,
        canopy: { clusters: 5, radius: [0.5, 0.66], spread: 1.5, rise: [0.35, 0.8], detail: 1, along: 2.2 },
        bark: { top: 0x4a3c2a, bottom: 0x352b1e },
        foliage: { top: 0x4f8036, bottom: 0x2c4a20 },
        budget: [440, 300, 36],
        // A hedge is a wall, not a trunk: its blocking extent is the canopy's
        // run (`canopy.along`), not the token 0.06 stem `buildSkeleton` needs
        // as a foliage anchor. `span` tells vegetation-field.js's
        // rebuildCollider() to emit several prisms along the run instead of
        // one — see the comment there for why a single hexagonal prism cannot
        // represent a hedge. `radius` is an explicit absolute override
        // (rather than trunk-derived `radiusScale`) because the trunk radius
        // is meaningless for this species.
        collider: { span: 2.2, radius: 0.55 },
        boundsMax: { radius: 2.1, height: 1.4 }, sway: 0.07,
    },
});

// Display order for the editor dropdown.
export const SPECIES_IDS = Object.freeze([
    'broadleaf', 'conifer', 'birch',
    'shrub', 'floweringBush', 'fern',
    'willow', 'cattails',
    'deadTree', 'stump', 'fallenLog', 'hedgeSegment',
]);

// Membership for the randomizing dropdown entries. Willow and the dead tree
// count as trees; the fern counts as a bush.
export const PICKER_GROUPS = Object.freeze({
    tree: Object.freeze(['broadleaf', 'conifer', 'birch', 'willow', 'deadTree']),
    bush: Object.freeze(['shrub', 'floweringBush', 'fern']),
    all: SPECIES_IDS,
});
