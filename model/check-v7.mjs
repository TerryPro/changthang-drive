// Run the real game and compare fixed views across all four lighting presets.
import {chromium} from 'playwright';
import {serveSource} from './dev.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import catalog from '../data/namco-photos.json' with {type:'json'};

const out=process.env.CHANGTHANG_QA||'.tools/v7';
await mkdir(out,{recursive:true});
const host=await serveSource({local:process.argv.includes('--local-tank')});
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--mute-audio']});
const errors=[];
try{
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,300))});
  page.on('console',m=>{if(m.type()==='error'){errors.push(m.text().slice(0,500));console.log(errors.at(-1))}});
  page.setDefaultTimeout(45000);
  const mode=process.argv.includes('--original')?'original':'scenic';
  await page.goto(host.url+'?test&route=namco&alignment='+mode+'&car=tank300&life=active&resolution=fixed&quality=high&optics=film&time=day&weather=clear');
  await page.waitForFunction(()=>window.game||document.querySelector('#loader.failed'),null,{timeout:130000});
  assert.deepEqual(errors,[]);
  const catalogIds=catalog.photos.map(f=>f.id);
  assert.equal(new Set(catalogIds).size,catalogIds.length);
  assert.equal(new Set(catalog.photos.map(f=>f.previewSHA256)).size,catalogIds.length);
  assert(catalog.photos.filter(f=>Number.isFinite(f.lat)&&Number.isFinite(f.lon)).length>=100);
  const ids=await page.evaluate(()=>[...document.querySelectorAll('.field-chooser optgroup:first-child option')].map(o=>Number(o.value)));
  assert(ids.length>=20);
  const evidence=[];
  const archived=new Set();
  for(const [weather,time] of [['clear','day'],['cloud','day'],['clear','dusk'],['clear','night']]){
    if(process.argv.includes('--quick')&&evidence.length)break;
    const before=await page.evaluate(({weather,time})=>{
      game.configure('weather',weather);game.configure('time',time);
      game.step(.15);game.render();
      return [game.drive.s,game.drive.speed,game.state.seconds,game.drive.elapsed];
    },{weather,time});
    console.log('start',weather,time);
    await page.locator('#field-open').evaluate(b=>b.click());
    await page.locator('#field-dialog').waitFor({state:'visible'});
    const select=page.locator('.field-chooser select');
    assert.equal(await select.locator('option').count(),catalogIds.length);
    for(const id of ids){
      await select.selectOption(String(id));
      await page.waitForFunction(()=>document.querySelector('.field-pair canvas').style.visibility!=='hidden'&&document.querySelector('.field-chooser small').textContent.includes('朝向'));
      const shot=await page.evaluate(async()=>{
        const q=s=>document.querySelector('#field-dialog '+s);
        await q('figure img').decode();
        const canvas=q('canvas'),ctx=canvas.getContext('2d');
        const base=canvas.toDataURL('image/jpeg',.89).split(',')[1];
        const means=[];
        for(let i=1;i<9;i++)for(let j=1;j<9;j++){
          const [r,g,b]=ctx.getImageData(i*canvas.width/9,j*canvas.height/9,1,1).data;
          means.push(r+g+b);
        }
        return {base,view:q('.field-chooser small').textContent,name:q('h3').innerText,
          bounds:[Math.min(...means),Math.max(...means)],error:game.renderer.getContext().getError(),sky:game.drive.sky.weather,time:game.settings.time};
      });
      assert.equal(shot.error,0);
      assert.equal(shot.sky,weather);assert.equal(shot.time,time);
      assert(shot.bounds[1]>shot.bounds[0],id+' uniform frame');
      const name=mode+'-'+weather+'-'+time+'-'+id+'.jpg';
      await writeFile(join(out,name),Buffer.from(shot.base,'base64'));
      assert(!archived.has(shot.base),id+' duplicated frame');archived.add(shot.base);
      delete shot.base;
      evidence.push({...shot,id,name,weather,time});
    }
    console.log('PASS',mode,weather,time,ids.length,'views');
    if(weather==='clear'&&time==='day'){
      const linked=catalog.photos.filter(f=>Number.isFinite(f.camera?.east)&&Number.isFinite(f.camera?.azimuth));
      assert(linked.length>=20);
      for(const f of linked){
        await select.selectOption(String(f.id));
        await page.waitForFunction(()=>document.querySelector('.field-chooser small').textContent.includes('朝向'));
        await page.locator('.field-exif').click();
        await page.waitForFunction(()=>document.querySelector('.field-chooser small').textContent.includes('按原片定位'));
        const text=await page.locator('.field-chooser small').innerText();
        assert(text.includes(f.camera.azimuth.toFixed(1)+'°'),text);
        assert.equal(await page.evaluate(()=>game.renderer.getContext().getError()),0);
      }
      console.log('PASS',linked.length,'geotagged EXIF cameras and bearings');
    }
    await page.click('.field-stack');
    await page.locator('[aria-label="实拍不透明度"]').fill('37');
    assert.equal(await page.locator('#field-dialog figure img').evaluate(i=>getComputedStyle(i).opacity),'0.37');
    await page.click('.field-reset',{timeout:6000});
    await select.selectOption('52543326');
    await page.waitForFunction(()=>document.querySelector('.field-chooser small').textContent.includes('朝向'));
    await page.locator('#field-dialog figure img').evaluate(i=>i.decode());
    await page.screenshot({path:join(out,'align-'+weather+'-'+time+'.jpg'),quality:91});
    await page.click('.field-stack');
    await select.selectOption('54472595');
    assert(!await page.locator('.field-go').isVisible());
    assert(!await page.locator('.field-pair canvas').isVisible());
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!game.state.paused&&!document.querySelector('#field-dialog').open,undefined,{timeout:34000});
    assert.deepEqual(await page.evaluate(()=>[game.drive.s,game.drive.speed,game.state.seconds,game.drive.elapsed]),before);
    assert.deepEqual(errors,[]);
    await writeFile(join(out,mode+'.json'),JSON.stringify(evidence,null,2));
  }
  console.log('PASS',evidence.length,'different frames, opacity, GPS conflicts, restore');
}finally{await browser.close();host.close()}
