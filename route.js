import { expedition } from './expedition.js';
import scenic from './data/highlights.json' with { type: 'json' };
import {highlights,featureNames} from './highlights.js';
import roads from './data/roads.json' with { type: 'json' };
import { preference, initialRoute } from './journal.js';

// 路线中心线。s = -世界z（米），起点 s=0 在世界 x=0，朝 -Z 前进，x 正方向为右。
// roadX / roadY 均为三次样条（C2；仅 s=0 处为 C1），任意 s 可采样，超出节点范围后保持水平直线。

// [s, 值]。s=0 处两侧斜率单独指定，保证起点方向。
const X_BACK = [
  [-2000, 0], [-1720, -14], [-1450, 11], [-1210, -6], [-930, 24], [-660, -18],
  [-430, 9], [-250, -12], [-110, -5], [0, 0],
];

const X_AHEAD = [
  [0, 0], [35, 6], [70, 14], [106, 16.5],      // 首个右弯
  [232, -19],                                  // 左弯
  [418, 29], [548, 8],                         // 大右弯 + 短回摆
  [790, -41],                                  // 长左弯
  [1040, 17], [1150, 15],
  [1345, 43],                                  // 右侧高速弯
  [1600, -28], [1740, -27], [1885, -35],       // 左侧长复合弯
  [2085, 20], [2250, -9], [2400, 3],           // 收窄进山口
  // 草甸长弯，顺着河谷向西
  [2590, 17], [2850, -21], [3120, 26], [3390, 94], [3720, 32], [3960, -46],
  [4230, -34], [4460, -78], [4800, 19], [4970, 48],
  // 进峡谷，短弯与窄口
  [5160, -25], [5270, 5], [5430, 72], [5600, 15], [5720, -6], [5850, 43],
  [5990, 7], [6170, -64], [6330, -28], [6480, 45], [6600, 21], [6730, -55],
  [6870, -19], [7040, 57], [7250, 28],
  // 崖畔下坡，绕到湖东岸
  [7500, -62], [7700, -25], [7860, 55], [8090, 8], [8320, -42],
  [8570, 18], [8850, 39], [9090, -28], [9340, -6], [9630, 85],
  // 双湖之间的长堤和盐滩
  [9980, 64], [10300, 4], [10650, -18], [10950, 21], [11200, 5], [11440, -66],
  [11610, -45], [11880, 53], [12140, 20],
  // 浅滩及弯曲河道
  [12320, -33], [12550, -12], [12720, 59], [12940, 19], [13120, -64],
  [13300, -34], [13480, 32], [13760, 6], [14020, -74], [14180, -25],
  // 深色岩岭，沿山脊折返
  [14330, 60], [14450, 24], [14590, -57], [14760, -12], [14910, 70],
  [15010, 39], [15160, -40], [15340, -4], [15520, 75], [15690, 33],
  [15820, -45], [15940, -22], [16140, 82], [16260, 61], [16440, -32],
  // 雪线上的长坡与终点平台
  [16620, 4], [16830, 79], [17020, 33], [17230, -47], [17400, -3],
  [17620, 94], [17780, 55], [17960, -32], [18140, 12], [18330, 87],
  [18530, 31], [18750, -56], [18900, -18], [19120, 28], [19400, -42],
  [19800, 52], [20200, 12], [20800, -46],
];

const Y_BACK = [
  [-2000, 18], [-1600, 27], [-1200, 14], [-800, 25], [-450, 17], [-160, 24], [0, 21],
];

