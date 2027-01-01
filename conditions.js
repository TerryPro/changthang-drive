import * as THREE from 'three';
import { atmosphere } from './atmosphere.js';
import { route, path, LENGTH, stages, isPass, lineup } from './route.js';
import { preference } from './journal.js';
import { climate } from './experience.js';

export const options = {
  car: { label: '车辆', values: { expedition: '经典探险车', tank300: '坦克 300' } },
  weather: { label: '天气', values: { clear: '晴天', cloud: '阴天', rain: '降雨', snow: '飘雪', fog: '浓雾', dynamic:'动态',regional:'分区',storm:'雷雨',blizzard:'暴雪',hail:'冰雹',dust:'沙尘' } },
  lights: { label: '车灯', values: { auto: '自动', low: '近光', high: '远光', fog: '雾灯', off: '关闭' } },
  wipers: { label: '雨刷', values: { auto: '自动', slow: '慢速', fast: '快速', off: '关闭' } },
  time: { label: '时间', values: { auto: '自动', dawn: '清晨', day: '白天', dusk: '黄昏', night: '夜晚', cycle:'循环' } },
  life:{label:'沿途',values:{active:'交通与动物',ambient:'背景车流',quiet:'安静观景'}},
  optics:{label:'影调',values:{film:'电影光影',native:'轻量'}},
  resolution:{label:'分辨率',values:{auto:'自适应',fixed:'固定'}},
  paint:{label:'车漆',values:{orange:'熔岩橙',white:'雪白',black:'曜黑',grey:'岩灰'}},
  quality: { label: '画质', values: { low: '低', medium: '中', high: '高', ultra: '极致' } },
  alignment: { label:'线路', values:{ scenic:'精华驾驶', original:'原长驾驶', highlights:'V5 风景线', classic:'经典原创', geo:'地理改编' } },
  stops: { label:'观景', values:{ slow:'自动减速', park:'停留 12 秒', off:'不停留' } },
  guide: { label:'导览', values:{ off:'关闭', text:'字幕', voice:'语音与字幕' } },
  windows: { label:'车窗', values:{ closed:'关闭', open:'降下' } },
  motion: { label: '体感', values: { normal:'标准', mild:'轻微', off:'关闭' } },
};
export const settings = {};
const localTank = typeof __LOCAL_TANK__ !== 'undefined' && __LOCAL_TANK__;
if (localTank) options.car.values.tank300 = '坦克 300 · 写实版';
for (const [key, { values }] of Object.entries(options)) {
  settings[key] = key==='alignment'?lineup:preference(key, values,key==='life'&&['classic','geo'].includes(lineup)?'ambient': key === 'car' && localTank ? 'tank300' : key === 'quality' ? 'high' : Object.keys(values)[0]);
}

export const skyUniforms = {
  ...atmosphere,
  dusk: { value: 0 }, dawn: { value: 0 }, night: { value: 0 },
  clouds: { value: 0 },bow:{value:0},lightning:{value:0},dustSky:{value:0},cloudSteps:{value:0}, haze: { value: new THREE.Color() },
};

// 相机周围循环的雨丝和雪片，顶点以世界坐标计算，车辆前进时会穿过它们。
function precipitation(scene) {
  const count = 5200;
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry());
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3));
  geometry.instanceCount = count;
  const uniforms = { elapsed: { value: 0 }, hailstone:{value:0},blowing:{value:0},snowing: { value: 0 }, brightness: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec3 seed;
      uniform float elapsed, snowing,hailstone,blowing;
      varying float alpha;
      varying vec2 local;
      void main() {
        vec3 span = vec3(44.0,20.0,44.0);
        vec3 velocity = mix(vec3(-2.0,-22.0,1.2),vec3(1.45,-2.9,0.55), snowing);
        vec3 p = seed * span + elapsed * velocity * (0.83 + 0.37*seed.y);
        p.x += blowing*(elapsed*14.+seed.z*9.);
        p.y -= hailstone*elapsed*7.;
        p.x += snowing * sin(elapsed * 1.7 + 54.0 * seed.x);
        vec3 offset = mod(p - cameraPosition + span * 0.5, span) - span * 0.5;
        float d = length(offset);
        alpha = smoothstep(1.45,3.2,d) * (1.0 - smoothstep(14.0,22.0,d));
        vec4 view = viewMatrix * vec4(cameraPosition + offset, 1.0);
        vec2 size = mix(vec2(0.016,0.42),vec2(0.066),snowing);
        size=mix(size,vec2(.033,.088),hailstone);
        size=mix(size,vec2(.39,.025),blowing*(1.-snowing));
        vec2 xy = position.xy * size * (0.7 + seed.z * 0.7);
        xy.x += xy.y * (1.0 - snowing) * 0.1;
        view.xy += xy;
        local = position.xy;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */`
      varying float alpha;
      varying vec2 local;
      uniform float snowing, brightness,blowing;
      void main() {
        float a = alpha * (1.0 - smoothstep(0.16,0.5,length(local))) * mix(0.39,0.92,snowing);
        gl_FragColor = vec4(mix(vec3(.79,.9,1.),vec3(.64,.38,.16),blowing*(1.-snowing)) * brightness,a);
        #include <colorspace_fragment>
      }`,
  });
  const particles = new THREE.Mesh(geometry, material);
  particles.name = 'precipitation';
  particles.frustumCulled = false;
  particles.renderOrder = 5;
  scene.add(particles);
  return (dt, {rain,snow,night,hail=0,dust=0,blast=0}) => {
    geometry.instanceCount = Math.round(count*Math.max(rain,snow,dust));
    uniforms.hailstone.value=hail;
    uniforms.blowing.value=Math.max(dust,blast);
    particles.visible = geometry.instanceCount>0;
    if (!particles.visible) return;
    uniforms.elapsed.value += dt;
    uniforms.snowing.value = Number(snow>0);
    uniforms.brightness.value = 1-0.65*night;
  };
}

