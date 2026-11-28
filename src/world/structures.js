// FILE: src/world/structures.js
// ПОСТРОЙКИ МИРА: станции крафта, алтари, очаг, схроны, зеркала резонанса,
// шесть достопримечательностей и «мебель» подземелий (порталы, колонны,
// факелы, трон, тайник, жаровни пентаграммы).
//
// Каждая постройка = 2-3 сливные геометрии Geo (вертексные цвета + слой
// свечения) + точечный свет. Коллайдеры остаются в World.js / Dungeon.js —
// модели вписаны в ИХ габариты, а билдеры достопримечательностей тянут
// random() в том же порядке и количестве, что прежний код (детерминизм мира).

import * as THREE from 'three';
import { Geo, mixHex } from './geo.js';

const PI = Math.PI;
const TAU = Math.PI * 2;

// Общие материалы построек — по одному набору на engine (PS1-джиттер уже внутри).
const MATERIALS = new WeakMap();
export function structureMaterials(engine) {
  let set = MATERIALS.get(engine);
  if (set) return set;
  set = {
    vc: new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true }),
    vcGlow: new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }),
    vcSide: new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
  };
  for (const key in set) {
    engine.applyPS1Effect?.(set[key]);
    set[key].userData.shared = true; // переживает dispose() временных групп (подземелья)
  }
  MATERIALS.set(engine, set);
  return set;
}

/** Group из слоёв { body: Geo, glow: Geo, side: Geo }. */
function assemble(engine, { body, glow, side }, name) {
  const M = structureMaterials(engine);
  const group = new THREE.Group();
  group.name = name;
  if (body && body.parts.length) group.add(new THREE.Mesh(body.build(), M.vc));
  if (side && side.parts.length) group.add(new THREE.Mesh(side.build(), M.vcSide));
  if (glow && glow.parts.length) group.add(new THREE.Mesh(glow.build(), M.vcGlow));
  return group;
}

function pointLight(group, hex, intensity, distance, y, x = 0, z = 0) {
  const light = new THREE.PointLight(hex, intensity, distance, 2);
  light.position.set(x, y, z);
  group.add(light);
  return light;
}

const P = {
  stone: 0x3c3244, stoneHi: 0x6a5a78, stoneDk: 0x221a2a, moss: 0x3e5a34,
  iron: 0x3a3236, ironHi: 0x6a6068, brass: 0x97793f, brassHi: 0xd0a860, rust: 0x6b3a22,
  wood: 0x4a3524, woodDk: 0x2a1c14, woodHi: 0x6e5038, cloth: 0x8a3a9a, clothHi: 0xc070d0,
  ember: 0xff7a3a, ember2: 0xffb46b, hot: 0xffd27a, bone: 0xd6c6a3, candle: 0xd8ccb0, flame: 0xffb46b,
  glassG: 0x8dffb0, glassV: 0xcfa6ff, glassB: 0x9ad2ff, pink: 0xff9ad2, red: 0xc21830, gold: 0xd8a75f,
};

const mossFn = (x, y, z, t, h) => (t < 0.35 && h > 0.78 ? P.moss : null);
const chipFn = (x, y, z, t, h) => (h > 0.9 ? P.stoneDk : null);

/** Свеча с пламенем (тело — в body, огонёк — в glow). */
function candle(body, glow, x, y, z, h = 0.18) {
  body.cyl(0.035, 0.04, h, 5, { pos: [x, y + h / 2, z], color: P.candle, noise: 0.05 });
  glow.cone(0.025, 0.07, 4, { pos: [x, y + h + 0.045, z], color: P.flame });
}

// ===========================================================================
// СТАНЦИИ И АЛТАРИ (World._place* — коллайдеры в World.js)
// ===========================================================================

/** Кузница Зеркал: наковальня на колоде + горн с углями (x +1.1, z +0.3). */
export function buildForge(engine) {
  const body = new Geo(301); const glow = new Geo(302);
  // Колода-пень и наковальня (бокс-коллайдер 1.5 x 1.25 x 0.62).
  body.cyl(0.36, 0.44, 0.62, 7, { pos: [0, 0.31, 0], color: [P.woodDk, P.woodHi], noise: 0.16, jitter: 0.015 });
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * TAU + 0.4;
    body.path([[Math.cos(a) * 0.3, 0.12, Math.sin(a) * 0.3], [Math.cos(a) * 0.55, 0.0, Math.sin(a) * 0.55]], 0.08, 0.03, 4, { color: P.woodDk });
  }
  const anvil = { color: [P.iron, P.ironHi], noise: 0.12 };
  body.box(0.42, 0.26, 0.34, { pos: [0, 0.75, 0], ...anvil });
  body.box(0.28, 0.12, 0.26, { pos: [0, 0.92, 0], ...anvil });
  body.box(0.92, 0.2, 0.38, { pos: [-0.04, 1.08, 0], ...anvil });
  body.cone(0.16, 0.44, 4, { pos: [0.62, 1.08, 0], rot: [0, 0, -PI / 2], scale: [1, 1, 0.8], ...anvil });
  body.box(0.12, 0.16, 0.3, { pos: [-0.56, 1.08, 0], ...anvil });
  // Молот и клещи на наковальне.
  body.box(0.07, 0.07, 0.5, { pos: [-0.2, 1.22, 0.06], rot: [0, 0.6, 0], color: P.woodHi });
  body.box(0.18, 0.11, 0.11, { pos: [-0.05, 1.23, -0.12], rot: [0, 0.6, 0], color: P.ironHi });
  body.box(0.03, 0.03, 0.55, { pos: [0.25, 1.2, 0.05], rot: [0, -0.4, 0.05], color: P.iron });
  body.box(0.03, 0.03, 0.55, { pos: [0.28, 1.2, 0.08], rot: [0, -0.3, -0.05], color: P.iron });
  // Остывающий зеркальный клинок на наковальне.
  glow.box(0.06, 0.012, 0.55, { pos: [0.1, 1.19, -0.08], rot: [0, 1.2, 0], color: 0xbfd8ff });
  // Горн: каменная чаша с углями + меха.
  const hx = 1.1; const hz = 0.3;
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * TAU;
    body.box(0.28, 0.5, 0.2, { pos: [hx + Math.cos(a) * 0.36, 0.25, hz + Math.sin(a) * 0.36], rot: [0, -a, 0], color: [P.stoneDk, P.stone], noise: 0.18, jitter: 0.02, colorFn: chipFn });
  }
  glow.dodeca(0.28, { pos: [hx, 0.42, hz], scale: [1.1, 0.4, 1.1], color: P.ember, noise: 0.25 });
  for (let i = 0; i < 6; i += 1) glow.ico(0.07, 0, { pos: [hx + Math.cos(i * 1.1) * 0.18, 0.52, hz + Math.sin(i * 1.1) * 0.18], color: i % 2 ? P.hot : P.ember2 });
  body.box(0.42, 0.14, 0.3, { pos: [hx + 0.62, 0.32, hz + 0.1], rot: [0, 0.3, 0.12], color: P.woodHi });
  body.box(0.42, 0.06, 0.32, { pos: [hx + 0.62, 0.42, hz + 0.1], rot: [0, 0.3, 0.3], color: 0x3a2418 });
  body.cone(0.06, 0.3, 4, { pos: [hx + 0.36, 0.34, hz + 0.02], rot: [0, 0.3, PI / 2], color: P.iron });
  // Стойка с осколками зеркал за наковальней.
  body.box(0.08, 1.4, 0.08, { pos: [-0.5, 0.7, -0.55], color: P.woodDk });
  body.box(0.08, 1.4, 0.08, { pos: [0.5, 0.7, -0.55], color: P.woodDk });
  body.box(1.08, 0.08, 0.08, { pos: [0, 1.36, -0.55], color: P.woodDk });
  for (let i = 0; i < 4; i += 1) {
    body.box(0.01, 0.4, 0.01, { pos: [-0.36 + i * 0.24, 1.18, -0.55], color: P.iron });
    glow.oct(0.12, { pos: [-0.36 + i * 0.24, 0.92, -0.55], scale: [0.6, 1.4, 0.2], color: mixHex(0x9fb8ff, 0xff9ad2, i / 3) });
  }
  const group = assemble(engine, { body, glow }, 'Forge');
  return group;
}

