"""Fine hair for the generated bust. The shape of every lock stays; its painted surface is replaced.

1. flow(): which way the hair runs on each face, from the shape of the locks (a lock bends across, not
   along) and from the direction of the painted streaks;
2. comb(): two repeating coordinates on the surface, one across the strands and one along them;
3. strands(): thousands of single strands drawn in those coordinates, so they follow every lock and run
   on across texture seams. The highlights stay where they were painted, but are made of strands;
4. detail(): bakes colour and a matching relief into a texture of the hair's own (slot 4).
"""
import math

import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.sparse import coo_matrix, diags
from scipy.sparse.csgraph import connected_components
from scipy.sparse.linalg import splu

import meshkit as mk

SIZE = 4096
CROWN = np.array([.13, .74, .0])            # the whorl on top, where the hair starts from
DARK = np.array([21, 18, 18.])
LIGHT = np.array([209, 177, 144.])


def ramp(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hair_points(M, col, base_hair):
    """Hair vertices: the dark ones, plus the pale streaks and skin-tinted tips the colour test alone misses."""
    x, y, z = np.abs(M.V[:, 0]), M.V[:, 1], M.V[:, 2]
    mx, sat = col.max(1), col[:, 0] - col[:, 2]
    zone = (y > -.13) & ~((z > .3) & (y < .43) & (x < .27))
    h = base_hair | (zone & (sat < 56) & (mx < 236) & (y > .10))
    A = mk.adjacency(M.F, len(M.V))
    d = np.maximum(np.asarray(A.sum(1)).ravel(), 1)
    for _ in range(3):                       # a point mostly surrounded by hair is hair
        share = (A @ h.astype(float)) / d
        h = zone & ((h & (share > .22)) | (share > .60))
    # skin colour that is cut off from the face is a tip or a patch inside the hair, and the other way round
    for flip, limit in ((False, 420), (True, 60)):
        i = np.where((h if flip else ~h) & (y > .05))[0]
        _, lab = connected_components(A[i][:, i], directed=False)
        small = i[np.bincount(lab)[lab] < limit]
        h[small[zone[small]]] = not flip
    return h


def pairs(F):
    """Neighbouring faces: (a, b) for each shared edge, and the edge's two points."""
    E, FE = mk.edges_of(F)
    o = np.argsort(FE.ravel(), kind='stable')
    e, f = FE.ravel()[o], np.repeat(np.arange(len(F)), 3)[o]
    s = e[1:] == e[:-1]
    return f[:-1][s], f[1:][s], E[e[:-1][s]]


def flow(V, N, F, lum):
    """Unit direction of the strands on each face, root to tip."""
    n, area = mk.face_normals(V, F)
    P = V[F]
    ex = P[:, 1] - P[:, 0]
    ex /= np.maximum(np.linalg.norm(ex, axis=1, keepdims=True), 1e-12)
    ey = np.cross(n, ex)
    B = np.stack([ex, ey], 2)                                       # (m,3,2) face basis
    q = np.einsum('mij,mkj->mki', B.transpose(0, 2, 1), P - P[:, :1])        # corners in 2D
    D = np.stack([q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]], 2)
    det = D[:, 0, 0] * D[:, 1, 1] - D[:, 0, 1] * D[:, 1, 0]
    ok = np.abs(det) > 1e-11
    Di = np.zeros_like(D)
    Di[ok] = np.linalg.inv(D[ok])
    Nf = N[F]
    dn = np.stack([Nf[:, 1] - Nf[:, 0], Nf[:, 2] - Nf[:, 0]], 2)
    W = np.einsum('mji,mjk,mkl->mil', B, dn, Di)                    # how the normal turns
    C = np.einsum('mki,mkj->mij', W, W)
    g = np.einsum('mk,mkl->ml', np.stack([lum[:, 1] - lum[:, 0], lum[:, 2] - lum[:, 0]], 1), Di)
    G = np.einsum('mi,mj->mij', g, g)

    def norm(T):
        t = T[:, 0, 0] + T[:, 1, 1]
        return T / (t + np.median(t[ok]) + 1e-12)[:, None, None]
    T = np.einsum('mij,mjk,mlk->mil', B, norm(C) + .9 * norm(G), B)
    a, b, _ = pairs(F)
    w = np.clip((n[a] * n[b]).sum(1), 0, 1) ** 4 + 1e-4
    m = len(F)
    A = coo_matrix((np.r_[w, w], (np.r_[a, b], np.r_[b, a])), shape=(m, m)).tocsr()
    deg = np.asarray(A.sum(1)).ravel()[:, None]
    T = (T * area[:, None, None] / np.median(area)).reshape(m, 9)
    for _ in range(10):
        T = (T + A @ T) / (1 + deg)
    T2 = np.einsum('mji,mjk,mkl->mil', B, T.reshape(m, 3, 3), B)
    ang = .5 * np.arctan2(2 * T2[:, 0, 1], T2[:, 0, 0] - T2[:, 1, 1]) + math.pi / 2       # least change = along
    d = np.einsum('mij,mj->mi', B, np.stack([np.cos(ang), np.sin(ang)], 1))
    c = P.mean(1)
    out = c - CROWN
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    out[:, 1] -= .55
    d *= np.where((d * out).sum(1, keepdims=True) < 0, -1, 1)
    for k in range(60):                                             # neighbours agree on which end is the tip
        s = np.zeros(m)
        dot = (d[a] * d[b]).sum(1) * w
        np.add.at(s, a, dot)
        np.add.at(s, b, dot)
        bad = s < 0
        if not bad.any():
            break
        d[bad & (np.random.default_rng(k).random(m) < .6)] *= -1
    for _ in range(8):
        d = d + (A @ d) / np.maximum(deg, 1e-6) * .9
        d -= n * (d * n).sum(1, keepdims=True)
        d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-9)
    return d, n, area


