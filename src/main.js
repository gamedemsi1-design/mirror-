// FILE: src/main.js
// Точка входа. Порядок кадра важен: сначала игрок и AI задают желаемые скорости,
// затем Cannon решает столкновения, и только после этого Three.js получает новые
// позиции для low-poly мешей и камеры.
//
// RPG-ПАНОПТИКОН: этот файл — единственный, кто знает ВСЕХ. Он связывает
// GameState (сохраняемое состояние), QuestManager (цели), DungeonSystem
// (подземелья), дружественных NPC (контекст диалогов) и мир.
//
// НАСЕЛЕНИЕ МИРА:
// - activeEnemies: патрули Красного Двора (точки спавна чанков) + союзники [G];
// - dialogueNpcs: Чеширский Скелет, Шляпники + 8 постоянных обитателей и святынь;
// - nemesis: Белый Кролик (Рассудок < 30) — крадёт время;
// - dungeons.active.enemies: гарнизоны и боссы подземелий.

import './style.css';
import { Engine } from './Engine.js';
// БАГ-ФИКС: RESOURCE_NAMES использовался в onChestOpened, но не импортировался —
// вскрытие клетки с краевым призом бросало бы ReferenceError.
import { World, BIOME_META, HARVEST_LABELS, RESOURCE_NAMES } from './World.js';
import { Player, ITEMS } from './Player.js';
import { EnemyNPC, DialogueNPC, HatterNPC, NemesisNPC } from './NPC.js';
import {
  ClockmakerNPC, WandererNPC, GardenerNPC, StoneNPC, ShamanNPC, HeraldNPC,
  NightHatterNPC, createDesireShrine, createTimeShrine, createTruthShrine,
  CrystalSeerNPC, BogWitchNPC, AshenPilgrimNPC, WanderingTraderNPC,
} from './NewNPC.js';
import { DUNGEONS, DungeonSystem, dungeonGateBlock } from './Dungeon.js';
import { UI } from './UI.js';
import { AudioManager } from './Audio.js';
import { GameState, savePayload, loadPayload, listSaves, peekSlotVersion, SAVE_VERSION, FACTIONS } from './GameState.js';
import { QuestManager, QUESTS } from './QuestSystem.js';
import { canLearnNext, SKILL_BRANCHES } from './Skills.js';
import { NG, loadEcho, saveEcho, stashCarry, takeCarry, Difficulty } from './NGPlus.js';
import { ParticleFX } from './Particles.js';
import { WeatherFX } from './WeatherFX.js';
import { t, setLang } from './Locale.js';
import * as THREE from 'three';

const mount = document.querySelector('#game-root');
const ui = new UI();
const engine = new Engine(mount);
const world = new World(engine);
world.generate();

// СПРИНТ 4: процедурный звук. Контекст создастся лениво при первом клике
// (focus-gate или canvas) — браузерная политика autoplay соблюдена.
const audio = new AudioManager();

// ----------------------------------------------------------------------------
// RPG: СОСТОЯНИЕ И КВЕСТЫ
// ----------------------------------------------------------------------------

const gs = new GameState();
const toast = (text, type) => ui.showToast(text, type);

// ----------------------------------------------------------------------------
// П.2+П.3 «КАРТИНКА»: GPU-частицы (Particles.js) и погодный слой (WeatherFX.js).
// Погода движком климата владеет World (gs.weather), а здесь она получает
// дождь/пепел/туманные банки/стеклянный ливень и кинематографичный грейд.
// ----------------------------------------------------------------------------
const particles = new ParticleFX(engine);
const weatherFX = new WeatherFX(engine, gs, particles, audio, world);
// Болид лёг рядом: стекло, звон, игрок богатеет на кристалл.
weatherFX.onGlassImpact = (x, z) => {
  const d = Math.hypot(player.body.position.x - x, player.body.position.z - z);
  if (d <= 10) {
    gs.addResource('crystals', 1);
    toast('Болид осыпался рядом — в пыли звенит кристалл (+1).', 'arcane');
    addShake(0.16);
  }
};

/** Репутация с тостами о смене порога (30/60/90). */
function changeReputation(faction, delta) {
  const result = gs.changeReputation(faction, delta);
  if (delta !== 0) {
    const sign = delta > 0 ? '+' : '';
    toast(`Репутация: ${FACTIONS[faction].name} ${sign}${delta} (итого ${result.value}).`, delta > 0 ? 'arcane' : 'hurt');
  }
  if (result.upTo) {
    toast(`«${result.upTo}» — новый ранг отношений с фракцией ${FACTIONS[faction].name}.`, 'arcane');
  }
  return result;
}

/** Достижение с тостом (gs.grantAchievement молчит). */
function grantAchievement(id) {
  const achieved = gs.grantAchievement(id);
  if (achieved) toast(`★ Достижение: «${achieved.name}». ${achieved.desc}`, 'arcane');
}

// ----------------------------------------------------------------------------
// П.9: ЗАЛ ЭХА. Сквозная (между забегами) галерея трофеев в localStorage:
// оружие, артефакты, концовки, встреченный бестиарий, число кругов NG+.
// ----------------------------------------------------------------------------
const LEGACY_KEY = 'mirror_prison_legacy';
function loadLegacy() {
  try {
    return { weapons: [], artifacts: [], endings: [], bestiary: [], cycles: 0, ...JSON.parse(localStorage.getItem(LEGACY_KEY) ?? '{}') };
  } catch { return { weapons: [], artifacts: [], endings: [], bestiary: [], cycles: 0 }; }
}
function saveLegacy(legacy) {
  try { localStorage.setItem(LEGACY_KEY, JSON.stringify(legacy)); } catch { /* приватный режим */ }
}
function recordLegacy(kind, value) {
  if (!value) return;
  const legacy = loadLegacy();
  if (!legacy[kind].includes(value)) {
    legacy[kind].push(value);
    saveLegacy(legacy);
  }
}

/** Выдать предмет по id + пересчитать статы (артефакты пассивны).
 *  П.7 ПРАВИЛО ДВУХ ОРУЖИЙ: перочинный нож — вечный базовый клинок, а «особое»
 *  оружие в карманах одно. Новое особое оружие сменяет старое: оно не сгорает,
 *  а падает под ноги светящимся сюртуком (world.dropLootAt) — можно вернуться. */
function giveItem(itemId) {
  if (!ITEMS[itemId]) return;
  if (!player.inventory.includes(itemId)) {
    const def = ITEMS[itemId];
    if (def.slot === 'weapon' && itemId !== 'butter_knife') {
      const old = player.inventory.find(
        (id) => ITEMS[id]?.slot === 'weapon' && id !== 'butter_knife',
      );
      if (old && old !== itemId) {
        player.inventory.splice(player.inventory.indexOf(old), 1);
        if (player.equippedWeapon === old) {
          player.equippedWeapon = 'butter_knife';
          player.updateEquipmentVisuals();
        }
        world.dropLootAt(
          player.body.position.x + 0.9,
          player.body.position.z + 0.5,
          old,
        );
        toast(`«${ITEMS[itemId].name}» сменил «${ITEMS[old].name}» — тот ждёт под ногами.`, 'hurt');
      }
    }
    player.inventory.push(itemId);
    // П.9: Зал Эха запоминает сталь и талисманы.
    if (ITEMS[itemId].slot === 'weapon') recordLegacy('weapons', itemId);
    if (ITEMS[itemId].slot === 'artifact') recordLegacy('artifacts', itemId);
  }
  player.recalculateStats();
  toast(`Получено: ${ITEMS[itemId].name}. [I] — карманы.`, 'arcane');
  if (ui.isInventoryOpen) ui.renderInventory(player);
}

/** Страница Дневника с автостартом квеста «Память Королевы» и достижением. */
function addDiaryPage(pageId) {
  if (!gs.addDiaryPage(pageId)) return;
  if (!gs.quests.queen_memory) quests.start('queen_memory', { silent: true });
  toast(`Найдена страница Дневника Королевы (${gs.diaryPages.length}/7). [J] — читать.`, 'arcane');
  audio.playChime?.(1.2);
  if (gs.diaryPages.length >= 7) grantAchievement('diarist');
}

const quests = new QuestManager(gs, {
  toast,
  onChanged: () => {
    if (ui.isJournalOpen) ui.renderJournal();
    ui.markWorldmapDirty();
  },
  onQuestComplete: () => audio.playStinger?.('quest'), // фраза-награда за финал цепочки
  applyRewards: (questDef) => {
    const rewards = questDef.rewards ?? {};
    for (const itemId of rewards.items ?? []) giveItem(itemId);
    for (const [res, amount] of Object.entries(rewards.resources ?? {})) gs.addResource(res, amount);
    for (const [faction, delta] of Object.entries(rewards.reputation ?? {})) changeReputation(faction, delta);
    if (rewards.diary) addDiaryPage(rewards.diary);
    player.recalculateStats();
  },
});

// Мейн-квесты Желания и Времени стартуют сами: журнал [J] подскажет направление.
quests.start('main_desire', { silent: true });
quests.start('main_time', { silent: true });

// ----------------------------------------------------------------------------

const player = new Player(engine, ui, { spawn: world.playerSpawn, audio });
player.setGameState(gs);
// П.6: батуты-грибы — игрок спрашивает у чанков, под ногами ли шляпка.
player.bounceProvider = (x, z) => world.chunkManager.findBouncePad(x, z);
// БАГ-ФИКС №32: аналитический fallback raycastWorld жил НЕПОДКЛЮЧЁННЫМ
// (terrainQuery = null навсегда) — луч снарядов/заземления промахивался
// сквозь Heightfield в полосах рёбер триангуляции, и «сгусток бездны»
// пролетал сквозь землю без вспышки. Теперь fallback знает рельеф.
// (В подземелье запрос молчит: его пол — честные боксы, ловит сам cannon.)
engine.terrainQuery = (x, z) => world.chunkManager.getHeightAt(x, z);
// ШАГИ ПО МАТЕРИАЛАМ: поверхность под ногами — карточные мосты = деревянный
// перестук, каждый биом звучит своим грунтом, подземелье — плитами.
const BIOME_FOOT_SURFACE = { 0: 'shroom', 1: 'grass', 2: 'metal', 3: 'crystal', 4: 'squelch', 5: 'ash' };
player.surfaceProvider = () => {
  if (dungeons.active) return 'dungeon';
  const x = player.body.position.x, z = player.body.position.z;
  const sampler = world.chunkManager.sampler;
  if (sampler.getHeight(x, z) < -5.0) {
    const bv = sampler.bridgeValue(x, z);
    if (bv > 0.44 && bv < 0.56) return 'wood'; // стоишь на карточных планках
  }
  return BIOME_FOOT_SURFACE[sampler.getBiomeId(x, z)] ?? 'stone';
};
// П.9: «голос» пишущейся машинки диалогов — короткий блип на букву.
ui.dialogueBlip = (pitch) => audio.playDialogueBlip(pitch);
// Пепельная склянка читает боевой список кадра через контекст (Player не
// знает о массивах main.js — та же изоляция, что у onChestOpened и ко).
player.itemContext = { getEnemies: () => combatEnemies };
// П.10: СОЧНОСТЬ БОЯ — Player докладывает об акцентах, main трясёт кадром
// и временем (hit-stop). Колбэк назначаем сразу, до первого контакта с болью.
player.onJuice = (kind) => combatJuice(kind);

// МЕХАНИКА ГРИБОВ: когда игрок съедает гриб, точка света навсегда покидает
// пул ChunkManager'а (переживает даже выгрузку/регенерацию чанка).
// RPG: гриб = еда (-25 голода) + квест Грибного шамана считает «крики».
player.onMushroomConsumed = (glow) => {
  world.chunkManager.consumeGlowPoint(glow);
  gs.hunger = Math.max(0, gs.hunger - 25);
  quests.notify('event', { tag: 'mushroom' });
  // П.3: гриб рассыпается светящейся крупой (цветовая пара — самой точке).
  particles.burst('spark', glow.x, glow.y - 2.9, glow.z, 9, {
    color: glow.color ?? 0xa7f0c0, up: 0.8, speed: 0.7, lifeScale: 0.9,
  });
};

// ИНВЕНТАРЬ [I]: открытие отнимает управление и мышь (как диалог),
// закрытие возвращает и то и другое в том же user gesture.
ui.bindInventory(player, {
  onOpen: () => {
    player.setControlsEnabled(false);
    if (document.pointerLockElement === engine.renderer.domElement) document.exitPointerLock();
  },
  onClose: () => {
    if (!player.isDead && !ui.isDialogueOpen && !ui.isBlockingInput()) {
      player.setControlsEnabled(true);
      player.resumeLookAfterDialogue();
    }
  },
  onEquip: (itemId) => player.equipItem(itemId),
  onUse: (itemId) => player.useItem(itemId),
});

// СБОР ЛУТА [E]: main связывает Player (не знающий о World) с миром.
player.onPickupCollected = (pickup) => {
  player.inventory.push(pickup.id);
  world.removeLootPickup(pickup);
  player.recalculateStats();
  ui.showToast(`Подобрано: ${pickup.name}. [I] — карманы.`, 'arcane');
  if (ui.isInventoryOpen) ui.renderInventory(player);
};

// ВЕЛИКОЕ ЗЕРКАЛО [E]: кровавая телепортация на дальний остров.
// RPG-КОНЦОВКА: когда решены все три осколка, зеркало становится ДВЕРЬЮ
// домой (концовка «Домой сквозь стекло») — игрок волен выбрать уход.
player.onMirrorUsed = () => {
  const decided = gs.shardChoices.desire && gs.shardChoices.time && gs.shardChoices.truth;
  if (decided && !gs.flags.ending_mirror_return) {
    showEnding('mirror_return');
    return;
  }
  player.takeDamage(30, 'Великое Зеркало пьёт плоть');
  if (player.isDead) {
    ui.showToast('Зеркало взяло всё. Проход закрыт.', 'hurt');
    return;
  }
  player.sanity = Math.max(0, player.sanity - 20 * (player.mods?.sanityLossMult ?? 1));
  // П.3: зеркальный бросок уменьшен вместе с миром (было 500 м — выход за край).
  const angle = Math.random() * Math.PI * 2;
  const solid = world.chunkManager.findSolidGround(
    player.body.position.x + Math.cos(angle) * 380,
    player.body.position.z + Math.sin(angle) * 380,
  );
  player.body.velocity.set(0, 0, 0);
  player.body.angularVelocity.set(0, 0, 0);
  player.body.position.set(solid.x, solid.y + 2.2, solid.z);
  player.body.wakeUp();
  world.chunkManager.teleportTo(player.body.position);
  ui.showToast('Стекло расступилось. Ты — в трёхстах восьмидесяти метрах от собственной крови.', 'arcane');
};

// ----------------------------------------------------------------------------
// НАСЕЛЕНИЕ: стартовые NPC + динамические массивы
// ----------------------------------------------------------------------------

// СУНДУК-КЛЕТКА [E] (Спринт 3): плата — 15 Плоти. Внутри — случайный
// предмет экипировки, которого у игрока ещё нет; если есть всё — клетка
// отдаёт украденное воспоминание (+25 Рассудка). Вскрытие перманентно.
// RPG: клетка дополнительно выплёвывает пробку Крови — валюту Красного Двора.
player.onChestOpened = (chest) => {
  if (player.health <= 15) {
    ui.showToast('Клетке нужна кровь, а у тебя её почти не осталось.', 'hurt');
    return;
  }
  if (!world.chunkManager.openChest(chest)) return; // уже вскрыта — гонка кадров
  player.health -= 15;
  player.hurtFlash = 0.18;

  const lootPool = ['flamingo_hammer', 'straitjacket'].filter((id) => !player.inventory.includes(id));
  if (lootPool.length > 0) {
    const itemId = lootPool[Math.floor(Math.random() * lootPool.length)];
    giveItem(itemId);
  } else {
    player.sanity = Math.min(player.maxSanity, player.sanity + 25);
    ui.showToast('Клетка пуста — лишь украденное воспоминание. Рассудок +25.', 'arcane');
  }
  gs.addResource('blood', 1);
  ui.showToast('Клетка выплюнула пробку Крови (+1).', 'arcane');
  // НАКАТ: биомная надбавка — у каждой провинции своя валюта в клетках.
  const chestBiome = world.chunkManager.sampler.getBiomeId(chest.x, chest.z);
  const bonus = CHEST_BIOME_LOOT[chestBiome];
  if (bonus) {
    gs.addResource(bonus.res, bonus.amount);
    ui.showToast(`Краевой приз: ${RESOURCE_NAMES[bonus.res] ?? bonus.res} +${bonus.amount}.`, 'arcane');
  }
};

// Лут каждой провинции: карты/клетки платят местной валютой, а не «чем попало».
const CHEST_BIOME_LOOT = {
  0: { res: 'blood', amount: 1 },
  1: { res: 'blood', amount: 2 },
  2: { res: 'gears', amount: 1 },
  3: { res: 'crystals', amount: 2 },
  4: { res: 'tear', amount: 1 },
  5: { res: 'ash', amount: 2 },
};

/** Обвязка ЛЮБОГО боевого NPC: дроп ресурсов, счётчики, ачивки, квесты. */
function wireEnemy(enemy) {
  enemy.onKilled = handleEnemyKilled;
}

/** НАКАТ: бестиарий. */
function noteBestiary(id) {
  if (gs.noteBestiary?.(id)) {
    recordLegacy('bestiary', id); // п.9: Зал Эха
    toast('Бестиарий пополнен. [N] — загляни в записи.', 'arcane');
  }
}

function bossBestiaryId(enemy) {
  const name = (enemy.name ?? '').toLowerCase();
  if (name.includes('идол')) return 'boss_bog';
  if (name.includes('лик')) return 'boss_clock';
  if (name.includes('рыцарь')) return 'boss_ash';
  if (name.includes('голем')) return 'boss_crystal';
  if (name.includes('королев')) return 'boss_queen';
  return 'patrol';
}

