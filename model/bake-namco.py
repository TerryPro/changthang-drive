"""Bake X105 terrain from GLO-30, WorldCover RGBNIR and the project's OSM snapshot.
See ASSETS.md for inputs. Does not change the road plan, distance table or save keys.
"""
import os, json, hashlib
from pathlib import Path
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter1d, distance_transform_edt
from scipy.spatial import cKDTree
from pyproj import Transformer
from shapely.geometry import shape
import shapely
import tifffile
import osmium as om

root = Path(__file__).resolve().parents[1]
north = Path(os.environ['NORTH'])
terrain = Path(os.environ['NAMCO_DEM'])
path = root/'data/expeditions.json'
routes = json.loads(path.read_text('utf8'))
r = routes['namco']
a = np.array(r['samples'])
lon, lat = r['center']
pr = Transformer.from_crs(4326, f'+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m', always_xy=True)
tiles = []
for y,x in [(31,90),(31,91),(30,90),(30,91)]:
    name = f'Copernicus_DSM_COG_10_N{y}_00_E{x:03}_00_DEM.tif'
    tile = tifffile.imread(terrain/name)
    assert tile.shape == (3600,3600) and np.isfinite(tile).all()
    tiles.append(tile)
dem = np.vstack([np.hstack(tiles[:2]),np.hstack(tiles[2:])])
del tiles
def ll(xy):
    return pr.transform(*xy.T, direction='INVERSE')
def height(xy):
    x, y = ll(xy)
    assert min(x)>=90 and max(x)<92 and min(y)>=30 and max(y)<32
    return map_coordinates(dem,[(32-y)*3600,(x-90)*3600],order=1,mode='nearest').astype(float)

with (north/'tibet.jsonl').open(encoding='utf8') as f:
    water = next(shape(row[5]) for row in map(json.loads,f)
                 if row[0]=='area' and row[1]=='water' and row[3]=='纳木错')
water = shapely.transform(water,pr.transform,interleaved=False)
shapely.prepare(water)
# Inland elevations in a different watershed must not be treated as lakebed.
core = water.buffer(-500)
probes = np.array([(i,j) for i in range(-23000,-12600,100) for j in range(1000,13501,100)
                   if shapely.contains_xy(core,i,j)])
lake = float(np.median(height(probes)))
assert len(probes)>5000 and 4700<lake<4750

def cover(xy):
    # 10 m nominal Sentinel-2 B04/B03/B02/B08 composite, 2021 then 2020
    # in holes. Leave peripheral cells neutral. No RGB imagery is embedded.
    x,y = ll(xy)
    u = np.floor((x-90)*12000).astype(int)
    v = np.floor((31-y)*12000).astype(int)
    key = u//12000*1000+u%12000//1024*10+v//1024
    out=np.full(len(u),118,dtype=np.uint8)
    for k in np.unique(key):
        ii=np.flatnonzero(key==k)
        name=f'N30E09{k//1000}-0-{k%1000//10}-{k%10}.npy'
        if not (north/name).exists():continue
        idx=v[ii]%1024,u[ii]%12000%1024
        pix=np.load(north/name,mmap_mode='r')[idx].astype(float)
        if (north/('old-'+name)).exists():
            missing=pix.max(axis=1)==0
            pix[missing]=np.load(north/('old-'+name),mmap_mode='r')[idx][missing]
        red,green,blue,nir=pix.T
        valid=(red+nir)>0
        ndvi=(nir-red)/(nir+red+1)
        out[ii[valid]]=np.round(np.clip((ndvi[valid]-.055)*630,0,255))
    return out

def smooth(t):
    t=np.clip(t,0,1)
    return t*t*(3-2*t)

