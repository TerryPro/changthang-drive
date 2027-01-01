// The distance axis matches the journal's 20 m cells. The hills form an oblique
// illustration based on the same GLO-90 grid as the game, not a navigation chart.
import {route,routes,stages,spurs,roadX,roadY,LENGTH,lineup} from './route.js';

const W=1920,H=1000, start=104,run=W-2*start;
const ink='#112e34',light='#fff8df',gold='#ffbd57',teal='#82f9d3';
const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
const mix=(a,b,t)=>a+(b-a)*t;
const f=(a,b,t)=>{const q=clamp((t-a)/(b-a));return q*q*(3-2*q);};
const num=n=>String(n).padStart(2,'0');
const type={classic:'经典原创',geo:'地理改编',highlights:'精华路线'}[lineup];
const height=s=>Math.round(roadY(s)+route.baseAltitude);
const km=s=>(route.distanceAt(s)/1000).toFixed(2);
const region=route.id;
const forest=region==='g318'||region==='glacier';
const desert=['wild','g219','tanggula','g109'].includes(region);
const alpine=region==='everest'||region==='glacier';
const lakes=['kailash','namco','lake','g219'].includes(region);
const terrainStyle=forest?'云杉与草甸':desert?'风蚀与砾漠':alpine?'冰雪与山脊':'湖岸与山口';
const family=routes.indexOf(route)+1;
export const mapName=type+' · '+route.title;
const id=[...lineup+region].reduce((n,k)=>Math.imul(n,31)+k.charCodeAt(0)|0,19);
const altitudeSamples=Array.from({length:1001},(_,i)=>roadY(i/1000*LENGTH));
const across=altitudeSamples.map((v,i)=>roadX(i/1000*LENGTH));
const low=Math.min(...altitudeSamples),high=Math.max(...altitudeSamples);
const mid=(Math.max(...across)+Math.min(...across))/2;
const amp= Math.max(110,Math.max(...across)-Math.min(...across));
function point(s){
  return [start+run*route.distanceAt(s)/20000,488+145*(roadX(s)-mid)/amp-60*((roadY(s)-low)/(high-low||1)-.5)];
}
const nodes=stages.map((v,i)=>({...v,kind:'stage',index:i,p:point(v.s)}));
nodes.push({s:LENGTH,name:route.goal,kind:'end',p:point(LENGTH)});
for(const [i,b] of spurs.entries()){
  const s=(b.start+b.end)/2,p=point(s);
  const x=Math.max(p[0]+18,nodes[2*i+1].p[0]+82);
  const y=clamp(point(sAt((x-start)*20000/run))[1]+b.side*84,357,620);
  nodes.push({kind:i===1?'fuel':'camp',s,name:b.name,side:b.side,entry:b.start-65,p:[x,y],base:p,fork:b});
}
function rand(seed){
  return ()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
}
function noise(seed){
  const rng=rand(seed),a=Float32Array.from({length:256*256},rng);
  return (x,y)=>{
    const i=Math.floor(x),j=Math.floor(y),t=f(0,1,x-i),v=f(0,1,y-j);
    const l=i&255,r=(i+1)&255,k=(j&255)*256,b=((j+1)&255)*256;
    return mix(mix(a[k+l],a[k+r],t),mix(a[b+l],a[b+r],t),v);
  };
}
// Render shaded relief in back-to-front scanlines. Each column also records
// the foremost terrain sample so that vegetation stays on the land.
function landscape(c,bytes){
  const rnd=rand(id),n=noise(id);
  const grid=new Uint16Array(401*441);
  let min=10000,max=0;
  for(let k=0;k<grid.length;k++){
    const h=bytes[k*4]+256*bytes[k*4+1];grid[k]=h;
    min=Math.min(min,h);max=Math.max(max,h);
  }
  function dem(x,y){
    const ix=Math.floor(x),i=ix+401*Math.floor(y);
    const u=x-ix,v=y-Math.floor(y);
    return (mix(mix(grid[i],grid[i+1],u),mix(grid[i+401],grid[i+402],u),v)-min)/(max-min||1);
  }
  const sky=c.createLinearGradient(0,0,0,370);
  for(const [p,color] of [[0,'#638b9e'],[.42,'#c0d5cc'],[.78,'#ffe6ba'],[1,'#e6cd95']])sky.addColorStop(p,color);
  c.fillStyle=sky;c.fillRect(0,0,W,H);
  c.fillStyle='#fff1bf';c.beginPath();c.arc(1295,149,63,0,Math.PI*2);c.fill();
  const img=c.getImageData(0,0,W,H),pix=img.data;
  const slope=new Float32Array(W),prev=new Float32Array(W),skyline=new Int16Array(W),base=new Float32Array(W),water=new Uint8Array(W*H);
  // Interpolate route height in screen space for each terrain column.
  let i=0;
  for(let x=0;x<W;x++){
    while(i<1000&&point(i*LENGTH/1000)[0]<x)i++;
    base[x]=point(i*LENGTH/1000)[1];
  }
  const palette=region==='everest'?[[150,156,144],[153,155,157],[100,115,136]]:forest?[[87,130,92],[154,164,99],[110,112,91]]:desert?
    [[175,154,96],[198,151,92],[151,103,73]]:alpine?
    [[153,161,140],[151,151,135],[114,119,128]]:[[127,152,94],[192,171,109],[131,124,104]];
  const first=region==='namco'?.35:region==='g219'?.49:0;
  for(let z=0;z<900;z++){
    let last=0;
    const b=z/900;
    for(let x=0;x<W;x++){
      const u=x/W,j=base[x],d=z-(j-204),dist=Math.abs(d);
      const warp=n(x*.004,z*.009);
      const raw=dem(72+245*u+warp*13,55+295*b);
      const wide=n(x*.007+warp*2,z*.012);
      const rock=1-Math.abs(2*n(x*.018,z*.017+wide*1.28)-1);
      const fine=n(x*.061,z*.045)+n(x*.138,z*.126)*.43;
      const detail=.58*raw+.24*wide+.10*rock+.045*fine;
      const ridge=clamp(detail*1.39-.20);
      const belt=f(65,246,dist);
      const top=f(0,75,z);
      const lift=(19+202*belt)*(ridge+.07*rock)+4*fine;
      let y=202+z*.86+(j-204)*.14-lift*(.56+.44*top);
      let edge=Infinity;
      if(lakes){
        const shore=79+96*(1-f(first-.11,first+.12,u))+55*(wide-.5)+12*rock;
        edge=Math.max(shore-d+155*(1-f(first-.12,first+.14,u)),d-383+62*warp,1250*(first-u)+110*wide+Math.abs(d-187)*.69);
        if(region==='lake')edge=Math.max(edge,128*(.26-Math.abs(u-.34))-.6*wide*45);
      }else if(region==='wild'){
        edge=Math.min(Math.hypot((u-.22)*1310,d+156)-54-37*warp,Math.hypot((u-.68)*1130,d-204)-84-20*warp);
      }else if(region!=='everest'){
        const stream=139*Math.sin(u*9.3+1.4)+31*Math.sin(u*36)+7*wide;
        edge=Math.abs(d-stream)-(region==='glacier'?55:10)*(1-.61*f(.08,.25,Math.abs(.31-u)))-6*warp;
      }
      if(edge<20)y=mix(y,202+z*.86+(j-204)*.14-9,f(20,0,edge));
      const py=Math.round(y),old=skyline[x],dx=y-last,dy=y-prev[x];last=y;prev[x]=y;
      slope[x]=.63*slope[x]+.37*dx;
      if(py<0||old>=py&&z>0)continue;
      const a=f(0,.5,ridge),q=f(.42,.76,ridge),snow=clamp((alpine?.54:desert?.73:.615)+.12*b);
      const ice=f(snow-.065,snow+.065,ridge+rock*.09+fine*.04-.05*clamp(Math.abs(dx)/3))*belt;
      const haze=.66*(1-f(0,.245,b));
      const sun=clamp(1+(slope[x]*.31+dy*.32-.3)/(1+Math.abs(slope[x])*.42+Math.abs(dy)*.43),.54,1.28);
      const shade=clamp(sun*(.81+.17*wide+.09*fine),.48,1.29);
      const contour=lift%18<.95&&edge>9?.87:1;
      const color=(k,winter)=>mix(mix(mix(palette[0][k],palette[1][k],a),palette[2][k],q),winter,ice);
      let r=color(0,251),g=color(1,249),bl=color(2,236);
      if(edge<0){
        const bright=.86+wide*.13+rock*.05+fine*.033;
        const t=f(0,74,-edge);
        r=mix(122,25,t)*bright;g=mix(199,119,t)*bright;bl=mix(180,146,t)*bright;
      }else{
        const t=1-f(0,10,edge);
        const shadow=1-clamp((shade-.5)*1.8);
        r=mix(r*shade*contour,220,t);g=mix(g*shade*contour+7*shadow,205,t);bl=mix(bl*shade*contour+34*shadow,159,t);
      }
      r=mix(r,169,haze);g=mix(g,196,haze);bl=mix(bl,209,haze);
      for(let row=z===0?py:old+1;row<=py&&row<H;row++){
        const at=row*W+x;
        const k=4*at,grain=(rnd()-.5)*10;
        pix[k]=r+grain;pix[k+1]=g+grain;pix[k+2]=bl+grain;
        water[at]=+(edge<0);
      }
      skyline[x]=py;
    }
  }
  c.putImageData(img,0,0);
  // Wind lines on the lakes and relief clusters at the edges of the road.
  for(let k=0;k<6000;k++){
    const x=Math.floor(rnd()*W),y=Math.floor(225+rnd()*575);
    if(water[y*W+x]){
      c.fillStyle='rgba(245,255,240,'+(.05+rnd()*.35)+')';
      c.fillRect(x,y,2+rnd()*15,.6+rnd()*.9);
    }
  }
  for(let k=0;k<(forest?540:desert?15:alpine?40:95);k++){
    const x=rnd()*W,y=280+rnd()*555;
    for(let j=0;j<(region==='everest'?3:16);j++){
      const px=Math.round(x+(rnd()-.5)*76),py=Math.round(y+(rnd()-.5)*30);
      if(px<1||px>=W||water[py*W+px]||Math.abs(py-base[px])<32)continue;
      const h=(py-100)*(.01+rnd()*.029);
      c.fillStyle='#183f353d';c.beginPath();c.ellipse(px+h*.24,py,h*.45,h*.09,.22,0,7);c.fill();
      for(const side of [-1,1]){
        c.fillStyle=side<0?'#567147':'#243f35';
        c.beginPath();c.moveTo(px,py-h);
        for(let i=0;i<3;i++){c.lineTo(px+side*h*(.17+i*.047),py-h*(.53-i*.26));c.lineTo(px+side*h*.09,py-h*(.62-i*.26));}
        c.lineTo(px,py);c.fill();
      }
    }
  }
}

