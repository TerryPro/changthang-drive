"""Offline V3 data build. Run in the source cache (.tools/v3). See ASSETS.md.
Requires numpy, scipy, tifffile, imagecodecs, pillow, trimesh and fast-simplification.
"""
from pathlib import Path
import json
import shutil
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates
from scipy.spatial import cKDTree
import tifffile
import trimesh

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'assets'
ROUTES = [
    ('lake', [283610195], 30, 90, 8000),
    ('pass', [-35476714], 32, 91, None),
    ('ice', [1391415322, 61509345], 29, 96, 0),
]


def bake_road(name, ids, lat, lon, start, relief):
    ways = {w['id']: w for w in json.loads(Path(name+'.json').read_text('utf8'))['elements']}
    points = np.array([[p['lon'], p['lat']] for k in ids
                       for p in ways[abs(k)]['geometry'][::int(np.sign(k))]])
    scale = np.array([111320*np.cos(np.radians(points[:, 1].mean())), 111120])
    ds = np.r_[0., np.cumsum(np.linalg.norm(np.diff(points, axis=0)*scale, axis=1))]
    if start is None:
        start = ds[-1]-20000
    assert 0 <= start <= ds[-1]-20000
    ll = np.array([np.interp(np.arange(2001)*10+start, ds, col) for col in points.T]).T
    xy = (ll-ll[0])*scale
    heading = np.arctan2(*xy[-1])
    angles = np.unwrap(np.arctan2(*np.gradient(xy, axis=0).T)-heading)
    angles -= np.round(np.median(angles)/(2*np.pi))*2*np.pi
    # A single-valued road ribbon requires monotonic forward progress.
    angles = gaussian_filter1d(np.clip(angles, -.47, .47), 6)
    angles *= np.clip(np.minimum(np.arange(2001), np.arange(2000, -1, -1))/14, 0, 1)
    x, s = [np.cumsum(np.r_[0, fn(angles[1:])*10]) for fn in [np.sin, np.cos]]
    rows = []
    for n in ([33, 32] if lat == 32 else [lat]):
        row = [tifffile.imread(str(n)+'.tif')]
        if Path(str(n)+'e.tif').exists():
            row.append(tifffile.imread(str(n)+'e.tif'))
        rows.append(np.hstack(row))
    dem = np.vstack(rows)
    north = lat+len(rows)

    def sample(arr, lng, phi, top, size):
        return map_coordinates(arr, [(top-phi)*size, (lng-lon)*size], order=1, mode='reflect')

    alt = gaussian_filter1d(sample(dem, *ll.T, north, 1200), 11)
    base = int(alt.min())-4
    # Keep a separate georeferenced reference track. Never treat smoothed geometry as navigation data.
    knots = np.stack([s, x, alt-base], axis=1)[::4].round(2).tolist()
    knots.append([round(s[-1]+400, 2), knots[-1][1], knots[-1][2]])
    print(name, 'height', alt.min(), alt.max(), 's', s[-1], 'x', x.min(), x.max())
    # Local tangent plane, 100 m postings, row 0 behind spawn.
    X, S = np.meshgrid(np.arange(-20000, 20001, 100), np.arange(-12000, 32001, 100))
    a, b = np.sin(heading), np.cos(heading)
    lng = ll[0, 0]+(a*S+b*X)/scale[0]
    phi = ll[0, 1]+(b*S-a*X)/scale[1]
    h = sample(dem, lng, phi, north, 1200)
    print('extent',lng.min(),lng.max(),phi.min(),phi.max())
    # Low percentile reduces cloud contamination. Missing satellite coverage fades to neutral.
    albedo = np.array([np.asarray(Image.open(p).convert('L'), dtype=float)
                       for p in sorted(Path('.').glob(str(lat)+'*.jpg'))])
    assert albedo.shape[1:] == (512, 512)
    albedo[albedo < 2] = np.nan
    brightness = np.nan_to_num(np.nanpercentile(albedo, 25, axis=0), nan=112)
    tone = sample(brightness, lng, phi, lat+1, 512)
    edge = np.clip(np.minimum.reduce([lng-lon, lon+1-lng, phi-lat, lat+1-phi])*40, 0, 1)
    packed = np.zeros((*h.shape, 4), np.uint8)
    packed[:, :, :2] = np.rint(h).astype('<u2').view('u1').reshape(*h.shape, 2)
    packed[:, :, 2] = 112+edge*(tone-112)
    packed[:, :, 3] = np.clip(148+(h-gaussian_filter(h, 3))*1.35, 0, 255)
    relief.write(packed.tobytes())
    return dict(ways=ids, track=ll[::10].round(6).tolist(), base=base, knots=knots)


def bake_mesh(out, name, idx, faces=None):
    doc = json.loads(Path(name, name+'.gltf').read_text())
    buf = Path(name, name+'.bin').read_bytes()
    p = doc['meshes'][idx]['primitives'][0]

    def data(i, n):
        acc = doc['accessors'][i]
        view = doc['bufferViews'][acc['bufferView']]
        offset = view.get('byteOffset', 0)+acc.get('byteOffset', 0)
        dt = {5126: '<f4', 5123: '<u2', 5125: '<u4'}[acc['componentType']]
        return np.frombuffer(buf, dt, acc['count']*n, offset).reshape(-1, n)

    xyz = data(p['attributes']['POSITION'], 3)
    uv = data(p['attributes']['TEXCOORD_0'], 2)
    indices = data(p['indices'], 1).reshape(-1, 3)
    if faces:
        src = trimesh.Trimesh(xyz, indices, process=True)
        mesh = src.simplify_quadric_decimation(face_count=faces)
        uv = uv[cKDTree(xyz).query(mesh.vertices)[1]]
        xyz, indices = mesh.vertices, mesh.faces
    pixels = np.asarray(Image.open(Path(name, doc['images'][1]['uri'])).convert('RGB'))
    u, v = np.floor((uv % 1)*pixels.shape[0]).astype(int).T
    color = (pixels[v, u]/255)**2.2
    if not faces:
        color = np.maximum(.07, color.mean(axis=1, keepdims=True))*np.array([1.55, 1.2, .52])
        color *= np.clip(.4+xyz[:, 1:2]*4, .3, 1.2)
    out.write(np.asarray([len(xyz), indices.size], '<u4').tobytes())
    for array in (xyz, color):
        out.write(np.asarray(array, '<f4').tobytes())
    out.write(np.asarray(indices, '<u4').tobytes())


if __name__ == '__main__':
    (ROOT / 'data').mkdir(exist_ok=True)
    with (OUT / 'relief.bin').open('wb') as sink:
        routes = [bake_road(*spec, sink) for spec in ROUTES]
    (ROOT / 'data' / 'roads.json').write_text(json.dumps(routes, separators=(',', ':'))+'\n')
    with (OUT / 'nature.bin').open('wb') as sink:
        bake_mesh(sink, 'boulder_01', 0, 1350)
        bake_mesh(sink, 'boulder_01', 0, 180)
        bake_mesh(sink, 'grass_medium_01', 3)
        bake_mesh(sink, 'grass_medium_01', 12)
    shutil.copyfile('asphalt.jpg', OUT / 'asphalt.jpg')
