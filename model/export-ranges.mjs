// Export a local review folder. It contains licensed photos and optionally
// private vehicle screenshots. Never add the output to the source repository.
import {mkdir,readFile,writeFile,copyFile,stat} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import stations from '../data/range-stations.json' with {type:'json'};
import photos from '../data/range-photos.json' with {type:'json'};
import sheets from '../data/expeditions.json' with {type:'json'};
import {namcoPack} from './namco-pack.mjs';
import {landmarkPose} from '../range-sites.js';
import {coverage,sourceKind} from '../field-evidence.js';
const dir=process.env.CHANGTHANG_QA||'.tools/v71';
const catalog=await namcoPack(process.env.CHANGTHANG_PHOTOS);
const data=[];
const names={wild:'羌塘荒原',g109:'青藏公路',g318:'川藏公路',g219:'新藏公路',everest:'珠峰公路',kailash:'神山圣湖'};
const subtitles={wild:'双湖以北 · 长红山方向',g109:'清水河 · 五道梁',g318:'色季拉 · 鲁朗河谷',g219:'日土 · 班公错东湾',everest:'切村 · 加吾拉山口',kailash:'塔钦 · 巴嘎 · 霍尔'};
await mkdir(join(dir,'photos'),{recursive:true});
for(const id of Object.keys(names)){
  const sheet=sheets[id],meta=sheet.ranges,near=photos[id].filter(p=>sourceKind(p)==='landscape');
  const audit=coverage(sheet,stations[id],photos[id]);
  const frames={},profiles={},fits={},timings=[];
  const code=key=>['g318','g109','g219'].includes(key)?key.toUpperCase():key==='everest'?'S515':key==='kailash'?'G219':'双湖';
  for(const mode of ['scenic','original']){
    const report=JSON.parse(await readFile(join(dir,mode+'_'+id+'.json'),'utf8'));
    assert(!report.quick&&report.id===id&&report.mode===mode);
    profiles[mode]=report.profile;
    assert.equal(report.profile.hazards.length,0);
    const count=q=>report.shots.filter(s=>s.kind===q).length;
    assert.equal(count('road'),80);assert.equal(count('north'),20);
    const ids=new Set(report.shots.map(s=>[s.n,s.kind,s.weather,s.time].join('/')));
    assert.equal(ids.size,report.shots.length);
    for(let j=1;j<=20;j++){
      for(const variant of ['road/clear/day','road/cloud/day','road/clear/dusk','road/clear/night','north/clear/day'])
        assert(ids.has(-j+'/'+variant),'incomplete conditions '+id+' '+j);
    }
    for(const p of near){
      assert(ids.has(p.id+'/ground/clear/day'));
      if(p.camera?.azimuth!=null)assert(ids.has(p.id+'/exif/clear/day'));
    }
    assert.equal(count('ground'),near.length);
    assert.equal(count('exif'),near.filter(p=>p.camera?.azimuth!=null).length);
    for(const n of Object.keys(landmarkPose[id]??{})){
      const fit=report.shots.find(s=>s.n===+n&&s.kind==='ground')?.fit;
      assert(fit&&fit.rms<=4&&fit.checkRms<=4&&fit.max<=8);
      assert(fit.mesh.triangles>100&&fit.mesh.distances.length===fit.count+fit.checks.length);
      assert(fit.mesh.distances.every(d=>Number.isFinite(d)&&d>=0&&d<=.15));
    }
    for(const s of report.shots){
      if(s.fit)fits[s.name]=s.fit;
      assert((await stat(join(dir,s.name))).size>1000);
      frames[s.name]=s.view;
    }
    for(let n=1;n<=20;n++)await stat(join(dir,id+'_-'+n+'.png'));
  }
  const refs=[];
  for(const p of photos[id]){
    const file=catalog.find(item=>item.photo.id===p.id);
    assert(file,'Missing licensed image '+p.id);
    await copyFile(file.file,join(dir,'photos',file.name));
    const {originalSHA1,previewSHA256,previewURL,...info}=p;
    refs.push({...info,evidence:sourceKind(p)});
  }
  const rate=await readFile(join(dir,'rates',id+'-rate.json'),'utf8').then(JSON.parse).catch(e=>{
    if(e.code!=='ENOENT')throw e;
    return null;
  });
  if(rate){
    assert(rate.id===id&&!rate.pending&&rate.runs===rate.measurements.length&&rate.rounds===rate.runs);
    const summarize=(raw,kind,file)=>{
      const t=raw.tests[0],sorted=[...t.times].sort((a,b)=>a-b);
      const sum=t.times.reduce((a,b)=>a+b,0);
      const fps=t.frames*1000/sum,p95=sorted[Math.ceil(.95*t.frames)-1];
      const url=new URLSearchParams(raw.url);
      const conditions={route:id,alignment:'scenic',car:'tank300',time:'day',weather:'clear',optics:'film',resolution:'fixed',quality:'high'};
      assert(Object.entries(conditions).every(([k,v])=>url.get(k)===v));
      assert(t.mode==='cabin'&&t.gl===0&&t.frames===t.times.length&&t.buffer.join('x')==='1280x720');
      assert(raw.film&&raw.visibility==='visible'&&!/swiftshader|llvmpipe|software/i.test(raw.gpu));
      assert(Math.abs(t.fps-fps)<=.0051&&Math.abs(t.p95Ms-p95)<=.0051);
      const windows=[];
      if(sum>=60000){
        let elapsed=0,start=0;
        for(let i=0;i<t.times.length;i++){
          elapsed+=t.times[i];
          if(elapsed<(windows.length+1)*10000)continue;
          const slice=t.times.slice(start,i+1).sort((a,b)=>a-b);
          const avg=slice.length*1000/slice.reduce((a,b)=>a+b,0);
          const q=slice[Math.ceil(.95*slice.length)-1];
          windows.push({fps:+avg.toFixed(2),p95:+q.toFixed(2),pass:avg>=45&&q<=33.3+1e-6});
          start=i+1;
        }
      }
      timings.push({kind,file,windows,ms:t.ms,frames:t.frames,fps:t.fps,p95:t.p95Ms,
        p99:+sorted[Math.ceil(.99*t.frames)-1].toFixed(2),max:+sorted.at(-1).toFixed(2),
        slow:t.times.filter(v=>v>50).length,pass:fps>=45&&p95<=33.3+1e-6&&windows.every(w=>w.pass),times:t.times.map(v=>+v.toFixed(3))});
    };
    for(const r of rate.measurements){
      assert(r.id===id&&r.file===rate.batch+'/'+id+'-'+r.round+'.json'&&/^[0-9TZ.-]+$/.test(rate.batch));
      const raw=JSON.parse(await readFile(join(dir,'rates',r.file),'utf8'));
      const t=raw.tests[0];
      assert.equal(t.fps,r.fps);assert.equal(t.p95Ms,r.p95);
      assert(t.gl===0&&t.ms>=10000&&t.buffer.join('x')==='1280x720'&&t.frames===t.times.length);
      summarize(raw,'第 '+r.round+' 轮','rates/'+r.file);
      assert.equal(r.pass,timings.at(-1).pass);
    }
    for(const [suffix,kind,ms] of [['-forest-1','林区复测 1',10000],['-forest-2','林区复测 2',10000],['','连续驾驶',60000]]){
      const file='long/'+id+suffix+'.json';
      const extra=await readFile(join(dir,file),'utf8').then(JSON.parse).catch(e=>{
        if(e.code!=='ENOENT')throw e;
        return null;
      });
      if(!extra)continue;
      assert(extra.tests[0].ms>=ms&&extra.gpu===rate.measurements[0].gpu);
      summarize(extra,kind,file);
    }
    assert.equal(new Set(rate.measurements.map(r=>r.round)).size,rate.runs);
    assert.equal(rate.fps,Math.min(...rate.measurements.map(r=>r.fps)));
    assert.equal(rate.p95,Math.max(...rate.measurements.map(r=>r.p95)));
    assert.equal(rate.pass,rate.runs>=2&&rate.measurements.every(r=>r.privateCar&&r.pass&&r.fps>=45&&r.p95<=33.3));
  }
  const first=id==='g109'?152958641:Object.keys(landmarkPose[id]??{})[0];
  const stops=stations[id].map(([meters,name],i)=>{
    const index=meters/25,j=Math.floor(index),t=index-j;
    const lerp=(list,m)=>list[j][m]*(1-t)+list[j+1][m]*t;
    const [w,s,e,n]=sheet.bounds;
    return {name,meters,n:-1-i,drive:lerp(sheet.samples,4),
      lon:w+lerp(sheet.trace,0)*(e-w)/1800,lat:n-lerp(sheet.trace,1)*(n-s)/1440};
  });
  data.push({id,name:names[id],code:code(id),subtitle:subtitles[id],meters:sheet.length,rate,
    stops,audit,fits,timings,photos:refs,first:first?Number(first):null,frames,profiles,meta});
}
const batches=new Set(data.filter(r=>r.rate).map(r=>r.rate.batch));
assert(batches.size<=1,'Measurements cannot be mixed across batches');
const features=data.flatMap(r=>r.audit.points.map(p=>({
  type:'Feature',geometry:{type:'Point',coordinates:[p.lon,p.lat]},
  properties:{route:r.id,routeName:r.name,station:p.index,meters:p.m,name:p.name,
    status:p.id?'candidate':'missing',distance:p.distance??null,photo:p.id??null,
    source:r.photos.find(v=>v.id===p.id)?.source??null}
})));
assert.equal(features.length,120);
await writeFile(join(dir,'实拍核验点.geojson'),JSON.stringify({type:'FeatureCollection',features},null,2));
const list=features.map(f=>{
  const p=f.properties;
  return [p.routeName,p.station,p.meters,p.name,...f.geometry.coordinates.map(x=>x.toFixed(6)),
    p.photo?'候选待核':'缺实拍',p.distance,p.photo,p.source];
});
list.unshift(['路线','编号','参考里程m','核验点','经度','纬度','状态','距点m','原片编号','来源']);
const csv=list.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');
await writeFile(join(dir,'实拍核验点.csv'),'\ufeff'+csv+'\r\n');
const status=data.map(r=>({
  route:r.id,scenes:r.audit.eligible,details:r.audit.details,regional:r.audit.regional,
  candidates:r.audit.covered,missing:r.audit.points.filter(p=>!p.id).map(p=>p.index),
  landmarkFrames:r.fits,desktop:r.rate,
  extra:r.timings.slice(r.rate?.runs??0).map(({times,...measures})=>measures),
  desktopPass:!!r.rate?.pass&&r.timings.every(t=>t.pass),hasEnoughCandidates:r.audit.covered===20
}));
await writeFile(join(dir,'route-audit.json'),JSON.stringify(status,null,2));
const page=(await readFile(new URL('./range-report.html',import.meta.url),'utf8')).replace('/*CATALOG*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
await writeFile(join(dir,'高原实景验收.html'),page);
console.log('Verified and exported',data.length,'routes',data.reduce((a,r)=>a+Object.keys(r.frames).length,0),'renders');

// Automated blockers only. Field review and physical phone measurements
// are separate from a reproducible desktop run.
if(process.argv.includes('--strict')){
  for(const r of status){
    if(!r.hasEnoughCandidates){process.exitCode=1;console.error(r.route,'missing ground references',r.missing.length)}
    if(!r.desktopPass){process.exitCode=1;console.error(r.route,'desktop samples missing or over budget')}
  }
  console.log('Independent landmark review and device measurements are separate checks.');
}
