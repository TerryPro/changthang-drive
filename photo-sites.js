// Additional survey points, from the same OpenStreetMap extracts as corridor.js.
// Columns: OSM node, original station (nearest 25 m sample), east, south, model.
// A node fixes a place, not a building outline or the camera used by a visitor.
import * as T from 'three';
import {route,sector,path,spurOffset,belowWater} from './route.js';
import {model} from './plateau.js';
import {corridorAnchor} from './corridor.js';

const points={
  g109:[
    [10177785071,49575,-17242.1,7728.4,'高原道班'],
    [10177785072,47350,-15024.4,7489.3,'七十二道班'],
    [9283891522,59575,-24611.7,12751.3,'五道梁']
  ],
  g318:[[8795758949,4000,-5814.2,9485.3,'色季拉山口停车场']],
  g219:[[13300820433,22800,492.8,-430,'班公湖'],[8920541593,22825,501.4,-397.5,'湖畔停车区']],
  kailash:[[12904042323,2325,-16957.4,-10815.1,'转山服务接待中心']],
  everest:[[5058766835,39925,-2679.4,5087.2,'云加村']],
  namco:[[765657153,30775,4964.3,-5234.8,'纳木湖镇']]
};
const cream=0xebdebf,plaster=0xe0d6c3,brick=0x793625,trim=0x553a30,glass=0x2e464d,iron=0x737e81;
function lettering(parent,w,h,y,z,text,bg,fg){
  const c=document.createElement('canvas');
  c.width=1024;c.height=Math.round(1024*h/w);
  const ctx=c.getContext('2d');
  ctx.fillStyle=bg;ctx.fillRect(0,0,c.width,c.height);
  ctx.strokeStyle=fg;ctx.lineWidth=6;ctx.strokeRect(9,9,1006,c.height-18);
  ctx.fillStyle=fg;ctx.font='bold '+Math.floor(c.height*.63)+'px Microsoft YaHei, sans-serif';
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,512,c.height*.52,966);
  const map=new T.CanvasTexture(c);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map,roughness:.79}));
  m.position.set(0,y,z);parent.add(m);
}
function wing({box,add},x,y,z,w,d,style){
  const low=style==='shed',roof=low?3.18:4.1;
  const frames=low?iron:brick;
  const put=(u,h,v,...a)=>box(x+u,y+h,z+v,...a);
  put(0,roof/2-1,0,w,roof+2,d,style==='pass'?0xb47354:style==='quay'?0x935734:plaster);
  put(0,-.42,0,w+.12,1.68,d+.15,0x706c63);
  put(0,roof-.18,0,w+.16,.29,d+.18,frames);
  put(0,roof+.03,0,w+.5,.17,d+.48,low?0x55737d:trim);
  const n=Math.floor(w/2.22)|1;
  for(let i=0;i<n;i++){
    const dx=w*((i+.5)/n-.5),door=i===(n-1)/2;
    put(dx,door?1.14:1.78,d/2,1.52,door?2.69:1.62,.18,frames);
    put(dx,door?1.14:1.78,d/2+.11,1.3,door?2.4:1.46,.085,glass);
    put(dx,door?1.14:1.78,d/2+.17,.063,door?2.4:1.46,.043,iron);
    put(dx,2.06,d/2+.17,1.32,.076,.044,iron);
    put(dx,2.64,d/2+.083,1.79,.13,.43,low?plaster:trim);
  }
  if(style==='pass'||style==='quay')for(const sign of [-1,1]){
    add(new T.BoxGeometry(w+.67,.23,d*.56+.18).rotateX(sign*.32),0x4f5558,x,y+roof+.75,z+sign*d*.25);
  }
}
function stone({add,box,oval}){
  // Aspect and tapered silhouette from the two views of the marker.
  const outline=new T.Shape([[-.79,-.16],[-.78,.4],[-.87,1.29],[-.91,1.98],
    [-.74,2.24],[-.46,2.54],[-.32,2.63],[.07,2.71],[.42,2.55],[.55,2.26],
    [.59,1.99],[.7,1.55],[.72,1.04],[.79,.4],[.86,-.13]].map(([x,y])=>new T.Vector2(x,y)));
  const rock=new T.ExtrudeGeometry(outline,{depth:.92,bevelSize:.068,bevelThickness:.064,bevelSegments:2});
  add(rock,0xb5a48d,0,.15,-.46);
  box(0,-.18,0,2.31,.66,1.53,0x825d56);
  for(let i=0;i<26;i++){
    const a=i*2.4;
    oval(1.07*Math.cos(a),.093+.037*Math.sin(i),.69*Math.sin(a),.079,.085,.116,i%2?0x80786d:0x937967);
  }
  box(0,-.65,-4.45,19,1.49,4.35,0x965c4c);
  for(let i=-6;i<=6;i++){
    box(i*1.53,.47,-3.15,.097,1.44,.097,brick);
    if(i<6)for(let j=1;j<=5;j++)box((i+j/6)*1.53,.57,-3.15,.037,.97,.039,brick);
  }
  for(const h of [.18,1.09])box(0,h,-3.15,18.5,.097,.105,brick);
  for(const x of [-5,5]){
    for(const dx of [-.83,.83])box(x+dx,.32,-4.76,.084,.47,.6,iron);
    for(let j=0;j<4;j++)box(x,.569,-4.96+j*.121,2.1,.07,.109,0xc18c46);
    for(let j=0;j<3;j++)box(x,.68+j*.133,-5.08,2.1,.117,.063,0xb58242);
  }
}
function engraving(parent){
  const canvas=document.createElement('canvas');canvas.width=384;canvas.height=896;
  const g=canvas.getContext('2d');
  g.textAlign='center';g.textBaseline='middle';
  g.font='bold 266px KaiTi, STKaiti, SimSun, serif';
  for(const [i,ch] of [...'班公湖'].entries()){
    g.fillStyle='#713831';g.fillText(ch,190,150+294*i);
    g.fillStyle='#ad1512';g.fillText(ch,194,156+294*i);
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const mesh=new T.Mesh(new T.PlaneGeometry(.69,1.61),new T.MeshStandardMaterial({map,alphaTest:.37,roughness:.93}));
  mesh.position.set(-.04,1.36,.532);parent.add(mesh);
}
function village(group){
  const height=(x,z)=>{
    const p=group.localToWorld(new T.Vector3(x,0,z));
    return path.height(p.x,p.z)-group.position.y;
  };
  // The map identifies the village, not a survey of its individual lots.
  // Fit each foundation to the uphill corner and step roofs down the valley.
  return model(({box})=>{
    let lot=0;
    for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
      const k=lot++,x=i*23+Math.sin(j*5+i)*5,z=j*19+Math.cos(i+2*j)*4;
      const w=9+(k*13)%7,d=6+k%4;
      const corners=[-1,1].flatMap(a=>[-1,1].map(b=>height(x+a*w/2,z+b*d/2)));
      const low=Math.min(...corners)-2,high=Math.max(...corners);
      if(high-low>6.8||k%8===3)continue;
      const roof=high+(k%5===1?5.7:2.8);
      box(x,(roof+low)/2,z,w,roof-low,d,[0xb0a38a,0xddd6bf,0xeee5ce,0xb39f86][k%4]);
      box(x,roof-.34,z,w+.22,.31,d+.22,0x552e23);
      box(x,roof,z,w+.59,.38,d+.57,0x827564);
      box(x+w*.23,roof+.61,z-1,1,1,.83,0x937e64);
      for(const a of [-1,1]){
        box(x+a*w*.47,roof+.24,z,.3,.39,d,0xb7a188);
        for(let u=-2;u<=2;u++){
          const left=x+w*u*.19;
          box(left,roof-1.45,z+a*d/2,1.13,1.26,.21,glass);
          box(left,roof-.81,z+a*d/2,1.43,.23,.33,brick);
        }
      }
      if(k%3===0)box(x-1.18,roof+.95,z+1,4.15,1.67,d*.42,0xc8b996);
      box(x,high+.79,z+d/2,1.5,2.23,.22,0x483828);
      box(x,high+.4,z+d/2+5,w,.95,.5,0x948569);
    }
  });
}
export function createPhotoSites(scene,rock){
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:.89});
  // Stone grain and mortar at consistent physical scale on exposed faces.
  mat.onBeforeCompile=shader=>{
    shader.uniforms.siteStone={value:rock};
    shader.vertexShader='varying vec3 siteP;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\nsiteP=position;');
    shader.fragmentShader='uniform sampler2D siteStone;varying vec3 siteP;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      vec3 axis=abs(normalize(cross(dFdx(siteP),dFdy(siteP))));
      vec2 st=axis.y>.64?siteP.xz:vec2(siteP.x+.74*siteP.z,siteP.y);
      float dust=texture2D(siteStone,st*.34).r;
      float chips=texture2D(siteStone,st*1.74).g;
      float grain=clamp(.67+1.45*dust+.51*chips,.52,1.46);
      float base=smoothstep(.02,.61,siteP.y-.12*dust);
      vec2 seams=vec2(st.x*2.8,st.y*6.8);
      seams.x+=floor(seams.y)*.5;
      vec2 pix=fwidth(seams);
      vec2 grout=1.-smoothstep(vec2(.02),vec2(.074)+pix,abs(fract(seams)-.5));
      float joint=max(grout.x,grout.y)*(1.-smoothstep(.23,.72,max(pix.x,pix.y)));
      float fired=${sector!=='g219'?'(1.-step(.5,axis.y))*smoothstep(.16,.36,diffuseColor.r)':'0.'};
      ${sector==='g219'?`if(abs(siteP.x)<1.1&&abs(siteP.z)<.64){
        float pebble=texture2D(siteStone,siteP.xy*3.4).r;
        grain*=clamp(.48+.92*dust+1.97*pebble,.39,1.49);
      }`:''}
      diffuseColor.rgb*=mix(1.,grain,.62+.23*fired)*mix(.59,1.,base)*(1.-.19*joint*fired);
    `);
  };
  const group=new T.Group();group.name='沿途实拍校准';scene.add(group);
  const objects=[],obstacles=[];
  function place(p,name,rotation,r,reach=710){
    const near=path.nearest(p.x,p.z);
    if(near&&(near.distance<r+6||Math.abs(near.d-spurOffset(near.s))<r+6))return;
    const y=path.height(p.x,p.z);
    if(!Number.isFinite(y)||belowWater(p.x,p.z,y,.1))return;
    const obj=new T.Group();obj.name=name;
    obj.position.set(p.x,y,p.z);obj.rotation.y=rotation;
    obj.userData={station:p.s,radius:r,reach};group.add(obj);objects.push(obj);
    if(near&&near.distance<42)obstacles.push({x:near.d,z:-near.s,r});
    return obj;
  }
  function finish(obj,geo){
    const mesh=new T.Mesh(geo,mat);mesh.receiveShadow=true;mesh.castShadow=true;
    obj.add(mesh);
  }
  for(const [id,m,x,z,name] of points[sector]??[]){
    const p=corridorAnchor([m,x,z]),road=path.point(p.s);
    const villageSite=sector==='everest';
    const radius=villageSite?139:name==='班公湖'?12:sector==='namco'?4:10;
    const obj=place(p,name,sector==='namco'?-road.a:Math.atan2(road.x-p.x,road.z-p.z),radius,villageSite?1640:870);
    if(!obj)continue;
    obj.userData.mapNode=id;
    if(villageSite){finish(obj,village(obj));continue}
    if(name==='班公湖')engraving(obj);
    const service=sector==='kailash',town=sector==='namco',post=sector==='g109',pass=sector==='g318';
    if(post||service)lettering(obj,service?8:6,.88,service?3.99:4.35,3.72,name,service?'#803f2e':'#efe5d2',service?'#f1d598':'#9a332b');
    if(town)lettering(obj,3.1,1.11,2.22,.078,name,'#245081','#f3f5ef');
    finish(obj,model(b=>{
      const {box,add}=b;
      if(name==='班公湖'){stone(b);return}
      if(town){
        box(0,2.22,0,3.15,1.16,.13,iron);
        for(const k of [-1,1])box(k,1,0,.11,3,.11,iron);return;
      }
      const quay=sector==='g219';
      const rise=quay?.46:.49;
      // A common sill prevents the terrain poking through doors on sloping lots.
      box(0,-.85,.44,quay?11:18,2.46,quay?8:9,0x807e73);
      if(quay){
        wing(b,0,rise,0,8,5,'quay');
        for(let j=0;j<10;j++)box(0,.59+j*.287,2.542,8.05,.047,.058,0x553121);
        for(let i=-3;i<=3;i++)if(Math.abs(i)>1)box(2*i,.36,5,.24,1.76,.24,0xb89462);
      }else wing(b,0,rise,0,pass?15:16,7,pass?'pass':post?'shed':'hall');
      const w=quay?4:8;
      const d=quay?2.5:3.5;
      for(let i=-1;i<=1;i++)box(0,.23-i*.17,d+2.13+i*.54,4.33,.46,.61,0xaba392);
      for(const sign of [-1,1]){
        const end=sign*(pass?7.5:w);
        // Gable windows, gutters and projecting end walls.
        for(const z of [-1.5,1.5]){
          box(end,2.16,z,.13,1.37,1.22,glass);
          box(end,2.91,z,.26,.15,1.53,trim);
          box(end,2.17,z,.18,1.37,.065,iron);
        }
        box(end,2.21,d,.31,4.34,.42,quay?trim:brick);
        box(end*.93,1.74,d+.19,.081,3.87,.083,iron);
        if(pass){
          for(let j=0;j<11;j++)box(end,4.63+j*.1,0,.15,.115,7-.59*j,0x93553b);
          box(end,.25,5,.24,2.01,.24,0x98948c);
        }
      }
      if(pass||service||post){
        for(let j=-3;j<=3;j++){
          const x=j*(pass?15:16)/7;
          box(x,1.39,3.696,1.74,.105,.24,0x755d51);
          if(!j)continue;
          box(x,2.37,3.693,1.29,.049,.068,cream);
          box(x,2.31,3.679,.065,1.51,.074,cream);
        }
      }
      if(pass){
        // Snow shed apron with a low curb and inset parking bay ends.
        box(0,-.92,7.57,17.4,2.06,6.76,0x646466);
        add(new T.BoxGeometry(13,.16,2.4).rotateX(.35),0x646466,0,-.367,12.03);
        for(let i=-3;i<=3;i++)box(i*2.63,.124,8.31,.094,.018,4.48,0xe4ddbd);
        for(let j=0;j<27;j++)for(const sign of [-1,1])
          add(new T.BoxGeometry(.036,.025,4.11).rotateX(sign*.32),0x60676d,j*.57-7.4,5.44,sign*1.75);
        box(0,6.01,0,15.72,.14,.25,0x434b50);
      }
      if(post){
        for(const k of [-1,1])box(k*2,4.06,3.54,.1,1.58,.1,iron);
        box(0,4.35,3.58,6.04,.92,.18,iron);
        box(-7,4.7,-2.9,.16,7.8,.16,iron);
        for(let j=0;j<5;j++)box(-6.94,7+j*.3,-2.9,.8,.053,.06,iron);
      }
      if(service||pass){
        for(const sign of [-1,1])box(sign*2.15,1.73,4.44,.23,3.8,.28,trim);
        box(0,3.46,4.01,5.55,.23,1.66,trim);

      }
    }));
  }
  // The photo fixes a destination, not the position of the historic sign.
  // A separate direction board is kept off the driving surface.
  if(sector==='everest'){
    const s=route.station(39400)+21;
    for(const d of [7.6,8.7,-7.6,-8.7]){
      const p={...path.point(s,d),s};
      const sign=place(p,'云加村方向牌',-p.a,1.37,340);
      if(!sign)continue;
      lettering(sign,2.34,.94,2.53,.065,'云加村方向','#153d79','#e3ebed');
      lettering(sign,2.34,.47,1.84,.065,'YUNGYA HAMLET','#153d79','#e3ebed');
      finish(sign,model(({box})=>{
        box(0,1,0,.111,4.3,.114,iron);
        box(0,2.31,0,2.39,1.44,.119,0x585d64);
      }));break;
    }
  }
  return {objects,obstacles,update(s){
    for(const item of objects)item.visible=Math.abs(item.userData.station-s)<item.userData.reach;
  }};
}
