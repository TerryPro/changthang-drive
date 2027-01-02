// Historical facades are visual reconstructions. OSM way intervals are in
// reference metres. Permanent landmarks inherit the same transform as the lens.
import * as T from 'three';
import {route,path,roadY,sector} from './route.js';
import {model} from './plateau.js';
import {landmarkPose,siteHeading} from './range-sites.js';

const ochre=0xb5773a,red=0x902e27,stone=0x9f9384,ink=0x35383b,cream=0xe8d7b9;
function board(parent,x,y,z,w,h,bg,fg,lines){
  const canvas=document.createElement('canvas');
  canvas.width=768;canvas.height=Math.max(128,Math.min(1100,Math.round(768*h/w)));
  const ctx=canvas.getContext('2d');
  ctx.fillStyle=bg;ctx.fillRect(0,0,768,canvas.height);
  ctx.strokeStyle=fg;ctx.lineWidth=7;ctx.strokeRect(9,9,750,canvas.height-18);
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle=fg;
  ctx.font='bold '+Math.floor(canvas.height*.7/lines.length)+'px Microsoft YaHei, sans-serif';
  lines.forEach((t,i)=>ctx.fillText(t,384,canvas.height*(i+.5)/lines.length,716));
  const texture=new T.CanvasTexture(canvas);texture.colorSpace=T.SRGBColorSpace;texture.anisotropy=4;
  const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map:texture,roughness:.9}));
  m.position.set(x,y,z);parent.add(m);
}

// The front UVs of these two stone monuments follow the actual inscription.
// The silhouette and side faces are independently modelled. No photo backdrop.
function slab(parent,url,polygon,ratio,scale,x,y,z,depth,base){
  const coords=polygon.map(([u,v])=>new T.Vector2((u-.5)*scale,(1-v)*scale/ratio));
  const shape=new T.Shape(coords);
  const core=new T.ExtrudeGeometry(shape,{depth,bevelThickness:.06,bevelSize:.042,bevelSegments:2});
  const block=new T.Mesh(core,new T.MeshStandardMaterial({color:base,flatShading:true,roughness:.94}));
  block.position.set(x,y,z-depth-.07);block.castShadow=block.receiveShadow=true;parent.add(block);
  if(!url)return;
  const face=new T.ShapeGeometry(shape),p=face.attributes.position;
  for(let i=0;i<p.count;i++)face.attributes.uv.setXY(i,p.getX(i)/scale+.5,p.getY(i)*ratio/scale);
  const tex=new T.TextureLoader().load(url);tex.colorSpace=T.SRGBColorSpace;
  const print=new T.Mesh(face,new T.MeshStandardMaterial({map:tex,color:new T.Color(1.49,1.49,1.49),roughness:.98}));
  print.position.set(x,y,z);print.receiveShadow=true;parent.add(print);
}

function reserve(group,url){
  slab(group,url,[[.319,.62],[.355,.41],[.382,.389],[.4,.344],[.43,.367],[.448,.384],[.658,.429],[.69,.47],[.745,.59],[.726,.712],[.35,.69]],4/3,9.2,-.23,-1.22,.23,1.35,0x816d59);
  slab(group,url,[[.172,.749],[.217,.626],[.39,.597],[.514,.553],[.59,.618],[.66,.722],[.633,.774],[.282,.758]],4/3,8.4,-.05,-1.08,1.05,.72,0x957a65);
  if(!url)board(group,0,2.03,.26,2.89,.59,'#867363','#831d1b',['可可西里国家级自然保护区','索南达杰保护站']);
  return model(({box,add})=>{
    box(0,.18,0,7.8,1.04,3.5,stone);
    box(.8,.48,-6.6,18,1.9,3,red);
    box(-1,1.45,-13,26,4.1,6,0xb4a086);
    box(-1,3.66,-13,26.3,.66,6.6,red);
    for(let i=-6;i<6;i++)box(i*1.94,2,-9.91,1.25,1.32,.12,0x384753);
    const line=(pts,w)=>add(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(([u,v])=>new T.Vector3(u,v,0))),26,w,8),0xcc9c37,3.1,1.4,-5);
    line([[0,0],[.22,1.45],[.05,2.51],[-.68,3.04],[-1.46,2.58],[-2.03,2.31],[-1.27,2],[-.74,1.63],[-1.05,.7],[-2,0]],.123);
    line([[-.35,2.94],[-.1,3.63],[.12,4.68],[.47,5.31]],.112);
    line([[-.55,2.9],[-.39,3.66],[-.21,4.61],[.17,5.43]],.09);
    line([[-1.95,2.27],[-1.2,2.22],[-.87,2.59],[-1.3,2.7]],.064);
  });
}

