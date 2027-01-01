import * as T from 'three';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {featureNames} from '../highlights.js';
const [id,mode='scenic']=process.argv.slice(2);
if(!id){
  let bad=0;
  for(const alignment of ['scenic','original'])for(const name of featureNames){
    const r=spawnSync(process.execPath,[process.argv[1],name,alignment],{stdio:'inherit'});
    if(r.status!==0)bad++;
  }
  assert.equal(bad,0);
}else{
  globalThis.location={search:'?test&alignment='+mode+'&route='+id};
  const {route,path,LENGTH,isPass,spurs,spurOffset}=await import('../route.js');
  const {createDrive}=await import('../drive.js');
  const {createAutopilot}=await import('../autopilot.js');
  const {nearest,referencePoint}=await import('../panorama.js');
  assert.equal(route.id,id);
  assert.equal(LENGTH,mode==='original'?route.total:20000);
  assert.equal(route.distanceAt(LENGTH),route.total);
  let length=0,previous=path.point(0);
  for(let s=0;s<=LENGTH;s+=2){
    const point=path.point(s),m=route.distanceAt(s);
    length+=Math.hypot(point.x-previous.x,point.z-previous.z);previous=point;
    assert(Math.abs(route.station(m)-s)<.001);
    if(s%100===0){
      const result=nearest(...referencePoint(m));
      assert(Math.abs(result.s-s)<1,'map '+s+' '+result.s);
      assert(Math.abs(path.nearest(point.x,point.z).s-s)<1,'projection '+s);
    }
  }
  assert(Math.abs(length-LENGTH)<2);
  const car=new T.Group(),drive=createDrive(new T.Scene(),car),pilot=createAutopilot();
  function run(start,end,speed,branch=false){
    drive.reset(start,branch);drive.sky={rain:0,snow:0,night:0,fog:0};
    assert.equal(pilot.begin(drive,drive.heading),undefined);
    let max=0,at=0,stuck=0;
    for(let i=0;i<60*LENGTH/3&&drive.s<end;i++){
      const s=drive.s;
      drive.step(1/60,pilot.controls(1/60,drive,drive.lateral,drive.heading,2.752,speed,'off'));
      const off=branch?spurOffset(drive.s):0;
      const error=Math.abs(drive.lateral-off-(isPass?1.74*Math.max(0,1-Math.abs(off)/4):0));
      if(error>max){max=error;at=s;}
      if(Math.abs(s-drive.s)<.0001)stuck++;else stuck=0;
      if(stuck>300||drive.offroad||!Number.isFinite(drive.s))break;
    }
    console.log(id,mode,'station',drive.s.toFixed(1),'of',end,'peak',max.toFixed(2),'at',Math.round(at),'speed',drive.speed.toFixed(2));
    assert(drive.s>=end&&!drive.offroad);
    assert(max<1.65);
  }
  run(0,LENGTH-2,75);
  for(const spur of spurs)run(spur.start+245,spur.end+80,45,true);
}