/** Алхимический стол: колбы, перегонный куб, книги, череп, свеча. */
export function buildAlchemy(engine) {
  const body = new Geo(311); const glow = new Geo(312);
  const wood = { color: [P.woodDk, P.woodHi], noise: 0.14 };
  body.box(1.7, 0.1, 0.9, { pos: [0, 0.86, 0], ...wood });
  body.box(1.78, 0.05, 0.98, { pos: [0, 0.8, 0], color: P.woodDk });
  for (const [x, z] of [[-0.75, -0.35], [0.75, -0.35], [-0.75, 0.35], [0.75, 0.35]]) {
    body.box(0.1, 0.8, 0.1, { pos: [x, 0.4, z], rot: [0, 0, x > 0 ? 0.03 : -0.04], ...wood });
  }
  body.box(1.5, 0.06, 0.06, { pos: [0, 0.22, 0.35], color: P.woodDk });
  // Перегонный куб: колба на треноге + змеевик + приёмник.
  body.cyl(0.02, 0.02, 0.22, 4, { pos: [-0.52, 1.02, 0.05], color: P.iron });
  body.torus(0.12, 0.015, 3, 8, TAU, { pos: [-0.52, 1.12, 0.05], rot: [PI / 2, 0, 0], color: P.iron });
  glow.sphere(0.15, 7, 5, { pos: [-0.52, 1.26, 0.05], color: P.glassG, noise: 0.1 });
  glow.cyl(0.035, 0.05, 0.22, 5, { pos: [-0.52, 1.47, 0.05], color: P.glassG });
  body.path([[-0.52, 1.56, 0.05], [-0.3, 1.6, 0.05], [-0.12, 1.42, 0.02], [-0.06, 1.1, 0.0]], 0.02, 0.018, 4, { color: P.brass });
  glow.cyl(0.07, 0.09, 0.2, 6, { pos: [-0.06, 1.01, 0.0], color: P.glassV, noise: 0.12 });
  // Ряд пузырьков разного цвета.
  const vials = [[0.18, -0.25, 0.1, 0xff6a8a], [0.3, -0.2, 0.16, P.glassB], [0.42, -0.28, 0.12, P.glassG], [0.55, -0.22, 0.2, P.glassV]];
  for (const [x, z, h, col] of vials) {
    glow.cyl(0.045, 0.055, h, 5, { pos: [x, 0.91 + h / 2, z], color: col, noise: 0.1 });
    body.cyl(0.02, 0.02, 0.04, 4, { pos: [x, 0.93 + h, z], color: P.woodHi });
  }
  // Стопка книг и раскрытый фолиант.
  body.box(0.34, 0.07, 0.26, { pos: [0.55, 0.95, 0.22], rot: [0, 0.2, 0], color: 0x5a1a2a });
  body.box(0.3, 0.06, 0.24, { pos: [0.56, 1.01, 0.22], rot: [0, -0.1, 0], color: 0x2a3a5a });
  body.box(0.32, 0.02, 0.24, { pos: [0.18, 0.92, 0.24], rot: [0, 0.15, 0], color: 0xd8ccb0 });
  // Череп-подставка со свечой.
  body.sphere(0.08, 6, 4, { pos: [0.78, 1.0, -0.1], scale: [1, 0.9, 1.15], color: P.bone });
  candle(body, glow, 0.78, 1.07, -0.1, 0.12);
  // Котёл под столом с зелёным варевом.
  body.sphere(0.26, 8, 5, { pos: [0.2, 0.26, 0.0], scale: [1, 0.85, 1], color: 0x1a1618, noise: 0.08 });
  glow.cyl(0.21, 0.21, 0.02, 8, { pos: [0.2, 0.44, 0.0], color: P.glassG });
  // Пучки трав под столешницей.
  for (let i = 0; i < 3; i += 1) body.cone(0.05, 0.22, 4, { pos: [-0.4 + i * 0.22, 0.66, 0.42], rot: [PI, 0, 0], color: 0x4a6a3a });
  return assemble(engine, { body, glow }, 'Alchemy table');
}

/** Часовой механизм: шестигранный постамент, циферблат, шестерни, маятник. */
export function buildClockwork(engine) {
  const body = new Geo(321); const glow = new Geo(322);
  body.cyl(0.55, 0.7, 0.9, 6, { pos: [0, 0.45, 0], color: [0x3a3028, 0x6a5440], noise: 0.14, jitter: 0.01 });
  body.cyl(0.62, 0.62, 0.08, 6, { pos: [0, 0.92, 0], color: P.brass });
  // Корпус-шкаф с циферблатом.
  body.box(0.7, 0.62, 0.36, { pos: [0, 1.25, 0], color: [0x3a2a1c, 0x5a4028], noise: 0.12 });
  body.cyl(0.36, 0.36, 0.06, 12, { pos: [0, 1.28, 0.2], rot: [PI / 2, 0, 0], color: P.brassHi });
  glow.cyl(0.3, 0.3, 0.02, 12, { pos: [0, 1.28, 0.235], rot: [PI / 2, 0, 0], color: 0xe8dcc0, noise: 0.03 });
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * TAU;
    body.box(0.025, i % 3 === 0 ? 0.07 : 0.04, 0.01, { pos: [Math.sin(a) * 0.25, 1.28 + Math.cos(a) * 0.25, 0.25], rot: [0, 0, -a], color: 0x2a1a14, noise: 0 });
  }
  body.box(0.03, 0.2, 0.015, { pos: [0.05, 1.36, 0.26], rot: [0, 0, -0.5], color: 0x1a0e0a, noise: 0 });
  glow.box(0.02, 0.26, 0.015, { pos: [-0.08, 1.24, 0.265], rot: [0, 0, 2.3], color: 0xff5a4a });
  // Шестерни по бокам.
  for (const sx of [-1, 1]) {
    const gear = new Geo(330 + sx);
    gear.torus(0.22, 0.04, 4, 12, TAU, { color: P.brass, noise: 0.12 });
    for (let i = 0; i < 10; i += 1) {
      const a = (i / 10) * TAU;
      gear.box(0.07, 0.07, 0.06, { pos: [Math.cos(a) * 0.27, Math.sin(a) * 0.27, 0], rot: [0, 0, a], color: P.brass });
    }
    for (let i = 0; i < 4; i += 1) gear.box(0.4, 0.03, 0.03, { rot: [0, 0, (i / 4) * PI], color: P.brassHi });
    body.merge(gear, { pos: [sx * 0.42, 1.18 + sx * 0.08, 0], rot: [0, PI / 2, 0] });
  }
  // Крыша-фронтон, гиря и маятник за стеклом.
  body.cone(0.48, 0.3, 4, { pos: [0, 1.71, 0], rot: [0, PI / 4, 0], scale: [1, 1, 0.55], color: 0x2a1c14 });
  body.sphere(0.06, 6, 4, { pos: [0, 1.92, 0], color: P.brassHi });
  body.segment([0, 1.0, 0.19], [0.05, 0.62, 0.22], 0.012, 0.012, 3, { color: P.brass });
  body.cyl(0.08, 0.08, 0.025, 8, { pos: [0.05, 0.6, 0.23], rot: [PI / 2, 0, 0], color: P.brassHi });
  const group = assemble(engine, { body, glow }, 'Clockwork');
  return group;
}