PU, PV = .0576, .84                          # the comb repeats after this far across and along (model units)


def comb(V, F, d, n, area):
    """Coordinates across and along the strands at each face corner, each known up to a whole period: a lock
    is a closed tube, so no single flat map can go round it, but a repeating one can (stripe patterns:
    a phase per point, as smooth as the flow allows)."""
    m = len(F)
    ids, w = np.unique(F, return_inverse=True)
    w = w.reshape(m, 3)
    k = len(ids)
    P = V[F]
    across = np.cross(n, d)
    out, fit = [], []
    I, J = np.concatenate([w[:, a] for a in (0, 1, 2)]), np.concatenate([w[:, a] for a in (1, 2, 0)])
    ed = np.concatenate([P[:, b] - P[:, a] for a, b in ((0, 1), (1, 2), (2, 0))])
    for want, period in ((across, PU), (d, PV)):
        om = (ed * np.tile(want, (3, 1))).sum(1) * 2 * math.pi / period
        g = np.tile(np.sqrt(np.maximum(area, 1e-12)), 3) / np.sqrt(np.median(area))
        # energy: sum g |x_j - e^{i om} x_i|^2
        H = coo_matrix((np.r_[g, g, -g * np.exp(-1j * om), -g * np.exp(1j * om)], (np.r_[I, J, I, J], np.r_[I, J, J, I])), shape=(k, k)).tocsc()
        lu = splu((H + diags(np.full(k, .004 * g.mean()))).tocsc())
        x = np.exp(1j * np.random.default_rng(2).random(k) * 6.283)
        for _ in range(28):                            # smooth, then back to unit length, until the phases agree
            x = lu.solve(x)
            x /= np.maximum(np.abs(x), 1e-300)
        a = np.angle(x)[w]
        t = np.stack([((P[:, j] - P[:, 0]) * want).sum(1) for j in (0, 1, 2)], 1)
        wrap = (a - a[:, :1] - t * 2 * math.pi / period + math.pi) % (2 * math.pi) - math.pi
        out.append((a[:, :1] + wrap) * period / (2 * math.pi) + t)
        fit.append(np.average(np.abs(wrap).max(1) * period / (2 * math.pi) < .004 * (1 if period == PU else 12), weights=area))
    print(f'  hair: {m} faces combed; strands run true on {fit[0]:.0%} of the surface (along: {fit[1]:.0%})')
    return out[0], out[1], across


