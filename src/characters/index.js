// FILE: src/characters/index.js
// РЕЕСТР ПЕРСОНАЖЕЙ «Пустошей Зазеркалья».
// Единая точка сборки: игра (NPC.js / NewNPC.js / Player.js), галерея
// characters.html и экспорт GLB (кнопка в галерее) строят
// модели одним и тем же кодом — облик нигде не расходится.

import { Kit, bakeGroup } from './kit.js';
import * as E from './enemies.js';
import * as F from './friends.js';
import { buildHero } from './hero.js';

/**
 * kind — какой риг у модели (галерея по нему выбирает анимацию):
 *   'hero' | 'fighter' (контракт EnemyNPC) | 'skeleton' | 'hatter' | 'rabbit' | 'static'
 * tint — палитра по умолчанию (для врагов совпадает с тинтами из Dungeon/main).
 */
export const CHARACTERS = {
  // --- ГЕРОЙ ---
  hero: { name: 'Осколок', group: 'Герой', kind: 'hero', build: buildHero,
    blurb: 'Беглый узник Зеркальной Тюрьмы: капюшон, разбитые кандалы, фонарь и осколок зеркала, вросший в спину.' },

  // --- ВРАГИ ---
  guard: { name: 'Безумный стражник', group: 'Враги', kind: 'fighter', build: E.buildGuard,
    blurb: 'Котелковый шлем с прорезью, табард с червой Двора, тесак. Под забралом — улыбка до ушей.' },
  card_guard: { name: 'Картовый Страж', group: 'Враги', kind: 'fighter', build: E.buildCardGuard,
    tint: { cloth: 0xe8e0d0, armor: 0xc21830, skin: 0xf6e8ff, rust: 0x14101c, eye: 0xff2e63 },
    blurb: 'Ходячая карта колоды Двора. Пика-алебарда с наконечником-мастью охраняет карточные мосты.' },
  mimic: { name: 'Схрон-Мимик', group: 'Враги', kind: 'fighter', build: E.buildMimic,
    tint: { cloth: 0x6b4a12, armor: 0x8a6b2a, skin: 0x3a2410, rust: 0xc9a24a },
    blurb: 'Сундук на паучьих лапах. Крышка-пасть жуёт воздух, в щели между зубами — жёлтый глаз.' },
  mirror_ally: { name: 'Союзник-осколок', group: 'Враги', kind: 'fighter', build: E.buildMirrorAlly,
    tint: { cloth: 0x6b4df0, armor: 0xb26bff, skin: 0xd9c9ff, rust: 0x4a35b8, eye: 0x59f2d6 },
    blurb: 'Кристаллический двойник, призванный Осколками. Клинок-призма и орбита мелких граней.' },
  hound: { name: 'Ищейка Красного Двора', group: 'Враги', kind: 'fighter', build: E.buildHound,
    tint: { cloth: 0x8f2432, armor: 0xb03a2a, skin: 0xcaa08a, rust: 0x5a1a20 },
    blurb: 'Сутулый охотник в маске собачьего черепа и треуголке. Крюк на цепи, фонарь у пояса.' },
  raider: { name: 'Караванный налётчик', group: 'Враги', kind: 'fighter', build: E.buildRaider,
    blurb: 'Замотанный мародёр в гогглах: пончо из лоскутов, серп и рюкзак ворованного скарба.' },
  bog_guard: { name: 'Топяная караульная', group: 'Враги', kind: 'fighter', build: E.buildBogGuard,
    tint: { cloth: 0x1d3a22, armor: 0x2f4a33, skin: 0x8aa08a, rust: 0x36502a, eye: 0x8dffb0 },
    blurb: 'Утопленница в тростниковой юбке и шляпе-кувшинке. Гарпун с крюком, тина вместо плаща.' },
  gravedigger: { name: 'Заводной могильщик', group: 'Враги', kind: 'fighter', build: E.buildGravedigger,
    tint: { cloth: 0x57493a, armor: 0x97793f, skin: 0xcabfa4, rust: 0x6b5326, eye: 0xffd166 },
    blurb: 'Латунный автомат с ключом в спине и шестернёй в груди. Копает лопатой, светит глазами-лампами.' },
  ash_acolyte: { name: 'Пепельный послушник', group: 'Враги', kind: 'fighter', build: E.buildAshAcolyte,
    tint: { cloth: 0x3a3438, armor: 0x4b4348, skin: 0x9a93a8, rust: 0x2f2a2e, eye: 0xff9552 },
    blurb: 'Монах без лица: в капюшоне — пустота и два уголька. Кадило на цепи и серп-жнец.' },
  crystal_sentinel: { name: 'Гранёный часовой', group: 'Враги', kind: 'fighter', build: E.buildCrystalSentinel,
    tint: { cloth: 0x2f5372, armor: 0x5c82a8, skin: 0xbfe6ff, rust: 0x274a66, eye: 0xcaeaff },
    blurb: 'Рыцарь из граней с хрустальным гребнем. Алебарда с кристаллическим лезвием.' },
  mirror_guard: { name: 'Зеркальный гвардеец', group: 'Враги', kind: 'fighter', build: E.buildMirrorGuard,
    tint: { cloth: 0x6b2340, armor: 0x9a5270, skin: 0xe6d3ac, rust: 0x571c33, eye: 0xff9ad2 },
    blurb: 'Гвардия Королевы: кивер с плюмажем, эполеты, зеркальный щит и сабля.' },

  // --- БОССЫ ---
  bog_idol: { name: 'Топяной Идол', group: 'Боссы', kind: 'fighter', build: E.buildBogIdol,
    tint: { cloth: 0x24402a, armor: 0x3f5c3a, skin: 0x9fb89b, rust: 0x2c4426, eye: 0xb6ffa9 },
    blurb: 'Каменный тотем во мху на корнях-ногах. Корона из коряг, дубина с вбитыми шипами.' },
  clock_face: { name: 'Часовой Лик', group: 'Боссы', kind: 'fighter', build: E.buildClockFace,
    tint: { cloth: 0x3f352a, armor: 0x8a6a3c, skin: 0xd8cba8, rust: 0x57421e, eye: 0x59f2d6 },
    blurb: 'Напольные часы на ногах: голова-циферблат со стрелками, маятник в груди, меч-стрелка.' },
  ash_knight: { name: 'Пепельный Рыцарь', group: 'Боссы', kind: 'fighter', build: E.buildAshKnight,
    tint: { cloth: 0x241f23, armor: 0x554b52, skin: 0xb8a8b0, rust: 0x3a3338, eye: 0xff7043 },
    blurb: 'Обугленные латы с тлеющими трещинами, рогатый шлем-ведро, двуручник с огненной кромкой.' },
  prism_golem: { name: 'Призматический Голем', group: 'Боссы', kind: 'fighter', build: E.buildPrismGolem,
    tint: { cloth: 0x33587a, armor: 0x7499c2, skin: 0xd6f0ff, rust: 0x2b4f6e, eye: 0xaef3ff },
    blurb: 'Гора кристаллов с друзами на спине. Вместо оружия — кулаки-друзы.' },
  queen_boss: { name: 'Королева Зеркал (бой)', group: 'Боссы', kind: 'fighter', build: E.buildQueenBoss,
    tint: { cloth: 0x8f1b34, armor: 0xffb7d2, skin: 0xf6e8ff, rust: 0x6b1024, eye: 0xff2e63 },
    blurb: 'Боевая форма Королевы: юбка-колокол с червами, воротник-сердце, скипетр и корона из осколков.' },

  // --- ЖИТЕЛИ ---
  cheshire_skeleton: { name: 'Чеширский Скелет', group: 'Жители', kind: 'skeleton', build: F.buildCheshireSkeleton,
    blurb: 'Кошачий череп, улыбка шире головы, полосатый хвост из позвонков и шарф-память о шерсти.' },
  hatter: { name: 'Шляпник-Хронолог', group: 'Жители', kind: 'hatter', build: (k) => F.buildHatter(k, { variant: 'default' }),
    blurb: 'Тело — стопка шестерёнок, цилиндр-небоскрёб с карточкой «10/6», чашка чая и часы на цепочке.' },
  night_hatter: { name: 'Бродячий Шляпник', group: 'Жители', kind: 'hatter', build: (k) => F.buildHatter(k, { variant: 'night' }),
    blurb: 'Ночная родня Хронолога: фиолетовый ход часов и фонарь-клетка на посохе.' },
  trader: { name: 'Бродячий Торговец', group: 'Жители', kind: 'hatter', build: (k) => F.buildHatter(k, { variant: 'trader' }),
    blurb: 'Шляпник с коробом за спиной: склянки, свёртки, часы — всё на продажу.' },
  white_rabbit: { name: 'Белый Кролик', group: 'Жители', kind: 'rabbit', build: F.buildWhiteRabbit, scale: 2.2,
    blurb: 'Немезида. Вытянутый временем палач в алом жилете: сшитый рот, сломанные уши, часы-приговор.' },
  clockmaker: { name: 'Старый Часовщик', group: 'Жители', kind: 'static', build: F.buildClockmaker,
    blurb: 'Сгорбленный мастер с лупой-окуляром, бородой-клином, часами-горбом и маятником в руке.' },
  wanderer: { name: 'Странница Мира', group: 'Жители', kind: 'static', build: F.buildWanderer,
    blurb: 'Путница в слоёном плаще и капюшоне, с шарфом по ветру и парящей картой на посохе.' },
  gardener: { name: 'Безумный Садовник', group: 'Жители', kind: 'static', build: F.buildGardener,
    blurb: 'Красит белые розы красным. Соломенная шляпа, фартук в кляксах, гигантский секатор.' },
  stone: { name: 'Шепчущий Камень', group: 'Жители', kind: 'static', build: F.buildWhisperingStone,
    blurb: 'Груда валунов во мху: россыпь глаз, светящиеся руны и рот-трещина, из которой сочится шёпот.' },
  shaman: { name: 'Шепот Спор', group: 'Жители', kind: 'static', build: F.buildSporeShaman,
    blurb: 'Грибной шаман: костяная маска, шляпка с пятнами, нити грибницы и рой светящихся спор.' },
  herald: { name: 'Королевский Гонец', group: 'Жители', kind: 'static', build: F.buildHerald,
    blurb: 'Герольд Двора в клетчатом табарде, берет с пером, труба с вымпелом-червой.' },
  queen: { name: 'Королева Зеркал', group: 'Жители', kind: 'static', build: (k) => F.buildQueenFigure(k, { combat: false }),
    blurb: 'Финальная аудиенция: та же Королева, но величественнее — и с аурой.' },
  crystal_seer: { name: 'Кремниевый Провидец', group: 'Жители', kind: 'static', build: F.buildCrystalSeer,
    blurb: 'Маска-зеркало, из затылка растёт друза, вокруг — орбита кристаллов.' },
  bog_witch: { name: 'Болотная Ведьма', group: 'Жители', kind: 'static', build: F.buildBogWitch,
    blurb: 'Сгорбленная старуха у котла с зелёным варевом. На обвисшей шляпе сидит жаба.' },
  ashen_pilgrim: { name: 'Пепельный Пилигрим', group: 'Жители', kind: 'static', build: F.buildAshenPilgrim,
    blurb: 'Бинты, шляпа в шапке пепла, реликварий за спиной и угольный фонарь на посохе.' },
};

