// Surveyed terrain controls where a scene will fit. Herders, vehicles and
// non-permanent camps are ambient reconstructions, not new map features.
import * as T from 'three';
import {path,route,sector,belowWater,LENGTH,spurOffset} from './route.js';
import {model,yak} from './plateau.js';

export function tourVan(){
  return model(({box,add})=>{
    box(0,1.24,0,2.34,1.58,7.82,0xe9e2d5);
    box(0,2.02,0,2.35,1.16,7.67,0x253e4b);
    box(0,2.68,0,2.39,.20,7.84,0xe6e1d8);
    box(0,2.88,-.91,1.42,.24,2.15,0xc6c6c1);
    box(0,.48,0,2.32,.29,7.92,0x374341);
    box(0,.94,3.93,1.4,.49,.06,0x14232a);
    box(0,.7,3.97,.47,.153,.04,0xecaf2e);
    box(0,1.32,4.04,2.14,.3,.18,0xe5e1d6);
    box(0,1.69,3.87,2.23,.61,.10,0x284553);
    box(0,2.12,3.86,.08,1.1,.05,0x1e2021);
    for(const k of [-1,1]){
      box(1.18*k,1.18,0,.04,.18,7.67,0x2c847d);
      box(1.18*k,1.01,0,.04,.071,7.67,0x986232);
      for(let i=0;i<7;i++)box(1.17*k,2.08,-3.77+i*1.25,.06,1.14,.123,0x363436);
      box(.985*k,.98,3.955,.30,.26,.125,0xf0ece2);
      box(.978*k,.92,-3.96,.17,.51,.08,0xa63921);
      box(k*1.29,2.28,3.48,.26,.43,.16,0x252b2c);
      for(const z of [-2.27,2.34]){
        add(new T.CylinderGeometry(.509,.509,.39,18).rotateZ(Math.PI/2),0x17181a,k*1.078,.51,z);
        add(new T.CylinderGeometry(.31,.31,.055,16).rotateZ(Math.PI/2),0xacb1b6,k*1.283,.51,z);
      }
    }
  });
}

// Black yak-hair awning with a suspended ridge, draped flanks, open
// entrance and guy lines. Proportions from Commons 23470682.
function shelter(){
  const points=[],faces=[],colors=[],c=new T.Color();
  for(let j=0;j<=10;j++)for(let i=0;i<=16;i++){
    const u=i/8-1,v=j/5-1,a=Math.abs(u);
    const y=2.54-.85*Math.min(a*1.34,1)-1.98*T.MathUtils.smoothstep(a,.73,1)
      -.21*Math.sin(Math.PI*j/10)+.065*Math.sin(i*3+j*.5);
    points.push(u*(3.41+.12*Math.sin(j*2.14)),y,v*2.45);
    c.setHex(i%4?0x574336:0x3a302b).multiplyScalar(.92+.08*Math.sin(i*9.+j*.47));
    colors.push(c.r,c.g,c.b);
    const p=j*17+i;if(i&&j)faces.push(p-18,p-1,p-17,p-17,p-1,p);
  }
  const g=new T.BufferGeometry();g.setIndex(faces);
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3));g.computeVertexNormals();
  const kit=model(({box,add})=>{
    for(const k of [-1,1]){
      box(0,1.1,2.45*k,.067,3.08,.067,0x664934);
      box(1.48*k,.75,2.43,1.67,2.15,.085,0x3b2e25);
      box(0,.75,-2.4,4.7,2.05,.085,0x2b2624);
      for(const z of [-2.38,0,2.38]){
        box(k*5.8,.18,z,.051,1.36,.051,0x554437);
        const line=new T.CylinderGeometry(.017,.017,3.75,5).rotateZ(k*1.25);
        add(line,0x594a38,k*4.11,1.25,z);
      }
    }
    box(.1,.7,-.35,4.7,2.07,.08,0x1f1917);
    box(-2.23,.26,2.91,.67,.52,.49,0x98856b);
    add(new T.CylinderGeometry(.15,.128,.41,10),0x925c37,-1.51,.22,2.97);
  });
  return [g,kit];
}

export function createPasture(scene,obstacles){
  if(!path?.sward)return ()=>{};
  const sites=[],dark=new T.MeshStandardMaterial({roughness:.96,vertexColors:true,side:T.DoubleSide});
  const tents=shelter(),cattle=[yak(true),yak(false)];
  // Sample on both sides. Avoid the water mask, sharp slopes, roads, sharp
  // bends, existing service buildings, and high slopes unsuitable for camps.
  function addAt(s,d,geo,name,yaw,scale,range){
    const p=path.point(s,d),y=path.height(p.x,p.z);
    if(belowWater(p.x,p.z,y,1)||(path.nearest(p.x,p.z)?.distance??100)<10)return;
    const mesh=new T.Mesh(geo,dark);
    mesh.name=name;mesh.position.set(p.x,y,p.z);mesh.rotation.y=yaw-p.a;
    mesh.scale.setScalar(scale);mesh.castShadow=mesh.receiveShadow=true;
    mesh.visible=false;scene.add(mesh);sites.push({mesh,s,range,yaw:mesh.rotation.y});
    return mesh;
  }
  const locations=sector==='namco'?[5320,33200,45200,53900,57050,59030]:
    [route.total*.18,route.total*.58,route.total*.86];
  for(const [i,m] of locations.entries()){
    const center=route.station(m);
    let best=-Infinity,spot;
    for(let ds=-172;ds<=172;ds+=24)for(const d of [-34,26,44,-62]){
      const s=center+ds;
      if(s<0||s>LENGTH-108||spurOffset(s))continue;
      const {x,z}=path.point(s,d),h=path.height(x,z);
      if(belowWater(x,z,h,1)||(path.nearest(x,z)?.distance??100)<24)continue;
      const heights=[[-4,-3],[-4,3],[4,-3],[4,3]].map(([u,v])=>path.height(x+u,z+v));
      const dy=Math.max(...heights,h)-Math.min(...heights,h);
      if(dy>.78)continue;
      const growth=path.sward(x,z),score=growth-.61*dy-.0006*Math.abs(ds);
      if(score>best){best=score;spot={s,d,growth}}
    }
    if(!spot)continue;
    const {s,d,growth}=spot;
    if(i%2===1&&route.altitude(s)<5100){
      for(const g of tents)addAt(s,d,g,'黑帐篷 · 季节牧场',-Math.sign(d)*1.14,1,450);
      obstacles.push({x:d,z:-s,r:3.6});
    }
    if(growth<.12||route.altitude(s)>5230)continue;
    for(let k=0;k<6;k++){
      const a=s+13+k*3.42,u=d+7*Math.cos(k*8+i);
      const p=path.point(a,u);
      if(path.sward(p.x,p.z)<.08)continue;
      addAt(a,u,cattle[+(k%4===1)],'牧场牦牛',k*5.89+i,.8+.18*Math.sin(k*2.2),285);
    }
  }
  return (s,t,detail,quiet)=>{
    for(const {mesh,s:at,range,yaw} of sites){
      mesh.visible=!quiet&&Math.abs(at-s)<range*detail;
      if(mesh.visible&&range===285)mesh.rotation.y=yaw+.085*Math.sin(t*.44+at);
    }
  };
}
