// FILE: src/ChunkManager.js
// ШАГ 3. Менеджер бесконечного мира.
//
// Обязанности:
// 1) следить, в какой клетке сетки находится игрок;
// 2) держать вокруг него окно (2*radius+1)^2 активных чанков;
// 3) достраивать недостающие чанки ПОСТЕПЕННО (бюджет миллисекунд на кадр),
//    ближние — первыми, чтобы игрок никогда не подошёл к дыре;
// 4) утилизировать чанки за радиусом (с гистерезисом против дребезга на границе);
// 5) владеть общими ассетами (материалы/текстуры/базовые геометрии) и пулом света.
//
// Анти-GC дисциплина в update():
// - ключи чанков — ЧИСЛА (упакованные координаты), а не строки: ноль аллокаций
//   строк на кадр;
// - очередь генерации и список удаления — переиспользуемые массивы с курсором;
// - тяжёлое перепланирование происходит ТОЛЬКО в кадр пересечения границы
//   клетки; в обычном кадре update() — это floor, два сравнения и выход.
//
// ПУЛ СВЕТА (важный нюанс three.js): добавление/удаление PointLight в сцену
// меняет число лайтов в шейдерах => three перекомпилирует ВСЕ программы =>
// фриз при каждом стриминге чанка. Поэтому лампы создаются ОДИН раз фиксированным
// пулом и лишь переезжают к ближайшим мега-грибам. Число лайтов стабильно —
// рекомпиляций нет.

import * as THREE from 'three';
import { createWorldMaterials } from './world/materials.js';
import { createPropLibrary, disposePropLibrary } from './world/props.js';
import { TerrainSampler } from './Noise.js';
import { Chunk } from './Chunk.js';

// Упаковка координат клетки в один number: ±32768 клеток (±2000 км) хватит всем.
// БАГ-ФИКС №11: packKey теперь ЭКСПОРТИРУЕТСЯ — за пределами файла ключи чанков
// кто-то собирал строками `${cx},${cz}` и Map.get молча мазал мимо всегда
// (живая жертва — WeatherFX._refreshAnchors, угли/мошки не появлялись никогда).
const KEY_OFFSET = 0x8000;
const KEY_STRIDE = 0x10000;

export function packKey(cx, cz) {
  return (cx + KEY_OFFSET) * KEY_STRIDE + (cz + KEY_OFFSET);
}
function unpackX(key) {
  return Math.floor(key / KEY_STRIDE) - KEY_OFFSET;
}
function unpackZ(key) {
  return (key % KEY_STRIDE) - KEY_OFFSET;
}

/** Компаратор без замыканий на кадр: используется только при перепланировании. */
function byDistanceField(a, b) {
  return a._d2 - b._d2;
}

/**
 * Стабильный ключ позиции glow-точки (сетка 25 см). Позиции грибов
 * детерминированы сидом чанка, поэтому ключ переживает выгрузку/регенерацию.
 */
function glowPositionKey(x, z) {
  return `${Math.round(x * 4)}|${Math.round(z * 4)}`;
}

