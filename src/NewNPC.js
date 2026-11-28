// FILE: src/NewNPC.js
// RPG-РАСШИРЕНИЕ: дружественные NPC, святыни и финальная Королева.
//
// Все классы реализуют интерфейс DialogueNPC из NPC.js:
//   isDialogueNPC, name, position (Vector3), interactionRadius,
//   update(delta, player), getDialogueNode(id), applyDialogueEffect(effect),
//   dispose(), npcKey — для квестовых целей «talk».
//
// Контекст привязывается из main.js через npc.ctx = {
//   gs, quests, player, ui,
//   toast(text,type), startQuest(id), chooseShard(kind, choice),
//   openCrafting(stationId), buyNightItem(itemId), startQueenFight(),
//   showEnding(key), giveItem(id)
// }
// Диалоги строятся ДИНАМИЧЕСКИ на каждом рендере: ветви видны только при
// выполнении условий choice.when(ctx) — UI фильтрует их перед показом.

import * as THREE from 'three';
import { HatterNPC } from './NPC.js';
// П.7: имена «редкости дня» для лотка (циклов нет: Player не тянет NewNPC).
import { ITEMS } from './Player.js';

function approachAngle(current, target, maxDelta) {
  let delta = (target - current + Math.PI) % (Math.PI * 2) - Math.PI;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return current + Math.min(Math.max(delta, -maxDelta), maxDelta);
}

/** Общая подложка NPC: позиционирование, взгляд на игрока, дыхание. */
class BaseFriendlyNPC {
  constructor(engine, { name, npcKey, position, model, options = {} }) {
    this.engine = engine;
    this.name = name;
    this.npcKey = npcKey;
    this.position = new THREE.Vector3(position.x, position.y, position.z);
    this.isDialogueNPC = true;
    this.interactionRadius = options.interactionRadius ?? 4.2;
    this.onMessage = options.onMessage ?? null;
    this.ctx = null;
    this.time = 0;
    this.yaw = Math.random() * Math.PI * 2;
    this._visual = buildModel(engine, model, options);
    this.root = this._visual.root;
    this.root.name = name;
    this.root.position.copy(this.position);
    this.engine.scene.add(this.root);
  }

  update(delta, player) {
    this.time += delta;
    this.root.position.copy(this.position);
    this.root.position.y += Math.sin(this.time * 1.4) * 0.03;
    const dx = player.body.position.x - this.position.x;
    const dz = player.body.position.z - this.position.z;
    const distance = Math.hypot(dx, dz);
    // Смотрит на игрока, только когда тот в ближнем круге — иначе вдаль.
    if (distance < 28) this.yaw = approachAngle(this.yaw, Math.atan2(-dx, -dz), delta * 1.4);
    this.root.rotation.y = this.yaw;
    this._visual.animate?.(delta, this.time);
  }

  getDialogueNode(id = 'start') {
    const dialogue = this.buildDialogue();
    const node = dialogue[id] ?? dialogue.start;
    return node;
  }

  applyDialogueEffect(effect) {
    this.ctx?.toast?.('...', 'arcane');
  }

  dispose() {
    this.engine.scene.remove(this.root);
    this.root.traverse((object) => {
      object.geometry?.dispose();
      object.material?.dispose();
    });
  }
}

// -----------------------------------------------------------------------------
// ПРОЦЕДУРНЫЕ МОДЕЛИ (все различимы с 20 метров по силуэту)
// -----------------------------------------------------------------------------

function mat(engine, hex) {
  const material = new THREE.MeshLambertMaterial({ color: hex, flatShading: true });
  engine.applyPS1Effect(material);
  return material;
}

function glow(engine, hex) {
  return new THREE.MeshBasicMaterial({ color: hex });
}

