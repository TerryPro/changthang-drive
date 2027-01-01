import assert from 'node:assert/strict';
import {Group,Scene} from 'three';
import {createPowertrain,modes} from '../powertrain.js';
import {calibrate,readWheel} from '../controls.js';
import {createDrive} from '../drive.js';
import {createAutopilot} from '../autopilot.js';
import {sites} from '../outposts.js';
import {climate} from '../experience.js';

const dt=1/60;
const power=createPowertrain();
const engine={phase:'running',gear:0,shift:0};
function resolve(speed,throttle,grade=0,altitude=4650,braking=false){
  power.resolve(dt,speed,throttle,braking,grade,altitude,engine,8.65,1,false);
  engine.shift=Math.max(0,engine.shift-dt);
  return power.transmitted;
}
assert(resolve(0,.6,0,0)>resolve(0,.6,0,4900));
const gears=new Set();
for(let i=0;i<1800;i++){resolve(Math.min(29,i/50),.17);gears.add(engine.gear+1);}
assert.equal(gears.size,8);
for(let i=0;i<100;i++)resolve(21,1,.09);
assert(engine.gear<7,'kickdown');
power.descent=true;resolve(6,0,-.12);assert(power.assisting);
resolve(7,.8,-.12);assert(!power.assisting);
power.wheels[0].water=1;resolve(8,0,0,4000,false);
assert(power.yaw<0 && power.wheels[0].drag>power.wheels[1].drag);
resolve(8,0,0,4000,true);assert(power.yaw>0,'braking force is stronger on dry side');
power.ax=-5;power.ay=4;resolve(10,0);
assert(power.wheels[1].load>power.wheels[2].load);
assert(Math.abs(power.wheels.reduce((n,w)=>n+w.load,0)-1)<1e-6);
console.log('PASS altitude, 8 gears, kickdown, HDC, split traction and load transfer');

const car=new Group();
car.userData.wheelbase=2.752;
const d=createDrive(new Scene(),car);
d.sky=climate(1,'clear','day',0);
function ticks(n,c){for(let i=0;i<n;i++)d.step(dt,c);}
ticks(100,{gas:true});
const speeds={};
for(const key of Object.keys(modes)){
  d.reset(1200);d.power.mode=key;
  ticks(120,{throttle:.6});speeds[key]=d.speed;
}
assert(speeds.sport>speeds.road&&speeds.road>speeds.snow);
assert(speeds.low<=9.2);
d.power.mode='road';
ticks(500,{pedalBrake:true,brake:1});
assert.equal(d.speed,0);
ticks(80,{back:true});assert(d.speed<0);
d.reset(1200);d.power.locked=true;ticks(90,{gas:true});
assert.equal(d.speed,0);
d.power.locked=false;
console.log('PASS driving modes, fuel interlock, pedal hold, keyboard reverse');
for(const site of sites){
  const pilot=createAutopilot();
  d.reset(site.spur.start-130);
  const heading=()=>-car.rotation.clone().reorder('YXZ').y;
  assert(!pilot.begin(d,heading(),site));
  for(let i=0;i<7200;i++){
    const c=pilot.controls(dt,d,car.position.x,heading(),2.752,65,'off','explore');
    d.step(dt,c);
    assert(!d.offroad,site.name+' left road at '+d.s);
    if(pilot.parked && d.speed===0)break;
  }
  assert(pilot.parked && Math.abs(d.s-site.s)<3 && d.speed===0,site.name);
}
console.log('PASS pull-in and parking at all three stops');
const profile=calibrate([[.1,1,-1],[-.8,1,-1],[1,1,-1],[.1,-1,-1],[.1,1,1]]);
const read=axes=>readWheel({axes,buttons:[]},profile,.05);
assert.deepEqual(read([.12,1,-1]),{steer:0,gas:0,brake:0});
assert.deepEqual(read([-.8,-1,-1]),{steer:-1,gas:1,brake:0});
assert.deepEqual(read([1,1,1]),{steer:1,gas:0,brake:1});
const combined=calibrate([[0,0],[-1,0],[1,0],[0,-1],[0,1]]);
assert.equal(readWheel({axes:[0,1],buttons:[]},combined,.03).brake,1);
assert.throws(()=>calibrate([[0],[0],[0],[0],[0]]));
console.log('PASS wheel calibration, dead zone, inverted and combined pedals');
