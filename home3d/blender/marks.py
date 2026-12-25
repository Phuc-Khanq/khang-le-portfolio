"""Khang's own marks as shapes: the star eye and the metal logos on the glasses.

The outlines come from his artwork: the 518 star square and the X from the 518 poster, the star eye
from the same poster and the Gia Di cover, LX in the site's handwriting. Outlines are polygons in a
box about 1 high, y up, centred on 0. mark(style) returns a list of loops; nested loops are holes."""
import json
import math
import os

import numpy as np

import meshkit as mk

HERE = os.path.dirname(os.path.abspath(__file__))
SHAPES = os.path.join(HERE, 'models', 'khang', 'marks.json')     # traced once by trace_marks.py

# the slanted star that stands for the 1 in his 518 logo (poster pixels, y down)
STAR_518 = np.array([(235, 38), (265, 155), (400, 152), (325, 212), (378, 430), (265, 218), (47, 218), (252, 160)], float)


def unit(p, flip=True):
    p = np.asarray(p, float) * ([1, -1] if flip else [1, 1])
    lo, hi = p.min(0), p.max(0)
    return (p - (lo + hi) / 2) / (hi - lo).max()


def star(points=5, inner=.42):
    a = np.pi / 2 + np.arange(points * 2) * np.pi / points
    r = np.where(np.arange(points * 2) % 2 == 0, .5, .5 * inner)
    return np.c_[np.cos(a) * r, np.sin(a) * r]


def curve(pts, n=16):
    """A smooth line through the points (Catmull-Rom)."""
    p = np.asarray(pts, float)
    p = np.r_[2 * p[:1] - p[1:2], p, 2 * p[-1:] - p[-2:-1]]
    t = np.linspace(0, 1, n, endpoint=False)[:, None]
    out = [.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3)
           for a, b, c, d in zip(p, p[1:], p[2:], p[3:])]
    return np.r_[np.concatenate(out), p[-2:-1]]


