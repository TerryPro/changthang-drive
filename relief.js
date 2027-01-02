import * as T from 'three';
import { boundsFor } from './visibility.js';
import { createHorizon } from './survey.js';
import { isGlacier, isPass, geoMode, route, waterLevel } from './route.js';
import { cloudGLSL } from './atmosphere.js';
import { skyUniforms } from './conditions.js';

const W=401, H=441;
const index=isGlacier?2:isPass?1:0;

// Preserve actual sight lines and parallax, remap only depth to reserve the
// first 2.6 km of the camera frustum for the high resolution drivable terrain.
export async function createRelief(scene, assets, rock, surveyDEM) {
  const material=mountainMaterial(rock);
  // The seven survey routes have their own horizon. Do not fetch or
  // triangulate a legacy relief mesh only to discard it on these routes.
  if(surveyDEM)return createHorizon(scene,surveyDEM,material);
  const bytes=new Uint8Array(await (await fetch(assets[route.highlight?'ridge-'+route.id+'.bin':'relief.bin'])).arrayBuffer(),route.highlight?0:index*W*H*4,W*H*4);
  const xyz=new Float32Array(W*H*3), data=new Float32Array(W*H*3);
  const datum=geoMode ? route.baseAltitude : [4730,5000,3860][index];
  const factor=route.highlight?({g318:.72,g219:.94,namco:1.05,everest:1.04,g109:2.03,wild:1.56,kailash:1.25})[route.id]:[2.12,2.25,.67][index];
  for(let i=0;i<W*H;i++) {
    const h=bytes[4*i]+256*bytes[4*i+1];
    xyz[i*3]=(i%W-200)*100;
    xyz[i*3+1]=(h-datum)*factor;
    xyz[i*3+2]=(120-Math.floor(i/W))*100;
    data[i*3]=h;
    data[i*3+1]=bytes[4*i+2]/255;
    data[i*3+2]=bytes[4*i+3]/255;
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.BufferAttribute(xyz,3));
  geometry.setAttribute('biome',new T.BufferAttribute(data,3));
  // Progressively coarsen the outside of the survey area. All strips
  // use the same sampled rows and columns so the boundaries remain closed.
  function lod(step) {
    const column=[],row=[];
    for(let x=0;x<W;x+=step){
      if(step>1 || Math.abs(x-200)<65 || x%2===0)column.push(x);
    }
    for(let y=0;y<H;y+=step){
      if(step>1 || (y>65 && y<370) || y%2===0)row.push(y);
    }
    const ids=new Uint32Array((column.length-1)*(row.length-1)*6);
    let k=0;
    for(let y=1;y<row.length;y++) for(let x=1;x<column.length;x++) {
      const a=row[y-1]*W+column[x-1],b=row[y-1]*W+column[x];
      const c=row[y]*W+column[x-1],d=row[y]*W+column[x];
      ids[k++]=a; ids[k++]=b; ids[k++]=c;
      ids[k++]=c; ids[k++]=b; ids[k++]=d;
    }
    return new T.BufferAttribute(ids,1);
  }
  const levels=[lod(1),lod(2),lod(4)];
  geometry.setIndex(levels[0]);
  geometry.computeVertexNormals();

  // Preserve the original full-grid normals across all strip boundaries.
  const ridge=new T.Group();
  ridge.name='Copernicus DEM · '+route.id;
  const strips=levels.map(level=>horizonStrips(level.array));
  let detail=0;
  for(let i=0;i<strips[0].length;i++){
    const g=new T.BufferGeometry();
    for(const [name,attr] of Object.entries(geometry.attributes))g.setAttribute(name,attr);
    g.setIndex(strips[0][i].index);
    const mesh=new T.Mesh(g,material);
    mesh.frustumCulled=false;
    mesh.renderOrder=9990;
    mesh.onBeforeRender=(_renderer,_scene,camera)=>trimHorizon(g,strips[detail][i].tiles,camera);
    ridge.add(mesh);
  }
  scene.add(ridge);
  return {ridge,setDetail(scale){
    detail=scale<.7?2:scale<1?1:0;
    ridge.children.forEach((m,i)=>m.geometry.setIndex(strips[detail][i].index));
  }};
}

