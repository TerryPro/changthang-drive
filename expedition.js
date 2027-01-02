// Survey positions are metres east/north. Rendering uses east / up / south.
// An arc station always increases in the direction of travel, even on hairpins.
import {createProfile} from './field-profile.js';
import {profileOffset,frostSwell} from './corridor-road.js';
import sheets from './data/expeditions.json' with {type:'json'};

const itinerary={
  namco:['当亚线 · 那根拉山口','纳木错东岸方向',[0,7250,9500,19750,24250,31500,40500,51250,52250],
    '山谷出发|上山回头弯|长坡过渡|那根拉山口|下坡进镇|草场与远湖|湖盆横穿|湖湾转向|近湖收尾'],
  wild:['双湖以北 · 荒原公路','长红山方向',null,'双湖荒原|浅色砾地|开阔谷地|风口|高原脊线|缓坡|山前河谷|荒原北段'],
  g109:['青藏公路 · G109','五道梁方向',null,'高寒草甸|冻土长路|流云草场|开阔谷地|荒原起伏|迁徙走廊|桥头远眺|五道梁'],
  g318:['川藏公路 · G318','鲁朗河谷',[0,4100,8200,14500,20800,26000,31200,37300],
    '山腰起步|色季拉山脊|林线下坡|林间弯道|谷地|鲁朗方向|高山草甸|峡谷北段'],
  g219:['新藏公路 · G219','班公错东湾',null,'日土南段|砾石谷地|风蚀山坡|日土方向|冲积扇|湖盆山脚|山岩与水|班公错东段'],
  everest:['珠峰公路 · S515','珠峰方向',[0,4200,9200,15000,21625,24400,29800,34900],
    '山前谷地|高原长坡|回头弯|接近山口|加吾拉山口|下山连弯|层叠盘山路|谷地回望'],
  kailash:['神山圣湖 · G219','霍尔方向',null,'巴嘎方向|山脚缓坡|神山远眺|开阔河滩|牧场|湖盆边缘|长坡远景|霍尔方向']
};
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const mix=(a,b,t)=>a+(b-a)*t;
export function expedition(id,original) {
  const sheet=sheets[id],samples=sheet.samples,total=sheet.length;
  const [desc,goal,markers,sequence]=itinerary[id];
  const length=original?total:20000, last=samples.length-1;
  const column=original?0:5,up=original?3:7;
  // Indexed by *driving* station, not by the displayed reference kilometres.
  function index(s){
    if(original)return clamp(s/25,0,last);
    let lo=0,hi=last;
    while(hi-lo>1){const k=(lo+hi)>>1;if(samples[k][4]<=s)lo=k;else hi=k}
    return lo+clamp((s-samples[lo][4])/(samples[hi][4]-samples[lo][4]),0,1);
  }
  function read(t,k){
    const i=Math.min(last-1,Math.floor(t));
    return mix(samples[i][k],samples[i+1][k],t-i);
  }
  const distanceAt=s=>25*index(s);
  const station=m=>original?clamp(m,0,total):read(clamp(m/25,0,last),4);
  const altitude=s=>read(index(s),2);
  const floor=Math.min(...samples.map(p=>p[up]))-28;
  const roadY=s=>read(index(s),up)-floor;
  const stages=sequence.split('|').map((name,i)=>({
    name,s:station(markers?.[i]??total*i/8),surface:id==='wild'?'砂砾车辙':id==='everest'?'盘山公路':id==='g318'?'河谷公路':'高原柏油路'
  }));
  const info={id,length,total,original,sheet:{...sheet,desc},distanceAt,station,altitude,stages,goal,description:desc,
    baseAltitude:altitude(0)-roadY(0),roadY,roadX:()=>0,highlight:true};
  // Only materialize the selected road. Resample every two metres, with a
  // symmetric low-pass kernel to avoid yaw steps at survey sample boundaries.
  info.activate=()=>{
    const n=length/2+1,x=new Float64Array(n),z=new Float64Array(n),az=new Float64Array(n);
    const bin=96,buckets=new Map();
    for(let i=0;i<n;i++){
      const t=index(i*2);
      x[i]=read(t,column);z[i]=-read(t,column+1);
    }
    for(const arr of [x,z]) {
      const src=arr.slice();
      for(let i=4;i<n-4;i++)arr[i]=(src[i]*70+(src[i-1]+src[i+1])*56+(src[i-2]+src[i+2])*28+(src[i-3]+src[i+3])*8+src[i-4]+src[i+4])/256;
    }
    let arc=0;
    const acc=new Float64Array(n);
    for(let i=1;i<n;i++){
      arc+=Math.hypot(x[i]-x[i-1],z[i]-z[i-1]);acc[i]=arc;
    }
    // Normalize arc length after smoothing without changing the reference clock.
    const sx=x.slice(),sz=z.slice(),scale=length/arc;
    let j=1;
    for(let i=0;i<n;i++){
      const at=i*2/scale;
      while(j<n-1&&acc[j]<at)j++;
      const f=(at-acc[j-1])/(acc[j]-acc[j-1]);
      x[i]=mix(sx[j-1],sx[j],f)*scale;z[i]=mix(sz[j-1],sz[j],f)*scale;
    }
    // Ease heading changes at the tightest switchbacks. Smoothing XY alone
    // cuts the corner and makes the inside radius smaller. Integrate a
    // smoothed unit tangent, then distribute drift over adjacent straights.
    if(id==='everest'){
      for(let i=1;i<n;i++){
        const yaw=Math.atan2(x[i]-x[i-1],z[i-1]-z[i]);
        az[i]=i===1?yaw:az[i-1]+wrap(yaw-az[i-1]);
      }
      const ex=new Float64Array(n),ez=new Float64Array(n);
      let rx=x[0],rz=z[0];
      for(let i=1;i<n;i++){
        let sum=0,weight=0;
        for(let j=-16;j<=16;j++){
          const w=Math.exp(-j*j/61);
          sum+=az[clamp(i+j,1,n-1)]*w;weight+=w;
        }
        rx+=2*Math.sin(sum/weight);rz-=2*Math.cos(sum/weight);
        ex[i]=rx-x[i];ez[i]=rz-z[i];
      }
      for(let i=0;i<n;i++){
        let u=0,v=0,w=0;
        for(let j=-96;j<=96;j+=4){
          const f=1-Math.abs(j)/100,t=clamp(i+j,0,n-1);
          u+=f*ex[t];v+=f*ez[t];w+=f;
        }
        x[i]+=ex[i]-u/w;z[i]+=ez[i]-v/w;
      }
    }
    let fitted=0;
    for(let i=1;i<n;i++)fitted+=Math.hypot(x[i]-x[i-1],z[i]-z[i-1]);
    for(let i=0;i<n;i++){x[i]*=length/fitted;z[i]*=length/fitted}
    for(let i=0;i<n;i++){
      const l=Math.max(0,i-2),r=Math.min(n-1,i+2);
      const a=Math.atan2(x[r]-x[l],z[l]-z[r]);
      az[i]=i?az[i-1]+wrap(a-az[i-1]):a;
      if(i%4===0||i===n-1){
        const k=Math.floor(x[i]/bin)*65536+Math.floor(z[i]/bin);
        if(!buckets.has(k))buckets.set(k,[]);
        buckets.get(k).push(i);
      }
    }
    function heading(s){
      const t=clamp(s*.5,0,n-1),i=Math.min(n-2,t|0);
      return mix(az[i],az[i+1],t-i);
    }
    function point(s,d=0){
      const t=clamp(s*.5,0,n-1),i=Math.min(n-2,t|0),a=heading(s),over=s-t*2;
      return {x:mix(x[i],x[i+1],t-i)+Math.cos(a)*d+Math.sin(a)*over,
        z:mix(z[i],z[i+1],t-i)+Math.sin(a)*d-Math.cos(a)*over,a};
    }
    // Nearest road for world-space queries. The car keeps its own continuous
    // station, so a neighbouring shelf can never steal the vehicle.
    function nearest(wx,wz){
      const bx=Math.floor(wx/bin),bz=Math.floor(wz/bin);
      let best=Infinity,k=-1;
      for(let i=bx-1;i<=bx+1;i++)for(let j=bz-1;j<=bz+1;j++){
        const list=buckets.get(i*65536+j);if(!list)continue;
        for(const v of list){const d=(x[v]-wx)**2+(z[v]-wz)**2;if(d<best){best=d;k=v}}
      }
      if(k<0)return null;
      let along=2*k;
      const dx=wx-x[k],dz=wz-z[k];
      along+=clamp(dx*Math.sin(az[k])-dz*Math.cos(az[k]),-8,8);
      const p=point(along);
      return {s:along,d:(wx-p.x)*Math.cos(p.a)+(wz-p.z)*Math.sin(p.a),distance:Math.hypot(wx-p.x,wz-p.z),postDistance:Math.sqrt(best)};
    }
    // In a tight pass two different shelves can be less than 50 m apart.
    // Use the surrounding road samples only for grading the terrain between
    // them. Tyres, navigation and station projection keep the exact road.
    const roadPosts=new Float32Array(n);
    for(const list of buckets.values())for(const v of list)roadPosts[v]=roadY(v*2);
    function gradedHeight(wx,wz,base){
      const bx=Math.floor(wx/bin),bz=Math.floor(wz/bin);
      let weight=0,height=0;
      for(let i=bx-1;i<=bx+1;i++)for(let j=bz-1;j<=bz+1;j++){
        const list=buckets.get(i*65536+j);if(!list)continue;
        for(const v of list){
          const d2=(x[v]-wx)**2+(z[v]-wz)**2;
          if(d2>=6400)continue;
          const falloff=(1-d2/6400)/(d2+42);
          const w=falloff*falloff;
          weight+=w;height+=roadPosts[v]*w;
        }
      }
      return weight>0?height/weight:base;
    }
    const profile=createProfile(id,length,distanceAt);
    const bridges=id==='g109'?sheet.ranges.ways.filter(v=>v.kind==='bridge')
      .map(v=>[station(v.start),station(v.end)]):[];
    const work=new Float32Array(Math.ceil(length/12)+2).fill(1);
    for(const w of sheet.ranges?.ways??[])if(w.kind!=='road'){
      const lo=station(w.start),hi=station(w.end);
      for(let i=Math.max(0,Math.floor(lo/12)-3);i<=Math.min(work.length-1,Math.ceil(hi/12)+3);i++)
        work[i]=Math.min(work[i],clamp(Math.max(lo-i*12-12,i*12-hi-12)/24,0,1));
    }
    function surface(s,d){
      const a=Math.abs(d),h=roadY(s),edge=clamp((a-3.7)/1.35,0,1);
      const bank=clamp((heading(s+12)-heading(s-12))*.07,-.04,.04);
      const wear=profile(s,1);
      let rut=profileOffset(id,s,d);
      if(id==='wild')rut*=.63+.74*wear;
      else{
        // Sub-centimetre unevenness at driving speed. Taper at structures.
        const v=(s/12)|0;
        rut+=(work[v]??0)*wear*(.007*Math.sin(.57*s+.28*d)+.003*Math.sin(1.39*s-.34*d));
      }
      if(id==='g109'){
        let heave=frostSwell(s,d);
        for(const [start,end] of bridges)heave*=clamp(Math.max(start-s,s-end)/9,0,1);
        rut+=heave*(.48+.84*wear);
      }
      return h+.056-.013*Math.min(a,4)-bank*clamp(d,-4,4)+rut-.105*edge;
    }
    info.path={profile,heading,point,nearest,surface,gradedHeight,curvature:(s,r=4)=>(heading(s+r)-heading(s-r))/(2*r),
      origin(s){const t=index(s);return {x:read(t,0),z:-read(t,1),h:read(t,3)}},
      eta(s,v=60){
        let secs=0;
        for(let t=Math.max(0,s);t<length;t+=24){
          const bend=Math.abs(heading(t+24)-heading(t))/24;
          secs+=Math.min(24,length-t)/Math.min(v/3.6,Math.sqrt(1.85/Math.max(.0001,bend)));
        }
        return Math.ceil(secs/60);
      }};
    return info.path;
  };
  return info;
}
