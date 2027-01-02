import * as T from 'three';
import {createPhotoSites} from './photo-sites.js';
import {createCorridor} from './corridor.js';
import {path,route,sector,LENGTH,isPass,spurOffset,roadY,belowWater} from './route.js';
import {firTree,firMaterial} from './alpine.js';
import {boundsFor,detailFilter,forestFilter} from './visibility.js';
import {heightAt} from './terrain.js';

// All rigid details are registered in the metre frame, independent of the
// reference map ratio. Group by short sections for shadow and mirror culling.
export function createPassDetails(scene,land,sites){
  const spans=(route.sheet.ranges?.ways??[]).filter(w=>w.kind!=='road').map(w=>[route.station(w.start),route.station(w.end)]);
  const root=new T.Group();root.name='沿途设施';scene.add(root);
  const references=createPhotoSites(scene,land.rock);
  const obstacles=[],batches=[];
  const cube=new T.BoxGeometry(),forest=sector==='g318';
  const canopy=forest?firTree(98):null,farTree=forest?firTree(33):null,bark=forest?firMaterial():null;
  const intermediate=forest?firTree(58):null;
  const distant=forest?treeSilhouette(canopy):null;
  const sun=forest?scene.children.find(o=>o.isDirectionalLight&&o.castShadow):null;
  const stone=land.boulder.geometry;
  const matAO=new T.MeshBasicMaterial({transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  const c=document.createElement('canvas');c.width=c.height=64;
  const ctx=c.getContext('2d'),ramp=ctx.createRadialGradient(32,32,1,32,32,32);
  ramp.addColorStop(0,'#120e0bb3');ramp.addColorStop(.62,'#231b123b');ramp.addColorStop(1,'#35281500');
  ctx.fillStyle=ramp;ctx.fillRect(0,0,64,64);matAO.map=new T.CanvasTexture(c);
  const ao=new T.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const material=new T.MeshStandardMaterial({roughness:.79});
  const matrix=new T.Object3D(),tint=new T.Color();
  const signs=[-1,1].map(dir=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=192;
    const g=canvas.getContext('2d');g.fillStyle='#181f20';g.fillRect(0,0,192,192);
    g.fillStyle='#ffbc20';g.fillRect(6,6,180,180);
    g.translate(96,96);g.scale(dir,1);g.beginPath();g.moveTo(-70,-79);g.lineTo(-3,-79);
    g.lineTo(72,0);g.lineTo(-3,79);g.lineTo(-70,79);g.lineTo(5,0);g.closePath();
    g.fillStyle='#0b171e';g.fill();
    const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
    return new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0x4c4334,side:T.DoubleSide});
  });
  const face=new T.PlaneGeometry(.78,.78);
  for(let from=0;from<LENGTH;from+=300){
    const bucket=new Map();
    let seed=from+493;
    const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
    function piece(geo,p,y,w,h,d,col,yaw=0,pitch=0,mat=material){
      // Dense spruce draws used to include 300 m of forest on both sides
      // of the road in every mirror and shadow pass. Split only the trees
      // into spatial cells. Keep the same branch meshes, seeds and LOD.
      const cell=forest&&mat===bark?'/'+Math.floor(p.x/94)+'/'+Math.floor(p.z/94):'';
      const id=geo.id+'-'+mat.id+cell;
      if(!bucket.has(id))bucket.set(id,{geo,mat,transforms:[],colors:[]});
      const b=bucket.get(id);
      matrix.position.set(p.x,y,p.z);matrix.rotation.set(pitch,yaw,0,'YXZ');
      matrix.scale.set(w,h,d);matrix.updateMatrix();b.transforms.push(...matrix.matrix.elements);
      tint.setHex(col);b.colors.push(tint.r,tint.g,tint.b);
    }
    for(let s=from;s<Math.min(from+300,LENGTH);s+=6){
      const k=path.curvature(s,11),turn=Math.sign(k);
      if(spans.some(([a,b])=>s>a-5&&s<b+3))continue;
      for(const side of [-1,1]){
        const p=path.point(s,4.56*side),y=roadY(s);
        const fork=spurOffset(s);
        if(fork*side>0&&Math.abs(fork)<11)continue;
        const lakeGuard=sector==='g219'&&path.shoreDistance&&
          path.shoreDistance(p.x+52*side*Math.cos(p.a),p.z+52*side*Math.sin(p.a))<35&&
          path.shoreDistance(p.x-52*side*Math.cos(p.a),p.z-52*side*Math.sin(p.a))>55;
        const rail=lakeGuard||isPass&&(Math.abs(k)>.008&&side===-turn||heightAt(p.x+16*side*Math.cos(p.a),p.z+16*side*Math.sin(p.a))<y-2.8);
        if(rail){
          const q=path.point(s+6,4.56*side),dy=roadY(s+6)-y,len=Math.hypot(q.x-p.x,q.z-p.z,dy);
          const ridge=sector==='everest'&&Math.abs(k)>.008;
          const railTint=ridge?(s%12?0xd6cec0:0xa23321):0xb6b9b6;
          piece(cube,p,y-.041,.126,1.65,.161,ridge?0x646367:0x646969,-p.a);
          for(const offset of [.52,.69])piece(cube,{x:(q.x+p.x)/2,z:(q.z+p.z)/2},
            y+dy*.5+offset,.105,.155,len+.075,railTint,-Math.atan2(q.x-p.x,p.z-q.z),Math.asin(dy/len));
          piece(cube,p,y+.86,.11,.135,.052,0xffc45e,-p.a);
          if(ridge){
            piece(cube,p,y+.41,.144,.32,.174,s%12?0x8f3125:0xe2ddcc,-p.a);
            const rim=path.point(s,4.33*side),tip=path.point(s+6,4.33*side);
            const base=path.point(s+3,4.33*side);
            const span=Math.hypot(tip.x-rim.x,tip.z-rim.z);
            piece(cube,base,y+dy*.5-.32,.44,.71,span+.09,0x777068,-Math.atan2(tip.x-rim.x,rim.z-tip.z),Math.atan2(dy,span));
          }
          obstacles.push({x:4.56*side,z:-s,r:.14});
        }else if(sector!=='wild'&&s%48===0){
          piece(cube,p,y+.115,.115,1.59,.115,0xeee8d8,-p.a);
          piece(cube,p,y+.68,.12,.22,.12,0xbc3921,-p.a);
        }
        if(isPass&&Math.abs(k)>.011&&side===-turn&&s%24===0){
          const f=path.point(s,5.18*side);
          piece(cube,f,y+.6,.084,2.12,.084,0xa2a8a5);
          piece(face,f,y+1.68,1,1,1,0xffffff,-path.heading(s-10),0,signs[turn>0?1:0]);
        }
      }
      // A low pasture fence on gentle parts of the Baga plain. Clear spans
      // around junctions, steep banks and the real shore are left open.
      if(sector==='kailash'&&Math.abs(k)<.002&&s+6<LENGTH&&!spurOffset(s)&&!spurOffset(s+6)){
        const m=route.distanceAt(s);
        if((m<7800||m>10100&&m<17100||m>26000&&m<33700)&&s%516<405){
          const side=m<7800?-1:1,p=path.point(s,12.7*side),q=path.point(s+6,12.7*side);
          const a=heightAt(p.x,p.z),b=heightAt(q.x,q.z),d=b-a;
          if(Math.abs(d)<1.28&&!belowWater(p.x,p.z,a,1)&&!belowWater(q.x,q.z,b,1)){
            piece(cube,p,a+.29,.126,1.96,.126,s%30?0x58483d:0x948776,-p.a);
            for(const y of [.48,1.08])piece(cube,{x:(p.x+q.x)/2,z:(p.z+q.z)/2},
              a+d/2+y,.023,.024,Math.hypot(p.x-q.x,p.z-q.z,d)+.026,0x615b51,-Math.atan2(q.x-p.x,p.z-q.z),Math.atan2(d,6));
          }
        }
      }
      if(forest&&!spurOffset(s)&&!spurOffset(s+6)&&s+6<LENGTH){
        const m=route.distanceAt(s);
        const bend=path.heading(s+6)-path.heading(s);
        if(Math.abs(bend)<.14)for(const side of [-1,1]){
          // Old G318 cut walls and the low split-log fences outside Lulang.
          // The hill, not a fixed side of the road, determines the wall side.
          const hill=path.point(s,side*26),rise=heightAt(hill.x,hill.z)-roadY(s);
          const wall=rise>2.4&&m<20300;
          const meadow=m>20500&&m<32600&&Math.abs(rise)<1.7&&s%426<276;
          if(!wall&&!meadow)continue;
          const d=(wall?6.94:10.48)*side,p=path.point(s,d),q=path.point(s+6,d);
          const a=heightAt(p.x,p.z),b=heightAt(q.x,q.z);
          if(Math.abs(a-b)>1.14||belowWater(p.x,p.z,a,.24)||belowWater(q.x,q.z,b,.24))continue;
          const center={x:(p.x+q.x)/2,z:(p.z+q.z)/2};
          const len=Math.hypot(q.x-p.x,q.z-p.z,b-a),yaw=-Math.atan2(q.x-p.x,p.z-q.z),pitch=Math.asin((b-a)/len);
          if(wall){
            const h=Math.min(2.23,.47+rise*.17);
            piece(cube,center,(a+b+h)/2-.43,.75,h+.88,len+.18,0x686765,yaw,pitch);
            piece(cube,center,(a+b)/2+h,.86,.14,len+.11,0xb0a999,yaw,pitch);
            for(let j=0;j<4;j++){
              const r=path.point(s+j*1.5,d-side*.39);
              piece(cube,r,a+(b-a)*j/4+.33,.092,.15,.175,0x444340,-r.a);
            }
          }else{
            piece(cube,p,a+.43,.144,1.85,.127,0x584134,-p.a);
            for(const h of [.45,.91])piece(cube,center,(a+b)*.5+h,.083,.108,len+.22,0x776346,yaw,pitch);
          }
        }
      }
      const count=forest?11:4;
      for(let i=0;i<count;i++){
        const at=s+rand()*6,d=(rand()<.5?1:-1)*(9+rand()**1.4*(forest?146:46));
        if(Math.abs(d-spurOffset(at))<9)continue;
        const p=path.point(at,d),near=path.nearest(p.x,p.z);
        if(references.objects.some(o=>Math.abs(at-o.userData.station)<160&&
          (o.position.x-p.x)**2+(o.position.z-p.z)**2<(o.userData.radius+4)**2))continue;
        if(!near||Math.abs(near.d)<8||Math.abs(near.d-spurOffset(near.s))<7)continue;
        const y=heightAt(p.x,p.z);if(belowWater(p.x,p.z,y,.2))continue;
        if(path.groundCover&&(at>LENGTH-12||rand()>(at>route.station(31500)?.12:.48)))continue;
        const green=path.profile(at,2),rockiness=path.profile(at,3);
        const flat=forest&&Math.abs(y-roadY(at))<.138*Math.abs(near.d);
        const clearing=flat&&green>.68&&rockiness<.41;
        if(forest&&route.altitude(at)<4370&&rand()<(clearing?.067:.3+.64*path.sward(p.x,p.z))){
          const h=.58+rand()*.92,width=h*(.82+rand()*.48);
          piece(canopy,p,y-.34,width,h,width,[0xc6d0c3,0xfffcec,0xdadeb3][i%3],rand()*6.28,(rand()-.5)*.1,bark);
        }else{
          if(clearing||rand()>.32+.77*rockiness)continue;
          const r=(.1+rand()**3*1.57)*(.37+.88*rockiness);
          piece(stone,p,y-.06,r,r*(.46+rand()*.46),r*(.6+rand()),sector==='g219'?0x89796c:[0x826b5d,0x9b8a75,0x837975][i%3],rand()*6.28,rand()*.52,land.boulder.material);
          if(r>.32)piece(ao,p,y+.052,3.15*r,1,3.15*r,0xffffff,0,0,matAO);
        }
      }
    }
    const meshes=[];
    for(const b of bucket.values()){
      const m=new T.InstancedMesh(b.geo,b.mat,b.colors.length/3);
      m.instanceMatrix.array.set(b.transforms);m.instanceColor=new T.InstancedBufferAttribute(new Float32Array(b.colors),3);
      m.matrixAutoUpdate=false;m.receiveShadow=b.mat!==matAO;m.frustumCulled=true;m.computeBoundingSphere();
      if(forest&&b.mat===bark){
        // Also cover the sparse LOD's slightly different branch tip extents.
        m.boundingSphere.radius+=1.4;
        m.name='鲁朗林区 · 云杉';
        m.userData.firCell=true;
        // A mirror has a narrow viewing cone. Give it a separate compact
        // instance buffer so it never overwrites the main pass or shadows.
        const proxy=new T.InstancedMesh(b.geo,b.mat,m.count);
        proxy.instanceMatrix.copy(m.instanceMatrix);
        proxy.instanceColor=m.instanceColor.clone();
        proxy.boundingSphere=m.boundingSphere.clone();proxy.receiveShadow=true;
        proxy.layers.set(2);proxy.matrixAutoUpdate=false;
        proxy.name='林区镜像';
        proxy.userData.filter=detailFilter(proxy,[canopy,farTree,intermediate,distant.geo]);
        m.userData.filterTrees=forestFilter(m,[canopy,farTree,intermediate,distant.geo]);
        m.layers.set(1);
        m.add(proxy);
      }
      root.add(m);meshes.push(m);
    }
    batches.push({s:from+150,meshes});
  }
  const verge=grasses(root,land.tuft,references.objects);
  const markers=scenicSigns(root,land.boulder);
  if(sites)obstacles.push(...sites.obstacles);
  obstacles.push(...references.obstacles);
  const corridor=createCorridor(scene,references.objects);
  obstacles.push(...corridor.obstacles);
  let active=-1,prior=-Infinity;
  const previous=scene.onBeforeRender;
  scene.onBeforeRender=function(renderer,world,cam,...args){
    previous.call(this,renderer,world,cam,...args);
    if(cam.layers.isEnabled(1))verge.cull(boundsFor(cam));
    if(!forest)return;
    const colour=cam.layers.isEnabled(1);
    if(!colour&&!cam.layers.isEnabled(2))return;
    const frustum=boundsFor(cam);
    // The scene transforms are current, but Three updates its shadow
    // matrix later. Ultra cascades use the original, unfiltered buffers.
    const regular=colour&&sun?.visible&&sun.castShadow;
    if(regular)sun.shadow.updateMatrices(sun);
    const light=regular?sun.shadow.getFrustum():null;
    for(let j=Math.max(0,active-5);j<=Math.min(batches.length-1,active+5);j++){
      for(const m of batches[j].meshes){
        if(!m.visible||!m.userData.firCell)continue;
        if(colour){
          if(m.castShadow&&!regular)m.userData.filterTrees(null,null);
          else m.userData.filterTrees(frustum,m.castShadow?light:null);
          continue;
        }
        const proxy=m.children[0];
        if(!frustum.intersectsSphere(m.boundingSphere))continue;
        // Match the main pass LOD. Only drop individual trees that cannot
        // be seen through the mirror. No change to foliage detail.
        proxy.geometry=m.geometry;
        proxy.material=m.material;
        proxy.userData.filter(frustum);
      }
    }
  };
  return {obstacles,update(dt,station){
    markers(dt,station);verge(station);sites?.update(dt,station);corridor.update(station);references.update(station);
    // The simulation runs in several substeps per displayed frame. Avoid
    // reclassifying every invisible tree cell at each physics tick.
    if(Math.abs(prior-station)<1)return;
    prior=station;
    const here=forest?path.point(station):null;
    const bin=Math.floor(station/300);
    if(bin!==active){
      for(let j=0;j<batches.length;j++){
        const inside=Math.abs(j-bin)<=5;
        if(inside===(active>=0&&Math.abs(j-active)<=5)&&active>=0)continue;
        for(const m of batches[j].meshes){
          if(inside){if(m.parent!==root)root.add(m)}
          else m.removeFromParent();
        }
      }
      active=bin;
    }
    for(let j=Math.max(0,bin-5);j<=Math.min(batches.length-1,bin+5);j++)for(const m of batches[j].meshes){
      const b=batches[j];
      const dist=Math.abs(b.s-station);
      m.visible=dist<(m.geometry===stone?480:sector==='g318'?1200:880);
      if(!m.visible)continue;
      if(m.userData.firCell){
        // The limit is beyond the detailed shadow zone. A tight hairpin
        // still keeps close trees at full detail even at a long chainage.
        const center=m.boundingSphere.center;
        const dx=here.x-center.x,dz=here.z-center.z;
        // LOD follows the nearest possible tree in this cell, rather than
        // a 300 m section midpoint. Highly detailed branches stay close.
        const distance=Math.max(0,Math.hypot(dx,dz)-m.boundingSphere.radius);
        const far=distance>390;
        m.geometry=far?distant.geo:distance<85?canopy:distance<176?intermediate:farTree;
        m.material=far?distant.mat:bark;
      }
      m.castShadow=dist < 220&&m.material!==matAO;
    }
  }};
}

