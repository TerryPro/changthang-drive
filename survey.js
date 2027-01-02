import * as T from 'three';
import {path,route,sector,roadY,spurOffset,waterLevel,spurs,LENGTH,isPass} from './route.js';
import {bridgeValleys} from './bridge-valleys.js';
import {corridorAnchor} from './corridor.js';
import {districtPad} from './range-sites.js';
import {makeAccess} from './namco-site.js';
import {clamp} from './expedition.js';
import {boundsFor} from './visibility.js';
import {cloudGLSL} from './atmosphere.js';

const mix=(a,b,t)=>a+(b-a)*t;
function smooth(a,b,x){const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)}
const N=641;
function sampler(a,[x0,z0,step,w,h]){
  return (x,z)=>{
    const u=clamp((x-x0)/step,0,w-1.001),v=clamp((z-z0)/step,0,h-1.001);
    const i=u|0,j=v|0,k=j*w+i;
    return mix(mix(a[k],a[k+1],u-i),mix(a[k+w],a[k+w+1],u-i),v-j);
  };
}

// V7.1 tiles are losslessly packed per route. Limit the inflated count to the
// selected layout pair and never try to interpret a truncated stream.
async function fieldBytes(response,packed){
  if(!packed)return response.arrayBuffer();
  if(!globalThis.DecompressionStream)throw Error('请更新到支持解压高程数据的浏览器');
  return new Response(response.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer();
}

// Reference DEM and the road-registered near field are packed together.
// Each has an independent scale. Negative DEM heights denote mapped water.
export async function loadSurvey(assets){
  const response=await fetch(assets['survey-'+sector+'.bin']);
  if(!response.ok)throw Error('线路高程数据不可用');
  const {layouts:fields,ranges}=route.sheet;
  const raw=new Int16Array(await fieldBytes(response,ranges));
  const cells=fields.reduce((sum,f)=>sum+f[3]*f[4],0);
  const hydro=ranges?.lakes.length>0;
  const extra=ranges?.peaks.reduce((sum,p)=>sum+(p.span/25+1)**2,0)??0;
  const header=N*N+cells*(route.sheet.namco||hydro?2:1);
  if(raw.length!==header+extra)throw Error('线路高程长度错误');
  const start=N*N+(route.original?fields[0][3]*fields[0][4]:0);
  const terrain=sampler(raw.subarray(start),fields[+route.original]);
  const dem=raw.subarray(0,N*N);
  if(ranges){
    let cursor=header;
    dem.insets=ranges.peaks.map(p=>{
      const count=p.span/25+1,post=raw.subarray(cursor,cursor+count*count);
      cursor+=count*count;
      const [x0,x1,z0,z1]=[p.cx-p.span,p.cx+p.span,p.cz-p.span,p.cz+p.span];
      return {...p,post,count,x0:Math.ceil(x0/400)*400,x1:Math.floor(x1/400)*400,
        z0:Math.ceil(z0/400)*400,z1:Math.floor(z1/400)*400};
    });
  }
  if(route.sheet.namco){
    const layout=fields[+route.original],count=layout[3]*layout[4];
    const bytes=new Uint8Array(raw.buffer,(start+cells)*2,2*count);
    const ndvi=sampler(bytes,layout),coast=sampler(bytes.subarray(count),layout);
    path.shoreDistance=(x,z)=>(coast(x,z)-128)*2;
    path.groundCover=(x,z)=>ndvi(x,z)/255;
  }
  const layout=fields[+route.original],samples=layout[3]*layout[4];
  if(hydro){
    const bytes=new Uint8Array(raw.buffer,(start+cells)*2,2*samples);
    const coast=sampler(bytes,layout);
    const [x0,z0,step,w,h]=layout;
    const levels=ranges.lakes.map(l=>l.levels[+route.original]);
    path.shoreDistance=(x,z)=>(coast(x,z)-128)*2;
    path.lakeAt=(x,z)=>levels[bytes[samples+clamp(Math.round((z-z0)/step),0,h-1)*w+clamp(Math.round((x-x0)/step),0,w-1)]-1];
  }
  const map=await fetch(assets['surface-'+sector+'.bin']);
  if(!map.ok)throw Error('地表影像采样不可用');
  const packed=new Uint16Array(await fieldBytes(map,ranges));
  if(packed.length!==cells)throw Error('地表影像长度错误');
  const offset=start-N*N;
  const rgba=new Uint8Array(samples*4),plants=new Uint8Array(samples);
  for(let i=0;i<samples;i++){
    const v=packed[offset+i],p=i*4;
    rgba[p]=v?Math.round((v&31)*255/31):126;
    plants[i]=rgba[p+1]=v?Math.round((v>>5&31)*255/31):94;
    rgba[p+2]=v?Math.round((v>>10&7)*255/7):123;
    rgba[p+3]=Math.round((v>>13)*255/7);
  }
  const grass=sampler(plants,layout);
  path.sward=(x,z)=>grass(x,z)/255;
  const field=new T.DataTexture(rgba,layout[3],layout[4]);
  field.magFilter=T.LinearFilter;field.minFilter=T.LinearMipmapLinearFilter;
  field.generateMipmaps=field.needsUpdate=true;
  field.name='Sentinel-2 · '+sector;
  return {terrain,dem,field,layout};
}

// The horizon is projected from the corresponding real survey point. Only
// radial depth is compressed. Elevation angle and bearing are preserved.
export function createHorizon(scene,dem,material){
  const eye=new T.Vector3(),mat=material;
  mat.uniforms.surveyEye={value:eye};
  mat.vertexShader=mat.vertexShader.replace('attribute vec3 biome;', 'uniform vec3 surveyEye;attribute vec3 biome;')
    .replace(/vec3 ray=position-cameraPosition;[\s\S]*?gl_Position=/,`
        vec3 ray=position-surveyEye;
        range=length(ray.xz);
        ray.y-=range*range/12742000.;
        ray.y-=850.*(1.-smoothstep(650.,2950.,range));
        vec3 p=cameraPosition+normalize(ray)*(3470.+min(2120.,range*.026));
        gl_Position=`);
  mat.fragmentShader='uniform vec3 surveyEye;\n'+mat.fragmentShader
    .replace('world.y-cameraPosition.y','world.y-surveyEye.y')
    .replace('world-cameraPosition','world-surveyEye')
    .replace('cloudShade(world)','cloudShade(world-surveyEye+cameraPosition)')
    .replace('fog=max(fog,smoothstep(.32,.89,cover));','fog=max(fog,smoothstep(.32,.89,cover)); fog=mix(.79,fog,smoothstep(900.,3400.,range));')
    .replace('.000043+.00018*cover',route.sheet.namco?'.000008+.00018*cover':
      dem.insets?.length?'.000008+.00014*cover':'.000018+.00018*cover')
    .replace('vec3 color=albedo*','if(info.y<-.5)albedo=vec3(.018,.235,.32);\nvec3 color=albedo*');
  if(route.sheet.namco)mat.fragmentShader=mat.fragmentShader
    .replace('.000008+.00018*cover','.000005+.00011*cover')
    .replace('fog+=.21*','fog+=.085*')
    .replace('vec3 color=albedo*',`
        if(info.y>=-.5)albedo=mix(albedo,vec3(.88,.93,1.)*(.68+.38*grain),smoothstep(4990.,5460.,info.x)*.46);
        vec3 color=albedo*`);
  if(dem.insets?.length)mat.fragmentShader=mat.fragmentShader.replace('vec3 albedo=mix(stone*grain,',`
        float ridges=smoothstep(.12,.58,1.-normal.y+.16*(1.-grain));
        snow*=1.-ridges*(.39+.51*clamp(1.-normal.z,0.,1.));
        vec3 albedo=mix(stone*grain,`);
  if(sector==='kailash'){
    // Snow cap and exposed horizontal ledges read very differently on the
    // south face. Work in DEM coordinates, never move the measured mesh.
    const summit=route.sheet.ranges.peaks[0].crest;
    mat.fragmentShader=mat.fragmentShader.replace('vec3 albedo=mix(stone*grain,',`
      float limit=1.-smoothstep(1600.,4030.,length(world.xz-vec2(${summit.x}.0,${summit.z}.0)));
      float seam=world.y*.083+world.x*.012+shelves*3.1+fold*4.;
      float cliff=smoothstep(.064,.41,1.-normal.y+(grain-.67)*.19);
      float slab=smoothstep(.54,.93,sin(seam))*.61+.24*sin(seam*.41)+.18;
      float rockBand=smoothstep(4980.,5450.,world.y)*(1.-smoothstep(5880.,6280.,world.y+78.*slab));
      float cap=smoothstep(5900.,6280.,world.y-160.*cliff+93.*slab);
      stone=mix(stone,vec3(.114,.089,.099)*(.62+.67*slab)*(.52+.55*normal.y),limit*rockBand);
      float strataLine=smoothstep(.43,.86,slab+.24*shelves);
      snow=mix(snow,max(cap*(.94-.27*cliff),snow*(1.-rockBand*clamp(.92+.52*cliff-.26*strataLine,0.,1.))),limit);
      stone*=1.-.43*limit*rockBand;
      vec3 albedo=mix(stone*grain,`).replace('float sunward=max(', 'fog*=1.-limit*.39;float sunward=max(');
  }
  // Thin cirrus in clear weather used to white out distant relief twice.
  // Keep real DEM silhouette and projection, grade the shaded rock separately.
  mat.fragmentShader=mat.fragmentShader
    .replace(/\.000(11|14|18)\*cover/g,term=>term+'*smoothstep(.09,.58,cover)')
    .replace('vec3 air=mix(haze*vec3(.84,.94,1.06)', 'vec3 air=mix(haze*vec3(.65,.78,1.02)')
    .replace('vec3 color=albedo*',`
      float openSky=1.-smoothstep(.18,.71,cover);
      float faceLight=clamp(dot(normal,normalize(vec3(-.75,.41,.63))),-.8,.85);
      float highRock=clamp((info.x-snowline+410.)/650.,0.,1.);
      float cut=clamp((.993-normal.y)*3.3+.46*(fold-.46),0.,1.);
      float flute=smoothstep(.15,.6,cut+.35*abs(normal.x)-.17*grain);
      albedo=mix(albedo,vec3(.046,.056,.082)*(.58+.65*grain),highRock*flute*.61);
      if(info.y>-.5){
        vec3 rib=mix(vec3(.06,.076,.12),vec3(.155,.132,.126),normal.y);
        albedo=mix(albedo,rib*grain,highRock*cut*(1.-snow*.68)*.73);
        albedo*=mix(1.,clamp(.74+.45*faceLight+.29*info.z,.46,1.38),openSky);
      }
      vec3 color=albedo*`);
  const geometry=new T.BufferGeometry(),xyz=[],biome=[],indices=[];
  // Denser sampling near the road, every second DEM post at the periphery.
  const rows=[];
  for(let i=0;i<N;i++)if(i%2===0||Math.abs(i-320)<100)rows.push(i);
  const count=rows.length;
  for(let j=0;j<count;j++)for(let i=0;i<count;i++){
    const k=rows[j]*N+rows[i],v=dem[k],h=Math.abs(v);
    xyz.push((rows[i]-320)*200,h,(rows[j]-320)*200);
    const dx=(Math.abs(dem[k+1]??v)-Math.abs(dem[k-1]??v))/400;
    const dz=(Math.abs(dem[k+N]??v)-Math.abs(dem[k-N]??v))/400;
    biome.push(h,v<0?-1:clamp(.5+.35*dx,0,1),clamp(.74+.35*(dx+dz),.24,1));
    if(i&&j&&h){
      const a=j*count+i;
      // Both edges of every inset coincide with existing base posts.
      const x=xyz[a*3],z=xyz[a*3+2];
      if(dem.insets?.some(p=>x>p.x0&&x<=p.x1&&z>p.z0&&z<=p.z1))continue;
      if(xyz[3*(a-count-1)+1]&&xyz[3*(a-1)+1]&&xyz[3*(a-count)+1])
        indices.push(a-count-1,a-1,a-count,a-count,a-1,a);
    }
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('biome',new T.Float32BufferAttribute(biome,3));
  geometry.setIndex(indices);geometry.computeVertexNormals();
  const ridge=new T.Group();
  ridge.name='Copernicus DEM · '+sector;
  // The horizon shader changes radial depth. Cull using only the four
  // angular planes and a conservative vertical range, including the
  // near-band displacement and earth curvature. Works in all mirrors.
  const strips=Array.from({length:14},()=>Array.from({length:21},()=>[]));
  for(let i=0;i<indices.length;i+=6){
    const a=indices[i];
    const bucket=strips[Math.floor(a/count/32)][Math.floor(a%count/20)];
    for(let j=0;j<6;j++)bucket.push(indices[i+j]);
  }
  for(const strip of strips){
    const spans=[],packed=[];
    for(const ids of strip){
      if(!ids.length)continue;
      let x0=Infinity,z0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
      const start=packed.length;
      for(const i of ids){
        const x=xyz[i*3],y=xyz[i*3+1],z=xyz[i*3+2];
        x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
        z0=Math.min(z,z0);z1=Math.max(z,z1);
        packed.push(i);
      }
      spans.push({x0,x1,y0,y1,z0,z1,start,end:packed.length});
    }
    if(!packed.length)continue;
    const g=new T.BufferGeometry();
    for(const [key,a] of Object.entries(geometry.attributes))g.setAttribute(key,a);
    g.setIndex(packed);
    const mesh=new T.Mesh(g,mat);mesh.frustumCulled=false;mesh.renderOrder=9990;
    mesh.onBeforeRender=(_r,_s,camera)=>{
      if(!camera.isPerspectiveCamera){g.setDrawRange(0,Infinity);return}
      const planes=boundsFor(camera).planes;
      let from=-1,to=0;
      tile:for(const tile of spans){
        const rx=Math.max(Math.abs(tile.x0-eye.x),Math.abs(tile.x1-eye.x));
        const rz=Math.max(Math.abs(tile.z0-eye.z),Math.abs(tile.z1-eye.z));
        const low=tile.y0-eye.y-851-(rx*rx+rz*rz)/12742000;
        for(let i=0;i<4;i++){
          const v=planes[i].normal;
          if(v.x*((v.x>0?tile.x1:tile.x0)-eye.x)+v.z*((v.z>0?tile.z1:tile.z0)-eye.z)+
             v.y*(v.y>0?tile.y1-eye.y:low)<-2)continue tile;
        }
        if(from<0)from=tile.start;
        to=tile.end;
      }
      g.setDrawRange(Math.max(0,from),from<0?0:to-from);
    };
    ridge.add(mesh);
  }
  for(const inset of dem.insets??[])mountainInset(ridge,mat,inset,dem);
  scene.add(ridge);
  let at=-Infinity;
  const update=s=>{
    if(s===at)return;
    at=s;
    const p=path.origin(s);
    eye.set(p.x,p.h+2,p.z);
  };
  update(0);
  return {ridge,update,setDetail(){}};
}

const palettes={
  wild:[0x958474,0x938768,0x77736e],g109:[0x8b816f,0x89884c,0x756d62],
  g318:[0x70644e,0x798a44,0x585955],g219:[0xafa193,0x969365,0x827c7d],
  namco:[0x937f64,0x607334,0x655650],everest:[0x998a6d,0x939044,0x897961],
  kailash:[0x948267,0x8b8145,0x78787c]
};

function groundMaterial(uniforms,access){
  const mat=new T.MeshStandardMaterial({roughness:.97,vertexColors:true,envMapIntensity:.12});
  mat.name='MAT_Plateau_Soil';
  mat.onBeforeCompile=sh=>{
    if(access){
      sh.uniforms.apron={value:access.mask};
      sh.uniforms.lakeDatum={value:waterLevel};
      sh.uniforms.apronOrigin={value:access.origin};
    }
    Object.assign(sh.uniforms,uniforms);
    const slope=sector==='everest'||sector==='g318';
    sh.vertexShader=(slope?'varying float valleySlope;\n':'')+'attribute float roadMeters; varying float roadDist; varying vec3 groundPos;\n'+
      sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ngroundPos=position;roadDist=roadMeters;'+(slope?'valleySlope=1.-abs(normal.y);':''));
    sh.fragmentShader=(slope?'varying float valleySlope;\n':'')+`varying vec3 groundPos; varying float roadDist;
      uniform sampler2D tGround,tRock,tGravel,tNoise,tGroundN;
      ${access?'uniform sampler2D apron; uniform vec2 apronOrigin; uniform float lakeDatum;':''}
      uniform float wet,flurry;
      ${sector==='everest'?'uniform vec4 plotFrame;':''}
      uniform sampler2D groundSignal;
      uniform vec4 gridRect;
      ${cloudGLSL}\n`+sh.fragmentShader.replace('#include <map_fragment>',`
      vec2 uv=groundPos.xz;
      float mottling=texture2D(tNoise,uv/145.).r*.57+texture2D(tNoise,uv/38.).r*.43;
      float mask=texture2D(tNoise,uv/530.).r;
      vec3 soil=texture2D(tGround,uv/6.).rgb;
      vec3 gravel=texture2D(tGravel,mat2(.8,.6,-.6,.8)*uv/3.9).rgb;
      vec3 rock=texture2D(tRock,vec2(uv.x+.66*uv.y,groundPos.y+.17*uv.x)/8.).rgb;
      rock=mix(rock,texture2D(tRock,vec2(uv.y-.6*uv.x,groundPos.y-.31*uv.y)/17.).rgb,.37);
      float steep=smoothstep(.055,.49,${slope?'valleySlope':'1.-abs(normalize(cross(dFdx(groundPos),dFdy(groundPos))).y)'}+.27*(mottling-.5));
      vec3 detail=mix(mix(soil*3.5,gravel*3.,mask),rock*3.1,steep);
      vec4 field=texture2D(groundSignal,(uv-gridRect.xy)*gridRect.zw);
      // Mineral tint, meadow patches, talus and hollows use the same
      // geography at all quality levels. Suppress the shadow in the ortho.
      float meadow=smoothstep(.10,.72,field.g+.24*(mottling-.5))*(1.-steep);
      vec3 mineralTint=mix(vec3(.74,.88,1.06),vec3(1.21,.92,.73),field.b);
      vec3 turf=mix(vec3(.79,.85,.69),vec3(.59,1.06,.53),meadow);
      diffuseColor.rgb*=mix(mineralTint,turf,meadow)*(.69+.62*field.r)*(1.-.36*field.a);
      float stria=sin(groundPos.y*.93+groundPos.x*.22+mask*11.);
      diffuseColor.rgb*=clamp(.49+detail*1.21,.35,1.72)*(.63+.38*mask+.32*mottling+steep*stria*.19);
      ${sector==='g219'?`
      // Desaturate exposed shale above Pangong and layer talus ribbons.
      float shelf=groundPos.y*.34+dot(uv,vec2(.022,.013))+mottling*3.;
      float seam=smoothstep(.6,1.,sin(shelf));
      float broken=clamp(.38+1.8*rock.r+seam*.18,.31,1.47);
      vec3 shale=mix(vec3(.238,.224,.212),vec3(.375,.283,.201),field.b)*broken;
      float bedrock=smoothstep(.09,.61,steep+field.a*.32+mask*.19);
      diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.81,.96,1.1),shale/max(vColor.rgb,vec3(.14)),bedrock*.58);
      `:sector==='everest'?`
      float layers=sin(groundPos.y*.36+dot(uv,vec2(.061,-.035))+mottling*3.4);
      float ridgeDust=smoothstep(.32,.79,steep+.28*field.a);
      diffuseColor.rgb*=mix(vec3(.89,.96,1.04),vec3(.91,.84,.78)*(.78+.27*layers+.39*rock.g),ridgeDust);
      `:sector==='g318'?`
      float clump=smoothstep(.25,.72,field.g+(.5-mask)*.62);
      diffuseColor.rgb*=mix(vec3(1.),vec3(.57,.81,.74),clump*meadow);
      `:sector==='wild'?`
      diffuseColor.rgb*=vec3(.82,.93,1.04)*(.74+.53*mottling+.19*mask);
      `:''}
      ${access?`
      vec2 local=uv-apronOrigin;
      if(dot(local,local)<1450000.){
        float above=groundPos.y-lakeDatum;
        float reedCover=smoothstep(.66,2.7,above)*(1.-smoothstep(4.,9.,above))*
          smoothstep(.18,.69,field.g+.45*(mottling-.5))*(1.-steep);
        float swash=1.-smoothstep(.4,1.45,above+.15*(mask-.5));
        vec3 grit=texture2D(tGravel,uv/1.13).rgb;
        float gritLight=texture2D(tGravel,uv*.41).r;
        grit*=.63+1.85*gritLight;
        vec3 mineral=vec3(.23,.22,.21)*clamp(.32+3.1*grit,.38,1.91);
        float shore=1.-smoothstep(2.,7.,above+mottling);
        diffuseColor.rgb=mix(diffuseColor.rgb,mineral*(.58+.5*mask)*(1.-.46*swash)/max(vColor.rgb,vec3(.09)),shore*.89);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.12,.142,.045)*(.35+gravel*4.)/max(vColor.rgb,vec3(.09)),reedCover*.77);
      }
      vec2 auv=(local*vec2(1.,-1.)+vec2(864.,288.))/vec2(1024.,512.);
      if(all(greaterThan(auv,vec2(0.)))&&all(lessThan(auv,vec2(1.)))){
        float accessMask=texture2D(apron,auv+(mottling-.5)*vec2(.0009,.0018)).r;
        vec3 dust=mix(vec3(.72,.68,.6),vec3(1.91,2.04,2.36),accessMask);
        diffuseColor.rgb=mix(diffuseColor.rgb,dust*(.55+.25*mottling+2.1*gravel),smoothstep(.1,.84,accessMask));
      }
      `:''}
      ${sector==='g109'||sector==='wild'||sector==='kailash'?`
      // Long braided strips of alpine steppe, interrupted by gravel fans.
      float tufts=smoothstep(.36,.65,field.g*.54+mask*.35+mottling*.33);
      float vein=smoothstep(.47,.71,texture2D(tNoise,vec2(uv.x+.41*uv.y,uv.y)*vec2(.0029,.021)).r);
      vec3 flats=mix(vec3(1.08,1.04,1.06),vec3(.72,.89,.56),tufts*(1.-steep));
      diffuseColor.rgb*=flats*(.94+.15*mottling+.13*vein);
      `:sector==='g318'?`
      // Dense dark forest bands versus a sunlit floodplain, from the
      // satellite vegetation channel rather than a fixed green blanket.
      float treeMass=smoothstep(.38,.78,field.g+mask*.21)*smoothstep(.02,.33,valleySlope+.095*mottling);
      diffuseColor.rgb*=mix(vec3(1.07,1.17,.97),vec3(.41,.64,.61),treeMass);
      `:sector==='everest'?`
      vec2 valleyPlot=uv-plotFrame.xy;
      if(dot(valleyPlot,valleyPlot)<49000.){
        vec2 plot=mat2(plotFrame.z,plotFrame.w,-plotFrame.w,plotFrame.z)*valleyPlot;
        float arable=(1.-smoothstep(94.,158.,length(plot*vec2(.8,1.)) + 34.*(mask-.4)))*
          smoothstep(29.,56.,length(plot))*(1.-smoothstep(.025,.155,valleySlope));
        float stripe=(plot.y+6.4*sin(plot.x*.05)+3.7*mottling)/13.4;
        vec2 cell=vec2(plot.x/39.+.38*floor(stripe),stripe);
        vec2 edge=abs(fract(cell)-.5);
        float strip=1.-smoothstep(.415,.497,max(edge.x,edge.y));
        float crop=texture2D(tNoise,(floor(cell)+.5)/256.).r;
        vec3 grassPlot=mix(vec3(.08,.125,.026),vec3(.307,.31,.056),crop);
        diffuseColor.rgb=mix(diffuseColor.rgb,grassPlot*(.46+.68*mottling+.74*soil)/
          max(vec3(.06),vColor.rgb),arable*(.34+.65*strip));
      }
      float ledge=smoothstep(.18,.62,valleySlope+.23*(mottling-.34));
      diffuseColor.rgb*=mix(vec3(.96,1.055,.88),vec3(.78,.81,.84),ledge);
      `:''}
      // Feather from road aggregate into actual turf across the soil mesh.
      // Continue the ribbon's world-aligned gravel so the triangle cut does
      // not draw a dark, saw-toothed material boundary along the shoulder.
      ${isPass?`if(roadDist<15.){
        vec2 roadUV=vec2(uv.x,-uv.y);
        float aggregate=dot(texture2D(tGravel,roadUV/2.1).rgb/vec3(.301,.225,.152),vec3(.24,.63,.13));
        float chip=texture2D(tNoise,(roadUV/1.1+7.)/256.).r;
        vec3 verge=vec3(${sector==='g219'?'.256,.228,.181':sector==='g318'?'.133,.125,.087':sector==='everest'?'.19,.162,.121':'.202,.176,.132'})*(.62+.43*chip)*(.59+.58*aggregate);
        float blend=1.-smoothstep(6.8,11.4,roadDist+(mottling-.51)*5.1+(chip-.5)*1.2);
        diffuseColor.rgb=mix(diffuseColor.rgb,verge/max(vec3(.04),vColor.rgb),blend);
      }`:''}
      diffuseColor.rgb=mix(diffuseColor.rgb*(1.-wet*.38),vec3(.74,.84,.96)*(.7+.5*mask),flurry*(1.-.83*steep));
      diffuseColor.rgb*=cloudShade(groundPos);
    `).replace('#include <fog_fragment>',`
      #ifdef USE_FOG
        // Keep relief legible below the distant skyline in clear valleys.
        float hazeFactor = 1. - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        float valley = (1.-smoothstep(.0008,.0021,fogDensity))*smoothstep(500.,1700.,vFogDepth);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor*mix(vec3(1.),vec3(.68,.74,.79),valley),hazeFactor);
      #endif
    `).replace('#include <normal_fragment_maps>',`
      vec2 rough=texture2D(tGroundN,groundPos.xz/4.).xy-.5;
      // Pebble relief and a thin damp film under the near-shore water.
      ${access?`if(abs(groundPos.y-lakeDatum)<2.&&distance(groundPos.xz,apronOrigin)<1200.)
        rough+=.95*(texture2D(tGroundN,groundPos.xz/.76).xy-.5);`:''}
      normal=normalize(normal+mat3(viewMatrix)*vec3(rough.x,0.,rough.y)*.58);`);
  };
  return mat;
}