# ---------------------------------------------------------------- strands

def rnd(ix, iy, seed):
    """A fixed random number 0..1 for each lattice cell."""
    h = (ix.astype(np.int64) * 374761393 + iy.astype(np.int64) * 668265263 + seed * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1103515245) & 0xFFFFFFFF
    h = ((h ^ (h >> 16)) * 2246822519) & 0xFFFFFFFF
    return ((h ^ (h >> 15)) & 0xFFFFFF).astype(np.float32) / 0xFFFFFF


TABLES = {}


def noise(u, v, nu, nv, seed):
    """Smooth noise with nu cells per period across and nv along (it repeats with the comb), and its slope
    in cells across."""
    t = TABLES.get((nu, nv, seed))
    if t is None:                                    # the comb repeats, so a small table of random numbers holds it all
        i, j = np.meshgrid(np.arange(nu + 1) % nu, np.arange(nv + 1) % nv, indexing='ij')
        t = TABLES[(nu, nv, seed)] = rnd(i, j, seed).astype(np.float32)
    u, v = (u * (nu / PU)).astype(np.float32), (v * (nv / PV)).astype(np.float32)
    iu, iv = np.floor(u), np.floor(v)
    fu, fv = u - iu, v - iv
    k = (iu.astype(np.int32) % nu) * (nv + 1) + iv.astype(np.int32) % nv
    t = t.ravel()
    a, b, c, d = t[k], t[k + nv + 1], t[k + 1], t[k + nv + 2]
    su, sv = fu * fu * (3 - 2 * fu), fv * fv * (3 - 2 * fv)
    lo, hi = a + (c - a) * sv, b + (d - b) * sv
    return lo + (hi - lo) * su, (hi - lo) * 6 * fu * (1 - fu)


def _rank():
    g = np.random.default_rng(5)
    u, v = g.random(400000) * PU, g.random(400000) * PV
    x = np.sort(.22 * noise(u, v, 6, 3, 7)[0] + .40 * noise(u, v, 16, 5, 8)[0] + .26 * noise(u, v, 34, 8, 9)[0] + .12 * noise(u, v, 48, 12, 10)[0])[::400]
    return x, np.linspace(0, 1, len(x))


RANK = _rank()


def strands(u, v, tone):
    """Colour and relief slope for points at (across u, along v), with tone 0 dark .. 1 light."""
    # strands wander a little and group into thin wisps
    wob, _ = noise(u, v, 2, 12, 11)
    u = u + (wob - .5) * .0060
    wisp, dw = noise(u, v, 6, 3, 7)
    mid, dm = noise(u, v, 16, 5, 8)
    fine, df = noise(u, v, 34, 8, 9)
    single, dh = noise(u, v, 48, 12, 10)
    # a strand is light where its own number falls under the tone painted there: highlights made of strands
    # (its rank among all strands, so as much hair turns light as was painted light)
    pick = np.interp(.22 * wisp + .40 * mid + .26 * fine + .12 * single, *RANK)
    light = ramp(tone - pick, -.05, .09)
    body = .50 + .55 * mid + .62 * (fine - .5) + .50 * (single - .5)               # lighter and darker single strands
    gap = ramp(mid * .55 + wisp * .45, .16, .40)                                      # shadow between wisps
    dark = DARK * (body * (.45 + .55 * gap))[:, None] * 1.12 + np.array([19, 16, 15.]) * (ramp(.6 * fine + .4 * single, .58, .86) * gap)[:, None]
    # inside a highlight the strands differ too: numbers of their own, or a light patch would be one flat tone
    a, da = noise(u, v, 34, 7, 41)
    b, db = noise(u, v, 48, 10, 42)
    c, _ = noise(u, v, 14, 4, 43)
    pale = LIGHT * np.clip((.34 + .95 * a) * (.62 + .50 * b) * (.80 + .36 * c) + .10, .13, 1.16)[:, None]
    warm = (noise(u, v, 5, 2, 23)[0] - .5)[:, None] * np.array([10, 1, -11.])
    col = dark * (1 - light)[:, None] + (pale + warm) * light[:, None]
    slope = dw * 1.0 + dm * 1.25 + df * 1.05 + dh * .65
    slope = slope + (da * 1.3 + db * .8) * light
    return col, slope


