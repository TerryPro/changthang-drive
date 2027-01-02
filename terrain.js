import { loadSurvey, createSurveyWorld } from './survey.js';
import { boundsFor, trimSpans, detailFilter } from './visibility.js';
import { crossings } from './experience.js';
// 高原地貌：湖岸砂石路与唐古拉雪谷公路。
//
// 坐标：s = -z（沿路前进），d = x - roadX(s)（正 = 右 = 湖侧），p = d·cosθ（到中心线的垂距近似），湖面 y = 0。
// 网格在 (s, d) 空间里按条带布置（近密远疏），条带接缝处把细网格顶点吸附到粗网格边上，无裂缝。
// heightAt() 插值的就是渲染用的那套三角形，车轮与画面一致。
//
// 纹理（assets/，均为 Poly Haven CC0，https://polyhaven.com/a/<id>，经缩放/重压 JPEG）：
//   ground_diff/ground_nor  dry_ground_rocks      gravel/gravel_nor  rocky_trail
//   sand_diff               gravelly_sand         rock_diff/rock_nor cliff_side
//   scree_diff              brown_mud_rocks_01

import * as THREE from 'three';
import {rutGLSL} from './corridor-road.js';
import {repairGLSL} from './road-contact.js';
import { atmosphere, cloudGLSL, skyGLSL } from './atmosphere.js';
import { skyUniforms } from './conditions.js';
import {KTX2Loader} from 'three/addons/loaders/KTX2Loader.js';
import { path, route, sector, highlighted, lakeRoad, roadX, roadY, waterLevel, LENGTH, isPass, isGlacier, landscape, stages, spurs, RAMP, WIDTH, spurOffset, onDeck } from './route.js';

/* ------------------------------------------------------------------ 噪声 */

function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PERM = new Uint8Array(512);
{
  const r = mulberry32(90731);
  const base = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = (r() * (i + 1)) | 0;
    [base[i], base[j]] = [base[j], base[i]];
  }
  for (let i = 0; i < 512; i++) PERM[i] = base[i & 255];
}
const GX = [1, -1, 1, -1, 1, -1, 0, 0];
const GY = [1, 1, -1, -1, 0, 0, 1, -1];
const F2 = 0.5 * (Math.sqrt(3) - 1);
const G2 = (3 - Math.sqrt(3)) / 6;

function corner(x, y, h) {
  let t = 0.5 - x * x - y * y;
  if (t < 0) return 0;
  t *= t;
  return t * t * (GX[h & 7] * x + GY[h & 7] * y);
}

/** 2D simplex，约 [-1, 1] */
export function noise(x, y) {
  const s = (x + y) * F2;
  const i = Math.floor(x + s), j = Math.floor(y + s);
  const t = (i + j) * G2;
  const x0 = x - i + t, y0 = y - j + t;
  const i1 = x0 > y0 ? 1 : 0, j1 = 1 - i1;
  const ii = i & 255, jj = j & 255;
  return 70 * (
    corner(x0, y0, PERM[ii + PERM[jj]]) +
    corner(x0 - i1 + G2, y0 - j1 + G2, PERM[ii + i1 + PERM[jj + j1]]) +
    corner(x0 - 1 + 2 * G2, y0 - 1 + 2 * G2, PERM[ii + 1 + PERM[jj + 1]])
  );
}

function fbm(x, y, oct) {
  let a = 0.5, f = 1, v = 0;
  for (let i = 0; i < oct; i++) {
    v += a * noise(x * f + i * 17.3, y * f - i * 9.1);
    a *= 0.5;
    f *= 2.03;
  }
  return v * 1.15;
}

export function ridged(x, y, oct) {
  let a = 0.55, f = 1, v = 0, prev = 1;
  for (let i = 0; i < oct; i++) {
    const v0 = noise(x * f + i * 31.7, y * f + i * 5.9);
    let n = 1.06 - Math.sqrt(v0 * v0 + 0.0064); // 圆化脊线，避免针状尖峰
    n = Math.min(1, n * n);
    v += a * n * prev;
    prev = n;
    a *= 0.5;
    f *= 2.07;
  }
  return v;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const gauss = (v, w) => Math.exp(-(v * v) / (w * w));

/* ------------------------------------------------------------------ 高度场 */

const ROAD_HALF = 3.8;

/** 右侧近岸湖岸线到路中心的距离 */
function shoreDist(s, ry) {
  return Math.max(17, 24 + ry * 2.1 + noise(s / 240, 0.5) * 30 + noise(s / 75, 9.1) * 13);
}

/** 远岸距离 */
function farShore(s) {
  return 640 + noise(s / 620, 1.7) * 230 + noise(s / 170, 4.1) * 80;
}

function leftLand(s, q, x, z, ry) {
  let y = ry - 0.3 * gauss(q - 5.6, 1.1);
  y += smooth(7, 70, q) * 4.5 + smooth(60, 260, q) * 7;

  // 路堑陡坎
  const bank = smooth(0.0, 0.5, noise(s / 90, 7.3));
  if (bank > 0) y += bank * smooth(7, 14, q + noise(x / 6, z / 6) * 2.5) * 2.8;

  // 近中景山嘴
  if (q > 14) {
    const r = ridged(x / 85, z / 85, 4);
    y += smooth(14, 75, q) * (1 - 0.5 * smooth(150, 300, q)) * Math.max(0, r - 0.26) * 21 *
      smooth(-0.55, 0.4, noise(x / 190 + 4, z / 190));
  }
  // 中景小山（层次），高度受控，不挡远处雪山
  if (q > 110) {
    y += smooth(120, 270, q) * (smooth(-0.35, 0.6, fbm(x / 230, z / 230, 3)) * 31 + ridged(x / 115, z / 115, 4) * 12);
  }
  if (q > 380) y += smooth(380, 720, q) * ridged(x / 420 + 2, z / 420, 4) * 44;

  // 冲沟
  if (q > 10) {
    const wx = x / 37 + noise(x / 90, z / 90) * 0.8;
    const g = 1 - Math.abs(noise(wx, z / 37));
    const g2 = g * g * g;
    y -= smooth(10, 40, q) * g2 * g2 * 1.7;
  }
  // 起伏
  y += smooth(5.8, 11, q) * (fbm(x / 9, z / 9, 3) * 0.6 + noise(x / 2.1, z / 2.1) * 0.055);
  if (q > 12) y += smooth(12, 40, q) * fbm(x / 31, z / 31, 3) * 2.4;

  // 岩层台阶
  if (q > 14) {
    const rocky = smooth(0.02, 0.42, fbm(x / 75 + 11, z / 75, 2)) * smooth(14, 36, q);
    if (rocky > 0) {
      const off = noise(x / 46, z / 46) * 0.8 + noise(x / 11, z / 11) * 0.18;
      const t = y / 2.5 + off;
      const k = Math.floor(t);
      const terr = (k + smooth(0.52, 0.9, t - k) - off) * 2.5;
      y = lerp(y, terr, rocky * 0.75);
    }
  }
  // 垭口
  const pass = gauss(s - 2430, 230);
  if (pass > 0.002) y += pass * smooth(8, 85, q) * (19 + noise(x / 40, z / 40) * 4);
  return y;
}

function rightLand(s, q, x, z, ry) {
  const sh = shoreDist(s, ry);
  const wob = (fbm(x / 28, z / 28, 3) * 10 + noise(x / 7, z / 7) * 1.4) * smooth(7, 24, q);
  const qq = q + wob;
  const t = clamp((qq - 5.5) / (sh - 5.5), 0, 1);
  let y = (ry - 0.9) * Math.pow(1 - t, 1.7) + 0.9 * (1 - t);
  if (qq > sh) y = -Math.min((qq - sh) * 0.055, 1.6) - smooth(sh + 18, sh + 130, qq) * 5;
  else {
    const m = smooth(6, 13, q) * (1 - smooth(sh * 0.7, sh, qq));
    if (m > 0) {
      y += m * (fbm(x / 14, z / 14, 3) * 1.25 + (ridged(x / 33, z / 33, 3) - 0.4) * Math.min(2.4, ry * 0.17));
      y = Math.max(y, 0.3 * (1 - t));
    }
    y += smooth(5.6, 9, q) * noise(x / 2.3, z / 2.3) * 0.07 * (1 - t);
  }
  const pass = gauss(s - 2430, 230);
  if (pass > 0.002 && q < sh) y += pass * smooth(10, 38, q) * (1 - smooth(50, sh, q)) * 13;

  if (q > 300) {
    const F = farShore(s);
    if (q > F - 80) {
      let land = -6.6 + smooth(F - 80, F, q) * 6.6 + smooth(F - 6, F + 60, q) * 1.6;
      if (q > F + 20) land += smooth(F + 20, F + 320, q) * (5 + Math.max(0, fbm(x / 280, z / 280, 3)) * 24);
      if (q > F + 300) land += smooth(F + 300, F + 1000, q) * ridged(x / 430, z / 430, 4) * 40;
      land += smooth(F, F + 40, q) * noise(x / 26, z / 26) * 0.9;
      y = Math.max(y, land);
    }
  }
  return y;
}

// 唐古拉北坡：开阔谷地 → 两侧山嘴交替逼近 → 高位盆地 → 山口。
// 远山使用世界坐标噪声，避免山脊随每个公路弯道一同扭动。
function passLand(s, d, p, x, z, ry, w) {
  const q = Math.abs(d);
  const edge = Math.abs(p);
  const left = d < 0;
  const [desert, steppe, river, canyon, frost, pasture, moraine, alpine] = w;
  const drift = noise(x / 8, z / 8);
  let y = ry - smooth(3.8, 6.6, edge) * 0.55 + smooth(4, 11, edge) * drift * 0.55;
  if (q < 7) return y;
  if(lakeRoad && !left){
    const bank=sector==='namco'?Math.max(0,9800-s)*.038:sector==='g219'?Math.max(0,8900-s)*.049:0;
    const shore=36+bank+11*Math.sin(s/215)+7*drift;
    const depth=smooth(shore-24,shore+140,q);
    const beach=lerp(ry-.45,.16+drift*.43,smooth(7,shore,q));
    return lerp(beach,-7+2*drift,depth);
  }
  if(sector==='everest'){
    const face=left?1:-1;
    return y+face*smooth(7,150,q)*(50+18*noise(x/43,z/318)+q*.105)+smooth(9,60,q)*noise(x/18,z/27)*6;
  }
  const ridge = ridged(x / 88, z / 88, 3);
  const fold = fbm(x / 82, z / 78, 3);
  const spur = smooth(-0.48, 0.6, Math.sin(s / 119) * (left ? 1 : -1) + fold);
  const slope = smooth(7, 64, q);
  const rise = smooth(8, 37, edge + drift * 3);
  const hills = 5 * ridge + fold * 9;
  y += desert * (rise * spur * (7 + 15 * ridge) + slope * (hills - 7));
  y += (steppe + pasture) * slope * (hills + 6 * Math.sin(s / 150 + x / 67) - 4);
  // 多汊河道和砾石洲，水面与羌塘线共用零高程。
  if (river) {
    const channel = (left ? 0 : 1) * smooth(8, 35, q + 9 * Math.sin(s / 82) + 5 * fold);
    const bars = 1.6 * Math.sin(q / 16 + 2 * Math.sin(s / 130)) + 3 * fold;
    y = lerp(y, lerp(y + slope * (hills - 2), waterLevel - 1.7 + bars, channel), river);
  }
  if (canyon) {
    const cliff = sector==='g318'?slope*(5+ridge*9):rise * (0.19 + 0.81 * spur) * (21 + 48 * ridge);
    y += canyon * (slope * hills + cliff + 1.2 * Math.sin(cliff * 0.72));
  }
  y += frost * slope * (8 * ridge + 13 * fold + 3 * Math.sin(q / 11 + s / 55));
  y += (moraine + alpine) * (rise * spur * (12 + 31 * ridge) + slope * (hills - (left ? 6 : 14)));
  if (isGlacier) {
    // 冰蚀谷有宽平谷底和陡壁，湖盆朝右展开。
    const wall = smooth(38,195,q + 21*fold);
    y = lerp(y,ry + 6*fold, smooth(12,56,q)*(0.36+0.46*alpine)*(1-river));
    y += wall * (32 + 19*ridge + 16*fold + 23*noise(x/298,z/220)) * (1 - pasture*0.65 - steppe*0.8) * (left ? 1 : 1-river);
    if (!left && river) y = lerp(y, waterLevel - 3.8 + fold, river*smooth(19,56,q));
  }
  if (q > 80) {
    const mass = ridged(x / 510 + 7, z / 510, isGlacier ? 2 : 4);
    const range = 40 + mass * (isGlacier ? 36 : 72) + fbm(x / 410, z / 410, 3) * 63;
    y += smooth(80, 470, q) * range * (1 - 0.62 * (steppe + river + pasture));
  }
  return y;
}

// 两侧各自的地貌剖面。湖水共用 y=0，山谷和垭口的谷底始终高于湖面。
function plateau(s, p, x, z, ry, w) {
  const q = Math.abs(p), left = p < 0;
  if (w[0] === 1) return left ? leftLand(s, q, x, z, ry) : rightLand(s, q, x, z, ry);
  const rough = noise(x / 3, z / 3) * 0.12 + noise(x / 13, z / 13) * 0.46;
  const hills = q > 12 ? fbm(x / 74, z / 74, 3) : 0;
  const foot = smooth(5, 14, q);
  const apron = ry + foot * (rough - 0.35);
  const distant = q > 95 ? smooth(95, 620, q) * (29 + 72 * ridged(x / 320, z / 320, 4) + hills * 18) : 0;
  let h = 0;
  if (w[0]) h += w[0] * (left ? leftLand(s, q, x, z, ry) : rightLand(s, q, x, z, ry));
  if (w[1]) {
    const knoll = smooth(12, 155, q) * (11 + hills * 11 + noise(x / 220, z / 220) * 12);
    h += w[1] * (apron + knoll + distant * 0.62);
  }
  if (w[2] || w[6]) {
    // 山嘴错开，裸露的红层在沟口呈现阶梯状断面。
    const wall = 0.5 + 0.5 * noise(s / 280, left ? 24 : 76);
    const rim = q + hills * 15 + rough * 1.9;
    const ridges = q > 12 ? ridged(x / 118, z / 118, 3) : 0;
    const crag = smooth(10, 37 + 65 * wall, rim) * (23 + 28 * ridges)
      + smooth(27, 168, rim) * (20 + 34 * ridges) + distant * 0.5;
    const level = crag / 5.5;
    const bench = 5.5 * (Math.floor(level) + smooth(0.26, 0.96, level % 1));
    h += w[2] * (apron + lerp(crag, bench, 0.58) * smooth(8, 18, q));
    const spur = smooth(0.23, 0.7, 0.5 + (left ? 0.5 : -0.5) * noise(s / 320, 12));
    h += w[6] * (apron + crag * spur * 0.82 - smooth(9, 94, q) * (1 - spur) * 30 + distant * 0.52);
  }
  if (w[3]) {
    h += w[3] * (left ? rightLand(s, q, x, z, ry)
      : apron + smooth(9, 90, q) * (19 + 31 * hills) + distant);
  }
  if (w[4]) {
    const edge = 22 + 10 * noise(s / 190, left ? 5 : 14) + 5 * hills + rough * 5;
    const flats = lerp(apron, 0.33 + rough * 0.26, smooth(5, Math.max(10, edge), q));
    const basin = flats - smooth(edge, edge + 32, q) * 4.6;
    h += w[4] * (basin + smooth(425, 630, q) * (13 + distant * 0.45));
  }
  if (w[5]) {
    const channel = Math.abs(q - 54 - 33 * noise(s / 210, left ? 18 : 46) + hills * 19);
    const marsh = 0.58 + hills * 2.2 + rough * 0.55 - 3 * gauss(channel, 15);
    h += w[5] * (lerp(apron, marsh, smooth(6, 18 + ry * 2.4, q)) + distant * 0.66);
  }
  if (w[7]) {
    const spine = q > 10 ? ridged(x / 155, z / 155, 4) : 0;
    const peak = smooth(10, 160, q) * (56 * spine + 22 * hills);
    const shelf = left ? 1 : smooth(0.18, 0.68, noise(s / 620, 19));
    h += w[7] * (apron + peak * shelf - (1 - shelf) * smooth(8, 155, q) * 62 + distant);
  }
  return h;
}

/** 解析高度（网格采样源） */
function rawHeight(s, d, cosT, rx, ry, w) {
  const p = d * cosT;
  const x = rx + d, z = -s;
  const a = Math.abs(p);

  // Localized frost damage and washouts affect both the mesh and suspension.
  const pit = a<3.45 ? smooth(.39,.83,noise(x/1.75,z/2.5))*smooth(.05,.56,noise(x/12,z/25)) : 0;
  if (isPass) {
    const crown = ry - pit*.042 + 0.062 - 0.016 * a + 0.003 * noise(x / 2, z / 2) + w[4] * (0.045 * Math.sin(s * 0.48) + 0.08 * Math.sin(s / 7));
    if (a < 3.8) return crown;
    return lerp(crown, passLand(s, d, p, x, z, ry, w), smooth(3.8, 5.3, a));
  }

  let road = 0;
  if (a < 6.6) {
    const c = 0.95 + noise(s / 31, 0.3) * 0.11;
    const rutDepth = (0.07 + w[5] * 0.034 - w[4] * 0.045) * (0.75 + 0.25 * noise(s / 13, 3.7));
    road = ry - pit*.085 + 0.06 * Math.max(0, 1 - (p / ROAD_HALF) ** 2)
      - rutDepth * (gauss(p - c, 0.3) + gauss(p + c, 0.3))
      + gauss(a - 4.0 - noise(x / 4.3, z / 4.3) * 0.45, 0.36) * (0.075 + noise(x / 1.7, z / 1.7) * 0.05)
      + noise(x / 1.9, z / 1.9) * 0.012 + noise(x / 0.63, z / 0.63) * 0.004;
    road += (w[2] + w[6]) * (0.021 * Math.sin(s * 2.1) + 0.026 * noise(x / 1.5, z / 2.2));
    if (a < 3.1) return road;
  }
  const land = plateau(s, p, x, z, ry, w);
  if (a >= 6.6) return land;
  return lerp(road, land, smooth(3.65, 6.1, a + noise(x / 3.1, z / 3.1) * 0.5));
}

/* ------------------------------------------------------------------ 网格条带 */

const S0 = -384;
const CHUNK = 128;
const NCHUNK = Math.ceil((LENGTH + 800 - S0) / CHUNK);

function graded(segments) {
  const out = [segments[0][0]];
  for (const [a, b, step] of segments) {
    const n = Math.max(1, Math.round((b - a) / step));
    for (let i = 1; i <= n; i++) out.push(a + ((b - a) * i) / n);
  }
  return out;
}
const mirror = (cols) => cols.map((v) => -v).reverse();

const FINE_COLS = isPass ? graded([
  [-16, -9, 0.55], [-9, -6, 0.42], [-6, -4.6, 0.32], [-4.6, 4.6, 0.2], [4.6, 6, 0.32], [6, 9, 0.42], [9, 16, 0.55],
]) : graded([
  [-16, -6, 1], [-6, -2, 0.43], [-2, 2, 0.2], [2, 6, 0.43], [6, 16, 1],
]);
const MID_R = graded([[16, 40, 1.5], [40, 80, 2.6], [80, 130, 4]]);
const FAR_R = graded([[130, 300, 7], [300, 560, 14], [560, 900, 20], [900, 1900, 45]]);
const FAR_L = mirror(graded([[130, 300, 7], [300, 560, 14], [560, 1400, 34]]));

let strips = null;

function makeStrip(cols, ds, name) {
  const rows = (NCHUNK * CHUNK) / ds + 1;
  const n = rows * cols.length;
  return { name, cols, ds, rows, nc: cols.length, x: new Float32Array(n), h: new Float32Array(n) };
}

/** 细条带的某一列吸附到粗网格（ratio = 粗/细行距） */
function stitch(strip, col, ratio) {
  const { rows, nc, x, h } = strip;
  for (let i = 0; i < rows; i++) {
    const m = i % ratio;
    if (!m) continue;
    const a = (i - m) * nc + col, b = (i - m + ratio) * nc + col, k = i * nc + col, t = m / ratio;
    x[k] = lerp(x[a], x[b], t);
    h[k] = lerp(h[a], h[b], t);
  }
}

function buildGrids() {
  if (strips) return strips;
  const fine = makeStrip(FINE_COLS, 1, 'fine');
  const midStep = 4;
  const midL = makeStrip(mirror(MID_R), midStep, 'midL');
  const midR = makeStrip(MID_R, midStep, 'midR');
  const farL = makeStrip(FAR_L, 16, 'farL');
  const farR = makeStrip(FAR_R, 16, 'farR');
  for (const st of [fine, midL, midR, farL, farR]) {
    for (let i = 0; i < st.rows; i++) {
      const s = S0 + i * st.ds;
      const rx = roadX(s), ry = roadY(s), w = landscape(s);
      const slope = (roadX(s + 1) - roadX(s - 1)) / 2;
      const cosT = 1 / Math.sqrt(1 + slope * slope);
      const spur = spurOffset(s);
      const platform = spur ? spurs.reduce((weight,b)=>{
        const d=s-(b.start+b.end)/2;
        return Math.max(weight,1-smooth(15,29,Math.abs(d)),1-smooth(9,22,Math.abs(d-41)));
      },0) : 0;
      for (let j = 0; j < st.nc; j++) {
        const k = i * st.nc + j;
        st.x[k] = rx + st.cols[j];
        let h = rawHeight(s, st.cols[j], cosT, rx, ry, w);
        const p = st.cols[j] * cosT;
        if (spur && Math.abs(p) > 3.8) {
          const lateral = Math.abs(p - spur);
          const cut = smooth(3.8,5,Math.abs(p)) * smooth(0,4,Math.abs(spur)) * (1-smooth(6+5*platform,14+4*platform,lateral));
          const gravel = ry + 0.035 * noise(p*1.8,s*0.6) + 0.032 * Math.cos(lateral*3.1);
          h = lerp(h,gravel,cut);
        }
        st.h[k] = h;
      }
    }
  }
  stitch(midL, 0, farL.ds / midStep);
  stitch(midR, midR.nc - 1, farR.ds / midStep);
  stitch(fine, 0, midStep);
  stitch(fine, fine.nc - 1, midStep);
  strips = { fine, midL, midR, farL, farR };
  return strips;
}

function sampleStrip(st, x, s) {
  const fi = clamp((s - S0) / st.ds, 0, st.rows - 1.000001);
  const i = Math.floor(fi), t = fi - i;
  const { nc, cols } = st;
  const r0 = i * nc, r1 = r0 + nc;
  // 每行的平移量（roadX），行间线性 —— 与渲染三角形一致
  const off = lerp(st.x[r0 + 1] - cols[1], st.x[r1 + 1] - cols[1], t);
  const d = x - off;
  let lo = 0, hi = nc - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (cols[m] <= d) lo = m;
    else hi = m;
  }
  const u = clamp((d - cols[lo]) / (cols[hi] - cols[lo]), 0, 1);
  const h00 = st.h[r0 + lo], h01 = st.h[r0 + hi], h10 = st.h[r1 + lo], h11 = st.h[r1 + hi];
  return t + u <= 1 ? h00 + (h01 - h00) * u + (h10 - h00) * t : h11 + (h10 - h11) * (1 - u) + (h01 - h11) * (1 - t);
}

