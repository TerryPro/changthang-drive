// Historical facades are visual reconstructions. OSM way intervals are in
// reference metres. Permanent landmarks inherit the same transform as the lens.
import * as T from 'three';
import {route,path,roadY,sector,spurOffset} from './route.js';
import {corridorAnchor} from './corridor.js';
import corridor from './data/corridor.json' with {type:'json'};
import {model} from './plateau.js';
import {landmarkPose,sitePosition} from './range-sites.js';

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
  const print=new T.Mesh(face,new T.MeshStandardMaterial({map:tex,color:new T.Color(1.79,1.79,1.79),roughness:.98}));
  print.position.set(x,y,z);print.receiveShadow=true;parent.add(print);
}

function reserve(group,url){
  slab(group,url,[[.319,.62],[.355,.41],[.382,.389],[.4,.344],[.43,.367],[.448,.384],[.658,.429],[.69,.47],[.745,.59],[.726,.712],[.35,.69]],4/3,9.2,-.23,-1.22,.23,1.35,0x816d59);
  slab(group,url,[[.172,.749],[.217,.626],[.39,.597],[.514,.553],[.59,.618],[.66,.722],[.633,.774],[.282,.758]],4/3,8.4,-.05,-.65,1.05,.72,0x957a65);
  if(!url)board(group,0,2.03,.26,2.89,.59,'#867363','#831d1b',['可可西里国家级自然保护区','索南达杰保护站']);
  return model(({box,add,oval})=>{
    box(0,-.22,0,6.72,1.82,3.48,stone);
    box(0,.707,0,6.78,.089,3.53,0xbab0a5);
    for(let j=0;j<58;j++){
      const h=.09+.46*Math.sin(j*23.1)**4;
      box(-3.28+j*.115,.675-h*.5,1.742,.056+.033*Math.cos(j),h,.009,j%2?0x847965:0x978877);
    }
    box(0,-.105,-2.8,26,.2,14,0x96887a);
    for(let i=-6;i<=6;i++){
      const x=i*1.94;
      box(x,.32,-4,.105,1.05,.105,cream);
      for(let j=0;j<2;j++)box(x,.41+j*.32,-4,.112,.176,.112,red);
      if(i<6)add(new T.TubeGeometry(new T.QuadraticBezierCurve3(new T.Vector3(0,0,0),new T.Vector3(.97,-.36,0),new T.Vector3(1.94,0,0)),12,.014,4),0x876c57,x,.805,-4);
    }
    // Narrow lattice mast visible behind the SOS station in the older views.
    for(let j=0;j<5;j++){
      const w=1.38-.15*j;
      for(const k of [-1,1]){
        box(-4.45+k*w/2,1.55+j*3.04,-9,.095,3.23,.11,0x767a7d);
        add(new T.BoxGeometry(.064,Math.hypot(w,3.04),.07).rotateZ(k*Math.atan2(w,3.04)),0x6f7479,-4.45,1.56+j*3.04,-9);
      }
      box(-4.45,3.03+j*3.04,-9,w+.43,.12,.86,0x666f75);
    }
    box(-4.45,15.61,-9,.064,3.32,.08,ink);
    box(.8,.48,-6.6,18,1.9,3,red);
    box(-1,1.45,-13,26,4.1,6,0xb4a086);
    box(-1,3.66,-13,26.3,.66,6.6,red);
    for(let i=-6;i<6;i++)box(i*1.94,2,-9.91,1.25,1.32,.12,0x384753);
    for(let j=0;j<47;j++)box(j*.55-13.7,3.59,-9.64,.26,.102,.24,cream);
    for(const side of [-1,1]){
      for(let j=0;j<3;j++){
        const x=side*(5.7+j*1.42);
        oval(x,1.69,-5.53,.46,.196,.14,0xc99938);
        oval(x-.4,1.89,-5.53,.082,.29,.087,0xc99938,.44);
        for(let k of [-1,1])box(x+.28*k,1.46,-5.53,.055,.48,.069,0xc08d2f);
      }
    }
    oval(3.75,4.99,-5,.13,.137,.098,0x523b1e);
    oval(3.77,5.02,-4.933,.054,.041,.037,cream);
    oval(4.29,5.49,-5,.15,.41,.101,0xd3ab3e,-.42);
    const line=(pts,w)=>add(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(([u,v])=>new T.Vector3(u,v,0))),26,w,8),0xd0a636,4.67,1.4,-5);
    line([[.22,0],[.27,1.45],[.32,2.7],[-.02,3.51],[-.76,3.9],[-1.34,3.78],[-1.88,3.24],[-2.59,2.8],[-2.5,2.49],[-1.53,2.27],[-1.25,1.86],[-1.94,.93],[-2.37,0]],.123);
    line([[-.93,3.82],[-.76,4.79],[-.18,6.04],[.7,7.94]],.111);
    line([[-.82,3.81],[-.55,4.77],[.15,6.31],[.76,7.96]],.072);
    line([[-2.55,2.73],[-2,2.79],[-1.67,3.08],[-1.08,2.99],[-.75,3.25],[-.67,3.81]],.066);
  });
}

