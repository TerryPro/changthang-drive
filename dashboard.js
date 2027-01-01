import { instrumentState } from './experience.js';
import * as THREE from 'three';
import { route, stages, stageAt, spurAt, spurX, roadX, roadY, LENGTH } from './route.js';

export function gearFor(speed, kmh, engine) {
  if (engine && engine.phase!=='running') return 'P';
  if (speed < -0.3) return 'R';
  if (speed < 0.3) return 'N';
  if (engine) return 'D'+(1+engine.gear);
  return 'D' + (1 + [23, 45, 67, 88].filter(limit => kmh >= limit).length);
}

// 两块液晶共用一张纹理。地图直接采样当前路线，包含观景支路。
export function digitalDashboard(navInset = 0) {
  const canvas = document.createElement('canvas');
  canvas.width = 1536;
  canvas.height = 432;
  const ctx = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.minFilter = THREE.LinearFilter;
  map.generateMipmaps = false;
  const material = new THREE.MeshBasicMaterial({ map, toneMapped: false });
  material.name = 'digitalDashboard';
  const ice = '#80eaff', white = '#f2faff', amber = '#ffa44c';
  const text = (label,x,y,size,color=white,align='center',width=380) => {
    ctx.font = 'bold ' + size + 'px Arial, "Microsoft YaHei", sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.fillText(label,x,y,width);
  };
  function dial(x,value,limit,unit,digits,color,ratio) {
    const start = Math.PI*0.75, sweep = Math.PI*1.5;
    ctx.save();
    ctx.translate(x,153);
    function arc(radius,portion,weight,stroke) {
      ctx.beginPath();
      ctx.arc(0,0,radius,start,start+sweep*portion);
      ctx.lineWidth = weight;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
    arc(124,1,2,'#93b5d4');
    arc(114,1,8,'#345770');
    arc(114,ratio ?? Math.min(1,value/limit),9,color);
    for (let i=0;i<=40;i++) {
      const a = start+sweep*i/40;
      ctx.save();
      ctx.rotate(a);
      ctx.fillStyle = i%5 ? '#6b9abb' : white;
      ctx.fillRect(99,-1.8,i%5 ? 5 : 10,3.6);
      ctx.restore();
    }
    text(value.toFixed(digits),0,0,digits ? 60 : 82);
    text(unit,0,60,23,color);
    ctx.restore();
  }

  function navigation(s,x,branch) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(802,6,727,288);
    ctx.clip();
    ctx.fillStyle = '#14283b';
    ctx.fillRect(802,0,734,300);
    const px = v => 1327+(v-x)*0.73, py = v => 205-(v-s)*0.73;
    // 方格固定在世界空间，地图随车平移。
    ctx.fillStyle = '#20384c';
    for (let j=-7;j<=7;j++) {
      ctx.fillRect(px(80*(Math.floor(x/80)+j)),0,1.8,300);
      ctx.fillRect(800,py(80*(Math.floor(s/80)+j)),736,1.8);
    }
    for (const [path,color,width] of [[spurX,amber,6],[roadX,'#082039',21],[roadX,ice,11]]) {
      ctx.beginPath();
      for (let t=Math.max(0,s-145); t<=Math.min(LENGTH,s+295); t+=3) {
        if(route.path){
          const p=route.path.point(t,path(t)),car=route.path.point(s,x),a=car.a;
          ctx.lineTo(1327+.73*((p.x-car.x)*Math.cos(a)+(p.z-car.z)*Math.sin(a)),205+.73*((p.z-car.z)*Math.cos(a)-(p.x-car.x)*Math.sin(a)));
        }else ctx.lineTo(px(path(t)),py(t));
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    ctx.fillStyle = white;
    ctx.beginPath();
    ctx.moveTo(1327,169); ctx.lineTo(1352,230); ctx.lineTo(1327,221); ctx.lineTo(1302,230); ctx.closePath();
    ctx.strokeStyle = '#007ba9'; ctx.lineWidth = 6; ctx.stroke(); ctx.fill();
    ctx.fillStyle = '#081522ed';
    ctx.fillRect(804,0,320+navInset,300);
    ctx.translate(navInset,0);
    text(route.title,830,55,34,ice,'left');
    text((branch && spurAt(s)?.name) || stages[stageAt(s)].name,830,122,43,white,'left',264);
    text('海拔  ' + Math.round(route.altitude?.(s)??route.baseAltitude + roadY(s)) + ' m',830,190,30,white,'left');
    text('剩余  ' + ((route.distanceAt(LENGTH)-route.distanceAt(s))/1000).toFixed(2)+' km',830,249,29,amber,'left');
    ctx.restore();
  }

  let last = '', next = 0;
  function refresh(time, drive, speed, rpm, night, force) {
    if (!force && time < next) return;
    next = time + 0.1;
    const s = THREE.MathUtils.clamp(drive?.s ?? 0,0,LENGTH);
    const x = drive?.x ?? roadX(s);
    const kmh = Math.abs(speed)*3.6, gear = gearFor(speed,kmh,drive?.engine);
    const {checking,sweep,off}=instrumentState(drive?.engine);
    const key = [gear,off,sweep,Math.round(kmh),rpm.toFixed(1),Math.round(s),Math.round(x),drive?.branch,night].join('/');
    if (key === last && !force) return;
    last = key;
    if(off) {
      ctx.fillStyle='#080a10';ctx.fillRect(0,0,canvas.width,canvas.height);
      map.needsUpdate=true;
      return;
    }
    const bg = ctx.createLinearGradient(0,0,0,300);
    bg.addColorStop(0,'#040911'); bg.addColorStop(0.6,'#142f49'); bg.addColorStop(1,'#030911');
    ctx.fillStyle = bg;
    ctx.fillRect(0,0,1536,300);
    dial(152,kmh,180,'km/h',0,ice,checking?sweep:null);
    dial(601,rpm,6,'×1000 rpm',1,amber,checking?sweep:null);
    text(checking?'仪表自检':'T A N K',375,59,27,ice);
    text(gear,375,138,56,gear==='R' ? amber : white);
    text((route.distanceAt(s)/1000).toFixed(2)+' km',375,222,32);
    ctx.fillStyle = '#030508'; ctx.fillRect(752,0,50,300);
    navigation(s,x,drive?.branch);
    // 中控下栏独立显示当前位置和全程进度。
    ctx.fillStyle = '#091420';
    ctx.fillRect(804,295,732,137);
    text('行程',836,345,28,ice,'left');
    text((route.distanceAt(s)/1000).toFixed(2)+' km',914,345,32,white,'left');
    text(route.goal,1496,345,30,white,'right');
    ctx.fillStyle = '#294357';
    ctx.fillRect(835,390,663,7);
    const filled = 663*route.distanceAt(s)/route.distanceAt(LENGTH);
    ctx.fillStyle = ice;
    ctx.fillRect(835,390,filled,7);
    ctx.beginPath(); ctx.arc(835+filled,393,8,0,2*Math.PI); ctx.fill();
    material.color.setScalar(night ? 0.53 : 1);
    map.needsUpdate = true;
  }
  return {material,refresh};
}
