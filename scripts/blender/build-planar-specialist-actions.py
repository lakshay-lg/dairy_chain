"""Build the gameplay-specific action library for the PLANAR humanoid rig.

Run this inside ``Planar_Human_Base_Rigs_GameReady.blend``.  The actions are
authored on PlanarMaleRig, but use only bone data paths shared by the male and
female armatures, so Blender/glTF can reuse the same clips for both bodies.

The clips are deliberately in-place and prop-agnostic.  MCC props continue to
be positioned by the gameplay timeline while the character provides the clear
reach, carry, inspection, sensory-test, operation, and pouring silhouettes.
"""

from __future__ import annotations

import math

import bpy


FPS = 24
RIG_NAME = "PlanarMaleRig"
SPECIALIST_ACTIONS = (
    "CarryIdle",
    "CarryWalk",
    "Work",
    "Inspect",
    "Smell",
    "Taste",
    "Operate",
    "Talk",
    "Pour",
    "Sit",
    "Pet",
)

BASE_CONTROLS = (
    "root",
    "footControl.L",
    "footControl.R",
    "pelvis_torsoControl",
    "pelvis_independent",
    "lumbar1",
    "ribcage",
    "neck1",
    "head",
    "upperArm.L",
    "upperArm.R",
    "foreArm.L",
    "foreArm.R",
    "hand.L",
    "hand.R",
)


def loc(x=0.0, y=0.0, z=0.0):
    return (x, y, z)


def rot(x=0.0, y=0.0, z=0.0):
    return (x, y, z)


def pose(**bones):
    """Make a pose dictionary while keeping call sites compact."""
    return bones


def reset_pose(rig):
    for bone_name in BASE_CONTROLS:
        bone = rig.pose.bones.get(bone_name)
        if bone is None:
            continue
        bone.rotation_mode = "XYZ"
        bone.location = (0.0, 0.0, 0.0)
        bone.rotation_euler = (0.0, 0.0, 0.0)
        bone.scale = (1.0, 1.0, 1.0)


def apply_pose(rig, values):
    reset_pose(rig)
    for bone_name, channels in values.items():
        bone = rig.pose.bones.get(bone_name)
        if bone is None:
            raise KeyError(f"Missing PLANAR control: {bone_name}")
        if "location" in channels:
            bone.location = channels["location"]
        if "rotation" in channels:
            bone.rotation_euler = channels["rotation"]


def key_pose(rig, frame, values):
    bpy.context.scene.frame_set(frame)
    apply_pose(rig, values)
    # Key only the controls participating in this clip.  Unkeyed bones return
    # to the glTF rest pose as an old action fades out.
    for bone_name in values:
        bone = rig.pose.bones[bone_name]
        if "location" in values[bone_name]:
            bone.keyframe_insert("location", frame=frame, group=bone_name)
        if "rotation" in values[bone_name]:
            bone.keyframe_insert("rotation_euler", frame=frame, group=bone_name)


def create_action(rig, name, keys, *, cyclic=False):
    old = bpy.data.actions.get(name)
    if old is not None:
        for owner in bpy.data.objects:
            if owner.animation_data and owner.animation_data.action == old:
                owner.animation_data.action = None
        bpy.data.actions.remove(old)

    action = bpy.data.actions.new(name)
    action.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = action

    for frame, values in keys:
        key_pose(rig, frame, values)

    # Smooth organic transitions without overshooting contact poses.
    slot = action.slots[0]
    bag = action.layers[0].strips[0].channelbag(slot)
    for curve in bag.fcurves:
        for point in curve.keyframe_points:
            point.interpolation = "BEZIER"
            point.handle_left_type = "AUTO_CLAMPED"
            point.handle_right_type = "AUTO_CLAMPED"
        if cyclic:
            modifier = curve.modifiers.new("CYCLES")
            modifier.mode_before = "REPEAT"
            modifier.mode_after = "REPEAT"
    return action


def sample_action(action_name, frame):
    action = bpy.data.actions[action_name]
    bag = action.layers[0].strips[0].channelbag(action.slots[0])
    result = {}
    for curve in bag.fcurves:
        path = curve.data_path
        marker = 'pose.bones["'
        if marker not in path:
            continue
        bone_name = path.split(marker, 1)[1].split('"]', 1)[0]
        prop = path.rsplit(".", 1)[-1]
        channel = "rotation" if prop == "rotation_euler" else prop
        if channel not in {"location", "rotation"}:
            continue
        result.setdefault(bone_name, {}).setdefault(channel, [0.0, 0.0, 0.0])
        result[bone_name][channel][curve.array_index] = curve.evaluate(frame)
    for channels in result.values():
        for key, value in channels.items():
            channels[key] = tuple(value)
    return result


