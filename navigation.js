import { route, stages, stageAt, LENGTH, roadX, roadY, spurs, spurX } from './route.js';

import {bindPanorama,createDrivingMap,drivingMapScale,imageName} from './panorama.js';
import assets from 'game-assets';

const $ = id => document.getElementById(id);
const km = s => (route.distanceAt(s) / 1000).toFixed(2) + ' km';
const altitude = s => Math.round(route.altitude?.(s)??route.baseAltitude + roadY(s));
const pad = n => String(n).padStart(2,'0');

// This is a HUD preference, never a game action: driving, cruise and the
// autopilot continue while the switch or zoom controls have focus.
function bindSideMap(journal){
  const panel=$('side-map'),toggle=$('btn-side-map');
  const plus=$('side-plus'),minus=$('side-minus'),mode=$('side-mode');
  const scale=panel.querySelector('.map-scale'),status=panel.querySelector('.side-load');
  const levels=[1,2.5,5,8];
  const key=journal.key+'.sideMap';
  let enabled=false,level=2,follow=2;
  try{
    const pref=JSON.parse(localStorage.getItem(key));
    enabled=pref?.enabled===true;
    if(Number.isInteger(pref?.level)&&levels[pref.level])level=pref.level;
  }catch{ /* Storage may be unavailable on file URLs. */ }
  let draw,loading=false,active=false,station=0,heading=0,last=-Infinity,lastStation=-Infinity;
  function paint(){
    if(!enabled||!active||!draw)return;
    // Transfer the steering angle relative to the local road tangent to
    // the reference route, including U-turns and the legacy alignments.
    const tangent=route.path?route.path.heading(station):Math.atan2(roadX(station+2)-roadX(station-2),4);
    draw(station,heading-tangent,levels[level]);
    last=performance.now();lastStation=station;
  }
  async function load(){
    if(loading||draw)return;
    loading=true;status.hidden=false;status.textContent='加载卫星图…';
    try{
      draw=await createDrivingMap(assets[imageName],panel.querySelector('canvas'));
      status.hidden=true;
      paint();
    }catch{
      status.textContent='卫星图加载失败，请重新打开';
    }finally{loading=false}
  }
  function sync(save=true){
    toggle.setAttribute('aria-checked',String(enabled));
    panel.hidden=!enabled;
    if(level)follow=level;
    mode.textContent=level?'全程':'跟随';
    mode.title=level?'查看整条路线':'回到车辆位置';
    minus.disabled=level===0;
    plus.disabled=level===levels.length-1;
    const bar=drivingMapScale(levels[level]);
    scale.textContent=bar.label;
    scale.style.width=bar.percent+'%';
    if(enabled){load();paint();}
    if(save)try{localStorage.setItem(key,JSON.stringify({enabled,level}))}catch{}
  }
  toggle.onclick=()=>{enabled=!enabled;sync()};
  plus.onclick=()=>{level++;sync()};
  minus.onclick=()=>{level--;sync()};
  mode.onclick=()=>{level=level?0:follow;sync()};
  sync(false);
  return (s,state,overlay)=>{
    active=!overlay&&!state.hidden;
    if(!active)return;
    station=s;heading=state.heading;
    if(!enabled||!draw)return;
    if(performance.now()-last<100&&Math.abs(s-lastStation)<20)return;
    paint();
  };
}