class Tone:
    """How light the hair was painted, averaged along the strands but not across them: points on the surface
    that each know the next point up and down their strand."""
    def __init__(self, P, D, value, weight, hop=.006, levels=3):
        from scipy.spatial import cKDTree
        self.tree = cKDTree(P)
        up = self.tree.query(P + D * hop, workers=-1)[1]
        dn = self.tree.query(P - D * hop, workers=-1)[1]
        up = np.where((D * D[up]).sum(1) > .5, up, np.arange(len(P)))      # not across to another lock
        dn = np.where((D * D[dn]).sum(1) > .5, dn, np.arange(len(P)))
        x, w = value * weight, weight.astype(float)
        for _ in range(levels):                                             # each round reaches twice as far
            x, w = x + x[up] + x[dn], w + w[up] + w[dn]
            up, dn = up[up], dn[dn]
        v = (x / np.maximum(w, 1e-9)).astype(np.float32)
        near = self.tree.query(P, k=14, workers=-1)[1]                      # and evened out over a few strands' width
        for _ in range(2):
            v = v[near].mean(1)
        self.v = v

    def __call__(self, P):
        d, i = self.tree.query(P, k=3, workers=-1)
        w = 1 / (d + 3e-4) ** 2
        return (self.v[i] * w).sum(1) / w.sum(1)


# ---------------------------------------------------------------- texture room

def repack(UV, F, size, pad=2.5):
    """Give the hair's texture islands a square of their own, all at one scale (rows of boxes)."""
    k = np.round(UV * 16384).astype(np.int64)
    key = np.stack([F.ravel(), k[..., 0].ravel(), k[..., 1].ravel()], 1)
    _, w = np.unique(key, axis=0, return_inverse=True)
    w = w.reshape(-1, 3)
    e = np.r_[w[:, [0, 1]], w[:, [1, 2]]]
    n, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(w.max() + 1,) * 2), directed=False)
    isl = lab[w[:, 0]]
    ang = np.zeros(n)                                               # stand each island up along its long side
    P = UV.reshape(-1, 2)
    I = np.repeat(isl, 3)
    cnt = np.bincount(I, minlength=n)
    cen = np.stack([np.bincount(I, P[:, a], n) for a in (0, 1)], 1) / cnt[:, None]
    q = P - cen[I]
    xx, yy, xy = (np.bincount(I, v, n) for v in (q[:, 0] ** 2, q[:, 1] ** 2, q[:, 0] * q[:, 1]))
    ang = math.pi / 2 - .5 * np.arctan2(2 * xy, xx - yy)
    c, s = np.cos(ang)[I], np.sin(ang)[I]
    q = np.stack([q[:, 0] * c - q[:, 1] * s, q[:, 0] * s + q[:, 1] * c], 1)
    lo = np.stack([np.minimum.reduceat(q[np.argsort(I, kind='stable'), a], np.r_[0, np.cumsum(cnt)[:-1]]) for a in (0, 1)], 1)
    hi = np.stack([np.maximum.reduceat(q[np.argsort(I, kind='stable'), a], np.r_[0, np.cumsum(cnt)[:-1]]) for a in (0, 1)], 1)
    box = hi - lo
    order = np.argsort(-box[:, 1])

    def lay(scale):
        b = np.ceil(box * scale * size + 2 * pad)
        pos = np.zeros((n, 2))
        x = y = row = 0
        for i in order:
            if x + b[i, 0] > size:
                x, y = 0, y + row
                row = 0
            row = max(row, b[i, 1])
            pos[i] = x, y
            x += b[i, 0]
        return pos, y + row
    a, b = .3, 4.0
    for _ in range(18):
        m = (a + b) / 2
        if lay(m)[1] <= size:
            a = m
        else:
            b = m
    pos, _ = lay(a)
    out = ((q - lo[I]) * a * size + pos[I] + pad) / size
    a0 = a
    tight = blender_pack(out.reshape(-1, 3, 2), F, 2.0 / size)
    if tight is not None:
        out, grow = tight
        a *= grow
    print(f'  hair texture: {n} islands in a {size}px square of their own, {a:.2f}x finer than before')
    return out.reshape(-1, 3, 2)


