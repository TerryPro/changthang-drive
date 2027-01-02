async function verify(cfg){
 if(window.__selfTesting)return;
 window.__selfTesting=true;
 const log=s=>window.runtime.EventsEmit('drive:check',s);
 const $=s=>document.querySelector(s);
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const ensure=(x,msg)=>{if(!x)throw Error(msg)};
 async function wait(check,what,limit=100000){
   const until=Date.now()+limit;
   while(!check()){
     if($('#loader.failed'))throw Error($('#loader-text')?.textContent||'loader failure');
     ensure(Date.now()<until,'timeout '+what);await sleep(110);
   }
 }
 const key=code=>document.dispatchEvent(new KeyboardEvent('keydown',{code,bubbles:true,cancelable:true}));
 const routes=(cfg.routes||'g318,namco,wild,g109,g219,everest,kailash').split(',');
 const enter=i=>location.assign('/?test&save&car=tank300&alignment=scenic&weather=clear&time=day&quality=high&optics=film&resolution=fixed&route='+routes[i]);
 try{
   const id=new URL(location.href).searchParams.get('route');
   log('CHECK '+(id||'launcher')+' '+location.origin);
   if(!id){
     await wait(()=>$('#depart')&&$('#destinations button'),'launcher',20000);
     ensure(window.__DRIVE_SONGS__.length===cfg.count+Number(cfg.resume),'playlist size');
     if(cfg.resume){
       ensure(localStorage.getItem('drive.persist')==='saved','missing local save');
       const res=await fetch('/music/'+encodeURIComponent('旅途 #01 新歌曲.mp3'),{headers:{Range:'bytes=0-99'}});
       ensure(res.status===206&&(await res.arrayBuffer()).byteLength===100,'external music');
       log('PASS persistence + external MP3');
       log('COMPLETE');return;
     }
     key('F1');
     await wait(()=>$('#desktop-notice pre')?.innerText.length>1800,'credits',8000);
     $('#desktop-notice button').click();
     $('#destinations [data-trip=g318]').click();
     $('#launch-cars [data-vehicle=tank300]').click();
     $('#depart').click();
     await wait(()=>$('#loader.done'),'normal startup');
     await sleep(350);key('KeyJ');
     await wait(()=>Number($('#speed').innerText)>10,'automatic driving',30000);
     $('#btn-side-map').click();await sleep(650);key('KeyZ');await sleep(300);key('KeyP');
     log('PASS real startup, autopilot '+$('#speed').innerText+' km/h');
     const tracks=[...document.querySelectorAll('#music-list button')],song=$('#soundtrack');
     ensure(tracks.length===cfg.count+3,'built-in songs');
     for(const [i,b] of tracks.entries()){
       b.click();song.muted=true;song.preload='metadata';song.load();
       const resp=await fetch(song.src,{headers:{Range:'bytes=10-99'}});
       ensure(resp.status===206&&(await resp.arrayBuffer()).byteLength===90,'Range '+i+' '+resp.status);
       await wait(()=>song.readyState>=1||song.error,'audio '+i,15000);
       ensure(!song.error&&Number.isFinite(song.duration)&&song.duration>0,'decode '+i);
     }
     log('PASS '+tracks.length+' tracks, decode and byte ranges');
     enter(0);return;
   }
   await wait(()=>window.game,'route '+id);
   const g=window.game;
   g.reset(g.route.station(7000));g.action('driver');g.step(4);g.render();
   const gl=g.renderer.getContext();
   ensure(g.route.id===id&&g.drive.speed>0&&gl.getError()===0,'drive '+id);
   ensure(!!g.car.getObjectByName('tank300')?.userData.localTank===cfg.private,'car variant');
   if(id==='g318'){
     log('frame:'+gl.canvas.toDataURL('image/jpeg',.91).split(',')[1]);
     const ext=gl.getExtension('WEBGL_debug_renderer_info');
     if(ext)log('GPU '+gl.getParameter(ext.UNMASKED_RENDERER_WEBGL));
   }
   $('#field-open').click();await wait(()=>$('#field-dialog[open]'),'field');
   const img=$('#field-dialog figure img');
   await wait(()=>!img.hidden&&img.hasAttribute('src'),'satellite ready',20000);
   await img.decode();
   ensure(img.naturalWidth>0,'image width');
   await wait(()=>$('#field-dialog canvas').style.visibility!=='hidden','compare');
   $('#field-dialog .field-close').click();await sleep(350);
   g.action('atlas');await wait(()=>$('#panorama[data-ready=true]'),'map',35000);
   ensure(gl.getError()===0,'WebGL '+id);
   log('PASS route '+id+' + image + map');
   const index=routes.indexOf(id);
   ensure(index>=0,'unknown route');
   if(index+1<routes.length){enter(index+1);return}
   localStorage.setItem('drive.persist','saved');log('COMPLETE');
 }catch(e){log('FAIL '+e.message.slice(0,230))}
}
