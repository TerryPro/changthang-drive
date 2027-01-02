"""Rebuild only the six non-X105 surveys. All projections are WGS84, east/north metres.
Use the same OSM extract and corridor as the map. Stage first, do not publish
any part of a new dataset until every route has complete elevation coverage.
"""
import os, json, hashlib, zlib
from functools import lru_cache
from pathlib import Path
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter1d, distance_transform_edt
from scipy.spatial import cKDTree
from pyproj import Transformer, Geod
from shapely.geometry import shape, LineString, Point
import shapely
import tifffile
import osmium
from ground_field import corridor_source, smooth

root=Path(__file__).resolve().parents[1]
cache=Path(os.environ['DEM71'])
north=Path(os.environ['NORTH'])
out=Path(os.environ['FIELD71'])/'stage'
out.mkdir(exist_ok=True)
route_file=root/'data/expeditions.json'
routes=json.loads(route_file.read_text('utf8'))
keys=[k for k in routes if k!='namco']
wanted={abs(i) for k in keys for i in routes[k]['ways']}
roads,water,labels,tags={},{},{},{}
for region in ['tibet','qinghai']:
    for line in (north/(region+'.jsonl')).open(encoding='utf8'):
        kind,t,i,name,ref,p=json.loads(line)
        if kind=='road' and i in wanted: roads[i]=p
        if kind=='area' and t=='water':
            poly=shape(p)
            if poly.area>.000025: water[i]=(name,poly)
        if kind=='poi': labels[i]=(name,t,p)
    for obj in osmium.FileProcessor(str(north/(region+'.osm.pbf'))).with_filter(osmium.filter.KeyFilter('highway')):
        if obj.is_way() and obj.id in wanted: tags[obj.id]=dict(obj.tags)
geod=Geod(ellps='WGS84')
focus={'wild':[9334201925,9334201930],'g318':[8505192966],
       'everest':[164979149,288180659],'kailash':[250954728]}
water_ids={'g318':[1575705638],'g219':[1904291,308421858,23391409,785641774],
           'kailash':[88849918,15040395],'g109':[727480594,2305654298]}
@lru_cache(8)
def tile(i,j):
    name=f'Copernicus_DSM_COG_10_N{j:02}_00_E{i:03}_00_DEM.tif'
    img=tifffile.imread(cache/name)
    assert img.shape==(3600,3600) and np.isfinite(img).all()
    return img