export class ChunkManager {
  /**
   * @param {Engine} engine
   * @param {object} options
   *   chunkSize      — сторона чанка в метрах (64);
   *   segments       — сегментов на сторону (32 => вершина каждые 2 м, PSX-рубленость);
   *   radius         — радиус ОКНА СТРИМИНГА в чанках (3 => сетка 7x7,
   *                    HD-ретро: игрок видит на ~150 м, land гарантированно
   *                    загружена на (radius - 0.5) * 64 = 160 м);
   *   worldRadiusInChunks — радиус ВСЕГО МИРА в чанках (40 => 81x81 клетка ~ 5.2x5.2 км,
   *                    масштаб Morrowind). За пределами — бездна: чанки не генерируются
   *                    ни при каких обстоятельствах, игрок падает и умирает (y < -10);
   *   worldSeed      — сид всего Зазеркалья;
   *   buildBudgetMs  — сколько мс кадра можно потратить на достройку чанков;
   *   disposesPerFrame — сколько чанков утилизируем за кадр (размазываем нагрузку);
   *   lightPoolSize  — фиксированное число блуждающих грибных ламп.
   */
  constructor(engine, {
    chunkSize = 64,
    segments = 32,
    radius = 3, // окно 7x7: под новый far=150 и мягкий туман 0.02
    worldRadiusInChunks = 40,
    worldSeed = 0x5a7a1a11,
    buildBudgetMs = 6,
    disposesPerFrame = 2,
    lightPoolSize = 5,
  } = {}) {
    this.engine = engine;
    this.chunkSize = chunkSize;
    this.radius = radius;
    this.worldRadiusInChunks = worldRadiusInChunks;
    this.buildBudgetMs = buildBudgetMs;
    this.disposesPerFrame = disposesPerFrame;

    this.sampler = new TerrainSampler(worldSeed);

    /** @type {Map<number, Chunk>} построенные чанки по упакованному ключу */
    this.chunks = new Map();

    // Очередь генерации: массив ключей + курсор. Не shift'аем (O(n) и мусор),
    // а двигаем индекс; массив переписывается целиком раз в пересечение границы.
    this._pending = [];
    this._pendingCursor = 0;
    this._removeQueue = [];
    this._glowScratch = [];

    this._centerX = Number.POSITIVE_INFINITY; // «мы ещё нигде» => первый update всё построит
    this._centerZ = Number.POSITIVE_INFINITY;
    this._playerX = 0;
    this._playerZ = 0;

    // Общие ассеты создаются один раз и живут до dispose() менеджера.
    this.shared = this._createSharedAssets(worldSeed, chunkSize, segments);

    // Регистрируем аналитический fallback для Engine.raycastWorld: cannon-es
    // редко, но воспроизводимо промахивается лучом по Heightfield в узкой
    // полосе вдоль рёбер триангуляции. Ground-check игрока не должен зависеть
    // от этого — Engine при промахе спросит высоту напрямую у сэмплера.
    //
    // КРИТИЧНО ДЛЯ КРАЯ МИРА: за границей острова fallback обязан отвечать
    // «земли нет» (глубокая бездна), иначе игрок ходил бы по невидимому
    // аналитическому рельефу там, где чанки никогда не построятся.
    const worldMin = -this.worldRadiusInChunks * chunkSize;
    const worldMax = (this.worldRadiusInChunks + 1) * chunkSize;
    this.engine.terrainQuery = (x, z) => {
      if (x < worldMin || x > worldMax || z < worldMin || z > worldMax) return -1000;
      return this.sampler.getHeight(x, z);
    };

    // СУНДУКИ-КЛЕТКИ (Спринт 3): ключи позиций уже вскрытых клеток. Как и
    // грибы, переживают выгрузку чанка — при регенерации клетка строится
    // сразу «сломанной» и не интерактивной.
    this._openedChestKeys = new Set();
    this._chestQuery = { chunk: null, index: -1, x: 0, y: 0, z: 0, distance: Infinity };

    // Съеденные грибы: ключи позиций glow-точек, которые игрок уже употребил.
    // Set переживает выгрузку чанка: при регенерации чанк строит glowPoints
    // детерминированно, и мы вычищаем съеденные — один гриб нельзя съесть дважды.
    this._eatenGlowKeys = new Set();
    // Переиспользуемые результаты findNearestGlowPoint — ноль аллокаций в кадре.
    // ВАЖНО: буфер у каждого kind СВОЙ: main.js в одном кадре запрашивает и
    // гриб, и зеркало — с общим объектом второй запрос затирал бы первый.
    // RPG: добавлены буферы для очага ('haven') и узлов сбора ресурсов.
    this._glowQueries = {};
    for (const kind of ['mushroom', 'mirror', 'haven', 'crystal', 'spore', 'gear', 'ashNode']) {
      this._glowQueries[kind] = { chunk: null, index: -1, x: 0, y: 0, z: 0, distance: Infinity, res: null, amount: 0 };
    }
    // Переиспользуемый результат findSolidGround.
    this._solidGround = { x: 0, y: 0, z: 0 };

    // Пул грибного света: лампы в сцене ВСЕГДА, меняются только позиция/цвет/яркость.
    this._lightPool = [];
    for (let i = 0; i < lightPoolSize; i += 1) {
      const light = new THREE.PointLight(0x9b48c4, 0, 15, 2);
      light.name = `Mushroom glow ${i}`;
      this.engine.scene.add(light);
      this._lightPool.push(light);
    }
  }

