// The route clock is not a camera clock. A nearby GPX sample never
// promotes a regional photo. Derived positions stay in a separate gallery.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import evidence from '../data/route-tracks.json' with {type:'json'};
import routes from '../data/expeditions.json' with {type:'json'};
import stations from '../data/range-stations.json' with {type:'json'};
import photos from '../data/range-photos.json' with {type:'json'};
import {groundDistance,controlPoint,coverage,sourceKind,sourceLink} from '../field-evidence.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const out=process.env.TRACK_REVIEW||join(root,'.tools','track-review');
const cache=process.env.TRACK_CACHE||join(out,'raw');
const index=process.argv.includes('--export');
const names={wild:'羌塘荒原',g109:'青藏公路',g318:'川藏公路',g219:'新藏公路',everest:'珠峰公路',kailash:'神山圣湖'};
const items=[],gaps=[],snapshots=[...photos.g109.filter(p=>p.track),...evidence.extras];
const traceURL=url=>/^https:\/\/www\.openstreetmap\.org\/user\/[\w%-]+\/traces\/\d+$/.test(url);
const point=pair=>({lon:pair[0],lat:pair[1]});
for(const [id,name] of Object.entries(names)){
  const r=routes[id],references=evidence.traces[id];
  const audit=coverage(r,stations[id],photos[id]);
  const route={id,name,path:r.trace.map(([x,y])=>[x,y]),bounds:r.bounds,stops:[]};
  for(const site of audit.points){
    const ref=references.nearest[site.index];
    if(site.id){
      assert(!ref);
      continue;
    }
    const obj={...site,route:id,road:name};
    if(ref){
      const [key,utc,lon,lat,distance]=ref;
      const url=references.tracks[key];
      assert(traceURL(url)&&url.endsWith('/'+key));
      assert(Number.isFinite(Date.parse(utc))&&utc.endsWith('Z'));
      assert(Math.abs(distance-groundDistance({lon,lat},site))<2&&distance<=500);
      let offset=Infinity,chain;
      for(let m=0;m<=r.length;m+=25){
        const d=groundDistance(controlPoint(r,m),{lon,lat});
        if(d<offset){offset=d;chain=m}
      }
      assert(offset<=61&&Math.abs(chain-site.m)<=500);
      obj.witness={key,url,utc,lon,lat,distance,roadSample:chain};
    }
    if(id==='g109')obj.probes=snapshots.filter(p=>p.track.derived&&p.track.spot===site.index&&Math.abs(p.track.meters-site.m)<=500).map(p=>p.id);
    route.stops.push(obj);
    gaps.push(obj);
  }
  items.push(route);
}
for(const p of snapshots){
  const m=p.track,[[start,x,y],[end,a,b]]=m.samples;
  const clock=m.time??p.camera.time;
  assert.equal(Date.parse(clock+'+08:00')/1000,m.at);
  assert(traceURL(m.source)&&sourceLink(p)&&p.author==='Liuxingy');
  assert(start<=m.at&&m.at<=end&&start<end);
  const t=(m.at-start)/(end-start);
  const pos={lon:x+(a-x)*t,lat:y+(b-y)*t};
  const projected=controlPoint(routes.g109,m.meters);
  assert(Math.abs(groundDistance(projected,pos)-m.offset)<3);
  if(m.derived){
    assert(p.lat==null&&p.lon==null&&sourceKind(p)==='region'&&m.motion60>=0);
  }else{
    assert(sourceKind(p)==='landscape');
    assert(Math.abs(groundDistance(pos,p)-m.gap)<2&&m.gap<=500);
  }
}
assert.equal(new Set(snapshots.map(p=>p.previewSHA256)).size,snapshots.length);
const totals={gaps:gaps.length,gpx:gaps.filter(s=>s.witness).length,located:snapshots.filter(p=>!p.track.derived).length,
  inferred:snapshots.filter(p=>p.track.derived).length,videos:evidence.videos.length};
console.log('Evidence inventory',totals);
if(!index)process.exit(0);