const TILE=240;
// Stream a moving window of DEM tiles. Tile resolution is tied to road
// proximity, not the frame, so there are no LOD switches in the foreground.
export function createSurveyWorld(scene,fields,uniforms,roadMat,waterMat,noise){
  const access=route.sheet.namco?makeAccess():null;
  const {terrain,field,layout:[x0,z0,pitch,width,heightCells]}=fields;
  uniforms.groundSignal={value:field};
  uniforms.gridRect={value:new T.Vector4(x0-pitch*.5,z0-pitch*.5,1/(pitch*width),1/(pitch*heightCells))};
  const mat=groundMaterial(uniforms,access);
  const landscape=new T.Group(),water=new T.Group();
  landscape.name='Highland terrain';water.name='lake';scene.add(landscape,water);
  const tiles=new Map(),ribbons=[],roadCells=new Set();
  const [dry,grass,rock]=palettes[sector].map(v=>new T.Color(v));
  const snowline=({namco:5260,everest:5520,g318:4780,g109:5020,wild:5480,kailash:5230,g219:5660})[sector];
  const snow=new T.Color(0xdce7f0),tint=new T.Color();
  const beach=new T.Color(0xa09080),shale=new T.Color(0x796d64);
  const key=(a,b)=>a*65536+b;
  const fill=(x,z)=>terrain(x,z)*.25;
  const shelves=sector==='everest'||sector==='g318';
  const terrainAt=(x,z,cut)=>{
    const raw=fill(x,z),near=path.nearest(x,z);
    const t=noise(x/57,z/57),q=noise(x/17,z/17);
    const coast=path.shoreDistance?.(x,z);
    const relief=coast==null?smooth(waterLevel,waterLevel+9,raw):smooth(0,140,coast)*.55;
    // Differential erosion only off the graded strip. Sharpen spurs and
    // gullies already present in the DSM, without scaling mountain height.
    const micro=noise(x/5,z/5);
    const proximity=near?smooth(34,89,near.distance):1;
    const fieldStrength=sector==='wild'?.37:sector==='g109'||sector==='kailash'?.28:.63;
    let land=raw+(t*1.72+q*.54+micro*.19)*relief*fieldStrength;
    if(proximity>0&&relief>0){
      const dx=fill(x+25,z)-raw,dx0=fill(x-25,z)-raw;
      const dz=fill(x,z+25)-raw,dz0=fill(x,z-25)-raw;
      const incline=smooth(3,25,Math.abs(dx-dx0)+Math.abs(dz-dz0));
      const incision=clamp(-(dx+dz+dx0+dz0)*.108,-2.4,2.4);
      land+=proximity*relief*(incision+incline*(1.31*t+.59*q));
    }
    if(!near||near.distance>96)return land;
    const {d,s}=near,b=spurOffset(s);
    let lat=Math.min(Math.abs(d),Math.abs(d-b));
    const y=path.surface(s,d);
    if(shelves){
      const local=Math.sqrt(lat*lat+Math.max(0,near.distance**2-d*d));
      // Far from the lane, the discrete nearest distance is continuous at
      // the route ends, where a tangent projection can extend past a road.
      lat=mix(local,near.postDistance,smooth(12,28,local)*(1-smooth(0,3,Math.abs(b))));
    }
    else if(near.distance>Math.abs(d)+2)return land;
    // Two neighbouring arms at the tightest pass are only 12.5 m
    // apart. Keep the 3.8 m paved lane intact and grade from its edge.
    if(!cut&&lat<(shelves?4.15:5.5))return y;
    let grade=roadY(s);
    if(shelves&&lat>4.15&&lat<72)grade=mix(grade,path.gradedHeight(x,z,grade),smooth(4.15,5.72,lat));
    const roadbed=grade-(path.groundCover ? .29 : .42)+q*.06;
    const extent=b?12:8;
    const blend=smooth(extent,path.groundCover?39:54,lat);
    const shoulder=roadbed+smooth(7,17,lat)*noise(x/5,z/5)*.45;
    // In stacked hairpins the closest DSM sample can belong to a second
    // shelf. Taper only that excess near the grading line. Beyond 72 m
    // the measured cross-section is unchanged.
    const rise=land-shoulder;
    const limit=Math.max(2,lat*.96);
    const excess=rise-clamp(rise,-limit,limit);
    const adjust=(sector==='everest'||sector==='g318')?excess*(1-smooth(30,72,lat)):0;
    const rockFace=path.profile(s,3);
    // A shallow toe and ditch at the foot of an uphill cut. Limit the
    // displacement where two neighbouring hairpin shelves approach.
    const wedge=smooth(6.1,10.7,lat)*(1-smooth(11,25,lat));
    const ditch=rockFace*wedge*smooth(1,8,rise)*(.18+.09*q);
    const verge=mix(shoulder,land-adjust,blend)-ditch;
    return cut?verge:mix(y,verge,shelves?smooth(4.15,5.72,lat):smooth(5.5,8,lat));
  };
  const banks=bridgeValleys();
  const graded=access?(x,z,cut=false)=>access.pad(x,z,terrainAt(x,z,cut)):districtPad(sector,route,terrainAt);
  const height=banks?(x,z,cut=false)=>{
    const h=graded(x,z,cut),bed=banks.at(x,z);
    if(!bed)return h;
    if(!cut){
      const n=path.nearest(x,z);
      if(n&&Math.min(Math.abs(n.d),Math.abs(n.d-spurOffset(n.s)))<5.6)return h;
    }
    return mix(h,Math.min(h,bed.level-1.22+.23*noise(x/9,z/9)),bed.weight);
  }:graded;
  path.channels=banks?.channels??[];
  path.height=height;
  if(sector==='everest'){
    const p=corridorAnchor([39925,-2679.4,5087.2]),q=path.point(p.s);
    const az=Math.atan2(q.x-p.x,q.z-p.z);
    uniforms.plotFrame={value:new T.Vector4(p.x,p.z,Math.cos(az),Math.sin(az))};
  }

  const pavement=path.surface;
  path.driveSurface=(s,d)=>{
    if(Math.min(Math.abs(d),Math.abs(d-spurOffset(s)))<(shelves?4.15:5.5))return pavement(s,d);
    const v=path.point(s,d);return height(v.x,v.z);
  };
  for(let s=-80;s<=LENGTH+80;s+=16){
    const p=path.point(s);
    for(const x of [-42,0,42])for(const z of [-42,0,42])
      roadCells.add(key(Math.floor((p.x+x)/TILE),Math.floor((p.z+z)/TILE)));
  }
  function makeTile(tx,tz){
    const atEnd=access&&Math.hypot((tx+.5)*TILE-access.origin.x,(tz+.5)*TILE-access.origin.y)<310;
    const shoreTile=access&&Math.hypot((tx+.5)*TILE-access.origin.x,(tz+.5)*TILE-access.origin.y)<970;
    const shapes=[],dist=roadCells.has(key(tx,tz))||atEnd?4:shoreTile?8:16;
    const rows=TILE/dist+1,count=rows*rows,extra=(rows-1)*4;
    const g=new T.BufferGeometry(),xyz=new Float32Array((count+extra)*3);
    const colors=new Float32Array(xyz.length),ids=[],wet=[],depth=new Float32Array(count);
    const stages=new Float32Array(count);
    const roadMeters=new Uint8Array(count+extra).fill(24);
    let lake=false;
    for(let j=0;j<rows;j++)for(let i=0;i<rows;i++){
      const k=j*rows+i,x=tx*TILE+dist*i,z=tz*TILE+dist*j;
      const h=height(x,z,true);
      xyz[3*k]=x;xyz[3*k+1]=h;xyz[3*k+2]=z;
      const a=noise(x/200,z/200),b=noise(x/45,z/45);
      const slope=Math.hypot(fill(x+10,z)-fill(x-10,z),fill(x,z+10)-fill(x,z-10))/20;
      const coast=path.shoreDistance?.(x,z);
      const meadow=clamp(Math.sqrt(path.sward(x,z))*1.1+.22*a+.15*b,0,1);
      const cover=meadow*(1-smooth(.16,.6,slope));
      tint.copy(dry).lerp(grass,cover).lerp(rock,smooth(.15,.54,slope+.12*b));
      tint.multiplyScalar(.76+.12*b+.12*a);
      const near=dist===4?path.nearest(x,z):null;
      if(near)roadMeters[k]=Math.min(24,Math.round(near.distance));
      if(near&&near.distance<110){
        const f=1-smooth(52,109,near.distance);
        const growth=path.profile(near.s,2),exposed=path.profile(near.s,3);
        const patch=clamp(.45+.46*a+.31*b,0,1);
        tint.lerp(grass,f*growth*patch*(1-smooth(.13,.47,slope))*.62);
        tint.lerp(rock,f*exposed*smooth(.1,.48,slope+.09*b)*.63);
      }
      const altitude=near?route.altitude(near.s)+h-roadY(near.s):h+route.baseAltitude;
      if(sector==='g318')tint.lerp(rock,smooth(4270,4660,altitude+44*b)*.79);
      tint.lerp(snow,smooth(snowline-65,snowline+115,altitude+68*a+26*b)*(1-smooth(.44,1,slope)));
      if(coast!=null){
        const terrace=smooth(0,85,coast)*(1-smooth(105,250,coast));
        tint.multiplyScalar(.94+.09*noise(x/13,z/13)+.07*noise(x/39,z/39));
        tint.lerp(beach,terrace*(.34+.19*a));
        // Bare rock and talus near the pass, a pale gravel margin at the lake.
        const ridge=smooth(4910,5170,altitude)*(1-smooth(5220,5300,altitude));
        tint.lerp(shale,ridge*(.44+.16*b)*(1-cover));
        tint.lerp(beach,(1-smooth(5,140,coast))*(.86+.13*a));
      }
      tint.toArray(colors,k*3);
      const bed=banks?.at(x,z);
      if(bed) tint.lerp(shale,.77*bed.weight).toArray(colors,k*3);
      const level=stages[k]=bed?.level??path.lakeAt?.(x,z)??waterLevel;
      depth[k]=bed?Math.min(level-h,(bed.weight-.66)*4):coast==null?level-h:Math.min(level-h,-coast*.14);
      if(i&&j){
        const l=k-rows-1,r=k-rows;
        ids.push(l,k-1,r,r,k-1,k);
        if(Math.max(depth[k],depth[k-1],depth[l],depth[r])>-.3&&
            Math.max(stages[k],stages[k-1],stages[l],stages[r])-Math.min(stages[k],stages[k-1],stages[l],stages[r])<.5){
          wet.push(l,k-1,r,r,k-1,k);lake=true;
        }
      }
    }
    // A short skirt covers differing grid steps on neighbouring tiles.
    const border=[];
    for(let i=0;i<rows-1;i++)border.push(i);
    for(let i=0;i<rows-1;i++)border.push(i*rows+rows-1);
    for(let i=0;i<rows-1;i++)border.push(count-1-i);
    for(let i=0;i<rows-1;i++)border.push((rows-1-i)*rows);
    for(let t=0;t<extra;t++){
      const a=border[t],b=border[(t+1)%extra],k=count+t,l=count+(t+1)%extra;
      for(let j=0;j<3;j++){xyz[k*3+j]=xyz[a*3+j];colors[k*3+j]=colors[a*3+j]}
      roadMeters[k]=roadMeters[a];
      xyz[k*3+1]-=9;
      ids.push(a,b,k,k,b,l);
    }
    g.setAttribute('position',new T.BufferAttribute(xyz,3));
    g.setAttribute('color',new T.BufferAttribute(colors,3));
    g.setAttribute('roadMeters',new T.BufferAttribute(roadMeters,1));
    // Pre-pack a second index range. Heights, normals and boundary skirts
    // stay resident while only the distant interior uses the coarser grid.
    g.setIndex(ids);g.computeVertexNormals(); // exclude the coarse indices below
    const fullCount=ids.length,skip=dist===16?3:2;
    const coarseCount=((rows-1)/skip)**2*6;
    for(let j=skip;j<rows;j+=skip)for(let i=skip;i<rows;i+=skip){
      const k=j*rows+i,f=k-skip*rows;
      ids.push(f-skip,k-skip,f,f,k-skip,k);
    }
    const interior=6*(rows-1)**2;
    for(let i=interior;i<fullCount;i++)ids.push(ids[i]);
    g.setIndex(ids);
    g.setDrawRange(0,fullCount);
    // Vertical skirts must not tilt the normals along the tile perimeter.
    // Sample the same gradient from either side, independent of tile LOD.
    const normals=g.attributes.normal,v=new T.Vector3();
    for(let i=0;i<extra;i++){
      const k=border[i],x=xyz[k*3],z=xyz[k*3+2];
      v.set(fill(x-4,z)-fill(x+4,z),8,fill(x,z-4)-fill(x,z+4)).normalize();
      normals.setXYZ(k,v.x,v.y,v.z);normals.setXYZ(i+count,v.x,v.y,v.z);
    }
    function add(geometry,material,parent){
      const m=new T.Mesh(geometry,material);m.matrixAutoUpdate=false;m.receiveShadow=material===mat;
      parent.add(m);shapes.push(m);return m;
    }
    const ground=add(g,mat,landscape);
    g.computeBoundingBox();g.boundingBox.expandByScalar(.25);
    const mx=(tx+.5)*TILE,mz=(tz+.5)*TILE;
    ground.onBeforeRender=(_r,_s,cam)=>{
      const dx=cam.position.x-mx,dz=cam.position.z-mz;
      const range=(dist===4?860:1050)*Math.max(.75,scale);
      if(dx*dx+dz*dz>range*range)g.setDrawRange(fullCount,coarseCount+extra*6);
      else g.setDrawRange(0,fullCount);
    };
    if(lake){
      const geo=new T.BufferGeometry(),pos=xyz.slice(0,count*3);
      for(let i=0;i<count;i++)pos[i*3+1]=stages[i];
      geo.setAttribute('position',new T.BufferAttribute(pos,3));geo.setAttribute('aDepth',new T.BufferAttribute(depth,1));
      // Partial shoreline tiles share a complete ground grid, but only
      // indexed water vertices can contribute to reflections and ripples.
      const box=new T.Box3(),v=new T.Vector3();
      for(const i of wet)box.expandByPoint(v.fromArray(pos,3*i));
      geo.setIndex(wet);geo.boundingBox=box.expandByScalar(.25);
      geo.boundingSphere=box.getBoundingSphere(new T.Sphere());
      add(geo,waterMat,water);
    }
    return {shapes,tx,tz};
  }

  // One indexed ribbon per road section. The asphalt, shoulder, markings
  // and tyre sampler share the same crossfall and station values.
  function ribbon(start,end,branch){
    const cols=!branch&&sector==='wild'?[-8,-6,-4.9,-4,-3.2,-2.2,-1.57,-1.23,-1.03,-.86,-.69,-.48,0,.48,.69,.86,1.03,1.23,1.57,2.2,3.2,4,4.9,6,8]:branch?[-6,-4.5,-3.3,-2,0,2,3.3,4.5,6]:[-8,-6,-4.9,-4,-3.6,-2,-1,0,1,2,3.6,4,4.9,6,8];
    const n=cols.length,rows=Math.ceil((end-start)/1.5)+1;
    const pos=new Float32Array(rows*n*3),attr=new Float32Array(rows*n*4);
    const ids=[],station=new Float32Array(rows*n),look=new Uint8Array(rows*n*3);
    for(let j=0;j<rows;j++){
      const s=mix(start,end,j/(rows-1)),offset=branch?spurOffset(s):0;
      for(let i=0;i<n;i++){
        const d=cols[i]+offset,v=path.point(s,d),k=i+j*n;
        const roughEdge=noise(s/2.5,d)*.38+noise(s/13,d)*.66;
        const drop=smooth(5.34,branch?6:7.55,Math.abs(cols[i])+roughEdge)*.91;
        pos[3*k]=v.x;pos[3*k+2]=v.z;
        pos[3*k+1]=pavement(s,d)-drop-(branch?.032:0);
        station[k]=s;
        for(let channel=0;channel<3;channel++)look[3*k+channel]=Math.round(path.profile(s,channel)*255);
        attr[k*4]=d;attr[k*4+1]=1-.32*smooth(4.05,6.6,Math.abs(cols[i]));attr[k*4+2]=1;
        if(i&&j)ids.push(k-n-1,k-n,k-1,k-1,k-n,k);
      }
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(pos,3));
    geo.setAttribute('aData',new T.BufferAttribute(attr,4));
    geo.setAttribute('aField',new T.BufferAttribute(look,3,true));
    geo.setAttribute('aStation',new T.BufferAttribute(station,1));
    geo.setIndex(ids);geo.computeVertexNormals();geo.computeBoundingSphere();
    const m=new T.Mesh(geo,roadMat);m.name=branch?'停靠支路':'路面';m.receiveShadow=true;
    m.matrixAutoUpdate=false;m.renderOrder=-.5;landscape.add(m);
    ribbons.push(m);
  }
  const terminal=LENGTH+(route.sheet.namco?0:60);
  for(let i=-60;i<terminal;i+=240)ribbon(i,Math.min(i+240,terminal),false);
  for(const b of spurs)ribbon(b.start,b.end,true);
  // Static terrain is already in world coordinates. AABB rejection keeps
  // flat tiles behind the eye out of the draw list in each optical pass.
  // The eye can be inside a tile. Never use the previous pass for a mirror.
  const beforeRender=scene.onBeforeRender;
  scene.onBeforeRender=function(renderer,world,cam,...args){
    beforeRender.call(this,renderer,world,cam,...args);
    const f=boundsFor(cam);
    for(const {shapes} of tiles.values())for(const m of shapes)m.visible=f.intersectsBox(m.geometry.boundingBox);
  };
  let priorX,priorZ,scale=1,pending=[];
  function update(dt,camera){
    uniforms.uTime.value+=dt;
    const pos=camera.position,cx=Math.floor(pos.x/TILE),cz=Math.floor(pos.z/TILE);
    function populate(tx,tz){
      const id=key(tx,tz);
      if(!tiles.has(id))tiles.set(id,makeTile(tx,tz));
    }
    if(cx===priorX&&cz===priorZ){
      // Queue the outer ring over multiple frames rather than stall at a tile boundary.
      if(pending.length){
        const start=performance.now();
        do{populate(...pending.pop())}while(pending.length&&performance.now()-start<1.4);
      }
      return;
    }
    const teleport=priorX==null||Math.hypot(cx-priorX,cz-priorZ)>1.6;
    pending=[];
    priorX=cx;priorZ=cz;
    const reach=Math.ceil(6+scale*2);
    for(const [id,{tx,tz,shapes}] of tiles){
      if(Math.max(Math.abs(tx-cx),Math.abs(tz-cz))<=reach+1)continue;
      for(const m of shapes){m.removeFromParent();m.geometry.dispose()}
      tiles.delete(id);
    }
    for(let i=-reach;i<=reach;i++)for(let j=-reach;j<=reach;j++){
      if(i*i+j*j>(reach+.5)**2)continue;
      const id=key(cx+i,cz+j);
      if(tiles.has(id))continue;
      if(teleport||i*i+j*j<=25)populate(cx+i,cz+j);
      else pending.push([cx+i,cz+j]);
    }
    // Build the closest gaps first. A new crossing never invalidates a
    // tile still needed by the present camera.
    pending.sort((a,b)=>(b[0]-cx)**2+(b[1]-cz)**2-(a[0]-cx)**2-(a[1]-cz)**2);
    for(const m of ribbons)m.visible=m.geometry.boundingSphere.center.distanceToSquared(pos)<(reach*TILE)**2;
  }
  return {water,update,weather:uniforms,rock:uniforms.tRock.value,dem:fields.dem,obstacles:[],
    stream:()=>({active:tiles.size,pending:pending.length}),
    setDetail(v){scale=v;priorX=null}};
}