  // ---------------------------------------------------------------------------
  // ПУБЛИЧНЫЙ API
  // ---------------------------------------------------------------------------

  /** Точная высота рельефа: спавны игрока/NPC, приземление лута, AI. */
  getHeightAt(x, z) {
    return this.sampler.getHeight(x, z);
  }

  /**
   * БАТУТЫ (пожелание п.6): упругая шляпка среднего/большого гриба под точкой
   * (x, z) — объект из chunk.bouncePads или null. Вызывается Player каждый
   * кадр: скан только ближайших чанков, ноль аллокаций (объект не копируем —
   * читать сразу, ссылку между кадрами не хранить).
   */
  findBouncePad(x, z) {
    for (const chunk of this.chunks.values()) {
      // Быстрая отбраковка чанка по центру (полдиагонали + запас на шляпку).
      const centerDx = chunk.cx * this.chunkSize + this.chunkSize * 0.5 - x;
      const centerDz = chunk.cz * this.chunkSize + this.chunkSize * 0.5 - z;
      if (centerDx * centerDx + centerDz * centerDz > (this.chunkSize * 0.75) ** 2) continue;
      for (let i = 0; i < chunk.bouncePads.length; i += 1) {
        const pad = chunk.bouncePads[i];
        const dx = pad.x - x;
        const dz = pad.z - z;
        if (dx * dx + dz * dz <= pad.radius * pad.radius) return pad;
      }
    }
    return null;
  }

  /**
   * Ближайшая точка интереса вида `kind` в радиусе maxDistance от (x, z).
   * kind: 'mushroom' (съедобный мега-гриб) или 'mirror' (Великое Зеркало).
   * Возвращает ПЕРЕИСПОЛЬЗУЕМЫЙ объект (не хранить ссылку между кадрами!)
   * или null. Вызывается каждый кадр из main.js — поэтому ноль аллокаций.
   */
  findNearestGlowPoint(x, z, maxDistance, kind = 'mushroom') {
    const query = this._glowQueries[kind];
    if (!query) return null;
    query.chunk = null;
    query.index = -1;
    query.res = null;
    query.amount = 0;
    query.distance = Infinity;
    const maxDistanceSq = maxDistance * maxDistance;

    for (const chunk of this.chunks.values()) {
      // Быстрая отбраковка целых чанков: если центр чанка дальше, чем
      // (полдиагонали + maxDistance), внутри искать нечего.
      const centerDx = chunk.cx * this.chunkSize + this.chunkSize * 0.5 - x;
      const centerDz = chunk.cz * this.chunkSize + this.chunkSize * 0.5 - z;
      const cullRadius = this.chunkSize * 0.71 + maxDistance;
      if (centerDx * centerDx + centerDz * centerDz > cullRadius * cullRadius) continue;

      for (let i = 0; i < chunk.glowPoints.length; i += 1) {
        const glow = chunk.glowPoints[i];
        if (glow.kind !== kind) continue;
        const dx = glow.x - x;
        const dz = glow.z - z;
        const distanceSq = dx * dx + dz * dz;
        if (distanceSq <= maxDistanceSq && distanceSq < query.distance) {
          query.chunk = chunk;
          query.index = i;
          query.x = glow.x;
          query.y = glow.y;
          query.z = glow.z;
          query.res = glow.res ?? null;
          query.amount = glow.amount ?? 0;
          query.distance = distanceSq;
        }
      }
    }

    if (query.chunk === null) return null;
    query.distance = Math.sqrt(query.distance);
    return query;
  }

