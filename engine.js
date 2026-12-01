import * as THREE from './vendor/three.module.js';
import { advanceWorld, createWorld, setWorldSpeed, validateSpeed, worldSnapshot } from './physics.js?v=10';
import { layoutLabels } from './presentation.js?v=10';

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
    throw new TypeError(name + ' must be an array of sphere IDs from 0 to 7.');
  }
  if (new Set(values).size !== values.length) throw new TypeError(name + ' cannot contain duplicate IDs.');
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
  constructor(container, { onState = () => {}, onSelection = () => {}, onError = () => {}, onFrame = () => {}, onGeometryChange = () => {} } = {}) {
    if (!(container instanceof HTMLElement)) throw new TypeError('A training viewport is required.');
    this.container = container;
    this.onState = onState;
    this.onSelection = onSelection;
    this.onError = onError;
    this.onFrame = onFrame;
    this.onGeometryChange = onGeometryChange;
    this.phase = 'idle';
    this.targets = [];
    this.selected = [];
    this.speed = 1;
    this.running = false;
    this.destroyed = false;
    this.frame = null;
    this.lastFrame = null;
    this.pointerStart = null;
    this.seed = 7642;
    this.world = createWorld({ seed: this.seed });
    this.geometry = null;
    this.labelLayoutKey = '';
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
      this.canvas.setAttribute('aria-label', '3D multiple-object tracking. During recall, select spheres in the arena or use the numbered buttons below.');
      container.appendChild(this.canvas);
      this.addRoom();
      this.addBalls();
      this.addNumberLabels();
      this.pointerDown = event => { this.pointerStart = { x: event.clientX, y: event.clientY }; };
      this.pointerUp = event => this.pick(event);
      this.contextLost = event => {
        event.preventDefault();
        this.stop();
        this.onError(new Error('The 3D view was interrupted. Reload the page to resume training.'));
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
      this.onError(new Error('The 3D view could not open. Enable hardware acceleration or use a browser with WebGL support.'));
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
      const ringMaterial = this.keep(new THREE.SpriteMaterial({ map: ring, color: COLORS.cyan, depthWrite: false, transparent: true }));
      const outline = new THREE.Sprite(ringMaterial);
      outline.scale.set(1.16, 1.16, 1);
      group.add(sphere, outline);
      this.scene.add(group);
      this.meshes.push({ group, sphere, outline });
    }
  }

  addNumberLabels() {
    const namespace = 'http://www.w3.org/2000/svg';
    this.labelOverlay = document.createElement('div');
    this.labelOverlay.className = 'sphere-number-overlay';
    this.labelOverlay.setAttribute('aria-label', 'Sphere numbers');
    this.labelOverlay.setAttribute('role', 'group');
    this.labelOverlay.style.cssText = 'position:absolute;inset:0;z-index:1;pointer-events:none;display:none;overflow:hidden;';
    this.labelLines = document.createElementNS(namespace, 'svg');
    this.labelLines.setAttribute('aria-hidden', 'true');
    this.labelLines.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;';
    this.labelOverlay.appendChild(this.labelLines);
    this.numberLabels = [];
    for (let id = 0; id < 8; id++) {
      const line = document.createElementNS(namespace, 'line');
      line.setAttribute('stroke-width', '1.4');
      this.labelLines.appendChild(line);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = String(id + 1);
      button.dataset.labelBall = String(id);
      button.setAttribute('aria-label', `Select sphere ${id + 1}`);
      button.style.cssText = 'position:absolute;width:32px;height:32px;padding:0;border:1.5px solid #dae4ec;border-radius:50%;background:#132131ed;color:#fff;font:600 16px Arial,sans-serif;line-height:1;display:grid;place-items:center;pointer-events:auto;box-shadow:0 2px 8px #0008;transform:translate(-50%,-50%);opacity:1;';
      const click = event => {
        event.preventDefault();
        event.stopPropagation();
        if (!this.destroyed && this.running && this.phase === 'recall') this.onSelection(id);
      };
      button.addEventListener('click', click);
      this.labelOverlay.appendChild(button);
      this.numberLabels.push({ button, line, click });
    }
    this.container.appendChild(this.labelOverlay);
  }

  updateNumberLabels() {
    if (!this.labelOverlay) return;
    const shown = this.phase === 'recall' || this.phase === 'feedback';
    this.labelOverlay.style.display = shown ? 'block' : 'none';
    this.labelOverlay.setAttribute('aria-hidden', String(!shown));
    if (!shown || !this.geometry) return;
    const { width, height } = this.geometry;
    const key = this.geometry.signature + ':' + this.world.objects.map(object => [object.x, object.y, object.z].map(value => value.toFixed(6)).join(',')).join(';');
    if (key !== this.labelLayoutKey) {
      const points = this.world.objects.map(object => {
        const point = new THREE.Vector3(object.x, object.y, object.z).project(this.camera);
        return { id: object.id, x: (point.x + 1) * width / 2, y: (1 - point.y) * height / 2 };
      });
      for (const label of layoutLabels(points, { width, height })) {
        const entry = this.numberLabels[label.id];
        entry.button.style.left = label.x + 'px';
        entry.button.style.top = label.y + 'px';
        entry.line.setAttribute('x1', label.anchorX);
        entry.line.setAttribute('y1', label.anchorY);
        entry.line.setAttribute('x2', label.x);
        entry.line.setAttribute('y2', label.y);
        entry.line.style.display = Math.hypot(label.x - label.anchorX, label.y - label.anchorY) > 3 ? '' : 'none';
      }
      this.labelLayoutKey = key;
    }
    for (let id = 0; id < this.numberLabels.length; id++) {
      const entry = this.numberLabels[id];
      const selected = this.selected.includes(id);
      const target = this.targets.includes(id);
      let color = selected ? COLORS.cyan : '#dae4ec';
      if (this.phase === 'feedback') color = target ? selected ? COLORS.green : COLORS.amber : selected ? COLORS.red : COLORS.muted;
      entry.button.disabled = this.phase !== 'recall' || !this.running;
      entry.button.style.borderColor = color;
      entry.button.style.color = color;
      entry.button.style.background = selected ? '#1b3549f5' : '#132131ed';
      entry.button.setAttribute('aria-pressed', String(selected));
      entry.line.setAttribute('stroke', color);
    }
  }

  newTrial({ targets, speed = this.speed, seed } = {}) {
    const nextTargets = validatedIds(targets, 'Targets');
    validateSpeed(speed);
    const nextSeed = seed === undefined ? Math.floor(Math.random() * 4294967295) : seed;
    this.world = createWorld({ seed: nextSeed, speed });
    this.seed = nextSeed;
    this.lastFrame = null;
    this.labelLayoutKey = '';
    this.setStage({ phase: 'identify', targets: nextTargets, selected: [], speed });
    return this.getSnapshot();
  }

  setStage({ phase = this.phase, targets = this.targets, selected = this.selected, speed = this.speed } = {}) {
    if (this.destroyed) return;
    if (!PHASES.includes(phase)) throw new TypeError('Invalid training phase.');
    const nextTargets = validatedIds(targets, 'Targets');
    const nextSelected = validatedIds(selected, 'Selected sphere IDs');
    validateSpeed(speed);
    if (this.phase !== phase) this.lastFrame = null;
    this.phase = phase;
    this.targets = nextTargets;
    this.selected = nextSelected;
    if (this.speed !== speed) setWorldSpeed(this.world, speed);
    this.speed = speed;
    this.syncVisuals();
    this.onState(this.getSnapshot());
    this.schedule();
  }

  setSelection(selected) {
    if (this.destroyed) return;
    this.selected = validatedIds(selected, 'Selected sphere IDs');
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
    this.updateNumberLabels();
  }

  step(seconds) {
    if (this.destroyed) return;
    if (this.phase === 'track') advanceWorld(this.world, seconds);
    this.render();
  }

  schedule() {
    if (!this.running || this.destroyed || this.phase === 'idle' || this.frame !== null) return;
    this.frame = window.requestAnimationFrame(time => {
      this.frame = null;
      if (!this.running || this.destroyed || this.phase === 'idle') return;
      const phase = this.phase;
      const deltaMs = this.lastFrame === null ? 0 : Math.max(0, time - this.lastFrame);
      this.lastFrame = time;
      this.step(deltaMs <= 250 ? deltaMs / 1000 : 0);
      this.onFrame({ time, deltaMs, phase, simulationMs: this.world.elapsed * 1000 });
      this.schedule();
    });
  }

  start() {
    if (this.destroyed) return;
    this.running = true;
    this.lastFrame = null;
    this.updateNumberLabels();
    this.schedule();
  }

  stop() {
    this.running = false;
    this.lastFrame = null;
    if (this.frame !== null) window.cancelAnimationFrame(this.frame);
    this.frame = null;
    this.updateNumberLabels();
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
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const round = value => Math.round(value * 10000) / 10000;
    const next = {
      width, height, pixelRatio: round(pixelRatio), cameraFov: round(this.camera.fov), cameraZ: round(this.camera.position.z),
      bounds: Object.fromEntries(Object.entries(this.world.bounds).map(([key, value]) => [key, round(value)]))
    };
    next.signature = JSON.stringify(next);
    if (this.geometry?.signature === next.signature) return;
    const previous = this.geometry;
    this.geometry = next;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.render();
    if (previous) this.onGeometryChange(this.getGeometry());
  }

  getGeometry() {
    return this.geometry ? { ...this.geometry, bounds: { ...this.geometry.bounds } } : null;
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
    return { ...worldSnapshot(this.world), seed: this.seed, phase: this.phase, targets: this.targets.slice(), selected: this.selected.slice() };
  }

  destroy() {
    if (this.destroyed) return;
    this.stop();
    this.destroyed = true;
    if (this.observer) this.observer.disconnect();
    if (this.numberLabels) {
      for (const entry of this.numberLabels) entry.button.removeEventListener('click', entry.click);
    }
    this.labelOverlay?.remove();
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
