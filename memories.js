import {route,stageAt,stages,LENGTH} from './route.js';
import {featureNames} from './highlights.js';

function download(data,name){
  const a=document.createElement('a');a.download=name;
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
export function memories(journal,state,d,save,toast){
  const key=journal.key+'.postcards';
  let album=[],last=-1;
  try{album=JSON.parse(localStorage.getItem(key))||[];}catch{}
  const valid=a=>typeof a?.image==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(a.image)&&typeof a.caption==='string';
  album=Array.isArray(album)?album.filter(valid).slice(0,12):[];
  function capture(canvas){
    const c=document.createElement('canvas');c.width=480;c.height=270;
    const ratio=Math.min(canvas.width/480,canvas.height/270);
    c.getContext('2d').drawImage(canvas,(canvas.width-480*ratio)/2,(canvas.height-270*ratio)/2,480*ratio,270*ratio,0,0,480,270);
    const meters=route.distanceAt(Math.max(0,Math.min(d.s,LENGTH)));
    const caption=[route.title,stages[stageAt(d.s)].name,(meters/1000).toFixed(1)+' km',d.sky.clock].join(' · ');
    album.unshift({caption,image:c.toDataURL('image/jpeg',.83)});
    album.length=Math.min(album.length,12);
    if(journal.stored)try{localStorage.setItem(key,JSON.stringify(album))}catch{toast('浏览器空间不足，相片已暂存')};
  }
  function panel(el){
    el.innerHTML='<div class="v4row"><button id="save-tour">导出存档</button><button id="load-tour">导入存档</button><input type="file" accept=".json" hidden></div><p>保留最近 12 张旅行照片。点击缩略图保存。导入前会下载当前存档的备份。</p><div id="postcards"></div><output></output>';
    for(const card of album){
      const a=document.createElement('a'),img=new Image();
      a.download=card.caption+'.jpg';a.href=img.src=card.image;a.append(img,card.caption);el.querySelector('#postcards').append(a);
    }
    const exportSave=()=>{
      save();
      const journey=JSON.parse(localStorage.getItem(journal.key));
      if(!journey)throw Error('浏览器未开放存档');
      download({version:5,journey,album},'羌塘旅行-'+Date.now()+'.json');
    };
    const status=el.querySelector('output');
    el.querySelector('#save-tour').onclick=()=>{try{exportSave()}catch(e){status.textContent=e.message}};
    const file=el.querySelector('input');
    el.querySelector('#load-tour').onclick=()=>file.click();
    file.onchange=async()=>{
      if(!file.files[0])return;
      try{
        if(file.files[0].size>4200000)throw Error('文件过大');
        const data=JSON.parse(await file.files[0].text());
        const j=data.journey;
        if(data.version!==5||!['lake','glacier','tanggula',...featureNames].includes(j?.route)||
          !Array.isArray(data.album)||data.album.length>12||!data.album.every(valid)||
          !j.settings||!j.tour)throw Error('请选择 V5 旅行存档');
        exportSave();
        const before=localStorage.getItem(journal.key),old=localStorage.getItem(key);
        try{
          localStorage.setItem(key,JSON.stringify(data.album));
          localStorage.setItem(journal.key,JSON.stringify(j));
        }catch(error){
          localStorage.setItem(journal.key,before);
          if(old)localStorage.setItem(key,old);else localStorage.removeItem(key);
          throw error;
        }
        state.importing=true;
        const url=new URL(location.href);
        for(const k of ['route','passage',...Object.keys(j.settings)])url.searchParams.delete(k);
        url.searchParams.set('drive','1');
        location.replace(url.href);
      }catch(e){status.textContent='导入失败 · '+e.message;}
    };
  }
  return {panel,capture,auto(canvas){
    const i=stageAt(d.s);
    if(!state.film||i===last||d.s-stages[i].s<270)return;
    last=i;capture(canvas);
  }};
}
