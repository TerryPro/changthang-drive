// X105 field references and small, distance-culled batches.
// Yaw and dimensions are visual estimates. Coordinates describe the vicinity.
import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {route,path,LENGTH,roadY} from './route.js';
import {siteCoordinates,beachViewpoint} from './namco-site.js';

const vec=(p,y)=>new T.Vector3(p.x,y,p.z);
const surface=(p)=>path.height(p.x,p.z);
const color=c=>new T.Color(c);
function batch(parent){
  const box=new T.BoxGeometry(), cyl=new T.CylinderGeometry(.5,.5,1,18);
  const metal=new T.MeshStandardMaterial({name:'MAT_WeatheredPaint',roughness:.74,metalness:.09});
  const trim=new T.MeshStandardMaterial({name:'MAT_WindowGlass',roughness:.2,metalness:.5});
  const buckets=new Map(),obj=new T.Object3D();
  function add(x,y,z,w,h,d,tint,ry=0,rz=0,shape=box,mat=metal){
    const key=shape.id+'-'+mat.id;
    if(!buckets.has(key))buckets.set(key,{shape,mat,items:[]});
    obj.position.set(x,y,z);obj.rotation.set(0,ry,rz,'YXZ');obj.scale.set(w,h,d);
    obj.updateMatrix();buckets.get(key).items.push([obj.matrix.clone(),color(tint)]);
  }
  function done(){
    for(const {shape,mat,items} of buckets.values()){
      const m=new T.InstancedMesh(shape,mat,items.length);
      items.forEach(([a,c],i)=>{m.setMatrixAt(i,a);m.setColorAt(i,c)});
      m.castShadow=m.receiveShadow=true;m.computeBoundingSphere();parent.add(m);
    }
  }
  return {add,cyl,box,trim,done};
}

