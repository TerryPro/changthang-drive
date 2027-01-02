import * as T from 'three';
import {model,yak,chorten} from './plateau.js';
import {truck,kiang} from './journey.js';
import {path,route,roadX,roadY,sector,isPass,LENGTH,highlighted,spurAt} from './route.js';
import {heightAt} from './terrain.js';

const curve=s=>(roadX(s+1)-roadX(s-1))/2;
const normal=s=>Math.hypot(1,curve(s));
const ramp=(v,a,b)=>T.MathUtils.smoothstep(v,a,b);
const curb=0xeedabb,wood=0x723d29,black=0x24292b;
function wagon(col){
  return model(({box,add})=>{
    box(0,.85,0,1.83,.82,4.36,col);box(0,1.46,-.38,1.72,.68,3.06,0x294054);
    box(0,1.84,-.37,1.78,.12,3.22,col);box(0,.54,0,1.95,.25,4.51,black);
    for(const k of [-1,1]){
      for(const z of [-1.42,1.4]){
        add(new T.CylinderGeometry(.386,.386,.28,18).rotateZ(Math.PI/2),black,k*.835,.39,z);
        add(new T.CylinderGeometry(.217,.217,.3,18).rotateZ(Math.PI/2),0xb9bcbf,k*.838,.39,z);
      }
      for(const z of [-1.77,-.64,.25,1.04])box(.84*k,1.45,z,.106,.74,.12,col);
      box(.63*k,1.06,-2.203,.34,.155,.05,0xbf2d19);
      box(.62*k,1.02,2.207,.4,.162,.069,0xf9e3ac);
    }
    box(0,.96,2.19,.81,.3,.066,black);
  });
}
function motorcycle(){
  return model(({box,oval,add})=>{
    for(const z of [-.65,.65])add(new T.TorusGeometry(.29,.082,6,16).rotateY(Math.PI/2),black,0,.37,z);
    box(0,.57,0,.3,.34,1.32,0xa43220);
    oval(0,1.1,-.15,.24,.44,.21,0x40414a);oval(0,1.67,-.04,.178,.19,.17,curb);
    for(const k of [-1,1]){
      oval(.19*k,.64,-.05,.095,.34,.119,black);box(.2*k,1.13,.213,.11,.127,.64,black);
    }
  });
}
function shrine(){
  return model(({box,add})=>{
    for(let i=0;i<29;i++){
      const h=i%5;
      box((i%6-2.5)*.45,.1+Math.floor(i/6)*.19,Math.sin(i)*.15,.47,.21,.56,[0x827468,0xb5a290,0x908680][i%3]);
      if(h===1)box((i%6-2.5)*.45,.23,.4,.23,.15,.02,0xab3e2e);
    }
    box(0,1.75,0,.06,3.9,.06,wood);
    for(let i=0;i<12;i++)add(new T.PlaneGeometry(.28,.38).rotateX(.22*Math.sin(i)),[0xe7c73a,0xbe3d2c,0x228355,0xfffbea,0x345995][i%5],i*.31,3.57-i*.17,0);
  });
}
function village(){
  return model(({box,add})=>{
    for(let i=0;i<3;i++){
      const x=11*i;
      box(x,1.56,0,9,5.2,6,0xe6dbc1);
      box(x,4.12,0,9.5,.35,6.57,wood);
      for(const side of [-1,1])add(new T.BoxGeometry(5.5,.24,6.8).rotateZ(-side*.43),0x635749,x+side*2.48,5.36,0);
      for(let w=-3;w<=3;w+=2){
        box(x+w,2.46,3.06,1.39,1.84,.24,wood);box(x+w,2.4,3.21,1.1,1.42,.14,0x294054);
        box(x+w,2.4,3.32,.06,1.42,.06,curb);
      }
      box(x,1.11,3.23,1.25,2.21,.2,0x48302a);
    }
  });
}
function antelope(){
  return model(({oval,add})=>{
    oval(0,.87,0,.66,.28,.195,0xbf8548);oval(.05,.75,0,.51,.19,.19,curb);
    oval(.52,1.1,0,.17,.36,.16,0xd1a56d,-.41);
    oval(.7,1.37,0,.21,.137,.127,0x674939);
    for(const k of [-1,1]){
      oval(.78,1.43,.105*k,.032,.022,.022,black);
      add(new T.ConeGeometry(.026,.5,7).rotateZ(.22),black,.62,1.68,k*.068);
    }
  });
}