// Seeded 36 m sectors. Keep positions fixed while the car moves or turns.
function grasses(root,tuft,sites){
  const tiles=new Map(),dummy=new T.Object3D(),colour=new T.Color();
  let last;
  const update=s=>{
    const c=Math.floor(s/36);
    if(c===last)return;
    last=c;
    for(const [key,m] of tiles)if(Math.abs(key-c)>4){
      root.remove(m);m.dispose();tiles.delete(key);
    }
    for(let j=c-4;j<=c+4;j++){
      if(tiles.has(j))continue;
      let seed=(j+1798)*193;
      const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      const dry=sector==='everest'||sector==='g219';
      const count=dry?94:390;
      const grass=new T.InstancedMesh(tuft.geometry,tuft.material,count);
      grass.count=0;grass.name='风中草甸';grass.layers.set(1);
      for(let i=0;i<count;i++){
        const at=(j+random())*36,d=(random()<.5?-1:1)*(5.15+random()**1.65*25);
        if(Math.abs(d-spurOffset(at))<4.9)continue;
        const p=path.point(at,d),near=path.nearest(p.x,p.z);
        if(sites.some(o=>Math.abs(at-o.userData.station)<48&&
          (o.position.x-p.x)**2+(o.position.z-p.z)**2<(o.userData.radius+2)**2))continue;
        if(!near||Math.abs(near.d)<5.05)continue;
        const y=heightAt(p.x,p.z);
        if(belowWater(p.x,p.z,y,.2))continue;
        if(path.groundCover&&(at>LENGTH-8||random()>path.groundCover(p.x,p.z)*1.2+.06))continue;
        const size=(.52+random()*.67)*(dry?.76:1)*(.51+.89*path.profile(at,2));
        dummy.position.set(p.x,y-.035,p.z);dummy.rotation.set(0,random()*6.28,0);
        dummy.scale.set(size*1.8,size,size*1.4);dummy.updateMatrix();
        colour.setRGB(.56+random()*.28,(.59+.61*path.profile(at,2))+.23*random(),.44);
        grass.setMatrixAt(grass.count,dummy.matrix);grass.setColorAt(grass.count++,colour);
      }
      grass.receiveShadow=true;grass.computeBoundingSphere();root.add(grass);tiles.set(j,grass);
      if(grass.count)grass.userData.filter=detailFilter(grass,[tuft.geometry],.38);
    }
  };
  update.cull=frustum=>{
    for(const grass of tiles.values())if(frustum.intersectsSphere(grass.boundingSphere))grass.userData.filter?.(frustum);
  };
  return update;
}

