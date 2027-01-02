// The entry module must stay independent of route.js, Three and game-assets.
// Only the selected settings are committed, before importing the simulation.
import {mobile,setDeparture,options,defaultOption,journalKey,journalSlot,readJournal} from './preferences.js';
import {highlights} from './highlights.js';
import {bookRoutes,createRoutePicker} from './route-picker.js';
import {createGamepad} from './gamepad.js';

const $=id=>document.getElementById(id);
const url=new URL(location.href),params=url.searchParams;
const launcher=$('launch'),loader=$('loader');
const posters=typeof __COVERS__==='undefined'?{}:__COVERS__;
const poster=(id,car)=>{
  const file='cover-'+id+'-'+car+'.webp';
  return posters[file]||'media/'+file;
};
const trips=rows=>rows.map(([id,title,en,km,desc])=>({id,title,en,km,desc}));
const survey=trips([
  ['namco','纳木错东岸','NAM CO',60,'翻越那根拉山口，沿高山草场驶向湖岸。'],
  ['wild','羌塘荒原','CHANGTHANG',40,'穿过双湖以北的砾石荒原，远望高原冰川。'],
  ['g109','G109 青藏线','HOH XIL',60,'循青藏铁路南行，穿越五道梁的辽阔草地。'],
  ['g318','G318 川藏线','LULANG',42,'从色季拉山脊驶入鲁朗河谷的冷杉林。'],
  ['g219','G219 新藏线','RUTOG',44,'穿过日土的红褐山谷，抵达班公错东湾。'],
  ['everest','珠峰景观路','EVEREST',40,'沿发卡弯翻越加吾拉山口，回望层叠山路。'],
  ['kailash','冈仁波齐','KAILASH',48,'从巴嘎出发，遥望神山与玛旁雍错。'],
]);
const collections={
  scenic:survey,original:survey,
  highlights:highlights.map(([id,title,en,,desc])=>({id,title,en,km:20,desc})),
  classic:trips([
    ['lake','羌塘无人区','CHANGTHANG',20,'从湖岸砂石路启程，经牧场和盐滩驶向北岸垭口。'],
    ['tanggula','青藏公路','TANGGULA',20,'沿高原公路爬升，从河谷驶向唐古拉山口。'],
    ['glacier','冰川公路','GLACIER',20,'经过针叶林与蓝冰壁，穿越雪冠垭口。'],
  ]),
  geo:trips([
    ['lake','纳木错南岸','NAM CO',20,'沿纳木错南岸穿过湖滨草原。'],
    ['tanggula','唐古拉山口','TANGGULA',20,'沿青藏公路穿越高海拔分水岭。'],
    ['glacier','然乌湖谷','RANWU',20,'沿然乌湖谷向西，在林海和湖岸间穿行。'],
  ]),
};
const catalogue=alignment=>collections[alignment];
let started=false;
$('reload').onclick=()=>{
  const back=new URL(location.href);
  for(const key of ['drive','passage','resumeAt','test','save'])back.searchParams.delete(key);
  location.replace(back.href);
};

async function drive(trip={}){
  if(started)return;
  started=true;
  document.body.dataset.phase='loading';
  launcher.inert=true;
  const art=$('journey-art').style.backgroundImage;
  if(art){
    loader.style.setProperty('--departure-view',art);
    loader.classList.add('has-view');
  }
  $('loader-text').textContent='正在启动驾驶引擎';
  if(params.has('drive')){
    params.delete('drive');
    try{history.replaceState(null,'',url)}catch{}
  }
  try{
    const game=await import('./main.js');
    await game.start(trip);
    if(loader.classList.contains('done')){
      document.body.dataset.phase='driving';
      launcher.remove();
    }
  }catch(error){
    console.error(error);
    loader.classList.add('failed');
    $('loader-title').textContent='场景未能载入';
    $('loader-text').textContent=error.message;
    $('reload').hidden=false;
  }
}

