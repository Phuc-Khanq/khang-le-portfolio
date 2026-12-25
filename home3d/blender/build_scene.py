"""Build public/models/me.glb for the home page: the character, one eye that follows the pointer,
the résumé stickers, the focus points and the scroll camera, laid out the way the home scene expects.

  python3 blender/build_scene.py --model blender/models/standin.json
  python3 blender/build_scene.py --model blender/models/khang.json --blend blender/me.blend

What the scene code looks for in the file (by name):
  Camera            the scroll camera, with one animation clip named CameraAction (24 fps)
  focus-0           where the camera looks on the first screen
  focus-1 .. N      one per résumé stop, in content.json order (stickers without "stop": false)
  focus-works       where it looks once the works section slides in
  eye1              the eye that follows the pointer (anything with "eye" in its name turns)
  man               the character; the eye, the stickers and the focus points hang under it
  sticker-<id>      one decal per sticker; the site redraws its picture from content.json

Frame plan: frame 0 is the first screen, frame 50*k is stop k, the last 100 frames are the works
section (50 to pull back while the gallery slides in, 50 to pan across).
"""
import argparse
import json
import math
import os
import sys
from collections import deque

import bpy
import bmesh
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
CONTENT = os.path.join(ROOT, '..', 'new-site', 'content.json')
FPS = 24
PER_STOP = 50
WORKS = 100
YFOV = math.radians(23.0)
EYE_LINE = (0.0, 0.486, 0.2)      # where the eye line sits in the scene, glTF units (y up, +z toward you)
UP = Vector((0, 0, 1))
FRONT = Vector((0, -1, 0))         # the character faces -y in Blender


def gl2bl(v):
    return Vector((v[0], -v[2], v[1]))


class Model:
    def __init__(self, cfg_path):
        with open(cfg_path, encoding='utf-8') as f:
            self.cfg = json.load(f)
        self.dir = os.path.dirname(os.path.abspath(cfg_path))
        self.s = float(self.cfg.get('scale', 1.0))
        eye = gl2bl(self.cfg['eyeLine'])
        self.M = Matrix.Translation(gl2bl(EYE_LINE)) @ Matrix.Scale(self.s, 4) @ Matrix.Translation(-eye)

    def pt(self, p):
        """A point in the model's own glTF units -> scene, Blender units."""
        return self.M @ gl2bl(p)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.fps = FPS
    sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
    sc.frame_start = 0


def import_model(model):
    path = os.path.join(model.dir, model.cfg['glb'])
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in meshes:  # bake every transform into the vertices: one shared space, origins at 0
        mw = o.matrix_world.copy()
        o.parent = None
        o.data.transform(model.M @ mw)
        o.matrix_world = Matrix.Identity(4)
        o.data.update()
    for o in [o for o in bpy.context.scene.objects if o.type != 'MESH']:
        bpy.data.objects.remove(o, do_unlink=True)
    for old, new in model.cfg.get('rename', {}).items():
        if old in bpy.data.objects:
            bpy.data.objects[old].name = new
    return {o.name: o for o in bpy.context.scene.objects if o.type == 'MESH'}


def srgb(hexv):
    h = hexv.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


def paint(parts, model, content):
    """Give named parts real materials (the stand-in's file carries only white ones)."""
    colors = dict(model.cfg.get('colors', {}))
    colors.update((content.get('mascot') or {}).get('colors', {}))
    for name, spec in model.cfg.get('materials', {}).items():
        obj = parts.get(name)
        if obj is None:
            continue
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        b = mat.node_tree.nodes.get('Principled BSDF')
        col = spec.get('color', '#ffffff')
        b.inputs['Base Color'].default_value = srgb(colors.get(col, col))
        b.inputs['Roughness'].default_value = spec.get('roughness', 0.6)
        b.inputs['Metallic'].default_value = spec.get('metallic', 0.0)
        if 'coat' in spec:
            b.inputs['Coat Weight'].default_value = spec['coat']
            b.inputs['Coat Roughness'].default_value = spec.get('coatRoughness', 0.06)
        if 'sheen' in spec:
            b.inputs['Sheen Weight'].default_value = spec['sheen']
            b.inputs['Sheen Roughness'].default_value = spec.get('sheenRoughness', 0.5)
        obj.data.materials.clear()
        obj.data.materials.append(mat)


def join(objs, name):
    objs = [o for o in objs if o]
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = name
    out.data.name = name
    return out


def set_origin(obj, pivot):
    obj.data.transform(Matrix.Translation(-pivot))
    obj.location = pivot


