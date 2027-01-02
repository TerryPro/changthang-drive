// Local 3D66 build only. The regular build excludes both this module and its assets.
import * as T from 'three';
import {prepareCabinCulling} from './vehicle-visibility.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { tankDisplay } from './tank-display.js';
import { detailCabin } from './tank-cabin.js';
import { createMirrors } from './mirrors.js';
import { addWeathering } from './weathering.js';
import { createWindscreen } from './windscreen.js';
import { mirrorGeometry, decalTexture } from './vehicle.js';

export async function loadLocalTank(assets) {
  const loader = new T.TextureLoader();
  const maps = {};
  const [model] = await Promise.all([
    new GLTFLoader().loadAsync(assets['local/vehicle.glb']),
    ...[1,2,3,4,6].map(async id => {
      const map = await loader.loadAsync(assets['local/'+id+'.jpg']);
      map.flipY = false;
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 4;
      maps[id] = map;
    }),
  ]);
  const parts = new Map();
  // Door and tailgate panels keep their original pivot and material groups.
  parts.panels=[];
  model.scene.updateMatrixWorld(true);
  model.scene.traverse(obj => {
    if (!obj.isMesh) return;
    const name = obj.material.name;
    const geo = obj.geometry.applyMatrix4(obj.matrixWorld);
    const id=Number(obj.name.match(/^part(\d+)/)?.[1]);
    const joint=id>=90&&id<=99?'doorL':id>=80&&id<=89?'doorR':id>=65&&id<=73?'hatch':id===40?'roof':null;
    if(joint&&name!=='roof'){parts.panels.push({joint,name,geo});return;}
    if (!parts.has(name)) parts.set(name,[]);
    parts.get(name).push(geo);
  });
  for (const [name, list] of parts) {
    const geo = list.length === 1 ? list[0] : mergeGeometries(list);
    if (!geo) throw new Error('无法合并车模部件 '+name);
    parts.set(name, geo);
  }
  return {parts, maps};
}

// Part 40 is the curved sunroof insert. The source UVs collapse to a single
// point, so project the ceramic border onto the glass in vehicle coordinates.
function sunroofMaterial(geometry,envMap) {
  const {position,uv}=geometry.attributes;
  geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox;
  for(let i=0;i<position.count;i++) {
    uv.setXY(i,(position.getX(i)-min.x)/(max.x-min.x),(position.getZ(i)-min.z)/(max.z-min.z));
  }
  const canvas=document.createElement('canvas');
  canvas.width=512;
  canvas.height=256;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#191b1e';
  ctx.fillRect(0,0,512,256);
  ctx.fillStyle='#53585c';
  ctx.beginPath();
  ctx.roundRect(20,19,472,218,27);
  ctx.fill();
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  return new T.MeshPhysicalMaterial({map,envMap,roughness:0.19,metalness:0.1,
    clearcoat:1,clearcoatRoughness:0.12});
}

