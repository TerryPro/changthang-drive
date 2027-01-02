"""North-up multispectral controls. Grid posts are exactly 10 metres apart
in the same azimuthal equidistant CRS as the driving survey.
"""
import hashlib
import importlib.util
import json
import os
import sys
import zlib
from pathlib import Path
import numpy as np
from pyproj import Transformer
from ground_field import reflectance

root=Path(__file__).resolve().parents[1]
north=Path(os.environ['NORTH'])
routes=json.loads((root/'data/expeditions.json').read_text('utf8'))
sites=json.loads((root/'data/range-stations.json').read_text('utf8'))
manifest=root/'free-assets.json'
hashes=json.loads(manifest.read_text('utf8'))
todo={}
for k,items in sites.items():
    r=routes[k]
    w,s,e,n=r['bounds']
    for m,*_ in items:
        x,y,_=r['trace'][round(m/25)]
        lon=w+x*(e-w)/1800
        lat=n-y*(n-s)/1440
        todo[k+str(m)]=(None,(lon-.012,lat-.011,lon+.012,lat+.011),1800)
if '--fetch' in sys.argv:
    spec=importlib.util.spec_from_file_location('maps',root/'model/map-build.py')
    maps=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(maps)
    maps.cache_rgb(todo)
size=192
axis=(np.arange(size)-(size-1)/2)*10
east,northing=np.meshgrid(axis,-axis)
for key,items in sites.items():
    r=routes[key]
    x,y=r['center']
    pr=Transformer.from_crs(4326,f'+proj=aeqd +lat_0={y} +lon_0={x} +datum=WGS84 +units=m',always_xy=True)
    a=np.asarray(r['samples'])
    frames=[]
    assert len(items)==20 and len(set(row[0] for row in items))==20
    for m,title,*_ in items:
        en=[np.interp(m,np.arange(len(a))*25,a[:,i]) for i in (0,1)]
        frame=np.column_stack((east.ravel()+en[0],northing.ravel()+en[1]))
        ll=pr.transform(*frame.T,direction='INVERSE')
        red,green,blue,nir=reflectance(*ll,0,north).T
        valid=red+green+blue+nir>0
        assert valid.mean()>.94,(key,m,valid.mean())
        # A single, fixed transfer curve for all sites. 0 means no observation.
        def band(v,n):
            return np.maximum(1,np.rint(np.clip(v/4000,0,1)**.64*n)).astype('<u2')
        packed=(band(red,31)<<11)|(band(green,63)<<5)|band(blue,31)
        packed[~valid]=0
        frames.append(packed.tobytes())
    target=root/f'assets/control-{key}.bin'
    raw=zlib.compress(b''.join(frames),7)
    target.write_bytes(raw)
    hashes[target.name]=hashlib.sha256(raw).hexdigest()
    print(key,len(frames),'north-up satellite windows',len(raw))
manifest.write_text(json.dumps(hashes,ensure_ascii=False,indent=2)+'\n',encoding='utf8',newline='\n')
