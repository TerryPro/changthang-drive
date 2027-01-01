import * as T from 'three';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { climate } from '../experience.js';

if (process.argv[2]==='--highlights')process.env.HIGHLIGHTS='1';
if (process.argv[2]==='--geo')process.env.GEO='1';
if (!process.argv[2] || process.argv[2]==='--geo'||process.argv[2]==='--highlights') {
  for (const id of process.env.HIGHLIGHTS?(await import('../highlights.js')).featureNames:['lake','tanggula','glacier']) {
    const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),id],{stdio:'inherit'});
    if (result.status!==0) process.exit(1);
  }
} else {
  // Import after setting the route, just like loading a different game URL.
  globalThis.location={search:'?test&route='+process.argv[2]+(process.env.HIGHLIGHTS?'&alignment=highlights':process.env.GEO?'&alignment=geo':'')};
  const {createDrive}=await import('../drive.js');
  const {createAutopilot}=await import('../autopilot.js');
  const {route,LENGTH,roadX,spurs,spurOffset,isPass}=await import('../route.js');
  assert(Math.abs(route.distanceAt(LENGTH)-20000)<.01);
  assert.equal(route.id,process.argv[2]);
  const car=new T.Group(), forward=new T.Vector3();
  const drive=createDrive(new T.Scene(),car);
  const pilot=createAutopilot();
  const heading=()=>{
    forward.set(0,0,-1).applyQuaternion(car.quaternion);
    return Math.atan2(forward.x,-forward.z);
  };
  function run(start,end,branch,weather,time,limit,axle,mode) {
    car.userData.wheelbase=axle;
    drive.reset(start,branch);
    assert(!pilot.begin(drive,heading()));
    let maxError=0, peak=0, slowest=Infinity, stops=0, still=0;
    const dt=1/60;
    for (let i=0; i<180000 && drive.s<end; i++){
      if(i%10===0) {
        drive.sky=climate(i*dt,weather,time,0);
        drive.grip=1-0.16*drive.sky.rain-0.27*drive.sky.snow;
      }
      const parked=pilot.dwell>0;
      const command=pilot.controls(dt,drive,car.position.x,heading(),axle,limit,mode);
      if(!parked && pilot.dwell>0)stops++;
      if(parked && Math.abs(drive.speed)<.01)still+=dt;
      drive.step(dt,command);
      const s=drive.s;
      const offset=branch?spurOffset(s):0;
      const right=isPass?1.74*Math.max(0,1-Math.abs(offset)/4):0;
      const lateral=(car.position.x-roadX(s))/Math.hypot(1,(roadX(s+1)-roadX(s-1))/2);
      assert(!drive.offroad && Number.isFinite(drive.speed),'lost road at '+s);
      maxError=Math.max(maxError,Math.abs(lateral-offset-right));
      peak=Math.max(peak,drive.speed*3.6);
      if(s>start+250 && s<end-250)slowest=Math.min(slowest,drive.speed*3.6);
    }
    console.log(route.id,start,weather,'lateral error',maxError.toFixed(2),'m, speed range',slowest.toFixed(1),peak.toFixed(1),'end',(drive.speed*3.6).toFixed(1));
    assert(drive.s>=end);
    if(mode==='park'){
      assert.equal(stops,8);
      assert(still>8*11 && still<8*12.1);
    }
    assert(maxError<1.1);
    assert(peak<=limit+3);
    if(end===LENGTH-2)assert(drive.speed<3);
  }
  run(0,LENGTH-2,false,'clear','day',100,2.752);
  run(0,LENGTH-2,false,'dynamic','cycle',60,2.78,'slow');
  run(0,LENGTH-2,false,'clear','day',65,2.752,'park');
  for (const b of spurs)run(b.start+240,b.end+200,true,'rain','night',60,2.752);
}
