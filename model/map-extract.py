"""Extract OSM linework and lakes from Geofabrik Tibet/Qinghai PBFs, off-line.
Set NORTH to a cache OUTSIDE the repo containing tibet.osm.pbf, qinghai.osm.pbf.
Python 3.12 with osmium, shapely. Run before map-build.py.
"""
import json
import os
from pathlib import Path
import osmium as om
from shapely.geometry import mapping
from shapely import from_wkb
cache=Path(os.environ['NORTH'])
regions=[(89.1,33.5),(93.1,35.24),(94.73,29.76),(79.73,33.51),(90.78,30.64),
         (87.03,28.4),(81.39,30.91),(91.90,32.8),(96.66,29.49)]
def near(x,y,pad=.65):
    return any(abs(x-lng)<pad and abs(y-lat)<pad for lng,lat in regions)
def name(tags):
    return tags.get('name:zh') or tags.get('name:en') or tags.get('name') or ''
def process(region):
    p=om.FileProcessor(str(cache/(region+'.osm.pbf'))).with_locations().with_areas()
    factory=om.geom.WKBFactory()
    p.with_filter(om.filter.KeyFilter('natural','highway','place','waterway','railway','tourism','landuse','mountain_pass','historic','amenity'))
    print(region,p.header.get('osmosis_replication_timestamp'))
    with (cache/(region+'.jsonl')).open('w',encoding='utf8') as file:
        def save(kind,subkind,obj,geo):
            file.write(json.dumps([kind,subkind,obj.id,name(obj.tags),obj.tags.get('ref',''),geo],ensure_ascii=False,separators=(',',':'))+'\n')
        for obj in p:
            t=obj.tags
            if obj.is_node():
                x,y=obj.location.lon,obj.location.lat
                if not near(x,y) or not name(t):continue
                if t.get('place') or t.get('natural') in ('peak','saddle','pass') or t.get('mountain_pass') or t.get('tourism') or t.get('amenity')=='fuel':
                    save('poi',t.get('place') or t.get('natural') or t.get('tourism') or 'pass',obj,[x,y])
            elif obj.is_way():
                if t.get('highway') in ('motorway','trunk','primary','secondary','tertiary','unclassified','track','residential','service','path','trunk_link','primary_link','motorway_link'):
                    kind,typ='road',t['highway']
                elif t.get('waterway') in ('river','stream','canal'):kind,typ='stream',t['waterway']
                elif t.get('railway')=='rail':kind,typ='rail','rail'
                else:continue
                if not len(obj.nodes):continue
                probe=obj.nodes[0]
                if not probe.location.valid() or not near(probe.lon,probe.lat,1.6):continue
                xy=[(a.lon,a.lat) for a in obj.nodes if a.location.valid()]
                if len(xy)>1 and any(near(*q) for q in xy):save(kind,typ,obj,xy)
            elif obj.is_area():
                typ=t.get('natural') or t.get('landuse')
                if typ not in ('water','glacier','wood','forest','residential','wetland','farmland','grassland') and t.get('waterway')!='riverbank':continue
                try:
                    a=from_wkb(factory.create_multipolygon(obj))
                    if not near(a.centroid.x,a.centroid.y,1.3):continue
                    if a.is_empty or not a.is_valid:a=a.buffer(0)
                    if a.is_empty:continue
                    save('area',typ or 'water',obj,mapping(a.simplify(.00009)))
                except (RuntimeError,ValueError):continue
    print(region,'saved')
if __name__=='__main__':
    for region in ['tibet','qinghai']:process(region)