// The silhouette follows the contour read from the 960 × 720 marker image.
// UVs stop inside the granite outline. Only the front bears the photographed
// inscription. The back, sides, footing and independent flags are modelled.
function passStone(group,photo){
  const outline=[[648,366,561],[639,326,595],[605,307,626],[559,293,642],
    [505,280,657],[447,286,665],[398,304,639],[355,333,620],[307,354,596],
    [255,363,576],[211,381,558],[177,411,532],[159,463,517],[151,497,509]];
  const v=[],uv=[],front=[],back=[],cols=48;
  for(const [j,[py,left,right]] of outline.entries()){
    const r=(right-left)*.5;
    for(let i=0;i<=cols;i++){
      const a=(i/cols-.25)*Math.PI*2,px=left+r*(1+Math.sin(a));
      const z=Math.cos(a)*(Math.min(1,r/86)*.405+.025*Math.sin(4*a+j*.71));
      v.push((px-470)*.00515,(648-py)*.00515,z);
      uv.push((px+(470-px)*.018)/960,1-py/720);
      if(i&&j){
        const k=j*(cols+1)+i;
        (i<=cols/2?front:back).push(k-cols-2,k-cols-1,k,k-cols-2,k,k-1);
      }
    }
  }
  const end=(outline.length-1)*(cols+1);
  for(let i=1;i<cols-1;i++)back.push(end,end+i+1,end+i);
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(v,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  g.setIndex([...front,...back]);g.addGroup(0,front.length,0);g.addGroup(front.length,back.length,1);g.computeVertexNormals();
  let map;
  if(photo)map=new T.TextureLoader().load(photo);
  else{
    const c=document.createElement('canvas');c.width=960;c.height=720;
    const ctx=c.getContext('2d');ctx.fillStyle='#ac9d90';ctx.fillRect(0,0,960,720);
    ctx.font='600 68px serif';ctx.fillStyle='#96261d';ctx.textAlign='center';
    ['那','根','拉'].forEach((s,i)=>ctx.fillText(s,469,345+i*75));
    ctx.font='40px serif';ctx.fillText('海拔 5190 米',465,590);map=new T.CanvasTexture(c);
  }
  map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const marker=new T.Mesh(g,[new T.MeshStandardMaterial({name:'MAT_Nagen_Inscription',map,roughness:.91}),
    new T.MeshStandardMaterial({name:'MAT_Granite',color:0x938577,roughness:.97})]);
  marker.name='那根拉山口 · 5190 米碑文';marker.castShadow=marker.receiveShadow=true;
  marker.position.y=.07;group.add(marker);
  const {add,done}=batch(group);
  add(0,-.011,0,1.7,.18,.92,0x756b60);
  add(0,-.09,0,2.31,.18,1.28,0x544637);
  const chip=new T.IcosahedronGeometry(.55,0);
  for(let i=0;i<42;i++){
    const a=i*2.399,r=1.3+.49*Math.sin(i*4);
    add(r*Math.cos(a),.028,.58*r*Math.sin(a),.13+.06*Math.sin(i*3),.15,.19,[0x8b7967,0x716b60,0x534940][i%3],a,.26,chip);
  }
  done();
}

function pennants(group,rows){
  const palette=[0x2154a2,0xf0ecdf,0xb12c23,0x17775d,0xe3af33].map(color);
  const {add,cyl,done}=batch(group);
  const v=[],idx=[],c=[],lines=[];
  for(const [j,[a,b,y1,y2,z]] of rows.entries()){
    for(const [x,y] of [[a,y1],[b,y2]])add(x,(y-1.5)/2,z,.065,y+1.5,.065,0x4e453a,0,0,cyl);
    const count=Math.ceil((b-a)/.32);
    const y=t=>T.MathUtils.lerp(y1,y2,t)-.37*Math.sin(Math.PI*t);
    for(let i=0;i<count;i++){
      lines.push(a+(b-a)*i/count,y(i/count),z,a+(b-a)*(i+1)/count,y((i+1)/count),z);
      const k=v.length/3,cloth=palette[(i+j*3)%5],long=.245+.095*Math.sin(i*32+j*1.6);
      for(let r=0;r<3;r++)for(let m=0;m<2;m++){
        const t=(i+.92*m)/count;
        v.push(a+(b-a)*t+.021*r,y(t)-r*long*.47,z-.075*r);
        c.push(cloth.r,cloth.g,cloth.b);
      }
      idx.push(k,k+1,k+2,k+2,k+1,k+3,k+2,k+3,k+4,k+4,k+3,k+5);
    }
  }
  done();
  const rope=new T.BufferGeometry();rope.setAttribute('position',new T.Float32BufferAttribute(lines,3));
  group.add(new T.LineSegments(rope,new T.LineBasicMaterial({color:0x46392f})));
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(v,3));g.setAttribute('color',new T.Float32BufferAttribute(c,3));g.setIndex(idx);
  g.computeVertexNormals();
  const flag=new T.Mesh(g,new T.MeshStandardMaterial({name:'MAT_PrayerCloth',vertexColors:true,side:T.DoubleSide,roughness:.94}));
  group.add(flag);
  const pos=g.attributes.position;
  return time=>{
    for(let i=0;i<pos.count;i++){
      const t=Math.floor((i%6)/2)*.5,wave=time*6.5+v[3*i]*2.8;
      pos.setZ(i,v[i*3+2]+t*(.095*Math.sin(wave+t)+.037*Math.sin(wave*3)));
    }
    pos.needsUpdate=true;
  };
}

// Convex hazard mirror. One spherical cap reflects the existing environment,
// so even the mobile build needs no extra scene render.
function bendMirror(group){
  const {add,cyl,done}=batch(group);
  for(let i=0;i<11;i++)add(0,.095+i*.19,0,.081,.192,.081,i%2?0xf8f5eb:0xc3392e,0,0,cyl);
  add(0,-.10,0,.39,.38,.39,0x897763);
  add(0,2.28,.026,.99,.99,.092,0xbe3c23,0,0,cyl.clone().rotateX(Math.PI/2));
  const ring=new T.Mesh(new T.TorusGeometry(.485,.024,8,52),
    new T.MeshStandardMaterial({name:'MAT_SignalRed',color:0xd74730,roughness:.46}));
  ring.position.set(0,2.28,.085);
  const lens=new T.Mesh(new T.SphereGeometry(1.39,40,10,0,Math.PI*2,0,.345),
    new T.MeshStandardMaterial({name:'MAT_Mirror',color:0xdcecf9,metalness:.96,roughness:.12,envMapIntensity:1.1}));
  lens.rotation.x=Math.PI/2;lens.position.set(0,2.28,-1.22);
  const visor=new T.Mesh(new T.CylinderGeometry(.517,.504,.18,36,1,true,-1.2,2.4),
    new T.MeshStandardMaterial({name:'MAT_Visor',color:0xc2301c,side:T.DoubleSide,roughness:.54}));
  visor.rotation.x=-Math.PI/2;visor.position.set(0,2.28,.118);
  group.add(ring,lens,visor);done();
}

