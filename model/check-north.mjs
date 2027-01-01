import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {featureNames} from '../highlights.js';
import data from '../data/atlas.json' with {type:'json'};
const key=process.argv[2];
if(!key){
  assert.equal(Object.keys(data).length,13);
  for(const id of Object.keys(data)){
    const run=spawnSync(process.execPath,[fileURLToPath(import.meta.url),id],{stdio:'inherit'});
    assert.equal(run.status,0,id);
  }
}else{
  const alignment=key.endsWith('-geo')?'geo':featureNames.includes(key)?'highlights':'classic';
  globalThis.location={search:'?test&alignment='+alignment+'&route='+key.replace('-geo','')};
  const {coordinates,referencePoint,nearest,imageName}=await import('../panorama.js');
  const {route,LENGTH}=await import('../route.js');
  const [w,s,e,n]=data[key].bounds;
  assert(w<e&&s<n&&imageName==='north-'+key+'.webp');
  assert.equal(coordinates([0,0]),n.toFixed(4)+'°N　'+w.toFixed(4)+'°E');
  assert.equal(coordinates([1800,1440]),s.toFixed(4)+'°N　'+e.toFixed(4)+'°E');
  const source=data[key].trace;
  assert.equal(source[0][2],0);assert.equal(source.at(-1)[2],20000);
  for(const [i,[x,y,m]] of source.entries()){
    assert(x>=0&&x<=1800&&y>=0&&y<=1440);
    if(i)assert(m>source[i-1][2],key+' trace order');
  }
  for(let m=0;m<=20000;m+=250){
    const [x,y]=referencePoint(m);
    const chosen=nearest(x,y);
    assert(chosen.error<.1&&Math.abs(route.distanceAt(chosen.s)-m)<1,key+' click '+m);
  }
  if(route.track){
    for(const [m,[lng,lat]] of route.track.entries()){
      const [x,y]=referencePoint(m*100);
      const error=Math.hypot((w+x/1800*(e-w)-lng)*95000,(n-y/1440*(n-s)-lat)*111000);
      assert(error<85,key+' source deviation '+error);
    }
  }
  console.log(key,source.length,'OSM points, north-up and click mapping OK',route.distanceAt(LENGTH));
}
