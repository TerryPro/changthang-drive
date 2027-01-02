// A geotag does not establish an exact camera match. Never fill a gap
// with regional imagery, wildlife close-ups or satellite tiles.
export function sourceKind(p){
  if(p.area||p.track?.derived||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)||!Number.isFinite(p.offset)||p.offset>500)return 'region';
  return p.subject==='detail'?'detail':'landscape';
}
export function groundDistance(a,b){
  const k=Math.PI/180;
  const v=Math.sin((b.lat-a.lat)*k/2)**2+Math.cos(a.lat*k)*Math.cos(b.lat*k)*Math.sin((b.lon-a.lon)*k/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(v)));
}
export function controlPoint(sheet,meters){
  const [w,s,e,n]=sheet.bounds,g=sheet.trace;
  const i=Math.min(g.length-2,Math.floor(meters/25)),t=meters/25-i;
  const get=j=>g[i][j]*(1-t)+g[i+1][j]*t;
  return {lon:w+get(0)*(e-w)/1800,lat:n-get(1)*(n-s)/1440};
}
export function coverage(sheet,stops,photos){
  const assigned=new Set(),pairs=[];
  const usable=photos.filter(p=>sourceKind(p)==='landscape');
  const points=stops.map(([m,name],index)=>({index:index+1,name,m,...controlPoint(sheet,m)}));
  // Retain the original station assignments. Check both direct and along-road
  // distance. Where reported, include the full uncertainty radius.
  for(const p of usable){
    const site=points[p.spot-1];if(!site)continue;
    const distance=groundDistance(p,site);
    if(distance+(p.accuracy??0)<=500&&Math.abs(p.meters-site.m)<=500)pairs.push({site,p,distance});
  }
  for(const {site,p,distance} of pairs.sort((a,b)=>a.distance-b.distance)){
    const same=[...assigned].some(a=>a.id===p.id||a.previewSHA256===p.previewSHA256||a.source===p.source||groundDistance(a,p)<25);
    if(same||site.id)continue;
    site.id=p.id;site.distance=Math.round(distance);assigned.add(p);
  }
  return {points,eligible:usable.length,details:photos.filter(p=>sourceKind(p)==='detail').length,
    regional:photos.filter(p=>sourceKind(p)==='region').length,
    grouped:new Set(usable.map(p=>p.spot)).size,covered:assigned.size};
}
export function sourceLink(p){
  try{
    const u=new URL(p.source);
    if(u.protocol!=='https:'||u.username||u.password)return null;
    if(u.host==='commons.wikimedia.org'&&u.pathname.startsWith('/wiki/File:'))return u.href;
    if(u.host==='www.inaturalist.org'&&/^\/observations\/\d+$/.test(u.pathname)&&p.provider==='iNaturalist')return u.href;
  }catch{}
  return null;
}
