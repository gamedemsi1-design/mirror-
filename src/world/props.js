// FILE: src/world/props.js
// БИБЛИОТЕКА ПРОПСОВ МИРА — модели для InstancedMesh'ей чанков.
//
// Каждый пропс = список ВАРИАНТОВ, каждый вариант = список СЛОЁВ
// { geometry, material }. Слой — это отдельный InstancedMesh с теми же
// матрицами экземпляров (как раньше ножка+шляпка гриба). Так модель может
// сочетать «мясо» с вертексными цветами (materials.vc), светящиеся детали
// (materials.vcGlow / cap / crystal / ...) и при этом рисоваться пачками.
//
// КОНТРАКТ РАЗМЕРОВ: геометрии повторяют габариты старых примитивов
// (опора, радиус, верх шляпки, центр бокса руин), поэтому коллайдеры,
// батуты-грибы, узлы сбора и ВСЯ детерминированная раскладка Chunk.js
// остаются прежними — меняется только то, что видно.

import { Geo } from './geo.js';

const PI = Math.PI;
const TAU = Math.PI * 2;

// ---------------------------------------------------------------------------
// Палитра (из исходных материалов мира, чуть раздвинутая по тонам)
// ---------------------------------------------------------------------------
const C = {
  stemLo: 0x5f6a4e, stemHi: 0xc6d1aa, stemRing: 0xdcdcc0, gillLo: 0x1e0c28, gillHi: 0x56286a,
  rockLo: 0x3a2e44, rockHi: 0x9a88aa, lichen: 0x6f8a3a, lichen2: 0xaac25a, vein: 0x9a5adf,
  boneLo: 0x7d725e, boneHi: 0xe4d8b8, socket: 0x160c14,
  barkLo: 0x1c1012, barkHi: 0x5e3c40, barkRed: 0x4a1418, tear: 0xff2440, eye: 0xff6a5a,
  brass: 0x9a7a44, brassHi: 0xc9a25a, rust: 0x6b3a22, verdigris: 0x4f7a66, iron: 0x3e3436,
  pipeLo: 0x2e221c, pipeHi: 0x6e5444, pipeRust: 0x8a4a26, soot: 0x141012,
  slate: 0x222834, frost: 0x8fb0d0,
  reedLo: 0x0c1e10, reedHi: 0x6a8a3e, cattail: 0x3e2618,
  husk: 0x173020, huskHi: 0x3e6a3a,
  ashLo: 0x221c22, ashHi: 0x645a62, ashDust: 0x9a9098, ember: 0xff6a2a, ember2: 0xffa040,
  plaster: 0xb3a48e, plasterLo: 0x6e604e, timber: 0x2e2024, roof: 0x3a2450, roofHi: 0x5a3a78,
  brick: 0x5a3434, window: 0xffc46b, lantern: 0xffd27a,
  frame: 0x2b2f3a, frameHi: 0x5a6070, gild: 0xb08a4a, candle: 0xd8ccb0, flame: 0xffb46b, rune: 0x9fb8ff,
  cageIron: 0x5a443a, cageHi: 0x8a6a52, gold: 0xd8a75f, wood: 0x4a3020,
};

// ---------------------------------------------------------------------------
// ГРИБЫ — ножка (vc: ножка, кольцо, пластинки, корни) + шляпка (cap)
// Шляпка А/С заканчивается на ~1.55, радиус 0.62 — как батут в Chunk.js.
// ---------------------------------------------------------------------------

function mushroomStem(g, { top = 1.0, r0 = 0.25, r1 = 0.15, lean = 0.04, ring = 0.74, roots = 5 }) {
  const pts = [];
  for (let i = 0; i <= 4; i += 1) {
    const t = i / 4;
    pts.push([Math.sin(t * 2.6) * lean, t * top, Math.cos(t * 3.1) * lean * 0.6]);
  }
  g.path(pts, r0, r1, 7, { color: [C.stemLo, C.stemHi], jitter: 0.012, noise: 0.09, dark: 0.35 });
  // Луковица-основание.
  g.sphere(r0 * 1.25, 7, 4, { pos: [0, 0.06, 0], scale: [1, 0.5, 1], color: C.stemLo, jitter: 0.02, noise: 0.12 });
  // Корни-щупальца, уходящие в землю.
  for (let i = 0; i < roots; i += 1) {
    const a = (i / roots) * TAU + g.range(-0.3, 0.3);
    const len = g.range(0.34, 0.55);
    g.path([
      [Math.cos(a) * r0 * 0.7, 0.12, Math.sin(a) * r0 * 0.7],
      [Math.cos(a) * len * 0.7, 0.05, Math.sin(a) * len * 0.7],
      [Math.cos(a + 0.2) * len, -0.04, Math.sin(a + 0.2) * len],
    ], 0.065, 0.018, 4, { color: C.stemLo, noise: 0.12 });
  }
  // Рваное кольцо-юбка.
  if (ring > 0) {
    const rr = r0 + (r1 - r0) * ring;
    g.cyl(rr * 1.05, rr * 2.0, 0.12, 9, { pos: [Math.sin(ring * 2.6) * lean, ring * top, 0], color: C.stemRing, jitter: 0.018, noise: 0.1 });
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU + g.rand();
      g.cone(0.035, g.range(0.08, 0.16), 3, {
        pos: [Math.cos(a) * rr * 1.85, ring * top - 0.1, Math.sin(a) * rr * 1.85], rot: [PI, 0, 0], color: C.stemRing, noise: 0.1,
      });
    }
  }
}

/** Тёмные пластинки снизу шляпки: перевёрнутый конус от кромки к ножке. */
function gills(g, r, y, depth = 0.2) {
  g.cone(r, depth, 16, { pos: [0, y - depth / 2, 0], rot: [PI, 0, 0], color: [C.gillHi, C.gillLo], noise: 0.18 });
}

function capDome(g, { r = 0.62, y = 0.98, squash = 0.9, warts = 7, lip = true }) {
  g.sphere(r, 10, 5, { thetaLength: PI / 2, pos: [0, y, 0], scale: [1, squash, 1], jitter: 0.022 });
  if (lip) g.torus(r * 0.97, 0.045, 4, 14, TAU, { pos: [0, y + 0.01, 0], rot: [PI / 2, 0, 0], jitter: 0.01 });
  for (let i = 0; i < warts; i += 1) {
    const a = g.rand() * TAU;
    const el = g.range(0.25, 1.15); // угол от экватора
    const rx = Math.cos(el) * r; const ry = Math.sin(el) * r * squash;
    g.ico(g.range(0.045, 0.085), 0, { pos: [Math.cos(a) * rx, y + ry, Math.sin(a) * rx] });
  }
}

