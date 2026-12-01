import * as T from './vendor/three.module.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const ease = (p, a, b) => T.MathUtils.smoothstep(p, a, b);

// Each exhibit owns its geometries and materials, but shares the film renderer.
function specimen(object, frame, animate, renderer) {
  const scene = new T.Scene();
  scene.background = new T.Color('#e9f0f1');
  scene.add(object, new T.HemisphereLight('#f9fcff', '#6b8b93', 1.28));
  const key = new T.DirectionalLight('#fff9f0', 2.45);
  key.position.set(-3, 5, 4);
  const rim = new T.DirectionalLight('#c6e9f5', 1.55);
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

export async function cortex(buffer, renderer) {
  const { scene: organ } = await new GLTFLoader().parseAsync(buffer, '');
  const rig = new T.Group();
  rig.add(organ);
  const ceramic = new T.MeshStandardMaterial({ color: '#a2b8bf', roughness: .85, vertexColors: true });
  const wire = new T.MeshBasicMaterial({ color: '#3f7283', wireframe: true, transparent: true, opacity: 0, depthWrite: false });
  const ink = new T.PointsMaterial({ color: '#0d576e', size: .013, transparent: true, opacity: 0, depthWrite: false });
  const surfaces = [];
  organ.traverse(child => { if (child.isMesh) surfaces.push(child); });
  if (!surfaces.length) throw new Error('Empty cortex model');
  for (const surface of surfaces) {
    surface.material.dispose();
    surface.material = ceramic;
    ceramic.polygonOffset = true;
    ceramic.polygonOffsetFactor = 1;
    ceramic.polygonOffsetUnits = 1;
    const overlay = new T.Mesh(surface.geometry, wire);
    const points = [], positions = surface.geometry.attributes.position;
    const stride = Math.max(1, Math.ceil(positions.count / 620));
    for (let i = 0; i < positions.count; i += stride) points.push(positions.getX(i), positions.getY(i), positions.getZ(i));
    const samples = new T.BufferGeometry();
    samples.setAttribute('position', new T.Float32BufferAttribute(points, 3));
    surface.add(overlay, new T.Points(samples, ink));
  }
  rig.rotation.order = 'XYZ';
  return specimen(rig, { width: 2.45, height: 2.03 }, p => {
    rig.rotation.set(.23 + .06 * p, -1.02 + .31 * p, -.07);
    wire.opacity = .20 * ease(p, .25, .93);
    ink.opacity = .84 * ease(p, .48, .95);
    wire.visible = wire.opacity > .005;
    ink.visible = ink.opacity > .005;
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
  const axon = new T.Color('#ae754e'), dendrite = new T.Color('#1d6375');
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
  const soma = new T.Mesh(new T.SphereGeometry(Math.max(4, nodes[root][3]), 16, 12), new T.MeshStandardMaterial({ color: '#23536a' }));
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
  return specimen(rig, { width: size.x * scale + .26, height: size.y * scale + .29 }, p => {
    paths.count = Math.round(segments.length * (.34 + .66 * ease(p, 0, .78)));
    rig.rotation.y = -.04 + .105 * p;
  }, renderer);
}
