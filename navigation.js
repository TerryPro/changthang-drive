import { route, stages, stageAt, LENGTH, roadX, roadY, spurs, spurX } from './route.js';

import {bindPanorama} from './panorama.js';
import {panoramaGrid} from './relief.js';

const $ = id => document.getElementById(id);
const km = s => (route.distanceAt(s) / 1000).toFixed(2) + ' km';
const altitude = s => Math.round(route.baseAltitude + roadY(s));
const pad = n => String(n).padStart(2,'0');

export function createNavigation(journal, jump) {
  const panorama=bindPanorama(journal,jump,panoramaGrid);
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
  $('elevations').textContent = '海拔  ' + Math.min(...heights) + ' – ' + Math.max(...heights) + ' m';
  function showMap(s) {
    const stats = journal.stats;
    $('here').textContent = '当前位置  ' + km(s) + '  ·  ' + altitude(s) + ' m';
    if(route.track){
      const i=Math.max(0,Math.min(route.track.length-1,Math.round(route.distanceAt(s)/100)));
      const [lon,lat]=route.track[i];
      $('here').textContent+=' · 参考 '+lat.toFixed(3)+'°N '+lon.toFixed(3)+'°E';
      $('destination').textContent=route.goal+'  /  地理改编 · © OpenStreetMap 贡献者';
    }
    $('odometer').textContent = (stats.meters/1000).toFixed(2) + ' km';
    $('peak').textContent = stats.peak ? stats.peak + ' m' : '—';
    const t = Math.floor(stats.seconds);
    $('moving-time').textContent = [Math.floor(t/3600), Math.floor(t/60)%60, t%60].map(pad).join(':');
    $('discovered').textContent = (stats.progress * 100).toFixed(1) + '%';
    $('stored').textContent = journal.stored ? '本路线 · 已保存到此浏览器' : '本路线 · 仅本次有效';
    buttons.forEach((b,i) => b.setAttribute('aria-current', String(stageAt(s) === i)));
  }

  // 小地图保持车头朝上，实际道路和车辆使用同一尺度。只在位置或朝向变化时重画。
  let prevS = -Infinity, prevX = 0, prevAngle = 0;
  function mini(s, carX, heading) {
    if (Math.abs(prevS-s)<0.4 && Math.abs(prevX-carX)<0.25 && Math.abs(prevAngle-heading)<0.004) return;
    prevS = s; prevX = carX; prevAngle = heading;
    g.clearRect(0,0,320,224);
    g.save();
    g.translate(160,152);
    g.rotate(-heading);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const spur of spurs) {
      if (s < spur.start-280 || s > spur.end+280) continue;
      g.beginPath();
      for (let p=spur.start; p<=spur.end; p+=3) g.lineTo(spurX(p)-carX,s-p);
      g.lineWidth = 7; g.strokeStyle = '#75e1cb'; g.stroke();
    }
    g.beginPath();
    const start = Math.max(0,s-280), end = Math.min(LENGTH,s+280);
    for (let p=start; p<end; p+=4) g.lineTo(roadX(p)-carX,s-p);
    g.lineTo(roadX(end)-carX,s-end);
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
      $('atlas').scrollTop=0;showMap(s);panorama(s,state.branch);
    }
    if (overlay || state.hidden) return;
    mini(s, state.x, state.heading);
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
