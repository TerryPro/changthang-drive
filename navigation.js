import { route, stages, stageAt, LENGTH, roadX, roadY, spurs, spurX } from './route.js';

const $ = id => document.getElementById(id);
const km = s => (route.distanceAt(s) / 1000).toFixed(2) + ' km';
const altitude = s => Math.round(route.baseAltitude + roadY(s));
const pad = n => String(n).padStart(2,'0');

export function createNavigation(journal, jump) {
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

  // 两条曲线共用实测里程轴，平面路线以起点在左，终点在右绘制。
  const samples = Array.from({ length: 1001 }, (_, i) => LENGTH * i / 1000);
  const x = s => 20 + 760 * route.distanceAt(s) / route.distanceAt(LENGTH);
  function scale(sample, a, b) {
    const values = samples.map(sample);
    const low = Math.min(...values), high = Math.max(...values);
    return s => a + (b-a) * (sample(s)-low) / Math.max(1,high-low);
  }
  const y = scale(roadX, 15, 101), h = scale(roadY, 168, 124);
  const path = f => 'M' + samples.map(s => x(s).toFixed(1) + ',' + f(s).toFixed(1)).join(' ');
  const heights = samples.map(altitude);
  $('elevations').textContent = '海拔  ' + Math.min(...heights) + ' – ' + Math.max(...heights) + ' m';
  $('profile').innerHTML = `
    <defs><linearGradient id="elev-fill" x2="0" y2="1">
      <stop stop-color="#86dbc9" stop-opacity=".45"/><stop offset="1" stop-color="#86dbc9" stop-opacity="0"/>
    </linearGradient></defs>
    <path d="${path(h)} V180 H20 Z" fill="url(#elev-fill)" stroke="none"/>
    <path d="${path(h)}" stroke="#8ed3c6" stroke-width="2"/>
    <path d="${path(y)}" stroke="#eac697" stroke-width="2.6"/>
    ${stages.map(({s},i) => `
      <path d="M${x(s)} 2V176" stroke="#ffffff35" stroke-dasharray="2 5"/>
      <circle cx="${x(s)}" cy="${y(s)}" r="12" fill="#152832" stroke="#edba76"/>
      <text x="${x(s)}" y="${y(s)+5}" fill="white" stroke="none" text-anchor="middle" font-size="15">${i+1}</text>`).join('')}
    ${spurs.map(b => {
      const s = (b.start+b.end)/2;
      return '<circle cx="'+x(s)+'" cy="'+y(s)+'" r="5" fill="#72f4db" stroke="#183b44"/>';
    }).join('')}
    <circle cx="780" cy="${y(LENGTH)}" r="6" fill="#edba76"/>
    <g id="cursor"><path d="M0 0V180" stroke="#fff" stroke-opacity=".6"/>
      <circle r="16" fill="none" stroke="white" stroke-width="2"/>
      <circle r="5" fill="white"/></g>`;
  function showMap(s) {
    const stats = journal.stats;
    $('here').textContent = '当前位置  ' + km(s) + '  ·  ' + altitude(s) + ' m';
    if(route.track){
      const i=Math.max(0,Math.min(route.track.length-1,Math.round(route.distanceAt(s)/100)));
      const [lon,lat]=route.track[i];
      $('here').textContent+=' · 参考 '+lat.toFixed(3)+'°N '+lon.toFixed(3)+'°E';
      $('destination').textContent=route.goal+'  /  地理改编 · © OpenStreetMap 贡献者';
    }
    $('cursor').setAttribute('transform', 'translate(' + x(s) + ' 0)');
    const [marker, dot] = $('cursor').querySelectorAll('circle');
    marker.setAttribute('cy', y(s));
    dot.setAttribute('cy', h(s));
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
    if (overlay === 'atlas' && changed) showMap(s);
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