/** Алтарь Пустой Королевы: плита с червонцами, колонны-короны, парящее сердце. */
export function buildAltar(engine) {
  const body = new Geo(341); const glow = new Geo(342);
  const stone = { color: [0x2e2436, 0x5e4c6a], noise: 0.14, colorFn: mossFn };
  body.box(2.1, 0.16, 1.4, { pos: [0, 0.08, 0], ...stone, jitter: 0.01 });
  body.box(1.8, 0.4, 1.1, { pos: [0, 0.5, 0], ...stone });
  body.box(1.9, 0.08, 1.2, { pos: [0, 0.73, 0], color: 0x6a5a78, noise: 0.1 });
  // Резные червонцы на боках плиты.
  for (const sz of [-1, 1]) {
    for (let i = -1; i <= 1; i += 1) {
      glow.box(0.12, 0.12, 0.02, { pos: [i * 0.5, 0.5, sz * 0.56], rot: [0, 0, PI / 4], color: 0xc21850 });
    }
  }
  for (const sx of [-1, 1]) {
    body.box(0.42, 0.18, 0.42, { pos: [sx * 0.7, 0.82, 0], ...stone });
    body.cyl(0.14, 0.17, 0.95, 6, { pos: [sx * 0.7, 1.35, 0], ...stone });
    body.box(0.36, 0.14, 0.36, { pos: [sx * 0.7, 1.88, 0], ...stone });
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * TAU;
      body.cone(0.035, 0.16, 4, { pos: [sx * 0.7 + Math.cos(a) * 0.12, 2.02, Math.sin(a) * 0.12], color: P.gold });
    }
    // Цепь от колонны к плите.
    for (let k = 0; k < 5; k += 1) {
      body.torus(0.04, 0.012, 3, 6, TAU, { pos: [sx * (0.62 - k * 0.1), 1.6 - k * 0.15, 0.2], rot: [k % 2 ? PI / 2 : 0, 0, 0.5 * sx], color: P.iron });
    }
  }
  // Парящее сердце (отдельная группа — World вращает).
  const heart = new Geo(343);
  heart.sphere(0.14, 6, 4, { pos: [-0.1, 0.08, 0], color: P.pink });
  heart.sphere(0.14, 6, 4, { pos: [0.1, 0.08, 0], color: P.pink });
  heart.cone(0.21, 0.28, 4, { pos: [0, -0.09, 0], rot: [PI, PI / 4, 0], scale: [1.1, 1, 0.6], color: 0xff6aa8 });
  // Свечи и лепестки на плите.
  for (const [x, z, h] of [[-0.35, 0.3, 0.2], [-0.22, 0.38, 0.14], [0.3, 0.32, 0.18], [0.42, 0.22, 0.12]]) candle(body, glow, x, 0.77, z, h);
  for (let i = 0; i < 8; i += 1) body.box(0.06, 0.01, 0.05, { pos: [body.range(-0.6, 0.6), 0.775, body.range(-0.4, 0.4)], rot: [0, body.rand() * 3, 0], color: 0xa0102a, noise: 0 });
  const group = assemble(engine, { body, glow }, 'Altar');
  const heartMesh = new THREE.Mesh(heart.build(), structureMaterials(engine).vcGlow);
  heartMesh.position.y = 1.62;
  heartMesh.name = 'Altar heart';
  group.add(heartMesh);
  group.userData.spinner = heartMesh;
  return group;
}

/** Уютный очаг: камни, крест-накрест поленья, языки пламени, котелок на треноге. */
export function buildHaven(engine) {
  const body = new Geo(351); const glow = new Geo(352);
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * TAU;
    body.dodeca(0.13, { pos: [Math.cos(a) * 0.55, 0.07, Math.sin(a) * 0.55], scale: [1.2, 0.8, 1], color: [P.stoneDk, P.stoneHi], noise: 0.2, jitter: 0.02, colorFn: chipFn });
  }
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * PI;
    body.cyl(0.06, 0.07, 0.75, 5, { pos: [0, 0.12, 0], rot: [0, a, PI / 2 - 0.25], color: [P.woodDk, P.woodHi], noise: 0.15 });
  }
  glow.dodeca(0.2, { pos: [0, 0.1, 0], scale: [1.4, 0.5, 1.4], color: P.ember, noise: 0.2 });
  // Языки пламени — пучок вытянутых конусов.
  const flames = [[0, 0.42, 0, 0.14, P.ember2], [0.08, 0.3, 0.05, 0.1, P.ember], [-0.07, 0.32, -0.04, 0.1, P.hot], [0.02, 0.26, -0.09, 0.08, P.ember]];
  for (const [x, h, z, r, col] of flames) glow.cone(r, h, 4, { pos: [x, 0.16 + h / 2, z], rot: [0, x * 9, 0], color: col });
  // Тренога с котелком.
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * TAU + 0.3;
    body.segment([Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62], [0, 1.15, 0], 0.025, 0.02, 4, { color: P.woodDk });
  }
  body.segment([0, 1.12, 0], [0, 0.82, 0], 0.008, 0.008, 3, { color: P.iron });
  body.sphere(0.17, 7, 4, { pos: [0, 0.7, 0], scale: [1, 0.8, 1], color: 0x1a1618 });
  glow.cyl(0.13, 0.13, 0.01, 7, { pos: [0, 0.8, 0], color: 0xffb46b });
  // Скатка-лежанка рядом.
  body.cyl(0.13, 0.13, 0.8, 6, { pos: [0.95, 0.13, 0.35], rot: [0, 0.6, PI / 2], color: 0x5a3a5a, noise: 0.12 });
  body.box(0.04, 0.27, 0.03, { pos: [0.95, 0.13, 0.35], rot: [0, 0.6, 0], color: 0x2a1a14 });
  const group = assemble(engine, { body, glow }, 'Haven');
  return group;
}