function passStone(group,url){
  slab(group,url,[[.209,.59],[.227,.204],[.267,.159],[.371,.126],[.5,.16],[.615,.188],[.66,.325],[.62,.616],[.481,.651],[.344,.639]],.75,5.6,.32,-2.35,.38,1.31,0x565a57);
  if(!url)board(group,0,2,.42,.63,2.48,'#545a58','#b73326',['色','季','拉','山','口']);
  return model(({add,box})=>{
    box(.1,-.1,0,5.8,.66,3.8,0x66635f);
    for(let i=0;i<14;i++){
      const x=i*.31-1.97;
      const h=i<10?1.96:.85+Math.sin(i*2)*.57;
      add(new T.DodecahedronGeometry(1,0).scale(.56,h,.69).rotateZ(Math.cos(i*4)*.14),i%2?0x646866:0x585854,x,h*.69,-.84);
    }
    for(let i=0;i<12;i++)add(new T.IcosahedronGeometry(.36,0),0x77736e,Math.cos(i*3)*2.22,.33,Math.sin(i)*1.36);
  });
}

function gate(group,check){
  if(check){
    board(group,6.84,3,1.984,2.77,1.47,'#106650','#f1eee2',['珠 峰 保 护 区','切 进 山 检 查 站']);
    return model(({box})=>{
      for(const side of [-1,1]){
        box(side*7,3,0,3.84,8,3.9,0x686764);
        for(let j=0;j<12;j++)box(side*7,j*.52+.28,1.956,3.84,.044,.02,0x514f4c);
        box(side*7,7.2,0,4.17,.49,4.13,red);
        box(side*7,7.51,0,4.53,.17,4.42,ink);
      }
      box(0,7.48,0,12.1,2.16,3.9,0x76736e);
      for(const side of [-1,1])for(let j=0;j<2;j++)box(0,8.47+j*.31,side*2,12.4+j*.52,.28,.76,j?ink:red);
      for(let i=-15;i<=15;i++)box(.365*i,6.66,2.12,.18,.24,.55,cream);
    });
  }
  board(group,0,7.24,.8,5.4,1.24,'#eed395','#93211c',['日土欢迎您']);
  return model(({box,add})=>{
    const roof=(x,y,w)=>{
      for(const k of [-1,1]){
        const plank=new T.BoxGeometry(.52*w,.33,2.13).rotateZ(k*.113);
        add(plank,red,x+k*w*.246,y,0);
        add(new T.BoxGeometry(.16*w,.27,2.13).rotateZ(k*.43),red,x+k*w*.56,y+w*.059,0);
        if(w>4)box(x+k*w*.32,y+.43,0,.18,.77,.18,ochre);
      }
      add(new T.ConeGeometry(.29,1.16,10),0xd1a14b,x,y+.64,0);
    };
    for(const k of [-1,1]){
      for(const x of [5.41,9.65]){
        box(k*x,2.9,0,.91,8.8,.98,cream);
        box(k*x,3.28,.506,.63,3.52,.051,0x214580);
        box(k*x,.15,0,1.42,2.97,1.55,0xc4b590);
        roof(k*x,x<6?7.23:6.59,2.36);
      }
      box(k*7.6,5.78,0,4.3,.74,.93,red);
      box(k*7.6,5.76,.5,3.12,.46,.09,0x213776);
      for(let j=-4;j<=4;j++)box(k*7.6+j*.32,5.76,.58,.14,.14,.14,ochre);
    }
    box(0,7.15,0,10.8,1.53,1.45,red);
    box(0,7.11,.746,8.9,.94,.06,0x253872);
    box(0,8.95,0,5.97,1.65,1.37,red);
    roof(0,8.29,8.34);roof(0,9.98,6.7);
    for(let j=-2;j<=2;j++)add(new T.ConeGeometry(.23,1.21,8),ochre,j,10.64,0);
    // The 2012 photo is along Hebei Street, 252 m off G219. The street
    // stays a town detail, never a fictional gate across the highway.
    box(0,-.088,-19,18,.24,114,0x85827b);
    for(const side of [-1,1]){
      box(side*8.3,.073,-19,1.45,.22,114,0xc1b9ae);
      for(let j=0;j<6;j++){
        const z=-10-j*10,h=4.3+2*Math.sin(j*6.87+side)**2;
        box(side*14,h*.5-1,z,8.4,h+2,9.5,j%2?0xc9b9a6:0xe0d5bd);
        box(side*14,h-.19,z,8.8,.4,9.77,j%3?0x934034:0x354041);
        box(side*9.7,2.7,z,.26,.64,8.8,j%3?0x842f28:0x314b60);
        for(let d=-3;d<=3;d+=2){
          box(side*9.73,1.27,z+d,.24,1.84,1.58,0x304356);
          if(h>5)box(side*9.73,4.19,z+d,.24,1.02,1.16,0x455468);
        }
        if(j%2===0){
          box(side*8.18,3.5,z,.13,6.85,.14,0x515657);
          box(side*7.24,6.95,z,2.08,.16,.15,0x686965);
        }
      }
    }
  });
}

