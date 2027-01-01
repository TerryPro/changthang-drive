import {Capacitor,registerPlugin} from '@capacitor/core';

const native=Capacitor.isPluginAvailable('RoadControls')?registerPlugin('RoadControls'):null;
const clamp=x=>Math.max(-1,Math.min(1,x));

export function installMobile({action,state,settings,canvas,view,drag,toast}){
  const $=id=>document.getElementById(id);
  const touch=$('touch'), arrows=touch.querySelector('.steer');
  $('ui').classList.add('is-touch');
  const wheel=document.createElement('button');
  wheel.id='thumb-wheel';
  wheel.setAttribute('aria-label','虚拟方向盘，左右滑动转向');
  wheel.innerHTML=`<svg viewBox="-50 -50 100 100" aria-hidden="true">
    <circle r="44" stroke="#14222e" stroke-width="11"/>
    <circle r="47.5" stroke-width="1.5"/>
    <circle r="40" stroke-width="1" opacity=".55"/>
    <path d="M-42 -7L-13 -4M42 -7L13 -4M-4 13L-8 42M4 13L8 42" stroke-width="7" stroke="#93a5ae"/>
    <circle r="15" stroke-width="2" fill="#172531"/>
    <path d="M-8 4L-3 -4L0 -1L4 -7L10 4Z" stroke-width="1.8" stroke="#ffd194"/>
    <path d="M-4 -44H4" stroke="#ffbb64" stroke-width="8" stroke-linecap="butt"/>
  </svg>`;
  const level=document.createElement('button');
  level.id='tilt-zero';
  level.innerHTML='<span><i></i></span>校准转向';
  wheel.hidden=level.hidden=true;
  touch.append(wheel,level);
  let pointer=null, start=0, span=1, steering=0, mode, zero=0, raw=0, heard=0;
  let sensor=false, failed=false, lastPulse=0, wasRough=false, missingFrames=0;
  const setWheel=x=>{
    steering=clamp(x);
    wheel.firstElementChild.style.transform='rotate('+(steering*118)+'deg)';
  };
  function reset(){
    pointer=null;
    wheel.classList.remove('turning');
    setWheel(0);
    fingers.clear();
  }
  function pulse(){
    if(!native||settings.haptics!=='on'||performance.now()-lastPulse<350)return;
    lastPulse=performance.now();
    native.pulse().catch(()=>{});
  }
  wheel.onpointerdown=e=>{
    if(pointer!==null)return;
    e.preventDefault();
    pointer=e.pointerId;
    wheel.setPointerCapture(pointer);
    start=e.clientX;
    span=wheel.offsetWidth*.54;
    wheel.classList.add('turning');
  };
  wheel.onpointermove=e=>{
    if(e.pointerId!==pointer)return;
    const x=clamp((e.clientX-start)/span);
    setWheel(x*(.55+.45*Math.abs(x)));
  };
  for(const event of ['pointercancel','lostpointercapture','pointerup'])
    wheel.addEventListener(event,e=>{if(e.pointerId===pointer)reset()});
  window.addEventListener('blur',reset);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()});

  const unavailable=()=>{
    failed=true;
    toast('未收到重力感应信号，已切换方向按键');
  };
  native?.addListener('steering',({x})=>{
    if(!sensor||!Number.isFinite(x))return;
    raw=x;heard=performance.now();missingFrames=0;
  }).catch(unavailable);
  level.onclick=()=>{
    zero=raw;
    pulse();
    toast('已将当前角度设为直行');
  };
  function enableTilt(enabled){
    if(enabled===sensor)return;
    sensor=enabled;
    if(enabled){heard=0;raw=zero;missingFrames=0}
    else level.querySelector('i').style.transform='';
    native?.tilt({enabled}).then(({available})=>{
      if(enabled&&sensor&&!available)unavailable();
    }).catch(()=>{if(enabled)unavailable()});
  }

  // The scrollable route sheet is several screens tall in landscape.
  const sheet=$('routes-title').parentElement;
  const toolbar=document.createElement('nav');
  toolbar.id='phone-tabs';
  toolbar.setAttribute('aria-label','行程设置快捷操作');
  toolbar.innerHTML='<button>路线</button><button>车辆与画面</button><button>操控</button><button data-action="routes">完成</button>';
  $('routes-title').after(toolbar);
  const shortcuts=[null,$('choices'),$('choices').querySelector('[data-steering]').parentElement];
  shortcuts.forEach((target,i)=>{
    toolbar.children[i].onclick=()=>{
      sheet.scrollTop=target?target.getBoundingClientRect().top-sheet.getBoundingClientRect().top+sheet.scrollTop-toolbar.offsetHeight-10:0;
    };
  });

  // A pinch over the world never steals either thumb from the pedals.
  const fingers=new Map();
  const distance=()=>{
    const [a,b]=fingers.values();
    return Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY);
  };
  let initial=1;
  canvas.addEventListener('pointerdown',e=>{
    if(e.pointerType!=='touch'||state.cockpit||state.photo||fingers.size>=2)return;
    fingers.set(e.pointerId,e);
    if(fingers.size!==2)return;
    drag.id=null;
    initial=Math.max(12,distance())*view.zoom;
    canvas.setPointerCapture(e.pointerId);
    e.stopImmediatePropagation();
  },true);
  canvas.addEventListener('pointermove',e=>{
    if(!fingers.has(e.pointerId))return;
    fingers.set(e.pointerId,e);
    if(fingers.size===2)view.zoom=Math.max(.65,Math.min(1.9,initial/Math.max(12,distance())));
  },true);
  for(const event of ['pointerup','pointercancel','lostpointercapture'])
    canvas.addEventListener(event,e=>fingers.delete(e.pointerId),true);

  window.addEventListener('driveback',event=>{
    if(!state.ready)return;
    event.preventDefault();
    if(!$('music-panel').hidden){action('music');return}
    if(!$('help').hidden){$('help-toggle').click();return}
    for(const [key,name] of [['walking','walk'],['touring','tour'],['photo','photo'],['atlas','atlas'],
      ['choosing','routes'],['finished','home'],['hidden','hud']]){
      if(state[key]){action(name);return}
    }
    action('pause');
  });

  function sample(active,drive){
    if(settings.steering!=='tilt')failed=false;
    const wanted=settings.steering==='tilt'&&failed?'buttons':settings.steering;
    if(mode!==wanted){
      reset();
      mode=wanted;
      arrows.hidden=mode!=='buttons';
      wheel.hidden=mode!=='wheel';
      level.hidden=mode!=='tilt';
    }
    if(!active||document.hidden||state.film){
      if(pointer!==null)reset();
      enableTilt(false);
      return 0;
    }
    const rough=Math.abs(drive.motion.bounce)>.44&&Math.abs(drive.speed)>3;
    if(rough&&!wasRough)pulse();
    wasRough=rough;
    // Tilt alone must never cancel the automatic passenger tour.
    enableTilt(mode==='tilt'&&!state.autopilot);
    if(!sensor)return steering;
    // Shader compilation can block the first animation frame for several
    // seconds. Wait for consecutive missed samples, not a single slow frame.
    if(!native){unavailable();return 0}
    if(!heard||performance.now()-heard>350){
      if(++missingFrames>75)unavailable();
      return 0;
    }
    const x=raw-zero;
    const steer=Math.sign(x)*Math.min(1,Math.max(0,Math.abs(x)-.044)/.43);
    level.querySelector('i').style.transform='translateX('+(steer*29)+'px)';
    return steer;
  }
  return {sample,reset};
}