const Y_AHEAD = [
  [0, 21], [70, 16.4], [150, 10.8], [230, 6.2], [305, 4.1],   // 下坡到湖畔
  [430, 5.3], [570, 10.6], [715, 6.8], [860, 3.7],
  [1020, 10.9], [1140, 15.2], [1300, 9.2], [1455, 4.2],
  [1575, 6.4], [1720, 12.6], [1855, 9.1], [1975, 6.0],
  [2130, 11.5], [2275, 20.2], [2400, 25], [2480, 25.9],       // 山口
  [2660, 20], [2900, 9], [3200, 14], [3500, 5], [3850, 16], [4200, 7],
  [4600, 15], [4860, 11], [5180, 34], [5490, 50], [5730, 39],
  [6050, 59], [6320, 73], [6610, 52], [6910, 44], [7100, 56], [7320, 53],
  [7630, 29], [7980, 15], [8190, 24], [8510, 8], [8870, 4], [9190, 12],
  [9540, 5], [9870, 2.8], [10280, 4.5], [10630, 2.1], [11060, 3.6],
  [11400, 7], [11740, 3.6], [12060, 11], [12350, 4.4], [12600, 6],
  [12810, 1.3], [12880, 0.28], [12960, 1.6], [13250, 13], [13500, 6],
  [13850, 19], [14150, 39], [14440, 55], [14720, 43], [15020, 65],
  [15340, 80], [15620, 61], [15930, 74], [16200, 96], [16510, 87],
  [16840, 110], [17120, 127], [17310, 121], [17630, 143], [17930, 161],
  [18180, 153], [18560, 179], [18860, 190], [19100, 193], [19400, 184],
  [19700, 171], [20200, 200], [20800, 224],
];

const START_SLOPE_Y = -0.062;

// 夹持三次样条：给定两端一阶导
function makeSpline(knots, slope0, slope1) {
  const n = knots.length;
  const s = knots.map((k) => k[0]);
  const v = knots.map((k) => k[1]);
  const h = [];
  for (let i = 0; i < n - 1; i++) h.push(s[i + 1] - s[i]);

  const a = new Array(n).fill(0), b = new Array(n).fill(0);
  const c = new Array(n).fill(0), d = new Array(n).fill(0);
  b[0] = 2 * h[0]; c[0] = h[0];
  d[0] = 6 * ((v[1] - v[0]) / h[0] - slope0);
  for (let i = 1; i < n - 1; i++) {
    a[i] = h[i - 1]; b[i] = 2 * (h[i - 1] + h[i]); c[i] = h[i];
    d[i] = 6 * ((v[i + 1] - v[i]) / h[i] - (v[i] - v[i - 1]) / h[i - 1]);
  }
  a[n - 1] = h[n - 2]; b[n - 1] = 2 * h[n - 2];
  d[n - 1] = 6 * (slope1 - (v[n - 1] - v[n - 2]) / h[n - 2]);

  for (let i = 1; i < n; i++) {
    const m = a[i] / b[i - 1];
    b[i] -= m * c[i - 1];
    d[i] -= m * d[i - 1];
  }
  const M = new Array(n);
  M[n - 1] = d[n - 1] / b[n - 1];
  for (let i = n - 2; i >= 0; i--) M[i] = (d[i] - c[i] * M[i + 1]) / b[i];

  return (q) => {
    if (q <= s[0]) return v[0] + slope0 * (q - s[0]);
    if (q >= s[n - 1]) return v[n - 1] + slope1 * (q - s[n - 1]);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid] <= q) lo = mid; else hi = mid;
    }
    const H = h[lo], A = (s[hi] - q) / H, B = 1 - A;
    return A * v[lo] + B * v[hi] + ((A * A * A - A) * M[lo] + (B * B * B - B) * M[hi]) * (H * H) / 6;
  };
}

const xBack = makeSpline(X_BACK, 0, 0);
const xAhead = makeSpline(X_AHEAD, 0, 0);
const yBack = makeSpline(Y_BACK, 0, START_SLOPE_Y);
const yAhead = makeSpline(Y_AHEAD, START_SLOPE_Y, 0);

