// FILE: src/characters/friends.js
// Жители Зазеркалья: собеседники, торговцы, Немезида и Королева.
// Каждый билдер возвращает { root, rig, animate? }. Имена в rig совпадают с
// полями, которые классы NPC анимируют сами (head/jaw у Скелета, gears/hat у
// Шляпника, уши/часы у Кролика) — так старые update() работают как прежде.
// Не больше ОДНОГО PointLight на персонажа (как было): иначе каждый спавн
// пересобирал бы шейдеры всего мира.

const PI = Math.PI;

// =============================================================================
// ЧЕШИРСКИЙ СКЕЛЕТ — кошачий череп, улыбка шире головы, полосатый хвост
// =============================================================================
export function buildCheshireSkeleton(k) {
  const root = k.group(null, null, null, 'cheshire_skeleton');
  const bone = k.mat(0xd8ceac);
  const oldBone = k.mat(0x8b8978);
  const stripeA = k.mat(0x6b2a83);
  const stripeB = k.mat(0xd9709e);
  const socket = k.mat(0x120818);
  const grin = k.glow(0xc8ff83);
  const eyeGlow = k.glow(0xf4ff9a);
  const rig = {};

  // Таз, позвоночник, рёбра.
  k.box(0.44, 0.18, 0.24, bone, [0, 0.76, 0], null, root);
  for (const s of [-1, 1]) k.cyl(0.1, 0.06, 0.12, 5, oldBone, [s * 0.14, 0.7, 0], [0, 0, s * 0.5], root);
  for (let i = 0; i < 7; i += 1) {
    k.cyl(0.07 - i * 0.002, 0.08, 0.07, 5, i % 2 ? oldBone : bone, [0, 0.9 + i * 0.1, 0.06], null, root);
  }
  for (let i = 0; i < 5; i += 1) {
    const r = 0.25 - Math.abs(i - 1.5) * 0.025;
    k.torus(r, 0.028, 3, 7, PI * 1.25, bone, [0, 1.12 + i * 0.1, -0.01], [PI / 2, 0, PI * 1.12], root, [1, 0.72, 1]);
  }
  k.box(0.05, 0.36, 0.04, bone, [0, 1.3, -0.2], null, root);                       // грудина
  k.box(0.56, 0.05, 0.08, oldBone, [0, 1.6, 0.02], null, root);                    // ключицы
  // Полосатый шарф-лохмотья (память о шерсти).
  k.torus(0.16, 0.06, 4, 7, PI * 2, stripeA, [0, 1.64, 0], [PI / 2, 0, 0], root);
  k.torus(0.17, 0.03, 3, 7, PI * 2, stripeB, [0, 1.66, 0], [PI / 2, 0, 0], root);
  k.box(0.1, 0.42, 0.03, stripeA, [0.12, 1.42, -0.18], [0.1, 0, 0.2], root);
  for (let i = 0; i < 3; i += 1) k.box(0.105, 0.04, 0.032, stripeB, [0.12 + 0.025 * i, 1.55 - i * 0.12, -0.185], [0.1, 0, 0.2], root);

  // Хвост из позвонков, полосатый, закрученный вопросом.
  const tail = k.keep(k.group([0, 0.78, 0.14], null, root, 'tail'));
  let px = 0; let py = 0; let pz = 0;
  for (let i = 0; i < 16; i += 1) {
    const a = i * 0.22;
    px = Math.sin(a * 0.6) * 0.12;
    py = i * 0.075 - Math.max(0, i - 10) * 0.05;
    pz = Math.sin(Math.min(a, PI * 0.9)) * 0.42 + Math.max(0, i - 10) * -0.05;
    k.sphere(0.055 - i * 0.0018, 5, 3, i % 2 ? stripeA : stripeB, [px, py, pz], null, tail, [1, 0.8, 1]);
  }
  k.cone(0.05, 0.14, 4, bone, [px, py + 0.08, pz - 0.04], [-0.6, 0, 0], tail);

  // Голова (качается по Z в классе). Кошачий череп с ушами-костями.
  rig.head = k.group([0, 1.85, 0], null, root, 'head');
  k.sphere(0.3, 7, 5, bone, [0, 0.02, 0.02], null, rig.head, [1.08, 0.88, 1]);
  k.box(0.28, 0.12, 0.2, bone, [0, -0.1, -0.18], null, rig.head);                   // морда
  for (const s of [-1, 1]) {
    k.cone(0.11, 0.24, 4, bone, [s * 0.18, 0.26, 0.02], [0, 0, -s * 0.35], rig.head);
    k.cone(0.06, 0.15, 4, stripeB, [s * 0.18, 0.24, -0.03], [0, 0, -s * 0.35], rig.head);
    k.box(0.12, 0.1, 0.04, socket, [s * 0.11, 0.03, -0.27], [0, s * 0.25, 0], rig.head);
    k.box(0.035, 0.07, 0.03, eyeGlow, [s * 0.11, 0.03, -0.29], [0, s * 0.25, 0], rig.head); // вертикальные зрачки
    k.box(0.04, 0.03, 0.03, socket, [s * 0.03, -0.06, -0.29], null, rig.head);           // ноздри
  }
  // Верхний ряд улыбки — шире черепа, дугой.
  for (let i = 0; i < 11; i += 1) {
    const a = -1.15 + i * 0.23;
    k.box(0.045, 0.06, 0.03, grin, [Math.sin(a) * 0.3, -0.14, -Math.cos(a) * 0.24], [0, -a, 0], rig.head);
  }
  // Челюсть: пивот на y=1.63 (класс двигает его по Y).
  rig.jaw = k.group([0, 1.63, 0], null, root, 'jaw');
  k.torus(0.24, 0.035, 3, 9, PI, bone, [0, 0, -0.04], [PI / 2, 0, PI], rig.jaw, [1.2, 1, 1]);
  for (let i = 0; i < 11; i += 1) {
    const a = -1.15 + i * 0.23;
    k.box(0.045, 0.06, 0.03, grin, [Math.sin(a) * 0.29, 0.045, -Math.cos(a) * 0.23 - 0.02], [0, -a, 0], rig.jaw);
  }

  // Руки-кости с когтистыми кистями (класс машет ими по Z).
  const makeArm = (x, dir) => {
    const arm = k.group([x, 1.48, 0], null, root);
    k.sphere(0.06, 5, 3, oldBone, null, null, arm);
    k.cyl(0.04, 0.045, 0.48, 5, bone, [dir * 0.05, -0.23, 0], [0, 0, dir * 0.22], arm);
    k.sphere(0.045, 5, 3, oldBone, [dir * 0.1, -0.47, 0], null, arm);
    k.cyl(0.03, 0.035, 0.4, 5, bone, [dir * 0.15, -0.66, -0.03], [0.2, 0, dir * -0.25], arm);
    const palm = k.group([dir * 0.2, -0.88, -0.07], null, arm);
    k.box(0.08, 0.07, 0.05, bone, null, null, palm);
    for (let f = 0; f < 4; f += 1) k.cone(0.012, 0.14, 3, bone, [(f - 1.5) * 0.022, -0.09, -0.01], [PI - 0.15, 0, (f - 1.5) * 0.12], palm);
    return arm;
  };
  rig.leftHand = makeArm(-0.34, -1);
  rig.rightHand = makeArm(0.34, 1);

  // Ноги: кошачьи, с пяткой-«коленом» назад.
  for (const s of [-1, 1]) {
    k.cyl(0.045, 0.05, 0.42, 5, bone, [s * 0.15, 0.5, 0], [0.18, 0, 0], root);
    k.sphere(0.045, 5, 3, oldBone, [s * 0.15, 0.3, 0.04], null, root);
    k.cyl(0.035, 0.04, 0.3, 5, oldBone, [s * 0.15, 0.15, 0.02], [-0.3, 0, 0], root);
    k.box(0.12, 0.05, 0.22, bone, [s * 0.15, 0.025, -0.08], null, root);
    for (let f = 0; f < 3; f += 1) k.cone(0.015, 0.06, 3, bone, [s * 0.15 + (f - 1) * 0.035, 0.02, -0.21], [-PI / 2, 0, 0], root);
  }

  rig.grinLight = k.light(0xb7f675, 1.7, 3.6, [0, 1.65, -0.45], root);
  return { root, rig };
}

// =============================================================================
// ШЛЯПНИК-ХРОНОЛОГ (+ Бродячий Шляпник, Бродячий Торговец)
// =============================================================================
const HATTER_PALETTES = {
  default: { rust: 0x6e4a38, brass: 0x97793f, felt: 0x3c2b52, bone: 0xcabfa4, coat: 0x2d3a4a, tie: 0xb0284a, light: 0xe8b25f },
  night: { rust: 0x3e2c2a, brass: 0x6f6a8a, felt: 0x16121f, bone: 0xa8a2b8, coat: 0x1b1a2a, tie: 0x5b3cff, light: 0x8f7cff },
  trader: { rust: 0x6b4a2a, brass: 0xb08a40, felt: 0x5a2f22, bone: 0xd2c2a0, coat: 0x3f4a2a, tie: 0xd98a2b, light: 0xffb45f },
};

