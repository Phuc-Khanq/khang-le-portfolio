"""The steps of refine.py that know this character: where the skin, hoodie, eyes and glasses are.
All positions are the model's own units: y up, facing +z, eyes at y 0.278, chin about y -0.1."""
import json
import math
import os

import bpy
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

import meshkit as mk

HERE = os.path.dirname(os.path.abspath(__file__))


def ramp(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def colors(M, tex):
    from refine import vertex_colors
    return vertex_colors(M, tex['base'])


def classes(M, tex):
    """What each vertex is, from its painted colour and place: hair, cloth, skin (with lips and teeth),
    the white drawstrings, and new surface that has no paint yet."""
    col, has = colors(M, tex)
    mx, mn = col.max(1), col.min(1)
    x, y, z = np.abs(M.V[:, 0]), M.V[:, 1], M.V[:, 2]
    fill = ~has
    string = has & (y < -.3) & (mn > 90) & (x < .22) & (z > .1)
    cloth = ((y < -.2) & (mx < 90) | (y < -.42)) & ~string
    hair = (mx < 95) & ~cloth & ~fill & ~string
    # brows, lashes and nostrils are dark too, but they are skin: the front of the face below the fringe
    hair &= ~((z > .3) & (y < .43) & (x < .27))
    return hair, cloth, ~hair & ~cloth & ~string, string, fill


class Eyes:
    """The painted eye openings, from the front mask: distance to the edge in model units, negative inside."""
    def __init__(self, cfg):
        base = os.path.join(HERE, 'models', cfg['eye'].get('maskSource', cfg['eye']['mask']))
        self.meta = m = json.load(open(base + '.json', encoding='utf-8'))
        a = np.asarray(Image.open(base + '.png').convert('L')) > 127
        self.upp = m['h'] / m['H']
        self.sdf = (ndimage.distance_transform_edt(~a) - ndimage.distance_transform_edt(a)) * self.upp

    def dist(self, V):
        m = self.meta
        px, py = m['W'] / 2 + V[:, 0] / self.upp, m['H'] / 2 - (V[:, 1] - m['ty']) / self.upp
        d = ndimage.map_coordinates(self.sdf, [py, px], order=1, mode='nearest')
        out = np.maximum(np.maximum(np.abs(px - m['W'] / 2) - m['W'] / 2, np.abs(py - m['H'] / 2) - m['H'] / 2), 0) * self.upp
        return np.where(V[:, 2] > .25, d + out, 1.0)


def dilate(M, mask, rings):
    A = mk.adjacency(M.F, len(M.V))
    m = mask.astype(float)
    for _ in range(rings):
        m = ((A @ m + m) > 0).astype(float)
    return m > 0


def tuck_arm_scars(M, seam):
    """Where the old arms were fused to the sideburns: pull what is left inside the new arms."""
    side = seam[(np.abs(seam[:, 0]) > .29) & (seam[:, 2] < .36) & (seam[:, 2] > .05)]
    d, _ = cKDTree(side).query(M.V)
    fill = np.zeros(len(M.V), bool)
    fill[M.F[(M.mi == 1) & (M.V[M.F][..., 2].mean(1) < .3)].ravel()] = True
    s = (fill | (d < .004)) & (np.abs(M.V[:, 0]) > .29)
    M.V[s, 1] = np.clip(M.V[s, 1], .330, .345)
    M.V[s, 0] = np.sign(M.V[s, 0]) * np.minimum(np.abs(M.V[s, 0]), .317)


def unsqueeze(M, V0, where):
    """Smoothing can squeeze a small triangle until its texture blurs into its neighbours' colours (skin
    dots on the black hoodie from afar). Where that happens the points keep only their in-and-out move."""
    a0 = mk.face_normals(V0, M.F)[1]
    safe = mk.along_normals(V0, M.V, M.F)
    back = np.zeros(len(M.V), bool)
    for _ in range(8):
        a = mk.face_normals(M.V, M.F)[1]
        bad = (a < .4 * a0) & where[M.F].any(1)
        hit = np.zeros(len(M.V), bool)
        hit[M.F[bad].ravel()] = True
        hit = dilate(M, hit, 1) & where & ~back
        if not hit.any():
            break
        back |= hit
        M.V[hit] = safe[hit]
    a = mk.face_normals(M.V, M.F)[1]
    left = (a < .2 * a0) & where[M.F].any(1)
    print(f'  hoodie: {back.sum()} points held back from sliding, {left.sum()} squeezed triangles left')


def shape(M, tex, cfg, seam):
    """Rounder skin and cloth: split long triangles along the curve their normals describe, fair the
    closed holes and the scars around them, and shade the result evenly. Hair keeps its own shape."""
    n0 = len(M.F)
    eyes = Eyes(cfg)
    scar = cKDTree(seam)

    def target(m):
        hair, cloth, skin, string, fill = classes(m, tex)
        t = np.full(len(m.V), np.inf)
        t[skin] = .013
        t[cloth] = .035
        t[eyes.dist(m.V) < .012] = .006
        only = np.ones(len(m.V), bool)
        only[m.F[m.mi == 0].ravel()] = False
        t[only] = .007
        return t

    def flat(m):                      # crisp places split straight, so their edges stay clean
        hair, cloth, skin, string, fill = classes(m, tex)
        return (eyes.dist(m.V) < .02) | string | hair | fill
    mk.refine(M, target, flat=flat)

    V0 = M.V.copy()
    # closed holes, and the skin within a finger of the old frame's joints: one smooth sheet
    free = np.ones(len(M.V), bool)
    free[M.F[M.mi == 0].ravel()] = False
    d, _ = scar.query(M.V)
    hair, cloth, skin, string, fill = classes(M, tex)
    front = (M.V[:, 2] > .33) & (np.abs(M.V[:, 0]) < .27)
    free |= front & (d < .013) & (eyes.dist(M.V) > .012)
    fair(M, free)
    from refine import patch_uv
    M.UV[M.mi == 1] = patch_uv(M.V[M.F[M.mi == 1]])

    # iron the broad areas (forehead, cheeks, jaw, neck, cloth); eyes, nose, mouth and ears keep their shape
    x, y, z = np.abs(M.V[:, 0]), M.V[:, 1], M.V[:, 2]
    keep = np.maximum.reduce([
        1 - ramp(eyes.dist(M.V), .012, .035),
        1 - ramp(np.maximum(np.hypot(x / 1.15, (y - .125) / 1.0), np.where(z > .3, 0, 9)), .075, .105),       # nose
        1 - ramp(np.hypot(x / 1.75, y - .045 - x * .35) + np.where(z > .22, 0, 9), .075, .115),               # mouth
        ramp(x, .272, .285) * (y > .03) * (y < .385) * (z < .15)])                                                        # ears
    w = np.where(skin | fill, 1 - keep, np.where(cloth, 1.0, 0.0))
    w[dilate(M, string, 2)] = 0
    w[dilate(M, hair & (y > -.15), 1)] = 0
    temple = skin & (x > .19) & (z > .16) & (z < .41) & (y > .385) & (y < .60) & ~dilate(M, hair, 2)
    temple &= ~dilate(M, colors(M, tex)[0].max(1) < 150, 3)      # not the brow's tail: its paint must stay put
    fair(M, temple)                                              # folds left at the hairline
    pads = skin & (z > .33) & (x > .010) & (x < .108) & (y > .168) & (y < .275) & (d < .046) & (eyes.dist(M.V) > .02)
    fair(M, pads)                                                # dents from the nose pads
    keep *= 1 - ramp(x, .082, .095) * ramp(y - x * .25, .062, .076) * (y < .15) * (z > .25)     # crumpled fold beside the nostril
    w = np.where(skin | fill, np.maximum(w, 1 - keep), w)
    near = front & (d < .045) & (eyes.dist(M.V) > .02)          # the crease the nose pads pressed in
    w[near] = np.maximum(w[near], ramp(.045 - d[near], 0, .02))
    M.V = mk.smooth(M.V, M.F, w, rounds=26,
                    slide=np.where(cloth, 1.0, np.where(skin | fill, (1 - ramp(y, .20, .26)) * (1 - keep) ** 2, 0)))
    # leftovers: slivers folded against the surface around them
    lips = (z > .25) & (x < .18) & (y < .084) & (y > -.06 + (x / .163) ** 2 * .115)
    nostril = (z > .4) & (x < .07) & (y < .115) & (y > .06)
    for _ in range(3):
        A = mk.adjacency(M.F, len(M.V))
        broad = mk.vertex_normals(M.V, M.F)
        for _ in range(7):
            broad = A @ broad + broad
            broad /= np.maximum(np.linalg.norm(broad, axis=1), 1e-9)[:, None]
        fn, _ = mk.face_normals(M.V, M.F)
        fold = (fn[:, None] * broad[M.F]).sum(-1).min(1) < .3
        hit = np.zeros(len(M.V), bool)
        hit[M.F[fold].ravel()] = True
        hit &= (skin & (eyes.dist(M.V) > .012) & ~lips & ~nostril & (x < .272) & (z > .1) | cloth & (z > .2) & (y < -.42)) & ~string
        if not hit.any():
            break
        fair(M, dilate(M, hit, 2) & ~hair & ~string & (eyes.dist(M.V) > .008))
    unsqueeze(M, V0, cloth)
    old_cord = dilate(M, string & (y < -.40), 1) & (y < -.40) & (np.abs(x - .126) < .019)   # the old strings sink; new ones lie over them
    M.V[old_cord] -= M.N[old_cord] * .011
    vn = mk.vertex_normals(M.V, M.F)
    k = np.where(near, 0, keep)[:, None]                 # crisp features keep the original's own shading
    mix = vn * (1 - k) + M.N * k
    M.N[~hair] = (mix / np.maximum(np.linalg.norm(mix, axis=1), 1e-9)[:, None])[~hair]
    # broad skin shades as one soft form: what is left of small creases must not catch the light
    s = np.where((skin | fill) & ~hair)[0]
    A = mk.adjacency(M.F, len(M.V))[s][:, s]
    soft = M.N[s]
    for _ in range(14):
        soft = A @ soft + soft
        soft /= np.maximum(np.linalg.norm(soft, axis=1), 1e-9)[:, None]
    q = np.where(near, 1, 1 - keep)[s, None]
    soft = soft * q + M.N[s] * (1 - q)
    M.N[s] = soft / np.maximum(np.linalg.norm(soft, axis=1), 1e-9)[:, None]
    tuck_arm_scars(M, seam)
    lower_body(M, tex)
    print(f'  shape: {n0} -> {len(M.F)} triangles; skin {skin.sum()}, cloth {cloth.sum()}, hair {hair.sum()} points')


def fair(M, free, slide=True):
    """Re-lay the free points as a smooth sheet that carries on the slope around them. slide=False keeps
    painted detail in place (the points only move in and out)."""
    fsel = dilate(M, free, 4)[M.F].any(1)
    ids, inv = np.unique(M.F[fsel], return_inverse=True)
    F = inv.reshape(-1, 3)
    new = mk.harmonic(F, len(ids), M.V[ids], free[ids], power=2)
    M.V[ids] = new if slide else mk.along_normals(M.V[ids], new, F)


def lower_body(M, tex, at=-.915, length=1.0):
    """The generated bust stops at the chest. Trim its ragged bottom level, then carry the hoodie on down,
    past the bottom of every screen: each point of the edge leaves in the direction the cloth already has
    there, turns straight down, and the folds go on. The new cloth has its own texture (slot 3)."""
    for _ in range(3):                                  # split every edge that crosses, exactly at the cut
        E, FE = mk.edges_of(M.F)
        h = M.V[:, 1] - at
        h[np.abs(h) < 1e-6] = 0
        cross = h[E[:, 0]] * h[E[:, 1]] < 0
        if not cross.any():
            break
        a, b = E[cross].T
        t = h[a] / (h[a] - h[b])
        _, new = mk.split_edges(M, E, FE, cross, curved=False)
        M.V[new] = M.V[a] + (M.V[b] - M.V[a]) * t[:, None]
    M.keep((M.V[M.F][..., 1] >= at - 1e-5).all(1))
    loops = [np.array(l) for l in mk.boundary_loops(M.F) if len(l) > 20 and np.abs(M.V[l][:, 1] - at).max() < 1e-4]
    L = max(loops, key=lambda l: np.ptp(M.V[l][:, 0]))
    m, n = len(L), 220
    p = M.V[L]
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[p, p[:1]], axis=0), axis=1))]
    arc, total = d[:-1] / d[-1], d[-1]
    u = np.arange(n) / n

    def around(v, sigma):                              # values on the edge -> n even steps, smoothed along it
        k = 2000
        g = np.stack([np.interp(np.arange(k) / k, np.r_[arc, 1], np.r_[c, c[:1]]) for c in v.T], 1)
        g = ndimage.gaussian_filter1d(g, sigma / total * k, axis=0, mode='wrap')
        return np.stack([np.interp(u, np.arange(k + 1) / k, np.r_[c, c[:1]]) for c in g.T], 1)
    # the way the cloth runs downward at the edge
    nrm = mk.vertex_normals(M.V, M.F)[L]
    down = np.array([0, -1., 0]) - nrm * (-nrm[:, 1:2])
    lean = down[:, [0, 2]] / np.maximum(-down[:, 1:2], .35)
    lean = np.clip(around(lean, .05), -.9, .9)
    edge = around(p[:, [0, 2]], .004)
    soft = around(p[:, [0, 2]], .016)
    # the creases between arms and chest, front and back: where the edge dips in most from its broad outline
    wide = around(p[:, [0, 2]], .16)
    dip = np.linalg.norm(edge - edge.mean(0), axis=1) - np.linalg.norm(wide - edge.mean(0), axis=1)
    creases = []
    for sx in (-1, 1):
        for sz in (-1, 1):
            zc = edge[:, 1].mean()
            zone = np.where((edge[:, 0] * sx > .42) & (edge[:, 0] * sx < .74) & ((edge[:, 1] - zc) * sz > .08))[0]
            if len(zone):
                creases.append(zone[dip[zone].argmin()])
    away = np.min([np.minimum(np.abs(u - u[c]), 1 - np.abs(u - u[c])) for c in creases], axis=0) * total if creases else np.full(n, 9.0)
    crease = np.exp(-(away / .045) ** 2)
    mid = p[:, [0, 2]].mean(0)
    drop = np.r_[.012, np.linspace(.035, length, 27)]
    rng = np.random.default_rng(518)
    waves = [(f, rng.uniform(0, 6.28), rng.uniform(-2.5, 2.5), rng.uniform(.4, 1) / math.sqrt(f), *rng.uniform(0, 6.28, 2)) for f in (3, 5, 7, 8, 11, 13, 17)]
    rings = []
    for s in drop:
        k = ramp(s, .0, .45)
        xz = edge * (1 - k) + soft * k + lean * .11 * (1 - math.exp(-s / .11))
        xz = mid + (xz - mid) * (1 - .05 * ramp(s, .15, 1.0))                     # the body narrows a little toward the waist
        tan = np.roll(xz, -1, 0) - np.roll(xz, 1, 0)
        out = np.stack([tan[:, 1], -tan[:, 0]], 1) / np.maximum(np.linalg.norm(tan, axis=1), 1e-9)[:, None]
        if ((xz - mid) * out).sum() < 0:
            out = -out
        fold = sum(w * (.62 + .38 * math.sin(4.3 * s + p2)) * np.sin(f * 2 * math.pi * u + ph + sl * s + 1.3 * math.sin(3.4 * s + p3))
                   for f, ph, sl, w, p2, p3 in waves)
        xz = xz + out * (fold * .0125 * ramp(s, .02, .34) - crease * .040 * ramp(s, .0, .42))[:, None]
        rings.append(np.c_[xz[:, 0], np.full(n, at - s), xz[:, 1]])
    k0 = len(M.V)
    V = np.concatenate(rings)
    R = len(rings)
    # the first band joins the old edge's many points to the even ring below
    tri, uv = [], []
    vv = lambda s: 1 - (.01 + .98 * s / length)
    i = j = 0
    while i < m or j < n:
        ua = arc[i] if i < m else 1.0
        if j >= n or (i < m and (arc[i + 1] if i + 1 < m else 1.0) <= (j + 1) / n):
            un = arc[i + 1] if i + 1 < m else 1.0
            tri.append((L[(i + 1) % m], L[i], k0 + j % n)); uv.append(((un, vv(0)), (ua, vv(0)), (j / n, vv(drop[0]))))
            i += 1
        else:
            tri.append((L[i % m], k0 + j % n, k0 + (j + 1) % n)); uv.append(((ua, vv(0)), (j / n, vv(drop[0])), ((j + 1) / n, vv(drop[0]))))
            j += 1
    q = np.arange(n)
    F, U = [np.array(tri)], [np.array(uv)]
    for r in range(R - 1):
        a, b = k0 + r * n + q, k0 + r * n + (q + 1) % n
        c, e = a + n, b + n
        va, vb = np.full(n, vv(drop[r])), np.full(n, vv(drop[r + 1]))
        F += [np.c_[b, a, c], np.c_[b, c, e]]
        A, B, C, E2 = (np.c_[x, y] for x, y in ((q / n, va), ((q + 1) / n, va), (q / n, vb), ((q + 1) / n, vb)))
        U += [np.stack([B, A, C], 1), np.stack([B, C, E2], 1)]
    base = k0 + (R - 1) * n
    F.append(np.c_[base + (q + 1) % n, base + q, np.full(n, k0 + R * n)])         # closed at the bottom, never seen
    U.append(np.tile([.5, .005], (n, 3, 1)))
    F, U = np.concatenate(F), np.concatenate(U)
    # its colour starts as the hoodie's own along the edge and settles to the hoodie's middle tone
    from refine import vertex_colors
    col = around(vertex_colors(M, tex['base'])[0][L], .03)
    M.V = np.r_[M.V, V, V[-n:].mean(0)[None]]
    M.N = np.r_[M.N, np.zeros((R * n + 1, 3))]
    M.F, M.UV, M.mi = np.r_[M.F, F], np.r_[M.UV, U], np.r_[M.mi, np.full(len(F), 3)]
    # blend the join: even out shape and shading across a hand's width either side of it
    d = np.abs(M.V[:, 1] - at)
    M.V = mk.smooth(M.V, M.F, np.where(d < .22, 1 - ramp(d, .04, .22), 0), rounds=32, slide=np.ones(len(M.V)))
    vn = mk.vertex_normals(M.V, M.F)
    q = np.where(np.arange(len(M.V)) >= k0, 1.0, 1 - ramp(d, .06, .22))[:, None]
    M.N = M.N * (1 - q) + vn * q
    cloth = M.V[:, 1] < -.47
    s = np.where(cloth)[0]
    A = mk.adjacency(M.F, len(M.V))[s][:, s]
    N = M.N[s]
    for _ in range(10):                                 # small dents in the cloth must not catch the light
        N = A @ N + N
        N /= np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
    cord = (np.abs(np.abs(M.V[s, 0]) - .126) < .024) & (M.V[s, 1] > -.70) & (M.V[s, 2] > .1)
    q = (ramp(-M.V[s, 1], .47, .56) * ~cord)[:, None]
    N = M.N[s] * (1 - q) + N * q
    M.N[s] = N / np.maximum(np.linalg.norm(N, axis=1), 1e-9)[:, None]
    W, H = 1024, 256
    c = np.stack([np.interp(np.arange(W) / W, np.r_[u, 1], np.r_[x, x[:1]]) for x in col.T], 1)
    k = ramp(np.linspace(0, length, H), .02, .5)[:, None, None]
    tex['low'] = (c[None] * (1 - k) + np.median(col, axis=0) * k).astype(np.float32)
    print(f'  hoodie carried on {length} down from y {at}: edge of {m} points, {len(F)} triangles, colour {np.median(col, axis=0).round()}')