// Whitewashed long elevation follows OSM footprint 414226328. The silhouette,
// window rhythm, parapets and ochre/red trim use Commons 83335830.
function monastery(group){
  const {add,done,cyl}=batch(group);
  const plaster=0xe6decd,red=0x882d24,dark=0x28201c,gold=0xd59838;
  add(0,1.52,0,65,5.15,7.75,plaster);
  add(0,.21,3.94,65,.54,.2,0x837765);
  add(0,3.88,0,65.5,.62,8.25,red);
  add(0,4.27,0,65.65,.14,8.36,dark);
  add(0,4.36,0,65.8,.065,8.45,gold);
  for(let i=-14;i<=14;i++){
    const x=2.16*i;
    add(x,2,3.91,1.35,1.84,.14,dark);
    add(x,2.96,4.02,1.64,.23,.36,0x582320);
    add(x,2,4.01,.064,1.67,.1,0xa78150);
    add(x,1.09,4.02,1.54,.1,.35,0x927048);
    if(i%2===0)add(x,3.88,4.145,.23,.2,.08,gold);
  }
  // Low prayer-wheel screen with a stepped white coping. Repeated pieces
  // share one geometry per material, even from the walking camera.
  for(let i=-34;i<=34;i++){
    const x=i*.88;if(Math.abs(x-12)<2.7||Math.abs(x+23)<1.6)continue;
    add(x,.52,5.95,.88,1.01,.55,i%8?0x913e31:plaster);
    add(x,1.08,5.95,.92,.16,.64,plaster);
    add(x,1.24,5.95,.26,.25,.26,plaster,0,0,cyl);
    add(x,.67,6.28,.43,.50,.41,0xac793c,0,0,cyl);
    add(x,.65,6.28,.47,.044,.45,gold,0,0,cyl);
    add(x,3.54,4.12,.16,.18,.38,0x351e19);
  }
  for(const x of [-24.3,-11.3,10.3,17.2]){
    add(x,1.6,4.04,.38,3.2,.47,plaster);
    add(x,3.4,4.07,.57,.29,.64,red);
  }
  add(20,.15,6,4,.35,3,0x988471);
  add(20,5.77,6,.128,11.7,.128,0x865c30,0,0,cyl);
  for(let i=0;i<18;i++)add(20,10.64-i*.32,6,.162,.31,.162,[0x98412c,plaster,0xc98b26,0x22694e,0x284998][i%5],0,0,cyl);
  for(const [x,w,h] of [[-28,8,3.7],[-19,6,1.85],[1,8,2.8],[24,5,1.6]]){
    add(x,4.4+h/2,-.4,w,h,6.5,x===-28?plaster:red);
    add(x,4.28+h,-.4,w+.6,.28,7.05,dark);
    add(x,4.48+h,-.4,w+.65,.12,7.15,red);
    for(const s of [-1,0,1]){
      add(x+s*w*.27,4.3+h*.46,2.9,w*.19,h*.5,.17,dark);
      add(x+s*w*.45,4.84+h,2.8,.22,.81,.22,gold,0,0,cyl);
    }
  }
  done();
}

