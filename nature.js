import * as T from 'three';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {boundsFor,detailFilter} from './visibility.js';
import {atmosphere} from './atmosphere.js';
import {path,route,belowWater,LENGTH,roadX, isGlacier, isPass, spurOffset, onDeck, stageAt} from './route.js';
import {heightAt} from './terrain.js';

// Four indexed meshes, each with its own vertex colours. Instancing keeps
// this pass at four draw calls regardless of the length of a route.
export async function createNature(scene,assets) {
  let buffer=await (await fetch(assets['nature.bin'])).arrayBuffer();
  if(__FULL__){
    const byteLength=new DataView(buffer).getUint32(0,true);
    await MeshoptDecoder.ready;
    const decoded=new Uint8Array(byteLength);
    MeshoptDecoder.decodeVertexBuffer(decoded,byteLength/4,4,new Uint8Array(buffer,4));
    buffer=decoded.buffer;
  }
  let cursor=0;
  function read(Type,count) {
    const view=new Type(buffer,cursor,count);
    cursor+=view.byteLength;
    return view;
  }
  const group=new T.Group();
  group.name='Plateau understory';
  scene.add(group);
  const weather={value:new T.Vector2()};
  const batches=[80,420,350,820].map((count,i)=>{
    const [n,k]=read(Uint32Array,2);
    const g=new T.BufferGeometry();
    for(const name of ['position','color'])g.setAttribute(name,new T.BufferAttribute(read(Float32Array,n*3),3));
    g.setIndex(new T.BufferAttribute(read(Uint32Array,k),1));
    g.computeVertexNormals();
    const material=new T.MeshStandardMaterial({vertexColors:true,roughness:.96,side:i>1?T.DoubleSide:T.FrontSide});
    // Wind bends the tips, never the roots. Rocks keep a dry rim and collect
    // snow only on their up-facing surfaces, in the same light as the ground.
    material.customProgramCacheKey=()=>i>1?'sedge4':'scree4';
    material.onBeforeCompile=shader=>{
      shader.uniforms.gust=atmosphere.wind;
      shader.uniforms.weatherMix=weather;
      shader.vertexShader='uniform vec2 gust; varying vec3 localRock; varying float upFace;\n'+
        shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
          localRock=position;upFace=normalize(mat3(instanceMatrix)*normal).y;
          ${i>1?`
          vec2 place=instanceMatrix[3].xz;
          float wave=sin(dot(place,vec2(.64,.31))-gust.x*.24);
          float gusts=sin(dot(place,vec2(.14,-.09))-gust.x*.095);
          transformed.xz+=vec2(.11,.045)*max(0.,position.y)*(.4+wave*.6+gusts*.58);`:''}`);
      shader.fragmentShader='uniform vec2 weatherMix; varying vec3 localRock; varying float upFace;\n'+
        shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
          ${i<2?`
          float vein=sin(dot(localRock,vec3(7.3,52.,8.2))+sin(localRock.z*21.)*.7);
          diffuseColor.rgb*=1.+.14*vein-.23*weatherMix.x;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.67,.75,.83),weatherMix.y*smoothstep(.27,.93,upFace+vein*.15));`:`
          diffuseColor.rgb*=.64+.52*smoothstep(.0,.24,localRock.y);
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.54,.62,.68),weatherMix.y*.55);`}`);
    };
    const mesh=new T.InstancedMesh(g,material,count);
    mesh.receiveShadow=true;
    mesh.layers.set(1);
    mesh.castShadow=i===0;
    mesh.frustumCulled=false;
    mesh.name=['Boulder','Boulder LOD','Steppe grass','Sedge'][i];
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    mesh.count=0;
    group.add(mesh);
    return mesh;
  });
  let previous, quality, lateralTile;
  // Non-shadowing batches are layer 1 only. Compact for the actual camera,
  // including a new heading when the driver looks back without moving.
  const filters=[];
  const visible=camera=>{
    if(!camera)return;
    const volume=boundsFor(camera);
    for(const filter of filters)filter(volume);
  };
  const dummy=new T.Object3D(),tint=new T.Color();
  return (s,detail,drive,carX,camera)=>{
    weather.value.set(drive.sky.rain,drive.sky.snow);
    const bank=Math.round((carX-roadX(drive.s))/14);
    const tile=Math.round(s/12);
    if(tile===previous && quality===detail && lateralTile===bank)return visible(camera);
    lateralTile=bank;
    previous=tile; quality=detail;
    for(const mesh of batches)mesh.count=0;
    const reach=Math.ceil(9*detail);
    for(let j=tile-reach;j<=tile+reach;j++){
      let seed=(Math.imul(j,2791)+78193)>>>0;
      const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      for(let cluster=0;cluster<14;cluster++) {
        const u=12*(j+random());
        const side=random()<.5?-1:1,offset=side*(5.55+random()**2*18)+bank*14;
        const point=path?.point(u,offset);
        const growth=point&&path.sward?path.sward(point.x,point.z):null;
        const rocky=random()<(growth==null?(stageAt(u)>5?.63:.32):.71-.61*growth);
        const n=rocky?4:9;
        for(let i=0;i<n;i++) {
          const d=offset+(random()-.5)*2.85, at=u+(random()-.5)*3.5;
          let size=(rocky?(i===0 ? 0.36:.09):.88)*(.43+random()*1.35);
          if(growth!=null&&!rocky)size*=.68+growth*.85;
          const yaw=random()*6.283, seedColor=random();
          const dist=Math.hypot(at-tile*12,d-bank*14);
          if(dist>(rocky?101:53)*detail || Math.abs(d)<5+size || Math.abs(d-spurOffset(at))<5)continue;
          const frame=path?.point(at,d);
          const x=frame?.x??roadX(at)+d, z=frame?.z??-at, y=heightAt(x,z);
          if(path&&(belowWater(x,z,y,.25)||Math.abs(path.nearest(x,z)?.d??99)<5+size))continue;
          if(path?.groundCover&&(at>LENGTH-8||(!rocky&&path.groundCover(x,z)<.13)))continue;
          if(onDeck(at,x,size)||(!isPass&&y<.14) || (!rocky && !path && stageAt(at)===7))continue;
          const mesh=batches[rocky?(dist<26*detail && size>.22?0:1):(dist<17*detail && i<5?2:3)];
          if(mesh.count>=mesh.instanceMatrix.count)continue;
          const snow=path?route.altitude(at)>5150:stageAt(at)===7;
          if(rocky)tint.setScalar((snow?2.5:1)*(.64+.68*seedColor));
          else if(growth!=null)tint.setRGB(1.51-.81*growth,.72+.40*growth+.18*seedColor,.54+.21*growth);
          else tint.setRGB(isGlacier ? 0.71:1.36,.82+seedColor*.33,.75);
          dummy.position.set(x,y-(rocky ? 0.21*size:.02),z);
          dummy.rotation.set(0,yaw,rocky ? 0.38*(seedColor-.5):0);
          dummy.scale.set(size*(rocky ? .84+seedColor*.55:1.7),size*(rocky?.62+seedColor*.62:1),size);
          dummy.updateMatrix();
          mesh.setMatrixAt(mesh.count,dummy.matrix);
          mesh.setColorAt(mesh.count++,tint);
        }
      }
    }
    filters.length=0;
    for(const mesh of batches){
      mesh.instanceMatrix.needsUpdate=true;
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;
      if(!mesh.count||mesh.castShadow)continue;
      mesh.computeBoundingSphere();
      filters.push(detailFilter(mesh,[mesh.geometry],.28));
    }
    visible(camera);
  };
}

