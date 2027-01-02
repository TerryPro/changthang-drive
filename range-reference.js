import * as T from 'three';
import {path,route,roadY,sector} from './route.js';
import stations from './data/range-stations.json' with {type:'json'};
import frames from './data/landmark-frames.json' with {type:'json'};
import {landmarkPose,sitePosition} from './range-sites.js';

const size=192;
const toGeo=m=>{
  const [w,s,e,n]=route.sheet.bounds,trace=route.sheet.trace;
  const index=Math.min(trace.length-2,Math.floor(m/25)),t=m/25-index;
  const at=i=>T.MathUtils.lerp(trace[index][i],trace[index+1][i],t);
  return {lon:w+at(0)*(e-w)/1800,lat:n-at(1)*(n-s)/1440};
};

// Each north-up control is its own 1.92 km window from the annual Sentinel
// grid. Neither screenshots nor regional album photos are used as imagery.
export function stationRecords(){
  return stations[sector].map(([meters,name,azimuth],i)=>({
    n:i+1,id:-1-i,name,m:meters,s:route.station(meters),caption:name,
    sample:{id:-1-i,spot:i+1,control:true,meters,drive:route.station(meters),name,
      ...toGeo(meters),aspect:1,azimuth,date:'2021 / 2020',author:'ESA WorldCover · Sentinel-2',
      license:'CC BY 4.0',terms:'https://creativecommons.org/licenses/by/4.0/',
      source:'https://esa-worldcover.org/en/data-access'}
  }));
}
export function satelliteImages(url){
  let raw;
  const memo=new Map();
  return async n=>{
    if(memo.has(n))return memo.get(n);
    raw??=fetch(url).then(async res=>{
      if(!res.ok)throw Error('卫星窗口不可用');
      const bytes=await new Response(res.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
      if(bytes.byteLength!==size*size*2*20)throw Error('卫星数据长度不符');
      return new Uint16Array(bytes);
    }).catch(error=>{raw=null;throw error});
    const data=await raw;
    const cv=document.createElement('canvas');cv.width=cv.height=size;
    const c=cv.getContext('2d'),im=c.createImageData(size,size);
    for(let j=0;j<size*size;j++){
      const p=data[(n-1)*size*size+j],k=4*j;
      im.data[k]=(p>>11)*255/31;
      im.data[k+1]=(p>>5&63)*255/63;
      im.data[k+2]=(p&31)*255/31;
      im.data[k+3]=255;
    }
    c.putImageData(im,0,0);
    const src=cv.toDataURL();
    memo.set(n,src);return src;
  };
}
export function rangeView(photo,fromCamera,north){
  const key=photo.id,origin=photo.camera,ref=landmarkPose[sector]?.[key];
  let s=route.station(photo.meters),p=path.point(s),eye,target;
  let fov=49,label='沿线构图',detail='坐标按公路里程定位。画面方向为估算，地物和季节可能不同。';
  const at=(q,h)=>new T.Vector3(q.x,path.height(q.x,q.z)+h,q.z);
  const look=(pos,az,pitch)=>pos.clone().add(new T.Vector3(Math.sin(az),Math.tan(pitch),-Math.cos(az)).multiplyScalar(300));
  if(photo.control&&north){
    eye=new T.Vector3(p.x,roadY(s)+3200,p.z);target=new T.Vector3(p.x,roadY(s),p.z);
    return {eye,target,s,fov:0,yaw:0,pitch:-90,altitude:route.altitude(s),label:'北向俯视',
      detail:'两侧均上北下南，边长 1.92 km。'+(route.original?'原长路网。':'精华线保留中心位置，外围因缩比有偏差。')};
  }
  if(fromCamera&&origin?.azimuth!=null){
    eye=at({x:p.x+origin.east,z:p.z-origin.north},1.62);
    if(origin.mm35>0)fov=2*T.MathUtils.radToDeg(Math.atan(43.267/(2*origin.mm35*Math.hypot(1,photo.aspect))));
    target=look(eye,T.MathUtils.degToRad(origin.azimuth),0);
    label='原片机位';detail='按相机位置和校正朝向取景。眼高、俯仰和拍摄时间未复测。';
  }else if(ref){
    const q=sitePosition(sector,key,route);s=q.s;
    const base=new T.Vector3(q.x,q.d?path.height(q.x,q.z):roadY(s),q.z);
    const toWorld=(x,y,z)=>new T.Vector3(x,y,z).applyAxisAngle(new T.Vector3(0,1,0),-q.yaw).add(base);
    const [x,y,z,aim,h,angle]=frames[key].camera;
    eye=toWorld(x,y,z);target=toWorld(aim,h,0);
    fov=angle;label=q.name;detail='按历史照片估算，尺寸及周边地貌未经现场测绘。';
  }else{
    eye=at(p,1.63);
    if(photo.azimuth > 360){
      const peak=route.sheet.ranges.peaks.find(v=>v.node===photo.azimuth);
      const base=path.origin(s);
      const crest=peak.crest??peak;
      target=look(eye,Math.atan2(peak.x-base.x,base.z-peak.z),
        Math.atan2(crest.height-base.h,Math.hypot(crest.x-base.x,crest.z-base.z))*.67);
      label=peak.name+'方向';fov=({everest:10,kailash:13,g318:15,wild:18})[sector]??25;
    }else if(photo.azimuth!=null){
      target=look(eye,T.MathUtils.degToRad(photo.azimuth),0);fov=35;
    }else{
      const next=path.point(s+42);
      target=new T.Vector3(next.x,roadY(s+42)+1.7,next.z);
      if(photo.name.includes('盘山')||photo.name.includes('层叠')||photo.name.includes('发卡')){
        eye.y+=48;target=at(path.point(s+110),0);fov=59;
      }
    }
    if(photo.control){
      if(photo.azimuth==null)label='道路取景';
      detail='右侧为相同里程的北向卫星窗口。切换「俯视」核对地貌。';
    }
  }
  const yaw=(360+T.MathUtils.radToDeg(Math.atan2(target.x-eye.x,eye.z-target.z)))%360;
  const pitch=T.MathUtils.radToDeg(Math.atan2(target.y-eye.y,Math.hypot(target.x-eye.x,target.z-eye.z)));
  return {eye,target,s,fov:ref&&!fromCamera?fov:+fov.toFixed(1),label,detail,yaw,pitch,altitude:route.altitude(s)+eye.y-roadY(s)};
}

// Reproject in the actual scene after rendering. Coordinates are measured
// on the licensed JPEG, errors are percentages of its diagonal. Additional
// checkpoints were not used to solve the camera. This is a framing check,
// not an image recognition score or a survey of an object's dimensions.
export function measureFrame(photo,scene,cam,label){
  const ref=frames[photo.id];
  if(!ref)return null;
  const group=scene.getObjectByName(label);
  if(!group?.visible||group.userData.referenceId!==photo.id)throw Error('地标缺失 '+label);
  const [w,h]=ref.size,diag=Math.hypot(w,h);
  const project=([u,v,x,y,z])=>{
    const p=new T.Vector3(x,y,z).applyMatrix4(group.matrixWorld).project(cam);
    if(Math.abs(p.z)>1)throw Error('地标超出景深 '+label);
    const a=w*(1+p.x)/2,b=h*(1-p.y)/2;
    return [u,v,+a.toFixed(1),+b.toFixed(1),+(100*Math.hypot(u-a,v-b)/diag).toFixed(3)];
  };
  const points=ref.marks.map(project),checks=ref.checks.map(project);
  const rms=marks=>+Math.sqrt(marks.reduce((s,p)=>s+p[4]**2,0)/marks.length).toFixed(2);
  const max=Math.max(...points.concat(checks).map(p=>p[4]));
  return {size:ref.size,count:points.length,rms:rms(points),checkRms:rms(checks),max,points,checks};
}
