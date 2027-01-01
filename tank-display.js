import { modes } from './powertrain.js';
import { instrumentState } from './experience.js';
import * as T from 'three';
import { gearFor } from './dashboard.js';
import { formatTime } from './music.js';
import { LENGTH, route, stages, stageAt, spurAt, spurX, roadX, roadY } from './route.js';

// Physical 666 × 139 mm panel. Keep a black border and a strip for the capacitive keys.
const W=2048,H=426,LEFT=49,RIGHT=1098,TOP=44,WIDTH=902,HEIGHT=338;
const tau=Math.PI*2;
const light={
  ink:'#142134',soft:'#45576e',accent:'#de6438',silver:'#fbfcff',line:'#72839b',
  cluster:['#adbed5','#e4ebf5','#b4c4dc','#778ba8'],screen:['#dfebff','#f3f3fa','#d5dbea'],
  card:['#89b6f3','#d5e5ff','#4469a6'],panel:'#ffffffaa',
};
const dark={
  ink:'#cbe2fa',soft:'#86a6c8',accent:'#ff9568',silver:'#6383a1',line:'#496585',
  cluster:['#111c2f','#223954','#122239','#060c16'],screen:['#18273f','#152039','#0d1426'],
  card:['#24547c','#294369','#0b203b'],panel:'#354a6988',
};