def lid_outline(eyes, e):
    """One eye's painted opening as a clean almond: two smooth lids that meet in crisp corners."""
    m = eyes.meta
    near = np.zeros_like(eyes.sdf)
    cx = m['W'] / 2 + e['cx'] / eyes.upp
    x0, x1 = int(max(0, cx - .11 / eyes.upp)), int(min(m['W'], cx + .11 / eyes.upp))
    near[:] = 1
    near[:, x0:x1] = ndimage.gaussian_filter(eyes.sdf, 3)[:, x0:x1]
    c = max(mk.contours(-near), key=len)
    p = np.c_[(c[:, 0] - m['W'] / 2) * eyes.upp, m['ty'] + (m['H'] / 2 - c[:, 1]) * eyes.upp]
    i, j = p[:, 0].argmin(), p[:, 0].argmax()
    p = np.roll(p, -i, 0)
    j = (j - i) % len(p)
    arcs = []
    for a in (p[:j + 1], np.r_[p[j:], p[:1]]):
        d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(a, axis=0), axis=1))]
        t = np.linspace(0, 1, 121)
        a = np.c_[np.interp(t * d[-1], d, a[:, 0]), np.interp(t * d[-1], d, a[:, 1])]
        chord = a[0] + (a[-1] - a[0]) * t[:, None]
        B = np.stack([np.sin(math.pi * k * t) for k in range(1, 6)], 1)          # a few smooth waves, nothing finer
        arcs.append(chord + B @ np.linalg.lstsq(B, a - chord, rcond=None)[0])
    return np.r_[arcs[0][:-1], arcs[1][:-1]]


