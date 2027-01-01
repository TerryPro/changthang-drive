// Render the in-game atlas at full resolution without starting a driving session.
import {chromium} from 'playwright';
import {build} from 'esbuild';
import {mkdir,readFile,writeFile,mkdtemp,unlink,rmdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import os from 'node:os';
import {featureNames} from '../highlights.js';
const out=path.resolve(process.env.CHANGTHANG_OUT||'.tools','全景探索地图');
await mkdir(out,{recursive:true});
const temp=await mkdtemp(path.join(os.tmpdir(),'changthang-map-'));
const url=path.join(temp,'render.html');
const js=await build({stdin:{contents:`
import {createPanorama,mapName} from './panorama.js';
import {route,LENGTH,stages,spurs} from './route.js';
window.draw=(raw)=>{
  const canvas=document.querySelector('canvas');
  const data=Uint8Array.from(atob(raw),x=>x.charCodeAt(0));
  if(data.length!==401*441*4||Math.abs(route.distanceAt(LENGTH)-20000)>.01||stages.length!==8||spurs.length!==3)throw Error('invalid corridor');
  createPanorama(data)(canvas);return [mapName,route.goal,canvas.toDataURL('image/png').split(',')[1]];
};`,resolveDir:process.cwd()},minify:true,bundle:true,write:false});
await writeFile(url,'<!DOCTYPE html><meta charset=utf-8><canvas></canvas><script>'+js.outputFiles[0].text+'</script>');
const browser=await chromium.launch({channel:'chrome'});
const cards=[];
try{
  const page=await browser.newPage();
  const original=['lake','tanggula','glacier'];
  for(const type of ['highlights','classic','geo']){
    for(const id of type==='highlights'?featureNames:original){
      await page.goto(pathToFileURL(url).href+'?test&alignment='+type+'&route='+id);
      const grid=await readFile('assets/'+(type==='highlights'?'ridge-'+id:'relief')+'.bin');
      const off=type==='highlights'?0:original.indexOf(id)*401*441*4;
      const [name,goal,png]=await page.evaluate(data=>window.draw(data),grid.subarray(off,off+401*441*4).toString('base64'));
      const label=String(cards.length+1).padStart(2,'0')+' '+name;
      const file=label+'.png';
      await writeFile(path.join(out,file),Buffer.from(png,'base64'));
      console.log(label);
      cards.push(`<a href="${file}"><img src="${file}" alt="${name}" loading="lazy"><strong>${label}</strong><span>${goal} · 20 km</span></a>`);
    }
  }
}finally{await browser.close();await unlink(url);await rmdir(temp);}
await writeFile(path.join(out,'index.html'),`<!DOCTYPE html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>羌塘无人区 · 全景探索图册</title><style>
body{background:#102830;color:#fff7e3;margin:5vw;font:16px system-ui,"Microsoft YaHei",sans-serif}header,main{max-width:1520px;margin:auto}
h1{font-size:clamp(24px,4vw,56px);font-family:serif;letter-spacing:.08em;margin:.24em 0}small{color:#edbb70;letter-spacing:.24em}
p,span{color:#add0c6}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,398px),1fr));gap:22px;padding:28px 0}
a{border-radius:16px;color:#fff8df;text-decoration:none;overflow:hidden;background:#0c1f26;font-size:15px;padding-bottom:16px;box-shadow:0 2px 14px #020e1236}
img{width:100%;display:block;margin-bottom:14px;aspect-ratio:1.92}a:hover{outline:2px solid #ffbd57}strong{padding:0 14px}span{font-size:13px;display:block;margin:5px 14px 0}
</style><header><small>CHANGTHANG DRIVE　/　ATLAS</small><h1>高原全景探索图册</h1><p>七条精华线 · 三条经典线 · 三条地理改编线　　点击图片查看原图</p></header><main>${cards.join('')}</main>
<p>游戏地形示意，仅供探索。高程数据来源 Copernicus DEM。地理改编线路 © OpenStreetMap 贡献者。</p></html>`);
