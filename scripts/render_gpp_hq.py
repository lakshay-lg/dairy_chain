"""Render one high-quality GPP interior still without modifying the source blend.

Usage:
  blender -b assets/blender/gpp_interior.blend -P scripts/render_gpp_hq.py -- <shot-key>
"""

import json
import math
import os
import sys

import bpy
from mathutils import Vector


OUTPUT_DIR = "/home/lakshay/Code/threejs main scene v3/exports/gpp_renders_hq"
SOURCE_BLEND = "/home/lakshay/Code/threejs main scene v3/assets/blender/gpp_interior.blend"

SHOTS = {
    "single": (
        "single_train_space_preview.png",
        (190, -190, 150),
        (0, 0, 3.2),
        44,
    ),
    "03": (
        "03_churning_washing_and_melting_hq.png",
        (40, 6, 6),
        (-5, 31, 4.7),
        28,
    ),
    "04": (
        "04_settling_filtration_and_packaging_hq.png",
        (-10, 7, 5.8),
        (-62, 31, 4.0),
        27,
    ),
    "04b": (
        "04b_packaging_lines_hq.png",
        (-101, 8, 5.6),
        (-63, 31, 3.6),
        25,
    ),
    "05": (
        "05_cold_storage_hq.png",
        (-86.5, -54, 4.2),
        (-86.5, -31, 3.2),
        23,
    ),
    "06": (
        "06_laboratory_hq.png",
        (77, -52, 3.4),
        (62, -33, 2.2),
        27,
    ),
    "07": (
        "07_reception_hq.png",
        (103, -52, 3.2),
        (91, -37, 1.7),
        28,
    ),
    "08": (
        "08_utilities_cip_hq.png",
        (42, -41, 4.8),
        (20, -27, 3.2),
        26,
    ),
}


def arguments():
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    if len(args) != 1 or args[0] not in SHOTS:
        raise SystemExit(f"Expected one shot key: {', '.join(SHOTS)}")
    return args[0]


def source_scene():
    """Load the authored scene when the source blend was written as a data library."""
    current = bpy.context.scene
    if current and len(current.objects) > 100:
        return current
    scene = bpy.data.scenes.get("GPP_Interior_Scene")
    if scene and len(scene.objects) > 100:
        return scene

    with bpy.data.libraries.load(SOURCE_BLEND, link=False) as (data_from, data_to):
        if "GPP_Interior_Scene" not in data_from.scenes:
            raise RuntimeError("GPP_Interior_Scene is absent from the source blend library")
        data_to.scenes = ["GPP_Interior_Scene"]

    scene = data_to.scenes[0]
    if scene is None or len(scene.objects) < 100:
        raise RuntimeError("The GPP scene did not load with its object dependencies")
    if bpy.context.window:
        bpy.context.window.scene = scene
    return scene


def aim(obj, point):
    obj.rotation_euler = (Vector(point) - obj.location).to_track_quat("-Z", "Y").to_euler()


