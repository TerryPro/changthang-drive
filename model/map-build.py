"""Offline north-up map preparation. Uses WGS84 geodesic lengths and a local
equidistant cylindrical grid. Source/attribution and cache layout in ASSETS.md.
No gameplay coordinates are substituted for latitude and longitude.
"""
from pathlib import Path
import os, json, math, sys, time, io, urllib.request, concurrent.futures
import numpy as np
from pyproj import Geod
import tifffile

cache=Path(os.environ['NORTH'])
output=Path(__file__).resolve().parents[1]
geod=Geod(ellps='WGS84')
# OSM ways in travel order. Negative ID traverses that way in reverse.
# Offset None selects the last 20km. The classic tracks are regional references.
lines={
 'wild':([-248458616,-248458624],None,'双湖以北 · 冰原方向'),
 'g109':([311151579],None,'G109 · 五道梁'),
 'g318':([-49209937],None,'G318 · 鲁朗河谷'),
 'g219':([-51676703],None,'G219 · 日土至班公湖'),
 'namco':([1565418987,1565418989,1565418988,1391417657,27167596],0,'那根拉山口 · 纳木错东岸'),
 'everest':([1290883001],None,'S515 · 加吾拉山口'),
 'kailash':([121518436,243691703,243691708,243691700,243691701,243691704,243691699,243691702,51676592,317176434,258365317],0,'G219 · 冈仁波齐与玛旁雍错'),
 'lake':([318671831],None,'S301 · 双湖西侧'),
 'tanggula':([-35476714,-261490849,-35476715],None,'G109 · 唐古拉山北坡'),
 'glacier':([-39366490,-1391415300],0,'G318 · 然乌以北'),
 'lake-geo':([283610195],8000,'纳木错南岸'),
 'tanggula-geo':([-35476714],None,'G109 · 唐古拉山口'),
 'glacier-geo':([1391415322,61509345],0,'G318 · 然乌湖西岸'),
}
def load():
    return [json.loads(q) for name in ('tibet','qinghai') for q in (cache/(name+'.jsonl')).open(encoding='utf8')]
def lengths(points):
    x,y=points.T
    return np.r_[0.,np.cumsum(geod.inv(x[:-1],y[:-1],x[1:],y[1:])[2])]
def section(ways,ids,lo):
    coords=[]
    for ident in ids:
        p=ways[abs(ident)][::1 if ident>0 else -1]
        if coords:
            assert coords[-1]==p[0],(ident,coords[-1],p[0])
        coords.extend(p[int(bool(coords)):])
    xy=np.array(coords)
    s=lengths(xy)
    if lo is None:lo=s[-1]-20000
    assert lo>=0 and s[-1]>=lo+19999.99
    at=np.r_[lo,s[(s>lo)&(s<lo+20000)],lo+20000]
    return np.column_stack([np.interp(at,s,k) for k in xy.T])
def bounds(ident,xy):
    p=xy.copy()
    if ident=='kailash':p=np.vstack([p,[81.3119303,31.0678394],[81.48,30.746]])
    if ident=='g219':p=np.vstack([p,[79.759,33.508]])
    if ident=='namco':p=np.vstack([p,[90.846,30.80]])
    # Project equal local distances to equal pixel spans. Never rotate or shear.
    x,y=(p.max(axis=0)+p.min(axis=0))/2
    sx=geod.inv(x-.005,y,x+.005,y)[2]*100
    sy=geod.inv(x,y-.005,x,y+.005)[2]*100
    dx,dy=np.ptp(p,axis=0)*[sx,sy]
    aspect=1.25
    h=max(7100,dy/.69,dx/(aspect*.69))
    w=aspect*h
    return [x-w*.5/sx,y-h*.5/sy,x+w*.5/sx,y+h*.5/sy],w
def allroutes(doc):
    ways={i:p for k,_,i,_,_,p in doc if k=='road'}
    routes={}
    for ident,(ids,offset,title) in lines.items():
        xy=section(ways,ids,offset)
        box,w=bounds(ident,xy)
        print(ident,len(xy),np.round(box,4),round(w))
        routes[ident]=(xy,box,w)
    return routes

