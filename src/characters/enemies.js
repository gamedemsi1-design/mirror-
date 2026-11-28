// FILE: src/characters/enemies.js
// Враги Зазеркалья. Контракт рига (его читает EnemyNPC без изменений):
//   rig.leftLeg / rig.rightLeg — пивоты в бёдрах (анимация шага, rotation.x);
//   rig.leftArm               — свободная рука (маятник шага);
//   rig.weaponArm             — рука с оружием (покой: rotation −0.2, 0, 0.12);
//   rig.head                  — якорь головы (украшения Чемпиона и т.п.).
// Ноги стоят на y=0 (root ставится на подошву физ.сферы), лицо смотрит в −Z.
// Рост обычного бойца ≈ 2.1 м; боссов масштабирует variant.scale.

import { buildQueenFigure } from './friends.js';

const PI = Math.PI;

/** Общее тело гуманоида: ноги, таз, торс, руки, шея, якорь головы. */
function humanoid(k, root, p) {
  const hipY = p.hipY ?? 0.64;
  const hipX = p.hipX ?? 0.17;
  const sY = p.shoulderY ?? 1.4;
  const sX = p.shoulderX ?? 0.46;
  const rig = {};
  rig.leftLeg = k.leg(-hipX, hipY, p.leg, root);
  rig.rightLeg = k.leg(hipX, hipY, p.leg, root);
  if (p.pelvis) k.box(hipX * 2 + 0.18, 0.22, 0.3, p.pelvis, [0, hipY + 0.04, 0], null, root);
  rig.leftArm = k.arm(-sX, sY, p.armL ?? p.arm, root);
  rig.weaponArm = k.arm(sX, sY, p.armR ?? p.arm, root);
  rig.weaponArm.rotation.set(-0.2, 0, 0.12);
  rig.head = k.group([0, p.headY ?? 1.6, 0], null, root, 'head');
  return rig;
}

/** Тесак Двора: широкое лезвие с вырезом, рукоять обмотана. */
function cleaver(k, steel, wrap, edge, parent) {
  const g = k.group([0.02, -0.64, -0.06], [0.25, 0, 0], parent);
  k.cyl(0.04, 0.045, 0.34, 5, wrap, [0, 0, -0.12], [PI / 2, 0, 0], g);
  k.box(0.07, 0.07, 0.06, steel, [0, 0, -0.3], null, g);
  k.box(0.05, 0.3, 0.5, steel, [0, -0.1, -0.56], null, g);
  k.box(0.052, 0.05, 0.5, edge, [0, -0.26, -0.56], null, g);
  k.box(0.06, 0.1, 0.1, steel, [0, 0.0, -0.84], [0.5, 0, 0], g);
  k.cyl(0.035, 0.035, 0.06, 6, wrap, [0, 0.02, -0.7], [0, 0, PI / 2], g); // дырка-кольцо
  return g;
}

// =============================================================================
// БЕЗУМНЫЙ СТРАЖНИК (и Патруль Красного Двора, и все безымянные тинты)
// =============================================================================
export function buildGuard(k, t = {}) {
  const root = k.group(null, null, null, 'guard');
  const cloth = k.mat(t.cloth ?? 0x51345f);
  const clothDark = k.mat(darken(t.cloth ?? 0x51345f, 0.62));
  const clothDrape = k.mat(t.cloth ?? 0x51345f, { side: 2, key: 'drape' });
  const armor = k.mat(t.armor ?? 0x627a80);
  const skin = k.mat(t.skin ?? 0xbca992);
  const rust = k.mat(t.rust ?? 0x764640);
  const heartM = k.mat(t.heart ?? 0x9b1b2a);
  const eye = k.glow(t.eye ?? 0xc6fb79);

  const rig = humanoid(k, root, {
    pelvis: clothDark,
    leg: { thigh: clothDark, shin: rust, boot: rust, knee: armor, w: 0.19, d: 0.21 },
    arm: { upper: cloth, fore: armor, hand: rust, cuff: rust, w: 0.17, d: 0.18, len: 0.64 },
  });

  // Ремень с пряжкой и подсумком.
  k.box(0.56, 0.08, 0.34, rust, [0, 0.76, 0], null, root);
  k.box(0.1, 0.09, 0.04, armor, [0, 0.76, -0.18], null, root);
  k.box(0.12, 0.14, 0.1, rust, [0.26, 0.7, -0.08], null, root);
  // Табард: передний/задний лоскуты с рваным краем.
  k.box(0.32, 0.36, 0.03, cloth, [0, 0.56, -0.19], [-0.06, 0, 0], root);
  k.tatters(0.19, 0.4, 3, 0.08, 0.2, 0.1, cloth, root, { arc: 0.9, start: PI - 0.45, tilt: -0.1 });

  // Кираса: гранёный бочонок + табард с сердцем Двора.
  k.cyl(0.33, 0.27, 0.6, 6, armor, [0, 1.1, 0], [0, PI / 6, 0], root, [1, 1, 0.66]);
  k.box(0.32, 0.5, 0.03, cloth, [0, 1.06, -0.215], null, root);
  k.heart(0.17, heartM, [0, 1.14, -0.235], null, root);
  k.box(0.6, 0.06, 0.4, rust, [0, 0.84, 0], null, root);
  // Горжет и наплечники.
  k.cyl(0.17, 0.22, 0.12, 6, armor, [0, 1.42, 0], null, root);
  k.pauldron(-0.42, 1.43, 0.2, armor, root, rust);
  k.pauldron(0.42, 1.43, 0.2, armor, root, rust);

  // Плащ за спиной с бахромой лохмотьев.
  k.drape(0.3, 0.42, 0.95, 6, -PI / 2, PI, clothDrape, [0, 0.98, 0.04], [0.06, 0, 0], root);
  k.tatters(0.42, 0.52, 7, 0.1, 0.28, 0.12, cloth, root, { arc: PI * 0.92, start: -PI * 0.46 });

  // Голова: лицо + котелковый шлем с забралом-прорезью и безумной улыбкой.
  const h = rig.head;
  k.cyl(0.08, 0.1, 0.14, 5, skin, [0, -0.1, 0], null, h);
  k.sphere(0.19, 6, 5, skin, [0, 0.1, -0.01], null, h, [1, 1.05, 1]);
  k.cyl(0.235, 0.255, 0.26, 7, armor, [0, 0.22, 0], null, h);
  k.cone(0.24, 0.34, 7, armor, [0, 0.52, 0], null, h);
  k.cyl(0.33, 0.33, 0.035, 8, armor, [0, 0.1, 0], null, h);   // поля шлема
  k.box(0.04, 0.12, 0.44, cloth, [0, 0.58, 0.02], null, h);   // гребень
  k.box(0.32, 0.14, 0.06, rust, [0, 0.14, -0.22], null, h);   // забрало
  k.box(0.05, 0.16, 0.05, rust, [0, 0.04, -0.245], null, h);  // наносник
  for (const x of [-0.085, 0.085]) k.box(0.075, 0.035, 0.03, eye, [x, 0.13, -0.258], null, h);
  // «Пал, всё ещё улыбаясь под шлемом» — оскал во всю челюсть.
  k.box(0.22, 0.05, 0.03, k.mat(0x1a0a14), [0, -0.02, -0.18], null, h);
  for (let i = 0; i < 6; i += 1) k.box(0.026, 0.03, 0.02, skin, [(i - 2.5) * 0.034, -0.015, -0.192], null, h);

  // Свободная рука держит кандалы на цепи.
  k.chain([0, -0.66, 0], [0.02, -0.98, -0.04], 4, rust, rig.leftArm, 0.03);
  cleaver(k, armor, rust, k.mat(lighten(t.armor ?? 0x627a80, 1.35)), rig.weaponArm);

  return { root, rig };
}