/** Схрон-ларец достопримечательности: окован, с самоцветом цвета биома. */
export function buildLandmarkChest(engine, trimHex = 0x86ffa4, gemHex = 0x9fd8ff) {
  const body = new Geo(361); const glow = new Geo(362);
  const wood = { color: [P.woodDk, P.woodHi], noise: 0.15 };
  body.box(0.9, 0.48, 0.6, { pos: [0, 0.34, 0], ...wood });
  body.cyl(0.32, 0.32, 0.92, 7, { pos: [0, 0.58, 0], rot: [0, 0, PI / 2], scale: [1, 1, 0.94], thetaStart: 0, thetaLength: PI, ...wood });
  for (const x of [-0.36, 0, 0.36]) {
    body.box(0.06, 0.5, 0.64, { pos: [x, 0.34, 0], color: P.iron });
    body.torus(0.31, 0.03, 3, 8, PI, { pos: [x, 0.58, 0], rot: [0, PI / 2, 0], color: P.iron });
  }
  body.box(0.2, 0.22, 0.06, { pos: [0, 0.56, 0.31], color: P.gold });
  glow.oct(0.08, { pos: [0, 0.62, 0.35], color: gemHex });
  glow.box(0.94, 0.04, 0.02, { pos: [0, 0.12, 0.305], color: trimHex });
  // Ножки-лапы.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.sphere(0.06, 5, 3, { pos: [sx * 0.4, 0.08, sz * 0.25], color: P.iron });
  return assemble(engine, { body, glow }, 'Landmark chest');
}

/** Колонна зеркала резонанса (голова с пластиной строится в World.js). */
export function buildPuzzleColumn(engine, tint = 0x9fb8ff) {
  const body = new Geo(371); const glow = new Geo(372);
  const stone = { color: [0x2e2636, 0x5a4a66], noise: 0.14, colorFn: mossFn };
  body.box(0.75, 0.18, 0.75, { pos: [0, 0.09, 0], ...stone, jitter: 0.01 });
  body.cyl(0.24, 0.28, 0.96, 6, { pos: [0, 0.66, 0], ...stone });
  body.box(0.62, 0.14, 0.62, { pos: [0, 1.18, 0], ...stone });
  body.cyl(0.08, 0.1, 0.2, 6, { pos: [0, 1.32, 0], color: P.brass });
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * TAU + PI / 4;
    glow.box(0.04, 0.4, 0.02, { pos: [Math.sin(a) * 0.255, 0.66, Math.cos(a) * 0.255], rot: [0, a, 0], color: tint });
  }
  return assemble(engine, { body, glow }, 'Puzzle column');
}

/** Рама головы зеркала резонанса — кладётся в head рядом с пластиной. */
export function buildPuzzleFrame(engine) {
  const body = new Geo(373);
  const gild = { color: [0x6a5030, 0xc9a25a], noise: 0.1 };
  body.box(1.08, 0.08, 0.1, { pos: [0, 0.56, 0.12], ...gild });
  body.box(1.08, 0.08, 0.1, { pos: [0, -0.56, 0.12], ...gild });
  body.box(0.08, 1.2, 0.1, { pos: [0.52, 0, 0.12], ...gild });
  body.box(0.08, 1.2, 0.1, { pos: [-0.52, 0, 0.12], ...gild });
  body.cone(0.12, 0.2, 4, { pos: [0, 0.7, 0.12], color: 0xc9a25a });
  body.box(0.3, 0.14, 0.14, { pos: [0, -0.4, -0.04], color: P.iron });
  body.box(0.12, 0.12, 0.3, { pos: [0, 0, 0.0], color: P.iron });
  return assemble(engine, { body }, 'Puzzle frame');
}

// ===========================================================================
// ДОСТОПРИМЕЧАТЕЛЬНОСТИ (World._b*). rand — this.random мира, addBox(x, y, z,
// w, h, d) — коллайдер в ЛОКАЛЬНЫХ координатах постройки.
// ===========================================================================

/** Приют Зонтиков: пять гигантских рваных зонтов вокруг ковра. */
export function buildUmbrellaShelter(engine, rand, addBox) {
  const body = new Geo(401); const side = new Geo(402); const glow = new Geo(403);
  const cloths = [0x8a3a9a, 0x5a2a7a, 0xa03a6a, 0x3a2a6a, 0x7a2a4a];
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2 + 0.4;
    const h = 2.2 + rand() * 1.6;
    const tilt = (rand() - 0.5) * 0.3;
    const r = 1.0 + rand() * 0.5;
    const x = Math.cos(a) * 2.2; const z = Math.sin(a) * 2.2;
    const topX = x + Math.sin(-tilt) * h; // наклон ствола как прежний rotation.z
    body.segment([x, 0, z], [topX, h, z], 0.09, 0.06, 5, { color: [0x2a2234, 0x5a4a6a], noise: 0.12 });
    body.torus(0.18, 0.04, 4, 8, PI, { pos: [x + 0.18, 0.35, z], rot: [0, 0, PI], color: 0x5a4a6a });
    // Купол: рёбра-спицы + рваная ткань (двусторонняя).
    const ribs = 8;
    side.cone(r, 0.55, ribs, { pos: [topX, h + 0.2, z], open: true, color: [mixHex(cloths[i], 0x000000, 0.4), cloths[i]], noise: 0.18, jitter: 0.03 });
    for (let k = 0; k < ribs; k += 1) {
      const ra = (k / ribs) * TAU;
      body.segment([topX, h + 0.46, z], [topX + Math.cos(ra) * r * 1.02, h - 0.1, z + Math.sin(ra) * r * 1.02], 0.018, 0.012, 3, { color: 0x2a2234 });
      if ((k + i) % 3 === 0) side.box(0.18, 0.28, 0.01, { pos: [topX + Math.cos(ra + 0.3) * r * 0.95, h - 0.2, z + Math.sin(ra + 0.3) * r * 0.95], rot: [0, -ra, 0.2], color: cloths[i] });
    }
    body.sphere(0.06, 5, 3, { pos: [topX, h + 0.5, z], color: P.gold });
    // Фонарик под зонтом.
    body.segment([topX, h, z], [topX, h - 0.5, z], 0.008, 0.008, 3, { color: P.iron });
    glow.box(0.12, 0.16, 0.12, { pos: [topX, h - 0.6, z], color: P.hot });
    addBox?.(x, h / 2, z, 0.24, h, 0.24);
  }
  // Лоскутный ковёр и подушки.
  body.cyl(1.9, 1.9, 0.08, 10, { pos: [0, 0.04, 0], color: [0x2a2034, 0x4a3458], noise: 0.25, colorFn: (x, y, z, t, hh) => (hh > 0.7 ? 0x6a2a5a : null) });
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * TAU + 0.8;
    body.box(0.5, 0.18, 0.4, { pos: [Math.cos(a) * 1.1, 0.17, Math.sin(a) * 1.1], rot: [0, a, 0], color: cloths[i], noise: 0.12, jitter: 0.02 });
  }
  // Чайный столик Безумного чаепития.
  body.cyl(0.4, 0.4, 0.05, 8, { pos: [0, 0.45, 0], color: P.woodHi });
  body.cyl(0.05, 0.08, 0.4, 5, { pos: [0, 0.22, 0], color: P.woodDk });
  body.cyl(0.08, 0.06, 0.1, 6, { pos: [0.12, 0.53, 0.05], color: 0xe8e0d0 });
  body.cyl(0.06, 0.05, 0.08, 6, { pos: [-0.15, 0.52, -0.1], color: 0xe8e0d0 });
  candle(body, glow, -0.05, 0.475, 0.18, 0.14);
  const group = assemble(engine, { body, side, glow }, 'Umbrella shelter');
  return group;
}

