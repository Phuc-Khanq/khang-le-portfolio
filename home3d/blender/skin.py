"""His skin gets a texture of its own, at the full detail of the source.

The source colours are 8192 px for the whole bust; the pipeline paints at 4096 and the face used a sliver
of that. Here the skin is laid out alone on a 4096 square, the painted version is enlarged into it, and the
fine detail the source had on top (lip lines, brow hairs) is added back wherever the paint was not changed."""
import io
import math
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage

import meshkit as mk

SIZE = 4096


def source(body):
    """The untouched pictures of the source model: colour and normal, full size."""
    out = {}
    for nd in body.data.materials[0].node_tree.nodes:
        if nd.type == 'TEX_IMAGE':
            to = nd.outputs['Color'].links[0]
            key = 'base' if 'Base' in to.to_socket.name else 'normal' if to.to_node.type == 'NORMAL_MAP' else None
            if key:
                out[key] = Image.open(io.BytesIO(nd.image.packed_file.data)).convert('RGB')
    return out


def look(img, uv):
    """Bilinear."""
    s = img.shape[0]
    x, y = np.clip(uv[:, 0] % 1 * s - .5, 0, s - 1.001), np.clip((1 - uv[:, 1]) % 1 * s - .5, 0, s - 1.001)
    i, j = y.astype(int), x.astype(int)
    a, b = (y - i)[:, None], (x - j)[:, None]
    if img.ndim == 2:
        a, b = a[:, 0], b[:, 0]
    return ((img[i, j] * (1 - b) + img[i, j + 1] * b) * (1 - a) + (img[i + 1, j] * (1 - b) + img[i + 1, j + 1] * b) * a).astype(np.float32)


def detail(M, tex, body, mouth):
    """Move the skin faces (slot 0) to their own layout. mouth: per point, how far it belongs to the inside of
    the mouth. Returns colour, normal and roughness pictures."""
    from hair import repack
    sel = np.where(M.mi == 0)[0]
    F, UV0 = M.F[sel], M.UV[sel].copy()
    UV = repack(UV0, F, SIZE)
    M.UV[sel] = UV
    src = source(body)
    hi, lo, keep = {}, {}, {}
    for key, small in (('base', SIZE), ('normal', 2048)):
        full = src[key]
        hi[key] = np.asarray(full)
        lo[key] = np.asarray(full.resize((small, small), Image.LANCZOS)).astype(np.float32)
        same = np.abs(tex[key] - lo[key]).max(-1) < 5
        same = ndimage.binary_erosion(ndimage.binary_opening(same, iterations=1), iterations=2)
        keep[key] = ndimage.gaussian_filter(same.astype(np.float32), 4)
        print(f'  skin {key}: source {full.size[0]} px')
    # how each island was turned, to turn the relief with it
    a0, a1 = (np.arctan2(*(uv[:, 1] - uv[:, 0]).T[::-1]) for uv in (UV0, UV))
    turn = a1 - a0
    one = np.ones((len(F), 3, 1))
    at = np.concatenate([UV0, mouth[F][..., None], turn[:, None, None] * one, M.V[F]], -1)
    col = np.zeros((SIZE, SIZE, 3), np.float32)
    nrm = np.zeros((SIZE, SIZE, 2), np.float32)
    orm = np.zeros((SIZE, SIZE, 3), np.float32)
    cover = np.zeros((SIZE, SIZE), bool)
    gum, deep = np.array([176, 84, 76.]), np.array([84, 30, 28.])

    def bake(chunk):
        r, c, v = chunk
        uv = v[:, :2]
        p = look(tex['base'], uv)
        p += (look(hi['base'], uv) - look(lo['base'], uv)) * look(keep['base'], uv)[:, None] * 1.25
        k = np.clip(v[:, 2:3] * 1.35 - .1, 0, 1)
        y = v[:, 5:6]
        inside = gum + (deep - gum) * np.clip((.040 - y) / .020, 0, 1)
        col[r, c] = p * (1 - k) + inside * k
        n = look(tex['normal'], uv)
        n += (look(hi['normal'], uv) - look(lo['normal'], uv)) * look(keep['normal'], uv)[:, None]
        n = (n / 127.5 - 1)[:, :2] * (1 - k)
        cs, sn = np.cos(v[:, 3]), np.sin(v[:, 3])
        nrm[r, c] = np.stack([n[:, 0] * cs - n[:, 1] * sn, n[:, 0] * sn + n[:, 1] * cs], 1)
        orm[r, c] = look(tex['orm'], uv)
        cover[r, c] = True

    with ThreadPoolExecutor(8) as pool:
        list(pool.map(bake, mk.raster_uv(UV, at, SIZE, 1.0)))
    _, (r0, c0) = ndimage.distance_transform_edt(~cover, return_indices=True)
    col, nrm, orm = col[r0, c0], nrm[r0, c0], orm[r0, c0]
    z = np.sqrt(np.clip(1 - (nrm ** 2).sum(-1), .05, 1))
    normal = np.dstack([nrm, z]) * 127.5 + 127.5
    small = lambda a, s: np.asarray(Image.fromarray(np.clip(a + .5, 0, 255).astype(np.uint8)).resize((s, s), Image.LANCZOS)).astype(np.float32)
    print(f'  skin: {len(sel)} faces, {cover.mean() * 100:.0f}% of the square used')
    return col, small(normal, 2048), small(orm, 1024)
