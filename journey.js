import * as T from 'three';
import {createPasture,tourVan} from './pasture.js';
import {model} from './plateau.js';
import {heightAt} from './terrain.js';
import {path,route,sector,roadX,roadY,isGlacier,isPass,LENGTH} from './route.js';

const dark=0x222629, cream=0xf1ead4, blue=0x345870;
const tangent=s=>roadX(s+.5)-roadX(s-.5);
function road(s,side){
  const x=roadX(s)+side*Math.hypot(1,tangent(s));
  const p=path?.point(s,x)??{x,z:-s};
  return new T.Vector3(p.x,heightAt(p.x,p.z),p.z);
}

export function truck(color){
  return model(({box,add})=>{
    box(0,.78,0,2.19,.38,8.3,dark);
    box(0,1.9,2.84,2.35,2.14,2.46,color);
    box(0,3.07,2.84,2.23,.31,2.18,color);
    box(0,2.33,4.09,2.23,.83,.05,0x22323a);
    box(0,1.3,4.13,1.44,.72,.07,dark);
    for(let i=0;i<5;i++)box(0,1.06+i*.12,4.18,1.42,.031,.05,0xadafac);
    box(0,.76,4.11,2.28,.34,.21,0x494b50);
    box(0,2.15,-1.39,2.43,2.32,5.86,0xb5ad97);
    box(0,3.39,-1.39,2.49,.24,5.92,0x4b6156);
    for(const side of [-1,1]){
      box(side*1.185,2.33,3.16,.035,.84,1.35,0x1b2930);
      box(side*1.29,2.36,4.02,.21,.47,.14,dark);
      box(side*1.15,2.59,4,.44,.045,.06,dark);
      for(let i=0;i<12;i++)box(side*1.22,2.14,-4.1+i*.49,.048,2.27,.08,0x99978e);
      box(side*1.22,1.26,-1.39,.054,.15,5.8,color);
      for(const z of [-3.45,-2.09,2.81]){
        for(const [r,w,c] of [[.51,.36,dark],[.31,.39,0xa9aaa5],[.14,.42,0x525558]])
          add(new T.CylinderGeometry(r,r,w,18).rotateZ(Math.PI/2),c,side*1.02,.51,z);
      }
    }
  });
}

function cyclist(){
  return model(({box,oval,add})=>{
    for(const z of [-.58,.58]){
      add(new T.TorusGeometry(.344,.032,5,24).rotateY(Math.PI/2),dark,0,.37,z);
      for(let i=0;i<6;i++)add(new T.BoxGeometry(.005,.68,.005).rotateX(i*Math.PI/6),0xb9bfc1,0,.37,z);
      add(new T.BoxGeometry(.05,.07,.75).rotateX(z<0 ? 0.5:-.5),0x964430,0,.55,z/2);
    }
    box(0,.66,-.55,.04,.58,.043,dark);
    box(0,.95,-.55,.47,.049,.05,dark);
    oval(0,1.16,-.10,.19,.31,.19,0xe76b1f);
    oval(0,1.52,-.27,.12,.155,.13,0x825335);
    oval(0,1.64,-.28,.147,.096,.174,cream);
    oval(0,1.28,.09,.20,.24,.12,0x324452);
    for(const side of [-1,1]){
      add(new T.BoxGeometry(.078,.1,.51).rotateX(-.58),dark,.165*side,1.1,-.33);
      oval(.092*side,.68,.013,.084,.347,.08,0x282930);
      box(.169*side,.62,.54,.22,.31,.39,0xa53e19);
    }
  });
}

export function kiang(){
  const hide=0xa46034,white=0xe9d2ac;
  return model(({oval})=>{
    oval(0,1.11,0,.88,.41,.29,hide);
    oval(.04,.93,0,.65,.26,.28,white);
    oval(.76,.84,0,.5,.195,.205,hide,-1.03);
    oval(1.09,.34,0,.31,.14,.143,hide,-.82);
    oval(1.26,.155,0,.13,.106,.125,0x4d3c32,-.8);
    oval(.92,.83,0,.083,.45,.16,dark,.56);
    oval(-.906,.84,0,.063,.52,.06,dark,-.24);
    for(const sign of [-1,1]){
      oval(1.03,.582,sign*.091,.044,.15,.04,0x764329,-.63);
      oval(1.1,.42,sign*.137,.026,.025,.015,dark);
      for(const x of [-.58,.51]){
        const dx=x+.079*sign;
        oval(dx,.85,sign*.148,.155,.359,.11,hide);
        oval(dx,.367,sign*.148,.059,.36,.056,white,.053*sign);
        oval(dx,.054,sign*.148,.077,.066,.058,dark);
      }
    }
  });
}

