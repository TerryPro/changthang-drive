// Isolated WebView2 integration test. Only the test process gets this disposable
// profile and loopback debugger. The game itself never opens a listening port.
import {chromium} from 'playwright';
import {workspace} from './workspace.mjs';
import {copyFile,readFile,readdir,mkdir,stat} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
import atlas from '../data/atlas.json' with {type:'json'};
const privateCar=process.argv.includes('--local-tank');
const dir=process.env.CHANGTHANG_WINDOWS||os.tmpdir();
const qa=process.env.CHANGTHANG_QA||dir;
const work=await workspace(dir,'check-');
const temp=work.dir;
const folder=path.join(temp,'单文件 测试');
const userData=path.join(temp,'webview');
await mkdir(folder);await mkdir(qa,{recursive:true});
const app=path.join(folder,'高原旅途.exe');
await copyFile(path.resolve(process.env.CHANGTHANG_OUT||'.',privateCar?'羌塘无人区-V7.1.1高清写实版.exe':'羌塘无人区-V7.1.1高清基础版.exe'),app);
const proc=spawn(app,[],{cwd:folder,windowsHide:true,env:{...process.env,WEBVIEW2_USER_DATA_FOLDER:userData,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port=0 --mute-audio --disable-background-timer-throttling --disable-renderer-backgrounding'}});
let browser;
try{
  console.log('Isolated EXE',proc.pid,(await stat(app)).size);
  const target=path.join(userData,'EBWebView','DevToolsActivePort');
  let port;
  for(let i=0;i<140&&!port;i++){
    assert.equal(proc.exitCode,null,'premature process exit');
    try{port=parseInt(await readFile(target,'utf8'),10);}catch{await wait(250);}
  }
  assert(port,'missing WebView2 controller');
  browser=await chromium.connectOverCDP('http://127.0.0.1:'+port);
  const ctx=browser.contexts()[0];
  const page=ctx.pages()[0]||await ctx.waitForEvent('page',{timeout:15000});
  page.setDefaultTimeout(90000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message.slice(0,180));console.error(errors.at(-1))});
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text().slice(0,290));console.error(errors.at(-1));}});
  page.on('response',r=>{if(r.status()>=400)console.log(r.status(),r.url().split('/').pop().slice(0,47))});
  const shot=async k=>page.screenshot({path:path.join(qa,(privateCar?'exe':'public-exe')+'-'+k+'.jpg'),quality:90,timeout:35000});
  await page.waitForURL('https://changthang.invalid/**');
  console.log('WebView2 running',await page.title());
  await page.waitForFunction(()=>document.querySelector('#view') && (document.querySelector('#loader').hidden||document.querySelector('#loader').classList.contains('done')||getComputedStyle(document.querySelector('#loader')).visibility==='hidden'),null,{timeout:95000}).catch(async e=>{
    console.log(await page.evaluate(()=>[document.querySelector('#loader')?.className,document.querySelector('#loader-text')?.textContent]));
    await shot('load');throw e;
  });
  console.log('PASS normal startup');
  const enter=async (route,alignment)=>{
    await page.goto('https://changthang.invalid/?test&save&route='+route+'&alignment='+alignment+'&quality=medium&time=day',{timeout:135000});
    await page.waitForFunction(()=>!!window.game,null,{timeout:135000});
    assert(await page.evaluate(({route,privateCar})=>game.route.id===route&&!!game.car.getObjectByName('tank300')?.userData.localTank===privateCar,{route,privateCar}));
  };
  await enter('namco','highlights');
  const info=await page.evaluate(()=>{
    game.reset(4100);game.action('driver');game.step(5);game.render();
    const gl=game.renderer.getContext();
    return [game.drive.s,game.drive.speed,gl.getError(),document.querySelectorAll('#music-list button').length];
  });
  console.log('drive',info);assert(info[0]>4101&&info[1]>1&&info[2]===0);
  const songs=privateCar?(await readdir('music')).filter(s=>/\.mp3$/i.test(s)):[];
  assert.equal(info[3],3+songs.length);
  const ms=await page.evaluate(async()=>{
    const names=Array.from(document.querySelectorAll('#music-list button'));
    const audio=document.querySelector('#soundtrack');
    const times=[];
    audio.preload='metadata';
    for(const b of names){
      b.click();audio.load();
      const url=audio.src;
      const resp=await fetch(url,{headers:{Range:'bytes=10-99'}});
      if(resp.status!==206||(await resp.arrayBuffer()).byteLength!==90)throw Error('byte range failure');
      if(audio.readyState<1)await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error('audio metadata timeout #'+(times.length+1))),18000);
        audio.onloadedmetadata=()=>{clearTimeout(timer);resolve()};audio.onerror=()=>reject(new Error('invalid media '+(times.length+1)));
      });
      times.push(audio.duration);
    }
    return times;
  });
  assert(ms.every(t=>t>0));console.log('PASS seekable audio',ms.length);
  await page.evaluate(()=>game.action('atlas'));
  await page.waitForSelector('#panorama[data-ready=true]');
  await shot('map');
  assert(await page.evaluate(()=>Number.parseFloat(document.querySelector('#discovered').textContent)>0));
  await page.evaluate(()=>{
    const p=document.querySelector('#panorama'),rect=p.getBoundingClientRect();
    document.querySelector('#map-plus').click();
    if(p.clientWidth<rect.width*1.4)throw Error('zoom');
    document.querySelector('#map-reset').click();
  });
  const select=page.locator('#panorama');
  await select.evaluate(c=>c.scrollIntoView({block:'center'}));
  await page.waitForTimeout(350);
  const box=await select.boundingBox();
  const track=atlas.namco.trace;
  const i=track.findIndex(q=>q[2]>=10000),p=track[i-1],q=track[i];
  const t=(10000-p[2])/(q[2]-p[2]);
  const clickX=box.x+box.width*(p[0]+t*(q[0]-p[0]))/1800;
  const clickY=box.y+box.height*(p[1]+t*(q[1]-p[1]))/1440;
  console.log('map',box,await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.id,[clickX,clickY]));
  await page.mouse.click(clickX,clickY);
  await page.waitForSelector('#map-selection:not([hidden])',{timeout:5000});
  await page.locator('#map-go').click({timeout:5000});
  const km=await page.evaluate(()=>game.route.distanceAt(game.drive.s));
  assert(Math.abs(km-10000)<120);
  console.log('PASS click to drive',km);
  await enter('glacier','geo');
  await page.evaluate(()=>game.action('atlas'));
  await page.waitForSelector('#panorama[data-ready=true]');
  assert.equal(await page.locator('#atlas-title').textContent(),'然乌湖谷');
  assert.deepEqual(errors,[]);assert.deepEqual(await readdir(folder),['高原旅途.exe']);
  console.log('PASS single EXE and switched route');
}finally{
  if(browser)await browser.close().catch(()=>{});
  if(proc.exitCode===null){
    const ended=new Promise(done=>proc.once('exit',done));
    proc.kill();await ended;
  }
  await work.clean();
}