function handleEnemyKilled(enemy) {
  if (enemy.isAlly || enemy.isNemesis) return; // союзник уходит в карманный ноль; Кролик бессмертен
  gs.kills.total += 1;
  // НАКАТ: бестиарий [N]. id — по характеру врага.
  if (enemy.tag === 'card_guard') noteBestiary('card_guard');
  else if (enemy.isBoss) noteBestiary(bossBestiaryId(enemy));
  else noteBestiary('patrol');
  const drops = [];

  if (enemy.dungeonTag) {
    gs.kills.dungeon += 1;
    // БАГ-ФИКС №14: в таблице не было dungeon_4 (Чертог Королевы) — рядовая
    // свита трона и её призывные отголоски не давали НИЧЕГО, хотя все прочие
    // подземелья платят. Чертог платит «сердцами» — королевскими, само собой.
    const perTag = { dungeon_0: 'tear', dungeon_1: 'gears', dungeon_2: 'ash', dungeon_3: 'crystals', dungeon_4: 'heart' };
    const res = perTag[enemy.dungeonTag];
    if (res) {
      // ПЕРЕБАЛАНС NG+: круг платит за свою злость — добыча ×lootMult.
      const amount = Math.max(1, Math.round((1 + (Math.random() < 0.5 ? 1 : 0)) * NG.lootMult()));
      gs.addResource(res, amount);
      drops.push(`${res} +${amount}`);
    }
  } else {
    gs.kills.patrol += 1;
    // Репутация Красного Двора увеличивает кровавую жатву патрулей.
    let blood = 1;
    if (gs.reputation.crimsonCourt >= 60) blood += 1;
    if (gs.reputation.crimsonCourt >= 90) blood += 1;
    blood = Math.max(1, Math.round(blood * NG.lootMult())); // NG+: жатва жирнее
    gs.addResource('blood', blood);
    drops.push(`кровь +${blood}`);
    quests.notify('kill', { tag: 'patrol' });
  }

  if (enemy.isBoss) {
    const heartAmount = Math.max(1, Math.round(NG.lootMult()));
    const shardAmount = Math.max(1, Math.round(NG.lootMult()));
    gs.addResource('heart', heartAmount);
    gs.addResource('shards', shardAmount);
    drops.push(`сердце +${heartAmount}`, `осколок памяти +${shardAmount}`);
  }
  if (drops.length > 0) toast(`Трофеи: ${drops.join(', ')}.`, 'arcane');

  // П.2: МИМИК съеден — тайник выплёвывается удвоенным (свой лут + своё оружие).
  if (enemy.mimicChestId) {
    const table = LANDMARK_LOOT[enemy.mimicBiome] ?? LANDMARK_LOOT[0];
    for (const [res, amount] of table.resources) {
      gs.addResource(res, amount * 2);
      quests.notify('collect', { res });
    }
    gs.addResource('shards', table.shards * 2);
    if (table.item) giveItem(table.item);
    const mimicWeapon = LANDMARK_WEAPONS[enemy.mimicChestId];
    if (mimicWeapon) giveItem(mimicWeapon);
    toast(`Мимик изверг удвоенный тайник: ${table.describe} ×2.`, 'arcane');
  }

  // П.6: ИЩЕЙКА КРАСНОГО ДВОРА пала — Двор вежливо отмечает силу.
  if (enemy.courtHunter) {
    changeReputation('crimsonCourt', 10);
    gs.addResource('shards', 1);
    toast('Двор признаёт силу: +10 репутации и осколок памяти с ищейки.', 'arcane');
  }

  if (gs.kills.total === 1) grantAchievement('first_blood');
  if ((gs.bestiary?.length ?? 0) >= 4) grantAchievement('field_guide');
  if (gs.kills.total >= 25) grantAchievement('hunter_sssha');
  if (gs.kills.total >= 100) grantAchievement('butchers_dozen');
}

const cheshireSkeleton = new DialogueNPC(engine, {
  name: 'Чеширский Скелет',
  position: world.skeletonSpawn,
  onMessage: toast,
});

// Прото-стражник у спавна остаётся: у него нет spawnRef, поэтому после
// деспавна по дистанции он не возродится — интро-босс одноразовый.
const introGuard = new EnemyNPC(engine, {
  name: 'Безумный стражник',
  position: world.guardSpawn,
  onMessage: toast,
});
wireEnemy(introGuard);

const activeEnemies = [introGuard];    // все боевые NPC overworld, включая Кролика
const dialogueNpcs = [cheshireSkeleton]; // все говорящие NPC
const combatEnemies = [];              // пересборка каждый кадр: overworld + подземелье
let nemesis = null;
let nemesisCooldown = 0; // после rewind Кролик долго «сыт» даже при низком рассудке
let nemesisRepelTimer = 0; // п.12: секунды чистого рассудка в присутствии Кролика
let nightHatter = null;  // ночной торговец (динамический)
let herald = null;       // Королевский Гонец (репутация Королевы 30+)
let allies = [];         // призванные союзники [G]: набор EnemyNPC с ttl

// ----------------------------------------------------------------------------
// RPG: КОНТЕКСТ ДИАЛОГОВ NPC (промежуточный слой между NewNPC и main)
// ----------------------------------------------------------------------------

/** Выбор судьбы осколка у святыни (главный квест). */
function chooseShard(kind, choice) {
  if (gs.shardChoices[kind]) return;
  gs.shardChoices[kind] = choice;
  gs.flags[`choice_${kind}`] = true;
  // БАГ-ФИКС №9: фракция «Осколки» росла только на +10 за один квест, а её
  // пороги (сбор 30, союзник [G] 60/90) были недостижимы — мёртвый контент.
  // Каждое решённое осколко-служение — +20 (3 святыни ровно открывают [G]).
  changeReputation('shards', 20);

  if (kind === 'desire') {
    if (choice === 'given') {
      toast('Осколок Желания отдан земле. Дар «Рост»: плоть медленно заживает сама.', 'arcane');
    } else {
      toast('Осколок Желания сломан. «Кровавый яд»: твои удары вызывают кровотечение.', 'hurt');
    }
  } else if (kind === 'time') {
    if (choice === 'given') {
      changeReputation('timekeepers', 12);
      gs.flags.tower_open = true;
      giveItem('wheel_fate');
      toast('Башня Времени открыта. Колесо судьбы теперь считает за тебя.', 'arcane');
    } else {
      changeReputation('timekeepers', -30);
      toast('Ты украл Время. Удары на 15% быстрее — а тиканье стало злее.', 'hurt');
    }
  } else if (kind === 'truth') {
    if (choice === 'accepted') {
      toast('Истина принята: максимум Рассудка +50 навсегда.', 'arcane');
    } else {
      changeReputation('queen', -15);
      toast('Истина отвергнута: весь твой урон вырос на 30%. Ей больно об этом знать.', 'hurt');
    }
  }

  // Первый решённый осколок запускает квест Истины.
  if (!gs.quests.main_truth) quests.start('main_truth');
  quests.notify('flag', { flag: `choice_${kind}` });
  player.recalculateStats();
  autosave();
}

/** Открыть ремесленное окно (из диалогов и с [E] у станций). */
function openCrafting(stationId) {
  ui.closeDialogue();
  ui.openCrafting(stationId);
}

/** Финальный бой: Королева-особа сменяется Королевой-боссом. */
function startQueenFight() {
  if (dungeons.startQueenFight()) {
    toast('«ТОГДА ХОД ЗА ТОБОЙ». Королева поднимается из трона.', 'hurt');
    audio.setMusicMode('boss');
  }
}

// ----------------------------------------------------------------------------
// RPG: КОНЦОВКИ (6 финалов)
// ----------------------------------------------------------------------------

const ENDINGS = {
  queen_slain: {
    title: 'КОРОНА РАЗБИТА',
    text: 'Королева складывается, как карта червей. Тронная ложится тишиной, которой не бывало триста лет. Пустоши не освобождены — просто некому больше их резать. Ты остаёшься в зазеркалье единственным, кто помнит её имя.',
  },
  peaceful_escape: {
    title: 'МИРНЫЙ ИСХОД',
    text: 'Королева отворачивает трон, и за ним оказывается дверь без замков. «Иди. Гость, который умеет уходить, — редчайший гость». Ты выходишь в утро, где туман пахнет обыкновенной рекой, и никто не считает твои шаги.',
  },
  heir: {
    title: 'НАСЛЕДНИК ТРОНА',
    text: 'Корона ложится на твою голову легко — она слишком долго была тяжёлой для одной. «Партии продолжаются. Теперь их строишь ты». Пустоши вздыхают и готовят новые пути для новых осколков.',
  },
  awakening: {
    title: 'ОБЩЕЕ ПРОБУЖДЕНИЕ',
    text: 'Семь страниц ложатся веером, и зеркало вспоминает себя целиком. Вы просыпаетесь обе: она — в тронной без короны, ты — у двери, которая всегда была открыта. Мир дышит. Впервые — просто дышит.',
  },
  mirror_return: {
    title: 'ДОМОЙ СКВОЗЬ СТЕКЛО',
    text: 'Три решённых осколка складываются в ключ. Зеркало принимает его молча — впервые без платы кровью. Ты проходишь сквозь стекло в место, где часы идут вперёд, а грибы не разговаривают. Зазеркалье остаётся за спиной — уже твоим отражением.',
  },
  devoured: {
    title: 'ВЕЧНОЕ ЧАЕПИТИЕ',
    text: 'Кролик ловит тебя в третий раз — и перестаёт отпускать. Теперь у тебя есть цилиндр, часы без стрелок и место за столом навсегда. Ты всегда опаздываешь. Все говорят это с любовью.',
  },
};

/** Показать экран концовки + итоговая статистика забега. */
function showEnding(key) {
  const ending = ENDINGS[key];
  if (!ending) return;
  gs.flags[`ending_${key}`] = true;
  if (key === 'queen_slain') grantAchievement('crown_breaker');
  if (gs.deaths === 0) grantAchievement('untouched');
  const minutes = Math.floor(gs.playTime / 60);
  const stats = [
    `Время пути: ${minutes} мин  •  Погибло врагов: ${gs.kills.total}  •  Смертей героя: ${gs.deaths}`,
    `Подземелий зачищено: ${Object.keys(gs.dungeonsCleared).length} / 5  •  Страниц дневника: ${gs.diaryPages.length} / 7`,
    `Судьбы осколков — Желание: ${gs.shardChoices.desire ?? '—'}, Время: ${gs.shardChoices.time ?? '—'}, Истина: ${gs.shardChoices.truth ?? '—'}`,
    Difficulty.label(), // п.10: на какой сложности пройдено
  ];
  audio.setMusicMode('ending');
  // П.1: финал оставляет эхо — меню открывает «НОВЫЙ КРУГ ЗА СТЕКЛОМ».
  // Багаж круга (навыки/статы/артефакты) уходит в storage до загрузки нового мира.
  saveEcho(loadEcho() + 1);
  recordLegacy('endings', key); // п.9: Зал Эха в меню
  stashCarry({
    skills: { ...gs.skills },
    stats: { ...gs.stats },
    artifacts: player.inventory.filter((itemId) => ITEMS[itemId]?.slot === 'artifact'),
  });
  ui.showEnding(ending, stats);
  autosave();
}

const npcCtx = {
  gs, quests, player, ui, toast, audio,
  startQuest: (id) => quests.start(id),
  chooseShard, openCrafting, startQueenFight, showEnding, giveItem,
};
// БАГ-ФИКС (п.3): cauldronNpc.ctx НЕЛЬЗЯ назначать здесь — сам объект
// объявлен ниже по файлу (const → TDZ «Cannot access before initialization»),
// и весь модуль main.js падал при загрузке: оставался только статичный HUD
// без мира, персонажа и меню. Привязка выполняется сразу после объявления
// cauldronNpc (см. блок «КОТЕЛОК У ОЧАГА» ниже).

// ----------------------------------------------------------------------------
// RPG: ПОСТОЯННЫЕ ОБИТАТЕЛИ (лорные точки мира) И СВЯТЫНИ
// ----------------------------------------------------------------------------

const staticNpcs = [
  new ClockmakerNPC(engine, { position: world.loreSpots.clockmaker, onMessage: toast }),
  new WandererNPC(engine, { position: world.loreSpots.wanderer, onMessage: toast }),
  new GardenerNPC(engine, { position: world.loreSpots.gardener, onMessage: toast }),
  new StoneNPC(engine, { position: world.loreSpots.stone, onMessage: toast }),
  new ShamanNPC(engine, { position: world.loreSpots.shaman, onMessage: toast }),
  createDesireShrine(engine, { position: world.loreSpots.shrineDesire, onMessage: toast }),
  createTimeShrine(engine, { position: world.loreSpots.shrineTime, onMessage: toast }),
  createTruthShrine(engine, { position: world.loreSpots.shrineTruth, onMessage: toast }),
  // НАКАТ: постоянные жители провинций у своих достопримечательностей.
  new CrystalSeerNPC(engine, { position: world.loreSpots.crystalSeer ?? world.loreSpots.shrineTruth, onMessage: toast }),
  new BogWitchNPC(engine, { position: world.loreSpots.bogWitch ?? world.loreSpots.shaman, onMessage: toast }),
  new AshenPilgrimNPC(engine, { position: world.loreSpots.ashenPilgrim ?? world.loreSpots.wanderer, onMessage: toast }),
];
for (const npc of staticNpcs) {
  npc.ctx = npcCtx;
  dialogueNpcs.push(npc);
}

// ----------------------------------------------------------------------------
// RPG: ПОДЗЕМЕЛЬЯ
// ----------------------------------------------------------------------------

const dungeons = new DungeonSystem(engine, world, {
  onMessage: toast,
  gs: () => gs,
  onBossPhase: () => audio.playStinger?.('bossphase'), // босс перешёл фазу
  wireEnemy,
  spawnFriendly: (npc) => {
    npc.ctx = npcCtx;
    dialogueNpcs.push(npc);
  },
  despawnFriendly: (npc) => {
    const index = dialogueNpcs.indexOf(npc);
    if (index !== -1) dialogueNpcs.splice(index, 1);
    if (ui.activeNpc === npc) ui.closeDialogue();
  },
  onCleared: (def) => {
    gs.dungeonsCleared[def.id] = true;
    toast(`Подземелье зачищено: ${def.name}.`, 'arcane');
    const reward = def.reward ?? {};
    // П.6/п.7: зачистка может выдавать НЕСКОЛЬКО предметов
    // (Аббатство платит и Венец, и Крылья для сильного рывка).
    const items = reward.items ?? (reward.item ? [reward.item] : []);
    for (const rewardItem of items) giveItem(rewardItem);
    if (reward.page) addDiaryPage(reward.page);
    for (const [res, amount] of Object.entries(reward.resources ?? {})) gs.addResource(res, amount);
    if (def.rewardNote) toast(def.rewardNote, 'arcane');
    quests.notify('dungeon', { id: def.id });
    if (Object.keys(gs.dungeonsCleared).length >= 4) grantAchievement('delver');
    autosave();
  },
  // П.8: АРЕНА ПРОЙДЕНА — пентаграмма угасла: осколки, припасы биома
  // и (однажды за историю) Жетон Чемпиона. Флаг — на весь забег.
  onArenaCleared: (def) => {
    gs.flags[`arena_${def.id}`] = true;
    let note = `Пентаграмма «${def.name}» угасла: +2 осколка памяти`;
    gs.addResource('shards', 2);
    const themed = { 0: 'tear', 1: 'gears', 2: 'ash', 3: 'crystals', 4: 'heart' }[def.id];
    if (themed) {
      gs.addResource(themed, 3);
      note += `, +3: ${RESOURCE_NAMES[themed] ?? themed}`;
    }
    if (!gs.flags.champion_token_claimed) {
      gs.flags.champion_token_claimed = true;
      giveItem('champion_token');
      note += ', а первая победа — Жетон Чемпиона';
    }
    note += '.';
    audio.playChime?.(1.5);
    toast(note, 'arcane');
  },
  onQueenSlain: () => {
    showEnding('queen_slain');
  },
});
dungeons.placeEntrances();

// RPG: погода и гром — тосты/звук (World машинерией владеет сама).
world.onWeatherChanged = (next) => {
  const line = {
    clear: 'Небо проветрилось. Зеркала снова честны.',
    rain: 'Дождь. Он не моет — он вспоминает.',
    fog: 'Туман: миру лень быть миром.',
    storm: 'Гроза. Пустоши считают секунды между вспышками.',
  }[next] ?? `Погода меняется: ${next}.`;
  toast(line, 'arcane');
};
world.onThunder = () => audio.playThunder();

// ----------------------------------------------------------------------------
// RPG: ИНТЕРАКТИВНЫЕ ОБЪЕКТЫ МИРА (станции, алтари, порталы, очаги, сборы)
// ----------------------------------------------------------------------------

// БАГ-ФИКС №29: шторка на миг переноса. Раньше между мирами герой на пару
// кадров «летел сквозь черноту» (тело падало из воздуха к точке прибытия
// ещё до того, как глаз нашёл сцену). Та же вуаль, что у сна у очага.
let portalFadeTimer = null;
function portalFade(label, duration = 620) {
  ui.setRestOverlay(true, label);
  if (portalFadeTimer) clearTimeout(portalFadeTimer);
  portalFadeTimer = setTimeout(() => { ui.setRestOverlay(false); portalFadeTimer = null; }, duration);
}

// БАГ-ФИКС №33: ВХОД СТРОИТСЯ ПОД ВУАЛЬЮ. dungeons.enter() синхронно возводит
// интерьер (десятки тел и мешей, первый вход ещё и компилирует шейдеры) —
// главный поток замирает на заметный миг. Раньше вуаль показывалась ПОСЛЕ
// этого фриза, и игрок видел «долгий провал в черноту». Теперь шторка рисует-
// ся кадром раньше, а постройка идёт отложенно под ней. Пока вуаль висит,
// БАГ-ФИКС №28 держит тело спящим — упасть некуда даже без пола. Если проход
// закрыт (гейт), вуаль снимаем досрочно.
function enterDungeonUnderVeil(dungeonId, def) {
  portalFade(`Ты спускаешься: ${def.name}`, 900);
  setTimeout(() => {
    if (!dungeons.enter(dungeonId, player)) {
      ui.setRestOverlay(false);
      if (portalFadeTimer) { clearTimeout(portalFadeTimer); portalFadeTimer = null; }
      return;
    }
    toast(def.intro, 'arcane');
  }, 60);
}

