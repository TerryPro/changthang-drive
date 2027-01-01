// 游戏调校值，并非厂商标定。速度 m/s，转速 rpm，轮上力 N，油量 L。
export const modes = {
  road:  {name:'标准',split:0.38, response:1,    shift:0,    ratio:1, limit:31.2},
  sport: {name:'运动',split:0.32, response:0.76, shift:520,  ratio:1, limit:31.2},
  snow:  {name:'雪地',split:0.5,  response:1.42, shift:-330, ratio:1, limit:24},
  mud:   {name:'泥地',split:0.5,  response:0.9,  shift:380,  ratio:1, limit:19},
  sand:  {name:'沙地',split:0.46, response:0.81, shift:720,  ratio:1, limit:23},
  low:   {name:'低速四驱',split:0.5,response:1.2,shift:300,ratio:2.48,limit:9},
};
const ratios = [4.71,3.14,2.11,1.67,1.29,1,0.84,0.67];
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
export function createPowertrain() {
  const wheels=Array.from({length:4},()=>({load:0,grip:1,slip:0,drag:0,water:0,gravel:0,mud:0,snow:0}));
  const p={wheels,mode:'road',descent:false,holding:false,assisting:false,locked:false,creep:false,
    altitude:0,ax:0,ay:0,slip:0,yaw:0,shock:0,grade:0,liters:0,torque:0,
    tune:{steering:1,damping:1,brakes:1},coupled:0,coast:0,transmitted:0,shiftWait:0,
    reset(){Object.assign(p,{ax:0,ay:0,slip:0,yaw:0,shock:0,grade:0,creep:false,holding:false,
      assisting:false,coupled:0,shiftWait:0,torque:0,liters:0});for(const w of wheels)w.slip=0;},
    // Axle load transfer, traction limits and drag are resolved before adding yaw.
    resolve(dt,v,pedal,braking,grade,altitude,engine,acceleration,grip,hand) {
      const m=modes[p.mode], speed=Math.abs(v), mass=2200;
      const reverse=pedal<0 || v<-.3;
      const rpmPerRatio=speed*60/(2*Math.PI*.37)*4.16*m.ratio;
      const demand=Math.abs(pedal)**m.response;
      const active=engine.phase==='running'&&!p.locked;
      p.altitude=altitude;
      p.grade=grade;
      p.shiftWait=Math.max(0,p.shiftWait-dt);
      const up=1820+1800*demand+m.shift+Math.max(0,grade)*3800;
      const prev=engine.gear;
      if(reverse||speed<.35)engine.gear=0;
      else if(!p.shiftWait && active){
        const rpm=rpmPerRatio*ratios[prev];
        if(prev && rpmPerRatio*ratios[prev-1]<up-270 &&
          (rpm<1190+Math.max(grade,0)*2900 || demand>.72 && rpm<2550))engine.gear--;
        else if(prev<7 && rpm>up)engine.gear++;
        if(prev!==engine.gear){engine.shift=.21;p.shiftWait=.48;}
      }
      const ratio=(reverse?3.3:ratios[engine.gear])*m.ratio;
      p.coupled=clamp(Math.max(850+1300*demand*(1-clamp(speed/7,0,1)),rpmPerRatio*ratio/m.ratio),850,5450);
      const rpm=p.coupled;
      const curve=clamp(.72+.28*(rpm-850)/950,.70,1)-.24*clamp((rpm-3700)/1700,0,1);
      const air=1-clamp(altitude-2000,0,4000)*.000043;
      const clutch=1-.47*Math.sin(Math.PI*clamp(engine.shift/.21,0,1));
      p.torque=active?394*curve*air*demand*clutch:0;
      const converter=1+.26*clamp(1-speed/6,0,1);
      const force=p.torque*ratio*4.16*.91/.37*converter*acceleration/8.65;
      const front=clamp(.53-.024*p.ax,.32,.77),left=clamp(.5-.035*p.ay,.22,.78);
      let output=0,mu=0,yaw=0,drag=0,slip=0,unused=0,reserve=0;
      p.diffActive=!!p.tune.diff && speed<10;
      for(let i=0;i<4;i++){
        const w=wheels[i],right=i%2;
        w.load=(i<2?front:1-front)*(right?1-left:left);
        const loose=w.gravel*(p.mode==='sand'?.1:.23);
        w.grip=clamp(grip*(1-loose-w.mud*(p.mode==='mud'?.14:.35)-w.water*.32-
          w.snow*(p.mode==='snow'?.08:.24)),.23,1);
        const push=force*(i<2?m.split:1-m.split)*.5;
        const capacity=mass*9.81*w.load*w.grip;
        w.slip=clamp((push-capacity)/Math.max(1,capacity),0,1);
        const drive=Math.min(capacity,push)*Math.sign(pedal);
        w.force=Math.abs(drive);w.reserve=Math.max(0,capacity-push);
        unused+=Math.max(0,push-capacity);reserve+=w.reserve;
        w.drag=speed*(.038*w.gravel+.102*w.mud+.032*w.snow+w.water*(.2+.004*speed));
        const resistance=w.drag*mass*.25+(braking?w.grip*mass*1.95:0);
        yaw+=(right?-1:1)*(drive-Math.sign(v)*resistance);
        output+=drive;mu+=w.load*w.grip;drag+=w.drag*.25;slip+=w.slip*.25;
      }
      if(p.diffActive && reserve>0 && unused>0){
        const reassign=Math.min(unused,reserve);
        for(const w of wheels)w.force+=reassign*w.reserve/reserve;
        output+=Math.sign(pedal)*reassign;
      }
      p.transmitted=output/mass;
      p.slip=slip;
      p.yaw=clamp(yaw/13400,-.085,.085);
      p.coast=drag+(active && demand<.02 && speed>1.6 && !braking ? .12*ratio*(rpm/2100):0);
      p.assisting=p.descent && grade<-.018 && v>2.22 && demand<.05 && !hand && active;
      p.liters=active?dt*(.82+rpm*p.torque/9550*.32)/3600:0;
      return mu;
    }
  };
  return p;
}