export function tankDisplay(music) {
  const canvas=document.createElement('canvas');
  canvas.width=W; canvas.height=H;
  // This canvas is a texture source. Keep it CPU-backed so Chromium can
  // upload it without stalling the 3D queue for a canvas GPU readback.
  const c=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;
  map.anisotropy=4;
  const material=new T.MeshBasicMaterial({map,toneMapped:false});
  material.name='digitalDashboard';
  let theme=light, nav=false, tuned=1007, active=true;
  let library=false, lastSong=null, terrain=false, changeMode;
  const presets=Array(8).fill(null);
  const rect=(x,y,w,h,color,r=0)=>{
    c.fillStyle=color;
    if(!r) c.fillRect(x,y,w,h);
    else { c.beginPath(); c.roundRect(x,y,w,h,r); c.fill(); }
  };
  function line(points,color,w=2,filled=false) {
    c.beginPath();
    for(const [x,y] of points)c.lineTo(x,y);
    if(filled){c.closePath();c.fillStyle=color;c.fill();}
    else{c.strokeStyle=color;c.lineWidth=w;c.stroke();}
  }
  function arc(x,y,r,color,w=2,start=0,end=tau){
    c.beginPath();c.arc(x,y,r,start,end);
    if(w){c.strokeStyle=color;c.lineWidth=w;c.stroke();}
    else {c.fillStyle=color;c.fill();}
  }
  function label(str,x,y,size,color=theme.ink,weight=500,stretch=1,max=WIDTH){
    c.save();
    c.translate(x,y);c.scale(stretch,1);
    c.fillStyle=color;
    c.font=weight+' '+size+'px "Segoe UI", "Microsoft YaHei", sans-serif';
    c.textAlign='center'; c.textBaseline='middle';
    c.fillText(str,0,0,max/stretch);
    c.restore();
  }
  function grad(y,h,colors){
    const g=c.createLinearGradient(0,y,0,y+h);
    colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
    return g;
  }
  function dial(x,value,rpm=false,sweep){
    const {ink,line:edge,silver,accent}=theme;
    c.save();c.translate(x,165);
    const max=rpm?8:260,n=rpm?8:13;
    const angle=v=>tau*(0.375+0.75*v/max);
    arc(0,0,125,grad(-125,250,[silver,edge,ink]),5);
    arc(0,0,122,ink,1.7);
    arc(0,0,128,silver,1);
    if(rpm) {
      arc(0,0,119,'#e03327',6,angle(6),angle(8));
      arc(0,0,86,'#ffffff22',0);arc(0,0,86,silver,1.4);
    }
    for(let i=0;i<=2*n;i++){
      const a=angle(max*i/(2*n)),cs=Math.cos(a),sn=Math.sin(a),r=i%2?117:112;
      line([[cs*r,sn*r],[cs*122,sn*122]],ink,i%2?1.4:2.3);
      if(!(i%2))label(Math.round(max*i/(2*n)),94*cs,96*sn,rpm?18:14,ink,500,1.1);
    }
    label(rpm?value.toFixed(1):Math.round(value),0,-3,rpm?38:50,ink,500,1.2);
    label(rpm?'×1000 rpm':'km/h',0,30,15,ink,500,1.08);
    c.rotate(angle(sweep==null?Math.min(value,max):max*sweep));
    c.shadowBlur=7;c.shadowColor='#4c130d88';
    line([[48,0],[73,-3],[124,0],[73,3]],accent,0,true);
    c.shadowBlur=0;
    line([[52,0],[75,-1],[121,0]],'#ffd896',1.6);
    c.restore();
  }
  function miniature(brake,reverse){
    c.save();c.translate(451,217);
    c.shadowBlur=18;c.shadowColor='#030b19';
    rect(-36,33,72,9,'#0d1725',5);c.shadowBlur=0;
    for(const x of [-38,26]){
      rect(x,12,12,28,'#121621',3);
      rect(x<0?-43:35,-25,8,9,'#181e26',2);
    }
    rect(-30,-37,60,16,'#27303d',4);
    rect(-36,-31,72,60,grad(-31,60,['#ff9a50','#e85621','#8a2718']),7);
    rect(-28,-26,56,26,grad(-26,26,['#09121c','#344151']),3);
    rect(-39,22,78,10,'#15202b',3);
    const red=brake?'#ff4335':'#942022';
    rect(-10,-30,20,3,red);
    for(const x of [-34,26]){
      rect(x,1,8,19,'#1a212b',2);rect(x+1,3,6,14,red,1);
      rect(x+1,12,6,3,reverse?'#fff':'#e8a073');
    }
    arc(0,7,19,'#111720',0);arc(0,7,15,'#4b5460',2);
    rect(-11,4,22,5,'#303641',2);
    c.restore();
  }
  function cluster(d){
    const {ink,soft,silver}=theme;
    rect(0,0,WIDTH,HEIGHT,grad(0,HEIGHT,theme.cluster));
    dial(157,d.kmh,false,d.sweep);dial(745,d.rpm,true,d.sweep);
    const stage=stages[stageAt(d.s)];
    label(d.checking?'仪表自检':d.stage,451,49,23,ink,600,1,244);
    label(d.alt+' m',451,80,19,soft,500,1.1);
    if(d.lamps!=='off'){
      const color=d.lamps==='high'?'#428eff':'#119965';
      arc(310,38,10,color,3,-Math.PI/2,Math.PI/2);
      line([[310,28],[310,48]],color,3);
      for(let i=0;i<3;i++) line([[292,32+i*6+(d.lamps==='high'?0:5)],[305,32+i*6]],color,2);
    }
    if(d.brake||d.checking) label('BRAKE',592,38,16,'#ed3728',700);
    label(d.power?.mode==='low'?'4L':'4A',881,197,17,'#12a65b',700);
    miniature(d.brake,d.gear==='R');
    const fuel=d.power?.tune.fuel??65;
    label('油量 '+fuel.toFixed(1)+' L',85,304,16);label('剩余里程',821,304,16);
    label(modes[d.power?.mode]?.name??'标准',451,234,16,ink);
    const progress=d.meters/d.total;
    for(let i=0;i<10;i++){
      const x=31+i*12;
      rect(x,320,10,4,i<Math.round(fuel/6.5)?(fuel<8?theme.accent:silver):soft);
      rect(x+730,320,10,4,i>=Math.round(progress*10)?silver:soft);
    }
    label((d.meters/1000).toFixed(2)+' km',260,311,18,ink,500,1.1);
    label(d.clock,364,311,19);
    label(d.gear,451,306,35,d.gear==='R'?theme.accent:'#fff',600,1.1);
    label(d.surface||(d.branch?'砂石支路':stage.surface),552,311,17,ink,500,1,106);
    label('剩余 '+d.remaining,677,311,17);
  }
  function sidebar(clock){
    const {ink,accent,soft,panel}=theme;
    rect(0,0,WIDTH,HEIGHT,grad(0,HEIGHT,theme.screen));
    rect(0,0,50,HEIGHT,panel);
    label('♫',25,34,31,nav?soft:accent);
    line([[11,89],[38,77],[29,104],[24,94]],nav?accent:soft,0,true);
    label('⌃',25,134,20,soft);arc(25,172,20,soft,1.5);
    label('OFF',25,173,13,soft);label('⌄',25,204,20,soft);
    for(let i=0;i<4;i++)rect(15+12*(i%2),242+12*Math.floor(i/2),9,9,soft,1);
    rect(14,301,23,10,soft,2);rect(18,295,15,9,soft,3);
    label(clock,88,15,16,ink);
    label('◁    ◈    ᛒ',772,15,18,soft);
    for(let i=0;i<4;i++)rect(818+i*5,20-4*i,3,3+4*i,soft);
    label('4G',864,15,16,soft,600);
  }
  function terrainScreen(d){
    label('四驱与地形',190,56,30,theme.ink,600);
    label(d.power.diffActive?'差速锁':d.power.espActive?'ESP':d.power.absActive?'ABS':'4WD',406,56,20,theme.accent,700);
    label('坡度 '+Math.round(d.power.grade*100)+' %　/　'+d.power.altitude.toFixed(0)+' m',675,54,19,theme.soft);
    Object.entries(modes).forEach(([k,m],i)=>{
      const x=78+i%3*265,y=93+Math.floor(i/3)*89,on=d.power.mode===k;
      rect(x,y,249,74,on?theme.accent:theme.panel,10);
      label(m.name,x+124,y+37,26,on?'#182336':theme.ink,600);
    });
    const total=d.power.wheels.reduce((v,w)=>v+(w.force||0),0);
    const forces=d.power.wheels.map(w=>total?Math.round(100*(w.force||0)/total):0);
    label('前 '+forces[0]+' / '+forces[1]+'　后 '+forces[2]+' / '+forces[3]+' %',255,288,17,theme.soft);
    const heading=(Math.round(d.heading*180/Math.PI)+360)%360;
    label('航向 '+heading+'°　胎压 '+(2.30+Math.min(.2,d.kmh*.002)).toFixed(2)+' bar · 模拟',255,316,16,theme.soft);
    const hdc=d.power.assisting?'缓降中':d.power.descent?'待命':'关';
    label('陡坡缓降　'+hdc,736,302,22,d.power.descent?theme.accent:theme.ink,600);
  }
  function transport(x,y,size,dir,playing=active){
    const color=theme.ink;
    if(dir===0 && playing){
      for(const i of [-0.44,0.12]) rect(x+i*size,y-size/2,size*0.32,size,color);
    } else {
      const dx=size*(dir||1);
      line([[x-dx*0.4,y-size/2],[x+dx*0.38,y],[x-dx*0.4,y+size/2]],color,0,true);
      if(dir)rect(x+dx*0.38,y-size/2,dx*0.15,size,color);
    }
  }
  function radio(){
    const {ink,soft,accent,card,panel}=theme;
    const mhz=(tuned/10).toFixed(1);
    rect(61,31,215,291,panel,8);
    rect(61,31,215,220,grad(31,220,card),8);
    c.save();c.beginPath();c.rect(61,31,215,220);c.clip();
    for(let j=0;j<3;j++){
      const ridge=[[61,251]];
      for(let i=0;i<=215;i+=3)ridge.push([61+i,157+14*j-43*Math.exp(-(((i-129)/50)**2))+9*Math.sin(i*0.09+j)+3*Math.cos(i*0.34)]);
      ridge.push([276,251]);line(ridge,['#ffffff66','#7298d450','#4060aa33'][j],0,true);
    }
    for(let i=0;i<36;i++){
      const n=active?2+Math.round(Math.abs(6*Math.sin(i*0.74)*Math.cos(i*0.27))):1;
      for(let j=0;j<n;j++)rect(78+i*5,194-j*4,2.6,2.6,'#f4faffcc');
    }
    c.restore();
    label('▣ FM',100,53,17,'#fff');label(presets.includes(tuned)?'♥':'♡',249,53,23,'#fff');
    label(mhz,157,222,29,'white',500,1.18);label('MHz',225,229,13,'white');
    label('本地音乐',362,52,20,soft);label('行程导航',496,52,20,soft);
    label('本地电台',636,52,21,ink,600);rect(605,71,62,3,accent,2);
    label('模拟',852,53,16,soft);
    rect(309,84,50,24,accent,5);label('FM',334,97,16,'white',500,1.2);
    label(mhz,561,153,61,ink,400,1.35);label('MHz',691,170,17,soft);
    for(const dir of [-1,1]){
      const x=578+dir*164;
      line([[x-dir*6,139],[x+dir*5,154],[x-dir*6,169]],ink,5);
    }
    arc(578,235,24,panel,0);
    for(const i of [-1,0,1]){
      transport(168+i*73,286,17,i);transport(578+i*78,235,18,i);
    }
    for(let i=0;i<8;i++){
      const x=303+i*73;
      rect(x,281,66,36,panel,6);
      label(presets[i]?(presets[i]/10).toFixed(1):'+',x+33,299,presets[i]?16:22,presets[i]===tuned?accent:soft);
    }
  }
  function playlist(){
    const {ink,soft,accent,card,panel}=theme;
    rect(61,31,215,291,grad(31,291,card),8);
    c.save();c.beginPath();c.rect(61,31,215,291);c.clip();
    arc(193,100,34,'#fff4cd',0);
    for(let i=0;i<3;i++){
      const ridge=[[61,322]];
      for(let x=0;x<=216;x+=3){
        ridge.push([61+x,147+i*39+12*Math.sin(x*0.05+i*2)+14*Math.cos(x*0.031)+3*Math.sin(x*0.26)]);
      }
      ridge.push([277,322]);line(ridge,['#c5d9f0','#6683aa','#233c60'][i],0,true);
    }
    c.restore();
    label('高原行车曲',169,273,23,'#fff',600);
    label('CHANGTHANG',169,302,13,'#cddff3',500,1.35);
    label('本地音乐',362,52,21,ink,600);rect(333,71,62,3,accent,2);
    label('行程导航',496,52,20,soft);label('本地电台',636,52,20,soft);
    label('顺序循环',837,53,16,soft);
    label(music.song.title,580,118,37,ink,600,1,490);
    label(music.song.style,580,158,17,soft,500,1,490);
    const ratio=music.duration ? Math.min(1,music.elapsed/music.duration) : 0;
    rect(383,187,394,4,theme.line+'55');
    rect(383,187,394*ratio,4,accent);
    arc(383+394*ratio,189,5,accent,0);
    label(formatTime(music.elapsed),340,189,16,soft);
    label(formatTime(music.duration),821,189,16,soft);
    arc(580,235,25,panel,0);
    for(const dir of [-1,0,1])transport(580+dir*96,235,19,dir,music.playing);
    music.songs.slice(music.pageStart,music.pageStart+3).forEach((song,i)=>{
      const x=305+190*i;
      rect(x,279,178,40,panel,7);
      label(song.title,x+89,299,18,song===music.song?accent:soft,600,1,162);
    });
  }
  function navigation(d){
    const {ink,soft,panel,accent}=theme;
    c.save();c.beginPath();c.rect(50,30,852,308);c.clip();
    const px=x=>620+(x-d.x)*0.88,py=s=>232-(s-d.s)*0.88;
    for(let j=-6;j<=6;j++){
      rect(px(80*(Math.floor(d.x/80)+j)),30,1,308,soft+'30');
      rect(50,py(80*(Math.floor(d.s/80)+j)),852,1,soft+'30');
    }
    for(const [path,color,width] of [[spurX,accent,7],[roadX,theme.silver,21],[roadX,'#458bdf',12]]){
      const points=[];
      for(let s=Math.max(0,d.s-130);s<=Math.min(LENGTH,d.s+250);s+=3){
        if(route.path){
          const p=route.path.point(s,path(s)),eye=route.path.point(d.s,d.x);
          points.push([620+(p.x-eye.x)*.88,198+(p.z-eye.z)*.88]);
        }else points.push([px(path(s)),py(s)]);
      }
      line(points,color,width);
    }
    c.translate(620,route.path?198:232);c.rotate(d.heading);
    line([[0,-29],[20,18],[0,11],[-20,18]],'#14376b',0,true);
    line([[0,-22],[14,13],[0,7],[-14,13]],'#fff',0,true);
    c.restore();
    rect(63,42,295,277,panel,10);
    label(route.title,210,87,28,ink,600);label(d.stage,210,151,37,ink,600,1,275);
    label('海拔 '+d.alt+' m',210,214,24,soft);label('剩余 '+d.remaining,210,267,24,accent,600);
  }
  let next=0,last='',dirty=true,powerOff=false;
  function refresh(time,drive,speed,rpm,night,force){
    if(!force && !dirty && time<next)return;
    next=time+0.1;
    const s=T.MathUtils.clamp(drive.s??0,0,LENGTH),x=drive.x??roadX(s);
    const kmh=Math.abs(speed)*3.6,gear=gearFor(speed,kmh,drive.engine);
    const {checking,off,sweep}=instrumentState(drive.engine);
    powerOff=off;
    const {clock,brake,lamps,branch,heading}=drive;
    if(music.started && music.song!==lastSong){
      library=true;
      lastSong=music.song;
      dirty=true;
    }
    changeMode=drive.changeMode;
    const key=[terrain,drive.power?.mode,drive.power?.descent,drive.power?.assisting,gear,off,sweep,drive.surface,Math.round(kmh),rpm.toFixed(1),Math.round(s),nav&&Math.round(x),nav&&heading.toFixed(2),branch,night,clock,brake,lamps,
      !nav&&library&&Math.floor(music.elapsed),music.playing,music.duration].join('/');
    if(!force && !dirty && key===last)return;
    last=key;dirty=false;
    const meters=route.distanceAt(s),total=route.distanceAt(LENGTH);
    const d={power:drive.power,s,x,checking,sweep:checking?sweep:null,surface:drive.surface,kmh,gear,rpm,clock,brake,lamps,branch,heading,meters,total,
      remaining:((total-meters)/1000).toFixed(2)+' km',alt:Math.round(route.altitude?.(s)??route.baseAltitude+roadY(s)),
      stage:(branch&&spurAt(s)?.name)||stages[stageAt(s)].name};
    theme=night?dark:light;
    rect(0,0,W,H,grad(0,H,['#171b22','#040509','#101117']));
    if(off){ map.needsUpdate=true; return; }
    for(const [i,icon] of ['⏻','＋','−','♪'].entries())label(icon,1026,112+i*69,24,'#a2a9b6');
    c.save();c.translate(LEFT,TOP);cluster(d);c.restore();
    c.save();c.translate(RIGHT,TOP);sidebar(clock);
    if(terrain&&d.power)terrainScreen(d);
    else if(nav) navigation(d);
    else if(library) playlist();
    else radio();
    c.restore();
    material.color.setScalar(night?0.56:1);
    map.needsUpdate=true;
  }
  function toggle(){
    dirty=true;terrain=false;nav=!nav;
    return nav?'行程导航':library?'本地音乐':'模拟电台';
  }
  // Coordinates come from a ray hit on the glass, independent of camera zoom.
  function press(uv){
    if(powerOff)return;
    const x=uv.x*W-RIGHT,y=(1-uv.y)*H-TOP;
    if(x<0||x>WIDTH||y<0||y>HEIGHT)return;
    if(x<52 && y>=270){terrain=!terrain;dirty=true;return;}
    if(terrain && x>=52){
      if(x>=78 && x<873 && y>=93 && y<271){
        const i=Math.floor((x-78)/265)+Math.floor((y-93)/89)*3;
        changeMode?.(Object.keys(modes)[i]);
      }else if(x>535 && y>=271)changeMode?.('hdc');
      dirty=true;return;
    }
    if(x<52 && y<120){
      terrain=false;
      if(y<63 && !nav)library=!library;
      nav=y>=63;
    }else if(!nav && y<78 && x>295 && x<710){
      if(x>424 && x<563)toggle();
      else library=x<=424;
    }else if(!nav && library){
      if(y>204 && y<268 && x>439 && x<722)music.command(x<532?'previous':x<628?'play':'next');
      else if(y>275 && y<324 && x>=305 && x<875){
        const i=music.pageStart+Math.floor((x-305)/190);
        if(i<music.songs.length)music.select(i);
      }
    }else if(!nav){
      let direction=0;
      if(x>220 && x<275 && y<78){
        const index=presets.includes(tuned)?presets.indexOf(tuned):presets.indexOf(null);
        if(index!==-1)presets[index]=presets[index]?null:tuned;
      }
      else if(x>290 && y>275 && y<323){
        const i=Math.floor((x-303)/73);
        if(i>=0&&i<8){
          if(presets[i]===tuned)presets[i]=null;
          else if(presets[i])tuned=presets[i];
          else presets[i]=tuned;
        }
      }else if(x>370 && x<790 && y>115 && y<195)direction=Math.sign(x-578);
      else if((x>60 && x<275 && y>252)||(x>465 && x<690 && y>204 && y<268)){
        const delta=x-(x<275?168:578);
        if(Math.abs(delta)<36)active=!active;
        else direction=Math.sign(delta);
      }
      if(direction){tuned=875+(tuned-875+direction+206)%206;active=true;}
    }
    dirty=true;
  }
  return {material,refresh,toggle,press};
}