// =============================================================================
// КАРТОВЫЙ СТРАЖ — ходячая карта колоды Двора с пикой-алебардой
// =============================================================================
export function buildCardGuard(k, t = {}) {
  const root = k.group(null, null, null, 'card_guard');
  const paper = k.mat(t.cloth ?? 0xe8e0d0);
  const red = k.mat(t.armor ?? 0xc21830);
  const ink = k.mat(t.rust ?? 0x14101c);
  const skin = k.mat(t.skin ?? 0xf6e8ff);
  const gold = k.mat(0xc9a35f);
  const eye = k.glow(t.eye ?? 0xff2e63);

  const rig = humanoid(k, root, {
    hipX: 0.15, hipY: 0.62, shoulderX: 0.42, shoulderY: 1.36, headY: 1.66,
    leg: { thigh: ink, shin: ink, boot: red, w: 0.09, d: 0.1, toe: 0.14, bootH: 0.12 },
    arm: { upper: ink, fore: ink, hand: paper, w: 0.08, d: 0.08, len: 0.62, handR: 0.06 },
  });

  // Сама карта: лицевая сторона −Z, рамка, большие и малые черви.
  const card = k.group([0, 1.08, 0], null, root, 'card');
  k.box(0.74, 1.0, 0.05, paper, null, null, card);
  for (const z of [-0.028, 0.028]) {
    k.box(0.7, 0.025, 0.01, red, [0, 0.47, z], null, card);
    k.box(0.7, 0.025, 0.01, red, [0, -0.47, z], null, card);
    k.box(0.025, 0.94, 0.01, red, [0.33, 0, z], null, card);
    k.box(0.025, 0.94, 0.01, red, [-0.33, 0, z], null, card);
  }
  k.heart(0.26, red, [0, 0.02, -0.032], null, card, 0.012);
  k.heart(0.08, red, [-0.25, 0.36, -0.032], null, card, 0.01);
  k.heart(0.08, red, [0.25, -0.36, -0.032], [0, 0, PI], card, 0.01);
  k.box(0.04, 0.1, 0.01, red, [-0.25, 0.25, -0.032], null, card); // «A»-штрих
  // Рубашка карты: ромбовая решётка.
  for (let i = -2; i <= 2; i += 1) {
    k.box(0.02, 0.9, 0.008, red, [i * 0.12, 0, 0.032], [0, 0, 0.5], card);
    k.box(0.02, 0.9, 0.008, red, [i * 0.12, 0, 0.032], [0, 0, -0.5], card);
  }
  // Голова в короне-кивере: острый подбородок, красные щёки-пиксели.
  const h = rig.head;
  k.cyl(0.04, 0.05, 0.12, 5, ink, [0, -0.1, 0], null, h);
  k.sphere(0.17, 6, 5, skin, [0, 0.07, 0], null, h, [0.95, 1.12, 0.95]);
  for (const x of [-0.07, 0.07]) k.box(0.05, 0.03, 0.02, eye, [x, 0.1, -0.16], null, h);
  k.box(0.1, 0.02, 0.02, ink, [0, 0.0, -0.165], null, h);
  k.cyl(0.17, 0.15, 0.24, 6, red, [0, 0.3, 0], null, h);
  k.cyl(0.19, 0.19, 0.04, 6, gold, [0, 0.19, 0], null, h);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * PI * 2;
    k.cone(0.035, 0.12, 4, gold, [Math.sin(a) * 0.15, 0.48, Math.cos(a) * 0.15], null, h);
  }
  k.heart(0.08, gold, [0, 0.3, -0.16], null, h, 0.02);

  // Алебарда-пика: древко вертикально, наконечник — масть «пики».
  const pike = k.group([0, -0.6, -0.04], null, rig.weaponArm, 'pike');
  k.cyl(0.025, 0.025, 2.1, 5, ink, [0, 0.55, 0], null, pike);
  k.spade(0.32, red, [0, 1.72, 0], [0, PI / 2, 0], pike, 0.04);
  k.cone(0.04, 0.22, 4, gold, [0, 1.98, 0], null, pike);
  k.box(0.26, 0.04, 0.04, gold, [0, 1.5, 0], null, pike);
  k.cone(0.035, 0.12, 4, gold, [0, -0.55, 0], [PI, 0, 0], pike);

  return { root, rig };
}

// =============================================================================
// СХРОН-МИМИК — сундук на паучьих ногах, крышка-пасть, язык, глаз в темноте
// =============================================================================
export function buildMimic(k, t = {}) {
  const root = k.group(null, null, null, 'mimic');
  const wood = k.mat(t.cloth ?? 0x6b4a12);
  const woodDark = k.mat(darken(t.cloth ?? 0x6b4a12, 0.6));
  const iron = k.mat(t.armor ?? 0x8a6b2a);
  const flesh = k.mat(0x5a1424);
  const tongueM = k.mat(0xb03a5a);
  const tooth = k.mat(0xe8dcc0);
  const gold = k.glow(t.rust ?? 0xc9a24a);
  const eye = k.glow(t.eye ?? 0xffd166);

  // Ноги: по ДВЕ паучьих лапы в каждом риг-пивоте (передняя и задняя).
  const legOf = (side) => {
    const pivot = k.group([side * 0.36, 0.62, 0], null, root);
    for (const z of [-0.2, 0.2]) {
      const leg = k.group([0, 0, z], [z * 0.6, 0, side * 0.5], pivot);
      k.box(0.07, 0.36, 0.07, woodDark, [side * 0.0, -0.14, 0], null, leg);
      const shin = k.group([0, -0.3, 0], [0, 0, -side * 0.9], leg);
      k.box(0.06, 0.42, 0.06, flesh, [0, -0.2, 0], null, shin);
      k.cone(0.04, 0.12, 4, tooth, [0, -0.45, 0], [PI, 0, 0], shin);
    }
    return pivot;
  };
  const rig = { leftLeg: legOf(-1), rightLeg: legOf(1) };

  // Корпус сундука.
  k.box(0.9, 0.48, 0.6, wood, [0, 0.82, 0], null, root);
  for (const x of [-0.36, 0, 0.36]) k.box(0.07, 0.5, 0.62, iron, [x, 0.82, 0], null, root);
  k.box(0.92, 0.06, 0.62, iron, [0, 0.6, 0], null, root);
  k.box(0.6, 0.1, 0.5, flesh, [0, 1.04, 0.02], null, root);          // нёбо
  for (let i = 0; i < 7; i += 1) k.cone(0.04, 0.12, 4, tooth, [(i - 3) * 0.12, 1.11, -0.27], null, root);
  for (let i = 0; i < 3; i += 1) k.cyl(0.07, 0.07, 0.02, 6, gold, [-0.2 + i * 0.18, 1.08, -0.1 - i * 0.04], [0.3 * i, 0, 0.2], root);

  // Язык (анимируется) свисает из пасти.
  const tongue = k.keep(k.group([0, 1.06, -0.24], [0.6, 0, 0], root, 'tongue'));
  k.box(0.16, 0.05, 0.36, tongueM, [0, 0, -0.16], null, tongue);
  k.box(0.12, 0.05, 0.16, tongueM, [0, -0.04, -0.38], [0.5, 0, 0], tongue);

  // Крышка-челюсть на петлях сзади (анимируется «жеванием»).
  const lid = k.keep(k.group([0, 1.06, 0.3], [0.35, 0, 0], root, 'lid'));
  k.box(0.92, 0.14, 0.62, wood, [0, 0.07, -0.31], null, lid);
  k.cyl(0.31, 0.31, 0.92, 6, wood, [0, 0.14, -0.31], [0, 0, PI / 2], lid, [1, 0.55, 1]);
  for (const x of [-0.36, 0, 0.36]) k.cyl(0.325, 0.325, 0.07, 6, iron, [x, 0.14, -0.31], [0, 0, PI / 2], lid, [1, 0.56, 1]);
  for (let i = 0; i < 7; i += 1) k.cone(0.04, 0.12, 4, tooth, [(i - 3) * 0.12, -0.02, -0.58], [PI, 0, 0], lid);
  k.box(0.14, 0.16, 0.05, iron, [0, 0.02, -0.64], null, lid);        // замок
  k.box(0.04, 0.06, 0.02, eye, [0, 0.0, -0.67], null, lid);          // скважина светится
  // Глаз в щели между зубами.
  k.sphere(0.09, 6, 4, tooth, [0.2, -0.02, -0.4], null, lid);
  k.box(0.04, 0.08, 0.02, eye, [0.2, -0.02, -0.49], null, lid);

  // Руки-клешни из боков.
  const clawArm = (side) => {
    const pivot = k.group([side * 0.48, 0.92, -0.05], null, root);
    k.box(0.08, 0.4, 0.08, flesh, [0, -0.18, 0], null, pivot);
    k.box(0.07, 0.36, 0.07, woodDark, [0, -0.52, -0.04], [0.2, 0, 0], pivot);
    for (const s of [-1, 1]) k.cone(0.03, 0.18, 4, tooth, [s * 0.04, -0.76, -0.06], [PI + 0.2, 0, s * 0.3], pivot);
    return pivot;
  };
  rig.leftArm = clawArm(-1);
  rig.weaponArm = clawArm(1);
  rig.weaponArm.rotation.set(-0.2, 0, 0.12);
  rig.head = k.group([0, 1.25, 0], null, root, 'head');

  return {
    root,
    rig,
    animate(delta, time) {
      lid.rotation.x = 0.18 + Math.abs(Math.sin(time * 3.1)) * 0.42;
      tongue.rotation.x = 0.6 + Math.sin(time * 4.3) * 0.25;
    },
  };
}

