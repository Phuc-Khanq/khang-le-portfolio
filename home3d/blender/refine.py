"""Clean up the generated bust before the scene build.

  py -3.13 refine.py --model models/khang.json          reads "source", writes "glb" (both in the json)

1. cuts the fused glasses frame off the face (a minimum cut between frame and skin) and closes the skin;
2. rounds out the skin and the hoodie (finer triangles that follow the original normals);
3. repaints what the frame smeared onto the skin, and other painted flaws;
4. builds a clean frame, arms and lenses in the shape of the old ones;
5. leaves hair, teeth, grill, stud and crosses as they were.
"""
import argparse
import io
import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy import ndimage
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import breadth_first_order, maximum_flow
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import meshkit as mk  # noqa: E402

Image.MAX_IMAGE_PIXELS = None
SIZE = 4096
PATCH = 1024


def gl2bl(p):
    p = np.asarray(p)
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def bl2gl(p):
    p = np.asarray(p)
    return np.stack([p[..., 0], p[..., 2], -p[..., 1]], -1)


# ---------------------------------------------------------------- load

def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    body = max(objs, key=lambda o: len(o.data.vertices))
    me = body.data
    mw = np.array(body.matrix_world)
    co = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', co)
    co = bl2gl(co.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3])
    f = np.empty(len(me.loops), int)
    me.loops.foreach_get('vertex_index', f)
    f = f.reshape(-1, 3)
    uv = np.empty(len(me.loops) * 2)
    me.uv_layers.active.data.foreach_get('uv', uv)
    nr = np.empty(len(me.loops) * 3)
    me.corner_normals.foreach_get('vector', nr)
    nr = bl2gl(nr.reshape(-1, 3))
    _, w = np.unique((co / 1e-5).round().astype(np.int64), axis=0, return_inverse=True)
    w = w.ravel()
    V = np.zeros((w.max() + 1, 3))
    V[w] = co
    F = w[f]
    N = np.zeros_like(V)
    np.add.at(N, F.ravel(), nr)            # one normal per point: no shading step at a UV seam
    N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
    good = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 2] != F[:, 0])
    _, first = np.unique(np.sort(F, 1), axis=0, return_index=True)      # a face stored twice shows as a flicker
    once = np.zeros(len(F), bool)
    once[first] = True
    good &= once
    # a normal that disagrees with the surface it sits on is a leftover of the simplification
    g = mk.vertex_normals(V, F[good])
    off = (g * N).sum(1) < .75
    N[off] = g[off]
    M = mk.Mesh(V, N, F[good], uv.reshape(-1, 3, 2)[good], np.zeros(good.sum(), int))
    mat = me.materials[0]
    tex = {}
    for nd in mat.node_tree.nodes:
        if nd.type == 'TEX_IMAGE':
            to = nd.outputs['Color'].links[0].to_socket.name
            im = Image.open(io.BytesIO(nd.image.packed_file.data)).convert('RGB')
            size = SIZE if 'Base' in to else 2048
            if im.size[0] != size:
                im = im.resize((size, size), Image.LANCZOS)
            tex['base' if 'Base' in to else 'normal' if to == 'Color' and nd.outputs['Color'].links[0].to_node.type == 'NORMAL_MAP' else 'orm'] = np.asarray(im).astype(np.float32)
    return body, M, tex


def sample(tex, uv):
    s = tex.shape[0]
    x = np.clip((uv[..., 0] % 1 * s).astype(int), 0, s - 1)
    y = np.clip(((1 - uv[..., 1]) % 1 * s).astype(int), 0, s - 1)
    return tex[y, x].astype(float)


def face_colors(M, tex):
    b = np.array([[1 / 3, 1 / 3, 1 / 3], [.6, .2, .2], [.2, .6, .2], [.2, .2, .6]])
    return np.mean([sample(tex, np.einsum('k,fkc->fc', w, M.UV)) for w in b], 0)


def vertex_colors(M, tex, slot=0):
    """Texture colour at each vertex (mean over its corners, pulled a hair inside each face)."""
    c = M.UV.mean(1, keepdims=True)
    col = sample(tex, M.UV * 0.94 + c * 0.06)
    ok = M.mi == slot
    out, cnt = np.zeros((len(M.V), 3)), np.zeros(len(M.V))
    np.add.at(out, M.F[ok].ravel(), col[ok].reshape(-1, 3))
    np.add.at(cnt, M.F[ok].ravel(), 1)
    return out / np.maximum(cnt, 1)[:, None], cnt > 0


# ---------------------------------------------------------------- 1. cut the frame off

