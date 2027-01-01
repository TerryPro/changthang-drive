// True north is up. The image and all linework share the same WGS84 bounds.
// The vehicle follows distance along the reference polyline, never a screen axis.
import atlas from './data/atlas.json' with { type:'json' };
import {route,LENGTH,lineup,stages,stageAt} from './route.js';

const W=1800,H=1440;
const id=route.id+(route.geo?'-geo':'');
const sheet=route.sheet??atlas[id],{trace,bounds,width}=sheet;
export const imageName=(route.path?'expedition-':'north-')+id+'.webp';
export const mapName=({scenic:'精华驾驶',original:'原长驾驶',highlights:'精华路线',classic:'经典原创',geo:'地理改编'})[lineup]+' · '+route.title;
export const areaName=sheet.desc;
const dark='#10252e',ivory='#fff9eb',gold='#ffb552',mint='#71ffce';
const font='"Microsoft YaHei UI","Microsoft YaHei","PingFang SC",system-ui,sans-serif';
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const lerp=(a,b,t)=>a+(b-a)*t;
const atDistance=(a,b,m)=>{
  const t=clamp((m-a[2])/Math.max(.001,b[2]-a[2]),0,1);
  return [lerp(a[0],b[0],t),lerp(a[1],b[1],t),m];
};
export function referencePoint(m){
  let a=0,b=trace.length-1;
  while(b-a>1){const mid=(a+b)>>1;if(trace[mid][2]<m)a=mid;else b=mid;}
  return atDistance(trace[a],trace[b],m);
}
export function coordinates([x,y],digits=4){
  return lerp(bounds[3],bounds[1],y/H).toFixed(digits)+'°N　'+lerp(bounds[0],bounds[2],x/W).toFixed(digits)+'°E';
}
function gameS(m){
  let l=0,r=LENGTH;
  for(let i=0;i<23;i++){
    const mid=(l+r)*.5;
    if(route.distanceAt(mid)<m)l=mid;else r=mid;
  }
  return (l+r)*.5;
}
export function nearest(x,y){
  let best=Infinity,p;
  for(let i=1;i<trace.length;i++){
    const a=trace[i-1],b=trace[i],dx=b[0]-a[0],dy=b[1]-a[1];
    const t=clamp(((x-a[0])*dx+(y-a[1])*dy)/Math.max(.0001,dx*dx+dy*dy),0,1);
    const q=[a[0]+dx*t,a[1]+dy*t,lerp(a[2],b[2],t)];
    const d=(x-q[0])**2+(y-q[1])**2;
    if(d<best){p=q;best=d;}
  }
  return {point:p,error:Math.sqrt(best),s:gameS(p[2])};
}
function box(c,x,y,w,h,r,color){
  c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
}
function circle(c,x,y,r,fill){
  c.fillStyle=fill;c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fill();
}
function text(c,str,x,y,size,color=ivory,align='left',weight=600,stroke=false){
  c.font=weight+' '+size+'px '+font;c.textAlign=align;c.textBaseline='middle';
  if(stroke){c.lineWidth=6;c.lineJoin='round';c.strokeStyle='#10232ad4';c.strokeText(str,x,y);}
  c.fillStyle=color;c.fillText(str,x,y);
}
function stroke(c,points,color,thickness,dash=[]){
  c.lineCap=c.lineJoin='round';c.strokeStyle=color;c.lineWidth=thickness;
  c.beginPath();c.setLineDash(dash);
  for(const [x,y] of points)c.lineTo(x,y);
  c.stroke();c.setLineDash([]);
}
function furniture(c){
  // Tick labels are geographic coordinates, not game kilometres.
  for(let j=1;j<5;j++){
    const x=j*W/5,y=j*H/5;
    const lon=lerp(bounds[0],bounds[2],j/5),lat=lerp(bounds[3],bounds[1],j/5);
    stroke(c,[[x,0],[x,H]],'#ffffff35',1.5,[5,11]);
    stroke(c,[[0,y],[W,y]],'#ffffff35',1.5,[5,11]);
    text(c,lon.toFixed(3)+'°E',x,27,21,'#f9efdf','center',500,true);
    text(c,lat.toFixed(3)+'°N',20,y,21,'#f9efdf','left',500,true);
  }
  // Four true cardinal points and a metric scale sized at map centre.
  c.save();c.translate(W-136,136);
  circle(c,0,0,109,'#0c222dda');circle(c,0,0,68,'#173742');
  for(let i=0;i<32;i++){
    const u=Math.sin(i*Math.PI/16),v=Math.cos(i*Math.PI/16),r=i%4?62:54;
    stroke(c,[[u*r,v*r],[u*66,v*66]],'#c1d7cd',i%4?1.5:3);
  }
  for(const [s,x,y] of [['北',0,-88],['东',86,0],['南',0,87],['西',-86,0]])
    text(c,s,x,y,27,s==='北'?gold:ivory,'center',700);
  for(const [d,color] of [[-1,'#fff6d8'],[1,'#ff6841']]){
    c.fillStyle=color;c.beginPath();c.moveTo(-17,0);c.lineTo(0,-d*55);c.lineTo(17,0);c.closePath();c.fill();
  }
  circle(c,0,0,7,dark);c.restore();
  const m=[100,200,500,1000,2000,5000,10000].filter(n=>n<width*.21).pop();
  const len=W*m/width;
  c.save();c.translate(33,H-40);
  box(c,-12,-49,len+38,72,10,'#0b222bda');
  for(let i=0;i<4;i++)box(c,6+i*len/4,-3,len/4,9,0,i%2?gold:ivory);
  for(let i=0;i<3;i++){
    const x=6+i*len/2;
    stroke(c,[[x,-9],[x,8]],ivory,2);
    text(c,i===0?'0':(m*i/2000)+(i===2?' km':''),x,-24,22,ivory,i===0?'left':i===2?'right':'center',600);
  }
  c.restore();
}
function basemap(c,image,roads,full=true){
  c.drawImage(image,0,0,W,H);
  const gradient=c.createLinearGradient(0,0,0,H);
  gradient.addColorStop(0,'#05172272');gradient.addColorStop(.14,'#0e233126');gradient.addColorStop(.87,'#0e23311a');gradient.addColorStop(1,'#021b2d77');
  c.fillStyle=gradient;c.fillRect(0,0,W,H);
  if(roads)for(const [kind,,p] of sheet.features){
    if(kind==='river')stroke(c,p,'#80cedebe',2.2);
    if(kind==='rail'){
      stroke(c,p,'#142b30ce',5);stroke(c,p,'#eae6d2e6',2.8,[9,8]);
    }
    if(kind==='minor')stroke(c,p,'#fff4d9a8',1.75);
    if(kind==='major'){
      stroke(c,p,'#382a22aa',6);stroke(c,p,'#ffe5aaa8',3.45);
    }
  }
  if(full)furniture(c);
}
function badge(c,point,str,col){
  const [x,y]=point;
  c.save();
  c.shadowColor='#06192266';c.shadowBlur=8;c.shadowOffsetY=4;
  circle(c,x,y,26,dark);circle(c,x,y,22,col);c.restore();
  text(c,str,x,y,27,dark,'center',800);
}
function names(c){
  // Reserve the road and map furniture before placing bilingual data labels.
  const occupied=[[W-264,0,W,262],[0,H-116,440,H],[0,0,W,61],[0,H-80,W,H]];
  const free=rect=>{
    const [x,y,b,r]=rect;
    if(x<25||b>W-25||occupied.some(([l,t,h,k])=>x<h&&b>l&&y<k&&r>t))return false;
    return !trace.some(p=>p[0]>x-30&&p[0]<b+30&&p[1]>y-30&&p[1]<r+30);
  };
  const seen=new Set();
  for(const [name,kind,x,y] of sheet.labels){
    if(seen.has(name)||seen.size>=17)continue;
    const blue=kind==='water',important=blue||['town','city','saddle'].includes(kind);
    const size=important?34:27;
    c.font='600 '+size+'px '+font;
    const half=c.measureText(name).width*.5+8;
    for(const [dx,dy] of [[0,-40],[0,40],[half+26,0],[-half-26,0],[-half,61],[half,-61],[0,94],[0,-94],[half+66,55],[-half-66,-55]]){
      const tx=x+dx,ty=y+dy,rect=[tx-half-9,ty-23,tx+half+9,ty+23];
      if(!free(rect))continue;
      const color=blue?'#a6f1ff':important?'#ffeaad':ivory;
      if(!blue){
        stroke(c,[[x,y],[tx,ty]],'#f5efd4af',2);
        circle(c,x,y,8,dark);circle(c,x,y,5,color);
      }
      text(c,name,tx,ty,size,color,'center',650,true);
      seen.add(name);occupied.push(rect);break;
    }
  }
  for(const [kind,ref,p] of sheet.features){
    if(kind!=='major'||!ref||seen.has(ref))continue;
    const [x,y]=p[p.length>>1],rect=[x-62,y-27,x+62,y+27];
    if(!free(rect))continue;
    box(c,x-47,y-20,94,40,7,'#fff3db');
    box(c,x-44,y-17,88,34,6,ref[0]==='G'?'#a2442e':'#2c6648');
    text(c,ref,x,y,23,ivory,'center');occupied.push(rect);seen.add(ref);
  }
}
function routeLayer(c,journal,s,pick){
  const fine=id==='everest';
  stroke(c,trace,'#112930df',fine?9:16);
  stroke(c,trace,'#fff8e7',fine?6.8:11);
  stroke(c,trace,'#ee6e24',fine?4.3:7);
  if(journal){
    // Preserve each previously driven span, even after resuming or jumping.
    const bits=journal.coverage;
    for(let i=0;i<bits.length;){
      if(!bits[i]){i++;continue;}
      const lo=i*(route.total??20000)/bits.length;
      while(bits[i])i++;
      const hi=i*(route.total??20000)/bits.length;
      const segment=[referencePoint(lo),...trace.filter(q=>q[2]>lo&&q[2]<hi),referencePoint(hi)];
      stroke(c,segment,'#155852',fine?6:10);stroke(c,segment,mint,fine?4:6);
    }
  }
  badge(c,trace[0],'起','#9ff8d8');badge(c,trace.at(-1),'终',gold);
  if(journal){
    const [x,y]=referencePoint(route.distanceAt(s));
    circle(c,x,y,36,'#3590ffa3');circle(c,x,y,21,'white');circle(c,x,y,15,'#1274ea');
  }
  if(pick){
    const [x,y]=pick;
    circle(c,x,y,16,'white');circle(c,x,y,12,'#e3483b');circle(c,x,y,5,ivory);
  }
}
function caption(c){
  box(c,0,0,W,135,0,dark);
  text(c,route.title,50,52,46,ivory,'left',700);
  text(c,sheet.desc,53,103,25,'#b4d2ce','left',450);
  text(c,'北向卫星地图',W-49,48,33,ivory,'right',650);
  text(c,'WGS 84    /    正北朝上    /    '+mapName.split(' · ')[0],W-49,99,23,gold,'right',500);
  box(c,0,H+135,W,100,0,dark);
  text(c,(route.geo?'原路线实地轨迹':'实地参考路段')+'  ·  橙线为道路走向，游戏位置按进度映射，非导航地图',40,H+165,23,ivory);
  text(c,'© OpenStreetMap contributors · ODbL     /     ESA WorldCover · Modified Copernicus Sentinel-2 data 2020–2021 · CC BY 4.0',40,H+207,20,'#a8c5c6','left',450);
}

