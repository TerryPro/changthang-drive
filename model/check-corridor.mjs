// Exercise actual in-game camera shortcuts, streaming and off-road clearance.
import {chromium} from 'playwright';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {serveSource} from './dev.mjs';
import assert from 'node:assert/strict';
import fields from '../data/field-views.json' with {type:'json'};
import {photoNotes,studies} from '../photo-notes.js';
import catalog from '../data/corridor.json' with {type:'json'};
const dir=process.env.CORRIDOR_OUT||'.tools/corridor';
const roads=process.env.ROADS?.split(',')??Object.keys(fields);
const host=await serveSource({local:process.argv.includes('--local-tank')});
const b=await chromium.launch({channel:'chrome',args:['--enable-gpu','--mute-audio']});
await mkdir(dir,{recursive:true});
try{
  for(const mode of process.env.ALIGNMENT?[process.env.ALIGNMENT]:['scenic','original'])for(const id of roads){
    const p=await b.newPage({viewport:{width:1366,height:768}});
    p.setDefaultTimeout(100000);
    const errors=[];
    p.on('pageerror',e=>{errors.push(e.message.slice(0,360));console.log(e.message.slice(0,360))});
    p.on('console',m=>{if(m.type()==='error'){errors.push(m.text().slice(-520));console.log(m.text().slice(-520))}});
    p.on('response',r=>{if(r.status()>=400)errors.push(r.url())});
    await p.goto(host.url+'?test&route='+id+'&alignment='+mode+'&car=tank300&quality=high&resolution=fixed&weather=clear&time=day&optics=film');
    await p.waitForFunction(()=>window.game||document.querySelector('#loader.failed'));
    assert.deepEqual(errors,[]);
    const stats=await p.evaluate(()=>{
      const {scene,route:r}=game,root=scene.getObjectByName('沿线路网地物');
      const sites=[];
      scene.traverse(o=>{
        if(o.userData.osm){
          const nearest=r.path.nearest(o.position.x,o.position.z);
          sites.push([o.userData.osm,nearest?.distance??999]);
        }
      });
      return {...root.userData.counts,sites,channels:r.path.channels.length};
    });
    console.log(mode,id,JSON.stringify(stats));
    if(catalog[id].lines.length)assert(stats.pylons>0);
    if(id==='g109')assert(stats.rail>100&&stats.channels>=2);
    if(id==='g318')assert(stats.buildings>80);
    if(id==='kailash'||id==='g219')assert(stats.buildings>20);
    for(const [,d] of stats.sites)assert(d>=9,'site blocks road');
    const at=await p.evaluate(()=>{game.step(.1);game.render();document.querySelector('#field-open').click();return game.drive.s});
    async function grade(spot,weather){
      const q=p.locator('#field-dialog');
      const pick=q.locator('[data-focus="'+spot+'"]');
      await pick.evaluate(b=>b.click());
      await p.waitForFunction(id=>{
        const canvas=document.querySelector('#field-dialog canvas');
        return canvas.style.visibility!=='hidden'&&document.querySelector('#field-dialog select').value===String(id);
      },spot);
      const data=await q.locator('canvas').evaluate(c=>{
        if(game.renderer.getContext().getError())throw Error('GL error');
        return c.toDataURL('image/jpeg',.93).split(',')[1];
      });
      assert(data.length>4000);
      await writeFile(join(dir,[mode,id,weather,spot].join('_')+'.jpg'),Buffer.from(data,'base64'));
    }
    for(const [spot,,source] of fields[id]){
      await grade(spot,'clear');
      const anchor=p.locator('.field-guide');
      assert.equal(await anchor.getAttribute('href'),source?'https://www.8264.com/youji/'+source+'.html':null);
    }
    const refs=photoNotes[id]??{},lenses=studies[id]??{};
    const checks=await p.evaluate(async({refs,lenses,namco})=>{
      const root=document.querySelector('#field-dialog'),select=root.querySelector('select');
      const near=root.querySelector('.field-sight'),canvas=root.querySelector('canvas');
      const land=game.scene.getObjectByName('沿途实拍校准');
      const names=land.children.map(o=>o.name);
      for(const node of land.children){
        const pos=node.position;
        const n=game.route.path.nearest(pos.x,pos.z);
        if(n&&n.distance<node.userData.radius+6)throw Error(node.name+' clearance');
        if(!Number.isFinite(pos.y)||!node.children.length)throw Error(node.name+' geometry');
      }
      const wait=async()=>{
        for(let i=0;i<120;i++){
          await new Promise(requestAnimationFrame);
          if(canvas.style.visibility!=='hidden'&&canvas.width&&root.querySelector('.field-description').textContent!=='正在取景…')return;
        }
        throw Error('camera not ready');
      };
      const studies={},keys=[...new Set([...Object.keys(refs).map(v=>namco?v:String(-v)),...Object.keys(lenses)])];
      let count=0;
      for(const k of keys){
        select.value=k;
        if(select.value!==k)throw Error('missing option '+k);
        select.dispatchEvent(new Event('change'));await wait();
        const sources=refs[namco?k:-k]??[];
        for(const source of sources){
          const url=root.querySelector('.drive-original')?.href;
          if(url!=='https://bbs.8264.com/thread-'+source[3])throw Error('reference mismatch '+k);
          if(sources.length>1)root.querySelector('.drive-sources button').click();
          count++;
        }
        if(!lenses[k])continue;
        const name=lenses[k];
        if(!names.includes(name)||near.hidden)throw Error('missing site '+name+' '+names.join(' '));
        near.click();await wait();
        if(!root.querySelector('.field-description').innerText.includes(name)||!root.querySelector('.field-stack').disabled||
            !root.querySelector('.field-go').hidden||game.renderer.getContext().getError())throw Error('failed inspection '+name);
        studies[name]=canvas.toDataURL('image/jpeg',.94).split(',')[1];
        near.click();await wait();
        if(root.querySelector('.field-pair').classList.contains('study'))throw Error('inspection did not exit');
      }
      return {count,studies};
    },{refs,lenses,namco:id==='namco'});
    assert.equal(checks.count,Object.values(refs).flat().length);
    for(const [name,image] of Object.entries(checks.studies)){
      assert(image.length>4000);
      await writeFile(join(dir,mode+'_'+id+'_site_'+name+'.jpg'),Buffer.from(image,'base64'));
    }
    console.log('PHOTO',id,mode,checks.count,Object.keys(checks.studies));
    await p.keyboard.press('Escape');
    await p.waitForFunction(()=>!game.state.paused);
    assert.equal(await p.evaluate(()=>game.drive.s),at);
    if(['wild','namco','g219'].includes(id)){
      for(const weather of ['rain','snow']){
        await p.evaluate(w=>{
          game.configure('weather',w);game.step(.6);game.render();
          document.querySelector('#field-open').click();
        },weather);
        for(const [spot] of fields[id])await grade(spot,weather);
        await p.keyboard.press('Escape');
        await p.waitForFunction(()=>!game.state.paused);
      }
    }
    assert.deepEqual(errors,[]);
    await p.close();
    console.log('PASS',id,mode);
  }
}finally{host.close();await b.close()}