function camp(){
  return model(({oval,add,box})=>{
    add(new T.CylinderGeometry(2.44,2.62,2.28,14),0xe5d9ba,0,.82,0);
    add(new T.CylinderGeometry(.28,2.76,1.22,14),0xcdbf9e,0,2.55,0);
    for(const y of [.34,1.65,1.97])add(new T.CylinderGeometry(2.68-y*.08,2.68-y*.08,.128,14),0x7b3a29,0,y,0);
    box(0,1,2.54,1.19,1.93,.14,0x603728);
    box(-1.17,2.86,.25,.17,1.87,.18,0x393332);
    // Figure in a wool coat, staff, scarf and hat near the fire.
    add(new T.CylinderGeometry(.18,.34,.96,10),0x692f25,3.6,.9,1);
    oval(3.6,1.55,1,.132,.178,.14,0x865437);
    oval(3.6,1.41,1,.224,.083,.20,0xcf8a42);
    oval(3.6,1.69,1,.267,.042,.242,0x463423);
    oval(3.6,1.735,1,.156,.097,.156,0x513726);
    for(const side of [-1,1]){
      oval(3.6+side*.132,.34,1,.094,.397,.103,dark);
      oval(3.6+side*.233,1.11,1,.096,.30,.095,0x67392f,.18*side);
    }
    box(3.916,.79,1,.038,1.71,.036,0x583221);
    for(let i=0;i<11;i++)oval(3.7+.55*Math.sin(i*.571),.07,2.9+.55*Math.cos(i*.571),.19,.115,.193,0x564f47);
  });
}

function depot(){
  return model(({box})=>{
    box(0,1.6,0,15,5.5,6,cream);
    box(0,4.4,0,15.7,.39,6.7,0x285378);
    box(0,.22,0,15.4,1.6,6.4,0x767572);
    for(const x of [-6,-3,3,6]){
      box(x,2.43,3.02,1.96,1.65,.08,blue);
      box(x,2.43,3.09,.09,1.65,.08,cream);
    }
    box(0,1.45,3.18,1.64,2.9,.19,0x4a3d34);
    box(-6.46,6.8,0,.12,7.6,.12,dark);
    box(-6.46,9.2,0,1.63,.08,.08,dark);
  });
}

// Sample the actual railway footprint beside the Wudaoliang corridor.
// Keep the train and its piers on the same centreline in both alignments.
function surveyRail(group,solid,coaches){
  const {features,width,trace}=route.sheet;
  const lines=features.filter(a=>a[0]==='rail').flatMap(([, ,p])=>p.slice(1).map((q,i)=>[p[i],q]));
  const start=route.station(37500),end=route.station(46500),step=32;
  const track=[];
  for(let s=start;s<=end+step;s+=step){
    const i=Math.round(route.distanceAt(s)/25),[x,y]=trace[i],next=trace[i+2];
    let offset=Infinity;
    for(const [[u,v],[a,b]] of lines){
      const dx=a-u,dz=b-v;
      const t=T.MathUtils.clamp(((x-u)*dx+(y-v)*dz)/(dx*dx+dz*dz||1),0,1);
      const hx=u+dx*t-x,hz=v+dz*t-y;
      const d=Math.hypot(hx,hz)*width/1800;
      if(d<Math.abs(offset))offset=Math.sign((next[0]-x)*hz-(next[1]-y)*hx)*d;
    }
    const p=path.point(s,offset);
    track.push(new T.Vector3(p.x,heightAt(p.x,p.z),p.z));
  }
  const rail=track.map((p,i)=>{
    const pts=track.slice(Math.max(0,i-2),i+3);
    const q=pts.reduce((v,w)=>v.add(w),new T.Vector3()).divideScalar(pts.length);
    q.y=Math.max(...pts.map(t=>t.y))+7;
    return q;
  });
  const geo=new T.BoxGeometry(),items=[],m=new T.Object3D();
  function add(p,sx,sy,sz,colour,yaw=0,pitch=0){
    m.position.copy(p);m.scale.set(sx,sy,sz);m.rotation.set(pitch,yaw,0,'YXZ');m.updateMatrix();
    items.push([m.matrix.clone(),new T.Color(colour)]);
  }
  for(let i=1;i<rail.length;i++){
    const a=rail[i-1],b=rail[i],dir=b.clone().sub(a),mid=a.clone().lerp(b,.5),len=dir.length();
    const h=Math.max(6,b.y-heightAt(b.x,b.z)+4),yaw=-Math.atan2(dir.x,-dir.z),pitch=Math.asin(dir.y/len);
    add(mid.clone().add(new T.Vector3(0,-1,0)),6.3,1.9,len+.5,0x928974,yaw,pitch);
    add(b.clone().add(new T.Vector3(0,-h/2,0)),3,h,2.6,0x817d70,yaw);
    add(b.clone().add(new T.Vector3(0,-2.1,0)),5.8,1.4,3,0xb4ae99,yaw);
    for(const side of [-1,1])add(mid.clone().add(new T.Vector3(Math.cos(yaw)*side,.01,-Math.sin(yaw)*side)),.18,.23,len+.25,dark,yaw,pitch);
  }
  const bridge=new T.InstancedMesh(geo,new T.MeshStandardMaterial({roughness:.9}),items.length);
  items.forEach(([tr,c],i)=>{bridge.setMatrixAt(i,tr);bridge.setColorAt(i,c)});
  bridge.name='青藏铁路 · 五道梁';group.add(bridge,coaches);
  const spline=new T.CatmullRomCurve3(rail),len=spline.getLength();
  coaches.frustumCulled=false;
  return (s,t)=>{
    bridge.visible=coaches.visible=s>start-1100&&s<end+1100;
    if(!coaches.visible)return;
    const progress=(t*23+len*.5)%(len+320);
    coaches.count=0;
    for(let i=0;i<10;i++){
      const u=(progress-i*22.3)/len;
      if(u<0||u>1)continue;
      m.position.copy(spline.getPointAt(u));m.scale.setScalar(1);
      m.quaternion.setFromUnitVectors(new T.Vector3(0,0,-1),spline.getTangentAt(u));
      m.updateMatrix();coaches.setMatrixAt(coaches.count++,m.matrix);
    }
    coaches.instanceMatrix.needsUpdate=true;
  };
}

