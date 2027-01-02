// 主程序：渲染、天空与光照、相机、输入、计时，以及各模块的装配。
// 坐标约定：s = -z，朝 -Z 前进，+X 为右；heading 从 -Z 向右为正（弧度），Object3D 偏航 = -heading。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import assets from 'game-assets';
import { environment, options, settings, skyUniforms } from './conditions.js';
import { createRelief, lakeReflection } from './relief.js';
import { initAtmosphere, skyGLSL, atmosphere } from './atmosphere.js';
import { createPhotography } from './photography.js';
import { createJournal } from './journal.js';
import { createOutposts } from './outposts.js';
import {createCamp} from './camp.js';
import {memories} from './memories.js';
import {createRoadLife} from './roadlife.js';
import {createEquipment} from './equipment.js';
import { createCinema } from './cinema.js';
import { createTour } from './tour.js';
import { createWalk } from './walk.js';
import { createRig } from './controls.js';
import { modes } from './powertrain.js';
import { path, survey, waterLevel, LENGTH, isPass, route, roadX, stages, stageAt } from './route.js';
import { createJourney } from './journey.js';
import { createNature, createTracks } from './nature.js';
import { createTerrain, heightAt } from './terrain.js';
import {rangeLandmarks} from './range-landmarks.js';
import {rangeView,measureFrame} from './range-reference.js';
import {referenceView} from './namco-views.js';
import {createNamcoLandmarks} from './namco-landmarks.js';
import {createPassDetails} from './road-furniture.js';
import { createLandmarks } from './landmarks.js';
import { createVehicle } from './vehicle.js';
import { loadLocalTank, createLocalTank } from './local-tank.js';
import { createDrive } from './drive.js';
import { createGuide } from './guide.js';
import { createAutopilot } from './autopilot.js';
import { createGamepad } from './gamepad.js';
import { createUI } from './ui.js';
import { createMusic } from './music.js';
import { mobile } from './preferences.js';

const SIM_DT = 1 / 60;
const FINISH_S = LENGTH - 2;
const SUN_DIR = atmosphere.solar.value;
const SHADOW_SPAN = 50, SUN_DISTANCE = 80;
const QUALITY = {
  low:    { pixels: 0.75, shadow: 512, detail: 0.52 },
  medium: { pixels: 1, shadow: 1024, detail: 0.75 },
  high:   { pixels: 1.75, shadow: 2048, detail: 1 },
  ultra:  { pixels: 2, shadow: 4096, detail: 1.3 },
};
if(mobile){
  // CSS pixels are much larger than physical pixels on a phone.
  Object.assign(QUALITY.medium,{pixels:1.12,shadow:768});
  Object.assign(QUALITY.high,{pixels:1.5,shadow:1024,detail:.86});
  Object.assign(QUALITY.ultra,{pixels:2,shadow:2048});
}
const chassis = new THREE.Group(), models = new Map();

const CAR_HEIGHT = 2.5, CAR_HALF_LENGTH = 2.35, PIVOT_HEIGHT = CAR_HEIGHT / 2;
const COCKPIT_FOV = 67, COCKPIT_NEAR = 0.035, COCKPIT_PITCH = THREE.MathUtils.degToRad(-11.5);
const CHASE_NEAR = 0.3, FAR = 6000;
const PAD_LOOK_YAW = 2.4, PAD_LOOK_PITCH = 1.2; // 右摇杆推满的环视角速度（弧度/秒）

const KEYS = {
  KeyW: 'gas', ArrowUp: 'gas',
  KeyS: 'back', ArrowDown: 'back',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  Space: 'hand',
};
const ACTION_KEYS = {
  KeyY: 'windows', KeyJ: 'autopilot', KeyZ: 'seat',
  BracketLeft: 'previous', BracketRight: 'next', KeyK: 'play',
  KeyN: 'atlas', KeyG: 'drone', KeyO: 'photo', KeyT: 'cruise',
  Minus: 'slower', Equal: 'faster', NumpadSubtract: 'slower', NumpadAdd: 'faster',
  KeyX: 'ignition', KeyB: 'lights', KeyV: 'wipers',
  KeyC: 'camera', KeyM: 'sound', KeyR: 'reset', KeyH: 'hud', KeyP: 'pause', Escape: 'pause', KeyF: 'fullscreen', KeyL: 'routes',
};
// 过终点后的停车指令：油门与刹车同时给，drive 只制动、不会转为倒车。
const STOP_INPUT = Object.freeze({ gas: true, back: true, left: false, right: false, hand: true });

const clamp = THREE.MathUtils.clamp;
const approach = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

const testMode = new URLSearchParams(location.search).has('test');
const canvas = document.querySelector('#view');
const input = { gas: false, back: false, left: false, right: false, hand: false };
const state = {
  ready: false, cockpit: false, muted: false, paused: false, finished: false, hidden: false,
  startMeters: 0, atlas: false, photo: false, drone: 0, orbit: 0, cruise: false, target: 60,
  started: false, seconds: 0, choosing: false, autopilot: false, passenger: false,
};

let renderer, scene, camera, sky, sun, vehicle, drive, land, props, tankParts;
let fill, updateEnvironment, relief, reflectLake, nature, tracks, journey;
let audioUnlocked = false, audioOn = false, failed = false;

const journal = createJournal(route, settings);
const ui = createUI(action, input, settings, options, configure, journal, jump);
const music = createMusic(assets, ui.toast, testMode);
const pilot = createAutopilot();
const guide = createGuide(settings,state,testMode,journal.tour);
let photo, tour, outposts, walk, cinema, equipment, roadLife, camp, album;
let routePhotos,phone, resolution=1,frameCost=0,frames=0;
const performanceReadout = document.getElementById('performance-readout');
let sampleStart = 0, sampleFrames = 0;

function reportFrame(now) {
  if (!sampleStart || document.hidden) {
    sampleStart = now;
    sampleFrames = 0;
    return;
  }
  sampleFrames++;
  const ms = now - sampleStart;
  if (ms < 1000) return;
  performanceReadout.textContent = `${(1000 * sampleFrames / ms).toFixed(1)} FPS   ${canvas.width} × ${canvas.height}`;
  sampleStart = now;
  sampleFrames = 0;
}
document.addEventListener('visibilitychange', () => { sampleStart = 0; });
const rig=createRig();
const frozen = () => state.touring || state.paused || state.choosing || state.atlas || state.photo;
function save() {
  if (state.ready && !state.importing) { state.world = drive.elapsed; journal.save(state, drive.s, drive.branch); }
}
window.addEventListener('pagehide', save);

function applyQuality() {
  const quality = QUALITY[settings.quality];
  const shadow = sun.shadow;
  const side = Math.min(quality.shadow, renderer.capabilities.maxTextureSize);
  if (shadow.mapSize.x !== side) {
    shadow.map?.dispose();
    shadow.map = null;
    shadow.mapSize.set(side, side);
  }
  land.setDetail(quality.detail);
  relief.setDetail(quality.detail);
  resize();
  followSun();
}

let pendingParts,requestedCar;
function prepareTank(){
  if(!pendingParts)pendingParts=(__LOCAL_TANK__?loadLocalTank(assets):
    new GLTFLoader().loadAsync(assets['tank-parts.glb']).then(model=>model.scene))
    .then(parts=>{tankParts=parts})
    .finally(()=>{pendingParts=null});
  return pendingParts;
}
function attachVehicle() {
  view.detail=0;
  if (vehicle) chassis.remove(vehicle.root);
  if (!models.has(settings.car)) {
    const tank = settings.car === 'tank300';
    const model = __LOCAL_TANK__ && tank ? createLocalTank(scene, tankParts, music) : createVehicle(tank, scene, tankParts);
    // Write the cabin/body depth before expensive terrain fragments. Keep
    // glass, overlays and explicitly ordered surfaces in their original passes.
    model.root.traverse(obj => {
      if (obj.isMesh && obj.renderOrder === 0 && obj.material?.depthWrite && !obj.material.transparent) obj.renderOrder = -1;
    });
    models.set(settings.car, model);
  }
  vehicle = models.get(settings.car);
  chassis.add(vehicle.root);
  Object.assign(chassis.userData, vehicle.chassis);
  drive?.refreshPose();
}

