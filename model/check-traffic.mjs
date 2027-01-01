import {Group,Scene,Vector3} from 'three';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {featureNames} from '../highlights.js';
import {climate} from '../experience.js';
const id=process.argv[2];
if(!id){
  for(const name of featureNames){
    const r=spawnSync(process.execPath,[process.argv[1],name],{stdio:'inherit'});
    assert.equal(r.status,0,name);
  }
}else{
  globalThis.location={search:'?test&route='+id+'&alignment='+(process.env.ALIGNMENT||'highlights')};
  const {LENGTH,route}=await import('../route.js');
  const {createJourney}=await import('../journey.js');
  const {createRoadLife}=await import('../roadlife.js');
  const {createDrive}=await import('../drive.js');
  const {createAutopilot}=await import('../autopilot.js');
  const scene=new Scene(),car=new Group(),axis=new Vector3();
  car.userData.wheelbase=2.752;
  const life=createRoadLife(scene),journey=createJourney(scene),pilot=createAutopilot();
  const drive=createDrive(scene,car,[...life.obstacles,...journey.obstacles]),dt=1/60;
  const heading=()=>{axis.set(0,0,-1).applyQuaternion(car.quaternion);return Math.atan2(axis.x,-axis.z)};
  assert(!pilot.begin(drive,heading()));
  const notices=new Set();
  for(let i=0;i<60*(LENGTH/7+450)&&drive.s<LENGTH-2;i++){
    if(i%10===0){
      drive.sky=climate(drive.elapsed,'regional','cycle',0,drive.s/LENGTH);
      drive.grip=1-.27*drive.sky.snow-.16*drive.sky.rain;
    }
    journey.advance(dt,drive,true);life.step(dt,drive,car,{life:'active'},true);
    notices.add(drive.traffic.notice);
    const controls=pilot.controls(dt,drive,car.position.x,heading(),2.752,65,'slow');
    drive.step(dt,controls);
    assert(!drive.offroad && Number.isFinite(drive.s),id+' off road at '+drive.s);
  }
  console.log(id,route.distanceAt(LENGTH),Math.round(drive.s),[...notices].join(' / '));
  assert(drive.s>=LENGTH-2);assert(notices.has('动物横穿 · 减速让行'));assert(notices.has('养护路段 · 靠左缓行'));
}
