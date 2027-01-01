// 与路线模块解耦，选线和创建车辆之前即可读取偏好。验收页面不接触玩家存档。
const query = new URLSearchParams(globalThis.location?.search);
const testing = query.has('test');
const key = testing ? 'changthang.test' : (typeof __LOCAL_TANK__ !== 'undefined' && __LOCAL_TANK__ ? 'changthang.local.v1' : 'changthang.journey.v1');
const enabled = !!globalThis.location && (!testing || query.has('save'));
let saved = {};
try {
  const data = enabled && JSON.parse(localStorage.getItem(key));
  if (data && typeof data === 'object' && !Array.isArray(data)) saved = data;
} catch { /* 无效存档或浏览器禁止存储 */ }

export const initialRoute = query.get('route') ?? saved.route;
export function preference(name, values, fallback) {
  const value = query.get(name) ?? saved.settings?.[name];
  return typeof value === 'string' && Object.hasOwn(values, value) ? value : fallback;
}
const valid = (value, max = 1e10) => Number.isFinite(value) && value >= 0 && value <= max ? value : 0;

export function createJournal(route, settings) {
  if(!saved.tour || typeof saved.tour!=='object' || Array.isArray(saved.tour))saved.tour={};
  const slot = route.path ? route.id+'-v6-'+settings.alignment : route.geo ? route.id + '-geo' : route.id;
  const previous = saved[slot];
  const distance = s => route.distanceAt(Math.min(route.length, Math.max(0, s)));
  // 每 20 米记录一次实际穿过的中点。掉头、重走、直接选段均不会重复计入。
  const count = Math.round(distance(route.length) / 20);
  const visited = Array.from({ length: count }, (_, i) => previous?.visited?.[i] === '1' ? 1 : 0);
  const stats = {
    meters: valid(previous?.meters), seconds: valid(previous?.seconds), peak: valid(previous?.peak, 9000),
    get progress() { return visited.reduce((a, b) => a + b, 0) / count; },
  };
  const resume = {
    world: valid(previous?.world),
    branch: previous?.branch === true,
    s: valid(previous?.s, route.length), seconds: valid(previous?.elapsed),
    start: valid(previous?.start, distance(route.length)),
  };
  let elapsed = 0, stored = false;

  function save(state, s, branch) {
    if (!enabled) return;
    elapsed = 0;
    saved.route = route.id;
    saved.settings = settings;
    saved[slot] = {
      world: state.finished ? 0 : state.world,
      branch: !state.finished && !!branch,
      s: state.finished ? 0 : Math.max(0, Math.min(route.length, s)),
      elapsed: state.finished ? 0 : state.seconds, start: state.finished ? 0 : state.startMeters,
      meters: stats.meters, seconds: stats.seconds, peak: stats.peak, visited: visited.join(''),
    };
    try {
      localStorage.setItem(key, JSON.stringify(saved));
      stored = true;
    } catch { stored = false; }
  }

  function track(state, drive, dt, from) {
    if (Math.abs(drive.speed) > 0.2) {
      stats.seconds += dt;
      stats.meters += Math.abs(drive.speed) * dt;
      stats.peak = Math.max(stats.peak, Math.round(route.altitude?.(drive.s)??route.baseAltitude + route.roadY(drive.s)));
      const a = Math.round(distance(from) / 20), b = Math.round(distance(drive.s) / 20);
      for (let i = Math.min(a,b); i < Math.max(a,b); ++i) visited[i] = 1;
    }
    elapsed += dt;
    if (state.finished || elapsed >= 5) save(state, drive.s, drive.branch);
  }

  return { key, coverage:visited, tour:saved.tour, resume, stats, track, save, get stored() { return stored; } };
}
