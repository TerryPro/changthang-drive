import * as T from 'three';
import {atmosphere} from './atmosphere.js';
import { CSM } from 'three/addons/csm/CSM.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// Preserve the terrain and body material hooks when adding the shadow cascade uniforms.
function cascades(scene,camera,sun) {
  const registered=new Map();
  let system=null,projection='';
  function disable(){
    if(!system)return;
    system.remove();system.dispose();
    for(const l of system.lights)l.shadow.dispose();
    for(const [material,[hook,key]] of registered){
      material.onBeforeCompile=hook; material.customProgramCacheKey=key;
      material.needsUpdate=true;
    }
    registered.clear();system=null;sun.visible=true;
  }
  function register(root){
    root.traverse(o=>{
      const m=o.material;
      if(!m || !(m.isMeshStandardMaterial||m.isMeshLambertMaterial||m.isMeshPhongMaterial) ||registered.has(m))return;
      const hook=m.onBeforeCompile,key=m.customProgramCacheKey,original=key.call(m);
      registered.set(m,[hook,key]);
      system.setupMaterial(m);
      const csm=m.onBeforeCompile;
      m.onBeforeCompile=function(shader,renderer){hook.call(this,shader,renderer);csm.call(this,shader,renderer)};
      m.customProgramCacheKey=()=>original+'-cascade';
      m.needsUpdate=true;
    });
  }
  return (enabled,car)=>{
    if(!enabled)return disable();
    if(!system){
      system=new CSM({parent:scene,camera,cascades:2,maxFar:280,mode:'practical',shadowMapSize:1536,
        lightMargin:180,lightNear:1,lightFar:800,shadowBias:-.00016});
      system.fade=true;sun.visible=false;
      register(scene);projection='';
    }
    if(!registered.has(car.paint))register(car.root);
    const k=[camera.aspect,camera.near,Math.round(camera.fov*4)].join('/');
    if(projection!==k){system.updateFrustums();projection=k;}
    system.lightDirection.subVectors(sun.target.position,sun.position).normalize();
    for(const l of system.lights){
      l.intensity=sun.intensity;l.color.copy(sun.color);l.shadow.normalBias=.038;
    }
    system.update();
  };
}