player.onInteractableUsed = (entry) => {
  if (entry.kind === 'portal') {
    if (entry.id === 'dungeon_exit') {
      portalFade('Ты поднимаешься к свету...');
      dungeons.exit(player);
      return;
    }
    const dungeonId = Number(String(entry.id).replace('dungeon_', ''));
    const def = DUNGEONS[dungeonId];
    if (def) enterDungeonUnderVeil(dungeonId, def); // БАГ-ФИКС №33: постройка под вуалью
    return;
  }
  if (entry.kind === 'altar' || entry.kind === 'station') {
    ui.openCrafting(entry.kind === 'altar' ? 'altar' : entry.id);
    return;
  }
  // НАКАТ: схрон достопримечательности — бесплатный, привязанный к постройке.
  if (entry.kind === 'chest') {
    if (gs.landmarkChests[entry.id]) {
      toast('Схрон пуст: кто-то (ты) уже забрал всё стоящее.', 'hurt');
      return;
    }
    // П.2 v2 / БАГ-ФИКС №15: МИМИК больше не «строго каждый шестой» — в мире
    // ровно шесть схронов, та формула делала пасть предсказуемой на 100%
    // (последний сундук забега = всегда мимик). Теперь честная рулетка: шанс
    // 1/6 на КАЖДЫЙ схрон, кроме самого первого (мягкий старт), и никогда
    // два мимика подряд (серия пастей превращала бы схроны в минное поле).
    // При победе тайник выплёвывается УДВОЕННЫМ — ставка стоит свеч.
    const openedChests = Object.keys(gs.landmarkChests).length;
    const mimicRoll = openedChests > 0 && !gs.flags.lastChestMimic && Math.random() < 1 / 6;
    if (mimicRoll) {
      gs.flags.lastChestMimic = true;
      gs.landmarkChests[entry.id] = true;
      const mBiome = world.chunkManager.sampler.getBiomeId(entry.x, entry.z);
      const mimic = new EnemyNPC(engine, {
        name: 'Схрон-Мимик',
        position: { x: entry.x, y: entry.y + 0.8, z: entry.z },
        onMessage: toast,
        variant: {
          model: 'mimic', health: 85, damage: 15, speed: 3.25, scale: 0.8,
          tint: { cloth: 0x6b4a12, armor: 0x8a6b2a, skin: 0x3a2410, rust: 0xc9a24a },
        },
      });
      mimic.mimicChestId = entry.id;
      mimic.mimicBiome = mBiome;
      mimic._alerted = true; // пасть уже открыта — уговаривать бесполезно
      wireEnemy(mimic);
      activeEnemies.push(mimic);
      toast('Схрон распахнул глаза и зубы. Это МИМИК!', 'hurt');
      audio.playThunder?.();
      audio.playStinger?.('mimic'); // СПРИНТ «ЗВУК»: жуткий хроматический спад
      return;
    }
    gs.flags.lastChestMimic = false; // обычный схрон: серия пастей прервана
    gs.landmarkChests[entry.id] = true;
    const biomeId = world.chunkManager.sampler.getBiomeId(entry.x, entry.z);
    const table = LANDMARK_LOOT[biomeId] ?? LANDMARK_LOOT[0];
    for (const [res, amount] of table.resources) {
      gs.addResource(res, amount);
      quests.notify('collect', { res });
    }
    // БАГ-ФИКС №1: поля gs.inventory НЕ СУЩЕСТВУЕТ (есть gs.resources) — старая
    // строка (gs.inventory.shards = ...) бросала TypeError ПОСЛЕ того, как
    // схрон уже помечен вскрытым: сундук сгорал, а лут терялся. Осколки
    // памяти — такой же ресурс мира, кладём через addResource.
    gs.addResource('shards', table.shards);
    if (table.item) giveItem(table.item);
    // П.7: каждый схрон-постройка прячет своё фирменное оружие с фишкой.
    const landmarkWeapon = LANDMARK_WEAPONS[entry.id];
    if (landmarkWeapon) giveItem(landmarkWeapon);
    toast(`Схрон вскрыт: ${table.describe}.`, 'arcane');
    audio.playChime?.(1);
    return;
  }
  // НАКАТ: очаг-заповедник у построек (тот же сон, что у костров чанков).
  if (entry.kind === 'haven') {
    player.onHavenRest?.();
    return;
  }
  // П.7: ЗЕРКАЛО РЕЗОНАНСА — поворот на 45°, головоломка святыни.
  if (entry.kind === 'mirror') {
    const result = world.rotatePuzzleMirror(entry.id);
    if (!result) return;
    gs.flags[`mir_state_${entry.id}`] = result.state;
    audio.playChime?.(result.aligned ? 1.7 : 0.7);
    if (result.solved && !gs.flags[`shrine_unlocked_${result.kind}`]) {
      gs.flags[`shrine_unlocked_${result.kind}`] = true;
      audio.playChime?.(1.3);
      gs.addResource('shards', 5); // повышение шанса найти осколок: тост выше уже гласит про дар
      toast(`Три луча сошлись — святыня ${({ desire: 'Желания', time: 'Времени', truth: 'Истины' })[result.kind] ?? ''} проснулась. Вернись к кристаллу (+5 осколков памяти).`, 'arcane');
    } else {
      toast(result.aligned ? 'Зеркало поймало луч. Сияет!' : 'Зеркало повернуто. Луч ищет путь...', 'arcane');
    }
    return;
  }
  // П.8: БОЕВАЯ ПЕНТАГРАММА — добровольный вызов трёх волн в зале А.
  if (entry.kind === 'arena_sigil') {
    if (dungeons.startArena()) {
      audio.playThunder?.();
    }
    return;
  }
  // П.6: ПРИЗРАЧНЫЙ ЛОТОК ночного схода — 3 крови ⇄ припасы, один раз.
  if (entry.kind === 'event_wisp') {
    if (!gs.canAfford?.({ blood: 3 })) {
      toast('Призрак просит 3 капли крови. Пустота не торгует в кредит.', 'hurt');
      return;
    }
    gs.spend({ blood: 3 });
    gs.addResource('shards', 2);
    gs.addResource('tear', 2);
    audio.playChime?.(1.1);
    toast('Призрак принял кровь и оставил 2 осколка памяти и 2 слёзные. Лоток растворяется.', 'arcane');
    endWorldEvent();
    return;
  }
  // П.9: РЫЧАГ ТАЙНИКА — фальш-стена скрипит и уходит.
  if (entry.kind === 'secret_lever') {
    if (dungeons.openSecret()) {
      audio.playThunder?.();
      toast('Где-то в стене скрипнул камень и осел. Проход открыт!', 'arcane');
      quests.notify('event', { tag: 'secret_found' });
    }
    return;
  }
  // П.9: ТАЙНИК — награда, в первой нише мира лежит Печать Эха.
  if (entry.kind === 'secret_chest') {
    const def = dungeons.lootSecretChest();
    if (!def) return;
    gs.flags[`secret_${def.id}`] = true;
    gs.addResource('shards', 2);
    gs.addResource('heart', 1);
    gs.addResource('blood', 3);
    audio.playChime?.(1.2);
    let msg = 'Тайник вскрыт: 2 осколка памяти, сердце, 3 крови.';
    if (!gs.flags.echo_seal_found) {
      gs.flags.echo_seal_found = true;
      giveItem('echo_seal');
      msg += ' Под камнем — Печать Эха (рывок дешевле).';
    }
    toast(msg, 'arcane');
    return;
  }
};

// П.7: фирменное оружие каждого схрона. Перочинный нож у игрока с самого
// начала и навсегда (экономит выносливость); эти клинки — со своими фишками:
// копьё бьёт издалека, рапира — веером, призма — сокрушительными критами,
// рыдаль оставляет неспящие раны, молот — тяжёлый и страшный.
const LANDMARK_WEAPONS = {
  chest_umbrellaShelter: 'mirror_sword',
  chest_weepingRotunda: 'weeping_spear',
  chest_clockCourt: 'gear_foil',
  chest_motherSilicon: 'prism_shard',
  chest_witchHut: 'dream_shiv',
  chest_emberFort: 'ash_maul',
};

// Схроны привязаны к постройкам и платят по провинции (ресурсы/предмет/осколки).
const LANDMARK_LOOT = {
  0: { resources: [['blood', 2], ['gears', 1]], shards: 1, item: null, describe: '2 крови, шестерня, осколок памяти' },
  1: { resources: [['blood', 2], ['heart', 1]], shards: 1, item: null, describe: '2 крови, сердце, осколок памяти' },
  2: { resources: [['gears', 3]], shards: 1, item: null, describe: '3 шестерни, осколок памяти' },
  3: { resources: [['crystals', 3]], shards: 2, item: null, describe: '3 кристалла, 2 осколка памяти' },
  4: { resources: [['tear', 2], ['heart', 1]], shards: 1, item: null, describe: '2 слезы, сердце, осколок памяти' },
  5: { resources: [['ash', 3], ['blood', 1]], shards: 1, item: null, describe: '3 пепла, кровь, осколок памяти' },
};

// Сбор узлов ресурсов (кристаллы/споры/шестерни/пепел).
player.onHarvest = (query) => {
  if (!query?.res) return;
  world.chunkManager.consumeGlowPoint(query);
  let amount = query.amount || 1;
  // «Терпимость» Осколков (30+): споры отдаются щедрее.
  if (query.kind === 'spore' && gs.reputation.shards >= 30) amount += 1;
  gs.addResource(query.res, amount);
  toast(`Собрано: ${amount} — ${HARVEST_LABELS[query.kind] ?? 'ресурс'}.`, 'arcane');
  quests.notify('collect', { res: query.res });
  audio.playChime?.(1);
};

// Отдых у очага-перекрёстка: 10 секунд сна под затемнение.
let resting = null;
// П.15: УГЛИ-НАПАРНИКИ — очаг отвечает перед сном (атмосферные самодиалоги).
const EMBER_TALES = [
  '«Дашь мне ветку — расскажу, где вчера спал», — трещат угли. Ветку ты не даёшь. Они рассказывают.',
  'Угли складываются в ухо и слушают, как ты дышишь. «Ровно, — говорят. — Живой ещё».',
  'Один уголёк стыдится перед другими: он вчера был домом. Дома жгучие, но не злые.',
  '«Королева спит у такого же огня, — шепчет очаг. — Только у неё огонь из зеркал, и он её ест».',
  'Угли просят спеть. Ты поёшь ровно один лад. Они аплодируют искрами и молчат час.',
  '«Мы помним всех, кто тут грелся, — гудит очаг. — Самый тёплый был тот, кто плакал тише всех».',
  'Угли загадывают на тебя желание: чтобы ты нашёл выход раньше, чем они догорят. «Мы справимся», — уверяют.',
  'Очаг признаётся: он боится дождя, потому что дождь — это вода, а вода умеет висеть. Удивительно.',
];
player.onHavenRest = () => {
  if (resting || player.isDead) return;
  if (gs.fatigue < 15 && gs.hunger > 70) {
    toast('Тело не хочет спать: оно хочет есть. Съешь гриб или хлеб снов.', 'hurt');
    return;
  }
  resting = { timer: 10 };
  player.setControlsEnabled(false);
  player._ashShieldTimer = 90; // п.7: очаг смывает пепел с плоти
  ui.setRestOverlay(true, 'Ты засыпаешь у перекрёстка. Пустоши сторожат из вежливости...');
  // П.15: угли-напарники — короткая байка перед сном.
  if (Math.random() < 0.85) {
    toast(`Очаг: ${EMBER_TALES[(Math.random() * EMBER_TALES.length) | 0]}`, 'arcane');
  }
};

function finishResting() {
  resting = null;
  ui.setRestOverlay(false);
  gs.fatigue = 0;
  player.health = Math.min(player.maxHealth, player.health + 40);
  gs.timeOfDay = (gs.timeOfDay + 8) % 24;
  if (gs.hunger < 60) grantAchievement('fed_and_rested');
  toast('Ты выспался в мире, который не спит. Усталость снята, плоть +40.', 'arcane');
  if (!player.isDead) {
    player.setControlsEnabled(true);
    player.resumeLookAfterDialogue();
  }
  autosave();
}

// ----------------------------------------------------------------------------
// П.3: КОТЕЛОК У ОЧАГА [T] — готовка из припасов. Реализовано как псевдо-
// собеседник с контрактом DialogueNPC: диалоговый экран (UI.openDialogue)
// переиспользуется целиком — котелок «отвечает» рецептами с when-условиями.
// ----------------------------------------------------------------------------
const cauldronNpc = {
  isDialogueNPC: true,
  name: 'Котелок у очага',
  npcKey: 'cauldron',
  position: { x: 0, y: 0, z: 0 }, // формальность для рендера диалога
  interactionRadius: 3,
  dialoguePitch: 0.62,
  ctx: null, // назначается npcCtx после его сборки
  getDialogueNode(id = 'start') {
    const nodes = {
      start: {
        text: 'Котелок побулькивает, наклонившись к тебе носиком. Брось в него припасы — он вернёт еду с характером. Угли под ним шепчутся: «мы помним всех поваров. Большинство были добрыми».',
        choices: [
          { text: 'Споровая похлёбка [2 Слёзы + 1 Пепел]: голод −35, аппетит мира ползёт вдвое медленнее 4 минуты.', when: (ctx) => ctx.gs.canAfford({ tear: 2, ash: 1 }), effect: 'cook_stew', close: true },
          { text: 'Отвар сердец [1 Сердце + 1 Кровь]: плоть штопается сама 150 секунд.', when: (ctx) => ctx.gs.canAfford({ heart: 1, blood: 1 }), effect: 'cook_broth', close: true },
          { text: 'Согретый глоток [2 Пепла + 1 Слеза]: 3 минуты защиты от пепла, рассудок +15.', when: (ctx) => ctx.gs.canAfford({ ash: 2, tear: 1 }), effect: 'cook_warm', close: true },
          { text: 'Отойти от котелка.', close: true },
        ],
      },
    };
    return nodes[id] ?? nodes.start;
  },
  applyDialogueEffect(effect) { handleCook(effect); },
  update() {},
  dispose() {},
};
// Привязка контекста была перенесена сюда из блока npcCtx: там const cauldronNpc
// ещё не существовал (TDZ) и модуль падал при загрузке.
cauldronNpc.ctx = npcCtx;

const CAULDRON_RECIPES = {
  cook_stew: {
    cost: { tear: 2, ash: 1 },
    apply() {
      gs.hunger = Math.max(0, gs.hunger - 35);
      player._mealFullTimer = 240;
    },
    desc: 'Похлёбка тянется, как закат. Голод −35, а расти он будет вдвое ленивее ещё 4 минуты.',
  },
  cook_broth: {
    cost: { heart: 1, blood: 1 },
    apply() { player._mealRegenTimer = 150; },
    desc: 'Отвар стучит в рёбра изнутри (по-доброму): плоть +0.6/с на 150 секунд.',
  },
  cook_warm: {
    cost: { ash: 2, tear: 1 },
    apply() {
      player._ashShieldTimer = Math.max(player._ashShieldTimer, 180);
      player.sanity = Math.min(player.maxSanity, player.sanity + 15);
    },
    desc: 'Глоток на вкус — как дом: 3 минуты пепел тебе не страшен, рассудок +15.',
  },
};

function handleCook(effect) {
  const recipe = CAULDRON_RECIPES[effect];
  if (!recipe) return;
  if (!gs.spend(recipe.cost)) {
    toast('Не хватает припасов — котелок не варит в кредит.', 'hurt');
    return;
  }
  recipe.apply();
  audio.playChime?.(0.65);
  audio.playBounce?.(0.8);
  toast(`Котелок бурлит: ${recipe.desc}`, 'arcane');
  if (ui.isInventoryOpen) ui.renderInventory(player);
}

function openCauldron() {
  ui.openDialogue(cauldronNpc);
  // Pointer lock снимаем явно — диалоговый колбэк main управлением займётся.
  if (document.pointerLockElement === engine.renderer.domElement) document.exitPointerLock();
}
player.onCauldronOpen = openCauldron;


// Призыв союзника-осколка [G] (репутация Осколков 60+).
player.onSummonAlly = () => {
  const boosted = gs.reputation.shards >= 90; // «Преданность»: усиленный союзник
  const angle = Math.random() * Math.PI * 2;
  const ax = player.body.position.x + Math.cos(angle) * 2.2;
  const az = player.body.position.z + Math.sin(angle) * 2.2;
  const ay = Math.max(world.chunkManager.getHeightAt(ax, az), player.body.position.y - 2) + 0.6;
  const ally = new EnemyNPC(engine, {
    name: boosted ? 'Старший союзник-осколок' : 'Союзник-осколок',
    position: { x: ax, y: ay, z: az },
    onMessage: toast,
    variant: {
      ally: true,
      model: 'mirror_ally',
      health: boosted ? 140 : 90,
      damage: boosted ? 18 : 12,
      speed: 3.2,
      tag: 'ally',
      tint: { cloth: 0x6b4df0, armor: 0xb26bff, skin: 0xd9c9ff, rust: 0x4a35b8, eye: 0x59f2d6 },
    },
  });
  ally.allyTargetProvider = () => {
    let best = null;
    let bestDistance = 30; // радиус заступничества
    for (const enemy of combatEnemies) {
      if (!enemy.isAlive || enemy.isAlly || enemy.isNemesis || enemy === ally) continue;
      const d = Math.hypot(enemy.body.position.x - ax, enemy.body.position.z - az);
      if (d < bestDistance) { bestDistance = d; best = enemy; }
    }
    return best;
  };
  ally.ttl = boosted ? 90 : 60;
  activeEnemies.push(ally);
  allies.push(ally);
  toast('Осколок встал рядом. Он драться умеет и помнит почему.', 'arcane');
  return true;
};

// ----------------------------------------------------------------------------
// ШАГ 4.1: СДЕЛКИ ШЛЯПНИКА. Валюты списываются напрямую (это торговля,
// а не бой — смирительная рубашка НЕ даёт скидку на цену плотью).
// RPG: репутация Гильдии 30+ даёт скидку 30% на плоть и рассудок.
// ----------------------------------------------------------------------------
function hatterPrice(base) {
  return gs.reputation.hatters >= 30 ? Math.max(1, Math.round(base * 0.7)) : base;
}

function handleHatterTrade(effect) {
  if (effect === 'trade_sanity') {
    const price = hatterPrice(20);
    if (player.health <= price) {
      ui.showToast('Недостаточно воспоминаний.', 'hurt');
      return;
    }
    player.health -= price;
    player.hurtFlash = 0.18;
    player.sanity = Math.min(player.maxSanity, player.sanity + 50);
    ui.showToast(`Шляпник слизнул ${price} плоти. Рассудок собрался: +50.`, 'arcane');
  } else if (effect === 'trade_flamingo') {
    if (player.inventory.includes('flamingo_hammer')) {
      ui.showToast('Второго голодного фламинго тебе не прокормить.', 'hurt');
      return;
    }
    const price = hatterPrice(30);
    if (player.sanity < price) {
      ui.showToast('Недостаточно воспоминаний.', 'hurt');
      return;
    }
    // ВНИМАНИЕ: покупка может уронить рассудок ниже 30 — и позвать Кролика.
    // Это не баг, это цена сделки со временем.
    player.sanity -= price;
    giveItem('flamingo_hammer');
    ui.showToast(`Фламинго-молот твой. ${price} рассудка ушли на его корм.`, 'arcane');
  } else if (effect === 'trade_jacket') {
    const price = hatterPrice(50);
    if (player.health <= price) {
      ui.showToast('Недостаточно воспоминаний.', 'hurt');
      return;
    }
    if (player.inventory.includes('straitjacket')) {
      ui.showToast('Вторая рубашка не налезет на первую.', 'hurt');
      return;
    }
    player.health -= price;
    player.hurtFlash = 0.18;
    giveItem('straitjacket');
    ui.showToast(`Смирительная рубашка твоя. ${price} плоти пошли на подкладку.`, 'arcane');
  }
  // «Преданность» Гильдии (90+): +1 Шестерня с каждой покупки.
  if (gs.reputation.hatters >= 90 && ['trade_sanity', 'trade_flamingo', 'trade_jacket'].includes(effect)) {
    gs.addResource('gears', 1);
    ui.showToast('Дар Гильдии: +1 Шестерня к сделке.', 'arcane');
  }
  if (ui.isInventoryOpen) ui.renderInventory(player);
}