def cut_eyes(M, cfg):
    """Cut the openings into the mesh along the clean outline, so the lids have a real, smooth edge."""
    eyes = Eyes(cfg)
    out, rims = [], []
    for e in eyes.meta['eyes']:
        poly = lid_outline(eyes, e)
        c = poly.mean(0)

        def sd(V):
            s = np.full(len(V), 1.0)
            k = (V[:, 2] > .28) & (np.abs(V[:, 0] - c[0]) < .14) & (np.abs(V[:, 1] - c[1]) < .08)
            s[k] = mk.polyline_sd(V[k, :2], poly)
            return s
        mk.refine(M, lambda m: np.where(np.abs(sd(m.V)) < .006, .0045, np.inf), curved=False)
        for _ in range(4):
            E, FE = mk.edges_of(M.F)
            h = sd(M.V)
            h[np.abs(h) < 2.5e-4] = 0
            cross = h[E[:, 0]] * h[E[:, 1]] < 0
            if not cross.any():
                break
            a, b = E[cross].T
            lo, hi = np.zeros(len(a)), np.ones(len(a))
            for _ in range(18):                                   # bisect to the outline itself
                t = (lo + hi) / 2
                s = np.sign(sd(M.V[a] + (M.V[b] - M.V[a]) * t[:, None])) == np.sign(h[a])
                lo, hi = np.where(s, t, lo), np.where(s, hi, t)
            _, new = mk.split_edges(M, E, FE, cross, curved=False)
            M.V[new] = M.V[a] + (M.V[b] - M.V[a]) * ((lo + hi) / 2)[:, None]
        h = sd(M.V)
        fc = M.V[M.F].mean(1)
        M.keep(~((sd(fc) < 0) & (h[M.F] < 3e-4).all(1)))
        loop = max((l for l in mk.boundary_loops(M.F) if np.linalg.norm(M.V[l].mean(0)[:2] - c) < .05), key=len)
        loop = np.array(loop)
        # the edge itself: on the outline, with its depth evened out along the lid
        q = M.V[loop]
        d2 = ((q[:, None, :2] - poly) ** 2).sum(-1)
        M.V[loop, :2] = poly[d2.argmin(1)] * .8 + q[:, :2] * .2
        L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[q, q[:1]], axis=0), axis=1))]
        t = np.linspace(0, L[-1], 400, endpoint=False)
        z = np.interp(t, L, np.r_[q[:, 2], q[:1, 2]])
        z = ndimage.gaussian_filter1d(z, .007 / (L[-1] / 400), mode='wrap')
        M.V[loop, 2] = np.interp(L[:-1], np.r_[t, L[-1]], np.r_[z, z[:1]])
        # the skin just outside follows the evened edge
        s = sd(M.V)
        w = np.where(s < .5, 1 - ramp(s, .012, .030), 0)
        w[loop] = 0
        M.V = mk.smooth(M.V, M.F, w * .9, rounds=22)
        vn = mk.vertex_normals(M.V, M.F)
        k = np.where(s < .5, 1 - ramp(s, .016, .034), 0)[:, None]
        M.N = M.N * (1 - k) + vn * k
        M.N /= np.maximum(np.linalg.norm(M.N, axis=1, keepdims=True), 1e-9)
        # an even run of points around the rim, starting anywhere, for the lid edge and the eyeball
        r3 = M.V[loop]
        L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[r3, r3[:1]], axis=0), axis=1))]
        rims.append({'loop': r3.round(6).tolist(), 'normal': M.N[loop].round(5).tolist(), 'corners': [poly[0].tolist(), poly[120].tolist()]})
        out.append(poly)
        print(f'  eye at x {c[0]:+.3f}: lids cut along {len(loop)} points')
    # the same clean outline as a mask, for the eyeball fit and the lid paint
    from PIL import ImageDraw
    m = eyes.meta
    im = Image.new('L', (m['W'], m['H']), 0)
    for p in out:
        ImageDraw.Draw(im).polygon([(m['W'] / 2 + x / eyes.upp, m['H'] / 2 - (y - m['ty']) / eyes.upp) for x, y in p], fill=255)
    base = os.path.join(HERE, 'models', cfg['eye']['mask'])
    im.save(base + '.png')
    json.dump({**m, 'rims': rims}, open(base + '.json', 'w', encoding='utf-8'))