  /**
   * RPG-СОХРАНЕНИЯ: экспорт мутаций детерминированного мира. Чанки сами не
   * сохраняются (мир перегенерируется из сида) — выживают только съеденные
   * грибы/узлы и вскрытые клетки.
   */
  exportConsumed() {
    return {
      eatenGlow: [...this._eatenGlowKeys],
      openedChests: [...this._openedChestKeys],
    };
  }

  importConsumed({ eatenGlow = [], openedChests = [] } = {}) {
    this._eatenGlowKeys = new Set(eatenGlow);
    this._openedChestKeys = new Set(openedChests);
  }

  /**
   * РАСКОЛОТЫЙ МИР: ищет ближайшую твёрдую землю к точке (x, z) — телепорт и
   * спавн не имеют права выбросить игрока над бездной. Спираль с шагом 12 м
   * по чистой математике шума (чанки не нужны и могут быть ещё не построены).
   * Дополнительно зажимает точку внутри границ острова-мира.
   */
  findSolidGround(x, z) {
    const limit = (this.worldRadiusInChunks - 0.5) * this.chunkSize;
    let clampedX = Math.max(-limit, Math.min(limit, x));
    let clampedZ = Math.max(-limit, Math.min(limit, z));

    for (let ring = 0; ring < 40; ring += 1) {
      const radius = ring * 12;
      const steps = ring === 0 ? 1 : ring * 6;
      for (let s = 0; s < steps; s += 1) {
        const angle = (s / steps) * Math.PI * 2;
        const px = clampedX + Math.cos(angle) * radius;
        const pz = clampedZ + Math.sin(angle) * radius;
        // Твёрдая земля = высота над болотом И запас от кромки бездны.
        const height = this.sampler.getHeight(px, pz);
        if (height > 0.3 && this.sampler.voidValue(px, pz) > 0.5) {
          this._solidGround.x = px;
          this._solidGround.y = height;
          this._solidGround.z = pz;
          return this._solidGround;
        }
      }
    }
    // Теоретически недостижимо (мир на ~60% суша), но лучше центр мира, чем NaN.
    this._solidGround.x = 0;
    this._solidGround.y = this.sampler.getHeight(0, 0);
    this._solidGround.z = 0;
    return this._solidGround;
  }

  /**
   * ТЕЛЕПОРТ ЧЕРЕЗ ЗЕРКАЛО: мгновенный перенос окна стриминга.
   * 1) немедленно (без бюджета кадра) утилизирует ВСЕ чанки вне нового окна —
   *    гистерезис тут не нужен, игрок не вернётся пешком за 500 м;
   * 2) синхронно строит новое окно ВОКРУГ точки прибытия, чтобы heightfield
   *    существовал раньше, чем Cannon потянет тело вниз.
   */
  teleportTo(position) {
    this._playerX = position.x;
    this._playerZ = position.z;
    this._centerX = Math.floor(position.x / this.chunkSize);
    this._centerZ = Math.floor(position.z / this.chunkSize);

    // Немедленная чистка: всё, что дальше окна, умирает в этом же кадре.
    this._removeQueue.length = 0;
    for (const [key, chunk] of this.chunks) {
      const distance = Math.max(Math.abs(chunk.cx - this._centerX), Math.abs(chunk.cz - this._centerZ));
      if (distance > this.radius) {
        chunk.dispose();
        this.chunks.delete(key);
      }
    }

    // Синхронная застройка нового окна (тот же путь, что и при старте игры).
    this.buildInitial(position);
  }

  /**
   * Игрок съел гриб: точка света исчезает из пула НАВСЕГДА.
   * Ключ позиции попадает в _eatenGlowKeys, поэтому даже после выгрузки и
   * детерминированной регенерации чанка этот гриб больше не светится и не
   * подбирается. Затем пул ламп пересобирается — свет не должен висеть
   * над съеденным грибом.
   */
  consumeGlowPoint(glowQuery) {
    const { chunk, index } = glowQuery;
    if (!chunk || index < 0 || index >= chunk.glowPoints.length) return false;
    const glow = chunk.glowPoints[index];
    this._eatenGlowKeys.add(glowPositionKey(glow.x, glow.z));
    chunk.glowPoints.splice(index, 1);
    this._updateLights();
    return true;
  }

