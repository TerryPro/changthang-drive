import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {path,roadX,spurs,spurX} from './route.js';
import {heightAt} from './terrain.js';

export const sites=spurs.map((spur,index)=>{
  const s=(spur.start+spur.end)/2;
  return {s,spur,name:spur.name,index,station:index===1,x:spurX(s)};
});
export function nearSite(drive,x){
  return sites.find(site=>Math.hypot(site.x-x,site.s-drive.s)<16);
}
function sign(title,sub,station){
  const c=document.createElement('canvas');
  c.width=768;c.height=288;
  const g=c.getContext('2d');
  g.fillStyle=station?'#184260':'#17574e';g.fillRect(0,0,768,288);
  g.strokeStyle=g.fillStyle='#fcf8e7';g.lineWidth=8;
  g.beginPath();g.roundRect(10,10,748,268,22);g.stroke();
  g.textAlign='center';g.font='bold 100px Microsoft YaHei,sans-serif';g.fillText(title,384,135,700);
  g.font='52px Microsoft YaHei,sans-serif';g.fillText(sub,384,225,700);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0x303438,roughness:.67,side:T.DoubleSide});
}
// Merge opaque fixtures per stop. No lights or shadow maps allocated per post.
export function createOutposts(scene){
  const obstacles=[],stops=[];
  for(const site of sites){
    const {x,s,spur,station}=site,side=spur.side;
    const frame=path?.point(s,x)??{x,z:-s};
    const y=heightAt(frame.x,frame.z),base=new T.Group();
    base.position.set(frame.x,y,frame.z);
    base.rotation.y=-(frame.a??Math.atan((spurX(s+1)-spurX(s-1))*.5));
    base.name='驿站 · '+site.name;scene.add(base);
    const shell=[],warm=[];
    const metal=0x393f43,plank=0x916241,trim=0xf8ead3,ochre=0xe07826;
    function shape(geo,color,a,b,c,rz=0,lit=false){
      geo.rotateZ(rz);geo.translate(a,b,c);
      const col=new T.Color(color),rgb=[];
      for(let i=0;i<geo.attributes.position.count;i++)rgb.push(col.r,col.g,col.b);
      geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
      (lit?warm:shell).push(geo.index?geo.toNonIndexed():geo);
    }
    const box=(w,h,d,...args)=>shape(new T.BoxGeometry(w,h,d),...args);
    const post=(r,h,...args)=>shape(new T.CylinderGeometry(r,r,h,10),...args);
    function cable(a,b,r=.012,color=trim){
      const rail=new T.LineCurve3(new T.Vector3(...a),new T.Vector3(...b));
      shape(new T.TubeGeometry(rail,1,r,6,false),color,0,0,0);
    }
    function contact(a,c,r){
      const p=base.localToWorld(new T.Vector3(a,0,c));
      obstacles.push(path?{x:x+a,z:-s+c,r}:{x:p.x,z:p.z,r});
    }
    function board(a,b,c,angle,title,sub){
      const o=new T.Mesh(new T.PlaneGeometry(3.2,1.2),sign(title,sub,station));
      o.position.set(a,b,c);o.rotation.y=angle;base.add(o);
    }
    const signS=spur.start-55,rx=roadX(signS)+5.9,sp=path?.point(signS,rx)??{x:rx,z:-signS},ry=heightAt(sp.x,sp.z);
    const p=base.worldToLocal(new T.Vector3(sp.x,ry,sp.z));
    for(const dx of [-1,1])post(.052,3.8,metal,p.x+dx,p.y+1,p.z);
    board(p.x,p.y+2.43,p.z+.06,-base.rotation.y-(sp.a??Math.atan((roadX(signS+1)-roadX(signS-1))/2)),
      site.name,(side>0?'↗':'↖')+(station?'　加油  /  休息':'　露营  /  停车')+'　50 m');
    obstacles.push({x:rx,z:-signS,r:.45});
    const a=side*6;
    // Concrete apron at the pumps, spaced timber boards at the tents.
    box(6.2,.86,13,station?0x797972:0x655347,a,-.27,0);
    if(station){
      for(let j=0;j<5;j++)box(6.18,.09,2.55,0x9b9991,a,.18,j*2.58-5.16);
      for(const side of [-1,1]){
        for(const z of [-3.98,3.98]){
          post(.098,1.14,0xcba32a,a+1.25*side,.78,z);
          for(const y of [.8,1.1])post(.101,.105,metal,a+1.25*side,y,z);
        }
      }
    }else{
      for(let j=0;j<34;j++){
        const z=j*.38-6.3;
        box(6.18,.09,.368,j%2?plank:0x946c4b,a,.18,z);
        for(const dx of [-2.95,2.95])post(.014,.009,metal,a+dx,.226,z);
      }
      for(const z of [-5.85,-4.32,3.72,5.97])post(.053,.98,plank,a+side*2.94,.71,z);
      for(const y of [.64,1.15])box(.105,.086,11.95,plank,a+side*2.94,y,.03);
    }
    for(let j=-4;j<=4;j+=2)contact(a,j,2.25);
    if(station){
      for(const i of [-1,1]){
        box(.35,3.9,.35,trim,a,2.13,i*3.35);
        box(1.16,1.85,.72,0x365457,a,1.13,i*2.15);
        box(1.22,.85,.78,trim,a,1.75,i*2.15);
        box(.04,.43,.61,0x213231,a-side*.62,1.74,i*2.15);
        box(.06,.09,.46,0x91e4c4,a-side*.64,1.76,i*2.15,0,true);
        const hose=new T.CatmullRomCurve3([[0,1.65,.38],[-.43,.45,.7],[-.74,.6,.64],[-.7,1.39,.34]].map(([u,v,w])=>new T.Vector3(a+u,v,i*2.15+w)));
        shape(new T.TubeGeometry(hose,20,.036,6),0x18191c,0,0,0);
      }
      box(6,.48,10,0x20536b,a,4.12,0);
      box(6.02,.095,10.03,ochre,a,4.02,0,0,true);
      box(4,.035,8,0xffecc2,a,3.86,0,0,true);
    }else{
      // Stitched fly, guylines and stakes, with an illuminated vestibule.
      post(.054,2.45,metal,a,1.4,-3.71);
      box(.085,.07,4.4,trim,a,2.536,-1.6);
      for(const i of [-1,1]){
        box(2.98,.075,4.25,i===1?ochre:0xc1521c,a+i*.91,1.37,-1.6,-i*.9);
        for(const z of [-3.76,-2.36,-.92,.56]){
          cable([a,2.56,z],[a+i*1.88,.204,z],.021,z===.56?trim:0x903b18);
          cable([a+i*1.4,.85,z],[a+i*2.56,.24,z+.18],.012);
          post(.021,.18,metal,a+i*2.56,.29,z+.18);
        }
        box(.08,.135,4.34,metal,a+1.82*i,.279,-1.6);
        for(const z of [-1.95,-1.2]){
          box(.59,.082,.65,0x71321d,a+i*.787,1.58,z,-i*.9);
          box(.51,.044,.54,0x252831,a+i*.823,1.611,z,-i*.9);
        }
      }
      const door=new T.BufferGeometry();
      door.setAttribute('position',new T.Float32BufferAttribute([-1.8,0,0,1.8,0,0,0,2.33,0],3));
      door.setAttribute('uv',new T.Float32BufferAttribute([0,0,1,0,.5,1],2));door.computeVertexNormals();
      shape(door.clone(),0x88371d,a,.225,-3.69);
      shape(door.clone(),0x9c4327,a,.225,.49);
      shape(door.scale(.61,.85,1),0x282222,a,.226,.52);
      for(const i of [-1,1])cable([a,2.21,.55],[a+1.12*i,.22,.55],.038,0xf1b76b);
      box(.62,.13,.28,0xd09765,a,.32,.58);
      for(let i=0;i<3;i++){
        box(.44,.3,.34,0x566258,a+.47*i-1.08,.377,4.5);
        box(.455,.065,.353,0x313e41,a+.47*i-1.08,.54,4.5);
      }
      box(2.4,.13,.64,plank,a,.72,3.32);
      for(const i of [-1,1])box(.11,.56,.49,metal,a+i*.88,.47,3.32);
      post(.14,.33,0xffc172,a, .96,3.32,0,true);
      post(.16,.07,metal,a,1.15,3.32);
    }
    post(.062,3.5,metal,a,1.62,5.68);
    board(a,2.23,5.77,0,site.name,station?'P    ·    加油补给':'P    ·    高原营地');
    box(1.46,.09,.22,0xffdea3,a,3.03,5.75,0,true);
    const lit=new T.MeshStandardMaterial({vertexColors:true,emissive:0xffa33a});
    for(const array of [shell,warm]){
      const mesh=new T.Mesh(mergeGeometries(array),array===shell?
        new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.84}):lit);
      mesh.castShadow=mesh.receiveShadow=true;base.add(mesh);
      for(const g of array)g.dispose();
    }
    const glow=new T.Mesh(new T.PlaneGeometry(station?6:3.7,station?10:3.7),
      new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
        uniforms:{dimmer:{value:0}},
        vertexShader:'varying vec2 q; void main(){q=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
        fragmentShader:'varying vec2 q;uniform float dimmer;void main(){gl_FragColor=vec4(1.,.63,.28,dimmer*(1.-smoothstep(.0,.49,length(q))));}'}));
    glow.rotation.x=-Math.PI/2;glow.position.set(a,.235,station?0:3.32);base.add(glow);
    stops.push({base,s,lit,glow});
  }
  return {obstacles,update(d){
    for(const stop of stops){
      stop.base.visible=Math.abs(d.s-stop.s)<800;
      stop.lit.emissiveIntensity=.18+1.6*d.sky.night;
      stop.glow.material.uniforms.dimmer.value=d.sky.night*.41;
    }
  }};
}
