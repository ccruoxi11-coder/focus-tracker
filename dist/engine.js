import * as THREE from './vendor/three.module.js';
import { advanceWorld, createWorld, setWorldSpeed, validateSpeed, worldSnapshot } from './physics.js';

const PHASES = ['idle', 'identify', 'track', 'recall', 'feedback'];
const COLORS = {
  yellow: '#ecde45',
  white: '#e4edf5',
  green: '#65e0ac',
  red: '#fc7e83',
  muted: '#5c6b80',
  cyan: '#73d8ef',
  amber: '#f0c45a'
};

function validatedIds(values, name) {
  if (!Array.isArray(values) || values.some(value => !Number.isInteger(value) || value < 0 || value > 7)) {
    throw new TypeError(name + '需为 0 至 7 的球体编号数组。');
  }
  if (new Set(values).size !== values.length) throw new TypeError(name + '不能重复。');
  return values.slice();
}

function globeTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = 'rgba(25,36,24,.2)';
  context.lineWidth = 1.4;
  for (let column = 0; column < 8; column += 1) {
    context.beginPath();
    context.moveTo(column * 64, 0);
    context.lineTo(column * 64, 256);
    context.stroke();
  }
  for (let row = 1; row < 6; row += 1) {
    context.beginPath();
    context.moveTo(0, row * 256 / 6);
    context.lineTo(512, row * 256 / 6);
    context.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function labelTexture(value) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  context.font = '600 92px Arial, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#111b25';
  context.fillText(String(value), 64, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function ringTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.strokeStyle = '#ffffff';
  context.lineWidth = 6;
  context.beginPath();
  context.arc(128, 128, 112, 0, Math.PI * 2);
  context.stroke();
  return new THREE.CanvasTexture(canvas);
}

export class TrackingEngine {
  constructor(container, { onState = () => {}, onSelection = () => {}, onError = () => {} } = {}) {
    if (!(container instanceof HTMLElement)) throw new TypeError('请提供训练画面容器。');
    this.container = container;
    this.onState = onState;
    this.onSelection = onSelection;
    this.onError = onError;
    this.phase = 'idle';
    this.targets = [];
    this.selected = [];
    this.speed = 1;
    this.running = false;
    this.destroyed = false;
    this.frame = null;
    this.lastFrame = null;
    this.pointerStart = null;
    this.world = createWorld({ seed: 7642 });
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#080f19');
    this.scene.fog = new THREE.Fog('#080f19', 21, 36);
    this.camera = new THREE.PerspectiveCamera(37, 1, 0.1, 70);
    this.camera.position.set(0, 0, 18);
    this.camera.lookAt(0, 0, 0);
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.resources = [];
    this.meshes = [];
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.25;
      this.canvas = this.renderer.domElement;
      this.canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;';
      this.canvas.setAttribute('aria-label', '三维多目标追踪训练画面。回忆阶段可点击球体或使用下方编号选择。');
      container.appendChild(this.canvas);
      this.addRoom();
      this.addBalls();
      this.pointerDown = event => { this.pointerStart = { x: event.clientX, y: event.clientY }; };
      this.pointerUp = event => this.pick(event);
      this.contextLost = event => {
        event.preventDefault();
        this.stop();
        this.onError(new Error('三维画面暂时中断，请重新载入后继续训练。'));
      };
      this.canvas.addEventListener('pointerdown', this.pointerDown);
      this.canvas.addEventListener('pointerup', this.pointerUp);
      this.canvas.addEventListener('webglcontextlost', this.contextLost);
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(container);
      this.resize();
      this.syncVisuals();
      this.start();
    } catch (error) {
      this.destroy();
      this.onError(new Error('当前浏览器无法显示三维训练画面，请启用硬件加速或使用支持 WebGL 的浏览器。'));
      throw error;
    }
  }

  keep(resource) {
    this.resources.push(resource);
    return resource;
  }

  addRoom() {
    const { halfWidth, halfHeight, halfDepth } = this.world.bounds;
    this.scene.add(new THREE.HemisphereLight('#dceaff', '#342d10', 2.6));
    const key = new THREE.DirectionalLight('#ffffff', 3.4);
    key.position.set(-6, 7, 9);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight('#658cad', 1.3);
    fill.position.set(7, -3, 2);
    this.scene.add(fill);
    const roomGeometry = this.keep(new THREE.BoxGeometry(halfWidth * 2, halfHeight * 2, halfDepth * 2));
    const roomMaterial = this.keep(new THREE.MeshBasicMaterial({ color: '#101c2b', side: THREE.BackSide }));
    const room = new THREE.Mesh(roomGeometry, roomMaterial);
    this.scene.add(room);
    const edgeGeometry = this.keep(new THREE.EdgesGeometry(roomGeometry));
    const edgeMaterial = this.keep(new THREE.LineBasicMaterial({ color: '#52697d', transparent: true, opacity: 0.54 }));
    this.scene.add(new THREE.LineSegments(edgeGeometry, edgeMaterial));
    const reticleMaterial = this.keep(new THREE.MeshBasicMaterial({ color: '#55d6c0', transparent: true, opacity: 0.75 }));
    const reticleGeometry = this.keep(new THREE.CircleGeometry(0.028, 16));
    const reticle = new THREE.Mesh(reticleGeometry, reticleMaterial);
    reticle.position.z = -halfDepth + 0.02;
    this.scene.add(reticle);
  }

  addBalls() {
    const geometry = this.keep(new THREE.SphereGeometry(this.world.bounds.radius, 40, 28));
    const texture = this.keep(globeTexture());
    const ring = this.keep(ringTexture());
    for (let id = 0; id < 8; id += 1) {
      const group = new THREE.Group();
      const material = this.keep(new THREE.MeshStandardMaterial({ map: texture, color: COLORS.yellow, roughness: 0.43, metalness: 0.04 }));
      const sphere = new THREE.Mesh(geometry, material);
      sphere.userData.id = id;
      const labelMap = this.keep(labelTexture(id + 1));
      const labelMaterial = this.keep(new THREE.SpriteMaterial({ map: labelMap, depthWrite: false, transparent: true }));
      const label = new THREE.Sprite(labelMaterial);
      label.scale.set(0.52, 0.52, 1);
      label.position.z = this.world.bounds.radius + 0.018;
      const ringMaterial = this.keep(new THREE.SpriteMaterial({ map: ring, color: COLORS.cyan, depthWrite: false, transparent: true }));
      const outline = new THREE.Sprite(ringMaterial);
      outline.scale.set(1.16, 1.16, 1);
      group.add(sphere, label, outline);
      this.scene.add(group);
      this.meshes.push({ group, sphere, label, outline });
    }
  }

  newTrial({ targets, speed = this.speed, seed } = {}) {
    const nextTargets = validatedIds(targets, '目标');
    validateSpeed(speed);
    const nextSeed = seed === undefined ? Math.floor(Math.random() * 4294967295) : seed;
    this.world = createWorld({ seed: nextSeed, speed });
    this.setStage({ phase: 'identify', targets: nextTargets, selected: [], speed });
  }

  setStage({ phase = this.phase, targets = this.targets, selected = this.selected, speed = this.speed } = {}) {
    if (this.destroyed) return;
    if (!PHASES.includes(phase)) throw new TypeError('训练阶段无效。');
    const nextTargets = validatedIds(targets, '目标');
    const nextSelected = validatedIds(selected, '选择');
    validateSpeed(speed);
    this.phase = phase;
    this.targets = nextTargets;
    this.selected = nextSelected;
    if (this.speed !== speed) setWorldSpeed(this.world, speed);
    this.speed = speed;
    this.lastFrame = null;
    this.syncVisuals();
    this.onState(this.getSnapshot());
    this.schedule();
  }

  setSelection(selected) {
    if (this.destroyed) return;
    this.selected = validatedIds(selected, '选择');
    this.syncVisuals();
  }

  syncVisuals() {
    for (let id = 0; id < this.meshes.length; id += 1) {
      const entry = this.meshes[id];
      const target = this.targets.includes(id);
      const selected = this.selected.includes(id);
      let fill = COLORS.yellow;
      let outline = COLORS.cyan;
      let outlined = false;
      if (this.phase === 'identify') {
        fill = target ? COLORS.yellow : COLORS.white;
        outlined = target;
        outline = COLORS.white;
      } else if (this.phase === 'recall') {
        outlined = selected;
      } else if (this.phase === 'feedback') {
        fill = target ? COLORS.green : selected ? COLORS.red : COLORS.muted;
        outlined = target || selected;
        outline = target ? selected ? COLORS.green : COLORS.amber : COLORS.red;
      }
      entry.sphere.material.color.set(fill);
      entry.sphere.material.emissive.set('#000000');
      entry.sphere.material.emissiveIntensity = 0;
      entry.label.visible = this.phase === 'recall' || this.phase === 'feedback';
      entry.outline.visible = outlined;
      entry.outline.material.color.set(outline);
    }
    if (this.canvas) this.canvas.style.cursor = this.phase === 'recall' ? 'pointer' : 'default';
    this.render();
  }

  render() {
    if (this.destroyed || !this.renderer) return;
    for (let id = 0; id < this.meshes.length; id += 1) {
      const object = this.world.objects[id];
      this.meshes[id].group.position.set(object.x, object.y, object.z);
    }
    this.scene.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
  }

  step(seconds) {
    if (this.destroyed) return;
    if (this.phase === 'track') advanceWorld(this.world, seconds);
    this.render();
  }

  schedule() {
    if (!this.running || this.destroyed || this.phase !== 'track' || this.frame !== null) return;
    this.frame = window.requestAnimationFrame(time => {
      this.frame = null;
      if (!this.running || this.destroyed || this.phase !== 'track') return;
      const delta = this.lastFrame === null ? 0 : Math.min((time - this.lastFrame) / 1000, 0.1);
      this.lastFrame = time;
      this.step(delta);
      this.schedule();
    });
  }

  start() {
    if (this.destroyed) return;
    this.running = true;
    this.lastFrame = null;
    this.schedule();
  }

  stop() {
    this.running = false;
    this.lastFrame = null;
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  resize() {
    if (this.destroyed || !this.renderer) return;
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;
    this.camera.aspect = aspect;
    const verticalFov = this.camera.fov * Math.PI / 180;
    const verticalDistance = (this.world.bounds.halfHeight + 0.45) / Math.tan(verticalFov / 2);
    const horizontalDistance = (this.world.bounds.halfWidth + 0.6) / (Math.tan(verticalFov / 2) * aspect);
    this.camera.position.z = Math.max(verticalDistance, horizontalDistance) + this.world.bounds.halfDepth + 0.8;
    this.scene.fog.near = this.camera.position.z + this.world.bounds.halfDepth + 1;
    this.scene.fog.far = this.scene.fog.near + 20;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.render();
  }

  pick(event) {
    if (this.destroyed || this.phase !== 'recall' || event.button > 0) return;
    const started = this.pointerStart;
    this.pointerStart = null;
    if (!started || Math.hypot(event.clientX - started.x, event.clientY - started.y) > 8) return;
    const box = this.canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.pointer.set((event.clientX - box.left) / box.width * 2 - 1, -(event.clientY - box.top) / box.height * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.meshes.map(entry => entry.sphere), false);
    if (hits.length) {
      event.preventDefault();
      this.onSelection(hits[0].object.userData.id);
    }
  }

  getSnapshot() {
    return { ...worldSnapshot(this.world), phase: this.phase, targets: this.targets.slice(), selected: this.selected.slice() };
  }

  destroy() {
    if (this.destroyed) return;
    this.stop();
    this.destroyed = true;
    if (this.observer) this.observer.disconnect();
    if (this.canvas) {
      this.canvas.removeEventListener('pointerdown', this.pointerDown);
      this.canvas.removeEventListener('pointerup', this.pointerUp);
      this.canvas.removeEventListener('webglcontextlost', this.contextLost);
      this.canvas.remove();
    }
    for (const resource of this.resources) resource.dispose();
    if (this.renderer) this.renderer.dispose();
  }
}