function gridHeight(x, z) {
  const g = strips || buildGrids();
  const s = -z;
  const fi = clamp((s - S0) / g.fine.ds, 0, g.fine.rows - 1.000001);
  const i = Math.floor(fi);
  const c1 = g.fine.cols[1];
  const d = x - lerp(g.fine.x[i * g.fine.nc + 1] - c1, g.fine.x[(i + 1) * g.fine.nc + 1] - c1, fi - i);
  const st = d < -130 ? g.farL : d < -16 ? g.midL : d <= 16 ? g.fine : d <= 130 ? g.midR : g.farR;
  return sampleStrip(st, x, s);
}

/** 世界坐标处的实际地面高度（湖区返回湖床高度，< 0） */
export function heightAt(x, z) {
  if(path){
    if(path.height)return path.height(x,z);
    const near=path.nearest(x,z);
    return near?path.surface(near.s,near.d):0;
  }
  return gridHeight(x, z);
}

/* ------------------------------------------------------------------ 贴图 */

async function loadTex(assets, name, srgb) {
  const url = assets[name];
  if (!url) throw new Error(`terrain: 缺少纹理 ${name}`);
  const t = await (__FULL__&&url.endsWith('.ktx2')?assets.loader:new THREE.TextureLoader()).loadAsync(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

function dataTex(size, data) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function makeNoiseTex() {
  const r = mulberry32(5521);
  const data = new Uint8Array(256 * 256 * 4);
  for (let i = 0; i < data.length; i++) data[i] = (r() * 256) | 0;
  return dataTex(256, data);
}

/** 可平铺的风纹法线（整数波矢的正弦叠加） */
function makeWaveTex() {
  const N = 256;
  const r = mulberry32(77);
  const waves = [];
  while (waves.length < 56) {
    const kx = Math.round((r() * 2 - 1) * 22), ky = Math.round((r() * 2 - 1) * 22);
    const k = Math.hypot(kx, ky);
    if (k < 3) continue;
    const align = Math.abs((kx * 0.9 + ky * 0.44) / k);
    waves.push({ kx, ky, a: (0.15 + align * align) / Math.pow(k, 1.55), ph: r() * Math.PI * 2 });
  }
  const gx = new Float32Array(N * N), gy = new Float32Array(N * N);
  let max = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let dx = 0, dy = 0;
      for (const w of waves) {
        const c = Math.cos((Math.PI * 2 * (w.kx * x + w.ky * y)) / N + w.ph) * w.a;
        dx += c * w.kx;
        dy += c * w.ky;
      }
      gx[y * N + x] = dx;
      gy[y * N + x] = dy;
      max = Math.max(max, Math.abs(dx), Math.abs(dy));
    }
  }
  const data = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    data[i * 4] = 127.5 + (gx[i] / max) * 127;
    data[i * 4 + 1] = 127.5 + (gy[i] / max) * 127;
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = 255;
  }
  return dataTex(N, data);
}

/* ------------------------------------------------------------------ 地面材质 */

// 各照片的线性均值：tex / 均值 = 细节调制，颜色由目标色决定（统一成暖大地色）
const MEANS = /* glsl */`
const vec3 M_GROUND = vec3(0.319, 0.188, 0.088);
const vec3 M_GRAVEL = vec3(0.301, 0.225, 0.152);
const vec3 M_SAND = vec3(0.291, 0.161, 0.076);
const vec3 M_ROCK = vec3(0.213, 0.092, 0.034);
const vec3 M_SCREE = vec3(0.103, 0.079, 0.049);
`;

const TERRAIN_PARS = /* glsl */`
${cloudGLSL}
uniform float wet, flurry, flowTime;
uniform sampler2D tSnow,tGround, tGroundN, tGravel, tGravelN, tSand, tRock, tRockN, tScree, tNoise, tAsphalt;
varying vec3 vW;
varying vec3 vNw;
varying vec4 vData;
${MEANS}
vec3 gNw;
float gRough;

float vn(vec2 p) { return texture2D(tNoise, p / 256.0).r; }
float lum(vec3 c) { return dot(c, vec3(0.3, 0.6, 0.1)); }
vec2 rot(vec2 p) { return vec2(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y); }
`;

