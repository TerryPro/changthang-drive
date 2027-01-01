// 雪峰在世界坐标系中固定。近处有真实遮挡和视差，远端过渡到全景天空。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { sector,isGlacier, geoMode, LENGTH, roadX, roadY, spurs, spurX } from './route.js';
import { heightAt, noise, ridged } from './terrain.js';

const { smoothstep } = THREE.MathUtils;

function massif(center, side, radius, height, random) {
  const geo = new THREE.PlaneGeometry(radius*2, radius*2.3, 96, 108);
  geo.rotateX(-Math.PI/2);
  const pos = geo.attributes.position;
  const x0 = side*(radius+144), z0 = -center, base = roadY(center)-36;
  const lean = random()*0.64-0.32;
  for (let i=0; i<pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), u = x0+x, v = z0+z;
    const dx = x/radius, dz = z/radius;
    const r = Math.hypot(dx*1.32, (dz+lean*dx)*0.87);
    const ridge = ridged(u/185,v/170,4);
    const flank = Math.atan2(dz,dx);
    const gully = Math.abs(Math.sin(7*flank + 1.1*noise(u/98,v/97) + r*3));
    const erosion = 0.14*(ridge-0.45) + 0.09*noise(u/121,v/186) - 0.15*gully;
    const y = height * ((1-r*1.21) + erosion*smoothstep(r,0,0.26) + 0.027*noise(u/29,v/25));
    pos.setXYZ(i,u,base+y,v);
  }
  geo.computeVertexNormals();
  const colors = new Float32Array(pos.count*3);
  const rock = new THREE.Color(0x3f464e), ice = new THREE.Color(0xe7f2ff), color = new THREE.Color();
  for (let i=0;i<pos.count;i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const up = geo.attributes.normal.getY(i);
    const grain = noise(x/23,z/19);
    const line = (y-base)/height + 0.84*(up-0.62) + 0.16*grain + 0.12*noise(x/75,z/82);
    const snow = smoothstep(line,0.47,0.70);
    color.copy(rock).lerp(ice,snow).multiplyScalar(0.91 + grain*0.09 + up*0.1);
    color.toArray(colors,i*3);
  }
  geo.setAttribute('color',new THREE.BufferAttribute(colors,3));
  return geo;
}

function createCedar() {
  const parts = [];
  function piece(geo, hex) {
    geo = geo.toNonIndexed();
    const c = new THREE.Color(hex);
    const data = new Float32Array(geo.attributes.position.count*3);
    for (let j=0;j<data.length;j+=3) c.toArray(data,j);
    geo.setAttribute('color',new THREE.BufferAttribute(data,3));
    parts.push(geo);
  }
  piece(new THREE.CylinderGeometry(0.06,0.19,4.3,6).translate(0,1.6,0),0x604635);
  for(let i=0;i<7;i++) {
    const r = 1.38-i*0.157;
    const cone = new THREE.ConeGeometry(r,1.8,16,2,true);
    const p = cone.attributes.position;
    for(let k=0;k<p.count;k++) {
      const factor = k%2 ? 0.69 : 1;
      p.setXYZ(k,p.getX(k)*factor,p.getY(k)+0.44*(1-factor),p.getZ(k)*factor);
    }
    cone.computeVertexNormals();
    cone.rotateY(2.13*i).translate(0,2.13+i*0.67,0);
    piece(cone,i%2 ? 0x284739 : 0x345744);
    if(i>=3) piece(new THREE.ConeGeometry(r*0.85,1.35,9).translate(0,2.44+i*0.67,0),0xd6e7e8);
  }
  return mergeGeometries(parts);
}