// G109 唐古拉北坡意象。按游戏里程设计，非实测轨迹。山口后保留一段下坡供远眺。
const passX = makeSpline([
  [-600, -28], [-250, 36], [-85, 4], [0, 0], [95, -4], [260, -46],
  [470, 16], [690, 74], [840, 36], [975, -21], [1100, 12],
  [1240, 56], [1390, 8], [1550, -62], [1730, -12],
  // 中段三处收紧的弯心，对应路肩黄黑导向板。
  [1850, 60], [1890, 71], [1945, 55], [2010, 18],
  [2145, -42], [2190, -55], [2240, -41], [2290, -12],
  [2380, 42], [2420, 53], [2465, 44], [2560, 28],
  [2720, -38], [3010, 4], [3490, 96], [3950, -34], [4430, -10], [4750, 61],
  [5100, 29], [5360, -52], [5740, 34], [6010, 2], [6320, -74], [6670, 18], [7050, 58],
  [7330, -31], [7490, -11], [7670, 69], [7880, 27], [8090, -68], [8310, -9],
  [8460, 56], [8620, 30], [8790, -54], [8980, 9], [9160, 78], [9510, 20],
  [10010, -98], [10570, 72], [10930, 32], [11450, -86], [11830, -4],
  [12260, 103], [12640, 8], [12910, -37], [13260, 47], [13620, -10], [13960, -82],
  [14220, 11], [14410, 74], [14660, -22], [14810, -64], [15090, 54], [15280, 21],
  [15450, -61], [15660, -9], [15830, 64], [16050, -18], [16240, -48], [16520, 76],
  [16750, 7], [16910, -49], [17130, 30], [17310, 68], [17510, -6], [17700, -74],
  [17930, 6], [18090, 44], [18320, -49], [18470, -31], [18700, 55], [19020, 4],
  [19400, 0], [19800, -45], [20100, 12], [20800, 40],
], 0, 0);
const passY = makeSpline([
  [-600, 70], [-200, 91], [-85, 86], [0, 86], [155, 83], [430, 95], [650, 99],
  [860, 93], [1100, 100], [1350, 88], [1560, 93], [1880, 82], [2160, 87], [2430, 76],
  [2940, 61], [3500, 58], [4100, 32], [4650, 25], [5050, 7], [5530, 5], [5810, 8],
  [6200, 4], [6510, 6], [6870, 5], [7140, 14], [7500, 33], [7860, 44],
  [8290, 27], [8490, 29], [9010, 50], [9380, 56], [9680, 69], [10050, 59],
  [10440, 77], [10860, 74], [11450, 87], [11800, 77], [12150, 81], [12630, 68],
  [13220, 90], [13680, 84], [14120, 106], [14740, 119], [15110, 139], [15450, 134],
  [15840, 154], [16290, 165], [16600, 156], [17120, 182], [17500, 192],
  [17830, 186], [18250, 207], [18580, 216], [18950, 230], [19100, 231],
  [19300, 231], [19500, 231], [19800, 222], [20700, 255],
], 0, 0);

// 虚构的冰川公路。谷底接近水面，过湖后爬升约 450 米。
const glacierX = makeSpline([
  [-600,-43],[-200,27],[0,0],[145,12],[375,91],[620,36],[870,-69],
  [1130,42],[1400,96],[1610,-15],[1840,-62],[2060,33],[2300,65],[2650,-32],
  [2920,-85],[3260,12],[3510,108],[3940,38],[4190,-76],[4530,-14],[4720,38],
  [5020,-37],[5310,22],[5700,66],[6120,-61],[6380,-27],[6690,81],[7010,21],
  [7280,-69],[7470,-16],[7680,73],[7880,-4],[8100,-93],[8390,29],[8560,81],
  [8750,21],[8970,-53],[9150,33],[9360,77],[9650,-42],[10090,-91],[10520,85],
  [10770,29],[11110,-69],[11420,33],[11770,91],[12100,13],[12440,-101],
  [12780,-54],[13310,96],[13790,-48],[14110,68],[14450,21],[14710,-87],
  [15010,34],[15240,83],[15530,-56],[15860,42],[16180,-76],[16440,32],
  [16650,73],[16880,-31],[17080,-87],[17340,44],[17540,92],[17780,-15],
  [18040,-75],[18350,62],[18600,21],[18890,-32],[19200,4],[19500,-64],[20500,80],
], 0, 0);
const glacierY = makeSpline([
  [-600,164],[0,128],[540,101],[960,108],[1410,73],[1740,79],[2430,45],
  [2880,62],[3540,29],[4040,43],[4740,9],[5350,6],[5780,10],[6300,5],
  [6900,7],[7350,35],[8070,95],[8650,108],[9320,167],[9650,155],
  [10300,209],[10850,201],[11550,242],[12360,201],[13080,184],[13650,209],
  [14230,265],[14900,301],[15400,298],[16100,339],[16580,359],[17370,405],
  [17680,392],[18280,441],[18800,458],[19200,458],[19800,452],[20500,414],
], 0, 0);