function passStone(group,url){
  slab(group,url,[[.209,.59],[.227,.204],[.267,.159],[.371,.126],[.43,.133],[.49,.112],[.54,.121],[.57,.156],[.615,.188],[.62,.243],[.65,.306],[.665,.565],[.596,.638],[.481,.651],[.344,.639]],.75,5.6,.32,-2.35,.38,1.31,0x565a57);
  if(!url)board(group,0,2,.42,.63,2.48,'#545a58','#b73326',['色','季','拉','山','口']);
  slab(group,url,[[.666,.54],[.673,.264],[.736,.233],[.773,.241],[.805,.284],[.823,.49],[.74,.602]],.75,5.6,.32,-2.52,.08,1.09,0x434744);
  slab(group,url,[[.833,.528],[.828,.385],[.87,.369],[.905,.37],[.927,.525]],.75,5.6,.32,-2.34,-.15,.94,0x404842);
  return model(({add,box})=>{
    box(.1,-.28,0,5.8,.94,3.8,0x625f5d);
    for(let i=0;i<9;i++){
      const x=i*.31-1.18,h=3.16+.43*Math.sin(i*.8);
      add(new T.CylinderGeometry(.24,.31,h,5).rotateZ(Math.cos(i*4)*.032),i%2?0x4a5351:0x393d3b,x,h*.49,-1.06);
    }
    for(let i=0;i<33;i++){
      const h=.14+.32*Math.sin(i*31.07)**2;
      add(new T.IcosahedronGeometry(h,0).rotateX(i),i%2?0x666762:0x4b4c4b,Math.cos(i*3)*2.27,.21,Math.sin(i)*1.35);
    }
    for(let j=0;j<4;j++){
      const points=[[-.86,.71,1.53],[-.43,.61-j*.055,1.75],[-.05+j*.045,.66,1.69],[.12+j*.04,.82,1.41]];
      add(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(v=>new T.Vector3(...v))),14,.039,6),j%2?cream:0xf6f4ed,0,0,0);
    }
    for(const [x,h,z] of [[2.41,1.5,1.09],[1.7,1.76,.594],[-.54,.76,1.44]])
      add(new T.DodecahedronGeometry(1).scale(.54,h*.64,.39).rotateZ(.193*x),0x43494a,x,h*.38,z);
  });
}

function milestone(group){
  // Slightly domed, chamfered granite marker at the road edge.
  const profile=new T.Shape();
  profile.moveTo(-.275,-.56);profile.lineTo(-.275,1.062);
  profile.quadraticCurveTo(-.274,1.145,-.187,1.145);
  profile.lineTo(.187,1.145);profile.quadraticCurveTo(.275,1.145,.275,1.062);
  profile.lineTo(.275,-.56);
  board(group,0,.683,.16,.513,.765,'#e4ded0','#922927',['109 国道','3000']);
  return model(({add,box})=>{
    add(new T.ExtrudeGeometry(profile,{depth:.286,bevelSize:.011,bevelThickness:.011,bevelSegments:3}),0xe9e2d2,0,0,-.143);
    box(0,-.058,0,.638,.19,.393,0x928779);
    for(let i=0;i<10;i++)add(new T.IcosahedronGeometry(.038+.032*Math.sin(i),0),stone,.41*Math.cos(i),.041,.28*Math.sin(i));
  });
}

