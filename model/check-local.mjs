// Runs against the private single file. Nothing is sent to the network.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { readFile, writeFile } from 'node:fs/promises';
import { Raycaster, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// An intact headliner can disguise a missing exterior panel at close range.
// Probe the actual exported surfaces from above, including the sunroof cutout.
async function checkRoof() {
  const bytes=await readFile('.tools/local-tank/vehicle.glb');
  const {scene}=await new GLTFLoader().parseAsync(
    bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
  scene.updateMatrixWorld(true);
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0));
  for(const [x,z,material] of [
    [0,-0.30,'paint'], [-0.52,0.1,'paint'], [0.52,0.1,'paint'],
    [0,0.55,'paint'], [-0.22,1.1,'paint'], [0.22,1.55,'paint'],
    [0,0.1,'roof'], [-0.59,0.78,'roofRails'], [0.59,0.78,'roofRails'],
  ]) {
    ray.ray.origin.set(x,3,z);
    const hit=ray.intersectObject(scene,true)[0];
    assert.equal(hit?.object.material.name,material,`roof at x=${x}, z=${z}`);
    assert(hit.point.y>1.70 && hit.face.normal.y>0,'roof must face upwards');
  }
  console.log('PASS roof skin, sunroof and both rails');
}
await checkRoof();