export function buildHatter(k, { variant = 'default' } = {}) {
  const P = HATTER_PALETTES[variant] ?? HATTER_PALETTES.default;
  const root = k.group(null, null, null, `hatter_${variant}`);
  const rust = k.mat(P.rust);
  const brass = k.mat(P.brass);
  const felt = k.mat(P.felt);
  const bone = k.mat(P.bone);
  const coat = k.mat(P.coat);
  const coatDrape = k.mat(P.coat, { side: 2, key: 'drape' });
  const tie = k.mat(P.tie);
  const white = k.mat(0xe8e0d0);
  const ink = k.mat(0x120c16);
  const eye = k.glow(variant === 'night' ? 0xb7a8ff : 0xffe08a);
  const rig = { gears: [] };

  // Ноги-штыри в гетрах, острые туфли.
  for (const s of [-1, 1]) {
    k.cyl(0.045, 0.06, 1.25, 5, rust, [s * 0.14, 0.64, 0], null, root);
    k.cyl(0.07, 0.07, 0.22, 5, white, [s * 0.14, 0.16, 0], null, root);
    k.box(0.1, 0.07, 0.3, ink, [s * 0.14, 0.035, -0.08], null, root);
    k.cone(0.045, 0.14, 4, ink, [s * 0.14, 0.05, -0.28], [-PI / 2 - 0.3, 0, 0], root);
  }
  // Фалды фрака сзади.
  k.drape(0.3, 0.36, 0.95, 6, -PI * 0.4, PI * 0.8, coatDrape, [0, 1.28, 0.02], [0.1, 0, 0], root);
  k.tatters(0.36, 0.82, 2, 0.25, 0.3, 0.14, coat, root, { arc: PI * 0.5, start: -PI * 0.25, tilt: 0.12 });

  // Тело: стопка шестерёнок (вращаются классом).
  const gearSpecs = [{ radius: 0.34, y: 1.42, teeth: 8 }, { radius: 0.27, y: 1.74, teeth: 7 }, { radius: 0.31, y: 2.04, teeth: 8 }];
  for (const spec of gearSpecs) {
    const gear = k.keep(k.group([0, spec.y, 0], null, root));
    k.gear(spec.radius, 0.16, spec.teeth, rust, brass, null, null, gear, 'y');
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * PI * 2 + 0.4;
      k.cyl(0.045, 0.045, 0.17, 5, ink, [Math.cos(a) * spec.radius * 0.6, 0, Math.sin(a) * spec.radius * 0.6], null, gear);
    }
    root.add(gear);
    rig.gears.push(gear);
  }
  // Часовое сердце в центре стопки.
  k.cyl(0.12, 0.12, 0.8, 6, brass, [0, 1.73, 0], null, root);
  // Воротник-стойка и гигантский галстук-бабочка.
  k.cyl(0.13, 0.2, 0.14, 6, white, [0, 2.22, 0], null, root);
  for (const s of [-1, 1]) k.cone(0.1, 0.22, 4, tie, [s * 0.12, 2.2, -0.16], [0, 0, s * PI / 2], root, [1, 1, 0.5]);
  k.box(0.07, 0.07, 0.06, tie, [0, 2.2, -0.17], null, root);
  // Руки: левая с чашкой, правая с карманными часами на цепочке.
  for (const s of [-1, 1]) {
    k.box(0.08, 0.5, 0.08, coat, [s * 0.38, 1.98, -0.04], [0.3, 0, s * 0.35], root);
    k.box(0.07, 0.44, 0.07, coat, [s * 0.47, 1.66, -0.22], [1.1, 0, s * 0.1], root);
    k.box(0.07, 0.07, 0.07, white, [s * 0.48, 1.56, -0.42], null, root);
  }
  k.cyl(0.07, 0.05, 0.08, 6, white, [-0.48, 1.64, -0.44], null, root);
  k.cyl(0.11, 0.11, 0.015, 7, white, [-0.48, 1.6, -0.44], null, root);
  k.torus(0.03, 0.01, 3, 5, PI * 2, white, [-0.55, 1.64, -0.44], [0, PI / 2, 0], root);
  k.chain([0.48, 1.56, -0.44], [0.48, 1.3, -0.46], 3, brass, root, 0.02);
  k.cyl(0.07, 0.07, 0.025, 8, brass, [0.48, 1.24, -0.46], [PI / 2, 0, 0], root);
  k.cyl(0.055, 0.055, 0.03, 8, eye, [0.48, 1.24, -0.47], [PI / 2, 0, 0], root);

  // Худая шея и маленькая голова с безумной улыбкой.
  k.cyl(0.055, 0.07, 0.34, 5, bone, [0, 2.32, 0], null, root);
  k.sphere(0.2, 6, 5, bone, [0, 2.56, 0], null, root, [1, 1.05, 1]);
  k.box(0.08, 0.06, 0.02, eye, [-0.07, 2.6, -0.19], null, root);
  k.box(0.1, 0.09, 0.02, eye, [0.08, 2.6, -0.19], null, root);    // глаз навыкате
  k.box(0.2, 0.03, 0.02, ink, [0, 2.48, -0.185], [0, 0, 0.08], root);
  for (let i = 0; i < 5; i += 1) k.box(0.022, 0.025, 0.015, white, [(i - 2) * 0.035, 2.49 + i * 0.003, -0.19], null, root);
  k.cone(0.03, 0.1, 4, bone, [0, 2.54, -0.22], [-PI / 2, 0, 0], root);
  // Рыжие космы из-под шляпы.
  k.tatters(0.19, 2.7, 7, 0.12, 0.24, 0.07, k.mat(0xc8562a), root, { arc: PI * 1.2, start: -PI * 0.6, tilt: 0.25 });

  // ШЛЯПА (класс качает её пружиной): цилиндр-небоскрёб, лента, карточка 10/6.
  rig.hat = k.keep(k.group([0, 2.72, 0], null, root, 'hat'));
  k.cyl(0.46, 0.46, 0.06, 8, felt, null, null, rig.hat);
  k.cyl(0.24, 0.27, 1.05, 7, felt, [0, 0.55, 0], null, rig.hat);
  k.cyl(0.25, 0.25, 0.04, 7, felt, [0, 1.08, 0], [0, 0, 0], rig.hat, [1.05, 1, 1.05]);
  k.cyl(0.285, 0.285, 0.12, 7, brass, [0, 0.14, 0], null, rig.hat);
  k.box(0.14, 0.18, 0.02, white, [0.15, 0.26, -0.22], [0, -0.5, 0.15], rig.hat);
  k.box(0.08, 0.02, 0.01, ink, [0.15, 0.3, -0.232], [0, -0.5, 0.15], rig.hat);
  k.box(0.06, 0.02, 0.01, ink, [0.15, 0.24, -0.232], [0, -0.5, 0.15], rig.hat);
  k.gear(0.09, 0.03, 6, brass, rust, [-0.2, 0.18, -0.2], [0, 0.6, 0], rig.hat, 'z');

  if (variant === 'night') {
    // Ночной: фонарь-клетка на посохе, мотыльки.
    k.cyl(0.025, 0.025, 2.0, 5, ink, [-0.62, 1.0, -0.1], null, root);
    k.box(0.16, 0.2, 0.16, ink, [-0.62, 2.1, -0.1], null, root);
    k.box(0.12, 0.15, 0.17, eye, [-0.62, 2.1, -0.1], null, root);
  } else if (variant === 'trader') {
    // Торговец: короб за спиной с часами, склянками, свёртками.
    k.box(0.56, 0.7, 0.32, rust, [0, 1.75, 0.46], null, root);
    k.box(0.6, 0.06, 0.36, brass, [0, 2.1, 0.46], null, root);
    k.cyl(0.12, 0.12, 0.62, 6, k.mat(0x7a2e3a), [0, 2.22, 0.46], [0, 0, PI / 2], root);
    for (let i = 0; i < 3; i += 1) k.cyl(0.04, 0.05, 0.14, 5, k.glow([0x59f2d6, 0xff6a8a, 0xb26bff][i]), [-0.18 + i * 0.18, 1.5, 0.64], null, root);
    k.cyl(0.1, 0.1, 0.03, 8, brass, [0.2, 1.85, 0.63], [PI / 2, 0, 0], root);
    k.cyl(0.07, 0.07, 0.6, 5, k.mat(0x2a2030), [-0.36, 1.6, 0.46], null, root);
  }

  rig.tickLight = k.light(P.light, 1.6, 4.5, [0, 1.74, 0], root);
  return { root, rig };
}

