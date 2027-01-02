// Run the existing six-route verifier first. Its non-zero status must
// propagate even if the additional checks below are green.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {studies} from '../photo-notes.js';
import {sections} from '../field-profile.js';
import './check-photo-calibration.mjs';

const dir=process.env.CHANGTHANG_QA||'.tools/v71';
const cameraDir=process.env.CORRIDOR_OUT||'.tools/corridor';
const namcoDir=process.env.NAMCO_QA||'.tools/v7';
const json=async(...p)=>JSON.parse(await readFile(join(...p),'utf8'));
const run=spawnSync(process.execPath,[fileURLToPath(new URL('./export-ranges.mjs',import.meta.url)),'--strict'],{stdio:'inherit'});
if(run.error)throw run.error;
if(run.status!==0)process.exitCode=1;
const routes=await json(dir,'route-audit.json');
assert(routes.length===6);
for(const id of ['g318','g219']){
  const trip=routes.find(t=>t.route===id).extra.find(t=>t.file==='long/'+id+'.json');
  assert(trip?.ms>=60000&&trip.windows.length>=6,id+' continuous drive missing');
}
const seven=Object.keys(sections);
const batches=new Set();
const stats=[];
for(const id of seven){
  const rate=await json(dir,'rates',id+'-rate.json');
  assert.equal(rate.id,id);
  assert(!rate.pending&&rate.rounds>=2&&rate.rounds===rate.runs&&rate.runs===rate.measurements.length);
  batches.add(rate.batch);
  let pass=true;
  for(const [index,m] of rate.measurements.entries()){
    const name=id+'-'+(index+1)+'.json';
    assert.equal(m.file,rate.batch+'/'+name);
    const raw=await json(dir,'rates',m.file);
    const t=raw.tests[0],sorted=[...t.times].sort((a,b)=>a-b);
    const fps=1000*sorted.length/t.times.reduce((a,b)=>a+b,0);
    const p95=sorted[Math.ceil(sorted.length*.95)-1];
    const params=new URLSearchParams(raw.url);
    for(const [key,value] of Object.entries({route:id,alignment:'scenic',car:'tank300',quality:'high',resolution:'fixed',optics:'film',time:'day',weather:'clear'}))
      assert.equal(params.get(key),value);
    assert(t.mode==='cabin'&&+t.from>=42&&t.buffer.join('x')==='1280x720'&&raw.film&&m.privateCar&&t.gl===0&&t.ms>=10000);
    assert.equal(t.frames,sorted.length);
    assert.equal(m.pass,fps>=45&&p95<=33.3+1e-6);
    pass&&=m.pass;
  }
  assert.equal(rate.pass,pass);
  const previous=routes.find(r=>r.route===id);
  stats.push({route:id,shortPass:pass,desktopPass:pass&&(!previous||previous.desktopPass)});
  if(!pass)process.exitCode=1;
}
assert.equal(batches.size,1,'mixed benchmark batches');
async function screenshot(folder,name){
  const bytes=await readFile(join(folder,name));
  assert(bytes[0]===255&&bytes[1]===216&&bytes.length>2250,'invalid image '+name);
  return createHash('sha256').update(bytes).digest('hex');
}
let views=0,locations=0;
for(const mode of ['scenic','original']){
  const record=await json(namcoDir,mode+'.json'),seen=new Set();
  for(const [weather,time] of [['clear','day'],['cloud','day'],['clear','dusk'],['clear','night']]){
    const selected=record.filter(q=>q.weather===weather&&q.time===time);
    assert(new Set(selected.map(q=>q.id)).size>=33);
    for(const shot of selected){
      assert.equal(shot.error,0);assert.equal(shot.sky,weather);
      const file=[mode,weather,time,shot.id].join('-')+'.jpg';assert.equal(shot.name,file);
      const sha=await screenshot(namcoDir,file);
      assert(!seen.has(sha),'duplicate '+file);seen.add(sha);views++;
    }
  }
  for(const [id,sites] of Object.entries(studies))for(const site of Object.values(sites)){
    await screenshot(cameraDir,mode+'_'+id+'_site_'+site+'.jpg');locations++;
  }
}
const missing=routes.reduce((sum,v)=>sum+v.missing.length,0);
const summary={missing,stats,views,locations,batch:[...batches][0],automatedPass:process.exitCode!==1};
console.log(JSON.stringify(summary));
await writeFile(join(dir,'calibration-audit.json'),JSON.stringify(summary,null,2)+'\n');