const TERRAIN_ALBEDO = /* glsl */`
{
  vec3 ng = normalize(vNw);
  vec2 uv = vec2(vW.x, -vW.z);
  float lat = vData.x;
  float s = -vW.z;
  float dist = length(vW - cameraPosition);
  float slope = 1.0 - ng.y;

  float n1 = vn(uv / 61.0), n1b = vn(rot(uv) / 137.0 + 41.0);
  float n2 = vn(uv / 17.0 + 13.0), n3 = vn(rot(uv) / 4.3), n4 = vn(uv / 1.1 + 7.0), n5 = vn(rot(uv) / 0.31);

  // ---- 土壤底层：两种照片 × 两种尺度，打散重复
  // View-dependent relief at tire height, fading out before the first mip transition.
  if(dist<23.){
    vec3 sight=normalize(cameraPosition-vW);
    float amount=(vn(uv/.13)-.5)*.038*(1.-smoothstep(8.,23.,dist))*smoothstep(3.6,5.6,abs(lat));
    uv+=vec2(sight.x,-sight.z)*amount/max(.31,abs(sight.y));
  }
  vec3 col = vec3(0.), rockOff = vec3(0.), gA = vec3(0.);
  vec2 bump = vec2(0.);
  gRough = 0.96;
  // 与地形采样共用过渡带。
  ${stages.slice(1).map(({s}, i) => `float t${i + 1} = smoothstep(${(s - 180).toFixed(2)}, ${(s + 180).toFixed(2)}, s);`).join('\n')}
  #ifdef TANGGULA
  // 风吹雪在缓坡、沟槽和路肩堆积，高处雪线逐渐下降到路边。
  float a = abs(lat);
  float steppe = t1-t2, river = t2-t3, canyon = t3-t4, frost = t4-t5, meadow = t5-t6;
  vec3 ice = vec3(0.71, 0.83, 0.97) * (0.83 + 0.18 * n3 + 0.1 * n5);
  // Inside the lane paving is identically 1.0, so asphalt replaces every
  // soil channel. Leave a guard band for derivatives and retain outcrops.
  if (a > 3.45 || vData.w > 0.0) {
  #endif
  gA = texture2D(tGround, uv / 4.6).rgb / M_GROUND;
  vec3 gB = texture2D(tGround, rot(uv) / 7.9 + 0.37).rgb / M_GROUND;
  vec3 sA = texture2D(tSand, rot(uv) / 3.1).rgb / M_SAND;
  vec3 soil = mix(gA, gB, smoothstep(0.38, 0.62, n2));
  soil = mix(soil, sA, smoothstep(0.52, 0.72, n1));
  float macro = lum(texture2D(tGround, uv / 53.0).rgb / M_GROUND);
  vec3 tint = mix(vec3(0.37, 0.205, 0.084), vec3(0.50, 0.33, 0.162), smoothstep(0.34, 0.68, n1b));
  tint = mix(tint, vec3(0.29, 0.128, 0.058), smoothstep(0.55, 0.8, n1) * 0.8);
  col = soil * tint * mix(1.0, clamp(macro, 0.6, 1.35), 0.55) * (0.86 + 0.28 * n3);

  // ---- 暗色碎石坡
  float screeW = smoothstep(0.6, 0.76, vn(uv / 29.0 + 71.0) * 0.8 + slope * 0.9 + (n3 - 0.5) * 0.25);
  vec3 scree = texture2D(tScree, uv / 3.4).rgb / M_SCREE;
  col = mix(col, scree * vec3(0.19, 0.112, 0.066), screeW * 0.9);

  vec2 gn = texture2D(tGroundN, uv / 4.6).xy * 2.0 - 1.0;
  vec2 gn2 = texture2D(tGroundN, rot(uv) / 1.3).xy * 2.0 - 1.0;
  bump = gn * 0.9 + vec2(0.8 * gn2.x + 0.6 * gn2.y, -0.6 * gn2.x + 0.8 * gn2.y) * 0.45 * (1.0 - smoothstep(12.0, 45.0, dist));

  // ---- 远处干草斑（近处由真实草簇承担）
  float gp = smoothstep(0.47, 0.7, vn(uv / 24.0 + 5.0) * 0.6 + vn(uv / 6.5) * 0.4) * (1.0 - smoothstep(0.12, 0.3, slope));
  gp *= smoothstep(0.6, 2.2, vW.y) * smoothstep(5.0, 8.0, abs(lat));
  vec3 grassCol = mix(vec3(0.47, 0.285, 0.082), vec3(0.30, 0.175, 0.056), n3) * (0.7 + 0.6 * n4);
  col = mix(col, grassCol, gp * mix(0.3, 0.72, smoothstep(30.0, 150.0, dist)));

  // ---- 岩层露头（三平面）
  float rockW = smoothstep(0.17, 0.36, slope + (n2 - 0.5) * 0.22 + (n3 - 0.5) * 0.1) * smoothstep(5.5, 9.0, abs(lat));
  float outcrop = vData.w * smoothstep(0.42, 0.66, vn(uv / 6.0 + 61.0) * 0.55 + vn(uv / 1.9) * 0.2 + slope * 1.5);
  rockW = max(rockW, outcrop * 0.92);
  // 坡面上隐约的水平沉积层
  float lay = vn(vec2((vW.y + uv.x * 0.02 + n2 * 1.8) / 1.9, 17.5));
  float layW = smoothstep(0.05, 0.2, slope) * smoothstep(7.0, 14.0, abs(lat));
  col *= mix(vec3(1.0), vec3(1.34, 1.18, 0.98), smoothstep(0.58, 0.7, lay) * layW);
  col *= mix(vec3(1.0), vec3(0.72, 0.6, 0.55), smoothstep(0.42, 0.3, lay) * layW);
  if (rockW > 0.001) {
    vec3 bw = pow(abs(ng), vec3(4.0));
    bw /= bw.x + bw.y + bw.z;
    vec3 rx = texture2D(tRock, vec2(vW.z, vW.y * 1.4) / 9.0).rgb;
    vec3 ry = texture2D(tRock, uv / 7.0).rgb;
    vec3 rz = texture2D(tRock, vec2(vW.x, vW.y * 1.4) / 9.0).rgb;
    vec3 rk = (rx * bw.x + ry * bw.y + rz * bw.z) / M_ROCK;
    rk = mix(vec3(lum(rk)), rk, 0.55);
    float band = 0.45 * n2 + 0.3 * n3 + 0.25 * vn(vec2(vW.y / 7.0, uv.x / 12.0));
    vec3 rc = mix(vec3(0.105, 0.07, 0.052), vec3(0.31, 0.17, 0.078), smoothstep(0.34, 0.66, band));
    rc = mix(rc, vec3(0.34, 0.245, 0.14), smoothstep(0.68, 0.82, band));
    rc = mix(rc, vec3(0.07, 0.056, 0.048), smoothstep(0.55, 0.75, n1) * 0.7);
    col = mix(col, rk * rc, rockW);
    vec2 nx = texture2D(tRockN, vec2(vW.z, vW.y * 1.4) / 9.0).xy * 2.0 - 1.0;
    vec2 nz = texture2D(tRockN, vec2(vW.x, vW.y * 1.4) / 9.0).xy * 2.0 - 1.0;
    rockOff = (vec3(0.0, nx.y, nx.x) * bw.x + vec3(nz.x, nz.y, 0.0) * bw.z) * 1.3 * rockW;
    bump *= 1.0 - rockW * 0.5;
  }

  #ifdef TANGGULA
  float strata = 0.5 + 0.5 * sin(vW.y * 1.54 + uv.x * 0.13 + n2 * 4.0 + n3 * 1.7);
  col *= mix(vec3(1.0), vec3(1.23, 0.98, 0.74), 1.0-t1);
  col *= mix(vec3(1.0), mix(vec3(1.15,0.44,0.25), vec3(1.75,0.94,0.54),strata), canyon);
  vec3 grassland = mix(vec3(0.115,0.16,0.037),vec3(0.39,0.40,0.092),smoothstep(0.27,0.74,0.5*(n1+n3)));
  grassland = mix(grassland, vec3(0.50,0.305,0.083),steppe);
  col = mix(col, grassland * (0.58 + 0.57*lum(soil)) * (0.7+0.55*n4),
            (meadow + steppe + 0.37*river) * smoothstep(5.1,8.5,a) * (1.0-smoothstep(0.14,0.45,slope)));
  col *= mix(vec3(1.0),vec3(0.76,0.84,0.93),frost);
  col = mix(col,vec3(0.51,0.59,0.70)*lum(col),t6*0.93);
  float altitude = smoothstep(120.0, 236.0, vW.y);
  float snowField = 0.32 * n1 + 0.25 * n2 + 0.21 * n3 + 0.14 * n4 + 0.08 * n5;
  snowField += 0.24 * altitude - slope * 0.56 + 0.10 * (1.0 - vData.z);
  float snow = ${path?'0.0':'(t6 * 0.77 + t7 * 0.23 + frost * 0.30)'} * smoothstep(0.465, 0.61, snowField) * smoothstep(4.05, 5.5, a + (n4 - 0.5) * 0.8);
  col = mix(mix(col, vec3(lum(col)), 0.46) * vec3(0.78, 0.88, 0.98), ice, snow);
  #ifdef GLACIER
    float bank = smoothstep(4.1,7.5,a);
    float cover = smoothstep(0.43,0.61,snowField + 0.18*t6 + 0.12*frost - 0.21*(steppe+meadow+river));
    vec3 schist = vec3(0.37,0.57,0.75)*(0.14+lum(col)*0.66+strata*0.045);
    col = mix(col,schist,bank*clamp(0.56+0.44*canyon-0.54*(meadow+steppe),0.0,1.0));
    col = mix(col,ice,bank*cover*(0.70+0.30*t4));
    snow = max(snow,bank*cover);
  #endif
  bump *= 1.0 - 0.81 * snow;
  rockOff *= 1.0 - snow;

  }

  // 铺装路与褪色标线，按像素宽度给远处细线抗锯齿。
  float aa = max(0.012, fwidth(lat) * 0.55);
  float paving = 1.0 - smoothstep(3.74, 3.88, a + 0.10 * (n5 - 0.5));
  if (paving > 0.0) {
    float grit = lum(texture2D(tGravel, uv / 0.85).rgb / M_GRAVEL);
    float wheel = (a - 1.7) / 0.74;
    float wear = exp(-pow(abs(abs(wheel) - 1.0) * 2.1, 2.0));
    vec3 tar = vec3(0.083, 0.098, 0.117) * (0.73 + 0.33 * grit + 0.33 * (n3 - 0.5) - 0.16 * wear);
    float grain = lum(texture2D(tAsphalt,uv/3.8).rgb);
    float repairMask = smoothstep(.57,.62,n3+.17*(n4-.5)+.1*(n5-.5));
    tar *= clamp(.48+grain*5.4,.55,1.56) * (1.-.27*repairMask);
    float seam = abs(fract((s+.52*n4+.15*n5+lat*.18)/19.8)-.5)*19.8;
    float crack = ${path?'smoothstep(.45,.74,n2)*.57*':''}(1.-smoothstep(.01,.032+aa,seam))*(1.-smoothstep(.018,.13,aa));
    tar *= 1.-crack*.73;
    tar = mix(tar, ice * 0.69, t7 * smoothstep(2.64,3.95,a+0.9*(n3-0.5)) * (0.54+0.43*n5));
    tar *= 1.0 - 0.28 * frost * smoothstep(0.93,1.0,sin(s*0.48+n4*1.5));
    float paint = (0.61 + 0.27 * n5)*(1.-.68*repairMask*smoothstep(.4,.72,n5)) * min(1.0, 0.095 / aa);
    float center = 1.0 - smoothstep(0.08 - aa, 0.08 + aa, a);
    float edge = 1.0 - smoothstep(0.072 - aa, 0.072 + aa, abs(a - 3.48));
    ${path&&sector==='g109'?`
      float alongAA=clamp(fwidth(s)*.56,.022,3.);
      float bar=abs(mod(s+2.,11.)-2.);
      float dashed=mix(1.-smoothstep(1.83-alongAA,1.83+alongAA,bar),.333,smoothstep(1.8,3.,alongAA));
      center*=dashed;
      edge*=.32+.46*smoothstep(.41,.69,n3+.13*n5);
    `:''}
    ${path?`
    // An oxidised binder exposes the underlying light aggregate. Thin,
    // intermittent sealant follows the joins in the old wheel tracks.
    float ageing=patinaField.y, loose=patinaField.x;
    float edgeLoss=smoothstep(2.82,3.89,a+.22*(n4-.5)+.11*(grit-1.));
    float jointLine=abs(a-2.48+.094*(n3-.5)+.035*(n5-.5));
    float seal=(1.-smoothstep(.009,.021+aa,jointLine))*(1.-smoothstep(.02,.1,aa))*smoothstep(.42,.71,n2+.15*n4);
    float mineral=clamp(.37+.5*grit+.67*grain,.46,1.48);
    tar=mix(tar,vec3(.154,.15,.139)*mineral,ageing*(.62-.24*wear));
    tar*=1.-seal*.56;
    tar=mix(tar,vec3(.272,.225,.158)*mineral,loose*edgeLoss*.7);
    paint*=clamp(1.22-.57*ageing-.48*edgeLoss*loose+.22*(n4-.5),.42,1.);
    `:''}
    tar = mix(tar, vec3(0.94, 0.53, 0.055), center * paint);
    tar = mix(tar, vec3(0.84, 0.88, 0.93), edge * paint);
    ${path&&sector==='namco'?`
    // The basin reference (Commons 61701477) shows thin weathered edges,
    // a broken ochre centre and a granular transition to the open plain.
    float straight=smoothstep(${route.station(37800).toFixed(1)},${route.station(40100).toFixed(1)},s)
       *(1.-smoothstep(${route.station(45100).toFixed(1)},${route.station(47800).toFixed(1)},s));
    float arrival=smoothstep(${(LENGTH-78).toFixed(1)},${(LENGTH-12).toFixed(1)},s);
    float pavementPatch=smoothstep(.46,.76,.66*n2+.34*n3);
    vec3 matTar=mix(vec3(.072,.078,.080),vec3(.099,.103,.105),n1b);
    matTar*=clamp(.56+grain*4.3+.18*(grit-1.),.62,1.44)*(1.-.18*pavementPatch-.14*wear);
    float joint=1.-smoothstep(.012,.030+aa,abs(mod(lat+2.85+.12*n2,2.95)-.08));
    matTar*=1.-.16*joint*smoothstep(.36,.8,n3)*(1.-smoothstep(8.,32.,dist));
    float dash=abs(mod(s+1.55,9.)-1.55);
    float phaseAA=min(2.9,max(.035,fwidth(s)*.6));
    float broken=mix(1.-smoothstep(1.55-phaseAA,1.55+phaseAA,dash),.35,smoothstep(1.5,3.,phaseAA));
    float patina=clamp(.66+.68*(n5-.5)-.29*pavementPatch,.15,1.)*min(1.,.078/aa)*(1.-arrival);
    matTar=mix(matTar,vec3(.93,.46,.055),center*patina*mix(1.,broken,straight));
    matTar=mix(matTar,vec3(.69,.67,.6),edge*patina*mix(.9,.38,straight));
    matTar=mix(matTar,vec3(.22,.19,.155)*(.54+.46*grit),smoothstep(3.32,4.02,a+.2*(n4-.5))*.83);
    float feather=smoothstep(${(LENGTH-9).toFixed(1)},${LENGTH.toFixed(1)},s+4.*(n4-.5)+.9*n5);
    tar=mix(matTar,vec3(.31,.255,.19)*(.39+.62*grit),feather);
    `:''}
    ${path&&sector==='g109'?`
      tar*=.88+.23*n2;
      float approach=${route.station(35377).toFixed(2)}-s;
      // Transverse paint across the approach to the Chumar bridge.
      float spacing=abs(mod(approach+.39,.78)-.39);
      float mark=(1.-smoothstep(.086,.129+aa,spacing))*step(4.,approach)*(1.-step(8.3,approach));
      mark*=smoothstep(.14,.26,a)*(1.-smoothstep(3.1,3.36,a))*(1.-smoothstep(.13,.6,fwidth(s)));
      tar=mix(tar,vec3(.81,.79,.69),mark*clamp(.06+.82*n5+.22*(grit-.72),0.,.84));
    `:''}
    ${path&&sector==='g318'?`
      float concrete=smoothstep(${route.station(32776).toFixed(2)},${route.station(32810).toFixed(2)},s);
      float joint=abs(mod(s,5.)-2.5);
      tar=mix(tar,vec3(.22,.213,.197)*(.71+.37*grit+.17*n3)*(1.-.27*(1.-smoothstep(.01,.043+aa,joint))),
              concrete*(1.-max(center,edge))*.81);
    `:''}
    ${path&&sector==='g219'?`
      float wheelFade=smoothstep(.16,.75,n2*.6+n5*.4);
      tar=mix(tar,vec3(.132,.127,.115)*(.55+.52*grit+.19*n4),.46*(1.-max(center,edge)));
      tar=mix(tar,vec3(.215,.195,.172)*(.44+.6*grit),smoothstep(3.59,3.91,a+.19*(n3-.5))*wheelFade);
    `:''}
    ${path&&sector==='everest'?`
      float bendDust=smoothstep(2.75,3.9,a+.18*n3)*smoothstep(.35,.83,n1+n2*.2);
      tar=mix(tar*vec3(.96,.99,1.04),vec3(.21,.18,.135)*(.51+.45*grit),bendDust*.54*(1.-.9*edge));
    `:''}
    ${path&&sector==='kailash'?`
      tar=mix(tar,vec3(.146,.134,.119)*(.6+.38*grit+.14*n4),.44*(1.-max(center,edge)));
    `:''}
    ${repairGLSL}
    col = mix(col, tar, paving);
    bump = mix(bump, (texture2D(tGroundN, uv / 0.85).xy - 0.5) * 0.42, paving);
    gRough = mix(gRough, 0.83 - 0.08 * wear - .105*inset + .044*scar, paving);
  }
  #else
  float meadow = t1 - t2, red = t2 - t3, cliff = t3 - t4, saltPan = t4 - t5;
  float marsh = t5 - t6, slate = t6 - t7, summit = t7;
  float grass = (meadow + marsh) * (1.0 - smoothstep(0.12, 0.32, slope));
  vec3 turf = mix(vec3(0.08, 0.127, 0.034), vec3(0.38, 0.34, 0.087), smoothstep(0.23, 0.77, 0.5*n1 + 0.3*n2 + 0.2*n3));
  col = mix(col, turf * (0.62 + 0.38 * lum(soil)) * (0.75 + 0.5*n4), grass * 0.91);
  float vein = vn(vec2((vW.y + 6.0*n2 + 1.4*n3 + 0.06*uv.x)/5.0, uv.x/90.0));
  col *= mix(vec3(1.0), mix(vec3(1.05, 0.46, 0.27), vec3(1.53, 0.93, 0.66), vein), red);
  col = mix(col, vec3(0.72, 0.84, 0.94) * lum(col), 0.87*slate + 0.24*cliff + 0.72*summit);
  float crust = saltPan * smoothstep(0.24, 0.56, 0.43*n1 + 0.24*n2 + 0.33*n4);
  col = mix(col, vec3(0.78, 0.83, 0.82) * (0.75 + 0.32*n3 + 0.12*n5), crust);
  float snow = summit * smoothstep(0.52, 0.69, n1*0.46 + n2*0.24 + n3*0.21 + n5*0.09
    + 0.36*smoothstep(104.0, 204.0, vW.y) - slope*0.53);
  col = mix(col, vec3(0.69, 0.79, 0.95) * (0.78 + 0.27*n4), snow);
  bump *= 1.0 - 0.78 * snow;
  rockOff *= 1.0 - snow;

  // ---- 土路
  float a = abs(lat);
  float ae = a + (vn(uv / 1.9 + 23.0) - 0.5) * 1.15 + (n5 - 0.5) * 0.3 + (vn(uv / 7.0) - 0.5) * 0.9;
  float roadW = 1.0 - smoothstep(3.35, 4.35, ae);
  float spill = (1.0 - smoothstep(3.9, 6.6, ae)) * (1.0 - roadW);
  if (roadW + spill > 0.001) {
    vec3 grA = texture2D(tGravel, uv / 2.5).rgb / M_GRAVEL;
    vec3 grB = texture2D(tGravel, rot(uv) / 4.1 + 0.19).rgb / M_GRAVEL;
    vec3 gr = mix(grA, grB, smoothstep(0.4, 0.6, n3));
    vec3 fineS = texture2D(tSand, uv / 1.7).rgb / M_SAND;
    ${path&&sector==='wild'?`
    float c=.91+.071*sin(.084*s)+.034*sin(.233*s);
    float xRut=lat-.11*sin(.062*s)-.054*sin(.097*s);
    float dl=xRut+c,dr=xRut-c;`:`
    float c = 0.95 + (vn(vec2(s / 31.0, 0.5)) - 0.5) * 0.16;
    float dl = lat + c, dr = lat - c;`}
    float rutL = exp(-dl * dl / 0.085), rutR = exp(-dr * dr / 0.085);
    float rut = max(rutL, rutR);
    rut *= .66+.34*smoothstep(.21,.66,n4+.28*n3);
    rut = max(rut,.65*exp(-pow(abs(lat-1.56+.6*n3)*4.,2.))*smoothstep(.42,.58,n2));
    float drift = (vn(vec2(s / 47.0, 9.5)) - 0.5) * 1.4;
    float side = exp(-pow((abs(lat - drift) - 1.9) / 0.19, 2.0)) * smoothstep(0.45, 0.65, vn(vec2(s / 23.0, 2.5)));
    float compact = clamp(rut * (0.8 + 0.4 * n3) + side * 0.6, 0.0, 1.0);

    vec3 base = mix(vec3(0.40, 0.272, 0.152), vec3(0.475, 0.345, 0.205), smoothstep(0.35, 0.65, n2));
    base = mix(base, vec3(0.30, 0.182, 0.092), smoothstep(0.55, 0.8, vn(uv / 11.0 + 31.0)) * 0.7);
    vec3 loose = mix(vec3(1.0), gr, 0.92) * base * (0.82 + 0.34 * n4);
    vec3 packed = mix(vec3(1.0), mix(fineS, gr, 0.28), 0.6) * base * vec3(0.9, 0.86, 0.8);
    vec3 rc = mix(loose, packed, compact);
    float tracks = smoothstep(0.35, 0.7, abs(lat)) * (1.0 - smoothstep(1.27, 1.79, abs(lat)));
    rc = mix(rc, turf * (0.67 + 0.38 * lum(gr)), meadow * (1.0 - tracks) * 0.73);
    rc *= mix(vec3(1.0), vec3(1.04, 0.67, 0.49), red);
    rc = mix(rc, vec3(0.76, 0.82, 0.88) * lum(rc), slate * 0.92);
    rc = mix(rc, vec3(0.57, 0.51, 0.43) * (0.74 + 0.28*lum(gr) - 0.2*tracks), saltPan*0.93);
    float wetRut = marsh * (0.48 + 0.52*tracks) * smoothstep(0.14, 0.67, n3 + 0.38*n2);
    rc *= 1.0 - 0.68*wetRut;
    rc = mix(rc, vec3(0.64, 0.72, 0.83) * (0.68 + 0.41*n3), snow * (0.77 - tracks*0.65));
    ${path&&sector==='wild'?`
    // The expedition is all high-altitude gravel. Avoid the unrelated
    // salt flat, permanent snow and red canyon of the classic dirt route.
    vec3 dust=mix(vec3(.208,.133,.081),vec3(.34,.237,.16),n1b);
    vec3 stones=gr*dust*(.53+.65*n4);
    vec3 wheels=dust*(.31+.41*lum(fineS)+.2*n5);
    rc=mix(stones,wheels,compact);
    rc=mix(rc,soil*dust*(.72+.41*n3),smoothstep(2.34,3.91,a));
    rc*=1.-.36*wet*tracks;
    rc=mix(rc,vec3(.19,.153,.075)*(.52+.55*lum(gr)),smoothstep(1.47,3.87,a+.55*n3)*.64);
    wetRut=wet*tracks*.6;
    `:''}
    // 中脊与路边堆积的粗砾
    float ridge = exp(-lat * lat / 0.2) + exp(-pow((a - 2.6) / 0.6, 2.0));
    float stone = smoothstep(0.74, 0.86, vn(rot(uv) / 0.085)) * (1.0 - compact) * (1.0 - smoothstep(14.0, 40.0, dist));
    rc = mix(rc, rc * mix(0.5, 1.55, step(0.5, n5)), stone * clamp(0.35 + ridge, 0.0, 1.0));

    // 轮胎花纹：人字纹，远处按像素尺寸淡出
    float tl = lat < 0.0 ? dl : dr;
    float phase = (s + abs(tl) * 0.55 + vn(vec2(s / 3.0, lat)) * 0.03) / 0.19;
    float aa = 1.0 - smoothstep(0.18, 0.55, fwidth(phase));
    float inTread = (1.0 - smoothstep(0.16, 0.25, abs(tl))) * aa * smoothstep(0.3, 0.55, vn(vec2(s / 6.0, 4.5)));
    float tread = smoothstep(0.08, 0.22, fract(phase)) * (1.0 - smoothstep(0.5, 0.66, fract(phase)));
    inTread *= 0.45 + 0.55 * smoothstep(0.3, 0.7, vn(uv / 0.9 + 3.0));
    rc *= 1.0 - inTread * tread * 0.2;
    float rutEdge = exp(-pow((abs(tl) - 0.3) / 0.07, 2.0));
    rc *= 1.0 + rutEdge * 0.14 - exp(-pow((abs(tl) - 0.2) / 0.06, 2.0)) * 0.1;

    vec2 rn = texture2D(tGroundN, uv / 2.5).xy * 2.0 - 1.0;
    float latSign = sign(tl);
    float ruSlope = latSign * exp(-pow((abs(tl) - 0.27) / 0.09, 2.0));
    vec2 roadBump = rn * mix(1.25, 0.35, compact) + gn2 * 0.3 * (1.0 - smoothstep(12.0, 45.0, dist));
    roadBump.x += ruSlope * 0.35;
    roadBump.y += inTread * (tread - 0.5) * 0.55;

    col = mix(col, mix(col, mix(vec3(1.0), gr, 0.9) * base * 0.92, 0.7), spill * smoothstep(0.3, 0.7, n3 + n4 - 0.5));
    col = mix(col, rc, roadW);
    bump = mix(bump, roadBump, max(roadW, spill * 0.5));
    gRough = mix(0.96, 0.86, compact * roadW) - wetRut * roadW * 0.63;
  }

  // ---- 湖岸：湿砂、盐碱白边、水下
  float wl = vW.y + (n3 - 0.5) * 0.28 + (n4 - 0.5) * 0.08;
  float shore = 1.0 - smoothstep(2.6, 3.4, vW.y);
  if (shore > 0.0) {
    float salt = smoothstep(0.22, 0.42, wl) * (1.0 - smoothstep(0.55, 1.25, wl)) * smoothstep(0.34, 0.66, vn(uv / 3.0 + 51.0) * 0.6 + n4 * 0.4);
    col = mix(col, vec3(0.62, 0.53, 0.385) * (0.8 + 0.4 * n5), salt * 0.75);
    float pebbly = smoothstep(1.9, 0.6, wl);
    col = mix(col, col * (0.6 + 0.85 * smoothstep(0.25, 0.75, vn(uv / 0.22))), pebbly * 0.5);
    float shoreline = 1.0 - smoothstep(0.04, 0.34, wl);
    col *= 1.0 - shoreline * 0.48;
    gRough = mix(gRough, 0.42, shoreline);
    if (vW.y < 0.0) {
      float dp = clamp(-vW.y / 2.2, 0.0, 1.0);
      col = mix(col, vec3(0.20, 0.31, 0.2) * lum(col) * 3.4, smoothstep(0.0, 0.35, dp));
      col *= 1.0 - 0.55 * dp;
      gRough = 0.95;
    }
  }

  #endif
  // 观景道是浅色双车辙，主路标线在分流处保留。
  float offsetLane = 0.0;
  ${spurs.map(({start,end,side}) => `offsetLane += ${side*WIDTH}.0 * smoothstep(${start}.0,${start+RAMP}.0,s) * (1.0-smoothstep(${end-RAMP}.0,${end}.0,s));`).join('\n')}
  float lateral = abs(lat-offsetLane);
  if (abs(offsetLane)>0.01 && lateral<5.0) {
    float split = smoothstep(3.45,4.12,abs(lat)) * (1.0-smoothstep(3.18,4.12,lateral+0.48*(n4-0.5)));
    float sand = lum(texture2D(tGravel,uv/2.7).rgb / M_GRAVEL);
    float rut = 1.0-smoothstep(0.14,0.5,abs(lateral-0.94+(n3-0.5)*0.18));
    col = mix(col,vec3(0.42,0.306,0.181)*(0.51+0.49*sand-0.31*rut+0.22*(n3-0.5)),split);
    bump *= 1.0-0.42*split;
  }
  ${path&&sector==='namco'?`
  float verge=smoothstep(3.65,4.14,abs(lat)+.21*(n4-.5));
  float aggregate=lum(texture2D(tGravel,uv/1.8).rgb / M_GRAVEL);
  vec3 shoulder=mix(vec3(.156,.135,.11),vec3(.28,.234,.18),n2)*clamp(.42+aggregate*.58,.48,1.59);
  col=mix(col,shoulder,verge*.85);
  `:''}
  // 雨后路面变深，积雪优先覆盖路肩并保留车辙。
  ${highlighted?`if(abs(lat)>4.2) {
    col*=mix(vec3(1.),vec3(${({g109:'1.13,1.01,.76',g219:'1.28,.78,.6',g318:'.66,1.15,.72',namco:'.85,1.11,.93',wild:'1.14,1.03,.87',kailash:'.99,.95,.85',everest:'1.17,1.06,.95'})[sector]}),smoothstep(4.2,9.,abs(lat)));
  }`:''}
  ${sector==='g318'?`
    float treeline=smoothstep(4.,8.,abs(lat));
    vec3 forestMeadow=mix(vec3(.055,.086,.024),vec3(.285,.295,.078),smoothstep(.24,.69,n3*.47+n2*.33+n5*.2));
    vec3 wall=mix(vec3(.105,.092,.078),vec3(.28,.25,.22),n4);
    vec3 firGround=mix(forestMeadow,wall,smoothstep(.08,.43,slope+n5*.08));
    col=mix(col,firGround*(.74+.57*lum(gA)+.16*n4),treeline*.94);
    gRough=mix(gRough,.91,treeline);`:''}
  ${path&&sector==='wild'?`
    col=mix(col,vec3(.21,.136,.075)*(.56+.49*lum(gA)+.22*n3),smoothstep(2.8,4.4,abs(lat))*.84);
  `:''}
  float roadWet = wet * (0.68 + 0.32*n4);
  col *= 1.0 - 0.39*roadWet;
  gRough = mix(gRough, 0.23, roadWet);
  if(abs(lat)<4.1) {
    float water = 0.0;
    #ifdef TANGGULA
      float rut = 2.32;
    #else
      float rut = 1.05;
      ${crossings.map(([center,width])=>`water=max(water,1.0-smoothstep(${width*0.65},${width}.0,abs(s-${center}.0+lat*0.7)));`).join('\n      ')}
    #endif
    float puddle = wet*(1.0-smoothstep(3.0,7.0,abs(mod(s+40.0,83.0)-41.5)))
      *(1.0-smoothstep(0.42,1.1,abs(abs(lat)-rut)));
    ${path&&sector==='wild'?`
      ${rutGLSL}
      water=wet*channel*pools;
    `:`water=max(water,0.63*puddle)*(1.0-smoothstep(3.2,4.1,abs(lat)));`}
    if(water>0.0) {
      float ripple=sin(s*8.0+lat*3.0+flowTime*2.7)*cos(lat*14.0+flowTime*1.3);
      float sheen=pow(1.0-abs(normalize(cameraPosition-vW).y),3.0);
      col=mix(col, col*0.24+vec3(0.12,0.21,0.30)*(0.19+sheen+0.065*ripple),water);
      gRough=mix(gRough,0.14,water);
      bump=mix(bump,vec2(0.022*ripple,0.018*sin(lat*11.0+flowTime)),water);
    }
  }
  float coat = flurry * (1.0-smoothstep(0.33,0.73,slope)) * (0.52+0.44*n3);
  float lane = abs(lat);
  #ifdef TANGGULA
    lane = abs(lane-1.74);
  #endif
  coat *= mix(0.09,0.78,smoothstep(0.10,0.37,abs(lane-0.79)));
  #ifdef TANGGULA
    coat *= mix(0.24,1.0,smoothstep(0.15,0.41,abs(lane-1.74)));
  #endif
  ${typeof __FULL__!=='undefined'&&__FULL__?'col=mix(col,vec3(.78,.87,.98)*(.48+.69*lum(texture2D(tSnow,uv/5.).rgb)),coat);':'col=mix(col,vec3(.69,.78,.92),coat);'}
  ${path&&sector==='wild'?`if(abs(lat)<3.65){
    ${rutGLSL}
    float rim=exp(-pow(abs(wheelGap-.27)*13.,2.));
    float frost=smoothstep(.02,.65,flurry)*smoothstep(.18,.82,.6*n2+.31*n4+.32*channel);
    float glaze=frost*clamp(.96*channel+.23*rim+.12*ridge,0.,1.);
    col=mix(col,vec3(.54,.64,.72)*(.64+.42*n5),glaze);
    gRough=mix(gRough,.24,glaze);
    bump*=1.-glaze*.67;
  }`:''}
  // Wind-sorted mineral grains, with damp crevices and drier exposed peaks.
  if(dist<37.0){
    vec2 grain=texture2D(tNoise,(rot(uv)*21.+n3*.6)/256.).rg-.5;
    float grit=lum(texture2D(tGravel,rot(uv)*1.58).rgb/M_GRAVEL)-1.;
    float mask=(1.-smoothstep(11.,37.,dist))*(1.-coat);
    #ifdef TANGGULA
      mask*=mix(.36,1.,smoothstep(3.15,4.8,abs(lat)));
    #endif
    col*=1.+mask*clamp(.18*grit+.085*grain.x-.08*wet,-.26,.29);
    bump+=grain*.125*mask*(1.-wet*.8);
    gRough=clamp(gRough+mask*grain.y*.12,.08,1.);
  }
  ${path&&isPass?`if(abs(lat)>3.75&&abs(offsetLane)<.1){
    float grain=lum(texture2D(tGravel,uv/2.1).rgb/M_GRAVEL);
    float edge=smoothstep(3.78,4.53,abs(lat)+.36*(n4-.5));
    vec3 ballast=vec3(.23,.174,.117)*(.57+.52*grain+.24*n3);
    ballast*=.63+.48*n4;
    float verge=smoothstep(4.6,7.7,abs(lat)+(n2-.5)*1.5+n3+n5*.62);
    ballast=mix(ballast,vec3(.15,.127,.064)*(.47+grain*.86),verge);
    float worn=texture2D(tNoise,(uv/1.1+7.)/256.).r;
    vec3 looseEdge=vec3(.185,.143,.106)*(.62+.43*worn)*(.59+.58*grain);
    ballast=mix(ballast,looseEdge,smoothstep(4.27,5.42,abs(lat)));
    ballast=mix(ballast,vec3(.296,.263,.221)*(.31+.61*grain+.27*worn),patinaField.x*.78);
    ballast*=mix(vec3(1.),vec3(.65,1.02,.59),patinaField.z*verge);
    ballast*=1.-.38*wet;
    ballast=mix(ballast,vec3(.72,.78,.84),coat);
    col=mix(col,ballast,edge);
  }`:''}
  ${path&&sector==='g219'?`if(abs(lat)>3.69){
    float sel=smoothstep(3.71,4.32,abs(lat)+.11*(n5-.5));
    vec3 chip=texture2D(tGravel,uv*.84).rgb/M_GRAVEL;
    col=mix(col,vec3(.254,.238,.207)*chip*(.78+.39*n4)*(1.-.42*wet),sel*.73*(1.-coat));
  }`:''}
  ${path&&sector==='g219'?route.sheet.ranges.ways.filter(w=>w.kind==='tunnel').map(w=>{
    const lo=route.station(w.start),hi=route.station(w.end);
    return `col*=1.-.60*smoothstep(${lo.toFixed(2)},${(lo+7).toFixed(2)},s)*(1.-smoothstep(${(hi-7).toFixed(2)},${hi.toFixed(2)},s));`;
  }).join('\n'):''}
  ${path&&sector==='wild'?`
  float core=smoothstep(1.06,3.86,abs(lat)+.62*(n2-.5));
  float sweep=smoothstep(.28,.77,.56*n1+.27*n2+.17*n3);
  vec3 dust=vec3(.282,.236,.183)*(.46+.57*n4+.39*n3);
  col=mix(col,dust*(1.-.48*wet),(.16+.52*core)*patinaField.x*sweep*(1.-coat));
  col*=mix(vec3(1.),vec3(.79,1.13,.67),core*patinaField.z*(1.-coat));
  `:''}
  diffuseColor.rgb = col;
  gNw = normalize(ng + vec3(bump.x, 0.0, -bump.y) * 0.85 + rockOff);
}
`;

function makeTerrainMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0, envMapIntensity: 0 });
  if (isPass) m.defines.TANGGULA = 1;
  if (isGlacier && sector!=='g318') m.defines.GLACIER = 1;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aData;\nvarying vec3 vW;\nvarying vec3 vNw;\nvarying vec4 vData;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vW = (modelMatrix * vec4(transformed, 1.0)).xyz;
// 让远处其他路段的山体沉入全景山脚，避免雾化的近景轮廓遮掉雪峰。
transformed.y -= max(0.0, vW.y - cameraPosition.y - 6.0)
  * smoothstep(540.0, 1460.0, length(vW.xz - cameraPosition.xz));
vNw = normalize(mat3(modelMatrix) * objectNormal);
vData = aData;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${TERRAIN_PARS}`)
      .replace('#include <map_fragment>', TERRAIN_ALBEDO)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(gNw, 0.0)).xyz);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
float cloudFactor = cloudShade(vW);
reflectedLight.directDiffuse *= cloudFactor;
reflectedLight.directSpecular *= cloudFactor;
reflectedLight.directDiffuse *= mix(1.,vData.z,clamp(solar.y*.85,0.,.63)) * vec3(1.08, 0.99, 0.86);
reflectedLight.directSpecular *= vData.z * 0.35;
reflectedLight.indirectDiffuse *= vData.y * vec3(1.05, 0.99, 0.92);
reflectedLight.directDiffuse *= mix(1.0, vData.y, 0.45);`);
  };
  if(path){
    const hook=m.onBeforeCompile;
    m.onBeforeCompile=(sh,r)=>{
      hook(sh,r);
      sh.vertexShader='attribute vec3 aField;varying vec3 patinaField;attribute float aStation;varying float station;\n'+sh.vertexShader
        .replace(/transformed.y -= max[\s\S]*?;/,'station=aStation;patinaField=aField;');
      sh.fragmentShader='varying vec3 patinaField;varying float station;\n'+sh.fragmentShader.replace('float s = -vW.z;', 'float s = station;');
    };
  }
  m.customProgramCacheKey = () => path?'survey-road':'ct-terrain';
  return m;
}