// =============================================================================
// БЕЛЫЙ КРОЛИК — вытянутый временем палач с часами-приговором
// (масштаб 2.2 накладывает класс NemesisNPC)
// =============================================================================
export function buildWhiteRabbit(k) {
  const root = k.group(null, null, null, 'white_rabbit');
  const fur = k.mat(0xd9d2c8);
  const oldFur = k.mat(0xa8a098);
  const pink = k.mat(0xc98a94);
  const vest = k.mat(0x8f1622);
  const vestDark = k.mat(0x4a0c14);
  const stitch = k.mat(0x1a0a10);
  const goldM = k.mat(0xc9a35f);
  const gold = k.glow(0xffd27a);
  const redEye = k.glow(0xff2b3a);
  const rig = {};

  // Ноги-ходули: бедро назад, голень, длинная заячья ступня.
  for (const s of [-1, 1]) {
    k.cyl(0.1, 0.08, 0.5, 5, fur, [s * 0.2, 0.82, 0.08], [-0.45, 0, 0], root);
    k.cyl(0.07, 0.055, 0.6, 5, oldFur, [s * 0.2, 0.36, 0.1], [0.3, 0, 0], root);
    k.box(0.15, 0.08, 0.56, fur, [s * 0.2, 0.04, -0.1], null, root);
    for (let f = 0; f < 3; f += 1) k.cone(0.018, 0.08, 3, stitch, [s * 0.2 + (f - 1) * 0.04, 0.03, -0.4], [-PI / 2, 0, 0], root);
  }
  k.sphere(0.13, 5, 4, fur, [0, 1.0, 0.36], null, root);                         // хвост-помпон
  // Вытянутый торс в жилете.
  k.cyl(0.3, 0.42, 1.5, 6, fur, [0, 1.15, 0], null, root);
  k.cyl(0.33, 0.39, 0.8, 6, vest, [0, 1.38, 0], null, root, [1, 1, 0.92]);
  k.box(0.16, 0.8, 0.05, fur, [0, 1.38, -0.33], null, root);                   // разрез жилета
  for (let i = 0; i < 4; i += 1) k.sphere(0.03, 4, 3, goldM, [0.11, 1.16 + i * 0.15, -0.33], null, root);
  k.box(0.62, 0.5, 0.42, oldFur, [0, 1.75, 0], null, root);
  k.box(0.64, 0.12, 0.44, vestDark, [0, 1.55, 0], null, root);
  // Рваное жабо.
  k.tatters(0.22, 2.02, 9, 0.1, 0.2, 0.08, k.mat(0xece4d8), root, { tilt: 0.5 });
  k.chain([0.11, 1.4, -0.34], [-0.15, 1.3, -0.34], 4, goldM, root, 0.018);

  // Узкая голова с плоской мордой, сшитый рот, усы.
  k.sphere(0.3, 7, 5, fur, [0, 2.25, 0], null, root, [0.85, 1.2, 0.95]);
  k.box(0.22, 0.18, 0.2, oldFur, [0, 2.16, -0.29], null, root);
  k.box(0.06, 0.04, 0.03, pink, [0, 2.22, -0.4], null, root);
  k.box(0.12, 0.012, 0.02, stitch, [0, 2.1, -0.395], null, root);
  for (let i = 0; i < 4; i += 1) k.box(0.01, 0.05, 0.02, stitch, [(i - 1.5) * 0.03, 2.1, -0.397], null, root);
  for (const s of [-1, 1]) {
    k.box(0.08, 0.05, 0.03, redEye, [s * 0.11, 2.31, -0.29], null, root);
    k.box(0.1, 0.02, 0.02, stitch, [s * 0.11, 2.36, -0.285], [0, 0, s * -0.35], root);   // злые брови-швы
    for (let w = 0; w < 2; w += 1) k.box(0.22, 0.008, 0.008, k.mat(0xf2ece0), [s * 0.2, 2.17 - w * 0.04, -0.36], [0, 0, s * (0.15 - w * 0.25)], root);
  }

  // Длинные ломаные уши (класс дёргает их по Z).
  const makeEar = (x, kink) => {
    const ear = k.keep(k.group([x, 2.5, 0], [0, 0, kink], root));
    k.box(0.12, 0.6, 0.05, fur, [0, 0.3, 0], null, ear);
    k.box(0.06, 0.5, 0.02, pink, [0, 0.3, -0.03], null, ear);
    const upper = k.group([0, 0.58, 0], [0, 0, -kink * 2.1], ear);
    k.box(0.1, 0.55, 0.045, oldFur, [0, 0.27, 0], null, upper);
    k.box(0.05, 0.42, 0.02, pink, [0, 0.25, -0.028], null, upper);
    k.box(0.12, 0.05, 0.06, stitch, [0, 0.0, 0], null, upper);            // шов на изломе
    return ear;
  };
  rig.leftEar = makeEar(-0.15, 0.34);
  rig.rightEar = makeEar(0.15, -0.52);

  // Свободная лапа до земли, с когтями.
  k.box(0.16, 0.7, 0.18, fur, [-0.5, 1.68, 0], [0, 0, 0.1], root);
  k.box(0.14, 0.7, 0.16, oldFur, [-0.58, 1.0, -0.02], [0, 0, 0.12], root);
  for (let f = 0; f < 4; f += 1) k.cone(0.02, 0.2, 3, stitch, [-0.62 + (f - 1.5) * 0.035, 0.56, -0.02], [PI, 0, (f - 1.5) * 0.15], root);

  // Лапа с часами-приговором.
  rig.watchArm = k.keep(k.group([0.52, 1.95, 0], [-0.7, 0, 0], root, 'watchArm'));
  k.box(0.16, 0.55, 0.18, fur, [0, -0.27, 0], null, rig.watchArm);
  k.box(0.14, 0.52, 0.16, oldFur, [0, -0.78, 0], null, rig.watchArm);
  k.box(0.18, 0.08, 0.2, vest, [0, -0.52, 0], null, rig.watchArm);
  rig.watch = k.keep(k.group([0, -1.05, -0.12], null, rig.watchArm, 'watch'));
  k.cyl(0.32, 0.32, 0.08, 10, goldM, null, [PI / 2, 0, 0], rig.watch);
  k.cyl(0.28, 0.28, 0.09, 10, gold, null, [PI / 2, 0, 0], rig.watch);
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * PI * 2;
    k.box(0.02, 0.05, 0.02, vestDark, [Math.sin(a) * 0.23, Math.cos(a) * 0.23, -0.05], [0, 0, -a], rig.watch);
  }
  k.box(0.04, 0.2, 0.02, redEye, [0, 0.07, -0.06], null, rig.watch);
  k.box(0.03, 0.14, 0.02, redEye, [0.05, -0.02, -0.06], [0, 0, 1.9], rig.watch);
  k.cyl(0.05, 0.05, 0.06, 6, goldM, [0, 0.34, 0], null, rig.watch);
  k.torus(0.05, 0.015, 3, 6, PI * 2, goldM, [0, 0.42, 0], null, rig.watch);
  rig.watchLight = k.light(0xffd27a, 3.2, 8, [0, -1.05, -0.3], rig.watchArm);
  return { root, rig };
}