function buildMushrooms(M) {
  const variants = [];
  // A — классический великан с юбкой.
  {
    const stem = new Geo(11); const cap = new Geo(12);
    mushroomStem(stem, { top: 1.0, r0: 0.25, r1: 0.15 });
    gills(stem, 0.6, 1.0);
    capDome(cap, {});
    variants.push([{ geometry: stem.build(), material: M.vc }, { geometry: cap.build(), material: M.cap }]);
  }
  // B — «ведьмин колокол»: высокая узкая шляпка с бахромой.
  {
    const stem = new Geo(21); const cap = new Geo(22);
    mushroomStem(stem, { top: 1.02, r0: 0.21, r1: 0.11, lean: 0.07, ring: 0.62, roots: 4 });
    gills(stem, 0.52, 0.99, 0.16);
    cap.lathe([[0.55, 0.95], [0.53, 1.06], [0.46, 1.24], [0.34, 1.42], [0.17, 1.56], [0.0, 1.62]], 10, { jitter: 0.02 });
    // Закрыть низ колокола: кольцо-кромка.
    cap.torus(0.535, 0.04, 4, 12, TAU, { pos: [0, 0.955, 0], rot: [PI / 2, 0, 0] });
    for (let i = 0; i < 9; i += 1) {
      const a = (i / 9) * TAU + cap.range(-0.15, 0.15);
      cap.cone(0.05, cap.range(0.12, 0.26), 3, { pos: [Math.cos(a) * 0.54, 0.86, Math.sin(a) * 0.54], rot: [PI, 0, 0] });
    }
    cap.ico(0.07, 0, { pos: [0, 1.63, 0] });
    variants.push([{ geometry: stem.build(), material: M.vc }, { geometry: cap.build(), material: M.cap }]);
  }
  // C — плоская шляпка с выводком малышей у корней.
  {
    const stem = new Geo(31); const cap = new Geo(32);
    mushroomStem(stem, { top: 1.0, r0: 0.27, r1: 0.17, lean: 0.03, ring: 0 });
    gills(stem, 0.6, 1.02, 0.14);
    capDome(cap, { squash: 0.62, warts: 9, y: 1.0 });
    const babies = [[0.48, 0.16, 0.34], [-0.34, -0.42, 0.26], [0.1, 0.5, 0.2]];
    for (const [bx, bz, s] of babies) {
      stem.path([[bx, 0, bz], [bx + 0.03, s * 0.55, bz], [bx + 0.05, s * 1.0, bz + 0.02]], s * 0.28, s * 0.18, 5, { color: [C.stemLo, C.stemHi], noise: 0.1 });
      gills(stem, s * 0.52, s * 1.02, s * 0.14);
      cap.sphere(s * 0.55, 7, 3, { thetaLength: PI / 2, pos: [bx + 0.05, s * 0.98, bz + 0.02], scale: [1, 0.85, 1], jitter: 0.01 });
    }
    variants.push([{ geometry: stem.build(), material: M.vc }, { geometry: cap.build(), material: M.cap }]);
  }
  return variants;
}

// ---------------------------------------------------------------------------
// КАМЕННЫЕ ШИПЫ — рубленые шпили с лишайником (vc)
// Единичные: радиус опоры ~0.45, высота 1 (масштаб растягивает по Y).
// ---------------------------------------------------------------------------

const lichenFn = (x, y, z, t, h) => {
  if (t < 0.45 && h > 0.72) return h > 0.88 ? C.lichen2 : C.lichen;
  if (t > 0.55 && h < 0.04) return C.vein;
  return null;
};

function spire(g, base, height, r0, lean) {
  const [bx, bz] = base;
  const pts = [];
  for (let i = 0; i <= 4; i += 1) {
    const t = i / 4;
    pts.push([bx + Math.sin(t * 2.2 + bx * 7) * lean * t, t * height * 0.86, bz + Math.cos(t * 1.7 + bz * 5) * lean * t]);
  }
  g.path(pts, r0, r0 * 0.26, 5, { color: [C.rockLo, C.rockHi], jitter: 0.03, noise: 0.16, dark: 0.3, colorFn: lichenFn });
  const tip = pts[4];
  g.cone(r0 * 0.27, height * 0.16, 5, { pos: [tip[0], tip[1] + height * 0.075, tip[2]], color: C.rockHi, jitter: 0.01, noise: 0.12 });
}