/* ------------------------------------------------------------------ 地面网格 */

const SUN = new THREE.Vector3(-0.8, 0.53, 0.38).normalize();

function bakeLighting(st) {
  const { rows, nc, x, h, ds } = st;
  const ao = new Float32Array(rows * nc), sun = new Float32Array(rows * nc), nor = new Float32Array(rows * nc * 3);
  const hl = Math.hypot(SUN.x, SUN.z);
  const sx = SUN.x / hl, sz = SUN.z / hl, rise = SUN.y / hl;
  const far = st.name.startsWith('far');
  const mid = st.name.startsWith('mid');
  const steps = far ? [12, 28, 60, 120] : mid ? [3, 7, 15, 30, 60, 110] : [0.7, 1.8, 4, 9, 20, 45, 90];
  const radii = far ? [16] : mid ? [3, 10] : [0.8, 3.5, 12];
  const base = far ? 8 : mid ? 1.5 : 0.4;
  for (let i = 0; i < rows; i++) {
    const z = -(S0 + i * ds);
    for (let j = 0; j < nc; j++) {
      const k = i * nc + j, px = x[k], y = h[k];
      const e = Math.max(far ? 8 : 0.3, Math.min(base * 2, j ? st.cols[j] - st.cols[j - 1] : st.cols[1] - st.cols[0]));
      let nx, nz, occ = 0;
      if (!isPass && j && j < nc - 1 && i && i < rows - 1) {
        // 网格随路线横向平移。沿列的高差要扣除横坡引起的分量。
        nx = (h[k - 1] - h[k + 1]) / (x[k + 1] - x[k - 1]);
        nz = (h[k + nc] - h[k - nc] + nx * (x[k + nc] - x[k - nc])) / (2 * ds);
        const dj = Math.min(j, nc - 1 - j, mid || far ? 1 : 4);
        occ = clamp((h[k - dj] + h[k + dj] - 2*y) / (x[k + dj] - x[k - dj]), 0, 0.55);
      } else {
        nx = (gridHeight(px - e, z) - gridHeight(px + e, z)) / (2 * e);
        nz = (gridHeight(px, z - e) - gridHeight(px, z + e)) / (2 * e);
        for (const r of radii) {
          const avg = (gridHeight(px - r, z) + gridHeight(px + r, z) + gridHeight(px, z - r) + gridHeight(px, z + r)) / 4;
          occ += clamp((avg - y) / r, 0, 0.6);
        }
      }
      const il = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
      nor[k * 3] = nx * il;
      nor[k * 3 + 1] = il;
      nor[k * 3 + 2] = nz * il;

      ao[k] = clamp(1 - occ * (far ? 1.6 : 0.95), 0.4, 1);

      let sh = 0;
      if (!isPass && Math.abs(st.cols[j]) < 6 && (z > -4700 || (z < -7500 && z > -13800))) {
        sun[k] = 1;
        continue;
      }
      for (const t of steps) {
        const over = gridHeight(px + sx * t, z + sz * t) - (y + rise * t);
        if (over > -0.02 * t) sh = Math.max(sh, clamp((over + 0.02 * t) / (0.07 * t + 0.08), 0, 1));
      }
      sun[k] = 1 - sh * 0.92;
    }
  }
  st.ao = ao;
  st.sun = sun;
  st.nor = nor;
}

/** 石块脚下的接触阴影 / 背光投影，写进地面顶点 */
function splatShadow(cx, cz, r) {
  const st = strips.fine;
  const s = -cz;
  const hl = Math.hypot(SUN.x, SUN.z);
  const i0 = Math.max(0, Math.floor((s - r * 3 - S0) / st.ds)), i1 = Math.min(st.rows - 1, Math.ceil((s + r * 3 - S0) / st.ds));
  for (let i = i0; i <= i1; i++) {
    const z = -(S0 + i * st.ds);
    for (let j = 0; j < st.nc; j++) {
      const k = i * st.nc + j;
      const dx = st.x[k] - cx, dz = z - cz;
      if (Math.abs(dx) > r * 3) continue;
      const contact = gauss(Math.hypot(dx, dz), r * 1.15);
      st.ao[k] *= 1 - 0.42 * contact;
      const ox = dx + (SUN.x / hl) * r * 0.9, oz = dz + (SUN.z / hl) * r * 0.9;
      st.sun[k] *= 1 - 0.55 * gauss(Math.hypot(ox, oz), r * 1.05);
    }
  }
}

/** 左侧山坡的基岩出露区（与 leftLand 的岩层台阶同一掩码） */
function rockMask(x, z, p) {
  if (p > -13) return 0;
  return smooth(0.02, 0.42, fbm(x / 75 + 11, z / 75, 2)) * smooth(13, 34, -p);
}