def build_rig(scene):
    rig = bpy.data.collections.new("GPP_RENDER_HQ_TEMP")
    scene.collection.children.link(rig)

    def link_obj(obj):
        rig.objects.link(obj)
        return obj

    def area(name, loc, energy, size, color=(1.0, 0.92, 0.80), target=None):
        data = bpy.data.lights.new(name + "_DATA", "AREA")
        data.energy = energy
        data.shape = "DISK"
        data.size = size
        data.color = color
        data.use_shadow = True
        obj = link_obj(bpy.data.objects.new(name, data))
        obj.location = loc
        if target is not None:
            aim(obj, target)
        return obj

    ceiling = [
        (-92, 38, 15.2, 1500, 24), (-58, 38, 15.2, 1650, 26),
        (-22, 38, 15.2, 1750, 28), (16, 38, 15.2, 1750, 28),
        (54, 38, 15.2, 1650, 26), (90, 38, 15.2, 1500, 24),
        (-92, -34, 15.0, 1450, 24), (-58, -34, 15.0, 1500, 24),
        (-20, -32, 15.0, 1550, 26), (20, -32, 15.0, 1550, 26),
        (58, -34, 15.0, 1500, 24), (92, -34, 15.0, 1450, 24),
    ]
    for index, (x, y, z, energy, size) in enumerate(ceiling):
        area(f"HQ_Ceiling_{index:02d}", (x, y, z), energy, size, (0.93, 0.97, 1.0))

    area("HQ_Key_West", (-118, -5, 10), 2900, 46, (0.72, 0.86, 1.0), (-25, 12, 4))
    area("HQ_Key_East", (118, -8, 10), 2600, 44, (1.0, 0.80, 0.60), (30, 12, 4))
    area("HQ_Front_Fill", (0, -72, 11), 3200, 58, (0.78, 0.90, 1.0), (0, 5, 4))
    area("HQ_Process_Rim", (0, 70, 13), 2600, 52, (1.0, 0.78, 0.52), (0, 20, 5))

    for name, loc, target, energy, size, color in [
        ("HQ_Cold", (-86, -23, 10), (-86, -38, 3), 2100, 25, (0.55, 0.82, 1.0)),
        ("HQ_Cold_Aisle_Key", (-86.5, -48, 7.5), (-86.5, -35, 3.2), 1850, 13, (0.70, 0.88, 1.0)),
        ("HQ_Cold_Aisle_Rim", (-86.5, -29, 7.0), (-86.5, -43, 3.0), 1350, 12, (0.48, 0.74, 1.0)),
        ("HQ_Lab", (58, -22, 9), (62, -38, 2), 1850, 20, (0.78, 0.93, 1.0)),
        ("HQ_Lab_Key", (72, -48, 6.5), (62, -34, 2.2), 1350, 14, (0.82, 0.96, 1.0)),
        ("HQ_Reception", (98, -25, 8), (91, -39, 2), 1550, 18, (1.0, 0.76, 0.50)),
        ("HQ_Reception_Key", (99, -48, 6.0), (91, -37, 1.8), 1250, 13, (1.0, 0.78, 0.55)),
        ("HQ_Utility", (18, -17, 10), (18, -33, 3), 1800, 22, (0.65, 0.86, 1.0)),
        ("HQ_Utility_Key", (37, -38, 7.0), (20, -28, 3.0), 1450, 15, (0.72, 0.90, 1.0)),
        ("HQ_Packaging", (-67, 18, 9), (-67, 34, 3), 2200, 24, (1.0, 0.83, 0.62)),
    ]:
        area(name, loc, energy, size, color, target)

    sun_data = bpy.data.lights.new("HQ_Sun_DATA", "SUN")
    sun_data.energy = 1.35
    sun_data.angle = math.radians(18)
    sun_data.color = (0.77, 0.88, 1.0)
    sun = link_obj(bpy.data.objects.new("HQ_Sun", sun_data))
    sun.rotation_euler = (math.radians(48), math.radians(-18), math.radians(-35))

    camera_data = bpy.data.cameras.new("HQ_Camera_DATA")
    camera_data.sensor_width = 36
    camera_data.clip_start = 0.2
    camera_data.clip_end = 800
    camera = link_obj(bpy.data.objects.new("HQ_Camera", camera_data))
    scene.camera = camera
    return camera


def configure(scene):
    scene.render.engine = "BLENDER_EEVEE"
    scene.eevee.taa_render_samples = 160
    scene.eevee.use_shadows = True
    scene.eevee.shadow_pool_size = "512"
    scene.eevee.shadow_ray_count = 3
    scene.eevee.shadow_step_count = 10
    scene.eevee.shadow_resolution_scale = 1.0
    scene.eevee.use_raytracing = False
    scene.eevee.ray_tracing_method = "SCREEN"
    scene.eevee.fast_gi_ray_count = 8

    scene.render.resolution_x = 2560
    scene.render.resolution_y = 1440
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "16"
    scene.render.image_settings.compression = 20
    scene.render.film_transparent = False
    scene.render.use_file_extension = True

    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = 0.35
    scene.view_settings.gamma = 1.0
    scene.use_nodes = False

    world = scene.world or bpy.data.worlds.new("GPP_HQ_RenderWorld")
    scene.world = world
    world.use_nodes = True
    background = world.node_tree.nodes.get("Background")
    if background:
        background.inputs["Color"].default_value = (0.055, 0.075, 0.095, 1.0)
        background.inputs["Strength"].default_value = 0.24

    roof = bpy.data.collections.get("GPP_ROOF_REMOVABLE")
    if roof:
        roof.hide_render = True


def main():
    key = arguments()
    filename, location, target, lens = SHOTS[key]
    scene = source_scene()
    configure(scene)
    camera = build_rig(scene)
    camera.location = location
    camera.data.lens = lens
    aim(camera, target)
    if key == "single":
        scene.render.resolution_x = 1600
        scene.render.resolution_y = 900
        scene.eevee.taa_render_samples = 64
        scene.eevee.shadow_ray_count = 2
        scene.eevee.shadow_step_count = 8
    if key == "05":
        scene.view_settings.exposure = 0.8

    os.makedirs(OUTPUT_DIR, exist_ok=True)
    scene.render.filepath = os.path.join(OUTPUT_DIR, filename)
    bpy.ops.render.render(write_still=True)
    print(json.dumps({
        "shot": key,
        "file": scene.render.filepath,
        "bytes": os.path.getsize(scene.render.filepath),
    }))


if __name__ == "__main__":
    main()