async function satellite(url){
  const img=new Image();
  img.src=url;
  await img.decode();
  if(img.naturalWidth!==W||img.naturalHeight!==H)throw Error('底图尺寸不符合地理范围');
  return img;
}

// Keep the moving inset independent from atlas selection, zoom and pause.
// Bake the satellite and road network once. Only copy the visible crop on
// changes; path coordinates are in the same north-up grid as referencePoint.
export async function createDrivingMap(url,canvas){
  const img=await satellite(url);
  const base=document.createElement('canvas');
  base.width=W;base.height=H;
  const layer=base.getContext('2d');
  basemap(layer,img,true,false);
  const line=new Path2D();
  for(const [x,y] of trace)line.lineTo(x,y);
  const ctx=canvas.getContext('2d',{alpha:false});
  const w=canvas.width,h=canvas.height;
  const ends=[[trace[0],'起',mint],[trace.at(-1),'终',gold]];
  let prior;
  return (s,heading,zoom)=>{
    const m=route.distanceAt(s),[x,y]=referencePoint(m);
    const a=referencePoint(m-18),b=referencePoint(m+18);
    const yaw=Math.atan2(b[0]-a[0],a[1]-b[1])+heading;
    const scale=w*zoom/W;
    if(prior&&prior.zoom===zoom&&Math.hypot(x-prior.x,y-prior.y)*scale<.8&&Math.abs(prior.yaw-yaw)<.025)return;
    prior={x,y,yaw,zoom};
    const left=clamp(x-W/(2*zoom),0,W-W/zoom);
    const top=clamp(y-H/(2*zoom),0,H-H/zoom);
    ctx.setTransform(1,0,0,1,0,0);
    ctx.drawImage(base,left,top,W/zoom,H/zoom,0,0,w,h);
    ctx.setTransform(scale,0,0,scale,-left*scale,-top*scale);
    ctx.lineJoin=ctx.lineCap='round';
    for(const [color,weight] of [['#0b222be8',12],['#fff5dc',8],['#eb812e',5]]){
      ctx.strokeStyle=color;ctx.lineWidth=weight/scale;ctx.stroke(line);
    }
    ctx.setTransform(1,0,0,1,0,0);
    const cx=(x-left)*scale,cy=(y-top)*scale;
    // Inset labels stay the same size as the crop moves. Skip labels at the
    // boundary instead of enlarging and cutting off text from the atlas.
    const taken=[[cx-44,cy-44,cx+44,cy+44],[w-112,0,w,140]];
    for(const [p,label,color] of ends){
      const u=(p[0]-left)*scale,v=(p[1]-top)*scale;
      if(u<24||v<24||u>w-24||v>h-24)continue;
      circle(ctx,u,v,23,dark);circle(ctx,u,v,20,color);
      text(ctx,label,u,v,22,dark,'center',700);
      taken.push([u-26,v-26,u+26,v+26]);
    }
    for(const [name,kind,px,py] of sheet.labels){
      const u=(px-left)*scale,v=(py-top)*scale;
      if(u<0||u>w||v<0||v>h)continue;
      const half=name.length*13+5;
      for(const dx of [half+12,-half-12]){
        const l=u+dx-half,r=u+dx+half;
        if(l<6||r>w-6||v<24||v>h-24||taken.some(([x1,y1,x2,y2])=>l<x2&&r>x1&&v-22<y2&&v+22>y1))continue;
        circle(ctx,u,v,5,ivory);
        text(ctx,name,u+dx,v,25,kind==='water'?'#ade9ff':ivory,'center',600,true);
        taken.push([l,v-22,r,v+22]);
        break;
      }
      if(taken.length>=9)break;
    }
    ctx.save();
    ctx.translate(cx,cy);
    ctx.rotate(yaw);
    circle(ctx,0,0,34,'#0939655e');
    ctx.beginPath();ctx.moveTo(0,-28);ctx.lineTo(19,19);ctx.lineTo(0,11);ctx.lineTo(-19,19);ctx.closePath();
    ctx.lineWidth=12;ctx.strokeStyle='#0b273ad9';ctx.stroke();
    ctx.lineWidth=7;ctx.strokeStyle='white';ctx.stroke();
    ctx.fillStyle='#147bff';ctx.fill();ctx.restore();
  };
}

