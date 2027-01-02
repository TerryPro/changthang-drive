// Only carve a channel when the OSM stream intersects a mapped bridge.
// The channel profile and the water stage under the deck are estimates.
// All distances in this file are in the active driving layout's metres.
import {path,route,roadY,sector,spurOffset} from './route.js';
import data from './data/corridor.json' with {type:'json'};

const ease=t=>{t=Math.min(1,Math.max(0,t));return t*t*(3-2*t)};
export function bridgeValleys(){
  const spans=route.sheet.ranges?.ways.filter(w=>w.kind==='bridge')??[];
  const cells=new Map();
  const cell=(x,z)=>Math.floor(x/160)*10000+Math.floor(z/160);
  const channels=[];
  for(const [id,m,kind] of data[sector].rivers){
    const bridge=spans.find(w=>m>=w.start&&m<=w.end);
    const s=route.station(m),p=path.point(s);
    const length=Math.min(s-route.station(bridge.start),route.station(bridge.end)-s);
    const width=Math.min(kind==='river'?46:9,length*.78);
    if(width<3.6)continue;
    const reach=kind==='river'?235:106;
    const channel={id,s,p,level:roadY(s)-2.85,sn:Math.sin(p.a),cs:Math.cos(p.a),width,reach};
    channels.push(channel);
    const r=reach+width;
    for(let a=Math.floor((p.x-r)/160);a<=Math.floor((p.x+r)/160);a++)
      for(let b=Math.floor((p.z-r)/160);b<=Math.floor((p.z+r)/160);b++){
        const k=a*10000+b;if(!cells.has(k))cells.set(k,[]);
        cells.get(k).push(channel);
      }
  }
  function at(x,z){
    const segments=cells.get(cell(x,z));
    if(!segments)return null;
    for(const ch of segments){
      const a=x-ch.p.x,b=z-ch.p.z,t=a*ch.cs+b*ch.sn,edge=Math.abs(t);
      if(edge>=ch.reach)continue;
      const bend=ch.width*ease(edge/85)*(.37*Math.sin(t*.066)+.28*Math.sin(t*.02));
      const d=Math.abs(a*ch.sn-b*ch.cs-bend);
      const w=ch.width*(1+.16*Math.sin(t*.086));
      const factor=(1-ease((d-w*.42)/(.81*w+3.1)))*(1-ease((edge-ch.reach*.72)/(ch.reach*.28)));
      if(factor<=0)continue;
      const near=path.nearest(x,z);
      if(near&&Math.abs(near.s-ch.s)>ch.width*1.48+5&&
        Math.min(near.distance,Math.abs(near.d-spurOffset(near.s)))<10)continue;
      return {weight:factor,level:ch.level};
    }
    return null;
  }
  return channels.length?{at,channels}:null;
}
