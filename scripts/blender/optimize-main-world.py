"""Conservatively reduce main-world render calls before glTF export.

The script deliberately uses two different strategies:

* Repeated, linked meshes are kept as instances and grouped into small spatial
  cells. Blender's ``export_gpu_instances`` option can then emit
  ``EXT_mesh_gpu_instancing`` without duplicating their geometry.
* Truly unique, simple meshes may be joined, but only when they share one
  material, hierarchy, collection membership, attribute layout, and spatial
  cell.

Gameplay anchors, terrain/roads, water effects, transparent materials, hidden
objects, animated data, and objects with custom behavior are never touched.

Run from Blender's scripting console with:

    exec(compile(open(PATH).read(), PATH, "exec"), {"__name__": "__main__"})

For a non-mutating report, add ``"ANALYZE_ONLY": True`` to that scope.
"""

from __future__ import annotations

import json
import math
import re
from collections import defaultdict

import bpy
from mathutils import Matrix, Vector


ANALYZE_ONLY = bool(globals().get("ANALYZE_ONLY", False))

INSTANCE_COLLECTION_NAME = "MAIN_WORLD_GPU_INSTANCE_CELLS"
CELL_SIZE = 40.0
MAX_SOURCE_EXTENT = 30.0
MAX_SOURCE_TRIANGLES = 5_000

MAX_JOIN_OBJECTS = 96
MAX_JOIN_TRIANGLES = 24_000
MAX_JOIN_EXTENT = 55.0

CORE_NAMES = {
    "Ground",
    "COLD_STATIC_SITE_01_COLD_MAT_ConcreteYard",
    "MCC_STATIC_SITE_05_MCC_MAT_WashableYard",
    "MPP_STATIC_SITE_05_MPP_MAT_YardConcrete",
    "MountainRiver_Runtime",
    "RT_Fall_Main_A",
    "RT_Fall_Main_B",
    "RT_Fall_Sec_A",
    "RT_Foam_MainImpact",
    "RT_Foam_SecImpact",
}

PROTECTED_PREFIXES = (
    "RT_",
    "COLD_",
    "MCC_",
    "MPP_",
    "BUDDY_GUIDE_",
    "TRIGGER_",
    "COLLIDER_",
    "COL_",
    "PIVOT_",
    "FOCUS_",
    "INTERACT_",
    "DISPLAY_",
    "SCREEN_",
    "STATUS_",
)

PROTECTED_NAME_TOKENS = (
    "ground",
    "water",
    "foam",
    "mist",
    "flowguide",
    "interactionreference",
    "mountainriver",
    "boundary",
    "collider",
    "trigger",
    "marker",
    "anchor",
    "spawn",
    "billboard",
)

PROTECTED_MATERIAL_TOKENS = (
    "ground",
    "dirt",
    "grass",
    "alpha",
    "water",
    "foam",
    "plane.001",
    "material.002",
)


def triangle_count(obj: bpy.types.Object) -> int:
    return sum(max(0, len(poly.vertices) - 2) for poly in obj.data.polygons)


def world_bounds(obj: bpy.types.Object) -> tuple[Vector, Vector]:
    corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    low = Vector(tuple(min(point[i] for point in corners) for i in range(3)))
    high = Vector(tuple(max(point[i] for point in corners) for i in range(3)))
    return low, high


def bounds_center(bounds: tuple[Vector, Vector]) -> Vector:
    return (bounds[0] + bounds[1]) * 0.5


def bounds_extent(bounds: tuple[Vector, Vector]) -> Vector:
    return bounds[1] - bounds[0]


def merge_bounds(
    left: tuple[Vector, Vector] | None,
    right: tuple[Vector, Vector],
) -> tuple[Vector, Vector]:
    if left is None:
        return right[0].copy(), right[1].copy()
    return (
        Vector(tuple(min(left[0][i], right[0][i]) for i in range(3))),
        Vector(tuple(max(left[1][i], right[1][i]) for i in range(3))),
    )


def spatial_cell(obj: bpy.types.Object) -> tuple[int, int, int]:
    center = bounds_center(world_bounds(obj))
    return tuple(math.floor(center[i] / CELL_SIZE) for i in range(3))