// One atlas and draw call per facade. Each quadrilateral is an individual
// sign, inset in a 3D structure. Original texture credits travel in the pack.
function signage(group,url,panels){
  if(!url)return;
  const pos=[],uv=[],tri=[];
  for(const [x,y,z,w,h,corner] of panels){
    const i=pos.length/3;
    pos.push(x-w/2,y+h/2,z,x+w/2,y+h/2,z,x+w/2,y-h/2,z,x-w/2,y-h/2,z);
    for(let k=0;k<8;k+=2)uv.push(corner[k]/960,1-corner[k+1]/640);
    tri.push(i,i+2,i+1,i,i+3,i+2);
  }
  const face=new T.BufferGeometry();
  face.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  face.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  face.setIndex(tri);face.computeVertexNormals();
  const tex=new T.TextureLoader().load(url);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  const prints=new T.Mesh(face,new T.MeshStandardMaterial({map:tex,roughness:.8,color:new T.Color(1.43,1.43,1.43)}));
  prints.receiveShadow=true;group.add(prints);
}
function gate(group,check,url){
  if(check){
    signage(group,url,[
      [6.075,2.26,1.988,.55,3.48,[564,332,604,329,611,572,569,570]],
      [8.65,3.23,2.01,3.06,1.74,[651,327,844,307,854,441,657,443]],
      [-6.08,2.26,1.988,.55,3.48,[199,367,219,366,211,528,192,525]],
      [-5.95,5.55,1.991,1.08,.56,[206,261,234,253,235,281,205,286]]
    ]);
    if(!url)board(group,8.65,3.23,2.01,3.06,1.74,'#106650','#f1eee2',['珠 峰 保 护 区','切 进 山 检 查 站']);
    return model(({box})=>{
      for(const side of [-1,1]){
        box(side*7.88,3,0,5.6,8,3.9,0x373939);
        box(side*7.88,7.2,0,5.92,.49,4.13,red);
        box(side*7.88,7.51,0,6.19,.17,4.42,ink);
        box(side*7.88,6.28,0,5.69,.128,4.023,0xb9a78d);
        box(side*5.085,3.1,0,.02,6.6,3.87,cream);
        box(side*12.83,2.29,-.61,4.32,6.39,3.86,0x515556);
        box(side*12.83,5.65,-.61,4.75,.455,4.32,red);
        box(side*12.83,5.94,-.61,4.87,.162,4.54,ink);
      }
      box(0,7.48,0,12.1,2.16,3.9,0x383939);
      box(0,6.461,0,10.16,.14,3.918,cream);
      for(const side of [-1,1])for(let j=0;j<2;j++)box(0,8.47+j*.31,side*2,12.4+j*.52,.28,.76,j?ink:red);
      // Alternating half-bond masonry and recessed mortar. Keep the
      // central opening clear of road traffic in both route layouts.
      for(let j=0;j<30;j++)for(let i=-19;i<=19;i++){
        const x=i*.56+(j%2)*.28,y=j*.281+.139;
        if(Math.abs(x)<5.36&&y<6.56||Math.abs(x)>5.8&&y>6.84||Math.abs(x)>10.46)continue;
        const t=Math.sin(i*12.917+j*71.445);
        box(x,y,1.957,.536,.257,.034+.012*t,new T.Color(0x626766).multiplyScalar(1+t*.231));
      }
      for(const side of [-1,1]){
        box(0,6.609,side*1.989,10.32,.412,.128,cream);
        for(let j=0;j<3;j++){
          box(0,6.84+j*.19,side*2.1,10.57+j*.33,.123,.535+j*.16,0x683422);
          for(let i=-16;i<=16;i++)box(.32*i,6.78+j*.19,side*(2.19+j*.057),.117,.12,.44,i%2?0x9a5941:cream);
        }
      }
    });
  }
  const panels=[[0,7.24,.83,4.18,1.52,[437,324,569,324,569,375,437,375]]];
  for(const side of [-1,1]){
    const a=side<0?325:663,b=side<0?192:799;
    panels.push([5.41*side,4.51,.512,.658,4.95,[a,355,a+20,355,a+20,504,a,504]],
      [9.65*side,4.045,.512,.654,4.02,[b,386,b+20,386,b+20,504,b,504]],
      [7.54*side,5.93,.515,3.36,.67,[219,385,319,385,319,405,219,405]],
      [3.55*side,6.74,.754,2.86,.72,[351,355,434,355,434,376,351,376]]);
  }
  signage(group,url,panels);
  if(!url)board(group,0,7.24,.831,4.18,1.52,'#eed395','#93211c',['日土欢迎您']);
  return model(({box,add,oval})=>{
    const gold=0xe0af4d,earth=0x7d3224;
    const finial=(x,y,h)=>{
      add(new T.CylinderGeometry(.115,.247,h*.76,16),gold,x,y+h*.38,0);
      for(let j=0;j<4;j++)oval(x,y+h*(.19+.212*j),0,.29-j*.043,h*.09,.29-j*.043,gold);
      add(new T.ConeGeometry(.14,h*.274,12),gold,x,y+h*.863,0);
    };
    const roof=(x,y,w,rise)=>{
      const point=(u,z)=>new T.Vector3(w*u*.5,.94*(1-Math.abs(z))+.33*u**4,z);
      const beam=(pts,r,c)=>add(new T.TubeGeometry(new T.CatmullRomCurve3(pts),16,r,6),c,x,y,0);
      for(const s of [-1,1]){
        for(const z of [s,s*.21]){
          const rail=Array.from({length:13},(_,i)=>point(i/6-1,z));
          beam(rail,.109,earth);
          beam(rail.map(v=>v.clone().add(new T.Vector3(0,.089,.024*s))),.043,ochre);
        }
        for(let j=0,n=Math.ceil(w/.189);j<=n;j++){
          const a=2*j/n-1;
          add(new T.BoxGeometry(w/n+.012,.143,1.38).rotateX(.755*s),j%2?0x813220:0x913d2b,x+w*a/2,y+.426+.33*a**4,s*.5);
          add(new T.CylinderGeometry(.076,.085,1.445,6).rotateX(-.814*s),0xa24b32,x+w*a/2,y+.503+.33*a**4,.52*s);
        }
        beam([point(.77*s,.08),point(.97*s,.08).setY(1.18),point(s,.1).setY(1.43)],.114,earth);
      }
      box(x,y-.142,0,w*.774,.3,1.28,0x6a2d22);
      for(let j=-3;j<=3;j++)box(x+j*w*.107,y-.144,.665,.121,.087,.148,gold);
      if(rise)finial(x,y+.944,rise);
    };
    for(const k of [-1,1]){
      for(const x of [5.41,9.65]){
        const h=x<6?8.65:7.78;
        box(k*x,h/2,0,.91,h,.98,cream);
        box(k*x,4.04,.496,.649,4.02,.018,0x214580);
        box(k*x,.49,0,1.42,3.08,1.55,0xd8c99d);
        roof(k*x,h,2.65,x<6?1.1:1.08);
      }
      box(k*7.6,5.93,0,4.3,.83,.93,red);
      box(k*7.6,5.93,.48,3.29,.66,.05,0x213776);
      for(let j=-9;j<=9;j++)add(new T.CylinderGeometry(.102,.109,1.21,8).rotateX(-.815),earth,k*7.6+j*.187,6.74,.42);
      oval(k*7.6,7.51,0,.63,.267,.205,gold);
      oval(k*6.98,7.78,0,.13,.449,.135,gold,-k*.56);
      oval(k*6.79,8.07,0,.215,.116,.11,gold);
      for(const side of [-1,1])box(k*(7.6+side*.43),7.17,0,.104,.461,.124,gold);
    }
    box(0,7.15,0,10.8,1.53,1.45,red);
    for(let i=-28;i<=28;i++)add(new T.CylinderGeometry(.094,.103,.982,8).rotateX(-.643),earth,i*.18,7.61,.503);
    for(let j=-2;j<=2;j++)oval(j*.81,8.355,.711,.076,.076,.042,gold);
    box(0,6.74,.733,9.88,.81,.033,0x253872);
    box(0,7.24,.77,4.32,1.61,.101,0x862325);
    box(0,8.95,0,4.18,2.28,1.37,red);
    roof(0,8.89,7.54,0);roof(0,10.57,5.92,1.79);
    for(const k of [-1,1])finial(k*.86,11.42,1.43);
    // The 2012 photo is along Hebei Street, 252 m off G219. The street
    // stays a town detail, never a fictional gate across the highway.
    box(0,-.088,-8,18,.24,128,0x85827b);
    for(let j=-1;j<=1;j++){
      const h=4.5+.84*Math.cos(j*4);
      box(j*9,h*.5,-70,8.9,h,6,0xc1a995);
      box(j*9,h,-70,9.07,.28,6.45,j?0x9e5641:0x48556a);
      for(let v=-3;v<=3;v+=2)box(j*9+v,2.37,-66.961,1.41,1.51,.135,0x3d4e55);
    }
    for(const side of [-1,1]){
      box(side*8.3,.073,-8,1.45,.22,128,0xc1b9ae);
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
    const plaster=0xeae7d9;
    box(0,.149,0,3.35,1.82,3.1,plaster);
    box(0,1.065,0,4,.21,3.3,0xe9e4d6);
    for(let j=0;j<6;j++)box(0,1.224+j*.139,0,3.65-j*.405,.156,3.24-j*.332,j%2?plaster:0xebeae2);
    const bowl=[[.72,1.995],[.76,2.12],[.91,2.45],[1.026,2.765],[1.024,2.91],[.946,3.13],[.83,3.286],[.64,3.411],[.22,3.47],[0,3.47]];
    add(new T.LatheGeometry(bowl.map(v=>new T.Vector2(...v)),40),0xf1f0e8,0,0,0);
    add(new T.CylinderGeometry(.256,.301,.12,22),ochre,0,3.49,0);
    for(let j=0;j<13;j++){
      const r=.204-j*.012,y=3.608+j*.15;
      add(new T.CylinderGeometry(r-.014,r+.012,.171,16),0xb78019,0,y,0);
      add(new T.CylinderGeometry(r+.047,r+.036,.055,18),0x7f4e15,0,y-.045,0);
    }
    add(new T.ConeGeometry(.084,.29,14),0xd99e37,0,5.615,0);
    box(8.74,.87,-2.67,2.44,3.34,4.32,0x9e8267);
    box(6.2,.74,-2.67,.32,2.98,4.32,0x805c3e);
    box(7.012,.65,-4.61,1.57,3.23,.214,0x34261e);
    box(6.83,2.21,-2.67,1.72,.22,4.45,0x664531);
    box(8.724,2.646,-2.67,2.59,.214,4.52,0x45342a);
    for(let j=0;j<25;j++){
      const x=6.08+.155*j,h=x>7.48?2.48:2.117;
      add(new T.CylinderGeometry(.082,.092,1.38,7).rotateX(Math.PI/2),j%2?0x523622:0x80583c,x,h,-.93+.089*Math.cos(j*7.2));
      if(x>7.51)box(x,1.1,-.495,.109,2.37+.018*Math.cos(j),.032,j%2?0xb69d83:0x9c8467);
    }
    for(let j=0;j<205;j++){
      const along=j<112;
      add(new T.IcosahedronGeometry(.097+(j%5)*.044,0).rotateZ(j),j%2?0x887566:0x6b6b65,along?Math.sin(j*1.72)*3.06:2.3+.084*(j-112),.09+(j%4)*.084,along?Math.cos(j*1.72)*2.76:1.15+.5*Math.cos(j));
    }
    for(const x of [-4.6,0,4,7.9])box(x,.66,3,.073,2.6+.027*x*x,.073,0x5e4939);
    for(let layer=0;layer<2;layer++)for(let j=-12;j<=21;j++){
      const h=.929+.0016*j*j+.144*Math.sin(j*.47)+(layer?.285:0);
      const cloth=new T.BoxGeometry(.366,.437+.107*Math.sin(j*2.7),.016,4,4,1);
      const p=cloth.attributes.position;
      for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)+(.25-p.getY(i))*.165*Math.sin(p.getX(i)*19+j));
      cloth.computeVertexNormals();
      cloth.rotateX(.28*Math.cos(j)).rotateZ(.137*Math.sin(j));
      add(cloth,[0x708579,0xb39b78,0x875c4b,0x4b7264,cream][(j+20+layer)%5],j*.36,h,3-.24*layer);
      box(j*.36,h+.21,3-.24*layer,.39,.025,.035,0x524c3e);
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


// Roadside architecture is indicative. Node locations are from OSM, and
// proportions, natural materials and trim are inferred from field photos.
function fieldSite(group,id,name){
  const copper=0x9e5c32,coal=0x383936,brass=0xb5894b;
  const peak=id===8795758950,high=id===4805205826;
  const station=id===7296224590||id===7296224593;
  if(peak)board(group,0,3.23,.19,1.04,.44,'#231e1a','#eee0bf',['7782']);
  else if(station)board(group,0,3.51,3.86,4.9,.76,'#752f1d','#ffdb94',[name+'站']);
  else board(group,0,1.45,.159,3.2,.62,'#513f32','#f1e3c6',[name]);
  return model(({box,add,oval})=>{
    if(station){
      const chuma=id===7296224593;
      box(0,.76,0,13.6,6.8,7.6,chuma?0xd7d5c6:0xc8a15a);
      box(0,.13,0,14,1.81,8.2,0x736a5e);
      for(const u of [-4.8,-2.4,0,2.4,4.8]){
        box(u,1.94,3.83,1.53,u?1.26:2.4,.14,0x313b44);
        box(u,1.96,3.93,.066,1.33,.078,0x9e987e);
      }
      for(const sign of [-1,1]){
        add(new T.BoxGeometry(14.62,.22,4.46).rotateX(.24*sign),red,0,4.62,sign*2.1);
        box(0,4.05,sign*4.14,14.68,.24,.22,red);
      }
      for(let i=0;i<4;i++){
        const x=(i-1.5)*2.13;
        add(new T.BoxGeometry(2,2.56,.13).rotateX(-.51),0x264056,x,2.22,8);
        box(x,.09,7.85,.11,3.85,.13,ink);
      }
      // Lattice antenna with three service platforms behind the station.
      for(let i=0;i<7;i++){
        const w=1.92-i*.19;
        for(const k of [-1,1]){
          box(5+k*w*.5,1.6+i*3.15,-4.3,.137,3.47,.153,ink);
          add(new T.BoxGeometry(.098,Math.hypot(3.15,w),.1).rotateZ(k*Math.atan(w/3.15)),ink,5,1.61+i*3.15,-4.3);
        }
        box(5,i*3.15,-4.3,w+.56,.12,.98,ink);
      }
      return;
    }
    const w=peak?7.4:high?15:10;
    box(0,-.83,0,w,2.02,6.05,0x716252);
    box(0,.165,0,w+.14,.23,6.2,0xb5a386);
    const timber=peak?0x635244:0x74513b;
    for(const sign of [-1,1]){
      for(let j=-2;j<=2;j++)box(sign*w*.485,.81,j*1.4,.118,1.25,.12,timber);
      for(const h of [.66,1.25])box(sign*w*.485,h,0,.122,.116,5.86,timber);
      box(sign*w*.23,1.26,-2.8,w*.52,.13,.12,timber);
    }
    for(let j=-3;j<=3;j++)box(j*w*.15,.78,-2.8,.12,1.21,.12,timber);
    if(peak){
      // Tapered dry-stone base, wrapped cloth and a forged two-horn marker.
      for(let j=0;j<9;j++){
        const radius=.985-j*.072;
        add(new T.CylinderGeometry(radius*.93,radius,.236,8).rotateY(.89*j),[stone,0x8e795a,0xb5a684,0x786d60][j%4],.058*Math.sin(7*j),.37+.202*j,0);
      }
      box(0,2.79,0,.22,1.8,.22,coal);
      box(0,3.23,0,1.12,.49,.35,coal);
      for(const k of [-1,1]){
        const pts=[[.09,3.61],[.46,3.61],[.82,3.84],[.872,4.08],[.68,4.33]];
        for(let i=1;i<pts.length;i++){
          const dx=k*(pts[i][0]-pts[i-1][0]),dy=pts[i][1]-pts[i-1][1];
          const r=(j)=>.152-.034*j;
          add(new T.CylinderGeometry(r(i),r(i-1),Math.hypot(dx,dy)+.064,12).rotateZ(-Math.atan2(dx,dy)),0x25221d,k*pts[i-1][0]+dx*.5,pts[i-1][1]+dy*.5,0);
        }
        for(let i=0;i<3;i++)add(new T.BoxGeometry(.113,1.06,.095).rotateZ(k*(.19+.06*i)),
          [cream,0xdbb261,0xe1e2d7][i],k*(.123+.1*i),2.09,.12);
      }
      oval(0,3.62,0,.34,.22,.22,coal);
      box(-.41,2.83,0,.056,.44,.055,coal);
      add(new T.CylinderGeometry(.11,.206,.32,14),brass,-.41,2.55,0);
      for(let i=0;i<15;i++)box(0,2.09+i*.056,0,.398,.064,.402,i%6?cream:copper);
    }else{
      box(0,1.45,0,3.28,.71,.28,timber);
      for(const k of [-1,1]){
        box(k*1.28,.87,0,.15,1.52,.19,timber);
        box(k*w*.31,.76,-1.36,.41,1.17,.36,coal);
        add(new T.CylinderGeometry(.15,.194,.67,12).rotateX(1.41),0x717674,k*w*.31,1.36,-1.34);
      }
    }
  });
}

function siteGeometry(parent,mesh,material){
  const body=new T.Mesh(mesh,material);
  body.castShadow=body.receiveShadow=true;
  parent.add(body);
}

function span(parent,start,end,mat,id){
  const chumar=id===311151581;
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
    if(Math.round((s-start)/4.8)%4===2){
      add(a.x,y(s)-1.11,a.z,8.7,.46,1.38,a.a,0,0x8d8274);
      for(const sign of [-1,1]){
        const foot=path.point((s+t)/2,sign*2.82);
        const floor=path.height(foot.x,foot.z,true)-.93;
        const top=y(s)-1.03;
        if(top>floor)add(foot.x,(top+floor)/2,foot.z,1.35,top-floor,1.14,a.a,0,0x91867b);
      }
    }
    for(const d of [-4.46,4.46]){
      const p=path.point((s+t)/2,d),b=path.point(s,d);
      add(b.x,y(s)+.31,b.z,.24,1.46,.24,v.a,0,chumar?0xb03926:0xd1caba);
      add(p.x,y(s)+dy/2+.74,p.z,.2,.23,l+.25,a.a,tilt,chumar?0xbd4028:0xb4bfbe);
      add(p.x,y(s)+dy/2+.19,p.z,.37,.46,l+.25,a.a,tilt,chumar?0x8d3829:0xaba596);
    }
  }
  if(chumar){
    const p=path.point(start-7,5.26);
    add(p.x,roadY(start-7)+1.85,p.z,.113,4.68,.134,p.a,0,ink);
    const placard=new T.Group();placard.position.set(p.x,roadY(start-7),p.z);
    placard.rotation.y=-p.a;parent.add(placard);
    board(placard,-.5,3.62,.124,2.74,.732,'#144682','#ffffff',['楚玛尔河桥']);
  }
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),mat,items.length);
  items.forEach(([m,c],i)=>{mesh.setMatrixAt(i,m);mesh.setColorAt(i,c)});
  mesh.castShadow=mesh.receiveShadow=true;parent.add(mesh);
}

