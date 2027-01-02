"""V6 driving centrelines. Run from the repo after map-extract.py.
NORTH contains the Geofabrik extracts, CHANGTHANG_CACHE holds GLO-90 tiles.
Roads © OpenStreetMap contributors (ODbL 1.0). Elevation credits in ASSETS.md.
"""
from pathlib import Path
import json,os,hashlib
from functools import lru_cache
import numpy as np
from scipy.ndimage import gaussian_filter1d, map_coordinates, distance_transform_edt
from pyproj import Geod, Transformer
from shapely.geometry import shape,LineString
import shapely
import tifffile
root=Path(__file__).resolve().parents[1]
cache=Path(os.environ['CHANGTHANG_CACHE'])
north=Path(os.environ['NORTH'])
g=Geod(ellps='WGS84')
routes={
 'wild':(40,[-248458616,-248458624]),
 'g109':(60,[262164370,35472031,311151583,311151585,311151580,311151584,311151581,311151579]),
 'g318':(42,[-49209937,-401959070,-401959077,-401959073,-401959076,-1320953414,-70517710,-1320953415,-70517716,-70517721,-402874310]),
 'g219':(44,[-51676703,347255234,347255243,347255240,-51675754,-347255247,-347255232,-392834929]),
 'namco':(60,[887040209,404098305,404098303,1569801206,1569801204,404098307,1041205452,1041205451,1041205454,1041205453,404098302,1565418987,1565418989,1565418988,1391417657,27167596]),
 'everest':(40,[-1290882984,-1515570953,-1290883001]),
 'kailash':(48,[121518436,243691703,243691708,243691700,243691701,243691704,243691699,243691702,51676592,317176434,258365317,304334327,304334331,317176435,51676621,265448961,51676623,265448956])
}
ways={}; lakes=[]; pois=[]; lines=[]
for region in ('tibet','qinghai'):
    with (north/(region+'.jsonl')).open(encoding='utf8') as doc:
        for line in doc:
            k,t,i,name,ref,p=json.loads(line)
            if k=='road':ways[i]=p
            if k=='poi' and t in ('town','saddle','city','village','peak') and any('\u4e00'<=q<='\u9fff' for q in name):pois.append((name,t,p))
            if k in ('rail','stream') and t!='stream':lines.append(('rail' if k=='rail' else 'river',ref,p))
            if k=='area' and t=='water' and name in ('纳木错','班公错','玛旁雍错','拉昂错'):lakes.append(shape(p))
def distances(xy):
    x,y=xy.T
    return np.r_[0.,np.cumsum(g.inv(x[:-1],y[:-1],x[1:],y[1:])[2])]
def interp(v,x,y):
    return np.column_stack([np.interp(v,x,c) for c in y.T])
@lru_cache(maxsize=12)
def tile(i,j):
    f=f'Copernicus_DSM_COG_30_N{j:02}_00_E{i:03}_00_DEM.tif'
    file=cache/f
    if not file.exists():file=north/f
    if not file.exists():file=Path(os.environ.get('SURVEY_EXTRA',cache))/f
    return tifffile.imread(file) if file.exists() else None
def dem(lon,lat,required=True):
    h=np.full(lon.shape,np.nan)
    for x in range(int(lon.min()),int(lon.max())+1):
        for y in range(int(lat.min()),int(lat.max())+1):
            valid=(np.floor(lon)==x)&(np.floor(lat)==y)
            if not valid.any():continue
            img=tile(x,y)
            if img is None:
                if required:raise ValueError((x,y))
                continue
            h[valid]=map_coordinates(img,[(y+1-lat[valid])*1200,(lon[valid]-x)*1200],order=1,mode='nearest')
    return h
def allocate(key,points,m):
    # Reference intervals of 25 m. Allocate by curvature, with smooth ramps
    # around the three full-scale scenic sections of X105.
    speed=np.diff(points,axis=0)
    speed/=np.linalg.norm(speed,axis=1)[:,None]
    psi=np.unwrap(np.arctan2(speed[:,0],speed[:,1]))
    turn=np.abs(np.diff(psi))
    kappa=np.abs(np.gradient(gaussian_filter1d(psi,1.35),25))
    center=(m[:-1]+m[1:])/2000
    if key=='namco':
        breaks=[0,7.25,9.5,19.75,24.25,31.5,40.5,51.25,52.25,60]
        budget=[1.60,2.25,2.05,4.50,2.25,1.80,2.15,1,2.4]
        protected=[1,3,7]
    else:
        breaks=[0,m[-1]/1000];budget=[20];protected=[]
    w=np.zeros(len(center))
    for i,(a,b) in enumerate(zip(breaks[:-1],breaks[1:])):
        q=(center>a)&(center<b);chain=center[q]
        if i in protected:w[q]=1;continue
        e=np.zeros(len(chain))
        if i-1 in protected:e=np.maximum(e,np.clip(1-(chain-a)/.28,0,1))
        if i+1 in protected:e=np.maximum(e,np.clip(1-(b-chain)/.28,0,1))
        e=e*e*(3-2*e)
        anchors=0
        if key=='namco':
            spots=[2.2,9.6,10.325,25.1,26.2,30.8,30.975,59.90]
            anchors=np.max(np.exp(-.5*((chain[:,None]-np.array(spots))/.075)**2),axis=1)
        seed=np.clip(gaussian_filter1d(kappa,1.25)[q]*47+.48*anchors,0,1)
        floor=np.minimum(1,1.1*np.maximum(np.r_[turn,0],np.r_[0,turn]))[q]
        lo=0;hi=18
        if np.maximum(floor,.12).sum()*.025>budget[i]:floor*=.6
        for _ in range(50):
            gain=(lo+hi)/2
            f=np.maximum(floor,e+(1-e)*np.minimum(1,.12+gain*(.055+seed)))
            if f.sum()*.025<budget[i]:lo=gain
            else:hi=gain
        w[q]=f
    assert abs(w.sum()*25-20000)<.01
    return w
