"""Combine the source banana-tree pieces and export one Android-friendly GLB."""

from collections import Counter
from pathlib import Path
import sys

import bmesh
import bpy
from mathutils import Vector


def argument_after_separator(index: int, fallback: str) -> str:
    try:
        separator = sys.argv.index("--")
        return sys.argv[separator + index]
    except (ValueError, IndexError):
        return fallback


output_path = Path(argument_after_separator(1, "banana_tree_combined.glb")).resolve()
output_path.parent.mkdir(parents=True, exist_ok=True)

source_objects = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
if not source_objects:
    raise RuntimeError("The source file does not contain banana-tree meshes")

# The untouched source has one material slot per piece. Build a stable global
# table so the combined mesh retains trunk, leaf and banana face assignments.
materials = []
for source in source_objects:
    for slot in source.material_slots:
        material = slot.material
        if material and material not in materials:
            materials.append(material)

if not materials:
    raise RuntimeError("The source banana tree has no materials")

# Do not rely on generic source-material defaults. A previous export omitted
# baseColorFactor for leaf and fruit, which glTF correctly interprets as white.
# These explicit values also keep future combined exports visually consistent
# with the procedural orchard palette.
material_palette = {
    "Banana-Leaf": (0.049707, 0.283149, 0.059511, 1.0),
    "Banana-Trunk": (0.215861, 0.144129, 0.035601, 1.0),
    "Banana": (0.806952, 0.571125, 0.041452, 1.0),
}
for material in materials:
    color = material_palette.get(material.name)
    if color is None:
        continue
    material.diffuse_color = color
    material.metallic = 0.0
    material.roughness = 0.82 if material.name == "Banana-Leaf" else 0.88
    if material.use_nodes and material.node_tree:
        principled = next(
            (node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"),
            None,
        )
        if principled:
            principled.inputs["Base Color"].default_value = color
            principled.inputs["Metallic"].default_value = 0.0
            principled.inputs["Roughness"].default_value = material.roughness

material_index = {material: index for index, material in enumerate(materials)}
depsgraph = bpy.context.evaluated_depsgraph_get()
combined_bmesh = bmesh.new()

for source in source_objects:
    # The backup contains dead Armature modifiers after its rig was removed.
    # Discard those while allowing visible Solidify modifiers to be evaluated.
    for modifier in list(source.modifiers):
        if modifier.type == "ARMATURE" and modifier.object is None:
            source.modifiers.remove(modifier)

    depsgraph.update()
    evaluated_object = source.evaluated_get(depsgraph)
    evaluated_mesh = bpy.data.meshes.new_from_object(
        evaluated_object,
        preserve_all_data_layers=True,
        depsgraph=depsgraph,
    )

    vertex_start = len(combined_bmesh.verts)
    face_start = len(combined_bmesh.faces)
    combined_bmesh.from_mesh(evaluated_mesh)
    combined_bmesh.verts.ensure_lookup_table()
    combined_bmesh.faces.ensure_lookup_table()

    new_vertices = list(combined_bmesh.verts)[vertex_start:]
    bmesh.ops.transform(combined_bmesh, matrix=source.matrix_world, verts=new_vertices)

    source_materials = [slot.material for slot in source.material_slots]
    for face in list(combined_bmesh.faces)[face_start:]:
        local_index = face.material_index
        material = source_materials[local_index] if local_index < len(source_materials) else None
        if material is None:
            material = materials[0]
        face.material_index = material_index[material]

    bpy.data.meshes.remove(evaluated_mesh)

# The static export no longer has vertex groups, so discard copied deform
# layers before validation/export. Keeping them would leave stale rig indices.
deform_layer = combined_bmesh.verts.layers.deform.active
if deform_layer is not None:
    combined_bmesh.verts.layers.deform.remove(deform_layer)

combined_bmesh.normal_update()
combined_mesh = bpy.data.meshes.new("BananaTree_CombinedMesh")
combined_bmesh.to_mesh(combined_mesh)
combined_bmesh.free()
combined_mesh.validate(clean_customdata=False, verbose=False)
combined_mesh.update(calc_edges=True)

for material in materials:
    combined_mesh.materials.append(material)

combined_tree = bpy.data.objects.new("BananaTree_Combined", combined_mesh)
bpy.context.scene.collection.objects.link(combined_tree)

# Put the object origin at the ground-level centre. This lets every Three.js
# instance sit directly on its sampled terrain point without a magic Y offset.
minimum = Vector((
    min(vertex.co.x for vertex in combined_mesh.vertices),
    min(vertex.co.y for vertex in combined_mesh.vertices),
    min(vertex.co.z for vertex in combined_mesh.vertices),
))
maximum = Vector((
    max(vertex.co.x for vertex in combined_mesh.vertices),
    max(vertex.co.y for vertex in combined_mesh.vertices),
    max(vertex.co.z for vertex in combined_mesh.vertices),
))
base = Vector(((minimum.x + maximum.x) * 0.5, (minimum.y + maximum.y) * 0.5, minimum.z))
for vertex in combined_mesh.vertices:
    vertex.co -= base
combined_tree.location = base

for source in source_objects:
    bpy.data.objects.remove(source, do_unlink=True)

combined_tree["optimized_static_tree"] = True
combined_tree["source_mesh_count"] = len(source_objects)
combined_tree["animation_removed"] = True

# Only broad leaves need two-sided rendering. Trunk and fruit use back-face
# culling to reduce fragment work on mobile GPUs.
for material in materials:
    material.use_backface_culling = material.name != "Banana-Leaf"

bpy.ops.object.select_all(action="DESELECT")
combined_tree.select_set(True)
bpy.context.view_layer.objects.active = combined_tree

result = bpy.ops.export_scene.gltf(
    filepath=str(output_path),
    export_format="GLB",
    use_selection=True,
    export_yup=True,
    export_apply=True,
    export_animations=False,
    export_skins=False,
    export_morph=False,
    export_cameras=False,
    export_lights=False,
    export_extras=True,
    export_texcoords=False,
    export_normals=True,
    export_tangents=False,
    export_materials="EXPORT",
    export_image_format="AUTO",
    export_attributes=False,
    export_draco_mesh_compression_enable=False,
)

if "FINISHED" not in result:
    raise RuntimeError(f"GLB export failed: {result}")

triangle_count = sum(max(0, len(polygon.vertices) - 2) for polygon in combined_mesh.polygons)
face_materials = Counter(
    materials[polygon.material_index].name for polygon in combined_mesh.polygons
)
print(
    "BANANA_EXPORT",
    {
        "path": str(output_path),
        "source_objects": len(source_objects),
        "exported_objects": 1,
        "vertices": len(combined_mesh.vertices),
        "triangles": triangle_count,
        "face_materials": dict(face_materials),
        "dimensions": tuple(round(value, 4) for value in combined_tree.dimensions),
    },
)