function buildSpikes(M) {
  const variants = [];
  {
    const g = new Geo(41);
    spire(g, [0, 0], 1.0, 0.45, 0.1);
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * TAU + 0.7;
      g.cone(0.14, g.range(0.22, 0.38), 4, {
        pos: [Math.cos(a) * 0.36, 0.1, Math.sin(a) * 0.36], rot: [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5],
        color: [C.rockLo, C.rockHi], jitter: 0.02, noise: 0.15, colorFn: lichenFn,
      });
    }
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  {
    const g = new Geo(42);
    spire(g, [-0.12, 0.04], 1.0, 0.32, 0.16);
    spire(g, [0.16, -0.06], 0.72, 0.27, -0.14);
    g.dodeca(0.3, { pos: [0, 0.05, 0], scale: [1.3, 0.35, 1.1], color: C.rockLo, jitter: 0.03, noise: 0.18, colorFn: lichenFn });
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  return variants;
}

// ---------------------------------------------------------------------------
// КОСТИ — грудная клетка / череп с бедром / клыки (vc)
// ---------------------------------------------------------------------------

function buildBones(M) {
  const variants = [];
  const bone = { color: [C.boneLo, C.boneHi], noise: 0.12 };
  {
    const g = new Geo(51);
    g.path([[-0.38, 0.02, 0], [-0.1, 0.06, 0.02], [0.18, 0.05, -0.01], [0.4, 0.0, 0]], 0.045, 0.03, 5, bone);
    for (let i = 0; i < 6; i += 1) {
      const x = -0.3 + i * 0.12;
      g.dodeca(0.05, { pos: [x, 0.06, 0], ...bone });
      const R = 0.24 - Math.abs(i - 2.5) * 0.025;
      g.torus(R, 0.022, 4, 8, PI * 0.82, { pos: [x, -0.04, 0], rot: [0, PI / 2, 0.28], ...bone });
    }
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  {
    const g = new Geo(52);
    g.sphere(0.15, 7, 5, { pos: [0, 0.12, 0], scale: [1, 0.92, 1.18], ...bone, jitter: 0.008 });
    g.box(0.17, 0.07, 0.14, { pos: [0, 0.03, -0.12], rot: [0.25, 0, 0], ...bone });
    for (const sx of [-1, 1]) g.box(0.06, 0.055, 0.04, { pos: [sx * 0.055, 0.14, -0.165], color: C.socket, noise: 0 });
    g.box(0.03, 0.04, 0.03, { pos: [0, 0.085, -0.175], color: C.socket, noise: 0 });
    // Бедро рядом.
    g.segment([0.12, 0.03, 0.1], [0.5, 0.04, 0.32], 0.035, 0.03, 5, bone);
    g.dodeca(0.055, { pos: [0.12, 0.04, 0.1], ...bone });
    g.dodeca(0.06, { pos: [0.5, 0.05, 0.32], ...bone });
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  {
    const g = new Geo(53);
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * TAU + g.rand();
      const r = g.range(0.05, 0.18);
      const h = g.range(0.45, 0.75);
      const x = Math.cos(a) * r; const z = Math.sin(a) * r;
      g.path([[x, -0.05, z], [x * 1.4, h * 0.5, z * 1.4], [x * 2.4, h, z * 2.4]], 0.055, 0.008, 5, bone);
    }
    for (let i = 0; i < 4; i += 1) g.dodeca(0.04, { pos: [g.range(-0.3, 0.3), 0.02, g.range(-0.3, 0.3)], ...bone });
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  return variants;
}

// ---------------------------------------------------------------------------
// ПЛАЧУЩИЕ ДЕРЕВЬЯ — ствол (vc) + кровавые слёзы и глаза (vcGlow)
// Единичная высота 1 (масштаб ×5..12), радиус опоры ~0.26 (×girth).
// ---------------------------------------------------------------------------

const barkFn = (x, y, z, t, h) => (h > 0.86 ? C.barkRed : null);

function trunkCore(g, glow, { fork = false }) {
  // Прямой «лицевой» низ ствола (до 0.3) — на нём лицо и слёзы.
  const r0 = 0.26;
  // Радиус прямого низа ствола (первый отрезок path: 0.27 -> 0.218 на y 0.3).
  const rAt = (y) => 0.27 - 0.052 * Math.min(1, y / 0.3);
  const pts = [[0, 0, 0], [0, 0.3, 0], [0.09, 0.5, 0.04], [-0.05, 0.7, 0.08], [0.06, 0.88, -0.03], [0.02, 1.0, 0]];
  if (!fork) {
    g.path(pts, r0, 0.05, 6, { color: [C.barkLo, C.barkHi], jitter: 0.012, noise: 0.18, colorFn: barkFn });
  } else {
    g.path(pts.slice(0, 3), r0, 0.17, 6, { color: [C.barkLo, C.barkHi], jitter: 0.012, noise: 0.18, colorFn: barkFn });
    g.path([[0.09, 0.5, 0.04], [0.22, 0.7, 0.05], [0.36, 0.86, 0.02], [0.4, 1.0, 0]], 0.13, 0.04, 5, { color: [C.barkLo, C.barkHi], noise: 0.18, colorFn: barkFn });
    g.path([[0.09, 0.5, 0.04], [-0.12, 0.72, 0.0], [-0.24, 0.9, -0.06], [-0.2, 0.98, -0.1]], 0.12, 0.04, 5, { color: [C.barkLo, C.barkHi], noise: 0.18, colorFn: barkFn });
  }
  // Корни-контрфорсы.
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * TAU + g.range(-0.25, 0.25);
    const len = g.range(0.5, 0.7);
    g.path([
      [Math.cos(a) * 0.14, 0.07, Math.sin(a) * 0.14],
      [Math.cos(a) * len * 0.6, 0.025, Math.sin(a) * len * 0.6],
      [Math.cos(a + 0.15) * len, -0.012, Math.sin(a + 0.15) * len],
    ], 0.1, 0.025, 4, { color: C.barkLo, noise: 0.2 });
  }
  // Ветви-когти у вершины.
  const branchBase = fork ? [[0.36, 0.86, 0.02], [-0.24, 0.9, -0.06]] : [[0.09, 0.62, 0.06], [-0.04, 0.74, 0.07], [0.05, 0.86, -0.02], [0.03, 0.95, 0]];
  branchBase.forEach((b, i) => {
    const a = i * 2.1 + 0.6;
    const out = g.range(0.4, 0.62);
    g.path([b, [b[0] + Math.cos(a) * out * 0.55, b[1] + 0.06, b[2] + Math.sin(a) * out * 0.55], [b[0] + Math.cos(a + 0.4) * out, b[1] + 0.09, b[2] + Math.sin(a + 0.4) * out]], 0.05, 0.012, 4, { color: [C.barkLo, C.barkHi], noise: 0.15 });
    // Свисающая «петля» на одной из ветвей.
    if (i === 1) {
      const hx = b[0] + Math.cos(a) * out * 0.55; const hz = b[2] + Math.sin(a) * out * 0.55;
      g.segment([hx, b[1] + 0.055, hz], [hx, b[1] - 0.05, hz], 0.008, 0.008, 3, { color: 0x6a5a48, noise: 0 });
      g.torus(0.05, 0.012, 3, 6, TAU, { pos: [hx, b[1] - 0.06, hz], scale: [1, 0.25, 1], color: 0x6a5a48, noise: 0 });
    }
  });
  // Лицо: тёмное дупло-рот + два светящихся глаза + кровавые слёзы.
  const fy = 0.2;
  const rf = rAt(fy);
  g.sphere(0.075, 6, 4, { pos: [0, fy - 0.05, -rf * 0.84], scale: [1, 0.4, 0.7], color: 0x050203, noise: 0 });
  for (const sx of [-1, 1]) {
    glow.box(0.05, 0.014, 0.08, { pos: [sx * 0.06, fy, -rAt(fy) * 0.88], rot: [0, sx * 0.25, sx * 0.25], color: C.eye, noise: 0.05 });
    // Слеза: тонкая полоса от глаза вниз до корней.
    glow.box(0.016, 0.17, 0.07, { pos: [sx * 0.066, fy - 0.09, -rAt(fy - 0.09) * 0.88], rot: [-0.05, 0, 0], color: C.tear, noise: 0.15 });
  }
  // Ещё пара потёков с других сторон ствола.
  for (const a of [1.2, 2.6, 4.1]) {
    const y = g.range(0.12, 0.26);
    glow.box(0.014, 0.12, 0.06, { pos: [Math.sin(a) * rAt(y) * 0.9, y, -Math.cos(a) * rAt(y) * 0.9], rot: [0, -a, 0], color: C.tear, noise: 0.15 });
  }
}

function buildTrunks(M) {
  const variants = [];
  for (const fork of [false, true]) {
    const g = new Geo(fork ? 62 : 61); const glow = new Geo(fork ? 64 : 63);
    trunkCore(g, glow, { fork });
    variants.push([{ geometry: g.build(), material: M.vc }, { geometry: glow.build(), material: M.vcGlow }]);
  }
  return variants;
}

/** Крона: сгусток (A) или «плакучая» (B). Единичный радиус ~1. */
function buildCrowns(M) {
  const variants = [];
  {
    const g = new Geo(71);
    g.ico(0.85, 1, { jitter: 0.12 });
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * TAU + g.rand();
      g.ico(g.range(0.45, 0.6), 0, { pos: [Math.cos(a) * 0.62, g.range(-0.25, 0.2), Math.sin(a) * 0.62], jitter: 0.06 });
    }
    for (let i = 0; i < 10; i += 1) {
      const a = g.rand() * TAU; const r = g.range(0.2, 0.85);
      g.cone(g.range(0.05, 0.1), g.range(0.35, 0.9), 4, { pos: [Math.cos(a) * r, -0.7 - g.rand() * 0.3, Math.sin(a) * r], rot: [PI, 0, 0] });
    }
    variants.push([{ geometry: g.build(), material: M.treeCrown }]);
  }
  {
    const g = new Geo(72);
    g.sphere(0.95, 9, 6, { scale: [1, 0.62, 1], jitter: 0.1 });
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * TAU + g.range(-0.1, 0.1);
      const r = g.range(0.65, 0.92);
      const len = g.range(0.7, 1.6);
      g.box(0.07, len, 0.04, { pos: [Math.cos(a) * r, -len / 2 + 0.1, Math.sin(a) * r], rot: [0, -a, g.range(-0.08, 0.08)] });
    }
    variants.push([{ geometry: g.build(), material: M.treeCrown }]);
  }
  return variants;
}

