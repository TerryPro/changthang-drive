// Authoring coordinates match vehicle.js (metres, -Z forward). Export meshes
// separately so the steering assembly can rotate without moving the dash.
import * as T from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';

const { sin, cos, abs, exp, PI } = Math;
const { smoothstep: smooth } = T.MathUtils;
const bell = x => exp(-x*x);
const tau = 2*PI;
const model = new T.Group();
const materials = {};
for (const [name,roughness,metalness] of [
  ['hide',0.54,0], ['satin',0.24,0.78], ['rubber',0.63,0.04], ['optic',0.08,0.15],
]) {
  const mat = new T.MeshStandardMaterial({ roughness, metalness, vertexColors:true });
  mat.name = name;
  if (name === 'optic') { mat.transparent = true; mat.opacity = 0.18; }
  materials[name] = mat;
}

// Sample section curves. Preserve directional UVs for the grain and local
// occlusion in the colour channel. Weld normals along closed profile seams.
function surface(name, mat, tint, nu, nv, sample, flip=false, loop='') {
  const pos=[], uv=[], colors=[], idx=[];
  const color = new T.Color(tint);
  for (let j=0; j<=nv; j++) for (let i=0; i<=nu; i++) {
    const u=i/nu, v=j/nv;
    const [x,y,z,ao=1,s=u,t=v] = sample(u,v);
    pos.push(x,y,z);
    uv.push(s,t);
    colors.push(color.r*ao,color.g*ao,color.b*ao);
    if (i<nu && j<nv) {
      const a=j*(nu+1)+i, b=a+1, c=a+nu+1, d=c+1;
      if (flip) idx.push(a,c,b,b,c,d);
      else idx.push(a,b,c,b,d,c);
    }
  }
  const g = new T.BufferGeometry();
  g.setIndex(idx);
  for (const [key,data,size] of [['position',pos,3],['uv',uv,2],['color',colors,3]])
    g.setAttribute(key,new T.Float32BufferAttribute(data,size));
  g.computeVertexNormals();
  const n = g.attributes.normal;
  function join(a,b) {
    const p = new T.Vector3().fromBufferAttribute(n,a)
      .add(new T.Vector3().fromBufferAttribute(n,b)).normalize();
    for (const i of [a,b]) n.setXYZ(i,p.x,p.y,p.z);
  }
  if (loop.includes('u')) for (let j=0;j<=nv;j++) join(j*(nu+1),j*(nu+1)+nu);
  if (loop.includes('v')) for (let i=0;i<=nu;i++) join(i,i+nv*(nu+1));
  const mesh = new T.Mesh(g,materials[mat]);
  mesh.name=name;
  model.add(mesh);
}

// The pad rolls over the top of the fascia, with a shallow recess around
// each vent and a shadow under the instrument brow.
const sections = [
  [1.158,-0.558,0.24],[1.16,-0.504,0.36],[1.17,-0.49,0.5],
  [1.19,-0.48,0.69],[1.205,-0.478,0.83],[1.232,-0.48,0.94],
  [1.276,-0.482,1],[1.32,-0.48,1],[1.35,-0.479,0.96],
  [1.362,-0.481,0.88],[1.365,-0.482,0.63],[1.368,-0.481,1],
  [1.38,-0.482,1.06],[1.39,-0.487,1.1],[1.396,-0.498,1.04],
  [1.399,-0.525,0.95],[1.394,-0.621,0.74],[1.368,-0.739,0.48],
];
surface('Fascia','hide',0x454346,96,sections.length-1,(u,v)=>{
  const x=(u-0.5)*1.63, [y,z,ao]=sections[Math.round(v*(sections.length-1))];
  const vent=Math.hypot(abs(x)-0.673,y-1.276);
  const shade=(0.36+0.64*smooth(vent,0.069,0.089))*
    (0.49+0.51*smooth(abs(x),0.165,0.245))*(1-0.55*bell((x+0.4)/0.19));
  return [x,y,z-0.045*smooth(abs(x),0.747,0.82),ao*shade,13*u,3*v];
});

surface('Grip','hide',0x353438,112,20,(u,v)=>{
  const a=u*tau, b=v*tau;
  const thumb=bell((sin(a)-0.32)/0.17);
  const r=0.18+(0.021+0.005*thumb)*cos(b)-0.004*thumb;
  const y=r*sin(a);
  return [r*cos(a),y+0.018*smooth(-y,0.121,0.193),0.023*sin(b)+0.003*thumb,
    0.92+0.13*cos(b)-0.27*bell((abs(sin(a))-0.48)/0.022),10*u,v];
},false,'uv');