/** Кремниевая Матка: гигантский гранёный кристалл на корнях-друзах. */
export function buildMotherSilicon(engine, rand, addBox) {
  const body = new Geo(411); const glow = new Geo(412);
  const crystal = { color: [0x4a7aa8, 0xbfe6ff], noise: 0.12 };
  body.oct(2.6, { pos: [0, 3.4, 0], scale: [1, 1.18, 1], ...crystal, jitter: 0.08 });
  addBox?.(0, 2.9, 0, 4.8, 5.8, 4.8);
  // Внутреннее «сердце» сквозь грани — светящееся ядро в трещинах.
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * TAU;
    glow.box(0.06, 1.6, 0.06, { pos: [Math.cos(a) * 1.2, 3.4, Math.sin(a) * 1.2], rot: [Math.sin(a) * 0.4, 0, Math.cos(a) * 0.4], color: 0xd8f4ff });
  }
  // Корни-призмы у основания.
  for (let i = 0; i < 9; i += 1) {
    const a = (i / 9) * TAU + 0.2;
    const r = 1.8 + (i % 3) * 0.4;
    const h = 0.8 + (i % 4) * 0.35;
    body.cyl(0.18, 0.24, h, 6, { pos: [Math.cos(a) * r, h / 2 - 0.1, Math.sin(a) * r], rot: [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5], ...crystal });
    body.cone(0.18, 0.3, 6, { pos: [Math.cos(a) * (r + Math.cos(a) * 0.01), h, Math.sin(a) * r], rot: [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5], color: 0xe8f6ff });
  }
  body.dodeca(2.2, { pos: [0, 0.1, 0], scale: [1.3, 0.22, 1.3], color: [0x1c2230, 0x3a4658], noise: 0.2, jitter: 0.1 });
  // Дети-спутники (прежние 5 парящих октаэдров; rand() в том же порядке).
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    const size = 0.5 + rand() * 0.4;
    const y = 0.8 + rand() * 0.8;
    glow.oct(size, { pos: [Math.cos(a) * 3.2, y, Math.sin(a) * 3.2], scale: [0.7, 1.3, 0.7], color: i % 2 ? 0xd8f4ff : 0x9ad2ff });
  }
  const group = assemble(engine, { body, glow }, 'Mother Silicon');
  return group;
}

/** Избушка на Пьедестале: моховой пень-пьедестал, курьи ноги, кривая крыша. */
export function buildWitchHut(engine, rand, addBox) {
  const body = new Geo(421); const glow = new Geo(422);
  // Пьедестал — замшелый пень с корнями.
  body.cyl(1.3, 1.7, 1.6, 8, { pos: [0, 0.8, 0], color: [0x1e3018, 0x3e5a34], noise: 0.2, jitter: 0.04 });
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * TAU;
    body.path([[Math.cos(a) * 1.4, 0.5, Math.sin(a) * 1.4], [Math.cos(a) * 1.9, 0.15, Math.sin(a) * 1.9], [Math.cos(a + 0.2) * 2.3, -0.05, Math.sin(a + 0.2) * 2.3]], 0.22, 0.06, 5, { color: 0x24301c, noise: 0.2 });
  }
  addBox?.(0, 0.8, 0, 2.5, 1.6, 2.5);
  addBox?.(0, 2.45, 0, 2.4, 1.7, 2.0);
  // Курьи ноги, подпирающие избу.
  for (const [x, z, rz] of [[-0.8, 0.6, 0.35], [0.8, -0.5, -0.3]]) {
    body.path([[x * 1.25, 0.9, z], [x * 1.4, 1.25, z], [x * 1.05, 1.6, z]], 0.09, 0.07, 5, { color: 0xb08a5a });
    for (let t = 0; t < 3; t += 1) body.cone(0.04, 0.22, 3, { pos: [x * 1.25 + (t - 1) * 0.1, 0.9, z + 0.1], rot: [1.2, 0, rz], color: 0x2a1a10 });
  }
  // Сама изба — бревенчатый сруб.
  for (let r = 0; r < 6; r += 1) {
    const y = 1.7 + r * 0.29;
    body.cyl(0.15, 0.15, 2.6, 6, { pos: [0, y, 1.0], rot: [0, 0, PI / 2], color: [0x24180e, 0x4a3420], noise: 0.18 });
    body.cyl(0.15, 0.15, 2.6, 6, { pos: [0, y, -1.0], rot: [0, 0, PI / 2], color: [0x24180e, 0x4a3420], noise: 0.18 });
    body.cyl(0.15, 0.15, 2.2, 6, { pos: [1.2, y + 0.14, 0], rot: [PI / 2, 0, 0], color: [0x24180e, 0x4a3420], noise: 0.18 });
    body.cyl(0.15, 0.15, 2.2, 6, { pos: [-1.2, y + 0.14, 0], rot: [PI / 2, 0, 0], color: [0x24180e, 0x4a3420], noise: 0.18 });
  }
  body.box(2.3, 1.6, 1.9, { pos: [0, 2.45, 0], color: 0x1a120c });
  // Крыша — кривой мшистый шатёр с заплатами.
  body.cone(2.1, 1.5, 4, { pos: [0, 4.0, 0], rot: [0.08, PI / 4, -0.1], color: [0x2a4022, 0x4e6e3a], noise: 0.2, jitter: 0.06 });
  body.box(0.32, 0.9, 0.32, { pos: [0.6, 4.3, -0.4], rot: [0, 0, -0.2], color: 0x3a2a24, jitter: 0.02 });
  // Окно, дверь, связки трав, черепа на кольях.
  glow.box(0.42, 0.42, 0.04, { pos: [0.6, 2.4, 1.17], color: 0xaaff8a });
  body.box(0.5, 0.06, 0.06, { pos: [0.6, 2.4, 1.2], color: 0x1a120c });
  body.box(0.06, 0.5, 0.06, { pos: [0.6, 2.4, 1.2], color: 0x1a120c });
  body.box(0.6, 1.0, 0.06, { pos: [-0.55, 2.2, 1.17], color: 0x2a1a10 });
  for (let i = 0; i < 4; i += 1) body.cone(0.06, 0.28, 4, { pos: [-0.9 + i * 0.6, 3.05, 1.22], rot: [PI, 0, 0], color: i % 2 ? 0x6a8a3a : 0x8a6a3a });
  for (const [x, z] of [[1.9, 1.3], [-2.0, 0.9], [1.4, -1.9]]) {
    body.segment([x, 0, z], [x, 1.4, z], 0.04, 0.03, 4, { color: P.woodDk });
    body.sphere(0.13, 6, 4, { pos: [x, 1.5, z], scale: [1, 0.9, 1.1], color: P.bone });
    glow.box(0.04, 0.04, 0.02, { pos: [x - 0.045, 1.52, z + 0.13], color: 0xaaff8a });
    glow.box(0.04, 0.04, 0.02, { pos: [x + 0.045, 1.52, z + 0.13], color: 0xaaff8a });
  }
  const group = assemble(engine, { body, glow }, 'Witch hut');
  return group;
}

