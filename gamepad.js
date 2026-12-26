// 手柄读取：只认 standard 映射。每个渲染帧 poll() 一次，给出本帧的模拟量与新按下的按键，不直接操作游戏。
// 连接、换手柄、切回前台时已经按着 / 推着的控件一律忽略，直到松开一次。
const STICK_DEADZONE = 0.15, LOOK_DEADZONE = 0.18, TRIGGER_DEADZONE = 0.05;
const STEER_CURVE = 1.6; // >1：摇杆中段更细腻，推满仍是满舵
const A = 0, LT = 6, RT = 7, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;

const axis = (v) => Math.max(-1, Math.min(1, v || 0));
// 去掉死区后重新映射到 0..1
const past = (v, zone) => (v > zone ? (Math.min(v, 1) - zone) / (1 - zone) : 0);

export function padTypeOf(id) {
  if (/xbox|xinput|045e/i.test(id)) return 'xbox';
  if (/054c|sony|playstation|dualsense|dualshock|\bps[345]\b/i.test(id)) return 'ps';
  return 'generic';
}

const usable = (p) => !!p && p.connected !== false && p.mapping === 'standard' && p.buttons?.length > 0 && p.axes?.length >= 2;

function listPads() {
  try {
    return Array.from(navigator.getGamepads?.() ?? []).filter(usable);
  } catch {
    return []; // 权限策略等原因禁用时当作没有手柄
  }
}

export function createGamepad() {
  let current = null, frame = null;
  let fresh = true, away = false, engaged = false;
  let blocked = new Set(), previous = new Set(); // 元素为按键序号，或摇杆 'move' / 'look'

  window.addEventListener('blur', () => { away = true; fresh = true; });
  window.addEventListener('focus', () => { away = false; });
  document.addEventListener('visibilitychange', () => { fresh = true; });

  function poll() {
    const pads = listPads();
    let pad = current && pads.find((p) => p.index === current.index && p.id === current.id);
    let lost = false;
    if (!pad) {
      lost = engaged; // 正在用的手柄没了
      pad = pads[0];
      current = pad ? { index: pad.index, id: pad.id, type: padTypeOf(pad.id) } : null;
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

    const values = Array.from(pad.buttons, (b) => b?.value || (b?.pressed ? 1 : 0));
    const lx = axis(pad.axes[0]), rx = axis(pad.axes[2]), ry = axis(pad.axes[3]);
    const push = Math.hypot(rx, ry);
    const active = new Set();
    values.forEach((v, i) => {
      if (i === LT || i === RT ? v > TRIGGER_DEADZONE : pad.buttons[i]?.pressed || v > 0.5) active.add(i);
    });
    if (Math.abs(lx) > STICK_DEADZONE) active.add('move');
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
    frame.gas = live(UP) ? 1 : trigger(RT);
    frame.brake = live(DOWN) ? 1 : trigger(LT);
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