def is_name_protected(name: str) -> bool:
    if name in CORE_NAMES:
        return True
    lowered = name.casefold()
    if re.fullmatch(r"plane(?:\.\d+)?", lowered):
        return True
    if any(name.startswith(prefix) for prefix in PROTECTED_PREFIXES):
        return True
    return any(token in lowered for token in PROTECTED_NAME_TOKENS)


def is_material_protected(material: bpy.types.Material | None) -> bool:
    if material is None:
        return False
    lowered = material.name.casefold()
    if any(token in lowered for token in PROTECTED_MATERIAL_TOKENS):
        return True
    render_method = getattr(
        material,
        "surface_render_method",
        getattr(material, "blend_method", "OPAQUE"),
    )
    return render_method == "BLENDED"


def used_material(obj: bpy.types.Object) -> bpy.types.Material | None | bool:
    if not obj.data.polygons:
        return False
    used_indices = {poly.material_index for poly in obj.data.polygons}
    if len(used_indices) != 1:
        return False
    material_index = next(iter(used_indices))
    if material_index >= len(obj.material_slots):
        return None
    slot = obj.material_slots[material_index]
    if slot.link != "DATA":
        return False
    return slot.material


def has_custom_properties(value: bpy.types.ID) -> bool:
    return any(key != "_RNA_UI" for key in value.keys())


def has_behavior(obj: bpy.types.Object) -> bool:
    return bool(
        obj.animation_data
        or obj.data.animation_data
        or obj.data.shape_keys
        or obj.modifiers
        or obj.constraints
        or obj.vertex_groups
        or obj.children
        or obj.instance_type != "NONE"
        or has_custom_properties(obj)
        or has_custom_properties(obj.data)
    )


def is_visible_static_mesh(obj: bpy.types.Object) -> bool:
    return bool(
        obj.type == "MESH"
        and not obj.hide_render
        and not obj.hide_viewport
        and not obj.hide_get()
        and not is_name_protected(obj.name)
        and not has_behavior(obj)
    )


def clean_world_trs(obj: bpy.types.Object) -> bool:
    matrix = obj.matrix_world
    location, rotation, scale = matrix.decompose()
    rebuilt = Matrix.LocRotScale(location, rotation, scale)
    reference = max(1.0, max(abs(value) for row in matrix for value in row))
    error = max(
        abs(matrix[row][column] - rebuilt[row][column])
        for row in range(4)
        for column in range(4)
    )
    return error <= 1e-5 * reference


_normal_axis_constraints: dict[int, frozenset[tuple[int, int]]] = {}


def normal_axis_constraints(mesh: bpy.types.Mesh) -> frozenset[tuple[int, int]]:
    pointer = mesh.as_pointer()
    if pointer in _normal_axis_constraints:
        return _normal_axis_constraints[pointer]

    constraints: set[tuple[int, int]] = set()
    for loop in mesh.loops:
        normal = loop.normal
        active_axes = [axis for axis in range(3) if abs(normal[axis]) > 1e-5]
        for left_index, left_axis in enumerate(active_axes):
            for right_axis in active_axes[left_index + 1 :]:
                constraints.add((left_axis, right_axis))
    frozen = frozenset(constraints)
    _normal_axis_constraints[pointer] = frozen
    return frozen


def instance_transform_is_safe(obj: bpy.types.Object) -> bool:
    if not clean_world_trs(obj):
        return False
    _, _, scale = obj.matrix_world.decompose()
    if any(component <= 1e-6 for component in scale):
        return False
    if obj.matrix_world.to_3x3().determinant() <= 0.0:
        return False

    absolute_scale = tuple(abs(component) for component in scale)
    for left_axis, right_axis in normal_axis_constraints(obj.data):
        largest = max(absolute_scale[left_axis], absolute_scale[right_axis])
        if abs(absolute_scale[left_axis] - absolute_scale[right_axis]) > 1e-4 * largest:
            return False
    return True


