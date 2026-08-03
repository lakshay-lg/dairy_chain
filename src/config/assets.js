const ASSET_ROOT = './public/assets';

export const ASSETS = Object.freeze({
    models: Object.freeze({
        environments: Object.freeze({
            lowPolyFarm: `${ASSET_ROOT}/models/environments/low-poly-farm-scene.glb`,
            originalMainMap: `${ASSET_ROOT}/models/environments/original-main-map.glb`,
            optimizedMainMap: `${ASSET_ROOT}/models/environments/optimized-main-map.glb`,
            finalFarm: `${ASSET_ROOT}/models/environments/final-farm-scene.glb`,
            finalFarmCopy: `${ASSET_ROOT}/models/environments/final-farm-scene-copy.glb`,
            mountainRiver: `${ASSET_ROOT}/models/environments/mountain-river-runtime.glb`,
        }),
        facilities: Object.freeze({
            coldStorageExterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/cold_storage_core.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/cold_storage_exterior_lod0.glb`,
                lod1: `${ASSET_ROOT}/models/facilities/cold_storage_exterior_lod1.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/cold_storage_exterior_lod2.glb`,
            }),
            coldStorageInterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/cold_storage_dc_interior_core.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/cold_storage_dc_interior_lod0.glb`,
                lod1: `${ASSET_ROOT}/models/facilities/cold_storage_dc_interior_lod1.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/cold_storage_dc_interior_lod2.glb`,
                contract: Object.freeze({
                    spawnAnchor: 'DC_INTERIOR_SPAWN_MAIN',
                    exitTrigger: 'TRIGGER_DC_INTERIOR_EXIT',
                    exteriorEntryTrigger: 'COLD_STORAGE_GATE_ENTRY_TRIGGER',
                    exteriorReturnAnchor: 'COLD_STORAGE_EXTERIOR_RETURN_MAIN',
                    interactionPrefixes: Object.freeze(['INTERACT_DC_']),
                    screenPrefixes: Object.freeze([
                        'DISPLAY_DC_',
                        'DC_LOGISTICS_COMPUTER_SCREEN',
                    ]),
                    // Keep the player clear of the overlapping exit trigger and
                    // start with the camera looking into the reception hall.
                    spawnOffset: Object.freeze([0, 0, -1]),
                    entryCameraOffset: Object.freeze([0, 2.2, 2]),
                    // The authored trigger sits behind a solid front-wall
                    // section. Put it inside the visible Dock 03 doorway.
                    exitTriggerPosition: Object.freeze([8, 2.25, 6.05]),
                    openPassages: Object.freeze([
                        Object.freeze({
                            id: 'reception-cold-storage-gate',
                            colliderNames: Object.freeze([
                                'COLLIDER_DC_COLD_STORAGE_GATE',
                                'COLLIDER_DC_PARTITION_FRONT',
                            ]),
                            visualNames: Object.freeze([
                                'DC_COLD_STORAGE_GATE_EMERGENCY_RELEASE',
                                'DC_COLD_STORAGE_GATE_HANDLE_BAR',
                                'DC_COLD_STORAGE_GATE_HANDLE_BOTTOM',
                                'DC_COLD_STORAGE_GATE_HANDLE_TOP',
                                'DC_COLD_STORAGE_GATE_KICK_PLATE',
                                'DC_COLD_STORAGE_GATE_PANEL',
                                'DC_COLD_STORAGE_GATE_SEAM_01',
                                'DC_COLD_STORAGE_GATE_SEAM_02',
                                'DC_COLD_STORAGE_GATE_SEAM_03',
                                'DC_LOD1_PARTITION_FRONT',
                                'DC_LOD1_PARTITION_REAR',
                                'DC_LOD2_PARTITION',
                            ]),
                            // The authored front partition is one solid box
                            // behind the door. Replace it with a side section
                            // and header so the 2.92 m opening is truly walkable.
                            replacementColliders: Object.freeze([
                                Object.freeze({
                                    name: 'COLLIDER_DC_PARTITION_FRONT_REMAINDER',
                                    position: Object.freeze([1, 4.2, 2.76]),
                                    size: Object.freeze([0.28, 6, 7.78]),
                                }),
                                Object.freeze({
                                    name: 'COLLIDER_DC_PARTITION_GATE_HEADER',
                                    position: Object.freeze([1, 5.815, -2.59]),
                                    size: Object.freeze([0.28, 2.77, 2.92]),
                                }),
                            ]),
                        }),
                        Object.freeze({
                            id: 'exterior-exit-dock-03',
                            colliderNames: Object.freeze([
                                'COLLIDER_DC_DOCK_03_DOOR',
                            ]),
                            visualNames: Object.freeze([
                                'DC_DOCK_03_SECTIONAL_DOOR',
                            ]),
                        }),
                    ]),
                    runtimeLighting: Object.freeze({
                        hemisphereSky: 0xeaf6ff,
                        hemisphereGround: 0x394957,
                        hemisphereIntensity: 0.8,
                        keyColor: 0xe8f5ff,
                        keyIntensity: 1,
                        keyPosition: Object.freeze([8, 18, 10]),
                        keyTarget: Object.freeze([0, 1, 0]),
                    }),
                }),
            }),
            mccExteriorIndustrial: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/mcc_exterior_industrial_core.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/mcc_exterior_industrial_lod0.glb`,
                lod1: `${ASSET_ROOT}/models/facilities/mcc_exterior_industrial_lod1.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/mcc_exterior_industrial_lod2.glb`,
            }),
            // The MCC interior is a separate ENVIRONMENT, not a facility LOD set.
            // It is never streamed by proximity and is never parented to the
            // exterior facility root or its THREE.LOD — entering is an explicit
            // transition. `lod0/1/2` here are complete alternative interiors
            // chosen once at load time by device tier, not distance.
            mccInterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/mcc_interior_core.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/mcc_interior_lod0.glb`,
                lod1: `${ASSET_ROOT}/models/facilities/mcc_interior_lod1.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/mcc_interior_lod2.glb`,
                contract: Object.freeze({
                    spawnAnchor: 'MCC_INTERIOR_SPAWN_MAIN',
                    exitTrigger: 'TRIGGER_MCC_INTERIOR_EXIT',
                    exteriorEntryTrigger: 'MCC_GATE_ENTRY_TRIGGER',
                    exteriorReturnAnchor: 'MCC_EXTERIOR_RETURN_MAIN',
                    interactionPrefixes: Object.freeze(['INTERACT_MCC_']),
                    screenPrefixes: Object.freeze(['DISPLAY_MCC_', 'SCREEN_MCC_']),
                    // Only LOD0 uses the spacious V3 dispatch expansion. Its
                    // visual walls moved from x=-11 to x=-26, while the core
                    // retained the old divider and equipment boxes. Open that
                    // divider and extend the collidable floor into the room.
                    tierOpenPassages: Object.freeze({
                        0: Object.freeze([
                            Object.freeze({
                                id: 'mcc-lod0-dispatch-expansion',
                                colliderNames: Object.freeze([
                                    'COLLIDER_MCC_DISPATCH_CONTROL',
                                    'COLLIDER_MCC_DISPATCH_TANK',
                                    'COLLIDER_MCC_DUMP_TANK',
                                    'COLLIDER_MCC_FILTER_PUMP',
                                    'COLLIDER_MCC_HOLDING_A',
                                    'COLLIDER_MCC_HOLDING_B',
                                    'COLLIDER_MCC_PHE',
                                    'COLLIDER_MCC_WALL_LEFT_FRONT',
                                    'COLLIDER_MCC_WALL_LEFT_REAR',
                                ]),
                                replacementColliders: Object.freeze([
                                    Object.freeze({
                                        name: 'COLLIDER_MCC_DISPATCH_EXPANSION_FLOOR',
                                        position: Object.freeze([-18.825, 0.5, -1.1]),
                                        size: Object.freeze([15.65, 0.22, 16]),
                                    }),
                                    Object.freeze({
                                        name: 'COLLIDER_MCC_LOD0_DUMP_VISIBLE',
                                        position: Object.freeze([-2.869, 1.539, 3.233]),
                                        size: Object.freeze([5.213, 1.76, 3.267]),
                                    }),
                                    Object.freeze({
                                        name: 'COLLIDER_MCC_LOD0_FILTER_VISIBLE',
                                        position: Object.freeze([-6.916, 1.303, 3.266]),
                                        size: Object.freeze([1.12, 0.676, 0.704]),
                                    }),
                                    Object.freeze({
                                        name: 'COLLIDER_MCC_LOD0_PHE_VISIBLE',
                                        position: Object.freeze([-12.779, 2, 2.621]),
                                        size: Object.freeze([2.055, 2.475, 1.501]),
                                    }),
                                    Object.freeze({
                                        name: 'COLLIDER_MCC_LOD0_PUMP_VISIBLE',
                                        position: Object.freeze([-1, 1.275, -5.55]),
                                        size: Object.freeze([1, 1.07, 0.64]),
                                    }),
                                    Object.freeze({
                                        name: 'COLLIDER_MCC_LOD0_DISPATCH_TANK_VISIBLE',
                                        shape: 'cylinder',
                                        position: Object.freeze([-22.047, 3.957, 0.163]),
                                        rotation: Object.freeze([Math.PI / 2, 0, 0]),
                                        radius: 2.7,
                                        height: 9.557,
                                        radialSegments: 16,
                                    }),
                                ]),
                            }),
                        ]),
                    }),
                    // These large authored ceiling slabs obstruct the
                    // third-person interior camera. Hide their equivalent
                    // nodes in every visual tier while retaining the roof,
                    // walls, and the separate IoT-room ceiling.
                    hiddenVisualSuffixes: Object.freeze([
                        '_ARCH_CEILING_FRONT',
                        '_ARCH_CEILING_REAR',
                        '_ARCH_HEIGHT_TRANSITION',
                    ]),
                    // The authored marker sits only ~1 m inside the front wall.
                    // Step into the room before framing the third-person camera,
                    // otherwise some exterior camera headings start inside it.
                    spawnOffset: Object.freeze([0, 0, -1.5]),
                    entryCameraOffset: Object.freeze([0, 2.2, 2]),
                    runtimeLighting: Object.freeze({
                        hemisphereSky: 0xf4f7ff,
                        hemisphereGround: 0x454b52,
                        hemisphereIntensity: 0.7,
                        keyColor: 0xfff4dd,
                        keyIntensity: 0.9,
                        keyPosition: Object.freeze([12, 18, 8]),
                        keyTarget: Object.freeze([-4, 1, 0]),
                    }),
                }),
            }),
            mppExterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/mpp_exterior_core.glb`,
                vehicles: `${ASSET_ROOT}/models/facilities/mpp_exterior_vehicles.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/mpp_exterior_lod0.glb`,
                lod1: `${ASSET_ROOT}/models/facilities/mpp_exterior_lod1.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/mpp_exterior_lod2.glb`,
            }),
            // The MPP interior follows the same full-environment lifecycle as
            // the MCC interior. Its source intentionally has no LOD1; medium
            // quality therefore selects the complete mobile LOD2 alternative.
            mppInterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/mpp_interior_core.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/mpp_interior_lod0.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/mpp_interior_lod2.glb`,
                contract: Object.freeze({
                    // Enter and leave through the raw-receiving door selected
                    // in the authored MPP scene. The pivot is centred vertically
                    // in the door, so the offset moves the capsule down to the
                    // floor and 2.9 m inward instead of spawning it in the leaf.
                    spawnAnchor: 'PIVOT_MPP_RAW_RECEIVING_DOOR',
                    spawnOffset: Object.freeze([0, -3, -2.9]),
                    exitTrigger: 'COLLIDER_MPP_RAW_RECEIVING_DOOR',
                    exteriorEntryTrigger: 'MPP_GATE_ENTRY_TRIGGER',
                    exteriorReturnAnchor: 'MPP_EXTERIOR_RETURN_MAIN',
                    interactionPrefixes: Object.freeze(['INTERACT_MPP_']),
                    focusPrefixes: Object.freeze(['FOCUS_MPP_']),
                    screenPrefixes: Object.freeze(['SCREEN_MPP_']),
                    tierFallbacks: Object.freeze({ 1: 2 }),
                    // The old reception proxy is one solid rectangle around an
                    // L-shaped counter. Use the named visible batches below so
                    // collision follows the actual counter and equipment.
                    disabledColliderNames: Object.freeze([
                        'COLLIDER_MPP_RECEPTION_DESK',
                    ]),
                    tierVisualColliderNames: Object.freeze({
                        0: Object.freeze([
                            'MPP_STATIC_RAW_RECEPTION',
                            'MPP_STATIC_PASTEURIZATION',
                            'MPP_STATIC_PACKAGING',
                            'MPP_STATIC_CHILLING_STORAGE',
                        ]),
                        2: Object.freeze([
                            'MPP_LOD2_RAW_RECEPTION_PROXY',
                            'MPP_LOD2_PASTEURIZATION_PROXY',
                            'MPP_LOD2_PACKAGING_PROXY',
                            'MPP_LOD2_HOLDING_CHILLING_PROXY',
                        ]),
                    }),
                    openPassages: Object.freeze([
                        Object.freeze({
                            id: 'cold-storage-airlock',
                            colliderNames: Object.freeze([
                                'COLLIDER_MPP_COLD_AIRLOCK_INNER_DOOR',
                                'COLLIDER_MPP_COLD_AIRLOCK_OUTER_DOOR',
                            ]),
                            visualNames: Object.freeze([
                                'MPP_COLD_AIRLOCK_INNER_DOOR',
                                'MPP_COLD_AIRLOCK_OUTER_DOOR',
                                'MPP_LOD2_AIRLOCK_PROXY',
                            ]),
                        }),
                    ]),
                    runtimeLighting: Object.freeze({
                        hemisphereSky: 0xf4f7ff,
                        hemisphereGround: 0x46515b,
                        hemisphereIntensity: 0.85,
                        keyColor: 0xfff4dd,
                        keyIntensity: 1.1,
                        keyPosition: Object.freeze([35, 45, 20]),
                        keyTarget: Object.freeze([10, 0, 0]),
                    }),
                }),
            }),
        }),
        animals: Object.freeze({
            cow: Object.freeze({
                lod0: `${ASSET_ROOT}/models/animals/refined/dairy-cow-lod0.glb`,
                lod1: `${ASSET_ROOT}/models/animals/refined/dairy-cow-lod1.glb`,
                lod2: `${ASSET_ROOT}/models/animals/refined/dairy-cow-lod2.glb`,
            }),
            // Refined farm hen, same authoring convention as the dairy cow:
            // metres, Y-up, feet on the origin plane (minY = 0), so it needs no
            // scale multiplier and no corrective rotation. Replaces the old
            // hen-rigged-animated.glb, which was 464x237x490 units with its
            // origin 118 units below the feet and therefore needed a 0.01 scale
            // hack, an -88.5 degree X rotation, and a hand-tuned Y offset.
            // Carries 5 clips (Idle, Walk, Look, WingFlap, Eat) against the old
            // model's 3 — the wander state machine already had a 'look' branch
            // that the old asset could never satisfy.
            hen: Object.freeze({
                lod0: `${ASSET_ROOT}/models/animals/refined/farm-hen-lod0.glb`,
                lod1: `${ASSET_ROOT}/models/animals/refined/farm-hen-lod1.glb`,
                lod2: `${ASSET_ROOT}/models/animals/refined/farm-hen-lod2.glb`,
            }),
            milkRunChicken: `${ASSET_ROOT}/models/animals/milk-run-chicken.glb`,
            highPolyHens: `${ASSET_ROOT}/models/animals/hens-high-poly.glb`,
            skCow: `${ASSET_ROOT}/models/animals/sk-cow.glb`,
        }),
        props: Object.freeze({
            windmill: `${ASSET_ROOT}/models/props/windmill-spinning.glb`,
        }),
    }),
    textures: Object.freeze({
        terrain: Object.freeze({
            diffuse: `${ASSET_ROOT}/textures/terrain/aerial-grass-rock-diffuse-1k.jpg`,
            displacement: `${ASSET_ROOT}/textures/terrain/aerial-grass-rock-displacement-1k.png`,
            normal: `${ASSET_ROOT}/textures/terrain/aerial-grass-rock-normal-gl-1k.exr`,
            roughness: `${ASSET_ROOT}/textures/terrain/aerial-grass-rock-roughness-1k.jpg`,
        }),
        road: `${ASSET_ROOT}/textures/road/road-3-5x9.png`,
        cow: Object.freeze({
            baseColor: `${ASSET_ROOT}/textures/animals/cow/base-color.jpg`,
            normal: `${ASSET_ROOT}/textures/animals/cow/normal.jpg`,
            roughness: `${ASSET_ROOT}/textures/animals/cow/roughness.jpg`,
        }),
    }),
});

