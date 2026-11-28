// FILE: src/Dungeon.js
// RPG-РАСШИРЕНИЕ: процедурные подземелья с боссами.
//
// Пять подземелий: четыре «глубоких места» Пустошей + финальный Чертог
// Королевы. Входы — постоянные порталы в открытом мире (регистрируются как
// world.interactables kind:'portal' + POI для карты). Интерьер строится
// ДАЛЕКО за пределами стриминга чанков (x ≈ 20000, y = -240) из статических
// box-тел Cannon и Lambert-мешей; пока подземелье активно, main НЕ зовёт
// world.update — открытый мир замер в чанках, как спящий.
//
// ВАЖНО про физику: abyss-урон игрока (y < -10) отключается на время
// подземелья через player.abyssLimit, а аналитический terrainQuery в
// Engine.raycastWorld ниже -240 молчит сам (origin ниже рельефа -> null),
// поэтому интерьеру не нужен «свой» рельеф — только статик-боксы.
//
// Боссы — обычные EnemyNPC с variant { boss:true, scale, health, ... }.
// Смерть босса: награды (артефакты/страницы/ресурсы), отметка
// gs.dungeonsCleared, квестовый notify('dungeon'), свободный выход.

import * as THREE from 'three';
import { EnemyNPC } from './NPC.js';
import { FinalQueenNPC } from './NewNPC.js';
import {
  buildDungeonPortal, buildDungeonPillar, buildDungeonTorch, buildDungeonThrone,
  buildSecretChest, buildLever,
} from './world/structures.js';

// ------------------------------------------------------------------------------
// РЕЕСТР ПОДЗЕМЕЛИЙ
// ------------------------------------------------------------------------------

export const DUNGEONS = [
  {
    id: 0,
    key: 'well_oblivion',
    name: 'Колодец Забвения',
    biomePref: 4,
    distance: [150, 320],
    wall: 0x22301f,
    floor: 0x1a2417,
    trim: 0x86ffa4,
    light: 0x7dffa0,
    gateHint: null,
    intro: 'Колодец дышит спорами. Вода здесь помнит чужие сны.',
    mobs: { count: 4, name: 'Топяная караульная', model: 'bog_guard', health: 84, damage: 14, speed: 2.5, tint: { cloth: 0x1d3a22, armor: 0x2f4a33, skin: 0x8aa08a, rust: 0x36502a, eye: 0x8dffb0 } },
    boss: { key: 'bog_idol', model: 'bog_idol', name: 'Топяной Идол', health: 240, damage: 19, speed: 2.25, scale: 1.75, tint: { cloth: 0x24402a, armor: 0x3f5c3a, skin: 0x9fb89b, rust: 0x2c4426, eye: 0xb6ffa9 } },
    reward: { item: 'heart_bog', page: 'page4', resources: { tear: 3, heart: 1 } },
    rewardNote: 'Сердце Топи бьётся в твоём кармане медленнее твоего.',
  },
  {
    id: 1,
    key: 'crypt_gears',
    name: 'Усыпальница Шестерёнок',
    biomePref: 2,
    distance: [170, 360],
    wall: 0x3a2f1c,
    floor: 0x2b2318,
    trim: 0xd8a75f,
    light: 0xe8b25f,
    gateHint: null,
    intro: 'Тиканье стен сбивается с пульса. Время тут хоронили вдоль и поперёк.',
    mobs: { count: 5, name: 'Заводной могильщик', model: 'gravedigger', health: 88, damage: 15, speed: 2.7, tint: { cloth: 0x57493a, armor: 0x97793f, skin: 0xcabfa4, rust: 0x6b5326, eye: 0xffd166 } },
        boss: { key: 'clock_face', model: 'clock_face', name: 'Часовой Лик', health: 260, damage: 21, speed: 2.45, scale: 1.8, tint: { cloth: 0x3f352a, armor: 0x8a6a3c, skin: 0xd8cba8, rust: 0x57421e, eye: 0x59f2d6 } },
    reward: { item: 'wheel_fate', page: 'page3', resources: { gears: 5 } },
    rewardNote: 'Колесо судьбы перестало считать твоё время. Теперь оно считает чужое.',
  },
  {
    id: 2,
    key: 'ash_abbey',
    name: 'Пепельная Обитель',
    biomePref: 5,
    distance: [170, 400],
    wall: 0x2b2628,
    floor: 0x211d20,
    trim: 0x9a93a8,
    light: 0xcfc4d8,
    gateHint: null,
    intro: 'Обитель сгорела задумчиво. Пепел продолжает проповедь.',
    mobs: { count: 5, name: 'Пепельный послушник', model: 'ash_acolyte', health: 96, damage: 16, speed: 2.8, tint: { cloth: 0x3a3438, armor: 0x4b4348, skin: 0x9a93a8, rust: 0x2f2a2e, eye: 0xff9552 } },
    boss: { key: 'ash_knight', model: 'ash_knight', name: 'Пепельный Рыцарь', health: 300, damage: 23, speed: 2.6, scale: 1.9, tint: { cloth: 0x241f23, armor: 0x554b52, skin: 0xb8a8b0, rust: 0x3a3338, eye: 0xff7043 } },
    reward: { items: ['ash_crown', 'mirror_wings'], resources: { ash: 6, blood: 3 } },
    rewardNote: 'Корона пепла лёгкая. Города, из которого она, — тоже нет.',
  },
  {
    id: 3,
    key: 'crystal_halls',
    name: 'Хрустальные Залы',
    biomePref: 3,
    distance: [200, 430],
    wall: 0x27425c,
    floor: 0x1d3245,
    trim: 0x9fd8ff,
    light: 0x86c8ff,
    gateHint: null,
    intro: 'Залы отражают тебя с опозданием. Одно из отражений уже у трона.',
    mobs: { count: 5, name: 'Гранёный часовой', model: 'crystal_sentinel', health: 104, damage: 17, speed: 2.55, tint: { cloth: 0x2f5372, armor: 0x5c82a8, skin: 0xbfe6ff, rust: 0x274a66, eye: 0xcaeaff } },
    boss: { key: 'prism_golem', model: 'prism_golem', name: 'Призматический Голем', health: 340, damage: 25, speed: 2.3, scale: 2.0, tint: { cloth: 0x33587a, armor: 0x7499c2, skin: 0xd6f0ff, rust: 0x2b4f6e, eye: 0xaef3ff } },
    reward: { item: 'truth_prism', page: 'page7', resources: { crystals: 5 } },
    rewardNote: 'Призма истины показывает удары раньше, чем они придуманы.',
  },
  {
    id: 4,
    key: 'queen_halls',
    name: 'Чертог Королевы',
    biomePref: 1,
    distance: [220, 450],
    wall: 0x40202c,
    floor: 0x2c1420,
    trim: 0xff9ad2,
    light: 0xffb7d2,
    final: true,
    intro: 'Чертог пахнет воском и приговорами. Зеркала здесь отвёрнуты — впервые за партии.',
    mobs: { count: 4, name: 'Зеркальный гвардеец', model: 'mirror_guard', health: 120, damage: 18, speed: 2.75, tint: { cloth: 0x6b2340, armor: 0x9a5270, skin: 0xe6d3ac, rust: 0x571c33, eye: 0xff9ad2 } },
    boss: { key: 'queen', model: 'queen_boss', name: 'Королева Зеркал', health: 470, damage: 27, speed: 3.05, scale: 2.2, tint: { cloth: 0x8f1b34, armor: 0xffb7d2, skin: 0xf6e8ff, rust: 0x6b1024, eye: 0xff2e63 } },
    reward: { resources: { heart: 3, shards: 3 } },
    rewardNote: 'Корона скатилась с головы, уставшей быть первой.',
  },
];

