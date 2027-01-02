import {chromium} from 'playwright';
import {serveSource} from './dev.mjs';
import {writeFile,mkdir} from 'node:fs/promises';
// Run the normal game loop, including the HUD, controls and local save code.
// Each run uses a fresh browser profile on a random loopback port.
const folder=(process.env.BENCH_DIR||'.tools/bench')+'/';
const version=process.argv[2]||'live';
const seconds=Number(process.env.SAMPLE_SECONDS||10);
if(!Number.isInteger(seconds)||seconds<10||seconds>1800)throw Error('Expected 10–1800 seconds');
if(!/^[a-z0-9_-]+$/i.test(version))throw Error('Invalid test name');
await mkdir(folder,{recursive:true});
const local=process.env.LOCAL_TANK!=='0';
const host=await serveSource({local,source:process.env.SOURCE});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--mute-audio']}).catch(e=>{host.close();throw e;});
try{
  const width=Number(process.env.WIDTH||1920),height=Number(process.env.HEIGHT||1080);
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  const err=[];
  page.on('pageerror',e=>{err.push(e.message);console.error(e.message.slice(0,160))});
  page.on('console',m=>{if(m.type()==='error')err.push(m.text().slice(0,160))});
  const alignment=process.env.ALIGNMENT||'scenic';
  const sector=process.env.ROAD||'namco';
  if(!/^[a-z0-9]+$/.test(sector))throw Error('Invalid route id');
  const slot=['original','scenic'].includes(alignment)?sector+'-v6-'+alignment:sector;
  await page.addInitScript(({key,slot,s})=>localStorage.setItem(key,JSON.stringify({[slot]:{s}})),{key:local?'changthang.local.v1':'changthang.journey.v1',slot,s:Number(process.env.START||12450)});
  const resolution=process.env.RESOLUTION==='auto'?'auto':'fixed';
  const optics=process.env.OPTICS==='native'?'native':'film';
  const quality=['medium','high','ultra'].includes(process.env.QUALITY)?process.env.QUALITY:'high';
  const url=host.url+'?drive=1&route='+sector+'&alignment='+alignment+'&car=tank300&weather=clear&time=day&resolution='+resolution+'&quality='+quality+'&optics='+optics;
  const navigation=await page.goto(url,{timeout:120000});
  await page.waitForSelector('#loader.done',{state:'attached',timeout:110000});
  const run=await page.evaluate(()=>{
    const g=document.querySelector('#view').getContext('webgl2');
    return {title:document.title,url:location.search,version:navigator.userAgent,visibility:document.visibilityState,film:g.getExtension('EXT_color_buffer_float')!==null,gpu:g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),width:g.drawingBufferWidth,height:g.drawingBufferHeight,tests:[]}
  });
  run.launch=new URL(navigation.url()).search;
  console.log(JSON.stringify(run));
  if((optics==='film'&&!run.film)||run.visibility!=='visible'||(resolution==='fixed'&&(run.width!==width||run.height!==height))||/swiftshader|software/i.test(run.gpu))throw Error('Environment');
  await page.keyboard.press('j');
  await page.waitForFunction(()=>Number(document.querySelector('#speed').innerText)>=42,undefined,{timeout:30000});
  if(resolution==='auto')await page.waitForTimeout(6200);
  for(const mode of (process.env.ONLY_DRIVER==='1'?['cabin']:['cabin','passenger','chase'])){
    if(mode==='chase')await page.keyboard.press('c');
    if(mode==='passenger')await page.keyboard.press('z');
    await page.waitForTimeout(1750);
    const d=await page.evaluate(async({mode,seconds})=>{
      const speed=()=>document.querySelector('#speed').innerText;
      const raf=()=>new Promise(r=>requestAnimationFrame(()=>r(performance.now())));
      const start=await raf(),from=speed(),times=[];
      let prev=start;
      while(prev-start<seconds*1000){
        const now=await raf();times.push(now-prev);prev=now;
      }
      const g=document.querySelector('#view').getContext('webgl2');
      return {mode,from,to:speed(),buffer:[g.drawingBufferWidth,g.drawingBufferHeight],frames:times.length,ms:Math.round(prev-start),fps:+(times.length*1000/(prev-start)).toFixed(2),p95Ms:+[...times].sort((a,b)=>a-b)[Math.ceil(.95*times.length)-1].toFixed(2),gl:g.getError(),times};
    },{mode,seconds});
    const {times,...summary}=d;console.log(JSON.stringify(summary));
    if(d.gl||err.length||!(d.to>0))throw Error('Failed driving check '+JSON.stringify({summary,err}));
    run.tests.push(d);
    await writeFile(folder+version+'.json',JSON.stringify(run,null,2));
    await page.screenshot({path:folder+version+'-'+mode+'.png'});
  }
  // Historical revisions have no built-in readout.
  const badge=page.locator('#performance-readout');
  if(await badge.count()){
    await page.keyboard.press('F3');
    await page.waitForFunction(()=>document.querySelector('#performance-readout').textContent.includes('FPS'),undefined,{timeout:5000});
    const expected=await page.locator('#view').evaluate(v=>v.width+' × '+v.height);
    if(!await badge.isVisible()||!(await badge.textContent()).includes(expected))throw Error('Readout does not match backing buffer');
    console.log('Readout',await badge.textContent());
    await page.keyboard.press('F3');
    if(await badge.isVisible())throw Error('Readout failed to hide');
  }
}finally{host.close();await browser.close()}
