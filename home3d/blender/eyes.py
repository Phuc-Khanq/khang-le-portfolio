"""Moving eyes for a generated character whose eyes are painted into its texture.

The painted eye openings are cut out of the body texture (alpha 0, used as an alpha test on the
page), so the lids, lashes and glasses stay exactly as generated. Behind each opening sits an
eyeball sphere with a painted iris that the page turns toward the pointer, and a dark socket
behind that, so nothing shows through at the corners.

The openings come from a front orthographic mask (eyemask.png + eyemask.json): pixel (px, py)
maps to glTF x = (px - W/2) * h/H, y = ty + (H/2 - py) * h/H.
"""
import io
import json
import math
import os

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import closest_point_on_tri
from PIL import Image, ImageFilter


def bl2gl(v):
    return Vector((v[0], v[2], -v[1]))


def gl2bl(v):
    return Vector((v[0], -v[2], v[1]))


def base_color_node(mat):
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    node = bsdf.inputs['Base Color'].links[0].from_node
    while node.type != 'TEX_IMAGE':        # walk back through any mix node the importer added
        node = next(i.links[0].from_node for i in node.inputs if i.is_linked)
    return bsdf, node


def image_bytes(img):
    if img.packed_file:
        return img.packed_file.data
    return open(bpy.path.abspath(img.filepath), 'rb').read()


def patch_texture(body, model, rgb, size, patches):
    """Paint over small generation flaws (a stray painted stud, a smudge): each patch casts a ray to
    the surface and fills a disc of radius r around the hit with the median skin of the ring around it."""
    if not patches:
        return
    me = body.data
    uv = me.uv_layers.active.data
    Minv = model.M.inverted()
    bm = bmesh.new()
    bm.from_mesh(me)
    tree = BVHTree.FromBMesh(bm)
    for pt in patches:
        hit = tree.ray_cast(model.M @ gl2bl(Vector(pt['from'])), (model.M.to_3x3() @ gl2bl(Vector(pt['dir']))).normalized())
        if hit[0] is None:
            print('  patch missed', pt)
            continue
        P = np.array(bl2gl(Minv @ hit[0]))
        R = pt['r']
        fill, ring = [], []
        for poly in me.polygons:
            if len(poly.loop_indices) != 3:
                continue
            vs = [bl2gl(Minv @ me.vertices[me.loops[l].vertex_index].co) for l in poly.loop_indices]
            if (closest_point_on_tri(Vector(P), *vs) - Vector(P)).length > R * 2:
                continue
            pts = np.array(vs)
            t = np.array([[uv[l].uv[0] * size, (1 - uv[l].uv[1]) * size] for l in poly.loop_indices])
            x0, y0 = np.floor(t.min(0)).astype(int)
            x1, y1 = np.ceil(t.max(0)).astype(int)
            if x1 - x0 > 400 or y1 - y0 > 400:
                continue
            (ax, ay), (bx, by), (cx, cy) = t
            den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
            if abs(den) < 1e-9:
                continue
            xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            w1 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
            w2 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
            w3 = 1 - w1 - w2
            inside = (w1 >= -0.02) & (w2 >= -0.02) & (w3 >= -0.02)
            pos = w1[..., None] * pts[0] + w2[..., None] * pts[1] + w3[..., None] * pts[2]
            d = np.linalg.norm(pos - P, axis=-1)
            yy = np.clip(ys.astype(int), 0, size - 1)
            xx = np.clip(xs.astype(int), 0, size - 1)
            sel = inside & (d < R)
            fill += list(zip(yy[sel], xx[sel], d[sel]))
            sel = inside & (d > R * 1.25) & (d < R * 1.9)
            ring += list(zip(yy[sel], xx[sel]))
        if not fill or not ring:
            continue
        ry, rx = np.array(ring).T
        colour = np.median(rgb[ry, rx], axis=0)
        fy, fx, fd = np.array(fill).T
        fy, fx = fy.astype(int), fx.astype(int)
        w = np.clip((R - fd) / (R * 0.35), 0, 1)[:, None]
        rgb[fy, fx] = rgb[fy, fx] * (1 - w) + colour[None] * w
        print(f'  patched {len(fill)} texels at {tuple(round(v, 3) for v in P)}')
    bm.free()


