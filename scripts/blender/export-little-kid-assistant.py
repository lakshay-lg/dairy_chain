"""Build the Little Kid marketplace source into a game-ready assistant GLB.

Run with Blender in background mode while opening the original source file:

    blender -b '/path/to/Little Kid 1.blend' \
      --python scripts/blender/export-little-kid-assistant.py

The source blend is never saved. The script strips authoring controls, removes
unused mouth geometry, simplifies the visible meshes, rebuilds small glTF-safe
materials, adds lightweight locomotion, and writes only the runtime selection.
"""

from __future__ import annotations

import os
import math
from array import array

import bmesh
import bpy
from mathutils import Euler, Vector


PROJECT_ROOT = "/home/lakshay/Code/threejs main scene v3"
OUTPUT = os.path.join(
    PROJECT_ROOT,
    "public/assets/models/characters/little_kid_assistant.glb",
)

RUNTIME_MESH_RATIOS = {
    "CC_Base_Body": 0.75,
    "Hair": 0.45,
    "_0": 0.5,
    "Cube_002": 0.7,
    "Toon_Sneakers_B": 0.55,
    "CC_Base_Eye": 1.0,
    "CC_Eyelash": 1.0,
}

HIGH_DETAIL_MATERIALS = {
    "Hair_Acc",
    "Hair_Transparency",
    "Std_Cornea_L",
    "Std_Cornea_R",
    "Std_Eye_L",
    "Std_Eye_R",
    "Std_Eyelash",
    "Std_Skin_Head",
}

DIFFUSE_IMAGES = {
    "GoZMesh_Default_Material": "GoZMesh_Default_Material_Diffuse",
    "Hair_Acc": "Hair_Acc_Diffuse",
    "Hair_Transparency": "Hair_Transparency_Diffuse",
    "Material_001_002": "Material_001_002_Diffuse",
    "Std_Cornea_L": "Std_Cornea_L_Diffuse",
    "Std_Cornea_R": "Std_Cornea_R_Diffuse",
    "Std_Eye_L": "Std_Eye_L_Diffuse",
    "Std_Eye_R": "Std_Eye_R_Diffuse",
    "Std_Eyelash": "Std_Eyelash_Diffuse",
    "Std_Nails": "Std_Nails_Diffuse",
    "Std_Skin_Arm": "Std_Skin_Arm_Diffuse",
    "Std_Skin_Body": "Std_Skin_Body_Diffuse",
    "Std_Skin_Head": "Std_Skin_Head_Diffuse",
    "Std_Skin_Leg": "Std_Skin_Leg_Diffuse",
}

OPACITY_IMAGES = {
    "Hair_Transparency": "Hair_Transparency_Opacity",
    "Std_Cornea_L": "Std_Cornea_L_Opacity",
    "Std_Cornea_R": "Std_Cornea_R_Opacity",
    "Std_Eyelash": "Std_Eyelash_Opacity",
}


def image_named(fragment):
    exact = bpy.data.images.get(fragment)
    if exact:
        return exact
    fragment_lower = fragment.lower()
    return next(
        (image for image in bpy.data.images if fragment_lower in image.name.lower()),
        None,
    )


def resize_image(image, maximum=512):
    if not image or not image.has_data:
        return image
    width, height = image.size
    largest = max(width, height)
    if largest <= maximum:
        return image
    scale = maximum / largest
    image.scale(max(1, round(width * scale)), max(1, round(height * scale)))
    image.pack()
    return image


def combine_color_opacity(color, opacity, name, maximum):
    color = resize_image(color, maximum)
    opacity = resize_image(opacity, maximum)
    if not color or not opacity or not color.has_data or not opacity.has_data:
        return color

    width, height = color.size
    if tuple(opacity.size) != (width, height):
        opacity.scale(width, height)

    color_pixels = array("f", [0.0]) * (width * height * 4)
    opacity_pixels = array("f", [0.0]) * (width * height * 4)
    color.pixels.foreach_get(color_pixels)
    opacity.pixels.foreach_get(opacity_pixels)
    for index in range(width * height):
        color_pixels[index * 4 + 3] = opacity_pixels[index * 4]

    combined = bpy.data.images.new(name, width=width, height=height, alpha=True)
    combined.pixels.foreach_set(color_pixels)
    combined.colorspace_settings.name = "sRGB"
    combined.pack()
    return combined