const font='"Microsoft YaHei UI","Microsoft YaHei","PingFang SC",sans-serif';
function title(c,str,x,y,size,color=light,align='left',weight=600,limit=W){
  c.fillStyle=color;c.textAlign=align;c.textBaseline='middle';c.font=weight+' '+size+'px '+font;c.fillText(str,x,y,limit);
}
function box(c,x,y,w,h,r,col){
  c.fillStyle=col;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
}
function circle(c,x,y,r,color){c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,7);c.fill();}
function line(c,path,color,width){
  c.lineCap='round';c.lineJoin='round';c.strokeStyle=color;c.lineWidth=width;c.stroke(path);
}
function fade(c,y,to,from,end){
  const g=c.createLinearGradient(0,y,0,to);g.addColorStop(0,from);g.addColorStop(1,end);
  c.fillStyle=g;c.fillRect(0,Math.min(y,to),W,Math.abs(y-to));
}
function icon(c,kind,x,y,size,col){
  c.save();c.translate(x,y);c.scale(size/32,size/32);
  const d=kind==='camp'?'M-14 11L4 -14 M14 11L-4 -14 M-14 11L14 11 M-5 10L0 1L5 10':
    kind==='fuel'?'M-13 12H6 M-10 12V-12H3V12 M-10 -2H3 M3 1H8V8Q8 13 12 8V-6L8 -10':
    'M-7 13V-12L12 -7L-7 0';
  line(c,new Path2D(d),col,2.8);c.restore();
}
function drawingPath(a,b){
  const p=new Path2D();p.moveTo(...point(a));
  for(let s=a+9;s<b;s+=9)p.lineTo(...point(s));
  p.lineTo(...point(b));return p;
}
function tags(c,current=false){
  for(const v of nodes){
    const [x,y]=v.p;
    const end=v.kind==='end',stage=v.kind==='stage';
    if(stage||end){
      const side=stage&&v.index%2===1?1:-1;
      const width=end?192:184;
      const cx=clamp(x,width/2+24,W-width/2-24),cy=side===1?695:clamp(y-166,248,280);
      const p=new Path2D();p.moveTo(x,y);p.lineTo(cx,cy);
      line(c,p,'#142e36bd',5);line(c,p,'#fff9e7',2);
      c.save();c.shadowColor='#03232d59';c.shadowBlur=9;c.shadowOffsetY=6;
      box(c,cx-width/2,cy-42,width,84,12,end?'#ffca71':'#0d2933ee');c.restore();
      title(c,v.name,cx,cy-14,25,end?ink:light,'center',700,width-18);
      title(c,km(v.s)+' km',cx,cy+19,21,end?ink:gold,'center',550);
      v.bounds=[cx-width/2,cy-42,width,84];
    }
    circle(c,x,y,27,ink);circle(c,x,y,23,stage||end?gold:teal);
    if(stage)title(c,num(v.index+1),x,y+1,23,ink,'center',800);
    else icon(c,v.kind,x,y,31,ink);
  }
  if(current!==false){
    const [x,y]=current;
    circle(c,x,y,32,'#eb4d3536');circle(c,x,y,22,'#fffaea');
    circle(c,x,y,17,'#d7432a');
    const p=new Path2D();p.moveTo(x-5,y-7);p.lineTo(x+9,y);p.lineTo(x-5,y+7);p.closePath();
    c.fillStyle='#ffffff';c.fill(p);
  }
}
function drawRoute(c,journal,now,branch){
  const road=drawingPath(0,LENGTH);
  for(const v of nodes.slice(9)){
    const [a,b]=v.p,[x1,y1]=point(v.fork.start),[x2,y2]=point(v.fork.end);
    const p=new Path2D();
    p.moveTo(x1,y1);p.bezierCurveTo(x1,y1+v.side*39,a-46,b,a,b);
    p.bezierCurveTo(a+39,b,x2+12,y2+v.side*26,x2,y2);
    line(c,p,ink,10);line(c,p,teal,6);
  }
  line(c,road,'#241e1aaa',21);line(c,road,'#ffffe5',15);line(c,road,'#d96725',9);
  if(journal){
    const bits=journal.coverage;
    const path=new Path2D();
    for(let k=0;k<bits.length;k++)if(bits[k]){
      const pos=k/bits.length*20000;
      const screen=m=>[start+run*m/20000,point(sAt(m))[1]];
      path.moveTo(...screen(pos));path.lineTo(...screen(pos+20000/bits.length));
    }
    line(c,path,'#006454',11);line(c,path,teal,5);
  }
  let cursor=false;
  if(journal){
    cursor=point(now);
    if(branch){
      const j=spurs.findIndex(b=>now>=b.start&&now<=b.end);
      if(j>=0){
        const b=spurs[j];
        const pct=Math.sin(Math.PI*(now-b.start)/(b.end-b.start));
        cursor=cursor.map((a,k)=>mix(a,nodes[9+j].p[k],pct));
      }
    }
  }
  tags(c,cursor);
}
function sAt(distance){
  let l=0,r=LENGTH;
  for(let i=0;i<17;i++){const m=.5*(l+r);if(route.distanceAt(m)<distance)l=m;else r=m;}
  return (l+r)*.5;
}
function borders(c,journal,now){
  fade(c,0,245,'#102c37f8','#112b3200');
  title(c,'CHANGTHANG   /   '+type+'   ·   '+num(family),64,39,20,'#ffda90');
  title(c,route.title,62,99,56,'#fff9e9','left',700);
  title(c,route.subtitle+'    /    '+terrainStyle,66,150,20,'#fff8d8');
  title(c,'全景探索地图',W-60,47,30,light,'right');
  title(c,'20.00 km   ·   8 段风景   ·   3 处停靠',W-60,98,24,'#fff0be','right');
  fade(c,720,807,'#102c3600','#102c36');
  box(c,0,806,W,H-806,0,'#102c36');
  // Legend and altitude profile are printed on the map as well as in the UI.
  box(c,59,750,740,56,28,'#0f2934ea');
  for(const [n,x,v] of [['camp',93,nodes[9]],['fuel',325,nodes[10]],['camp',557,nodes[11]]]){
    icon(c,n,x,778,27,teal);title(c,v.name,x+24,778,20,light,'left',550,180);
  }
  title(c,journal?'探索 '+(100*journal.stats.progress).toFixed(1)+' %     ·     当前位置 '+km(now)+' km':'路线自左向右     /     地形与弯度示意',W-65,777,23,'#fff0cb','right');
  title(c,'海拔剖面',68,838,20,teal);
  title(c,Math.round(low+route.baseAltitude)+' – '+Math.round(high+route.baseAltitude)+' m',188,838,19,'#faf0db');
  const elevation=s=>927-69*(roadY(s)-low)/(high-low||1);
  const p=new Path2D();
  for(let i=0;i<=1000;i++){
    const s=i/1000*LENGTH;
    p.lineTo(point(s)[0],elevation(s));
  }
  line(c,p,'#8ddac6',2.8);
  p.lineTo(W-start,940);p.lineTo(start,940);p.closePath();
  c.fillStyle='#76c4ad25';c.fill(p);
  for(let j=0;j<=10;j++){
    const x=start+run*j/10;
    box(c,x,855,1.3,93,0,'#faf7e637');title(c,2*j+' km',x,967,19,'#dee9dc','center',500);
  }
  for(const v of nodes.slice(0,9))circle(c,v.p[0],elevation(v.s),5,gold);
  if(journal)circle(c,point(now)[0],elevation(now),8,'#ff7558');
  title(c,'高程来源  Copernicus DEM    /    仅供游戏探索',W-65,837,17,'#b4c9c4','right',400);
}
function makeCanvas(){
  const el=document.createElement('canvas');el.width=W;el.height=H;return el;
}
export function createPanorama(bytes){
  const base=makeCanvas();
  landscape(base.getContext('2d'),bytes);
  return (canvas,journal=null,now=0,branch=false)=>{
    canvas.width=W;canvas.height=H;
    const c=canvas.getContext('2d');
    c.drawImage(base,0,0);
    drawRoute(c,journal,now,branch);borders(c,journal,now);
  };
}
export function bindPanorama(journal,jump,readBytes){
  const el=document.getElementById('panorama'),frame=el.parentElement;
  const selection=document.getElementById('map-selection'),go=document.getElementById('map-go');
  const label=document.getElementById('map-place'),exporter=document.getElementById('map-download');
  let draw,zoom=1,selected;
  function resize(scale){
    zoom=clamp(scale,1,4);
    const a=(frame.scrollLeft+frame.clientWidth/2)/Math.max(1,el.offsetWidth);
    const b=(frame.scrollTop+frame.clientHeight/2)/Math.max(1,el.offsetHeight);
    frame.classList.toggle('zoomed',zoom>1);
    el.style.width=zoom*100+'%';
    frame.scrollLeft=a*el.offsetWidth-frame.clientWidth/2;frame.scrollTop=b*el.offsetHeight-frame.clientHeight/2;
  }
  document.getElementById('map-minus').onclick=()=>resize(zoom/1.5);
  document.getElementById('map-plus').onclick=()=>resize(zoom*1.5);
  document.getElementById('map-reset').onclick=()=>resize(1);
  let drag;
  el.onpointerdown=e=>{drag={x:e.clientX,y:e.clientY,l:frame.scrollLeft,t:frame.scrollTop};el.setPointerCapture(e.pointerId);};
  el.onpointermove=e=>{if(drag&&zoom>1&&e.pointerType==='mouse'){
    frame.scrollLeft=drag.l+drag.x-e.clientX;frame.scrollTop=drag.t+drag.y-e.clientY;
  }};
  el.onpointercancel=()=>{drag=null};
  el.onpointerup=e=>{
    if(!drag||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>7){drag=null;return;}
    drag=null;
    const rect=el.getBoundingClientRect();
    const x=W*(e.clientX-rect.left)/rect.width,y=H*(e.clientY-rect.top)/rect.height;
    let item=nodes.find(v=>Math.hypot(v.p[0]-x,v.p[1]-y)<38);
    if(!item)item=nodes.find(v=>v.bounds&&Math.abs(v.bounds[0]+v.bounds[2]/2-x)<v.bounds[2]/2&&Math.abs(y-v.bounds[1]-42)<43);
    if(!item){
      const s=sAt(clamp((x-start)/run)*20000);
      if(Math.abs(point(s)[1]-y)>45&&(y<850||y>945))return;
      item={s,name:'沿途选点'};
    }
    choose(item);
  };
  function choose(v){
    selected=v;
    label.textContent=[v.name,km(v.s)+' km',height(v.s)+' m',v.surface].filter(Boolean).join('  ·  ');
    go.textContent=v.entry?'从入口前出发':v.kind==='end'?'从终点前出发':'从这里出发';
    selection.hidden=false;
    selection.scrollIntoView({block:"nearest"});
  }
  go.onclick=()=>jump(Math.min(LENGTH-120,selected.entry??selected.s));
  exporter.onclick=()=>el.toBlob(b=>{
    if(!b)return;
    const link=document.createElement('a');link.download=mapName+'全景探索地图.png';
    link.href=URL.createObjectURL(b);link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  });
  return async(s,branch)=>{
    exporter.disabled=true;selection.hidden=true;go.hidden=false;
    try{
      draw??=createPanorama(await readBytes());
      draw(el,journal,s,branch);exporter.disabled=false;resize(1);
      el.dataset.ready='true';
    }catch(error){
      label.textContent='全景地图加载失败，可继续使用下方选段';go.hidden=true;selection.hidden=false;console.error(error);
    }
  };
}