def make_eye(model, parts):
    e = model.cfg['eye']
    pivot_obj = parts[e['pivot']]
    pts = [v.co for v in pivot_obj.data.vertices]
    pivot = sum(pts, Vector()) / len(pts)
    eye = join([parts.pop(n) for n in e['join'] if n in parts], 'eye1')
    set_origin(eye, pivot)
    return eye


def bvh_of(obj):
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    # a generated mesh is split along its UV seams; weld it so a decal can grow across them
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.faces.ensure_lookup_table()
    return BVHTree.FromBMesh(bm), bm


def sticker_decal(model, st, spot, target, art, aspect):
    tree, src = bvh_of(target)
    p, c = model.pt(spot['p']), model.pt(spot['c'])
    d = (p - c).normalized()
    hit = tree.ray_cast(p + d * 1.2 * model.s, -d)
    if hit[0] is None:
        print('  sticker spot missed:', st['id'], st['spot'])
        return None
    loc, _, face_i, dist = hit
    on = spot.get('on', 'face')
    grow = model.cfg['grow']['shirt' if on == 'shirt' else 'face']
    width = model.cfg['stickerBase'] * model.s * grow * float(st.get('size', 1) or 1) * math.sqrt(max(aspect, 0.5))
    height = width / aspect
    sq = max(width, height)

    # a smoother normal than one face: average what a small grid of parallel rays hits
    t1 = d.orthogonal().normalized()
    t2 = d.cross(t1).normalized()
    n = Vector()
    for i in range(-2, 3):
        for j in range(-2, 3):
            o = p + d * 1.2 * model.s + (t1 * i + t2 * j) * sq * 0.18
            h = tree.ray_cast(o, -d)
            if h[0] is not None and abs(h[3] - dist) < sq:
                n += h[1]
    n = n.normalized() if n.length > 0 else d

    # decal frame like three's lookAt: z out of the surface, y as close to up as it allows, then the tilt
    x = UP.cross(n).normalized()
    if x.length < 1e-6:
        x = Vector((1, 0, 0))
    y = n.cross(x).normalized()
    a = math.radians(-float(st.get('angle', 0) or 0))
    xr = x * math.cos(a) + y * math.sin(a)
    yr = -x * math.sin(a) + y * math.cos(a)

    def local(v):
        r = v - loc
        return r.dot(xr), r.dot(yr), r.dot(n)

    # keep the faces around the hit that face the decal and sit inside its box, then clip to the square
    half = sq / 2
    def ok(f):
        if f.normal.dot(n) < 0.12:
            return False
        lx, ly, lz = local(f.calc_center_median())
        return abs(lx) < half * 1.6 and abs(ly) < half * 1.6 and abs(lz) < sq * 0.5
    src.faces.ensure_lookup_table()
    start = src.faces[face_i]
    keep, todo = {start}, deque([start])
    while todo:
        f = todo.popleft()
        for e in f.edges:
            for g in e.link_faces:
                if g not in keep and ok(g):
                    keep.add(g)
                    todo.append(g)
    bmesh.ops.delete(src, geom=[f for f in src.faces if f not in keep], context='FACES')
    bmesh.ops.delete(src, geom=[v for v in src.verts if not v.link_faces], context='VERTS')
    for co, no in ((loc + xr * half, xr), (loc - xr * half, -xr), (loc + yr * half, yr), (loc - yr * half, -yr)):
        geom = src.verts[:] + src.edges[:] + src.faces[:]
        bmesh.ops.bisect_plane(src, geom=geom, plane_co=co, plane_no=no, clear_outer=True)
    bmesh.ops.delete(src, geom=[v for v in src.verts if not v.link_faces], context='VERTS')
    src.normal_update()
    lift = 0.0015 * model.s
    for v in src.verts:
        v.co += v.normal * lift
    for layer in list(src.loops.layers.uv):      # the decal gets its own UVs, not the body's
        src.loops.layers.uv.remove(layer)
    uv = src.loops.layers.uv.new('UVMap')
    for f in src.faces:
        for l in f.loops:
            lx, ly, _ = local(l.vert.co)
            l[uv].uv = (lx / sq + 0.5, ly / sq + 0.5)
    me = bpy.data.meshes.new('sticker-' + st['id'])
    src.to_mesh(me)
    src.free()
    for poly in me.polygons:
        poly.use_smooth = True
    obj = bpy.data.objects.new('sticker-' + st['id'], me)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(sticker_material(st['id'], art))
    obj['sticker'] = st['id']
    return {'obj': obj, 'point': loc.copy(), 'normal': n.copy(), 'size': sq, 'on': on}