function configure(key, value) {
  if(key==='car')requestedCar=value;
  if (settings[key] === value) return;
  if(key==='car'&&value==='tank300'&&!tankParts){
    ui.toast('正在加载坦克 300…');
    return prepareTank().then(()=>{
      if(requestedCar===value)configure(key,value);
    },()=>{
      if(requestedCar===value)ui.toast('车辆加载失败，仍使用原车辆');
    });
  }
  settings[key] = value;
  if (key==='showFPS') {performanceReadout.hidden=value!=='on';sampleStart=0}
  if (key==='limit') {frameCost=frames=0;resolution=1;resize()}
  // Preserve independent, instant weather presets on the older routes.
  if(key==='weather'&&!route.highlight){drive.snowpack=0;drive.dampness=0;}
  save();
  // 链接显式指定的选项随手动选择更新，避免刷新后被旧参数覆盖。
  const url = new URL(location.href);
  if (key === 'alignment') {
    url.searchParams.set(key, value);
    const nextWorld=['scenic','original','highlights'].includes(value);
    url.searchParams.set('route',nextWorld===!!route.highlight?route.id:nextWorld?'namco':'lake');
    if(survey&&['scenic','original'].includes(value))url.searchParams.set('resumeAt',String(Math.round(route.distanceAt(drive.s))));
    url.searchParams.set('drive','1');
    location.assign(url.href);
    return;
  }
  if (url.searchParams.has(key)) {
    url.searchParams.set(key, value);
    try { history.replaceState(null, '', url); } catch { /* 部分离线浏览器限制 file 地址 */ }
  }
  if (key === 'guide') guide.reset();
  if (['quality','resolution','optics'].includes(key)) {resolution=1;applyQuality();}
  if (key === 'car') attachVehicle();
  updateEnvironment(0, drive, vehicle);
  vehicle.update(0, drive.speed, drive.steer, drive.brake, state.cockpit, drive.travel);
  vehicle.invalidateMirrors();
  updateCamera(0);
  land.update(0, camera);
  if (testMode) render();
}

// ---------------------------------------------------------------- 输入
const held = new Set();
const drag = { id: null, x: 0, y: 0 };
const view = { detail: 0, glance: 0, yaw: 0, pitch: 0, zoom: 1, idle: 10, heading: 0, pivotY: 0, lag: 0 };
const gamepad = createGamepad();
let pad = { connected: false, type: 'generic' };

function refreshKey(field) {
  input[field] = [...held].some((code) => KEYS[code] === field);
}

function clearInput() {
  held.clear();
  if(drive)drive.horn=false;
  phone?.reset();
  photo?.held.clear();
  for (const field of Object.keys(input)) input[field] = false;
  drag.id = null;
}

function syncSound(gesture = false) {
  if (!drive) return;
  guide.update(0,drive.s,frozen());
  const wanted = audioUnlocked && !state.muted && !frozen() && !state.finished;
  music.allow(wanted);
  if (frozen() || state.finished) music.close();
  // 手势内即使状态没变也再调一次：有些浏览器要在 pointerup / keydown 里才放行 resume。
  if (wanted !== audioOn || (gesture && wanted)) {
    audioOn = wanted;
    drive.sound(wanted);
  }
}

function unlockAudio() {
  audioUnlocked = true;
  syncSound(true);
}

window.addEventListener('pointerdown', unlockAudio, true);
window.addEventListener('pointerup', unlockAudio, true);

window.addEventListener('keydown', (e) => {
  if(routePhotos?.showing())return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'F3') {
    e.preventDefault();
    if (!e.repeat) {
      performanceReadout.hidden = !performanceReadout.hidden;
      performanceReadout.textContent = '测量帧率…';
      sampleStart = 0;
    }
    return;
  }
  if(state.touring)return;
  if(state.film&&['Escape','KeyC','KeyJ','KeyZ','KeyG','KeyH','KeyL','Tab','KeyN','KeyO'].includes(e.code)){
    e.preventDefault();if(!e.repeat)endFilm();return;
  }
  if(state.walking){
    if(['Escape','KeyE','Tab'].includes(e.code)){e.preventDefault();if(!e.repeat)action('walk');return;}
    if(!KEYS[e.code])return;
  }
  if(state.ready && !frozen() && !state.finished){
    if(e.code==='Tab'){e.preventDefault();if(!e.repeat)action('tour');return;}
    if(e.code==='F2'){e.preventDefault();drive.horn=true;return;}
    if(/^Digit[789]$/.test(e.code)){
      if(!e.repeat){
        if(e.code==='Digit8')tour.cfg.hazard=!tour.cfg.hazard;
        else{
          tour.cfg.hazard=false;
          const side=e.code==='Digit7'?-1:1;
          drive.signal=drive.signal===side?0:side;
        }
        ui.toast(tour.cfg.hazard?'双闪':drive.signal<0?'左转向':drive.signal>0?'右转向':'转向灯关闭');
      }return;
    }
    if(/^Digit[0-6]$/.test(e.code)){
      const slot=Number(e.code.slice(-1));
      if(!e.repeat)tour.mode(slot?Object.keys(modes)[slot-1]:'hdc');
      return;
    }
  }
  if (!e.repeat) unlockAudio();
  if (e.code === 'Escape' && music.open) {
    e.preventDefault();
    music.close();
    return;
  }
  if (e.target.id === 'music-volume' && e.code.startsWith('Arrow')) return;
  if (state.photo || state.atlas) {
    if (e.code === 'Escape' || (state.photo ? e.code === 'KeyO' : e.code === 'KeyN')) {
      e.preventDefault();
      if (!e.repeat) action(state.photo ? 'photo' : 'atlas');
    } else if (state.photo && photo.key(e.code)) {
      e.preventDefault();
      photo.held.add(e.code);
    }
    return;
  }
  if (state.choosing) {
    if (['Escape', 'KeyL', 'KeyP'].includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) action('routes');
    } else if (e.code.startsWith('Arrow')) {
      e.preventDefault();
      ui.moveRoute(['ArrowRight', 'ArrowDown'].includes(e.code) ? 1 : -1, ['ArrowUp', 'ArrowDown'].includes(e.code));
    }
    return;
  }
  if (__LOCAL_TANK__ && state.cockpit && vehicle.views && !frozen() && !e.repeat) {
    if(e.code==='KeyU') {
      ui.toast(vehicle.toggleScreen());
      return;
    }
    if(e.code==='KeyI') {
      view.detail=(view.detail+1)%(vehicle.views.length+1);
      view.yaw=view.pitch=view.glance=0;
      ui.toast(vehicle.views[view.detail-1]?.label ?? (state.passenger?'副驾':'主驾'));
      updateCamera(0);
      return;
    }
    if(e.code==='KeyQ'||e.code==='KeyE') view.detail=0;
  }
  if (state.cockpit && (e.code === 'KeyQ' || e.code === 'KeyE')) {
    if (!e.repeat && !frozen()) held.add(e.code);
    return;
  }
  const field = KEYS[e.code];
  if (field) {
    // 弹窗打开时保留空格对按钮的激活
    if (e.code !== 'Space' || (!state.paused && !state.finished)) e.preventDefault();
    held.add(e.code);
    refreshKey(field);
  } else if (ACTION_KEYS[e.code]) {
    e.preventDefault();
    if (!e.repeat) action(ACTION_KEYS[e.code]);
  }
});

window.addEventListener('keyup', (e) => {
  if(e.code==='F2'&&drive)drive.horn=false;
  photo?.held.delete(e.code);
  held.delete(e.code);
  if (e.key === 'Meta') { clearInput(); return; } // macOS 按住 Command 时会丢 keyup
  const field = KEYS[e.code];
  if (!field) return;
  if (e.code === 'Space' && !state.paused && !state.finished && !state.choosing) e.preventDefault();
  refreshKey(field);
});