function buildModel(engine, model, options = {}) {
  const root = new THREE.Group();
  switch (model) {
    case 'clockmaker': {
      const brass = mat(engine, 0x8a6a3c);
      const coat = mat(engine, 0x2f4d55);
      const bone = mat(engine, 0xcabfa4);
      for (const x of [-0.13, 0.13]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.9, 5), coat);
        leg.position.set(x, 0.45, 0);
        root.add(leg);
      }
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 1.1, 6), coat);
      torso.position.y = 1.25;
      root.add(torso);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 6, 5), bone);
      head.position.y = 2.05;
      root.add(head);
      const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.24, 0.55, 7), brass);
      hatCrown.position.y = 2.42;
      const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 8), brass);
      hatBrim.position.y = 2.18;
      root.add(hatCrown, hatBrim);
      // Монокль: светящееся кольцо + «маятник» в руке (анимируется).
      const monocle = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.02, 4, 8), glow(engine, 0x59f2d6));
      monocle.position.set(0.12, 2.06, -0.2);
      root.add(monocle);
      const pendulum = new THREE.Group();
      pendulum.position.set(0.42, 1.6, -0.1);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.5, 3), brass);
      chain.position.y = -0.25;
      const bob = new THREE.Mesh(new THREE.SphereGeometry(0.07, 5, 4), glow(engine, 0xffd27a));
      bob.position.y = -0.5;
      pendulum.add(chain, bob);
      root.add(pendulum);
      const warm = new THREE.PointLight(0xe8b25f, 1.6, 4.2, 2);
      warm.position.y = 1.7;
      root.add(warm);
      return {
        root,
        animate(delta, time) {
          pendulum.rotation.z = Math.sin(time * 2.4) * 0.42;
          monocle.rotation.y = time * 0.7;
        },
      };
    }

    case 'wanderer': {
      const teal = mat(engine, 0x2f5d55);
      const dark = mat(engine, 0x1c2f33);
      const skin = mat(engine, 0xbfae90);
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.5, 6), teal);
      body.position.y = 0.8;
      root.add(body);
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.5, 6), dark);
      hood.position.y = 1.85;
      root.add(hood);
      const face = new THREE.Mesh(new THREE.SphereGeometry(0.2, 6, 5), skin);
      face.position.set(0, 1.68, -0.1);
      root.add(face);
      // посох-подручка с картой-молнией
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.8, 5), dark);
      staff.position.set(0.55, 0.95, 0);
      root.add(staff);
      const cardTop = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.03), glow(engine, 0xffe9a0));
      cardTop.position.set(0.55, 1.95, 0);
      root.add(cardTop);
      const cold = new THREE.PointLight(0x59f2d6, 1.1, 3.4, 2);
      cold.position.y = 1.4;
      root.add(cold);
      return {
        root,
        animate(delta, time) {
          cardTop.rotation.y = time * 1.3;
        },
      };
    }

    case 'gardener': {
      const coat = mat(engine, 0x33512e);
      const apron = mat(engine, 0x51345f);
      const skin = mat(engine, 0x9f8a6e);
      const flower = glow(engine, 0xff5a7a);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.5, 1.15, 6), coat);
      body.position.y = 0.85;
      root.add(body);
      const apronBox = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.1), apron);
      apronBox.position.set(0, 0.75, -0.26);
      root.add(apronBox);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 6, 5), skin);
      head.position.y = 1.68;
      root.add(head);
      const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.42, 0.12, 7), mat(engine, 0x8a6a3c));
      straw.position.y = 1.88;
      root.add(straw);
      const bloom = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), flower);
      bloom.position.set(0.3, 1.98, 0.05);
      root.add(bloom);
      // Секатор в правой руке: два скрещённых лезвия-клина.
      const shears = new THREE.Group();
      shears.position.set(0.5, 1.0, -0.1);
      const bladeA = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.5, 4), mat(engine, 0xa4b6bf));
      bladeA.rotation.z = 0.35;
      const bladeB = bladeA.clone();
      bladeB.rotation.z = -0.35;
      shears.add(bladeA, bladeB);
      root.add(shears);
      return {
        root,
        animate(delta, time) {
          shears.rotation.x = Math.sin(time * 1.1) * 0.18;
          bloom.rotation.y = time * 0.9;
        },
      };
    }

    case 'stone': {
      const rock = mat(engine, 0x3c343f);
      const rockOld = mat(engine, 0x2a242e);
      const eyeMat = glow(engine, 0x8dffb0);
      const base = new THREE.Mesh(new THREE.IcosahedronGeometry(0.85, 0), rock);
      base.position.y = 0.72;
      base.scale.set(1.2, 0.95, 1);
      root.add(base);
      const mid = new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 0), rockOld);
      mid.position.set(0.25, 1.35, 0.1);
      root.add(mid);
      const top = new THREE.Mesh(new THREE.IcosahedronGeometry(0.3, 0), rock);
      top.position.set(-0.2, 1.72, -0.1);
      root.add(top);
      // Глаза россыпью — камень смотрит сразу во все стороны.
      const eyes = [];
      for (let i = 0; i < 5; i += 1) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 4, 3), eyeMat);
        eye.position.set(
          (Math.sin(i * 2.31) * 0.55),
          0.55 + i * 0.28,
          -0.55 + Math.cos(i * 1.7) * 0.2,
        );
        root.add(eye);
        eyes.push(eye);
      }
      const breath = new THREE.PointLight(0x7dffa0, 1.3, 4, 2);
      breath.position.y = 1.1;
      root.add(breath);
      return {
        root,
        animate(delta, time) {
          eyeMat.color.setHSL(0.35 + Math.sin(time * 0.7) * 0.06, 1, 0.72);
          breath.intensity = 1.3 + Math.sin(time * 1.9) * 0.4;
        },
      };
    }

    case 'shaman': {
      const robe = mat(engine, 0x4a2f55);
      const bone = mat(engine, 0xd8ceac);
      const capMat = mat(engine, 0x6b2a83);
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.45, 6), robe);
      body.position.y = 0.78;
      root.add(body);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), bone);
      skull.position.y = 1.7;
      root.add(skull);
      // Маска-незнакомец + грибная шляпа.
      const mask = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.08), bone);
      mask.position.set(0, 1.7, -0.18);
      root.add(mask);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2.2), capMat);
      cap.position.y = 1.78;
      root.add(cap);
      // Пузыри-посох: вместо точки — котелок со спорами.
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.5, 4), bone);
      staff.position.set(-0.5, 0.9, 0);
      root.add(staff);
      const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.13, 5, 4), glow(engine, 0x8dffb0));
      bubble.position.set(-0.5, 1.75, 0);
      root.add(bubble);
      return {
        root,
        animate(delta, time) {
          bubble.position.y = 1.75 + Math.sin(time * 2.2) * 0.12;
          bubble.scale.setScalar(1 + Math.sin(time * 3.1) * 0.15);
        },
      };
    }

    case 'herald': {
      const white = mat(engine, 0xd9d2c8);
      const crimson = mat(engine, 0x8f1622);
      const gold = mat(engine, 0xc9a35f);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 1.3, 6), white);
      body.position.y = 0.9;
      root.add(body);
      const sash = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.4), crimson);
      sash.position.y = 1.1;
      sash.rotation.z = 0.35;
      root.add(sash);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 6, 5), white);
      head.position.y = 1.8;
      root.add(head);
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.35, 5), crimson);
      crest.position.y = 2.05;
      root.add(crest);
      // Труба гонца: конус рупора в золоте.
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.55, 7), gold);
      horn.rotation.x = -Math.PI / 2;
      horn.position.set(0.3, 1.45, -0.35);
      root.add(horn);
      const glowLight = new THREE.PointLight(0xffb7d2, 1.4, 4, 2);
      glowLight.position.y = 1.5;
      root.add(glowLight);
      return {
        root,
        animate(delta, time) {
          horn.rotation.y = Math.sin(time * 1.7) * 0.12;
        },
      };
    }

    case 'queen': {
      const crimson = mat(engine, 0x8f1622);
      const dark = mat(engine, 0x2b0d16);
      const skin = mat(engine, 0xe6d3ac);
      const gold = mat(engine, 0xc9a35f);
      const gown = new THREE.Mesh(new THREE.ConeGeometry(0.75, 2.2, 7), crimson);
      gown.position.y = 1.1;
      root.add(gown);
      const collar = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.55, 6), dark);
      collar.position.y = 2.25;
      root.add(collar);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 6, 5), skin);
      head.position.y = 2.52;
      root.add(head);
      // Корона из осколков зеркала.
      for (let i = 0; i < 4; i += 1) {
        const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3 + (i % 2) * 0.12, 4), gold);
        tooth.position.set(Math.cos(i * 1.57) * 0.2, 2.85, Math.sin(i * 1.57) * 0.2);
        root.add(tooth);
      }
      const sceptre = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.3, 5), gold);
      sceptre.position.set(0.55, 1.5, 0);
      root.add(sceptre);
      const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), glow(engine, 0xff2b5a));
      jewel.position.set(0.55, 2.2, 0);
      root.add(jewel);
      const aura = new THREE.PointLight(0xff2b5a, 2.6, 7, 2);
      aura.position.y = 2.0;
      root.add(aura);
      return {
        root,
        animate(delta, time) {
          jewel.rotation.y = time * 1.8;
          aura.intensity = 2.6 + Math.sin(time * 2.6) * 0.7;
        },
      };
    }

    case 'shrine': {
      // Святыня: постамент + парящий кристалл-осколок зеркала.
      const stone = mat(engine, 0x4b3c50);
      const frame = mat(engine, 0x2b2f3a);
      const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.95, 0.9, 6), stone);
      pedestal.position.y = 0.45;
      root.add(pedestal);
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.07, 5, 6), frame);
      trim.rotation.x = Math.PI / 2;
      trim.position.y = 0.92;
      root.add(trim);
      const color = options.shrineColor ?? 0xff9ad2;
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), glow(engine, color));
      shard.scale.set(1, 1.8, 1);
      shard.position.y = 1.9;
      root.add(shard);
      const light = new THREE.PointLight(color, 5, 8, 2);
      light.position.y = 1.9;
      root.add(light);
      return {
        root,
        animate(delta, time) {
          shard.rotation.y = time * 0.9;
          shard.position.y = 1.9 + Math.sin(time * 1.4) * 0.15;
          light.intensity = 5 + Math.sin(time * 2.1) * 1.4;
        },
      };
    }

    default: {
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.5, 6), mat(engine, 0x51345f));
      body.position.y = 0.8;
      root.add(body);
      return { root };
    }
  }
}

