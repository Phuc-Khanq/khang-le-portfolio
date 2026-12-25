"""His teeth and grill, modelled new: the generated ones were one dented sheet with brown specks.

Every tooth is its own crown (outline pushed out to a soft dome, with the faint grooves of a front tooth),
standing on the arch the old teeth stood on, with the same widths. The old sheet moves back and becomes
the gum and the dark of the mouth. The grill keeps its design, a triangle with an eye, as real relief.
Model units, y up, facing +z; `s` runs along the arch, 0 in the middle, negative on his right."""
import math

import numpy as np
from scipy import ndimage
from scipy.interpolate import PchipInterpolator

import meshkit as mk
from marks import curve, leaf, ring

LIP_UP = PchipInterpolator([-.160, -.140, -.110, -.085, -.060, -.030, 0, .050, .085, .110, .140, .165],
                           [.0610, .0660, .0665, .0640, .0560, .0465, .0436, .0450, .0465, .0500, .0570, .0650])
LIP_LOW = PchipInterpolator([-.160, -.140, -.110, -.090, -.060, -.030, 0, .030, .060, .090, .110, .140, .165],
                            [.0560, .0380, .0130, .0010, -.0120, -.0175, -.0190, -.0175, -.0120, .0010, .0130, .0380, .0600])


class Arch:
    def __init__(self, xs, zs):
        f = PchipInterpolator(np.r_[-np.array(xs[:0:-1]), xs], np.r_[zs[:0:-1], zs])
        self.x = np.linspace(-xs[-1], xs[-1], 1201)
        self.z = ndimage.gaussian_filter1d(f(self.x), 40, mode='nearest')
        d = np.hypot(np.diff(self.x), np.diff(self.z))
        self.s = np.r_[0, np.cumsum(d)] - d.sum() / 2

    def at(self, s):
        """(x, z) on the arch and the outward direction there."""
        x, z = np.interp(s, self.s, self.x), np.interp(s, self.s, self.z)
        dx = np.interp(s + .002, self.s, self.x) - np.interp(s - .002, self.s, self.x)
        dz = np.interp(s + .002, self.s, self.z) - np.interp(s - .002, self.s, self.z)
        n = np.hypot(dx, dz)
        return x, z, -dz / n, dx / n

    def s_of(self, x):
        return float(np.interp(x, self.x, self.s))


UPPER = Arch([0, .025, .05, .07, .09, .11, .13, .15, .165], [.4745, .4725, .4625, .4515, .4350, .4140, .3830, .3450, .3100])
LOWER = Arch([0, .03, .05, .07, .09, .11, .13], [.4590, .4560, .4480, .4360, .4180, .3930, .3600])

# half outlines, (across, up from the biting edge), 1 = half width / height
SHAPES = {
    'incisor': [(0, .000), (.55, .002), (.84, .022), (.97, .095), (1.0, .27), (.995, .47), (.955, .68), (.84, .86), (.52, .975), (0, 1)],
    'lateral': [(0, .000), (.45, .006), (.77, .036), (.95, .125), (1.0, .30), (.99, .50), (.935, .71), (.79, .88), (.47, .98), (0, 1)],
    'canine': [(0, -.022), (.32, .008), (.68, .068), (.93, .180), (1.0, .34), (.985, .54), (.915, .74), (.75, .90), (.44, .985), (0, 1)],
    'premolar': [(0, -.008), (.40, .010), (.75, .058), (.95, .165), (1.0, .33), (.99, .53), (.925, .73), (.77, .89), (.45, .98), (0, 1)],
    'lower': [(0, .000), (.62, .002), (.88, .020), (.97, .085), (1.0, .24), (.985, .48), (.92, .70), (.78, .88), (.46, .98), (0, 1)],
}