def cut_openings(body, model, cfg, cfg_dir, size, alpha_cut=True):
    """Base colour -> RGBA at `size`: alpha 0 where the front mask says eye, with a soft ramp across
    the edge so the page's alpha test draws a smooth outline, and a thin darker rim on the lids."""
    from scipy import ndimage
    meta = json.load(open(os.path.join(cfg_dir, cfg['mask'] + '.json'), encoding='utf-8'))
    mask = np.asarray(Image.open(os.path.join(cfg_dir, cfg['mask'] + '.png'))) > 127
    if mask.ndim == 3:
        mask = mask[..., 0]
    W, H, h, ty = meta['W'], meta['H'], meta['h'], meta['ty']
    upp = h / H
    Minv = model.M.inverted()
    # signed distance to the opening's edge in glTF units: negative inside the eye, positive outside
    sdf = (ndimage.distance_transform_edt(~mask) - ndimage.distance_transform_edt(mask)) * upp
    band = cfg.get('lidBand', 0.0035)          # how far out the lid rim darkens
    lid = np.array(cfg.get('lidColor', [52, 30, 24]), float)
    low = np.array(cfg.get('lowerLidColor', [205, 128, 104]), float)      # real lids: the lower one is skin, not lash
    cols = np.arange(W)
    has = mask.any(0)
    midrow = np.interp(cols, cols[has], ((np.arange(H)[:, None] * mask).sum(0) / np.maximum(mask.sum(0), 1))[has])

    mat = body.data.materials[0]
    bsdf, tex = base_color_node(mat)
    src = Image.open(io.BytesIO(image_bytes(tex.image))).convert('RGB').resize((size, size), Image.LANCZOS)
    rgb = np.asarray(src).astype(float)
    alpha = np.full((size, size), 255.0)
    touched = np.zeros((size, size), bool)     # texels shared by two triangles darken once
    wband = cfg.get('whiteBand', 0.01)         # how far out painted eye white gets toned down
    whites = 0

    me = body.data
    uv = me.uv_layers.active.data
    zs = cfg['depth']                      # glTF z range of the eye surface, keeps the glasses out
    cut = 0
    for poly in me.polygons:
        if len(poly.loop_indices) != 3:
            continue
        pts = [bl2gl(Minv @ me.vertices[me.loops[l].vertex_index].co) for l in poly.loop_indices]
        if not all(0.03 < abs(p.x) < 0.28 and 0.23 < p.y < 0.33 and zs[0] < p.z < zs[1] for p in pts):
            continue
        t = np.array([[uv[l].uv[0] * size, (1 - uv[l].uv[1]) * size] for l in poly.loop_indices])
        g = np.array([[p.x, p.y] for p in pts])
        x0, y0 = np.floor(t.min(0)).astype(int)
        x1, y1 = np.ceil(t.max(0)).astype(int)
        if x1 - x0 > 400 or y1 - y0 > 400:   # a stray huge triangle, not part of an eye
            continue
        (ax, ay), (bx, by), (cx, cy) = t
        den = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
        if abs(den) < 1e-9:
            continue
        # one texel's size on the model, so the alpha ramp spans about a texel and a half
        area_m = 0.5 * abs(np.cross(np.append(g[1] - g[0], 0), np.append(g[2] - g[0], 0))[2])
        texel = math.sqrt(max(area_m, 1e-12) / (0.5 * abs(den)))
        ramp = max(texel * 1.5, upp * 2)
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        w1 = ((by - cy) * (xs - cx) + (cx - bx) * (ys - cy)) / den
        w2 = ((cy - ay) * (xs - cx) + (ax - cx) * (ys - cy)) / den
        w3 = 1 - w1 - w2
        inside = (w1 >= -0.02) & (w2 >= -0.02) & (w3 >= -0.02)
        gx = w1 * g[0, 0] + w2 * g[1, 0] + w3 * g[2, 0]
        gy = w1 * g[0, 1] + w2 * g[1, 1] + w3 * g[2, 1]
        px = W / 2 + gx / upp - 0.5
        py = H / 2 - (gy - ty) / upp - 0.5
        s = ndimage.map_coordinates(sdf, [py.ravel(), px.ravel()], order=1, mode='nearest').reshape(px.shape)
        near = inside & (s < max(band, wband))
        if not near.any():
            continue
        yy = np.clip(ys[near].astype(int), 0, size - 1)
        xx = np.clip(xs[near].astype(int), 0, size - 1)
        sv = s[near]
        a = np.clip(0.5 + sv / ramp, 0, 1) * 255
        alpha[yy, xx] = np.minimum(alpha[yy, xx], a)
        # lid rim: darkest right at the edge, gone by `band`; cut texels take the rim colour too,
        # so the filtered edge never picks up painted eye white
        k = np.clip(1 - sv / band, 0, 1) ** 1.6 * 0.72
        fresh = ~touched[yy, xx]
        tint = lid[None]
        if not alpha_cut:
            under = np.clip((py[near] - midrow[np.clip(px[near].astype(int), 0, W - 1)]) / 14 + .5, 0, 1)[:, None]
            tint = (lid * (1 - under) + low * under)[fresh]
        yy, xx, k, sv = yy[fresh], xx[fresh], k[fresh], sv[fresh]
        # painted eye white the mask missed (it would show as a pale notch at a corner): lid colour
        o = rgb[yy, xx]
        mx, mn = o.max(1), o.min(1)
        white = (sv > 0) & (mx > 165) & ((mx - mn) / np.maximum(mx, 1) < 0.14)
        k = np.where(white, np.maximum(k, 0.8), k)
        rgb[yy, xx] = o * (1 - k[:, None]) + tint * k[:, None]
        touched[yy, xx] = True
        whites += int(white.sum())
        cut += int((sv < 0).sum())
    if alpha_cut:                              # refine.py has already done its own patches
        patch_texture(body, model, rgb, size, cfg.get('patches', []))
    out = os.path.join(cfg_dir, 'body-basecolor.png')
    if alpha_cut:
        Image.fromarray(np.dstack([np.clip(rgb, 0, 255), alpha]).astype(np.uint8), 'RGBA').save(out)
    else:
        Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(out)
    img = bpy.data.images.load(out)
    img.pack()
    tex.image = img
    if alpha_cut:
        mat.node_tree.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    print(f'  eye openings: {cut} texels cut from the {size}px base colour, {whites} stray eye-white texels toned down')