// =============================================================================
// СОЮЗНИК-ОСКОЛОК — зеркальный кристаллический двойник героя
// =============================================================================
export function buildMirrorAlly(k, t = {}) {
  const root = k.group(null, null, null, 'mirror_ally');
  const crystal = k.mat(t.armor ?? 0xb26bff);
  const deep = k.mat(t.rust ?? 0x4a35b8);
  const pale = k.mat(t.skin ?? 0xd9c9ff);
  const cloth = k.mat(t.cloth ?? 0x6b4df0, { side: 2 });
  const core = k.glow(t.eye ?? 0x59f2d6);

  const rig = humanoid(k, root, {
    leg: { thigh: deep, shin: crystal, boot: deep, knee: pale, w: 0.16, d: 0.18 },
    arm: { upper: deep, fore: crystal, hand: pale, w: 0.15, d: 0.16, len: 0.62 },
  });
  k.oct(0.36, crystal, [0, 1.12, 0], [0, PI / 4, 0], root, [1, 1.05, 0.62]);
  k.oct(0.12, core, [0, 1.16, -0.16], null, root, [0.8, 1.2, 0.5]);
  k.oct(0.2, deep, [0, 0.72, 0], null, root, [1.4, 0.8, 0.9]);
  for (const s of [-1, 1]) k.oct(0.16, pale, [s * 0.42, 1.48, 0], [0, 0, s * 0.4], root, [0.8, 1.6, 0.8]);
  k.drape(0.28, 0.4, 0.9, 5, -PI / 2, PI, cloth, [0, 1.0, 0.06], null, root);
  k.tatters(0.4, 0.55, 5, 0.12, 0.3, 0.12, crystal, root, { arc: PI * 0.8, start: -PI * 0.4 });
  const h = rig.head;
  k.oct(0.22, pale, [0, 0.14, 0], [0, PI / 4, 0], h, [1, 1.25, 1]);
  k.box(0.22, 0.04, 0.03, core, [0, 0.16, -0.17], null, h);
  for (let i = 0; i < 5; i += 1) {
    const a = -0.9 + i * 0.45;
    k.cone(0.04, 0.24 + (i % 2) * 0.1, 4, crystal, [Math.sin(a) * 0.14, 0.38, Math.cos(a) * 0.08], [0, 0, -a * 0.6], h);
  }
  // Клинок-призма.
  const blade = k.group([0.02, -0.64, -0.08], [0.3, 0, 0], rig.weaponArm);
  k.cyl(0.035, 0.035, 0.24, 5, deep, [0, 0, -0.08], [PI / 2, 0, 0], blade);
  k.oct(0.08, core, [0, 0, -0.24], null, blade);
  k.cone(0.07, 1.0, 4, crystal, [0, 0, -0.78], [-PI / 2, 0, 0], blade, [1, 1, 0.4]);
  // Орбита мелких осколков.
  const orbit = k.keep(k.group([0, 1.2, 0], null, root, 'orbit'));
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * PI * 2;
    k.oct(0.06, core, [Math.cos(a) * 0.62, Math.sin(i * 2) * 0.2, Math.sin(a) * 0.62], null, orbit, [0.7, 1.4, 0.7]);
  }
  return { root, rig, animate(delta, time) { orbit.rotation.y = time * 1.6; } };
}

// =============================================================================
// ИЩЕЙКА КРАСНОГО ДВОРА — охотник в маске пса, крюк на цепи, фонарь
// =============================================================================
export function buildHound(k, t = {}) {
  const root = k.group(null, null, null, 'hound');
  const coat = k.mat(t.cloth ?? 0x8f2432);
  const coatDrape = k.mat(t.cloth ?? 0x8f2432, { side: 2, key: 'drape' });
  const leather = k.mat(t.rust ?? 0x5a1a20);
  const plate = k.mat(t.armor ?? 0xb03a2a);
  const bone = k.mat(0xd8ceac);
  const boneOld = k.mat(0x8b8978);
  const iron = k.mat(0x3a3440);
  const eye = k.glow(t.eye ?? 0xffb04a);
  const lamp = k.glow(0xffc66b);

  const rig = humanoid(k, root, {
    pelvis: leather, headY: 1.56,
    leg: { thigh: leather, shin: leather, boot: iron, knee: plate, w: 0.18, d: 0.2 },
    arm: { upper: coat, fore: leather, hand: iron, cuff: plate, w: 0.17, d: 0.18, len: 0.68 },
  });
  // Сутулый торс охотника.
  const torso = k.group([0, 1.08, 0], [0.18, 0, 0], root);
  k.cyl(0.3, 0.26, 0.6, 6, coat, null, null, torso, [1, 1, 0.7]);
  k.box(0.08, 0.56, 0.24, leather, [0, 0, 0], [0, 0, 0.5], torso, [1, 1, 1]); // перевязь
  for (let i = 0; i < 3; i += 1) k.box(0.05, 0.08, 0.04, plate, [-0.08 + i * 0.08, -0.04 + i * 0.1, -0.2], [0, 0, 0.5], torso);
  k.cyl(0.24, 0.3, 0.16, 6, coat, [0, 0.32, 0.02], null, torso);          // высокий ворот
  // Длиннополый плащ до икр, разрез сзади.
  k.drape(0.32, 0.5, 1.05, 7, PI * 1.225, PI * 1.55, coatDrape, [0, 0.82, 0], null, root);
  k.tatters(0.5, 0.3, 9, 0.06, 0.18, 0.12, coat, root, { arc: PI * 1.4, start: PI * 1.3 });
  k.pauldron(-0.4, 1.42, 0.17, plate, root, leather);
  k.pauldron(0.4, 1.42, 0.17, plate, root, leather);

  // Голова: собачий череп-маска с длинной мордой, треуголка.
  const h = rig.head;
  k.sphere(0.19, 6, 5, boneOld, [0, 0.1, 0.02], null, h);
  k.box(0.2, 0.17, 0.3, bone, [0, 0.06, -0.24], [0.1, 0, 0], h);
  k.box(0.14, 0.1, 0.18, bone, [0, 0.0, -0.44], [0.16, 0, 0], h);
  k.box(0.13, 0.04, 0.26, boneOld, [0, -0.06, -0.3], [0.05, 0, 0], h);   // нижняя челюсть
  for (let i = 0; i < 4; i += 1) {
    for (const s of [-1, 1]) k.cone(0.015, 0.05, 3, bone, [s * 0.05, -0.04, -0.2 - i * 0.07], [PI, 0, 0], h);
  }
  for (const s of [-1, 1]) {
    k.box(0.05, 0.03, 0.02, eye, [s * 0.07, 0.12, -0.36], [0, s * 0.3, 0], h);
    k.cone(0.06, 0.2, 4, boneOld, [s * 0.13, 0.28, 0.02], [0.2, 0, -s * 0.4], h);   // уши
  }
  k.cyl(0.36, 0.38, 0.04, 3, leather, [0, 0.3, 0.02], [0, PI, 0], h);       // треуголка
  k.cyl(0.18, 0.21, 0.16, 6, leather, [0, 0.38, 0.02], null, h);
  k.box(0.04, 0.2, 0.04, coat, [0.14, 0.44, 0.08], [0.3, 0, -0.4], h);      // перо

  // Фонарь на поясе.
  const lantern = k.group([-0.26, 0.74, -0.18], null, root);
  k.box(0.1, 0.13, 0.1, iron, [0, 0, 0], null, lantern, [1, 1, 1]);
  k.box(0.07, 0.09, 0.105, lamp, [0, 0, 0], null, lantern);
  k.cone(0.07, 0.06, 4, iron, [0, 0.09, 0], null, lantern);

  // Оружие: тяжёлый крюк-гарпун на цепи.
  const hook = k.group([0.02, -0.66, -0.06], [0.2, 0, 0], rig.weaponArm);
  k.cyl(0.035, 0.04, 0.6, 5, leather, [0, 0, -0.22], [PI / 2, 0, 0], hook);
  k.torus(0.16, 0.035, 3, 7, PI * 1.2, iron, [0, -0.08, -0.62], [0, PI / 2, 0.4], hook);
  k.cone(0.05, 0.16, 4, iron, [0, -0.2, -0.48], [PI * 0.85, 0, 0], hook);
  k.chain([0, 0, 0], [0, -0.3, 0.1], 3, iron, hook, 0.03);
  return { root, rig };
}

