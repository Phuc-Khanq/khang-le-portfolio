"""Previews of the left-eye and glasses-logo designs without a full build each: writes the eye pictures and
one small GLB per logo into ../tools/_options/.   py -3.13 options.py        (needs in/khang/bust-options.glb: refine.py --model models/khang-options.json)"""
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import marks  # noqa: E402
import refine_steps as steps  # noqa: E402

OUT = os.path.join(HERE, '..', 'tools', '_options')
os.makedirs(OUT, exist_ok=True)
SCENE = np.array([0, .208, -.16])                # model units -> scene


def frame_front():
    """The frame alone out of the refined bust, as something to lay a mark on."""
    from mathutils.bvhtree import BVHTree
    from refine import bl2gl
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'in', 'khang', 'bust-options.glb'))
    ob = bpy.data.objects['frame']
    v = np.empty(len(ob.data.vertices) * 3)
    ob.data.vertices.foreach_get('co', v)
    V = bl2gl(v.reshape(-1, 3)) + SCENE
    return steps.front_of(BVHTree.FromPolygons([tuple(p) for p in V.tolist()], [tuple(p.vertices) for p in ob.data.polygons]))


front = frame_front()
for style in marks.EYES:
    marks.eye_design(style, os.path.join(HERE, 'models', 'eye.png'), f'{OUT}/eye-{style}.png', f'{OUT}/eye-{style}-glow.png', .038 / .118)
for style, size in (('518', .037), ('x', .037), ('star518', .034), ('lx', .043)):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    silver = steps.plain('silver', (.86, .87, .89), .16, 1.0)
    for side in (-1, 1):
        steps.logo_part(f'logo-{"L" if side < 0 else "R"}', style, size, (side * .293, .3315 + SCENE[1]), front, silver)
    bpy.ops.export_scene.gltf(filepath=f'{OUT}/logo-{style}.glb', export_format='GLB')
print('options written')
