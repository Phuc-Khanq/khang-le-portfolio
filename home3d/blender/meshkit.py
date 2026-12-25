"""Small numpy mesh tools for refine.py: a triangle mesh with welded vertices and per-corner UVs.

M.V  (n,3) positions, glTF axes (y up, +z toward you)     M.N  (n,3) vertex normals
M.F  (m,3) vertex indices                                  M.UV (m,3,2) corner UVs (Blender's v up)
M.mi (m,)  material slot of each face
"""
import numpy as np
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import splu


class Mesh:
    def __init__(self, V, N, F, UV, mi):
        self.V, self.N, self.F, self.UV, self.mi = V, N, F, UV, mi

    def copy(self):
        return Mesh(self.V.copy(), self.N.copy(), self.F.copy(), self.UV.copy(), self.mi.copy())

    def keep(self, faces):
        self.F, self.UV, self.mi = self.F[faces], self.UV[faces], self.mi[faces]

    def compact(self):
        used, inv = np.unique(self.F, return_inverse=True)
        self.V, self.N, self.F = self.V[used], self.N[used], inv.reshape(-1, 3)
        return used


def face_normals(V, F):
    P = V[F]
    n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
    a = np.linalg.norm(n, axis=1)
    return n / np.maximum(a, 1e-15)[:, None], a / 2


def vertex_normals(V, F):
    """Angle-weighted vertex normals: even shading whatever the triangle sizes."""
    P = V[F]
    fn, _ = face_normals(V, F)
    out = np.zeros_like(V)
    for k in range(3):
        a, b = P[:, (k + 1) % 3] - P[:, k], P[:, (k + 2) % 3] - P[:, k]
        c = (a * b).sum(1) / np.maximum(np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1), 1e-15)
        np.add.at(out, F[:, k], fn * np.arccos(np.clip(c, -1, 1))[:, None])
    return out / np.maximum(np.linalg.norm(out, axis=1), 1e-15)[:, None]


def edges_of(F):
    """Unique edges (k,2) and each face's three edge ids, for corners 01, 12, 20."""
    e = np.sort(np.stack([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]], 1).reshape(-1, 2), 1)
    key = e[:, 0].astype(np.int64) * (F.max() + 1) + e[:, 1]
    _, first, inv = np.unique(key, return_index=True, return_inverse=True)
    return e[first], inv.reshape(-1, 3)


def adjacency(F, n):
    e, _ = edges_of(F)
    A = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    return A + A.T


def split_edges(M, E, FE, marked, curved=True, flat=None):
    """Split the marked edges at their middle and re-triangulate the faces around them. With `curved`
    the new point follows the surface the vertex normals describe, not the flat chord."""
    new = np.full(len(E), -1)
    ids = np.where(marked)[0]
    new[ids] = len(M.V) + np.arange(len(ids))
    a, b = E[ids, 0], E[ids, 1]
    pa, pb, na, nb = M.V[a], M.V[b], M.N[a], M.N[b]
    mid = (pa + pb) / 2
    if curved:
        d = pb - pa
        L = np.linalg.norm(d, axis=1, keepdims=True)
        off = ((d * nb).sum(1, keepdims=True) * nb - (d * na).sum(1, keepdims=True) * na) / 8
        o = np.linalg.norm(off, axis=1, keepdims=True)
        off *= np.minimum(1, 0.12 * L / np.maximum(o, 1e-12))
        off[(na * nb).sum(1) < 0.3] = 0          # a crease stays a crease
        if flat is not None:
            off[flat[a] | flat[b]] = 0
        mid = mid + off
    nn = na + nb
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    M.V, M.N = np.r_[M.V, mid], np.r_[M.N, nn]
    m = marked[FE]
    cnt = m.sum(1)
    outF, outU, outI = [M.F[cnt == 0]], [M.UV[cnt == 0]], [M.mi[cnt == 0]]

    def emit(F, U, I, tris):
        for t in tris:
            outF.append(F[:, t]); outU.append(U[:, t]); outI.append(I)

    for c in (1, 2, 3):
        for r in range(3):                       # rotate so the pattern starts at corner 0
            if c == 3 and r:
                continue
            pat = {1: [True, False, False], 2: [True, True, False], 3: [True] * 3}[c]
            sel = np.where((np.roll(m, -r, 1) == pat).all(1) & (cnt == c))[0]
            if not len(sel):
                continue
            F = np.roll(M.F[sel], -r, 1); U = np.roll(M.UV[sel], -r, 1); X = new[np.roll(FE[sel], -r, 1)]
            F6 = np.c_[F, X]                      # corners 0 1 2, midpoints 3 (01) 4 (12) 5 (20)
            U6 = np.concatenate([U, (U + np.roll(U, -1, 1)) / 2], 1)
            tris = {1: [[0, 3, 2], [3, 1, 2]], 2: [[3, 1, 4], [0, 3, 4], [0, 4, 2]],
                    3: [[0, 3, 5], [3, 1, 4], [5, 4, 2], [3, 4, 5]]}[c]
            emit(F6, U6, M.mi[sel], tris)
    M.F, M.UV, M.mi = np.concatenate(outF), np.concatenate(outU), np.concatenate(outI)
    return ids, new[ids]