export function drivingMapScale(zoom){
  const span=width/zoom;
  const metres=[50,100,200,500,1000,2000,5000,10000].filter(m=>m<=span*.21).pop()??50;
  return {label:metres>=1000?metres/1000+' km':metres+' m',percent:100*metres/span};
}

export async function createPanorama(url){
  const img=await satellite(url);
  const base=document.createElement('canvas');
  base.width=W;base.height=H;
  let style;
  return (canvas,journal=null,s=0,pick=null,roads=true,poster=false)=>{
    if(style!==roads){
      const c=base.getContext('2d');
      basemap(c,img,roads);
      if(roads)names(c);
      style=roads;
    }
    canvas.width=W;canvas.height=H+(poster?235:0);
    const c=canvas.getContext('2d');
    if(poster){caption(c);c.translate(0,135);}
    c.drawImage(base,0,0);
    routeLayer(c,journal,s,pick);
  };
}

export function bindPanorama(journal,jump,assets){
  const $=id=>document.getElementById(id);
  const el=$('panorama'),frame=el.parentElement,selection=$('map-selection');
  const label=$('map-place'),go=$('map-go'),download=$('map-download');
  const layers=$('map-layers'),location=$('map-location');
  let draw,loading,now=0,zoom=1,roads=true,selected=null,drag=null;
  const refresh=()=>draw?.(el,journal,now,selected?.point,roads);
  function resize(value,px=frame.clientWidth/2,py=frame.clientHeight/2){
    const x=(frame.scrollLeft+px)/(el.clientWidth||1);
    const y=(frame.scrollTop+py)/(el.clientHeight||1);
    zoom=clamp(value,1,6);
    el.style.width=(100*zoom)+'%';
    frame.classList.toggle('zoomed',zoom>1);
    frame.scrollLeft=x*el.clientWidth-px;frame.scrollTop=y*el.clientHeight-py;
    $('map-reset').textContent=zoom===1?'全图':zoom.toFixed(1)+'×';
  }
  $('map-minus').onclick=()=>resize(zoom/1.5);
  $('map-plus').onclick=()=>resize(zoom*1.5);
  $('map-reset').onclick=()=>resize(1);
  location.onclick=()=>{
    const [x,y]=referencePoint(route.distanceAt(now));
    resize(3);
    frame.scrollLeft=x/W*el.clientWidth-frame.clientWidth/2;
    frame.scrollTop=y/H*el.clientHeight-frame.clientHeight/2;
  };
  layers.onclick=()=>{
    roads=!roads;layers.setAttribute('aria-pressed',String(roads));refresh();
  };
  frame.addEventListener('wheel',e=>{
    if(!e.ctrlKey&&!e.altKey&&zoom===1)return;
    e.preventDefault();
    const rect=frame.getBoundingClientRect();
    resize(zoom*Math.exp(-e.deltaY*.002),e.clientX-rect.left,e.clientY-rect.top);
  },{passive:false});
  const coords=e=>{
    const r=el.getBoundingClientRect();
    return [(e.clientX-r.left)*W/r.width,(e.clientY-r.top)*H/r.height];
  };
  el.onpointerdown=e=>{
    if(e.button!==0||!draw)return;
    drag={x:e.clientX,y:e.clientY,left:frame.scrollLeft,top:frame.scrollTop};
    el.setPointerCapture(e.pointerId);
  };
  el.onpointercancel=()=>{drag=null;};
  el.onpointermove=e=>{
    if(!drag)return;
    if(zoom>1&&e.pointerType==='mouse'){
      frame.scrollLeft=drag.left+drag.x-e.clientX;frame.scrollTop=drag.top+drag.y-e.clientY;
    }
  };
  el.onpointerup=e=>{
    const wasClick=drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6;
    drag=null;
    if(!wasClick)return;
    const [x,y]=coords(e);
    const found=nearest(x,y);
    const onRoad=found.error<Math.max(12,21*W/el.clientWidth);
    selected=onRoad?found:{point:[x,y]};
    label.textContent=coordinates(selected.point,5)+(onRoad&&route.path?'　'+(selected.point[2]/1000).toFixed(2)+' km':'')+(onRoad?'　·　对应游戏段 '+stages[stageAt(found.s)].name:'　·　地图选点');
    go.hidden=!onRoad;
    go.textContent=found.s>=LENGTH-120?'从终点前出发':'从这里出发';
    selection.hidden=false;
    refresh();
    selection.scrollIntoView({block:'nearest'});
  };
  go.onclick=()=>{if(selected?.s!==undefined)jump(Math.min(LENGTH-120,selected.s));};
  download.onclick=()=>{
    const poster=document.createElement('canvas');
    draw(poster,journal,now,selected?.point,roads,true);
    poster.toBlob(blob=>{
      if(!blob)return;
      const a=document.createElement('a');a.download=mapName+'北向卫星地图.png';
      a.href=URL.createObjectURL(blob);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    });
  };
  return async s=>{
    now=s;selected=null;drag=null;selection.hidden=true;download.disabled=true;
    $('map-reference').textContent=areaName+(route.path?' · 实地 '+route.total/1000+' km':'');
    $('map-ll').textContent=coordinates(referencePoint(route.distanceAt(s)));
    $('map-error').hidden=false;$('map-error').textContent='正在加载离线卫星图…';
    try{
      loading??=createPanorama(assets[imageName]);draw=await loading;
      refresh();resize(1);download.disabled=false;el.dataset.ready='true';$('map-error').hidden=true;
    }catch(e){
      loading=null;
      $('map-error').textContent='卫星图加载失败，仍可从下方景区出发。';
      console.error(e);
    }
  };
}