// =============================================================================
// КОРОЛЕВА ЗЕРКАЛ — общая фигура для NPC-аудиенции и боевой формы
// =============================================================================
export function buildQueenFigure(k, { combat = false, tint = {} } = {}) {
  const root = k.group(null, null, null, combat ? 'queen_boss' : 'queen');
  const body = k.group(null, null, root, 'queen_body');
  const crimson = k.mat(tint.cloth ?? 0x8f1622);
  const crimsonDrape = k.mat(tint.cloth ?? 0x8f1622, { side: 2, key: 'drape' });
  const dark = k.mat(tint.rust ?? 0x2b0d16);
  const skin = k.mat(tint.skin ?? 0xe6d3ac);
  const gold = k.mat(0xc9a35f);
  const pinkM = k.mat(tint.armor ?? 0xffb7d2);
  const black = k.mat(0x120810);
  const mirror = k.mat(0xc8d8e8);
  const jewelGlow = k.glow(tint.eye ?? 0xff2b5a);
  const shardGlow = k.glow(0xffd6ea);
  const rig = {};

  // Ноги спрятаны под юбкой, но есть — чтобы шаг боевой формы «колыхал» подол.
  rig.leftLeg = k.group([-0.16, 0.6, 0], null, body);
  rig.rightLeg = k.group([0.16, 0.6, 0], null, body);
  for (const leg of [rig.leftLeg, rig.rightLeg]) {
    k.box(0.14, 0.5, 0.16, black, [0, -0.3, 0], null, leg);
    k.box(0.14, 0.1, 0.26, crimson, [0, -0.56, -0.08], null, leg);
  }
  // Юбка-колокол в три яруса с сердцами по подолу.
  k.cone(0.78, 1.25, 8, crimsonDrape, [0, 0.72, 0], null, body, null, true);
  k.cyl(0.79, 0.84, 0.12, 8, dark, [0, 0.07, 0], null, body, null, true);
  k.cone(0.6, 0.85, 8, dark, [0, 0.95, -0.02], null, body, [1, 1, 0.9], true);
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * PI * 2 + PI / 8;
    k.heart(0.16, i % 2 ? black : gold, [Math.sin(a) * 0.7, 0.28, Math.cos(a) * 0.7], [0, a + PI, 0], body, 0.02);
  }
  k.box(0.22, 0.95, 0.02, pinkM, [0, 0.6, -0.47], [0.56, 0, 0], body);       // передняя вставка по склону юбки
  // Корсет и пышные рукава.
  k.cyl(0.24, 0.2, 0.5, 6, crimson, [0, 1.42, 0], null, body, [1, 1, 0.75]);
  k.box(0.08, 0.48, 0.02, gold, [0, 1.42, -0.16], null, body);
  k.heart(0.14, jewelGlow, [0, 1.5, -0.17], null, body, 0.02);
  // Стоячий воротник-сердце за головой.
  const collar = k.group([0, 1.95, 0.14], [-0.2, 0, 0], body);
  k.heart(0.9, dark, null, null, collar, 0.03);
  k.heart(0.78, crimson, [0, 0.02, -0.02], null, collar, 0.02);
  // Голова: бледное лицо, алые губы, высокая причёска.
  const head = k.group([0, 1.86, 0], null, body, 'head');
  rig.head = head;
  k.cyl(0.06, 0.08, 0.16, 5, skin, [0, -0.1, 0], null, head);
  k.sphere(0.2, 6, 5, skin, [0, 0.1, 0], null, head, [0.95, 1.1, 1]);
  k.box(0.08, 0.03, 0.02, jewelGlow, [0, 0.0, -0.19], null, head);
  for (const s of [-1, 1]) {
    k.box(0.06, 0.025, 0.02, black, [s * 0.075, 0.13, -0.185], [0, 0, s * 0.25], head);
    k.box(0.04, 0.04, 0.01, pinkM, [s * 0.11, 0.05, -0.175], null, head);
  }
  k.sphere(0.2, 6, 4, black, [0, 0.24, 0.05], null, head, [1, 0.9, 1]);
  k.sphere(0.13, 6, 4, black, [0, 0.42, 0.08], null, head);
  // Корона из осколков зеркала.
  k.cyl(0.19, 0.17, 0.08, 8, gold, [0, 0.36, 0], null, head);
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * PI * 2;
    const tall = i % 2 === 0 ? 0.32 : 0.2;
    k.cone(0.045, tall, 4, i === 0 ? shardGlow : mirror, [Math.sin(a) * 0.17, 0.4 + tall / 2, -Math.cos(a) * 0.17], [Math.cos(a) * -0.15, 0, Math.sin(a) * -0.15], head);
  }
  k.heart(0.07, jewelGlow, [0, 0.46, -0.19], null, head, 0.02);

  // Руки: пышное плечо-фонарь, длинная перчатка.
  const makeArm = (x) => {
    const arm = k.group([x, 1.62, 0], null, body);
    k.sphere(0.15, 6, 4, crimson, [0, -0.04, 0], null, arm, [1, 1.1, 1]);
    k.box(0.12, 0.3, 0.12, pinkM, [0, -0.28, 0], null, arm);
    k.box(0.1, 0.32, 0.1, black, [0, -0.55, 0], null, arm);
    k.box(0.09, 0.1, 0.09, black, [0, -0.74, 0], null, arm);
    arm.hand = k.group([0, -0.74, 0], null, arm);
    return arm;
  };
  rig.leftArm = makeArm(-0.34);
  rig.weaponArm = makeArm(0.34);
  // Скипетр-сердце.
  const sceptre = k.group([0, -0.74, -0.04], combat ? [0, 0, 0] : [0.15, 0, 0], rig.weaponArm);
  k.cyl(0.025, 0.03, 1.2, 5, gold, [0, 0.38, 0], null, sceptre);
  k.sphere(0.05, 5, 3, gold, [0, -0.22, 0], null, sceptre);
  k.torus(0.1, 0.02, 3, 7, PI * 2, gold, [0, 1.06, 0], null, sceptre);
  const jewel = k.keep(k.group([0, 1.06, 0], null, sceptre, 'jewel'));
  k.heart(0.18, jewelGlow, null, null, jewel, 0.06);
  if (combat) rig.weaponArm.rotation.set(-0.2, 0, 0.12);
  else {
    rig.weaponArm.rotation.set(0.1, 0, 0.18);
    rig.leftArm.rotation.set(-0.4, 0, -0.3);
  }

  // Осколки зеркал на орбите вокруг Королевы.
  const orbit = k.keep(k.group([0, 1.5, 0], null, body, 'orbit'));
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * PI * 2;
    k.oct(0.09, i % 2 ? mirror : shardGlow, [Math.cos(a) * 0.95, Math.sin(i * 1.7) * 0.35, Math.sin(a) * 0.95], [0, a, 0.3], orbit, [0.5, 1.6, 0.15]);
  }

  // Боевая форма строится в масштабе бойца (~2.3 м, её дальше растит scale
  // босса); NPC-аудиенция — величественнее, как прежняя модель (≈2.9 м).
  if (!combat) body.scale.setScalar(1.26);
  if (!combat) rig.aura = k.light(0xff2b5a, 2.6, 7, [0, 2.0, 0], root);
  return {
    root, rig,
    animate(delta, time) {
      jewel.rotation.y = time * 1.8;
      orbit.rotation.y = time * 0.6;
      if (rig.aura) rig.aura.intensity = 2.6 + Math.sin(time * 2.6) * 0.7;
    },
  };
}

// =============================================================================
// СТАРЫЙ ЧАСОВЩИК — сгорбленный мастер с лупой и маятником
// =============================================================================
export function buildClockmaker(k) {
  const root = k.group(null, null, null, 'clockmaker');
  const brass = k.mat(0x8a6a3c);
  const coat = k.mat(0x2f4d55);
  const coatDrape = k.mat(0x2f4d55, { side: 2, key: 'drape' });
  const bone = k.mat(0xcabfa4);
  const beard = k.mat(0xe2dccf);
  const apron = k.mat(0x5a3a28);
  const ink = k.mat(0x1a1410);
  const lens = k.glow(0x59f2d6);
  const warmGlow = k.glow(0xffd27a);

  for (const s of [-1, 1]) {
    k.cyl(0.06, 0.07, 0.8, 5, ink, [s * 0.13, 0.45, 0], null, root);
    k.box(0.13, 0.08, 0.26, apron, [s * 0.13, 0.04, -0.06], null, root);
  }
  // Сгорбленный торс в длинном сюртуке.
  const torso = k.group([0, 1.2, 0], [0.22, 0, 0], root);
  k.cyl(0.3, 0.38, 0.8, 6, coat, null, null, torso);
  k.box(0.42, 0.7, 0.04, apron, [0, -0.15, -0.3], [0.1, 0, 0], torso);
  for (let i = 0; i < 3; i += 1) k.box(0.03, 0.14, 0.03, i === 1 ? brass : k.mat(0x8a9aa0), [-0.1 + i * 0.1, -0.06, -0.34], null, torso);
  k.drape(0.38, 0.46, 0.8, 7, PI * 1.2, PI * 1.6, coatDrape, [0, 0.58, 0], null, root);
  // Часы-горб на спине.
  k.box(0.4, 0.46, 0.18, brass, [0, 1.4, 0.36], [0.2, 0, 0], root);
  k.cyl(0.15, 0.15, 0.03, 10, bone, [0, 1.44, 0.46], [PI / 2 + 0.2, 0, 0], root);
  k.box(0.02, 0.1, 0.01, ink, [0, 1.47, 0.48], [0.2, 0, 0], root);
  // Голова: лысина, борода-клин, лупа-окуляр на обруче.
  const head = k.group([0, 1.9, -0.18], null, root);
  k.sphere(0.22, 6, 5, bone, null, null, head);
  k.cone(0.17, 0.42, 5, beard, [0, -0.25, -0.08], [PI + 0.25, 0, 0], head);
  for (const s of [-1, 1]) k.box(0.12, 0.05, 0.04, beard, [s * 0.09, -0.06, -0.2], [0, 0, s * 0.3], head);  // усы
  k.box(0.5, 0.05, 0.06, brass, [0, 0.08, 0], null, head);
  k.torus(0.22, 0.025, 3, 8, PI * 2, brass, [0, 0.08, 0], [PI / 2, 0, 0], head);
  k.cyl(0.07, 0.07, 0.14, 6, brass, [0.09, 0.03, -0.25], [PI / 2, 0, 0], head);
  const monocle = k.keep(k.group([0.09, 0.03, -0.33], null, head, 'monocle'));
  k.torus(0.08, 0.02, 4, 8, PI * 2, lens, null, null, monocle);
  k.box(0.04, 0.03, 0.02, ink, [-0.09, 0.03, -0.21], null, head);
  // Колпак-цилиндр с часами-кокардой.
  k.cyl(0.18, 0.21, 0.32, 7, brass, [0, 0.32, 0.02], null, head);
  k.cyl(0.3, 0.3, 0.04, 8, brass, [0, 0.17, 0.02], null, head);
  // Руки, трость, маятник.
  for (const s of [-1, 1]) {
    k.box(0.11, 0.42, 0.11, coat, [s * 0.38, 1.42, -0.12], [0.5, 0, s * 0.25], root);
    k.box(0.1, 0.36, 0.1, coat, [s * 0.44, 1.18, -0.34], [1.1, 0, 0], root);
    k.box(0.08, 0.08, 0.08, bone, [s * 0.44, 1.1, -0.5], null, root);
  }
  k.cyl(0.025, 0.025, 1.12, 5, ink, [-0.44, 0.56, -0.52], null, root);
  k.torus(0.05, 0.02, 3, 6, PI, ink, [-0.4, 1.12, -0.52], [0, 0, 0], root);
  const pendulum = k.keep(k.group([0.44, 1.08, -0.52], null, root, 'pendulum'));
  k.cyl(0.012, 0.012, 0.5, 3, brass, [0, -0.25, 0], null, pendulum);
  k.sphere(0.07, 6, 4, warmGlow, [0, -0.52, 0], null, pendulum);
  const light = k.light(0xe8b25f, 1.6, 4.2, [0, 1.7, 0], root);
  return {
    root, rig: { light },
    animate(delta, time) {
      pendulum.rotation.z = Math.sin(time * 2.4) * 0.42;
      monocle.rotation.y = time * 0.7;
    },
  };
}