function materials(maps, envMap) {
  const surface = (color,roughness,metalness=0,props={}) =>
    new T.MeshStandardMaterial({color,roughness,metalness,...props});
  const lit = (color,map,emissive=color) => surface(color,0.25,0.1,{
    map,emissive,emissiveMap:map,emissiveIntensity:0,side:T.DoubleSide,
  });
  const chrome = surface(0xd4d8dd,0.21,0.92,{envMap});
  const trim = surface(0xffffff,0.56,0.035,{map:maps[2],side:T.DoubleSide,
    emissiveMap:maps[2],emissive:0xa6bfea,emissiveIntensity:0});
  const plate = decalTexture();
  plate.repeat.set(0.5,166/512);
  plate.offset.y = 1-166/512;
  return {
    paint:new T.MeshPhysicalMaterial({color:0xff590b,metalness:0.26,roughness:0.22,
      clearcoat:1,clearcoatRoughness:0.1,envMap}),
    rubber:surface(0x25262a,0.52,0.05),
    glass:surface(0x364854,0.09,0.52,{envMap,transparent:true,opacity:0.59,depthWrite:false,side:T.DoubleSide}),
    roofRails:surface(0xe4e6e8,0.29,0.54,{envMap}),
    liner:surface(0xe8dcd4,0.86),
    satin:surface(0x72757a,0.33,0.72,{envMap}), chrome, hub:chrome, badge:chrome,
    seats:surface(0xffffff,0.67,0,{map:maps[3],side:T.DoubleSide,emissive:0x2b0807,emissiveIntensity:0}),
    trim, steer:trim, cowl:surface(0x181a1c,0.69),
    door:surface(0xffffff,0.6,0.03,{map:maps[4],side:T.DoubleSide,emissive:0x121726,emissiveIntensity:0}),
    spare:surface(0x303034,0.57), staticMirror:surface(0x8095a5,0.12,0.8),
    lens:surface(0x88a1b5,0.04,0.37,{envMap,transparent:true,opacity:0.22,depthWrite:false}),
    reflector:surface(0x8c97a3,0.24,0.86,{envMap}),
    lighting:surface(0xffffff,0.38,0.08,{map:maps[1]}),
    head:lit(0xffffff,maps[1],0xfff5e8), fog:lit(0xffffff,maps[1],0xffddae),
    tail:lit(0xffc3af,maps[1],0xff3020), stop:lit(0x720305,null,0xff0b02),
    plate:surface(0xffffff,0.47,0,{map:plate}),
    tyre:surface(0xffffff,0.84,0,{map:maps[6],bumpMap:maps[6],bumpScale:0.0018,vertexColors:true}),
    cap:chrome, rim:surface(0x28292c,0.23,0.8,{envMap}), spoke:surface(0x777b80,0.27,0.85,{envMap}),
    disc:surface(0x5a5b5c,0.54,0.72), brake:surface(0x6a6b70,0.37,0.46),
    reverse:lit(0xe6edf5,null),
  };
}

function group(parent,name,x=0,y=0,z=0) {
  const obj = new T.Group();
  obj.name=name;
  obj.position.set(x,y,z);
  parent.add(obj);
  return obj;
}
function mesh(parent,name,geo,mat) {
  const obj=new T.Mesh(geo,mat);
  obj.name=name;
  obj.castShadow=obj.receiveShadow=!mat.transparent && !mat.isMeshBasicMaterial;
  parent.add(obj);
  return obj;
}

// Use the existing curved display surface, including its rounded perimeter.
function remapDisplay(geometry) {
  const {position:p,uv}=geometry.attributes;
  for(let i=0;i<p.count;i++) {
    const u=T.MathUtils.clamp((p.getX(i)+0.524)/0.666,0,1);
    const v=T.MathUtils.clamp((p.getY(i)-1.145)/0.13,0,1);
    uv.setXY(i,u,v);
  }
}

function remapPlates(geo) {
  const {position:p,uv}=geo.attributes;
  for(let i=0;i<p.count;i++) {
    const front=p.getZ(i)<0;
    uv.setXY(i,front?(0.22-p.getX(i))/0.443:(p.getX(i)+0.704)/0.438,
      front?(p.getY(i)-0.562)/0.137:(p.getY(i)-0.502)/0.146);
  }
}

function tintTyre(geo) {
  // The source atlas encodes light tread blocks and dark sidewalls.
  const {position:p}=geo.attributes;
  const tint=new T.BufferAttribute(new Float32Array(p.count*3),3);
  for(let i=0;i<p.count;i++) {
    const r=Math.hypot(p.getY(i),p.getZ(i));
    const v=0.045+0.36*(1-T.MathUtils.smoothstep(r,0.327,0.355));
    tint.setXYZ(i,v,v,v);
  }
  geo.setAttribute('color',tint);
}

