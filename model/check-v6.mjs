// End-to-end source tests. Uses a fresh Chrome profile, never the player's saves.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {serveSource} from './dev.mjs';

const out=process.env.CHANGTHANG_QA||'.tools/v6';
const local=process.argv.includes('--local-tank');
const all=process.argv.includes('--all');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--mute-audio']});
let host;
try{
  host=await serveSource({local});
  const p=await browser.newPage({viewport:{width:1366,height:768}});
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.log(e.stack?.slice(0,490))});
  p.on('console',m=>{if(m.type()==='error'){errors.push(m.text().slice(0,180));console.log(m.text().slice(0,790))}});
  p.setDefaultTimeout(120000);
  const ready=async()=>{
    await p.waitForFunction(()=>window.game||document.querySelector('#loader.failed'));
    assert.deepEqual(errors,[]);
  };
  const start=async(id,style='scenic')=>{
    await p.goto(host.url+'?test&save&alignment='+style+'&route='+id+'&car=tank300&weather=clear&time=day&quality=high&resolution=fixed&optics=film');
    await ready();
    const test=await p.evaluate(()=>[game.route.id,game.settings.alignment,game.route.total,game.route.length]);
    assert.equal(test[0],id);assert.equal(test[1],style);assert.equal(test[3],style==='scenic'?20000:test[2]);
    console.log('loaded',...test);
  };
  async function shot(name){
    const result=await p.evaluate(async()=>{
      for(let k=0;k<5;k++){game.render();await new Promise(requestAnimationFrame)}
      return [game.renderer.getContext().getError(),game.renderer.info.render.calls,game.renderer.info.render.triangles];
    });
    assert.deepEqual(errors,[]);
    assert.equal(result[0],0);assert(result[1]>20);
    await p.screenshot({path:out+'/'+name+'.jpg',quality:93,animations:'disabled'});
    console.log(name,...result);
  }
  const jump=m=>p.evaluate(m=>{game.reset(game.route.station(m));game.step(.05)},m);
  const doAction=a=>p.evaluate(a=>game.action(a),a);
  const step=t=>p.evaluate(t=>game.step(t),t);
  const config=(k,v)=>p.evaluate(([k,v])=>game.configure(k,v),[k,v]);
  await start('namco');
  await jump(21557);
  assert(Math.abs((await p.evaluate(()=>game.drive.s))-7707)<1);
  assert.equal(await p.locator('#remain').innerText(),'38.44');
  await shot('namco-pass');
  const side=p.locator('#side-map'),toggle=p.getByRole('switch',{name:'右侧常驻地图'});
  const mapPixels=()=>side.locator('canvas').evaluate(c=>c.toDataURL());
  assert(await side.isHidden());
  await toggle.click();
  await side.locator('.side-load').waitFor({state:'hidden',timeout:10000});
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  const follow=await mapPixels();
  await p.locator('#side-mode').click();
  assert(await p.locator('#side-minus').isDisabled());
  assert(follow!==await mapPixels());
  await p.locator('#side-mode').click();
  assert(follow===await mapPixels());
  await p.locator('#side-plus').click();
  assert(await p.locator('#side-plus').isDisabled());
  await shot('side-map');
  await doAction('atlas');
  assert(await side.isHidden());
  await p.locator('#panorama[data-ready=true]').waitFor();
  await shot('atlas');
  await p.locator('#map-location').click();
  await p.locator('#map-reset').click();
  const r=await p.locator('#panorama').boundingBox();
  const [tx,ty]=await p.evaluate(()=>game.route.sheet.trace[400]);
  await p.mouse.click(r.x+tx*r.width/1800,r.y+ty*r.height/1440);
  await p.locator('#map-go').click({timeout:5000});
  const mapped=()=>p.evaluate(()=>game.route.distanceAt(game.drive.s));
  assert(Math.abs((await mapped())-10000)<150);
  assert(await side.isVisible());
  await jump(21557);
  await doAction('routes');
  await shot('routes');
  await Promise.all([p.waitForEvent('load'),p.locator('[data-alignment=original]').click()]);
  await ready();
  assert(Math.abs((await mapped())-21557)<3);
  assert.equal(await p.evaluate(()=>game.route.length),60000);
  await side.locator('.side-load').waitFor({state:'hidden',timeout:10000});
  assert(await side.isVisible()&&await p.locator('#side-plus').isDisabled());
  const before=await mapPixels();
  await doAction('driver');await step(7);
  assert(before!==await mapPixels());
  assert(await p.evaluate(()=>game.drive.speed>3&&game.state.cockpit&&game.state.autopilot));
  await shot('driver');
  await doAction('passenger');await step(1);
  assert(await p.evaluate(()=>game.state.passenger));
  assert(await side.isVisible());
  await toggle.click();
  assert(await side.isHidden());
  assert(await p.evaluate(()=>game.state.autopilot&&!game.state.paused&&!game.state.atlas));
  await config('weather','rain');await config('time','dusk');await step(1);
  await shot('passenger-rain');
  await p.keyboard.down('w');await step(.1);await p.keyboard.up('w');
  assert(await p.evaluate(()=>!game.state.autopilot));
  await doAction('camera');
  await jump(59800);await config('time','night');await step(.5);await shot('night');
  await jump(59964);await doAction('driver');await step(20);
  assert(await p.evaluate(()=>game.state.finished));
  if(all)for(const [id,m] of Object.entries({everest:21625,g318:20100,g219:21300,wild:18250,g109:39200,kailash:12100})){
    await start(id);await jump(m);
    await doAction('driver');await step(4.5);await doAction('camera');await step(.2);
    await shot(id);
    await doAction('drone');await step(.3);await shot(id+'-air');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS V6 navigation, pinned satellite map, seat change, takeover, maps, weather, finish');
}finally{await browser.close();host?.close()}
