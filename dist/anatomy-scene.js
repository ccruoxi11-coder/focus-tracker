import * as T from './vendor/three.module.js';

const ease = (p, a, b) => T.MathUtils.smoothstep(p, a, b);

// Each exhibit owns its geometries and materials, but shares the film renderer.
function specimen(object, frame, lighting, animate, renderer) {
  const scene = new T.Scene();
  // White lets the card's tinted surface show through the multiply-blended canvas and posters alike.
  scene.background = new T.Color('#ffffff');
  scene.add(object, new T.HemisphereLight('#fffafb', lighting.ground, 1.16));
  const key = new T.DirectionalLight('#fffaf5', 2.25);
  key.position.set(-3, 5, 4);
  const rim = new T.DirectionalLight(lighting.rim, 1.65);
  rim.position.set(4, 2, -3);
  scene.add(key, rim);
  const camera = new T.OrthographicCamera();
  camera.position.z = 7;
  return {
    render(p, width, height) {
      const aspect = width / height;
      const span = Math.max(frame.height, frame.width / aspect) * (1 - .045 * p);
      camera.top = span / 2;
      camera.bottom = -span / 2;
      camera.left = camera.bottom * aspect;
      camera.right = camera.top * aspect;
      camera.updateProjectionMatrix();
      animate(p);
      renderer.render(scene, camera);
    },
    dispose() {
      const materials = new Set(), geometries = new Set();
      object.traverse(child => {
        if (child.geometry) geometries.add(child.geometry);
        if (child.material) materials.add(child.material);
        if (child.isInstancedMesh) child.dispose();
      });
      for (const mat of materials) mat.dispose();
      for (const geom of geometries) geom.dispose();
      scene.clear();
    }
  };
}

// These original curves describe the visual idea of bundled fibres. They are
// independent of the traced cell below and do not encode a patient's anatomy.
export function fibers(renderer) {
  const rig = new T.Group();
  const positions = [], normals = [], colors = [], indices = [];
  const steps = 68, sides = 5;
  const tangent = new T.Vector3(), side = new T.Vector3(), up = new T.Vector3();
  const front = new T.Vector3(0, 0, 1), normal = new T.Vector3();
  const tint = new T.Color(), pearl = new T.Color('#ffd6e1');

  // Parallel curves share a broad turn, then open into separate fans.
  // Ordering each fan in depth gives real occlusion as the camera moves.
  function addFan(count, roots, palette) {
    const dark = new T.Color(palette[0]), light = new T.Color(palette[1]);
    for (let i = 0; i < count; i++) {
      const u = i / (count - 1);
      const path = new T.CatmullRomCurve3(roots(u).map(p => new T.Vector3(...p)));
      const points = path.getPoints(steps);
      const base = positions.length / 3;
      const baseTint = dark.clone().lerp(light, .5 + .5 * Math.sin(i * .79));
      for (let j = 0; j <= steps; j++) {
        const t = j / steps, center = points[j];
        const envelope = Math.pow(Math.sin(Math.PI * t), .54);
        const radius = (.0054 + .0018 * (.5 + .5 * Math.sin(i * 2.1))) * (.42 + .58 * envelope);
        const tip = ease(Math.min(t, 1 - t), 0, .105);
        tangent.subVectors(points[Math.min(j + 1, steps)], points[Math.max(j - 1, 0)]).normalize();
        side.crossVectors(tangent, front).normalize();
        up.crossVectors(side, tangent).normalize();
        tint.copy(baseTint).lerp(pearl, .48 * (1 - envelope));
        for (let k = 0; k < sides; k++) {
          const a = 2 * Math.PI * k / sides;
          normal.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
          positions.push(center.x + normal.x * radius, center.y + normal.y * radius, center.z + normal.z * radius);
          normals.push(normal.x, normal.y, normal.z);
          colors.push(tint.r, tint.g, tint.b, tip);
          if (j === steps) continue;
          const left = base + j * sides + k, right = base + j * sides + (k + 1) % sides;
          indices.push(left, left + sides, right, right, left + sides, right + sides);
        }
      }
    }
  }

  // Dark raspberry strands cross in front of the lighter rose fan.
  addFan(32, u => [
    [-1.06 + .54*u, -.37 + 1.14*u, -.13 + .12*u],
    [-.82 + .43*u, -.34 + .69*u, .08 + .11*u],
    [-.40 + .26*u, -.47 + .26*u, .18 + .14*u],
    [.04 + .09*u, -.27 + .12*u, .16 + .10*u],
    [.21 + .23*u, .10 + .15*u, .02 + .09*u],
    [.17 + .60*u, .55 + .04*u, -.20 + .18*u],
    [-.02 + .99*u, .86 - .39*u + .12*Math.sin(Math.PI*u), -.28 + .34*u]
  ], ['#8c164c', '#da3a76']);
  addFan(24, u => [
    [-1.05 + .30*u, .27 + .46*u, -.38 + .17*u],
    [-.78 + .20*u, .51 + .24*u, -.28 + .22*u],
    [-.45 + .10*u, .45 + .16*u, -.16 + .16*u],
    [-.12 + .09*u, .17 + .11*u, -.05 + .07*u],
    [.20 + .09*u, -.08 - .12*u, .06 + .08*u],
    [.55 + .15*u, -.18 - .36*u, .11 + .14*u],
    [.97 + .10*u, .03 - .77*u, .03 + .19*u]
  ], ['#c75384', '#f59cb8']);
  const geometry = new T.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
  rig.add(new T.Mesh(geometry, new T.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: .28, metalness: .06 })));
  return specimen(rig, { width: 2.43, height: 1.97 }, { ground: '#ab6585', rim: '#ffe1ed' }, p => {
    rig.rotation.set(-.08 + .12*p, -.23 + .49*p, -.075 + .045*p);
  }, renderer);
}

