import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=resolve(process.env.TRACK_REVIEW||'.tools/track-review');
const browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
try{
  const page=await browser.newPage({viewport:{width:1320,height:840}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push('External request')});
  await page.goto(pathToFileURL(resolve(dir,'轨迹与实拍核验.html')).href);
  await page.waitForFunction(()=>typeof loaded!=='undefined'&&loaded?.naturalWidth>0);
  const snap=name=>page.screenshot({path:resolve(dir,name+'.jpg'),quality:88});
  await snap('羌塘核验');
  const counts=await page.evaluate(async()=>{
    let n=0,gps=0;
    for(let j=0;j<data.items.length;j++){
      $('routes').children[j].click();await loaded.decode();
      if(loaded.dataset.name!==data.items[j].id)throw Error('Wrong map');
      for(let i=0;i<seq.length;i++){
        $('grid').children[i].click();
        if($('subject').textContent!==seq[i].name)throw Error('Wrong point');
        if($('links').querySelector('a[href*="/traces/"]'))gps++;
        n++;
      }
    }
    return [n,gps];
  });
  assert.deepEqual(counts,[95,74]);
  const tabs=page.locator('nav button');
  await tabs.nth(1).click();
  for(let i=0;i<3;i++){
    await page.selectOption('#picker',String(i));
    await page.waitForFunction(()=>document.querySelector('video').readyState>=1);
    await page.click('#seek');
    await page.waitForFunction(()=>!$('movie').seeking&&Math.abs($('movie').currentTime-seq[current].mark)<.1&&$('movie').videoWidth>0);
    if(i===1){
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      await page.waitForTimeout(420);
      await snap('里程碑核验');
    }
  }
  await tabs.nth(2).click();
  const photos=await page.evaluate(async()=>{
    for(let i=0;i<seq.length;i++){
      go(i);await $('still').decode();
      if(!$('links').querySelector('a[href*="/traces/"]'))throw Error('Missing trace link');
    }
    return seq.length;
  });
  assert.equal(photos,32);
  await page.setViewportSize({width:390,height:844});
  for(const j of [2,1,0]){
    await tabs.nth(j).click();
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=390));
  }
  assert.deepEqual(errors,[]);
  console.log('PASS 6 maps, 95 points, 74 GPX links, 3 video seeks, 32 photos, no network requests, 390 px width');
}finally{await browser.close()}