/** Гейт финального подземелья. Возвращает '' (можно) или текст-причину. */
export function dungeonGateBlock(def, gs) {
  if (!def?.final) return '';
  // БАГ-ФИКС №12: награду-флаг квеста last_hatter пишет QuestSystem._advanceStage
  // — а пишет он её в gs.questFlags, не в gs.flags. Проверка читала «чужой»
  // объект, и тайный ход в Чертог Королевы не открывался НИКОГДА.
  if (gs?.questFlags?.secret_passage || gs?.flags?.secret_passage) return '';
  const c = gs?.shardChoices ?? {};
  if (!(c.desire && c.time && c.truth)) {
    return 'Трон не садится до решённых трёх осколков — или пока тайный ход не найден.';
  }
  return '';
}

// ------------------------------------------------------------------------------
// СИСТЕМА
// ------------------------------------------------------------------------------

export class DungeonSystem {
  /**
   * @param {object} hooks — {
   *   onMessage(text,type), wireEnemy(enemy), spawnFriendly(npc),
   *   despawnFriendly(npc), onCleared(def), onQueenSlain(), gs() -> GameState
   * }
   */
  constructor(engine, world, hooks = {}) {
    this.engine = engine;
    this.world = world;
    this.hooks = hooks;
    this.entrances = [];   // { id, def, x,y,z }
    this.active = null;    // { def, group, bodies, enemies, boss, queen, base, exit:{x,y,z}, loreTriggers, cleared }

    // Переиспользуемые материалы строятся на вход и хоронятся на выход,
    // но геометрии коробок ОБЩИЕ на всю игру (мишень GC не должна плавать).
    this._unitBox = new THREE.BoxGeometry(1, 1, 1);
    this._pillarGeo = new THREE.CylinderGeometry(0.5, 0.62, 1, 6);
    this._runeGeo = new THREE.PlaneGeometry(0.6, 0.6);
    this._torchGeo = new THREE.OctahedronGeometry(0.16, 0);
    this._portalRingGeo = new THREE.TorusGeometry(1.35, 0.12, 5, 12);
    this._portalVeilGeo = new THREE.CircleGeometry(1.15, 10);
    // Модели построек подземелий: шаблон на (вид, подземелье), дальше clone()
    // делит геометрию и общие vertex-color материалы — повторный вход бесплатен.
    this._templates = new Map();
  }

  _structure(kind, def, build) {
    const key = `${kind}_${def.id}`;
    let template = this._templates.get(key);
    if (!template) {
      template = build(this.engine, def);
      this._templates.set(key, template);
    }
    return template.clone();
  }

  // ---------------------------------------------------------------------------
  // ВХОДЫ В ОТКРЫТОМ МИРЕ
  // ---------------------------------------------------------------------------

  /** Вызывается один раз из main.js после world.generate(). */
  placeEntrances() {
    for (const def of DUNGEONS) {
      const spot = this.world._findLoreSpot(def.biomePref, def.distance[0], def.distance[1]);
      const group = this._buildPortalVisual(def, spot.x, spot.y, spot.z, 1);
      this.world.group.add(group);
      this.world._registerInteractable({
        kind: 'portal', id: `dungeon_${def.id}`, label: def.name, radius: 3.4,
        poi: true, poiId: `dungeon_${def.id}`, poiType: 'dungeon',
        x: spot.x, y: spot.y, z: spot.z, group,
      });
      this.entrances.push({ id: def.id, def, x: spot.x, y: spot.y, z: spot.z });
    }
  }