window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return;
  if(state.walking)action('walk');
  save();
  clearInput();
  if(state.film)endFilm();
  if (state.ready && !state.finished) state.paused = true;
  syncSound();
  updateUI();
});

// 环视增量：yaw 减小为向右看，pitch 增大为向上看；鼠标拖动与右摇杆共用夹角限制。
function lookBy(yaw, pitch) {
  if(state.walking)return walk.look(yaw,pitch);
  if (state.photo) return photo.rotate(yaw, pitch);
  view.yaw = wrapAngle(view.yaw + yaw);
  view.pitch += pitch;
  if (state.cockpit) {
    view.yaw = clamp(view.yaw, -2.2, 2.2);
    view.pitch = clamp(view.pitch, -0.78, 0.4);
  } else {
    view.pitch = clamp(view.pitch, -0.75, 0.1);
  }
}

canvas.addEventListener('pointerdown', (e) => {
  if (drag.id !== null || e.button > 0) return;
  drag.id = e.pointerId;
  drag.x = e.clientX;
  drag.y = e.clientY;
  drag.distance = 0;
  view.idle = 0;
  canvas.setPointerCapture?.(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId !== drag.id) return;
  drag.distance += Math.hypot(e.clientX-drag.x,e.clientY-drag.y);
  lookBy(-(e.clientX - drag.x) * 0.005, -(e.clientY - drag.y) * 0.004);
  drag.x = e.clientX;
  drag.y = e.clientY;
});
const endDrag = (e) => {
  if (e.pointerId !== drag.id) return;
  if (__LOCAL_TANK__ && e.type==='pointerup' && drag.distance<5 && state.cockpit && !frozen() && vehicle.touchScreen) {
    const box=canvas.getBoundingClientRect();
    vehicle.touchScreen(camera,{x:2*(e.clientX-box.left)/box.width-1,y:1-2*(e.clientY-box.top)/box.height});
  }
  drag.id = null;
  view.idle = 0;
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('lostpointercapture', endDrag);
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (state.cockpit && !state.photo) return;
  const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
  if (state.photo) return photo.zoom(pixels);
  view.zoom = clamp(view.zoom * Math.exp(pixels * 0.001), 0.65, 1.9);
}, { passive: false });

// ---------------------------------------------------------------- 手柄
// 每个渲染帧调用一次；返回与键盘 / 触屏合成后的驾驶量，不改写 input。
function readGamepad(dt) {
  const wheel=rig.poll(tour.cfg,frozen()||state.finished);
  if(state.touring)return input;
  pad = gamepad.poll();
  if((wheel?.lost || pad.lost) && !state.finished){
    clearInput();
    if(state.walking)action('walk');
    stopAutopilot();state.cruise=false;
    drive.releaseControls();
    state.paused=true;
    syncSound();ui.toast(wheel?.lost?'方向盘已断开':'手柄已断开');
    return input;
  }
  if(wheel && !frozen()&&!state.finished){
    if(wheel.waiting||state.walking)return input;
    if(Math.abs(wheel.steer)+wheel.gas+wheel.brake>.01){if(!audioUnlocked)unlockAudio();}
    return {...input,steer:wheel.steer,throttle:wheel.gas,brake:wheel.brake,pedalBrake:true};
  }
  if (Object.values(input).some(Boolean) && !(pad.gas || pad.brake || pad.steer || pad.hand)) gamepad.disengage();

  if(state.walking){
    if(pad.pressed.has(1))action('walk');
    else if(pad.lookX||pad.lookY)walk.look(-pad.lookX*dt*PAD_LOOK_YAW,-pad.lookY*dt*PAD_LOOK_PITCH);
    return {...input,steer:pad.steer,throttle:pad.gas,brake:pad.brake};
  }
  const hit = pad.pressed; // standard 映射的按键序号
  if (hit.size) unlockAudio();
  if (state.photo || state.atlas) {
    if (hit.has(1) || hit.has(9)) action(state.photo ? 'photo' : 'atlas');
    return input;
  }
  if (hit.has(1) || state.choosing) {
    if (hit.has(1) || hit.has(9)) action('routes');
    else if (hit.has(0)) { gamepad.consumeA(); ui.confirmRoute(); }
    else if (hit.has(12) || hit.has(14)) ui.moveRoute(-1, hit.has(12));
    else if (hit.has(13) || hit.has(15)) ui.moveRoute(1, hit.has(13));
    return input;
  }
  if (state.finished) {
    if (hit.has(0)) { gamepad.consumeA(); action('restart'); }
  } else if (hit.has(9) || (state.paused && hit.has(0))) { // Menu / Options
    if (hit.has(0)) gamepad.consumeA();
    action('pause');
  }
  if (hit.has(2)) action('reset');   // X / □
  if (hit.has(3)) action('camera');  // Y / △
  if (hit.has(8)) action('hud');     // View / Create
  if (hit.has(10)) action('autopilot'); // L3
  if (hit.has(11)) action('seat');      // R3

  if (pad.lookX || pad.lookY) {
    lookBy(-pad.lookX * PAD_LOOK_YAW * dt, -pad.lookY * PAD_LOOK_PITCH * dt);
    view.idle = 0; // 松杆后沿用自动回正
  }
  return { ...input, hand: input.hand || pad.hand, throttle: pad.gas, brake: pad.brake, steer: pad.steer };
}

// ---------------------------------------------------------------- 动作
const filmExit=document.getElementById('film-exit');
filmExit.onclick=()=>endFilm();
function filmMode(){
  if(drive.engine.phase==='off')drive.ignition();
  selectSeat(true);
  if(!state.autopilot)return;
  state.film={start:drive.elapsed,shot:-1,hidden:state.hidden};
  state.hidden=true;
  filmExit.hidden=false;
  updateUI();
}
function endFilm(){
  if(!state.film)return;
  state.hidden=state.film.hidden;state.film=null;filmExit.hidden=true;
  state.drone=0;state.cockpit=true;view.yaw=view.pitch=0;
  applyLens();updateUI();
}
function cut(){
  const index=Math.floor((drive.elapsed-state.film.start)/15)%5;
  if(state.film.shot===index)return;
  state.film.shot=index;
  state.drone=[0,1,0,2,0][index];
  state.passenger=index!==2;
  state.cockpit=!state.drone;state.orbit=0;
  view.yaw=view.pitch=view.detail=0;applyLens();
  vehicle.invalidateMirrors();
}
function stopAutopilot() {
  if(state.film)endFilm();
  if (!state.autopilot) return;
  state.autopilot = state.passenger = false;
  view.detail = view.glance = view.pitch = view.yaw = 0;
  held.delete('KeyQ');
  held.delete('KeyE');
}

function selectSeat(passenger,site=null) {
  if (!state.autopilot) {
    if(drive.power.locked){ui.toast("请先应急补给");return;}
    const reason = pilot.begin(drive,carHeading(),site);
    if (reason) { ui.toast(reason); return; }
    state.cruise = false;
    state.autopilot = true;
  }
  state.cockpit = true;
  state.passenger = passenger;
  state.drone = 0;
  view.detail = view.glance = view.pitch = view.yaw = 0;
  applyLens();
  vehicle.update(0,drive.speed,drive.steer,drive.brake,true,drive.travel);
  vehicle.invalidateMirrors();
  updateCamera(0);
  land.update(0,camera);
  ui.toast(mobile&&passenger?'副驾观景中 · 点「退出自动驾驶」接管':(passenger?'副驾':'主驾')+' · 自动驾驶中 · 操作方向或踏板接管');
}

