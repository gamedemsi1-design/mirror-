// FILE: src/gallery.js
// Галерея персонажей: каждый персонаж мира на постаменте, в том же PS1-виде,
// что и в игре (низкое разрешение + nearest, туман, джиттер вершин).
// Параметры URL (удобно для скриншотов): ?model=guard&anim=walk&lineup=1&clean=1&yaw=0.6

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { CHARACTERS, buildCharacter } from './characters/index.js';
import { applyPS1Effect } from './characters/ps1.js';

const params = new URLSearchParams(location.search);
if (params.get('clean') === '1') document.body.classList.add('clean');

const engineStub = { applyPS1Effect };
const stage = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
stage.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a0d2c);
scene.fog = new THREE.FogExp2(0x2a1545, 0.03);
const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.target.set(0, 1.1, 0);

// Свет «как в Пустошах»: фиолетовое небо, тёплая луна, холодный контровой.
scene.add(new THREE.HemisphereLight(0xa48ad0, 0x1a0f24, 1.25));
const moon = new THREE.DirectionalLight(0xffe2c4, 1.5);
moon.position.set(-3, 6, -4);
scene.add(moon);
const rim = new THREE.DirectionalLight(0x8f6bff, 1.1);
rim.position.set(4, 3, 5);
scene.add(rim);

// Постамент: гранёная плита с трещинами-рунами.
const plinthMat = new THREE.MeshLambertMaterial({ color: 0x2b1f38, flatShading: true });
const plinthTop = new THREE.MeshLambertMaterial({ color: 0x3a2a4c, flatShading: true });
applyPS1Effect(plinthMat);
applyPS1Effect(plinthTop);
const plinth = new THREE.Group();
const slab = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.9, 0.3, 8), plinthMat);
slab.position.y = -0.15;
const top = new THREE.Mesh(new THREE.CylinderGeometry(1.62, 1.62, 0.02, 8), plinthTop);
top.position.y = 0.0;
plinth.add(slab, top);
const runeMat = new THREE.MeshBasicMaterial({ color: 0x8f4bff });
for (let i = 0; i < 8; i += 1) {
  const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
  const rune = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.04), runeMat);
  rune.position.set(Math.sin(a) * 1.82, -0.12, Math.cos(a) * 1.82);
  rune.rotation.y = a;
  plinth.add(rune);
}
scene.add(plinth);
// Земля-туман.
const groundMat = new THREE.MeshLambertMaterial({ color: 0x1c1028, flatShading: true });
const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 10), groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.3;
scene.add(ground);

// Пиксельная тень-клякса, как у NPC в игре.
function blobShadow(size = 1.5) {
  const c = document.createElement('canvas');
  c.width = 16; c.height = 16;
  const ctx = c.getContext('2d');
  for (let y = 2; y < 14; y += 1) {
    for (let x = 1; x < 15; x += 1) {
      const dx = (x - 7.5) / 7.2; const dy = (y - 7.5) / 4.4;
      if (dx * dx + dy * dy < 1) {
        ctx.fillStyle = (x + y) % 3 === 0 ? 'rgba(9,2,13,0.72)' : 'rgba(9,2,13,0.42)';
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 0.62),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.5, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.015;
  return m;
}

// Простой «зеркальный клинок» героя для витрины (в игре его строит Player.js).
function heroSword(model) {
  const steel = model.materials.steel;
  const leather = model.materials.leather;
  const g = new THREE.Group();
  g.position.set(0.02, -0.68, -0.16);
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.56, 5), leather);
  grip.rotation.x = Math.PI / 2; grip.position.z = -0.28;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.08, 0.06), steel);
  guard.position.z = -0.55;
  const blade = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.98, 4), steel);
  blade.rotation.x = -Math.PI / 2; blade.position.z = -1.08;
  g.add(grip, guard, blade);
  return g;
}

// -----------------------------------------------------------------------------
// Сборка и анимация
// -----------------------------------------------------------------------------
function spawn(key) {
  const model = buildCharacter(key, { engine: engineStub });
  const holder = new THREE.Group();
  holder.add(model.root);
  if (model.def.kind === 'hero') {
    model.rig.weaponPivot.add(model.rig.swordArm);
    model.rig.weaponPivot.add(heroSword(model));
  }
  if (model.def.scale) model.root.scale.setScalar(model.def.scale);
  const box = new THREE.Box3().setFromObject(model.root);
  const size = box.getSize(new THREE.Vector3());
  holder.add(blobShadow(Math.max(1.2, Math.max(size.x, size.z) * 1.3)));
  return { key, model, holder, box, size, walk: 0, attack: 0, cooldown: 0.6 };
}