def instance_candidate(obj: bpy.types.Object) -> bool:
    if not is_visible_static_mesh(obj) or obj.data.users < 2:
        return False
    material = used_material(obj)
    if material is False or is_material_protected(material):
        return False
    bounds = world_bounds(obj)
    if max(bounds_extent(bounds)) > MAX_SOURCE_EXTENT:
        return False
    if triangle_count(obj) > MAX_SOURCE_TRIANGLES:
        return False
    return instance_transform_is_safe(obj)


def attribute_schema(mesh: bpy.types.Mesh) -> tuple:
    attributes = tuple(
        sorted((attribute.name, attribute.domain, attribute.data_type) for attribute in mesh.attributes)
    )
    uv_layers = tuple((layer.name, bool(layer.active_render)) for layer in mesh.uv_layers)
    color_attributes = tuple(
        (attribute.name, attribute.domain, attribute.data_type)
        for attribute in mesh.color_attributes
    )
    return attributes, uv_layers, color_attributes, bool(getattr(mesh, "has_custom_normals", False))


def collection_signature(obj: bpy.types.Object) -> tuple[str, ...]:
    return tuple(sorted(collection.name_full for collection in obj.users_collection))


def join_candidate(obj: bpy.types.Object) -> bool:
    if not is_visible_static_mesh(obj) or obj.data.users != 1:
        return False
    material = used_material(obj)
    if material is False or is_material_protected(material):
        return False
    bounds = world_bounds(obj)
    if max(bounds_extent(bounds)) > MAX_SOURCE_EXTENT:
        return False
    return triangle_count(obj) <= MAX_SOURCE_TRIANGLES


def instance_groups() -> list[list[bpy.types.Object]]:
    grouped: dict[tuple, list[bpy.types.Object]] = defaultdict(list)
    for obj in bpy.context.scene.objects:
        if not instance_candidate(obj):
            continue
        material = used_material(obj)
        key = (
            spatial_cell(obj),
            obj.data.as_pointer(),
            material.as_pointer() if material else 0,
        )
        grouped[key].append(obj)
    return [sorted(group, key=lambda obj: obj.name) for group in grouped.values() if len(group) >= 2]


def split_join_group(objects: list[bpy.types.Object]) -> list[list[bpy.types.Object]]:
    batches: list[list[bpy.types.Object]] = []
    current: list[bpy.types.Object] = []
    current_triangles = 0
    current_bounds: tuple[Vector, Vector] | None = None

    for obj in sorted(objects, key=lambda candidate: tuple(bounds_center(world_bounds(candidate)))):
        obj_triangles = triangle_count(obj)
        obj_bounds = world_bounds(obj)
        proposed_bounds = merge_bounds(current_bounds, obj_bounds)
        proposed_extent = max(bounds_extent(proposed_bounds))
        exceeds_limits = bool(
            current
            and (
                len(current) >= MAX_JOIN_OBJECTS
                or current_triangles + obj_triangles > MAX_JOIN_TRIANGLES
                or proposed_extent > MAX_JOIN_EXTENT
            )
        )
        if exceeds_limits:
            batches.append(current)
            current = []
            current_triangles = 0
            current_bounds = None
            proposed_bounds = obj_bounds

        current.append(obj)
        current_triangles += obj_triangles
        current_bounds = proposed_bounds

    if current:
        batches.append(current)
    return batches


def join_groups() -> list[list[bpy.types.Object]]:
    grouped: dict[tuple, list[bpy.types.Object]] = defaultdict(list)
    for obj in bpy.context.scene.objects:
        if not join_candidate(obj):
            continue
        material = used_material(obj)
        key = (
            spatial_cell(obj),
            material.as_pointer() if material else 0,
            obj.parent.as_pointer() if obj.parent else 0,
            collection_signature(obj),
            attribute_schema(obj.data),
            bool(obj.hide_render),
            bool(obj.hide_viewport),
        )
        grouped[key].append(obj)

    batches: list[list[bpy.types.Object]] = []
    for objects in grouped.values():
        batches.extend(batch for batch in split_join_group(objects) if len(batch) >= 2)
    return batches