const mirrorLayout = side => ({
  x:side*0.913, y:1.31, z:-0.54, yaw:-side*0.28,
  w:0.156, h:0.167, radius:0.024,
});

export function createLocalTank(scene,{parts,maps},music) {
  const root=new T.Group();
  root.name='tank300';
  root.userData.localTank=true;
  const eye=new T.Vector3(-0.366,1.469,0.151);
  const M=materials(maps,scene.environment);
  M.roof=sunroofMaterial(parts.get('roof'),scene.environment);
  // Squash the contact patch in the world-up direction as the tire rotates.
  const compression={value:0};
  M.tyre.onBeforeCompile=shader=>{
    shader.uniforms.flex=compression;
    shader.vertexShader='uniform float flex;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vec3 upAxis=normalize(vec3(modelMatrix[0].y,modelMatrix[1].y,modelMatrix[2].y));
      float bottom=-dot(position,upAxis);
      float flattening=smoothstep(.283,.365,bottom);
      transformed.x+=sign(position.x)*flattening*(.004+.01*flex);
      transformed+=upAxis*max(.0,bottom-.363+.005*flex);`);
  };
  const display=tankDisplay(music);
  M.display=display.material;
  remapDisplay(parts.get('display'));
  remapPlates(parts.get('plate'));
  const pivots=[];
  for (const id of ['FL','FR','RL','RR']) {
    const tire=parts.get(id+'_tyre');
    tire.computeBoundingBox();
    const center=tire.boundingBox.getCenter(new T.Vector3());
    const pivot=group(root,'wheel'+id,...center.toArray());
    const spin=group(pivot,'roll'+id);
    pivots.push({pivot,spin,height:center.y,front:id[0]==='F'});
    for (const part of ['tyre','rim','spoke','cap','disc','brake']) {
      const geo=parts.get(id+'_'+part);
      geo.translate(-center.x,-center.y,-center.z);
      if(part==='tyre') tintTyre(geo);
      mesh(part==='brake'?pivot:spin,part+id,geo,M[part]);
    }
  }
  // In aerial and distant photo views omit the detailed dashboard and
  // inner door panels. Seats stay in place behind the tinted glass.
  const lod=new T.LOD();
  root.add(lod);
  const cabin=new T.Group();
  cabin.name='cockpitDetail';
  lod.addLevel(cabin,0);
  lod.addLevel(new T.Group(),16,0.12);
  const column=group(cabin,'column',-0.37,1.179,-0.361);
  column.rotation.x=-0.413;
  column.updateMatrix();
  const wheel=group(column,'steeringWheel');
  const inverse=column.matrix.clone().invert();
  const clock=detailCabin(cabin,wheel,parts,M);
  const ambient=cabin.getObjectByName('interior:ambient');
  const outside=group(root,'exteriorDetail');
  const panes=[];
  const joints={doorL:group(root,'driverDoor',-.79,0,-.72),doorR:group(root,'passengerDoor',.79,0,-.72),
    hatch:group(root,'tailgate',.6,0,2.09)};
  for(const {joint,name,geo} of parts.panels){
    const pivot=joints[joint],p=pivot.position;
    geo.translate(-p.x,-p.y,-p.z);
    const obj=mesh(pivot,name,geo,M[name]);
    if(name==='glass'||name==='staticMirror')panes.push(obj);
  }
  for(const [part,geo] of parts) {
    if(part.includes('_')||part==='mirrorBack') continue;
    const rotates=part==='steer'||part==='hub';
    if(rotates) geo.applyMatrix4(inverse);
    const interior=rotates||['trim','display','door','mirrorBack','seats','liner'].includes(part);
    const parent=rotates?wheel:interior && part!=='seats'?cabin:part==='paint'||part==='rubber'?root:outside;
    const obj=mesh(parent,part==='display'?'interior:digitalDashboard':part,geo,M[part]);
    if(part==='roof')joints.roof=obj;
    if(interior) obj.castShadow=false;
    if(part==='glass'||part==='staticMirror') panes.push(obj);
  }
  root.traverse(o=>{
    if(o.isMesh&&['paint','seats','rubber','door','trim','satin','reflector'].includes(o.name))prepareCabinCulling(o);
  });
  const beams={head:[],fog:[]};
  for(const side of [-1,1]) {
    beams.head.push(new T.Vector3(side*0.558,0.879,-2.16));
    beams.fog.push(new T.Vector3(side*0.75,0.57,-2.24));
    group(root,'headLamp',...beams.head.at(-1).toArray());
    group(root,'tailLamp',side*0.707,1.016,2.19);
    const reverse=mesh(root,'reverseLens',new T.BoxGeometry(0.067,0.023,0.008),M.reverse);
    reverse.position.set(side*0.705,0.904,2.19);
  }
  const rear=group(root,'rearviewMirror',0,1.571,-0.423);
  rear.rotation.set(0.05,-0.24,0,'YXZ');
  mesh(rear,'rearHousing',new RoundedBoxGeometry(0.247,0.085,0.032,4,0.015),M.rubber);
  const backing=mesh(rear,'rearBacking',mirrorGeometry(0.224,0.068,0.02,false),M.staticMirror);
  backing.position.z=0.0165;
  const mirrors=createMirrors(root,rear,mirrorGeometry,mirrorLayout);
  const glance=[-1,1].map(side=>{
    const {x,y,z}=mirrorLayout(side);
    return {pitch:Math.atan2(y-eye.y,Math.hypot(x-eye.x,z-eye.z)),yaw:Math.atan2(eye.x-x,eye.z-z)};
  });
  const wipe=createWindscreen(root);
  const frame=root.getObjectByName('windscreen');
  frame.position.set(0,1.201,-0.919);
  frame.rotation.x=0.74;
  frame.scale.set(0.892,0.986,1);

  // Reuse the live twin-display texture for a dim night-time reflection.
  const ghost=new T.Mesh(new T.PlaneGeometry(.75,.139),new T.MeshBasicMaterial({
    map:display.material.map,transparent:true,depthWrite:false,side:T.DoubleSide,
    blending:T.AdditiveBlending,opacity:0,toneMapped:false}));
  ghost.name='Instrument reflection';ghost.scale.y=-1;ghost.renderOrder=2;
  ghost.position.set(-.18,.17,.005);frame.add(ghost);
  let time=0, steering=0, roll=0, dark=false, rain=false, lamps='off', wipers='off', inside=false;
  const nav={},direction=new T.Vector3();
  const screen=cabin.getObjectByName('interior:digitalDashboard');
  const ray=new T.Raycaster();
  function touchScreen(camera,point){
    // Input can arrive after a physics tick but before the next draw.
    screen.updateWorldMatrix(true,false);
    wheel.updateWorldMatrix(true,true);
    ray.setFromCamera(point,camera);
    const hit=ray.intersectObject(screen,false)[0];
    if(hit && !ray.intersectObject(wheel,true).some(item=>item.distance<hit.distance))display.press(hit.uv);
  }
  function setConditions(lights,mode,wet,night,s,x,branch,drive) {
    ghost.material.opacity=drive.engine.phase==='off'?0:drive.sky.night*.066;
    nav.engine=drive.engine;
    nav.power=drive.power;
    compression.value=Math.min(1,Math.abs(drive.power.ax)*.07+drive.power.shock*.55);
    nav.changeMode=drive.changeMode;
    nav.minutes=drive.sky.minutes;
    nav.surface=drive.surface.label;
    ambient.visible=drive.sky.night>0.04 && drive.engine.phase!=='off';
    ambient.material.color.setHex(0x64c4ff).multiplyScalar(drive.sky.night*0.42);
    lamps=lights; wipers=mode; dark=night; rain=wet;
    Object.assign(nav,{s,x,branch});
    M.head.emissiveIntensity=lights==='high'?7:lights==='off'?0.17:3.6;
    M.trim.emissiveIntensity=night?0.075:0;
    M.door.emissiveIntensity=night?0.24:0;
    M.seats.emissiveIntensity=night?0.48:0;
    M.fog.emissiveIntensity=lights==='fog'?3:0;
    nav.surfaceMix=drive.surface;
    M.paint.clearcoatRoughness=wet?0.045:0.115;
    const level=scene.environmentIntensity;
    M.paint.envMapIntensity=level*(wet?4:2.5);
    M.glass.envMapIntensity=level*3.8;
    M.roof.envMapIntensity=level*3.8;
    M.roof.clearcoatRoughness=wet?0.045:0.12;
    for (const mat of [M.satin,M.chrome,M.roofRails,M.reflector,M.lens,M.rim]) mat.envMapIntensity=level*3.35;
  }
  function update(dt=0,speed=0,steer=0,brake=false,cockpit=false,travel=null) {
    time+=dt;
    steering=T.MathUtils.damp(steering,steer,14,dt);
    if(nav.surfaceMix){
      const {water,mud,gravel}=nav.surfaceMix;
      const dirt=(nav.tyreDirt??0)+dt*(Math.abs(speed)*.018*(mud+gravel*.07)-water*.42-(rain?.025:0));
      nav.tyreDirt=T.MathUtils.clamp(dirt,0,1);
      M.tyre.color.setRGB(1+1.15*nav.tyreDirt,1+.48*nav.tyreDirt,1-.1*nav.tyreDirt);
    }
    roll=(roll-speed*dt/0.37013)%(2*Math.PI);
    for(const [i,{pivot,spin,height,front}] of pivots.entries()) {
      pivot.position.y=height+(travel?.[i]??0);
      spin.userData.slip=((spin.userData.slip||0)-(nav.power?.wheels[i].slip??0)*dt*9)%(2*Math.PI);
      spin.rotation.x=roll+spin.userData.slip;
      if(front) pivot.rotation.y=-steering*0.48;
    }
    wheel.rotation.z=-steering*2.3;
    M.tail.emissiveIntensity=brake?2.4:lamps==='off'?0.08:0.68;
    M.stop.emissiveIntensity=brake?2.5:0;
    M.reverse.emissiveIntensity=speed< -0.3?3:0;
    ghost.visible=cockpit&&ghost.material.opacity>.002;
    if(cockpit!==inside) {
      for(const obj of panes) obj.visible=!cockpit;
      mirrors.invalidateMirrors();
    }
    if(cockpit) mirrors.adjustMirrors(dt,speed< -0.3,dark);
    wipe(dt,wipers,rain,dark,speed);
    if(cockpit||!dt) {
      nav.clock=clock(nav.minutes??918);
      nav.lamps=lamps;
      nav.brake=brake;
      direction.set(0,0,-1).applyQuaternion(root.parent?.quaternion??root.quaternion);
      nav.heading=Math.atan2(direction.x,-direction.z);
      display.refresh(time,nav,speed,(nav.engine?.rpm??0)/1000,dark,!inside||!dt);
    }
    inside=cockpit;
  }
  const chassis={frontAxle:-1.376,wheelbase:2.752,track:1.612,acceleration:8.65,suspension:0.79};
  const views=[
    {label:'中控屏',eye:new T.Vector3(-0.02,1.399,-0.115),pitch:-0.404,fov:29},
    {label:'仪表盘',eye:new T.Vector3(-0.36,1.308,-0.348),pitch:-0.35,fov:43},
    {label:'座舱全景',eye:new T.Vector3(0,1.414,0.425),pitch:-0.177,fov:66},
  ];
  return {root,eye,joints,paint:M.paint,chassis,weathering:addWeathering(root,M.paint),glance,pitch:-0.186,beams,update,setConditions,
    views,touchScreen,toggleScreen:display.toggle,...mirrors};
}