# Keep the existing non-uniform 20 km time budget. Horizontal samples are at
# 25 reference metres, the vertical follows a smoothed road surface.
en=a[:,:2]
z=height(en)
elevation=gaussian_filter1d(z,5)
assert max(abs(np.diff(elevation)))<2.5
a[:,2]=z.round(2)
a[:,3]=elevation.round(2)
a[:,7]=np.r_[0.,np.cumsum(np.diff(elevation)*np.diff(a[:,4])/25)].round(2)
r['samples']=a.tolist()
r['layouts']=[]
r['namco']={'datum':lake,'levels':[],'dem':30,'cover':10}
binary=root/'assets/survey-namco.bin'
# All four source tiles cover the full 128 km horizon, including the far
# shore north of 31 degrees. Retain real azimuth, even in the short mode.
axis=(np.arange(641)-320)*200
east,northing=np.meshgrid(axis,-axis)
sky=height(np.column_stack((east.ravel(),northing.ravel()))).reshape(east.shape)
assert sky.min()>3000
sky[shapely.contains_xy(water,east,northing)]*=-1
far=sky.round().astype('<i2').tobytes()
fields=[];aux=[]
for original,step in [(False,24),(True,30)]:
    base=en if original else a[:,5:7]
    alt=a[:,3] if original else a[:,7]
    road=alt-alt.min()+28
    level=round(float(road[-1]-a[-1,3]+lake),2)
    r['namco']['levels'].append(level)
    lo=np.floor((base.min(axis=0)-3000)/step).astype(int)*step
    hi=np.ceil((base.max(axis=0)+3000)/step).astype(int)*step
    xx,yy=np.meshgrid(np.arange(lo[0],hi[0]+1,step),np.arange(hi[1],lo[1]-1,-step))
    q=np.column_stack([xx.ravel(),yy.ravel()])
    tree=cKDTree(base)
    lateral,nearest=tree.query(q)
    source=q.astype(float)
    bias=np.full(len(q),28-alt.min())
    if not original:
        # Interpolate local displacements smoothly across adjacent hairpins.
        # The terminal peninsula keeps its real offset and bearing beyond the fork.
        coarse=cKDTree(base[::3])
        delta=(en-base)[::3]
        offset=(road-a[:,3])[::3]
        for start in range(0,len(q),32768):
            sl=slice(start,start+32768)
            dist,k=coarse.query(q[sl],k=14)
            weight=(dist*dist+42**2)**-1.6
            weight*=smooth(1-dist/(dist[:,-1:]+.001))
            weight/=weight.sum(axis=1)[:,None]
            source[sl]+=np.einsum('ij,ijk->ik',weight,delta[k])
            bias[sl]=np.sum(weight*offset[k],axis=1)
        # In front of the junction, preserve the OSM continuation, hills and lake.
        shift=q-base[-1]
        tangent=base[-1]-base[-2]
        across=smooth((shift@(tangent/np.linalg.norm(tangent))+130)/170)
        across*=smooth((nearest-2220)/110)
        source+=across[:,None]*(en[-1]+shift-source)
        bias+=smooth((nearest-1980)/180)*(level-lake-bias)
    local=height(source)+bias
    wet=shapely.contains_xy(water,*source.T)
    if not original:
        # Blending the inverse of two neighbouring bends can pull a bay into
        # the dry foreground. Protect the measured inland width on the final leg.
        # Interpolate the barrier laterally towards the tip of the peninsula.
        ref=shapely.distance(shapely.points(en[2090:]),water)
        idx=nearest.clip(2090,len(en)-1)-2090
        limit=ref[idx]*smooth((nearest-2010)/80)
        wet&=lateral>=limit-step*.25
        # Clearance at a bend depends on adjacent stations as well.
        treeQ=cKDTree(q)
        for k in range(2090,len(en),4):
            nearby=treeQ.query_ball_point(base[k],max(0,ref[k-2090]-step*.5))
            wet[nearby]=False
    wet=wet.reshape(xx.shape)
    # A signed metric field separates a real shoreline from other low ground.
    coast=distance_transform_edt(~wet)-distance_transform_edt(wet)
    coast=(coast-.5*np.sign(coast))*step
    local=local.reshape(xx.shape)
    near=smooth((210-coast)/155)
    dry=np.maximum(local,level+np.clip(.011*coast,.28,1.6))
    local=np.where(wet,level-np.clip(-coast*.055,.45,7),local+(dry-local)*near)
    assert np.isfinite(local).all()
    if not original:
        check=cKDTree(q[wet.ravel()]).query(base[2090:])[0]
        print('last leg shoreline at 52.25 / 57.825 / 59 / 60 km',np.round(check[[0,223,270,310]]),flush=True)
    fields.append((local*4).round().astype('<i2').tobytes())
    vegetation=cover(source)
    aux.append(vegetation.tobytes()+np.clip(np.rint(coast/2)+128,0,255).astype('u1').tobytes())
    r['layouts'].append([int(lo[0]),int(-hi[1]),step,xx.shape[1],xx.shape[0]])
    print('original' if original else 'scenic',xx.shape,level,wet.sum(),flush=True)

# The roads are attached to the real X105 endpoint in local EN metres.
# No inferred through traffic or parking permission on the adjoining ways.
end_ids={304892235,304892976,304892238,304892247,304892248,414226328,414226323,414226325,414226326,12879448688,298097214,9586005884}
parts={}
for obj in om.FileProcessor(str(north/'tibet.osm.pbf')).with_locations().with_filter(om.filter.KeyFilter('highway','amenity','building','barrier','tourism')):
    if obj.id not in end_ids:continue
    if obj.is_way(): locs=[[p.lon,p.lat] for p in obj.nodes]
    elif obj.is_node():locs=[[obj.location.lon,obj.location.lat]]
    else:continue
    xy=np.column_stack(pr.transform(*np.array(locs).T))
    parts[str(obj.id)]=(xy-(en[862] if obj.id==9586005884 else en[-1])).round(2).tolist()
assert len(parts)==len(end_ids)
r['namco']['features']=parts
new=far+b''.join(fields+aux)
binary.write_bytes(new)
path.write_text(json.dumps(routes,separators=(',',':'),ensure_ascii=False)+'\n',encoding='utf8',newline='\n')
manifest=root/'free-assets.json'
checks=json.loads(manifest.read_text('utf8'))
checks[binary.name]=hashlib.sha256(new).hexdigest()
manifest.write_text(json.dumps(checks,indent=2,ensure_ascii=False)+'\n',encoding='utf8',newline='\n')
print('X105',len(new),'bytes. Water datum',lake,'terminal relief',a[-1,3]-lake)