// =============================================================================
// СТРАННИЦА МИРА — путница в слоёном плаще, посох с парящей картой
// =============================================================================
export function buildWanderer(k) {
  const root = k.group(null, null, null, 'wanderer');
  const teal = k.mat(0x2f5d55);
  const tealDrape = k.mat(0x2f5d55, { side: 2, key: 'drape' });
  const dark = k.mat(0x1c2f33);
  const darkDrape = k.mat(0x1c2f33, { side: 2, key: 'drape' });
  const skin = k.mat(0xbfae90);
  const leather = k.mat(0x6b4a32);
  const scarf = k.mat(0xb0784a);
  const paper = k.mat(0xe8dcc0);
  const cardGlow = k.glow(0xffe9a0);
  const eye = k.glow(0x59f2d6);

  for (const s of [-1, 1]) k.box(0.13, 0.12, 0.26, leather, [s * 0.12, 0.06, -0.06], null, root);
  k.cone(0.55, 1.5, 7, tealDrape, [0, 0.82, 0], null, root, [1, 1, 0.9], true);
  k.tatters(0.55, 0.12, 12, 0.03, 0.12, 0.14, teal, root, { tilt: 0.1 });
  k.cone(0.48, 0.9, 7, darkDrape, [0, 1.3, 0.02], null, root, [1, 1, 0.9], true);   // накидка
  k.tatters(0.42, 0.88, 9, 0.06, 0.2, 0.14, dark, root, { tilt: 0.1 });
  // Шарф с длинным хвостом за спиной.
  k.torus(0.16, 0.06, 4, 7, PI * 2, scarf, [0, 1.52, 0], [PI / 2, 0, 0], root);
  k.box(0.12, 0.6, 0.03, scarf, [-0.12, 1.22, 0.24], [-0.3, 0, 0.15], root);
  // Сумка через плечо, свиток карты.
  k.box(0.06, 0.8, 0.05, leather, [0, 1.2, -0.16], [0, 0, 0.6], root);
  k.box(0.26, 0.22, 0.12, leather, [-0.3, 0.86, -0.12], [0, 0.3, 0], root);
  k.cyl(0.04, 0.04, 0.3, 6, paper, [-0.3, 1.0, -0.05], [0, 0, PI / 2 - 0.3], root);
  // Капюшон с лицом в тени.
  k.cone(0.34, 0.55, 7, dark, [0, 1.88, 0.04], [-0.15, 0, 0], root);
  k.sphere(0.32, 7, 4, dark, [0, 1.7, 0.03], null, root, [1, 0.9, 1]);
  k.sphere(0.19, 6, 5, skin, [0, 1.68, -0.12], null, root);
  for (const s of [-1, 1]) k.box(0.045, 0.02, 0.02, eye, [s * 0.065, 1.7, -0.3], null, root);
  k.box(0.1, 0.18, 0.04, k.mat(0x3a2a20), [0.14, 1.6, -0.18], [0, 0, -0.2], root);   // прядь
  // Рука и посох.
  k.box(0.1, 0.5, 0.1, teal, [0.42, 1.25, -0.06], [0.2, 0, 0.35], root);
  k.box(0.08, 0.08, 0.08, skin, [0.52, 1.02, -0.14], null, root);
  k.cyl(0.035, 0.035, 1.8, 5, dark, [0.55, 0.95, -0.14], null, root);
  k.torus(0.1, 0.02, 3, 6, PI * 1.6, leather, [0.55, 1.88, -0.14], [0, PI / 2, 0], root);
  const card = k.keep(k.group([0.55, 2.02, -0.14], null, root, 'card'));
  k.box(0.17, 0.25, 0.02, paper, null, null, card);
  k.box(0.13, 0.2, 0.025, cardGlow, null, null, card);
  k.light(0x59f2d6, 1.1, 3.4, [0, 1.4, 0], root);
  return { root, rig: {}, animate(delta, time) { card.rotation.y = time * 1.3; card.position.y = 2.02 + Math.sin(time * 1.8) * 0.05; } };
}

// =============================================================================
// БЕЗУМНЫЙ САДОВНИК — красит белые розы красным, гигантский секатор
// =============================================================================
export function buildGardener(k) {
  const root = k.group(null, null, null, 'gardener');
  const coat = k.mat(0x33512e);
  const apron = k.mat(0x51345f);
  const skin = k.mat(0x9f8a6e);
  const straw = k.mat(0x8a6a3c);
  const strawDark = k.mat(0x5a4426);
  const steel = k.mat(0xa4b6bf);
  const wood = k.mat(0x4a3020);
  const paint = k.glow(0xff2a4a);
  const whiteRose = k.mat(0xece4d8);
  const flower = k.glow(0xff5a7a);

  for (const s of [-1, 1]) {
    k.cyl(0.07, 0.08, 0.6, 5, coat, [s * 0.15, 0.32, 0], null, root);
    k.box(0.15, 0.12, 0.3, wood, [s * 0.15, 0.06, -0.06], null, root);
  }
  k.cyl(0.34, 0.48, 1.0, 6, coat, [0, 1.0, 0], null, root);
  k.box(0.52, 0.86, 0.06, apron, [0, 0.86, -0.3], [-0.12, 0, 0], root);
  k.box(0.18, 0.14, 0.04, k.mat(0x3a2440), [0.1, 0.72, -0.36], [-0.12, 0, 0], root);   // карман
  for (let i = 0; i < 4; i += 1) k.box(0.05, 0.05, 0.01, paint, [-0.18 + i * 0.1, 0.5 + (i % 2) * 0.24, -0.37], [-0.12, 0, i], root); // кляксы
  k.cyl(0.3, 0.34, 0.14, 6, coat, [0, 1.55, 0], null, root);
  // Голова: вытянутое лицо, длинный нос, соломенная шляпа с розами.
  const head = k.group([0, 1.78, 0], null, root);
  k.sphere(0.24, 6, 5, skin, null, null, head, [0.9, 1.15, 0.95]);
  k.cone(0.05, 0.2, 4, skin, [0, -0.02, -0.28], [-PI / 2, 0, 0], head);
  for (const s of [-1, 1]) k.box(0.06, 0.04, 0.02, k.mat(0x1a1410), [s * 0.08, 0.06, -0.21], null, head);
  k.box(0.14, 0.03, 0.02, k.mat(0x1a1410), [0, -0.12, -0.21], [0, 0, 0.15], head);
  k.cyl(0.46, 0.48, 0.06, 8, straw, [0, 0.2, 0], [0.08, 0, 0], head);
  k.cyl(0.22, 0.26, 0.24, 7, straw, [0, 0.33, 0], null, head);
  k.cyl(0.265, 0.265, 0.06, 7, strawDark, [0, 0.25, 0], null, head);
  for (let i = 0; i < 3; i += 1) {
    const a = -0.6 + i * 0.6;
    k.dodeca(0.07, i === 1 ? whiteRose : flower, [Math.sin(a) * 0.27, 0.3, -Math.cos(a) * 0.27], null, head);
  }
  // Руки: правая — секатор, левая — ведро краски.
  for (const s of [-1, 1]) {
    k.box(0.12, 0.5, 0.12, coat, [s * 0.46, 1.32, -0.06], [0.3, 0, s * 0.3], root);
    k.box(0.11, 0.4, 0.11, coat, [s * 0.52, 1.02, -0.24], [0.9, 0, 0], root);
    k.box(0.09, 0.09, 0.09, skin, [s * 0.52, 0.94, -0.4], null, root);
  }
  const shears = k.keep(k.group([0.52, 0.94, -0.42], null, root, 'shears'));
  const bladeA = k.keep(k.group(null, [0, 0, 0.25], shears));
  const bladeB = k.keep(k.group(null, [0, 0, -0.25], shears));
  for (const [g, s] of [[bladeA, 1], [bladeB, -1]]) {
    k.box(0.04, 0.3, 0.04, wood, [0, 0.12, 0.06], null, g);
    k.cone(0.06, 0.62, 4, steel, [0, -0.32, 0], [PI, 0, 0], g, [1, 1, 0.35]);
    k.torus(0.05, 0.015, 3, 6, PI * 2, wood, [s * 0.03, 0.3, 0.06], null, g);
  }
  // Ведро краски с подтёками.
  const bucket = k.group([-0.52, 0.74, -0.42], null, root);
  k.cyl(0.12, 0.1, 0.2, 7, wood, null, null, bucket);
  k.cyl(0.11, 0.11, 0.01, 7, paint, [0, 0.09, 0], null, bucket);
  k.torus(0.12, 0.012, 3, 6, PI, steel, [0, 0.14, 0], [0, 0, 0], bucket);
  for (let i = 0; i < 3; i += 1) k.box(0.025, 0.06 + i * 0.03, 0.01, paint, [Math.sin(i * 2) * 0.12, 0.04 - i * 0.02, -Math.cos(i * 2) * 0.12], [0, i * 2, 0], bucket);
  k.cyl(0.015, 0.015, 0.4, 4, wood, [0.04, 0.2, 0], [0, 0, 0.3], bucket);   // кисть
  k.box(0.05, 0.08, 0.03, paint, [0.1, 0.4, 0], [0, 0, 0.3], bucket);
  return {
    root, rig: {},
    animate(delta, time) {
      const snip = Math.max(0, Math.sin(time * 1.6)) * 0.3;
      bladeA.rotation.z = 0.06 + snip;
      bladeB.rotation.z = -0.06 - snip;
      shears.rotation.x = Math.sin(time * 1.1) * 0.18;
    },
  };
}

