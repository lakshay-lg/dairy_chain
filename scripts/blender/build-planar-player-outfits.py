"""Build non-destructive skinned outfits for the PLANAR player/NPC rigs.

Every garment starts from a duplicate of its target body surface and therefore
inherits the exact armature modifier, UVs, vertex groups, and skin weights. The
production base source and base runtime GLBs are never edited.
"""

from __future__ import annotations

import os

import bmesh
import bpy


PROJECT_ROOT = "/home/lakshay/Code/threejs main scene v3"
SOURCE_BLEND = os.path.join(
    PROJECT_ROOT,
    "assets/blender/character-source/Planar_Human_Base_Rigs_GameReady.blend",
)
AUTHORING_BLEND = os.path.join(
    PROJECT_ROOT,
    "assets/blender/character-source/Planar_Player_Outfits.blend",
)
OUTPUT_MASK = os.path.join(
    PROJECT_ROOT,
    "public/assets/textures/characters/planar_full_uniform_body_mask.png",
)
MASK_WIDTH = 256
MASK_HEIGHT = 4

EXPOSED_GROUPS = {"head", "neck1", "neck2", "hand.L", "hand.R"}
ARM_GROUPS = {
    "upperArm.L", "upperArm_rotate.L", "foreArm.L", "foreArm_rotate.L", "hand.L",
    "upperArm.R", "upperArm_rotate.R", "foreArm.R", "foreArm_rotate.R", "hand.R",
}

OUTFITS = (
    {
        "id": "dairy",
        "variant": "male",
        "body": "PlanarMaleBase",
        "rig": "PlanarMaleRig",
        "object": "OUTFIT_DAIRY_MALE",
        "material": "DAIRY_UNIFORM",
        "attribute": "DairyPalette",
        "output": "planar_male_outfit_dairy.glb",
        "palette": (
            (0.906, 0.930, 0.918, 1.0),
            (0.055, 0.300, 0.390, 1.0),
            (0.020, 0.105, 0.155, 1.0),
            (0.012, 0.025, 0.035, 1.0),
            (0.015, 0.560, 0.510, 1.0),
        ),
    },
    {
        "id": "factory",
        "variant": "male",
        "body": "PlanarMaleBase",
        "rig": "PlanarMaleRig",
        "object": "OUTFIT_FACTORY_STAFF_MALE",
        "material": "FACTORY_STAFF_UNIFORM",
        "attribute": "FactoryStaffPalette",
        "output": "planar_male_outfit_factory_staff.glb",
        "palette": (
            (0.835, 0.875, 0.865, 1.0),
            (0.060, 0.250, 0.315, 1.0),
            (0.025, 0.090, 0.145, 1.0),
            (0.012, 0.024, 0.032, 1.0),
            (0.020, 0.675, 0.620, 1.0),
        ),
    },
    {
        "id": "delivery",
        "variant": "male",
        "body": "PlanarMaleBase",
        "rig": "PlanarMaleRig",
        "object": "OUTFIT_DELIVERY_MALE",
        "material": "DELIVERY_UNIFORM",
        "attribute": "DeliveryPalette",
        "output": "planar_male_outfit_delivery.glb",
        "palette": (
            (0.930, 0.365, 0.055, 1.0),
            (0.040, 0.155, 0.235, 1.0),
            (0.050, 0.075, 0.095, 1.0),
            (0.012, 0.022, 0.028, 1.0),
            (0.965, 0.690, 0.105, 1.0),
        ),
    },
    {
        "id": "factory",
        "variant": "female",
        "body": "PlanarFemaleBase",
        "rig": "PlanarFemaleRig",
        "object": "OUTFIT_FACTORY_STAFF_FEMALE",
        "material": "FACTORY_STAFF_FEMALE_UNIFORM",
        "attribute": "FactoryStaffFemalePalette",
        "output": "planar_female_outfit_factory_staff.glb",
        "palette": (
            (0.835, 0.875, 0.865, 1.0),
            (0.060, 0.250, 0.315, 1.0),
            (0.025, 0.090, 0.145, 1.0),
            (0.012, 0.024, 0.032, 1.0),
            (0.020, 0.675, 0.620, 1.0),
        ),
    },
    {
        "id": "supervisor",
        "variant": "female",
        "body": "PlanarFemaleBase",
        "rig": "PlanarFemaleRig",
        "object": "OUTFIT_SUPERVISOR_FEMALE",
        "material": "SUPERVISOR_UNIFORM",
        "attribute": "SupervisorPalette",
        "output": "planar_female_outfit_supervisor.glb",
        "palette": (
            (0.875, 0.845, 0.775, 1.0),
            (0.040, 0.275, 0.315, 1.0),
            (0.070, 0.105, 0.130, 1.0),
            (0.018, 0.028, 0.035, 1.0),
            (0.790, 0.535, 0.145, 1.0),
        ),
    },
    {
        "id": "resident",
        "variant": "female",
        "body": "PlanarFemaleBase",
        "rig": "PlanarFemaleRig",
        "object": "OUTFIT_RESIDENT_FEMALE",
        "material": "RESIDENT_CASUAL",
        "attribute": "ResidentPalette",
        "output": "planar_female_outfit_resident.glb",
        "palette": (
            (0.485, 0.190, 0.310, 1.0),
            (0.860, 0.645, 0.500, 1.0),
            (0.075, 0.245, 0.270, 1.0),
            (0.105, 0.075, 0.070, 1.0),
            (0.850, 0.515, 0.205, 1.0),
        ),
    },
)


