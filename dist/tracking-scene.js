import * as THREE from './vendor/three.module.js';

// An explanatory film, independent of the scored training and its clock.
const TARGETS = new Set([0, 3, 6]);
const LAYOUT = [
  [-2.55, 0.7, 0.2, .43], [-.95, 1.05, -.8, .37],
  [.75, .75, .15, .49], [2.45, .35, -.5, .41],
  [-2.15, -.9, .65, .48], [-.45, -.65, -.55, .45],
  [1.2, -1.05, .7, .43], [2.65, -1.2, -.8, .35]
];
const END_SLOTS = [5, 3, 7, 1, 6, 0, 4, 2];
const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const ease = value => { const x = clamp(value); return x * x * (3 - 2 * x); };
const ramp = (value, from, to) => ease((value - from) / (to - from));

function canvasTexture(width, height, paint) {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d');
  if (!context) throw new Error('The visual preview needs canvas support.');
  paint(context, width, height);
  const texture = new THREE.CanvasTexture(element);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function studioTexture() {
  const texture = canvasTexture(1024, 512, (ctx, width, height) => {
    const background = ctx.createLinearGradient(0, 0, 0, height);
    background.addColorStop(0, '#dae7ea');
    background.addColorStop(.45, '#f4f7f7');
    background.addColorStop(1, '#9cb3ba');
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
    // Soft-box reflections give the physical materials a studio surface.
    for (const [x, y, w, h, opacity] of [[60, 28, 150, 350, .95], [450, 38, 260, 110, 1], [840, 30, 85, 330, .8]]) {
      ctx.shadowColor = `rgba(255,255,255,${opacity})`;
      ctx.shadowBlur = 28;
      ctx.fillStyle = `rgba(255,255,255,${opacity})`;
      ctx.fillRect(x, y, w, h);
    }
  });
  texture.mapping = THREE.EquirectangularReflectionMapping;
  return texture;
}

function shadowTexture() {
  return canvasTexture(128, 128, ctx => {
    const gradient = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    gradient.addColorStop(0, 'rgba(35,62,73,.36)');
    gradient.addColorStop(.3, 'rgba(35,62,73,.22)');
    gradient.addColorStop(.7, 'rgba(35,62,73,.055)');
    gradient.addColorStop(1, 'rgba(35,62,73,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
}

function labelTexture(number) {
  return canvasTexture(128, 128, ctx => {
    ctx.beginPath();
    ctx.arc(64, 64, 56, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(249,253,253,.96)';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(67,111,126,.55)';
    ctx.stroke();
    ctx.font = '600 64px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#214c60';
    ctx.fillText(String(number), 64, 66);
  });
}

export function createTrackingScene(renderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e8f0f2');
  scene.fog = new THREE.FogExp2('#e8f0f2', .011);
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 150);
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  let environment = null;
  let disposed = false;

  const geometry = item => { geometries.add(item); return item; };
  const material = item => { materials.add(item); return item; };
  const texture = item => { textures.add(item); return item; };

  scene.add(new THREE.HemisphereLight('#ffffff', '#86a6b4', 1.25));
  const key = new THREE.DirectionalLight('#ffffff', 2.7);
  key.position.set(-4, 8, 8);
  scene.add(key);
  const fill = new THREE.DirectionalLight('#b2dce8', 1.5);
  fill.position.set(5, 3, -4);
  scene.add(fill);

  try {
    const source = texture(studioTexture());
    const generator = new THREE.PMREMGenerator(renderer);
    try {
      environment = generator.fromEquirectangular(source);
      scene.environment = environment.texture;
      scene.environmentIntensity = .65;
    } finally { generator.dispose(); }
  } catch (error) {
    for (const item of textures) item.dispose();
    throw error;
  }

  const floorY = -2.1;
  const floor = new THREE.Mesh(
    geometry(new THREE.PlaneGeometry(120, 120)),
    material(new THREE.MeshStandardMaterial({ color: '#e8f0f2', roughness: .95, metalness: .015 }))
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = floorY;
  scene.add(floor);

  const roomShape = new THREE.BoxGeometry(7.35, 4.05, 3.3);
  const room = new THREE.LineSegments(
    geometry(new THREE.EdgesGeometry(roomShape)),
    material(new THREE.LineBasicMaterial({ color: '#7ca4b2', transparent: true, opacity: .65 }))
  );
  roomShape.dispose();
  room.position.y = -.075;
  scene.add(room);

  const gridPositions = [];
  for (let i = 1; i < 6; i++) {
    const x = -3.675 + i * 7.35 / 6;
    gridPositions.push(x, floorY + .008, -1.65, x, floorY + .008, 1.65);
  }
  for (let i = 1; i < 4; i++) {
    const z = -1.65 + i * 3.3 / 4;
    gridPositions.push(-3.675, floorY + .008, z, 3.675, floorY + .008, z);
  }
  const gridGeometry = geometry(new THREE.BufferGeometry());
  gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPositions, 3));
  scene.add(new THREE.LineSegments(gridGeometry, material(new THREE.LineBasicMaterial({ color: '#95b6c2', transparent: true, opacity: .35 }))));

  const sphereGeometry = geometry(new THREE.SphereGeometry(1, 32, 24));
  const haloGeometry = geometry(new THREE.TorusGeometry(1.22, .016, 6, 64));
  const shadowGeometry = geometry(new THREE.PlaneGeometry(1, 1));
  const shadowMap = texture(shadowTexture());
  const neutral = new THREE.Color('#79a6ba');
  const accent = new THREE.Color('#c5d725');
  const balls = LAYOUT.map((entry, id) => {
    const [x, y, z, radius] = entry;
    const body = new THREE.Mesh(sphereGeometry, material(new THREE.MeshPhysicalMaterial({
      color: neutral, metalness: .4, roughness: .27, clearcoat: .85,
      clearcoatRoughness: .14, envMapIntensity: .65
    })));
    body.scale.setScalar(radius);
    const ring = new THREE.Mesh(haloGeometry, material(new THREE.MeshBasicMaterial({
      color: '#357a8b', transparent: true, opacity: 0, depthWrite: false
    })));
    ring.scale.setScalar(radius);
    const shadow = new THREE.Mesh(shadowGeometry, material(new THREE.MeshBasicMaterial({
      map: shadowMap, transparent: true, opacity: .7, depthWrite: false, color: '#ffffff'
    })));
    shadow.rotation.x = -Math.PI / 2;
    const label = new THREE.Sprite(material(new THREE.SpriteMaterial({
      map: texture(labelTexture(id + 1)), transparent: true, opacity: 0, depthWrite: false,
      depthTest: false, toneMapped: false
    })));
    label.scale.set(.62, .62, 1);
    label.renderOrder = 5;
    scene.add(body, ring, shadow, label);
    return { id, radius, body, ring, shadow, label, origin: new THREE.Vector3(x, y, z), position: new THREE.Vector3() };
  });

  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const toward = new THREE.Vector3();
  const look = new THREE.Vector3();

  const seeds = Array.from({ length: balls.length * 72 }, (_, i) => {
    const ball = balls[Math.floor(i / 72)];
    const angle = i * 2.3999632;
    const y = 1 - (i % 72 + .5) / 36;
    const r = Math.sqrt(1 - y * y);
    const shell = new THREE.Vector3(r * Math.cos(angle), y, r * Math.sin(angle)).multiplyScalar(ball.radius).add(ball.origin);
    const free = new THREE.Vector3(Math.sin(i * 17.33) * 4.1, Math.cos(i * 7.21) * 1.95, Math.sin(i * 3.1) * 1.7);
    return { shell, free };
  });
  const grainGeometry = geometry(new THREE.BufferGeometry());
  const grainPositions = new THREE.Float32BufferAttribute(new Float32Array(seeds.length * 3), 3);
  grainGeometry.setAttribute('position', grainPositions);
  const grains = new THREE.Points(grainGeometry, material(new THREE.PointsMaterial({
    color: '#2b7587', size: .045, transparent: true, depthWrite: false
  })));
  grains.frustumCulled = false;
  scene.add(grains);

  function render(value, width, height) {
    if (disposed) return;
    const assembly = ramp(value, 0, .20);
    const progress = clamp((value - .2) / .8);
    const portrait = width / height < .85;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    grains.visible = assembly < 1;
    if (grains.visible) {
      for (let i = 0; i < seeds.length; i++) {
        const { shell, free } = seeds[i];
        grainPositions.setXYZ(i, THREE.MathUtils.lerp(free.x, shell.x, assembly), THREE.MathUtils.lerp(free.y, shell.y, assembly), THREE.MathUtils.lerp(free.z, shell.z, assembly));
      }
      grainPositions.needsUpdate = true;
      grains.material.opacity = 1 - ramp(assembly, .84, 1);
    }
    const moving = ramp(progress, .22, .78);
    const highlight = Math.max(1 - ramp(progress, .17, .26), ramp(progress, .91, .985));
    const recall = ramp(progress, .765, .825);
    const aspect = width / height;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distance = Math.max(8.8, (portrait ? 4.2 : 4.85) / (tan * aspect));
    const orbit = (ease(progress) - .5) * .24;
    const dolly = 1 - .06 * Math.sin(progress * Math.PI);
    look.set(0, -.08, 0);
    camera.position.set(Math.sin(orbit) * distance, look.y + distance * .11, Math.cos(orbit) * distance * dolly);
    camera.lookAt(look);
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);

    for (const ball of balls) {
      const i = ball.id;
      const end = LAYOUT[END_SLOTS[i]];
      const arc = Math.sin(moving * Math.PI);
      ball.position.copy(ball.origin);
      ball.position.x += (end[0] - ball.origin.x) * moving + Math.cos(i * 1.7) * arc * .65;
      ball.position.y += (end[1] - ball.origin.y) * moving + Math.sin(i * 2.1) * arc * .7;
      ball.position.z += (end[2] - ball.origin.z) * moving + Math.sin(i * 1.3) * arc * .9;
    }
    // Resolve close screen-plane neighbours deterministically, without a clock.
    for (let pass = 0; pass < 5; pass++) {
      for (let a = 0; a < balls.length; a++) for (let b = a + 1; b < balls.length; b++) {
        const first = balls[a], second = balls[b];
        const dx = second.position.x - first.position.x;
        const dy = second.position.y - first.position.y;
        const separation = Math.hypot(dx, dy);
        const minimum = first.radius + second.radius + .28;
        if (separation >= minimum) continue;
        const shift = (minimum - separation) * .5;
        const nx = separation > .0001 ? dx / separation : 1;
        const ny = separation > .0001 ? dy / separation : 0;
        first.position.x -= nx * shift;
        first.position.y -= ny * shift;
        second.position.x += nx * shift;
        second.position.y += ny * shift;
      }
    }
    for (const ball of balls) {
      const target = TARGETS.has(ball.id);
      ball.body.scale.setScalar(ball.radius * Math.max(.001, ramp(assembly, .60, 1)));
      ball.body.position.copy(ball.position);
      ball.body.material.color.copy(neutral).lerp(accent, target ? highlight : 0);
      ball.body.rotation.set(moving * .5 + ball.id, moving * .8, 0);
      ball.ring.position.copy(ball.position);
      ball.ring.quaternion.copy(camera.quaternion);
      ball.ring.material.opacity = target ? highlight * .7 * assembly : 0;
      ball.ring.visible = ball.ring.material.opacity > .001;
      const floating = Math.max(.2, ball.position.y - floorY);
      const shadowSize = ball.radius * (2.8 + floating * .55);
      ball.shadow.position.set(ball.position.x + .16, floorY + .012 + ball.id * .0001, ball.position.z - .1);
      ball.shadow.scale.set(shadowSize, shadowSize * .85, 1);
      ball.shadow.material.opacity = clamp(.78 - floating * .14, .24, .78);
      toward.copy(camera.position).sub(ball.position).normalize();
      ball.label.position.copy(ball.position).addScaledVector(toward, ball.radius + .09).addScaledVector(up, .02);
      ball.label.material.opacity = recall;
      ball.label.visible = recall > .001;
    }
    renderer.render(scene, camera);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    scene.clear();
    for (const item of geometries) item.dispose();
    for (const item of materials) item.dispose();
    for (const item of textures) item.dispose();
    environment?.dispose();
  }

  return { render, dispose };
}
