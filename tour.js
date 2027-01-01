import {route,routes,stages,stageAt,LENGTH} from './route.js';
import {sites,nearSite} from './outposts.js';
import {modes} from './powertrain.js';
import {wheelSetup} from './controls.js';

const capacity=65;
const number=(v,min,max,def)=>Number.isFinite(v)&&v>=min&&v<=max?v:def;
const km=s=>(route.distanceAt(Math.max(0,Math.min(s,LENGTH)))/1000).toFixed(1);
const order=routes.indexOf(route);
const next=routes[(order+1)%routes.length];
const tabs=['长途旅行','驾驶调校','外设','旅行日志','车辆与声音','相册与存档'];
const styles={comfort:'舒适巡航',tour:'深度观光',explore:'越野探索'};
const defaults={steering:1,damping:1,brakes:1,dead:.05,vibration:.55,seatHeight:0,seatSlide:0,motor:.8,world:.75,voice:1};
const ranges={steering:['转向响应',.7,1.45],damping:['悬挂阻尼',.65,1.45],brakes:['制动力',.7,1.25],
  seatHeight:['座椅高度',-.07,.07],seatSlide:['座椅前后',-.09,.09],
  motor:['动力音量',0,1],world:['环境音量',0,1],voice:['导览音量',0,1],
  dead:['轴死区',0,.3],vibration:['手柄震动',0,1]};
function terrainProfile(s){
  const data=Array.from({length:161},(_,i)=>route.path?route.altitude(route.station(i/160*route.total)):route.roadY(i/160*LENGTH));
  const low=Math.min(...data),span=Math.max(...data)-low||1;
  const xy=i=>[i*4,86-(data[i]-low)/span*67];
  const path='M'+data.map((_,i)=>xy(i).join(',')).join('L');
  const ratio=d=>route.path?route.distanceAt(d)/route.total:d/LENGTH;
  const pos=Math.round(160*Math.min(1,Math.max(0,ratio(s))));
  const [x,y]=xy(pos);
  return `<svg class="transect" viewBox="-8 0 656 100" role="img" aria-label="当前路段海拔剖面及三个停靠点">
    <defs><linearGradient id="ridgeFill" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#86c5bd" stop-opacity=".4"/><stop offset="1" stop-color="#86c5bd" stop-opacity="0"/></linearGradient></defs>
    <path d="${path}V99H0Z" fill="url(#ridgeFill)" stroke="none"/><path d="${path}" stroke="#8abbb3" stroke-width="1.5"/>
    ${sites.map(a=>{const [sx,sy]=xy(Math.round(ratio(a.s)*160));return `<path d="M${sx} 8V96" stroke="#fff3" stroke-dasharray="3 4"/><circle cx="${sx}" cy="${sy}" r="4" fill="#14232a" stroke="#efd9ae" stroke-width="2"/>`}).join('')}
    <path d="M${x} 8V98" stroke="#ffb657"/><circle cx="${x}" cy="${y}" r="6" fill="#ffb657" stroke="#14232a" stroke-width="2"/></svg>`;
}