const power = a => Math.sign(a)*abs(a)**0.6;
surface('Airbag','hide',0x49474a,64,14,(u,v)=>{
  const a=u*tau, b=v*PI*0.62, y=power(sin(a))*sin(b);
  return [(0.095+0.011*y)*power(cos(a))*sin(b),0.079*y-0.006,
    0.013+0.036*power(cos(b)),0.48+0.54*cos(b),u*5,v];
},true,'u');

for (const side of [-1,1]) {
  const label=side<0 ? 'L' : 'R';
  // Sweep a moulded cross section around the wheel well. The inner return
  // extends behind the body sheet, the outer flange sits on the paint.
  for (const [axle,z] of [['F',-1.45],['R',1.30]]) {
    const profile = [
      [0.78,-0.011,0.14],[0.961,-0.011,0.23],[0.992,-0.009,0.34],
      [1.001,-0.004,0.52],[1.005,0.008,0.64],[1.005,0.018,0.8],
      [1.002,0.024,0.32],[0.998,0.025,0.31],[0.998,0.029,0.86],
      [0.996,0.047,1],[0.987,0.071,0.98],[0.971,0.092,0.94],
      [0.945,0.107,0.88],[0.922,0.111,0.76],[0.91,0.112,0.38],[0.89,0.112,0.19],
    ];
    const paths = profile.map(([x,d])=>{
      const half = [[0,0.953+d],[0.187,0.948+d],[0.273+d*0.54,0.935+d*0.88],
        [0.323+d*0.81,0.904+d*0.71],[0.366+d,0.846+d*0.46],[0.398+d,0.782+d*0.31]];
      const end = sign => sign*z>0 ? [0.433+d,0.726] : [0.514+d,0.54];
      const points = [end(-1),...half.slice(1).reverse()].map(([a,b])=>[-a,b]);
      return new T.CatmullRomCurve3([...points,...half,end(1)].map(([a,b])=>new T.Vector3(side*x,b,z+a)));
    });
    surface('Arch'+axle+label,'rubber',0x39383b,60,profile.length-1,(u,v)=>{
      const k=Math.round(v*(profile.length-1));
      return [...paths[k].getPoint(u).toArray(),profile[k][2]];
    },side>0);
  }
  // Wine coloured door insert, padded chevrons separated by recessed welts.
  surface('Door'+label,'hide',0xa33b4c,64,40,(u,v)=>{
    const z=-0.515+u*0.69, y=1.062+0.173*v;
    const wave=(y+0.024*cos(13*z)+0.009*sin(28*z))*125;
    const channel=(0.5+0.5*cos(wave))**6;
    const border=smooth(Math.min(u,1-u,v,1-v),0,0.13);
    return [side*(0.793-0.017*border+0.0055*channel),y,z,
      (1-0.46*channel)*(0.46+0.54*border),u*5,v*1.3];
  },side<0);

  // Radial pressed blades, twisted from the hub to the aperture.
  for (let i=0;i<10;i++) surface('Vane'+label+i,'satin',0xc7c8ce,6,6,(u,v)=>{
    const a=(i+0.22*v)*tau/10, r=0.018+0.044*v;
    const t=0.002*(2*u-1)+0.004*u*u;
    return [side*0.673+r*cos(a)-t*sin(a),1.276+r*sin(a)+t*cos(a),
      -0.452-0.019*u*u-0.004*v,0.26+0.74*(1-u)];
  },true);

  // Domed clear lens and the dark moulded retaining gasket.
  surface('Lens'+label,'optic',0xbfd9f4,48,8,(u,v)=>{
    const a=tau*u,r=0.137*v;
    return [side*0.668+r*cos(a),0.979+r*sin(a),-2.33+0.01*v*v];
  },false,'u');
  surface('Seal'+label,'rubber',0x171a20,64,8,(u,v)=>{
    const a=tau*u,b=tau*v,r=0.143+0.006*cos(b);
    return [side*0.668+r*cos(a),0.979+r*sin(a),-2.303+0.018*sin(b)];
  },false,'uv');
}

// GLTFExporter only uses readAsArrayBuffer for textureless binary exports.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};
const bytes = new Uint8Array(await new GLTFExporter().parseAsync(model,{binary:true}));
await writeFile(new URL('../assets/tank-parts.glb',import.meta.url),bytes);
console.log('tank-parts.glb',bytes.length,createHash('sha256').update(bytes).digest('hex'));