  entranceFor(id) {
    return this.entrances.find((e) => e.id === id) ?? null;
  }

  _buildPortalVisual(def, x, y, z, scale = 1) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.scale.setScalar(scale);
    // Каменные стрельчатые врата с рунами и жаровнями.
    const gate = this._structure('portal', def, buildDungeonPortal);
    // Пелена-проход внутри арки (вытянутый диск под стрельчатый проём).
    const veil = new THREE.Mesh(
      this._portalVeilGeo,
      new THREE.MeshBasicMaterial({ color: def.trim, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false }),
    );
    veil.position.y = 2.1;
    veil.scale.set(0.86, 1.55, 1);
    const light = new THREE.PointLight(def.light, 7, 9, 2);
    light.position.y = 2.0;
    group.add(gate, veil, light);
    return group;
  }

  // ---------------------------------------------------------------------------
  // ВХОД / ВЫХОД
  // ---------------------------------------------------------------------------

  /**
   * Вход в подземелье. player переносится физически; main обязан:
   * - припарковать overworld-врагов (пропускать их prePhysics),
   * - не звать world.update/стриминг до выхода.
   * @returns {boolean} получилось ли войти.
   */
  enter(id, player) {
    const def = DUNGEONS[id];
    if (!def || this.active) return false;
    const gs = this.hooks.gs?.();
    const blocked = dungeonGateBlock(def, gs);
    if (blocked) {
      this.hooks.onMessage?.(blocked, 'hurt');
      return false;
    }

    // Точка возврата — входной портал в открытом мире.
    const entrance = this.entranceFor(id);
    const base = { x: 20000 + id * 900, y: -240, z: 20000 };
    this.active = {
      def,
      base,
      returnTo: entrance ? { x: entrance.x, y: entrance.y, z: entrance.z } : { x: this.world.playerSpawn.x, y: this.world.playerSpawn.y, z: this.world.playerSpawn.z },
      group: new THREE.Group(),
      bodies: [],
      enemies: [],
      boss: null,
      queen: null,
      cleared: !!gs?.dungeonsCleared?.[id],
      exit: { x: base.x, y: base.y, z: base.z + 34 },
      secret: null, // п.9: ниша с фальш-панелью (заполняется в _buildInterior)
      loreTriggers: [
        { z: base.z + 30, text: def.intro, fired: false },
        { z: base.z + 6, text: 'Эхо убегает вперёд и возвращается чужим голосом.', fired: false },
        { z: base.z - 24, text: `${def.boss.name} дожидается в глубине. Шаги считают до боя.`, fired: false },
      ],
    };
    this.active.group.name = `Подземелье: ${def.name}`;
    this.engine.scene.add(this.active.group);

    this._buildInterior(def);
    this._spawnGarrison(def);

    // Мирная финальная аудиенция: вместо босса — Королева-особа, если есть
    // шёпот и высокая репутация. ctx.startQueenFight() подменит её боссом.
    if (def.final && gs && !this.active.cleared
      && (gs.reputation?.queen ?? 0) >= 60 && !!gs.questFlags?.whisper_learned) {
      const queen = new FinalQueenNPC(this.engine, {
        position: { x: base.x, y: base.y, z: base.z - 45 },
        onMessage: this.hooks.onMessage,
      });
      this.active.queen = queen;
      this.hooks.spawnFriendly?.(queen);
    } else {
      this._spawnBoss(def);
    }

    // Физическая переброска игрока к входной площадке.
    player.abyssLimit = -1000; // свой «пол бездны» внутри подземелья
    player.body.velocity.set(0, 0, 0);
    player.body.angularVelocity.set(0, 0, 0);
    // БАГ-ФИКС №29: тело ставим ПЯТКАМИ НА ПЛИТЫ (верх пола — ровно base.y),
    // а не роняем с полутора метров в темноту: «долго падаешь под текстуры»
    // было именно этим свободным падением в невидимый зал.
    player.body.position.set(base.x, base.y + player.radius * player.scaleFactor + 0.05, base.z + 36);
    player.body.wakeUp();
    player.spawn.set(this.active.exit.x, this.active.exit.y + 1.4, this.active.exit.z); // смерть = вход подземелья
    this.hooks.onMessage?.(`Ты спускаешься: ${def.name}.`, 'arcane');
    return true;
  }

  /** Финальный бой из диалога: Королева-особа сменяется Королевой-боссом. */
  startQueenFight() {
    if (!this.active?.def?.final || this.active.boss) return false;
    if (this.active.queen) {
      this.hooks.despawnFriendly?.(this.active.queen);
      this.active.queen.dispose();
      this.active.queen = null;
    }
    this._spawnBoss(this.active.def);
    return true;
  }

  /**
   * Выход: демонтаж интерьера, возврат игрока к порталу наверху.
   * Вызывается из main по E у выходного портала.
   */
  exit(player) {
    if (!this.active) return false;
    const active = this.active;

    for (const enemy of active.enemies) enemy.dispose();
    if (active.queen) {
      this.hooks.despawnFriendly?.(active.queen);
      active.queen.dispose();
    }
    for (const body of active.bodies) this.engine.physicsWorld.removeBody(body);
    this.engine.scene.remove(active.group);
    active.group.traverse((object) => {
      // Геометрии общие (поля this._*Geo, шаблоны построек) — dispose только
      // материалам входа; общие vertex-color материалы построек не трогаем.
      if (!object.material?.userData?.shared) object.material?.dispose?.();
    });

    player.abyssLimit = -10;
    player.body.velocity.set(0, 0, 0);
    player.body.angularVelocity.set(0, 0, 0);
    // БАГ-ФИКС №29: возврат ставит пятки на честную землю (порталы стоят на
    // косогорах — «+1.6» могло закопать героя в склон или уронить с воздуха).
    const ground = this.world.chunkManager.findSolidGround(active.returnTo.x, active.returnTo.z + 3.0);
    player.body.position.set(ground.x, ground.y + player.radius * player.scaleFactor + 0.08, ground.z);
    // БАГ-ФИКС №33: СИНХРОННАЯ ЗАСТРОЙКА ОКНА ВОЗВРАТА. Пока герой ходил по
    // чертогам (в 20 км отсюда), потоковый менеджер разгрузил все чанки
    // входа: без мгновенной перестройки тело просыпалось над пустотой и
    // проваливалось до первого тика стриминга — ещё один источник «падаю
    // под текстуры при выходе». Здесь всё происходит под вуалью portalFade,
    // куда БАГ-ФИКС №28 уже усыпил тело: задержка глазу не видна.
    this.world.chunkManager.teleportTo(player.body.position);
    player.body.wakeUp();
    player.spawn.set(this.world.playerSpawn.x, this.world.playerSpawn.y, this.world.playerSpawn.z);
    this.active = null;
    this.hooks.onMessage?.('Ты поднимаешься к свету, который никого не ждал.', 'arcane');
    return true;
  }

  // ---------------------------------------------------------------------------
  // КАДР
  // ---------------------------------------------------------------------------

  /** Лорные реплики по глубине + выходной interactable для E. */
  update(delta, player) {
    const active = this.active;
    if (!active) return;
    const pz = player.body.position.z;
    for (const trigger of active.loreTriggers) {
      if (!trigger.fired && pz < trigger.z) {
        trigger.fired = true;
        this.hooks.onMessage?.(trigger.text, 'arcane');
      }
    }
    this._updateArena(delta); // п.8: волны пентаграммы
  }

  /**
   * Псевдо-interactable подземелья: раньше здесь жил только выход
   * (getExitInteractable) — с п.9 метод объединён в getInteractable()
   * (выход + рычаг тайника + тайник), который зовёт main каждый кадр.
   */

  /** Достижим ли выход квестовой логикой: true, когда любой враг ещё жив. */
  hasLivingEnemies() {
    if (!this.active) return false;
    for (const enemy of this.active.enemies) if (enemy.isAlive) return true;
    return false;
  }

  // ---------------------------------------------------------------------------
  // СТРОИТЕЛЬСТВО ИНТЕРЬЕРА
  // ---------------------------------------------------------------------------

  _material(hex) {
    const material = new THREE.MeshLambertMaterial({ color: hex, flatShading: true });
    this.engine.applyPS1Effect(material);
    return material;
  }

  /**
   * Статик-бокс: физика + визуал одной строкой. Меш масштабирует ОБЩУЮ
   * единичную геометрию — коллекция интерьера не плодит BufferGeometry.
   */
  _box(cx, cy, cz, sx, sy, sz, material) {
    const body = this.engine.addStaticBox({ x: cx, y: cy, z: cz }, { x: sx, y: sy, z: sz });
    this.active.bodies.push(body);
    const mesh = new THREE.Mesh(this._unitBox, material);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(cx, cy, cz);
    this.active.group.add(mesh);
    return mesh;
  }

  _torch(x, y, z, def, withLight = false) {
    const torch = this._structure('torch', def, buildDungeonTorch);
    torch.position.set(x, y, z);
    this.active.group.add(torch);
    if (withLight) {
      const light = new THREE.PointLight(def.light, 210, 34, 2);
      light.position.set(x, y + 2.6, z);
      this.active.group.add(light);
    }
  }

  _pillar(x, y, z, height, material, def = this.active.def) {
    // Модель единичной высоты с опорой в 0 — растягиваем на высоту зала.
    const mesh = this._structure('pillar', def, buildDungeonPillar);
    mesh.scale.set(1, height, 1);
    mesh.position.set(x, y, z);
    this.active.group.add(mesh);
    const body = this.engine.addStaticBox({ x, y: y + height / 2, z }, { x: 1, y: height, z: 1 });
    this.active.bodies.push(body);
  }

  /**
   * Раскладка: входная площадка -> коридор -> зал А -> коридор -> зал Б ->
   * коридор -> тронный зал (босс). Ось сооружения -Z; дверные проёмы —
   * разрывы стен. Сегменты состыкованы ВПРИТЫК (без дыр в полу), комнаты
   * всегда обнесены стенами со всех четырёх сторон — walked-off края нет.
   */
  _buildInterior(def) {
    const { x: bx, y: by, z: bz } = this.active.base;
    const wallMat = this._material(def.wall);
    const floorMat = this._material(def.floor);
    const trimMat = this._material(def.trim);
    const H = 5.2;              // высота стен
    const FLOOR_T = 0.8;        // толщина плит

    const floor = (cx, cz, w, d) => this._box(cx, by - FLOOR_T / 2, cz, w, FLOOR_T, d, floorMat);
    const wallX = (cx, cz, w, d) => this._box(cx, by + H / 2, cz, w, H, d, wallMat); // стена вдоль X

    // Комната: пол + боковые стены + торцевые стены. Торцевая стена «с дверью»
    // строится из двух отрезков по краям проёма; без двери — сплошная.
    const room = (cz, w, d, doors = []) => {
      floor(bx, cz, w, d);
      wallX(bx - w / 2 - 0.5, cz, 1, d + 2);
      wallX(bx + w / 2 + 0.5, cz, 1, d + 2);
      const doorW = 4.4;
      const sideW = (w - doorW) / 2;
      for (const [side, sign] of [['n', -1], ['s', 1]]) {
        const wz = cz + sign * d / 2;
        if (doors.includes(side)) {
          this._box(bx - doorW / 2 - sideW / 2, by + H / 2, wz, sideW, H, 1, wallMat);
          this._box(bx + doorW / 2 + sideW / 2, by + H / 2, wz, sideW, H, 1, wallMat);
        } else {
          this._box(bx, by + H / 2, wz, w + 2, H, 1, wallMat);
        }
      }
    };
    const corridor = (cz, length) => {
      floor(bx, cz, 5, length);
      this._box(bx - 3, by + H / 2, cz, 1, H, length, wallMat);
      this._box(bx + 3, by + H / 2, cz, 1, H, length, wallMat);
    };

    // Входная площадка [+32..+44], глухая с юга (дверь только на север).
    room(bz + 38, 14, 12, ['n']);
    const exitPortal = this._buildPortalVisual(def, this.active.exit.x, by, this.active.exit.z, 1.15);
    this.active.group.add(exitPortal);
    this._torch(bx - 5, by, bz + 38, def, true);
    this._torch(bx + 5, by, bz + 38, def);

    corridor(bz + 27, 10);          // [22..32]
    room(bz + 14, 18, 16, ['n', 's']); // зал А [6..22]
    this._pillar(bx - 6, by, bz + 10, H, trimMat);
    this._pillar(bx + 6, by, bz + 10, H, trimMat);
    this._pillar(bx - 6, by, bz + 18, H, trimMat);
    this._pillar(bx + 6, by, bz + 18, H, trimMat);
    this._torch(bx - 8, by, bz + 14, def, true);
    this._torch(bx + 8, by, bz + 14, def);
    // П.8: БОЕВАЯ ПЕНТАГРАММА — необязательная арена зала А (три волны).
    this._buildArenaSigil(def, bx, by, bz);

    corridor(bz + 1, 10);           // [-4..6]
    // П.9: зал Б [-16..-4] строится вручную — в его восточной стене живёт
    // потайная ниша за фальш-панелью (рычаг -> панель уходит -> тайник).
    floor(bx, bz - 10, 16, 12);
    wallX(bx - 8.5, bz - 10, 1, 14);                    // западная стена сплошная
    wallX(bx + 8.5, bz - 14.25, 1, 5.5);                // восточная, сегмент A
    wallX(bx + 8.5, bz - 5.75, 1, 5.5);                 // восточная, сегмент B
    // торцевые стены зала Б с дверями на север и юг
    for (const sign of [-1, 1]) {
      const wz = (bz - 10) + sign * 6;
      this._box(bx - 2.2 - 2.9, by + H / 2, wz, 5.8, H, 1, wallMat);
      this._box(bx + 2.2 + 2.9, by + H / 2, wz, 5.8, H, 1, wallMat);
    }
    this._buildSecretNiche(def, bx, by, bz, floorMat, wallMat, trimMat, H, FLOOR_T);
    this._pillar(bx - 5, by, bz - 10, H, trimMat);
    this._pillar(bx + 5, by, bz - 10, H, trimMat);
    this._torch(bx - 7, by, bz - 10, def, true);
    this._torch(bx + 7, by, bz - 10, def);

    corridor(bz - 21, 10);          // [-26..-16]
    // Тронный зал: шире и длиннее, свет над серединой.
    room(bz - 39, 26, 26, ['s']);   // [-52..-26]
    this._pillar(bx - 9, by, bz - 33, H, trimMat);
    this._pillar(bx + 9, by, bz - 33, H, trimMat);
    this._pillar(bx - 9, by, bz - 45, H, trimMat);
    this._pillar(bx + 9, by, bz - 45, H, trimMat);
    this._torch(bx, by, bz - 39, def, true);
    this._torch(bx - 10, by, bz - 39, def);
    this._torch(bx + 10, by, bz - 39, def);

    // «Трон» босса: платформа + спинка. Для финального — розовое стекло.
    // Коллайдеры прежние (платформа 6x0.6x4 + спинка 4x4x0.8), визуал — модель.
    this._box(bx, by + 0.3, bz - 48, 6, 0.6, 4, trimMat).visible = false;
    this._box(bx, by + 2.2, bz - 50.4, 4, 4, 0.8, wallMat).visible = false;
    const throne = this._structure('throne', def, buildDungeonThrone);
    throne.position.set(bx, by, bz - 48);
    this.active.group.add(throne);

    // Декоративные руны на полу: MeshBasic ромбы, общие геометрии.
    const runeMat = new THREE.MeshBasicMaterial({ color: def.trim, transparent: true, opacity: 0.5, depthWrite: false });
    for (const [rz, rw] of [[bz + 14, 7], [bz - 10, 6], [bz - 39, 10]]) {
      const rune = new THREE.Mesh(this._runeGeo, runeMat);
      rune.rotation.x = -Math.PI / 2;
      rune.rotation.z = Math.PI / 4;
      rune.scale.setScalar(rw);
      rune.position.set(bx, by + 0.03, rz);
      this.active.group.add(rune);
    }

    // Пол бездны под комнатами закрыт ловушек-плитой (бережная рука):
    // упасть некуда — «бездна» в подземелье отключена player.abyssLimit.
    this._box(bx, by - 8, bz - 4, 90, 2, 120, wallMat).visible = false;
  }

  /**
   * П.9: ПОТАЙНАЯ НИША за восточной стеной зала Б. Проём 3 м прикрыт
   * «фальш-панелью» (отдельное физтело — снимается рычагом). Внутри — груда
   * тайника. Состояние переживает забег через флаг gs `secret_<id>`.
   */
  _buildSecretNiche(def, bx, by, bz, floorMat, wallMat, trimMat, H, FLOOR_T) {
    const alreadyLooted = !!this.hooks.gs?.()?.flags?.[`secret_${def.id}`];
    const nz = bz - 10; // ось ниши — центр зала Б
    // Ниша: пол, три стены (север/юг/восток). Потолок не нужен при H стен.
    this._box(bx + 11, by - FLOOR_T / 2, nz, 6.5, FLOOR_T, 4.6, floorMat);
    this._box(bx + 11, by + H / 2, nz - 2.05, 6.5, H, 0.6, wallMat);
    this._box(bx + 11, by + H / 2, nz + 2.05, 6.5, H, 0.6, wallMat);
    this._box(bx + 13.95, by + H / 2, nz, 0.6, H, 4.6, wallMat);

    // Фальш-панель в проёме: чуть светлее кладки — внимательный глаз заметит.
    // Геометрия общая (_unitBox), материал свой — при вскрытии dispose только ему.
    let panelBody = null;
    let panelMesh = null;
    if (!alreadyLooted) {
      const panelMat = this._material(def.wall + 0x0d0d0d > 0xffffff ? def.wall : def.wall + 0x0d0d0d);
      panelBody = this.engine.addStaticBox({ x: bx + 8.5, y: by + H / 2, z: nz }, { x: 0.9, y: H, z: 3.1 });
      this.active.bodies.push(panelBody);
      panelMesh = new THREE.Mesh(this._unitBox, panelMat);
      panelMesh.scale.set(0.9, H, 3.1);
      panelMesh.position.set(bx + 8.5, by + H / 2, nz);
      this.active.group.add(panelMesh);
    }

    // Рычаг на западной стене напротив проёма (условность жанра: скрип —
    // где-то ушла стена). Визуал: консоль + ручка.
    const leverX = bx - 8;
    const leverZ = nz - 4;
    const leverGroup = new THREE.Group();
    const leverKey = `lever_${def.id}`;
    if (!this._templates.has(leverKey)) this._templates.set(leverKey, buildLever(this.engine, def));
    const lever = this._templates.get(leverKey);
    const leverBase = lever.base.clone();
    const leverHandle = new THREE.Group();
    const handleModel = lever.handle.clone();
    handleModel.position.y = 0.31; // ручка вращается от основания
    leverHandle.add(handleModel);
    leverHandle.position.set(0, 0.3, 0.1);
    leverHandle.rotation.z = 0.5;
    leverGroup.add(leverBase, leverHandle);
    leverGroup.position.set(leverX, by + 0.75, leverZ);
    this.active.group.add(leverGroup);

    // Груда тайника: ларец с крышкой из материала отделки.
    const chestGroup = new THREE.Group();
    const chestModel = this._structure('secretChest', def, buildSecretChest);
    chestModel.scale.setScalar(1.35);
    chestModel.rotation.y = -Math.PI / 2; // замком к проёму (на запад)
    chestGroup.add(chestModel);
    chestGroup.position.set(bx + 12.2, by, nz);
    chestGroup.visible = !alreadyLooted;
    this.active.group.add(chestGroup);

    this.active.secret = {
      opened: false,
      looted: alreadyLooted,
      panelBody,
      panelMesh,
      lever: { x: leverX, y: by + 0.8, z: leverZ },
      leverHandle,
      chest: { x: bx + 12.2, y: by + 0.6, z: nz },
      chestGroup,
    };
  }

  /**
   * П.9: сводный interactable подземелья для клавиши E — выходной портал,
   * рычаг тайника и сам тайник. Формат совместим с мировыми POI.
   */
  getInteractable(playerPosition) {
    const active = this.active;
    if (!active) return null;
    // Выход (прежний getExitInteractable-контракт).
    const edx = playerPosition.x - active.exit.x;
    const edz = playerPosition.z - active.exit.z;
    if (edx * edx + edz * edz <= 3.2 * 3.2) {
      return { kind: 'portal', id: 'dungeon_exit', label: `Путь наверх из «${active.def.name}»`, x: active.exit.x, y: active.exit.y, z: active.exit.z, radius: 3.2 };
    }
    // П.8: БОЕВАЯ ПЕНТАГРАММА — вызов волн, пока арена не пройдена.
    const arena = active.arena;
    if (arena && arena.state === 'idle') {
      const adx = playerPosition.x - arena.x;
      const adz = playerPosition.z - arena.z;
      if (adx * adx + adz * adz <= 3.1 * 3.1) {
        return { kind: 'arena_sigil', id: `arena_${active.def.id}`, label: 'Боевая пентаграмма — вызвать три волны', x: arena.x, y: arena.y, z: arena.z, radius: 3.1 };
      }
    }
    const secret = active.secret;
    if (!secret) return null;
    if (!secret.opened) {
      const ldx = playerPosition.x - secret.lever.x;
      const ldz = playerPosition.z - secret.lever.z;
      if (ldx * ldx + ldz * ldz <= 2.4 * 2.4) {
        return { kind: 'secret_lever', id: `secret_lever_${active.def.id}`, label: 'Старый рычаг', x: secret.lever.x, y: secret.lever.y, z: secret.lever.z, radius: 2.4 };
      }
    } else if (!secret.looted) {
      const cdx = playerPosition.x - secret.chest.x;
      const cdz = playerPosition.z - secret.chest.z;
      if (cdx * cdx + cdz * cdz <= 2.6 * 2.6) {
        return { kind: 'secret_chest', id: `secret_chest_${active.def.id}`, label: 'Тайник за фальш-стеной', x: secret.chest.x, y: secret.chest.y, z: secret.chest.z, radius: 2.6 };
      }
    }
    return null;
  }

  /** П.9: рычаг — панель уходит из мира и из физики. Возвращает true при открытии. */
  openSecret() {
    const secret = this.active?.secret;
    if (!secret || secret.opened) return false;
    secret.opened = true;
    if (secret.panelBody) {
      this.engine.physicsWorld.removeBody(secret.panelBody);
      const idx = this.active.bodies.indexOf(secret.panelBody);
      if (idx >= 0) this.active.bodies.splice(idx, 1);
      secret.panelBody = null;
    }
    if (secret.panelMesh) {
      this.active.group.remove(secret.panelMesh);
      secret.panelMesh.material?.dispose();
      secret.panelMesh = null;
    }
    if (secret.leverHandle) secret.leverHandle.rotation.z = -0.5;
    return true;
  }

  /** П.9: тайник вскрыт. Возвращает def подземелья для награды в main. */
  lootSecretChest() {
    const secret = this.active?.secret;
    if (!secret || !secret.opened || secret.looted) return null;
    secret.looted = true;
    if (secret.chestGroup) secret.chestGroup.visible = false;
    return this.active.def;
  }

  /**
   * П.8: БОЕВАЯ ПЕНТАГРАММА (арена). Рунный круг на полу зала А: игрок по
   * своей воле зовёт три волны гарнизона (в третьей — чемпион). Пройденная
   * арена гаснет до конца забега (флаг `arena_<id>` в gs.flags), награда —
   * в main через hooks.onArenaCleared.
   */
  _buildArenaSigil(def, bx, by, bz) {
    const done = !!this.hooks.gs?.()?.flags?.[`arena_${def.id}`];
    const group = new THREE.Group();
    group.position.set(bx + 6.4, by, bz + 14);
    const sigilMat = new THREE.MeshBasicMaterial({
      color: def.trim, transparent: true, opacity: done ? 0.12 : 0.6, depthWrite: false,
    });
    const ring = new THREE.Mesh(this._runeGeo, sigilMat);
    ring.rotation.x = -Math.PI / 2;
    ring.rotation.z = Math.PI / 4;
    ring.scale.setScalar(4.6);
    ring.position.y = 0.05;
    group.add(ring);
    const emberMat = new THREE.MeshBasicMaterial({ color: def.trim });
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const ember = new THREE.Mesh(this._torchGeo, emberMat);
      ember.position.set(Math.cos(a) * 2.3, 0.42, Math.sin(a) * 2.3);
      group.add(ember);
    }
    const light = new THREE.PointLight(def.light, done ? 8 : 26, 9, 2);
    light.position.y = 1.3;
    group.add(light);
    this.active.group.add(group);
    this.active.arena = {
      x: group.position.x, y: by, z: group.position.z,
      sigilMat, light,
      state: done ? 'done' : 'idle', // idle → running → done
      wave: 0, timer: 0, waveEnemies: [],
    };
  }

  /** П.8: старт волн (из interactable). true — пентаграмма завелась. */
  startArena() {
    const arena = this.active?.arena;
    if (!arena || arena.state !== 'idle') return false;
    arena.state = 'running';
    arena.wave = 0;
    arena.timer = 0.9; // короткая передышка перед первой волной
    this.hooks.onMessage?.('Пентаграмма вспыхнула — волны идут. Держи круг!', 'hurt');
    return true;
  }

  /** П.8: кадр арены — движение волн, паузы между ними, финальная награда. */
  _updateArena(delta) {
    const arena = this.active?.arena;
    if (!arena || arena.state !== 'running') return;
    // Мёртвые выбывают из списка волны (трупы живут в active.enemies дальше).
    for (let i = arena.waveEnemies.length - 1; i >= 0; i -= 1) {
      if (!arena.waveEnemies[i].isAlive) arena.waveEnemies.splice(i, 1);
    }
    if (arena.waveEnemies.length > 0) return; // волна ещё дышит
    arena.timer -= delta;
    if (arena.timer > 0) return;
    arena.wave += 1;
    if (arena.wave > 3) {
      arena.state = 'done';
      arena.sigilMat.opacity = 0.12;
      arena.light.intensity = 8;
      this.hooks.onArenaCleared?.(this.active.def);
      return;
    }
    this.hooks.onMessage?.(`Пентаграмма: волна ${arena.wave} из 3!`, 'hurt');
    this._spawnArenaWave(arena, this.active.def, arena.wave);
  }

  /** П.8: одна волна — кольцо бойцов вокруг сигила; 3-я зовёт чемпиона. */
  _spawnArenaWave(arena, def, wave) {
    const count = 1 + wave; // 2, 3, 4
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2 + wave * 0.7;
      const enemy = new EnemyNPC(this.engine, {
        name: `${def.mobs.name} пентаграммы`,
        position: { x: arena.x + Math.cos(a) * 3.4, y: arena.y + 0.6, z: arena.z + Math.sin(a) * 3.4 },
        onMessage: this.hooks.onMessage,
        variant: {
          health: Math.round(def.mobs.health * (0.8 + wave * 0.2)),
          damage: def.mobs.damage,
          speed: def.mobs.speed * 1.05,
          tag: `dungeon_${def.id}`,
          tint: def.mobs.tint, model: def.mobs.model,
        },
      });
      enemy._alerted = true; // пентаграмма воюет открыто
      this._wire(enemy);
      this.active.enemies.push(enemy);
      arena.waveEnemies.push(enemy);
    }
    if (wave === 3) {
      const champion = new EnemyNPC(this.engine, {
        name: 'Чемпион Пентаграммы',
        position: { x: arena.x, y: arena.y + 0.6, z: arena.z },
        onMessage: this.hooks.onMessage,
        variant: {
          health: Math.round(def.mobs.health * 1.7),
          damage: Math.round(def.mobs.damage * 1.3),
          speed: def.mobs.speed * 1.1,
          scale: 1.4,
          champion: true, // рога и кровавый нимб поверх модели моба
          tag: `dungeon_${def.id}`,
          tint: def.mobs.tint, model: def.mobs.model,
        },
      });
      champion._alerted = true;
      this._wire(champion);
      this.active.enemies.push(champion);
      arena.waveEnemies.push(champion);
    }
  }

  _spawnGarrison(def) {
    const { x: bx, y: by, z: bz } = this.active.base;
    const spots = [
      { x: bx - 5, z: bz + 16 }, { x: bx + 5, z: bz + 12 },
      { x: bx, z: bz + 12 }, { x: bx - 4, z: bz - 10 },
      { x: bx + 4, z: bz - 12 },
    ];
    for (let i = 0; i < def.mobs.count; i += 1) {
      const spot = spots[i % spots.length];
      const enemy = new EnemyNPC(this.engine, {
        name: def.mobs.name,
        position: { x: spot.x, y: by + 0.6, z: spot.z },
        onMessage: this.hooks.onMessage,
        variant: {
          health: def.mobs.health, damage: def.mobs.damage, speed: def.mobs.speed,
          tag: `dungeon_${def.id}`, tint: def.mobs.tint, model: def.mobs.model,
        },
      });
      this._wire(enemy);
      this.active.enemies.push(enemy);
    }
  }

  _spawnBoss(def) {
    const { x: bx, y: by, z: bz } = this.active.base;
    const boss = new EnemyNPC(this.engine, {
      name: def.boss.name,
      position: { x: bx, y: by + 0.6, z: bz - 45 },
      onMessage: this.hooks.onMessage,
      variant: {
        boss: true, health: def.boss.health, damage: def.boss.damage,
        speed: def.boss.speed, scale: def.boss.scale,
        tag: `dungeon_${def.id}`, tint: def.boss.tint, model: def.boss.model,
      },
    });
    this._wire(boss);
    this.active.enemies.push(boss);
    this.active.boss = boss;
    this.active.addsSummoned = false;

    // П.11: 3-я фаза босса — призыв пары прислужников рядом с троном.
    boss.onPhaseChange = (phase) => {
      this.hooks.onBossPhase?.(phase); // стингер смены фазы (звучит и на 2-й)
      if (phase < 3 || !this.active || this.active.addsSummoned) return;
      this.active.addsSummoned = true;
      const { x: bx2, y: by2, z: bz2 } = this.active.base;
      for (const offset of [-3.4, 3.4]) {
        const add = new EnemyNPC(this.engine, {
          name: `Отголосок: ${def.mobs.name}`,
          position: { x: bx2 + offset, y: by2 + 0.6, z: bz2 - 41 },
          onMessage: this.hooks.onMessage,
          variant: {
            health: Math.max(20, Math.round(def.mobs.health * 0.55)),
            damage: def.mobs.damage, speed: def.mobs.speed * 1.06,
            tag: `dungeon_${def.id}`, tint: def.mobs.tint, model: def.mobs.model,
          },
        });
        add._bossAdd = true;
        add._alerted = true; // прислужники рождаются в бою
        this._wire(add);
        this.active.enemies.push(add);
      }
      this.hooks.onMessage?.(`${def.boss.name} зовёт осколки своей свиты!`, 'hurt');
    };
  }

  /** Обвязка смерти: общий лут main + зачистка подземелья на боссе. */
  _wire(enemy) {
    this.hooks.wireEnemy?.(enemy);
    const prevKilled = enemy.onKilled;
    enemy.onKilled = (e) => {
      prevKilled?.(e);
      this._onEnemyKilled(e);
    };
  }

  _onEnemyKilled(enemy) {
    const active = this.active;
    if (!active || enemy !== active.boss) return;
    // П.11: со смертью владыки его призванные отголоски рассыпаются сами.
    for (const e of active.enemies) {
      if (e._bossAdd && e.isAlive) e.takeDamage(99999, 'кончина владыки');
    }
    const def = active.def;
    if (!active.cleared) {
      active.cleared = true;
      this.hooks.onCleared?.(def);
    }
    if (def.final) this.hooks.onQueenSlain?.();
  }
}
