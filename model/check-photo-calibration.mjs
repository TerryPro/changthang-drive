// Check the reference-to-game handoff without requiring the private photo pack.
import assert from 'node:assert/strict';
import {expedition} from '../expedition.js';
import {sections} from '../field-profile.js';
import {photoNotes,studies} from '../photo-notes.js';
import stations from '../data/range-stations.json' with {type:'json'};
import atlas from '../data/namco-photos.json' with {type:'json'};

let groups=0,images=0,pairs=0,views=0,km=0;
const nearIDs=new Set(atlas.photos.map(o=>o.id));
for(const [id,points] of Object.entries(sections)){
  const [condensed,original]=[false,true].map(flag=>expedition(id,flag));
  assert.equal(condensed.length,20000);assert.equal(original.total,points.at(-1)[0]);
  assert.equal(points[0][0],0);km+=original.total/1000;
  for(const [i,row] of points.entries()){
    assert.equal(row.length,5);
    assert(row.slice(1).every(v=>Number.isFinite(v)&&v>=0&&v<=1));
    if(i)assert(row[0]>points[i-1][0],id+' order');
  }
  const index=photoNotes[id];
  for(const [key,sets] of Object.entries(index)){
    assert(id==='namco'?nearIDs.has(+key):stations[id][key-1],id+' station '+key);
    pairs++;
    for(const [title,category,author,url,seq,n] of sets){
      assert(title&&category&&author&&/^\d+-\d+-1\.html#postmessage_\d+$/.test(url));
      assert(Number.isInteger(n)&&n>0&&Number.isInteger(seq)&&seq>0);
      images+=n;groups++;
    }
  }
  for(const k of Object.keys(studies[id]??{})){
    assert(id==='namco'?nearIDs.has(+k):stations[id][-k-1]);views++;
  }
  const a=original.activate(),b=condensed.activate();
  for(let m=0;m<=original.total;m+=5){
    const s=condensed.station(m);
    for(let c=0;c<4;c++){
      const val=a.profile(m,c);
      assert(Math.abs(val-b.profile(s,c))<.001,id+' profile mismatch '+m);
      assert(Math.abs(val-a.profile(m-1,c))<.003,id+' profile step '+m);
    }
    for(const path of [a,b])for(const d of [-3.5,-1.7,0,1.7,3.5]){
      const t=path===a?m:s;
      assert(Number.isFinite(path.surface(t,d)));
      assert(Math.abs(path.surface(t+.1,d)-path.surface(t,d))<.08,id+' lane discontinuity '+m);
    }
  }
  console.log(id,points.length,'anchors,',Object.values(index).flat().length,'photo groups');
}
assert.deepEqual([Object.keys(sections).length,groups,images,pairs,views],[7,67,220,39,9]);
console.log('PASS',km,'original km plus 140 scenic km,',groups,'groups,',images,'study photos,',pairs,'comparisons,',views,'close-ups');
