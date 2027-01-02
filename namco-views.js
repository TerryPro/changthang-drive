import * as T from 'three';
import {route,path} from './route.js';
import {siteCoordinates,beachViewpoint} from './namco-site.js';

// Known image-space features, not surveyed camera poses. In particular a
// photo's GPS position is not necessarily the position of its subject.
const match={
  52543326:['碑体外轮廓、题字与经幡','碑面取自白云悠悠的原照，题刻 5190 米保留原貌。'],
  18370947:['山口碑 · 第二视角','对照碑石比例及旗绳。位置取山口附近，视角为估算。'],
  56977910:['北坡反光镜','对照红色遮檐、圆镜和红白相间的立柱。具体桩位推定。'],
  61701477:['湖盆直路','对照路面色调、黄色虚线和碎石边缘。拍摄方向未核实。'],
  56977918:['东岸接驳区','站点按路网定位，车辆和场坪按历史照片近似复原。'],
  83335830:['扎西多寺南立面','建筑轮廓按路网定位，窗列、檐口和岩壁参考照片重建。'],
  23470683:['半岛俯瞰','用地形、寺院和步道对照半岛结构。取景方向为估算。']
};
// Static compositions chosen from the visible features in each frame.
// Bearing (clockwise from north), pitch, vertical field and eye height are
// visual estimates. Never copy them to the source photo's EXIF fields.
const ridgeShots={
  56977572:[293,6,42,1.7,'雪坡与山脊的分界'],
  56977593:[null,4,44,1.78,'上山公路和弯外雪坡'],
  53923854:[100,12,54,1.62,'山口岩脊与经幡位置'],
  56977617:[302,0,38,1.8,'山口向湖盆的视线'],
  56977638:[86,11,47,1.85,'近坡裸岩与雪线'],
  23470483:[302,-2,24,2.4,'翻过山口的湖面和谷底'],
  56977680:[333,-4,39,1.66,'围栏与坡脚积雪'],
  56977936:[249,10,45,1.62,'北坡黑色基岩'],
  56977948:[305,4,30,1.63,'融雪与干草交界'],
  56977931:[null,-4,44,3.1,'北坡弯道和后方山脊'],
  56977982:[220,-3,33,1.5,'山沟与坡面距离'],
  53923901:[233,7,34,1.85,'草甸上方的裸岩'],
  56977687:[211,1,22,1.8,'草滩、湖面和雪线的比例'],
  56977628:[null,1,42,2.2,'弯道尽头的岩壁和砂石地']
};
const beachShots={
  18371123:[238,-8,49,1.66,'碎石岸线'],56977696:[196,-3.4,40,1.27,'石床与清水'],
  56977703:[235,-7,37,1.52,'湖滩涟漪'],56977719:[177,-5,37,1.75,'浅水中的雪山'],
  56977811:[203,-10,49,1.72,'前景卵石与远岸'],56977708:[204,-5,39,1.54,'水下石滩与雪岭'],
  56977645:[212,-6,46,1.62,'水面、石滩与远山'],56977713:[190,-4,36,1.42,'浅滩与远山倒影']
};
export const fixedViews=[52543326,56977910,61701477,54470916,56977918,83335830,23470683,
  18370947,11055076,58831324,54470844,...Object.keys(ridgeShots).map(Number),...Object.keys(beachShots).map(Number)];
