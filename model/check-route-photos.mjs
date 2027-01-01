// Optional browser check for a locally installed route photo pack.
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {serveSource} from './dev.mjs';

const photoDir=process.env.CHANGTHANG_PHOTOS;
assert(photoDir,'CHANGTHANG_PHOTOS must point to the extracted Nam Co photo book.');
const {stops,photos}=JSON.parse(await readFile(join(photoDir,'catalog.json'),'utf8'));
const host=await serveSource({local:process.argv.includes('--local-tank'),photoDir});
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[],images=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',req=>{if(req.url().includes('/field/')&&req.url().endsWith('.jpg'))images.push(req.url())});
  const waitPlaying=()=>page.waitForFunction(()=>!game.state.paused);
  for(const mode of ['scenic','original','highlights']){
    images.length=0;
    await page.goto(host.url+'?test&route=namco&alignment='+mode+'&time=day&optics=native&car=tank300');
    await page.waitForFunction(()=>window.game||document.querySelector('#loader.failed'),null,{timeout:110000});
    await page.locator('#loader').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    assert.equal(images.length,0);
    if(mode==='highlights'){
      assert.equal(await page.locator('#field-open').count(),0);
      continue;
    }
    for(const p of stops){
      await page.evaluate(m=>{
        game.reset(game.route.station(Math.min(m,game.route.total-60)));
        game.step(.1);
      },p.m);
      await page.locator('#field-card img').evaluate(i=>i.decode());
      assert.equal(await page.innerText('#field-card strong'),p.name);
      await page.click('.field-peek');
      assert(await page.evaluate(()=>game.state.paused));
      const photo=page.locator('#field-dialog figure img');
      assert.equal(await photo.getAttribute('src'),'/field/'+p.id+'.jpg');
      if(photos.filter(f=>f.spot===p.n).length>1){
        await page.keyboard.press('ArrowRight');
        assert.notEqual(await photo.getAttribute('src'),'/field/'+p.id+'.jpg');
        await page.keyboard.press('ArrowLeft');
      }
      await page.keyboard.press('Escape');
      await waitPlaying();
    }
    await page.click('#field-open');
    await page.locator('#field-dialog nav button').last().click();
    await page.click('.field-go');
    await waitPlaying();
    assert(await page.evaluate(()=>game.route.length-game.drive.s>495&&!game.state.finished));
    console.log('PASS',mode,stops.length,'photo stops, viewer, pause/resume and final approach');
  }
  assert.deepEqual(errors,[]);
}finally{host.close();await browser.close()}
