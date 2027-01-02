import {path,isGlacier,isPass,sector} from './route.js';
import * as THREE from 'three';

// sky.webp 将山体和天空烘焙到了一起。以原图四分之一尺寸标注山脊控制点，
// 沿相邻列追踪最连续的色差边缘，得到天空和山体交界的仰角。
export function ridgeProfile(image) {
  const peaks = [
    [0,80],[32,80],[50,67],[72,74],[109,64],[141,66],[186,54],[210,61],[239,86],
    [270,84],[294,72],[310,81],[350,70],[385,72],[422,55],[466,61],[505,75],
    [527,69],[570,84],[610,87],[666,87],[699,85],[726,73],[750,86],[767,80],
    [776,64],[802,79],[842,80],[879,77],[900,82],[930,72],[942,70],[963,63],[991,69],
    [1036,57],[1044,61],[1069,43],[1093,62],[1101,67],[1109,72],[1144,67],[1160,71],[1186,63],
    [1233,81],[1262,74],[1288,82],[1320,77],[1341,85],[1375,74],[1398,84],
    [1417,72],[1447,80],[1483,78],[1523,81],[1543,64],[1564,56],[1609,59],
    [1630,62],[1650,57],[1697,57],[1727,59],[1755,82],[1809,80],[1832,86],
    [1861,76],[1882,84],[1903,75],[1938,84],[1960,78],[1996,86],[2025,77],[2048,80],
  ];
  const width = 4096, height = 216;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0,1600,8192,432, 0,0,width,height);
  const pixels = ctx.getImageData(0,0,width,height).data;
  const parent = new Uint8Array(width*height);
  let prev = new Float32Array(height), next = new Float32Array(height);
  let segment = 1;
  for (let x=0; x<width; x++) {
    if (x > peaks[segment][0]*2) segment++;
    const [a,ya] = peaks[segment-1], [b,yb] = peaks[segment];
    const guess = 2*ya + (yb-ya)*(x-2*a)/(b-a);
    next.fill(-Infinity);
    for (let y=Math.round(guess)-20; y<=Math.round(guess)+20; y++) {
      let best = -Infinity;
      for (let d=-4; d<=4; d++) {
        const score = prev[y+d] - 7*Math.abs(d) - 3*d*d;
        if (score > best) { best = score; parent[x*height+y] = y+d; }
      }
      const k = (x+y*width)*4;
      let contrast = 0;
      for (let c=k; c<k+3; c++) contrast += Math.abs(pixels[c] - pixels[c-width*4]);
      next[y] = best + Math.min(115,contrast/2) - 0.48*(y-guess)**2;
    }
    [prev,next] = [next,prev];
  }
  const ridge = new Uint8Array(width);
  let y = prev.indexOf(Math.max(...prev));
  for (let x=width-1; x>=0; x--) {
    ridge[x] = y;
    y = parent[x*height+y];
  }
  return ridge;
}

