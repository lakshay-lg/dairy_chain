"""Create a standalone single-process-train GPP blend from the original library asset."""

import json
import os

import bmesh
import bpy


SOURCE = "/home/lakshay/Code/threejs main scene v3/assets/blender/gpp_interior.blend"
DESTINATION = "/home/lakshay/Code/threejs main scene v3/assets/blender/gpp_interior_single_train.blend"
SCENE_NAME = "GPP_Interior_Scene"

STAGES = (
    "SEPARATOR",
    "PHE",
    "CHURNER",
    "WASHER",
    "MELTER",
    "SETTLING",
    "FILTRATION",
    "PACKER",
)
TRAIN_B_HELPERS = {
    *(f"COLLIDER_GPP_{stage}_B" for stage in STAGES),
    *(f"INTERACT_GPP_{stage}_B" for stage in STAGES),
}
TRAIN_B_VALVE_IDS = (2, 4, 6, 8, 10)
TRAIN_B_VALVES = {
    *(f"GPP_VALVE_{part}_{index:02d}" for index in TRAIN_B_VALVE_IDS for part in ("BODY", "HANDLE")),
    *(f"PIVOT_GPP_VALVE_{index:02d}" for index in TRAIN_B_VALVE_IDS),
}


def load_source_scene():
    with bpy.data.libraries.load(SOURCE, link=False) as (data_from, data_to):
        if SCENE_NAME not in data_from.scenes:
            raise RuntimeError(f"{SCENE_NAME} is missing from the source blend")
        data_to.scenes = [SCENE_NAME]

    scene = data_to.scenes[0]
    if scene is None or len(scene.objects) != 212:
        raise RuntimeError(f"Unexpected source scene object count: {len(scene.objects) if scene else 'none'}")

    if bpy.context.window:
        bpy.context.window.scene = scene
    for other in list(bpy.data.scenes):
        if other != scene:
            bpy.data.scenes.remove(other)
    bpy.data.orphans_purge(do_recursive=True)
    return scene


def connected_components(mesh):
    neighbors = [set() for _ in mesh.vertices]
    for edge in mesh.edges:
        a, b = edge.vertices
        neighbors[a].add(b)
        neighbors[b].add(a)

    remaining = set(range(len(mesh.vertices)))
    while remaining:
        seed = remaining.pop()
        component = {seed}
        stack = [seed]
        while stack:
            current = stack.pop()
            for neighbor in neighbors[current]:
                if neighbor in remaining:
                    remaining.remove(neighbor)
                    component.add(neighbor)
                    stack.append(neighbor)
        yield component


def remove_train_b_pipe_drops():
    """Remove only the eight disconnected product-pipe drops feeding Train B."""
    obj = bpy.data.objects["GPP_STATIC_BATCH_DETAIL_PIPEPRODUCT"]
    mesh = obj.data
    remove_indices = set()
    removed_components = 0

    for component in connected_components(mesh):
        points = [obj.matrix_world @ mesh.vertices[index].co for index in component]
        min_y = min(point.y for point in points)
        max_y = max(point.y for point in points)
        # Train B drops are small disconnected cylinders centered at Y=22 m.
        if min_y > 21.5 and max_y < 22.5:
            remove_indices.update(component)
            removed_components += 1

    if removed_components != 8 or len(remove_indices) != 256:
        raise RuntimeError(
            f"Expected 8 Train B pipe drops / 256 vertices, got "
            f"{removed_components} / {len(remove_indices)}"
        )

    bmesh_data = bmesh.new()
    bmesh_data.from_mesh(mesh)
    bmesh_data.verts.ensure_lookup_table()
    bmesh.ops.delete(
        bmesh_data,
        geom=[bmesh_data.verts[index] for index in sorted(remove_indices)],
        context="VERTS",
    )
    bmesh_data.to_mesh(mesh)
    bmesh_data.free()
    mesh.update()
    return removed_components, len(remove_indices)


def remove_object(name, removed):
    obj = bpy.data.objects.get(name)
    if obj is None:
        raise RuntimeError(f"Expected removable object is missing: {name}")
    removed.append(name)
    bpy.data.objects.remove(obj, do_unlink=True)


def main():
    if os.path.abspath(SOURCE) == os.path.abspath(DESTINATION):
        raise RuntimeError("Source and destination paths must differ")

    scene = load_source_scene()
    removed = []

    train_b = bpy.data.collections.get("GPP_PROCESS_TRAIN_B")
    if train_b is None or len(train_b.objects) != 16:
        raise RuntimeError("Train B collection is missing or has an unexpected object count")
    for obj in list(train_b.objects):
        remove_object(obj.name, removed)
    bpy.data.collections.remove(train_b)

    for name in sorted(TRAIN_B_HELPERS | TRAIN_B_VALVES):
        remove_object(name, removed)

    pipe_components, pipe_vertices = remove_train_b_pipe_drops()

    scene["GPP_DESIGN_SOURCE"] = "industrialized user sketch; single production train variant"
    scene["GPP_PIPELINE"] = "single optimized visual; no LOD; standalone blend only"
    scene["GPP_VARIANT"] = "single_train"
    scene["GPP_REMOVED_TRAIN"] = "B"
    scene["GPP_REMOVED_OBJECT_COUNT"] = len(removed)
    scene["GPP_RECOVERED_PROCESS_STRIP_METERS"] = "approximately 139 x 11"

    bpy.data.orphans_purge(do_recursive=True)

    if bpy.data.collections.get("GPP_PROCESS_TRAIN_B"):
        raise RuntimeError("Train B collection still exists after removal")
    if any(bpy.data.objects.get(name) for name in TRAIN_B_HELPERS | TRAIN_B_VALVES):
        raise RuntimeError("One or more Train B helpers still exist")
    if bpy.data.objects.get("COLLIDER_GPP_RAW_SILO_B") is None:
        raise RuntimeError("Shared Raw Silo B collider was removed unexpectedly")
    if bpy.data.objects.get("INTERACT_GPP_RAW_SILO_B") is None:
        raise RuntimeError("Shared Raw Silo B interaction was removed unexpectedly")
    if len(scene.objects) != 165:
        raise RuntimeError(f"Expected 165 objects in single-train scene, got {len(scene.objects)}")
    if any(obj.type in {"CAMERA", "LIGHT"} for obj in scene.objects):
        raise RuntimeError("The standalone asset must not contain render cameras or lights")

    scene.name = "GPP_Interior_Single_Train"
    bpy.ops.wm.save_as_mainfile(filepath=DESTINATION, check_existing=False)

    print("GPP_SINGLE_TRAIN_RESULT=" + json.dumps({
        "source": SOURCE,
        "destination": DESTINATION,
        "scene": scene.name,
        "scene_objects": len(scene.objects),
        "removed_objects": len(removed),
        "removed_visuals": 16,
        "removed_colliders": 8,
        "removed_interactions": 8,
        "removed_valve_objects": 10,
        "removed_valve_pivots": 5,
        "removed_pipe_components": pipe_components,
        "removed_pipe_vertices": pipe_vertices,
        "raw_silo_b_retained": True,
        "has_camera_or_light": any(obj.type in {"CAMERA", "LIGHT"} for obj in scene.objects),
        "file_bytes": os.path.getsize(DESTINATION),
    }, sort_keys=True))


if __name__ == "__main__":
    main()
