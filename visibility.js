import * as T from 'three';

// The terrain is in world space. Use the actual pass matrix, including film
// jitter, off-axis cameras and reflections. Never reuse the driver's frustum
// in a different view.
const projection=new T.Matrix4(), view=new T.Matrix4(), pv=new T.Matrix4();
const volume=new T.Frustum();
let initialized=false;
export function boundsFor(camera) {
  if(!initialized || !projection.equals(camera.projectionMatrix) || !view.equals(camera.matrixWorldInverse)){
    initialized=true;
    projection.copy(camera.projectionMatrix);
    view.copy(camera.matrixWorldInverse);
    volume.setFromProjectionMatrix(pv.multiplyMatrices(projection,view));
  }
  return volume;
}

// Index spans describe consecutive world-space tiles of one static mesh.
// Keep a single draw and the original buffers, including any intervening tiles.
export function trimSpans(geometry, spans, frustum, near=0, far=spans.length-1) {
  while(near<=far&&!frustum.intersectsBox(spans[near].box))near++;
  while(near<=far&&!frustum.intersectsBox(spans[far].box))far--;
  if(near>far)return false;
  const start=spans[near].start;
  geometry.setDrawRange(start,spans[far].end-start);
  return true;
}

// For non-shadow-casting detail only. Keep the original transform and colour
// arrays so that looking back, or changing the camera, restores every instance.
// The outer bound includes all LODs and the maximum vertex shader wind offset.
export function detailFilter(mesh, geometries, wind=0) {
  const matrices=mesh.instanceMatrix.array.slice(), colors=mesh.instanceColor.array.slice();
  const count=mesh.count, ids=new Int32Array(count).fill(-1);
  const radii=new Float32Array(count);
  let extent=0;
  for(const g of geometries){
    if(!g.boundingSphere)g.computeBoundingSphere();
    extent=Math.max(extent,g.boundingSphere.center.length()+g.boundingSphere.radius);
  }
  const matrix=new T.Matrix4(), sphere=new T.Sphere();
  for(let i=0;i<count;i++)radii[i]=(extent+wind)*matrix.fromArray(matrices,i*16).getMaxScaleOnAxis()+0.05;
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  mesh.instanceColor.setUsage(T.DynamicDrawUsage);
  // Cull with a small apron. A normalized plane moves by at most
  // |deltaDistance(center)| + radius * |deltaNormal| over this batch.
  // Reuse the packed buffer while all previously rejected centres are
  // guaranteed to remain out of view. This also covers film jitter.
  const apron=5, previous=new T.Frustum();
  const {center,radius}=mesh.boundingSphere;
  let cached=false;
  return frustum=>{
    if(cached){
      let valid=true;
      for(let i=0;i<6;i++){
        const a=frustum.planes[i], b=previous.planes[i];
        const drift=Math.abs(a.distanceToPoint(center)-b.distanceToPoint(center))
          +radius*a.normal.distanceTo(b.normal);
        if(drift>=apron){ valid=false; break; }
      }
      if(valid)return;
    }
    previous.copy(frustum);
    cached=true;
    let n=0,changed=false;
    for(let i=0;i<count;i++){
      sphere.center.fromArray(matrices,i*16+12);
      sphere.radius=radii[i]+apron;
      if(!frustum.intersectsSphere(sphere))continue;
      if(ids[n]!==i){
        changed=true;
        ids[n]=i;
        for(let j=0;j<16;j++)mesh.instanceMatrix.array[n*16+j]=matrices[i*16+j];
        for(let j=0;j<3;j++)mesh.instanceColor.array[n*3+j]=colors[i*3+j];
      }
      n++;
    }
    mesh.count=n;
    if(changed){
      mesh.instanceMatrix.needsUpdate=true;
      mesh.instanceColor.needsUpdate=true;
    }
  };
}