function texture(bytes, width, height) {
  const tex = new THREE.DataTexture(bytes,width,height,THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// 各频率均为周期格点。每次启动生成一次，天空、湖面和地面共用。
function cloudNoise() {
  const n = 512, noise = new Float32Array(n*n);
  let seed = 1787;
  const ease = x => x*x*(3-2*x);
  let amp = 0.48;
  for (let cells=8; cells<=256; cells*=2) {
    const v = Float32Array.from({length: cells*cells}, () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 4294967296 - 0.5;
    });
    for (let y=0; y<n; y++) {
      const fy = y*cells/n, j = Math.floor(fy), t = ease(fy-j);
      const row = j*cells, below = ((j+1)%cells)*cells;
      for (let x=0; x<n; x++) {
        const fx = x*cells/n, i = Math.floor(fx), k = (i+1)%cells, u = ease(fx-i);
        const a = v[row+i]*(1-u) + v[row+k]*u;
        const b = v[below+i]*(1-u) + v[below+k]*u;
        noise[y*n+x] += amp*(a*(1-t)+b*t);
      }
    }
    amp *= 0.59;
  }
  const tex = texture(Uint8Array.from(noise, v => THREE.MathUtils.clamp(128 + v*315,0,255)),n,n);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

export const atmosphere = {
  solar: { value: new THREE.Vector3(-.8,.53,.38).normalize() },
  cloudField: { value: null }, skyline: { value: null },
  wind: { value: new THREE.Vector2() }, cover: { value: 0 }, golden: { value: 0 },
};

export function initAtmosphere(image) {
  const ridge = ridgeProfile(image);
  atmosphere.skyline.value = texture(ridge,ridge.length,1);
  atmosphere.cloudField.value = cloudNoise();
}

export const cloudGLSL = /* glsl */`
  uniform sampler2D cloudField;
  uniform vec2 wind;
  uniform vec3 solar;
  uniform float cover, golden;

  // Terrain and the sky sample the same advected vapour field. Allow a
  // higher ceiling in the local coordinate system of a long mountain road.
  float cloudBase(){return ${path?'1250.0':'550.0'};}
  float vapor(vec2 p) {
    vec2 q = (p - wind) / 4200.0;
    ${path?`
    // Rotate the secondary octave and warp by the low-frequency vapour
    // field so the same banks do not repeat in straight rows.
    q=mat2(.78,.31,-.31,.78)*q;
    `:''}
    float mass = texture2D(cloudField,q).r;
    float edges = texture2D(cloudField,${path?'mat2(2.54,-1.8,1.8,2.54)*q+mass*.091':'q*3.11'} + wind/26000.0).r;
    return mass*0.76 + edges*0.24;
  }
  float cloudShade(vec3 pos) {
    vec2 shadow = pos.xz + solar.xz * max(90.,cloudBase()-pos.y)/max(.16,solar.y);
    float shade = smoothstep(0.51,0.68,vapor(shadow)+cover*0.17);
    float penumbra=smoothstep(.42,.67,vapor(shadow+solar.xz*92.)+cover*.12);
    return 1.0 - (shade*.73+penumbra*.27) * (0.52 - 0.29*cover);
  }
`;

// 天空、后视镜与湖中倒影使用同一条山脊和同一片云。
export const skyGLSL = /* glsl */`
  ${cloudGLSL}
  uniform sampler2D skyline;
  uniform float dusk, dawn, night, clouds;
  uniform vec3 haze;

  uniform float bow,lightning,dustSky,cloudSteps;
  const float panoStretch=${isPass ? '1.46':'1.08'};
  vec2 skyUV(vec2 uv){
    return vec2(fract(uv.x+${({wild:'.15',g109:'.47',g318:'.24',g219:'.97',everest:'.015',kailash:'.87'})[sector]??(isGlacier?'0.32':isPass?'0.68':'0.0')}),.5+(uv.y-.5)*panoStretch);
  }
  vec3 skyLight(vec3 dir, float u, vec3 day) {
    float ridge = (448.0 - texture2D(skyline,vec2(u,0.5)).r * 510.0) * (3.14159265/4096.0);
    float elevation = asin(clamp(dir.y,-1.0,1.0));
    float above = smoothstep(-0.001,0.002,elevation-ridge/panoStretch);
    float altitude = smoothstep(0.04,0.30,dir.y);
    float luma = dot(day, vec3(0.22,0.64,0.14));
    float sunset = max(dawn,dusk);

    // 金色只落在雪峰向阳面，日落时阴面保留冷紫色。
    float crest = smoothstep(0.043,0.163,elevation) * smoothstep(0.12,0.73,luma);
    vec3 shade = mix(vec3(0.63,0.56,0.74),vec3(0.70,0.46,0.57),dusk);
    vec3 peaks = day * mix(vec3(1.0),shade,sunset) + sunset*vec3(0.038,0.017,0.034);
    vec3 snow = mix(vec3(1.42,0.75,0.27),vec3(1.5,0.56,0.14),dusk);
    peaks = mix(peaks,day*snow + vec3(0.127,0.042,0.0),golden*crest);
    peaks = mix(peaks,day*vec3(0.016,0.032,0.075)+vec3(0.004,0.008,0.021),night);

    float zenith = pow(clamp(dir.y*2.25,0.0,1.0),0.73);
    vec3 blue = mix(vec3(0.35,0.63,0.97),vec3(0.006,0.065,0.22),min(1.0,zenith*1.21));
    float glow = exp(-max(0.0,dir.y-0.072)*6.3);
    // A short optical path model for a high plateau. Prefer forward
    // scattering near the sun, with wavelength-dependent horizon extinction.
    float mu=clamp(dot(dir,solar),-1.,1.);
    float optical=1./max(.075,dir.y+.085);
    vec3 through=exp(-vec3(.038,.073,.121)*optical);
    float mie=.055/pow(max(.085,1.51-1.42*mu),1.4);
    blue=mix(blue,blue*through+vec3(.55,.81,1.)*(1.-through)*(.83+.27*mu*mu),.54);
    blue+=vec3(1.,.92,.78)*mie*(1.-cover)*.38;
    vec3 litSky = mix(blue,vec3(0.056,0.097,0.25)+glow*vec3(1.13,0.47,0.16),dawn);
    litSky = mix(litSky,vec3(0.052,0.055,0.17)+glow*vec3(1.12,0.32,0.13),dusk);
    vec3 dark = mix(vec3(0.016,0.038,0.105),vec3(0.001,0.003,0.015),zenith);
    vec2 grid = dir.xz / (1.04+dir.y) * 245.0;
    vec3 seed = fract(floor(grid).xyx * vec3(0.1031,0.1030,0.0973));
    seed += dot(seed,seed.yzx + 33.33);
    seed = fract((seed.xxy+seed.yzz)*seed.zyx);
    float point = length(fract(grid) - (0.15+0.70*seed.xy));
    float star = smoothstep(0.90,1.0,seed.z) * (1.0-smoothstep(0.025,0.22,point));
    dark += star * altitude * vec3(0.78,0.89,1.0);
    float moon = length(dir-normalize(vec3(-0.19,0.228,-1.0)));
    dark += vec3(0.76,0.85,1.0) * (1.0-smoothstep(0.017,0.0185,moon) + 0.09*exp(-moon*31.0));
    float shooting=fract(wind.x*.0034);
    vec2 streak=vec2(dir.x+.28-shooting*1.12,dir.y-.48+shooting*.63);
    dark+=vec3(.83,.93,1.)*step(dir.z,-.1)*exp(-abs(streak.y+.5625*streak.x)*1150.)*
      exp(-abs(streak.x)*18.)*(1.-smoothstep(.24,.35,shooting));
    float belt = abs(dot(dir,normalize(vec3(0.65,0.28,0.52))));
    float nebula = texture2D(cloudField,dir.xy*1.1+dir.z*.23).r;
    dark += vec3(.055,.048,.092)*exp(-12.*belt)*nebula*nebula*altitude;
    float disc=length(dir-solar);
    litSky += vec3(1.,.86,.63)*(3.*(1.-smoothstep(.008,.012,disc))+.68*exp(-disc*14.)+.14*exp(-disc*2.));
    litSky = mix(litSky,dark,night);

    vec2 p = cameraPosition.xz + dir.xz * max(90.,cloudBase()-cameraPosition.y)/${path?'sqrt(.018+dir.y*dir.y)':'max(0.065,dir.y)'};
    float mass = vapor(p);
    float fringe = texture2D(cloudField,(p-wind)/204.0).r;
    // 在云底上方再取一层，堆出云团上缘的厚度。
    vec2 top = p + dir.xz * (76.0/max(dir.y,0.065));
    float crown = vapor(top);
    vec2 ray = dir.xz/max(.085,dir.y);
    crown = max(crown, vapor(top+ray*58.)-.05);
    float wisps = vapor(p+ray*230.+wind*.28);
    litSky = mix(litSky,vec3(.78,.84,.94),.25*smoothstep(.53,.76,wisps)*(1.-night));
    float density = smoothstep(0.50,0.69,max(mass, crown-0.04)+cover*0.21+0.075*(fringe-0.5));
    float edge = clamp(0.46 + (mass-vapor(p+solar.xz*79.))*2.9 + 1.48*(crown-mass) - 0.24*mass + 0.31*fringe,0.0,1.0);
    vec3 cumulus = mix(vec3(0.26,0.36,0.53),vec3(1.02,0.98,0.87),edge);
    cumulus = mix(cumulus, mix(vec3(0.20,0.13,0.24),vec3(1.0,0.52,0.23),edge),sunset);
    cumulus = mix(cumulus,vec3(0.016,0.024,0.047)*(0.7+edge*0.8),night);
    // A detached cirrus sheet moves across the denser lower cloud deck.
    vec2 ice=(p+ray*650.+wind*.72)*vec2(.00036,.00128);
    float filaments=texture2D(cloudField,ice+fringe*.042).r;
    float highLayer=smoothstep(.52,.76,filaments)*(.25+.45*wisps)*altitude;
    litSky=mix(litSky,mix(vec3(.9,.94,1.),vec3(1.,.58,.37),sunset),highLayer*(1.-night)*.63);
    float shadowEdge=smoothstep(.44,.72,vapor(top+solar.xz*128.));
    cumulus*=1.-shadowEdge*(1.-edge)*.29;
    if(cloudSteps>.5 && dir.y>.06){
      float trans=1.,lightScatter=0.;
      for(int i=0;i<6;i++){
        float layer=float(i)/5.;
        vec2 cell=p+ray*(layer*180.);
        float vaporDensity=smoothstep(.49,.66,vapor(cell)+cover*.21-.11*abs(layer*2.-1.));
        float facing=clamp(.58+3.1*(vapor(cell)-vapor(cell+solar.xz*95.)),.08,1.);
        float alpha=1.-exp(-vaporDensity*.66);
        lightScatter+=trans*alpha*facing;trans*=1.-alpha;
      }
      cumulus*=.76+.46*lightScatter;
      density=max(density,1.-trans);
    }
    float silver = smoothstep(.4,.6,density)*(1.-smoothstep(.6,.94,density));
    cumulus += vec3(1.,.83,.57)*silver*exp(-disc*3.5)*(1.-night);
    litSky = mix(litSky,cumulus,density*(0.96-0.22*night));
    litSky+=vec3(1.,.42,.16)*mie*sunset*(1.-night)*(1.-density)*.36;
    float scattering=pow(max(0.,dot(dir,solar)),6.);
    litSky+=vec3(1.,.81,.55)*.23*scattering*(1.-night)*smoothstep(.44,.68,wisps)*(1.-density);
    float arc=acos(clamp(dot(dir,-solar),-1.,1.));
    vec3 t=(vec3(.735,.719,.702)-arc)*96.;
    litSky+=exp(-t*t)*bow*.42;
    vec3 result = mix(peaks,litSky,above);
    ${path?'above=1.; result=mix(haze*mix(vec3(.56,.76,1.05),vec3(1.),max(night,cover)),litSky,smoothstep(.064,.231,dir.y));':''}
    vec3 overcast = haze * (0.62 + 0.46*mix(luma,edge,above) + 0.14*altitude);
    float mist = (1.0-smoothstep(0.0,0.33,dir.y))*smoothstep(0.45,0.9,clouds);
    float branch=abs(dir.x-.27-.027*sin(dir.y*51.)-.008*sin(dir.y*181.));
    float bolt=(1.-smoothstep(.0,.004,branch))*step(dir.z,-.4)*above;
    vec3 graded=mix(mix(result,overcast,clouds),haze,max(mist,smoothstep(.91,1.,clouds)));
    return mix(graded,vec3(.44,.26,.12),dustSky*.65)+lightning*vec3(.8,.86,1.)*(.21+bolt*1.52);
  }
`;
