"""Trace Khang's marks once into models/khang/marks.json:   py -3.13 trace_marks.py <poster.png> <lx.png>
<lx.png>: the letters LX in black on white, drawn large in the site's handwriting font."""
import json
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

import meshkit as mk
from marks import SHAPES


def simplify(p, tol):
    """Douglas-Peucker on a closed loop: straight edges and sharp corners back from pixels."""
    i = np.linalg.norm(p - p.mean(0), axis=1).argmax()
    p = np.roll(p, -i, 0)
    j = np.linalg.norm(p - p[0], axis=1).argmax()

    def go(a):
        if len(a) < 3:
            return [a[0]]
        d = a[-1] - a[0]
        n = np.linalg.norm(d)
        h = np.abs(d[0] * (a[:, 1] - a[0, 1]) - d[1] * (a[:, 0] - a[0, 0])) / max(n, 1e-9)
        k = h.argmax()
        return [a[0]] if h[k] < tol else go(a[:k + 1]) + go(a[k:])
    return np.array(go(p[:j + 1]) + go(np.r_[p[j:], p[:1]]))


def loops(field, tol, least):
    out = [simplify(c, tol) for c in mk.contours(field) if len(c) > least]
    return [l for l in out if len(l) >= 3]


def normal(ls):
    a = np.concatenate(ls) * [1, -1]
    lo, hi = a.min(0), a.max(0)
    return [(((l * [1, -1]) - (lo + hi) / 2) / (hi - lo).max()).round(4).tolist() for l in ls]


poster, lx = Image.open(sys.argv[1]).convert('RGB'), Image.open(sys.argv[2]).convert('L')
out = {}
c = poster.crop((424, 279, 636, 447)).resize((212 * 6, 168 * 6), Image.LANCZOS)          # the 518 star square
g = np.asarray(c).astype(float).mean(2)
g[:26, 380:860] = np.minimum(g[:26, 380:860], 100)                                        # another sticker's edge pokes in here
g[:14] = g[-14:] = 0; g[:, :14] = g[:, -14:] = 0
out['518'] = normal(loops(ndimage.gaussian_filter(g, 2) - 150, 5.0, 120))
W = 1000                                                                                  # the X, drawn from its measured points
from PIL import ImageDraw
im = Image.new('L', (W, W), 0)
d = ImageDraw.Draw(im)
s = lambda pts: [((x - 700) / 380 * 860 + 60, (y - 30) / 380 * 860 + 80) for x, y in pts]
for pts in ([(717, 50), (878, 178), (1050, 42), (892, 193), (866, 212), (718, 352), (860, 196)], [(883, 210), (912, 198), (1085, 200), (924, 214), (1060, 353)]):
    d.polygon(s(pts), fill=255)
g = ndimage.gaussian_filter(np.asarray(im).astype(float), 7)                              # a little body, so it holds as metal
out['x'] = normal(loops(g - 62, 1.5, 60))
g = 255 - np.asarray(lx).astype(float)
g[:3] = g[-3:] = 0; g[:, :3] = g[:, -3:] = 0
out['lx'] = normal(loops(ndimage.gaussian_filter(g, 2.5) - 118, 1.2, 60))
json.dump(out, open(SHAPES, 'w', encoding='utf-8'))
print({k: [len(l) for l in v] for k, v in out.items()})