// Station location is surveyed; coach dimensions, number and colours are
// illustrative, based on the 2013 gravel apron photograph 56977918.
function coach(group,body){
  const {add,box,trim,done}=batch(group);
  const tire=new T.CylinderGeometry(.5,.5,1,24).rotateZ(Math.PI/2);
  const coachwork=new RoundedBoxGeometry(2.46,2.82,10.62,3,.24);
  add(0,1.75,0,1,1,1,body,0,0,coachwork);
  add(0,.34,0,2.04,.32,9.62,0x161a1b);
  add(0,2.96,0,2.37,.24,10.42,body);
  add(0,3.15,-.45,1.93,.26,4.12,0xe1e0d3);
  add(0,2.04,5.275,1,1,1,0x31475b,0,0,new RoundedBoxGeometry(2.31,1.73,.17,2,.078),trim);
  add(0,1.36,5.363,2.22,.16,.015,0x121c25);
  add(0,.50,5.3,1.24,.15,.044,0x151e25);
  add(0,.52,5.35,.44,.13,.04,0xdfa42f);
  add(0,1.03,5.338,2.17,.024,.05,0xc2c5c3);
  add(0,1.96,5.37,.028,1.53,.022,0x17252a);
  add(0,2.73,5.38,.84,.21,.05,0x10242c);
  for(const s of [-1,1]){
    add(s*.50,1.57,5.39,.72,.024,.02,0x13191b,0,s*.17);
    add(s*.51,.963,5.306,.66,.044,.04,0x9aadae,0,s*.085);
    add(s*.88,1.34,5.39,.022,.54,.024,0x06121b,0,s*1.1);
    add(s*1.23,1.71,0,.035,.07,10.26,0xc5bb86);
    add(s*1.24,.47,0,.024,.076,10.23,0x3c4344);
    for(let j=0;j<6;j++){
      add(s*1.245,.905,2.17-j*1.06,.035,.69,.017,0x626c64);
      add(s*1.27,1.08,1.62-j*1.06,.044,.043,.18,0x54594f);
    }
    add(s*1.253,2.51,-5.05,.045,.62,.18,0xbf2415);
    add(s*1.045,.82,5.44,.084,.08,.064,0xee7815);
  }
  add(0,.72,5.34,2.36,.18,.18,0x374148);
  for(const side of [-1,1]){
    add(side*.94,.76,5.46,.37,.22,.09,0xe4edf3);
    add(side*1.38,2.25,5.14,.19,.42,.19,body);
    add(side*1.27,2.58,5.03,.45,.09,.15,body);
    for(let i=0;i<8;i++){
      add(side*1.25,2.16,i*1.29-4.52,.045,1.21,1.23,0x182732,0,0,box,trim);
      add(side*1.25,1.23,i*1.29-4.52,.05,.11,1.31,0x507a80);
    }
    for(const z of [-3.21,3.26]){
      add(side*1.14,.535,z,.38,1.07,1.07,0x191b1e,0,0,tire);
      add(side*1.34,.535,z,.055,.59,.59,0x8e9698,0,0,tire);
      add(side*1.37,.535,z,.07,.24,.24,0x54585b,0,0,tire);
    }
  }
  add(-1.285,1.57,4.52,.052,2.38,.92,0x25313a,0,0,box,trim);
  done();
}

