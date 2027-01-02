"""Extract road-adjacent features from the same regional OSM snapshots as bake-71.
Set NORTH to that folder. No network or credentials needed. Geometry centroids,
width and depth are horizontal metres. No height is inferred from the satellite.
"""
import json
import math
import os
from pathlib import Path

import numpy as np
import osmium
from pyproj import Transformer
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Polygon

ROOT = Path(__file__).resolve().parents[1]
SHEETS = json.loads((ROOT / 'data/expeditions.json').read_text(encoding='utf8'))
LOOKOUTS = {8795758950, 4805205826, 4805174424, 12913787525, 3017481143, 3316895175}
STATIONS = {7296224590, 7296224593}


def collect(folder):
    groups = {k: [] for k in SHEETS}
    for region in ('qinghai', 'tibet'):
        keys = ['g109'] if region == 'qinghai' else [k for k in SHEETS if k != 'g109']

        def route_at(x, y):
            for key in keys:
                w, s, e, n = SHEETS[key]['bounds']
                if w-.004 < x < e+.004 and s-.004 < y < n+.004:
                    return key

        reader = osmium.FileProcessor(str(folder / (region+'.osm.pbf'))).with_locations()
        for o in reader.with_filter(osmium.filter.KeyFilter('building','railway','power','waterway','barrier','tourism')):
            try:
                if o.is_node():
                    if o.id not in LOOKOUTS | STATIONS and o.tags.get('power')!='tower':
                        continue
                    points = [(o.location.lon, o.location.lat)]
                elif o.is_way() and len(o.nodes) >= 2:
                    points = [(n.lon, n.lat) for n in o.nodes]
                else:
                    continue
                k = route_at(*points[len(points)//2]) or route_at(*points[0]) or route_at(*points[-1])
                if k:
                    groups[k].append((o.id, dict(o.tags), points))
            except osmium.InvalidLocationError:
                continue
    return groups


def project(key, objects):
    r = SHEETS[key]
    cx, cy = r['center']
    pr = Transformer.from_crs(4326, f'+proj=aeqd +lat_0={cy} +lon_0={cx} +datum=WGS84 +units=m', always_xy=True)
    road = np.asarray(r['samples'])[:, :2].copy()
    road[:, 1] *= -1
    line = LineString(road)
    tree = cKDTree(road)
    result = dict(buildings=[], lines=[], rail=[], sites=[], rivers=[])

    def locate(v):
        _, i = tree.query(v)
        def foot(j):
            d = road[j+1] - road[j]
            f = float(np.clip(np.dot(v-road[j], d)/np.dot(d, d), 0, 1))
            return math.dist(road[j]+f*d, v), (j+f)*25
        return min(foot(j) for j in (i-1, i) if 0 <= j < len(road)-1)

    def point(v):
        dist, m = locate(v)
        return [round(m), round(float(v[0]), 1), round(float(v[1]), 1)], dist

    towers = {tuple(points[0]) for _, t, points in objects
              if len(points)==1 and t.get('power')=='tower'}
    for oid, tags, coords in objects:
        if tags.get('power') == 'line':
            # Only known supports. A turn in a line is not a tower.
            coords = [p for p in coords if tuple(p) in towers]
            if len(coords)<2:
                continue
        xy = np.stack(pr.transform(*np.asarray(coords).T), axis=1)
        xy[:, 1] *= -1
        if len(xy) == 1:
            if oid in LOOKOUTS or oid in STATIONS:
                p, _ = point(xy[0])
                result['sites'].append([oid, tags['name'], *p])
            continue
        if tags.get('waterway') in ('stream','river'):
            cut = LineString(xy).intersection(line)
            for loc in getattr(cut, 'geoms', [cut]):
                if loc.geom_type != 'Point' or loc.is_empty:
                    continue
                _, m = locate(np.array(loc.coords[0]))
                if any(w['kind']=='bridge' and w['start']<=m<=w['end'] for w in r.get('ranges',{}).get('ways',[])):
                    result['rivers'].append([oid,round(m),tags['waterway']])
            continue
        if tree.query(xy)[0].min() > 900:
            continue
        if 'building' in tags and key!='wild' and len(xy)>=4 and coords[0]==coords[-1]:
            polygon = Polygon(xy)
            if not polygon.is_valid or polygon.area < 25:
                continue
            rect = polygon.minimum_rotated_rectangle
            p, dist = point(np.array(rect.centroid.coords[0]))
            if dist>465 or p[0] in (0,r['length']):
                continue
            a, b, c = np.asarray(rect.exterior.coords)[:3]
            dx, dz = b-a
            w, h = math.dist(a, b), math.dist(b, c)
            if h>w:
                dx,dz = c-b
                w,h=h,w
            if h<3 or w>105 or dist<math.hypot(w,h)/2+7:
                continue
            levels = str(tags.get('building:levels', '0'))
            result['buildings'].append([oid,*p,round(w,1),round(h,1),round(math.atan2(dz,dx),4),
                                         min(6,int(levels)) if levels.isdigit() else 0])
        rail = key=='g109' and tags.get('railway')=='rail' and not tags.get('service')
        if not (rail or tags.get('power')=='line'):
            continue
        if rail:
            xy = np.asarray(LineString(xy).simplify(2).segmentize(58).coords)
        data = result['rail' if rail else 'lines']
        mode = int(tags.get('bridge')=='yes') if rail else int(tags.get('voltage') in ('220000','400000','500000'))
        chain = []
        for v in xy:
            p, dist = point(v)
            if dist < (790 if rail else 640) and 0 < p[0] < r['length']:
                chain.append(p)
            else:
                if len(chain)>1:
                    data.append([oid, mode, chain])
                chain=[]
        if len(chain)>1:
            data.append([oid,mode,chain])
    for rows in result.values():
        rows.sort()
    print(key,{k:len(v) for k,v in result.items()},flush=True)
    return result


if __name__=='__main__':
    raw = collect(Path(os.environ['NORTH']))
    out = {k:project(k,raw[k]) for k in SHEETS}
    (ROOT/'data/corridor.json').write_text(json.dumps(out,separators=(',',':'),ensure_ascii=False)+'\n',
                                            encoding='utf8',newline='\n')
