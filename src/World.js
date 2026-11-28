// FILE: src/World.js
// ШАГ 4. «Зазеркалье» под открытым ядовитым небом.
//
// RPG-РАСШИРЕНИЕ:
// - Цикл дня/ночи (1 игровой час = 90 с): солнце, туман и фон перегоняются
//   через palette-движок, который синхронизирован с Engine.setSanityEffect;
// - Погода (ясно/дождь/туман/ураган): плотность тумана, дождевые полосы,
//   вспышки молний, штраф видимости врагов;
// - Новые биомные частицы: пепел (Пепельная Пуѕ.), споры (Болото), блёстки
//   (Кристальная Пуѕ.), дождь (везде в дождь/ураган);
// - Лорные точки мира: станции крафта, алтари Королевы, позиции статичных
//   NPC и святынь (world.loreSpots), реестр POI для карты/открытий;
// - Интерактивные объекты (world.interactables): станции, алтари, порталы
//   подземелий — main.js ищет ближайший каждый кадр.

import * as THREE from 'three';
import { ChunkManager } from './ChunkManager.js';
import { makeSeededRandom } from './Noise.js';
// П.7: цвет клинка и имя предмета для дропнутого оружия (правило двух оружий —
// заменённый клинок не пропадает, а падает под ноги светящимся сюртуком).
import { ITEMS, WEAPON_TINTS } from './Player.js';

// Половина стороны куба, в котором живут кочующие частицы вокруг игрока.
const MOTE_RANGE = 22;
const WISP_RANGE = 26;
const LEAF_RANGE = 19;

// Метаданные 6 биомов (мап экран, HUD, саундтрек читают отсюда).
export const BIOME_META = [
  { key: 'waste', name: 'Грибные Пустоши', color: '#3f6b52', music: 'waste' },
  { key: 'forest', name: 'Плачущий Лес', color: '#5a1620', music: 'forest' },
  { key: 'clock', name: 'Кладбище Часов', color: '#6b4d22', music: 'clock' },
  { key: 'crystal', name: 'Кристальная Пустошь', color: '#4d7fa8', music: 'crystal' },
  { key: 'swamp', name: 'Болото Забытых Снов', color: '#1c3822', music: 'swamp' },
  { key: 'ash', name: 'Пепельная Пустошь', color: '#2a2428', music: 'ash' },
];

export const RESOURCE_NAMES = {
  blood: 'Кровь',
  crystals: 'Кристаллы',
  ash: 'Пепел',
  heart: 'Сердце',
  tear: 'Слёзы',
  gears: 'Шестерни',
  shards: 'Осколки Памяти',
};

export const HARVEST_LABELS = {
  crystal: 'собрать кристаллическую пыль',
  spore: 'собрать светящуюся спору',
  gear: 'разобрать кучу шестерёнок',
  ashNode: 'зачерпнуть пепел',
};

/** Заворачивает смещение в диапазон [-range, +range]. Чистая математика. */
function wrapOffset(value, range) {
  const span = range * 2;
  return ((((value + range) % span) + span) % span) - range;
}

/** Линейный микс двух hex-цветов в target (без аллокаций). */
function mixHex(target, hexA, hexB, t) {
  const aR = (hexA >> 16) & 255; const aG = (hexA >> 8) & 255; const aB = hexA & 255;
  const bR = (hexB >> 16) & 255; const bG = (hexB >> 8) & 255; const bB = hexB & 255;
  const inv = 1 - t;
  target.setRGB((aR * inv + bR * t) / 255, (aG * inv + bG * t) / 255, (aB * inv + bB * t) / 255);
  return target;
}

// Палитры суток (туман/небо, свет).
const FOG_NIGHT = 0x2a1545;
const FOG_DAY = 0x5c4370;
const FOG_DUSK = 0x7a3f5e;
const SKY_LIGHT_NIGHT = 0x7a3df0;
const SKY_LIGHT_DAY = 0x9a5df0;
const GROUND_LIGHT_NIGHT = 0x18c9a7;
const GROUND_LIGHT_DAY = 0x2ea88f;
const SUN_NIGHT = 0xffd2ee;
const SUN_DAY = 0xffe8c6;
const SUN_DUSK = 0xff9a72;

const WEATHERS = ['clear', 'rain', 'fog', 'storm'];

// ПОГОДА И СВЕТ ПРИВЯЗАНЫ К БИОМАМ: у каждой провинции своё небо, свой
// характер дня и своя «любимая» погода. День/ночь продолжает дышать внутри
// биомной палитры (факторы dayF/duskF), поэтому мир живой, но гармоничный.
// densities — СТАРТОВАЯ плотность тумана по погоде (финальная делится на
// закон зрения Королевы: трезвый глаз видит вдвое дальше Пустошей).
// viewMul — множитель camera.far/cull-радиуса для этого неба.
export const BIOME_ATMO = [
  { // 0 Грибные Пустоши (спавн): магента и ядовитая зелень
    fogN: 0x2a1038, fogD: 0x84499b, skyN: 0x7a3df0, skyD: 0xa55cf0,
    groundN: 0x18c9a7, groundD: 0x2ea88f, sunN: 0xffd2ee, sunD: 0xffe0b0,
    densities: { clear: 0.0082, rain: 0.0105, fog: 0.0135, storm: 0.012 },
    weather: [[0.55, 'clear'], [0.82, 'rain'], [1, 'fog']],
    hemi: 1.05, sun: 1.0, viewMul: 1.25, sea: 0x6a3280,
  },
  { // 1 Плачущий Лес: тёмный хвойно-бирюзовый сумрак
    fogN: 0x0d1f22, fogD: 0x2f5a4e, skyN: 0x2a6a7a, skyD: 0x4a9a8a,
    groundN: 0x0f2a20, groundD: 0x1e4534, sunN: 0x9ad2ee, sunD: 0xcfe8c0,
    densities: { clear: 0.0105, rain: 0.0135, fog: 0.0175, storm: 0.015 },
    weather: [[0.32, 'clear'], [0.66, 'rain'], [1, 'fog']],
    hemi: 0.9, sun: 0.85, viewMul: 0.95, sea: 0x1e4a42,
  },
  { // 2 Кладбище Часов: бронзово-янтарный день
    fogN: 0x1c1410, fogD: 0x7d5c33, skyN: 0x6a4a8a, skyD: 0xb98548,
    groundN: 0x241a10, groundD: 0x4a3520, sunN: 0xd8b8ff, sunD: 0xffd27a,
    densities: { clear: 0.0074, rain: 0.0098, fog: 0.0125, storm: 0.0115 },
    weather: [[0.62, 'clear'], [0.88, 'rain'], [1, 'storm']],
    hemi: 1.1, sun: 1.15, viewMul: 1.35, sea: 0x54381e,
  },
  { // 3 Кристальная Пустошь: ледяная ясность, самые дальние виды
    fogN: 0x16294a, fogD: 0x9ec8de, skyN: 0x4a6ad8, skyD: 0xcfe8f4,
    groundN: 0x101a30, groundD: 0x5888a8, sunN: 0xb8d2ff, sunD: 0xfff4e0,
    densities: { clear: 0.0058, rain: 0.0078, fog: 0.0105, storm: 0.0095 },
    weather: [[0.75, 'clear'], [0.92, 'fog'], [1, 'rain']],
    hemi: 1.2, sun: 1.2, viewMul: 1.7, sea: 0x6a98b8,
  },
  { // 4 Болото Забытых Снов: густая зелёная мгла
    fogN: 0x0f1c10, fogD: 0x3d5a34, skyN: 0x2a4a3a, skyD: 0x5a7a48,
    groundN: 0x0a140a, groundD: 0x24351c, sunN: 0xaac8aa, sunD: 0xd8e8a8,
    densities: { clear: 0.0145, rain: 0.019, fog: 0.024, storm: 0.021 },
    weather: [[0.22, 'clear'], [0.52, 'rain'], [1, 'fog']],
    hemi: 0.85, sun: 0.8, viewMul: 0.8, sea: 0x27401f,
  },
  { // 5 Пепельный Фронтир: угли и янтарь
    fogN: 0x171014, fogD: 0x54332c, skyN: 0x4a2a3a, skyD: 0x8a4a34,
    groundN: 0x0c0a0c, groundD: 0x2a1a16, sunN: 0xff9a6a, sunD: 0xffb27a,
    densities: { clear: 0.0095, rain: 0.012, fog: 0.016, storm: 0.0165 },
    weather: [[0.5, 'clear'], [0.78, 'fog'], [1, 'storm']],
    hemi: 0.95, sun: 1.05, viewMul: 1.05, sea: 0x3a221c,
  },
];

/** Небесные дрейфующие гиганты по биомам — силуэты на фоне тумана. */
const SKY_WONDER_DEFS = [
  { kind: 'medusa', count: 3, radius: [46, 88], height: [20, 34], speed: 0.021, size: [4.5, 7.5], color: 0x9a4ad8, glow: 0xd88aff },
  { kind: 'head', count: 3, radius: [40, 80], height: [18, 30], speed: 0.014, size: [3.6, 5.4], color: 0x4a6a62, glow: 0x9affd8 },
  { kind: 'ring', count: 3, radius: [44, 92], height: [24, 40], speed: 0.018, size: [5, 8.5], color: 0x8a6a3a, glow: 0xffd27a },
  { kind: 'prism', count: 4, radius: [50, 110], height: [24, 44], speed: 0.026, size: [3, 6.5], color: 0x9ac8e8, glow: 0xd8f4ff },
  { kind: 'pod', count: 5, radius: [30, 66], height: [10, 20], speed: 0.03, size: [1.6, 2.8], color: 0x3a5a30, glow: 0xaaff8a },
  { kind: 'ruin', count: 2, radius: [70, 130], height: [34, 58], speed: 0.008, size: [9, 14], color: 0x241a1c, glow: 0xff8a4a },
];