/** Угольный Форт: зубчатые стены, башни с тлеющими бойницами, жаровня. */
export function buildEmberFort(engine, rand, addBox) {
  const body = new Geo(431); const glow = new Geo(432);
  const stone = { color: [0x181214, 0x3e3236], noise: 0.18, jitter: 0.015, colorFn: (x, y, z, t, h) => (t > 0.85 && h > 0.6 ? 0x6a5e64 : null) };
  // Стены — блоки кладки + зубцы.
  const wall = (cx, cz, w, d, h) => {
    body.box(w, h, d, { pos: [cx, h / 2, cz], ...stone });
    const along = w > d;
    const n = Math.floor((along ? w : d) / 0.5);
    for (let i = 0; i < n; i += 2) {
      const o = -((along ? w : d) / 2) + 0.25 + i * 0.5;
      body.box(along ? 0.36 : d + 0.04, 0.3, along ? d + 0.04 : 0.36, { pos: [cx + (along ? o : 0), h + 0.15, cz + (along ? 0 : o)], ...stone });
    }
  };
  wall(0, 0, 4.4, 0.5, 1.4);
  wall(-2.0, -1.3, 0.5, 3.4, 1.2);
  // Башни.
  const tower = (x, z, s, h) => {
    body.box(s, h, s, { pos: [x, h / 2, z], ...stone });
    body.box(s + 0.2, 0.2, s + 0.2, { pos: [x, h + 0.1, z], ...stone });
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) body.box(0.22, 0.3, 0.22, { pos: [x + dx * s * 0.45, h + 0.35, z + dz * s * 0.45], ...stone });
  };
  tower(1.7, -1.6, 1.1, 3.4);
  tower(-1.9, 1.0, 0.8, 2.2);
  addBox?.(0, 0.7, 0, 4.4, 1.4, 0.5);
  addBox?.(-2.0, 0.6, -1.3, 0.5, 1.2, 3.4);
  addBox?.(1.7, 1.7, -1.6, 1.1, 3.4, 1.1);
  addBox?.(-1.9, 1.1, 1.0, 0.8, 2.2, 0.8);
  // Тлеющие бойницы (прежние 6 окон; rand() в том же порядке).
  for (let i = 0; i < 6; i += 1) {
    const x = 1.7 + (rand() - 0.5) * 0.8;
    const y = 0.6 + rand() * 2.6;
    glow.box(0.12, 0.22, 0.05, { pos: [x, y, -1.03], color: i % 2 ? P.ember : P.ember2 });
  }
  // Ворота в стене + решётка, знамя, жаровня.
  body.box(1.0, 1.1, 0.56, { pos: [0.6, 0.55, 0], color: 0x0a0608 });
  for (let i = 0; i < 4; i += 1) body.box(0.05, 1.1, 0.05, { pos: [0.2 + i * 0.26, 0.55, 0.3], color: P.iron });
  body.segment([1.7, 3.6, -1.6], [1.7, 4.8, -1.6], 0.03, 0.03, 4, { color: P.woodDk });
  body.box(0.02, 0.6, 0.5, { pos: [1.7, 4.4, -1.35], color: 0x5a1a1a, noise: 0.15 });
  body.cyl(0.32, 0.2, 0.25, 6, { pos: [0, 0.48, 0.45], color: P.iron });
  body.cyl(0.05, 0.08, 0.36, 5, { pos: [0, 0.18, 0.45], color: P.iron });
  glow.dodeca(0.24, { pos: [0, 0.62, 0.45], scale: [1, 0.6, 1], color: P.ember });
  glow.cone(0.16, 0.4, 4, { pos: [0, 0.85, 0.45], color: P.ember2 });
  // Обвалившиеся глыбы.
  for (let i = 0; i < 5; i += 1) body.dodeca(0.22, { pos: [-1.0 + i * 0.6, 0.12, 0.9 + (i % 2) * 0.3], ...stone });
  const group = assemble(engine, { body, glow }, 'Ember fort');
  return group;
}

/** Плачущая Ротонда: колонны, полуарка, купель слёз с каплями. */
export function buildWeepingRotunda(engine, rand, addBox) {
  const body = new Geo(441); const glow = new Geo(442);
  const stone = { color: [0x24342e, 0x5a7a6a], noise: 0.14, colorFn: mossFn };
  body.cyl(3.2, 3.4, 0.2, 14, { pos: [0, 0.1, 0], ...stone, jitter: 0.02 });
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * Math.PI * 2;
    const x = Math.cos(a) * 2.6; const z = Math.sin(a) * 2.6;
    body.box(0.6, 0.2, 0.6, { pos: [x, 0.3, z], ...stone });
    body.cyl(0.22, 0.28, 2.4, 8, { pos: [x, 1.6, z], ...stone, jitter: 0.01 });
    body.box(0.58, 0.2, 0.58, { pos: [x, 2.9, z], ...stone });
    // Слеза, стекающая по колонне.
    glow.box(0.03, 0.9, 0.06, { pos: [x * 0.91, 1.9, z * 0.91], rot: [0, -a, 0], color: 0x9affd8 });
    addBox?.(x, 1.4, z, 0.55, 2.8, 0.55);
  }
  // Кольцевой архитрав по верху колонн.
  body.torus(2.6, 0.18, 4, 21, TAU, { pos: [0, 3.05, 0], rot: [PI / 2, 0, 0], ...stone });
  // Полуарка (как прежде) с венцом.
  body.torus(2.6, 0.24, 6, 18, PI, { pos: [0, 2.8, 0], ...stone });
  body.oct(0.3, { pos: [0, 5.55, 0], scale: [0.7, 1.3, 0.7], color: 0x9affd8 });
  // Купель: чаша на ножке + плачущий лик + поток слёз.
  body.cyl(0.28, 0.4, 0.6, 8, { pos: [0, 0.4, 0], ...stone });
  body.cyl(0.62, 0.36, 0.3, 10, { pos: [0, 0.85, 0], ...stone });
  glow.cyl(0.56, 0.56, 0.02, 10, { pos: [0, 0.98, 0], color: 0x7affe0 });
  body.sphere(0.2, 6, 4, { pos: [0, 1.25, 0], scale: [0.9, 1.15, 0.9], color: 0x6a8a7a });
  for (const sx of [-1, 1]) glow.box(0.025, 0.24, 0.025, { pos: [sx * 0.07, 1.12, 0.17], color: 0x9affd8 });
  addBox?.(0, 0.5, 0, 0.85, 1.0, 0.85);
  for (let i = 0; i < 6; i += 1) glow.oct(0.05, { pos: [Math.cos(i) * 0.4, 1.4 + i * 0.12, Math.sin(i) * 0.4], scale: [0.6, 1.3, 0.6], color: 0x9affd8 });
  const group = assemble(engine, { body, glow }, 'Weeping rotunda');
  return group;
}