function chunkGeometry(st, i0, i1) {
  const { nc, ds } = st;
  const rows = i1 - i0 + 1, n = rows * nc;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), data = new Float32Array(n * 4);
  let p = 0;
  for (let i = i0; i <= i1; i++) {
    const s = S0 + i * ds;
    const slope = (roadX(s + 1) - roadX(s - 1)) / 2;
    const cosT = 1 / Math.sqrt(1 + slope * slope);
    for (let j = 0; j < nc; j++, p++) {
      const k = i * nc + j;
      pos[p * 3] = st.x[k];
      pos[p * 3 + 1] = st.h[k];
      pos[p * 3 + 2] = -s;
      nor[p * 3] = st.nor[k * 3];
      nor[p * 3 + 1] = st.nor[k * 3 + 1];
      nor[p * 3 + 2] = st.nor[k * 3 + 2];
      data[p * 4] = st.cols[j] * cosT;
      data[p * 4 + 1] = st.ao[k];
      data[p * 4 + 2] = st.sun[k];
      data[p * 4 + 3] = rockMask(st.x[k], -s, st.cols[j] * cosT);
    }
  }
  const attrs = {
    position: new THREE.BufferAttribute(pos, 3),
    normal: new THREE.BufferAttribute(nor, 3),
    aData: new THREE.BufferAttribute(data, 4),
  };
  const spans = [];
  const make = (stride) => {
    const idx = new Uint16Array((rows - 1) * (nc - 1) * 6);
    let c = 0;
    for (let r = 0; r < rows - 1; r += stride) {
      if (st.name !== 'fine' && (r * ds) % CHUNK === 0) {
        // Four adjacent strips can share a draw. Keep the original 128 m
        // visibility boundary, including underwater holes in the index stream.
        const box = new THREE.Box3(), v = new THREE.Vector3();
        const end = (r + CHUNK / ds + 1) * nc;
        for (let j = r * nc; j < end; j++) box.expandByPoint(v.fromArray(pos, 3 * j));
        spans.push({start:c, box:box.expandByScalar(.1)});
      }
      const r2 = Math.min(rows - 1, r + stride);
      for (let j = 0; j < nc - 1; j++) {
        const a = r * nc + j, b = a + 1, d = r2 * nc + j, e = d + 1;
        // 深水湖床看不见，直接剔除
        if (pos[a * 3 + 1] < -5 && pos[b * 3 + 1] < -5 && pos[d * 3 + 1] < -5 && pos[e * 3 + 1] < -5) continue;
        idx[c++] = a; idx[c++] = b; idx[c++] = d; // 行向 -z、列向 +x：法线朝上
        idx[c++] = d; idx[c++] = b; idx[c++] = e;
      }
    }
    const g = new THREE.BufferGeometry();
    for (let i=0;i<spans.length;i++)spans[i].end=spans[i+1]?.start ?? c;
    for (const key in attrs) g.setAttribute(key, attrs[key]);
    g.setIndex(new THREE.BufferAttribute(idx.slice(0, c), 1));
    g.computeBoundingSphere();
    return g;
  };
  return { spans, full: make(1), half: st.name === 'fine' ? make(2) : null,
    distant: st.name === 'fine' ? make(4) : null };
}

/* ------------------------------------------------------------------ 石块与草 */

function rockGeometry(detail, seed, flat) {
  const r = mulberry32(seed);
  const g = new THREE.IcosahedronGeometry(1, detail);
  const planes = [];
  for (let i = 0; i < 9; i++) {
    const n = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize();
    planes.push({ n, d: 0.55 + r() * 0.35 });
  }
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + noise(v.x * 1.7 + seed, v.y * 1.7 + v.z) * 0.32 + noise(v.z * 4.1, v.x * 4.1 - v.y * 3 + seed) * 0.11;
    v.multiplyScalar(k);
    for (const pl of planes) {
      const over = v.dot(pl.n) - pl.d;
      if (over > 0) v.addScaledVector(pl.n, -over * 0.93);
    }
    v.y *= flat;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function makeRockMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0, flatShading: true });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;\nvarying float vBase;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 wp_ = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
wp_ = instanceMatrix * wp_;
#endif
vW = (modelMatrix * wp_).xyz;
vBase = position.y;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
${cloudGLSL}
uniform sampler2D tRock, tRockN, tScree, tNoise;
varying vec3 vW;
varying float vBase;
${MEANS}`)
      .replace('#include <map_fragment>', `
vec3 fn = normalize(cross(dFdx(vW), dFdy(vW)));
vec3 bw = pow(abs(fn), vec3(3.0)); bw /= bw.x + bw.y + bw.z;
vec3 tx = texture2D(tRock, vW.zy / 2.3).rgb * bw.x + texture2D(tRock, vW.xz / 2.3).rgb * bw.y + texture2D(tRock, vW.xy / 2.3).rgb * bw.z;
tx /= M_ROCK;
float l = dot(tx, vec3(0.3, 0.6, 0.1));
vec3 grit = texture2D(tScree, (vW.xz + vW.y * 0.7) / 1.3).rgb / M_SCREE;
float nz = texture2D(tNoise, vW.xz / 90.0 + vW.y / 37.0).r;
diffuseColor.rgb *= mix(1.0,cloudShade(vW),0.67);
diffuseColor.rgb *= mix(vec3(l), tx, 0.3) * mix(vec3(1.0), grit, 0.4);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.34, 0.22, 0.11) * l, smoothstep(0.45, 0.95, fn.y) * smoothstep(0.35, 0.75, nz) * 0.6);
diffuseColor.rgb *= mix(0.5, 1.0, smoothstep(-0.35, 0.2, vBase));`)
      .replace('#include <normal_fragment_maps>', `
{
  vec2 rn = texture2D(tRockN, (vW.xz + vW.y * 0.6) / 1.4).xy * 2.0 - 1.0;
  normal = normalize(normal + (viewMatrix * vec4(rn.x, rn.y * 0.5, -rn.y, 0.0)).xyz * 0.55);
}`);
  };
  m.customProgramCacheKey = () => 'ct-rock';
  return m;
}

function tuftGeometry(blades, seed, widthMul) {
  const r = mulberry32(seed);
  const pos = [], nor = [], col = [], indices = [];
  const base = new THREE.Color().setRGB(0.13, 0.085, 0.032), tip = new THREE.Color().setRGB(0.72, 0.52, 0.19);
  const c = new THREE.Color();
  for (let b = 0; b < blades; b++) {
    const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * 0.17;
    const bx = Math.cos(a) * rad, bz = Math.sin(a) * rad;
    const lean = 0.08 + r() * 0.5, dirA = a + (r() - 0.5) * 1.2;
    const lx = Math.cos(dirA), lz = Math.sin(dirA);
    const h = 0.2 + r() * 0.3, w = (0.0045 + r() * 0.004) * widthMul;
    const px = -lz * w, pz = lx * w;
    const shade = 0.75 + r() * 0.5;
    const pts = [0, 0.4, 0.75, 1].map((t) => ({
      t,
      x: bx + lx * lean * h * t * t * 1.4,
      y: h * (t - 0.22 * lean * t * t * t),
      z: bz + lz * lean * h * t * t * 1.4,
      w: 1 - t * 0.85,
    }));
    const push = (q, side) => {
      pos.push(q.x + px * q.w * side, q.y, q.z + pz * q.w * side);
      const nl = Math.hypot(lx * 0.45, 1, lz * 0.45);
      nor.push((lx * 0.45) / nl, 1 / nl, (lz * 0.45) / nl);
      c.copy(base).lerp(tip, Math.pow(q.t, 0.7)).multiplyScalar(shade);
      col.push(c.r, c.g, c.b);
    };
    const start = pos.length / 3;
    for (let i = 0; i < 3; i++) {
      push(pts[i], -1); push(pts[i], 1);
      const v = start + 2 * i;
      indices.push(v, v + 1, v + 2);
      if (i < 2) indices.push(v + 2, v + 1, v + 3);
    }
    push(pts[3], -1);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

function makeGrassMaterial(uniforms) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  vec2 ip = instanceMatrix[3].xz;
  float gust = 0.55 + 0.45 * sin(uTime * 0.7 + ip.x * 0.045 + ip.y * 0.061);
  float sway = (sin(uTime * 2.3 + ip.x * 0.8 + ip.y * 0.6 + position.x * 9.0) * 0.35 + 0.8) * gust;
  float k = position.y * position.y * 0.3;
  transformed.x += sway * k;
  transformed.z += sway * k * 0.35;
}
#endif`);
    // 双面草叶不翻转法线，避免背面发黑
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'ct-grass';
  return m;
}

const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
const tmpP = new THREE.Vector3(), tmpS = new THREE.Vector3();

class Scatter {
  constructor() { this.map = new Map(); }
  add(chunk, kind, x, y, z, sx, sy, sz, yaw, tiltX, tiltZ, color) {
    const key = `${chunk}|${kind}`;
    let e = this.map.get(key);
    if (!e) this.map.set(key, (e = { chunk, kind, m: [], c: [] }));
    tmpE.set(tiltX, yaw, tiltZ);
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
    e.m.push(...tmpM.elements);
    e.c.push(color[0], color[1], color[2]);
  }
}

function instanced(geo, mat, e) {
  const n = e.m.length / 16;
  const mesh = new THREE.InstancedMesh(geo, mat, n);
  mesh.instanceMatrix.array.set(e.m);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(e.c), 3);
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

const ROCK_COLORS = [
  [0.13, 0.095, 0.072], [0.2, 0.138, 0.09], [0.29, 0.185, 0.102], [0.4, 0.27, 0.145], [0.5, 0.36, 0.2],
];

function rockColor(r, darkBias) {
  const c = ROCK_COLORS[Math.min(4, Math.floor(Math.pow(r(), darkBias) * 5))];
  const k = 0.82 + r() * 0.36;
  return [c[0] * k, c[1] * k, c[2] * k];
}

function roadFrame(s) {
  const slope = (roadX(s + 1) - roadX(s - 1)) / 2;
  return { rx: roadX(s), cosT: 1 / Math.sqrt(1 + slope * slope) };
}

const DETAIL = 64; // 细节分块长度

// 只预建参与碰撞的路肩石块。装饰物按块独立取种，倒车、重开时位置不变。
function scatter(chunk = null) {
  const out = new Scatter();
  const obstacles = [];
  const r = mulberry32(chunk === null ? 4242 : 27183 + chunk);
  const S_MIN = chunk === null ? 0 : chunk * DETAIL;
  const S_MAX = chunk === null ? 0 : S_MIN + DETAIL;
  const chunkOf = (s) => Math.floor(s / DETAIL);
  const at = (s, p) => {
    const f = roadFrame(s);
    const x = f.rx + p / f.cosT, z = -s;
    return { x, z, y: gridHeight(x, z) };
  };
  const slopeAt = (x, z, e) => Math.hypot(gridHeight(x + e, z) - gridHeight(x - e, z), gridHeight(x, z + e) - gridHeight(x, z - e)) / (2 * e);
  const rock = (s, p, size, kind, darkBias, sink = 0.22, flat = 1) => {
    if (Math.abs(p-spurOffset(s)) < 4.6+size && spurOffset(s)) return null;
    const q = at(s, p);
    if (q.y < -0.25 || onDeck(s,q.x,size)) return null;
    const sx = size * (0.75 + r() * 0.6), sy = size * (0.6 + r() * 0.55) * flat, sz = size * (0.75 + r() * 0.6);
    out.add(chunkOf(s), kind, q.x, q.y + sy * (0.5 - sink), q.z, sx, sy, sz, r() * 6.283, (r() - 0.5) * 0.45, (r() - 0.5) * 0.45, rockColor(r, darkBias));
    return q;
  };

  for (let s = S_MIN; s < S_MAX; s += 1) {
    const ry = roadY(s);
    const sh = isPass || s > 2530 ? Infinity : shoreDist(s, ry);
    // 碎石：路肩密、路中脊零星
    for (let i = 0; i < (s < 2530 ? 17 : 8); i++) {
      const side = r() < 0.5 ? -1 : 1;
      const u = r();
      const p = side * (i < 9 ? 3.05 + Math.abs(r() + r() - 1) * 3.0 + u * 0.4 : 4.5 + u * u * 11);
      const size = 0.022 + Math.pow(r(), 3.2) * 0.14;
      if (!isPass || Math.abs(p) > 3.98) rock(s + r(), p, size, 'pebble' + (i % 3), 0.7, 0.3, 0.8);
    }
    for (let i = 0; !isPass && i < 3; i++) {
      const p = r() < 0.6 ? (r() - 0.5) * 0.9 : (r() < 0.5 ? -1 : 1) * (1.7 + r() * 1.5);
      rock(s + r(), p, 0.018 + r() * r() * 0.035, 'pebble' + i, 0.7, 0.35, 0.75);
    }

    // 石堆簇
    if (r() < 0.55) {
      const side = r() < 0.5 ? -1 : 1;
      const pc = 13.5 + Math.pow(r(), 1.8) * 85;
      const n = 2 + (r() * 9) | 0;
      const sc = s + r();
      const big = 0.18 + r() * r() * 0.65;
      for (let i = 0; i < n; i++) {
        const size = i === 0 ? big : big * (0.15 + r() * 0.5);
        const p = side * Math.max(12.8, pc + (r() - 0.5) * 6);
        if (side > 0 && p > sh + 6) continue;
        rock(sc + (r() - 0.5) * 5, p, size, 'stone' + ((r() * 3) | 0), 1.1);
      }
    }
    // 近路肩小石（4.8~12m，低矮，不参与碰撞）
    for (let i = 0; i < 2; i++) {
      if (r() < 0.6) rock(s + r(), (r() < 0.5 ? -1 : 1) * (4.8 + r() * 8), 0.09 + r() * r() * 0.15, 'stone' + ((r() * 3) | 0), 1.0, 0.3, 0.8);
    }
    // 湖岸乱石
    if (Number.isFinite(sh) && noise(s / 46, 12.2) > -0.15 && r() < 0.7) {
      for (let i = 0; i < 3; i++) {
        const p = Math.max(13, sh - 3 + (r() - 0.5) * 9);
        rock(s + r() * 2, p, 0.14 + Math.pow(r(), 3) * 1.0, 'stone' + ((r() * 3) | 0), 1.7);
      }
    }
    // 左侧岩石露头 / 巨砾
    for (let i = 0; i < 2; i++) {
      if (r() > 0.34) continue;
      const p = -(15 + Math.pow(r(), 1.5) * 230);
      const q = at(s, p);
      const steep = slopeAt(q.x, q.z, 2.5);
      const rocky = fbm(q.x / 62 + 3, q.z / 62, 2);
      if (steep < 0.3 && rocky < 0.22) continue;
      const n = 2 + ((r() * 7) | 0);
      const big = 0.55 + r() * r() * (p < -45 ? 2.4 : 1.2);
      for (let k = 0; k < n; k++) {
        const size = k === 0 ? big : big * (0.25 + r() * 0.55);
        rock(s + (r() - 0.5) * big * 3.4, Math.min(-(13 + size * 1.6), p + (r() - 0.5) * big * 3.2), size, 'boulder' + ((r() * 3) | 0), 1.6, 0.34, 0.85);
      }
    }
  }

  // 路肩大石（有碰撞）：垂距保证 |p|-r >= 5.3，且在车辆可达的 ±12m 内
  for (let s = 26; chunk === null && s < LENGTH; s += 11 + r() * 20) {
    const side = r() < 0.5 ? -1 : 1;
    const size = 0.48 + r() * r() * 0.5;
    const radius = size * 0.95;
    const p = side * (5.3 + radius + r() * Math.max(0, 10.8 - 5.3 - radius));
    const q = at(s, p);
    if (q.y < 0.25 || Math.abs(p-spurOffset(s)) < 5.4+radius && spurOffset(s)) continue;
    out.add(chunkOf(s), 'block' + ((r() * 3) | 0), q.x, q.y + size * 0.3, q.z, size, size * (0.72 + r() * 0.3), size, r() * 6.283, (r() - 0.5) * 0.25, (r() - 0.5) * 0.25, rockColor(r, 1.3));
    obstacles.push({ x: q.x, z: q.z, r: radius });
    splatShadow(q.x, q.z, size);
    for (let k = 0; k < 6; k++) {
      const pk = p + side * (r() * 1.3) + (r() - 0.5);
      if (Math.abs(pk) > 5) rock(s + (r() - 0.5) * 2.6, pk, 0.06 + r() * 0.13, 'stone' + ((r() * 3) | 0), 1.2);
    }
  }

  // 草簇
  const g = mulberry32(999 + chunk);
  for (let s = S_MIN; s < S_MAX; s += 1) {
    if (isPass && (s > 14100 || g() < 0.18)) continue;
    const sh = isPass || s > 2530 ? Infinity : shoreDist(s, roadY(s));
    const w = landscape(s);
    const pasture = w[5] + (isPass ? 0 : w[1]) > 0.5;
    const density = isPass ? (w[1] + w[5] > 0.5 ? 76 : 6) : s < 2530 ? 76 : pasture ? 92 : (w[4] + w[7] > 0.5 ? 2 : 19);
    for (let i = 0; i < density; i++) {
      const side = g() < 0.5 ? -1 : 1;
      const u = g();
      const p = side * (4.15 + u * u * (i < 48 ? 24 : 68) + g() * 0.8);
      if (side > 0 && p > sh - 1) continue;
      const sj = s + g();
      if (Math.abs(p-spurOffset(sj))<4.1) continue;
      const q = at(sj, p);
      if(onDeck(sj,q.x))continue;
      const repairMask = noise(q.x / 13, q.z / 13) * 0.6 + noise(q.x / 4.2, q.z / 4.2) * 0.45;
      if (repairMask < -0.14 + g() * 0.5 && !(Math.abs(p) < 6.5 && g() < 0.1)) continue;
      if (q.y < 0.28) continue;
      if (slopeAt(q.x, q.z, 0.8) > 0.75) continue;
      const k = 0.55 + g() * 0.8 + Math.max(0, repairMask) * 0.55;
      const wet = g();
      const col = wet < 0.12 ? [0.62, 0.72, 0.55] : wet < 0.55 ? [1.08, 1.0, 0.82] : wet < 0.86 ? [0.95, 0.82, 0.62] : [1.3, 1.22, 1.05];
      if (pasture) { col[0] *= 0.64; col[1] *= 1.16; col[2] *= 0.74; }
      const kk = Math.abs(p) < 5.2 ? k * 0.55 : k;
      out.add(chunkOf(sj), 'grass', q.x, q.y - 0.02, q.z, kk, kk * (0.8 + g() * 0.45), kk, g() * 6.283, 0, 0, col);
    }
  }
  return { out, obstacles };
}