// 50 m posts resampled from GLO-30. Stitch the outer row to the same
// 200/400 m samples used by the wide-angle horizon, including its LOD seam.
function mountainInset(group,material,p,base){
  const xyz=[],color=[],indices=[],columns=(p.x1-p.x0)/50+1;
  function edge(x,z,axis){
    const v=axis?x:z,step=Math.abs(v)<20000?200:400;
    const a=Math.floor(v/step)*step;
    const at=d=>Math.abs(base[(320+(axis?z:d)/200)*N+320+(axis?d:x)/200]);
    return mix(at(a),at(a+step),(v-a)/step);
  }
  for(let z=p.z0,j=0;z<=p.z1;z+=50,j++)for(let x=p.x0,i=0;x<=p.x1;x+=50,i++){
    const t=(z-p.cz+p.span)/50*p.count+(x-p.cx+p.span)/50;
    let h=p.post[t];
    if(x===p.x0||x===p.x1)h=edge(x,z,false);
    if(z===p.z0||z===p.z1)h=edge(x,z,true);
    const k = xyz.length/3;
    xyz.push(x,h,z);
    if(i&&j)indices.push(k-columns-1,k-1,k-columns,k-columns,k-1,k);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3));geo.setIndex(indices);geo.computeVertexNormals();
  const normal=geo.getAttribute('normal');
  for(let i=0;i<normal.count;i++){
    const nx=normal.getX(i),nz=normal.getZ(i);
    color.push(xyz[i*3+1],clamp(.5-.62*nx,.02,1),clamp(.74-.4*nx-.26*nz,.24,1));
  }
  geo.setAttribute('biome',new T.Float32BufferAttribute(color,3));
  const mesh=new T.Mesh(geo,material);
  mesh.name=p.name+' · GLO-30';mesh.frustumCulled=false;mesh.renderOrder=9989;
  geo.computeBoundingBox();
  mesh.onBeforeRender=(_r,_s,camera)=>{
    const eye=material.uniforms.surveyEye.value;
    const planes=boundsFor(camera).planes;
    const {min,max}=geo.boundingBox;
    for(let i=0;i<4;i++){
      const v=planes[i].normal;
      if(v.x*((v.x>0?max.x:min.x)-eye.x)+v.z*((v.z>0?max.z:min.z)-eye.z)+
         v.y*((v.y>0?max.y:min.y-1700)-eye.y)<-2){geo.setDrawRange(0,0);return}
    }
    geo.setDrawRange(0,Infinity);
  };
  group.add(mesh);
}
