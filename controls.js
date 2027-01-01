// A user-calibrated Gamepad API wheel can be non-standard. Never guess axis
// numbers or assume pedals rest at -1. Also handle combined and inverted axes.
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
export function devices(){
  try{return Array.from(navigator.getGamepads?.()??[]).filter(p=>p && p.connected!==false);}
  catch{return [];}
}
const values=pad=>[...pad.axes,...Array.from(pad.buttons,b=>b.value)];
export function calibrate(frames) {
  const [rest,left,right,gas,brake]=frames;
  function axis(end,start=rest) {
    let i=-1,max=.25;
    for(let k=0;k<rest.length;k++){
      const d=Math.abs(end[k]-start[k]);
      if(d>max){i=k;max=d;}
    }
    if(i<0)throw Error('没有检测到足够的行程，请重新校准');
    return [i,rest[i],end[i]];
  }
  const turn=axis(right,left),a=axis(gas),b=axis(brake);
  const k=turn[0];
  if((right[k]-rest[k])*(left[k]-rest[k])>=-.01 || k===a[0] || k===b[0] ||
     (a[0]===b[0] && (a[2]-a[1])*(b[2]-b[1])>=0))
    throw Error('请将方向盘回正，分别单独踩下两个踏板');
  return {turn:[...turn,left[k]],gas:a,brake:b};
}
export function readWheel(pad,profile,dead) {
  const v=values(pad);
  const response=([i,r,end])=>clamp(((v[i]-r)/(end-r)-dead)/(1-dead),0,1)||0;
  const [i,r,,left]=profile.turn;
  return {steer:response(profile.turn)-response([i,r,left]),gas:response(profile.gas),brake:response(profile.brake)};
}
export function createRig(){
  let id=null,reset=true,last=0,busy=false,armed=false,wasWheel=false;
  function poll(config,paused) {
    const pad=config.wheel&&devices().find(p=>p.id===config.wheel.id);
    const lost=!!config.wheel&&wasWheel&&!pad;
    wasWheel=!!pad;
    if(!pad||paused){reset=true;return lost?{lost}:null;}
    if(id!==pad.id){id=pad.id;reset=true;}
    const state=readWheel(pad,config.wheel,config.dead);
    if(reset){
      if(Math.abs(state.steer)+state.gas+state.brake>.04)return {waiting:true};
      reset=false;
    }
    return state;
  }
  function haptics(config,drive,enabled) {
    if(!enabled||!config.vibration||busy||performance.now()-last<85)return;
    const p=drive.power;
    const strength=config.vibration*Math.min(1,p.shock*.9+drive.surface.rough*.34+
      p.slip*.43+Math.abs(p.ax)*.019+drive.engine.shift*.58);
    if(strength<.035)return;
    const pad=devices().find(p=>config.wheel?p.id===config.wheel.id:p.mapping==='standard');
    const motor=pad?.vibrationActuator;
    if(!motor?.playEffect)return;
    last=performance.now();
    busy=true;
    try {
      Promise.resolve(motor.playEffect('dual-rumble',{duration:80,startDelay:0,
        strongMagnitude:strength,weakMagnitude:Math.min(1,strength*.65+drive.surface.gravel*strength)}))
        .catch(()=>{}).finally(()=>{busy=false;});
    } catch { busy=false; }
  }
  window.addEventListener('blur',()=>{reset=true;armed=false;});
  window.addEventListener('focus',()=>{reset=true;armed=true;});
  armed=true;
  return {poll:(cfg,paused)=>poll(cfg,paused||!armed),haptics:(cfg,d,active)=>haptics(cfg,d,active&&armed)};
}

export function wheelSetup(box,config,save){
  const list=devices();
  const steps=['回正方向盘，松开踏板','方向盘打到最左并保持','方向盘打到最右并保持','回正，仅踩满油门','松开油门，仅踩满刹车'];
  const frames=[];
  box.innerHTML='<h3>方向盘与踏板</h3><p></p><select aria-label="选择设备"></select><div class="v4row"><button id="sample-axis"></button><button id="forget-axis">使用普通手柄</button><button id="scan-axis">刷新设备</button></div><output></output>';
  const select=box.querySelector('select'),info=box.querySelector('p'),take=box.querySelector('#sample-axis'),out=box.querySelector('output');
  for(const pad of list)select.add(new Option(pad.id,pad.index));
  select.hidden=take.hidden=!list.length;
  info.textContent=config.wheel?'已校准 · '+config.wheel.id:list.length?'请按顺序保持各位置，再点击采样。':'按一下设备按键并刷新。浏览器需能识别手柄或方向盘。';
  const again=()=>{box.refresh=wheelSetup(box,config,save);};
  box.querySelector('#scan-axis').onclick=again;
  box.querySelector('#forget-axis').onclick=()=>{config.wheel=null;save();again();};
  take.textContent='1 / 5　'+steps[0];
  take.onclick=()=>{
    const pad=devices().find(p=>p.index===Number(select.value));
    if(!pad){out.textContent='设备已断开，请刷新';return;}
    select.disabled=true;frames.push(values(pad));
    if(frames.length<steps.length){take.textContent=(frames.length+1)+' / 5　'+steps[frames.length];return;}
    try{
      config.wheel={id:pad.id,...calibrate(frames)};
      save();again();
    }catch(error){again();box.querySelector('output').textContent=error.message;}
  };
  return ()=>{
    if(!config.wheel||frames.length||!out.isConnected)return;
    const pad=devices().find(p=>p.id===config.wheel.id);
    if(!pad){out.textContent='已断开';return;}
    const s=readWheel(pad,config.wheel,config.dead);
    out.textContent='转向 '+Math.round(s.steer*100)+' %　油门 '+Math.round(s.gas*100)+' %　刹车 '+Math.round(s.brake*100)+' %';
  };
}