def eye_texture(path, iris_r, pupil_r, colors, size=1024):
    """Azimuthal map centred on the gaze: texel (u, v) -> angle from forward theta = r * pi."""
    ys, xs = np.mgrid[0:size, 0:size]
    u = (xs + 0.5) / size - 0.5
    v = (ys + 0.5) / size - 0.5
    r = np.sqrt(u * u + v * v) * 2
    theta = r * math.pi
    rho = np.sin(np.clip(theta, 0, math.pi / 2))          # radius seen from the front, unit sphere
    phi = np.arctan2(v, u)
    sclera = np.array(colors['sclera'], float)
    iris_in = np.array(colors['iris'], float)
    iris_out = np.array(colors['irisRim'], float)
    img = np.zeros((size, size, 3)) + sclera
    # sclera: darker, warmer and a little pink toward the corners, the way the lids shade a real eye
    fall = (np.clip((theta - 0.45) / 1.0, 0, 1) ** 1.4 * 0.85)[..., None]
    edge_tint = np.array(colors.get('scleraEdge', [190, 146, 134]), float)
    img = img * (1 - fall) + edge_tint[None, None] * fall
    k = np.clip(rho / iris_r, 0, 1)
    streak = 0.85 + 0.15 * np.sin(phi * 38 + np.sin(phi * 7) * 2)          # radial fibres
    iris = (iris_in[None, None] * (1 - k[..., None] ** 1.6) + iris_out[None, None] * k[..., None] ** 1.6) * streak[..., None]
    rim = np.clip((rho - iris_r * 0.86) / (iris_r * 0.14), 0, 1)[..., None]
    iris = iris * (1 - 0.55 * rim)
    inside = (rho < iris_r) & (theta < math.pi / 2)
    img[inside] = iris[inside]
    edge = (rho >= iris_r) & (rho < iris_r * 1.06) & (theta < math.pi / 2)        # soft limbal edge
    img[edge] = img[edge] * 0.6
    img[(rho < pupil_r) & (theta < math.pi / 2)] = colors['pupil']
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)).save(path)


