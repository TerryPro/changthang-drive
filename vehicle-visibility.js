import * as T from 'three';

// The imported body is batched by material, spanning the entire car. For
// each optical pass keep only triangle groups which can meet the frustum.
// No new vertices, decimation or removal of shadow casters. Full index span
// stays resident for shadows, wide exterior shots and moving parts.
export function prepareCabinCulling(mesh){
  const g=mesh.geometry;
  if(g.groups.length||mesh.material.transparent||g.morphAttributes.position||
     mesh.isSkinnedMesh||mesh.isInstancedMesh)return;
  const positions=g.getAttribute('position');
  const count=g.index?.count??positions.count;
  if(count<9000||g.drawRange.start||Number.isFinite(g.drawRange.count))return;
  const source=g.index?.array,boxes=new Map(),v=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3();
  const index=i=>source?source[i]:i;
  for(let i=0;i<count;i+=3){
    const x=index(i),y=index(i+1),z=index(i+2);
    a.fromBufferAttribute(positions,x);b.fromBufferAttribute(positions,y);v.fromBufferAttribute(positions,z);
    const key=Math.floor((a.x+b.x+v.x)/.81)*1048576+
      Math.floor((a.y+b.y+v.y)/.81)*1024+Math.floor((a.z+b.z+v.z)/.81);
    let tile=boxes.get(key);
    if(!tile){
      tile={bounds:new T.Box3(),ids:[]};boxes.set(key,tile);
    }
    tile.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(v);
    tile.ids.push(x,y,z);
  }
  if(boxes.size<4)return;
  const Type=positions.count>65534?Uint32Array:Uint16Array;
  const shadowed=mesh.castShadow&&mesh.material.side!==T.DoubleSide&&!mesh.material.displacementMap;
  const slots=4,packed=new Type(count*(slots+(shadowed?2:1)));
  const spans=[];let next=0;
  for(const {bounds,ids} of boxes.values()){
    packed.set(ids,next);
    spans.push({bounds,start:next,end:next+ids.length});
    next+=ids.length;
  }
  const attr=new T.BufferAttribute(packed,1).setUsage(T.DynamicDrawUsage);
  g.setIndex(attr);g.setDrawRange(0,count);
  if(!g.boundingSphere)g.computeBoundingSphere();
  const {center,radius}=g.boundingSphere;
  const pad=.11,mvp=new T.Matrix4(),clip=new T.Frustum(),expanded=new T.Frustum();
  const slotsByCamera=Array.from({length:slots},(_,i)=>({id:-1,planes:new T.Frustum(),offset:count*(1+i),length:0}));
  let cursor=0;
  const original=()=>g.setDrawRange(0,count);
  function draw(_r,_s,camera){
    if(!camera.isPerspectiveCamera){original();return}
    mvp.multiplyMatrices(camera.matrixWorldInverse,mesh.matrixWorld);
    // A camera at normal chase distance usually sees the entire body.
    if(mvp.elements[14]<-4){original();return}
    mvp.premultiply(camera.projectionMatrix);
    clip.setFromProjectionMatrix(mvp);
    let cache=slotsByCamera.find(c=>c.id===camera.id);
    if(!cache){
      cache=slotsByCamera[cursor++%slots];cache.id=camera.id;
    }else{
      let reusable=true;
      for(let i=0;i<6;i++){
        const p=clip.planes[i],q=cache.planes.planes[i];
        if(Math.abs(p.distanceToPoint(center)-q.distanceToPoint(center))+radius*p.normal.distanceTo(q.normal)>pad){
          reusable=false;break;
        }
      }
      if(reusable){g.setDrawRange(cache.offset,cache.length);return}
    }
    cache.planes.copy(clip);expanded.copy(clip);
    for(const plane of expanded.planes)plane.constant+=pad;
    let at=cache.offset;
    for(const t of spans){
      if(!expanded.intersectsBox(t.bounds))continue;
      packed.copyWithin(at,t.start,t.end);at+=t.end-t.start;
    }
    cache.length=at-cache.offset;
    if(cache.length){
      attr.addUpdateRange(cache.offset,cache.length);
      attr.needsUpdate=true;
    }
    g.setDrawRange(cache.offset,cache.length);
  }
  // The directional-light pass rasterizes a single side of opaque static
  // triangles. Reject only faces that GL would cull for every light vector
  // within the cache tolerance. Retain all grazing or degenerate triangles.
  const normals=shadowed?new Float32Array(count):null;
  if(shadowed){
    for(let i=0;i<count;i+=3){
      a.fromBufferAttribute(positions,packed[i]);
      b.fromBufferAttribute(positions,packed[i+1]).sub(a);
      v.fromBufferAttribute(positions,packed[i+2]).sub(a);
      b.cross(v).normalize().toArray(normals,i);
    }
  }
  const light=new T.Vector3(),savedLight=new T.Vector3(),inverse=new T.Matrix4();
  let shadowLength=0;
  const shadowStart=count*(slots+1);
  function shadow(_r,_obj,_view,cam,_geo,material){
    if(!shadowed||!cam?.isOrthographicCamera||!material||material.side===T.DoubleSide||
      material.displacementMap||material.alphaTest||mesh.matrixWorld.determinant()<=0){
      original();return;
    }
    inverse.copy(mesh.matrixWorld).invert();
    light.setFromMatrixColumn(cam.matrixWorld,2).transformDirection(inverse);
    if(material.side===T.FrontSide)light.negate();
    if(savedLight.distanceToSquared(light)>.072**2){
      savedLight.copy(light);
      const {x,y,z}=light;
      let end=shadowStart;
      for(let i=0;i<count;i+=3){
        if(x*normals[i]+y*normals[i+1]+z*normals[i+2]>.123)continue;
        packed[end++]=packed[i];packed[end++]=packed[i+1];packed[end++]=packed[i+2];
      }
      shadowLength=end-shadowStart;
      if(shadowLength){
        attr.addUpdateRange(shadowStart,shadowLength);attr.needsUpdate=true;
      }
    }
    g.setDrawRange(shadowStart,shadowLength);
  }
  mesh.onBeforeRender=draw;
  mesh.onBeforeShadow=shadow;
  mesh.onAfterShadow=original;
  mesh.onAfterRender=original;
}
