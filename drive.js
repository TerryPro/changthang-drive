// Off-road vehicle dynamics, contact shadow, tyre dust, audio and collision debug.
//
// Single frame convention (everything below goes through basis()):
//   s = -z, +X is right. heading h = 0 looks down -Z; h > 0 is turned right.
//   forward = (sin h, 0, -cos h), right = (cos h, 0, sin h), Object3D yaw = -h.
//   steer > 0 turns right. Positive pitch = nose up, positive roll = right side up.
import { createPowertrain, modes } from './powertrain.js';
import { route, belowWater } from './route.js';
import {wetTrack} from './corridor-road.js';
import {tireProfile} from './road-contact.js';
import { createAmbience } from './ambience.js';
import { createEngine, waterAt } from './experience.js';
import * as THREE from 'three';
import { path, roadX, roadY, LENGTH, isPass, landscape, spurX, spurOffset, onSpur } from './route.js';
import { heightAt } from './terrain.js';

const ROAD_HALF = 3.8;
const TRACK = 1.65, WHEELBASE = 2.78;
const HALF_W = 1.0, HALF_L = 2.35;      // collision box
const BOUND_LAT = 11;
const S_MIN = -8, S_MAX = LENGTH + 6;
const V_MAX = 31.2;                     // ~110 km/h
const V_OFF = 12;                       // shoulder cruising limit
const V_REV = 8;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

function basis(h) {
  const sn = Math.sin(h), cs = Math.cos(h);
  return { fx: sn, fz: -cs, rx: cs, rz: sn };
}
const roadSlope = (s) => (roadX(s + 0.75) - roadX(s - 0.75)) / 1.5;      // dx/ds
const roadHeading = (s) => Math.atan(roadSlope(s));                      // forward ∝ (dx/ds, -1)
const ground = (x, z) => {
  const y = path ? (path.driveSurface??path.surface)(-z,x) : heightAt(x, z);
  return Number.isFinite(y) ? y : roadY(-z);
};

