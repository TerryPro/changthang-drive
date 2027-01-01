// Geometry checks independent of the GPU or private model.
import assert from 'node:assert/strict';
import * as T from 'three';
import {boundsFor,detailFilter,trimSpans} from '../visibility.js';

const camera=new T.PerspectiveCamera(50,1.6,.1,180);
const mirror=new T.PerspectiveCamera(22,3.1,.075,150);
const mesh=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshBasicMaterial(),128);
const matrix=new T.Matrix4(),color=new T.Color();
const centers=[];
for(let i=0;i<128;i++){
  const a=2*Math.PI*i/128;
  const p=new T.Vector3(45*Math.sin(a),0,-45*Math.cos(a)-12345);
  centers.push(p);
  mesh.setMatrixAt(i,matrix.makeScale(.5,2,.75).setPosition(p));
  mesh.setColorAt(i,color.setRGB(i/128,.3,.5));
}
mesh.computeBoundingSphere();
const filter=detailFilter(mesh,[mesh.geometry,new T.SphereGeometry(1.1)],.11);
const spans=centers.map((p,i)=>({
  box:new T.Box3().setFromCenterAndSize(p,new T.Vector3(2,2,2)),
  start:i*6,end:(i+1)*6,
}));
const surface=new T.BufferGeometry();
for(let i=0;i<48;i++){
  for(const view of [camera,mirror]){
    view.position.set(0,1,-12345);
    view.rotation.y=i*Math.PI/24+(view===mirror?Math.PI:0);
    view.updateMatrixWorld();
    const f=boundsFor(view);
    const reference=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse));
    filter(f);
    assert(mesh.count>0&&mesh.count<mesh.instanceMatrix.count);
    const kept=new Set();
    for(let n=0;n<mesh.count;n++){
      mesh.getColorAt(n,color);
      const id=color.r*128;
      mesh.getMatrixAt(n,matrix);
      assert(new T.Vector3().setFromMatrixPosition(matrix).distanceTo(centers[id])<.002);
      kept.add(id);
    }
    centers.forEach((p,k)=>{if(reference.containsPoint(p))assert(kept.has(k));});
    const hit=spans.slice(4,124).filter(s=>reference.intersectsBox(s.box));
    assert.equal(trimSpans(surface,spans,f,4,123),!!hit.length);
    if(hit.length)assert.deepEqual(surface.drawRange,{start:hit[0].start,count:hit.at(-1).end-hit[0].start});
    assert(!trimSpans(surface,spans,f,1,0));
  }
}
// Sub-metre advances should reuse the previous packed buffer until the
// margin runs out. Newly visible centres must still never be excluded.
let lastVersion=mesh.instanceMatrix.version,updates=0;
camera.rotation.y=0;
for(let i=0;i<100;i++){
  camera.position.set(0,0,-12345-i*.25);
  camera.updateMatrixWorld();
  const f=boundsFor(camera);
  filter(f);
  if(lastVersion!==mesh.instanceMatrix.version)updates++;
  lastVersion=mesh.instanceMatrix.version;
  const kept=new Set();
  for(let n=0;n<mesh.count;n++){mesh.getColorAt(n,color);kept.add(color.r*128);}
  centers.forEach((p,k)=>{if(f.containsPoint(p))assert(kept.has(k));});
}
assert(updates>1&&updates<12);
console.log('PASS 96 camera/mirror changes and 100 advances with',updates,'uploads');
