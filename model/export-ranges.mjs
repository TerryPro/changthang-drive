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
const dir=process.env.CHANGTHANG_QA||'.tools/v71';
const catalog=await namcoPack(process.env.CHANGTHANG_PHOTOS);
const data=[];
const names={wild:'羌塘荒原',g109:'青藏公路',g318:'川藏公路',g219:'新藏公路',everest:'珠峰公路',kailash:'神山圣湖'};
const subtitles={wild:'双湖以北 · 长红山方向',g109:'清水河 · 五道梁',g318:'色季拉 · 鲁朗河谷',g219:'日土 · 班公错东湾',everest:'切村 · 加吾拉山口',kailash:'塔钦 · 巴嘎 · 霍尔'};
await mkdir(join(dir,'photos'),{recursive:true});
for(const id of Object.keys(names)){
  const sheet=sheets[id],meta=sheet.ranges,near=photos[id].filter(p=>!p.area);
  const frames={},profiles={};
  const code=key=>['g318','g109','g219'].includes(key)?key.toUpperCase():key==='everest'?'S515':key==='kailash'?'G219':'双湖';
  for(const mode of ['scenic','original']){
    const report=JSON.parse(await readFile(join(dir,mode+'_'+id+'.json'),'utf8'));
    assert(!report.quick&&report.id===id&&report.mode===mode);
    profiles[mode]=report.profile;
    assert.equal(report.profile.hazards.length,0);
    const count=q=>report.shots.filter(s=>s.kind===q).length;
    assert.equal(count('road'),80);assert.equal(count('north'),20);
    assert.equal(count('ground'),near.length);
    for(const s of report.shots){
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
    refs.push(info);
  }
  const rates=[];
  for(const prefix of ['final1-','prior-','']){
    const run=await readFile(join(dir,'rates',prefix+id+'-rate.json'),'utf8').then(JSON.parse).catch(()=>null);
    if(run)rates.push(run);
  }
  const rate=rates.length?{...rates.at(-1),fps:Math.min(...rates.map(x=>x.fps)),
    p95:Math.max(...rates.map(x=>x.p95)),pass:rates.every(x=>x.pass),runs:rates.length}:null;
  const first=id==='g109'?152958641:Object.keys(landmarkPose[id]??{})[0];
  const stops=stations[id].map(([meters,name],i)=>{
    const index=meters/25,j=Math.floor(index),t=index-j;
    const lerp=(list,m)=>list[j][m]*(1-t)+list[j+1][m]*t;
    const [w,s,e,n]=sheet.bounds;
    return {name,meters,n:-1-i,drive:lerp(sheet.samples,4),
      lon:w+lerp(sheet.trace,0)*(e-w)/1800,lat:n-lerp(sheet.trace,1)*(n-s)/1440};
  });
  data.push({id,name:names[id],code:code(id),subtitle:subtitles[id],meters:sheet.length,rate,
    stops,photos:refs,first:first?Number(first):null,frames,profiles,meta});
}
const page=(await readFile(new URL('./range-report.html',import.meta.url),'utf8')).replace('/*CATALOG*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
await writeFile(join(dir,'高原实景验收.html'),page);
console.log('Verified and exported',data.length,'routes',data.reduce((a,r)=>a+Object.keys(r.frames).length,0),'renders');