function animateEntry(e, delta, time, anim) {
  const { rig, def } = e.model;
  const moving = anim === 'walk';
  e.walk += delta * (moving ? 8 : 2.2);
  const stride = moving ? Math.sin(e.walk) * 0.52 : Math.sin(e.walk) * 0.04;
  if (def.kind === 'fighter' || def.kind === 'hero') {
    if (rig.leftLeg) rig.leftLeg.rotation.x = stride;
    if (rig.rightLeg) rig.rightLeg.rotation.x = -stride;
    const free = rig.leftArm ?? rig.freeArm;
    if (free) free.rotation.x = -stride * (def.kind === 'hero' ? 0.72 : 0.55);
    e.model.root.position.y = moving ? Math.abs(Math.sin(e.walk)) * 0.03 : 0;
    const arm = rig.weaponArm ?? rig.weaponPivot;
    const rest = def.kind === 'hero' ? [-0.35, 0.14, 0.12] : [-0.2, 0, 0.12];
    if (anim === 'attack') {
      e.cooldown -= delta;
      if (e.cooldown <= 0 && e.attack <= 0) { e.attack = 0.52; e.cooldown = 1.3; }
    }
    if (e.attack > 0) {
      e.attack = Math.max(0, e.attack - delta);
      const p = 1 - e.attack / 0.52;
      arm.rotation.x = rest[0] - 0.15 - Math.sin(p * Math.PI) * 1.7;
      arm.rotation.z = rest[2] + 0.04 + Math.sin(p * Math.PI) * 0.55;
    } else {
      arm.rotation.x = THREE.MathUtils.lerp(arm.rotation.x, rest[0], 1 - Math.exp(-12 * delta));
      arm.rotation.z = THREE.MathUtils.lerp(arm.rotation.z, rest[2], 1 - Math.exp(-12 * delta));
    }
  } else if (def.kind === 'skeleton') {
    e.model.root.position.y = Math.sin(time * 1.7) * 0.045;
    rig.head.rotation.z = Math.sin(time * 1.7) * 0.12;
    rig.jaw.position.y = 1.63 + Math.sin(time * 3.3) * 0.035;
    rig.leftHand.rotation.z = -0.18 + Math.sin(time * 1.5) * 0.25;
    rig.rightHand.rotation.z = 0.18 - Math.sin(time * 1.5) * 0.25;
    rig.grinLight.intensity = 1.55 + Math.sin(time * 3.1) * 0.28;
  } else if (def.kind === 'hatter') {
    e.model.root.position.y = Math.sin(time * 1.1) * 0.03;
    rig.gears.forEach((g, i) => { g.rotation.y += delta * (i % 2 === 0 ? 0.9 : -1.2); });
    rig.hat.rotation.z = Math.sin(time * 2.3) * 0.05;
    rig.tickLight.intensity = 1.4 + Math.sin(time * 6.28) * 0.5;
  } else if (def.kind === 'rabbit') {
    rig.leftEar.rotation.z = 0.34 + Math.sin(time * 9.7) * 0.07;
    rig.rightEar.rotation.z = -0.52 + Math.sin(time * 7.3 + 2) * 0.09;
    rig.watchArm.rotation.x = -0.7 + Math.sin(time * 1.9) * 0.18;
    rig.watchLight.intensity = 3.2 + Math.sin(time * 12.56) * 0.9;
    rig.watch.rotation.y += delta * 2.4;
  } else {
    e.model.root.position.y = Math.sin(time * 1.4) * 0.03;
  }
  e.model.animate?.(delta, time);
}

// -----------------------------------------------------------------------------
// Состояние галереи
// -----------------------------------------------------------------------------
let entries = [];
let current = params.get('model') && CHARACTERS[params.get('model')] ? params.get('model') : 'hero';
let anim = params.get('anim') ?? 'idle';
let spin = params.get('spin') !== '0';
let pixel = params.get('pixel') !== '0';
let lineup = params.get('lineup') === '1';

function clearEntries() {
  for (const e of entries) {
    scene.remove(e.holder);
    e.holder.traverse((o) => { o.geometry?.dispose(); });
  }
  entries = [];
}

function frame(box, dist = 1.0, yawOverride = null) {
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.y * 0.62, size.x * 0.7, 1.2);
  const d = (radius / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * dist;
  const yaw = yawOverride ?? parseFloat(params.get('yaw') ?? '0.55');
  controls.target.copy(center);
  camera.position.set(center.x + Math.sin(yaw) * d, center.y + size.y * 0.12, center.z - Math.cos(yaw) * d);
  controls.update();
}

function showSingle(key) {
  clearEntries();
  plinth.visible = true;
  const e = spawn(key);
  scene.add(e.holder);
  entries.push(e);
  plinth.scale.setScalar(Math.max(1, Math.max(e.size.x, e.size.z) / 2.6));
  frame(e.box, 1.05);
  updateInfo(e);
}

