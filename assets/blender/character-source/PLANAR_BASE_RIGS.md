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
- Non-destructive outfit working file: `Planar_Player_Outfits.blend`
- Male dairy-uniform runtime asset:
  `public/assets/models/characters/planar_male_outfit_dairy.glb`
- Male factory-staff runtime asset:
  `public/assets/models/characters/planar_male_outfit_factory_staff.glb`
- Male delivery runtime asset:
  `public/assets/models/characters/planar_male_outfit_delivery.glb`
- Female factory-staff runtime asset:
  `public/assets/models/characters/planar_female_outfit_factory_staff.glb`
- Female supervisor runtime asset:
  `public/assets/models/characters/planar_female_outfit_supervisor.glb`
- Shared full-uniform body-occlusion lookup mask:
  `public/assets/textures/characters/planar_full_uniform_body_mask.png`
- Previous character exports remain available as `character_*_rigged.glb`

The locomotion clips remain in the two base-body GLBs. Both specialist files
contain no mesh, skin, material, or texture and do not add draw calls. Separate
animation files are required because the marketplace male and female armatures
have different internal scales; body-specific translation tracks keep seated
hips, carried props, and feet aligned while preserving identical visual size.
Regenerate both files with
`scripts/blender/export-planar-specialist-libraries.py` after editing actions.

## Non-destructive outfit workflow

The dairy, male/female factory-staff, delivery, and supervisor uniforms are
generated from duplicated surfaces of their matching PLANAR bodies by
`scripts/blender/build-planar-player-outfits.py`. Each garment preserves the
body's exact armature modifier and weights, adds outward clearance at articulated
joints, and exports as one vertex-coloured skinned mesh with no animation clips.
The male garments have 2,426 triangles; the independently fitted female
garments have 2,398 triangles. The script always opens
`Planar_Human_Base_Rigs_GameReady.blend` as its read-only input and saves the
separate `Planar_Player_Outfits.blend` authoring file, so neither source body nor
either base runtime GLB is modified.

The source models' primary UV islands overlap. Runtime therefore derives a
shared masked body geometry per loaded base model and adds a private `uv1`
coordinate from accumulated head, neck, and hand weights. The grayscale lookup
mask hides covered skin and keeps those exposed areas visible. Selecting **Base
Template** restores the original body material and hides the garment. Switching
between male outfits reuses one rig and mixer; selecting **Factory Supervisor**
lazy-loads the female rig and later reuses it from cache. Only the active rig's
mixer advances. Role NPCs use the same pipeline: `worker` and `technician` select
male Factory Staff, `factoryStaffFemale` selects its female fit, `supervisor`
selects the female Supervisor uniform, and `delivery` selects the male courier
uniform.

Regenerate all outfits with Blender 5.2 or newer:

```sh
blender -b --factory-startup --python scripts/blender/build-planar-player-outfits.py
```

Retain the marketplace license record with the project and confirm its terms
before distributing source or extractable model files.