for(const dir of [out,join(out,'photo'),join(out,'video'),cache])await mkdir(dir,{recursive:true});
async function get(src,file,sha){
  const url=new URL(src);
  assert(url.protocol==='https:'&&['upload.wikimedia.org','thumb.wikimedia.org'].includes(url.host));
  let bytes=await readFile(file).catch(e=>{if(e.code!=='ENOENT')throw e});
  if(!bytes){
    if(!process.argv.includes('--fetch'))throw Error('Missing local media. Use --fetch or provide TRACK_CACHE. '+file);
    const result=await fetch(url,{headers:{'User-Agent':'ChangthangDrive/7.1 (https://github.com/TerryPro/changthang-drive)'}});
    assert(result.ok,'HTTP '+result.status+' for '+src);
    bytes=Buffer.from(await result.arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'),sha);
    await writeFile(file,bytes);
    await new Promise(r=>setTimeout(r,1600));
  }
  assert.equal(createHash('sha256').update(bytes).digest('hex'),sha);
  return bytes;
}
for(const p of snapshots){
  const name=p.id+'.jpg';
  const dir=p.embedded===false?join(out,'photo'):join(root,'.tools','namco','preview');
  const bytes=await get(p.previewURL,join(dir,name),p.previewSHA256);
  if(p.embedded!==false)await writeFile(join(out,'photo',name),bytes);
}
for(const v of evidence.videos){
  const file=join(cache,v.id+'.webm'),target=join(out,'video',v.id+'.webm');
  assert(v.license==='CC BY-SA 4.0'&&v.mark>0&&v.mark<v.duration&&sourceLink(v));
  await get(v.preview,file,v.sha256);
  const ff=args=>execFileSync(process.env.FFMPEG||'ffmpeg',['-v','error','-nostdin','-y',...args],{windowsHide:true});
  ff(['-i',file,'-map','0:v:0','-c:v','copy','-an',target]);
  ff(['-ss',String(v.mark),'-i',target,'-frames:v','1','-q:v','2',join(out,'video',v.id+'.jpg')]);
}
for(const r of items)await writeFile(join(out,r.id+'.webp'),await readFile(join(root,'assets','expedition-'+r.id+'.webp')));
const localTraces=[];
for(const key of [11428011,11436944]){
  const file='G109-'+key+'.gpx';
  if(await stat(join(out,file)).then(s=>s.size>0).catch(()=>false))localTraces.push(key);
}
// Keep potentially restricted images outside the album. Optional public
// page links are only for follow-up. No thumbnails are fetched or packaged.
if(process.env.TRACK_LEADS){
  const links=JSON.parse(await readFile(process.env.TRACK_LEADS,'utf8'));
  for(const {route,spot,url,distance} of links){
    const target=gaps.find(g=>g.route===route&&g.index===spot);
    if(!target||!/^https:\/\/www\.flickr\.com\/photos\/[\w@.%-]+\/\d+\/?$/.test(url))continue;
    assert(Number.isFinite(distance)&&distance>=0&&distance<=500);
    (target.links??=[]).push({url,distance});
  }
}
const pack={items,totals,localTraces,photos:snapshots.sort((a,b)=>a.track.at-b.track.at),videos:evidence.videos};
const html=(await readFile(new URL('./track-review.html',import.meta.url),'utf8')).replace('/*DATA*/',()=>JSON.stringify(pack).replaceAll('<','\\u003c'));
await writeFile(join(out,'轨迹与实拍核验.html'),html);
const rows=[['路线','编号','核验点','原长里程 m','经度','纬度','距核验点 m','轨迹时间 UTC','公开轨迹','缺口','待核照片','外部原作页（未核实授权）']];
for(const s of gaps)rows.push([s.road,s.index,s.name,s.m,s.lon.toFixed(6),s.lat.toFixed(6),
  s.witness?.distance,s.witness?.utc,s.witness?.url,'缺独立定位实拍',s.probes?.join(' '),s.links?.map(l=>l.url).join(' ')]);
await writeFile(join(out,'待核地点.csv'),'\ufeff'+rows.map(r=>r.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n');
await writeFile(join(out,'待核地点.geojson'),JSON.stringify({type:'FeatureCollection',
  features:gaps.map(s=>({type:'Feature',geometry:{type:'Point',coordinates:[s.lon,s.lat]},properties:{
    name:s.name,route:s.route,station:s.index,meters:s.m,track:s.witness?.url??null,leads:s.links?.map(l=>l.url)??[],photoVerified:false}}))},null,2));
console.log('Saved',out);
