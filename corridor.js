// OSM geometry is stored in the same east/south metre plane as the survey.
// Translate each anchor through its road station. Do not scale buildings,
// move the road, or turn an unverified photo into a measured footprint.
import * as T from 'three';
import {path,route,sector,spurOffset} from './route.js';
import catalog from './data/corridor.json' with {type:'json'};
import {sitePosition} from './range-sites.js';

const up=new T.Vector3(0,1,0),delta=new T.Vector3(),tool=new T.Object3D();
export function corridorAnchor([m,x,z]){
  const s=route.station(m),car=path.point(s),source=path.origin(s);
  x+=car.x-source.x;z+=car.z-source.z;
  return {x,y:path.height(x,z),z,s};
}

function buildingBatch(){
  const blocks=[],wire=[],colors=[];
  const tone=new T.Color();
  const store=color=>blocks.push([tool.matrix.clone(),tone.set(color).clone()]);
  function box(x,y,z,w,h,d,a,color){
    tool.position.set(x,y,z);tool.scale.set(w,h,d);tool.rotation.set(0,-a,0);tool.updateMatrix();store(color);
  }
  function rake(p,a,pitch,w,d,c){
    tool.position.copy(p);tool.rotation.set(pitch,-a,0,'YXZ');
    tool.scale.set(w,.19,d);tool.updateMatrix();store(c);
  }
  function bed(p,q,w,h,c){
    delta.subVectors(q,p);
    tool.position.lerpVectors(p,q,.5);tool.position.y-=h/2;
    tool.scale.set(w,h,delta.length()+.24);
    tool.rotation.set(-Math.atan2(delta.y,Math.hypot(delta.x,delta.z)),Math.atan2(delta.x,delta.z),0,'YXZ');
    tool.updateMatrix();store(c);
  }
  function beam(p,q,w,d,c){
    delta.subVectors(q,p);
    const len=delta.length();
    if(len<.01)return;
    tool.position.lerpVectors(p,q,.5);tool.scale.set(w,len+.024,d);
    tool.quaternion.setFromUnitVectors(up,delta.divideScalar(len));tool.updateMatrix();store(c);
  }
  function cable(a,b,col){
    wire.push(a.x,a.y,a.z,b.x,b.y,b.z);
    tone.set(col);colors.push(tone.r,tone.g,tone.b,tone.r,tone.g,tone.b);
  }
  function finish(parent,cube,mat,lines){
    if(blocks.length){
      const m=new T.InstancedMesh(cube,mat,blocks.length);
      blocks.forEach(([pose,color],i)=>{m.setMatrixAt(i,pose);m.setColorAt(i,color)});
      m.computeBoundingSphere();m.matrixAutoUpdate=false;m.receiveShadow=true;
      m.name=parent.name+' · 构件';parent.add(m);
    }
    if(wire.length){
      const g=new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(wire,3));
      g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
      const m=new T.LineSegments(g,lines);m.matrixAutoUpdate=false;
      m.name=parent.name+' · 线缆';parent.add(m);
    }
  }
  return {box,beam,cable,finish,rake,bed};
}

function clear(p,r){
  if(!Number.isFinite(p.y)||path.shoreDistance?.(p.x,p.z)<r+2)return false;
  const near=path.nearest(p.x,p.z);
  if(!near)return true;
  if(near.distance<r+7.5||Math.abs(near.d-spurOffset(near.s))<r+7.5)return false;
  // Leave both ramps and the outward facing parking decks unobstructed.
  return !spurOffset(near.s)||Math.abs(near.d)>35+r;
}

