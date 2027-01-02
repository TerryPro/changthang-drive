// V7.1 field verification. One fresh tab per layout. Use the actual dialog,
// satellite windows and renderer, not pre-rendered screenshots.
import {chromium} from 'playwright';
import {serveSource} from './dev.mjs';
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import stations from '../data/range-stations.json' with {type:'json'};
import images from '../data/range-photos.json' with {type:'json'};
import surveys from '../data/expeditions.json' with {type:'json'};
import manifest from '../free-assets.json' with {type:'json'};
import {landmarkPose} from '../range-sites.js';

const out=process.env.CHANGTHANG_QA||'.tools/v71';
await mkdir(out,{recursive:true});
const keys=process.env.ROADS?.split(',')??Object.keys(stations);
const seen=new Set();
for(const id of keys){
  const r=surveys[id],meta=r.ranges;
  assert.equal(meta.dem,30);
  assert(meta.alignmentError<=.02&&meta.maxGrade<=.123);
  assert.equal(new Set(stations[id].map(s=>s[0])).size,20);
  assert(images[id].length>=50&&images[id].length<=100);
  for(const p of images[id]){
    assert(!seen.has(p.previewSHA256));seen.add(p.previewSHA256);
    assert(p.source.startsWith('https://commons.wikimedia.org/wiki/File:')&&p.author&&p.license&&p.terms);
    if(!p.area)assert(Number.isFinite(p.offset)&&p.offset<=500&&p.meters>=0&&p.meters<=r.length);
  }
  for(const prefix of ['survey','control']){
    const name=prefix+'-'+id+'.bin';
    const bytes=await readFile(new URL('../assets/'+name,import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest[name]);
    const raw=inflateSync(bytes);
    assert.equal(raw.length,prefix==='survey'?meta.bytes:192*192*2*20);
    const samples=new Int16Array(raw.buffer,raw.byteOffset,raw.byteLength/2);
    if(prefix==='survey')assert(!samples.subarray(0,641*641).includes(0),id+' missing DEM');
    else for(let j=0;j<20;j++){
      const frame=samples.subarray(j*192**2,(j+1)*192**2);
      assert(frame.filter(x=>x!==0).length>frame.length*.94&&new Set(frame).size>30,id+' missing controls');
    }
  }
}
console.log('PASS survey data, registration, credits and 20 controls per route');
const host=await serveSource({local:process.argv.includes('--local-tank')});
const browser=await chromium.launch({channel:'chrome',args:['--enable-gpu','--mute-audio']});
const quick=process.argv.includes('--quick');
try{
  for(const mode of process.env.ALIGNMENT?[process.env.ALIGNMENT]:['scenic','original'])for(const id of keys){
    const page=await browser.newPage({viewport:{width:1120,height:630}});
    const errors=[],shots=[],fingerprints=new Set();
    page.on('pageerror',e=>{errors.push(e.message);console.log(e.stack?.slice(0,480))});
    page.on('console',m=>{if(m.type()==='error'){errors.push(m.text().slice(0,260));console.log(errors.at(-1))}});
    page.setDefaultTimeout(65000);
    const url=host.url+'?test&route='+id+'&alignment='+mode+'&car=tank300&quality=high&resolution=fixed&time=day&weather=clear&optics=film';
    await page.goto(url,{timeout:150000});
    await page.waitForFunction(()=>window.game||document.querySelector('#loader.failed'),undefined,{timeout:170000});
    assert.deepEqual(errors,[]);
    const profile=await page.evaluate(()=>{
      const {route:r,scene}=game;
      const modes=r.sheet.ranges;
      const hazards=[];
      let maxBank=0,station=0;
      for(let m=0;m<=r.total;m+=25){
        const s=r.station(m),p=r.path.point(s);
        if(!Number.isFinite(r.roadY(s)+p.x+p.z)||Math.abs(r.distanceAt(s)-m)>.1)throw Error('bad station '+m);
        if(r.path.shoreDistance&&r.path.shoreDistance(p.x,p.z)<=0)hazards.push(m);
        for(const side of [-30,30]){
          const q=r.path.point(s,side);
          const drop=Math.abs(r.roadY(s)-r.path.height(q.x,q.z));
          if(drop>maxBank){maxBank=drop;station=m}
        }
      }
      const structures=modes.ways.filter(w=>w.kind!=='road').map(w=>{
        if(!scene.getObjectByName((w.kind==='bridge'?'桥面 · ':'隧道 · ')+w.id))throw Error('missing '+w.id);
        return w.id;
      });
      for(const p of modes.peaks)if(!scene.getObjectByName(p.name+' · GLO-30'))throw Error('missing '+p.name);
      return {length:r.length,checks:r.total/25+1,hazards,maxBank:+maxBank.toFixed(2),station,structures};
    });
    console.log('profile',mode,id,JSON.stringify(profile).slice(0,290));
    assert.equal(profile.length,mode==='scenic'?20000:surveys[id].length);
    assert.deepEqual(profile.hazards,[]);
    const places=stations[id],photos=images[id];
    const alert=photos.find(f=>!f.area&&f.meters>300&&f.meters<surveys[id].length-500);
    if(alert){
      await page.evaluate(m=>{game.reset(game.route.station(m));game.step(.12)},alert.meters);
      await page.locator('#field-card img').evaluate(i=>i.decode());
      assert.equal(await page.locator('#field-card img').getAttribute('src'),'/field/'+alert.id+'.jpg');
      await page.locator('.field-peek').evaluate(b=>b.click());
      assert.equal(await page.locator('.field-chooser select').inputValue(),String(alert.id));
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>!game.state.paused);
    }
    const evidence=async(n,kind,weather,time)=>{
      const record=await page.evaluate(async({n,kind})=>{
        const q=s=>document.querySelector('#field-dialog '+s);
        const select=q('select'),label=q('.field-chooser small');
        if(kind!=='north'&&kind!=='exif'){
          select.value=String(n);
          select.dispatchEvent(new Event('change'));
        }else q(kind==='north'?'.field-aerial':'.field-exif').click();
        for(let i=0;i<120;i++){
          if(q('canvas').style.visibility!=='hidden'&&label.textContent&&!q('figure img').hidden)break;
          await new Promise(requestAnimationFrame);
        }
        const c=q('canvas'),img=q('figure img');
        if(c.style.visibility==='hidden'||img.hidden)throw Error('missing reference '+n+' '+q('.field-description').innerText);
        await img.decode();
        if(kind==='north'&&(!label.textContent.includes('北向上')||img.naturalWidth!==192))throw Error('north control failed');
        if(kind==='exif'&&!label.textContent.includes('按原片定位'))throw Error('camera record failed');
        const ctx=c.getContext('2d'),levels=[];
        for(let i=1;i<12;i++)for(let j=1;j<12;j++){
          const [r,g,b]=ctx.getImageData(i*c.width/12,j*c.height/12,1,1).data;
          levels.push(r+g+b);
        }
        return {data:c.toDataURL('image/jpeg',.87).split(',')[1],
          satellite:kind==='north'?img.src.split(',')[1]:'',view:label.innerText,detail:q('.field-description').innerText,
          range:Math.max(...levels)-Math.min(...levels),gl:game.renderer.getContext().getError(),
          time:game.settings.time,weather:game.drive.sky.weather};
      },{n,kind});
      assert.equal(record.gl,0);assert.equal(record.time,time);assert.equal(record.weather,weather);
      assert(record.range>2,id+' blank frame '+n+' '+kind+' '+time);
      const name=[mode,id,kind,weather,time,n].join('_')+'.jpg';
      const frame=Buffer.from(record.data,'base64');
      if(kind==='road'){
        const sha=createHash('sha256').update(frame).digest('hex');assert(!fingerprints.has(sha),'duplicate '+name);fingerprints.add(sha);
      }
      await writeFile(join(out,name),frame);
      if(record.satellite)await writeFile(join(out,id+'_'+n+'.png'),Buffer.from(record.satellite,'base64'));
      delete record.data;delete record.satellite;
      shots.push({name,n,kind,...record});
    };
    for(const [weather,time] of [['clear','day'],['cloud','day'],['clear','dusk'],['clear','night']]){
      if(quick&&shots.length)break;
      const before=await page.evaluate(([weather,time])=>{
        game.configure('weather',weather);game.configure('time',time);game.step(.1);game.render();
        document.getElementById('field-open').click();
        return [game.drive.s,game.drive.elapsed,game.drive.speed];
      },[weather,time]);
      assert.equal(await page.locator('#field-dialog nav button').count(),20);
      assert.equal(await page.locator('#field-dialog select option').count(),20+photos.length);
      const ordered=quick?[1,5,10,15,20]:places.map((_,i)=>i+1);
      for(const n of ordered){
        await evidence(-n,'road',weather,time);
        if(weather==='clear'&&time==='day')await evidence(-n,'north',weather,time);
      }
      if(weather==='clear'&&time==='day'){
        const actual=photos.filter(p=>!p.area).sort((a,b)=>a.meters-b.meters);
        for(const f of actual){
          if(quick&&!landmarkPose[id]?.[f.id])continue;
          await evidence(f.id,'ground',weather,time);
          if(f.camera?.azimuth!=null)await evidence(f.id,'exif',weather,time);
        }
        const region=photos.find(f=>f.area);
        await page.locator('#field-dialog select').selectOption(String(region.id));
        await page.locator('#field-dialog figure img').evaluate(img=>img.decode());
        assert(!await page.locator('.field-go').isVisible());
        assert(!await page.locator('.field-pair canvas').isVisible());
        await page.locator('#field-dialog select').selectOption('-1');
        await page.locator('.field-stack').evaluate(b=>b.click());
        await page.waitForFunction(()=>document.querySelector('.field-chooser small').textContent.includes('北向上'));
        await page.locator('.field-tuning input').first().fill('48');
        assert.equal(await page.locator('#field-dialog figure img').evaluate(img=>getComputedStyle(img).opacity),'0.48');
        await page.locator('.field-stack').evaluate(b=>b.click());
      }
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>!game.state.paused&&!document.querySelector('#field-dialog').open);
      assert.deepEqual(before,await page.evaluate(()=>[game.drive.s,game.drive.elapsed,game.drive.speed]));
      assert.deepEqual(errors,[]);
      console.log('rendered',mode,id,time,weather,shots.length);
    }
    if(!quick)assert.equal(fingerprints.size,80);
    await page.evaluate(()=>{game.reset(game.route.station(game.route.total*.55));game.step(.1);game.render()});
    await page.waitForFunction(()=>document.getElementById('loader').classList.contains('done'));
    await page.screenshot({path:join(out,mode+'_'+id+'.jpg'),quality:89});
    await writeFile(join(out,mode+'_'+id+'.json'),JSON.stringify({mode,id,profile,shots,quick},null,2));
    await page.close();
    console.log('PASS',mode,id,shots.length);
  }
}finally{host.close();await browser.close()}
