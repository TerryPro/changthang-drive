// Driving time is simulated time. No wall-clock drift across pauses or offline saves.
const clamp = (x, lo, hi) => Math.max(lo, Math.min(x, hi));
function smooth(a,b,x) {
  const t = clamp((x-a)/(b-a),0,1);
  return t*t*(3-2*t);
}

export const weatherProfiles = {
  storm:[1,1,0,.31],blizzard:[1,0,1,.51],hail:[.93,.76,0,.18],dust:[.67,0,0,.58],
  clear: [0,0,0,0], cloud: [0.79,0,0,0], rain: [0.91,1,0,0],
  fog: [0.98,0,0,1], snow: [0.83,0,1,0],
};
// Keep rain and snow separated by a dry interval so particles never swap mid-air.
const fronts = ['clear','cloud','rain','fog','cloud','snow','cloud','clear'];
export function climate(seconds, weather, time, sunset,progress=0) {
  const regional=weather==='regional';
  const chain=regional?['clear','cloud','rain','storm','fog','snow','blizzard','cloud','clear']:fronts;
  const phase = regional?clamp(progress,0,.9999)*(chain.length-1):(seconds / 45) % chain.length;
  const i = Math.floor(phase);
  const from = regional||weather==='dynamic'?chain[i]:weather;
  const to = regional||weather==='dynamic'?chain[(i+1)%chain.length]:weather;
  const mix = smooth(0.36,1,phase-i);
  const [clouds,rain,snow,fog] = weatherProfiles[from].map((v,k)=>v+(weatherProfiles[to][k]-v)*mix);
  const cycle = time === 'cycle';
  const hour = (6 + seconds/30) % 24;
  const dawn = cycle ? smooth(4.5,6.5,hour)*(1-smooth(6.5,9,hour)) : Number(time==='dawn');
  const dusk = cycle ? smooth(16,18.5,hour)*(1-smooth(18.5,21,hour)) :
    time === 'auto' ? sunset : Number(time==='dusk');
  const night = cycle ? 1-smooth(4.8,6.8,hour)+smooth(18.7,20.8,hour) : Number(time==='night');
  const minutes = cycle ? hour*60 : ({dawn:390,day:918,dusk:1130,night:1330,auto:918}[time]+seconds/60+sunset*205*Number(time==='auto'))%1440;
  const clock = [minutes/60,minutes%60].map(n=>String(Math.floor(n)).padStart(2,'0')).join(':');
  const amount=k=>Number(k===from)*(1-mix)+Number(k===to)*mix;
  const pulse=(seconds+4)%13.7;
  const flash=amount('storm')*(Math.exp(-pulse*9)+.56*Math.exp(-Math.abs(pulse-.27)*22));
  return {clouds,rain,snow,fog,dawn,dusk,night,minutes,clock,flash,thunder:amount('storm'),
    hail:amount('hail'),dust:amount('dust'),blast:amount('blizzard'),
    weather: rain>0.05?'rain':snow>0.05?'snow':fog>0.35?'fog':clouds>0.45?'cloud':'clear'};
}

// Audio and instruments consume the same engine simulation, even when muted.
export function createEngine() {
  const engine = {phase:'ready', rpm:0, check:0, shift:0, gear:0, load:0};
  let timer = 0, duration = 0;
  function start(quick) {
    engine.phase = 'starting';
    duration = quick ? 0.46 : 1.45;
    timer = 0;
    engine.check = 0;
  }
  function toggle(speed) {
    if (Math.abs(speed)>0.05) return false;
    if (engine.phase==='off' || engine.phase==='ready') start(false);
    else Object.assign(engine,{phase:'off',rpm:0,check:0,shift:0,gear:0,load:0});
    return true;
  }
  function advance(dt, input) {
    if (engine.phase==='ready' && (input.gas || input.back || input.throttle>0.05 || input.brake>0.05)) start(true);
    if (engine.phase==='starting') {
      timer += dt;
      engine.check = Math.min(1,timer/duration);
      engine.rpm = 245 + 1050*smooth(0.53,0.89,engine.check);
      if (timer>=duration) {
        engine.phase='running';
        engine.check=0;
      }
    }
    return engine.phase==='running';
  }
  function spin(dt,load,power) {
    if(engine.phase!=='running') return;
    engine.shift=Math.max(0,engine.shift-dt);
    const target=power.coupled + power.slip*480;
    engine.rpm += (target-engine.rpm)*(1-Math.exp(-dt*(engine.shift?14:9)));
    engine.load = engine.shift ? load*0.25 : load;
  }
  return Object.assign(engine,{toggle,advance,spin});
}

export function instrumentState(engine) {
  const checking = engine?.phase==='starting';
  return {checking,off:engine?.phase==='off',sweep:checking?Math.sin(Math.PI*engine.check)**2:0};
}

// Same road-space masks are used by the terrain shader and the wheels.
export const crossings = [[11970,11],[12280,18],[12640,9],[13570,16],[13820,12]];
export function waterAt(s,lat,rain,paved) {
  const a=Math.abs(lat);
  if(a>4.1) return 0;
  let ford=0;
  if(!paved && s>11950 && s<13840) {
    for(const [center,width] of crossings) ford=Math.max(ford,1-smooth(width*0.65,width,Math.abs(s-center+lat*0.7)));
  }
  const puddle=rain*(1-smooth(3,7,Math.abs(((s+40)%83)-41.5)))*
    (1-smooth(0.42,1.1,Math.abs(a-(paved?2.32:1.05))));
  return Math.max(ford,0.63*puddle)*(1-smooth(3.2,4.1,a));
}