const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const errors=[];
try {
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text().slice(0,300));});
  await page.route(/^https?:/,route=>{errors.push('Unexpected network request');return route.abort();});
  const url=pathToFileURL((process.env.CHANGTHANG_OUT?process.env.CHANGTHANG_OUT+'/':'')+('羌塘无人区-V7.1.2写实版.html')).href;
  const step=n=>page.evaluate(n=>{for(let i=0;i<n;i++)game.step(1/60);},n);
  const action=key=>page.evaluate(key=>game.action(key),key);
  const shot=async name=>{
    const jpeg=await page.evaluate(()=>{
      game.render();
      return game.renderer.domElement.toDataURL('image/jpeg',0.93).split(',')[1];
    });
    await writeFile('.tools/v24-'+name+'.jpg',Buffer.from(jpeg,'base64'));
  };
  for(const [route,time,weather] of [['lake','day','clear'],['tanggula','night','rain'],['glacier','dawn','snow']]) {
    await page.goto(url+'?test&route='+route+'&time='+time+'&weather='+weather,{timeout:120000});
    await page.waitForFunction(()=>!!window.game,null,{timeout:120000});
    await page.evaluate(()=>game.reset(2910));
    await step(3);
    assert(await page.evaluate(()=>{
      const get=name=>game.car.getObjectByName(name);
      return get('tank300')?.userData.localTank &&
        Math.abs(get('wheelRL').position.z-get('wheelFL').position.z-2.752)<0.001 &&
        get('trim').material.map.image.width===1024 && get('door').material.map.image.width===1024 &&
        get('paint').material.isMeshPhysicalMaterial && get('glass').visible;
    }),'model, texture or wheelbase');
    await shot(route+'-chase');
    if(route==='lake'){
      for(const [name,x,y,z] of [['front',-4.05,1.48,-6.85],['rear',-4.75,1.56,6.7],['roof',9.3,5.9,2.75]]) {
        await page.evaluate(([x,y,z])=>{
          const {camera,car}=game;
          camera.position.set(x,y,z).applyMatrix4(car.matrixWorld);
          camera.lookAt(camera.position.clone().set(0,0.92,0).applyMatrix4(car.matrixWorld));
          camera.fov=23;
          camera.updateProjectionMatrix();
        },[x,y,z]);
        await shot(name);
      }
      await action('drone');
      await step(8);
      await page.evaluate(()=>game.render());
      assert(await page.evaluate(()=>!game.car.getObjectByName('cockpitDetail').visible),'distant level');
      assert(await page.evaluate(()=>{
        const visible=new Set();
        game.car.traverseVisible(obj=>visible.add(obj.name));
        return ['paint','roof','roofRails'].every(name=>visible.has(name));
      }),'roof exterior must survive cockpit LOD culling');
      await action('drone');
      await action('drone');
      await action('drone');
    }
    await action('camera');
    await step(14);
    await shot(route+'-cockpit');
    assert(await page.evaluate(wet=>{
      const get=name=>game.car.getObjectByName(name);
      return get('cockpitDetail').visible && !get('glass').visible && get('mirrorInterior').visible &&
        get('windscreenRain').visible===wet && get('interior:digitalDashboard').material.map.image.width===2048 &&
        get('interior:clock') && get('interior:climate') && get('seats').material.vertexColors;
    },weather==='rain'),'cockpit, mirrors or weather');
    if(route==='lake') {
      const detail=async (name,fov)=>{
        await page.keyboard.press('i');
        await step(3);
        await shot(name);
        assert(Math.abs(await page.evaluate(()=>game.camera.fov)-fov)<0.01,name);
      };
      const screen=()=>page.evaluate(()=>game.car.getObjectByName('interior:digitalDashboard').material.map.image.toDataURL());
      await detail('radio',29);
      // Project a point on the glass and use real pointer events at that location.
      const press=async(x,y)=>{
        const pt=await page.evaluate(([x,y])=>{
          const p=game.camera.position.clone().set(-0.524+0.666*x/2048,1.275-0.13*y/426,-0.643+0.048*y/426);
          p.applyMatrix4(game.car.matrixWorld).project(game.camera);
          return [(p.x+1)*innerWidth/2,(1-p.y)*innerHeight/2];
        },[x,y]);
        await page.mouse.click(...pt);
        await step(2);
      };
      const initial=await screen();
      await press(1840,198);
      assert(await screen()!==initial,'touch tuning');
      await press(1512,198);
      assert(await screen()===initial,'return to 100.7');
      await press(1434,343);
      const stored=await screen();
      assert(stored!==initial,'save preset');
      await press(1840,198);
      await press(1434,343);
      assert(await screen()===stored,'recall preset');
      await press(1434,343);
      assert(await screen()===initial,'clear preset');
      await press(1123,134);
      assert(await screen()!==initial,'touch navigation');
      await shot('navigation');
      await page.keyboard.press('u');
      await step(2);
      assert(await screen()===initial,'keyboard radio');
      await detail('instruments',43);
      await detail('interior',66);
      await detail('driver',67);
      for(const [key,id] of [['KeyQ','Left'],['KeyE','Right']]){
        await page.keyboard.down(key);
        await step(34);
        await shot(id);
        assert(await page.evaluate(side=>{
          const {car,camera}=game;
          const mirror=car.getObjectByName('mirror'+side);
          const p=mirror.getWorldPosition(camera.position.clone()).project(camera);
          return mirror.visible && Math.hypot(p.x,p.y)<0.1;
        },id),'mirror '+id);
        await page.keyboard.up(key);
        await step(45);
      }
    }
    if(time==='night'){
      await page.keyboard.press('i');
      await step(3);
      await shot('night-radio');
      await page.keyboard.press('i');
      await step(3);
      await shot('night-instruments');
      await page.keyboard.press('i');
      await step(3);
      await shot('night-interior');
      await page.keyboard.press('i');
    }
    await page.keyboard.down('KeyW');
    await page.keyboard.down('KeyD');
    await step(55);
    assert(await page.evaluate(()=>{
      const get=name=>game.car.getObjectByName(name);
      return game.drive.speed>0 && get('steeringWheel').rotation.z< -0.2 &&
        get('wheelFL').rotation.y<0 && get('wheelRR').rotation.y===0 &&
        ['FL','FR','RL','RR'].every(id=>{
          const spin=get('roll'+id);
          return spin.rotation.x<0 && get('tyre'+id).parent===spin &&
            get('rim'+id).parent===spin && get('brake'+id).parent===get('wheel'+id);
        });
    }),'steering, wheel spin or brake pivots');
    await page.keyboard.up('KeyW');
    await page.keyboard.up('KeyD');
    await page.keyboard.down('KeyS');
    await step(6);
    assert(await page.evaluate(()=>game.car.getObjectByName('stop').material.emissiveIntensity>1),'brake light');
    await step(100);
    assert(await page.evaluate(()=>game.car.getObjectByName('reverseLens').material.emissiveIntensity>1),'reverse light');
    await page.keyboard.up('KeyS');
    await action('camera');
    await action('routes');
    for(const id of ['expedition','tank300']) {
      await page.locator('[data-car="'+id+'"]').click();
      assert(await page.evaluate(id=>!!game.car.getObjectByName(id),id==='expedition'?'expeditionVehicle':id));
    }
    await action('routes');
    assert.equal(await page.evaluate(()=>game.renderer.getContext().getError()),0);
    console.log('PASS',route,time,weather);
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