// ---------------------------------------------------------------------------
// ШЕСТЕРНИ (ось Z, радиус ~1.2) и ТРУБЫ (r ~0.32, высота 1)
// ---------------------------------------------------------------------------

const rustFn = (x, y, z, t, h) => (h > 0.84 ? C.rust : h < 0.025 ? C.verdigris : null);

function buildGears(M) {
  const variants = [];
  for (const broken of [false, true]) {
    const g = new Geo(broken ? 82 : 81);
    const metal = { color: [C.brass, C.brassHi], noise: 0.14, colorFn: rustFn };
    const arc = broken ? TAU * 0.78 : TAU;
    // Обод (квадратное сечение тора, приплюснут по Z).
    g.torus(0.9, 0.14, 4, 20, arc, { rot: [0, 0, broken ? 0.4 : 0], scale: [1, 1, 0.85], ...metal });
    // Зубья.
    const teeth = 14;
    for (let i = 0; i < teeth; i += 1) {
      const a = (i / teeth) * TAU;
      if (broken && ((a - 0.4 + TAU) % TAU) > arc) continue;
      g.box(0.24, 0.26, 0.24, { pos: [Math.cos(a) * 1.08, Math.sin(a) * 1.08, 0], rot: [0, 0, a], ...metal });
    }
    // Спицы.
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU + 0.26;
      const len = broken && i === 2 ? 0.42 : 0.72;
      g.box(len, 0.11, 0.12, { pos: [Math.cos(a) * (0.2 + len / 2), Math.sin(a) * (0.2 + len / 2), 0], rot: [0, 0, a], ...metal });
    }
    // Ступица, ось, болты.
    g.cyl(0.24, 0.24, 0.34, 8, { rot: [PI / 2, 0, 0], ...metal });
    g.cyl(0.08, 0.08, 0.6, 6, { rot: [PI / 2, 0, 0], color: C.iron, noise: 0.1 });
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * TAU;
      g.box(0.06, 0.06, 0.4, { pos: [Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0], color: C.iron, noise: 0.1 });
    }
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  return variants;
}

const pipeFn = (x, y, z, t, h) => (h > 0.8 ? C.pipeRust : h < 0.05 ? C.verdigris : null);

function flange(g, y, r = 0.39) {
  g.cyl(r, r, 0.035, 8, { pos: [0, y, 0], color: C.pipeLo, noise: 0.1 });
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * TAU + 0.26;
    g.box(0.05, 0.045, 0.05, { pos: [Math.cos(a) * r * 0.93, y, Math.sin(a) * r * 0.93], color: C.brass, noise: 0.1 });
  }
}