def part(url,path,start,size):
    if path.exists() and path.stat().st_size==size:return path.read_bytes()
    for attempt in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url,headers={'Range':f'bytes={start}-{start+size-1}'}),timeout=60) as f:
                assert f.status==206 and f.headers['Content-Range'].startswith(f'bytes {start}-{start+size-1}/')
                data=f.read(size)
                assert len(data)==size
                path.write_bytes(data)
                return data
        except Exception as exc:
            print(path.name,exc,flush=True)
            if attempt==2:raise
            time.sleep(2)
def read_tile(lat,lon,level,jobs,older=False):
    key=f'N{lat:02}E{lon:03}'
    name=f'ESA_WorldCover_10m_2021_v200_{key}_S2RGBNIR.tif'
    url=f'https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N{lat:02}/'+name
    if older:
        url=url.replace('2021','2020').replace('v200','v100')
        key='old-'+key
    head=part(url,cache/(key+'.head'),0,65536)
    with tifffile.TiffFile(io.BytesIO(head)) as tif:
        page=tif.pages[level]
        assert page.tilewidth==page.tilelength==1024
        n=math.ceil(page.shape[0]/1024)
        for x,y in sorted(jobs):
            pos=y*n+x
            target=cache/f'{key}-{level}-{x}-{y}.npy'
            if target.exists():continue
            block=part(url,target.with_suffix('.tile'),page.dataoffsets[pos],page.databytecounts[pos])
            pixels=page.decode(block,pos)[0][0]
            assert pixels.shape==(1024,1024,4)
            np.save(target,pixels)
            print('RGB',target.name,flush=True)
def tiles(box):
    west,south,east,north=box
    for lat in range(math.floor(south),math.ceil(north)):
        for lon in range(math.floor(west),math.ceil(east)):
            yield lat,lon
