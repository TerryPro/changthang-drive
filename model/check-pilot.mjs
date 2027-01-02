import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { routes } from '../route.js';

const local=process.argv.includes('--local-tank');
const url=pathToFileURL((process.env.CHANGTHANG_OUT?process.env.CHANGTHANG_OUT+'/':'')+(local?'羌塘无人区-V7.1.3写实版.html':'羌塘无人区.html'));
const id=local?'lake':'tanggula';
const name=local?'local':'public';
url.search='?test&route='+id+'&car='+(local?'tank300':'expedition');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try {
  await mkdir('.tools',{recursive:true});
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,200)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400));});
  await page.goto(url.href,{timeout:120000});
  await page.waitForFunction(()=>!!window.game,null,{timeout:120000});
  const button=action=>page.locator('[data-action="'+action+'"]');
  const active=async a=>await button(a).getAttribute('aria-pressed')==='true';
  const key=k=>page.keyboard.press(k);
  const step=n=>page.evaluate(n=>{
    for(let i=0;i<n;i++) game.step(1/60);
    const {car,camera,drive}=game;
    const {s,speed,finished,offroad}=drive;
    return {s,speed,finished,offroad,eye:car.worldToLocal(camera.position.clone()).x};
  },n);
  const snap=async shot=>{
    const jpeg=await page.evaluate(()=>{
      game.render();
      return game.renderer.domElement.toDataURL('image/jpeg',0.94).split(',')[1];
    });
    await writeFile('.tools/pilot-'+name+'-'+shot+'.jpg',Buffer.from(jpeg,'base64'));
  };
  await button('passenger').click();
  assert(await active('autopilot') && await active('passenger'));
  const first=await step(360);
  assert(first.s>30 && first.speed>10 && first.eye>0.3);
  await snap('passenger');
  await page.screenshot({path:'.tools/pilot-'+name+'-hud.jpg',quality:93,timeout:60000});
  await key('z');
  const other=await step(1);
  assert(other.eye< -0.3 && other.s>first.s && Math.abs(other.speed-first.speed)<0.2);
  assert(await active('driver'));
  await snap('driver');
  await key('p');
  assert.equal((await step(60)).s,other.s);
  await key('p');
  await key('z');
  await key('c');
  assert(await active('autopilot'));
  await key('c');
  assert((await step(2)).eye>0.3);
  await key('t');
  assert(!await active('autopilot') && await active('cruise'));
  assert((await step(1)).eye< -0.3);
  await key('j');
  assert(!await active('cruise') && await active('driver'));
  for(const k of ['a','s','w','Space']){
    await button('passenger').click();
    await page.keyboard.down(k);
    const taken=await step(2);
    await page.keyboard.up(k);
    assert(!await active('autopilot') && taken.eye< -0.3);
  }
  console.log('PASS',name,'start, seat, pause, camera, cruise and manual takeover');
  await key('r');
  await key('j');
  await key('r');
  assert(!await active('autopilot'));
  await key('x');
  await key('j');
  assert(!await active('autopilot'));
  await key('x');
  await step(100);
  if (process.argv.includes('--full')) {
    await page.evaluate(()=>game.reset(0));
    await button('passenger').click();
    for(let i=0;i<30;i++){
      const segment=await page.evaluate(()=>{
        const {drive}=game;
        for(let j=0;j<300 && !drive.finished;j++){
          game.step(0.2);
          if(drive.offroad)throw Error('left route at '+drive.s);
        }
        return {s:drive.s,finished:drive.finished};
      });
      if(segment.finished)break;
      assert(await active('autopilot'),'interrupted at '+segment.s);
      if(i===6 || i===12)await key('z');
    }
    const arrival=await step(120);
    assert(arrival.finished && arrival.speed===0);
    console.log('PASS full 20 km trip with seat changes');
    await page.evaluate(()=>game.reset(0));
  }
  for(const [width,height] of [[375,812],[812,375]]){
    await page.setViewportSize({width,height});
    await button('passenger').click({timeout:10000});
    assert(await active('passenger'));
    await button('autopilot').click({timeout:10000});
    assert(!await active('autopilot'));
  }
  const finish=routes.find(r=>r.id===id).length;
  await page.evaluate(s=>game.reset(s),finish-150);
  await key('j');
  const end=await step(1500);
  assert(end.finished && end.speed===0 && !end.offroad);
  assert.deepEqual(errors,[]);
  console.log('PASS',name,'reset, ignition guard, narrow layouts and arrival');
} finally {await browser.close();}