// =============================================================================
// ШЕПЧУЩИЙ КАМЕНЬ — груда валунов с россыпью глаз, рунами и мхом
// =============================================================================
export function buildWhisperingStone(k) {
  const root = k.group(null, null, null, 'whispering_stone');
  const rock = k.mat(0x3c343f);
  const rockOld = k.mat(0x2a242e);
  const moss = k.mat(0x2f4a33);
  const eyeMat = k.glow(0x8dffb0, { key: 'stone-eyes' });
  const rune = k.glow(0x6bffb8);
  const mouth = k.glow(0x3f9a6a);

  k.ico(0.85, rock, [0, 0.72, 0], [0.2, 0.5, 0], root, [1.2, 0.95, 1]);
  k.ico(0.55, rockOld, [0.25, 1.35, 0.1], [0.6, 0.2, 0.3], root);
  k.ico(0.32, rock, [-0.22, 1.74, -0.08], [0.1, 0.9, 0.2], root);
  k.ico(0.28, rockOld, [-0.72, 0.3, -0.3], null, root);
  k.ico(0.22, rockOld, [0.78, 0.22, -0.2], [0.4, 0, 0], root);
  // Мох шапками и свисающими прядями.
  k.dome(0.6, 7, 2, PI / 2.6, moss, [0.1, 1.1, 0.12], [0.3, 0, -0.2], root, [1.2, 0.5, 1]);
  k.dome(0.3, 6, 2, PI / 2.6, moss, [-0.22, 1.98, -0.06], null, root, [1, 0.5, 1]);
  k.tatters(0.6, 1.1, 7, 0.15, 0.4, 0.07, moss, root, { arc: PI * 1.2, start: PI * 0.4, tilt: 0.3 });
  // Рот-трещина, шепчущий светом.
  k.box(0.5, 0.06, 0.04, mouth, [0, 0.6, -0.84], [0, 0, 0.08], root);
  for (let i = 0; i < 4; i += 1) k.box(0.05, 0.1, 0.05, rockOld, [-0.18 + i * 0.12, 0.62, -0.85], null, root);
  // Руны по бокам.
  const runes = [[-0.62, 0.9, -0.5, 0.6], [0.7, 0.86, -0.42, -0.7], [0.36, 1.5, -0.38, -0.2]];
  for (const [x, y, z, ry] of runes) {
    const g = k.group([x, y, z], [0, ry, 0], root);
    k.box(0.03, 0.18, 0.02, rune, null, null, g);
    k.box(0.12, 0.03, 0.02, rune, [0, 0.04, 0], [0, 0, 0.5], g);
    k.box(0.1, 0.03, 0.02, rune, [0, -0.05, 0], [0, 0, -0.5], g);
  }
  // Глаза россыпью — камень смотрит сразу во все стороны.
  const eyeSpots = [[-0.32, 0.92, -0.78], [0.22, 0.98, -0.8], [0.4, 1.46, -0.42], [-0.2, 1.8, -0.36], [0.7, 0.5, -0.56], [-0.7, 0.62, -0.5], [0.05, 1.28, -0.5]];
  for (const [x, y, z] of eyeSpots) {
    k.sphere(0.075, 5, 4, rockOld, [x, y, z + 0.03], null, root, [1.3, 0.8, 0.6]);
    k.sphere(0.045, 4, 3, eyeMat, [x, y, z], null, root);
  }
  const breath = k.light(0x7dffa0, 1.3, 4, [0, 1.1, -0.4], root);
  return {
    root, rig: {},
    animate(delta, time) {
      eyeMat.color.setHSL(0.35 + Math.sin(time * 0.7) * 0.06, 1, 0.72);
      breath.intensity = 1.3 + Math.sin(time * 1.9) * 0.4;
    },
  };
}

// =============================================================================
// ШЕПОТ СПОР — грибной шаман в костяной маске
// =============================================================================
export function buildSporeShaman(k) {
  const root = k.group(null, null, null, 'spore_shaman');
  const robe = k.mat(0x4a2f55);
  const robeDrape = k.mat(0x4a2f55, { side: 2, key: 'drape' });
  const bone = k.mat(0xd8ceac);
  const capMat = k.mat(0x6b2a83);
  const gill = k.mat(0xc9a0d8);
  const spot = k.mat(0xe8dcc0);
  const rope = k.mat(0x6b5a46);
  const spore = k.glow(0x8dffb0);
  const shroomGlow = k.glow(0xd7ff7a);

  k.cone(0.5, 1.45, 7, robeDrape, [0, 0.78, 0], null, root, null, true);
  k.tatters(0.5, 0.12, 12, 0.04, 0.16, 0.12, robe, root, { tilt: 0.1 });
  k.cone(0.36, 0.5, 6, robe, [0, 1.38, 0], null, root, null, true);
  k.torus(0.26, 0.03, 3, 7, PI * 2, rope, [0, 1.05, 0], [PI / 2, 0, 0], root);
  // Пояс с подвешенными грибочками-светлячками.
  for (let i = 0; i < 5; i += 1) {
    const a = -1.2 + i * 0.6;
    const x = Math.sin(a) * 0.28; const z = -Math.cos(a) * 0.28;
    k.cyl(0.012, 0.012, 0.12, 3, rope, [x, 0.98, z], null, root);
    k.dome(0.05, 5, 2, PI / 2, shroomGlow, [x, 0.9, z], null, root);
  }
  // Голова: череп, костяная маска, огромная шляпка с пятнами и пластинами.
  k.sphere(0.22, 6, 5, bone, [0, 1.7, 0], null, root);
  k.box(0.28, 0.34, 0.08, bone, [0, 1.68, -0.18], null, root);
  for (const s of [-1, 1]) k.box(0.07, 0.04, 0.02, spore, [s * 0.07, 1.72, -0.225], null, root);
  for (let i = 0; i < 3; i += 1) k.box(0.02, 0.08, 0.02, k.mat(0x2a1a2e), [(i - 1) * 0.05, 1.58, -0.225], null, root);
  k.dome(0.5, 8, 3, PI / 2.2, capMat, [0, 1.78, 0], null, root, [1, 0.8, 1]);
  k.cyl(0.47, 0.2, 0.06, 8, gill, [0, 1.8, 0], null, root);
  const spots = [[0.2, 2.1, -0.2], [-0.25, 2.06, -0.1], [0.05, 2.18, 0.15], [-0.1, 2.12, -0.3], [0.3, 2.0, 0.2]];
  for (const [x, y, z] of spots) k.sphere(0.05, 4, 3, spot, [x, y, z], null, root, [1, 0.4, 1]);
  // Свисающие нити грибницы с краёв шляпки.
  k.tatters(0.42, 1.78, 10, 0.08, 0.28, 0.03, gill, root, { tilt: 0.05 });
  // Руки и посох-котелок.
  k.box(0.11, 0.5, 0.11, robe, [-0.36, 1.25, -0.04], [0.3, 0, -0.4], root);
  k.box(0.08, 0.08, 0.08, bone, [-0.5, 1.05, -0.1], null, root);
  k.box(0.11, 0.5, 0.11, robe, [0.34, 1.2, -0.08], [0.6, 0, 0.3], root);
  k.cyl(0.03, 0.03, 1.5, 4, bone, [-0.5, 0.9, -0.1], null, root);
  k.torus(0.08, 0.02, 3, 6, PI * 2, bone, [-0.5, 1.66, -0.1], null, root);
  const bubble = k.keep(k.group([-0.5, 1.75, -0.1], null, root, 'bubble'));
  k.ico(0.13, spore, null, null, bubble);
  const spores = k.keep(k.group([0, 1.2, 0], null, root, 'spores'));
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * PI * 2;
    k.oct(0.025, spore, [Math.cos(a) * (0.55 + (i % 3) * 0.1), (i % 4) * 0.25, Math.sin(a) * (0.55 + (i % 3) * 0.1)], null, spores);
  }
  return {
    root, rig: {},
    animate(delta, time) {
      bubble.position.y = 1.75 + Math.sin(time * 2.2) * 0.12;
      bubble.scale.setScalar(1 + Math.sin(time * 3.1) * 0.15);
      spores.rotation.y = time * 0.4;
      spores.position.y = 1.2 + Math.sin(time * 0.9) * 0.1;
    },
  };
}

