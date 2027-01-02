import catalog from '../data/namco-photos.json' with {type:'json'};

export async function createRoutePhotos({route,state,action,jump,assets,compare}){
  const {stops,photos}=catalog;
  const places=stops.map(stop=>{
    const images=photos.filter(f=>f.spot===stop.n&&Number.isSafeInteger(f.id));
    const lead=images.find(f=>f.id===stop.id);
    return {...stop,station:route.station(stop.m),images:[lead,...images.filter(f=>f!==lead)]};
  });
  if(!places.length||places.some(p=>!p.images[0]||!Number.isFinite(p.station)))throw Error('实拍目录缺少定位信息');
  const km=m=>(Math.round(m/10)/100).toFixed(2)+' km';
  const photoURL=p=>assets['namco-'+p.id+'.jpg'];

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
    <button class="field-split" aria-pressed="true">实景对照</button><label><input type="checkbox"> 途经时提示</label><button class="field-close">返回 ×</button></header>
    <div class="field-focus" aria-label="地标快速对照"></div>
    <div class="field-body"><nav aria-label="实拍观景点"></nav>
    <article><div class="field-pair"><section><canvas></canvas><b>游戏取景</b></section><figure><img alt=""><b>附近实拍</b><span class="field-missing" hidden>此设备没有安装实拍图，可查看下方原作。</span><button aria-label="上一张">‹</button><button aria-label="下一张">›</button></figure></div><div class="field-description"></div>
      <div class="field-text"><div><h3></h3><p></p><div class="field-credit"><span></span> · <a target="_blank" rel="noreferrer">原作</a> · <a target="_blank" rel="noreferrer"></a></div></div>
      <button class="field-go">从此处驾驶 →</button></div></article></div>`;
  document.body.append(dialog);
  const get=sel=>dialog.querySelector(sel);
  const tips=get('input'),previous=get('figure button'),next=get('figure button:last-child');
  const key='changthang.namco.prompts';
  tips.checked=true;
  try{tips.checked=localStorage.getItem(key)!=='off'}catch{}
  tips.onchange=()=>{try{localStorage.setItem(key,tips.checked?'on':'off')}catch{}};
  const split=get('.field-split'),panel=get('.field-pair');
  const shot=get('canvas'),description=get('.field-description');
  const tabs=places.map(p=>{
    const tab=document.createElement('button');
    tab.textContent=p.name;
    const tag=document.createElement('small');
    tag.textContent=km(p.m)+'　·　'+p.images.length+' 张';
    tab.append(tag);tab.onclick=()=>show(p,0);get('nav').append(tab);
    return tab;
  });
  let current,index,closest=places[0],last=null,timer,resume=false,go=false;
  const highlights=new Map([[52543326,'山口碑'],[56977910,'弯道镜'],[61701477,'湖盆公路'],[54470916,'湖岸雪峰'],[56977918,'接驳站'],[83335830,'扎西多寺'],[23470683,'半岛俯瞰']]);
  for(const [id,title] of highlights){
    const at=places.find(p=>p.images.some(f=>f.id===id));
    const b=document.createElement('button');b.textContent=title;b.dataset.focus=id;
    b.onclick=()=>show(at,at.images.findIndex(f=>f.id===id));
    get('.field-focus').append(b);
  }
  let request=0;
  function draw(){
    cancelAnimationFrame(request);
    const enabled=split.getAttribute('aria-pressed')==='true';
    panel.classList.toggle('single',!enabled);
    description.hidden=!enabled;
    if(!enabled)return;
    description.textContent='正在取景…';
    shot.style.visibility='hidden';
    request=requestAnimationFrame(()=>{
      if(!dialog.open)return;
      try{
        const {label,detail}=compare(current.images[index],current,shot);
        description.textContent=label+'　·　'+detail;
        shot.style.visibility='';
      }catch(e){description.textContent='游戏取景失败，可继续浏览实拍。';console.error(e)}
    });
  }
  split.onclick=()=>{split.setAttribute('aria-pressed',String(split.getAttribute('aria-pressed')!=='true'));draw()};
  function show(place,n){
    current=place;index=(n+place.images.length)%place.images.length;
    const photo=place.images[index];
    tabs.forEach((t,i)=>t.setAttribute('aria-pressed',String(places[i]===current)));
    for(const b of get('.field-focus').children)b.setAttribute('aria-pressed',String(+b.dataset.focus===photo.id));
    const img=get('figure img');
    img.alt=photo.name;
    get('.field-missing').hidden=!!photoURL(photo);
    img.hidden=!photoURL(photo);
    if(!img.hidden)img.src=photoURL(photo);
    draw();
    previous.hidden=next.hidden=place.images.length<2;
    get('h3').textContent=photo.name+'　'+(index+1)+' / '+place.images.length;
    const region=!Number.isFinite(photo.offset)||photo.offset>500;
    get('figure b').textContent=region?'区域参考':'附近实拍';
    get('p').textContent=region?'终点周边 · 机位未核实':'实地参考约 '+km(photo.meters)+'　·　精华约 '+km(photo.drive)+'　·　距线约 '+photo.offset+' m';
    get('.field-credit span').textContent=photo.author+'　'+photo.date;
    const [source,terms]=dialog.querySelectorAll('a');
    source.href=photo.source.startsWith('https://commons.wikimedia.org/wiki/')?photo.source:'https://commons.wikimedia.org/';
    terms.href=photo.terms.startsWith('https://creativecommons.org/')?photo.terms:'https://creativecommons.org/';
    terms.textContent=photo.license;
    const end=route.station(photo.meters)>route.length-500;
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
  card.querySelector('.field-peek').onclick=()=>open(last||closest);
  card.querySelector('.field-hide').onclick=dismiss;
  previous.onclick=()=>show(current,index-1);
  next.onclick=()=>show(current,index+1);
  get('.field-close').onclick=()=>dialog.close();
  get('.field-go').onclick=()=>{go=true;dialog.close()};
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();show(current,index+(e.key==='ArrowLeft'?-1:1));
    }
  };
  dialog.onclose=()=>{
    cancelAnimationFrame(request);
    if(go){
      last=null;
      const s=route.station(current.images[index].meters);
      jump(Math.max(0,Math.min(route.length-500,s-55)));
    }
    else if(resume&&state.paused&&!document.hidden)action('pause');
  };
  function present(place){
    const image=place.images[0];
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
    if(tips.checked&&photoURL(near.images[0])&&near!==last&&Math.abs(near.station-s)<=115){
      dismiss();last=near;present(near);
    }
  };
  update.showing=()=>dialog.open;
  return update;
}
