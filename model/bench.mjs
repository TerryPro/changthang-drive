// Fixed-workload hardware benchmark: actual requestAnimationFrame intervals,
// fixed simulation steps to keep the road, steering, and pixel dimensions equal.
import {chromium} from 'playwright';
import {writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {serveSource} from './dev.mjs';

const out=process.env.BENCH_DIR||'.tools/bench';
const [tag='current',...modes]=process.argv.slice(2);
if(!/^[a-z0-9_-]+$/i.test(tag))throw Error('Invalid test name');
const width=Number(process.env.WIDTH||1280),height=Number(process.env.HEIGHT||720);
const route=process.env.ROAD||'namco',at=Number(process.env.START||12450);
const sampleCount=Number(process.env.FRAMES||120);
const rounds=Number(process.env.ROUNDS||2);
const views=modes.length?modes:['chase','cabin'];
if(views.some(v=>!['chase','cabin','passenger'].includes(v)))throw Error('Expected chase, cabin or passenger');
if(![width,height,sampleCount,rounds].every(n=>Number.isInteger(n)&&n>0))throw Error('Invalid benchmark size');
const alignment=process.env.ALIGNMENT||'scenic';
const quality=process.env.QUALITY||'high';
await mkdir(out,{recursive:true});
const host=await serveSource({local:process.env.LOCAL_TANK!=='0',source:process.env.SOURCE,port:0});
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-gpu','--disable-backgrounding-occluded-windows','--mute-audio']}).catch(e=>{host.close();throw e;});
try{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  page.setDefaultTimeout(160000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message.slice(0,350))});
  page.on('console',m=>{if(m.type()==='error'){console.log('ERROR',m.text().slice(0,520));errors.push(m.text().slice(0,220));}});
  page.on('response',r=>{if(r.status()>=400)console.log('ERR',r.url().slice(0,130))});
  const url=host.url+'?test&route='+route+'&alignment='+alignment+'&car=tank300&weather=clear&time=day&resolution=fixed&quality='+quality+'&optics=film';
  const start=performance.now();
  await page.goto(url);
  await page.waitForFunction(()=>window.game||document.querySelector('#loader.failed'));
  if(errors.length)throw Error(errors[0]);
  const report=await page.evaluate(()=>{
    const {renderer,settings}=game,g=renderer.getContext(),ext=g.getExtension('WEBGL_debug_renderer_info');
    return {url:location.search,title:document.title,gpu:g.getParameter(ext.UNMASKED_RENDERER_WEBGL),resolution:[g.drawingBufferWidth,g.drawingBufferHeight],
      visibility:document.visibilityState,version:navigator.userAgent,settings,tests:[],shadow:game.scene.children.find(o=>o.isDirectionalLight&&o.castShadow)?.shadow.mapSize.x,film:renderer.extensions.has("EXT_color_buffer_float")};
  });
  report.startupMs=Math.round(performance.now()-start);
  console.log('setup',report.gpu,report.resolution,report.startupMs,report.visibility);
  if(/swiftshader|llvmpipe|software/i.test(report.gpu)||report.visibility!=='visible'||report.resolution.join('x')!==width+'x'+height)throw Error('Invalid benchmark environment');
  if(report.settings.resolution!=='fixed'||report.settings.quality!==quality||report.settings.optics!=='film'||!report.film)throw Error('Unexpected quality');
  for(let r=0;r<rounds;r++)for(const mode of r%2?[...views].reverse():views){
    const result=await page.evaluate(async({mode,at,sampleCount})=>{
      const {renderer,drive,camera}=game,gl=renderer.getContext();
      game.reset(at);game.action(mode==='passenger'?'passenger':'driver');
      if(mode==='chase')game.action('camera');
      if(!game.state.autopilot||game.state.cockpit!==(mode!=='chase'))throw Error('Failed to start '+mode);
      game.step(5.2);
      const raf=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(performance.now())));
      const tick=()=>{game.step(1/30);game.render()};
      const warm=30;
      for(let i=0;i<warm;i++){await raf();tick();}
      const times=[],cpu=[],sim=[],gpu=[],triangles=[],calls=[];
      const ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
      const pending=[];
      const collect=()=>{
        while(pending.length&&gl.getQueryParameter(pending[0],gl.QUERY_RESULT_AVAILABLE)){
          const q=pending.shift();
          if(!gl.getParameter(ext.GPU_DISJOINT_EXT))gpu.push(gl.getQueryParameter(q,gl.QUERY_RESULT)/1e6);
          gl.deleteQuery(q);
        }
      };
      let last=await raf();
      for(let i=0;i<sampleCount;i++){
        if(ext)collect();
        const q=ext&&i%6===0?gl.createQuery():null;
        if(q)gl.beginQuery(ext.TIME_ELAPSED_EXT,q);
        const a=performance.now();game.step(1/30);sim.push(performance.now()-a);
        game.render();cpu.push(performance.now()-a);
        if(q){gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push(q)}
        triangles.push(renderer.info.render.triangles);calls.push(renderer.info.render.calls);
        const now=await raf();times.push(now-last);last=now;
      }
      if(ext)collect();
      for(const q of pending)gl.deleteQuery(q);
      const img=()=>{game.render();return renderer.domElement.toDataURL('image/png').split(',')[1]};
      const avg=values=>values.reduce((a,b)=>a+b,0)/values.length;
      const round=v=>Math.round(v*100)/100;
      const profile={};
      const original=renderer.renderBufferDirect;
      renderer.renderBufferDirect=function(cam,scene,geo,material,obj,group){
        const pass=material.isMeshDepthMaterial?'shadow':cam===camera?'scene':cam.isOrthographicCamera?'post':'other';
        const name=(obj.name||obj.parent?.name||material.name||obj.type).replace(/-\d+$/,'');
        const stats=profile[pass+' '+name]??={count:0,tris:0};
        const pre=this.info.render.triangles;
        original.call(this,cam,scene,geo,material,obj,group);
        stats.count++;stats.tris+=Math.max(0,this.info.render.triangles-pre);
      };
      const png=img();renderer.renderBufferDirect=original;
      return {mode,meters:round(drive.s),speed:round(drive.speed*3.6),fps:round(1000/avg(times)),meanMs:round(avg(times)),
        p95Ms:round([...times].sort((a,b)=>a-b)[Math.ceil(.95*times.length)-1]),cpuMs:round(avg(cpu)),simulationMs:round(avg(sim)),
        gpuMs:gpu.length?round(avg(gpu)):null,draws:Math.round(avg(calls)),triangles:Math.round(avg(triangles)),glError:gl.getError(),profile,times,png};
    },{mode,at,sampleCount});
    const {png,times,profile,...brief}=result;
    console.log(JSON.stringify(brief));
    if(brief.glError||errors.length)throw Error(errors[0]||'GL '+brief.glError);
    await writeFile(path.join(out,tag+'-'+r+'-'+mode+'.png'),Buffer.from(png,'base64'));
    report.tests.push({...brief,profile,times});
    await writeFile(path.join(out,tag+'.json'),JSON.stringify(report,null,2));
  }
}finally{await browser.close();host.close();}