def bake(key,length,ids):
    chain=[]
    for i in ids:
        xy=ways[abs(i)][::1 if i>0 else -1]
        assert not chain or chain[-1]==xy[0],(key,i)
        chain.extend(xy[int(bool(chain)):])
    points=np.array(chain);meter=distances(points)
    n=length*1000
    assert meter[-1]>=n,(key,meter[-1])
    start=meter[-1]-n if key in ('namco','wild','g109') else 0
    m=np.arange(0,n+1,25.)
    ll=interp(m+start,meter,points)
    lon,lat=ll.mean(axis=0)
    proj=Transformer.from_crs(4326,f'+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m',always_xy=True)
    en=np.column_stack(proj.transform(*ll.T))
    z=dem(*ll.T)
    altitude=gaussian_filter1d(z,6)
    w=allocate(key,en,m)
    s=np.r_[0.,np.cumsum(w*25)]
    H=np.r_[0.,np.cumsum(np.diff(altitude)*w)]
    # Absolute positions in the local EN frame for the full route. The
    # shortened alignment preserves bearing and integrates local grade.
    forward=np.diff(en,axis=0)
    forward/=np.linalg.norm(forward,axis=1)[:,None]
    compressed=np.vstack([np.zeros(2),np.cumsum(forward*w[:,None]*25,axis=0)])
    if key=='everest':
        # Two adjacent stacks of switchbacks. Independent scaling of each
        # tangent can fold one shelf onto the next. Relax the XY polyline
        # with clearance constraints, then integrate its actual stationing.
        from scipy.spatial import cKDTree
        compressed=.45*compressed+.55*(en-en[0])*20000/n
        for _ in range(65):
            pairs=cKDTree(compressed).query_pairs(42,output_type='ndarray')
            i,j=pairs[np.abs(s[pairs[:,0]]-s[pairs[:,1]])>82].T
            if len(i)==0:break
            d=compressed[i]-compressed[j]
            norm=np.maximum(.05,np.linalg.norm(d,axis=1))
            push=d*((42-norm)/norm)[:,None]*.13
            shift=np.zeros_like(compressed)
            np.add.at(shift,i,push);np.add.at(shift,j,-push)
            compressed+=gaussian_filter1d(np.clip(shift,-5,5),2.1,axis=0)
        s=np.r_[0.,np.cumsum(np.linalg.norm(np.diff(compressed,axis=0),axis=1))]
        compressed*=20000/s[-1]
        s*=20000/s[-1]
        H=np.r_[0.,np.cumsum(np.diff(altitude)*np.diff(s)/25)]
    compressed-=compressed.mean(axis=0)
    assert LineString(compressed).is_simple,key
    print(key,len(ll),'z',np.round(z[::len(z)//8]),'game range',np.round(np.ptp(compressed,axis=0)), 'simple',LineString(compressed).is_simple,'grade',round(max(abs(np.diff(altitude)/25)),2),flush=True)
    # Project a fixed north-up map. The rendered driver never moves on a
    # second, arbitrarily scaled atlas trace.
    x0,y0=ll.min(axis=0);x1,y1=ll.max(axis=0)
    sx,sy=g.inv(lon-.005,lat,lon+.005,lat)[2]*100,g.inv(lon,lat-.005,lon,lat+.005)[2]*100
    width=max(9500,(x1-x0)*sx/.77,(y1-y0)*sy*1.25/.77)
    cx,cy=(x1+x0)/2,(y1+y0)/2
    bounds=[cx-width/sx/2,cy-width/sy*.4,cx+width/sx/2,cy+width/sy*.4]
    def px(a,b):return [round(900+(a-cx)*1800*sx/width,2),round(720-(b-cy)*1800*sy/width,2)]
    labels=[[name,t,*px(x,y)] for name,t,(x,y) in pois if bounds[0]<x<bounds[2] and bounds[1]<y<bounds[3]]
    labels.sort(key=lambda a:['saddle','town','city','peak','village'].index(a[1]))
    features=[]
    for t,ref,poly in lines:
        if not any(bounds[0]<x<bounds[2] and bounds[1]<y<bounds[3] for x,y in poly):continue
        poly=LineString(poly).simplify(.00022)
        features.append([t,ref,[px(*q) for q in poly.coords]])
    print('landmarks',labels[:4])
    # Render survey and horizon heights. A zero denotes missing peripheral
    # tiles, never a zero-altitude road.
    size=641
    pitch=200
    u,v=np.meshgrid((np.arange(size)-320)*pitch,(320-np.arange(size))*pitch)
    latlon=proj.transform(u,v,direction='INVERSE')
    grid=dem(*latlon,False)
    water=np.zeros_like(grid,bool)
    for poly in lakes:
        if poly.bounds[0]>latlon[0].max() or poly.bounds[2]<latlon[0].min() or poly.bounds[1]>latlon[1].max() or poly.bounds[3]<latlon[1].min():continue
        water|=shapely.contains_xy(poly,*latlon)
    field=np.nan_to_num(grid).round().astype('<i2')
    field[water]*=-1
    # Near field with inverse-distance blending of local road displacements.
    # Different switchbacks share one heightfield instead of separate ribbons.
    from scipy.spatial import cKDTree
    fields=[field];layouts=[]
    for original in (False,True):
        base=en if original else compressed
        alt=altitude if original else H
        step=64 if original else 40
        west,south=(np.floor((base.min(axis=0)-3400)/step)*step).astype(int)
        east,nth=(np.ceil((base.max(axis=0)+3400)/step)*step).astype(int)
        xx,yy=np.meshgrid(np.arange(west,east+1,step),np.arange(nth,south-1,-step))
        q=np.column_stack([xx.ravel(),yy.ravel()])
        if original:
            source=q
            plane=alt.min()-28
            anchor=0
        else:
            d,which=cKDTree(base[::6]).query(q,k=12)
            weights=1/(300**2+d*d)**1.6
            weights/=weights.sum(axis=1)[:,None]
            src=(en-base*1.32)[::6]
            source=1.32*q+(src[which]*weights[:,:,None]).sum(axis=1)
            anchor=(altitude[::6][which]*weights).sum(axis=1)
            plane=((alt.min()-28-alt[::6][which])*weights).sum(axis=1)
        llgrid=proj.transform(*source.T,direction='INVERSE')
        height=dem(*llgrid,False)
        sea=np.zeros_like(height,bool)
        for poly in lakes:
            if poly.bounds[0]>llgrid[0].max() or poly.bounds[2]<llgrid[0].min() or poly.bounds[1]>llgrid[1].max() or poly.bounds[3]<llgrid[1].min():continue
            sea|=shapely.contains_xy(poly,*llgrid)
        h=(height-anchor)*(1 if original else .72)-plane
        h=np.nan_to_num(h,nan=0.).reshape(xx.shape)
        if key in ('namco','kailash','g219'):
            wet=sea.reshape(xx.shape)
            h=np.maximum(21.,h)
            if wet.any():
                shore=distance_transform_edt(~wet)*step
                h=np.minimum(h,21+shore*.28)
                h[wet]=10.
        layouts.append([int(west),int(-nth),step,xx.shape[1],xx.shape[0]])
        fields.append((h*4).round().clip(-32760,32760).astype('<i2'))
    raw=b''.join(f.tobytes() for f in fields)
    name='survey-'+key+'.bin'
    (root/'assets'/name).write_bytes(raw)
    checks[name]=hashlib.sha256(raw).hexdigest()
    return dict(layouts=layouts,length=n,center=[lon,lat],ways=ids,bounds=bounds,width=round(width,2),labels=labels,features=features,
        samples=np.column_stack([en,z,altitude,s,compressed,H]).round(2).tolist(),
        trace=[[*px(*p),int(r)] for p,r in zip(ll,m)])
checks=json.loads((root/'free-assets.json').read_text('utf8'))
# Preserve newer high-resolution surveys during a legacy rebuild. For an
# intentional update use bake-71.py (six routes) or bake-namco.py (X105).
saved=root/'data/expeditions.json'
existing=json.loads(saved.read_text('utf8')) if saved.exists() else {}
result={}
for key,row in routes.items():
    old=existing.get(key,{})
    result[key]=old if 'ranges' in old or 'namco' in old else bake(key,*row)
(root/'data/expeditions.json').write_text(json.dumps(result,separators=(',',':'),ensure_ascii=False)+'\n',encoding='utf8')
(root/'free-assets.json').write_text(json.dumps(checks,indent=2,ensure_ascii=False)+'\n',encoding='utf8')