canvas.addEventListener('dblclick',()=>{
  if(state.ready && state.cockpit && !frozen() && !state.finished)action('hud');
});
function action(name) {
  if (name === 'fullscreen') { toggleFullscreen(); return; }
  if (!state.ready) return;
  if(name==='home'){
    save();
    const url=new URL(location.href);
    for(const k of ['drive','resumeAt','passage','test','save'])url.searchParams.delete(k);
    location.assign(url.href);
    return;
  }
  if(state.touring && name!=='tour')return;
  if(state.walking && name!=='walk')return;
  switch (name) {
    case 'walk':
      clearInput();
      if(state.walking){
        state.walking=false;camp.fold();walk.end();state.cockpit=state.beforeWalk;
        document.getElementById('ui').hidden=false;
      }else{
        if(frozen()||(state.finished&&!route.sheet?.namco)||Math.abs(drive.speed)>.08)return;
        if(!walk.start(carHeading(),state.finished)){ui.toast('车旁空间不足，请重新停车');return;}
        state.beforeWalk=state.cockpit;
        stopAutopilot();state.cruise=false;state.cockpit=false;state.drone=0;
        if(drive.engine.phase==='running')drive.ignition();
        state.walking=true;music.close();document.getElementById('ui').hidden=true;
      }
      applyLens();settle();save();
      break;
    case 'tour':
      if(state.photo||state.atlas||state.choosing||state.finished)return;
      clearInput();state.touring=!state.touring;
      if(state.touring){save();tour.open();}else{tour.close();save();}
      syncSound(true);
      break;
    case 'windows':
      if(frozen())return;
      configure('windows',settings.windows==='open'?'closed':'open');
      ui.toast(settings.windows==='open'?'车窗已降下':'车窗已关闭');
      break;
    case 'autopilot':
    case 'seat':
    case 'driver':
    case 'passenger':
      if (frozen() || state.finished) return;
      if (name==='autopilot' && state.autopilot) {
        stopAutopilot();
        updateCamera(0);
        ui.toast('已退出自动驾驶 · 请手动驾驶');
      } else {
        selectSeat(name==='passenger' || (name==='seat' && !state.passenger));
      }
      break;
    case 'ignition':
      if (frozen() || state.finished) return;
      if (!drive.ignition()) { ui.toast('停稳后才能熄火'); break; }
      stopAutopilot();
      state.cruise=false;
      updateEnvironment(0,drive,vehicle);
      vehicle.update(0,drive.speed,drive.steer,false,state.cockpit,drive.travel);
      ui.toast(drive.engine.phase==='off'?(mobile?'已熄火 · 点击重新启动':'已熄火 · 按 X 重新启动'):'点火 · 仪表自检');
      break;
    case 'music':
    case 'previous':
    case 'next':
    case 'play':
      if (!frozen() && !state.finished) music.command(name);
      break;
    case 'atlas':
      clearInput();
      state.atlas = !state.atlas;
      save();
      syncSound(true);
      break;
    case 'capture':
      if (state.photo) photo.capture();
      return;
    case 'photo':
      clearInput();
      state.atlas = false;
      state.photo = !state.photo;
      save();
      syncSound(true);
      vehicle.update(0, drive.speed, drive.steer, drive.brake, state.cockpit && !state.photo, drive.travel);
      if (state.photo) {
        // 从驾驶舱拍摄时先把机位移到车外，退出后仍回到驾驶舱。
        if (state.cockpit) {
          camera.fov = framing.fov;
          camera.near = CHASE_NEAR;
          updateCamera(0, true);
        }
        photo.open();
      } else {
        photo.close();
        applyLens();
      }
      updateCamera(0);
      land.update(0, camera);
      break;
    case 'slower':
    case 'faster':
      state.target = clamp(state.target + (name === 'faster' ? 5 : -5), 10, 100);
      break;
    case 'cruise':
      if (frozen() || state.finished) return;
      if (drive.engine.phase==='off') { ui.toast(mobile?'点击重新启动':'按 X 重新启动'); break; }
      if (drive.speed < -0.3 || drive.offroad) {
        ui.toast('请在路面上停车或向前行驶');
        break;
      }
      stopAutopilot();
      state.cruise = !state.cruise;
      cruiseTrim = 0.12;
      ui.toast(state.cruise ? '定速 ' + state.target + ' km/h · 手动转向，刹车取消' : '已取消巡航');
      break;
    case 'routes':
      clearInput();
      state.atlas = false;
      state.choosing = !state.choosing;
      save();
      syncSound(true);
      break;
    case 'lights':
    case 'wipers': {
      const values = Object.keys(options[name].values);
      configure(name, values[(values.indexOf(settings[name])+1) % values.length]);
      break;
    }
    case 'drone':
    case 'camera':
      state.atlas = false;
      syncSound(true);
      held.delete('KeyQ');
      held.delete('KeyE');
      view.glance = 0;
      state.cockpit = name === 'camera' && !state.drone && !state.cockpit;
      view.detail=0;
      if (__LOCAL_TANK__ && state.cockpit && vehicle.views) ui.toast('I 切换座舱视角 · U 电台 / 导航');
      state.drone = name === 'drone' ? (state.drone + 1) % 4 : 0;
      state.orbit = 0;
      view.yaw = view.pitch = 0;
      applyLens();
      vehicle.update(0, drive.speed, drive.steer, drive.brake, state.cockpit, drive.travel);
      updateCamera(0);
      land.update(0, camera);
      break;
    case 'sound':
      state.muted = !state.muted;
      syncSound(true);
      break;
    case 'pause':
      if (state.finished) return;
      held.delete('KeyQ');
      held.delete('KeyE');
      state.paused = !state.paused;
      save();
      syncSound(true);
      break;
    case 'reset':
      if (state.finished) return;
      stopAutopilot();
      state.cruise = false;
      drive.reset(clamp(drive.s, 0, LENGTH), drive.branch);
      settle();
      break;
    case 'restart':
      view.zoom = 1;
      jump(0);
      break;
    case 'hud':
      music.close();
      state.hidden = !state.hidden;
      guide.update(0,drive.s,frozen());
      break;
    default:
      return;
  }
  updateUI();
}

function toggleFullscreen() {
  const root = document.documentElement;
  const active = document.fullscreenElement || document.webkitFullscreenElement;
  const call = active
    ? (document.exitFullscreen || document.webkitExitFullscreen)?.bind(document)
    : (root.requestFullscreen || root.webkitRequestFullscreen)?.bind(root);
  Promise.resolve(call?.()).catch(() => {}); // 被浏览器拒绝时保持原状
}

/** 回到路面并重置计时；s 供重开（0）与验收瞬移使用。 */
function jump(s) {
  clearInput();
  state.atlas = false;
  restart(s);
  save();
  updateUI();
}

function restart(s, branch = false, world = 0) {
  stopAutopilot();
  tour?.reset();roadLife?.reset();journey?.reset();drive.traffic=null;
  drive.elapsed=world;
  state.cruise = false;
  state.startMeters = route.distanceAt(clamp(s, 0, LENGTH));
  Object.assign(state, { paused: false, finished: false, started: false, seconds: 0 });
  drive.finished = false;
  tracks.reset();
  guide.reset();
  drive.reset(s, branch);
  syncSound();
  settle();
}

/** 瞬移后让模型、相机、地形与阴影立即到位，不带阻尼残留。 */
function settle() {
  view.detail=0;
  view.glance = view.yaw = view.pitch = view.lag = 0;
  view.idle = 10;
  view.lead=view.speedLens=0;
  view.heading = carHeading();
  updateEnvironment(0, drive, vehicle);
  view.pivotY = chassis.position.y + PIVOT_HEIGHT;
  vehicle.update(0, drive.speed, drive.steer, drive.brake, state.cockpit, drive.travel);
  vehicle.invalidateMirrors();
  props.update(0, drive.s, chassis.position.x);
  updateCamera(0);
  land.update(0, camera);
  followSun();
}

// ---------------------------------------------------------------- 相机
const forward = new THREE.Vector3();
const offset = new THREE.Vector3();
const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const lookQuat = new THREE.Quaternion();
const framing = { fov: 46, pitch: 0, height: 4.4, back: 12.8 };

function carHeading() {
  forward.set(0, 0, -1).applyQuaternion(chassis.quaternion);
  return Math.atan2(forward.x, -forward.z);
}

