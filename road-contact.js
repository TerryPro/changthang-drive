// One deterministic road-repair layout, in station/lateral metres. Keep the
// integer seed arithmetic exactly representable by WebGL floats at 60 km.
export function tireProfile(s,lat,w,paved){
  const a=Math.abs(lat);
  const block=Math.floor(s/47),n=((block*37+17)%97+97)%97;
  const x=s-block*47-9-(n%21)-lat*.24;
  const y=lat-(n%2?1:-1)*(.95+(n%11)*.16);
  const limit=1.3+(n%7)*.39;
  const smooth=v=>{const t=Math.min(1,Math.max(0,v));return t*t*(3-2*t)};
  const patch=paved&&n<46?smooth((.93-Math.abs(y))/.13)*smooth((limit-Math.abs(x))/.14):0;
  const joint=paved&&a<3.68&&n>=62?Math.max(0,1-Math.abs(x)*5.6):0;
  const gravel=w.gravel*(1-w.snow);
  const ripple=Math.sin(s*4.1+lat*1.7)*.62+Math.sin(s*8.3-lat*2.3)*.38;
  const rut=paved?Math.max(0,1-Math.abs(Math.abs(a-1.74)-.79)*2.6):0;
  w.repair=patch;
  w.impact=Math.max(joint,.65*Math.abs(patch-(w.lastRepair??patch)));
  w.lastRepair=patch;
  w.bed=(.009*patch-.012*joint-.0035*rut+.016*ripple*gravel)*(1-.66*w.snow);
  w.gravel=Math.min(1,w.gravel+.08*patch*(1-w.snow));
}

// Same seam and repair positions as the physical tyre contact patches.
export const repairGLSL=`
    float block=floor(s/47.);
    float seed=mod(block*37.+17.,97.);
    float along=s-block*47.-9.-mod(seed,21.)-lat*.24;
    float across=lat-(mod(seed,2.)>.5?1.:-1.)*(.95+mod(seed,11.)*.16);
    float sizeZ=1.3+mod(seed,7.)*.39;
    float wobble=.08*(n5-.5)+.16*(n4-.5);
    float cut=max(abs(across)-.88,abs(along)-sizeZ)+wobble;
    float inset=(1.-smoothstep(-.08-aa,.03+aa,cut))*(1.-step(46.,seed));
    float fracture=abs(along+.25*(n4-.5)+.13*(n5-.5)+.045*sin(11.*lat));
    float fissure=(1.-smoothstep(.008,.027+aa,fracture))*step(62.,seed);
    float bead=(1.-smoothstep(.009,.03+aa,abs(cut)))*(1.-step(46.,seed));
    float close=1.-smoothstep(10.,77.,dist);
    float scar=(.64*fissure+.55*bead)*close*min(1.,.034/aa);
    tar=mix(tar,vec3(.043,.05,.055)*(.76+.32*grit+.26*n5),inset*(1.-.6*center));
    tar*=1.-scar;
    tar*=1.-.12*wear*wet;
    bump+=vec2(across,along)*(.025*inset+.035*scar);
`;
