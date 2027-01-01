// 验收脚本：npm test（完整） / npm test -- quick（只截开局）
import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { routes, stages, passStages, glacierStages, spurs, spurOffset } from './route.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const htmlFile = path.join(process.env.CHANGTHANG_OUT||root, '羌塘无人区.html');
const quick = process.argv.slice(2).includes('quick');
const DT = 1 / 60;

if (!existsSync(htmlFile)) {
  console.error('找不到 羌塘无人区.html，先运行 npm run build');
  process.exit(1);
}
const url = pathToFileURL(htmlFile).href;

const failures = [];
const errors = [];
const assert = (ok, message) => { if (!ok) throw new Error(message); };

async function check(name, fn) {
  try {
    const note = await fn();
    console.log(`✓ ${name}${note ? `（${note}）` : ''}`);
  } catch (error) {
    failures.push(name);
    console.log(`✗ ${name}：${error.message.split('\n')[0]}`);
  }
}

function watch(page, label) {
  page.on('pageerror', (e) => errors.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    const text = m.text();
    const shader = /shader|WebGLProgram|GL_INVALID|INVALID_(OPERATION|VALUE|ENUM)|context lost/i.test(text);
    // SwiftShader 回读时的性能告警不算错误
    if (/GPU stall|performance warning|Automatic fallback to software/i.test(text)) return;
    if (m.type() === 'error' || (m.type() === 'warning' && shader)) errors.push(`[${label}] ${m.type()}: ${text.slice(0, 600)}`);
  });
  page.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) errors.push(`[${label}] 单文件不应联网：${r.url().slice(0, 200)}`);
  });
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] });