export function createTour({drive,state,car,journal,settings,save,close,toast,navigate,rest,depart,refresh,walk,film,album}){
  const dialog=document.querySelector('#tour');
  const content=dialog.querySelector('article');
  const $=selector=>dialog.querySelector(selector);
  const p=drive.power;
  const cfg=journal.tour;
  const wheel=cfg.wheel;
  if(!wheel||typeof wheel.id!=='string'||!['turn','gas','brake'].every(k=>Array.isArray(wheel[k]) &&
    wheel[k].length===(k==='turn'?4:3) && wheel[k].every(Number.isFinite)))cfg.wheel=null;
  for(const [key,[,lo,hi]] of Object.entries(ranges))cfg[key]=number(cfg[key],lo,hi,defaults[key]);
  cfg.abs=cfg.abs!==false;cfg.esp=cfg.esp!==false;cfg.diff=cfg.diff===true;
  cfg.style=Object.hasOwn(styles,cfg.style)?cfg.style:'comfort';
  cfg.log=Array.isArray(cfg.log)?cfg.log.filter(e=>typeof e==='string').slice(0,120):[];
  cfg.meters=number(cfg.meters,0,1e10,0);
  cfg.fuel=number(cfg.fuel,0,capacity,capacity);
  cfg.legs=route.highlight?0:number(cfg.legs,0,2,0);
  cfg.roam=cfg.roam===true;
  cfg.hdc=cfg.hdc===true;
  p.mode=Object.hasOwn(modes,cfg.mode)?cfg.mode:'road';
  p.tune=cfg;p.descent=cfg.hdc;drive.explore=cfg.roam;
  p.locked=cfg.fuel===0;
  let page=0,countdown=0,resume=null,stop=null,previous=-1;
  const here=()=>nearSite(drive,drive.lateral??car.position.x);
  function log(message){
    cfg.log.unshift([drive.sky.clock,route.title,km(drive.s)+' km',message].join(' · '));
    cfg.log.length=Math.min(120,cfg.log.length);
    save();
  }
  function mode(value){
    if(value==='hdc'){p.descent=cfg.hdc=!p.descent;}
    else{
      if(!Object.hasOwn(modes,value))return;
      if((value==='low'||p.mode==='low') && value!==p.mode && Math.abs(drive.speed)>.35){
        const hint='请停稳后切换低速四驱';
        if(dialog.open)$('#tour-message').textContent=hint;
        else toast(hint);
        return;
      }
      cfg.mode=p.mode=value;
      drive.engine.shift=.16;
    }
    save();
    if(dialog.open)show(1);
    else toast(value==='hdc'?'陡坡缓降 · '+(p.descent?'开启':'关闭'):modes[p.mode].name+'模式');
  }
  function show(n=0){
    page=n;
    const site=here(),station=site?.station,stopped=Math.abs(drive.speed)<.08;
    const s=drive.s;
    $('#tour-message').textContent=journal.stored?'':'临时行程 · 此浏览器未保存进度';
    $('#travel-position').textContent=route.title+'　/　'+stages[stageAt(s)].name;
    $('#travel-fuel').textContent=cfg.fuel.toFixed(1)+' L　·　'+km(s)+' / '+km(LENGTH)+' km';
    $('#travel-tabs').innerHTML=tabs.map((t,i)=>`<button data-section="${i}" aria-pressed="${page===i}">${t}</button>`).join('');
    function buttons(obj,attr,value){
      return Object.entries(obj).map(([k,v])=>`<button data-${attr}="${k}" aria-pressed="${k===value}">${v.name||v}</button>`).join('');
    }
    if(n===0){
      content.innerHTML=`<div class="v4row belt"><b>${cfg.legs?'跨图连驾 · 后续 '+cfg.legs+' 站':'单程 · '+km(LENGTH)+' km'}</b>
        <button id="link-roads" ${route.highlight?'hidden':''} aria-pressed="${!!cfg.legs}">${cfg.legs?'取消连驾':'连驾三条路线'}</button>
        <button id="roam" aria-pressed="${cfg.roam}">离路探索 ${cfg.roam?'开':'关'}</button></div>
        <p>${route.highlight?route.description+'　·　'+(route.path?(route.original?'原长驾驶':'精华驾驶'):'20 公里终点停车'): [0,1,2].slice(0,cfg.legs?1+cfg.legs:3).map(i=>routes[(i+order)%routes.length].title).join('　→　')+'　·　分段加载'}</p>
        ${terrainProfile(s)}
        <div class="stations">${sites.map(a=>{
          const passed=drive.branch?s<a.spur.start||s>a.s-18:s>a.spur.start-12;
          return `<section><small>${a.station?'加油站':'露营地'}　/　${km(a.s)} km</small><h3>${a.name}</h3>
          <button data-go="${a.index}">${site===a?'已到达':passed?'从入口前出发':'自动驶入 →'}</button></section>`;
        }).join('')}</div>
        <div class="v4row service">
          <button id="film-mode">纯享观景</button>
          <button id="walk-out" ${stopped?'':'disabled'}>下车探索</button>
          <button id="stamp" ${stopped?'':'disabled'}>停车打卡</button>
          <button id="rest" ${stopped&&site&&!station?'':'disabled'}>露营至清晨</button>
          <button id="refuel" ${stopped&&(station||p.locked)?'':'disabled'}>${p.locked&&!station?'应急补给 5 L':'加满油'}</button>
        </div><p>${site?'停稳后可打卡、'+(station?'加油':'露营')+'。':'选择驿站后自动驶入停车。错过入口可从入口前重新出发。'} 离路探索放宽道路边界，按 R 回正。</p>`;
      $('#link-roads').onclick=()=>{cfg.legs=cfg.legs?0:2;log(cfg.legs?'开始跨图连驾':'结束跨图连驾');show(0);};
      $('#roam').onclick=()=>{
        cfg.roam=drive.explore=!cfg.roam;
        if(!cfg.roam && drive.offroad)refresh();
        save();show(0);
      };
      for(const b of content.querySelectorAll('[data-go]'))b.onclick=()=>{
        const dest=sites[+b.dataset.go];
        if(site===dest){$('#tour-message').textContent='已在停车区内，请停稳后使用下方服务';return;}
        if(p.locked){$('#tour-message').textContent='请先应急补给';return;}
        close();navigate(dest);
      };
      $('#film-mode').onclick=()=>{close();film();};
      $('#walk-out').onclick=()=>{close();walk();};
      $('#stamp').onclick=()=>{log('打卡 · '+(site?.name??stages[stageAt(s)].name));show(3);};
      $('#refuel').onclick=()=>{
        cfg.fuel=station?capacity:5;p.locked=false;log('补给至 '+cfg.fuel+' L');show(0);
        $('#tour-message').textContent='补给完成';
      };
      $('#rest').onclick=()=>{rest();log('露营 · '+site.name+' · 清晨出发');close();toast('清晨 · 按 X 启动或按 O 拍照');};
    }else if(n===1){
      content.innerHTML=`<h3>地形模式</h3><div class="v4row">${buttons(modes,'mode',p.mode)}
        <button id="hdc" aria-pressed="${p.descent}">陡坡缓降</button></div>
        <p>数字 1–6 切换模式，切入或退出低速四驱需停车。按 0 开关缓降。</p>
        <h3>自动驾驶</h3><div class="v4row">${buttons(styles,'style',cfg.style)}</div>
        <p>舒适巡航平顺加速，深度观光会减速并引导副驾视线，越野探索随路况限速。</p>`;
      content.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>mode(b.dataset.mode));
      content.querySelectorAll('[data-style]').forEach(b=>b.onclick=()=>{cfg.style=b.dataset.style;save();show(n)});
      $('#hdc').onclick=()=>mode('hdc');
    }else if(n===2)content.innerHTML='<section id="wheel-setup"></section>';
    else if(n===5)album.panel(content);
    else if(n===4){
      content.innerHTML='<div class="v4row" id="aids"></div><p>低速差速锁在 36 km/h 以下介入。停车后可开启写实车模部件。音乐音量在音符菜单中调节。</p><div class="v4row" id="panels"></div>';
      for(const [key,title] of Object.entries({abs:'ABS',esp:'ESP',diff:'低速差速锁',surround:'360° 环视',hazard:'双闪'})){
        const b=document.createElement('button');b.textContent=title;b.setAttribute('aria-pressed',String(!!cfg[key]));
        b.onclick=()=>{cfg[key]=!cfg[key];save();show(n)};$('#aids').append(b);
      }
      if(car.getObjectByName('driverDoor'))for(const [key,title] of Object.entries({doorL:'主驾门',doorR:'副驾门',roof:'天窗',hatch:'尾门'})){
        const b=document.createElement('button');b.textContent=title;b.disabled=!stopped;
        b.setAttribute('aria-pressed',String(!!drive.panels[key]));
        b.onclick=()=>{drive.panels[key]=!drive.panels[key];show(n)};
        $('#panels').append(b);
      }
    }
    else{
      content.innerHTML=`<div class="v4row belt"><h3>累计行驶　${(cfg.meters/1000).toFixed(2)} km</h3><button id="export-log">导出日志</button></div><ol></ol>`;
      for(const line of cfg.log.length?cfg.log:['停车打卡、露营、加油、途经路段和抵达记录会显示在这里。']){
        const li=document.createElement('li');li.textContent=line;content.querySelector('ol').append(li);
      }
      $('#export-log').onclick=()=>{
        const a=document.createElement('a');
        a.href=URL.createObjectURL(new Blob(['\ufeff'+cfg.log.join('\n')],{type:'text/plain;charset=utf-8'}));
        a.download='高原旅行日志.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      };
    }
    if(n===1||n===2||n===4){
      const section=k=>['dead','vibration'].includes(k)?2:['steering','brakes','damping'].includes(k)?1:4;
      for(const [key,[label,lo,hi]] of Object.entries(ranges)){
        if(n!==section(key))continue;
        const row=document.createElement('label');
        row.innerHTML=`${label}<input type="range" min="${lo}" max="${hi}" step=".01" value="${cfg[key]}"><output></output>`;
        const input=row.querySelector('input');
        (input.oninput=()=>{cfg[key]=+input.value;row.lastChild.textContent=Math.round(cfg[key]*100)+(key.startsWith('seat')?' cm':'%');})();
        input.onchange=save;content.append(row);
      }
      const reset=document.createElement('button');reset.textContent='恢复本页默认数值';
      reset.onclick=()=>{for(const k of Object.keys(defaults))if(n===section(k))cfg[k]=defaults[k];save();show(n);};
      content.append(reset);
      if(n===2){
        const box=$('#wheel-setup');
        box.refresh=wheelSetup(box,cfg,save);
        content.insertAdjacentHTML('beforeend','<p>设备需支持浏览器 Gamepad 输入。震动仅用于支持双马达的设备，校准后先松踏板并回正。方向盘倒车请用 S。</p>');
      }
    }
    content.scrollTop=0;
  }
  $('#travel-tabs').onclick=e=>{if(e.target.dataset.section)show(+e.target.dataset.section);};
  $('#tour-close').onclick=close;
  dialog.oncancel=e=>{e.preventDefault();close();};
  const btn=document.querySelector('#next-road');
  function link(){
    if(!state.finished || btn.disabled)return;
    btn.disabled=true;
    countdown=0;
    const target=new URL(location.href);
    for(const [key,value] of Object.entries(settings))target.searchParams.set(key,value);
    target.searchParams.set('route',next.id);
    if(cfg.legs)cfg.legs--;
    save();
    const transfer={to:next.id,world:drive.elapsed,seat:resume,target:state.target,muted:state.muted,
      cockpit:state.cockpit,hidden:state.hidden,stamp:Date.now()};
    try{
      sessionStorage.setItem(journal.key+'.passage',JSON.stringify(transfer));
      target.searchParams.set('passage','1');
    }catch{target.searchParams.set('passage','start');}
    location.assign(target.href);
  }
  btn.onclick=link;
  const cancel=document.querySelector('#cancel-link');
  cancel.onclick=()=>{cfg.legs=0;countdown=0;cancel.hidden=true;btn.textContent='下一程 · '+next.title;save();};
  function arrival(){
    const url=new URL(location.href);
    if(!url.searchParams.has('passage'))return false;
    url.searchParams.delete('passage');
    try{history.replaceState(null,'',url.href);}catch{}
    let msg;
    try{
      const k=journal.key+'.passage';
      msg=JSON.parse(sessionStorage.getItem(k));sessionStorage.removeItem(k);
    }catch{}
    if(msg?.to!==route.id||!Number.isFinite(msg.stamp)||Math.abs(Date.now()-msg.stamp)>120000)msg={};
    state.target=number(msg.target,10,100,60);state.muted=!!msg.muted;state.hidden=!!msg.hidden;
    depart(number(msg.world,0,1e10,0),msg.seat,!!msg.cockpit);
    log('接续旅程');return true;
  }
  function finish(){
    btn.disabled=false;
    resume=state.autopilot?(state.passenger?'passenger':'driver'):null;
    countdown=cfg.legs?6:0;
    cancel.hidden=!countdown;
    btn.textContent='下一程 · '+next.title;
    log('抵达 · '+route.goal);
  }
  function tick(dt){
    cfg.meters+=Math.abs(drive.speed)*dt;
    cfg.fuel=Math.max(0,cfg.fuel-p.liters);
    if(!cfg.fuel&&!p.locked){p.locked=true;state.cruise=false;toast('燃油耗尽 · 停车后打开旅途补给');}
    const stage=stageAt(drive.s);
    if(stage!==previous){if(previous>=0)log('途经 · '+stages[stage].name);previous=stage;}
    const site=here();
    if(site&&site!==stop&&Math.abs(drive.speed)<.08){
      stop=site;log('停车 · '+site.name);
      toast(site.name+' · 打开旅途 '+(site.station?'加油':'露营'));
    }else if(!site)stop=null;
  }
  function update(dt,paused){
    if(dialog.open && page===2)$('#wheel-setup')?.refresh?.();
    if(countdown && state.finished && !paused){
      countdown=Math.max(0,countdown-dt);
      btn.textContent='下一程 · '+next.title+'　'+Math.ceil(countdown)+' s';
      if(!countdown)link();
    }
  }
  return {cfg,mode,log,tick,update,finish,arrival,open(){show();dialog.showModal();},close(){dialog.close();},
    reset(){stop=null;previous=-1;countdown=0;}};
}