// =============================================================================
// КОРОЛЕВСКИЙ ГОНЕЦ — герольд Двора с трубой и вымпелом
// =============================================================================
export function buildHerald(k) {
  const root = k.group(null, null, null, 'herald');
  const white = k.mat(0xd9d2c8);
  const crimson = k.mat(0x8f1622);
  const crimsonDrape = k.mat(0x8f1622, { side: 2, key: 'drape' });
  const gold = k.mat(0xc9a35f);
  const black = k.mat(0x16101a);
  const skin = k.mat(0xe6d3ac);
  const paper = k.mat(0xece4d0);
  const shine = k.glow(0xffd6a0);

  for (const s of [-1, 1]) {
    k.cyl(0.07, 0.06, 0.66, 5, white, [s * 0.13, 0.36, 0], null, root);
    k.box(0.13, 0.08, 0.3, black, [s * 0.13, 0.04, -0.06], null, root);
    k.cone(0.04, 0.12, 4, black, [s * 0.13, 0.06, -0.24], [-PI / 2 - 0.4, 0, 0], root);
  }
  // Табард в шахматную клетку с червой, короткий плащ.
  k.cyl(0.3, 0.42, 0.9, 6, white, [0, 1.06, 0], null, root);
  k.box(0.46, 0.84, 0.03, crimson, [0, 0.98, -0.3], [-0.12, 0, 0], root);
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 2; c += 1) {
      k.box(0.11, 0.1, 0.01, white, [(c * 2 - 1 + (r % 2 ? 1 : 0) - 0.5) * 0.11, 0.7 + r * 0.1, -0.32 + r * 0.012], [-0.12, 0, 0], root);
    }
  }
  k.heart(0.18, gold, [0, 1.22, -0.33], [-0.12, 0, 0], root, 0.02);
  k.drape(0.32, 0.42, 0.6, 6, -PI / 2, PI, crimsonDrape, [0, 1.25, 0.02], null, root);
  k.box(0.7, 0.14, 0.42, crimson, [0, 1.12, 0], [0, 0, 0.4], root);
  k.cyl(0.2, 0.24, 0.1, 6, gold, [0, 1.52, 0], null, root);
  // Голова: строгий профиль, берет с длинным пером.
  k.sphere(0.21, 6, 5, skin, [0, 1.78, 0], null, root);
  for (const s of [-1, 1]) k.box(0.05, 0.025, 0.02, black, [s * 0.07, 1.8, -0.2], null, root);
  k.cone(0.035, 0.1, 4, skin, [0, 1.76, -0.23], [-PI / 2, 0, 0], root);
  k.cyl(0.26, 0.22, 0.12, 7, crimson, [0.04, 1.98, 0], [0, 0, -0.18], root);
  k.cone(0.05, 0.6, 5, white, [-0.18, 2.14, 0.12], [-0.4, 0, 0.9], root, [1, 1, 0.4]);
  k.sphere(0.04, 4, 3, gold, [0.02, 1.98, -0.22], null, root);
  // Труба с вымпелом-сердцем (качается).
  k.box(0.1, 0.42, 0.1, white, [0.34, 1.4, -0.14], [0.9, 0, 0.4], root);
  k.box(0.1, 0.42, 0.1, white, [-0.3, 1.36, -0.08], [0.2, 0, -0.2], root);
  const horn = k.keep(k.group([-0.04, 1.72, -0.18], [0.25, -0.35, 0], root, 'horn'));
  k.cyl(0.02, 0.02, 0.6, 5, gold, [0.14, 0, -0.25], [PI / 2, 0, 0], horn);
  k.cone(0.13, 0.3, 7, gold, [0.14, 0, -0.62], [-PI / 2, 0, 0], horn, null, true);
  k.cyl(0.05, 0.05, 0.03, 6, shine, [0.14, 0, -0.76], [PI / 2, 0, 0], horn);
  k.box(0.34, 0.26, 0.01, crimson, [0.14, -0.15, -0.48], [0, PI / 2, 0], horn);
  k.heart(0.12, gold, [0.13, -0.15, -0.48], [0, PI / 2, 0], horn, 0.015);
  
  // Свиток указа за поясом.
  k.cyl(0.04, 0.04, 0.3, 6, paper, [-0.28, 0.9, -0.2], [0, 0, 0.3], root);
  k.light(0xffb7d2, 1.4, 4, [0, 1.5, 0], root);
  return { root, rig: {}, animate(delta, time) { horn.rotation.y = -0.35 + Math.sin(time * 1.7) * 0.08; } };
}

// =============================================================================
// КРЕМНИЕВЫЙ ПРОВИДЕЦ — мудрец с головой-друзой и орбитой кристаллов
// =============================================================================
export function buildCrystalSeer(k) {
  const root = k.group(null, null, null, 'crystal_seer');
  const robe = k.mat(0x2f4f6e);
  const robeDrape = k.mat(0x2f4f6e, { side: 2, key: 'drape' });
  const trim = k.mat(0xbfe6ff);
  const ice = k.mat(0x9fd8ff);
  const deep = k.mat(0x274a66);
  const silver = k.mat(0x8a9aa8);
  const glowM = k.glow(0xcaeaff);
  const violet = k.glow(0xb26bff);

  k.cone(0.52, 1.55, 7, robeDrape, [0, 0.82, 0], null, root, null, true);
  k.cyl(0.53, 0.55, 0.08, 7, trim, [0, 0.06, 0], null, root, null, true);
  for (let i = 0; i < 7; i += 1) {
    const a = (i / 7) * PI * 2;
    k.oct(0.04, glowM, [Math.sin(a) * 0.5, 0.18, Math.cos(a) * 0.5], null, root);
  }
  k.cone(0.4, 0.62, 6, robe, [0, 1.4, 0], null, root, null, true);
  k.box(0.1, 1.3, 0.02, trim, [0, 0.78, -0.28], [0.32, 0, 0], root);
  // Голова: гладкая маска-зеркало, из затылка растёт друза.
  k.sphere(0.2, 6, 5, silver, [0, 1.78, 0], null, root);
  k.box(0.26, 0.04, 0.02, glowM, [0, 1.8, -0.19], null, root);
  const cluster = [[0, 2.1, 0.05, 0.08, 0.5, 0], [-0.12, 2.0, 0.08, 0.06, 0.36, 0.4], [0.13, 2.02, 0.06, 0.06, 0.4, -0.45],
    [0.0, 1.98, 0.18, 0.05, 0.32, -0.6], [-0.08, 1.95, -0.06, 0.045, 0.24, 0.2], [0.16, 1.9, 0.14, 0.05, 0.28, -0.9]];
  for (const [x, y, z, r, len, tz] of cluster) k.cone(r, len, 5, ice, [x, y, z], [z * -2, 0, tz], root);
  k.cone(0.04, 0.3, 5, violet, [0.02, 2.12, 0.12], [-0.3, 0, -0.1], root);
  // Руки сложены у груди, держат шар.
  for (const s of [-1, 1]) k.box(0.1, 0.4, 0.1, robe, [s * 0.3, 1.32, -0.18], [1.0, 0, s * 0.5], root);
  k.ico(0.12, glowM, [0, 1.22, -0.36], null, root);
  k.torus(0.13, 0.015, 3, 8, PI * 2, silver, [0, 1.22, -0.36], [PI / 2, 0, 0], root);
  // Посох-кристалл за спиной.
  k.cyl(0.03, 0.03, 2.0, 5, deep, [0.5, 1.0, 0.1], [0, 0, -0.08], root);
  k.oct(0.12, ice, [0.42, 2.06, 0.1], null, root, [0.7, 1.8, 0.7]);
  const orbit = k.keep(k.group([0, 1.6, 0], null, root, 'orbit'));
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * PI * 2;
    k.oct(0.08, i % 2 ? ice : violet, [Math.cos(a) * 0.7, Math.sin(i * 1.3) * 0.25, Math.sin(a) * 0.7], null, orbit, [0.6, 1.5, 0.6]);
  }
  k.light(0x9fd8ff, 1.3, 4.2, [0, 1.6, -0.3], root);
  return { root, rig: {}, animate(delta, time) { orbit.rotation.y = time * 0.8; orbit.rotation.x = Math.sin(time * 0.5) * 0.15; } };
}