/**
 * Собрать персонажа.
 * @param {string} key — ключ из CHARACTERS
 * @param {object} [o]
 * @param {object} [o.engine] — для PS1-джиттера
 * @param {(m) => void} [o.track] — регистрация материалов (hurt-flash)
 * @param {object} [o.tint] — палитра поверх дефолтной
 * @param {boolean} [o.champion] — метки Чемпиона Пентаграммы
 * @param {boolean} [o.bake=true] — слить статичные меши (draw calls)
 * @returns {{ root, rig, animate?, materials?, kit, def }}
 */
export function buildCharacter(key, o = {}) {
  const def = CHARACTERS[key] ?? CHARACTERS.guard;
  const kit = new Kit({ engine: o.engine, track: o.track, seed: hashKey(key) });
  const tint = { ...(def.tint ?? {}), ...(o.tint ?? {}) };
  const model = def.build(kit, tint);
  if (o.champion) E.addChampionMarks(kit, model);
  if (o.bake !== false) bakeGroup(model.root);
  model.kit = kit;
  model.def = def;
  return model;
}

/** Ключ модели по имени NPC (страховка для спавнов без явного variant.model). */
export function modelKeyForName(name = '') {
  const n = name.toLowerCase();
  if (n.includes('картов')) return 'card_guard';
  if (n.includes('мимик')) return 'mimic';
  if (n.includes('союзник')) return 'mirror_ally';
  if (n.includes('ищейка')) return 'hound';
  if (n.includes('налётчик') || n.includes('налетчик')) return 'raider';
  if (n.includes('топяная') || n.includes('топяной караул')) return 'bog_guard';
  if (n.includes('могильщик')) return 'gravedigger';
  if (n.includes('послушник')) return 'ash_acolyte';
  if (n.includes('гранёный') || n.includes('граненый')) return 'crystal_sentinel';
  if (n.includes('зеркальный гвардеец')) return 'mirror_guard';
  if (n.includes('топяной идол')) return 'bog_idol';
  if (n.includes('часовой лик')) return 'clock_face';
  if (n.includes('пепельный рыцарь')) return 'ash_knight';
  if (n.includes('голем')) return 'prism_golem';
  if (n.includes('королева')) return 'queen_boss';
  return 'guard';
}

function hashKey(key) {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return h >>> 0;
}
