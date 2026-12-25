"""The hoodie's laces: braided cotton cords that hang from stitched eyelets and end in a knot."""
import math

import numpy as np
from scipy import ndimage
from scipy.interpolate import RegularGridInterpolator

import meshkit as mk

R = .0118                       # cord radius
WHITE = np.array([232, 227, 223.])      # the colour the plain cords had


def braid(size=512, n=4):
    """A tile of braid, n crossings each way: colour and normal map. Two sets of yarns, over two, under two."""
    v, u = np.mgrid[0:size, 0:size] / size * n
    g = np.random.default_rng(3)
    p, q = u + v, u - v
    ip, iq = np.floor(p).astype(int), np.floor(q).astype(int)
    fp, fq = p - ip - .5, q - iq - .5
    over = ((ip + iq) // 2) % 2 == 0                                   # which yarn lies on top here
    across, along = np.where(over, fp, fq), np.where(over, fq, fp)
    h = np.sqrt(np.clip(1 - (across * 1.94) ** 2, 0, 1)) * (.62 + .38 * np.cos(along * math.pi * .92))
    ply = np.cos((across * 5 + along * .9) * 2 * math.pi) * .055        # the threads each yarn is spun of
    fuzz = ndimage.gaussian_filter(g.normal(size=(size, size)), .8, mode='wrap') * .035
    h = h + (ply + fuzz) * (h > .1)
    h = ndimage.gaussian_filter(h, .9, mode='wrap')
    shade = np.clip(.50 + .56 * h, 0, 1.04)[..., None] ** .8
    tone = 1 + ndimage.gaussian_filter(g.normal(size=(size, size)), 5, mode='wrap')[..., None] * .10
    col = np.clip(WHITE * shade * tone * 1.045, 0, 252)
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * size / 2 / n * .36
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * size / 2 / n * .36
    z = 1 / np.sqrt(1 + gx ** 2 + gy ** 2)
    return col, np.dstack([-gx * z, gy * z, z]) * 127.5 + 127.5


def sweep(path, radius, k=20):
    """A round cord along a path, with a frame that does not twist; uv = (around, along) in braid tiles."""
    n = len(path)
    t = np.gradient(path, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    u = np.zeros_like(path)
    u[0] = np.cross(t[0], [1.0, 0, 0] if abs(t[0][0]) < .9 else [0, 1.0, 0])
    u[0] /= np.linalg.norm(u[0])
    for i in range(1, n):
        a = u[i - 1] - t[i] * (u[i - 1] @ t[i])
        u[i] = a / np.linalg.norm(a)
    w = np.cross(t, u)
    a = np.linspace(0, 2 * math.pi, k + 1)
    rad = np.broadcast_to(radius, n)
    ring_ = u[:, None] * np.cos(a)[None, :, None] + w[:, None] * np.sin(a)[None, :, None]
    V = (path[:, None] + ring_ * rad[:, None, None]).reshape(-1, 3)
    slope = np.gradient(rad) / np.maximum(np.linalg.norm(np.gradient(path, axis=0), axis=1), 1e-9)
    N = ring_ - t[:, None] * np.clip(slope, -3, 3)[:, None, None]
    N = (N / np.linalg.norm(N, axis=2, keepdims=True)).reshape(-1, 3)
    along = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    around = 2                                                         # tiles around: 8 yarns each way
    uv = np.stack(np.broadcast_arrays(a[None] / (2 * math.pi) * around, along[:, None] / (2 * math.pi * R) * around), -1).reshape(-1, 2)
    i = (np.arange(n - 1)[:, None] * (k + 1) + np.arange(k)).ravel()
    F = np.r_[np.c_[i, i + 1, i + k + 2], np.c_[i, i + k + 2, i + k + 1]]
    fn, _ = mk.face_normals(V, F)
    if np.nansum(fn * N[F].mean(1)) < 0:
        F = F[:, ::-1]
    return V, F, N, uv


EYELET = (.1205, -.3895)        # where the laces come out (x to both sides, y)


def flatten(M, string, tex):
    """The old strings and eyelets were lumps in the cloth. In a strip down each side the cloth now runs
    straight across from one clean edge to the other, keeping the step where the hood lies on the chest.
    Below the hood the old string is a hollow double layer: it is cut out and new cloth laid over the gap."""
    from refine import sample
    from refine import vertex_colors
    col = vertex_colors(M, tex['base'])[0]
    string = string & (np.abs(np.abs(M.V[:, 0]) - EYELET[0]) < .045) & (col[:, 0] - col[:, 2] < 45)      # the neck is bright too, but it is skin
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    tree = BVHTree.FromPolygons([tuple(v) for v in M.V.tolist()], [tuple(f) for f in M.F.tolist()])
    half, y = .035, np.linspace(-.352, -.790, 700)
    n0 = len(M.V)
    moved, deep = np.zeros(n0, bool), np.zeros(n0, bool)
    x, yy, z = M.V.T.copy()
    top, bottom = -.436, -.790
    left, right = -.157, .200                                         # the name tag starts at -.161: stay clear of it
    mid, wide = (left + right) / 2, (right - left) / 2

    def side_line(x0):
        h = [tree.ray_cast(Vector((float(x0), float(b), 1.5)), Vector((0, 0, -1)))[0] for b in y]
        q = np.array([p.z if p is not None else np.nan for p in h])
        q = np.interp(y[::-1], y[~np.isnan(q)][::-1], q[~np.isnan(q)][::-1])[::-1]
        d = ndimage.gaussian_filter1d(q, 4)
        w = (y < -.41) & (y > -.54)
        return q, y[w][np.argmin(np.gradient(d)[w])]                    # the profile, and where the hood ends
    for s in (-1, 1):
        x0 = s * EYELET[0]
        (za, ya), (zb, yb) = side_line(x0 - half), side_line(x0 + half)
        t = np.clip((x - x0) / half * .5 + .5, 0, 1)
        edge = ya + (yb - ya) * t
        at = lambda q, e: np.interp(-(yy - edge + e), -y, q)
        field = at(za, ya) * (1 - t) + at(zb, yb) * t
        k = np.clip((half + .006 - np.abs(x - x0)) / .006, 0, 1) * np.clip((yy + .782) / .02, 0, 1) * np.clip((-.352 - yy) / .008, 0, 1)
        k = np.where((z > field - .030) & (z > .1) & (yy > -.472), k, 0)
        M.V[:, 2] += (field - z) * k
        deep |= (np.abs(x - x0) < half * .97) & (z < field - .010) & (z > field - .055) & (yy < -.425) & (yy > -.476)      # the back of the old eyelet
        moved |= k > 0
        print(f'  cloth under lace {s:+d}: {int((k > 0).sum())} points, hood ends at {ya:.3f} / {yb:.3f}')
    M.N[moved] = mk.vertex_normals(M.V, M.F)[moved]
    # then one new sheet over the chest between the laces and beyond, its top tucked under the hood
    cols = np.linspace(left, right, 73)
    lines = [side_line(c) for c in cols]
    clean = np.abs(np.abs(cols) - EYELET[0]) > .034
    hem = np.interp(cols, cols[clean], ndimage.median_filter(np.array([l[1] for l in lines])[clean], 5))
    Z = np.stack([l[0] for l in lines], 1)
    for j, e in enumerate(hem):                                        # up under the hood the chest goes on as it was going
        m = (y < e - .026) & (y > e - .070)
        up = np.polyval(np.polyfit(y[m], Z[m, j], 1), y)
        q = np.clip((y - (e - .044)) / .016, 0, 1)
        Z[:, j] = Z[:, j] * (1 - q) + up * q
    for i in range(len(y)):                                            # straight across where the old strings were
        Z[i] = np.interp(cols, cols[clean], Z[i][clean])
    Z = ndimage.gaussian_filter(ndimage.median_filter(Z, (61, 7), mode='nearest'), (22, 3), mode='nearest')
    grid = RegularGridInterpolator((-y, cols), Z, bounds_error=False, fill_value=None)
    gx, gy = np.meshgrid(mid + np.linspace(-wide, wide, 82) * .99, np.linspace(top, bottom, 90))
    rim = np.minimum(wide * .99 - np.abs(gx - mid), np.where(gy < -.60, gy - bottom, 1))
    gz = grid(np.stack([-gy, gx], -1)) + .0004 * np.clip(rim / .03, 0, 1) + .0002
    new = [np.stack([gx, gy, gz], -1)]
    P = M.V[M.F]
    C = P.mean(1)
    fc, ee = grid(np.stack([-C[:, 1], np.clip(C[:, 0], left, right)], -1)), np.interp(C[:, 0], cols, hem)
    box = (np.abs(P[:, :, 0] - mid).max(1) < wide * .965) & (P[:, :, 1].min(1) > bottom + .004) & (C[:, 2] > fc - .055)
    gone = box & (P[:, :, 1].max(1) < ee - .020)
    gone |= box & string[M.F].any(1) & (P[:, :, 1].min(1) < ee - .004)      # and what hangs down from under the hood
    gone |= deep[M.F].any(1) & (np.abs(np.abs(P[:, :, 0]) - EYELET[0]).max(1) < half)
    # what colour: the dot of the hoodie's texture closest to the cloth around it
    edge = np.where((np.abs(np.abs(M.V[:, 0] - mid) - wide * 1.1) < .012) & (M.V[:, 1] < top) & (M.V[:, 1] > bottom) & (M.V[:, 2] > .2))[0]
    cand = np.where((M.mi == 0) & np.isin(M.F, edge).any(1))[0]
    uv = M.UV[cand].mean(1)
    c = sample(tex['base'], uv)
    uv = uv[np.abs(c - np.median(c, 0)).sum(1).argmin()]
    M.F, M.UV, M.mi = M.F[~gone], M.UV[~gone], M.mi[~gone]
    # what reaches in from the sides lies just under the sheet, and is shaded like it
    x, yy, z = M.V.T.copy()
    zone = (yy < np.interp(x, cols, hem) - .021) & (yy > bottom - .03) & (np.abs(x - mid) < wide + .06) & (z > .2)
    under = zone & (np.abs(x - mid) < wide) & (yy > bottom)
    M.V[under, 2] = np.minimum(z[under], grid(np.stack([-yy[under], x[under]], -1)) - .0003)
    A = mk.adjacency(M.F, len(M.V))
    d = np.maximum(np.asarray(A.sum(1)).ravel(), 1)[:, None]
    N = mk.vertex_normals(M.V, M.F)
    for _ in range(12):
        N[zone] = (.4 * N + .6 * (A @ N) / d)[zone]
        N[zone] /= np.maximum(np.linalg.norm(N[zone], axis=1, keepdims=True), 1e-9)
    M.N[zone] = N[zone]
    kept = np.unique(M.F)
    kept = kept[zone[kept] & (np.abs(M.V[kept, 0] - mid) > wide * .9) | (zone[kept] & (M.V[kept, 1] < bottom + .02))]
    from scipy.spatial import cKDTree
    outer = cKDTree(M.V[kept])
    for P in new:
        r, q = P.shape[:2]
        i = (np.arange(r - 1)[:, None] * q + np.arange(q - 1)).ravel()
        f = np.r_[np.c_[i, i + q, i + q + 1], np.c_[i, i + q + 1, i + 1]]
        v = P.reshape(-1, 3)
        if mk.face_normals(v, f)[0][:, 2].mean() < 0:
            f = f[:, ::-1]
        N = mk.vertex_normals(v, f)
        # at the sides it takes over the shading of the cloth it meets
        dd, ii = outer.query(v, k=6)
        near = (M.N[kept[ii]] * (1 / (dd + .004))[..., None]).sum(1)
        near = ndimage.gaussian_filter((near / np.linalg.norm(near, axis=1, keepdims=True)).reshape(r, q, 3), (3, 1, 0)).reshape(-1, 3)
        side = np.maximum(np.clip((np.abs(v[:, 0] - v[:, 0].mean()) - wide * .62) / (wide * .36), 0, 1), np.clip((bottom + .052 - v[:, 1]) / .050, 0, 1))[:, None]
        N = N * (1 - side) + near * side
        M.F = np.r_[M.F, f + len(M.V)]
        M.V, M.N = np.r_[M.V, v], np.r_[M.N, N / np.linalg.norm(N, axis=1, keepdims=True)]
        M.UV = np.r_[M.UV, np.broadcast_to(uv, (len(f), 3, 2))]
        M.mi = np.r_[M.mi, np.full(len(f), 2)]
    print(f'  old strings: {int(gone.sum())} faces cut out')
    return np.r_[moved | string, np.ones(len(M.V) - n0, bool)]


def make(M, work):
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    from refine import image, textured
    from refine_steps import part, plain
    tree = BVHTree.FromPolygons([tuple(v) for v in M.V.tolist()], [tuple(f) for f in M.F.tolist()])
    col, nrm = braid()
    mat = textured('lace', image('lace', col, work), normal=image('lace-normal', nrm, work, 'Non-Color'), roughness=.88)
    dark = plain('lace-hole', (.006, .006, .006), .9)
    out = []

    def hit(x, y):
        h = tree.ray_cast(Vector((float(x), float(y), 1.5)), Vector((0, 0, -1)))
        return np.array(h[0]), np.array(h[1])

    for side, end, sway in ((-1, -.640, .012), (1, -.690, .008)):
        x0, y0 = side * EYELET[0], EYELET[1]
        c, _ = hit(x0, y0)
        n = np.mean([hit(x0 + a, y0 + b)[1] for a in (-.016, 0, .016) for b in (-.014, 0, .014)], 0)
        n /= np.linalg.norm(n)
        # the cord: out of the eyelet, over its rim, then down the chest
        y = np.linspace(y0 - .020, end, 90)
        t = (y0 - y) / (y0 - end)
        x = x0 - side * (sway * t - .006 * np.sin(t * math.pi * 1.4))
        z = np.array([hit(a, b)[0][2] for a, b in zip(x, y)])
        lie = z + R * .98
        z = lie.copy()
        for _ in range(60):                                            # taut enough to bridge the small folds
            z = np.maximum(ndimage.gaussian_filter1d(z, 5, mode='nearest'), lie)
        z = ndimage.gaussian_filter1d(z, 3, mode='nearest')
        start = np.stack([c - n * .012, c + n * .004, c + n * (R * 1.25) - [0, .0050, 0]])
        way = np.r_[start, np.c_[x, y, z][3:]]
        d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(way, axis=0), axis=1))]
        s = np.linspace(0, d[-1], 170)
        path = np.stack([np.interp(s, d, way[:, k]) for k in range(3)], 1)
        path = np.r_[path[:1], ndimage.gaussian_filter1d(path, 3.4, axis=0, mode='nearest')[1:]]
        pieces = [sweep(path, R)]
        # the knot: the cord wound twice and a half round itself, a little aslant
        tip = path[-1]
        down = path[-1] - path[-8]
        down /= np.linalg.norm(down)
        fwd = np.array([0, 0, 1.0]) - down * down[2]
        fwd /= np.linalg.norm(fwd)
        rgt = np.cross(down, fwd)
        a = np.linspace(-.35, 2.20, 120) * 2 * math.pi
        k = (a - a[0]) / (a[-1] - a[0])
        ease = np.sin(np.clip(np.minimum(k, 1 - k) / .16, 0, 1) * math.pi / 2)
        rr = R * (.35 + 1.12 * ease)
        mid = tip + fwd * R * .55
        coil = mid + (fwd[None] * np.cos(a)[:, None] + rgt[None] * np.sin(a)[:, None]) * rr[:, None]
        coil = coil + down * ((k - .5) * R * 3.8 + np.sin(a) * R * .30)[:, None]
        pieces.append(sweep(coil, R * .92))
        # the tail under it, cut and a little frayed
        L = .034
        q = np.linspace(0, 1, 40)
        tail = tip + down * (R * 1.4 + q * L)[:, None] + fwd * (R * (.45 - .35 * q))[:, None] + rgt * (side * .004 * q ** 2)[:, None]
        flare = R * (1 + .10 * np.clip((q - .6) / .4, 0, 1)) * np.sqrt(np.clip(1 - np.clip((q - .90) / .10, 0, 1) ** 2.4, .03, 1))
        pieces.append(sweep(tail, flare))
        vs, fs, ns, us, m = [], [], [], [], 0
        for V, F, N, uv in pieces:
            vs.append(V); fs.append(F + m); ns.append(N); us.append(uv); m += len(V)
        V, F, N, uv = (np.concatenate(v) for v in (vs, fs, ns, us))
        low = np.array([hit(a_, b_)[0][2] if tree.ray_cast(Vector((float(a_), float(b_), 1.5)), Vector((0, 0, -1)))[0] else -9 for a_, b_ in V[len(pieces[0][0]):, :2]])
        gap = (low + .0010 - V[len(pieces[0][0]):, 2]).max()
        if gap > 0:                                                    # the knot rests on the cloth, not in it
            V[len(pieces[0][0]):, 2] += gap * .8
        tag = 'L' if side < 0 else 'R'
        out.append(part(f'lace-{tag}', V, F, mat, N, uv[F]))
        # the eyelet: thread wound round a ring, close beside each other
        e1 = np.cross([0, 1.0, 0], n)
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(n, e1)
        A, B, stitches = 200, 8, 40
        th, ph = np.meshgrid(np.linspace(0, 2 * math.pi, A + 1), np.linspace(0, 2 * math.pi, B + 1), indexing='ij')
        lump = .84 + .16 * np.sqrt(np.abs(np.sin(th * stitches / 2 + np.cos(ph) * .5)))
        big, small = .0178, .0050
        rad = big + small * lump * np.cos(ph)
        up = small * .72 * lump * np.sin(ph) + .0012
        lay = c + rad[..., None] * (np.cos(th)[..., None] * e1 + np.sin(th)[..., None] * e2)
        # follow the cloth, which is not flat there
        off = np.array([[(np.array((tree.ray_cast(Vector((lay[i, 0] + n * .05).tolist()), Vector((-n).tolist()))[0] or Vector(lay[i, 0].tolist()))) - c) @ n] for i in range(A + 1)])
        off = ndimage.gaussian_filter1d(np.clip(off, -.006, .006), 8, axis=0, mode='wrap')
        V = (lay + n * (up + off)[..., None]).reshape(-1, 3)
        i = (np.arange(A)[:, None] * (B + 1) + np.arange(B)).ravel()
        F = np.r_[np.c_[i, i + B + 1, i + B + 2], np.c_[i, i + B + 2, i + 1]]
        fn, _ = mk.face_normals(V, F)
        mid = (c + big * (np.cos(th)[..., None] * e1 + np.sin(th)[..., None] * e2)).reshape(-1, 3)
        if ((V[F].mean(1) - mid[F].mean(1)) * fn).sum() < 0:
            F = F[:, ::-1]
        N = np.zeros_like(V)
        fn, ar = mk.face_normals(V, F)
        for q_ in range(3):
            np.add.at(N, F[:, q_], fn * ar[:, None])
        N = N.reshape(A + 1, B + 1, 3)
        N[0] = N[-1] = N[0] + N[-1]
        N[:, 0] = N[:, -1] = N[:, 0] + N[:, -1]
        N = N.reshape(-1, 3)
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)
        out.append(part(f'eyelet-{tag}', V, F, plain('eyelet', (.80, .77, .74), .8), N))
        a = np.linspace(0, 2 * math.pi, 32, endpoint=False)
        disc = np.r_[[c + n * .0016], c + n * .0016 + .0150 * (np.cos(a)[:, None] * e1 + np.sin(a)[:, None] * e2)]
        out.append(part(f'hole-{tag}', disc, np.c_[np.zeros(32, int), 1 + np.arange(32), 1 + (np.arange(32) + 1) % 32], dark))
    print(f'  laces: {sum(len(o.data.polygons) for o in out)} triangles')
    return out