const vertexShader='varying vec2 st; void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}';
const fragmentShader=`
varying vec2 st;
uniform sampler2D beauty,zmap,history;
uniform vec2 texel;
uniform mat4 inverseProjection,historyFromEye,historyFromCabin;
uniform bool cockpit;
uniform float exposure,weight,night;
vec3 positionAt(vec2 uv){
  vec4 p=inverseProjection*vec4(uv*2.-1.,texture2D(zmap,uv).r*2.-1.,1.);
  return p.xyz/p.w;
}
void main(){
  vec3 base=texture2D(beauty,st).rgb;
  vec3 lo=base,hi=base,glow=vec3(0.);
  vec3 p=positionAt(st);
  vec3 n=cross(dFdx(p),dFdy(p));
  n/=max(1.e-12,length(n));
  // Horizon integral in four image-space directions. Reject distant surfaces.
  vec3 adjacent=vec3(0.);
  float ao=0.;
  float z=texture2D(zmap,st).r;
  for(int i=0;i<4;i++){
    float a=float(i)*1.5707963+.33;
    vec2 d=vec2(cos(a),sin(a))*texel;
    vec3 t=texture2D(beauty,st+d).rgb;
    adjacent+=t*.25;
    lo=min(lo,t);hi=max(hi,t);
    float horizon=0.;
    for(int j=1;j<=3;j++){
      vec2 q=clamp(st+d*float(j*j)*1.8,0.,1.);
      // The final AO multiplier is exactly zero beyond this depth. Only
      // skip the rejected depth taps. Bloom and temporal edges remain live.
      if(z<=.99995){
        vec3 delta=positionAt(q)-p;
        float r=length(delta);
        horizon=max(horizon,(dot(n,delta)/max(.003,r)-.12)*(1.-smoothstep(.06,1.8,r)));
      }
      vec3 radiance=texture2D(beauty,q).rgb;
      glow+=min(vec3(4.),max(vec3(0.),radiance-.87))/float(j);
    }
    ao+=max(0.,horizon);
  }
  bool cabin=cockpit && -p.z<3.15;
  // Use the current pixel neighbourhood to antialias fine, subpixel detail.
  // Keep large flat panels sharp, and avoid feeding light spikes back into history.
  if(cockpit){
    float edge=smoothstep(.015,.19,max(max(hi.r-lo.r,hi.g-lo.g),hi.b-lo.b));
    base=mix(base,adjacent,edge*(cabin?.29:.19));
  }
  base=base*(1.-(cabin?.055:.106)*ao*step(z,.99995))+glow*(.018+night*.044);
  // Reproject last frame and reject off-screen/disoccluded history.
  vec4 previous=(cabin?historyFromCabin:historyFromEye)*vec4(p,1.);
  vec3 lastNDC=previous.xyz/max(.0001,previous.w);
  vec2 uv=lastNDC.xy*.5+.5;
  vec4 old=texture2D(history,uv);
  float valid=step(.0,min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y)))*step(.001,previous.w);
  valid*=1.-smoothstep(.0004,.003,abs(old.a-(lastNDC.z*.5+.5)));
  vec3 filtered=mix(base,clamp(old.rgb,lo*.83,hi*1.16),valid*weight);
  gl_FragColor=vec4(filtered,z);
}`;
const grade=`
varying vec2 st;uniform sampler2D source;uniform float exposure;
#include <tonemapping_pars_fragment>
void main(){
  vec3 rgb=texture2D(source,st).rgb;
  vec3 film=ACESFilmicToneMapping(max(vec3(0.),rgb)*exposure);
  float v=dot(st-.5,st-.5);
  gl_FragColor=vec4(mix(rgb,film,.74)*(1.-.26*v),1.);
  #include <colorspace_fragment>
}`;
export function createCinema(renderer,scene,camera,sun){
  const shadows=cascades(scene,camera,sun);
  const size=new T.Vector2(),priorVP=new T.Matrix4(),priorCabinVP=new T.Matrix4();
  const cabinFromEye=new T.Matrix4();
  const priorPosition=new T.Vector3(),priorRotation=new T.Quaternion();
  const capabilities=renderer.extensions.has('EXT_color_buffer_float');
  const target=()=>new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
  const sceneRT=target();sceneRT.depthBuffer=true;
  sceneRT.depthTexture=new T.DepthTexture(1,1,T.UnsignedIntType);
  let last=target(),next=target(),frame=0,historyKey='',eye=1,meterTime=0;
  const gaze=new T.Vector3();
  const uniforms={beauty:{value:sceneRT.texture},zmap:{value:sceneRT.depthTexture},history:{value:last.texture},
    texel:{value:new T.Vector2()},inverseProjection:{value:new T.Matrix4()},
    historyFromEye:{value:new T.Matrix4()},historyFromCabin:{value:new T.Matrix4()},cockpit:{value:false},
    weight:{value:0},night:{value:0}};
  const quad=new FullScreenQuad(new T.ShaderMaterial({vertexShader,fragmentShader,uniforms,depthTest:false,depthWrite:false}));
  const output=new FullScreenQuad(new T.ShaderMaterial({vertexShader,fragmentShader:grade,
    uniforms:{source:{value:null},exposure:{value:1},toneMappingExposure:{value:1}},depthTest:false,depthWrite:false}));
  const offsets=[[0,-.17],[-.25,.16],[.25,-.39],[-.375,-.05],[.125,.28],[-.125,-.28],[.375,.05],[-.437,.39]];
  return (settings,state,vehicle,drive)=>{
    const enabled=settings.optics==='film'&&capabilities&&['ultra','high'].includes(settings.quality);
    shadows(enabled&&settings.quality==='ultra',vehicle);
    if(!enabled){frame=0;renderer.render(scene,camera);return;}
    renderer.getDrawingBufferSize(size);
    const {x:w,y:h}=size;
    const key=[w,h,state.cockpit,state.passenger,state.drone,state.walking,camera.near,settings.car,settings.weather,settings.time].join('.');
    if(historyKey!==key || priorPosition.distanceToSquared(camera.position)>100 ||
        priorRotation.angleTo(camera.quaternion)>.21){frame=0;historyKey=key;}
    priorPosition.copy(camera.position);priorRotation.copy(camera.quaternion);
    if(sceneRT.width!==w||sceneRT.height!==h){
      for(const rt of [sceneRT,last,next])rt.setSize(w,h);
      uniforms.texel.value.set(1/w,1/h);
    }
    const e=camera.projectionMatrix.elements;
    const x=e[8],y=e[9];
    if(!state.cockpit && Math.abs(drive.speed)>.1 && !state.walking){
      const [jx,jy]=offsets[frame%offsets.length];
      e[8]+=jx*2/w;e[9]+=jy*2/h;
    }
    // Cancel kilometre-scale translations on the CPU (double precision).
    // Never reconstruct sub-millimetre trim in world space in the GPU shader.
    uniforms.inverseProjection.value.copy(camera.projectionMatrix).invert();
    uniforms.historyFromEye.value.multiplyMatrices(priorVP,camera.matrixWorld);
    uniforms.cockpit.value=state.cockpit;
    if(state.cockpit){
      vehicle.root.updateWorldMatrix(true,false);
      cabinFromEye.copy(vehicle.root.matrixWorld).invert().multiply(camera.matrixWorld);
      uniforms.historyFromCabin.value.multiplyMatrices(priorCabinVP,cabinFromEye);
    }
    priorVP.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(state.cockpit)priorCabinVP.multiplyMatrices(priorVP,vehicle.root.matrixWorld);
    // Count the beauty pass and both fullscreen draws as a single frame.
    const auto=renderer.info.autoReset;
    renderer.info.reset();renderer.info.autoReset=false;
    renderer.setRenderTarget(sceneRT);renderer.render(scene,camera);
    e[8]=x;e[9]=y;
    uniforms.history.value=last.texture;
    uniforms.weight.value=frame?.66:0;
    uniforms.night.value=drive.sky.night;
    renderer.setRenderTarget(next);quad.render(renderer);

    // Analytic metering avoids synchronous GPU reads. A glance towards a
    // low sun or a white snowfield closes the iris, shade opens it slowly.
    const direction=camera.getWorldDirection(gaze);
    const glare=Math.max(0,direction.dot(atmosphere.solar.value))**12;
    const {night,clouds}=drive.sky;
    const skyFraction=T.MathUtils.smoothstep(direction.y,-.52,.43);
    const light=1.13+night*.72+clouds*.15+(state.cockpit?.115:0)-
      (1-night)*(.19*skyFraction+.23*glare*(1-clouds)+.17*(drive.snowpack||0));
    const seconds=Math.max(0,Math.min(.15,drive.elapsed-meterTime));
    eye=frame?T.MathUtils.damp(eye,light,eye>light?3.7:1.65,seconds):light;
    meterTime=drive.elapsed;
    output.material.uniforms.source.value=next.texture;output.material.uniforms.exposure.value=eye;
    renderer.setRenderTarget(null);output.render(renderer);
    renderer.info.autoReset=auto;
    [last,next]=[next,last];frame++;
  };
}