function buildPipes(M) {
  const variants = [];
  const pipe = { color: [C.pipeLo, C.pipeHi], noise: 0.14, colorFn: pipeFn };
  // A — труба с коленом и вентилем.
  {
    const g = new Geo(91);
    g.cyl(0.3, 0.32, 0.86, 8, { pos: [0, 0.43, 0], ...pipe, dark: 0.3 });
    flange(g, 0.22); flange(g, 0.6);
    // Колено вбок (изгиб) + короткий отвод с рваным краем.
    // Горизонтальные детали заранее сплющены по Y: экземпляр тянет трубу ×1.4..4.6.
    g.sphere(0.31, 8, 5, { pos: [0, 0.86, 0], scale: [1, 0.3, 1], ...pipe });
    g.cyl(0.27, 0.29, 0.5, 8, { pos: [0.28, 0.88, 0], rot: [0, 0, PI / 2], scale: [0.32, 1, 0.92], ...pipe });
    g.cyl(0.33, 0.33, 0.04, 8, { pos: [0.52, 0.88, 0], rot: [0, 0, PI / 2], scale: [0.32, 1, 1], color: C.pipeLo });
    g.cyl(0.22, 0.22, 0.02, 8, { pos: [0.545, 0.88, 0], rot: [0, 0, PI / 2], scale: [0.32, 1, 1], color: C.soot, noise: 0 });
    // Вентиль сбоку.
    g.cyl(0.05, 0.05, 0.16, 5, { pos: [0, 0.42, -0.36], rot: [PI / 2, 0, 0], color: C.iron });
    g.torus(0.16, 0.025, 4, 10, TAU, { pos: [0, 0.42, -0.45], scale: [1, 0.35, 1], color: C.brass, noise: 0.1 });
    g.box(0.3, 0.012, 0.025, { pos: [0, 0.42, -0.45], color: C.brass });
    g.box(0.025, 0.1, 0.025, { pos: [0, 0.42, -0.45], color: C.brass });
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  // B — дымовая труба-раструб с отводом в землю.
  {
    const g = new Geo(92);
    g.cyl(0.28, 0.33, 0.8, 8, { pos: [0, 0.4, 0], ...pipe, dark: 0.3 });
    flange(g, 0.3); flange(g, 0.7, 0.36);
    g.cyl(0.42, 0.29, 0.16, 8, { pos: [0, 0.88, 0], ...pipe });
    g.cyl(0.36, 0.36, 0.02, 8, { pos: [0, 0.965, 0], color: C.soot, noise: 0 });
    g.path([[0.26, 0.55, 0.1], [0.44, 0.52, 0.15], [0.52, 0.4, 0.18], [0.54, -0.02, 0.2]], 0.12, 0.11, 6, pipe);
    // Манометр.
    g.cyl(0.09, 0.09, 0.05, 8, { pos: [0, 0.55, -0.33], rot: [PI / 2, 0, 0], color: C.brass });
    g.cyl(0.07, 0.07, 0.02, 8, { pos: [0, 0.55, -0.36], rot: [PI / 2, 0, 0], color: 0xd8ccb0, noise: 0 });
    g.box(0.01, 0.025, 0.01, { pos: [0.01, 0.56, -0.372], rot: [0, 0, -0.7], color: 0xa0202a, noise: 0 });
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  return variants;
}

// ---------------------------------------------------------------------------
// КРИСТАЛЬНЫЕ ДРУЗЫ — кристаллы (crystal, вертексный градиент) + скала (vc)
// Габарит как у старого октаэдра: верх ~2.1, ширина ~0.6.
// ---------------------------------------------------------------------------

function prism(g, base, r, h, rot) {
  // Призма + остриё в одной локальной системе, затем поворот вокруг опоры.
  const sub = new Geo(Math.floor(r * 1000 + h * 100));
  sub.cyl(r, r * 1.05, h, 6, { pos: [0, h / 2, 0], color: [0x6c96c6, 0xc8e6ff], noise: 0.12 });
  sub.cone(r, r * 1.8, 6, { pos: [0, h + r * 0.9, 0], color: [0xc8e6ff, 0xf4fbff], noise: 0.1 });
  g.merge(sub, { pos: base, rot });
}

function buildCrystals(M) {
  const variants = [];
  for (let v = 0; v < 2; v += 1) {
    const g = new Geo(101 + v); const rock = new Geo(111 + v);
    if (v === 0) {
      prism(g, [0, 0, 0], 0.27, 1.45, [0, 0.3, 0]);
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * TAU + 0.4;
        const h = g.range(0.45, 0.95);
        prism(g, [Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2], g.range(0.1, 0.17), h, [Math.sin(a) * 0.55, a, -Math.cos(a) * 0.55]);
      }
    } else {
      for (let i = 0; i < 3; i += 1) {
        const a = (i - 1) * 0.42;
        prism(g, [i * 0.12 - 0.12, 0, (i % 2) * 0.08], 0.2, 1.5 - Math.abs(i - 1) * 0.35, [0.05, i * 0.9, a]);
      }
      for (let i = 0; i < 4; i += 1) {
        const a = g.rand() * TAU;
        prism(g, [Math.cos(a) * 0.3, 0.02, Math.sin(a) * 0.3], 0.08, g.range(0.25, 0.45), [Math.sin(a) * 0.8, a, -Math.cos(a) * 0.8]);
      }
    }
    rock.dodeca(0.42, { pos: [0, 0.12, 0], scale: [1.1, 0.45, 1.0], color: C.slate, jitter: 0.04, noise: 0.2, colorFn: (x, y, z, t, h) => (t > 0.6 && h > 0.5 ? C.frost : null) });
    variants.push([{ geometry: g.build(), material: M.crystal }, { geometry: rock.build(), material: M.vc }]);
  }
  return variants;
}

// ---------------------------------------------------------------------------
// ТРОСТНИК (масштаб X/Z ~0.2, Y ~2): куст листьев + рогоз (vc)
// ---------------------------------------------------------------------------

function buildReeds(M) {
  const variants = [];
  for (let v = 0; v < 2; v += 1) {
    const g = new Geo(121 + v);
    const blades = v === 0 ? 8 : 6;
    for (let i = 0; i < blades; i += 1) {
      const a = g.rand() * TAU; const r = g.range(0.1, 1.3);
      const x = Math.cos(a) * r; const z = Math.sin(a) * r;
      const h = g.range(0.55, 1.0);
      const lean = g.range(-1.2, 1.2);
      g.path([[x, -0.02, z], [x + lean * 0.3, h * 0.55, z], [x + lean, h, z + lean * 0.3]], 0.22, 0.02, 3, { color: [C.reedLo, C.reedHi], noise: 0.14 });
    }
    const tails = v === 0 ? 2 : 3;
    for (let i = 0; i < tails; i += 1) {
      const x = g.range(-0.6, 0.6); const z = g.range(-0.6, 0.6);
      const h = g.range(0.78, 0.98);
      g.segment([x, 0, z], [x * 1.2, h, z * 1.2], 0.08, 0.06, 3, { color: [C.reedLo, 0x4a6a2a] });
      g.cyl(0.3, 0.3, 0.11, 5, { pos: [x * 1.2, h - 0.08, z * 1.2], color: C.cattail, noise: 0.12 });
      g.cone(0.06, 0.06, 3, { pos: [x * 1.2, h + 0.0, z * 1.2], color: C.reedHi });
    }
    variants.push([{ geometry: g.build(), material: M.vc }]);
  }
  return variants;
}

// ---------------------------------------------------------------------------
// СПОРЫ (масштаб ~0.3): светящееся ядро с ресничками (sporeGlow) + колыбель-
// лепестки и стебель-ниточка (vc)
// ---------------------------------------------------------------------------

function buildSpores(M) {
  const core = new Geo(131); const husk = new Geo(132);
  core.ico(0.42, 1, { jitter: 0.02 });
  for (let i = 0; i < 12; i += 1) {
    const a = core.rand() * TAU; const el = core.range(-0.4, 1.2);
    const dx = Math.cos(el) * Math.cos(a); const dy = Math.sin(el); const dz = Math.cos(el) * Math.sin(a);
    core.segment([dx * 0.38, dy * 0.38, dz * 0.38], [dx * 0.72, dy * 0.72, dz * 0.72], 0.05, 0.01, 3);
  }
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * TAU;
    husk.sphere(0.3, 5, 3, {
      thetaStart: PI * 0.45, thetaLength: PI * 0.55, pos: [Math.cos(a) * 0.12, -0.12, Math.sin(a) * 0.12],
      rot: [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5], scale: [0.7, 1.2, 0.7], color: [C.husk, C.huskHi], noise: 0.12,
    });
  }
  husk.path([[0, -0.4, 0], [0.1, -1.1, 0.05], [-0.06, -1.9, -0.02], [0.04, -2.8, 0.03]], 0.05, 0.02, 3, { color: [C.husk, C.huskHi] });
  return [[{ geometry: core.build(), material: M.sporeGlow }, { geometry: husk.build(), material: M.vc }]];
}

// ---------------------------------------------------------------------------
// ПЕПЕЛЬНЫЕ РУИНЫ — ЦЕНТРИРОВАННЫЙ единичный куб (как BoxGeometry(1,1,1)):
// стена из кладки / обломок колонны / завал. vc + тлеющие угли (vcGlow).
// ---------------------------------------------------------------------------

const ashFn = (x, y, z, t, h) => (t > 0.82 && h > 0.45 ? C.ashDust : null);

