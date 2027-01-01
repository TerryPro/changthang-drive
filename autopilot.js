import { path, LENGTH, isPass, stages, roadX, spurAt, spurOffset } from './route.js';
import { crossings } from './experience.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const grade = s => (roadX(s + 1) - roadX(s - 1)) / 2;

// The dirt track uses its centre. The two paved routes use the right lane.
// If engaged on a spur, follow it to the merge without entering later spurs.
function lane(s, branch) {
  const offset = branch && s >= branch.start && s <= branch.end ? spurOffset(s) : 0;
  const right = isPass ? 1.74 * Math.max(0, 1 - Math.abs(offset)/4) : 0;
  return roadX(s) + (offset + right) * Math.hypot(1, grade(s));
}

const step = 3;
function plan(branch) {
  // Precompute a speed envelope in m²/s², working backwards from the finish.
  // A lateral acceleration budget limits cornering, a deceleration budget
  // brings the car down to that speed before the bend, not halfway around it.
  const count = Math.ceil(LENGTH/step) + 2;
  const limits = new Float32Array(count);
  for (let i=count-1; i>=0; --i) {
    const s=i*step;
    const slope=grade(s);
    const bend=path?Math.max(Math.abs(path.curvature(s,2)),Math.abs(path.curvature(s,6))):Math.abs(grade(s+4)-grade(s-4))/(8*Math.pow(1+slope*slope,1.5));
    let cap = 100/3.6;
    if (branch && s>=branch.start && s<=branch.end) cap=9;
    if (!isPass) {
      if (s>=11800 && s<14000) cap=13;
      if (s>=16500) cap=16;
      if (crossings.some(([center,width])=>Math.abs(s-center)<width+4)) cap=7;
    }
    limits[i]=Math.min(cap*cap, (path?1.75:1.95)/Math.max(0.0001,bend),
      i===count-1 ? Infinity : limits[i+1]+2*1.75*step);
  }
  return limits;
}

export function createAutopilot() {
  let branch, limits, mainLimits, destination=null, parked=false, lastThrottle=0;
  let trim=0.1, stopIndex=0, dwell=0;
  const stops=stages.map((stage,i)=>stage.s+(i===0?315:390));
  function begin(drive, heading, site=null) {
    const {s,speed,offroad}=drive;
    if (drive.engine.phase==='off') return '按 X 重新启动';
    if (offroad || speed < -0.05 || Math.cos(heading-(path?path.heading(s):Math.atan(grade(s))))<Math.cos(.65))
      return '请先回到路面并朝向终点 · 按 R 回正';
    if (site && !drive.branch && s>site.spur.start-12) return '已过入口，请选择下一站或从入口前出发';
    if (site && drive.branch && (site.spur!==spurAt(s)||s>site.s-18))return '请先驶回主路或手动停车';
    destination=site; parked=false; lastThrottle=0;
    branch=site?.spur ?? (drive.branch ? spurAt(s) : null);
    limits=branch ? plan(branch) : (mainLimits ??= plan(null));
    stopIndex=0; dwell=0;
    while(stops[stopIndex]<s+4)stopIndex++;
    trim=0.1;
  }

  function controls(dt, drive, x, heading, axle, target, mode='off', style='comfort') {
    const {s,sky,speed}=drive;
    if(parked)return {hand:true};
    if(style==='explore')target=Math.min(target,drive.branch?22:drive.surface.water>.05?16:drive.surface.rough>.19?28:46);
    if(style==='tour'){target=Math.min(target,48);if(mode==='off')mode='slow';}
    const v=Math.max(0,speed);
    // Pure pursuit on the lane ahead. Use the vehicle's actual steering
    // range, including speed-dependent grip and the current road surface.
    let curvature;
    if(path){
      const here=path.point(s,drive.lateral);
      const ahead=Math.min(16,3.6+v*.58);
      const angleNow=path.heading(s);
      // Aim ahead of the front axle and correct residual lane error early.
      const feed=path.curvature(s+1.3,3);
      const dest=path.point(s+ahead,lane(s+ahead,branch)+(drive.traffic?.offset??0));
      const dx=dest.x-here.x, dz=dest.z-here.z;
      curvature=2*(dx*Math.cos(heading)+dz*Math.sin(heading))/Math.max(1,dx*dx+dz*dz)
        +feed*.09-.035*Math.sin(heading-angleNow);
    }else{
      const ahead=(5.5+v*.65)/Math.hypot(1,grade(s));
      const dx=lane(s+ahead,branch)+(drive.traffic?.offset??0)*Math.hypot(1,grade(s+ahead))-x;
      curvature=2*Math.sin(Math.atan2(dx,ahead)-heading)/Math.hypot(dx,ahead);
    }
    const steer=clamp(Math.atan(curvature*axle)/drive.steerLimit,-1,1);
    const t=Math.max(0,s/step), i=Math.floor(t);
    const ceiling=Math.sqrt(limits[i]+(limits[i+1]-limits[i])*(t-i));
    const visibility=Math.min(100-42*sky.rain,100-54*sky.snow,100-70*sky.fog,100-44*sky.night);
    // Cross the finish trigger at walking pace, then let the game's parking
    // brake stop the car. Avoid stopping short of the timing line.
    const finish=Math.sqrt(2.25+3.4*Math.max(0,LENGTH-4-s));
    let scenic=Infinity;
    if(mode!=='park')dwell=0;
    if(dwell>0){
      dwell=Math.max(0,dwell-dt);
      return {hand:true,steer};
    }
    if(mode==='park' && stopIndex<stops.length){
      const distance=stops[stopIndex]-s;
      if(distance<1.5 && v<1.7){
        dwell=12; trim=.10; stopIndex++;
        return {hand:true,steer};
      }
      scenic=Math.sqrt(.49+2.75*Math.max(0,distance-1.5));
    }else if(mode==='slow'){
      const d=stops[stopIndex]-s;
      if(d< -58)stopIndex++;
      if(Number.isFinite(d))scenic=Math.sqrt(6.6**2+3.1*Math.max(0,d-25));
    }else{
      while(stops[stopIndex]<s)stopIndex++;
    }
    let arrival=Infinity;
    if(destination){
      const distance=destination.s-s;
      if(distance<1.45 && v<1.7){parked=true;return {hand:true};}
      arrival=Math.sqrt(.5+2.5*Math.max(0,distance-1.5));
    }
    if(drive.traffic?.stop)return {steer,hand:true};
    const goal=Math.min(drive.traffic?.cap??Infinity,target/3.6,visibility/3.6,ceiling,finish,scenic,arrival);
    const error=goal-v;
    if(Math.abs(error)<1.5) trim=clamp(trim+error*dt*0.39,0,0.75);
    const demand=Math.min(trim+error*.48,.09+error*.79);
    lastThrottle=clamp(demand,0,Math.min(.75,lastThrottle+dt*(style==='tour'?.65:1.45)));
    return {steer, automatic:true, throttle:lastThrottle, brake:clamp(-demand*.82,0,.7)};
  }
  return {begin,controls,get parked(){return parked;},get destination(){return destination;},get dwell(){ return dwell; }};
}