// ----------------------------------------------------------------------------
// RPG: СОХРАНЕНИЯ (LocalStorage; автосейв на новом чанке + по событиям)
// ----------------------------------------------------------------------------

function makePayload() {
  return {
    gameState: gs.serialize(),
    player: player.serialize(),
    world: world.chunkManager.exportConsumed(),
  };
}

let lastAutosaveAt = 0;
function autosave() {
  // Автосейв в подземелье бессмысленен (координаты интерьера) и вреден.
  if (dungeons.active || player.isDead || resting) return;
  if (gs.playTime - lastAutosaveAt < 8) return; // не чаще раза в 8 сек игры
  lastAutosaveAt = gs.playTime;
  if (savePayload('auto', makePayload())) {
    // тихий автосейв: только раз в ~3 минуты напоминаем строкой
  }
}

function saveToSlot(slot) {
  if (savePayload(slot, makePayload())) {
    toast(`Записано в слот ${slot}. Мир запомнит этот блеск.`, 'arcane');
  } else {
    toast('Записать не удалось: память браузера заперта.', 'hurt');
  }
  ui.renderSaveSlots(listSaves());
}

/** Полная перезагрузка состояния из слота (мир пересобирается из сида). */
/**
 * Применить готовый payload (слот или импорт). Общий хвост загрузки —
 * раньше его копия жила в loadFromSlot, теперь делится с п.8 «Зеркала памяти».
 */
function applyLoadedPayload(payload) {
  if (dungeons.active) dungeons.exit(player);
  resting = null;
  ui.setRestOverlay(false);

  gs.load(payload.gameState);
  world.chunkManager.importConsumed(payload.world ?? {});
  // П.7: восстановить повороты зеркал святынь и зажечь решённые лучи.
  world.applyShrinePuzzleState?.(gs);

  // Боевое население перерождается: старые тела уходят, точки освобождаются.
  clearAllEnemies();
  // БАГ-ФИКС: Шляпник dispose'ился без вычёркивания из dialogueNpcs —
  // после загрузки рядом со старой точкой стоял невидимый «говорящий» дух.
  if (nightHatter) { despawnNightHatter(); }
  if (herald) { despawnHerald(); }
  if (trader) { despawnTrader(); } // п.7: лоток в сейве не хранится

  player.applySerialized(payload.player);
  if (payload.player?.position) {
    world.chunkManager.teleportTo(player.body.position);
  }
  player.setControlsEnabled(true);
  ui.hideDeath();
  ui.renderSaveSlots(listSaves());
  if (ui.isInventoryOpen) ui.renderInventory(player);
  if (ui.isJournalOpen) ui.renderJournal();
  toast(`Загружено. Счётчик шагов продолжает: ${Math.floor(gs.playTime / 60)} мин.`, 'arcane');
}

function loadFromSlot(slot) {
  const payload = loadPayload(slot);
  if (!payload?.gameState) {
    // БАГ-ФИКС №19: устаревшая версия сейва — НЕ «пустой слот». Сейв есть,
    // но его эпоха несовместима; игрок должен знать, что зеркало не соврало.
    const version = peekSlotVersion(slot);
    if (version !== null && version !== SAVE_VERSION) {
      toast(`Сохранение устарело (стекло v${version}, игра v${SAVE_VERSION}) — забег той эпохи пережить нельзя, начни новый.`, 'hurt');
    } else {
      toast('Слот пуст — зеркало не хранило этот миг.', 'hurt');
    }
    return false;
  }
  applyLoadedPayload(payload);
  // БАГ-ФИКС: раньше возвращался undefined и «ПРОДОЛЖИТЬ» всегда бросало в
  // startNewGame() — старое сохранение не продолжалось никогда.
  return true;
}

// ----------------------------------------------------------------------------
// П.8: «ЗЕРКАЛА-ПАМЯТИ» — экспорт/импорт забега строкой Base64 (стекло
// помнит текст, а не слот браузера: код можно перенести между машинами).
// ----------------------------------------------------------------------------
function exportRunToText() {
  try {
    const bytes = new TextEncoder().encode(JSON.stringify(makePayload()));
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  } catch {
    return null;
  }
}

function importRunFromText(text) {
  try {
    const binary = atob(String(text ?? '').trim());
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const payload = JSON.parse(new TextDecoder().decode(bytes));
    if (!payload?.gameState) return false;
    applyLoadedPayload(payload);
    return true;
  } catch {
    return false;
  }
}

/** Демонтаж всех боевых NPC (загрузка сохранения). */
function clearAllEnemies() {
  for (const enemy of activeEnemies) enemy.dispose();
  activeEnemies.length = 0;
  allies = [];
  nemesis = null;
  for (const chunk of world.chunkManager.chunks.values()) {
    for (const spawn of chunk.enemySpawns) { spawn.claimed = false; spawn.exhausted = false; }
    for (const spawn of chunk.merchantSpawns) { spawn.claimed = false; }
    for (const spawn of chunk.cardGuardSpawns) { spawn.claimed = false; spawn.exhausted = false; }
  }
  for (let i = dialogueNpcs.length - 1; i >= 0; i -= 1) {
    const npc = dialogueNpcs[i];
    if (npc.spawnRef) {
      npc.dispose();
      dialogueNpcs.splice(i, 1);
    }
  }
}

// ----------------------------------------------------------------------------
// ШАГ 1.2: updateWorldNPCs — спавн из точек чанков и деспавн по дистанции.
// Сканирование раз в 0.35 с. RPG: лимит поднят до 12 (мир стал шире).
// ----------------------------------------------------------------------------
const MAX_ACTIVE_ENEMIES = 12;   // защита кадра: больше патрулей — дороже Lambert-свет
const NPC_SPAWN_DISTANCE = 110;  // спавним в предзагруженной зоне, за туманом
const NPC_SPAWN_MIN_DISTANCE = 18; // но не в лицо игроку
const NPC_DESPAWN_DISTANCE = 150;
let npcScanTimer = 0;

function updateWorldNPCs(delta) {
  npcScanTimer -= delta;
  if (npcScanTimer > 0) return;
  npcScanTimer = 0.35;

  const px = player.body.position.x;
  const pz = player.body.position.z;

  // --- СПАВН из точек активных чанков ---
  for (const chunk of world.chunkManager.chunks.values()) {
    for (let i = 0; i < chunk.enemySpawns.length; i += 1) {
      const spawn = chunk.enemySpawns[i];
      if (spawn.claimed || spawn.exhausted) continue;
      if (activeEnemies.length >= MAX_ACTIVE_ENEMIES) break;
      const distance = Math.hypot(spawn.x - px, spawn.z - pz);
      if (distance > NPC_SPAWN_DISTANCE || distance < NPC_SPAWN_MIN_DISTANCE) continue;
      spawn.claimed = true;
      const enemy = new EnemyNPC(engine, {
        name: 'Патруль Красного Двора',
        position: spawn,
        onMessage: toast,
      });
      enemy.spawnRef = spawn;
      wireEnemy(enemy);
      activeEnemies.push(enemy);
    }

    // --- БАГ-ФИКС №16: КАРТОВЫЙ СТРАЖ вернулся в бестиарий живым. Раньше
    // ветка handleEnemyKilled(tag === 'card_guard') была мёртвой (ни один
    // спавн в игре такого врага не создавал). Теперь стража стоит на самих
    // карточных мостах — «часовые первого острова», бело-алые, с узким
    // радиусом обхода, чтобы не шагнуть в бездну: точки спавна кладёт
    // Chunk.js рядом с плитами моста. Лут — по патрульной ветке (он не
    // данжевый), бестиарий метит поле .tag. ---
    for (let i = 0; i < chunk.cardGuardSpawns.length; i += 1) {
      const spawn = chunk.cardGuardSpawns[i];
      if (spawn.claimed || spawn.exhausted) continue;
      if (activeEnemies.length >= MAX_ACTIVE_ENEMIES) break;
      const distance = Math.hypot(spawn.x - px, spawn.z - pz);
      if (distance > NPC_SPAWN_DISTANCE || distance < NPC_SPAWN_MIN_DISTANCE) continue;
      spawn.claimed = true;
      const guard = new EnemyNPC(engine, {
        name: 'Картовый Страж',
        position: spawn,
        onMessage: toast,
        variant: {
          model: 'card_guard', health: 96, damage: 15, speed: 3.0,
          tint: { cloth: 0xe8e0d0, armor: 0xc21830, skin: 0xf6e8ff, rust: 0x14101c, eye: 0xff2e63 },
        },
      });
      guard.tag = 'card_guard';   // маркер бестиария для handleEnemyKilled
      guard.patrolRadius = 2.2;   // постовой моста: не уйти дальше соседних плит
      guard.spawnRef = spawn;
      wireEnemy(guard);
      activeEnemies.push(guard);
    }

    for (let i = 0; i < chunk.merchantSpawns.length; i += 1) {
      const spawn = chunk.merchantSpawns[i];
      if (spawn.claimed) continue;
      const distance = Math.hypot(spawn.x - px, spawn.z - pz);
      if (distance > NPC_SPAWN_DISTANCE) continue;
      spawn.claimed = true;
      const hatter = new HatterNPC(engine, {
        position: spawn, // plain {x,y,z} — конструктор Шляпника это умеет
        onMessage: toast,
      });
      hatter.spawnRef = spawn;
      hatter.onTrade = handleHatterTrade;
      hatter.ctx = npcCtx;
      dialogueNpcs.push(hatter);
    }
  }

  // --- ДЕСПАВН: ушедшие за 150 м и отлежавшие своё трупы ---
  for (let i = activeEnemies.length - 1; i >= 0; i -= 1) {
    const enemy = activeEnemies[i];
    if (enemy.isNemesis) continue; // Кролик не сдаётся и не выгружается
    const distance = Math.hypot(enemy.body.position.x - px, enemy.body.position.z - pz);
    const corpseExpired = !enemy.isAlive && enemy.deathTime > 8;
    // RPG: союзник живёт по таймеру заклинания, а не по дистанции.
    const allyExpired = enemy.isAlly && (enemy.ttl ?? 0) <= 0;
    if (distance > NPC_DESPAWN_DISTANCE || corpseExpired || allyExpired) {
      if (enemy.spawnRef) {
        // Живой патруль вернётся на пост (claim снят); убитый — нет (exhausted).
        if (enemy.isAlive) enemy.spawnRef.claimed = false;
        else enemy.spawnRef.exhausted = true;
      }
      if (enemy.isAlly) {
        const allyIndex = allies.indexOf(enemy);
        if (allyIndex !== -1) allies.splice(allyIndex, 1);
        if (enemy.isAlive) toast('Союзник-осколок рассыпался в блёстки.', 'arcane');
      }
      if (player.target === enemy) player.clearTarget();
      enemy.dispose();
      activeEnemies.splice(i, 1);
    }
  }
  for (let i = dialogueNpcs.length - 1; i >= 0; i -= 1) {
    const npc = dialogueNpcs[i];
    if (!npc.spawnRef) continue; // постоянные обитатели и святыни вечны
    const distance = Math.hypot(npc.position.x - px, npc.position.z - pz);
    if (distance > NPC_DESPAWN_DISTANCE) {
      npc.spawnRef.claimed = false; // Шляпник вернётся в мастерскую
      npc.dispose();
      dialogueNpcs.splice(i, 1);
    }
  }
}

// ----------------------------------------------------------------------------
// ШАГ 4.2: НЕМЕЗИДА. Рассудок < 30 => Кролик появляется в 20 м ЗА СПИНОЙ.
// RPG: третья поимка — концовка «Вечное чаепитие».
// ----------------------------------------------------------------------------
function updateNemesis(delta) {
  nemesisCooldown = Math.max(0, nemesisCooldown - delta);

  // П.12: ОХОТА НА КРОЛИКА. Восстановил рассудок до порога+ в присутствии
  // Немезиды и держишь чистоту 8 секунд — Кролик признаёт поражение и
  // уползает. Победа ни разу не умирая дарит «Лапку вечного опоздания».
  // ПЕРЕБАЛАНС NG+: на кругах Кролик чутче — порог 30 → 35 → 40.
  const rabbitLimit = NG.nemesisThreshold();
  if (nemesis && !player.isDead && player.sanity >= rabbitLimit) {
    nemesisRepelTimer = (nemesisRepelTimer ?? 0) + delta;
    if (nemesisRepelTimer >= 8) {
      nemesisRepelTimer = 0;
      despawnNemesis();
      nemesisCooldown = Difficulty.nemesisCooldown();
      gs.flags.nemesis_repelled = (gs.flags.nemesis_repelled ?? 0) + 1;
      if (gs.deaths === 0 && !gs.flags.hare_foot_claimed) {
        gs.flags.hare_foot_claimed = true;
        giveItem('hare_foot');
        toast('Кролик уполз в часы и обронил лапку. Она тикает в твой ритм.', 'arcane');
      } else {
        toast('Кролик признал поражение и уполз в часы. Рассудок победил.', 'arcane');
      }
      return;
    }
  } else if (nemesisRepelTimer) {
    nemesisRepelTimer = 0; // безумие снова расплылось — отсчёт заново
  }

  // Смерть игрока прогоняет галлюцинацию: после респавна рассудок полон,
  // и заслуженного Кролика придётся заслужить заново.
  if (nemesis && player.isDead) {
    despawnNemesis();
    nemesisCooldown = 30;
    return;
  }
  if (nemesis || nemesisCooldown > 0 || player.isDead || player.sanity >= rabbitLimit) return;

  // «За спиной» = против горизонтальной проекции взгляда.
  const aim = player.aimDirection;
  const backLength = Math.max(0.001, Math.hypot(aim.x, aim.z));
  const backX = player.body.position.x - (aim.x / backLength) * 20;
  const backZ = player.body.position.z - (aim.z / backLength) * 20;
  const groundY = Math.max(world.chunkManager.getHeightAt(backX, backZ), 0) + 1.6;

  nemesis = new NemesisNPC(engine, {
    position: { x: backX, y: groundY, z: backZ },
    onMessage: toast,
  });  noteBestiary('nemesis'); // встречен — записан

  nemesis.onRewind = rewindTime;
  activeEnemies.push(nemesis); // участвует в TAB-локе и получает (бесполезные) удары
  ui.showToast('Позади тикают часы. НЕ ОГЛЯДЫВАЙСЯ.', 'hurt');
}

/** ШАГ 3.4: Time Rewind — Кролик коснулся игрока. */
function rewindTime() {
  gs.flags.rewindCount = (gs.flags.rewindCount ?? 0) + 1;
  if (gs.flags.rewindCount >= 3) {
    despawnNemesis();
    showEnding('devoured');
    return;
  }

  // 1) ВСЯ крафтовая/трофейная экипировка сгорает (артефакты украдены временем).
  //    П.7: остаётся вечный перочинный нож — он не горит и не теряется.
  player.inventory.length = 0;
  player.inventory.push('butter_knife', 'prisoner_rags');
  player.equippedWeapon = 'butter_knife';
  player.equippedArmor = 'prisoner_rags';
  player.recalculateStats();
  player.updateEquipmentVisuals();
  if (ui.isInventoryOpen) ui.renderInventory(player);

  // 2) Телепорт на ~560 м в случайную сторону, строго на твёрдую землю
  //    (п.3: мир ужат до ~1 км полуоси — километровый бросок улетал в бездну).
  const angle = Math.random() * Math.PI * 2;
  const solid = world.chunkManager.findSolidGround(
    player.body.position.x + Math.cos(angle) * 560,
    player.body.position.z + Math.sin(angle) * 560,
  );
  player.body.velocity.set(0, 0, 0);
  player.body.angularVelocity.set(0, 0, 0);
  player.body.position.set(solid.x, solid.y + 2.2, solid.z);
  player.body.wakeUp();
  player.hurtFlash = 0.18; // VHS-спазм кадра без потери Плоти
  world.chunkManager.teleportTo(player.body.position);

  // 3) Кролик исчезает и долго не возвращается — шанс поднять рассудок.
  //    П.10: кулдаун от сложности (Терпимое 120 с / Безжалостное 60 с).
  despawnNemesis();
  nemesisCooldown = Difficulty.nemesisCooldown();

  // 4) Приговор.
  ui.showToast(`Время сожрало твои вещи. Поимка ${gs.flags.rewindCount}/3.`, 'hurt');
}

function despawnNemesis() {
  if (!nemesis) return;
  const index = activeEnemies.indexOf(nemesis);
  if (index !== -1) activeEnemies.splice(index, 1);
  if (player.target === nemesis) player.clearTarget();
  nemesis.dispose();
  nemesis = null;
}

// ----------------------------------------------------------------------------
// RPG: ДИНАМИЧЕСКИЕ NPC (ночной Шляпник, Королевский Гонец) И СОБЫТИЯ
// ----------------------------------------------------------------------------

/** Ночной торговец: является при timeOfDay 21..4 в пределах прогулки. */
function spawnNightHatter(forced = false) {
  if (nightHatter) return;
  const angle = Math.random() * Math.PI * 2;
  const distance = forced ? 24 : 16 + Math.random() * 8;
  const nx = player.body.position.x + Math.cos(angle) * distance;
  const nz = player.body.position.z + Math.sin(angle) * distance;
  const solid = world.chunkManager.findSolidGround(nx, nz);
  nightHatter = new NightHatterNPC(engine, { position: solid, onMessage: toast });
  nightHatter.onTrade = handleHatterTrade;
  nightHatter.ctx = npcCtx;
  dialogueNpcs.push(nightHatter);
  toast('В темноте звякают шестерни: Бродячий Шляпник развёл прилавок.', 'arcane');
}

function despawnNightHatter() {
  if (!nightHatter) return;
  const index = dialogueNpcs.indexOf(nightHatter);
  if (index !== -1) dialogueNpcs.splice(index, 1);
  if (ui.activeNpc === nightHatter) ui.closeDialogue();
  nightHatter.dispose();
  nightHatter = null;
}