def rebuild_material(material):
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    nodes.clear()

    output = nodes.new("ShaderNodeOutputMaterial")
    shader = nodes.new("ShaderNodeBsdfPrincipled")
    shader.inputs["Roughness"].default_value = 0.72
    shader.inputs["Metallic"].default_value = 0.0
    links.new(shader.outputs["BSDF"], output.inputs["Surface"])

    maximum = 1024 if material.name in HIGH_DETAIL_MATERIALS else 512
    diffuse_name = DIFFUSE_IMAGES.get(material.name)
    diffuse = image_named(diffuse_name) if diffuse_name else None
    opacity_name = OPACITY_IMAGES.get(material.name)
    opacity = image_named(opacity_name) if opacity_name else None
    if diffuse and opacity:
        diffuse = combine_color_opacity(
            diffuse,
            opacity,
            f"{material.name}_RuntimeRGBA",
            maximum,
        )
    else:
        diffuse = resize_image(diffuse, maximum)
    if diffuse:
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = diffuse
        texture.interpolation = "Linear"
        links.new(texture.outputs["Color"], shader.inputs["Base Color"])
        if diffuse.channels == 4:
            links.new(texture.outputs["Alpha"], shader.inputs["Alpha"])

    if opacity:
        try:
            material.surface_render_method = "DITHERED"
        except (AttributeError, TypeError):
            pass
    material.use_backface_culling = False


def strip_shape_keys(obj):
    if not obj.data.shape_keys:
        return
    while obj.data.shape_keys and len(obj.data.shape_keys.key_blocks):
        obj.shape_key_remove(obj.data.shape_keys.key_blocks[-1])


def bake_neutral_eyelids(obj, closure=0.74):
    """Bake a relaxed lid opening while preserving the complete eye spheres."""
    shape_keys = obj.data.shape_keys
    if not shape_keys:
        return
    keyed = {
        "eyeBlinkLeft": closure,
        "eyeBlinkRight": closure,
    }
    for key in shape_keys.key_blocks:
        key.value = keyed.get(key.name, 0.0)

    # Evaluate the relative shape-key mix directly so removing authoring shape
    # keys cannot snap the eyelids back to the exaggerated fully-open basis.
    mixed = []
    blocks = list(shape_keys.key_blocks)
    basis = blocks[0]
    for index, vertex in enumerate(basis.data):
        coordinate = vertex.co.copy()
        for key in blocks[1:]:
            if key.value == 0.0:
                continue
            coordinate += (
                key.data[index].co - key.relative_key.data[index].co
            ) * key.value
        mixed.append(coordinate)

    strip_shape_keys(obj)
    for vertex, coordinate in zip(obj.data.vertices, mixed):
        vertex.co = coordinate
    obj.data.update()


def remove_body_hidden_by_dress(obj):
    """Delete skin that is permanently covered so it cannot pierce the dress."""
    mesh = obj.data
    editable = bmesh.new()
    editable.from_mesh(mesh)
    hidden = [
        vertex
        for vertex in editable.verts
        if 4.5 < vertex.co.z < 35.5 and abs(vertex.co.x) < 10.8
    ]
    bmesh.ops.delete(editable, geom=hidden, context="VERTS")
    editable.to_mesh(mesh)
    editable.free()
    mesh.update()


def inflate_clothing(obj, amount=0.35):
    mesh = obj.data
    mesh.update()
    for vertex in mesh.vertices:
        vertex.co += vertex.normal * amount
    mesh.update()


def recess_eyes(obj, scale=0.9, inset=0.05):
    """Keep each full eye inside the skull and expose only its front cap."""
    mesh = obj.data
    halves = {
        -1: [vertex for vertex in mesh.vertices if vertex.co.x < 0],
        1: [vertex for vertex in mesh.vertices if vertex.co.x >= 0],
    }
    for vertices in halves.values():
        center = sum((vertex.co for vertex in vertices), Vector()) / len(vertices)
        for vertex in vertices:
            vertex.co = center + (vertex.co - center) * scale
            # The character looks towards local -Y; positive Y moves the
            # eyeball into the socket while the iris remains visible.
            vertex.co.y += inset
    mesh.update()


def simplify_mesh(obj, ratio):
    if obj.name == "CC_Base_Body":
        bake_neutral_eyelids(obj)
        remove_body_hidden_by_dress(obj)
    else:
        strip_shape_keys(obj)
    if obj.name == "Cube_002":
        inflate_clothing(obj)
    elif obj.name == "CC_Base_Eye":
        recess_eyes(obj)
    if ratio >= 0.999:
        return
    modifier = obj.modifiers.new(name="Assistant_Runtime_Decimate", type="DECIMATE")
    modifier.ratio = ratio
    modifier.use_collapse_triangulate = True
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    obj.select_set(False)


