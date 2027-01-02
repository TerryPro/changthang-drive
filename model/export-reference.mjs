// Export the actual WebGL results produced by check-v7, including credits.
// This is a local artifact. The Commons previews are never added to Git.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {namcoPack} from './namco-pack.mjs';

const folder=process.env.CHANGTHANG_QA||'.tools/v7';
const mode=process.argv.includes('--original')?'original':'scenic';
const evidence=JSON.parse(await readFile(join(folder,mode+'.json'),'utf8'));
const images=await namcoPack(process.env.CHANGTHANG_PHOTOS);
const names=['clear-day','cloud-day','clear-dusk','clear-night'];
const jpg=async file=>'data:image/jpeg;base64,'+(await readFile(file)).toString('base64');
const items=[];
for(const id of new Set(evidence.map(x=>x.id))){
  const ref=images.find(x=>x.photo.id===id);
  if(!ref)throw Error('Missing reference '+id);
  const shots=evidence.filter(a=>a.id===id);
  const views=[];
  for(const key of names){
    const name=mode+'-'+key+'-'+id+'.jpg';
    if(!shots.some(a=>a.name===name&&a.error===0))throw Error('Missing frame '+name);
    views.push(await jpg(join(folder,name)));
  }
  items.push({...ref.photo,sourceImage:await jpg(ref.file),views,pose:shots[0].view});
}
if(items.length<20)throw Error('Too few stations');
const template=await readFile(new URL('./reference.html',import.meta.url),'utf8');
const html=template.replace('<!--LAYOUT-->',mode==='scenic'?'20 km 精华驾驶':'60 km 原长驾驶')
  .replace('/*EVIDENCE*/',()=>JSON.stringify(items).replaceAll('<','\\u003c'));
await writeFile(join(folder,'纳木错实景对照-'+mode+'.html'),html);
console.log(items.length,'reference views,',evidence.length,'renders');
