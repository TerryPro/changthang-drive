// List control intervals in original and condensed metres without implying
// that a linked photograph was actually taken inside the interval.
import {writeFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {expedition} from '../expedition.js';
import {sections} from '../field-profile.js';
import {photoNotes} from '../photo-notes.js';
import stations from '../data/range-stations.json' with {type:'json'};
import namco from '../data/namco-photos.json' with {type:'json'};
const dir=process.env.CHANGTHANG_QA||'.tools/v71';
const names={wild:'羌塘荒原',g109:'青藏公路',g318:'川藏公路',g219:'新藏公路',everest:'珠峰公路',kailash:'神山圣湖',namco:'纳木错'};
const rows=[['路线','段号','原长起点 m','原长终点 m','精华起点 m','精华终点 m','起点松散颗粒','起点磨损','起点植被','起点裸岩','终点松散颗粒','终点磨损','终点植被','终点裸岩','游戏取景点','外观分组数','本地参考图数','题材索引（不代表实拍坐标）']];
let n=0;
for(const [id,table] of Object.entries(sections)){
  const drive=expedition(id,false);
  const points=id==='namco'?namco.stops.map(t=>[t.m,t.name]):stations[id];
  const groups=Object.entries(photoNotes[id]).flatMap(([key,data])=>{
    const m=id==='namco'?namco.photos.find(p=>p.id===+key).meters:points[key-1][0];
    return data.map(([title,kind,,,,count])=>({m,title,kind,count}));
  });
  for(let i=1;i<table.length;i++){
    const [a,...start]=table[i-1],[b,...end]=table[i];
    const inside=m=>m>=a&&(m<b||i===table.length-1&&m===b);
    const refs=groups.filter(t=>inside(t.m));
    const photos=refs.reduce((total,t)=>total+t.count,0);n+=photos;
    rows.push([names[id],i,a,b,drive.station(a).toFixed(2),drive.station(b).toFixed(2),...start,...end,
      points.filter(([m])=>inside(m)).map(p=>p[1]).join('、'),refs.length,photos,
      refs.length?refs.map(t=>t.kind+' / '+t.title).join('，'):'地形、地表和相邻段插值，本段无独立图组']);
  }
}
assert.equal(n,220);assert.equal(rows.length,99);
await mkdir(dir,{recursive:true});
const csv=rows.map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(',')).join('\r\n');
await writeFile(join(dir,'七线逐段校准.csv'),'\ufeff'+csv+'\r\n');
console.log('Reviewed',rows.length-1,'intervals,',n,'reference images,',rows.slice(1).filter(row=>row.at(-2)>0).length,'intervals with photo groups');
