import { roadX, roadY, LENGTH, route, routesFor, stages, stageAt, spurs, spurAt, spurX } from './route.js';
import {bookRoutes,createRoutePicker} from './route-picker.js';
import {departureQuery,mobile} from './preferences.js';
import { gearFor } from './dashboard.js';
import { createNavigation } from './navigation.js';

const totalMeters = route.distanceAt(LENGTH);
const MAX_KMH = 140;
const LIMIT_KMH = 100;
const ARC_START = 135; // SVG 角度：0° 指向右，顺时针为正
const ARC_SWEEP = 270;
const PAD_LABELS = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lt: 'LT', rt: 'RT', menu: 'Menu', view: 'View' },
  ps: { a: '×', b: '○', x: '□', y: '△', lt: 'L2', rt: 'R2', menu: 'Options', view: 'Create' },
  shanwan: { a: '×', b: '○', x: '□', y: '△', lt: 'L1/L2', rt: 'R1/R2', menu: 'Start', view: 'Select' },
};
const TOAST_MS = 3200;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const angleOf = (kmh) => ARC_START + (clamp(kmh, 0, MAX_KMH) / MAX_KMH) * ARC_SWEEP;
const altitudeAt = (s) => Math.round(route.altitude?.(s)??route.baseAltitude + roadY(s));