def heights(proj,points):
    lon,lat=proj.transform(*points.T,direction='INVERSE')
    out=np.full(len(lat),np.nan)
    code=lon.astype(int)+1000*lat.astype(int)
    for k in np.unique(code):
        sel=code==k
        x,y=int(k%1000),int(k//1000)
        a=tile(x,y)
        out[sel]=map_coordinates(a,[(y+1-lat[sel])*3600,(lon[sel]-x)*3600],order=1,mode='nearest')
    # Far horizons in the Tsangpo gorge reach far below the high roads.
    assert np.all((out>0)&(out<9000)), (np.min(out),np.max(out))
    return out

def check_alignment(k,r,pr,en):
    # Re-read actual ways, including the correct direction and chain clipping.
    chain=[]; start=0
    for i in r['ways']:
        seq=roads[abs(i)][::1 if i>0 else -1]
        assert not chain or seq[0]==chain[-1]
        chain.extend(seq[1 if chain else 0:])
    x,y=np.array(chain).T
    dist=np.r_[0.,np.cumsum(geod.inv(x[:-1],y[:-1],x[1:],y[1:])[2])]
    if k in ('wild','g109'): start=dist[-1]-r['length']
    assert start>=0 and dist[-1]>=r['length']
    m=start+np.arange(len(en))*25
    reference=np.column_stack(pr.transform(np.interp(m,dist,x),np.interp(m,dist,y)))
    err=np.linalg.norm(reference-en,axis=1)
    assert err.max()<.02, (k,err.max())
    a=0; refs=[]
    for i in r['ways']:
        props=tags[abs(i)]
        j=a+len(roads[abs(i)])-1
        lo=max(0,round(dist[a]-start));hi=min(r['length'],round(dist[j]-start))
        a=j
        if hi<=lo:continue
        kind='tunnel' if props.get('tunnel')=='yes' else 'bridge' if props.get('bridge')=='yes' else 'road'
        refs.append(dict(id=abs(i),kind=kind,name=props.get('name:zh') or props.get('name',''),start=lo,end=hi,surface=props.get('surface','unknown')))
    assert refs[0]['start']==0 and refs[-1]['end']==r['length']
    return refs,round(float(err.max()),4)

def bake(k,r):
    lon,lat=r['center']
    pr=Transformer.from_crs(4326,f'+proj=aeqd +lat_0={lat} +lon_0={lon} +datum=WGS84 +units=m',always_xy=True)
    a=np.asarray(r['samples'],dtype=float);en=a[:,:2];m=np.arange(len(a))*25
    refs,alignment=check_alignment(k,r,pr,en)
    z=heights(pr,en)
    assert 2700 < z.min() and z.max()<6100
    road=z.copy()
    # A DSM sees the hill above a tunnel. Grade the road between portals
    # from the two approach heights, without cutting away the summit.
    for ref in refs:
        if ref['kind']=='road':continue
        lo,hi=ref['start']-35,ref['end']+35
        active=(m>=lo)&(m<=hi)
        road[active]=np.interp(m[active],[lo,hi],np.interp([lo,hi],m,z))
    # The station plan is immutable. Smooth elevation only, and bound slope
    # outliers where the satellite grid averages a vertical road cut.
    center=gaussian_filter1d(road,4)
    for _ in range(80):
        diff=np.diff(center)
        if np.max(np.abs(diff))<2.63:break
        delta=np.sign(diff)*np.maximum(0,np.abs(diff)-2.55)*.5
        center[:-1]+=delta
        center[1:]-=delta
    # Ensure no staircase discontinuities at manually adjusted sections.
    center=gaussian_filter1d(center,1.6)
    assert max(abs(np.diff(center)))<3.05,(k,max(abs(np.diff(center))))
    a[:,2]=z.round(2);a[:,3]=center.round(2)
    a[:,7]=np.r_[0.,np.cumsum(np.diff(center)*np.diff(a[:,4])/25)].round(2)
    r['samples']=a.tolist()
    line=LineString(en)
    axis=(np.arange(641)-320)*200
    xx,yy=np.meshgrid(axis,-axis)
    far=heights(pr,np.column_stack((xx.ravel(),yy.ravel()))).reshape(xx.shape)
    print(k,'horizon range',round(far.min()),round(far.max()),flush=True)
    lakes=[];polygons=[]
    for i in water_ids.get(k,[]):
        name,p=water[i]
        poly=shapely.transform(p,pr.transform,interleaved=False)
        if not poly.is_valid:poly=shapely.make_valid(poly)
        shapely.prepare(poly)
        far[shapely.contains_xy(poly,xx,yy)]*=-1
        # Sample the interior of this particular water body.
        x1,y1,x2,y2=poly.bounds
        pitch=max(32,np.sqrt(poly.area)/110)
        u,v=np.meshgrid(np.arange(max(x1,-57000),min(x2,57000),pitch),np.arange(max(y1,-57000),min(y2,57000),pitch))
        keep=shapely.contains_xy(poly.buffer(-pitch*.78),u,v)
        probes=np.column_stack((u[keep],v[keep]))
        assert len(probes)>20
        datum=round(float(np.median(heights(pr,probes))),2)
        idx=int(np.argmin(shapely.distance(shapely.points(en),poly)))
        lakes.append(dict(id=i,name=name or '高原水面',datum=datum,offset=round(poly.distance(line)),station=idx*25,levels=[]))
        polygons.append(poly)
    # Higher angular detail around named peaks, snapped to the 200 m base.
    peaks=[];detail=[]
    for node in focus.get(k,[]):
        name,_,coord=labels[node]
        x,y=pr.transform(*coord)
        cx,cz=round(x/200)*200,round(-y/200)*200
        span=2400 if k=='everest' else 3600
        span=min(span,63800-max(abs(cx),abs(cz)))
        assert span>=1200
        ring=np.arange(-span,span+1,50)
        u,v=np.meshgrid(cx+ring,-cz-ring)
        ridge=heights(pr,np.column_stack([u.ravel(),v.ravel()]))
        peaks.append(dict(node=node,name=name,x=round(x),z=round(-y),cx=cx,cz=cz,span=int(span),height=round(float(heights(pr,np.array([[x,y]]))[0]))))
        # Focus on the local crest only. A higher, unrelated summit farther
        # away must not move the named peak's map position.
        around=(u.ravel()-x)**2+(v.ravel()-y)**2 <= 1450**2
        if not np.any(around):
            raise ValueError(f"{k} {name}: summit outside local grid")
        highest=int(np.argmax(np.where(around,ridge,-np.inf)))
        peaks[-1]['crest']=dict(x=int(u.ravel()[highest]),z=-int(v.ravel()[highest]),height=round(float(ridge[highest])))
        detail.append(ridge.round().astype('<i2').tobytes())
    data=dict(dem=30,alignmentError=alignment,maxGrade=round(float(max(abs(np.diff(a[:,3]))/25)),5),
              ways=refs,lakes=lakes,peaks=peaks)
    r['ranges']=data
    r['layouts']=[];fields=[];aux=[]
    for original in [False,True]:
        base=en if original else a[:,5:7]
        up=a[:,3] if original else a[:,7]
        track=up-up.min()+28
        step=30
        lo=np.floor((base.min(axis=0)-3150)/step).astype(int)*step
        hi=np.ceil((base.max(axis=0)+3150)/step).astype(int)*step
        u,v=np.meshgrid(np.arange(lo[0],hi[0]+1,step),np.arange(hi[1],lo[1]-1,-step))
        q=np.column_stack((u.ravel(),v.ravel()))
        source,bias=corridor_source(q,a,original)
        h=heights(pr,source)+bias
        lateral,idx=cKDTree(base).query(q)
        # Road cut and fill taper at the first DSM sample, especially on
        # stacked Himalayan bends. Never extrapolate the plateau into a lake.
        near=smooth((67-lateral)/57)
        h+=near*(track[idx]-h)*.83
        if lakes:
            regions=np.zeros(len(h),dtype='u1')
            for j,(lake,p) in enumerate(zip(lakes,polygons)):
                y=lake['datum']+track[lake['station']//25]-a[lake['station']//25,3]
                lake['levels'].append(round(float(y),2))
                wet=shapely.contains_xy(p,*source.T)&(lateral>step*.61)
                regions[wet]=1+j
            regions=regions.reshape(u.shape)
            if regions.any():
                dry,indices=distance_transform_edt(regions==0,return_indices=True)
                wet=distance_transform_edt(regions!=0)
                coast=(dry-wet-.5*np.sign(dry-wet))*step
                ids=regions[tuple(indices)]
                levels=np.array([0]+[v['levels'][-1] for v in lakes])[ids]
                h=h.reshape(u.shape)
                margin=smooth((161-coast)/120)
                h+=margin*np.maximum(0,levels+.024*coast-h)
                h=np.where(regions>0,levels-np.clip(-.05*coast,.5,9),h)
                coast=np.clip(np.rint(coast/2)+128,0,255).astype('u1')
            else:
                coast=np.full(u.shape,255,dtype='u1')
                ids=np.ones(u.shape,dtype='u1')
            aux.append(coast.tobytes()+ids.tobytes())
        assert np.isfinite(h).all() and abs(h).max()<8150
        fields.append((h*4).round().astype('<i2').tobytes())
        r['layouts'].append([int(lo[0]),int(-hi[1]),step,u.shape[1],u.shape[0]])
    raw=far.round().astype('<i2').tobytes()+b''.join(fields+aux+detail)
    data['bytes']=len(raw)
    (out/f'survey-{k}.bin').write_bytes(zlib.compress(raw,6))
    (out/(k+'.json')).write_text(json.dumps(r,ensure_ascii=False),encoding='utf8')
    print(k,'grade',data['maxGrade'],'lakes',lakes,'peaks',peaks,'ways',[(p['kind'],p['start'],p['end']) for p in refs if p['kind']!='road'],flush=True)

for k in keys:
    if os.environ.get('RESUME') and (out/(k+'.json')).exists():continue
    try:bake(k,routes[k])
    except FileNotFoundError as error:print(k,'incomplete',error,flush=True)
if not all((out/(k+'.json')).exists() for k in keys):raise SystemExit(2)
hashfile=root/'free-assets.json'
hashes=json.loads(hashfile.read_text('utf8'))
for k in keys:
    routes[k]=json.loads((out/(k+'.json')).read_text('utf8'))
    target=root/f'assets/survey-{k}.bin'
    bits=(out/target.name).read_bytes()
    target.write_bytes(bits)
    hashes[target.name]=hashlib.sha256(bits).hexdigest()
route_file.write_text(json.dumps(routes,separators=(',',':'),ensure_ascii=False)+'\n',encoding='utf8',newline='\n')
hashfile.write_text(json.dumps(hashes,indent=2,ensure_ascii=False)+'\n',encoding='utf8',newline='\n')
