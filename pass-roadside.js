import * as THREE from 'three';
import { LENGTH, roadX, roadY, route, stages, isGlacier, lakeRoad, sector } from './route.js';
import { heightAt } from './terrain.js';

// 路侧设施使用路面切向坐标系。局部 +Z 面向来车，+X 指向右侧路肩。
export function createPassRoadside(group, { roadPoint, solid, canvasTexture }) {
  const boxes = [];
  function frame(s, lateral) {
    const { x, z } = roadPoint(s, lateral);
    const yaw = -Math.atan(roadX(s + 0.5) - roadX(s - 0.5));
    const origin = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, heightAt(x, z), z);
    function box(dx, dy, dz, w, h, d, color, roll = 0) {
      const m = new THREE.Matrix4().makeRotationZ(roll).scale(new THREE.Vector3(w, h, d));
      boxes.push({ m: m.setPosition(dx, dy, dz).premultiply(origin), color });
    }
    function panel(name, dx, dy, dz, w, h, draw) {
      const map = canvasTexture(1024, Math.round(1024 * h / w), (g, width, height) => {
        g.scale(width, height);
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        draw(g, (text, x, y, size, color) => {
          g.save();
          g.scale(h / w / 100, 0.01);
          g.font = 'bold ' + size * 100 + 'px "Microsoft YaHei", sans-serif';
          g.fillStyle = color;
          g.fillText(text, x * 100 * w / h, y * 100);
          g.restore();
        });
      });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map }));
      face.name = name;
      face.position.set(dx, dy, dz).applyMatrix4(origin);
      face.rotation.y = yaw;
      face.receiveShadow = true;
      group.add(face);
    }
    return { x, z, box, panel };
  }

  // 侧风雪地段用红白标杆；弯道外侧加黄黑导向板。
  const signS = 18;
  for (let s = -28; s < LENGTH + 100; s += s < 14100 ? 96 : 36) {
    if (Math.abs(s - LENGTH) < 18 || Math.abs(s - signS) < 12) continue;
    for (const side of [-1, 1]) {
      const { x, z, box } = frame(s, side * 4.95);
      if (!solid(x, z, 0.075)) continue;
      box(0, 0.84, 0, 0.10, 2.16, 0.10, 0xf5f2e8);
      for (let i = 0; i < 3; i++) box(0, 1.77 - i * 0.64, 0, 0.105, 0.30, 0.105, 0xd72c16);
    }
  }
  for (const bend of [260, 690, 975, 1240, 1550, 1890, 2190, 2420, 2720, 3490, 5360, 6320, 7330, 7670, 8090, 8460, 8790, 9160, 10570, 12640, 13960, 14410, 14810, 15090, 15450, 15830, 16240, 16520, 16910, 17310, 17700, 18090, 18320, 18700]) {
    const turn = Math.sign(roadX(bend - 15) + roadX(bend + 15) - 2 * roadX(bend));
    for (let s = bend - 24; s <= bend + 24; s += 24) {
      const { x, z, box } = frame(s, -turn * 6.25);
      if (!solid(x, z, 0.12)) continue;
      box(0, 0.78, 0, 0.11, 2, 0.11, 0x81878b);
      box(0, 1.82, 0.08, 1.32, 1.14, 0.09, 0x252a2d);
      box(0, 1.82, 0.14, 1.24, 1.06, 0.04, 0xffbe16);
      for (const dir of [-1, 1]) box(0, 1.82 + dir * 0.18, 0.18, 0.66, 0.21, 0.05, 0x14171a, -turn * dir * 0.69);
    }
  }

  // 临河护栏、冻土段散热棒和山口雪栅。
  for (const [start, end, side] of [[5170, 5430, 1], [5840, 6210, 1], [6790, 7050, 1], [14600, 14800, -1]]) {
    for (let s = start; s < end; s += 4) {
      const { box, x, z } = frame(s, side * 5.6);
      solid(x, z, 0.13);
      box(0, 0.45, 0, 0.13, 1.31, 0.13, 0x65747c);
      box(0, 0.91, 0, 0.14, 0.29, 4.55, 0xbac3c6);
      box(-side * 0.09, 1, 0, 0.06, 0.11, 0.21, 0xffa919);
    }
  }
  for (const start of [9850, 10580, 11320]) {
    for (let s = start; s < start + 320; s += 9) for (const side of [-1, 1]) {
      const { box, x, z } = frame(s, side * 7.8);
      solid(x, z, 0.12);
      box(0, 1.38, 0, 0.15, 3.3, 0.15, 0x626a70);
      for (let k = 0; k < 7; k++) box(0, 2.2 + k * 0.14, 0, 0.34, 0.067, 0.34, 0x9ea6a8);
    }
  }
  for (const start of [16780, 17840, 18520]) {
    for (let s = start; s < start + 165; s += 4) {
      const { box } = frame(s, -16);
      box(0, 0.96, 0, 0.17, 3.2, 0.17, 0x53473e);
      for (let k = 0; k < 6; k++) box(0, 0.54 + k * 0.36, 0, 0.12, 0.19, 4.36, 0x9c6942);
    }
  }
  // 草原上的输电线，导线按悬垂曲线连接各塔。
  function beam(a, b, width) {
    const axis = b.clone().sub(a);
    const rotation = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.clone().normalize());
    const m = new THREE.Matrix4().compose(a.clone().lerp(b, 0.5), rotation, new THREE.Vector3(width, axis.length(), width));
    boxes.push({ m, color: 0x525a61 });
  }
  for (const [start, side] of (lakeRoad||sector==='everest'?[]:[[2710, -1], [11950, 1]])) {
    let prev;
    for (let s = start; s < start + 1570; s += 145) {
      const { x, z } = roadPoint(s, side * 66);
      const y = heightAt(x, z);
      const point = (h, dir) => new THREE.Vector3(x + dir * (3.4 - h / 9), y + h, z);
      for (const d of [-1, 1]) {
        beam(point(-2, d), point(25, d), 0.25);
        for (let h = 0; h < 25; h += 5) beam(point(h, d), point(h + 5, -d), 0.14);
      }
      const ends = [-6, 0, 6].map(dx => new THREE.Vector3(x + dx, y + 23, z));
      beam(ends[0], ends[2], 0.38);
      if (prev) ends.forEach((p, i) => {
        let a = prev[i];
        for (let k = 1; k <= 10; k++) {
          const b = prev[i].clone().lerp(p, k / 10);
          b.y -= 0.18 * k * (10 - k);
          beam(a, b, 0.06);
          a = b;
        }
      });
      prev = ends;
    }
  }
  for (const stage of stages.slice(1)) {
    const { box, panel, x, z } = frame(stage.s, 6.9);
    solid(x, z, 0.15);
    box(0, 1.54, 0, 0.15, 3.84, 0.15, 0xa4a7aa);
    box(0, 3.1, 0, 3.42, 1.6, 0.13, 0x868f96);
    panel('section', 0, 3.1, 0.08, 3.4, 1.58, (g, label) => {
      g.fillStyle = '#13547d';
      g.fillRect(0, 0, 1, 1);
      g.strokeStyle = '#fff';
      g.lineWidth = 0.015;
      g.strokeRect(0.025, 0.05, 0.95, 0.9);
      label(stage.name, 0.5, 0.36, 0.32, '#fff');
      label((route.highlight ? route.title : isGlacier ? '冰川线' : 'G109') + '   ↑   ' + ((20000 - route.distanceAt(stage.s))/1000).toFixed(1) + ' km', 0.5, 0.73, 0.18, '#fff');
    });
  }

  // 起点指路牌，里程由游戏中心线算出。
  const start = frame(signS, 7.25);
  for (const dx of [-1.28, 1.28]) {
    const { x, z } = roadPoint(signS, 7.25 + dx);
    solid(x, z, 0.13);
    start.box(dx, 1.75, 0, 0.14, 4.5, 0.14, 0x9ba5ac);
  }
  start.box(0, 3.46, 0.12, 4.28, 2.36, 0.14, 0x939da2);
  start.panel(isGlacier ? 'glacier-sign' : 'g109-sign', 0, 3.46, 0.2, 4.24, 2.32, (g, label) => {
    g.fillStyle = '#075499';
    g.fillRect(0, 0, 1, 1);
    g.lineWidth = 0.012;
    g.strokeStyle = '#fff';
    g.strokeRect(0.017, 0.03, 0.966, 0.94);
    g.fillStyle = '#b8291c';
    g.fillRect(0.07, 0.13, 0.31, 0.28);
    label(route.highlight ? route.title.slice(0,4) : isGlacier ? '冰川' : 'G109', 0.225, 0.28, 0.195, '#fff');
    label('↑  ' + (route.distanceAt(LENGTH) / 1000).toFixed(1) + ' km', 0.68, 0.275, 0.21, '#fff');
    label(route.goal, 0.5, 0.68, 0.285, '#fff');
  });

  // 109 道班意象，置于终段的缓坡平台，建筑外缘在行驶边界以外。
  const depot = frame(LENGTH - 315, 20);
  depot.box(0, -1.5, 0, 17.2, 4, 12, 0x878680);
  for (let i = 0; i < 6; i++) {
    depot.box(0, -0.55 - 0.10 * i, 6.16 + i * 0.32, 4.1, 2 - 0.2 * i, 0.35, 0xb5aea3);
  }
  depot.box(0, 2.6, 0, 16, 4.4, 10, 0xe7d6b8);
  depot.box(0, 1, 0, 16.1, 1, 10.1, 0x993a2b);
  depot.box(0, 4.95, 0, 17, 0.38, 11, 0x9b3020);
  depot.box(0, 5.18, 0, 16.9, 0.12, 10.9, 0xf5faff);
  for (const dx of [-6, -3.5, 3.5, 6]) {
    depot.box(dx, 2.48, 5.03, 1.95, 1.65, 0.18, 0xf2eee5);
    for (const k of [-1, 1]) depot.box(dx + k * 0.45, 2.48, 5.14, 0.82, 1.46, 0.08, 0x354956);
  }
  for (const dz of [-3, 0, 3]) {
    depot.box(-8.04, 2.48, dz, 0.18, 1.65, 1.95, 0xf2eee5);
    for (const k of [-1, 1]) depot.box(-8.14, 2.48, dz + k * 0.45, 0.08, 1.46, 0.82, 0x354956);
  }
  depot.box(0, 1.9, 5, 2.45, 2.8, 0.34, 0x493732);
  depot.box(0, 3.35, 5.44, 3.4, 0.14, 1.35, 0x8c3326);
  for (const side of [-1, 1]) {
    depot.box(side * 0.58, 2.38, 5.18, 0.93, 1.39, 0.05, 0x3c525f);
    depot.box(side * 0.1, 1.56, 5.23, 0.05, 0.45, 0.09, 0xbfbfb7);
    depot.box(side * 7.75, 2.8, 5.12, 0.12, 4.55, 0.14, 0x776158);
    depot.box(side * 1.56, 1.89, 5.91, 0.11, 2.8, 0.11, 0x823326);
    depot.box(side * 7.75, 2.8, -5.12, 0.12, 4.55, 0.14, 0x776158);
  }
  depot.box(-5, 8.4, 1, 0.14, 7, 0.14, 0x66696d);
  for (let i = 0; i < 3; i++) depot.box(-5, 11.5 - i * 0.5, 1, 1.5, 0.08, 0.08, 0x55595e);
  depot.panel('maintenance-station', 0, 4.06, 5.04, 7.9, 1.08, (g, label) => {
    g.fillStyle = '#9e241c';
    g.fillRect(0, 0, 1, 1);
    label(route.highlight ? route.goal+' · 养护站' : isGlacier ? '雪 冠  ·  科 考 站' : '青 藏 公 路  ·  109 道 班', 0.5, 0.54, 0.57, '#fff7da');
  });

  const marker = frame(LENGTH - 21, 7.8);
  for (let i = -1; i <= 1; i++) {
    const { x, z } = roadPoint(LENGTH - 21, 7.8 + i * 1.34);
    solid(x, z, 0.94);
  }
  marker.box(0, 0.12, 0, 4.5, 1.08, 1.6, 0x635955);
  marker.box(0, 0.83, 0, 4.18, 0.36, 1.42, 0x8d817a);
  marker.box(0, 2.18, 0, 3.88, 2.4, 0.96, 0xb8ada2);
  marker.box(0, 3.47, 0, 4.12, 0.20, 1.16, 0xeeeef2);
  marker.panel('pass-elevation', 0, 2.18, 0.495, 3.78, 2.32, (g, label) => {
    g.fillStyle = '#d3c7b3';
    g.fillRect(0, 0, 1, 1);
    label(route.goal, 0.5, 0.35, 0.274, '#a81912');
    label('海拔 ' + Math.round(route.baseAltitude + roadY(LENGTH)) + ' 米', 0.5, 0.72, 0.177, '#4b3c36');
  });

  // The sun, mirrors and driving camera each see different road sections.
  const sections = new Map(), geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  for (const box of boxes) {
    const section = Math.floor(-box.m.elements[14] / 1024);
    if (!sections.has(section)) sections.set(section, []);
    sections.get(section).push(box);
  }
  for (const list of sections.values()) {
    const instances = new THREE.InstancedMesh(geometry, material, list.length);
    instances.name = 'pass-roadside';
    instances.castShadow = instances.receiveShadow = true;
    list.forEach(({ m, color }, i) => {
      instances.setMatrixAt(i, m);
      instances.setColorAt(i, new THREE.Color(color));
    });
    instances.computeBoundingSphere();
    group.add(instances);
  }
}