def create_hair_scalp(rig):
    """Opaque low-poly under-layer that prevents a bare head at any angle."""
    segments = 18
    rings = 7
    center = Vector((0.0, 0.012, 0.438))
    radius = Vector((0.106, 0.101, 0.122))
    theta_max = 1.72
    vertices = [tuple(center + Vector((0, 0, radius.z)))]
    for ring in range(1, rings + 1):
        theta = theta_max * ring / rings
        radial = math.sin(theta)
        for segment in range(segments):
            phi = 2 * math.pi * segment / segments
            vertices.append((
                center.x + radius.x * radial * math.cos(phi),
                center.y + radius.y * radial * math.sin(phi),
                center.z + radius.z * math.cos(theta),
            ))

    faces = []
    for segment in range(segments):
        faces.append((
            0,
            1 + segment,
            1 + (segment + 1) % segments,
        ))
    for ring in range(1, rings):
        lower = 1 + (ring - 1) * segments
        upper = 1 + ring * segments
        for segment in range(segments):
            next_segment = (segment + 1) % segments
            faces.append((
                lower + segment,
                upper + segment,
                upper + next_segment,
                lower + next_segment,
            ))

    # Continue only the rear half of the cap down over the nape. A complete
    # lower ring would intrude into the forehead and face.
    previous = 1 + (rings - 1) * segments
    rear_segments = list(range(segments // 2 + 1))
    for theta in (1.98, 2.22):
        row = len(vertices)
        radial = math.sin(theta)
        for segment in rear_segments:
            phi = 2 * math.pi * segment / segments
            vertices.append((
                center.x + radius.x * radial * math.cos(phi),
                center.y + radius.y * radial * math.sin(phi),
                center.z + radius.z * math.cos(theta),
            ))
        for segment in range(len(rear_segments) - 1):
            faces.append((
                previous + segment,
                row + segment,
                row + segment + 1,
                previous + segment + 1,
            ))
        previous = row

    mesh = bpy.data.meshes.new("Assistant_HairScalpMesh")
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    scalp = bpy.data.objects.new("Assistant_HairScalp", mesh)
    bpy.context.scene.collection.objects.link(scalp)

    material = bpy.data.materials.new("Assistant_HairScalp_Material")
    material.diffuse_color = (0.32, 0.14, 0.025, 1.0)
    material.use_nodes = True
    shader = material.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = material.diffuse_color
    shader.inputs["Roughness"].default_value = 0.82
    material.use_backface_culling = False
    scalp.data.materials.append(material)

    world_matrix = scalp.matrix_world.copy()
    scalp.parent = rig
    scalp.parent_type = "BONE"
    scalp.parent_bone = "head.x"
    scalp.matrix_world = world_matrix
    return scalp


def clear_authoring_animation(rig):
    if rig.animation_data:
        rig.animation_data_clear()
    for action in list(bpy.data.actions):
        bpy.data.actions.remove(action)


CONTROL_BONES = (
    "c_root_master.x",
    "c_hand_ik.l",
    "c_hand_ik.r",
    "c_foot_ik.l",
    "c_foot_ik.r",
)

RELAXED_CONTROL_OFFSETS = {
    # Keep the hands just outside the dress and below the hips. The authored
    # rest targets are wide enough to make the elbows and palms splay out.
    "c_hand_ik.l": Vector((-0.023, -0.002, -0.034)),
    "c_hand_ik.r": Vector((0.023, -0.002, -0.034)),
}

RELAXED_CONTROL_ROTATIONS = {
    # Reduce the authored outward wrist flare while keeping palms relaxed.
    "c_hand_ik.l": Vector((0.25, 0.0, 0.4)),
    "c_hand_ik.r": Vector((0.25, 0.0, -0.4)),
}


def capture_control_base(rig):
    missing = [name for name in CONTROL_BONES if name not in rig.pose.bones]
    if missing:
        raise RuntimeError(f"Missing Little Kid controls: {missing}")
    return {
        name: {
            "location": rig.pose.bones[name].location.copy(),
            "rotation": rig.pose.bones[name].rotation_euler.copy(),
        }
        for name in CONTROL_BONES
    }


def restore_control_base(rig, base):
    for name, transform in base.items():
        rig.pose.bones[name].location = transform["location"]
        rig.pose.bones[name].rotation_euler = transform["rotation"]


def key_control_pose(rig, base, frame, offsets):
    restore_control_base(rig, base)
    for name in CONTROL_BONES:
        relaxed = RELAXED_CONTROL_OFFSETS.get(name, Vector())
        dynamic = Vector(offsets.get(name, (0, 0, 0)))
        control = rig.pose.bones[name]
        control.location = base[name]["location"] + relaxed + dynamic
        control.keyframe_insert(
            "location",
            frame=frame,
            group=name,
        )
        rotation = RELAXED_CONTROL_ROTATIONS.get(name)
        if rotation is not None:
            control.rotation_mode = "XYZ"
            control.rotation_euler = Euler(tuple(
                base[name]["rotation"][axis] + rotation[axis]
                for axis in range(3)
            ))
            control.keyframe_insert(
                "rotation_euler",
                frame=frame,
                group=name,
            )

    # A keyed deformation bone makes Blender's glTF exporter sample the
    # constraint-driven result even though the animator-facing IK controls are
    # deliberately omitted from the runtime skeleton.
    marker = rig.pose.bones["head.x"]
    marker.rotation_mode = "QUATERNION"
    marker.keyframe_insert(
        "rotation_quaternion",
        frame=frame,
        group=marker.name,
    )


def make_action(rig, base, name, poses):
    action = bpy.data.actions.new(name=name)
    action.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = action
    for frame, offsets in poses:
        key_control_pose(rig, base, frame, offsets)
    return action


def build_actions(rig):
    base = capture_control_base(rig)
    make_action(rig, base, "Idle", (
        (1, {}),
        (25, {
            "c_root_master.x": (0, 0, 0.004),
            "c_hand_ik.l": (0, 0, 0.002),
            "c_hand_ik.r": (0, 0, 0.002),
        }),
        (49, {}),
    ))

    walk = []
    for frame, phase in ((1, 1), (7, 0), (13, -1), (19, 0), (25, 1)):
        left_lift = 0.022 if phase == 0 and frame == 7 else 0
        right_lift = 0.022 if phase == 0 and frame == 19 else 0
        left_hand_lift = 0.007 if phase > 0 else (0.002 if phase == 0 else 0)
        right_hand_lift = 0.007 if phase < 0 else (0.002 if phase == 0 else 0)
        walk.append((frame, {
            "c_root_master.x": (0, 0, 0.009 if phase == 0 else 0),
            "c_foot_ik.l": (0, 0.042 * phase, left_lift),
            "c_foot_ik.r": (0, -0.042 * phase, right_lift),
            "c_hand_ik.l": (0, -0.021 * phase, left_hand_lift),
            "c_hand_ik.r": (0, 0.021 * phase, right_hand_lift),
        }))
    make_action(rig, base, "Walk", walk)

    run = []
    for frame, phase in ((1, 1), (5, 0), (9, -1), (13, 0), (17, 1)):
        left_lift = 0.038 if phase == 0 and frame == 5 else 0
        right_lift = 0.038 if phase == 0 and frame == 13 else 0
        left_hand_lift = 0.012 if phase > 0 else (0.004 if phase == 0 else 0)
        right_hand_lift = 0.012 if phase < 0 else (0.004 if phase == 0 else 0)
        run.append((frame, {
            "c_root_master.x": (0, 0, 0.018 if phase == 0 else 0.003),
            "c_foot_ik.l": (0, 0.065 * phase, left_lift),
            "c_foot_ik.r": (0, -0.065 * phase, right_lift),
            "c_hand_ik.l": (0, -0.034 * phase, left_hand_lift),
            "c_hand_ik.r": (0, 0.034 * phase, right_hand_lift),
        }))
    make_action(rig, base, "Run", run)

    rig.animation_data.action = bpy.data.actions["Idle"]
    restore_control_base(rig, base)
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 49
    bpy.context.scene.render.fps = 24
    bpy.context.scene.frame_set(1)


def main():
    rig = bpy.data.objects.get("rig")
    if not rig or rig.type != "ARMATURE":
        raise RuntimeError("Expected the Little Kid armature named 'rig'")

    runtime_meshes = []
    for object_name, ratio in RUNTIME_MESH_RATIOS.items():
        obj = bpy.data.objects.get(object_name)
        if not obj or obj.type != "MESH":
            raise RuntimeError(f"Missing runtime mesh: {object_name}")
        runtime_meshes.append(obj)
        simplify_mesh(obj, ratio)

    used_materials = {
        slot.material
        for obj in runtime_meshes
        for slot in obj.material_slots
        if slot.material
    }
    for material in used_materials:
        rebuild_material(material)

    scalp = create_hair_scalp(rig)
    runtime_meshes.append(scalp)
    used_materials.add(scalp.material_slots[0].material)

    clear_authoring_animation(rig)
    build_actions(rig)

    bpy.ops.object.select_all(action="DESELECT")
    rig.select_set(True)
    for obj in runtime_meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig

    os.makedirs(os.path.dirname(OUTPUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUTPUT,
        export_format="GLB",
        export_image_format="WEBP",
        export_image_quality=76,
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_merge_animation="ACTION",
        export_bake_animation=True,
        export_force_sampling=True,
        export_skins=True,
        export_def_bones=True,
        export_all_influences=False,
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

    triangles = sum(
        sum(max(0, len(poly.vertices) - 2) for poly in obj.data.polygons)
        for obj in runtime_meshes
    )
    print(
        "ASSISTANT_EXPORT",
        OUTPUT,
        os.path.getsize(OUTPUT),
        "bytes",
        triangles,
        "triangles",
        len(runtime_meshes),
        "meshes",
        len(used_materials),
        "materials",
    )


if __name__ == "__main__":
    main()