// Group whole cells into 4 km strips with 2 km column tiles. No new
// vertices, reduced sampling, or per-frame index buffer uploads.
function horizonStrips(ids) {
  const strips=Array.from({length:(H-1)/40},()=>Array.from({length:(W-1)/20},()=>[]));
  for(let i=0;i<ids.length;i+=6){
    const a=ids[i], tile=strips[Math.floor(a/(W*40))][Math.floor((a%W)/20)];
    for(let j=i;j<i+6;j++)tile.push(ids[j]);
  }
  return strips.map((columns,row)=>{
    const packed=new Uint32Array(columns.reduce((n,c)=>n+c.length,0));
    let offset=0;
    const tiles=columns.map((column,x)=>{
      const start=offset;
      packed.set(column,start);offset+=column.length;
      return {start,end:offset,x:x*2000-19000,z:10000-row*4000};
    });
    return {index:new T.BufferAttribute(packed,1),tiles};
  });
}

// The vertex shader compresses height, then normalizes the ray. For a
// perspective camera only the four angular planes matter here. Every vertex
// in the tile has |ray.y| <= .52 * range. Include a rounding margin.
function trimHorizon(geometry,tiles,camera) {
  if(!camera.isPerspectiveCamera){geometry.setDrawRange(0,Infinity);return;}
  const eye=camera.matrixWorld.elements, planes=boundsFor(camera).planes;
  let first=-1,end=0;
  tile:for(const t of tiles){
    const x=t.x-eye[12],z=t.z-eye[14];
    const maxY=.52*Math.hypot(Math.abs(x)+1000,Math.abs(z)+2000);
    for(let i=0;i<4;i++){
      const n=planes[i].normal;
      if(n.x*x+n.z*z+1000*Math.abs(n.x)+2000*Math.abs(n.z)+maxY*Math.abs(n.y)<-2)continue tile;
    }
    if(first<0)first=t.start;
    end=t.end;
  }
  geometry.setDrawRange(Math.max(first,0),first<0?0:end-first);
}

// A second camera renders the two infinite layers into a small linear target.
// The projected coordinates remain valid between updates and across mirror views.
export function lakeReflection(sky,ridge,water) {
  const target=new T.WebGLRenderTarget(640,360);
  const scene=new T.Scene();
  const reflectedSky=sky.clone();
  reflectedSky.onBeforeRender=()=>{};
  const reflectedRidge=ridge.clone();
  // Object3D.clone does not copy callbacks. Re-evaluate each shared buffer
  // against this camera, even on frames with several passes.
  reflectedRidge.children.forEach((m,i)=>m.onBeforeRender=ridge.children[i].onBeforeRender);
  scene.add(reflectedSky,reflectedRidge);
  const mirror=new T.PerspectiveCamera(), look=new T.Vector3();
  const frustum=new T.Frustum(), pv=new T.Matrix4();
  const uniforms=water.children[0]?.material.uniforms;
  let last=-Infinity;
  return (renderer, camera, scale)=>{
    if(!uniforms)return;
    uniforms.reflectAmount.value=0;
    if(scale<1 || camera.position.y<=waterLevel || skyUniforms.clouds.value>.86)return;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    if(!water.children.some(m=>Math.abs(m.geometry.boundingSphere.center.z-camera.position.z)<650 && frustum.intersectsObject(m)))return;
    const now=performance.now();
    uniforms.reflectAmount.value=1;
    if(now-last < (scale>1?44:100) && camera.position.distanceTo(look)<12)return;
    last=now;
    mirror.position.copy(camera.position); mirror.position.y=2*waterLevel-mirror.position.y;
    mirror.up.set(0,1,0).applyQuaternion(camera.quaternion); mirror.up.y*=-1;
    camera.getWorldDirection(look); look.y*=-1;
    mirror.lookAt(look.add(mirror.position));
    look.copy(camera.position);
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.updateMatrixWorld();
    reflectedSky.position.copy(mirror.position);
    uniforms.reflected.value=target.texture;
    uniforms.reflectPV.value.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
    const previous=renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    renderer.render(scene,mirror);
    renderer.setRenderTarget(previous);
  };
}