/** П.7: БРОДЯЧИЙ ТОРГОВЕЦ — лоток на новом месте каждые игровые сутки. */
let trader = null;
function spawnTrader() {
  if (trader) return;
  // Точка: суша в 60..130 м от игрока (не в лицо — пусть будет мини-поход).
  let solid = null;
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const angle = Math.random() * Math.PI * 2;
    const dist = 60 + Math.random() * 70;
    const ground = world.chunkManager.findSolidGround(
      player.body.position.x + Math.cos(angle) * dist,
      player.body.position.z + Math.sin(angle) * dist,
    );
    if (ground.y > 0.35) { solid = ground; break; }
  }
  if (!solid) {
    solid = world.chunkManager.findSolidGround(player.body.position.x + 60, player.body.position.z + 40);
  }
  trader = new WanderingTraderNPC(engine, { position: solid, onMessage: toast });
  trader.ctx = npcCtx;
  dialogueNpcs.push(trader);
  toast('Где-то звякает медь: Бродячий Торговец раскинул дневной лоток. Золотая метка — на карте [M].', 'arcane');
  audio.playChime?.(0.85);
}

function despawnTrader() {
  if (!trader) return;
  const index = dialogueNpcs.indexOf(trader);
  if (index !== -1) dialogueNpcs.splice(index, 1);
  if (ui.activeNpc === trader) ui.closeDialogue();
  trader.dispose();
  trader = null;
}

/** Королевский Гонец: ищет игрока при репутации Королевы 30+. */
function despawnHerald() {
  if (!herald) return;
  const index = dialogueNpcs.indexOf(herald);
  if (index !== -1) dialogueNpcs.splice(index, 1);
  if (ui.activeNpc === herald) ui.closeDialogue();
  herald.dispose();
  herald = null;
}

function updateDynamicNpcs() {
  const hour = gs.timeOfDay;
  const isNight = hour >= 21 || hour < 4;
  if (isNight && !nightHatter && !dungeons.active) spawnNightHatter();
  if (!isNight && nightHatter) {
    despawnNightHatter();
    toast('Шляпник сматывает прилавок: день принадлежит Гильдии.', 'arcane');
  }

  // Гонец появляется раз в сутки (и при загрузке с репутацией 30+).
  const day = Math.floor(gs.playTime / (24 * 90));
  if (gs.reputation.queen >= 30 && !dungeons.active
    && !herald && gs.flags.heraldDay !== day && !isNight) {
    gs.flags.heraldDay = day;
    const angle = Math.random() * Math.PI * 2;
    const hx = player.body.position.x + Math.cos(angle) * 14;
    const hz = player.body.position.z + Math.sin(angle) * 14;
    const solid = world.chunkManager.findSolidGround(hx, hz);
    herald = new HeraldNPC(engine, { position: solid, onMessage: toast });
    herald.ctx = npcCtx;
    dialogueNpcs.push(herald);
    toast('Трубы валторны: Королевский Гонец ищет тебя с письмом.', 'arcane');
  }
  if (herald && (gs.reputation.queen < 25 || dungeons.active)) despawnHerald();

  // П.7: БРОДЯЧИЙ ТОРГОВЕЦ. Раз в игровые сутки — новая точка; лоток
  // живёт до конца ЕГО дня (дата по playTime). Подземелье спавн откладывает.
  if (!dungeons.active && !trader && gs.flags.traderDay !== day && gs.playTime > 100) {
    gs.flags.traderDay = day;
    spawnTrader();
  }
  if (trader && gs.flags.traderDay !== day) {
    despawnTrader();
    if (!dungeons.active) toast('Торговец свернул лоток до утра: день кончился, медь ушла.', 'arcane');
  }
}

// Случайные события Пустошей (каждые 3-5 минут, только на поверхности).
let dynamicEventTimer = 160 + Math.random() * 100;
let anomalyTimer = 0;   // «Аномалия времени»: твои удары быстрее мира
let tearRainLeft = 0;   // «Грибной дождь»: капли слёз по расписанию
let tearRainNext = 0;

function updateDynamicEvents(delta) {
  // Активные эффекты событий тикают и в меню их не глушим (это мир).
  if (anomalyTimer > 0) anomalyTimer -= delta;
  if (tearRainLeft > 0) {
    tearRainNext -= delta;
    if (tearRainNext <= 0) {
      tearRainNext = 10;
      tearRainLeft -= 1;
      gs.addResource('tear', 1);
      quests.notify('collect', { res: 'tear' });
      toast('Грибной дождь роняет слезу прямо в карман. (+1 Слеза)', 'arcane');
    }
  }

  dynamicEventTimer -= delta;
  if (dynamicEventTimer > 0) return;
  dynamicEventTimer = 180 + Math.random() * 140;

  const roll = Math.random();
  if (roll < 0.3) {
    // НАПАДЕНИЕ НА КАРАВАН: три патруля рвутся к игроку.
    toast('Событие: нападение на караван! Патрули перепутали тебя с добычей.', 'hurt');
    for (let i = 0; i < 3; i += 1) {
      const angle = (i / 3) * Math.PI * 2 + Math.random();
      const ex = player.body.position.x + Math.cos(angle) * 14;
      const ez = player.body.position.z + Math.sin(angle) * 14;
      const solid = world.chunkManager.findSolidGround(ex, ez);
      const enemy = new EnemyNPC(engine, {
        name: 'Караванный налётчик',
        position: { x: solid.x, y: solid.y + 0.6, z: solid.z },
        onMessage: toast,
        variant: { model: 'raider' },
      });
      wireEnemy(enemy);
      activeEnemies.push(enemy);
    }
  } else if (roll < 0.55) {
    // ГРИБНОЙ ДОЖДЬ: три слезы по капле в десять секунд.
    tearRainLeft = 3;
    tearRainNext = 2;
    toast('Событие: грибной дождь. Небо плачет — карманы впитывают.', 'arcane');
  } else if (roll < 0.8) {
    // АНОМАЛИЯ ВРЕМЕНИ: 20 секунд ускоренных размашистостей.
    anomalyTimer = 20;
    toast('Событие: аномалия времени. Твои атаки на время быстрее мира.', 'arcane');
  } else {
    // РЕДКИЙ ТОРГОВЕЦ: Бродячий Шляпник раньше ночи.
    spawnNightHatter(true);
    toast('Событие: редкий торговец заблудился у тебя под ногами.', 'arcane');
  }
}

// ----------------------------------------------------------------------------
// RPG: ВЫЖИВАНИЕ (голод/усталость) + перцепция/штрафы тела
// ----------------------------------------------------------------------------

function updateSurvival(delta) {
  // П.10: сложность Зазеркалья подкручивает темп голода.
  // П.3: споровая похлёбка из котелка замедляет его ещё вдвое (с запасом сытости).
  gs.hunger = Math.min(100, gs.hunger + (delta / 30) * Difficulty.hunger()
    * (player._mealFullTimer > 0 ? 0.45 : 1));
  gs.fatigue = Math.min(100, gs.fatigue + delta / 60);     // +1 за 60 с
  // world.updateAtmosphere уже тикает время, таймер погоды и кулдаун алтаря.

  // Штрафы тела (Player читает их как множители).
  let regen = 1;
  let move = 1;
  let attack = 1;
  if (gs.hunger > 60) regen *= 0.8;
  if (gs.hunger > 85) move *= 0.78;
  if (gs.fatigue > 60) { attack *= 1.15; regen *= 0.85; }
  if (gs.fatigue > 85) { move *= 0.85; attack *= 1.2; }
  player.regenBodyPenalty = regen;
  player.moveBodyPenalty = move;
  player.attackBodyPenalty = attack;

  // Голод 100: тело начинает есть само себя.
  if (gs.hunger >= 100) {
    updateSurvival._starve = (updateSurvival._starve ?? 0) + delta;
    if (updateSurvival._starve >= 5) {
      updateSurvival._starve = 0;
      player.takeDamage(2, 'голод грызёт рёбра');
      if (!player.isDead) toast('Голод грызёт рёбра. Съешь гриб или хлеб снов.', 'hurt');
    }
  }

  // Перцепция врагов: ночь, дождь и туман укрывают; Плащ из спор — тем более.
  const night = gs.timeOfDay >= 21 || gs.timeOfDay < 5;
  const weatherFactor = gs.weather === 'fog' ? 0.7 : (gs.weather === 'rain' ? 0.85 : 1);
  const armorFactor = player.equippedArmor === 'swamp_cloak' ? 0.75 : 1;
  player.perceptionFactor = (night ? 0.85 : 1) * weatherFactor * armorFactor;
  // П.6: кислотный туман (ночное событие) дополнительно прячет героя.
  if (worldEvent.id === 'acid_fog') player.perceptionFactor *= 0.6;

  // Аномалия времени: 20 секунд быстрых рук.
  if (anomalyTimer > 0) player.attackBodyPenalty *= 0.85;
}

// ----------------------------------------------------------------------------
// RPG: ЗАДАЧИ КАЖДУЮ СЕКУНДУ (музыка, часы, открытия, автозаписи чанков)
// ----------------------------------------------------------------------------

let secondTimer = 0;
let discoveryTimer = 0;
let questPollTimer = 0;
let lastChunkKey = null;
let wasDead = false;
let menuPauseSlept = false; // БАГ-ФИКС №28: мы усыпили тело героя на время окна

// ----------------------------------------------------------------------------
// П.6: МИРОВЫЕ СОБЫТИЯ НОЧИ. Раз в 1–2 игровые сутки тёмное время приносит
// одно из трёх: Кислотный туман, Сход огней (призрачный лоток у очага)
// или Охоту Красного Двора (две ищейки по твоему следу до рассвета).
// ----------------------------------------------------------------------------
const worldEvent = {
  id: null,
  nextAt: 90,        // первое событие возможно рано — ночью первого дня
  hunterA: null,
  hunterB: null,
  wisp: null,
  wispSpot: null,
  endsWhenDead: false,
};

function removeWisp() {
  if (!worldEvent.wisp) return;
  engine.scene.remove(worldEvent.wisp);
  worldEvent.wisp.traverse((object) => {
    object.geometry?.dispose?.();
    object.material?.dispose?.();
  });
  worldEvent.wisp = null;
  const index = world.interactables.findIndex((entry) => entry.id === 'event_wisp');
  if (index >= 0) world.interactables.splice(index, 1);
}

function startWispEvent() {
  // Ближайший открытый очаг (у построек есть kind:'haven' в interactables).
  let spot = null;
  let bestDsq = Infinity;
  for (const entry of world.interactables) {
    if (entry.kind !== 'haven') continue;
    const dx = entry.x - player.body.position.x;
    const dz = entry.z - player.body.position.z;
    const dsq = dx * dx + dz * dz;
    if (dsq < bestDsq) { bestDsq = dsq; spot = entry; }
  }
  if (!spot) return false;

  const group = new THREE.Group();
  const orb = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.5, 0),
    new THREE.MeshBasicMaterial({ color: 0x9adfff, transparent: true, opacity: 0.85 }),
  );
  const light = new THREE.PointLight(0x9adfff, 5, 10, 2);
  group.add(orb, light);
  group.position.set(spot.x, spot.y + 1.7, spot.z);
  engine.scene.add(group);
  worldEvent.wisp = group;
  worldEvent.wispSpot = { x: spot.x, y: spot.y, z: spot.z };
  world.interactables.push({
    kind: 'event_wisp', id: 'event_wisp', label: 'Призрачный лоток ночного схода',
    x: spot.x, y: spot.y + 1, z: spot.z, radius: 3.2, group,
  });
  worldEvent.id = 'wisp';
  toast('Сход огней: у ближнего очага разложил лоток призрачный торговец. Принимает кровь.', 'arcane');
  audio.playChime?.(0.7);
  return true;
}

function startCourtHunt() {
  worldEvent.id = 'court_hunt';
  worldEvent.endsWhenDead = true;
  const spawnHunter = () => {
    const angle = Math.random() * Math.PI * 2;
    const x = player.body.position.x + Math.cos(angle) * 14;
    const z = player.body.position.z + Math.sin(angle) * 14;
    const y = world.chunkManager.getHeightAt(x, z) + 0.7;
    const hunter = new EnemyNPC(engine, {
      name: 'Ищейка Красного Двора',
      position: { x, y, z },
      onMessage: toast,
      variant: {
        model: 'hound', health: 120, damage: 20, speed: 3.1, scale: 1.06,
        tint: { cloth: 0x8f2432, armor: 0xb03a2a, skin: 0xcaa08a, rust: 0x5a1a20 },
      },
    });
    hunter.courtHunter = true;
    hunter._alerted = true; // они УЖЕ идут по следу
    wireEnemy(hunter);
    activeEnemies.push(hunter);
    return hunter;
  };
  worldEvent.hunterA = spawnHunter();
  worldEvent.hunterB = spawnHunter();
  toast('ОХОТА ДВОРА! Две ищейки идут по твоему следу. Награда за их падение — признание Двора.', 'hurt');
  audio.playThunder?.();
}

function endWorldEvent(note) {
  if (worldEvent.wisp) removeWisp();
  worldEvent.id = null;
  worldEvent.hunterA = null;
  worldEvent.hunterB = null;
  worldEvent.wisp = null;
  worldEvent.wispSpot = null;
  worldEvent.endsWhenDead = false;
  if (note) toast(note, 'arcane');
}

/** Тик событий — зовётся раз в секунду из updateEverySecond. */
function updateWorldEvents() {
  const night = gs.timeOfDay >= 22 || gs.timeOfDay < 4.5;

  // Рассвет всё смывает (кроме ищеек: они досидят, пока живы).
  if (worldEvent.id && !night && !worldEvent.endsWhenDead) {
    endWorldEvent('Рассвет смыл ночное событие.');
  }
  // Охота исчерпана смертью ищеек.
  if (worldEvent.id === 'court_hunt'
    && [worldEvent.hunterA, worldEvent.hunterB].every((e) => !e || !e.isAlive)) {
    endWorldEvent('Охота Двора исчерпана — следы пусты.');
  }
  if (worldEvent.id || !night || dungeons.active || nemesis) return;
  if (gs.playTime < worldEvent.nextAt) return;

  // Следующее событие — через 1–2 игровые сутки.
  worldEvent.nextAt = gs.playTime + 2160 * (1 + Math.random());
  const roll = Math.random();
  if (roll < 0.34) {
    worldEvent.id = 'acid_fog';
    toast('Ночь несёт КИСЛОТНЫЙ ТУМАН: враги видят тебя заметно ближе. Прячься смелее — до рассвета.', 'arcane');
  } else if (roll < 0.67) {
    if (!startWispEvent()) worldEvent.id = 'acid_fog';
  } else {
    startCourtHunt();
  }
}

// ----------------------------------------------------------------------------
// П.3: «ШЁПОТ ВЕТРА» — раз в игровые сутки мир нашёптывает место с припасами.
// Метка '?' живёт на карте [M], слух сгорает на рассвете следующего дня.
// ----------------------------------------------------------------------------
const rumor = { day: -1, poiId: null, x: 0, z: 0 };
function refreshRumor() {
  const day = Math.floor(gs.playTime / 2160); // 24 часа по 90 секунд
  if (rumor.day === day) return;
  rumor.day = day;
  rumor.poiId = null;
  if (!world.pois.length) return;
  const poi = world.pois[(day * 7 + 3) % world.pois.length];
  rumor.poiId = poi.id;
  rumor.x = poi.x;
  rumor.z = poi.z;
}
function checkRumorVisit() {
  if (!rumor.poiId || dungeons.active) return;
  const dx = player.body.position.x - rumor.x;
  const dz = player.body.position.z - rumor.z;
  if (dx * dx + dz * dz > 25 * 25) return;
  rumor.poiId = null;
  gs.addResource('shards', 1);
  gs.addResource('blood', 2);
  audio.playChime?.(0.9);
  toast('Шёпот ветра не соврал: в приметном месте — осколок памяти и 2 капли плоти.', 'arcane');
}

// ----------------------------------------------------------------------------
// П.4: СВОИ МЕТКИ на карте [M] — клик по карте; до 5 штук, хранятся в флагах.
// П.5: БЫСТРЫЙ ПЕРЕХОД — клик возле открытого очага/лагеря (повторный клик
// подтверждает перенос; в бою/подземелье/при Кролике маршрут закрыт).
// ----------------------------------------------------------------------------
let mapTeleportPending = null; // { id, t } — ожидание второго клика

function getMapPins() {
  if (!Array.isArray(gs.flags.mapPins)) gs.flags.mapPins = [];
  return gs.flags.mapPins;
}

function teleportToPoi(poi) {
  if (dungeons.active) { toast('Подземные коридоры стирают всякие маршруты.', 'hurt'); return; }
  if (nemesis) { toast('Кролик держит твой след — карта стекает в кроликову нору.', 'hurt'); return; }
  const inCombat = combatEnemies.some((e) => e.isAlive && !e.isAlly && e._alerted);
  if (inCombat) { toast('В бою стекло неповоротливо: сперва разрули схватку.', 'hurt'); return; }
  const ground = world.chunkManager.findSolidGround(poi.x + 1.5, poi.z + 1.5);
  player.body.velocity.set(0, 0, 0);
  player.body.angularVelocity.set(0, 0, 0);
  player.body.position.set(ground.x, ground.y + 1.4, ground.z);
  player.body.wakeUp();
  world.chunkManager.teleportTo(player.body.position);
  audio.playBlink?.();
  toast(`Стекло сложилось и разложилось: «${poi.label}».`, 'arcane');
  autosave();
}

function handleMapClicked(wx, wz, clickRadiusMeters = 20) {
  // П.5: клик ВОЗЛЕ открытого очага — приоритет телепорта (16 м по карте).
  let target = null;
  let bestDsq = 16 * 16;
  for (const poi of gs.discovered ?? []) {
    if (poi.type !== 'camp' && poi.type !== 'landmark') continue;
    const dsq = (poi.x - wx) ** 2 + (poi.z - wz) ** 2;
    if (dsq < bestDsq) { bestDsq = dsq; target = poi; }
  }
  if (target) {
    if (mapTeleportPending?.id === target.id && performance.now() - mapTeleportPending.t < 4000) {
      mapTeleportPending = null;
      teleportToPoi(target);
      return;
    }
    mapTeleportPending = { id: target.id, t: performance.now() };
    toast(`Кликни по «${target.label}» ещё раз — стекло перенесёт.`, 'arcane');
    return;
  }
  mapTeleportPending = null;

  // П.4: свои метки (клик по существующей — снять; иначе — поставить).
  const pins = getMapPins();
  let nearIndex = -1;
  // БАГ-ФИКС №25: порог попадания приходит с карты в метрах от 13 экранных px
  // (зумозависим); на отдалении 20 м — это доли миллиметра экрана, и метки
  // было не снять вовсе.
  let nearDsq = Math.max(20, clickRadiusMeters) ** 2;
  for (let i = 0; i < pins.length; i += 1) {
    const dsq = (pins[i].x - wx) ** 2 + (pins[i].z - wz) ** 2;
    if (dsq < nearDsq) { nearDsq = dsq; nearIndex = i; }
  }
  if (nearIndex >= 0) {
    // Снятая была активной — «министрелка» гаснет; чужая снятая — оставляет
    // стрелку на месте (сравниваем координаты ДО удаления).
    const removed = pins[nearIndex];
    const ap = gs.flags.activePin;
    pins.splice(nearIndex, 1);
    if (ap && Math.abs(ap.x - removed.x) < 0.01 && Math.abs(ap.z - removed.z) < 0.01) {
      delete gs.flags.activePin;
    }
    toast('Метка снята. Стекло забыло про неё.', 'arcane');
    return;
  }
  if (pins.length >= 5) {
    toast('Пять меток — предел памяти стекла. Сними одну сперва.', 'hurt');
    return;
  }
  pins.push({ x: Math.round(wx), z: Math.round(wz) });
  // Пожелание 2: свежая метка становится «целью» — радар покажет стрелку.
  gs.flags.activePin = { x: Math.round(wx), z: Math.round(wz) };
  toast(`Метка поставлена (${pins.length}/5) — стрелка на радаре ведёт к ней.`, 'arcane');
}