export function createDrive(scene, car, obstacles = [], motorSample=null) {
  let x = 0, z = 0, h = 0;
  let keyLock=0,keyBrake=0,direction=0;
  let vLat = 0, yawRate = 0, throttle = 0, time = 0;
  let freeTime = 0, offAmt = 0, impact = 0, wasHit = false;
  const spring = { heave: 0, heaveV: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0 };

  // 顺序与模型的 FL、FR、RL、RR 一致。每个弹簧只响应本轮接地点。
  const corners = Array.from({ length: 4 }, () => ({ y: 0, velocity: 0, ground: 0 }));
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const contact = new THREE.Vector3();

  const dust = createDust(scene);
  const shadow = createContactShadow(scene);
  const audio = createAudio(motorSample);
  const engine = createEngine();
  const power=createPowertrain();
  const motion = {surge:0, sway:0, bounce:0};
  const surface = {water:0, mud:0, gravel:0, snow:0, rough:0, label:''};
  const water = new Float32Array(4);
  function sampleWheels(s,b,mud,snow,loose) {
    const {wheelbase=WHEELBASE,track=TRACK,frontAxle=-wheelbase/2}=car.userData;
    const rain=drive.sky?.rain ?? 0;
    let total=0,jolt=0,repair=0;
    for(let i=0;i<4;i++){
      const f=i<2 ? -frontAxle : -frontAxle-wheelbase, r=(i%2?1:-1)*track/2;
      const at=s-b.fz*f-b.rz*r;
      const lat=(x+b.fx*f+b.rx*r-roadX(at))/Math.hypot(1,roadSlope(at));
      const w=power.wheels[i];
      const d=Math.min(Math.abs(lat),Math.abs(lat-spurOffset(at)));
      const shoulder=smooth(3.15,4.15,d);
      w.water=water[i]=path&&route.id==='wild'?wetTrack(at,lat,drive.dampness??rain):waterAt(at,lat,rain,isPass);
      w.snow=Math.max(snow,drive.sky?.snow??0,drive.snowpack??0);
      w.mud=Math.max(mud*(1-w.water),shoulder*rain*.65);
      w.gravel=Math.max(shoulder,Math.abs(lat)>4?.65:isPass?0:.24+.65*loose)*(1-w.mud)*(1-w.snow);
      tireProfile(at,lat,w,isPass);
      jolt=Math.max(jolt,w.impact);repair+=w.repair;
      total+=water[i];
    }
    surface.jolt=Math.max(jolt,(surface.jolt||0)*.85);
    surface.patch=repair*.25;
    return total/4;
  }
  let debugGroup = null, debugCar = null, debugOn = false;

  // ---------- obstacle buckets (static data) ----------
  const CELL = 8;
  let buckets = new Map(), indexed = -1, maxR = 0;
  function indexObstacles() {
    buckets = new Map();
    maxR = 0;
    for (const o of obstacles) {
      if (!o || !Number.isFinite(o.x + o.z + o.r)) continue;
      const k = Math.floor(o.z / CELL);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(o);
      maxR = Math.max(maxR, o.r);
    }
    indexed = obstacles.length;
  }

  function collide() {
    if (indexed !== obstacles.length) indexObstacles();
    const reach = HALF_L + HALF_W + maxR;
    for (let iter = 0; iter < 4; iter++) {
      let touched = false;
      const k0 = Math.floor((z - reach) / CELL), k1 = Math.floor((z + reach) / CELL);
      for (let k = k0; k <= k1; k++) {
        const list = buckets.get(k);
        if (!list) continue;
        for (const o of list) {
          const b = basis(h);
          const dx = o.x - x, dz = o.z - z;
          const lr = dx * b.rx + dz * b.rz;          // obstacle in car frame
          const lf = dx * b.fx + dz * b.fz;
          const cr = clamp(lr, -HALF_W, HALF_W), cf = clamp(lf, -HALF_L, HALF_L);
          let nr = lr - cr, nf = lf - cf;            // car -> obstacle
          const d = Math.hypot(nr, nf);
          let pen;
          if (d > 1e-6) {
            if (d >= o.r) continue;
            pen = o.r - d; nr /= d; nf /= d;
          } else {                                   // centre inside the box
            const pr = HALF_W - Math.abs(lr), pf = HALF_L - Math.abs(lf);
            if (pr < pf) { nr = Math.sign(lr) || 1; nf = 0; pen = pr + o.r; }
            else { nf = Math.sign(lf) || 1; nr = 0; pen = pf + o.r; }
          }
          touched = true;
          const nx = b.rx * nr + b.fx * nf, nz = b.rz * nr + b.fz * nf;
          x -= nx * (pen + 0.002);
          z -= nz * (pen + 0.002);
          const into = removeVelocity(nx, nz, 0.18);
          if (into > 1) {
            impact = Math.max(impact, clamp(into / 14, 0, 1));
            // glance off: corner hits nudge the nose away from the obstacle
            yawRate += clamp(-nr * Math.sign(cf) * into * 0.07, -0.8, 0.8);
            drive.speed *= 1 - clamp(into * 0.008, 0, 0.2);
          }
        }
      }
      if (!touched) break;
    }
  }

  // Cancel velocity along outward world normal (nx,nz). Returns the closing speed.
  function removeVelocity(nx, nz, bounce) {
    const b = basis(h);
    let vx = b.fx * drive.speed + b.rx * vLat;
    let vz = b.fz * drive.speed + b.rz * vLat;
    const into = vx * nx + vz * nz;
    if (into <= 0) return 0;
    const k = into * (1 + (into > 2 ? bounce : 0));
    vx -= nx * k; vz -= nz * k;
    drive.speed = vx * b.fx + vz * b.fz;
    vLat = vx * b.rx + vz * b.rz;
    return into;
  }

  function bounds(dt) {
    const s = -z;
    if (s < S_MIN) { z = -S_MIN; removeVelocity(0, 1, 0); }
    else if (s > S_MAX) { z = -S_MAX; removeVelocity(0, -1, 0); }
    const center = roadX(-z), off = x - center;
    const fork = spurOffset(-z) ? spurX(-z)-center : 0;
    const bound = (drive.explore ? (path?Math.min(80,.55/Math.max(.001,Math.abs(path.curvature(-z)))):92) : BOUND_LAT) + (off*fork>0 ? Math.abs(fork) : 0);
    if (Math.abs(off) > bound) {
      const side = Math.sign(off), m = roadSlope(-z), len = Math.hypot(1, m);
      x = center + side * bound;
      // outward normal of the boundary curve x = roadX(-z) ± 11
      removeVelocity(side / len, side * m / len, 0);
      // soft guard: ease the nose back toward the road direction
      const err = wrap(roadHeading(-z) - h);
      if (!drive.explore && err * side < 0 && Math.abs(err) < 1.8) h += clamp(err, -dt, dt) * 0.9;
    }
  }

  // ---------- simulation ----------
  function physics(dt, input) {
    // gas/back/left/right 是键盘与触屏的开关量；手柄另给模拟量 throttle、brake (0..1) 和 steer (-1..1)。
    const gas = input.gas ? 1 : clamp(input.throttle || 0, 0, 1);
    const back = input.back ? 1 : clamp(input.brake || 0, 0, 1);
    const hand = !!input.hand;
    const digital=Number(!!input.right)-Number(!!input.left);
    let want=clamp(digital+(input.steer||0),-1,1);
    let v = drive.speed;
    // Short taps should trim a line at speed. Sustained input and counter-
    // steering still reach full lock. Preserve the calibrated wheel response.
    if(path && !input.automatic && !hand){
      const highway=smooth(5,22,Math.abs(v));
      if(digital){
        if(direction!==digital)keyLock=drive.steer*digital<-.1?.65:.12;
        keyLock=Math.min(1,keyLock+dt*(5.2-3.35*highway));
        want*=lerp(1,keyLock,highway);
      }else{
        keyLock=0;
        if(!input.pedalBrake)want*=1-.32*highway*(1-want*want);
      }
      direction=digital;
    }else direction=keyLock=0;

    // steering: quick turn-in, quicker self-centre and counter-steer
    const easing = want === 0 || (want * drive.steer > 0 && Math.abs(want) < Math.abs(drive.steer));
    const rate = easing ? 8 : power.tune.steering*(want * drive.steer < 0 ? 10 : 4.8 - 1.6 * smooth(8, 28, Math.abs(v)));
    drive.steer = damp(drive.steer, want, rate, dt);
    if (want === 0 && Math.abs(drive.steer) < 0.004) drive.steer = 0;

    const s = -z;
    const dirt=path&&route.id==='wild';
    const w = isPass||dirt ? null : landscape(s);
    const loose = dirt ? .56+.21*Math.sin(s*.047) : w ? w[2] + w[6] : 0;
    const mud = dirt?(drive.dampness??0)*(.45+.3*Math.sin(.031*s)):w ? w[5] : 0;
    const snow = w ? w[7] : 0;
    const b = basis(h);
    const pool = sampleWheels(s,b,mud,snow,loose);
    const branch = onSpur(s,x);
    const lane = branch ? spurX : roadX;
    // 分合流时两幅路面相交，按两个可驶区域的并集判定，导航仍跟随当前车道。
    const mainDist = Math.abs(x-roadX(s))/Math.hypot(1,roadSlope(s));
    const offDist = spurOffset(s)
      ? Math.min(mainDist, Math.abs(x-spurX(s))/Math.hypot(1,(spurX(s+1)-spurX(s-1))/2))
      : mainDist;
    offAmt = damp(offAmt, smooth(ROAD_HALF - 0.8, ROAD_HALF + 0.9, offDist), 9, dt);
    drive.offroad = offDist > ROAD_HALF - 0.25;
    surface.water=pool;
    surface.snow=Math.max(snow,drive.sky?.snow??0,drive.snowpack??0);
    surface.mud=mud*(1-pool);
    surface.gravel=Math.max(offAmt,branch?0.76:0,isPass?0:0.3+0.7*loose)*(1-mud)*(1-surface.snow);
    surface.label=pool>0.12?'浅水':surface.snow>0.55?'积雪':mud>0.55?'泥泞':surface.gravel>0.7?'碎石':'';

    // longitudinal
    let braking = false, target = 0;
    if (gas && back) braking = Math.abs(v) > 0.05;
    else if (gas) { if (v < -0.4) braking = true; else target = gas; }
    else if (back) { if (v > 0.4) braking = true; else target = -back; }
    if(gas||back)drive.disconnectBrake=false;
    if(drive.disconnectBrake)braking=true;
    // A separate brake pedal must hold at zero. Keyboard S retains reverse.
    if(((input.pedalBrake&&!input.back)||input.automatic) && back){target=0;braking=true;}
    if(hand || power.locked || engine.phase!=='running'){target=0;power.creep=false;}
    if(target>0)power.creep=!input.automatic;
    if((braking&&v<.8)||target<0)power.creep=false;
    if(!gas&&!back&&!hand&&power.creep&&!input.automatic&&v>=0&&v<1.42)
      target=.11*(1-v/1.42);
    drive.brake = braking || hand;
    drive.blockedTerrain=false;
    throttle = damp(throttle,target,target===0?18:(path&&input.gas&&!input.automatic?6.8:11),dt);
    // Progressive pedal take-up for the S key, with an immediate override
    // for handbrake, automated braking, wheel disconnect and collision stops.
    keyBrake=path&&input.back&&braking&&!hand&&!input.automatic&&!input.pedalBrake
      ? Math.min(1,keyBrake+dt*5.5):0;

    const grade=clamp((ground(x+b.fx*1.4,z+b.fz*1.4)-ground(x-b.fx*1.4,z-b.fz*1.4))/2.8,-.42,.42);
    const traction=power.resolve(dt,v,braking||hand?0:throttle,braking,grade,(route.altitude?.(s)??route.baseAltitude+roadY(s)),
      engine,car.userData.acceleration??8,drive.grip,hand);
    const cap=throttle<0?V_REV:Math.min(V_MAX,modes[power.mode].limit);
    let a=power.transmitted*(1-smooth(cap*.93,cap,Math.abs(v)));
    let resist=.19+.00093*v*v+power.coast;
    if(braking)resist+=drive.disconnectBrake?4.5:10.2*(keyBrake||back||gas)*traction*power.tune.brakes;
    power.absActive=braking && (gas||back)>.76 && traction<.83 && Math.abs(v)>2 && power.tune.abs!==false;
    if(power.absActive)resist*=.985+.024*Math.sin(time*86);
    if(braking&&!power.absActive&&power.tune.abs===false&&traction<.83)resist*=.79;
    if(hand)resist+=7.5;
    if(power.assisting){resist+=clamp((v-2.22)*4-9.81*grade,0,6.5);drive.brake=true;}
    resist+=offAmt*(.62+Math.max(0,Math.abs(v)-V_OFF)*.55);
    if(v>cap && throttle>=0)resist+=Math.min(4,(v-cap)*1.5);
    const moving=target!==0||Math.abs(v)>.35;
    // Automatic hold prevents rolling backwards during launch or after braking.
    power.holding=Math.abs(v)<.35 && grade>.015 && a<9.81*grade && target>=0;
    if(moving && !power.holding)a-=grade*9.81;
    if(power.holding)resist+=Math.max(0,a);

    const prev = v;
    v += a * dt;
    v = v > 0 ? Math.max(0, v - resist * dt) : Math.min(0, v + resist * dt);
    if (braking && prev * v < 0) v = 0;
    if (!moving && Math.abs(v) < 0.35) v = 0;
    v = clamp(v, -V_REV, V_MAX);
    drive.speed = v;

    // yaw: bicycle model limited by lateral grip
    const av = Math.abs(v);
    const aLat = lerp(9.2 * traction, 6.5, offAmt);
    const axle = car.userData.wheelbase ?? WHEELBASE;
    const maxAngle = Math.min(0.56, Math.atan(axle * aLat / Math.max(1, v * v)));
    drive.steerLimit = maxAngle;
    drive.wheelAngle = drive.steer * lerp(maxAngle, 0.5, hand ? 0.35 : 0);
    let yawTarget = v / axle * Math.tan(drive.steer * maxAngle);
    if (hand && av > 5) yawTarget *= 1.55;

    // gentle road-following help: heading only (never pulls to the centre line),
    // capped rate, only with hands off the direction keys and already roughly aligned.
    freeTime = want === 0 && !hand && v > 3 ? freeTime + dt : 0;
    if (freeTime > 0 && offDist < ROAD_HALF + 1.2) {
      const ahead = s + clamp(v * 0.3, 2, 9);
      const err = wrap(Math.atan((lane(ahead+1)-lane(ahead-1))/2) + (path?path.heading(ahead)-path.heading(s):0) - h);
      if (Math.abs(err) < 0.42) {
        yawTarget += clamp(err * 1.1, -0.15, 0.15) * smooth(0.08, 0.5, freeTime) * smooth(3, 10, v) * (1 - offAmt * 0.7);
      }
    }
    yawTarget+=power.yaw*smooth(.8,6,av);
    yawRate = damp(yawRate, yawTarget, hand ? 5 : 12, dt);
    h = wrap(h + yawRate * dt);

    // lateral slip: inertia pushes outward, tyres recover it
    const grip = hand ? 2.1 : lerp((isPass ? 11.5 : 9.5) * traction, 5.5, offAmt);
    vLat+=((drive.sky?.blast||0)+(drive.sky?.dust||0))*.75*Math.sin(time*1.83)*dt*smooth(2,12,av);
    vLat -= yawRate * v * dt * (hand ? 0.75 : 0.42);
    power.espActive=power.tune.esp!==false&&!hand&&Math.abs(vLat)>.56&&av>6;
    if(power.espActive)yawRate*=Math.exp(-dt*.7);
    vLat *= Math.exp(-grip * dt*(power.espActive?1.45:1));
    vLat = clamp(vLat, -7, 7);
    if (av < 0.1) vLat *= Math.exp(-12 * dt);

    // integrate with sweeps short enough that thin poles cannot be skipped
    const travel = Math.hypot(drive.speed, vLat) * dt;
    const n = Math.max(1, Math.ceil(travel / 0.18));
    let hit = false;
    for (let i = 0; i < n; i++) {
      const bb = basis(h);
      const oldX=x,oldZ=z;
      // Frenet coordinates keep a continuous road station through stacked bends.
      // Integrate wheel travel in metres, accounting for the inside lane radius.
      x += (bb.fx * drive.speed + bb.rx * vLat) * dt / n;
      const curve=path?.curvature(-z,1)??0;
      z += (bb.fz * drive.speed + bb.rz * vLat) * dt / n / Math.max(.35,1-(x+oldX)*.5*curve);
      // Keep exploration on solid ground, out of the lake bed and steep cliffs.
      if(drive.explore && Math.abs(x-roadX(-z))>5 && Math.abs(x-spurX(-z))>5){
        const floor=ground(x,z),prior=ground(oldX,oldZ);
        const world=path?path.point(-z,x):{x,z};
        if((belowWater(world.x,world.z,floor,-.16) && floor<prior) || Math.abs(floor-prior)>.78*travel/n+.00001){
          x=oldX;z=oldZ;drive.speed=vLat=0;drive.blockedTerrain=true;break;
        }
      }
      if(path)h=wrap(h+path.heading(-oldZ)-path.heading(-z));
      const before = impact;
      collide();
      bounds(dt / n);
      collide();
      if (impact > before) hit = true;
    }

    // body springs
    const accel = clamp((drive.speed - prev) / dt, -14, 9);
    power.ax=damp(power.ax,accel,7,dt);
    power.ay=damp(power.ay,yawRate*v,8,dt);
    power.shock=Math.max(impact,power.shock*Math.exp(-10*dt));
    const rough = (car.userData.suspension ?? 1) * smooth(0.5, 14, Math.abs(drive.speed)) *
      ((isPass ? 0.025 : 0.12 + loose * 0.31 - (w?.[4]??0) * 0.09 + mud*0.17) + offAmt + pool*0.26 + (branch?0.24:0));
    surface.rough=rough+surface.patch*.055;
    const tireKick=surface.jolt*smooth(.8,13,Math.abs(drive.speed));
    const pos = x * 0.9 - z * 1.7;
    const bumpA = Math.sin(pos * 2.3) * 0.6 + Math.sin(pos * 5.1 + 1.7) * 0.4;
    const bumpB = Math.sin(pos * 1.7 + x * 3.1) * 0.7 + Math.sin(pos * 4.3) * 0.3;
    if (hit && !wasHit) {
      spring.heaveV += impact * 0.7;
      spring.pitchV += impact * 0.45 * (drive.speed >= 0 ? -1 : 1);
      audio.thud(impact);
    }
    wasHit = hit;
    stepSpring('heave', bumpA * rough * 0.028, 150, 13, dt);
    stepSpring('pitch', clamp(accel * 0.0047, -0.055, 0.034) + bumpB * rough * 0.012, 95, 11, dt);
    stepSpring('roll', clamp(drive.speed * yawRate * 0.0058, -0.06, 0.06) + bumpA * rough * 0.016, 85, 10.5, dt);
    // Inertial movement relative to the seat, separate from chassis pitch and roll.
    motion.surge=damp(motion.surge,clamp(accel/11,-1,0.8),6,dt);
    motion.sway=damp(motion.sway,clamp(v*yawRate/9,-1,1),7,dt);
    motion.bounce=damp(motion.bounce,clamp(bumpA*rough+spring.heaveV*1.6+tireKick*.21,-1,1),24,dt);
    impact *= Math.exp(-5 * dt);
  }

  function stepSpring(key, target, k, c, dt) {
    spring[key + 'V'] += ((target - spring[key]) * k - spring[key + 'V'] * c) * dt;
    spring[key] += spring[key + 'V'] * dt;
  }

  function pose(dt = 0) {
    const b = basis(h);
    const { track = TRACK, wheelbase = WHEELBASE, frontAxle = -wheelbase/2, suspension = 1 } = car.userData;
    const half = track / 2, rearAxle = frontAxle + wheelbase;
    // 车轮贴地，簧上质量通过阻尼弹簧跟随。跳转、重置和换车时直接落到地面。
    const omega = 13 * suspension;
    for (let i = 0; i < 4; i++) {
      const r = i % 2 ? half : -half, f = i < 2 ? -frontAxle : -rearAxle;
      const corner = corners[i];
      const y = ground(x + b.rx*r + b.fx*f, z + b.rz*r + b.fz*f)+(power.wheels[i].bed||0);
      if (!dt) {
        corner.y = y;
        corner.velocity = 0;
      } else {
        // 半隐式阻尼项，保留长坡共同上升速度，滤掉搓板路的高频冲击。
        const roadSpeed = clamp((y - corner.ground) / dt, -3, 3);
        const damping = 1.46 * omega * power.tune.damping;
        corner.velocity += dt * (omega*omega*(y - corner.y) + damping * (0.65*roadSpeed - corner.velocity));
        corner.y = y + clamp(corner.y + dt*corner.velocity - y, -0.105, 0.14);
      }
      corner.ground = y;
    }
    const [fl, fr, rl, rr] = corners;
    const front = (fl.y + fr.y) / 2, rear = (rl.y + rr.y) / 2;
    const slope = (front - rear) / wheelbase;
    const roll = (fr.y - fl.y + rr.y - rl.y) / (2 * track);
    const pitch = Math.atan(slope) + clamp(spring.pitch, -0.065, 0.055);
    const frame=path?.point(-z,x);
    drive.lateral=x;
    drive.heading=h+(frame?.a??0);
    car.position.set(frame?.x??x, rear + rearAxle * slope + clamp(spring.heave, -0.065, 0.07), frame?.z??z);
    car.quaternion.setFromEuler(euler.set(pitch, -drive.heading, Math.atan(roll*Math.cos(pitch)) + clamp(spring.roll, -0.07, 0.07)));

    // 在车身坐标系中求解轮跳，补偿俯仰、侧倾造成的接地点位移。
    const up = Math.max(0.5, contact.set(0, 1, 0).applyQuaternion(car.quaternion).y);
    for (let i = 0; i < 4; i++) {
      contact.set(i % 2 ? half : -half, 0, i < 2 ? frontAxle : rearAxle)
        .applyQuaternion(car.quaternion).add(car.position);
      drive.travel[i] = clamp(((path?heightAt(contact.x,contact.z):ground(contact.x, contact.z)) - contact.y) / up, -0.18, 0.145);
    }

    drive.s = -z;
    drive.branch = onSpur(drive.s, x);
    drive.lean.pitch = spring.pitch; drive.lean.roll = spring.roll; drive.lean.heave = spring.heave;
  }

  function step(dt, input = {}) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05);
    time += dt;
    const n = Math.ceil(dt * 60 - 1e-6) || 1;
    drive.elapsed+=dt;
    const running=engine.advance(dt,input);
    for (let i = 0; i < n; i++) physics(dt / n, running?input:{hand:true});
    if(!running)drive.brake=false;
    pose(dt);
    drive.wheelSpin = (drive.wheelSpin + drive.speed * dt / 0.42) % (Math.PI * 2);
    const slip = Math.max(Math.abs(vLat), input.hand && Math.abs(drive.speed) > 2 ? 3 : 0);
    const launch = (input.gas || input.throttle > 0) && drive.speed >= 0 && drive.speed < 7 ? Math.max(0, throttle) * (1 - drive.speed / 7) : 0;
    engine.spin(dt,Math.abs(throttle),power);
    for(const c of corners)power.shock=Math.max(power.shock,clamp(Math.abs(c.velocity)*.24,0,1));
    dust.emit(dt, {water,surface,sky:drive.sky,car:car.userData,branch: drive.branch, precipitation: drive.precipitation, s:drive.s, x:car.position.x, z:car.position.z, b: basis(drive.heading), speed: drive.speed, vLat, slip, off: offAmt, launch });
    dust.update(dt);
    shadow.update(car.position.x, car.position.z, basis(drive.heading),false,drive);
    audio.update(dt, {power,engine,surface,traffic:drive.traffic,horn:drive.horn,camp:drive.camp,openWindow:drive.openWindow || 0,sky:drive.sky,s:drive.s,night:drive.night,speed:drive.speed,off:offAmt,slip});
    updateDebug();
  }

  function reset(s = 0, branch = false) {
    s = clamp(Number.isFinite(s) ? s : 0, S_MIN, S_MAX);
    branch = branch && Math.abs(spurOffset(s)) > 3.5;
    h = branch ? Math.atan((spurX(s+1)-spurX(s-1))/2) : roadHeading(s);
    x = branch ? spurX(s) : roadX(s) + (isPass ? 1.74 / Math.cos(h) : 0);
    z = -s;
    keyLock=keyBrake=direction=0;
    vLat = yawRate = throttle = freeTime = offAmt = impact = 0;
    drive.disconnectBrake=false;
    power.reset();
    motion.surge=motion.sway=motion.bounce=0;
    surface.label='';
    surface.water=surface.rough=surface.patch=surface.jolt=0;
    for(const w of power.wheels){w.lastRepair=undefined;w.bed=w.repair=w.impact=0}
    if(engine.phase==='running') Object.assign(engine,{rpm:850,gear:0,shift:0,load:0});
    wasHit = false;
    for (const k in spring) spring[k] = 0;
    drive.speed = drive.steer = drive.wheelAngle = drive.wheelSpin = 0;
    drive.steerLimit = 0.56;
    drive.brake = drive.offroad = false;
    dust.clear();
    indexObstacles();
    pose();
    shadow.update(car.position.x, car.position.z, basis(drive.heading), true,drive);
    updateDebug();
  }

  // ---------- debug wireframes ----------
  function buildDebug() {
    debugGroup = new THREE.Group();
    debugGroup.name = 'drive-debug';
    const line = (pts, color) => {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      const l = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false, fog: false }));
      l.renderOrder = 999; l.frustumCulled = false;
      debugGroup.add(l);
      return l;
    };
    const rings = [];
    for (const o of obstacles) {
      const y = ground(o.x, o.z);
      for (let i = 0; i < 16; i++) {
        const a = i / 16 * Math.PI * 2, c = (i + 1) / 16 * Math.PI * 2;
        const ax = o.x + Math.cos(a) * o.r, az = o.z + Math.sin(a) * o.r;
        const cx = o.x + Math.cos(c) * o.r, cz = o.z + Math.sin(c) * o.r;
        rings.push(ax, y + 0.1, az, cx, y + 0.1, cz, ax, y + 1.4, az, cx, y + 1.4, cz);
        if (i % 4 === 0) rings.push(ax, y + 0.1, az, ax, y + 1.4, az);
      }
    }
    line(rings, 0xff3344);
    const edges = [], limits = [];
    for (let s = S_MIN; s < S_MAX; s += 4) {
      const s1 = Math.min(S_MAX, s + 4);
      for (const [off, out] of [[-ROAD_HALF, edges], [ROAD_HALF, edges], [-BOUND_LAT, limits], [BOUND_LAT, limits]]) {
        const ax = roadX(s) + off, bx = roadX(s1) + off;
        out.push(ax, ground(ax, -s) + 0.12, -s, bx, ground(bx, -s1) + 0.12, -s1);
      }
    }
    line(edges, 0x44ff88);
    line(limits, 0xffcc22);
    const boxGeo = new THREE.BoxGeometry(HALF_W * 2, 1.5, HALF_L * 2);
    debugCar = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeo),
      new THREE.LineBasicMaterial({ color: 0x33ddff, depthTest: false, transparent: true, toneMapped: false, fog: false }));
    boxGeo.dispose();
    debugCar.renderOrder = 999;
    debugGroup.add(debugCar);
    scene.add(debugGroup);
  }
  function updateDebug() {
    if (!debugOn) return;
    debugCar.position.set(x, car.position.y + 0.85, z);
    debugCar.rotation.y = -h;
  }

  const drive = {
    power, engine, surface, motion, elapsed:0, explore:false, blockedTerrain:false,
    releaseControls(){
      throttle=0;
      power.creep=false;
      drive.disconnectBrake=true;
    },
    ignition() {
      if (!engine.toggle(drive.speed)) return false;
      drive.speed=throttle=vLat=yawRate=0;
      return true;
    },
    travel: new Float32Array(4), refreshPose: pose,
    grip: 1, steerLimit: 0.56, precipitation: '',
    speed: 0, steer: 0, brake: false, s: 0, offroad: false,
    // extras for the main program's wheel models (radians)
    wheelAngle: 0,   // front wheels, positive = right -> wheel.rotation.y = -wheelAngle
    wheelSpin: 0,    // rolling angle, positive = forward -> wheel.rotation.x = -wheelSpin
    lean: { pitch: 0, roll: 0, heave: 0 },
    reset,
    step,
    sound(enabled) { audio.enable(!!enabled); },
    debug(show) {
      debugOn = !!show;
      if (debugOn && !debugGroup) buildDebug();
      if (debugGroup) debugGroup.visible = debugOn;
      updateDebug();
    },
  };
  reset(0);
  return drive;
}