// The 30 m DEM smooths out the vertical south face. Add one continuous
// weathered escarpment rather than a line of identical boulders.
function limestone(group,texture){
  const p=[],uv=[],rgb=[],indices=[],cols=148,rows=46;
  const fracture=(x,y)=>Math.sin(x*.53+y*.091)+.58*Math.cos(x*.83-y*.21)+.28*Math.sin(x*3.9+y*.52)+.13*Math.sin(x*6.3-y*2.7);
  for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
    const x=i-74,t=j/rows;
    // Asymmetric vertical rim and lowered saddle in the temple reference.
    const crest=45+7*(1-T.MathUtils.smoothstep(x,-18,-11))
      -7.6*Math.exp(-((x+3)**2)/148)+2.2*Math.sin(.081*x+.7)+.69*fracture(x,6);
    const end=T.MathUtils.smoothstep(74-Math.abs(x),0,34);
    const y=(-8+crest*Math.min(1,t/.78))*end-6*(1-end);
    const crack=fracture(x,y);
    const alcove=4.6*Math.exp(-((x+2)**2)/16-((y-6)**2)/31)+
      3.2*Math.exp(-((x-21)**2)/21-((y-5)**2)/48);
    const z=4+3*Math.sin(.081*x)+crack*.96+1.33*Math.sin(y*.28+x*.046)
      -12*t-46*T.MathUtils.smoothstep(t,.78,1)-alcove;
    p.push(x+.62*Math.sin(y*.36+x),y-18*T.MathUtils.smoothstep(t,.78,1),z);
    uv.push(x/7.4+.27*Math.sin(y/7),y/7.1+.19*Math.sin(x/5)-t*t*1.7);
    const c=color(0xb3afb2).lerp(color(0xc37956),.25+.2*Math.cos(x*.36+y*.097+crack));
    c.multiplyScalar((.92+.13*crack+.14*Math.cos(y*2.61+x*.74))*(1-.156*alcove));
    rgb.push(c.r,c.g,c.b);
    const k=j*(cols+1)+i;
    if(i&&j)indices.push(k-cols-2,k-cols-1,k,k-cols-2,k,k-1);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(p,3));g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();
  const m=new T.MeshStandardMaterial({name:'MAT_NamCo_Limestone',vertexColors:true,roughness:.94,
    side:T.DoubleSide,map:texture,color:new T.Color(4.1,6.35,7.45),flatShading:false});
  m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec3 vein=texture2D(map,vMapUv*vec2(3.18,4.16)).rgb;
      float chalk=dot(diffuseColor.rgb,vec3(.24,.61,.15));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(chalk),.55)*(.64+2.68*vein.r);
    `);
  };
  const cliff=new T.Mesh(g,m);cliff.castShadow=cliff.receiveShadow=true;group.add(cliff);
}

export function createNamcoLandmarks(scene,land,stoneImage){
  const {pass,mirror,end,xy,data,platform}=siteCoordinates();
  const groups=[],obstacles=[],walking=[];
  function at(name,p,s,yaw=0,reach=900){
    const group=new T.Group();
    group.name=name;group.position.copy(vec(p,surface(p)));group.rotation.y=yaw;
    group.userData.station=s;scene.add(group);groups.push({s,reach,group});return group;
  }
  const summit=route.station(21634),bend=route.station(24485);
  const stone=at('那根拉山口碑',pass,summit,-pass.a+.36);
  passStone(stone,stoneImage);
  const wind=pennants(stone,[[-6,9,2.74,2.87,-1.7],[6,19,1.45,3.7,-6],[6,22,1.7,3.3,-6.6],
    [5,18,1.65,3.3,-7],[4,20,2.17,3.3,-8]]);
  const reflector=at('山口北坡 · 弯道镜',mirror,bend,-mirror.a-.46,455);
  bendMirror(reflector);
  obstacles.push({x:9.8,z:-summit,r:1.12},{x:6.3,z:-bend,r:.26});

  // Close-up beach scatter follows the signed dry margin. The stones are
  // instanced and visible only on the final approach / lakeside walk.
  const bank=beachViewpoint(),shore=at('东岸砾滩',bank,LENGTH,0,740);
  const chip=new T.IcosahedronGeometry(.64,0);
  const rounded=new T.IcosahedronGeometry(.64,1);
  const bed=batch(shore);
  let seed=5670;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const stones=[0x766b5e,0x6d7374,0x584c43,0x998f84,0xa59f93,0x968473];
  // Dense, flattened cobbles immediately under the clear near water. No
  // per-stone draw calls. Use the rounded mesh only for the larger stones.
  for(let i=0;i<5250;i++){
    const tight=i>=2000;
    const x=(random()-.5)*(tight?18:56),z=(random()-.28)*(tight?17:42);
    const p={x:bank.x+x,z:bank.z+z};
    const dry=path.shoreDistance(p.x,p.z);
    if(dry< -15||dry>32)continue;
    const scale=tight?.024+.085*random()**2:(.041+.206*random()**3)*(dry<0?.83:1);
    bed.add(x,surface(p)-shore.position.y+scale*.059,z,scale,.43*scale,.82*scale,
      stones[Math.floor(random()*6)],random()*Math.PI,.32-random()*.64,scale>.16?rounded:chip);
  }
  bed.done();
  const footprint=data[414226328],left=footprint[1],right=footprint[0];
  const templePoint=xy((left[0]+right[0])/2,(left[1]+right[1])/2+4);
  const temple=at('扎西多寺 · 临岩长墙',templePoint,LENGTH,-Math.atan2(left[1]-right[1],right[0]-left[0]),1600);
  monastery(temple);
  for(let i=-32;i<=32;i+=2)
    for(const side of [-3,0,3])walking.push({x:templePoint.x+i,z:templePoint.z-.126*i+side,r:1.7});
  const rocks=at('扎西多 · 岩壁',xy(-470,63),LENGTH,0,1650);
  rocks.position.y=temple.position.y;
  limestone(rocks,land.rock);
  const walls=at('半岛石墙',end,LENGTH,0,1300),b=batch(walls);
  for(const id of [414226323,414226325,414226326]){
    const line=data[id];
    for(let i=1;i<line.length;i++){
      const [u,v]=line[i-1],[x,y]=line[i],count=Math.ceil(Math.hypot(x-u,y-v)/2);
      for(let k=0;k<count;k++){
        const t=(k+.5)/count,p=xy(u+(x-u)*t,v+(y-v)*t);
        b.add(p.x-end.x,surface(p)-walls.position.y+.44,p.z-end.z,.61,1.3,2.1,0xa99579,-Math.atan2(x-u,y-v));
      }
    }
  }
  b.done();
  for(const [i,tint] of [0xe3d7a9,0xd9ddd6].entries()){
    const p={x:platform.x+i*4.8,z:platform.z+3.4-i*3.5};
    const bus=at('纳木错接驳车 '+(i+1),p,LENGTH,1.04,740);
    coach(bus,tint);
    for(let z=-4;z<=4;z+=2)
      walking.push({x:p.x+z*Math.sin(1.04),z:p.z+z*Math.cos(1.04),r:1.45});
  }
  const stop=at('纳木错接驳站',xy(6,30),LENGTH,1.07,460);
  // Guide posts at the two ends of the actual unpaved access. Leave the
  // roadway and surveyed paths clear. Avoid widening the X105 driving route.
  const gate=batch(at('接驳区道口',end,LENGTH,0,500));
  for(const p of [xy(-13,7),xy(-13,-6),xy(10,10),xy(-3,17),xy(11,22),xy(-2,22)]){
    const u=p.x-end.x,v=p.z-end.z,y=surface(p)-surface(end);
    gate.add(u,y+.32,v,.19,.87,.19,0xe3dfcc,0,0,gate.cyl);
    gate.add(u,y+.58,v,.199,.16,.199,0xb33826,0,0,gate.cyl);
    walking.push({...p,r:.13});
  }
  gate.done();
  const plate=batch(stop);
  plate.add(0,1.3,0,.095,3.3,.095,0x949995,0,0,plate.cyl);
  plate.add(0,2.58,0,1.67,.64,.08,0x274951);plate.done();
  const sign=document.createElement('canvas');sign.width=512;sign.height=180;
  const ctx=sign.getContext('2d');ctx.fillStyle='#134b50';ctx.fillRect(0,0,512,180);
  ctx.strokeStyle='#fff';ctx.lineWidth=5;ctx.strokeRect(6,6,500,168);
  ctx.textAlign='center';ctx.fillStyle='#fff';ctx.font='bold 70px sans-serif';ctx.fillText('纳木错接驳站',256,92);
  ctx.font='36px sans-serif';ctx.fillText('NAM CO   ·   BUS',256,149);
  const tex=new T.CanvasTexture(sign);tex.colorSpace=T.SRGBColorSpace;
  const board=new T.Mesh(new T.PlaneGeometry(1.65,.6),new T.MeshStandardMaterial({name:'MAT_BusSign',map:tex,roughness:.66}));
  board.position.set(0,2.58,.045);stop.add(board);
  let time=0;
  return {obstacles,walking,update(dt,s){
    for(const item of groups)item.group.visible=Math.abs(item.s-s)<item.reach;
    time+=dt;
    if(Math.abs(s-summit)<155)wind(time);
  }};
}