/* ------------------------------------------------------------------ 水面 */

function makeWaterMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: Object.assign(THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uniforms),
    fog: true,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */`
attribute float aDepth;
varying vec3 vW;
varying float vDepth;
#include <fog_pars_vertex>
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  vDepth = aDepth;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`,
    fragmentShader: /* glsl */`
uniform sampler2D tWave, tNoise, tPano;
uniform sampler2D tBed;
uniform float uTime, uHasPano, daylight, rainfall;
uniform float flurry;
${skyGLSL}
uniform vec3 uSun;
uniform sampler2D reflected;
uniform mat4 reflectPV;
uniform float reflectAmount;
varying vec3 vW;
varying float vDepth;
#include <common>
#include <fog_pars_fragment>

vec2 wave(vec2 p, float scale, vec2 vel) {
  return texture2D(tWave, p / scale + vel * uTime / scale).xy * 2.0 - 1.0;
}

vec3 sky(vec3 d) {
  vec3 color = mix(vec3(0.52, 0.6, 0.66), vec3(0.09, 0.22, 0.45), pow(clamp(d.y, 0.0, 1.0), 0.5));
  if (uHasPano > 0.5) {
    vec2 uv = vec2(fract(0.5 + atan(d.x, -d.z) / 6.2831853), 0.5 + asin(clamp(d.y, -1.0, 1.0)) / 3.14159265);
    uv = skyUV(uv);
    color = skyLight(d,uv.x,textureLod(tPano, uv, 1.0).rgb);
  }
  return color;
}

void main() {
  vec2 p = vW.xz;
  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  vec3 V = toCam / dist;

  // 风斑：阵风掠过处波纹更密更暗，其余近镜面
  float gust = texture2D(tNoise, (p + vec2(uTime * 2.2, uTime * 0.8)) / vec2(9000.0, 3400.0)).g * 0.65
             + texture2D(tNoise, (p.yx + uTime * 1.3) / 2300.0).b * 0.35;
  float waveGain = .21 + smoothstep(.38,.66,gust) + .33*rainfall;
  // Use the same moving front as the cloud shadows. The small chop travels
  // across the main swell and gradually dies down in shallow water.
  p-=wind*.063;
  float shoal=1.-smoothstep(.1,1.56,vDepth);
  vec2 g = wave(p, 9.0, vec2(0.55, 0.22)) * 0.55
         + wave(vec2(p.y, -p.x), 3.4, vec2(-0.16, 0.34)) * 0.4
         + wave(p, 31.0, vec2(0.9, 0.5)) * 0.35
         + wave(p, 1.15, vec2(0.14, -0.09)) * 0.22 * (1.0 - smoothstep(25.0, 90.0, dist));
  g *= .129 * waveGain * (1.-.54*shoal) * mix(1.0, 0.45, smoothstep(120.0, 700.0, dist));
  // A long wind-driven train crosses the shoal at a shallow angle. Filter
  // the shorter component before it reaches the subpixel range.
  float phase=dot(vW.xz,vec2(.62,3.06))+uTime*2.19+gust*4.;
${path&&['g219','namco'].includes(sector)?`
  // Break up the periodic specular bands on long sightlines. Fade the
  // short wavelets out as their period drops below two screen pixels.
  phase+=5.*texture2D(tNoise,vW.xz/1560.).g;
  float footprint=fwidth(phase);
  float swell=.048*sin(phase)*(1.-smoothstep(.55,2.8,footprint))
    +.031*cos(phase*1.7+.47*vW.x-uTime*1.54)*(1.-smoothstep(.35,1.67,footprint));
  `:`float swell=.062*sin(phase)+.043*cos(phase*1.7+.47*vW.x-uTime*1.54);`}
  g+=vec2(.18,1.)*swell*(.5+.59*waveGain)*(1.-smoothstep(38.,185.,dist));
  // Expanding capillary waves where rain strikes the nearby lake.
  if(rainfall>.01 && dist<76.){
    vec2 cell=p*3.8;
    vec2 drift=texture2D(tNoise,(floor(cell)+.5)/256.).rg;
    float age=fract(uTime*1.82+drift.r);
    vec2 delta=fract(cell)-.5-(drift-.5)*.32;
    float ring=length(delta)-.36*age;
    g+=delta*(sin(ring*65.)*exp(-ring*ring*156.)*(1.-age)*rainfall*.9*(1.-smoothstep(12.,76.,dist)));
  }
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));

  float ndv = max(dot(n, V), 0.02);
  vec3 R = reflect(-V, n);
  R.y = abs(R.y) + 0.006;
  R = normalize(R);
  float F = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  F = clamp(F * 0.95 + 0.025, 0.0, 0.6);

  float runup=.065*sin(vDepth*15.-uTime*2.6+g.x*13.+p.y*.17)*shoal;
  float depth = max(vDepth+runup, 0.0);
  float shimmer = texture2D(tNoise, p / 1900.0).r;
  vec3 body = mix(vec3(0.07, 0.40, 0.31), vec3(0.004, 0.19, 0.215), smoothstep(0.15, 2.2, depth));
  body = mix(body, vec3(0.002, 0.082, 0.16), smoothstep(2.0, 6.0, depth + (shimmer - 0.5) * 2.0));
  ${isGlacier && sector!=='g318' ? 'body = mix(body,vec3(0.075,0.51,0.59),0.61);' : ''}
  float sandbar = texture2D(tNoise,p/42.+g*.08).g;
  body=mix(body,vec3(.30,.44,.31)*(.54+sandbar*.68),.48*(1.-smoothstep(.13,1.32,depth)));
  ${path&&sector==='namco'?`
    body=mix(vec3(.024,.20,.26),vec3(.004,.072,.209),smoothstep(.06,3.,depth+shimmer*.5));
    body*=.88+.21*shimmer+.08*sandbar;
  `:''}
  body *= (0.9 + 0.22 * gust) * cloudShade(vW);

  vec3 refl = sky(R) * vec3(0.72, 0.87, 0.98);
  if(reflectAmount>.5) {
    vec4 clip=reflectPV*vec4(vW,1.);
    vec2 q=.5+.5*clip.xy/max(.001,clip.w)+g*vec2(.11,.29);
    vec2 edge=min(q,1.-q);
    float valid=smoothstep(0.,.06,min(edge.x,edge.y))*step(0.,clip.w);
    refl=mix(refl,texture2D(reflected,q).rgb*vec3(.72,.88,.98),valid*.93);
  }
  ${path&&sector==='g219'?`
  body=mix(vec3(.045,.281,.27),vec3(.012,.084,.228),smoothstep(.18,3.83,depth+.67*(shimmer-.5)))*cloudShade(vW);
  `:''}
  float a = clamp(smoothstep(0.0, 1.5, depth) * 0.86 + 0.08, 0.0, 0.95);
  a *= smoothstep(0.0, 0.07, depth);
  if(depth<1.6 && dist<160.) {
    vec2 bedUV=(vW.xz+g*(.09+.21*depth))*.71;
    vec3 bottom=texture2D(tBed,bedUV).rgb;
    float caustic=pow(clamp(1.-abs(g.x*13.+g.y*7.+.27*sin(depth*18.)),0.,1.),5.);
    vec3 transmission=exp(-vec3(1.17,.55,.44)*depth/max(.38,ndv));
    vec3 bed=bottom*vec3(.9,1.16,1.24)*(.98+.45*caustic*(1.-cover));
    body=mix(body,bed,transmission*(1.-smoothstep(85.,160.,dist)));
    a*=.51+.49*smoothstep(.07,1.4,depth);
  }
  ${path&&sector==='namco'?`
  // Calibrated against the blue leeward water in 56977696 and 56977703.
  float glint=smoothstep(.035,.105,abs(g.y+.22*g.x));
  refl*=mix(vec3(.25,.49,.75),vec3(.91,1.,1.06),glint);
  refl=mix(refl,vec3(.016,.115,.31),.36*(1.-glint)*(1.-cover));
  a=max(a,smoothstep(.012,.59,depth)*.79);
  `:''}
  ${path&&sector==='g219'?'a=max(a,smoothstep(.01,.81,depth)*.89);F*=.74;':''}
  ${path&&['namco','g219'].includes(sector)?`
    // Clear views show a distinct cyan shelf then a cobalt basin. Overcast
    // road photos lose most chroma even at comparable incidence angles.
    float cloudBank=smoothstep(.16,.84,cover);
    float shelf=smoothstep(.2,4.5,depth+1.1*(sandbar-.5)+.63*(shimmer-.5));
    vec3 band=mix(vec3(.028,.28,.239),vec3(.006,.087,.207),shelf);
    body=mix(body,band*(.72+.43*shimmer)*cloudShade(vW),smoothstep(.37,1.64,depth)*.71);
    body=mix(body,vec3(.084,.106,.11)*(.83+.33*shimmer),cloudBank*.86);
    refl*=mix(vec3(.53,.79,.97),vec3(.81,.82,.8),cloudBank);
    F*=.78+.22*cloudBank;
  `:''}
  float Fe = F * smoothstep(0.0, 0.12, depth);
  float alpha = 1.0 - (1.0 - a) * (1.0 - Fe);
  vec3 col = (body * a * (1.0 - Fe) + refl * Fe) / max(alpha, 0.001);

  // 阳光碎闪
  float spec = pow(max(dot(R, uSun), 0.0), 420.0) * 9.0;
  float spark = smoothstep(0.55, 0.95, texture2D(tNoise, p / 61.0 + uTime * 0.035).r * texture2D(tNoise, p / 47.0 - uTime * 0.028).g * 2.0);
  spec += pow(max(dot(R, uSun), 0.0), 40.0) * spark * 0.9;
  col += vec3(1.0, 0.82, 0.55) * spec;
  alpha = clamp(alpha + spec, 0.0, 1.0);

  // 岸线细浪亮边
  float lap = (1.0 - smoothstep(0.015, 0.11, depth)) * smoothstep(0.0, 0.015, depth)
            * smoothstep(0.35, 0.7, texture2D(tNoise, p / 140.0 + uTime * 0.01).r + 0.2 * sin(uTime * 1.4 + p.x * 0.3 + p.y * 0.2));
  float breaker = sin(depth*25.+shimmer*5.+uTime*2.4+g.x*7.+vW.z*.09);
  lap += smoothstep(.72,1.,breaker)*smoothstep(.0,.09,depth)*(1.-smoothstep(.12,.56,depth))*.64;
  col = mix(col, vec3(0.69, 0.82, 0.8), lap * 0.55);
  alpha = max(alpha, lap * 0.45);

  ${path&&sector==='namco'?`
  if(flurry>.01){
    // Fractured shore ice only in the shallow shelf under snow. Keep deep
    // water open and preserve the original collision/shoreline data.
    vec2 shelfUV=vW.xz;
    float grit=texture2D(tNoise,shelfUV*.008).r;
    float chunks=texture2D(tNoise,shelfUV*.043).r;
    float ice=smoothstep(.05,.46,flurry)*(1.-smoothstep(.16,.94,depth+.35*(grit-.5)));
    float crack=0.;
    vec2 plane=.42*shelfUV+.055*vec2(chunks,grit);
    float pixel=min(1.,length(fwidth(plane)));
    if(dist<78.&&depth<1.1){
      // Fixed cell centres keep the fracture boundaries locked to the bed.
      vec2 nearest=vec2(8.);
      for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
        vec2 off=vec2(float(i),float(j));
        vec2 seed=textureLod(tNoise,(floor(plane)+off+.5)/256.,0.).rg;
        vec2 q=off+.16+.68*seed-fract(plane);
        float d=dot(q,q);
        nearest=d<nearest.x?vec2(d,nearest.x):vec2(nearest.x,min(nearest.y,d));
      }
      crack=(1.-smoothstep(.002,.021+pixel,nearest.y-nearest.x))*(1.-smoothstep(.01,.13,pixel));
    }
    vec3 sheet=mix(vec3(.26,.40,.49),vec3(.81,.88,.93),clamp(.46*grit+.7*chunks+.34*flurry,0.,1.));
    col=mix(col,sheet*(1.-.52*crack)+.067*refl,ice);
    alpha=mix(alpha,.965,ice*smoothstep(.0,.046,depth));
  }`:''}
  gl_FragColor = vec4(col * daylight + refl * Fe * night * 0.8, alpha);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
  });
}

function buildWater(material, surfaces) {
  const group = new THREE.Group();
  group.name = 'lake';
  const offs = graded([[0, 36, 2], [36, 110, 3.5], [110, 260, 8], [260, 520, 16], [520, 1240, 36]]);
  const banks = [...mirror(offs), ...offs.slice(1)];
  const ds = 4, nc = banks.length;
  for (let c = 0; c < NCHUNK; c++) {
    const center = S0 + (c + 0.5) * CHUNK;
    if (sector==='everest') continue;
    if (lakeRoad ? false : isPass ? (center < 4300 || center > 7700) : (center > 2900 && (center < 6950 || center > 14400))) continue;
    const rows = CHUNK / ds + 1;
    const pos = new Float32Array(rows * nc * 3), depth = new Float32Array(rows * nc);
    for (let i = 0; i < rows; i++) {
      const s = S0 + c * CHUNK + i * ds;
      for (let j = 0; j < nc; j++) {
        const x = roadX(s) + banks[j], k = i * nc + j;
        pos[k * 3] = x;
        pos[k * 3 + 1] = waterLevel;
        pos[k * 3 + 2] = -s;
        depth[k] = waterLevel-gridHeight(x, -s);
      }
    }
    // A lake strip is over 2 km wide. Its sphere includes dry land and
    // overlaps many cameras that see only a sliver of water, or none at all.
    const idx = [], spans = [], point = new THREE.Vector3();
    for (let band = 0; band < nc - 1; band += 8) {
      const box = new THREE.Box3(), start = idx.length;
      for (let i = 0; i < rows - 1; i++) {
        for (let j = band; j < Math.min(band + 8, nc - 1); j++) {
          const a = i * nc + j, b = a + 1, d = a + nc, e = d + 1;
          if (depth[a] < -0.6 && depth[b] < -0.6 && depth[d] < -0.6 && depth[e] < -0.6) continue;
          idx.push(a, b, d, d, b, e);
          box.expandByPoint(point.fromArray(pos, a * 3));
          box.expandByPoint(point.fromArray(pos, b * 3));
          box.expandByPoint(point.fromArray(pos, d * 3));
          box.expandByPoint(point.fromArray(pos, e * 3));
        }
      }
      if (idx.length > start) spans.push({ start, end:idx.length, box:box.expandByScalar(.1) });
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    surfaces.push({mesh:m, spans, near:0, far:spans.length-1});
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  return group;
}

/* ------------------------------------------------------------------ 组装 */

const nextFrame = () => new Promise((res) => setTimeout(res, 0));

export async function createTerrain(scene, assets, panorama, renderer) {
  if(typeof __FULL__!=='undefined'&&__FULL__)assets.loader=new KTX2Loader().setTranscoderPath('media/').setWorkerLimit(2).detectSupport(renderer);
  const [asphalt, ground, groundN, gravel, gravelN, sand, rockT, rockN, scree] = await Promise.all([
    loadTex(assets, 'asphalt.jpg', true),
    loadTex(assets, 'ground_diff.jpg', true), loadTex(assets, 'ground_nor.jpg', false),
    loadTex(assets, 'gravel.jpg', true), loadTex(assets, 'gravel_nor.jpg', false),
    loadTex(assets, 'sand_diff.jpg', true), loadTex(assets, 'rock_diff.jpg', true),
    loadTex(assets, 'rock_nor.jpg', false), loadTex(assets, 'scree_diff.jpg', true),
  ]);
  const snowMap=__FULL__?await loadTex(assets,'snow',true):null;
  if(__FULL__)assets.loader.dispose();
  const noiseTex = makeNoiseTex();
  const uTime = { value: 0 };
  const weather = { flowTime:{value:0}, rainfall:{value:0}, wet: { value: 0 }, flurry: { value: 0 }, daylight: { value: 1 } };
  const uniforms = {
    ...atmosphere, ...weather,
    tSnow:{value:snowMap??scree}, tAsphalt: {value:asphalt}, tGround: { value: ground }, tGroundN: { value: groundN }, tGravel: { value: gravel }, tGravelN: { value: gravelN },
    tSand: { value: sand }, tRock: { value: rockT }, tRockN: { value: rockN }, tScree: { value: scree },
    tNoise: { value: noiseTex }, uTime,
  };

  if(path){
    const fields=await loadSurvey(assets);
    const road=makeTerrainMaterial(uniforms);
    const water=makeWaterMaterial({
      flurry:weather.flurry,...skyUniforms,tBed:{value:gravel},rainfall:weather.rainfall,daylight:weather.daylight,tWave:{value:makeWaveTex()},tNoise:{value:noiseTex},tPano:{value:panorama},
      uHasPano:{value:1},uTime,uSun:atmosphere.solar,reflected:{value:null},reflectPV:{value:new THREE.Matrix4()},reflectAmount:{value:0}
    });
    const world=createSurveyWorld(scene,fields,uniforms,road,water,noise);
    world.boulder={geometry:rockGeometry(1,401,.84),material:makeRockMaterial(uniforms)};
    world.tuft={geometry:tuftGeometry(9,43,2.3),material:makeGrassMaterial(uniforms)};
    return world;
  }
  const root = new THREE.Group();
  root.name = 'terrain';

  const g = buildGrids();
  await nextFrame();
  for (const st of Object.values(g)) {
    bakeLighting(st);
    await nextFrame();
  }
  const { out, obstacles } = scatter(); // 会把石块接触阴影写进细网格，须在建网格之前
  await nextFrame();

  // 地面分块
  const terrainMat = makeTerrainMaterial(uniforms);
  const chunks = [], surfaces = [];
  for (const st of Object.values(g)) {
    const per = CHUNK / st.ds;
    const batch = st.name === 'fine' ? 1 : 4;
    for (let c = 0; c < NCHUNK; c += batch) {
      const geo = chunkGeometry(st, c * per, Math.min(c + batch, NCHUNK) * per);
      const mesh = new THREE.Mesh(geo.full, terrainMat);
      mesh.name = `${st.name}-${c}`;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      root.add(mesh);
      const item = { mesh, geo, spans:geo.spans, s: S0 + (c + 0.5) * CHUNK };
      chunks.push(item);
      if (geo.spans.length) surfaces.push(item);
    }
    // 投影和法线已写进渲染网格，只保留轮胎采样用的高度条带。
    st.nor = st.ao = st.sun = null;
    await nextFrame();
  }

  // 石与草
  const rockMat = makeRockMaterial(uniforms);
  const grassMat = makeGrassMaterial(uniforms);
  const geos = {
    pebble: [0, 1, 2].map((i) => rockGeometry(0, 11 + i * 7, 0.85)),
    stone: [0, 1, 2].map((i) => rockGeometry(1, 101 + i * 13, 0.9)),
    block: [0, 1, 2].map((i) => rockGeometry(3, 211 + i * 17, 0.92)),
    boulder: [0, 1, 2].map((i) => rockGeometry(2, 307 + i * 19, 0.95)),
  };
  const distantRocks = {};
  for(const [k,seed,step,flat] of [['stone',101,13,.9],['block',211,17,.92],['boulder',307,19,.95]]){
    distantRocks[k]=[0,1,2].map(i=>rockGeometry(k==='stone'?0:1,seed+i*step,flat));
  }
  const grassNear = tuftGeometry(30, 3, 1.15), grassFar = tuftGeometry(9, 4, 3.0);
  const RANGE = { pebble: 75, stone: 300, block: 450, boulder: 540, grass: 150 };
  const details = new Map();
  function detailMesh(e) {
    const kind = e.kind.replace(/\d$/, '');
    const geo = kind === 'grass' ? grassNear : geos[kind][+e.kind.slice(-1)];
    const mesh = instanced(geo, kind === 'grass' ? grassMat : rockMat, e);
    if(kind==='stone' || kind==='grass' || kind==='pebble')mesh.layers.set(1);
    mesh.castShadow = kind === 'block' || kind === 'boulder' || kind === 'stone';
    const sphere = mesh.boundingSphere;
    root.add(mesh);
    const filter = kind === 'grass' ? detailFilter(mesh, [grassNear, grassFar], .11)
      : kind === 'pebble' ? detailFilter(mesh, [geo]) : null;
    return { mesh, kind, geo, filter, coarse:distantRocks[kind]?.[+e.kind.slice(-1)], x: sphere.center.x, z: sphere.center.z, range: RANGE[kind] };
  }
  const blocks = Array.from(out.map.values(), detailMesh);
  let lastChunk = null;
  let detailScale = 1;
  function streamDetails(center) {
    if (lastChunk === center) return;
    lastChunk = center;
    const reach = Math.ceil(RANGE.boulder * detailScale / DETAIL) + 1;
    for (const [index, items] of details) {
      if (Math.abs(index - center) <= reach + 1) continue;
      for (const { mesh } of items) {
        root.remove(mesh);
        mesh.dispose(); // 几何体和材质由所有路段共用，仅释放该批实例缓冲
      }
      details.delete(index);
    }
    const first = Math.max(center - reach, Math.floor(S0 / DETAIL));
    const last = Math.min(center + reach, Math.ceil((LENGTH + 500) / DETAIL));
    for (let i = first; i <= last; i++) {
      if (details.has(i)) continue;
      const { out } = scatter(i);
      details.set(i, Array.from(out.map.values(), detailMesh));
    }
  }

  // 水面
  {
    const pano = panorama || null;
    const water = buildWater(makeWaterMaterial({
      ...skyUniforms,tBed:{value:gravel},rainfall:weather.wet, daylight: weather.daylight, tWave: { value: makeWaveTex() }, tNoise: { value: noiseTex }, tPano: { value: pano },
      uHasPano: { value: pano ? 1 : 0 }, uTime, uSun: atmosphere.solar,
      reflected: {value:null}, reflectPV:{value:new THREE.Matrix4()}, reflectAmount:{value:0},
    }), surfaces);
    root.add(water);
  }
  // These transforms are all identity. Streaming changes geometry and
  // instances in world coordinates, never the transform of this subtree.
  root.traverse(object => { object.matrixAutoUpdate = false; });
  root.updateMatrixWorld(true);
  scene.add(root);

  const camPos = new THREE.Vector3();
  function update(dt, camera) {
    uTime.value += Math.min(dt || 0, 0.1);
    if (!camera) return;
    camera.getWorldPosition(camPos);
    const cs = -camPos.z;
    for (const f of chunks) {
      if (f.spans.length) {
        f.near = 0;
        f.far = f.spans.length - 1;
        while (f.near <= f.far && Math.abs(f.s + f.near * CHUNK - cs) >= 2450) f.near++;
        while (f.near <= f.far && Math.abs(f.s + f.far * CHUNK - cs) >= 2450) f.far--;
        continue;
      }
      const dist = Math.abs(f.s - cs);
      f.mesh.visible = dist < 2450;
      if (!f.mesh.visible || !f.geo.half) continue;
      const far = dist > CHUNK * 1.6 * detailScale;
      const want = dist>710*detailScale ? f.geo.distant : far ? f.geo.half : f.geo.full;
      if (f.mesh.geometry !== want) f.mesh.geometry = want;
    }
    streamDetails(Math.floor(cs / DETAIL));
    updateDetails(blocks);
    for (const items of details.values()) updateDetails(items);
  }
  function updateDetails(items) {
    for (const d of items) {
      // 分块在路向上长 DETAIL，横向很宽：按路向距离为主裁剪
      const dz = Math.max(0, Math.abs(d.z - camPos.z) - DETAIL * 0.6);
      const dx = Math.max(0, Math.abs(d.x - camPos.x) - (d.kind === 'boulder' ? 120 : 45));
      const dist2 = dx * dx + dz * dz;
      d.mesh.visible = dist2 < (d.range * detailScale) ** 2;
      if(d.coarse && d.mesh.visible) {
        const limit=(d.kind==='stone'?42:112)*detailScale;
        d.mesh.geometry=dist2<limit*limit ? d.geo : d.coarse;
        d.mesh.castShadow=dist2<80*80;
      }
      if (d.kind === 'grass' && d.mesh.visible) {
        const want = dist2 < (24 * detailScale) ** 2 ? grassNear : grassFar;
        if (d.mesh.geometry !== want) d.mesh.geometry = want;
      }
    }
  }

  // This hook runs after the camera update but before Three uploads instance
  // buffers. Mirrors and reflection probes do not render layer 1.
  scene.onBeforeRender = (_renderer, _scene, camera) => {
    const volume = boundsFor(camera);
    for (const {mesh, spans, near, far} of surfaces) {
      mesh.visible = trimSpans(mesh.geometry, spans, volume, near, far);
    }
    if (!camera.layers.isEnabled(1)) return;
    for (const batch of details.values()) {
      for (const item of batch) if (item.filter && item.mesh.visible) item.filter(volume);
    }
  };

  // 首帧前按起点初始化可见性
  const init = new THREE.PerspectiveCamera();
  init.position.set(roadX(0), roadY(0) + 3, 0);
  init.updateMatrixWorld(true);
  update(0, init);

  return { update, obstacles, weather, water:root.getObjectByName("lake"), rock:rockT, setDetail(scale) { detailScale = scale; lastChunk = null; } };
}
