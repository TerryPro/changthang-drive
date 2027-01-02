import {sourceKind,sourceLink} from '../field-evidence.js';
import {photoNotes,studies} from '../photo-notes.js';
import fieldViews from '../data/field-views.json' with {type:'json'};
import {landmarkPose} from '../range-sites.js';
import {fixedViews} from '../namco-views.js';
import others from '../data/range-photos.json' with {type:'json'};
import {stationRecords,satelliteImages} from '../range-reference.js';
import catalog from '../data/namco-photos.json' with {type:'json'};

export async function createRoutePhotos({route,state,action,jump,assets,compare,restore}){
  const extra=!!route.sheet.ranges;
  const stops=extra?stationRecords():catalog.stops;
  const photos=extra?others[route.id]:catalog.photos;
  const satellite=extra?satelliteImages(assets['control-'+route.id+'.bin']):null;
  const title=extra?route.title:'纳木错东岸';
  const places=stops.map(stop=>{
    const images=photos.filter(f=>f.spot===stop.n&&!f.area&&Number.isSafeInteger(f.id));
    const lead=stop.sample??images.find(f=>f.id===stop.id);
    return {...stop,station:route.station(stop.m),images:[lead,...images.filter(f=>f!==lead)]};
  });
  if(!places.length||places.some(p=>!p.images[0]||!Number.isFinite(p.station)))throw Error('实拍目录缺少定位信息');
  const km=m=>(Math.round(m/10)/100).toFixed(2)+' km';
  const photoURL=p=>assets[(extra?'range-':'namco-')+p.id+'.jpg'];

  // A map window may be kilometres away from the nearest photo assigned
  // to its group. Trigger the card only at the recorded photo chainage.
  const prompts=extra?photos.filter(p=>sourceKind(p)==='landscape'&&photoURL(p)).map(p=>({
    station:route.station(p.meters),place:places[p.spot-1],image:p,m:p.meters,name:p.name
  })):places;
  const root=document.getElementById('ui');
  const button=document.createElement('button');
  button.id='field-open';button.className='tool map-tool';
  button.title='沿途实拍';button.setAttribute('aria-label','沿途实拍');
  button.innerHTML='<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="3"/><circle cx="16" cy="9" r="2"/><path d="m3 17 6-6 6 6 3-3 4 4"/></svg><span>实拍</span>';
  root.querySelector('.tools').prepend(button);
  const card=document.createElement('aside');
  card.id='field-card';card.hidden=true;
  card.innerHTML='<button class="field-peek"><img alt=""><strong></strong><span></span><small></small></button><button class="field-hide" aria-label="收起实拍">×</button>';
  root.append(card);
  const dialog=document.createElement('dialog');
  dialog.id='field-dialog';dialog.setAttribute('aria-label','纳木错东岸沿途实拍');
  dialog.innerHTML=`<header><div><small>羌塘驾驶　/　纳木错东岸</small><h2>沿途实拍</h2></div>
    <button class="field-split" aria-pressed="true">实景对照</button><button class="field-stack" aria-pressed="false">叠图</button><label><input type="checkbox"> 途经时提示</label><button class="field-close">返回 ×</button></header>
    <div class="field-focus" aria-label="地标快速对照"></div>
    <div class="field-body"><nav aria-label="实拍观景点"></nav>
    <article><div class="field-chooser"><select aria-label="按机位选照片"></select><button class="field-exif" type="button" aria-pressed="false" hidden>原片机位</button><small></small></div>
    <div class="field-pair"><section><canvas></canvas><b>游戏取景</b></section><figure><img alt=""><b>附近实拍</b><span class="field-missing" hidden>此设备没有安装实拍图，可查看下方原作。</span><button aria-label="上一张">‹</button><button aria-label="下一张">›</button></figure></div>
      <div class="field-tuning" hidden>
        <label>实拍 <input type="range" min="0" max="100" value="50" aria-label="实拍不透明度"><output>50%</output></label>
        <label>缩放 <input type="range" min="60" max="220" value="100" aria-label="实拍缩放"><output>100%</output></label>
        <button class="field-reset">复位</button><span>拖动照片对齐地标</span>
      </div><div class="field-description"></div>
      <div class="field-text"><div><h3></h3><p></p><div class="field-credit"><span></span> · <a target="_blank" rel="noreferrer">原作</a> · <a target="_blank" rel="noreferrer"></a><a class="field-track" target="_blank" rel="noreferrer" hidden>　GPS 轨迹 ↗</a></div></div>
      <button class="field-go">从此处驾驶 →</button></div></article></div>`;
  dialog.setAttribute('aria-label',title+'沿途实拍');
  dialog.querySelector('header small').textContent='羌塘驾驶　/　'+title;
  if(extra)dialog.querySelector('h2').textContent='沿线对照';
  document.body.append(dialog);
  const get=sel=>dialog.querySelector(sel);
  const tips=get('input'),previous=get('figure button'),next=get('figure button:last-child');
  const key='changthang.'+route.id+'.prompts';
  tips.checked=true;
  try{tips.checked=localStorage.getItem(key)!=='off'}catch{}
  tips.onchange=()=>{try{localStorage.setItem(key,tips.checked?'on':'off')}catch{}};
  const split=get('.field-split'),panel=get('.field-pair');
  const shot=get('canvas'),description=get('.field-description');
  const tabs=places.map(p=>{
    const tab=document.createElement('button');
    tab.textContent=p.name;
    const tag=document.createElement('small');
    const count=extra?p.images.filter(f=>!f.control&&sourceKind(f)==='landscape').length:0;
    tag.textContent=km(p.m)+'　·　'+(extra?'卫星'+(count?' + '+count+' 张路景':''):p.images.length+' 张');
    tab.append(tag);tab.onclick=()=>show(p,0);get('nav').append(tab);
    return tab;
  });
  let current,index,closest=places[0],last=null,timer,resume=false,go=false;
  const highlights=extra?new Map(places.filter((p,i)=>[0,4,9,14,19].includes(i)).map(p=>[p.id,p.name])):new Map([[52543326,'山口碑'],[56977910,'弯道镜'],[61701477,'湖盆公路'],[54470916,'湖岸雪峰'],[56977918,'接驳站'],[83335830,'扎西多寺'],[23470683,'半岛俯瞰']]);
  if(extra)for(const [id,[,,name]] of Object.entries(landmarkPose[route.id]??{}))highlights.set(+id,name);
  for(const [id,title] of highlights){
    const at=places.find(p=>p.images.some(f=>f.id===id));
    const b=document.createElement('button');b.textContent=title;b.dataset.focus=id;
    b.onclick=() => show(at,at.images.findIndex(f=>f.id===id));
    if(extra&&id>0)get('.field-focus').prepend(b);
    else get('.field-focus').append(b);
  }
  const features=new Map((fieldViews[route.id]??[]).map(([k,...entry])=>[k,entry]));
  for(const [id,[name]] of features){
    const place=places.find(p=>p.images.some(f=>f.id===id));
    if(!place)continue;
    const b=get('[data-focus="'+id+'"]')??document.createElement('button');
    b.textContent=name;b.dataset.focus=id;
    b.onclick=()=>show(place,place.images.findIndex(f=>f.id===id));
    get('.field-focus').prepend(b);
  }
  const guide=document.createElement('a');
  guide.className='field-guide';guide.target='_blank';guide.rel='noreferrer';guide.hidden=true;
  const fieldLinks=document.createElement('div');
  fieldLinks.className='drive-sources';
  get('.field-credit').append(guide,fieldLinks);
  function references(photo){
    const index=extra?photo.control?photo.spot:null:photo.id;
    const groups=photoNotes[route.id]?.[index]??[];
    fieldLinks.replaceChildren();fieldLinks.hidden=!groups.length;
    if(!groups.length)return;
    const next=document.createElement('button'),link=document.createElement('a');
    link.target='_blank';link.rel='noreferrer';link.className='drive-original';
    next.type='button';next.hidden=groups.length===1;
    const label=document.createTextNode('自驾参考 · 机位待核　');
    let i=0;
    function updateReference(){
      const [title,kind,author,fragment,n]=groups[i];
      link.href='https://bbs.8264.com/thread-'+fragment;
      link.textContent=title+' ↗';
      link.title=kind+' · '+author+' · 楼内图 '+n+'，仅参考外观';
      next.textContent='下一组 '+(i+1)+'/'+groups.length;
    }
    next.onclick=()=>{i=(i+1)%groups.length;updateReference()};
    fieldLinks.append(label,link,next);updateReference();
  }
  const stack=get('.field-stack'),tuning=get('.field-tuning'),select=get('select');
  const exif=get('.field-exif');
  const aerial=document.createElement('button');
  aerial.className='field-aerial';aerial.type='button';aerial.textContent='俯视';aerial.hidden=true;
  aerial.setAttribute('aria-pressed','false');
  exif.after(aerial);
  const near=document.createElement('button');
  near.type='button';near.className='field-sight';near.hidden=true;
  aerial.after(near);
  let study=null;
  function clearStudy(){
    study=null;near.textContent='近看地标';near.setAttribute('aria-pressed','false');
  }
  near.onclick=()=>{
    if(study)clearStudy();
    else{
      study=studies[route.id]?.[current.images[index].id];
      near.textContent='返回对照';near.setAttribute('aria-pressed','true');
      aerial.setAttribute('aria-pressed','false');aerial.textContent='俯视';
      exif.setAttribute('aria-pressed','false');
      stacked=false;split.setAttribute('aria-pressed','true');
    }
    reset();draw();
  };
  const aerialMode=()=>aerial.getAttribute('aria-pressed')==='true';
  aerial.onclick=()=>{
    clearStudy();
    const active=!aerialMode();aerial.setAttribute('aria-pressed',String(active));aerial.textContent=active?'道路取景':'俯视';
    if(!active)stacked=false;
    split.setAttribute('aria-pressed','true');reset();draw();
  };
  const image=get('figure img'),alpha=get('[aria-label="实拍不透明度"]'),zoom=get('[aria-label="实拍缩放"]');
  const groups=[extra?'固定取景 · 含北向卫星图':'固定取景','沿线记录','区域参考',...(photos.some(p=>p.track?.derived)?['轨迹估位 · 待核实']:[])].map(s=>{
    const g=document.createElement('optgroup');g.label=s;select.append(g);return g;
  });
  const region={name:'区域参考',images:photos.filter(f=>f.area&&!f.track?.derived)};
  const estimate={name:'轨迹估位',images:photos.filter(f=>f.track?.derived).sort((a,b)=>a.track.at-b.track.at)};
  const collections=[...places,region,estimate];
  if(extra){
    for(const [label,go] of [
      ['路景实拍 '+photos.filter(f=>sourceKind(f)==='landscape').length+' 张',()=>{
        const ground=f=>!f.control&&sourceKind(f)==='landscape';
        const picked=places.filter(p=>p.images.some(ground)).sort((a,b)=>Math.abs(a.m-(current.m??closest.m))-Math.abs(b.m-(current.m??closest.m)))[0];if(picked)show(picked,picked.images.findIndex(ground));
      }],
      ['区域参考 '+region.images.length+' 张',()=>show(region,0)],
      ...(estimate.images.length?[['轨迹估位 '+estimate.images.length+' 张',()=>show(estimate,0)]]:[])
    ]){
      const b=document.createElement('button');b.textContent=label;b.onclick=go;b.disabled=label.includes(' 0 张');
      get('.field-focus').append(b);
    }
  }
  for(const p of collections)for(const f of p.images){
    const o=new Option((f.track?.derived?'[待核] '+km(f.track.meters)+'　':f.area?'':km(f.meters)+'　')+(f.subject==='detail'?'[生态] ':'')+f.name+
      (f.camera?.azimuth!=null&&f.camera?.east!=null?'　· EXIF':''),String(f.id));
    groups[f.control||fixedViews.includes(f.id)?0:f.track?.derived?3:f.area?2:1].append(o);
  }
  select.onchange=()=>{
    const p=collections.find(p=>p.images.some(f=>f.id===+select.value));
    show(p,p.images.findIndex(f=>f.id===+select.value));
  };
  let dx=0,dy=0,anchor;
  function align(){
    image.style.setProperty('--shift','translate('+dx+'px,'+dy+'px) scale('+(+zoom.value/100)+')');
    image.style.setProperty('--opacity',+alpha.value/100);
    alpha.nextElementSibling.textContent=alpha.value+'%';
    zoom.nextElementSibling.textContent=zoom.value+'%';
  }
  function reset(){
    dx=dy=0;anchor=null;zoom.value=100;alpha.value=50;align();
  }
  alpha.oninput=zoom.oninput=align;get('.field-reset').onclick=reset;
  image.draggable=false;
  image.onpointerdown=e=>{
    if(tuning.hidden||e.button!==0)return;
    e.preventDefault();anchor=[e.clientX-dx,e.clientY-dy,e.pointerId];image.setPointerCapture(e.pointerId);
  };
  image.onpointermove=e=>{
    if(anchor?.[2]!==e.pointerId)return;
    dx=Math.max(-image.width*.8,Math.min(image.width*.8,e.clientX-anchor[0]));
    dy=Math.max(-image.height*.8,Math.min(image.height*.8,e.clientY-anchor[1]));align();
  };
  image.onlostpointercapture=()=>{anchor=null};
  let request=0,stacked=false;
  function draw(){
    cancelAnimationFrame(request);
    delete shot.dataset.fit;
    const photo=current.images[index];
    const sourcePose=exif.getAttribute('aria-pressed')==='true';
    const enabled=!photo.area&&photo.subject!=='detail'&&split.getAttribute('aria-pressed')==='true';
    if(photo.area&&(document.activeElement===split||document.activeElement===stack))select.focus({preventScroll:true});
    stack.disabled=!!study||!!photo.area||photo.subject==='detail'||(!photo.control&&!photoURL(photo));
    split.disabled=!!photo.area||photo.subject==='detail';
    const overlay=enabled&&stacked&&!stack.disabled;
    stack.setAttribute('aria-pressed',String(overlay));
    panel.classList.toggle('field-layer',overlay);
    tuning.hidden=!overlay;
    panel.classList.toggle('single',!enabled);
    panel.classList.toggle('study',!!study);
    get('.field-go').hidden=!!study||!!photo.area||photo.subject==='detail';
    description.hidden=!enabled;
    get('section b').textContent=aerialMode()?'游戏俯视 · 北向上':'游戏取景';
    if(!enabled){shot.style.visibility='';return;}
    description.textContent='正在取景…';
    shot.style.visibility='hidden';
    request=requestAnimationFrame(()=>{
      if(!dialog.open)return;
      try{
        const {label,detail,yaw,pitch,fov,altitude,fit}=compare(current.images[index],current,shot,sourcePose,aerialMode(),study);
        if(fit)shot.dataset.fit=JSON.stringify(fit);
        description.textContent=label+'　·　'+detail+(fit?'　'+fit.count+' 点构图偏差 RMS '+fit.rms+'%（画面对角线）':'');
        get('.field-chooser small').textContent=aerialMode()?'北向上　·　边长 1.92 km　·　10 m 采样':(sourcePose?'按原片定位　':'游戏估算　')+Math.round(altitude)+' m　朝向 '+yaw.toFixed(1)+'°　仰角 '+pitch.toFixed(1)+'°　视场 '+Number(fov.toFixed(1))+'°';
        shot.style.visibility='';
      }catch(e){description.textContent='游戏取景失败，可继续浏览实拍。';console.error(e)}
    });
  }
  exif.onclick=()=>{
    clearStudy();
    exif.setAttribute('aria-pressed',String(exif.getAttribute('aria-pressed')!=='true'));
    split.setAttribute('aria-pressed','true');reset();draw();
  };
  stack.onclick=() => {
    stacked=stack.getAttribute('aria-pressed')!=='true';
    if(stacked&&current.images[index].control&&!aerialMode()){
      aerial.setAttribute('aria-pressed','true');aerial.textContent='道路取景';
      split.setAttribute('aria-pressed','true');draw();return;
    }
    if(split.getAttribute('aria-pressed')!=='true'){
      split.setAttribute('aria-pressed','true');draw();return;
    }
    stack.setAttribute('aria-pressed',String(stacked));
    panel.classList.toggle('field-layer',stacked);
    tuning.hidden=!stacked;
  };
  split.onclick=()=>{clearStudy();split.setAttribute('aria-pressed',String(split.getAttribute('aria-pressed')!=='true'));draw()};
  function show(place,n){
    current=place;index=(n+place.images.length)%place.images.length;
    const photo=place.images[index];
    clearStudy();near.hidden=!studies[route.id]?.[photo.id];
    reset();select.value=String(photo.id);
    aerial.hidden=!photo.control;
    aerial.setAttribute('aria-pressed',String(!!photo.control&&stacked));
    aerial.textContent=aerialMode()?'道路取景':'俯视';
    exif.hidden=!Number.isFinite(photo.camera?.east)||!Number.isFinite(photo.camera?.azimuth)||!!photo.area;
    exif.setAttribute('aria-pressed','false');
    get('.field-chooser small').textContent=photo.area?'外观参考 · 无对应游戏机位':'';
    tabs.forEach((t,i)=>t.setAttribute('aria-pressed',String(places[i]===current)));
    for(const b of get('.field-focus').children)b.setAttribute('aria-pressed',String(+b.dataset.focus===photo.id));
    const img=get('figure img');
    img.alt=photo.name;
    get('.field-missing').hidden=!!photoURL(photo);
    img.hidden=!photoURL(photo);
    if(photo.control){
      img.hidden=true;img.removeAttribute('src');get('.field-missing').hidden=true;
      satellite(photo.spot).then(src=>{
        if(current.images[index]!==photo)return;
        img.src=src;img.hidden=false;
      }).catch(e=>{if(current.images[index]===photo)get('.field-missing').hidden=false;console.error(e)});
    }else if(!img.hidden)img.src=photoURL(photo);
    draw();
    previous.hidden=next.hidden=place.images.length<2;
    get('h3').textContent=photo.name+'　'+(index+1)+' / '+place.images.length;
    const nearby=Number.isFinite(photo.offset)&&photo.offset<=500;
    get('figure b').textContent=photo.area?'区域参考':fixedViews.includes(photo.id)?'历史实拍':nearby?'附近实拍':'区域参考';
    get('p').textContent=nearby?'实地参考约 '+km(photo.meters)+'　·　精华约 '+km(photo.drive)+'　·　距线约 '+photo.offset+' m':
      Number.isFinite(photo.offset)?'湖区参考　·　距线约 '+photo.offset+' m':'寺院外观参考　·　原机位未核实';
    if(photo.area)get('p').textContent=photo.area+'　·　仅供外观参考';
    get('p').textContent+=Number.isFinite(photo.lat)?'　·　'+photo.lat.toFixed(5)+'°N '+photo.lon.toFixed(5)+'°E':'　·　原照未提供坐标';
    if(photo.control){
      get('figure b').textContent='卫星合成 · 北向上';
      get('p').textContent=km(photo.meters)+'　·　'+photo.lat.toFixed(5)+'°N '+photo.lon.toFixed(5)+'°E　·　独立地貌参考';
    }
    if(photo.subject==='detail'){
      get('figure b').textContent='生态参考';
      get('.field-chooser small').textContent='仅用于生态与材质观察，不计作道路机位';
    }
    if(photo.accuracy)get('p').textContent+='　·　定位精度约 '+photo.accuracy+' m';
    get('.field-go').hidden=!!photo.area||photo.subject==='detail';
    const metadata=photo.camera;
    if(metadata){
      const details=['相机 '+metadata.time.replace('T',' ')];
      if(metadata.altitude)details.push('GPS 高程 '+metadata.altitude+' m');
      if(metadata.azimuth!=null)details.push('校正朝向 '+metadata.azimuth+'°');
      if(metadata.mm35)details.push('等效 '+metadata.mm35+' mm');
      get('p').append(document.createElement('br'),details.join('　·　'));
    }
    const track=photo.track,link=get('.field-track');
    link.hidden=true;link.removeAttribute('href');
    if(track&&/^https:\/\/www\.openstreetmap\.org\/user\/[\w%-]+\/traces\/\d+$/.test(track.source)){
      link.href=track.source;link.hidden=false;
      if(track.derived){
        get('figure b').textContent='轨迹估位 · 待核';
        get('.field-chooser small').textContent='原片无坐标，无法确认相机时差';
        get('p').textContent=track.time.replace('T',' ')+'　·　推算里程约 '+km(track.meters)+'　·　时刻前后 60 秒轨迹偏移最大 '+track.motion60+' m。仅供参考。';
      }else{
        get('p').append('　·　同一时刻轨迹距原片约 '+Math.round(track.gap)+' m');
      }
    }
    get('.field-credit span').textContent=photo.author+'　来源页 '+photo.date;
    references(photo);
    const entry=features.get(photo.id);
    guide.hidden=true;guide.removeAttribute('href');
    if(entry?.[1]&&/^\d+(?:-\d+)?$/.test(entry[1])){
      guide.href='https://www.8264.com/youji/'+entry[1]+'.html';
      guide.textContent='　8264 外观参考 ↗';
      guide.title=entry[2]+' · '+entry[3]+'。仅作外观参考，原机位未核实。';
      guide.hidden=false;
    }
    const [source,terms]=dialog.querySelectorAll('a');
    source.href=photo.control?photo.source:sourceLink(photo)??'https://commons.wikimedia.org/';
    terms.href=photo.terms.startsWith('https://creativecommons.org/')?photo.terms:'https://creativecommons.org/';
    terms.textContent=photo.license;
    const end=!photo.area&&Number.isFinite(photo.meters)&&route.station(photo.meters)>route.length-500;
    get('.field-go').textContent=end?'从终点前 500 米出发':'从取景点前出发 →';
    get('.field-go').title=end?'为抵达终点留出 500 米驾驶距离':'从取景点前约 55 米重新出发';
  }
  const dismiss=()=>{card.hidden=true;clearTimeout(timer)};
  function open(place){
    if(dialog.open||state.paused||state.choosing||state.photo||state.atlas||state.touring)return;
    dismiss();show(place,0);go=false;resume=!state.finished;
    if(resume)action('pause');
    dialog.showModal();get('.field-close').focus();
  }
  button.onclick=()=>open(closest);
  const revisit=document.createElement('button');
  revisit.className='link';revisit.textContent='回看沿途实拍';revisit.onclick=()=>open(places.at(-1));
  document.getElementById('arrive-walk').after(revisit);
  window.addEventListener('driveback',e=>{
    if(dialog.open){e.preventDefault();e.stopImmediatePropagation();dialog.close()}
  },true);
  card.querySelector('.field-peek').onclick=()=>{
    const p=last?.place||last||closest,photo=last?.image;
    open(p);
    if(extra&&dialog.open&&photo)show(p,p.images.indexOf(photo));
  };
  card.querySelector('.field-hide').onclick=dismiss;
  previous.onclick=()=>show(current,index-1);
  next.onclick=()=>show(current,index+1);
  get('.field-close').onclick=()=>dialog.close();
  get('.field-go').onclick=()=>{if(!current.images[index].area&&current.images[index].subject!=='detail'){go=true;dialog.close()}};
  // A reference-only image disables the active comparison button. In
  // Chromium focus can then fall to body, outside the modal's key path.
  window.addEventListener('keydown',e=>{
    if(!dialog.open||e.key!=='Escape')return;
    e.preventDefault();e.stopImmediatePropagation();dialog.close();
  },true);
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(['INPUT','SELECT'].includes(e.target.tagName))return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();show(current,index+(e.key==='ArrowLeft'?-1:1));
    }
  };
  dialog.onclose=()=>{
    cancelAnimationFrame(request);
    restore();
    if(go&&!current.images[index].area){
      last=null;
      const s=route.station(current.images[index].meters);
      jump(Math.max(0,Math.min(route.length-500,s-55)));
    }
    else if(resume&&state.paused&&!document.hidden)action('pause');
  };
  function present(place){
    const image=place.image??place.images.find(f=>!f.control&&photoURL(f));if(!image)return;
    const img=card.querySelector('img');
    img.src=photoURL(image);
    card.querySelector('strong').textContent=place.name;
    card.querySelector('span').textContent='附近实拍　·　约 '+km(place.m);
    card.querySelector('small').textContent=image.author+' · '+image.license;
    card.hidden=false;
    timer=setTimeout(dismiss,state.passenger?9500:6000);
  }
  const update=(s,blocked)=>{
    if(blocked){if(!card.hidden)dismiss();return}
    let near=places[0];
    for(const p of places)if(Math.abs(p.station-s)<Math.abs(near.station-s))near=p;
    closest=near;
    if(last&&Math.abs(s-last.station)>320){dismiss();last=null}
    if(!tips.checked||last||!prompts.length)return;
    let candidate=prompts[0];
    for(const p of prompts)if(Math.abs(p.station-s)<Math.abs(candidate.station-s))candidate=p;
    if(Math.abs(candidate.station-s)<=115){
      dismiss();last=candidate;present(candidate);
    }
  };
  update.showing=()=>dialog.open;
  return update;
}
