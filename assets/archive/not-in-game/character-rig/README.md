# Character rig handoff

These are backup exports from the user-supplied `Character_Template.blend`. Optimized runtime copies are published under `public/assets/models/characters/` and shared by every humanoid character in the game.

## Runtime profile

- Character height: 1.72 m
- Up axis: Z in Blender, converted to glTF Y-up on export
- Forward axis: -Y in Blender
- Shared skeleton: 22 bones, 21 deform bones
- Skinning: maximum 4 normalized influences per vertex
- Male export: 739 source vertices; about 225 KiB GLB
- Female export: 555 source vertices; about 183 KiB GLB

## Animation clips

All locomotion clips are in-place at 24 FPS.

- `Idle`: 48 frames / 2.000 s, looping
- `Walk`: 24 frames / 1.000 s, looping
- `Run`: 16 frames / 0.667 s, looping
- `Jump`: 34 frames / 1.417 s, one-shot
- `Talk`: 48 frames / 2.000 s, looping
- `Sit`: seated supervisor loop
- `Pet`: cow-care loop
- `CarryIdle`: stationary container/sample carry loop
- `CarryWalk`: walking while carrying
- `Work`: general weighing and sampling
- `Inspect`: visual/temperature inspection
- `Smell`: sensory smell test
- `Taste`: sensory taste test
- `Operate`: analyzer operation and record entry
- `Pour`: milk-dumping one-shot

## Files

- `character_male_rigged.glb`
- `character_female_rigged.glb`
- Runtime copies: `public/assets/models/characters/character_*_rigged.glb`
- Working Blender file: `assets/blender/character-source/Character_Template_Rigged_Working.blend`
- Untouched downloaded source: `/home/lakshay/Downloads/Character_Template/Character_Template.blend`

Retain the marketplace license record with the project and confirm that web delivery satisfies its restrictions on redistributing extractable source assets before release.
