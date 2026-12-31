import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';

const local=process.argv.includes('--local-tank');
const url=pathToFileURL(local?'羌塘无人区-V2.4写实版.html':'羌塘无人区.html');
url.search='?test&car=tank300&time=day';
const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
try {
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message.slice(0,300)));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,200));});
  await page.route(/^https?:/,route=>{ errors.push('network request');return route.abort(); });
  await page.goto(url.href,{timeout:120000});
  await page.waitForFunction(()=>!!window.game,null,{timeout:120000});
  const key=k=>page.keyboard.press(k);
  const step=n=>page.evaluate(n=>{for(let i=0;i<n;i++)game.step(1/60);},n);
  const paused=()=>page.locator('#soundtrack').evaluate(a=>a.paused);
  const playing=async (title,duration=120)=>{
    await page.waitForFunction(([title,duration])=>{
      const a=document.getElementById('soundtrack');
      return document.getElementById('music-title').textContent===title &&
        !a.paused && a.currentTime>0 && Math.abs(a.duration-duration)<0.2;
    },[title,duration],{timeout:12000});
  };
  assert(await paused());
  await key('c');
  await page.keyboard.down('w');
  await step(15);
  await page.keyboard.up('w');
  await playing('湖岸初光');
  await key(']');
  await playing('越过唐古拉');
  await key('[');
  await playing('湖岸初光');
  await key('k');
  assert(await paused());
  await page.keyboard.down('w'); await step(3); await page.keyboard.up('w');
  assert(await paused(),'manual pause survives acceleration');
  await key('k');
  await playing('湖岸初光');
  for (const k of ['m','p','l']) {
    await key(k);
    assert(await paused(),k);
    await key(k);
    await playing('湖岸初光');
  }
  console.log('PASS drive, shortcuts, manual pause, mute and pause/resume');
  await page.locator('#btn-music').click();
  await page.locator('#music-list button').nth(2).click();
  await playing('雨落羌塘',113.5);
  await page.locator('#music-volume').fill('24');
  assert.equal(await page.locator('#soundtrack').evaluate(a=>a.volume),0.24);
  await page.locator('#soundtrack').evaluate(a=>a.currentTime=a.duration-0.25);
  await playing('湖岸初光');
  await page.locator('[data-action=next]').click();
  await playing('越过唐古拉');
  console.log('PASS playlist, volume, automatic loop and next');
  await step(15);
  await page.evaluate(()=>game.render());
  if(local)await page.screenshot({path:'.tools/music-hud.jpg',quality:94,timeout:60000});
  await key('Escape');
  assert(await page.locator('#music-panel').isHidden());
  if(local){
    await key('i');
    await step(12);
    const image=await page.evaluate(()=>{game.render();return game.renderer.domElement.toDataURL('image/jpeg',0.96).split(',')[1];});
    await writeFile('.tools/music-tank.jpg',Buffer.from(image,'base64'));
    async function touch(x,y){
      const pt=await page.evaluate(([x,y])=>{
        const p=game.camera.position.clone().set(-0.524+0.666*x/2048,1.275-0.13*y/426,-0.643+0.048*y/426);
        p.applyMatrix4(game.car.matrixWorld).project(game.camera);
        return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
      },[x,y]);
      await page.mouse.click(...pt);
      await step(8);
    }
    await touch(1774,279);
    await playing('雨落羌塘',113.5);
    await touch(1678,279);
    assert(await paused());
    await touch(1492,343);
    await playing('湖岸初光');
    await key('u');await step(10);await playing('湖岸初光');
    console.log('PASS in-dash controls and navigation');
  }
  await page.setViewportSize({width:375,height:812});
  await page.locator('#btn-music').click();
  const bounds=await page.locator('#music-panel').boundingBox();
  assert(bounds.x>=0 && bounds.x+bounds.width<=375);
  await page.locator('#music-toggle').click();
  assert(await paused());
  assert.deepEqual(errors,[]);
  console.log('PASS narrow screen and offline playback');
} finally {
  await browser.close();
}