function railway(group,solid){
  const start=4850, length=2320;
  let x=-Infinity,y=0;
  for(let s=start;s<start+length;s+=5){
    x=Math.max(x,roadX(s)+86);
    y=Math.max(y,roadY(s)+9);
  }
  const bridge=new T.Mesh(model(({box})=>{
    box(0,-.96,0,6.8,1.79,length,0x968d7f);
    for(const side of [-1,1])box(1.05*side,-.05,0,.21,.2,length,dark);
    for(let i=0;i<length;i+=32){
      const z=length/2-i;
      const h=Math.max(4,y-heightAt(x,-start-i)+6);
      box(0,-h/2,z,3.4,h,2.3,0x908b82);
      box(0,-2,z,5.6,1.3,2.7,0xa69a87);
      box(2.9,3.5,z,.17,7.3,.18,dark);
      box(1.6,6.2,z,3.31,.19,.18,dark);
    }
  }),solid);
  bridge.position.set(x,y,-start-length/2);
  bridge.name='Rail viaduct';
  const coaches=new T.InstancedMesh(model(({box})=>{
    box(0,1.9,0,3.32,3.28,22,0x255146);
    box(0,3.67,0,3.17,.42,22,0x969390);
    for(const side of [-1,1]){
      box(side*1.68,1.47,0,.07,.18,22,0xf9bd5d);
      for(let i=0;i<11;i++)box(side*1.68,2.46,i*1.81-9,.075,1.04,1.37,0x9baead);
    }
    for(const z of [-7,7])box(0,.41,z,3.13,.83,3.3,dark);
  }),solid,10);
  for(let i=0;i<10;i++)coaches.setMatrixAt(i,new T.Matrix4().makeTranslation(0,0,i*22.26));
  coaches.name='Plateau express';
  if(path)return surveyRail(group,solid,coaches);
  group.add(bridge,coaches);
  return (s,t)=>{
    bridge.visible=coaches.visible=s>4390 && s<7630;
    coaches.position.set(x,y,-start-((t*21+950)%(length+250)));
  };
}

