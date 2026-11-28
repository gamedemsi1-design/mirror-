// FILE: src/characters/hero.js
// ОСКОЛОК — герой: беглый узник Зеркальной Тюрьмы.
// Капюшон, долгополый плащ (его материал перекрашивает «Смирительная
// рубашка»), разбитые кандалы на запястьях, фонарь у пояса и один глаз,
// светящийся отражённым светом. Риг совпадает с прежним Player.js:
//   leftLeg/rightLeg (±0.18, 0.56), freeArm (−0.48, 1.37),
//   weaponPivot (0.49, 1.38, −0.03) — в него Player кладёт swordArm и оружие.

const PI = Math.PI;

export const HERO_COAT_HEX = 0x3b5165;

export function buildHero(k) {
  const root = k.group(null, null, null, 'hero');
  // Один двусторонний материал на весь плащ: «Смирительная рубашка»
  // перекрашивает именно его (Player._coatMaterial) — подол обязан следовать.
  const coat = k.mat(HERO_COAT_HEX, { side: 2 });
  const coatDrape = coat;
  const leather = k.mat(0x76534b);
  const skin = k.mat(0xc5a28a);
  const steel = k.mat(0xa4b6bf);
  const shirt = k.mat(0x8f8676);
  const trousers = k.mat(0x2b2a35);
  const iron = k.mat(0x4a4650);
  const mirror = k.mat(0xc8d8e8);
  const magicEye = k.glow(0xbef579);
  const lampGlow = k.glow(0xd8ff9a);
  const rig = {};

  // Ноги: штаны узника, сапоги с отворотами, кандальное кольцо на лодыжке.
  rig.leftLeg = k.leg(-0.18, 0.56, { thigh: trousers, shin: trousers, boot: leather, w: 0.19, d: 0.21, bootH: 0.28 }, root);
  rig.rightLeg = k.leg(0.18, 0.56, { thigh: trousers, shin: trousers, boot: leather, w: 0.19, d: 0.21, bootH: 0.28 }, root);
  for (const leg of [rig.leftLeg, rig.rightLeg]) {
    k.box(0.23, 0.06, 0.27, leather, [0, -0.28, -0.02], null, leg);
  }
  k.torus(0.12, 0.025, 3, 6, PI * 2, iron, [0, -0.36, 0], [PI / 2, 0, 0], rig.leftLeg);
  k.chain([0, -0.38, 0.1], [0.05, -0.5, 0.2], 3, iron, rig.leftLeg, 0.025);

  // Таз, ремень с подсумками и фонарём.
  k.box(0.52, 0.2, 0.3, trousers, [0, 0.62, 0], null, root);
  k.box(0.6, 0.08, 0.36, leather, [0, 0.76, 0], null, root);
  k.box(0.09, 0.09, 0.04, steel, [0, 0.76, -0.19], null, root);
  k.box(0.14, 0.16, 0.1, leather, [0.27, 0.7, -0.1], [0, -0.3, 0], root);
  const lantern = k.group([-0.32, 0.66, -0.16], null, root);
  k.box(0.11, 0.15, 0.11, iron, null, null, lantern);
  k.box(0.08, 0.11, 0.115, lampGlow, null, null, lantern);
  k.cone(0.08, 0.07, 4, iron, [0, 0.11, 0], [0, PI / 4, 0], lantern);
  k.torus(0.04, 0.012, 3, 5, PI * 2, iron, [0, 0.17, 0], null, lantern);

  // Торс: рубаха узника под распахнутым плащом.
  k.cyl(0.3, 0.27, 0.6, 6, shirt, [0, 1.1, 0], null, root, [1, 1, 0.7]);
  for (let i = 0; i < 3; i += 1) k.box(0.36, 0.04, 0.02, trousers, [0, 0.92 + i * 0.16, -0.205], null, root); // полоски робы
  k.box(0.06, 0.58, 0.44, leather, [0, 1.12, 0], [0, 0, 0.55], root);         // перевязь
  // Плащ: плечи, полы с разрезом спереди, рваный подол.
  k.cyl(0.33, 0.36, 0.62, 7, coat, [0, 1.12, 0.02], null, root, [1, 1, 0.75]);
  k.box(0.2, 0.6, 0.04, shirt, [0, 1.08, -0.255], null, root);                // распах
  k.drape(0.36, 0.56, 0.86, 8, PI * 1.18, PI * 1.64, coatDrape, [0, 0.52, 0.02], null, root);
  k.tatters(0.56, 0.1, 11, 0.06, 0.2, 0.14, coat, root, { arc: PI * 1.5, start: PI * 1.25 });
  // Осколок зеркала, вросший в спину (тускло отражает).
  k.oct(0.14, mirror, [0.1, 1.22, 0.3], [0.3, 0.2, 0.5], root, [0.6, 1.3, 0.25]);
  k.oct(0.08, magicEye, [-0.12, 1.06, 0.29], [0, 0, -0.4], root, [0.5, 1.2, 0.2]);
  // Наплечная накидка-капюшон.
  k.cone(0.48, 0.34, 7, coat, [0, 1.46, 0.02], null, root, [1, 1, 0.85], true);
  k.tatters(0.46, 1.3, 9, 0.05, 0.14, 0.15, coat, root, { tilt: 0.25 });

  // Голова: капюшон с острым концом, лицо в тени, один светящийся глаз.
  const head = k.group([0, 1.6, 0], null, root, 'head');
  rig.head = head;
  k.cyl(0.08, 0.1, 0.12, 5, skin, [0, -0.06, 0], null, head);
  k.sphere(0.2, 6, 5, skin, [0, 0.12, -0.02], null, head, [1, 1.05, 1]);
  k.box(0.08, 0.045, 0.035, magicEye, [0.08, 0.13, -0.21], null, head);
  k.box(0.07, 0.02, 0.02, k.mat(0x1a1218), [-0.08, 0.13, -0.205], null, head); // закрытый, шрамом
  k.box(0.02, 0.14, 0.02, k.mat(0x6a3a3a), [-0.08, 0.14, -0.208], [0, 0, 0.3], head);
  k.sphere(0.27, 7, 4, coat, [0, 0.15, 0.04], null, head, [1, 1, 1.05]);
  k.cone(0.27, 0.42, 7, coat, [0, 0.38, 0.1], [-0.35, 0, 0], head);
  k.torus(0.2, 0.05, 4, 7, PI * 1.2, coat, [0, 0.13, -0.11], [0, 0, PI * 1.6], head, [1.05, 1.15, 1]);   // кромка капюшона
  // Шарф до подбородка.
  k.torus(0.17, 0.06, 4, 7, PI * 2, k.mat(0x5a2a3a), [0, -0.04, 0], [PI / 2, 0, 0], head);

  // Свободная рука: рукав плаща, кисть, разбитый кандальный браслет.
  rig.freeArm = k.arm(-0.48, 1.37, { upper: coat, fore: coat, hand: skin, cuff: iron, w: 0.19, d: 0.21, len: 0.68 });
  root.add(rig.freeArm);
  k.chain([0, -0.56, 0.06], [0.02, -0.76, 0.12], 3, iron, rig.freeArm, 0.025);

  // Пивот оружия + отдельная «рука с мечом» (её Player пересобирает в пивот).
  rig.weaponPivot = k.group([0.49, 1.38, -0.03], [-0.35, 0.14, 0.12], root, 'weaponPivot');
  rig.swordArm = k.group(null, null, null, 'swordArm');
  const sleeve = k.arm(0, 0, { upper: coat, fore: coat, hand: leather, cuff: iron, w: 0.2, d: 0.22, len: 0.7 });
  rig.swordArm.add(sleeve);

  rig.lantern = k.light(0x9cbf6a, 1.12, 3.8, [-0.32, 1.1, -0.2], root);
  return { root, rig, materials: { coat, leather, skin, steel } };
}