def refine(M, target, curved=True, rounds=14, flat=None):
    """Split edges until each is shorter than target(positions) at both ends (inf = leave alone).
    Only an edge that is the longest in one of its faces splits, which keeps the triangles plump."""
    for _ in range(rounds):
        E, FE = edges_of(M.F)
        L = np.linalg.norm(M.V[E[:, 0]] - M.V[E[:, 1]], axis=1)
        t = target(M)
        want = L > np.maximum(t[E[:, 0]], t[E[:, 1]])
        longest = np.zeros(len(E), bool)
        longest[FE[np.arange(len(FE)), L[FE].argmax(1)]] = True
        mark = want & longest
        if not mark.any():
            break
        split_edges(M, E, FE, mark, curved, flat(M) if flat else None)
    return M


def harmonic(F, n, values, free, power=1):
    """Fill `values` at the free vertices so they blend smoothly from the fixed ones around them
    (power 1: colours; power 2: positions, keeps the slope as well)."""
    A = adjacency(F, n)
    d = np.asarray(A.sum(1)).ravel()
    L = diags(1.0 / np.maximum(d, 1)) @ A - diags((d > 0).astype(float))
    K = (L.T @ L if power == 2 else -L).tocsr()
    f = np.where(free & (d > 0))[0]
    x = np.where(~free)[0]
    out = values.astype(float).copy()
    if len(f):
        rhs = -(K[f][:, x] @ out[x])
        out[f] = splu((K[f][:, f] + diags(np.full(len(f), 1e-9))).tocsc()).solve(np.asarray(rhs))
    return out


def smooth(V, F, w, rounds=10, lam=0.5, mu=-0.53, slide=None):
    """Taubin smoothing with a per-vertex weight: irons out bumps without shrinking the shape."""
    A = adjacency(F, len(V))
    d = np.maximum(np.asarray(A.sum(1)).ravel(), 1)[:, None]
    V0, V = V, V.copy()
    for _ in range(rounds):
        for k in (lam, mu):
            V += (A @ V / d - V) * (k * w)[:, None]
    out = along_normals(V0, V, F)
    return out if slide is None else out + (V - out) * slide[:, None]      # slide 0..1: plain-coloured points may move freely


def along_normals(V0, V, F):
    """Keep only the in-and-out part of a move: a point that slides sideways drags the paint with it."""
    A = adjacency(F, len(V0))
    n = vertex_normals(V0, F)
    for _ in range(3):
        n = A @ n + n
        n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
    return V0 + n * ((V - V0) * n).sum(1, keepdims=True)


def boundary_loops(F):
    de = np.r_[F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]
    S = set(map(tuple, de.tolist()))
    border = [(i, j) for i, j in S if (j, i) not in S]
    nxt = {}
    for i, j in border:
        nxt.setdefault(i, []).append(j)
    used, loops = set(), []
    for i, j in border:
        if (i, j) in used:
            continue
        L, c, n = [i], i, j
        while True:
            used.add((c, n))
            if n == i:
                break
            L.append(n)
            o = [k for k in nxt.get(n, []) if (n, k) not in used]
            if not o:
                L = None
                break
            c, n = n, o[0]
        if L and len(L) >= 3:
            loops.append(L)
    return loops


