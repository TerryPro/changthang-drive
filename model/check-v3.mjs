// Real browser, no network. Optional --local-tank uses the private offline build.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
const local=process.argv.includes('--local-tank');
const source=pathToFileURL((process.env.CHANGTHANG_OUT?process.env.CHANGTHANG_OUT+'/':'')+(local?'羌塘无人区-V7.1.3写实版.html':'羌塘无人区.html')).href;
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const errors=[];
try {
  await mkdir('.tools/v3',{recursive:true});
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,1100))});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(/^https?:/,r=>{errors.push('Unexpected network request');return r.abort()});
  async function ready(){
    await page.waitForFunction(()=>!!window.game,null,{timeout:120000});
  }
  async function shot(name){
    const {jpeg,calls,triangles,ms}=await page.evaluate(()=>{
      const g=game;
      g.render();
      const start=performance.now();
      g.render();
      const jpeg=g.renderer.domElement.toDataURL('image/jpeg',.94).split(',')[1];
      return {jpeg,...g.renderer.info.render,ms:Math.round(performance.now()-start)};
    });
    console.log(name,calls,'draws',triangles,'triangles',ms,'ms incl. readback and JPEG');
    await writeFile('.tools/v3/'+(local?'local-':'public-')+name+'.jpg',Buffer.from(jpeg,'base64'));
    assert.deepEqual(errors,[]);
  }
  await page.goto(source+'?test&save&route=lake&time=day&car=tank300&stops=park&guide=text',{timeout:120000});
  await ready();
  await page.evaluate(()=>{
    localStorage.removeItem('changthang.test');
    game.action('passenger');
    for(let j=0;j<360;j++)game.step(1/60);
  });
  await shot('passenger');
  assert(await page.evaluate(()=>game.state.passenger && game.scene.getObjectByName('Rear tyre tracks').geometry.drawRange.count>60 &&
    !document.querySelector('#caption').hidden && game.scene.getObjectByName('Copernicus DEM · lake').visible));
  await page.evaluate(()=>document.querySelector('#view').dispatchEvent(new MouseEvent('dblclick')));
  assert(await page.evaluate(()=>game.state.hidden));
  await page.keyboard.press('y');
  assert(await page.evaluate(()=>{
    for(let i=0;i<10;i++)game.step(.2);
    return game.drive.openWindow>.99 && !game.car.getObjectByName('Side glass').visible;
  }));
  await page.keyboard.press('y');
  const stop=await page.evaluate(()=>{
    game.action('hud');
    for(let i=0;i<240 && !game.pilot.dwell;i++)game.step(.2);
    game.step(1);
    const {s,speed}=game.drive;
    game.action('photo');
    const left=game.pilot.dwell;
    game.step(3);
    const frozen=left===game.pilot.dwell;
    game.action('photo');
    for(let i=0;i<80;i++)game.step(.2);
    return {s,speed,frozen,resumed:game.drive.s>s+10,window:game.drive.openWindow};
  });
  console.log('scenic stop',stop);
  assert(stop.frozen && stop.s>311 && stop.s<320 && stop.speed===0 && stop.resumed && stop.window<.001);
  await page.evaluate(()=>{
    game.reset(720);
    game.action('routes');
  });
  await page.screenshot({animations:'disabled',path:'.tools/v3/options.png'});
  await page.locator('#trip-collections .library-toggle').click();
  await page.locator('#trip-collections [data-book=geo]').click();
  await page.locator('#route-list [data-route=lake]').click({timeout:30000});
  await page.waitForURL(/alignment=geo/,{timeout:120000});
  await ready();
  assert(await page.evaluate(()=>{
    const saved=JSON.parse(localStorage.getItem('changthang.test'));
    return !!game.route.geo && game.drive.s<1 && saved.lake.s>710 && saved['lake-geo'].s<1;
  }));
  for(const [id,s] of [['lake',260],['tanggula',140],['glacier',4800]]){
    if(id!=='lake'){
      await page.goto(source+'?test&route='+id+'&alignment=geo&time=day&car=tank300',{timeout:120000});
      await ready();
    }
    const report=await page.evaluate(s=>{
      const g=game;
      g.reset(s);g.step(.1); g.render();
      const find=name=>g.scene.getObjectByName(name);
      return {length:g.route.distanceAt(g.route.length),geo:g.route.track.length,
        grass:find('Steppe grass').count,rock:find('Boulder LOD').count,
        traffic:find('Freight truck')?.visible};
    },s);
    console.log(id,report);
    assert(Math.abs(report.length-20000)<.1 && report.geo===201 && report.grass>0 && report.rock>0);
    if(id==='tanggula')assert(report.traffic);
    if(id==='lake')await page.evaluate(()=>{if(game.state.cockpit)game.action('camera');game.step(.1);});
    await shot(id);
    if(id==='tanggula'){
      await page.evaluate(()=>{game.reset(5620);game.step(.1);game.render()});
      assert(await page.evaluate(()=>game.scene.getObjectByName('Plateau express').visible));
    }
  }
  await page.evaluate(()=>{game.configure('time','dusk');game.reset(0);game.step(.2);});
  await shot('evening');
  await page.evaluate(()=>{game.configure('quality','low');game.configure('weather','snow');game.step(.2);});
  await shot('snow-low');
  assert.deepEqual(errors,[]);
  console.log('PASS V4.0');
} finally {await browser.close()}