export function createRoadLife(scene) {
  const root=new T.Group();scene.add(root);root.name='高原沿线';
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.8,side:T.DoubleSide});
  function mesh(geo,name){
    const m=new T.Mesh(geo,mat);m.name=name;m.castShadow=m.receiveShadow=true;
    root.add(m);return m;
  }
  function pose(m,s,lateral,dir=1){
    const x=roadX(s)+lateral*normal(s);
    const p=path?.point(s,x)??{x,z:-s};
    m.position.set(p.x,heightAt(p.x,p.z),p.z);
    m.rotation.order='YXZ';m.rotation.y=-(p.a??Math.atan(curve(s)))+(dir===1?Math.PI:0);
    m.rotation.x=-dir*Math.atan((roadY(s+2)-roadY(s-2))/4);
  }
  const structures=[],obstacles=[];
  function place(geo,label,s,lateral){
    const m=mesh(geo,label);pose(m,s,lateral,-1);structures.push({s,m});
    return m;
  }
  const villageGeo=village(),shrineGeo=shrine(),stupa=chorten();
  if(highlighted){
    const holy=sector==='kailash'||sector==='namco';
    for(const s of holy?[180,970,4250,8160,9700,15970,17660]:[1520,8520,16450]){
      const m=place(shrineGeo,'玛尼堆',s,-7.6);
      obstacles.push({x:path?-7.6:m.position.x,z:-s,r:1.3});
      if(holy||sector==='everest')place(stupa,'山麓白塔',s+15,-11);
    }
    const traveler=model(({box,oval,add})=>{
      for(const side of [-1,1]){
        box(.127*side,.43,0,.17,.78,.18,0x363c43);box(.127*side,.068,-.04,.19,.119,.33,black);
        add(new T.BoxGeometry(.14,.15,.46).rotateX(.55),0xad5427,.21*side,1.35,-.16);
      }
      oval(0,1.103,0,.284,.411,.21,0xc85122);box(0,1.13,.215,.38,.54,.22,0x2c423d);
      oval(0,1.64,0,.143,.179,.14,0xbb8163);oval(0,1.76,0,.167,.086,.18,0x424b54);
      box(0,1.57,-.326,.35,.17,.15,black);
      add(new T.CylinderGeometry(.084,.094,.195,12).rotateX(Math.PI/2),black,0,1.57,-.44);
    });
    const parked=wagon(0x81918f);
    for(const s of [2350,4580,10410,15260]){
      const vehicle=place(parked,'路边停车',s,-6.55);
      obstacles.push({x:path?-6.55:vehicle.position.x,z:-s,r:1.49});
      const person=place(traveler,'旅行摄影',s+4.7,-5.75);
      person.rotation.y-=1.32;
    }
    for(const s of (sector==='g318'?[880,3070,8320,9650,11300,14690,16100]:[8520,15830])){
      // Do not bridge a steep valley with one rigid row of houses.
      // Test the actual rotated corners before placing a settlement.
      let station=s;
      if(path){
        let best=Infinity;
        for(let t=s-180;t<=s+180;t+=18){
          const p=path.point(t,-38),a=p.a-.12,heights=[];
          for(const east of [-4.6,6,16,26.6])for(const south of [-3.2,3.2]){
            const x=p.x+east*Math.cos(a)-south*Math.sin(a);
            const z=p.z+east*Math.sin(a)+south*Math.cos(a);
            heights.push(heightAt(x,z));
          }
          const span=Math.max(...heights)-Math.min(...heights);
          if(span<best){best=span;station=t;}
        }
        if(best>2.1)continue;
      }
      const m=place(villageGeo,'沿途村舍',station,-38);
      m.rotation.y+=.12;
      if(path){
        // A continuous plinth reaches the hillside below the floor.
        const footing=new T.Mesh(new T.BoxGeometry(31,3,6.1),new T.MeshStandardMaterial({color:0x6c5b49,roughness:.98}));
        footing.position.set(11,-1.3,0);m.add(footing);
      }
    }
  }
  const work=8920;
  const cone=model(({add,box})=>{
    box(0,.043,0,.43,.086,.43,black);
    add(new T.CylinderGeometry(.036,.182,.68,12),0xf27127,0,.41,0);
    add(new T.CylinderGeometry(.085,.11,.118,12),0xfff8cf,0,.588,0);
  });
  for(let i=0;i<19;i++)place(cone,'养护锥',work+i*4,3.7-2.92*Math.min(1,i/5,(18-i)/5));
  const bodies=[wagon(0xadb2ae),wagon(0x4d6b68),motorcycle(),truck(0xa55e41)];
  const convoy=Array.from({length:isPass?Math.ceil(LENGTH/1690):Math.ceil(LENGTH/4000)},(_,i)=>{
    const type=i%4,m=mesh(bodies[type],['自驾车','越野车','摩托车','慢速货车'][type]);
    const light=new T.MeshBasicMaterial({color:0xff472a});
    for(const k of [-1,1]){
      const lamp=new T.Mesh(new T.BoxGeometry(.22,.088,.06),light);
      lamp.position.set(k*(type===2?.08:.62),type===2?.68:1.04,type===3?-4.34:type===2?-.83:-2.22);
      m.add(lamp);
    }
    const base=520+i*(isPass?1690:4000);
    return {s:base,v:type===3?9:13+i%3,base,m,light};
  });
  const animals=[];
  const crossings=path?[.056,.2855,.595,.794].map(v=>route.station(route.total*v)):[1120,5710,11900,15880];
  for(const [index,s] of crossings.entries()){
    const species=(index+(sector==='g109'?1:0))%3,shape=[antelope(),yak(false),kiang()][species];
    const herd=[];
    for(let i=0;i<6;i++){
      const a=mesh(shape,['藏羚羊','牦牛','藏野驴'][species]);
      if(!species){
        for(const sign of [-1,1])for(const dir of [-1,1]){
          const joint=new T.Group();joint.position.set(.4*dir,.77,.114*sign);
          const leg=new T.Mesh(new T.CylinderGeometry(.065,.031,.77,6),new T.MeshStandardMaterial({color:0x805434}));
          leg.position.y=-.375;joint.add(leg);a.add(joint);
        }
      }
      herd.push(a);
    }
    animals.push({s,herd,time:0});
  }
  let offset=0,passing=null;
  function reset(){
    offset=0;passing=null;
    for(const c of convoy)c.s=c.base;
    for(const a of animals)a.time=0;
  }
  function step(dt,d,car,settings,pilot) {
    const enabled=settings.life==='active';
    root.visible=enabled;
    const {s,speed:v}=d;
    const output=d.traffic={cap:Infinity,offset:0,notice:'',oncoming:false,passing:null,stop:false};
    if(!enabled)return;
    const lat=path?d.lateral:(car.position.x-roadX(s))/normal(s);
    const cap=(n,msg)=>{if(n<output.cap){output.cap=n;output.notice=msg;}};
    for(const {m,s:at} of structures)m.visible=Math.abs(at-s)<560;
    let oncoming=Infinity,nearest=Infinity;
    for(const a of d.oncoming??[]){
      if(!a.bike&&a.at>s)oncoming=Math.min(oncoming,a.at-s);
      const dist=Math.abs(a.at-s);
      if(!a.bike&&dist<nearest){
        nearest=dist;
        output.passing={level:.62*Math.exp(-dist/18),pitch:340/(340-Math.sign(a.at-s)*(13.4+v)),pan:-.93+Math.min(1,dist/34)*.64};
      }
    }
    output.oncoming=oncoming<135;
    const approaching=work-s;
    const workOffset=ramp(s,work-70,work+8)*(1-ramp(s,work+65,work+132));
    if(approaching<174&&approaching>-123)cap(7.2,'养护路段 · 靠左缓行');
    if(approaching>38&&approaching<145&&oncoming<235)cap(Math.sqrt(3.7*Math.max(0,approaching-51)),'前方施工 · 等待会车');
    let lead=null;
    for(const c of convoy){
      const nearWork=Math.abs(c.s-work-32)<96;
      c.s+=dt*(nearWork?6.8:c.v)/normal(c.s);
      if(c.s>LENGTH+200)c.s=-240;
      const gap=c.s-s;
      c.m.visible=Math.abs(gap)<420;
      if(!c.m.visible)continue;
      const side=(isPass?1.69:.36)-2.64*ramp(c.s,work-75,work+8)*(1-ramp(c.s,work+66,work+132));
      pose(c.m,c.s,side);
      c.light.color.setRGB(1,.024,.005).multiplyScalar(nearWork?2.4:.32+d.sky.night*.75);
      if(gap>0&&(!lead||gap<lead.s-s))lead=c;
      if(!pilot&&gap>0&&gap<8.6&&Math.abs(side-lat)<1.88&&v>c.v)d.speed=c.v;
    }
    if(passing&&s>passing.s+17)passing=null;
    if(!pilot||d.branch)passing=null;
    if(lead&&!d.branch&&!passing){
      const gap=lead.s-s;
      if(pilot&&gap<36&&v>lead.v-.2&&isPass&&oncoming>510&&
        !spurAt(s)&&!spurAt(s+255)&&Math.abs(approaching)>410&&d.sky.fog<.3&&d.sky.snow<.1&&d.sky.night<.2&&
        !animals.some(a=>Math.abs(a.s-s)<390)&&lead.v<12)passing=lead;
      else if(gap<95)cap(Math.max(0,lead.v+.33*(gap-12-v*1.04)),'前车 · 保持车距');
    }
    if(passing&&oncoming<165&&passing.s>s+17)passing=null;
    if(passing)output.notice='借道超车';
    const desired=passing?-3.28:workOffset*(isPass?-2.69:-1.43);
    offset=T.MathUtils.damp(offset,desired,1.25,dt);
    output.offset=d.branch?0:offset;
    for(const group of animals){
      const remaining=group.s-s;
      if(remaining<185&&remaining>-42)group.time+=dt*(d.horn?1.7:1);
      const t=group.time;
      for(const [i,m] of group.herd.entries()){
        m.visible=Math.abs(remaining)<310;
        if(!m.visible)continue;
        const at=group.s+i*2.36;
        const progress=ramp(t-i*.45,0,10);
        pose(m,at,-10+progress*21,-1);
        m.position.y+=Math.abs(Math.sin(t*8+i))*.077*Number(progress>0&&progress<1);
        for(const [j,leg] of m.children.entries())leg.rotation.z=Math.sin(8*t+i)*.59*(j===0||j===3?1:-1)*Number(progress>0&&progress<1);
      }
      if(remaining<183&&remaining>-3&&t<10.6)cap(Math.sqrt(Math.max(0,3.9*(remaining-16))),'动物横穿 · 减速让行');
    }
    if(!pilot&&lat>.42&&approaching<24&&approaching>3)output.notice='车道封闭 · 请向左绕行';
    if(output.cap<.8)output.stop=true;
  }
  return {step,reset,obstacles};
}