def charcoal(rgb, lift=5.4):
    """The hoodie was painted almost pure black, which no light can model. Real black cotton gives back a
    few percent: lift it in light (not in numbers), smooth out its 8-bit steps, and keep it neutral."""
    v = ndimage.gaussian_filter(rgb.mean(-1), 5) / 255
    lin = np.where(v <= .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4) * lift
    out = np.where(lin <= .0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - .055) * 255
    return (out[..., None] * np.array([.985, .99, 1.03])).astype(np.float32)


def own_cloth(M, tex, strings):
    """The hoodie gets a texture of its own (same layout, slot 2) in which everything that is not hoodie is
    filled with hoodie colour. In the shared one, skin lies right beside it, and from afar the page's
    smaller copies of the texture mixed the two into skin-coloured dots along the seams."""
    hair, cloth, skin, string, fill = classes(M, tex)
    cloth = cloth | ((colors(M, tex)[0].max(1) < 95) & (M.V[:, 1] < -.10) & ~fill)      # up to the hood's edge; hair starts at -.05
    pure = cloth[M.F].all(1) & (M.mi == 0) & ~string[M.F].any(1)
    under = (cloth | strings)[M.F].all(1) & strings[M.F].any(1) & (M.mi == 0)      # flattened under the laces: plain hoodie
    base = tex['base'].copy()
    # the few faces that hold both cloth and a string hole stay in the shared texture: same charcoal there
    ids = np.where(cloth[M.F].any(1) & string[M.F].any(1) & (M.mi == 0) & (M.V[M.F][:, :, 1].max(1) < -.10))[0]
    rim = mk.owners(M.UV[ids], ids, base.shape[0]) >= 0
    px = base[rim]
    dark = np.clip((105 - px.max(1)) / 50, 0, 1)[:, None]
    tone = charcoal(np.broadcast_to(np.median(base[mk.owners(M.UV[np.where(pure)[0]], np.where(pure)[0], base.shape[0]) >= 0], axis=0), (4, 4, 3)).astype(np.float32))[0, 0]
    tex['base'][rim] = px * (1 - dark) + tone * dark
    print(f'  string holes: {len(ids)} faces, {int(rim.sum())} dots toned')
    ids = np.where(pure)[0]
    mine = mk.owners(M.UV[ids], ids, base.shape[0]) >= 0
    px = base[mine]
    black = np.median(px, axis=0)
    base[mine] = np.where((px.max(1) > 40)[:, None], black, px)
    _, (r, c) = ndimage.distance_transform_edt(~mine, return_indices=True)
    base = base[r, c]
    even = np.median(base[::7, ::7].reshape(-1, 3), axis=0)      # one even cloth: folds are shape and light, the knit is the page's
    base = charcoal(even + (ndimage.gaussian_filter(base, (24, 24, 0)) - even) * .12)
    tex['low'] = np.broadcast_to(np.median(base.reshape(-1, 3), axis=0), tex['low'].shape).astype(np.float32)
    flat = mk.owners(M.UV[np.where(under)[0]], np.where(under)[0], tex['normal'].shape[0]) >= 0
    tex['normal'][ndimage.binary_dilation(flat, iterations=3)] = 127, 127, 255
    M.mi[pure | under] = 2
    print(f'  hoodie: {pure.sum()} faces on their own texture')
    return np.asarray(Image.fromarray(np.clip(base + .5, 0, 255).astype(np.uint8)).resize((2048, 2048), Image.LANCZOS)).astype(np.float32)