export function neuron(data, renderer) {
  const nodes = data.nodes;
  const points = nodes.map(([x,y,z]) => new T.Vector3(x,y,z));
  const distances = new Float32Array(nodes.length);
  const segments = [];
  let root = 0;
  nodes.forEach(([, , , radius, parent, type], i) => {
    if (parent < 0) { root = i; return; }
    const length = points[i].distanceTo(points[parent]);
    distances[i] = distances[parent] + length;
    if (length > 0) segments.push({ i, parent, radius, type, length });
  });
  segments.sort((a,b) => distances[a.i] - distances[b.i]);
  // One instanced draw keeps the photographed reconstruction legible on phones.
  const paths = new T.InstancedMesh(new T.CylinderGeometry(1, 1, 1, 6), new T.MeshStandardMaterial({ roughness: .8 }), segments.length);
  const up = new T.Vector3(0,1,0), delta = new T.Vector3(), segment = new T.Object3D();
  const axon = new T.Color('#a95913'), dendrite = new T.Color('#40751b');
  segments.forEach(({ i, parent, radius, type, length }, j) => {
    delta.subVectors(points[i], points[parent]).normalize();
    segment.position.lerpVectors(points[parent], points[i], .5);
    segment.quaternion.setFromUnitVectors(up, delta);
    // Minimum display diameter keeps traced fine processes visible at phone scale.
    const thickness = Math.max(type === 2 ? 1.3 : 1.65, (radius + nodes[parent][3]) * .53);
    segment.scale.set(thickness, length + .6, thickness);
    segment.updateMatrix();
    paths.setMatrixAt(j, segment.matrix);
    paths.setColorAt(j, type === 2 ? axon : dendrite);
  });
  paths.frustumCulled = false;
  const soma = new T.Mesh(new T.SphereGeometry(Math.max(4, nodes[root][3]), 16, 12), new T.MeshStandardMaterial({ color: '#416c22', roughness: .3 }));
  soma.position.copy(points[root]);
  const cell = new T.Group();
  cell.add(paths, soma);
  cell.rotation.z = -.86;
  cell.updateMatrixWorld();
  const bounds = new T.Box3().setFromPoints(points.map(p => p.clone().applyMatrix4(cell.matrixWorld)));
  const center = bounds.getCenter(new T.Vector3()), size = bounds.getSize(new T.Vector3());
  const scale = 2 / Math.max(size.x, size.y, size.z);
  cell.scale.setScalar(scale);
  cell.position.copy(center).multiplyScalar(-scale);
  const rig = new T.Group();
  rig.add(cell);
  return specimen(rig, { width: size.x * scale + .26, height: size.y * scale + .29 }, { ground: '#899969', rim: '#e5f5bc' }, p => {
    paths.count = Math.round(segments.length * (.34 + .66 * ease(p, 0, .78)));
    rig.rotation.y = -.04 + .105 * p;
  }, renderer);
}
