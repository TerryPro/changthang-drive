// Offsets are east/north metres from the X105 end node. The last road
// segment retains its heading in both layouts. +Z is south in the engine.
import * as T from 'three';
import {path,LENGTH,roadY,route} from './route.js';

export function siteCoordinates(){
  const end=path.point(LENGTH),data=route.sheet.namco.features;
  const xy=(east,north)=>({x:end.x+east,z:end.z-north});
  const [east,north]=data[12879448688][0];
  const platform=xy(east,north);
  const pass=path.point(route.station(21634),9.8);
  const mirror=path.point(route.station(24485),6.3);
  return {end,xy,data,platform,pass,mirror};
}

// Rasterize road and path footprints once, not as coplanar road decals.
// Only X105 itself is drivable to the arrival station.
export function makeAccess(){
  const {end,data,platform,pass}=siteCoordinates();
  const cv=document.createElement('canvas');
  cv.width=2048;cv.height=1024;
  const g=cv.getContext('2d');
  g.fillStyle='#000';g.fillRect(0,0,cv.width,cv.height);
  g.setTransform(2,0,0,-2,1728,448);
  g.lineCap='round';g.lineJoin='round';
  function mark(line,w,color){
    g.beginPath();
    for(const [x,y] of line)g.lineTo(x,y);
    g.strokeStyle=color;g.lineWidth=w;g.stroke();
  }
  for(const id of [304892238,304892247,304892248]){
    mark(data[id],3.5,'#303030');mark(data[id],2.35,'#aaaaaa');
  }
  // Gravel area extends from the station point to the unpaved bus access.
  mark([[-52,40],[10,41]],23,'#b8b8b8');
  mark([[-52,40],[10,41]],18,'#dddddd');
  for(const id of [304892976,304892235]){
    const line=data[id];
    mark(line,9,'#404040');mark(line,7.4,'#cccccc');
    mark(line,5.3,'#f8f8f8');mark(line,3,'#dddddd');
  }
  mark([[-6,0],[0,0],[2,7]],13,'#eeeeee');
  mark([[-504,24],[-443,32]],19,'#d9d9d9');
  for(const dx of [-1.65,1.65]){
    mark(data[304892235].map(([x,y])=>[x,y+dx]),.55,'#aaa');
  }
  const mask=new T.CanvasTexture(cv);
  mask.anisotropy=4;
  mask.name='纳木错 · OSM 支路与步道';
  const origin=new T.Vector2(end.x,end.z);
  // No vertical discontinuity where the crossing replaces the road mesh.
  const height=roadY(LENGTH);
  function pad(x,z,h){
    const u=x-end.x,v=z-end.z;
    const d=Math.hypot(u,v);
    if(d<24)h=T.MathUtils.lerp(height-.06,h,T.MathUtils.smoothstep(d,9,24));
    if(Math.abs(u)<79&&Math.abs(v+40)<25){
      const t=T.MathUtils.smoothstep(Math.hypot(Math.max(0,Math.abs(u+21)-31),v+40),11,23);
      h=T.MathUtils.lerp(height+.006*u-.009*v,h,t);
    }
    // A 30 m DSM averages the temple facade and the cliff behind it.
    // Recess that ramp under the explicit rock face and level the footprint.
    if(u < -375 && u > -564 && v < 8 && v > -120){
      const bank=T.MathUtils.smoothstep(-v,-8,32)*(1-T.MathUtils.smoothstep(-v,69,111))
        *(1-T.MathUtils.smoothstep(Math.abs(u+470),47,87));
      h=T.MathUtils.lerp(h,height+1.6-.004*(u+470),bank);
    }
    const p=Math.hypot(x-pass.x,z-pass.z);
    if(p<16)h=T.MathUtils.lerp(roadY(route.station(21634))-.26,h,T.MathUtils.smoothstep(p,7,16));
    return h;
  }
  return {mask,origin,pad,platform};
}

export function beachViewpoint(clearance=5){
  const {xy}=siteCoordinates();
  let bank=xy(-410,-200);
  for(let n=200;n<630;n+=2){
    const p=xy(-410,-n);
    if(path.shoreDistance(p.x,p.z)<clearance)break;
    bank=p;
  }
  return bank;
}