def uv_by_gaze(obj, fwd=Vector((0, -1, 0))):
    """UVs from each vertex's direction: the rest gaze `fwd` (Blender axes) to the centre of the texture."""
    me = obj.data
    layer = me.uv_layers.active or me.uv_layers.new(name='UVMap')
    fwd = fwd.normalized()
    right = Vector((0, 0, 1)).cross(fwd).normalized()
    upv = fwd.cross(right).normalized()
    for poly in me.polygons:
        for li in poly.loop_indices:
            d = me.vertices[me.loops[li].vertex_index].co.normalized()
            theta = math.acos(max(-1.0, min(1.0, d.dot(fwd))))
            phi = math.atan2(d.dot(upv), d.dot(right))
            r = theta / math.pi / 2
            layer.data[li].uv = (0.5 + r * math.cos(phi), 0.5 - r * math.sin(phi))


def material(name, color=None, image=None, roughness=0.5, coat=0.0, glow=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    if image:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(image)
        t.image.pack()
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if color:
        b.inputs['Base Color'].default_value = color
    b.inputs['Roughness'].default_value = roughness
    if glow:                                   # a texture of light the surface gives off itself
        g = m.node_tree.nodes.new('ShaderNodeTexImage')
        g.image = bpy.data.images.load(glow)
        g.image.pack()
        m.node_tree.links.new(g.outputs['Color'], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = 1.0
    if coat:
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.03
    return m


def opening_outline(mask, meta, cx, cy, n=96):
    """The eye opening's outline from the front mask, as n points (glTF x, y) around its centre."""
    from scipy import ndimage
    W, H, h, ty = meta['W'], meta['H'], meta['h'], meta['ty']
    upp = h / H
    labels, count = ndimage.label(mask)
    pcx, pcy = W / 2 + cx / upp, H / 2 - (cy - ty) / upp
    best = min(range(1, count + 1), key=lambda i: np.hypot(*(np.array(ndimage.center_of_mass(labels == i))[::-1] - (pcx, pcy))))
    blob = labels == best
    edge = blob & ~ndimage.binary_erosion(blob)
    yy, xx = np.nonzero(edge)
    gx, gy = (xx - W / 2) * upp, ty + (H / 2 - yy) * upp
    ang = np.arctan2(gy - cy, gx - cx)
    rad = np.hypot(gx - cx, gy - cy)
    pts = []
    for a in np.linspace(-math.pi, math.pi, n, endpoint=False):
        d = np.abs((ang - a + math.pi) % (2 * math.pi) - math.pi)
        near = d < (math.pi / n) * 1.5
        r = rad[near].max() if near.any() else rad[np.argmin(d)]
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def make_pocket(name, outline, open_c, ball_c, surface_z, model, mat, grow=0.004):
    """A closed-ended funnel from just behind the opening's rim in toward the eyeball's centre, lined
    dark: every line of sight through the opening ends on the eyeball or on the pocket, never inside
    the head (whose back faces show the hair texture)."""
    ox, oy = open_c
    cx, cy, cz = (float(v) for v in ball_c)
    front, back = [], []
    for x, y in outline:
        dx, dy = x - ox, y - oy
        L = math.hypot(dx, dy) or 1.0
        fx, fy = x + dx / L * grow, y + dy / L * grow
        zs = surface_z(fx, fy)
        zs = cz if zs is None else zs
        f = (fx, fy, zs - 0.0025)
        front.append(f)
        back.append(tuple(cc + (fv - cc) * 0.45 for fv, cc in zip(f, (cx, cy, cz))))
    bm = bmesh.new()
    to_bl = lambda v: model.M @ gl2bl(Vector(v))
    fv = [bm.verts.new(to_bl(v)) for v in front]
    bv = [bm.verts.new(to_bl(v)) for v in back]
    tip = bm.verts.new(to_bl((cx, cy, cz)))
    n = len(fv)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((fv[i], fv[j], bv[j], bv[i]))
        bm.faces.new((bv[i], bv[j], tip))
    bm.normal_update()
    inside = to_bl((cx, cy, cz + 0.02))     # a point inside the funnel: every face is lined toward it
    for f in bm.faces:
        if f.normal.dot(inside - f.calc_center_median()) < 0:
            f.normal_flip()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    me.materials.append(mat)
    return obj


def fit_sphere(P):
    """Least-squares sphere through points P (n x 3): returns centre, radius."""
    A = np.c_[2 * P, np.ones(len(P))]
    sol, *_ = np.linalg.lstsq(A, (P ** 2).sum(1), rcond=None)
    c = sol[:3]
    return c, math.sqrt(max(sol[3] + c @ c, 1e-12))


def strip(name, rings, model, mat, uv, normals=None):
    """A closed band through rings of points (each n x 3, glTF units); uv(ring, i) gives texture coordinates."""
    k, n = len(rings), len(rings[0])
    verts = [model.M @ gl2bl(Vector(p)) for r in rings for p in r]
    faces = [(a * n + i, a * n + (i + 1) % n, (a + 1) * n + (i + 1) % n, (a + 1) * n + i) for a in range(k - 1) for i in range(n)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    layer = me.uv_layers.new(name='UVMap')
    for p in me.polygons:
        p.use_smooth = True
        a, i = p.index // n, p.index % n
        for li, (ra, ii) in zip(p.loop_indices, ((a, i), (a, i + 1), (a + 1, i + 1), (a + 1, i))):
            layer.data[li].uv = uv(ra, ii % n)
    me.materials.append(mat)
    if normals is not None:
        me.normals_split_custom_set_from_vertices([(model.M.to_3x3() @ gl2bl(Vector(q))).normalized() for r in normals for q in r])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def see_through(name, path, emission=0.0):
    m = bpy.data.materials.new(name)
    b = m.node_tree.nodes.get('Principled BSDF')
    t = m.node_tree.nodes.new('ShaderNodeTexImage')
    t.image = bpy.data.images.load(path)
    t.image.pack()
    m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    m.node_tree.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = 1.0
    if emission:
        b.inputs['Emission Color'].default_value = (1, 1, 1, 1)
        b.inputs['Emission Strength'].default_value = emission
    m.surface_render_method = 'BLENDED'
    return m


def make_lids(side, rim, c, r, rest, model, cfg):
    """What sits between the skin's cut edge and the eyeball: the lid's edge (dark lash line above, moist
    pink below), and two see-through layers just over the ball that do not turn with it: the shadow the
    upper lid throws, and one catchlight."""
    P = np.array(rim['loop'])
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[P, P[:1]], axis=0), axis=1))]
    t = np.linspace(0, d[-1], 160, endpoint=False)
    P = np.stack([np.interp(t, d, np.r_[P[:, a], P[:1, a]]) for a in range(3)], 1)
    c = np.asarray(c, float)
    mid = P.mean(0)
    n = len(P)
    ca, cb = (np.array(q) for q in rim['corners'])
    axis = (cb - ca) / np.linalg.norm(cb - ca)
    up = np.array([-axis[1], axis[0]])
    up = up if up[1] > 0 else -up
    height = (P[:, :2] - ca) @ up
    top = np.clip(height / max(np.abs(height).max(), 1e-6) * 2.2, -1, 1)         # +1 upper lid, -1 lower, 0 corners

    def on_ball(p, lift):
        v = p - c
        return c + v / np.linalg.norm(v, axis=1, keepdims=True) * (r + lift)
    toward = mid - P
    toward[:, 2] = 0
    dist = np.linalg.norm(toward, axis=1, keepdims=True)
    toward = toward / np.maximum(dist, 1e-9)
    q = on_ball(P + toward * .0004, -.0004)
    m1 = P * .6 + q * .4 + toward * .0005
    path = os.path.join(model.dir, 'khang', 'lid.png')
    s = np.linspace(-1, 1, 64)[None, :, None]
    lash, pink = np.array(cfg.get('lashColor', [30, 17, 13.])), np.array(cfg.get('waterline', [176, 98, 84.]))
    k = np.clip((s + .15) / .5, 0, 1)
    Image.fromarray(np.broadcast_to(pink * (1 - k) + lash * k, (8, 64, 3)).astype(np.uint8)).save(path)
    mat = bpy.data.materials.get('lid') or material('lid', image=path, roughness=.35)
    lids = strip(f'lid-{side}', [P, m1, q], model, mat, lambda a, i: ((top[i] + 1) / 2 * .96 + .02, .5))

    # the lid's shadow on the ball: strongest right under the upper lid
    sh = os.path.join(model.dir, 'khang', 'lidshade.png')
    v, u = np.mgrid[0:64, 0:64] / 63.0                       # v: 0 at the far edge, 1 at the lid; u: lower..upper
    al = v ** 1.5 * (.20 + .62 * np.clip((u - .45) / .4, 0, 1))
    Image.fromarray(np.dstack([np.broadcast_to([44, 22, 18], (64, 64, 3)), al[::-1] * 255]).astype(np.uint8), 'RGBA').save(sh)
    smat = bpy.data.materials.get('shade') or see_through('shade', sh)
    wide = (.005 + .012 * np.clip(top, 0, 1))[:, None]
    wide = np.minimum(wide, dist * .55)
    rings = [on_ball(P + toward * (.0004 + wide * f), .0006) for f in (0, .25, .5, .75, 1)]
    nrm = [(x - c) / np.linalg.norm(x - c, axis=1, keepdims=True) for x in rings]
    shade = strip(f'shade-{side}', rings, model, smat, lambda a, i: ((top[i] + 1) / 2 * .96 + .02, .98 - a / 4 * .96), nrm)

    # the catchlight: a small soft window above the pupil, on the key light's side, fixed to the head
    gl = os.path.join(model.dir, 'khang', 'glint.png')
    yy, xx = np.mgrid[-1:1:64j, -1:1:64j]
    a = np.clip((1 - np.hypot(xx, yy)) / .30, 0, 1)
    Image.fromarray(np.dstack([np.full((64, 64, 3), 255.0), a * 235]).astype(np.uint8), 'RGBA').save(gl)
    gmat = bpy.data.materials.get('glint') or see_through('glint', gl, .9)
    off = np.array(cfg.get('glint', {}).get('offset', [.010, .012]))
    size = cfg.get('glint', {}).get('size', .0058)
    front = c + np.asarray(rest) * r
    ang = np.linspace(0, 2 * math.pi, 24, endpoint=False)
    ring = on_ball(np.c_[front[0] + off[0] + size * np.cos(ang), front[1] + off[1] + size * 1.15 * np.sin(ang), np.full(24, front[2])], .0012)
    dot = on_ball(np.array([[front[0] + off[0], front[1] + off[1], front[2]]] * 24), .0012)
    glint = strip(f'glint-{side}', [ring, dot], model, gmat,
                  lambda a, i: (.5 + .49 * math.cos(ang[i]) * (1 - a), .5 + .49 * math.sin(ang[i]) * (1 - a)))
    return lids, [shade, glint]


