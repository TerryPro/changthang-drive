import * as THREE from 'three';
import { LENGTH, stages, isPass } from './route.js';

export const options = {
  car: { label: '车辆', values: { expedition: '经典探险车', tank300: '坦克 300' } },
  weather: { label: '天气', values: { clear: '晴天', cloud: '阴天', rain: '降雨', snow: '飘雪', fog: '浓雾' } },
  time: { label: '时间', values: { auto: '自动', dawn: '清晨', day: '白天', dusk: '黄昏', night: '夜晚' } },
};
const query = new URLSearchParams(location.search);
export const settings = {};
for (const [key, { values }] of Object.entries(options)) {
  const value = query.get(key);
  settings[key] = Object.hasOwn(values, value) ? value : Object.keys(values)[0];
}

export const skyUniforms = {
  dusk: { value: 0 }, dawn: { value: 0 }, night: { value: 0 },
  clouds: { value: 0 }, haze: { value: new THREE.Color() },
};

export const skyTint = /* glsl */`
  float horizon = 1.0 - smoothstep(0.02, 0.48, dir.y);
  vec3 day = gl_FragColor.rgb;
  vec3 evening = day * vec3(0.92, 0.54, 0.51)
    + vec3(0.17, 0.055, 0.043) * horizon + vec3(0.01, 0.014, 0.07);
  vec3 morning = day * vec3(0.65,0.66,0.76) + vec3(0.31,0.15,0.06)*pow(horizon,3.0);
  vec3 skyColor = mix(mix(day, evening, dusk), morning, dawn);
  float altitude = smoothstep(0.04,0.30,dir.y);
  vec3 dark = day * vec3(0.016,0.032,0.075) + vec3(0.004,0.008,0.021)*horizon;
  // 将星点固定在天球上，转向时不随屏幕移动。
  vec2 grid = dir.xz / (1.04+dir.y) * 245.0;
  vec2 cell = floor(grid);
  vec3 seed = fract(vec3(cell.xyx) * vec3(0.1031,0.1030,0.0973));
  seed += dot(seed,seed.yzx + 33.33);
  seed = fract((seed.xxy+seed.yzz)*seed.zyx);
  float point = length(fract(grid) - (0.15+0.70*seed.xy));
  float star = smoothstep(0.90,1.0,seed.z) * (1.0-smoothstep(0.025,0.22,point));
  dark += star * altitude * vec3(0.78,0.89,1.0);
  float moon = length(dir-normalize(vec3(-0.19,0.228,-1.0)));
  dark += vec3(0.76,0.85,1.0) * (1.0-smoothstep(0.017,0.0185,moon) + 0.09*exp(-moon*31.0));
  skyColor = mix(skyColor, dark, night);
  float luma = dot(day, vec3(0.22,0.64,0.14));
  vec3 overcast = haze * (0.61 + 0.48*luma + 0.15*altitude);
  float mist = (1.0 - smoothstep(0.0,0.33,dir.y)) * smoothstep(0.45,0.9,clouds);
  gl_FragColor.rgb = mix(mix(skyColor, overcast, clouds), haze, max(mist,smoothstep(0.91,1.0,clouds)));
`;