def blender_pack(UV, F, margin):
    """Blender's island packer fits real shapes, not boxes. Returns the new layout and how much it grew."""
    import time

    import bmesh
    import bpy
    me = bpy.data.meshes.new('pack')
    n = len(UV)
    me.from_pydata([(0, 0, 0)] * (3 * n), [], np.arange(3 * n).reshape(-1, 3).tolist())
    g = np.random.default_rng(0).random((3 * n, 3))                 # real triangles somewhere, the packer only reads the UVs
    me.vertices.foreach_set('co', g.ravel())
    lay = me.uv_layers.new(name='UVMap')
    lay.data.foreach_set('uv', UV.astype(np.float32).ravel())
    k = np.round(UV.reshape(-1, 2) * 65536).astype(np.int64)
    key = np.c_[F.ravel(), k]
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    f2 = inv.reshape(-1, 3)
    bpy.data.meshes.remove(me)
    me = bpy.data.meshes.new('pack')                                 # weld by texture point, so islands hold together
    P3 = np.c_[UV.reshape(-1, 2)[first], np.zeros(len(first))]
    good = (f2[:, 0] != f2[:, 1]) & (f2[:, 1] != f2[:, 2]) & (f2[:, 2] != f2[:, 0])
    me.from_pydata(P3.tolist(), [], f2[good].tolist())
    lay = me.uv_layers.new(name='UVMap')
    lay.data.foreach_set('uv', P3[f2[good].ravel(), :2].astype(np.float32).ravel())
    ob = bpy.data.objects.new('pack', me)
    bpy.context.scene.collection.objects.link(ob)
    t0 = time.time()
    try:
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=margin, shape_method='CONVEX')
        bpy.ops.object.mode_set(mode='OBJECT')
        new = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers.active.data.foreach_get('uv', new)
        new = new.reshape(-1, 3, 2)
    except RuntimeError as e:
        print('  packer not available:', str(e).strip().split('\n')[0])
        bpy.data.objects.remove(ob, do_unlink=True)
        return None
    old = P3[f2[good], :2]
    size = lambda q: np.abs((q[:, 1, 0] - q[:, 0, 0]) * (q[:, 2, 1] - q[:, 0, 1]) - (q[:, 1, 1] - q[:, 0, 1]) * (q[:, 2, 0] - q[:, 0, 0])).sum()
    grow = math.sqrt(size(new) / size(old))
    bpy.data.objects.remove(ob, do_unlink=True)
    print(f'  packed in {time.time() - t0:.0f} s: {grow:.2f}x larger, {size(new) / 2:.0%} of the square used')
    if grow < 1.05 or new.min() < -1e-3 or new.max() > 1.001:
        return None
    out = UV.copy()
    out[good] = new
    out[~good] = out[~good] * 0 + new[0, :1]
    return out, grow