// =============================================================================
// КАРАВАННЫЙ НАЛЁТЧИК — замотанный мародёр с серпом и ворованным скарбом
// =============================================================================
export function buildRaider(k, t = {}) {
  const root = k.group(null, null, null, 'raider');
  const rag = k.mat(t.cloth ?? 0x5b4a3e);
  const ragDrape = k.mat(t.cloth ?? 0x5b4a3e, { side: 2, key: 'drape' });
  const scarf = k.mat(t.armor ?? 0x7a2e3a);
  const leather = k.mat(t.rust ?? 0x4a3328);
  const skin = k.mat(t.skin ?? 0x9a8068);
  const brass = k.mat(0x97793f);
  const steel = k.mat(0x8a9aa0);
  const lens = k.glow(t.eye ?? 0xffb347);

  const rig = humanoid(k, root, {
    pelvis: leather, hipX: 0.16,
    leg: { thigh: rag, shin: leather, boot: leather, knee: rag, w: 0.18, d: 0.2 },
    arm: { upper: rag, fore: skin, hand: leather, cuff: rag, w: 0.16, d: 0.17, len: 0.64 },
  });
  // Обмотки на голенях и предплечьях.
  for (const leg of [rig.leftLeg, rig.rightLeg]) {
    for (let i = 0; i < 3; i += 1) k.box(0.18, 0.03, 0.2, rag, [0, -0.38 - i * 0.07, 0], [0, 0, 0.2], leg);
  }
  k.cyl(0.3, 0.26, 0.6, 6, leather, [0, 1.1, 0], null, root, [1, 1, 0.68]);
  // Пончо из лоскутов.
  k.cone(0.55, 0.62, 7, ragDrape, [0, 1.16, 0], null, root, [1, 1, 0.75], true);
  k.tatters(0.5, 0.88, 11, 0.06, 0.22, 0.13, rag, root);
  k.box(0.14, 0.12, 0.02, scarf, [0.15, 1.0, -0.39], [0, 0, 0.3], root);   // заплата
  // Рюкзак с ворованным: свёрток, котелок, часы.
  k.box(0.42, 0.46, 0.22, leather, [0, 1.1, 0.33], null, root);
  k.cyl(0.11, 0.11, 0.52, 6, rag, [0, 1.42, 0.36], [0, 0, PI / 2], root);
  k.cyl(0.1, 0.08, 0.12, 6, steel, [0.18, 0.88, 0.38], null, root);
  k.cyl(0.07, 0.07, 0.03, 8, brass, [-0.16, 1.2, 0.45], [PI / 2, 0, 0], root);
  // Голова: тюрбан-обмотка, очки-гогглы, шарф.
  const h = rig.head;
  k.sphere(0.19, 6, 5, skin, [0, 0.1, 0], null, h);
  k.sphere(0.22, 6, 4, rag, [0, 0.18, 0.02], null, h, [1, 0.85, 1]);
  k.torus(0.2, 0.05, 3, 7, PI * 2, scarf, [0, 0.0, -0.01], [PI / 2, 0, 0], h);
  k.box(0.3, 0.12, 0.08, scarf, [0, -0.02, -0.16], null, h);
  k.box(0.22, 0.24, 0.03, scarf, [0.08, -0.16, 0.18], [0.3, 0, 0.2], h);   // хвост шарфа
  for (const s of [-1, 1]) {
    k.cyl(0.055, 0.055, 0.05, 6, brass, [s * 0.075, 0.12, -0.19], [PI / 2, 0, 0], h);
    k.cyl(0.04, 0.04, 0.02, 6, lens, [s * 0.075, 0.12, -0.215], [PI / 2, 0, 0], h);
  }
  k.box(0.4, 0.025, 0.02, leather, [0, 0.12, -0.17], null, h);
  // Серп.
  const sickle = k.group([0.02, -0.64, -0.06], [0.3, 0, 0], rig.weaponArm);
  k.cyl(0.035, 0.04, 0.36, 5, leather, [0, 0, -0.12], [PI / 2, 0, 0], sickle);
  k.torus(0.22, 0.03, 3, 8, PI * 1.1, steel, [0, 0.18, -0.36], [0, PI / 2, PI * 0.95], sickle, [1, 1, 1.6]);
  // Нож за поясом.
  k.box(0.04, 0.24, 0.06, steel, [-0.22, 0.66, -0.16], [0, 0, 0.3], root);
  return { root, rig };
}

// =============================================================================
// ТОПЯНАЯ КАРАУЛЬНАЯ — утопленница-стражница: тина, лилия, гарпун
// =============================================================================
export function buildBogGuard(k, t = {}) {
  const root = k.group(null, null, null, 'bog_guard');
  const moss = k.mat(t.cloth ?? 0x1d3a22);
  const mossDrape = k.mat(t.cloth ?? 0x1d3a22, { side: 2, key: 'drape' });
  const reed = k.mat(t.armor ?? 0x2f4a33);
  const skin = k.mat(t.skin ?? 0x8aa08a);
  const rot = k.mat(t.rust ?? 0x36502a);
  const hair = k.mat(0x0f1f14);
  const pad = k.mat(0x3f7a3a, { side: 2 });
  const flower = k.glow(0xff8fb8);
  const eye = k.glow(t.eye ?? 0x8dffb0);

  const rig = humanoid(k, root, {
    headY: 1.58,
    leg: { thigh: skin, shin: rot, boot: rot, w: 0.14, d: 0.16, bootH: 0.12 },
    arm: { upper: skin, fore: skin, hand: rot, w: 0.12, d: 0.13, len: 0.7 },
  });
  // Юбка из тростника.
  for (let i = 0; i < 14; i += 1) {
    const a = (i / 14) * PI * 2;
    k.box(0.035, 0.5 + (i % 3) * 0.08, 0.025, reed, [Math.sin(a) * 0.27, 0.56, Math.cos(a) * 0.27], [0.12 * Math.cos(a), a, -0.12 * Math.sin(a)], root);
  }
  k.cyl(0.24, 0.3, 0.12, 7, rot, [0, 0.8, 0], null, root);
  // Узкий торс, обмотанный тиной.
  k.cyl(0.26, 0.22, 0.6, 6, skin, [0, 1.1, 0], null, root, [1, 1, 0.7]);
  k.cone(0.4, 0.5, 6, mossDrape, [0, 1.3, 0], null, root, [1, 1, 0.8], true);
  k.tatters(0.38, 1.06, 10, 0.1, 0.42, 0.08, moss, root, { tilt: 0.08 });
  for (let i = 0; i < 4; i += 1) k.box(0.48, 0.03, 0.34, rot, [0, 0.9 + i * 0.12, 0], [0, 0, (i % 2 ? 1 : -1) * 0.2], root);
  // Голова: впалое лицо, мокрые волосы до пояса, шляпа-кувшинка.
  const h = rig.head;
  k.cyl(0.06, 0.08, 0.14, 5, skin, [0, -0.08, 0], null, h);
  k.sphere(0.18, 6, 5, skin, [0, 0.1, 0], null, h, [0.9, 1.1, 0.95]);
  for (const s of [-1, 1]) k.box(0.05, 0.03, 0.02, eye, [s * 0.065, 0.13, -0.165], null, h);
  k.box(0.08, 0.02, 0.02, rot, [0, 0.02, -0.17], null, h);
  k.dome(0.2, 6, 3, PI / 2, hair, [0, 0.13, 0.05], [0.75, 0, 0], h, [1.05, 1.1, 1.1]);
  k.tatters(0.17, 0.16, 9, 0.35, 0.75, 0.07, hair, h, { arc: PI * 1.3, start: -PI * 0.65, tilt: 0.05 });
  k.cyl(0.38, 0.38, 0.02, 8, pad, [0, 0.32, 0], [0.12, 0, 0.06], h);
  k.box(0.1, 0.03, 0.4, k.mat(0x0f1f14), [0.18, 0.33, 0], [0, 0.4, 0], h);   // надрез листа
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * PI * 2;
    k.cone(0.04, 0.1, 4, flower, [-0.12 + Math.cos(a) * 0.05, 0.38, -0.08 + Math.sin(a) * 0.05], [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6], h);
  }
  // Гарпун с рыболовным крюком и болтающейся ряской.
  const harpoon = k.group([0.02, -0.66, -0.04], null, rig.weaponArm);
  k.cyl(0.025, 0.03, 1.9, 5, rot, [0, 0.45, 0], null, harpoon);
  k.cone(0.05, 0.26, 4, reed, [0, 1.52, 0], null, harpoon);
  k.torus(0.08, 0.02, 3, 6, PI * 1.3, reed, [0.07, 1.34, 0], [0, 0, PI * 0.6], harpoon);
  k.tatters(0.04, 1.3, 3, 0.15, 0.3, 0.04, moss, harpoon, { tilt: 0.02 });
  return { root, rig };
}

