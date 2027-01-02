// Exercise the same offline files copied into the APK. No live phone or player saves.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../.tools/android-web/',import.meta.url));
const local=existsSync(path.join(root,'media','private-vehicle.glb'));
assert(existsSync(path.join(root,'index.html')),'请先运行 npm run android 或 npm run android:local');
assert.notEqual(existsSync(path.join(root,'media','tank-parts.glb')),local);
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--mute-audio']});
try {
  const page=await browser.newPage({viewport:{width:904,height:412},isMobile:true,hasTouch:true,deviceScaleFactor:2.625});
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,300))});
  await page.route('**/*',r=>{
    const u=new URL(r.request().url());
    const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
    if(u.origin!=='https://localhost'||!file.startsWith(root)||!existsSync(file)){
      errors.push('Missing asset '+u.pathname);
      return r.abort();
    }
    requests.push(u.pathname);
    return r.fulfill({path:file});
  });
  const back=()=>page.evaluate(()=>window.dispatchEvent(new Event('driveback',{cancelable:true})));
  await page.goto('https://localhost/');
  await page.locator('#depart').waitFor();
  await page.tap('#launch-settings');
  assert.equal(await page.inputValue('#launch-steering'),'wheel');
  assert.equal(await page.inputValue('#launch-limit'),'balanced');
  assert.equal(await page.locator('#other-options select').first().getAttribute('id'),'launch-steering');
  assert.equal(await back(),false);
  await page.tap('.library-toggle:visible');
  assert.equal(await back(),false);
  assert.equal(await page.innerText('#collections [aria-pressed=true]'),'实景探索');
  assert(!requests.some(p=>/\.(glb|mp3|bin)$/.test(p)));
  console.log('PASS selection, controls, back and deferred assets');
  await page.goto('https://localhost/?test&route=namco&alignment=scenic&car=tank300&time=day');
  await page.waitForFunction(()=>window.game||document.querySelector('#loader.failed'),null,{timeout:110000});
  assert.deepEqual(errors,[]);
  await page.locator('#loader').waitFor({state:'hidden'});
  const step=t=>page.evaluate(t=>game.step(t),t);
  await step(.1);
  assert(requests.includes('/media/survey-namco.bin'));
  assert(!requests.includes('/media/survey-g318.bin'));
  assert(requests.includes(local?'/media/private-vehicle.glb':'/media/tank-parts.glb'));
  const pos=async selector=>{
    const box=await page.locator(selector).boundingBox();
    assert(box,selector);
    return {x:box.x+box.width/2,y:box.y+box.height/2};
  };
  const cdp=await page.context().newCDPSession(page);
  const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const wheel={...await pos('#thumb-wheel'),id:1},gas={...await pos('.pedals .gas'),id:2};
  await page.evaluate(()=>{if(game.drive.engine.phase!=='running')game.action('ignition');game.step(1.7)});
  await send('touchStart',wheel);
  await send('touchStart',wheel,gas);
  await send('touchMove',{...wheel,x:wheel.x+43},gas);
  await step(.55);
  const motion=await page.evaluate(()=>[game.input.gas,game.drive.steer,game.drive.speed]);
  assert(motion[0]&&motion[1]>.2&&motion[2]>0,JSON.stringify(motion));
  await send('touchEnd');
  await step(.8);
  assert(await page.evaluate(()=>!game.input.gas&&Math.abs(game.drive.steer)<.05));
  console.log('PASS steering, simultaneous throttle and auto-centering');
  await back();await step(.1);
  assert(await page.locator('#pause').isVisible());
  await back();await step(.1);
  assert(await page.locator('#pause').isHidden());
  await page.tap('.tools [data-action=routes]');
  await step(.1);
  await page.tap('#phone-tabs button:nth-child(3)');
  const steering=page.locator('#choices [data-steering=tilt]');
  const box=await steering.boundingBox();
  assert(box.y>0&&box.y+box.height<412,'Steering row should fit below the toolbar');
  await steering.tap();
  await page.tap('#phone-tabs [data-action=routes]');
  await step(.1);await step(.1);
  assert(await page.locator('[data-hold=left]').isVisible(),'Missing sensor should restore direction keys');
  await page.evaluate(()=>{game.action('passenger');game.step(.25);game.render()});
  assert(await page.evaluate(()=>game.state.autopilot&&game.state.passenger&&game.renderer.getContext().getError()===0));
  assert(await page.locator('.pedals .gas').isHidden());
  await page.tap('[data-action=driver]');
  await step(.1);
  assert(await page.locator('.pedals .gas').isVisible());
  assert.deepEqual(errors,[]);
  console.log('PASS pause, back, sensor fallback, passenger view and WebGL');
  await page.tap('#field-open');
  await page.tap('[data-focus="52543326"]');
  await page.waitForFunction(()=>document.querySelector('#field-dialog canvas').style.visibility!=='hidden');
  assert(await page.locator('#field-dialog canvas').isVisible());
  if(existsSync(path.join(root,'media','namco-52543326.jpg'))){
    await page.locator('#field-dialog figure img').evaluate(i=>i.decode());
    assert.equal(await page.locator('#field-dialog figure img').getAttribute('src'),'media/namco-52543326.jpg');
  }
  const overlay=page.locator('.field-stack');
  if(await overlay.isEnabled()){
    await overlay.tap();
    await page.locator('.field-tuning input').first().fill('66');
    assert.equal(await page.locator('.field-pair img').evaluate(n=>getComputedStyle(n).opacity),'0.66');
    await page.tap('.field-reset',{timeout:8500});
    assert.equal(await page.locator('.field-pair img').evaluate(n=>getComputedStyle(n).opacity),'0.5');
  }
  assert.equal(await back(),false);
  await page.waitForFunction(()=>!game.state.paused);
  assert.deepEqual(errors,[]);
  console.log('PASS mobile landmark comparison, overlay, opacity and return');
  for(const id of ['wild','g109','g318','g219','everest','kailash']){
    requests.length=0;
    await page.goto('https://localhost/?test&route='+id+'&alignment=scenic&car=tank300&time=day');
    await page.waitForFunction(()=>window.game||document.querySelector('#loader.failed'),null,{timeout:130000});
    assert.deepEqual(errors,[]);
    await page.locator('#loader').waitFor({state:'hidden'});
    await page.evaluate(()=>{game.reset(game.route.length*.6);game.step(.13);game.render()});
    assert.deepEqual(requests.filter(p=>p.startsWith('/media/survey-')),['/media/survey-'+id+'.bin']);
    assert.deepEqual(requests.filter(p=>p.startsWith('/media/surface-')),['/media/surface-'+id+'.bin']);
    await page.tap('#field-open');
    await page.locator('#field-dialog figure img').waitFor({state:'visible'});
    await page.locator('#field-dialog figure img').evaluate(i=>i.decode());
    assert.equal(await page.locator('#field-dialog nav button').count(),20);
    await page.tap('.field-aerial');
    await page.waitForFunction(()=>document.querySelector('.field-chooser small').textContent.includes('北向上'));
    assert(requests.includes('/media/control-'+id+'.bin'));
    await page.tap('.field-stack');
    await page.locator('.field-tuning input').first().fill('42');
    assert.equal(await page.locator('.field-pair img').evaluate(i=>getComputedStyle(i).opacity),'0.42');
    assert.equal(await back(),false);
    await page.waitForFunction(()=>!game.state.paused);
    assert.equal(await page.evaluate(()=>game.renderer.getContext().getError()),0);
    assert.deepEqual(errors,[]);
    console.log('PASS mobile offline',id,'orientation, overlay and return');
  }
}finally{await browser.close()}