try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  const page = await context.newPage();
  watch(page, 'test');

  await page.goto(`${url}?test`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => {
    const g = window.game;
    return g && g.drive && g.car && g.camera && g.scene && g.renderer && g.input && g.action && g.step && g.render && g.reset;
  }, null, { timeout: 120000 });

  const step = (frames = 1) => page.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) window.game.step(dt); }, [frames, DT]);
  const reset = async (s, frames = 2) => { await page.evaluate((v) => window.game.reset(v), s); await step(frames); };
  const action = (name) => page.evaluate((n) => window.game.action(n), name);

  const state = (target = page) => target.evaluate(() => {
    const { drive, car, camera, input } = window.game;
    car.updateWorldMatrix(true, true);
    camera.updateWorldMatrix(true, false);
    const V = car.position.constructor;
    const average = (name) => {
      const sum = new V();
      let count = 0;
      car.traverse((o) => { if (o.name === name) { sum.add(o.getWorldPosition(new V())); count++; } });
      return count ? sum.divideScalar(count) : null;
    };
    const head = average('headLamp');
    const tail = average('tailLamp');
    const flat = (v) => { v.y = 0; return v.normalize().toArray(); };
    const e = camera.matrixWorld.elements;
    return {
      s: drive.s,
      speed: drive.speed,
      pos: car.getWorldPosition(new V()).toArray(),
      cam: camera.getWorldPosition(new V()).toArray(),
      camRight: flat(new V(e[0], e[1], e[2])),
      camForward: flat(new V(-e[8], -e[9], -e[10])),
      carForward: head && tail ? flat(head.sub(tail)) : null,
      input: Object.fromEntries(['gas', 'back', 'left', 'right', 'hand'].map((k) => [k, !!input[k]])),
    };
  });

  // 没开 preserveDrawingBuffer：在 rAF 里 render，让这一帧被合成后再截图
  async function shot(file) {
    const range = await page.evaluate(() => new Promise((resolve, reject) => {
      requestAnimationFrame(() => {
        try {
          window.game.render();
          // 必须在 render 的同一任务里读画布
          const probe = document.createElement('canvas');
          probe.width = 64;
          probe.height = 36;
          const ctx = probe.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(window.game.renderer.domElement, 0, 0, 64, 36);
          const data = ctx.getImageData(0, 0, 64, 36).data;
          let min = 255;
          let max = 0;
          for (let i = 0; i < data.length; i += 4) {
            const light = (data[i] + data[i + 1] + data[i + 2]) / 3;
            min = Math.min(min, light);
            max = Math.max(max, light);
          }
          requestAnimationFrame(() => resolve(max - min));
        } catch (error) {
          reject(error);
        }
      });
    }));
    await page.screenshot({ path: process.env.CHANGTHANG_QA?path.join(process.env.CHANGTHANG_QA,path.basename(file)):path.join(root, file), type: 'jpeg', quality: 92, timeout: 120000 });
    assert(range > 8, `${file} 画面接近纯色（明暗差 ${range.toFixed(1)}）`);
    return file;
  }

  await step(2);
  await page.locator('#loader').waitFor({ state: 'hidden' });
  const start = await state();
  await check('开局截图 preview.jpg', () => shot('preview.jpg'));

  if (!quick) {
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dist = (a, b) => Math.hypot(...sub(a, b));
    const testS = start.s + 40;

    async function releaseAll() {
      for (const key of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'Space']) {
        await page.keyboard.up(key);
      }
    }
    async function holding(keys, fn) {
      try {
        for (const key of keys) await page.keyboard.down(key);
        return await fn();
      } finally {
        await releaseAll();
      }
    }

    // W3C standard 映射
    const PAD = { A: 0, X: 2, Y: 3, LT: 6, RT: 7, VIEW: 8, MENU: 9, LEFT: 14, RIGHT: 15 };
    const AXIS = { LX: 0, LY: 1, RX: 2, RY: 3 };

    async function checkGamepad(pad) {
      const step = (frames = 1) => pad.evaluate(([n, dt]) => { for (let i = 0; i < n; i++) window.game.step(dt); }, [frames, DT]);
      const set = (controls = {}) => pad.evaluate((c) => window.fakePad.set(c), controls);
      const action = (name) => pad.evaluate((n) => window.game.action(n), name);
      const drive = () => pad.evaluate(() => {
        const { s, speed, steer } = window.game.drive;
        return { s, speed, steer };
      });
      const paused = () => pad.locator('#pause').isVisible();
      // #restore is touch-only; the HUD state class changes immediately on every device.
      const hudHidden = () => pad.locator('#ui').evaluate(el => el.classList.contains('is-hidden'));
      const cockpit = async () => {
        const now = await state(pad);
        return dist(now.cam, now.pos) < 5;
      };
      // 按住 controls 跑若干帧
      const run = async (controls, frames) => {
        await set(controls);
        await step(frames);
        return drive();
      };
      const press = (index) => ({ buttons: { [index]: 1 } });
      // 先松再按；返回时仍按着
      const push = async (index) => {
        await run({}, 3);
        await run(press(index), 1);
      };
      // 回到已知状态：手柄回中、未暂停、车外、界面可见、停在 testS
      async function fresh(neutral = {}) {
        await pad.keyboard.up('KeyW');
        await pad.keyboard.up('KeyD');
        await run(neutral, 3);
        if (await paused()) await action('pause');
        if (await cockpit()) await action('camera');
        if (await hudHidden()) await action('hud');
        await pad.evaluate((s) => window.game.reset(s), testS);
        await step(3);
      }
      const padCheck = (name, fn) => check(`手柄：${name}`, async () => {
        await fresh();
        return fn();
      });

      // 首次连接保持中性几帧
      await set();
      await step(5);

      for (const [label, left, right] of [
        ['左摇杆', { axes: { [AXIS.LX]: -1 } }, { axes: { [AXIS.LX]: 1 } }],
        ['十字键', press(PAD.LEFT), press(PAD.RIGHT)],
      ]) {
        await padCheck(`${label}左右转向（右为正）`, async () => {
          const turn = async (controls = {}) => {
            await fresh();
            await run(press(PAD.RT), 60);
            const a = await state(pad);
            const after = await run({ ...controls, buttons: { ...controls.buttons, [PAD.RT]: 1 } }, 45);
            const b = await state(pad);
            return {
              steer: after.steer,
              lateral: dot(sub(b.pos, a.pos), a.camRight),
              heading: dot(b.carForward, a.camRight),
            };
          };
          const straight = await turn();
          for (const [controls, sign] of [[left, -1], [right, 1]]) {
            const result = await turn(controls);
            assert(result.steer * sign > 0.2, `drive.steer=${result.steer.toFixed(2)}，期望符号 ${sign}`);
            assert((result.lateral - straight.lateral) * sign > 0.05, `横向位移方向错误或过小（${sign}）`);
            assert((result.heading - straight.heading) * sign > 0.01, `车头偏转方向错误或过小（${sign}）`);
          }
        });
      }

      await padCheck('右扳机半/全油门有梯度', async () => {
        const half = await run({ buttons: { [PAD.RT]: 0.5 } }, 90);
        await fresh();
        const full = await run(press(PAD.RT), 90);
        const note = `半 ${half.speed.toFixed(2)}，全 ${full.speed.toFixed(2)} m/s`;
        assert(half.speed > 0.5 && full.speed > half.speed * 1.2, note);
        return note;
      });

      await padCheck('左扳机模拟量制动，停稳后倒车', async () => {
        const slow = async (value) => {
          await fresh();
          const before = await run(press(PAD.RT), 120);
          const after = await run({ buttons: { [PAD.LT]: value } }, 20);
          return before.speed - after.speed;
        };
        const coast = await slow(0);
        const half = await slow(0.5);
        const full = await slow(1);
        const note = `降速：滑行 ${coast.toFixed(2)}，半 ${half.toFixed(2)}，全 ${full.toFixed(2)} m/s`;
        assert(half > coast + 0.3 && full > half + 0.5, note);
        const reverse = await run(press(PAD.LT), 240);
        assert(reverse.speed < -0.5, `持续按左扳机没有倒车，speed=${reverse.speed.toFixed(2)}`);
        return note;
      });

      await padCheck('摇杆和扳机死区', async () => {
        const before = await state(pad);
        const after = await run({
          axes: { [AXIS.LX]: 0.08, [AXIS.LY]: -0.08, [AXIS.RX]: 0.08, [AXIS.RY]: 0.08 },
          buttons: { [PAD.LT]: 0.03, [PAD.RT]: 0.03 },
        }, 120);
        const now = await state(pad);
        assert(Math.abs(after.speed) < 0.05, `漂移触发行驶，speed=${after.speed.toFixed(3)}`);
        assert(Math.abs(after.steer) < 0.01, `漂移触发转向，steer=${after.steer.toFixed(3)}`);
        assert(dot(before.camForward, now.camForward) > 0.999, '漂移让视角转动');
      });

      await padCheck('A 手刹', async () => {
        const slow = async (controls) => {
          await fresh();
          const before = await run(press(PAD.RT), 120);
          const after = await run(controls, 30);
          return before.speed - after.speed;
        };
        const coast = await slow({});
        const hand = await slow(press(PAD.A));
        assert(hand > coast + 1, `降速：滑行 ${coast.toFixed(2)}，手刹 ${hand.toFixed(2)} m/s`);
      });

      await padCheck('右摇杆左右环视', async () => {
        for (const sign of [1, -1]) {
          await fresh();
          const a = await state(pad);
          await run({ axes: { [AXIS.RX]: sign } }, 60);
          const b = await state(pad);
          const turned = dot(b.camForward, a.camRight) * sign;
          assert(turned > 0.2, `推 ${sign > 0 ? '右' : '左'} 后视线偏转 ${turned.toFixed(2)}`);
        }
      });

      await padCheck('Y 切视角，按住只触发一次', async () => {
        for (const expected of [true, false]) {
          await push(PAD.Y);
          for (let i = 0; i < 8; i++) {
            assert((await cockpit()) === expected, `第 ${i + 1} 帧视角不对，期望${expected ? '车内' : '车外'}`);
            await step(1);
          }
        }
      });

      await padCheck('Menu 暂停 / 继续', async () => {
        await run(press(PAD.RT), 60);
        await push(PAD.MENU);
        const a = await drive();
        for (let i = 0; i < 8; i++) {
          assert(await paused(), `按住第 ${i + 1} 帧时没有保持暂停`);
          await step(1);
        }
        await run({ buttons: { [PAD.RT]: 1 } }, 30);
        assert(Math.abs((await drive()).s - a.s) < 1e-3, '暂停时仍在移动');
        await push(PAD.MENU);
        assert(!(await paused()), '再次按 Menu 没有继续');
        const b = await drive();
        const c = await run(press(PAD.RT), 60);
        assert(c.s > b.s + 0.3, '继续后没有前进');
      });

      await padCheck('B 选线、十字键选择、B 返回', async () => {
        await push(1);
        assert(await pad.locator('#routes').isVisible(), '未显示选线');
        await push(PAD.RIGHT);
        const id = await pad.evaluate(() => document.activeElement.dataset.route);
        await push(1);
        assert(id === 'tanggula' && !await pad.locator('#routes').isVisible(), '选线或返回失败');
      });

      await padCheck('X 回正', async () => {
        await run(press(PAD.RT), 90);
        await run({}, 3);
        const before = await drive();
        await push(PAD.X);
        const after = await drive();
        assert(before.speed > 3, `回正前车速过低：${before.speed.toFixed(2)}`);
        assert(Math.abs(after.speed) < 0.5 && Math.abs(after.s - before.s) < 2,
          `speed=${after.speed.toFixed(2)}，s ${before.s.toFixed(1)} → ${after.s.toFixed(1)}`);
      });

      await padCheck('View 切换界面，按住只触发一次', async () => {
        for (const expected of [true, false]) {
          await push(PAD.VIEW);
          for (let i = 0; i < 4; i++) {
            assert((await hudHidden()) === expected, `界面应${expected ? '隐藏' : '显示'}`);
            await step(1);
          }
        }
      });

      await padCheck('行驶中断连不卡键，键盘正常', async () => {
        const held = { axes: { [AXIS.LX]: 1 }, buttons: { [PAD.RT]: 1 } };
        const moving = await run(held, 60);
        assert(moving.speed > 1 && moving.steer > 0.2, '断连前手柄没有驱动车辆');
        await pad.evaluate(() => window.fakePad.disconnect());
        await step(3);
        assert(await paused(), '使用中的手柄断开后没有自动暂停');
        await action('pause');
        const a = await drive();
        await step(60);
        const b = await drive();
        assert(b.speed <= a.speed + 0.05, `断连后仍在加速：${a.speed.toFixed(2)} → ${b.speed.toFixed(2)}`);
        assert(Math.abs(b.steer) < 0.05, `断连后转向卡住：${b.steer.toFixed(2)}`);
        await pad.evaluate((s) => window.game.reset(s), testS);
        await step(60);
        const idle = await drive();
        assert(Math.abs(idle.speed) < 0.05 && Math.abs(idle.steer) < 0.01, '重置后仍有残留输入');
        try {
          await pad.keyboard.down('KeyW');
          await pad.keyboard.down('KeyD');
          await step(60);
          const keys = await drive();
          assert(keys.speed > 1 && keys.steer > 0.2, `键盘失效：speed=${keys.speed.toFixed(2)}，steer=${keys.steer.toFixed(2)}`);
        } finally {
          await pad.keyboard.up('KeyW');
          await pad.keyboard.up('KeyD');
        }
        await step(60);
        assert(Math.abs((await drive()).steer) < 0.05, '键盘松开后转向未回正');
      });

      // SHANWAN USB：mapping 为空、13 键 10 轴。以下都是模拟数据，不代表真机实测。
      const raw = (controls = {}) => ({ ...controls, raw: true });
      const tap = (index) => raw({ buttons: { [index]: 1 } });
      const rawPush = async (index) => {
        await run(raw(), 3);
        await run(tap(index), 1);
      };
      const rawCheck = (name, fn) => check(`手柄：SHANWAN ${name}`, async () => {
        await fresh(raw());
        return fn();
      });

      await rawCheck('中立帽子不漂移，提示键位正确', async () => {
        const before = await state(pad);
        for (const hat of [0, 9 / 7, 23 / 7]) await run(raw({ axes: { 9: hat } }), 60);
        const after = await drive();
        const now = await state(pad);
        assert(Math.abs(after.speed) < 0.05 && Math.abs(after.steer) < 0.01, `中立时在动：${JSON.stringify(after)}`);
        assert(dot(before.camForward, now.camForward) > 0.999 && !(await paused()), '中立时视角或暂停状态变化');
        const labels = (await pad.locator('#pad-keys kbd[data-pad]').allTextContents()).join(' ');
        assert(labels === 'R1/R2 L1/L2 × △ □ Start', `提示为 ${labels}`);
      });

      for (const [label, gas, brake] of [
        ['左摇杆', { axes: { 1: -1 } }, { axes: { 1: 1 } }],
        ['R1 / L1', { buttons: { 5: 1 } }, { buttons: { 4: 1 } }],
        ['R2 / L2', { buttons: { 7: 1 } }, { buttons: { 6: 1 } }],
      ]) {
        await rawCheck(`${label} 加速、制动并倒车`, async () => {
          const forward = await run(raw(gas), 120);
          assert(forward.speed > 3, `没有加速：${forward.speed.toFixed(2)}`);
          const reverse = await run(raw(brake), 300);
          assert(reverse.speed < -0.5, `没有制动后倒车：${reverse.speed.toFixed(2)}`);
        });
      }

      await rawCheck('△ 视角、Select 界面只触发一次，□ 回正', async () => {
        for (const [index, read] of [[0, cockpit], [9, hudHidden]]) {
          for (const expected of [true, false]) {
            await rawPush(index);
            for (let i = 0; i < 4; i++) {
              assert((await read()) === expected, `按键 ${index} 状态应为 ${expected}`);
              await step(1);
            }
          }
        }
        await run(raw({ axes: { 1: -1 } }), 90);
        await rawPush(3);
        assert(Math.abs((await drive()).speed) < 0.5, '□ 没有回正');
      });

      await rawCheck('Start 暂停、× 继续，行驶中断连即暂停', async () => {
        await rawPush(8);
        assert(await paused(), 'Start 没有暂停');
        await rawPush(2);
        assert(!(await paused()), '× 没有继续');
        const moving = await run(raw({ axes: { 1: -1 } }), 60);
        assert(moving.speed > 1, '断连前没有行驶');
        await pad.evaluate(() => window.fakePad.disconnect());
        await step(3);
        assert(await paused(), '使用中的手柄断开后没有自动暂停');
        await action('pause');
        const a = await drive();
        await step(60);
        const b = await drive();
        assert(b.speed <= a.speed + 0.05, `断连后仍在加速：${a.speed.toFixed(2)} → ${b.speed.toFixed(2)}`);
      });
    }

    await check('前后灯命名且车头朝向与开局镜头一致', () => {
      assert(start.carForward, '车上找不到 headLamp / tailLamp');
      const alignment = dot(start.carForward, start.camForward);
      assert(alignment > 0.7, `车头与镜头前方夹角过大，dot=${alignment.toFixed(2)}`);
    });

    await check('无自带 rAF：不调用 step 时状态不动', async () => {
      await reset(testS);
      await holding(['KeyW'], () => step(60));
      const before = await state();
      await page.waitForTimeout(500);
      const after = await state();
      assert(before.s === after.s && dist(before.pos, after.pos) < 1e-6, `s ${before.s} → ${after.s}`);
    });

    await check('reset(s) 瞬移并清零速度', async () => {
      await reset(testS, 0);
      const now = await state();
      assert(Math.abs(now.s - testS) < 2, `期望 s=${testS}，实际 ${now.s}`);
      assert(Math.abs(now.speed) < 0.5, `speed=${now.speed}`);
      assert(dist(now.cam, now.pos) < 40, '相机没有跟到车旁');
    });

    const sets = [
      ['WASD', { gas: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD' }],
      ['方向键', { gas: 'ArrowUp', back: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }],
    ];
    for (const [label, keys] of sets) {
      await check(`${label} 写入 input 并在松开后清除`, async () => {
        for (const [field, key] of Object.entries(keys)) {
          const down = await holding([key], async () => (await state()).input);
          assert(down[field], `${key} 按下后 input.${field} 不为真`);
          assert(!(await state()).input[field], `${key} 松开后 input.${field} 未清除`);
        }
      });

      await check(`${label} 前进/后退方向（相机投影）`, async () => {
        for (const [field, sign] of [['gas', 1], ['back', -1]]) {
          await reset(testS);
          const a = await state();
          await holding([keys[field]], () => step(120));
          const b = await state();
          const along = dot(sub(b.pos, a.pos), a.camForward);
          assert(along * sign > 0.3, `${field} 沿镜头前方位移 ${along.toFixed(2)} m`);
        }
      });

      await check(`${label} 左右转向（相机投影）`, async () => {
        const run = async (turn) => {
          await reset(testS);
          return holding([keys.gas], async () => {
            await step(60);
            const a = await state();
            if (turn) await page.keyboard.down(turn);
            await step(45);
            const b = await state();
            return {
              lateral: dot(sub(b.pos, a.pos), a.camRight),
              heading: b.carForward ? dot(b.carForward, a.camRight) : 0,
            };
          });
        };
        // 与只踩油门对比，抵消弯道本身的影响
        const straight = await run(null);
        for (const [turn, sign] of [[keys.left, -1], [keys.right, 1]]) {
          const result = await run(turn);
          const lateral = (result.lateral - straight.lateral) * sign;
          const heading = (result.heading - straight.heading) * sign;
          assert(lateral > 0.05, `${turn} 屏幕横向位移方向错误或过小：${(lateral * sign).toFixed(3)} m`);
          assert(heading > 0.01, `${turn} 车头偏转方向错误或过小：${(heading * sign).toFixed(3)}`);
        }
      });
    }

    await check('空格手刹写入 input.hand', async () => {
      const down = await holding(['Space'], async () => (await state()).input);
      assert(down.hand, '按下后 input.hand 不为真');
      assert(!(await state()).input.hand, '松开后未清除');
    });

    await check('暂停 / 继续', async () => {
      await reset(testS);
      await holding(['KeyW'], async () => {
        await step(60);
        await action('pause');
        const a = await state();
        await step(60);
        const b = await state();
        await action('pause');
        await step(60);
        const c = await state();
        assert(Math.abs(b.s - a.s) < 1e-3 && dist(a.pos, b.pos) < 1e-3, '暂停时仍在移动');
        assert(c.s > b.s + 0.3, '取消暂停后没有继续前进');
      });
    });

    await check('重新开始', async () => {
      await reset(testS + 100);
      await action('restart');
      await step(2);
      const now = await state();
      assert(Math.abs(now.s - start.s) < 2, `s=${now.s}，开局 ${start.s}`);
      assert(Math.abs(now.speed) < 0.5, `speed=${now.speed}`);
    });

    await check('车内视角 cockpit.jpg', async () => {
      await reset(testS);
      const outside = await state();
      await action('camera');
      await step(30);
      const inside = await state();
      try {
        assert(dist(outside.cam, inside.cam) > 1, '切换后相机位置几乎没变');
        assert(dist(inside.cam, inside.pos) < dist(outside.cam, outside.pos), '车内相机没有比车外更靠近车');
        assert(dot(inside.camForward, inside.carForward ?? outside.camForward) > 0.7, '车内视角没有朝向车头');
        assert(await page.evaluate(() => game.car.getObjectByName('gauges') &&
          !game.car.getObjectByName('interior:digitalDashboard')), '经典探险车应使用指针仪表');
        return await shot('cockpit.jpg');
      } finally {
        await action('camera');
        await step(30);
      }
    });

    await check('隐藏界面 / 声音开关', async () => {
      // 驾驶时自动开始的曲目提示会在 3.2 秒后消失，先等它退场再对比完整 HUD。
      await page.locator('#pad-toast').waitFor({state:'hidden',timeout:10000});
      const visible = () => page.evaluate(() => [...document.body.querySelectorAll('*')].filter((el) =>
        el !== window.game.renderer.domElement && !['SCRIPT', 'STYLE'].includes(el.tagName) &&
        el.getClientRects().length && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })).length);
      const before = await visible();
      await action('hud');
      await page.waitForTimeout(600);
      const hidden = await visible();
      await action('hud');
      await page.waitForTimeout(600);
      await action('sound');
      await action('sound');
      assert(hidden < before, `可见元素 ${before} → ${hidden}`);
      assert((await visible()) === before, '再次切换后界面没有恢复');
    });

    await check('湖边截图 lakeside.jpg (s=720)', async () => {
      await action('restart');
      await reset(720);
      const now = await state();
      assert(Math.abs(now.s - 720) < 2, `s=${now.s}`);
      return shot('lakeside.jpg');
    });

    async function prepareDriver(route, detour) {
      const { length: LENGTH, roadX } = route;
      const road = Array.from({ length: LENGTH + 121 }, (_, s) => {
        const slope = roadX(s + 0.5) - roadX(s - 0.5);
        const branch = detour ? spurOffset(s) : 0;
        const lane = route.id === 'lake' ? 0 : 1.74;
        const lateral = branch + lane * Math.max(0,1-Math.abs(branch)/4);
        return roadX(s) + lateral * Math.hypot(1, slope);
      });
      await releaseAll();
      await action('restart');

      // 测试用追路控制器：只写 input 的四个布尔量，不碰车辆位置、朝向和速度
      await page.evaluate(([samples, length, detour]) => {
        const game = window.game;
        const { drive, car, input } = game;
        const forward = new car.position.constructor();
        const xAt = (s) => {
          const i = Math.max(0, Math.min(samples.length - 2, Math.floor(s)));
          return samples[i] + (samples[i + 1] - samples[i]) * (s - i);
        };
        const heading = (s) => Math.atan(xAt(s + 1) - xAt(s));
        const stats = { frames: 0, maxSpeed: 0, maxLateral: 0, offroad: 0, maxJump: 0, startS: drive.s };
        window.testRun = {
          stats,
          drive(untilS, maxFrames) {
            for (let i = 0; i < maxFrames && drive.s < untilS && drive.finished !== true; i++) {
              const s = drive.s;
              const v = Math.abs(drive.speed);

              // 前瞻点与车头方向的偏差 → 纯追踪曲率 → 期望舵量
              const ahead = 5 + v * 0.45;
              const dx = xAt(s + ahead) - car.position.x;
              const dz = -(s + ahead) - car.position.z;
              forward.set(0, 0, -1).applyQuaternion(car.quaternion);
              const error = Math.atan2(dx, -dz) - Math.atan2(forward.x, -forward.z);
              const curvature = 2 * Math.sin(error) / Math.hypot(dx, dz);
              const maxAngle = Math.min(0.56, Math.atan(2.78 * 9.2 / Math.max(1, v * v)));
              const wanted = Math.max(-1, Math.min(1, Math.atan(curvature * 2.78) / maxAngle));
              input.right = wanted - drive.steer > 0.04;
              input.left = wanted - drive.steer < -0.04;

              // 按前方弯道限速
              let limit = detour ? 10 : 40;
              for (let d = 0; d <= 70; d += 5) {
                const bend = Math.abs(heading(s + d + 6) - heading(s + d)) / 6;
                limit = Math.min(limit, Math.sqrt(6.5 / Math.max(bend, 1e-4) + 2 * 6 * d));
              }
              input.back = v > limit + 1.5;
              input.gas = !input.back && v < limit;

              const before = car.position.clone();
              game.step(1 / 60);
              stats.frames++;
              stats.maxJump = Math.max(stats.maxJump, Math.hypot(car.position.x - before.x, car.position.z - before.z));
              stats.maxSpeed = Math.max(stats.maxSpeed, Math.abs(drive.speed) * 3.6);
              const slope = xAt(drive.s + 1) - xAt(drive.s);
              stats.maxLateral = Math.max(stats.maxLateral, Math.abs(car.position.x - xAt(drive.s)) / Math.hypot(1, slope));
              if (drive.offroad) stats.offroad++;
              if (drive.s >= length) break;
            }
            return { ...stats, s: drive.s, speed: drive.speed * 3.6, finished: drive.finished === true };
          },
        };
      }, [road, LENGTH, detour]);
    }

    async function testSpurs(route) {
      await prepareDriver(route,true);
      try {
        for(const [i,b] of spurs.entries()) {
          await action('atlas');
          await page.locator('#spurs button').nth(i).click();
          const driveTo = s => page.evaluate(end=>window.testRun.drive(end,60*65),s);
          const mid = await driveTo(b.start+248);
          assert(mid.s>=b.start+248 && await page.evaluate(()=>game.drive.branch), '未进入支路 '+JSON.stringify(mid));
          const x = (await state()).pos[0];
          assert(Math.abs(x-route.roadX(mid.s))>27, '支路未与主路分离');
          if (i===0) await shot('.tools/'+route.id+'-spur.jpg');
          await action('reset');
          assert(await page.evaluate(()=>game.drive.branch), '支路回正跳回主路');
          const end = await driveTo(b.end+52);
          assert(end.s>=b.end+52 && end.offroad===0 && !await page.evaluate(()=>game.drive.branch),
            '未能汇回主路 '+JSON.stringify(end));
        }
      } finally {
        await action('restart');
        await page.evaluate(()=>{delete window.testRun;});
      }
    }

    async function runRoute(route, MID_S, prefix = '') {
      await prepareDriver(route,false);
      const LENGTH = route.length;

      try {
        const run = (untilS, frames) => page.evaluate(([s, n]) => window.testRun.drive(s, n), [untilS, frames]);
        const mid = await run(MID_S, 60 * Math.ceil(route.distanceAt(MID_S) / 14 + 15));
        assert(mid.startS < 1, `起点不是 s=0：${mid.startS}`);
        assert(mid.s >= MID_S, `没开到指定弯道，停在 s=${mid.s.toFixed(1)}`);
        assert(mid.speed > 40, `弯道车速过低：${mid.speed.toFixed(0)} km/h`);
        await shot(prefix + 'midway.jpg');

        const end = await run(LENGTH, 60 * Math.ceil(route.distanceAt(LENGTH) / 14));
        assert(end.finished, `未完赛，停在 s=${end.s.toFixed(1)}`);
        await releaseAll();
        await page.evaluate(() => {
          const { input, step } = window.game;
          input.gas = input.back = input.left = input.right = false;
          for (let i = 0; i < 180; i++) step(1 / 60); // 过线后让游戏自己刹停
        });
        await page.waitForTimeout(800);
        await shot(prefix + 'finish.jpg');

        const ui = await page.evaluate(() => ({
          time: document.querySelector('#finish-time').textContent.trim(),
          speed: Number(document.querySelector('#finish-speed').textContent),
        }));
        const seconds = end.frames / 60;
        const average = route.distanceAt(LENGTH) / seconds * 3.6;
        const offroad = end.offroad / 60;
        const summary = `结算用时 ${ui.time}、均速 ${ui.speed} km/h；物理 ${seconds.toFixed(1)} s，最高 ${end.maxSpeed.toFixed(0)} km/h，` +
          `弯道截图 ${mid.speed.toFixed(0)} km/h @ s=${Math.round(mid.s)}，最大偏离目标线 ${end.maxLateral.toFixed(2)} m，偏离路面 ${offroad.toFixed(2)} s`;
        assert(end.maxJump < 1, `单帧位移 ${end.maxJump.toFixed(2)} m，疑似瞬移`);
        assert(seconds > route.distanceAt(LENGTH) / 32 && seconds < route.distanceAt(LENGTH) / 15, `用时不合理：${summary}`);
        assert(ui.speed > 55 && ui.speed < 115 && Math.abs(ui.speed - average) < 3, `结算均速异常：${summary}`);
        assert(end.maxSpeed < 115, `最高车速异常：${summary}`);
        assert(offroad === 0, `驶出路面：${summary}`);
        return summary;
      } finally {
        await page.evaluate(() => {
          const { input } = window.game;
          input.gas = input.back = input.left = input.right = false;
          delete window.testRun;
        });
      }
    }

    const [lake, pass, glacier] = routes;
    function measure(route) {
      let length = 0;
      for (let s = 0; s < route.length; s += 0.5) {
        const t = Math.min(route.length, s + 0.5);
        length += Math.hypot(t - s, route.roadX(t) - route.roadX(s), route.roadY(t) - route.roadY(s));
      }
      assert(Math.abs(length - 20000) < 0.1, '中心线长度异常 ' + length);
      return length.toFixed(2) + ' m';
    }
    await check('羌塘沿路 20 公里和八段地貌，检查路面、导航与回正', async () => {
      for (const [i, s] of [0, 3098, 5330, 7650, 10250, 12810, 14570, 17870].entries()) {
        await reset(s);
        await action('reset');
        const car = await state();
        assert(Math.abs(car.pos[0] - lake.roadX(s)) < 0.05 && Math.abs(car.pos[1] - lake.roadY(s)) < 0.4, '回正位置异常 ' + s);
        assert((await page.locator('#stage-name').textContent()).includes(stages[i].name), '路段异常 ' + s);
        assert(await page.locator('#remain').textContent() === ((20000 - lake.distanceAt(s)) / 1000).toFixed(2), '里程异常 ' + s);
        if (i) await shot('.tools/changthang-' + i + '.jpg');
      }
      return measure(lake);
    });
    async function suspensionTest() {
      await reset(5340);
      const stats = await page.evaluate(() => {
        const { car, drive, step, input } = window.game;
        const pivots = ['FL','FR','RL','RR'].map(n => car.getObjectByName('wheel' + n));
        const stats = { twist: 0, error: 0, peak: 0, lift: 0, dive: 0 };
        try {
          for (let i=0; i<180; i++) {
            input.gas = i<104;
            input.back = !input.gas;
            step(1/60);
            const [fl, fr, rl, rr] = drive.travel;
            stats.twist = Math.max(stats.twist,Math.abs(fl-fr-rl+rr));
            stats.lift = Math.max(stats.lift,drive.lean.pitch);
            stats.dive = Math.min(stats.dive,drive.lean.pitch);
            pivots.forEach((p,j) => {
              const actual = (p.position.y - 0.42)*p.parent.scale.y;
              stats.error = Math.max(stats.error, Math.abs(actual-drive.travel[j]));
              stats.peak = Math.max(stats.peak,Math.abs(actual));
            });
          }
          return stats;
        } finally { input.gas = input.back = false; }
      });
      assert(stats.twist > 0.002 && stats.error < 0.0001 && stats.peak <= 0.181 &&
        stats.lift > 0.01 && stats.dive < -0.01, JSON.stringify(stats));
      await action('reset');
      assert(await page.evaluate(() => !game.drive.lean.pitch && !game.drive.lean.roll), '回正后仍在晃动');
      return '最大轮跳 ' + (stats.peak*100).toFixed(1) + ' cm';
    }
    await check('探险车四轮独立行程与加减速俯仰', suspensionTest);
    await check('灯型切换与倒车照明', async () => {
      await reset(620);
      const profiles = {};
      for (const mode of ['low','high','fog','off']) {
        await page.keyboard.press('KeyB');
        const beam = await page.evaluate(() => {
          const light = game.car.getObjectByName('leftBeam');
          return { distance: light.distance, angle: light.angle, power: light.intensity, mode: game.drive.lights };
        });
        profiles[mode] = beam;
        assert(beam.mode === mode, '车灯快捷键异常');
      }
      await page.keyboard.press('KeyB');
      const { low,high,fog,off } = profiles;
      assert(high.distance > low.distance && low.distance > fog.distance && fog.angle > low.angle &&
        high.power > low.power && off.power === 0, JSON.stringify(profiles));
      await holding(['KeyS'], () => step(45));
      assert(await page.evaluate(() => game.car.getObjectByName('reverseBeam').intensity > 0), '倒车灯未亮');
      await action('reset');
      assert(await page.evaluate(() => !game.car.getObjectByName('reverseBeam').intensity), '倒车灯未熄灭');
    });
    await check('行程中切换车辆、时段和天气，保留位置并切入驾驶舱', async () => {
      await reset(9534);
      const before = await state();
      await action('routes');
      await shot('.tools/trip.jpg');
      await page.locator('[data-car="tank300"]').click();
      await page.locator('[data-time="night"]').click();
      await page.keyboard.press('Escape');
      assert((await state()).s === before.s, '切换车辆丢失进度');
      assert(await page.evaluate(() => !!game.car.getObjectByName('tank300') &&
        game.car.children.filter(c => c.isSpotLight && c.intensity > 0).length === 2), '车身或车灯异常');
      assert(await page.evaluate(() => {
        const part = name => game.car.getObjectByName(name);
        const hide = part('interior:hide');
        const grip = part('steeringWheel').getObjectByName('steer:hide');
        const colors = hide.geometry.attributes.color;
        let wine = false;
        for (let i=0; i<colors.count; i++) {
          if (colors.getX(i)>0.12 && colors.getX(i)>3*colors.getY(i)) wine=true;
        }
        return wine && grip.material === hide.material && !!grip.material.bumpMap &&
          part('body:optic').material.transparent &&
          part('mirrorLeft').geometry.attributes.position.count > 100;
      }), 'GLB 皮革顶点色、方向盘、灯罩或外镜曲面异常');
      await shot('.tools/tank-lake-night.jpg');
      await action('camera');
      await shot('.tools/tank-lake-cockpit.jpg');
      // 侧镜使用独立纹理，快捷环视不改变转向，并在松键后回到驾驶位。
      const viewBefore = await state();
      for (const [key,side] of [['KeyQ','Left'], ['KeyE','Right']]) {
        await holding([key], async () => {
          await step(28);
          const aligned = await page.evaluate(name => {
            game.render();
            const { car, camera, drive } = game;
            const mirror = car.getObjectByName('mirror'+name);
            const textures = ['Left','Right','Interior'].map(s => car.getObjectByName('mirror'+s).material.map);
            const point = mirror.getWorldPosition(camera.position.clone()).project(camera);
            return mirror.visible && new Set(textures).size === 3 && Math.abs(point.x) < 0.3 &&
              Math.abs(point.y) < 0.3 && camera.fov < 45 && Math.abs(drive.steer)<0.01;
          },side);
          assert(aligned, key+' 没有对准独立后视镜');
        });
        await step(42);
        assert(dot(viewBefore.camForward,(await state()).camForward)>0.999,'松开 '+key+' 后未回正');
      }
      const instruments = () => page.evaluate(() => {
        const { car } = game;
        const panel = car.getObjectByName('interior:digitalDashboard').material;
        const wheel = car.getObjectByName('steeringWheel');
        const axle = name => car.getObjectByName('wheel' + name).position.z;
        const dial = panel.map.image.getContext('2d').getImageData(95,105,120,90);
        return {
          speedPixels: dial.data.reduce((sum,v,i) => sum + (i%4 === 0 ? v : 0),0),
          rotation: wheel.rotation.z, brightness: panel.color.r,
          wheelbase: axle('RL')-axle('FL'), analog: !!car.getObjectByName('gauges'),
        };
      });
      const parked = await instruments();
      assert(!parked.analog && parked.brightness < 1 && Math.abs(parked.wheelbase-2.75)<1e-5,
        '坦克 300 夜间双屏或轴距异常');
      await holding(['KeyW','KeyD'], () => step(32));
      const moving = await instruments();
      assert(moving.rotation < -0.1 && moving.speedPixels !== parked.speedPixels, '转向或双屏车速未随行驶更新');
      await reset(before.s);
      await action('camera');
      for (const [weather, time] of [['rain','dawn'],['snow','day'],['fog','dusk'],['cloud','night'],['clear','auto']]) {
        await action('routes');
        await page.locator('[data-weather="' + weather + '"]').click();
        await page.locator('[data-time="' + time + '"]').click();
        await action('routes');
        await step(2);
        const data = await page.evaluate(() => ({
          precipitation: game.scene.getObjectByName('precipitation').visible,
          fog: game.scene.fog.density, grip: game.drive.grip,
        }));
        const falling = ['rain', 'snow'].includes(weather);
        assert(data.precipitation === falling && (data.grip < 1) === falling, '降水或抓地力异常 ' + weather);
        assert((data.fog > 0.01) === (weather === 'fog'), '雾密度异常');
        if (weather === 'rain') {
          await action('camera');
          const snapshot = () => page.evaluate(() => {
            const drops = game.car.getObjectByName('windscreenRain');
            const attr = drops.geometry.getAttribute('drop');
            const sky = game.scene.getObjectByName('sky').material.uniforms;
            let cleared = 0;
            for (let i=0; i<attr.count; i++) if (attr.getW(i) < 0) cleared++;
            return [game.car.getObjectByName('wiper').rotation.z,cleared,sky.wind.value.x,game.drive.wipers];
          });
          const start = await snapshot();
          await step(22);
          const wiping = await snapshot();
          assert(wiping[0] > start[0] && wiping[1] > start[1]+50 && wiping[2] > start[2], '雨刷、水滴或云层未更新');
          await shot('.tools/rain-cockpit.jpg');
          await action('pause');
          await step(35);
          assert(JSON.stringify(await snapshot()) === JSON.stringify(wiping), '暂停后雨刷或云层继续运动');
          await action('pause');
          for (const mode of ['slow','fast','off','slow']) {
            await page.keyboard.press('KeyV');
            assert((await snapshot())[3] === mode, '雨刷切换异常 ' + mode);
            if (mode === 'off') {
              await step(30);
              assert(Math.abs((await snapshot())[0]-0.075) < 1e-6, '雨刷没有归位');
            }
          }
          await action('camera');
        }
        await shot('.tools/lake-' + weather + '.jpg');
      }
      await suspensionTest();
      await action('routes');
      await page.locator('[data-car="expedition"]').click();
      await action('routes');
      assert(await page.evaluate(() => !!game.car.getObjectByName('expeditionVehicle')), '不能恢复探险车');
    });
    await check('羌塘三条观景与补给支路', () => testSpurs(lake));
    await check('北岸垭口全程（从 s=0，不瞬移）', async () => {
        const summary = await runRoute(lake, 420);
        assert(await page.locator('#finish-title').textContent() === lake.goal, '终点名称异常');
        assert(await page.locator('#finish-alt').textContent() === '4911', '终点海拔异常');
        assert(await page.locator('#remain').textContent() === '0.00', '终点剩余里程异常');
        return summary;
      });

    async function switchRoute(id) {
      await page.locator(`[data-route="${id}"]`).click();
      await page.waitForURL((u) => u.searchParams.get('route') === id);
      await page.waitForFunction(() => !!window.game, null, { timeout: 120000 });
      await page.locator('#loader').waitFor({ state: 'hidden' });
    }

    await check('切换到青藏公路，核对起点、暂停和回正', async () => {
      await page.locator('#finish [data-action="routes"]').click();
      await page.locator('[data-car="tank300"]').click();
      await switchRoute(pass.id);
      assert(await page.evaluate(() => !!game.car.getObjectByName('tank300')), '换线丢失车辆选择');
      const value = (id) => page.locator('#' + id).textContent();
      assert(await value('altitude') === '5086' && await value('remain') === '20.00', '新路线起点数据异常');
      await shot('.tools/tanggula-start.jpg');
      await holding(['KeyW'], () => step(90));
      const before = await state();
      await page.keyboard.press('KeyL');
      await step(60);
      assert(before.speed > 0 && (await state()).s === before.s, '选线时车辆没有暂停');
      await page.keyboard.press('Escape');
      await reset(2100);
      await holding(['KeyW', 'KeyA'], () => step(50));
      await action('reset');
      const car = await state();
      const dx = pass.roadX(car.s + 0.5) - pass.roadX(car.s - 0.5);
      const lateral = (car.pos[0] - pass.roadX(car.s)) / Math.hypot(1, dx);
      assert(car.speed === 0 && Math.abs(lateral - 1.74) < 0.02, '回正未停在右侧车道');
    });
    await check('青藏线 20 公里与八段地貌、右车道回正、路段导航', async () => {
      for (const [i, s] of [0, 2950, 5190, 7740, 9860, 12360, 14720, pass.length - 50].entries()) {
        await reset(s);
        await action('reset');
        const car = await state();
        const dx = pass.roadX(s + 0.5) - pass.roadX(s - 0.5);
        assert(Math.abs((car.pos[0] - pass.roadX(s)) / Math.hypot(1, dx) - 1.74) < 0.02, '右车道位置异常');
        assert((await page.locator('#stage-name').textContent()).includes(passStages[i].name), '路段异常 ' + s);
        assert(await page.locator('#remain').textContent() === ((20000 - pass.distanceAt(s)) / 1000).toFixed(2), '里程异常');
        await shot('.tools/tanggula-' + i + '.jpg');
      }
      await shot('.tools/tanggula-summit.jpg');
      return measure(pass);
    });
    await check('同一路段从 60 km/h 制动，比较晴天、雨天和雪天', async () => {
      const distances = [];
      for (const weather of ['clear', 'rain', 'snow']) {
        await reset(3280);
        await action('routes');
        await page.locator('[data-weather="' + weather + '"]').click();
        await action('routes');
        const distance = await page.evaluate(() => {
          const { car, input, drive, step } = window.game;
          input.gas = true;
          // The 8-speed drivetrain needs a longer run-up, especially on snow.
          for (let i = 0; i < 480 && drive.speed < 60 / 3.6; i++) step(1/60);
          input.gas = false;
          if (drive.speed < 60 / 3.6) return -1;
          const start = car.position.clone();
          input.back = true;
          for (let i = 0; i < 240 && drive.speed > 0.4; i++) step(1/60);
          input.back = false;
          return drive.speed <= 0.4 ? start.distanceTo(car.position) : -1;
        });
        distances.push(distance);
      }
      await action('routes');
      await page.locator('[data-weather="clear"]').click();
      await action('routes');
      const [dry, rain, snow] = distances;
      assert(dry > 0 && dry < rain && rain < snow, '制动距离异常 ' + distances);
      return distances.map(d => d.toFixed(1) + ' m').join(' / ');
    });
    await check('青藏线三条观景与补给支路', () => testSpurs(pass));
    await check('唐古拉山口全程（右侧车道，从 s=0，不瞬移）', async () => {
      const summary = await runRoute(pass, 1860, '.tools/tanggula-');
      assert(await page.locator('#finish-title').textContent() === pass.goal, '终点名称异常');
      assert(await page.locator('#finish-alt').textContent() === '5231', '终点海拔异常');
      assert(await page.locator('#remain').textContent() === '0.00', '终点剩余里程异常');
      return summary;
    });
    await check('切换到冰川公路，雪峰、湖盆、雪松林、蓝冰壁和动物动画', async () => {
      await action('routes');
      await switchRoute(glacier.id);
      const counts = await page.evaluate(() => {
        const names = ['snow-cedars','blue-seracs','alpine-peak','antelope-body','fork-sign'];
        return names.map(name=>game.scene.getObjectsByProperty('name', name).length);
      });
      assert(counts.every(v=>v>0), '场景缺失 '+counts);
      await reset(90);
      const animal = () => page.evaluate(()=>game.scene.getObjectByName('antelope-body').instanceMatrix.array[12]);
      const before = await animal();
      await step(90);
      assert(Math.abs(await animal()-before)>3, '羚羊未对来车作出反应');
      for(const [i,stage] of glacierStages.entries()) {
        await reset(stage.s+84);
        assert((await page.locator('#stage-name').textContent()).includes(stage.name), '缺少景区 '+i);
        if ([0,2,5,6,7].includes(i)) await shot('.tools/glacier-'+i+'.jpg');
      }
      return measure(glacier);
    });
    await check('冰川公路三条观景与补给支路', () => testSpurs(glacier));
    await check('雪冠垭口全程，不瞬移', async () => {
      const result = await runRoute(glacier,7850,'.tools/glacier-');
      assert(await page.locator('#finish-title').textContent()===glacier.goal, '终点名称异常');
      assert(await page.locator('#finish-alt').textContent()==='4838', '海拔异常');
      return result;
    });
    await check('重开保留新线，从暂停菜单返回湖岸', async () => {
      await action('restart');
      assert((await state()).s === 0 && await page.locator('#remain').textContent() === '20.00', '重开异常');
      await action('pause');
      await page.locator('#pause [data-action="routes"]').click();
      await page.keyboard.press('Escape');
      assert(await page.locator('#pause').isVisible(), '选线返回后应继续暂停');
      await page.locator('#pause [data-action="routes"]').click();
      await switchRoute(lake.id);
      assert(await page.locator('#remain').textContent() === '20.00', '湖岸里程异常');
    });

    await check('碰撞框截图 debug.jpg', async () => {
      await action('restart');
      await reset(testS);
      await page.evaluate(() => window.game.drive.debug(true));
      try {
        await step(2);
        return await shot('debug.jpg');
      } finally {
        await page.evaluate(() => window.game.drive.debug(false));
      }
    });

    await check('地图选段、定速巡航、制动退出和探索进度', async () => {
      await action('restart');
      await page.keyboard.press('n');
      const startProgress = await page.locator('#discovered').textContent();
      const sections = page.locator('#segments button');
      assert(await sections.count() === stages.length, '景区缺失');
      await sections.nth(3).click();
      assert((await state()).s === stages[3].s, '选段起点不正确');
      await page.locator('#mini').click();
      assert(await page.locator('#discovered').textContent() === startProgress, '跳转误计入探索');
      await sections.first().click();
      for (let i = 0; i < 4; i++) await page.keyboard.press('Minus');
      await page.keyboard.press('t');
      await step(210);
      const moving = await state();
      assert(Math.abs(moving.speed * 3.6 - 40) < 1.5, '定速异常 ' + moving.speed * 3.6);
      await page.keyboard.press('n');
      await step(30);
      assert((await state()).s === moving.s, '地图打开后车辆仍在移动');
      await page.keyboard.press('Escape');
      await holding(['KeyS'], () => step(8));
      assert(await page.locator('[data-action="cruise"]').getAttribute('aria-pressed') === 'false', '刹车未取消');
      return '目标 40 km/h，实测 ' + (moving.speed * 3.6).toFixed(1);
    });

    await check('跟拍、环绕、俯瞰、自由镜头与景深照片下载', async () => {
      await action('restart');
      await reset(stages[3].s);
      await page.keyboard.press('g');
      const high = await state();
      assert(high.cam[1] - high.pos[1] > 10, '跟拍高度不足');
      await page.keyboard.press('g');
      const orbit = await state();
      await step(60);
      assert(dist(orbit.cam, (await state()).cam) > 3, '没有环绕');
      await page.keyboard.press('g');
      const top = await state();
      assert(top.cam[1] - top.pos[1] > 60, '俯瞰高度不足');
      await page.keyboard.press('c');
      await page.keyboard.press('o');
      const before = await state();
      await holding(['KeyW','KeyE'], () => step(30));
      const after = await state();
      assert(after.s === before.s && dist(after.cam,before.cam) > 1, '拍照没有冻结车辆或不能移动');
      await page.evaluate(() => {
        for (const [id,v] of [['blur',6],['focal',45],['focus',12]]) {
          const slider = document.getElementById(id);
          slider.value = v;
          slider.dispatchEvent(new Event('input'));
        }
      });
      let image;
      try {
        const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="capture"]').click()]);
        image = await page.locator('#last-shot img').evaluate(async img => {
          await img.decode();
          const blob = await (await fetch(img.src)).blob();
          return { url: img.src, type: blob.type, bytes: blob.size, width: img.naturalWidth, height: img.naturalHeight };
        });
        assert(download.url() === image.url && download.suggestedFilename().endsWith('.png'), '下载内容与预览不符');
        assert(image.type === 'image/png' && image.bytes > 50000 && image.width === 1600 && image.height === 900, '照片尺寸或内容异常');
        if (await download.failure()) console.log('  浏览器未落盘，已从同一下载链接解码验证 PNG');
      } finally {
        await page.keyboard.press('Escape');
      }
      assert(dist(before.cam,(await state()).cam) < 0.1, '退出拍照没有恢复机位');
      return image.width + ' × ' + image.height;
    });

    await check('画质切换与近景细节分级', async () => {
      await action('routes');
      const samples = [];
      for (const quality of ['low','medium','ultra','high']) {
        await page.locator('[data-quality="' + quality + '"]').click();
        samples.push(await page.evaluate(() => {
          const { renderer, scene } = game;
          const sun = scene.children.find(c => c.isDirectionalLight);
          return [renderer.getPixelRatio(), sun.shadow.mapSize.x, renderer.info.render.triangles];
        }));
      }
      await action('routes');
      assert(samples[0][0] < 1 && samples[2][1] > samples[3][1] && samples[3][1] > samples[1][1], '分辨率或阴影没有切换');
      assert(samples[0][2] < samples[3][2], '低画质没有降低三角形数');
      return '当前视角低 / 高画质三角形数 ' + samples[0][2] + ' / ' + samples[3][2];
    });

    await check('本地存档在重新加载后恢复，巡航保持关闭', async () => {
      await page.goto(url + '?test&save', { timeout: 120000 });
      const ready = async () => {
        await page.waitForFunction(() => !!window.game, null, { timeout: 120000 });
        await page.locator('#loader').waitFor({ state: 'hidden' });
      };
      await ready();
      await action('routes');
      for (const choice of ['car="tank300"', 'time="night"', 'weather="rain"', 'quality="low"']) {
        await page.locator('[data-' + choice + ']').click();
      }
      await action('routes');
      await action('atlas');
      await page.locator('#segments button').nth(4).click();
      await action('cruise');
      await step(180);
      await action('atlas');
      const snapshot = await state();
      const odometer = await page.locator('#odometer').textContent();
      const explored = parseFloat(await page.locator('#discovered').textContent());
      assert(explored > 0 && explored <= 0.3, '选段或行驶探索异常 ' + explored);
      await page.reload({ timeout: 120000 });
      await ready();
      const restored = await state();
      assert(Math.abs(snapshot.s-restored.s)<0.01 && restored.speed===0, '恢复位置或车速异常');
      assert(await page.locator('[data-action="cruise"]').getAttribute('aria-pressed') === 'false', '恢复后误开巡航');
      await action('routes');
      const chosen = await page.locator('#choices [aria-pressed=true]').allTextContents();
      assert(['坦克 300','夜晚','降雨','低'].every(v => chosen.includes(v)), '选项丢失');
      await action('routes');
      await action('atlas');
      assert(await page.locator('#odometer').textContent() === odometer, '总里程丢失');
    });

    await check('普通模式可启动', async () => {
      const normal = await context.newPage();
      watch(normal, 'normal');
      await normal.goto(url, { waitUntil: 'load', timeout: 120000 });
      await normal.locator('#depart').click();
      await normal.locator('#loader.done').waitFor({ state: 'attached', timeout: 120000 });
      await normal.locator('#loader').waitFor({ state: 'hidden' });
      await normal.close();
    });

    await check('SHANWAN 原始读数（模拟空 mapping、13 键 10 轴）', async () => {
      const source = await readFile(path.join(root, 'gamepad.js'), 'utf8');
      const unit = await context.newPage();
      try {
        watch(unit, 'shanwan');
        const problems = await unit.evaluate(async (moduleUrl) => {
          const { createGamepad } = await import(moduleUrl);
          let pad = null;
          Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
          const problems = [];
          const expect = (label, actual, wanted) => {
            const [a, w] = [JSON.stringify(actual), JSON.stringify(wanted)];
            if (a !== w) problems.push(`${label} 得到 ${a}，应为 ${w}`);
          };
          let reader = createGamepad();
          const read = ({ axes = {}, buttons = [], count = 10, size = 13, mapping = '',
            id = 'PS3/PC Gamepad (Vendor: 2563 Product: 0575)' } = {}) => {
            pad = {
              id, mapping, index: 0, connected: true,
              axes: Array.from({ length: count }, (_, i) => axes[i] ?? 0),
              buttons: Array.from({ length: size }, (_, i) => ({ pressed: buttons.includes(i), value: +buttons.includes(i) })),
            };
            return reader.poll();
          };
          const drive = (controls) => { const f = read(controls); return [f.gas, f.brake, f.steer]; };
          const hat = (n) => ({ axes: { 9: 2 * n / 7 - 1 } });

          expect('型号类型', read().type, 'shanwan');
          for (const [name, v] of [['初始 0', 0], ['n=8', 9 / 7], ['n=15', 23 / 7]]) {
            expect(`帽子中立 ${name}`, drive({ axes: { 9: v } }), [0, 0, 0]);
          }
          [[1, 0, 0], [1, 0, 1], [0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 1, -1], [0, 0, -1], [1, 0, -1]]
            .forEach((wanted, n) => expect(`帽子方向 ${n}`, drive(hat(n)), wanted));

          let f = read({ axes: { 2: 1, 5: -1 } });
          expect('右摇杆用轴 2 / 5', [f.lookX > 0.5, f.lookY < -0.5], [true, true]);
          f = read({ axes: { 3: 1, 4: 1 } });
          expect('10 轴时忽略轴 3 / 4', [f.lookX, f.lookY], [0, 0]);
          expect('短数组右 Y 回落轴 3', read({ count: 4, axes: { 3: 1 } }).lookY > 0.9, true);

          expect('左摇杆前推', drive({ axes: { 1: -1 } }), [1, 0, 0]);
          expect('左摇杆后拉', drive({ axes: { 1: 1 } }), [0, 1, 0]);
          expect('左摇杆死区', drive({ axes: { 0: 0.1, 1: -0.1 } }), [0, 0, 0]);
          const half = read({ axes: { 1: -0.6 } }).gas;
          expect('左摇杆半推是模拟量', half > 0.3 && half < 0.7, true);
          for (const i of [5, 7]) expect(`肩键 ${i} 加速`, drive({ buttons: [i] }), [1, 0, 0]);
          for (const i of [4, 6]) expect(`肩键 ${i} 制动`, drive({ buttons: [i] }), [0, 1, 0]);

          for (const [index, standard] of [[2, 0], [1, 1], [3, 2], [0, 3], [8, 9], [9, 8]]) {
            read();
            expect(`原始键 ${index} 边沿`, [...read({ buttons: [index] }).pressed], [standard]);
            expect(`原始键 ${index} 按住不重复`, [...read({ buttons: [index] }).pressed], []);
          }
          read();
          f = read({ buttons: [12] });
          expect('Guide 不当方向上', [f.gas, [...f.pressed]], [0, []]);

          reader = createGamepad();
          const held = { axes: { 1: -1, 9: -1 }, buttons: [2, 5] };
          read(held);
          f = read(held);
          expect('连接时已按住的控件忽略', [f.gas, f.hand, [...f.pressed]], [0, false, []]);
          read();
          expect('松开后生效', drive({ axes: { 1: -1 } }), [1, 0, 0]);

          reader = createGamepad();
          expect('其他无映射手柄仍忽略', read({ id: 'Unknown Pad' }).connected, false);
          const standard = { mapping: 'standard', size: 17, count: 4 };
          reader = createGamepad();
          expect('同名 standard 手柄类型', read(standard).type, 'ps');
          expect('standard 键 12 仍是上', drive({ ...standard, buttons: [12] }), [1, 0, 0]);
          expect('standard 左摇杆 Y 不驱动', drive({ ...standard, axes: { 1: -1 } }), [0, 0, 0]);
          return problems;
        }, `data:text/javascript;charset=utf-8,${encodeURIComponent(source)}`);
        assert(!problems.length, problems.join('；'));
      } finally {
        await unit.close();
      }
    });

    // 手柄测试用独立页面：模拟只装在这一页，不影响上面的测试；结束即关页。
    await check('手柄页面启动（模拟 standard 与 SHANWAN 手柄，index=1）', async () => {
      const padPage = await context.newPage();
      try {
        watch(padPage, 'gamepad');
        await padPage.addInitScript(() => {
          let pad = null;
          let stamp = 0;
          const button = (value) => ({ pressed: value > 0.12, touched: value > 0, value });
          // 与 Chrome 一样每次返回快照；0、2、3 号位为空
          Object.defineProperty(navigator, 'getGamepads', {
            configurable: true,
            value: () => {
              const list = [null, pad && { ...pad, axes: [...pad.axes], buttons: pad.buttons.map((b) => ({ ...b })) }, , null];
              return list;
            },
          });
          const announce = (type, gamepad) => {
            const event = new Event(type);
            Object.defineProperty(event, 'gamepad', { value: gamepad });
            window.dispatchEvent(event);
          };
          // 每次给出完整状态，没写到的轴和按键都回中
          window.fakePad = {
            set({ axes = {}, buttons = {}, raw = false } = {}) {
              const added = !pad;
              pad = {
                id: raw ? 'PS3/PC Gamepad (Vendor: 2563 Product: 0575)' : 'Test Controller (STANDARD GAMEPAD)',
                index: 1, connected: true, mapping: raw ? '' : 'standard',
                timestamp: ++stamp,
                axes: Array.from({ length: raw ? 10 : 4 }, (_, i) => axes[i] ?? 0),
                buttons: Array.from({ length: raw ? 13 : 17 }, (_, i) => button(buttons[i] ?? 0)),
              };
              if (added) announce('gamepadconnected', pad);
            },
            disconnect() {
              const old = pad;
              pad = null;
              if (old) announce('gamepaddisconnected', { ...old, connected: false });
            },
          };
        });
        await padPage.goto(`${url}?test`, { waitUntil: 'load', timeout: 120000 });
        await padPage.waitForFunction(() => window.game?.step, null, { timeout: 120000 });
        await padPage.locator('#loader').waitFor({ state: 'hidden' });
        await checkGamepad(padPage);
      } finally {
        await padPage.close();
      }
    });
  }

  await check('WebGL 状态正常', async () => {
    const gl = await page.evaluate(() => {
      window.game.render();
      const context = window.game.renderer.getContext();
      return { lost: context.isContextLost(), error: context.getError() };
    });
    assert(!gl.lost && gl.error === 0, JSON.stringify(gl));
  });
} catch (error) {
  failures.push('启动');
  console.log(`✗ 启动失败：${error.message.split('\n')[0]}`);
} finally {
  await browser.close();
}

await check('没有控制台 / shader / 联网错误', () => {
  if (errors.length) console.log([...new Set(errors)].slice(0, 20).join('\n'));
  assert(!errors.length, `${errors.length} 条`);
});

console.log(failures.length ? `\n失败 ${failures.length} 项：${failures.join('、')}` : '\n全部通过');
process.exit(failures.length ? 1 : 0);