function buildRuins(M) {
  const variants = [];
  // A — кусок стены: ряды кирпичей с рваным верхом.
  {
    const g = new Geo(141); const glow = new Geo(142);
    const rows = 6;
    const broken = new Set(); // колонка выбита — выше неё кирпичи не висят
    for (let r = 0; r < rows; r += 1) {
      const y = -0.5 + (r + 0.5) / rows;
      const shift = r % 2 ? 0.17 : 0;
      for (let b = -1; b <= 1; b += 1) {
        if (broken.has(b) || (r >= rows - 3 && g.rand() < 0.4)) { broken.add(b); continue; }
        g.box(0.31, 1 / rows - 0.015, 0.5, {
          pos: [b * 0.33 + shift - 0.08, y, g.range(-0.02, 0.02)], rot: [0, g.range(-0.04, 0.04), g.range(-0.04, 0.04)],
          color: [C.ashLo, C.ashHi], jitter: 0.012, noise: 0.16, colorFn: ashFn,
        });
      }
    }
    for (let i = 0; i < 5; i += 1) {
      glow.box(0.03, 0.025, 0.52, { pos: [g.range(-0.4, 0.4), -0.5 + Math.floor(g.range(1, 5)) / 6, 0], color: i % 2 ? C.ember : C.ember2 });
    }
    variants.push([{ geometry: g.build(), material: M.vc }, { geometry: glow.build(), material: M.vcGlow }]);
  }
  // B — обломок колонны с капителью.
  {
    const g = new Geo(143); const glow = new Geo(144);
    const stone = { color: [C.ashLo, C.ashHi], noise: 0.14, colorFn: ashFn };
    g.box(0.95, 0.14, 0.95, { pos: [0, -0.43, 0], ...stone, jitter: 0.015 });
    g.cyl(0.36, 0.38, 0.32, 10, { pos: [0, -0.2, 0], ...stone, jitter: 0.012 });
    g.cyl(0.34, 0.36, 0.3, 10, { pos: [0.02, 0.11, 0.01], rot: [0, 0.3, 0.04], ...stone, jitter: 0.012 });
    g.cyl(0.32, 0.34, 0.26, 10, { pos: [0.04, 0.38, -0.01], rot: [0.08, 0.6, 0.1], ...stone, jitter: 0.05 });
    g.box(0.5, 0.12, 0.42, { pos: [0.42, -0.44, 0.35], rot: [0.1, 0.5, 0.3], ...stone });
    glow.box(0.02, 0.5, 0.02, { pos: [0.31, -0.05, -0.12], rot: [0, 0, 0.1], color: C.ember });
    glow.ico(0.06, 0, { pos: [-0.3, -0.38, 0.4], color: C.ember2 });
    glow.ico(0.045, 0, { pos: [0.5, -0.36, -0.3], color: C.ember });
    variants.push([{ geometry: g.build(), material: M.vc }, { geometry: glow.build(), material: M.vcGlow }]);
  }
  // C — завал: глыбы + фрагмент арки.
  {
    const g = new Geo(145); const glow = new Geo(146);
    const stone = { color: [C.ashLo, C.ashHi], noise: 0.18, colorFn: ashFn, jitter: 0.03 };
    g.dodeca(0.38, { pos: [-0.12, -0.2, 0.05], scale: [1.2, 0.8, 1], ...stone });
    g.box(0.45, 0.4, 0.45, { pos: [0.25, -0.28, -0.15], rot: [0.2, 0.6, 0.15], ...stone });
    g.dodeca(0.22, { pos: [0.2, -0.36, 0.32], ...stone });
    g.cyl(0.17, 0.17, 0.62, 8, { pos: [-0.1, -0.33, -0.3], rot: [0, 0.5, PI / 2 - 0.12], ...stone, jitter: 0.01 });
    glow.ico(0.07, 0, { pos: [0.02, -0.42, 0.25], color: C.ember });
    glow.ico(0.05, 0, { pos: [-0.38, -0.44, -0.2], color: C.ember2 });
    variants.push([{ geometry: g.build(), material: M.vc }, { geometry: glow.build(), material: M.vcGlow }]);
  }
  return variants;
}

// ---------------------------------------------------------------------------
// ПЕРЕКОШЕННЫЙ ДОМ — фахверк, светящиеся окна, двускатная крыша.
// Габарит корпуса 3.4 x 2.6 x 3.0 (как раньше), опора y = 0, дверь на +Z.
// ---------------------------------------------------------------------------

