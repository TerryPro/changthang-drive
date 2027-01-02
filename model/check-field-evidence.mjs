import assert from 'node:assert/strict';
import {coverage,sourceKind,sourceLink} from '../field-evidence.js';

const sheet={bounds:[90,30,91,31],trace:[[0,720],[2,720],[4,720],[6,720]]};
const stops=[[0,'A'],[25,'B'],[50,'C'],[75,'D']];
const site=(i,extra={})=>({
  lon:90+(i-1)*2/1800,lat:30.5,id:i,spot:i,meters:(i-1)*25,
  source:'https://commons.wikimedia.org/wiki/File:'+i,previewSHA256:String(i),offset:0,...extra
});
const count=(...photos)=>coverage(sheet,stops,photos).covered;
assert.equal(count(...[1,2,3,4].map(i=>site(i))),4);
assert.equal(count(site(1),site(1,{id:12})),1);
for(const variant of [{source:site(1).source},{previewSHA256:'1'},{id:1},{lon:90.0001}])
  assert.equal(count(site(1),site(2,variant)),1);
for(const variant of [{area:'regional'},{track:{derived:true}},{subject:'detail'},{offset:501},{lon:null},{lat:undefined},
  {lon:90.007},{lon:90.004,accuracy:140},{meters:501}])
  assert.equal(count(site(1,variant)),0);
assert.equal(sourceKind(site(1,{subject:'detail'})),'detail');
assert.equal(sourceLink(site(1)),site(1).source);
const observation='https://www.inaturalist.org/observations/131158921';
assert.equal(sourceLink({provider:'iNaturalist',source:observation}),observation);
for(const source of [observation+'x',observation.replace('.org/','.org.invalid/'),
  observation.replace('https:','http:'),'https://commons.wikimedia.org.invalid/wiki/File:x',
  'https://u@commons.wikimedia.org/wiki/File:x','javascript:void(0)'])
  assert.equal(sourceLink({provider:'iNaturalist',source}),null);
console.log('PASS unique ground coverage, uncertainty, source URLs, macros and regional exclusions');
