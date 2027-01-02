import frames from './data/landmark-frames.json' with {type:'json'};

// Reference metres, lateral offset and name. The offsets of structures are
// estimates. Only the camera for the pass has a recorded compass bearing.
export const landmarkPose={
  g109: {
    152958641:[4055,45,'索南达杰保护站'],
    152533828:[47080,5.53,'三千公里碑']
  },
  g318:{59619785:[4042,18,'色季拉山口碑']},
  g219:{85457514:[9625,252,'日土迎宾牌楼']},
  everest:{54469968:[3726,0,'历史检票点']},
  kailash:{144956615:[40675,98,'霍尔白塔']}
};

export function sitePosition(id,key,route){
  const [m,d,name]=landmarkPose[id][key],s=route.station(m);
  const p=route.path.point(s,d);
  let yaw=p.a+(d?Math.sign(d)*1.32:0);
  if(key===152533828)yaw=p.a;
  // OSM way 307723574 runs 164/344 degrees on Hebei Street.
  if(key===85457514)yaw=164*Math.PI/180;
  // Estimate from the ridge northeast of Hor and the GLO-30 horizon, not EXIF.
  if(key===144956615){
    const [x,,z,aim]=frames[key].camera;
    yaw=67.4*Math.PI/180-Math.atan2(aim-x,z);
  }
  if(key===59619785){
    // Rotate the fitted, slightly off-centre lens onto the EXIF bearing.
    const [x,,z,aim]=frames[key].camera;
    const base=route.path.point(s);
    yaw=304.25*Math.PI/180-Math.atan2(aim-x,z);
    p.x=base.x+6.27-x*Math.cos(yaw)+z*Math.sin(yaw);
    p.z=base.z+23.25-z*Math.cos(yaw)-x*Math.sin(yaw);
  }
  return {...p,name,s,d,yaw};
}

export function districtPad(sector,route,terrain){
  // Blend the threshold of each small courtyard into the DSM. Never alter
  // roads, switchback shelves, lake shores or the marker on the shoulder.
  const spec={
    g219:[85457514,21,60,-10,33],g109:[152958641,15,12,-5,14],
    kailash:[144956615,14,19,9,18],g318:[59619785,4,6,3,6]
  }[sector];
  if(!spec)return terrain;
  const [key,w,l,offset,fade]=spec;
  const center=sitePosition(sector,key,route);
  const y=terrain(center.x,center.z,true),sn=Math.sin(center.yaw),cs=Math.cos(center.yaw);
  const radius=Math.hypot(w+fade,l+fade)+Math.abs(offset);
  return (x,z,cut=false)=>{
    const h=terrain(x,z,cut),a=x-center.x,b=z-center.z;
    if(Math.abs(a)>radius||Math.abs(b)>radius)return h;
    const span=Math.max(Math.abs(a*cs+b*sn)-w,Math.abs(-a*sn+b*cs-offset)-l);
    if(span>=fade)return h;
    const distance=route.path.nearest(x,z)?.distance??Infinity;
    const t=Math.min(1,Math.max(0,span/fade,(13-distance)/6));
    return y+(h-y)*t*t*(3-2*t);
  };
}