def islands(T, member, limit):
    """Members of connected patches smaller than `limit` points."""
    A = mk.adjacency(T.F, len(T.V))
    ids = np.where(member)[0]
    _, lab = connected_components(A[ids][:, ids], directed=False)
    small = np.bincount(lab)[lab] < limit
    out = np.zeros(len(T.V), bool)
    out[ids[small]] = True
    return out


def paint(M, tex, old, cfg):
    from refine import repaint
    eyes = Eyes(cfg)
    outer = [(e['cx'], e['cy']) for e in eyes.meta['eyes']]

    def around_glasses(T, col, has):
        x, y, z = np.abs(T.V[:, 0]), T.V[:, 1], T.V[:, 2]
        r, b, mx = col[:, 0], col[:, 2], col.max(1)
        bad = (mx < 170) | (r - b < 52)
        d = eyes.dist(T.V)
        wing = (d < .034) & (x > .19) & (np.abs(y - .283) < .016)          # the painted lash line past the corner
        # the brows and everything above them; the sideburns; the nostrils
        safe = (d < .0095) | wing | (y > .390) | (x > .262) & (z < .215) | ((y < .155) & (x < .085)) | (y < .135)
        return dilate(T, bad & ~safe, 3) & ~((d < .006) | wing | (y > .394))
    repaint(M, tex, around_glasses, lambda T: (lambda c: (np.abs(c[:, 0]) < .285) & (c[:, 1] > .11) & (c[:, 1] < .43) & (c[:, 2] > .2))(T.V[T.F].mean(1)) | (T.mi == 1),
            .0028, 'smears from the glasses')

    def glints(T, col, has):            # painted highlights beside the brows and the lens corners
        x, y = np.abs(T.V[:, 0]), T.V[:, 1]
        pale = col[:, 2] / np.maximum(col[:, 0], 1)
        lit = col[:, 0] > 150
        m = np.median(pale[lit])
        white = lit & (pale > m + .075) & (col.min(1) > 140)
        dark = dilate(T, (col.max(1) < 135) & (y > .39), 1)          # the brow itself is never touched
        return dilate(T, white & (x > .165) & (eyes.dist(T.V) > .012), 4) & (eyes.dist(T.V) > .006) & ~dark
    repaint(M, tex, glints, lambda T: (lambda c: (np.abs(c[:, 0]) > .14) & (np.abs(c[:, 0]) < .3) & (c[:, 1] > .3) & (c[:, 1] < .52) & (c[:, 2] > .12))(T.V[T.F].mean(1)),
            .0032, 'white scratches at the temples')

    def hairline(T, col, has):          # bits of hair paint on the forehead, bits of skin paint in the hair
        mx = col.max(1)
        dark = mx < 120
        brow = (np.abs(T.V[:, 0]) < .285) & (T.V[:, 1] < .487)
        return (dilate(T, islands(T, dark, 130), 2)) & ~brow
    repaint(M, tex, hairline, lambda T: (lambda c: (np.abs(c[:, 0]) < .3) & (c[:, 1] > .44) & (c[:, 1] < .68) & (c[:, 2] > .1))(T.V[T.F].mean(1)),
            .0045, 'flecks at the hairline')

    def strings(T, col, has):           # white string paint on the hoodie
        x, y = np.abs(T.V[:, 0]), T.V[:, 1]
        return dilate(T, (col.min(1) > 60) & (col[:, 0] - col[:, 2] < 45), 2) & (T.V[:, 1] < -.432)
    repaint(M, tex, strings, lambda T: (lambda c: (np.abs(c[:, 0]) < .24) & (c[:, 1] > -.74) & (c[:, 1] < -.40) & (c[:, 2] > .1))(T.V[T.F].mean(1)),
            .006, 'string paint on the hoodie')

    for q in cfg['eye'].get('patches', []):          # single spots given in the json
        c = np.array(q['at'], float)
        if len(c) == 2:                              # x, y on the front of the face
            f = np.where(M.V[:, 2] > .3)[0]
            c = M.V[f[np.hypot(*(M.V[f, :2] - c).T).argmin()]]
        spot = lambda T, col, has: ((col.max(1) < 165) | (np.linalg.norm(T.V - c, axis=1) < q['r']), np.linalg.norm(T.V - c, axis=1) < q['r'])
        repaint(M, tex, spot,
                lambda T: np.linalg.norm(T.V[T.F].mean(1) - c, axis=1) < q['r'] * 2.6, .0028, q['note'])


# ---------------------------------------------------------------- new parts

def plain(name, color, roughness, metallic=0.0, alpha_image=None):
    m = bpy.data.materials.new(name)
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = tuple(color) + (1.0,)
    b.inputs['Roughness'].default_value = roughness
    b.inputs['Metallic'].default_value = metallic
    if alpha_image:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = alpha_image
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
        m.node_tree.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
        m.surface_render_method = 'BLENDED'
    return m