function home(b,p,width,depth,angle,levels,id,detail){
  const x=Math.cos(angle),z=Math.sin(angle);
  const put=(u,h,v,w,dy,d,c)=>b.box(p.x+x*u-z*v,h,p.z+z*u+x*v,w,dy,d,angle,c);
  const roofs=[0x783b2b,0x455665,0x4c655f,0x813d2e,0x595453];
  const plaster=[0xdbccb5,0xeee7d4,0xc9bba8,0xded1ac,0xd4c5ba];
  const stories=levels||((width>15&&id%4!==0)?2:1);
  let low=p.y,high=p.y;
  for(const u of [-width/2,width/2])for(const v of [-depth/2,depth/2]){
    const y=path.height(p.x+x*u-z*v,p.z+z*u+x*v);
    low=Math.min(y,low);high=Math.max(y,high);
  }
  if(high-low>5.6)return false;
  const floor=p.y+.28,roof=floor+stories*3.18;
  const roofTint=roofs[id%5];
  put(0,(low+roof)/2-1,0,width,roof-low+2,depth,plaster[(id*7)%5]);
  put(0,roof+.04,0,width+.55,.36,depth+.55,roofTint);
  if(sector==='g318'&&width<48){
    // Two actual sloping eaves on the Lulang buildings.
    const pitch=.37,len=depth/2+.42;
    for(const side of [-1,1]){
      const beam=new T.Vector3(-z,0,x);
      const base=new T.Vector3(p.x,roof+.16,p.z);
      const high=base.clone();high.y+=len*pitch;
      const outer=base.clone().addScaledVector(beam,len*side);
      // Use a local roof matrix so the slope follows the OSM wall.
      const midpoint=outer.lerp(high,.5);
      b.rake(midpoint,angle,side*Math.atan(pitch),width+.97,len*Math.hypot(1,pitch),roofTint);
    }
  }
  if(detail){
    put(0,floor-.41,0,width+.12,1.26,depth+.12,0x665747);
    put(0,roof-.31,0,width+.14,.37,depth+.14,id%2?0x732f25:0x534237);
    const cols=Math.min(7,Math.max(1,Math.floor(width/3.1)));
    for(const sign of [-1,1])for(let j=0;j<Math.min(3,stories);j++){
      for(let i=0;i<cols;i++){
        const u=((i+.5)/cols-.5)*width;
        const door=j===0&&i===Math.floor(cols/2);
        put(u,floor+j*3.18+(door?1:1.54),sign*depth/2,1.29,door?2.42:1.31,.14,0x253037);
        put(u,floor+j*3.18+2.25,sign*(depth/2+.09),1.61,.17,.27,0x813d2e);
      }
      for(const side of [-1,1])put(side*width/2,floor+j*3.18+1.58,0,.16,1.34,Math.min(3,depth*.47),0x353d40);
    }
  }
  return true;
}

function tower(b,p,angle,tall){
  const sc=tall?1.23:.94,cos=Math.cos(angle)*sc,sin=Math.sin(angle)*sc;
  const at=(u,h,v=0)=>new T.Vector3(p.x+u*cos-v*sin,p.y+h*sc,p.z+u*sin+v*cos);
  const steel=0x52585a;
  for(const i of [-1,1])for(const j of [-1,1]){
    const base=at(i*2.68,0,j*2.68);
    base.y=path.height(base.x,base.z)-1.8;
    b.beam(base,at(i*.66,22,j*.66),.205,.195,steel);
    for(let k=0;k<5;k++){
      const lo=2.44-k*.36,hi=lo-.36;
      const a=at(i*lo,2+k*4,j*lo);
      b.beam(a,at(-i*hi,6+k*4,j*hi),.096,.096,steel);
      b.beam(a,at(i*hi,6+k*4,-j*hi),.094,.094,steel);
    }
  }
  for(const i of [-1,1]){
    b.beam(at(.66*i,19),at(5.3*i,24),.34,.26,steel);
    b.beam(at(2.5*i,24),at(.62*i,22),.16,.16,steel);
    b.beam(at(4.8*i,24),at(4.8*i,22.55),.27,.27,0x374744);
  }
  b.beam(at(-5.8,24),at(5.8,24),.32,.4,steel);
  return u=>at(u*4.8,u?22.55:24);
}

function wireSpan(b,a,c){
  for(const offset of [-1,0,1]){
    const start=a(offset),end=c(offset),sag=Math.min(7.5,start.distanceTo(end)*.023);
    let prior=start;
    for(let j=1;j<=10;j++){
      const t=j*.1,here=start.clone().lerp(end,t);
      here.y-=4*t*(1-t)*sag;
      if(j<10)here.y=Math.max(here.y,path.height(here.x,here.z)+8);
      b.cable(prior,here,0x414745);prior=here;
    }
  }
}

function railway(b,p,q,bridge){
  const width=3.34,h=bridge?4.6:1.12;
  const dx=q.x-p.x,dz=q.z-p.z,l=Math.hypot(dx,dz);
  const at=(t,d,r)=>new T.Vector3(p.x+t*dx-d*dz/l,p.y+(q.y-p.y)*t+h+r,p.z+t*dz+d*dx/l);
  // The concrete deck sits above the floodplain. The gravel fill extends
  // below the sampled profile, concealing the roadbed on uneven ground.
  b.bed(at(0,0,0),at(1,0,0),width,bridge?.83:2.4,bridge?0xa49e92:0x635951);
  for(const side of [-1,1])b.beam(at(0,side*.73,.13),at(1,side*.73,.13),.15,.15,0x393738);
  if(bridge)for(let k=0;k<l;k+=21){
    const v=at(k/l,0,-.78);
    const base=v.clone();base.y=path.height(base.x,base.z)-1.25;
    b.beam(base,v,1.58,1.58,0x9f9789);
    b.box(v.x,v.y,v.z,3.15,.71,1.8,-Math.atan2(dx,dz),0xb1aa9f);
  }
}

