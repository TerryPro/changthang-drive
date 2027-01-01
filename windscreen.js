import * as THREE from 'three';

// 风挡局部坐标以底边中点为原点，雨刷转轴、雨滴与玻璃法线共用这份变换。
const hinges = [-0.605, 0.128];
const rest = 0.075, sweep = 1.67;

export function createWindscreen(root) {
  const frame = new THREE.Group();
  frame.name = 'windscreen';
  frame.rotation.x = Math.atan2(0.26, 0.65);
  frame.position.set(0, 1.28, -0.851);
  root.add(frame);
  const rubber = new THREE.MeshStandardMaterial({ color: 0x171a1d, roughness: 0.78 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x394048, metalness: 0.52 });
  const blades = hinges.map(x => {
    const pivot = new THREE.Group();
    pivot.name = 'wiper';
    pivot.position.set(x, 0.024, -0.012);
    frame.add(pivot);
    function part(geometry, mat, ...xyz) {
      const obj = new THREE.Mesh(geometry, mat);
      obj.position.set(...xyz);
      pivot.add(obj);
      return obj;
    }
    part(new THREE.CylinderGeometry(0.016, 0.019, 0.038, 12), steel, 0, 0, 0).rotation.x = Math.PI / 2;
    part(new THREE.BoxGeometry(0.36, 0.012, 0.012), steel, 0.178, 0, -0.009);
    part(new THREE.BoxGeometry(0.18, 0.02, 0.018), rubber, 0.36, 0, -0.002);
    part(new THREE.BoxGeometry(0.54, 0.012, 0.014), rubber, 0.36, 0, 0.006);
    return pivot;
  });

  // 每滴水记录上次被刮片扫过的时间。滞留水珠、滑落速度和重新凝结时间各异。
  const count = 1350;
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry());
  const drops = new Float32Array(count * 4);
  const attr = new THREE.InstancedBufferAttribute(drops, 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('drop', attr);
  geometry.instanceCount = count;
  function reset(i, start) {
    const size = Math.random();
    drops[i] = (Math.random() - 0.5) * 1.54;
    drops[i+1] = 0.062 + Math.random() * 0.568;
    drops[i+2] = 0.0013 + 0.0062 * size ** 3;
    drops[i+3] = start ? Math.random() : -0.1 - Math.random() * 1.4;
  }
  for (let i = 0; i < drops.length; i += 4) reset(i, true);
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { light: { value: 1 } },
    vertexShader: /* glsl */`
      attribute vec4 drop;
      varying vec2 p;
      void main() {
        p = position.xy * 2.0;
        float r = drop.z * smoothstep(0.0, 0.42, drop.w);
        vec2 xy = drop.xy + p * vec2(r, r*(1.0+60.0*r));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(xy,0.0,1.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec2 p;
      uniform float light;
      void main() {
        float r = length(p);
        float rim = smoothstep(0.60,0.92,r);
        float glint = 1.0-smoothstep(0.06,0.33,length(p-vec2(-0.31,0.42)));
        vec3 tone = mix(vec3(0.012,0.023,0.04),vec3(0.61,0.79,1.0),smoothstep(-0.1,0.91,-p.y));
        float a = (0.23 + 0.36*rim + glint*0.64) * (1.0-smoothstep(0.82,1.0,r));
        gl_FragColor = vec4((tone + glint)*light,a);
        #include <colorspace_fragment>
      }`,
  });
  const water = new THREE.Mesh(geometry, material);
  water.name = 'windscreenRain';
  water.frustumCulled = false;
  water.renderOrder = 4;
  frame.add(water);
  // Bin merge candidates in 1 cm cells, without a quadratic pass over droplets.
  const grid=new Int32Array(165*72);
  const trail=new THREE.ShaderMaterial({
    uniforms:{wipe:{value:rest},wet:{value:0}},
    depthWrite:false,side:THREE.DoubleSide,transparent:true,
    vertexShader:`varying vec2 xy;void main(){xy=position.xy;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 xy;uniform float wipe,wet;
      float streak(float pivot){
        vec2 p=xy-vec2(pivot,.024);float r=length(p);
        float d=abs(atan(p.y,p.x)-wipe);
        return (.4+.6*pow(abs(sin(r*710.)),12.))*exp(-d*3.)*
          smoothstep(.09,.12,r)*(1.-smoothstep(.57,.63,r));
      }
      void main(){gl_FragColor=vec4(.62,.74,.82,wet*max(streak(-.605),streak(.128)));}
    `
  });
  const smears=new THREE.Mesh(new THREE.PlaneGeometry(1.53,.565).translate(0,.346,.001),trail);
  smears.renderOrder=3;frame.add(smears);
  let phase = 0, last = rest;
  return (dt, mode, rain, night, speed) => {
    const rate = mode === 'fast' ? 1.43 : mode === 'slow' ? 0.76 : 0;
    // 关闭时先回到下沿。变速或暂停保留当前角度。
    if (rate) phase = (phase + dt*rate) % 1;
    else if (phase) phase = Math.max(0, Math.min(phase, 1-phase) - dt*1.25);
    const angle = rest + sweep * (0.5 - 0.5*Math.cos(phase*Math.PI*2));
    for (const blade of blades) blade.rotation.z = angle;
    smears.visible=!!rain && !!phase;
    trail.uniforms.wet.value=night?.058:.092;
    trail.uniforms.wipe.value=angle;
    water.visible = rain;
    material.uniforms.light.value = night ? 0.31 : 1;
    if (rain && dt > 0) {
      grid.fill(-1);
      const lo = Math.min(last, angle)-0.022, hi = Math.max(last, angle)+0.022;
      for (let i=0; i<drops.length; i+=4) {
        drops[i+3] += dt;
        if (drops[i+3] < 0) continue;
        const size = drops[i+2];
        drops[i+1] -= dt * Math.max(0, size-0.0038)*18*(1-0.02*Math.abs(speed));
        if (drops[i+1] < 0.056) { reset(i, false); continue; }
        if(drops[i+3]>.28){
          const slot=Math.floor((drops[i]+.81)*100)+165*Math.floor(drops[i+1]*100);
          const j=grid[slot];
          if(j>=0 && Math.hypot(drops[i]-drops[j],drops[i+1]-drops[j+1])<size+drops[j+2]){
            drops[j+2]=Math.min(.0105,Math.cbrt(drops[j+2]**3+size**3));
            reset(i,false);continue;
          }
          grid[slot]=i;
        }
        if (last === angle) continue;
        for (const x of hinges) {
          const dx = drops[i]-x, dy = drops[i+1]-0.024;
          const r2 = dx*dx + dy*dy;
          if (r2 < 0.09**2 || r2 > 0.63**2) continue;
          const a = Math.atan2(dy,dx);
          if (a >= lo && a <= hi) { drops[i+3] = -0.13-Math.random()*1.6; break; }
        }
      }
      attr.needsUpdate = true;
    }
    last = angle;
  };
}
