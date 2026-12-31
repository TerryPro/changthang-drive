import * as T from 'three';

// Right-hand pattern, in millimetres about the centre of the rim section.
// +X is radially outwards, +Y along the rim and +Z towards the driver.
const V = T.Vector3, tau = 2*Math.PI;
const X = new V(1,0,0), Y = new V(0,1,0), Z = new V(0,0,1);
const smooth = (a,b,t)=>T.MathUtils.smoothstep(t,a,b);
const tan=0xa15c35, seam=0x532d1c, leather=0x312a27, thread=0xeab779;

// Loft elliptical sections along the palm, individual digits and clothing.
// All pieces in a pattern share one indexed geometry and vertex colours.
function pattern() {
  const position=[], colour=[], index=[], uv=[];
  function ring(sections,shade,axis=Y,n=16,fold=null) {
    const rows=sections.map(([x,y,z])=>new V(x,y,z));
    const u=new V(),v=new V(),dir=new V(),p=new V(),tint=new T.Color();
    const start=position.length/3;
    for(let j=0;j<rows.length;j++) {
      const center=rows[j], [,,,w,h=w,c=shade]=sections[j];
      if(axis) {
        dir.subVectors(rows[Math.min(j+1,rows.length-1)],rows[Math.max(0,j-1)]).normalize();
        u.crossVectors(axis,dir).normalize();
        v.crossVectors(dir,u);
      } else { u.copy(X); v.copy(Y); }
      for(let i=0;i<n;i++) {
        const a=tau*i/n;
        const k=fold?fold(j,a):1;
        p.copy(center).addScaledVector(u,w*Math.cos(a)*k).addScaledVector(v,h*Math.sin(a)*k);
        position.push(p.x,p.y,p.z);
        uv.push((p.x+0.45*p.z)/48,(p.y+0.73*p.z)/48);
        tint.setHex(c).multiplyScalar(1+(k-1)*2);
        colour.push(tint.r,tint.g,tint.b);
        if(j>0) {
          const a=start+(j-1)*n+i,b=start+(j-1)*n+(i+1)%n;
          index.push(a,b,a+n,b,b+n,a+n);
        }
      }
    }
    const end=start+(rows.length-1)*n;
    for(let i=1;i<n-1;i++)index.push(start,start+i+1,start+i,end,end+i,end+i+1);
  }
  function bead(x,y,z,w,h,d,c) {
    ring([[-1,0.04],[-0.72,0.69],[0,1],[0.72,0.69],[1,0.04]]
      .map(([t,r])=>[x,y,z+t*d,w*r,h*r]),c,null,10);
  }
  function build(){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(position,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(colour,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    geo.scale(0.001,0.001,0.001);
    return geo;
  }
  return {ring,bead,build};
}

function glove() {
  const {ring,bead,build}=pattern();
  // Curved metacarpals taper to a wrist. The wheel sits in the hollow
  // between the four folded fingers and the opposed thumb.
  const palm=[[34,0,-6,5,35,seam],[35,0,3,10,42],[33,0,16,15,46],
    [26,-1,27,22,47],[17,-5,38,29,46],[14,-14,49,32,43],
    [16,-26,60,33,40],[17,-40,71,32,36],[18,-49,82,30,30,leather],
    [18,-55,91,25,24,leather]];
  const folds=(j,a)=>1+0.024*Math.sin(5*a+j*0.8);
  ring(palm,tan,null,48,folds);
  // Fingers progress from index to little finger. Shorten the little
  // finger, bring the tips inwards, and wrap the joints behind the rim.
  for(let i=0;i<4;i++){
    const y=[33,10,-12,-32][i], t=[11.7,11.7,10.9,9.6][i];
    const bend=y*y/356, length=[1,1,0.94,0.8][i];
    const finger=[
      [28,32,1.1],[35,24,1.16],[39,14,1.08],[39,4,1],
      [37,0,0.92],[37,-2,1],[33,-13,1],[28,-21,0.95],
      [21,-26,0.88],[17,-28,0.93],[6,-31,0.89],[-6,-30,0.85],
      [-15,-26,0.80],[-22,-19,0.8],[-24,-11,0.68],[-24,-7,0.34]
    ];
    ring(finger.map(([x,z,r],j)=>[39+(x-39)*length-bend,y*(1-j*0.004),z,t*r,t*r,
      j>8?leather:j===4?seam:j<2?0xa56337:tan]),tan);
    for(let j=0;j<4;j++)bead(40-bend-j*1.65,y,24+j*2.2,1.1,0.86,0.68,seam);
  }
  ring([[1,-25,57,14,16],[-5,-12,49,17,18],[-11,0,42,16,17],
    [-17,11,36,15,16],[-19,20,31,14,15],[-20,23,29,13,14,0x844226],
    [-20,26,27,13,14],[-19,34,24,13,13],[-17,41,20,12,12],
    [-14,46,16,9,10],[-12,48,14,5,6],[-11,49,13,1,2]],0xb36b3f,X,24);
  // Piped seams along the thumb and the back of the glove.
  ring([[-11,-10,64,0.75],[-16,2,56,0.8],[-22,14,49,0.85],
    [-24,25,42,0.8],[-23,35,36,0.7],[-21,44,30,0.6]],seam,X,7);
  // Map the dorsal seams and perforations to the curved leather surface.
  function surface(j,a) {
    const [x,y,z,w,h]=palm[j], k=folds(j,a);
    return new V(x+w*Math.cos(a)*k,y+h*Math.sin(a)*k,z);
  }
  for(const a of [0.85,1.34,1.83,2.32]){
    const line=[2,3,4,5,6,7].map(j=>surface(j,a));
    ring(line.map(p=>[...p.toArray(),0.87]),seam,X,7);
    for(let j=0;j<line.length-1;j++){
      for(let k=0;k<3;k++){
        const p=line[j].clone().lerp(line[j+1],k/3);
        bead(p.x,p.y+0.6,p.z,0.48,0.53,1.05,thread);
      }
    }
  }
  for(let i=0;i<3;i++){
    for(let j=3;j<6;j++){
      for(let k=0;k<3;k++){
        const a=0.85+0.49*i+(k===1?0.17:0.29);
        const p=surface(j,a).lerp(surface(j+1,a),k/3);
        bead(p.x,p.y,p.z,1,1.15,1.15,seam);
      }
    }
  }
  // Reinforced wrist facing with a contrasting row of saddle stitches.
  ring([[17,-38,69,31,36],[18,-41,72,34,37],[18,-43,76,34,36],
    [18,-47,83,33,34],[18,-54,94,31,29]],leather,null,32);
  for(let i=0;i<22;i++){
    const a=tau*i/22;
    bead(18+34*Math.cos(a),-43+36*Math.sin(a),76,0.85,0.85,1.6,thread);
  }
  return build();
}

function sleeve(){
  const {ring,build}=pattern();
  // Ribbed cuff, binding and folds of a lined outdoor jacket.
  const cuff=[];
  for(let i=0;i<10;i++)cuff.push([0,0,i*3,34+i*0.4,32+i*0.35,i===0?0x141719:0x3c4146]);
  ring(cuff,0x32353a,null,64,(_,a)=>1+0.03*Math.cos(32*a));
  ring([[0,0,22,38,36],[0,0,24,43,40],[0,0,28,44,41],[0,0,30,43,40],
    [0,0,32,43,40,0x1b2023],[0,0,38,45,43],[0,0,41,43,41]],0x303739,null,32);
  const jacket=[[36,39],[44,52],[51,55],[58,51],[68,57],[76,53],
    [90,58],[110,61],[121,58],[136,62],[164,61],[205,65],[248,69],[298,65]];
  ring(jacket.map(([z,r])=>[0,0,z,r*0.94,r*0.9]),0x39464b,null,40,
    (j,a)=>1+0.063*Math.sin(5*a+j*0.75)+0.057*Math.sin(3*a-j*0.9));
  return build();
}

let patterns;
function resources() {
  if(patterns)return patterns;
  const noise=new Uint8Array(128*128);
  let seed=1823;
  for(let i=0;i<noise.length;i++){
    seed=Math.imul(1664525,seed)+1013904223|0;
    noise[i]=seed>>>24;
  }
  const grain=new T.DataTexture(noise,128,128,T.RedFormat);
  grain.wrapS=grain.wrapT=T.RepeatWrapping;
  grain.magFilter=T.LinearFilter;
  grain.minFilter=T.LinearMipmapLinearFilter;
  grain.generateMipmaps=true;
  grain.needsUpdate=true;
  const mat=new T.MeshStandardMaterial({vertexColors:true,roughness:0.59,bumpMap:grain,bumpScale:0.00052});
  return patterns={hand:glove(),arm:sleeve(),mat};
}

// The wheel and the driver are siblings. Only the grip rotates about
// the column, while each forearm points back to its own elbow.
export function createDriver(column,radius,depth,restAngle) {
  const {hand,arm,mat}=resources();
  const driver=new T.Group();
  driver.name='driverHands';
  driver.visible=false;
  column.add(driver);
  const arms=[-1,1].map(side=>{
    const suffix=side<0?'L':'R';
    const grip=new T.Mesh(hand,mat);
    grip.name='glove.'+suffix;
    grip.scale.x=side;
    const sleeve=new T.Mesh(arm,mat);
    sleeve.name='sleeve.'+suffix;
    driver.add(grip,sleeve);
    const elbow=new V(side*0.269,-0.34,0.245);
    const wrist=new V(side*0.018,-0.049,0.078);
    const aim=new V();
    return angle=>{
      // Push-pull steering. Release and regrip one side at a time at
      // large lock, including on the way back to straight ahead.
      const a=Math.abs(angle);
      const upper=side*angle>0;
      const shift=upper?smooth(0.56,1.32,a):smooth(1.24,2.13,a);
      const slide=shift*(upper?1.6:1.51);
      const theta=side*restAngle+angle-Math.sign(angle)*slide;
      grip.rotation.z=theta;
      grip.position.set(side*radius*Math.cos(theta),side*radius*Math.sin(theta),
        depth+0.012*Math.sin(shift*Math.PI));
      sleeve.position.copy(wrist).applyQuaternion(grip.quaternion).add(grip.position);
      aim.subVectors(elbow,sleeve.position).normalize();
      sleeve.quaternion.setFromUnitVectors(Z,aim);
    };
  });
  let previous;
  function pose(angle){
    if(angle===previous)return;
    for(const pose of arms)pose(angle);
    previous=angle;
  }
  return {model:driver,pose};
}