export const glacierStages = [
  { s: 0, name: '雪山门户', surface: '迎峰长坡' },
  { s: 2480, name: '羚羊草原', surface: '草甸缓弯' },
  { s: 4800, name: '冰舌湖', surface: '临湖路堤' },
  { s: 7050, name: '青灰石峡', surface: '峡谷急弯' },
  { s: 9500, name: '风雪台地', surface: '冻胀起伏' },
  { s: 11700, name: '雪松谷地', surface: '林缘下坡' },
  { s: 14000, name: '蓝冰长廊', surface: '冰壁连弯' },
  { s: 16400, name: '雪冠山脊', surface: '积雪爬坡' },
];

// 逐米累加三维中心线弧长，供里程、进度和均速共用。
function distanceAlong(length, x, y) {
  const meters = new Float64Array(length + 1);
  for (let s = 1; s <= length; s++) {
    meters[s] = meters[s - 1] + Math.hypot(1, x(s) - x(s - 1), y(s) - y(s - 1));
  }
  return (s) => {
    const i = Math.min(length - 1, Math.floor(s));
    return meters[i] + (meters[i + 1] - meters[i]) * (s - i);
  };
}

function twentyKm(x, y) {
  const target = 20000;
  const distanceAt = distanceAlong(target, x, y);
  let length = target;
  while (distanceAt(length) > target) length--;
  length += (target - distanceAt(length)) / (distanceAt(length + 1) - distanceAt(length));
  return { length, distanceAt };
}

export const passStages = [
  { s: 0, name: '风蚀戈壁', surface: '铺装连弯' },
  { s: 2550, name: '金色荒原', surface: '长下坡' },
  { s: 4800, name: '沱沱河谷', surface: '临河路堤' },
  { s: 7200, name: '红砂岩峡', surface: '岩壁急弯' },
  { s: 9500, name: '冻土丘原', surface: '起伏路面' },
  { s: 11800, name: '温泉草甸', surface: '缓弯长坡' },
  { s: 14100, name: '冰碛石谷', surface: '碎石路肩' },
  { s: 16600, name: '唐古拉雪岭', surface: '积雪爬坡' },
];

const lakeStages = [
  { s: 0, name: '风马湖岸', surface: '砂石路' },
  { s: 2530, name: '牧草河谷', surface: '双车辙' },
  { s: 4900, name: '赤岩峡', surface: '碎石搓板路' },
  { s: 7280, name: '碧湖东崖', surface: '临湖下坡' },
  { s: 9600, name: '双湖盐滩', surface: '盐壳硬地' },
  { s: 11800, name: '曲水湿地', surface: '泥泞车辙' },
  { s: 14000, name: '黑石岭', surface: '碎石连弯' },
  { s: 16500, name: '暮雪天路', surface: '薄雪长坡' },
];

export const lineup=preference('alignment',{scenic:1,original:1,classic:1,geo:1,highlights:1},
  featureNames.includes(initialRoute)||(!initialRoute&&globalThis.location&&!new URLSearchParams(location.search).has('test'))?'scenic':'classic');
