import {highlights} from './highlights.js';
import {route, stages, stageAt} from './route.js';

const notes={
  ...Object.fromEntries(highlights.map(row=>[row[0],row[6].split("|")])),
  lake:[
    '向右望去，浅色的湖滩慢慢过渡到深蓝的湖心。近岸是最适合看倒影的一段。',
    '草甸铺开了。留意远离路面的牦牛和藏野驴，缓缓通过这片牧场。',
    '红褐色的岩层露出地表，碎石开始敲打底盘，路面的车辙也更深了。',
    '道路贴着湖岸下行。穿过前面的弯道，湖面会再次展开。',
    '盐滩在阳光下泛白，低洼的湖湾留下了浅浅的水纹。',
    '前面进入季节性湿地。留意泥泞的车辙和路面上的积水。',
    '深色的碎石逐渐盖过草地。山脊背光的一侧，能看到冷色的岩壁。',
    '这里是最后一段雪路。回望身后的弯道，可以看到来时的路。'
  ],
  tanggula:[
    '沿着青藏公路向唐古拉方向行驶。注意对向的货车，右侧路肩也可能有骑行者。',
    '公路穿过开阔的金色荒原。远方的云影正越过山坡。',
    '进入河谷，路基渐渐抬高。留意远处高架桥上的列车。',
    '红色的岩壁夹住公路，阳光和阴影会随着弯道交替出现。',
    '高寒路段的冻胀会让路面出现起伏。注意沥青上的接缝与补丁。',
    '草甸重新出现在路旁，养护站是这条长路上难得的灯火。',
    '冰碛石散落在路肩，植被变得稀疏，前方正在接近雪岭。',
    '最后一段通往唐古拉山口。风雪会让道路和天际线融为一体。'
  ],
  glacier:[
    '欢迎来到冰湖山谷。顺着路的方向，看看雪峰间深深的沟壑。',
    '峡谷渐宽，山间草甸上有时会出现奔跑的藏羚羊。',
    '冰蓝色的湖面就在附近。山峰的倒影随着风吹过水面而破碎。',
    '道路转入青灰色石峡，陡峭的岩壁将视野收窄。',
    '进入风雪台地。路肩的积雪向内延伸，轮迹会更加清晰。',
    '留意两侧的针叶林。傍晚，树梢最先接住最后一束阳光。',
    '前方是蓝冰长廊。冰壁下的弯道接连出现，光线也变得更冷。',
    '这里是最后一段山路，薄雪覆盖了岩坡。可以停下，拍一张山谷全景。'
  ],
};

export function createGuide(settings,state,test,tuning) {
  const caption=document.createElement('div');
  caption.id='caption';
  caption.setAttribute('role','status');
  document.body.append(caption);
  const speech=window.speechSynthesis;
  let previous=-1, mode, remaining=0, utterance;
  function cancel(){
    if(utterance)speech?.cancel();
    utterance=null;
  }
  function reset(){
    cancel();
    previous=-1; remaining=0;
    caption.hidden=true;
  }
  function update(dt,s,paused) {
    const i=stageAt(s);
    if(paused || state.finished || state.muted || settings.guide!=='voice')cancel();
    if(!paused && !state.finished && settings.guide!=='off' && (previous!==i || mode!==settings.guide)){
      previous=i; mode=settings.guide;
      const text=route.path
        ? (route.id==='namco'?['从谷地出发。沿公路向北，山口还在前方。','前方连续回头弯，弯心之前先把速度慢下来。','道路继续上升。抬头看看坡顶的山脊线。','翻过那根拉山口，下坡要注意连续急弯。','公路逐渐下到纳木湖镇一带。','高原草场在道路两侧展开。','沿湖盆行驶，水面与路面的距离还会变化。','前方路线转向，留意侧窗外的湖湾。','公路逐渐靠近湖岸，这段旅程即将抵达终点。'][i]:
          '进入'+stages[i].name+'。距终点还有约'+((route.total-route.distanceAt(s))/1000).toFixed(1)+'公里。')
        : notes[route.id][i];
      caption.textContent=stages[i].name+'　'+text;
      remaining=11;
      if(!test && !state.muted && mode==='voice' && speech){
        const voice=speech.getVoices().find(v=>v.localService && /^zh[-_](CN|Hans)/i.test(v.lang));
        if(voice){
          cancel();
          utterance=new SpeechSynthesisUtterance(text);
          utterance.volume=tuning.voice??1;utterance.lang=voice.lang; utterance.voice=voice; utterance.rate=.96;
          speech.speak(utterance);
        }
      }
    }
    if(settings.guide==='off' && previous!==-1)reset();
    if(!paused)remaining-=dt;
    caption.hidden=paused || state.hidden || state.finished || remaining<=0;
  }
  reset();
  window.addEventListener('pagehide',cancel);
  return {reset,update};
}
