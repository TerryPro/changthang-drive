// 与车声共用音频上下文和总线；水声、风和雨声分别淡入，近水草甸偶尔有短促鸟鸣。
export function createAmbience(ctx, master, node, chain, loop, white, brown, drops, to) {
  const water = loop(white,'bandpass',930,0.72);
  const surf = loop(brown,'lowpass',255,0.42);
  const shower = loop(white,'highpass',2900,0.5);
  const patter = loop(drops,'bandpass',2530,0.73);
  const ridge = loop(brown,'bandpass',650,2.5);
  let nextCall = 0, nextMix = 0;

  function chirp() {
    const t = ctx.currentTime;
    const pan = node('createStereoPanner',{pan:Math.random()*1.6-0.8});
    pan.connect(master);
    for(let i=0;i<3;i++) {
      const start = t+i*0.155;
      const tone = node('createOscillator',{type:'sine'});
      const env = node('createGain',{gain:0});
      chain(tone,env,pan);
      const hz = 2850+Math.random()*1050;
      tone.frequency.setValueAtTime(hz*0.7,start);
      tone.frequency.exponentialRampToValueAtTime(hz,start+0.034);
      tone.frequency.exponentialRampToValueAtTime(hz*0.56,start+0.118);
      env.gain.setValueAtTime(0,start);
      env.gain.linearRampToValueAtTime(0.017,start+0.018);
      env.gain.exponentialRampToValueAtTime(0.0001,start+0.116);
      tone.onended = () => { tone.disconnect(); env.disconnect(); if(i===2) pan.disconnect(); };
      tone.start(start);
      tone.stop(start+0.12);
    }
  }
  return (clock, s, speed, sky, night, paved,field) => {
    if (clock < nextMix) return;
    nextMix = clock + 0.09;
    const section = (a,b) => Math.max(0,Math.min(1,(s-a+130)/130,(b-s+130)/130));
    const wetland = field?.shore??(paved ? section(4800,7000) : section(0,2350)+section(7280,13650));
    const grass = field?.grass??(section(2500,4590)+section(11800,13800));
    const rain = sky?.rain ?? 0;
    const snowy = sky?.snow ?? 0;
    const swell = 0.72 + 0.24*Math.sin(clock*1.47) + 0.04*Math.cos(clock*3.76);
    const breeze = 0.65+0.21*Math.sin(clock*0.67)+0.14*Math.sin(clock*1.68);
    to(water.g.gain,wetland*0.122*swell,0.35);
    to(water.f.frequency,650+swell*500,0.25);
    to(surf.g.gain,wetland*(.125*swell+.067*Math.max(0,Math.sin(2.6*clock))),0.4);
    to(shower.g.gain,rain*0.033,0.16);
    to(patter.g.gain,rain*0.32,0.16);
    to(ridge.g.gain,((field?.ridge??section(14300,20000))*.20 + snowy*0.14)*breeze,0.38);
    to(ridge.f.frequency,425+breeze*380,0.29);
    if (!night && !rain && !snowy && speed<17 && grass+wetland>0.7 && ctx.currentTime>nextCall) {
      nextCall = ctx.currentTime + 7 + Math.random()*11;
      chirp();
    }
  };
}