  /**
   * Ближайший НЕвскрытый сундук-клетка в радиусе maxDistance. Переиспользуемый
   * результат (не хранить между кадрами). Вызывается каждый кадр из main.js.
   */
  findNearestChest(x, z, maxDistance) {
    const query = this._chestQuery;
    query.chunk = null;
    query.index = -1;
    query.distance = Infinity;
    const maxDistanceSq = maxDistance * maxDistance;

    for (const chunk of this.chunks.values()) {
      const centerDx = chunk.cx * this.chunkSize + this.chunkSize * 0.5 - x;
      const centerDz = chunk.cz * this.chunkSize + this.chunkSize * 0.5 - z;
      const cullRadius = this.chunkSize * 0.71 + maxDistance;
      if (centerDx * centerDx + centerDz * centerDz > cullRadius * cullRadius) continue;

      for (let i = 0; i < chunk.chestSpawns.length; i += 1) {
        const chest = chunk.chestSpawns[i];
        if (chest.opened) continue;
        const dx = chest.x - x;
        const dz = chest.z - z;
        const distanceSq = dx * dx + dz * dz;
        if (distanceSq <= maxDistanceSq && distanceSq < query.distance) {
          query.chunk = chunk;
          query.index = i;
          query.x = chest.x;
          query.y = chest.y;
          query.z = chest.z;
          query.distance = distanceSq;
        }
      }
    }

    if (query.chunk === null) return null;
    query.distance = Math.sqrt(query.distance);
    return query;
  }

  /**
   * Вскрытие клетки: перманентная пометка + визуальный слом. Плату кровью и
   * выдачу лута ведёт main.js — менеджер отвечает только за мир.
   */
  openChest(chestQuery) {
    const { chunk, index } = chestQuery;
    if (!chunk || index < 0 || index >= chunk.chestSpawns.length) return false;
    const chest = chunk.chestSpawns[index];
    if (chest.opened) return false;
    this._openedChestKeys.add(glowPositionKey(chest.x, chest.z));
    chunk.breakChest(index);
    return true;
  }

  /** При регенерации чанка ранее вскрытые клетки сразу строятся сломанными. */
  _filterOpenedChests(chunk) {
    if (this._openedChestKeys.size === 0) return;
    for (let i = 0; i < chunk.chestSpawns.length; i += 1) {
      const chest = chunk.chestSpawns[i];
      if (!chest.opened && this._openedChestKeys.has(glowPositionKey(chest.x, chest.z))) {
        chunk.breakChest(i);
      }
    }
  }

  /** Вычищает из свежепостроенного чанка glow-точки, съеденные ранее. */
  _filterEatenGlow(chunk) {
    if (this._eatenGlowKeys.size === 0 || chunk.glowPoints.length === 0) return;
    for (let i = chunk.glowPoints.length - 1; i >= 0; i -= 1) {
      const glow = chunk.glowPoints[i];
      if (this._eatenGlowKeys.has(glowPositionKey(glow.x, glow.z))) {
        chunk.glowPoints.splice(i, 1);
      }
    }
  }

  /**
   * Синхронная постройка стартового окна ВОКРУГ точки спавна. Вызывается один
   * раз до первого кадра: игрок не должен провалиться сквозь ещё не созданный
   * heightfield. 25 чанков строятся за десятки миллисекунд — на загрузочном
   * экране это незаметно.
   */
  /**
   * RPG-ОПТИМИЗАЦИЯ (LOD): дальние чанки окна строятся в detail='low':
   * разреженная косметика (шипы/осколки/трава), но ПОЛНОЕ геймплейное
   * содержимое. Край окна всё равно тонет в тумане за 150 м — так билд
   * угловых чанков становится на треть дешевле.
   */
  _detailFor(key) {
    const dx = unpackX(key) * this.chunkSize + this.chunkSize * 0.5 - this._playerX;
    const dz = unpackZ(key) * this.chunkSize + this.chunkSize * 0.5 - this._playerZ;
    return (dx * dx + dz * dz) > (this.chunkSize * 2.05) ** 2 ? 'low' : 'full';
  }