// =============================================================================
// ЗАВОДНОЙ МОГИЛЬЩИК — латунный автомат с лопатой, ключом и лампой-головой
// =============================================================================
export function buildGravedigger(k, t = {}) {
  const root = k.group(null, null, null, 'gravedigger');
  const cloth = k.mat(t.cloth ?? 0x57493a);
  const clothDrape = k.mat(t.cloth ?? 0x57493a, { side: 2, key: 'drape' });
  const brass = k.mat(t.armor ?? 0x97793f);
  const bone = k.mat(t.skin ?? 0xcabfa4);
  const rust = k.mat(t.rust ?? 0x6b5326);
  const iron = k.mat(0x3a3530);
  const lamp = k.glow(t.eye ?? 0xffd166);

  const rig = humanoid(k, root, {
    pelvis: iron,
    leg: { thigh: iron, shin: brass, boot: rust, knee: brass, w: 0.15, d: 0.17 },
    arm: { upper: iron, fore: brass, hand: rust, cuff: brass, w: 0.14, d: 0.15, len: 0.66 },
  });
  // Поршни на бёдрах.
  for (const leg of [rig.leftLeg, rig.rightLeg]) k.cyl(0.035, 0.035, 0.42, 5, brass, [0, -0.25, 0.12], null, leg);
  // Корпус-бочонок с окошком механизма.
  k.cyl(0.32, 0.3, 0.66, 7, brass, [0, 1.1, 0], null, root, [1, 1, 0.78]);
  for (const y of [0.82, 1.4]) k.cyl(0.33, 0.33, 0.05, 7, rust, [0, y, 0], null, root, [1, 1, 0.8]);
  k.box(0.32, 0.32, 0.04, iron, [0, 1.12, -0.23], null, root);
  const chestGear = k.keep(k.group([0, 1.12, -0.26], null, root, 'chest_gear'));
  k.gear(0.11, 0.03, 8, brass, rust, null, null, chestGear, 'z');
  // Рваный сюртук поверх механизма.
  k.drape(0.34, 0.44, 0.95, 7, PI * 1.25, PI * 1.5, clothDrape, [0, 1.0, 0], null, root);
  k.tatters(0.44, 0.53, 9, 0.08, 0.24, 0.12, cloth, root, { arc: PI * 1.4, start: PI * 1.3 });
  // Заводной ключ на спине (крутится).
  const key = k.keep(k.group([0, 1.18, 0.3], [PI / 2, 0, 0], root, 'wind_key'));
  k.cyl(0.03, 0.03, 0.2, 5, brass, [0, 0.1, 0], null, key);
  for (const s of [-1, 1]) k.torus(0.08, 0.025, 3, 6, PI * 2, brass, [s * 0.09, 0.24, 0], null, key, [1, 1.3, 1]);
  // Голова: стеклянный колпак с лампой, череп-циферблат, котелок.
  const h = rig.head;
  k.cyl(0.07, 0.09, 0.14, 5, iron, [0, -0.08, 0], null, h);
  k.cyl(0.17, 0.19, 0.3, 7, bone, [0, 0.12, 0], null, h);
  for (const s of [-1, 1]) k.cyl(0.045, 0.045, 0.02, 6, lamp, [s * 0.07, 0.15, -0.17], [PI / 2, 0, 0], h);
  for (let i = 0; i < 5; i += 1) k.box(0.022, 0.04, 0.02, iron, [(i - 2) * 0.035, 0.03, -0.18], null, h);
  k.cyl(0.26, 0.26, 0.03, 8, iron, [0, 0.28, 0], null, h);
  k.cyl(0.15, 0.17, 0.26, 7, iron, [0, 0.42, 0], null, h);
  k.cyl(0.175, 0.175, 0.05, 7, brass, [0, 0.32, 0], null, h);
  k.sphere(0.06, 5, 4, lamp, [0, 0.6, 0], null, h);
  // Лопата могильщика.
  const shovel = k.group([0.02, -0.64, -0.04], null, rig.weaponArm);
  k.cyl(0.03, 0.03, 1.4, 5, rust, [0, 0.0, -0.08], [1.25, 0, 0], shovel);
  k.box(0.26, 0.04, 0.34, iron, [0, -0.22, -0.74], [1.25, 0, 0], shovel);
  k.box(0.2, 0.05, 0.06, brass, [0, 0.21, 0.55], [1.25, 0, 0], shovel);
  return {
    root, rig,
    animate(delta, time) {
      key.rotation.y = time * 2.2;
      chestGear.rotation.z = -time * 1.4;
    },
  };
}

// =============================================================================
// ПЕПЕЛЬНЫЙ ПОСЛУШНИК — монах без лица, кадило и серп
// =============================================================================
export function buildAshAcolyte(k, t = {}) {
  const root = k.group(null, null, null, 'ash_acolyte');
  const robe = k.mat(t.cloth ?? 0x3a3438);
  const robeDrape = k.mat(t.cloth ?? 0x3a3438, { side: 2, key: 'drape' });
  const ash = k.mat(t.armor ?? 0x4b4348);
  const skin = k.mat(t.skin ?? 0x9a93a8);
  const char = k.mat(t.rust ?? 0x2f2a2e);
  const voidM = k.mat(0x07040a);
  const rope = k.mat(0x6b5a46);
  const ember = k.glow(t.eye ?? 0xff9552);

  const rig = humanoid(k, root, {
    headY: 1.58,
    leg: { thigh: char, shin: char, boot: char, w: 0.15, d: 0.17, bootH: 0.12 },
    arm: { upper: robe, fore: robe, hand: skin, cuff: ash, w: 0.2, d: 0.2, len: 0.64 },
  });
  // Ряса до щиколоток.
  k.cyl(0.26, 0.46, 1.2, 7, robeDrape, [0, 0.78, 0], null, root, null, true);
  k.tatters(0.46, 0.2, 12, 0.04, 0.14, 0.12, robe, root, { tilt: 0.1 });
  k.cyl(0.3, 0.26, 0.56, 6, robe, [0, 1.12, 0], null, root, [1, 1, 0.72]);
  k.torus(0.27, 0.035, 3, 7, PI * 2, rope, [0, 0.9, 0], [PI / 2, 0, 0], root, [1, 0.75, 1]);
  k.box(0.04, 0.4, 0.04, rope, [-0.1, 0.68, -0.2], null, root);
  // Чётки из углей.
  for (let i = 0; i < 7; i += 1) {
    const a = -1.0 + i * 0.33;
    k.sphere(0.03, 4, 3, i % 3 === 1 ? ember : char, [Math.sin(a) * 0.22, 1.28 - Math.cos(a) * 0.16, -0.2], null, root);
  }
  // Капюшон: глубокий конус, внутри — пустота с двумя углями.
  const h = rig.head;
  k.cone(0.3, 0.62, 6, robe, [0, 0.2, 0.04], [-0.12, 0, 0], h);
  k.cyl(0.26, 0.3, 0.12, 6, ash, [0, -0.08, 0.02], null, h);
  k.sphere(0.17, 6, 4, voidM, [0, 0.08, -0.08], null, h);
  for (const s of [-1, 1]) k.box(0.04, 0.025, 0.02, ember, [s * 0.06, 0.1, -0.24], null, h);
  // Кадило на цепи (качается) в левой руке.
  const censer = k.keep(k.group([0, -0.64, 0], null, rig.leftArm, 'censer'));
  k.chain([0, 0, 0], [0, -0.32, 0], 4, char, censer, 0.025);
  k.sphere(0.09, 6, 4, ash, [0, -0.4, 0], null, censer);
  k.sphere(0.05, 5, 3, ember, [0, -0.4, 0], null, censer, [1.4, 0.6, 1.4]);
  k.cone(0.07, 0.08, 6, char, [0, -0.32, 0], null, censer);
  // Серп-жнец.
  const scythe = k.group([0.02, -0.64, -0.04], null, rig.weaponArm);
  k.cyl(0.03, 0.03, 1.3, 5, char, [0, 0.3, 0], null, scythe);
  k.torus(0.32, 0.035, 3, 8, PI * 0.9, ash, [0, 0.92, -0.3], [0, PI / 2, PI * 0.02], scythe, [1, 1, 2.2]);
  return {
    root, rig,
    animate(delta, time) {
      censer.rotation.x = Math.sin(time * 2.1) * 0.35;
      censer.rotation.z = Math.cos(time * 1.7) * 0.15;
    },
  };
}

