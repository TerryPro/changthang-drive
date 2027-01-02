// Road cross sections for the survey layouts. Distances in metres. Car
// springs and road vertices call the same sampler. The shoulders and the
// longitudinal precipitation mask are also used by the fragment shader.
export const rutAxis=s=>.91+.071*Math.sin(.084*s)+.034*Math.sin(.233*s);
export const rutWander=s=>.11*Math.sin(.062*s)+.054*Math.sin(.097*s);
export const rutDistance=(s,d)=>Math.abs(Math.abs(d-rutWander(s))-rutAxis(s));
const clamp=v=>Math.min(1,Math.max(0,v));
export function wetTrack(s,d,dampness){
  const r=rutDistance(s,d);
  const pools=clamp((Math.sin(.208*s)+.7*Math.sin(.57*s)-.06)*.95);
  return dampness*pools*Math.exp(-r*r/.089);
}

export function profileOffset(id,s,d){
  if(id==='wild'){
    const r=rutDistance(s,d);
    const hollow=(.058+.022*Math.sin(.167*s)+.014*Math.sin(.063*s));
    return -hollow*Math.exp(-r*r/.092)+.017*Math.exp(-d*d/.225)
      +.013*Math.sin(.91*s+3*d)+.007*Math.sin(1.57*s-d);
  }
  return 0;
}
export function frostSwell(s,d){
  // Long, rounded deformations and a shallow wheel depression. No steps.
  const band=.58+.22*Math.sin(.014*s)+.19*Math.sin(.041*s+.3);
  const heave=.031*Math.sin(.39*s+.13*d)+.01*Math.sin(.93*s-.38*d);
  return band*heave;
}

export const rutGLSL=`
    float rAxis=.91+.071*sin(.084*s)+.034*sin(.233*s);
    float rShift=.11*sin(.062*s)+.054*sin(.097*s);
    float wheelGap=abs(abs(lat-rShift)-rAxis);
    float channel=exp(-wheelGap*wheelGap/.089);
    float ridge=exp(-lat*lat/.225);
    float pools=clamp((sin(.208*s)+.7*sin(.57*s)-.06)*.95,0.,1.);
`;
