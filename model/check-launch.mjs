// Browser integration checks for the menu and the deferred world boundary.
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {serveSource} from './dev.mjs';

const dir=process.env.CHANGTHANG_QA||'.tools/entry';
const local=process.argv.includes('--local-tank');
const key=local?'changthang.local.v1':'changthang.journey.v1';
await mkdir(dir,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--mute-audio']});
const host=await serveSource({local});
try{
  const p=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[],requests=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack?.slice(0,470))});
  p.on('console',msg=>{if(msg.type()==='error'){errors.push(msg.text().slice(0,160));console.log(msg.text().slice(0,260))}});
  p.on('request',req=>requests.push(new URL(req.url()).pathname));
  p.setDefaultTimeout(12000);
  const click=sel=>p.locator(sel).click();
  const snap=async name=>{
    await p.waitForTimeout(350);
    await p.screenshot({path:dir+'/'+name+'.jpg',quality:94,animations:'disabled'});
    assert.deepEqual(errors,[]);
  };
  const menu=async()=>{
    await p.locator('#depart').waitFor();
    await p.evaluate(()=>Promise.all([...document.querySelectorAll('#destinations img')].map(img=>img.decode())));
    assert.deepEqual(errors,[]);
    assert(await p.locator('#ui').isHidden());
  };
  const ready=async()=>{
    await p.waitForFunction(()=>document.querySelector('#loader').matches('.done,.failed'),null,{timeout:110000});
    assert.deepEqual(errors,[]);
    await p.locator('#loader').waitFor({state:'hidden'});
    assert.equal(await p.locator('#launch').count(),0);
  };
  const save=()=>p.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
  await p.goto(host.url);await menu();
  assert.equal(await p.locator('#destinations button').count(),7);
  assert.equal(await p.locator('#launch-name').innerText(),'纳木错东岸');
  await snap('start');
  for(const group of ['classic','geo','highlights','survey']){
    await click('[data-book='+group+']');
    assert.equal(await p.locator('#destinations button').count(),['classic','geo'].includes(group)?3:7);
  }
  await click('[data-trip=everest]');await click('[data-mode=original]');
  assert.equal(await p.locator('#launch-drive-length').innerText(),'驾驶 40 km');
  await click('[data-vehicle=expedition]');await click('[data-seat=passenger]');
  await p.selectOption('#launch-time','dusk');await p.selectOption('#launch-weather','rain');
  await click('#launch-settings');await p.selectOption('#launch-quality','medium');await click('#preflight-done');
  await snap('choices');
  assert.equal(await save(),null);
  const heavy=requests.filter(s=>s==='/main.js'||s.startsWith('/three/')||s.startsWith('/data/')||
    (s.startsWith('/media/')&&!s.startsWith('/media/cover-')));
  assert.deepEqual(heavy,[]);
  console.log('PASS no engine, terrain, models, route datasets, audio or save writes in menu');
  await click('#depart');
  await snap('loading');await ready();
  await p.waitForFunction(()=>Number(document.getElementById('speed').innerText)>2,null,{timeout:25000});
  const journal=await save();
  assert.equal(journal.route,'everest');
  for(const [k,v] of Object.entries({alignment:'original',car:'expedition',weather:'rain',time:'dusk',quality:'medium'}))
    assert.equal(journal.settings[k],v);
  assert.equal(await p.getAttribute('[data-action=passenger]','aria-pressed'),'true');
  assert(requests.includes('/media/survey-everest.bin'));
  assert(!requests.some(x=>x.endsWith('.glb')));
  await snap('in-game');
  console.log('PASS selected original route, classic truck, passenger, dusk, rain, graphics');
  await p.keyboard.press('Escape');await click('#pause [data-action=home]');
  await menu();
  assert.equal(await p.locator('#depart span').innerText(),'继续行程');
  const slot='everest-v6-original',before=(await save())[slot];
  assert(before.s>1);
  await snap('continue');
  await click('[data-vehicle=tank300]');await click('#depart');await ready();
  const after=await save();
  assert(Math.abs(before.s-after[slot].s)<1);
  assert.equal(after.settings.car,'tank300');
  assert(requests.some(x=>x.endsWith('.glb')));
  await p.keyboard.press('Escape');await click('#pause [data-action=home]');await menu();
  await click('#fresh-ride');await ready();
  const reset=(await save())[slot];
  assert(reset.s<1&&reset.meters>=before.meters);
  console.log('PASS return, resume, tank choice and restart with accumulated distance preserved');
}finally{host.close();await browser.close()}