  buildInitial(position) {
    this._centerX = Math.floor(position.x / this.chunkSize);
    this._centerZ = Math.floor(position.z / this.chunkSize);
    this._playerX = position.x;
    this._playerZ = position.z;
    this._replan();
    while (this._pendingCursor < this._pending.length) {
      const key = this._pending[this._pendingCursor];
      this._pendingCursor += 1;
      if (!this.chunks.has(key)) {
        const chunk = new Chunk(this.engine, this.shared, this.sampler, unpackX(key), unpackZ(key), this._detailFor(key));
        this._filterEatenGlow(chunk);
        this._filterOpenedChests(chunk);
        this.chunks.set(key, chunk);
        this._applyDetailLod(chunk); // п.5: стартовое кольцо тоже без дальней мелочи
      }
    }
    this._updateLights();
  }

  /**
   * Вызывается КАЖДЫЙ кадр из главного цикла: chunkManager.update(player.body.position).
   * Горячий путь без аллокаций: floor + сравнение; вся тяжёлая работа
   * запускается только при пересечении границы клетки.
   */
  update(playerPosition) {
    this._playerX = playerPosition.x;
    this._playerZ = playerPosition.z;

    const cx = Math.floor(playerPosition.x / this.chunkSize);
    const cz = Math.floor(playerPosition.z / this.chunkSize);
    if (cx !== this._centerX || cz !== this._centerZ) {
      this._centerX = cx;
      this._centerZ = cz;
      this._replan();
      // П.5: пересчёт чанкового LOD одним проходом (только на границе клетки).
      for (const chunk of this.chunks.values()) this._applyDetailLod(chunk);
    }

    this._processBuildQueue();
    this._processRemoveQueue();
  }

  /**
   * ШАГ 4 (часть): синхронизация ядовитого тумана с дальностью прорисовки.
   *
   * FogExp2 в three.js: остаток сцены сквозь туман = exp(-(density * depth)^2).
   * Требуем, чтобы на дистанции camera.far просвечивало не больше epsilon:
   *     exp(-(density * far)^2) <= epsilon
   *  => density >= sqrt(ln(1 / epsilon)) / far.
   *
   * А far зажимаем гарантированной дистанцией загруженной земли. Худший случай
   * (игрок только что пересёк границу клетки, новый ряд ещё в очереди) даёт
   * (radius - 0.5) * chunkSize гарантированных метров — очередь при этом строит
   * ближние чанки первыми и закрывает ряд за пару кадров.
   */
  configureAtmosphere(scene, camera, { epsilon = 0.012 } = {}) {
    const guaranteedDistance = (this.radius - 0.5) * this.chunkSize;
    if (camera.far > guaranteedDistance) {
      camera.far = guaranteedDistance;
      camera.updateProjectionMatrix();
    }

    const minDensity = Math.sqrt(Math.log(1 / epsilon)) / camera.far;
    if (scene.fog && scene.fog.isFogExp2) {
      // Никогда не разрежаем авторский туман — только догущаем при необходимости.
      scene.fog.density = Math.max(scene.fog.density, minDensity);
    } else {
      scene.fog = new THREE.FogExp2(0x2a1545, minDensity); // глубокий индиго (см. Engine.js)
    }

    // В открытом мире фон = «небо». Если его цвет отличается от цвета тумана,
    // на горизонте появится чёткая граница и весь трюк рассыплется.
    if (scene.background && scene.background.isColor) {
      scene.background.copy(scene.fog.color);
    } else {
      scene.background = scene.fog.color.clone();
    }

    return { viewDistance: camera.far, fogDensity: scene.fog.density };
  }