def merged(base, overrides):
    result = {
        bone: {channel: tuple(value) for channel, value in channels.items()}
        for bone, channels in base.items()
    }
    for bone, channels in overrides.items():
        result.setdefault(bone, {}).update(channels)
    return result


def carry_upper(breath=0.0, sway=0.0):
    return pose(
        pelvis_torsoControl={"location": loc(0, 0.012 + breath, 0)},
        ribcage={"rotation": rot(-0.035, sway, 0)},
        head={"rotation": rot(0.015, -sway * 0.7, 0)},
        upperArm_L={"rotation": rot(0.88, -0.08, -0.12)},
        foreArm_L={"rotation": rot(1.02, 0.03, 0.08)},
        hand_L={"rotation": rot(-0.12, 0.08, -0.12)},
        upperArm_R={"rotation": rot(0.88, 0.08, 0.12)},
        foreArm_R={"rotation": rot(1.02, -0.03, -0.08)},
        hand_R={"rotation": rot(-0.12, -0.08, 0.12)},
    )


def normalize_bone_keys(values):
    """Translate Python-safe L/R suffixes to Blender's dotted bone names."""
    result = {}
    for name, channels in values.items():
        result[name.replace("_L", ".L").replace("_R", ".R")] = channels
    return result


def specialist_keys():
    actions = {}

    # Two-hand waist-height hold with breathing and subtle weight changes.
    actions["CarryIdle"] = (
        True,
        [
            (1, carry_upper(0.0, -0.018)),
            (13, carry_upper(0.008, 0.0)),
            (25, carry_upper(0.015, 0.018)),
            (37, carry_upper(0.008, 0.0)),
            (49, carry_upper(0.0, -0.018)),
        ],
    )

    # Preserve the proven lower-body walk while locking both hands around a
    # container.  A reduced chest counter-rotation avoids a robotic torso.
    carry_walk = []
    for frame, sway in zip((1, 7, 13, 19, 25), (-0.035, 0.0, 0.035, 0.0, -0.035)):
        lower = sample_action("Walk", frame)
        for arm in ("upperArm.L", "upperArm.R", "foreArm.L", "foreArm.R"):
            lower.pop(arm, None)
        carry_walk.append((frame, merged(lower, carry_upper(0.0, sway))))
    actions["CarryWalk"] = (True, carry_walk)

    # Generic collect/place operation: reach, secure with both hands, perform
    # a short controlled manipulation, and withdraw.
    work_rest = pose(
        pelvis_torsoControl={"location": loc()},
        ribcage={"rotation": rot()},
        head={"rotation": rot()},
        upperArm_L={"rotation": rot()}, foreArm_L={"rotation": rot()},
        upperArm_R={"rotation": rot()}, foreArm_R={"rotation": rot()},
        hand_L={"rotation": rot()}, hand_R={"rotation": rot()},
    )
    work_reach = pose(
        pelvis_torsoControl={"location": loc(0, 0.018, 0)},
        ribcage={"rotation": rot(-0.13, 0, 0)},
        head={"rotation": rot(0.06, 0, 0)},
        upperArm_L={"rotation": rot(0.83, -0.04, -0.08)},
        foreArm_L={"rotation": rot(0.52, 0, 0.05)},
        upperArm_R={"rotation": rot(0.83, 0.04, 0.08)},
        foreArm_R={"rotation": rot(0.52, 0, -0.05)},
        hand_L={"rotation": rot(-0.1, 0, -0.12)},
        hand_R={"rotation": rot(-0.1, 0, 0.12)},
    )
    work_handle = merged(work_reach, pose(
        head={"rotation": rot(0.11, -0.1, 0)},
        upperArm_R={"rotation": rot(1.02, 0.03, 0.08)},
        foreArm_R={"rotation": rot(0.82, 0, -0.04)},
        hand_R={"rotation": rot(-0.32, 0.08, 0.18)},
    ))
    actions["Work"] = (False, [
        (1, work_rest), (9, work_reach), (19, work_handle),
        (29, merged(work_handle, pose(hand_R={"rotation": rot(0.18, -0.08, 0.08)}))),
        (39, work_reach), (49, work_rest),
    ])

    # Hold a sample at chest/eye height and rotate it against the inspection
    # light.  Head and wrist counter-motion makes the colour check readable.
    inspect_rest = work_rest
    inspect_hold = pose(
        ribcage={"rotation": rot(-0.045, 0.08, 0)},
        neck1={"rotation": rot(0.035, 0.08, 0)},
        head={"rotation": rot(0.06, 0.15, -0.025)},
        upperArm_L={"rotation": rot(1.12, -0.12, -0.08)},
        foreArm_L={"rotation": rot(1.18, 0.04, 0.08)},
        hand_L={"rotation": rot(-0.16, 0.18, -0.16)},
        upperArm_R={"rotation": rot(0.28, 0, 0.06)},
        foreArm_R={"rotation": rot(0.38, 0, -0.03)},
    )
    actions["Inspect"] = (False, [
        (1, inspect_rest), (10, inspect_hold),
        (20, merged(inspect_hold, pose(hand_L={"rotation": rot(-0.16, -0.22, -0.12)}, head={"rotation": rot(0.04, 0.05, 0.02)}))),
        (31, merged(inspect_hold, pose(hand_L={"rotation": rot(-0.16, 0.26, -0.2)}, head={"rotation": rot(0.08, 0.22, -0.035)}))),
        (40, inspect_hold), (49, inspect_rest),
    ])

    # Sample rises to the nose, pauses for two visibly separate sniffs, then
    # lowers.  The torso remains square to the table.
    smell_hold = pose(
        ribcage={"rotation": rot(-0.035, 0.05, 0)},
        neck1={"rotation": rot(0.08, 0.04, 0)},
        head={"rotation": rot(0.13, 0.08, 0)},
        upperArm_L={"rotation": rot(1.32, -0.1, -0.1)},
        foreArm_L={"rotation": rot(1.36, 0.02, 0.08)},
        hand_L={"rotation": rot(-0.22, 0.12, -0.12)},
        upperArm_R={"rotation": rot(0.22, 0, 0.04)},
        foreArm_R={"rotation": rot(0.32, 0, 0)},
    )
    actions["Smell"] = (False, [
        (1, work_rest), (11, smell_hold),
        (17, merged(smell_hold, pose(head={"rotation": rot(0.19, 0.08, 0)}))),
        (22, smell_hold),
        (28, merged(smell_hold, pose(head={"rotation": rot(0.19, 0.08, 0)}))),
        (35, smell_hold), (49, work_rest),
    ])

    # Right hand brings a tasting spoon to the mouth; a small chin motion is
    # deliberately held long enough to read from the gameplay camera.
    taste_hold = pose(
        ribcage={"rotation": rot(-0.025, -0.04, 0)},
        neck1={"rotation": rot(0.025, -0.03, 0)},
        head={"rotation": rot(0.06, -0.06, 0)},
        upperArm_R={"rotation": rot(1.34, 0.08, 0.1)},
        foreArm_R={"rotation": rot(1.42, -0.03, -0.08)},
        hand_R={"rotation": rot(-0.28, -0.12, 0.14)},
        upperArm_L={"rotation": rot(0.34, 0, -0.05)},
        foreArm_L={"rotation": rot(0.45, 0, 0)},
    )
    actions["Taste"] = (False, [
        (1, work_rest), (10, merged(work_reach, pose(upperArm_R={"rotation": rot(0.94, 0.06, 0.08)}))),
        (20, taste_hold),
        (27, merged(taste_hold, pose(head={"rotation": rot(0.15, -0.06, 0)}))),
        (34, taste_hold), (41, work_reach), (49, work_rest),
    ])

    # Analyzer interaction: look at the panel, press once, then record/confirm
    # with a second smaller input rather than continuously waving the arm.
    operate_ready = pose(
        ribcage={"rotation": rot(-0.08, -0.09, 0)},
        neck1={"rotation": rot(0.03, -0.07, 0)},
        head={"rotation": rot(0.06, -0.14, 0)},
        upperArm_R={"rotation": rot(0.98, 0.08, 0.08)},
        foreArm_R={"rotation": rot(0.52, 0, -0.05)},
        hand_R={"rotation": rot(-0.16, 0, 0.08)},
        upperArm_L={"rotation": rot(0.2, 0, -0.04)},
        foreArm_L={"rotation": rot(0.3, 0, 0)},
    )
    actions["Operate"] = (False, [
        (1, work_rest), (11, operate_ready),
        (18, merged(operate_ready, pose(upperArm_R={"rotation": rot(1.08, 0.08, 0.08)}, hand_R={"rotation": rot(-0.28, 0, 0.08)}))),
        (24, operate_ready),
        (31, merged(operate_ready, pose(foreArm_R={"rotation": rot(0.64, 0, -0.05)}, hand_R={"rotation": rot(-0.24, 0, 0.08)}))),
        (39, operate_ready), (49, work_rest),
    ])

    # Calm explanatory conversation with alternating open-handed gestures.
    talk_neutral = pose(
        pelvis_torsoControl={"location": loc()}, ribcage={"rotation": rot()},
        neck1={"rotation": rot()}, head={"rotation": rot()},
        upperArm_L={"rotation": rot(0.12, 0, 0)}, foreArm_L={"rotation": rot(0.18, 0, 0)}, hand_L={"rotation": rot()},
        upperArm_R={"rotation": rot(0.12, 0, 0)}, foreArm_R={"rotation": rot(0.18, 0, 0)}, hand_R={"rotation": rot()},
    )
    actions["Talk"] = (True, [
        (1, talk_neutral),
        (13, merged(talk_neutral, pose(
            head={"rotation": rot(0.04, -0.08, 0)},
            upperArm_R={"rotation": rot(0.58, 0.08, 0.12)},
            foreArm_R={"rotation": rot(0.72, 0, -0.08)}, hand_R={"rotation": rot(0, -0.18, 0.22)},
        ))),
        (25, merged(talk_neutral, pose(head={"rotation": rot(0.08, 0, 0)}))),
        (37, merged(talk_neutral, pose(
            head={"rotation": rot(0.03, 0.08, 0)},
            upperArm_L={"rotation": rot(0.54, -0.08, -0.12)},
            foreArm_L={"rotation": rot(0.7, 0, 0.08)}, hand_L={"rotation": rot(0, 0.18, -0.22)},
        ))),
        (49, talk_neutral),
    ])

    # Two-handed milk-can tip.  The gameplay director drives the can and milk
    # stream; this clip supplies anticipation, weight, and follow-through.
    pour_grip = pose(
        pelvis_torsoControl={"location": loc(0, 0.035, 0)},
        lumbar1={"rotation": rot(-0.08, 0, 0)}, ribcage={"rotation": rot(-0.13, 0, 0)},
        neck1={"rotation": rot(0.06, 0, 0)}, head={"rotation": rot(0.1, 0, 0)},
        upperArm_L={"rotation": rot(0.9, -0.05, -0.12)}, foreArm_L={"rotation": rot(0.72, 0, 0.08)},
        upperArm_R={"rotation": rot(0.9, 0.05, 0.12)}, foreArm_R={"rotation": rot(0.72, 0, -0.08)},
        hand_L={"rotation": rot(-0.1, 0, -0.16)}, hand_R={"rotation": rot(-0.1, 0, 0.16)},
    )
    pour_tip = merged(pour_grip, pose(
        pelvis_torsoControl={"location": loc(0, 0.065, 0)},
        lumbar1={"rotation": rot(-0.2, 0, 0)}, ribcage={"rotation": rot(-0.28, 0, 0)},
        head={"rotation": rot(0.16, 0, 0)},
        upperArm_L={"rotation": rot(1.22, -0.08, -0.16)}, foreArm_L={"rotation": rot(0.94, 0, 0.1)},
        upperArm_R={"rotation": rot(1.22, 0.08, 0.16)}, foreArm_R={"rotation": rot(0.94, 0, -0.1)},
        hand_L={"rotation": rot(-0.48, 0.06, -0.28)}, hand_R={"rotation": rot(-0.48, -0.06, 0.28)},
    ))
    actions["Pour"] = (False, [
        (1, work_rest), (9, pour_grip), (19, pour_tip),
        (35, merged(pour_tip, pose(head={"rotation": rot(0.19, 0.05, 0)}))),
        (42, pour_grip), (49, work_rest),
    ])

    # Chair-height seated supervision.  Feet move forward while the pelvis is
    # lowered through the torso controller, allowing the existing leg IK to
    # form the knee bend without additional runtime bones.
    sit_base = pose(
        # Lower the hips to chair-seat height and place the ankles directly
        # beneath forward knees: horizontal thighs, vertical shins, ~90° bend.
        pelvis_torsoControl={"location": loc(0, 0.98, 0)},
        footControl_L={"location": loc(0, 1.22, 0.02)},
        footControl_R={"location": loc(0, 1.22, 0.02)},
        lumbar1={"rotation": rot(-0.04, 0, 0)}, ribcage={"rotation": rot(-0.025, 0, 0)},
        neck1={"rotation": rot()}, head={"rotation": rot()},
        upperArm_L={"rotation": rot(0.3, 0, -0.04)}, foreArm_L={"rotation": rot(0.62, 0, 0.03)}, hand_L={"rotation": rot(-0.08, 0, 0)},
        upperArm_R={"rotation": rot(0.3, 0, 0.04)}, foreArm_R={"rotation": rot(0.62, 0, -0.03)}, hand_R={"rotation": rot(-0.08, 0, 0)},
    )
    actions["Sit"] = (True, [
        (1, sit_base),
        (13, merged(sit_base, pose(head={"rotation": rot(0.01, -0.12, 0)}))),
        (25, merged(sit_base, pose(ribcage={"rotation": rot(-0.015, 0.04, 0)}, head={"rotation": rot(0.025, 0.13, 0)}))),
        (37, merged(sit_base, pose(head={"rotation": rot(0.015, 0.05, 0)}))),
        (49, sit_base),
    ])

    # Standing side pet: repeated shoulder-led strokes with a slight bend at
    # the waist.  Actor navigation already aligns the farmer beside the cow.
    pet_reach = pose(
        pelvis_torsoControl={"location": loc(0, 0.025, 0)},
        lumbar1={"rotation": rot(-0.12, 0.12, 0)}, ribcage={"rotation": rot(-0.18, 0.18, 0)},
        neck1={"rotation": rot(0.05, 0.08, 0)}, head={"rotation": rot(0.12, 0.16, -0.04)},
        upperArm_R={"rotation": rot(0.9, 0.18, 0.28)}, foreArm_R={"rotation": rot(0.52, 0, -0.18)}, hand_R={"rotation": rot(-0.16, -0.12, 0.12)},
        upperArm_L={"rotation": rot(0.14, 0, -0.02)}, foreArm_L={"rotation": rot(0.2, 0, 0)},
    )
    actions["Pet"] = (True, [
        (1, pet_reach),
        (9, merged(pet_reach, pose(upperArm_R={"rotation": rot(0.78, 0.12, 0.24)}, foreArm_R={"rotation": rot(0.42, 0, -0.14)}))),
        (17, pet_reach),
        (25, merged(pet_reach, pose(upperArm_R={"rotation": rot(0.76, 0.14, 0.22)}, foreArm_R={"rotation": rot(0.4, 0, -0.12)}, head={"rotation": rot(0.15, 0.16, -0.04)}))),
        (33, pet_reach),
    ])

    # Convert helper-friendly keys once at the boundary.
    return {
        name: (cyclic, [(frame, normalize_bone_keys(values)) for frame, values in keys])
        for name, (cyclic, keys) in actions.items()
    }


def main():
    scene = bpy.context.scene
    scene.render.fps = FPS
    rig = bpy.data.objects.get(RIG_NAME)
    if rig is None or rig.type != "ARMATURE":
        raise RuntimeError(f"Open the PLANAR game-ready file; {RIG_NAME} was not found")

    actions = specialist_keys()
    for name in SPECIALIST_ACTIONS:
        cyclic, keys = actions[name]
        create_action(rig, name, keys, cyclic=cyclic)

    rig.animation_data.action = bpy.data.actions["Idle"]
    scene.frame_start = 1
    scene.frame_end = 49
    scene.frame_set(1)
    reset_pose(rig)

    # Keep the female on Idle as well so saving never leaves either character
    # in a specialist contact pose.
    female = bpy.data.objects.get("PlanarFemaleRig")
    if female:
        female.animation_data_create()
        female.animation_data.action = bpy.data.actions["Idle"]
        reset_pose(female)

    bpy.ops.wm.save_as_mainfile(filepath=bpy.data.filepath)
    print("Built PLANAR specialist actions:", ", ".join(SPECIALIST_ACTIONS))


if __name__ == "__main__":
    main()