function polar(r, deg) {
  const a = (deg * Math.PI) / 180;
  return `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
}

function arc(r, from, to) {
  return `M${polar(r, from)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${polar(r, to)}`;
}

function buildDial(dial) {
  let svg = `<path class="rail" d="${arc(92, ARC_START, ARC_START + ARC_SWEEP)}"/>`;
  svg += `<path class="limit" d="${arc(95, angleOf(LIMIT_KMH), ARC_START + ARC_SWEEP)}"/>`;
  for (let v = 0; v <= MAX_KMH; v += 2) {
    const major = v % 20 === 0;
    const mid = !major && v % 10 === 0;
    const inner = major ? 77 : mid ? 82 : 86;
    const cls = `tick${major ? ' major' : mid ? ' mid' : ''}${v >= LIMIT_KMH ? ' high' : ''}`;
    svg += `<path class="${cls}" d="M${polar(inner, angleOf(v))}L${polar(90, angleOf(v))}"/>`;
  }
  for (let v = 0; v <= MAX_KMH; v += 20) {
    const [x, y] = polar(61, angleOf(v)).split(' ');
    svg += `<text x="${x}" y="${y}">${v}</text>`;
  }
  svg += `<path class="sweep" pathLength="100" stroke-dasharray="0 100" d="${arc(92, ARC_START, ARC_START + ARC_SWEEP)}"/>`;
  dial.innerHTML = svg;
  return dial.querySelector('.sweep');
}

// 路线朝向与前方弯道。约定 roadX 增大表示向右。
function roadHeading(s, lane = roadX) {
  if(route.path)return route.path.heading(s)+(lane===spurX?Math.atan((lane(s+1)-lane(s-1))*.5):0);
  const a = clamp(s - 4, 0, LENGTH);
  const b = clamp(s + 4, 0, LENGTH);
  return b > a ? Math.atan2(lane(b) - lane(a), b - a) : 0;
}

function nextTurn(s, lane) {
  for (let d = 0; d <= 240 && s + d < LENGTH - 40; d += 10) {
    const delta = roadHeading(s + d + 45,lane) - roadHeading(s + d,lane);
    if (Math.abs(delta) > 0.15) {
      const meters = route.path?d+20:route.distanceAt(s + d + 20) - route.distanceAt(s);
      // 入弯前就检查同向弯心，避免到弯心才提示急弯。
      let sharp = Math.abs(delta) > 0.45;
      for (let i = 10; !sharp && i <= 50 && s + d + i < LENGTH - 40; i += 10) {
        const bend = roadHeading(s + d + i + 45,lane) - roadHeading(s + d + i,lane);
        if (bend * delta <= 0) break;
        sharp = Math.abs(bend) > 0.45;
      }
      return { d: Math.round(meters / 10) * 10, right: delta > 0, sharp };
    }
  }
  return null;
}

function formatTime(seconds) {
  const tenths = Math.round(Math.max(0, seconds) * 10);
  const m = Math.floor(tenths / 600);
  const s = ((tenths % 600) / 10).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

// 每条路线的高度剖面按自身高差缩放，横轴按游戏里程采样。
function routeCard({route:r,alignment}) {
  const length = r.distanceAt(r.length);
  const samples = Array.from({ length: 161 }, (_, i) => r.length * i / 160);
  const heights = samples.map(r.altitude??r.roadY);
  const low = Math.min(...heights), range = Math.max(1, Math.max(...heights) - low);
  const points = samples.map((s, i) =>
    (4 + 252 * r.distanceAt(s) / length).toFixed(1) + ',' + (58 - 48 * (heights[i] - low) / range).toFixed(1));
  const altitude = (s) => Math.round(r.altitude?.(s)??r.baseAltitude + r.roadY(s));
  const card = document.createElement('button');
  card.type = 'button';
  card.dataset.route = r.id;
  card.dataset.family = alignment;
  card.setAttribute('aria-current', String(r === route));
  card.innerHTML = `
    <span class="route-meta">${r.title}<b>${r === route ? '当前路线' : '出发 →'}</b></span>
    <strong>${r.goal}</strong>
    <span>${r.description}</span>
    <svg viewBox="0 0 260 68" aria-hidden="true">
      <path d="M4 12H256 M4 36H256 M4 60H256" stroke="var(--edge)" stroke-dasharray="2 5"/>
      <path d="M${points.join(' L')} V66 H4 Z" fill="currentColor" opacity=".12" stroke="none"/>
      <polyline points="${points.join(' ')}" stroke-width="2"/>
    </svg>
    <span class="route-meta">${altitude(0)} → ${altitude(r.length)} m<b>${(length / 1000).toFixed(2)} km</b></span>`;
  return card;
}

export function createUI(action, input, settings, options, configure, journal, jump) {
  const navigation = createNavigation(journal, jump);
  const $ = (id) => document.getElementById(id);
  const root = $('ui');
  root.dataset.map = route.id;
  const el = Object.fromEntries(
    ['altitude', 'btn-camera', 'btn-sound', 'notice', 'notice-text', 'dial', 'needle', 'speed', 'gear',
      'turn', 'turn-text', 'remain', 'track', 'fill', 'car', 'keys', 'atlas', 'photo', 'restore', 'pause', 'finish', 'routes',
      'help', 'help-toggle', 'finish-alt', 'finish-time', 'finish-speed', 'loader', 'loader-title',
      'loader-text', 'reload', 'pad-keys', 'pad-toast', 'pad-toast-text', 'pad-note'].map((id) => [id, $(id)]),
  );
  const stage = $('stage'), stageName = $('stage-name'), surface = $('surface');
  stage.hidden = false;
  const stops = [...stages.map(({ s }) => route.distanceAt(s) / totalMeters), 1];
  const nodes = stops.map((progress) => {
    const node = document.createElement('i');
    node.className = 'node';
    node.style.left = (progress * 100) + '%';
    el.track.insertBefore(node, el.car);
    return node;
  });
  const hudParts = [...root.querySelectorAll('.hud, .touch, .restore')];
  const sweep = buildDial(el.dial);
  const bar=$('trip-collections'),modes=$('line-family');
  const modeButtons=[...modes.querySelectorAll('[data-alignment]')];
  let mode=route.original?'original':'scenic';
  let cards,current;
  function preview(book,history){
    $('routes-title').textContent=history?'行程设置 · 历史路线库':'行程设置';
    modes.hidden=book!=='survey';
    for(const b of modeButtons)b.setAttribute('aria-pressed',String(b.dataset.alignment===mode));
    $('mode-description').textContent=book==='survey'
      ?mode==='original'?'原长驾驶按实地参考里程行驶。':'精华驾驶保留主要弯道，实际驾驶 20 km，导航显示实地里程。'
      :book==='free'?'精选 7 条风景路线，每条 20 km。':'';
    cards=bookRoutes(book,mode,routesFor).map(routeCard);
    current=cards.find(b=>b.getAttribute('aria-current')==='true');
    $('route-list').replaceChildren(...cards);
  }
  const picker=createRoutePicker(bar,settings.alignment,route.id,departureQuery().get('library')==='1',preview);
  for(const b of modeButtons){
    b.onclick=()=>{
      const next=b.dataset.alignment;
      if(route.path){
        if(next!==mode)configure('alignment',next);
      }else{
        mode=next;
        preview('survey',false);
      }
      b.focus({preventScroll:true});
    };
  }
  const choices=[];
  const selected = {};
  for (const [key, { label, values }] of Object.entries(options)) {
    if(key==='alignment')continue;
    const row = document.createElement('div');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    const title = document.createElement('span');
    title.textContent = label;
    row.append(title);
    const buttons = Object.entries(values).map(([value, text]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset[key] = value;
      button.textContent = text;
      button.setAttribute('aria-pressed', String(settings[key] === value));
      button.onclick = () => {
        const pending=configure(key, value);
        const sync=()=>buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[key]===settings[key])));
        if(pending)pending.then(sync);
        else sync();
        button.focus({ preventScroll: true });
      };
      row.append(button);
      return button;
    });
    selected[key] = buttons;
    choices.push(buttons);
    $('choices').append(row);
  }
  choices.push([el.routes.querySelector('.primary')]);
  function controlRows(){
    const tabs=[...bar.querySelectorAll('button')];
    if(mobile)tabs.unshift(...$('phone-tabs').querySelectorAll('button'));
    return modes.hidden?[tabs,cards,...choices]:[tabs,modeButtons,cards,...choices];
  }
  function moveRoute(delta, vertical) {
    const rows=controlRows();
    const index = Math.max(0, rows.findIndex(row => row.includes(document.activeElement)));
    const row = rows[index];
    if (vertical) {
      const dest = rows[(index + delta + rows.length) % rows.length];
      (dest.find(b => b === current || b.getAttribute('aria-pressed') === 'true') || dest[0]).focus();
    } else {
      row[(row.indexOf(document.activeElement) + delta + row.length) % row.length].focus();
    }
  }
  function confirmRoute() {
    const focused=document.activeElement;
    (controlRows().some(row=>row.includes(focused))?focused:current??cards[0]).click();
  }

  const setText = (node, value) => {
    const text = String(value);
    if (node.textContent !== text) node.textContent = text;
  };
  setText(root.querySelector('.name h1'), route.title);
  setText(root.querySelector('.name p'), route.subtitle);
  setText(root.querySelector('.goal h2'), route.goal);
  setText($('finish-title'), route.goal);
  setText(el['loader-title'], route.title);
  if(route.path){
    root.dataset.expedition=route.original?'original':'scenic';
    $('journey-strip').hidden=false;
    $('line-mode').textContent=(route.original?'原长驾驶':'精华驾驶')+' · '+route.total/1000+' km';
    $('arrival-time').title='按剩余模拟路程与目标速度估算，不含停留';
  }
  document.title = 'V7.1.1 · ' + route.title + ' · ' + route.goal;

  // ---------- 触屏：按指针计数，支持多指 ----------
  const holds = [...root.querySelectorAll('[data-hold]')].map((button) => ({
    button,
    key: button.dataset.hold,
    pointers: new Set(),
  }));

  function setHold(hold, id, down) {
    const before = hold.pointers.size > 0;
    if (down) hold.pointers.add(id);
    else hold.pointers.delete(id);
    const after = hold.pointers.size > 0;
    if (before === after) return; // 不覆盖键盘写入的状态
    input[hold.key] = after;
    hold.button.classList.toggle('held', after);
  }

  function releaseAll() {
    for (const hold of holds) {
      for (const id of [...hold.pointers]) setHold(hold, id, false);
    }
  }

  for (const hold of holds) {
    hold.button.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      event.preventDefault();
      try { hold.button.setPointerCapture(event.pointerId); } catch { /* 指针已失效 */ }
      setHold(hold, event.pointerId, true);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      hold.button.addEventListener(type, (event) => setHold(hold, event.pointerId, false));
    }
  }
  $('touch').addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

  const enableTouch = () => root.classList.add('is-touch');
  if (window.matchMedia?.('(hover: none) and (pointer: coarse)').matches) enableTouch();
  window.addEventListener('pointerdown', (event) => { if (event.pointerType === 'touch') enableTouch(); }, true);

  // ---------- 按钮 ----------
  let startS = null;
  let driving = false;

  function setHelp(open) {
    el.help.hidden = !open;
    el['help-toggle'].setAttribute('aria-expanded', String(open));
  }

  // 鼠标点击不抢焦点，避免之后的空格（手刹）误触按钮
  root.addEventListener('mousedown', (event) => {
    if (event.target.closest('button')) event.preventDefault();
  });
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.route) {
      if (button === current) return action('routes');
      const target = new URL(location.href);
      target.searchParams.set('route', button.dataset.route);
      for (const [key, value] of Object.entries(settings)) target.searchParams.set(key, value);
      target.searchParams.set('alignment',button.dataset.family);
      if(picker.inLibrary)target.searchParams.set('library','1');
      else target.searchParams.delete('library');
      target.searchParams.set('drive','1');
      location.assign(target.href);
      return;
    }
    if (button.dataset.ui === 'help') setHelp(el.help.hidden);
    const name = button.dataset.action;
    if (!name) return;
    if (event.detail > 0) button.blur();
    if (name === 'restart') {
      releaseAll();
      startS = null;
      driving = false;
    }
    action(name);
    // 暂停菜单里的回正 / 隐藏界面：执行后直接回到画面
    if (overlay === 'pause' && (name === 'reset' || name === 'hud')) action('pause');
  });

  if (!document.fullscreenEnabled && !document.webkitFullscreenEnabled) {
    root.querySelector('.fs').hidden = true;
  }

  // ---------- 手柄提示 ----------
  const padKeys = [...root.querySelectorAll('[data-pad]')];
  let padOn = false;
  let padType = 'xbox';
  let toastTimer = 0;
  let justLost = false; // 断开提示仍在时限内
  let lostInPause = false;
  let helpAuto = false;

  // 手柄无法点“帮助”，暂停时直接展开键位表
  function autoHelp() {
    helpAuto = padOn && overlay === 'pause';
    if (helpAuto) setHelp(true);
  }

  function toast(text) {
    setText(el['pad-toast-text'], text);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = 0;
      justLost = false;
      el['pad-toast'].hidden = true;
    }, TOAST_MS);
  }

  function syncPad(state) {
    const on = !!state.gamepad;
    const type = PAD_LABELS[state.padType] ? state.padType : 'xbox';
    const changed = on !== padOn;
    if (on && (changed || type !== padType)) {
      padType = type;
      for (const node of padKeys) setText(node, PAD_LABELS[type][node.dataset.pad]);
    }
    if (!changed) return;
    padOn = on;
    justLost = !on;
    if (on) lostInPause = false;
    root.classList.toggle('is-pad', on);
    toast(on
      ? `手柄已连接 · 按 ${PAD_LABELS[padType].menu} 查看键位`
      : `手柄已断开 · 已恢复${root.classList.contains('is-touch') ? '触屏' : '键盘'}操作`);
    if (on) autoHelp();
    else if (helpAuto) {
      helpAuto = false;
      setHelp(false);
    }
  }

  function refreshPadMessages() {
    if (overlay !== 'pause') lostInPause = false;
    else if (justLost) lostInPause = true;
    el['pad-note'].hidden = !lostInPause;
    if (lostInPause) {
      setText(el['pad-note'], root.classList.contains('is-touch') ? '手柄已断开 · 轻触即可继续' : '手柄已断开 · 可按 P 继续');
    }
    el['pad-toast'].hidden = !toastTimer || overlay !== null;
  }

  // ---------- 每帧刷新 ----------
  let shownKmh = 0;
  let lastSeconds = 0;
  let lastTurnS = null;
  let overlay = null;
  let failed = false;

  function showOverlay(next, state) {
    if (next === overlay) return;
    overlay = next;
    releaseAll();
    setHelp(false);
    el.atlas.hidden = next !== 'atlas';
    el.photo.hidden = next !== 'photo';
    el.pause.hidden = next !== 'pause';
    el.finish.hidden = next !== 'finish';
    el.routes.hidden = next !== 'routes';
    root.classList.toggle('is-overlay', next !== null);
    root.classList.toggle('is-finished', next === 'finish');
    for (const part of hudParts) part.inert = next !== null;

    if (next === 'finish') {
      const seconds = Math.max(0, state.seconds || 0);
      setText(el['finish-alt'], altitudeAt(LENGTH));
      setText(el['finish-time'], formatTime(seconds));
      setText(el['finish-speed'], seconds > 0 ? Math.round(((route.path?LENGTH-route.station(state.startMeters):totalMeters - state.startMeters) / seconds) * 3.6) : 0);
    }
    autoHelp();
    // 焦点落在对话框本身，按住中的驾驶键不会误触按钮
    if (next === 'routes') {
      picker.reset();
      for (const [key, buttons] of Object.entries(selected)) {
        for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset[key] === settings[key]));
      }
      if(mobile){
        el.routes.querySelector('.sheet').scrollTop=0;
        $('phone-tabs').firstElementChild.focus({preventScroll:true});
      }else current.focus();
    }
    else if (next) el[next].focus({ preventScroll: true });
    else document.activeElement?.blur?.();
  }

  function update(state) {
    // 指针和物理时钟同步，暂停时冻结，重开时归零。
    const dt = clamp(state.seconds - lastSeconds, 0, 0.1);
    // 手柄重开不经过界面按钮，靠时钟归零识别
    if (!state.seconds && lastSeconds > 0) {
      startS = null;
      driving = false;
    }
    lastSeconds = state.seconds;
    if (!state.seconds) shownKmh = 0;

    const s = clamp(state.s || 0, 0, LENGTH);
    const speed = state.speed || 0;
    const kmh = Math.abs(speed) * 3.6;

    syncPad(state);
    const next = state.photo ? 'photo' : state.atlas ? 'atlas' : state.choosing ? 'routes'
      : state.finished ? 'finish' : state.paused ? 'pause' : null;
    navigation(state, next, overlay !== next);
    showOverlay(next, state);
    refreshPadMessages();
    root.classList.toggle('is-hidden', !!state.hidden || state.photo || state.atlas);
    root.classList.toggle('is-cockpit', !!state.cockpit);
    root.classList.toggle('is-passenger', !!state.passenger);
    el.restore.hidden = !state.hidden || overlay !== null;

    const systems = [];
    const {phase,rpm}=state.engine;
    if(state.tripInfo)systems.push(state.tripInfo);
    const ignition=$('ignition');
    ignition.dataset.phase=phase;
    const engineLabel=phase==='running'?Math.round(rpm/10)*10+' RPM':phase==='starting'?'自检中':phase==='off'?'重新启动':'启动';
    setText(ignition,(mobile?'':'⏻  ')+engineLabel+(!mobile&&phase!=='running'&&phase!=='starting'?' · X':''));
    ignition.setAttribute('aria-label',phase==='running'?'停稳熄火':'启动发动机');
    if(settings.time==='cycle'||settings.weather==='dynamic') systems.push(state.sky.clock+'  '+options.weather.values[state.sky.weather]);
    const fork = spurs.find(b => s >= b.start - 145 && s < b.start + 65);
    if (fork && !state.branch) {
      const distance = Math.max(0, Math.round(route.path?fork.start-s:route.distanceAt(fork.start)-route.distanceAt(s)));
      systems.push((fork.side===1 ? '↗ ' : '↖ ') + fork.name + (distance ? ' '+distance+' m' : ' 入口'));
    }
    if (state.drone) systems.push(['', '空中跟拍', '环绕航拍', '高空俯瞰'][state.drone]);
    if (state.lights !== 'off' || settings.lights !== 'auto') {
      systems.push('车灯 ' + options.lights.values[state.lights]);
    }
    if (state.wipers !== 'off' || settings.wipers !== 'auto') {
      systems.push('雨刷 ' + options.wipers.values[state.wipers]);
    }
    $('systems').hidden = !systems.length;
    setText($('systems'), systems.join('   ·   '));

    const camera = state.cockpit ? '切换至车外视角' : '切换至车内视角';
    if (el['btn-camera'].getAttribute('aria-label') !== camera) el['btn-camera'].setAttribute('aria-label', camera);
    const muted = String(!!state.muted);
    if (el['btn-sound'].getAttribute('aria-pressed') !== muted) {
      el['btn-sound'].setAttribute('aria-pressed', muted);
      el['btn-sound'].setAttribute('aria-label', state.muted ? '开启声音' : '静音');
    }

    // 速度仪：指针做阻尼，数字保持实时
    shownKmh += (kmh - shownKmh) * (1 - Math.exp(-dt * 11));
    el.needle.setAttribute('transform', `rotate(${angleOf(shownKmh).toFixed(2)})`);
    sweep.setAttribute('stroke-dasharray', `${((clamp(shownKmh, 0, MAX_KMH) / MAX_KMH) * 100).toFixed(2)} 100`);
    setText(el.speed, Math.round(kmh));
    setText(el.gear, gearFor(speed, kmh, state.engine));
    el.gear.classList.toggle('reverse', speed < -0.3);

    // 海拔与路线
    setText(el.altitude, altitudeAt(s));
    const meters = state.finished ? totalMeters : route.distanceAt(s);
    const progress = meters / totalMeters;
    setText(el.remain, ((totalMeters - meters) / 1000).toFixed(2));
    el.fill.style.transform = `scaleX(${progress.toFixed(4)})`;
    el.car.style.left = `${(progress * 100).toFixed(2)}%`;
    el.track.setAttribute('aria-valuenow', String(Math.round(progress * 100)));
    nodes.forEach((node, i) => node.classList.toggle('passed', progress >= stops[i]));
    {
      const i = stageAt(s);
      const spur = state.branch && spurAt(s);
      setText(stageName, spur ? spur.name : '0' + (i + 1) + '  ' + stages[i].name);
      setText(surface, state.surface || (spur ? (s > spur.end-145 ? '并回主路' : '砂石支路') : stages[i].surface));
    }

    if (lastTurnS === null || Math.abs(s - lastTurnS) >= 3) {
      lastTurnS = s;
      const turn = nextTurn(s, state.branch ? spurX : roadX);
      el.turn.hidden = !turn;
      if (turn) {
        const where = route.path ? (turn.d<35?'进入':'前方') : turn.d < 40 ? '前方' : `${turn.d} m`;
        setText(el['turn-text'], `${where} ${turn.right ? '右' : '左'}${turn.sharp ? '急弯' : '弯'}`);
        el.turn.classList.toggle('left', !turn.right);
      }
    }

    // 偏离与逆行
    const wrongWay = speed > 2 && Math.cos((state.heading || 0) - roadHeading(s,state.branch ? spurX : roadX)) < -0.25;
    el.notice.hidden = overlay !== null || !(wrongWay || state.offroad);
    if (!el.notice.hidden) setText(el['notice-text'], wrongWay ? '方向相反' : '偏离路线');

    // 初始键帽：开动后淡出
    if (startS === null) startS = s;
    if (!driving && (Math.abs(speed) > 1 || Math.abs(s - startS) > 4)) driving = true;
    el.keys.classList.toggle('gone', driving);
    el['pad-keys'].classList.toggle('gone', driving);
  }

  function ready() {
    if (!failed) el.loader.classList.add('done');
  }

  function error(message) {
    failed = true;
    releaseAll();
    el.loader.classList.remove('done');
    el.loader.classList.add('failed');
    el.loader.setAttribute('role', 'alert');
    setText(el['loader-title'], '场景未能载入');
    setText(el['loader-text'], message || '请使用支持 WebGL 2 的浏览器后重试');
    el.reload.hidden = false;
  }

  return { update, ready, error, moveRoute, confirmRoute, toast };
}