function hor(){
  return model(({box,add})=>{
    for(let j=0;j<7;j++)box(0,.25+j*.26,0,4-j*.32,j===0?1.8:.4,4-j*.32,0xe6e4d9);
    add(new T.CylinderGeometry(1.04,.67,1.12,16),0xf0eee1,0,2.4,0);
    add(new T.CylinderGeometry(.62,1.05,.53,16),0xe9e6dc,0,3.21,0);
    add(new T.SphereGeometry(.124,12,7),0xc79434,0,5.63,0);
    for(let j=0;j<14;j++)add(new T.CylinderGeometry(.28-j*.014,.3-j*.014,.145,10),j%2?ochre:0xb88231,0,3.5+.15*j,0);
    box(7,.91,-3,5.05,3.34,4.47,0x977457);
    box(7,2.69,-3,5.46,.25,4.83,0x43332d);
    for(let j=0;j<11;j++)box(4.8+.43*j,2.5,-.58,.18,.18,.57,0x755343);
    for(let j=0;j<110;j++)add(new T.IcosahedronGeometry(.16+(j%5)*.07,0),j%2?0x887566:0x6b6b65,Math.sin(j*1.72)*3.06,.09+(j%4)*.094,Math.cos(j*1.72)*2.76);
    for(const x of [-4.6,0,4,7.9])box(x,.66,3,.073,2.6+.027*x*x,.073,0x5e4939);
    for(let j=-12;j<=21;j++){
      const h=.97+.00286*j*j+.145*Math.sin(j*.47);
      const cloth=new T.BoxGeometry(.36,.38+.087*Math.sin(j*2.7),.036).rotateX(.18*Math.cos(j)).rotateZ(.134*Math.sin(j));
      add(cloth,[0x406874,0xb6946a,0x725448,0x728674,cream][(j+20)%5],j*.36,h,3);
      box(j*.36,h+.21,3,.39,.038,.04,0x524c3e);
    }
  });
}