def leaf(a, b, width, bend=0.0, n=14):
    """A pointed leaf from a to b, widest a little before the middle."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.linspace(0, 1, n)[:, None]
    d = b - a
    side = np.array([-d[1], d[0]]) / np.linalg.norm(d)
    mid = a + d * t + side * (np.sin(math.pi * t) * bend)
    w = np.sin(math.pi * t ** .8) * width / 2
    return np.r_[mid + side * w, (mid - side * w)[-2:0:-1]]


def ring(r, n=40, at=(0, 0)):
    a = np.linspace(0, 2 * math.pi, n, endpoint=False)
    return np.c_[np.cos(a) * r + at[0], np.sin(a) * r + at[1]]


def gothic():
    """Our own gothic cross: four broad arms that flare into a pointed bud between two curled tips, a groove
    down each arm and a ringed boss. Pieces of {loops, lift}."""
    half = np.r_[curve([(.082, .082), (.066, .165), (.082, .255), (.132, .335), (.224, .392)])[:-1],
                 curve([(.224, .392), (.166, .422), (.106, .414)], 10)[:-1],
                 curve([(.106, .414), (.078, .462), (0, .540)], 12)[:-1]]
    arm = np.r_[half, [(0, .540)], (half * [-1, 1])[::-1]]
    turn = lambda p, q: np.asarray(p) @ np.array([[math.cos(q), math.sin(q)], [-math.sin(q), math.cos(q)]])
    body = np.concatenate([turn(arm[:-1], -k * math.pi / 2) for k in range(4)])
    grooves = [turn(g, k * math.pi / 2) for k in range(4) for g in (leaf((0, .150), (0, .435), .036), leaf((.050, .275), (.150, .388), .024, -.012), leaf((-.050, .275), (-.150, .388), .024, .012))]
    return [dict(loops=[body] + grooves, lift=0.0), dict(loops=[ring(.112), ring(.070)], lift=.0010), dict(loops=[ring(.044)], lift=.0010)]


def flourish(length, height):
    """The hinge plate's ornament, in model units: a gothic cross stretched along the arm, with leaves
    growing in from each end plate and curling over and under it."""
    k = height / 1.08
    out = [dict(loops=[l * k * [1.22, 1.0] for l in p['loops']], lift=p['lift']) for p in gothic()]
    for s in (-1, 1):
        x = s * length / 2
        for reach, y0, y1, w, bend in ((.17, 0, 0, .0074, 0), (.33, .20, .44, .0066, .0030), (.33, -.20, -.44, .0066, -.0030), (.20, .40, .47, .0046, .0012), (.20, -.40, -.47, .0046, -.0012)):
            out.append(dict(loops=[leaf((x * 1.05, y0 * height), (x - s * reach * length, y1 * height), w, bend * s)], lift=-.0002))
    return out


def pieces(style):
    """Every mark as pieces: {loops: [outline, hole, ...], lift: how much higher it sits}."""
    return gothic() if style == 'gothic' else [dict(loops=[l], lift=0.0) for l in mark(style)]


def mark(style):
    if style == 'star518':
        return [unit(STAR_518)]
    if style == 'star':
        return [star()]
    return [np.array(l) for l in json.load(open(SHAPES, encoding='utf-8'))[style]]


# ---------------------------------------------------------------- the star eye

EYES = {
    # bold: the whole eye goes black and the star shines, as on the 518 poster
    'poster': dict(ball=(9, 9, 11), star='star', size=1.55, color=(255, 253, 240), glow=1.0),
    # bold: black eye, the sharp slanted star out of the 518 logo
    'sharp': dict(ball=(9, 9, 11), star='star518', size=1.95, color=(255, 253, 240), glow=1.0),
    # quiet: his own brown eye, the pupil is a star
    'pupil': dict(star='star', size=1.0, color=(250, 246, 232), glow=.55, disc=.60),
    # 518: an acid green iris with a black star in it
    'green': dict(iris=((176, 255, 92), (22, 104, 34)), star='star', size=1.12, color=(6, 10, 6), glow=0.0, rim=(6, 28, 10)),
}


def eye_design(style, base_png, out_png, glow_png, iris_r, size=2048):
    """Paint a star eye over the plain eye texture (gaze-centred map; up on the eye is down in the file)."""
    from PIL import Image
    d = EYES[style]
    img = np.asarray(Image.open(base_png).convert('RGB').resize((size, size), Image.LANCZOS)).astype(float)
    ys, xs = np.mgrid[0:size, 0:size]
    u, v = (xs + .5) / size - .5, (ys + .5) / size - .5
    th = np.hypot(u, v) * 2 * math.pi
    phi = np.arctan2(v, u)
    rho = np.sin(np.clip(th, 0, math.pi / 2)) / iris_r                 # 1 at the edge of the iris
    P = np.stack([rho * np.cos(phi), rho * np.sin(phi)], -1)
    if 'ball' in d:
        img[:] = d['ball']
    if 'iris' in d:
        a, b = (np.array(c, float) for c in d['iris'])
        k = np.clip(rho, 0, 1)[..., None] ** 1.5
        fib = (.86 + .14 * np.sin(phi * 44 + np.sin(phi * 9) * 2.2))[..., None]
        col = (a * (1 - k) + b * k) * fib
        ring = np.clip((rho - .84) / .16, 0, 1)[..., None]
        col = col * (1 - ring) + np.array(d['rim'], float) * ring
        m = (np.clip((1.02 - rho) / .04, 0, 1) * (th < math.pi / 2))[..., None]
        img = img * (1 - m) + col * m
    if 'disc' in d:                                                    # a dark pupil for the star to sit in
        m = (np.clip((d['disc'] - rho) / .05, 0, 1) * (th < math.pi / 2))[..., None]
        img = img * (1 - m) + np.array([10, 7, 7.]) * m
    near = (rho < 2.2) & (th < math.pi / 2)
    sd = np.full(rho.shape, 9.0)
    poly = mark(d['star'])[0] * d['size']
    sd[near] = mk.polyline_sd(P[near], poly)
    px = 2 * math.pi / size / iris_r * .75
    s = np.clip(.5 - sd / (2 * px), 0, 1)
    halo = np.exp(-np.clip(sd, 0, None) / .16) * .42 * d['glow']
    c = np.array(d['color'], float)
    img = img * (1 - s[..., None]) + c * s[..., None]
    img = img + c * (halo * (1 - s))[..., None] * .8
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(out_png)
    g = np.clip(s + halo * .7, 0, 1)[..., None] * c * d['glow']
    Image.fromarray(np.clip(g, 0, 255).astype(np.uint8)).save(glow_png)
    return d['glow'] > 0
