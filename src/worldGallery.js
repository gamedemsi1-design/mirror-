// FILE: src/worldGallery.js
// ВИТРИНА МИРА: все пропсы чанков (со всеми вариантами) и постройки мира
// в том же свете/тумане/PS1-джиттере, что и в игре.
// URL: ?focus=<id>&clean=1&yaw=0.6&dist=1.0 — для скриншотов;
// window.__world.focus(id, yaw, dist) — то же из консоли.

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { applyPS1Effect } from './characters/ps1.js';
import { createWorldMaterials } from './world/materials.js';
import { createPropLibrary } from './world/props.js';
import { STRUCTURES } from './world/structures.js';

const params = new URLSearchParams(location.search);
if (params.get('clean') === '1') document.body.classList.add('clean');

function createPixelTexture(width, height, paint, { repeat = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  paint(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  if (repeat) { texture.wrapS = THREE.RepeatWrapping; texture.wrapT = THREE.RepeatWrapping; }
  return texture;
}
const engineStub = { applyPS1Effect, createPixelTexture };

const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a1545);
scene.fog = new THREE.FogExp2(0x2a1545, 0.018);
const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 400);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;

// Свет как в World._addLighting: фиолетовое небо, бирюзовый отсвет земли, луна.
scene.add(new THREE.HemisphereLight(0x9a5df0, 0x2ea88f, 1.15));
const sun = new THREE.DirectionalLight(0xffe2cc, 1.6);
sun.position.set(-20, 30, 14);
scene.add(sun);
scene.add(new THREE.AmbientLight(0x3a2a5a, 0.6));

const { textures, materials } = createWorldMaterials(engineStub, { worldSeed: 0x5a7a1a11, chunkSize: 64 });
textures.ground.repeat.set(30, 30);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(260, 260, 40, 40), new THREE.MeshLambertMaterial({ map: textures.ground, color: 0x9a86b0, flatShading: true }));
applyPS1Effect(ground.material);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);

const props = createPropLibrary(materials);
const items = []; // { id, label, group, center, radius }

function addItem(id, label, object, x, z) {
  const holder = new THREE.Group();
  holder.position.set(x, 0, z);
  holder.add(object);
  scene.add(holder);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  items.push({ id, label, holder, center: sphere.center, radius: Math.max(0.6, sphere.radius) });
}

/** Один экземпляр пропса с той же матрицей, что ставит Chunk.js. */
function propInstance(variant, matrix) {
  const g = new THREE.Group();
  for (const layer of variant) {
    const mesh = new THREE.InstancedMesh(layer.geometry, layer.material, 1);
    mesh.setMatrixAt(0, matrix);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    g.add(mesh);
  }
  return g;
}
const M = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(
  new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz),
);

// --- Ряды пропсов (типичные масштабы из Chunk.js) ---
const rows = [
  ['mushroom', 'Гриб', (v) => propInstance(v, M(0, 0, 0, 2.2, 2.2, 2.2))],
  ['spike', 'Каменный шип', (v) => propInstance(v, M(0, 0, 0, 1.2, 4.5, 1.1))],
  ['bone', 'Кости', (v) => propInstance(v, M(0, 0, 0, 1.3, 1.3, 1.3))],
  ['trunk', 'Плачущее дерево', (v, i) => {
    const g = propInstance(v, M(0, 0, 0, 1.3, 8.5, 1.3));
    const crown = props.crown[i % props.crown.length];
    g.add(propInstance(crown, M(0, 8.4, 0, 1.25, 1.2, 1.25, 0, 0.6, 0)));
    g.add(propInstance(crown, M(0.9, 7.8, 0.4, 0.9, 0.85, 0.9, 0.1, 2.0, 0)));
    return g;
  }],
  ['gear', 'Шестерня', (v) => propInstance(v, M(0, 2.4 * 0.3, 0, 2.4, 2.4, 2.4, 0, 0.5, 0.3))],
  ['pipe', 'Труба', (v) => propInstance(v, M(0, -0.2, 0, 1.0, 3.2, 1.0))],
  ['crystal', 'Кристальная друза', (v) => propInstance(v, M(0, -0.25, 0, 1.3, 2.4, 1.3, 0.1, 0.4, 0))],
  ['reed', 'Тростник', (v) => {
    const g = new THREE.Group();
    for (let i = 0; i < 5; i += 1) g.add(propInstance(v, M(Math.cos(i * 1.7) * 0.7, -0.15, Math.sin(i * 1.7) * 0.7, 0.22, 1.6 + (i % 3) * 0.5, 0.22, 0, i, 0)));
    return g;
  }],
  ['spore', 'Спора', (v) => propInstance(v, M(0, 1.4, 0, 0.36, 0.36, 0.36, 0.4, 0.8, 0))],
  ['ruin', 'Пепельные руины', (v) => propInstance(v, M(0, 0.75, 0, 1.3, 1.5, 1.1, 0, 0.4, 0))],
];
let x = -40;
for (const [key, label, make] of rows) {
  props[key].forEach((variant, i) => {
    addItem(`${key}${i}`, `${label} · вариант ${String.fromCharCode(65 + i)}`, make(variant, i), x, -6 + i * 7);
  });
  x += 8;
}