def find_frame(M, col):
    """Faces of the fused glasses: grow from surely-frame faces (black, floating in front of skin) and
    stop where the frame meets the face along the shortest, sharpest, best-coloured line (min cut)."""
    P = M.V[M.F]
    C = P.mean(1)
    N, _ = mk.face_normals(M.V, M.F)
    mx = col.max(1)
    dark = mx < 70
    tree = BVHTree.FromPolygons([tuple(v) for v in M.V.tolist()], [tuple(f) for f in M.F.tolist()])

    def behind(i, d, lo, hi):
        o, d, t = Vector(C[i]), Vector(d), 0.0
        for _ in range(6):
            h = tree.ray_cast(o + d * (t + 1e-4), d, hi - t)
            if h[0] is None:
                return None
            t = (h[0] - o).length
            if h[1].dot(d) < 0 and t > lo:
                return h[2]
        return None

    ax = np.abs(C[:, 0])
    seed = np.zeros(len(M.F), bool)
    for i in np.where(dark & (ax < .32) & (C[:, 1] > .14) & (C[:, 1] < .37) & (C[:, 2] > .27) & (N[:, 2] > .2))[0]:
        j = behind(i, (0, 0, -1), .006, .2)
        seed[i] = j is not None and j != i and mx[j] > 70
    for i in np.where(dark & (ax > .24) & (ax < .34) & (C[:, 1] > .295) & (C[:, 1] < .352) & (C[:, 2] > .02) & (C[:, 2] < .42)
                      & (N[:, 0] * np.sign(C[:, 0]) > .6))[0]:
        seed[i] = behind(i, (-np.sign(C[i, 0]), 0, 0), .006, .15) is not None
    E, FE = mk.edges_of(M.F)
    fi = np.repeat(np.arange(len(M.F)), 3)
    o = np.argsort(FE.ravel(), kind='stable')
    ek, fk = FE.ravel()[o], fi[o]
    same = ek[1:] == ek[:-1]
    a, b, ee = fk[:-1][same], fk[1:][same], E[ek[:-1][same]]
    L = np.linalg.norm(M.V[ee[:, 0]] - M.V[ee[:, 1]], axis=1)
    concave = ((C[b] - C[a]) * N[a]).sum(1) > 1e-5
    ang = np.arccos(np.clip((N[a] * N[b]).sum(1), -1, 1))
    w = L * np.where(concave, np.exp(-2.0 * ang), 1.0) * np.exp(-np.abs(col[a] - col[b]).max(1) / 60)
    cap = np.maximum((w * 2e6).astype(np.int64), 1)
    n, big = len(M.F), 2 ** 29
    box = (ax < .35) & (C[:, 1] > .12) & (C[:, 1] < .38) & (C[:, 2] > -.12)
    sink = ((mx > 125) | ~box) & ~seed
    s, k = np.where(seed)[0], np.where(sink)[0]
    G = coo_matrix((np.r_[cap, cap, np.full(len(s) + len(k), big)].clip(max=big).astype(np.int32),
                    (np.r_[a, b, np.full(len(s), n), k], np.r_[b, a, s, np.full(len(k), n + 1)])), shape=(n + 2, n + 2)).tocsr()
    R = G - maximum_flow(G, n, n + 1).flow
    R.data[R.data < 0] = 0
    R.eliminate_zeros()
    out = np.zeros(n + 2, bool)
    out[breadth_first_order(R, n, return_predecessors=False)] = True
    print(f'  glasses: {out[:n].sum()} faces cut from the face ({seed.sum()} seeds)')
    return out[:n]


def close_holes(M):
    """Fan each hole shut; the fan is refined and faired later. New faces use slot 1 (their own texture),
    laid out flat: holes on the front seen from the front, holes by the ears seen from the side."""
    made = 0
    for L in mk.boundary_loops(M.F):
        p = M.V[L]
        c = p.mean(0)
        if len(L) < 3 or c[1] < 0.1 or c[1] > 0.4 or c[2] < 0.0:      # tiny cracks elsewhere stay as they are
            continue
        M.V = np.r_[M.V, c[None]]
        M.N = np.r_[M.N, M.N[L].mean(0, keepdims=True)]
        ci = len(M.V) - 1
        L = np.array(L)
        new = np.c_[np.roll(L, -1), L, np.full(len(L), ci)]
        M.F = np.r_[M.F, new]
        M.UV = np.r_[M.UV, patch_uv(M.V[new])]
        M.mi = np.r_[M.mi, np.full(len(L), 1)]
        made += 1
    print(f'  closed {made} holes')


def patch_uv(P):
    """Where a new face sits in the patch texture: front holes in the lower half, sides in the upper."""
    front = (P[..., 2].mean(-1) > .3)[..., None]
    side = np.where(P[..., 0].mean(-1) < 0, .02, .52)[..., None]
    uf = np.stack([(P[..., 0] + .25) / .5, (P[..., 1] - .12) / .5], -1)
    us = np.stack([side + (P[..., 2] - 0.0) / .5, .55 + (P[..., 1] - .28) / .5], -1)
    return np.where(front[..., None], uf, us)