def group_weights(body):
    names = {group.index: group.name for group in body.vertex_groups}
    return [
        {
            names[item.group]: item.weight
            for item in vertex.groups
            if item.group in names
        }
        for vertex in body.data.vertices
    ]


def face_exposed_weight(polygon, weights):
    return sum(
        sum(weights[index].get(group, 0.0) for group in EXPOSED_GROUPS)
        for index in polygon.vertices
    ) / max(1, len(polygon.vertices))


def selected_faces(body):
    weights = group_weights(body)
    return {
        polygon.index
        for polygon in body.data.polygons
        if face_exposed_weight(polygon, weights) < 0.52
    }


def character_point(body, rig, local_point):
    """Return source-world coordinates relative to the target rig origin."""
    return body.matrix_world @ local_point - rig.matrix_world.translation


def polygon_group_weight(polygon, weights, groups):
    return sum(
        sum(weights[index].get(group, 0.0) for group in groups)
        for index in polygon.vertices
    ) / max(1, len(polygon.vertices))


def material_index(spec, point, polygon, weights):
    x, y, z = point
    is_arm = polygon_group_weight(polygon, weights, ARM_GROUPS) > 0.38
    if is_arm:
        if z < 1.96:
            return 4
        if z > 2.82:
            return 1
        return 0
    if z < 0.53:
        return 3
    if z < 2.13:
        return 2

    if spec["id"] in {"factory", "delivery"}:
        if 2.84 < z < 3.04:
            return 1
    elif spec["id"] == "supervisor":
        if 2.92 < z < 3.05 and abs(x) < 0.19:
            return 4
        return 1
    elif spec["id"] == "resident":
        if 2.12 < z < 2.28:
            return 1
        if 2.82 < z < 3.02:
            return 4
    elif 2.10 < z < 2.25 or 2.86 < z < 3.03:
        return 1
    return 0


def make_uniform_material(spec):
    material = bpy.data.materials.new(spec["material"])
    material.diffuse_color = (1.0, 1.0, 1.0, 1.0)
    material.use_nodes = True
    principled = next(
        node for node in material.node_tree.nodes
        if node.type == "BSDF_PRINCIPLED"
    )
    principled.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    principled.inputs["Roughness"].default_value = 0.75
    principled.inputs["Metallic"].default_value = 0.0
    vertex_color = material.node_tree.nodes.new("ShaderNodeVertexColor")
    vertex_color.name = spec["attribute"]
    vertex_color.layer_name = spec["attribute"]
    material.node_tree.links.new(vertex_color.outputs["Color"], principled.inputs["Base Color"])
    return material