// 岩层与冰面按世界坐标投影，避免多个实例出现完全相同的纹路。
function surface(material, rock, ice) {
  material.customProgramCacheKey = () => ice ? 'ice-strata' : 'peak-strata';
  material.onBeforeCompile = shader => {
    shader.uniforms.strata = { value: rock };
    shader.vertexShader = 'varying vec3 alpinePos;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vec4 point = vec4(transformed,1.);
      #ifdef USE_INSTANCING
        point = instanceMatrix * point;
      #endif
      alpinePos = (modelMatrix * point).xyz;
      ${ice ? '' : 'transformed.y -= 620.0*smoothstep(1260.,2210.,distance(cameraPosition.xz,alpinePos.xz));'}
      #include <project_vertex>`);
    if (!ice) shader.vertexShader = shader.vertexShader.replace('#include <fog_vertex>',
      '#include <fog_vertex>\n#ifdef USE_FOG\n vFogDepth *= 0.48;\n#endif');
    shader.fragmentShader = 'varying vec3 alpinePos; uniform sampler2D strata;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `
        vec3 q = alpinePos;
        vec2 st = vec2(q.z+0.66*q.x,q.y-0.3*q.x+0.08*q.z);
        float broad = texture2D(strata, st/42.).g;
        float fine = texture2D(strata, st/8.).g;
        ${ice ? `
          float lines = sin(q.y*4.8+q.x*0.7+q.z*0.6+6.*broad);
          float vein = smoothstep(0.87,0.99,lines)*smoothstep(0.1,0.43,broad);
          diffuseColor.rgb *= 0.72+fine*0.82+broad*0.42;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.69,0.9,1.),vein*0.48);
        ` : `
          float cracks = smoothstep(0.1,0.26,0.58*broad+0.42*fine);
          diffuseColor.rgb *= (0.54+cracks*0.37+0.87*fine+0.41*broad);
        `}`);
  };
}

// Lulang firs use individual boughs. The serrated silhouette is shared by
// all instances, their azimuth and branch heights vary independently.
export function firTree(count=134){
  const p=[],c=[],uv=[];
  const vertex=(v,t,col)=>{
    p.push(...v);uv.push(...t);c.push(col.r,col.g,col.b);
  };
  const up=new THREE.Color(0x557748),low=new THREE.Color(0x163829);
  for(let j=0;j<count;j++){
    const t=j/count,theta=j*2.39996,dx=Math.cos(theta),dz=Math.sin(theta);
    const y=1.9+t*9.2,span=(2.44-2.17*t)*(.82+.23*Math.sin(17.72*j));
    const at=(a,w,drop)=>[dx*span*a+dz*span*w,y+span*drop,dz*span*a-dx*span*w];
    const tint=low.clone().lerp(up,.17+t*.53+.11*Math.sin(j*2));
    for(const side of [-1,1]){
      vertex(at(0,0,0),[0,.5],tint.clone().multiplyScalar(.47));
      vertex(at(1,0,-.36),[1,.5],tint);
      vertex(at(.53,side*.29,-.57),[.57,side<0?0:1],tint.clone().multiplyScalar(.79));
      vertex(at(.46,0,-.08),[.46,.5],tint);
      vertex(at(1.09,side*.06,-.5),[1,.54],tint);
      vertex(at(.8,side*.23,-.69),[.8,side<0?0:1],tint.clone().multiplyScalar(.65));
    }
  }
  const g=new THREE.BufferGeometry();
  for(const [k,a,n] of [['position',p,3],['color',c,3],['uv',uv,2]])g.setAttribute(k,new THREE.Float32BufferAttribute(a,n));
  g.computeVertexNormals();
  const trunk=new THREE.CylinderGeometry(.038,.21,10.8,7).translate(0,4.94,0).toNonIndexed();
  const rgb=new Float32Array(trunk.attributes.position.count*3),brown=new THREE.Color(0x58402f);
  for(let j=0;j<rgb.length;j+=3)brown.toArray(rgb,j);
  for(let k=0;k<trunk.attributes.uv.count;k++)trunk.attributes.uv.setXY(k,.48,.5);
  trunk.setAttribute('color',new THREE.BufferAttribute(rgb,3));
  return mergeGeometries([trunk,g]);
}

export function firMaterial(){
  const bark = new THREE.MeshStandardMaterial({vertexColors:true, side:THREE.DoubleSide});
  if(sector==='g318'){
    // Instanced branchlets share a needle mask instead of solid triangular edges.
    const c=document.createElement('canvas');c.width=c.height=256;
    const g=c.getContext('2d');
    let seed=427;
    const rnd=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
    function stroke(x,y,u,v,w,l){
      g.lineWidth=w;g.strokeStyle='rgb('+l+','+l+','+l+')';
      g.beginPath();g.moveTo(x,y);g.lineTo(u,v);g.stroke();
    }
    stroke(0,128,256,128,12,204);
    for(const side of [-1,1])for(let i=0;i<82;i++){
      const x=3*i,y=128+(rnd()-.5)*10;
      const u=Math.min(255,x+14+rnd()*46),v=y+side*(.5+rnd()*.5)*(116-76*x/256);
      stroke(x,y,u,v,3.3,172);
      for(let j=1;j<12;j++){
        const px=x+(u-x)*j/12,py=y+(v-y)*j/12;
        stroke(px,py,px+19*rnd(),py+side*(5+rnd()*18),1.6,154+Math.floor(rnd()*101));
      }
    }
    bark.map=new THREE.CanvasTexture(c);
    bark.map.colorSpace=THREE.SRGBColorSpace;bark.alphaTest=.32;
  }
  return bark;
}

function glacierValley(group, random, sites, rock) {
  const tree = sector==='g318'?firTree():createCedar();
  const bark=firMaterial();
  const ice = new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.43});
  surface(ice, rock, true);
  // 棱柱上缘变窄，冰裂隙的深青色沿高度渐变为雪白。
  const prism = new THREE.CylinderGeometry(0.67,1,1,10,8).toNonIndexed();
  const p = prism.attributes.position, colors = new Float32Array(p.count*3);
  const tint = new THREE.Color();
  for(let i=0;i<p.count;i++) {
    const h = p.getY(i)+0.5;
    tint.setHex(0x13618b).lerp(new THREE.Color(0x69c8df),h)
      .lerp(new THREE.Color(0xecfcff),smoothstep(h,0.68,1)).toArray(colors,i*3);
    const fracture = noise(p.getX(i)*4+p.getZ(i),h*3.6);
    p.setXYZ(i,p.getX(i)+0.082*fracture,p.getY(i)+p.getX(i)*h*0.23+0.04*fracture,p.getZ(i));
  }
  prism.setAttribute('color',new THREE.BufferAttribute(colors,3));
  prism.computeVertexNormals();
  for(const forest of [true,false]) {
    if(sector==='g318'&&!forest)continue;
    const start=sector==='g318'?540:forest?11720:14050, end=sector==='g318'?LENGTH:forest?13900:16350;
    for(let origin=start; origin<end; origin+=200) {
      const count = sector==='g318'?92:forest ? 130 : 90;
      const mesh = new THREE.InstancedMesh(forest ? tree : prism,forest ? bark : ice,count);
      mesh.name = forest ? 'snow-cedars' : 'blue-seracs';
      mesh.receiveShadow = true;
      mesh.castShadow = forest;
      let used = 0;
      for(let i=0;i<count;i++) {
        const s = origin + random()*200, z = -s;
        const side = forest && random()<0.5 ? -1 : 1;
        const width = forest ? (sector==='g318'?8+random()**1.6*125:12 + random()*84) : 28 + random()*34 + 9*Math.sin(s/68);
        const x = roadX(s)+side*width;
        if (Math.abs(spurX(s)-x)<(forest ? 9 : 18)) continue;
        const y = heightAt(x,z);
        const h = forest ? (sector==='g318'?.71+random()*1.34:.57+random()*.97) : 8+random()*16+0.32*width+6*noise(s/61,x/62);
        const r = forest ? h : 3+random()*6;
        const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(
          0,random()*Math.PI*2,forest ? (random()-0.5)*0.1 : (random()-0.5)*0.48));
        m.scale(new THREE.Vector3(r,h,r));
        mesh.setMatrixAt(used++,m.setPosition(x,y+(forest ? 0 : h*0.22),z));
      }
      mesh.count = used;
      group.add(mesh);
      sites.push({mesh,s:origin+100,range:forest ? (sector==='g318'?390:570) : 940});
    }
  }
}

// 沿观景道外侧设置木栈台，铺板与护栏合并成一个实例批次。
function lookout(group, b, solid) {
  const s = (b.start+b.end)/2 + 41;
  const slope = (spurX(s+1)-spurX(s-1))/2;
  const yaw = -Math.atan(slope);
  const x = spurX(s)+b.side*7.8*Math.hypot(1,slope);
  const base = new THREE.Matrix4().makeRotationY(yaw).setPosition(x,roadY(s)+0.54,-s);
  const pieces = [];
  function plank(u,y,z,w,h,d,color) {
    const m = new THREE.Matrix4().makeScale(w,h,d).setPosition(u*b.side,y,z).premultiply(base);
    pieces.push({m,color});
  }
  for(let i=0;i<28;i++) plank(0,0,-4.05+i*0.3,4.4,0.18,0.286,i%3 ? 0x996238 : 0xab774a);
  for(const u of [-2,2]) {
    plank(u,-0.22,0,0.22,0.3,8.4,0x53331f);
    for(let z=-4;z<=4;z+=2) {
      plank(u,-1.29,z,0.25,3.0,0.25,0x583821);
      if (u>0 || Math.abs(z)===4) plank(u,0.61,z,0.15,1.2,0.15,0x664125);
      if (u<0) {
        const post = new THREE.Vector3(u*b.side,0,z).applyMatrix4(base);
        solid(post.x,post.z,0.55);
      }
    }
  }
  for (const h of [0.5,1.12]) {
    plank(2,h,0,0.13,0.12,8.2,0x925632);
    for(const z of [-4,4]) plank(0,h,z,4,0.12,0.13,0x925632);
  }
  for(let i=0;i<3;i++) plank(-2.1-i*0.28,-0.16*i,0,0.33,0.16,2,0x926444);
  const deck = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),pieces.length);
  pieces.forEach(({m,color},i)=>{
    deck.setMatrixAt(i,m);
    deck.setColorAt(i,new THREE.Color(color));
  });
  deck.name = 'lookout-deck';
  deck.castShadow = deck.receiveShadow = true;
  group.add(deck);
}

function signs(group, texture, solid) {
  for(const b of spurs) {
    lookout(group,b,solid);
    for (const stop of [false,true]) {
      const s = stop ? (b.start+b.end)/2+71 : b.start-23;
      const lane = stop ? spurX : roadX;
      const slope = (lane(s+1)-lane(s-1))/2;
      const x = lane(s)+b.side*6.8*Math.hypot(1,slope);
      const sign = new THREE.Group();
      sign.name = stop ? 'lookout' : 'fork-sign';
      sign.position.set(x,heightAt(x,-s),-s);
      sign.rotation.y = -Math.atan(slope);
      const map = texture(768,288,(g,w,h)=>{
        g.fillStyle='#18453f';g.fillRect(0,0,w,h);
        g.strokeStyle='#d9eece';g.lineWidth=6;g.strokeRect(13,13,w-26,h-26);
        g.fillStyle='#fff8dd';g.textAlign='center';g.font='bold 81px "Microsoft YaHei",sans-serif';
        g.fillText((stop ? '' : b.side<0 ? '↖  ' : '↗  ')+b.name,w/2,128);
        g.fillStyle='#a3e2d3';g.font='bold 54px "Microsoft YaHei",sans-serif';
        g.fillText(stop ? '前行并回主路  ↑' : '砂石支路  ·  建议 30 km/h',w/2,222);
      });
      const board = new THREE.Mesh(new THREE.BoxGeometry(4.4,1.65,0.09),new THREE.MeshStandardMaterial({map}));
      board.position.y=2.7;
      sign.add(board);
      for (const dx of [-1.46,1.46]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.13,3.6,0.13),new THREE.MeshStandardMaterial({color:0x809291}));
        post.position.set(dx,1.17,-0.14);
        sign.add(post);
        solid(x+dx*Math.cos(sign.rotation.y),-s-dx*Math.sin(sign.rotation.y),0.15);
      }
      group.add(sign);
    }
  }
}

export function createAlpine(group, {random, canvasTexture, solid, rock}) {
  const sites = [];
  const material = new THREE.MeshLambertMaterial({vertexColors:true});
  surface(material, rock, false);
  const spacing = isGlacier ? 635 : 1460;
  // Real corridors can move several kilometres sideways. Use the DEM here
  // and reserve the fixed decorative ranges for the classic road layout.
  for(let i=0, s=550; !geoMode && s<LENGTH+1250; i++,s+=spacing) {
    if (!isGlacier && i===0) continue;
    const side = i%2 ? 1 : -1;
    const radius = 390+random()*186;
    const height = (isGlacier ? 313 : 238)+random()*104;
    const mesh = new THREE.Mesh(massif(s,side,radius,height,random),material);
    mesh.name = 'alpine-peak';
    group.add(mesh);
    sites.push({mesh,s,range:3070});
  }
  if (isGlacier) glacierValley(group,random,sites,rock);
  signs(group,canvasTexture,solid);
  return s => {
    for(const site of sites) site.mesh.visible = Math.abs(site.s-s)<site.range;
  };
}
