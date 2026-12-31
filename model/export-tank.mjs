// Export the assembled car for inspection in Blender. All canvas textures are
// produced by the same Three.js code as the game, without rendering the terrain.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { readFile, mkdir, writeFile } from 'node:fs/promises';

const bundle = await build({
  stdin: { contents: `
    import { createVehicle } from './vehicle.js';
    import * as THREE from 'three';
    import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
    import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
    import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
    window.tools = { createVehicle, THREE, GLTFLoader, GLTFExporter, mergeVertices };
  `, resolveDir:process.cwd() },
  bundle:true, write:false, platform:'browser',
});
const browser = await chromium.launch({ channel:'chrome',headless:true });
try {
  const page = await browser.newPage();
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const { data, report } = await page.evaluate(async input=>{
    const {createVehicle, THREE:T, GLTFLoader, GLTFExporter, mergeVertices}=window.tools;
    const loader=new GLTFLoader();
    const parts=await loader.parseAsync(Uint8Array.from(atob(input),c=>c.charCodeAt(0)).buffer,'');
    const {root}=createVehicle(true,new T.Scene(),parts.scene);
    root.updateMatrixWorld(true);
    const car=new T.Group();
    car.name='TANK300';
    // Rebuild a transform-free static assembly around named, movable pivots.
    const pivots=new Map();
    for(const name of ['wheelFL','wheelFR','wheelRL','wheelRR','steeringWheel']){
      const source=root.getObjectByName(name), pivot=new T.Group();
      pivot.name=name;
      source.getWorldPosition(pivot.position);
      source.getWorldQuaternion(pivot.quaternion);
      car.add(pivot);
      pivot.updateMatrixWorld();
      pivots.set(source,pivot);
    }
    const materials=new Map(), geometries=new Map();
    let meshes=0;
    root.traverseVisible(obj=>{
      if(!obj.isMesh) return;
      let parent=obj.parent;
      while(parent && !pivots.has(parent)) parent=parent.parent;
      const group=pivots.get(parent) || car;
      const matrix=group.matrixWorld.clone().invert().multiply(obj.matrixWorld);
      const key=obj.geometry.uuid+':'+matrix.elements.map(x=>x.toFixed(6)).join(',');
      if(!geometries.has(key)){
        const g=mergeVertices(obj.geometry.clone().applyMatrix4(matrix),1e-6);
        geometries.set(key,g);
      }
      const src=obj.material;
      if(!materials.has(src)){
        const mat=src.clone();
        mat.name='MAT_'+(src.name || 'trim')+'_'+materials.size;
        materials.set(src,mat);
      }
      const mesh=new T.Mesh(geometries.get(key),materials.get(src));
      mesh.name='SM_'+(obj.name || group.name).replaceAll(':','_')+'_'+meshes++;
      group.add(mesh);
    });
    function validate(node) {
      node.updateMatrixWorld(true);
      const bounds=new T.Box3().setFromObject(node,true);
      const size=bounds.getSize(new T.Vector3()).toArray();
      const axle=name=>node.getObjectByName(name).getWorldPosition(new T.Vector3()).z;
      if(Math.abs(axle('wheelRL')-axle('wheelFL')-2.75)>0.0001 ||
         Math.abs(bounds.min.y)>0.02 || !node.getObjectByName('steeringWheel')) throw Error('车轮或方向盘位置异常');
      let triangles=0;
      node.traverse(obj=>{
        if(!obj.isMesh) return;
        const g=obj.geometry;
        for(const name of ['position','uv','normal']){
          if(!g.attributes[name]?.array.every(Number.isFinite)) throw Error(obj.name+' '+name);
        }
        triangles+=g.index.count/3;
      });
      return {size,triangles};
    }
    const report=validate(car);
    const bytes=await new GLTFExporter().parseAsync(car,{binary:true,trs:true});
    const roundTrip=validate((await loader.parseAsync(bytes,'')).scene);
    if(report.triangles!==roundTrip.triangles ||
       report.size.some((v,i)=>Math.abs(roundTrip.size[i]-v)>1e-4)) throw Error('GLB 复查失败');
    const data=await new Promise(resolve=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.readAsDataURL(new Blob([bytes]));
    });
    return {data,report:{...report,meshes,materials:materials.size}};
  },(await readFile('assets/tank-parts.glb')).toString('base64'));
  await mkdir('.tools',{recursive:true});
  await writeFile('.tools/tank-300.glb',Buffer.from(data,'base64'));
  console.log('.tools/tank-300.glb',report);
} finally {
  await browser.close();
}
