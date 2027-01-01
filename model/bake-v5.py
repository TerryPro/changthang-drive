"""V5 scenic corridors. Synthetic alignments on georeferenced Copernicus GLO-90 relief.
Run with the V3 build environment. Downloads open DEM tiles to .tools/v5 once.
No routable tracks or claims of alignment to public roads.
"""
import json
import math
import os
import urllib.request
import concurrent.futures
from pathlib import Path
import numpy as np
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates
import tifffile

root = Path(__file__).resolve().parents[1]
cache = Path(os.environ.get('CHANGTHANG_CACHE',root / '.tools/v5'))
cache.mkdir(parents=True,exist_ok=True)
# id, midpoint latitude/longitude, bearing, terrain floor, turn amplitude, designed vertical profile
corridors = [
 ('wild',33.45,89.16,32,4920,.27,[15,46,23,7,29,12,5,44,119,159]),
 ('g109',35.24,93.10,208,4590,.19,[121,98,61,43,23,31,59,71,101,110]),
 ('g318',29.76,94.73,132,3270,.39,[529,482,361,228,170,86,52,20,33,43]),
 ('g219',33.51,79.73,300,4240,.34,[221,189,132,82,56,31,20,47,101,137]),
 ('namco',30.64,90.78,323,4718,.32,[395,337,244,128,42,23,14,6,20,24]),
 ('everest',28.33,86.91,192,4580,.49,[104,135,203,279,396,488,556,591,559,521]),
 ('kailash',30.91,81.39,296,4575,.25,[28,10,12,23,31,44,82,96,131,165]),
]
X,S=np.meshgrid(np.arange(-20000,20001,100),np.arange(-22000,22001,100))
def coords(row):
    _,lat,lon,angle,*_=row
    h=math.radians(angle)
    return (lat+(S*np.cos(h)-X*np.sin(h))/111120,
            lon+(S*np.sin(h)+X*np.cos(h))/(111320*np.cos(math.radians(lat))))
def download(key):
    y,x=key
    name=f'Copernicus_DSM_COG_30_N{y:02}_00_E{x:03}_00_DEM'
    path=cache/(name+'.tif')
    if path.exists(): return path
    for domain in ['s3.amazonaws.com','s3.eu-central-1.amazonaws.com']:
        try:
            url=f'https://copernicus-dem-90m.{domain}/{name}/{name}.tif'
            with urllib.request.urlopen(url,timeout=36) as res: data=res.read()
            if data[:2] not in (b'II',b'MM'): raise ValueError('unexpected tile')
            path.write_bytes(data)
            print(key,len(data),flush=True)
            return path
        except Exception as ex: print(key,ex,flush=True)
    raise RuntimeError(key)

def tiles(lat,lon):
    return [(y,x) for y in range(int(lat.min()),int(lat.max())+1)
            for x in range(int(lon.min()),int(lon.max())+1)]
def bake(row):
    ident,lat,lon,bearing,floor,turn,profile=row
    phi,lng=coords(row)
    dem=np.empty_like(phi)
    for y,x in tiles(phi,lng):
        mask=(phi>=y)&(phi<y+1)&(lng>=x)&(lng<x+1)
        if not mask.any():continue
        tile=tifffile.imread(download((y,x)))
        dem[mask]=map_coordinates(tile,[(y+1-phi[mask])*tile.shape[0],(lng[mask]-x)*tile.shape[1]],order=1,mode='nearest')
    assert np.all((dem>500)&(dem<9200))
    gy,gx=np.gradient(gaussian_filter(dem,1.2),100)
    rock=np.hypot(gy,gx)
    values=np.empty((*dem.shape,4),np.uint8)
    h=dem.round().astype('<u2')
    values[:,:,0]=h&255;values[:,:,1]=h>>8
    values[:,:,2]=np.clip(112+117*rock-53*gy,12,250)
    values[:,:,3]=np.clip(180+128*(gx-gy)-58*rock,25,255)
    (root/'assets'/('ridge-'+ident+'.bin')).write_bytes(values.tobytes())
    # Keep the projected heading monotonic, with denser S-bends on the pass.
    rng=np.random.default_rng(1327+corridors.index(row))
    s=np.arange(0.,20101,10.)
    angles=gaussian_filter1d(rng.standard_normal(len(s)),11)
    angles=turn*np.tanh(angles*5.1)+.07*np.sin(s/741)
    if ident=='everest':
        angles=.15*angles+.56*np.sin(s/88+1.65*np.sin(s/405))*(.58+.42*np.sin(s/4200)**2)
    angles*=np.clip(np.minimum(s,20100-s)/280,0,1)
    lateral=np.cumsum(np.tan(angles)*10)
    # Blend some local relief into the graded road. Keep exaggerated ridges off the carriageway.
    raw=map_coordinates(dem,[120+s/100,200+lateral/100],order=1)
    ripple=gaussian_filter1d(raw,26)-gaussian_filter1d(raw,67)
    y=gaussian_filter1d(np.interp(s,np.linspace(0,20000,len(profile)),profile),22)
    y+=np.clip(ripple*.10,-9,9)
    knots=np.column_stack((s,lateral,np.maximum(4,y)))[::4].round(2).tolist()
    print(ident,round(dem.min()),round(dem.max()),'max grade',round(abs(np.gradient(y,10)).max(),3))
    return dict(id=ident,base=floor,center=[lat,lon],bearing=bearing,knots=knots)

if __name__=='__main__':
    todo=sorted({t for row in corridors for t in tiles(*coords(row))})
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(download,todo))
    roads=[bake(row) for row in corridors]
    (root/'data/highlights.json').write_text(json.dumps(roads,separators=(',',':'))+'\n')