export function createNavigation(journal, jump) {
  const sideMap=bindSideMap(journal);
  const panorama=bindPanorama(journal,jump,assets);
  const g = $('mini').querySelector('canvas').getContext('2d');
  const cruise = document.querySelector('[data-action="cruise"]');
  const target = cruise.querySelector('b');
  const mode = cruise.querySelector('span');
  const auto = document.querySelector('[data-action="autopilot"]');
  const autoLabel = auto.querySelector('span');
  const driver = document.querySelector('[data-action="driver"]');
  const passenger = document.querySelector('[data-action="passenger"]');
  const drone = document.querySelector('.aerial');
  const buttons = stages.map(({ s, name, surface }, i) => {
    const b = document.createElement('button');
    b.innerHTML = '<b>' + pad(i+1) + '</b><span>' + name + '<small>' + km(s) + ' · ' + surface + '</small></span>';
    b.onclick = () => jump(s);
    $('segments').append(b);
    return b;
  });
  for (const b of spurs) {
    const button = document.createElement('button');
    button.textContent = (b.side<0 ? '↖ ' : '↗ ') + b.name + '  ·  ' + km(b.start);
    button.title = '从岔路口前 65 米出发';
    button.onclick = () => jump(b.start-65);
    $('spurs').append(button);
  }
  $('atlas-title').textContent = route.title;
  $('journey-label').textContent = route.subtitle;
  $('destination').textContent = route.goal + '  /  ' + km(LENGTH);

  const heights=Array.from({length:1001},(_,i)=>altitude(i/1000*LENGTH));
  $('elevations').textContent = (route.path?'参考海拔  ':'海拔  ') + Math.min(...heights) + ' – ' + Math.max(...heights) + ' m';
  function showMap(s) {
    const stats = journal.stats;
    $('here').textContent = '当前位置  ' + km(s) + '  ·  ' + altitude(s) + ' m';
    $('destination').textContent=route.path?route.goal+'　·　全程 '+route.total/1000+' km':'游戏终点　'+route.goal;
    $('odometer').textContent = (stats.meters/1000).toFixed(2) + ' km';
    $('peak').textContent = stats.peak ? stats.peak + ' m' : '—';
    const t = Math.floor(stats.seconds);
    $('moving-time').textContent = [Math.floor(t/3600), Math.floor(t/60)%60, t%60].map(pad).join(':');
    $('discovered').textContent = (stats.progress * 100).toFixed(1) + '%';
    $('stored').textContent = journal.stored ? '本路线 · 已保存到此浏览器' : '本路线 · 仅本次有效';
    buttons.forEach((b,i) => b.setAttribute('aria-current', String(stageAt(s) === i)));
  }

  // 小地图保持车头朝上，实际道路和车辆使用同一尺度。只在位置或朝向变化时重画。
  let etaKey;
  let prevS = -Infinity, prevX = 0, prevAngle = 0;
  function mini(s, carX, heading,lateral) {
    if (Math.abs(prevS-s)<0.4 && Math.abs(prevX-carX)<0.25 && Math.abs(prevAngle-heading)<0.004) return;
    prevS = s; prevX = carX; prevAngle = heading;
    g.clearRect(0,0,320,224);
    g.save();
    g.translate(160,152);
    g.rotate(-heading);
    function project(t,d){
      if(!route.path)return [d-carX,s-t];
      const p=route.path.point(t,d);
      return [p.x-carX,p.z-centerZ];
    }
    const centerZ=route.path?.point(s,lateral).z;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const spur of spurs) {
      if (s < spur.start-280 || s > spur.end+280) continue;
      g.beginPath();
      for (let p=spur.start; p<=spur.end; p+=3) g.lineTo(...project(p,spurX(p)));
      g.lineWidth = 7; g.strokeStyle = '#75e1cb'; g.stroke();
    }
    g.beginPath();
    const start = Math.max(0,s-280), end = Math.min(LENGTH,s+280);
    for (let p=start; p<end; p+=4) g.lineTo(...project(p,roadX(p)));
    g.lineTo(...project(end,roadX(end)));
    for (const [width, color] of [[18,'#0a1723'], [11,'#fff1d6'], [6,'#edaa55']]) {
      g.lineWidth = width; g.strokeStyle = color; g.stroke();
    }
    g.restore();
    g.beginPath();
    g.moveTo(160,130); g.lineTo(176,170); g.lineTo(160,163); g.lineTo(144,170); g.closePath();
    g.lineWidth = 5; g.strokeStyle = '#10202b'; g.stroke();
    g.fillStyle = 'white'; g.fill();
    $('mini-km').textContent = km(s);
  }

  return function update(state, overlay, changed) {
    const s = Math.max(0, Math.min(LENGTH, state.s));
    if (overlay === 'atlas' && changed){
      $('atlas').scrollTop=0;showMap(s);panorama(s);
    }
    sideMap(s,state,overlay);
    if (overlay || state.hidden) return;
    mini(s, state.x, state.heading,state.lateral);
    if(route.path){
      const key=Math.floor(s/40)+'/'+state.target+'/'+state.autopilot;
      if(etaKey!==key){
        etaKey=key;
        const minutes=route.path.eta(s,state.autopilot?state.target:50);
        $('arrival-time').textContent=minutes?'约 '+minutes+' 分钟':'即将抵达';
      }
    }
    if (target.textContent !== String(state.target)) target.textContent = state.target;
    const active = state.autopilot;
    const seated = active && state.cockpit && !state.detail;
    if (auto.getAttribute('aria-pressed') !== String(active)) {
      autoLabel.textContent = active ? '退出自动驾驶' : '自动驾驶';
      mode.textContent = active ? '目标' : '巡航';
      cruise.title = active ? '切换到定速巡航 (T) · 方向手动' : '定速巡航 (T) · 方向手动';
    }
    for (const [button, value] of [[cruise,state.cruise],[drone,!!state.drone],[auto,active],
      [driver,seated && !state.passenger],[passenger,seated && state.passenger]]) {
      if (button.getAttribute('aria-pressed') !== String(value)) button.setAttribute('aria-pressed', value);
    }
  };
}
