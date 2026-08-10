# PLANAR base-rig handoff

The active male and female humanoids are derived from the user-supplied
`PLANAR+HUMAN+BASE+RIGS.blend`. The downloaded source remains untouched at:

`/home/lakshay/Downloads/PLANAR+HUMAN+BASE+RIGS.blend`

## Runtime profile

- Base body only: no clothing, hair, textures, or added geometry
- One skinned mesh, one material, and 33 bones per character
- Male: 3,592 triangles
- Female: 3,568 triangles
- Normalized height: approximately 1.80 m
- Four in-place locomotion actions at 24 FPS: `Idle`, `Walk`, `Run`, and `Jump`
- Eleven shared specialist actions: `CarryIdle`, `CarryWalk`, `Work`,
  `Inspect`, `Smell`, `Taste`, `Operate`, `Talk`, `Pour`, `Sit`, and `Pet`
- Each optimized clip has 30 runtime tracks after constant channels are pruned
- Exported GLBs are approximately 236 KiB each

## Files

- Working Blender file: `Planar_Human_Base_Rigs_GameReady.blend`
- Pre-specialist backup: `Planar_Human_Base_Rigs_BeforeSpecialistActions.blend`
- Runtime male: `public/assets/models/characters/planar_male_base_rigged.glb`
- Runtime female: `public/assets/models/characters/planar_female_base_rigged.glb`
- Male animation-only runtime library:
  `public/assets/models/characters/planar_specialist_animations.glb`
- Female animation-only runtime library:
  `public/assets/models/characters/planar_female_specialist_animations.glb`
- Previous character exports remain available as `character_*_rigged.glb`

The locomotion clips remain in the two base-body GLBs. Both specialist files
contain no mesh, skin, material, or texture and do not add draw calls. Separate
animation files are required because the marketplace male and female armatures
have different internal scales; body-specific translation tracks keep seated
hips, carried props, and feet aligned while preserving identical visual size.
Regenerate both files with
`scripts/blender/export-planar-specialist-libraries.py` after editing actions.

Retain the marketplace license record with the project and confirm its terms
before distributing source or extractable model files.