// ============================ contact shadow ============================
function createContactShadow(scene) {
  const W = 3.1, L = 5.7, NX = 11, NZ = 19;
  const TW = 64, TH = 128;
  const data = new Uint8Array(TW * TH * 4);
  for (let j = 0; j < TH; j++) {
    for (let i = 0; i < TW; i++) {
      const lx = ((i + 0.5) / TW - 0.5) * W, lz = ((j + 0.5) / TH - 0.5) * L;
      // rounded-rectangle soft occlusion under the chassis
      const qx = Math.abs(lx) - 0.55, qz = Math.abs(lz) - 1.75;
      const d = Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - 0.35;
      let a = 0.5 * (1 - smooth(-0.35, 0.55, d));
      for (const wx of [-TRACK / 2, TRACK / 2]) {
        for (const wz of [-WHEELBASE / 2, WHEELBASE / 2]) {
          const t = Math.hypot((lx - wx) / 0.3, (lz - wz) / 0.46);
          a = 1 - (1 - a) * (1 - 0.6 * Math.exp(-t * t * 1.5));
        }
      }
      const edge = smooth(0, 0.2, Math.min(W / 2 - Math.abs(lx), L / 2 - Math.abs(lz)));
      data[(j * TW + i) * 4 + 3] = Math.round(a * edge * 255);
    }
  }
  const map = new THREE.DataTexture(data, TW, TH, THREE.RGBAFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;

  const geo = new THREE.PlaneGeometry(1, 1, NX - 1, NZ - 1);
  const pos = geo.getAttribute('position'), uv = geo.getAttribute('uv');
  const local = [];
  for (let i = 0; i < pos.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    local.push((u - 0.5) * W, (v - 0.5) * L);       // right, texture row (symmetric fore/aft)
  }
  pos.setUsage(THREE.DynamicDrawUsage);
  const mat = new THREE.MeshBasicMaterial({
    map, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'drive-contact-shadow';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  scene.add(mesh);
  let lastKey = '';
  return {
    update(x, z, b, force, drive) {
      const key = `${x.toFixed(3)},${z.toFixed(3)},${b.fx.toFixed(3)},${b.fz.toFixed(3)}`;
      if (!force && key === lastKey) return;
      lastKey = key;
      const localFrame=path?basis(drive.heading-path.heading(drive.s)):null;
      for (let i = 0; i < pos.count; i++) {
        const r = local[i * 2], f = local[i * 2 + 1];
        const wx = x + b.rx * r + b.fx * f, wz = z + b.rz * r + b.fz * f;
        pos.setXYZ(i, wx, (path?path.surface(drive.s-localFrame.fz*f-localFrame.rz*r,drive.lateral+localFrame.fx*f+localFrame.rx*r):ground(wx, wz)) + 0.028, wz);
      }
      pos.needsUpdate = true;
    },
  };
}

// ================================ dust ================================
function createDust(scene) {
  const N = 900;
  const position = new Float32Array(N * 3);
  const info = new Float32Array(N * 4);             // size, alpha, seed, kind
  const floor = new Float32Array(N);
  const vel = new Float32Array(N * 3);
  const age = new Float32Array(N), life = new Float32Array(N);
  const size0 = new Float32Array(N), alpha0 = new Float32Array(N);
  const geo = new THREE.BufferGeometry();
  const attr = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr(position, 3));
  geo.setAttribute('info', attr(info, 4));
  geo.setAttribute('floorY', attr(floor, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { viewH: { value: 800 }, snow: { value: 0 }, daylight: { value: 1 } }]),
    vertexShader: /* glsl */`
      attribute vec4 info;
      attribute float floorY;
      uniform float viewH;
      varying vec4 vInfo;
      varying float vHeight;
      varying float vSize;
      varying float vNear;
      #include <common>
      #include <fog_pars_vertex>
      #include <logdepthbuf_pars_vertex>
      void main() {
        vInfo = info;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float px = info.x * projectionMatrix[1][1] * viewH * 0.5 / max(0.1, -mvPosition.z);
        gl_PointSize = min(px, 320.0);
        vSize = info.x;
        vHeight = position.y - floorY;
        vNear = smoothstep(1.0, 4.0, -mvPosition.z);
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform float snow, daylight;
      varying vec4 vInfo;
      varying float vHeight;
      varying float vSize;
      varying float vNear;
      #include <common>
      #include <fog_pars_fragment>
      #include <logdepthbuf_pars_fragment>
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        #include <logdepthbuf_fragment>
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float a;
        vec3 col;
        if (vInfo.w > 1.5) {
          bool water = vInfo.w < 2.5;
          if (water) {
            // Fine droplets and a low translucent veil of spray.
            if (vInfo.z<0.77) {
              float tilt = 2.0*vInfo.z-0.7;
              r=length(vec2((p.x+tilt*p.y)*2.0,p.y));
            } else {
              r+=0.44*(noise(p*3.2+vInfo.z*60.0)-0.5);
            }
          }
          a = (1.0-smoothstep(water?0.0:0.55,1.0,r))*vInfo.y;
          col = water ? mix(vec3(0.27,0.40,0.48),vec3(0.91,0.97,1.0),vInfo.z)
                      : mix(vec3(0.055,0.028,0.015),vec3(0.20,0.11,0.06),vInfo.z);
        } else if (vInfo.w > 0.5) {
          a = smoothstep(1.0, 0.65, r) * vInfo.y;
          col = mix(vec3(0.16, 0.105, 0.065), vec3(0.42, 0.29, 0.17), vInfo.z);
        } else {
          vec2 q = p * 2.2 + vInfo.z * 37.0;
          float n = noise(q) * 0.65 + noise(q * 2.7) * 0.35;
          a = smoothstep(1.0, 0.15, r + (0.5 - n) * 0.7) * vInfo.y * (0.55 + 0.7 * n);
          float lit = clamp(0.55 - p.x * 0.3 - p.y * 0.35 + (n - 0.5) * 0.5, 0.0, 1.0);
          col = mix(vec3(0.27, 0.18, 0.11), vec3(0.74, 0.54, 0.34), lit);
          a *= smoothstep(-0.02, 0.3, vHeight - p.y * vSize * 0.5);
        }
        vec3 powder = mix(vec3(0.42, 0.48, 0.56), vec3(0.88, 0.94, 1.0), vInfo.z);
        if (vInfo.w < 1.5) col = mix(col, powder, snow);
        col *= daylight;
        a *= vNear;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.name = 'drive-dust';
  points.frustumCulled = false;
  points.renderOrder = 2;
  const vp = new THREE.Vector4();
  points.onBeforeRender = (renderer) => { renderer.getCurrentViewport(vp); mat.uniforms.viewH.value = vp.w; };
  scene.add(points);

  let next = 0, acc = 0, gritAcc = 0, live = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);

  const spray = new Float32Array(4);
  function spawn(e, side, kind, strength, wheel) {
    const i = next; next = (next + 1) % N;
    if (life[i] <= 0) live++;
    const {wheelbase=WHEELBASE, track=TRACK, frontAxle=-wheelbase/2} = e.car;
    const axle = wheel ?? (e.speed >= -0.3 ? 2 : 0);
    const f = -frontAxle - (axle>=2 ? wheelbase : 0) - Math.sign(e.speed)*0.24;
    const r = side * track / 2 + rnd(-0.14,0.14);
    const { b } = e;
    const px = e.x + b.rx * r + b.fx * f, pz = e.z + b.rz * r + b.fz * f;
    const gy = path?heightAt(px,pz):ground(px, pz);
    position[i * 3] = px; position[i * 3 + 1] = gy + (kind ? 0.08 : 0.22); position[i * 3 + 2] = pz;
    floor[i] = gy;
    const carry = e.speed * (kind ? 0.45 : 0.16);
    const wake = kind ? 0 : smooth(8, 29, Math.abs(e.speed));
    const out = side * (kind>=2 ? rnd(0.55,3.9)*strength : rnd(0.05, 0.8 + 1.6 * wake)) - e.vLat * 0.2;
    vel[i * 3] = b.fx * carry + b.rx * out + rnd(-0.4, 0.4);
    vel[i * 3 + 1] = kind ? rnd(1.2, 3.2) : rnd(0.25, 1.0) * (0.6 + strength);
    vel[i * 3 + 2] = b.fz * carry + b.rz * out + rnd(-0.4, 0.4);
    age[i] = 0;
    life[i] = kind ? rnd(0.35, 0.8) : rnd(0.9, 2.3);
    size0[i] = kind ? rnd(0.025, 0.07) : rnd(0.35, 0.65) * (1 + 0.35 * wake);
    alpha0[i] = kind ? 0.9 : rnd(0.18, 0.32) * (0.5 + 0.5 * Math.min(1, strength)) * (1 + 0.45 * wake);
    const seed = Math.random();
    if (kind>=2) {
      vel[i*3+1]=rnd(0.6,kind===2?4.5:3.3)*strength;
      life[i]=Math.min(0.86,0.065+vel[i*3+1]/4.9);
      const mist=kind===2 && seed>=0.77;
      if (mist) vel[i*3+1]*=0.62;
      size0[i]=mist?rnd(0.21,0.48):kind===2?rnd(0.026,0.105):rnd(0.021,0.058);
      alpha0[i]=mist?0.13:kind===2?0.68:0.88;
    }
    info[i * 4 + 2] = seed;
    info[i * 4 + 3] = kind;
  }

  return {
    emit(dt, e) {
      const av = Math.abs(e.speed);
      const w = isPass ? null : landscape(e.s);
      mat.uniforms.snow.value = e.surface.snow;
      mat.uniforms.daylight.value=1-0.92*(e.sky?.night??0);
      const kick = smooth(0.4,14,av);
      for (let i=0;i<4;i++) {
        const wet=e.water[i]>0.02;
        spray[i]+=dt*kick*(wet?e.water[i]*415:e.surface.mud*95);
        while (spray[i]>=1) {
          spray[i]--;
          spawn(e,i%2?1:-1,wet?2:3,0.4+kick*0.78,i);
        }
      }
      const strength = clamp(smooth(1.5, 24, av) * (0.75 + e.off * 0.8) + smooth(1, 4, e.slip) * 0.7 + e.launch * 0.8, 0, 1.6)
        * (1-e.surface.water)*(1-e.surface.mud) * (e.precipitation ? (e.precipitation === 'rain' ? 0.16 : 0.57) : isPass ? (e.branch ? 0.62 : e.off) : 1 - 0.9 * w[5] - 0.52 * w[1] - 0.35 * w[7]);
      if (strength < 0.02) return;
      acc += dt * strength * 190;
      gritAcc += dt * strength * (30 + e.off * 80);
      while (acc >= 1) { acc -= 1; spawn(e, Math.random() < 0.5 ? -1 : 1, 0, strength); }
      while (gritAcc >= 1) { gritAcc -= 1; spawn(e, Math.random() < 0.5 ? -1 : 1, 1, strength); }
    },
    update(dt) {
      if (!live) return;
      const drag = Math.exp(-1.8 * dt), gritDrag = Math.exp(-0.5 * dt);
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue;
        age[i] += dt;
        const t = age[i] / life[i];
        if (t >= 1) { life[i] = 0; info[i * 4] = info[i * 4 + 1] = 0; live--; continue; }
        const kind = info[i * 4 + 3], j = i * 3;
        if (kind) {
          vel[j] *= gritDrag; vel[j + 2] *= gritDrag; vel[j + 1] -= 9.8 * dt;
        } else {
          vel[j] = vel[j] * drag + 0.8 * (1 - drag);          // high-plateau crosswind
          vel[j + 2] = vel[j + 2] * drag + 0.25 * (1 - drag);
          vel[j + 1] *= drag;
        }
        position[j] += vel[j] * dt;
        position[j + 1] = Math.max(floor[i] + 0.02, position[j + 1] + vel[j + 1] * dt);
        position[j + 2] += vel[j + 2] * dt;
        info[i * 4] = size0[i] * (kind ? 1 : 1 + 3.6 * Math.sqrt(t));
        info[i * 4 + 1] = alpha0[i] * (kind ? 1 - t * t : smooth(0, 0.08, t) * (1 - t) * (1 - t * 0.4));
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.info.needsUpdate = true;
      geo.attributes.floorY.needsUpdate = true;
    },
    clear() {
      spray.fill(0); life.fill(0); info.fill(0); live = 0; acc = gritAcc = 0;
      geo.attributes.info.needsUpdate = true;
    },
  };
}

// ================================ audio ================================
function createAudio(motorSample) {
  let ctx = null, n = null, on = false, timer = 0;
  let clock = 0, previousLoad = 0, lastAudioTime = -1;

  function noiseBuffer(seconds, fill) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    fill(buf.getChannelData(0));
    return buf;
  }
  function node(type, props = {}) {
    const x = ctx[type]();
    for (const [k, v] of Object.entries(props)) {
      if (x[k] && typeof x[k] === 'object' && 'value' in x[k]) x[k].value = v;
      else x[k] = v;
    }
    return x;
  }
  const chain = (...a) => { for (let i = 0; i < a.length - 1; i++) a[i].connect(a[i + 1]); };

  function build() {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    const master = node('createGain', { gain: 0 });
    const comp = node('createDynamicsCompressor', { threshold: -14, ratio: 5 });
    chain(master, comp, ctx.destination);

    const motor=node('createGain',{gain:.8}),world=node('createGain',{gain:.75});
    const cabin=node('createBiquadFilter',{type:'lowpass',frequency:4200});
    motor.connect(master);chain(world,cabin,master);
    const samples=[];
    if(motorSample)fetch(motorSample).then(r=>r.arrayBuffer()).then(a=>ctx.decodeAudioData(a)).then(buffer=>{
      for(let i=0;i<3;i++){
        const src=node('createBufferSource',{buffer,loop:true});
        src.loopStart=i*2.8;src.loopEnd=(i+1)*2.8;
        const gain=node('createGain',{gain:0});chain(src,gain,motor);
        src.start(0,src.loopStart);samples.push({src,gain});
      }
    }).catch(()=>{});
    const engFilter = node('createBiquadFilter', { type: 'lowpass', frequency: 260, Q: 1.1 });
    const shaper = node('createWaveShaper');
    const curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) curve[i] = Math.tanh((i / 255.5 - 1) * 2.4);
    shaper.curve = curve;
    const engGain = node('createGain', { gain: 0 });
    const mix = node('createGain', { gain: 0.6 });
    chain(mix, shaper, engFilter, engGain, motor);
    const osc = [['sawtooth', 1, 0.42], ['square', 0.5, 0.28], ['sine', 0.5, 0.75], ['triangle', 2.01, 0.14]].map(([type, ratio, level]) => {
      const o = node('createOscillator', { type, frequency: 28 * ratio });
      const g = node('createGain', { gain: level });
      chain(o, g, mix);
      o.start();
      return { o, ratio };
    });

    const white = noiseBuffer(2, (d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    const stones = noiseBuffer(3, (d) => {
      let e = 0;
      for (let i = 0; i < d.length; i++) {
        if (Math.random() < 0.0012) e = Math.random();
        e *= 0.985;
        d[i] = (Math.random() * 2 - 1) * e;
      }
    });
    const brown = noiseBuffer(5, (d) => {
      let v = 0;
      for (let i = 0; i < d.length; i++) { v = (v + (Math.random() * 2 - 1) * 0.03) / 1.012; d[i] = v * 2.5; }
      const fade = Math.floor(ctx.sampleRate * 0.05);       // seamless loop
      for (let i = 0; i < fade; i++) { const t = i / fade; d[i] *= t; d[d.length - 1 - i] *= t; }
    });
    const loop = (buffer, type, frequency, Q, bus=world) => {
      const src = node('createBufferSource', { buffer, loop: true });
      const f = node('createBiquadFilter', { type, frequency, Q });
      const g = node('createGain', { gain: 0 });
      chain(src, f, g, bus);
      src.start();
      return { src, f, g };
    };
    const traffic=node('createStereoPanner',{pan:0});traffic.connect(world);
    const hornGain=node('createGain',{gain:0});hornGain.connect(world);
    for(const f of [392,494]){
      const o=node('createOscillator',{type:'triangle',frequency:f});o.connect(hornGain);o.start();
    }
    n = {
      motor,world,cabin,samples,traffic,hornGain,thunder:loop(brown,'lowpass',115,.8),
      passing:loop(brown,'bandpass',220,1.2,traffic),
      turbo:loop(white,'bandpass',2150,3.3,motor),
      fire:loop(stones,'bandpass',1770,.7),
      hail:loop(stones,'bandpass',3110,2.5),
      master, engFilter, engGain, osc, white,
      ambience: createAmbience(ctx,world,node,chain,loop,white,brown,stones,to),
      starter: loop(stones, 'bandpass', 780, 1,motor),
      intake: loop(brown, 'bandpass', 300, 0.85,motor),
      splash: loop(white, 'bandpass', 1650, 0.72),
      mud: loop(brown, 'bandpass', 155, 1.2),
      road: loop(white, 'bandpass', 650, 0.6),
      stones: loop(stones, 'highpass', 900, 0.5),
      chassis: loop(brown,'bandpass',113,1.9),
      wind: loop(brown, 'bandpass', 380, 0.55),
      hiss: loop(white, 'bandpass', 1500, 1.8),
    };
    return true;
  }

  const to = (param, v, tau = 0.05) => param.setTargetAtTime(v, ctx.currentTime, tau);

  return {
    enable(v) {
      on = v;
      clearTimeout(timer);
      if (v) {
        if (!ctx && !build()) return;
        ctx.resume()?.catch(() => {});
        n.master.gain.cancelScheduledValues(ctx.currentTime);
        to(n.master.gain, 0.7, 0.12);
        to(n.wind.g.gain, 0.09, 0.4);
      } else if (ctx) {
        n.master.gain.cancelScheduledValues(ctx.currentTime);
        to(n.master.gain, 0, 0.04);
        timer = setTimeout(() => { if (!on) ctx.suspend()?.catch(() => {}); }, 300);
      }
    },
    update(dt, s) {
      clock += dt;
      if (!on || !ctx || lastAudioTime===ctx.currentTime) return;
      lastAudioTime=ctx.currentTime;
      const av = Math.abs(s.speed);
      n.ambience(clock,s.s,av,s.sky,s.night,isPass,s.soundscape);
      const {rpm,phase,load,check} = s.engine;
      const {water,mud,snow,gravel} = s.surface;
      const cranking = phase==='starting' ? 1-smooth(0.48,0.82,check) : 0;
      const running = phase==='running' ? 1 : phase==='starting' ? 1-cranking : 0;
      const pulse = 0.72+0.25*Math.sin(44*clock);
      to(n.starter.g.gain, cranking*pulse*1.2,0.015);
      to(n.starter.src.playbackRate,0.6+check*0.93);
      const f = rpm/30 + 0.31*Math.sin(clock*12.7); // Four-cylinder firing rate
      for (const { o, ratio } of n.osc) to(o.frequency, Math.max(1,f)*ratio,0.025);
      const lift = Math.max(0,previousLoad-load);
      previousLoad = damp(previousLoad,load,8,dt);
      to(n.motor.gain,s.power.tune.motor??.8);
      to(n.world.gain,s.power.tune.world??.75);
      to(n.cabin.frequency,s.camp?15500:2400+11400*s.openWindow);
      to(n.hornGain.gain,s.horn?.145:0,.013);
      to(n.fire.g.gain,s.camp?.24:0);
      const passing=s.traffic?.passing;
      to(n.traffic.pan,passing?.pan??0);
      to(n.passing.g.gain,passing?.level??0);
      to(n.passing.src.playbackRate,passing?.pitch??1);
      to(n.hail.g.gain,(s.sky?.hail??0)*.55);
      const thunder=(clock+4-1.8)%13.7;
      to(n.thunder.g.gain,(s.sky?.thunder??0)*Math.exp(-Math.max(0,thunder)*1.14)*1.6);
      to(n.turbo.g.gain,running*(load*.033+lift*.24),.025);
      to(n.turbo.f.frequency,930+rpm*.48);
      const band=clamp((rpm-850)/1380,0,2);
      n.samples.forEach(({src,gain},i)=>{
        to(src.playbackRate,clamp(.7+rpm/2350,.64,2.7));
        to(gain.gain,running*(.22+load*.41)*Math.max(0,1-Math.abs(i-band)));
      });
      to(n.engFilter.frequency,170+rpm*0.12+load*520);
      to(n.engGain.gain, running*(0.085+load*0.11+rpm*0.000012)+cranking*0.052,0.04);
      to(n.intake.f.frequency, 160+rpm*0.17);
      to(n.intake.g.gain, running*(load*0.16+lift*0.23),0.04);
      const roll = smooth(0.3,24,av);
      const kick = smooth(0.4,13,av);
      to(n.splash.g.gain, kick*(0.31*water+0.055*(s.sky?.rain??0)),0.035);
      to(n.splash.f.frequency, 900+av*48);
      to(n.mud.g.gain, kick*(0.2*mud+0.11*water+0.07*snow));
      to(n.road.g.gain, roll*(0.11+s.off*0.14+s.surface.patch*.054+s.surface.jolt*.12)*(1-0.65*snow)*(1-0.5*water));
      to(n.road.f.frequency, 420+av*18-s.off*150-snow*130+s.surface.patch*175);
      to(n.stones.g.gain, kick*(0.04+gravel*0.51)*(1-water));
      to(n.stones.src.playbackRate, 0.55+av/28);
      const gust = 0.75 + 0.18 * Math.sin(clock * 0.43) + 0.07 * Math.sin(clock * 1.31 + 2);
      to(n.wind.g.gain, (0.09 + smooth(5, 30, av) * 0.2) * gust * (1+1.45*s.openWindow), 0.25);
      to(n.wind.f.frequency, 300 + av * 16 + gust * 90+s.openWindow*(580+av*33), 0.3);
      to(n.chassis.g.gain,(s.power.shock*.25+s.surface.rough*.14+s.surface.jolt*.21)*kick+running*s.engine.shift*.16,.035);
      to(n.chassis.f.frequency,85+av*2.1+s.power.shock*80,.045);
      to(n.hiss.g.gain, smooth(1.2, 5, s.slip+s.power.slip*4) * smooth(2, 8, av) * 0.13);
    },
    thud(strength) {
      if (!on || !ctx || strength < 0.06) return;
      const src = node('createBufferSource', { buffer: n.white });
      const f = node('createBiquadFilter', { type: 'lowpass', frequency: 190 });
      const g = node('createGain', { gain: 0 });
      chain(src, f, g, n.world);
      const t = ctx.currentTime;
      g.gain.setValueAtTime(0.2 + strength * 0.9, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
      src.start(t, Math.random());
      src.stop(t + 0.3);
    },
  };
}
