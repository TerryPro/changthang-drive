// 草甸牦牛、白塔和水鸟。每种模型只合并一次，按景点实例化。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt } from './terrain.js';
import { roadX, roadY, isPass } from './route.js';

const v = (x, y, z) => new THREE.Vector3(x, y, z);

function model(draw) {
  const pieces = [];
  function add(geo, color, x, y, z) {
    const piece = geo.index ? geo.toNonIndexed() : geo;
    piece.translate(x, y, z);
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(piece.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    piece.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    pieces.push(piece);
  }
  const oval = (x, y, z, a, b, c, color, tilt = 0) =>
    add(new THREE.SphereGeometry(1, 10, 7).scale(a, b, c).rotateZ(tilt), color, x, y, z);
  const box = (x, y, z, a, b, c, color) => add(new THREE.BoxGeometry(a, b, c), color, x, y, z);
  const ring = (y, r1, r2, h, color) => add(new THREE.CylinderGeometry(r1, r2, h, 20), color, 0, y, 0);
  draw({ oval, box, ring, add });
  const geometry = mergeGeometries(pieces);
  pieces.forEach((p) => p.dispose());
  return geometry;
}

function yak(grazing) {
  return model(({ oval, add }) => {
    const fur = 0x362925, dark = 0x221d1d;
    oval(-0.08, 1.02, 0, 1.02, 0.56, 0.45, fur);
    oval(0.48, 1.22, 0, 0.54, 0.58, 0.45, 0x44342d, -0.13);
    oval(-0.97, 0.79, 0, 0.12, 0.61, 0.12, dark, -0.22);
    const y = grazing ? 0.53 : 1.19;
    oval(0.85, (y + 1.14) / 2, 0, 0.6, 0.35, 0.34, fur, grazing ? -0.81 : -0.32);
    oval(1.22, y, 0, 0.41, 0.276, 0.235, dark, -0.8);
    oval(1.44, y - 0.24, 0, 0.17, 0.15, 0.18, 0x766459);
    for (const side of [-1, 1]) {
      for (const x of [-0.68, 0.59]) {
        const leg = x + side * 0.09;
        oval(leg, 0.45, side * 0.24, 0.125, 0.53, 0.116, dark, x * 0.15);
        oval(leg, 0.07, side * 0.24, 0.14, 0.115, 0.12, 0x151314);
      }
      for (let i = 0; i < 12; i++) {
        const x = -0.85 + i * 0.15;
        const fringe = new THREE.ConeGeometry(0.16, 0.68 + 0.11 * Math.sin(17 * i), 5).rotateZ(3.04);
        add(fringe, i % 2 ? dark : fur, x, 0.62, side * (0.32 - 0.14 * x * x));
      }
      oval(1.10, y + 0.08, side * 0.24, 0.16, 0.077, 0.1, fur, 0.3);
      const horn = new THREE.CatmullRomCurve3([
        v(1.13, y + 0.16, side * 0.16), v(1.08, y + 0.21, side * 0.42),
        v(1.12, y + 0.38, side * 0.56), v(1.23, y + 0.57, side * 0.50),
      ]);
      const tube = new THREE.TubeGeometry(horn, 8, 0.069, 6);
      const pos = tube.attributes.position;
      for (let j = 0; j < pos.count; j++) {
        const t = Math.floor(j / 7) / 8;
        const point = v().fromBufferAttribute(pos, j).lerp(horn.getPointAt(t), t * t);
        pos.setXYZ(j, point.x, point.y, point.z);
      }
      add(tube, 0xdcc5a0, 0, 0, 0);
    }
  });
}

function chorten() {
  return model(({ box, ring, oval }) => {
    const white = 0xeee6d5, red = 0x8e3222, gold = 0xe4a939;
    box(0, -0.48, 0, 4, 2.1, 4, 0x817264);
    for (let i = 0; i < 4; i++) box(0, 0.7 + 0.28*i, 0, 3.94 - 0.31*i, 0.29, 3.94 - 0.31*i, i === 1 ? red : white);
    ring(1.78, 1.42, 1.21, 0.29, red);
    ring(2.54, 1.57, 1.29, 1.25, white);
    oval(0, 3.14, 0, 1.57, 0.84, 1.57, white);
    box(0, 2.76, 1.51, 0.76, 1.06, 0.15, gold);
    box(0, 2.76, 1.61, 0.55, 0.83, 0.12, red);
    box(0, 4.04, 0, 1.35, 0.63, 1.35, red);
    box(0, 4.42, 0, 1.68, 0.15, 1.68, gold);
    for (let i = 0; i < 13; i++) ring(4.58 + i*0.14, 0.48 - i*0.029, 0.59 - i*0.029, 0.15, gold);
    ring(6.42, 0.14, 0.52, 0.18, gold);
    oval(0, 6.66, 0, 0.18, 0.23, 0.18, gold);
    ring(6.98, 0.01, 0.08, 0.42, gold);
  });
}

export function createPlateau(group, { roadPoint, solid, random }) {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  const sites = [];
  function instances(name, s, geometry, placements) {
    if (!placements.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, placements.length);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    placements.forEach(({ x, z, scale, angle }, i) => {
      const matrix = new THREE.Matrix4().makeRotationY(angle).scale(v(scale, scale, scale));
      mesh.setMatrixAt(i, matrix.setPosition(x, heightAt(x, z), z));
    });
    group.add(mesh);
    sites.push({ s, mesh, range: name === 'yak-herd' ? 310 : 540 });
  }

  const tower = chorten();
  for (const [s, side, count] of isPass ? [[4650, -1, 1], [13180, 1, 3]] : [[2425, -1, 1], [4580, 1, 3], [8160, 1, 1], [9570, 1, 3], [13630, -1, 1], [17920, -1, 3]]) {
    const placements = [];
    for (let i = 0; i < count; i++) {
      const p = roadPoint(s + 6*i, side * (16 + 1.5*i));
      const scale = i ? 0.66 : 1.08;
      if (solid(p.x, p.z, 2.2 * scale)) placements.push({ ...p, scale, angle: -side * 0.58 });
    }
    instances('chorten', s, tower, placements);
  }

  const herd = [yak(false), yak(true)];
  for (const [s, side, count] of isPass ? [[3780, 1, 9], [12400, -1, 18], [13480, 1, 12]] : [[3120, 1, 12], [3640, -1, 8], [4300, 1, 15], [12280, -1, 7], [13400, 1, 10]]) {
    const placements = [[], []];
    for (let i = 0; i < count; i++) {
      const p = roadPoint(s + 4*i + random()*1.5, side * (14.5 + random() * (i ? 23 : 2)));
      if (heightAt(p.x, p.z) < 0.55) continue;
      const scale = 0.8 + random() * 0.48;
      const angle = (random() - 0.5) * 1.6 + (i % 2) * Math.PI;
      if (solid(p.x, p.z, scale)) placements[i % 3 ? 1 : 0].push({ ...p, scale, angle });
    }
    herd.forEach((geo, i) => instances('yak-herd', s, geo, placements[i]));
  }

  // 掠过湖面的雁群，共用一副翅膀网格，按翼根转动。
  const birds = [];
  const bird = model(({ oval }) => {
    oval(0, 0, 0, 0.12, 0.115, 0.37, 0xdadbd9);
    oval(0, 0.07, -0.41, 0.067, 0.073, 0.26, 0x34363a, 0);
    oval(0, 0.11, -0.62, 0.084, 0.085, 0.12, 0xe3e2d7);
  });
  const wing = new THREE.BufferGeometry();
  wing.setAttribute('position', new THREE.Float32BufferAttribute([
    0,0,-0.13, 0,0,0.18, 0.47,0.14,0.14, 0.49,0.14,-0.21, 1.03,0.04,0.24, 0.88,0.09,0.01,
  ], 3));
  wing.setIndex([0,1,2, 2,3,0, 2,4,5, 5,3,2]);
  wing.computeVertexNormals();
  const feathers = new THREE.MeshStandardMaterial({ color: 0x48443e, side: THREE.DoubleSide });
  for (const s of isPass ? [5370, 6210, 6860] : [8730, 10400, 11360, 12890]) {
    const flock = new THREE.Group();
    flock.name = 'lake-geese';
    for (let i = 0; i < 11; i++) {
      const body = new THREE.Mesh(bird, material);
      body.position.set((i % 2 ? 1 : -1) * i * 1.1, random()*1.8, 2.5*i);
      for (const side of [-1, 1]) {
        const mesh = new THREE.Mesh(wing, feathers);
        mesh.scale.x = side;
        body.add(mesh);
      }
      flock.add(body);
    }
    group.add(flock);
    birds.push({ s, flock });
  }
  return (time, carS) => {
    for (const { s, mesh, range } of sites) mesh.visible = Math.abs(s - carS) < range;
    for (const { s, flock } of birds) {
      flock.visible = Math.abs(s - carS) < 360;
      if (!flock.visible) continue;
      const angle = time * 0.094 + s * 0.01;
      flock.position.set(roadX(s) + 68*Math.sin(angle), roadY(s) + 18 + 2*Math.cos(angle), -s + 53*Math.cos(angle));
      flock.rotation.y = Math.atan2(-68*Math.cos(angle), 53*Math.sin(angle));
      flock.children.forEach((bird, i) => {
        const flap = Math.sin(time*6 + i*1.7) * (0.28 + 0.24*Math.cos(time + i));
        for (const wing of bird.children) wing.rotation.z = wing.scale.x * flap;
      });
    }
  };
}