export const survey=lineup==='scenic'||lineup==='original';
export const highlighted=lineup==='highlights'||survey;
const spot=highlighted?Math.max(0,featureNames.indexOf(initialRoute??(survey?'namco':'wild'))):-1;
export const sector=highlighted?featureNames[spot]:initialRoute;
export const isGlacier = sector==='glacier'||sector==='g318';
export const isPass = isGlacier || ['tanggula','g109','g219','everest','namco','kailash'].includes(sector);
const baseStages=isGlacier?glacierStages:isPass?passStages:lakeStages;
export function stageAt(s) {
  let i = stages.length - 1;
  while (i > 0 && s < stages[i].s) i--;
  return i;
}

// 过渡带宽 360 米。地形、材质和轮胎物理共用同一插值。
export function landscape(s) {
  const i = stageAt(s + 180);
  const t = Math.min(1, Math.max(0, (s - stages[i].s + 180) / 360));
  const blend = t * t * (3 - 2 * t);
  const weights = new Float32Array(stages.length);
  if (i > 0) weights[i - 1] = 1 - blend;
  weights[i] = i === 0 ? 1 : blend;
  return weights;
}

const classics = [
  {
    id: 'lake', title: '羌塘无人区', subtitle: 'CHANGTHANG · TIBET', goal: '北岸垭口',
    description: '八段风光 · 湖岸至雪岭', baseAltitude: 4718, ...twentyKm(xAhead, yAhead),
    roadX: (s) => s < 0 ? xBack(s) : xAhead(s),
    roadY: (s) => s < 0 ? yBack(s) : yAhead(s),
  },
  {
    id: 'tanggula', title: '青藏公路', subtitle: 'G109 · TANGGULA', goal: '唐古拉山口',
    description: '八段公路 · 河谷至山口', baseAltitude: 5000, ...twentyKm(passX, passY),
    roadX: passX, roadY: passY,
  },
  {
    id: 'glacier', title: '冰川公路', subtitle: 'GLACIER · SKYLINE', goal: '雪冠垭口',
    description: '冰湖 · 雪松林 · 蓝冰壁', baseAltitude: 4380, ...twentyKm(glacierX, glacierY),
    roadX: glacierX, roadY: glacierY,
  },
];

export const geoMode = lineup!=='classic';
const sections = [
  ['纳木错南岸','NAM CO · SOUTH SHORE','湖滨草原'],
  ['唐古拉山口','G109 · TANGGULA','山口分水岭'],
  ['然乌湖谷','RANWU · LAKE VALLEY','湖谷西段'],
];
// Settings can preview another collection without changing the active world.
// Keep each profile stable so a route id shared by two alignments is unambiguous.
const catalogues={classic:classics};
export function routesFor(alignment){
  if(catalogues[alignment])return catalogues[alignment];
  if(alignment==='scenic'||alignment==='original'){
    const titles={namco:'纳木错东岸',wild:'羌塘荒原'};
    return catalogues[alignment]=featureNames.map((id,i)=>{
      const r=expedition(id,alignment==='original');
      return Object.assign(r,{title:titles[id]??highlights[i][1],subtitle:highlights[i][2]});
    });
  }
  const data=alignment==='geo'?roads:scenic;
  return catalogues[alignment]=data.map(({id,base,knots,track},i)=>{
    const axis=k=>makeSpline(knots.map(p=>[p[0],p[k]]),0,0);
    const roadX=axis(1),roadY=axis(2);
    const profile={baseAltitude:base,roadX,roadY,...twentyKm(roadX,roadY)};
    if(alignment==='geo'){
      const [title,subtitle,goal]=sections[i];
      return {id:classics[i].id,title,subtitle,goal,geo:true,description:'地理改编 · 20 公里',track,...profile};
    }
    const [,title,subtitle,goal,description]=highlights[i];
    return {id,title,subtitle,goal,description,highlight:true,...profile};
  });
}
export const routes=routesFor(lineup);
export const stages=survey?routes[spot].stages:highlighted?highlights[spot][5].split('|').map((name,i)=>({
  s:baseStages[i].s,name,surface:isPass?(sector==='everest'?'盘山连弯':sector==='g318'?'林谷公路':sector==='namco'?'湖畔公路':'高原柏油路'):lakeStages[i].surface
})):baseStages;

