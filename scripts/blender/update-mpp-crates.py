"""Replace the shipped MPP packaging cuboids with an authored cold-room crate.

Run with Blender 5.x from the repository root:

    blender --background --python scripts/blender/update-mpp-crates.py

The complete shipped GLB is round-tripped so embedded detail objects that are
no longer present in the original authoring blend are preserved. The detailed
crate mesh comes from the non-destructive revised blend copy.
"""

from pathlib import Path
import os

import bpy


ROOT = Path(__file__).resolve().parents[2]
SOURCE_GLB = ROOT / "public/assets/models/facilities/mpp_interior.glb"
REVISED_BLEND = ROOT / "assets/blender/mpp_interior_navigation_fix.blend"
OUTPUT_GLB = Path(os.environ.get(
    "MPP_CRATE_OUTPUT_GLB",
    ROOT / "public/assets/models/facilities/mpp_interior.glb",
))
CRATE_NAMES = (
    "MPP_CRATE_INSTANCE_SOURCE",
    "MPP_CRATE_SAMPLE_01",
    "MPP_CRATE_SAMPLE_02",
    "MPP_CRATE_SAMPLE_03",
)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(SOURCE_GLB), import_pack_images=True)
    targets = {name: bpy.data.objects.get(name) for name in CRATE_NAMES}
    missing = [name for name, target in targets.items() if target is None]
    if missing:
        raise RuntimeError(f"Shipped MPP GLB is missing crate nodes: {missing}")

    with bpy.data.libraries.load(str(REVISED_BLEND), link=False) as (_, destination):
        destination.objects = ["MPP_CRATE_INSTANCE_SOURCE"]
    detailed_source = destination.objects[0]
    if detailed_source is None or len(detailed_source.data.vertices) < 100:
        raise RuntimeError("Revised blend does not contain the detailed cold-room crate")
    # Appending into the imported GLB suffixes already-present materials with
    # `.001`. Remap the crate back to the imported rack materials so the carried
    # and stored crates are literally material-identical, not merely similar.
    for index, material in enumerate(detailed_source.data.materials):
        imported_material = bpy.data.materials.get(material.name.removesuffix(".001"))
        if imported_material is not None:
            detailed_source.data.materials[index] = imported_material

    for name, target in targets.items():
        target.data = detailed_source.data.copy()
        target.data.name = f"{name}_DETAILED_MESH"
        target.scale = (1, 1, 1)
        target.rotation_euler = (0, 0, 0)
        target.location.z = 2.016
    bpy.data.objects.remove(detailed_source, do_unlink=True)
    bpy.context.view_layer.update()

    bpy.ops.export_scene.gltf(
        filepath=str(OUTPUT_GLB),
        export_format="GLB",
        export_animations=False,
        export_apply=False,
        export_cameras=False,
        export_extras=True,
        export_lights=False,
        export_materials="EXPORT",
        export_yup=True,
        use_selection=False,
    )
    print(
        "MPP crate update exported:",
        OUTPUT_GLB,
        {name: len(target.data.vertices) for name, target in targets.items()},
    )


if __name__ == "__main__":
    main()
