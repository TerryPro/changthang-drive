import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdir} from 'node:fs/promises';
import {serveSource} from './dev.mjs';
import {featureNames} from '../highlights.js';
const local=process.argv.includes('--local-tank'),full=process.argv.includes('--full');
const dir=process.env.CHANGTHANG_OUT||process.cwd();
const out=process.env.CHANGTHANG_QA||'.tools/v5';
await mkdir(out,{recursive:true});
let source=pathToFileURL(dir+'/'+(local?'羌塘无人区-V7.1.2写实版.html':'羌塘无人区.html')).href;
let server,host;
const errors=[];
const direct=process.argv.includes('--source');
const browser=await chromium.launch({channel:'chrome',args:direct?['--enable-gpu']:['--enable-unsafe-swiftshader']});
try{
  if(direct){
    host=await serveSource({local});
    source=host.url;
  }else if(full){
    server=spawn(process.execPath,[dir+(local?'/full-local':'/full')+'/serve.mjs','--headless'],{env:{...process.env,PORT:local?'51876':'51877'},windowsHide:true});
    source=String((await once(server.stdout,'data'))[0]).trim();
  }
  const page=await browser.newPage({viewport:{width:1180,height:690}});
  page.setDefaultTimeout(90000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack?.slice(0,440))});
  page.on('console',m=>{if(m.type()==='error'){console.error(m.text().slice(0,1250));errors.push(m.text().slice(0,250))}});
  page.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(source))errors.push('external request')});
  const shot=async name=>{
    const err=await page.evaluate(()=>{game.step(.1);game.render();return game.renderer.getContext().getError()});
    assert.equal(err,0);
    await page.screenshot({animations:'disabled',path:out+'/'+(full?'full-':local?'private-':'standard-')+name+'.jpg',quality:92});
    assert.deepEqual(errors,[]);
  };
  const click=selector=>page.locator(selector).click();
  const ready=async(id)=>{
    await page.goto(source+'?test&save&alignment=highlights&route='+id+'&car=tank300&weather=clear&time=day'+(full?'&quality=high':''),{timeout:120000});
    await page.waitForFunction(()=>!!window.game,null,{timeout:120000});
    const meta=await page.evaluate(()=>[game.route.id,game.route.distanceAt(game.route.length),game.route.highlight,document.querySelectorAll('[data-route]').length]);
    assert.deepEqual(meta,[id,20000,true,7]);console.log('loaded',id,meta[1]);
  };
  await ready('namco');
  await page.evaluate(()=>{game.reset(12450);game.step(.2);});
  await shot('lake');
  await click('.tools [data-action="routes"]');await shot('lineup');
  await click('#routes .primary');
  if(!full){
    await page.keyboard.press('Tab');
    await click('[data-section="4"]');
    if(local)await click('#panels button:first-child');
    await click('#aids button:nth-child(3)');await shot('garage');await click('#tour-close');
    await page.evaluate(()=>{game.step(.95);game.configure('paint','white');});
    if(local)assert(await page.evaluate(()=>game.car.getObjectByName('driverDoor').rotation.y<-.7));
    await shot('doors');
    await page.keyboard.press('Tab');await click('#walk-out');await click('[data-kit=pitch]');
    assert(await page.evaluate(()=>game.drive.camp),'no clearing');
    await shot('camp');
    await click('[data-kit=tent]');await click('[data-kit=snap]');
    await page.keyboard.press('e');
    await page.keyboard.press('Tab');await click('[data-section="5"]');
    assert.equal(await page.locator('#postcards a').count(),1);
    const download=page.waitForEvent('download');
    await click('#save-tour');
    const file=await download;
    assert(file.suggestedFilename().endsWith('.json'));
    const exported=await file.path();
    await page.evaluate(()=>{game.tour.cfg.fuel=1;});
    const reloaded=page.waitForEvent('load');
    await page.locator('#tour input[type=file]').setInputFiles(exported);
    await reloaded;
    await page.waitForFunction(()=>window.game?.state.ready);
    assert(await page.evaluate(()=>game.tour.cfg.fuel>1 && game.drive.s>12000),'imported journey');
    await page.keyboard.press('Tab');
    await click('[data-section="0"]');await click('#film-mode');
    assert(await page.evaluate(()=>{game.step(16);return !!game.state.film&&game.state.drone===1}));
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{game.action('autopilot');game.action('camera');game.reset(12450);});
    console.log('PASS walk, camp, postcards, export, cinematic shots');
    for(const weather of ['blizzard','storm','dust','hail','regional']){
      const result=await page.evaluate(w=>{
        game.configure('weather',w);
        if(w==='storm')game.drive.elapsed=9.62;
        game.step(w==='blizzard'?9:.12);game.render();
        return [game.drive.sky.dust,game.drive.snowpack,game.drive.sky.hail,game.drive.sky.flash];
      },weather);
      console.log(weather,result);
      if(weather==='blizzard'){assert(result[1]>.3);await shot(weather);}
      if(weather==='storm')assert(result[3]>.4);
      if(weather==='dust')assert(result[0]===1);
      if(weather==='hail')assert(result[2]===1);
    }
    await page.evaluate(()=>{game.configure('weather','clear');game.configure('time','dusk');game.configure('quality','ultra');});
    await shot('ultra');
    await page.evaluate(()=>{game.configure('quality','medium');game.action('passenger');game.step(6);});
    assert(await page.evaluate(()=>game.drive.speed>3&&game.state.passenger));
    await shot('passenger');
    await page.evaluate(()=>{game.action('autopilot');game.reset(game.route.length-35);game.action('driver');game.step(26);});
    assert(await page.evaluate(()=>game.state.finished&&game.tour.cfg.legs===0));
  }
  if(process.argv.includes('--all')){
    for(const [i,id] of featureNames.entries()){
      if(id==='namco')continue;
      await ready(id);
      await page.evaluate(i=>{game.reset([9490,5560,9120,14300,10100,14750,4170][i]);game.step(.2);game.action('hud')},i);
      await shot(id);
    }
  }
  assert.deepEqual(errors,[]);console.log('PASS highlights',local,full);
}finally{await browser.close();server?.kill();host?.close()}
