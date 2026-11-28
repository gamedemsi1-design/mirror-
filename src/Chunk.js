// FILE: src/Chunk.js
// ШАГ 2. Один квадрат мира 64x64 м: low-poly ландшафт + CANNON.Heightfield +
// InstancedMesh-декорации (каменные шипы, гигантские грибы, костяные осколки).
//
// RPG-РАСШИРЕНИЕ:
// - 6 биомов: к трём классическим добавлены Кристальная Пустошь (кристаллы,
//   которые срывают кристаллическую пыль), Болото Забытых Снов (светящиеся
//   споры = Слёзы) и Пепельная Пустошь (руины, пепельные узлы);
// - узлы сбора ресурсов: glow-точки kind 'crystal' | 'spore' | 'gear' | 'ashNode'
//   с полями res/amount — main.js собирает их клавишей [E];
// - LOD: дальние чанки строятся с detail='low' (разреженная косметика),
//   но сохраняющий ВСЁ геймплейное содержимое (сундуки, зеркала, спавны,
//   узлы сбора, дома) — иначе контент терялся бы в краях окна стриминга.
//
// Принципы:
// - Chunk НЕ владеет материалами и базовыми геометриями декораций: они общие
//   для всех чанков и живут в ChunkManager.shared. dispose() чанка освобождает
//   ТОЛЬКО уникальные ресурсы (геометрию рельефа, инстанс-буферы, физ. тела).
// - Все высоты берутся из ОДНОГО массива семплов TerrainSampler'а — и для
//   визуальной сетки, и для Heightfield. Поэтому физика совпадает с картинкой,
//   а соседние чанки сшиваются без щелей (граничные вершины идентичны).
// - Расстановка декораций детерминирована: сид чанка = hash(cx, cz, worldSeed).
//   Выгруженный и заново построенный чанк выглядит ТОЧНО так же.

import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { CollisionGroups } from './Engine.js';
import { makeSeededRandom } from './Noise.js';

// Переиспользуемые временные объекты уровня модуля: сборка сотен инстансов
// не создаёт ни одного промежуточного Vector3/Matrix4 в куче.
const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _quaternion = new THREE.Quaternion();
const _euler = new THREE.Euler();
const _scale = new THREE.Vector3();
const X_AXIS = new CANNON.Vec3(1, 0, 0);

// ШАГ 3 (ТОТАЛЬНАЯ КОЛЛИЗИЯ): лимиты MAX_DECOR_BODIES / MAX_CARD_BODIES
// УДАЛЕНЫ — каждый гриб, шип, осколок и карта осязаемы.
//
// АРХИТЕКТУРНОЕ РЕШЕНИЕ: все статические шейпы декораций чанка живут в ОДНОМ
// CANNON.Body (compound из десятков Cylinder/Box с offset+orientation), а не
// в сотне отдельных тел. Замер: 1468 отдельных тел давали до 17 мс/шаг —
// collisionMatrix в cannon-es это массив O(n^2) (миллион ячеек), плюс SAP
// сортирует всех. С мегателом на чанк в мире ~55 тел: матрица схлопывается,
// broadphase дешёв, а narrowphase платит за шейпы ТОЛЬКО когда игрок реально
// рядом с чанком. Честность коллизий та же, цена — на порядок ниже.
const Y_AXIS = new CANNON.Vec3(0, 1, 0);
const Y_AXIS_CANNON = Y_AXIS; // псевдоним для читаемости в биомных блоках
const _shapeOffset = new CANNON.Vec3();
const _shapeOrientation = new CANNON.Quaternion();
const _crownPosition = new THREE.Vector3(); // вершины крон деревьев

/** Плавная ступень 0..1 с зажимом краёв (для смешения биомов). */
function smoothstep01(t) {
  const clamped = t < 0 ? 0 : (t > 1 ? 1 : t);
  return clamped * clamped * (3 - 2 * clamped);
}