export class World {
  constructor(engine) {
    this.engine = engine;
    this.group = new THREE.Group();
    this.group.name = 'Looking-Glass Wastes';
    this.engine.scene.add(this.group);

    this.random = makeSeededRandom(0x4d495252); // прежний сид "MIRR": мир другой, душа та же
    this.time = 0;

    this.chunkManager = new ChunkManager(engine, {
      chunkSize: 64,
      segments: 32,
      radius: 4, // было 3: «закон зрения» разгоняет туман — окну нужен запас
      // НАКАТ «КОМПАКТНЫЙ МИР» (пожелание п.3): было 40 (~2.5 км полуоси) —
      // 80% карты никогда не видело игрока. Стало 16 (~1 км): острова,
      // провинции и весь контент теперь в честной прогулочной доступности,
      // а просветов «пустого мира» больше нет вообще.
      worldRadiusInChunks: 16,
      worldSeed: 0x4d495252,
      buildBudgetMs: 6,
    });

    this.playerSpawn = new THREE.Vector3();
    this.lootPickups = [];
    this.guardSpawn = new THREE.Vector3(5.2, 0, -3.2);
    this.skeletonSpawn = new THREE.Vector3(-12.25, 0, 7.55);
    this.bounds = { halfWidth: 100000, halfDepth: 100000, ceiling: 100000 };

    this.mistWisps = [];
    this.motes = null;
    this.bloodLeaves = null;
    // RPG: новые биомные частицы + дождь.
    this.ashFlakes = null;
    this.swampMotes = null;
    this.crystalGlints = null;
    this.rainStreaks = null;
    this._warnedNoPlayerPosition = false;

    // RPG: свет храним в полях — день/ночь дышит яркостью.
    this.hemiLight = null;
    this.sunLight = null;
    this._fogColor = new THREE.Color(); // рабочий буфер цвета без аллокаций
    this._lightColor = new THREE.Color();
    this.baseFogDensity = 0.02;
    this._currentDensityMul = 1;
    this._thunderTimer = 8;
    this._thunderFlash = 0;

    // RPG: лорные координаты и интерактивные объекты.
    this.loreSpots = {};      // ключи: wanderer, gardener, clockmaker, shaman, stone, shrineDesire/Time/Truth, crystalSeer/bogWitch/ashenPilgrim
    this.interactables = [];  // { kind:'station'|'altar'|'portal'|'chest'|'haven', id, label, x,y,z, radius, group }
    this.pois = [];           // { id, type, x, z, label } — открытия для карты

    // НАКАТ «ОЖИВШЕГО МИРА»: погода/свет привязаны к биомам.
    this.currentBiomeId = 0;   // биом игрока ЭТОГО кадра (читают main и update)
    this._lastBiomeId = -1;
    this._atmoLerp = null;     // { fog, sky, ground, sun } — текущие смешанные цвета
    this._baseFar = 0;         // camera.far open-world (после configureAtmosphere)
    this._guaranteedFar = (this.chunkManager.radius - 0.5) * this.chunkManager.chunkSize;
    this._smoothFar = 0;       // плавный ход camera.far между биомами
    this._smoothDensity = 0;   // плавный ход плотности тумана (не погодный множитель!)
    this._seaMotes = null;
    this._abyssSea = null;
    this.skyWonders = [];      // по биомам: [{ meshes:[...], radius, height, phase, speed }]
    this.paramCache = { t: 0, biome: 0 }; // общий кэш для дешёвых проверок
    // НАКАТ «ОСЯЗАЕМЫЙ МИР» (пожелание п.1): статик-тела построек, очагов,
    // схронов и станций крафта. Трекаем, чтобы dispose() не оставлял призраков
    // в physicsWorld после перезапуска мира.
    this._staticBodies = [];
  }

  /** Статический бокс мирового уровня (стены/мебель построек). */
  _addStaticBox(x, y, z, w, h, d) {
    const body = this.engine.addStaticBox([x, y, z], [w, h, d]);
    this._staticBodies.push(body);
    return body;
  }

  generate() {
    this._addLighting();

    const solid = this.chunkManager.findSolidGround(0, 0);
    this.playerSpawn.set(solid.x, solid.y + 1.4, solid.z);

    const guardGround = this.chunkManager.findSolidGround(solid.x + 5.2, solid.z - 3.2);
    this.guardSpawn.set(guardGround.x, guardGround.y + 0.6, guardGround.z);
    const skeletonGround = this.chunkManager.findSolidGround(solid.x - 12.25, solid.z + 7.55);
    this.skeletonSpawn.set(skeletonGround.x, skeletonGround.y + 0.1, skeletonGround.z);

    this.chunkManager.buildInitial(this.playerSpawn);
    this.chunkManager.configureAtmosphere(this.engine.scene, this.engine.camera);
    this.baseFogDensity = this.engine.scene.fog.density;
    this._baseFar = this.engine.camera.far;
    this._smoothFar = this._baseFar;
    this._smoothDensity = this.engine.scene.fog?.density ?? 0.01;

    this._createPoisonMotes();
    this._createMistWisps();
    this._createBloodLeaves();
    this._spawnLootPickups();

    // RPG: новые системы частиц, лорные точки, станции, алтари.
    this._createBiomeParticles();
    this._createRainStreaks();
    this._placeLoreSpots();
    this._placeStations();
    // П.7: зеркальные мини-загадки у трёх святынь (3 поворотных зеркала
    // вокруг каждой; все лучи в центр — святыня открывает свой дар).
    this._placeShrineMirrors();

    // НАКАТ «ОЖИВШЕГО МИРА»: море тумана под бездной, небесные гиганты,
    // достопримечательности с привязанным лутом, цельный радар игрока.
    this._createAbyssSea();
    this._createSkyWonders();
    this._createQuestBeacon();
    this._placeLandmarks();
  }

  // ---------------------------------------------------------------------------
  // RPG: ЛОРНЫЕ ТОЧКИ И СТАНЦИИ
  // ---------------------------------------------------------------------------

  /**
   * Детерминированный поиск твёрдой земли в заданном биоме на заданной
   * дистанции от спавна. biomeId === -1 — биом не важен. Попыток 500,
   * затем сдаётся и принимает любую землю (хуже «в том биоме», чем «никуда»).
   */
  _findLoreSpot(biomeId, minDistance, maxDistance) {
    const sampler = this.chunkManager.sampler;
    let fallback = null;
    for (let attempt = 0; attempt < 500; attempt += 1) {
      const angle = this.random() * Math.PI * 2;
      const distance = minDistance + this.random() * (maxDistance - minDistance);
      const x = this.playerSpawn.x + Math.cos(angle) * distance;
      const z = this.playerSpawn.z + Math.sin(angle) * distance;
      const ground = this.chunkManager.findSolidGround(x, z);
      if (ground.y < 0.35) continue;
      if (!fallback) fallback = { x: ground.x, y: ground.y, z: ground.z };
      if (biomeId >= 0 && sampler.getBiomeId(ground.x, ground.z) !== biomeId) continue;
      return { x: ground.x, y: ground.y, z: ground.z };
    }
    return fallback ?? { x: this.playerSpawn.x + minDistance, y: this.playerSpawn.y, z: this.playerSpawn.z };
  }

  /** Координаты статичных обитателей и святынь (main.js спавнит по ним NPC). */
  _placeLoreSpots() {
    // НАКАТ «КОМПАКТНЫЙ МИР»: дистанции собраны под радиус ~1 км. Замер по
    // сиду: ближайшее вхождение каждого биома — 8..190 м от спавна, поэтому
    // все лорные точки лежат внутри своих провинций до 420 м прогулки.
    this.loreSpots = {
      wanderer: this._findLoreSpot(-1, 30, 50),
      // Кровавый Сад: лес густ до ~160 м (замер: кольцо [150,300] давало всего
      // 3 попадания из 500 и срывалось в fallback) — доверено плотному кольцу.
      gardener: this._findLoreSpot(1, 60, 260),
      clockmaker: this._findLoreSpot(2, 170, 340),
      shaman: this._findLoreSpot(0, 90, 220),
      stone: this._findLoreSpot(4, 150, 300),
      // БАГ-ФИКС №6: лес густ именно в ближнем кольце (замер: 256/134 проб
      // до 160 м против 20-22 за ним) — кольцо [170,340] почти гарантировало
      // fallback в чужой биом. Расширено до безопасного [80,340].
      shrineDesire: this._findLoreSpot(1, 80, 340),
      shrineTime: this._findLoreSpot(2, 190, 380),
      shrineTruth: this._findLoreSpot(3, 200, 420),
    };

    // POI реестр для карты/открытий.
    this.pois.length = 0;
    this.pois.push(
      { id: 'camp_spawn', type: 'camp', x: this.playerSpawn.x, z: this.playerSpawn.z, label: 'Поляна Пробуждения' },
      { id: 'npc_wanderer', type: 'npc', x: this.loreSpots.wanderer.x, z: this.loreSpots.wanderer.z, label: 'Лагерь Странницы' },
      { id: 'npc_gardener', type: 'npc', x: this.loreSpots.gardener.x, z: this.loreSpots.gardener.z, label: 'Кровавый Сад' },
      { id: 'npc_clockmaker', type: 'npc', x: this.loreSpots.clockmaker.x, z: this.loreSpots.clockmaker.z, label: 'Башня Времени' },
      { id: 'npc_shaman', type: 'npc', x: this.loreSpots.shaman.x, z: this.loreSpots.shaman.z, label: 'Круг Спор' },
      { id: 'npc_stone', type: 'npc', x: this.loreSpots.stone.x, z: this.loreSpots.stone.z, label: 'Шепчущий Камень' },
      { id: 'shrine_desire', type: 'shrine', x: this.loreSpots.shrineDesire.x, z: this.loreSpots.shrineDesire.z, label: 'Святыня Желания' },
      { id: 'shrine_time', type: 'shrine', x: this.loreSpots.shrineTime.x, z: this.loreSpots.shrineTime.z, label: 'Святыня Времени' },
      { id: 'shrine_truth', type: 'shrine', x: this.loreSpots.shrineTruth.x, z: this.loreSpots.shrineTruth.z, label: 'Святыня Истины' },
    );
  }

  /** Регистрация интерактивного объекта + его визуал группой. */
  _registerInteractable(entry) {
    this.interactables.push(entry);
    if (entry.poi) this.pois.push({ id: entry.poiId ?? entry.id, type: entry.poiType ?? 'station', x: entry.x, z: entry.z, label: entry.label });
  }

  /** Станции крафта и алтари Королевы (постоянные объекты мира). */
  _placeStations() {
    const forgeSpot = this._findLoreSpot(-1, 18, 26);
    this._registerInteractable({
      kind: 'station', id: 'forge', label: 'Кузница Зеркал', radius: 3.2, poi: true,
      x: forgeSpot.x, y: forgeSpot.y, z: forgeSpot.z,
      group: this._buildForgeVisual(forgeSpot),
    });

    const { alchemy, clockwork } = { alchemy: this.loreSpots.shaman, clockwork: this.loreSpots.clockmaker };
    const alchemySpot = this._findLoreSpot(-1, 0.1, 4);
    alchemySpot.x = alchemy.x + 3.2;
    alchemySpot.z = alchemy.z + 1.5;
    const aGround = this.chunkManager.findSolidGround(alchemySpot.x, alchemySpot.z);
    this._registerInteractable({
      kind: 'station', id: 'alchemy', label: 'Алхимический стол', radius: 3.0, poi: false,
      x: aGround.x, y: aGround.y, z: aGround.z,
      group: this._buildAlchemyVisual(aGround),
    });

    const clockworkGround = this.chunkManager.findSolidGround(clockwork.x - 3.4, clockwork.z + 2.0);
    this._registerInteractable({
      kind: 'station', id: 'clockwork', label: 'Часовой механизм', radius: 3.0, poi: false,
      x: clockworkGround.x, y: clockworkGround.y, z: clockworkGround.z,
      group: this._buildClockworkVisual(clockworkGround),
    });

    // Три Алтаря Пустой Королевы в разных провинциях (дистанции — под компактный мир).
    for (let i = 0; i < 3; i += 1) {
      const spot = this._findLoreSpot(-1, 150 + i * 130, 300 + i * 130);
      this._registerInteractable({
        kind: 'altar', id: `altar_${i}`, label: 'Алтарь Пустой Королевы', radius: 3.0, poi: true, poiId: `altar_${i}`, poiType: 'altar',
        x: spot.x, y: spot.y, z: spot.z,
        group: this._buildAltarVisual(spot),
      });
    }
  }

  _stationBase(x, y, z, color, lightColor = 0xffb46b) {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    const light = new THREE.PointLight(lightColor, 6, 7, 2);
    light.position.y = 1.6;
    group.add(light);
    return group;
  }