# ---------------------------------------------------------------- 3. repaint

def repaint(M, tex, bad_fn, region, target, name):
    """Fill flawed spots from the clean surface around them, on the surface itself (no view, no seams):
    a finely split copy of the region carries colours, `bad_fn` marks the flawed points, the fill is
    harmonic, and the result is written back into the texture."""
    T = M.copy()
    inside = region(T)
    T.keep(inside)
    T.compact()
    mk.refine(T, lambda m: np.full(len(m.V), target), curved=False)
    col, has = vertex_colors(T, tex['base'])
    orm, _ = vertex_colors(T, tex['orm'])
    bad = bad_fn(T, col, has)
    bad, write = bad if isinstance(bad, tuple) else (bad, None)      # unknown points; the ones to write back
    bad = bad | ~has
    if not bad.any():
        print(f'  {name}: nothing to paint')
        return 0
    vals = np.c_[col, orm]
    A = mk.adjacency(T.F, len(T.V))
    # the ring next to a flaw is often tinted by it: blur the known colours a little before spreading
    ring = (A @ bad.astype(float) > 0) & ~bad
    d = np.maximum(np.asarray(A[:, np.where(~bad)[0]].sum(1)).ravel(), 1)
    mean = (A[:, np.where(~bad)[0]] @ vals[~bad]) / d[:, None]
    vals[ring] = mean[ring] * .5 + vals[ring] * .5
    fill = mk.harmonic(T.F, len(T.V), vals, bad)
    wt = (bad if write is None else (write | ~has)).astype(float)
    n = 0
    sel = wt[T.F].max(1) > 0
    at = np.concatenate([fill[T.F[sel]], wt[T.F[sel]][..., None]], -1)
    # paint may overlap within the region, never onto a neighbour in the texture that lies elsewhere on him
    taken = {s: (o >= 0) & ~inside[o] for s, o in tex['owner'].items()}
    for slot, base in ((0, tex['base']), (1, tex['patch'])):
        ok = T.mi[sel] == slot
        for key, cols in (('base', slice(0, 3)), ('orm', slice(3, 6))):
            img = (tex['base'] if key == 'base' else tex['orm']) if slot == 0 else (tex['patch'] if key == 'base' else None)
            if img is None:
                continue
            for r, c, v in mk.raster_uv(T.UV[sel][ok], at[ok], img.shape[0], 1.0 if slot == 0 else 3.0, taken[img.shape[0]] if slot == 0 else None):
                k = np.clip(v[:, 6:7] * 1.6, 0, 1) if slot == 0 else 1.0
                img[r, c] = img[r, c] * (1 - k) + v[:, cols] * k
                n += len(r) if key == 'base' else 0
                if key == 'orm' and slot == 0:           # and no old bump under the new paint
                    tex['normal'][r, c] = tex['normal'][r, c] * (1 - k) + np.array([128, 128, 255.]) * k
    print(f'  {name}: {bad.sum()} of {len(T.V)} points repainted, {n} texels')
    return n


# ---------------------------------------------------------------- write

