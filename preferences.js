export const options = {
  car: { label: '车辆', values: { expedition: '经典探险车', tank300: '坦克 300' } },
  weather: { label: '天气', values: { clear: '晴天', cloud: '阴天', rain: '降雨', snow: '飘雪', fog: '浓雾', dynamic:'动态',regional:'分区',storm:'雷雨',blizzard:'暴雪',hail:'冰雹',dust:'沙尘' } },
  lights: { label: '车灯', values: { auto: '自动', low: '近光', high: '远光', fog: '雾灯', off: '关闭' } },
  wipers: { label: '雨刷', values: { auto: '自动', slow: '慢速', fast: '快速', off: '关闭' } },
  time: { label: '时间', values: { auto: '自动', dawn: '清晨', day: '白天', dusk: '黄昏', night: '夜晚', cycle:'循环' } },
  life:{label:'沿途',values:{active:'交通与动物',ambient:'背景车流',quiet:'安静观景'}},
  optics:{label:'影调',values:{film:'电影光影',native:'轻量'}},
  resolution:{label:'分辨率',values:{auto:'自适应',fixed:'固定'}},
  paint:{label:'车漆',values:{orange:'熔岩橙',white:'雪白',black:'曜黑',grey:'岩灰'}},
  quality: { label: '画质', values: { low: '低', medium: '中', high: '高', ultra: '极致' } },
  alignment: { label:'线路', values:{ scenic:'精华驾驶', original:'原长驾驶', highlights:'V5 风景线', classic:'经典原创', geo:'地理改编' } },
  stops: { label:'观景', values:{ slow:'自动减速', park:'停留 12 秒', off:'不停留' } },
  guide: { label:'导览', values:{ off:'关闭', text:'字幕', voice:'语音与字幕' } },
  windows: { label:'车窗', values:{ closed:'关闭', open:'降下' } },
  motion: { label: '体感', values: { normal:'标准', mild:'轻微', off:'关闭' } },
};

export const mobile=typeof __MOBILE__!=='undefined' && __MOBILE__;
if(mobile)Object.assign(options,{
  steering:{label:'转向方式',values:{wheel:'虚拟方向盘',tilt:'重力感应',buttons:'方向按键'}},
  haptics:{label:'路感振动',values:{on:'开启',off:'关闭'}},
  limit:{label:'目标帧率',values:{balanced:'30 FPS',fast:'60 FPS'}},
  showFPS:{label:'性能显示',values:{off:'关闭',on:'帧率与分辨率'}},
});
export const localTank=typeof __LOCAL_TANK__!=='undefined' && __LOCAL_TANK__;
if(localTank)options.car.values.tank300='坦克 300 · 写实版';

export function defaultOption(key,lineup){
  if(key==='life'&&['classic','geo'].includes(lineup))return 'ambient';
  if(key==='car'&&localTank)return 'tank300';
  if(mobile&&key==='optics')return 'native';
  if(key==='quality')return 'high';
  return Object.keys(options[key].values)[0];
}

export function journalKey(testing){
  return testing?'changthang.test':localTank?'changthang.local.v1':'changthang.journey.v1';
}

export function journalSlot(id,alignment){
  if(alignment==='scenic'||alignment==='original')return id+'-v6-'+alignment;
  return alignment==='geo'?id+'-geo':id;
}

export function readJournal(key){
  try{
    const data=JSON.parse(localStorage.getItem(key));
    if(data&&typeof data==='object'&&!Array.isArray(data))return data;
  }catch{ /* Play without persistent storage. */ }
  return {};
}

let choices;
export function setDeparture(params){choices=new URLSearchParams(params)}
export function departureQuery(){return choices??new URLSearchParams(globalThis.location?.search)}
