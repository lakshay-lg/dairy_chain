"""Export mesh-free PLANAR specialist clips for the male and female rigs.

The marketplace armatures have matching bone names but different internal
scales. Translation tracks must be scaled for the target armature or seated
hips and IK feet will be displaced. This script temporarily scales the female
translation keys, exports, and restores the editable actions before returning.
"""

from __future__ import annotations

import os

import bpy


PROJECT_ROOT = "/home/lakshay/Code/threejs main scene v3"
OUTPUTS = {
    "PlanarMaleRig": os.path.join(
        PROJECT_ROOT,
        "public/assets/models/characters/planar_specialist_animations.glb",
    ),
    "PlanarFemaleRig": os.path.join(
        PROJECT_ROOT,
        "public/assets/models/characters/planar_female_specialist_animations.glb",
    ),
}

ACTION_NAMES = (
    "CarryIdle", "CarryWalk", "Idle", "Inspect", "Operate", "Pet",
    "Pour", "Sit", "Smell", "Talk", "Taste", "Work",
)

LEG_IK_BONES = ("thigh.L", "calf.L", "thigh.R", "calf.R")


def ensure_constraint_bake_markers(rig, actions):
    """Make glTF sample Blender-only leg IK for every specialist action."""
    rig.animation_data_create()
    for action in actions:
        rig.animation_data.action = action
        start = int(round(action.frame_range[0]))
        end = int(round(action.frame_range[1]))
        for frame in (start, end):
            bpy.context.scene.frame_set(frame)
            for bone_name in LEG_IK_BONES:
                bone = rig.pose.bones[bone_name]
                bone.rotation_mode = "XYZ"
                bone.rotation_euler = (0.0, 0.0, 0.0)
                bone.keyframe_insert(
                    "rotation_euler",
                    frame=frame,
                    group=bone_name,
                )


def translation_points(actions):
    for action in actions:
        if not action.slots:
            continue
        bag = action.layers[0].strips[0].channelbag(action.slots[0])
        for curve in bag.fcurves:
            if curve.data_path.endswith(".location"):
                yield from curve.keyframe_points


def export_rig(rig, path):
    rig.animation_data_create()
    rig.animation_data.action = bpy.data.actions["Idle"]
    bpy.context.scene.frame_set(1)
    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_merge_animation="ACTION",
        # Runtime glTF has no Blender constraints. Bake the evaluated IK result
        # so Sit contains real thigh/calf bends and feet remain on the floor.
        export_bake_animation=True,
        export_force_sampling=True,
        export_skins=False,
        export_morph=False,
        export_morph_animation=False,
        export_lights=False,
        export_cameras=False,
        export_extras=False,
        export_yup=True,
        export_apply=False,
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        export_optimize_animation_keep_anim_object=False,
    )


def main():
    male = bpy.data.objects["PlanarMaleRig"]
    female = bpy.data.objects["PlanarFemaleRig"]
    actions = [bpy.data.actions[name] for name in ACTION_NAMES]

    ensure_constraint_bake_markers(male, actions)
    export_rig(male, OUTPUTS[male.name])

    # Keep world-space displacements identical despite the differing parent
    # scales: male_delta * male_scale == female_delta * female_scale.
    ratio = male.scale.x / female.scale.x
    saved = []
    try:
        for point in translation_points(actions):
            saved.append((point, point.co[1], point.handle_left[1], point.handle_right[1]))
            point.co[1] *= ratio
            point.handle_left[1] *= ratio
            point.handle_right[1] *= ratio
        export_rig(female, OUTPUTS[female.name])
    finally:
        for point, value, left, right in saved:
            point.co[1] = value
            point.handle_left[1] = left
            point.handle_right[1] = right
        male.animation_data.action = bpy.data.actions["Idle"]
        female.animation_data.action = bpy.data.actions["Idle"]
        bpy.context.scene.frame_set(1)

    print(
        "Exported PLANAR specialist libraries:",
        *(f"{path} ({os.path.getsize(path)} bytes)" for path in OUTPUTS.values()),
        sep="\n- ",
    )


if __name__ == "__main__":
    main()