// 由屏幕构图反解追车机位（屏幕 y 自上而下 0..1）：地平线、车底、车顶中部各落在指定高度。
function computeFraming(aspect) {
  const narrow = clamp((1.3 - aspect) / 0.8, 0, 1);
  const mix = THREE.MathUtils.lerp;
  const fov = mix(46, 58, narrow);
  const horizonY = mix(0.375, 0.37, narrow);
  const bottomY = mix(0.85, 0.76, narrow); // 竖屏抬高车身，给触屏按钮留位置
  const roofY = mix(0.55, 0.54, narrow);
  const half = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const pitch = Math.atan((0.5 - horizonY) * 2 * half);
  const slope = (y) => Math.tan(pitch + Math.atan((y - 0.5) * 2 * half));
  const bottom = slope(bottomY), roof = slope(roofY);
  const roofOffset = 2; // 车顶中部距车尾约 2 m
  const rear = (CAR_HEIGHT + roof * roofOffset) / (bottom - roof);
  Object.assign(framing, { fov, pitch, height: bottom * rear, back: rear + CAR_HALF_LENGTH });
}

function applyLens() {
  if (state.photo) return photo.lens();
  camera.fov = state.walking?69:state.cockpit ? COCKPIT_FOV : framing.fov;
  camera.near = state.cockpit||state.walking ? COCKPIT_NEAR : CHASE_NEAR;
  camera.updateProjectionMatrix();
}

function updateCamera(dt, exterior = false) {
  const car = chassis;
  if(state.walking){
    walk.camera(camera,settings.motion);camp.camera(camera);camera.updateMatrixWorld();sky.position.copy(camera.position);return;
  }
  if (state.photo && !exterior) {
    photo.update(dt);
    camera.updateMatrixWorld();
    sky.position.copy(camera.position);
    return;
  }
  if (drag.id === null && !frozen()) {
    view.idle += dt;
    if (view.idle > 1.2 && !(state.autopilot && state.cockpit)) {
      view.yaw = approach(view.yaw, 0, 2.4, dt);
      view.pitch = approach(view.pitch, 0, 2.4, dt);
    }
  }
  view.heading = wrapAngle(view.heading + wrapAngle(carHeading() - view.heading) * (1 - Math.exp(-5 * dt)));
  view.pivotY = approach(view.pivotY, car.position.y + PIVOT_HEIGHT, 9, dt);
  view.lag = approach(view.lag, clamp(drive.speed * 0.03, -0.3, 0.9), 2.5, dt);

  if (state.drone) {
    if (state.drone === 2 && !frozen()) state.orbit = wrapAngle(state.orbit + dt * 0.24);
    const yaw = view.yaw - view.heading + state.orbit;
    const overhead = state.drone === 3;
    const distance = (overhead ? 85 : state.drone === 2 ? 24 : 36) * view.zoom;
    const angle = clamp((overhead ? 1.48 : 0.44) - view.pitch, 0.16, 1.55);
    offset.set(0,0,distance).applyEuler(lookEuler.set(-angle, yaw, 0));
    camera.position.set(car.position.x,view.pivotY,car.position.z).add(offset);
    camera.position.y = Math.max(camera.position.y, heightAt(camera.position.x,camera.position.z)+2);
    camera.lookAt(car.position.x,view.pivotY,car.position.z);
    if (state.drone === 1) camera.rotateX(0.15);
  } else if (state.cockpit && !exterior) {
    car.updateWorldMatrix(true, false);
    const detail=vehicle.views?.[view.detail-1];
    camera.position.copy(detail?.eye ?? vehicle.eye);
    // Both front seats share the same rail height and longitudinal position.
    if (state.passenger && !detail) camera.position.x *= -1;
    if(!detail){camera.position.y+=tour.cfg.seatHeight;camera.position.z+=tour.cfg.seatSlide;}
    camera.position.applyMatrix4(car.matrixWorld);
    const glance = frozen() ? 0 : Number(held.has('KeyQ')) - Number(held.has('KeyE'));
    if (glance) {
      view.yaw = view.pitch = 0;
      view.idle = 0;
    }
    view.glance = approach(view.glance, glance, 13, dt);
    if (Math.abs(view.glance) < 0.001) view.glance = 0;
    const weight = Math.abs(view.glance), left = view.glance > 0;
    const nearMirror = left !== state.passenger;
    const assist=detail||settings.motion==='off'?0:(1-weight)*(settings.motion==='mild'?.35:1);
    const speed=Math.abs(drive.speed);
    const focusS=drive.s+Math.min(38,7+speed);
    const bend=wrapAngle((path?path.heading(focusS):Math.atan((roadX(focusS+2)-roadX(focusS-2))/4))-carHeading());
    let lead=drive.branch||drive.offroad||state.passenger?0:-clamp(bend*.38,-.13,.13)*Math.min(1,speed/7);
    if(state.passenger && (state.film||tour?.cfg.style==='tour')){
      const i=stageAt(drive.s),d=drive.s-stages[i].s-(i?390:315);
      lead=[1,-1,1,-1,-1,1,-1,1,-1][i]*.84*Math.exp(-((d/75)**2));
    }
    if(Math.abs(view.yaw)>.05||drag.id!==null)lead=0;
    view.lead=approach(view.lead||0,lead,2.1,dt);
    view.speedLens=approach(view.speedLens||0,clamp((speed-8)*.18,0,4),2.8,dt);
    const fov = detail ? THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(detail.fov/2))*Math.max(1,1.56/camera.aspect))) : COCKPIT_FOV + assist*view.speedLens - weight*(nearMirror ? 33 : 42);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    const strength=assist;
    const {surge,sway,bounce}=drive.motion;
    camera.position.add(offset.set(-0.025*sway,0.012*bounce,0.032*surge).multiplyScalar(strength).applyQuaternion(car.quaternion));
    const aim = vehicle.glance?.[nearMirror ? 0 : 1];
    const mirrorYaw = (left ? 1 : -1)*Math.abs(aim?.yaw ?? (nearMirror ? 0.735 : 1.09));
    lookEuler.set(THREE.MathUtils.lerp((detail?.pitch ?? (state.passenger ? -0.125 : vehicle.pitch ?? COCKPIT_PITCH)) + view.pitch, aim?.pitch ?? (nearMirror ? -0.134 : -0.084), weight)+strength*(0.014*surge+0.006*bounce),
      THREE.MathUtils.lerp(view.yaw+strength*view.lead, mirrorYaw, weight), 0.018*strength*sway);
    camera.quaternion.copy(car.quaternion).multiply(lookQuat.setFromEuler(lookEuler));
  } else {
    const yaw = view.yaw - view.heading;
    offset.set(0, framing.height - PIVOT_HEIGHT, framing.back + view.lag).multiplyScalar(view.zoom);
    offset.applyEuler(lookEuler.set(view.pitch, yaw, 0));
    camera.position.set(car.position.x, view.pivotY, car.position.z).add(offset);
    let tilt = view.pitch - framing.pitch;
    const floor = heightAt(camera.position.x, camera.position.z) + 0.9;
    if (camera.position.y < floor) {
      tilt -= Math.atan2(floor - camera.position.y, Math.max(1, Math.hypot(offset.x, offset.z)));
      camera.position.y = floor;
    }
    camera.rotation.set(tilt, yaw, 0, 'YXZ');
  }
  camera.updateMatrixWorld();
  sky.position.copy(camera.position);
}