def to_object(name, M, mats, custom=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(gl2bl(M.V).tolist(), [], M.F.tolist())
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', M.UV.astype(np.float32).ravel())
    me.polygons.foreach_set('material_index', M.mi.astype(np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(len(M.F), bool))
    for m in mats:
        me.materials.append(m)
    me.update()
    if custom:
        me.normals_split_custom_set_from_vertices(gl2bl(M.N).tolist())
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def image(name, arr, work, colorspace='sRGB'):
    path = os.path.join(work, name + '.png')
    Image.fromarray(np.clip(arr + .5, 0, 255).astype(np.uint8)).save(path, compress_level=1)
    im = bpy.data.images.load(path)
    im.name = name
    im.colorspace_settings.name = colorspace
    im.pack()
    return im


def textured(name, base, orm=None, normal=None, roughness=.6, rough_const=None):
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    b = nt.nodes.get('Principled BSDF')
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = base
    nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = roughness
    if orm:
        o = nt.nodes.new('ShaderNodeTexImage')
        o.image = orm
        sp = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(o.outputs['Color'], sp.inputs['Color'])
        nt.links.new(sp.outputs['Green'], b.inputs['Roughness'])
        nt.links.new(sp.outputs['Blue'], b.inputs['Metallic'])
    if normal:
        n = nt.nodes.new('ShaderNodeTexImage')
        n.image = normal
        nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(n.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    return m


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--model', required=True)
    ap.add_argument('--quick', action='store_true', help='leave out the slow hair and skin painting, to look at shapes')
    ap.add_argument('--stage', default='all', help='parts: reuse the shaped and painted body from the last run')
    a = ap.parse_args()
    cfg = json.load(open(a.model, encoding='utf-8'))
    here = os.path.dirname(os.path.abspath(a.model))
    src, dst = (os.path.join(here, cfg[k]) for k in ('source', 'glb'))
    work = os.path.join(os.path.dirname(dst), 'work')
    os.makedirs(work, exist_ok=True)

    cache = os.path.join(work, 'painted.npz')
    import refine_steps as steps
    if a.stage == 'parts' and os.path.exists(cache):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=src)
        body = max((o for o in bpy.context.scene.objects if o.type == 'MESH'), key=lambda o: len(o.data.vertices))
        z = np.load(cache)
        M, old = (mk.Mesh(*(z[k + n] for n in ('V', 'N', 'F', 'UV', 'mi'))) for k in ('m', 'o'))
        tex = {k: z['t_' + k].astype(np.float32) for k in ('base', 'orm', 'normal', 'patch', 'low')}
        old_cords = {-1: z['cl'], 1: z['cr']}
    else:
        body, M, tex, old, old_cords = skin_and_paint(src, cfg, steps)
        np.savez(cache, **{k + n: getattr(m, n) for k, m in (('m', M), ('o', old)) for n in ('V', 'N', 'F', 'UV', 'mi')},
                 **{'t_' + k: np.clip(v + .5, 0, 255).astype(np.uint8) for k, v in tex.items()}, cl=old_cords[-1], cr=old_cords[1])
    finish(body, M, tex, old, old_cords, cfg, here, work, dst, steps, a.quick)


def skin_and_paint(src, cfg, steps):
    body, M, tex = load(src)
    tex['patch'] = np.zeros((PATCH, PATCH, 3), np.float32) + np.array([222, 160, 120.])
    fc = face_colors(M, tex['base'])
    frame = find_frame(M, fc)
    tex['orm'][..., 2] = 0                  # nothing on the body itself is metal (cross, stud and grill are their own parts)
    old = M.copy()
    old.keep(frame)
    old.compact()
    seam = M.V[np.intersect1d(M.F[frame], M.F[~frame])]      # where the frame touched the face
    M.keep(~frame)
    close_holes(M)
    M.compact()

    old_cords = steps.find_cords(M, tex)
    steps.shape(M, tex, cfg, seam)
    own = np.where(M.mi == 0)[0]
    tex['owner'] = {s: mk.owners(M.UV[own], own, s) for s in (SIZE, 2048)}
    steps.paint(M, tex, old, cfg)
    mk.fill_gutters(tex['base'], tex.pop('owner')[SIZE] >= 0)
    return body, M, tex, old, old_cords


def finish(body, M, tex, old, old_cords, cfg, here, work, dst, steps, quick=False):
    import hair
    import laces
    import mouth
    import skin
    steps.cut_eyes(M, cfg)
    strings = laces.flatten(M, steps.classes(M, tex)[3], tex)
    inside = mouth.push_back(M)
    extra = steps.glasses(M, old, cfg, here, old_cords) + mouth.build(M, work) + laces.make(M, work)
    cloth = steps.own_cloth(M, tex, strings)
    t0 = time.time()
    hair_col, hair_nrm = (np.full((64, 64, 3), 40.), np.full((64, 64, 3), 127.)) if quick else hair.detail(M, tex, steps.classes(M, tex)[0], vertex_colors(M, tex['base'])[0])
    print(f'  hair painted in {time.time() - t0:.0f} s')
    t0 = time.time()
    skin_col, skin_nrm, skin_orm = (tex['base'], tex['normal'], tex['orm']) if quick else skin.detail(M, tex, body, inside)
    print(f'  skin painted in {time.time() - t0:.0f} s')

    mats = [textured('body', image('body-base', skin_col, work), image('body-orm', skin_orm, work, 'Non-Color'), image('body-normal', skin_nrm, work, 'Non-Color')),
            textured('skin-patch', image('skin-patch', tex['patch'], work), roughness=float(np.median(tex['orm'][..., 1])) / 255),
            textured('cloth', image('cloth-base', cloth, work), normal=image('cloth-normal', tex['normal'], work, 'Non-Color'), roughness=.82),
            textured('cloth-low', image('cloth-low', tex['low'], work), roughness=.97),
            textured('hair', image('hair-base', hair_col, work), normal=image('hair-normal', hair_nrm, work, 'Non-Color'), roughness=.92)]
    bpy.data.objects.remove(body, do_unlink=True)
    to_object('body', M, mats)
    print(f'  body: {len(M.F)} triangles, {len(M.V)} points; extra parts: {[o.name for o in extra]}')
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_image_format='AUTO', export_yup=True)
    print('  wrote', dst, os.path.getsize(dst) // 1024, 'KB')


if __name__ == '__main__':
    main()