function buildHouse(M) {
  const g = new Geo(151); const glow = new Geo(152);
  const W = 3.4; const H = 2.6; const D = 3.0;
  g.box(W, H, D, { pos: [0, H / 2, 0], color: [C.plasterLo, C.plaster], noise: 0.08, dark: 0.25, colorFn: (x, y, z, t, h) => (h > 0.9 ? 0x8a7a64 : null) });
  // Цоколь из камня.
  g.box(W + 0.16, 0.32, D + 0.16, { pos: [0, 0.16, 0], color: 0x3c3244, noise: 0.18, jitter: 0.01 });
  // Фахверк: угловые стойки, пояс, раскосы.
  const beam = { color: C.timber, noise: 0.12 };
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.box(0.2, H, 0.2, { pos: [sx * (W / 2 + 0.02), H / 2, sz * (D / 2 + 0.02)], ...beam });
  for (const sz of [-1, 1]) {
    g.box(W + 0.1, 0.16, 0.12, { pos: [0, H * 0.55, sz * (D / 2 + 0.04)], ...beam });
    g.box(W + 0.1, 0.16, 0.12, { pos: [0, H - 0.08, sz * (D / 2 + 0.04)], ...beam });
  }
  for (const sx of [-1, 1]) {
    g.box(0.12, 0.16, D + 0.1, { pos: [sx * (W / 2 + 0.04), H * 0.55, 0], ...beam });
    g.box(0.12, Math.hypot(D * 0.42, H * 0.5), 0.12, { pos: [sx * (W / 2 + 0.05), H * 0.28, -D * 0.2], rot: [0.75, 0, 0], ...beam });
  }
  // Окна: светящееся стекло + переплёт + ставни (одна висит криво).
  const win = (x, y, z, ry) => {
    const o = new Geo(Math.round(x * 100 + z * 10));
    glow.box(0.62, 0.62, 0.04, { pos: [x, y, z], rot: [0, ry, 0], color: C.window, noise: 0.12 });
    o.box(0.72, 0.08, 0.08, { pos: [0, 0.35, 0], color: C.timber });
    o.box(0.72, 0.08, 0.08, { pos: [0, -0.35, 0], color: C.timber });
    o.box(0.06, 0.66, 0.08, { color: C.timber });
    o.box(0.66, 0.05, 0.08, { color: C.timber });
    o.box(0.34, 0.66, 0.05, { pos: [-0.54, 0, 0.02], rot: [0, 0.25, 0], color: 0x3a2a4a });
    o.box(0.34, 0.66, 0.05, { pos: [0.58, -0.08, 0.06], rot: [0, -0.5, 0.35], color: 0x3a2a4a });
    g.merge(o, { pos: [x, y, z], rot: [0, ry, 0] });
  };
  win(-0.95, 1.55, D / 2 + 0.03, 0);
  win(1.0, 1.6, D / 2 + 0.03, 0);
  win(W / 2 + 0.03, 1.5, 0.3, PI / 2);
  win(-W / 2 - 0.03, 1.55, -0.4, -PI / 2);
  // Дверь: рама, доски, ступени, фонарь.
  g.box(1.0, 1.75, 0.12, { pos: [0, 1.0, D / 2 + 0.04], color: C.timber });
  g.box(0.8, 1.6, 0.1, { pos: [0, 0.95, D / 2 + 0.09], color: 0x241420, noise: 0.15 });
  g.box(0.08, 0.08, 0.08, { pos: [0.28, 0.95, D / 2 + 0.16], color: C.gold });
  g.box(1.3, 0.14, 0.6, { pos: [0, 0.07, D / 2 + 0.36], color: 0x3c3244, jitter: 0.01 });
  g.box(1.0, 0.14, 0.4, { pos: [0, 0.21, D / 2 + 0.26], color: 0x463a50, jitter: 0.01 });
  g.box(0.06, 0.4, 0.06, { pos: [0.72, 2.05, D / 2 + 0.2], color: C.iron });
  g.box(0.06, 0.06, 0.32, { pos: [0.72, 2.24, D / 2 + 0.08], color: C.iron });
  glow.box(0.16, 0.22, 0.16, { pos: [0.72, 1.78, D / 2 + 0.2], color: C.lantern });
  g.cone(0.14, 0.12, 4, { pos: [0.72, 1.94, D / 2 + 0.2], rot: [0, PI / 4, 0], color: C.iron });
  // Двускатная крыша с нависанием + конёк.
  const roof = { color: [C.roof, C.roofHi], noise: 0.12, jitter: 0.02, colorFn: (x, y, z, t, h) => (Math.floor((y - H) * 6) % 2 === 0 && h > 0.5 ? 0x2a1a3a : null) };
  const pitch = 0.72; const slab = (D / 2 + 0.45) / Math.cos(pitch);
  for (const sz of [-1, 1]) {
    g.box(W + 0.7, 0.16, slab, { pos: [0, H + Math.sin(pitch) * slab / 2, sz * Math.cos(pitch) * slab / 2 - sz * 0.02], rot: [sz * pitch, 0, 0], ...roof });
  }
  // Фронтоны (треугольники) — призма из конуса на 3 грани.
  const ridgeH = Math.tan(pitch) * (D / 2);
  for (const sx of [-1, 1]) {
    g.extrude([[-D / 2 - 0.02, 0], [D / 2 + 0.02, 0], [0, ridgeH]], 0.12, { pos: [sx * (W / 2 - 0.02), H - 0.01, 0], rot: [0, PI / 2, 0], color: [C.plasterLo, C.plaster], noise: 0.08 });
    g.box(0.1, 0.1, Math.hypot(D / 2, ridgeH) + 0.1, { pos: [sx * (W / 2 + 0.05), H + ridgeH / 2, D / 4], rot: [pitch, 0, 0], color: C.timber });
    g.box(0.1, 0.1, Math.hypot(D / 2, ridgeH) + 0.1, { pos: [sx * (W / 2 + 0.05), H + ridgeH / 2, -D / 4], rot: [-pitch, 0, 0], color: C.timber });
  }
  g.box(W + 0.8, 0.14, 0.14, { pos: [0, H + ridgeH + 0.12, 0], color: C.timber });
  // Кривая труба.
  g.box(0.5, 1.5, 0.5, { pos: [1.0, H + 1.1, -0.6], rot: [0.06, 0.2, -0.12], color: C.brick, noise: 0.2, jitter: 0.02 });
  g.box(0.62, 0.12, 0.62, { pos: [1.1, H + 1.86, -0.55], rot: [0.06, 0.2, -0.12], color: 0x2a1a1a });
  // Мансардное окошко.
  g.box(0.7, 0.7, 0.7, { pos: [-0.8, H + 0.75, 0.75], color: C.plaster, noise: 0.08 });
  g.cone(0.62, 0.5, 4, { pos: [-0.8, H + 1.35, 0.75], rot: [0, PI / 4, 0], color: C.roof });
  glow.box(0.32, 0.36, 0.04, { pos: [-0.8, H + 0.76, 1.11], color: C.window });
  // Вывеска-червонец у двери.
  g.box(0.04, 0.04, 0.6, { pos: [-0.85, 2.3, D / 2 + 0.3], color: C.iron });
  g.box(0.5, 0.36, 0.05, { pos: [-0.85, 2.05, D / 2 + 0.55], rot: [0, 0, 0.08], color: 0x2a1a20 });
  glow.box(0.16, 0.16, 0.02, { pos: [-0.85, 2.05, D / 2 + 0.58], rot: [0, 0, PI / 4 + 0.08], color: 0xff4a6a });
  return [[{ geometry: g.build(), material: M.vc }, { geometry: glow.build(), material: M.vcGlow }]];
}

// ---------------------------------------------------------------------------
// СУНДУК-КЛЕТКА: одна сливная геометрия (её материал меняется при вскрытии)
// + сердце-приманка отдельно. Габарит ~1.2 м, центр в начале координат.
// ---------------------------------------------------------------------------

function buildCage() {
  const g = new Geo(161);
  const iron = { color: [C.cageIron, C.cageHi], noise: 0.14, colorFn: (x, y, z, t, h) => (h > 0.85 ? C.rust : null) };
  g.cyl(0.66, 0.7, 0.12, 8, { pos: [0, -0.56, 0], ...iron });
  g.cyl(0.56, 0.6, 0.06, 8, { pos: [0, -0.48, 0], color: 0x2a2024 });
  // Ларец внутри.
  g.box(0.5, 0.26, 0.34, { pos: [0, -0.32, 0], color: C.wood, noise: 0.15 });
  g.box(0.52, 0.12, 0.36, { pos: [0, -0.14, 0], color: 0x5a3a26, noise: 0.15 });
  for (const sx of [-0.18, 0.18]) g.box(0.05, 0.4, 0.37, { pos: [sx, -0.25, 0], color: C.gold });
  // Прутья: вертикальные + сходящиеся в купол.
  const bars = 10;
  for (let i = 0; i < bars; i += 1) {
    const a = (i / bars) * TAU;
    const x = Math.cos(a) * 0.56; const z = Math.sin(a) * 0.56;
    g.path([[x, -0.5, z], [x, 0.22, z], [x * 0.75, 0.46, z * 0.75], [x * 0.25, 0.6, z * 0.25], [0, 0.64, 0]], 0.032, 0.022, 4, iron);
  }
  for (const y of [-0.46, 0.0, 0.22]) g.torus(0.56, 0.03, 4, 12, TAU, { pos: [0, y, 0], rot: [PI / 2, 0, 0], ...iron });
  // Кольцо-подвес и висячий замок.
  g.torus(0.09, 0.025, 4, 8, TAU, { pos: [0, 0.74, 0], ...iron });
  g.box(0.16, 0.16, 0.08, { pos: [0, -0.08, 0.6], color: C.gold });
  g.torus(0.055, 0.016, 3, 8, PI, { pos: [0, 0.0, 0.6], color: C.gold });
  // Цепи к земле.
  for (const a of [0.8, 3.9]) {
    for (let k = 0; k < 4; k += 1) {
      const t = k / 4;
      g.torus(0.045, 0.012, 3, 6, TAU, { pos: [Math.cos(a) * (0.6 + t * 0.45), -0.5 - t * 0.1, Math.sin(a) * (0.6 + t * 0.45)], rot: [k % 2 ? PI / 2 : 0, a, 0], color: C.cageIron });
    }
  }
  const heart = new Geo(162);
  heart.sphere(0.11, 6, 4, { pos: [-0.075, 0.06, 0] });
  heart.sphere(0.11, 6, 4, { pos: [0.075, 0.06, 0] });
  heart.cone(0.165, 0.22, 4, { pos: [0, -0.07, 0], rot: [PI, PI / 4, 0], scale: [1.1, 1, 0.6] });
  return { cage: g.build(), heart: heart.build() };
}

