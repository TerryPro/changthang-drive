// [reference station, lateral offset, lens standoff, focus height, FOV, label].
// Structures are not surveyed footprints. Never shift the road to fit a photo.
export const landmarkPose={
  g109: {
    152958641:[4107,42,8.8,2.16,40,'索南达杰保护站'],
    152533828:[47055,5.53,4.7,.76,30,'三千公里碑']
  },
  g318:{59619785:[4010,12,6.85,2.0,55,'色季拉山口碑']},
  g219:{85457514:[9621,252,33,5.2,35,'日土迎宾牌楼']},
  everest:{54469968:[3725,0,21,4.52,42,'历史检票点']},
  kailash:{144956615:[40670,98,14,2.52,33,'霍尔白塔']}
};

// OSM way 307723574 is four metres from the historical camera location.
// Its local tangent runs 164/344 degrees. Face towards the town center.
export function siteHeading(key,p,d){
  return key===85457514?164*Math.PI/180:p.a+(d?Math.sign(d)*1.32:0);
}
export function districtPad(sector,route,terrain){
  if(sector!=='g219')return terrain;
  const [m,d]=landmarkPose.g219[85457514];
  const center=route.path.point(route.station(m),d);
  const yaw=siteHeading(85457514,center,d);
  const y=terrain(center.x,center.z,true),sn=Math.sin(yaw),cs=Math.cos(yaw);
  return (x,z,cut=false)=>{
    const h=terrain(x,z,cut),a=x-center.x,b=z-center.z;
    if(Math.abs(a)>130||Math.abs(b)>130)return h;
    const span=Math.max((Math.abs(a*cs+b*sn)-21)/33,(Math.abs(-a*sn+b*cs+19)-60)/35);
    const t=Math.min(1,Math.max(0,span));
    return y+(h-y)*t*t*(3-2*t);
  };
}
