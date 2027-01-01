// Controlled manual inputs with the same vehicle integrator used by Chrome.
import assert from 'node:assert/strict';
import {Group,Scene} from 'three';
globalThis.location={search:'?test&route=namco&alignment=scenic'};
const {createDrive}=await import('../drive.js');
const {climate}=await import('../experience.js');
const {route,path}=await import('../route.js');
const car=new Group();
car.userData.wheelbase=2.752;
const d=createDrive(new Scene(),car),dt=1/60;
d.sky=climate(1,'clear','day',0);
function advance(n,input){
  for(let i=0;i<n;i++){
    d.step(dt,input);
    assert(Number.isFinite(d.speed+d.lateral+d.s+d.heading));
  }
}
advance(100,{gas:true});
function testTap(speed){
  d.reset(320);d.speed=speed;
  advance(5,{right:true});
  const turn=d.steer;advance(50,{});
  assert(turn>0&&Math.abs(d.steer)<.01);
  return turn;
}
const slow=testTap(2),fast=testTap(20);
assert(fast<slow*.65);
d.reset(320);d.speed=18;
advance(4,{left:true});advance(10,{right:true});assert(d.steer>.1);
d.reset(320);d.speed=18;
advance(2,{back:true});
const initial=18-d.speed;
advance(12,{back:true});
assert(initial>0&&initial<.29&&d.speed<17);
advance(180,{pedalBrake:true,brake:1});
assert.equal(d.speed,0);
advance(80,{back:true});assert(d.speed<0);
d.reset(route.station(21557));advance(1,{});
assert(Math.abs(route.distanceAt(d.s)-21557)<.5);
assert(Math.abs(path.nearest(car.position.x,car.position.z).s-d.s)<.4);
console.log('PASS gentle high-speed steering, countersteer, return, service brake, hold, reverse and reset',{slow,fast,initial});