export function rangeLandmarks(scene,assets,land){
  if(!route.sheet?.ranges)return null;
  const items=[],walking=[],obstacles=[];
  const mat=new T.MeshStandardMaterial({roughness:.91,vertexColors:true});
  // World-space grain survives merging and avoids UV seams on the curved
  // plaster, timber and stone. Only these static opaque batches use it.
  mat.onBeforeCompile=shader=>{
    shader.uniforms.localRock={value:land.rock};
    shader.vertexShader='varying vec3 vLocal;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n vLocal=position;');
    shader.fragmentShader='varying vec3 vLocal;uniform sampler2D localRock;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 wt=abs(normalize(cross(dFdx(vLocal),dFdy(vLocal))));
      wt=wt*wt;
      float grain=dot(wt,vec3(texture2D(localRock,vLocal.zy*.43).r,
        texture2D(localRock,vLocal.xz*.43).r,texture2D(localRock,vLocal.xy*.43).r));
      diffuseColor.rgb*=clamp(.786+grain*1.24,.72,1.34)*mix(.7,1.,smoothstep(-.43,.54,vLocal.y));
    `);
  };
  function group(name,s,end=s,radius=580){
    const node=new T.Group();node.name=name;node.visible=false;scene.add(node);
    items.push({node,s,end,radius});return node;
  }
  const solid=new T.MeshStandardMaterial({roughness:.94});
  for(const w of route.sheet.ranges.ways){
    if(w.kind==='road')continue;
    const s=route.station(w.start),t=route.station(w.end);
    const item=group((w.kind==='bridge'?'桥面 · ':'隧道 · ')+w.id,s,t,720);
    if(w.kind==='bridge')span(item,s,t,solid,w.id);
    else vault(item,s,t,w.name==='新藏公路'?'新藏公路隧道':w.name,land.rock);
  }
  for(const [id,name,...tag] of corridor[sector].sites){
    const ref=corridorAnchor(tag),s=ref.s;
    const hut=id===7296224590||id===7296224593;
    let p=ref,road=path.point(s),side=Math.sign((p.x-road.x)*Math.cos(road.a)+(p.z-road.z)*Math.sin(road.a))||1;
    // Avoid the nearby pass inscription and its lens, and both adjacent
    // arms of a switchback in the smoothed or condensed road.
    if(id===8795758950)p=path.point(s-11,13.5);
    if(id===4805205826)side=-1 ;
    if(!hut){
      const ok=q=>{
        const n=path.nearest(q.x,q.z);
        return !n||n.distance>=10&&Math.abs(n.d-spurOffset(n.s))>10;
      };
      if(!ok(p))p=[14,18,22,26].map(d=>path.point(s,d*side)).find(ok);
      if(!p)continue;
    }
    const h=path.height(p.x,p.z);
    const node=group(hut?'青藏铁路 · '+name+'站':name,s,s,hut?780:470);
    node.userData.osm=id;node.userData.station=s;
    node.position.set(p.x,h,p.z);node.rotation.y=-road.a-side*Math.PI/2+.32*side;
    siteGeometry(node,fieldSite(node,id,name),mat);
    const near=path.nearest(p.x,p.z);
    if(near)obstacles.push({x:near.d,z:-near.s,r:hut?5.83:3.11});
  }
  for(const key of Object.keys(landmarkPose[sector]??{})){
    const p=sitePosition(sector,+key,route),{s,d}=p,node=group(p.name,s,s,940);
    node.position.set(p.x,d?path.height(p.x,p.z):roadY(s),p.z);
    node.rotation.y=-p.yaw;
    node.userData.referenceId=+key;
    const url=assets['range-'+key+'.jpg'];
    const geo=key==='152958641'?reserve(node,url):key==='59619785'?passStone(node,url):
      key==='144956615'?hor():key==='152533828'?milestone(node):gate(node,key==='54469968',url);
    const body=new T.Mesh(geo,mat);body.castShadow=body.receiveShadow=true;node.add(body);
    if(d){
      const slot=path.nearest(p.x,p.z);
      obstacles.push({x:slot?.d??d,z:-(slot?.s??s),r:key==='85457514'?10:key==='152533828'?.29:1.9});
    }
    else for(const side of [-1,1])obstacles.push({x:6.75*side,z:-s,r:1.71});
  }
  return {obstacles,walking,update(dt,s){for(const it of items)it.node.visible=s>=it.s-it.radius&&s<=it.end+it.radius}};
}