// =============================================================================
// ГРАНЁНЫЙ ЧАСОВОЙ — кристаллический рыцарь с алебардой
// =============================================================================
export function buildCrystalSentinel(k, t = {}) {
  const root = k.group(null, null, null, 'crystal_sentinel');
  const cloth = k.mat(t.cloth ?? 0x2f5372);
  const plate = k.mat(t.armor ?? 0x5c82a8);
  const ice = k.mat(t.skin ?? 0xbfe6ff);
  const dark = k.mat(t.rust ?? 0x274a66);
  const glowM = k.glow(t.eye ?? 0xcaeaff);

  const rig = humanoid(k, root, {
    pelvis: dark,
    leg: { thigh: dark, shin: plate, boot: plate, knee: ice, w: 0.19, d: 0.21 },
    arm: { upper: dark, fore: plate, hand: plate, cuff: ice, w: 0.17, d: 0.18, len: 0.64 },
  });
  k.oct(0.38, plate, [0, 1.1, 0], [0, PI / 4, 0], root, [1.1, 0.95, 0.7]);
  k.oct(0.08, glowM, [0, 1.15, -0.25], null, root, [1, 1.6, 0.4]);
  k.box(0.5, 0.3, 0.06, cloth, [0, 0.62, -0.18], null, root);
  k.tatters(0.2, 0.48, 3, 0.1, 0.18, 0.15, cloth, root, { arc: 0.9, start: PI - 0.45, tilt: -0.1 });
  for (const s of [-1, 1]) {
    k.oct(0.2, ice, [s * 0.42, 1.48, 0], [0, 0, s * 0.5], root, [1, 0.7, 1]);
    k.cone(0.06, 0.34, 4, ice, [s * 0.5, 1.68, 0.04], [0, 0, -s * 0.5], root);
    k.cone(0.045, 0.22, 4, ice, [s * 0.38, 1.66, 0.12], [0.3, 0, -s * 0.2], root);
  }
  // Шлем-грань с хрустальным гребнем и щелью-светом.
  const h = rig.head;
  k.cyl(0.21, 0.25, 0.36, 6, plate, [0, 0.14, 0], null, h);
  k.cone(0.21, 0.18, 6, plate, [0, 0.41, 0], null, h);
  k.box(0.3, 0.035, 0.03, glowM, [0, 0.16, -0.225], null, h);
  k.box(0.035, 0.12, 0.03, glowM, [0, 0.08, -0.225], null, h);
  for (let i = 0; i < 3; i += 1) k.cone(0.05, 0.3 - i * 0.06, 4, ice, [0, 0.52 - i * 0.03, 0.04 + i * 0.1], [0.4 + i * 0.25, 0, 0], h);
  // Алебарда с кристаллическим лезвием.
  const halberd = k.group([0.02, -0.64, -0.04], null, rig.weaponArm);
  k.cyl(0.03, 0.03, 2.2, 5, dark, [0, 0.5, 0], null, halberd);
  k.oct(0.24, ice, [0, 1.6, -0.12], null, halberd, [0.2, 1.1, 0.8]);
  k.cone(0.05, 0.3, 4, ice, [0, 1.78, 0], null, halberd);
  k.oct(0.05, glowM, [0, 1.42, 0], null, halberd);
  return { root, rig };
}

// =============================================================================
// ЗЕРКАЛЬНЫЙ ГВАРДЕЕЦ — гвардия Королевы: кивер, эполеты, зеркальный щит
// =============================================================================
export function buildMirrorGuard(k, t = {}) {
  const root = k.group(null, null, null, 'mirror_guard');
  const coat = k.mat(t.cloth ?? 0x6b2340);
  const coatDrape = k.mat(t.cloth ?? 0x6b2340, { side: 2, key: 'drape' });
  const pink = k.mat(t.armor ?? 0x9a5270);
  const skin = k.mat(t.skin ?? 0xe6d3ac);
  const dark = k.mat(t.rust ?? 0x571c33);
  const gold = k.mat(0xc9a35f);
  const white = k.mat(0xe8e0d0);
  const mirror = k.mat(0xc8d8e8);
  const shine = k.glow(t.eye ?? 0xff9ad2);

  const rig = humanoid(k, root, {
    pelvis: white,
    leg: { thigh: white, shin: dark, boot: dark, w: 0.17, d: 0.19, bootH: 0.3 },
    arm: { upper: coat, fore: coat, hand: white, cuff: gold, w: 0.16, d: 0.17, len: 0.64 },
  });
  // Мундир с полами, перевязь, ряд пуговиц.
  k.cyl(0.3, 0.27, 0.6, 6, coat, [0, 1.1, 0], null, root, [1, 1, 0.7]);
  k.drape(0.3, 0.4, 0.5, 6, -PI * 0.45, PI * 0.9, coatDrape, [0, 0.62, 0], null, root);
  k.box(0.08, 0.66, 0.42, pink, [0, 1.1, 0], [0, 0, -0.55], root, [1, 1, 1]);
  for (let i = 0; i < 4; i += 1) k.sphere(0.022, 4, 3, gold, [-0.08, 0.92 + i * 0.12, -0.215], null, root);
  for (const s of [-1, 1]) {
    k.cyl(0.14, 0.16, 0.05, 6, gold, [s * 0.4, 1.46, 0], [0, 0, s * 0.2], root);
    k.tatters(0.15, 1.44, 5, 0.06, 0.1, 0.03, gold, k.group([s * 0.4, 0, 0], null, root), { tilt: 0.05 });
  }
  k.cyl(0.17, 0.2, 0.12, 6, white, [0, 1.42, 0], null, root);
  // Голова: высокий кивер с плюмажем и сердечком-кокардой.
  const h = rig.head;
  k.sphere(0.17, 6, 5, skin, [0, 0.1, 0], null, h);
  for (const s of [-1, 1]) k.box(0.045, 0.03, 0.02, dark, [s * 0.06, 0.12, -0.165], null, h);
  k.box(0.1, 0.02, 0.02, dark, [0, 0.03, -0.165], null, h);
  k.cyl(0.17, 0.19, 0.52, 7, pink, [0, 0.46, 0], null, h);
  k.cyl(0.2, 0.2, 0.04, 7, gold, [0, 0.22, 0], null, h);
  k.box(0.34, 0.03, 0.14, dark, [0, 0.22, -0.16], [0.25, 0, 0], h);
  k.heart(0.1, gold, [0, 0.5, -0.18], null, h, 0.02);
  k.cone(0.06, 0.4, 5, white, [0.1, 0.86, 0], [0, 0, -0.25], h);
  k.cone(0.05, 0.32, 5, shine, [0.14, 0.8, 0.04], [0, 0, -0.45], h);
  // Зеркальный щит (левая рука) и сабля (правая).
  const shield = k.group([0, -0.4, -0.15], [0, 0, 0], rig.leftArm);
  k.cyl(0.32, 0.32, 0.05, 8, gold, null, [PI / 2, 0, 0], shield);
  k.cyl(0.27, 0.27, 0.055, 8, mirror, [0, 0, -0.005], [PI / 2, 0, 0], shield);
  k.box(0.05, 0.36, 0.01, shine, [-0.06, 0.04, -0.035], [0, 0, 0.5], shield);
  k.heart(0.1, dark, [0, 0, -0.036], null, shield, 0.01);
  const sabre = k.group([0.02, -0.64, -0.06], [0.3, 0, 0], rig.weaponArm);
  k.cyl(0.035, 0.035, 0.2, 5, dark, [0, 0, -0.06], [PI / 2, 0, 0], sabre);
  k.torus(0.1, 0.018, 3, 6, PI, gold, [0, -0.05, -0.08], [0, PI / 2, 0], sabre);
  k.box(0.03, 0.08, 0.95, mirror, [0, -0.02, -0.64], [0.06, 0, 0], sabre);
  return { root, rig };
}

// =============================================================================
// БОССЫ
// =============================================================================