// ---------------------------------------------------------------- 天空与光照
function createSky(panorama) {
  const material = new THREE.ShaderMaterial({
    uniforms: { panorama: { value: panorama }, ...skyUniforms },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w;
      }`,
    fragmentShader: /* glsl */`
      uniform sampler2D panorama;
      ${skyGLSL}
      varying vec3 vDir;
      void main() {
        vec3 dir = normalize(vDir);
        vec2 uv = vec2(
          fract(0.5 + atan(dir.x, -dir.z) / 6.2831853),
          0.5 + asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265
        );
        uv = skyUV(uv);
        // u 回绕处的导数要折回来，否则 mipmap 会在接缝画出一条线
        vec2 dx = dFdx(uv), dy = dFdy(uv);
        dx.x -= floor(dx.x + 0.5);
        dy.x -= floor(dy.x + 0.5);
        gl_FragColor = textureGrad(panorama, uv, dx, dy);
        gl_FragColor.rgb = skyLight(dir,uv.x,gl_FragColor.rgb);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthTest: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), material);
  mesh.name = 'sky';
  // 不透明物体先写深度，跳过被山体、座舱等遮住的天空着色。
  mesh.renderOrder = 10000;
  mesh.frustumCulled = false;
  // 倒影等其他相机渲染时，天空球也以当前相机为中心
  mesh.onBeforeRender = (_renderer, _scene, activeCamera) => {
    mesh.position.setFromMatrixPosition(activeCamera.matrixWorld);
    mesh.updateMatrixWorld();
  };
  return mesh;
}