  /** Полная остановка системы: все чанки, общие ассеты, пул света. */
  dispose() {
    this.engine.terrainQuery = null;
    for (const chunk of this.chunks.values()) chunk.dispose();
    this.chunks.clear();
    this._pending.length = 0;
    this._pendingCursor = 0;
    this._removeQueue.length = 0;

    for (const light of this._lightPool) this.engine.scene.remove(light);
    this._lightPool.length = 0;

    const { geometries, materials, textures, props } = this.shared;
    for (const key in geometries) geometries[key].dispose();
    disposePropLibrary(props);
    for (const key in materials) materials[key].dispose();
    for (const key in textures) textures[key].dispose();
  }

  // ---------------------------------------------------------------------------
  // ВНУТРЕННЯЯ КУХНЯ
  // ---------------------------------------------------------------------------

  /**
   * Клетка входит в остров? Мир — квадрат [-R..+R] по обеим осям (81x81 чанк
   * при R=40, ~5.2x5.2 км). Всё снаружи — бездна без геометрии и физики.
   */
  isCellInsideWorld(cx, cz) {
    return (
      Math.abs(cx) <= this.worldRadiusInChunks &&
      Math.abs(cz) <= this.worldRadiusInChunks
    );
  }

  /**
   * Перепланирование при пересечении границы клетки (редкое событие):
   * - собрать недостающие чанки окна в очередь, ближние — первыми;
   * - клетки ЗА КРАЕМ МИРА в очередь не попадают вовсе — там пустота;
   * - пометить на удаление всё, что дальше radius + 1 (гистерезис в одну
   *   клетку: чанк не мигает create/dispose, если игрок танцует на границе).
   */
  _replan() {
    this._pending.length = 0;
    this._pendingCursor = 0;

    for (let dz = -this.radius; dz <= this.radius; dz += 1) {
      for (let dx = -this.radius; dx <= this.radius; dx += 1) {
        const targetCx = this._centerX + dx;
        const targetCz = this._centerZ + dz;
        // ГРАНИЦА МИРА: клетки за краем острова не генерируются никогда.
        if (!this.isCellInsideWorld(targetCx, targetCz)) continue;
        const key = packKey(targetCx, targetCz);
        if (!this.chunks.has(key)) this._pending.push(key);
      }
    }

    // Сортировка по расстоянию клетки до игрока: дыры прямо по курсу
    // закрываются раньше дальних углов окна.
    for (let i = 0; i < this._pending.length; i += 1) {
      const key = this._pending[i];
      const dx = unpackX(key) * this.chunkSize + this.chunkSize * 0.5 - this._playerX;
      const dz = unpackZ(key) * this.chunkSize + this.chunkSize * 0.5 - this._playerZ;
      // Приклеиваем метрику прямо к number нельзя — используем параллельную
      // схему: временно оборачиваем в объекты только при перепланировании.
      this._pending[i] = { key, _d2: dx * dx + dz * dz };
    }
    this._pending.sort(byDistanceField);
    for (let i = 0; i < this._pending.length; i += 1) {
      this._pending[i] = this._pending[i].key;
    }

    for (const [key, chunk] of this.chunks) {
      const distance = Math.max(Math.abs(chunk.cx - this._centerX), Math.abs(chunk.cz - this._centerZ));
      if (distance > this.radius + 1) this._removeQueue.push(key);
    }
  }

  /** Достройка чанков в пределах бюджета кадра; минимум один за вызов. */
  _processBuildQueue() {
    if (this._pendingCursor >= this._pending.length) return;

    const start = performance.now();
    let builtAny = false;
    while (this._pendingCursor < this._pending.length) {
      if (builtAny && performance.now() - start > this.buildBudgetMs) break;
      const key = this._pending[this._pendingCursor];
      this._pendingCursor += 1;
      if (this.chunks.has(key)) continue;
      const chunk = new Chunk(this.engine, this.shared, this.sampler, unpackX(key), unpackZ(key), this._detailFor(key));
      this._filterEatenGlow(chunk);
      this._filterOpenedChests(chunk);
      this.chunks.set(key, chunk);
      this._applyDetailLod(chunk); // п.5: дальний чанк сразу без мелкой склалки
      builtAny = true;
    }

    if (this._pendingCursor >= this._pending.length) {
      this._pending.length = 0;
      this._pendingCursor = 0;
    }
    if (builtAny) this._updateLights();
  }