/** Двор Сломанных Курантов: вкопанные циферблаты, разбитый корпус часов. */
export function buildClockCourt(engine, rand, addBox) {
  const body = new Geo(451); const glow = new Geo(452);
  const brass = { color: [0x5a4224, 0xb08a4a], noise: 0.14, colorFn: (x, y, z, t, h) => (h > 0.85 ? 0x4f7a66 : null) };
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    const x = Math.cos(a) * 2.4; const y = 0.4 + (i % 2) * 0.8; const z = Math.sin(a) * 2.4;
    const tilt = Math.PI / 2 + (rand() - 0.5) * 0.7; // прежний dial.rotation.x
    const handRot = rand() * Math.PI;
    const dial = new Geo(460 + i); const dglow = new Geo(470 + i);
    dial.cyl(0.95, 0.95, 0.16, 14, { ...brass });
    dial.torus(0.9, 0.07, 4, 16, TAU, { rot: [PI / 2, 0, 0], pos: [0, 0.09, 0], color: 0xd0a860 });
    dglow.cyl(0.8, 0.8, 0.02, 14, { pos: [0, 0.085, 0], color: 0xe8dcc0, noise: 0.04 });
    for (let k = 0; k < 12; k += 1) {
      const ka = (k / 12) * TAU;
      dial.box(0.05, 0.02, k % 3 === 0 ? 0.16 : 0.09, { pos: [Math.cos(ka) * 0.66, 0.1, Math.sin(ka) * 0.66], rot: [0, -ka, 0], color: 0x2a1a10, noise: 0 });
    }
    dglow.box(0.06, 0.03, 0.7, { pos: [Math.sin(handRot) * 0.3, 0.11, Math.cos(handRot) * 0.3], rot: [0, handRot, 0], color: 0xffd27a });
    dial.box(0.05, 0.03, 0.42, { pos: [Math.sin(handRot + 2) * 0.18, 0.11, Math.cos(handRot + 2) * 0.18], rot: [0, handRot + 2, 0], color: 0x1a0e08 });
    body.merge(dial, { pos: [x, y, z], rot: [tilt - PI / 2, a, 0] });
    glow.merge(dglow, { pos: [x, y, z], rot: [tilt - PI / 2, a, 0] });
    addBox?.(x, 0.35 + (i % 2) * 0.4, z, 1.5, 0.9, 1.5);
  }
  // Разбитый корпус курантов: накренившийся шкаф, вывалившиеся шестерни, гиря.
  body.box(1.6, 1.1, 1.6, { pos: [0, 0.55, 0], rot: [0, 0, 0.28], color: [0x2a1c14, 0x5a4028], noise: 0.16, jitter: 0.02 });
  body.box(1.0, 1.4, 0.9, { pos: [0.2, 1.6, 0], rot: [0.1, 0.2, 0.36], color: [0x2a1c14, 0x5a4028], noise: 0.16, jitter: 0.02 });
  body.cone(0.85, 0.6, 4, { pos: [0.55, 2.55, 0.05], rot: [0.1, PI / 4 + 0.2, 0.4], color: 0x2a1c14 });
  glow.cyl(0.32, 0.32, 0.03, 12, { pos: [0.3, 1.7, 0.47], rot: [PI / 2 - 0.1, 0, 0.36], color: 0xffd27a });
  for (let i = 0; i < 5; i += 1) {
    const s = 0.18 + (i % 3) * 0.1;
    body.cyl(s, s, 0.06, 10, { pos: [-1.0 + i * 0.4, 0.04, 1.1 - (i % 2) * 0.4], color: 0xb08a4a });
  }
  body.cyl(0.14, 0.14, 0.4, 6, { pos: [-0.9, 0.2, -0.9], color: P.brassHi });
  body.segment([-0.9, 0.4, -0.9], [-0.2, 1.4, -0.2], 0.015, 0.015, 3, { color: P.brass });
  addBox?.(0, 0.55, 0, 1.7, 1.1, 1.7);
  const group = assemble(engine, { body, glow }, 'Clock court');
  return group;
}

// ===========================================================================
// ПОДЗЕМЕЛЬЯ (Dungeon.js): портал, колонна, факел, трон, тайник, рычаг
// ===========================================================================

/** Портал-врата: каменная стрельчатая арка с рунами, ступени, жаровни. */
export function buildDungeonPortal(engine, def) {
  const body = new Geo(501 + def.id); const glow = new Geo(511 + def.id);
  const stone = { color: [mixHex(def.floor, 0x000000, 0.2), mixHex(def.wall, 0xffffff, 0.22)], noise: 0.16, jitter: 0.015 };
  body.box(3.0, 0.2, 1.4, { pos: [0, 0.1, 0], ...stone });
  body.box(2.6, 0.2, 1.1, { pos: [0, 0.3, 0], ...stone });
  for (const sx of [-1, 1]) {
    body.box(0.5, 2.6, 0.6, { pos: [sx * 1.25, 1.6, 0], ...stone });
    body.box(0.62, 0.2, 0.7, { pos: [sx * 1.25, 0.5, 0], ...stone });
    body.path([[sx * 1.25, 2.9, 0], [sx * 1.1, 3.4, 0], [sx * 0.6, 3.85, 0], [0, 4.05, 0]], 0.26, 0.2, 5, stone);
    // Руны по косякам.
    for (let k = 0; k < 4; k += 1) glow.box(0.12, 0.12, 0.02, { pos: [sx * 1.25, 1.0 + k * 0.5, 0.31], rot: [0, 0, PI / 4], color: def.trim });
    // Жаровни у врат.
    body.cyl(0.05, 0.08, 0.7, 5, { pos: [sx * 1.85, 0.55, 0.45], color: 0x2a2228 });
    body.cyl(0.24, 0.12, 0.18, 6, { pos: [sx * 1.85, 0.95, 0.45], color: 0x2a2228 });
    glow.cone(0.13, 0.36, 4, { pos: [sx * 1.85, 1.2, 0.45], color: def.trim });
  }
  glow.oct(0.18, { pos: [0, 4.25, 0], scale: [0.8, 1.4, 0.8], color: def.trim });
  return assemble(engine, { body, glow }, 'Dungeon portal');
}

/** Колонна подземелья ЕДИНИЧНОЙ высоты (масштаб ×H): база, ствол, капитель, кольца-руны. */
export function buildDungeonPillar(engine, def) {
  const body = new Geo(521 + def.id); const glow = new Geo(531 + def.id);
  const stone = { color: [mixHex(def.wall, 0x000000, 0.25), mixHex(def.wall, 0xffffff, 0.3)], noise: 0.14 };
  body.box(1.0, 0.08, 1.0, { pos: [0, 0.04, 0], ...stone });
  body.cyl(0.4, 0.46, 0.06, 8, { pos: [0, 0.11, 0], ...stone });
  body.cyl(0.32, 0.36, 0.76, 8, { pos: [0, 0.52, 0], ...stone, jitter: 0.004 });
  body.cyl(0.46, 0.36, 0.06, 8, { pos: [0, 0.92, 0], ...stone });
  body.box(1.0, 0.06, 1.0, { pos: [0, 0.97, 0], ...stone });
  for (const y of [0.3, 0.72]) glow.torus(0.345, 0.02, 3, 12, TAU, { pos: [0, y, 0], rot: [PI / 2, 0, 0], scale: [1, 1, 0.4], color: def.trim });
  return assemble(engine, { body, glow }, 'Dungeon pillar');
}

/** Настенный факел-жаровня: кронштейн, чаша, язык пламени цвета подземелья. */
export function buildDungeonTorch(engine, def) {
  const body = new Geo(541 + def.id); const glow = new Geo(551 + def.id);
  body.cyl(0.05, 0.08, 1.4, 5, { pos: [0, 0.7, 0], color: [0x1a1418, 0x4a3e48] });
  body.cyl(0.18, 0.2, 0.06, 6, { pos: [0, 0.03, 0], color: 0x2a2228 });
  body.cyl(0.2, 0.1, 0.18, 6, { pos: [0, 1.48, 0], color: 0x3a3036 });
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * TAU;
    body.cone(0.03, 0.16, 3, { pos: [Math.cos(a) * 0.19, 1.6, Math.sin(a) * 0.19], color: 0x3a3036 });
  }
  glow.cone(0.12, 0.38, 4, { pos: [0, 1.74, 0], color: def.trim });
  glow.cone(0.07, 0.22, 4, { pos: [0.03, 1.68, 0.02], rot: [0, 0.7, 0], color: 0xffffff });
  return assemble(engine, { body, glow }, 'Dungeon torch');
}