/** ТОПЯНОЙ ИДОЛ — каменный тотем во мху на корнях-ногах, дубина из коряги. */
export function buildBogIdol(k, t = {}) {
  const root = k.group(null, null, null, 'bog_idol');
  const moss = k.mat(t.cloth ?? 0x24402a);
  const stone = k.mat(t.armor ?? 0x3f5c3a);
  const pale = k.mat(t.skin ?? 0x9fb89b);
  const root2 = k.mat(t.rust ?? 0x2c4426);
  const wood = k.mat(0x3a2a1c);
  const eye = k.glow(t.eye ?? 0xb6ffa9);
  const shroom = k.glow(0xd7ff7a);

  const rig = humanoid(k, root, {
    hipX: 0.24, hipY: 0.6, shoulderX: 0.62, shoulderY: 1.38, headY: 1.62,
    leg: { thigh: root2, shin: wood, boot: root2, w: 0.26, d: 0.28, toe: 0.2, flare: 1.3 },
    arm: { upper: stone, fore: root2, hand: stone, w: 0.26, d: 0.26, len: 0.82, handR: 0.12 },
  });
  // Корни, расползающиеся от ступней.
  for (const leg of [rig.leftLeg, rig.rightLeg]) {
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * PI * 2 + 0.4;
      k.cone(0.05, 0.4, 4, wood, [Math.sin(a) * 0.18, -0.55, Math.cos(a) * 0.18], [Math.cos(a) * 1.2, 0, -Math.sin(a) * 1.2], leg);
    }
  }
  // Глыба-торс.
  k.ico(0.58, stone, [0, 1.06, 0], [0.2, 0.4, 0], root, [1.05, 0.9, 0.8]);
  k.ico(0.4, moss, [0, 1.32, 0.12], [0.5, 0, 0.3], root, [1.3, 0.6, 0.9]);
  k.tatters(0.5, 1.06, 12, 0.2, 0.6, 0.08, moss, root, { tilt: 0.12 });
  for (const s of [-1, 1]) {
    k.ico(0.26, stone, [s * 0.6, 1.42, 0], null, root);
    for (let i = 0; i < 3; i += 1) k.sphere(0.05 + i * 0.015, 5, 3, shroom, [s * (0.58 + i * 0.07), 1.62 - i * 0.04, 0.08 - i * 0.07], null, root, [1.4, 0.5, 1.4]);
  }
  // Резная голова-тотем: надбровье, глаза-провалы, рот-щель.
  const h = rig.head;
  k.box(0.56, 0.62, 0.48, stone, [0, 0.24, 0], null, h);
  k.box(0.62, 0.1, 0.18, pale, [0, 0.36, -0.2], null, h);
  for (const s of [-1, 1]) {
    k.box(0.14, 0.1, 0.04, eye, [s * 0.13, 0.26, -0.24], null, h);
    k.box(0.08, 0.3, 0.06, root2, [s * 0.3, 0.2, -0.18], null, h);
  }
  k.box(0.34, 0.08, 0.04, eye, [0, 0.04, -0.24], null, h);
  for (let i = 0; i < 4; i += 1) k.box(0.05, 0.08, 0.04, pale, [(i - 1.5) * 0.08, 0.06, -0.25], null, h);
  // Корона из корней-рогов.
  for (let i = 0; i < 6; i += 1) {
    const a = -1.2 + i * 0.48;
    k.cone(0.05, 0.5 + (i % 2) * 0.25, 4, wood, [Math.sin(a) * 0.24, 0.72, Math.cos(a) * 0.1], [0, 0, -a * 0.7], h);
  }
  // Дубина-коряга с вбитыми шипами.
  const club = k.group([0.02, -0.82, -0.06], [0.4, 0, 0], rig.weaponArm);
  k.cyl(0.08, 0.17, 1.2, 6, wood, [0, -0.0, -0.55], [PI / 2, 0, 0], club);
  for (let i = 0; i < 6; i += 1) {
    const a = i * 1.1;
    k.cone(0.04, 0.16, 4, pale, [Math.cos(a) * 0.15, Math.sin(a) * 0.15, -0.8 - (i % 3) * 0.12], [Math.sin(a) * 1.4, 0, -Math.cos(a) * 1.4], club);
  }
  k.tatters(0.12, 0, 4, 0.2, 0.4, 0.06, moss, k.group([0, 0, -0.9], null, club), { tilt: 0.05 });
  return { root, rig };
}

/** ЧАСОВОЙ ЛИК — напольные часы на ногах: лицо-циферблат, маятник, меч-стрелка. */
export function buildClockFace(k, t = {}) {
  const root = k.group(null, null, null, 'clock_face');
  const wood = k.mat(t.cloth ?? 0x3f352a);
  const brass = k.mat(t.armor ?? 0x8a6a3c);
  const dial = k.mat(t.skin ?? 0xd8cba8);
  const dark = k.mat(t.rust ?? 0x57421e);
  const ink = k.mat(0x1a120c);
  const glowM = k.glow(t.eye ?? 0x59f2d6);

  const rig = humanoid(k, root, {
    hipX: 0.2, shoulderX: 0.54, shoulderY: 1.42, headY: 1.72,
    leg: { thigh: dark, shin: brass, boot: wood, knee: brass, w: 0.2, d: 0.22, toe: 0.16 },
    arm: { upper: dark, fore: brass, hand: brass, cuff: wood, w: 0.18, d: 0.18, len: 0.72 },
  });
  // Корпус-футляр с окном маятника.
  k.box(0.74, 0.86, 0.46, wood, [0, 1.1, 0], null, root);
  k.box(0.8, 0.08, 0.52, brass, [0, 1.56, 0], null, root);
  k.box(0.8, 0.08, 0.52, brass, [0, 0.66, 0], null, root);
  k.box(0.36, 0.62, 0.02, ink, [0, 1.08, -0.235], null, root);
  for (const s of [-1, 1]) k.box(0.04, 0.66, 0.03, brass, [s * 0.2, 1.08, -0.24], null, root);
  const pendulum = k.keep(k.group([0, 1.36, -0.24], null, root, 'pendulum'));
  k.box(0.02, 0.42, 0.02, brass, [0, -0.21, -0.01], null, pendulum);
  k.cyl(0.08, 0.08, 0.02, 8, glowM, [0, -0.44, -0.01], [PI / 2, 0, 0], pendulum);
  for (const s of [-1, 1]) k.gear(0.12, 0.04, 7, brass, dark, [s * 0.5, 1.46, 0], [0, 0, PI / 2], root, 'y');
  // Голова: огромный циферблат, смотрящий в −Z.
  const h = rig.head;
  k.cyl(0.46, 0.46, 0.14, 10, brass, [0, 0.3, 0], [PI / 2, 0, 0], h);
  k.cyl(0.4, 0.4, 0.15, 10, dial, [0, 0.3, -0.005], [PI / 2, 0, 0], h);
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * PI * 2;
    k.box(0.03, i % 3 === 0 ? 0.1 : 0.05, 0.02, ink, [Math.sin(a) * 0.33, 0.3 + Math.cos(a) * 0.33, -0.085], [0, 0, -a], h);
  }
  const hourHand = k.keep(k.group([0, 0.3, -0.09], null, h, 'hour'));
  k.box(0.04, 0.22, 0.015, ink, [0, 0.1, 0], null, hourHand);
  const minuteHand = k.keep(k.group([0, 0.3, -0.095], null, h, 'minute'));
  k.box(0.025, 0.32, 0.015, ink, [0, 0.15, 0], null, minuteHand);
  k.cyl(0.04, 0.04, 0.03, 6, glowM, [0, 0.3, -0.1], [PI / 2, 0, 0], h);
  // Два «глаза» — римские IX и III светятся, как зрачки.
  for (const s of [-1, 1]) k.box(0.07, 0.07, 0.02, glowM, [s * 0.2, 0.36, -0.09], [0, 0, PI / 4], h);
  // Колокол-корона.
  k.dome(0.16, 7, 3, PI / 2, brass, [0, 0.76, 0], null, h, [1, 1.1, 1]);
  k.sphere(0.04, 5, 3, brass, [0, 0.95, 0], null, h);
  for (const s of [-1, 1]) k.cone(0.06, 0.2, 5, dark, [s * 0.38, 0.66, 0], [0, 0, -s * 0.6], h);
  // Оружие: меч-стрелка с наконечником-копьём.
  const sword = k.group([0.02, -0.72, -0.06], [0.3, 0, 0], rig.weaponArm);
  k.cyl(0.04, 0.04, 0.3, 5, dark, [0, 0, -0.1], [PI / 2, 0, 0], sword);
  k.torus(0.07, 0.02, 3, 6, PI * 2, brass, [0, 0, -0.26], null, sword);
  k.box(0.05, 0.03, 1.1, ink, [0, 0, -0.85], null, sword);
  k.cone(0.12, 0.3, 4, ink, [0, 0, -1.5], [-PI / 2, 0, 0], sword, [1, 1, 0.25]);
  k.box(0.18, 0.03, 0.06, brass, [0, 0, -0.32], null, sword);
  return {
    root, rig,
    animate(delta, time) {
      pendulum.rotation.z = Math.sin(time * 3.0) * 0.4;
      minuteHand.rotation.z = -time * 1.2;
      hourHand.rotation.z = -time * 0.1;
    },
  };
}

