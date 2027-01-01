import {heightAt} from './terrain.js';
import {waterLevel} from './route.js';

// Short walks around the parked vehicle. Keep the road streaming window,
// vehicle position, route timer and accumulated mileage independent of the eye.
export function createWalk(car,obstacles,returnToCar){
  const panel=document.querySelector('#walk');
  const meter=panel.querySelector('output');
  const touches=new Map();
  const nearby=[];
  let x,z,h,yaw,pitch,phase;
  const reset=()=>touches.clear();
  for(const button of panel.querySelectorAll('[data-walk]')){
    button.onpointerdown=e=>{
      button.setPointerCapture(e.pointerId);touches.set(e.pointerId,button.dataset.walk);
    };
    button.onlostpointercapture=e=>touches.delete(e.pointerId);
  }
  window.addEventListener('blur',reset);
  panel.querySelector('button').onclick=returnToCar;
  function free(u,v){
    const dx=u-car.position.x,dz=v-car.position.z;
    if(Math.hypot(dx,dz)>85 || heightAt(u,v)<waterLevel-.1)return false;
    if(Math.abs(dx*Math.cos(h)+dz*Math.sin(h))<1.25 &&
       Math.abs(dx*Math.sin(h)-dz*Math.cos(h))<2.72)return false;
    return !nearby.some(o=>(o.x-u)**2+(o.z-v)**2<(o.r+.22)**2);
  }
  function start(heading){
    h=heading;pitch=-.09;phase=0;nearby.length=0;
    for(const o of obstacles)if(Math.abs(o.z-car.position.z)<95+o.r)nearby.push(o);
    for(const [side,d] of [[-1.86,0],[1.86,0],[-2.5,-3],[2.5,-3],[0,-4],[0,4]]){
      x=car.position.x+Math.cos(h)*side+Math.sin(h)*d;
      z=car.position.z+Math.sin(h)*side-Math.cos(h)*d;
      if(!free(x,z)||Math.abs(heightAt(x,z)-car.position.y)>1.1)continue;
      yaw=h+(side<0?-.28:.28);panel.hidden=false;return true;
    }
    return false;
  }
  function step(dt,controls){
    const pressed=name=>Number(!!controls[name]||[...touches.values()].includes(name));
    const f=pressed('gas')-pressed('back')+(controls.throttle||0)-(controls.brake||0);
    const r=pressed('right')-pressed('left')+(controls.steer||0);
    const length=Math.hypot(f,r);
    if(length===0)return;
    const stride=dt*1.85/Math.max(1,length);
    const u=x+(Math.sin(yaw)*f+Math.cos(yaw)*r)*stride;
    const v=z+(-Math.cos(yaw)*f+Math.sin(yaw)*r)*stride;
    if(free(u,v)&&Math.abs(heightAt(u,v)-heightAt(x,z))<stride*.88){
      x=u;z=v;phase+=stride*length*5;
    }
  }
  return {start,step,position:()=>({x,z}),sight:(h,p)=>{yaw=h;pitch=p;},
    end(){panel.hidden=true;reset();},
    look(dx,dy){yaw-=dx;pitch=Math.min(1.35,Math.max(-1.35,pitch+dy));},
    camera(camera,motion){
      const d=Math.hypot(x-car.position.x,z-car.position.z);
      meter.textContent='距车辆 '+Math.round(d)+' / 85 m';
      camera.position.set(x,heightAt(x,z)+1.64+(motion==='normal'?.019*Math.sin(phase):0),z);
      camera.rotation.set(pitch,-yaw,0,'YXZ');
    }};
}