// A road-aligned vault follows the sampled curve. The cross-section keeps
// clearance above chase camera height and uses an opaque inner lining.
function vault(parent,start,end,title,rock){
  const points=[],indices=[],rgb=[],n=Math.max(6,Math.ceil((end-start)/4));
  const ring=[[-5,-1],[-5,3.2],[-4.69,4.7],[-3.43,6.29],[-1.6,7.12],[0,7.36],[1.6,7.12],[3.43,6.29],[4.69,4.7],[5,3.2],[5,-1]];
  for(let j=0;j<=n;j++){
    const s=start+(end-start)*j/n;
    const shade=.46+.46*Math.exp(-Math.min(j,n-j)*.38);
    for(let i=0;i<ring.length;i++){
      const [d,h]=ring[i],p=path.point(s,d),k=points.length/3;
      points.push(p.x,roadY(s)+h,p.z);
      const tint=new T.Color(i===0||i===ring.length-1?0xbac1ba:0x757475).multiplyScalar(shade);
      rgb.push(tint.r,tint.g,tint.b);
      if(j&&i)indices.push(k-12,k-11,k,k-12,k,k-1);
    }
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(points,3));g.setAttribute('color',new T.Float32BufferAttribute(rgb,3));g.setIndex(indices);g.computeVertexNormals();
  const shell=new T.Mesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.9,side:T.DoubleSide}));
  shell.castShadow=shell.receiveShadow=true;parent.add(shell);
  // Restore rock cover removed by corridor grading. The vault's exterior
  // is buried in a tapered cut with short concrete retaining walls.
  const top=[],tex=[],faces=[],nx=50;
  const sideHeight=side=>{
    const p=path.point((start+end)/2,side*70);
    return path.height(p.x,p.z);
  };
  const uphill=sideHeight(1)>sideHeight(-1)?1:-1;
  for(let j=0;j<=n;j++){
    const s=start+(end-start)*j/n;
    const edge=Math.min(s-start,end-s),fade=T.MathUtils.smoothstep(edge,0,25);
    for(let i=0;i<=nx;i++){
      const u=(i-nx/2)/25;
      const d=u*(19+u*u*(u*uphill>0?70:24));
      const a=Math.abs(d),rough=Math.sin(d*.76+s*.23)*.36+Math.cos(d*.096+s*.28)*.64;
      const along=s+T.MathUtils.smoothstep(a,7,28)*Math.sin(d*.16)*2.3;
      const pt=path.point(along,d),cliff=path.height(pt.x,pt.z);
      const back=T.MathUtils.smoothstep(a,6,u*uphill>0?79:39);
      const join=T.MathUtils.smoothstep(a,12,26);
      const cover=9.03+fade*(3.5+1.84*rough+1.9*Math.sin(.107*s+.19*d)+Math.min(16,d*uphill)*.24);
      const face=roadY(s)+9.07-Math.max(0,a-6.4)*.73;
      const roof=T.MathUtils.lerp(roadY(s)+cover,cliff-2,back);
      const h=T.MathUtils.lerp(face,roof,Math.max(join,fade));
      top.push(pt.x,h,pt.z);tex.push(d/9+.073*h,s/12+h*.11);
      const k=top.length/3-1;
      if(i&&j)faces.push(k-nx-2,k-1,k-nx-1,k-nx-1,k-1,k);
    }
  }
  const cover=new T.BufferGeometry();
  cover.setAttribute('position',new T.Float32BufferAttribute(top,3));
  cover.setAttribute('uv',new T.Float32BufferAttribute(tex,2));
  cover.setIndex(faces);cover.computeVertexNormals();
  const hill=new T.Mesh(cover,new T.MeshStandardMaterial({map:rock,color:new T.Color(1.46,2.43,3.6),side:T.DoubleSide,roughness:.97}));
  hill.castShadow=hill.receiveShadow=true;parent.add(hill);
  const light=new T.MeshBasicMaterial({color:0xffdfad});
  const items=[];
  for(let s=start+1;s<end;s+=9)for(const d of [-3.44,3.44]){
    const p=path.point(s,d),m=new T.Object3D();m.position.set(p.x,roadY(s)+5.95,p.z);
    m.rotation.y=-p.a;m.updateMatrix();items.push(m.matrix);
  }
  const strips=new T.InstancedMesh(new T.BoxGeometry(.3,.125,2.6),light,items.length);
  items.forEach((a,i)=>strips.setMatrixAt(i,a));parent.add(strips);
  for(const s of [start,end]){
    const q=path.point(s),door=new T.Group();
    door.position.set(q.x,roadY(s),q.z);door.rotation.y=-q.a+(s===start?0:Math.PI);parent.add(door);
    // A filled spandrel and a continuous arched opening keep the soil out
    // of the bore at both portals, including the compressed layout.
    const front=new T.Shape();
    front.moveTo(-15,-1.6);front.lineTo(-15,2.8);front.lineTo(-6.55,9.14);
    front.lineTo(6.55,9.14);front.lineTo(15,2.8);front.lineTo(15,-1.6);
    front.lineTo(4.96,-1.6);
    for(let i=0;i<=32;i++)front.lineTo(4.96*Math.cos(i*Math.PI/32),3.16+4.14*Math.sin(i*Math.PI/32));
    front.lineTo(-4.96,-1.6);front.closePath();
    const wall=new T.Mesh(new T.ExtrudeGeometry(front,{depth:.8,bevelEnabled:false}),
      new T.MeshStandardMaterial({color:0x888478,roughness:.95}));
    wall.position.z=-.94;wall.receiveShadow=wall.castShadow=true;door.add(wall);
    const rim=new T.Mesh(new T.RingGeometry(5.1,6.2,24,1,0,Math.PI),new T.MeshStandardMaterial({color:0xbfb59f,side:T.DoubleSide}));
    rim.position.y=3.18;rim.scale.y=.84;door.add(rim);
    for(const k of [-1,1]){
      const foot=new T.Mesh(new T.BoxGeometry(1.18,5.1,1.5),rim.material);
      foot.position.set(k*5.61,.64,0);door.add(foot);
    }
    for(const k of [-1,1]){
      for(let j=0;j<5;j++){
        const strip=new T.Mesh(new T.BoxGeometry(.065,7.2-j*1.1,.12),new T.MeshStandardMaterial({color:0x5d5a56}));
        strip.position.set(k*(6.61+j*1.78),3.39-j*.55,-.12);door.add(strip);
        const reflector=new T.Mesh(new T.BoxGeometry(.108,.49,.17),light);
        reflector.position.set(k*4.93,.9,-j*2.1);door.add(reflector);
      }
    }
    for(const k of [-1,1]){
      const kerb=new T.Mesh(new T.BoxGeometry(8.82,.26,.75),rim.material);
      kerb.rotation.z=-k*.64;kerb.position.set(k*10.76,5.93,.06);door.add(kerb);
    }
    board(door,0,8.27,.24,3.82,.83,'#225e51','#fff6d3',[title]);
  }
}