// 每次载入仅构建一个世界，离线 HTML 和网页版都可用查询参数直接选线。
export const route = routes.find(r => r.id === initialRoute) ?? routes[survey?spot:0];
export const path=survey?route.activate():null;
export const { length: LENGTH, roadX, roadY } = route;

// Horizontal water datum for the adapted river / glacial lake basin.
export const lakeRoad=['namco','g219','kailash'].includes(sector);
export const waterLevel=survey?(route.sheet.namco?.levels[+route.original]??route.sheet.ranges?.lakes[0]?.levels[+route.original]??(lakeRoad?19:-500)):lakeRoad?0:geoMode && isPass
  ? Math.min(...Array.from({length:55},(_,i)=>roadY(4620+i*50)))-4 : 0;

// A low elevation on the southern approach is not a lake. The signed
// shoreline field is shared by render, driving, walking and object placement.
export function belowWater(x,z,h,clearance=0){
  if(path?.lakeAt)return path.shoreDistance(x,z)<=0&&h<path.lakeAt(x,z)+clearance;
  return h<waterLevel+clearance && (!route.sheet?.namco || (path.shoreDistance?.(x,z)??Infinity)<=0);
}

// 支路以中心线法向距离描述，地形、着色、碰撞、地图、存档共用。
export const spurs = [
  { start: 2860, end: 3430, side: -1, name: isGlacier ? '羚羊观景台' : isPass ? '荒原观景台' : '牧谷观景台' },
  { start: 7180, end: 7790, side: 1, name: isGlacier ? '松林驿站' : isPass ? '山口驿站' : '湖东驿站' },
  { start: 12780, end: 13350, side: 1, name: isGlacier ? '冰峰观景台' : isPass ? '草甸观景台' : '湿地观景台' },
];
if(path)for(const [i,b] of spurs.entries()){
  // Place facilities on a tangent long enough for the two ramps.
  let score=Infinity,best;
  for(let s= Math.round(LENGTH*[.18,.48,.8][i])-1450;s<LENGTH*[.18,.48,.8][i]+1450;s+=20){
    let c=0;
    for(let j=-260;j<=260;j+=10)c=Math.max(c,Math.abs(path.curvature(s+j)));
    if(c<score){score=c;best=s}
  }
  b.start=best-260;b.end=best+260;
}
if(highlighted)for(const [i,b] of spurs.entries())b.name=stages[[1,3,5][i]].name+(i===1?'驿站':'营地');
export const RAMP = 185, WIDTH = survey?15:30;
export function spurAt(s) {
  return spurs.find(b => s >= b.start && s <= b.end);
}
// Exclusion zone for the three timber/concrete decks beyond the fork lanes.
export function onDeck(s,x,r=0) {
  const b=spurAt(s);
  if(!b || Math.abs(s-(b.start+b.end)/2)>11+r)return false;
  return Math.abs(x-spurX(s)-6*b.side)<5+r;
}
export function spurOffset(s) {
  const b = spurAt(s);
  if (!b) return 0;
  const t = Math.min(1, (s-b.start)/RAMP, (b.end-s)/RAMP);
  return b.side * WIDTH * t*t*(3-2*t);
}
export function spurX(s) {
  return roadX(s) + spurOffset(s) * Math.hypot(1,(roadX(s+1)-roadX(s-1))/2);
}
export function onSpur(s, x) {
  const d = spurOffset(s);
  return Math.abs(d) > 3.5 && Math.abs(x-spurX(s)) < Math.abs(x-roadX(s));
}
