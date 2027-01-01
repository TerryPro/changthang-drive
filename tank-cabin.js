import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// Green controls roughness, blue controls metalness. Limit the stamped
// pattern to the passenger fascia on the shared interior atlas.
function trimFinish(mat) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1024;
  const c=canvas.getContext('2d');
  c.fillStyle='rgb(0,150,8)';
  c.fillRect(0,0,1024,1024);
  c.beginPath();c.rect(4,84,362,105);c.clip();
  for(let j=-1;j<15;j++){
    for(let i=-1;i<17;i++){
      const x=i*24+(j%2)*12,y=84+j*8;
      for(const side of [-1,1]){
        const value=0.5+0.5*Math.cos(i*36.7+j*12.11+side*1.3);
        c.fillStyle='rgb(0,'+Math.round(112+38*value)+','+Math.round(60+57*value)+')';
        c.beginPath();c.moveTo(x,y);c.lineTo(x+24,y);c.lineTo(x+12,y+side*8);c.fill();
      }
    }
  }
  const map=new T.CanvasTexture(canvas);
  map.flipY=false;map.anisotropy=4;
  mat.metalnessMap=mat.roughnessMap=map;
  mat.metalness=mat.roughness=1;
}

function visorLabel(){
  const sticker=document.createElement('canvas');
  sticker.width=384;sticker.height=124;
  const ctx=sticker.getContext('2d');
  ctx.fillStyle='#e6e3db';ctx.fillRect(0,0,384,124);
  ctx.fillStyle='#f5bd2c';ctx.fillRect(0,0,384,41);
  ctx.fillStyle='#292829';ctx.font='bold 33px Arial';ctx.fillText('▲   AIRBAG',89,34);
  ctx.strokeStyle='#292829';ctx.lineWidth=5;ctx.strokeRect(0,0,384,124);
  ctx.fillRect(45,68,12,30);ctx.fillRect(45,86,33,12);
  ctx.strokeStyle='#c11310';ctx.beginPath();ctx.arc(57,82,33,0,Math.PI*2);ctx.stroke();
  ctx.beginPath();ctx.moveTo(33,58);ctx.lineTo(81,106);ctx.stroke();
  for(let i=0;i<5;i++)ctx.fillRect(115,54+12*i,i===4?144:232,4);
  const badge=new T.MeshStandardMaterial({map:new T.CanvasTexture(sticker),roughness:0.74});
  badge.map.colorSpace=T.SRGBColorSpace;
  badge.name='visorLabel';
  return badge;
}

// Tint the manufacturer's UV islands in linear light. Retain the baked seams,
// perforations and contact shadows, especially in the seats and door inserts.
function upholstery(parts,M) {
  for(const name of ['door','seats','trim','steer']){
    const geo=parts.get(name),{position:p,uv}=geo.attributes;
    const colors=new T.BufferAttribute(new Float32Array(3*p.count),3);
    for(let i=0;i<p.count;i++){
      const u=uv.getX(i)*1024,v=uv.getY(i)*1024;
      const x=p.getX(i),y=p.getY(i),z=p.getZ(i);
      let r=1,g=1,b=1;
      if(name==='seats' && y>0.72 && (v>727 && u<830 || y<1.33 && (Math.abs(x)>0.12||z>0.8))){
        r=11;g=0.7;b=0.74;
      }
      if(name==='door' && (v>764 && u<550 || y>0.87 && y<0.997 && Math.abs(x)<0.765 && u>750 && v<300)){
        r=10;g=0.58;b=0.66;
      }
      if(name==='trim'){
        if(y>1.32 && Math.abs(x)>0.58 && z<0 || y>1.61 && v>330 && u>710) {
          r=6.3;g=5.6;b=5;
        } else if(u<370 && v>=85 && v<191 && x>0.13 && y>1.14) {
          r=0.76;g=0.78;b=0.82;
        }
      }
      if(name==='steer' && u>=643 && u<=676 && v>=762 && v<789) r=g=b=14;
      colors.setXYZ(i,r,g,b);
    }
    geo.setAttribute('color',colors);
    M[name].vertexColors=true;
  }
}