def level_for(w):return 0 if w<17500 else 1
def cache_rgb(routes):
    work={}
    for ident,(xy,box,w) in routes.items():
        level=level_for(w)
        res=12000>>level
        west,south,east,north=box
        for lat,lon in tiles(box):
            a,b=sorted([int(max(0,min(.999999,v-lon))*res)//1024 for v in [west,east]])
            c,d=sorted([int(max(0,min(.999999,lat+1-v))*res)//1024 for v in [north,south]])
            items=work.setdefault((lat,lon,level),set())
            items.update((x,y) for x in range(a,b+1) for y in range(c,d+1))
    print('blocks',sum(map(len,work.values())))
    with concurrent.futures.ThreadPoolExecutor(7) as pool:
        futures=[pool.submit(read_tile,*key,jobs) for key,jobs in work.items()]
        for future in futures:future.result()
        # Fill only tiles where the 2021 product has no valid land pixels.
        futures=[]
        for (lat,lon,level),jobs in work.items():
            extra=set()
            res=12000>>level
            for x,y in jobs:
                a=np.load(cache/f'N{lat:02}E{lon:03}-{level}-{x}-{y}.npy',mmap_mode='r')
                if (a[:res-y*1024,:res-x*1024,:]==0).all(axis=2).any():extra.add((x,y))
            if extra:futures.append(pool.submit(read_tile,lat,lon,level,extra,True))
        for future in futures:future.result()
if __name__=='__main__':
    doc=load()
    routes=allroutes(doc)
    if '--fetch' in sys.argv:cache_rgb(routes)

# Build a fixed WGS84 satellite raster with a local, equal-scale grid. Reproject
# the pixels at their centres. Only the requested COG blocks have been fetched.
def composite(lat,lon,step,x,y):
    file=f'N{lat:02}E{lon:03}-{step}-{x}-{y}.npy'
    block=np.load(cache/file)
    previous=cache/('old-'+file)
    if previous.exists():
        holes=(block==0).all(axis=2)
        block[holes]=np.load(previous)[holes]
    return block

def satellite(box,w):
    from scipy.ndimage import map_coordinates, gaussian_filter
    nx,ny=1800,1440
    west,south,east,north=box
    step=level_for(w)
    res=12000>>step
    xs=np.linspace(west,east,nx,endpoint=False)+(east-west)/nx/2
    ys=np.linspace(north,south,ny,endpoint=False)-(north-south)/ny/2
    rgb=np.zeros((ny,nx,4),np.float32)
    for lat,lon in tiles(box):
        jj=np.where((ys>=lat)&(ys<lat+1))[0]
        ii=np.where((xs>=lon)&(xs<lon+1))[0]
        if not len(jj) or not len(ii):continue
        x=np.clip((xs[ii]-lon)*res-.5,0,res-1)
        y=np.clip((lat+1-ys[jj])*res-.5,0,res-1)
        ax,bx=int(x.min())//1024,int(x.max())//1024
        ay,by=int(y.min())//1024,int(y.max())//1024
        source=np.vstack([np.hstack([composite(lat,lon,step,i,j)
                         for i in range(ax,bx+1)]) for j in range(ay,by+1)])
        u,v=np.meshgrid(x-ax*1024,y-ay*1024)
        for band in range(4):
            rgb[jj[0]:jj[-1]+1,ii[0]:ii[-1]+1,band]=map_coordinates(source[:,:,band],[v,u],order=1,mode='nearest')
    # WorldCover v200 GDAL metadata: band order is B04 B03 B02 B08.
    invalid=rgb.max(axis=2)==0
    print('residual missing pixels',round(invalid.mean()*100,3))
    assert invalid.mean()<.13
    r,g,b,nir=rgb.transpose(2,0,1)
    ndvi=(nir-r)/(nir+r+1)
    water=np.clip((g-nir)/(g+nir+1)*2,0,1)*np.clip((1500-nir)/900,0,1)
    plants=np.clip((ndvi-.16)*1.9,0,1)
    lum=.26*r+.58*g+.16*b
    scale=np.clip(np.percentile(lum,95),2200,4800)
    contrast=(lum-gaussian_filter(lum,4))/(lum+410)
    out=np.maximum(rgb[:,:,:3],0)/(scale+lum[:,:,None]*.36)
    out=np.clip(out*1.04,0,1)**.68
    grey=out.mean(axis=2,keepdims=True)
    out=grey+(out-grey)*1.36
    out+=np.array([-.032,.068,-.035])*plants[:,:,None]
    out+=np.array([-.095,.13,.204])*water[:,:,None]
    out+=.22*contrast[:,:,None]
    rgb8=np.clip(out*244+[6,11,16],0,255)
    if invalid.any():
        # Some snowfields have no valid observations in either optical mosaic.
        # Mark them with shaded terrain from the co-registered GLO-90 raster.
        from scipy.ndimage import maximum_filter
        terrain=np.zeros((ny,nx),np.float32)
        for lat,lon in tiles(box):
            jj=np.where((ys>=lat)&(ys<lat+1))[0]
            ii=np.where((xs>=lon)&(xs<lon+1))[0]
            if not len(ii) or not len(jj) or not invalid[jj[0]:jj[-1]+1,ii[0]:ii[-1]+1].any():continue
            name=f'Copernicus_DSM_COG_30_N{lat:02}_00_E{lon:03}_00_DEM'
            file=cache.parent/'cache'/(name+'.tif')
            if not file.exists():
                file=cache/(name+'.tif')
                if not file.exists():
                    url=f'https://copernicus-dem-90m.s3.amazonaws.com/{name}/{name}.tif'
                    with urllib.request.urlopen(url,timeout=60) as response:
                        file.write_bytes(response.read())
            tile=tifffile.imread(file)
            u,v=np.meshgrid((xs[ii]-lon)*1200,(lat+1-ys[jj])*1200)
            terrain[jj[0]:jj[-1]+1,ii[0]:ii[-1]+1]=map_coordinates(tile,[v,u],order=3,mode='nearest')
        gy,gx=np.gradient(gaussian_filter(terrain,1.6),w/nx)
        shade=np.clip((.56+.6*gx+.56*gy)/np.sqrt(1+gx*gx+gy*gy),-.28,.99)
        hill=(.8+.32*shade[:,:,None])*[177.,196.,209.]
        mask=gaussian_filter(maximum_filter(invalid,3).astype(float),1.25)
        mask[invalid]=1
        rgb8=rgb8*(1-mask[:,:,None])+mask[:,:,None]*hill
    return np.uint8(np.clip(rgb8,0,255))

def features(doc):
    from shapely.geometry import LineString,shape,Point
    from shapely.strtree import STRtree
    features=[]
    for k,t,i,n,r,p in doc:
        if k=='area':
            if t!='water' or not n:continue
            geo=shape(p)
        elif k=='poi':
            if t not in ['town','hamlet','city','village','peak','saddle','viewpoint','attraction','pass','mountain_pass']:continue
            if n.startswith('Tanggula Pass'):n='唐古拉山口'
            if n.startswith('Kya Wu Lha'):n='加吾拉山口'
            if not any('\u4e00'<=c<='\u9fff' for c in n):continue
            geo=Point(p)
        else:
            if t in ('service','path','residential','stream'):continue
            geo=LineString(p)
        features.append((geo,k,t,i,n,r))
    return features,STRtree([v[0] for v in features])

def project(ident,xy,box,width,index):
    from shapely.geometry import box as shape_box
    import re
    west,south,east,north=box
    def pt(p):return [round((p[0]-west)*1800/(east-west),1),round((north-p[1])*1440/(north-south),1)]
    clip=shape_box(*box)
    data,tree=index
    features=[]
    cities=[]
    for num in tree.query(clip):
        g,k,t,i,n,r=data[num]
        if k=='poi':
            if n.endswith('酒店') or len(n)>16:continue
            cities.append([n,t,*pt(g.coords[0])])
            continue
        if not g.is_valid:continue
        cut=g.intersection(clip)
        if cut.is_empty:continue
        if k=='area':
            if cut.area>clip.area*.007 and cut.geom_type in ('Polygon','MultiPolygon'):
                cities.append([n,'water',*pt(cut.representative_point().coords[0])])
            continue
        kind='rail' if k=='rail' else 'river' if k=='stream' else 'major' if t in ['motorway','primary','trunk','secondary'] else 'minor'
        shape=cut.simplify(width/1800/105000*.42)
        for obj in getattr(shape,'geoms',[shape]):
            if obj.geom_type!='LineString' or obj.length<(east-west)*.001:continue
            ref=re.search(r'[GSX][0-9]{3}',r)
            features.append([kind,ref.group() if ref else '',[pt(v) for v in obj.coords]])
    ids,offset,desc=lines[ident]
    cities.sort(key=lambda p: (['water','city','town','saddle','mountain_pass','village','peak','hamlet','pass','viewpoint','attraction'].index(p[1]),p[0]))
    return dict(bounds=np.round(box,8).tolist(),width=round(width,2),desc=desc,ways=ids,
                trace=[[*pt(v),round(s,1)] for v,s in zip(xy,lengths(xy))],labels=cities,features=features)

if __name__=='__main__' and '--bake' in sys.argv:
    from PIL import Image
    index=features(doc)
    manifest={}
    for ident,(xy,box,w) in routes.items():
        manifest[ident]=project(ident,xy,box,w,index)
        image=cache/f'north-{ident}.webp'
        if not image.exists() or '--refresh' in sys.argv or ident in sys.argv:
            pixels=satellite(box,w)
            Image.fromarray(pixels).save(image,quality=78,method=4)
        print(ident,'webp',image.stat().st_size,len(manifest[ident]['features']),flush=True)
    (cache/'atlas.json').write_text(json.dumps(manifest,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
