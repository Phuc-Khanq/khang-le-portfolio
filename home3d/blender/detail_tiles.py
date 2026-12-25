"""The two small repeating pictures the page lays over cloth and skin so they stay sharp up close:
textures/knit.webp (cotton jersey) and textures/skin.webp (pores and fine lines).
Red and green: which way the surface leans. Blue: height.   py -3.13 detail_tiles.py"""
import os

import numpy as np
from PIL import Image
from scipy import ndimage

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'textures')


def save(name, h, strength):
    s = h.shape[0]
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * strength          # up the picture is up on him
    z = np.sqrt(1 + gx ** 2 + gy ** 2)
    lo, hi = np.percentile(h, [1, 99])
    a = np.dstack([-gx / z * .5 + .5, -gy / z * .5 + .5, np.clip((h - lo) / (hi - lo), 0, 1)])
    os.makedirs(OUT, exist_ok=True)
    Image.fromarray((a * 255 + .5).astype(np.uint8)).save(os.path.join(OUT, name), quality=92, method=6)
    small = name.replace('.webp', '-phone.webp')                         # phones get half the size
    Image.fromarray((a * 255 + .5).astype(np.uint8)).resize((s // 2, s // 2), Image.LANCZOS).save(os.path.join(OUT, small), quality=82, method=6)
    print(name, s, 'px', *(os.path.getsize(os.path.join(OUT, f)) // 1024 for f in (name, small)), 'KB')


def knit(size=768, cols=12, rows=16):
    g = np.random.default_rng(2)
    n = lambda sy, sx: (lambda a: a / a.std())(ndimage.gaussian_filter(g.normal(size=(size, size)), (sy, sx), mode='wrap'))
    y, x = np.mgrid[0:size, 0:size] / size
    y = 1 - y + n(26, 26) * .0011
    x = x + n(30, 18) * .0008
    u = x * cols % 1
    leg = np.abs(u - .5)                                              # both legs of the V, mirrored
    across = np.clip(1 - ((leg - .25) / .262) ** 2, 0, 1) ** .5
    along = np.abs(np.sin(np.pi * (y * rows - leg * 1.35))) ** .55
    ply = np.sin((leg * 9 + y * rows * 1.1) * 2 * np.pi) * .05
    h = across * (.42 + .58 * along) + ply * across + n(1.0, 1.0) * .035 + n(5, 5) * .03
    return ndimage.gaussian_filter(h, .8, mode='wrap')


def skin(size=1024):
    g = np.random.default_rng(4)
    n = lambda s: (lambda a: a / a.std())(ndimage.gaussian_filter(g.normal(size=(size, size)), s, mode='wrap'))
    h = np.zeros((size, size))
    for count, r, d in ((1500, 3.4, 1.0), (2600, 2.2, .7)):
        p = np.zeros((size, size))
        np.add.at(p, tuple(g.integers(0, size, (2, count))), g.uniform(.5, 1, count))
        p = ndimage.gaussian_filter(p, r, mode='wrap')
        h -= np.clip(p / (.55 / (2 * np.pi * r * r)), 0, 1.4) * d
    y, x = np.mgrid[0:size, 0:size] / size * 2 * np.pi
    lines = np.minimum(np.abs(np.sin(9 * x + 7 * y + n(18) * .9)), np.abs(np.sin(8 * x - 9 * y + n(18) * .9)))      # the fine net of lines
    h += np.clip(lines * 3.2, 0, 1) * .30 + n(7) * .10 + n(1.6) * .05
    return ndimage.gaussian_filter(h, .9, mode='wrap')


save('knit.webp', knit(), 3.4)
save('skin.webp', skin(), 2.2)