function showLineup() {
  clearEntries();
  plinth.visible = false;
  const groups = {};
  for (const [key, def] of Object.entries(CHARACTERS)) (groups[def.group] ??= []).push(key);
  const order = ['Герой', 'Жители', 'Враги', 'Боссы'];
  const rows = [['Герой', 'Жители'], ['Враги'], ['Боссы']];
  const all = new THREE.Box3();
  let z = 0;
  for (const row of rows) {
    const keys = row.flatMap((g) => groups[g] ?? []);
    const filtered = keys.filter((k) => order.includes(CHARACTERS[k].group));
    const scaleBoss = row[0] === 'Боссы';
    let x = 0;
    const placed = [];
    for (const key of filtered) {
      const e = spawn(key);
      if (scaleBoss) e.holder.scale.setScalar(1.8);
      const w = Math.max(1.3, e.size.x * (scaleBoss ? 1.8 : 1) + 0.4);
      e.holder.position.set(x + w / 2, 0, z);
      x += w;
      placed.push(e);
      entries.push(e);
      scene.add(e.holder);
    }
    for (const e of placed) {
      e.holder.position.x -= x / 2;
      e.holder.updateMatrixWorld(true);
      all.union(new THREE.Box3().setFromObject(e.holder));
    }
    z += scaleBoss ? 6 : 3.4;
  }
  frame(all, 0.5, 0);
  camera.position.y += 2.5;
  controls.update();
  document.getElementById('name').textContent = 'Все персонажи';
  document.getElementById('meta').textContent = `${entries.length} МОДЕЛЕЙ`;
  document.getElementById('blurb').textContent = 'Первый ряд — герой и жители, второй — враги, третий — боссы (в игровом масштабе ×1.8).';
}

function countTris(root) {
  let tris = 0; let meshes = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes += 1;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  return { tris: Math.round(tris), meshes };
}

function updateInfo(e) {
  const { tris, meshes } = countTris(e.model.root);
  document.getElementById('name').textContent = e.model.def.name;
  document.getElementById('meta').textContent = `${e.model.def.group.toUpperCase()} · ${tris} ТРЕУГ. · ${meshes} DRAW CALLS · КЛЮЧ: ${e.key}`;
  document.getElementById('blurb').textContent = e.model.def.blurb;
  for (const b of document.querySelectorAll('aside button.item')) b.classList.toggle('active', b.dataset.key === e.key);
}

function refresh() {
  if (lineup) showLineup(); else showSingle(current);
  for (const b of document.querySelectorAll('#anim-row button')) b.classList.toggle('on', b.dataset.anim === anim);
  document.getElementById('btn-spin').classList.toggle('on', spin);
  document.getElementById('btn-pixel').classList.toggle('on', pixel);
  document.getElementById('btn-lineup').classList.toggle('on', lineup);
  resize();
}

// Список слева.
const list = document.getElementById('list');
const byGroup = {};
for (const [key, def] of Object.entries(CHARACTERS)) (byGroup[def.group] ??= []).push([key, def]);
for (const group of ['Герой', 'Враги', 'Боссы', 'Жители']) {
  const h = document.createElement('h2');
  h.textContent = group.toUpperCase();
  list.appendChild(h);
  for (const [key, def] of byGroup[group] ?? []) {
    const b = document.createElement('button');
    b.className = 'item';
    b.dataset.key = key;
    b.textContent = def.name;
    b.onclick = () => { current = key; lineup = false; refresh(); };
    list.appendChild(b);
  }
}
for (const b of document.querySelectorAll('#anim-row button')) b.onclick = () => { anim = b.dataset.anim; refresh(); };
document.getElementById('btn-spin').onclick = () => { spin = !spin; refresh(); };
document.getElementById('btn-pixel').onclick = () => { pixel = !pixel; refresh(); };
document.getElementById('btn-lineup').onclick = () => { lineup = !lineup; refresh(); };
document.getElementById('btn-glb').onclick = () => exportGLB(lineup ? null : current);

// -----------------------------------------------------------------------------
// Экспорт .glb: модель собирается заново, без джиттера, с плоскими нормалями
// (в glTF нет флага flatShading — грани «гранятся» самими нормалями).
// -----------------------------------------------------------------------------
function exportGLB(key) {
  const keys = key ? [key] : Object.keys(CHARACTERS);
  const exporter = new GLTFExporter();
  for (const k of keys) {
    const model = buildCharacter(k, {});
    if (model.def.kind === 'hero') model.rig.weaponPivot.add(model.rig.swordArm);
    model.root.traverse((o) => {
      if (o.isMesh) {
        if (o.geometry.index) o.geometry = o.geometry.toNonIndexed();
        o.geometry.computeVertexNormals();
      }
    });
    exporter.parse(model.root, (glb) => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([glb], { type: 'model/gltf-binary' }));
      a.download = `${k}.glb`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, (err) => console.error(err), { binary: true });
  }
}

// -----------------------------------------------------------------------------
function resize() {
  const w = stage.clientWidth; const h = stage.clientHeight;
  const scale = pixel ? 0.42 : 1;
  renderer.setPixelRatio(1);
  renderer.setSize(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)), false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

const clock = new THREE.Clock();
function loop() {
  const delta = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;
  for (const e of entries) {
    animateEntry(e, delta, time, anim);
    if (spin && !lineup) e.holder.rotation.y += delta * 0.35;
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
refresh();
loop();
window.__gallery = {
  CHARACTERS, buildCharacter, countTris,
  show(key, yaw) { if (yaw !== undefined) params.set('yaw', String(yaw)); current = key; lineup = false; refresh(); },
};
