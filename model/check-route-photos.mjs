// Optional browser check for a locally installed route photo pack.
import {chromium} from 'playwright';
import catalog from '../data/namco-photos.json' with {type:'json'};
import assert from 'node:assert/strict';
import {serveSource} from './dev.mjs';

const photoDir=process.env.CHANGTHANG_PHOTOS;
const {stops,photos}=catalog;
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
    // The only photo texture required at startup is the inscription itself.
    assert.deepEqual(images,mode==='highlights'?[]:[host.url+'field/52543326.jpg']);
    if(mode==='highlights'){
      assert.equal(await page.locator('#field-open').count(),0);
      continue;
    }
    const profile=await page.evaluate(() => {
      const r=game.route,mask=r.path.shoreDistance;
      const level=r.sheet.namco.levels[+r.original];
      const z=r.roadY(r.length)-level;
      const start=r.path.point(0);
      const terminal=r.path.point(r.length);
      let shoreline=0;
      while(shoreline<550&&mask(terminal.x-410,terminal.z+shoreline)>0)shoreline++;
      if(shoreline<175||shoreline>315)throw Error('shore placement '+shoreline);
      const drops=[];
      for(let m=52250;m<=60000;m+=25){
        const s=r.station(m);
        for(const d of [-60,0,60]){
          const p=r.path.point(s,d);
          if(mask(p.x,p.z)<=0)throw Error('inland road submerged at '+m);
          drops.push(r.roadY(s)-r.path.height(p.x,p.z));
        }
      }
      return {z,shoreline,inland:mask(start.x,start.z),maxDrop:Math.max(...drops)};
    });
    assert(profile.z>10&&profile.z<16&&profile.inland>0&&profile.maxDrop<15,JSON.stringify(profile));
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
      await page.waitForFunction(()=>document.querySelector('#field-dialog canvas').style.visibility!=='hidden');
      assert(await page.evaluate(()=>document.querySelector('#field-dialog canvas').width>300));
      assert((await page.innerText('.field-description')).length>5);
      assert.equal(await photo.getAttribute('src'),'/field/'+p.id+'.jpg');
      const nextPhoto=photos.find(f=>f.spot===p.n&&!f.area&&f.id!==p.id);
      if(nextPhoto){
        await page.keyboard.press('ArrowRight');
        assert.equal(await photo.getAttribute('src'),'/field/'+nextPhoto.id+'.jpg');
        await page.keyboard.press('ArrowLeft');
        assert.equal(await photo.getAttribute('src'),'/field/'+p.id+'.jpg');
      }else assert(await page.locator('#field-dialog figure button:last-child').isHidden());
      await page.keyboard.press('Escape');
      await waitPlaying();
    }
    await page.click('#field-open');
    const before=await page.evaluate(()=>[game.drive.s,game.drive.speed,game.state.seconds]);
    for(const id of [52543326,56977910,61701477,54470916,56977918,83335830,23470683]){
      await page.click('[data-focus="'+id+'"]');
      await page.waitForFunction(()=>document.querySelector('#field-dialog canvas').style.visibility!=='hidden');
      await page.locator('#field-dialog figure img').evaluate(i=>i.decode());
      assert.equal(await page.locator('#field-dialog figure img').getAttribute('src'),'/field/'+id+'.jpg');
      assert.equal(await page.evaluate(()=>game.renderer.getContext().getError()),0);
    }
    assert.deepEqual(before,await page.evaluate(()=>[game.drive.s,game.drive.speed,game.state.seconds]));
    await page.locator('#field-dialog nav button').last().click();
    await page.click('.field-go');
    await waitPlaying();
    assert(await page.evaluate(()=>game.route.length-game.drive.s>495&&!game.state.finished));
    await page.evaluate(()=>{game.reset(game.route.length-.2);game.step(.3)});
    await page.click('#arrive-walk');
    assert(await page.evaluate(()=>game.state.finished&&game.state.walking));
    for(const name of ['接驳站','寺前','湖滩']){
      await page.getByRole('button',{name,exact:true}).click();
      await page.evaluate(()=>{game.step(.1);game.render()});
      const text=await page.innerText('#walk span output');
      assert(parseInt(text.match(/\d+/)[0],10)>8,text);
    }
    await page.click('#walk-return');
    assert(await page.evaluate(()=>game.state.finished&&!game.state.walking));
    console.log('PASS',mode,profile,'7 photo spots, comparison, pause/resume, arrival walks');
  }
  assert.deepEqual(errors,[]);
}finally{host.close();await browser.close()}
