import * as T from 'three';
import {heightAt} from './terrain.js';
import {path,roadX,spurX,belowWater} from './route.js';
import {model} from './plateau.js';

// A compact campsite can be pitched at the walker’s position away from traffic.
export function createCamp(scene,drive,walk,car,obstacles,{record,morning,photo}){
  const base=new T.Group();base.name='行囊 · 自选营地';scene.add(base);
  const cloth=0xb78748,iron=0x353535,cream=0xddd6bb;
  const kit=model(({box,add,oval})=>{
    const rod=(a,b,r=.026,color=iron)=>add(new T.TubeGeometry(new T.LineCurve3(new T.Vector3(...a),new T.Vector3(...b)),1,r,6),color,0,0,0);
    for(const dir of [-1,1]){
      add(new T.BoxGeometry(2.09,.034,2.82).rotateZ(-dir*.963),cloth,-1.85+dir*.595,.88,-1.2);
      rod([-1.85,1.76,.21],[-1.85+dir*1.24,.03,.21],.033,cream);
      rod([-.79,.74,1.6],[-.79+dir*.33,.03,1.6]);
      rod([.15+dir*.29,.04,1.6],[.15+dir*.29,1.0,1.96]);
      rod([.15+dir*.29,.04,1.96],[.15+dir*.29,.54,1.43]);
    }
    box(-1.85,0,-1.17,2.36,.09,2.81,iron);
    box(-1.85,.10,-1.19,1.51,.14,2.1,0x3c625a);
    oval(-1.85,.24,-1.84,.45,.128,.32,0xc9bb9a);
    for(const i of [-1,1])for(const j of [-1,1])rod([.17+i*1.62,0,j*1.56],[.17+i*1.62,2.18,j*1.56]);
    box(.17,2.17,0,3.41,.053,3.27,0xe0c98b);
    for(const i of [-1,1]){
      rod([-1.85,1.76,.21],[-1.85+i*1.21,.03,-2.57],.012,0xcd9a62);
      rod([-1.85,1.76,-2.57],[-1.85+i*1.21,.03,-2.57],.025,cream);
      rod([-1.45,2.16,i*1.56],[1.79,2.16,i*1.56],.032);
      for(const j of [-1,1])rod([-.77+i*.08,1.79,-.61+j*.07],[-.77+i*.08,2.03,-.61+j*.07],.009);
    }
    for(const y of [1.78,2.04])add(new T.CylinderGeometry(.116,.116,.043,16),iron,-.77,y,-.61);
    rod([-.77,2.04,-.61],[-.77,2.18,-.61],.015);
    box(-1.85,.77,-2.56,1.46,1.54,.04,0x684727);
    for(let i=0;i<8;i++)box(-.79,.76,1.24+i*.11,.72,.04,.10,0x876145);
    box(.15,.48,1.70,.64,.04,.59,0x445342);
    box(.15,.76,1.98,.64,.58,.04,0x445342);
    add(new T.CylinderGeometry(.142,.137,.18,14),0xd2d8d5,-.79,.97,1.76);
    box(-.55,.95,1.76,.24,.04,.065,iron);
    for(let i=0;i<12;i++)oval(Math.cos(i*.524)*.55,.08,Math.sin(i*.524)*.55,.18,.12,.15,0x696159);
    for(let i=0;i<4;i++)add(new T.CylinderGeometry(.07,.09,.91,7).rotateZ(Math.PI/2).rotateY(i*1.3),0x573a25,0,.14+i*.046,0);
  });
  const body=new T.Mesh(kit,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.87}));
  body.receiveShadow=body.castShadow=true;base.add(body);
  const lamp=new T.PointLight(0xffb767,0,9,2);lamp.position.set(0,.98,0);base.add(lamp);
  const embers=new T.Group();base.add(embers);
  // Crossed translucent sheets, rising turbulence and a hot core.
  const fire=new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,side:T.DoubleSide,
    uniforms:{clock:{value:0}},
    vertexShader:`varying vec2 v; void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;uniform float clock;
      float h(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711,.00584))));}
      float noiseAt(vec2 p){
        vec2 a=floor(p),b=fract(p);b=b*b*(3.-2.*b);
        return mix(mix(h(a),h(a+vec2(1,0)),b.x),mix(h(a+vec2(0,1)),h(a+1.),b.x),b.y);
      }
      void main(){
        float y=v.y,x=(v.x-.5)*2.;
        vec2 uv=vec2(x*3.,y*4.-clock*2.);
        float noise=noiseAt(uv)*.7+noiseAt(uv*2.4)*.3;
        x+=.38*y*sin(clock*4.3+y*5.)+.22*y*(noise-.5);
        float a=1.-smoothstep(.48,1.,abs(x)+pow(y,.76)+(.54-noise)*1.55);
        vec3 hot=mix(vec3(1.,.15,.014),vec3(1.,.83,.32),a*a*(1.-y));
        gl_FragColor=vec4(hot,a*smoothstep(0.,.16,y)*(1.-smoothstep(.7,1.,y))*.78);
      }`
  });
  for(let i=0;i<3;i++){
    const f=new T.Mesh(new T.PlaneGeometry(.83,.91),fire);
    f.position.set(0,.665,0);f.rotation.y=i*Math.PI/3;embers.add(f);
  }
  const lantern=new T.Mesh(new T.CylinderGeometry(.09,.09,.24),new T.MeshBasicMaterial({color:0xffcb78}));
  lantern.position.set(-.77,1.91,-.61);base.add(lantern);
  const panel=document.querySelector('#camp-tools');
  const help=document.querySelector('#camp-note');
  let pose='walk',lit=true;
  function fold(){
    base.visible=false;pose='walk';drive.camp=false;drive.panels.hatch=false;
    panel.querySelectorAll('[data-built]').forEach(b=>b.hidden=true);
    panel.querySelector('[data-kit="pitch"]').textContent='扎营';
    help.textContent='';
  }
  function deploy(){
    const {x,z}=walk.position();
    // Choose a flat clearing beside the player, keeping the tent out of the lane.
    for(const r of [4,6,9,12,16])for(let i=0;i<12;i++){
      const a=x+r*Math.cos(i*Math.PI/6),b=z+r*Math.sin(i*Math.PI/6),y=heightAt(a,b);
      const n=path?.nearest(a,b);
      if((path?(n&&Math.min(Math.abs(n.d),Math.abs(n.d-spurX(n.s)))<8.6):Math.min(Math.abs(a-roadX(-b)),Math.abs(a-spurX(-b)))<8.6)||belowWater(a,b,y,.14)||
        Math.hypot(car.position.x-a,car.position.z-b)<6||obstacles.some(o=>Math.abs(o.z-b)<8+o.r&&Math.hypot(o.x-a,o.z-b)<4.4+o.r))continue;
      if([[-3,2],[2,2],[2,-3],[-3,-3]].some(([dx,dz])=>Math.abs(y-heightAt(a+dx,b+dz))>.59))continue;
      base.position.set(a,y+.055,b);base.visible=true;drive.camp=true;pose='chair';lit=true;
      panel.querySelectorAll('[data-built]').forEach(button=>button.hidden=false);
      panel.querySelector('[data-kit="pitch"]').textContent='收营';
      record('自选营地 · 搭建帐篷');help.textContent='坐看山野 · 拖动画面环视';
      walk.sight(0,-.1);
      return;
    }
    help.textContent='附近坡陡或靠近车道，请走到开阔平地再试';
  }
  panel.onclick=e=>{
    const k=e.target.dataset.kit;
    if(k==='pitch')return base.visible?fold():deploy();
    if(k==='pack'){drive.panels.hatch=!drive.panels.hatch;help.textContent=drive.panels.hatch?'取出帐篷、桌椅与营灯':'已关尾门';}
    if(k==='snap'){photo();help.textContent='已加入旅行相册';}
    if(!base.visible)return;
    if(k==='fire'){lit=!lit;help.textContent=lit?'营灯与炉火开启':'熄灭炉火';}
    if(k==='morning'){morning();record('营地日出');}
    if(['tent','chair','walk'].includes(k)){
      pose=k;walk.sight(k==='tent'?Math.PI:0,k==='tent'?.09:-.1);
      help.textContent={tent:'帐内休息',chair:'坐看山野',walk:'营地漫步'}[k];
    }
  };
  fold();
  return {fold,get seated(){return pose!=='walk';},camera(cam){
    if(pose==='chair')cam.position.copy(base.position).add(new T.Vector3(.15,1.23,1.69));
    if(pose==='tent')cam.position.copy(base.position).add(new T.Vector3(-1.85,.54,-1.72));
  },update(){
    const t=drive.elapsed;
    embers.visible=lantern.visible=lit;
    lamp.intensity=base.visible&&lit?8+drive.sky.night*17+2*Math.sin(t*15):0;
    fire.uniforms.clock.value=t;
  }};
}
