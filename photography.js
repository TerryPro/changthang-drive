import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { route } from './route.js';

export function createPhotography(renderer, scene, camera, car, album) {
  const panel = document.getElementById('photo');
  const focal = panel.querySelector('#focal');
  const focus = panel.querySelector('#focus');
  const blur = panel.querySelector('#blur');
  const angles = new THREE.Euler(0, 0, 0, 'YXZ');
  const move = new THREE.Vector3();
  const held = new Set();
  const directions = ['KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyQ', 'KeyE'];
  const { clamp } = THREE.MathUtils;
  let target, screen;

  function lens() {
    camera.setFocalLength(+focal.value);
    for (const slider of [focal, focus, blur]) {
      slider.nextElementSibling.value = slider.value + slider.dataset.unit;
    }
  }
  for (const slider of [focal, focus, blur]) slider.oninput = lens;
  for (const b of panel.querySelectorAll('[data-move]')) {
    b.onpointerdown = e => {
      b.setPointerCapture(e.pointerId);
      held.add(b.dataset.move);
    };
    b.onlostpointercapture = b.onpointerup = b.onpointercancel = () => held.delete(b.dataset.move);
  }
  function open() {
    angles.setFromQuaternion(camera.quaternion);
    angles.z = 0;
    focal.value = Math.round(camera.getFocalLength());
    focus.value = Math.round(camera.position.distanceTo(car.position));
    lens();
  }
  function rotate(yaw, pitch) {
    angles.y += yaw;
    angles.x = clamp(angles.x + pitch, -1.56, 1.56);
  }
  function update(dt) {
    const axis = (a,b) => Number(held.has(a)) - Number(held.has(b));
    move.set(axis('KeyD','KeyA'), 0, axis('KeyS','KeyW')).applyEuler(angles);
    move.y += axis('KeyE','KeyQ');
    move.clampLength(0, 1).multiplyScalar(dt * (held.has('ShiftLeft') ? 24 : 6));
    const p = camera.position;
    p.add(move).sub(car.position).clampLength(0, 150).add(car.position);
    p.y = Math.max(p.y, heightAt(p.x, p.z) + 0.4);
    camera.rotation.copy(angles);
  }

  // 仅启用景深时分配离屏缓冲。从透视深度还原距离，焦平面两侧分别计算弥散半径。
  const flat = new THREE.Camera();
  const size = new THREE.Vector2();
  function render() {
    if (!+blur.value) return renderer.render(scene, camera);
    renderer.getDrawingBufferSize(size);
    if (!target) {
      target = new THREE.WebGLRenderTarget(size.x, size.y, {
        depthTexture: new THREE.DepthTexture(size.x, size.y),
      });
      const material = new THREE.ShaderMaterial({
        depthWrite: false, depthTest: false,
        uniforms: {
          colorMap: { value: target.texture }, depthMap: { value: target.depthTexture },
          near: { value: camera.near }, far: { value: camera.far },
          focus: { value: 0 }, strength: { value: 0 }, size: { value: size },
        },
        vertexShader: 'varying vec2 coord; void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: `
          #include <packing>
          varying vec2 coord;
          uniform sampler2D colorMap, depthMap;
          uniform float near, far, focus, strength;
          uniform vec2 size;
          float distanceAt(vec2 p) {
            return -perspectiveDepthToViewZ(texture2D(depthMap,p).r, near, far);
          }
          void main() {
            float z = distanceAt(coord);
            float radius = min(1.,abs(1.-focus/z))*strength;
            vec3 color=texture2D(colorMap,coord).rgb;
            float weight=1.;
            if (radius>0.5) {
              for(int i=1;i<=24;i++) {
                float a=float(i)*2.39996;
                vec2 uv=coord+vec2(cos(a),sin(a))*sqrt(float(i)/24.)*radius/size;
                float w=smoothstep(0.75,1.,distanceAt(uv)/min(focus,z));
                color+=texture2D(colorMap,uv).rgb*w;
                weight+=w;
              }
            }
            gl_FragColor=vec4(color/weight,1.);
            #include <colorspace_fragment>
          }`,
      });
      screen = new THREE.Mesh(new THREE.PlaneGeometry(2,2), material);
      screen.frustumCulled = false;
    }
    target.setSize(size.x, size.y);
    screen.material.uniforms.focus.value = +focus.value;
    screen.material.uniforms.strength.value = +blur.value * size.y / 800;
    renderer.setRenderTarget(target);
    try { renderer.render(scene, camera); }
    finally { renderer.setRenderTarget(null); }
    renderer.render(screen, flat);
  }
  const last = panel.querySelector('#last-shot');
  const preview = last.querySelector('img');
  function clearPreview() {
    if (!preview.hasAttribute('src')) return;
    const url = preview.src;
    preview.removeAttribute('src');
    last.hidden = true;
    // 给已经开始但尚未完成的下载留出时间。
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function capture() {
    render();
    album.capture(renderer.domElement);
    renderer.domElement.toBlob(blob => {
      if (!blob) {
        panel.querySelector('#photo-note').textContent = '保存失败，请降低画质后重试';
        return;
      }
      const link = document.createElement('a');
      link.download = route.title + '-' + Date.now() + '.png';
      link.href = URL.createObjectURL(blob);
      clearPreview();
      preview.src = link.href;
      last.hidden = false;
      link.click();
    }, 'image/png');
  }
  function close() {
    clearPreview();
    held.clear();
    if (target) {
      target.dispose();
      screen.material.dispose();
      screen.geometry.dispose();
      target = screen = null;
    }
  }
  return {
    open, close, lens, rotate, update, render, capture, held,
    key(code) { return directions.includes(code) || code === 'ShiftLeft'; },
    zoom(delta) { focal.value = +focal.value * Math.exp(-delta * 0.001); lens(); },
  };
}