// three 的等距柱状取样是 u = 0.5 + atan(z, x) / 2π，比天空的约定小 0.25，
// 所以缩小后的环境贴图要把原图整体左移四分之一宽，反射方向才与天空一致。
function createEnvironment(panorama) {
  const width = 1024, height = 512;
  const small = document.createElement('canvas');
  small.width = width;
  small.height = height;
  const g = small.getContext('2d');
  g.drawImage(panorama.image, -width / 4, 0, width, height);
  g.drawImage(panorama.image, (width * 3) / 4, 0, width, height);
  const texture = new THREE.CanvasTexture(small);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

function createLights() {
  fill = new THREE.HemisphereLight(0xdce8ff, isPass ? 0xa4acb7 : 0x94795c, 1.45);
  scene.add(fill);
  sun = new THREE.DirectionalLight(isPass ? 0xfff8ef : 0xffefd8, isPass ? 1.94 : 2.1);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -SHADOW_SPAN / 2, right: SHADOW_SPAN / 2, top: SHADOW_SPAN / 2, bottom: -SHADOW_SPAN / 2,
    near: 1, far: SUN_DISTANCE * 2,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.00025;
  sun.shadow.normalBias = 0.035;
  scene.add(sun, sun.target);
}

const lightRight = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
const lightUp = new THREE.Vector3().crossVectors(SUN_DIR, lightRight);

// 阴影框跟车；按阴影贴图的纹素对齐移动，避免行驶时阴影边缘闪烁。
function followSun(position=chassis.position) {
  lightRight.set(SUN_DIR.z,0,-SUN_DIR.x).normalize();
  lightUp.crossVectors(SUN_DIR,lightRight);
  const texel = SHADOW_SPAN / sun.shadow.mapSize.x;
  const target = sun.target.position.copy(position);
  const r = target.dot(lightRight), u = target.dot(lightUp);
  target.addScaledVector(lightRight, Math.round(r / texel) * texel - r);
  target.addScaledVector(lightUp, Math.round(u / texel) * texel - u);
  sun.position.copy(target).addScaledVector(SUN_DIR, SUN_DISTANCE);
}

// ---------------------------------------------------------------- 循环
let cruiseTrim = 0.12;
function simulate(dt, controls) {
  const running = !frozen();
  if (running) {
    if(state.film)cut();
    journey.advance(dt,drive,settings.life);
    roadLife.step(dt,drive,chassis,settings,state.autopilot);
    if(state.walking){
      if(!camp.seated)walk.step(dt,controls);
      camp.update();
      drive.step(dt,{hand:true});
      updateEnvironment(dt,drive,vehicle);vehicle.update(dt,0,0,false,false,drive.travel);
      props.update(dt,drive.s,chassis.position.x);
      return;
    }
    const from = drive.s;
    if (state.autopilot) {
      const manual = controls.left || controls.right || controls.gas || controls.back || controls.hand ||
        Math.abs(controls.steer || 0)>0.04 || controls.throttle>0.04 || controls.brake>0.04;
      if (manual || drive.offroad || drive.power.locked || drive.speed < -0.3) {
        stopAutopilot();
        ui.toast(manual ? '已接管 · 手动驾驶' : (mobile?'已退出自动驾驶 · 点击回正':'已退出自动驾驶 · 按 R 回正'));
      } else {
        const wasStopped=pilot.dwell>0;
        controls=pilot.controls(dt,drive,chassis.position.x,carHeading(),vehicle.chassis.wheelbase,state.target,pilot.destination?'off':settings.stops,state.film?'tour':tour.cfg.style);
        if(!wasStopped && pilot.dwell)ui.toast(mobile?'观景停留 12 秒 · 轻踩油门接管':'观景停留 12 秒 · 按 O 拍照 · 轻踩油门接管');
      }
    }
    // 巡航仅接管纵向输入，沿用原车的制动、坡度、牵引力和悬架模型。
    if (state.cruise && (controls.back || controls.brake || controls.hand || drive.offroad || drive.speed < -0.3)) {
      state.cruise = false;
      ui.toast('已取消巡航');
    }
    if (state.cruise && !controls.gas && !controls.throttle) {
      const error = state.target / 3.6 - drive.speed;
      if (Math.abs(error) < 1) cruiseTrim = clamp(cruiseTrim + error * dt * 0.6, 0, 0.94);
      const demand = cruiseTrim + error * 0.55;
      controls = { ...controls, automatic:true, throttle: clamp(demand, 0, 1), brake: clamp(-demand * 0.45, 0, 0.45) };
    }
    if(!state.finished && !state.autopilot && drive.traffic.stop && drive.speed>=0 && !controls.back)
      controls={...controls,throttle:0,gas:false,brake:1,pedalBrake:true};
    drive.step(dt, state.finished ? STOP_INPUT : controls);
    if(!state.finished)tour.tick(dt);
    if(state.autopilot && pilot.parked && Math.abs(drive.speed)<.05){
      stopAutopilot();
      if(drive.engine.phase==='running')drive.ignition();
      ui.toast('已停靠 '+pilot.destination.name+' · 打开旅途使用服务');
    }
    tracks.update(drive);
    if (!state.finished) {
      if (drive.engine.phase!=='off' && !music.started && (controls.gas || controls.throttle > 0.1)) music.drive();
      if (Math.abs(drive.speed) > 0.2) state.started = true;
      if (state.started) state.seconds += dt;
      if (drive.s >= FINISH_S) {
        tour.finish();
        stopAutopilot();
        state.cruise = false;
        state.finished = true;
        drive.finished = true;
        syncSound();
      }
      state.world=drive.elapsed;
      journal.track(state, drive, dt, from);
    }
    updateEnvironment(dt, drive, vehicle);
    vehicle.update(dt, drive.speed, drive.steer, drive.brake, state.cockpit, drive.travel);
    vehicle.weathering(dt,drive,state.cockpit);
    props.update(dt, drive.s, chassis.position.x);
  }
}

function step(dt) {
  if (!state.ready || !(dt > 0)) return;
  let controls = readGamepad(dt);
  if(phone){
    const steer=phone.sample(!frozen()&&!state.finished&&!state.walking,drive);
    if(steer&&!controls.steer&&!controls.left&&!controls.right)controls={...controls,steer};
  }
  const count = Math.max(1, Math.ceil(dt / SIM_DT - 1e-6));
  for (let i = 0; i < count; i++) simulate(dt / count, controls);
  tour.update(dt,frozen());
  if(!frozen())equipment.update(dt,settings,state,vehicle);
  rig.haptics(tour.cfg,drive,!frozen()&&!state.finished);
  // 相机与可见性只需按显示帧更新一次。
  guide.update(dt,drive.s,frozen());
  updateCamera(dt);
  if(path?.sward){
    const {x,y,z}=camera.position;
    const margin=path.shoreDistance?.(x,z);
    const field=drive.soundscape??={};
    field.shore=margin==null?Math.max(0,1-Math.abs(y-waterLevel)/15):Math.max(0,1-Math.max(0,margin)/150);
    field.ridge=clamp((route.altitude(drive.s)-4780)/410,0,1);
    field.grass=path.sward(x,z);
  }
  land.update(frozen() ? 0 : dt, camera);
  followSun();
  updateUI();
}

function updateUI() {
  if (!state.ready) return;
  if(state.finished&&route.sheet?.namco)document.getElementById('arrive-walk').disabled=Math.abs(drive.speed)>.08;
  routePhotos?.(drive.s,frozen()||state.hidden||state.walking||state.finished);
  ui.update({
    s: drive.s, x: chassis.position.x, lateral:drive.lateral, startMeters: state.startMeters,
    photo: state.photo, atlas: state.atlas, drone: state.drone, target: state.target, cruise: state.cruise,
    speed: drive.speed, engine:drive.engine, sky:drive.sky, surface:drive.surface.label,
    offroad: drive.offroad, branch: drive.branch,
    seconds: state.seconds,
    cockpit: state.cockpit, autopilot:state.autopilot, passenger:state.passenger, detail:view.detail,
    muted: state.muted,
    paused: state.paused,
    choosing: state.choosing,
    finished: state.finished,
    hidden: state.hidden,
    heading: carHeading(),
    lights: drive.lights, wipers: drive.wipers,
    tripInfo: [drive.traffic?.notice||'',drive.power.absActive?'ABS':'',drive.power.espActive?'ESP':'',drive.power.diffActive?'差速锁':'',
      drive.power.mode!=='road'?modes[drive.power.mode].name:'',
      drive.power.descent?(drive.power.assisting?'缓降中':'缓降待命'):'',
      drive.blockedTerrain?'地形限制 · R 回正':drive.explore?'离路探索':'',tour.cfg.fuel<8?'余油 '+tour.cfg.fuel.toFixed(1)+' L':'',
      state.autopilot&&pilot.destination?'前往 '+pilot.destination.name:''].filter(Boolean).join(' · '),
    gamepad: pad.connected,
    padType: pad.type,
  });
}

function render() {
  outposts.update(drive);
  journey.update(drive,QUALITY[settings.quality].detail);
  relief.update?.(drive.s);
  nature(path?drive.s:-camera.position.z,QUALITY[settings.quality].detail,drive,path?drive.lateral:state.walking?camera.position.x:chassis.position.x,camera);
  if (state.photo) return photo.render();
  vehicle.weathering(0,drive,state.cockpit);
  equipment.update(0,settings,state,vehicle);
  equipment.reflect(vehicle,state,settings);
  reflectLake(renderer,camera,QUALITY[settings.quality].detail);
  cinema(settings,state,vehicle,drive);
  if(state.film)album.auto(canvas);
  if(!state.cockpit)equipment.parking(state);
  // 后视镜只在车内刷新（限频在 vehicle 内），放在主画面之后以复用本帧阴影。
  if (!state.cockpit) return;
  const firstMirrorFrame = vehicle.renderMirrors(renderer, scene, camera, performance.now(), frozen());
  sky.position.copy(camera.position); // 天空球跟随过后置相机，移回主相机
  sky.updateMatrixWorld();
  if (firstMirrorFrame) cinema(settings,state,vehicle,drive);
  equipment.parking(state); // 刚进车内：本帧就显示镜像
}

// One on-demand shot while the game is paused. Never reset the car or
// mutate the player's station, weather, save, elapsed time or camera.
function leaveReference(){
  sky.position.copy(camera.position);sky.updateMatrixWorld();followSun();
  land.update(0,camera);props.update(0,drive.s);relief.update(drive.s);render();
}
function siteView(name){
  const node=scene.getObjectByName('沿途实拍校准').children.find(n=>n.name===name);
  if(!node)throw Error('该取景点没有可用地标');
  const village=name==='云加村',town=name==='纳木湖镇',lake=name==='班公湖';
  const eye=node.localToWorld(new THREE.Vector3(...(village?[39,72,117]:town?[2,2.2,10]:lake?[4,3.1,10]:[10,7,26])));
  eye.y=Math.max(eye.y,path.height(eye.x,eye.z)+2.5);
  const s=node.userData.station;
  const target=node.position.clone();target.y+=town?2.3:1.65;
  const dir=target.clone().sub(eye);
  return {eye,target,s,label:name,fov:village?62:51,altitude:route.altitude(s)+eye.y-route.roadY(s),
    yaw:(360+THREE.MathUtils.radToDeg(Math.atan2(dir.x,-dir.z)))%360,
    pitch:THREE.MathUtils.radToDeg(Math.atan2(dir.y,Math.hypot(dir.x,dir.z))),
    detail:'地图标注附近的模拟外观，建筑布局和尺寸为估算。'};
}
function renderReference(photo,spot,output,fromCamera,north=false,site=null){
  const {eye,target,s,fov,label,detail,yaw,pitch,altitude}=site?siteView(site):route.sheet.ranges?
    rangeView(photo,fromCamera,north):referenceView(photo,spot,fromCamera);
  const aspect=clamp(photo.aspect??4/3,.66,2.45);
  const cam=north?new THREE.OrthographicCamera(-960,960,960,-960,.18,8000):new THREE.PerspectiveCamera(fov,aspect,.18,FAR);
  if(north)cam.up.set(0,0,-1);
  const fog=scene.fog.density,skyVisible=sky.visible,ridgeVisible=relief.ridge.visible;
  cam.layers.enable(1);cam.position.copy(eye);cam.lookAt(target);cam.updateMatrixWorld();
  const w=Math.min(Math.floor(canvas.height*aspect),canvas.width,mobile?720:1056);
  const h=Math.floor(w/aspect),dpr=renderer.getPixelRatio();
  const previous=renderer.getViewport(new THREE.Vector4());
  const buffer=renderer.getRenderTarget(),visible=chassis.visible;
  const shadow=scene.getObjectByName('drive-contact-shadow'),wasVisible=shadow?.visible;
  try{
    chassis.visible=false;
    if(shadow)shadow.visible=false;
    if(north){scene.fog.density=0;sky.visible=relief.ridge.visible=false;}
    land.update(0,north?{position:target}:cam);props.update(0,s);relief.update(s);
    nature(s,QUALITY[settings.quality].detail,drive,0,cam);
    sky.position.copy(eye);sky.updateMatrixWorld();followSun(eye);
    renderer.setRenderTarget(null);renderer.setViewport(0,0,w/dpr,h/dpr);
    renderer.render(scene,cam);
    output.width=w;output.height=h;
    output.getContext('2d').drawImage(canvas,0,canvas.height-h,w,h,0,0,w,h);
  }finally{
    scene.fog.density=fog;sky.visible=skyVisible;relief.ridge.visible=ridgeVisible;
    if(shadow)shadow.visible=wasVisible;
    chassis.visible=visible;renderer.setRenderTarget(buffer);renderer.setViewport(previous);
    // The driving loop is paused while this modal is open. Retain the
    // preview tiles for nearby photos and restore the road once on exit.
  }
  const fit=!site&&route.sheet.ranges&&!fromCamera&&!north?measureFrame(photo,scene,cam,label):null;
  return {label,detail,yaw,pitch,fov,altitude,fit};
}

function resize() {
  const width = window.innerWidth || 1, height = window.innerHeight || 1;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY[settings.quality].pixels)*resolution);
  renderer.setSize(width, height);
  camera.aspect = width / height;
  computeFraming(camera.aspect);
  applyLens();
}

function fail(error) {
  failed = true;
  console.error(error);
  ui.error(error?.message || String(error));
}