// Distance wayfinding is deliberately separate from real highway kilometre
// posts: numbers here are distances along the reference itinerary.
function scenicSigns(root,boulder){
  const steel=new T.MeshStandardMaterial({color:0xb2babb,metalness:.6,roughness:.51});
  const poles=new T.CylinderGeometry(.045,.065,1,8);
  const markers=[],streamers=[];
  const pass=({everest:21625,g318:4075})[sector];
  function post(at,x,z,h){
    const m=new T.Mesh(poles,steel);
    m.position.set(x,h/2-.2,z);m.scale.y=h+.4;m.castShadow=true;at.add(m);
  }
  function place(s,side){
    const a=path.point(s,side);
    const group=new T.Group();
    group.position.set(a.x,heightAt(a.x,a.z),a.z);group.rotation.y=-a.a;
    group.name='路标 · '+Math.round(route.distanceAt(s));markers.push([s,group]);root.add(group);return group;
  }
  for(const [j,stage] of route.stages.entries()){
    if(route.sheet.ranges&&j!==0)continue;
    if(route.sheet.namco&&j!==0&&j!==4)continue;
    const station=j===0?100:stage.s-84,roadside=place(station,5.94);
    const canvas=document.createElement('canvas');canvas.width=768;canvas.height=356;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#112b30';ctx.fillRect(0,0,768,356);
    ctx.fillStyle=isPass?'#146458':'#385976';ctx.beginPath();ctx.roundRect(5,5,758,346,24);ctx.fill();
    ctx.strokeStyle='#dbeadc';ctx.lineWidth=8;ctx.beginPath();ctx.roundRect(15,15,738,326,20);ctx.stroke();
    ctx.fillStyle='#f1f2df';ctx.textAlign='center';ctx.font='bold 102px Microsoft YaHei';
    ctx.fillText(route.sheet.namco?(j===0?'那根拉山口':'纳木湖镇方向'):stage.name,387,150,625);ctx.fillRect(80,192,610,4);
    ctx.font='600 47px Arial';ctx.fillText(route.subtitle+'   /   '+(route.distanceAt(stage.s)/1000).toFixed(1)+' km',384,279,620);
    const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
    const face=new T.Mesh(new T.BoxGeometry(3.22,1.5,.065),new T.MeshStandardMaterial({map:tex,roughness:.64,emissiveMap:tex,emissive:0x494949}));
    face.position.y=2.28;face.castShadow=true;roadside.add(face);post(roadside,1.05,-.08,2.65);post(roadside,-1.05,-.08,2.65);
  }
  if(pass){
    const anchor=route.station(pass),ridge=place(anchor,8.1);
    const rock=new T.InstancedMesh(boulder.geometry,boulder.material,1);
    rock.setColorAt(0,new T.Color(0x8d8172));
    rock.scale.set(1.92,2.65,1.69);rock.position.y=.39;rock.castShadow=true;ridge.add(rock);
    const palette=[0x234482,0xe4e1cd,0xa2291c,0x347048,0xe4b453];
    const flagMat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.95});
    const pos=[],idx=[],rgb=[],rope=new T.LineBasicMaterial({color:0x4d3b28});
    for(let row=0;row<4;row++){
      const x=.3+row*1.9,z=-4+row*.35;
      post(ridge,x,z-4,4.2);post(ridge,x,z+12,3.8);
      const points=[];
      for(let i=0;i<=52;i++){
        const t=i/52,u=z-4+16*t,y=4.2-.4*t-1.03*Math.sin(t*Math.PI);
        points.push(new T.Vector3(x,y,u));
        if(i===52)continue;
        const k=pos.length/3,col=new T.Color(palette[(i+row)%5]);
        for(let b=0;b<3;b++)for(let d=0;d<2;d++){
          pos.push(x-.13*b,y-.15*b,u+d*.274);rgb.push(col.r,col.g,col.b);
        }
        idx.push(k,k+1,k+2,k+2,k+1,k+3,k+2,k+3,k+4,k+4,k+3,k+5);
      }
      ridge.add(new T.Line(new T.BufferGeometry().setFromPoints(points),rope));
    }
    const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));g.setIndex(idx);g.computeVertexNormals();
    const flags=new T.Mesh(g,flagMat);ridge.add(flags);streamers.push({anchor,g,pos});
  }
  let time=0;
  return (dt,s)=>{
    time+=dt;
    for(const [at,m] of markers)m.visible=Math.abs(at-s)<720;
    for(const {anchor,g,pos} of streamers){
      if(Math.abs(anchor-s)>120)continue;
      const a=g.attributes.position;
      for(let i=0;i<a.count;i++){
        const u=Math.floor((i%6)/2)*.5,wave=Math.sin(pos[i*3+2]*4+time*8+u*1.3);
        a.setX(i,pos[i*3]-u*.13*wave);a.setY(i,pos[i*3+1]+u*.12*wave);
      }
      a.needsUpdate=true;
    }
  };
}