// ----------------------------------------------------------------------------
// П.10: СПОРОВИЧОК. Грибной спутник за помощь шаману: трусит за героем,
// попискивает и помечает «!» врагов, которые тебя ещё НЕ заметили (15 м).
// ----------------------------------------------------------------------------
let sporePet = null;
const petPings = [];
function spawnSporePet() {
  if (sporePet) return;
  const group = new THREE.Group();
  const stemMat = new THREE.MeshLambertMaterial({ color: 0xd8cfb8, flatShading: true });
  const capMat = new THREE.MeshLambertMaterial({ color: 0x86ffa4, emissive: 0x2affa4, emissiveIntensity: 0.7, flatShading: true });
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.42, 6), stemMat);
  stem.position.y = 0.21;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), capMat);
  cap.scale.set(1, 0.62, 1);
  cap.position.y = 0.46;
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0a2014 });
  const eyeGeo = new THREE.SphereGeometry(0.028, 5, 4);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.06, 0.3, 0.09);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.06;
  group.add(stem, cap, eyeL, eyeR);
  group.position.copy(player.body.position);
  engine.scene.add(group);
  sporePet = { group, cap, squeakTimer: 2, bobT: 0, healT: 3, biteT: 2.6, stageApplied: 0 };
  applyPetStage(); // п.6: загруженный сейв узнаёт свой возраст сразу
  if (!gs.flags.spore_pet_seen) {
    gs.flags.spore_pet_seen = true;
    toast('Споровичок признал тебя за своё дерево. Теперь он ходит следом и чует неспящих врагов.', 'arcane');
  }
}

// П.6: ЭВОЛЮЦИЯ СПОРОВИЧКА. Угощения слезами (gs.flags.petFed) растят его
// по ступеням: 1 → просто светлячок-нянька; 2 (2 слёзы) — шляпка рассвета,
// ЛЕЧИТ +2 плоти раз в 3 с рядом с хозяином; 3 (4 слёзы) — жало Споробоя,
// КУСАЕТ ближайшего врага раз в 2.6 с. Визуал (рост, наросты) — здесь же.
function applyPetStage() {
  if (!sporePet) return;
  const fed = gs.flags.petFed ?? 0;
  const stage = fed >= 4 ? 3 : fed >= 2 ? 2 : 1;
  if (sporePet.stageApplied === stage) return;
  sporePet.stageApplied = stage;
  sporePet.group.scale.setScalar(stage === 1 ? 1 : stage === 2 ? 1.3 : 1.6);
  if (stage >= 2 && !sporePet.medicCap) {
    const dawnCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.15, 7, 5),
      new THREE.MeshLambertMaterial({ color: 0xff9ad2, emissive: 0xb23a6a, emissiveIntensity: 0.7, flatShading: true }),
    );
    dawnCap.scale.set(1, 0.55, 1);
    dawnCap.position.set(0.13, 0.52, 0.05);
    sporePet.group.add(dawnCap);
    sporePet.medicCap = dawnCap;
  }
  if (stage >= 3 && !sporePet.sting) {
    const sting = new THREE.Mesh(
      new THREE.ConeGeometry(0.05, 0.3, 5),
      new THREE.MeshBasicMaterial({ color: 0xffe066 }),
    );
    sting.rotation.x = -Math.PI / 2;
    sting.position.set(0, 0.3, -0.24);
    sporePet.group.add(sting);
    sporePet.sting = sting;
  }
}

/** П.6: кормёжка слезой (подсказка и вызов — [E] рядом с питомцем). */
function feedSporePet() {
  if (!sporePet) return;
  if (!gs.spend({ tear: 1 })) {
    toast('Споровичок ждёт слёзное угощение (нужна 1 Слёза в припасах).', 'hurt');
    return;
  }
  gs.flags.petFed = (gs.flags.petFed ?? 0) + 1;
  applyPetStage();
  audio.playChime?.(1.35);
  const fed = gs.flags.petFed;
  if (fed === 2) {
    toast('Споровичок подрос: шляпка окрасилась рассветом. Теперь он ЛЕЧИТ тебя рядом (+2 плоти / 3 с).', 'arcane');
  } else if (fed === 4) {
    toast('Споровичок стал Споробоем: выросло жало — теперь он КУСАЕТ врагов поблизости (7 урона / 2.6 с).', 'arcane');
  } else {
    toast(`Споровичок мурчит от угощения (${fed}/4 до жала).`, 'arcane');
  }
}
const _petTarget = new THREE.Vector3();
const _ngTint = new THREE.Color(); // NG+: рабочий буфер тонирующего цвета круга
function updateSporePet(delta) {
  if (!sporePet) return;
  sporePet.bobT += delta;
  // Цель — позади героя (куда спиной смотрит камера).
  const behindX = player.body.position.x + Math.sin(player.cameraYaw) * 1.5;
  const behindZ = player.body.position.z + Math.cos(player.cameraYaw) * 1.5;
  const g = sporePet.group;
  _petTarget.set(behindX, player.body.position.y - 0.95, behindZ);
  g.position.lerp(_petTarget, 1 - Math.exp(-3.2 * delta));
  g.position.y = _petTarget.y + 0.42 + Math.abs(Math.sin(sporePet.bobT * 5.2)) * 0.14;
  g.lookAt(player.body.position.x, g.position.y, player.body.position.z);

  // Уборка отработавших пометок.
  for (let i = petPings.length - 1; i >= 0; i -= 1) {
    const ping = petPings[i];
    ping.life -= delta;
    ping.mesh.rotation.y += delta * 4;
    ping.mesh.position.y += delta * 0.35;
    if (ping.life <= 0) {
      engine.scene.remove(ping.mesh);
      ping.mesh.geometry.dispose();
      ping.mesh.material.dispose();
      petPings.splice(i, 1);
    }
  }
  // Писк-пометка неспящего врага.
  sporePet.squeakTimer -= delta;
  if (sporePet.squeakTimer <= 0) {
    sporePet.squeakTimer = 2.2;
    let victim = null;
    let bestDsq = 15 * 15;
    for (const enemy of combatEnemies) {
      if (!enemy.isAlive || enemy.isAlly || enemy._alerted) continue;
      const dx = enemy.body.position.x - player.body.position.x;
      const dz = enemy.body.position.z - player.body.position.z;
      const dsq = dx * dx + dz * dz;
      if (dsq < bestDsq) { bestDsq = dsq; victim = enemy; }
    }
    if (victim && petPings.length < 3) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 0.42, 4),
        new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      cone.position.set(victim.body.position.x, victim.body.position.y + 2.1 * victim.scaleFactor, victim.body.position.z);
      cone.rotation.x = Math.PI;
      engine.scene.add(cone);
      petPings.push({ mesh: cone, life: 1.6 });
      audio.playDialogueBlip?.(2.1);
    }
  }

  // П.6: роли взрослого Споровичка (стадии от угощений слезами, applyPetStage).
  const petStage = sporePet.stageApplied ?? 1;
  const petDx = sporePet.group.position.x - player.body.position.x;
  const petDz = sporePet.group.position.z - player.body.position.z;
  const petNear = petDx * petDx + petDz * petDz < 7 * 7;
  if (petStage >= 2 && !player.isDead && petNear && player.health < player.maxHealth) {
    // ЛЕКАРЬ: розовая шляпка штопает хозяина (+2 плоти раз в 3 секунды).
    sporePet.healT -= delta;
    if (sporePet.healT <= 0) {
      sporePet.healT = 3;
      player.health = Math.min(player.maxHealth, player.health + 2);
      audio.playChime?.(1.9);
    }
  }
  if (petStage >= 3 && !player.isDead) {
    // ЗАЩИТНИК: жало жалит ближайшего врага хозяина раз в 2.6 секунды.
    sporePet.biteT -= delta;
    if (sporePet.biteT <= 0) {
      sporePet.biteT = 2.6;
      let victim = null;
      let bestDsq = 9 * 9;
      for (const enemy of combatEnemies) {
        if (!enemy.isAlive || enemy.isAlly || enemy.isNemesis) continue;
        const dx = enemy.body.position.x - player.body.position.x;
        const dz = enemy.body.position.z - player.body.position.z;
        const dsq = dx * dx + dz * dz;
        if (dsq < bestDsq) { bestDsq = dsq; victim = enemy; }
      }
      if (victim) {
        victim.takeDamage(7, 'жало Споробоя');
        audio.playDialogueBlip?.(2.4);
      }
    }
  }
}

player.onPetFeed = feedSporePet; // п.6: кормёжка Споровичка [E] рядом с ним

// СПРИНТ «ЗВУК»: состояние детекторов «событие случилось» между тиками.
let prevCombatMode = 'waste'; // для стингера победы (бой стих, герой жив)
let prevDead = false;         // для стингера гибели (фронт isDead)
let mumbleCooldown = 3;       // пауза между бормотаниями ближайшего NPC
// Реверберация по местности: сырое эхо пустошей < сырые залы дворца/подземелья.
const BIOME_REVERB = { 0: 0.08, 1: 0.1, 2: 0.16, 3: 0.2, 4: 0.12, 5: 0.14 };

function updateEverySecond() {
  // Часы/погода/биом в HUD.
  const biomeId = world.chunkManager.sampler.getBiomeId(player.body.position.x, player.body.position.z);
  ui.updateClock(gs, BIOME_META[biomeId]?.name ?? 'Пустоши');

  // Динамическая музыка: босс > бой > безумие > подземелье > биом.
  let mode = BIOME_META[biomeId]?.music ?? 'waste';
  let combat = false;
  let boss = false;
  let alertedCount = 0;
  for (const enemy of combatEnemies) {
    if (!enemy.isAlive || enemy.isAlly) continue;
    if (enemy._alerted) { combat = true; alertedCount += 1; }
    if (enemy.isBoss && enemy._alerted) boss = true;
  }
  if (ui.isEndingOpen) mode = 'ending';
  else if (boss) mode = 'boss';
  else if (nemesis) mode = 'madness';
  else if (combat) mode = 'combat';
  else if (dungeons.active) mode = 'dungeon';
  else if (player.sanity < 25) mode = 'madness';
  audio.setMusicMode(mode);
  // Стингер ПОБЕДЫ: боевой/боссовый режим рассосался, а герой стоит.
  const wasBattle = prevCombatMode === 'combat' || prevCombatMode === 'boss';
  if (wasBattle && mode !== 'combat' && mode !== 'boss' && !player.isDead) {
    audio.playStinger?.('victory');
  }
  prevCombatMode = mode;
  // Стингер ГИБЕЛИ: фронт isDead вверх (один раз на смерть).
  if (player.isDead && !prevDead) audio.playStinger?.('death');
  prevDead = player.isDead;

  // П.13: НАКАЛ БОЕВОЙ ТЕМЫ — босс 1.0, свалка 0.75, единичный бой 0.5,
  // плюс надбавка за раны героя; в покое тема дышит ровно.
  let intensity = 0.15;
  if (boss) intensity = 1;
  else if (combat) intensity = alertedCount >= 3 ? 0.75 : 0.5;
  intensity = Math.min(1, intensity + (1 - player.health / Math.max(1, player.maxHealth)) * 0.2);
  audio.setIntensity(intensity);

  // Погода в звук: дождь/гроза шумят, гроза бьёт раскатами.
  audio.setRainLevel(gs.weather === 'rain' ? 0.45 : (gs.weather === 'storm' ? 0.85 : 0));

  // БИОМНЫЙ ЭМБИЕНТ + РЕВЕРБЕРАЦИЯ: в подземелье капли и длинное эхо,
  // снаружи — голос биома; гроза разгоняет «ветер» любого слоя.
  audio.setBiomeAmbient?.(dungeons.active ? 'dungeon' : biomeId, { wind: gs.weather === 'storm' ? 1.5 : 1 });
  audio.setReverbEnv?.(
    dungeons.active ? 0.3 : (BIOME_REVERB[biomeId] ?? 0.08),
    dungeons.active ? 'long' : 'short',
  );

  // БОРМОТАНИЕ NPC: ближайший живой собеседник в слышимости иногда ворчит.
  mumbleCooldown -= 1;
  if (mumbleCooldown <= 0) {
    mumbleCooldown = 6 + Math.random() * 10;
    const px = player.body.position.x, pz = player.body.position.z;
    let nearest = null; let best = 8.5 * 8.5;
    for (const npc of dialogueNpcs) {
      if (!npc?.position || npc.isAlive === false) continue;
      const dx = npc.position.x - px, dz = npc.position.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < best) { best = d2; nearest = npc; }
    }
    if (nearest) {
      audio.playMumble?.(0.75 + ((nearest.name?.length ?? 7) % 5) * 0.14,
        { x: nearest.position.x, z: nearest.position.z });
    }
  }

  // П.3: слух дня; посещение точки — награда.
  refreshRumor();
  checkRumorVisit();

  // П.6: ночные мировые события (туман/лоток/охота).
  updateWorldEvents();

  // П.15: угли-напарники — у живого очага рассудок медленно штопается.
  if (player.nearbyHaven && !combat && !player.isDead) {
    player.sanity = Math.min(player.maxSanity, player.sanity + 2);
  }

  // П.10: Споровичок появляется, когда шаман передал «Голос бездны».
  if (!sporePet && gs.questFlags?.voice_of_abyss) spawnSporePet();

  updateDynamicNpcs();
}

function updateDiscoveries() {
  // Открытие POI (карта [M]): подошёл на 45 м — место записано в журнал.
  for (const poi of world.pois) {
    const dx = poi.x - player.body.position.x;
    const dz = poi.z - player.body.position.z;
    if (dx * dx + dz * dz > 45 * 45) continue;
    if (gs.addDiscovery(poi)) {
      toast(`Открыто место: ${poi.label}. [M] — карта.`, 'arcane');
      audio.playChime?.(1.05, { x: poi.x, z: poi.z }); // п.4: позиционный перезвон
      audio.playStinger?.('discovery'); // короткая фраза «мир стал больше»
    }
  }
}

function updateChunkAutosave() {
  const key = `${Math.floor(player.body.position.x / 64)}|${Math.floor(player.body.position.z / 64)}`;
  gs.visitedChunks[key] = true;
  if (key !== lastChunkKey) {
    lastChunkKey = key;
    autosave();
  }
}

// ----------------------------------------------------------------------------
// UI-каркас
// ----------------------------------------------------------------------------

ui.setFocusCallback(() => {
  audio.unlock(); // первый жест: будим Web Audio и запускаем дрон-эмбиент
  player.captureInput({ requestPointerLock: true });
});

ui.bindGame({
  player, gs, quests,
  chunkManager: world.chunkManager,
  // П.3: метка дневного слуха на карте [M] (null — день не шепчет).
  getRumor: () => (rumor.poiId ? rumor : null),
  // П.4/П.5: свои метки + клики по карте; П.12: след Кролика на карте.
  getPins: () => (Array.isArray(gs.flags.mapPins) ? gs.flags.mapPins : []),
  getActivePin: () => gs.flags.activePin ?? null,
  onMapClicked: (wx, wz) => handleMapClicked(wx, wz),
  getNemesisMark: () => (nemesis ? { x: nemesis.body.position.x, z: nemesis.body.position.z } : null),
  // П.7: золотая метка дневного лотка Бродячего Торговца (null — день ушёл).
  getTraderMark: () => (trader ? { x: trader.position.x, z: trader.position.z } : null),
  // П.8: модал импорта передаёт строку на проверку.
  onShareImport: (text) => ui.registerShareImportHandler?.(text),
  onOverlayOpened: () => {
    player.setControlsEnabled(false);
    if (document.pointerLockElement === engine.renderer.domElement) document.exitPointerLock();
  },
  onOverlayClosed: () => {
    if (!player.isDead && !ui.isBlockingInput()) {
      player.setControlsEnabled(true);
      player.resumeLookAfterDialogue();
    }
  },
  onStatUpgrade: (statId) => {
    if (!gs.spend({ shards: 1 })) { toast('Нужен Осколок Памяти.', 'hurt'); return; }
    gs.stats[statId] += 1;
    player.recalculateStats();
    if (gs.stats[statId] >= 20) grantAchievement('ascetic');
    toast(`Стат повышен. Тело стало чуть честнее.`, 'arcane');
    ui.renderCharacter();
  },
  onSkillLearn: (branchId) => {
    const verdict = canLearnNext(gs, branchId);
    if (!verdict.ok) { toast(verdict.reason, 'hurt'); return; }
    gs.spend({ shards: 1 });
    gs.skills[branchId] += 1;
    player.recalculateStats();
    audio.playStinger?.('skill'); // осколок памяти стал навыком
    if (gs.skills[branchId] >= 5) grantAchievement('master_path');
    toast(`Изучено: «${SKILL_BRANCHES[branchId].nodes[gs.skills[branchId] - 1].name}».`, 'arcane');
    ui.renderCharacter();
  },
  onCraft: (recipe) => {
    if (recipe.station === 'altar') {
      // ПОДНОШЕНИЯ АЛТАРЮ: не предмет, а внимание Королевы. Кулдаун 45 с.
      if (gs.altarCooldown > 0) { toast('Алтарь занят перевариванием.', 'hurt'); return; }
      if (!gs.spend(recipe.cost)) { toast('Жертвенного не хватает.', 'hurt'); return; }
      gs.altarCooldown = 45;
      changeReputation('queen', recipe.id === 'offer_tear' ? 6 : 4);
      quests.notify('collect', { res: recipe.id === 'offer_tear' ? 'tear' : 'blood' });
      audio.playChime?.(0.8);
      toast('Алтарь принял жертву. Где-то выше облако улыбнулось.', 'arcane');
    } else {
      if (recipe.once && gs.crafted[recipe.id]) return;
      if (!gs.spend(recipe.cost)) { toast('Материалов не хватает — мир не кредитует.', 'hurt'); return; }
      if (recipe.result?.item) giveItem(recipe.result.item);
      if (recipe.result?.resources) {
        for (const [res, amount] of Object.entries(recipe.result.resources)) gs.addResource(res, amount);
        toast('Механизм крякнул и выдал результат.', 'arcane');
      }
      if (recipe.once) gs.crafted[recipe.id] = true;
      gs.craftedStations[recipe.station] = true;
      const stations = gs.craftedStations;
      if (stations.forge && stations.alchemy && stations.clockwork) grantAchievement('artisan');
      audio.playChime?.(1.4);
    }
    ui.renderCrafting();
    if (ui.isInventoryOpen) ui.renderInventory(player);
  },
  onSaveSlot: (slot) => saveToSlot(slot),
  onLoadSlot: (slot) => loadFromSlot(slot),
  onEndingContinue: () => {
    ui.closeEnding(false);
    toast('Мир отпустил тебя обратно. Броди — итоги уже записаны.', 'arcane');
  },
  onEndingRestart: () => {
    // Честный реролл: стираем слоты и перезапускаем мир с чистым GameState.
    for (const slot of [1, 2, 3]) {
      try { localStorage.removeItem(`mirrorPrison_save_slot_${slot}`); } catch { /* storage недоступен */ }
    }
    try { localStorage.removeItem('mirrorPrison_autosave'); } catch { /* ignore */ }
    window.location.reload();
  },
});