def apply_world_clearance(garment):
    normal_matrix = garment.matrix_world.to_3x3()
    inverse_matrix = normal_matrix.inverted()
    for vertex in garment.data.vertices:
        point = garment.matrix_world @ vertex.co
        relative_z = point.z - garment.parent.matrix_world.translation.z
        clearance = 0.026 if (
            0.82 < relative_z < 1.20
            or 1.82 < relative_z < 2.25
            or 2.55 < relative_z < 3.02
        ) else 0.018
        world_normal = (normal_matrix @ vertex.normal).normalized()
        vertex.co += inverse_matrix @ (world_normal * clearance)


def build_garment(spec):
    body = bpy.data.objects[spec["body"]]
    rig = bpy.data.objects[spec["rig"]]
    garment = body.copy()
    garment.data = body.data.copy()
    garment.name = spec["object"]
    garment.data.name = f"{spec['object']}_MESH"
    body.users_collection[0].objects.link(garment)
    garment.data.materials.clear()
    garment.data.materials.append(make_uniform_material(spec))

    chosen = selected_faces(body)
    mesh = garment.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(
        bm,
        geom=[face for face in bm.faces if face.index not in chosen],
        context="FACES",
    )
    loose = [vertex for vertex in bm.verts if not vertex.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    weights = group_weights(garment)

    palette = mesh.color_attributes.new(
        name=spec["attribute"],
        type="BYTE_COLOR",
        domain="CORNER",
    )
    mesh.color_attributes.active_color = palette
    for polygon in mesh.polygons:
        point = character_point(garment, rig, polygon.center)
        color = spec["palette"][material_index(spec, point, polygon, weights)]
        polygon.material_index = 0
        for loop_index in polygon.loop_indices:
            palette.data[loop_index].color_srgb = color

    apply_world_clearance(garment)
    garment["outfitId"] = spec["id"]
    garment["variant"] = spec["variant"]
    garment["bodyMask"] = os.path.basename(OUTPUT_MASK)
    garment.hide_set(False)
    garment.hide_render = False
    return garment, rig


def build_body_mask():
    pixels = []
    for _y in range(MASK_HEIGHT):
        for x in range(MASK_WIDTH):
            value = 0.0 if x < MASK_WIDTH // 2 else 1.0
            pixels.extend((value, value, value, 1.0))
    os.makedirs(os.path.dirname(OUTPUT_MASK), exist_ok=True)
    image = bpy.data.images.new(
        "PLANAR_FULL_UNIFORM_BODY_MASK",
        width=MASK_WIDTH,
        height=MASK_HEIGHT,
        alpha=True,
    )
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(pixels)
    image.file_format = "PNG"
    image.filepath_raw = OUTPUT_MASK
    image.save()


def export_garment(spec, garment, rig):
    output = os.path.join(
        PROJECT_ROOT,
        "public/assets/models/characters",
        spec["output"],
    )
    os.makedirs(os.path.dirname(output), exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    garment.hide_set(False)
    garment.select_set(True)
    rig.hide_set(False)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = garment
    bpy.ops.export_scene.gltf(
        filepath=output,
        export_format="GLB",
        use_selection=True,
        export_animations=False,
        export_skins=True,
        export_morph=False,
        export_lights=False,
        export_cameras=False,
        export_extras=True,
        export_yup=True,
        export_apply=False,
    )
    garment.data.calc_loop_triangles()
    return output, len(garment.data.loop_triangles)


def main():
    bpy.ops.wm.open_mainfile(filepath=SOURCE_BLEND)
    bpy.context.scene.frame_set(1)
    built = [(spec, *build_garment(spec)) for spec in OUTFITS]
    build_body_mask()

    for name in ("PlanarMaleBase", "PlanarFemaleBase"):
        body = bpy.data.objects[name]
        body.hide_set(True)
        body.hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=AUTHORING_BLEND, check_existing=False)

    print("Built PLANAR player outfits:")
    for spec, garment, rig in built:
        output, triangles = export_garment(spec, garment, rig)
        print(
            f"- {spec['id']} ({spec['variant']}): {output} "
            f"({os.path.getsize(output)} bytes, {triangles} triangles)"
        )
    print(f"- authoring: {AUTHORING_BLEND}")
    print(f"- body mask: {OUTPUT_MASK} ({MASK_WIDTH}x{MASK_HEIGHT})")


if __name__ == "__main__":
    main()