// ---------------------------------------------------------------- 启动
async function boot({fresh=false,seat='manual'}={}) {
  const progress=(label,percent)=>{
    document.getElementById('loader-text').textContent=label;
    document.getElementById('loader-progress').value=percent;
  };
  progress('正在准备车辆与天空',15);
  if(typeof __MOBILE__!=='undefined'&&__MOBILE__){
    const {installMobile}=await import('./mobile/controls.js');
    performanceReadout.hidden=settings.showFPS!=='on';
    phone=installMobile({action,state,settings,canvas,view,drag,toast:ui.toast});
    if(!window.WebGL2RenderingContext)throw Error('此系统浏览组件不支持 WebGL 2，请更新系统浏览组件后重试。');
  }
  renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile||settings.quality==='ultra', powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  // The world root never moves. Dynamic descendants still update normally.
  scene.matrixAutoUpdate = false;
  scene.fog = isPass ? new THREE.FogExp2(0xc2d4e5, 0.00125) : new THREE.FogExp2(0xb5b5b2, 0.0011);
  camera = new THREE.PerspectiveCamera(46, 1, CHASE_NEAR, FAR);
  // Layer 1 contains sub-pixel details omitted from the mirror cameras.
  camera.layers.enable(1);

  const [panorama] = await Promise.all([
    new THREE.TextureLoader().loadAsync(assets['sky.webp']),
    settings.car==='tank300'?prepareTank():null,
  ]);
  panorama.colorSpace = THREE.SRGBColorSpace;
  panorama.wrapS = THREE.RepeatWrapping;
  initAtmosphere(panorama.image);
  sky = createSky(panorama);
  scene.add(sky);
  scene.environment = createEnvironment(panorama);
  createLights();
  cinema=createCinema(renderer,scene,camera,sun);

  progress('正在构建道路与地形',42);
  land = await createTerrain(scene, assets, panorama,renderer);
  progress('正在铺设远山与沿途景物',66);
  relief = await createRelief(scene,assets,land.rock,land.dem);
  reflectLake = lakeReflection(sky,relief.ridge,land.water);
  nature = await createNature(scene,assets);
  tracks = createTracks(scene,chassis);
  journey = createJourney(scene);
  const sites=route.sheet?.namco?createNamcoLandmarks(scene,land,assets['namco-52543326.jpg']):rangeLandmarks(scene,assets,land);
  props = path ? createPassDetails(scene,land,sites) : createLandmarks(scene, land.rock);
  progress('正在准备座舱和驾驶系统',83);
  attachVehicle();
  scene.add(chassis);
  updateEnvironment = environment(scene, sun, fill, chassis, land);
  outposts=createOutposts(scene);
  roadLife=createRoadLife(scene);
  const obstacles=[...roadLife.obstacles,...outposts.obstacles,...(land.obstacles ?? []), ...(props.obstacles ?? []), ...journey.obstacles];
  drive=createDrive(scene,chassis,obstacles,assets['motor.wav']);
  equipment=createEquipment(scene,chassis,drive,renderer);
  const outdoor=path?obstacles.map(o=>({...path.point(-o.z,o.x),r:o.r})):obstacles;
  if(sites)outdoor.push(...sites.walking);
  walk=createWalk(chassis,outdoor,()=>action('walk'));
  document.getElementById('arrival-views').addEventListener('click',e=>{
    if(e.target.tagName==='BUTTON'&&state.walking){camp.fold();updateCamera(0);land.update(0,camera)}
  });

  album=memories(journal,state,drive,save,ui.toast);
  const morning=()=>{
    if(settings.time==='cycle')drive.elapsed+=720-drive.elapsed%720+15;
    else {drive.elapsed+=240;configure('time','dawn');}
    settle();
  };
  camp=createCamp(scene,drive,walk,chassis,outdoor,{record:msg=>tour.log(msg),morning,
    photo:()=>{render();album.capture(canvas);}});
  tour=createTour({drive,car:chassis,state,journal,settings,save,film:filmMode,album,walk:()=>action('walk'),
    toast:ui.toast,close:()=>action('tour'),refresh:()=>{stopAutopilot();drive.reset(drive.s,drive.branch);settle();},
    rest(){
      stopAutopilot();state.cruise=false;
      if(drive.engine.phase==='running')drive.ignition();
      morning();
    },
    navigate(site){
      const passenger=state.passenger;
      stopAutopilot();
      if((drive.branch && (drive.s<site.spur.start || drive.s>site.s-18)) ||
         (!drive.branch && drive.s>site.spur.start-12) || drive.offroad || drive.speed<-.05){
        restart(site.spur.start-95,false,drive.elapsed);
      }
      if(drive.engine.phase==='off')drive.ignition();
      selectSeat(passenger,site);
    },
    depart(world,seat,cockpit){
      restart(0,false,world);
      if(seat==='driver'||seat==='passenger')selectSeat(seat==='passenger');
      else if(cockpit)action('camera');
    }
  });
  drive.changeMode=tour.mode;
  photo = createPhotography(renderer, scene, camera, chassis, album);
  applyQuality();
  window.addEventListener('resize', () => {
    resize();
    updateCamera(0);
    if (testMode) render();
  });
  canvas.addEventListener('webglcontextlost', () => fail(new Error('图形上下文丢失，请重新载入页面')));

  const entered = new URL(location.href);
  if(path&&entered.searchParams.has('resumeAt')){
    const m=Number(entered.searchParams.get('resumeAt'));
    if(Number.isFinite(m))Object.assign(journal.resume,{s:route.station(clamp(m,0,route.total)),branch:false,start:m,seconds:0});
    entered.searchParams.delete('resumeAt');history.replaceState(null,'',entered);
  }
  if(fresh)Object.assign(journal.resume,{s:0,start:0,branch:false,world:0,seconds:0});
  restart(journal.resume.s, journal.resume.branch, journal.resume.world);
  state.seconds = journal.resume.seconds;
  state.started = state.seconds > 0;
  state.startMeters = journal.resume.start;
  if(route.sheet?.namco){
    document.getElementById('arrive-walk').hidden=false;
    document.getElementById('walk-return').textContent='返回车辆';
  }
  if(route.sheet?.namco||route.sheet?.ranges){
    try{
      const {createRoutePhotos}=await import('./model/route-photos.js');
      routePhotos=await createRoutePhotos({route,action,state,jump,assets,compare:renderReference,restore:leaveReference});
    }catch(error){console.warn('沿途实拍未载入',error)}
  }
  state.ready = true;
  const connected=tour.arrival();
  if(!connected&&seat!=='manual'){
    if(drive.engine.phase==='off')drive.ignition();
    selectSeat(seat==='passenger');
  }
  progress('正在准备首帧画面',94);
  if(connected)ui.toast('已进入 '+route.title+' · 点击画面恢复声音');
  if (!connected && journal.resume.s > 1) ui.toast(mobile?'已恢复行程 · 轻触小地图查看全程':'已恢复行程 · 按 N 查看地图与选段');
  updateUI();
  render();
  vehicle.prewarmMirrors(renderer, scene);
  save();
  progress('准备出发',100);
  ui.ready();

  if (testMode) {
    window.game = {
      drive, car: chassis, camera, scene, renderer, input, action, step, render, configure, settings, state, route, pilot, tour,
      reset(s = 0) {
        restart(s);
        updateUI();
      },
    };
    return;
  }

  let last = performance.now(), due=last;
  const frame = (now) => {
    if (failed) return;
    if(routePhotos?.showing()){
      last=due=now;requestAnimationFrame(frame);return;
    }
    const target=mobile&&settings.limit==='balanced'?30:60;
    if(mobile){
      const interval=1000/(frozen()?15:target);
      if(now+1<due){requestAnimationFrame(frame);return}
      due=now-due>interval?now+interval:due+interval;
    }
    if (!performanceReadout.hidden) reportFrame(now);
    const dt = clamp((now - last) / 1000, 0, 0.1);
    last = now;
    try {
      if(!frozen()&&settings.resolution==='auto'&&dt>0){
        frameCost+=dt;
        if(++frames===(mobile?target*2:100)){
          const scale=mobile
            ?clamp(resolution+(frameCost>2.28?-.09:frameCost<2.06?.03:0),.7,1)
            :clamp(resolution+(frameCost>2.3?-.09:frameCost<1.82?.035:0),.63,1);
          if(scale!==resolution){resolution=scale;resize();}
          frameCost=frames=0;
        }
      }
      step(dt);
      render();
    } catch (error) {
      fail(error);
      return;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

export function start(trip){
  return boot(trip).catch(fail);
}
