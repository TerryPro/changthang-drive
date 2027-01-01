import * as T from 'three';
import { atmosphere } from './atmosphere.js';

// Local-space dirt stays attached to the paint as the body rolls and pitches.
export function addWeathering(root,paint) {
  const frost={value:0};
  const stain={value:0}, mud={value:0}, wiped={value:0};
  const day={value:1}, local=root.userData.localTank;
  const noise=`
    float grit(vec2 p){
      vec3 v=fract(p.xyx*vec3(.1031,.1030,.0973));
      v+=dot(v,v.yzx+33.33);
      return fract((v.x+v.y)*v.z);
    }
    float dirt(vec2 p){
      vec2 a=floor(p),f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(grit(a),grit(a+vec2(1,0)),f.x),
                 mix(grit(a+vec2(0,1)),grit(a+1.),f.x),f.y);
    }`;
  paint.onBeforeCompile=sh=>{
    sh.uniforms.stain=stain;
    sh.uniforms.frost=frost;
    sh.vertexShader='varying vec3 panel;varying float roofUp;\n'+sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\npanel=position;roofUp=normal.y;');
    sh.fragmentShader='varying vec3 panel;varying float roofUp; uniform float stain,frost;\n'+noise+'\n'+sh.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 at=vec2(panel.x+panel.z,panel.y);
        float pits=dirt(at*86.)*.3+dirt(at*13.)*.36+dirt(at*3.2)*.34;
        float coat=stain*smoothstep(.0,.46,1.15+1.34*(pits-.55)-panel.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.19,.122,.069)*(.53+pits),coat*.8);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.77,.85,.98),frost*smoothstep(1.17,1.55,panel.y+.22*pits)*smoothstep(.1,.82,max(0.,roofUp)));`)
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.91,coat);');
  };
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    uniforms:{mud,day,wiped,solar:atmosphere.solar},
    vertexShader:`varying vec3 world; varying vec2 p;
      void main(){
        p=position.xy;
        world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`varying vec3 world; varying vec2 p;
      uniform float mud,day,wiped; uniform vec3 solar;
      ${noise}
      void main(){
        vec2 st=p*34.;
        float speck=1.-smoothstep(.01,.21,length(fract(st)-.5));
        float spots=speck*step(.76,grit(floor(st)))+smoothstep(.64,.86,dirt(p*16.)*.6+.4*dirt(p*118.));
        float r=min(length(p-vec2(-.605,0.)),length(p-vec2(.128,0.)));
        float edge=smoothstep(.10,.37,abs(p.y-.34));
        float film=mud*(.15+.85*edge)*(.08+.91*spots)*(1.-wiped*(1.-smoothstep(.53,.64,r)));
        float glint=pow(max(0.,dot(normalize(world-cameraPosition),solar)),17.)*day;
        gl_FragColor=vec4(mix(vec3(.22,.13,.056)*day,vec3(1.,.79,.5),glint),
          clamp(film+.13*glint*(.42+dirt(p*5.)),0.,.73));
        #include <colorspace_fragment>
      }`
  });
  const film=new T.Mesh(new T.PlaneGeometry(1.57,.64).translate(0,.34,0),material);
  film.name='Windscreen dust';
  film.renderOrder=3;
  root.getObjectByName('windscreen').add(film);
  const paneMat=new T.MeshPhysicalMaterial({color:0x9cc6da,transparent:true,opacity:.073,
    roughness:.09,metalness:.3,depthWrite:false,side:T.DoubleSide});
  const panes=[-1,1].map(side=>{
    const pane=new T.Mesh(new T.PlaneGeometry(local ? 0.91:1.06,1),paneMat);
    pane.rotation.y=Math.PI/2;
    pane.name='Side glass';
    pane.position.x=side*(local ? 0.788:.837);
    pane.position.z=local?-.075:-.127;
    const edge=new T.Mesh(new T.BoxGeometry(local ? 0.91:1.06,.003,.005),
      new T.MeshBasicMaterial({color:0x718a93,transparent:true,opacity:.57}));
    edge.position.y=.5;
    pane.add(edge);
    root.add(pane);
    return pane;
  });
  return (dt,drive,cockpit)=>{
    const {snow,water,gravel,mud:clay}=drive.surface;
    const rain=drive.sky.rain;
    frost.value=drive.snowpack||0;
    const metres=Math.abs(drive.speed)*dt;
    stain.value=T.MathUtils.clamp(stain.value+metres*(.00017+.0013*gravel+.007*clay+.002*snow)-dt*rain*.01,0,1);
    mud.value=T.MathUtils.clamp(mud.value+metres*(.00008*gravel+.006*clay+.018*water)-dt*rain*.038,0,1);
    wiped.value=T.MathUtils.damp(wiped.value,drive.wipers==='off'?0:.97,drive.wipers==='off' ? 0.04:3,dt);
    day.value=(1.-drive.sky.night*.94)*(1.-drive.sky.clouds*.75);
    film.visible=cockpit;
    for(const pane of panes){
      const h=(local ? 0.48:.58)*(1-drive.openWindow);
      pane.visible=cockpit && h>.006;
      pane.scale.y=Math.max(.001,h);
      pane.position.y=(local?1.194:1.277)+h/2;
    }
  };
}