// Batch the static details per material instead of issuing a draw per fin or stitch.
function batch(parent){
  const groups=new Map();
  function add(mat,geo,x,y,z,rx=0,rz=0){
    if(!groups.has(mat))groups.set(mat,[]);
    geo.rotateZ(rz).rotateX(rx).translate(x,y,z);
    groups.get(mat).push(geo.index?geo.toNonIndexed():geo);
  }
  function finish(){
    for(const [mat,list] of groups){
      const mesh=new T.Mesh(mergeGeometries(list),mat);
      mesh.name='interior:'+mat.name;
      parent.add(mesh);
    }
  }
  return {add,finish};
}
function climateKeys(){
  const canvas=document.createElement('canvas');canvas.width=1024;canvas.height=100;
  const c=canvas.getContext('2d');
  c.fillStyle='#0b0c10';c.fillRect(0,0,1024,100);
  const bg=c.createLinearGradient(0,0,0,100);
  bg.addColorStop(0,'#24242a');bg.addColorStop(0.34,'#525057');bg.addColorStop(0.95,'#35353a');
  const labels=['FRONT','A/C','−','✤','MODE','⌄','⌃','REAR','AUTO'];
  labels.forEach((label,i)=>{
    const x=114*i;
    c.fillStyle=bg;c.beginPath();c.roundRect(x+2,3,109,94,6);c.fill();
    c.fillStyle='#f5f5fc';c.textAlign='center';c.textBaseline='middle';
    c.font=(label.length>1?'bold 23':'38')+'px Arial';c.fillText(label,x+56,53);
    if(i===1||i===7){c.fillStyle=i===7?'#fa6341':'#aee7fa';c.fillRect(x+47,12,18,6);}
  });
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  const m=new T.MeshStandardMaterial({map,roughness:0.42,metalness:0.2,emissiveMap:map,emissive:0x888b95});
  m.name='climate';
  return m;
}
export function detailCabin(cabin,wheel,parts,M){
  upholstery(parts,M);
  trimFinish(M.trim);
  const dash=batch(cabin),spokes=batch(wheel);
  function surface(name,color,roughness,metalness=0,emissive=0){
    const mat=new T.MeshStandardMaterial({color,roughness,metalness,emissive});
    mat.name=name;
    return mat;
  }
  const steel=surface('alloy',0xd3d4d9,0.32,0.56,0x16171a);
  const nickel=surface('nickel',0x64666e,0.34,0.58,0x0c0d11);
  const black=surface('graphite',0x101115,0.41,0.22);
  const thread=surface('stitch',0xd4cbc0,0.87);
  const ring=(r,t)=>new T.TorusGeometry(r,t,8,64);
  const cap=(r)=>new T.CircleGeometry(r,48);
  const tau=Math.PI*2;
  // Positions and tilt match the five circular recesses in 24328785.
  for(const [x,y,z,tilt] of [[-0.613,1.215,-0.524,-0.21],[-0.119,1.103,-0.481,-0.39],
    [0.117,1.103,-0.481,-0.39],[0.611,1.218,-0.52,-0.21]]){
    dash.add(black,cap(0.045),x,y,z,tilt);
    dash.add(nickel,ring(0.045,0.004),x,y,z,tilt);
    dash.add(steel,ring(0.045,0.0019),x,y+0.001,z+0.003,tilt);
    dash.add(steel,ring(0.039,0.0012),x,y,z+0.003,tilt);
    for(let i=0;i<10;i++){
      const a=i*tau/10;
      const vane=new T.BoxGeometry(0.029,0.0022,0.006).rotateX(0.4).rotateZ(0.16).translate(0.025,0,0);
      dash.add(nickel,vane,x,y+0.001,z+0.003,tilt,a);
      const edge=new T.BoxGeometry(0.029,0.001,0.0008).rotateZ(0.16).translate(0.025,-0.001,0.003);
      dash.add(steel,edge,x,y+0.001,z+0.003,tilt,a);
    }
    dash.add(steel,ring(0.0105,0.0019),x,y+0.003,z+0.008,tilt);
    dash.add(black,new T.SphereGeometry(0.01,16,10),x,y+0.003,z+0.006);
  }
  // Clock face and independent hands share the simulated time of the displays.
  const clock=new T.Group();
  clock.name='interior:clock';
  clock.position.set(-0.002,1.103,-0.481);clock.rotation.x=-0.39;cabin.add(clock);
  const dial=batch(clock);
  dial.add(steel,ring(0.043,0.0023),0,0,0);
  dial.add(black,cap(0.0415),0,0,0);
  dial.add(steel,ring(0.027,0.0013),0,0,0.001);
  dial.add(nickel,ring(0.039,0.001),0,0,0.001);
  dial.add(nickel,cap(0.019),0,0,0.001);
  for(let i=0;i<60;i++){
    const major=i%5===0;
    dial.add(steel,new T.BoxGeometry(major?0.0016:0.0006,major?0.005:0.002,0.001).translate(0,0.022,0),0,0,0.002,0,i*tau/60);
    if(i%15===0)dial.add(steel,new T.BoxGeometry(0.003,0.009,0.002).translate(0,0.036,0),0,0,0.002,0,i*tau/60);
  }
  dial.add(steel,cap(0.0026),0,0,0.006);
  dial.finish();
  const luminous=surface('hourMarkers',0xf7f4ec,0.36,0.1,0x8091aa);
  const hands=[0.014,0.021].map((length,i)=>{
    const hand=new T.Mesh(new T.BoxGeometry(i?0.0016:0.0024,length,0.001).translate(0,length/2-0.001,0.004+i*0.001),luminous);
    hand.name=i?'minuteHand':'hourHand';
    clock.add(hand);return hand;
  });
  dash.add(black,new RoundedBoxGeometry(0.248,0.029,0.013,2,0.005),-0.002,1.026,-0.479,-0.36);
  dash.add(climateKeys(),new T.PlaneGeometry(0.239,0.023),-0.002,1.029,-0.472,-0.36);
  const ambient = new T.MeshBasicMaterial({color:0x64c4ff,toneMapped:false});
  ambient.name='ambient';
  dash.add(ambient,new T.BoxGeometry(0.41,0.0025,0.003),0.39,1.142,-0.50);
  for(const side of [-1,1]){
    dash.add(ambient,new T.BoxGeometry(0.003,0.0025,0.535),side*0.697,1.108,-0.19);
    dash.add(ambient,ring(0.025,0.0008),side*0.066-0.004,0.955,-0.352,-Math.PI/2);
  }
  // Double topstitch along the rolled edge, plus the inner steering-wheel seam.
  for(const [y,z] of [[1.304,-0.569],[1.293,-0.565]]){
    for(let j=-76;j<=76;j++){
      const x=j*0.008;
      dash.add(thread,new T.CapsuleGeometry(0.00047,0.0053,1,4).rotateZ(Math.PI/2),x,y,z-0.012*x*x);
    }
  }
  // Follow the tilted button pods without covering their textured faces.
  spokes.add(steel,ring(0.066,0.0016),0,-0.01,0.016);
  for(const side of [-1,1]){
    const outline=[[81,32],[94,36],[122,36],[134,28],[137,0],[135,-30],[126,-38],[88,-41],[78,-34],[78,17]];
    const path=new T.CatmullRomCurve3(outline.map(([x,y])=>new T.Vector3(side*x,y,5+(x-135)*0.27).multiplyScalar(0.001)),true);
    spokes.add(steel,new T.TubeGeometry(path,64,0.0019,6,true),0,0,0);
    const dialX=side*0.066-0.004;
    dash.add(steel,ring(0.024,0.0015),dialX,0.954,-0.352,-Math.PI/2);
    dash.add(nickel,ring(0.025,0.0018),dialX,0.949,-0.352,-Math.PI/2);
    dash.add(steel,new RoundedBoxGeometry(0.011,0.011,0.226,2,0.004),side*0.101-0.004,0.926,-0.278,-0.045);
  }
  dash.add(steel,new RoundedBoxGeometry(0.196,0.011,0.012,2,0.004),-0.004,0.922,-0.162);
  dash.add(steel,new RoundedBoxGeometry(0.185,0.011,0.01,2,0.004),-0.004,0.936,-0.391);
  // Overhead console recessed into the headliner, with paired reading lights.
  dash.add(visorLabel(),new T.PlaneGeometry(0.168,0.054),0.409,1.625,-0.311,1.40);
  dash.add(nickel,new RoundedBoxGeometry(0.225,0.026,0.129,3,0.012),0,1.622,-0.348,-0.067);
  dash.add(black,new RoundedBoxGeometry(0.203,0.017,0.105,3,0.008),0,1.612,-0.348,-0.067);
  const lamp=surface('readingLight',0xe1d7c7,0.46,0.06,0x171411);
  for(const side of [-1,1]){
    dash.add(lamp,new RoundedBoxGeometry(0.045,0.014,0.073,3,0.007),side*0.068,1.605,-0.347,-0.067);
    for(let i=0;i<7;i++)dash.add(nickel,new T.BoxGeometry(0.038,0.001,0.001),side*0.068,1.597+i*0.0005,-0.37+i*0.008);
  }
  for(const x of [-0.025,0,0.025])dash.add(nickel,new RoundedBoxGeometry(0.021,0.009,0.035,2,0.003),x,1.602,-0.348,-0.067);
  for(let i=0;i<136;i++){
    const a=i*tau/136;
    if(Math.abs(Math.sin(a))<0.27 || Math.sin(a)<-0.92)continue;
    spokes.add(thread,new T.BoxGeometry(0.001,0.0047,0.001).translate(0.159,0,0),0,0,0.014,0,a+0.02);
  }
  dash.finish();spokes.finish();
  return minutes=>{
    hands[0].rotation.z=-tau*minutes/720;
    hands[1].rotation.z=-tau*minutes/60;
    const two=n=>String(Math.floor(n)).padStart(2,'0');
    return two(minutes/60%24)+':'+two(minutes%60);
  };
}