/** Детерминированный сид чанка из его целочисленных координат. */
function hashChunk(cx, cz, worldSeed) {
  let h = worldSeed ^ Math.imul(cx, 0x27d4eb2d) ^ Math.imul(cz, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

// П.5: какие InstancedMesh считаются «мелочью» для чанкового LOD (по имени
// коммита в _generateProps). Крупные остаются всегда — их съедает туман.
export const DETAIL_PROP_NAMES = new Set([
  'Dream reeds', 'Spore lights', 'Bone shards', 'Buried gears',
  'Rusted pipes', 'Stone spikes',
]);


export class Chunk {
  /**
   * @param {Engine} engine     — доступ к scene / physicsWorld / addStaticBox.
   * @param {object} shared     — общие ассеты и константы из ChunkManager.
   * @param {TerrainSampler} sampler — единый источник высот.
   * @param {number} cx, cz     — целочисленные координаты клетки сетки.
   * @param {string} detail     — 'full' | 'low' (LOD дальних чанков окна).
   */
  constructor(engine, shared, sampler, cx, cz, detail = 'full') {
    this.engine = engine;
    this.shared = shared;
    this.cx = cx;
    this.cz = cz;
    this.detail = detail;

    this.group = new THREE.Group();
    this.group.name = `Chunk ${cx}:${cz}`;

    this.bodies = [];            // все CANNON.Body чанка (heightfield + мегатело декораций + зеркала)
    this._decorBody = null;      // ленивое compound-тело ВСЕХ декораций чанка
    this.instancedMeshes = [];   // InstancedMesh'ы (их инстанс-буферы уникальны)
    this.terrainGeometry = null; // единственная уникальная геометрия чанка
    this.glowPoints = [];        // точки интереса: грибы, зеркала, очаги, узлы сбора
    // БАТУТЫ (нават «Batутные грибы»): средние/большие грибы получают упругую
    // шляпку — { x, z, topY, radius, power, color }. Физикой не является
    // телом Cannon: шляпка «резиновая», отскок считает Player (findBouncePad).
    this.bouncePads = [];

    // МОСТЫ ИЗ КАРТ: ссылка на InstancedMesh и данные для анимации левитации.
    // World.update() каждый кадр пересобирает матрицы через animateCards().
    this.cardMesh = null;
    this.cardData = [];

    // НАСЕЛЕНИЕ: точки спавна, которые читает main.js (updateWorldNPCs).
    this.enemySpawns = [];    // патрули Красного Двора, ~15% чанков
    this.merchantSpawns = []; // Гильдия Шляпников, ~1 на 15 чанков
    this.chestSpawns = [];    // СПРИНТ 3: сундуки-клетки
    // БАГ-ФИКС №16: посты Картового Стража — на плитах карточных мостов
    // над бездной (редко, максимум один на чанк).
    this.cardGuardSpawns = [];

    this.random = makeSeededRandom(hashChunk(cx, cz, shared.worldSeed));

    this._buildTerrain(sampler);
    this._buildDecorations(sampler);

    this.engine.scene.add(this.group);
  }

  
// ---------------------------------------------------------------------------
  // ЛАНДШАФТ: визуальная сетка + Heightfield из одного массива высот
  // ---------------------------------------------------------------------------

  _buildTerrain(sampler) {
    const size = this.shared.chunkSize;
    const segments = this.shared.segments;
    const pointsPerSide = segments + 1;
    const elementSize = size / segments;
    const minX = this.cx * size;
    const minZ = this.cz * size;

    const heights = new Float32Array(pointsPerSide * pointsPerSide);
    for (let iz = 0; iz < pointsPerSide; iz += 1) {
      for (let ix = 0; ix < pointsPerSide; ix += 1) {
        heights[iz * pointsPerSide + ix] = sampler.getHeight(minX + ix * elementSize, minZ + iz * elementSize);
      }
    }

    const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
    geometry.rotateX(-Math.PI / 2);

    const positionAttribute = geometry.attributes.position;
    const colors = new Float32Array(positionAttribute.count * 3);
    const half = size / 2;

    for (let v = 0; v < positionAttribute.count; v += 1) {
      const ix = Math.round((positionAttribute.getX(v) + half) / elementSize);
      const iz = Math.round((positionAttribute.getZ(v) + half) / elementSize);
      const height = heights[iz * pointsPerSide + ix];
      positionAttribute.setY(v, height);

      const worldX = minX + ix * elementSize;
      const worldZ = minZ + iz * elementSize;
      const pale = ((Math.floor(worldX / 4) + Math.floor(worldZ / 4)) & 1) === 0;
      const rot = 0.55 + 0.45 * sampler.field01(worldX, worldZ, 0.05, 777.7);
      const swamp = Math.min(Math.max(1.0 - height / 3.0, 0.0), 1.0);

      // --- ПАЛИТРА «ГРИБНЫЕ ПУСТОШИ» (базовая) ---
      let r = (pale ? 0.60 : 0.26) * rot;
      let g = (pale ? 0.56 : 0.22) * rot;
      let b = (pale ? 0.63 : 0.36) * rot;
      r *= 1.0 - swamp * 0.45;
      g *= 1.0 - swamp * 0.30;
      b *= 1.0 - swamp * 0.15;

      // --- СПРИНТ 3: ПЛАВНОЕ СМЕШЕНИЕ КЛАССИЧЕСКИХ БИОМОВ ---
      const biome = sampler.getBiome(worldX, worldZ);
      const forestR = (pale ? 0.40 : 0.30) * rot;
      const forestG = (pale ? 0.10 : 0.06) * rot;
      const forestB = (pale ? 0.12 : 0.09) * rot;
      const clockR = (pale ? 0.46 : 0.30) * rot;
      const clockG = (pale ? 0.34 : 0.21) * rot;
      const clockB = (pale ? 0.20 : 0.13) * rot;

      const toForest = smoothstep01((biome - 0.30) / 0.10);
      const toClock = smoothstep01((biome - 0.60) / 0.10);
      r = r + (forestR - r) * toForest;
      g = g + (forestG - g) * toForest;
      b = b + (forestB - b) * toForest;
      r = r + (clockR - r) * toClock;
      g = g + (clockG - g) * toClock;
      b = b + (clockB - b) * toClock;

      // --- RPG: ВТОРАЯ БИОМНАЯ ОСЬ (Кристалл / Болото / Пепел) ---
      // Плавный переход из классической палитры в новую по band B.
      const bandB = sampler.getBiomeBand(worldX, worldZ);
      const toNew = smoothstep01((bandB - 0.47) / 0.10);
      if (toNew > 0) {
        // Кристальная Пустошь: ледяная бирюза, шахматка ледяная.
        const crystalR = (pale ? 0.62 : 0.42) * rot;
        const crystalG = (pale ? 0.78 : 0.60) * rot;
        const crystalB = (pale ? 0.92 : 0.85) * rot;
        // Болото Забытых Снов: тёмная тина с бутылочным отливом.
        const swampR2 = (pale ? 0.14 : 0.08) * rot;
        const swampG2 = (pale ? 0.24 : 0.15) * rot;
        const swampB2 = (pale ? 0.12 : 0.09) * rot;
        // Пепельная Пустошь: чернёный гуниц, угли в прожилках.
        const ashR2 = (pale ? 0.24 : 0.12) * rot;
        const ashG2 = (pale ? 0.21 : 0.11) * rot;
        const ashB2 = (pale ? 0.22 : 0.12) * rot;

        let nr = crystalR;
        let ng = crystalG;
        let nb = crystalB;
        nr = nr + (swampR2 - nr) * toForest;
        ng = ng + (swampG2 - ng) * toForest;
        nb = nb + (swampB2 - nb) * toForest;
        nr = nr + (ashR2 - nr) * toClock;
        ng = ng + (ashG2 - ng) * toClock;
        nb = nb + (ashB2 - nb) * toClock;

        r += (nr - r) * toNew;
        g += (ng - g) * toNew;
        b += (nb - b) * toNew;
      }

      // РАСКОЛОТЫЙ МИР: стены и дно бездны гасим в чёрно-фиолетовый.
      if (height < -5.0) {
        const abyss = Math.min((-height - 5.0) / 5.0, 1.0);
        r = r * (1.0 - abyss) + 0.016 * abyss;
        g = g * (1.0 - abyss) + 0.008 * abyss;
        b = b * (1.0 - abyss) + 0.028 * abyss;
      }

      const offset = v * 3;
      colors[offset] = r;
      colors[offset + 1] = g;
      colors[offset + 2] = b;
    }

    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    positionAttribute.needsUpdate = true;
    geometry.computeVertexNormals();

    const terrain = new THREE.Mesh(geometry, this.shared.materials.ground);
    terrain.name = 'Terrain';
    terrain.position.set(minX + half, 0, minZ + half);
    this.group.add(terrain);
    this.terrainGeometry = geometry;

    // Физика: CANNON.Heightfield из ТОГО ЖЕ массива высот (см. знаменитый
    // комментарий про поворот -90° по X и инверсию оси j — не трогать!).
    const matrix = [];
    for (let i = 0; i < pointsPerSide; i += 1) {
      const column = new Array(pointsPerSide);
      for (let j = 0; j < pointsPerSide; j += 1) {
        column[j] = heights[(pointsPerSide - 1 - j) * pointsPerSide + i];
      }
      matrix.push(column);
    }

    const heightfieldShape = new CANNON.Heightfield(matrix, { elementSize });
    const heightfieldBody = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.STATIC,
      material: this.engine.physicsMaterials?.stone,
      collisionFilterGroup: CollisionGroups.WORLD,
      collisionFilterMask: CollisionGroups.PLAYER | CollisionGroups.ENEMY | CollisionGroups.PROJECTILE,
    });
    heightfieldBody.addShape(heightfieldShape);
    heightfieldBody.quaternion.setFromAxisAngle(X_AXIS, -Math.PI / 2);
    heightfieldBody.position.set(minX, 0, minZ + size);
    this.engine.physicsWorld.addBody(heightfieldBody);
    this.bodies.push(heightfieldBody);
  }

  // ---------------------------------------------------------------------------
  // ДЕКОРАЦИИ: сотни объектов за 3-4 draw call'а + новые биомы (RPG)
  // ---------------------------------------------------------------------------

  _buildDecorations(sampler) {
    const size = this.shared.chunkSize;
    const minX = this.cx * size;
    const minZ = this.cz * size;
    const lowDetail = this.detail === 'low';

    // Кандидаты — джиттер-сетка 13x13 (~5 м шаг): дёшево, без кластеров-«кучек»
    // чистого random'а и детерминированно от сида чанка.
    const grid = 13;
    const step = size / grid;
    const capacity = grid * grid;

    const spikes = new THREE.InstancedMesh(this.shared.geometries.spike, this.shared.materials.spike, capacity);
    const stems = new THREE.InstancedMesh(this.shared.geometries.stem, this.shared.materials.stem, capacity);
    const caps = new THREE.InstancedMesh(this.shared.geometries.cap, this.shared.materials.cap, capacity);
    const shards = new THREE.InstancedMesh(this.shared.geometries.shard, this.shared.materials.shard, capacity);
    // МОСТЫ ИЗ КАРТ: запас удвоен — теперь концы мостов получают ПОДМОСТКИ:
    // веер из 2-4 карточных ступеней от первой карты моста к суше
    // (пожелание п.2 — «как забираться на мост?»).
    const cards = new THREE.InstancedMesh(this.shared.geometries.card, this.shared.materials.card, capacity * 2);
    const trunks = new THREE.InstancedMesh(this.shared.geometries.treeTrunk, this.shared.materials.treeTrunk, capacity);
    const crowns = new THREE.InstancedMesh(this.shared.geometries.treeCrown, this.shared.materials.treeCrown, capacity * 3);
    const gears = new THREE.InstancedMesh(this.shared.geometries.gear, this.shared.materials.gear, capacity);
    const pipes = new THREE.InstancedMesh(this.shared.geometries.pipe, this.shared.materials.pipe, capacity);
    // RPG: новые биомные фамильи декораций.
    const crystals = new THREE.InstancedMesh(this.shared.geometries.crystal, this.shared.materials.crystal, capacity);
    const reeds = new THREE.InstancedMesh(this.shared.geometries.spike, this.shared.materials.reed, capacity);
    const spores = new THREE.InstancedMesh(this.shared.geometries.spore, this.shared.materials.sporeGlow, capacity);
    const ruins = new THREE.InstancedMesh(this.shared.geometries.unitBox, this.shared.materials.ruin, capacity * 2);
    let spikeCount = 0;
    let mushroomCount = 0;
    let shardCount = 0;
    let cardCount = 0;
    let trunkCount = 0;
    let crownCount = 0;
    let gearCount = 0;
    let pipeCount = 0;
    let crystalCount = 0;
    let reedCount = 0;
    let sporeCount = 0;
    let ruinCount = 0;

    // Решения «что живёт в этом чанке» — до цикла, чтобы порядок вызовов
    // random() был стабилен (мир детерминирован от сида).
    let wantsMirror = this.random() < 0.12;
    let wantsEnemy = this.random() < 0.15;
    let wantsMerchant = this.random() < 1 / 15;
    let wantsHouse = this.random() < 0.1;
    let chestBudget = this.random() < 0.22 ? 1 : 0;
    // RPG: новые «хочу»-броски — в порядке ПОСЛЕ классических: старые
    // детерминированные последовательности старых чанков не drifting'уют.
    let wantsGearNode = this.random() < 0.35;
    let wantsRuin = this.random() < 0.30;

    for (let gz = 0; gz < grid; gz += 1) {
      for (let gx = 0; gx < grid; gx += 1) {
        const jitterX = this.random();
        const jitterZ = this.random();
        const roll = this.random();
        const worldX = minX + (gx + 0.15 + jitterX * 0.7) * step;
        const worldZ = minZ + (gz + 0.15 + jitterZ * 0.7) * step;

        const height = sampler.getHeight(worldX, worldZ);

        // --- НАД БЕЗДНОЙ: карты-мосты только в изополосе шума мостов. ---
        if (height < -5.0) {
          const bridge = sampler.bridgeValue(worldX, worldZ);
          if (bridge > 0.45 && bridge < 0.55 && roll < 0.94) {
            const gradX = sampler.bridgeValue(worldX + 2, worldZ) - sampler.bridgeValue(worldX - 2, worldZ);
            const gradZ = sampler.bridgeValue(worldX, worldZ + 2) - sampler.bridgeValue(worldX, worldZ - 2);
            const yaw = Math.atan2(-gradZ, gradX) + (this.random() - 0.5) * 0.22;
            const cardY = 1.0;
            // БАГ-ФИКС №22: фаза покачки — от МИРОВОЙ позиции ВДОЛЬ изолинии
            // моста (касательная = перпендикуляр градиенту), а не случайная.
            // Соседние плиты получают плавно нарастающую фазу — мост дышит
            // БЕГУЩЕЙ ВОЛНОЙ как единое целое, а соседи больше не раскачива-
            // ются вразнобой и не режут текстуры друг друга (раньше phase был
            // random на каждую карту: амплитудный зазор до 0.28 м < их перехлёст).
            const gradLen = Math.hypot(gradX, gradZ) || 1;
            const wavePhase = ((worldX * -gradZ + worldZ * gradX) / gradLen) * 0.55;

            _position.set(worldX, cardY, worldZ);
            _euler.set(0, yaw, 0);
            _quaternion.setFromEuler(_euler);
            _scale.set(1, 1, 1);
            _matrix.compose(_position, _quaternion, _scale);
            cards.setMatrixAt(cardCount, _matrix);

            _shapeOffset.set(worldX, cardY, worldZ);
            _shapeOrientation.setFromAxisAngle(Y_AXIS, yaw);
            this._getDecorBody().addShape(
              new CANNON.Box(new CANNON.Vec3(1.6, 0.06, 2.5)),
              _shapeOffset,
              _shapeOrientation,
            );

            this.cardData.push({ x: worldX, z: worldZ, yaw, baseY: cardY, phase: wavePhase });
            cardCount += 1;

            // БАГ-ФИКС №16: КАРТОВЫЙ СТРАЖ — редкий часовой на самом мосту.
            // ~4% на плиту, максимум один пост на чанк: длинный мост почти
            // всегда получает своего стражника, одиночные листы — изредка.
            // Точка чуть выше плиты: тело падает на карту, дальше патруль
            // держат узким patrolRadius (см. main.js).
            if (this.cardGuardSpawns.length === 0 && this.random() < 0.04) {
              this.cardGuardSpawns.push({ x: worldX, y: cardY + 0.95, z: worldZ, claimed: false, exhausted: false });
            }

            // ПОДМОСТКИ К БЕРЕГУ (пожелание п.2): если у карты-моста в соседних
            // клетках уже пахнет сушей — от неё к берегу выкладываем веер из
            // карточных ступеней, спускающихся (или поднимающихся) к земле.
            // Так первый шаг на мост перестаёт быть прыжком через пропасть:
            // игрок просто «взбирается по картам» с берегового холма.
            cardCount = this._buildBridgeRamp(
              sampler, worldX, worldZ, cardY, step, cards, cardCount, capacity,
            );
          }
          continue;
        }

        const slopeX = Math.abs(sampler.getHeight(worldX + 1.2, worldZ) - height);
        const slopeZ = Math.abs(sampler.getHeight(worldX, worldZ + 1.2) - height);
        const slope = Math.max(slopeX, slopeZ);

        // --- ВЕЛИКОЕ ЗЕРКАЛО ---
        if (wantsMirror && height > 0.4 && slope < 0.5 && sampler.voidValue(worldX, worldZ) > 0.5) {
          wantsMirror = false;
          this._buildGreatMirror(worldX, height, worldZ);
          continue;
        }

        // --- ПЕРЕКОШЕННЫЙ ДОМ у кромки бездны ---
        if (wantsHouse && height > -1 && sampler.voidValue(worldX, worldZ) < 0.45) {
          wantsHouse = false;
          this._buildCrookedHouse(worldX, Math.max(height, 0.2), worldZ);
          this.glowPoints.push({ kind: 'haven', x: worldX, y: Math.max(height, 0.2) + 3.4, z: worldZ, color: 0xffc46b });
          if (chestBudget > 0) {
            chestBudget -= 1;
            this._buildChestCage(worldX + 2.6, Math.max(height, 0.2), worldZ + 1.8);
          }
          continue;
        }

        // --- ТОЧКИ СПАВНА NPC ---
        if (wantsEnemy && height > 0.3 && slope < 0.8 && sampler.voidValue(worldX, worldZ) > 0.48) {
          wantsEnemy = false;
          this.enemySpawns.push({ x: worldX, y: height + 0.9, z: worldZ, claimed: false, exhausted: false });
          continue;
        }
        if (wantsMerchant && height > 0.3 && slope < 0.5 && sampler.voidValue(worldX, worldZ) > 0.52) {
          wantsMerchant = false;
          this.merchantSpawns.push({ x: worldX, y: height, z: worldZ, claimed: false });
          continue;
        }

        // === ВЕТВЛЕНИЕ ПО 6 БИОМАМ ===
        const biomeId = sampler.getBiomeId(worldX, worldZ);

        // --- КЛАДБИЩЕ ЧАСОВ (id 2): шестерни, трубы, сборные узлы шестерёнок. ---
        if (biomeId === 2) {
          const gearField = sampler.field01(worldX, worldZ, 0.015, -424.2);
          if (gearField > 0.56 && height > 0 && slope < 0.9 && roll < (lowDetail ? 0.24 : 0.4)) {
            const gearScale = 1.4 + ((gearField - 0.56) / 0.44) * 2.4 + this.random();
            const gearYaw = this.random() * Math.PI;
            _position.set(worldX, height + gearScale * 0.28, worldZ);
            _euler.set(0, gearYaw, this.random() * Math.PI * 2);
            _quaternion.setFromEuler(_euler);
            _scale.set(gearScale, gearScale, gearScale);
            _matrix.compose(_position, _quaternion, _scale);
            gears.setMatrixAt(gearCount, _matrix);
            gearCount += 1;
            _shapeOffset.set(worldX, height + gearScale * 0.35, worldZ);
            _shapeOrientation.setFromAxisAngle(Y_AXIS_CANNON, gearYaw);
            this._getDecorBody().addShape(
              new CANNON.Box(new CANNON.Vec3(gearScale * 1.15, gearScale * 0.7, gearScale * 0.18)),
              _shapeOffset,
              _shapeOrientation,
            );
            continue;
          }
          if (roll < (lowDetail ? 0.14 : 0.24) && height > 0 && slope < 0.8) {
            const pipeHeight = 1.4 + this.random() * 3.2;
            _position.set(worldX, height - 0.2, worldZ);
            _euler.set((this.random() - 0.5) * 0.3, 0, (this.random() - 0.5) * 0.3);
            _quaternion.setFromEuler(_euler);
            _scale.set(0.7 + this.random() * 0.8, pipeHeight, 0.7 + this.random() * 0.8);
            _matrix.compose(_position, _quaternion, _scale);
            pipes.setMatrixAt(pipeCount, _matrix);
            pipeCount += 1;
            this._addStaticCylinder(worldX, height - 0.2 + pipeHeight * 0.45, worldZ, 0.34, pipeHeight * 0.9);
          }
          // RPG: СБОРНЫЙ УЗЕЛ — разрозненные шестерёнки (ресурс Шестерни).
          if (wantsGearNode && height > 0.2 && slope < 0.6) {
            wantsGearNode = false;
            const nodeScale = 0.38 + this.random() * 0.2;
            _position.set(worldX, height + 0.16, worldZ);
            _euler.set(Math.PI / 2.2, this.random() * Math.PI, 0);
            _quaternion.setFromEuler(_euler);
            _scale.set(nodeScale, nodeScale, nodeScale);
            _matrix.compose(_position, _quaternion, _scale);
            gears.setMatrixAt(gearCount, _matrix);
            gearCount += 1;
            this.glowPoints.push({
              kind: 'gear', res: 'gears', amount: 2,
              x: worldX, y: height + 0.7, z: worldZ, color: 0xd8a75f,
            });
          }
          continue;
        }

        // --- RPG: КРИСТАЛЬНАЯ ПУСТОШЬ (id 3): кристаллы + сбор кристаллов. ---
        if (biomeId === 3) {
          const crystalField = sampler.field01(worldX, worldZ, 0.019, 817.4);
          if (crystalField > 0.5 && height > 0 && slope < 1.0 && roll < (lowDetail ? 0.3 : 0.46)) {
            // Друза из 1-3 октаэдров; большая (scale > 1.6) = узел сбора.
            const baseScale = 0.7 + ((crystalField - 0.5) / 0.5) * 2.2 + this.random() * 0.7;
            _position.set(worldX, height - 0.25, worldZ);
            _euler.set((this.random() - 0.5) * 0.55, this.random() * Math.PI * 2, (this.random() - 0.5) * 0.55);
            _quaternion.setFromEuler(_euler);
            _scale.set(baseScale * 0.55, baseScale, baseScale * 0.55);
            _matrix.compose(_position, _quaternion, _scale);
            crystals.setMatrixAt(crystalCount, _matrix);
            crystalCount += 1;
            this._addStaticCylinder(worldX, height + baseScale * 0.35, worldZ, 0.4 * baseScale * 0.55, baseScale * 1.3);

            if (baseScale > 1.55 && roll < 0.3) {
              this.glowPoints.push({
                kind: 'crystal', res: 'crystals', amount: 2,
                x: worldX, y: height + baseScale * 0.8, z: worldZ, color: 0x9fd8ff,
              });
            }
            continue;
          }
          // Ледяные блёстки-осколки на пустых клетках (косметика).
          if (roll < (lowDetail ? 0.05 : 0.1) && slope < 1.2) {
            _position.set(worldX, height - 0.04, worldZ);
            _euler.set((this.random() - 0.5) * 1.4, this.random() * Math.PI * 2, (this.random() - 0.5) * 1.4);
            _quaternion.setFromEuler(_euler);
            const shardScale = 0.4 + this.random() * 0.5;
            _scale.set(shardScale, shardScale, shardScale);
            _matrix.compose(_position, _quaternion, _scale);
            crystals.setMatrixAt(crystalCount, _matrix);
            crystalCount += 1;
          }
          continue;
        }

        // --- RPG: БОЛОТО ЗАБЫТЫХ СНОВ (id 4): тростник, споры (Слёзы). ---
        if (biomeId === 4) {
          const reedField = sampler.field01(worldX, worldZ, 0.024, -331.7);
          if (reedField > 0.45 && height > -0.5 && slope < 1.0 && roll < (lowDetail ? 0.34 : 0.5)) {
            // Тростник: тонкие тёмно-зелёные шипы без коллайдеров (проходим).
            const reedHeight = 1.2 + this.random() * 1.6;
            _position.set(worldX, height - 0.15, worldZ);
            _euler.set((this.random() - 0.5) * 0.3, this.random() * Math.PI * 2, (this.random() - 0.5) * 0.3);
            _quaternion.setFromEuler(_euler);
            _scale.set(0.16 + this.random() * 0.12, reedHeight, 0.16 + this.random() * 0.12);
            _matrix.compose(_position, _quaternion, _scale);
            reeds.setMatrixAt(reedCount, _matrix);
            reedCount += 1;
            continue;
          }
          // Светящаяся спора — узел сбора Слёз. Висит над тиной на цоколе-траве.
          if (reedField > 0.6 && height > 0 && slope < 0.7 && roll < (lowDetail ? 0.06 : 0.1)) {
            const sporeY = height + 1.0 + this.random() * 0.6;
            const sporeScale = 0.24 + this.random() * 0.16;
            _position.set(worldX, sporeY, worldZ);
            _euler.set(this.random() * 3, this.random() * 3, 0);
            _quaternion.setFromEuler(_euler);
            _scale.set(sporeScale, sporeScale, sporeScale);
            _matrix.compose(_position, _quaternion, _scale);
            spores.setMatrixAt(sporeCount, _matrix);
            sporeCount += 1;
            this.glowPoints.push({
              kind: 'spore', res: 'tear', amount: 1,
              x: worldX, y: sporeY + 0.3, z: worldZ, color: 0x7dffa0,
            });
            continue;
          }
          continue;
        }

        // --- RPG: ПЕПЕЛЬНАЯ ПУСТОШЬ (id 5): руины + пепельные узлы. ---
        if (biomeId === 5) {
          const ruinField = sampler.field01(worldX, worldZ, 0.017, 1440.9);
          if (wantsRuin && ruinField > 0.58 && height > 0 && slope < 0.8) {
            wantsRuin = false;
            // Мини-руина: 3-5 разбитых блоков по окружности + узел сбора пепла.
            const blocks = 3 + (this.random() < 0.5 ? 2 : 0);
            for (let rb = 0; rb < blocks && ruinCount < capacity * 2; rb += 1) {
              const angle = (rb / blocks) * Math.PI * 2 + this.random() * 0.6;
              const dist = 1.2 + this.random() * 2.2;
              const bx = worldX + Math.cos(angle) * dist;
              const bz = worldZ + Math.sin(angle) * dist;
              const bh = 0.5 + this.random() * 1.8;
              const blockY = sampler.getHeight(bx, bz);
              _position.set(bx, blockY + bh * 0.5 - 0.2, bz);
              _euler.set((this.random() - 0.5) * 0.35, angle, (this.random() - 0.5) * 0.35);
              _quaternion.setFromEuler(_euler);
              _scale.set(0.6 + this.random() * 0.9, bh, 0.6 + this.random() * 0.9);
              _matrix.compose(_position, _quaternion, _scale);
              ruins.setMatrixAt(ruinCount, _matrix);
              ruinCount += 1;
            }
            _shapeOffset.set(worldX, height + 0.7, worldZ);
            this._getDecorBody().addShape(new CANNON.Box(new CANNON.Vec3(1.4, 0.9, 1.4)), _shapeOffset);
            this.glowPoints.push({
              kind: 'ashNode', res: 'ash', amount: 2,
              x: worldX, y: height + 0.9, z: worldZ, color: 0x9a93a8,
            });
            // Лут привязан к руине: у обломков стоит сундук-клетка (не «просто
            // в поле»). roll уже вытянут в этой клетке — порядка random не ломаем.
            if (chestBudget > 0 && roll > 0.8) {
              chestBudget -= 1;
              this._buildChestCage(worldX + 1.9, height, worldZ - 1.4);
            }
            continue;
          }
          // Одиночные обломки: угольные осколки (косметика + редкий коллайдер).
          if (roll < (lowDetail ? 0.06 : 0.11) && slope < 1.2) {
            _position.set(worldX, height - 0.03, worldZ);
            _euler.set((this.random() - 0.5) * 1.1, this.random() * Math.PI * 2, (this.random() - 0.5) * 1.1);
            _quaternion.setFromEuler(_euler);
            const shardScale = 0.6 + this.random() * 1.1;
            _scale.set(shardScale, shardScale * (0.5 + this.random() * 0.8), shardScale);
            _matrix.compose(_position, _quaternion, _scale);
            ruins.setMatrixAt(ruinCount, _matrix);
            ruinCount += 1;
          }
          continue;
        }

        // --- ПЛАЧУЩИЙ ЛЕС (id 1): кривые кровавые деревья и клетки. ---
        if (biomeId === 1) {
          if (chestBudget > 0 && height > 0.3 && slope < 0.6 && roll < 0.1) {
            chestBudget -= 1;
            this._buildChestCage(worldX, height, worldZ);
            continue;
          }
          const forestField = sampler.field01(worldX, worldZ, 0.017, 313.3);
          if (forestField > 0.4 && height > 0 && slope < 0.9 && roll < (lowDetail ? 0.34 : 0.55)) {
            const treeHeight = 5 + ((forestField - 0.4) / 0.6) * 4 + this.random() * 3;
            const girth = 0.85 + this.random() * 0.9;
            _position.set(worldX, height - 0.15, worldZ);
            _euler.set((this.random() - 0.5) * 0.26, this.random() * Math.PI * 2, (this.random() - 0.5) * 0.3);
            _quaternion.setFromEuler(_euler);
            _scale.set(girth, treeHeight, girth);
            _matrix.compose(_position, _quaternion, _scale);
            trunks.setMatrixAt(trunkCount, _matrix);
            trunkCount += 1;

            _position.set(0, 1, 0).applyMatrix4(_matrix);
            const crownTotal = lowDetail ? 2 : 2 + (this.random() < 0.5 ? 1 : 0);
            for (let c = 0; c < crownTotal && crownCount < capacity * 3; c += 1) {
              const crownRadius = (0.75 + this.random() * 0.7) * (treeHeight / 9);
              const crownAngle = this.random() * Math.PI * 2;
              const crownSpread = c === 0 ? 0 : crownRadius * (0.7 + this.random() * 0.5);
              _crownPosition.set(
                _position.x + Math.cos(crownAngle) * crownSpread,
                _position.y - c * crownRadius * 0.35,
                _position.z + Math.sin(crownAngle) * crownSpread,
              );
              _euler.set(this.random() * 2, this.random() * 2, this.random() * 2);
              _quaternion.setFromEuler(_euler);
              _scale.set(crownRadius, crownRadius * (0.8 + this.random() * 0.4), crownRadius);
              _matrix.compose(_crownPosition, _quaternion, _scale);
              crowns.setMatrixAt(crownCount, _matrix);
              crownCount += 1;
            }

            this._addStaticCylinder(worldX, height + treeHeight * 0.45, worldZ, 0.24 * girth + 0.06, treeHeight * 0.9);
            continue;
          }
          // Без дерева — проваливаемся вниз: редкие грибы и кости у корней.
        }

        // Поля плотности: медленные пятна => декорации растут КОЛОНИЯМИ.
        const mushroomField = sampler.field01(worldX, worldZ, 0.021, 512.3);
        const spikeField = sampler.field01(worldX, worldZ, 0.013, -911.1);

        // --- Гигантские грибы (Пустоши — много, Лес — редко). ---
        if (mushroomField > 0.62 && height < 4.5 && slope < 0.85 && roll < (biomeId === 0 ? (lowDetail ? 0.42 : 0.6) : 0.07)) {
          const bigness = (mushroomField - 0.62) / 0.38;
          const scale = 0.55 + bigness * (1.1 + this.random() * 1.6);
          _position.set(worldX, height - 0.06, worldZ);
          _euler.set(0, this.random() * Math.PI * 2, (this.random() - 0.5) * 0.14);
          _quaternion.setFromEuler(_euler);
          _scale.set(scale * (0.85 + this.random() * 0.35), scale, scale * (0.85 + this.random() * 0.35));
          _matrix.compose(_position, _quaternion, _scale);
          stems.setMatrixAt(mushroomCount, _matrix);
          caps.setMatrixAt(mushroomCount, _matrix);
          mushroomCount += 1;

          this._addStaticCylinder(
            worldX,
            height - 0.06 + scale * 0.5,
            worldZ,
            0.30 * scale + 0.06,
            scale,
          );

          // БАТУТ v2 (пожелание): КАЖДЫЙ гриб упругий — от лилипутского
          // поганчика до пятиэтажных великанов; сила подброса растёт с размером
          // (при g=-24 высота отскока ≈ 0.35 м у самых мелких и ~3.5 м у
          // гигантов — маленькие «бум», большие «БУМ»). Верх шляпки: ножка
          // 1*scale + полусфера 0.62 (capGeometry); радиус даёт маленьким
          // шляпкам чуть больше доверия (стать на них реально).
          this.bouncePads.push({
            x: worldX,
            z: worldZ,
            topY: height - 0.06 + scale * 1.56,
            radius: Math.max(0.3, 0.62 * _scale.x),
            power: 3.1 + scale * 3.0,
            color: scale > 1.55 ? 0x9b48c4 : 0x86c95c,
          });

          if (scale > 1.55) {
            this.glowPoints.push({
              kind: 'mushroom',
              x: worldX,
              y: height + scale + 0.5,
              z: worldZ,
              color: this.random() > 0.45 ? 0x9b48c4 : 0x86c95c,
            });
          }
          continue;
        }

        // --- Каменные шипы: только Пустоши. ---
        if (biomeId === 0 && spikeField > 0.55 && roll < (lowDetail ? 0.3 : 0.5)) {
          const tallness = (spikeField - 0.55) / 0.45;
          const spikeHeight = 1.2 + tallness * (2.2 + this.random() * 3.6);
          const widthX = 0.6 + this.random() * 0.9;
          const widthZ = 0.6 + this.random() * 0.9;
          _position.set(worldX, height - 0.25, worldZ);
          _euler.set((this.random() - 0.5) * 0.42, this.random() * Math.PI * 2, (this.random() - 0.5) * 0.42);
          _quaternion.setFromEuler(_euler);
          _scale.set(widthX, spikeHeight, widthZ);
          _matrix.compose(_position, _quaternion, _scale);
          spikes.setMatrixAt(spikeCount, _matrix);
          spikeCount += 1;

          this._addStaticCylinder(
            worldX,
            height - 0.25 + spikeHeight * 0.42,
            worldZ,
            0.45 * ((widthX + widthZ) * 0.5) * 0.8,
            spikeHeight * 0.85,
          );
          continue;
        }

        // --- Костяные осколки: чистая атмосфера, недоступна в LOD-режиме. ---
        if (!lowDetail && roll < 0.11 && slope < 1.2) {
          _position.set(worldX, height - 0.05, worldZ);
          _euler.set((this.random() - 0.5) * 1.2, this.random() * Math.PI * 2, (this.random() - 0.5) * 1.2);
          _quaternion.setFromEuler(_euler);
          const shardScale = 0.5 + this.random() * 0.9;
          _scale.set(shardScale, shardScale, shardScale);
          _matrix.compose(_position, _quaternion, _scale);
          shards.setMatrixAt(shardCount, _matrix);
          shardCount += 1;

          _shapeOffset.set(worldX, height + 0.18 * shardScale, worldZ);
          this._getDecorBody().addShape(
            new CANNON.Box(new CANNON.Vec3(0.12 * shardScale, 0.21 * shardScale, 0.12 * shardScale)),
            _shapeOffset,
          );
        }
      }
    }

    this._commitInstancedMesh(spikes, spikeCount, 'Stone spikes');
    this._commitInstancedMesh(stems, mushroomCount, 'Mushroom stems');
    this._commitInstancedMesh(caps, mushroomCount, 'Mushroom caps');
    this._commitInstancedMesh(shards, shardCount, 'Bone shards');
    this._commitInstancedMesh(trunks, trunkCount, 'Weeping trees');
    this._commitInstancedMesh(crowns, crownCount, 'Blood crowns');
    this._commitInstancedMesh(gears, gearCount, 'Buried gears');
    this._commitInstancedMesh(pipes, pipeCount, 'Rusted pipes');
    this._commitInstancedMesh(crystals, crystalCount, 'Crystal druse');
    this._commitInstancedMesh(reeds, reedCount, 'Dream reeds');
    this._commitInstancedMesh(spores, sporeCount, 'Spore lights');
    this._commitInstancedMesh(ruins, ruinCount, 'Ash ruins');
    this._commitInstancedMesh(cards, cardCount, 'Card bridges');
    if (cardCount > 0) {
      this.cardMesh = cards;
      // Матрицы карт обновляются каждый кадр (левитация) — DynamicDrawUsage
      // подсказывает драйверу класть буфер в перезаписываемую память.
      cards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
  }

  /**
   * СПРИНТ 3, ШАГ 3: Перекошенный Дом у кромки бездны. Коробка + четырёхгранная
   * пирамида-крыша + труба + дверь, все геометрии общие (unitBox/roofCone).
   */
  _buildCrookedHouse(x, groundY, z) {
    const { geometries, materials } = this.shared;
    const house = new THREE.Group();
    house.name = 'Crooked house';

    const body = new THREE.Mesh(geometries.unitBox, materials.houseWall);
    body.scale.set(3.4, 2.6, 3.0);
    body.position.y = 1.3;
    const roof = new THREE.Mesh(geometries.roofCone, materials.houseRoof);
    roof.scale.set(4.4, 2.2, 4.0);
    roof.position.y = 3.7;
    roof.rotation.y = Math.PI / 4;
    const chimney = new THREE.Mesh(geometries.unitBox, materials.houseRoof);
    chimney.scale.set(0.5, 1.5, 0.5);
    chimney.position.set(1.0, 4.1, -0.6);
    const door = new THREE.Mesh(geometries.unitBox, materials.houseRoof);
    door.scale.set(0.9, 1.6, 0.12);
    door.position.set(0, 0.8, 1.52);
    house.add(body, roof, chimney, door);

    const growsDown = this.random() < 0.25;
    const yaw = this.random() * Math.PI * 2;
    const tilt = growsDown
      ? Math.PI * (0.82 + this.random() * 0.3)
      : (this.random() < 0.5 ? 1 : -1) * (0.6 + this.random() * 0.3);
    house.rotation.set(0, yaw, tilt);
    house.position.set(x, groundY + (growsDown ? 1.1 : 0.3), z);
    this.group.add(house);

    _shapeOffset.set(x, groundY + 1.4, z);
    _shapeOrientation.setFromEuler(0, yaw, tilt);
    this._getDecorBody().addShape(
      new CANNON.Box(new CANNON.Vec3(1.7, 1.4, 1.5)),
      _shapeOffset,
      _shapeOrientation,
    );
  }

  /**
   * СПРИНТ 3, ШАГ 4: Сундук-Клетка. Состояние хранится в chestSpawns;
   * main.js вскрывает через ChunkManager.openChest -> breakChest.
   */
  _buildChestCage(x, groundY, z) {
    const { geometries, materials } = this.shared;
    const group = new THREE.Group();
    group.name = 'Chest cage';
    const cage = new THREE.Mesh(geometries.cage, materials.cage);
    const heart = new THREE.Mesh(geometries.cageHeart, materials.cageHeart);
    group.add(cage, heart);
    group.position.set(x, groundY + 0.62, z);
    group.rotation.y = this.random() * Math.PI * 2;
    this.group.add(group);

    _shapeOffset.set(x, groundY + 0.62, z);
    this._getDecorBody().addShape(new CANNON.Box(new CANNON.Vec3(0.64, 0.62, 0.64)), _shapeOffset);

    this.chestSpawns.push({ x, y: groundY + 0.62, z, opened: false, group, cage, heart });
  }

  /**
   * ПОДМОСТКИ (пожелание п.2): веер карточных ступеней от карты-моста к суше.
   * Разведка двух колец соседей (~5 и ~10 м): в ближнем кольце ступени строятся
   * всегда, в дальнем — лишь у половины карт (иначе берег в частоколе карт).
   * Ступень = та же карта в InstancedMesh + бокс-коллайдер в мегателе чанка.
   * Левитация слабее мостовой и с постоянным наклоном «веером» (tiltX/tiltZ).
   * Возвращает обновлённый cardCount; вызовы random() идут ПОСЛЕ основного
   * размещения карты, но внутри void-ветки — суши соседних чанков не касаемся.
   */
  _buildBridgeRamp(sampler, worldX, worldZ, cardY, step, cards, cardCount, capacity) {
    const MAX_CARDS = capacity * 2;
    let dirX = 0; let dirZ = 0; let length = 0; let shoreH = 0; let found = false;
    outer: for (let ring = 1; ring <= 2; ring += 1) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nh = sampler.getHeight(worldX + dx * step * ring, worldZ + dz * step * ring);
        // «Сьюха» — любая земля выше глубокой бездны и ниже скальных клыков.
        if (nh > -3.2 && nh < 4.6) {
          dirX = dx; dirZ = dz; length = step * ring; shoreH = nh; found = true;
          break outer;
        }
      }
    }
    // Длинные переправы (второе кольцо): чтобы не застилать обрыв, — через раз.
    if (found && length > step * 1.5 && this.random() < 0.5) found = false;
    if (!found) return cardCount;

    const shoreY = Math.max(shoreH + 0.3, -0.6);
    const steps = length > step * 1.5 ? 4 : 2;
    for (let k = 1; k <= steps && cardCount < MAX_CARDS - 1; k += 1) {
      const t = k / (steps + 1);
      const sx = worldX + dirX * length * t;
      const sz = worldZ + dirZ * length * t;
      // Спуск к берегу по квадратичной кривой: ступени у моста круче,
      // у земли — почти дорожка. Читается как «посыпанные карты».
      const sy = cardY + (shoreY - cardY) * (t * t);
      const sYaw = Math.atan2(-dirZ, dirX) + (this.random() - 0.5) * 0.34;
      _position.set(sx, sy, sz);
      _euler.set(0, sYaw, 0);
      _quaternion.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _matrix.compose(_position, _quaternion, _scale);
      cards.setMatrixAt(cardCount, _matrix);
      _shapeOffset.set(sx, sy, sz);
      _shapeOrientation.setFromAxisAngle(Y_AXIS, sYaw);
      this._getDecorBody().addShape(
        new CANNON.Box(new CANNON.Vec3(1.6, 0.06, 2.5)),
        _shapeOffset,
        _shapeOrientation,
      );
      this.cardData.push({
        // БАГ-ФИКС №22: подмостки — та же бегущая волна, но вдоль линии спуска.
        x: sx, z: sz, yaw: sYaw, baseY: sy, phase: (sx * dirX + sz * dirZ) * 0.55,
        tiltX: (this.random() - 0.5) * 0.09, tiltZ: (this.random() - 0.5) * 0.12,
      });
      cardCount += 1;
    }
    return cardCount;
  }

  /** Визуальный «слом» вскрытой клетки. Идемпотентен. */
  breakChest(index) {
    const chest = this.chestSpawns[index];
    if (!chest || chest.opened) return;
    chest.opened = true;
    chest.cage.material = this.shared.materials.cageBroken;
    chest.heart.visible = false;
    chest.group.rotation.z = 0.42;
    chest.group.rotation.x = -0.18;
    chest.group.position.y = chest.y - 0.12;
  }

  /**
   * ШАГ 3: единое compound-тело всех декораций чанка (ленивая инициализация).
   */
  _getDecorBody() {
    if (this._decorBody) return this._decorBody;
    this._decorBody = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.STATIC,
      material: this.engine.physicsMaterials?.stone,
      collisionFilterGroup: CollisionGroups.WORLD,
      collisionFilterMask: CollisionGroups.PLAYER | CollisionGroups.ENEMY | CollisionGroups.PROJECTILE,
    });
    this.engine.physicsWorld.addBody(this._decorBody);
    this.bodies.push(this._decorBody);
    return this._decorBody;
  }

  /** ШАГ 3: цилиндр для «стволовых» декораций. */
  _addStaticCylinder(x, y, z, radius, height) {
    _shapeOffset.set(x, y, z);
    this._getDecorBody().addShape(new CANNON.Cylinder(radius, radius, height, 6), _shapeOffset);
  }

  /**
   * ВЕЛИКОЕ ЗЕРКАЛО-ТЕЛЕПОРТ: массивная железная рама, псевдозеркальное
   * стекло и glow-точка kind:'mirror'.
   */
  _buildGreatMirror(x, groundY, z) {
    const { geometries, materials } = this.shared;
    const mirror = new THREE.Group();
    mirror.name = 'Great Mirror';
    const cardinal = this.random() < 0.5;
    mirror.rotation.y = cardinal ? 0 : Math.PI / 2;
    mirror.position.set(x, groundY, z);

    const base = new THREE.Mesh(geometries.mirrorBase, materials.mirrorFrame);
    base.position.y = 0.2;
    const leftPillar = new THREE.Mesh(geometries.mirrorPillar, materials.mirrorFrame);
    leftPillar.position.set(-1.65, 2.6, 0);
    const rightPillar = new THREE.Mesh(geometries.mirrorPillar, materials.mirrorFrame);
    rightPillar.position.set(1.65, 2.6, 0);
    const lintel = new THREE.Mesh(geometries.mirrorLintel, materials.mirrorFrame);
    lintel.position.y = 5.0;
    const glass = new THREE.Mesh(geometries.mirrorGlass, materials.mirror);
    glass.position.y = 2.65;
    mirror.add(base, leftPillar, rightPillar, lintel, glass);
    this.group.add(mirror);

    const size = cardinal ? [4.2, 5.4, 1.2] : [1.2, 5.4, 4.2];
    this.bodies.push(this.engine.addStaticBox([x, groundY + 2.7, z], size));

    this.glowPoints.push({ kind: 'mirror', x, y: groundY + 3.2, z, color: 0x9fb8ff });
  }

  /** Левитация карт-мостов (вызывается из World.update() каждый кадр). */
  animateCards(time) {
    if (!this.cardMesh) return;
    const data = this.cardData;
    for (let i = 0; i < data.length; i += 1) {
      const card = data[i];
      // «Живые» мосты: мягкий вертикальный вдох + лёгкий крен и покачивание
      // по курсу. Медленные частоты, чтобы качка читалась как дрейф, а не дрожь.
      // Ступени-подмостки (tiltX/tiltZ) качаются слабее и дрожат «веером».
      // БАГ-ФИКС №22: амплитуды ужаты ~вдвое — перехлёстные плиты дышат волной
      // в унисон (фазы соседей близки), и карты больше не прорезают друг друга.
      const isRamp = card.tiltX !== undefined;
      _position.set(card.x, card.baseY + Math.sin(time * 0.9 + card.phase) * (isRamp ? 0.04 : 0.085), card.z);
      _euler.set(
        (card.tiltX ?? 0) + Math.sin(time * 0.5 + card.phase * 1.31) * (isRamp ? 0.012 : 0.02),
        card.yaw + Math.sin(time * 0.34 + card.phase) * (isRamp ? 0.008 : 0.014),
        (card.tiltZ ?? 0) + Math.sin(time * 0.6 + card.phase) * (isRamp ? 0.018 : 0.03),
      );
      _quaternion.setFromEuler(_euler);
      _scale.set(1, 1, 1);
      _matrix.compose(_position, _quaternion, _scale);
      this.cardMesh.setMatrixAt(i, _matrix);
    }
    this.cardMesh.instanceMatrix.needsUpdate = true;
  }

  /** Финализация InstancedMesh: усечённый count, bounding sphere для culling'а. */
  _commitInstancedMesh(mesh, count, name) {
    if (count === 0) {
      mesh.dispose();
      return;
    }
    mesh.count = count;
    mesh.name = name;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    // П.5: LOD-ЯРЛЫК. Мелкая склалка перечислена в DETAIL_PROP_NAMES и гаснет
    // на дальних от игрока чанках (ChunkManager.setDetailLod). Крупные
    // пропсы (дома, кроны, карточные мосты) туман скрывает сам.
    mesh.userData.isDetailProp = DETAIL_PROP_NAMES.has(name);
    this.group.add(mesh);
    this.instancedMeshes.push(mesh);
  }

  /**
   * П.5: дальний LOD мелочи. Чанк-гранулярность: гасим целые InstancedMesh'ы
   * за раз — ноль перезаписей инстанс-буферов, просто флаг видимости.
   */
  setDetailsVisible(visible) {
    for (const mesh of this.instancedMeshes) {
      if (mesh.userData.isDetailProp) mesh.visible = visible;
    }
  }

  // ---------------------------------------------------------------------------
  // ОЧИСТКА ПАМЯТИ
  // ---------------------------------------------------------------------------

  dispose() {
    this.engine.scene.remove(this.group);

    if (this.terrainGeometry) {
      this.terrainGeometry.dispose();
      this.terrainGeometry = null;
    }

    for (let i = 0; i < this.instancedMeshes.length; i += 1) {
      this.instancedMeshes[i].dispose();
    }
    this.instancedMeshes.length = 0;

    for (let i = 0; i < this.bodies.length; i += 1) {
      this.engine.physicsWorld.removeBody(this.bodies[i]);
    }
    this.bodies.length = 0;

    this.glowPoints.length = 0;
    this.bouncePads.length = 0;
    this._decorBody = null;
    this.cardMesh = null;
    this.cardData.length = 0;
    this.enemySpawns.length = 0;
    this.merchantSpawns.length = 0;
    this.chestSpawns.length = 0;
    this.cardGuardSpawns.length = 0;
    this.group.clear();
  }
}