def sticker_material(sid, art):
    mat = bpy.data.materials.new('sticker-' + sid)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = 0.35
    if art and os.path.exists(art):
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = bpy.data.images.load(art)
        nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
        nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    try:
        mat.surface_render_method = 'BLENDED'
    except AttributeError:
        mat.blend_method = 'BLEND'
    return mat


def bake_openness(man):
    """How open each point is to the room around it (ambient occlusion), as a vertex colour: the page dims
    its studio light with it. Glass, stickers and the soft eye layers do not block light."""
    import time
    import numpy as np
    from scipy.sparse import coo_matrix
    t0 = time.time()
    sc = bpy.context.scene
    me = man.data
    for a in list(me.color_attributes):
        me.color_attributes.remove(a)
    att = me.color_attributes.new('open', 'FLOAT_COLOR', 'POINT')
    me.color_attributes.active_color = att
    hidden = [o for o in bpy.data.objects if o.name.startswith(('lens', 'etch', 'shade', 'glint', 'sticker'))]
    for o in hidden:
        o.hide_render = True
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 96
    if sc.world is None:
        sc.world = bpy.data.worlds.new('w')
    sc.world.light_settings.distance = .55
    bpy.ops.object.select_all(action='DESELECT')
    man.select_set(True)
    bpy.context.view_layer.objects.active = man
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    for o in hidden:
        o.hide_render = False
    att = me.color_attributes['open']
    n = len(me.vertices)
    v = np.empty(n * 4, np.float32)
    att.data.foreach_get('color', v)
    v = v.reshape(-1, 4)[:, 0]
    # points buried just under another sheet of the same surface (new cloth over old) count as dark, and the
    # dark would bleed out at the sheet's edge: they take the value of the open points beside them
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from scipy.spatial import cKDTree
    pos, nor = np.empty(n * 3, np.float32), np.empty(n * 3, np.float32)
    me.vertices.foreach_get('co', pos)
    me.vertices.foreach_get('normal', nor)
    pos, nor = pos.reshape(-1, 3), nor.reshape(-1, 3)
    me.calc_loop_triangles()
    tri = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', tri)
    tree = BVHTree.FromPolygons(pos.tolist(), tri.reshape(-1, 3).tolist())
    buried = np.zeros(n, bool)
    for i in np.where(v < .3)[0]:
        d = Vector(nor[i].tolist())
        h = tree.ray_cast(Vector(pos[i].tolist()) + d * 5e-5, d, .0032)
        buried[i] = h[0] is not None and h[1].dot(d) > .5
    good = np.where(~buried)[0]
    v[buried] = v[good[cKDTree(pos[good]).query(pos[buried], k=5)[1]]].mean(1)
    print(f'  soft shading: {int(buried.sum())} buried points filled')
    # the hoodie is one cloth even where two sheets meet: even its shading out by distance, not by mesh
    slot = [m.name.startswith('cloth') if m else False for m in me.materials]
    cloth = np.zeros(n, bool)
    for p in me.polygons:
        if slot[p.material_index]:
            cloth[list(p.vertices)] = True
    ids = np.where(cloth)[0]
    dist, near = cKDTree(pos[ids]).query(pos[ids], k=40, distance_upper_bound=.045)
    near = np.where(np.isfinite(dist), near, 0)
    wt = np.where(np.isfinite(dist), np.exp(-(dist / .018) ** 2), 0) * ((nor[ids][near] * nor[ids][:, None]).sum(-1) > .5)
    for _ in range(3):
        v[ids] = (v[ids][near] * wt).sum(1) / np.maximum(wt.sum(1), 1e-9)
    # points split at a texture seam share one value, and neighbours even out the sampling noise
    co = np.empty(n * 3, np.float32)
    me.vertices.foreach_get('co', co)
    _, w = np.unique((co.reshape(-1, 3) / 2e-5).round().astype(np.int64), axis=0, return_inverse=True)
    w = w.ravel()
    k = w.max() + 1
    x = np.bincount(w, v, k) / np.bincount(w, minlength=k)
    e = np.empty(len(me.edges) * 2, np.int32)
    me.edges.foreach_get('vertices', e)
    a, b = w[e.reshape(-1, 2)].T
    A = coo_matrix((np.ones(2 * len(a)), (np.r_[a, b], np.r_[b, a])), shape=(k, k)).tocsr()
    d = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
    for _ in range(2):
        x = x * .5 + (A @ x) / d * .5
    x = np.clip(x * 1.08, 0, 1) ** 1.15
    out = np.ones((n, 4), np.float32)
    out[:, :3] = x[w][:, None]
    att.data.foreach_set('color', out.ravel())
    print(f'  soft shading baked in {time.time() - t0:.0f} s: darkest tenth {np.percentile(x, 10):.2f}, middle {np.median(x):.2f}')