// -----------------------------------------------------------------------------
// ДРУЖЕСТВЕННЫЕ NPC (квесты, услуги, обучение)
// -----------------------------------------------------------------------------

export class ClockmakerNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Старый Часовщик', npcKey: 'clockmaker',
      position, model: 'clockmaker', options: { onMessage },
    });
  }

  buildDialogue() {
    const { gs, quests } = this.ctx ?? {};
    const apprenticeStarted = !!gs?.quests?.clockmaker_apprentice;
    const apprenticeDone = quests?.isDone('clockmaker_apprentice');
    const apprenticeReturn = quests?.isActive('clockmaker_apprentice') && quests?.stageIndex('clockmaker_apprentice') === 1;
    const mainTimeStarted = !!gs?.quests?.main_time;
    const stolenStarted = !!gs?.quests?.stolen_time;
    const wheelDone = quests?.isDone('stolen_time');
    const wheelFromShrine = gs?.shardChoices?.time === 'given';

    return {
      start: {
        text: 'Из-под лупы — красный огонёк. «О, идущий. Ты идёшь не в такт, но идёшь. Часы Башни показывают то время, которого у Королевы нет. Слушай, что старому механику нужно — и выбирай дело по зубчатости души». ',
        choices: [
          { text: 'Про Осколок Времени в Башне?', when: () => !mainTimeStarted || quests.isActive('main_time'), next: 'quest_main' },
          { text: '«Мне нужны шестерни, странник»', when: () => !apprenticeStarted, effect: 'start_apprentice', next: 'started' },
          { text: 'Принести 4 Шестерни (вести себя тихо).', when: () => apprenticeReturn, next: 'gears_ready' },
          { text: 'Что с Колесом судьбы?', when: () => !wheelFromShrine, next: 'wheel' },
          { text: 'Как пользоваться часовым механизмом?', next: 'crafting' },
          { text: 'Пока, тик-так.', close: true },
        ],
      },
      quest_main: {
        text: '«На Кладбище Часов, северо-восточнее пустоши, стоит моя Башня. У её подножия — Святыня Времени. Осколок в ней помнит время Королевы. Попроси его — ДОБРОВОЛЬНО. Если решишься взять силой... что ж. Тиканье запомнит».',
        choices: [
          { text: 'Я найду Святыню Времени.', effect: 'start_main_time', close: true },
          { text: 'Подумаю.', close: true },
        ],
      },
      started: {
        text: '«Хорошо. Четыре шестерни, и я отдам тебе страницу, которая хранилась в моей лабуде невесть сколько. Королева писала её, когда ещё умела писать, а не рубить». ',
        choices: [{ text: 'Понял тебя.', close: true }],
      },
      gears_ready: {
        text: 'Шестерни в твоих карманах ВРУТ на слух — я слышу их звон отсюда. «Отлично. Незнакомка?.. То есть, незнакомец. Держи страницу и моё уважение. Механизм теперь помнит нас обоих».',
        choices: [{ text: 'Отдать шестерни и взять страницу.', effect: 'finish_apprentice', close: true }],
      },
      wheel: {
        text: '«Колесо судьбы лежит глубоко, в Усыпальнице Шестерёнок — ямой в холме у братской могилы механизмов. Берегись Часового Лика: он считает секунды тем, кто крадёт время».',
        choices: [
          { text: wheelDone ? 'Колесо уже у меня.' : 'Я достану Колесо.', effect: wheelDone ? undefined : 'start_stolen_time', close: true },
          { text: 'Страшное место, наверное.', close: true },
        ],
      },
      crafting: {
        text: '«У левой ноги Башни стоит станок. Кладёшь шестерни и камни — получаешь память. Часы не лгут: что вложил, то и получишь — но процесс… интересный».',
        choices: [{ text: 'Пойду стучать по станку.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'start_apprentice':
        ctx.startQuest('clockmaker_apprentice');
        break;
      case 'finish_apprentice':
        // Расходуем шестерни и закрываем «talk»-стадию вручную.
        if (ctx.gs.spend({ gears: 4 })) ctx.quests.notify('talk', { npc: 'clockmaker' });
        else ctx.toast('Шестерён не хватает. Не морочь старика.', 'hurt');
        break;
      case 'start_main_time':
        ctx.startQuest('main_time');
        break;
      case 'start_stolen_time':
        ctx.startQuest('stolen_time');
        break;
      default:
        ctx.toast('Башня тикает не торопясь.', 'arcane');
    }
  }
}

export class WandererNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Странница Мира', npcKey: 'wanderer',
      position, model: 'wanderer', options: { onMessage },
    });
  }

  buildDialogue() {
    const { gs, quests } = this.ctx ?? {};
    const trailStarted = !!gs?.quests?.crimson_trail;
    const trailReturn = quests?.isActive('crimson_trail') && quests?.stageIndex('crimson_trail') === 1;

    return {
      start: {
        text: 'Она собирает карты веером, как будто из них можно сложить дорогу домой. «Ты идёшь со стороны Пробуждения. Значит, у тебя тоже отняли имя. Я странница. Я знаю этот мир снизу — с рёбер».',
        choices: [
          { text: '«Двор прислал за мной патрули»?', when: () => !trailStarted, next: 'trail_offer' },
          { text: 'Пять патрулей мертвы. След оборван.', when: () => trailReturn, effect: 'finish_trail', close: true },
          { text: 'Расскажи о мире.', next: 'lore' },
          { text: 'Прощай.', close: true },
        ],
      },
      trail_offer: {
        text: '«Не за мной одной. Двор снимает плёнку с кожи всякого, кто помнит, что зеркала рубятся. Убей пять их патрулей — пусть след упрётся в твои ноги. Заплачу знаком, который принимают в аду за пропуск».',
        choices: [
          { text: 'Я сделаю.', effect: 'start_trail', close: true },
          { text: 'Мне не нравятся грязные поручения.', close: true },
        ],
      },
      lore: {
        text: '«Мир дышит по кругу суток: днём зеркала честны, ночью — храбры. Слушай погоду: дождь здесь не моет, он вспоминает. А туман — это когда миру лень быть миром».',
        choices: [
          { text: 'Куда пойти?', next: 'directions' },
          { text: 'Спасибо.', close: true },
        ],
      },
      directions: {
        text: '«Садовник ждёт в Лесу — у него для тебя желание. Часовщик на кладбище механизмов — у него время. Камень на Болоте — у него голос снизу. Шаман в спорах — у него крик. Собери их речи, и Королева позовёт сама».',
        choices: [{ text: 'Пойду собирать речи.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'start_trail':
        ctx.startQuest('crimson_trail');
        break;
      case 'finish_trail':
        // Убийства уже засчитаны (стадия hunt); talk-стадия закрывается диалогом.
        ctx.quests.notify('talk', { npc: 'wanderer' });
        break;
      default:
        ctx.toast('Странница перемешивает карты.', 'arcane');
    }
  }
}

export class GardenerNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Безумный Садовник', npcKey: 'gardener',
      position, model: 'gardener', options: { onMessage },
    });
  }

  buildDialogue() {
    const { gs, quests } = this.ctx ?? {};
    const gardenStarted = !!gs?.quests?.blood_garden;
    const gardenReturn = quests?.isActive('blood_garden') && quests?.stageIndex('blood_garden') === 1;
    const mainStarted = !!gs?.quests?.main_desire;

    return {
      start: {
        text: 'Он поливает розы из лейки с чем-то тёмным. Розы шире раскрываются от каждой капли. «Новый корнеплод! Ты видел мою змеи-лозу? Неважно. Земля просит, а я даю. А ты, говорят, ищешь Осколки».',
        choices: [
          { text: 'Где Осколок Желания?', when: () => !mainStarted, effect: 'start_main_desire', next: 'desire_hint' },
          { text: '«Принеси мне Кровь» — сколько?', when: () => !gardenStarted, effect: 'start_blood_garden', next: 'garden_started' },
          { text: 'Вот 5 Крови для твоих роз.', when: () => gardenReturn, next: 'roses' },
          { text: 'Ухаживай за кроватью... то есть, за грядкой.', close: true },
        ],
      },
      desire_hint: {
        text: '«В Лесу же! Слушай корней-пульс: там, где дёргается чаще, — Святыня. Отдай осколок земле через меня — и я научу тебя Расти. Сломай — и мир узнает, что в тебе тоже растёт сорняк».',
        choices: [{ text: 'Понял, садовник.', close: true }],
      },
      garden_started: {
        text: '«Пяти капель хватит. Кровь берётся из всего, что умирало красным: патрули, клетки, подношения. Не брезгуй — розы-то судьбу твою красят».',
        choices: [{ text: 'Пять будет.', close: true }],
      },
      roses: {
        text: 'Он выхватывает флягу и вливает кровь в самую бледную розу. Ствол пружинит, но не ломается. «Видишь? Из чужой боли — кро-свет. Держи вино урожая и моё... участие в твоей партии».',
        choices: [{ text: 'Полить розы кровью.', effect: 'finish_blood_garden', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'start_main_desire':
        ctx.startQuest('main_desire');
        break;
      case 'start_blood_garden':
        ctx.startQuest('blood_garden');
        break;
      case 'finish_blood_garden':
        if (ctx.gs.spend({ blood: 5 })) ctx.quests.notify('talk', { npc: 'gardener' });
        else ctx.toast('Крови мало. Розы уже шевелятся.', 'hurt');
        break;
      default:
        ctx.toast('Садовник шепчется с розами.', 'arcane');
    }
  }
}

export class StoneNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Шепчущий Камень', npcKey: 'stone',
      position, model: 'stone', options: { onMessage, interactionRadius: 4.6 },
    });
  }

  buildDialogue() {
    const { gs, quests } = this.ctx ?? {};
    const whisperStarted = !!gs?.quests?.whisper_below;
    const whisperReturn = quests?.isActive('whisper_below') && quests?.stageIndex('whisper_below') === 1;
    const fullDiary = gs?.diaryPages?.length >= 7;

    return {
      start: {
        text: 'Голос идёт не из камня, а из-под него — из-под земли, из-под всякой земли. «СЛЫШИШЬ ЕЁ? ОНА СПИТ ВЕРХ ДНОМ. ПРИНЕСИ МНЕ ТРИ СЛЕЗЫ, И Я НАУЧУ ТЕБЯ СЛЫШАТЬ ЕЁ РАНЬШЕ, ЧЕМ ОНА — ТЕБЯ».',
        choices: [
          { text: 'Три Слёзы? Зачем?', when: () => !whisperStarted, effect: 'start_whisper', next: 'why' },
          { text: 'Вот твои Слёзы.', when: () => whisperReturn, next: 'offer' },
          { text: 'Что ты такое?', next: 'what' },
          { text: 'Молчать, камень.', close: true },
        ],
      },
      why: {
        text: '«СПОРЫ БОЛОТА — ЭТО СЛЁЗЫ ЗАБЫТЫХ СНОВ. ВСЕ, ЧТО МИР ОПЛАКАЛ, ОСТАЛОСЬ ТАМ СВЕТИТЬ. НАБЕРИ ТРИ. ТЫ УЖЕ НЕСЁШЬ ИХ В СЕБЕ — ТЕБЕ ОСТАЛОСЬ ОТДАТЬ».',
        choices: [{ text: 'Соберу Слёзы на Болоте.', close: true }],
      },
      offer: {
        text: '«ШЁПОТ ПРИНЯЛ ТВОИ СЛЁЗЫ. ТЕПЕРЬ ТЫ СЛЫШИШЬ ЕЁ. ГОВОРИ С КОРОЛЕВОЙ ВЗРОСЛО — ОНА ЛЮБИТ, КОГДА ЕЁ ПОМНЯТ».',
        choices: [{ text: 'Принять шёпот.', effect: 'finish_whisper', close: true }],
      },
      what: {
        text: fullDiary
          ? '«Я — ПАМЯТЬ ЯМЫ, В КОТОРОЙ СПИТ ПЕРВОЕ ЗЕРКАЛО. ТЫ ПРОЧИТАЛ ЕЁ УСТА. ИДИ К ТРОНУ: ДВЕРЬ УЖЕ СМОТРИТ НА ТЕБЯ».'
          : '«Я — ПАМЯТЬ ЯМЫ, В КОТОРОЙ СПИТ ПЕРВОЕ ЗЕРКАЛО. КОГДА СОБЕРЁШЬ ЕЁ СТРАНИЦЫ — ДВЕРЬ РАСКРОЕТСЯ ИЗНУТРИ».',
        choices: [{ text: 'Жуть.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'start_whisper':
        ctx.startQuest('whisper_below');
        break;
      case 'finish_whisper':
        if (ctx.gs.spend({ tear: 3 })) ctx.quests.notify('talk', { npc: 'stone' });
        else ctx.toast('«СЛЁЗ МАЛО, МОЛОТОЧНИК». Камень разочарован.', 'hurt');
        break;
      default:
        ctx.toast('Из-под земли слышится стук табла.', 'arcane');
    }
  }
}

export class ShamanNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Шепот Спор', npcKey: 'shaman',
      position, model: 'shaman', options: { onMessage },
    });
  }

  buildDialogue() {
    const { gs, quests } = this.ctx ?? {};
    const shamanStarted = !!gs?.quests?.mushroom_shaman;
    const shamanReturn = quests?.isActive('mushroom_shaman') && quests?.stageIndex('mushroom_shaman') === 1;

    return {
      start: {
        text: 'Он не говорит — маска выпускает пузыри, и пузыри лопаются словами. «Стран-ник. Гри-бы — мо-лят о ти-шине. Съ-ешь три — и я на-у-чу те-бя кри-ча-ать как бе-зд-на».',
        choices: [
          { text: '«Съем три мега-гриба»?', when: () => !shamanStarted, effect: 'start_shaman', next: 'teach' },
          { text: 'Три гриба проглочены. Учить меня.', when: () => shamanReturn, effect: 'finish_shaman', close: true },
          { text: 'Открой свой стол.', effect: 'open_alchemy', close: true },
          { text: 'Счастливо лопаться.', close: true },
        ],
      },
      teach: {
        text: '«Гриб-ные о-гни гу-дят в пус-то-шах. Три — и мир сжа-ет-ся о тебя. А-к-хим-ия же при-мет ко-гда у-годно. Спо-ры не спе-шат».',
        choices: [{ text: 'Пойду есть грибы.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'start_shaman':
        ctx.startQuest('mushroom_shaman');
        break;
      case 'finish_shaman':
        ctx.quests.notify('talk', { npc: 'shaman' });
        break;
      case 'open_alchemy':
        ctx.openCrafting('alchemy');
        break;
      default:
        ctx.toast('Пузыри поют вполголоса.', 'arcane');
    }
  }
}

export class HeraldNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Королевский Гонец', npcKey: 'herald',
      position, model: 'herald', options: { onMessage },
    });
  }

  buildDialogue() {
    const { gs, quests } = this.ctx ?? {};
    const guestStarted = !!gs?.quests?.free_prisoner;
    const rep = Math.round(gs?.reputation?.queen ?? 0);

    return {
      start: {
        text: `«СТАНОВИТЕСЬ, КАК ПОЛОЖЕНО СТОЯТЬ ПЕРЕД ВЕСТНИКОМ!.. Уже стоите. Хорошо». Он протягивает свиток с печатью-кроликом. «Её Величество осведомлена о ваших... передвижениях. Репутация при Дворе: ${rep}».`,
        choices: [
          { text: 'Что повелевает Королева?', when: () => !guestStarted, effect: 'start_free_prisoner', next: 'royal_decree' },
          { text: 'Сведи меня на приём.', next: 'audience' },
          { text: 'Кланяйся Её Величеству.', close: true },
        ],
      },
      royal_decree: {
        text: '«Поимённо: гость, доказавший, что он здесь ЖИЛ (зачистив два глубоких места Пустошей), получает право быть услышанным при Троне. Это редкая честь. Обычно гостей просто рубят на не-свежие... на просторные композиции».',
        choices: [{ text: 'Принимаю испытание.', close: true }],
      },
      audience: {
        text: '«Напрямую к Трону идёт ПЯТОЕ ВРАТНИЦА... то есть, пятое вратное... ВРАТА! Чертог Королевы, в Плачущем Лесу. Я пометил его у вас на карте. Представьте мысль хорошей купелью — она любит причесанные мысли».',
        choices: [{ text: 'Спасибо за вести.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (effect === 'start_free_prisoner') ctx.startQuest('free_prisoner');
    else ctx.toast('Гонец расправляет несуществующие кружева.', 'arcane');
  }
}

/**
 * БРОДЯЧИЙ ШЛЯПНИК: ночной торговец редкостями. Появляется только в темноте
 * (main.js спавнит его, когда timeOfDay в 21..4), стоит на месте до рассвета.
 * Диалог-наследник HatterNPC, но с особым складом и квестом «Последний Шляпник».
 */
export class NightHatterNPC extends HatterNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, { name: 'Бродячий Шляпник', position, onMessage });
    this.npcKey = 'night_hatter';
    this.ctx = null;
  }

  buildDialogue() {
    const { gs, quests } = this.ctx ?? {};
    const boughtDebt = !!gs?.flags?.bought_debt;
    const debtQuest = quests?.isActive('last_hatter');

    return {
      start: {
        text: '«Тихо-тихо. Гильдия тикает днём, я — ночью. Прейскурант для тех, кто не опоздал: страницы, память и долги, которые ещё не подрались между собой». ',
        choices: [
          { text: 'Выкупить долг Шляпника. [Потребуется 8 Шестернёй]', when: () => !boughtDebt, effect: 'buy_debt', next: 'debt_done' },
          { text: 'Страница дневника: 5 Шестерён + 3 Кристалла.', effect: 'buy_page6', close: true },
          { text: 'Осколок Памяти за 3 Крови.', effect: 'buy_shard', close: true },
          { text: 'Спи. Или торгуй. Или и то, и то.', close: true },
        ],
      },
      debt_done: {
        text: debtQuest
          ? '«Оплачено! Последний свободный Шляпник выходит из чаепития. Бонни то есть БОНУС: тайный ход к Чертогу теперь отмечен на твоей карте. Шляпы снимаются перед отчаявшимися».'
          : '«Долг погашен ещё раньше. Хочешь расплатиться дважды? Не мелочи себе, странник».',
        choices: [{ text: 'Лёгкие шляпы.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'buy_debt': {
        if (ctx.gs.spend({ gears: 8 })) {
          ctx.gs.flags.bought_debt = true;
          const rep = ctx.gs.changeReputation('hatters', 15);
          ctx.toast(`Гильдия одобряет: репутация Шляпников — ${rep.value}. Чертог Королевы отмечен на карте [M].`, 'arcane');
        } else {
          ctx.toast('Шестерней не хватает. Долги не терпят бардака.', 'hurt');
        }
        break;
      }
      case 'buy_page6': {
        if (ctx.gs.spend({ gears: 5, crystals: 3 })) {
          ctx.gs.addDiaryPage('page6');
          ctx.toast('Найдена страница VI дневника! [J] — прочитать.', 'arcane');
          ctx.audio?.playChime(1.3);
        } else ctx.toast('Не хватает шестерён или кристаллов.', 'hurt');
        break;
      }
      case 'buy_shard': {
        if (ctx.gs.spend({ blood: 3 })) {
          ctx.gs.addResource('shards', 1);
          ctx.toast('+1 Осколок Памяти. Ночь умеет удивлять.', 'arcane');
        } else ctx.toast('Крови не хватает даже на понюх шляпы.', 'hurt');
        break;
      }
      default:
        ctx.toast('Шляпа тикает: ночь коротка.', 'arcane');
    }
  }
}

/**
 * П.7: БРОДЯЧИЙ ТОРГОВЕЦ — дневной контраст Бродячего Шляпника (тот ночной).
 * Является раз в игровые сутки в новой точке (спавнит main, на карте [M] —
 * золотая метка). Лоток: обменник валют, провиант и «редкость дня» —
 * случайный артефакт за 10 Осколков Памяти, один лот на день.
 */
export class WanderingTraderNPC extends HatterNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, { name: 'Бродячий Торговец', position, onMessage });
    this.npcKey = 'wandering_trader';
    this.ctx = null;
  }

  /** Редкость дня: детерминированный выбор из не полученных артефактов. */
  _rareOfDay() {
    const { gs, player } = this.ctx ?? {};
    const day = Math.floor((gs?.playTime ?? 0) / 2160);
    const pool = ['sign_betrayal', 'ash_crown', 'truth_prism', 'heart_bog', 'wheel_fate']
      .filter((id) => !(player?.inventory ?? []).includes(id));
    if (!pool.length) return { day, rare: null };
    return { day, rare: pool[(day * 3 + 1) % pool.length] };
  }

  buildDialogue() {
    const { gs } = this.ctx ?? {};
    const { day, rare } = this._rareOfDay();
    const rareTaken = !!gs?.flags?.[`trader_rare_${day}`];
    const can = (cost) => gs?.canAfford?.(cost);

    return {
      start: {
        text: 'Медный лоток звенит, хотя ветра нет. «День принадлежит мне — ночь Шляпникам, таков уговор курьерских страхов. Меняю валюту на валюту, продаю хлеб и банки, а один лот в день — совсем особенный. За осколки, памятник мой дорогой».',
        choices: [
          { text: 'Обмен: 3 Крови → 2 Осколка Памяти.', when: () => can({ blood: 3 }), effect: 'tr_blood_shards', close: true },
          { text: 'Обмен: 2 Слёзы → 3 Крови.', when: () => can({ tear: 2 }), effect: 'tr_tear_blood', close: true },
          { text: 'Обмен: 3 Шестерни → 2 Кристалла.', when: () => can({ gears: 3 }), effect: 'tr_gears_crystals', close: true },
          { text: 'Купить Хлеб снов (3 Пепла + 1 Кровь).', when: () => can({ ash: 3, blood: 1 }), effect: 'tr_bread', close: true },
          { text: 'Купить Пепельную склянку (2 Пепла + 2 Крови).', when: () => can({ ash: 2, blood: 2 }), effect: 'tr_flask', close: true },
          {
            text: rare ? `Редкость дня: «${ITEMS[rare]?.name ?? rare}» (10 Осколков Памяти).` : 'Редкость дня распродана.',
            when: () => rare && !rareTaken && can({ shards: 10 }), effect: 'tr_rare', close: true,
          },
          { text: 'Звенящего дня.', close: true },
        ],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    const { gs } = ctx;
    switch (effect) {
      case 'tr_blood_shards':
        if (gs.spend({ blood: 3 })) {
          gs.addResource('shards', 2);
          ctx.toast('Торговец взвесил кровь на меди. +2 Осколка Памяти.', 'arcane');
          ctx.audio?.playChime(1.1);
        }
        break;
      case 'tr_tear_blood':
        if (gs.spend({ tear: 2 })) {
          gs.addResource('blood', 3);
          ctx.toast('Слёзы перелиты в пробки. +3 Крови.', 'arcane');
          ctx.audio?.playChime(1.1);
        }
        break;
      case 'tr_gears_crystals':
        if (gs.spend({ gears: 3 })) {
          gs.addResource('crystals', 2);
          ctx.toast('Шестерни переплавлены в грани. +2 Кристалла.', 'arcane');
          ctx.audio?.playChime(1.1);
        }
        break;
      case 'tr_bread':
        if (gs.spend({ ash: 3, blood: 1 })) {
          ctx.giveItem('dream_bread');
          ctx.toast('Мякиш ещё тёплый. Пепел придаёт ему сонный вкус.', 'arcane');
        }
        break;
      case 'tr_flask':
        if (gs.spend({ ash: 2, blood: 2 })) {
          ctx.giveItem('ash_flask');
          ctx.toast('Не тряси. Точнее — тряси, но у врагов.', 'arcane');
        }
        break;
      case 'tr_rare': {
        const { day, rare } = this._rareOfDay();
        if (rare && gs.spend({ shards: 10 })) {
          gs.flags[`trader_rare_${day}`] = true;
          ctx.giveItem(rare);
          ctx.toast('«Один лот в день — закон лотка». Торговец прячет осколки в медь.', 'arcane');
          ctx.audio?.playChime(1.4);
        }
        break;
      }
      default:
        ctx.toast('Лоток звенит: завтра — новая точка, новые товары.', 'arcane');
    }
  }
}

// -----------------------------------------------------------------------------
// СВЯТЫНИ ОСКОЛКОВ (главный квест): диалоговые «NPC» без тела-собыеседника
// -----------------------------------------------------------------------------

class ShrineNPC extends BaseFriendlyNPC {
  constructor(engine, { name, npcKey, position, shrineColor, mainQuest, choiceKey, onMessage }) {
    super(engine, {
      name, npcKey, position, model: 'shrine',
      options: { onMessage, interactionRadius: 4.6, shrineColor },
    });
    this.mainQuest = mainQuest;
    this.choiceKey = choiceKey; // 'desire' | 'time' | 'truth'
    this._flagReach = `reached_shrine_${choiceKey}`;
  }

  buildDialogue() {
    const { gs } = this.ctx ?? {};
    const alreadyChosen = !!gs?.shardChoices?.[this.choiceKey];
    const questStarted = !!gs?.quests?.[this.mainQuest];

    if (this.choiceKey === 'truth' && !(gs?.shardChoices?.desire && gs?.shardChoices?.time)) {
      return {
        start: {
          text: 'Кристалл молчит. Истина не выходит к тем, кто не решил прежние судьбы. В гранях — два пустых отражения: Желание и Время ждут своего решения.',
          choices: [{ text: 'Вернусь, когда разберусь с другими осколками.', close: true }],
        },
      };
    }

    if (alreadyChosen) {
      return {
        start: {
          text: 'Осколок в кристалле уже решён. Свободные грани поймали твоё отражение и переслали его туда, где его ждут глаза Королевы.',
          choices: [{ text: 'Уйти от созерцания.', close: true }],
        },
      };
    }

    // П.7: ЗЕРКАЛЬНАЯ ПЕЧАТЬ. Пока три зеркала вокруг святыни не направлены
    // лучами в центр, кристалл не открывает свой дар никому.
    if (!gs?.flags?.[`shrine_unlocked_${this.choiceKey}`]) {
      return {
        start: {
          text: 'Кристалл спит под тремя слепыми зеркалами. Они стоят вокруг и смотрят куда угодно, только не сюда. Поверни каждое — [E] шагает по 45° — так, чтобы все три луча сошлись в сердце святыни. Тогда стекло разговорится.',
          choices: [{ text: 'Пойду повернуть зеркала.', close: true }],
        },
      };
    }

    if (!questStarted) {
      return {
        start: {
          text: 'Святыня ждёт вопроса, а вопрос ждёт хозяина дороги. Сперва поговори с тем, кто знает об этом осколке.',
          choices: [{ text: 'Найду того, кто знает.', close: true }],
        },
      };
    }

    const texts = {
      desire: {
        text: 'Внутри кристалла — сад: все цветы обращены к тебе, как к солнышку. Это её Желание. Отдай его земле — сад зацветёт в тебе («Рост»: восстановление плоти). Сломай — и оно выльется ядом наружу («Кровавый яд»: удары оставляют кровотечение).',
        give: 'Отдать осколок земле. [дар «Рост»]',
        smash: 'Сломать осколок. [«Кровавый яд»]',
      },
      time: {
        text: 'Внутри кристалла стоит башня без потолка, и время льётся снизу вверх. Это её Время. Отдай Хранителям — Башня откроется, и Колесо судьбы станет твоим настоящим. Укради — часы сдвинут твои удары вперёд, а Хранителей — назад.',
        give: 'Отдать осколок Хранителям. [Башня + «Колесо судьбы»]',
        smash: 'Украсть осколок. [удар на 15% быстрее, Хранители −30]',
      },
      truth: {
        text: 'Кристалл не врёт. Внутри — ты, но на руке твоей коронa из сорванных имён. Это её Истина. Прими её — Рассудок увеличится на 50 навсегда. Отвергни — весь твой урон вырастет на 30%, но Истина останется чужой.',
        give: 'Принять Истину. [Рассудок +50]',
        smash: 'Отвергнуть Истину. [урон +30%]',
      },
    };
    const script = texts[this.choiceKey];

    return {
      start: {
        text: script.text,
        choices: [
          { text: script.give, effect: 'shrine_give', close: true },
          { text: script.smash, effect: 'shrine_smash', close: true },
          { text: 'Отступить от кристалла.', close: true },
        ],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    if (effect === 'shrine_give') {
      const mapping = { desire: 'given', time: 'given', truth: 'accepted' };
      ctx.chooseShard(this.choiceKey, mapping[this.choiceKey]);
    } else if (effect === 'shrine_smash') {
      const mapping = { desire: 'broken', time: 'stolen', truth: 'rejected' };
      ctx.chooseShard(this.choiceKey, mapping[this.choiceKey]);
    } else {
      ctx.toast('Грани кристалла считают вслух: раз, два, три...', 'arcane');
    }
  }
}

export function createDesireShrine(engine, options) {
  return new ShrineNPC(engine, {
    ...options,
    name: 'Святыня Желания', npcKey: 'shrine_desire', shrineColor: 0xff6a8a,
    mainQuest: 'main_desire', choiceKey: 'desire',
  });
}

export function createTimeShrine(engine, options) {
  return new ShrineNPC(engine, {
    ...options,
    name: 'Святыня Времени', npcKey: 'shrine_time', shrineColor: 0x59f2d6,
    mainQuest: 'main_time', choiceKey: 'time',
  });
}

export function createTruthShrine(engine, options) {
  return new ShrineNPC(engine, {
    ...options,
    name: 'Святыня Истины', npcKey: 'shrine_truth', shrineColor: 0xb26bff,
    mainQuest: 'main_truth', choiceKey: 'truth',
  });
}

// -----------------------------------------------------------------------------
// ФИНАЛЬНАЯ КОРОЛЕВА (мирный путь): диалог в Чертоге
// -----------------------------------------------------------------------------

export class FinalQueenNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Королева Зеркал', npcKey: 'queen',
      position, model: 'queen', options: { onMessage, interactionRadius: 5.5 },
    });
  }

  buildDialogue() {
    const { gs, quests } = this.ctx ?? {};
    const fullDiary = (gs?.diaryPages?.length ?? 0) >= 7;
    const rep = gs?.reputation?.queen ?? 0;
    const whisper = !!gs?.questFlags?.whisper_learned;

    const nodes = {
      start: {
        text: 'Она не стоит — она ПОМЕЩЕНА сюда, как мебель судьбы. «Ты пришёл. Ты всегда приходишь, в каждой партии. Говори. Зеркала уже отвернулись».',
        choices: [
          { text: 'Показать собранный Дневник.', when: () => fullDiary && whisper, next: 'diary_show' },
          { text: 'Принять её правду и уйти миром.', when: () => rep >= 60 && whisper, effect: 'ending_peace', close: true },
          // П.12: клинок-клятва — Королева однажды отдаёт своё чёрное лезвие.
          { text: '«Отдай мою кровь кузнице стекла».', when: () => !gs?.flags?.cursed_blade_taken, next: 'cursed_offer' },
          { text: '«Ты всё ещё играешь. А мир — доска».', next: 'accuse' },
          { text: 'Сразиться с Королевой!', effect: 'fight_queen', close: true },
        ],
      },
      cursed_offer: {
        text: 'Она вынимает из собственной груди тонкое чёрное лезвие, и чертог на вдохе темнеет. «Оно не знает жалости — ни к врагу, ни к тебе. Каждый взмах выпьет каплю твоей плоти. Зато его рана не лжёт никогда».',
        choices: [
          { text: 'Взять Чёрное Лезвие. [урон 34, каждый твой удар −1 плоть, но не ниже 5]', effect: 'cursed_blade', close: true },
          { text: 'Вернуть клинок её груди.', close: true },
        ],
      },
      diary_show: {
        text: 'Она читает страницы и молчит так, что слышно, как человечки в зеркалах тают. «Ты помнишь меня лучше, чем я. Тогда неси моё имя туда, где оно не разбито. ДВЕРЬ — ЗА МОИМ ТРОНОМ. Проснёмся обе».',
        choices: [{ text: 'Проснуться вместе. [Истинный финал]', effect: 'ending_awakening', close: true }],
      },
      accuse: {
        text: '«Играю?!» — свет шапки-глаз рушится на тебя. «Я ОТСТРАИВАЮ партии. Мир разбился от того, что я опоздала на один ход. Если сможешь сделать лучше — топор, ножка, вал батальон — приступай». ',
        choices: [
          { text: 'Сразиться с Королевой!', effect: 'fight_queen', close: true },
          { text: 'Мы обе устали проигрывать.', when: () => rep >= 30, next: 'tired' },
        ],
      },
      tired: {
        text: '«Устали... Устали обе, да». Корона шепчется с её тенью. «Тогда подними эту корону. Я слишком долго носила её одна». ',
        choices: [
          { text: 'Принять корону. [Финал «Наследник Трона»]', when: () => rep >= 90, effect: 'ending_heir', close: true },
          // БАГ-ФИКС №17: условие проверяет rep = gs.reputation.queen (Королева),
          // а текст отправлял качать «Двор» (crimsonCourt) — игроки шли мимо.
          { text: 'Заслужить её репутацией 90 у Королевы.', close: true },
        ],
      },
    };
    return nodes;
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'fight_queen':
        ctx.startQueenFight();
        break;
      case 'ending_awakening':
        ctx.showEnding('awakening');
        break;
      case 'ending_heir':
        ctx.showEnding('heir');
        break;
      case 'ending_peace':
        ctx.showEnding('peaceful_escape');
        break;
      case 'cursed_blade': {
        // П.12: клятва кровью — клинок выдаётся один раз за историю.
        ctx.gs.flags.cursed_blade_taken = true;
        ctx.giveItem('cursed_blade');
        ctx.toast('Чёрное Лезвие легло за пазуху и сразу захотело пить.', 'arcane');
        break;
      }
      default:
        ctx.toast('Королева вздыхает зеркалами.', 'arcane');
    }
  }
}