def raster_uv(UV, attrs, size, pad=0.75, cover=None):
    """The texels each UV triangle covers, in batches: yields (rows, cols, interpolated attributes).
    `pad` texels of overlap fill the gutter, so no background shows at a chart's edge. With `cover` (the
    texels that belong to some chart) the overlap never spills into a neighbouring chart."""
    T = np.stack([UV[..., 0] * size, (1 - UV[..., 1]) * size], -1)
    lo = np.floor(T.min(1) - pad).astype(int)
    span = (np.ceil(T.max(1) + pad).astype(int) - lo).max(1) + 1
    a, b, c = T[:, 0], T[:, 1], T[:, 2]
    den = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    ok = (np.abs(den) > 1e-9) & (span <= 600)
    ln = np.maximum(np.stack([np.linalg.norm(b - c, axis=1), np.linalg.norm(c - a, axis=1), np.linalg.norm(a - b, axis=1)], 1), 1e-9)
    prev = 0
    for s in (4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 200, 300, 600):
        ids = np.where(ok & (span > prev) & (span <= s))[0]
        prev = s
        gy, gx = np.mgrid[0:s, 0:s].reshape(2, -1)
        step = max(1, 1200000 // (s * s))
        for k in range(0, len(ids), step):
            i = ids[k:k + step]
            X, Y = lo[i, 0, None] + gx, lo[i, 1, None] + gy
            xs, ys, D = X + .5, Y + .5, den[i, None]
            A, B, C = a[i, None], b[i, None], c[i, None]
            w1 = ((B[..., 1] - C[..., 1]) * (xs - C[..., 0]) + (C[..., 0] - B[..., 0]) * (ys - C[..., 1])) / D
            w2 = ((C[..., 1] - A[..., 1]) * (xs - C[..., 0]) + (A[..., 0] - C[..., 0]) * (ys - C[..., 1])) / D
            w = np.stack([w1, w2, 1 - w1 - w2], -1)
            ins = (w * (np.abs(D) / ln[i])[:, None] > -pad).all(-1)
            f, q = np.nonzero(ins)
            if not len(f):
                continue
            w, row, col = w[f, q], Y[f, q] % size, X[f, q] % size
            if cover is not None:
                own = (w > -1e-6).all(1) | ~cover[row, col]
                w, row, col, f = w[own], row[own], col[own], f[own]
            w = np.clip(w, 0, 1)
            w /= w.sum(1, keepdims=True)
            yield row, col, (w[:, :, None] * attrs[i[f]]).sum(1)


def owners(UV, ids, size):
    """Which face uses each texel (-1: none)."""
    m = np.full((size, size), -1, np.int32)
    at = np.repeat(ids.astype(float)[:, None, None], 3, 1)
    for r, c, v in raster_uv(UV, at, size, pad=0.0):
        m[r, c] = np.rint(v[:, 0]).astype(np.int32)
    return m


def fill_gutters(img, cover, reach=12):
    """Carry each chart's edge colour into the empty texels around it, so filtering never mixes in a stranger."""
    from scipy.ndimage import distance_transform_edt
    d, (r, c) = distance_transform_edt(~cover, return_indices=True)
    m = (d > 0) & (d <= reach)
    img[m] = img[r[m], c[m]]


def polyline_sd(P, poly):
    """Signed distance from points P (n,2) to a closed polygon: negative inside."""
    a, b = poly, np.roll(poly, -1, 0)
    out = np.empty(len(P))
    for s in range(0, len(P), 4000):
        p = P[s:s + 4000, None]
        ab = b - a
        t = np.clip(((p - a) * ab).sum(-1) / np.maximum((ab ** 2).sum(-1), 1e-18), 0, 1)
        d = np.linalg.norm(p - (a + t[..., None] * ab), axis=-1).min(1)
        y = p[..., 1]
        up = (a[:, 1] <= y) != (b[:, 1] <= y)
        xi = a[:, 0] + (y - a[:, 1]) * ab[:, 0] / np.where(np.abs(ab[:, 1]) < 1e-15, 1e-15, ab[:, 1])
        ins = (up & (p[..., 0] < xi)).sum(1) % 2 == 1
        out[s:s + 4000] = np.where(ins, -d, d)
    return out


def contours(field, level=0.0):
    """Closed contour lines of a 2D array (marching squares), as (k,2) arrays of (col, row)."""
    f = field - level
    f = np.where(f == 0, 1e-9, f)
    H, W = f.shape
    s = f > 0
    seg = {}
    ys, xs = np.nonzero((s[:-1, :-1] != s[:-1, 1:]) | (s[:-1, :-1] != s[1:, :-1]) | (s[:-1, :-1] != s[1:, 1:]))
    pt = {}

    def cross(y0, x0, y1, x1):
        k = (y0, x0, y1, x1)
        if k not in pt:
            t = f[y0, x0] / (f[y0, x0] - f[y1, x1])
            pt[k] = (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
        return k

    for y, x in zip(ys.tolist(), xs.tolist()):
        c = [s[y, x], s[y, x + 1], s[y + 1, x + 1], s[y + 1, x]]
        e = [(y, x, y, x + 1), (y, x + 1, y + 1, x + 1), (y + 1, x, y + 1, x + 1), (y, x, y + 1, x)]
        hit = [cross(*e[i]) for i in range(4) if c[i] != c[(i + 1) % 4]]
        for i in range(0, len(hit) - 1, 2):
            seg.setdefault(hit[i], []).append(hit[i + 1])
            seg.setdefault(hit[i + 1], []).append(hit[i])
    out, seen = [], set()
    for k in seg:
        if k in seen:
            continue
        L, c = [k], k
        seen.add(k)
        while True:
            n = [q for q in seg[c] if q not in seen]
            if not n:
                break
            c = n[0]
            seen.add(c)
            L.append(c)
        if len(L) > 8:
            out.append(np.array([pt[q] for q in L]))
    return out


def resample(poly, n):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[poly, poly[:1]], axis=0), axis=1))]
    t = np.linspace(0, d[-1], n, endpoint=False)
    c = np.r_[poly, poly[:1]]
    return np.c_[np.interp(t, d, c[:, 0]), np.interp(t, d, c[:, 1])]