export function referenceView(photo,spot,fromCamera=false){
  const {pass,mirror,platform,xy,data}=siteCoordinates();
  let s=route.station(photo.meters);
  let fov=48,eye,target;
  const at=(p,h)=>new T.Vector3(p.x,path.height(p.x,p.z)+h,p.z);
  const look=(p,angle,range,rise)=>new T.Vector3(p.x+Math.sin(angle)*range,p.y+rise,p.z-Math.cos(angle)*range);
  const frame=(id,d,yaw,up,angle,horizontal=0)=>{
    const group=id==='stone'?pass:mirror;
    target=at(group,up);
    eye=look(target,yaw+Math.PI,d,angle);
    target.x+=horizontal*Math.cos(yaw);target.z+=horizontal*Math.sin(yaw);
  };
  const preset=ridgeShots[photo.id]??beachShots[photo.id];
  if(preset){
    const [yaw,pitch,lens,h]=preset;
    const p=beachShots[photo.id]?beachViewpoint(.8):path.point(s,photo.id===56977593?0:2.4);
    eye=at(p,h);
    // The shallow-water frames have no dry sand in the foreground.
    if([56977696,56977708,56977719,56977645].includes(photo.id))eye.z+=3.2;
    target=look(eye,yaw===null?p.a:T.MathUtils.degToRad(yaw),100,100*Math.tan(T.MathUtils.degToRad(pitch)));
    fov=lens;
  }else switch(photo.id){
    case 11055076:
      eye=at(path.point(s,-5.8),1.8);
      target=look(eye,2.38,180,10);fov=21;break;
    case 61701477:
      // Straight stretch at the photo chainage, preceding the short bend.
      eye=at(path.point(s-.8),1.45);target=at(path.point(s-72),6.9);fov=42;break;
    case 58831324:
      eye=at(path.point(s,-3),6);target=look(eye,3.53,400,12);fov=10;break;
    case 54470916:
      eye=at(path.point(s,-3),4);target=look(eye,3.35,400,20);fov=12.5;break;
    case 54470844:
      eye=at(beachViewpoint(),3.6);target=look(eye,3.56,400,19);fov=16;break;
    case 52543326:case 18370947:
      s=route.station(21634);fov=44;
      frame('stone',4.66,pass.a-.36+(photo.id===18370947 ? .29 : 0),1.57,.06);
      break;
    case 56977910:
      s=route.station(24485);fov=49;
      frame('mirror',7.93,mirror.a+.46,2.10,-.27,-1.11);
      break;
    case 56977918:
      eye=at({x:platform.x+8,z:platform.z+21},1.68);
      target=at({x:platform.x+2,z:platform.z+4},.45);fov=38;
      break;
    case 83335830:{
      const [x,y]=data[414226328][0];
      const center=xy(x-30,y+3);
      target=at(center,13.5);
      eye=at(xy(x-24,y-66),2.15);fov=39;break;
    }
    case 23470683:
      eye=at(xy(-30,-99),137);target=at(xy(-415,24),10);fov=36;break;
    default:{
      const point=path.point(s);
      eye=at(point,spot.n>=6?5:1.74);
      const angle=spot.n>=6?-2.07:point.a;
      target=look(eye,angle,120,spot.n>=6?1:-4);
      fov=spot.n>=6?29:51;
    }
  }
  // The GPS record describes a camera, not the visible object. To inspect
  // heading disagreement, use the actual east/north offset from the surveyed
  // station, never placing the vehicle at the recorded camera coordinates.
  const origin=photo.camera;
  if(fromCamera&&Number.isFinite(origin?.east)&&Number.isFinite(origin.azimuth)){
    const p=path.point(s);
    const x=p.x+origin.east,z=p.z-origin.north;
    const surface=path.height(x,z);
    const lake=route.sheet.namco.levels[+route.original];
    eye=new T.Vector3(x,Math.max(surface,path.shoreDistance(x,z)<0?lake:surface)+1.62,z);
    const pitch=preset?.[1]??0;
    target=look(eye,T.MathUtils.degToRad(origin.azimuth),400,400*Math.tan(T.MathUtils.degToRad(pitch)));
    // Derive a vertical field from the equivalent 35 mm diagonal and actual aspect.
    if(origin.mm35>0)fov=2*T.MathUtils.radToDeg(Math.atan(43.267/(2*origin.mm35*Math.hypot(1,photo.aspect))));
    return {eye,target,s,fov:+fov.toFixed(1),label:'原片机位',yaw:origin.azimuth,pitch,
      altitude:route.altitude(s)+eye.y-route.roadY(s),
      detail:'按原片定位与磁偏角校正后的朝向取景。眼高、俯仰按场景估算，设备误差和线路缩比会影响构图。'};
  }
  const [label,detail]=match[photo.id]??[preset?.[4]??(fixedViews.includes(photo.id)?'雪线与湖面':'沿线地貌'),'按历史照片取近似视角，季节和天气可能不同。'];
  const yaw=(360+T.MathUtils.radToDeg(Math.atan2(target.x-eye.x,eye.z-target.z)))%360;
  const pitch=T.MathUtils.radToDeg(Math.atan2(target.y-eye.y,Math.hypot(target.x-eye.x,target.z-eye.z)));
  return {eye,target,s,fov,label,detail,yaw,pitch,altitude:route.altitude(s)+eye.y-route.roadY(s)};
}