function mountainMaterial(rock){
  return new T.ShaderMaterial({
    uniforms:{...skyUniforms, strata:{value:rock}, snowline:{value:route.highlight?({g318:4820,g219:5490,namco:5280,everest:5510,g109:5050,wild:5530,kailash:5480})[route.id]:[5320,5420,4780][index]}},
    vertexShader: /* glsl */`
      attribute vec3 biome;
      varying vec3 world, info, n;
      varying float range;
      void main(){
        world=position; info=biome; n=normal;
        vec3 ray=position-cameraPosition;
        range=length(ray.xz);
        float nearBand=1.-smoothstep(770.,3650.,range);
        ray.y-=nearBand*(540.+max(0.,ray.y)*.88);
        ray.y=range*.52*tanh(ray.y/(max(range,1.)*.52));
        vec3 p=cameraPosition+normalize(ray)*(2730.0+min(3020.0,range*.062));
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: /* glsl */`
      ${cloudGLSL}
      uniform sampler2D strata;
      uniform vec3 haze;
      uniform float snowline, night;
      varying vec3 world, info, n;
      varying float range;
      void main(){
        vec3 normal=normalize(n);
        // Use both horizontal axes on receding slopes. A single elevation
        // projection stretches vertical bands across rock faces near the valley.
        float fold=texture2D(strata,world.xz/820.).r;
        vec2 st=world.xz+vec2(.37,-.41)*info.x+vec2(42.,24.)*fold;
        float rock=texture2D(strata,st/535.).r;
        float fine=texture2D(strata,st/117.).g;
        float grain=clamp(.41+rock*1.64+fine*2.15,.37,1.51);
        vec3 stone=mix(vec3(.074,.060,.056),vec3(.34,.235,.148),normal.y*info.z);
        stone=mix(stone,vec3(.125,.14,.087),smoothstep(.74,.98,normal.y)*(1.-info.y));
        float ice=info.x-snowline+(info.y-.4)*510.+(grain-.95)*380.+normal.z*128.;
        float shelves=texture2D(strata,st*vec2(.003,.00073)).r;
        float snow=smoothstep(-55.,110.,ice+(shelves-.24)*270.)*smoothstep(.31,.86,normal.y+.18*grain);
        float gullies=smoothstep(.12,.43,shelves+grain*.12+fold*.19);
        snow*=mix(.21,.97,gullies);
        snow*=smoothstep(.16,.74,normal.y+fold*.34);
        float aspect=clamp(normal.z*.5+.5,0.,1.);
        float stratum=sin(info.x*.164+world.x*.014+fold*7.+shelves*3.);
        float scarp=1.-smoothstep(.40,.93,normal.y);
        stone*=1.+scarp*(.20*stratum+.16*(fine-.22));
        // Preserve rock ribs between snow-filled gullies on the ridgeline.
        snow=clamp(snow+snow*(1.-snow)*(.68*(gullies-.4)+.38*aspect-.58*scarp),0.,1.);
        vec3 albedo=mix(stone*grain,vec3(.73,.82,.92)*(.36+.49*grain),snow);
        float direct=max(.0,dot(normalize(normal+.43*normalize(cross(dFdx(world),dFdy(world)))),solar))*cloudShade(world);
        vec3 sun=mix(vec3(1.12,1.,.86),vec3(1.48,.59,.25),golden);
        vec3 sky=mix(vec3(.25,.34,.51),vec3(.23,.19,.37),golden);
        vec3 color=albedo*(sky+direct*sun)*(.55+.66*info.z);
        color=color/(1.+color*.36);
        color*=mix(vec3(1.),vec3(.027,.045,.095),night);
        float fog=1.-exp(-range*(.000043+.00018*cover));
        fog+=.21*(1.-fog)*(1.-smoothstep(.0,.13,(world.y-cameraPosition.y)/max(range,1.)));
        fog=max(fog,smoothstep(.32,.89,cover));
        float sunward=max(0.,dot(normalize(world-cameraPosition),solar));
        vec3 air=mix(haze*vec3(.84,.94,1.06),haze,clamp(cover+golden,0.,1.));
        air+=vec3(.11,.061,.025)*pow(sunward,5.)*(1.-night)*(1.-cover);
        gl_FragColor=vec4(mix(color,air,fog),1.);
        #include <colorspace_fragment>
      }`,
  });
}
