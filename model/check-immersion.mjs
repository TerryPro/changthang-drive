import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { climate, instrumentState, waterAt } from '../experience.js';

for(let s=0;s<=720;s+=0.5){
  const sky=climate(s,'dynamic','cycle',0);
  for(const key of ['rain','snow','fog','night','dusk','dawn','clouds']) assert(sky[key]>=0 && sky[key]<=1);
  assert.equal(sky.rain*sky.snow,0);
}
assert.equal(waterAt(12280,1,0,false),1);
assert.equal(waterAt(12280,1,0,true),0);
assert.equal(waterAt(12280,6,0,false),0);

const local=process.argv.includes('--local-tank');
const url=pathToFileURL((process.env.CHANGTHANG_OUT?process.env.CHANGTHANG_OUT+'/':'')+(local?'羌塘无人区-V7.1.3写实版.html':'羌塘无人区.html'));
url.search='?test&save&car=tank300&route=lake&weather=dynamic&time=cycle';
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try {
  await mkdir('.tools',{recursive:true});
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,300)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,800));});
  const open=async()=>{
    await page.goto(url.href,{timeout:120000});
    await page.waitForFunction(()=>!!window.game,null,{timeout:120000});
  };
  const key=k=>page.keyboard.press(k);
  const step=(n=1,time)=>page.evaluate(([n,time])=>{
    const d=game.drive;
    if(time!==undefined)d.elapsed=time;
    for(let i=0;i<n;i++)game.step(1/60);
    const {phase,rpm,check}=d.engine;
    return {phase,rpm,check,speed:d.speed,sky:d.sky,elapsed:d.elapsed,lights:d.lights,
      wipers:d.wipers,grip:d.grip,water:d.surface.water,surge:d.motion.surge,
      ambient:game.car.getObjectByName('interior:ambient')?.visible};
  },[n,time]);
  const snap=async name=>{
    const data=await page.evaluate(()=>{
      game.render();
      return game.renderer.domElement.toDataURL('image/jpeg',0.93).split(',')[1];
    });
    await writeFile('.tools/v25-'+(local?'local-':'')+name+'.jpg',Buffer.from(data,'base64'));
  };
  await open();
  assert.equal((await step()).phase,'ready');
  await key('c');
  await key('x');
  const start=await step(43);
  assert(instrumentState(start).sweep>0.99);
  assert.equal(start.speed,0);
  await snap('start');
  const idle=await step(65);
  assert.equal(idle.phase,'running');
  assert(idle.rpm>=840 && idle.rpm<920);
  await page.keyboard.down('w');
  const moving=await step(54);
  assert(moving.speed>2 && moving.rpm>1400 && moving.surge>0.05);
  await key('x');
  assert.equal((await step()).phase,'running');
  await page.keyboard.up('w');
  await page.evaluate(()=>game.reset(1200));
  await key('x');
  await page.keyboard.down('w');
  const off=await step(60);
  await page.keyboard.up('w');
  assert.equal(off.phase,'off');
  assert.equal(off.speed,0);
  assert.equal(off.rpm,0);
  assert.equal(off.lights,'off');
  await page.locator('#ignition').click();
  assert.equal((await step(100)).phase,'running');
  console.log('PASS ignition, self-test, engine RPM, inertia and shutdown guard');
  const rain=await step(3,95);
  assert.equal(rain.wipers,'slow');
  assert.equal(rain.lights,'low');
  assert(rain.grip<0.9);
  assert.equal((await step(3,140)).lights,'fog');
  assert.equal((await step(3,230)).sky.snow,1);
  const night=await step(10,650);
  assert.equal(night.sky.night,1);
  assert.equal(night.lights,'low');
  if(local)assert(night.ambient);
  await snap('night');
  await key('p');
  assert.equal((await step(60)).elapsed,night.elapsed);
  await key('p');
  await open();
  const resumed=await step();
  assert(Math.abs(resumed.elapsed-night.elapsed)<0.1);
  console.log('PASS weather, lighting, pause and saved time');
  await page.evaluate(()=>game.reset(12268));
  await page.keyboard.down('w');
  const ford=await step(126);
  await page.keyboard.up('w');
  assert(ford.speed>3 && ford.water>0.5);
  const drops=await page.evaluate(()=>{
    const a=game.scene.getObjectByName('drive-dust').geometry.attributes.info.array;
    let n=0;
    for(let i=3;i<a.length;i+=4) if(a[i]===2 && a[i-2]>0)n++;
    return n;
  });
  assert(drops>20);
  await snap('ford');
  assert.deepEqual(errors,[]);
  console.log('PASS automatic start and splash particles:',drops);
} finally { await browser.close(); }
