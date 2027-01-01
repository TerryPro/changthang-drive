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
  const tabs=()=>p.locator('#collections [data-book]').allTextContents();
  const library='#collections .library-toggle';
  const selected=async selector=>p.locator(selector+'[aria-pressed=true]').innerText();
  assert.deepEqual(await tabs(),['实景探索','自由探索']);
  await click('[data-trip=everest]');await click('[data-mode=original]');
  await click('[data-book=free]');
  assert(await p.locator('#launch-modes').isHidden());
  assert.deepEqual(await p.locator('[data-trip]').evaluateAll(cards=>cards.map(b=>b.dataset.trip)),
    ['lake','tanggula','glacier','g318','g219','namco','everest']);
  await click('[data-trip=g318]');
  await snap('free');
  await click(library);
  assert.deepEqual(await tabs(),['V5 风景线','经典原创','地理改编']);
  for(const group of ['classic','geo','highlights']){
    await click('[data-book='+group+']');
    assert.equal(await p.locator('#destinations button').count(),group==='highlights'?7:3);
    assert(await p.locator('#launch-modes').isHidden());
  }
  await snap('library');
  await p.keyboard.press('Escape');
  assert.equal(await selected('[data-book]'),'自由探索');
  assert.equal(await selected('[data-trip]'),'G318 川藏线');
  await click('[data-book=survey]');
  await click(library);await click('[data-book=geo]');await click(library);
  assert.equal(await selected('[data-trip]'),'珠峰景观路');
  assert.equal(await selected('[data-mode]'),'原长驾驶');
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
  await click('[data-book=free]');await click('[data-trip=everest]');
  assert(await p.locator('#launch-resume').isHidden());
  await click('[data-book=survey]');
  assert.equal(await p.locator('#depart span').innerText(),'继续行程');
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

  // Seed the old slot format in this isolated browser profile. The names and
  // ids overlap with other maps, so exercise real world changes in both menus.
  await p.goto(host.url+'?alignment=highlights&route=g318&car=expedition&quality=low');
  await menu();
  await p.evaluate(key=>{
    const saved=JSON.parse(localStorage.getItem(key));
    saved.g318={s:1234,reference:1240};
    saved.lake={s:860,reference:882};
    localStorage.setItem(key,JSON.stringify(saved));
  },key);
  await p.reload();await menu();
  assert.equal(await selected('[data-book]'),'自由探索');
  assert.equal(await p.innerText('#save-summary'),'上次到达 1.24 km');
  await click(library);await click('[data-trip=g318]');
  assert.equal(await p.innerText('#save-summary'),'上次到达 1.24 km');
  await click(library);
  await click('#depart');await ready();
  const checkDrive=async(alignment,id,slot,s)=>{
    const journal=await save();
    assert.equal(journal.settings.alignment,alignment);
    assert.equal(journal.route,id);
    assert(Math.abs(journal[slot].s-s)<1);
    await p.keyboard.press('l');
    await p.locator('#routes').waitFor();
    const active=p.locator('#route-list [aria-current=true]');
    assert.equal(await active.getAttribute('data-family'),alignment);
    assert.equal(await active.getAttribute('data-route'),id);
  };
  const changeMap=async id=>{
    await Promise.all([p.waitForEvent('load',{timeout:110000}),click('[data-route='+id+']')]);
    await ready();
  };
  await checkDrive('highlights','g318','g318',1234);
  await click('#trip-collections .library-toggle');
  await click('[data-book=classic]');
  await changeMap('lake');
  await checkDrive('classic','lake','lake',860);
  assert.equal(await selected('[data-book]'),'经典原创');
  await click('[data-book=geo]');
  assert.equal(await p.locator('#route-list [aria-current=true]').count(),0);
  await changeMap('lake');
  await checkDrive('geo','lake','lake-geo',0);
  assert.equal((await save()).lake.s,860);
  await click('#trip-collections .library-toggle');
  await click('[data-book=survey]');
  await click('[data-alignment=original]');
  assert.equal((await save()).settings.alignment,'geo');
  await changeMap('g318');
  await checkDrive('original','g318','g318-v6-original',0);
  assert.equal((await save()).g318.s,1234);
  assert.equal(new URL(p.url()).searchParams.has('library'),false);
  console.log('PASS free picks, library, same-id saves and switching collections during a drive');
}finally{host.close();await browser.close()}
