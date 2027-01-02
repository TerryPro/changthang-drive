import * as T from 'three';
const colors={orange:0xff590b,white:0xf6f4ee,black:0x222932,grey:0x778088};

// Exterior controls attach to the original model pivots, with automatic closure on takeoff.
export function createEquipment(scene,car,d,renderer){
  const signals=new T.Group(),lights=[];
  car.add(signals);d.panels={};d.signal=0;
  for(const side of [-1,1]){
    const bulb=new T.MeshBasicMaterial({color:0xff830c,toneMapped:false});
    for(const end of [-1,1]){
      const m=new T.Mesh(new T.BoxGeometry(.151,.042,.035),bulb);
      m.position.set(side*(end>0?.694:.663),end>0?.99:.968,end>0?2.151:-2.238);signals.add(m);
    }
    lights.push(bulb);
  }
  const steam=new T.BufferGeometry(),puff=new T.BufferAttribute(new Float32Array(52*3),3);
  steam.setAttribute('position',puff);
  const vapor=new T.Points(steam,new T.PointsMaterial({color:0xb9c8d1,transparent:true,opacity:.15,size:.086,depthWrite:false}));
  vapor.frustumCulled=false;car.add(vapor);
  const inset=new T.PerspectiveCamera(68,1.6,.08,620);
  inset.layers.enable(2);
  const scratch=new T.Vector3();
  const probe=new T.WebGLCubeRenderTarget(96,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter});
  const cube=new T.CubeCamera(.18,3200,probe);
  cube.layers.enable(2);
  let nextReflection=-1;
  function update(dt,settings,state,vehicle) {
    const cfg=d.power.tune;
    if(vehicle.root.name==='tank300')vehicle.paint.color.setHex(colors[settings.paint]);
    const signal=cfg.hazard?2:d.signal;
    lights.forEach((m,i)=>{m.visible=(signal===2||signal===2*i-1)&&d.elapsed%1<.51;});
    if(Math.abs(d.speed)>.35)d.panels={};
    for(const [id,o] of Object.entries(vehicle.joints??{})){
      const open=d.panels[id]===true;
      if(id==='roof'){
        o.position.z=T.MathUtils.damp(o.position.z,open?.46:0,6,dt);
        o.position.y=o.position.z*.137;
      }else o.rotation.y=T.MathUtils.damp(o.rotation.y,open?(id==='doorL'?-.98:id==='hatch'?1.38:.98):0,6,dt);
    }
    vapor.visible=!state.cockpit && d.engine.phase==='running'&&d.speed<6&&(d.sky.snow>.01||d.sky.night>.3||d.sky.dawn>.2);
    if(vapor.visible){
      for(let i=0;i<puff.count;i++){
        const life=(i*.243+d.elapsed*.65)%1;
        puff.setXYZ(i,-.59+life*.13*Math.cos(i*5+d.elapsed),.38+life*life*(.46+.21*Math.cos(i)),2.2+life*(.8+.2*Math.sin(i)));
      }
      puff.needsUpdate=true;
    }
  }
  function reflect(vehicle,state,settings){
    const enabled=settings.quality==='ultra'&&!state.cockpit&&!state.photo&&renderer.extensions.has('EXT_color_buffer_float');
    if(!enabled){
      if(vehicle.paint.envMap===probe.texture)vehicle.paint.envMap=scene.environment;
      return;
    }
    if(d.elapsed>=nextReflection||nextReflection-d.elapsed>1){
      nextReflection=d.elapsed+.75;
      cube.position.copy(car.position);cube.position.y+=1.35;
      const shadows=renderer.shadowMap.autoUpdate;
      car.visible=false;renderer.shadowMap.autoUpdate=false;
      try{cube.update(renderer,scene);}finally{car.visible=true;renderer.shadowMap.autoUpdate=shadows;}
      probe.texture.needsPMREMUpdate=true;
    }
    vehicle.paint.envMap=probe.texture;
  }
  function parking(state){
    if(state.photo||state.walking||state.hidden||state.touring||state.drone||state.finished||state.choosing||state.atlas||state.paused)return;
    const reverse=d.speed<-.28;
    if(!reverse&&(!d.power.tune.surround||Math.abs(d.speed)>5))return;
    const size=renderer.getSize(new T.Vector2());
    const w=Math.round(Math.min(size.x*.32,370)),h=Math.round(w*.61),x=Math.round((size.x-w)/2);
    if(reverse){
      inset.position.set(0,1.59,2.52).applyMatrix4(car.matrixWorld);
      inset.lookAt(scratch.set(0,-.23,6.5).applyMatrix4(car.matrixWorld));
    }else{
      inset.position.set(0,8.6,.001).applyMatrix4(car.matrixWorld);
      inset.up.set(0,0,-1).applyQuaternion(car.quaternion);inset.lookAt(car.position);
    }
    inset.up.set(0,1,0);inset.aspect=w/h;inset.updateProjectionMatrix();
    renderer.setScissorTest(true);renderer.setScissor(x,62,w,h);renderer.setViewport(x,62,w,h);
    const shadows=renderer.shadowMap.autoUpdate;renderer.shadowMap.autoUpdate=false;
    renderer.render(scene,inset);
    renderer.shadowMap.autoUpdate=shadows;renderer.setScissorTest(false);renderer.setViewport(0,0,size.x,size.y);
  }
  return {update,reflect,parking};
}
