"""Derive V7 surface fields from cached WorldCover annual RGBNIR grids and DEM.
Run after bake-v6, bake-namco and expedition-atlas. No network during play.
"""
import hashlib
import json
import os
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
from pyproj import Transformer
from ground_field import namco_source

root = Path(__file__).resolve().parents[1]
cache = Path(os.environ['NORTH'])
routes = json.loads((root/'data/expeditions.json').read_text('utf8'))
manifest = root/'free-assets.json'
hashes = json.loads(manifest.read_text('utf8'))


def reflectance(lon, lat, level):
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


def unpack_grid(r, original, key):
    x, z, step, w, h = r['layouts'][original]
    xx, yy = np.meshgrid(x+step*np.arange(w), -z-step*np.arange(h))
    q = np.column_stack((xx.ravel(), yy.ravel()))
    if original:
        return q
    a = np.asarray(r['samples'])
    en, base = a[:, :2], a[:, 5:7]
    if key == 'namco':
        nearest = cKDTree(base).query(q)[1]
        road = a[:, 7]-a[:, 7].min()+28
        data = r['namco']
        return namco_source(q, en, base, road, a[:, 3], nearest, data['levels'][0]-data['datum'])[0]
    # Same inverse as the V6 40 m relief grid.
    d, k = cKDTree(base[::6]).query(q, k=12)
    wt = 1/(300**2+d*d)**1.6
    wt /= wt.sum(axis=1)[:, None]
    return 1.32*q+np.einsum('ij,ijk->ik', wt, (en-base*1.32)[::6][k])


for sector, route in routes.items():
    lon0, lat0 = route['center']
    pr = Transformer.from_crs(4326, f'+proj=aeqd +lat_0={lat0} +lon_0={lon0} +datum=WGS84 +units=m', always_xy=True)
    dem = np.fromfile(root/f'assets/survey-{sector}.bin', '<i2')
    packed, cursor = [], 641**2
    for mode, (_, _, spacing, width, height) in enumerate(route['layouts']):
        source = unpack_grid(route, mode, sector)
        ll = pr.transform(*source.T, direction='INVERSE')
        resolution = 0 if sector == 'namco' else (2 if route['width'] > 38000 else 1)
        red, green, blue, nir = reflectance(*ll, resolution).T
        valid = (red+nir) > 0
        # Material signals, not baked lighting or a stretched map. Suppress
        # cast shadows and cloud highlights and estimate concavity separately.
        avg = .3*red+.53*green+.17*blue
        light = np.clip((avg-300)/2950, 0, 1)**.68
        grass = np.clip(((nir-red)/(nir+red+1)-.035)*2.12, 0, 1)
        hue = np.clip((red-blue)/(avg+1)*1.27+.40, 0, 1)
        elev = dem[cursor:cursor+len(source)].reshape(height, width).astype(float)/4
        cursor += len(source)
        valley = (gaussian_filter(elev, 2.4)-elev)/spacing
        near = (gaussian_filter(elev, .96)-elev)/spacing
        shelter = np.clip(1.2*valley+.83*near, 0, 1).ravel()
        def bits(f, n):
            return np.rint(f*n).astype('<u2')
        data = bits(light, 31) | (bits(grass, 31) << 5) | (bits(hue, 7) << 10) | (bits(shelter, 7) << 13)
        data[valid & (data == 0)] = 1
        data[~valid] = 0
        print(sector, mode, 'valid %', round(100*valid.mean(), 1), 'mid', np.percentile(avg[valid], [5, 50, 90]), flush=True)
        assert valid.mean() > .60
        packed.append(data.tobytes())
    target = root/f'assets/surface-{sector}.bin'
    target.write_bytes(b''.join(packed))
    hashes[target.name] = hashlib.sha256(target.read_bytes()).hexdigest()
manifest.write_text(json.dumps(hashes, indent=2, ensure_ascii=False)+'\n', encoding='utf8', newline='\n')