def make_eyes(body, model, cfg, cfg_dir, size):
    """Fit an eyeball to each opening's rim (the lids wrap the ball the way real lids do), push it
    back just enough to stay under the skin outside the opening, turn it so the iris rests where the
    painting had it, and line the opening with a dark pocket."""
    meta = json.load(open(os.path.join(cfg_dir, cfg['mask'] + '.json'), encoding='utf-8'))
    rims = meta.get('rims')                    # refine.py cut real openings: the lids get a real edge too
    cut_openings(body, model, cfg, cfg_dir, size, alpha_cut=not rims)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    tree = BVHTree.FromBMesh(bm)
    mask = np.asarray(Image.open(os.path.join(cfg_dir, cfg['mask'] + '.png'))) > 127
    if mask.ndim == 3:
        mask = mask[..., 0]
    W, H, h, ty = meta['W'], meta['H'], meta['h'], meta['ty']
    upp = h / H
    Minv = model.M.inverted()
    clear = cfg.get('clearance', 0.0015)
    rmin, rmax = cfg.get('radiusRange', [0.07, 0.2])

    def surface_z(x, y):
        hit = tree.ray_cast(model.M @ gl2bl(Vector((x, y, 2.0))), gl2bl(Vector((0, 0, -1))))
        return bl2gl(Minv @ hit[0]).z if hit[0] is not None else None

    def in_mask(x, y):
        px, py = int(W / 2 + x / upp), int(H / 2 - (y - ty) / upp)
        return 0 <= px < W and 0 <= py < H and mask[py, px]

    fits = []
    for e in meta['eyes']:
        side = 'L' if e['cx'] < 0 else 'R'
        outline = opening_outline(mask, meta, e['cx'], e['cy'])
        rim = []
        for x, y in outline:
            dx, dy = x - e['cx'], y - e['cy']
            L = math.hypot(dx, dy) or 1.0
            zs = surface_z(x + dx / L * 0.002, y + dy / L * 0.002)
            if zs is not None:
                rim.append((x, y, zs))
        c, r = fit_sphere(np.array(rim))
        if cfg.get('fit', 'rim') != 'rim' or not (rmin <= r <= rmax):
            print(f'  eye-{side}: rim fit gave r {r:.3f}, using the fixed radius instead')
            r = cfg['radius']
            zs0 = surface_z(e['cx'], e['cy'])
            c = np.array([e['cx'], e['cy'], zs0 - r])
        # keep the ball under the skin everywhere outside the opening
        push, bind = 0.0, None
        for dy in np.arange(-r, r, 0.004):
            for dx in np.arange(-r, r, 0.004):
                if dx * dx + dy * dy >= r * r:
                    continue
                x, y = c[0] + dx, c[1] + dy
                if in_mask(x, y):
                    continue
                zs = surface_z(x, y)
                if zs is None or zs < c[2]:
                    continue
                v = c[2] + math.sqrt(r * r - dx * dx - dy * dy) - (zs - clear)
                if v > push:
                    push, bind = v, (round(x, 3), round(y, 3), round(zs, 3))
        c = c - np.array([0, 0, push])
        gaps = []
        for x, y, zs in rim:
            q = r * r - (x - c[0]) ** 2 - (y - c[1]) ** 2
            gaps.append(zs - (c[2] + math.sqrt(q)) if q > 0 else 0.05)
        print(f'  eye-{side}: ball r {r:.3f} at {tuple(round(float(v), 3) for v in c)}, pushed back {push:.4f} '
              f'by skin at {bind}; rim gap mean {np.mean(gaps):.4f} max {np.max(gaps):.4f}')
        # rest gaze: through the painted iris
        ix, iy = e.get('iris', (e['cx'], e['cy']))
        q = r * r - (ix - c[0]) ** 2 - (iy - c[1]) ** 2
        rest = np.array([ix - c[0], iy - c[1], math.sqrt(max(q, 1e-9))]) if cfg.get('gaze', 'painted') == 'painted' else np.array([0, 0, 1.0])
        fits.append((side, e, outline, c, r, rest / np.linalg.norm(rest)))

    r_tex = float(np.mean([f[4] for f in fits]))
    tex_path = os.path.join(cfg_dir, 'eye.png')
    eye_texture(tex_path, cfg['iris'] / r_tex, cfg['pupil'] / r_tex, cfg['colors'])
    eye_mat = material('eye', image=tex_path, roughness=cfg.get('roughness', 0.18), coat=0.6)
    left_mat, left = None, cfg.get('left')     # his left eye (the viewer's right) can carry one of his star designs
    if left:
        from marks import EYES, eye_design
        out, glow = (os.path.join(cfg_dir, f'eye-left{x}.png') for x in ('', '-glow'))
        lit = eye_design(left['style'], tex_path, out, glow, cfg['iris'] / r_tex)
        left_mat = material('eye-left', image=out, roughness=cfg.get('roughness', 0.18), coat=0.6, glow=glow if lit else None)
        print(f"  left eye: {left['style']}")
    socket_mat = material('socket', color=tuple(cfg.get('pocketColor', (0.03, 0.013, 0.01))) + (1,), roughness=1.0)
    made = []
    s = model.s
    for side, e, outline, c, r, rest in fits:
        centre = model.M @ gl2bl(Vector(c))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=r * s, location=(0, 0, 0))
        ball = bpy.context.active_object
        ball.name = ball.data.name = f'eye-{side}'
        uv_by_gaze(ball, gl2bl(Vector(rest)))
        ball.data.materials.append(left_mat if left_mat and side == 'R' else eye_mat)
        for p in ball.data.polygons:
            p.use_smooth = True
        ball.location = centre
        if rims:
            i = min(range(len(rims)), key=lambda k: abs(np.mean([p[0] for p in rims[k]['loop']]) - e['cx']))
            joined, loose = make_lids(side, rims[i], c, r, rest, model, cfg)
            if left_mat and side == 'R' and 'ball' in EYES[left['style']]:
                bpy.data.objects.remove(loose.pop(), do_unlink=True)      # the star is the light in this eye: no catchlight over it
            made.append((ball, joined, loose))
        else:
            made.append((ball, make_pocket(f'socket-{side}', outline, (e['cx'], e['cy']), c, surface_z, model, socket_mat), []))
    bm.free()
    return made
