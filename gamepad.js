// 手柄读取：认 standard 映射，另给一款无映射的 SHANWAN USB 手柄做适配。每个渲染帧 poll() 一次，给出本帧的模拟量与新按下的按键，不直接操作游戏。
// 连接、换手柄、切回前台时已经按着 / 推着的控件一律忽略，直到松开一次。
const STICK_DEADZONE = 0.15, LOOK_DEADZONE = 0.18, TRIGGER_DEADZONE = 0.05;
const STEER_CURVE = 1.6; // >1：摇杆中段更细腻，推满仍是满舵
const A = 0, LT = 6, RT = 7, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

// SHANWAN USB（2563:0575）原始布局 → standard 序号：下标是 standard 序号，值是原始按键序号。
// 实体下×=2、右○=1、左□=3、上△=0；L1/R1 是数字键，并入 L2/R2；Start=8、Select=9；
// 原始 12 是 Guide，不是方向上，不使用。
const SHANWAN_KEYS = [[2], [1], [3], [0], [], [], [4, 6], [5, 7], [9], [8], [], []];

const axis = (v) => Math.max(-1, Math.min(1, v || 0));
// 去掉死区后重新映射到 0..1
const past = (v, zone) => (v > zone ? (Math.min(v, 1) - zone) / (1 - zone) : 0);

export function padTypeOf(id) {
  if (/xbox|xinput|045e/i.test(id)) return 'xbox';
  if (/054c|sony|playstation|dualsense|dualshock|\bps[345]\b/i.test(id)) return 'ps';
  return 'generic';
}

const isShanwan = (p) => !p.mapping && /PS3\/PC Gamepad|2563.*0575/i.test(p.id);

const usable = (p) => !!p && p.connected !== false && (p.mapping === 'standard' || isShanwan(p))
  && p.buttons?.length > 0 && p.axes?.length >= 2;

// 十字帽原始值 = 2n/7-1（n=0..7，从上起顺时针）。初始的 0 和松开时的 >1 都是中立，
// 所以要直接判原始值，不能先夹到 [-1, 1]。返回 [上, 下, 左, 右]。
function hatDirections(v) {
  const n = Math.round((v + 1) * 3.5);
  const on = n >= 0 && n <= 7 && Math.abs(v - (2 * n / 7 - 1)) < 0.1;
  return [n === 7 || n <= 1, n >= 3 && n <= 5, n >= 5, n >= 1 && n <= 3].map((d) => on && d);
}

// 整理成 standard 的按键与 [左X, 左Y, 右X, 右Y]
function shanwanLayout({ buttons, axes }) {
  const held = (i) => !!(buttons[i]?.pressed || buttons[i]?.value > 0.5);
  const down = [...SHANWAN_KEYS.map((raw) => raw.some(held)), ...hatDirections(axes[9])];
  return {
    buttons: down.map((pressed) => ({ pressed, value: +pressed })),
    axes: [axes[0], axes[1], axes[2], axes[axes.length >= 6 ? 5 : 3]], // 右 Y 是 Rz
  };
}

function listPads() {
  try {
    return Array.from(navigator.getGamepads?.() ?? []).filter(usable);
  } catch {
    return []; // 权限策略等原因禁用时当作没有手柄
  }
}

export function createGamepad(signal) {
  let current = null, frame = null;
  let fresh = true, away = false, engaged = false;
  let blocked = new Set(), previous = new Set(); // 元素为按键序号，或摇杆 'move' / 'drive' / 'look'

  window.addEventListener('blur', () => { away = true; fresh = true; }, {signal});
  window.addEventListener('focus', () => { away = false; }, {signal});
  document.addEventListener('visibilitychange', () => { fresh = true; }, {signal});

  function poll() {
    const pads = listPads();
    let pad = current && pads.find((p) => p.index === current.index && p.id === current.id);
    let lost = false;
    if (!pad) {
      lost = engaged; // 正在用的手柄没了
      pad = pads[0];
      current = pad ? { index: pad.index, id: pad.id, type: isShanwan(pad) ? 'shanwan' : padTypeOf(pad.id) } : null;
      engaged = false;
      fresh = true;
    }
    frame = {
      connected: !!pad, type: current?.type ?? 'generic', lost,
      steer: 0, gas: 0, brake: 0, hand: false, lookX: 0, lookY: 0, pressed: new Set(),
    };
    if (!pad || away || document.hidden) {
      fresh = true;
      return frame;
    }

    const shanwan = current.type === 'shanwan';
    const { buttons, axes } = shanwan ? shanwanLayout(pad) : pad;
    const values = Array.from(buttons, (b) => b?.value || (b?.pressed ? 1 : 0));
    const lx = axis(axes[0]), rx = axis(axes[2]), ry = axis(axes[3]);
    const ly = shanwan ? axis(axes[1]) : 0; // 仅 SHANWAN：左摇杆前推油门、后拉制动
    const push = Math.hypot(rx, ry);
    const active = new Set();
    values.forEach((v, i) => {
      if (i === LT || i === RT ? v > TRIGGER_DEADZONE : buttons[i]?.pressed || v > 0.5) active.add(i);
    });
    if (Math.abs(lx) > STICK_DEADZONE) active.add('move');
    if (Math.abs(ly) > STICK_DEADZONE) active.add('drive');
    if (push > LOOK_DEADZONE) active.add('look');

    if (fresh) {
      fresh = false;
      blocked = new Set(active);
    } else {
      for (const key of blocked) if (!active.has(key)) blocked.delete(key);
    }
    const live = (key) => active.has(key) && !blocked.has(key);
    for (const key of active) {
      if (!live(key)) continue;
      engaged = true;
      if (typeof key === 'number' && !previous.has(key)) frame.pressed.add(key);
    }
    previous = active;

    const trigger = (i) => (live(i) ? past(values[i], TRIGGER_DEADZONE) : 0);
    const dpad = (live(RIGHT) ? 1 : 0) - (live(LEFT) ? 1 : 0);
    frame.steer = dpad || (live('move') ? Math.sign(lx) * past(Math.abs(lx), STICK_DEADZONE) ** STEER_CURVE : 0);
    const stickY = live('drive') ? Math.sign(ly) * past(Math.abs(ly), STICK_DEADZONE) : 0; // 负值是前推
    frame.gas = live(UP) ? 1 : Math.max(trigger(RT), -stickY);
    frame.brake = live(DOWN) ? 1 : Math.max(trigger(LT), stickY);
    frame.hand = live(A);
    if (live('look')) {
      const k = past(push, LOOK_DEADZONE) / push; // 径向死区
      frame.lookX = rx * k;
      frame.lookY = ry * k;
    }
    return frame;
  }

  return {
    poll,
    /** A 键已用于菜单：松开前不再当手刹。 */
    consumeA() {
      blocked.add(A);
      if (frame) frame.hand = false;
    },
    /** 玩家改用键盘 / 触屏后，手柄断开不再暂停游戏。 */
    disengage() { engaged = false; },
  };
}