def scene_stats() -> dict:
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH"]
    return {
        "objects": len(bpy.context.scene.objects),
        "mesh_objects": len(meshes),
        "mesh_data_blocks": len({obj.data.as_pointer() for obj in meshes}),
        "triangles_with_instances": sum(triangle_count(obj) for obj in meshes),
        "materials": len(bpy.data.materials),
        "images": len(bpy.data.images),
    }


def make_instance_cells(groups: list[list[bpy.types.Object]]) -> int:
    collection = bpy.data.collections.get(INSTANCE_COLLECTION_NAME)
    if collection is None:
        collection = bpy.data.collections.new(INSTANCE_COLLECTION_NAME)
        bpy.context.scene.collection.children.link(collection)

    cells: dict[tuple[int, int, int], bpy.types.Object] = {}
    moved = 0
    for group in groups:
        cell = spatial_cell(group[0])
        holder = cells.get(cell)
        if holder is None:
            name = f"GPU_CELL_{cell[0]}_{cell[1]}_{cell[2]}"
            holder = bpy.data.objects.new(name, None)
            collection.objects.link(holder)
            cells[cell] = holder

        for obj in group:
            world_matrix = obj.matrix_world.copy()
            obj.parent = holder
            obj.matrix_parent_inverse = Matrix.Identity(4)
            obj.matrix_world = world_matrix
            moved += 1
    return moved


def safe_slug(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9]+", "_", name).strip("_")
    return (cleaned or "NO_MATERIAL")[:28]


def join_static_batches(groups: list[list[bpy.types.Object]]) -> int:
    joined_objects = 0
    for batch_index, group in enumerate(groups):
        material = used_material(group[0])
        cell = spatial_cell(group[0])
        bpy.ops.object.select_all(action="DESELECT")
        for obj in group:
            obj.select_set(True)
        active = group[0]
        bpy.context.view_layer.objects.active = active
        bpy.ops.object.join()

        for polygon in active.data.polygons:
            polygon.material_index = 0
        active.data.materials.clear()
        if material is not None:
            active.data.materials.append(material)

        material_name = material.name if material else "NO_MATERIAL"
        active.name = (
            f"BATCH_{safe_slug(material_name)}_"
            f"{cell[0]}_{cell[1]}_{cell[2]}_{batch_index:03d}"
        )
        active.data.name = f"{active.name}_MESH"
        joined_objects += len(group) - 1
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = None
    return joined_objects


def validate_core_names() -> list[str]:
    return sorted(name for name in CORE_NAMES if bpy.context.scene.objects.get(name) is None)


def main() -> None:
    if bpy.context.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    if bpy.data.collections.get(INSTANCE_COLLECTION_NAME) is not None:
        raise RuntimeError("This scene already contains main-world instance cells; reload the backup first.")

    before = scene_stats()
    gpu_groups = instance_groups()
    physical_groups = join_groups()
    report = {
        "analyze_only": ANALYZE_ONLY,
        "before": before,
        "gpu_instance_groups": len(gpu_groups),
        "gpu_instance_objects": sum(len(group) for group in gpu_groups),
        "gpu_draw_call_reduction": sum(len(group) - 1 for group in gpu_groups),
        "physical_join_groups": len(physical_groups),
        "physical_join_objects": sum(len(group) for group in physical_groups),
        "physical_draw_call_reduction": sum(len(group) - 1 for group in physical_groups),
        "estimated_runtime_mesh_draws": (
            before["mesh_objects"]
            - sum(len(group) - 1 for group in gpu_groups)
            - sum(len(group) - 1 for group in physical_groups)
        ),
        "missing_core_names_before": validate_core_names(),
    }

    if not ANALYZE_ONLY:
        undo_was_enabled = bpy.context.preferences.edit.use_global_undo
        bpy.context.preferences.edit.use_global_undo = False
        try:
            report["gpu_objects_reparented"] = make_instance_cells(gpu_groups)
            report["objects_removed_by_join"] = join_static_batches(physical_groups)
        finally:
            bpy.context.preferences.edit.use_global_undo = undo_was_enabled
        report["after"] = scene_stats()
        report["missing_core_names_after"] = validate_core_names()

    print("MAIN_WORLD_OPTIMIZATION_REPORT=" + json.dumps(report, sort_keys=True))


if __name__ == "__main__":
    main()