function span(parent,start,end,mat){
  const y=roadY;
  const items=[],o=new T.Object3D();
  const add=(x,h,z,w,a,d,angle,pitch,c)=>{
    o.position.set(x,h,z);o.scale.set(w,a,d);o.rotation.set(pitch,-angle,0,'YXZ');o.updateMatrix();
    items.push([o.matrix.clone(),new T.Color(c)]);
  };
  for(let s=start;s<end;s+=4.8){
    const t=Math.min(s+4.8,end),v=path.point(s),a=path.point((s+t)/2);
    const dy=y(t)-y(s),l=Math.hypot(t-s,dy),tilt=Math.atan2(dy,t-s);
    add(a.x,y(s)+dy/2-.57,a.z,9.6,.72,l+.08,a.a,tilt,0x80796e);
    for(const d of [-4.46,4.46]){
      const p=path.point((s+t)/2,d),b=path.point(s,d);
      add(b.x,y(s)+.31,b.z,.24,1.46,.24,v.a,0,0xd1caba);
      add(p.x,y(s)+dy/2+.74,p.z,.2,.23,l+.25,a.a,tilt,0xb4bfbe);
      add(p.x,y(s)+dy/2+.19,p.z,.37,.46,l+.25,a.a,tilt,0xaba596);
    }
  }
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),mat,items.length);
  items.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,c)});
  mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);
}

export function rangeLandmarks(scene,assets,land){
  if(!route.sheet?.ranges)return null;
  const items=[],walking=[],obstacles=[];
  const mat=new T.MeshStandardMaterial({roughness:.91,vertexColors:true});
  function group(name,s,end=s,radius=580){
    const node=new T.Group();node.name=name;node.visible=false;scene.add(node);
    items.push({node,s,end,radius});return node;
  }
  const solid=new T.MeshStandardMaterial({roughness:.94});
  for(const w of route.sheet.ranges.ways){
    if(w.kind==='road')continue;
    const s=route.station(w.start),t=route.station(w.end);
    const item=group((w.kind==='bridge'?'桥面 · ':'隧道 · ')+w.id,s,t,720);
    if(w.kind==='bridge')span(item,s,t,solid);
    else vault(item,s,t,w.name==='新藏公路'?'新藏公路隧道':w.name,land.rock);
  }
  for(const key of Object.keys(landmarkPose[sector]??{})){
    const [m,d,,,,name]=landmarkPose[sector][key];
    const s=route.station(m),p=path.point(s,d),node=group(name,s,s,940);
    node.position.set(p.x,d?path.height(p.x,p.z):roadY(s),p.z);
    node.rotation.y=-siteHeading(+key,p,d);
    const url=assets['range-'+key+'.jpg'];
    const geo=key==='152958641'?reserve(node,url):key==='59619785'?passStone(node,url):
      key==='144956615'?hor():key==='152533828'?model(({box})=>{
        box(0,.36,0,.55,1.57,.31,0xe4dcc1);
        board(node,0,.72,.16,.52,.71,'#e7decc','#922927',['109 国道','3000']);
      }):gate(node,key==='54469968');
    const body=new T.Mesh(geo,mat);body.castShadow=body.receiveShadow=true;node.add(body);
    if(d)obstacles.push({x:d,z:-s,r:key==='85457514'?10:key==='152533828'?.29:1.9});
    else for(const side of [-1,1])obstacles.push({x:6.75*side,z:-s,r:1.71});
  }
  return {obstacles,walking,update(dt,s){for(const it of items)it.node.visible=s>=it.s-it.radius&&s<=it.end+it.radius}};
}
