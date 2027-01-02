import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';

const local=process.argv.includes('--local-tank');
const source=pathToFileURL((process.env.CHANGTHANG_OUT?process.env.CHANGTHANG_OUT+'/':'')+(local?'羌塘无人区-V7.1.3写实版.html':'羌塘无人区.html')).href;
const name=local?'tank':'public';
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const errors=[];
try{
  await mkdir('.tools/v4',{recursive:true});
  const page=await browser.newPage({viewport:{width:1360,height:800}});
  page.setDefaultTimeout(30000);
  page.on('console',m=>{if(m.type()==='error'){console.error(m.text().slice(0,500));errors.push(m.text().slice(0,400))}});
  page.on('pageerror',e=>{console.error(e.stack?.slice(0,300));errors.push(e.message)});
  await page.route(/^https?:/,r=>{errors.push('Unexpected network request');return r.abort()});
  const ready=async()=>page.waitForFunction(()=>!!window.game,null,{timeout:120000});
  const click=s=>page.locator(s).click();
  const shot=async title=>{
    await page.evaluate(()=>game.render());
    await page.screenshot({path:'.tools/v4/'+name+'-'+title+'.jpg',quality:91,animations:'disabled'});
    assert.deepEqual(errors,[]);
  };
  await page.goto(source+'?test&save&route=lake&alignment=geo&time=day&car=tank300',{timeout:120000});
  await ready();
  console.log('boot');
  await page.keyboard.press('Tab');
  await shot('tour');
  await click('[data-section="1"]');
  await click('[data-mode="mud"]');
  await click('#hdc');
  await click('[data-style="tour"]');
  await page.locator('#tour input').first().fill('1.2');
  assert(await page.evaluate(()=>{game.step(1);return !game.drive.elapsed && game.drive.power.mode==='mud'&&game.drive.power.tune.steering===1.2;}));
  await shot('tuning');
  await click('[data-mode="road"]');await click('#hdc');
  await click('[data-section="0"]');
  await click('#roam');
  await click('#tour-close');
  assert(await page.evaluate(()=>game.drive.explore));
  if(local){
    await page.evaluate(()=>{game.action('camera');game.step(.3);});
    await page.keyboard.press('i');
    const touch=async (x,y)=>{
      const pt=await page.evaluate(([x,y])=>{
        game.step(.25);
        const p=game.camera.position.clone().set(-.524+.666*x/2048,1.275-.13*y/426,-.643+.048*y/426);
        p.applyMatrix4(game.car.matrixWorld).project(game.camera);
        return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
      },[x,y]);
      await page.mouse.click(...pt);await page.evaluate(()=>game.step(.25));
    };
    await touch(1124,345);
    await touch(1560,180);
    await shot('screen');
    assert.equal(await page.evaluate(()=>game.drive.power.mode),'sport');
    await touch(1290,180);
    await page.evaluate(()=>game.action('camera'));
  }
  const driveTo=async(i,start)=>{
    await page.evaluate(s=>game.reset(s),start);
    await click('[data-action="tour"]');
    await click('[data-go="'+i+'"]');
    const result=await page.evaluate(()=>{
      for(let k=0;k<160&&game.state.autopilot;k++)game.step(.8);
      const d=game.drive;
      return {s:d.s,offroad:d.offroad,speed:d.speed,phase:d.engine.phase,parked:game.pilot.parked};
    });
    console.log('park',i,result);
    assert(result.parked&&result.speed===0&&result.phase==='off');
    await page.evaluate(()=>{game.action('camera');game.action('hud');game.step(.5);});
    await shot('site-'+i);
    await page.evaluate(()=>game.action('hud'));
    await click('[data-action="tour"]');
  };
  await driveTo(0,2740);
  await click('#walk-out');
  const walked=await page.evaluate(()=>{
    const before=game.camera.position.clone(),s=game.drive.s;
    game.input.gas=true;game.step(1.7);game.input.gas=false;
    return game.state.walking && game.drive.s===s && before.distanceTo(game.camera.position)>1;
  });
  assert(walked,'parked car must stay still while walking');
  await shot('walk');
  await page.keyboard.press('e');
  assert(await page.evaluate(()=>!game.state.walking));
  await click('[data-action="tour"]');
  await click('#rest');
  assert(await page.evaluate(()=>game.settings.time==='dawn'));
  await driveTo(1,7050);
  assert(await page.evaluate(()=>game.tour.cfg.fuel<65));
  await click('#refuel');
  assert(await page.evaluate(()=>game.tour.cfg.fuel===65));
  await click('#stamp');
  await shot('log');
  await click('[data-section="0"]');
  await click('#link-roads');
  await click('#tour-close');
  const finish=async()=>{
    const info=await page.evaluate(()=>{
      game.reset(game.route.length-28);
      if(game.drive.engine.phase==='off')game.action('ignition');
      game.action('passenger');
      for(let i=0;i<65&&!game.state.finished;i++)game.step(.25);
      return {finished:game.state.finished,elapsed:game.drive.elapsed,fuel:game.tour.cfg.fuel,legs:game.tour.cfg.legs};
    });
    console.log('arrival',info);assert(info.finished);return info;
  };
  for(const [i,id] of ['tanggula','glacier'].entries()){
    const info=await finish();
    const transition=page.waitForURL('**/*route='+id+'**',{timeout:120000});
    if(i===0)await click('#next-road');else await page.evaluate(()=>game.step(6.5));
    await transition;await ready();
    const start=await page.evaluate(()=>({id:game.route.id,s:game.drive.s,seat:game.state.passenger,elapsed:game.drive.elapsed,legs:game.tour.cfg.legs,fuel:game.tour.cfg.fuel}));
    console.log('passage',start);
    assert(start.s<1&&start.id===id&&start.seat&&start.legs===1-i&&start.fuel===info.fuel&&start.elapsed>=info.elapsed);
  }
  await page.evaluate(()=>{game.configure('weather','rain');game.configure('time','night');game.step(3);});
  await shot('night');
  await page.evaluate(()=>{game.action('autopilot');game.configure('weather','clear');game.configure('time','day');game.action('camera');game.reset(4800);game.action('hud');});
  await shot('glacier');
  await page.evaluate(()=>game.action('hud'));
  await page.setViewportSize({width:390,height:844});
  await click('[data-action="tour"]');await shot('mobile');
  assert(await page.evaluate(()=>{const a=document.querySelector('#tour article');return a.scrollWidth<=a.clientWidth+1}));
  await page.evaluate(()=>{
    window.rumbles=0;
    window.wheel={index:0,id:'Simulated wheel',mapping:'',connected:true,axes:[0,1,1],buttons:[],
      vibrationActuator:{playEffect:async(type,e)=>{if(type==='dual-rumble'&&e.duration===80)window.rumbles++}}};
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[window.wheel]});
  });
  await click('[data-section="2"]');
  for(const axes of [[0,1,1],[-1,1,1],[1,1,1],[0,-1,1],[0,1,-1]]){
    await page.evaluate(a=>window.wheel.axes=a,axes);await click('#sample-axis');
  }
  await click('#tour-close');
  const rig=await page.evaluate(()=>{
    const d=game.drive;
    game.reset(260);game.step(.1);
    wheel.axes=[0,1,1];game.step(.1);
    wheel.axes=[.4,-1,1];game.step(1.6);
    const speed=d.speed,steer=d.steer;
    wheel.axes=[0,1,-1];game.step(2.8);
    const stop=d.speed;
    wheel.connected=false;game.step(.1);
    return {speed,steer,stop,rumbles,paused:game.state.paused};
  });
  console.log('simulated rig',rig);
  assert(rig.speed>2&&rig.steer>.15&&rig.stop===0&&rig.paused&&rig.rumbles>0);
  assert.deepEqual(errors,[]);console.log('PASS V4',name);
}finally{await browser.close()}
