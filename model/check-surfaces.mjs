import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import sheets from '../data/expeditions.json' with {type:'json'};
import manifest from '../free-assets.json' with {type:'json'};
import {wetTrack,rutAxis,rutWander,rutDistance,profileOffset,frostSwell} from '../corridor-road.js';
import {tireProfile} from '../road-contact.js';

for(const [id,sheet] of Object.entries(sheets)){
  const name='surface-'+id+'.bin';
  const bytes=await readFile(new URL('../assets/'+name,import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest[name]);
  const data=sheet.ranges?inflateSync(bytes):bytes;
  let offset=0;
  const coverage=[];
  for(const [,,,width,height] of sheet.layouts){
    const count=width*height,field=new Uint16Array(data.buffer,data.byteOffset+offset,count);
    let filled=0;const plants=new Set(),albedo=new Set(),occlusion=new Set();
    for(const p of field){
      if(!p)continue;
      filled++;
      plants.add(p>>5&31);albedo.add(p&31);occlusion.add(p>>13);
    }
    assert(filled>count*.97&&plants.size>4&&albedo.size>8&&occlusion.size>2,id);
    coverage.push((filled*100/count).toFixed(2));offset+=count*2;
  }
  assert.equal(offset,data.length);
  console.log('PASS',id,'valid pixels %',...coverage);
}
const tire=(s,x,gravel=0,snow=0)=>{
  const wheel={gravel,snow};
  tireProfile(s,x,wheel,true);return wheel;
};
const patch=tire(26+1.91*.24,1.91),other=tire(26+1.91*.24,-1.91);
assert.equal(patch.repair,1);assert.equal(other.repair,0);
let peak=0,both=0,grit=0;
for(let i=0;i<4000;i++){
  const s=i*.083;
  const front=tire(s,2.53),back=tire(s-2.75,2.53);
  assert(Math.abs(front.bed)<.025);
  peak=Math.max(front.impact,peak);
  if(front.impact>.9&&back.impact>.9)both++;
  grit+=Math.abs(tire(s,5,1).bed);
}
assert(peak>.75&&both===0&&grit>10);
console.log('PASS independent contact, axle spacing and rough shoulders');

// Check wet tracks, vertical wheel samples and the crown independently
// over the full northern track, including negative lateral coordinates.
let pools=0;
for(let s=0;s<=40000;s+=.5){
  const centre=rutWander(s);
  assert(rutAxis(s)>.79&&rutAxis(s)<1.03);
  for(const side of [-1,1]){
    const wheel=centre+side*rutAxis(s);
    const h=profileOffset('wild',s,wheel);
    assert(rutDistance(s,wheel)<1e-6);
    assert(wetTrack(s,wheel,0)===0&&wetTrack(s,wheel,1)>=wetTrack(s,centre,1));
    if(wetTrack(s,wheel,1)>.5)pools++;
    assert(h>-.13&&h<profileOffset('wild',s,centre));
    assert(Math.abs(profileOffset('wild',s+.12,wheel)-h)<.016);
    assert(Math.abs(frostSwell(s,wheel))<.043);
  }
}
assert(pools>3000);
console.log('PASS 160002 independent tyre samples, bounded frost heave and dry/wet rut alignment');