// =============================================================================
// БОЛОТНАЯ ВЕДЬМА — сгорбленная старуха у котла, на шляпе — жаба
// =============================================================================
export function buildBogWitch(k) {
  const root = k.group(null, null, null, 'bog_witch');
  const shawl = k.mat(0x3a4a2a);
  const shawlDrape = k.mat(0x3a4a2a, { side: 2, key: 'drape' });
  const dress = k.mat(0x2a1f2e);
  const dressDrape = k.mat(0x2a1f2e, { side: 2, key: 'drape' });
  const skin = k.mat(0x8f9a7a);
  const hair = k.mat(0xb8b8a8);
  const iron = k.mat(0x26222a);
  const wood = k.mat(0x4a3020);
  const frog = k.mat(0x4f8a3a);
  const brew = k.glow(0x8dffb0);
  const eye = k.glow(0xd7ff7a);

  k.cone(0.5, 1.15, 7, dressDrape, [0, 0.6, 0], null, root, null, true);
  k.tatters(0.5, 0.1, 11, 0.03, 0.12, 0.12, dress, root, { tilt: 0.1 });
  // Горб и шаль.
  const torso = k.group([0, 1.18, 0], [0.4, 0, 0], root);
  k.cyl(0.26, 0.36, 0.6, 6, dress, null, null, torso);
  k.sphere(0.24, 6, 4, dress, [0, 0.12, 0.16], null, torso);
  k.cone(0.48, 0.5, 7, shawlDrape, [0, 0.12, 0], null, torso, null, true);
  k.tatters(0.46, -0.12, 10, 0.08, 0.24, 0.1, shawl, torso, { tilt: 0.1 });
  // Голова вынесена вперёд: крючковатый нос, бородавка, пакля волос.
  const head = k.group([0, 1.5, -0.32], null, root);
  k.sphere(0.19, 6, 5, skin, null, null, head, [0.95, 1.05, 1]);
  k.cone(0.045, 0.24, 4, skin, [0, -0.02, -0.26], [-PI / 2 - 0.4, 0, 0], head);
  k.sphere(0.025, 4, 3, frog, [0.03, -0.06, -0.33], null, head);
  for (const s of [-1, 1]) k.box(0.05, 0.03, 0.02, eye, [s * 0.07, 0.04, -0.18], null, head);
  k.box(0.12, 0.02, 0.02, iron, [0, -0.1, -0.17], [0, 0, -0.1], head);
  k.tatters(0.18, 0.04, 9, 0.15, 0.36, 0.06, hair, head, { arc: PI * 1.3, start: -PI * 0.65, tilt: 0.1 });
  // Шляпа: обвисший конус с заломом, жаба на полях.
  k.cyl(0.42, 0.42, 0.04, 8, iron, [0, 0.14, 0], [0.1, 0, 0], head);
  const hat = k.group([0, 0.16, 0], [0.1, 0, 0], head);
  k.cyl(0.14, 0.24, 0.36, 7, iron, [0, 0.18, 0], null, hat);
  k.cone(0.14, 0.32, 7, iron, [0.06, 0.48, 0.04], [0, 0, -0.5], hat);
  k.cone(0.08, 0.2, 6, iron, [0.2, 0.6, 0.06], [0, 0, -1.4], hat);
  k.cyl(0.25, 0.25, 0.05, 7, shawl, [0, 0.06, 0], null, hat);
  const toad = k.group([-0.28, 0.06, -0.12], [0, 0.6, 0], hat);
  k.sphere(0.08, 5, 4, frog, [0, 0.05, 0], null, toad, [1.2, 0.8, 1]);
  for (const s of [-1, 1]) k.sphere(0.03, 4, 3, eye, [s * 0.04, 0.1, -0.05], null, toad);
  // Котёл с варевом и половник (мешает).
  const cauldron = k.group([0, 0, -0.75], null, root);
  k.sphere(0.36, 8, 5, iron, [0, 0.36, 0], null, cauldron, [1, 0.85, 1]);
  k.torus(0.3, 0.04, 3, 8, PI * 2, iron, [0, 0.62, 0], [PI / 2, 0, 0], cauldron);
  k.cyl(0.29, 0.29, 0.02, 8, brew, [0, 0.6, 0], null, cauldron);
  for (const a of [0, 2.1, 4.2]) k.cyl(0.03, 0.03, 0.2, 4, iron, [Math.sin(a) * 0.24, 0.08, Math.cos(a) * 0.24], [Math.cos(a) * 0.3, 0, -Math.sin(a) * 0.3], cauldron);
  const bubbles = k.keep(k.group([0, 0.62, 0], null, cauldron, 'bubbles'));
  for (let i = 0; i < 4; i += 1) k.sphere(0.05 + i * 0.01, 5, 3, brew, [Math.sin(i * 1.7) * 0.15, 0.02, Math.cos(i * 1.7) * 0.15], null, bubbles);
  for (const s of [-1, 1]) {
    k.box(0.1, 0.42, 0.1, shawl, [s * 0.3, 1.22, -0.36], [1.0, 0, s * 0.2], root);
    k.box(0.08, 0.08, 0.08, skin, [s * 0.22, 1.08, -0.58], null, root);
  }
  const ladle = k.keep(k.group([0, 1.08, -0.6], null, root, 'ladle'));
  k.cyl(0.02, 0.02, 0.8, 4, wood, [0, -0.28, -0.12], [0.35, 0, 0], ladle);
  k.light(0x8dffb0, 1.4, 4, [0, 0.9, -0.75], root);
  return {
    root, rig: {},
    animate(delta, time) {
      ladle.rotation.y = time * 1.2;
      ladle.rotation.z = Math.sin(time * 1.2) * 0.15;
      bubbles.children.forEach((b, i) => { b.position.y = ((time * 0.4 + i * 0.25) % 1) * 0.12; });
    },
  };
}

// =============================================================================
// ПЕПЕЛЬНЫЙ ПИЛИГРИМ — шляпа в пепле, реликварий за спиной, угольный фонарь
// =============================================================================
export function buildAshenPilgrim(k) {
  const root = k.group(null, null, null, 'ashen_pilgrim');
  const robe = k.mat(0x4a4248);
  const robeDrape = k.mat(0x4a4248, { side: 2, key: 'drape' });
  const ash = k.mat(0x8a8288);
  const bandage = k.mat(0xbcb2a0);
  const wood = k.mat(0x3a2a20);
  const iron = k.mat(0x2a2428);
  const brass = k.mat(0x8a6a3c);
  const ember = k.glow(0xff9552);
  const emberDim = k.glow(0xb8461c);

  for (const s of [-1, 1]) k.box(0.13, 0.1, 0.26, bandage, [s * 0.12, 0.05, -0.06], null, root);
  k.cone(0.5, 1.45, 7, robeDrape, [0, 0.8, 0], null, root, null, true);
  k.tatters(0.5, 0.1, 12, 0.04, 0.16, 0.12, robe, root, { tilt: 0.1 });
  k.cone(0.42, 0.62, 7, robe, [0, 1.36, 0.02], null, root, null, true);
  for (let i = 0; i < 3; i += 1) k.torus(0.31 - i * 0.04, 0.03, 3, 8, PI * 2, bandage, [0, 1.0 + i * 0.1, 0], [PI / 2 + (i - 1) * 0.12, 0, 0], root);
  // Реликварий-короб за спиной с тлеющим окошком и колокольцем.
  k.box(0.5, 0.74, 0.3, wood, [0, 1.3, 0.38], [0.1, 0, 0], root);
  k.box(0.2, 0.26, 0.02, emberDim, [0, 1.36, 0.54], [0.1, 0, 0], root);
  k.cone(0.34, 0.24, 4, iron, [0, 1.8, 0.4], [0.1, PI / 4, 0], root);
  k.cone(0.07, 0.1, 6, brass, [0.3, 1.5, 0.42], null, root, null, true);
  // Голова: бинты, широкополая шляпа в шапке пепла.
  k.sphere(0.2, 6, 5, bandage, [0, 1.72, -0.04], null, root);
  for (let i = 0; i < 3; i += 1) k.torus(0.2, 0.028, 3, 7, PI * 2, i === 1 ? ash : bandage, [0, 1.64 + i * 0.07, -0.04], [PI / 2 + (i - 1) * 0.25, 0, 0], root);
  k.box(0.2, 0.025, 0.02, ember, [0, 1.74, -0.235], null, root);
  k.cyl(0.55, 0.55, 0.04, 9, iron, [0, 1.9, -0.04], [0.08, 0, 0], root);
  k.cone(0.24, 0.3, 7, iron, [0, 2.06, -0.04], null, root);
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * PI * 2;
    k.dodeca(0.09, ash, [Math.sin(a) * 0.38, 1.94, Math.cos(a) * 0.38 - 0.04], [a, 0, 0], root, [1, 0.4, 1]);
  }
  k.dodeca(0.13, ash, [0, 2.18, -0.04], null, root, [1, 0.6, 1]);
  // Руки и посох с фонарём-углём на цепи.
  k.box(0.11, 0.5, 0.11, robe, [0.38, 1.32, -0.06], [0.3, 0, 0.3], root);
  k.box(0.08, 0.08, 0.08, bandage, [0.48, 1.08, -0.16], null, root);
  k.box(0.11, 0.5, 0.11, robe, [-0.36, 1.26, -0.1], [0.5, 0, -0.2], root);
  k.cyl(0.035, 0.035, 2.1, 5, wood, [0.5, 1.02, -0.16], null, root);
  k.box(0.32, 0.04, 0.04, wood, [0.5, 2.0, -0.28], [0.6, 0, 0], root);
  const lantern = k.keep(k.group([0.5, 2.06, -0.42], null, root, 'lantern'));
  k.chain([0, 0, 0], [0, -0.24, 0], 3, iron, lantern, 0.022);
  k.box(0.12, 0.16, 0.12, iron, [0, -0.33, 0], null, lantern);
  k.box(0.09, 0.12, 0.125, ember, [0, -0.33, 0], null, lantern);
  k.cone(0.09, 0.07, 4, iron, [0, -0.22, 0], [0, PI / 4, 0], lantern);
  const light = k.light(0xff9552, 1.4, 4.2, [0.5, 1.7, -0.42], root);
  return {
    root, rig: { light },
    animate(delta, time) {
      lantern.rotation.x = Math.sin(time * 1.3) * 0.2;
      lantern.rotation.z = Math.cos(time * 0.9) * 0.12;
      light.intensity = 1.4 + Math.sin(time * 7.3) * 0.15 + Math.sin(time * 2.1) * 0.15;
    },
  };
}