class Tooth:
    K, RINGS = 52, 13

    def __init__(self, arch, x0, x1, edge, root, kind, cell, turn=0.0, out=0.0):
        self.arch, self.kind, self.cell, self.turn, self.out = arch, kind, cell, turn, out
        s0, s1 = arch.s_of(x0), arch.s_of(x1)
        self.s, self.w = (s0 + s1) / 2, abs(s1 - s0) / 2 - .00035
        self.edge, self.h = edge, root - edge                       # h < 0 for the lower row: it grows down
        self.T = .0094 if kind != 'lower' else .0074
        half = curve(SHAPES[kind], 14)
        p = np.r_[half, (half * [-1, 1])[::-1][1:-1]] * [1, 1]
        p = p - [0, .45]
        a = np.unwrap(np.arctan2(p[:, 1] * abs(self.h), p[:, 0] * self.w))
        if a[-1] < a[0]:
            a, p = a[::-1], p[::-1]
        self.a = np.linspace(0, 2 * math.pi, 361)
        r = np.hypot(p[:, 0] * self.w, p[:, 1] * abs(self.h))
        self.r = np.interp(self.a, a % (2 * math.pi), r, period=2 * math.pi)

    def dome(self, p, q):
        """Height of the front surface over the outline plane at (across, up from the middle), in model units."""
        ang = np.arctan2(q, p) % (2 * math.pi)
        k = np.clip(np.hypot(p, q) / np.interp(ang, self.a, self.r), 0, 1)
        u, v = p / self.w, q / abs(self.h) + .45
        z = self.T * np.clip(1 - k ** 3.4, 0, 1) ** .62
        z = z - .0052 * np.clip(v - .25, 0, 1) ** 2 - .0012 * np.clip(.35 - v, 0, 1) ** 2 * 8
        if self.kind in ('incisor', 'lateral', 'lower'):
            for c in (-.34, .34):
                z = z - .00055 * np.exp(-((u - c) / .15) ** 2) * np.clip(1 - v * 1.5, 0, 1) * (1 - k ** 6)
        else:
            z = z + .0011 * np.exp(-(u / .26) ** 2) * (1 - k ** 4)       # the ridge down a canine
        return z

    def place(self, p, q, z):
        """Local (across, up from the middle, out) to the model."""
        x, zz, nx, nz = self.arch.at(self.s + p)
        lift = z - self.T + self.out + self.turn * p
        y = self.edge + (q / abs(self.h) + .45) * self.h
        return np.stack([x + nx * lift, y, zz + nz * lift], -1)

    def mesh(self):
        t = 1 - (1 - np.linspace(0, 1, self.RINGS + 1)[1:]) ** 1.9
        a = np.linspace(0, 2 * math.pi, self.K, endpoint=False)
        R = np.interp(a, self.a, self.r)
        p, q = (t[:, None] * R * np.cos(a)).ravel(), (t[:, None] * R * np.sin(a)).ravel()
        z = self.dome(p, q)
        side = np.concatenate([[k * .985 * R * np.cos(a), k * .985 * R * np.sin(a), np.full(self.K, d)] for k, d in ((1, -.004), (.97, -.013))], 1)
        P, Q, Z = np.r_[0, p, side[0]], np.r_[0, q, side[1]], np.r_[self.dome(np.zeros(1), np.zeros(1)), z, side[2]]
        V = self.place(P, Q, Z)
        K, F = self.K, []
        i = np.arange(K)
        j = (i + 1) % K
        F.append(np.c_[np.zeros(K, int), 1 + i, 1 + j])
        for n in range(self.RINGS + 1):
            b, c = 1 + n * K, 1 + (n + 1) * K
            F += [np.c_[b + i, c + i, c + j], np.c_[b + i, c + j, b + j]]
        F = np.concatenate(F)
        fn, ar = mk.face_normals(V, F)
        _, _, nx, nz = self.arch.at(self.s)
        if (fn * ar[:, None]).sum(0) @ np.array([nx, 0, nz]) < 0:
            F = F[:, ::-1]
        uv = np.stack([np.clip(P / self.w * .5 + .5, 0, 1), np.clip(Q / abs(self.h) + .45, 0, 1)], 1) * .94 + .03
        col, row = self.cell % 6, self.cell // 6
        return V, F, (uv + [col, row]) / [6, 4]