def empty(name, loc, parent):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.03
    e.location = loc
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    return e


def look(cam_pos, target):
    return (target - cam_pos).to_track_quat('-Z', 'Y')


def smooth(t):
    return t * t * (3 - 2 * t)


def build_camera(model, stops, man):
    """Key every frame: orbit-like moves around the head between the stops."""
    head = model.pt(model.cfg['headCenter'])
    tan_h = math.tan(YFOV / 2) * 16 / 9
    poses = []
    # first screen: straight on, a touch low; the hair top sits 7% under the frame, the eyes 36% down
    face = model.pt(model.cfg['eyeLine'])
    top = max((man.matrix_world @ v.co).z for v in man.data.vertices)
    view = (top - face.z) / (0.36 - 0.07)
    hero_t = Vector((0, face.y, face.z - (0.5 - 0.36) * view))
    hero_c = hero_t + Vector((0, -view / (2 * math.tan(YFOV / 2)), -0.05 * model.s))
    poses.append((0, hero_c, hero_t))
    for k, s in enumerate(stops, 1):
        view = max(0.42 * model.s, s['size'] * 3.2)          # visible height at the stop
        dist = view / (2 * math.tan(YFOV / 2))
        dirn = (s['normal'] * 0.65 + FRONT * 0.35).normalized()
        c = s['point'] + dirn * dist
        right = (s['point'] - c).cross(UP).normalized()
        t = s['point'] + right * (0.23 * 2 * dist * tan_h)    # the sticker sits left of centre, the text has the right
        poses.append((PER_STOP * k, c, t))
    last = PER_STOP * len(stops)
    wide_t = Vector((0, face.y, face.z - 0.05 * model.s))
    wide_c = wide_t + Vector((0.28, -(hero_c - hero_t).length * 1.15, 0.1))
    poses.append((last + WORKS // 2, wide_c, wide_t))
    poses.append((last + WORKS, wide_c + Vector((1.5, 0, 0)), wide_t + Vector((1.5, 0, 0))))

    cam_data = bpy.data.cameras.new('Camera')
    cam_data.sensor_fit = 'VERTICAL'
    cam_data.angle_y = YFOV
    cam_data.clip_start, cam_data.clip_end = 0.1, 100
    cam = bpy.data.objects.new('Camera', cam_data)
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam
    cam.rotation_mode = 'QUATERNION'

    def sph(v):
        r = v - head
        return math.atan2(r.x, -r.y), math.atan2(r.z, math.hypot(r.x, r.y)), r.length

    def unsph(az, el, rad):
        return head + Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el))) * rad

    prev_q = None
    for (fa, ca, ta), (fb, cb, tb) in zip(poses, poses[1:]):
        a1, e1, r1 = sph(ca)
        a2, e2, r2 = sph(cb)
        if a2 - a1 > math.pi:
            a2 -= 2 * math.pi
        if a1 - a2 > math.pi:
            a2 += 2 * math.pi
        pan = fa >= last + WORKS // 2                           # the last move is a straight pan
        for f in range(fa, fb + (1 if fb == poses[-1][0] else 0)):
            u = smooth((f - fa) / (fb - fa))
            if pan:
                c = ca.lerp(cb, u)
            else:
                c = unsph(a1 + (a2 - a1) * u, e1 + (e2 - e1) * u, r1 + (r2 - r1) * u)
            t = ta.lerp(tb, u)
            q = look(c, t)
            if prev_q is not None and prev_q.dot(q) < 0:
                q.negate()
            prev_q = q
            cam.location = c
            cam.rotation_quaternion = q
            cam.keyframe_insert('location', frame=f)
            cam.keyframe_insert('rotation_quaternion', frame=f)
    cam.animation_data.action.name = 'CameraAction'
    linear(cam)
    bpy.context.scene.frame_end = poses[-1][0]

    # the character turns a little while the works gallery pans across
    man.rotation_mode = 'XYZ'
    for f, deg in ((last + WORKS // 2, 0), (last + WORKS, -22)):
        man.rotation_euler = (0, 0, math.radians(deg))
        man.keyframe_insert('rotation_euler', frame=f)
    man.animation_data.action.name = 'manAction'
    return cam, head, hero_t


def linear(obj):
    act = obj.animation_data.action
    curves = []
    try:
        curves = list(act.fcurves)
    except AttributeError:  # layered actions (Blender 4.4+)
        for layer in act.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    curves += list(bag.fcurves)
    for fc in curves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'LINEAR'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--out', default=os.path.join(ROOT, 'public', 'models', 'me.glb'))
    ap.add_argument('--blend', default='')
    args = ap.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:])

    model = Model(args.model)
    with open(CONTENT, encoding='utf-8') as f:
        content = json.load(f)
    art_dir = os.path.join(HERE, 'stickers')
    with open(os.path.join(art_dir, 'stickers.json'), encoding='utf-8') as f:
        aspects = json.load(f)

    reset()
    parts = import_model(model)
    sockets, loose = [], []             # loose: see-through parts that stay objects of their own
    if model.cfg.get('body'):          # a generated model: its biggest mesh is the body
        big = max(parts.values(), key=lambda o: len(o.data.vertices))
        parts.pop(big.name)
        big.name = big.data.name = 'body'
        parts['body'] = big
    paint(parts, model, content)
    if model.cfg['eye'].get('type') == 'cutout':
        sys.path.insert(0, HERE)
        import eyes as eyes_mod
        made = eyes_mod.make_eyes(parts['body'], model, model.cfg['eye'], model.dir, model.cfg.get('baseColorSize', 4096))
        eye_objs = [m[0] for m in made]
        sockets = [m[1] for m in made]
        loose = [o for m in made for o in m[2]]
        other = model.cfg.get('otherTextureSize')
        base_names = {n.image.name for n in parts['body'].data.materials[0].node_tree.nodes if n.type == 'TEX_IMAGE'}
        for img in list(bpy.data.images):
            if other and img.size[0] > other and img.name not in base_names and not img.name.startswith(('eye', 'sticker', 'hair', 'lace', 'teeth')):
                img.scale(other, other)
    else:
        eye_objs = [make_eye(model, parts)]
    named = model.cfg.get('parts', {})
    stickers = []
    for st in content['stickers']:
        spot = model.cfg['spots'].get(st['spot'])
        if not spot:
            print('  unknown spot', st['spot'])
            continue
        target = parts.get(named.get(spot.get('on', 'skin'), named.get('skin', '')))
        if target is None:
            target = next(iter(parts.values()))
        art = os.path.join(art_dir, 'small', st['id'] + '.png')
        full = os.path.join(art_dir, st['id'] + '.png')
        if os.path.exists(full) and (not os.path.exists(art) or os.path.getmtime(art) < os.path.getmtime(full)):
            from PIL import Image          # the GLB carries a 384px copy; the page redraws them sharp
            im = Image.open(full)
            k = 384 / max(im.size)
            os.makedirs(os.path.dirname(art), exist_ok=True)
            im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS).save(art)
        res = sticker_decal(model, st, spot, target, art, aspects.get(st['id'], {}).get('aspect', 1))
        if res:
            res['stop'] = st.get('stop', True) is not False
            res['id'] = st['id']
            stickers.append(res)

    loose += [parts.pop(n) for n in list(parts) if n.startswith(('lens', 'etch'))]
    man = join(list(parts.values()) + sockets, 'man')
    for child in eye_objs + loose + [s['obj'] for s in stickers]:
        child.parent = man
    bake_openness(man)
    stops = [s for s in stickers if s['stop']]
    cam, head, hero_t = build_camera(model, stops, man)
    face = model.pt(model.cfg['eyeLine']) + FRONT * 0.06 * model.s
    empty('focus-0', face, man)
    for k, s in enumerate(stops, 1):
        empty(f'focus-{k}', s['point'], man)['sticker'] = s['id']
    empty('focus-works', face, man)

    os.makedirs(os.path.dirname(args.out), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=args.out, export_format='GLB', export_yup=True, export_cameras=True,
        export_animations=True, export_force_sampling=True, export_frame_range=True,
        export_image_format='WEBP', export_image_quality=86, export_extras=True, export_apply=True,
        export_vertex_color='ACTIVE')
    if args.blend:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(args.blend))
    print('stops:', ', '.join(f"focus-{k} {s['id']}" for k, s in enumerate(stops, 1)))
    print('frames:', bpy.context.scene.frame_end, ' wrote', args.out, os.path.getsize(args.out) // 1024, 'KB')
    with open(os.path.join(HERE, 'stops.json'), 'w', encoding='utf-8') as f:
        json.dump([s['id'] for s in stops], f)


if __name__ == '__main__':
    main()