// ----------------------------------------------------------------------------
// СПРИНТ 4: ПАУЗА [P]. Физика, AI и стриминг замирают; render продолжает
// работать (кадр не «зависает» чёрным), эмбиент приглушается.
// ----------------------------------------------------------------------------
let isPaused = false;
function setPaused(value) {
  if (isPaused === value || player.isDead) return;
  isPaused = value;
  ui.setPauseVisible(isPaused);
  if (isPaused) ui.renderSaveSlots(listSaves());
  audio.setPaused(isPaused);
  if (isPaused) {
    player.setControlsEnabled(false);
    if (document.pointerLockElement === engine.renderer.domElement) document.exitPointerLock();
  } else if (!ui.isBlockingInput()) {
    player.setControlsEnabled(true);
    player.resumeLookAfterDialogue();
  }
}
ui.bindPause(() => setPaused(false)); // кнопка «ПРОДОЛЖИТЬ»

// ----------------------------------------------------------------------------
// НАКАТ: ОБОЛОЧКА — ГЛАВНОЕ МЕНЮ, НАСТРОЙКИ, ПРОЛОГ, ОБУЧЕНИЕ, ТРЕКЕР ЗАДАЧ
// ----------------------------------------------------------------------------

const SETTINGS_KEY = 'mirrorPrison_settings';

/** appState: 'menu' → 'prologue' → 'game'. В menu/prologue игра показана
 *  блюром/летербоксом, физика не тикает, камерой рулит риг. */
let appState = 'menu';
const cinematic = { mode: 'none', t: 0, shot: 0 }; // риг камеры меню/пролога

let settings = loadSettings();
function loadSettings() {
  const defaults = { volume: 0.9, sensitivity: 1, quality: 'medium', crt: true, lang: 'ru', difficulty: 'normal' };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch (err) { /* приватный режим — живём на дефолтах */ }
  return defaults;
}
function applySettings(next) {
  settings = { ...settings, ...next };
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (err) { /* не критично */ }
  player.mouseSensitivity = settings.sensitivity;
  engine.setCRTLens(settings.crt);
  // П.5: «фишай» на HUD — весь интерфейс получает стекло старой трубки.
  document.body.classList.toggle('crt-on', settings.crt !== false);
  engine.setVisualQuality(settings.quality);
  if (audio.masterGain) audio.masterGain.gain.value = settings.volume;
  // П.14: язык оболочки (меню/настройки/пауза/HUD-подписи/обучение).
  setLang(settings.lang ?? 'ru');
  ui.applyLocale?.();
  // П.10: сложность Зазеркалья (темп голода, урон врагов, кулдаун Кролика).
  Difficulty.key = settings.difficulty ?? 'normal';
}

ui.applySettings(settings);
applySettings(settings);
ui.bindShell({
  onNewGame: () => startNewGame(),
  onContinue: () => continueGame(),
  onSettingsChange: (next) => applySettings(next),
  onNGPlus: () => startNGPlus(),
});

// Пожелание: отдельной кнопки языка в меню БОЛЬШЕ НЕТ — переключатель живёт
// внутри настроек (селект #set-lang, обрабатывается ui → onSettingsChange).
document.querySelector('#pause-settings')?.addEventListener('click', () => {
  ui.setPauseVisible(false);
  ui.showSettings('pause');
});

// Пожелание 3: экспорт/импорт ушёл из паузы (там место решениям). Вместо
// «Зеркал-памяти» — честный выход. Перед уходом забег СОХРАНЯЕТСЯ в автослот:
// возвращение в меню равносильно «сохранить и выйти», приложение тоже.
document.querySelector('#pause-menu')?.addEventListener('click', () => {
  autosave();
  toast('Забег сохранён. Меню ждёт.', 'arcane');
  setTimeout(() => window.location.reload(), 350);
});
document.querySelector('#pause-quit')?.addEventListener('click', () => {
  autosave();
  toast('Забег сохранён — вкладку можно закрывать.', 'arcane');
  setTimeout(() => window.close(), 350);
});

// П.9: ЗАЛ ЭХА (меню) — сквозная галерея всех забегов.
const BESTIARY_NAMES = {
  patrol: 'Патрули Пустошей', card_guard: 'Картовая стража', nemesis: 'Кролик-Хронометр',
  boss_bog: 'Идол Топи', boss_clock: 'Лик Часов', boss_ash: 'Рыцарь Пепла',
  boss_crystal: 'Голем Кристалла', boss_queen: 'Королева Зеркал',
};
function openLegacyHall() {
  const legacy = loadLegacy();
  const names = (ids) => ids.map((id) => ITEMS[id]?.name ?? id).join(' · ');
  const endingNames = legacy.endings.map((k) => ENDINGS[k]?.title ?? k).join(' · ');
  const beastNames = legacy.bestiary.map((id) => BESTIARY_NAMES[id] ?? id).join(' · ');
  ui.showLegacy({
    cycles: Math.max(legacy.cycles, loadEcho()),
    weapons: names(legacy.weapons) || '— пока пусто —',
    artifacts: names(legacy.artifacts) || '— пока пусто —',
    endings: endingNames || '— ни одного финала —',
    bestiary: beastNames || '— никто не встречен —',
  });
}
document.querySelector('#menu-legacy')?.addEventListener('click', () => openLegacyHall());
// П.8: стекло принимает/отвергает строку забега (дёргает UI модала импорта).
ui.registerShareImportHandler = (text) => {
  if (importRunFromText(text)) {
    ui.hideShare();
    setPaused(false);
    toast('Забег принят стеклом. Шаги продолжаются.', 'arcane');
  } else {
    toast('Строка не прошла сквозь стекло — обрезана или чужая.', 'hurt');
  }
};

/** Пролог: пять плашек. Текст лаконичный, но кто/где/почему — закрыто. */
const PROLOGUE_FRAMES = [
  { text: 'Я помню зеркало в коридоре больницы. Оно зазубрило мой силуэт — и не отпустило.', dur: 5.4 },
  { text: 'Я — Тень, отражение, которое перебрало грани. Теперь это мои Пустоши: Зазеркалье, расколотое на три осколка.', dur: 5.8 },
  { text: 'Королева прячется в стекле. Её Двор решает, чужой ты здесь — или свой. Даже туман ведёт счёт моим поступкам.', dur: 5.6 },
  { text: 'Три осколка — Желание, Время, Истина. Три ключа. Три решения, которые нельзя будет отменить.', dur: 5.4 },
  { text: 'Записка прошлого гостя гласила: «Огни у построек — твои. Огни в чистом поле — чьи-то ещё». Вперёд.', dur: 5.6 },
];

function startNewGame() {
  ui.hideMainMenu();
  ui.fade(500);
  appState = 'prologue';
  cinematic.mode = 'prologue';
  cinematic.t = 0;
  cinematic.shot = 0;
  player.setControlsEnabled(false);
  player.cinematic = true;
  audio.unlock?.();
  ui.runCinematic(PROLOGUE_FRAMES, { onDone: () => finishPrologue() });
}

/**
 * П.1: «НОВЫЙ КРУГ ЗА СТЕКЛОМ» (NG+). Стираем слоты, помечаем флаг круга
 * и перезагружаем мир: свежий GameState, но враги живучее (NG.hpMult),
 * а багаж (навыки/статы/артефакты) въедет обратно при сборке (см. конец файла).
 */
function startNGPlus() {
  // П.9: Зал Эха фиксирует число кругов.
  const legacy = loadLegacy();
  legacy.cycles = Math.max(legacy.cycles, loadEcho());
  saveLegacy(legacy);
  for (const slot of [1, 2, 3]) {
    try { localStorage.removeItem(`mirrorPrison_save_slot_${slot}`); } catch { /* ignore */ }
  }
  try { localStorage.removeItem('mirrorPrison_autosave'); } catch { /* ignore */ }
  try { localStorage.setItem('mirror_prison_ng_pending', '1'); } catch { /* ignore */ }
  window.location.reload();
}

function finishPrologue() {
  ui.fade(500);
  appState = 'game';
  cinematic.mode = 'none';
  player.cinematic = false;
  player.setControlsEnabled(true);
  startTutorial();
  toast(t('wake_toast'), 'arcane');
  toast('Пустоши узнали твой шаг. Следуй за золотым маяком — это твоя задача.', 'arcane');
}

function continueGame() {
  const saves = listSaves().filter((slot) => slot && slot.exists);
  if (saves.length === 0) { startNewGame(); return; }
  saves.sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));
  const slot = saves[0].slot;
  if (loadFromSlot(slot)) {
    ui.hideMainMenu();
    ui.fade(500);
    appState = 'game';
    cinematic.mode = 'none';
    player.setControlsEnabled(true);
    if (!gs.flags.tutorialDone) startTutorial();
    updateTracker(true);
  } else {
    startNewGame();
  }
}

// --- Меню-камера (ленивый ракурс над спавном) и камера пролога (ключи). ---
const _menuCamPos = new (Object.getPrototypeOf(engine.camera.position).constructor)();
function updateCinematicCamera(delta) {
  cinematic.t += delta;
  const spawn = world.playerSpawn;
  if (cinematic.mode === 'menu' || cinematic.mode === 'prologue') {
    const angle = cinematic.t * (cinematic.mode === 'menu' ? 0.05 : 0.032) + 2.1;
    const radius = cinematic.mode === 'menu' ? 26 : 15 - Math.min(6, cinematic.t * 0.16);
    const height = cinematic.mode === 'menu' ? 15 : 9 - Math.min(4, cinematic.t * 0.1);
    _menuCamPos.set(
      spawn.x + Math.cos(angle) * radius,
      spawn.y + height,
      spawn.z + Math.sin(angle) * radius,
    );
    engine.camera.position.lerp(_menuCamPos, Math.min(1, delta * 1.6));
    engine.camera.lookAt(spawn.x, spawn.y + 1.2, spawn.z);
  }
}

// --- ОБУЧЕНИЕ: по одной контекстной подсказке, как в AAA. Не мешает HUD. ---
const tut = { active: false, step: 0, timer: 0, spokeOnce: false };
// П.14: html — функция, чтобы текст строился на текущем языке в момент показа.
const TUT_STEPS = [
  { id: 'move', html: () => t('tut_move'), done: () => player.body.position.distanceTo(world.playerSpawn) > 3.2 },
  { id: 'look', html: () => t('tut_look'), done: () => player.tutorialStats.look > 260 },
  { id: 'sprint', html: () => t('tut_sprint'), done: () => player.tutorialStats.sprint > 1.1 },
  { id: 'jump', html: () => t('tut_jump'), done: () => player.tutorialStats.jumped },
  { id: 'block', html: () => t('tut_block'), done: () => player.tutorialStats.block },
  { id: 'spell', html: () => t('tut_spell'), done: () => player.tutorialStats.spell },
  { id: 'talk', html: () => t('tut_talk'), done: () => tut.spokeOnce },
];
function startTutorial() {
  if (gs.flags.tutorialDone) return;
  tut.active = true;
  tut.step = 0;
  tut.timer = 0;
  ui.showHint(TUT_STEPS[0].html());
}
function updateTutorial(delta) {
  if (!tut.active || ui.isBlockingInput()) return;
  tut.timer += delta;
  // П.4: МГНОВЕННАЯ РЕАКЦИЯ. Подсказки больше не висят по 30 секунд:
  // - таймаут шага сокращён до 12 с;
  // - если игрок УЖЕ сделал то, о чём просит текущая (и следующая, и следующая…)
  //   подсказка, цепочка мгновенно проматывается вперёд за один кадр.
  let hops = 0;
  let step = TUT_STEPS[tut.step];
  while (step && (step.done() || tut.timer > 12) && hops < 8) {
    tut.step += 1;
    tut.timer = 0;
    hops += 1;
    step = TUT_STEPS[tut.step];
  }
  if (hops === 0) return;
  if (step) ui.showHint(step.html());
  else finishTutorial();
}
function finishTutorial() {
  tut.active = false;
  gs.flags.tutorialDone = true;
  ui.hideHint();
  toast(t('tut_done'), 'arcane');
  updateTracker(true);
}
// «Поговорил хоть раз» — для шага talk.
const _origDialogueOpen = ui.onDialogueOpened;
ui.onDialogueOpened = (npc) => { tut.spokeOnce = true; _origDialogueOpen?.(npc); };

// --- ТРЕКЕР ЗАДАЧ + МАЯК: куда идти — всегда ясно. ---
const TRACKER_ORDER = ['main_desire', 'main_time', 'main_truth', 'whisper_below', 'clockmaker_apprentice', 'crimson_trail', 'mushroom_shaman', 'stolen_time', 'last_hatter', 'blood_garden', 'queen_memory', 'free_prisoner'];
const QUEST_TARGET = {
  main_desire: [() => world.loreSpots.shrineDesire, () => world.loreSpots.gardener],
  main_time: [() => world.loreSpots.shrineTime, () => world.loreSpots.clockmaker],
  main_truth: [() => world.loreSpots.shrineTruth, () => world.interactables.find((e) => e.id === 'dungeon_4')],
  whisper_below: [() => world.loreSpots.stone, () => world.loreSpots.stone],
  clockmaker_apprentice: [() => world.interactables.find((e) => e.id === 'dungeon_1'), () => world.loreSpots.clockmaker],
  crimson_trail: [() => null, () => world.loreSpots.wanderer],
  mushroom_shaman: [() => world.loreSpots.shaman, () => world.loreSpots.shaman],
  stolen_time: [() => world.interactables.find((e) => e.id === 'dungeon_1')],
  last_hatter: [() => world.interactables.find((e) => e.id === 'dungeon_4')],
  blood_garden: [() => world.loreSpots.gardener, () => world.loreSpots.gardener],
  queen_memory: [() => null],
  free_prisoner: [() => world.interactables.find((e) => e.kind === 'portal' && e.id !== 'dungeon_4')],
};

function updateTracker(force = false) {
  if (appState !== 'game' || dungeons.active) { world.setBeaconTarget(null); ui.updateTracker(null); if (!dungeons.active) return; }
  let chosen = null;
  for (const id of TRACKER_ORDER) {
    if (quests.isActive(id)) { chosen = id; break; }
  }
  if (!chosen) {
    world.setBeaconTarget(null);
    ui.updateTracker(null);
    return;
  }
  const stage = quests.currentStage(chosen);
  const stageIndex = quests.stageIndex(chosen);
  const targetFn = QUEST_TARGET[chosen]?.[Math.min(stageIndex, (QUEST_TARGET[chosen]?.length ?? 1) - 1)];
  const target = targetFn ? targetFn() : null;
  let distance = NaN;
  if (target && Number.isFinite(target.x)) {
    const dx = target.x - player.body.position.x;
    const dz = target.z - player.body.position.z;
    distance = Math.hypot(dx, dz);
    world.setBeaconTarget(target.x, (target.y ?? 0) + 0.2, target.z);
  } else {
    world.setBeaconTarget(null);
  }
  ui.updateTracker({
    title: questsName(chosen),
    text: stage?.text ?? '',
    distance,
  });
}

/** Имя квеста из реестра (QuestSystem хранит дефиниции внутри QUESTS). */
function questsName(id) {
  return QUESTS[id]?.name ?? id;
}

window.addEventListener('keydown', (event) => {
  if (event.code !== 'KeyP') return;
  if (ui.isBlockingInput()) return; // экраны важнее паузы
  event.preventDefault();
  setPaused(!isPaused);
});

// НАКАТ: пропуск катсцены пролога — [E]/[SPACE]/[ESC] (кнопка мышью тоже есть).
window.addEventListener('keydown', (event) => {
  if (!ui.isCinematic) return;
  if (event.code === 'KeyE' || event.code === 'Space' || event.code === 'Escape') {
    event.preventDefault();
    ui._skipCinematic();
  }
});

ui.setDialogueCallbacks({
  onOpen: (npc) => {
    player.setControlsEnabled(false);
    // RPG: вход к святыне засчитывает «добрался» (первая стадия мейн-квеста).
    if (typeof npc?.npcKey === 'string' && npc.npcKey.startsWith('shrine_')) {
      const flag = `reached_${npc.npcKey}`;
      if (!gs.flags[flag]) {
        gs.flags[flag] = true;
        quests.notify('flag', { flag });
      }
    }
    // Ночной торговец знакомит с квестом «Последний Шляпник» с первых слов.
    if (npc?.npcKey === 'night_hatter' && !gs.quests.last_hatter) {
      quests.start('last_hatter');
    }
  },
  onClose: () => {
    if (!player.isDead) {
      if (!ui.isBlockingInput()) {
        player.setControlsEnabled(true);
        player.resumeLookAfterDialogue();
        ui.showToast('Туман снова разрешил тебе двигаться.', 'arcane');
      }
      autosave(); // разговоры меняют судьбы — фиксируем
    }
  },
});

// (стартовые тосты перенесены: показываются при входе в игру из пролога)