// 灯光投影纹理。近光左低右高，远光集中照向前方，雾灯压低并向两侧铺开。
function beamPattern(mode) {
  const n = 128, data = new Uint8Array(n*n*4);
  for (let j=0; j<n; j++) for (let i=0; i<n; i++) {
    const x = (i+0.5)/n*2-1, y = (j+0.5)/n*2-1;
    const cutoff = mode === 'low' ? 0.075 + THREE.MathUtils.smoothstep(x, -0.14, 0.28)*0.055
      : mode === 'high' ? 0.32 : 0.12;
    const edge = 1 - THREE.MathUtils.smoothstep(y, cutoff-0.07, cutoff+0.025);
    const hot = Math.exp(-x*x*5 - y*y*8);
    const brightness = (0.025 + 0.975 * edge) * (0.58 + 0.42*hot);
    const k = (j*n+i)*4;
    data[k] = data[k+1] = data[k+2] = Math.round(255*brightness);
    data[k+3] = 255;
  }
  const map = new THREE.DataTexture(data, n, n);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

export function environment(scene, sun, fill, car, land) {
  const particles = precipitation(scene);
  const patterns = { low: beamPattern('low'), high: beamPattern('high'), fog: beamPattern('fog') };
  const reverse = new THREE.SpotLight(0xfffafa, 0, 16, 0.85, 0.76, 0);
  reverse.name = 'reverseBeam';
  reverse.position.set(0, 0.8, 2.57);
  reverse.target.position.set(0,-0.72,10);
  car.add(reverse, reverse.target);
  const beams = [-1, 1].map(side => {
    const light = new THREE.SpotLight(0xfff3d9, 0, 115, 0.34, 0.85, 0);
    light.position.set(side*0.69, 0.98, -2.34);
    light.target.position.set(side*3.4, -1.3, -49);
    car.add(light, light.target);
    return light;
  });
  const amber = new THREE.Color(0xffb785), rose = new THREE.Color(0xd9aaa0);
  const moonDirection = new THREE.Vector3(-.19,.228,-1).normalize();
  const sandHaze=new THREE.Color(0xb89568);
  const haze = new THREE.Color(0xbcc9d2);
  const twilight = new THREE.Color(0x91b9ff), sunrise = new THREE.Color(0xffcf95);
  const nightFog = new THREE.Color(0x192940), dawnFog = new THREE.Color(0xe3c5b6);
  const clearDensity = path ? .00074 : isPass ? 0.00125 : 0.0011;
  return (dt, drive, vehicle) => {
    const sky = drive.sky = climate(drive.elapsed,settings.weather,settings.time,
      THREE.MathUtils.smoothstep(drive.s, stages[6].s, LENGTH-300),drive.s/LENGTH);
    const accum=drive.snowpack??0;
    drive.snowpack=Math.max(0,Math.min(1,accum+dt*(.012*sky.snow+.034*sky.blast-(1-sky.snow)*(.003+.014*sky.rain+.004*(1-sky.night)))));
    drive.dampness=Math.max(sky.rain,Math.max(0,(drive.dampness??0)-dt*.008));
    skyUniforms.cloudSteps.value=settings.optics==='film'&&settings.quality==='ultra'?1:0;
    skyUniforms.bow.value=Math.max(0,drive.dampness-sky.rain)*(1-sky.night);
    skyUniforms.dustSky.value=sky.dust;
    skyUniforms.lightning.value=sky.flash;
    const {night,dawn,dusk,clouds,rain,snow,fog:mist} = sky;
    const dark=night>0.48, wet=rain>0.05, off=drive.engine.phase==='off';
    const auto = mist>0.45 ? 'fog' : dark && !drive.traffic?.oncoming && settings.life==='active' && !wet ? 'high' : (night>0.2 || dawn>0.5 || dusk>0.6 || wet || snow>0.1) ? 'low' : 'off';
    const lamps = off ? 'off' : settings.lights === 'auto' ? auto : settings.lights;
    const wipers = off ? 'off' : settings.wipers === 'auto' ? (wet ? (Math.abs(drive.speed)>17 && rain>0.55 ? 'fast':'slow'):'off') : settings.wipers;
    const open = Number(settings.windows==='open');
    drive.openWindow = THREE.MathUtils.damp(drive.openWindow ?? open,open,4,dt);
    drive.lights = lamps;
    drive.wipers = wipers;
    atmosphere.wind.value.x += dt*(11.7+35*(sky.blast+sky.dust));
    atmosphere.wind.value.y -= dt*4.1;
    // Keep the sun, terrain shadow, cloud field and specular reflections in phase.
    const hour=sky.minutes/60, angle=(hour-12)*Math.PI/13;
    const altitude=.09+.74*Math.max(0,Math.cos(angle));
    if(path){
      // Mid-summer plateau light. Preset times denote local solar time.
      const lat=route.sheet.center[1]*Math.PI/180,decl=.30,ha=(hour-12)*Math.PI/12;
      const cos=Math.cos(ha)*Math.cos(decl);
      atmosphere.solar.value.set(-Math.sin(ha)*Math.cos(decl),
        Math.max(.04,Math.sin(lat)*Math.sin(decl)+Math.cos(lat)*cos),
        Math.sin(lat)*cos-Math.cos(lat)*Math.sin(decl));
    }else atmosphere.solar.value.set(-Math.sin(angle),altitude,-.52+.6*Math.cos(angle));
    atmosphere.solar.value.normalize().lerp(moonDirection,night).normalize();
    atmosphere.cover.value = clouds;
    atmosphere.golden.value = Math.max(+dawn, dusk) * (1-clouds);
    skyUniforms.dusk.value = dusk;
    skyUniforms.dawn.value = dawn;
    skyUniforms.night.value = night;
    skyUniforms.clouds.value = clouds;
    sun.color.setHex(isPass ? 0xfff8ef : 0xffefd8).lerp(amber, dusk);
    sun.color.lerp(sunrise,dawn).lerp(twilight,night);
    const mix=THREE.MathUtils.lerp;
    sun.intensity = mix(mix(isPass?1.94:2.1,1.22,Math.max(dawn,dusk*0.72))*(1-0.92*clouds),0.17,night);
    fill.intensity = mix((1.45-0.39*dawn)*(1-0.22*clouds),0.11,night);
    scene.environmentIntensity = mix(0.28*(1-0.52*clouds),0.018,night);
    scene.fog.density = mix(clearDensity,0.0021,Math.min(1,clouds/0.79))+0.0037*rain+0.0049*snow+0.0149*mist;
    scene.fog.color.setHex(isPass ? 0xc2d4e5 : 0xb5b5b2).lerp(rose, dusk);
    scene.fog.color.lerp(dawnFog,dawn).lerp(haze,clouds).lerp(nightFog,night);
    scene.fog.color.lerp(sandHaze,sky.dust);
    scene.fog.density+=.009*sky.blast+.013*sky.dust;
    scene.fog.color.addScalar(sky.flash*.22);
    sun.intensity+=sky.flash*1.46;
    fill.intensity+=sky.flash*.86;
    skyUniforms.haze.value.copy(scene.fog.color);
    const high = lamps === 'high', fog = lamps === 'fog';
    const output = mix(3.5,mix(isPass?29:16,10,snow),night);
    for (let i=0; i<beams.length; i++) {
      const light = beams[i], side = i ? 1 : -1;
      light.name = i ? 'rightBeam' : 'leftBeam';
      light.map = patterns[lamps] || patterns.low;
      light.distance = high ? 185 : fog ? 42 : 88;
      light.angle = high ? 0.247 : fog ? 0.56 : 0.36;
      light.color.setHex(fog ? 0xffc15d : high ? 0xf1f6ff : 0xfff1d6);
      light.intensity = lamps === 'off' ? 0 : output * (high ? 1.52 : fog ? 0.75 : 1);
      light.position.set(side * (fog ? 0.78 : 0.69), (fog ? 0.61 : 0.99) * vehicle.root.scale.y, -2.34);
      if (vehicle.beams) light.position.copy(vehicle.beams[fog ? 'fog' : 'head'][i]);
      light.target.position.set(side * (high ? 2.1 : fog ? 8 : 3.4), high ? 0.0 : fog ? -3.8 : -1.35, -49);
    }
    reverse.intensity = drive.speed < -0.3 ? (dark ? 10 : 2.8) : 0;
    vehicle.setConditions(lamps,wipers,wet,dark,drive.s,path?drive.lateral:car.position.x,drive.branch,drive);
    drive.night = dark;
    drive.grip = 1-0.27*Math.max(snow,drive.snowpack)-.16*drive.dampness-.08*sky.hail-.11*sky.dust;
    drive.precipitation = snow>0.05 ? 'snow' : wet ? 'rain' : '';
    land.weather.flowTime.value = drive.elapsed;
    land.weather.wet.value = drive.dampness;
    land.weather.flurry.value = Math.max(snow*.48,drive.snowpack);
    land.weather.daylight.value = mix(1-clouds*0.58-dusk*0.18,0.038,night);
    particles(dt,sky);
  };
}