// Rasterize the near spruce's own branch geometry once. Three azimuths at
// distance cost six triangles per instance and retain branch and trunk colour.
function treeSilhouette(near){
  const canvas=document.createElement('canvas');canvas.width=384;canvas.height=256;
  const ctx=canvas.getContext('2d'),pos=near.attributes.position,tint=near.attributes.color;
  const points=[],uv=[],indices=[],normals=[],colours=[];
  const color=new T.Color();
  for(let side=0;side<3;side++){
    const theta=side*Math.PI/3,c=Math.cos(theta),s=Math.sin(theta);
    for(let i=0;i<pos.count;i+=3){
      ctx.beginPath();
      for(let j=i;j<i+3;j++){
        const u=(pos.getX(j)*c+pos.getZ(j)*s)/6+.5;
        ctx.lineTo(128*(side+u),256*(1-(pos.getY(j)+.5)/12));
      }
      color.fromBufferAttribute(tint,i+1);
      ctx.fillStyle=color.getStyle();ctx.fill();
    }
    for(const [x,y] of [[0,0],[0,1],[1,0],[1,1]]){
      points.push((x-.5)*6*c,y*12-.5,(x-.5)*6*s);
      uv.push((side+x)/3,y);normals.push(0,1,0);colours.push(.88,.88,.88);
    }
    const k=side*4;
    indices.push(k,k+1,k+2,k+1,k+3,k+2);
  }
  const geo=new T.BufferGeometry();
  for(const [k,a,n] of [['position',points,3],['uv',uv,2],['normal',normals,3],['color',colours,3]])
    geo.setAttribute(k,new T.Float32BufferAttribute(a,n));
  geo.setIndex(indices);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  return {geo,mat:new T.MeshStandardMaterial({map,vertexColors:true,alphaTest:.26,side:T.DoubleSide,roughness:1})};
}
