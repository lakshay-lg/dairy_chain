const ASSET_ROOT = './public/assets';
const ARCHIVE_ROOT = './assets/archive/not-in-game';

export const ASSETS = Object.freeze({
    data: Object.freeze({
        delhiNcrBoundary: `${ASSET_ROOT}/data/delhi-ncr-boundary.geojson`,
    }),
    audio: Object.freeze({
        gppStoryline: `${ASSET_ROOT}/audio/gpp-storyline`,
        mccStoryline: `${ASSET_ROOT}/audio/mcc-storyline`,
        mppStoryline: `${ASSET_ROOT}/audio/mpp-storyline`,
        // Looping background music for the open-world maps (main + ghee),
        // never played inside a facility interior. Append more entries here
        // to add more tracks — the ambient-audio controller and its debug
        // panel both read this list, nothing else needs to change.
        mapMusic: Object.freeze([
            Object.freeze({
                id: 'nature-documentary',
                label: 'Nature Documentary',
                url: `${ASSET_ROOT}/audio/map-music/nature-documentary.mp3`,
            }),
            Object.freeze({
                id: 'soft-piano',
                label: 'Soft Piano',
                url: `${ASSET_ROOT}/audio/map-music/soft-piano.mp3`,
            }),
            Object.freeze({
                id: 'calm-soft',
                label: 'Calm & Soft',
                url: `${ASSET_ROOT}/audio/map-music/calm-soft.mp3`,
            }),
        ]),
        // Proximity-triggered ambience for specific main-map zones. Ducks the
        // active map-music track instead of replacing it.
        zoneAmbience: Object.freeze({
            waterfall: `${ASSET_ROOT}/audio/zone-ambience/waterfall.ogg`,
            farm: `${ASSET_ROOT}/audio/zone-ambience/farm-base.ogg`,
        }),
    }),
    video: Object.freeze({
        gppTesting: `${ASSET_ROOT}/video/ghee-testing-kit.mp4`,
    }),
    models: Object.freeze({
        characters: Object.freeze({
            humanoidMale: `${ASSET_ROOT}/models/characters/planar_male_base_rigged.glb`,
            humanoidFemale: `${ASSET_ROOT}/models/characters/planar_female_base_rigged.glb`,
            assistant: `${ASSET_ROOT}/models/characters/little_kid_assistant.glb`,
            // Mesh-free specialist libraries. The bodies share bone names but
            // use different internal armature scales, so translations (Sit,
            // CarryWalk) are exported per body while rotations remain alike.
            // Neither file adds character geometry, materials, or draw calls.
            humanoidMaleSpecialistAnimations: `${ASSET_ROOT}/models/characters/planar_specialist_animations.glb`,
            humanoidFemaleSpecialistAnimations: `${ASSET_ROOT}/models/characters/planar_female_specialist_animations.glb`,
            outfits: Object.freeze({
                male: Object.freeze({
                    dairy: Object.freeze({
                        model: `${ASSET_ROOT}/models/characters/planar_male_outfit_dairy.glb`,
                        bodyMask: `${ASSET_ROOT}/textures/characters/planar_full_uniform_body_mask.png`,
                    }),
                    factory: Object.freeze({
                        model: `${ASSET_ROOT}/models/characters/planar_male_outfit_factory_staff.glb`,
                        bodyMask: `${ASSET_ROOT}/textures/characters/planar_full_uniform_body_mask.png`,
                    }),
                    delivery: Object.freeze({
                        model: `${ASSET_ROOT}/models/characters/planar_male_outfit_delivery.glb`,
                        bodyMask: `${ASSET_ROOT}/textures/characters/planar_full_uniform_body_mask.png`,
                    }),
                }),
                female: Object.freeze({
                    factory: Object.freeze({
                        model: `${ASSET_ROOT}/models/characters/planar_female_outfit_factory_staff.glb`,
                        bodyMask: `${ASSET_ROOT}/textures/characters/planar_full_uniform_body_mask.png`,
                    }),
                    supervisor: Object.freeze({
                        model: `${ASSET_ROOT}/models/characters/planar_female_outfit_supervisor.glb`,
                        bodyMask: `${ASSET_ROOT}/textures/characters/planar_full_uniform_body_mask.png`,
                    }),
                    resident: Object.freeze({
                        model: `${ASSET_ROOT}/models/characters/planar_female_outfit_resident.glb`,
                        bodyMask: `${ASSET_ROOT}/textures/characters/planar_full_uniform_body_mask.png`,
                    }),
                }),
            }),
            previousHumanoidMale: `${ASSET_ROOT}/models/characters/character_male_rigged.glb`,
            previousHumanoidFemale: `${ASSET_ROOT}/models/characters/character_female_rigged.glb`,
            // Modular articulated MCC cast and process props authored in
            // assets/blender/mcc_npcs.blend. Runtime motion is intentionally
            // procedural so the same clean rigs can blend walking, carrying,
            // sampling, sensory tests, pouring, and seated supervision.
            mccNpcs: `${ASSET_ROOT}/models/characters/mcc_npcs.glb`,
        }),
        environments: Object.freeze({
            originalMainMap: `${ARCHIVE_ROOT}/scenes/original-main-map.glb`,
            optimizedMainMap: `${ASSET_ROOT}/models/environments/optimized-main-map.glb`,
            gccMainMap: `${ASSET_ROOT}/models/environments/ghee-main-map.glb`,
        }),
        facilities: Object.freeze({
            coldStorageExterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/cold_storage_core.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/cold_storage_exterior_lod0.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/cold_storage_exterior_lod2.glb`,
            }),
            coldStorageInterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/cold_storage_dc_interior_core.glb`,
                visual: `${ASSET_ROOT}/models/facilities/cold_storage_dc_interior.glb`,
                contract: Object.freeze({
                    spawnAnchor: 'DC_INTERIOR_SPAWN_MAIN',
                    exitTrigger: 'TRIGGER_DC_INTERIOR_EXIT',
                    exteriorEntryTrigger: 'COLD_STORAGE_GATE_ENTRY_TRIGGER',
                    exteriorReturnAnchor: 'COLD_STORAGE_EXTERIOR_RETURN_MAIN',
                    // Ground-level interaction point below the authored
                    // COLD_STORAGE_ENTRANCE_GATE in the exterior LODs.
                    exteriorDoorPosition: Object.freeze([10.87, 0.12, 7.005]),
                    facilityLabel: 'Distribution Center',
                    // The current exterior core no longer contains the old
                    // vehicle-gate pair. Keep the authored pedestrian gate
                    // visible, but deliberately exclude its proxy from the
                    // world collider so the cold-storage entrance is open.
                    hiddenExteriorNames: Object.freeze([]),
                    disabledExteriorColliderNames: Object.freeze([
                        'COLLIDER_COLD_PEDESTRIAN_GATE',
                    ]),
                    preservedExteriorNames: Object.freeze([
                        'COLD_STORAGE_PEDESTRIAN_GATE_MOVING',
                    ]),
                    interactionPrefixes: Object.freeze(['INTERACT_DC_']),
                    screenPrefixes: Object.freeze([
                        'DISPLAY_DC_',
                        'DC_LOGISTICS_COMPUTER_SCREEN',
                    ]),
                    spawnPosition: Object.freeze([12.2, 2.2, -2.4]),
                    // Frame the receiving door and the insulated cold-room
                    // door together instead of looking into a nearby wall.
                    spawnLookAt: Object.freeze([8.4, 2.2, 5.7]),
                    exteriorExitPosition: Object.freeze([-226.3, 1.1, -152.1]),
                    exteriorExitLookAt: Object.freeze([-105, 1.1, -237]),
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
                            ]),
                            // Walk-through cold-storage gate — stay visible as
                            // a translucent panel instead of vanishing entirely.
                            visualOpacity: 0.25,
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
                                // The side wall and header replace the removed
                                // partition, but nothing ever covered the
                                // floor at the opening itself — walking
                                // through the gate dropped the player through
                                // the map. Bridge the threshold between the
                                // reception hall and cold-room floors.
                                Object.freeze({
                                    name: 'COLLIDER_DC_GATE_THRESHOLD_FLOOR',
                                    position: Object.freeze([1, 1.05, -2.75]),
                                    size: Object.freeze([2.4, 0.3, 3.2]),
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
                    runtimeColliders: Object.freeze([
                        // Requested straight collider between (9.8, 2.2, 6.3)
                        // and (6.3, 2.2, 6.3) — a thin wall/barrier along x at
                        // that z. Only a centreline and no width/height were
                        // given, so this assumes a 0.35 m thick wall running
                        // floor (y=0) to comfortably overhead (y=4.4, so the
                        // given y=2.2 sits at its vertical centre) — adjust
                        // the size here if a different thickness/height was
                        // intended.
                        Object.freeze({
                            name: 'COLLIDER_DC_RECEPTION_RAIL',
                            position: Object.freeze([8.05, 2.2, 6.3]),
                            size: Object.freeze([3.5, 4.4, 0.35]),
                        }),
                    ]),
                    runtimeLighting: Object.freeze({
                        hemisphereSky: 0xdaf4ff,
                        hemisphereGround: 0x263b49,
                        hemisphereIntensity: 0.92,
                        keyColor: 0xc8efff,
                        keyIntensity: 1.15,
                        keyPosition: Object.freeze([8, 18, 10]),
                        keyTarget: Object.freeze([0, 1, 0]),
                    }),
                    visualEnhancement: Object.freeze({
                        coldAtmosphere: Object.freeze({
                            // The reception remains neutral; the chilled zone
                            // begins through the insulated gate at local x=1.
                            bounds: Object.freeze({
                                min: Object.freeze([-14, 1.02, -13.1]),
                                max: Object.freeze([1, 7.35, 7]),
                            }),
                            particleCount: 92,
                            particleSize: 0.105,
                            particleOpacity: 0.25,
                            hazeOpacity: 0.06,
                            lightColor: 0x94e5ff,
                            lightIntensity: 5.5,
                            lightDistance: 25,
                            lights: Object.freeze([
                                Object.freeze([-10, 6.45, -7.5]),
                                Object.freeze([-4, 6.45, 2.5]),
                            ]),
                        }),
                    }),
                }),
            }),
            mccExteriorIndustrial: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/mcc_exterior_industrial_core.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/mcc_exterior_industrial_lod0.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/mcc_exterior_industrial_lod2.glb`,
            }),
            // Facility interiors use one complete visual. LOD selection is
            // reserved for exterior facility streaming.
            mccInterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/mcc_interior_core.glb`,
                visual: `${ASSET_ROOT}/models/facilities/mcc_interior.glb`,
                contract: Object.freeze({
                    spawnAnchor: 'MCC_INTERIOR_SPAWN_MAIN',
                    // Face the player toward the interior exit checkpoint
                    // (FACILITY_CHECKPOINT_MARKER_POINTS.mccInterior.exit in
                    // main.js) on spawn, instead of whatever heading the
                    // authored anchor happens to have.
                    spawnLookAt: Object.freeze([7.2, 0.6, 6.3]),
                    exitTrigger: 'TRIGGER_MCC_INTERIOR_EXIT',
                    exteriorEntryTrigger: 'MCC_GATE_ENTRY_TRIGGER',
                    exteriorReturnAnchor: 'MCC_EXTERIOR_RETURN_MAIN',
                    // Ground-level interaction point below the authored
                    // MCC_ENTRY_GATE in the exterior LODs.
                    exteriorDoorPosition: Object.freeze([5.8, 0.12, 5.3]),
                    facilityLabel: 'Milk Collection Center',
                    // The vehicle gate and its proxy were removed from the
                    // current exterior core; do not retain stale runtime names.
                    hiddenExteriorNames: Object.freeze([]),
                    disabledExteriorColliderNames: Object.freeze([]),
                    preservedExteriorNames: Object.freeze([
                        'MCC_PEDESTRIAN_GATE_MOVING',
                        'COLLIDER_PEDESTRIAN_GATE',
                    ]),
                    interactionPrefixes: Object.freeze(['INTERACT_MCC_']),
                    screenPrefixes: Object.freeze(['DISPLAY_MCC_', 'SCREEN_MCC_']),
                    // The visual uses the spacious V3 dispatch expansion. Its
                    // walls moved from x=-11 to x=-26 while the core retained
                    // the old divider; open it and extend the collidable floor.
                    openPassages: Object.freeze([
                            Object.freeze({
                                id: 'mcc-dispatch-expansion',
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
                                        size: Object.freeze([5.213, 10.76, 3.267]),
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
                    // The authored roof and overhead structure remain visible.
                    // Only the superseded workstation pieces are hidden.
                    hiddenVisualNames: Object.freeze([
                        'MCC_LOD0_L_COUNTER_FRONT_BODY_MESH_2',
                        // Replaced at runtime by the modular V2 workstation.
                        'MCC_LOD0_L_COUNTER_EQUIPMENT_STATIC',
                        'MCC_LOD0_L_COUNTER_SAMPLE_PROPS',
                    ]),
                    disabledColliderNames: Object.freeze([
                        // The authored proxy remained at the former workstation
                        // after the temperature station moved in the visual.
                        'COLLIDER_MCC_BATCH_TEMPERATURE',
                    ]),
                    visualColliderNames: Object.freeze([
                        'MCC_LOD0_TEMPERATURE_STATIC',
                    ]),
                    spawnPosition: Object.freeze([-2.3, 1.6, -2.1]),
                    spawnLookAtAnchor: Object.freeze([10.5, 1.8, 6.4]),
                    exteriorExitPosition: Object.freeze([37, 1.1, -107]),
                    exteriorExitLookAt: Object.freeze([24.94, 1.1, -97.11]),
                    // Always return to the same dispatch-side spot, whether
                    // the visit was completed or ended early.
                    exteriorExitRequiresCompletedFlow: false,
                    // The authored marker sits only ~1 m inside the front wall.
                    // Step into the room before framing the third-person camera,
                    // otherwise some exterior camera headings start inside it.
                    spawnOffset: Object.freeze([0, 0, -1.5]),
                    // No entryCameraOffset here (unlike the other facilities):
                    // a fixed offset would win over spawnLookAt's facing in
                    // placePlayerAtWorldPosition, leaving the camera off to the
                    // side instead of behind the player's new facing direction.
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
            gppInterior: Object.freeze({
                // The GPP export intentionally contains both render geometry
                // and its authored COLLIDER_/interaction nodes in one GLB.
                combined: `${ASSET_ROOT}/models/facilities/gpp_interior.glb`,
                contract: Object.freeze({
                    spawnAnchor: 'GPP_INTERIOR_SPAWN_MAIN',
                    // Face the player toward the interior exit gate on spawn
                    // (same coordinate as exitTriggerPosition below).
                    spawnLookAt: Object.freeze([342.4, 0.12, 38.0]),
                    exitTrigger: 'GPP_INTERIOR_EXIT',
                    exteriorEntryTrigger: 'GPP_ENTRANCE_GATE',
                    exteriorReturnAnchor: 'GPP_ENTRANCE_GATE',
                    facilityLabel: 'Ghee Processing Plant',
                    interactionPrefixes: Object.freeze(['INTERACT_GPP_']),
                    focusPrefixes: Object.freeze(['FOCUS_GPP_']),
                    screenPrefixes: Object.freeze(['DISPLAY_GPP_', 'SCREEN_GPP_']),
                    // The exported exit empty was left at the old world
                    // origin, hundreds of metres from the current GPP, so the
                    // interior exit interaction is placed at the real exit
                    // gate coordinate instead — matches
                    // FACILITY_CHECKPOINT_MARKER_POINTS.gcc.gppInterior.exit
                    // in main.js, not the entrance/spawn area.
                    exitTriggerPosition: Object.freeze([342.4, 0.12, 38.0]),
                    spawnOffset: Object.freeze([0, 0, -1.5]),
                    // The combined export retained 47 proxies at its former
                    // origin after the plant layout moved. Keep the aligned
                    // floor and collide against current coarse visual batches.
                    colliderAllowlist: Object.freeze([
                        'COLLIDER_GPP_FLOOR',
                    ]),
                    visualColliderNames: Object.freeze([
                        'GPP_STATIC_BATCH_TRAIN_A_DARKSTRUCTURE.001',
                        'GPP_STATIC_BATCH_TRAIN_A_EQUIPMENTSTEEL.001',
                        'GPP_STATIC_BATCH_TRAIN_A_PROCESSBLUE.001',
                        'GPP_STATIC_BATCH_TRAIN_A_PROCESSBLUE.003',
                        'GPP_STATIC_BATCH_TRAIN_A_PROCESSBLUE.004',
                        'GPP_STATIC_BATCH_TRAIN_A_PROCESSBLUE.005',
                        'GPP_STATIC_BATCH_TRAIN_A_PROCESSBLUE.006',
                        'GPP_STATIC_BATCH_TRAIN_B_DARKSTRUCTURE.002',
                        'GPP_STATIC_BATCH_TRAIN_B_EQUIPMENTSTEEL',
                        'MPP_STATIC_COLD_STORAGE.001',
                        'MPP_STATIC_IOT_AUTOMATION.001',
                        'MPP_STATIC_LAB',
                        'MPP_STATIC_PACKAGING.001',
                        'MPP_STATIC_PACKAGING.002',
                        'MPP_STATIC_RAW_RECEPTION',
                    ]),
                    // The authored GPP proxy transforms are stale, and the rack
                    // render meshes carry tens of thousands of triangles. These
                    // lightweight boxes match current walls and equipment while
                    // leaving the required doors and aisles open.
                    runtimeColliders: Object.freeze([
                        // Cream cold room. The south loading door and
                        // east internal gate remain gaps between wall segments.
                        Object.freeze({
                            name: 'COLLIDER_GPP_CREAM_COLD_WEST_WALL',
                            position: Object.freeze([188.1946, 9.326, -44.6537]),
                            size: Object.freeze([0.35, 18.583, 28.8295]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_CREAM_COLD_NORTH_WALL',
                            position: Object.freeze([208.7953, 9.326, -30.2389]),
                            size: Object.freeze([41.2013, 18.583, 0.35]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_CREAM_COLD_SOUTH_WALL_A',
                            position: Object.freeze([191.9956, 9.326, -59.0684]),
                            size: Object.freeze([7.6019, 18.583, 0.35]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_CREAM_COLD_SOUTH_WALL_B',
                            position: Object.freeze([214.7207, 9.326, -59.0684]),
                            size: Object.freeze([29.3504, 18.583, 0.35]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_CREAM_COLD_EAST_WALL_A',
                            position: Object.freeze([229.3959, 9.326, -53.9938]),
                            size: Object.freeze([0.35, 18.583, 10.1492]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_CREAM_COLD_EAST_WALL_B',
                            position: Object.freeze([229.3959, 9.326, -36.3852]),
                            size: Object.freeze([0.35, 18.583, 12.2925]),
                        }),
                        // Packed-ghee cold room. The south wall is split around
                        // visible GHEE_COLD_DOOR opening used by the workflow.
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKED_COLD_WEST_WALL',
                            position: Object.freeze([268.3046, 9.326, 29.1679]),
                            size: Object.freeze([0.35, 18.583, 18.4249]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKED_COLD_EAST_WALL',
                            position: Object.freeze([287.7574, 9.326, 29.1679]),
                            size: Object.freeze([0.35, 18.583, 18.4249]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKED_COLD_NORTH_WALL',
                            position: Object.freeze([278.031, 9.326, 38.3803]),
                            size: Object.freeze([19.4528, 18.583, 0.35]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKED_COLD_SOUTH_WALL_A',
                            position: Object.freeze([272.1056, 9.326, 19.9554]),
                            size: Object.freeze([7.6019, 18.583, 0.35]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKED_COLD_SOUTH_WALL_B',
                            position: Object.freeze([283.9565, 9.326, 19.9554]),
                            size: Object.freeze([7.6019, 18.583, 0.35]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_LAB_ENTRY',
                            position: Object.freeze([300.084, 2.1, 23.269]),
                            size: Object.freeze([2.2, 4.2, 0.35]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_COLD_RACK_WEST_01',
                            position: Object.freeze([206.81, 3.75, -41.91]),
                            size: Object.freeze([30, 7.5, 1.62]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_COLD_RACK_WEST_02',
                            position: Object.freeze([206.81, 3.75, -48.16]),
                            size: Object.freeze([30, 7.5, 1.62]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_COLD_RACK_WEST_03',
                            position: Object.freeze([206.81, 3.75, -54.41]),
                            size: Object.freeze([30, 7.5, 1.62]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKED_RACK_01',
                            position: Object.freeze([273.81, 3.75, 30.62]),
                            size: Object.freeze([1.62, 7.5, 15.13]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKED_RACK_02',
                            position: Object.freeze([283.05, 3.75, 30.62]),
                            size: Object.freeze([1.62, 7.5, 15.13]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKER_BODY',
                            position: Object.freeze([235.23, 2.875, 19.39]),
                            size: Object.freeze([4.75, 5.75, 3.75]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKER_OUTFEED',
                            position: Object.freeze([235.23, 0.65, 22.27]),
                            size: Object.freeze([3.44, 1.3, 2.5]),
                        }),
                        Object.freeze({
                            name: 'COLLIDER_GPP_PACKAGING_INSPECTION',
                            position: Object.freeze([238.64, 0.65, 24.51]),
                            size: Object.freeze([14.37, 1.3, 1.75]),
                        }),
                    ]),
                    exteriorExitPosition: Object.freeze([-89.4, 1.0, -66.4]),
                    exteriorExitLookAt: Object.freeze([152.8, 1, -98.5]),
                    // No entryCameraOffset here: a fixed offset would win over
                    // spawnLookAt's facing in placePlayerAtWorldPosition,
                    // leaving the camera off to the side instead of behind
                    // the player's facing direction.
                    runtimeLighting: Object.freeze({
                        hemisphereSky: 0xeaf8ff,
                        hemisphereGround: 0x314751,
                        hemisphereIntensity: 0.95,
                        keyColor: 0xfff4df,
                        keyIntensity: 1.2,
                        keyPosition: Object.freeze([300, 30, 35]),
                        keyTarget: Object.freeze([270, 1, 0]),
                        // Even shadow-free point fills provide localized specular
                        // cues that make steel, blue process equipment and the
                        // hygienic shell read as separate materials.
                        pointLights: Object.freeze([
                            Object.freeze({ position: Object.freeze([220, 13, -24]), color: 0xe2f6ff, intensity: 78, distance: 58, decay: 2 }),
                            Object.freeze({ position: Object.freeze([270, 13, -24]), color: 0xe2f6ff, intensity: 78, distance: 58, decay: 2 }),
                            Object.freeze({ position: Object.freeze([320, 13, -24]), color: 0xe2f6ff, intensity: 78, distance: 58, decay: 2 }),
                            Object.freeze({ position: Object.freeze([220, 13, 24]), color: 0xfff1d7, intensity: 68, distance: 58, decay: 2 }),
                            Object.freeze({ position: Object.freeze([270, 13, 24]), color: 0xfff1d7, intensity: 68, distance: 58, decay: 2 }),
                            Object.freeze({ position: Object.freeze([320, 13, 24]), color: 0xfff1d7, intensity: 68, distance: 58, decay: 2 }),
                        ]),
                    }),
                }),
            }),
            mppExterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/mpp_exterior_core.glb`,
                vehicles: `${ASSET_ROOT}/models/facilities/mpp_exterior_vehicles.glb`,
                lod0: `${ASSET_ROOT}/models/facilities/mpp_exterior_lod0.glb`,
                lod2: `${ASSET_ROOT}/models/facilities/mpp_exterior_lod2.glb`,
            }),
            // The MPP interior follows the same single-visual lifecycle.
            mppInterior: Object.freeze({
                core: `${ASSET_ROOT}/models/facilities/mpp_interior_core.glb`,
                visual: `${ASSET_ROOT}/models/facilities/mpp_interior.glb`,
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
                    exteriorDoorPosition: Object.freeze([14.04, 0.12, 7.17]),
                    facilityLabel: 'Milk Processing Plant',
                    // The vehicle gate and its proxy were removed from the
                    // current exterior core; do not retain stale runtime names.
                    hiddenExteriorNames: Object.freeze([]),
                    disabledExteriorColliderNames: Object.freeze([]),
                    preservedExteriorNames: Object.freeze([
                        'MPP_PEDESTRIAN_GATE_MOVING',
                        'COL_MPP_PEDESTRIAN_GATE',
                    ]),
                    interactionPrefixes: Object.freeze(['INTERACT_MPP_']),
                    focusPrefixes: Object.freeze(['FOCUS_MPP_']),
                    screenPrefixes: Object.freeze(['SCREEN_MPP_']),
                    spawnPosition: Object.freeze([59.7, 1, 16.7]),
                    spawnLookAt: Object.freeze([71.25, 1, 30.5]),
                    exteriorExitPosition: Object.freeze([-134.1, 1, -15.4]),
                    exteriorExitLookAt: Object.freeze([-217.44, 1, -169.06]),
                    // The old reception proxy is one solid rectangle around an
                    // L-shaped counter. Use the named visible batches below so
                    // collision follows the actual counter and equipment.
                    disabledColliderNames: Object.freeze([
                        'COLLIDER_MPP_RECEPTION_DESK',
                    ]),
                    visualColliderNames: Object.freeze([
                        'MPP_STATIC_RAW_RECEPTION',
                        'MPP_STATIC_PASTEURIZATION',
                        'MPP_STATIC_PACKAGING',
                        'MPP_STATIC_CHILLING_STORAGE',
                    ]),
                    openPassages: Object.freeze([
                        Object.freeze({
                            id: 'cold-storage-airlock',
                            colliderNames: Object.freeze([
                                'COLLIDER_MPP_COLD_AIRLOCK_INNER_DOOR',
                                'COLLIDER_MPP_COLD_AIRLOCK_OUTER_DOOR',
                            ]),
                            visualNames: Object.freeze([
                                'MPP_COLD_AIRLOCK_INNER_DOOR',
                            ]),
                            // Walk-through cold-storage gate — stay visible as
                            // a translucent panel instead of vanishing entirely.
                            visualOpacity: 0.25,
                        }),
                    ]),
                    // MPP_PACKAGING_INSPECTION (the long belt/table run between
                    // the pouch packers and the crate-loading pickup point) has
                    // no COLLIDER_ counterpart in the core GLB — only the two
                    // packer machines themselves do (COLLIDER_MPP_POUCH_PACKER_A/B).
                    // Box measured directly from MPP_PACKAGING_INSPECTION's own
                    // mesh bounds in mpp_interior.glb (world min [2.472, 0.655,
                    // -5.764], max [16.844, 1.218, -4.014]).
                    runtimeColliders: Object.freeze([
                        Object.freeze({
                            name: 'COLLIDER_MPP_PACKAGING_INSPECTION',
                            position: Object.freeze([9.66, 0.94, -4.89]),
                            size: Object.freeze([14.37, 0.56, 1.75]),
                        }),
                    ]),
                    runtimeLighting: Object.freeze({
                        hemisphereSky: 0xe8f7ff,
                        hemisphereGround: 0x293b46,
                        hemisphereIntensity: 1.02,
                        keyColor: 0xfff4dd,
                        keyIntensity: 1.28,
                        keyPosition: Object.freeze([35, 45, 20]),
                        keyTarget: Object.freeze([10, 0, 0]),
                    }),
                    visualEnhancement: Object.freeze({
                        coldAtmosphere: Object.freeze({
                            // Bounds measured from MPP_STATIC_COLD_STORAGE and
                            // MPP_DETAIL_COLD_STORAGE in the authored GLB.
                            bounds: Object.freeze({
                                min: Object.freeze([-42, 0.08, -23]),
                                max: Object.freeze([-7.5, 10.6, 19.5]),
                            }),
                            particleCount: 132,
                            particleSize: 0.115,
                            particleOpacity: 0.22,
                            hazeOpacity: 0.045,
                            lightColor: 0x92e5ff,
                            lightIntensity: 6,
                            lightDistance: 34,
                            lights: Object.freeze([
                                Object.freeze([-34, 8.8, -12]),
                                Object.freeze([-17, 8.8, 9]),
                            ]),
                        }),
                    }),
                }),
            }),
        }),
        animals: Object.freeze({
            cow: Object.freeze({
                lod0: `${ASSET_ROOT}/models/animals/refined/dairy-cow-lod0.glb`,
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
                lod2: `${ASSET_ROOT}/models/animals/refined/farm-hen-lod2.glb`,
            }),
            milkRunChicken: `${ASSET_ROOT}/models/animals/milk-run-chicken.glb`,
            highPolyHens: `${ASSET_ROOT}/models/animals/hens-high-poly.glb`,
            skCow: `${ASSET_ROOT}/models/animals/sk-cow.glb`,
        }),
        props: Object.freeze({
            // Modular MCC reception-testing kit. Plant-specific rapid-test
            // inserts remain replaceable until the real facility confirms
            // which tests it performs.
            mccTestingWorkstationV2: `${ASSET_ROOT}/models/props/mcc_testing_workstation_v2.glb`,
            // Low-draw-call prop kit for the Distribution Center's exterior
            // unloading and interior order-fulfilment choreography.
            dcWorkflow: `${ASSET_ROOT}/models/props/dc_workflow_props.glb`,
            bananaTree: `${ASSET_ROOT}/models/props/banana_tree_combined.glb`,
            windmill: `${ASSET_ROOT}/models/props/windmill-spinning.glb`,
        }),
    }),
    ui: Object.freeze({
        rewards: Object.freeze({
            wheelProduct: `${ASSET_ROOT}/ui/rewards/buffalo-milk-product.png`,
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
        // Replace this PNG to reskin every runtime MPP tetrapack on reload.
        mppPackaging: `${ASSET_ROOT}/textures/mpp-packaging/cow-milk-package.png`,
    }),
});

export const SCENES = Object.freeze({
    ORIGINAL_MAIN_MAP: ASSETS.models.environments.originalMainMap,
    OPTIMIZED_MAIN_MAP: ASSETS.models.environments.optimizedMainMap,
    GCC_MAIN_MAP: ASSETS.models.environments.gccMainMap,
});

export const SCENE_OPTIONS = Object.freeze({
    'Milk Processing': SCENES.OPTIMIZED_MAIN_MAP,
    'Ghee Processing': SCENES.GCC_MAIN_MAP,
});

export const EXPERIMENTAL_SCENE_OPTIONS = Object.freeze({
    'Original Main Map (Archived)': SCENES.ORIGINAL_MAIN_MAP,
});

// Both exports share the same authored farm coordinates and gameplay
// contracts. They remain separate scene IDs so debug edits and performance
// comparisons never overwrite one another.
export const FARM_MAIN_SCENES = Object.freeze([
    SCENES.ORIGINAL_MAIN_MAP,
    SCENES.OPTIMIZED_MAIN_MAP,
]);

export function isFarmMainScene(sceneId) {
    return FARM_MAIN_SCENES.includes(sceneId);
}

export function usesTerrainGroundTexture(sceneId) {
    return isFarmMainScene(sceneId) || sceneId === SCENES.GCC_MAIN_MAP;
}

export const SCENE_SPAWNS = Object.freeze({
    // Start on the eastern GCC road looking back toward the MCC entrance.
    [SCENES.GCC_MAIN_MAP]: Object.freeze({
        position: Object.freeze([46.1, 1.1, -91.1]),
        lookAtPosition: Object.freeze([16.46695, 1.57, -120.47045]),
    }),
    [SCENES.OPTIMIZED_MAIN_MAP]: Object.freeze({
        position: Object.freeze([48.4, 1.1, -123.5]),
        lookAtPosition: Object.freeze([22.8, 1.0, -117.6]),
    }),
});


export const DEFAULT_SCENE = SCENES.GCC_MAIN_MAP;