function choose(){
  const saved=readJournal(journalKey(false));
  const setting=(k,fallback)=>{
    const v=params.get(k)??saved.settings?.[k];
    return typeof v==='string'&&Object.hasOwn(options[k].values,v)?v:fallback;
  };
  let id=params.get('route')??saved.route;
  const legacy=collections.classic.some(r=>r.id===id);
  let alignment=setting('alignment',legacy?'classic':'scenic');
  if(params.has('route')&&!params.has('alignment')&&legacy!==['classic','geo'].includes(alignment))
    alignment=legacy?'classic':'scenic';
  let book,list;
  const lastTrip=new Map();
  let mode=alignment==='original'?'original':'scenic',seat='manual';
  const prefs={},dialog=$('preflight'),gallery=$('destinations');
  const signal=new AbortController();
  const selected=(selector,key,value)=>{
    for(const el of launcher.querySelectorAll(selector))el.setAttribute('aria-pressed',String(el.dataset[key]===value));
  };
  for(const [key,opt] of Object.entries(options)){
    if(key==='alignment')continue;
    prefs[key]=setting(key,defaultOption(key,alignment));
    if(key==='car')continue;
    let select=$('launch-'+key);
    if(!select){
      const label=document.createElement('label');
      label.textContent=opt.label;
      select=document.createElement('select');select.id='launch-'+key;
      label.append(select);$('other-options').append(label);
    }
    for(const [k,v] of Object.entries(opt.values))select.add(new Option(v,k));
    select.value=prefs[key];
    select.onchange=()=>{
      prefs[key]=select.value;
      if(key==='weather'){
        const cloud='<path d="M7 17a5 5 0 1 1 1-10 6 6 0 0 1 11 3 3.5 3.5 0 0 1 0 7Z"/>';
        const drop='<path d="m9 19-1 2m6-2-1 2m6-2-1 2"/>';
        select.previousElementSibling.innerHTML=select.value==='clear'
          ?'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>'
          :cloud+(['rain','storm','hail','blizzard','snow'].includes(select.value)?drop:'');
      }
    };
    select.onchange();
  }
  const current=()=>list.find(item=>item.route.id===id);
  function details(){
    const item=current();
    const {title,en,km,desc}=item.route;
    const number=String(list.indexOf(item)+1).padStart(2,'0');
    alignment=item.alignment;
    const length=alignment==='original'?km:20;
    const record=saved[journalSlot(id,alignment)];
    const resume=Number.isFinite(record?.s)&&record.s>1&&record.s<=length*1000;
    $('launch-modes').hidden=book!=='survey';
    $('launch-region').textContent=en;
    $('launch-name').textContent=title;
    $('launch-description').textContent=desc;
    $('launch-length').textContent=(book==='survey'?'实地 ':book==='free'?'精选 ':'路线 ')+km+' km';
    $('launch-drive-length').textContent='驾驶 '+length+' km';
    $('launch-drive-length').parentElement.hidden=book!=='survey';
    $('launch-duration').textContent='约 '+Math.round(length*60/50)+' 分钟';
    $('launch-duration').title='按平均时速 50 km/h 估算全程，不含停车';
    $('selection-count').textContent=number+' / '+String(list.length).padStart(2,'0');
    $('launch-resume').hidden=!resume;
    if(resume){
      const ref=record.reference;
      $('save-summary').textContent=Number.isFinite(ref)&&ref>0?'上次到达 '+(ref<1000?Math.round(ref)+' m':(ref/1000).toFixed(2)+' km'):'已保存上次进度';
    }
    $('depart').querySelector('span').textContent=resume?'继续行程':'开始驾驶';
    $('journey-art').style.backgroundImage='url("'+poster(id,prefs.car)+'")';
    selected('[data-mode]','mode',mode);
    selected('[data-seat]','seat',seat);
    selected('[data-vehicle]','vehicle',prefs.car);
    selected('[data-trip]','trip',id);
    $('loader-title').textContent=title;
  }
  function centerCard(){
    const el=gallery.querySelector('[aria-pressed=true]');
    gallery.scrollLeft+=el.getBoundingClientRect().left-gallery.getBoundingClientRect().left+(el.offsetWidth-gallery.clientWidth)/2;
  }
  function populate(next,history){
    if(book){
      lastTrip.set(book,id);
      id=lastTrip.get(next);
    }
    book=next;
    list=bookRoutes(book,mode,catalogue);
    if(!current())id=list[0].route.id;
    $('gallery-label').textContent=history?'历史路线库':'选择路线';
    gallery.replaceChildren();
    for(const {route:{id:key,title:name}} of list){
      const button=document.createElement('button');
      button.dataset.trip=key;
      const img=new Image();img.alt='';img.decoding='async';
      img.src=poster(key,'thumb');
      const span=document.createElement('span');span.textContent=name;
      button.append(img,span);
      gallery.append(button);
    }
    details();
    centerCard();
  }
  function changeRoute(key){
    id=key;details();
    centerCard();
  }
  function depart(fresh){
    if(started)return;
    for(const [key,v] of Object.entries({...prefs,route:id,alignment}))params.set(key,v);
    if(picker.inLibrary)params.set('library','1');
    else params.delete('library');
    // A file URL may disallow replacing the current query, so also pass
    // the choices directly to journal.js before it reads its preferences.
    setDeparture(params);
    try{history.replaceState(null,'',url)}catch{}
    signal.abort();
    drive({fresh,seat});
  }
  function show(help){
    $('preflight-title').textContent=help?'操作指南':'驾驶与画面设置';
    $('other-options').hidden=help;
    $('driving-guide').hidden=!help;
    dialog.showModal();
  }
  launcher.onclick=e=>{
    const button=e.target.closest('button');
    if(!button)return;
    const d=button.dataset;
    if(d.trip){changeRoute(d.trip);return}
    if(d.mode){
      mode=d.mode;
      list=bookRoutes(book,mode,catalogue);
    }
    if(d.vehicle)prefs.car=d.vehicle;
    if(d.seat)seat=d.seat;
    if(d.mode||d.vehicle||d.seat)details();
  };
  $('depart').onclick=()=>depart(false);
  $('fresh-ride').onclick=()=>depart(true);
  $('launch-help').onclick=()=>show(true);
  $('launch-settings').onclick=()=>show(false);
  $('preflight-close').onclick=$('preflight-done').onclick=()=>dialog.close();
  $('launch-full').hidden=mobile||!document.fullscreenEnabled;
  $('launch-full').onclick=async()=>{
    try{
      if(document.fullscreenElement)await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    }catch{ $('launch-full').hidden=true }
  };
  const picker=createRoutePicker($('collections'),alignment,id,params.get('library')==='1',populate);

  if(mobile){
    launcher.querySelector('.launch-brand b').textContent='V7.1.1 移动版';
    $('other-options').prepend(...['steering','haptics','limit','quality','resolution','showFPS']
      .map(key=>$('launch-'+key).parentElement));
    $('driving-guide').innerHTML=`
      <dt>转向</dt><dd>拖动左下方向盘，松手回正。可在设置中切换按键或重力感应。</dd>
      <dt>重力感应</dt><dd>横握手机，向左或向右倾斜转向。轻触左下的水平仪重新校准。</dd>
      <dt>加减速</dt><dd>按住右侧油门或刹车，停稳后再按刹车倒车。</dd>
      <dt>看风景</dt><dd>在车外拖动环视，双指缩放。开启自动驾驶可以切换主副驾。</dd>
      <dt>返回</dt><dd>用系统返回手势关闭面板或暂停，再选「保存并返回选程」。</dd>`;
    window.addEventListener('driveback',e=>{
      if(dialog.open){dialog.close();e.preventDefault()}
      else if(picker.inLibrary){backToBooks();e.preventDefault()}
    },{signal:signal.signal});
  }
  function backToBooks(){
    picker.back();
    $('collections').querySelector('[aria-pressed=true]').focus();
  }
  // Native buttons and selects handle tab/enter/touch. The directional pad
  // uses the same controls and does not activate a held button on arrival.
  document.addEventListener('keydown',e=>{
    if(dialog.open||e.target.matches('select')||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.key==='Escape'&&picker.inLibrary)return backToBooks();
    if(e.key==='Enter'&&e.target===document.body){e.preventDefault();if(!e.repeat)depart(false)}
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();
      changeRoute(list[(list.indexOf(current())+(e.key==='ArrowRight'?1:-1)+list.length)%list.length].route.id);
    }
  },{signal:signal.signal});
  const pad=createGamepad(signal.signal);
  const poll=()=>{
    if(started)return;
    const hit=pad.poll().pressed;
    if(hit.size){
      const controls=[...(dialog.open?dialog:launcher).querySelectorAll('button,select')].filter(e=>e.getClientRects().length);
      const el=controls.includes(document.activeElement)?document.activeElement:dialog.open?controls[0]:$('depart');
      const dx=Number(hit.has(15))-Number(hit.has(14)),dy=Number(hit.has(13))-Number(hit.has(12));
      if(hit.has(1)&&dialog.open)dialog.close();
      else if(hit.has(1)&&picker.inLibrary)backToBooks();
      else if(el.tagName==='SELECT'&&dx){
        el.selectedIndex=(el.selectedIndex+dx+el.length)%el.length;el.onchange();
      }else if(dx||dy)controls[(controls.indexOf(el)+(dy||dx)+controls.length)%controls.length].focus();
      else if(hit.has(0)){
        if(el.tagName==='SELECT'){
          el.selectedIndex=(el.selectedIndex+1)%el.length;
          el.onchange();
        }else el.click();
      }
    }
    requestAnimationFrame(poll);
  };
  if(navigator.getGamepads)requestAnimationFrame(poll);
}
if(params.has('test')||params.get('drive')==='1'||params.has('passage')||params.has('resumeAt'))drive();
else choose();