  // ------------------------------------------------------------------
  // П.5: ЧАНКОВЫЙ LOD МЕЛОЧИ. Дальнее кольцо чанков прячет мелкие
  // InstancedMesh'ы (тростинки, споры, шестерни, осколки): до 6 видов ×
  // ~9 дальних чанков лишних draw call'ов уходит в ноль вообще, а за
  // FogExp2 на той дистанции этой склалки и не рассмотреть.
  _detailLodRadius() {
    return Math.max(1, this.radius - 1);
  }

  _applyDetailLod(chunk) {
    if (!chunk || chunk.disposed) return;
    const d = Math.max(Math.abs(chunk.cx - this._centerX), Math.abs(chunk.cz - this._centerZ));
    chunk.setDetailsVisible(d <= this._detailLodRadius());
  }

  /** Утилизация отставших чанков, размазанная по кадрам. */
  _processRemoveQueue() {
    let disposals = this.disposesPerFrame;
    while (disposals > 0 && this._removeQueue.length > 0) {
      const key = this._removeQueue.pop();
      const chunk = this.chunks.get(key);
      if (chunk) {
        // Страховка: чанк мог снова попасть в окно, пока ждал в очереди.
        const distance = Math.max(Math.abs(chunk.cx - this._centerX), Math.abs(chunk.cz - this._centerZ));
        if (distance > this.radius) {
          chunk.dispose();
          this.chunks.delete(key);
          disposals -= 1;
        }
      }
    }
  }

  /** Переезд пула ламп к ближайшим мега-грибам. Только при replan/достройке. */
  _updateLights() {
    const scratch = this._glowScratch;
    scratch.length = 0;
    for (const chunk of this.chunks.values()) {
      for (let i = 0; i < chunk.glowPoints.length; i += 1) {
        const glow = chunk.glowPoints[i];
        const dx = glow.x - this._playerX;
        const dz = glow.z - this._playerZ;
        glow._d2 = dx * dx + dz * dz;
        scratch.push(glow);
      }
    }
    scratch.sort(byDistanceField);

    for (let i = 0; i < this._lightPool.length; i += 1) {
      const light = this._lightPool[i];
      if (i < scratch.length) {
        light.position.set(scratch[i].x, scratch[i].y, scratch[i].z);
        light.color.setHex(scratch[i].color);
        light.intensity = 14;
      } else {
        light.intensity = 0; // лампа «спит», но остаётся в сцене — без рекомпиляций
      }
    }
    scratch.length = 0;
  }

  /**
   * Общие ассеты всех чанков. Живут в менеджере, а не в чанке: 25 чанков
   * делят 4 материала, 4 базовые геометрии и 2 текстуры => streaming не
   * дёргает ни компиляцию шейдеров, ни загрузку текстур.
   */
  _createSharedAssets(worldSeed, chunkSize, segments) {
    // Материалы/текстуры — src/world/materials.js; модели пропсов —
    // src/world/props.js (вертексные цвета, варианты, слои свечения).
    const { textures, materials } = createWorldMaterials(this.engine, { worldSeed, chunkSize });
    const props = createPropLibrary(materials);

    // Карта-мост: увеличена до 3.2 x 5.0 (was 2.5 x 4.0) — посадочная площадка,
    // на которую реально попасть с прыжка даже при PSX-дрожи камеры.
    const cardGeometry = new THREE.BoxGeometry(3.2, 0.12, 5.0);

    return {
      worldSeed,
      chunkSize,
      segments,
      textures,
      materials,
      geometries: { card: cardGeometry },
      // Модели пропсов: { mushroom: [вариант: [слой {geometry, material}]] ... }.
      // Ими владеет менеджер — dispose() чанка их не трогает.
      props,
    };
  }
}
