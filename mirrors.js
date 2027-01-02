import * as THREE from 'three';

// 每面镜子使用独立视点。镜片的 U 坐标反转一次，左侧路肩仍在玩家左手边。
export const sideMirror = side => ({
  x: side * 1.102, y: 1.518, z: -0.508, yaw: side < 0 ? 0.42 : -0.57,
  w: 0.201, h: 0.194, radius: 0.031,
});

export function createMirrors(root, rearview, geometry, layout = sideMirror) {
  function mirror(parent, name, side, width, height, radius, x, y, z, yaw) {
    const target = new THREE.WebGLRenderTarget(side ? 320 : 448, side ? 308 : 136, {
      colorSpace: THREE.SRGBColorSpace, generateMipmaps: false,
    });
    target.texture.name = name;
    const material = new THREE.MeshBasicMaterial({
      map: target.texture, color: 0xe4ebef, fog: false, toneMapped: false, vertexColors:!!side,
    });
    material.name = 'liveMirror';
    const mesh = new THREE.Mesh(geometry(width, height, radius, !!side), material);
    mesh.name = name;
    mesh.position.set(x,y,z);
    mesh.rotation.y = yaw;
    mesh.visible = false;
    parent.add(mesh);
    const camera = new THREE.PerspectiveCamera(side ? 47 : 19, width/height, 0.075, 1500);
    camera.layers.enable(2);
    const offset = side ? new THREE.Vector3(x,y,z+0.048) : new THREE.Vector3(0,1.8,2.5);
    const tilt = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      side ? -0.153 : -0.05, Math.PI + side*0.19, 0, 'YXZ'));
    return { mesh, target, camera, offset, tilt, side, due: 0, ready: false };
  }

  // 倒车时外镜平缓下倾，便于判断后轮与路缘间距。
  let dip = 0, dim = null;
  function adjustMirrors(dt, reversing, night) {
    if (night !== dim) {
      dim = night;
      for (const m of mirrors) m.mesh.material.color.setHex(0xe4ebef).multiplyScalar(night ? 1.65 : 1);
    }
    const target = reversing ? 0.21 : 0;
    dip = dt ? THREE.MathUtils.damp(dip, target, 7, dt) : target;
  }

  const mirrors = [
    mirror(rearview, 'mirrorInterior', 0, 0.224,0.068,0.02,0,0,0.018,0),
    ...[-1,1].map(side => {
      const { x,y,z,yaw,w,h,radius } = layout(side);
      return mirror(root, side < 0 ? 'mirrorLeft' : 'mirrorRight', side,w,h,radius,x,y,z,yaw);
    }),
  ];
  const frustum = new THREE.Frustum(), matrix = new THREE.Matrix4();
  const rotation = new THREE.Quaternion();

  function invalidateMirrors() {
    for (const m of mirrors) {
      m.mesh.visible = m.ready = false;
      m.due = 0;
    }
  }

  function prewarmMirrors(renderer, scene) {
    const old = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(mirrors[0].target);
      renderer.compile(scene, mirrors[0].camera);
    } finally {
      renderer.setRenderTarget(old, face, mip);
    }
  }

  function renderMirrors(renderer, scene, view, now, hold) {
    // 主画面已更新相机和网格的世界矩阵。看不到的镜子不占绘制预算。
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
    const due = [];
    for (const m of mirrors) {
      if (!frustum.intersectsObject(m.mesh)) {
        m.mesh.visible = m.ready = false;
      } else if (!m.ready || (!hold && now >= m.due)) due.push(m);
    }
    if (!due.length) return false;
    const first = due.some(m => !m.ready);
    // 切换视角时立即填充新露出的镜面，其余帧优先刷新等待最久的一面。
    due.sort((a,b) => a.due-b.due);
    const old = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    const shadows = renderer.shadowMap, autoUpdate = shadows.autoUpdate, needsUpdate = shadows.needsUpdate;
    const { calls, triangles, points, lines } = renderer.info.render;
    const updateWorld = scene.matrixWorldAutoUpdate;
    root.getWorldQuaternion(rotation);
    try {
      // 仅隐藏发光镜片，保留车门、后轮眉和路肩的相对位置。
      for (const m of mirrors) m.mesh.visible = false;
      // All scene transforms are current from the main pass. Cameras and
      // the sky update independently, including when filling all three mirrors.
      scene.matrixWorldAutoUpdate = false;
      shadows.autoUpdate = shadows.needsUpdate = false;
      for (const m of due) {
        if (first && m.ready) continue;
        m.camera.position.copy(m.offset).applyMatrix4(root.matrixWorld);
        m.camera.quaternion.copy(rotation).multiply(m.tilt);
        if (m.side) m.camera.rotateX(-dip);
        renderer.setRenderTarget(m.target);
        renderer.render(scene, m.camera);
        m.ready = true;
        m.due = now + 1000/18;
        if (!first) break;
      }
    } finally {
      for (const m of mirrors) m.mesh.visible = m.ready;
      scene.matrixWorldAutoUpdate = updateWorld;
      shadows.autoUpdate = autoUpdate;
      shadows.needsUpdate = needsUpdate;
      renderer.setRenderTarget(old, face, mip);
      Object.assign(renderer.info.render, { calls, triangles, points, lines });
    }
    return first;
  }

  return { invalidateMirrors, prewarmMirrors, renderMirrors, adjustMirrors };
}