def rows():
    up, low = [], []
    xs = [0, .0427, .0795, .1143, .1345, .1500]
    edge = [.0050, .0088, .0160, .0250, .0330]
    root = [.0560, .0610, .0700, .0720, .0730]
    kinds = ['incisor', 'lateral', 'canine', 'premolar', 'premolar']
    lx = [0, .0305, .0620, .0860, .1080, .1240]
    ledge = [.0048, .0066, .0105, .0180, .0270]
    g = np.random.default_rng(5)
    for side in (-1, 1):
        for i in range(5):
            wob = g.normal(size=4)
            up.append(Tooth(UPPER, side * xs[i], side * xs[i + 1], edge[i] + wob[0] * .0004, root[i], kinds[i], len(up), wob[1] * .012, wob[2] * .0003))
            low.append(Tooth(LOWER, side * lx[i], side * lx[i + 1], ledge[i] + wob[3] * .0005, ledge[i] - .040, 'lower' if i < 3 else 'premolar', 10 + len(low), wob[0] * .02, wob[1] * .0004))
    return up, low


def enamel(size=2048):
    """One picture for all teeth, a cell each: ivory, warmer at the gum, cool and clear at the edge."""
    g = np.random.default_rng(9)
    H, W = size // 4, size // 6
    img = np.zeros((size, size, 3), np.float32)
    v, u = np.mgrid[0:H, 0:W]
    u, v = (u + .5) / W * 2 - 1, 1 - (v + .5) / H                       # v: 0 at the biting edge
    for n in range(24):
        s = lambda sy, sx: (lambda a: a / a.std())(ndimage.gaussian_filter(g.normal(size=(H, W)), (sy, sx)))
        body = np.array([239, 229, 209.]) + g.normal() * np.array([2, 2.4, 3.2])
        neck, clear = np.array([226, 202, 168.]), np.array([211, 214, 214.])
        c = body[None, None] * np.ones((H, W, 1))
        k = np.clip((v - .52) / .42, 0, 1)[..., None] ** 1.6
        c = c * (1 - k * .75) + neck * k * .75
        rim = np.clip(1 - (v + .012 * s(20, 14)) / .17, 0, 1)[..., None] ** 1.3
        c = c * (1 - rim * .62) + clear * rim * .62
        c += (s(60, 2.6) * .8 + s(30, 9) * 1.5 + s(1.1, 1.1) * .55)[..., None]        # fine lines down the enamel
        c += (np.sin((v + .01 * s(40, 40)) * 210) * .7 * np.clip(v * 1.4, 0, 1))[..., None]      # growth lines across
        dark = np.clip((np.abs(u) - .80) / .2, 0, 1)[..., None] ** 2
        c = c * (1 - dark * np.array([.08, .17, .27]))
        r, q = 3 - n // 6, n % 6
        img[r * H:(r + 1) * H, q * W:(q + 1) * W] = c
    return img


def push_back(M):
    """The old teeth step back behind the new ones. Returns how much each point belongs to the inside of the mouth."""
    x, y, z = M.V.T
    X = np.clip(x, -.159, .164)
    inside = np.minimum(LIP_UP(X) - y, y - LIP_LOW(X))
    inside = np.where((np.abs(x) < .158) & (z > .28), inside, -1)
    k = np.clip((inside + .0012) / .0050, 0, 1)
    k = k * k * (3 - 2 * k)
    M.V[:, 2] -= k * .021
    N = mk.vertex_normals(M.V, M.F)
    M.N[k > 0] = N[k > 0]
    return k


def gum(up):
    """A soft pink ridge the upper teeth grow out of; it shows as the small points between their necks."""
    s = np.linspace(UPPER.s_of(-.150), UPPER.s_of(.150), 260)
    v = np.linspace(0, 1, 12)
    mid = np.array([t.s for t in up])
    o = np.argsort(mid)
    roots = PchipInterpolator(mid[o], np.array([t.edge + t.h for t in up])[o], extrapolate=True)(s)
    near = np.min(np.abs(s[:, None] - np.array([[t.s - t.w, t.s + t.w] for t in up]).ravel()), 1)     # to the nearest gap
    point = np.exp(-(near / .0062) ** 2)
    low = roots - .0095 - .0125 * point
    y = low[:, None] + (roots + .012 - low)[:, None] * v
    lift = -.0040 - .0062 * (1 - v) ** 3 + .0014 * np.sin(math.pi * np.clip(v * 1.1, 0, 1)) + .0016 * point[:, None] * (1 - v)
    x, z, nx, nz = UPPER.at(s)
    V = np.stack([x[:, None] + nx[:, None] * lift, y, z[:, None] + nz[:, None] * lift], -1).reshape(-1, 3)
    n, k = len(s), len(v)
    i = (np.arange(n - 1)[:, None] * k + np.arange(k - 1)).ravel()
    F = np.r_[np.c_[i, i + k, i + k + 1], np.c_[i, i + k + 1, i + 1]]
    fn, _ = mk.face_normals(V, F)
    return V, F if fn[:, 2].mean() > 0 else F[:, ::-1]