export function createCorridor(scene,landmarks=[]){
  const spec=catalog[sector],cells=new Map(),obstacles=[];
  const root=new T.Group();root.name='沿线路网地物';scene.add(root);
  const cube=new T.BoxGeometry();
  const tint=new T.MeshStandardMaterial({roughness:.86});
  const steel=new T.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.46,depthWrite:false});
  const counts={buildings:0,pylons:0,rail:0};
  const cell=(p,name,reach)=>{
    const code=name+':'+Math.floor(p.s/460);
    if(!cells.has(code)){
      const group=new T.Group();group.name=name;group.matrixAutoUpdate=false;
      cells.set(code,{group,reach,bin:Math.floor(p.s/460),batch:buildingBatch()});
    }
    return cells.get(code).batch;
  };
  const district=sector==='g219'?sitePosition('g219',85457514,route):null;
  // The compressed layout can bring originally separate houses together.
  // Reject overlapping footprints in metres, independently for each layout.
  const parcels=new Map();
  for(const [id,m,x,z,w,d,angle,levels] of spec.buildings){
    const p=corridorAnchor([m,x,z]),r=Math.hypot(w,d)/2;
    if(!clear(p,r)||path.nearest(p.x,p.z)?.distance<r+9)continue;
    if(landmarks.some(o=>Math.hypot(o.position.x-p.x,o.position.z-p.z)<r+o.userData.radius))continue;
    if(district&&Math.hypot(district.x-p.x,district.z-p.z)<82+r)continue;
    if(sector==='namco'&&p.s>route.length-1200)continue;
    const key=(i,j)=>i*10000+j,ix=Math.floor(p.x/80),iz=Math.floor(p.z/80);
    let overlap=false;
    for(let i=ix-2;i<=ix+2&&!overlap;i++)for(let j=iz-2;j<=iz+2;j++){
      if(parcels.get(key(i,j))?.some(q=>Math.hypot(p.x-q.x,p.z-q.z)<(q.r+r)*.88)){overlap=true;break}
    }
    if(overlap)continue;
    const near=path.nearest(p.x,p.z);
    const close=near&&near.distance<115;
    if(!home(cell(p,'沿线聚落',930),p,w,d,angle,levels,id,close))continue;
    counts.buildings++;
    if(!parcels.has(key(ix,iz)))parcels.set(key(ix,iz),[]);
    parcels.get(key(ix,iz)).push({...p,r});
    if(close&&near.distance<46)obstacles.push({x:near.d,z:-near.s,r:Math.min(w,d)*.46});
  }
  const used=new Map();
  for(const [,tall,points] of spec.lines){
    let last;
    for(const [idx,pt]of points.entries()){
      const p=corridorAnchor(pt);
      if(!clear(p,4.8)){last=null;continue}
      const next=corridorAnchor(points[idx+1]??points[idx-1]);
      const k=pt[1]+'/'+pt[2];
      const batch=cell(p,'高原输电线',1080);
      if(!used.has(k)){
        used.set(k,tower(batch,p,Math.atan2(p.x-next.x,next.z-p.z),tall));
        counts.pylons++;
      }
      const tip=used.get(k);
      if(last){
        const len=Math.hypot(last.p.x-p.x,last.p.z-p.z);
        if(len>12&&len<650&&Math.abs(last.p.s-p.s)<780)wireSpan(batch,last.tip,tip);
      }
      last={p,tip};
    }
  }
  for(const [,bridge,points] of spec.rail){
    const segments=points.map(corridorAnchor);
    for(let i=1;i<segments.length;i++){
      const p=segments[i-1],q=segments[i];
      const len=Math.hypot(q.x-p.x,q.z-p.z);
      if(len<.3||len>90||Math.abs(q.s-p.s)>96||!clear(p,3)||!clear(q,3))continue;
      if(!clear({x:(p.x+q.x)*.5,z:(p.z+q.z)*.5,y:p.y},len/2))continue;
      railway(cell(p,'青藏铁路',1120),p,q,bridge);counts.rail++;
    }
  }
  const sections=[...cells.values()];
  for(const c of sections){c.batch.finish(c.group,cube,tint,steel);delete c.batch}
  root.userData.counts=counts;
  let cursor=null;
  return {obstacles,update(s){
    const n=Math.floor(s/50);
    if(cursor===n)return;
    cursor=n;
    for(const {group,bin,reach} of sections){
      const show=Math.abs((bin+.5)*460-s)<=reach+280;
      if(show&&!group.parent)root.add(group);
      else if(!show&&group.parent)group.removeFromParent();
    }
  }};
}
