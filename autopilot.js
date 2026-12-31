import { LENGTH, isPass, roadX, spurAt, spurOffset } from './route.js';
import { crossings } from './experience.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const grade = s => (roadX(s + 1) - roadX(s - 1)) / 2;

// The dirt track uses its centre. The two paved routes use the right lane.
// If engaged on a spur, follow it to the merge without entering later spurs.
function lane(s, branch) {
  const offset = branch && s <= branch.end ? spurOffset(s) : 0;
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
    const bend=Math.abs(grade(s+4)-grade(s-4))/(8*Math.pow(1+slope*slope,1.5));
    let cap = 100/3.6;
    if (branch && s>=branch.start && s<=branch.end) cap=9;
    if (!isPass) {
      if (s>=11800 && s<14000) cap=13;
      if (s>=16500) cap=16;
      if (crossings.some(([center,width])=>Math.abs(s-center)<width+4)) cap=7;
    }
    limits[i]=Math.min(cap*cap, 1.95/Math.max(0.0001,bend),
      i===count-1 ? Infinity : limits[i+1]+2*1.75*step);
  }
  return limits;
}

export function createAutopilot() {
  let branch, limits, mainLimits;
  let trim=0.1;
  function begin(drive, heading) {
    const {s,speed,offroad}=drive;
    if (drive.engine.phase==='off') return '按 X 重新启动';
    if (offroad || speed < -0.05 || Math.abs(heading-Math.atan(grade(s)))>0.65)
      return '请先回到路面并朝向终点 · 按 R 回正';
    branch=drive.branch ? spurAt(s) : null;
    limits=branch ? plan(branch) : (mainLimits ??= plan(null));
    trim=0.1;
  }

  function controls(dt, drive, x, heading, axle, target) {
    const {s,sky,speed}=drive;
    const v=Math.max(0,speed);
    // Pure pursuit on the lane ahead. Use the vehicle's actual steering
    // range, including speed-dependent grip and the current road surface.
    const ahead=(5.5+v*0.65)/Math.hypot(1,grade(s));
    const dx=lane(s+ahead,branch)-x;
    const angle=Math.atan2(dx,ahead)-heading;
    const curvature=2*Math.sin(angle)/Math.hypot(dx,ahead);
    const steer=clamp(Math.atan(curvature*axle)/drive.steerLimit,-1,1);
    const t=Math.max(0,s/step), i=Math.floor(t);
    const ceiling=Math.sqrt(limits[i]+(limits[i+1]-limits[i])*(t-i));
    const visibility=Math.min(100-42*sky.rain,100-54*sky.snow,100-70*sky.fog,100-44*sky.night);
    // Cross the finish trigger at walking pace, then let the game's parking
    // brake stop the car. Avoid stopping short of the timing line.
    const finish=Math.sqrt(2.25+3.4*Math.max(0,LENGTH-4-s));
    const goal=Math.min(target/3.6,visibility/3.6,ceiling,finish);
    const error=goal-v;
    if(Math.abs(error)<1.5) trim=clamp(trim+error*dt*0.39,0,0.75);
    const demand=trim+error*0.48;
    return {steer, throttle:clamp(demand,0,0.75), brake:clamp(-demand*0.75,0,0.7)};
  }
  return {begin,controls};
}