export function createJourney(scene){
  const group=new T.Group(), solid=new T.MeshStandardMaterial({vertexColors:true,roughness:.84});
  group.name='Life on the plateau';
  scene.add(group);
  const lights=new T.MeshBasicMaterial({color:0xffe5a3});
  const sites=[], obstacles=[];
  function site(name,geometry,s,d,range){
    const mesh=new T.Mesh(geometry,solid);
    mesh.name=name;
    mesh.position.copy(road(s,d));
    mesh.rotation.y=-(path?.heading(s)??Math.atan(tangent(s)));
    mesh.castShadow=mesh.receiveShadow=true;
    sites.push({mesh,s,range});
    group.add(mesh);
    return mesh;
  }
  const pasture=createPasture(scene,obstacles);
  const herd=kiang();
  for(const s of (path?[.08,.24,.62,.81].map(v=>route.station(route.total*v)):[1720,3930,11910,13500])){
    for(let i=0;i<7;i++){
      const mesh=site('Kiang',herd,s+4*i,-11-6*Math.abs(Math.sin(i*5.317)),234);
      mesh.rotation.y+=Math.sin(i*1.91)*2;
      mesh.scale.setScalar(.83+.19*Math.cos(i*3));
      if(mesh.position.y<.3)mesh.scale.setScalar(0);
    }
  }
  const lamp=new T.PointLight(0xff993d,0,12,2);
  group.add(lamp);
  const canvas=camp(), station=depot();
  for(const s of isPass?[2690,12190]:[1245,3560,9670,12530]){
    const work=isPass && !isGlacier;
    const hut=site(work?'Highway depot':'Herding camp',work?station:canvas,s,-15,480);
    hut.rotation.y+=.71;
    const glow=new T.Mesh(new T.BoxGeometry(work?1.73:.69,work?1.38:.92,.06),lights);
    glow.position.set(work?3:0,work?2.43:1.29,work?3.13:2.64);
    hut.add(glow);
    if(!work){
      const fire=new T.Mesh(new T.ConeGeometry(.354,.73,9),new T.MeshBasicMaterial({color:0xff882c}));
      fire.position.set(3.7,.36,2.9);
      hut.add(fire);
      hut.userData.fire=fire;
    }
    obstacles.push({x:path?-15:hut.position.x,z:path?-s:hut.position.z,r:work?4.2:2.49});
  }
  const train=['g109','tanggula'].includes(sector) ? railway(group,solid) : null;
  const traffic=[];
  function advance(dt,d,mode){
    const active=mode===true||mode==='active';
    d.trafficQuiet=mode==='quiet';
    for(const a of traffic){
      if(!active){a.at=undefined;continue;}
      const next=(a.at??a.start)+(a.bike?4.45:-13.4)*dt;
      // Opposing traffic waits beyond the single-lane work zone.
      if(!a.bike&&d.s>8872&&d.s<9058&&a.at>=9060&&next<9060)continue;
      a.at=next<-680?LENGTH+680:next>LENGTH+680?-680:next;
    }
    d.oncoming=active?traffic:null;
  }
  if(isPass){
    const body=[truck(0xa52f22),truck(0xe4ddd0),cyclist(),tourVan()];
    const beams=new T.MeshBasicMaterial({color:0xfff6d5});
    const lens=new T.BoxGeometry(.32,.21,.05);
    for(let i=0;i<Math.ceil((LENGTH+1360)/1050)+1;i++){
      const bike=i%4===2,shuttle=!bike&&i%5===1;
      const mesh=new T.Mesh(body[bike?2:shuttle?3:i%2],solid);
      mesh.castShadow=mesh.receiveShadow=true;
      mesh.name=bike?'Cycle tour':shuttle?'高原旅行中巴':'Freight truck';
      if(!bike)for(const side of [-1,1]){
        const light=new T.Mesh(lens,beams);
        light.position.set(.932*side,.98,4.236);
        mesh.add(light);
      }
      group.add(mesh);
      traffic.push({mesh,bike,start:i*1050+192+(i%3)*83});
    }
  }
  function update(drive,detail){
    const s=drive.s,t=drive.elapsed,night=drive.sky.night;
    pasture(s,t,detail,drive.trafficQuiet);
    lights.color.setRGB(1,.68,.28).multiplyScalar(.18+night*1.74);
    lamp.intensity=0;
    for(const {mesh,s:at,range} of sites){
      mesh.visible=Math.abs(at-s)<range*detail&&!(mesh.name==='Kiang'&&drive.trafficQuiet);
      if(!mesh.visible)continue;
      if(mesh.name==='Kiang')mesh.rotation.z=.068*Math.sin(t*1.43+at);
      const fire=mesh.userData.fire;
      if(fire){
        fire.scale.y=.93+.23*Math.sin(t*12)+.16*Math.sin(t*19);
        lamp.position.copy(fire.position).applyQuaternion(mesh.quaternion).add(mesh.position);
        lamp.position.y+=.47;
        lamp.intensity=(1.1+night*36)*fire.scale.y;
      }
    }
    train?.(s,t);
    for(const {mesh,bike,start,at:sim} of traffic){
      const at=sim??T.MathUtils.euclideanModulo(start+680+t*(bike?4.45:-13.4),LENGTH+1360)-680;
      mesh.visible=!drive.trafficQuiet&&Math.abs(at-s)<420*detail;
      if(!mesh.visible)continue;
      mesh.position.copy(road(at,bike?3.21:-1.83));
      mesh.rotation.order='YXZ';
      mesh.rotation.y=-(path?.heading(at)??Math.atan(tangent(at)));
      mesh.rotation.x=Math.atan((roadY(at+2)-roadY(at-2))/4);
      if(bike)mesh.rotation.z=Math.sin(t*6)*.041;
    }
  }
  return {update,obstacles,advance,reset(){for(const a of traffic)a.at=undefined;}};
}
