import * as T from 'three';
import {route,path} from './route.js';
import {siteCoordinates} from './namco-site.js';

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
export function referenceView(photo,spot){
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
  switch(photo.id){
    case 11055076:
      eye=at(path.point(s,-5.8),1.8);
      target=look(eye,2.38,180,10);fov=21;break;
    case 61701477:
      // Straight stretch at the photo chainage, preceding the short bend.
      eye=at(path.point(s-.8),1.45);target=at(path.point(s-72),6.9);fov=42;break;
    case 58831324:case 54470916:case 54470844:case 56977645:case 56977713:
      eye=at(path.point(s,-3),photo.spot===7?4:6);
      target=look(eye,photo.spot===7?3.35:3.53,400,photo.spot===7?20:12);
      fov=photo.spot===7?12.5:10;break;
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
      eye=at(xy(x-21,y-69),2.15);fov=41;break;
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
  const [label,detail]=match[photo.id]??['沿线地貌','拍摄方向、天气和季节可能不同。仅对照附近地貌。'];
  return {eye,target,s,fov,label,detail};
}