# ---------------------------------------------------------------- the grill

def triangle(k=1.0, n=220):
    """The grill's outline, one high: a triangle with bowed sides and round corners. k shrinks it evenly inward."""
    half = curve([(0, .500), (.085, .425), (.235, .150), (.365, -.170), (.395, -.330), (.335, -.425), (.180, -.468), (0, -.480)], 14)
    p = mk.resample(np.r_[half, (half * [-1, 1])[::-1][1:-1]], n)
    p = ndimage.gaussian_filter1d(p, 1.6, axis=0, mode='wrap')
    if k:
        t = np.roll(p, -1, 0) - np.roll(p, 1, 0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        nrm = np.c_[t[:, 1], -t[:, 0]]
        if ((p - p.mean(0)) * nrm).sum() > 0:
            nrm = -nrm
        p = p + nrm * k
        for _ in range(3):
            p = ndimage.gaussian_filter1d(p, 1.2, axis=0, mode='wrap')
    return p


def almond(w, h, at=(0, 0), n=26):
    t = np.linspace(0, 1, n)
    up = np.c_[(t - .5) * w, np.sin(math.pi * t) ** .85 * h * .56]
    lo = np.c_[(t - .5) * w, -np.sin(math.pi * t) ** .95 * h * .44]
    return np.r_[up, lo[-2:0:-1]] + at


def grill(tooth, size, part, bright, brushed):
    from refine_steps import relief
    eye = np.array([0, -.135])
    inner = triangle(.112)
    # rays from the eye to the frame
    rays = []
    for a in np.linspace(0, 2 * math.pi, 28, endpoint=False) + math.pi / 2:
        d = np.array([math.cos(a), math.sin(a)])
        q = inner - eye
        far = np.max(np.where(np.abs(q @ [-d[1], d[0]]) < .012, q @ d, 0))
        near = .205 * .100 / math.hypot(.100 * d[0], .205 * d[1]) + .030
        if far - near > .04:
            rays.append(dict(loops=[leaf(eye + d * near, eye + d * (far - .012), .026, n=9)], lift=0))
    flat = [(dict(loops=[triangle(.012)], lift=0.0), .0016, .0008)]
    shiny = [
        ([dict(loops=[triangle(0), triangle(.070)], lift=.0016)], .0012, .0011),
        ([dict(loops=[triangle(.100), triangle(.112)], lift=.0024)], .0002, .00022),
        (rays, .00022, .00026),
        ([dict(loops=[almond(.400, .200, eye), almond(.325, .138, eye)], lift=.0026)], .0004, .0005),
        ([dict(loops=[ring(.0640, 40, eye), ring(.0440, 40, eye)], lift=.0027)], .0003, .0004),
        ([dict(loops=[ring(.0235, 28, eye)], lift=.0027)], .0003, .0005),
        ([dict(loops=[leaf(eye + (-.185, .062), eye + (.185, .062), .022, .085, 30)], lift=.0024)], .0002, .00025),
        ([dict(loops=[leaf(eye + (-.130, -.085), eye + (.130, -.085), .014, -.040, 24)], lift=.0024)], .0002, .0002),
    ]
    shiny[2] = ([dict(p, lift=.0021) for p in rays], .0002, .00024)

    def wrap(V, N):
        """Lay the flat relief on the tooth: along the arch, over a calm version of the crown."""
        p, q = V[:, 0], V[:, 1]
        dome = lambda p, q: float(tooth.dome(np.zeros(1), np.zeros(1))[0]) + .0010 - 4.2 * p ** 2 - 2.6 * (q - .002) ** 2
        P = tooth.place(p, q, dome(p, q) + V[:, 2])
        _, _, nx, nz = tooth.arch.at(tooth.s + p)
        out = np.stack([nx, np.zeros_like(nx), nz], 1)
        right = np.stack([nz, np.zeros_like(nx), -nx], 1)
        n = N[:, :1] * right + N[:, 1:2] * [0, 1.0, 0] + N[:, 2:3] * (out + right * (8.4 * p)[:, None] + np.array([0, 1.0, 0]) * (5.2 * (q - .002))[:, None])
        return P, n / np.linalg.norm(n, axis=1, keepdims=True)

    out = []
    for name, group, mat in (('grill-field', flat, brushed), ('grill-relief', shiny, bright)):
        vs, fs, ns, k = [], [], [], 0
        for pcs, ext, bev in group:
            V, F, N = relief(pcs if isinstance(pcs, list) else [pcs], size, ext, bev, .0007)
            vs.append(V); fs.append(F + k); ns.append(N); k += len(V)
        if name == 'grill-relief':                                   # a row of beads between frame and line
            path = mk.resample(triangle(.085) * size, 74)
            a, b = np.meshgrid(np.linspace(0, math.pi / 2, 4), np.linspace(0, 2 * math.pi, 10, endpoint=False), indexing='ij')
            n = np.stack([np.sin(a) * np.cos(b), np.sin(a) * np.sin(b), np.cos(a)], -1).reshape(-1, 3)
            i = np.arange(3)[:, None] * 10 + np.arange(10)
            j = np.arange(3)[:, None] * 10 + (np.arange(10) + 1) % 10
            f = np.concatenate([np.stack([i, i + 10, j + 10], -1).reshape(-1, 3), np.stack([i, j + 10, j], -1).reshape(-1, 3)])
            for c in path:
                vs.append(n * .00066 + [c[0], c[1], .0023]); fs.append(f + k); ns.append(n); k += len(n)
        V, F, N = np.concatenate(vs), np.concatenate(fs), np.concatenate(ns)
        P, N = wrap(V, N)
        fn, _ = mk.face_normals(P, F)
        bad = (fn * N[F].mean(1)).sum(1) < 0
        F[bad] = F[bad][:, ::-1]
        out.append(part(name, P, F, mat, N))
    return out


def build(M, work):
    """New teeth, gum and grill on a body whose old teeth were pushed back. Returns objects."""
    import bpy
    from mathutils.bvhtree import BVHTree
    from refine import image, textured
    from refine_steps import front_of, part, plain
    front = front_of(BVHTree.FromPolygons([tuple(v) for v in M.V.tolist()], [tuple(f) for f in M.F.tolist()]))
    up, low = rows()

    def tuck(V):                                                     # nothing may show through a lip
        X = np.clip(V[:, 0], -.159, .164)
        deep = np.maximum(V[:, 1] - LIP_UP(X), LIP_LOW(X) - V[:, 1])      # how far past the lip's edge
        for i in np.where(deep > .0045)[0]:                              # right at the edge the lip just lies on the tooth
            z = front(V[i, 0], V[i, 1])
            if z is not None and V[i, 2] > z - .0022:
                V[i, 2] = z - .0022
        return V
    mat = textured('teeth', image('teeth', enamel(), work), roughness=.17)
    out, vs, fs, uvs, k = [], [], [], [], 0
    for t in up + low:
        V, F, uv = t.mesh()
        vs.append(tuck(V)); fs.append(F + k); uvs.append(uv); k += len(V)
    V, F, uv = np.concatenate(vs), np.concatenate(fs), np.concatenate(uvs)
    out.append(part('teeth', V, F, mat, None, uv[F]))
    V, F = gum(up)
    out.append(part('gum', tuck(V), F, plain('gum', (.52, .165, .14), .32)))
    for ob in [o for o in bpy.data.objects if o.name.startswith('Grill')]:
        bpy.data.objects.remove(ob, do_unlink=True)
    canine = up[2]
    bright, brushed = plain('grill-bright', (.86, .87, .89), .13, 1.0), plain('grill-brushed', (.58, .59, .62), .38, 1.0)
    out += grill(canine, .0475, part, bright, brushed)
    print(f'  mouth: {len(up) + len(low)} teeth, {sum(len(o.data.polygons) for o in out)} triangles with gum and grill')
    return out
