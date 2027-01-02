"""Download and validate the 1-degree GLO-30 grids used in bake-71.py."""
from concurrent.futures import ThreadPoolExecutor
from http.client import IncompleteRead
from pathlib import Path
from urllib.request import urlopen
import json
import math
import os
import time
import tifffile
from pyproj import Transformer

root=Path(__file__).resolve().parents[1]
output=Path(os.environ['DEM71'])
output.mkdir(parents=True,exist_ok=True)
tiles=set()
for key,r in json.loads((root/'data/expeditions.json').read_text('utf8')).items():
    if key=='namco':
        continue
    x,y=r['center']
    pr=Transformer.from_crs(4326,f'+proj=aeqd +lat_0={y} +lon_0={x} +datum=WGS84 +units=m',always_xy=True)
    corners=[pr.transform(a,b,direction='INVERSE') for a in [-65000,65000] for b in [-65000,65000]]
    for i in range(math.floor(min(p[0] for p in corners)),math.floor(max(p[0] for p in corners))+1):
        for j in range(math.floor(min(p[1] for p in corners)),math.floor(max(p[1] for p in corners))+1):
            tiles.add((i,j))

def verify(file):
    with tifffile.TiffFile(file) as doc:
        if doc.pages[0].shape!=(3600,3600):
            raise ValueError(file)

def get(pair):
    lon,lat=pair
    name=f'Copernicus_DSM_COG_10_N{lat:02}_00_E{lon:03}_00_DEM'
    path=output/(name+'.tif')
    if path.is_file():
        verify(path)
        return
    for base in ['https://copernicus-dem-30m.s3.amazonaws.com','https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com',
                 'https://s3.eu-central-1.amazonaws.com/copernicus-dem-30m']*2:
        try:
            with urlopen(f'{base}/{name}/{name}.tif',timeout=70) as response:
                data=response.read()
            part=path.with_suffix('.part')
            part.write_bytes(data)
            verify(part)
            part.replace(path)
            print('GLO-30',pair,len(data),flush=True)
            return
        except (OSError,ValueError,EOFError,IncompleteRead) as exc:
            print(name,str(exc)[:90],flush=True)
            time.sleep(2)
    raise RuntimeError('No valid coverage for '+name)

with ThreadPoolExecutor(4) as pool:
    list(pool.map(get,sorted(tiles)))
print('Validated',len(tiles),'GLO-30 tiles')