export const SCENES = Object.freeze({
    ORIGINAL_MAIN_MAP: ASSETS.models.environments.originalMainMap,
    OPTIMIZED_MAIN_MAP: ASSETS.models.environments.optimizedMainMap,
    LOW_POLY_FARM: ASSETS.models.environments.lowPolyFarm,
    FINAL_FARM: ASSETS.models.environments.finalFarm,
    MOUNTAIN_RIVER: ASSETS.models.environments.mountainRiver,
    GRASS_TEST: 'procedural:grass-test',
    LOW_POLY_HILL: 'procedural:low-poly-hill',
    SMALL_HILL_BASE: 'procedural:small-hill-base',
    WATER_POND_TEST: 'procedural:water-pond-test',
    CROP_FARM_TEST: 'procedural:crop-farm-test',
});

export const SCENE_OPTIONS = Object.freeze({
    'Original Main Map': SCENES.ORIGINAL_MAIN_MAP,
    'Optimized Main Map': SCENES.OPTIMIZED_MAIN_MAP,
    'Low-Poly Farm': SCENES.LOW_POLY_FARM,
    'Final Farm': SCENES.FINAL_FARM,
    'Mountain River Waterfall': SCENES.MOUNTAIN_RIVER,
    'Grass Test': SCENES.GRASS_TEST,
    'Low-Poly Hill': SCENES.LOW_POLY_HILL,
    'Small Hill Base': SCENES.SMALL_HILL_BASE,
    'Water Pond Test': SCENES.WATER_POND_TEST,
    'Crop Farm Test': SCENES.CROP_FARM_TEST,
});

export const DEFAULT_SCENE = SCENES.LOW_POLY_FARM;
