// This checks continuous road support, not the absolute accuracy of a DSM.
import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import * as T from 'three';
import sites from '../data/range-stations.json' with {type:'json'};

const [id,mode]=process.argv.slice(2);
if(!id){
  for(const key of Object.keys(sites))for(const m of ['scenic','original']){
    const r=spawnSync(process.execPath,[process.argv[1],key,m],{stdio:'inherit'});
    assert.equal(r.status,0,key+' '+m);
  }
}else{
  globalThis.location={search:'?test&route='+id+'&alignment='+mode};
  const {path,route}=await import('../route.js');
  const {loadSurvey,createSurveyWorld}=await import('../survey.js');
  const {noise}=await import('../terrain.js');
  const files={};
  for(const kind of ['survey','surface']){
    const name=kind+'-'+id+'.bin';
    files[name]=await readFile(new URL('../assets/'+name,import.meta.url));
  }
  globalThis.fetch=async name=>new Response(files[name]);
  const fields=await loadSurvey(Object.fromEntries(Object.keys(files).map(k=>[k,k])));
  createSurveyWorld(new T.Scene(),fields,{tRock:{value:{}}},new T.MeshBasicMaterial(),new T.MeshBasicMaterial(),noise);
  let worst=0,at=0,offset=0,samples=0;
  for(let s=0;s<=route.length;s+=2)for(const d of [-3.6,-1.74,0,1.74,3.6]){
    const p=path.point(s,d),cut=path.height(p.x,p.z,true),surface=path.surface(s,d);
    assert(Number.isFinite(cut+surface)&&cut<surface,'terrain through lane at '+s+' / '+d);
    if(path.shoreDistance)assert(path.shoreDistance(p.x,p.z)>0,'wet lane at '+s+' / '+d);
    samples++;
  }
  if(id==='everest'||id==='g318'){
    for(let m=0;m<=route.total;m+=25){
      const s=route.station(m);
      for(const side of [-1,1]){
        let previous;
        for(let i=6;i<=55;i++){
          const p=path.point(s,i*side),height=path.height(p.x,p.z);
          const rise=Math.abs(height-previous);
          if(rise>worst){worst=rise;at=m;offset=i*side}
          previous=height;
        }
      }
    }
  }
  console.log(id,mode,samples,'pavement checks, maximum metre step on sampled pass slopes',worst.toFixed(2),at,offset);
  // A discontinuity between neighbouring bends used to create a 37 m
  // vertical wall in the middle of an otherwise gradual cut.
  assert(worst<5,'abrupt bank outside the road at '+at+' / '+offset);
}