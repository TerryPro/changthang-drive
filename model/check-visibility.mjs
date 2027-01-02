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

// Alternate more views than available slots to force reuse and eviction.
// A triangle with any vertex in view must retain its original winding, even
// when the lens, transform, mirror pass or index format changes.
const {prepareCabinCulling}=await import('../vehicle-visibility.js');
for(const indexed of [true,false]){
  const sphere=new T.SphereGeometry(1.49,84,39);
  const g=indexed?sphere:sphere.toNonIndexed(),p=g.attributes.position;
  const source=g.index?.array.slice()??Uint32Array.from({length:p.count},(_,i)=>i);
  const body=new T.Mesh(g,new T.MeshStandardMaterial());
  body.position.set(67,-2,-14586.34);body.rotation.y=.54;body.updateMatrixWorld(true);
  prepareCabinCulling(body);
  assert.equal(g.index.count,5*source.length);
  const views=Array.from({length:6},()=>new T.PerspectiveCamera(56,1.45,.06,120));
  const vertex=new T.Vector3(),mvp=new T.Matrix4(),v=new T.Frustum();
  const tag=(arr,i)=>(arr[i]*p.count+arr[i+1])*p.count+arr[i+2];
  let culled=0;
  for(let j=0;j<150;j++){
    const cam=views[Math.floor(j/5)%views.length];
    cam.position.copy(body.position);
    cam.position.x+=Math.sin(j*.25)*.08;cam.position.z+=j*1e-4;
    cam.rotation.set(.331*Math.sin(j*.34),Math.floor(j/8)*.82+j*.007,0);
    cam.fov=30+(j%14)*3;cam.aspect=j%7?1.6:.714;
    cam.updateProjectionMatrix();cam.updateMatrixWorld();
    body.onBeforeRender(null,null,cam);
    const {start,count}=g.drawRange;
    assert.equal(count%3,0);
    if(count<source.length)culled++;
    const tris=new Set();
    for(let k=start;k<start+count;k+=3)tris.add(tag(g.index.array,k));
    mvp.multiplyMatrices(cam.projectionMatrix,cam.matrixWorldInverse).multiply(body.matrixWorld);
    v.setFromProjectionMatrix(mvp);
    for(let i=0;i<source.length;i++){
      if(v.containsPoint(vertex.fromBufferAttribute(p,source[i])))assert(tris.has(tag(source,i-i%3)));
    }
    if(j%2)body.onAfterRender();else body.onBeforeShadow();
    assert.deepEqual(g.drawRange,{start:0,count:source.length});
  }
  assert(culled>=125);
  body.onBeforeRender(null,null,new T.OrthographicCamera());
  assert.deepEqual(g.drawRange,{start:0,count:source.length});
}
console.log('PASS 300 indexed and non-indexed camera sweeps, eviction, shadows and original winding');

// A shadow texel is contributed by the opposite winding to the camera's
// front faces. Test that small light changes within the reuse window,
// transforms and side switches never remove a contributing triangle.
{
  const g=new T.TorusKnotGeometry(1,.3,200,28);
  const body=new T.Mesh(g,new T.MeshStandardMaterial());
  const src=g.index.array.slice(),pos=g.getAttribute('position');
  body.castShadow=true;
  body.rotation.set(.935,.221,-1.878);body.position.set(-8341.92,34,5992);
  body.scale.set(.59,1.43,.82);body.updateMatrixWorld();
  const light=new T.OrthographicCamera(-6,6,6,-6,.1,120);
  prepareCabinCulling(body);
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3(),view=new T.Matrix4();
  const key=(t,i)=>(t[i]*pos.count+t[i+1])*pos.count+t[i+2];
  for(let i=0;i<48;i++){
    light.position.copy(body.position).add(new T.Vector3(13*Math.sin(i*.043),3,13*Math.cos(i*.043)));
    light.lookAt(body.position);light.updateMatrixWorld();
    const side=i<24?T.BackSide:T.FrontSide;
    body.onBeforeShadow(null,body,camera,light,g,{side});
    const {start,count}=g.drawRange;
    assert(count<src.length*.85&&count>0);
    const kept=new Set();
    for(let k=start;k<start+count;k+=3)kept.add(key(g.index.array,k));
    view.multiplyMatrices(light.matrixWorldInverse,body.matrixWorld);
    for(let k=0;k<src.length;k+=3){
      a.fromBufferAttribute(pos,src[k]).applyMatrix4(view);
      b.fromBufferAttribute(pos,src[k+1]).applyMatrix4(view).sub(a);
      c.fromBufferAttribute(pos,src[k+2]).applyMatrix4(view).sub(a);
      if((side===T.BackSide?-1:1)*b.cross(c).z>0)assert(kept.has(key(src,k)));
    }
    body.onAfterShadow();
    assert.deepEqual(g.drawRange,{start:0,count:src.length});
  }
  body.onBeforeShadow(null,body,camera,light,g,{side:T.DoubleSide});
  assert.deepEqual(g.drawRange,{start:0,count:src.length});
}
console.log('PASS 48 oblique shadow passes, both windings, scale and double-sided fallback');

// The sunlight volume can be outside the camera. Verify both lists
// independently, including a complete restore when cascades are enabled.
{
  const {forestFilter}=await import('../visibility.js');
  const geo=new T.BoxGeometry(1,7,1).translate(0,3.5,0);
  const grove=new T.InstancedMesh(geo,new T.MeshStandardMaterial(),128);
  const light=new T.OrthographicCamera(-15,15,15,-15,.1,140);
  for(let i=0;i<128;i++){
    grove.setMatrixAt(i,matrix.makeTranslation(...centers[i].toArray()));
    grove.setColorAt(i,color.setRGB(i/128,.6,.8));
  }
  grove.computeBoundingSphere();
  const cull=forestFilter(grove,[geo]);
  function verify(f){
    const keep=new Set();
    for(let i=0;i<grove.count;i++){
      grove.getColorAt(i,color);grove.getMatrixAt(i,matrix);
      const k=color.r*128;keep.add(k);
      assert(new T.Vector3().setFromMatrixPosition(matrix).distanceTo(centers[k])<.005);
    }
    assert.equal(keep.size,grove.count);
    centers.forEach((v,i)=>{if(!f||f.containsPoint(v))assert(keep.has(i))});
  }
  for(let k=0;k<80;k++){
    camera.position.set(0,1,-12345);camera.rotation.y=k*.064;camera.updateMatrixWorld();
    light.position.set(0,0,-12345);light.rotation.y=k*.065-1.44;light.updateMatrixWorld();
    const sun=boundsFor(light).clone(),eye=boundsFor(camera).clone();
    cull(eye,sun);
    verify(eye);verify(sun);
    const n=grove.count;
    grove.onBeforeShadow();verify(sun);assert(grove.count<n);
    grove.onAfterShadow();assert.equal(grove.count,n);
    if(k%9===0){cull(null,null);verify(null)}
    if(k%11===0){cull(eye,null);verify(eye)}
  }
}
console.log('PASS 80 independently moving forest and sunlight frusta');