def detail(M, tex, base_hair, colors):
    """Replace the painted hair. Returns (colour, normal) pictures; moves the hair faces to slot 4."""
    H = hair_points(M, colors, base_hair)
    sel = np.where((H[M.F].sum(1) >= 1) & (M.mi == 0) & (M.V[M.F][..., 1].mean(1) > -.16))[0]
    F, UV0 = M.F[sel], M.UV[sel].copy()
    base = tex['base']
    s0 = base.shape[0]
    look = lambda uv: base[np.clip(((1 - uv[..., 1]) % 1 * s0).astype(int), 0, s0 - 1), np.clip((uv[..., 0] % 1 * s0).astype(int), 0, s0 - 1)]
    cen = UV0.mean(1, keepdims=True)
    lum = look(UV0 * .8 + cen * .2).mean(-1) / 255
    d, n, area = flow(M.V, M.N, F, lum)
    U, Vv, grad = comb(M.V, F, d, n, area)

    # what was painted: sample it evenly over the surface, leave out skin that bled onto the hair
    g = np.random.default_rng(1)
    f = g.choice(len(F), 2_500_000, p=area / area.sum())
    r = np.sort(g.random((len(f), 2)), 1)
    w = np.stack([r[:, 0], r[:, 1] - r[:, 0], 1 - r[:, 1]], 1)
    c = look((w[..., None] * UV0[f]).sum(1)).astype(float)
    mx, sat = c.max(1), c[:, 0] - c[:, 2]
    skin = (sat > 62) & (mx > 95)
    t = np.clip((c.mean(1) - DARK.mean() * 1.4) / (LIGHT.mean() * .92 - DARK.mean() * 1.4), 0, 1)
    tone = Tone((w[..., None] * M.V[F[f]]).sum(1), d[f], t, np.where(skin, 1e-3, 1.0))

    M.UV[sel] = UV = repack(UV0, F, SIZE)
    # each face's texture axes, to turn the relief into a normal map
    P = M.V[F]
    e1, e2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]
    d1, d2 = UV[:, 1] - UV[:, 0], UV[:, 2] - UV[:, 0]
    det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    T = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / np.where(np.abs(det) < 1e-14, 1, det)[:, None]
    T -= n * (T * n).sum(1, keepdims=True)
    T /= np.maximum(np.linalg.norm(T, axis=1, keepdims=True), 1e-12)
    Bt = np.cross(n, T) * np.where(det < 0, -1, 1)[:, None]
    gt = np.stack([(grad * T).sum(1), (grad * Bt).sum(1)], 1)
    hw = H[F].astype(float)
    used = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]).sum() / 2
    grain = math.sqrt(area.sum() / used) / SIZE                    # one texel, on the model
    one = np.ones((len(F), 3, 1))
    at = np.concatenate([U[..., None], Vv[..., None], hw[..., None], UV0, np.arange(len(F))[:, None, None] * one, M.V[F]], -1)
    img = np.zeros((SIZE, SIZE, 3), np.float32)
    nrm = np.zeros((SIZE, SIZE, 2), np.float32)
    cover = np.zeros((SIZE, SIZE), bool)
    def bake(chunk):
        rr, cc, v = chunk
        fi = np.rint(v[:, 5]).astype(int)
        u_, v_ = v[:, 0], v[:, 1]
        tn = np.clip(tone(v[:, 6:9]) * 1.45, 0, 1)
        col, slope = 0, 0
        for a in (-.375, -.125, .125, .375):                       # four looks inside each texel: strands this fine must not step
            c4, s4 = strands(u_ + a * grain, v_ + a * grain * .5, tn)
            col, slope = col + c4 / 4, slope + s4 / 4
        # at the hairline the strands thin out over the skin that was there
        k = ramp(v[:, 2] + (noise(u_, v_, 16, 14, 31)[0] - .5) * .7, .30, .62)[:, None]
        orig = look(v[:, 3:5])
        img[rr, cc] = col * k + orig * (1 - k)
        nrm[rr, cc] = gt[fi] * (slope * -.42)[:, None] * k
        cover[rr, cc] = True

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(8) as pool:                            # the pieces do not overlap by more than a gutter
        list(pool.map(bake, mk.raster_uv(UV, at, SIZE, 1.0)))
    M.mi[sel] = 4
    _, (r0, c0) = ndimage.distance_transform_edt(~cover, return_indices=True)
    img, nrm = img[r0, c0], nrm[r0, c0]
    z = 1 / np.sqrt(1 + (nrm ** 2).sum(-1))
    normal = np.dstack([nrm[..., 0] * z, nrm[..., 1] * z, z]) * 127.5 + 127.5
    normal = np.asarray(Image.fromarray(np.clip(normal + .5, 0, 255).astype(np.uint8)).resize((SIZE // 2, SIZE // 2), Image.LANCZOS)).astype(np.float32)
    return img, normal
