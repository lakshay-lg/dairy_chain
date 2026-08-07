"""Open the runtime main-world GLB in a clean Blender startup scene."""

from pathlib import Path

import bpy
from mathutils import Vector


PROJECT_ROOT = Path(__file__).resolve().parents[2]
MAIN_WORLD = PROJECT_ROOT / "public/assets/models/environments/original-main-map.glb"

if not MAIN_WORLD.is_file():
    raise FileNotFoundError(MAIN_WORLD)

bpy.ops.object.select_all(action="SELECT")
bpy.ops.object.delete(use_global=False)
bpy.ops.import_scene.gltf(filepath=str(MAIN_WORLD))

bpy.context.scene.name = "Original Main Map - Optimized Runtime"
bpy.context.scene["runtime_asset"] = str(MAIN_WORLD.relative_to(PROJECT_ROOT))

for obj in bpy.context.scene.objects:
    obj.select_set(False)
bpy.context.view_layer.objects.active = None

screen = bpy.context.screen
if screen is not None:
    meshes = [obj for obj in bpy.context.scene.objects if obj.type == "MESH" and obj.visible_get()]
    points = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
    low = Vector(tuple(min(point[axis] for point in points) for axis in range(3)))
    high = Vector(tuple(max(point[axis] for point in points) for axis in range(3)))
    center = (low + high) * 0.5
    overview_distance = max(high.x - low.x, high.y - low.y) * 0.83

    for area in screen.areas:
        if area.type != "VIEW_3D":
            continue
        space = area.spaces.active
        space.clip_end = 2_000
        space.overlay.show_overlays = False
        space.shading.type = "MATERIAL"
        region = next((item for item in area.regions if item.type == "WINDOW"), None)
        if region is not None:
            with bpy.context.temp_override(area=area, region=region, space_data=space):
                bpy.ops.view3d.view_axis(type="TOP", align_active=False)
                for _ in range(3):
                    bpy.ops.view3d.view_orbit(type="ORBITDOWN")
                for _ in range(2):
                    bpy.ops.view3d.view_orbit(type="ORBITRIGHT")
                bpy.ops.view3d.view_persportho()
            space.region_3d.view_location = center
            space.region_3d.view_distance = overview_distance

print(f"Opened optimized main world: {MAIN_WORLD}")
