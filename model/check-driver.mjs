import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const local=process.argv.includes('--local-tank');
const url=pathToFileURL(local?'羌塘无人区-V2.5写实版.html':'羌塘无人区.html');
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try {
  await mkdir('.tools',{recursive:true});
  const page=await browser.newPage({viewport:{width:1440,height:810}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,250)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,400));});
  for(const car of local?['tank300']:['tank300','expedition']){
    const prefix='.tools/driver-'+(local?'local':car)+'-';
    url.search='?test&time=day&car='+car;
    await page.goto(url.href,{timeout:120000});
    await page.waitForFunction(()=>!!window.game,null,{timeout:90000});
    const visible=()=>page.evaluate(()=>game.car.getObjectByName('driverHands').visible);
    assert(!await visible());
    await page.keyboard.press('c');
    const pose=async(n,shot)=>{
      const state=await page.evaluate(([n,shot])=>{
        for(let i=0;i<n;i++)game.step(1/60);
        const node=name=>game.car.getObjectByName(name);
        const angle=node('steeringWheel').rotation.z;
        game.render();
        const positions=['L','R'].map(side=>{
          const hand=node('glove.'+side);
          const sleeve=node('sleeve.'+side);
          const p=hand.getWorldPosition(hand.position.clone()).project(game.camera);
          return {x:p.x,y:p.y,angle:hand.rotation.z,
            radius:Math.hypot(hand.position.x,hand.position.y),
            wrist:sleeve.position.distanceTo(hand.position)};
        });
        const jpeg=shot?game.renderer.domElement.toDataURL('image/jpeg',0.95).split(',')[1]:null;
        return {angle,positions,jpeg};
      },[n,shot]);
      if(shot)await writeFile(prefix+shot+'.jpg',Buffer.from(state.jpeg,'base64'));
      for(const p of state.positions){
        assert(Math.abs(p.radius-(local?0.173:0.18))<0.0001);
        assert(p.wrist>0.08&&p.wrist<0.10);
      }
      return state;
    };
    const base=await pose(5,'straight');
    assert(await visible());
    assert(base.positions.every(p=>Math.abs(p.x)<1&&Math.abs(p.y)<1));
    assert(base.positions[0].x<0&&base.positions[1].x>0);
    await page.keyboard.press('x');
    await pose(100);
    for(const [key,sign] of [['d',-1],['a',1]]){
      await page.keyboard.down(key);
      const turn=await pose(5,key==='d'?'turn':null);
      assert(sign*turn.angle>0.1);
      turn.positions.forEach((p,i)=>assert(Math.abs(p.angle-base.positions[i].angle-turn.angle)<0.001));
      const lock=await pose(68,'lock-'+key);
      assert(sign*lock.angle>2.25);
      assert(lock.positions[0].x<0&&lock.positions[1].x>0);
      await page.keyboard.up(key);
      const reset=await pose(75);
      assert(Math.abs(reset.angle)<0.001);
    }
    if(local){
      for(const shot of ['media','instruments','wide']){
        await page.keyboard.press('i');
        await pose(5,shot);
        assert(!await visible());
      }
      await page.keyboard.press('i');
      assert(await visible());
    }
    await page.keyboard.press('c');
    assert(!await visible());
    console.log('PASS',car,'both grips visible, steering, lock, centering and exterior');
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