// ---------------------------------------------------------------------------
// ВЕЛИКОЕ ЗЕРКАЛО: рама (vc) + стекло (mirror) + свечи/руны (vcGlow).
// Габарит как раньше: основание 4.2 x 1.8, проём 2.6 x 4.4, верх ~6.
// ---------------------------------------------------------------------------

function buildMirror(M) {
  const g = new Geo(171); const glass = new Geo(172); const glow = new Geo(173);
  const frame = { color: [C.frame, C.frameHi], noise: 0.12 };
  // Ступенчатое основание.
  g.box(4.4, 0.24, 2.0, { pos: [0, 0.12, 0], ...frame, jitter: 0.01 });
  g.box(3.9, 0.22, 1.5, { pos: [0, 0.35, 0], ...frame });
  // Витые колонны: стопка повёрнутых кубов.
  for (const sx of [-1, 1]) {
    g.box(0.62, 0.3, 0.7, { pos: [sx * 1.65, 0.6, 0], ...frame });
    for (let i = 0; i < 12; i += 1) {
      g.box(0.36, 0.34, 0.36, { pos: [sx * 1.65, 0.92 + i * 0.33, 0], rot: [0, i * 0.26 * sx, 0], ...frame });
    }
    g.box(0.6, 0.26, 0.68, { pos: [sx * 1.65, 4.9, 0], color: C.gild, noise: 0.12 });
  }
  // Резная рама вокруг стекла.
  g.box(2.85, 0.16, 0.3, { pos: [0, 0.5, 0], color: C.gild, noise: 0.1 });
  g.box(2.85, 0.16, 0.3, { pos: [0, 4.85, 0], color: C.gild, noise: 0.1 });
  // Стрельчатая арка над колоннами.
  for (const sx of [-1, 1]) {
    g.path([[sx * 1.65, 5.0, 0], [sx * 1.55, 5.6, 0], [sx * 1.05, 6.2, 0], [0, 6.65, 0]], 0.24, 0.16, 5, frame);
  }
  g.box(3.7, 0.4, 0.55, { pos: [0, 5.05, 0], ...frame });
  // Корона-навершие.
  g.cyl(0.32, 0.26, 0.2, 6, { pos: [0, 6.75, 0], color: C.gild });
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * TAU;
    g.cone(0.06, 0.3, 4, { pos: [Math.cos(a) * 0.24, 7.0, Math.sin(a) * 0.24], color: C.gild });
  }
  // Розетка-витраж в тимпане.
  glow.torus(0.42, 0.05, 4, 14, TAU, { pos: [0, 5.85, 0.0], color: C.rune });
  glow.box(0.05, 0.8, 0.06, { pos: [0, 5.85, 0], color: C.rune });
  glow.box(0.8, 0.05, 0.06, { pos: [0, 5.85, 0], color: C.rune });
  g.cyl(0.38, 0.38, 0.12, 12, { pos: [0, 5.85, 0], rot: [PI / 2, 0, 0], color: 0x141020 });
  // Стекло + трещины на обеих сторонах.
  glass.box(2.6, 4.3, 0.16, { pos: [0, 2.67, 0] });
  for (const sz of [-1, 1]) {
    const crack = (x, y, len, rot) => g.box(0.025, len, 0.02, { pos: [x, y, sz * 0.095], rot: [0, 0, rot], color: 0x0c0a14, noise: 0 });
    crack(0.55, 3.4, 0.9, 0.5); crack(0.2, 3.0, 0.7, -0.3); crack(0.85, 3.85, 0.5, 1.1); crack(0.42, 2.6, 0.6, 0.1);
  }
  // Свечи на ступенях с наплывами воска.
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i += 1) {
      const x = sx * (1.95 + i * 0.13); const z = 0.55 - i * 0.22;
      const h = 0.22 + i * 0.1;
      g.cyl(0.05, 0.06, h, 5, { pos: [x, 0.24 + h / 2, z], color: C.candle, noise: 0.06 });
      g.cyl(0.09, 0.1, 0.03, 6, { pos: [x, 0.25, z], color: C.candle });
      glow.cone(0.035, 0.1, 4, { pos: [x, 0.29 + h, z], color: C.flame });
    }
  }
  return [[
    { geometry: g.build(), material: M.vc },
    { geometry: glass.build(), material: M.mirror },
    { geometry: glow.build(), material: M.vcGlow },
  ]];
}

// ---------------------------------------------------------------------------

/**
 * Собрать все пропсы мира один раз. materials — общие материалы ChunkManager
 * (нужны vc, vcGlow, cap, treeCrown, crystal, sporeGlow, mirror).
 */
export function createPropLibrary(materials) {
  const cage = buildCage();
  return {
    mushroom: buildMushrooms(materials),
    spike: buildSpikes(materials),
    bone: buildBones(materials),
    trunk: buildTrunks(materials),
    crown: buildCrowns(materials),
    gear: buildGears(materials),
    pipe: buildPipes(materials),
    crystal: buildCrystals(materials),
    reed: buildReeds(materials),
    spore: buildSpores(materials),
    ruin: buildRuins(materials),
    house: buildHouse(materials),
    mirror: buildMirror(materials),
    cageGeometry: cage.cage,
    cageHeartGeometry: cage.heart,
  };
}

/** Освободить все геометрии библиотеки. */
export function disposePropLibrary(library) {
  for (const key in library) {
    const entry = library[key];
    if (entry?.isBufferGeometry) { entry.dispose(); continue; }
    for (const variant of entry) for (const layer of variant) layer.geometry.dispose();
  }
}

/** Детерминированный выбор варианта по мировой позиции (без вызовов random()). */
export function variantAt(x, z, count, salt = 0) {
  if (count <= 1) return 0;
  let h = Math.imul(Math.floor(x * 7.3) | 0, 0x27d4eb2d) ^ Math.imul(Math.floor(z * 5.9) | 0, 0x165667b1) ^ salt;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) % count;
}

