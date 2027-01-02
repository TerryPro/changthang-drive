// Export only the game captures and attribution links. No 8264 images or
// contact information are copied, embedded, or requested by the review page.
import {readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {expedition} from '../expedition.js';
import labels from '../data/field-views.json' with {type:'json'};
import stations from '../data/range-stations.json' with {type:'json'};
import range from '../data/range-photos.json' with {type:'json'};
import namco from '../data/namco-photos.json' with {type:'json'};

const dir=process.env.CORRIDOR_OUT||'.tools/corridor';
const routes={
  wild:['羌塘荒原','北段砂石路','两侧车辙随道路轻微摆动。轮胎、水洼和霜带使用同一条轮迹。'],
  g109:['青藏公路','G109','看桥头的横向标线、红色栏杆和后方铁路。楚玛尔河站以路网点位定位，站房与铁塔外观为估算。'],
  g318:['川藏公路','G318','山口的牛头标志与经幡、鲁朗的林间弯道和镇区房屋。7782 指南迦巴瓦峰，不代表垭口海拔。'],
  g219:['新藏公路','G219 · 日土','湖畔碎石路肩向蓝绿色浅水过渡，沿岸接入日赛浦隧道群。'],
  everest:['珠峰公路','S515','俯瞰多层回头弯及外侧护栏，再切到山口查看远处雪峰。道路使用铺装布局。'],
  kailash:['神山圣湖','G219 · 霍尔','查看冈仁波齐雪帽与岩层、草原牧栏和巴嘎镇沿线房屋。未将来源不明的公里碑放进道路。'],
  namco:['纳木错东岸','X105','从湖滩观察浅水石床、雨纹和降雪时的碎冰。冰缘是天气效果，未改变通行边界。']
};
let screenshots=0;
const data=[];
for(const [id,[title,code,hint]] of Object.entries(routes)){
  const r=expedition(id,false);
  const views=[];
  for(const [spot,label,source,author,detail] of labels[id]){
    const photos=id==='namco'?namco.photos:range[id];
    const m=spot<0?stations[id][-spot-1][0]:photos.find(p=>p.id===spot).meters;
    const weather=['g219','namco','wild'].includes(id)?['clear','rain','snow']:['clear'];
    for(const scale of ['original','scenic'])for(const w of weather){
      const image=await readFile(join(dir,[scale,id,w,spot].join('_')+'.jpg'));
      assert(image[0]===255&&image[1]===216&&image.length>3000);
      screenshots++;
    }
    assert(!source||/^\d+(?:-\d+)?$/.test(source));
    views.push({spot,label,source,author,detail,m,s:r.station(m),weather});
  }
  data.push({id,title,code,hint,views});
}
const html=(await readFile(new URL('./corridor-review.html',import.meta.url),'utf8'))
  .replace('/*DATA*/',()=>JSON.stringify(data).replaceAll('<','\\u003c'));
await writeFile(join(dir,'七线风景对照.html'),html);
console.log('PASS',data.length,'routes',screenshots,'game views');
