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


def corridor_source(q, samples, original):
    # Shared inverse for elevation and colour. Return the same source point
    # and datum on both sides of a bend, even across a nearest-sample tie.
    en = samples[:, :2]
    if original:
        return q, 28-samples[:, 3].min()
    base = samples[:, 5:7]
    road = samples[:, 7]-samples[:, 7].min()+28
    shift = (en-base)[::3]
    lift = (road-samples[:, 3])[::3]
    tree = cKDTree(base[::3])
    source, bias = np.empty_like(q, dtype=float), np.empty(len(q))
    for i in range(0, len(q), 32768):
        sl = slice(i, i+32768)
        dist, closest = tree.query(q[sl], k=16)
        w = smooth(1-dist/(dist[:, -1:]+.01))/(dist**2+48**2)**1.5
        w /= w.sum(axis=1)[:, None]
        source[sl] = q[sl]+np.einsum('ij,ijk->ik', w, shift[closest])
        bias[sl] = np.sum(w*lift[closest], axis=1)
    return source, bias


def reflectance(lon, lat, level, cache):
    res = 12000 >> level
    e, n = np.floor(lon).astype(int), np.floor(lat).astype(int)
    u = ((lon-e)*res).astype(int)
    v = np.minimum(res-1, ((n+1-lat)*res).astype(int))
    key = (n*1000+e)*10000+u//1024*100+v//1024
    out = np.zeros((len(v), 4), np.float32)
    for k in np.unique(key):
        ii = np.flatnonzero(key == k)
        name = f'N{k//10000000:02}E{k//10000%1000:03}-{level}-{k//100%100}-{k%100}.npy'
        for prefix in ('', 'old-'):
            tile = cache/(prefix+name)
            if not tile.is_file() or not len(ii):
                continue
            out[ii] = np.load(tile, mmap_mode='r')[v[ii]%1024, u[ii]%1024]
            ii = ii[out[ii].max(axis=1) == 0]
    return out