// --- Крупные пропсы чанков ---
{
  const house = new THREE.Group();
  for (const l of props.house[0]) house.add(new THREE.Mesh(l.geometry, l.material));
  house.position.y = 0.3;
  addItem('house', 'Перекошенный дом', house, -40, 24);
  const mirror = new THREE.Group();
  for (const l of props.mirror[0]) mirror.add(new THREE.Mesh(l.geometry, l.material));
  addItem('mirror', 'Великое Зеркало', mirror, -28, 24);
  const cage = new THREE.Group();
  cage.add(new THREE.Mesh(props.cageGeometry, materials.cage));
  const heart = new THREE.Mesh(props.cageHeartGeometry, materials.cageHeart);
  heart.position.y = 0.1;
  cage.add(heart);
  cage.position.y = 0.62;
  addItem('cage', 'Сундук-клетка', cage, -18, 24);
  const card = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 5.0), materials.card);
  card.position.y = 1.0;
  addItem('card', 'Карта-мост', card, -10, 24);
}

// --- Постройки мира (src/world/structures.js) ---
{
  let sx = -40;
  let sz = 40;
  for (const def of STRUCTURES) {
    const group = def.build(engineStub);
    addItem(def.id, def.label, group, sx, sz);
    sx += def.spacing ?? 12;
    if (sx > 40) { sx = -40; sz += 14; }
  }
}

// --- UI ---
const list = document.getElementById('list');
for (const item of items) {
  const b = document.createElement('button');
  b.className = 'item';
  b.textContent = item.label;
  b.onclick = () => focus(item.id);
  item.button = b;
  list.appendChild(b);
}

function focus(id, yaw = 0.6, dist = 1.0) {
  const item = items.find((i) => i.id === id) ?? items[0];
  for (const i of items) i.button.classList.toggle('active', i === item);
  const r = item.radius * 2.3 * dist;
  controls.target.copy(item.center);
  camera.position.set(
    item.center.x + Math.sin(yaw) * r,
    item.center.y + r * 0.35,
    item.center.z + Math.cos(yaw) * r,
  );
  controls.update();
  document.getElementById('title').textContent = item.label;
}

function overview() {
  controls.target.set(0, 2, 10);
  camera.position.set(-10, 30, 70);
  controls.update();
}

window.__world = { focus, overview, items: () => items.map((i) => i.id) };

function resize() {
  const w = stage.clientWidth; const h = stage.clientHeight;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const t = clock.getElapsedTime();
  for (const def of STRUCTURES) def.animate?.(t);
  controls.update();
  renderer.render(scene, camera);
});

if (params.get('focus')) focus(params.get('focus'), Number(params.get('yaw') ?? 0.6), Number(params.get('dist') ?? 1));
else if (params.get('overview') === '1') overview();
else focus(items[0].id);