// 相机周围循环的雨丝和雪片，顶点以世界坐标计算，车辆前进时会穿过它们。
function precipitation(scene) {
  const count = 5200;
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry());
  const seeds = new Float32Array(count * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
  geometry.setAttribute('seed', new THREE.InstancedBufferAttribute(seeds, 3));
  geometry.instanceCount = count;
  const uniforms = { elapsed: { value: 0 }, snowing: { value: 0 }, brightness: { value: 1 } };
  const material = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false,
    vertexShader: /* glsl */`
      attribute vec3 seed;
      uniform float elapsed, snowing;
      varying float alpha;
      varying vec2 local;
      void main() {
        vec3 span = vec3(44.0,20.0,44.0);
        vec3 velocity = mix(vec3(-2.0,-22.0,1.2),vec3(1.45,-2.9,0.55), snowing);
        vec3 p = seed * span + elapsed * velocity * (0.83 + 0.37*seed.y);
        p.x += snowing * sin(elapsed * 1.7 + 54.0 * seed.x);
        vec3 offset = mod(p - cameraPosition + span * 0.5, span) - span * 0.5;
        float d = length(offset);
        alpha = smoothstep(1.45,3.2,d) * (1.0 - smoothstep(14.0,22.0,d));
        vec4 view = viewMatrix * vec4(cameraPosition + offset, 1.0);
        vec2 size = mix(vec2(0.016,0.42),vec2(0.066),snowing);
        vec2 xy = position.xy * size * (0.7 + seed.z * 0.7);
        xy.x += xy.y * (1.0 - snowing) * 0.1;
        view.xy += xy;
        local = position.xy;
        gl_Position = projectionMatrix * view;
      }`,
    fragmentShader: /* glsl */`
      varying float alpha;
      varying vec2 local;
      uniform float snowing, brightness;
      void main() {
        float a = alpha * (1.0 - smoothstep(0.16,0.5,length(local))) * mix(0.39,0.92,snowing);
        gl_FragColor = vec4(vec3(0.79,0.9,1.0) * brightness,a);
        #include <colorspace_fragment>
      }`,
  });
  const particles = new THREE.Mesh(geometry, material);
  particles.name = 'precipitation';
  particles.frustumCulled = false;
  particles.renderOrder = 5;
  scene.add(particles);
  return (dt, dim) => {
    particles.visible = settings.weather === 'rain' || settings.weather === 'snow';
    if (!particles.visible) return;
    uniforms.elapsed.value += dt;
    uniforms.snowing.value = Number(settings.weather === 'snow');
    uniforms.brightness.value = dim ? 0.35 : 1;
  };
}

export function environment(scene, sun, fill, car, land) {
  const particles = precipitation(scene);
  const beams = [-1, 1].map(side => {
    const light = new THREE.SpotLight(0xfff3d9, 0, 115, 0.34, 0.85, 0);
    light.position.set(side*0.69, 0.98, -2.34);
    light.target.position.set(side*3.4, -1.3, -49);
    car.add(light, light.target);
    return light;
  });
  const amber = new THREE.Color(0xffb785), rose = new THREE.Color(0xd9aaa0);
  const haze = new THREE.Color(0xbcc9d2);
  const cloudiness = { clear: 0, cloud: 0.79, rain: 0.91, snow: 0.83, fog: 0.98 };
  const density = { clear: isPass ? 0.00125 : 0.0011, cloud: 0.0021, rain: 0.0058, snow: 0.007, fog: 0.017 };
  return (dt, drive, vehicle) => {
    const { time, weather } = settings;
    const dark = time === 'night', dawn = time === 'dawn';
    const dusk = time === 'auto' ? THREE.MathUtils.smoothstep(drive.s, stages[6].s, LENGTH-300) : Number(time === 'dusk');
    const clouds = cloudiness[weather];
    const wet = weather === 'rain', snow = weather === 'snow';
    const lamps = dark || dawn || dusk > 0.6 || wet || snow || weather === 'fog';
    skyUniforms.dusk.value = dusk;
    skyUniforms.dawn.value = Number(dawn);
    skyUniforms.night.value = Number(dark);
    skyUniforms.clouds.value = clouds;
    sun.color.setHex(isPass ? 0xfff8ef : 0xffefd8).lerp(amber, dusk);
    if (dark || dawn) sun.color.setHex(dark ? 0x91b9ff : 0xffcf95);
    sun.intensity = dark ? 0.17 : (dawn ? 1.22 : isPass ? 1.94 : 2.1) * (1 - 0.92*clouds);
    fill.intensity = dark ? 0.11 : (dawn ? 1.06 : 1.45) * (1 - 0.22*clouds);
    scene.environmentIntensity = dark ? 0.018 : 0.28 * (1 - 0.52*clouds);
    scene.fog.density = density[weather];
    scene.fog.color.setHex(isPass ? 0xc2d4e5 : 0xb5b5b2).lerp(rose, dusk);
    if (dawn) scene.fog.color.setHex(0xe3c5b6);
    scene.fog.color.lerp(haze, clouds);
    if (dark) scene.fog.color.setHex(0x192940);
    skyUniforms.haze.value.copy(scene.fog.color);
    for (const light of beams) light.intensity = dark ? (snow ? 9 : isPass ? 26 : 14) : lamps ? 3 : 0;
    vehicle.setLights(lamps);
    drive.grip = snow ? 0.73 : wet ? 0.84 : 1;
    drive.precipitation = snow ? 'snow' : wet ? 'rain' : '';
    land.weather.wet.value = Number(wet);
    land.weather.flurry.value = Number(snow);
    land.weather.daylight.value = dark ? 0.038 : 1 - clouds * 0.58 - dusk * 0.18;
    particles(dt, dark);
  };
}