  _buildForgeVisual(spot) {
    const group = this._stationBase(spot.x, spot.y, spot.z, 0xff7043);
    const dark = new THREE.MeshLambertMaterial({ color: 0x3a3238, flatShading: true });
    const hot = new THREE.MeshBasicMaterial({ color: 0xff9552 });
    const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.5), dark);
    anvil.position.y = 0.55;
    const anvilBase = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.55, 0.4), dark);
    anvilBase.position.y = 0.27;
    const coals = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.25, 0.9), hot);
    coals.position.set(1.1, 0.15, 0.3);
    const anvilTop = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.22, 0.42), dark);
    anvilTop.position.y = 0.9;
    group.add(anvil, anvilBase, coals, anvilTop);
    this.group.add(group);
    // КОЛЛИЗИЯ: наковальня с рабочим местом — осязаемый блок.
    this._addStaticBox(spot.x, spot.y + 0.62, spot.z, 1.5, 1.25, 0.62);
    this._addStaticBox(spot.x + 1.1, spot.y + 0.28, spot.z + 0.3, 0.95, 0.56, 0.95);
    return group;
  }

  _buildAlchemyVisual(spot) {
    const group = this._stationBase(spot.x, spot.y, spot.z, 0x7dffa0, 0x86ffa4);
    const wood = new THREE.MeshLambertMaterial({ color: 0x4a3524, flatShading: true });
    const glassG = new THREE.MeshBasicMaterial({ color: 0x8dffb0 });
    const glassV = new THREE.MeshBasicMaterial({ color: 0xcfa6ff });
    const table = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.9), wood);
    table.position.y = 0.85;
    const legA = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 0.1), wood);
    legA.position.set(-0.75, 0.42, -0.35);
    const legB = legA.clone();
    legB.position.set(0.75, 0.42, 0.35);
    const flask1 = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 5), glassG);
    flask1.position.set(-0.4, 1.15, 0);
    const flask2 = new THREE.Mesh(new THREE.SphereGeometry(0.15, 6, 5), glassV);
    flask2.position.set(0.35, 1.08, 0.1);
    group.add(table, legA, legB, flask1, flask2);
    this.group.add(group);
    // КОЛЛИЗИЯ: стол целиком.
    this._addStaticBox(spot.x, spot.y + 0.48, spot.z, 1.75, 0.96, 0.95);
    return group;
  }

  _buildClockworkVisual(spot) {
    const group = this._stationBase(spot.x, spot.y, spot.z, 0xd8a75f, 0xe8b25f);
    const brass = new THREE.MeshLambertMaterial({ color: 0x97793f, flatShading: true });
    const dark = new THREE.MeshLambertMaterial({ color: 0x57493a, flatShading: true });
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.9, 6), dark);
    pedestal.position.y = 0.45;
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.1, 10), brass);
    dial.rotation.z = Math.PI / 2;
    dial.rotation.x = Math.PI / 2;
    dial.position.set(0, 1.25, 0);
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.03), new THREE.MeshBasicMaterial({ color: 0xff5a4a }));
    hand.position.set(0, 1.25, -0.08);
    group.add(pedestal, dial, hand);
    this.group.add(group);
    // КОЛЛИЗИЯ: механизм с постаментом.
    this._addStaticBox(spot.x, spot.y + 0.75, spot.z, 1.1, 1.5, 1.1);
    return group;
  }

  _buildAltarVisual(spot) {
    const group = this._stationBase(spot.x, spot.y, spot.z, 0xffb7d2, 0xff9ad2);
    const stone = new THREE.MeshLambertMaterial({ color: 0x4b3c50, flatShading: true });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.4, 1.1), stone);
    slab.position.y = 0.5;
    const pillarA = new THREE.Mesh(new THREE.BoxGeometry(0.35, 1.4, 0.35), stone);
    pillarA.position.set(-0.7, 0.7, 0);
    const pillarB = pillarA.clone();
    pillarB.position.x = 0.7;
    const heart = new THREE.Mesh(new THREE.OctahedronGeometry(0.22, 0), new THREE.MeshBasicMaterial({ color: 0xff9ad2 }));
    heart.position.y = 1.55;
    group.add(slab, pillarA, pillarB, heart);
    this.group.add(group);
    // КОЛЛИЗИЯ: плита с колоннами одним блоком.
    this._addStaticBox(spot.x, spot.y + 0.72, spot.z, 1.9, 1.45, 1.2);
    return group;
  }

  // ---------------------------------------------------------------------------
  // П.7: ЗЕРКАЛЬНЫЕ МИНИ-ЗАГАДКИ СВЯТЫНЬ
  // Вокруг каждой святыни — три зеркала на чистых диагоналях (45°/135°/315°),
  // поэтому «луч в центр» всегда соответствует целому шагу поворота.
  // Состояние зеркала: 0..7 (шаг 45°). Когда все три смотрят в центр —
  // между зеркалами и святыней зажигаются лучи, загадка решена.
  // ---------------------------------------------------------------------------

  _placeShrineMirrors() {
    this.puzzleMirrors = {};
    const defs = [
      ['shrineDesire', 'desire', 0xff9ad2],
      ['shrineTime', 'time', 0x9ad2ff],
      ['shrineTruth', 'truth', 0xd2ff9a],
    ];
    const angles = [Math.PI / 4, (3 * Math.PI) / 4, (7 * Math.PI) / 4];
    const stoneMat = new THREE.MeshLambertMaterial({ color: 0x3f3648, flatShading: true });
    const columnGeo = new THREE.BoxGeometry(0.55, 1.25, 0.55);
    const plateGeo = new THREE.BoxGeometry(0.95, 1.05, 0.08);
    const step = Math.PI / 4;

    for (const [spotKey, kind, tint] of defs) {
      const spot = this.loreSpots[spotKey];
      if (!spot) continue;
      for (let i = 0; i < 3; i += 1) {
        const a = angles[i];
        const mx = spot.x + Math.cos(a) * 6;
        const mz = spot.z + Math.sin(a) * 6;
        const ground = this.chunkManager.findSolidGround(mx, mz);
        const id = `mir_${kind}_${i}`;
        // Цель — направление от зеркала на сердце святыни.
        const aim = Math.atan2(spot.x - ground.x, spot.z - ground.z);
        const target = ((Math.round(aim / step) % 8) + 8) % 8;
        const state = (target + 3 + i) % 8; // старт всегда мимо цели

        const group = new THREE.Group();
        group.position.set(ground.x, ground.y, ground.z);
        const column = new THREE.Mesh(columnGeo, stoneMat);
        column.position.y = 0.62;
        const head = new THREE.Group();
        head.position.y = 1.62;
        head.rotation.y = state * step;
        const plate = new THREE.Mesh(plateGeo, new THREE.MeshLambertMaterial({
          color: 0xcfd8e6, emissive: tint, emissiveIntensity: 0.35, flatShading: true,
        }));
        plate.position.z = 0.12;
        head.add(plate);
        group.add(column, head);
        this.group.add(group);
        this._addStaticBox(ground.x, ground.y + 0.9, ground.z, 0.62, 1.8, 0.62);

        this.puzzleMirrors[id] = {
          id, kind, state, target, head,
          beam: null, sx: spot.x, sy: spot.y, sz: spot.z,
          mx: ground.x, my: ground.y, mz: ground.z, tint,
        };
        this._registerInteractable({
          kind: 'mirror', id, label: 'Зеркало резонанса', radius: 2.2,
          x: ground.x, y: ground.y + 1.4, z: ground.z, group,
        });
      }
    }
  }

  /** Луч «зеркало -> святыня»: живёт, пока зеркало смотрит в цель. */
  _syncMirrorBeam(m) {
    const aligned = m.state === m.target;
    if (aligned && !m.beam) {
      const from = new THREE.Vector3(m.mx, m.my + 1.62, m.mz);
      const to = new THREE.Vector3(m.sx, m.sy + 1.2, m.sz);
      const length = from.distanceTo(to);
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.07, length, 6, 1, true),
        new THREE.MeshBasicMaterial({
          color: m.tint, transparent: true, opacity: 0.55,
          blending: THREE.AdditiveBlending, depthWrite: false,
        }),
      );
      beam.position.copy(from).add(to).multiplyScalar(0.5);
      beam.lookAt(to);
      beam.rotateX(Math.PI / 2);
      this.group.add(beam);
      m.beam = beam;
    } else if (!aligned && m.beam) {
      this.group.remove(m.beam);
      m.beam.geometry?.dispose();
      m.beam.material?.dispose();
      m.beam = null;
    }
  }

  /**
   * Игрок повернул зеркало (E). Возвращает новое состояние и признак,
   * решена ли загадка святыни целиком (все 3 луча горят).
   */
  rotatePuzzleMirror(id) {
    const m = this.puzzleMirrors[id];
    if (!m) return null;
    m.state = (m.state + 1) % 8;
    m.head.rotation.y = m.state * (Math.PI / 4);
    this._syncMirrorBeam(m);
    let solved = true;
    for (let i = 0; i < 3; i += 1) {
      const other = this.puzzleMirrors[`mir_${m.kind}_${i}`];
      if (!other || other.state !== other.target) solved = false;
    }
    return { state: m.state, target: m.target, aligned: m.state === m.target, solved, kind: m.kind };
  }

  /** Восстановление состояний из сохранения (после загрузки мира). */
  applyShrinePuzzleState(gs) {
    if (!gs?.flags || !this.puzzleMirrors) return;
    for (const [id, m] of Object.entries(this.puzzleMirrors)) {
      const saved = gs.flags[`mir_state_${id}`];
      if (typeof saved === 'number') {
        m.state = ((saved % 8) + 8) % 8;
        m.head.rotation.y = m.state * (Math.PI / 4);
        this._syncMirrorBeam(m);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // RPG: ДЕНЬ/НОЧЬ + ПОГОДА
  // ---------------------------------------------------------------------------

  /**
   * Вызывается из main.js каждый кадр. Крутит часы в gameState, перекрашивает
   * небо и свет по суткам и погоде. Ноль аллокаций в кадре (буферы в полях).
   */
  updateAtmosphere(delta, gs, playerPosition) {
    // 1) ВРЕМЯ: 1 игровой час = 90 реальных секунд.
    gs.timeOfDay = (gs.timeOfDay + delta / 90) % 24;
    gs.playTime += delta;
    gs.altarCooldown = Math.max(0, gs.altarCooldown - delta);

    // 2) БИОМ КАДРА + ПОГОДА, ПРИВЯЗАННАЯ К ПРОВИНЦИИ. Каждый край живёт в
    // своём климате: Болото почти всегда во мгле, Кристальная Пустошь ясна,
    // Фронтир гремит пепельными бурями. При пересечении границы погода
    // мягко перекатывается к местной за пару секунд.
    const biomeId = this.chunkManager.sampler.getBiomeId(playerPosition.x, playerPosition.z);
    this.currentBiomeId = biomeId;
    const atmo = BIOME_ATMO[biomeId] ?? BIOME_ATMO[0];
    if (biomeId !== this._lastBiomeId) {
      this._lastBiomeId = biomeId;
      gs.weatherTimer = Math.min(gs.weatherTimer, 2.0);
    }
    gs.weatherTimer -= delta;
    if (gs.weatherTimer <= 0) {
      const roll = Math.random();
      let next = atmo.weather[atmo.weather.length - 1][1];
      for (let i = 0; i < atmo.weather.length; i += 1) {
        if (roll < atmo.weather[i][0]) { next = atmo.weather[i][1]; break; }
      }
      if (next !== gs.weather) {
        gs.weather = next;
        this.onWeatherChanged?.(next);
      }
      gs.weatherTimer = 150 + Math.random() * 190;
    }

    // 3) СВЕТ И НЕБО ПО СУТКАМ ВНУТРИ ПАЛИТРЫ БИОМА.
    const t = gs.timeOfDay;
    const dayF = t > 6 && t < 20 ? Math.sin(Math.PI * (t - 6) / 14) : 0;
    const dawnD = Math.min(Math.abs(t - 6.6), Math.abs(t - 19.4));
    const duskF = Math.max(0, 1 - dawnD / 1.6);

    if (!this._atmoLerp) {
      // Первый кадр: принимаем палитру мгновенно — без «перелёта» цвета.
      this._atmoLerp = {
        fog: new THREE.Color(this.engine.scene.fog ? this.engine.scene.fog.color : 0x2a1545),
        sky: new THREE.Color(this.hemiLight.color),
        ground: new THREE.Color(this.hemiLight.groundColor),
        sun: new THREE.Color(this.sunLight.color),
      };
    }

    // Цель: туман = ночь/день биома + тёплый закатный подмес.
    mixHex(this._fogColor, atmo.fogN, atmo.fogD, dayF * 0.9);
    if (duskF > 0) {
      const r = (atmo.sunD >> 16) & 255; const g = (atmo.sunD >> 8) & 255; const b = atmo.sunD & 255;
      this._fogColor.r += (r / 255 - this._fogColor.r) * duskF * 0.38;
      this._fogColor.g += (g / 255 - this._fogColor.g) * duskF * 0.38;
      this._fogColor.b += (b / 255 - this._fogColor.b) * duskF * 0.38;
    }
    const blend = Math.min(1, delta * 0.7); // граница биома — плавный перелив за ~1.5с
    this._atmoLerp.fog.lerp(this._fogColor, blend);
    // Отдаём базу движку: setSanityEffect наложит безумие ПОВЕРХ этой базы.
    this.engine._fogBaseColor.copy(this._atmoLerp.fog);
    this.engine._fogColorCaptured = true;
    if (this.engine.scene.fog) this.engine.scene.fog.color.copy(this._atmoLerp.fog);
    if (this.engine.scene.background && this.engine.scene.background.isColor) {
      this.engine.scene.background.copy(this._atmoLerp.fog);
    }

    const weatherLightMul = { clear: 1, rain: 0.82, fog: 0.72, storm: 0.6 }[gs.weather] ?? 1;

    mixHex(this._lightColor, atmo.skyN, atmo.skyD, dayF);
    this._atmoLerp.sky.lerp(this._lightColor, blend);
    this.hemiLight.color.copy(this._atmoLerp.sky);
    mixHex(this._lightColor, atmo.groundN, atmo.groundD, dayF);
    this._atmoLerp.ground.lerp(this._lightColor, blend);
    this.hemiLight.groundColor.copy(this._atmoLerp.ground);
    this.hemiLight.intensity = (1.8 + dayF * 1.7) * atmo.hemi * weatherLightMul;

    mixHex(this._lightColor, atmo.sunN, atmo.sunD, dayF);
    if (duskF > 0) {
      const r = (SUN_DUSK >> 16) & 255; const g = (SUN_DUSK >> 8) & 255; const b = SUN_DUSK & 255;
      this._lightColor.r += (r / 255 - this._lightColor.r) * duskF * 0.45;
      this._lightColor.g += (g / 255 - this._lightColor.g) * duskF * 0.45;
      this._lightColor.b += (b / 255 - this._lightColor.b) * duskF * 0.45;
    }
    this._atmoLerp.sun.lerp(this._lightColor, blend);
    this.sunLight.color.copy(this._atmoLerp.sun);
    this.sunLight.intensity = (1.4 + dayF * 1.6) * atmo.sun + this._thunderFlash;
    this._thunderFlash = Math.max(0, this._thunderFlash - delta * 6);

    // 4) ПЛОТНОСТЬ ТУМАНА = ЗАКОН ЗРЕНИЯ ПРОВИНЦИИ × местная погода.
    // Значения из BIOME_ATMO — уже финальные (туманлянка 0.02 × погодные
    // множители остались в прошлой эпохе). Плавный ход — без дёрганья.
    const densityTarget = atmo.densities[gs.weather] ?? atmo.densities.clear;
    this._smoothDensity += (densityTarget - this._smoothDensity) * Math.min(1, delta * 0.55);
    if (this.engine.scene.fog) {
      this.engine.scene.fog.density = this._smoothDensity;
    }

    // Дальность камеры следует за небом провинции: в ясных краях горизонт
    // отодвигается, в болотной мгле придвигается (заодно экономит fillrate).
    // БАГ-ФИКС №18: никогда не дальше ГАРАНТИРОВАННОГО окна стриминга
    // ((radius - 0.5) × chunkSize, из ЖИВОГО this.chunkManager.radius, а не
    // константы момента generate()): прежняя формула на «дальнозоркой»
    // Кристальной Пустоши (viewMul 1.7) показывала нестримлённую пустоту.
    const streamedFar = (this.chunkManager.radius - 0.5) * this.chunkManager.chunkSize;
    const farTarget = Math.max(120, Math.min(this._baseFar * Math.min(atmo.viewMul, 1.7), this._baseFar * 1.75, streamedFar));
    this._smoothFar += (farTarget - this._smoothFar) * Math.min(1, delta * 0.5);
    if (Math.abs(this.engine.camera.far - this._smoothFar) > 0.5) {
      this.engine.camera.far = this._smoothFar + this._thunderFlash * 0; // без шума от вспышек
      this.engine.camera.updateProjectionMatrix();
    }

    // 5) ГРОМ в ураган: вспышка света + процедурный рокот (через callback audio).
    if (gs.weather === 'storm') {
      this._thunderTimer -= delta;
      if (this._thunderTimer <= 0) {
        this._thunderTimer = 7 + Math.random() * 14;
        this._thunderFlash = 3.2;
        this.onThunder?.();
      }
    }

    // 6) ДОЖДЬ: полосы живут всегда, видимость решаем здесь.
    if (this.rainStreaks) {
      const target = gs.weather === 'rain' ? 0.5 : (gs.weather === 'storm' ? 0.75 : 0);
      const m = this.rainStreaks.material;
      m.opacity += (target - m.opacity) * Math.min(1, delta * 2.5);
      if (m.opacity > 0.01) this._updateRain(delta, playerPosition);
    }
  }

  _updateRain(delta, playerPosition) {
    const streaks = this.rainStreaks;
    const attribute = streaks.geometry.getAttribute('position');
    const velocities = streaks.velocities;
    const px = playerPosition.x;
    const py = playerPosition.y;
    const pz = playerPosition.z;
    const RANGE = 18;
    for (let i = 0; i < attribute.count; i += 1) {
      const o = i * 3;
      let x = attribute.array[o] + velocities[o] * delta;
      let y = attribute.array[o + 1] + velocities[o + 1] * delta;
      let z = attribute.array[o + 2] + velocities[o + 2] * delta;
      x = px + wrapOffset(x - px, RANGE);
      z = pz + wrapOffset(z - pz, RANGE);
      if (y < py - 2) y += 15;
      attribute.array[o] = x;
      attribute.array[o + 1] = y;
      attribute.array[o + 2] = z;
    }
    attribute.needsUpdate = true;
  }

  _createRainStreaks() {
    const count = 320;
    const positions = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const o = i * 3;
      positions[o] = (this.random() * 2 - 1) * 18;
      positions[o + 1] = this.random() * 15 - 2;
      positions[o + 2] = (this.random() * 2 - 1) * 18;
      velocities[o] = -1.5 - this.random();      // ветер
      velocities[o + 1] = -22 - this.random() * 8; // косой стёк
      velocities[o + 2] = -0.5 - this.random();
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0x8fb7d8,
      size: 0.09,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.group.add(points);
    this.rainStreaks = { geometry, material, velocities };
  }

  // ---------------------------------------------------------------------------
  // RPG: БИОМНЫЕ ЧАСТИЦЫ (пепел, споры, кристальные блёстки)
  // ---------------------------------------------------------------------------

  _createDriftingCloud({ count, range, size, yUp, yDown, paint, velocities }) {
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const o = i * 3;
      positions[o] = (this.random() * 2 - 1) * range;
      positions[o + 1] = this.random() * yUp - yDown;
      positions[o + 2] = (this.random() * 2 - 1) * range;
      const rgb = paint(this.random, i);
      colors[o] = rgb[0];
      colors[o + 1] = rgb[1];
      colors[o + 2] = rgb[2];
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.group.add(points);
    return { geometry, material, velocities, range, yUp, yDown };
  }

  _createBiomeParticles() {
    // ПЕПЕЛ: чёрно-серые хлопья.
    const ashV = new Float32Array(240 * 3);
    for (let i = 0; i < 240; i += 1) {
      ashV[i * 3] = 0.4 + this.random() * 0.5;
      ashV[i * 3 + 1] = -(0.55 + this.random() * 0.7);
      ashV[i * 3 + 2] = 0.2 + this.random() * 0.4;
    }
    this.ashFlakes = this._createDriftingCloud({
      count: 240, range: 19, size: 0.13, yUp: 13, yDown: 3, velocities: ashV,
      paint: (r) => (r() < 0.85 ? [0.28, 0.26, 0.28] : [0.6, 0.22, 0.16]),
    });

    // СПОРЫ: медленная ядовитая взвесь.
    const sporeV = new Float32Array(160 * 3);
    for (let i = 0; i < 160; i += 1) {
      sporeV[i * 3] = 0.2 + this.random() * 0.3;
      sporeV[i * 3 + 1] = (this.random() - 0.35) * 0.35;
      sporeV[i * 3 + 2] = 0.2 + this.random() * 0.3;
    }
    this.swampMotes = this._createDriftingCloud({
      count: 160, range: 17, size: 0.16, yUp: 6, yDown: 1, velocities: sporeV,
      paint: (r) => (r() < 0.7 ? [0.35, 0.85, 0.45] : [0.7, 0.95, 0.4]),
    });

    // БЛЁСТКИ: мерцание воздуха кристальной пустоши.
    const glintV = new Float32Array(120 * 3);
    for (let i = 0; i < 120; i += 1) {
      glintV[i * 3] = (this.random() - 0.5) * 0.2;
      glintV[i * 3 + 1] = (this.random() - 0.3) * 0.25;
      glintV[i * 3 + 2] = (this.random() - 0.5) * 0.2;
    }
    this.crystalGlints = this._createDriftingCloud({
      count: 120, range: 17, size: 0.11, yUp: 8, yDown: 0.5, velocities: glintV,
      paint: (r) => (r() < 0.6 ? [0.6, 0.85, 1.0] : [0.9, 0.95, 1.0]),
    });
  }

  /** Обновление биомного облака: дрифт + заворачивание + прозрачность по биому. */
  _updateBiomeCloud(cloud, delta, playerPosition, targetOpacity) {
    if (!cloud) return;
    const attribute = cloud.geometry.getAttribute('position');
    const velocities = cloud.velocities;
    const px = playerPosition.x;
    const py = playerPosition.y;
    const pz = playerPosition.z;
    for (let i = 0; i < attribute.count; i += 1) {
      const o = i * 3;
      let x = attribute.array[o] + velocities[o] * delta;
      let y = attribute.array[o + 1] + velocities[o + 1] * delta;
      let z = attribute.array[o + 2] + velocities[o + 2] * delta;
      x = px + wrapOffset(x - px, cloud.range);
      z = pz + wrapOffset(z - pz, cloud.range);
      if (y < py - cloud.yDown - 2) y += 14;
      if (y > py + cloud.yUp + 2) y -= 14;
      attribute.array[o] = x;
      attribute.array[o + 1] = y;
      attribute.array[o + 2] = z;
    }
    attribute.needsUpdate = true;
    cloud.material.opacity += (targetOpacity - cloud.material.opacity) * Math.min(1, delta * 1.5);
  }

  // ---------------------------------------------------------------------------
  // ГЛАВНОЕ ОБНОВЛЕНИЕ (стриминг + частицы), вызывается каждый кадр из main.js
  // ---------------------------------------------------------------------------

  update(delta, playerPosition) {
    this.time += delta;

    if (!playerPosition || typeof playerPosition.x !== 'number') {
      if (!this._warnedNoPlayerPosition) {
        this._warnedNoPlayerPosition = true;
        console.warn('[World] update(delta) вызван без позиции игрока.');
      }
      playerPosition = this.playerSpawn;
    }

    // 1) Стриминг мира. В подземелье выключен (main не зовёт update вовсе).
    this.chunkManager.update(playerPosition);

    // 1.5) Лут дышит.
    for (let i = 0; i < this.lootPickups.length; i += 1) {
      const pickup = this.lootPickups[i];
      pickup.group.position.y = pickup.baseY + Math.sin(this.time * 1.7 + pickup.phase) * 0.14;
      pickup.group.rotation.y += delta * 1.1;
      pickup.light.intensity = 5 + Math.sin(this.time * 2.3 + pickup.phase) * 1.3;
    }

    // 1.6) МОСТЫ ИЗ КАРТ: левитация.
    for (const chunk of this.chunkManager.chunks.values()) {
      if (chunk.cardMesh) chunk.animateCards(this.time);
    }

    // 2) Wisps кочуют за игроком.
    for (let i = 0; i < this.mistWisps.length; i += 1) {
      const wisp = this.mistWisps[i];
      const driftX = Math.sin(this.time * wisp.speed + wisp.phase) * wisp.drift;
      const driftZ = Math.cos(this.time * wisp.speed * 0.71 + wisp.phase) * wisp.drift;
      wisp.sprite.position.x = playerPosition.x + wrapOffset(wisp.baseX + driftX - playerPosition.x, WISP_RANGE);
      wisp.sprite.position.z = playerPosition.z + wrapOffset(wisp.baseZ + driftZ - playerPosition.z, WISP_RANGE);
      wisp.sprite.position.y = playerPosition.y + wisp.baseY;
      wisp.sprite.material.opacity = wisp.opacity * (0.72 + Math.sin(this.time * 0.7 + wisp.phase) * 0.22);
    }

    // 2.5) Биом читаем РАЗ в кадр по позиции игрока (не по частицам!).
    const biomeId = this.chunkManager.sampler.getBiomeId(playerPosition.x, playerPosition.z);

    // Красный пепел леса (исходная система).
    if (this.bloodLeaves) {
      const leaves = this.bloodLeaves;
      const attribute = leaves.geometry.getAttribute('position');
      const velocities = leaves.velocities;
      const px = playerPosition.x;
      const py = playerPosition.y;
      const pz = playerPosition.z;
      for (let i = 0; i < attribute.count; i += 1) {
        const o = i * 3;
        let x = attribute.array[o] + velocities[o] * delta;
        let y = attribute.array[o + 1] + velocities[o + 1] * delta;
        let z = attribute.array[o + 2] + velocities[o + 2] * delta;
        x = px + wrapOffset(x - px, LEAF_RANGE);
        z = pz + wrapOffset(z - pz, LEAF_RANGE);
        if (y < py - 4) y += 16;
        attribute.array[o] = x;
        attribute.array[o + 1] = y;
        attribute.array[o + 2] = z;
      }
      attribute.needsUpdate = true;
      const targetOpacity = biomeId === 1 ? 0.8 : 0.1;
      leaves.material.opacity += (targetOpacity - leaves.material.opacity) * Math.min(1, delta * 1.6);
    }

    // RPG: новые биомные облака.
    this._updateBiomeCloud(this.ashFlakes, delta, playerPosition, biomeId === 5 ? 0.75 : 0);
    this._updateBiomeCloud(this.swampMotes, delta, playerPosition, biomeId === 4 ? 0.7 : 0);
    this._updateBiomeCloud(this.crystalGlints, delta, playerPosition, biomeId === 3 ? 0.6 : 0);

    // НАКАТ: море бездны под ногами, небесные гиганты над головой, маяк цели.
    this._updateAbyssSea(playerPosition, biomeId);
    this._updateSkyWonders(playerPosition, biomeId, delta);
    this._updateQuestBeacon();

    // 3) Ядовитые мошки.
    if (this.motes) {
      const attribute = this.motes.geometry.getAttribute('position');
      const base = this.motes.basePositions;
      for (let index = 0; index < attribute.count; index += 1) {
        const offset = index * 3;
        const wobbleX = base[offset] + Math.sin(this.time * 0.24 + index * 1.91) * 0.45;
        const wobbleY = base[offset + 1] + Math.sin(this.time * 0.42 + index * 0.73) * 0.26;
        const wobbleZ = base[offset + 2] + Math.cos(this.time * 0.19 + index * 1.17) * 0.35;
        attribute.array[offset] = playerPosition.x + wrapOffset(wobbleX - playerPosition.x, MOTE_RANGE);
        attribute.array[offset + 1] = playerPosition.y + 0.4 + wobbleY;
        attribute.array[offset + 2] = playerPosition.z + wrapOffset(wobbleZ - playerPosition.z, MOTE_RANGE);
      }
      attribute.needsUpdate = true;
    }
  }

  dispose() {
    for (const body of this._staticBodies) this.engine.physicsWorld.removeBody(body);
    this._staticBodies.length = 0;
    this.chunkManager.dispose();
    this.engine.scene.remove(this.group);
  }

  /**
   * ШАГ 4: стартовый лут. Два светящихся пикапа возле спавна.
   */
  _spawnLootPickups() {
    const drops = [
      { id: 'flamingo_hammer', name: 'Фламинго-молот', color: 0xff77aa },
      { id: 'straitjacket', name: 'Смирительная рубашка', color: 0xe8dcc8 },
    ];

    for (const drop of drops) {
      const angle = this.random() * Math.PI * 2;
      const distance = 7 + this.random() * 6;
      const solidDrop = this.chunkManager.findSolidGround(
        this.playerSpawn.x + Math.cos(angle) * distance,
        this.playerSpawn.z + Math.sin(angle) * distance,
      );
      const x = solidDrop.x;
      const z = solidDrop.z;
      const groundY = solidDrop.y;

      const group = new THREE.Group();
      group.name = `Loot: ${drop.id}`;

      if (drop.id === 'flamingo_hammer') {
        const neck = new THREE.Mesh(
          new THREE.TorusGeometry(0.22, 0.045, 5, 8, Math.PI * 1.1),
          new THREE.MeshBasicMaterial({ color: drop.color }),
        );
        const head = new THREE.Mesh(
          new THREE.BoxGeometry(0.2, 0.14, 0.26),
          new THREE.MeshBasicMaterial({ color: 0xffb7d2 }),
        );
        head.position.set(0.2, 0.16, 0);
        group.add(neck, head);
      } else {
        const bundle = new THREE.Mesh(
          new THREE.BoxGeometry(0.44, 0.28, 0.34),
          new THREE.MeshBasicMaterial({ color: drop.color }),
        );
        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(0.47, 0.06, 0.37),
          new THREE.MeshBasicMaterial({ color: 0x4a3040 }),
        );
        const strap2 = strap.clone();
        strap.position.y = 0.05;
        strap2.rotation.y = Math.PI / 2;
        strap2.scale.set(0.78, 1, 1.32);
        strap2.position.y = -0.04;
        group.add(bundle, strap, strap2);
      }

      const light = new THREE.PointLight(drop.color, 5, 6.5, 2);
      light.position.y = 0.35;
      group.add(light);

      const baseY = groundY + 0.55;
      group.position.set(x, baseY, z);
      this.group.add(group);

      this.lootPickups.push({
        id: drop.id,
        name: drop.name,
        group,
        light,
        baseY,
        phase: this.random() * Math.PI * 2,
      });
    }
  }

  /**
   * П.7 ПРАВИЛО ДВУХ ОРУЖИЙ: выбросить предмет в мир рядом с точкой (x, z).
   * Используется, когда игрок находит новый клинок, а слот «особого» оружия
   * уже занят, — старый не пропадает в никуда, а ждёт под ногами светящимся
   * свёртком. Пикап полностью совместим с findNearestLootPickup/removeLootPickup.
   */
  dropLootAt(x, z, itemId) {
    const item = ITEMS[itemId];
    const name = item?.name ?? itemId;
    const color = WEAPON_TINTS[itemId] ?? 0xd8c9e8;

    const solid = this.chunkManager.findSolidGround(x, z);

    const group = new THREE.Group();
    group.name = `Loot: ${itemId}`;

    // Свёрток-«сюртук»: скрученная ткань, перетянутая ремешком, сверху —
    // осколок зеркала, подсказывающий, что внутри именно клинок.
    const bundle = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.26, 0.36),
      new THREE.MeshBasicMaterial({ color: 0x3a3048 }),
    );
    const strap = new THREE.Mesh(
      new THREE.BoxGeometry(0.53, 0.07, 0.39),
      new THREE.MeshBasicMaterial({ color }),
    );
    strap.position.y = 0.02;
    const glint = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, 0.1),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    );
    glint.rotation.x = -Math.PI / 2;
    glint.position.y = 0.16;
    group.add(bundle, strap, glint);

    const light = new THREE.PointLight(color, 6, 7, 2);
    light.position.y = 0.4;
    group.add(light);

    const baseY = solid.y + 0.5;
    group.position.set(solid.x, baseY, solid.z);
    this.group.add(group);

    const pickup = {
      id: itemId,
      name,
      group,
      light,
      baseY,
      phase: this.random() * Math.PI * 2,
    };
    this.lootPickups.push(pickup);
    return pickup;
  }

  /** Ближайший пикап в радиусе maxDistance от позиции игрока (или null). */
  findNearestLootPickup(position, maxDistance = 2) {
    let best = null;
    let bestDistanceSq = maxDistance * maxDistance;
    for (let i = 0; i < this.lootPickups.length; i += 1) {
      const pickup = this.lootPickups[i];
      const dx = pickup.group.position.x - position.x;
      const dz = pickup.group.position.z - position.z;
      const distanceSq = dx * dx + dz * dz;
      if (distanceSq < bestDistanceSq && Math.abs(pickup.baseY - position.y) < 4) {
        best = pickup;
        bestDistanceSq = distanceSq;
      }
    }
    return best;
  }

  /** Подобранный предмет исчезает из мира с полной уборкой GPU-ресурсов. */
  removeLootPickup(pickup) {
    const index = this.lootPickups.indexOf(pickup);
    if (index === -1) return;
    this.lootPickups.splice(index, 1);
    this.group.remove(pickup.group);
    pickup.group.traverse((object) => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) object.material.dispose();
    });
  }

  _addLighting() {
    this.hemiLight = new THREE.HemisphereLight(0x7a3df0, 0x18c9a7, 3.2);
    this.engine.scene.add(this.hemiLight);
    this.sunLight = new THREE.DirectionalLight(0xffd2ee, 2.4);
    this.sunLight.position.set(-40, 60, 20);
    this.engine.scene.add(this.sunLight);
    this._thunderFlash = 0;
  }

  /**
   * «Кровавый Пепел»: 220 квадратных частиц (Points без текстуры — идеальный
   * PSX-квадрат), красно-чёрная палитра через vertexColors. Кочуют за игроком
   * тем же wrapOffset, что и мошки, но падают по диагонали — ветер несёт
   * листву. Видимость управляется биомом в update() (Плачущий Лес).
   */
  _createBloodLeaves() {
    const count = 220;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const velocities = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const o = i * 3;
      positions[o] = (this.random() * 2 - 1) * LEAF_RANGE;
      positions[o + 1] = this.random() * 14 - 3;
      positions[o + 2] = (this.random() * 2 - 1) * LEAF_RANGE;
      // Палитра: 60% запёкшаяся кровь, 25% алый, 15% почти чёрный пепел.
      const tint = this.random();
      if (tint < 0.6) { colors[o] = 0.55; colors[o + 1] = 0.08; colors[o + 2] = 0.1; }
      else if (tint < 0.85) { colors[o] = 0.85; colors[o + 1] = 0.16; colors[o + 2] = 0.18; }
      else { colors[o] = 0.1; colors[o + 1] = 0.06; colors[o + 2] = 0.08; }
      // Диагональное падение: постоянный ветер + личная скорость.
      velocities[o] = 1.1 + this.random() * 0.8;        // ветер по +X
      velocities[o + 1] = -(1.0 + this.random() * 1.2); // вниз
      velocities[o + 2] = 0.5 + this.random() * 0.6;    // и по +Z
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size: 0.15,
      vertexColors: true,
      transparent: true,
      opacity: 0.0,       // проявляется только в Плачущем Лесу
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false; // облако всегда вокруг камеры
    this.group.add(points);
    this.bloodLeaves = { geometry, material, velocities };
  }

  _createPoisonMotes() {
    const count = 130;
    const positions = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
      const offset = index * 3;
      positions[offset] = (this.random() * 2 - 1) * MOTE_RANGE;
      positions[offset + 1] = this.random() * 7.2;
      positions[offset + 2] = (this.random() * 2 - 1) * MOTE_RANGE;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions.slice(), 3));
    const material = new THREE.PointsMaterial({
      color: 0xbe75d8,
      size: 0.1,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    this.group.add(points);
    this.motes = { geometry, basePositions: positions };
  }

  _createMistWisps() {
    const mistTexture = this.engine.createPixelTexture(16, 16, (ctx, width, height) => {
      ctx.clearRect(0, 0, width, height);
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const dx = (x - 7.5) / 7.5;
          const dy = (y - 7.5) / 7.5;
          const distance = dx * dx + dy * dy;
          if (distance < 1 && (x * 3 + y * 5) % 4 !== 0) {
            ctx.fillStyle = distance < 0.3 ? 'rgba(201, 117, 239, 0.32)' : 'rgba(143, 82, 180, 0.13)';
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    });
    const mistMaterial = new THREE.SpriteMaterial({
      map: mistTexture,
      color: 0xc17cdb,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    for (let index = 0; index < 8; index += 1) {
      const sprite = new THREE.Sprite(mistMaterial.clone());
      const size = 2.1 + this.random() * 2.8;
      sprite.scale.set(size, size * (0.6 + this.random() * 0.35), 1);
      sprite.material.opacity = 0.08 + this.random() * 0.12;
      this.group.add(sprite);
      this.mistWisps.push({
        sprite,
        baseX: (this.random() * 2 - 1) * WISP_RANGE,
        baseZ: (this.random() * 2 - 1) * WISP_RANGE,
        baseY: 1.2 + this.random() * 4.3,
        drift: 0.5 + this.random() * 1.1,
        speed: 0.12 + this.random() * 0.18,
        opacity: 0.08 + this.random() * 0.12,
        phase: this.random() * Math.PI * 2,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // НАКАТ: МОРЕ БЕЗДНЫ, НЕБЕСНЫЕ ДИКОВИНЫ, ДОСТОПРИМЕЧАТЕЛЬНОСТИ, МАЯК
  // ---------------------------------------------------------------------------

  /** Мягкая частица-клякса: процедурная текстура, ноль внешних ассетов. */
  _makeSoftTexture(rgb, alpha = 0.55) {
    return this.engine.createPixelTexture(32, 32, (ctx) => {
      const g = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
      g.addColorStop(0, `rgba(${rgb},${alpha})`);
      g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.45})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 32, 32);
    });
  }

  /**
   * МОРЕ БЕЗДНЫ: над пропастью кипит светящийся туман. Обрыв острова больше
   * не упирается в пустоту — внизу медленно кружат кляксы-светляки. Море
   * одно на весь мир и просто следует за игроком (дешевле некуда).
   */
  _createAbyssSea() {
    const group = new THREE.Group();
    group.name = 'Abyss Sea';
    const tex = this._makeSoftTexture('190,120,235', 0.5);
    const mat = new THREE.SpriteMaterial({
      map: tex, transparent: true, opacity: 0.62,
      depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const motes = [];
    for (let i = 0; i < 14; i += 1) {
      const sprite = new THREE.Sprite(mat);
      const s = 26 + this.random() * 40;
      sprite.scale.set(s, s * 0.55, 1);
      sprite.position.set((this.random() * 2 - 1) * 120, -7 - this.random() * 7, (this.random() * 2 - 1) * 120);
      group.add(sprite);
      motes.push({
        sprite,
        baseX: sprite.position.x, baseZ: sprite.position.z, baseY: sprite.position.y,
        phase: this.random() * Math.PI * 2,
        speed: 0.05 + this.random() * 0.09,
        drift: 12 + this.random() * 22,
      });
    }
    this.group.add(group);
    this._seaMotes = motes;
    this._abyssSea = { group, material: mat };
  }

  _updateAbyssSea(playerPosition, biomeId) {
    if (!this._seaMotes) return;
    const atmo = BIOME_ATMO[biomeId] ?? BIOME_ATMO[0];
    this._abyssSea.material.color.setHex(atmo.sea);
    this._abyssSea.group.position.x = playerPosition.x;
    this._abyssSea.group.position.z = playerPosition.z;
    for (let i = 0; i < this._seaMotes.length; i += 1) {
      const m = this._seaMotes[i];
      const a = this.time * m.speed + m.phase;
      m.sprite.position.x = m.baseX + Math.cos(a) * m.drift;
      m.sprite.position.z = m.baseZ + Math.sin(a * 0.83) * m.drift;
      m.sprite.position.y = m.baseY + Math.sin(a * 1.37) * 1.6;
    }
  }

  /** Единый материал-силуэт диковин: темнее неба, лёгкий эмиссив цвета глаза. */
  _skyMats(def) {
    // БАГ-ФИКС №27: transparent — кросс-фейд биомов гасит/поднимает opacity.
    return {
      body: new THREE.MeshLambertMaterial({ color: def.color, flatShading: true, emissive: def.glow, emissiveIntensity: 0.14, transparent: true }),
      glow: new THREE.MeshBasicMaterial({ color: def.glow, transparent: true }),
    };
  }

  /**
   * НЕБЕСНЫЕ ДИКОВИНЫ: над каждым биомом дрейфуют свои гиганты.
   * Пустоши — медузы-колокола; Лес — плачущие головы; Часы — золотые кольца
   * со стрелками; Кристаллы — призмы-спутники; Болото — светляки-куполы;
   * Фронтир — летающие руины с тлеющими окнами. Всё силуэтами в тумане, по
   * круговым орбитам вокруг игрока — мир кажется необъятным, а стоит это
   * копейки (Lambert, до 5 тел на биом).
   */
  _createSkyWonders() {
    this.skyWonders.length = 0;
    for (let biomeId = 0; biomeId < SKY_WONDER_DEFS.length; biomeId += 1) {
      const def = SKY_WONDER_DEFS[biomeId];
      const holder = new THREE.Group();
      holder.name = `SkyWonders_${biomeId}`;
      holder.visible = false;
      const orbits = [];
      for (let i = 0; i < def.count; i += 1) {
        const size = def.size[0] + this.random() * (def.size[1] - def.size[0]);
        const mesh = this._buildSkyWonderMesh(def, size);
        holder.add(mesh);
        orbits.push({
          mesh,
          radius: def.radius[0] + this.random() * (def.radius[1] - def.radius[0]),
          height: def.height[0] + this.random() * (def.height[1] - def.height[0]),
          phase: (i / def.count) * Math.PI * 2 + this.random() * 0.9,
          speed: def.speed * (0.75 + this.random() * 0.5) * (this.random() < 0.5 ? 1 : -1),
          spin: 0.08 + this.random() * 0.2,
          bob: 1.2 + this.random() * 2.4,
        });
      }
      this.group.add(holder);
      // БАГ-ФИКС №27: для кросс-фейда собираем материалы гигантов один раз.
      const mats = [];
      holder.traverse((o) => { if (o.material) { o.material.opacity = 0; mats.push(o.material); } });
      this.skyWonders.push({ holder, orbits, mats, fade: 0, _applied: -1 });
    }
    // Стартовый биом не должен «материализоваться из ниоткуда»: ему fade=1.
    const startBiome = Math.max(0, Math.min(SKY_WONDER_DEFS.length - 1, this.currentBiomeId ?? 0));
    const startSet = this.skyWonders[startBiome];
    if (startSet) {
      startSet.fade = 1;
      for (const m of startSet.mats) m.opacity = 1;
    }
  }

  _buildSkyWonderMesh(def, size) {
    const mats = this._skyMats(def);
    const g = new THREE.Group();
    if (def.kind === 'medusa') {
      // Колокол-медуза: полусфера + юбка + длинные щупальца.
      const dome = new THREE.Mesh(new THREE.SphereGeometry(size, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.55), mats.body);
      const skirt = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.98, size * 0.55, size * 0.8, 10, 1, true), mats.body);
      skirt.position.y = -size * 0.38;
      g.add(dome, skirt);
      for (let i = 0; i < 4; i += 1) {
        const tent = new THREE.Mesh(new THREE.CylinderGeometry(size * 0.05, size * 0.015, size * 1.7, 4), mats.glow);
        const a = (i / 4) * Math.PI * 2;
        tent.position.set(Math.cos(a) * size * 0.45, -size * 1.35, Math.sin(a) * size * 0.45);
        g.add(tent);
      }
      const heart = new THREE.Mesh(new THREE.SphereGeometry(size * 0.28, 6, 5), mats.glow);
      heart.position.y = -size * 0.1;
      g.add(heart);
    } else if (def.kind === 'head') {
      // Плачущая голова: каменный череп с пустыми светящимися глазницами.
      const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), mats.body);
      skull.scale.set(1, 1.15, 0.9);
      const jaw = new THREE.Mesh(new THREE.BoxGeometry(size * 0.8, size * 0.42, size * 0.7), mats.body);
      jaw.position.set(0, -size * 0.75, size * 0.12);
      const eyeGeo = new THREE.BoxGeometry(size * 0.2, size * 0.26, size * 0.1);
      const eyeL = new THREE.Mesh(eyeGeo, mats.glow);
      eyeL.position.set(-size * 0.3, size * 0.12, size * 0.78);
      const eyeR = eyeL.clone();
      eyeR.position.x = size * 0.3;
      const tear = new THREE.Mesh(new THREE.BoxGeometry(size * 0.08, size * 0.9, size * 0.06), mats.glow);
      tear.position.set(-size * 0.3, -size * 0.42, size * 0.8);
      g.add(skull, jaw, eyeL, eyeR, tear);
    } else if (def.kind === 'ring') {
      // Золотое кольцо-циферблат: вращается само, стрелки — быстрее.
      const ring = new THREE.Mesh(new THREE.TorusGeometry(size, size * 0.09, 6, 24), mats.body);
      ring.rotation.x = Math.PI / 2 + 0.3;
      const handA = new THREE.Mesh(new THREE.BoxGeometry(size * 0.08, size * 0.9, size * 0.08), mats.glow);
      handA.position.y = size * 0.45;
      const handB = new THREE.Mesh(new THREE.BoxGeometry(size * 0.06, size * 0.62, size * 0.06), mats.glow);
      handB.position.y = size * 0.31;
      const hub = new THREE.Group();
      hub.add(handA, handB);
      handA.rotation.y = 0; handB.rotation.y = Math.PI / 2;
      g.add(ring, hub);
      g.userData.hub = hub;
    } else if (def.kind === 'prism') {
      // Призма и её спутники.
      const big = new THREE.Mesh(new THREE.OctahedronGeometry(size, 0), mats.body);
      g.add(big);
      for (let i = 0; i < 3; i += 1) {
        const sat = new THREE.Mesh(new THREE.OctahedronGeometry(size * 0.22, 0), mats.glow);
        const a = (i / 3) * Math.PI * 2;
        sat.position.set(Math.cos(a) * size * 1.5, Math.sin(a * 2) * size * 0.4, Math.sin(a) * size * 1.5);
        g.add(sat);
      }
    } else if (def.kind === 'pod') {
      // Светляк-купол болота: низкий и шустрый.
      const pod = new THREE.Mesh(new THREE.SphereGeometry(size, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), mats.body);
      const fire = new THREE.Mesh(new THREE.SphereGeometry(size * 0.4, 6, 5), mats.glow);
      fire.position.y = -size * 0.1;
      g.add(pod, fire);
    } else {
      // ruin: парящий обломок крепости с тлеющими окнами.
      const keep = new THREE.Mesh(new THREE.BoxGeometry(size, size * 1.4, size * 0.8), mats.body);
      const towerA = new THREE.Mesh(new THREE.BoxGeometry(size * 0.34, size * 2.1, size * 0.34), mats.body);
      towerA.position.set(-size * 0.4, size * 0.4, 0);
      const towerB = new THREE.Mesh(new THREE.BoxGeometry(size * 0.28, size * 1.5, size * 0.28), mats.body);
      towerB.position.set(size * 0.42, size * 0.15, size * 0.18);
      const towerC = new THREE.Mesh(new THREE.BoxGeometry(size * 0.22, size * 0.9, size * 0.22), mats.body);
      towerC.position.set(size * 0.05, size * 0.95, -size * 0.28);
      g.add(keep, towerA, towerB, towerC);
      for (let i = 0; i < 5; i += 1) {
        const win = new THREE.Mesh(new THREE.BoxGeometry(size * 0.07, size * 0.12, size * 0.02), mats.glow);
        win.position.set((this.random() - 0.5) * size * 0.8, (this.random() - 0.4) * size * 1.2, size * 0.41);
        g.add(win);
      }
    }
    return g;
  }

  _updateSkyWonders(playerPosition, biomeId, delta = 0.016) {
    for (let b = 0; b < this.skyWonders.length; b += 1) {
      const set = this.skyWonders[b];
      // БАГ-ФИКС №27: смена стаи — КРОСС-ФЕЙД ~2.8 с (был visible = активен?
      // мгновенный «поп» всех гигантов на границе биома — глаз ловил скачок).
      const target = b === biomeId ? 1 : 0;
      set.fade += (target - set.fade) * Math.min(1, delta * 0.6);
      if (set.fade < 0.005 && target === 0) { set.fade = 0; set.holder.visible = false; continue; }
      set.holder.visible = true;
      if (Math.abs(set.fade - set._applied) > 0.004) {
        set._applied = set.fade;
        for (const m of set.mats) m.opacity = set.fade;
      }
      for (let i = 0; i < set.orbits.length; i += 1) {
        const o = set.orbits[i];
        const a = this.time * o.speed + o.phase;
        o.mesh.position.set(
          playerPosition.x + Math.cos(a) * o.radius,
          playerPosition.y + o.height + Math.sin(this.time * 0.23 + o.phase) * o.bob,
          playerPosition.z + Math.sin(a) * o.radius,
        );
        o.mesh.rotation.y += o.spin * 0.016;
        if (o.mesh.userData.hub) o.mesh.userData.hub.rotation.y += o.spin * 0.11;
        if (SKY_WONDER_DEFS[b].kind === 'medusa') o.mesh.rotation.z = Math.sin(this.time * 0.4 + o.phase) * 0.14;
      }
    }
  }

  /**
   * МАЯК ЦЕЛИ: золотой столб света над целью текущей задачи, виден сквозь
   * туман на любом расстоянии (fog: false). main.js двигает setBeaconTarget.
   */
  _createQuestBeacon() {
    const group = new THREE.Group();
    group.name = 'Quest Beacon';
    group.visible = false;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.5, 0.85, 42, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffd27a, transparent: true, opacity: 0.66,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      }),
    );
    pillar.position.y = 21;
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85, 0),
      new THREE.MeshBasicMaterial({ color: 0xffe8b0, fog: false }),
    );
    diamond.position.y = 6.4;
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }),
    );
    core.position.y = 6.4;
    const tex = this._makeSoftTexture('255,215,140', 0.8);
    const flare = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    flare.scale.set(7, 7, 1);
    flare.position.y = 6.4;
    group.add(pillar, diamond, core, flare);
    this.group.add(group);
    this._beacon = { group, diamond, core, flare, pillar };
  }

  /** main: world.setBeaconTarget(x, y, z) / без аргументов — скрыть. */
  setBeaconTarget(x, y, z) {
    if (!this._beacon) return;
    if (x === null || x === undefined) {
      this._beacon.group.visible = false;
      return;
    }
    this._beacon.group.visible = true;
    this._beacon.group.position.set(x, y, z);
  }

  _updateQuestBeacon() {
    if (!this._beacon || !this._beacon.group.visible) return;
    const pulse = 0.5 + Math.sin(this.time * 3.2) * 0.16;
    this._beacon.pillar.material.opacity = pulse;
    this._beacon.diamond.rotation.y += 0.02;
    this._beacon.diamond.position.y = 6.4 + Math.sin(this.time * 1.7) * 0.5;
    this._beacon.core.position.y = this._beacon.diamond.position.y;
    this._beacon.flare.position.y = this._beacon.diamond.position.y;
    const s = 6.4 + Math.sin(this.time * 2.3) * 1.1;
    this._beacon.flare.scale.set(s, s, 1);
  }

  /**
   * ДОСТОПРИМЕЧАТЕЛЬНОСТИ: родник свободы у спавна + по одному центру
   * притяжения на биом (кроме стартового). Каждая — POI на карте и якорь
   * лута: рядом сундук (лут по биому) и уютный очаг-передышка. Кристалл,
   * Болото и Фронтир получают и постоянных жителей (loreSpots).
   */
  _placeLandmarks() {
    // БАГ-ФИКС №3: лямбды раньше объявлялись как (g) => this._bX(g) и ТЕРЯЛИ
    // второй аргумент (ground) — все билдеры получали p === undefined, а их
    // guard «if (p)» молча пропускал создание ВСЕХ коллайдеров. Постройки
    // снова призрачными не станут: ground передаётся честно.
    // БАГ-ФИКС №5: дистанции подняты до колец, где биом РЕАЛЬНО существует
    // (замер по сиду: часы 165+, кристалл 195+, болото 145+, пепел 170+).
    // Раньше 4 из 6 построек никогда не находили свою провинцию и слепо
    // падали по fallback'у в чужой биом вместе со своими жителями.
    const defs = [
      { key: 'umbrellaShelter', label: 'Приют Зонтиков', biome: -1, dist: [8, 13], build: (g, p) => this._bUmbrellaShelter(g, p), haven: true, npc: null },
      { key: 'motherSilicon', label: 'Кремниевая Матка', biome: 3, dist: [200, 320], build: (g, p) => this._bMotherSilicon(g, p), haven: true, npc: 'crystalSeer' },
      { key: 'witchHut', label: 'Избушка на Пьедестале', biome: 4, dist: [150, 300], build: (g, p) => this._bWitchHut(g, p), haven: true, npc: 'bogWitch' },
      { key: 'emberFort', label: 'Угольный Форт', biome: 5, dist: [180, 320], build: (g, p) => this._bEmberFort(g, p), haven: true, npc: 'ashenPilgrim' },
      { key: 'weepingRotunda', label: 'Плачущая Ротонда', biome: 1, dist: [40, 150], build: (g, p) => this._bWeepingRotunda(g, p), haven: false, npc: null },
      { key: 'clockCourt', label: 'Двор Сломанных Курантов', biome: 2, dist: [170, 360], build: (g, p) => this._bClockCourt(g, p), haven: false, npc: null },
    ];
    for (const def of defs) {
      const key = `landmark_${def.key}`;
      if (this.interactables.some((e) => e.id === key)) continue;
      const spot = def.biome >= 0
        ? this._findLoreSpot(def.biome, def.dist[0], def.dist[1])
        : this._findLoreSpot(-1, def.dist[0], def.dist[1]);
      const ground = this.chunkManager.findSolidGround(spot.x, spot.z);
      const group = new THREE.Group();
      group.position.set(ground.x, ground.y, ground.z);
      group.name = def.label;
      this.group.add(group);
      def.build(group, ground);
      this.pois.push({ id: key, type: 'landmark', x: ground.x, z: ground.z, label: def.label });
      if (def.npc) {
        this.loreSpots[def.npc] = { x: ground.x + 2.6, y: ground.y, z: ground.z + 1.8 };
      }
      // Сундук-схрон у порога: лут привязан к постройке, а не разбросан.
      const chestGround = this.chunkManager.findSolidGround(ground.x - 2.4, ground.z - 1.6);
      const chest = this._buildLandmarkChest(chestGround, biomeOfGround(this, chestGround));
      this._registerInteractable({
        kind: 'chest', id: `chest_${def.key}`, label: `Схрон «${def.label}»`,
        x: chestGround.x, y: chestGround.y + 0.4, z: chestGround.z,
        radius: 2.4, group: chest,
      });
      if (def.haven) {
        const havenGround = this.chunkManager.findSolidGround(ground.x + 1.8, ground.z - 2.6);
        const haven = this._buildHavenVisual(havenGround);
        this._registerInteractable({
          kind: 'haven', id: `haven_${def.key}`, label: 'Уютный очаг — отдохнуть (10 сек)',
          x: havenGround.x, y: havenGround.y, z: havenGround.z,
          radius: 2.8, group: haven,
        });
      }
    }
  }

  /** Мини-сундук для достопримечательностей: ларец + сердце в клетке стиля. */
  _buildLandmarkChest(ground, biomeId) {
    const atmo = BIOME_ATMO[biomeId] ?? BIOME_ATMO[0];
    const group = new THREE.Group();
    group.position.set(ground.x, ground.y, ground.z);
    const wood = new THREE.MeshLambertMaterial({ color: 0x4a3524, flatShading: true });
    const trim = new THREE.MeshBasicMaterial({ color: atmo.groundD ?? atmo.sea });
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.6), wood);
    base.position.y = 0.35;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.22, 0.64), wood);
    lid.position.y = 0.7;
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.1, 0.2), trim);
    band.position.y = 0.58;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), new THREE.MeshBasicMaterial({ color: atmo.sea }));
    gem.position.set(0, 0.62, 0.33);
    group.add(base, lid, band, gem);
    this.group.add(group);
    // КОЛЛИЗИЯ: ларец — осязаемый ящик, а не призрак.
    this._addStaticBox(ground.x, ground.y + 0.42, ground.z, 1.0, 0.85, 0.72);
    return group;
  }

  /** Очаг-передышка: кострище с вечным угольком (визуал; логика сна — haven). */
  _buildHavenVisual(ground) {
    const group = new THREE.Group();
    group.position.set(ground.x, ground.y, ground.z);
    const stone = new THREE.MeshLambertMaterial({ color: 0x3c3244, flatShading: true });
    const ember = new THREE.MeshBasicMaterial({ color: 0xffb46b });
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const rock = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 0.2), stone);
      rock.position.set(Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55);
      rock.rotation.y = a;
      group.add(rock);
    }
    const coal = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), ember);
    coal.position.y = 0.14;
    const logA = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.7, 5), stone);
    logA.rotation.z = Math.PI / 2; logA.rotation.y = 0.5; logA.position.y = 0.12;
    const logB = logA.clone(); logB.rotation.y = -0.6;
    const light = new THREE.PointLight(0xffa05a, 5, 6, 2);
    light.position.y = 0.7;
    group.add(coal, logA, logB, light);
    this.group.add(group);
    // КОЛЛИЗИЯ: кострище — низкий невысокий брус; ступить на него можно,
    // насквозь пройти — нет. Уютное место отдыха перестало быть призрачным.
    this._addStaticBox(ground.x, ground.y + 0.14, ground.z, 0.95, 0.28, 0.95);
    return group;
  }

  // --- Строители достопримечательностей (Lambert, копеечные по геометрии) ---

  _bUmbrellaShelter(g, p) {
    const pole = new THREE.MeshLambertMaterial({ color: 0x5a4a6a, flatShading: true });
    const cloth = new THREE.MeshLambertMaterial({ color: 0x8a3a9a, flatShading: true, side: THREE.DoubleSide });
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      const h = 2.2 + this.random() * 1.6;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, h, 5), pole);
      stem.position.set(Math.cos(a) * 2.2, h / 2, Math.sin(a) * 2.2);
      stem.rotation.z = (this.random() - 0.5) * 0.3;
      const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.0 + this.random() * 0.5, 0.5, 7), cloth);
      canopy.position.set(stem.position.x, h + 0.2, stem.position.z);
      g.add(stem, canopy);
      // КОЛЛИЗИЯ: каждый «ствол-зонт» тонкий, но существенный.
      if (p) this._addStaticBox(p.x + stem.position.x, p.y + h / 2, p.z + stem.position.z, 0.24, h, 0.24);
    }
    const mat = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.1, 10), new THREE.MeshLambertMaterial({ color: 0x352a40, flatShading: true }));
    mat.position.y = 0.05;
    g.add(mat);
  }

  _bMotherSilicon(g, p) {
    const body = new THREE.MeshLambertMaterial({ color: 0x7aa8c8, flatShading: true, emissive: 0x2a4a6a, emissiveIntensity: 0.3 });
    const glowM = new THREE.MeshBasicMaterial({ color: 0xd8f4ff });
    const mother = new THREE.Mesh(new THREE.OctahedronGeometry(2.6, 0), body);
    mother.position.y = 3.4;
    g.add(mother);
    // КОЛЛИЗИЯ: монолит Матки — главный блок постройки.
    // БАГ-ФИКС №4: октаэдр r=2.6 (полуширина 2.6 м), а бокс был 3.1x3.1 —
    // игрок доходил до середины грани «внутри камня». Ширина приведена
    // к визуалу (4.8x4.8: чуть щедрый срез кристалла).
    if (p) this._addStaticBox(p.x, p.y + 2.9, p.z, 4.8, 5.8, 4.8);
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * Math.PI * 2;
      const child = new THREE.Mesh(new THREE.OctahedronGeometry(0.5 + this.random() * 0.4, 0), glowM);
      child.position.set(Math.cos(a) * 3.2, 0.8 + this.random() * 0.8, Math.sin(a) * 3.2);
      g.add(child);
    }
    const light = new THREE.PointLight(0x9ad2ff, 8, 14, 2);
    light.position.y = 3.5;
    g.add(light);
  }

  _bWitchHut(g, p) {
    const wood = new THREE.MeshLambertMaterial({ color: 0x2e2418, flatShading: true });
    const roofM = new THREE.MeshLambertMaterial({ color: 0x3d5a34, flatShading: true });
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.7, 1.6, 7), new THREE.MeshLambertMaterial({ color: 0x27401f, flatShading: true }));
    ped.position.y = 0.8;
    const hut = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.7, 2.0), wood);
    hut.position.y = 2.45;
    // КОЛЛИЗИИ: пьедестал и сама избушка (до неё можно докрутиться камерой).
    if (p) {
      this._addStaticBox(p.x, p.y + 0.8, p.z, 2.5, 1.6, 2.5);
      this._addStaticBox(p.x, p.y + 2.45, p.z, 2.4, 1.7, 2.0);
    }
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.4, 4), roofM);
    roof.position.y = 3.95;
    roof.rotation.y = Math.PI / 4;
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.06), new THREE.MeshBasicMaterial({ color: 0xaaff8a }));
    win.position.set(0.6, 2.4, 1.02);
    const legA = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.05, 1.4, 5), wood);
    legA.position.set(-0.9, 0.9, 0.6); legA.rotation.z = 0.5;
    const legB = legA.clone(); legB.position.set(0.9, 0.9, -0.5); legB.rotation.z = -0.4;
    g.add(ped, hut, roof, win, legA, legB);
    const light = new THREE.PointLight(0x8aff6a, 5, 9, 2);
    light.position.y = 2.6;
    g.add(light);
  }

  _bEmberFort(g, p) {
    const dark = new THREE.MeshLambertMaterial({ color: 0x241a1c, flatShading: true });
    const emberM = new THREE.MeshBasicMaterial({ color: 0xff8a4a });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.4, 0.5), dark);
    wall.position.y = 0.7;
    const wall2 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.2, 3.4), dark);
    wall2.position.set(-2.0, 0.6, -1.3);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.4, 1.1), dark);
    tower.position.set(1.7, 1.7, -1.6);
    const tower2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.2, 0.8), dark);
    tower2.position.set(-1.9, 1.1, 1.0);
    g.add(wall, wall2, tower, tower2);
    // КОЛЛИЗИИ: стены и башни форта — каждому блоку по телу.
    if (p) {
      this._addStaticBox(p.x + 0, p.y + 0.7, p.z + 0, 4.4, 1.4, 0.5);
      this._addStaticBox(p.x - 2.0, p.y + 0.6, p.z - 1.3, 0.5, 1.2, 3.4);
      this._addStaticBox(p.x + 1.7, p.y + 1.7, p.z - 1.6, 1.1, 3.4, 1.1);
      this._addStaticBox(p.x - 1.9, p.y + 1.1, p.z + 1.0, 0.8, 2.2, 0.8);
    }
    for (let i = 0; i < 6; i += 1) {
      const emberWin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.2, 0.05), emberM);
      emberWin.position.set(1.7 + (this.random() - 0.5) * 0.8, 0.6 + this.random() * 2.6, -1.03);
      g.add(emberWin);
    }
    const brazier = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), emberM);
    brazier.position.set(0, 0.35, 0.4);
    g.add(brazier);
    const light = new THREE.PointLight(0xff8a4a, 7, 12, 2);
    light.position.y = 1.6;
    g.add(light);
  }

  _bWeepingRotunda(g, p) {
    const stone = new THREE.MeshLambertMaterial({ color: 0x39524a, flatShading: true });
    const tearM = new THREE.MeshBasicMaterial({ color: 0x9affd8 });
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 2.8, 6), stone);
      col.position.set(Math.cos(a) * 2.6, 1.4, Math.sin(a) * 2.6);
      g.add(col);
      // КОЛЛИЗИЯ: колонна.
      if (p) this._addStaticBox(p.x + col.position.x, p.y + 1.4, p.z + col.position.z, 0.55, 2.8, 0.55);
    }
    const arch = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.28, 6, 18, Math.PI), stone);
    arch.position.y = 2.8;
    arch.rotation.z = 0;
    g.add(arch);
    const tearFount = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.6, 6), tearM);
    tearFount.position.y = 0.8;
    tearFount.rotation.x = Math.PI;
    g.add(tearFount);
    // КОЛЛИЗИЯ: купель слёз в центре ротонды.
    if (p) this._addStaticBox(p.x, p.y + 0.5, p.z, 0.85, 1.0, 0.85);
    const light = new THREE.PointLight(0x7affe0, 6, 11, 2);
    light.position.y = 2.4;
    g.add(light);
  }

  _bClockCourt(g, p) {
    const brass = new THREE.MeshLambertMaterial({ color: 0x8a6a3a, flatShading: true, emissive: 0x54381e, emissiveIntensity: 0.25 });
    const glowM = new THREE.MeshBasicMaterial({ color: 0xffd27a });
    for (let i = 0; i < 4; i += 1) {
      const a = (i / 4) * Math.PI * 2 + 0.3;
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.14, 12), brass);
      dial.position.set(Math.cos(a) * 2.4, 0.4 + (i % 2) * 0.8, Math.sin(a) * 2.4);
      dial.rotation.x = Math.PI / 2 + (this.random() - 0.5) * 0.7;
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.7, 0.05), glowM);
      hand.position.copy(dial.position);
      hand.rotation.z = this.random() * Math.PI;
      g.add(dial, hand);
      // КОЛЛИЗИЯ: вкопанный циферблат — массивная плита.
      if (p) this._addStaticBox(p.x + dial.position.x, p.y + 0.35 + (i % 2) * 0.4, p.z + dial.position.z, 1.5, 0.9, 1.5);
    }
    const broken = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.1, 1.6), brass);
    broken.position.y = 0.55;
    broken.rotation.z = 0.28;
    g.add(broken);
    // КОЛЛИЗИЯ: разбитый корпус курантов.
    if (p) this._addStaticBox(p.x, p.y + 0.55, p.z, 1.7, 1.1, 1.7);
    const light = new THREE.PointLight(0xffd27a, 6, 11, 2);
    light.position.y = 1.8;
    g.add(light);
  }
}

/** Локальный помощник: биом по координате земли (для окраски схронов). */
function biomeOfGround(world, ground) {
  return world.chunkManager.sampler.getBiomeId(ground.x, ground.z);
}