// A bounded ring of independent quads. Rear tyre contacts use the same
// ground sampler as the suspension, including spurs and off-road travel.
export function createTracks(scene,car) {
  const count=390, g=new T.BufferGeometry();
  const vertices=new T.BufferAttribute(new Float32Array(count*8*3),3).setUsage(T.DynamicDrawUsage);
  const marks=new T.BufferAttribute(new Float32Array(count*8*3),3).setUsage(T.DynamicDrawUsage);
  g.setAttribute('position',vertices);
  g.setAttribute('mark',marks);
  const indices=[];
  for(let i=0;i<count*8;i+=4)indices.push(i,i+1,i+2,i+2,i+1,i+3);
  g.setIndex(indices);
  const m=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    vertexShader:`attribute vec3 mark; varying vec3 st;
    void main(){st=mark;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 st;
    void main(){
      float edge=1.-smoothstep(.66,1.,abs(st.x));
      float tread=.78+.22*cos(st.y*37.+abs(st.x)*3.);
      gl_FragColor=vec4(.021,.014,.011,edge*tread*st.z);
      #include <colorspace_fragment>
    }`
  });
  const mesh=new T.Mesh(g,m);
  mesh.name='Rear tyre tracks';
  mesh.frustumCulled=false;
  scene.add(mesh);
  const prev=new T.Vector3(),p=new T.Vector3();
  const last=Array.from({length:4},()=>new T.Vector3());
  let cursor=0, length=0, valid=false;
  function reset(){
    valid=false;
    length=cursor=0;
    g.setDrawRange(0,0);
  }
  reset();
  function update(drive) {
    const dist=car.position.distanceTo(prev);
    if(valid && dist<.38)return;
    if(dist>4)reset();
    const {water,snow,mud,gravel}=drive.surface;
    const strength=Math.min(.63,.19*gravel+.42*mud+.46*snow+.14*water+(drive.brake ? 0.16:0)+(isPass ? 0.018:.11));
    const {track,wheelbase,frontAxle}=car.userData;
    for(let i=0;i<4;i++) {
      const edge=i%2?1:-1;
      p.set((i<2?-1:1)*track/2+edge*.157,0,frontAxle+wheelbase).applyQuaternion(car.quaternion).add(car.position);
      p.y=heightAt(p.x,p.z)+.015;
      if(valid) {
        const k=cursor*8+(i>>1)*4+(i%2);
        vertices.setXYZ(k,last[i].x,last[i].y,last[i].z);
        vertices.setXYZ(k+2,p.x,p.y,p.z);
        marks.setXYZ(k,edge,length,strength);
        marks.setXYZ(k+2,edge,length+dist,strength);
      }
      last[i].copy(p);
    }
    if(valid){
      length+=dist;
      for(const attr of [vertices,marks]){
        if(attr.updateRanges.length>=count)attr.clearUpdateRanges();
        attr.addUpdateRange(cursor*24,24);
        attr.needsUpdate=true;
      }
      g.setDrawRange(0,Math.max(g.drawRange.count,(cursor+1)*12));
      cursor=(cursor+1)%count;
    }
    valid=true;
    prev.copy(car.position);
  }
  return {reset,update};
}