// -----------------------------------------------------------------------------
// НАКАТ «ОЖИВШЕГО МИРА»: три провинции получили постоянных жителей.
// Мелкие торговые услуги + записки «Дневника прошлых гостей» (ui.read).
// -----------------------------------------------------------------------------

/** Кремниевый Провидец — Кристальная Пустошь (у Кремниевой Матки). */
export class CrystalSeerNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Кремниевый Провидец', npcKey: 'crystal_seer',
      position, model: 'clockmaker', options: { onMessage },
    });
  }

  buildDialogue() {
    const { gs } = this.ctx ?? {};
    const shards = gs?.inventory?.shards ?? 0;
    return {
      start: {
        text: 'Фигура из тонких пластин кремния поворачивается к тебе всей гранью сразу. «Свет здесь виден насквозь, гость. Я читаю его в камнях. Тебя читаю тоже: ты пришёл за истиной, но боишься её отражения». Пластины шелестят: «Могу показать записку тех, кто был до тебя. Или обменяться». ',
        choices: [
          { text: 'Обмен: 4 Кристалла → 1 Осколок Памяти.', when: () => true, effect: 'trade_shard', close: true },
          { text: 'Что это за место?', next: 'lore' },
          { text: 'Чьи записки?', effect: 'read_note', close: true },
          { text: 'Свет с тобой.', close: true },
        ],
      },
      lore: {
        text: '«Здесь Королева прятала то, чего боялась больше смерти: правду о себе. Каждая призма в небе — клетка для одного её воспоминания. Смотри вверх. Считай. Не плачь — они любят соль». Он поворачивается к призмам: «Истина не режет, путник. Режет то, что ты делал, пока её не знал».',
        choices: [{ text: 'Понял. Держись света.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'trade_shard': {
        if ((ctx.gs.resources.crystals ?? 0) >= 4) {
          ctx.gs.resources.crystals -= 4;
          // БАГ-ФИКС №2: gs.inventory не существует — старая строка бросала
          // TypeError УЖЕ ПОСЛЕ списания 4 кристаллов: обмен сгорал впустую.
          ctx.gs.addResource('shards', 1);
          ctx.toast('Провидец принял кристаллы. +1 Осколок Памяти.', 'arcane');
          ctx.audio?.playPickup?.();
        } else {
          ctx.toast('Нужно 4 Кристалла — грани не вербуют должников.', 'hurt');
        }
        break;
      }
      case 'read_note':
        ctx.ui?.read?.({
          title: 'Записка из Кристальной Пустоши',
          text: 'День… не знаю уже какой. Небо здесь честное — ясное, как стекло, и оттого видно, КАК далеко всё остальное. Найдите Кремниевую Матку: её грани-сёстры гудят, когда рядом правда. Я оставил у неё припасы. Не смотрите в призмы дольше минуты — они запоминают ваш глаз и показывают его Королеве.\n\n— Г., прошлый гость',
          foot: 'Дневник прошлых гостей, лист 1.',
        });
        break;
      default:
        ctx.toast('Провидец молчит гранями.', 'arcane');
    }
  }
}

/** Болотная Ведьма — Болото Забытых Снов (у Избушки на Пьедестале). */
export class BogWitchNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Болотная Ведьма', npcKey: 'bog_witch',
      position, model: 'shaman', options: { onMessage },
    });
  }

  buildDialogue() {
    return {
      start: {
        text: 'Избушка поскрипывает на курице-ноге, а хозяйка мешает котёл, не глядя в него. «Ах, живое мясо! Редкость в нашем тумане. Слёзки принёс? У меня за них — сердечко, честный обмен, спроси кого хошь. А ещё скажу, где спать, чтоб сны не хозяйничали». ',
        choices: [
          { text: 'Обмен: 3 Слезы → 1 Сердце.', when: () => true, effect: 'trade_heart', close: true },
          { text: 'Расскажи про болото.', next: 'lore' },
          { text: 'Покажи записку.', effect: 'read_note', close: true },
          { text: 'Пойду, туман зовёт.', close: true },
        ],
      },
      lore: {
        text: '«Болото не злое, милок, оно забавное: горе прячет так глубоко, что само забывает куда. Оттого и квакают тут все — от восторга сюрприза». Она смеётся, и котёл смеётся с ней. «Спи у очагов — я их разметила. В постройках лут честный, а в чистом поле — приманка. Запомни, мясо».',
        choices: [{ text: 'Спасибо, бабушка.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'trade_heart': {
        if ((ctx.gs.resources.tear ?? 0) >= 3) {
          ctx.gs.resources.tear -= 3;
          ctx.gs.resources.heart = (ctx.gs.resources.heart ?? 0) + 1;
          ctx.toast('Ведьма рада слезам. +1 Сердце.', 'arcane');
          ctx.audio?.playPickup?.();
        } else {
          ctx.toast('Слёзки сперва насобирай, милок. Три штучки.', 'hurt');
        }
        break;
      }
      case 'read_note':
        ctx.ui?.read?.({
          title: 'Записка из Болота',
          text: 'Туман тут гуще бабушкиного киселя, и это к лучшему: враг видит тебя позже, чем ты его. У ведьминой избушки есть очаг — спите только у огня. То, что лежит под открытым небом без охраны, чаще всего под охраной того, кого не видно.\n\n— Г., прошлый гость',
          foot: 'Дневник прошлых гостей, лист 2.',
        });
        break;
      default:
        ctx.toast('Ведьма мешает котёл.', 'arcane');
    }
  }
}

/** Пепельный Пилигрим — Пепельный Фронтир (у Угольного Форта). */
export class AshenPilgrimNPC extends BaseFriendlyNPC {
  constructor(engine, { position, onMessage }) {
    super(engine, {
      name: 'Пепельный Пилигрим', npcKey: 'ashen_pilgrim',
      position, model: 'wanderer', options: { onMessage },
    });
  }

  buildDialogue() {
    return {
      start: {
        text: 'Он сидит у жаровни форта, подставив ладони углям, которых нет. «Иду в Чертог. Иду уже давно, как видишь. Пепел — хороший попутчик: лёгкий». Он косится на твой меч: «Держи отношения с Двором ровно тёплыми: излишне холодные патрули режут, излишне горячие — обнимают. Обменяешься?»',
        choices: [
          { text: 'Обмен: 3 Пепла → 2 Крови.', when: () => true, effect: 'trade_blood', close: true },
          { text: 'Что ждёт в Чертоге?', next: 'warn' },
          { text: 'Покажи записку.', effect: 'read_note', close: true },
          { text: 'Лёгкого пути.', close: true },
        ],
      },
      warn: {
        text: '«Королева сильнее всех партий сразу, но у неё есть странная слабость: она обожает законность. Двор решает, гость ты или добыча. Репутация — вот доспех, который не скорлупой меряется. И да — бери данжи на счёт: каждый сломанный идол запирает её пальцы».',
        choices: [{ text: 'Запомню. Пепел тебе в плешь.', close: true }],
      },
    };
  }

  applyDialogueEffect(effect) {
    const ctx = this.ctx;
    if (!ctx) return;
    switch (effect) {
      case 'trade_blood': {
        if ((ctx.gs.resources.ash ?? 0) >= 3) {
          ctx.gs.resources.ash -= 3;
          ctx.gs.resources.blood = (ctx.gs.resources.blood ?? 0) + 2;
          ctx.toast('Пилигрим кивает углям. +2 Крови.', 'arcane');
          ctx.audio?.playPickup?.();
        } else {
          ctx.toast('Три пепла сперва. Фронтир богат, иди ройся.', 'hurt');
        }
        break;
      }
      case 'read_note':
        ctx.ui?.read?.({
          title: 'Записка из Пепельного Фронтира',
          text: 'Пепел спорит с огнём за право называться концом мира. Совет: гроза здесь поджигает воздух — не стойте на открытом. Угольный форт держит очаг и схрон — третье не разграблено, я проверял. Patрули Двора здесь злее: не махайте мечом без причины, если доверия нет.\n\n— Г., прошлый гость',
          foot: 'Дневник прошлых гостей, лист 3.',
        });
        break;
      default:
        ctx.toast('Пилигрим греет ладони.', 'arcane');
    }
  }
}