// ----------------------------------------------------------------------------
// П.10: СОЧНОСТЬ БОЯ (combat juice). Два акцента, которые делают удар УДАРОМ:
// - HIT-STOP: на долю секунды симуляция замедляется до ×0.12 — тяжёлые
//   попадания, криты и парирования читаются телом, а не логом;
// - СКРИНШЕЙК: затухающий шум камеры поверх следящего рига (применяем
//   ПОСЛЕ player.postPhysics, где камера ставится на рельсы, до render).
// Оба эффекта живут в реальном времени кадра (не в simDelta) и не лезут
// в геймплейную математику: урона, таймеров и репутаций они не касаются.
// ----------------------------------------------------------------------------
let hitStopTimer = 0;
let _stepDustT = 0; // п.3: каденция пыли из-под ног
let shakeTime = 0;
let shakeAmp = 0;

function addShake(amp) {
  shakeAmp = Math.max(shakeAmp, amp);
  shakeTime = 0.3;
}

/** Карта акцентов боя → дозы замирания и тряски. Зовётся из Player (onJuice). */
function combatJuice(kind, pos = null) {
  switch (kind) {
    case 'crit': hitStopTimer = Math.max(hitStopTimer, 0.06); addShake(0.14); break;
    case 'heavy': hitStopTimer = Math.max(hitStopTimer, 0.075); addShake(0.2); break;
    case 'parry': hitStopTimer = Math.max(hitStopTimer, 0.11); addShake(0.3); break;
    case 'plunge': hitStopTimer = Math.max(hitStopTimer, 0.07); addShake(0.22); break;
    case 'kill': addShake(0.16); break;
    case 'hurt': addShake(0.11); break;
    default: break;
  }
  // П.3 «КАРТИНКА»: GPU-искры/пыль в точке контакта (pos передаёт Player).
  // Старые спрайт-бёрсты Player'а остаются — они геометричны, эти — световой
  // довесок сверху, bloom их доедает.
  if (pos) {
    switch (kind) {
      case 'crit':
        particles.burst('spark', pos.x, pos.y, pos.z, 14, { color: 0xffd76b, up: 0.7, speed: 1.1 });
        break;
      case 'heavy':
        particles.burst('spark', pos.x, pos.y, pos.z, 11, { color: 0xffb36b, speed: 1.35, up: 0.5 });
        particles.burst('dust', pos.x, pos.y - 0.2, pos.z, 5, { up: 0.9 });
        break;
      case 'parry':
        particles.burst('spark', pos.x, pos.y, pos.z, 18, { color: 0x8fe8ff, up: 0.95, speed: 1.25 });
        break;
      case 'plunge':
        particles.burst('dust', pos.x, pos.y + 0.1, pos.z, 18, { color: 0xb9a89a, up: 0.45, speed: 2.1, lifeScale: 1.3 });
        break;
      case 'kill':
        particles.burst('spark', pos.x, pos.y, pos.z, 16, { color: 0xff6b7a, speed: 1.25, up: 0.65 });
        particles.burst('glass', pos.x, pos.y, pos.z, 7, { color: 0xff9db0, speed: 0.9 });
        break;
      case 'hurt':
        particles.burst('spark', pos.x, pos.y + 1.1, pos.z, 5, { color: 0xff8f8f, speed: 0.8 });
        break;
      default:
        break;
    }
  }
}

/** Скриншейк кадра: затухание линейное, смещение — ±поламплитуды по осям. */
function updateCameraShake(delta) {
  if (shakeTime <= 0) return;
  shakeTime -= delta;
  if (shakeTime <= 0) { shakeAmp = 0; return; }
  const k = (shakeTime / 0.3) * shakeAmp;
  engine.camera.position.x += (Math.random() - 0.5) * k;
  engine.camera.position.y += (Math.random() - 0.5) * k * 0.7;
  engine.camera.position.z += (Math.random() - 0.5) * k;
}

// ----------------------------------------------------------------------------
// ГЛАВНЫЙ ЦИКЛ
// ----------------------------------------------------------------------------

let previousTime = performance.now();
function gameLoop(now) {
  const delta = Math.min((now - previousTime) / 1000, 0.05);
  previousTime = now;
  // П.10: HIT-STOP — доля секунды замершего мира после тяжёлого контакта.
  // Тикает по реальному времени; пока живо, симуляция идёт на ×0.12.
  hitStopTimer = Math.max(0, hitStopTimer - delta);
  const simDelta = hitStopTimer > 0 ? delta * 0.12 : delta;


  // СПРИНТ 4: ПОЛНАЯ ПАУЗА. Пропускаем prePhysics/step/postPhysics/NPC/мир —
  // время остановлено. Но engine.render() живёт: постпроцесс рисует последний
  // кадр под оверлеем «ВРЕМЯ ОСТАНОВЛЕНО», картинка не зависает и не чернеет.
  if (isPaused) {
    engine.render();
    requestAnimationFrame(gameLoop);
    return;
  }

  // НАКАТ: меню и пролог — живой фон без симуляции. Камера на риге, мир дышит,
  // погода идёт — за блюром меню Пустоши выглядят как сон, который снится сам.
  if (appState !== 'game') {
    // П.8: в меню и прологе звучит самая живая тема — арпеджио-шторм 'menu'.
    audio.setMusicMode('menu'); // идемпотентно: переключится один раз
    world.updateAtmosphere(delta, gs, player.body.position);
    world.update(delta, player.body.position);
    updateCinematicCamera(delta);
    // П.2/П.3: за блюром меню Пустоши живут — дождь, туман и споры видны.
    particles.setCenter(
      engine.camera.position.x,
      world.chunkManager.getHeightAt(engine.camera.position.x, engine.camera.position.z),
      engine.camera.position.z,
    );
    weatherFX.update(delta, engine.camera.position, world.currentBiomeId ?? 0);
    particles.update(delta);
    engine.setSanityEffect(100); // меню не место для безумия
    engine.render();
    requestAnimationFrame(gameLoop);
    return;
  }

  // Любой открытый экран (диалог/инвентарь/журнал/карта/крафт/концовка)
  // ставит боевую фазу на паузу.
  const menuPause = ui.isBlockingInput();
  // БАГ-ФИКС №28: на паузе тело героя ЗАМОРАЖИВАЕТСЯ полностью. Раньше только
  // враги глушились, а мир (engine.step + гравитация) продолжал жить: сфера
  // тела медленно СКАТЫВАЛАЛЬ по любому склону — за 20–40 с чтения карты или
  // диалога герой сползал к кромке острова, падал в бездну и умирал (докладами
  // «провалился под текстуры» это и было). Sleep сохраняет позицию и контакты;
  // будим ровно то, что усыпили сами (флаг), не трогая естественный сон cannon.
  if (menuPause && !menuPauseSlept) {
    player.body.sleep();
    menuPauseSlept = true;
  } else if (!menuPause && menuPauseSlept) {
    player.body.wakeUp();
    menuPauseSlept = false;
  }
  const inDungeon = !!dungeons.active;

  // --- СМЕРТЬ: счётчик и автозаметка. ---
  if (player.isDead && !wasDead) {
    gs.deaths += 1;
    wasDead = true;
  } else if (!player.isDead && wasDead) {
    wasDead = false;
  }

  // --- ОТДЫХ У ОЧАГА: тикает таймер сна. ---
  if (resting) {
    resting.timer -= simDelta;
    if (resting.timer <= 0) finishResting();
  }

  // --- СБОРКА БОЕВОГО СПИСКА КАДРА (переиспользуемый массив). ---
  combatEnemies.length = 0;
  if (!inDungeon) {
    for (let i = 0; i < activeEnemies.length; i += 1) combatEnemies.push(activeEnemies[i]);
  } else {
    for (let i = 0; i < dungeons.active.enemies.length; i += 1) combatEnemies.push(dungeons.active.enemies[i]);
    dungeons.update(simDelta, player);
  }

  player.prePhysics(simDelta, combatEnemies, dialogueNpcs);
  if (!menuPause) {
    for (let i = 0; i < combatEnemies.length; i += 1) {
      combatEnemies[i].prePhysics(simDelta, player);
    }
  } else {
    // Пауза: гасим горизонтальные скорости, чтобы никто не «доехал» до игрока.
    for (let i = 0; i < combatEnemies.length; i += 1) {
      combatEnemies[i].body.velocity.x = 0;
      combatEnemies[i].body.velocity.z = 0;
    }
  }

  engine.step(simDelta);

  player.postPhysics(simDelta, combatEnemies, dialogueNpcs);
  // П.3: пыль из-под ног — поднимается только на пересечёнке. Каденция
  // подстраивается под бег; буфер кольцевой, так что GC не просыпается.
  _stepDustT -= simDelta;
  if (_stepDustT <= 0) {
    const svx = player.body.velocity.x;
    const svz = player.body.velocity.z;
    const spd = Math.hypot(svx, svz);
    if (player.isGrounded && spd > 1.7 && !inDungeon && !player.isDead) {
      particles.burst('dust',
        player.body.position.x - svx * 0.05,
        Math.max(0.05, player.body.position.y - player.radius * player.scaleFactor + 0.06),
        player.body.position.z - svz * 0.05,
        2, { speed: 0.5, up: 0.65, lifeScale: 0.8 });
      _stepDustT = Math.max(0.12, 0.4 - spd * 0.035);
    } else {
      _stepDustT = 0.07; // редкий опрос в покое
    }
  }
  for (let i = 0; i < combatEnemies.length; i += 1) {
    if (!menuPause) combatEnemies[i].postPhysics(simDelta, player);
    else combatEnemies[i]._syncVisualFromBody(); // visual sync без удара в середине реплики
  }
  for (let i = 0; i < dialogueNpcs.length; i += 1) {
    dialogueNpcs[i].update(simDelta, player);
  }

  if (!inDungeon) {
    // Стриминг мира + население + выживание работают только на поверхности.
    world.update(simDelta, player.body.position);
    updateWorldNPCs(simDelta);
    updateNemesis(simDelta);
    updateDynamicEvents(simDelta);
  }
  // Время/погода/атмосфера идут везде: ночь в Чертоге такая же, как наверху.
  world.updateAtmosphere(simDelta, gs, player.body.position);
  // ПЕРЕБАЛАНС NG+: у каждого круга свой Закон — небо, солнце и туман
  // тонируются в фирменный цвет (Фиолетовая Дымка / Бирюза / Янтарь).
  if (NG.cycle > 0) {
    _ngTint.setHex(NG.cycleTintHex());
    world.hemiLight.color.lerp(_ngTint, 0.18);
    world.sunLight.color.lerp(_ngTint, 0.12);
    if (engine.scene.fog) engine.scene.fog.color.lerp(_ngTint, 0.22);
    if (engine.scene.background?.isColor) engine.scene.background.lerp(_ngTint, 0.22);
    // База безумия движка тоже тонируется, иначе setSanityEffect смоет закон.
    engine._fogBaseColor?.copy(engine.scene.fog ? engine.scene.fog.color : _ngTint);
  }
  // П.2/П.3: погода и частицы в симуляционном времени — hit-stop замедляет
  // и их, кадр замирает целиком. Центр wrap-коробок — под игроком.
  // низ wrap-коробки прибит к земле под игроком — частицы не живут под террейном
  particles.setCenter(
    player.body.position.x,
    world.chunkManager.getHeightAt(player.body.position.x, player.body.position.z),
    player.body.position.z,
  );
  weatherFX.update(simDelta, player.body.position, world.currentBiomeId ?? 0);
  particles.update(simDelta);
  updateSurvival(simDelta);

  // --- Точки интереса кадра (перечитываются каждый кадр, ссылки не хранятся). ---
  const pov = player.body.position;
  if (menuPause || inDungeon) {
    player.nearbyMushroom = null;
    player.nearbyPickup = null;
    player.nearbyMirror = null;
    player.nearbyChest = null;
    player.nearbyHarvest = null;
    player.nearbyHaven = null;
    player.nearbyPetFeed = null; // п.6
    player.nearbyInteractable = inDungeon ? dungeons.getInteractable(pov) : null;
  } else {
    player.nearbyMushroom = world.chunkManager.findNearestGlowPoint(
      pov.x, pov.z, 2.4 * player.scaleFactor + 0.8,
    );
    player.nearbyPickup = world.findNearestLootPickup(pov, 2);
    player.nearbyMirror = world.chunkManager.findNearestGlowPoint(pov.x, pov.z, 3.5, 'mirror');
    player.nearbyChest = world.chunkManager.findNearestChest(pov.x, pov.z, 2.4);
    player.nearbyHaven = world.chunkManager.findNearestGlowPoint(pov.x, pov.z, 3.2, 'haven');

    // П.6: угощение Споровичка слезой — рядом (2.7 м) и есть чем кормить.
    player.nearbyPetFeed = (sporePet && (gs.resources.tear ?? 0) >= 1
      && Math.hypot(sporePet.group.position.x - pov.x, sporePet.group.position.z - pov.z) < 2.7)
      ? true : null;

    // Узлы сбора: ближайший из четырёх видов (буферы у каждого свой).
    let best = null;
    for (const kind of ['crystal', 'spore', 'gear', 'ashNode']) {
      const query = world.chunkManager.findNearestGlowPoint(pov.x, pov.z, 2.6, kind);
      if (query && (!best || query.distance < best.distance)) {
        best = query; // возвращает переиспользуемый буфер — текст читаем сразу
        player.nearbyHarvestLabel = HARVEST_LABELS[kind] ?? 'собрать ресурс';
      }
    }
    player.nearbyHarvest = best;

    // Интерактивные объекты мира: ближайший в своём радиусе.
    let near = null;
    let nearDistance = Infinity;
    for (const entry of world.interactables) {
      const dx = entry.x - pov.x;
      const dz = entry.z - pov.z;
      const dsq = dx * dx + dz * dz;
      const radius = (entry.radius ?? 3) + 0.3;
      if (dsq > radius * radius || dsq >= nearDistance) continue;
      if (entry.kind === 'portal') {
        const def = DUNGEONS[Number(String(entry.id).replace('dungeon_', ''))];
        const blocked = dungeonGateBlock(def, gs);
        entry.prompt = blocked ? `${entry.label} — закрыто (${blocked})` : `войти: ${entry.label}`;
      } else if (entry.kind === 'altar') {
        entry.prompt = `${entry.label} — принести жертву`;
      } else {
        entry.prompt = `использовать: ${entry.label}`;
      }
      near = entry;
      nearDistance = dsq;
    }
    player.nearbyInteractable = near;
  }

  // --- Секундные задачи: музыка, часы, динамические NPC. ---
  secondTimer -= simDelta;
  if (secondTimer <= 0) {
    secondTimer = 1;
    updateEverySecond();
    updateTracker(true); // НАКАТ: маяк и панель задачи
  }
  updateTutorial(simDelta); // НАКАТ: AAA-подсказки по цепочке
  discoveryTimer -= simDelta;
  if (discoveryTimer <= 0 && !inDungeon) {
    discoveryTimer = 2;
    updateDiscoveries();
  }
  questPollTimer -= simDelta;
  if (questPollTimer <= 0) {
    questPollTimer = 1.6;
    if (quests.poll() && ui.isJournalOpen) ui.renderJournal();
  }
  if (!inDungeon && !menuPause) updateChunkAutosave();

  // Безумие: FOV/туман/дрожь кадра.
  engine.setSanityEffect(player.sanity);

  // П.4: слушатель WebAudio следует за камерой героя (позиционные удары).
  audio.setListener?.(player.body.position.x, player.body.position.z, player.cameraYaw);
  // П.10: Споровичок трусит следом и помечает неспящих.
  updateSporePet(simDelta);

  ui.update(player, gs);
  if (!inDungeon) {
    ui.updateMinimap(player, combatEnemies, world.chunkManager);
  }
  engine.setDamageGlitchFromHurtFlash(player.hurtFlash, 0.18);

  player.endFrame();
  updateCameraShake(delta); // п.10: тряска поверх следящей камеры (реальное время)
  engine.render();

  requestAnimationFrame(gameLoop);
}
// НАКАТ: игра стартует с главного меню — мир живёт за блюром, ждёт решения.
cinematic.mode = 'menu';
player.setControlsEnabled(false);
player.cinematic = true;

// П.1: ВТОРОЕ ЗА СТЕКЛОМ — если прошлая сессия заказала новый круг, въезжает
// багаж (навыки/статы/артефакты), а мир собирается под множителями NG.
let ngPending = false;
try {
  ngPending = localStorage.getItem('mirror_prison_ng_pending') === '1';
  if (ngPending) localStorage.removeItem('mirror_prison_ng_pending');
} catch { /* приватный режим */ }
if (ngPending && loadEcho() > 0) {
  NG.cycle = loadEcho();
  const carry = takeCarry() ?? null;
  if (carry) {
    // Возвращаем багаж обратно на хранение: если круг прервётся, новая
    // попытка NG+ стартует с тем же наследием (концовка в любом случае
    // переписывает багаж более свежим срезом — см. showEnding).
    stashCarry(carry);
    Object.assign(gs.skills, carry.skills ?? {});
    Object.assign(gs.stats, carry.stats ?? {});
    for (const artifact of carry.artifacts ?? []) giveItem(artifact);
    player.recalculateStats();
  }
  // Интро-стражник создан до этого блока — докручиваем ему круговое здоровье.
  if (introGuard?.isAlive && NG.cycle > 0) {
    introGuard.maxHealth = Math.round(introGuard.maxHealth * NG.hpMult());
    introGuard.health = introGuard.maxHealth;
  }
  // ПЕРЕБАЛАНС NG+: у каждого круга свой Закон (тонировка мира в цикле —
  // см. gameLoop) и Дар — уникальный артефакт, въезжающий с багажом.
  const ngLaw = NG.cycleLaw();
  if (ngLaw) {
    giveItem(ngLaw.gift);
    toast(`Круг ${NG.cycle}: Закон «${ngLaw.name}» — ${ngLaw.desc}. Дар круга: ${ITEMS[ngLaw.gift]?.name}.`, 'arcane');
  }
  // Чеширский Скелет встречает по-новому старого знакомого.
  if (cheshireSkeleton.dialogue?.start) {
    cheshireSkeleton.dialogue.start.text = `Зубы скалятся из привычной пустоты. «Опять? — раздаётся ниоткуда. — Ты вернулся за стекло, путник. Круг ${NG.cycle}-й. Пустоши помнят твой запах — и потому кусаются злее».`;
    cheshireSkeleton.dialogue.start.choices = [
      ...(cheshireSkeleton.dialogue.start.choices ?? []),
      { text: '«Опять. И я стану ещё злее».', close: true },
    ];
  }
}
ui.showMainMenu({ hasSave: listSaves().some((slot) => slot.exists), echo: loadEcho() });

requestAnimationFrame(gameLoop);

// Удобно для инспекции прототипа из DevTools, но игровой код не зависит от globals.
window.mirrorPrison = {
  engine, world, player, activeEnemies, dialogueNpcs, audio, gs, quests, dungeons, ui,
  get nemesis() { return nemesis; },
};