/** Трон босса: ступени + высокая резная спинка с короной (вписан в 6 x 4). */
export function buildDungeonThrone(engine, def) {
  const body = new Geo(561 + def.id); const glow = new Geo(571 + def.id);
  const stone = { color: [mixHex(def.wall, 0x000000, 0.2), mixHex(def.wall, 0xffffff, 0.25)], noise: 0.14, jitter: 0.01 };
  const trim = { color: [mixHex(def.trim, 0x000000, 0.45), def.trim], noise: 0.1 };
  body.box(6, 0.3, 4, { pos: [0, 0.15, 0], ...stone });
  body.box(4.6, 0.3, 3.2, { pos: [0, 0.45, -0.2], ...stone });
  body.box(6.1, 0.06, 4.1, { pos: [0, 0.31, 0], ...trim });
  // Сиденье и подлокотники.
  body.box(1.8, 0.5, 1.2, { pos: [0, 0.85, -1.3], ...stone });
  for (const sx of [-1, 1]) body.box(0.3, 0.7, 1.2, { pos: [sx * 1.0, 1.15, -1.3], ...stone });
  // Спинка-шпиль (за коллайдером 4 x 4 x 0.8 на z = -2.4).
  body.box(2.6, 3.6, 0.6, { pos: [0, 2.6, -2.4], ...stone });
  body.extrude([[-1.3, 0], [1.3, 0], [0, 1.6]], 0.6, { pos: [0, 4.4, -2.4], ...stone });
  for (const sx of [-1, 1]) {
    body.box(0.5, 4.6, 0.7, { pos: [sx * 1.5, 2.3, -2.4], ...stone });
    body.cone(0.3, 1.0, 4, { pos: [sx * 1.5, 5.1, -2.4], rot: [0, PI / 4, 0], ...stone });
    glow.box(0.08, 3.4, 0.04, { pos: [sx * 1.5, 2.4, -2.03], color: def.trim });
  }
  glow.torus(0.55, 0.06, 4, 14, TAU, { pos: [0, 3.6, -2.08], color: def.trim });
  glow.oct(0.25, { pos: [0, 3.6, -2.05], scale: [0.8, 1.2, 0.4], color: def.trim });
  // Ковёр-дорожка от трона.
  body.box(1.6, 0.02, 5, { pos: [0, 0.61, 1.6], color: mixHex(def.trim, 0x200010, 0.6), noise: 0.1 });
  return assemble(engine, { body, glow }, 'Dungeon throne');
}

/** Тайник подземелья: окованный ларец (центр опоры в 0). */
export function buildSecretChest(engine, def) {
  return buildLandmarkChest(engine, def.trim, def.light);
}

/** Рычаг: консоль + ручка отдельной группой (Dungeon поворачивает её). */
export function buildLever(engine, def) {
  const body = new Geo(581); const glow = new Geo(582);
  body.box(0.5, 0.9, 0.28, { color: [mixHex(def.wall, 0x000000, 0.3), mixHex(def.wall, 0xffffff, 0.2)], noise: 0.14 });
  body.box(0.3, 0.12, 0.34, { pos: [0, 0.3, 0], color: 0x2a2228 });
  glow.box(0.08, 0.08, 0.02, { pos: [0, -0.15, 0.15], rot: [0, 0, PI / 4], color: def.trim });
  const base = assemble(engine, { body, glow }, 'Lever base');
  const h = new Geo(583);
  h.cyl(0.04, 0.05, 0.62, 5, { color: 0x3a3036 });
  h.sphere(0.08, 6, 4, { pos: [0, 0.32, 0], color: def.trim });
  const handle = assemble(engine, { body: h }, 'Lever handle');
  return { base, handle };
}

// ===========================================================================
// Реестр для витрины world.html
// ===========================================================================

const demoDef = { id: 3, wall: 0x2f2a44, floor: 0x1e1a2c, trim: 0xb6a8ff, light: 0x9fb8ff };

function seeded(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function withLight(group, hex, intensity, distance, y) {
  pointLight(group, hex, intensity, distance, y);
  return group;
}

export const STRUCTURES = [
  { id: 'forge', label: 'Кузница Зеркал', build: (e) => withLight(buildForge(e), 0xffb46b, 6, 7, 1.6) },
  { id: 'alchemy', label: 'Алхимический стол', build: (e) => withLight(buildAlchemy(e), 0x86ffa4, 6, 7, 1.6) },
  { id: 'clockwork', label: 'Часовой механизм', build: (e) => withLight(buildClockwork(e), 0xe8b25f, 6, 7, 1.6) },
  { id: 'altar', label: 'Алтарь Пустой Королевы', build: (e) => withLight(buildAltar(e), 0xff9ad2, 6, 7, 1.6) },
  { id: 'haven', label: 'Уютный очаг', build: (e) => withLight(buildHaven(e), 0xffa05a, 5, 6, 0.7) },
  { id: 'chest', label: 'Схрон достопримечательности', build: (e) => buildLandmarkChest(e) },
  { id: 'puzzle', label: 'Зеркало резонанса', build: (e) => {
    const g = buildPuzzleColumn(e, 0xff9ad2);
    const head = new THREE.Group();
    head.position.y = 1.62;
    head.add(buildPuzzleFrame(e));
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.05, 0.08), new THREE.MeshLambertMaterial({ color: 0xcfd8e6, emissive: 0xff9ad2, emissiveIntensity: 0.35, flatShading: true }));
    plate.position.z = 0.12;
    head.add(plate);
    g.add(head);
    return g;
  } },
  { id: 'umbrella', label: 'Приют Зонтиков', spacing: 14, build: (e) => withLight(buildUmbrellaShelter(e, seeded(7)), 0xffd27a, 4, 8, 2) },
  { id: 'silicon', label: 'Кремниевая Матка', spacing: 16, build: (e) => withLight(buildMotherSilicon(e, seeded(8)), 0x9ad2ff, 8, 14, 3.5) },
  { id: 'witch', label: 'Избушка на Пьедестале', spacing: 14, build: (e) => withLight(buildWitchHut(e, seeded(9)), 0x8aff6a, 5, 9, 2.6) },
  { id: 'fort', label: 'Угольный Форт', spacing: 14, build: (e) => withLight(buildEmberFort(e, seeded(10)), 0xff8a4a, 7, 12, 1.6) },
  { id: 'rotunda', label: 'Плачущая Ротонда', spacing: 14, build: (e) => withLight(buildWeepingRotunda(e, seeded(11)), 0x7affe0, 6, 11, 2.4) },
  { id: 'clockcourt', label: 'Двор Сломанных Курантов', spacing: 14, build: (e) => withLight(buildClockCourt(e, seeded(12)), 0xffd27a, 6, 11, 1.8) },
  { id: 'portal', label: 'Портал подземелья', build: (e) => withLight(buildDungeonPortal(e, demoDef), demoDef.light, 7, 9, 2) },
  { id: 'pillar', label: 'Колонна подземелья', build: (e) => { const g = buildDungeonPillar(e, demoDef); g.scale.set(1, 5.2, 1); return g; } },
  { id: 'torch', label: 'Факел подземелья', build: (e) => buildDungeonTorch(e, demoDef) },
  { id: 'throne', label: 'Трон босса', spacing: 12, build: (e) => withLight(buildDungeonThrone(e, demoDef), demoDef.light, 10, 12, 4) },
];