/** ПЕПЕЛЬНЫЙ РЫЦАРЬ — обугленные латы, рогатый шлем, тлеющий двуручник. */
export function buildAshKnight(k, t = {}) {
  const root = k.group(null, null, null, 'ash_knight');
  const cape = k.mat(t.cloth ?? 0x241f23, { side: 2 });
  const capeS = k.mat(t.cloth ?? 0x241f23);
  const plate = k.mat(t.armor ?? 0x554b52);
  const bone = k.mat(t.skin ?? 0xb8a8b0);
  const char = k.mat(t.rust ?? 0x3a3338);
  const ember = k.glow(t.eye ?? 0xff7043);
  const emberDim = k.glow(0xa8361c);

  const rig = humanoid(k, root, {
    hipX: 0.19, shoulderX: 0.52, shoulderY: 1.44, headY: 1.66,
    pelvis: char,
    leg: { thigh: char, shin: plate, boot: plate, knee: plate, w: 0.21, d: 0.23, toe: 0.14 },
    arm: { upper: char, fore: plate, hand: plate, cuff: plate, w: 0.2, d: 0.21, len: 0.68 },
  });
  // Латный корпус с трещинами-углями.
  k.cyl(0.38, 0.3, 0.66, 6, plate, [0, 1.12, 0], [0, PI / 6, 0], root, [1, 1, 0.7]);
  k.box(0.04, 0.3, 0.02, ember, [0.06, 1.12, -0.25], [0, 0, 0.4], root);
  k.box(0.03, 0.18, 0.02, emberDim, [-0.12, 1.2, -0.25], [0, 0, -0.5], root);
  for (let i = 0; i < 3; i += 1) k.cyl(0.32 - i * 0.02, 0.3 - i * 0.02, 0.08, 6, plate, [0, 0.82 - i * 0.08, 0], null, root, [1, 1, 0.75]);
  k.tatters(0.3, 0.62, 8, 0.15, 0.3, 0.12, capeS, root, { arc: PI, start: PI / 2 });  // фартук-кольчуга
  for (const s of [-1, 1]) {
    k.pauldron(s * 0.48, 1.48, 0.27, plate, root, char);
    k.cone(0.06, 0.26, 4, char, [s * 0.56, 1.66, 0], [0, 0, -s * 0.5], root);
  }
  // Изорванный плащ.
  k.drape(0.36, 0.56, 1.3, 7, -PI / 2, PI, cape, [0, 0.84, 0.08], [0.08, 0, 0], root);
  k.tatters(0.56, 0.2, 10, 0.08, 0.3, 0.13, capeS, root, { arc: PI * 0.95, start: -PI * 0.47 });
  // Шлем-ведро с Т-прорезью, рога, корона пепла.
  const h = rig.head;
  k.cyl(0.24, 0.26, 0.44, 7, plate, [0, 0.16, 0], null, h);
  k.dome(0.24, 7, 2, PI / 2, plate, [0, 0.38, 0], null, h, [1, 0.6, 1]);
  k.box(0.3, 0.04, 0.03, ember, [0, 0.2, -0.25], null, h);
  k.box(0.05, 0.18, 0.03, ember, [0, 0.1, -0.25], null, h);
  for (const s of [-1, 1]) {
    const horn = k.group([s * 0.22, 0.34, 0], [0, 0, -s * 0.9], h);
    k.cone(0.07, 0.34, 5, bone, [0, 0.17, 0], null, horn);
    k.cone(0.045, 0.24, 5, bone, [s * 0.08, 0.4, 0], [0, 0, s * 0.9], horn);
  }
  // Двуручник с тлеющей кромкой.
  const sword = k.group([0.02, -0.68, -0.06], [0.3, 0, 0], rig.weaponArm);
  k.cyl(0.04, 0.04, 0.36, 5, char, [0, 0, -0.12], [PI / 2, 0, 0], sword);
  k.sphere(0.06, 5, 3, plate, [0, 0, 0.08], null, sword);
  k.box(0.46, 0.07, 0.08, plate, [0, 0, -0.32], null, sword);
  k.box(0.06, 0.16, 1.5, char, [0, 0, -1.1], null, sword);
  k.box(0.065, 0.04, 1.4, ember, [0, -0.07, -1.12], null, sword);
  k.cone(0.08, 0.2, 4, char, [0, 0, -1.94], [-PI / 2, 0, PI / 4], sword, [0.5, 1, 1]);
  return { root, rig };
}

/** ПРИЗМАТИЧЕСКИЙ ГОЛЕМ — гора кристаллов, кулак-друза вместо оружия. */
export function buildPrismGolem(k, t = {}) {
  const root = k.group(null, null, null, 'prism_golem');
  const deep = k.mat(t.cloth ?? 0x33587a);
  const crystal = k.mat(t.armor ?? 0x7499c2);
  const ice = k.mat(t.skin ?? 0xd6f0ff);
  const rockM = k.mat(t.rust ?? 0x2b4f6e);
  const glowM = k.glow(t.eye ?? 0xaef3ff);
  const prism = k.glow(0xffb7ff);

  const rig = humanoid(k, root, {
    hipX: 0.26, hipY: 0.58, shoulderX: 0.66, shoulderY: 1.36, headY: 1.5,
    leg: { thigh: rockM, shin: crystal, boot: rockM, w: 0.3, d: 0.3, toe: 0.12, flare: 1.2 },
    arm: { upper: rockM, fore: crystal, hand: null, w: 0.28, d: 0.28, len: 0.8, handR: 0.14 },
  });
  k.dodeca(0.6, crystal, [0, 1.06, 0], [0.3, 0.2, 0], root, [1.1, 0.95, 0.8]);
  k.oct(0.18, glowM, [0, 1.1, -0.38], null, root, [1, 1.3, 0.4]);
  k.ico(0.3, rockM, [0, 0.7, 0], null, root, [1.4, 0.7, 1]);
  // Друзы на спине и плечах — фирменный силуэт.
  const spikes = [[0, 1.6, 0.3, 0.12, 0.8, -0.5], [-0.3, 1.5, 0.35, 0.1, 0.6, -0.7], [0.32, 1.52, 0.32, 0.1, 0.65, -0.6],
    [-0.62, 1.62, 0.05, 0.11, 0.55, 0.0], [0.64, 1.66, 0.0, 0.12, 0.6, 0.0], [0.1, 1.3, 0.48, 0.08, 0.45, -1.0]];
  for (const [x, y, z, r, len, tilt] of spikes) {
    k.cone(r, len, 5, x === 0.1 ? prism : ice, [x, y, z], [tilt, 0, -x * 1.2], root);
  }
  for (const s of [-1, 1]) k.dodeca(0.3, crystal, [s * 0.66, 1.4, 0], [0.5, s, 0], root);
  // Маленькая голова, утопленная в плечи.
  const h = rig.head;
  k.oct(0.24, ice, [0, 0.12, -0.04], [0, PI / 4, 0], h, [1.2, 0.9, 1]);
  k.box(0.26, 0.05, 0.04, glowM, [0, 0.12, -0.26], null, h);
  // Кулаки-друзы на обеих руках (правый — «оружие»).
  for (const arm of [rig.leftArm, rig.weaponArm]) {
    const fist = k.group([0, -0.82, -0.02], null, arm);
    k.dodeca(0.24, rockM, null, [0.3, 0.6, 0], fist, [1, 1.1, 1]);
    for (let i = 0; i < 4; i += 1) {
      const a = i * 1.6;
      k.cone(0.06, 0.26, 4, ice, [Math.cos(a) * 0.14, -0.08, Math.sin(a) * 0.14 - 0.06], [Math.sin(a) * 1.2 + 0.5, 0, -Math.cos(a) * 1.2], fist);
    }
  }
  return { root, rig };
}

/** КОРОЛЕВА ЗЕРКАЛ — боевая форма (тот же облик, что у NPC, плюс риг). */
export function buildQueenBoss(k, t = {}) {
  const fig = buildQueenFigure(k, { combat: true, tint: t });
  return fig;
}

// =============================================================================
// Надстройки
// =============================================================================

/** ЧЕМПИОН ПЕНТАГРАММЫ: рога из пепла и кровавый нимб поверх любой модели. */
export function addChampionMarks(k, model) {
  const head = model.rig.head ?? model.root;
  const horn = k.mat(0x2b1b2e);
  const blood = k.glow(0xff2e45);
  const crown = k.group([0, 0.62, 0], null, head, 'champion');
  for (let i = 0; i < 5; i += 1) {
    const a = -1.1 + i * 0.55;
    k.cone(0.045, 0.3 + (i === 2 ? 0.15 : 0), 4, horn, [Math.sin(a) * 0.2, 0, Math.cos(a) * 0.06], [0, 0, -a * 0.8], crown);
  }
  const halo = k.keep(k.group([0, 0.32, 0.18], [0.25, 0, 0], head, 'halo'));
  k.torus(0.3, 0.02, 3, 5, PI * 2, blood, null, null, halo);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * PI * 2;
    const b = ((i + 2) / 5) * PI * 2;
    const x1 = Math.sin(a) * 0.3; const y1 = Math.cos(a) * 0.3;
    const x2 = Math.sin(b) * 0.3; const y2 = Math.cos(b) * 0.3;
    const len = Math.hypot(x2 - x1, y2 - y1);
    k.box(0.015, len, 0.015, blood, [(x1 + x2) / 2, (y1 + y2) / 2, 0], [0, 0, -Math.atan2(x2 - x1, y2 - y1)], halo);
  }
  const prev = model.animate;
  model.animate = (delta, time) => {
    prev?.(delta, time);
    halo.rotation.z = time * 0.8;
  };
  return model;
}

// =============================================================================
// Цветовые утилиты
// =============================================================================
export function darken(hex, f) {
  const r = Math.round(((hex >> 16) & 255) * f);
  const g = Math.round(((hex >> 8) & 255) * f);
  const b = Math.round((hex & 255) * f);
  return (r << 16) | (g << 8) | b;
}

export function lighten(hex, f) {
  const c = (v) => Math.min(255, Math.round(v * f));
  return (c((hex >> 16) & 255) << 16) | (c((hex >> 8) & 255) << 8) | c(hex & 255);
}