def tube(path, frames, section, cap=True):
    """Sweep a closed 2D section (k,2; per point of the path: (n,k,2)) along a path."""
    n, k = len(path), section.shape[-2]
    sec = np.broadcast_to(section, (n, k, 2))
    V = (path[:, None] + sec[..., :1] * frames[0][:, None] + sec[..., 1:] * frames[1][:, None]).reshape(-1, 3)
    F = []
    for i in range(n - 1):
        a = i * k + np.arange(k)
        b = i * k + (np.arange(k) + 1) % k
        F += [np.c_[a, b, b + k], np.c_[a, b + k, a + k]]
    if cap:
        V = np.r_[V, path[:1], path[-1:]]
        r = np.arange(k)
        F += [np.c_[(r + 1) % k, r, np.full(k, n * k)],
              np.c_[(n - 1) * k + r, (n - 1) * k + (r + 1) % k, np.full(k, n * k + 1)]]
    F = np.concatenate(F)
    fn, ar = mk.face_normals(V, F)
    c = V[F].mean(1) - path[np.clip(F.min(1) // k, 0, n - 1)]
    if (fn * c * ar[:, None]).sum() < 0:
        F = F[:, ::-1]
    return V, F


def part(name, V, F, mat, N=None, UV=None):
    from refine import to_object
    N = mk.vertex_normals(V, F) if N is None else N
    UV = np.zeros((len(F), 3, 2)) if UV is None else UV
    return to_object(name, mk.Mesh(V, N, F, UV, np.zeros(len(F), int)), [mat])


def cords(old_cords):
    """New drawstrings over the old ones: an even cord with a smooth tip, following the old line."""
    mat = plain('cord', (.80, .77, .74), .7)
    out = []
    for side, P in old_cords.items():
        ys = np.linspace(-.41, P[:, 1].min() + .012, 18)
        c, r = [], []
        for y in ys:
            q = P[np.abs(P[:, 1] - y) < .022]
            if len(q) > 3:
                c.append([np.median(q[:, 0]), y, q[:, 2].max()])
                r.append(np.ptp(q[:, 0]) / 2)
        c, R = np.array(c), float(np.median(r)) + .0020
        c[:, 0] = np.polyval(np.polyfit(c[:, 1], c[:, 0], 1), c[:, 1])
        c[:, 2] = np.polyval(np.polyfit(c[:, 1], c[:, 2], 2), c[:, 1]) - R * .92
        n, end = 72, P[:, 1].min() - .003
        y = -np.linspace(.386, -end, n)
        path = np.c_[np.interp(-y, -c[:, 1], c[:, 0]), y, np.polyval(np.polyfit(c[:, 1], c[:, 2], 2), y)]
        scale = np.where(y < end + .062, 1.13, 1.0)              # the tip: a touch thicker, rounded at the end
        e = np.clip((y - end) / (R * 1.1), 0, 1)
        e = np.minimum(e, np.clip((-.386 - y) / R, 0, 1))        # and at the top, where it enters the eyelet
        scale = scale * np.sqrt(np.clip(1 - (1 - e) ** 2, .02, 1))
        a = np.linspace(0, 2 * math.pi, 20, endpoint=False)
        t = np.gradient(path, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        u = np.cross(t, [0, 0, 1.0])
        u /= np.linalg.norm(u, axis=1, keepdims=True)
        V, F = tube(path, (u, np.cross(t, u)), np.c_[np.cos(a), np.sin(a)][None] * (R * scale)[:, None, None])
        out.append(part(f'cord-{"L" if side < 0 else "R"}', V, F, mat))
        print(f'  string {side:+d}: radius {R:.4f}, down to y {end:.3f}')
    return out


def find_cords(M, tex):
    col, _ = colors(M, tex)
    w = (col.min(1) > 110) & (col[:, 0] - col[:, 2] < 45) & (M.V[:, 2] > .1) & (M.V[:, 1] < -.36) & (M.V[:, 1] > -.75)
    return {s: M.V[w & (np.abs(M.V[:, 0] - s * .126) < .026)] for s in (-1, 1)}


def smooth_loop(p, sigma, n=360):
    q = mk.resample(p, n)
    step = np.linalg.norm(np.roll(q, -1, 0) - q, axis=1).mean()
    a = ndimage.gaussian_filter1d(q, sigma / step, axis=0, mode='wrap')
    b = a + (q - ndimage.gaussian_filter1d(q, sigma / step, axis=0, mode='wrap')) * 0
    back = b - ndimage.gaussian_filter1d(b, sigma / step, axis=0, mode='wrap')      # undo the shrinking
    return b + back


def filled(loops, name, extrude=0.0, bevel=0.0, rounds=3):
    """Blender's 2D curve fill: outlines with holes -> a flat plate with rounded edges."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions, cu.fill_mode = '2D', 'BOTH'
    cu.extrude, cu.bevel_depth, cu.bevel_resolution, cu.offset = extrude, bevel, rounds, -bevel
    for l in loops:
        sp = cu.splines.new('POLY')
        sp.points.add(len(l) - 1)
        sp.points.foreach_set('co', np.c_[l, np.zeros(len(l)), np.ones(len(l))].ravel())
        sp.use_cyclic_u = True
    ob = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(ob)
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(ob, do_unlink=True)
    me.calc_loop_triangles()
    V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3)
    F = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('vertices', F); F = F.reshape(-1, 3)
    _, w = np.unique((V / 1e-6).round().astype(np.int64), axis=0, return_inverse=True)
    w = w.ravel(); W = np.zeros((w.max() + 1, 3)); W[w] = V; F = w[F]
    F = F[(F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 2] != F[:, 0])]
    return W, F


def area_normals(V, F, sharp=.75):
    """Face-area-weighted normals: the flat faces stay flat and the bevel carries the turn."""
    fn, a = mk.face_normals(V, F)
    N = np.zeros_like(V)
    for k in range(3):
        np.add.at(N, F[:, k], fn * a[:, None])
    return N / np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]


def glasses(M, old, cfg, here, old_cords):
    """A clean frame drawn from the old one: its front outline, made symmetric and even, cut from a
    plate with rounded edges and bent to the old frame's curve; straight arms; thin lenses."""
    P, F = old.V, old.F
    N, _ = mk.face_normals(P, F)
    C = P[F].mean(1)
    frontf = C[:, 2] > .36
    px = .0004
    X0, Y1, W, H = -.36, .40, int(.72 / px), int(.27 / px)
    from PIL import ImageDraw
    im = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(im)
    for t in P[F[frontf]]:
        d.polygon([((x - X0) / px, (Y1 - y) / px) for x, y, _ in t], fill=255, outline=255)
    m = ndimage.binary_closing(np.asarray(im) > 0, iterations=6)
    sd = ndimage.distance_transform_edt(m) - ndimage.distance_transform_edt(~m)
    # the frame's own middle, then the average of the two halves
    best = min(range(-30, 31), key=lambda k: np.abs((sd > 0).astype(int) - np.roll((sd > 0)[:, ::-1], k, 1)).sum())
    sd = (sd + np.roll(sd[:, ::-1], best, 1)) / 2
    mid = X0 + (W - 1 + best) / 2 * px
    sd = ndimage.gaussian_filter(sd, 5)
    loops = [np.c_[X0 + c[:, 0] * px, Y1 - c[:, 1] * px] for c in mk.contours(sd)]
    loops = sorted((l for l in loops if len(l) > 300), key=lambda l: -np.ptp(l[:, 0]))[:3]
    outer = smooth_loop(loops[0], .006, 700)
    holes = [smooth_loop(l, .010, 360) for l in loops[1:]]
    # the plate's curve, from the old front faces
    fr = frontf & (N[:, 2] > .55)
    bk = frontf & (N[:, 2] < -.55)
    basis = lambda x, y: np.stack([np.ones_like(x), (x - mid) ** 2, (x - mid) ** 4, y], -1)
    kf = np.linalg.lstsq(basis(C[fr, 0], C[fr, 1]), C[fr, 2], rcond=None)[0]
    kb = np.linalg.lstsq(basis(C[bk, 0], C[bk, 1]), C[bk, 2], rcond=None)[0]
    zf = lambda x, y: basis(x, y) @ kf
    T = float(np.clip(np.median(zf(C[bk, 0], C[bk, 1]) - C[bk, 2]), .014, .024))
    bev = .0042
    V, G = filled([outer] + holes, 'plate', T / 2 - bev, bev)
    n = area_normals(V, G)
    slope = lambda x, y: np.stack([-(2 * kf[1] * (x - mid) + 4 * kf[2] * (x - mid) ** 3), np.full_like(x, -kf[3]), np.zeros_like(x)], -1)
    n = n + slope(V[:, 0], V[:, 1]) * n[:, 2:3]
    n /= np.linalg.norm(n, axis=1, keepdims=True)
    V = V + np.c_[np.zeros((len(V), 2)), zf(V[:, 0], V[:, 1]) - T / 2]
    black = plain('frame', (.007, .0115, .0105), .26)
    out = [part('frame', V, G, black, n)]
    # arms: one straight, even bar each, from inside the corner to behind the ear
    a = (np.abs(C[:, 0]) > .27) & (C[:, 2] < .39) & (C[:, 1] > .29)
    z, y, xo = C[a, 2], C[a, 1], np.abs(C[a, 0] - mid)
    ky, kx = np.polyfit(z, y, 1), np.polyfit(z, xo, 1)
    hh, ww = .0132, .0076                                        # half height, half width
    knots = np.array([[zf(np.array([.3 + mid]), np.array([.335]))[0] - T * .92, 0, 0], [.10, 0, 0], [.04, .343, .327],
                      [-.02, .322, .335], [-.094, .277, .345]])      # z, y, distance from the middle
    for i in (0, 1):
        knots[i, 1:] = np.polyval(ky, knots[i, 0]), np.polyval(kx, knots[i, 0])
    from scipy.interpolate import PchipInterpolator
    zs = np.linspace(knots[0, 0], knots[-1, 0], 90)
    ys, xs = (PchipInterpolator(knots[::-1, 0], knots[::-1, i])(zs) for i in (1, 2))
    ys, xs = (ndimage.gaussian_filter1d(v, 4, mode='nearest') for v in (ys, xs))
    t = np.linspace(0, 2 * math.pi, 28, endpoint=False)
    sq = lambda v: np.sign(v) * np.abs(v) ** .45                  # a rounded rectangle
    silver = (cfg.get('glasses') or {}).get('style') == 'silver'
    if silver:                                                    # slim after the hinge, widening to a paddle at the ear
        tall = PchipInterpolator([-.10, -.055, 0, .08, .20, .31, .43], [.0140, .0152, .0146, .0132, .0122, .0126, .0136])(zs) / hh
    else:
        tall = 1 - .22 * ramp(.10 - zs, 0, .19)                   # the ear end tapers and rounds off
    slim = tall * np.sqrt(np.clip(1 - (1 - np.clip((zs - zs[-1]) / .010, 0, 1)) ** 2, .03, 1))
    thick = np.minimum(slim, 1.0) if silver else slim
    sec = np.c_[ww * sq(np.cos(t)), hh * sq(np.sin(t))][None] * np.stack([thick, slim], 1)[:, None]
    paths = {}
    for side in (-1, 1):
        path = np.c_[mid + side * xs, ys, zs]
        tan = np.gradient(path, axis=0)
        tan /= np.linalg.norm(tan, axis=1, keepdims=True)
        u = np.tile([side * 1.0, 0, 0], (len(zs), 1))
        v = np.cross(tan, u)
        v /= np.linalg.norm(v, axis=1, keepdims=True)
        paths[side] = (path, u, v)
        V2, F2 = tube(path, (u, v), sec)
        out.append(part(f'arm-{"L" if side < 0 else "R"}', V2, F2, black))
    # lenses: thin curved glass with a soft diagonal glare; a separate see-through object each
    s = 1024 if silver else 256
    yy, xx = np.mgrid[0:s, 0:s] / (s - 1)
    q = (xx + (1 - yy) * .55) / 1.55
    band = np.exp(-((q - .30) / .045) ** 2) * .20 + np.exp(-((q - .41) / .018) ** 2) * .13
    fade = ramp(1 - yy, .15, .95)
    al = band * fade * (0 if silver else 1)                       # the page's glass reflects the studio itself
    rgba = np.dstack([np.full((s, s, 3), 255.0), al * 255]).astype(np.uint8)
    path = os.path.join(here, 'khang', 'lens.png')
    Image.fromarray(rgba, 'RGBA').save(path)
    glass = plain('lens', (1, 1, 1), .06, alpha_image=bpy.data.images.load(path))
    glass.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 1
    marked = glass
    if silver:                                                    # his left lens carries the cross, etched in fine lines
        from marks import gothic
        im = Image.new('L', (s * 2, s * 2), 0)
        dr = ImageDraw.Draw(im)
        for pc in gothic():
            for l in pc['loops']:
                q2 = [((.805 + x * .165) * s * 2, (1 - (.175 + y * .165 * np.ptp(holes[0][:, 0]) / np.ptp(holes[0][:, 1]))) * s * 2) for x, y in l]
                dr.line(q2 + q2[:2], fill=255, width=7, joint='curve')
        etch = np.asarray(im.resize((s, s), Image.LANCZOS)).astype(float) / 255 * .62
        rgba2 = rgba.copy()
        rgba2[..., 3] = np.clip(np.maximum(al, etch) * 255, 0, 255).astype(np.uint8)
        path = os.path.join(here, 'khang', 'lens-etched.png')
        Image.fromarray(rgba2, 'RGBA').save(path)
        marked = plain('lens-etched', (1, 1, 1), .06, alpha_image=bpy.data.images.load(path))
        marked.node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 1
    for l in holes:
        c = l.mean(0)
        l2 = c + (l - c) * (1 + .003 / np.linalg.norm(l - c, axis=1, keepdims=True))
        V3, F3 = filled([l2], 'glass')
        fn, _ = mk.face_normals(V3, F3)
        F3 = F3[fn[:, 2] > 0]
        nl = slope(V3[:, 0], V3[:, 1]) + np.array([0, 0, 1.0])
        lo, hi = l2.min(0), l2.max(0)
        uv = (V3[:, :2] - lo) / (hi - lo)
        V3 = np.c_[V3[:, :2], zf(V3[:, 0], V3[:, 1]) - T * .5]
        Nl = nl / np.linalg.norm(nl, axis=1, keepdims=True)
        out.append(part(f'lens-{"L" if c[0] < mid else "R"}', V3, F3, glass, Nl, uv[F3]))
        if silver and c[0] > mid:
            out.append(part('etch-R', V3 - Nl * .0008, F3, marked, Nl, uv[F3]))
    if silver:
        out += silver_arms(paths, sec, ww)
    out += seat_logos(old, out, cfg.get('logo') or {'style': 'cross'})
    print(f'  new glasses: middle x {mid:+.4f}, plate {T:.4f} thick, arms {2 * hh:.4f} x {2 * ww:.4f}')
    return out


def front_of(tree):
    """z of the front surface at (x, y), or None past its edge."""
    from mathutils import Vector

    def z(x, y):
        h = tree.ray_cast(Vector((float(x), float(y), 1.5)), Vector((0, 0, -1)))
        return h[0].z if h[0] is not None else None
    return z


def relief(pieces, size, extrude=.0011, bevel=.0008, fine=.0010):
    """Marks as low metal relief lying in the xy plane: points, faces and normals, z up out of the surface."""
    vs, fs, k = [], [], 0
    for p in pieces:                                     # each piece on its own, so sharp marks stay sharp
        loops = []
        for i, l in enumerate(p['loops']):
            l = np.asarray(l) * size
            steps_ = np.linalg.norm(np.roll(l, -1, 0) - l, axis=1).sum() / fine
            l = mk.resample(l, int(np.clip(steps_, 18, 240)))      # even points, so it can follow a curved surface
            l = ndimage.gaussian_filter1d(l, .75, axis=0, mode='wrap')      # points a jeweller could polish: no needles
            area = (l[:, 0] * np.roll(l[:, 1], -1) - np.roll(l[:, 0], -1) * l[:, 1]).sum()
            loops.append(l if (area > 0) == (i == 0) else l[::-1])
        V, F = filled(loops, 'mark', extrude, bevel, 2)
        vs.append(V + [0, 0, p['lift']]); fs.append(F + k); k += len(V)
    V, F = np.concatenate(vs), np.concatenate(fs)
    print(f'    relief: {len(F)} triangles')
    return V, F, area_normals(V, F)


def logo_part(name, style, size, at, front, mat):
    """A mark in polished metal, wrapped onto the front of the frame, centred at `at` (x, y)."""
    from marks import pieces
    V, F, N = relief(pieces(style), size)
    base = np.array([front(at[0] + x, at[1] + y) or np.nan for x, y in V[:, :2]])
    e = .004                                             # the frame's slope there, to turn the shading with it
    mid = front(*at)
    sx = ((front(at[0] + e, at[1]) or mid) - (front(at[0] - e, at[1]) or mid)) / (2 * e)
    base = np.where(np.isnan(base) | (np.abs(base - mid - sx * V[:, 0]) > .003), mid + sx * V[:, 0], base)
    N = N + np.array([-sx, 0, 0]) * N[:, 2:3]
    return part(name, np.c_[at[0] + V[:, 0], at[1] + V[:, 1], base + V[:, 2] + .0006], F, mat, N / np.linalg.norm(N, axis=1, keepdims=True))


def silver_arms(paths, sections, ww):
    """The metal on the arms: an end plate at each side of the hinge with an ornament between them, and a
    capped tip behind the ear. paths: side -> (points, side axis, up axis); sections: (n, k, 2) outlines."""
    from marks import flourish, pieces
    mat = plain('silver', (.80, .81, .83), .20, 1.0)
    out = []
    for side, (path, u, v) in paths.items():
        z = path[:, 2]
        name = 'L' if side < 0 else 'R'

        def sleeve(tag, z0, z1, grow, soft=.0016):       # a band of metal round the arm between two places
            s = np.linspace(0, 1, 22)
            zz = z0 + (z1 - z0) * s
            at = lambda a: np.stack([np.interp(-zz, -z, a[:, i]) for i in range(a.shape[1])], 1)
            sec = np.stack([at(sections[:, k]) for k in range(sections.shape[1])], 1)
            r = np.minimum(1, np.minimum(s, 1 - s) * abs(z1 - z0) / soft)
            g = grow * np.sqrt(np.clip(1 - (1 - r) ** 2, .05, 1))
            d = np.linalg.norm(sec, axis=2, keepdims=True)
            sec = sec + np.sign(sec) * g[:, None, None] * np.array([1.0, 1.0]) * np.minimum(1, np.abs(sec) / (d * .35))
            V, F = tube(at(path), (at(u), at(v)), sec)
            out.append(part(f'{tag}-{name}', V, F, mat))
        front, back = .4035, .3165
        sleeve('plate-a', front, front - .0125, .0040)
        sleeve('plate-b', back + .0125, back, .0040)
        sleeve('band-a', front - .0140, front - .0165, .0021, .0008)
        sleeve('band-b', back + .0165, back + .0140, .0021, .0008)
        # the ornament, flat on the arm's outer face between the plates
        length, height = front - back - .031, .0262
        zc = (front + back) / 2
        i = np.abs(z - zc).argmin()
        along = path[i + 4] - path[i - 4]
        along /= np.linalg.norm(along)
        right = along if side > 0 else -along
        up = v[i] if v[i][1] > 0 else -v[i]
        face = np.cross(right, up)
        face *= np.sign(face[0]) * side
        if np.cross(right, up) @ face < 0:
            right = -right
        O = path[i] + face * (ww + .0002)
        O = O + along * ((zc - O[2]) / along[2])
        V, F, N = relief(flourish(length, height), 1.0, .0015, .0009, .0009)
        B = np.stack([right, up, face])
        out.append(part(f'ornament-{name}', O + V @ B, F, mat, N @ B))
        # the tip: a silver cap with a small cross
        sleeve('tip', z[-1] + .022, z[-1] - .0005, .0012, .0040)
        i = np.abs(z - (z[-1] + .0115)).argmin()
        up = v[i] if v[i][1] > 0 else -v[i]
        right = np.cross(up, [side, 0, 0.])
        B = np.stack([right, up, [side, 0, 0.]])
        V, F, N = relief(pieces('gothic'), .0135, .0006, .0004, .0011)
        out.append(part(f'tipcross-{name}', path[i] + np.array([side * (ww + .0012), 0, 0]) + V @ B, F, mat, N @ B))
    return out


def seat_logos(old, parts, logo):
    """Seat each silver cross on the new frame as it sat on the old one, or put his own mark there
    instead (cfg "logo": {"style": "cross" | "none" | "518" | "x" | "star518" | "star" | "lx", "size": model units})."""
    made = []
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from refine import bl2gl, gl2bl
    was = BVHTree.FromPolygons([tuple(v) for v in old.V.tolist()], [tuple(f) for f in old.F.tolist()])
    V, F, k = [], [], 0
    for o in parts:
        if o.name.startswith('lens'):
            continue
        v = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', v)
        V.append(bl2gl(v.reshape(-1, 3)))
        F.append(np.array([list(p.vertices) for p in o.data.polygons]) + k)
        k += len(V[-1])
    now = BVHTree.FromPolygons([tuple(v) for v in np.concatenate(V).tolist()], [tuple(f) for f in np.concatenate(F).tolist()])
    for ob in [o for o in bpy.data.objects if o.name.startswith('Glasses_Cross')]:
        mw = np.array(ob.matrix_world)
        v = np.empty(len(ob.data.vertices) * 3); ob.data.vertices.foreach_get('co', v)
        c = Vector(bl2gl((v.reshape(-1, 3) @ mw[:3, :3].T + mw[:3, 3])).mean(0).tolist())
        p, n, _, _ = was.find_nearest(c)
        n = Vector((n.x, 0, n.z)).normalized()
        h = now.ray_cast(c + n * .06, -n)
        if h[0] is None:
            print('  cross missed the frame', ob.name)
            continue
        if logo['style'] != 'cross':
            side = 'L' if c.x < 0 else 'R'
            mat = ob.data.materials[0]
            bpy.data.objects.remove(ob, do_unlink=True)
            x, y = logo.get('at', [.293, .3315])
            if logo['style'] != 'none':
                made.append(logo_part(f'logo-{side}', logo['style'], logo.get('size', .038), (np.sign(c.x) * x, y), front_of(now), mat))
            print(f'  logo {side}: {logo["style"]}')
            continue
        shift = h[0] + n * max(.001, min(.004, (c - p).dot(n))) - c
        ob.matrix_world.translation += Vector(gl2bl(np.array(shift)).tolist())
        print(f'  {ob.name} moved {shift.length:.4f}')
    return made
