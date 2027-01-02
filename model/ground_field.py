"""Inverse station warp shared by the X105 DEM and the material bake."""
import numpy as np
from scipy.spatial import cKDTree


def smooth(t):
    t = np.clip(t, 0, 1)
    return t*t*(3-2*t)


def namco_source(q, en, base, road, elevation, nearest, lake_bias):
    source = q.astype(float)
    bias = np.empty(len(q))
    coarse = cKDTree(base[::3])
    delta = (en-base)[::3]
    offset = (road-elevation)[::3]
    for start in range(0, len(q), 32768):
        sl = slice(start, start+32768)
        dist, k = coarse.query(q[sl], k=14)
        w = (dist*dist+42**2)**-1.6
        w *= smooth(1-dist/(dist[:, -1:]+.001))
        w /= w.sum(axis=1)[:, None]
        source[sl] += np.einsum('ij,ijk->ik', w, delta[k])
        bias[sl] = np.sum(w*offset[k], axis=1)
    # Preserve metre offsets at the fork, along the shore and around the temple.
    shift = q-base[-1]
    tangent = base[-1]-base[-2]
    across = smooth((shift@(tangent/np.linalg.norm(tangent))+130)/170)
    across *= smooth((nearest-2220)/110)
    source += across[:, None]*(en[-1]+shift-source)
    bias += smooth((nearest-1980)/180)*(lake_bias-bias)
    return source, bias
